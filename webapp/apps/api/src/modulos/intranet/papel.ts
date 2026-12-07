/**
 * Visualização, impressão e PDF de um documento — a parte de leitura de
 * modules/intranet/pages/render.php (R48-R53) — e as amostras das
 * pré-visualizações de layout (R58, R97).
 */
import { and, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { intraDocumentVersions, intraDocuments, users, type Db } from '@unificar/db';
import {
  sanitizarHtml,
  trimPhp,
  type CapaPapel,
  type LayoutDocumento,
  type MetaPapel,
  type OpcoesPapel,
} from '@unificar/documentos';
import { MENSAGENS_INTRANET, type ModoPagina } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { layoutOuPadrao, type LinhaLayout } from '../../nucleo/documentos/layouts';
import { dataBr } from '../../nucleo/documentos/pagina';
import { capaDo } from './regras';

export type LinhaDocumento = typeof intraDocuments.$inferSelect;

/** Erro de leitura com o status e o corpo { erro, mensagem } da resposta. */
export class Recusa extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

export const naoEncontrado = (mensagem: string) => new Recusa(404, 'nao_encontrado', mensagem);
export const semPermissao = () =>
  new Recusa(403, 'permissao', 'Você não tem permissão para esta ação. Solicite ao administrador.');

export async function podeNaIntranet(req: FastifyRequest, chave: string): Promise<boolean> {
  const ctx = autenticado(req);
  return ctx.permissoes.pode(ctx.usuario.id, 'intranet', chave);
}

export async function exigirNaIntranet(req: FastifyRequest, chave: string): Promise<void> {
  if (!(await podeNaIntranet(req, chave))) throw semPermissao();
}

export async function acharDocumento(db: Db, id: number): Promise<LinhaDocumento | null> {
  const [d] = await db.select().from(intraDocuments).where(eq(intraDocuments.id, id)).limit(1);
  return d ?? null;
}

/** Nome de updated_by, senão de created_by; '' se nenhum (render.php:138). */
export async function autorDo(db: Db, doc: LinhaDocumento): Promise<string> {
  const id = doc.updatedBy ?? doc.createdBy;
  if (id === null) return '';
  const [u] = await db.select({ nome: users.name }).from(users).where(eq(users.id, id)).limit(1);
  return u?.nome ?? '';
}

export interface DocumentoParaPapel {
  doc: LinhaDocumento;
  titulo: string;
  versao: number;
  layout: LinhaLayout;
  opcoes: OpcoesPapel;
}

/**
 * render.php:84-125 — permissão do modo, existência, versão pedida (exige
 * history.view; inexistente = a atual, sem aviso), layout (nenhum → 500),
 * conteúdo e capa sanitizados na saída.
 */
export async function documentoParaPapel(
  req: FastifyRequest,
  id: number,
  modo: ModoPagina,
  versaoPedida: number,
): Promise<DocumentoParaPapel> {
  const { db } = req.server.deps.banco;
  await exigirNaIntranet(req, modo === 'imprimir' ? 'documents.export' : 'documents.view');
  const doc = await acharDocumento(db, id);
  if (!doc) throw naoEncontrado(MENSAGENS_INTRANET.documentoNaoEncontrado);

  let titulo = doc.title;
  let conteudo = doc.contentHtml ?? '';
  let versao = doc.currentVersion;
  let layoutId = doc.layoutId;
  let capa: CapaPapel | null = await capaDo(db, doc);
  let fonte = doc.fontFamily;
  let tamanho = doc.fontSize;

  if (versaoPedida > 0 && versaoPedida !== doc.currentVersion) {
    await exigirNaIntranet(req, 'history.view');
    const [v] = await db
      .select()
      .from(intraDocumentVersions)
      .where(
        and(eq(intraDocumentVersions.documentId, doc.id), eq(intraDocumentVersions.version, versaoPedida)),
      )
      .limit(1);
    if (v) {
      titulo = v.title;
      conteudo = v.contentHtml ?? '';
      versao = v.version;
      layoutId = v.layoutId ?? layoutId;
      capa = await capaDo(db, v);
      fonte = v.fontFamily;
      tamanho = v.fontSize;
    }
  }

  const layout = await layoutOuPadrao(db, layoutId);
  if (!layout) throw new Recusa(500, 'sem_layout', MENSAGENS_INTRANET.nenhumLayoutCadastrado);

  // Defesa em profundidade: sanitiza também na saída (conteúdo antigo/importado).
  const meta: MetaPapel = {
    title: titulo,
    author: await autorDo(db, doc),
    date: dataBr(doc.updatedAt),
    version: versao,
  };
  return {
    doc,
    titulo,
    versao,
    layout,
    opcoes: {
      titulo,
      layout,
      conteudoHtml: sanitizarHtml(conteudo),
      capa: capa ? { layout: capa.layout ?? null, html: sanitizarHtml(capa.html ?? '') } : null,
      fonte,
      tamanho,
      meta,
    },
  };
}

/** Amostra da pré-visualização de layout pela Intranet (render.php:17-43, R58). */
export function amostraDaIntranet(layout: LayoutDocumento & { name: string }, autor: string): OpcoesPapel {
  const amostra =
    '<h1>Documento de exemplo</h1><p>Este é um texto de demonstração para conferir o papel timbrado, ' +
    'as margens e o tamanho da página deste layout.</p><p>' +
    'Conteúdo de exemplo. '.repeat(80) +
    '</p>' +
    '<h2>Seção 2</h2><p>' +
    'Mais conteúdo de exemplo. '.repeat(120) +
    '</p>';
  const temModeloDeCapa =
    trimPhp(layout.coverHtml ?? '') !== '' && ['cover', 'both'].includes(layout.kind ?? 'both');
  return {
    titulo: `Pré-visualização — ${layout.name}`,
    layout,
    conteudoHtml: amostra,
    capa: temModeloDeCapa ? { layout, html: '' } : null,
    fonte: layout.defaultFont ?? null,
    tamanho: layout.defaultFontSize ?? null,
    meta: {
      title: 'Documento de exemplo',
      author: autor,
      version: 1,
      subtitle: 'Exemplo de capa',
      sector: 'Setor de exemplo',
      code: 'DOC-000',
    },
  };
}

/** Amostra da pré-visualização da Administração (admin_layouts.php:481-506, R97). */
export function amostraDaAdministracao(
  layout: LayoutDocumento & { name: string },
  autor: string,
): OpcoesPapel {
  const amostra =
    '<h1>Documento de exemplo</h1><p>Este é um texto de demonstração para conferir o papel timbrado, ' +
    'as margens, a imagem de fundo e o tamanho da página deste layout.</p><p>' +
    'Conteúdo de exemplo. '.repeat(90) +
    '</p>' +
    '<h2>Seção 2</h2><p>' +
    'Mais conteúdo de exemplo para forçar a quebra de página e conferir a repetição do cabeçalho, do rodapé e do fundo. '.repeat(
      40,
    ) +
    '</p>' +
    '<h2>Seção 3</h2><p>' +
    'Texto adicional. '.repeat(120) +
    '</p>';
  const temModelo = !['', '0'].includes(layout.coverHtml ?? '');
  return {
    titulo: `Pré-visualização — ${layout.name}`,
    layout,
    conteudoHtml: amostra,
    capa: temModelo ? { layout, html: '' } : null,
    meta: {
      title: 'Documento de exemplo',
      subtitle: 'Pré-visualização do layout',
      code: 'DOC-000',
      author: autor,
      version: 1,
      sector: 'Qualidade',
    },
  };
}
