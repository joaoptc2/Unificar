/**
 * Regras da Busca Fonada da CCIH — porte de modules/enfermagem/lib.php
 * (docs/porte-enfermagem.md, EF7–EF24). Funções PURAS: nada de banco nem de
 * relógio; quem chama passa o "hoje" de São Paulo e a configuração lida de
 * settings (EF8, EF9). São elas que o golden da caracterização compara
 * (test/diferencial/enfermagem-golden.test.ts).
 *
 * As linhas chegam como o PHP as recebe: do banco (números, textos, NULL)
 * ou, no golden, com valores fora do domínio do banco ('1' em texto, true,
 * 2, '0000-00-00'). As comparações seguem as coerções do PHP: `(int) … === 1`
 * (intPhp), `empty()` (vazioPhp), `?? null`, `(string)` (textoPhp) e `===`
 * de texto.
 *
 * Divergências aplicadas aqui (só no app): XE10 (somarDias recusa data que
 * não é AAAA-MM-DD de calendário, D3–D5, D7), PE8 (data da cirurgia
 * ilegível → datas derivadas vazias, "Ligar" e retornos "vencido") e XE11
 * (C5: indicadores recusam mês fora de 1–12). C14 continua em aberto (PE9):
 * a cirurgia é o dia 0 (data + N).
 */
import { Enfermagem, trimPhp } from '@unificar/shared';
import { diaValido, diasNoMes, formatarDia, type Dia } from '../../nucleo/datas';

const E = Enfermagem;

/** Um valor como o PHP o recebe da linha (banco ou memória). */
export type ValorPhp = string | number | boolean | null | undefined;

/**
 * Uma linha de enf_cirurgias com as colunas que as regras leem (nomes do
 * schema Drizzle). Coluna ausente vale NULL, como o `?? null` do PHP.
 */
export interface CirurgiaRegras {
  dataCirurgia?: ValorPhp;
  protese?: ValorPhp;
  prazoDias?: ValorPhp;
  contatoData?: ValorPhp;
  febre?: ValorPhp;
  vermelhidao?: ValorPhp;
  dor?: ValorPhp;
  secrecao?: ValorPhp;
  feridaAbriu?: ValorPhp;
  antibiotico?: ValorPhp;
  retornoMedico?: ValorPhp;
  contato60Data?: ValorPhp;
  contato60Resultado?: ValorPhp;
  contato60Sinais?: ValorPhp;
  contato90Data?: ValorPhp;
  contato90Resultado?: ValorPhp;
  contato90Sinais?: ValorPhp;
  classificacao?: ValorPhp;
  notificado?: ValorPhp;
}

/** Uma linha de enf_tentativas com as colunas que as regras leem. */
export interface TentativaRegras {
  fase?: ValorPhp;
  data?: ValorPhp;
  resultado?: ValorPhp;
  sucesso?: ValorPhp;
}

/** O que as regras leem de settings (EF8, EF9), já interpretado. */
export interface ConfigRegras {
  /** Resultados que encerram a vigilância (só os válidos, na ordem da configuração). */
  encerram: readonly string[];
  /** As 7 respostas obrigatórias no questionário. */
  exigeTodas: boolean;
}

// ---------------------------------------------------------------------------
// Coerções do PHP
// ---------------------------------------------------------------------------

/** (int) do PHP: null/false → 0, true → 1, número truncado, texto pelo prefixo numérico. */
export function intPhp(v: ValorPhp): number {
  if (v === null || v === undefined || v === false) return 0;
  if (v === true) return 1;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : 0;
  const m = /^[ \t\n\r\v\f]*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(v);
  if (!m?.[1]) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

/** empty() do PHP para um valor escalar: null, false, 0, 0.0, '' e '0'. */
export function vazioPhp(v: ValorPhp): boolean {
  return v === null || v === undefined || v === false || v === 0 || v === '' || v === '0';
}

/** (string) do PHP para um valor escalar. */
export function textoPhp(v: ValorPhp): string {
  if (v === null || v === undefined || v === false) return '';
  if (v === true) return '1';
  return String(v);
}

/** strtolower() do PHP 8: só as letras ASCII. */
export function minusculasAscii(t: string): string {
  return t.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

// ---------------------------------------------------------------------------
// Configuração (EF8, EF9)
// ---------------------------------------------------------------------------

export interface LeituraEncerram {
  /** Os itens lidos (minúsculas, aparados, sem vazios e sem repetidos). */
  lidos: string[];
  /** Os que valem: chaves de resultado sem sucesso (enf_resultados_terminais). */
  validos: string[];
  /** Os que não valem (enf_resultados_terminais_ignorados). */
  ignorados: string[];
}

function ehChaveResultado(k: string): k is Enfermagem.ChaveResultado {
  return Object.hasOwn(E.RESULTADOS_CONTATO, k);
}

/**
 * enf.resultados_encerram (lib.php:61-85). `valor` undefined = chave ausente
 * ou NULL em settings → o padrão; '' → nenhum resultado encerra.
 */
export function lerResultadosQueEncerram(valor: string | undefined): LeituraEncerram {
  const cfg = valor ?? E.CONFIGURACOES_ENFERMAGEM.resultadosEncerram.padrao;
  const lidos: string[] = [];
  for (const parte of cfg.split(',')) {
    const k = minusculasAscii(trimPhp(parte));
    if (k !== '' && !lidos.includes(k)) lidos.push(k);
  }
  const validos = lidos.filter((k) => ehChaveResultado(k) && !E.RESULTADOS_CONTATO[k].sucesso);
  const ignorados = lidos.filter((k) => !validos.includes(k));
  return { lidos, validos, ignorados };
}

/** enf.questionario_exige_todas (lib.php:108-112): '0', 'nao', 'não', 'false', 'off' desligam. */
export function lerExigeTodas(valor: string | undefined): boolean {
  const v = trimPhp(valor ?? E.CONFIGURACOES_ENFERMAGEM.questionarioExigeTodas.padrao).toLowerCase();
  return !(E.CONFIGURACOES_ENFERMAGEM.questionarioExigeTodas.desligam as readonly string[]).includes(v);
}

/** enf_rotulo_encerrado (lib.php:88-97). */
export function rotuloEncerrado(encerram: readonly string[]): string {
  if (encerram.length === 0) return 'Encerrado (nenhum resultado encerra)';
  const nomes = encerram.map((k) => (ehChaveResultado(k) ? E.NOMES_NO_ROTULO_ENCERRADO[k] : undefined) ?? k);
  return `Encerrado (${nomes.join(' / ')})`;
}

// ---------------------------------------------------------------------------
// Resultados (EF7)
// ---------------------------------------------------------------------------

/** enf_resultado_sucesso (lib.php:43-46): chave desconhecida = não falou. */
export function resultadoDeSucesso(chave: string): boolean {
  return ehChaveResultado(chave) && E.RESULTADOS_CONTATO[chave].sucesso;
}

/** Rótulo do resultado, ou a própria chave quando desconhecida (paciente.php:331). */
export function rotuloDoResultado(chave: string): string {
  return ehChaveResultado(chave) ? E.RESULTADOS_CONTATO[chave].rotulo : chave;
}

// ---------------------------------------------------------------------------
// Datas (EF11–EF14)
// ---------------------------------------------------------------------------

/** enf_prazo_dias (lib.php:184-187). */
export function prazoDias(protese: boolean): number {
  return protese ? E.PRAZO_COM_PROTESE : E.PRAZO_SEM_PROTESE;
}

/** Dias desde 1970-01-01 (days_from_civil, calendário gregoriano proléptico). */
function diasCivis(d: Dia): number {
  const a = d.mes <= 2 ? d.ano - 1 : d.ano;
  const era = Math.floor(a / 400);
  const anoDaEra = a - era * 400;
  const diaDoAno = Math.floor((153 * (d.mes + (d.mes > 2 ? -3 : 9)) + 2) / 5) + d.dia - 1;
  const diaDaEra = anoDaEra * 365 + Math.floor(anoDaEra / 4) - Math.floor(anoDaEra / 100) + diaDoAno;
  return era * 146097 + diaDaEra - 719468;
}

/** O inverso (civil_from_days). */
function diaDeCivis(z0: number): Dia {
  const z = z0 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const dia = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const mes = mp < 10 ? mp + 3 : mp - 9;
  return { ano: yoe + era * 400 + (mes <= 2 ? 1 : 0), mes, dia };
}

/**
 * enf_add_dias (lib.php:198-202) com o sinal certo (D8). Só 'AAAA-MM-DD' de
 * calendário real; qualquer outra coisa → null (XE10: o PHP devolvia a
 * própria entrada — "abc" + 30 = "abc" — e normalizava dia inexistente).
 */
export function somarDias(data: ValorPhp, dias: number): string | null {
  if (typeof data !== 'string' || !Number.isSafeInteger(dias)) return null;
  const d = diaValido(data);
  return d ? formatarDia(diaDeCivis(diasCivis(d) + dias)) : null;
}

/** checkdate() do PHP: mês 1–12, dia do mês, ano 1–32767. */
export function checkdate(mes: number, dia: number, ano: number): boolean {
  return ano >= 1 && ano <= 32767 && mes >= 1 && mes <= 12 && dia >= 1 && dia <= diasNoMes(ano, mes);
}

/**
 * enf_data_valida (lib.php:227-238): a validação única das datas digitadas
 * (EF13). Só AAAA-MM-DD (aparado), de calendário real, com ano de 2000 até
 * o ano que vem (o de `hoje`). Devolve o texto aparado ou null.
 */
export function dataValida(texto: string, hoje: string): string | null {
  const v = trimPhp(texto);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return null;
  const ano = Number(m[1]);
  if (!checkdate(Number(m[2]), Number(m[3]), ano) || ano < E.ANO_MINIMO || ano > E.anoMaximo(hoje)) {
    return null;
  }
  return v;
}

/** Data de calendário real, como o $real de enf_antes_de (o $ do PCRE aceita um \n final). */
export function dataDeCalendario(d: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})\n?$/.exec(d);
  return m !== null && checkdate(Number(m[2]), Number(m[3]), Number(m[1]));
}

/**
 * enf_antes_de (lib.php:246-251): `data` é antes do `marco`? Só datas de
 * calendário reais; vazia, zerada, ilegível ou marco ausente → false (C2).
 */
export function antesDe(data: string, marco: string | null): boolean {
  return marco !== null && dataDeCalendario(data) && dataDeCalendario(marco) && data < marco;
}

/** `hoje >= marco` do PHP; marco ausente (data ilegível, PE8) conta como já passado. */
function jaChegou(hoje: string, marco: string | null): boolean {
  return marco === null || hoje >= marco;
}

// ---------------------------------------------------------------------------
// Encerramento, status, questionário e alerta (EF15–EF19)
// ---------------------------------------------------------------------------

/** enf_encerrada (lib.php:258-269). */
export function encerrada(
  c: CirurgiaRegras,
  tentativas: readonly TentativaRegras[],
  encerram: readonly string[],
): boolean {
  if (encerram.length === 0) return false;
  const resultados = [
    ...tentativas.map((t) => textoPhp(t.resultado ?? '')),
    textoPhp(c.contato60Resultado ?? ''),
    textoPhp(c.contato90Resultado ?? ''),
  ];
  return resultados.some((r) => encerram.includes(r));
}

/** enf_obito_relatado (lib.php:272-277). */
export function obitoRelatado(c: CirurgiaRegras, tentativas: readonly TentativaRegras[]): boolean {
  return (
    tentativas.some((t) => textoPhp(t.resultado ?? '') === 'faleceu') ||
    (c.contato60Resultado ?? null) === 'faleceu' ||
    (c.contato90Resultado ?? null) === 'faleceu'
  );
}

/** As tentativas da fase d30 (fase ausente = d30) não antes do marco (lib.php:359-360). */
function tentativasD30(tentativas: readonly TentativaRegras[], marco: string | null): TentativaRegras[] {
  return tentativas.filter((t) => (t.fase ?? 'd30') === 'd30' && !antesDe(textoPhp(t.data ?? ''), marco));
}

/** enf_status (lib.php:353-376), nesta ordem (EF17). */
export function statusDe(
  c: CirurgiaRegras,
  tentativas: readonly TentativaRegras[],
  hoje: string,
  encerram: readonly string[],
): Enfermagem.ChaveStatus {
  const marco = somarDias(c.dataCirurgia, E.MARCO_CONTATO_DIAS);
  if (!vazioPhp(c.contatoData) && !antesDe(textoPhp(c.contatoData), marco)) return 'realizado';
  const d30 = tentativasD30(tentativas, marco);
  if (d30.some((t) => intPhp(t.sucesso) === 1)) return 'realizado';
  if (encerrada(c, tentativas, encerram)) return 'encerrado';
  if (d30.length >= 3) return 'nao_localizado';
  if (d30.length > 0) return 'em_andamento';
  return jaChegou(hoje, marco) ? 'ligar' : 'aguardando';
}

const RESPOSTAS: readonly (keyof CirurgiaRegras)[] = [
  'febre',
  'vermelhidao',
  'dor',
  'secrecao',
  'feridaAbriu',
  'antibiotico',
  'retornoMedico',
];

/** enf_questionario_preenchido (lib.php:384-395). */
export function questionarioPreenchido(c: CirurgiaRegras): boolean {
  if (!vazioPhp(c.contatoData)) return true;
  return RESPOSTAS.some((k) => c[k] !== null && c[k] !== undefined);
}

/** enf_alerta (lib.php:417-450): triagem, não diagnóstico (EF19). */
export function alertaDe(c: CirurgiaRegras): Enfermagem.ChaveAlerta {
  if (intPhp(c.contato60Sinais) === 1 || intPhp(c.contato90Sinais) === 1) return 'vermelho';
  if (!questionarioPreenchido(c)) return '';
  let fortes = 0;
  if ((c.secrecao ?? '') === 'pus') fortes++;
  if (intPhp(c.feridaAbriu) === 1) fortes++;
  if (c.retornoMedico === 'reinternacao' || c.retornoMedico === 'reoperacao') fortes++;
  let leves = 0;
  if (intPhp(c.febre) === 1) leves++;
  if (intPhp(c.vermelhidao) === 1) leves++;
  if (intPhp(c.dor) === 1) leves++;
  if ((c.secrecao ?? '') === 'clara') leves++;
  if (intPhp(c.antibiotico) === 1) leves++;
  if ((c.retornoMedico ?? '') === 'extra') leves++;
  if (fortes > 0 || leves >= 2) return 'vermelho';
  if (leves === 1) return 'amarelo';
  return 'verde';
}

// ---------------------------------------------------------------------------
// Derivação (EF16)
// ---------------------------------------------------------------------------

export interface Derivado {
  protese: boolean;
  ligarAPartir: string | null;
  vigiarAte: string | null;
  ligar60: string | null;
  ligar90: string | null;
  status: Enfermagem.ChaveStatus;
  alerta: Enfermagem.ChaveAlerta;
  r60: Enfermagem.ChaveEstadoRetorno;
  r90: Enfermagem.ChaveEstadoRetorno;
  /** Contato de 30 dias gravado antes do marco (paciente.php:261). */
  contatoAntecipado: boolean;
  /** A data da cirurgia gravada não é de calendário (PE8). */
  dataCirurgiaInvalida: boolean;
}

/** enf_derivar (lib.php:288-334), calculado na hora, nunca gravado. */
export function derivar(
  c: CirurgiaRegras,
  tentativas: readonly TentativaRegras[],
  hoje: string,
  encerram: readonly string[],
): Derivado {
  const data = c.dataCirurgia;
  const protese = intPhp(c.protese) === 1;
  const ligarAPartir = somarDias(data, E.MARCO_CONTATO_DIAS);
  const ligar60 = somarDias(data, 60);
  const ligar90 = somarDias(data, 90);
  const status = statusDe(c, tentativas, hoje, encerram);
  // Óbito relatado em qualquer ligação: a CCIH precisa saber no mesmo dia.
  const alerta = obitoRelatado(c, tentativas) ? 'vermelho' : alertaDe(c);
  const fechada = encerrada(c, tentativas, encerram);
  const retorno = (dataRetorno: ValorPhp, resultado: ValorPhp, marco: string | null) => {
    const res = resultado ?? null;
    const falou = !vazioPhp(dataRetorno) && (res === null || resultadoDeSucesso(textoPhp(res)));
    if (falou && !antesDe(textoPhp(dataRetorno), marco)) return 'realizado' as const;
    if (fechada) return 'encerrado' as const;
    return jaChegou(hoje, marco) ? ('vencido' as const) : ('aguardando' as const);
  };
  return {
    protese,
    ligarAPartir,
    vigiarAte: somarDias(data, intPhp(c.prazoDias)),
    ligar60,
    ligar90,
    status,
    alerta,
    r60: protese ? retorno(c.contato60Data, c.contato60Resultado, ligar60) : 'na',
    r90: protese ? retorno(c.contato90Data, c.contato90Resultado, ligar90) : 'na',
    contatoAntecipado: !vazioPhp(c.contatoData) && antesDe(textoPhp(c.contatoData), ligarAPartir),
    dataCirurgiaInvalida: typeof data !== 'string' || diaValido(data) === null,
  };
}

// ---------------------------------------------------------------------------
// Indicadores (EF23)
// ---------------------------------------------------------------------------

export type Contagem = Enfermagem.ContagemIndicadores;
type Contadores = Record<Enfermagem.ChaveContagem, number>;

/** Os contadores zerados, na ordem de enf_contar (lib.php:531-549). */
export function novaContagem(): Contadores {
  return Object.fromEntries(E.CHAVES_CONTAGEM.map((k) => [k, 0])) as Contadores;
}

const CLASSIFICACAO_PARA_CHAVE: Readonly<Record<string, Enfermagem.ChaveContagem>> = {
  sem_infeccao: 'cl_sem',
  em_investigacao: 'cl_inv',
  isc_superficial: 'cl_sup',
  isc_profunda: 'cl_prof',
  isc_orgao: 'cl_orgao',
  outra: 'cl_outra',
};

/**
 * Soma uma cirurgia (com as tentativas dela) aos contadores — o corpo do laço
 * de enf_contar. `totalTentativas` é quantas tentativas a cirurgia tem quando
 * a lista vem agrupada (consultas.ts, tentativasEmBloco); sem ele, o tamanho
 * da lista.
 */
export function somarNaContagem(
  z: Contadores,
  c: CirurgiaRegras,
  tentativas: readonly TentativaRegras[],
  hoje: string,
  encerram: readonly string[],
  totalTentativas: number = tentativas.length,
): void {
  const d = derivar(c, tentativas, hoje, encerram);
  z.cirurgias++;
  if (d.protese) z.com_protese++;
  else z.sem_protese++;
  z[d.status]++;
  z.tent_total += totalTentativas;
  if (questionarioPreenchido(c)) {
    if (intPhp(c.febre) === 1) z.febre++;
    if (intPhp(c.vermelhidao) === 1) z.vermelhidao++;
    if (intPhp(c.dor) === 1) z.dor++;
    if ((c.secrecao ?? '') === 'pus') z.sec_pus++;
    if ((c.secrecao ?? '') === 'clara') z.sec_clara++;
    if (intPhp(c.feridaAbriu) === 1) z.ferida++;
    if (intPhp(c.antibiotico) === 1) z.antibiotico++;
    if ((c.retornoMedico ?? '') === 'extra') z.extra++;
    if ((c.retornoMedico ?? '') === 'reinternacao') z.reinternacao++;
    if ((c.retornoMedico ?? '') === 'reoperacao') z.reoperacao++;
  }
  if (d.alerta === 'vermelho') z.a_vermelho++;
  else if (d.alerta === 'amarelo') z.a_amarelo++;
  else if (d.alerta === 'verde') z.a_verde++;
  if (d.protese) {
    if (d.r60 === 'realizado') z.c60_ok++;
    else if (d.r60 === 'vencido') z.c60_venc++;
    if (intPhp(c.contato60Sinais) === 1) z.c60_sinais++;
    if (d.r90 === 'realizado') z.c90_ok++;
    else if (d.r90 === 'vencido') z.c90_venc++;
    if (intPhp(c.contato90Sinais) === 1) z.c90_sinais++;
  }
  const classificacao = c.classificacao ?? '';
  const chave = typeof classificacao === 'string' ? CLASSIFICACAO_PARA_CHAVE[classificacao] : undefined;
  if (chave) z[chave]++;
  if ((E.CLASSIFICACOES_ISC as readonly unknown[]).includes(classificacao)) {
    z.isc_total++;
    if (d.protese) z.isc_protese++;
    if ((c.notificado ?? '') !== 'sim') z.isc_nao_notif++;
  }
  if ((c.notificado ?? '') === 'sim') z.notificados++;
}

/** Os três percentuais (0 quando o divisor é 0) — o fim de enf_contar. */
export function fecharContagem(z: Contadores): Contagem {
  return {
    ...z,
    pct_vigilancia: z.cirurgias > 0 ? z.realizado / z.cirurgias : 0,
    taxa_isc: z.cirurgias > 0 ? z.isc_total / z.cirurgias : 0,
    taxa_isc_protese: z.com_protese > 0 ? z.isc_protese / z.com_protese : 0,
  };
}

/** enf_contar (lib.php:529-617) sobre linhas já carregadas. */
export function contar(
  linhas: readonly { cirurgia: CirurgiaRegras; tentativas: readonly TentativaRegras[]; total?: number }[],
  hoje: string,
  encerram: readonly string[],
): Contagem {
  const z = novaContagem();
  for (const l of linhas) somarNaContagem(z, l.cirurgia, l.tentativas, hoje, encerram, l.total);
  return fecharContagem(z);
}

/** Mês recusado pelos indicadores (XE11, C5): o PHP lançava TypeError com 13 e invertia o período com 0. */
export class MesInvalido extends Error {
  constructor() {
    super('mês fora de 1 a 12');
    this.name = 'MesInvalido';
  }
}

/** O 1º e o último dia do mês (o período de enf_indicadores, lib.php:510-511). */
export function periodoDoMes(mes: number, ano: number): { inicio: string; fim: string } {
  if (!Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(ano) || ano < 1) {
    throw new MesInvalido();
  }
  return {
    inicio: formatarDia({ ano, mes, dia: 1 }),
    fim: formatarDia({ ano, mes, dia: diasNoMes(ano, mes) }),
  };
}

// ---------------------------------------------------------------------------
// Celular (EF20) e cortes de texto
// ---------------------------------------------------------------------------

/** enf_celular (lib.php:493-496) + mb_substr(…, 0, 20): só os dígitos, até 20. */
export function soDigitosDoCelular(bruto: string): string {
  return bruto.replace(/\D+/g, '').slice(0, E.TAMANHOS.celular);
}

/** mb_substr($t, 0, $n): os primeiros n caracteres (pontos de código, como o VARCHAR conta). */
export function cortar(texto: string, n: number): string {
  let i = 0;
  let cps = 0;
  while (i < texto.length && cps < n) {
    const c = texto.codePointAt(i)!;
    i += c > 0xffff ? 2 : 1;
    cps++;
  }
  return i >= texto.length ? texto : texto.slice(0, i);
}

// ---------------------------------------------------------------------------
// Ordem natural sem caixa (sort com SORT_NATURAL | SORT_FLAG_CASE, EF21)
// ---------------------------------------------------------------------------

const codificador = new TextEncoder();

function ehDigito(b: number | undefined): boolean {
  return b !== undefined && b >= 0x30 && b <= 0x39;
}

function ehEspacoC(b: number | undefined): boolean {
  return b === 0x20 || (b !== undefined && b >= 0x09 && b <= 0x0d);
}

/**
 * strnatcmp_ex do PHP (ext/standard/strnatcmp.c), sobre os bytes UTF-8 e com
 * toupper só ASCII (o locale "C" do PHP 8): zeros à esquerda pulados no
 * início, espaços consecutivos pulados, sequências de dígitos comparadas
 * pelo valor (alinhadas à direita) ou como fração (com zero à esquerda).
 */
export function comparacaoNaturalSemCaixa(a: string, b: string): number {
  return comparacaoNaturalDeBytes(codificador.encode(a), codificador.encode(b));
}

/** A mesma comparação sobre os bytes UTF-8 já codificados (carga1-06: codifica uma vez por nome). */
function comparacaoNaturalDeBytes(x: Uint8Array, y: Uint8Array): number {
  if (x.length === 0 || y.length === 0) return x.length === y.length ? 0 : x.length > y.length ? 1 : -1;
  let ia = 0;
  let ib = 0;
  let inicio = true;
  for (;;) {
    let ca = x[ia];
    let cb = y[ib];
    while (inicio && ca === 0x30 && ia + 1 < x.length && ehDigito(x[ia + 1])) ca = x[++ia];
    while (inicio && cb === 0x30 && ib + 1 < y.length && ehDigito(y[ib + 1])) cb = y[++ib];
    inicio = false;
    while (ehEspacoC(ca)) ca = x[++ia];
    while (ehEspacoC(cb)) cb = y[++ib];
    if (ehDigito(ca) && ehDigito(cb)) {
      const fracao = ca === 0x30 || cb === 0x30;
      const r = fracao ? compararEsquerda() : compararDireita();
      if (r !== 0) return r;
      if (ia >= x.length && ib >= y.length) return 0;
      if (ia >= x.length) return -1;
      if (ib >= y.length) return 1;
      ca = x[ia];
      cb = y[ib];
    }
    const ua = ca !== undefined && ca >= 0x61 && ca <= 0x7a ? ca - 32 : (ca ?? 0);
    const ub = cb !== undefined && cb >= 0x61 && cb <= 0x7a ? cb - 32 : (cb ?? 0);
    if (ua < ub) return -1;
    if (ua > ub) return 1;
    ia++;
    ib++;
    if (ia >= x.length && ib >= y.length) return 0;
    if (ia >= x.length) return -1;
    if (ib >= y.length) return 1;
  }

  function compararDireita(): number {
    let vies = 0;
    for (; ; ia++, ib++) {
      const da = ia < x.length && ehDigito(x[ia]);
      const db = ib < y.length && ehDigito(y[ib]);
      if (!da && !db) return vies;
      if (!da) return -1;
      if (!db) return 1;
      if (x[ia]! < y[ib]!) {
        if (!vies) vies = -1;
      } else if (x[ia]! > y[ib]!) {
        if (!vies) vies = 1;
      }
    }
  }

  function compararEsquerda(): number {
    for (; ; ia++, ib++) {
      const da = ia < x.length && ehDigito(x[ia]);
      const db = ib < y.length && ehDigito(y[ib]);
      if (!da && !db) return 0;
      if (!da) return -1;
      if (!db) return 1;
      if (x[ia]! < y[ib]!) return -1;
      if (x[ia]! > y[ib]!) return 1;
    }
  }
}

/**
 * enf_medicos (lib.php:478-490): os ativos da lista (já na ordem ordem, nome)
 * mais os nomes já usados nas cirurgias que não estão nela (comparação exata,
 * com caixa — PDE10), sem vazios, em ordem natural sem caixa (sort estável).
 *
 * Linear na junção e com cada nome codificado uma vez antes da ordenação
 * (carga1-06): o in_array do PHP (e o includes de antes) é O(ativos ×
 * usados); com 10 000 nomes, cada abertura da lista e do cadastro travava o
 * laço do processo ~1 s. A saída é a mesma.
 */
export function sugestoesDeMedicos(ativos: readonly string[], usados: readonly string[]): string[] {
  const nomes = [...ativos];
  const vistos = new Set(nomes);
  for (const u of usados) {
    if (u !== '' && !vistos.has(u)) {
      vistos.add(u);
      nomes.push(u);
    }
  }
  return nomes
    .map((nome) => ({ nome, bytes: codificador.encode(nome) }))
    .sort((a, b) => comparacaoNaturalDeBytes(a.bytes, b.bytes))
    .map((n) => n.nome);
}
