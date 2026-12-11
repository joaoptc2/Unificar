/**
 * format_date() e format_datetime() do PHP (M/includes/helpers.php:202-210):
 * date('d/m/Y', strtotime($d)). O strtotime NORMALIZA a data: dia 0 recua
 * para o último dia do mês anterior, mês 0 para dezembro do ano anterior, e
 * o "0000-00-00" do legado vira 30/11/-0001 (fid-09). O MariaDB do VPS aceita
 * gravar essas datas (o sql_mode não tem NO_ZERO_IN_DATE) e o PHP de HEAD
 * ainda grava validade com dia ou mês zero por POST (PD25); recortar o texto
 * mostrava 00/08/2027 onde o PHP mostra 31/07/2027 — na tela e no CSV.
 *
 * Só para texto no formato do banco (AAAA-MM-DD, com ou sem a hora); o que
 * não for isso volta como veio.
 */

const FORMATO = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/;

/** O "Y" do date() do PHP: pelo menos 4 dígitos, "-" antes de ano negativo. */
function anoComoPhp(ano: number): string {
  const texto = String(Math.abs(ano)).padStart(4, '0');
  return ano < 0 ? `-${texto}` : texto;
}

const dois = (n: number) => String(n).padStart(2, '0');

function normalizar(valor: string): { data: string; hora: string } | null {
  const m = FORMATO.exec(valor);
  if (!m) return null;
  // setUTCFullYear não trata 0–99 como 1900–1999 (o Date.UTC trata).
  const d = new Date(0);
  d.setUTCFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return {
    data: `${dois(d.getUTCDate())}/${dois(d.getUTCMonth() + 1)}/${anoComoPhp(d.getUTCFullYear())}`,
    hora: `${m[4] ?? '00'}:${m[5] ?? '00'}`,
  };
}

/** format_date(): 'AAAA-MM-DD' → dd/mm/aaaa como o PHP; vazio → "—". */
export function dataComoPhp(valor: string | null | undefined): string {
  if (!valor) return '—';
  return normalizar(valor)?.data ?? valor;
}

/** format_datetime(): 'AAAA-MM-DD HH:MM:SS' → dd/mm/aaaa hh:mm como o PHP; vazio → "—". */
export function dataHoraComoPhp(valor: string | null | undefined): string {
  if (!valor) return '—';
  const n = normalizar(valor);
  return n ? `${n.data} ${n.hora}` : valor;
}
