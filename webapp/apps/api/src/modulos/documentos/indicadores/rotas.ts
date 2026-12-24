/**
 * Rotas autenticadas da parte 2 dos Documentos — {BASE_PATH}/api/documentos/...
 * (docs/porte-documentos-parte2.md, §3.1): indicadores (lista e painel,
 * modelos, cadastro, visualização, série, lançamentos, exportação,
 * importação), planos de ação e o Dashboard. Cada rota declara config.perm;
 * a auditoria vai no formato do audit_log() do módulo (DI105: ação sem
 * ponto, entidade e id nulos, detalhes "chave=valor"). Registradas dentro
 * das rotas da parte 1 (mesmo prefixo, mesmo multipart).
 */
import { Readable } from 'node:stream';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { z } from 'zod';
import { docIndicatorData, docIndicatorDataValues, docIndicatorVariables, type Db } from '@unificar/db';
import { Documentos, ErroApi, ParamId, trimPhp } from '@unificar/shared';
import { autenticado, pedidoDeNavegacao } from '../../../contextos/autenticado';
import { hojeSaoPaulo } from '../../../nucleo/datas';
import { Lotado, PorChave, Vagas, liberarNoFim, type Liberar } from '../../../nucleo/documentos/carga';
import { carimboSaoPaulo } from '../csv';
import { escopoDe, setorEmFoco, setorPermitido, setoresOferecidos, acharSetorAtivo } from '../escopo';
import { inteiroValidado, limparPhp } from '../regras';
import {
  acharIndicador,
  acreditacoesDosIndicadores,
  categoriasDosIndicadores,
  contarIndicadores,
  conferenciaDaImportacao,
  lancamentosEmLotes,
  lancamentosRecentes,
  listarIndicadores,
  percorrerSeries,
  serieDoIndicador,
  tamanhoDaExportacao,
  responsaveisDoFormulario,
  usuariosAtivos,
  valoresDaSerie,
  variaveisDoIndicador,
  type FiltroDaLista,
  type IndicadorEncontrado,
} from './consultas';
import { ExportacaoAcimaDoTeto, bytesEstimados, comTetoDeBytes, csvEmFluxo, jsonEmFluxo } from './exportacao';
import { atualizarIndicador, criarIndicador, removerIndicador, variaveisComValores } from './gravacao';
import { importarCsv, textoDoArquivo } from './importacao';
import {
  DataJaUsada,
  cabeNaColuna,
  calcularLancamento,
  dataDeReferencia,
  gravarLancamento,
} from './lancamentos';
import { montarPainel } from './painel';
import { acharAcao, criarAcao, listarPlanos, mudarSituacao, mudarVinculo } from './planos';
import { coletarIndicador, validarIndicador, type Gravado } from './regras';

const D = Documentos;
const M = D.MENSAGENS_INDICADORES;
const T = D.TETOS_INDICADORES;

/**
 * Folga para o envelope do multipart da importação (cabeçalhos das partes e
 * o boundary) além do arquivo: Content-Length acima de
 * DOCUMENTOS_IMPORTACAO_MAX_BYTES + esta folga é recusado antes de ler o
 * corpo. O Nginx usa a mesma soma (deploy/vps/nginx/unificar-app.conf; o
 * implantacao.test.ts confere).
 */
export const FOLGA_DO_ENVELOPE_DA_IMPORTACAO = 64 * 1024;

const erros = {
  403: ErroApi,
  404: ErroApi,
  409: ErroApi,
  413: ErroApi,
  422: Documentos.ErroValidacaoDocumento.or(ErroApi),
  429: ErroApi,
  500: ErroApi,
  503: ErroApi,
} as const;

/** audit_log() do módulo (DI105). */
function auditar(req: FastifyRequest, acao: string, detalhes: string): Promise<void> {
  return autenticado(req).auditar(acao, null, null, detalhes);
}

const naoEncontrado = (reply: FastifyReply, mensagem: string = M.indicadorNaoEncontrado) =>
  reply.code(404).send({ erro: 'nao_encontrado', mensagem });

const invalido = (reply: FastifyReply, lista: string[]) =>
  reply.code(422).send({ erro: 'validacao', mensagem: lista.join('\n'), erros: lista });

/** Erro do banco: só a classe e o código no log (XI15; nada do texto, que pode ter valores). */
function falhou(req: FastifyRequest, onde: string, e: unknown): void {
  const err = e as { name?: string; code?: string; errno?: number };
  req.log.error({ classe: err.name ?? 'Error', codigo: err.code ?? err.errno ?? '-' }, `${onde} falhou`);
}

/**
 * Uma resposta em fluxo a partir de um gerador de texto (a exportação,
 * carga1-01). Respeita a contrapressão do socket (Readable.from) e, se a
 * pessoa desiste, para o gerador (e com ele a leitura do banco). Um erro no
 * meio vai ao log só com a classe e o código (XI15) e corta a resposta; o
 * teto de bytes (carga2-03) vai ao log com o id do indicador.
 */
function emFluxo(req: FastifyRequest, partes: AsyncGenerator<string>, indicadorId: number): Readable {
  async function* seguro() {
    try {
      yield* partes;
    } catch (e) {
      if (e instanceof ExportacaoAcimaDoTeto)
        req.log.warn({ indicador: indicadorId, teto: e.teto }, 'exportação cortada no teto de bytes');
      else falhou(req, 'exportar indicador (fluxo)', e);
      throw new Error('exportação interrompida', { cause: e });
    }
  }
  return Readable.from(seguro(), { objectMode: false });
}

/** O setor em foco da sessão (D15, revalidado a cada pedido). */
async function foco(req: FastifyRequest): Promise<number> {
  return (await setorEmFoco(req)).id;
}

/** Os campos do formulário com os padrões já aplicados (a saída do contrato). */
type CamposCompletos = z.output<typeof Documentos.CamposIndicador>;

/** As colunas do indicador como o formulário as mostra (DI25). */
function camposDoIndicador(
  ind: IndicadorEncontrado,
  variaveis: { codigo: string; rotulo: string; unidade: string | null }[],
): CamposCompletos {
  return {
    nome: ind.nome,
    periodicidade: ind.periodicidade,
    unidade: ind.unidade ?? '',
    meta: ind.metaNumerica !== null && ind.metaNumerica !== '' ? ind.metaNumerica : (ind.meta ?? ''),
    direcao: ind.direcao,
    tolerancia: ind.tolerancia,
    formula: ind.formula ?? '',
    tipoGrafico: ind.tipoGrafico,
    categoria: ind.categoria ?? '',
    casas: String(ind.casas),
    descricao: ind.descricao ?? '',
    variaveisLegado: ind.variaveisLegado ?? '',
    referencia: ind.referencia ?? '',
    fonteReferencia: ind.fonteReferencia ?? '',
    responsavelId: ind.responsavelId ? String(ind.responsavelId) : '',
    acreditacao: ind.acreditacao ?? '',
    modelo: ind.modelo ?? '',
    setorId: ind.setorId ? String(ind.setorId) : '',
    variaveis: variaveis.map((v) => ({ codigo: v.codigo, rotulo: v.rotulo, unidade: v.unidade ?? '' })),
    confirmarRemocaoDeVariaveis: false,
  };
}

export const rotasDosIndicadores: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;
  const base = config.BASE_PATH;
  const tetoSerie = config.DOCUMENTOS_SERIE_MAX_PONTOS;
  const tetoDaLista = config.DOCUMENTOS_LISTA_MAX_PONTOS;

  // XI13: importações em andamento por pessoa e no processo.
  const importacoesPorPessoa = new PorChave(config.DOCUMENTOS_IMPORTACOES_POR_PESSOA);
  const importacoesNoProcesso = new PorChave(config.DOCUMENTOS_IMPORTACOES_MAX);
  // carga2-02: vagas próprias da exportação de indicadores (as mesmas
  // quantidades das do CSV da parte 1, que ficam livres para ela). O teto por
  // pessoa continua o da parte 1: uma exportação de cada vez, das duas partes.
  const exportacoesNoProcesso = new Vagas(
    config.DOCUMENTOS_CSV_SIMULTANEOS,
    config.DOCUMENTOS_CSV_FILA,
    config.DOCUMENTOS_CSV_ESPERA_MS,
  );
  // carga2-05: lista e série em andamento por pessoa (o resto recebe 429).
  const consultasPorPessoa = new PorChave(config.DOCUMENTOS_LISTA_POR_PESSOA);

  /** A vaga de lista/série da pessoa (carga2-05); null = recusado com 429. */
  async function vagaDeConsulta(req: FastifyRequest, reply: FastifyReply): Promise<Liberar | null> {
    const liberar = consultasPorPessoa.tentar(`pessoa:${autenticado(req).usuario.id}`);
    if (liberar) return liberar;
    await reply.code(429).header('retry-after', '2').send({ erro: 'ocupado', mensagem: M.consultasDemais });
    return null;
  }

  // ---------------------------------------------------------------------
  // Lista e painel (DI7–DI19)
  // ---------------------------------------------------------------------

  app.get(
    '/indicadores',
    {
      config: { perm: 'documentos:indicators.view' },
      schema: {
        querystring: D.FiltroIndicadores,
        response: { 200: D.ListaIndicadoresResposta, 429: ErroApi },
      },
    },
    async (req, reply) => {
      const liberarConsulta = await vagaDeConsulta(req, reply);
      if (!liberarConsulta) return reply;
      try {
        return await listaDosIndicadores(req);
      } finally {
        liberarConsulta();
      }
    },
  );

  async function listaDosIndicadores(
    req: FastifyRequest<{ Querystring: z.output<typeof D.FiltroIndicadores> }>,
  ) {
    {
      const q = req.query;
      const filtro: FiltroDaLista = {
        tipo: trimPhp(q.periodicidade),
        busca: limparPhp(q.busca),
        categoria: limparPhp(q.categoria),
        acreditacao: limparPhp(q.acreditacao),
        responsavel: inteiroValidado(trimPhp(q.responsavel)),
        foco: await foco(req),
      };
      const meta = trimPhp(q.meta);
      const [lista, total, categorias, acreditacoes, responsaveis] = await Promise.all([
        listarIndicadores(req, filtro),
        contarIndicadores(req, filtro),
        categoriasDosIndicadores(req),
        acreditacoesDosIndicadores(req),
        usuariosAtivos(db),
      ]);
      const itens: Documentos.ItemListaIndicador[] = [];
      const porId = new Map(lista.map((l) => [l.id, l]));
      // carga1-03: teto por série e, somadas, por pedido (as mais longas são cortadas).
      let cortou = false;
      const tetoAplicado = await percorrerSeries(
        db,
        lista.map((l) => l.id),
        tetoSerie,
        (id, serie, limitada, contagem) => {
          if (limitada) cortou = true;
          const ind = porId.get(id)!;
          const valores = serie.map((p) => p.valor);
          const ultimo = valores.length > 0 ? valores[valores.length - 1]! : null;
          const situacao =
            ultimo !== null && ind.metaNumerica !== null
              ? D.situacaoDaMeta(ultimo, ind.metaNumerica, ind.direcao, D.floatPhp(ind.tolerancia))
              : null;
          const t = valores.length >= 2 ? D.tendencia(valores) : null;
          itens.push({
            id: ind.id,
            nome: ind.nome,
            setor: ind.setor,
            periodicidade: ind.periodicidade,
            unidade: ind.unidade,
            categoria: ind.categoria,
            acreditacao: ind.acreditacao,
            responsavel: ind.responsavel,
            casas: ind.casas,
            metaNumerica: ind.metaNumerica,
            ultimoValor: ultimo,
            ultimaData: serie.length > 0 ? serie[serie.length - 1]!.data : null,
            situacao,
            tendencia: t ? { direcao: t.direcao, variacaoPct: t.variacaoPct } : null,
            sparkline: valores.slice(-T.sparkline),
            lancamentos: contagem,
          });
        },
        undefined,
        tetoDaLista,
      );
      // Cartões antes do filtro de situação (DI11).
      const cartoes = {
        total: itens.length,
        naMeta: itens.filter((x) => x.situacao === 'met').length,
        tolerancia: itens.filter((x) => x.situacao === 'tolerance').length,
        foraDaMeta: itens.filter((x) => x.situacao === 'missed').length,
        semDados: itens.filter((x) => x.situacao === null).length,
      };
      let filtrados = itens;
      if (['met', 'tolerance', 'missed', 'no_data'].includes(meta)) {
        const quer = meta === 'no_data' ? null : meta;
        filtrados = itens.filter((x) => x.situacao === quer);
      }
      // Grupos por categoria em ksort (DI12); dentro do grupo, a ordem do nome.
      const grupos = new Map<string, Documentos.ItemListaIndicador[]>();
      for (const x of filtrados) {
        const cat =
          x.categoria === null || x.categoria === '' || x.categoria === '0' ? 'Sem categoria' : x.categoria;
        let g = grupos.get(cat);
        if (!g) grupos.set(cat, (g = []));
        g.push(x);
      }
      const ordenadas = D.ordenarComoKsort([...grupos.keys()], (k) => k);
      return {
        cartoes,
        grupos: ordenadas.map((categoria) => {
          const g = grupos.get(categoria)!;
          return { categoria, foraDaMeta: g.filter((x) => x.situacao === 'missed').length, itens: g };
        }),
        porCategoria: ordenadas.map((categoria) => {
          const g = grupos.get(categoria)!;
          return {
            categoria,
            naMeta: g.filter((x) => x.situacao === 'met').length,
            tolerancia: g.filter((x) => x.situacao === 'tolerance').length,
            foraDaMeta: g.filter((x) => x.situacao === 'missed').length,
            semDados: g.filter((x) => x.situacao === null).length,
          };
        }),
        categorias,
        acreditacoes,
        responsaveis,
        totalAntesDoTeto: total,
        limitada: total > lista.length,
        setorEmFocoId: filtro.foco,
        limiteDasSeries: cortou ? tetoAplicado : null,
      };
    }
  }

  // ---------------------------------------------------------------------
  // Modelos (DI75–DI77)
  // ---------------------------------------------------------------------

  app.get(
    '/indicadores/modelos',
    {
      config: { perm: 'documentos:indicators.create' },
      schema: { querystring: D.FiltroModelos, response: { 200: D.ListaModelosResposta } },
    },
    async (req) => {
      const categoria = trimPhp(req.query.categoria);
      const busca = limparPhp(req.query.busca);
      let modelos = [...D.MODELOS_INDICADOR];
      if (categoria !== '') modelos = modelos.filter((m) => m.categoria === categoria);
      if (busca !== '') {
        const agulha = busca.toLowerCase();
        modelos = modelos.filter(
          (m) => m.nome.toLowerCase().includes(agulha) || m.descricao.toLowerCase().includes(agulha),
        );
      }
      const grupos = new Map<string, Documentos.ModeloIndicador[]>();
      for (const m of modelos) {
        let g = grupos.get(m.categoria);
        if (!g) grupos.set(m.categoria, (g = []));
        g.push(m);
      }
      return {
        categorias: D.categoriasDosModelos(),
        grupos: D.ordenarComoKsort([...grupos.keys()], (k) => k).map((c) => ({
          categoria: c,
          modelos: grupos.get(c)!,
        })),
      };
    },
  );

  // ---------------------------------------------------------------------
  // Formulário (DI21–DI25)
  // ---------------------------------------------------------------------

  async function setoresDoFormulario(req: FastifyRequest, setorGravado: number | null) {
    const setores: Documentos.SetorDoFormulario[] = (await setoresOferecidos(req)).map((s) => ({
      id: s.id,
      nome: s.nome,
      codigo: s.codigo ?? null,
      inativo: false,
    }));
    // XI4: o setor gravado que saiu da lista (inativo) e que a gravação mantém.
    if (setorGravado && !setores.some((s) => s.id === setorGravado)) {
      const s = await acharSetorAtivo(db, setorGravado, autenticado(req).sessao.hospitalId, {
        aceitarInativo: true,
      });
      if (s && setorPermitido(await escopoDe(req), s.id)) {
        setores.push({ id: s.id, nome: s.name, codigo: s.code ?? null, inativo: true });
      }
    }
    return setores;
  }

  app.get(
    '/indicadores/formulario',
    {
      config: { perm: 'documentos:indicators.create' },
      schema: { querystring: D.ConsultaFormularioIndicador, response: { 200: D.DadosFormularioIndicador } },
    },
    async (req) => {
      const slug = trimPhp(req.query.modelo);
      const modelo = slug !== '' ? D.acharModelo(slug) : null;
      const texto = (n: number | null) => (n === null ? '' : D.floatParaTextoPhp(n));
      const campos: CamposCompletos = modelo
        ? {
            nome: modelo.nome,
            periodicidade: modelo.periodicidade,
            unidade: modelo.unidade,
            meta: texto(modelo.meta),
            direcao: modelo.direcao,
            tolerancia: texto(modelo.tolerancia),
            formula: modelo.formula,
            tipoGrafico: modelo.tipoGrafico,
            categoria: modelo.categoria,
            casas: String(modelo.casas),
            descricao: modelo.descricao,
            variaveisLegado: '',
            referencia: texto(modelo.referencia),
            fonteReferencia: modelo.fonteReferencia ?? '',
            responsavelId: '',
            acreditacao: modelo.acreditacao ?? '',
            modelo: slug,
            setorId: '',
            variaveis: modelo.variaveis.map((v) => ({ ...v })),
            confirmarRemocaoDeVariaveis: false,
          }
        : {
            nome: '',
            periodicidade: 'monthly',
            unidade: '',
            meta: '',
            direcao: 'higher_better',
            tolerancia: '0',
            formula: '',
            tipoGrafico: 'line',
            categoria: '',
            casas: '2',
            descricao: '',
            variaveisLegado: '',
            referencia: '',
            fonteReferencia: '',
            responsavelId: '',
            acreditacao: '',
            modelo: '',
            setorId: '',
            variaveis: [],
            confirmarRemocaoDeVariaveis: false,
          };
      const sugerido = await foco(req);
      return {
        id: null,
        campos,
        setores: await setoresDoFormulario(req, null),
        responsaveis: await responsaveisDoFormulario(db, null),
        setorSugerido: sugerido > 0 ? sugerido : null,
        periodicidadeLegada: null,
        aviso: modelo ? M.modeloCarregado(modelo.nome) : null,
      };
    },
  );

  app.get(
    '/indicadores/:id/formulario',
    {
      config: { perm: 'documentos:indicators.edit' },
      schema: { params: ParamId, response: { 200: D.DadosFormularioIndicador, 404: ErroApi } },
    },
    async (req, reply) => {
      const ind = await acharIndicador(req, req.params.id);
      if (!ind) return naoEncontrado(reply);
      const variaveis = await variaveisDoIndicador(db, ind.id);
      return {
        id: ind.id,
        campos: camposDoIndicador(ind, variaveis),
        setores: await setoresDoFormulario(req, ind.setorId),
        responsaveis: await responsaveisDoFormulario(db, ind.responsavelId),
        setorSugerido: ind.setorId,
        periodicidadeLegada: ['weekly', 'quarterly', 'semester'].includes(ind.periodicidade)
          ? ind.periodicidade
          : null,
        aviso: null,
      };
    },
  );

  // ---------------------------------------------------------------------
  // Gravação (DI27–DI34)
  // ---------------------------------------------------------------------

  app.post(
    '/indicadores',
    {
      config: { perm: 'documentos:indicators.create' },
      schema: { body: D.CamposIndicador, response: { 200: D.GravacaoIndicadorResposta, ...erros } },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const col = await coletarIndicador(req, req.body, null);
      const lista = validarIndicador(col, null);
      if (lista.length > 0) return invalido(reply, lista);
      let id: number;
      try {
        id = await criarIndicador(db, ctx.sessao.hospitalId, col.dados, col.variaveis, ctx.usuario.id);
      } catch (e) {
        falhou(req, 'criar indicador', e);
        return reply.code(500).send({ erro: 'interno', mensagem: M.erroCriar });
      }
      await auditar(req, 'indicator_created', `id=${id}, name=${col.dados.nome}`);
      return { id, mensagem: M.criado };
    },
  );

  app.put(
    '/indicadores/:id',
    {
      config: { perm: 'documentos:indicators.edit' },
      schema: {
        params: ParamId,
        body: D.CamposIndicador,
        response: { 200: D.GravacaoIndicadorResposta, ...erros, 409: D.ErroVariaveisComValores },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const id = req.params.id;
      const antes = await acharIndicador(req, id);
      if (!antes) return naoEncontrado(reply);
      const gravado: Gravado = {
        setorId: antes.setorId,
        periodicidade: antes.periodicidade,
        responsavelId: antes.responsavelId,
      };
      const col = await coletarIndicador(req, req.body, gravado);
      const lista = validarIndicador(col, gravado);
      if (lista.length > 0) return invalido(reply, lista);
      type Saida = 'ok' | 'sumiu' | { comValores: { codigo: string; lancamentos: number }[] };
      let saida: Saida;
      try {
        saida = await db.transaction(async (tx) => {
          // XI20: a trava e a releitura (removido ou fora do escopo no meio → some).
          const atual = await acharIndicador(req, id, { tx: tx as unknown as Db, travar: true });
          if (!atual) return 'sumiu' as const;
          if (!req.body.confirmarRemocaoDeVariaveis) {
            const comValores = await variaveisComValores(tx, id, col.variaveis);
            if (comValores.length > 0) return { comValores };
          }
          await atualizarIndicador(tx, id, ctx.sessao.hospitalId, col.dados, col.variaveis);
          return 'ok' as const;
        });
      } catch (e) {
        falhou(req, 'atualizar indicador', e);
        return reply.code(500).send({ erro: 'interno', mensagem: M.erroAtualizar });
      }
      if (saida === 'sumiu') return naoEncontrado(reply);
      if (saida !== 'ok') {
        return reply.code(409).send({
          erro: 'variaveis_com_valores',
          mensagem: saida.comValores.map((v) => M.variavelComValores(v.codigo, v.lancamentos)).join('\n'),
          variaveis: saida.comValores,
        });
      }
      await auditar(req, 'indicator_updated', `id=${id}`);
      return { id, mensagem: M.atualizado };
    },
  );

  app.delete(
    '/indicadores/:id',
    {
      config: { perm: 'documentos:indicators.delete' },
      schema: { params: ParamId, response: { 200: D.MensagemResposta, ...erros } },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const id = req.params.id;
      let removeu: boolean;
      try {
        removeu = await db.transaction(async (tx) => {
          // XI1: o escopo e a existência conferidos (o PHP não confere, PDI1).
          const atual = await acharIndicador(req, id, { tx: tx as unknown as Db, travar: true });
          if (!atual) return false;
          return removerIndicador(tx, id, ctx.sessao.hospitalId);
        });
      } catch (e) {
        falhou(req, 'remover indicador', e);
        return reply.code(500).send({ erro: 'interno', mensagem: M.erroRemover });
      }
      if (!removeu) return naoEncontrado(reply);
      await auditar(req, 'indicator_deleted', `id=${id}`);
      return { mensagem: M.removido, tipo: 'sucesso' as const };
    },
  );

  // ---------------------------------------------------------------------
  // Visualização e série (DI35–DI43, DI70)
  // ---------------------------------------------------------------------

  app.get(
    '/indicadores/:id',
    {
      config: { perm: 'documentos:indicators.view' },
      schema: { params: ParamId, response: { 200: D.DetalheIndicador, 404: ErroApi } },
    },
    async (req, reply) => {
      const ind = await acharIndicador(req, req.params.id);
      if (!ind) return naoEncontrado(reply);
      // seg1-02: a análise lê só os valores; o histórico, sem as observações.
      const [variaveis, recentes, serie] = await Promise.all([
        variaveisDoIndicador(db, ind.id),
        lancamentosRecentes(db, ind.id, T.lancamentosNaTela),
        valoresDaSerie(db, ind.id, tetoSerie),
      ]);
      const a = D.analiseCompleta(serie.valores, ind.metaNumerica, ind.direcao, ind.tolerancia);
      const tol = D.floatPhp(ind.tolerancia);
      return {
        indicador: configuracao(ind),
        variaveis: variaveis.map((v) => ({
          id: v.id,
          codigo: v.codigo,
          rotulo: v.rotulo,
          unidade: v.unidade,
        })),
        lancamentos: recentes.map((l) => ({
          id: l.id,
          data: l.data,
          valor: l.valor,
          porNome: l.porNome,
          variaveis: { ...l.variaveis },
          situacao:
            ind.metaNumerica !== null
              ? D.situacaoDaMeta(D.floatPhp(l.valor), ind.metaNumerica, ind.direcao, tol)
              : null,
        })),
        analise: a,
        serieLimitada: serie.limitada,
      };
    },
  );

  function configuracao(ind: IndicadorEncontrado): Documentos.ConfiguracaoIndicador {
    return {
      id: ind.id,
      nome: ind.nome,
      periodicidade: ind.periodicidade,
      unidade: ind.unidade,
      categoria: ind.categoria,
      casas: ind.casas,
      meta: ind.meta,
      metaNumerica: ind.metaNumerica,
      direcao: ind.direcao as Documentos.DirecaoMeta,
      tolerancia: ind.tolerancia,
      referencia: ind.referencia,
      fonteReferencia: ind.fonteReferencia,
      acreditacao: ind.acreditacao,
      formula: ind.formula,
      tipoGrafico: ind.tipoGrafico as Documentos.TipoGrafico,
      descricao: ind.descricao,
      setor: ind.setor,
      responsavel: ind.responsavel,
      cadastradoPor: ind.cadastradoPor,
    };
  }

  app.get(
    '/indicadores/:id/serie',
    {
      config: { perm: 'documentos:indicators.view' },
      schema: { params: ParamId, response: { 200: D.SerieIndicadorResposta, 404: ErroApi, 429: ErroApi } },
    },
    async (req, reply) => {
      const liberarConsulta = await vagaDeConsulta(req, reply);
      if (!liberarConsulta) return reply;
      try {
        const ind = await acharIndicador(req, req.params.id);
        if (!ind) return naoEncontrado(reply);
        const s = await serieDoIndicador(db, ind.id, tetoSerie);
        return { indicadorId: ind.id, pontos: s.pontos, limitada: s.limitada };
      } finally {
        liberarConsulta();
      }
    },
  );

  // ---------------------------------------------------------------------
  // Lançamentos (DI60–DI66)
  // ---------------------------------------------------------------------

  app.get(
    '/indicadores/:id/lancamento',
    {
      config: { perm: 'documentos:indicators.record' },
      schema: {
        params: ParamId,
        querystring: D.ConsultaFormularioLancamento,
        response: { 200: D.DadosFormularioLancamento, 404: ErroApi },
      },
    },
    async (req, reply) => {
      const ind = await acharIndicador(req, req.params.id);
      if (!ind) return naoEncontrado(reply);
      const variaveis = await variaveisDoIndicador(db, ind.id);
      const dataId = inteiroValidado(trimPhp(req.query.lancamento));
      let lancamento: Documentos.DadosFormularioLancamento['lancamento'] = null;
      if (dataId > 0 && dataId <= 4294967295) {
        const [l] = await db
          .select({
            id: docIndicatorData.id,
            data: docIndicatorData.referenceDate,
            valor: docIndicatorData.value,
            observacoes: docIndicatorData.observations,
          })
          .from(docIndicatorData)
          .where(
            and(
              eq(docIndicatorData.id, dataId),
              eq(docIndicatorData.indicatorId, ind.id),
              isNull(docIndicatorData.deletedAt),
            ),
          )
          .limit(1);
        if (l) {
          const [recente] = (await lancamentosRecentesPorId(db, ind.id, l.id)) ?? [];
          lancamento = { ...l, valoresVariaveis: recente ?? {} };
        }
      }
      return {
        indicador: {
          id: ind.id,
          nome: ind.nome,
          unidade: ind.unidade,
          formula: ind.formula,
          casas: ind.casas,
          metaNumerica: ind.metaNumerica,
          direcao: ind.direcao as Documentos.DirecaoMeta,
          tolerancia: ind.tolerancia,
        },
        variaveis: variaveis.map((v) => ({
          id: v.id,
          codigo: v.codigo,
          rotulo: v.rotulo,
          unidade: v.unidade,
        })),
        lancamento,
        dataPadrao: hojeSaoPaulo(),
      };
    },
  );

  app.post(
    '/indicadores/:id/lancamentos',
    {
      config: { perm: 'documentos:indicators.record' },
      schema: {
        params: ParamId,
        body: D.CamposLancamento,
        response: { 200: D.GravacaoLancamentoResposta, ...erros },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const ind = await acharIndicador(req, req.params.id);
      if (!ind) return naoEncontrado(reply);
      const variaveis = await variaveisDoIndicador(db, ind.id);
      const b = req.body;
      const lista: string[] = [];
      const data = dataDeReferencia(b.data ?? '');
      if (!data) lista.push(M.dataInvalida);
      const calc = calcularLancamento(
        ind.formula,
        variaveis,
        b.valoresVariaveis ?? {},
        trimPhp(b.valor ?? ''),
      );
      lista.push(...calc.erros);
      const observacoes = limparPhp(b.observacoes);
      // seg1-02: a observação cabe na coluna TEXT (o PHP só falha no banco).
      if (D.bytesUtf8(observacoes) > D.LIMITES_INDICADOR.textoBytes)
        lista.push(M.campoLongoBytes('Observações', D.LIMITES_INDICADOR.textoBytes));
      if (lista.length > 0) return invalido(reply, lista);
      if (!cabeNaColuna(calc.valor!, calc.valoresVariaveis)) {
        return reply.code(422).send({ erro: 'validacao', mensagem: M.erroLancar, erros: [M.erroLancar] });
      }
      let r: { id: number; reaproveitado: boolean } | 'sumiu';
      try {
        r = await db.transaction(async (tx) => {
          const atual = await acharIndicador(req, ind.id, { tx: tx as unknown as Db, travar: true });
          if (!atual) return 'sumiu' as const;
          return gravarLancamento(
            tx,
            ind.id,
            data!,
            calc.valor!,
            observacoes,
            ctx.usuario.id,
            calc.valoresVariaveis,
          );
        });
      } catch (e) {
        if (!(e instanceof DataJaUsada)) falhou(req, 'lançar', e);
        return reply.code(500).send({ erro: 'interno', mensagem: M.erroLancar });
      }
      if (r === 'sumiu') return naoEncontrado(reply);
      await auditar(
        req,
        'indicator_data_saved',
        `indicator=${ind.id}, data=${r.id}, value=${D.floatParaTextoPhp(calc.valor!)}`,
      );
      return { id: r.id, mensagem: M.lancado, reaproveitado: r.reaproveitado };
    },
  );

  app.delete(
    '/indicadores/:id/lancamentos/:lancamentoId',
    {
      config: { perm: 'documentos:indicators.record' },
      schema: { params: D.ParamLancamento, response: { 200: D.MensagemResposta, ...erros } },
    },
    async (req, reply) => {
      const { id, lancamentoId } = req.params;
      let r: 'ok' | 'indicador' | 'lancamento';
      try {
        r = await db.transaction(async (tx) => {
          const atual = await acharIndicador(req, id, { tx: tx as unknown as Db, travar: true });
          if (!atual) return 'indicador' as const;
          const [u] = await tx
            .update(docIndicatorData)
            .set({ deletedAt: sql`NOW()` })
            .where(
              and(
                eq(docIndicatorData.id, lancamentoId),
                eq(docIndicatorData.indicatorId, id),
                isNull(docIndicatorData.deletedAt),
              ),
            );
          return u.affectedRows > 0 ? ('ok' as const) : ('lancamento' as const);
        });
      } catch (e) {
        falhou(req, 'remover lançamento', e);
        return reply.code(500).send({ erro: 'interno', mensagem: M.erroRemoverLancamento });
      }
      if (r === 'indicador') return naoEncontrado(reply);
      if (r === 'lancamento') return naoEncontrado(reply, M.lancamentoNaoEncontrado);
      await auditar(req, 'indicator_data_deleted', `indicator=${id}, data=${lancamentoId}`);
      return { mensagem: M.lancamentoRemovido, tipo: 'sucesso' as const };
    },
  );

  // ---------------------------------------------------------------------
  // Exportação (DI67–DI69)
  // ---------------------------------------------------------------------

  const DESTINOS_DE_NAVEGACAO = new Set(['', 'document', 'iframe', 'frame', 'empty']);

  /** X18 da parte 1: um subrecurso (<img>, CSS...) com o endereço não exporta nem audita. */
  async function semSubrecurso(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
    const destino: unknown = req.headers['sec-fetch-dest'];
    const primeiro: unknown = Array.isArray(destino) ? destino[0] : destino;
    const valor = typeof primeiro === 'string' ? primeiro.trim().toLowerCase() : '';
    if (DESTINOS_DE_NAVEGACAO.has(valor)) return;
    return reply.code(403).send({ erro: 'subrecurso', mensagem: D.MENSAGENS_DOCUMENTOS.subrecursoRecusado });
  }

  /**
   * A vaga de uma exportação: o teto por pessoa do CSV da parte 1 (uma de cada
   * vez, das duas partes) e as vagas próprias do processo (carga2-02). null =
   * recusado. web2-01: o "CSV" é um link que o navegador abre direto; a
   * navegação volta à visualização com o aviso, em vez do JSON na aba.
   */
  async function vagaDeExportacao(
    req: FastifyRequest,
    reply: FastifyReply,
    id: number,
  ): Promise<Liberar | null> {
    const ocupado = async (codigo: 429 | 503) => {
      if (pedidoDeNavegacao(req))
        await reply.code(303).redirect(`${base}/documentos/indicadores/${id}?aviso=exportacoes-demais`);
      else
        await reply
          .code(codigo)
          .header('retry-after', '5')
          .send({ erro: 'ocupado', mensagem: D.MENSAGENS_DOCUMENTOS.exportacoesDemais });
      return null;
    };
    const daPessoa = app.cargaDocumentos.csvPorPessoa.tentar(`pessoa:${autenticado(req).usuario.id}`);
    if (!daPessoa) return ocupado(429);
    let vaga: Liberar;
    try {
      vaga = await exportacoesNoProcesso.entrar();
    } catch (e) {
      daPessoa();
      if (!(e instanceof Lotado)) throw e;
      return ocupado(503);
    }
    // carga2-02: teto de tempo da vaga à entrega — quem lê devagar demais tem
    // a conexão cortada, e a vaga volta (o 'close' solta liberarNoFim).
    const prazo = setTimeout(() => {
      if (reply.raw.writableFinished || reply.raw.destroyed) return;
      req.log.warn({ indicador: id }, 'exportação cortada no teto de tempo');
      reply.raw.destroy();
    }, config.DOCUMENTOS_EXPORTACAO_TEMPO_MS);
    prazo.unref();
    return liberarNoFim(reply.raw, () => {
      clearTimeout(prazo);
      vaga();
      daPessoa();
    });
  }

  /** A volta da entrada para quem abriu o CSV sem sessão (web2-01): a visualização do indicador. */
  const voltaDaExportacao = (params: unknown) => {
    const bruto = (params as { id?: unknown }).id;
    const id = typeof bruto === 'string' || typeof bruto === 'number' ? String(bruto) : '';
    return /^\d{1,10}$/.test(id) ? `/documentos/indicadores/${id}` : '/documentos/indicadores';
  };

  app.get(
    '/indicadores/:id/exportar',
    {
      config: { perm: 'documentos:indicators.export', voltaSemSessao: voltaDaExportacao },
      onRequest: semSubrecurso,
      // web2-01: sem a permissão (tirada depois de a tela abrir), a navegação
      // volta à visualização com o aviso, em vez do JSON 403 na aba.
      onSend: async (req, reply, corpo) => {
        if (reply.statusCode !== 403 || !pedidoDeNavegacao(req)) return corpo;
        const id = voltaDaExportacao(req.params);
        void reply.code(303).header('location', `${base}${id}?aviso=sem-permissao`);
        reply.removeHeader('content-type');
        return '';
      },
      schema: { params: ParamId, querystring: D.ConsultaExportacaoIndicador },
    },
    async (req, reply) => {
      const csv = trimPhp(req.query.formato) === 'csv';
      const ind = await acharIndicador(req, req.params.id);
      if (!ind) {
        // XI26: o navegador volta à tela com o aviso; o JSON responde 404.
        if (csv)
          return reply.code(303).redirect(`${base}/documentos/indicadores?aviso=indicador-nao-encontrado`);
        return naoEncontrado(reply);
      }
      // carga2-01: a vaga ANTES da estimativa (a soma dos tamanhos das
      // observações lê os textos no banco: fora dos tetos, uma pessoa
      // sozinha prendia o banco com exportações simultâneas).
      const liberar = await vagaDeExportacao(req, reply, ind.id);
      if (!liberar) return reply;
      try {
        let tamanho;
        try {
          tamanho = await tamanhoDaExportacao(db, ind.id, T.lancamentosNaExportacao);
        } catch (e) {
          falhou(req, 'exportar indicador', e);
          return reply.code(500).send({ erro: 'interno', mensagem: 'Erro interno' });
        }
        const teto = config.DOCUMENTOS_EXPORTACAO_MAX_BYTES;
        if (bytesEstimados(tamanho) > teto) {
          if (csv)
            return reply
              .code(303)
              .redirect(`${base}/documentos/indicadores/${ind.id}?aviso=exportacao-grande`);
          return reply.code(413).send({ erro: 'grande', mensagem: M.exportacaoGrande });
        }
        if (reply.raw.destroyed) return reply;
        let variaveis;
        try {
          variaveis = await variaveisDoIndicador(db, ind.id);
        } catch (e) {
          falhou(req, 'exportar indicador', e);
          return reply.code(500).send({ erro: 'interno', mensagem: 'Erro interno' });
        }
        // Em fluxo (carga1-01, seg1-02): um lote de lançamentos por vez; a vaga
        // só é liberada quando a resposta termina (liberarNoFim). carga2-03: os
        // bytes escritos têm o mesmo teto da estimativa.
        const lotes = lancamentosEmLotes(db, ind.id, T.lancamentosNaExportacao);
        if (csv) {
          await auditar(req, 'indicator_exported_csv', `id=${ind.id}`);
          return reply
            .type('text/csv; charset=utf-8')
            .header(
              'content-disposition',
              `attachment; filename="indicador_${ind.id}_${carimboSaoPaulo()}.csv"`,
            )
            .header('x-content-type-options', 'nosniff')
            .header('cache-control', 'private, must-revalidate')
            .send(emFluxo(req, comTetoDeBytes(csvEmFluxo(ind, variaveis, lotes), teto), ind.id));
        }
        // A análise: só os valores da série (seg1-02), lidos antes de começar a resposta.
        let serie;
        try {
          serie = await valoresDaSerie(db, ind.id, tetoSerie);
        } catch (e) {
          falhou(req, 'exportar indicador', e);
          return reply.code(500).send({ erro: 'interno', mensagem: 'Erro interno' });
        }
        const cabeca = {
          indicador: {
            ...configuracao(ind),
            modelo: ind.modelo,
            variaveisLegado: ind.variaveisLegado,
            criadoEm: ind.criadoEm,
            atualizadoEm: ind.atualizadoEm,
          },
          variaveis: variaveis.map((v) => ({
            id: v.id,
            codigo: v.codigo,
            rotulo: v.rotulo,
            unidade: v.unidade,
          })),
        };
        const analise = () => D.analiseCompleta(serie.valores, ind.metaNumerica, ind.direcao, ind.tolerancia);
        return reply
          .type('application/json; charset=utf-8')
          .send(emFluxo(req, comTetoDeBytes(jsonEmFluxo(cabeca, lotes, analise), teto), ind.id));
      } finally {
        liberar();
      }
    },
  );

  // ---------------------------------------------------------------------
  // Importação (DI71–DI74, XI13)
  // ---------------------------------------------------------------------

  app.get(
    '/indicadores/:id/importacao',
    {
      config: { perm: 'documentos:indicators.import' },
      schema: { params: ParamId, response: { 200: D.DadosImportacao, 404: ErroApi } },
    },
    async (req, reply) => {
      const ind = await acharIndicador(req, req.params.id);
      if (!ind) return naoEncontrado(reply);
      const variaveis = await variaveisDoIndicador(db, ind.id);
      return {
        indicador: { id: ind.id, nome: ind.nome },
        variaveis: variaveis.map((v) => ({
          id: v.id,
          codigo: v.codigo,
          rotulo: v.rotulo,
          unidade: v.unidade,
        })),
        limites: {
          bytes: config.DOCUMENTOS_IMPORTACAO_MAX_BYTES,
          linhas: config.DOCUMENTOS_IMPORTACAO_MAX_LINHAS,
        },
      };
    },
  );

  app.post(
    '/indicadores/:id/importacao',
    {
      config: { perm: 'documentos:indicators.import' },
      schema: { params: ParamId, response: { 200: D.ResultadoImportacao, ...erros } },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const daPessoa = importacoesPorPessoa.tentar(`pessoa:${ctx.usuario.id}`);
      if (!daPessoa)
        return reply
          .code(429)
          .header('retry-after', '5')
          .send({ erro: 'ocupado', mensagem: M.importacoesDemais });
      const doProcesso = importacoesNoProcesso.tentar('todas');
      if (!doProcesso) {
        daPessoa();
        return reply
          .code(429)
          .header('retry-after', '5')
          .send({ erro: 'ocupado', mensagem: M.importacoesDemais });
      }
      try {
        const ind = await acharIndicador(req, req.params.id);
        if (!ind) return naoEncontrado(reply);
        const maxBytes = config.DOCUMENTOS_IMPORTACAO_MAX_BYTES;
        const tamanho = Number(req.headers['content-length'] ?? 0);
        if (tamanho > maxBytes + FOLGA_DO_ENVELOPE_DA_IMPORTACAO)
          return reply.code(413).send({ erro: 'grande', mensagem: M.csvGrande });
        if (!req.isMultipart()) return invalido(reply, [M.selecioneCsv]);
        const arquivo = await req.file({
          limits: { fileSize: maxBytes + 1, files: 1, fields: 5, fieldSize: 1024 },
        });
        if (!arquivo || arquivo.fieldname !== 'arquivo') return invalido(reply, [M.selecioneCsv]);
        const partes: Buffer[] = [];
        let lidos = 0;
        for await (const pedaco of arquivo.file) {
          lidos += (pedaco as Buffer).length;
          if (lidos > maxBytes) {
            arquivo.file.resume();
            return reply.code(413).send({ erro: 'grande', mensagem: M.csvGrande });
          }
          partes.push(pedaco as Buffer);
        }
        if (arquivo.file.truncated || lidos > maxBytes)
          return reply.code(413).send({ erro: 'grande', mensagem: M.csvGrande });
        // fid1-02: como o PHP — parte sem nome de arquivo é UPLOAD_ERR_NO_FILE
        // ("Selecione..."); arquivo escolhido de 0 byte chega e o fgetcsv falha
        // ("Arquivo vazio ou formato inválido.").
        if (!arquivo.filename) return invalido(reply, [M.selecioneCsv]);
        if (lidos === 0) return invalido(reply, [M.csvVazio]);
        const texto = textoDoArquivo(Buffer.concat(partes));
        const variaveis = await variaveisDoIndicador(db, ind.id);
        const r = await importarCsv(texto, {
          db,
          indicador: ind,
          variaveis,
          lancadoPor: ctx.usuario.id,
          limites: {
            linhas: config.DOCUMENTOS_IMPORTACAO_MAX_LINHAS,
            tempoMs: config.DOCUMENTOS_IMPORTACAO_TEMPO_MS,
          },
          // A conexão caiu (a pessoa cancelou o envio ou fechou a aba). Não o
          // req.raw.destroyed: o Node destrói o pedido assim que o corpo acaba de
          // ser lido, e toda importação de verdade (por socket, não por inject)
          // parava antes da primeira linha, com "0 lançamentos importados".
          cancelada: () => reply.raw.destroyed || req.raw.socket?.destroyed === true,
          // seg2-02: XI20 a cada linha (removido, levado para fora do escopo ou
          // a pessoa tirada do setor ou da permissão no meio: para).
          conferirIndicador: conferenciaDaImportacao(req, ind.id),
        });
        if (!r.ok) {
          if (r.status === 413) return reply.code(413).send({ erro: 'grande', mensagem: r.erro });
          return invalido(reply, [r.erro]);
        }
        await auditar(
          req,
          'indicator_imported',
          `indicator=${ind.id}, imported=${r.importados}, errors=${r.erros.length}`,
        );
        return { importados: r.importados, total: r.total, erros: r.erros, interrompida: r.interrompida };
      } finally {
        doProcesso();
        daPessoa();
      }
    },
  );

  // ---------------------------------------------------------------------
  // Planos de ação (DI78–DI85)
  // ---------------------------------------------------------------------

  app.get(
    '/planos-de-acao',
    {
      config: { perm: 'documentos:actions.view' },
      schema: { querystring: D.FiltroPlanos, response: { 200: D.ListaPlanosResposta } },
    },
    async (req) => {
      const f = await foco(req);
      let indicadorId = inteiroValidado(trimPhp(req.query.indicador));
      let indicador: { id: number; nome: string } | null = null;
      if (indicadorId) {
        const ind = await acharIndicador(req, indicadorId);
        if (ind) indicador = { id: ind.id, nome: ind.nome };
        else indicadorId = 0;
      }
      const planos = await listarPlanos(req, f, indicadorId);
      const lista = await listarIndicadores(req, {
        tipo: '',
        busca: '',
        categoria: '',
        acreditacao: '',
        responsavel: 0,
        foco: f,
      });
      return {
        indicador,
        cartoes: planos.cartoes,
        itens: planos.itens,
        total: planos.total,
        limitada: planos.limitada,
        indicadores: lista.map((l) => ({ id: l.id, nome: l.nome, setor: l.setor })),
        setorEmFocoId: f,
      };
    },
  );

  app.post(
    '/planos-de-acao',
    {
      config: { perm: 'documentos:actions.create' },
      schema: {
        body: D.NovaAcaoEntrada,
        response: { 200: D.MensagemResposta.extend({ indicadorId: D.IdRegistro }), ...erros },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const b = req.body;
      const indicadorId = inteiroValidado(trimPhp(b.indicadorId ?? ''));
      const titulo = limparPhp(b.titulo);
      if (titulo === '') return invalido(reply, [M.tituloAcaoObrigatorio]);
      if (!indicadorId) return invalido(reply, [M.selecioneIndicador]);
      const ind = await acharIndicador(req, indicadorId);
      if (!ind) return invalido(reply, [M.indicadorForaDosSetores]);
      const tipo = trimPhp(b.tipo ?? 'corrective');
      const prazoTexto = trimPhp(b.prazo ?? '');
      const prazo = prazoTexto === '' || prazoTexto === '0' ? null : dataDeReferencia(prazoTexto);
      const responsavel = limparPhp(b.responsavel);
      // XI28: tipo e prazo conferidos antes; XI19: texto acima da coluna.
      const longos: string[] = [];
      if (Array.from(titulo).length > D.LIMITES_INDICADOR.tituloAcao)
        longos.push(M.campoLongo('Título da ação', D.LIMITES_INDICADOR.tituloAcao));
      if (Array.from(responsavel).length > D.LIMITES_INDICADOR.responsavelAcao)
        longos.push(M.campoLongo('Responsável', D.LIMITES_INDICADOR.responsavelAcao));
      // seg1-03: descrição e causa raiz cabem na coluna TEXT (o PHP só falha no banco).
      const descricao = limparPhp(b.descricao);
      const causaRaiz = limparPhp(b.causaRaiz);
      if (D.bytesUtf8(descricao) > D.LIMITES_INDICADOR.textoBytes)
        longos.push(M.campoLongoBytes('Descrição', D.LIMITES_INDICADOR.textoBytes));
      if (D.bytesUtf8(causaRaiz) > D.LIMITES_INDICADOR.textoBytes)
        longos.push(M.campoLongoBytes('Causa raiz', D.LIMITES_INDICADOR.textoBytes));
      if (longos.length > 0) return invalido(reply, longos);
      if (
        !D.TipoAcao.safeParse(tipo).success ||
        (prazoTexto !== '' && prazoTexto !== '0' && prazo === null)
      ) {
        return invalido(reply, [M.erroRegistrarAcao]);
      }
      try {
        await db.transaction(async (tx) => {
          const atual = await acharIndicador(req, indicadorId, { tx: tx as unknown as Db, travar: true });
          if (!atual) throw new Error('indicador sumiu');
          await criarAcao(
            tx,
            indicadorId,
            { titulo, descricao, responsavel, prazo, tipo, causaRaiz },
            ctx.usuario.id,
          );
        });
      } catch (e) {
        falhou(req, 'registrar ação', e);
        return reply.code(500).send({ erro: 'interno', mensagem: M.erroRegistrarAcao });
      }
      await auditar(req, 'action_created', `indicator=${indicadorId}`);
      return { mensagem: M.acaoRegistrada, tipo: 'sucesso' as const, indicadorId };
    },
  );

  app.post(
    '/planos-de-acao/:id/situacao',
    {
      config: { perm: 'documentos:actions.edit' },
      schema: {
        params: ParamId,
        body: D.TrocaSituacaoAcaoEntrada,
        response: { 200: D.MensagemResposta.extend({ indicadorId: D.IdRegistro }), ...erros },
      },
    },
    async (req, reply) => {
      const f = await foco(req);
      const situacao = trimPhp(req.body.situacao);
      const verificacao = limparPhp(req.body.verificacao);
      if (D.bytesUtf8(verificacao) > D.LIMITES_INDICADOR.textoBytes)
        return invalido(reply, [M.campoLongoBytes('Verificação', D.LIMITES_INDICADOR.textoBytes)]);
      let r: { indicadorId: number } | 'sumiu' | 'invalida';
      try {
        r = await db.transaction(async (tx) => {
          const acao = await acharAcao(tx, req, req.params.id, f);
          if (!acao) return 'sumiu' as const;
          if (!D.SituacaoAcao.safeParse(situacao).success) return 'invalida' as const;
          await mudarSituacao(tx, acao.id, situacao, verificacao);
          return { indicadorId: acao.indicadorId };
        });
      } catch (e) {
        falhou(req, 'situação da ação', e);
        return reply.code(500).send({ erro: 'interno', mensagem: M.erroSituacao });
      }
      if (r === 'sumiu') return naoEncontrado(reply, M.acaoNaoEncontrada);
      if (r === 'invalida') return invalido(reply, [M.situacaoInvalida]);
      await auditar(req, 'action_status_changed', `action=${req.params.id}, status=${situacao}`);
      return { mensagem: M.situacaoAtualizada, tipo: 'sucesso' as const, indicadorId: r.indicadorId };
    },
  );

  app.post(
    '/planos-de-acao/:id/vinculo',
    {
      config: { perm: 'documentos:actions.edit' },
      schema: {
        params: ParamId,
        body: D.TrocaVinculoAcaoEntrada,
        response: { 200: D.MensagemResposta, ...erros },
      },
    },
    async (req, reply) => {
      const f = await foco(req);
      const novo = inteiroValidado(trimPhp(req.body.indicadorId));
      let r: { nome: string } | 'acao' | 'destino';
      try {
        r = await db.transaction(async (tx) => {
          const acao = await acharAcao(tx, req, req.params.id, f);
          if (!acao) return 'acao' as const;
          const destino = novo
            ? await acharIndicador(req, novo, { tx: tx as unknown as Db, travar: true })
            : null;
          if (!destino) return 'destino' as const;
          await mudarVinculo(tx, acao.id, destino.id);
          return { nome: destino.nome };
        });
      } catch (e) {
        falhou(req, 'vínculo da ação', e);
        return reply.code(500).send({ erro: 'interno', mensagem: M.erroVinculo });
      }
      if (r === 'acao') return naoEncontrado(reply, M.acaoNaoEncontrada);
      if (r === 'destino') return invalido(reply, [M.destinoInvalido]);
      await auditar(req, 'action_relinked', `action=${req.params.id}, indicator=${novo}`);
      // U5: o nome vai como texto, nunca HTML.
      return { mensagem: M.vinculado(r.nome), tipo: 'sucesso' as const };
    },
  );

  // ---------------------------------------------------------------------
  // Dashboard e Conformidade (DI86–DI95)
  // ---------------------------------------------------------------------

  app.get(
    '/painel',
    {
      config: { perm: 'documentos:dashboard.view' },
      schema: { response: { 200: D.PainelResposta } },
    },
    async (req) => montarPainel(req, await foco(req)),
  );
};

/** Os valores das variáveis de um lançamento (indicator_data_variables), pelo código. */
async function lancamentosRecentesPorId(
  db: Db,
  indicadorId: number,
  dataId: number,
): Promise<Record<string, string>[]> {
  const linhas = await db
    .select({ codigo: docIndicatorVariables.code, valor: docIndicatorDataValues.value })
    .from(docIndicatorDataValues)
    .innerJoin(docIndicatorVariables, eq(docIndicatorVariables.id, docIndicatorDataValues.variableId))
    .where(
      and(eq(docIndicatorDataValues.dataId, dataId), eq(docIndicatorVariables.indicatorId, indicadorId)),
    );
  const r: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const l of linhas) r[l.codigo] = l.valor;
  return [r];
}
