/**
 * O papel de um documento escrito no sistema — porte de documents_print
 * (modules/documentos/controllers/documents.php:389-481, D83–D88): a versão
 * atual ou uma do histórico, o layout (o do documento ou o padrão), a capa e
 * os metadados, montados pelo motor do piloto (packages/documentos). A barra
 * e a impressão ficam na tela (X12); o PDF do servidor usa o motor do piloto
 * (X11).
 *
 * Conteúdo e capa (até 16 MB cada) só são lidos do banco quando a versão
 * ainda não está no cache de sanitizados — o mesmo cache e as mesmas vagas
 * das páginas pesadas da Intranet. Os layouts também: resolverPapel lê deles
 * só as colunas leves e os tamanhos das partes HTML (§21.6, sondas ao vivo).
 */
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { docDocumentVersions, docDocuments, type Db } from '@unificar/db';
import type { MetaPapel, OpcoesPapel } from '@unificar/documentos';
import { Documentos } from '@unificar/shared';
import { layoutComPartesDoBanco } from '../../nucleo/documentos/carga';
import { acharLayoutLeve, layoutLeveOuPadrao, type LayoutLeve } from '../../nucleo/documentos/layouts';
import { dataBr } from '../../nucleo/documentos/pagina';
import { Recusa } from '../intranet/papel';
import { documentoNoEscopo, vazioPhpSql, type DocumentoLeve } from './consultas';
import { capaOuVazio, falsoPhp, inteiroValidado } from './regras';

const { MENSAGENS_DOCUMENTOS: M } = Documentos;

export { Recusa };

/** Um texto grande do documento (conteúdo ou capa): a chave da versão no cache e como lê-lo. */
export interface TextoGrande {
  chave: string;
  bytes: number;
  ler: () => Promise<string>;
}

export interface PapelDoDocumento {
  doc: DocumentoLeve;
  versao: number;
  historico: boolean;
  /** Sem as partes HTML (até 16 MB cada): os tamanhos delas, para a reserva. */
  layout: LayoutLeve;
  capaLayout: LayoutLeve | null;
  conteudo: TextoGrande;
  capa: TextoGrande;
  fonte: string;
  tamanho: string;
  /** updated_at do documento, ou created_at da versão (o {{data}} do papel). */
  data: string;
}

async function lerTexto(
  db: Db,
  tabela: 'doc' | 'versao',
  coluna: 'contentHtml' | 'coverHtml',
  id: number,
): Promise<string> {
  const t = tabela === 'doc' ? docDocuments : docDocumentVersions;
  const [r] = await db.select({ v: t[coluna] }).from(t).where(eq(t.id, id)).limit(1);
  return r?.v ?? '';
}

/**
 * documents_print até a escolha do layout: documento no escopo (senão 404),
 * versão do histórico pelo número (inexistente ou sem conteúdo nem capa →
 * 404 "Versão não encontrada ou sem conteúdo do editor."), documento de
 * arquivo sem conteúdo (409 "Este documento é um arquivo enviado — use o
 * download.", aviso info) e o layout (nenhum → 500). Não lê o conteúdo, a
 * capa nem as partes HTML dos layouts: antes do teto por pessoa e da vaga,
 * só colunas leves e tamanhos (§21.6, sondas ao vivo — 40 pedidos ao papel
 * de um documento com dois cabeçalhos de 12 MB, ou 80 à rota só de
 * metadados, derrubavam o processo por falta de memória).
 */
export async function resolverPapel(
  req: FastifyRequest,
  id: number,
  versaoPedida: string,
): Promise<PapelDoDocumento> {
  const { db } = req.server.deps.banco;
  const doc = await documentoNoEscopo(req, id);
  if (!doc) throw new Recusa(404, 'nao_encontrado', M.documentoNaoEncontrado);

  const numero = inteiroValidado(versaoPedida);
  const atual = doc.currentVersion;
  const base = `docs:${doc.id}:${atual}:${doc.updatedAt}`;
  let r: Omit<PapelDoDocumento, 'layout' | 'capaLayout'> & {
    layoutId: number | null;
    capaId: number | null;
  } = {
    doc,
    versao: atual,
    historico: false,
    layoutId: doc.layoutId,
    capaId: doc.coverLayoutId,
    conteudo: {
      chave: `${base}:${doc.bytesConteudo}`,
      bytes: doc.bytesConteudo,
      ler: () => lerTexto(db, 'doc', 'contentHtml', doc.id),
    },
    capa: {
      chave: `${base}:c:${doc.bytesCapa}`,
      bytes: doc.bytesCapa,
      ler: () => lerTexto(db, 'doc', 'coverHtml', doc.id),
    },
    fonte: doc.fontFamily ?? '',
    tamanho: doc.fontSize ?? '',
    data: doc.updatedAt,
  };

  if (numero > 0 && numero !== atual) {
    const v = docDocumentVersions;
    const [linha] = await db
      .select({
        id: v.id,
        version: v.version,
        layoutId: v.layoutId,
        coverLayoutId: v.coverLayoutId,
        fontFamily: v.fontFamily,
        fontSize: v.fontSize,
        createdAt: v.createdAt,
        bytesConteudo: sql<number>`COALESCE(OCTET_LENGTH(${v.contentHtml}), 0)`.mapWith(Number),
        conteudoVazio: vazioPhpSql(v.contentHtml),
        bytesCapa: sql<number>`COALESCE(OCTET_LENGTH(${v.coverHtml}), 0)`.mapWith(Number),
        capaVazia: vazioPhpSql(v.coverHtml),
      })
      .from(v)
      .where(and(eq(v.documentId, doc.id), eq(v.version, numero)))
      .limit(1);
    if (!linha || (linha.conteudoVazio && linha.capaVazia)) {
      throw new Recusa(404, 'versao_sem_conteudo', M.versaoSemConteudo);
    }
    r = {
      ...r,
      versao: linha.version,
      historico: true,
      // versão sem layout herda o do documento; a capa, não
      layoutId: linha.layoutId ?? r.layoutId,
      capaId: linha.coverLayoutId,
      // as versões não mudam depois de gravadas (a não ser pelo ON DUPLICATE
      // KEY de uma edição simultânea no PHP): a chave leva a linha e a data
      conteudo: {
        chave: `docsv:${linha.id}:${linha.createdAt}:${linha.bytesConteudo}`,
        bytes: linha.bytesConteudo,
        ler: () => lerTexto(db, 'versao', 'contentHtml', linha.id),
      },
      capa: {
        chave: `docsv:${linha.id}:${linha.createdAt}:c:${linha.bytesCapa}`,
        bytes: linha.bytesCapa,
        ler: () => lerTexto(db, 'versao', 'coverHtml', linha.id),
      },
      fonte: linha.fontFamily ?? '',
      tamanho: linha.fontSize ?? '',
      data: linha.createdAt,
    };
  } else if (doc.source !== 'editor' && doc.bytesConteudo === 0) {
    throw new Recusa(409, 'arquivo_enviado', M.arquivoEnviadoUseDownload);
  }

  const layout = await layoutLeveOuPadrao(db, r.layoutId);
  if (!layout) throw new Recusa(500, 'sem_layout', M.nenhumLayoutCadastrado);
  const capaLayout = r.capaId ? await acharLayoutLeve(db, r.capaId) : null;
  const { layoutId: _l, capaId: _c, ...resto } = r;
  return { ...resto, layout, capaLayout };
}

/**
 * A capa como o PHP a usa: doc_cover_html_or_empty() no texto gravado (o
 * '<p><br></p>' do Quill vale vazio) e depois o sanitizador (D84, D87), as
 * duas coisas DENTRO do cache de sanitizados — a capa só é lida do banco
 * quando a versão ainda não está nele.
 *
 * §21.6, item 4: antes o "há algo visível?" do texto gravado ficava num
 * mapa à parte, de 5 000 capas; quando a chave saía do mapa e a capa
 * continuava no cache, a capa CRUA era relida do banco a cada papel — até
 * 16 MB fora do cache, da linha atual (não da versão cuja chave e cujo
 * tamanho a reserva contou), sem sanitizar nem medir. O mapa não faz falta:
 * a capa guardada é sanitizar(capaOuVazio(gravada)), e o sanitizador de ''
 * é '' — capa guardada não vazia é capa visível. A guardada vazia com o
 * texto gravado visível (só um <script>, que some na sanitização) dá o mesmo
 * papel que sem capa: sem layout de capa, o papel não desenha capa vazia
 * (capaEscolhida, como o renderHtml do PHP); com layout de capa, há capa de
 * qualquer jeito.
 */
async function capaDoPapel(req: FastifyRequest, texto: TextoGrande): Promise<string> {
  if (texto.bytes === 0) return '';
  return req.server.cargaDocumentos.cache.obter(texto.chave, async () => capaOuVazio(await texto.ler()));
}

/** O conteúdo sanitizado pelo cache (cada versão é sanitizada uma vez só). */
export function conteudoSanitizado(req: FastifyRequest, texto: TextoGrande): Promise<string> {
  if (texto.bytes === 0) return Promise.resolve('');
  return req.server.cargaDocumentos.cache.obter(texto.chave, texto.ler);
}

/**
 * As opções do papel (D84, D88): conteúdo e capa sanitizados, layouts com as
 * partes do cache (lidas do banco só quando faltam nele), metadados. Chamada
 * DEPOIS da reserva de carga.
 */
export async function opcoesDoPapel(req: FastifyRequest, p: PapelDoDocumento): Promise<OpcoesPapel> {
  const { db } = req.server.deps.banco;
  const { cache } = req.server.cargaDocumentos;
  const [conteudoHtml, capa, layout] = await Promise.all([
    conteudoSanitizado(req, p.conteudo),
    capaDoPapel(req, p.capa),
    layoutComPartesDoBanco(db, cache, p.layout),
  ]);
  const temCapa = p.capaLayout !== null || capa !== '';
  const layoutDaCapa = p.capaLayout ? await layoutComPartesDoBanco(db, cache, p.capaLayout) : null;
  const meta: MetaPapel = {
    title: p.doc.title,
    author: p.doc.criadoPor ?? '',
    date: dataBr(p.data),
    version: p.versao,
    code: p.doc.documentCode ?? '',
    sector: p.doc.setorNome ?? '',
    subtitle: p.doc.category,
  };
  return {
    titulo: p.doc.title,
    layout,
    conteudoHtml,
    capa: temCapa ? { layout: layoutDaCapa, html: capa } : null,
    fonte: p.fonte,
    tamanho: p.tamanho,
    meta,
  };
}

/** `!empty($_GET['pdf'])`: '' e '0' não pedem a impressão. */
export function pedeImpressao(valor: string): boolean {
  return !falsoPhp(valor);
}
