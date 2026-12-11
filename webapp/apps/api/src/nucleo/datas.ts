/**
 * Porte de Core\Datas (core/src/Datas.php) — as contas com MESES DE
 * CALENDÁRIO aprovadas nos itens D1 e D2 de
 * docs/analise-comportamentos-legado.md: somar meses fica no último dia do
 * mês de destino quando o dia não existe nele (31/08 + 6 = 28/02, ou 29/02 em
 * ano bissexto), a mesma conta do DATE_ADD(..., INTERVAL N MONTH) do MariaDB.
 *
 * Calendário gregoriano proléptico, como o DateTime do PHP (o ano 0027 da
 * validade digitada com dois dígitos — DP-24 — continua valendo).
 * Diferencial: test/diferencial/documentos-regras.test.ts.
 */

export interface Dia {
  ano: number;
  mes: number;
  dia: number;
}

function bissexto(ano: number): boolean {
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
}

/** Dias do mês (1-12) no ano dado. */
export function diasNoMes(ano: number, mes: number): number {
  if (mes === 2) return bissexto(ano) ? 29 : 28;
  return [4, 6, 9, 11].includes(mes) ? 30 : 31;
}

/**
 * Core\Datas::dia(): 'AAAA-MM-DD' de calendário real, com ano a partir de 1;
 * qualquer outra coisa (vazio, 2027-02-30, 2027-2-1, com hora) → null. O
 * createFromFormat('!Y-m-d') do PHP + a volta por format('Y-m-d') exigem o
 * texto exato, com mês e dia de dois dígitos.
 */
export function diaValido(data: string): Dia | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  if (!m) return null;
  const ano = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  if (ano < 1 || mes < 1 || mes > 12 || dia < 1 || dia > diasNoMes(ano, mes)) return null;
  return { ano, mes, dia };
}

/** format('Y-m-d') do PHP: o ano com pelo menos 4 dígitos (5 depois de 9999). */
export function formatarDia(d: Dia): string {
  const ano = d.ano < 0 ? `-${String(-d.ano).padStart(4, '0')}` : String(d.ano).padStart(4, '0');
  return `${ano}-${String(d.mes).padStart(2, '0')}-${String(d.dia).padStart(2, '0')}`;
}

/**
 * Core\Datas::somarMeses(): soma (ou subtrai) meses de calendário a
 * 'AAAA-MM-DD'; dia que não existe no mês de destino fica no último dia dele.
 * Data inválida → null. O ano pode passar de 9999 (o PHP escreve com 5
 * dígitos e o banco recusa a data: quem grava trata — PD18).
 */
export function somarMeses(data: string, meses: number): string | null {
  const d = diaValido(data);
  if (!d || !Number.isSafeInteger(meses)) return null;
  const total = d.ano * 12 + (d.mes - 1) + meses;
  const ano = Math.floor(total / 12);
  const mes = total - ano * 12 + 1;
  const dia = Math.min(d.dia, diasNoMes(ano, mes));
  return formatarDia({ ano, mes, dia });
}

/** Dias desde 1970-01-01 no calendário gregoriano proléptico (days_from_civil). */
function diasCivis(ano: number, mes: number, dia: number): number {
  const a = mes <= 2 ? ano - 1 : ano;
  const era = Math.floor(a / 400);
  const anoDaEra = a - era * 400;
  const diaDoAno = Math.floor((153 * (mes + (mes > 2 ? -3 : 9)) + 2) / 5) + dia - 1;
  const diaDaEra = anoDaEra * 365 + Math.floor(anoDaEra / 4) - Math.floor(anoDaEra / 100) + diaDoAno;
  return era * 146097 + diaDaEra - 719468;
}

/** date('Y-m-d') no fuso do sistema (America/Sao_Paulo), o "hoje" do PHP e do CURDATE() da conexão. */
export function hojeSaoPaulo(agora = new Date()): string {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(agora);
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${v('year')}-${v('month')}-${v('day')}`;
}

/**
 * days_until() do módulo (includes/helpers.php:343): dias de calendário de
 * hoje até a data 'AAAA-MM-DD' (negativo = já passou). Data que não é um dia
 * válido → null.
 */
export function diasAte(data: string, hoje = hojeSaoPaulo()): number | null {
  const alvo = /^(\d{4})-(\d{2})-(\d{2})/.exec(data);
  const h = /^(\d{4})-(\d{2})-(\d{2})/.exec(hoje);
  if (!alvo || !h) return null;
  return (
    diasCivis(Number(alvo[1]), Number(alvo[2]), Number(alvo[3])) -
    diasCivis(Number(h[1]), Number(h[2]), Number(h[3]))
  );
}
