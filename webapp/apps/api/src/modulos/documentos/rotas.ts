/**
 * Rotas autenticadas dos Documentos (parte 1) — {BASE_PATH}/api/documentos/...
 * — porte de modules/documentos/controllers/documents.php
 * (docs/porte-documentos.md, §3.1). Cada rota declara config.perm; a
 * auditoria vai no formato do audit_log() do módulo (D123: ação sem ponto,
 * entidade e id nulos, detalhes em texto "chave=valor, ...").
 *
 * Divergências aplicadas aqui (§4): X2 (remover confere escopo e
 * existência), X3 (IP da ciência pelo proxy de confiança), X4 (setor
 * inativo mantido na edição), X6 (limites de coluna com mensagem), X7 (413),
 * X8 (Content-Disposition seguro), X9 (erros sem esvaziar a tela), X10
 * (transação), X11 (PDF no servidor), X12 (barra fora do papel), X13
 * (colunas da lista), X14 (tetos de envio e download).
 */
import multipart from '@fastify/multipart';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { docDocumentCategories, docDocumentVersions, docDocuments, type Db } from '@unificar/db';
import { HtmlPesadoDemais, configDoEditor, scriptPromover, trimPhp } from '@unificar/documentos';
import {
  BYTES_MAX_MEDIUMTEXT,
  Documentos,
  ErroApi,
  MENSAGENS_INTRANET,
  ParamId,
  inteiroPhp,
  type LayoutNoEditor,
} from '@unificar/shared';
import { autenticado, pedidoDeNavegacao } from '../../contextos/autenticado';
import { ipDoCliente } from '../../nucleo/auditoria';
import { diasAte, hojeSaoPaulo } from '../../nucleo/datas';
import {
  Lotado,
  PorChave,
  liberarNaEntrega,
  liberarNoFim,
  type Liberar,
} from '../../nucleo/documentos/carga';
import {
  acharLayoutLeve,
  bytesDasPartes,
  layoutsAtivosDoEditor,
  type LayoutDoEditor,
} from '../../nucleo/documentos/layouts';
import { ambienteDoPapel, enviarPapel, novoNonce } from '../../nucleo/documentos/pagina';
import { ErroPdf } from '../../nucleo/documentos/pdf/erros';
import { bytesForaDasImagens } from '../../nucleo/documentos/pdf/imagens';
import {
  imagensCertasNoPapel,
  montarPapelDoPdf,
  tamanhosDasImagens,
} from '../../nucleo/documentos/pdf/papelDoPdf';
import { papelDaTela, reservarCarga } from '../intranet/papel';
import {
  EnvioInterrompido,
  PedidoRecusado,
  apagarSemErro,
  contarBytesDoPedido,
  enviarArquivo,
  gravarArquivo,
  lerFormularioEmFluxo,
  pastaDaUnidade,
  pedidoGrandeDemais,
  validarArquivo,
  type ArquivoGravado,
} from './arquivos';
import {
  categoriasDaLista,
  confirmacoesDoDocumento,
  contarDocumentos,
  documentoNoEscopo,
  linhaDoTempo,
  listarDocumentos,
  versoesDoDocumento,
  totalDeVersoes,
  notaParaTela,
  vazioPhpSql,
  type DocumentoLeve,
  type FiltroLista,
} from './consultas';
import { arquivoCsv, carimboSaoPaulo, semFormula } from './csv';
import { acharSetorAtivo, escopoDe, setorEmFoco, setorPermitido, setoresOferecidos } from './escopo';
import {
  Recusa,
  conteudoSanitizado,
  opcoesDoPapel,
  pedeImpressao,
  resolverPapel,
  type PapelDoDocumento,
} from './papel';
import {
  ajustarParaEdicao,
  coletarFormulario,
  falsoPhp,
  foraDoBanco,
  limitesDeColuna,
  limparPhp,
  validarFormulario,
  type DadosColetados,
} from './regras';
import { rotasDosIndicadores } from './indicadores/rotas';
import { rotasDaConfiguracao } from './rotasConfiguracao';
import { rotasDeNotificacoes } from './rotasNotificacoes';
import {
  antesDaEdicao,
  capaGravadaVisivel,
  confirmarCiencia,
  diferencas,
  guardarVersao,
  houveMudanca,
  marcarRevisado,
  mudarStatus,
  registrarEvento,
  subirVersao,
  type StatusGravavel,
} from './versoes';

const D = Documentos;
const M = D.MENSAGENS_DOCUMENTOS;

const erros = {
  403: ErroApi,
  404: ErroApi,
  409: ErroApi,
  413: ErroApi,
  429: ErroApi,
  500: ErroApi,
  503: ErroApi,
} as const;

/** Campos de texto aceitos no multipart da gravação (o resto é ignorado, como campos a mais no POST do PHP). */
const CAMPOS_DO_FORMULARIO = new Set(Object.keys(D.CamposDocumento.shape));

/** Teto de cada campo de texto do multipart: o conteúdo e a capa cabem num MEDIUMTEXT, e um byte a mais diz "passou". */
const BYTES_MAX_CAMPO = BYTES_MAX_MEDIUMTEXT + 1;

/** audit_log() do módulo: ação sem ponto, entidade e id nulos, detalhes em texto (D123). */
function auditar(req: FastifyRequest, acao: string, detalhes: string): Promise<void> {
  return autenticado(req).auditar(acao, null, null, detalhes);
}

function pode(req: FastifyRequest, chave: string): Promise<boolean> {
  const ctx = autenticado(req);
  return ctx.permissoes.pode(ctx.usuario.id, 'documentos', chave);
}

function recusar(reply: FastifyReply, e: unknown): FastifyReply {
  // v3-lgpd_logs-02: o cliente desistiu do envio; nada de stack nem nível error.
  if (e instanceof EnvioInterrompido) reply.request.log.info('envio interrompido pelo cliente');
  if (e instanceof Recusa || e instanceof PedidoRecusado) {
    return reply.code(e.status).send({ erro: e.codigo, mensagem: e.message });
  }
  throw e;
}

const naoEncontrado = (reply: FastifyReply) =>
  reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.documentoNaoEncontrado });

/**
 * seg-01: os destinos de Sec-Fetch-Dest de uma navegação (a aba, o iframe do
 * papel) e de um fetch da tela (CSV e PDF por api.baixar). Sem o cabeçalho
 * (navegador antigo, curl) também passa.
 */
const DESTINOS_DE_NAVEGACAO = new Set(['', 'document', 'iframe', 'frame', 'empty']);

/**
 * seg-01: hook onRequest das rotas GET que auditam só por serem chamadas
 * (download, download de versão, CSV, papel com impressão e PDF). Um <img>
 * (ou CSS, script, mídia, fonte, objeto) com o endereço dessas rotas, posto
 * no conteúdo de um documento, fazia o navegador de quem abre o documento
 * gravar na auditoria, em nome dele, downloads, exportações e impressões que
 * ninguém fez. O subrecurso recebe 403 sem ler nada nem auditar (X18).
 */
async function semSubrecurso(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
  const destino: unknown = req.headers['sec-fetch-dest'];
  const primeiro: unknown = Array.isArray(destino) ? destino[0] : destino;
  const valor = typeof primeiro === 'string' ? primeiro.trim().toLowerCase() : '';
  if (DESTINOS_DE_NAVEGACAO.has(valor)) return;
  return reply.code(403).send({ erro: 'subrecurso', mensagem: M.subrecursoRecusado });
}

/**
 * Trava a linha do documento até o fim da transação (X10) e confere de novo,
 * já com a trava, o que documentoNoEscopo conferiu antes dela (seg-02): quem
 * esperou a trava de outra gravação não pode aprovar, editar ou remover um
 * documento que, enquanto esperava, foi removido ou saiu do seu escopo de
 * setores. null = o documento some para a pessoa (404, nada gravado nem
 * auditado). Devolve o setor e o intervalo de revisão lidos com a trava.
 */
async function travarNoEscopo(tx: Db, req: FastifyRequest, id: number) {
  const [r] = await tx
    .select({ sectorId: docDocuments.sectorId, reviewIntervalMonths: docDocuments.reviewIntervalMonths })
    .from(docDocuments)
    .where(
      and(
        eq(docDocuments.id, id),
        eq(docDocuments.hospitalId, autenticado(req).sessao.hospitalId),
        isNull(docDocuments.deletedAt),
      ),
    )
    .for('update');
  if (!r || !setorPermitido(await escopoDe(req), r.sectorId)) return null;
  return r;
}

/** "(int) query('page', 1)" e o paginate() do módulo: menor que 1 vira 1, maior que o total vira a última. */
function paginar(total: number, pedida: string) {
  const porPagina = D.POR_PAGINA_DOCUMENTOS;
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const pagina = Math.min(Math.max(1, inteiroPhp(pedida)), paginas);
  return { total, pagina, paginas, porPagina, deslocamento: (pagina - 1) * porPagina };
}

function layoutNoEditor(l: LayoutDoEditor): LayoutNoEditor {
  return {
    id: l.id,
    nome: l.name,
    tamanhoPagina: l.pageSize,
    orientacao: l.orientation,
    uso: l.kind,
    config: configDoEditor(l),
  };
}

/** Nome do PDF: ASCII no filename, UTF-8 no filename* (RFC 6266). */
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

/**
 * Tudo o que está gravado e entra no papel: o conteúdo, a capa e as partes
 * dos layouts das páginas e da capa (v3-carga_pdf-03) — a reserva de
 * documento grande e o primeiro teto do PDF, antes de ler ou sanitizar.
 */
function bytesGravadosDoPapel(p: PapelDoDocumento): number {
  const capa = p.capaLayout && p.capaLayout.id !== p.layout.id ? p.capaLayout : null;
  return p.conteudo.bytes + p.capa.bytes + bytesDasPartes(p.layout) + bytesDasPartes(capa);
}

export const rotasDosDocumentos: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;
  const base = config.BASE_PATH;

  // Envio em fluxo (§6.1): 1 arquivo de até 50 MiB, até 40 campos de até 16 MiB + 1.
  await app.register(multipart, {
    throwFileSizeLimit: false,
    limits: {
      fileSize: D.UPLOAD_DOCUMENTOS.bytesMaxArquivo,
      files: 1,
      fields: 40,
      fieldSize: BYTES_MAX_CAMPO,
      parts: 41,
    },
  });

  // X14: envios em andamento por pessoa e no processo, e downloads por pessoa.
  const enviosPorPessoa = new PorChave(config.DOCUMENTOS_ENVIOS_POR_PESSOA);
  const enviosNoProcesso = new PorChave(config.DOCUMENTOS_ENVIOS_MAX);
  const { downloadsPorPessoa } = app.cargaDocumentos;

  /**
   * Hook onRequest das gravações (depois da permissão e do CSRF, antes de
   * ler o corpo): pedido acima de 55 MiB → 413 (X7); envios demais → 429
   * (X14). As vagas valem até a resposta sair.
   */
  async function reservarEnvio(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
    if (pedidoGrandeDemais(req)) {
      reply.header('connection', 'close');
      return reply.code(413).send({ erro: 'grande', mensagem: M.pedidoGrande });
    }
    const daPessoa = enviosPorPessoa.tentar(`pessoa:${autenticado(req).usuario.id}`);
    const doProcesso = daPessoa ? enviosNoProcesso.tentar('todos') : null;
    if (!daPessoa || !doProcesso) {
      daPessoa?.();
      reply.header('retry-after', '5');
      return reply.code(429).send({ erro: 'ocupado', mensagem: M.enviosDemais });
    }
    const liberar = () => {
      daPessoa();
      doProcesso();
    };
    reply.raw.once('finish', liberar);
    reply.raw.once('close', liberar);
  }

  // ---------------------------------------------------------------------
  // Listas (D19–D30)
  // ---------------------------------------------------------------------

  async function lista(req: FastifyRequest, f: Omit<FiltroLista, 'foco'>, pagina: string) {
    const foco = await setorEmFoco(req);
    const filtro = { ...f, foco: foco.id };
    const total = await contarDocumentos(req, filtro);
    const p = paginar(total, pagina);
    const [linhas, categorias] = await Promise.all([
      listarDocumentos(req, filtro, p.porPagina, p.deslocamento),
      categoriasDaLista(req, f.controlados),
    ]);
    const hoje = hojeSaoPaulo();
    return {
      itens: linhas.map((l) => ({
        id: l.id,
        titulo: l.titulo,
        codigo: falsoPhp(l.codigo) ? null : l.codigo,
        categoria: l.categoria,
        setor: l.setor,
        responsavel: l.responsavel,
        observacoes: falsoPhp(l.observacoes) ? null : l.observacoes,
        origem: l.origem,
        extensao: falsoPhp(l.extensao) ? null : l.extensao,
        temArquivo: !l.semArquivo,
        status: l.status,
        validade: l.validade,
        diasParaVencer: l.validade ? diasAte(l.validade, hoje) : null,
        versaoAtual: l.versaoAtual,
        atualizadoEm: l.atualizadoEm,
      })),
      paginacao: { total: p.total, pagina: p.pagina, paginas: p.paginas, porPagina: p.porPagina },
      categorias,
      comSetorEmFoco: foco.id > 0,
      setorEmFocoId: foco.id,
    };
  }

  app.get(
    '/controlados',
    {
      config: { perm: 'documentos:documents.view' },
      schema: { querystring: D.FiltroDocumentosControlados, response: { 200: D.ListaDocumentosResposta } },
    },
    async (req) =>
      lista(
        req,
        {
          controlados: true,
          filtro: trimPhp(req.query.filtro),
          busca: limparPhp(req.query.busca),
          categoria: limparPhp(req.query.categoria),
          status: limparPhp(req.query.status),
        },
        req.query.pagina,
      ),
  );

  app.get(
    '/nao-controlados',
    {
      config: { perm: 'documentos:documents.view' },
      schema: { querystring: D.FiltroDocumentosNaoControlados, response: { 200: D.ListaDocumentosResposta } },
    },
    async (req) =>
      lista(
        req,
        {
          controlados: false,
          filtro: 'all',
          busca: limparPhp(req.query.busca),
          categoria: limparPhp(req.query.categoria),
          status: '',
        },
        req.query.pagina,
      ),
  );

  // ---------------------------------------------------------------------
  // CSV (D31–D35)
  // ---------------------------------------------------------------------

  /**
   * carga-01: a vaga de uma exportação — o teto da pessoa (recusa na hora,
   * 429) e uma das vagas do processo (fila curta; lotado ou espera demais,
   * 503). Sai quando a consulta e a montagem acabam E a resposta termina de
   * sair. null = recusado (a resposta já foi enviada).
   */
  async function vagaDeExportacao(req: FastifyRequest, reply: FastifyReply): Promise<Liberar | null> {
    const { csvPorPessoa, csv } = app.cargaDocumentos;
    const daPessoa = csvPorPessoa.tentar(`pessoa:${autenticado(req).usuario.id}`);
    if (!daPessoa) {
      await reply
        .code(429)
        .header('retry-after', '5')
        .send({ erro: 'ocupado', mensagem: M.exportacoesDemais });
      return null;
    }
    let vaga: Liberar;
    try {
      vaga = await csv.entrar();
    } catch (e) {
      daPessoa();
      if (!(e instanceof Lotado)) throw e;
      req.log.warn({ ...csv.estado() }, 'exportação recusada: lotado');
      await reply
        .code(503)
        .header('retry-after', '5')
        .send({ erro: 'ocupado', mensagem: M.exportacoesDemais });
      return null;
    }
    return liberarNoFim(reply.raw, () => {
      vaga();
      daPessoa();
    });
  }

  async function exportar(
    req: FastifyRequest,
    reply: FastifyReply,
    controlados: boolean,
    q: { filtro: string; busca: string; categoria: string },
  ) {
    const trabalhoFeito = await vagaDeExportacao(req, reply);
    if (!trabalhoFeito) return reply;
    try {
      // A pessoa desistiu enquanto esperava a vaga: nada a consultar.
      if (reply.raw.destroyed) return reply;
      return await montarExportacao(req, reply, controlados, q);
    } finally {
      trabalhoFeito();
    }
  }

  async function montarExportacao(
    req: FastifyRequest,
    reply: FastifyReply,
    controlados: boolean,
    q: { filtro: string; busca: string; categoria: string },
  ) {
    let linhas;
    try {
      const foco = await setorEmFoco(req);
      // O filtro de status da tela é ignorado, como no PHP (PD5).
      linhas = await listarDocumentos(
        req,
        {
          controlados,
          filtro: trimPhp(q.filtro),
          busca: limparPhp(q.busca),
          categoria: limparPhp(q.categoria),
          status: '',
          foco: foco.id,
        },
        D.LIMITE_LINHAS_CSV,
        0,
      );
    } catch (e) {
      req.log.error({ err: e }, 'exportação de documentos falhou');
      return reply.code(500).send({ erro: 'exportar', mensagem: M.erroExportar });
    }
    const hoje = hojeSaoPaulo();
    // format_date()/format_datetime() do PHP, com a normalização do strtotime (fid-09).
    const data = D.dataComoPhp;
    const dataHora = D.dataHoraComoPhp;
    const dados = linhas.map((l) => {
      // PD16 (seg1-04): texto livre com fórmula no começo sai neutralizado.
      const linha: Record<string, string> = {
        Código: semFormula(l.codigo ?? ''),
        Título: semFormula(l.titulo),
        Categoria: semFormula(l.categoria),
        Setor: semFormula(l.setor ?? ''),
        Responsável: semFormula(l.responsavel ?? ''),
      };
      if (controlados) {
        const dias = l.validade ? diasAte(l.validade, hoje) : null;
        linha.Validade = data(l.validade);
        linha.Status = l.status;
        linha.Situação = dias === null ? 'Sem validade' : D.situacaoDaValidade(dias).rotulo;
      }
      linha.Origem = l.origem === 'editor' ? 'Editor' : 'Arquivo';
      linha.Arquivo = semFormula(falsoPhp(l.nomeArquivo) ? '' : (l.nomeArquivo ?? ''));
      linha.Versão = `v${l.versaoAtual}`;
      linha['Cadastrado em'] = dataHora(l.criadoEm);
      return linha;
    });
    await auditar(
      req,
      'documents_exported',
      `count=${dados.length}, type=${controlados ? 'controlled' : 'uncontrolled'}`,
    );
    const nome = `documentos_${controlados ? 'controlados' : 'nao_controlados'}_${carimboSaoPaulo()}.csv`;
    return reply
      .type('text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="${nome}"`)
      .header('x-content-type-options', 'nosniff')
      .send(arquivoCsv(dados));
  }

  app.get(
    '/controlados/csv',
    {
      config: { perm: 'documentos:documents.export' },
      onRequest: semSubrecurso,
      schema: { querystring: D.FiltroCsvControlados },
    },
    async (req, reply) => exportar(req, reply, true, req.query),
  );

  app.get(
    '/nao-controlados/csv',
    {
      config: { perm: 'documentos:documents.export' },
      onRequest: semSubrecurso,
      schema: { querystring: D.FiltroCsvNaoControlados },
    },
    async (req, reply) => exportar(req, reply, false, { ...req.query, filtro: 'all' }),
  );

  // ---------------------------------------------------------------------
  // Formulário (D36–D46)
  // ---------------------------------------------------------------------

  async function dadosDoFormulario(req: FastifyRequest, doc: DocumentoLeve | null, controlado: boolean) {
    const [categorias, setores, pagina, capa, podeAprovar] = await Promise.all([
      // document_categories_list(): as ativas, por ordem e nome.
      db
        .select({ id: docDocumentCategories.id, nome: docDocumentCategories.name })
        .from(docDocumentCategories)
        .where(sql`${docDocumentCategories.isActive} = 1`)
        .orderBy(docDocumentCategories.sortOrder, docDocumentCategories.name),
      setoresOferecidos(req),
      layoutsAtivosDoEditor(db, 'page'),
      layoutsAtivosDoEditor(db, 'cover'),
      pode(req, 'documents.approve'),
    ]);
    // O layout pré-escolhido: o do documento, senão o padrão, senão o primeiro (form.php:13-17).
    let layoutAtualId = doc?.layoutId ?? null;
    if (!layoutAtualId) layoutAtualId = (pagina.find((l) => l.isDefault) ?? pagina[0])?.id ?? null;
    let documento = null;
    if (doc) {
      const textos = await resolverTextosAtuais(req, doc);
      documento = {
        id: doc.id,
        controlado: doc.isControlled,
        titulo: doc.title,
        codigo: doc.documentCode,
        categoria: doc.category,
        setorId: doc.sectorId,
        responsavel: doc.responsible,
        orgaoEmissor: doc.issuingBody,
        validade: doc.expirationDate,
        avisoDias: doc.notifyDaysBefore,
        revisaoMeses: doc.reviewIntervalMonths,
        baseLegal: doc.legalBasis,
        confidencialidade: doc.confidentiality,
        observacoes: doc.observations,
        origem: doc.source,
        nomeArquivo: falsoPhp(doc.fileName) ? null : doc.fileName,
        // Sanitizados na saída (o PHP põe o texto gravado no editor como está).
        conteudoHtml: textos.conteudo,
        capaHtml: textos.capa,
        layoutId: doc.layoutId,
        capaLayoutId: doc.coverLayoutId,
        fonte: doc.fontFamily,
        tamanho: doc.fontSize,
        versaoAtual: doc.currentVersion,
      };
    }
    // X20: na edição, o setor do documento — o institucional continua sem
    // setor (no PHP o "?? get_sector_id()" pré-escolhia o setor em foco e
    // abrir e salvar sem mexer movia o documento para ele, PD23).
    let setorPadraoId: number | null = doc ? doc.sectorId : (await setorEmFoco(req)).id;
    if (!setorPadraoId) setorPadraoId = null;
    // fid-02: o setor gravado que não está na lista (inativo) e que a gravação mantém (X4).
    let setorMantido: { id: number; nome: string; codigo: string | null } | null = null;
    if (doc?.sectorId && !setores.some((s) => s.id === doc.sectorId)) {
      const s = await acharSetorAtivo(db, doc.sectorId, autenticado(req).sessao.hospitalId, {
        aceitarInativo: true,
      });
      if (s && setorPermitido(await escopoDe(req), s.id)) {
        setorMantido = { id: s.id, nome: s.name, codigo: s.code ?? null };
      }
    }
    return {
      documento,
      controlado,
      categorias,
      setores,
      setorPadraoId,
      setorMantido,
      layoutsPagina: pagina.map(layoutNoEditor),
      layoutsCapa: capa.map(layoutNoEditor),
      layoutAtualId,
      capaAtualId: doc?.coverLayoutId ?? null,
      fonteAtual: doc?.fontFamily ?? '',
      tamanhoAtual: doc?.fontSize ?? '',
      podeAprovar,
    };
  }

  /** Conteúdo e capa da versão atual, sanitizados pelo cache (a mesma versão é sanitizada uma vez). */
  async function resolverTextosAtuais(req: FastifyRequest, doc: DocumentoLeve) {
    const chave = `docs:${doc.id}:${doc.currentVersion}:${doc.updatedAt}`;
    const ler = (coluna: 'contentHtml' | 'coverHtml') => async () => {
      const [r] = await db
        .select({ v: docDocuments[coluna] })
        .from(docDocuments)
        .where(eq(docDocuments.id, doc.id));
      return r?.v ?? '';
    };
    const [conteudo, capa] = await Promise.all([
      conteudoSanitizado(req, {
        chave: `${chave}:${doc.bytesConteudo}`,
        bytes: doc.bytesConteudo,
        ler: ler('contentHtml'),
      }),
      conteudoSanitizado(req, {
        chave: `${chave}:e:${doc.bytesCapa}`,
        bytes: doc.bytesCapa,
        ler: ler('coverHtml'),
      }),
    ]);
    return { conteudo, capa };
  }

  app.get(
    '/formulario',
    {
      config: { perm: 'documentos:documents.create' },
      schema: { querystring: D.ConsultaFormularioNovo, response: { 200: D.DadosFormularioDocumento } },
    },
    async (req) => dadosDoFormulario(req, null, trimPhp(req.query.tipo) !== 'nao-controlado'),
  );

  app.get(
    '/documentos/:id/formulario',
    {
      config: { perm: 'documentos:documents.edit' },
      schema: { params: ParamId, response: { 200: D.DadosFormularioDocumento, ...erros } },
    },
    async (req, reply) => {
      const doc = await documentoNoEscopo(req, req.params.id);
      if (!doc) return naoEncontrado(reply);
      try {
        await reservarCarga(
          req,
          reply,
          `pessoa:${autenticado(req).usuario.id}`,
          doc.bytesConteudo + doc.bytesCapa,
        );
      } catch (e) {
        return recusar(reply, e);
      }
      return dadosDoFormulario(req, doc, doc.isControlled);
    },
  );

  // ---------------------------------------------------------------------
  // Gravação (D47–D64, §3.2)
  // ---------------------------------------------------------------------

  /**
   * carga-02: a vaga de "documento grande" da gravação conta só o texto que o
   * servidor sanitiza (o conteúdo do editor e a capa), no fluxo: quando os
   * dois campos juntos passam de PAPEL_PESADO_KB, o pedido espera uma vaga
   * (a mesma da leitura do papel) antes de seguir lendo o corpo. Antes a
   * vaga era pedida pelo Content-Length do multipart, que inclui o arquivo —
   * ele vai em fluxo para o disco e não passa pelo sanitizador —, e três
   * leitores lentos do papel faziam qualquer envio de arquivo acima de 1 MB
   * esperar 10 s e receber 503 com a mensagem da leitura.
   */
  function textoGrande(req: FastifyRequest, reply: FastifyReply) {
    let bytes = 0;
    let reservado = false;
    return async (nome: string, valor: string): Promise<void> => {
      if (reservado || (nome !== 'conteudoHtml' && nome !== 'capaHtml')) return;
      bytes += Buffer.byteLength(valor);
      if (bytes <= app.cargaDocumentos.o.pesadoBytes) return;
      reservado = true;
      try {
        await reservarCarga(
          req,
          reply,
          `pessoa:${autenticado(req).usuario.id}`,
          bytes,
          M.gravacoesGrandesDemais,
        );
      } catch (e) {
        // O resto do corpo (o arquivo, se houver) não é lido: a conexão fecha com a resposta.
        if (e instanceof Recusa) reply.header('connection', 'close');
        throw e;
      }
      // v3-telas_fidelidade-01: a pessoa saiu (Cancelar, Voltar, fechar a
      // aba) enquanto esperava a vaga — o corpo já estava no buffer e, sem
      // isto, a gravação seguia e criava a versão que ela cancelou.
      if (clienteSaiu(reply)) throw new EnvioInterrompido();
    };
  }

  /**
   * A conexão de quem pediu fechou (o socket, não o corpo: o IncomingMessage
   * se destrói sozinho ao terminar de ler). Atrás do Nginx, o cancelamento
   * do navegador fecha a conexão com o Node.
   */
  function clienteSaiu(reply: FastifyReply): boolean {
    return reply.raw.destroyed;
  }

  type Gravacao =
    | { tipo: 'erros'; status: number; erros: string[] }
    | { tipo: 'ok'; dados: DadosColetados; arquivo: ArquivoGravado | null; notas: string };

  /**
   * Os passos 3–6 de §3.2 menos a transação: lê o multipart em fluxo, coleta
   * e valida na ordem do PHP, confere o arquivo e os limites de coluna e, se
   * tudo passar, grava o arquivo no nome definitivo. Os temporários nunca
   * sobram.
   */
  async function prepararGravacao(
    req: FastifyRequest,
    reply: FastifyReply,
    doc: DocumentoLeve | null,
  ): Promise<Gravacao> {
    const ctx = autenticado(req);
    if (!req.isMultipart()) {
      throw new PedidoRecusado(415, 'requisicao', 'Requisição inválida.');
    }
    const pasta = pastaDaUnidade(config, ctx.sessao.hospitalId);
    contarBytesDoPedido(req);
    const form = await lerFormularioEmFluxo(req, pasta, CAMPOS_DO_FORMULARIO, textoGrande(req, reply));
    try {
      const lidos = D.CamposDocumento.safeParse(form.campos);
      if (!lidos.success) throw new PedidoRecusado(400, 'validacao', 'Dados inválidos na requisição.');
      // Valores ausentes ficam ausentes: o padrão do input() do PHP vale lá dentro.
      const campos: Record<string, string | undefined> = { ...form.campos };
      let dados: DadosColetados;
      try {
        dados = await coletarFormulario(req, campos, { setorAtual: doc?.sectorId ?? null });
      } catch (e) {
        if (e instanceof HtmlPesadoDemais) {
          return { tipo: 'erros', status: 422, erros: [MENSAGENS_INTRANET.conteudoDenso(e.teto)] };
        }
        throw e;
      }
      if (doc) ajustarParaEdicao(dados, doc.isControlled);
      const lista = validarFormulario(dados);

      let mime = '';
      let arquivoValido = false;
      if (dados.origem === 'upload') {
        if (form.arquivo) {
          const v = await validarArquivo(form.arquivo);
          mime = v.mime;
          if (v.erros.length > 0) lista.push(...v.erros);
          else arquivoValido = true;
        } else if (!doc && !dados.controlado) {
          lista.push(M.envieArquivoOuEscreva);
        }
        if (doc && !arquivoValido && falsoPhp(doc.filePath) && dados.origem !== doc.source) {
          lista.push(M.envieArquivo);
        }
      }
      if (lista.length > 0) return { tipo: 'erros', status: 422, erros: lista };

      const notas = doc ? limparPhp(trimPhp(campos.notasVersao ?? '')) : '';
      const colunas = limitesDeColuna(dados, {
        nomeArquivo: arquivoValido ? form.arquivo!.nome : null,
        notas,
      });
      if (form.cortados.has('conteudoHtml')) colunas.push(M.campoGrande('Texto do documento'));
      if (form.cortados.has('capaHtml')) colunas.push(M.campoGrande('Conteúdo da capa'));
      if (colunas.length > 0) return { tipo: 'erros', status: 422, erros: [...new Set(colunas)] };

      // O banco recusaria (intervalo de revisão enorme, próxima revisão depois de 9999): PD18, paridade.
      if (foraDoBanco(dados)) {
        return {
          tipo: 'erros',
          status: 500,
          erros: [doc ? M.erroAtualizarDocumento : M.erroSalvarDocumento],
        };
      }

      let arquivo: ArquivoGravado | null = null;
      if (arquivoValido && form.arquivo && pasta) {
        try {
          arquivo = await gravarArquivo(pasta, form.arquivo, mime);
        } catch (e) {
          req.log.error({ err: e }, 'gravação do arquivo de documento falhou');
          return { tipo: 'erros', status: 500, erros: [M.erroSalvarArquivo] };
        }
      }
      return { tipo: 'ok', dados, arquivo, notas };
    } finally {
      // Gravado, o temporário já saiu (link + unlink); senão, sai agora.
      await apagarSemErro(form.arquivo?.temporario);
    }
  }

  function responderErros(reply: FastifyReply, g: Extract<Gravacao, { tipo: 'erros' }>) {
    return reply.code(g.status).send({
      erro: g.status === 422 ? 'validacao' : 'gravacao',
      mensagem: g.erros.join('\n'),
      erros: g.erros,
    });
  }

  const respostaGravacao = {
    200: D.GravacaoDocumentoResposta,
    400: ErroApi,
    415: ErroApi,
    422: D.ErroValidacaoDocumento,
    ...erros,
    500: D.ErroValidacaoDocumento.or(ErroApi),
  } as const;

  app.post(
    '/documentos',
    {
      config: { perm: 'documentos:documents.create' },
      onRequest: reservarEnvio,
      schema: { response: respostaGravacao },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      let g: Gravacao;
      try {
        g = await prepararGravacao(req, reply, null);
      } catch (e) {
        return recusar(reply, e);
      }
      if (g.tipo === 'erros') return responderErros(reply, g);
      const { dados: d, arquivo } = g;
      // v3-telas_fidelidade-01: quem cancelou o envio não ganha um documento novo.
      if (clienteSaiu(reply)) {
        await apagarSemErro(arquivo?.caminho);
        return recusar(reply, new EnvioInterrompido());
      }
      const hospital = ctx.sessao.hospitalId;
      let id: number;
      try {
        id = await db.transaction(async (tx) => {
          const [r] = await tx.insert(docDocuments).values({
            hospitalId: hospital,
            title: d.titulo,
            category: d.categoria,
            responsible: d.responsavel,
            expirationDate: d.validade,
            notifyDaysBefore: d.avisoDias,
            observations: d.observacoes,
            fileName: arquivo?.nomeOriginal ?? null,
            filePath: arquivo?.nomeSalvo ?? null,
            fileSize: arquivo?.bytes ?? null,
            fileType: arquivo?.extensao ?? null,
            mimeType: arquivo?.mime ?? null,
            createdBy: ctx.usuario.id,
            status: d.status,
            documentCode: d.codigo,
            issuingBody: d.orgaoEmissor,
            legalBasis: d.baseLegal,
            confidentiality: d.confidencialidade,
            reviewIntervalMonths: d.revisaoMeses,
            nextReviewDate: d.proximaRevisao,
            sectorId: d.setorId,
            isControlled: d.controlado,
            source: d.origem,
            contentHtml: d.conteudoHtml,
            coverHtml: d.capaHtml,
            layoutId: d.layoutId,
            coverLayoutId: d.capaLayoutId,
            fontFamily: d.fonte,
            fontSize: d.tamanho,
            createdAt: sql`NOW()`,
            updatedAt: sql`NOW()`,
          });
          await registrarEvento(tx, r.insertId, 'created', {
            para: d.status,
            versao: 1,
            ciclo: 1,
            resumo: 'Documento cadastrado',
            usuarioId: ctx.usuario.id,
          });
          return r.insertId;
        });
      } catch (e) {
        await apagarSemErro(arquivo?.caminho);
        req.log.error({ err: e }, 'cadastro de documento falhou');
        return reply.code(500).send({ erro: 'gravacao', mensagem: M.erroSalvarDocumento });
      }
      await auditar(
        req,
        'document_created',
        `id=${id}, title=${d.titulo}, controlled=${d.controlado ? 1 : 0}, source=${d.origem}`,
      );
      return { id, versaoAtual: 1, novaVersao: false, mensagem: M.documentoCadastrado };
    },
  );

  app.put(
    '/documentos/:id',
    {
      config: { perm: 'documentos:documents.edit' },
      onRequest: reservarEnvio,
      schema: { params: ParamId, response: respostaGravacao },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const doc = await documentoNoEscopo(req, req.params.id);
      if (!doc) return naoEncontrado(reply);
      let g: Gravacao;
      try {
        g = await prepararGravacao(req, reply, doc);
      } catch (e) {
        return recusar(reply, e);
      }
      if (g.tipo === 'erros') return responderErros(reply, g);
      const { dados: d, arquivo, notas } = g;
      // v3-telas_fidelidade-01: quem cancelou a edição (saiu da tela enquanto
      // o pedido esperava a vaga de documento grande) não ganha versão nova
      // nem as confirmações de leitura zeradas.
      if (clienteSaiu(reply)) {
        await apagarSemErro(arquivo?.caminho);
        return recusar(reply, new EnvioInterrompido());
      }
      const hospital = ctx.sessao.hospitalId;
      let r: { versao: number; novaVersao: boolean } | null;
      try {
        r = await db.transaction(async (tx) => {
          const antes = await antesDaEdicao(tx, doc.id, hospital);
          // seg-02: removido ou fora do escopo enquanto esperava a trava → 404.
          if (!antes || !setorPermitido(await escopoDe(req), antes.sectorId)) return null;
          const novaVersao = await houveMudanca(antes, d, arquivo !== null, () =>
            capaGravadaVisivel(tx, doc.id),
          );
          let versao = antes.currentVersion;
          if (novaVersao) {
            await guardarVersao(tx, doc.id, notas, ctx.usuario.id);
            versao = await subirVersao(tx, doc.id, hospital, ctx.usuario.id);
          }
          const arquivoNovo = arquivo
            ? {
                fileName: arquivo.nomeOriginal,
                filePath: arquivo.nomeSalvo,
                fileSize: arquivo.bytes,
                fileType: arquivo.extensao,
                mimeType: arquivo.mime,
              }
            : d.origem === 'editor'
              ? // Passou a ser escrito no sistema: o arquivo antigo deixa de valer.
                { fileName: null, filePath: null, fileSize: null, fileType: null, mimeType: null }
              : {};
          await tx
            .update(docDocuments)
            .set({
              title: d.titulo,
              category: d.categoria,
              responsible: d.responsavel,
              expirationDate: d.validade,
              notifyDaysBefore: d.avisoDias,
              observations: d.observacoes,
              ...arquivoNovo,
              ...(d.controlado ? {} : { status: 'approved' as const }),
              documentCode: d.codigo,
              issuingBody: d.orgaoEmissor,
              legalBasis: d.baseLegal,
              confidentiality: d.confidencialidade,
              reviewIntervalMonths: d.revisaoMeses,
              nextReviewDate: d.proximaRevisao,
              sectorId: d.setorId,
              source: d.origem,
              contentHtml: d.conteudoHtml,
              coverHtml: d.capaHtml,
              layoutId: d.layoutId,
              coverLayoutId: d.capaLayoutId,
              fontFamily: d.fonte,
              fontSize: d.tamanho,
              updatedAt: sql`NOW()`,
            })
            .where(
              and(
                eq(docDocuments.id, doc.id),
                eq(docDocuments.hospitalId, hospital),
                isNull(docDocuments.deletedAt),
              ),
            );
          const mudou = diferencas(antes, d, arquivo !== null);
          if (Object.keys(mudou).length > 0) {
            await registrarEvento(tx, doc.id, 'updated', {
              de: antes.status,
              para: antes.status,
              versao,
              resumo: `Documento editado: ${Object.keys(mudou).join(', ')}`,
              detalhes: mudou,
              usuarioId: ctx.usuario.id,
            });
          }
          return { versao, novaVersao };
        });
      } catch (e) {
        await apagarSemErro(arquivo?.caminho);
        req.log.error({ err: e, documento: doc.id }, 'edição de documento falhou');
        return reply.code(500).send({ erro: 'gravacao', mensagem: M.erroAtualizarDocumento });
      }
      if (!r) {
        await apagarSemErro(arquivo?.caminho);
        return naoEncontrado(reply);
      }
      await auditar(
        req,
        'document_updated',
        `id=${doc.id}, title=${d.titulo}${r.novaVersao ? ', new_version' : ''}`,
      );
      return {
        id: doc.id,
        versaoAtual: r.versao,
        novaVersao: r.novaVersao,
        mensagem: M.documentoAtualizado(r.novaVersao),
      };
    },
  );

  // ---------------------------------------------------------------------
  // Visualização (D73–D82)
  // ---------------------------------------------------------------------

  app.get(
    '/documentos/:id',
    {
      config: { perm: 'documentos:documents.view' },
      schema: { params: ParamId, response: { 200: D.DetalheDocumento, ...erros } },
    },
    async (req, reply) => {
      const doc = await documentoNoEscopo(req, req.params.id);
      if (!doc) return naoEncontrado(reply);
      const eu = autenticado(req).usuario.id;
      const ciclo = Math.max(1, doc.ackCycle);
      const [versoes, versoesTotal, eventos, ciencias, layout, capa] = await Promise.all([
        versoesDoDocumento(db, doc.id),
        totalDeVersoes(db, doc.id),
        linhaDoTempo(db, doc.id),
        doc.isControlled ? confirmacoesDoDocumento(db, doc.id, ciclo) : Promise.resolve(null),
        // só o nome: sem as partes HTML (até 16 MB cada, §21.6)
        doc.source === 'editor' && doc.layoutId ? acharLayoutLeve(db, doc.layoutId) : Promise.resolve(null),
        doc.source === 'editor' && doc.coverLayoutId
          ? acharLayoutLeve(db, doc.coverLayoutId)
          : Promise.resolve(null),
      ]);
      const hoje = hojeSaoPaulo();
      type Confirmacao = NonNullable<typeof ciencias>['doCiclo'][number];
      const confirmacao = (c: Confirmacao, comStatus: boolean) => ({
        usuario: c.usuario,
        em: c.em,
        versao: c.versao,
        status: comStatus ? c.status : null,
      });
      // v3-carga_pdf-04 (X22): as anteriores já vêm cortadas e em ordem de ciclo;
      // o agrupamento é linear (antes, um find por confirmação).
      const anteriores: { ciclo: number; confirmacoes: ReturnType<typeof confirmacao>[] }[] = [];
      for (const c of ciencias?.anteriores ?? []) {
        let grupo = anteriores.at(-1);
        if (grupo?.ciclo !== c.ciclo) anteriores.push((grupo = { ciclo: c.ciclo, confirmacoes: [] }));
        grupo.confirmacoes.push(confirmacao(c, true));
      }
      return {
        documento: {
          id: doc.id,
          controlado: doc.isControlled,
          titulo: doc.title,
          codigo: falsoPhp(doc.documentCode) ? null : doc.documentCode,
          categoria: doc.category,
          setor: doc.setorNome,
          responsavel: falsoPhp(doc.responsible) ? null : doc.responsible,
          orgaoEmissor: falsoPhp(doc.issuingBody) ? null : doc.issuingBody,
          baseLegal: falsoPhp(doc.legalBasis) ? null : doc.legalBasis,
          confidencialidade: doc.confidentiality,
          status: doc.status,
          validade: doc.expirationDate,
          avisoDias: doc.notifyDaysBefore,
          diasParaVencer: doc.expirationDate ? diasAte(doc.expirationDate, hoje) : null,
          proximaRevisao: doc.nextReviewDate,
          revisaoMeses: doc.reviewIntervalMonths,
          revisaoPendente: doc.isControlled && doc.nextReviewDate !== null && doc.nextReviewDate <= hoje,
          aprovadoPor: doc.aprovadoPor,
          aprovadoEm: doc.approvedAt,
          origem: doc.source,
          layout: layout?.name ?? null,
          capa: capa?.name ?? null,
          fonte: doc.fontFamily,
          tamanho: doc.fontSize,
          criadoPor: doc.criadoPor,
          criadoEm: doc.createdAt,
          atualizadoEm: doc.updatedAt,
          observacoes: falsoPhp(doc.observations) ? null : doc.observations,
          arquivo: falsoPhp(doc.fileName)
            ? null
            : {
                nome: doc.fileName,
                tamanho: doc.fileSize,
                extensao: falsoPhp(doc.fileType) ? null : doc.fileType,
              },
          versaoAtual: doc.currentVersion,
          cicloCiencia: ciclo,
          cienciaRedefinidaEm: doc.ackResetAt,
        },
        ciencia: ciencias
          ? {
              ciclo,
              confirmacoes: ciencias.doCiclo.map((c) => confirmacao(c, false)),
              euConfirmei: ciencias.doCiclo.some((c) => c.usuarioId === eu),
              ciclosAnteriores: anteriores,
              ciclosAnterioresTotal: ciencias.ciclosAnterioresTotal,
              confirmacoesAnterioresTotal: ciencias.confirmacoesAnterioresTotal,
            }
          : null,
        linhaDoTempo: eventos.map((e) => ({
          id: e.id,
          evento: e.evento,
          resumo: e.resumo,
          em: e.em,
          usuario: e.usuario,
          versao: e.versao,
          ciclo: e.ciclo,
          detalhes: detalhesDoEvento(e.detalhes),
        })),
        versoes: versoes.map((v) => ({
          id: v.id,
          versao: v.versao,
          validade: v.validade,
          editor: !v.conteudoVazio || !v.capaVazia,
          fonte: v.fonte,
          tamanho: v.tamanho,
          nomeArquivo: falsoPhp(v.nomeArquivo) ? null : v.nomeArquivo,
          temArquivo: !v.semArquivo,
          por: v.por,
          em: v.em,
          notas: falsoPhp(v.notas) ? null : notaParaTela(v.notas!),
        })),
        versoesTotal,
      };
    },
  );

  // ---------------------------------------------------------------------
  // Exclusão (D101, X2)
  // ---------------------------------------------------------------------

  app.delete(
    '/documentos/:id',
    {
      config: { perm: 'documentos:documents.delete' },
      schema: { params: ParamId, response: { 200: D.ExclusaoDocumentoResposta, ...erros } },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      // X2: fora do escopo ou inexistente → 404, nada gravado nem auditado (PD1, PD10).
      const doc = await documentoNoEscopo(req, req.params.id);
      if (!doc) return naoEncontrado(reply);
      let removido: boolean;
      try {
        removido = await db.transaction(async (tx) => {
          // seg-02: removido por outra pessoa enquanto esperava a trava → 404.
          if (!(await travarNoEscopo(tx, req, doc.id))) return false;
          await registrarEvento(tx, doc.id, 'deleted', {
            resumo: 'Documento removido',
            usuarioId: ctx.usuario.id,
          });
          await tx
            .update(docDocuments)
            .set({ deletedAt: sql`NOW()` })
            .where(
              and(
                eq(docDocuments.id, doc.id),
                eq(docDocuments.hospitalId, ctx.sessao.hospitalId),
                isNull(docDocuments.deletedAt),
              ),
            );
          return true;
        });
      } catch (e) {
        req.log.error({ err: e, documento: doc.id }, 'remoção de documento falhou');
        return reply.code(500).send({ erro: 'gravacao', mensagem: M.erroRemoverDocumento });
      }
      if (!removido) return naoEncontrado(reply);
      await auditar(req, 'document_deleted', `id=${doc.id}`);
      return {
        mensagem: M.documentoRemovido,
        destino: doc.isControlled ? ('controlados' as const) : ('nao_controlados' as const),
      };
    },
  );

  // ---------------------------------------------------------------------
  // Download (D69–D71, X8, X14)
  // ---------------------------------------------------------------------

  /** Teto de downloads por pessoa: a vaga vale até a resposta terminar. */
  function vagaDeDownload(req: FastifyRequest, reply: FastifyReply): boolean {
    const liberar = downloadsPorPessoa.tentar(`pessoa:${autenticado(req).usuario.id}`);
    if (!liberar) return false;
    reply.raw.once('finish', liberar);
    reply.raw.once('close', liberar);
    return true;
  }

  /**
   * Teto de downloads da pessoa (429). web-02: o "Baixar" é um link que o
   * navegador abre direto; a navegação volta à visualização do documento com
   * o aviso (como o 303 de "arquivo-nao-encontrado"), em vez do JSON na aba.
   */
  const ocupadoDownload = (req: FastifyRequest, reply: FastifyReply, id: number) =>
    pedidoDeNavegacao(req)
      ? reply.code(303).redirect(`${base}/documentos/${id}?aviso=downloads-demais`)
      : reply.code(429).header('retry-after', '5').send({ erro: 'ocupado', mensagem: M.downloadsDemais });

  /** A volta da entrada para quem abriu o link do download sem sessão (web-02): o documento. */
  const voltaDoDownload = (params: unknown) => {
    const bruto = (params as { id?: unknown }).id;
    const id = typeof bruto === 'string' || typeof bruto === 'number' ? String(bruto) : '';
    return /^\d{1,10}$/.test(id) ? `/documentos/${id}` : '/documentos/controlados';
  };

  app.get(
    '/documentos/:id/arquivo',
    {
      config: { perm: 'documentos:documents.view', voltaSemSessao: voltaDoDownload },
      onRequest: semSubrecurso,
      schema: { params: ParamId },
    },
    async (req, reply) => {
      if (!vagaDeDownload(req, reply)) return ocupadoDownload(req, reply, req.params.id);
      const ctx = autenticado(req);
      const doc = await documentoNoEscopo(req, req.params.id);
      // Documento escrito no sistema: o "download" é o papel.
      if (doc && doc.source === 'editor')
        return reply.code(303).redirect(`${base}/documentos/${doc.id}/papel`);
      if (!doc || falsoPhp(doc.filePath)) {
        return reply.code(303).redirect(`${base}/documentos/controlados?aviso=arquivo-nao-encontrado`);
      }
      // Antes do envio, mesmo que o arquivo falte no disco (D69).
      await auditar(req, 'document_downloaded', `id=${doc.id}`);
      return enviarArquivo(reply, config, ctx.sessao.hospitalId, {
        caminhoGravado: doc.filePath!,
        nome: falsoPhp(doc.fileName) ? doc.filePath! : doc.fileName!,
        mime: doc.mimeType,
      });
    },
  );

  app.get(
    '/documentos/:id/versoes/:versaoId/arquivo',
    {
      config: { perm: 'documentos:documents.view', voltaSemSessao: voltaDoDownload },
      onRequest: semSubrecurso,
      schema: { params: D.ParamVersaoArquivo },
    },
    async (req, reply) => {
      if (!vagaDeDownload(req, reply)) return ocupadoDownload(req, reply, req.params.id);
      const ctx = autenticado(req);
      const doc = await documentoNoEscopo(req, req.params.id);
      if (!doc)
        return reply.code(303).redirect(`${base}/documentos/controlados?aviso=documento-nao-encontrado`);
      const v = docDocumentVersions;
      const [versao] = await db
        .select({
          version: v.version,
          filePath: v.filePath,
          fileName: v.fileName,
          mimeType: v.mimeType,
          semArquivo: vazioPhpSql(v.filePath),
          conteudoVazio: vazioPhpSql(v.contentHtml),
        })
        .from(v)
        .where(and(eq(v.id, req.params.versaoId), eq(v.documentId, doc.id)))
        .limit(1);
      if (versao && versao.semArquivo && !versao.conteudoVazio) {
        return reply.code(303).redirect(`${base}/documentos/${doc.id}/papel?versao=${versao.version}`);
      }
      if (!versao || versao.semArquivo) {
        return reply.code(303).redirect(`${base}/documentos/${doc.id}?aviso=versao-nao-encontrada`);
      }
      await auditar(req, 'document_version_downloaded', `doc=${doc.id}, version=${versao.version}`);
      return enviarArquivo(reply, config, ctx.sessao.hospitalId, {
        caminhoGravado: versao.filePath!,
        nome: falsoPhp(versao.fileName) ? versao.filePath! : versao.fileName!,
        mime: versao.mimeType,
      });
    },
  );

  // ---------------------------------------------------------------------
  // Papel e PDF (D83–D88, X11, X12)
  // ---------------------------------------------------------------------

  app.get(
    '/documentos/:id/papel',
    {
      config: { perm: 'documentos:documents.view' },
      schema: {
        params: ParamId,
        querystring: D.ConsultaPapel,
        response: { 200: D.DadosPapelDocumento, ...erros },
      },
    },
    async (req, reply) => {
      try {
        // Só metadados: não lê nem sanitiza o conteúdo.
        const p = await resolverPapel(req, req.params.id, req.query.versao);
        return {
          id: p.doc.id,
          titulo: p.doc.title,
          versao: p.versao,
          historico: p.historico,
          naoControlado: !p.doc.isControlled,
          podeImprimir: await pode(req, 'documents.export'),
        };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.get(
    '/documentos/:id/papel/pagina',
    {
      config: { perm: 'documentos:documents.view' },
      onRequest: semSubrecurso,
      schema: { params: ParamId, querystring: D.ConsultaPaginaPapel },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      try {
        const p = await resolverPapel(req, req.params.id, req.query.versao);
        // Só com impressão pedida E documents.export (D86), antes de montar, como no PHP.
        if (pedeImpressao(req.query.imprimir) && (await pode(req, 'documents.export'))) {
          await auditar(req, 'document_printed', `id=${p.doc.id}, version=${p.versao}`);
        }
        // v3-carga_pdf-03: o que está gravado com as partes dos layouts (o cabeçalho pode ter 16 MB).
        const chave = `pessoa:${ctx.usuario.id}`;
        const reservado = await reservarCarga(req, reply, chave, bytesGravadosDoPapel(p));
        const opcoes = await opcoesDoPapel(req, p);
        const nonce = novoNonce();
        const amb = await ambienteDoPapel(app.deps, ctx.sessao.hospitalId, { nonce });
        // v3-carga_pdf-01: medido antes de montar, com as variáveis do layout.
        return enviarPapel(
          reply,
          config,
          await papelDaTela(req, reply, chave, opcoes, amb, reservado),
          nonce,
        );
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.get(
    '/documentos/:id/pdf',
    {
      config: { perm: 'documentos:documents.export' },
      onRequest: semSubrecurso,
      schema: { params: ParamId, querystring: D.ConsultaPapel },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      // seg-04: no máximo PDF_POR_PESSOA pedidos em andamento por pessoa. A
      // vaga sai quando a geração acaba E o PDF termina de sair pelo socket
      // (carga-03): o Buffer inteiro fica no Node até a entrega, e soltar no
      // fim da geração deixava a mesma pessoa prender um PDF por pedido não lido.
      const carga = app.cargaDocumentos;
      const daPessoa = carga.pdfPorPessoa.tentar(`pessoa:${ctx.usuario.id}`);
      const geracaoFeita = daPessoa ? liberarNoFim(reply.raw, daPessoa) : null;
      // Solta a reserva da montagem (carga2-02); trocada quando há reserva.
      let soltarMontagem: Liberar = () => undefined;
      try {
        if (!daPessoa) throw new ErroPdf('ocupado');
        if (app.motorPdf.lotado()) throw new ErroPdf('ocupado');
        // carga2-05: PDFs prontos demais esperando clientes lentos — recusa
        // antes de ler o documento (o teto por pessoa não segura o processo).
        if (carga.pdfEntrega.lotado()) throw new ErroPdf('ocupado');
        let titulo = '';
        let versao = 0;
        let documento = 0;
        const limiteDoTexto = config.PDF_HTML_MAX_MB * 1024 * 1024;
        const r = await app.motorPdf.gerar(
          async () => {
            const p = await resolverPapel(req, req.params.id, req.query.versao);
            titulo = p.doc.title;
            versao = p.versao;
            documento = p.doc.id;
            // carga2-02 + v3-carga_pdf-02/03: o papel pelo que está gravado
            // (texto, capa e as partes dos layouts) e as imagens dos layouts
            // pelo tamanho do arquivo, vezes o que o papel as repete — antes
            // de ler ou sanitizar: acima do teto de um papel → 422; sem lugar
            // na soma dos que estão sendo montados → 503.
            const tamanhos = await tamanhosDasImagens(config, [p.layout, p.capaLayout]);
            const capaPossivel = p.capa.bytes > 0 || p.capaLayout !== null;
            const previsto =
              bytesGravadosDoPapel(p) + imagensCertasNoPapel(p.layout, p.capaLayout, capaPossivel, tamanhos);
            const reserva = carga.reservarMontagemDePdf(previsto);
            if (reserva === 'grande' || reserva === 'ocupado') throw new ErroPdf(reserva);
            soltarMontagem = reserva;
            // pdf2-03: documento grande ainda não sanitizado — mede o texto cru antes.
            const { cache } = carga;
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
            // v3-carga_pdf-01/02/05: medido com as variáveis antes de ler as
            // imagens e de montar; montado e conferido cedendo o laço.
            const papel = await montarPapelDoPdf({
              deps: app.deps,
              carga,
              hospitalId: ctx.sessao.hospitalId,
              opcoes,
              tamanhos,
              reservado: previsto,
              aoReservar: (extra) => {
                const antes = soltarMontagem;
                soltarMontagem = () => {
                  antes();
                  extra();
                };
              },
            });
            return {
              html: papel.html,
              promover: scriptPromover(papel.geometria),
              titulo: p.doc.title,
              criador: papel.org,
              pagina: { larguraMm: papel.geometria.w, alturaMm: papel.geometria.h },
            };
          },
          { chave: `pessoa:${ctx.usuario.id}` },
        );
        // A montagem acabou: o papel já pode ser coletado.
        soltarMontagem();
        // carga2-05: o PDF pronto conta no teto do processo até sair pelo socket.
        liberarNaEntrega(reply.raw, carga.pdfEntrega.somar(r.pdf.byteLength));
        // Baixar o PDF é imprimir: a mesma auditoria da impressão pedida (D86).
        await auditar(req, 'document_printed', `id=${documento}, version=${versao}`);
        // Log de operação: sem o título (pode ter dado pessoal).
        req.log.info({ documento, paginas: r.paginas, bytes: r.pdf.length, ms: r.ms }, 'pdf gerado');
        return reply
          .type('application/pdf')
          .header('content-disposition', disposicaoDoPdf(titulo, versao))
          .send(Buffer.from(r.pdf.buffer, r.pdf.byteOffset, r.pdf.byteLength));
      } catch (e) {
        if (e instanceof ErroPdf) {
          if (e.motivo === 'ocupado') reply.header('retry-after', '5');
          return reply.code(e.status).send({ erro: `pdf_${e.motivo}`, mensagem: e.message });
        }
        return recusar(reply, e);
      } finally {
        soltarMontagem();
        geracaoFeita?.();
      }
    },
  );

  // ---------------------------------------------------------------------
  // Fluxo de aprovação, revisão e ciência (D89–D97)
  // ---------------------------------------------------------------------

  /** _documents_controlled_or_back: no escopo (senão 404) e controlado (senão 409, aviso). */
  async function documentoControlado(req: FastifyRequest, reply: FastifyReply, id: number) {
    const doc = await documentoNoEscopo(req, id);
    if (!doc) {
      await naoEncontrado(reply);
      return null;
    }
    if (!doc.isControlled) {
      await reply.code(409).send({ erro: 'nao_controlado', mensagem: M.naoControladoSemFluxo });
      return null;
    }
    return doc;
  }

  interface AcaoDoFluxo {
    caminho: string;
    perm: 'documentos:documents.create' | 'documentos:documents.approve' | 'documentos:documents.acknowledge';
    auditoria: string;
    executar: (tx: Db, req: FastifyRequest, doc: DocumentoLeve) => Promise<void>;
    sucesso: (doc: DocumentoLeve) => { mensagem: string; tipo: Documentos.TipoAviso };
    falha: string;
  }

  const status = (s: StatusGravavel) => (tx: Db, req: FastifyRequest, doc: DocumentoLeve) => {
    const ctx = autenticado(req);
    return mudarStatus(tx, doc.id, ctx.sessao.hospitalId, s, ctx.usuario.id);
  };

  const acoes: AcaoDoFluxo[] = [
    {
      caminho: 'enviar-para-revisao',
      perm: 'documentos:documents.create',
      auditoria: 'document_submitted',
      executar: status('pending_review'),
      sucesso: () => ({ mensagem: M.enviadoParaRevisao, tipo: 'sucesso' }),
      falha: M.erroEnviarRevisao,
    },
    {
      caminho: 'aprovar',
      perm: 'documentos:documents.approve',
      auditoria: 'document_approved',
      executar: async (tx, req, doc) => {
        const ctx = autenticado(req);
        await mudarStatus(tx, doc.id, ctx.sessao.hospitalId, 'approved', ctx.usuario.id);
        // O intervalo lido antes de aprovar, como o PHP.
        await marcarRevisado(tx, doc.id, ctx.sessao.hospitalId, doc.reviewIntervalMonths, ctx.usuario.id);
      },
      sucesso: () => ({ mensagem: M.documentoAprovado, tipo: 'sucesso' }),
      falha: M.erroAprovar,
    },
    {
      caminho: 'devolver',
      perm: 'documentos:documents.approve',
      auditoria: 'document_rejected',
      executar: status('draft'),
      sucesso: () => ({ mensagem: M.devolvidoRascunho, tipo: 'info' }),
      falha: M.erroRejeitar,
    },
    {
      caminho: 'marcar-revisado',
      perm: 'documentos:documents.approve',
      auditoria: 'document_reviewed',
      executar: async (tx, req, doc) => {
        const ctx = autenticado(req);
        await marcarRevisado(tx, doc.id, ctx.sessao.hospitalId, doc.reviewIntervalMonths, ctx.usuario.id);
      },
      sucesso: (doc) => ({ mensagem: M.revisaoRegistrada(doc.reviewIntervalMonths), tipo: 'sucesso' }),
      falha: M.erroRevisao,
    },
    {
      caminho: 'ciencia',
      perm: 'documentos:documents.acknowledge',
      auditoria: 'document_acknowledged',
      executar: async (tx, req, doc) => {
        // X3: o IP do pedido pelo proxy de confiança (o mesmo da auditoria), nunca de um cabeçalho do cliente.
        await confirmarCiencia(tx, doc.id, autenticado(req).usuario.id, ipDoCliente(req.ip));
      },
      sucesso: () => ({ mensagem: M.cienciaRegistrada, tipo: 'sucesso' }),
      falha: M.erroCiencia,
    },
  ];

  for (const acao of acoes) {
    app.post(
      `/documentos/:id/${acao.caminho}`,
      {
        config: { perm: acao.perm },
        schema: { params: ParamId, response: { 200: D.AcaoFluxoResposta, ...erros } },
      },
      async (req, reply) => {
        const lido = await documentoControlado(req, reply, req.params.id);
        if (!lido) return reply;
        let doc: DocumentoLeve | null;
        try {
          doc = await db.transaction(async (tx) => {
            // seg-02: removido ou fora do escopo enquanto esperava a trava → 404.
            const atual = await travarNoEscopo(tx, req, lido.id);
            if (!atual) return null;
            const travado = { ...lido, reviewIntervalMonths: atual.reviewIntervalMonths };
            await acao.executar(tx, req, travado);
            return travado;
          });
        } catch (e) {
          req.log.error({ err: e, documento: lido.id, acao: acao.caminho }, 'ação do fluxo falhou');
          return reply.code(500).send({ erro: 'gravacao', mensagem: acao.falha });
        }
        if (!doc) return naoEncontrado(reply);
        await auditar(req, acao.auditoria, `id=${doc.id}`);
        return acao.sucesso(doc);
      },
    );
  }

  // ---------------------------------------------------------------------
  // Configuração, notificações, setor em foco e situação
  // ---------------------------------------------------------------------
  await app.register(rotasDaConfiguracao, { prefix: '/configuracao' });
  await app.register(rotasDeNotificacoes);

  // Parte 2 (docs/porte-documentos-parte2.md §3): indicadores, lançamentos,
  // importação e exportação, planos de ação e o Dashboard, no mesmo escopo
  // (o multipart registrado acima vale para a importação).
  await app.register(rotasDosIndicadores);
};

/**
 * O JSON de details da linha do tempo, decodificado para a tela: um objeto
 * com {de, para} ou valores simples; o que não for isso vira texto (e um
 * JSON ilegível, nulo).
 */
type ValorDetalhe = string | number | boolean | null | { de: string; para: string };

function detalhesDoEvento(bruto: string | null): Record<string, ValorDetalhe> | null {
  if (bruto === null || bruto === '') return null;
  let v: unknown;
  try {
    v = JSON.parse(bruto);
  } catch {
    return null;
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const saida: Record<string, ValorDetalhe> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (x === null || typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') saida[k] = x;
    else if (
      typeof x === 'object' &&
      typeof (x as { de?: unknown }).de === 'string' &&
      typeof (x as { para?: unknown }).para === 'string'
    ) {
      saida[k] = { de: (x as { de: string }).de, para: (x as { para: string }).para };
    } else saida[k] = JSON.stringify(x);
  }
  return saida;
}
