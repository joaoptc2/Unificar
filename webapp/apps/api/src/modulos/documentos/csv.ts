/**
 * csv_response() do módulo (includes/helpers.php:257-274): BOM UTF-8 e o
 * fputcsv() do PHP com separador ';', aspas '"' e escape '\', fim de linha
 * "\n". Diferencial: test/diferencial/documentos-regras.test.ts (arquivo
 * byte a byte contra o PHP).
 *
 * PD16 corrigido só no app (migracao-total.md §2, item 3; seg1-04 da
 * revisão 1 da parte 2): os campos de TEXTO LIVRE (título, código,
 * categoria, setor, responsável, nome do arquivo; observações e rótulos dos
 * indicadores) que começam com '=', '+', '-', '@', tabulação ou retorno
 * saem com um apóstrofo na frente (semFormula) — o PHP grava crus e o Excel
 * os lê como fórmula. Os campos que o sistema formata (datas, números,
 * situação, versão) ficam como estão.
 *
 * Revisão 2 da parte 2 (seg2-01): a aspa depois de uma barra invertida
 * também é dobrada (RFC 4180). O fputcsv do PHP com escape '\' não a dobra
 * ("x\";=1+1" sai como "x\";=1+1"), e as planilhas, que não conhecem o
 * escape, fecham a célula ali: o resto do campo vira células novas, que
 * podem começar com '=' — o semFormula do começo do campo não as alcança.
 * Só os campos que contêm \" mudam de bytes; o resto continua igual ao PHP
 * (inclusive o campo com barra invertida sai entre aspas, como lá).
 */

const BOM = '﻿';

/**
 * Um campo de texto livre que começa com '=', '+', '-', '@', tabulação ou
 * retorno vira texto no Excel (apóstrofo na frente). Só nos campos que a
 * pessoa digita: os números formatados pelo sistema ("-12,50") ficam como
 * estão.
 */
export function semFormula(texto: string): string {
  return /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto;
}

/**
 * Uma linha do fputcsv($f, $campos, ';', '"', '\\') do PHP 8 (php_fputcsv,
 * ext/standard/file.c): o mesmo critério para pôr o campo entre aspas, mas
 * toda aspa dobrada, também a que vem depois de '\' (seg2-01: o resultado é
 * CSV do RFC 4180, que as planilhas leem célula por célula).
 */
export function linhaCsv(campos: readonly string[]): string {
  return (
    campos
      .map((campo) => (/[;"\\\n\r\t ]/.test(campo) ? `"${campo.replaceAll('"', '""')}"` : campo))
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
