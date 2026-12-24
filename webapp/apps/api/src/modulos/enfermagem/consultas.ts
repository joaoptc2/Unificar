/**
 * Leituras da Busca Fonada da CCIH (docs/porte-enfermagem.md, §3.4 e XE7):
 * cada tela lê SÓ as colunas que mostra ou que as regras precisam — painel
 * e lista sem observações, e-mail nem avaliação; o relatório sem nome,
 * celular, e-mail, médico, procedimento nem observações, em lotes de 1 000
 * por id; as tentativas em bloco só com cirurgia_id, fase, data, resultado e
 * sucesso. O PHP fazia `SELECT *` de todas as cirurgias e tentativas a cada
 * abertura do painel, da lista e do relatório.
 *
 * Igualdade e LIKE seguem a collation utf8mb4_unicode_ci das tabelas (sem
 * caixa nem acento, EF84), como no PHP: as comparações ficam no banco.
 */
import { and, asc, between, desc, eq, gt, gte, inArray, like, or, sql, type SQL } from 'drizzle-orm';
import { enfCirurgias, enfMedicos, enfProcedimentos, enfTentativas, type Db } from '@unificar/db';
import { Enfermagem } from '@unificar/shared';
import { lerConfiguracoes } from '../../nucleo/settings';
import {
  lerExigeTodas,
  lerResultadosQueEncerram,
  somarDias,
  type ConfigRegras,
  type LeituraEncerram,
} from './regras';

const E = Enfermagem;

/** Tamanho dos lotes de ids (tentativas em bloco e relatório). */
export const LOTE_IDS = 1000;

// ---------------------------------------------------------------------------
// Configuração (settings)
// ---------------------------------------------------------------------------

export interface ConfigLida extends ConfigRegras {
  leitura: LeituraEncerram;
}

/** enf.resultados_encerram e enf.questionario_exige_todas, lidos a cada pedido (como o PHP). */
export async function lerConfigRegras(db: Db): Promise<ConfigLida> {
  const C = E.CONFIGURACOES_ENFERMAGEM;
  const mapa = await lerConfiguracoes(db, [C.resultadosEncerram.chave, C.questionarioExigeTodas.chave]);
  const leitura = lerResultadosQueEncerram(mapa.get(C.resultadosEncerram.chave));
  return {
    leitura,
    encerram: leitura.validos,
    exigeTodas: lerExigeTodas(mapa.get(C.questionarioExigeTodas.chave)),
  };
}

// ---------------------------------------------------------------------------
// Colunas
// ---------------------------------------------------------------------------

/** O que enf_derivar e enf_contar leem de uma cirurgia (sem dado de identificação). */
const colunasDerivacao = {
  id: enfCirurgias.id,
  dataCirurgia: enfCirurgias.dataCirurgia,
  protese: enfCirurgias.protese,
  prazoDias: enfCirurgias.prazoDias,
  contatoData: enfCirurgias.contatoData,
  febre: enfCirurgias.febre,
  vermelhidao: enfCirurgias.vermelhidao,
  dor: enfCirurgias.dor,
  secrecao: enfCirurgias.secrecao,
  feridaAbriu: enfCirurgias.feridaAbriu,
  antibiotico: enfCirurgias.antibiotico,
  retornoMedico: enfCirurgias.retornoMedico,
  contato60Data: enfCirurgias.contato60Data,
  contato60Resultado: enfCirurgias.contato60Resultado,
  contato60Sinais: enfCirurgias.contato60Sinais,
  contato90Data: enfCirurgias.contato90Data,
  contato90Resultado: enfCirurgias.contato90Resultado,
  contato90Sinais: enfCirurgias.contato90Sinais,
};

/** Painel: a derivação mais o que a fila e os alertas mostram. */
const colunasPainel = {
  ...colunasDerivacao,
  paciente: enfCirurgias.paciente,
  procedimento: enfCirurgias.procedimento,
  celular: enfCirurgias.celular,
};

/** Lista: a derivação mais as colunas da tabela (EF36). */
const colunasLista = {
  ...colunasDerivacao,
  paciente: enfCirurgias.paciente,
  medico: enfCirurgias.medico,
  procedimento: enfCirurgias.procedimento,
};

/** Relatório: a derivação mais a avaliação da CCIH (EF23). */
const colunasRelatorio = {
  ...colunasDerivacao,
  classificacao: enfCirurgias.classificacao,
  notificado: enfCirurgias.notificado,
};

/** Ficha: a linha sem created_by, created_at e updated_at (a tela do PHP não mostra). */
const colunasFicha = {
  ...colunasDerivacao,
  paciente: enfCirurgias.paciente,
  medico: enfCirurgias.medico,
  procedimento: enfCirurgias.procedimento,
  celular: enfCirurgias.celular,
  email: enfCirurgias.email,
  contatoResultado: enfCirurgias.contatoResultado,
  observacoes: enfCirurgias.observacoes,
  classificacao: enfCirurgias.classificacao,
  dataDiagnostico: enfCirurgias.dataDiagnostico,
  notificado: enfCirurgias.notificado,
  responsavelCcih: enfCirurgias.responsavelCcih,
};

export type LinhaDerivacao = NonNullable<Awaited<ReturnType<typeof travarCirurgia>>>;
export type LinhaPainel = Awaited<ReturnType<typeof loteDoPainel>>[number];
export type LinhaLista = Awaited<ReturnType<typeof listarDoFiltro>>[number];
export type LinhaRelatorio = Awaited<ReturnType<typeof loteDoRelatorio>>[number];
export type LinhaFicha = NonNullable<Awaited<ReturnType<typeof fichaDaCirurgia>>>;

/**
 * A linha da cirurgia com o que as regras leem, travada até o fim da
 * transação: duas gravações na mesma ficha ficam em sequência, e a conferência
 * (status, prótese, data) usa o que está gravado na hora de gravar.
 */
export async function travarCirurgia(tx: Db, id: number) {
  const [c] = await tx
    .select(colunasDerivacao)
    .from(enfCirurgias)
    .where(eq(enfCirurgias.id, id))
    .limit(1)
    .for('update');
  return c ?? null;
}

/** Quantas vezes, no máximo, cada grupo de tentativas iguais entra na lista das regras. */
const REPETICOES_PARA_REGRAS = 3;

/** Uma tentativa com as colunas que as regras leem. */
export interface TentativaLeve {
  fase: 'd30' | 'd60' | 'd90';
  data: string;
  resultado: string;
  sucesso: number;
}

/** As tentativas de uma cirurgia para as regras e o total de linhas que elas representam. */
export interface TentativasDaCirurgia {
  /** Agrupadas (cada grupo no máximo REPETICOES_PARA_REGRAS vezes), em ordem de data. */
  regras: TentativaLeve[];
  /** Quantas tentativas a cirurgia tem de fato (tent_total do relatório, a ficha). */
  total: number;
}

const SEM_TENTATIVAS: TentativasDaCirurgia = { regras: [], total: 0 };

/**
 * O caminho exato de antes (carga1-02): as tentativas agrupadas no banco
 * pelas colunas que as regras leem (fase, data, resultado com caixa,
 * sucesso), cada grupo repetido no máximo REPETICOES_PARA_REGRAS vezes, com o
 * total à parte. Fica para as cirurgias que o agregado de tentativasEmBloco
 * não cobre (data de tentativa fora do calendário, data da cirurgia que o
 * banco soma diferente do app) — legado raro; o app só grava datas válidas.
 */
async function tentativasAgrupadas(
  db: Db,
  lote: readonly number[],
  mapa: Map<number, TentativasDaCirurgia>,
): Promise<void> {
  const grupos = await db
    .select({
      cirurgiaId: enfTentativas.cirurgiaId,
      fase: enfTentativas.fase,
      data: enfTentativas.data,
      // O grupo é por igualdade de bytes (CAST AS BINARY: nem caixa nem
      // espaço no fim se confundem, como na comparação estrita do PHP):
      // MIN devolve o próprio texto.
      resultado: sql<string>`MIN(${enfTentativas.resultado})`,
      sucesso: enfTentativas.sucesso,
      n: sql<number>`COUNT(*)`,
    })
    .from(enfTentativas)
    .where(inArray(enfTentativas.cirurgiaId, lote))
    .groupBy(
      enfTentativas.cirurgiaId,
      enfTentativas.fase,
      enfTentativas.data,
      sql`CAST(${enfTentativas.resultado} AS BINARY)`,
      enfTentativas.sucesso,
    )
    .orderBy(asc(enfTentativas.cirurgiaId), asc(enfTentativas.data));
  for (const g of grupos) {
    let da = mapa.get(g.cirurgiaId);
    if (!da) {
      da = { regras: [], total: 0 };
      mapa.set(g.cirurgiaId, da);
    }
    const n = Number(g.n);
    da.total += n;
    const t: TentativaLeve = { fase: g.fase, data: g.data, resultado: g.resultado, sucesso: g.sucesso };
    for (let k = 0; k < Math.min(n, REPETICOES_PARA_REGRAS); k++) da.regras.push(t);
  }
}

/** O que as regras perguntam às tentativas de uma cirurgia, contado no banco (uma linha por cirurgia). */
interface AgregadoDasTentativas {
  cirurgiaId: number;
  dataCirurgia: string | null;
  marco: string | null;
  total: number | string;
  estranhas: number | string | null;
  d30: number | string | null;
  primeiroSucesso: string | null;
  encerrouCom: string | null;
  faleceu: number | string | null;
}

/**
 * As tentativas que as regras precisam, refeitas do agregado: até
 * REPETICOES_PARA_REGRAS da fase d30 depois do marco (a primeira com a data
 * do primeiro sucesso, quando há), uma com o resultado que encerra e uma com
 * 'faleceu'. statusDe, encerrada, obitoRelatado e o C10 dão com elas o mesmo
 * que com a lista inteira (o teste de equivalência confere).
 */
function tentativasDoAgregado(a: AgregadoDasTentativas): TentativaLeve[] {
  const regras: TentativaLeve[] = [];
  const n = Math.min(Number(a.d30 ?? 0), REPETICOES_PARA_REGRAS);
  for (let k = 0; k < n; k++) {
    regras.push(
      k === 0 && a.primeiroSucesso !== null
        ? { fase: 'd30', data: a.primeiroSucesso, resultado: '', sucesso: 1 }
        : { fase: 'd30', data: a.marco ?? '', resultado: '', sucesso: 0 },
    );
  }
  if (a.encerrouCom !== null) regras.push({ fase: 'd60', data: '', resultado: a.encerrouCom, sucesso: 0 });
  if (Number(a.faleceu ?? 0) === 1) regras.push({ fase: 'd60', data: '', resultado: 'faleceu', sucesso: 0 });
  return regras;
}

/**
 * As tentativas das cirurgias pedidas para as regras (enf_tentativas_mapa,
 * lib.php:626-642), em lotes de 1 000 ids. Revisão 2 (carga2-03): o banco
 * devolve UMA linha por cirurgia com o que as regras perguntam — quantas
 * d30 depois do marco (data da cirurgia + 30), a data do primeiro sucesso
 * entre elas, um resultado que encerra (bytes iguais a um da configuração)
 * e se alguém relatou óbito —, e a lista das regras é refeita disso
 * (tentativasDoAgregado). Antes, o agrupamento por (fase, data, resultado,
 * sucesso) devolvia uma linha por combinação distinta: 207 000 tentativas
 * distintas numa cirurgia levavam a ficha a ~5,5 s e +115 MB. O marco e as
 * datas são conferidos contra o app: tentativa com data fora do calendário,
 * ou data da cirurgia que o banco some diferente de somarDias, faz a
 * cirurgia voltar ao agrupamento exato (tentativasAgrupadas).
 */
export async function tentativasEmBloco(
  db: Db,
  ids: readonly number[],
  encerram: readonly string[],
): Promise<Map<number, TentativasDaCirurgia>> {
  const mapa = new Map<number, TentativasDaCirurgia>();
  const marco = sql`DATE_ADD(${enfCirurgias.dataCirurgia}, INTERVAL ${E.MARCO_CONTATO_DIAS} DAY)`;
  // antesDe(data, marco) é falso sem marco: "não antes" = nem marco, nem data < marco.
  const d30 = sql`(${enfTentativas.fase} = 'd30' AND NOT (${marco} IS NOT NULL AND ${enfTentativas.data} < ${marco}))`;
  const encerra =
    encerram.length > 0
      ? sql`CAST(${enfTentativas.resultado} AS BINARY) IN (${sql.join(
          encerram.map((r) => sql`CAST(${r} AS BINARY)`),
          sql`, `,
        )})`
      : sql`FALSE`;
  for (let i = 0; i < ids.length; i += LOTE_IDS) {
    const lote = ids.slice(i, i + LOTE_IDS);
    const agregados: AgregadoDasTentativas[] = await db
      .select({
        cirurgiaId: enfTentativas.cirurgiaId,
        dataCirurgia: sql<string | null>`CAST(${enfCirurgias.dataCirurgia} AS CHAR)`,
        marco: sql<string | null>`DATE_FORMAT(${marco}, '%Y-%m-%d')`,
        total: sql<number>`COUNT(*)`,
        // Data fora do calendário (zerada, dia 0, 30/02): o app compara texto, o banco data.
        estranhas: sql<number>`SUM(NOT (${enfTentativas.data} <=> DATE_ADD(${enfTentativas.data}, INTERVAL 0 DAY)))`,
        d30: sql<number>`SUM(${d30})`,
        primeiroSucesso: sql<
          string | null
        >`MIN(CASE WHEN ${d30} AND ${enfTentativas.sucesso} = 1 THEN ${enfTentativas.data} END)`,
        encerrouCom: sql<string | null>`MIN(CASE WHEN ${encerra} THEN ${enfTentativas.resultado} END)`,
        faleceu: sql<number>`MAX(CAST(${enfTentativas.resultado} AS BINARY) = CAST('faleceu' AS BINARY))`,
      })
      .from(enfTentativas)
      .innerJoin(enfCirurgias, eq(enfCirurgias.id, enfTentativas.cirurgiaId))
      .where(inArray(enfTentativas.cirurgiaId, lote))
      .groupBy(enfTentativas.cirurgiaId);
    const exatas: number[] = [];
    for (const a of agregados) {
      const marcoDoApp = a.dataCirurgia === null ? null : somarDias(a.dataCirurgia, E.MARCO_CONTATO_DIAS);
      if (Number(a.estranhas ?? 0) > 0 || marcoDoApp !== a.marco) {
        exatas.push(a.cirurgiaId);
        continue;
      }
      mapa.set(a.cirurgiaId, { regras: tentativasDoAgregado(a), total: Number(a.total) });
    }
    if (exatas.length > 0) await tentativasAgrupadas(db, exatas, mapa);
  }
  return mapa;
}

/** As tentativas de uma cirurgia para as regras (o C10 procura a primeira data de sucesso: vem primeiro). */
export async function tentativasParaRegras(
  db: Db,
  id: number,
  encerram: readonly string[],
): Promise<TentativasDaCirurgia> {
  return (await tentativasEmBloco(db, [id], encerram)).get(id) ?? SEM_TENTATIVAS;
}

/** O caminho exato (agrupado), para o teste de equivalência com o agregado. */
export async function tentativasAgrupadasParaTeste(
  db: Db,
  ids: readonly number[],
): Promise<Map<number, TentativasDaCirurgia>> {
  const mapa = new Map<number, TentativasDaCirurgia>();
  for (let i = 0; i < ids.length; i += LOTE_IDS)
    await tentativasAgrupadas(db, ids.slice(i, i + LOTE_IDS), mapa);
  return mapa;
}

/** As tentativas de uma cirurgia no mapa (sem nenhuma: lista vazia, total 0). */
export function daCirurgia(mapa: Map<number, TentativasDaCirurgia>, id: number): TentativasDaCirurgia {
  return mapa.get(id) ?? SEM_TENTATIVAS;
}

// ---------------------------------------------------------------------------
// Painel (EF25-EF30, XE2)
// ---------------------------------------------------------------------------

/** Um lote das cirurgias da janela de vigilância (data ≥ desde), por id. */
function loteDoPainel(db: Db, desde: string, depoisDe: number) {
  return db
    .select(colunasPainel)
    .from(enfCirurgias)
    .where(and(gte(enfCirurgias.dataCirurgia, desde), gt(enfCirurgias.id, depoisDe)))
    .orderBy(asc(enfCirurgias.id))
    .limit(LOTE_IDS);
}

/**
 * Percorre as cirurgias da janela de vigilância (data ≥ desde) em lotes de
 * 1 000 por id, com as tentativas de cada lote — a ordem do banco (id) que o
 * painel do PHP usa. O painel guarda só contadores e os primeiros itens de
 * cada lista (carga1-07): antes, a janela inteira ficava na memória.
 */
export async function percorrerJanelaDoPainel(
  db: Db,
  desde: string,
  encerram: readonly string[],
  visitar: (c: LinhaPainel, tentativas: readonly TentativaLeve[]) => void,
): Promise<void> {
  let ultimo = 0;
  for (;;) {
    const lote = await loteDoPainel(db, desde, ultimo);
    if (lote.length === 0) return;
    const mapa = await tentativasEmBloco(
      db,
      lote.map((c) => c.id),
      encerram,
    );
    for (const c of lote) visitar(c, daCirurgia(mapa, c.id).regras);
    if (lote.length < LOTE_IDS) return;
    ultimo = lote[lote.length - 1]!.id;
  }
}

// ---------------------------------------------------------------------------
// Lista (EF31-EF33)
// ---------------------------------------------------------------------------

/** Os filtros que vão ao banco (os "duros" do PHP, pacientes.php:23-43) e a janela (PE1). */
export interface FiltroBanco {
  /** Já aparada; vazia = sem busca. */
  busca: string;
  protese: 0 | 1 | null;
  procedimento: string;
  medico: string;
  periodo: { inicio: string; fim: string } | null;
  /** Primeiro dia da janela de vigilância; null = sem janela. */
  desde: string | null;
}

/** '%termo%' com \, % e _ escapados, como o str_replace de pacientes.php:27. */
export function padraoDeBusca(busca: string): string {
  return `%${busca.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function condicoes(f: FiltroBanco): SQL | undefined {
  const partes: (SQL | undefined)[] = [];
  if (f.busca !== '') {
    const p = padraoDeBusca(f.busca);
    partes.push(
      or(like(enfCirurgias.paciente, p), like(enfCirurgias.medico, p), like(enfCirurgias.celular, p)),
    );
  }
  if (f.protese !== null) partes.push(eq(enfCirurgias.protese, f.protese));
  if (f.procedimento !== '') partes.push(eq(enfCirurgias.procedimento, f.procedimento));
  if (f.medico !== '') partes.push(eq(enfCirurgias.medico, f.medico));
  if (f.periodo) partes.push(between(enfCirurgias.dataCirurgia, f.periodo.inicio, f.periodo.fim));
  if (f.desde) partes.push(gte(enfCirurgias.dataCirurgia, f.desde));
  return partes.length > 0 ? and(...partes) : undefined;
}

export async function contarDoFiltro(db: Db, f: FiltroBanco): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`COUNT(*)` })
    .from(enfCirurgias)
    .where(condicoes(f));
  return Number(r?.n ?? 0);
}

/** As linhas do filtro, por data da cirurgia e id decrescentes; com limite, só a página. */
export function listarDoFiltro(db: Db, f: FiltroBanco, pagina?: { limite: number; deslocamento: number }) {
  const q = db
    .select(colunasLista)
    .from(enfCirurgias)
    .where(condicoes(f))
    .orderBy(desc(enfCirurgias.dataCirurgia), desc(enfCirurgias.id));
  return pagina ? q.limit(pagina.limite).offset(pagina.deslocamento) : q;
}

// ---------------------------------------------------------------------------
// Ficha (EF37-EF40)
// ---------------------------------------------------------------------------

export async function fichaDaCirurgia(db: Db, id: number) {
  const [c] = await db.select(colunasFicha).from(enfCirurgias).where(eq(enfCirurgias.id, id)).limit(1);
  return c ?? null;
}

/**
 * O histórico da ficha (paciente.php:323-336), por data e id. Com `limite`,
 * só as `limite` mais recentes (ainda em ordem de data e id): a ficha mostra
 * as TENTATIVAS_NA_FICHA últimas e o total (carga1-02).
 */
export async function tentativasDaFicha(db: Db, id: number, limite?: number) {
  const colunas = {
    id: enfTentativas.id,
    fase: enfTentativas.fase,
    data: enfTentativas.data,
    resultado: enfTentativas.resultado,
    sucesso: enfTentativas.sucesso,
    observacao: enfTentativas.observacao,
  };
  const daCirurgia = eq(enfTentativas.cirurgiaId, id);
  if (limite === undefined) {
    return db
      .select(colunas)
      .from(enfTentativas)
      .where(daCirurgia)
      .orderBy(asc(enfTentativas.data), asc(enfTentativas.id));
  }
  const ultimas = await db
    .select(colunas)
    .from(enfTentativas)
    .where(daCirurgia)
    .orderBy(desc(enfTentativas.data), desc(enfTentativas.id))
    .limit(limite);
  return ultimas.reverse();
}

/** A cirurgia existe? (para a ordem 403 → 404, XE18) */
export async function cirurgiaExiste(db: Db, id: number): Promise<boolean> {
  const [c] = await db
    .select({ id: enfCirurgias.id })
    .from(enfCirurgias)
    .where(eq(enfCirurgias.id, id))
    .limit(1);
  return Boolean(c);
}

// ---------------------------------------------------------------------------
// Opções (EF21, EF22)
// ---------------------------------------------------------------------------

/** enf_procedimentos(): os ativos (ou todos), por ordem e nome; com `limite`, só os primeiros. */
export function procedimentos(db: Db, somenteAtivos: boolean, limite?: number) {
  const q = db
    .select({
      id: enfProcedimentos.id,
      nome: enfProcedimentos.nome,
      protesePadrao: enfProcedimentos.protesePadrao,
      ativo: enfProcedimentos.ativo,
    })
    .from(enfProcedimentos)
    .where(somenteAtivos ? eq(enfProcedimentos.ativo, 1) : undefined)
    .orderBy(asc(enfProcedimentos.ordem), asc(enfProcedimentos.nome));
  return limite === undefined ? q : q.limit(limite);
}

/**
 * Os nomes ativos da lista de médicos (por ordem, nome) e os já usados nas
 * cirurgias (DISTINCT), no máximo `teto` de cada (seg2-01): o banco corta,
 * o processo não recebe os 100 000. `cortados` = havia mais.
 */
export async function nomesDeMedicos(
  db: Db,
  teto: number,
): Promise<{ ativos: string[]; usados: string[]; cortados: boolean }> {
  const ativos = await db
    .select({ nome: enfMedicos.nome })
    .from(enfMedicos)
    .where(eq(enfMedicos.ativo, 1))
    .orderBy(asc(enfMedicos.ordem), asc(enfMedicos.nome))
    .limit(teto + 1);
  const usados = await db
    .selectDistinct({ medico: enfCirurgias.medico })
    .from(enfCirurgias)
    .orderBy(asc(enfCirurgias.medico))
    .limit(teto + 1);
  return {
    ativos: ativos.slice(0, teto).map((m) => m.nome),
    usados: usados.slice(0, teto).map((u) => u.medico),
    cortados: ativos.length > teto || usados.length > teto,
  };
}

/** Os médicos da lista (as Listas, config.php:57), por ordem e nome; com `limite`, só os primeiros. */
export function medicos(db: Db, limite?: number) {
  const q = db
    .select({ id: enfMedicos.id, nome: enfMedicos.nome, ativo: enfMedicos.ativo })
    .from(enfMedicos)
    .orderBy(asc(enfMedicos.ordem), asc(enfMedicos.nome));
  return limite === undefined ? q : q.limit(limite);
}

/** Quantos procedimentos e médicos as Listas têm (o aviso de lista cortada). */
export async function totaisDasListas(db: Db): Promise<{ procedimentos: number; medicos: number }> {
  const [p] = await db.select({ n: sql<number>`COUNT(*)` }).from(enfProcedimentos);
  const [m] = await db.select({ n: sql<number>`COUNT(*)` }).from(enfMedicos);
  return { procedimentos: Number(p?.n ?? 0), medicos: Number(m?.n ?? 0) };
}

// ---------------------------------------------------------------------------
// Relatório (EF23, XE7)
// ---------------------------------------------------------------------------

function loteDoRelatorio(db: Db, depoisDe: number) {
  return db
    .select(colunasRelatorio)
    .from(enfCirurgias)
    .where(gt(enfCirurgias.id, depoisDe))
    .orderBy(asc(enfCirurgias.id))
    .limit(LOTE_IDS);
}

/**
 * Percorre TODAS as cirurgias em lotes de 1 000 por id, com as tentativas de
 * cada lote, e entrega cada uma ao visitante (o relatório conta o mês e o
 * acumulado numa passada só).
 */
export async function percorrerParaRelatorio(
  db: Db,
  encerram: readonly string[],
  visitar: (c: LinhaRelatorio, tentativas: TentativasDaCirurgia) => void,
): Promise<void> {
  let ultimo = 0;
  for (;;) {
    const lote = await loteDoRelatorio(db, ultimo);
    if (lote.length === 0) return;
    const mapa = await tentativasEmBloco(
      db,
      lote.map((c) => c.id),
      encerram,
    );
    for (const c of lote) visitar(c, daCirurgia(mapa, c.id));
    if (lote.length < LOTE_IDS) return;
    ultimo = lote[lote.length - 1]!.id;
  }
}
