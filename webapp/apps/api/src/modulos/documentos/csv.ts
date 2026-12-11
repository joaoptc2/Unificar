/**
 * csv_response() do módulo (includes/helpers.php:257-274): BOM UTF-8 e o
 * fputcsv() do PHP com separador ';', aspas '"' e escape '\', fim de linha
 * "\n". Diferencial: test/diferencial/documentos-regras.test.ts (arquivo
 * byte a byte contra o PHP).
 *
 * Paridade (PD16): campos que começam com '=', '+', '-' ou '@' não são
 * neutralizados — corrigir nos dois lados juntos.
 */

const BOM = '﻿';

/** Uma linha do fputcsv($f, $campos, ';', '"', '\\') do PHP 8 (php_fputcsv, ext/standard/file.c). */
export function linhaCsv(campos: readonly string[]): string {
  return (
    campos
      .map((campo) => {
        if (!/[;"\\\n\r\t ]/.test(campo)) return campo;
        let saida = '"';
        let escapado = false;
        for (const c of campo) {
          if (c === '\\') escapado = true;
          else if (!escapado && c === '"') saida += '"';
          else escapado = false;
          saida += c;
        }
        return `${saida}"`;
      })
      .join(';') + '\n'
  );
}

/**
 * O arquivo inteiro: BOM, o cabeçalho (as chaves da primeira linha) e as
 * linhas. Sem linhas, o PHP grava o BOM e uma linha vazia (fputcsv de []).
 */
export function arquivoCsv(linhas: readonly Record<string, string>[]): string {
  const cabecalho = linhas[0] ? Object.keys(linhas[0]) : [];
  let saida = BOM + linhaCsv(cabecalho);
  for (const l of linhas) saida += linhaCsv(Object.values(l));
  return saida;
}

/** date('Ymd_His') no fuso do sistema (America/Sao_Paulo). */
export function carimboSaoPaulo(agora = new Date()): string {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(agora);
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${v('year')}${v('month')}${v('day')}_${v('hour')}${v('minute')}${v('second')}`;
}
