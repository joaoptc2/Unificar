/**
 * Manutenção, parte (b) (docs/porte-manutencao.md §18; MA201-MA272): painel,
 * preventivas com o "Gerar OS" atômico, calibração com certificado,
 * calendário, estoque, técnicos, limpeza, inspeções, indicadores, mapa de
 * calor, relatório ANVISA e as exportações de calibração e limpeza. Sob
 * {BASE_PATH}/api/manutencao.
 *
 * Toda rota declara config.perm (nega por padrão); toda consulta filtra a
 * unidade da sessão (MA9); as mensagens saem na ordem do PHP; ids de outra
 * unidade e ids inexistentes respondem 422/404 (XM105, XM106); cada gravação
 * é uma transação (XM107, XM121) e o arquivo recém-enviado é apagado se o
 * banco falhar (XM112). A auditoria segue a tabela do §18.2.AH: só ids,
 * tipos e números — nunca nome, telefone, e-mail, CREA, motivo, observação
 * ou texto de checklist (MA269).
 */
import { Readable } from 'node:stream';
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, like, lte, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Pool as MysqlPool } from 'mysql2/promise';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import multipart from '@fastify/multipart';
import {
  manCleaningExecutions,
  manCleaningSchedules,
  manEquipment,
  manEquipmentCalibrations,
  manInspectionExecutions,
  manInspectionRoutes,
  manMaintenancePlans,
  manOsParts,
  manParts,
  manQrLocations,
  manSectors,
  manServiceOrders,
  manStockMovements,
  manTechnicians,
  users,
  type Db,
} from '@unificar/db';
import { Manutencao } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import {
  PERFIL_MANUTENCAO,
  apagarSemErro,
  opcoesDoMultipart,
  pedidoGrandeDemais,
  PedidoRecusado,
} from '../../nucleo/arquivos';
import { agoraSaoPaulo, diasAte, hojeSaoPaulo, isoSaoPaulo } from '../../nucleo/datas';
import { novoNonce } from '../../nucleo/documentos/pagina';
import { carimboSaoPaulo } from '../documentos/csv';
import {
  SUBPASTAS_GESTAO,
  gravarArquivoGestao,
  lerFormularioComArquivo,
  servirArquivoGestao,
  type FormularioComArquivo,
  type SubpastaGestao,
} from './arquivosGestao';
import { cargaDaManutencao } from './carga';
import {
  bytesUtf8,
  chaveDuplicada,
  comView,
  verdadePhp,
  formatarDataPhp,
  likeContendo,
  nomeDaOrganizacao,
  numeroBr,
  numeroDeOs,
  paginar,
  unidadeDa,
} from './comum';
import {
  bytesCrus,
  bytesFixosPorLinha,
  cspDaImpressao,
  mapearCedendo,
  passaDoTetoNaSaida,
  pedacosDaImpressao,
  pedacosDoCsv,
} from './csv';
import {
  FOLGA_LINHA,
  consultaCortada,
  cortarLista,
  leituraPesadaComVaga,
  listaComVaga,
  naOrdem,
} from './listas';
import { MENSAGENS_ENVIO } from './fotos';
import { BASE_DA_PROXIMA_DATA, DataDoPlanoInvalida, proximaDataDoPlano } from './proximaData';
import { falhar, recusar } from './rotasConfiguracao';

const {
  MENSAGENS_GESTAO_MANUTENCAO: G,
  MENSAGENS_MANUTENCAO: M,
  LIMITES_GESTAO_MANUTENCAO: LG,
  LIMITES_MANUTENCAO: L,
  ROTULOS_RESULTADO_CALIBRACAO,
  ROTULOS_TIPO_LIMPEZA,
  TEXTOS_GRAVADOS_MANUTENCAO: T,
  arredondarComoPhp,
  dataDigitadaValida,
  formatarCodigo,
} = Manutencao;
const C = LG.colunas;

const ParamId = Manutencao.ParamId;
const ParamIdEquip = Manutencao.ParamEquipamento;
const CHAVE_NUMERO_OS = 'uk_man_os_number';

// ---------------------------------------------------------------------------
// Peças comuns
// ---------------------------------------------------------------------------

/** Pontos de código (como o VARCHAR utf8mb4 conta). */
const tamanho = (t: string | null) => (t === null ? 0 : [...t].length);

/** Um decimal do banco (texto) como número. */
const decimal = (v: string | null | undefined): number => {
  const n = Number.parseFloat(v ?? '0');
  return Number.isFinite(n) ? n : 0;
};

/** round() do PHP a inteiro (meio para longe do zero). */
const arredondar = (n: number): number => arredondarComoPhp(n, 0);

/** A data do banco como o app a lê ('0000-00-00' é ausente, XM29). */
const dataOuNula = (v: string | null): string | null => (v === null || v.startsWith('0000') ? null : v);

/** O primeiro teto de coluna que passa, na ordem dada; null se todos cabem. */
function primeiroTeto(campos: [string | null, number, string][]): string | null {
  for (const [v, max, rotulo] of campos) if (tamanho(v) > max) return G.textoCurtoLongo(rotulo, max);
  return null;
}

/** Os 6 meses do painel (Core\Datas::meses(-5, 0)): AAAA-MM, do mais antigo ao atual, e a faixa [início, fim). */
function seisMeses(hoje = hojeSaoPaulo()): { meses: string[]; inicio: string; fim: string } {
  const ano = Number(hoje.slice(0, 4));
  const mes = Number(hoje.slice(5, 7));
  const meses: string[] = [];
  for (let k = -5; k <= 0; k++) {
    const total = ano * 12 + (mes - 1) + k;
    const a = Math.floor(total / 12);
    meses.push(`${String(a).padStart(4, '0')}-${String(total - a * 12 + 1).padStart(2, '0')}`);
  }
  const t = ano * 12 + mes; // o mês seguinte ao atual
  const fa = Math.floor(t / 12);
  const fim = `${String(fa).padStart(4, '0')}-${String(t - fa * 12 + 1).padStart(2, '0')}-01 00:00:00`;
  return { meses, inicio: `${meses[0]}-01 00:00:00`, fim };
}

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** XM101: o rótulo do mês em português ("out/26"); o PHP escrevia date('M/y') em inglês (PDM116). */
const rotuloMes = (am: string) => `${MESES_CURTOS[Number(am.slice(5, 7)) - 1]}/${am.slice(2, 4)}`;

const ORDEM_STATUS_OS = ['open', 'in_progress', 'waiting_part', 'completed', 'cancelled'];
const ROTULOS_STATUS_PAINEL: Record<string, string> = {
  open: 'Abertas',
  in_progress: 'Em andamento',
  waiting_part: 'Aguardando peça',
  completed: 'Concluídas',
  cancelled: 'Canceladas',
};
const ROTULOS_STATUS_INDICADORES: Record<string, string> = {
  open: 'Aberta',
  in_progress: 'Em Andamento',
  waiting_part: 'Ag. Peça',
  completed: 'Concluída',
  cancelled: 'Cancelada',
};
const ORDEM_TIPO_OS = ['preventive', 'corrective', 'predictive', 'calibration', 'inspection'];
const ROTULOS_TIPO_INDICADORES: Record<string, string> = {
  preventive: 'Preventiva',
  corrective: 'Corretiva',
  predictive: 'Preditiva',
  calibration: 'Calibração',
  inspection: 'Inspeção',
};
const ORDEM_CRITICIDADE = ['low', 'medium', 'high', 'critical'];
const ROTULOS_CRITICIDADE: Record<string, string> = {
  low: 'Baixa',
  medium: 'Média',
  high: 'Alta',
  critical: 'Crítica',
};

/** Ordena as linhas agrupadas pela ordem do ENUM (a que o GROUP BY do MariaDB devolve); o valor fora dela vai no fim. */
function pelaOrdem<T extends { chave: string }>(linhas: T[], ordem: string[]): T[] {
  const pos = (k: string) => (ordem.includes(k) ? ordem.indexOf(k) : ordem.length);
  return [...linhas].sort((a, b) => pos(a.chave) - pos(b.chave) || a.chave.localeCompare(b.chave));
}

/** calibStatus (MA227); exportada para o diferencial de funções. */
export function situacaoCalibracao(proxima: string | null, hoje: string): Manutencao.SituacaoCalibracao {
  const p = dataOuNula(proxima);
  const dias = p === null ? null : diasAte(p, hoje);
  if (dias === null) return 'indefinida';
  if (dias < 0) return 'vencida';
  if (dias <= LG.urgenteCalibracaoDias) return 'urgente';
  if (dias <= LG.janelaCalibracaoDias) return 'a_vencer';
  return 'em_dia';
}

/** As condições de situação da calibração (MA226, MA263). */
function filtroSituacao(status: string): SQL | undefined {
  const c = manEquipmentCalibrations.nextDate;
  if (status === 'overdue') return sql`${c} < CURDATE()`;
  if (status === 'due_soon') return sql`${c} BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 30 DAY)`;
  if (status === 'ok') return sql`${c} > DATE_ADD(CURDATE(), INTERVAL 30 DAY)`;
  return undefined;
}

/** MTTR do painel (MA203, DM104): AVG(minutos created→completed)/60 das concluídas nos últimos 90 dias; 0 ou sem dado → null. */
async function mttrHoras(db: Db, hid: number): Promise<number | null> {
  const [r] = await db.execute(sql`
    SELECT AVG(TIMESTAMPDIFF(MINUTE, created_at, completed_at)) / 60 AS mttr
    FROM man_service_orders
    WHERE hospital_id = ${hid} AND status = 'completed' AND completed_at IS NOT NULL
      AND completed_at >= DATE_SUB(NOW(), INTERVAL ${LG.janelaMttrDias} DAY)`);
  const v = Number((r as unknown as { mttr: string | null }[])[0]?.mttr ?? 0);
  return Number.isFinite(v) && v !== 0 ? v : null;
}

const linhas = <T>(r: unknown): T[] => (r as [T[]])[0];

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------

/** As linhas de uma consulta, uma a uma (carga2-02): `mtbfDias` recebe a do pool (`linhasEmFluxo`). */
export type FluxoDeLinhas = <T>(consulta: string, valores: unknown[]) => AsyncIterable<T>;

/**
 * carga2-02: a consulta em fluxo pelo pool do mysql2 — as linhas chegam aos
 * poucos (a leitura pausa quando o processo não dá conta), uma consulta só,
 * sem montar a lista inteira na memória.
 */
export function linhasEmFluxo(pool: MysqlPool): FluxoDeLinhas {
  const nucleo = (pool as unknown as { pool: PoolDoNucleo }).pool;
  return <T>(consulta: string, valores: unknown[]) =>
    nucleo.query({ sql: consulta, values: valores }).stream({ highWaterMark: 1000 }) as AsyncIterable<T>;
}
interface PoolDoNucleo {
  query(o: { sql: string; values: unknown[] }): { stream(o: { highWaterMark: number }): unknown };
}

/**
 * MTBF em dias (MA258, `M/pages/indicators.php:30-47`): as corretivas por
 * equipamento e `created_at`, a diferença entre uma e a seguinte do mesmo
 * equipamento (`strtotime` no fuso de São Paulo, só as positivas), a média
 * com o `round` do PHP a 1 casa; 0 sem intervalo.
 *
 * carga2-02 (XM132): uma passada só, como o PHP — uma consulta ordenada lida
 * em fluxo. Antes, páginas de 20 000 por chave: cada página filtrava e
 * reordenava todas as corretivas da unidade (sem índice que sirva), e 300 mil
 * corretivas levavam 13 s (o PHP, 0,7 s). O deslocamento de São Paulo
 * (horário de verão até 2019) é calculado uma vez por hora de parede.
 */
export async function mtbfDias(fluxo: FluxoDeLinhas, hid: number): Promise<number> {
  const deslocamentos = new Map<string, number>();
  const instante = (c: string): number => {
    const parede = Date.UTC(
      Number(c.slice(0, 4)),
      Number(c.slice(5, 7)) - 1,
      Number(c.slice(8, 10)),
      Number(c.slice(11, 13)),
      Number(c.slice(14, 16)),
      Number(c.slice(17, 19)),
    );
    const hora = c.slice(0, 13);
    let d = deslocamentos.get(hora);
    if (d === undefined) {
      d = parede - Date.parse(isoSaoPaulo(c));
      if (deslocamentos.size > 200_000) deslocamentos.clear();
      deslocamentos.set(hora, d);
    }
    return parede - d;
  };
  let soma = 0;
  let quantos = 0;
  let anterior: { e: number; t: number } | null = null;
  for await (const r of fluxo<{ e: number; c: string }>(
    `SELECT equipment_id AS e, created_at AS c FROM man_service_orders
     WHERE hospital_id = ? AND type = 'corrective' AND equipment_id IS NOT NULL
     ORDER BY equipment_id, created_at, id`,
    [hid],
  )) {
    const t = instante(r.c);
    if (anterior && anterior.e === r.e) {
      const d = (t - anterior.t) / 86_400_000;
      if (d > 0) {
        soma += d;
        quantos++;
      }
    }
    anterior = { e: r.e, t };
  }
  return quantos > 0 ? arredondarComoPhp(soma / quantos, 1) : 0;
}

export const rotasDaGestao: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;
  const tetoPedido = L.pedidoChamadoBytesMax;
  const carga = cargaDaManutencao(config);

  await app.register(
    multipart,
    opcoesDoMultipart(PERFIL_MANUTENCAO, { quantos: 16, bytesPorCampo: 512 * 1024 }),
  );

  async function conferirTamanho(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
    if (pedidoGrandeDemais(req, tetoPedido)) {
      reply.header('connection', 'close');
      return falhar(reply, 413, 'grande', MENSAGENS_ENVIO.pedidoGrande);
    }
  }

  /** Lê o formulário com arquivo; a recusa do envio vira a resposta. */
  async function lerComArquivo(
    req: FastifyRequest,
    reply: FastifyReply,
    camposAceitos: string[],
    campoArquivo: string,
    subpasta: SubpastaGestao,
  ): Promise<{ resposta: FastifyReply } | { form: FormularioComArquivo }> {
    try {
      const form = await lerFormularioComArquivo(req, config, {
        camposAceitos: new Set(camposAceitos),
        campoArquivo,
        subpasta,
        tetoPedido,
      });
      if (form.cortados.size > 0) {
        await apagarSemErro(form.arquivo?.temporario);
        return { resposta: recusar(reply, M.dadosInvalidos) };
      }
      return { form };
    } catch (e) {
      if (e instanceof PedidoRecusado) {
        return { resposta: reply.code(e.status).send({ erro: e.codigo, mensagem: e.message }) };
      }
      throw e;
    }
  }

  /** Um campo de lista: do JSON (corpo) ou, no multipart, o texto JSON do campo. */
  function campoDeLista(form: FormularioComArquivo, nome: string): unknown {
    if (form.corpoJson) return form.corpoJson[nome];
    const t = form.campos[nome];
    if (t === undefined || t === '') return undefined;
    try {
      return JSON.parse(t) as unknown;
    } catch {
      return null;
    }
  }

  /** O equipamento é da unidade? (com nome e código) */
  async function equipamentoDaUnidade(hid: number, id: number | null) {
    if (!id) return null;
    const [e] = await db
      .select({ id: manEquipment.id, nome: manEquipment.name, codigo: manEquipment.code })
      .from(manEquipment)
      .where(and(eq(manEquipment.id, id), eq(manEquipment.hospitalId, hid)))
      .limit(1);
    return e ?? null;
  }

  async function setorDaUnidade(hid: number, id: number | null): Promise<boolean> {
    if (!id) return true;
    const [s] = await db
      .select({ id: manSectors.id })
      .from(manSectors)
      .where(and(eq(manSectors.id, id), eq(manSectors.hospitalId, hid)))
      .limit(1);
    return Boolean(s);
  }

  // =========================================================== PAINEL (MA201-MA208)
  app.get(
    '/painel',
    {
      config: { perm: 'manutencao:dashboard.view' },
      schema: { response: { 200: Manutencao.PainelResposta } },
    },
    async (req) => {
      const hid = unidadeDa(req);
      const contar = async (consulta: SQL) =>
        Number(linhas<{ n: number }>(await db.execute(consulta))[0]?.n ?? 0);
      const [
        equipamentosTotal,
        equipamentosAtivos,
        osAbertas,
        osConcluidas,
        osAtrasadas,
        estoqueBaixo,
        tecnicos,
        pecasAtivas,
      ] = await Promise.all([
        contar(sql`SELECT COUNT(*) AS n FROM man_equipment WHERE hospital_id = ${hid}`),
        contar(sql`SELECT COUNT(*) AS n FROM man_equipment WHERE hospital_id = ${hid} AND status = 'active'`),
        contar(
          sql`SELECT COUNT(*) AS n FROM man_service_orders WHERE hospital_id = ${hid} AND status IN ('open','in_progress','waiting_part')`,
        ),
        contar(
          sql`SELECT COUNT(*) AS n FROM man_service_orders WHERE hospital_id = ${hid} AND status = 'completed'`,
        ),
        contar(
          sql`SELECT COUNT(*) AS n FROM man_service_orders WHERE hospital_id = ${hid} AND status IN ('open','in_progress') AND scheduled_date < CURDATE()`,
        ),
        contar(
          sql`SELECT COUNT(*) AS n FROM man_parts WHERE hospital_id = ${hid} AND quantity <= min_quantity AND status = 'active'`,
        ),
        contar(
          sql`SELECT COUNT(*) AS n FROM man_technicians WHERE hospital_id = ${hid} AND status <> 'inactive'`,
        ),
        contar(sql`SELECT COUNT(*) AS n FROM man_parts WHERE hospital_id = ${hid} AND status = 'active'`),
      ]);
      const mttr = await mttrHoras(db, hid);
      const [calib] = linhas<{ ok: string | null; total: number }>(
        await db.execute(sql`
          SELECT SUM(CASE WHEN next_date >= CURDATE() THEN 1 ELSE 0 END) AS ok, COUNT(*) AS total
          FROM (SELECT equipment_id, MAX(next_date) AS next_date FROM man_equipment_calibrations
                WHERE hospital_id = ${hid} GROUP BY equipment_id) t`),
      );
      const totalCalib = Number(calib?.total ?? 0);
      const conformidade = totalCalib > 0 ? arredondar((Number(calib?.ok ?? 0) * 100) / totalCalib) : null;
      // XM113: todos os equipamentos com a maior next_date vencida, sem repetir; até 5 nomes.
      const vencidas = linhas<{ id: number; nome: string; proxima: string }>(
        await db.execute(sql`
          SELECT e.id, e.name AS nome, t.proxima
          FROM (SELECT equipment_id, MAX(next_date) AS proxima FROM man_equipment_calibrations
                GROUP BY equipment_id) t
          JOIN man_equipment e ON e.id = t.equipment_id
          WHERE e.hospital_id = ${hid} AND t.proxima < CURDATE()
          ORDER BY t.proxima ASC, e.id ASC`),
      );
      const { meses, inicio, fim } = seisMeses();
      const porMes = linhas<{ am: string; total: number }>(
        await db.execute(sql`
          SELECT DATE_FORMAT(created_at, '%Y-%m') AS am, COUNT(*) AS total FROM man_service_orders
          WHERE hospital_id = ${hid} AND created_at >= ${inicio} AND created_at < ${fim} GROUP BY am`),
      );
      const porStatus = linhas<{ chave: string; total: number }>(
        await db.execute(
          sql`SELECT status AS chave, COUNT(*) AS total FROM man_service_orders WHERE hospital_id = ${hid} GROUP BY status`,
        ),
      );
      const ultimas = await db
        .select({
          id: manServiceOrders.id,
          numero: manServiceOrders.osNumber,
          titulo: manServiceOrders.title,
          equipamento: manEquipment.name,
          status: manServiceOrders.status,
          prioridade: manServiceOrders.priority,
          criadaEm: manServiceOrders.createdAt,
        })
        .from(manServiceOrders)
        .leftJoin(manEquipment, eq(manEquipment.id, manServiceOrders.equipmentId))
        .where(eq(manServiceOrders.hospitalId, hid))
        .orderBy(desc(manServiceOrders.createdAt), desc(manServiceOrders.id))
        .limit(LG.painelUltimas);
      return {
        cartoes: {
          equipamentosAtivos,
          equipamentosTotal,
          osAbertas,
          osAtrasadas,
          estoqueBaixo,
          tecnicos,
          pecasAtivas,
          osConcluidas,
          mttrHoras: mttr,
          conformidadeCalibracao: conformidade,
        },
        calibracoesVencidas: {
          total: vencidas.length,
          nomes: vencidas.slice(0, LG.painelUltimas).map((v) => v.nome),
        },
        osPorMes: meses.map((am) => ({
          rotulo: rotuloMes(am),
          chave: am,
          total: Number(porMes.find((p) => p.am === am)?.total ?? 0),
        })),
        osPorStatus: pelaOrdem(
          porStatus.map((s) => ({
            chave: s.chave,
            rotulo: ROTULOS_STATUS_PAINEL[s.chave] ?? s.chave,
            total: Number(s.total),
          })),
          ORDEM_STATUS_OS,
        ),
        ultimasOs: ultimas.map((u) => ({ ...u, status: u.status ?? '', prioridade: u.prioridade ?? '' })),
      };
    },
  );

  // ===================================================== INDICADORES (MA258-MA259)
  app.get(
    '/indicadores',
    {
      config: { perm: 'manutencao:indicators.view' },
      schema: { response: { 200: Manutencao.IndicadoresResposta } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      // carga2-02: o MTBF lê todas as corretivas da unidade — numa vaga de leitura pesada (503 se lotar).
      const mtbfOuResposta = await leituraPesadaComVaga(reply, () =>
        mtbfDias(linhasEmFluxo(app.deps.banco.pool), hid),
      );
      if (typeof mtbfOuResposta !== 'number') return mtbfOuResposta;
      const mtbf = mtbfOuResposta;
      const porStatus = linhas<{ chave: string; total: number }>(
        await db.execute(
          sql`SELECT status AS chave, COUNT(*) AS total FROM man_service_orders WHERE hospital_id = ${hid} GROUP BY status`,
        ),
      );
      const mapa = new Map(porStatus.map((s) => [s.chave, Number(s.total)]));
      const totalOs = [...mapa.values()].reduce((a, b) => a + b, 0);
      const mttr = await mttrHoras(db, hid);
      const mttrR = mttr === null ? 0 : arredondarComoPhp(mttr, 1);
      const disponibilidade =
        mtbf > 0 && mttrR > 0 ? arredondarComoPhp((mtbf * 24 * 100) / (mtbf * 24 + mttrR), 1) : 100;
      const { inicio, fim } = seisMeses();
      const porMes = linhas<{ am: string; total: number }>(
        await db.execute(sql`
          SELECT DATE_FORMAT(created_at, '%Y-%m') AS am, COUNT(*) AS total FROM man_service_orders
          WHERE hospital_id = ${hid} AND created_at >= ${inicio} AND created_at < ${fim} GROUP BY am ORDER BY am`),
      );
      const porTipo = linhas<{ chave: string; total: number }>(
        await db.execute(
          sql`SELECT type AS chave, COUNT(*) AS total FROM man_service_orders WHERE hospital_id = ${hid} GROUP BY type`,
        ),
      );
      const porCrit = linhas<{ chave: string; total: number }>(
        await db.execute(
          sql`SELECT criticality AS chave, COUNT(*) AS total FROM man_equipment WHERE hospital_id = ${hid} GROUP BY criticality`,
        ),
      );
      const um = async (consulta: SQL) =>
        Number(linhas<{ n: number }>(await db.execute(consulta))[0]?.n ?? 0);
      return {
        mttrHoras: mttr,
        mtbfDias: mtbf > 0 ? mtbf : null,
        disponibilidade,
        totalOs,
        planosAtrasados: await um(
          sql`SELECT COUNT(*) AS n FROM man_maintenance_plans WHERE hospital_id = ${hid} AND status = 'active' AND next_date < CURDATE()`,
        ),
        estoqueBaixo: await um(
          sql`SELECT COUNT(*) AS n FROM man_parts WHERE hospital_id = ${hid} AND status = 'active' AND quantity <= min_quantity`,
        ),
        osPorStatus: ORDEM_STATUS_OS.map((k) => ({
          chave: k,
          rotulo: ROTULOS_STATUS_INDICADORES[k]!,
          total: mapa.get(k) ?? 0,
        })),
        osPorTipo: pelaOrdem(
          porTipo.map((t) => ({
            chave: t.chave,
            rotulo: ROTULOS_TIPO_INDICADORES[t.chave] ?? t.chave,
            total: Number(t.total),
          })),
          ORDEM_TIPO_OS,
        ),
        equipamentosPorCriticidade: pelaOrdem(
          porCrit.map((t) => ({
            chave: t.chave,
            rotulo: ROTULOS_CRITICIDADE[t.chave] ?? t.chave,
            total: Number(t.total),
          })),
          ORDEM_CRITICIDADE,
        ),
        osPorMes: porMes.map((m) => ({ chave: m.am, rotulo: m.am, total: Number(m.total) })),
      };
    },
  );

  // ===================================================== MAPA DE CALOR (MA260)
  app.get(
    '/mapa-de-calor',
    {
      config: { perm: 'manutencao:heatmap.view' },
      schema: {
        querystring: Manutencao.ConsultaMapaDeCalor,
        response: { 200: Manutencao.MapaDeCalorResposta },
      },
    },
    async (req) => {
      const hid = unidadeDa(req);
      const periodo = req.query.periodo;
      const desde = `${somarDias(hojeSaoPaulo(), -periodo)} 00:00:00`;
      const setores = linhas<{ id: number; nome: string; os: number }>(
        await db.execute(sql`
          SELECT s.id, s.name AS nome, COUNT(so.id) AS os
          FROM man_sectors s
          LEFT JOIN man_equipment e ON e.sector_id = s.id AND e.hospital_id = s.hospital_id
          LEFT JOIN man_service_orders so ON so.equipment_id = e.id AND so.created_at >= ${desde}
          WHERE s.hospital_id = ${hid} AND s.status = 'active'
          GROUP BY s.id, s.name
          ORDER BY os DESC, s.name ASC, s.id ASC`),
      );
      const qr = await db
        .select({ setor: manQrLocations.sectorId, n: sql<number>`COUNT(*)`.mapWith(Number) })
        .from(manQrLocations)
        .where(and(eq(manQrLocations.hospitalId, hid), isNotNull(manQrLocations.sectorId)))
        .groupBy(manQrLocations.sectorId);
      const qrPor = new Map(qr.map((q) => [q.setor, q.n]));
      const comTotais = setores.map((s) => {
        const locaisQr = qrPor.get(s.id) ?? 0;
        return { setorId: s.id, setor: s.nome, os: Number(s.os), locaisQr, total: Number(s.os) + locaisQr };
      });
      const maior = Math.max(1, ...comTotais.map((s) => s.total));
      return {
        periodo,
        setores: comTotais.map((s) => ({ ...s, volumeRelativo: arredondar((s.total * 100) / maior) })),
        totalOs: comTotais.reduce((a, s) => a + s.os, 0),
        totalLocaisQr: comTotais.reduce((a, s) => a + s.locaisQr, 0),
      };
    },
  );

  // ===================================================== RELATÓRIO ANVISA (MA261)
  app.get(
    '/anvisa',
    { config: { perm: 'manutencao:anvisa.view' }, schema: { response: { 200: Manutencao.AnvisaResposta } } },
    async (req, reply) =>
      // carga2-03 (XM133): as três listas inteiras do PHP, cada uma até os tetos das listas
      // (DM114: 5 000 linhas ou 8 MB de texto), numa vaga de leitura pesada. No PHP o
      // memory_limit derrubava só o pedido; aqui 3 pedidos de 151 MB derrubavam o processo.
      leituraPesadaComVaga(reply, async () => {
        const hid = unidadeDa(req);
        const hoje = hojeSaoPaulo();
        const ident = (a: string | null) => (a ? formatarCodigo(a) || null : null);
        const tam = (...colunas: string[]) =>
          sql.raw(`${colunas.map((c) => `COALESCE(LENGTH(q.${c}), 0)`).join(' + ')} + ${FOLGA_LINHA}`);
        const calib = await consultaCortada<{
          id: number;
          codigo: string | null;
          asset: string | null;
          nome: string;
          serie: string | null;
          setor: string | null;
          data: string;
          proxima: string;
          orgao: string | null;
          resultado: string;
        }>(db, {
          consulta: sql`
            SELECT e.id, e.code AS codigo, e.asset_code AS asset, e.name AS nome, e.serial_number AS serie,
                   s.name AS setor, ec.calibration_date AS data, ec.next_date AS proxima,
                   ec.responsible_body AS orgao, ec.result AS resultado
            FROM man_equipment e
            INNER JOIN man_equipment_calibrations ec ON ec.id = (
              SELECT ec2.id FROM man_equipment_calibrations ec2 WHERE ec2.equipment_id = e.id
              ORDER BY ec2.calibration_date DESC, ec2.id DESC LIMIT 1)
            LEFT JOIN man_sectors s ON s.id = e.sector_id
            WHERE e.hospital_id = ${hid} AND ec.next_date < CURDATE()`,
          ordem: sql`q.proxima ASC, q.id ASC`,
          bytes: tam('codigo', 'asset', 'nome', 'serie', 'setor', 'orgao'),
        });
        const planos = await consultaCortada<{
          id: number;
          titulo: string;
          frequencia: string;
          proxima: string;
          ultima: string | null;
          equipamento: string | null;
          codigo: string | null;
          setor: string | null;
        }>(db, {
          consulta: sql`
            SELECT mp.id, mp.title AS titulo, mp.frequency AS frequencia, mp.next_date AS proxima,
                   mp.last_executed AS ultima, e.name AS equipamento, e.code AS codigo, s.name AS setor
            FROM man_maintenance_plans mp
            LEFT JOIN man_equipment e ON e.id = mp.equipment_id
            LEFT JOIN man_sectors s ON s.id = e.sector_id
            WHERE mp.hospital_id = ${hid} AND mp.status = 'active' AND mp.next_date < CURDATE()`,
          ordem: sql`q.proxima ASC, q.id ASC`,
          bytes: tam('titulo', 'equipamento', 'codigo', 'setor'),
        });
        const sem = await consultaCortada<{
          id: number;
          codigo: string | null;
          asset: string | null;
          nome: string;
          serie: string | null;
          criticidade: string;
          setor: string | null;
        }>(db, {
          consulta: sql`
            SELECT e.id, e.code AS codigo, e.asset_code AS asset, e.name AS nome, e.serial_number AS serie,
                   e.criticality AS criticidade, s.name AS setor
            FROM man_equipment e LEFT JOIN man_sectors s ON s.id = e.sector_id
            WHERE e.hospital_id = ${hid} AND e.status = 'active'
              AND e.id NOT IN (SELECT mp.equipment_id FROM man_maintenance_plans mp
                               WHERE mp.status = 'active' AND mp.equipment_id IS NOT NULL)`,
          ordem: sql`q.nome ASC, q.id ASC`,
          bytes: tam('codigo', 'asset', 'nome', 'serie', 'setor'),
        });
        const atraso = (d: string) => -(diasAte(d, hoje) ?? 0);
        return {
          calibracoesVencidas: calib.linhas.map((c) => ({
            id: c.id,
            identificacao: ident(c.asset),
            codigo: c.codigo,
            nome: c.nome,
            serie: c.serie,
            setor: c.setor,
            ultimaCalibracao: c.data,
            vencimento: c.proxima,
            diasAtraso: atraso(c.proxima),
            orgao: c.orgao,
            resultado: c.resultado,
          })),
          manutencoesAtrasadas: planos.linhas.map((p) => ({
            planoId: p.id,
            plano: p.titulo,
            equipamento: p.equipamento,
            equipamentoCodigo: p.codigo,
            setor: p.setor,
            frequencia: p.frequencia,
            dataPrevista: p.proxima,
            diasAtraso: atraso(p.proxima),
            ultimaExecucao: p.ultima,
          })),
          semPlano: sem.linhas.map((e) => ({
            id: e.id,
            identificacao: ident(e.asset),
            codigo: e.codigo,
            nome: e.nome,
            serie: e.serie,
            setor: e.setor,
            criticidade: e.criticidade,
          })),
          totais: {
            calibracoesVencidas: calib.total,
            manutencoesAtrasadas: planos.total,
            semPlano: sem.total,
          },
        };
      }),
  );

  // ===================================================== CALENDÁRIO (MA235-MA236)
  app.get(
    '/calendario',
    {
      config: { perm: 'manutencao:calendar.view' },
      schema: {
        querystring: Manutencao.ConsultaCalendario,
        response: { 200: Manutencao.CalendarioResposta },
      },
    },
    async (req) => {
      const hid = unidadeDa(req);
      const hoje = hojeSaoPaulo();
      const mes = req.query.mes ?? hoje.slice(0, 7);
      const [a, m] = [Number(mes.slice(0, 4)), Number(mes.slice(5, 7))];
      const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
      const inicio = `${mes}-01`;
      const fim = `${mes}-${String(ultimo).padStart(2, '0')}`;
      const planos = await db
        .select({
          id: manMaintenancePlans.id,
          data: manMaintenancePlans.nextDate,
          titulo: manMaintenancePlans.title,
          equipamento: manEquipment.name,
        })
        .from(manMaintenancePlans)
        .leftJoin(manEquipment, eq(manEquipment.id, manMaintenancePlans.equipmentId))
        .where(
          and(
            eq(manMaintenancePlans.hospitalId, hid),
            eq(manMaintenancePlans.status, 'active'),
            sql`${manMaintenancePlans.nextDate} BETWEEN ${inicio} AND ${fim}`,
          ),
        );
      const calibs = await db
        .select({
          id: manEquipmentCalibrations.id,
          data: manEquipmentCalibrations.nextDate,
          equipamento: manEquipment.name,
        })
        .from(manEquipmentCalibrations)
        .innerJoin(manEquipment, eq(manEquipment.id, manEquipmentCalibrations.equipmentId))
        .where(
          and(
            eq(manEquipmentCalibrations.hospitalId, hid),
            sql`${manEquipmentCalibrations.nextDate} BETWEEN ${inicio} AND ${fim}`,
          ),
        );
      const eventos = [
        ...planos.map((p) => ({
          ordem: [p.data ?? '', 0, p.id] as const,
          data: p.data ?? '',
          tipo: 'manutencao' as const,
          // fid2-02: a verdade do PHP (`$r['equip_name'] ? …`): o nome "0" não ganha o sufixo.
          titulo: p.titulo + (verdadePhp(p.equipamento) ? ` - ${p.equipamento}` : ''),
        })),
        ...calibs.map((c) => ({
          ordem: [c.data, 1, c.id] as const,
          data: c.data,
          tipo: 'calibracao' as const,
          titulo: `Calibração: ${c.equipamento}`,
        })),
      ]
        .sort(
          (x, y) =>
            x.ordem[0].localeCompare(y.ordem[0]) || x.ordem[1] - y.ordem[1] || x.ordem[2] - y.ordem[2],
        )
        .map(({ ordem: _o, ...e }) => e);
      return {
        mes,
        rotulo: `${Manutencao.NOMES_MESES_CALENDARIO[m - 1]} ${a}`,
        hoje,
        eventos,
      };
    },
  );

  // ===================================================== PREVENTIVAS (MA210-MA217)
  const mp = manMaintenancePlans;
  const colunasPlano = {
    id: mp.id,
    titulo: mp.title,
    equipamentoId: mp.equipmentId,
    equipamento: manEquipment.name,
    equipamentoCodigo: manEquipment.code,
    frequencia: mp.frequency,
    proximaData: mp.nextDate,
    ultimaExecucao: mp.lastExecuted,
    status: mp.status,
  };
  function linhaDePlano<T extends { proximaData: string | null }>(p: T, hoje: string) {
    const d = dataOuNula(p.proximaData);
    return { ...p, proximaData: d, atrasada: d !== null && d < hoje };
  }
  app.get(
    '/preventivas',
    {
      config: { perm: 'manutencao:maintenance.view' },
      schema: { response: { 200: Manutencao.ListaPlanosResposta } },
    },
    async (req, reply) => {
      const hoje = hojeSaoPaulo();
      const hid = unidadeDa(req);
      return listaComVaga(reply, async () => {
        // seg1-02 (DM114): as primeiras até os tetos, sem a descrição (até 64 KB, lida só na edição).
        const corte = await cortarLista(db, {
          tabela: sql`man_maintenance_plans`,
          onde: sql`man_maintenance_plans.hospital_id = ${hid}`,
          ordem: sql`man_maintenance_plans.next_date, man_maintenance_plans.id`,
          bytes: sql`LENGTH(man_maintenance_plans.title) + ${FOLGA_LINHA}`,
        });
        const planos =
          corte.ids.length === 0
            ? []
            : naOrdem(
                corte.ids,
                await db
                  .select(colunasPlano)
                  .from(mp)
                  .leftJoin(manEquipment, eq(manEquipment.id, mp.equipmentId))
                  .where(inArray(mp.id, corte.ids)),
              );
        return {
          itens: planos.map((p) => linhaDePlano(p, hoje)),
          total: corte.total,
          cortada: corte.cortada,
        };
      });
    },
  );

  /** O plano aberto na edição, com a descrição (seg1-02: fora da lista). */
  app.get(
    '/preventivas/:id',
    {
      config: { perm: 'manutencao:maintenance.view' },
      schema: { params: ParamId, response: { 200: Manutencao.DetalhePlanoResposta } },
    },
    async (req, reply) => {
      const [p] = await db
        .select({ ...colunasPlano, descricao: mp.description })
        .from(mp)
        .leftJoin(manEquipment, eq(manEquipment.id, mp.equipmentId))
        .where(and(eq(mp.id, req.params.id), eq(mp.hospitalId, unidadeDa(req))))
        .limit(1);
      if (!p) return recusar(reply, G.planoNaoEncontrado, undefined, 404);
      return { plano: linhaDePlano(p, hojeSaoPaulo()) };
    },
  );

  app.get(
    '/preventivas/opcoes',
    {
      config: { perm: 'manutencao:maintenance.view' },
      schema: { response: { 200: Manutencao.OpcoesPlano } },
    },
    async (req) => {
      const eqs = await db
        .select({ id: manEquipment.id, nome: manEquipment.name, codigo: manEquipment.code })
        .from(manEquipment)
        .where(and(eq(manEquipment.hospitalId, unidadeDa(req)), eq(manEquipment.status, 'active')))
        .orderBy(asc(manEquipment.name), asc(manEquipment.id));
      // "código - nome" só com código (M/pages/maintenance.php:304: `$eq['code'] ? $eq['code'].' - ' : ''`).
      return {
        equipamentos: eqs.map((e) => ({ id: e.id, rotulo: e.codigo ? `${e.codigo} - ${e.nome}` : e.nome })),
      };
    },
  );

  app.post(
    '/preventivas',
    {
      config: { perm: comView('manutencao:maintenance.create') },
      schema: { body: Manutencao.PlanoEntrada, response: { 200: Manutencao.GravacaoPlanoResposta } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const d = req.body;
      if (d.titulo === '' || !d.equipamentoId || d.equipamentoId < 1 || d.proximaData === '')
        return recusar(reply, G.planoObrigatorios);
      if (!dataDigitadaValida(d.proximaData)) return recusar(reply, G.proximaDataInvalida, 'proximaData');
      if (tamanho(d.titulo) > C.tituloPlano) return recusar(reply, G.tituloPlanoLongo, 'titulo');
      // seg2-01 (XM127): a descrição cabe na OS que a rotina gera (TEXT menos o sufixo "Gerado automaticamente...").
      if (d.descricao !== null && bytesUtf8(d.descricao) > Manutencao.DESCRICAO_PLANO_BYTES_MAX)
        return recusar(reply, M.textoLongo('A descrição'), 'descricao');
      // XM105: o equipamento tem de ser da unidade (o PHP gravava o de outra, PDM102).
      if (!(await equipamentoDaUnidade(hid, d.equipamentoId)))
        return recusar(reply, G.equipamentoInvalido, 'equipamentoId');
      const [r] = await db.insert(mp).values({
        hospitalId: hid,
        equipmentId: d.equipamentoId,
        title: d.titulo,
        description: d.descricao,
        frequency: d.frequencia,
        nextDate: d.proximaData,
        status: 'active',
      });
      await autenticado(req).auditar('create', 'maintenance_plans', r.insertId);
      return { mensagem: G.planoCriado, tipo: 'sucesso' as const, id: r.insertId };
    },
  );

  app.put(
    '/preventivas/:id',
    {
      config: { perm: comView('manutencao:maintenance.edit') },
      schema: { params: ParamId, body: Manutencao.PlanoEdicaoEntrada },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const d = req.body;
      if (d.titulo === '' || d.proximaData === '') return recusar(reply, G.planoEdicaoObrigatorios);
      if (!dataDigitadaValida(d.proximaData)) return recusar(reply, G.proximaDataInvalida, 'proximaData');
      if (tamanho(d.titulo) > C.tituloPlano) return recusar(reply, G.tituloPlanoLongo, 'titulo');
      // seg2-01 (XM127): a descrição cabe na OS que a rotina gera (TEXT menos o sufixo "Gerado automaticamente...").
      if (d.descricao !== null && bytesUtf8(d.descricao) > Manutencao.DESCRICAO_PLANO_BYTES_MAX)
        return recusar(reply, M.textoLongo('A descrição'), 'descricao');
      const [existe] = await db
        .select({ id: mp.id })
        .from(mp)
        .where(and(eq(mp.id, req.params.id), eq(mp.hospitalId, hid)))
        .limit(1);
      if (!existe) return recusar(reply, G.planoNaoEncontrado, undefined, 404);
      await db
        .update(mp)
        .set({
          title: d.titulo,
          description: d.descricao,
          frequency: d.frequencia,
          nextDate: d.proximaData,
          status: d.status,
        })
        .where(and(eq(mp.id, req.params.id), eq(mp.hospitalId, hid)));
      await autenticado(req).auditar('update', 'maintenance_plans', req.params.id);
      return { mensagem: G.planoAtualizado, tipo: 'sucesso' as const };
    },
  );

  app.post(
    '/preventivas/:id/executar',
    {
      config: { perm: comView('manutencao:maintenance.edit') },
      schema: {
        params: ParamId,
        body: Manutencao.ExecucaoPlanoEntrada,
        response: { 200: Manutencao.ExecucaoPlanoResposta },
      },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const [plano] = await db
        .select({
          id: mp.id,
          equipamentoId: mp.equipmentId,
          titulo: mp.title,
          descricao: mp.description,
          frequencia: mp.frequency,
          proxima: mp.nextDate,
        })
        .from(mp)
        .where(and(eq(mp.id, req.params.id), eq(mp.hospitalId, hid)))
        .limit(1);
      if (!plano) return recusar(reply, G.planoNaoEncontrado, undefined, 404);
      const atual = plano.proxima ?? '';
      // XM103: a data que a tela mostrou tem de ser a do banco (outra aba, outra pessoa, a rotina).
      const mostrada = req.body.dataMostrada ?? '';
      if (mostrada !== (dataOuNula(plano.proxima) ?? ''))
        return recusar(reply, G.planoCorrida, undefined, 409);
      if (!dataDigitadaValida(atual)) return recusar(reply, G.planoSemData);
      // DM102: o botão conta a partir da data do plano.
      let proxima: string;
      try {
        proxima = proximaDataDoPlano(
          BASE_DA_PROXIMA_DATA.botao === 'plano' ? atual : hojeSaoPaulo(),
          plano.frequencia,
        );
      } catch (e) {
        if (e instanceof DataDoPlanoInvalida) return recusar(reply, G.planoSemData);
        throw e;
      }
      if (!dataDigitadaValida(proxima)) return recusar(reply, G.planoAlemDoLimite(formatarDataPhp(proxima)));
      const quem = autenticado(req).usuario.id;
      const r = await db.transaction(async (tx) => {
        const [av] = await tx
          .update(mp)
          .set({ lastExecuted: sql`NOW()`, nextDate: proxima })
          .where(and(eq(mp.id, plano.id), eq(mp.hospitalId, hid), eq(mp.nextDate, atual)));
        if (av.affectedRows === 0) return null;
        for (let tentativa = 0; ; tentativa++) {
          const numero = numeroDeOs();
          try {
            const [os] = await tx.insert(manServiceOrders).values({
              hospitalId: hid,
              equipmentId: plano.equipamentoId,
              osNumber: numero,
              type: 'preventive',
              priority: 'medium',
              status: 'open',
              title: `Manutenção: ${plano.titulo}`,
              description: plano.descricao,
              createdBy: quem,
            });
            return { osId: os.insertId, numero };
          } catch (e) {
            if (tentativa < 4 && chaveDuplicada(e, CHAVE_NUMERO_OS)) continue;
            throw e;
          }
        }
      });
      if (!r) return recusar(reply, G.planoCorrida, undefined, 409);
      await autenticado(req).auditar('execute', 'maintenance_plans', plano.id);
      return {
        mensagem: G.osDoPlano(r.numero, proxima),
        tipo: 'sucesso' as const,
        osId: r.osId,
        numero: r.numero,
        proximaData: proxima,
      };
    },
  );

  app.delete(
    '/preventivas/:id',
    { config: { perm: comView('manutencao:maintenance.delete') }, schema: { params: ParamId } },
    async (req, reply) => {
      const [r] = await db.delete(mp).where(and(eq(mp.id, req.params.id), eq(mp.hospitalId, unidadeDa(req))));
      if (r.affectedRows === 0) return recusar(reply, G.planoNaoEncontrado, undefined, 404);
      await autenticado(req).auditar('delete', 'maintenance_plans', req.params.id);
      return { mensagem: G.planoRemovido, tipo: 'sucesso' as const };
    },
  );

  app.get(
    '/preventivas/:id/historico',
    {
      config: { perm: 'manutencao:maintenance.view' },
      schema: { params: ParamId, response: { 200: Manutencao.HistoricoPlanoResposta } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const [plano] = await db
        .select({ equipamentoId: mp.equipmentId })
        .from(mp)
        .where(and(eq(mp.id, req.params.id), eq(mp.hospitalId, hid)))
        .limit(1);
      if (!plano) return recusar(reply, G.planoNaoEncontrado, undefined, 404);
      if (!plano.equipamentoId) return { itens: [] };
      const so = manServiceOrders;
      const itens = await db
        .select({
          numero: so.osNumber,
          titulo: so.title,
          status: so.status,
          criadaEm: so.createdAt,
          concluidaEm: so.completedAt,
        })
        .from(so)
        .where(
          and(eq(so.hospitalId, hid), eq(so.equipmentId, plano.equipamentoId), eq(so.type, 'preventive')),
        )
        .orderBy(desc(so.createdAt), desc(so.id))
        .limit(LG.historico);
      return { itens: itens.map((i) => ({ ...i, status: i.status ?? '' })) };
    },
  );

  // ===================================================== CALIBRAÇÃO (MA226-MA234)
  const ca = manEquipmentCalibrations;
  /** As colunas da linha da calibração (lista e edição); as observações só na edição (seg1-02). */
  const colunasCalibracao = {
    id: ca.id,
    equipamentoId: ca.equipmentId,
    equipamento: manEquipment.name,
    equipamentoCodigo: manEquipment.code,
    dataCalibracao: ca.calibrationDate,
    proximaData: ca.nextDate,
    resultado: ca.result,
    orgao: ca.responsibleBody,
    responsavel: ca.responsiblePerson,
    custo: ca.cost,
    certificado: ca.certificatePath,
  };
  function linhaDeCalibracao<
    T extends { certificado: string | null; custo: string | null; proximaData: string },
  >({ certificado, custo, ...i }: T, hoje: string) {
    return {
      ...i,
      custo: decimal(custo),
      situacao: situacaoCalibracao(i.proximaData, hoje),
      temCertificado: Boolean(certificado),
    };
  }

  app.get(
    '/calibracoes',
    {
      config: { perm: 'manutencao:calibration.view' },
      schema: {
        querystring: Manutencao.FiltroCalibracoes,
        response: { 200: Manutencao.ListaCalibracoesResposta },
      },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const hoje = hojeSaoPaulo();
      const conds: (SQL | undefined)[] = [eq(ca.hospitalId, hid)];
      if (req.query.equipamento && req.query.equipamento > 0)
        conds.push(eq(ca.equipmentId, req.query.equipamento));
      conds.push(filtroSituacao(req.query.status));
      const onde = and(...conds)!;
      return listaComVaga(reply, async () => {
        // seg1-02/carga1-01 (DM114): as primeiras até os tetos de linhas e de bytes,
        // sem as observações (até 64 KB cada, lidas só na edição).
        const corte = await cortarLista(db, {
          tabela: sql`man_equipment_calibrations`,
          onde,
          ordem: sql`man_equipment_calibrations.next_date, man_equipment_calibrations.id`,
          bytes: sql`COALESCE(LENGTH(man_equipment_calibrations.responsible_body), 0) + COALESCE(LENGTH(man_equipment_calibrations.responsible_person), 0) + ${FOLGA_LINHA}`,
        });
        const itens =
          corte.ids.length === 0
            ? []
            : naOrdem(
                corte.ids,
                await db
                  .select(colunasCalibracao)
                  .from(ca)
                  .innerJoin(manEquipment, eq(manEquipment.id, ca.equipmentId))
                  .where(inArray(ca.id, corte.ids)),
              );
        const [k] = linhas<{ vencidas: string | null; vencem: string | null; total: number }>(
          await db.execute(sql`
          SELECT SUM(CASE WHEN c.next_date < CURDATE() THEN 1 ELSE 0 END) AS vencidas,
                 SUM(CASE WHEN c.next_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 30 DAY) THEN 1 ELSE 0 END) AS vencem,
                 COUNT(*) AS total
          FROM (SELECT equipment_id, MAX(next_date) AS next_date FROM man_equipment_calibrations
                WHERE hospital_id = ${hid} GROUP BY equipment_id) c`),
        );
        return {
          itens: itens.map((i) => linhaDeCalibracao(i, hoje)),
          cartoes: {
            vencidas: Number(k?.vencidas ?? 0),
            vencemEm30Dias: Number(k?.vencem ?? 0),
            equipamentosComHistorico: Number(k?.total ?? 0),
          },
          total: corte.total,
          cortada: corte.cortada,
        };
      });
    },
  );

  /** A calibração aberta na edição, com as observações (seg1-02: fora da lista). */
  app.get(
    '/calibracoes/:id',
    {
      config: { perm: 'manutencao:calibration.view' },
      schema: { params: ParamId, response: { 200: Manutencao.DetalheCalibracaoResposta } },
    },
    async (req, reply) => {
      const [c] = await db
        .select({ ...colunasCalibracao, observacoes: ca.observations })
        .from(ca)
        .innerJoin(manEquipment, eq(manEquipment.id, ca.equipmentId))
        .where(and(eq(ca.id, req.params.id), eq(ca.hospitalId, unidadeDa(req))))
        .limit(1);
      if (!c) return recusar(reply, G.calibracaoNaoEncontrada, undefined, 404);
      return { calibracao: linhaDeCalibracao(c, hojeSaoPaulo()) };
    },
  );

  app.get(
    '/calibracoes/opcoes',
    {
      config: { perm: 'manutencao:calibration.view' },
      schema: { response: { 200: Manutencao.OpcoesCalibracao } },
    },
    async (req) => {
      const eqs = await db
        .select({ id: manEquipment.id, nome: manEquipment.name, codigo: manEquipment.code })
        .from(manEquipment)
        .where(eq(manEquipment.hospitalId, unidadeDa(req)))
        .orderBy(asc(manEquipment.name), asc(manEquipment.id));
      return {
        equipamentos: eqs.map((e) => ({ id: e.id, rotulo: e.codigo ? `${e.nome} (${e.codigo})` : e.nome })),
      };
    },
  );

  const CAMPOS_CALIBRACAO = [
    'equipamentoId',
    'dataCalibracao',
    'proximaData',
    'orgao',
    'responsavel',
    'resultado',
    'custo',
    'observacoes',
  ];

  /** Registrar (id null) ou editar a calibração (MA229-MA231), com as checagens na ordem do PHP. */
  async function gravarCalibracao(req: FastifyRequest, reply: FastifyReply, id: number | null) {
    const hid = unidadeDa(req);
    const lido = await lerComArquivo(
      req,
      reply,
      CAMPOS_CALIBRACAO,
      Manutencao.CAMPO_CERTIFICADO,
      SUBPASTAS_GESTAO.certificado,
    );
    if ('resposta' in lido) return lido.resposta;
    const { form } = lido;
    const descartar = () => apagarSemErro(form.arquivo?.temporario);
    const p = Manutencao.CalibracaoEntrada.safeParse(form.corpoJson ?? form.campos);
    if (!p.success) {
      await descartar();
      return recusar(reply, M.dadosInvalidos);
    }
    const d = p.data;
    let erro: [string, string?, number?] | null = null;
    if (!d.equipamentoId || d.equipamentoId <= 0 || d.dataCalibracao === '' || d.proximaData === '')
      erro = [G.calibracaoObrigatorios];
    else if (!dataDigitadaValida(d.dataCalibracao) || !dataDigitadaValida(d.proximaData))
      erro = [G.calibracaoDataInvalida];
    else if (!(await equipamentoDaUnidade(hid, d.equipamentoId)))
      erro = [G.equipamentoInvalido, 'equipamentoId'];
    else {
      const teto = primeiroTeto([
        [d.orgao, C.orgaoCalibracao, 'O órgão'],
        [d.responsavel, C.responsavelCalibracao, 'O responsável'],
      ]);
      if (teto) erro = [teto];
      else if (!Number.isFinite(d.custo) || Math.abs(d.custo) > C.custoMax)
        erro = [G.custoForaDaFaixa, 'custo'];
      else if (d.observacoes !== null && bytesUtf8(d.observacoes) > C.textoBytes)
        erro = [M.textoLongo('As observações'), 'observacoes'];
    }
    if (!erro && id !== null) {
      const [ex] = await db
        .select({ id: ca.id })
        .from(ca)
        .where(and(eq(ca.id, id), eq(ca.hospitalId, hid)))
        .limit(1);
      if (!ex) erro = [G.calibracaoNaoEncontrada, undefined, 404];
    }
    if (erro) {
      await descartar();
      return recusar(reply, erro[0], erro[1], erro[2] ?? 422);
    }
    let certificado: { token: string; caminho: string } | null = null;
    // Um certificado acima do teto chega descartado pelo leitor: recusado como o uploadFile
    // do PHP (M/pages/calibration.php:60-64), sem gravar a calibração sem ele.
    if (form.descartado) return recusar(reply, G.certificadoFalhou, 'certificado');
    if (form.arquivo) {
      certificado = await gravarArquivoGestao(config, form.arquivo, SUBPASTAS_GESTAO.certificado);
      if (!certificado) return recusar(reply, G.certificadoFalhou, 'certificado');
    }
    const valores = {
      equipmentId: d.equipamentoId!,
      calibrationDate: d.dataCalibracao,
      nextDate: d.proximaData,
      responsibleBody: d.orgao,
      responsiblePerson: d.responsavel,
      result: d.resultado,
      observations: d.observacoes,
      cost: d.custo.toFixed(2),
    };
    try {
      if (id === null) {
        const [r] = await db.insert(ca).values({
          ...valores,
          hospitalId: hid,
          certificatePath: certificado?.token ?? null,
          createdBy: autenticado(req).usuario.id,
        });
        await autenticado(req).auditar('create', 'equipment_calibrations', r.insertId);
        return { mensagem: G.calibracaoRegistrada, tipo: 'sucesso' as const, id: r.insertId };
      }
      // Sem arquivo novo, o certificado atual fica (MA230); o substituído fica no disco (PDM108).
      await db
        .update(ca)
        .set(certificado ? { ...valores, certificatePath: certificado.token } : valores)
        .where(and(eq(ca.id, id), eq(ca.hospitalId, hid)));
      await autenticado(req).auditar('update', 'equipment_calibrations', id);
      return { mensagem: G.calibracaoAtualizada, tipo: 'sucesso' as const, id };
    } catch {
      // XM112: o arquivo recém-enviado não fica órfão.
      if (certificado) await apagarSemErro(certificado.caminho);
      return falhar(reply, 500, 'erro', G.calibracaoErro);
    }
  }

  app.post(
    '/calibracoes',
    { config: { perm: comView('manutencao:calibration.create') }, onRequest: conferirTamanho },
    async (req, reply) => gravarCalibracao(req, reply, null),
  );
  app.post(
    '/calibracoes/:id',
    {
      config: { perm: comView('manutencao:calibration.edit') },
      onRequest: conferirTamanho,
      schema: { params: ParamId },
    },
    async (req, reply) => gravarCalibracao(req, reply, req.params.id),
  );

  app.delete(
    '/calibracoes/:id',
    { config: { perm: comView('manutencao:calibration.delete') }, schema: { params: ParamId } },
    async (req, reply) => {
      const [r] = await db.delete(ca).where(and(eq(ca.id, req.params.id), eq(ca.hospitalId, unidadeDa(req))));
      if (r.affectedRows === 0) return recusar(reply, G.calibracaoNaoEncontrada, undefined, 404);
      await autenticado(req).auditar('delete', 'equipment_calibrations', req.params.id);
      return { mensagem: G.calibracaoRemovida, tipo: 'sucesso' as const };
    },
  );

  app.get(
    '/calibracoes/equipamento/:id',
    {
      config: { perm: 'manutencao:calibration.view' },
      schema: { params: ParamIdEquip, response: { 200: Manutencao.HistoricoCalibracaoResposta } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const e = await equipamentoDaUnidade(hid, req.params.id);
      if (!e) return recusar(reply, G.equipamentoInvalido, undefined, 404);
      const itens = await db
        .select({
          dataCalibracao: ca.calibrationDate,
          proximaData: ca.nextDate,
          resultado: ca.result,
          orgao: ca.responsibleBody,
          responsavel: ca.responsiblePerson,
          custo: ca.cost,
        })
        .from(ca)
        .where(and(eq(ca.equipmentId, e.id), eq(ca.hospitalId, hid)))
        .orderBy(desc(ca.calibrationDate), desc(ca.id))
        .limit(LG.historico);
      return { equipamento: e, itens: itens.map((i) => ({ ...i, custo: decimal(i.custo) })) };
    },
  );

  app.get(
    '/calibracoes/:id/certificado',
    {
      config: { perm: 'manutencao:calibration.view', voltaSemSessao: () => '/manutencao/calibracao' },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const [c] = await db
        .select({ arquivo: ca.certificatePath })
        .from(ca)
        .where(and(eq(ca.id, req.params.id), eq(ca.hospitalId, unidadeDa(req))))
        .limit(1);
      if (!c) return recusar(reply, G.calibracaoNaoEncontrada, undefined, 404);
      return servirArquivoGestao(
        reply,
        config,
        c.arquivo,
        SUBPASTAS_GESTAO.certificado,
        G.arquivoIndisponivel,
      );
    },
  );

  // ------------------------------------------------ exportação de calibrações (MA263)
  const COLUNAS_CALIBRACAO = [
    'Equipamento',
    'Identificação',
    'Cód. patrimonial',
    'Data',
    'Próxima',
    'Resultado',
    'Órgão',
    'Responsável',
    'Custo',
    'Observações',
  ];
  async function exportarCalibracoes(req: FastifyRequest, reply: FastifyReply, formato: 'csv' | 'print') {
    const hid = unidadeDa(req);
    const status = Manutencao.ConsultaExportacaoCalibracoes.parse(req.query).status;
    const onde = and(eq(ca.hospitalId, hid), filtroSituacao(status));
    const teto = config.MAN_CSV_MAX_LINHAS;
    // seg1-02 / carga2-01 (XM131) / vc-carga-01: o teto de bytes conta o texto como sai no
    // arquivo (escapado). Primeiro a soma crua no banco: se nem sem escape cabe, 413 sem ler.
    const textos = [
      manEquipment.name,
      manEquipment.assetCode,
      manEquipment.code,
      ca.responsibleBody,
      ca.responsiblePerson,
      ca.observations,
    ];
    const porLinha = bytesFixosPorLinha(textos.length, formato, FOLGA_LINHA);
    const [c] = await db
      .select({
        n: sql<number>`COUNT(*)`.mapWith(Number),
        crus: sql<number>`COALESCE(SUM(${bytesCrus(textos)}), 0)`.mapWith(Number),
      })
      .from(ca)
      .innerJoin(manEquipment, eq(manEquipment.id, ca.equipmentId))
      .where(onde);
    const n = c?.n ?? 0;
    if (n > teto) return falhar(reply, 413, 'grande', M.csvAcimaDoTeto(teto));
    const grandeDemais = () =>
      falhar(reply, 413, 'grande', G.exportacaoGrandeDemais(LG.exportacaoBytes / 1024 / 1024));
    if ((c?.crus ?? 0) + n * porLinha > LG.exportacaoBytes) return grandeDemais();
    const rows = await db
      .select({
        equipamento: manEquipment.name,
        codigo: manEquipment.code,
        asset: manEquipment.assetCode,
        data: ca.calibrationDate,
        proxima: ca.nextDate,
        resultado: ca.result,
        orgao: ca.responsibleBody,
        responsavel: ca.responsiblePerson,
        custo: ca.cost,
        obs: ca.observations,
      })
      .from(ca)
      .innerJoin(manEquipment, eq(manEquipment.id, ca.equipmentId))
      .where(onde)
      .orderBy(asc(ca.nextDate), asc(ca.id));
    // A soma crua coube: o escape é contado no JS sobre as mesmas linhas (vc-carga-01).
    if (
      await passaDoTetoNaSaida(
        rows,
        (r) => [r.equipamento, r.asset, r.codigo, r.orgao, r.responsavel, r.obs],
        formato,
        porLinha,
        LG.exportacaoBytes,
      )
    )
      return grandeDemais();
    const mapeadas = await mapearCedendo(rows, (r) => [
      r.equipamento,
      formatarCodigo(r.asset ?? ''),
      r.codigo ?? '',
      formatarDataPhp(r.data),
      formatarDataPhp(r.proxima),
      (ROTULOS_RESULTADO_CALIBRACAO as Record<string, string>)[r.resultado] ?? r.resultado,
      r.orgao ?? '',
      r.responsavel ?? '',
      `R$ ${numeroBr(decimal(r.custo))}`,
      r.obs ?? '',
    ]);
    await autenticado(req).auditar(
      'export',
      'equipment_calibrations',
      null,
      T.auditoriaExportacao(mapeadas.length, formato),
    );
    return enviarExportacao(
      req,
      reply,
      formato,
      'Histórico de Calibrações',
      'calibracoes',
      COLUNAS_CALIBRACAO,
      mapeadas,
    );
  }

  async function enviarExportacao(
    req: FastifyRequest,
    reply: FastifyReply,
    formato: 'csv' | 'print',
    titulo: string,
    prefixo: string,
    colunas: string[],
    mapeadas: string[][],
  ) {
    if (formato === 'print') {
      const nonce = novoNonce();
      return reply
        .type('text/html; charset=utf-8')
        .header('content-security-policy', cspDaImpressao(nonce))
        .header('cache-control', 'no-store')
        .send(
          Readable.from(
            pedacosDaImpressao({
              titulo,
              organizacao: await nomeDaOrganizacao(req),
              geradoEm: formatarDataPhp(agoraSaoPaulo(), 'd/m/Y H:i'),
              colunas,
              linhas: mapeadas,
              nonce,
            }),
          ),
        );
    }
    return reply
      .type('text/csv; charset=UTF-8')
      .header('content-disposition', `attachment; filename="${prefixo}_${carimboSaoPaulo()}.csv"`)
      .header('cache-control', 'no-store')
      .send(Readable.from(pedacosDoCsv(colunas, mapeadas)));
  }

  const permExpCalib = { todas: ['manutencao:export.view', 'manutencao:calibration.view'] } as const;
  app.get(
    '/calibracoes/csv',
    { config: { perm: permExpCalib, voltaSemSessao: () => '/manutencao/calibracao' } },
    (req, reply) => carga.comVaga(req, reply, () => exportarCalibracoes(req, reply, 'csv')),
  );
  app.get(
    '/calibracoes/impressao',
    { config: { perm: permExpCalib, voltaSemSessao: () => '/manutencao/calibracao' } },
    (req, reply) => carga.comVaga(req, reply, () => exportarCalibracoes(req, reply, 'print')),
  );

  // ===================================================== ESTOQUE (MA237-MA242)
  const pa = manParts;
  const colunasPeca = {
    id: pa.id,
    codigo: pa.code,
    nome: pa.name,
    quantidade: pa.quantity,
    minimo: pa.minQuantity,
    unidade: pa.unit,
    custoUnitario: pa.unitCost,
    status: pa.status,
  };
  app.get(
    '/estoque',
    {
      config: { perm: 'manutencao:stock.view' },
      schema: { querystring: Manutencao.FiltroEstoque, response: { 200: Manutencao.ListaEstoqueResposta } },
    },
    async (req) => {
      const f = req.query;
      const conds: (SQL | undefined)[] = [eq(pa.hospitalId, unidadeDa(req))];
      if (f.busca !== '') {
        const l = likeContendo(f.busca);
        conds.push(or(like(pa.name, l), like(pa.code, l)));
      }
      if (f.saldo === 'low') conds.push(lte(pa.quantity, pa.minQuantity));
      else if (f.saldo === 'ok') conds.push(gt(pa.quantity, pa.minQuantity));
      const onde = and(...conds);
      const [c] = await db
        .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
        .from(pa)
        .where(onde);
      const pg = paginar(c?.n ?? 0, f.pagina);
      const itens = await db
        .select(colunasPeca)
        .from(pa)
        .where(onde)
        .orderBy(asc(pa.name), asc(pa.id))
        .limit(pg.porPagina)
        .offset(pg.deslocamento);
      return {
        itens: itens.map((i) => ({ ...i, custoUnitario: decimal(i.custoUnitario) })),
        paginacao: { total: pg.total, pagina: pg.pagina, paginas: pg.paginas, porPagina: pg.porPagina },
      };
    },
  );

  app.get(
    '/estoque/:id',
    {
      config: { perm: 'manutencao:stock.view' },
      schema: { params: ParamId, response: { 200: Manutencao.PecaDetalhe } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const [p] = await db
        .select({
          ...colunasPeca,
          fornecedor: pa.supplier,
          localizacao: pa.location,
          descricao: pa.description,
        })
        .from(pa)
        .where(and(eq(pa.id, req.params.id), eq(pa.hospitalId, hid)))
        .limit(1);
      if (!p) return recusar(reply, G.pecaNaoEncontrada, undefined, 404);
      const sm = manStockMovements;
      const movs = await db
        .select({
          tipo: sm.type,
          quantidade: sm.quantity,
          motivo: sm.reason,
          usuario: users.name,
          em: sm.createdAt,
        })
        .from(sm)
        .leftJoin(users, eq(users.id, sm.createdBy))
        .where(and(eq(sm.partId, p.id), eq(sm.hospitalId, hid)))
        .orderBy(desc(sm.createdAt), desc(sm.id))
        .limit(LG.historico);
      return { peca: { ...p, custoUnitario: decimal(p.custoUnitario) }, movimentacoes: movs };
    },
  );

  function tetosDaPeca(d: {
    nome: string;
    codigo: string | null;
    unidade: string;
    custoUnitario: number;
    minimo: number;
    fornecedor: string | null;
    localizacao: string | null;
    descricao: string | null;
  }): string | null {
    const t = primeiroTeto([
      [d.nome, C.nomePeca, 'O nome'],
      [d.codigo, C.codigoPeca, 'O código'],
      [d.unidade, C.unidadePeca, 'A unidade'],
      [d.fornecedor, C.fornecedor, 'O fornecedor'],
      [d.localizacao, C.localizacao, 'A localização'],
    ]);
    if (t) return t;
    if (d.custoUnitario > C.custoMax || !Number.isFinite(d.custoUnitario)) return G.custoForaDaFaixa;
    if (d.minimo > C.quantidadeMax) return G.quantidadeForaDaFaixa;
    if (d.descricao !== null && bytesUtf8(d.descricao) > C.textoBytes) return M.textoLongo('A descrição');
    return null;
  }

  app.post(
    '/estoque',
    {
      config: { perm: comView('manutencao:stock.create') },
      schema: { body: Manutencao.PecaEntrada, response: { 200: Manutencao.GravacaoPecaResposta } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const d = req.body;
      if (d.nome === '') return recusar(reply, G.pecaNomeObrigatorio, 'nome');
      const teto = tetosDaPeca(d) ?? (d.quantidade > C.quantidadeMax ? G.quantidadeForaDaFaixa : null);
      if (teto) return recusar(reply, teto);
      const quem = autenticado(req).usuario.id;
      // XM107: a peça e a movimentação "Estoque inicial" numa transação só (PDM105).
      const id = await db.transaction(async (tx) => {
        const [r] = await tx.insert(pa).values({
          hospitalId: hid,
          code: d.codigo,
          name: d.nome,
          description: d.descricao,
          unit: d.unidade,
          quantity: d.quantidade,
          minQuantity: d.minimo,
          unitCost: d.custoUnitario.toFixed(2),
          supplier: d.fornecedor,
          location: d.localizacao,
        });
        if (d.quantidade > 0) {
          await tx.insert(manStockMovements).values({
            hospitalId: hid,
            partId: r.insertId,
            type: 'entry',
            quantity: d.quantidade,
            reason: 'Estoque inicial',
            createdBy: quem,
          });
        }
        return r.insertId;
      });
      await autenticado(req).auditar('create', 'parts', id);
      return { mensagem: G.pecaAdicionada, tipo: 'sucesso' as const, id };
    },
  );

  app.put(
    '/estoque/:id',
    {
      config: { perm: comView('manutencao:stock.edit') },
      schema: { params: ParamId, body: Manutencao.PecaEdicaoEntrada },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const d = req.body;
      if (d.nome === '') return recusar(reply, G.nomeObrigatorio, 'nome');
      const teto = tetosDaPeca(d);
      if (teto) return recusar(reply, teto);
      const [ex] = await db
        .select({ id: pa.id })
        .from(pa)
        .where(and(eq(pa.id, req.params.id), eq(pa.hospitalId, hid)))
        .limit(1);
      if (!ex) return recusar(reply, G.pecaNaoEncontrada, undefined, 404);
      await db
        .update(pa)
        .set({
          code: d.codigo,
          name: d.nome,
          description: d.descricao,
          unit: d.unidade,
          minQuantity: d.minimo,
          unitCost: d.custoUnitario.toFixed(2),
          supplier: d.fornecedor,
          location: d.localizacao,
          status: d.status,
        })
        .where(and(eq(pa.id, req.params.id), eq(pa.hospitalId, hid)));
      await autenticado(req).auditar('update', 'parts', req.params.id);
      return { mensagem: G.pecaAtualizada, tipo: 'sucesso' as const };
    },
  );

  app.post(
    '/estoque/:id/movimentacoes',
    {
      config: { perm: comView('manutencao:stock.create') },
      schema: { params: ParamId, body: Manutencao.MovimentacaoEntrada },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const d = req.body;
      if (!(Manutencao.TipoMovimentacao.options as readonly string[]).includes(d.tipo))
        return recusar(reply, G.movimentacaoInvalida, 'tipo');
      const tipo = d.tipo as Manutencao.TipoMovimentacao;
      if (d.quantidade > C.quantidadeMax) return recusar(reply, G.quantidadeForaDaFaixa, 'quantidade');
      const teto = primeiroTeto([[d.motivo, C.motivoMovimentacao, 'O motivo']]);
      if (teto) return recusar(reply, teto, 'motivo');
      const quem = autenticado(req).usuario.id;
      // XM105: a peça tem de ser da unidade (o PHP não conferia, PDM102).
      const r = await db.transaction(async (tx) => {
        const [p] = await tx
          .select({ q: pa.quantity })
          .from(pa)
          .where(and(eq(pa.id, req.params.id), eq(pa.hospitalId, hid)))
          .for('update');
        if (!p) return 'nao' as const;
        if (tipo === 'entry' && p.q + d.quantidade > C.quantidadeMax) return 'teto' as const;
        await tx.insert(manStockMovements).values({
          hospitalId: hid,
          partId: req.params.id,
          type: tipo,
          quantity: d.quantidade,
          reason: d.motivo,
          createdBy: quem,
        });
        const novo =
          tipo === 'entry'
            ? sql`${pa.quantity} + ${d.quantidade}`
            : tipo === 'exit'
              ? sql`GREATEST(0, ${pa.quantity} - ${d.quantidade})`
              : sql`${d.quantidade}`;
        await tx
          .update(pa)
          .set({ quantity: novo })
          .where(and(eq(pa.id, req.params.id), eq(pa.hospitalId, hid)));
        return 'ok' as const;
      });
      if (r === 'nao') return recusar(reply, G.pecaNaoEncontrada, undefined, 404);
      if (r === 'teto') return recusar(reply, G.quantidadeForaDaFaixa, 'quantidade');
      await autenticado(req).auditar('stock_movement', 'parts', req.params.id, `${tipo}: ${d.quantidade}`);
      return { mensagem: G.movimentacaoRegistrada, tipo: 'sucesso' as const };
    },
  );

  app.delete(
    '/estoque/:id',
    { config: { perm: comView('manutencao:stock.delete') }, schema: { params: ParamId } },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const [ex] = await db
        .select({ id: pa.id })
        .from(pa)
        .where(and(eq(pa.id, req.params.id), eq(pa.hospitalId, hid)))
        .limit(1);
      if (!ex) return recusar(reply, G.pecaNaoEncontrada, undefined, 404);
      const [u] = await db
        .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
        .from(manOsParts)
        .where(eq(manOsParts.partId, req.params.id));
      if ((u?.n ?? 0) > 0) return recusar(reply, G.pecaUsadaEmOs);
      await db.transaction(async (tx) => {
        await tx
          .delete(manStockMovements)
          .where(and(eq(manStockMovements.partId, req.params.id), eq(manStockMovements.hospitalId, hid)));
        await tx.delete(pa).where(and(eq(pa.id, req.params.id), eq(pa.hospitalId, hid)));
      });
      await autenticado(req).auditar('delete', 'parts', req.params.id);
      return { mensagem: G.pecaRemovida, tipo: 'sucesso' as const };
    },
  );

  // ===================================================== TÉCNICOS (MA243-MA245)
  const te = manTechnicians;
  app.get(
    '/tecnicos',
    {
      config: { perm: 'manutencao:technicians.view' },
      schema: { response: { 200: Manutencao.ListaTecnicosResposta } },
    },
    async (req) => ({
      itens: await db
        .select({
          id: te.id,
          nome: te.name,
          especialidade: te.specialty,
          telefone: te.phone,
          email: te.email,
          crea: te.crea,
          status: te.status,
        })
        .from(te)
        .where(eq(te.hospitalId, unidadeDa(req)))
        .orderBy(asc(te.name), asc(te.id)),
    }),
  );

  const tetosTecnico = (d: Manutencao.TecnicoEntrada & Record<string, unknown>) =>
    primeiroTeto([
      [d.nome as string, C.nomeTecnico, 'O nome'],
      [(d.especialidade as string | null) ?? null, C.especialidade, 'A especialidade'],
      [(d.telefone as string | null) ?? null, C.telefone, 'O telefone'],
      [(d.email as string | null) ?? null, C.emailTecnico, 'O e-mail'],
      [(d.crea as string | null) ?? null, C.crea, 'O CREA'],
    ]);

  app.post(
    '/tecnicos',
    {
      config: { perm: comView('manutencao:technicians.create') },
      schema: { body: Manutencao.TecnicoEntrada },
    },
    async (req, reply) => {
      const d = req.body;
      if (d.nome === '') return recusar(reply, G.nomeObrigatorio, 'nome');
      const teto = tetosTecnico(d);
      if (teto) return recusar(reply, teto);
      const [r] = await db.insert(te).values({
        hospitalId: unidadeDa(req),
        name: d.nome,
        specialty: d.especialidade,
        phone: d.telefone,
        email: d.email,
        crea: d.crea,
        status: 'available',
      });
      await autenticado(req).auditar('create', 'technicians', r.insertId);
      return { mensagem: G.tecnicoAdicionado, tipo: 'sucesso' as const, id: r.insertId };
    },
  );

  app.put(
    '/tecnicos/:id',
    {
      config: { perm: comView('manutencao:technicians.edit') },
      schema: { params: ParamId, body: Manutencao.TecnicoEdicaoEntrada },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const d = req.body;
      if (d.nome === '') return recusar(reply, G.nomeObrigatorio, 'nome');
      const teto = tetosTecnico(d);
      if (teto) return recusar(reply, teto);
      const [ex] = await db
        .select({ id: te.id })
        .from(te)
        .where(and(eq(te.id, req.params.id), eq(te.hospitalId, hid)))
        .limit(1);
      if (!ex) return recusar(reply, G.tecnicoNaoEncontrado, undefined, 404);
      await db
        .update(te)
        .set({
          name: d.nome,
          specialty: d.especialidade,
          phone: d.telefone,
          email: d.email,
          crea: d.crea,
          status: d.status,
        })
        .where(and(eq(te.id, req.params.id), eq(te.hospitalId, hid)));
      await autenticado(req).auditar('update', 'technicians', req.params.id);
      return { mensagem: G.tecnicoAtualizado, tipo: 'sucesso' as const };
    },
  );

  app.delete(
    '/tecnicos/:id',
    { config: { perm: comView('manutencao:technicians.delete') }, schema: { params: ParamId } },
    async (req, reply) => {
      const [r] = await db.delete(te).where(and(eq(te.id, req.params.id), eq(te.hospitalId, unidadeDa(req))));
      if (r.affectedRows === 0) return recusar(reply, G.tecnicoNaoEncontrado, undefined, 404);
      await autenticado(req).auditar('delete', 'technicians', req.params.id);
      return { mensagem: G.tecnicoRemovido, tipo: 'sucesso' as const };
    },
  );

  // ===================================================== LIMPEZA (MA246-MA252)
  const cs = manCleaningSchedules;
  const ce = manCleaningExecutions;

  async function setoresAtivos(hid: number) {
    const s = await db
      .select({ id: manSectors.id, rotulo: manSectors.name, status: manSectors.status })
      .from(manSectors)
      .where(eq(manSectors.hospitalId, hid))
      .orderBy(asc(manSectors.name), asc(manSectors.id));
    return {
      ativos: s.filter((x) => x.status === 'active').map(({ id, rotulo }) => ({ id, rotulo })),
      inativos: s
        .filter((x) => x.status !== 'active')
        .map(({ id, rotulo }) => ({ id, rotulo, ativo: false })),
    };
  }

  app.get(
    '/limpeza/checklists',
    {
      config: { perm: 'manutencao:cleaning.view' },
      schema: { response: { 200: Manutencao.ListaChecklistsResposta } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      return listaComVaga(reply, async () => {
        // seg1-02 (DM114): itens e instruções vão inteiros (a execução usa os dois), até os tetos.
        const corte = await cortarLista(db, {
          tabela: sql`man_cleaning_schedules`,
          onde: sql`man_cleaning_schedules.hospital_id = ${hid}`,
          ordem: sql`man_cleaning_schedules.title, man_cleaning_schedules.id`,
          bytes: sql`LENGTH(man_cleaning_schedules.title) + COALESCE(LENGTH(man_cleaning_schedules.checklist_items), 0) + COALESCE(LENGTH(man_cleaning_schedules.instructions), 0) + ${FOLGA_LINHA}`,
        });
        const itens =
          corte.ids.length === 0
            ? []
            : naOrdem(
                corte.ids,
                await db
                  .select({
                    id: cs.id,
                    titulo: cs.title,
                    setorId: cs.sectorId,
                    setor: manSectors.name,
                    tipo: cs.type,
                    frequencia: cs.frequency,
                    json: cs.checklistItems,
                    instrucoes: cs.instructions,
                    status: cs.status,
                  })
                  .from(cs)
                  .leftJoin(manSectors, eq(manSectors.id, cs.sectorId))
                  .where(inArray(cs.id, corte.ids)),
              );
        const { ativos, inativos } = await setoresAtivos(hid);
        // U7 (MA252): o setor atual inativo de um checklist entra marcado na edição.
        const emUso = new Set(itens.map((i) => i.setorId));
        return {
          itens: itens.map(({ json, ...i }) => ({ ...i, itens: Manutencao.lerListaDeTextos(json) })),
          total: corte.total,
          cortada: corte.cortada,
          setores: ativos,
          setoresInativos: inativos.filter((s) => emUso.has(s.id)),
        };
      });
    },
  );

  async function gravarChecklist(
    req: FastifyRequest<{ Body: Manutencao.ChecklistColetado }>,
    reply: FastifyReply,
    id: number | null,
  ) {
    const hid = unidadeDa(req);
    const d = req.body;
    if (d.titulo === '' || d.itens.length === 0) return recusar(reply, G.checklistObrigatorios);
    if (tamanho(d.titulo) > C.tituloChecklist)
      return recusar(reply, G.textoCurtoLongo('O título', C.tituloChecklist), 'titulo');
    const json = Manutencao.jsonComoPhp(d.itens);
    if (bytesUtf8(json) > C.textoBytes) return recusar(reply, M.textoLongo('Os itens'), 'itens');
    // seg2-03 (XM129): a cópia que cada execução grava (DM107) tem de caber no checked_items.
    if (Manutencao.bytesDaCopiaDoChecklist(d.itens) > C.textoBytes)
      return recusar(reply, G.checklistGrandeDemais, 'itens');
    if (d.instrucoes !== null && bytesUtf8(d.instrucoes) > C.textoBytes)
      return recusar(reply, M.textoLongo('As instruções'), 'instrucoes');
    if (!(await setorDaUnidade(hid, d.setorId))) return recusar(reply, G.setorInvalido, 'setorId');
    const valores = {
      sectorId: d.setorId,
      title: d.titulo,
      type: d.tipo,
      frequency: d.frequencia,
      checklistItems: json,
      instructions: d.instrucoes,
    };
    if (id === null) {
      const [r] = await db.insert(cs).values({ ...valores, hospitalId: hid, status: 'active' });
      await autenticado(req).auditar('create', 'cleaning_schedules', r.insertId);
      return { mensagem: G.checklistCriado, tipo: 'sucesso' as const, id: r.insertId };
    }
    const [ex] = await db
      .select({ id: cs.id })
      .from(cs)
      .where(and(eq(cs.id, id), eq(cs.hospitalId, hid)))
      .limit(1);
    if (!ex) return recusar(reply, G.checklistNaoEncontrado, undefined, 404);
    await db
      .update(cs)
      .set(valores)
      .where(and(eq(cs.id, id), eq(cs.hospitalId, hid)));
    await autenticado(req).auditar('update', 'cleaning_schedules', id);
    return { mensagem: G.checklistAtualizado, tipo: 'sucesso' as const, id };
  }

  app.post(
    '/limpeza/checklists',
    {
      config: { perm: comView('manutencao:cleaning.create') },
      schema: { body: Manutencao.ChecklistEntrada },
    },
    async (req, reply) => gravarChecklist(req, reply, null),
  );
  app.put(
    '/limpeza/checklists/:id',
    {
      config: { perm: comView('manutencao:cleaning.edit') },
      schema: { params: ParamId, body: Manutencao.ChecklistEntrada },
    },
    async (req, reply) => gravarChecklist(req, reply, req.params.id),
  );
  app.delete(
    '/limpeza/checklists/:id',
    { config: { perm: comView('manutencao:cleaning.delete') }, schema: { params: ParamId } },
    async (req, reply) => {
      const [r] = await db.delete(cs).where(and(eq(cs.id, req.params.id), eq(cs.hospitalId, unidadeDa(req))));
      if (r.affectedRows === 0) return recusar(reply, G.checklistNaoEncontrado, undefined, 404);
      await autenticado(req).auditar('delete', 'cleaning_schedules', req.params.id);
      return { mensagem: G.checklistRemovido, tipo: 'sucesso' as const };
    },
  );

  const colunasExecucao = {
    id: ce.id,
    executadaEm: ce.executedAt,
    setor: manSectors.name,
    tipo: ce.type,
    checklist: cs.title,
    responsavel: ce.executedByName,
    conformidade: ce.compliancePct,
    foto: ce.photoPath,
    // XM118: só a marca de que a assinatura existe (o texto vem sob demanda).
    temAssinatura: sql<number>`(${ce.signatureData} IS NOT NULL)`.mapWith(Number),
  };
  const linhaExecucao = ({
    foto,
    temAssinatura,
    ...r
  }: { foto: string | null; temAssinatura: number } & Record<string, unknown>) => ({
    ...r,
    temFoto: Boolean(foto),
    temAssinatura: temAssinatura === 1,
  });

  app.get(
    '/limpeza/execucoes',
    {
      config: { perm: 'manutencao:cleaning.view' },
      schema: {
        querystring: Manutencao.FiltroExecucoesLimpeza,
        response: { 200: Manutencao.ListaExecucoesLimpezaResposta },
      },
    },
    async (req) => {
      const hid = unidadeDa(req);
      const f = req.query;
      const conds: (SQL | undefined)[] = [eq(ce.hospitalId, hid)];
      if (f.setor) conds.push(eq(ce.sectorId, f.setor));
      if (f.tipo) conds.push(eq(ce.type, f.tipo));
      if (f.de) conds.push(gte(ce.executedAt, `${f.de} 00:00:00`));
      if (f.ate) conds.push(lte(ce.executedAt, `${f.ate} 23:59:59`));
      const rows = await db
        .select(colunasExecucao)
        .from(ce)
        .leftJoin(manSectors, eq(manSectors.id, ce.sectorId))
        .leftJoin(cs, eq(cs.id, ce.scheduleId))
        .where(and(...conds))
        .orderBy(desc(ce.executedAt), desc(ce.id))
        .limit(LG.listaRecentes + 1);
      const [k] = linhas<{ total: number; media: string | null; cheias: string | null }>(
        await db.execute(sql`
          SELECT COUNT(*) AS total, AVG(compliance_pct) AS media,
                 SUM(CASE WHEN compliance_pct = 100 THEN 1 ELSE 0 END) AS cheias
          FROM man_cleaning_executions
          WHERE hospital_id = ${hid} AND executed_at >= DATE_SUB(NOW(), INTERVAL ${LG.janelaCartoesDias} DAY)`),
      );
      return {
        itens: rows
          .slice(0, LG.listaRecentes)
          .map((r) => linhaExecucao(r) as unknown as Manutencao.LinhaExecucaoLimpeza),
        cartoes: {
          execucoes: Number(k?.total ?? 0),
          conformidadeMedia: k?.media === null || k?.media === undefined ? null : arredondar(Number(k.media)),
          totalmenteConformes: Number(k?.cheias ?? 0),
        },
        cortada: rows.length > LG.listaRecentes,
        setores: (await setoresAtivos(hid)).ativos,
      };
    },
  );

  app.get(
    '/limpeza/execucoes/:id',
    {
      config: { perm: 'manutencao:cleaning.view' },
      schema: { params: ParamId, response: { 200: Manutencao.DetalheExecucaoLimpeza } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const [r] = await db
        .select({
          ...colunasExecucao,
          observacao: ce.observation,
          marcas: ce.checkedItems,
          itensAtuais: cs.checklistItems,
        })
        .from(ce)
        .leftJoin(manSectors, eq(manSectors.id, ce.sectorId))
        .leftJoin(cs, eq(cs.id, ce.scheduleId))
        .where(and(eq(ce.id, req.params.id), eq(ce.hospitalId, hid)))
        .limit(1);
      if (!r) return recusar(reply, G.execucaoNaoEncontrada, undefined, 404);
      const { marcas, itensAtuais, ...base } = r;
      const lidas = Manutencao.lerMarcacoesLimpeza(marcas);
      // DM109: as antigas (do PHP, sem cópia) usam os itens do checklist de hoje, com o aviso.
      const itens = lidas.itens ?? Manutencao.lerListaDeTextos(itensAtuais);
      return {
        execucao: linhaExecucao(base) as unknown as Manutencao.DetalheExecucaoLimpeza['execucao'],
        itens: itens.map((texto, i) => ({ texto, marcado: lidas.marcados[i] === 1 })),
        itensDeHoje: lidas.itens === null,
      };
    },
  );

  app.get(
    '/limpeza/execucoes/:id/assinatura',
    {
      config: { perm: 'manutencao:cleaning.view' },
      schema: { params: ParamId, response: { 200: Manutencao.AssinaturaPng } },
    },
    async (req, reply) => {
      const [r] = await db
        .select({ assinatura: ce.signatureData, responsavel: ce.executedByName, em: ce.executedAt })
        .from(ce)
        .where(and(eq(ce.id, req.params.id), eq(ce.hospitalId, unidadeDa(req))))
        .limit(1);
      if (!r || !r.assinatura) return recusar(reply, G.execucaoNaoEncontrada, undefined, 404);
      reply.header('cache-control', 'no-store');
      return { assinatura: r.assinatura, responsavel: r.responsavel, em: r.em };
    },
  );

  app.get(
    '/limpeza/execucoes/:id/foto',
    {
      config: { perm: 'manutencao:cleaning.view', voltaSemSessao: () => '/manutencao/limpeza' },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const [r] = await db
        .select({ foto: ce.photoPath })
        .from(ce)
        .where(and(eq(ce.id, req.params.id), eq(ce.hospitalId, unidadeDa(req))))
        .limit(1);
      if (!r) return recusar(reply, G.execucaoNaoEncontrada, undefined, 404);
      return servirArquivoGestao(reply, config, r.foto, SUBPASTAS_GESTAO.limpeza, G.arquivoIndisponivel);
    },
  );

  app.post(
    '/limpeza/execucoes',
    { config: { perm: comView('manutencao:cleaning.create') }, onRequest: conferirTamanho },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const lido = await lerComArquivo(
        req,
        reply,
        ['checklistId', 'setorId', 'tipo', 'responsavel', 'marcados', 'assinatura', 'observacao'],
        Manutencao.CAMPO_FOTO_GESTAO,
        SUBPASTAS_GESTAO.limpeza,
      );
      if ('resposta' in lido) return lido.resposta;
      const { form } = lido;
      const descartar = () => apagarSemErro(form.arquivo?.temporario);
      const p = Manutencao.ExecucaoLimpezaEntrada.safeParse({
        ...form.campos,
        marcados: campoDeLista(form, 'marcados'),
        assinatura: form.campos.assinatura ?? null,
      });
      if (!p.success) {
        await descartar();
        return recusar(reply, M.dadosInvalidos);
      }
      const d = p.data;
      let tipo = d.tipo;
      let setor = d.setorId;
      let itens: string[] = [];
      let checklist: number | null = null;
      if (d.checklistId) {
        const [t] = await db
          .select({ id: cs.id, tipo: cs.type, setor: cs.sectorId, json: cs.checklistItems })
          .from(cs)
          .where(and(eq(cs.id, d.checklistId), eq(cs.hospitalId, hid)))
          .limit(1);
        // XM105: checklist de outra unidade ou inexistente (o PHP gravava e dava erro de chave, PDM110).
        if (!t) {
          await descartar();
          return recusar(reply, G.checklistNaoEncontrado, 'checklistId');
        }
        checklist = t.id;
        itens = Manutencao.lerListaDeTextos(t.json);
        setor = setor ?? t.setor;
        tipo = t.tipo;
      }
      let erro: [string, string] | null = null;
      if (d.responsavel === '') erro = [G.responsavelObrigatorio, 'responsavel'];
      else if (tamanho(d.responsavel) > C.responsavelLimpeza)
        erro = [G.textoCurtoLongo('O nome do responsável', C.responsavelLimpeza), 'responsavel'];
      else if (d.observacao !== null && bytesUtf8(d.observacao) > C.textoBytes)
        erro = [M.textoLongo('A observação'), 'observacao'];
      else if (!(await setorDaUnidade(hid, setor))) erro = [G.setorInvalido, 'setorId'];
      if (erro) {
        await descartar();
        return recusar(reply, erro[0], erro[1]);
      }
      const assinatura = Manutencao.assinaturaAceita(d.assinatura);
      const avisos: string[] = [];
      if (d.assinatura !== null && d.assinatura !== '' && assinatura === null)
        avisos.push(G.assinaturaNaoGravada);
      const foto = form.arquivo
        ? await gravarArquivoGestao(config, form.arquivo, SUBPASTAS_GESTAO.limpeza)
        : null;
      // XM119: recusada (formato) ou descartada pelo leitor (acima do teto): gravado sem ela, com o aviso.
      if ((form.arquivo || form.descartado) && !foto) avisos.push(G.fotoNaoGravada);
      const conformidade = Manutencao.conformidadeLimpeza(itens.length, d.marcados);
      let id: number;
      try {
        const [r] = await db.insert(ce).values({
          hospitalId: hid,
          scheduleId: checklist,
          sectorId: setor,
          type: tipo,
          executedByName: d.responsavel,
          executedByUser: autenticado(req).usuario.id,
          // DM107: a cópia dos itens junto das marcações.
          checkedItems: Manutencao.gravarMarcacoesLimpeza(itens, d.marcados, C.textoBytes),
          compliancePct: conformidade,
          photoPath: foto?.token ?? null,
          signatureData: assinatura,
          observation: d.observacao,
        });
        id = r.insertId;
      } catch (e) {
        if (foto) await apagarSemErro(foto.caminho);
        throw e;
      }
      await autenticado(req).auditar(
        'create',
        'cleaning_executions',
        id,
        `compliance=${conformidade ?? 'n/a'}`,
      );
      return { mensagem: G.limpezaRegistrada, tipo: 'sucesso' as const, id, avisos };
    },
  );

  const COLUNAS_LIMPEZA = [
    'Data/Hora',
    'Setor',
    'Tipo',
    'Checklist',
    'Responsável',
    'Conformidade',
    'Observação',
  ];
  async function exportarLimpeza(req: FastifyRequest, reply: FastifyReply, formato: 'csv' | 'print') {
    const hid = unidadeDa(req);
    const teto = config.MAN_CSV_MAX_LINHAS;
    // seg1-02 / carga2-01 (XM131) / vc-carga-01: como na de calibrações — a soma crua no
    // banco decide sem ler; se couber, o escape é contado no JS sobre as linhas lidas.
    const textos = [manSectors.name, cs.title, ce.executedByName, ce.observation];
    const porLinha = bytesFixosPorLinha(textos.length, formato, FOLGA_LINHA);
    const [c] = await db
      .select({
        n: sql<number>`COUNT(*)`.mapWith(Number),
        crus: sql<number>`COALESCE(SUM(${bytesCrus(textos)}), 0)`.mapWith(Number),
      })
      .from(ce)
      .leftJoin(manSectors, eq(manSectors.id, ce.sectorId))
      .leftJoin(cs, eq(cs.id, ce.scheduleId))
      .where(eq(ce.hospitalId, hid));
    const n = c?.n ?? 0;
    if (n > teto) return falhar(reply, 413, 'grande', M.csvAcimaDoTeto(teto));
    const grandeDemais = () =>
      falhar(reply, 413, 'grande', G.exportacaoGrandeDemais(LG.exportacaoBytes / 1024 / 1024));
    if ((c?.crus ?? 0) + n * porLinha > LG.exportacaoBytes) return grandeDemais();
    const rows = await db
      .select({
        em: ce.executedAt,
        setor: manSectors.name,
        tipo: ce.type,
        checklist: cs.title,
        responsavel: ce.executedByName,
        conformidade: ce.compliancePct,
        obs: ce.observation,
      })
      .from(ce)
      .leftJoin(manSectors, eq(manSectors.id, ce.sectorId))
      .leftJoin(cs, eq(cs.id, ce.scheduleId))
      .where(eq(ce.hospitalId, hid))
      .orderBy(desc(ce.executedAt), desc(ce.id));
    if (
      await passaDoTetoNaSaida(
        rows,
        (r) => [r.setor, r.checklist, r.responsavel, r.obs],
        formato,
        porLinha,
        LG.exportacaoBytes,
      )
    )
      return grandeDemais();
    const mapeadas = await mapearCedendo(rows, (r) => [
      formatarDataPhp(r.em, 'd/m/Y H:i'),
      r.setor ?? '',
      (ROTULOS_TIPO_LIMPEZA as Record<string, string>)[r.tipo] ?? r.tipo,
      r.checklist ?? '',
      r.responsavel,
      r.conformidade !== null ? `${r.conformidade}%` : '',
      r.obs ?? '',
    ]);
    await autenticado(req).auditar(
      'export',
      'cleaning_executions',
      null,
      T.auditoriaExportacao(mapeadas.length, formato),
    );
    return enviarExportacao(
      req,
      reply,
      formato,
      'Execuções de Limpeza',
      'limpeza',
      COLUNAS_LIMPEZA,
      mapeadas,
    );
  }
  const permExpLimp = { todas: ['manutencao:export.view', 'manutencao:cleaning.view'] } as const;
  app.get(
    '/limpeza/csv',
    { config: { perm: permExpLimp, voltaSemSessao: () => '/manutencao/limpeza' } },
    (req, reply) => carga.comVaga(req, reply, () => exportarLimpeza(req, reply, 'csv')),
  );
  app.get(
    '/limpeza/impressao',
    { config: { perm: permExpLimp, voltaSemSessao: () => '/manutencao/limpeza' } },
    (req, reply) => carga.comVaga(req, reply, () => exportarLimpeza(req, reply, 'print')),
  );

  // ===================================================== INSPEÇÕES (MA253-MA257)
  const ir = manInspectionRoutes;
  const ie = manInspectionExecutions;
  app.get(
    '/inspecoes/rotas',
    {
      config: { perm: 'manutencao:inspections.view' },
      schema: { response: { 200: Manutencao.ListaRotasResposta } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      return listaComVaga(reply, async () => {
        // seg1-02 (DM114): locais e descrição vão inteiros (a execução usa os dois), até os tetos.
        const corte = await cortarLista(db, {
          tabela: sql`man_inspection_routes`,
          onde: sql`man_inspection_routes.hospital_id = ${hid}`,
          ordem: sql`man_inspection_routes.title, man_inspection_routes.id`,
          bytes: sql`LENGTH(man_inspection_routes.title) + COALESCE(LENGTH(man_inspection_routes.locations), 0) + COALESCE(LENGTH(man_inspection_routes.description), 0) + ${FOLGA_LINHA}`,
        });
        const rotas =
          corte.ids.length === 0
            ? []
            : naOrdem(
                corte.ids,
                await db
                  .select({
                    id: ir.id,
                    titulo: ir.title,
                    descricao: ir.description,
                    json: ir.locations,
                    status: ir.status,
                    // A coluna da rota vai qualificada pelo nome da tabela: num select de uma tabela só o Drizzle
                    // escreve `${ir.id}` sem qualificar (`id`), e dentro da subconsulta isso seria o id da execução.
                    execucoes:
                      sql<number>`(SELECT COUNT(*) FROM man_inspection_executions x WHERE x.route_id = man_inspection_routes.id)`.mapWith(
                        Number,
                      ),
                  })
                  .from(ir)
                  .where(inArray(ir.id, corte.ids)),
              );
        return {
          itens: rotas.map(({ json, ...r }) => ({ ...r, locais: Manutencao.lerListaDeTextos(json) })),
          total: corte.total,
          cortada: corte.cortada,
        };
      });
    },
  );

  async function gravarRota(
    req: FastifyRequest,
    reply: FastifyReply,
    d: Manutencao.RotaColetada & { status?: 'active' | 'inactive' },
    id: number | null,
  ) {
    const hid = unidadeDa(req);
    if (d.titulo === '' || d.locais.length === 0) return recusar(reply, G.rotaObrigatorios);
    if (tamanho(d.titulo) > C.tituloRota)
      return recusar(reply, G.textoCurtoLongo('O título', C.tituloRota), 'titulo');
    const json = Manutencao.jsonComoPhp(d.locais);
    if (bytesUtf8(json) > C.textoBytes) return recusar(reply, M.textoLongo('Os locais'), 'locais');
    if (d.descricao !== null && bytesUtf8(d.descricao) > C.textoBytes)
      return recusar(reply, M.textoLongo('A descrição'), 'descricao');
    if (id === null) {
      const [r] = await db.insert(ir).values({
        hospitalId: hid,
        title: d.titulo,
        description: d.descricao,
        locations: json,
        status: 'active',
      });
      await autenticado(req).auditar('create', 'inspection_routes', r.insertId);
      return { mensagem: G.rotaCriada, tipo: 'sucesso' as const, id: r.insertId };
    }
    const [ex] = await db
      .select({ id: ir.id })
      .from(ir)
      .where(and(eq(ir.id, id), eq(ir.hospitalId, hid)))
      .limit(1);
    if (!ex) return recusar(reply, G.rotaNaoEncontrada, undefined, 404);
    await db
      .update(ir)
      .set({ title: d.titulo, description: d.descricao, locations: json, status: d.status ?? 'active' })
      .where(and(eq(ir.id, id), eq(ir.hospitalId, hid)));
    await autenticado(req).auditar('update', 'inspection_routes', id);
    return { mensagem: G.rotaAtualizada, tipo: 'sucesso' as const, id };
  }

  app.post(
    '/inspecoes/rotas',
    { config: { perm: comView('manutencao:inspections.create') }, schema: { body: Manutencao.RotaEntrada } },
    async (req, reply) => gravarRota(req, reply, req.body, null),
  );
  app.put(
    '/inspecoes/rotas/:id',
    {
      config: { perm: comView('manutencao:inspections.edit') },
      schema: { params: ParamId, body: Manutencao.RotaEdicaoEntrada },
    },
    async (req, reply) => gravarRota(req, reply, req.body, req.params.id),
  );
  app.delete(
    '/inspecoes/rotas/:id',
    {
      config: { perm: comView('manutencao:inspections.delete') },
      schema: { params: ParamId, body: Manutencao.ExclusaoRotaEntrada },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const r = await db.transaction(async (tx) => {
        const [rota] = await tx
          .select({ id: ir.id })
          .from(ir)
          .where(and(eq(ir.id, req.params.id), eq(ir.hospitalId, hid)))
          .for('update');
        if (!rota) return { situacao: 'nao' as const };
        const [c] = await tx
          .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
          .from(ie)
          .where(eq(ie.routeId, rota.id));
        const n = c?.n ?? 0;
        // DM108: a contagem confirmada na tela tem de ser a de agora.
        if (n !== req.body.execucoesConfirmadas) return { situacao: 'mudou' as const, n };
        await tx.delete(ir).where(and(eq(ir.id, rota.id), eq(ir.hospitalId, hid)));
        return { situacao: 'ok' as const };
      });
      if (r.situacao === 'nao') return recusar(reply, G.rotaNaoEncontrada, undefined, 404);
      if (r.situacao === 'mudou') return recusar(reply, G.rotaExecucoesMudaram(r.n), undefined, 409);
      await autenticado(req).auditar('delete', 'inspection_routes', req.params.id);
      return { mensagem: G.rotaRemovida, tipo: 'sucesso' as const };
    },
  );

  const linhaInspecao = (r: {
    id: number;
    em: string;
    rota: string | null;
    executor: string | null;
    resultados: string;
    observacao: string | null;
    foto: string | null;
  }) => {
    const pts = Manutencao.lerResultadosInspecao(r.resultados);
    return {
      id: r.id,
      em: r.em,
      rota: r.rota,
      executor: r.executor,
      pontos: pts.length,
      ok: pts.filter((p) => p.status === 'pass').length,
      observacao: r.observacao,
      temFoto: Boolean(r.foto),
    };
  };
  const colunasInspecao = {
    id: ie.id,
    em: ie.createdAt,
    rota: ir.title,
    executor: ie.executedByName,
    resultados: ie.results,
    observacao: ie.observation,
    foto: ie.photoPath,
  };

  /**
   * seg2-02 (XM130): os pontos e os OK de cada inspeção contados no banco
   * (JSON_TABLE, a mesma leitura de lerResultadosInspecao: só lista JSON;
   * ponto que não é objeto ou com status fora de pass/fail/na conta como
   * "não se aplica"), sem trazer os resultados (até 64 KB por linha).
   */
  const pontosDaInspecao = (filtro: SQL) => sql`
    (SELECT COUNT(*) FROM JSON_TABLE(
       IF(JSON_VALID(ie.results) AND JSON_TYPE(ie.results) = 'ARRAY', ie.results, '[]'),
       '$[*]' COLUMNS (st LONGTEXT PATH '$.status')) AS jt WHERE ${filtro})`;

  app.get(
    '/inspecoes',
    {
      config: { perm: 'manutencao:inspections.view' },
      schema: { response: { 200: Manutencao.ListaInspecoesResposta } },
    },
    async (req) => {
      const hid = unidadeDa(req);
      // seg2-02 (XM130): a lista mostra a observação como o PHP (mb_strimwidth(…, 40, '...'),
      // inspections.php:486): bastam 41 caracteres para decidir o corte. O texto inteiro e os
      // pontos ficam no GET /inspecoes/:id. Antes, 200 linhas com resultados e observação de
      // 64 KB davam 12,8 MB por pedido, e 24 pedidos ao mesmo tempo esgotavam o heap.
      const rows = linhas<{
        id: number;
        em: string;
        rota: string | null;
        executor: string | null;
        pontos: number | string;
        ok: number | string;
        observacao: string | null;
        foto: string | null;
      }>(
        await db.execute(sql`
          SELECT ie.id, ie.created_at AS em, ir.title AS rota, ie.executed_by_name AS executor,
                 ${pontosDaInspecao(sql`1 = 1`)} AS pontos,
                 ${pontosDaInspecao(sql`BINARY jt.st = 'pass'`)} AS ok,
                 LEFT(ie.observation, 41) AS observacao, ie.photo_path AS foto
          FROM man_inspection_executions ie
          LEFT JOIN man_inspection_routes ir ON ir.id = ie.route_id
          WHERE ie.hospital_id = ${hid}
          ORDER BY ie.created_at DESC, ie.id DESC
          LIMIT ${LG.listaRecentes + 1}`),
      );
      const [k] = linhas<{ n: number }>(
        await db.execute(
          sql`SELECT COUNT(*) AS n FROM man_inspection_executions WHERE hospital_id = ${hid} AND created_at >= DATE_SUB(NOW(), INTERVAL ${LG.janelaCartoesDias} DAY)`,
        ),
      );
      return {
        itens: rows.slice(0, LG.listaRecentes).map((r) => ({
          id: r.id,
          em: r.em,
          rota: r.rota,
          executor: r.executor,
          pontos: Number(r.pontos),
          ok: Number(r.ok),
          observacao:
            r.observacao === null ? null : Manutencao.cortarComoMbStrimwidth(r.observacao, 40, '...'),
          temFoto: Boolean(r.foto),
        })),
        inspecoes30Dias: Number(k?.n ?? 0),
        cortada: rows.length > LG.listaRecentes,
      };
    },
  );

  app.get(
    '/inspecoes/:id',
    {
      config: { perm: 'manutencao:inspections.view' },
      schema: { params: ParamId, response: { 200: Manutencao.DetalheInspecao } },
    },
    async (req, reply) => {
      const [r] = await db
        .select(colunasInspecao)
        .from(ie)
        .leftJoin(ir, eq(ir.id, ie.routeId))
        .where(and(eq(ie.id, req.params.id), eq(ie.hospitalId, unidadeDa(req))))
        .limit(1);
      if (!r) return recusar(reply, G.inspecaoNaoEncontrada, undefined, 404);
      return { inspecao: linhaInspecao(r), pontos: Manutencao.lerResultadosInspecao(r.resultados) };
    },
  );

  app.get(
    '/inspecoes/:id/foto',
    {
      config: { perm: 'manutencao:inspections.view', voltaSemSessao: () => '/manutencao/inspecoes' },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const [r] = await db
        .select({ foto: ie.photoPath })
        .from(ie)
        .where(and(eq(ie.id, req.params.id), eq(ie.hospitalId, unidadeDa(req))))
        .limit(1);
      if (!r) return recusar(reply, G.inspecaoNaoEncontrada, undefined, 404);
      return servirArquivoGestao(reply, config, r.foto, SUBPASTAS_GESTAO.inspecao, G.arquivoIndisponivel);
    },
  );

  app.post(
    '/inspecoes',
    { config: { perm: comView('manutencao:inspections.create') }, onRequest: conferirTamanho },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const lido = await lerComArquivo(
        req,
        reply,
        ['rotaId', 'executor', 'pontos', 'observacao', 'locais'],
        Manutencao.CAMPO_FOTO_GESTAO,
        SUBPASTAS_GESTAO.inspecao,
      );
      if ('resposta' in lido) return lido.resposta;
      const { form } = lido;
      const descartar = () => apagarSemErro(form.arquivo?.temporario);
      const p = Manutencao.ExecucaoInspecaoEntrada.safeParse({
        ...form.campos,
        pontos: campoDeLista(form, 'pontos'),
        locais: campoDeLista(form, 'locais'),
      });
      if (!p.success) {
        await descartar();
        return recusar(reply, M.dadosInvalidos);
      }
      const d = p.data;
      if (!d.rotaId || d.rotaId <= 0 || d.executor === '') {
        await descartar();
        return recusar(reply, G.inspecaoObrigatorios);
      }
      const [rota] = await db
        .select({ id: ir.id, json: ir.locations })
        .from(ir)
        .where(and(eq(ir.id, d.rotaId), eq(ir.hospitalId, hid)))
        .limit(1);
      if (!rota) {
        await descartar();
        return recusar(reply, G.rotaNaoEncontrada, 'rotaId');
      }
      let erro: string | null = null;
      if (tamanho(d.executor) > C.executorInspecao)
        erro = G.textoCurtoLongo('O nome do executor', C.executorInspecao);
      else if (d.observacao !== null && bytesUtf8(d.observacao) > C.textoBytes)
        erro = M.textoLongo('A observação');
      // XM110: o local de cada ponto vem da rota (a posição), não do formulário (PDM112).
      const locais = Manutencao.lerListaDeTextos(rota.json);
      // web1-01: a rota mudou desde que a pessoa abriu o formulário → 409, nada gravado.
      if (d.locais !== undefined && !mesmosLocais(d.locais, locais)) {
        await descartar();
        return recusar(reply, G.rotaMudou, undefined, 409);
      }
      const vistos = new Set<number>();
      const resultados = d.pontos
        .filter((pt) => pt.posicao < locais.length && !vistos.has(pt.posicao) && vistos.add(pt.posicao))
        .sort((a, b) => a.posicao - b.posicao)
        .map((pt) => ({ location: locais[pt.posicao]!, status: pt.status, observation: pt.observacao }));
      const json = Manutencao.jsonComoPhp(resultados);
      if (!erro && bytesUtf8(json) > C.textoBytes) erro = M.textoLongo('As observações dos pontos');
      if (erro) {
        await descartar();
        return recusar(reply, erro);
      }
      const avisos: string[] = [];
      const foto = form.arquivo
        ? await gravarArquivoGestao(config, form.arquivo, SUBPASTAS_GESTAO.inspecao)
        : null;
      // XM119: recusada (formato) ou descartada pelo leitor (acima do teto): gravado sem ela, com o aviso.
      if ((form.arquivo || form.descartado) && !foto) avisos.push(G.fotoNaoGravada);
      let id: number;
      try {
        const [r] = await db.insert(ie).values({
          hospitalId: hid,
          routeId: rota.id,
          executedBy: autenticado(req).usuario.id,
          executedByName: d.executor,
          results: json,
          photoPath: foto?.token ?? null,
          observation: d.observacao,
        });
        id = r.insertId;
      } catch {
        if (foto) await apagarSemErro(foto.caminho);
        return falhar(reply, 500, 'erro', G.inspecaoErro);
      }
      await autenticado(req).auditar('create', 'inspection_executions', id);
      return { mensagem: G.inspecaoRegistrada, tipo: 'sucesso' as const, id, avisos };
    },
  );
};

/** Os locais vistos são exatamente os da rota (mesma quantidade, mesmo texto, mesma ordem)? */
function mesmosLocais(vistos: readonly string[], daRota: readonly string[]): boolean {
  return vistos.length === daRota.length && vistos.every((l, i) => l === daRota[i]);
}

/** AAAA-MM-DD mais N dias (negativo subtrai), no calendário. */
function somarDias(dia: string, n: number): string {
  const t = new Date(
    Date.UTC(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)) - 1, Number(dia.slice(8, 10)) + n),
  );
  return t.toISOString().slice(0, 10);
}
