/**
 * Linha do tempo, status, ciência e versões de um documento — porte de
 * modules/documentos/models/document.php (document_history_log,
 * document_set_status, document_reset_acknowledgments,
 * document_mark_reviewed, document_save_version, document_bump_version,
 * document_acknowledge e _document_diff). Requisitos D59–D61, D90–D100.
 *
 * Diferença deliberada (X10): tudo roda dentro da transação de quem chama
 * (com a linha do documento travada). No PHP a linha do tempo "nunca lança"
 * e cada comando é solto; aqui uma falha no meio desfaz tudo, inclusive a
 * linha do tempo. No caminho normal, as linhas gravadas são as mesmas, na
 * mesma ordem (conferido pelos testes de fluxo contra o PHP vivo).
 *
 * Conteúdo e capa (até 16 MB cada) nunca vêm para a memória aqui: a versão
 * é copiada por INSERT ... SELECT no próprio banco, e a comparação do
 * "antes" com o "depois" usa o SHA-256 e o tamanho calculados pelo banco.
 */
import { createHash } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { docDocumentAcknowledgments, docDocumentHistory, docDocuments, type Db } from '@unificar/db';
import { Documentos } from '@unificar/shared';
import { jsonComoPhp } from '../../nucleo/auditoria';
import { caracteres } from '../intranet/regras';
import { capaOuVazio, type DadosColetados } from './regras';

const { ROTULOS_STATUS_DOCUMENTO, ROTULOS_CAMPOS_HISTORICO } = Documentos;

/** document_status_label(): o rótulo, ou o próprio texto quando desconhecido. */
export function rotuloStatus(status: string): string {
  return (ROTULOS_STATUS_DOCUMENTO as Record<string, string>)[status] ?? status;
}

/** mb_substr($texto, 0, $n) por ponto de código, como o MariaDB conta. */
function cortar(texto: string, n: number): string {
  if (texto.length <= n) return texto;
  let saida = '';
  let i = 0;
  for (const c of texto) {
    if (i++ >= n) break;
    saida += c;
  }
  return saida;
}

// ---------------------------------------------------------------------------
// Linha do tempo (D100)
// ---------------------------------------------------------------------------

export interface Evento {
  de?: string | null;
  para?: string | null;
  versao?: number | null;
  ciclo?: number | null;
  resumo?: string | null;
  detalhes?: Record<string, unknown> | null;
  /** O usuário da sessão (o PHP cai nele quando o informado é nulo); 0 → NULL. */
  usuarioId: number;
}

/** document_history_log(): evento até 40 caracteres, resumo até 255, detalhes em JSON (vazio → NULL). */
export async function registrarEvento(tx: Db, documentoId: number, evento: string, e: Evento): Promise<void> {
  const detalhes = e.detalhes && Object.keys(e.detalhes).length > 0 ? jsonComoPhp(e.detalhes) : null;
  await tx.insert(docDocumentHistory).values({
    documentId: documentoId,
    // substr() do PHP corta em bytes; os eventos são ASCII
    event: evento.slice(0, 40),
    fromStatus: e.de ?? null,
    toStatus: e.para ?? null,
    version: e.versao ?? null,
    cycle: e.ciclo ?? null,
    summary: e.resumo === undefined || e.resumo === null ? null : cortar(e.resumo, 255),
    details: detalhes,
    userId: e.usuarioId ? e.usuarioId : null,
  });
}

// ---------------------------------------------------------------------------
// Ciência (D96–D98)
// ---------------------------------------------------------------------------

async function cicloAtual(tx: Db, id: number): Promise<number> {
  const [r] = await tx
    .select({ c: docDocuments.ackCycle })
    .from(docDocuments)
    .where(eq(docDocuments.id, id))
    .limit(1);
  return Math.max(1, Number(r?.c ?? 1));
}

/** document_reset_acknowledgments(): ciclo + 1, nada apagado; as confirmações antigas viram histórico. */
export async function redefinirCiencia(
  tx: Db,
  id: number,
  hospital: number,
  motivo: string,
  usuarioId: number,
): Promise<number> {
  const anterior = await cicloAtual(tx, id);
  await tx
    .update(docDocuments)
    .set({ ackCycle: sql`${docDocuments.ackCycle} + 1`, ackResetAt: sql`NOW()`, updatedAt: sql`NOW()` })
    .where(and(eq(docDocuments.id, id), eq(docDocuments.hospitalId, hospital)));
  const novo = await cicloAtual(tx, id);
  await registrarEvento(tx, id, 'ack_reset', {
    ciclo: novo,
    resumo:
      motivo !== ''
        ? `Confirmações de leitura redefinidas — ${motivo}`
        : 'Confirmações de leitura redefinidas',
    detalhes: { ciclo_anterior: anterior, ciclo_novo: novo },
    usuarioId,
  });
  return novo;
}

/**
 * document_acknowledge(): INSERT IGNORE (a segunda confirmação no mesmo
 * ciclo não grava) e o evento 'acknowledged' sempre (PD9, paridade).
 */
export async function confirmarCiencia(tx: Db, id: number, usuarioId: number, ip: string): Promise<boolean> {
  const [doc] = await tx
    .select({
      status: docDocuments.status,
      versao: docDocuments.currentVersion,
      ciclo: docDocuments.ackCycle,
    })
    .from(docDocuments)
    .where(eq(docDocuments.id, id))
    .limit(1);
  if (!doc) return false;
  const ciclo = Math.max(1, Number(doc.ciclo));
  await tx
    .insert(docDocumentAcknowledgments)
    .ignore()
    .values({
      documentId: id,
      userId: usuarioId,
      ipAddress: ip.slice(0, 45),
      cycle: ciclo,
      documentVersion: doc.versao,
      documentStatus: doc.status,
    });
  await registrarEvento(tx, id, 'acknowledged', {
    ciclo,
    versao: doc.versao,
    resumo: 'Ciência registrada',
    usuarioId,
  });
  return true;
}

// ---------------------------------------------------------------------------
// Status e revisão (D91–D94)
// ---------------------------------------------------------------------------

export type StatusGravavel = 'draft' | 'pending_review' | 'approved';

/**
 * document_set_status(): grava o status (e quem aprovou, na aprovação); se é
 * o mesmo de antes, para aí; senão, evento 'status' e ciência redefinida.
 * Não confere o status de origem (PD15, paridade).
 */
export async function mudarStatus(
  tx: Db,
  id: number,
  hospital: number,
  status: StatusGravavel,
  usuarioId: number,
): Promise<void> {
  // seg-02: nunca um documento removido (a rota já confere com a trava; isto é a segunda barreira).
  const ondeDoc = and(
    eq(docDocuments.id, id),
    eq(docDocuments.hospitalId, hospital),
    isNull(docDocuments.deletedAt),
  );
  const [antes] = await tx
    .select({ status: docDocuments.status, versao: docDocuments.currentVersion })
    .from(docDocuments)
    .where(ondeDoc)
    .limit(1);
  const de = antes?.status ?? '';
  await tx
    .update(docDocuments)
    .set(
      status === 'approved'
        ? { status, updatedAt: sql`NOW()`, approvedBy: usuarioId, approvedAt: sql`NOW()` }
        : { status, updatedAt: sql`NOW()` },
    )
    .where(ondeDoc);
  if (de === status) return;
  await registrarEvento(tx, id, 'status', {
    de,
    para: status,
    versao: Number(antes?.versao ?? 1),
    resumo: `Status: ${rotuloStatus(de)} → ${rotuloStatus(status)}`,
    usuarioId,
  });
  await redefinirCiencia(tx, id, hospital, `status alterado para ${rotuloStatus(status)}`, usuarioId);
}

/**
 * document_mark_reviewed(): evento 'reviewed' e a próxima revisão pelo
 * DATE_ADD do banco (último dia do mês quando o dia não existe). Não confere
 * se a revisão estava pendente (paridade).
 */
export async function marcarRevisado(
  tx: Db,
  id: number,
  hospital: number,
  meses: number,
  usuarioId: number,
): Promise<void> {
  await registrarEvento(tx, id, 'reviewed', {
    resumo: `Revisão registrada — próxima em ${meses} mês(es)`,
    usuarioId,
  });
  await tx
    .update(docDocuments)
    .set({
      lastReviewedAt: sql`NOW()`,
      nextReviewDate: sql`DATE_ADD(CURDATE(), INTERVAL ${meses} MONTH)`,
      updatedAt: sql`NOW()`,
    })
    .where(
      and(eq(docDocuments.id, id), eq(docDocuments.hospitalId, hospital), isNull(docDocuments.deletedAt)),
    );
}

// ---------------------------------------------------------------------------
// Versões (D59, D60)
// ---------------------------------------------------------------------------

/**
 * document_save_version(): guarda o estado ATUAL do documento como a versão
 * de número current_version (ON DUPLICATE KEY UPDATE sobrescreve uma linha
 * com o mesmo número), copiado pelo próprio banco — o conteúdo e a capa
 * não passam pela memória do Node.
 */
export async function guardarVersao(tx: Db, id: number, notas: string, usuarioId: number): Promise<void> {
  await tx.execute(sql`
    INSERT INTO doc_document_versions
      (document_id, version, file_name, file_path, file_size, file_type, mime_type,
       content_html, cover_html, layout_id, cover_layout_id, font_family, font_size,
       expiration_date, notes, created_by, created_at)
    SELECT id, current_version, file_name, file_path, file_size, file_type, mime_type,
           content_html, cover_html, layout_id, cover_layout_id, font_family, font_size,
           expiration_date, ${notas}, ${usuarioId || null}, NOW()
      FROM doc_documents WHERE id = ${id}
    ON DUPLICATE KEY UPDATE
      file_name = VALUES(file_name), file_path = VALUES(file_path), file_size = VALUES(file_size),
      file_type = VALUES(file_type), mime_type = VALUES(mime_type),
      content_html = VALUES(content_html), cover_html = VALUES(cover_html),
      layout_id = VALUES(layout_id), cover_layout_id = VALUES(cover_layout_id),
      font_family = VALUES(font_family), font_size = VALUES(font_size),
      expiration_date = VALUES(expiration_date), notes = VALUES(notes),
      created_by = VALUES(created_by), created_at = NOW()`);
}

/** document_bump_version(): versão + 1, evento 'version' e ciência redefinida. Devolve a versão nova. */
export async function subirVersao(tx: Db, id: number, hospital: number, usuarioId: number): Promise<number> {
  await tx
    .update(docDocuments)
    .set({ currentVersion: sql`${docDocuments.currentVersion} + 1` })
    .where(
      and(eq(docDocuments.id, id), eq(docDocuments.hospitalId, hospital), isNull(docDocuments.deletedAt)),
    );
  const [r] = await tx
    .select({ v: docDocuments.currentVersion })
    .from(docDocuments)
    .where(eq(docDocuments.id, id))
    .limit(1);
  const v = Number(r?.v ?? 1);
  await registrarEvento(tx, id, 'version', {
    versao: v,
    resumo: `Nova versão do documento (v${v})`,
    usuarioId,
  });
  await redefinirCiencia(tx, id, hospital, `nova versão do documento (v${v})`, usuarioId);
  return v;
}

// ---------------------------------------------------------------------------
// O "antes" de uma edição, sem os textos grandes (D59, D61)
// ---------------------------------------------------------------------------

/** SHA-256 em hexadecimal, como o SHA2(..., 256) do banco. */
export function resumo(texto: string | null | undefined): string {
  return createHash('sha256')
    .update(texto ?? '')
    .digest('hex');
}

const RESUMO_VAZIO = resumo('');

/**
 * A linha do documento travada para a edição (SELECT ... FOR UPDATE): as
 * colunas pequenas como texto e, do conteúdo e da capa, só o SHA-256 e o
 * tamanho (em caracteres e em bytes).
 */
export async function antesDaEdicao(tx: Db, id: number, hospital: number) {
  const d = docDocuments;
  const [r] = await tx
    .select({
      id: d.id,
      status: d.status,
      isControlled: sql<number>`${d.isControlled} + 0`.mapWith(Number),
      title: d.title,
      category: d.category,
      responsible: d.responsible,
      expirationDate: d.expirationDate,
      notifyDaysBefore: d.notifyDaysBefore,
      observations: d.observations,
      sectorId: d.sectorId,
      documentCode: d.documentCode,
      confidentiality: d.confidentiality,
      reviewIntervalMonths: d.reviewIntervalMonths,
      issuingBody: d.issuingBody,
      legalBasis: d.legalBasis,
      layoutId: d.layoutId,
      coverLayoutId: d.coverLayoutId,
      fontFamily: d.fontFamily,
      fontSize: d.fontSize,
      source: d.source,
      fileName: d.fileName,
      filePath: d.filePath,
      currentVersion: d.currentVersion,
      conteudoResumo: sql<string | null>`SHA2(${d.contentHtml}, 256)`,
      conteudoCaracteres: sql<number>`COALESCE(CHAR_LENGTH(${d.contentHtml}), 0)`.mapWith(Number),
      capaResumo: sql<string | null>`SHA2(${d.coverHtml}, 256)`,
      capaCaracteres: sql<number>`COALESCE(CHAR_LENGTH(${d.coverHtml}), 0)`.mapWith(Number),
    })
    .from(d)
    .where(and(eq(d.id, id), eq(d.hospitalId, hospital), isNull(d.deletedAt)))
    .for('update');
  if (!r) return null;
  return {
    ...r,
    conteudoResumo: r.conteudoResumo ?? RESUMO_VAZIO,
    capaResumo: r.capaResumo ?? RESUMO_VAZIO,
  };
}

export type AntesDaEdicao = NonNullable<Awaited<ReturnType<typeof antesDaEdicao>>>;

const txt = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : String(v));

/**
 * Houve versão nova? (documents.php:248-260): arquivo novo; validade (como
 * texto), título ou origem diferentes; no editor, conteúdo, capa (a gravada
 * como '<p><br></p>' vale vazia), layout, layout da capa, fonte ou tamanho.
 * `capaAntesVisivel` diz se a capa gravada tem algo visível (só é lida quando
 * o resumo não basta).
 */
export function houveMudanca(
  antes: AntesDaEdicao,
  d: DadosColetados,
  arquivoNovo: boolean,
  capaAntesVisivel: () => Promise<boolean>,
): Promise<boolean> | boolean {
  const validadeAntes =
    antes.expirationDate === null || antes.expirationDate === '0' ? '' : antes.expirationDate;
  const validadeDepois = d.validadeTexto === '0' ? '' : d.validadeTexto;
  if (
    arquivoNovo ||
    validadeDepois !== validadeAntes ||
    d.titulo !== antes.title ||
    d.origem !== antes.source
  ) {
    return true;
  }
  if (d.origem !== 'editor') return false;
  if (resumo(d.conteudoHtml) !== antes.conteudoResumo) return true;
  if (txt(d.layoutId) !== txt(antes.layoutId) || txt(d.capaLayoutId) !== txt(antes.coverLayoutId))
    return true;
  if (txt(d.fonte) !== txt(antes.fontFamily) || txt(d.tamanho) !== txt(antes.fontSize)) return true;
  const capa = d.capaHtml ?? '';
  if (resumo(capa) === antes.capaResumo) return false;
  // Resumos diferentes: só não é mudança se a capa nova é vazia e a gravada
  // também não tem nada visível (o '<p><br></p>' de antes da correção).
  if (capa !== '') return true;
  return Promise.resolve(capaAntesVisivel());
}

/** A capa gravada tem algo visível? (doc_cover_html_or_empty sobre o texto lido do banco.) */
export async function capaGravadaVisivel(tx: Db, id: number): Promise<boolean> {
  const [r] = await tx
    .select({ c: docDocuments.coverHtml })
    .from(docDocuments)
    .where(eq(docDocuments.id, id))
    .limit(1);
  return capaOuVazio(r?.c ?? '') !== '';
}

/**
 * _document_diff(): o que mudou, campo a campo, com os rótulos e a ordem do
 * PHP; textos cortados em 120 caracteres; conteúdo, capa e observações como
 * "N caracteres"; arquivo novo como de "<nome>" para "novo arquivo enviado".
 */
export function diferencas(
  antes: AntesDaEdicao,
  d: DadosColetados,
  trocouArquivo: boolean,
): Record<string, { de: string; para: string }> {
  const longo = (deTam: number, paraTam: number) => ({
    de: `${deTam} caracteres`,
    para: `${paraTam} caracteres`,
  });
  const curto = (de: string, para: string) => ({ de: cortar(de, 120), para: cortar(para, 120) });
  const valores: Record<
    (typeof ROTULOS_CAMPOS_HISTORICO)[number][0],
    () => { de: string; para: string } | null
  > = {
    title: () => (antes.title === d.titulo ? null : curto(antes.title, d.titulo)),
    category: () => (antes.category === d.categoria ? null : curto(antes.category, d.categoria)),
    responsible: () =>
      txt(antes.responsible) === d.responsavel ? null : curto(txt(antes.responsible), d.responsavel),
    expiration_date: () =>
      txt(antes.expirationDate) === d.validadeTexto
        ? null
        : curto(txt(antes.expirationDate), d.validadeTexto),
    notify_days: () =>
      txt(antes.notifyDaysBefore) === String(d.avisoDias)
        ? null
        : curto(txt(antes.notifyDaysBefore), String(d.avisoDias)),
    observations: () =>
      txt(antes.observations) === d.observacoes
        ? null
        : longo(caracteres(txt(antes.observations)), caracteres(d.observacoes)),
    sector_id: () =>
      txt(antes.sectorId) === txt(d.setorId) ? null : curto(txt(antes.sectorId), txt(d.setorId)),
    document_code: () =>
      txt(antes.documentCode) === txt(d.codigo) ? null : curto(txt(antes.documentCode), txt(d.codigo)),
    confidentiality: () =>
      antes.confidentiality === d.confidencialidade
        ? null
        : curto(antes.confidentiality, d.confidencialidade),
    review_interval_months: () =>
      txt(antes.reviewIntervalMonths) === String(d.revisaoMeses)
        ? null
        : curto(txt(antes.reviewIntervalMonths), String(d.revisaoMeses)),
    issuing_body: () =>
      txt(antes.issuingBody) === txt(d.orgaoEmissor)
        ? null
        : curto(txt(antes.issuingBody), txt(d.orgaoEmissor)),
    legal_basis: () =>
      txt(antes.legalBasis) === txt(d.baseLegal) ? null : curto(txt(antes.legalBasis), txt(d.baseLegal)),
    // O tipo não muda na edição: o "depois" é o próprio valor gravado.
    is_controlled: () => null,
    content_html: () =>
      antes.conteudoResumo === resumo(d.conteudoHtml)
        ? null
        : longo(antes.conteudoCaracteres, caracteres(d.conteudoHtml ?? '')),
    cover_html: () =>
      antes.capaResumo === resumo(d.capaHtml)
        ? null
        : longo(antes.capaCaracteres, caracteres(d.capaHtml ?? '')),
    layout_id: () =>
      txt(antes.layoutId) === txt(d.layoutId) ? null : curto(txt(antes.layoutId), txt(d.layoutId)),
    cover_layout_id: () =>
      txt(antes.coverLayoutId) === txt(d.capaLayoutId)
        ? null
        : curto(txt(antes.coverLayoutId), txt(d.capaLayoutId)),
    font_family: () =>
      txt(antes.fontFamily) === txt(d.fonte) ? null : curto(txt(antes.fontFamily), txt(d.fonte)),
    font_size: () =>
      txt(antes.fontSize) === txt(d.tamanho) ? null : curto(txt(antes.fontSize), txt(d.tamanho)),
  };
  const mudou: Record<string, { de: string; para: string }> = {};
  for (const [campo, rotulo] of ROTULOS_CAMPOS_HISTORICO) {
    const v = valores[campo]();
    if (v) mudou[rotulo] = v;
  }
  if (trocouArquivo) mudou.Arquivo = { de: antes.fileName ?? '—', para: 'novo arquivo enviado' };
  return mudou;
}
