/**
 * Visualização, impressão e PDF de um documento — a parte de leitura de
 * modules/intranet/pages/render.php (R48-R53) — e as amostras das
 * pré-visualizações de layout (R58, R97).
 */
import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { intraDocumentVersions, intraDocuments, users, type Db } from '@unificar/db';
import {
  REFILTRAGEM_MAX,
  medidaDoPapel,
  renderizarPapel,
  trimPhp,
  type AmbientePapel,
  type LayoutDocumento,
  type MetaPapel,
  type OpcoesPapel,
} from '@unificar/documentos';
import { MENSAGENS_INTRANET, type ModoPagina } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { Lotado, layoutComPartesDoBanco, liberarNaEntrega } from '../../nucleo/documentos/carga';
import {
  acharLayoutLeve,
  bytesDasPartes,
  layoutLeveOuPadrao,
  type LayoutLeve,
} from '../../nucleo/documentos/layouts';
import { dataBr } from '../../nucleo/documentos/pagina';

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

/**
 * As colunas do documento SEM o conteúdo e a capa (até 16 MB cada), e os
 * tamanhos dos dois. A leitura do papel, da cópia pública e do editor parte
 * daqui: o conteúdo só é lido do banco quando a versão ainda não está no
 * cache de sanitizados (seg-03, pdf-03).
 */
const COLUNAS_LEVES = {
  id: intraDocuments.id,
  title: intraDocuments.title,
  layoutId: intraDocuments.layoutId,
  coverLayoutId: intraDocuments.coverLayoutId,
  fontFamily: intraDocuments.fontFamily,
  fontSize: intraDocuments.fontSize,
  status: intraDocuments.status,
  isPublic: intraDocuments.isPublic,
  publicToken: intraDocuments.publicToken,
  currentVersion: intraDocuments.currentVersion,
  createdBy: intraDocuments.createdBy,
  updatedBy: intraDocuments.updatedBy,
  createdAt: intraDocuments.createdAt,
  updatedAt: intraDocuments.updatedAt,
  bytesConteudo: sql<number>`COALESCE(OCTET_LENGTH(${intraDocuments.contentHtml}), 0)`.mapWith(Number),
  bytesCapa: sql<number>`COALESCE(OCTET_LENGTH(${intraDocuments.coverHtml}), 0)`.mapWith(Number),
};

export type DocumentoLeve = Omit<LinhaDocumento, 'contentHtml' | 'coverHtml'> & {
  bytesConteudo: number;
  bytesCapa: number;
};

export async function acharDocumentoLeve(db: Db, onde: SQL): Promise<DocumentoLeve | null> {
  const [d] = await db.select(COLUNAS_LEVES).from(intraDocuments).where(onde).limit(1);
  return d ?? null;
}

export const porId = (id: number): SQL => eq(intraDocuments.id, id);

/** Nome de updated_by, senão de created_by; '' se nenhum (render.php:138). */
export async function autorDo(db: Db, doc: Pick<LinhaDocumento, 'updatedBy' | 'createdBy'>): Promise<string> {
  const id = doc.updatedBy ?? doc.createdBy;
  if (id === null) return '';
  const [u] = await db.select({ nome: users.name }).from(users).where(eq(users.id, id)).limit(1);
  return u?.nome ?? '';
}

/** Um texto grande do documento (conteúdo ou capa): a chave da versão no cache e como lê-lo. */
interface TextoDoDocumento {
  chave: string;
  bytes: number;
  ler: () => Promise<string>;
}

const lerColuna = async (
  db: Db,
  coluna: 'contentHtml' | 'coverHtml',
  onde: SQL,
  tabela: 'doc' | 'versao',
) => {
  const t = tabela === 'doc' ? intraDocuments : intraDocumentVersions;
  const [r] = await db.select({ v: t[coluna] }).from(t).where(onde).limit(1);
  return r?.v ?? '';
};

/** Conteúdo e capa da versão ATUAL (a linha de intra_documents). */
export function textosAtuais(
  db: Db,
  doc: DocumentoLeve,
): { conteudo: TextoDoDocumento; capa: TextoDoDocumento } {
  const base = `${doc.id}:${doc.currentVersion}:${doc.updatedAt}`;
  return {
    conteudo: {
      chave: `d:${base}:${doc.bytesConteudo}`,
      bytes: doc.bytesConteudo,
      ler: () => lerColuna(db, 'contentHtml', porId(doc.id), 'doc'),
    },
    capa: {
      chave: `dc:${base}:${doc.bytesCapa}`,
      bytes: doc.bytesCapa,
      ler: () => lerColuna(db, 'coverHtml', porId(doc.id), 'doc'),
    },
  };
}

export interface PapelResolvido {
  doc: DocumentoLeve;
  titulo: string;
  versao: number;
  /** Sem as partes HTML (até 16 MB cada): os tamanhos delas, para a reserva (§21.6). */
  layout: LayoutLeve;
  capaLayoutId: number | null;
  fonte: string | null;
  tamanho: string | null;
  conteudo: TextoDoDocumento;
  capa: TextoDoDocumento;
}

/**
 * render.php:84-118 — permissão do modo, existência, versão pedida (exige
 * history.view; inexistente = a atual, sem aviso) e layout (nenhum → 500).
 * Não lê o conteúdo nem as partes HTML do layout (só os tamanhos, §21.6): a
 * visualização (metadados) para aqui.
 */
export async function resolverPapel(
  req: FastifyRequest,
  id: number,
  modo: ModoPagina,
  versaoPedida: number,
): Promise<PapelResolvido> {
  const { db } = req.server.deps.banco;
  await exigirNaIntranet(req, modo === 'imprimir' ? 'documents.export' : 'documents.view');
  const doc = await acharDocumentoLeve(db, porId(id));
  if (!doc) throw naoEncontrado(MENSAGENS_INTRANET.documentoNaoEncontrado);
  return resolverVersao(req, doc, versaoPedida);
}

async function resolverVersao(
  req: FastifyRequest,
  doc: DocumentoLeve,
  versaoPedida: number,
): Promise<PapelResolvido> {
  const { db } = req.server.deps.banco;
  const atuais = textosAtuais(db, doc);
  let r: Omit<PapelResolvido, 'layout'> & { layoutId: number | null } = {
    doc,
    titulo: doc.title,
    versao: doc.currentVersion,
    layoutId: doc.layoutId,
    capaLayoutId: doc.coverLayoutId,
    fonte: doc.fontFamily,
    tamanho: doc.fontSize,
    conteudo: atuais.conteudo,
    capa: atuais.capa,
  };

  if (versaoPedida > 0 && versaoPedida !== doc.currentVersion) {
    await exigirNaIntranet(req, 'history.view');
    const t = intraDocumentVersions;
    const [v] = await db
      .select({
        id: t.id,
        title: t.title,
        version: t.version,
        layoutId: t.layoutId,
        coverLayoutId: t.coverLayoutId,
        fontFamily: t.fontFamily,
        fontSize: t.fontSize,
        bytesConteudo: sql<number>`COALESCE(OCTET_LENGTH(${t.contentHtml}), 0)`.mapWith(Number),
        bytesCapa: sql<number>`COALESCE(OCTET_LENGTH(${t.coverHtml}), 0)`.mapWith(Number),
      })
      .from(t)
      .where(and(eq(t.documentId, doc.id), eq(t.version, versaoPedida)))
      .limit(1);
    if (v) {
      const daVersao = eq(t.id, v.id);
      r = {
        ...r,
        titulo: v.title,
        versao: v.version,
        // render.php:109: versão sem layout herda o do documento
        layoutId: v.layoutId ?? r.layoutId,
        capaLayoutId: v.coverLayoutId,
        fonte: v.fontFamily,
        tamanho: v.fontSize,
        // as versões não mudam depois de gravadas: a chave é a linha
        conteudo: {
          chave: `v:${v.id}:${v.bytesConteudo}`,
          bytes: v.bytesConteudo,
          ler: () => lerColuna(db, 'contentHtml', daVersao, 'versao'),
        },
        capa: {
          chave: `vc:${v.id}:${v.bytesCapa}`,
          bytes: v.bytesCapa,
          ler: () => lerColuna(db, 'coverHtml', daVersao, 'versao'),
        },
      };
    }
  }

  const layout = await layoutLeveOuPadrao(db, r.layoutId);
  if (!layout) throw new Recusa(500, 'sem_layout', MENSAGENS_INTRANET.nenhumLayoutCadastrado);
  const { layoutId: _l, ...resto } = r;
  return { ...resto, layout };
}

/** Conteúdo sanitizado pelo cache (a mesma versão é sanitizada uma vez só). */
export function sanitizadoDo(req: FastifyRequest, texto: TextoDoDocumento): Promise<string> {
  if (texto.bytes === 0) return Promise.resolve('');
  return req.server.cargaDocumentos.cache.obter(texto.chave, texto.ler);
}

/** Capa sanitizada (intra_cover_for: o texto aparado; vazio e sem layout = sem capa). */
export async function capaSanitizada(
  req: FastifyRequest,
  coverLayoutId: number | null,
  texto: TextoDoDocumento,
): Promise<{ layout: LayoutLeve | null; html: string } | null> {
  const { db } = req.server.deps.banco;
  const layout = coverLayoutId ? await acharLayoutLeve(db, coverLayoutId) : null;
  const html =
    texto.bytes === 0
      ? ''
      : await req.server.cargaDocumentos.cache.obter(texto.chave, async () => trimPhp(await texto.ler()));
  if (layout === null && html === '') return null;
  return { layout, html };
}

/**
 * Reserva de carga de um documento grande (`bytes` acima de
 * PAPEL_PESADO_KB): teto por pessoa e vaga. A reserva vale até a resposta
 * terminar (a resposta inteira fica na memória até sair pelo socket).
 * Devolve se reservou (documento pequeno não reserva nada).
 */
export async function reservarCarga(
  req: FastifyRequest,
  reply: FastifyReply,
  chavePessoa: string,
  bytes: number,
  mensagem: string = MENSAGENS_INTRANET.documentoOcupado,
): Promise<boolean> {
  if (bytes <= req.server.cargaDocumentos.o.pesadoBytes) return false;
  let liberar: () => void;
  try {
    liberar = await req.server.cargaDocumentos.reservar(chavePessoa, bytes);
  } catch (e) {
    if (e instanceof Lotado) {
      const { ocupadas, naFila } = req.server.cargaDocumentos.vagas.estado();
      req.log.warn({ motivo: e.motivo, bytes, ocupadas, naFila }, 'documento grande recusado: lotado');
      reply.header('retry-after', '5');
      throw new Recusa(503, 'ocupado', mensagem);
    }
    throw e;
  }
  // Se a pessoa desistiu enquanto esperava na fila, a vaga volta na hora.
  liberarNaEntrega(reply.raw, liberar);
  return true;
}

/*
 * v3-carga_pdf-03: o que um layout põe no papel além do documento — o
 * cabeçalho, o rodapé e o modelo de capa gravados (MEDIUMTEXT, até 16 MB
 * cada) — entra na reserva de documento grande. §21.6: em bytes UTF-8 e sem
 * ler as partes: bytesDasPartes, com o OCTET_LENGTH que acharLayoutLeve traz
 * (antes, bytesDoLayout somava o texto de um layout lido inteiro).
 */

/**
 * Tudo o que está gravado e entra no papel de um documento da Intranet: o
 * conteúdo, a capa e as partes dos layouts das páginas e da capa (o tamanho
 * da reserva de documento grande, antes de sanitizar).
 */
export async function bytesGravadosDoPapel(req: FastifyRequest, p: PapelResolvido): Promise<number> {
  const { db } = req.server.deps.banco;
  const capa =
    p.capaLayoutId && p.capaLayoutId !== p.layout.id ? await acharLayoutLeve(db, p.capaLayoutId) : null;
  return p.conteudo.bytes + p.capa.bytes + bytesDasPartes(p.layout) + bytesDasPartes(capa);
}

/**
 * v3-carga_pdf-01/03: o papel da TELA com os tetos medidos ANTES de montar.
 * medirPapel diz o tamanho do papel, em bytes UTF-8, com as variáveis
 * trocadas (uma capa de 1 MB de "{{titulo}}" vira 156 MB): acima de
 * PAPEL_MAX_MB → 422 papel_grande; grande e ainda sem vaga (`reservado`: o
 * que estava gravado era pequeno) → disputa a vaga agora; e o tamanho entra
 * na soma dos papéis grandes em montagem ou à espera de entrega
 * (PAPEL_MONTAGEM_MAX_MB → 503). O papel sai como Buffer: o texto montado
 * deixa o heap do V8 na hora, e o que espera um cliente lento fica fora
 * dele, contado na soma até o fim da entrega. §21.6: tudo em bytes — a
 * medida, os tetos, a vaga e a soma; o Buffer montado é conferido de novo
 * contra PAPEL_MAX_MB (rede de segurança da medida, como no PDF). E a
 * refiltragem das variáveis em atributo (D24) tem teto próprio
 * (REFILTRAGEM_MAX): acima dele, a mesma recusa de papel grande.
 */
export async function papelDaTela(
  req: FastifyRequest,
  reply: FastifyReply,
  chave: string,
  opcoes: OpcoesPapel,
  amb: AmbientePapel,
  reservado: boolean,
): Promise<Buffer> {
  const carga = req.server.cargaDocumentos;
  const { bytes: tamanho, refiltragem } = medidaDoPapel(opcoes, amb);
  if (tamanho > carga.o.papelMaxBytes) {
    req.log.warn({ tamanho, teto: carga.o.papelMaxBytes }, 'papel recusado: grande demais');
    throw new Recusa(422, 'papel_grande', MENSAGENS_INTRANET.papelGrandeDemais);
  }
  // §21.6 item 2: variável dentro de atributo numa parte enorme — a
  // refiltragem (parse5 da parte inteira, a cada papel) pararia o laço.
  if (refiltragem > REFILTRAGEM_MAX) {
    req.log.warn(
      { tamanho, refiltragem, teto: REFILTRAGEM_MAX },
      'papel recusado: refiltragem grande demais',
    );
    throw new Recusa(422, 'papel_grande', MENSAGENS_INTRANET.papelGrandeDemais);
  }
  // §21.6, sondas ao vivo: o custo da refiltragem também pesa — um papel de
  // 909 KB (abaixo de PAPEL_PESADO_KB) com 2,3 M de refiltragem não pedia
  // vaga, cada pedido refazia o parse5 da parte, e 40 pedidos simultâneos
  // paravam o laço de eventos 4–9 s. Agora disputa a vaga e o teto por pessoa.
  if (tamanho + refiltragem > carga.o.pesadoBytes) {
    if (!reservado) await reservarCarga(req, reply, chave, tamanho + refiltragem);
    const soltar = carga.papelMontagem.tentar(tamanho);
    if (!soltar) {
      req.log.warn({ tamanho, ...carga.papelMontagem.estado() }, 'papel recusado: soma em montagem no teto');
      reply.header('retry-after', '5');
      throw new Recusa(503, 'ocupado', MENSAGENS_INTRANET.documentoOcupado);
    }
    liberarNaEntrega(reply.raw, soltar);
  }
  const papel = Buffer.from(
    renderizarPapel(opcoes, { ...amb, refiltrar: carga.refiltragens.refiltrar }),
    'utf8',
  );
  if (papel.length > carga.o.papelMaxBytes) {
    req.log.warn({ tamanho, montado: papel.length }, 'papel recusado: maior que a medida');
    throw new Recusa(422, 'papel_grande', MENSAGENS_INTRANET.papelGrandeDemais);
  }
  return papel;
}

/**
 * Hook onRequest das gravações grandes (POST/PUT de documento e de layout):
 * a mesma vaga e o mesmo teto por pessoa da leitura, reservados ANTES de ler
 * o corpo — pelo Content-Length; sem ele (corpo em partes), conta como
 * grande. Antes, só a leitura tinha vaga: dez gravações de 16 MB ao mesmo
 * tempo, cada uma com o corpo, o JSON e a sanitização na memória, não tinham
 * fila nenhuma (achado seg-08).
 */
export async function reservarGravacaoGrande(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const declarado = Number(req.headers['content-length']);
  const bytes = Number.isFinite(declarado) ? declarado : Number.MAX_SAFE_INTEGER;
  try {
    await reservarCarga(req, reply, `pessoa:${autenticado(req).usuario.id}`, bytes);
  } catch (e) {
    if (!(e instanceof Recusa)) throw e;
    await reply.code(e.status).send({ erro: e.codigo, mensagem: e.message });
  }
}

export interface DocumentoParaPapel extends PapelResolvido {
  opcoes: OpcoesPapel;
  /** A vaga de documento grande já foi tomada pelo que está gravado (papelDaTela não pede de novo). */
  reservado: boolean;
}

/**
 * As opções do papel: conteúdo e capa sanitizados (D2/R51, pelo cache), o
 * cabeçalho, o rodapé e o modelo de capa dos layouts também pelo cache
 * (item 26) e os metadados.
 */
export async function opcoesDoPapel(req: FastifyRequest, p: PapelResolvido): Promise<OpcoesPapel> {
  const { db } = req.server.deps.banco;
  const { cache } = req.server.cargaDocumentos;
  const [conteudoHtml, capa, autor, layout] = await Promise.all([
    sanitizadoDo(req, p.conteudo),
    capaSanitizada(req, p.capaLayoutId, p.capa),
    autorDo(db, p.doc),
    layoutComPartesDoBanco(db, cache, p.layout),
  ]);
  const layoutDaCapa = capa?.layout ? await layoutComPartesDoBanco(db, cache, capa.layout) : null;
  const meta: MetaPapel = {
    title: p.titulo,
    author: autor,
    date: dataBr(p.doc.updatedAt),
    version: p.versao,
  };
  return {
    titulo: p.titulo,
    layout,
    conteudoHtml,
    capa: capa ? { layout: layoutDaCapa, html: capa.html ?? '' } : null,
    fonte: p.fonte,
    tamanho: p.tamanho,
    meta,
  };
}

/**
 * render.php:84-125 — resolverPapel + reserva de carga (documento grande) +
 * conteúdo e capa sanitizados na saída (pelo cache).
 */
export async function documentoParaPapel(
  req: FastifyRequest,
  reply: FastifyReply,
  id: number,
  modo: ModoPagina,
  versaoPedida: number,
): Promise<DocumentoParaPapel> {
  const p = await resolverPapel(req, id, modo, versaoPedida);
  const reservado = await reservarCarga(
    req,
    reply,
    `pessoa:${autenticado(req).usuario.id}`,
    await bytesGravadosDoPapel(req, p),
  );
  return { ...p, opcoes: await opcoesDoPapel(req, p), reservado };
}

/** A cópia pública: o documento já achado pelo token, sempre a versão ATUAL (R56). */
export async function papelPublico(req: FastifyRequest, doc: DocumentoLeve): Promise<PapelResolvido> {
  const { db } = req.server.deps.banco;
  const atuais = textosAtuais(db, doc);
  const layout = await layoutLeveOuPadrao(db, doc.layoutId);
  if (!layout) throw new Recusa(500, 'sem_layout', MENSAGENS_INTRANET.nenhumLayoutCadastrado);
  return {
    doc,
    titulo: doc.title,
    versao: doc.currentVersion,
    layout,
    capaLayoutId: doc.coverLayoutId,
    fonte: doc.fontFamily,
    tamanho: doc.fontSize,
    conteudo: atuais.conteudo,
    capa: atuais.capa,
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
