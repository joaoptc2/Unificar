/**
 * As datas do banco como o PHP da Manutenção as escreve, no servidor e na
 * web (docs/porte-manutencao.md MA15, fid2-03): o formatDate() do módulo
 * (M/config.php:299-307, DateTime::createFromFormat) e o
 * date(..., strtotime()) da exportação (M/export.php:160-162) dão o mesmo
 * texto, e as duas contas passam pelo fuso America/Sao_Paulo do PHP.
 */

const p2 = (n: number) => String(n).padStart(2, '0');

let formatoDoFuso: Intl.DateTimeFormat | null | undefined;

/** Deslocamento de São Paulo num instante, em SEGUNDOS (a hora local média de antes de 1914 tem segundos). */
function deslocamentoSeg(instanteMs: number): number | null {
  if (formatoDoFuso === undefined) {
    try {
      formatoDoFuso = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Sao_Paulo',
        timeZoneName: 'longOffset',
      });
    } catch {
      // Navegador sem o fuso ou sem 'longOffset': fica sem o ajuste da lacuna.
      formatoDoFuso = null;
    }
  }
  if (!formatoDoFuso) return null;
  const nome = formatoDoFuso
    .formatToParts(new Date(instanteMs))
    .find((p) => p.type === 'timeZoneName')?.value;
  if (nome === 'GMT') return 0;
  const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?/.exec(nome ?? '');
  if (!m) return null;
  const s = Number(m[2]) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
  return m[1] === '-' ? -s : s;
}

/**
 * Quantos segundos faltam para a hora de parede (`paredeMs`: a data e hora
 * escritas, contadas como se fossem UTC) existir em São Paulo: 0 se ela
 * existe; 3600 na primeira hora do dia em que começava o horário de verão
 * (00:00–00:59, até 2018), quando o relógio pulava de 00:00 para 01:00. O
 * timelib do PHP lê essa hora com o deslocamento de antes do pulo, e o
 * instante sai uma hora depois na parede (fid2-03). A hora repetida do fim
 * do horário de verão existe (duas vezes) e não muda.
 */
export function lacunaSaoPaulo(paredeMs: number): number {
  const antes = deslocamentoSeg(paredeMs - 12 * 3600_000);
  const depois = deslocamentoSeg(paredeMs + 12 * 3600_000);
  if (antes === null || depois === null || antes === depois) return 0;
  for (const c of [antes, depois]) if (deslocamentoSeg(paredeMs - c * 1000) === c) return 0;
  return depois > antes ? depois - antes : 0;
}

/**
 * formatDate($data, $formato) do módulo, nos formatos que as telas e a
 * exportação usam (d, m, Y, H, i, s): vazio → "-"; 'AAAA-MM-DD' ou
 * 'AAAA-MM-DD hh:mm:ss' normalizados como o createFromFormat do PHP (dia
 * 31/02 → 03/03, '0000-00-00' → 30/11/-0001) e, com hora, a hora que não
 * existe em São Paulo passa para uma hora depois, como no PHP (fid2-03:
 * '2018-11-04 00:30:00' → 04/11/2018 01:30); outro texto sai como está.
 *
 * Só a primeira hora do dia (e as datas de antes de 1932, quando a mudança
 * foi às 11:00) pode cair numa lacuna: o resto não consulta o fuso.
 */
export function formatarDataComoPhp(data: string | null | undefined, formato = 'd/m/Y'): string {
  if (data === null || data === undefined || data === '' || data === '0') return '-';
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}):(\d{2}))?$/.exec(data);
  if (!m) return data;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const comHora = m[4] !== undefined;
  const [h, min, s] = comHora ? [Number(m[4]), Number(m[5]), Number(m[6])] : [0, 0, 0];
  const d = new Date(0);
  d.setUTCFullYear(ano, mes - 1, dia);
  d.setUTCHours(h, min, s, 0);
  if (comHora && (d.getUTCHours() === 0 || d.getUTCFullYear() < 1932)) {
    const lacuna = lacunaSaoPaulo(d.getTime());
    if (lacuna > 0) d.setTime(d.getTime() + lacuna * 1000);
  }
  const a = d.getUTCFullYear();
  const partes: Record<string, string> = {
    d: p2(d.getUTCDate()),
    m: p2(d.getUTCMonth() + 1),
    Y: a < 0 ? `-${String(-a).padStart(4, '0')}` : String(a).padStart(4, '0'),
    H: p2(d.getUTCHours()),
    i: p2(d.getUTCMinutes()),
    s: p2(d.getUTCSeconds()),
  };
  return formato.replace(/[dmYHis]/g, (c) => partes[c]!);
}
