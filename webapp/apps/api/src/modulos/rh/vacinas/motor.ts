/**
 * Motor de situação vacinal do RH (docs/porte-rh.md RHB55; DR119): o porte
 * de Vaccine::computeDates, ::evaluate, ::evaluateEmployee, ::addDays e dos
 * auxiliares (M/Vaccine.php:143-655), PURO — sem banco e sem relógio: o
 * "hoje" (data de São Paulo) chega como parâmetro. A saída tem o formato do
 * PHP (as chaves snake_case do array que o golden de caracterização guarda),
 * para o teste comparar caso a caso com tests/caracterizacao/golden/vacina.json
 * e as saídas V10 de excecoes.json; as rotas convertem para RH.AvaliacaoVacina.
 *
 * V1, V2, V7–V10, V13, V14, D2 e D6 (já corrigidos no PHP) ficam. Só no app:
 *  - V3: com reforço, a última dose sem data não dá "em dia" para sempre —
 *    vira "pendente" com a nota "Última dose sem data: confira o comprovante.";
 *  - V6: reforço negativo vale como "sem reforço" (`max(0, …)`).
 * Os casos do golden que mudam por eles estão em
 * test/diferencial/rh-vacinas-divergencias.ts (como os da Enfermagem).
 *
 * As conversões imitam o PHP: `(int)` de texto pelo prefixo numérico, `(string)`
 * de nulo = '', comparação de datas como texto (o `<`/`max` de strings não
 * numéricas do PHP 8 é o strcmp). A ordem das vacinas do funcionário é a de
 * inserção do array do PHP (lista de pares, nunca objeto com chave numérica).
 */
import { RH } from '@unificar/shared';
import { somarMeses } from '../../../nucleo/datas';

const MOTOR = RH.MOTOR_VACINAS;

/** Uma linha de `rh_employee_vaccines` como o motor a lê (as colunas que ele usa e as que devolve). */
export interface RegistroMotor {
  id?: unknown;
  kind?: unknown;
  applied_at?: unknown;
  dose_number?: unknown;
  valid_until?: unknown;
  result?: unknown;
  verified?: unknown;
  [coluna: string]: unknown;
}

/** Uma linha de `rh_vaccines` como o motor a lê. */
export interface VacinaMotor {
  id?: unknown;
  name?: unknown;
  doses_total?: unknown;
  next_dose_days?: unknown;
  booster_months?: unknown;
  serology?: unknown;
  serology_required?: unknown;
  applies_to_all?: unknown;
  active?: unknown;
  dose_schedule_days?: unknown;
  dose_min_gap_days?: unknown;
  dose_min_from_first_days?: unknown;
  [coluna: string]: unknown;
}

/** O array que Vaccine::evaluate devolve (as chaves opcionais só aparecem quando o PHP as põe). */
export interface AvaliacaoMotor {
  vaccine: VacinaMotor;
  records: RegistroMotor[];
  doses: number;
  doses_total: number;
  last: RegistroMotor | null;
  valid_until: string | null;
  next_due: string | null;
  status: RH.SituacaoVacina;
  unverified: number;
  serology: RegistroMotor | null;
  inactive: boolean;
  invalid_doses?: RegistroMotor[];
  prior_scheme?: RegistroMotor;
  note?: string;
  serology_due?: string | null;
  alert_days?: number;
}

/** O que muda só no app (V3, V6). Os testes ligam `false` para conferir o PHP puro. */
export interface OpcoesMotor {
  corrigirV3?: boolean;
  corrigirV6?: boolean;
}

// ---------------------------------------------------------------------------
// Conversões do PHP
// ---------------------------------------------------------------------------

/** `(int)$v` do PHP: número truncado; texto pelo prefixo numérico; nulo/falso = 0; true = 1. */
export function intPhp(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) + 0 : 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') return RH.intCastPhp(v);
  return 0;
}

/** `(string)$v` do PHP para os valores que o motor lê (nulo = ''). */
export function stringPhp(v: unknown): string {
  if (v === null || v === undefined || v === false) return '';
  if (v === true) return '1';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  return '';
}

/** O `empty()`/falso do PHP: nulo, '', '0', 0, false. */
function falsoPhp(v: unknown): boolean {
  return v === null || v === undefined || v === false || v === '' || v === '0' || v === 0;
}

/** trim() do PHP (" \t\n\r\0\x0B"). */
const trimPhp = (t: string) => t.replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, '');

/** strtolower() do PHP 8 (só A–Z). */
const minusculas = (t: string) => t.replace(/[A-Z]/g, (c) => c.toLowerCase());

/** O maior texto (max() de strings não numéricas do PHP 8 = strcmp). */
const maiorTexto = (l: readonly string[]): string => l.reduce((a, b) => (b > a ? b : a));

// ---------------------------------------------------------------------------
// Datas (parseDate, shiftDays, addDays, addMonths)
// ---------------------------------------------------------------------------

function diasNoMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

/** parseDate: 'Y-m-d' de calendário real com ano ≥ 1; qualquer outra coisa → null. */
export function dataDeCalendario(data: string): { a: number; m: number; d: number } | null {
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  if (!r) return null;
  const a = Number(r[1]);
  const m = Number(r[2]);
  const d = Number(r[3]);
  if (a < 1 || m < 1 || m > 12 || d < 1 || d > diasNoMes(a, m)) return null;
  return { a, m, d };
}

function formatar(t: number): string {
  const dt = new Date(t);
  const a = dt.getUTCFullYear();
  return `${String(a).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function utc(a: number, m: number, d: number): number {
  // Dia 1 do mês e depois os dias: o transbordo (30/02) cai no ano certo, e o
  // setUTCFullYear evita o desvio de Date.UTC para os anos 0–99.
  const dt = new Date(Date.UTC(2000, m - 1, 1));
  dt.setUTCFullYear(a);
  return dt.getTime() + (d - 1) * 86_400_000;
}

/** shiftDays: soma (ou subtrai) dias a uma data de calendário real; qualquer outra coisa → null. */
export function deslocarDias(data: string, dias: number): string | null {
  const p = dataDeCalendario(data);
  if (!p) return null;
  return formatar(utc(p.a, p.m, p.d) + dias * 86_400_000);
}

/**
 * Vaccine::addDays: `strtotime($data)` e `sprintf('%+d days')` (o sinal no
 * texto, docs/correcoes-php84.md#1). O strtotime aceita 'Y-m-d' com o dia
 * transbordando (30/02 vira 02/03) e recusa o resto ('', 'abc', mês 13): o
 * app repete (os chamadores do motor passam data já validada).
 */
export function somarDiasPhp(data: string, dias: number): string | null {
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  if (!r) return null;
  const a = Number(r[1]);
  const m = Number(r[2]);
  const d = Number(r[3]);
  if (m < 1 || m > 12 || d > 31) return null;
  return formatar(utc(a, m, d) + dias * 86_400_000);
}

/** Vaccine::addMonths = Core\Datas::somarMeses (D2: preso ao último dia do mês). */
export const somarMesesVacina = (data: string, meses: number): string | null => somarMeses(data, meses);

/** As datas 'Y-m-d' válidas (applied_at) de uma lista de registros, na ordem. */
function datasValidas(registros: readonly RegistroMotor[]): string[] {
  const out: string[] = [];
  for (const r of registros) {
    const d = stringPhp(r.applied_at);
    if (dataDeCalendario(d)) out.push(d);
  }
  return out;
}

const ordenado = (l: string[]): string[] => [...l].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));

// ---------------------------------------------------------------------------
// computeDates
// ---------------------------------------------------------------------------

/** Vaccine::computeDates: [validade, próxima dose] de uma dose aplicada em `aplicadaEm`. */
export function calcularDatas(
  vacina: VacinaMotor,
  dose: number,
  aplicadaEm: string,
): [string | null, string | null] {
  if (!dataDeCalendario(aplicadaEm)) return [null, null];
  const total = Math.max(1, intPhp(vacina.doses_total));
  if (dose < total) {
    const dias = intPhp(vacina.next_dose_days ?? 0);
    return [null, dias > 0 ? somarDiasPhp(aplicadaEm, dias) : null];
  }
  const meses = intPhp(vacina.booster_months ?? 0);
  return [meses > 0 ? somarMesesVacina(aplicadaEm, meses) : null, null];
}

// ---------------------------------------------------------------------------
// Intervalos mínimos (V10), segundo esquema (V7), próxima dose (V1, V2)
// ---------------------------------------------------------------------------

/**
 * foraDoIntervaloMinimo: os índices (das posições de `doses`) das doses
 * aplicadas antes do intervalo mínimo, com a folga de 4 dias; a repetição
 * também respeita o mínimo desde a dose inválida. Conferidas na ordem
 * (data, id); sem data, contam mas não ocupam posição.
 */
function foraDoIntervaloMinimo(vacina: VacinaMotor, doses: ReadonlyArray<[number, RegistroMotor]>): number[] {
  const gap = RH.listaDeDias(vacina.dose_min_gap_days);
  const desde1 = RH.listaDeDias(vacina.dose_min_from_first_days);
  if (gap === null && desde1 === null) return [];
  const porData = [...doses].sort(([, x], [, y]) => {
    const dx = stringPhp(x.applied_at);
    const dy = stringPhp(y.applied_at);
    if (dx !== dy) return dx < dy ? -1 : 1;
    return intPhp(x.id ?? 0) - intPhp(y.id ?? 0);
  });
  const ok: RegistroMotor[] = [];
  const fora: number[] = [];
  let ultimaInvalida: string | null = null;
  for (const [i, d] of porData) {
    const data = stringPhp(d.applied_at);
    if (!dataDeCalendario(data)) continue;
    const k = ok.length;
    if (k > 0) {
      let base = stringPhp(ok[k - 1]!.applied_at);
      if (ultimaInvalida !== null && ultimaInvalida > base) base = ultimaInvalida;
      const limites = [
        gap?.[k] !== undefined ? deslocarDias(base, gap[k] - MOTOR.folgaIntervaloMinimo) : null,
        desde1?.[k] !== undefined
          ? deslocarDias(stringPhp(ok[0]!.applied_at), desde1[k] - MOTOR.folgaIntervaloMinimo)
          : null,
      ].filter((x): x is string => x !== null && x !== '');
      if (limites.length > 0 && data < maiorTexto(limites)) {
        fora.push(i);
        ultimaInvalida = data;
        continue;
      }
    }
    ok.push(d);
  }
  return fora;
}

/** splitByMinInterval: [válidas, inválidas], na ordem em que chegaram. */
function separarPorIntervaloMinimo(
  vacina: VacinaMotor,
  doses: readonly RegistroMotor[],
): [RegistroMotor[], RegistroMotor[]] {
  const fora = new Set(
    foraDoIntervaloMinimo(
      vacina,
      doses.map((d, i) => [i, d] as [number, RegistroMotor]),
    ),
  );
  return [doses.filter((_, i) => !fora.has(i)), doses.filter((_, i) => fora.has(i))];
}

/** secondSeriesStart: data da 1ª sorologia não reagente depois de completar o 1º esquema. */
function inicioDoSegundoEsquema(
  sorologias: readonly RegistroMotor[],
  doses: readonly RegistroMotor[],
  total: number,
  previo: boolean,
): string | null {
  const datas = ordenado(datasValidas(doses));
  const fimPrimeiro = previo ? '' : (datas[total - 1] ?? null);
  if (fimPrimeiro === null) return null;
  let inicio: string | null = null;
  for (const s of sorologias) {
    const ds = stringPhp(s.applied_at ?? '');
    if (
      dataDeCalendario(ds) &&
      minusculas(stringPhp(s.result)) === 'nao_reagente' &&
      ds >= fimPrimeiro &&
      (inicio === null || ds < inicio)
    ) {
      inicio = ds;
    }
  }
  return inicio;
}

/** scheduledNextDue: a próxima dose pelo calendário por dose do catálogo (V1); sem ele, null. */
export function proximaPeloCalendario(
  vacina: VacinaMotor,
  doses: readonly RegistroMotor[],
  invalidas: readonly RegistroMotor[] = [],
): string | null {
  const plano = RH.listaDeDias(vacina.dose_schedule_days);
  const n = doses.length;
  if (plano === null || n === 0 || plano[n] === undefined) return null;
  const datas = ordenado(datasValidas(doses));
  if (datas.length === 0) return null;
  const primeira = datas[0]!;
  const anterior = maiorTexto([...datas, ...datasValidas(invalidas)]);
  const gap = RH.listaDeDias(vacina.dose_min_gap_days) ?? [];
  const desde1 = RH.listaDeDias(vacina.dose_min_from_first_days) ?? [];
  const candidatas = [
    deslocarDias(primeira, plano[n] - plano[0]!),
    deslocarDias(anterior, gap[n] ?? 0),
    deslocarDias(primeira, desde1[n] ?? 0),
  ].filter((x): x is string => x !== null && x !== '');
  return candidatas.length > 0 ? maiorTexto(candidatas) : null;
}

/** nextDoseDue: calendário por dose (V1) ou prazo único pela contagem (V2), nunca antes dos mínimos. */
function proximaDose(
  vacina: VacinaMotor,
  serie: readonly RegistroMotor[],
  invalidas: readonly RegistroMotor[],
  ultima: RegistroMotor | null,
): string | null {
  if (ultima === null) return null;
  const agendada = proximaPeloCalendario(vacina, serie, invalidas);
  if (agendada !== null) return agendada;
  const [, proxima] = calcularDatas(vacina, serie.length, stringPhp(ultima.applied_at));
  const datas = ordenado(datasValidas(serie));
  if (proxima === null || datas.length === 0) return proxima;
  const n = serie.length;
  const anterior = maiorTexto([...datas, ...datasValidas(invalidas)]);
  const gap = RH.listaDeDias(vacina.dose_min_gap_days) ?? [];
  const desde1 = RH.listaDeDias(vacina.dose_min_from_first_days) ?? [];
  return maiorTexto(
    [
      proxima,
      gap[n] !== undefined ? deslocarDias(anterior, gap[n]) : null,
      desde1[n] !== undefined ? deslocarDias(datas[0]!, desde1[n]) : null,
    ].filter((x): x is string => x !== null && x !== ''),
  );
}

function anotar(out: AvaliacaoMotor, msg: string): void {
  out.note = out.note !== undefined ? `${out.note} ${msg}` : msg;
}

// ---------------------------------------------------------------------------
// evaluate
// ---------------------------------------------------------------------------

/**
 * Vaccine::evaluate: a situação de UMA vacina a partir dos registros dela
 * (na ordem do banco: applied_at, id). `hoje` = date('Y-m-d') de São Paulo.
 */
export function avaliarVacina(
  vacina: VacinaMotor,
  registros: readonly RegistroMotor[],
  hoje: string,
  opcoes: OpcoesMotor = {},
): AvaliacaoMotor {
  const corrigirV3 = opcoes.corrigirV3 ?? true;
  const corrigirV6 = opcoes.corrigirV6 ?? true;
  const total = Math.max(1, intPhp(vacina.doses_total));
  const usaSorologia = trimPhp(stringPhp(vacina.serology ?? '')) !== '';
  const exigeSorologia =
    usaSorologia && intPhp(vacina.serology_required ?? 0) === 1 && intPhp(vacina.booster_months ?? 0) === 0;

  let doses: RegistroMotor[] = [];
  let dispensa: RegistroMotor | null = null;
  let sorologia: RegistroMotor | null = null;
  const sorologias: RegistroMotor[] = [];
  let previo: RegistroMotor | null = null;
  for (const r of registros) {
    if (intPhp(r.verified ?? 1) !== 1) continue;
    if (r.kind === 'dose') doses.push(r);
    else if (r.kind === 'dispensa') dispensa = r;
    else if (r.kind === 'sorologia') {
      if (usaSorologia) {
        sorologia = r;
        sorologias.push(r);
      }
    } else if (r.kind === 'esquema_previo') previo = r;
  }
  let invalidas: RegistroMotor[] = [];
  if (!previo) [doses, invalidas] = separarPorIntervaloMinimo(vacina, doses);

  const inicioSegundo = exigeSorologia
    ? inicioDoSegundoEsquema(sorologias, doses, total, previo !== null)
    : null;
  if (inicioSegundo !== null) {
    const doSegundo = doses
      .map((d, i) => [i, d] as [number, RegistroMotor])
      .filter(([, d]) => stringPhp(d.applied_at) > inicioSegundo);
    const foraSegundo = new Set(foraDoIntervaloMinimo(vacina, doSegundo));
    if (foraSegundo.size > 0) {
      invalidas = [...invalidas, ...doses.filter((_, i) => foraSegundo.has(i))];
      doses = doses.filter((_, i) => !foraSegundo.has(i));
    }
  }
  const ultima = doses.length > 0 ? doses[doses.length - 1]! : null;

  const out: AvaliacaoMotor = {
    vaccine: vacina,
    records: [...registros],
    doses: doses.length,
    doses_total: total,
    last: ultima,
    valid_until:
      ultima && ultima.valid_until !== null && ultima.valid_until !== undefined
        ? stringPhp(ultima.valid_until)
        : null,
    next_due: null,
    status: 'pendente',
    // `(int) $r['verified'] === 0` (sem o ?? 1 do laço): ausente conta como não verificado, como no PHP.
    unverified: registros.filter((r) => intPhp(r.verified) === 0).length,
    serology: sorologia,
    inactive: intPhp(vacina.active ?? 1) === 0,
  };
  if (invalidas.length > 0) out.invalid_doses = invalidas;
  if (previo) out.prior_scheme = previo;

  if (dispensa) {
    out.status = 'nao_aplica';
    return out;
  }
  if (sorologia && minusculas(stringPhp(sorologia.result)) === 'reagente') {
    out.status = 'em_dia';
    return out;
  }
  if (invalidas.length > 0) {
    anotar(
      out,
      `${invalidas.length} dose(s) aplicada(s) antes do intervalo mínimo não conta(m) e precisa(m) ser repetida(s).`,
    );
  }
  const contadas = doses.length + (previo ? total : 0);
  const serie = inicioSegundo === null ? doses : doses.filter((d) => stringPhp(d.applied_at) > inicioSegundo);
  const segundoEmCurso = inicioSegundo !== null && serie.length > 0 && contadas < 2 * total;

  if (
    sorologia &&
    minusculas(stringPhp(sorologia.result)) === 'nao_reagente' &&
    !segundoEmCurso &&
    (!ultima || stringPhp(sorologia.applied_at) >= stringPhp(ultima.applied_at))
  ) {
    if (exigeSorologia && contadas >= 2 * total) {
      out.status = 'nao_respondedor';
      anotar(
        out,
        'Não respondedor: sorologia não reagente depois de 2 esquemas completos. Suscetível — não aplicar mais doses; ' +
          'em acidente com material biológico, seguir a conduta pós-exposição.',
      );
      return out;
    }
    out.status = 'incompleta';
    const intervalo = falsoPhp(vacina.next_dose_days) ? 30 : intPhp(vacina.next_dose_days);
    out.next_due = deslocarDias(stringPhp(sorologia.applied_at), intervalo);
    anotar(
      out,
      exigeSorologia
        ? `Sorologia não reagente: ${contadas > 0 ? 'refazer' : 'fazer'} o esquema (${total} doses) e repetir a sorologia ao final.`
        : 'Sorologia não reagente: dose extra e nova sorologia.',
    );
    return out;
  }
  if (doses.length === 0 && !previo) {
    out.status = intPhp(vacina.applies_to_all) === 1 && !out.inactive ? 'pendente' : 'nao_aplica';
    return out;
  }

  const alvo = inicioSegundo === null ? total : 2 * total;
  const mesesLidos = intPhp(vacina.booster_months ?? 0);
  const meses = corrigirV6 ? Math.max(0, mesesLidos) : mesesLidos;
  const completa = contadas >= alvo;

  if (!completa && !previo && ultima && intPhp(ultima.dose_number ?? 0) > doses.length + invalidas.length) {
    anotar(
      out,
      `Dose registrada como ${intPhp(ultima.dose_number)}ª sem as anteriores: ` +
        'registre as doses anteriores do comprovante (só doses comprovadas contam).',
    );
  }
  if (inicioSegundo !== null && !completa) {
    anotar(
      out,
      `Sorologia não reagente após o esquema: complete o 2º esquema (${serie.length} de ${total} doses) e repita a sorologia ao final.`,
    );
  }
  if (!completa && meses === 0) {
    out.status = 'incompleta';
    out.next_due = proximaDose(vacina, serie, invalidas, ultima);
    return out;
  }
  if (!completa && meses > 0) {
    out.status = 'incompleta';
    out.next_due = proximaDose(vacina, serie, invalidas, ultima);
    return out;
  }

  if (exigeSorologia && meses === 0) {
    out.status = 'incompleta';
    out.valid_until = ultima ? (falsoPhp(ultima.valid_until) ? null : stringPhp(ultima.valid_until)) : null;
    const datas = datasValidas(doses);
    out.serology_due = datas.length > 0 ? deslocarDias(maiorTexto(datas), MOTOR.diasSorologia) : null;
    const nomeSorologia = trimPhp(stringPhp(vacina.serology)).replace(/\.+$/, '');
    anotar(
      out,
      `Esquema completo: falta a sorologia pós-vacinal${inicioSegundo !== null ? ' do 2º esquema' : ''} — ${nomeSorologia}.`,
    );
    return out;
  }

  if (previo && !ultima && meses > 0) {
    out.status = 'pendente';
    anotar(
      out,
      'Esquema anterior completo (sem datas): registre a data do último reforço ou aplique o reforço.',
    );
    return out;
  }

  let validade = ultima ? (falsoPhp(ultima.valid_until) ? null : stringPhp(ultima.valid_until)) : null;
  let dataInvalida = false;
  if (validade === null && meses > 0 && ultima && !falsoPhp(ultima.applied_at)) {
    validade = somarMesesVacina(stringPhp(ultima.applied_at), meses);
    dataInvalida = validade === null;
  }
  out.valid_until = validade;
  const janela = meses >= MOTOR.mesesReforcoLongo ? MOTOR.diasAlertaLongo : MOTOR.diasAlerta;
  const limiteAlerta = deslocarDias(hoje, janela) ?? hoje;
  out.alert_days = janela;
  if (dataInvalida) {
    out.status = 'vencida';
    anotar(out, 'Data da última dose inválida: corrija o registro.');
  } else if (validade === null) {
    if (corrigirV3 && meses > 0) {
      // V3 (só no app): com reforço e sem data/validade na última dose não dá para saber se ainda vale.
      out.status = 'pendente';
      anotar(out, 'Última dose sem data: confira o comprovante.');
    } else {
      out.status = 'em_dia';
    }
  } else if (validade < hoje) {
    out.status = 'vencida';
  } else if (validade <= limiteAlerta) {
    out.status = 'vencendo';
  } else {
    out.status = 'em_dia';
  }
  return out;
}

// ---------------------------------------------------------------------------
// evaluateEmployee e summarize
// ---------------------------------------------------------------------------

/**
 * Vaccine::evaluateEmployee: as vacinas do catálogo ATIVO, na ordem dele, e
 * depois as inativas (do catálogo inteiro, na ordem dele) em que o
 * funcionário tem registro. `registros` agrupados por vaccine_id.
 */
export function avaliarFuncionario(
  catalogoAtivo: readonly VacinaMotor[],
  catalogoInteiro: readonly VacinaMotor[],
  registros: ReadonlyMap<number, readonly RegistroMotor[]>,
  hoje: string,
  opcoes: OpcoesMotor = {},
): Array<[number, AvaliacaoMotor]> {
  const out: Array<[number, AvaliacaoMotor]> = [];
  const ids = new Set<number>();
  for (const v of catalogoAtivo) {
    const id = intPhp(v.id);
    ids.add(id);
    out.push([id, avaliarVacina(v, registros.get(id) ?? [], hoje, opcoes)]);
  }
  const faltam = [...registros.keys()].filter((id) => !ids.has(id));
  if (faltam.length > 0) {
    for (const v of catalogoInteiro) {
      const id = intPhp(v.id);
      if (faltam.includes(id)) out.push([id, avaliarVacina(v, registros.get(id) ?? [], hoje, opcoes)]);
    }
  }
  return out;
}

/** Vaccine::summarize: contagem por situação (todas as situações, na ordem do PHP). */
export function resumir(
  avaliacao: ReadonlyArray<[number, AvaliacaoMotor]>,
): Record<RH.SituacaoVacina, number> {
  const z = Object.fromEntries(RH.SITUACOES_VACINA.map((s) => [s, 0])) as Record<RH.SituacaoVacina, number>;
  for (const [, e] of avaliacao) z[e.status]++;
  return z;
}

/** A forma que a API devolve à tela (RH.AvaliacaoVacina). */
export function paraTela(id: number, e: AvaliacaoMotor): RH.AvaliacaoVacina {
  const u = e.last;
  return {
    vacinaId: id,
    vacina: stringPhp(e.vaccine.name),
    categoria: stringPhp(e.vaccine.category),
    inativa: e.inactive,
    aplicaATodos: intPhp(e.vaccine.applies_to_all) === 1,
    situacao: e.status,
    doses: e.doses,
    dosesTotal: e.doses_total,
    ultima: u
      ? {
          id: intPhp(u.id),
          aplicadaEm: dataDeCalendario(stringPhp(u.applied_at)) ? stringPhp(u.applied_at) : null,
          validade: dataDeCalendario(stringPhp(u.valid_until)) ? stringPhp(u.valid_until) : null,
        }
      : null,
    validade: e.valid_until && dataDeCalendario(e.valid_until) ? e.valid_until : null,
    proximaDose: e.next_due,
    diasAlerta: e.alert_days ?? null,
    naoVerificados: e.unverified,
    dosesInvalidas: e.invalid_doses?.length ?? 0,
    sorologiaPendente: e.serology_due ?? null,
    esquemaPrevio: e.prior_scheme !== undefined,
    nota: e.note ?? null,
  };
}
