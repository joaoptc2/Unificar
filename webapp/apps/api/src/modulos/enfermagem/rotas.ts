/**
 * Rotas autenticadas da Busca Fonada da CCIH — {BASE_PATH}/api/enfermagem/...
 * — porte de modules/enfermagem/pages/*.php (docs/porte-enfermagem.md, §3.1).
 * Cada rota declara config.perm (nega por padrão); a resposta leva
 * `Cache-Control: no-store` pelo escopo da API (XE6).
 *
 * Dado de saúde: nada de paciente vai na URL (a lista é um POST com o filtro
 * no corpo, XE3), as mensagens de validação vão só na resposta (XE16) e a
 * auditoria leva só ids, contagens e nomes de campos (XE1).
 *
 * Divergências aplicadas aqui: XE2 (janela de vigilância), XE4 (segunda
 * confirmação da exclusão), XE7 (colunas mínimas, teto da lista), XE8
 * (importação tudo ou nada, com teto e trava), XE12 ("0" grava "0"), XE13
 * (filtros "fila" e "retorno vencido"), XE14 (ano do filtro de mês), XE17
 * (tentativa de 60/90 sem prótese), XE18 (permissão antes da existência),
 * XE20 (vagas dos cálculos: painel, lista calculada e relatório).
 */
import multipart, { type MultipartFile } from '@fastify/multipart';
import { and, count, eq, gte, lt, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { enfCirurgias, enfMedicos, enfProcedimentos, enfTentativas, type Db } from '@unificar/db';
import { Enfermagem, ErroApi, Nucleo, inteiroPhp, trimPhp, type PermKey } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { hojeSaoPaulo } from '../../nucleo/datas';
import { emailValidoPhp } from '../../nucleo/email/enderecos';
import { ACOES_ENFERMAGEM as A, auditar } from './auditoria';
import {
  cirurgiaExiste,
  contarDoFiltro,
  daCirurgia,
  fichaDaCirurgia,
  lerConfigRegras,
  listarDoFiltro,
  medicos as todosOsMedicos,
  nomesDeMedicos,
  percorrerJanelaDoPainel,
  procedimentos,
  tentativasDaFicha,
  tentativasEmBloco,
  tentativasParaRegras,
  totaisDasListas,
  travarCirurgia,
  type FiltroBanco,
  type LinhaFicha,
  type LinhaPainel,
} from './consultas';
import { gravarLinhas, lerPlanilha, sugerirMedicos, textoDoArquivo } from './importacao';
import {
  antesDe,
  cortar,
  dataDeCalendario,
  dataValida,
  derivar,
  intPhp,
  type Derivado,
  periodoDoMes,
  prazoDias,
  resultadoDeSucesso,
  rotuloDoResultado,
  rotuloEncerrado,
  soDigitosDoCelular,
  somarDias,
  statusDe,
  sugestoesDeMedicos,
  vazioPhp,
} from './regras';
import { indicadores } from './relatorio';
import { calculos, comVaga, umaLeituraPorVez, type RecusaDaVaga } from './vagas';

const E = Enfermagem;
const M = E.MENSAGENS_ENFERMAGEM;

const VER: PermKey = 'enfermagem:ccih.view';
const MEXER: PermKey = 'enfermagem:ccih.manage';
const CLASSIFICAR: PermKey = 'enfermagem:ccih.classify';
const IMPORTAR: PermKey = 'enfermagem:ccih.import';
const LISTAS: PermKey = 'enfermagem:ccih.config';
/** PE2: trocar a constante do catálogo liga a auditoria da abertura da ficha (só o id). */
const AUDITAR_FICHA: boolean = E.AUDITAR_LEITURA_DA_FICHA;

/**
 * A trava das importações (uma por vez, XE8): GET_LOCK numa conexão própria.
 * Esta é a base do nome; o nome completo leva o banco
 * (Nucleo.SQL_NOME_DA_TRAVA), para a importação de um banco não barrar a de
 * outro no mesmo MariaDB.
 */
export const TRAVA_IMPORTACAO = 'unificar:enfermagem:importacao';

/**
 * Teto do pedido da importação antes de ler o corpo: o arquivo de 5 MiB e a
 * folga do multipart. O Nginx usa 6 MiB na rota (o bloco
 * "= /app/api/enfermagem/importacao" do unificar-app.conf, etapa 11; o resto
 * de /app/api/enfermagem/ em 1 MB) e responde o mesmo 413 em JSON; o Node
 * confere de novo pelo Content-Length (conferirTamanho), antes de ler o corpo
 * (docs/porte-enfermagem.md §12, carga1-08; webapp/docs/virada.md V17).
 */
export const TETO_PEDIDO_IMPORTACAO = 6 * 1024 * 1024;

const erros = {
  403: ErroApi,
  404: ErroApi,
  409: ErroApi,
  413: ErroApi,
  422: E.ErroValidacaoEnfermagem,
  500: ErroApi,
  503: ErroApi,
} as const;

/**
 * :id como texto: o que não é um inteiro positivo dá 404 "Cirurgia não
 * encontrada." (EF37), como o (int) do PHP que dava 0.
 */
const ParamId = z.object({ id: z.string().max(40) });
const ParamRetornoTexto = ParamId.extend({ dias: z.enum(['60', '90']) });

function idDe(texto: string): number | null {
  if (!/^\d{1,16}$/.test(texto)) return null;
  const n = Number(texto);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * XE20: sem vaga para o cálculo (fila cheia ou espera demais, no processo ou
 * na fila da pessoa, carga1-03) ou a pessoa desistiu enquanto esperava (a
 * conexão já fechou: a resposta não chega a ninguém). O log leva só as
 * contagens das vagas.
 */
function ocupado(req: FastifyRequest, reply: FastifyReply, recusa: RecusaDaVaga) {
  if (recusa === 'desistiu') {
    req.log.info({ ...calculos.vagas.estado() }, 'cálculo da enfermagem abandonado na fila');
  } else {
    req.log.warn(
      { ...calculos.vagas.estado(), pessoas: calculos.porPessoa.pessoas() },
      `cálculo da enfermagem recusado: ${recusa}`,
    );
  }
  return reply.code(503).header('retry-after', '5').send({ erro: 'ocupado', mensagem: M.calculosOcupados });
}

/** Quem pede o cálculo e a resposta que diz se a conexão fechou (XE20, carga1-03). */
const pedidoDe = (req: FastifyRequest, reply: FastifyReply) => ({
  pessoa: autenticado(req).usuario.id,
  resposta: reply.raw,
});

/**
 * As ações da ficha pedem ccih.view ALÉM da chave da ação (seg1-02): o PHP
 * faz core_require('ccih.view') antes de qualquer operação
 * (paciente.php:11) e só depois exige ccih.manage ou ccih.classify. O
 * contexto confere a chave da ação (config.perm, "qualquer uma" da lista);
 * esta conferência vem antes de procurar a cirurgia, com o 403 de EF5 —
 * quem só tem a chave da ação recebe 403 também para id inexistente, como no
 * PHP.
 */
async function semVer(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  const ctx = autenticado(req);
  if (await ctx.permissoes.pode(ctx.usuario.id, 'enfermagem', 'ccih.view')) return false;
  reply.code(403).send({ erro: 'permissao', mensagem: M.semPermissao });
  return true;
}

const naoEncontrada = (reply: FastifyReply) =>
  reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.cirurgiaNaoEncontrada });

function recusar(reply: FastifyReply, mensagens: readonly string[], separador = ' ') {
  return reply
    .code(422)
    .send({ erro: 'validacao', mensagem: mensagens.join(separador), erros: [...mensagens] });
}

/** A recusa de uma gravação, para sair de dentro da transação (nada gravado). */
class Recusa extends Error {
  constructor(
    readonly mensagens: string[],
    readonly status: 404 | 422 = 422,
  ) {
    super('recusa');
  }
}

const recusa = (mensagem: string) => new Recusa([mensagem]);

/** A gravação da ficha foi recusada e a resposta (404 ou 422) já saiu: a rota só devolve o `reply`. */
const RESPONDIDA = Symbol('respondida');

function responderRecusa(reply: FastifyReply, e: unknown) {
  if (e instanceof Recusa) {
    return e.status === 404 ? naoEncontrada(reply) : recusar(reply, e.mensagens);
  }
  throw e;
}

// ---------------------------------------------------------------------------
// Leitura dos campos do formulário (EF47, EF48)
// ---------------------------------------------------------------------------

/** Sim/Não: só '1' e '0'; qualquer outro valor → NULL (paciente.php:27-30). */
const simNao = (v: string): 0 | 1 | null => (v === '1' ? 1 : v === '0' ? 0 : null);

/** Lista: só os valores conhecidos; outro → NULL (paciente.php:31-34). */
function escolha<T extends string>(v: string, validos: readonly T[]): T | null {
  return (validos as readonly string[]).includes(v) ? (v as T) : null;
}

/** Texto opcional aparado e cortado; vazio → NULL; "0" grava "0" (XE12, PDE5). */
const textoOuNulo = (v: string, n: number): string | null => {
  const t = cortar(trimPhp(v), n);
  return t === '' ? null : t;
};

/**
 * As datas do formulário da ficha ($dataPost, paciente.php:45-68): vazia →
 * o padrão (hoje; NULL no diagnóstico), recusada numa cirurgia futura;
 * preenchida → EF13 e entre a data da cirurgia (se válida) e hoje.
 */
function dataDoFormulario(
  bruto: string,
  rotulo: Enfermagem.RotuloData,
  padrao: string | null,
  cirurgiaEm: string,
  hoje: string,
): string | null {
  const b = trimPhp(bruto);
  const cirurgiaValida = dataValida(cirurgiaEm, hoje) !== null;
  if (b === '') {
    if (padrao !== null && cirurgiaValida && padrao < cirurgiaEm) {
      throw recusa(M.cirurgiaFutura(E.dataBr(cirurgiaEm)));
    }
    return padrao;
  }
  const v = dataValida(b, hoje);
  if (v === null) throw recusa(M.dataInvalida(rotulo, b, E.anoMaximo(hoje)));
  if (v > hoje || (cirurgiaValida && v < cirurgiaEm)) {
    throw recusa(M.dataForaDoPeriodo(rotulo, b, E.dataBr(cirurgiaEm)));
  }
  return v;
}

function ehResultado(v: string): v is Enfermagem.ChaveResultado {
  return (E.CHAVES_RESULTADO as readonly string[]).includes(v);
}

// ---------------------------------------------------------------------------
// Montagem das respostas
// ---------------------------------------------------------------------------

function cirurgiaNaFicha(c: LinhaFicha): Enfermagem.CirurgiaNaFicha {
  return {
    id: c.id,
    dataCirurgia: c.dataCirurgia,
    paciente: c.paciente,
    medico: c.medico,
    procedimento: c.procedimento,
    celular: c.celular,
    email: c.email,
    protese: c.protese,
    prazoDias: c.prazoDias,
    contatoData: c.contatoData,
    contatoResultado: c.contatoResultado,
    febre: c.febre,
    vermelhidao: c.vermelhidao,
    dor: c.dor,
    secrecao: c.secrecao,
    feridaAbriu: c.feridaAbriu,
    antibiotico: c.antibiotico,
    retornoMedico: c.retornoMedico,
    observacoes: c.observacoes,
    contato60: { data: c.contato60Data, resultado: c.contato60Resultado, sinais: c.contato60Sinais },
    contato90: { data: c.contato90Data, resultado: c.contato90Resultado, sinais: c.contato90Sinais },
    classificacao: c.classificacao,
    dataDiagnostico: c.dataDiagnostico,
    notificado: c.notificado,
    responsavelCcih: c.responsavelCcih,
  };
}

/**
 * A data gravada como padrão de um campo de data do formulário: só uma data
 * de calendário; a zerada (0000-00-00) ou ilegível vira hoje (revisão 2,
 * fid2-01). No PHP o value="0000-00-00" é descartado pelo navegador, o campo
 * vai vazio e o $dataPost grava hoje (paciente.php:46-68); aqui a tela abre
 * com hoje, que é o que o mesmo clique em Salvar grava.
 */
function dataPadrao(gravada: string | null, hoje: string): string {
  return gravada && dataDeCalendario(gravada) ? gravada : hoje;
}

/** Valores iniciais de um cartão de retorno (paciente.php:475-489). */
function padraoDoRetorno(
  estado: Enfermagem.ChaveEstadoRetorno,
  r: Enfermagem.RetornoGravado,
  hoje: string,
): z.infer<typeof E.PadraoRetorno> {
  const realizado = estado === 'realizado';
  return {
    data: realizado && !vazioPhp(r.data) ? dataPadrao(r.data, hoje) : hoje,
    resultado: realizado ? (r.resultado ?? 'atendeu') : 'atendeu',
    sinais: realizado && r.sinais !== null ? r.sinais : null,
  };
}

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------

export const rotasDaEnfermagem: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;

  // Importação: um arquivo de até 5 MiB (+1 byte para saber que passou), sem campos de texto.
  await app.register(multipart, {
    throwFileSizeLimit: false,
    limits: { fileSize: E.TETO_BYTES_IMPORTACAO + 1, files: 1, fields: 5, fieldSize: 1024, parts: 6 },
  });

  // -------------------------------------------------------------------------
  // Painel (EF25-EF30, XE2, XE13)
  // -------------------------------------------------------------------------

  app.get(
    '/painel',
    { config: { perm: VER }, schema: { response: { 200: E.PainelResposta, ...erros } } },
    async (req, reply) => {
      const r = await comVaga(pedidoDe(req, reply), painel);
      return 'valor' in r ? r.valor : ocupado(req, reply, r.recusa);
    },
  );

  /**
   * O cálculo do painel (EF25-EF30), dentro de uma vaga (XE20). A janela é
   * percorrida em lotes de 1 000 por id (carga1-07): ficam na memória só os
   * contadores e os primeiros itens de cada lista, como o relatório.
   */
  async function painel() {
    const hoje = hojeSaoPaulo();
    const desde = somarDias(hoje, -E.JANELA_VIGILANCIA_DIAS)!;
    const cfg = await lerConfigRegras(db);
    type Item = { l: LinhaPainel; d: Derivado; grupo: 0 | 1 };
    const porStatus = new Map<string, number>();
    let fila: Item[] = [];
    const vermelhos: Item[] = [];
    const retornos: Item[] = [];
    const totais = { ligar: 0, fila: 0, vermelhos: 0, retornos: 0 };
    // array_merge(ligar, em andamento) + usort estável por "Ligar a partir de"
    // (painel.php:75-76): no empate, os "ligar" antes dos "em andamento", cada
    // grupo na ordem do banco (id).
    const ordemDaFila = (a: Item, b: Item) => {
      const x = a.d.ligarAPartir ?? '';
      const y = b.d.ligarAPartir ?? '';
      if (x !== y) return x < y ? -1 : 1;
      return a.grupo !== b.grupo ? a.grupo - b.grupo : a.l.id - b.l.id;
    };
    const aparar = () => {
      fila.sort(ordemDaFila);
      fila = fila.slice(0, E.ITENS_FILA_PAINEL);
    };
    await percorrerJanelaDoPainel(db, desde, cfg.encerram, (l, tentativas) => {
      const d = derivar(l, tentativas, hoje, cfg.encerram);
      porStatus.set(d.status, (porStatus.get(d.status) ?? 0) + 1);
      if (d.status === 'ligar' || d.status === 'em_andamento') {
        totais.fila++;
        if (d.status === 'ligar') totais.ligar++;
        fila.push({ l, d, grupo: d.status === 'ligar' ? 0 : 1 });
        if (fila.length >= 4 * E.ITENS_FILA_PAINEL) aparar();
      }
      if (d.alerta === 'vermelho') {
        totais.vermelhos++;
        if (vermelhos.length < E.ITENS_ALERTAS_PAINEL) vermelhos.push({ l, d, grupo: 0 });
      }
      if (d.protese && (d.r60 === 'vencido' || d.r90 === 'vencido')) {
        totais.retornos++;
        if (retornos.length < E.ITENS_ALERTAS_PAINEL) retornos.push({ l, d, grupo: 0 });
      }
    });
    aparar();
    return {
      janela: { dias: E.JANELA_VIGILANCIA_DIAS, desde },
      cartoes: {
        ligar: totais.ligar,
        emAndamento: porStatus.get('em_andamento') ?? 0,
        aguardando: porStatus.get('aguardando') ?? 0,
        avisarCcih: totais.vermelhos,
        retornosVencidos: totais.retornos,
        naoLocalizados: porStatus.get('nao_localizado') ?? 0,
      },
      fila: {
        total: totais.fila,
        itens: fila.map(({ l, d }) => ({
          id: l.id,
          paciente: l.paciente,
          dataCirurgia: l.dataCirurgia,
          procedimento: l.procedimento,
          celular: l.celular,
          status: d.status,
        })),
      },
      vermelhos: {
        total: totais.vermelhos,
        itens: vermelhos.map(({ l }) => ({ id: l.id, paciente: l.paciente, contatoData: l.contatoData })),
      },
      retornos: {
        total: totais.retornos,
        itens: retornos.map(({ l, d }) => ({
          id: l.id,
          paciente: l.paciente,
          r60Vencido: d.r60 === 'vencido',
          r90Vencido: d.r90 === 'vencido',
        })),
      },
    };
  }

  // -------------------------------------------------------------------------
  // Lista (EF31-EF36, XE3, XE7, XE13, XE14)
  // -------------------------------------------------------------------------

  app.post(
    '/cirurgias/consulta',
    {
      config: { perm: VER },
      schema: { body: E.FiltroCirurgias, response: { 200: E.ListaCirurgiasResposta, ...erros } },
    },
    async (req, reply) => {
      const f = req.body;
      const hoje = hojeSaoPaulo();
      const mes = inteiroPhp(f.mes);
      const ano = inteiroPhp(f.ano);
      const periodo =
        mes >= 1 && mes <= 12 && ano >= E.ANO_MINIMO && ano <= 9999 ? periodoDoMes(mes, ano) : null;
      const desde = periodo || f.todasAsDatas ? null : somarDias(hoje, -E.JANELA_VIGILANCIA_DIAS);
      const filtro: FiltroBanco = {
        busca: trimPhp(f.busca),
        protese: f.protese === '1' ? 1 : f.protese === '0' ? 0 : null,
        procedimento: trimPhp(f.procedimento),
        medico: trimPhp(f.medico),
        periodo,
        desde,
      };
      const janela = desde ? { dias: E.JANELA_VIGILANCIA_DIAS, desde } : null;
      const pedida = inteiroPhp(f.pagina);
      const paginar = (total: number) => {
        const paginas = Math.max(1, Math.ceil(total / E.POR_PAGINA));
        const pagina = Math.min(Math.max(1, pedida), paginas);
        return { total, pagina, paginas, porPagina: E.POR_PAGINA };
      };
      const item = (
        l: Awaited<ReturnType<typeof listarDoFiltro>>[number],
        d: ReturnType<typeof derivar>,
      ) => ({
        id: l.id,
        paciente: l.paciente,
        dataCirurgia: l.dataCirurgia,
        medico: l.medico,
        procedimento: l.procedimento,
        protese: d.protese,
        status: d.status,
        alerta: d.alerta,
      });
      const cfg = await lerConfigRegras(db);

      const calculado = f.status !== '' || f.alerta !== '' || f.retorno !== '';
      if (!calculado) {
        // Sem filtro calculado: a página sai do banco (XE7).
        const p = paginar(await contarDoFiltro(db, filtro));
        const linhas = await listarDoFiltro(db, filtro, {
          limite: E.POR_PAGINA,
          deslocamento: (p.pagina - 1) * E.POR_PAGINA,
        });
        const mapa = await tentativasEmBloco(
          db,
          linhas.map((l) => l.id),
          cfg.encerram,
        );
        return {
          itens: linhas.map((l) => item(l, derivar(l, daCirurgia(mapa, l.id).regras, hoje, cfg.encerram))),
          paginacao: p,
          janela,
        };
      }

      // Valor desconhecido em status, alerta ou retorno: lista vazia (EF32), sem ler o banco.
      const statusOk =
        f.status === '' || f.status === 'fila' || (E.CHAVES_STATUS as readonly string[]).includes(f.status);
      const alertaOk = f.alerta === '' || ['vermelho', 'amarelo', 'verde'].includes(f.alerta);
      const retornoOk = f.retorno === '' || f.retorno === 'vencido';
      if (!statusOk || !alertaOk || !retornoOk) return { itens: [], paginacao: paginar(0), janela };

      // XE20: daqui em diante carrega todas as cirurgias do filtro; roda numa vaga.
      const listaCalculada = async () => {
        // PE7: acima do teto, a pessoa escolhe a janela ou o mês.
        if ((await contarDoFiltro(db, filtro)) > E.TETO_CIRURGIAS_POR_CONSULTA) return 'grande' as const;
        const linhas = await listarDoFiltro(db, filtro);
        const mapa = await tentativasEmBloco(
          db,
          linhas.map((l) => l.id),
          cfg.encerram,
        );
        const filtradas: ReturnType<typeof item>[] = [];
        for (const l of linhas) {
          const d = derivar(l, daCirurgia(mapa, l.id).regras, hoje, cfg.encerram);
          if (
            f.status === 'fila'
              ? d.status !== 'ligar' && d.status !== 'em_andamento'
              : f.status !== '' && d.status !== f.status
          ) {
            continue;
          }
          if (f.alerta !== '' && d.alerta !== f.alerta) continue;
          if (f.retorno === 'vencido' && !(d.protese && (d.r60 === 'vencido' || d.r90 === 'vencido')))
            continue;
          filtradas.push(item(l, d));
        }
        const p = paginar(filtradas.length);
        return {
          itens: filtradas.slice((p.pagina - 1) * E.POR_PAGINA, p.pagina * E.POR_PAGINA),
          paginacao: p,
          janela,
        };
      };
      const r = await comVaga(pedidoDe(req, reply), listaCalculada);
      if (!('valor' in r)) return ocupado(req, reply, r.recusa);
      return r.valor === 'grande' ? recusar(reply, [M.consultaGrande]) : r.valor;
    },
  );

  // -------------------------------------------------------------------------
  // Opções dos filtros e do cadastro (EF21, EF22)
  // -------------------------------------------------------------------------

  /**
   * seg2-01: no máximo TETO_NOMES_POR_RESPOSTA de cada lista, cortados no
   * banco, e uma leitura por vez para todos os pedidos (umaLeituraPorVez): a
   * resposta não depende de quem pede. Uma consulta por vez (uma conexão).
   */
  const lerOpcoes = umaLeituraPorVez(async (): Promise<Enfermagem.OpcoesResposta> => {
    const teto = E.TETO_NOMES_POR_RESPOSTA;
    const procs = await procedimentos(db, true, teto + 1);
    const nomes = await nomesDeMedicos(db, teto);
    const sugestoes = sugestoesDeMedicos(nomes.ativos, nomes.usados);
    return {
      procedimentos: procs
        .slice(0, teto)
        .map((p) => ({ nome: p.nome, protesePadrao: p.protesePadrao === 1 })),
      medicos: sugestoes.slice(0, teto),
      procedimentosCortados: procs.length > teto,
      medicosCortados: nomes.cortados || sugestoes.length > teto,
    };
  });

  app.get(
    '/opcoes',
    { config: { perm: [VER, MEXER] }, schema: { response: { 200: E.OpcoesResposta, ...erros } } },
    () => lerOpcoes(),
  );

  // -------------------------------------------------------------------------
  // Ficha (EF37-EF46)
  // -------------------------------------------------------------------------

  app.get(
    '/cirurgias/:id',
    {
      config: { perm: VER },
      schema: { params: ParamId, response: { 200: E.FichaResposta, ...erros } },
    },
    async (req, reply) => {
      const id = idDe(req.params.id);
      const c = id ? await fichaDaCirurgia(db, id) : null;
      if (!c) return naoEncontrada(reply);
      if (AUDITAR_FICHA) await auditar(req, A.cirurgiaVer, 'enf_cirurgias', c.id);
      const hoje = hojeSaoPaulo();
      // carga1-02/carga2-03: status e alerta com o agregado das tentativas
      // (uma linha por cirurgia); o histórico só com as TENTATIVAS_NA_FICHA
      // mais recentes, e o total. Uma consulta por vez: a ficha prende uma
      // conexão do pool, não três.
      const cfg = await lerConfigRegras(db);
      const paraRegras = await tentativasParaRegras(db, c.id, cfg.encerram);
      const tentativas = await tentativasDaFicha(db, c.id, E.TENTATIVAS_NA_FICHA);
      const d = derivar(c, paraRegras.regras, hoje, cfg.encerram);
      const cirurgia = cirurgiaNaFicha(c);
      return {
        cirurgia,
        derivado: d,
        tentativas,
        totalTentativas: paraRegras.total,
        formularios: {
          dataMinima: dataValida(c.dataCirurgia, hoje) ?? `${E.ANO_MINIMO}-01-01`,
          dataMaxima: hoje,
          exigeTodas: cfg.exigeTodas,
          contatoData: d.contatoAntecipado ? hoje : dataPadrao(c.contatoData, hoje),
          retornos: d.protese
            ? {
                '60': padraoDoRetorno(d.r60, cirurgia.contato60, hoje),
                '90': padraoDoRetorno(d.r90, cirurgia.contato90, hoje),
              }
            : null,
        },
      };
    },
  );

  // -------------------------------------------------------------------------
  // Cadastro e edição (EF56-EF63)
  // -------------------------------------------------------------------------

  /** Lê e valida o formulário como editar.php:29-55; as mensagens na ordem do PHP. */
  function lerCadastro(b: Enfermagem.CirurgiaEntrada, hoje: string) {
    const dataBruta = trimPhp(b.dataCirurgia);
    const data = dataValida(dataBruta, hoje) ?? '';
    const v = {
      dataCirurgia: data,
      medico: cortar(trimPhp(b.medico), E.TAMANHOS.medico),
      paciente: cortar(trimPhp(b.paciente), E.TAMANHOS.paciente),
      celular: soDigitosDoCelular(b.celular),
      email: cortar(trimPhp(b.email), E.TAMANHOS.email),
      procedimento: cortar(trimPhp(b.procedimento), E.TAMANHOS.procedimento),
      protese: b.protese ? 1 : 0,
      prazoDias: prazoDias(b.protese),
    };
    const mensagens: string[] = [];
    if (data === '') {
      mensagens.push(dataBruta === '' ? M.informeData : M.dataCirurgiaInvalida(dataBruta, E.anoMaximo(hoje)));
    }
    if (v.paciente === '') mensagens.push(M.informePaciente);
    if (v.medico === '') mensagens.push(M.informeMedico);
    if (v.procedimento === '') mensagens.push(M.escolhaProcedimento);
    if (v.email !== '' && !emailValidoPhp(v.email)) mensagens.push(M.emailInvalido);
    return { v, mensagens };
  }

  /** O médico digitado vira sugestão (EF60): INSERT IGNORE; um inativo continua inativo. */
  const medicoViraSugestao = (tx: Db, nome: string) =>
    tx.execute(sql`INSERT IGNORE INTO ${enfMedicos} (nome) VALUES (${nome})`);

  app.post(
    '/cirurgias',
    {
      config: { perm: MEXER },
      schema: { body: E.CirurgiaEntrada, response: { 201: E.CirurgiaGravadaResposta, ...erros } },
    },
    async (req, reply) => {
      const { v, mensagens } = lerCadastro(req.body, hojeSaoPaulo());
      if (mensagens.length > 0) return recusar(reply, mensagens);
      const id = await db.transaction(async (tx) => {
        const [r] = await tx.insert(enfCirurgias).values({
          ...v,
          celular: v.celular === '' ? null : v.celular,
          email: v.email === '' ? null : v.email,
          createdBy: autenticado(req).usuario.id,
        });
        await medicoViraSugestao(tx, v.medico);
        return r.insertId;
      });
      await auditar(req, A.cirurgiaCriar, 'enf_cirurgias', id);
      return reply.code(201).send({ id, mensagem: M.cirurgiaCadastrada, tipo: 'sucesso' });
    },
  );

  app.put(
    '/cirurgias/:id',
    {
      config: { perm: MEXER },
      schema: {
        params: ParamId,
        body: E.CirurgiaEntrada,
        response: { 200: E.CirurgiaGravadaResposta, ...erros },
      },
    },
    async (req, reply) => {
      const id = idDe(req.params.id);
      if (!id || !(await cirurgiaExiste(db, id))) return naoEncontrada(reply);
      const { v, mensagens } = lerCadastro(req.body, hojeSaoPaulo());
      if (mensagens.length > 0) return recusar(reply, mensagens);
      const novo = {
        ...v,
        celular: v.celular === '' ? null : v.celular,
        email: v.email === '' ? null : v.email,
      };
      const campos = await db.transaction(async (tx) => {
        const [antes] = await tx
          .select({
            dataCirurgia: enfCirurgias.dataCirurgia,
            medico: enfCirurgias.medico,
            paciente: enfCirurgias.paciente,
            celular: enfCirurgias.celular,
            email: enfCirurgias.email,
            procedimento: enfCirurgias.procedimento,
            protese: enfCirurgias.protese,
            prazoDias: enfCirurgias.prazoDias,
          })
          .from(enfCirurgias)
          .where(eq(enfCirurgias.id, id))
          .for('update');
        if (!antes) return null;
        await tx.update(enfCirurgias).set(novo).where(eq(enfCirurgias.id, id));
        await medicoViraSugestao(tx, v.medico);
        // Só os NOMES das colunas que mudaram (XE1).
        const colunas: Record<keyof typeof antes, string> = {
          dataCirurgia: 'data_cirurgia',
          medico: 'medico',
          paciente: 'paciente',
          celular: 'celular',
          email: 'email',
          procedimento: 'procedimento',
          protese: 'protese',
          prazoDias: 'prazo_dias',
        };
        return (Object.keys(colunas) as (keyof typeof antes)[])
          .filter((k) => antes[k] !== novo[k])
          .map((k) => colunas[k]);
      });
      if (!campos) return naoEncontrada(reply);
      await auditar(req, A.cirurgiaEditar, 'enf_cirurgias', id, { campos });
      return { id, mensagem: M.cirurgiaAtualizada, tipo: 'sucesso' as const };
    },
  );

  // -------------------------------------------------------------------------
  // Ações da ficha (EF47-EF55)
  // -------------------------------------------------------------------------

  /**
   * Uma gravação da ficha: a cirurgia travada até o fim da transação (duas
   * gravações na mesma ficha ficam em sequência); recusa → nada gravado.
   *
   * Na recusa (404 ou 422) a resposta já sai daqui e volta RESPONDIDA, nunca o
   * `reply`: o Reply do Fastify é "thenable", e o `await` de uma função que o
   * devolve espera a resposta terminar e dá `undefined` (achado da etapa
   * Integrar, docs/porte-enfermagem.md §15.7: cada recusa deixava um
   * TypeError no log de erro).
   */
  async function naFicha<T>(
    req: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply,
    fazer: (tx: Db, c: NonNullable<Awaited<ReturnType<typeof travarCirurgia>>>, id: number) => Promise<T>,
  ): Promise<T | typeof RESPONDIDA> {
    if (await semVer(req, reply)) return RESPONDIDA;
    const id = idDe(req.params.id);
    if (!id) {
      naoEncontrada(reply);
      return RESPONDIDA;
    }
    try {
      return await db.transaction(async (tx) => {
        const c = await travarCirurgia(tx, id);
        if (!c) throw new Recusa([], 404);
        return fazer(tx, c, id);
      });
    } catch (e) {
      responderRecusa(reply, e);
      return RESPONDIDA;
    }
  }

  app.post(
    '/cirurgias/:id/tentativas',
    {
      config: { perm: MEXER },
      schema: { params: ParamId, body: E.TentativaEntrada, response: { 200: E.MensagemResposta, ...erros } },
    },
    async (req, reply) => {
      const b = req.body;
      const hoje = hojeSaoPaulo();
      const cfg = await lerConfigRegras(db);
      const r = await naFicha(req, reply, async (tx, c, id) => {
        const fase = escolha(b.fase, ['d30', 'd60', 'd90'] as const) ?? 'd30';
        const dias = fase === 'd60' ? 60 : 90;
        // XE17 (PDE13): a tentativa de 60/90 só existe com prótese, como o retorno.
        if (fase !== 'd30' && intPhp(c.protese) !== 1) throw recusa(M.semProtese(dias));
        if (!ehResultado(b.resultado)) throw recusa(M.escolhaResultado);
        if (resultadoDeSucesso(b.resultado)) {
          throw recusa(fase === 'd30' ? M.falouNoContato30 : M.falouNoRetorno(dias));
        }
        const data = dataDoFormulario(b.data, 'tentativa', hoje, c.dataCirurgia, hoje)!;
        const [ins] = await tx.insert(enfTentativas).values({
          cirurgiaId: id,
          fase,
          data,
          resultado: b.resultado,
          sucesso: 0,
          observacao: textoOuNulo(b.observacao, E.TAMANHOS.observacaoTentativa),
          createdBy: autenticado(req).usuario.id,
        });
        return { tentativa: ins.insertId, id, fase, resultado: b.resultado };
      });
      if (r === RESPONDIDA) return reply;
      await auditar(req, A.tentativaRegistrar, 'enf_tentativas', r.tentativa, {
        cirurgia_id: r.id,
        fase: r.fase,
      });
      if (r.resultado === 'faleceu') {
        return { mensagem: M.avisoObito(cfg.encerram.includes('faleceu')), tipo: 'aviso' as const };
      }
      if (cfg.encerram.includes(r.resultado)) {
        return { mensagem: M.tentativaEncerrou(rotuloDoResultado(r.resultado)), tipo: 'sucesso' as const };
      }
      return { mensagem: M.tentativaRegistrada, tipo: 'sucesso' as const };
    },
  );

  app.put(
    '/cirurgias/:id/questionario',
    {
      config: { perm: MEXER },
      schema: {
        params: ParamId,
        body: E.QuestionarioEntrada,
        response: { 200: E.MensagemResposta, ...erros },
      },
    },
    async (req, reply) => {
      const b = req.body;
      const hoje = hojeSaoPaulo();
      const cfg = await lerConfigRegras(db);
      const r = await naFicha(req, reply, async (tx, c, id) => {
        const res = escolha(b.contatoResultado, E.RESULTADOS_DO_QUESTIONARIO) ?? 'atendeu';
        const cd = dataDoFormulario(b.contatoData, 'contato', hoje, c.dataCirurgia, hoje)!;
        const resp = {
          febre: simNao(b.febre),
          vermelhidao: simNao(b.vermelhidao),
          dor: simNao(b.dor),
          secrecao: escolha(b.secrecao, ['nao', 'clara', 'pus'] as const),
          feridaAbriu: simNao(b.feridaAbriu),
          antibiotico: simNao(b.antibiotico),
          retornoMedico: escolha(b.retornoMedico, [
            'nao',
            'rotina',
            'extra',
            'reinternacao',
            'reoperacao',
          ] as const),
        };
        if (cfg.exigeTodas && Object.values(resp).includes(null)) throw recusa(M.responda7);
        // C10: questionário antes do marco não substitui um contato já realizado.
        const marco = somarDias(c.dataCirurgia, E.MARCO_CONTATO_DIAS);
        const antecipado = antesDe(cd, marco);
        if (antecipado) {
          const tentativas = (await tentativasParaRegras(tx, id, cfg.encerram)).regras;
          if (statusDe(c, tentativas, hoje, cfg.encerram) === 'realizado') {
            let feitoEm =
              !vazioPhp(c.contatoData) && !antesDe(c.contatoData ?? '', marco) ? (c.contatoData ?? '') : '';
            for (const t of tentativas) {
              if (feitoEm === '' && t.fase === 'd30' && t.sucesso === 1 && !antesDe(t.data, marco))
                feitoEm = t.data;
            }
            const feitoEmBr = feitoEm !== '' && dataValida(feitoEm, hoje) !== null ? E.dataBr(feitoEm) : '';
            throw recusa(M.contatoJaRealizado(feitoEmBr, E.dataBr(marco)));
          }
        }
        await tx
          .update(enfCirurgias)
          .set({
            contatoData: cd,
            contatoResultado: res,
            ...resp,
            observacoes: textoOuNulo(b.observacoes, E.TAMANHOS.observacoesQuestionario),
          })
          .where(eq(enfCirurgias.id, id));
        // Uma tentativa d30 de sucesso do mesmo lado do marco, sem duplicar.
        const lado =
          marco === null
            ? undefined
            : antecipado
              ? lt(enfTentativas.data, marco)
              : gte(enfTentativas.data, marco);
        const [tem] = await tx
          .select({ id: enfTentativas.id })
          .from(enfTentativas)
          .where(
            and(
              eq(enfTentativas.cirurgiaId, id),
              eq(enfTentativas.fase, 'd30'),
              eq(enfTentativas.sucesso, 1),
              lado,
            ),
          )
          .limit(1);
        if (!tem) {
          await tx.insert(enfTentativas).values({
            cirurgiaId: id,
            fase: 'd30',
            data: cd,
            resultado: res,
            sucesso: 1,
            createdBy: autenticado(req).usuario.id,
          });
        }
        return { id, antecipado, marco };
      });
      if (r === RESPONDIDA) return reply;
      await auditar(req, A.questionarioSalvar, 'enf_cirurgias', r.id);
      return {
        mensagem: r.antecipado ? M.questionarioAntecipado(E.dataBr(r.marco)) : M.questionarioRegistrado,
        tipo: 'sucesso' as const,
      };
    },
  );

  app.put(
    '/cirurgias/:id/retornos/:dias',
    {
      config: { perm: MEXER },
      schema: {
        params: ParamRetornoTexto,
        body: E.RetornoEntrada,
        response: { 200: E.MensagemResposta, ...erros },
      },
    },
    async (req, reply) => {
      const b = req.body;
      const dias = req.params.dias === '60' ? 60 : 90;
      const hoje = hojeSaoPaulo();
      const cfg = await lerConfigRegras(db);
      const r = await naFicha(req, reply, async (tx, c, id) => {
        if (intPhp(c.protese) !== 1) throw recusa(M.semProtese(dias));
        const res = ehResultado(b.resultado) ? b.resultado : 'atendeu';
        const cd = dataDoFormulario(b.data, 'retorno', hoje, c.dataCirurgia, hoje)!;
        const falou = resultadoDeSucesso(res);
        // C7: só quando falou o retorno é gravado; em todos os casos, a tentativa.
        if (falou) {
          await tx
            .update(enfCirurgias)
            .set(
              dias === 60
                ? { contato60Data: cd, contato60Resultado: res, contato60Sinais: simNao(b.sinais) }
                : { contato90Data: cd, contato90Resultado: res, contato90Sinais: simNao(b.sinais) },
            )
            .where(eq(enfCirurgias.id, id));
        }
        const fase = dias === 60 ? ('d60' as const) : ('d90' as const);
        await tx.insert(enfTentativas).values({
          cirurgiaId: id,
          fase,
          data: cd,
          resultado: res,
          sucesso: falou ? 1 : 0,
          createdBy: autenticado(req).usuario.id,
        });
        return { id, fase, res, falou, cd, marco: somarDias(c.dataCirurgia, dias) };
      });
      if (r === RESPONDIDA) return reply;
      await auditar(req, A.retornoRegistrar, 'enf_cirurgias', r.id, { fase: r.fase });
      if (!r.falou) {
        return r.res === 'faleceu'
          ? { mensagem: M.avisoObito(cfg.encerram.includes('faleceu')), tipo: 'aviso' as const }
          : { mensagem: M.retornoPendente(dias), tipo: 'sucesso' as const };
      }
      return {
        mensagem: antesDe(r.cd, r.marco)
          ? M.retornoAntecipado(dias, E.dataBr(r.marco))
          : M.retornoRegistrado(dias),
        tipo: 'sucesso' as const,
      };
    },
  );

  app.put(
    '/cirurgias/:id/avaliacao',
    {
      config: { perm: CLASSIFICAR },
      schema: { params: ParamId, body: E.AvaliacaoEntrada, response: { 200: E.MensagemResposta, ...erros } },
    },
    async (req, reply) => {
      const b = req.body;
      const hoje = hojeSaoPaulo();
      const r = await naFicha(req, reply, async (tx, c, id) => {
        await tx
          .update(enfCirurgias)
          .set({
            classificacao: escolha(
              b.classificacao,
              E.OPCOES_CLASSIFICACAO.map(([k]) => k),
            ),
            dataDiagnostico: dataDoFormulario(b.dataDiagnostico, 'diagnostico', null, c.dataCirurgia, hoje),
            notificado: escolha(b.notificado, ['sim', 'nao', 'na'] as const),
            responsavelCcih: textoOuNulo(b.responsavelCcih, E.TAMANHOS.responsavelCcih),
          })
          .where(eq(enfCirurgias.id, id));
        return { id };
      });
      if (r === RESPONDIDA) return reply;
      await auditar(req, A.avaliacaoSalvar, 'enf_cirurgias', r.id);
      return { mensagem: M.avaliacaoSalva, tipo: 'sucesso' as const };
    },
  );

  app.delete(
    '/cirurgias/:id',
    {
      config: { perm: MEXER },
      // Sem schema de corpo: o DELETE pode vir sem corpo (sem confirmação → 422, não 400).
      schema: { params: ParamId, response: { 200: E.MensagemResposta, ...erros } },
    },
    async (req, reply) => {
      const corpo = E.ExclusaoEntrada.safeParse(req.body ?? {});
      const confirmada = corpo.success && trimPhp(corpo.data.confirmacao) === E.CONFIRMACAO_EXCLUSAO;
      const r = await naFicha(req, reply, async (tx, _c, id) => {
        // PE3 (XE4): sem a segunda confirmação, nada é apagado.
        if (!confirmada) throw recusa(M.confirmacaoExclusaoAusente);
        const [n] = await tx
          .select({ n: count() })
          .from(enfTentativas)
          .where(eq(enfTentativas.cirurgiaId, id));
        // As tentativas saem pelo ON DELETE CASCADE.
        await tx.delete(enfCirurgias).where(eq(enfCirurgias.id, id));
        return { id, tentativas: Number(n?.n ?? 0) };
      });
      if (r === RESPONDIDA) return reply;
      await auditar(req, A.cirurgiaExcluir, 'enf_cirurgias', r.id, { tentativas: r.tentativas });
      return { mensagem: M.cirurgiaExcluida, tipo: 'sucesso' as const };
    },
  );

  // -------------------------------------------------------------------------
  // Relatório (EF75-EF77, XE11)
  // -------------------------------------------------------------------------

  app.get(
    '/relatorio',
    {
      config: { perm: VER },
      schema: { querystring: E.ConsultaRelatorio, response: { 200: E.RelatorioResposta, ...erros } },
    },
    async (req, reply) => {
      const hoje = hojeSaoPaulo();
      const mesAtual = Number(hoje.slice(5, 7));
      const anoAtual = Number(hoje.slice(0, 4));
      // (int) dos parâmetros; fora da faixa → o atual (relatorio.php:10-13).
      let mes = req.query.mes === undefined ? mesAtual : inteiroPhp(req.query.mes);
      let ano = req.query.ano === undefined ? anoAtual : inteiroPhp(req.query.ano);
      if (mes < 1 || mes > 12) mes = mesAtual;
      if (ano < E.ANO_MINIMO || ano > anoAtual + 1) ano = anoAtual;
      const cfg = await lerConfigRegras(db);
      // XE20: o acumulado percorre todas as cirurgias; numa vaga.
      const calculado = await comVaga(pedidoDe(req, reply), () =>
        indicadores(db, mes, ano, hoje, cfg.encerram),
      );
      if (!('valor' in calculado)) return ocupado(req, reply, calculado.recusa);
      const r = calculado.valor;
      return {
        mes: r.mes,
        ano: r.ano,
        periodo: r.periodo,
        doMes: r.doMes,
        acumulado: r.acumulado,
        rotuloEncerrado: rotuloEncerrado(cfg.encerram),
        ignorados: cfg.leitura.ignorados,
      };
    },
  );

  // -------------------------------------------------------------------------
  // Importação (EF64-EF73, XE8, XE9, XE15)
  // -------------------------------------------------------------------------

  app.get('/importacao/modelo', { config: { perm: IMPORTAR } }, async (_req, reply) => {
    return reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="${E.MODELO_CSV.nomeArquivo}"`)
      .send(Buffer.from(`\uFEFF${E.MODELO_CSV.linhas.map(linhaCsv).join('')}`, 'utf8'));
  });

  /** Pedido acima do teto: 413 antes de ler o corpo, pelo Content-Length (o Nginx faz o mesmo com 6 MiB na rota, carga1-08). */
  async function conferirTamanho(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
    const tamanho = Number(req.headers['content-length'] ?? 0);
    if (tamanho > TETO_PEDIDO_IMPORTACAO) {
      reply.header('connection', 'close');
      return reply.code(413).send({ erro: 'grande', mensagem: M.arquivoGrande });
    }
  }

  app.post(
    '/importacao',
    {
      config: { perm: IMPORTAR },
      onRequest: conferirTamanho,
      schema: { response: { 200: E.ResultadoImportacao, ...erros } },
    },
    async (req, reply) => {
      if (!req.isMultipart()) return recusar(reply, [M.selecioneCsv]);
      // Uma importação por vez (XE8), decidido ANTES de ler o corpo (revisão 2,
      // carga2-01): primeiro a vaga do processo, depois a trava do banco
      // (GET_LOCK numa conexão própria do pool). Quem chega com outra em
      // andamento recebe o 409 com `connection: close` sem que o multipart seja
      // lido — antes, o corpo inteiro ia para a memória e só depois vinha a
      // trava: 200 envios recusados levaram o RSS do processo a 2 GB.
      if (importacaoNoProcesso) return importacaoOcupada(reply);
      importacaoNoProcesso = true;
      try {
        const conexao = await app.deps.banco.pool.getConnection();
        try {
          const [linhas] = await conexao.query(`SELECT GET_LOCK(${Nucleo.SQL_NOME_DA_TRAVA}, 0) AS ok`, [
            TRAVA_IMPORTACAO,
          ]);
          if (Number((linhas as { ok: number | null }[])[0]?.ok) !== 1) return importacaoOcupada(reply);
          try {
            const r = await importar(req, reply);
            return r === RESPONDIDA ? reply : r;
          } finally {
            await conexao.query(`SELECT RELEASE_LOCK(${Nucleo.SQL_NOME_DA_TRAVA})`, [TRAVA_IMPORTACAO]);
          }
        } finally {
          conexao.release();
        }
      } finally {
        importacaoNoProcesso = false;
      }
    },
  );

  /** Há uma importação recebendo ou gravando neste processo (carga2-01). */
  let importacaoNoProcesso = false;

  /** 409 sem ler o corpo: a conexão fecha depois da resposta (o resto do envio é descartado). */
  function importacaoOcupada(reply: FastifyReply) {
    reply.header('connection', 'close');
    return reply.code(409).send({ erro: 'ocupado', mensagem: M.importacaoEmAndamento });
  }

  /**
   * O arquivo do multipart num buffer do tamanho do teto, alocado uma vez
   * (carga2-01: nada de pedaços + concat, que dobrava o pico); acima do teto,
   * `grande` e o resto é descartado.
   */
  async function lerArquivo(req: FastifyRequest): Promise<{ arquivo: Buffer | null; grande: boolean }> {
    let arquivo: Buffer | null = null;
    let grande = false;
    for await (const parte of req.parts()) {
      if (parte.type !== 'file') continue;
      const p: MultipartFile = parte;
      if (p.fieldname !== E.CAMPO_ARQUIVO_IMPORTACAO || arquivo !== null || p.filename === '') {
        p.file.resume();
        continue;
      }
      const destino = Buffer.allocUnsafe(E.TETO_BYTES_IMPORTACAO);
      let bytes = 0;
      for await (const pedaco of p.file) {
        const b = pedaco as Buffer;
        if (grande || bytes + b.length > E.TETO_BYTES_IMPORTACAO) {
          grande = true;
          continue;
        }
        b.copy(destino, bytes);
        bytes += b.length;
      }
      if (p.file.truncated) grande = true;
      arquivo = destino.subarray(0, bytes);
    }
    return { arquivo, grande };
  }

  /**
   * A importação com a vaga e a trava já tomadas: lê o arquivo, a planilha e
   * grava (EF64-EF73). Uma recusa sai daqui e volta RESPONDIDA (o Reply é
   * "thenable"; ver naFicha).
   */
  async function importar(req: FastifyRequest, reply: FastifyReply) {
    const { arquivo, grande } = await lerArquivo(req);
    if (grande) {
      reply.header('connection', 'close');
      reply.code(413).send({ erro: 'grande', mensagem: M.arquivoGrande });
      return RESPONDIDA;
    }
    if (arquivo === null) {
      recusar(reply, [M.selecioneCsv]);
      return RESPONDIDA;
    }
    const hoje = hojeSaoPaulo();
    // Leitura linear, que para no primeiro registro acima do teto (seg1-01, PE6)
    // e cede o laço de eventos a cada fatia de trabalho (carga2-02).
    const planilha = await lerPlanilha(textoDoArquivo(arquivo), hoje, E.TETO_LINHAS_IMPORTACAO);
    // PE6: acima do teto, recusa antes de gravar.
    if (planilha.registros > E.TETO_LINHAS_IMPORTACAO) {
      recusar(reply, [M.linhasDemais]);
      return RESPONDIDA;
    }
    let gravadas: Awaited<ReturnType<typeof gravarLinhas>>;
    try {
      const lista = await procedimentos(db, false);
      gravadas = await db.transaction((tx) =>
        gravarLinhas(tx, planilha.validas, lista, autenticado(req).usuario.id),
      );
    } catch (e) {
      // Tudo desfeito: nada gravado. O log leva só o tipo do erro (logSeguro), nunca a planilha.
      req.log.error({ err: e }, 'importação da enfermagem desfeita');
      reply.code(500).send({ erro: 'importacao_desfeita', mensagem: M.importacaoDesfeita });
      return RESPONDIDA;
    }
    // carga2-04: os médicos viram sugestão depois do COMMIT (sem prender o
    // cadastro com o mesmo nome). Se falhar, as cirurgias já estão gravadas
    // e o nome continua sugerido pelas cirurgias (EF22): só o log, sem nome.
    try {
      await sugerirMedicos(db, gravadas.medicos);
    } catch (e) {
      req.log.error(
        { err: e, medicos: gravadas.medicos.length },
        'sugestões de médicos da importação não gravadas',
      );
    }
    const inseridos = gravadas.inseridos;
    const pulados = planilha.puladas + gravadas.repetidas;
    await auditar(req, A.importacao, null, null, { inseridos, pulados });
    return {
      inseridos,
      pulados,
      erros: planilha.erros,
      mensagem: M.importacaoConcluida(inseridos, pulados),
      tipo: inseridos > 0 ? ('sucesso' as const) : ('erro' as const),
    };
  }

  // -------------------------------------------------------------------------
  // Listas (EF79-EF82)
  // -------------------------------------------------------------------------

  /** seg2-01: os primeiros TETO_NOMES_POR_RESPOSTA de cada lista e os totais, uma leitura por vez. */
  const lerListas = umaLeituraPorVez(async (): Promise<Enfermagem.ListasResposta> => {
    const procs = await procedimentos(db, false, E.TETO_NOMES_POR_RESPOSTA);
    const meds = await todosOsMedicos(db, E.TETO_NOMES_POR_RESPOSTA);
    const totais = await totaisDasListas(db);
    return {
      procedimentos: procs.map((p) => ({
        id: p.id,
        nome: p.nome,
        protesePadrao: p.protesePadrao === 1,
        ativo: p.ativo === 1,
      })),
      medicos: meds.map((m) => ({ id: m.id, nome: m.nome, ativo: m.ativo === 1 })),
      totais,
    };
  });

  app.get(
    '/listas',
    { config: { perm: LISTAS }, schema: { response: { 200: E.ListasResposta, ...erros } } },
    () => lerListas(),
  );

  const ParamLista = z.object({ id: z.coerce.number().int().positive().max(4294967295) });

  app.post(
    '/listas/procedimentos',
    {
      config: { perm: LISTAS },
      schema: { body: E.ProcedimentoEntrada, response: { 200: E.AcaoListaResposta, ...erros } },
    },
    async (req) => {
      const nome = cortar(trimPhp(req.body.nome), E.TAMANHOS.nomeProcedimento);
      if (nome === '') return { mensagem: null };
      const protese = req.body.protese ? 1 : 0;
      const id = await db.transaction(async (tx) => {
        // Ordem calculada antes (o MySQL 8 recusa subconsulta na própria tabela do INSERT).
        const [o] = await tx
          .select({ n: sql<number>`COALESCE(MAX(${enfProcedimentos.ordem}), 0) + 1` })
          .from(enfProcedimentos);
        await tx.execute(
          sql`INSERT INTO ${enfProcedimentos} (nome, protese_padrao, prazo_padrao, ordem)
              VALUES (${nome}, ${protese}, ${prazoDias(protese === 1)}, ${Number(o?.n ?? 1)})
              ON DUPLICATE KEY UPDATE protese_padrao = VALUES(protese_padrao),
                                      prazo_padrao = VALUES(prazo_padrao), ativo = 1`,
        );
        const [p] = await tx
          .select({ id: enfProcedimentos.id })
          .from(enfProcedimentos)
          .where(eq(enfProcedimentos.nome, nome))
          .limit(1);
        return p?.id ?? null;
      });
      await auditar(req, A.procedimentoSalvar, 'enf_procedimentos', id);
      return { mensagem: M.procedimentoSalvo };
    },
  );

  app.post(
    '/listas/procedimentos/:id/alternar',
    {
      config: { perm: LISTAS },
      schema: { params: ParamLista, response: { 200: E.AcaoListaResposta, ...erros } },
    },
    async (req) => {
      const [r] = await db
        .update(enfProcedimentos)
        .set({ ativo: sql`1 - ${enfProcedimentos.ativo}` })
        .where(eq(enfProcedimentos.id, req.params.id));
      if (r.affectedRows > 0) await auditar(req, A.procedimentoAlternar, 'enf_procedimentos', req.params.id);
      return { mensagem: null };
    },
  );

  app.delete(
    '/listas/procedimentos/:id',
    {
      config: { perm: LISTAS },
      schema: { params: ParamLista, response: { 200: E.AcaoListaResposta, ...erros } },
    },
    async (req) => {
      const [r] = await db.delete(enfProcedimentos).where(eq(enfProcedimentos.id, req.params.id));
      if (r.affectedRows > 0) await auditar(req, A.procedimentoRemover, 'enf_procedimentos', req.params.id);
      return { mensagem: M.procedimentoRemovido };
    },
  );

  app.post(
    '/listas/medicos',
    {
      config: { perm: LISTAS },
      schema: { body: E.MedicoEntrada, response: { 200: E.AcaoListaResposta, ...erros } },
    },
    async (req) => {
      const nome = cortar(trimPhp(req.body.nome), E.TAMANHOS.nomeMedico);
      if (nome === '') return { mensagem: null };
      const id = await db.transaction(async (tx) => {
        await medicoViraSugestao(tx, nome);
        await tx.update(enfMedicos).set({ ativo: 1 }).where(eq(enfMedicos.nome, nome));
        const [m] = await tx
          .select({ id: enfMedicos.id })
          .from(enfMedicos)
          .where(eq(enfMedicos.nome, nome))
          .limit(1);
        return m?.id ?? null;
      });
      await auditar(req, A.medicoSalvar, 'enf_medicos', id);
      return { mensagem: M.medicoSalvo };
    },
  );

  app.post(
    '/listas/medicos/:id/alternar',
    {
      config: { perm: LISTAS },
      schema: { params: ParamLista, response: { 200: E.AcaoListaResposta, ...erros } },
    },
    async (req) => {
      const [r] = await db
        .update(enfMedicos)
        .set({ ativo: sql`1 - ${enfMedicos.ativo}` })
        .where(eq(enfMedicos.id, req.params.id));
      if (r.affectedRows > 0) await auditar(req, A.medicoAlternar, 'enf_medicos', req.params.id);
      return { mensagem: null };
    },
  );

  app.delete(
    '/listas/medicos/:id',
    {
      config: { perm: LISTAS },
      schema: { params: ParamLista, response: { 200: E.AcaoListaResposta, ...erros } },
    },
    async (req) => {
      const [r] = await db.delete(enfMedicos).where(eq(enfMedicos.id, req.params.id));
      if (r.affectedRows > 0) await auditar(req, A.medicoRemover, 'enf_medicos', req.params.id);
      return { mensagem: M.medicoRemovido };
    },
  );
};

/**
 * Uma linha do fputcsv do PHP (separador vírgula, aspas '"', sem escape):
 * o campo vai entre aspas quando tem vírgula, aspas, espaço, tab ou quebra
 * de linha; as aspas de dentro dobram; a linha termina em "\n".
 */
export function linhaCsv(campos: readonly string[]): string {
  return campos.map((c) => (/[,"\n\r\t ]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',') + '\n';
}
