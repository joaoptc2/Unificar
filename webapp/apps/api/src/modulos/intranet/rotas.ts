/**
 * Rotas autenticadas da Intranet — {BASE_PATH}/api/intranet/... — porte de
 * modules/intranet/pages/{documents,editor,history,render}.php
 * (docs/piloto-intranet.md, §3.1). Cada rota declara config.perm; quando o
 * PHP exige duas permissões, a segunda é conferida no handler.
 *
 * Divergências aplicadas aqui (§4): D1 (permissão antes da existência), D2
 * (conteúdo do editor sanitizado na saída), D8 (transação com trava no
 * documento), D9 (restaurar com layout excluído), D10 (limites de coluna
 * com mensagem), D12 (REST + JSON).
 */
import { randomBytes } from 'node:crypto';
import { and, desc, eq, like } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { z } from 'zod';
import { intraDocumentVersions, intraDocuments, intraLayouts, users } from '@unificar/db';
import {
  HtmlPesadoDemais,
  configDoEditor,
  estilosParaPdf,
  montarPapel,
  renderizarPapel,
  sanitizarHtml,
  scriptPromover,
  trimPhp,
} from '@unificar/documentos';
import {
  BYTES_MAX_MEDIUMTEXT,
  ConsultaPaginaDocumento,
  ConsultaPdf,
  DadosEditor,
  ErroApi,
  ExclusaoDocumentoResposta,
  FiltroDocumentos,
  HistoricoResposta,
  ListaDocumentosResposta,
  MENSAGENS_INTRANET,
  ParamId,
  ParamVersao,
  RestauracaoResposta,
  SalvarDocumentoEntrada,
  SalvarDocumentoResposta,
  VisualizacaoDocumento,
  type LayoutNoEditor,
} from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import {
  acharLayout,
  layoutOuPadrao,
  layoutsAtivos,
  type LinhaLayout,
} from '../../nucleo/documentos/layouts';
import { dataUriDoUpload } from '../../nucleo/documentos/arquivos';
import { ambienteDoPapel, enviarPapel, novoNonce } from '../../nucleo/documentos/pagina';
import { ErroPdf } from '../../nucleo/documentos/pdf/erros';
import { bytesForaDasImagens, conferirImagens } from '../../nucleo/documentos/pdf/imagens';
import {
  Recusa,
  acharDocumentoLeve,
  amostraDaIntranet,
  documentoParaPapel,
  exigirNaIntranet,
  opcoesDoPapel,
  podeNaIntranet,
  porId,
  reservarCarga,
  reservarGravacaoGrande,
  resolverPapel,
  sanitizadoDo,
  textosAtuais,
  type DocumentoLeve,
} from './papel';
import { MAX_FONTE, MAX_TAMANHO, bytesUtf8, caracteres, coletarCamposLayout, linkPublico } from './regras';

/** Conteúdo e capa podem ter 16 MB cada; o JSON escapa aspas e barras. */
export const LIMITE_CORPO_GRAVACAO = 72 * 1024 * 1024;

/** CSP do <meta> do PDF: só data: em imagens e fontes, sem script (§5.2). */
const CSP_DO_PDF = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";

/**
 * Só no PDF do servidor (recurso novo, sem paridade a manter): um link ou
 * token longo sem ponto de quebra alargava a tabela de moldura e cortava à
 * direita TODAS as linhas do documento (achado pdf-04, herdado do PHP). O
 * "anywhere" entra na largura mínima da célula, o "break-word" não. Na
 * impressão do navegador o papel continua igual ao do PHP até a correção
 * dos dois lados juntos (docs/piloto-intranet.md, §11).
 */
const CSS_SO_DO_PDF = '.doc-content { overflow-wrap: anywhere; }';

/** Elementos (tags de abertura) do papel: a medida do trabalho do Chromium (pdf2-01). */
function contarElementos(html: string): number {
  let n = 0;
  for (let i = html.indexOf('<'); i >= 0; i = html.indexOf('<', i + 1)) {
    const c = html.charCodeAt(i + 1);
    if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122)) n++;
  }
  return n;
}

function responderRecusa(reply: FastifyReply, erro: unknown): FastifyReply {
  if (erro instanceof Recusa)
    return reply.code(erro.status).send({ erro: erro.codigo, mensagem: erro.message });
  throw erro;
}

function layoutNoEditor(l: LinhaLayout): LayoutNoEditor {
  return {
    id: l.id,
    nome: l.name,
    tamanhoPagina: l.pageSize,
    orientacao: l.orientation,
    uso: l.kind,
    config: configDoEditor(l),
  };
}

/** Nome do arquivo do PDF: ASCII no filename, UTF-8 no filename* (RFC 6266). */
function disposicaoDoPdf(titulo: string, versao: number): string {
  const base = `${titulo}-v${versao}`;
  const ascii =
    base
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9 ._-]+/g, '_')
      .trim()
      .slice(0, 150) || 'documento';
  const utf8 = encodeURIComponent(base).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}.pdf"; filename*=UTF-8''${utf8}.pdf`;
}

const erros = { 403: ErroApi, 404: ErroApi, 422: ErroApi, 500: ErroApi, 503: ErroApi } as const;

export const rotasDaIntranet: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;

  // ---------------------------------------------------------------------
  // Lista (documents.php)
  // ---------------------------------------------------------------------
  app.get(
    '/documentos',
    {
      config: { perm: 'intranet:documents.view' },
      schema: { querystring: FiltroDocumentos, response: { 200: ListaDocumentosResposta } },
    },
    async (req) => {
      const q = trimPhp(req.query.q);
      const status = req.query.status;
      const uc = alias(users, 'uc');
      const uu = alias(users, 'uu');
      const condicoes = [];
      // LIKE sem escapar % e _ (curingas valem), como o PHP.
      if (q !== '') condicoes.push(like(intraDocuments.title, `%${q}%`));
      if (status === 'draft' || status === 'published') condicoes.push(eq(intraDocuments.status, status));
      const linhas = await db
        .select({
          d: intraDocuments,
          layoutNome: intraLayouts.name,
          tamanhoPagina: intraLayouts.pageSize,
          orientacao: intraLayouts.orientation,
          criadoPor: uc.name,
          atualizadoPor: uu.name,
        })
        .from(intraDocuments)
        .leftJoin(intraLayouts, eq(intraLayouts.id, intraDocuments.layoutId))
        .leftJoin(uc, eq(uc.id, intraDocuments.createdBy))
        .leftJoin(uu, eq(uu.id, intraDocuments.updatedBy))
        .where(condicoes.length ? and(...condicoes) : undefined)
        .orderBy(desc(intraDocuments.updatedAt))
        .limit(300);
      return {
        itens: linhas.map((l) => ({
          id: l.d.id,
          titulo: l.d.title,
          status: l.d.status,
          publico: l.d.isPublic,
          linkPublico: l.d.isPublic ? linkPublico(config, l.d.publicToken) : null,
          layout:
            l.layoutNome !== null
              ? { nome: l.layoutNome, tamanhoPagina: l.tamanhoPagina!, orientacao: l.orientacao! }
              : null,
          versaoAtual: l.d.currentVersion,
          atualizadoEm: l.d.updatedAt,
          atualizadoPor: l.atualizadoPor ?? l.criadoPor ?? null,
        })),
      };
    },
  );

  // Exclusão: documents.delete na rota, documents.view no handler (R17).
  app.delete(
    '/documentos/:id',
    {
      config: { perm: 'intranet:documents.delete' },
      schema: { params: ParamId, response: { 200: ExclusaoDocumentoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        await exigirNaIntranet(req, 'documents.view');
      } catch (e) {
        return responderRecusa(reply, e);
      }
      const doc = await acharDocumentoLeve(db, porId(req.params.id));
      if (!doc) return { excluido: false, mensagem: null };
      // As versões vão junto (ON DELETE CASCADE).
      await db.delete(intraDocuments).where(eq(intraDocuments.id, doc.id));
      await autenticado(req).auditar('intranet.document_delete', 'intra_documents', doc.id, {
        title: doc.title,
      });
      return { excluido: true, mensagem: MENSAGENS_INTRANET.documentoExcluido };
    },
  );

  // ---------------------------------------------------------------------
  // Editor (editor.php)
  // ---------------------------------------------------------------------
  async function dadosDoEditor(req: Parameters<typeof autenticado>[0], doc: DocumentoLeve | null) {
    const [pagina, capa] = await Promise.all([layoutsAtivos(db, 'page'), layoutsAtivos(db, 'cover')]);
    const atual = await layoutOuPadrao(db, doc ? doc.layoutId : null);
    // D2: sai sanitizado (o PHP entrega ao editor como está no banco) — pelo
    // cache da versão, o mesmo do papel (seg-03): abrir de novo não sanitiza de novo.
    const textos = doc ? textosAtuais(db, doc) : null;
    const [conteudoHtml, capaHtml] = textos
      ? await Promise.all([
          sanitizadoDo(req, textos.conteudo),
          // a capa no editor é o texto da coluna sanitizado, sem o trim do intra_cover_for
          textos.capa.bytes === 0
            ? ''
            : req.server.cargaDocumentos.cache.obter(`editor:${textos.capa.chave}`, textos.capa.ler),
        ])
      : ['', ''];
    return {
      documento: doc
        ? {
            id: doc.id,
            titulo: doc.title,
            layoutId: doc.layoutId,
            capaLayoutId: doc.coverLayoutId,
            conteudoHtml,
            capaHtml,
            fonte: doc.fontFamily,
            tamanho: doc.fontSize,
            status: doc.status,
            publico: doc.isPublic,
            linkPublico: doc.isPublic ? linkPublico(config, doc.publicToken) : null,
            versaoAtual: doc.currentVersion,
          }
        : null,
      layoutsPagina: pagina.map(layoutNoEditor),
      layoutsCapa: capa.map(layoutNoEditor),
      layoutAtualId: atual ? atual.id : null,
      configAtual: configDoEditor(atual),
    };
  }

  app.get(
    '/editor',
    { config: { perm: 'intranet:documents.create' }, schema: { response: { 200: DadosEditor } } },
    async (req) => dadosDoEditor(req, null),
  );

  app.get(
    '/editor/:id',
    {
      config: { perm: 'intranet:documents.edit' },
      schema: { params: ParamId, response: { 200: DadosEditor, ...erros } },
    },
    async (req, reply) => {
      const doc = await acharDocumentoLeve(db, porId(req.params.id));
      if (!doc)
        return reply
          .code(404)
          .send({ erro: 'nao_encontrado', mensagem: MENSAGENS_INTRANET.documentoNaoEncontrado });
      try {
        // documento grande: teto por pessoa e vaga, até a resposta sair
        await reservarCarga(
          req,
          reply,
          `pessoa:${autenticado(req).usuario.id}`,
          doc.bytesConteudo + doc.bytesCapa,
        );
      } catch (e) {
        return responderRecusa(reply, e);
      }
      return dadosDoEditor(req, doc);
    },
  );

  // ---------------------------------------------------------------------
  // Gravação (editor.php, POST)
  // ---------------------------------------------------------------------
  type Entrada = z.infer<typeof SalvarDocumentoEntrada>;

  /** Validação na ordem do PHP (R26) e depois os limites de coluna (D10). */
  async function prepararGravacao(req: Parameters<typeof autenticado>[0], e: Entrada) {
    const titulo = trimPhp(e.titulo);
    const nota = trimPhp(e.nota);
    const recusa = (mensagem: string) => new Recusa(422, 'validacao', mensagem);
    // seg-08: marcação densa demais é recusada antes de a árvore passar do
    // teto (antes, 8 MB de '<p>a</p>' derrubavam o processo inteiro).
    const denso = (mensagem: (teto: number) => string) => (erro: unknown) => {
      if (erro instanceof HtmlPesadoDemais) return recusa(mensagem(erro.teto));
      return erro;
    };
    let conteudo: string;
    try {
      conteudo = sanitizarHtml(e.conteudoHtml);
    } catch (erro) {
      throw denso(MENSAGENS_INTRANET.conteudoDenso)(erro);
    }
    const campos = await coletarCamposLayout(db, {
      layoutId: e.layoutId,
      capaLayoutId: e.capaLayoutId,
      fonte: e.fonte,
      tamanho: e.tamanho,
      capaHtml: e.capaHtml,
    }).catch((erro: unknown) => {
      throw denso(MENSAGENS_INTRANET.capaDensa)(erro);
    });
    if (titulo === '') throw recusa(MENSAGENS_INTRANET.informeTitulo);
    if (campos.layoutId === null) throw recusa(MENSAGENS_INTRANET.semLayoutAtivo);
    if (caracteres(titulo) > 200) throw recusa(MENSAGENS_INTRANET.tituloLongo);
    if (caracteres(nota) > 255) throw recusa(MENSAGENS_INTRANET.notaLonga);
    if (bytesUtf8(conteudo) > BYTES_MAX_MEDIUMTEXT) throw recusa(MENSAGENS_INTRANET.conteudoGrande);
    if (campos.capaHtml !== null && bytesUtf8(campos.capaHtml) > BYTES_MAX_MEDIUMTEXT) {
      throw recusa(MENSAGENS_INTRANET.capaGrande);
    }
    // D10 (fid-04): fonte ou tamanho da lista do layout que não cabem na coluna — no PHP, erro 500.
    if (caracteres(campos.fonte ?? '') > MAX_FONTE) throw recusa(MENSAGENS_INTRANET.fonteLonga);
    if (caracteres(campos.tamanho ?? '') > MAX_TAMANHO) throw recusa(MENSAGENS_INTRANET.tamanhoLongo);
    const podePublicar = await podeNaIntranet(req, 'documents.publish');
    return {
      titulo,
      nota,
      conteudo,
      campos,
      podePublicar,
      status: podePublicar && e.status === 'published' ? ('published' as const) : ('draft' as const),
      publico: podePublicar && e.publico,
    };
  }

  /** O "?:" do PHP sobre a nota: vazio e "0" contam como sem nota. */
  const notaOuNada = (nota: string) => (nota !== '' && nota !== '0' ? nota : null);

  app.post(
    '/documentos',
    {
      config: { perm: 'intranet:documents.create' },
      bodyLimit: LIMITE_CORPO_GRAVACAO,
      // depois da permissão (hooks do contexto) e antes de ler o corpo (seg-08)
      onRequest: reservarGravacaoGrande,
      schema: { body: SalvarDocumentoEntrada, response: { 200: SalvarDocumentoResposta, ...erros } },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      let g;
      try {
        g = await prepararGravacao(req, req.body);
      } catch (e) {
        return responderRecusa(reply, e);
      }
      // D8: documento e versão 1 juntos — no PHP, uma falha na versão deixava o documento sem histórico.
      const id = await db.transaction(async (tx) => {
        const [r] = await tx.insert(intraDocuments).values({
          title: g.titulo,
          layoutId: g.campos.layoutId,
          coverLayoutId: g.campos.capaLayoutId,
          contentHtml: g.conteudo,
          coverHtml: g.campos.capaHtml,
          fontFamily: g.campos.fonte,
          fontSize: g.campos.tamanho,
          status: g.status,
          isPublic: g.publico,
          publicToken: randomBytes(16).toString('hex'),
          currentVersion: 1,
          createdBy: ctx.usuario.id,
          updatedBy: ctx.usuario.id,
        });
        await tx.insert(intraDocumentVersions).values({
          documentId: r.insertId,
          version: 1,
          title: g.titulo,
          layoutId: g.campos.layoutId,
          coverLayoutId: g.campos.capaLayoutId,
          contentHtml: g.conteudo,
          coverHtml: g.campos.capaHtml,
          fontFamily: g.campos.fonte,
          fontSize: g.campos.tamanho,
          note: notaOuNada(g.nota) ?? MENSAGENS_INTRANET.notaCriacao,
          createdBy: ctx.usuario.id,
        });
        return r.insertId;
      });
      await ctx.auditar('intranet.document_create', 'intra_documents', id, { title: g.titulo });
      return { id, versaoAtual: 1, versaoRegistrada: true, mensagem: MENSAGENS_INTRANET.documentoCriado };
    },
  );

  app.put(
    '/documentos/:id',
    {
      config: { perm: 'intranet:documents.edit' },
      bodyLimit: LIMITE_CORPO_GRAVACAO,
      onRequest: reservarGravacaoGrande,
      schema: {
        params: ParamId,
        body: SalvarDocumentoEntrada,
        response: { 200: SalvarDocumentoResposta, ...erros },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      if (!(await acharDocumentoLeve(db, porId(req.params.id)))) {
        return reply
          .code(404)
          .send({ erro: 'nao_encontrado', mensagem: MENSAGENS_INTRANET.documentoNaoEncontrado });
      }
      let g;
      try {
        g = await prepararGravacao(req, req.body);
      } catch (e) {
        return responderRecusa(reply, e);
      }
      // D8: trava a linha do documento — dois salvamentos ao mesmo tempo
      // viram duas versões em sequência, e não um erro 500 na chave única.
      const r = await db.transaction(async (tx) => {
        const [doc] = await tx
          .select()
          .from(intraDocuments)
          .where(eq(intraDocuments.id, req.params.id))
          .for('update');
        if (!doc) return null;
        // R31: status e is_public não contam como alteração.
        const mudou =
          g.titulo !== doc.title ||
          g.conteudo !== (doc.contentHtml ?? '') ||
          g.campos.layoutId !== doc.layoutId ||
          g.campos.capaLayoutId !== doc.coverLayoutId ||
          (g.campos.capaHtml ?? '') !== (doc.coverHtml ?? '') ||
          (g.campos.fonte ?? '') !== (doc.fontFamily ?? '') ||
          (g.campos.tamanho ?? '') !== (doc.fontSize ?? '');
        let versao = doc.currentVersion;
        if (mudou) {
          versao++;
          await tx.insert(intraDocumentVersions).values({
            documentId: doc.id,
            version: versao,
            title: g.titulo,
            layoutId: g.campos.layoutId,
            coverLayoutId: g.campos.capaLayoutId,
            contentHtml: g.conteudo,
            coverHtml: g.campos.capaHtml,
            fontFamily: g.campos.fonte,
            fontSize: g.campos.tamanho,
            note: notaOuNada(g.nota),
            createdBy: ctx.usuario.id,
          });
        }
        // R33: UPDATE sempre; updated_at é do banco e só muda se algum valor mudar.
        await tx
          .update(intraDocuments)
          .set({
            title: g.titulo,
            layoutId: g.campos.layoutId,
            coverLayoutId: g.campos.capaLayoutId,
            contentHtml: g.conteudo,
            coverHtml: g.campos.capaHtml,
            fontFamily: g.campos.fonte,
            fontSize: g.campos.tamanho,
            status: g.podePublicar ? g.status : doc.status,
            isPublic: g.podePublicar ? g.publico : doc.isPublic,
            currentVersion: versao,
            updatedBy: ctx.usuario.id,
          })
          .where(eq(intraDocuments.id, doc.id));
        return { versao, mudou };
      });
      if (!r)
        return reply
          .code(404)
          .send({ erro: 'nao_encontrado', mensagem: MENSAGENS_INTRANET.documentoNaoEncontrado });
      await ctx.auditar('intranet.document_update', 'intra_documents', req.params.id, {
        v: r.versao,
        note: g.nota,
      });
      return {
        id: req.params.id,
        versaoAtual: r.versao,
        versaoRegistrada: r.mudou,
        mensagem: r.mudou
          ? MENSAGENS_INTRANET.salvoComVersao(r.versao)
          : MENSAGENS_INTRANET.salvoSemAlteracoes,
      };
    },
  );

  // ---------------------------------------------------------------------
  // Histórico (history.php)
  // ---------------------------------------------------------------------
  app.get(
    '/documentos/:id/historico',
    {
      config: { perm: 'intranet:history.view' },
      schema: { params: ParamId, response: { 200: HistoricoResposta, ...erros } },
    },
    async (req, reply) => {
      const doc = await acharDocumentoLeve(db, porId(req.params.id));
      if (!doc)
        return reply
          .code(404)
          .send({ erro: 'nao_encontrado', mensagem: MENSAGENS_INTRANET.documentoNaoEncontrado });
      const l = alias(intraLayouts, 'l');
      const cl = alias(intraLayouts, 'cl');
      const versoes = await db
        .select({
          v: intraDocumentVersions,
          autor: users.name,
          layoutNome: l.name,
          capaNome: cl.name,
        })
        .from(intraDocumentVersions)
        .leftJoin(users, eq(users.id, intraDocumentVersions.createdBy))
        .leftJoin(l, eq(l.id, intraDocumentVersions.layoutId))
        .leftJoin(cl, eq(cl.id, intraDocumentVersions.coverLayoutId))
        .where(eq(intraDocumentVersions.documentId, doc.id))
        .orderBy(desc(intraDocumentVersions.version));
      return {
        documento: { id: doc.id, titulo: doc.title, versaoAtual: doc.currentVersion },
        versoes: versoes.map((x) => ({
          versao: x.v.version,
          titulo: x.v.title,
          nota: x.v.note,
          layoutNome: x.layoutNome,
          capaNome: x.capaNome,
          fonte: x.v.fontFamily,
          tamanho: x.v.fontSize,
          autor: x.autor,
          criadoEm: x.v.createdAt,
        })),
      };
    },
  );

  // Restauração: history.restore na rota, history.view no handler (R44); não exige documents.edit.
  app.post(
    '/documentos/:id/versoes/:versao/restaurar',
    {
      config: { perm: 'intranet:history.restore' },
      schema: { params: ParamVersao, response: { 200: RestauracaoResposta, ...erros } },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      try {
        await exigirNaIntranet(req, 'history.view');
      } catch (e) {
        return responderRecusa(reply, e);
      }
      const { id, versao } = req.params;
      const r = await db.transaction(async (tx) => {
        const [doc] = await tx.select().from(intraDocuments).where(eq(intraDocuments.id, id)).for('update');
        if (!doc) return 'sem_documento' as const;
        const [v] = await tx
          .select()
          .from(intraDocumentVersions)
          .where(and(eq(intraDocumentVersions.documentId, id), eq(intraDocumentVersions.version, versao)))
          .limit(1);
        if (!v) return null;
        // D9: layout ou capa excluídos viram NULL (no PHP, erro 500 e versão órfã).
        const existe = async (lid: number | null) =>
          lid !== null && (await acharLayout(tx, lid)) ? lid : null;
        const layoutId = await existe(v.layoutId);
        const capaLayoutId = await existe(v.coverLayoutId);
        const nova = doc.currentVersion + 1;
        await tx.insert(intraDocumentVersions).values({
          documentId: id,
          version: nova,
          title: v.title,
          layoutId,
          coverLayoutId: capaLayoutId,
          contentHtml: v.contentHtml,
          coverHtml: v.coverHtml,
          fontFamily: v.fontFamily,
          fontSize: v.fontSize,
          note: MENSAGENS_INTRANET.notaRestauracao(versao),
          createdBy: ctx.usuario.id,
        });
        // R46: copia o que a versão guardou, sem sanitizar de novo (a saída sanitiza).
        await tx
          .update(intraDocuments)
          .set({
            title: v.title,
            layoutId,
            coverLayoutId: capaLayoutId,
            contentHtml: v.contentHtml,
            coverHtml: v.coverHtml,
            fontFamily: v.fontFamily,
            fontSize: v.fontSize,
            currentVersion: nova,
            updatedBy: ctx.usuario.id,
          })
          .where(eq(intraDocuments.id, id));
        return nova;
      });
      if (r === 'sem_documento') {
        return reply
          .code(404)
          .send({ erro: 'nao_encontrado', mensagem: MENSAGENS_INTRANET.documentoNaoEncontrado });
      }
      if (r === null) return { restaurado: false as const, mensagem: null };
      await ctx.auditar('intranet.document_restore', 'intra_documents', id, { restored: versao, new: r });
      return {
        restaurado: true as const,
        versaoRestaurada: versao,
        novaVersao: r,
        mensagem: MENSAGENS_INTRANET.versaoRestaurada(versao, r),
      };
    },
  );

  // ---------------------------------------------------------------------
  // Visualização, impressão e PDF (render.php)
  // ---------------------------------------------------------------------
  const permVer = ['intranet:documents.view', 'intranet:documents.export'] as const;

  app.get(
    '/documentos/:id/visualizacao',
    {
      config: { perm: permVer },
      schema: {
        params: ParamId,
        querystring: ConsultaPaginaDocumento,
        response: { 200: VisualizacaoDocumento, ...erros },
      },
    },
    async (req, reply) => {
      try {
        // Só metadados: nem lê nem sanitiza o conteúdo (pdf-03).
        const p = await resolverPapel(req, req.params.id, req.query.modo, req.query.v);
        return {
          id: p.doc.id,
          titulo: p.titulo,
          versao: p.versao,
          versaoAtual: p.doc.currentVersion,
          versaoDoHistorico: p.versao !== p.doc.currentVersion,
          podeExportar: await podeNaIntranet(req, 'documents.export'),
          podeEditar: (await podeNaIntranet(req, 'documents.edit')) && p.versao === p.doc.currentVersion,
        };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  app.get(
    '/documentos/:id/pagina',
    { config: { perm: permVer }, schema: { params: ParamId, querystring: ConsultaPaginaDocumento } },
    async (req, reply) => {
      try {
        const p = await documentoParaPapel(req, reply, req.params.id, req.query.modo, req.query.v);
        const nonce = novoNonce();
        const amb = await ambienteDoPapel(app.deps, autenticado(req).sessao.hospitalId, { nonce });
        // Sem barra e sem autoimpressão: as duas ficam na tela (D7).
        return enviarPapel(reply, config, renderizarPapel(p.opcoes, amb), nonce);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  app.get(
    '/documentos/:id/pdf',
    {
      config: { perm: 'intranet:documents.export' },
      schema: { params: ParamId, querystring: ConsultaPdf },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      // seg-04: no máximo PDF_POR_PESSOA pedidos em andamento por pessoa
      // (gerando ou na fila) — uma pessoa não ocupa sozinha a fila de todos.
      const daPessoa = app.cargaDocumentos.pdfPorPessoa.tentar(`pessoa:${ctx.usuario.id}`);
      try {
        if (!daPessoa) throw new ErroPdf('ocupado');
        // Fila cheia: recusa antes de ler o documento e montar o papel.
        if (app.motorPdf.lotado()) throw new ErroPdf('ocupado');
        let titulo = '';
        let versao = 0;
        let documento = 0;
        // pdf-03: o papel só é montado DEPOIS de conseguir a vaga do motor.
        const limiteDoTexto = config.PDF_HTML_MAX_MB * 1024 * 1024;
        const r = await app.motorPdf.gerar(
          async () => {
            const p = await resolverPapel(req, req.params.id, 'imprimir', req.query.v);
            ({ titulo, versao } = p);
            documento = p.doc.id;
            // pdf2-03: documento grande cuja versão ainda não foi sanitizada —
            // mede o texto cru fora das imagens ANTES de sanitizar e montar o
            // papel. Sem isto, cada 422 pdf_grande de uma versão de 15 MB
            // parava o laço de eventos por 1,7–3,5 s (sanitização inteira
            // jogada fora), e alternar versões refazia tudo a cada pedido.
            const { cache } = app.cargaDocumentos;
            if (p.conteudo.bytes + p.capa.bytes > limiteDoTexto && !cache.tem(p.conteudo.chave)) {
              const [conteudo, capa] = await Promise.all([
                p.conteudo.bytes > 0 ? p.conteudo.ler() : '',
                p.capa.bytes > 0 ? p.capa.ler() : '',
              ]);
              if (bytesForaDasImagens(conteudo) + bytesForaDasImagens(capa) > limiteDoTexto) {
                throw new ErroPdf('grande');
              }
            }
            const opcoes = await opcoesDoPapel(req, p);
            // As imagens do layout vão embutidas: o Chromium do PDF não tem rede.
            const caminhos = new Set<string>();
            for (const l of [p.layout, opcoes.capa?.layout]) {
              for (const c of [l?.logoPath, l?.backgroundPath, l?.coverBackgroundPath])
                if (c) caminhos.add(c);
            }
            const embutidas = new Map<string, string>();
            await Promise.all(
              [...caminhos].map(async (c) => embutidas.set(c, await dataUriDoUpload(config, c))),
            );
            const amb = await ambienteDoPapel(app.deps, ctx.sessao.hospitalId, {
              cspMeta: CSP_DO_PDF,
              urlDe: (c) => embutidas.get(c) ?? '',
            });
            const montado = montarPapel({ ...opcoes, cssExtra: CSS_SO_DO_PDF }, amb);
            const { geometria } = montado;
            // seg-10/pdf2-02: só no PDF do servidor, os styles do papel sem as
            // propriedades caras e sem as medidas absurdas (height:3000000mm).
            const html = estilosParaPdf(montado.html);
            const { bytesFora } = conferirImagens(html, {
              megapixelsPorImagem: config.PDF_IMAGEM_MAX_MP,
              megapixelsNoTotal: config.PDF_IMAGENS_MAX_MP,
            });
            // pdf-01: recusa barata pelo tamanho do texto, antes de abrir o navegador.
            if (bytesFora > limiteDoTexto) throw new ErroPdf('grande');
            // pdf2-01: e pela estrutura — o custo do Chromium é por elemento.
            if (contarElementos(html) > config.PDF_ELEMENTOS_MAX) throw new ErroPdf('grande');
            return {
              html,
              promover: scriptPromover(geometria),
              titulo: p.titulo,
              criador: amb.org,
              pagina: { larguraMm: geometria.w, alturaMm: geometria.h },
            };
          },
          { chave: `pessoa:${ctx.usuario.id}` },
        );
        // Log de operação: sem o título (pode ter dado pessoal).
        req.log.info({ documento, paginas: r.paginas, bytes: r.pdf.length, ms: r.ms }, 'pdf gerado');
        return reply
          .type('application/pdf')
          .header('content-disposition', disposicaoDoPdf(titulo, versao))
          .send(Buffer.from(r.pdf));
      } catch (e) {
        if (e instanceof ErroPdf) {
          if (e.motivo === 'ocupado') {
            reply.header('retry-after', '5');
            req.log.warn(
              { ...app.motorPdf.estado(), daPessoa: daPessoa === null ? 'no teto' : 'livre' },
              'pdf recusado: ocupado',
            );
          }
          return reply.code(e.status).send({ erro: `pdf_${e.motivo}`, mensagem: e.message });
        }
        return responderRecusa(reply, e);
      } finally {
        daPessoa?.();
      }
    },
  );

  // Pré-visualização de layout pela Intranet (render.php:17-43, R58).
  app.get(
    '/layouts/:id/previa',
    { config: { perm: 'intranet:layouts.view' }, schema: { params: ParamId } },
    async (req, reply) => {
      const layout = await acharLayout(db, req.params.id);
      if (!layout)
        return reply
          .code(404)
          .send({ erro: 'nao_encontrado', mensagem: MENSAGENS_INTRANET.layoutNaoEncontrado });
      const nonce = novoNonce();
      const ctx = autenticado(req);
      const amb = await ambienteDoPapel(app.deps, ctx.sessao.hospitalId, { nonce });
      return enviarPapel(
        reply,
        config,
        renderizarPapel(amostraDaIntranet(layout, ctx.usuario.name), amb),
        nonce,
      );
    },
  );
};
