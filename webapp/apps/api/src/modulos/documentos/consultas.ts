/**
 * Consultas de leitura dos Documentos — document_find, document_filter_where,
 * document_list/count, document_distinct_categories, document_versions,
 * document_history e as ciências (modules/documentos/models/document.php) —
 * só com as colunas que a tela mostra (X13; regra do §13 do piloto).
 *
 * O PHP faz `SELECT doc_documents.*` nas listas e no CSV (até 10 000 linhas,
 * cada uma com o conteúdo e a capa do editor, até 16 MB cada): lá um pedido
 * pesado estoura o memory_limit só daquele pedido; no Node, esgotaria o heap
 * do processo inteiro. Mesmos filtros, mesma ordem (com desempate pelo id) e
 * o mesmo resultado na tela.
 */
import { and, asc, desc, eq, isNull, like, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias, type MySqlColumn } from 'drizzle-orm/mysql-core';
import type { FastifyRequest } from 'fastify';
import {
  docDocumentAcknowledgments,
  docDocumentHistory,
  docDocumentVersions,
  docDocuments,
  docSectors,
  users,
  type Db,
} from '@unificar/db';
import { Documentos } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { escopoDe, filtroDeSetor, setorPermitido } from './escopo';

const {
  DIAS_JANELA_VENCENDO,
  LIMITE_CIENCIAS_ANTERIORES_NA_TELA,
  LIMITE_LINHA_DO_TEMPO,
  LIMITE_NOTA_DA_VERSAO,
  LIMITE_VERSOES_NA_TELA,
} =
  Documentos;

const d = docDocuments;

/**
 * O empty() do PHP sobre uma coluna de texto, sem trazer o texto: NULL, ''
 * ou '0'. Pelo tamanho em bytes, e não por "= ''": a collation do banco
 * (PAD SPACE) iguala '   ' a '', e o PHP não.
 */
export const vazioPhpSql = (coluna: MySqlColumn) =>
  sql<number>`(${coluna} IS NULL OR OCTET_LENGTH(${coluna}) = 0 OR (OCTET_LENGTH(${coluna}) = 1 AND ${coluna} = '0'))`.mapWith(
    Number,
  );

// ---------------------------------------------------------------------------
// Um documento (document_find, D12)
// ---------------------------------------------------------------------------

const uc = alias(users, 'uc');
const ua = alias(users, 'ua');

/** As colunas do documento SEM o conteúdo e a capa, com os nomes que as telas mostram e os tamanhos. */
const COLUNAS_DOCUMENTO = {
  id: d.id,
  hospitalId: d.hospitalId,
  sectorId: d.sectorId,
  status: d.status,
  isControlled: d.isControlled,
  title: d.title,
  documentCode: d.documentCode,
  category: d.category,
  responsible: d.responsible,
  issuingBody: d.issuingBody,
  legalBasis: d.legalBasis,
  confidentiality: d.confidentiality,
  expirationDate: d.expirationDate,
  notifyDaysBefore: d.notifyDaysBefore,
  reviewIntervalMonths: d.reviewIntervalMonths,
  lastReviewedAt: d.lastReviewedAt,
  nextReviewDate: d.nextReviewDate,
  observations: d.observations,
  fileName: d.fileName,
  filePath: d.filePath,
  fileSize: d.fileSize,
  fileType: d.fileType,
  mimeType: d.mimeType,
  source: d.source,
  layoutId: d.layoutId,
  coverLayoutId: d.coverLayoutId,
  fontFamily: d.fontFamily,
  fontSize: d.fontSize,
  currentVersion: d.currentVersion,
  ackCycle: d.ackCycle,
  ackResetAt: d.ackResetAt,
  createdBy: d.createdBy,
  approvedBy: d.approvedBy,
  approvedAt: d.approvedAt,
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
  criadoPor: uc.name,
  aprovadoPor: ua.name,
  setorNome: docSectors.name,
  bytesConteudo: sql<number>`COALESCE(OCTET_LENGTH(${d.contentHtml}), 0)`.mapWith(Number),
  conteudoVazio: vazioPhpSql(d.contentHtml),
  bytesCapa: sql<number>`COALESCE(OCTET_LENGTH(${d.coverHtml}), 0)`.mapWith(Number),
};

export type DocumentoLeve = Awaited<ReturnType<typeof lerDocumento>> & object;

async function lerDocumento(db: Db, id: number, hospital: number) {
  const [r] = await db
    .select(COLUNAS_DOCUMENTO)
    .from(d)
    .leftJoin(uc, eq(uc.id, d.createdBy))
    .leftJoin(ua, eq(ua.id, d.approvedBy))
    .leftJoin(docSectors, eq(docSectors.id, d.sectorId))
    .where(and(eq(d.id, id), eq(d.hospitalId, hospital), isNull(d.deletedAt)))
    .limit(1);
  return r ?? null;
}

/**
 * document_find(): o documento da unidade, não excluído e no escopo de
 * setores da pessoa. Fora do escopo, some como se não existisse — sem isso o
 * id na URL contornaria a independência entre setores (D12).
 */
export async function documentoNoEscopo(req: FastifyRequest, id: number): Promise<DocumentoLeve | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const ctx = autenticado(req);
  const r = await lerDocumento(req.server.deps.banco.db, id, ctx.sessao.hospitalId);
  if (!r || !setorPermitido(await escopoDe(req), r.sectorId)) return null;
  return r;
}

// ---------------------------------------------------------------------------
// Listas e CSV (D19–D24, D29, D31)
// ---------------------------------------------------------------------------

export interface FiltroLista {
  controlados: boolean;
  /** all, valid, expiring, expired, review_pending; outro valor não filtra. */
  filtro: string;
  busca: string;
  categoria: string;
  status: string;
  foco: number;
}

/** document_filter_where(): unidade, não excluídos, tipo, escopo + foco, validade, status, busca, categoria. */
async function ondeDaLista(req: FastifyRequest, f: FiltroLista): Promise<SQL | undefined> {
  const ctx = autenticado(req);
  const c: (SQL | undefined)[] = [
    eq(d.hospitalId, ctx.sessao.hospitalId),
    isNull(d.deletedAt),
    sql`${d.isControlled} = ${f.controlados ? 1 : 0}`,
    filtroDeSetor(await escopoDe(req), f.foco, d.sectorId),
  ];
  if (f.filtro === 'expired')
    c.push(sql`${d.expirationDate} IS NOT NULL AND ${d.expirationDate} < CURDATE()`);
  else if (f.filtro === 'expiring')
    c.push(
      sql`${d.expirationDate} BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL ${DIAS_JANELA_VENCENDO} DAY)`,
    );
  else if (f.filtro === 'valid')
    c.push(sql`${d.expirationDate} > DATE_ADD(CURDATE(), INTERVAL ${DIAS_JANELA_VENCENDO} DAY)`);
  else if (f.filtro === 'review_pending')
    c.push(sql`${d.nextReviewDate} IS NOT NULL AND ${d.nextReviewDate} <= CURDATE()`);
  if (f.status !== '') c.push(sql`${d.status} = ${f.status}`);
  if (f.busca !== '') {
    // LIKE sem escapar % e _ (curingas valem, D20); a collation ignora maiúsculas e acentos.
    const t = `%${f.busca}%`;
    c.push(or(like(d.title, t), like(d.responsible, t), like(d.category, t), like(d.documentCode, t)));
  }
  if (f.categoria !== '') c.push(eq(d.category, f.categoria));
  return and(...c);
}

/** document_count(). */
export async function contarDocumentos(req: FastifyRequest, f: FiltroLista): Promise<number> {
  const [r] = await req.server.deps.banco.db
    .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
    .from(d)
    .where(await ondeDaLista(req, f));
  return r?.n ?? 0;
}

/**
 * document_list(): as colunas das listas e do CSV. Ordem: controlados por
 * "sem validade por último", validade, título; não controlados por título
 * (D22) — e o id no fim, para a paginação não repetir nem pular linha de
 * mesmo título.
 */
export async function listarDocumentos(
  req: FastifyRequest,
  f: FiltroLista,
  limite: number,
  deslocamento: number,
) {
  const ordem = f.controlados
    ? [sql`(${d.expirationDate} IS NULL)`, asc(d.expirationDate), asc(d.title), asc(d.id)]
    : [asc(d.title), asc(d.id)];
  return req.server.deps.banco.db
    .select({
      id: d.id,
      titulo: d.title,
      codigo: d.documentCode,
      categoria: d.category,
      setor: sql<string | null>`(SELECT s.name FROM ${docSectors} s WHERE s.id = ${d.sectorId})`,
      responsavel: d.responsible,
      // X13: a tela mostra as observações numa linha cortada.
      observacoes: f.controlados
        ? sql<string | null>`NULL`
        : sql<string | null>`LEFT(${d.observations}, 300)`,
      origem: d.source,
      extensao: d.fileType,
      nomeArquivo: d.fileName,
      semArquivo: vazioPhpSql(d.filePath),
      status: d.status,
      validade: d.expirationDate,
      versaoAtual: d.currentVersion,
      criadoEm: d.createdAt,
      atualizadoEm: d.updatedAt,
    })
    .from(d)
    .where(await ondeDaLista(req, f))
    .orderBy(...ordem)
    .limit(limite)
    .offset(deslocamento);
}

/** document_distinct_categories(): distintas, não vazias, do tipo — sem o escopo de setor (D24, PD14). */
export async function categoriasDaLista(req: FastifyRequest, controlados: boolean): Promise<string[]> {
  const ctx = autenticado(req);
  const linhas = await req.server.deps.banco.db
    .selectDistinct({ c: d.category })
    .from(d)
    .where(
      and(
        eq(d.hospitalId, ctx.sessao.hospitalId),
        isNull(d.deletedAt),
        sql`${d.category} <> ''`,
        sql`${d.isControlled} = ${controlados ? 1 : 0}`,
      ),
    )
    .orderBy(asc(d.category));
  return linhas.map((l) => l.c);
}

// ---------------------------------------------------------------------------
// Visualização: versões, linha do tempo e ciência (D65, D99, D100)
// ---------------------------------------------------------------------------

/**
 * document_versions(): da mais nova para a mais antiga, com quem gravou; sem
 * os textos. carga2-01 (X21): só as LIMITE_VERSOES_NA_TELA mais recentes, e a
 * nota até LIMITE_NOTA_DA_VERSAO + 1 caracteres (o + 1 diz que foi cortada) —
 * a lista inteira com as notas de 64 KB passava de 100 MB numa resposta.
 */
export function versoesDoDocumento(db: Db, id: number) {
  const v = docDocumentVersions;
  return db
    .select({
      id: v.id,
      versao: v.version,
      validade: v.expirationDate,
      conteudoVazio: vazioPhpSql(v.contentHtml),
      capaVazia: vazioPhpSql(v.coverHtml),
      fonte: v.fontFamily,
      tamanho: v.fontSize,
      nomeArquivo: v.fileName,
      semArquivo: vazioPhpSql(v.filePath),
      por: users.name,
      em: v.createdAt,
      notas: sql<string | null>`LEFT(${v.notes}, ${LIMITE_NOTA_DA_VERSAO + 1})`,
    })
    .from(v)
    .leftJoin(users, eq(users.id, v.createdBy))
    .where(eq(v.documentId, id))
    .orderBy(desc(v.version))
    .limit(LIMITE_VERSOES_NA_TELA);
}

/** Quantas versões anteriores o documento tem (o selo "N versões anteriores"). */
export async function totalDeVersoes(db: Db, id: number): Promise<number> {
  const v = docDocumentVersions;
  const [r] = await db
    .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
    .from(v)
    .where(eq(v.documentId, id));
  return r?.n ?? 0;
}

/** A nota como a tela a mostra: até LIMITE_NOTA_DA_VERSAO caracteres, "…" quando passou. */
export function notaParaTela(nota: string): string {
  const letras = Array.from(nota);
  return letras.length > LIMITE_NOTA_DA_VERSAO ? `${letras.slice(0, LIMITE_NOTA_DA_VERSAO).join('')}…` : nota;
}

/** document_history(): os 200 mais recentes, com o nome do usuário. */
export function linhaDoTempo(db: Db, id: number) {
  const h = docDocumentHistory;
  return db
    .select({
      id: h.id,
      evento: h.event,
      resumo: h.summary,
      em: h.createdAt,
      usuario: users.name,
      versao: h.version,
      ciclo: h.cycle,
      detalhes: h.details,
    })
    .from(h)
    .leftJoin(users, eq(users.id, h.userId))
    .where(eq(h.documentId, id))
    .orderBy(desc(h.id))
    .limit(LIMITE_LINHA_DO_TEMPO);
}

/**
 * document_acknowledgment_history(): as confirmações, do ciclo mais recente
 * para o mais antigo e, em cada um, da mais recente para a mais antiga — sem
 * o e-mail que o PHP também consulta e a tela não mostra. Duas confirmações
 * no mesmo segundo (acknowledged_at é DATETIME) empatam: o PHP não define o
 * desempate (sai na ordem que o plano do MariaDB der); aqui o desempate é
 * pelo id, na ordem em que foram dadas, a mesma que o PHP mostrou na
 * interoperação (X13).
 *
 * v3-carga_pdf-04 (X22): o ciclo corrente vem inteiro (uma confirmação por
 * pessoa, no máximo — uk_doc_ack_cycle); dos ciclos anteriores, só as
 * LIMITE_CIENCIAS_ANTERIORES_NA_TELA mais recentes, com os totais. O PHP
 * lista todas: 150 000 confirmações davam 15 MB de resposta e 1,7 s de laço
 * de eventos parado em cada abertura.
 */
export async function confirmacoesDoDocumento(db: Db, id: number, cicloCorrente: number) {
  const a = docDocumentAcknowledgments;
  const colunas = {
    ciclo: a.cycle,
    usuarioId: a.userId,
    em: a.acknowledgedAt,
    versao: a.documentVersion,
    status: a.documentStatus,
    usuario: users.name,
  };
  const ordem = [desc(a.cycle), desc(a.acknowledgedAt), asc(a.id)] as const;
  const [doCiclo, anteriores, [totais]] = await Promise.all([
    db
      .select(colunas)
      .from(a)
      .innerJoin(users, eq(users.id, a.userId))
      .where(and(eq(a.documentId, id), eq(a.cycle, cicloCorrente)))
      .orderBy(...ordem),
    db
      .select(colunas)
      .from(a)
      .innerJoin(users, eq(users.id, a.userId))
      .where(and(eq(a.documentId, id), ne(a.cycle, cicloCorrente)))
      .orderBy(...ordem)
      .limit(LIMITE_CIENCIAS_ANTERIORES_NA_TELA),
    db
      .select({
        confirmacoes: sql<number>`COUNT(*)`.mapWith(Number),
        ciclos: sql<number>`COUNT(DISTINCT ${a.cycle})`.mapWith(Number),
      })
      .from(a)
      .innerJoin(users, eq(users.id, a.userId))
      .where(and(eq(a.documentId, id), ne(a.cycle, cicloCorrente))),
  ]);
  return {
    doCiclo,
    anteriores,
    confirmacoesAnterioresTotal: totais?.confirmacoes ?? 0,
    ciclosAnterioresTotal: totais?.ciclos ?? 0,
  };
}
