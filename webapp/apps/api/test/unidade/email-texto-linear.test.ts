/**
 * seg2-03 (docs/porte-nucleo.md §17): a versão em texto do e-mail
 * (htmlParaTexto) em tempo linear. As expressões do JavaScript — a dos links,
 * com dois quantificadores preguiçosos encadeados que atravessam o ">", e as
 * de bloco, `<li>` e `<td>`, que reliam o texto até o fim a cada abertura sem
 * fechamento — cresciam de cúbico a pior com HTML malformado de poucos KB, e
 * o laço de eventos da tarefa fila-email parava com a conversa SMTP aberta
 * (o PHP responde em menos de 0,1 s: o PCRE desiste no backtrack_limit).
 *
 *  - a varredura nova dá a MESMA saída que as expressões antigas (a semântica
 *    das do PHP) em milhares de entradas sorteadas de pedaços malformados,
 *    pequenas o bastante para as antigas terminarem;
 *  - as entradas patológicas do achado, de centenas de KB, terminam em tempo
 *    curto — inclusive na forma que passa pelo saneador do Node
 *    (sanitizarHtml mantém "<" cru nos atributos, o do PHP o escapa).
 */
import { describe, expect, it } from 'vitest';
import { sanitizarHtml } from '@unificar/documentos';
import { htmlParaTexto } from '../../src/nucleo/email/mensagem';
import { htmlParaTextoPorExpressoes } from '../apoio/mensagemDeReferencia';
import { escolher, sorteador } from '../apoio/nucleo';

const PECAS = [
  '<a',
  '<A ',
  '<a href="https://exemplo.test/x?a=1&amp;b=2">',
  " href='",
  ' href="',
  'HREF=',
  'href=',
  '"',
  "'",
  '>',
  '</a>',
  '</A>',
  'x',
  ' ',
  'rótulo',
  '<script>',
  '<script a="b">',
  '</script>',
  '<style a>',
  '</STYLE>',
  '<head>',
  '</head>',
  '<scripts>',
  '<div',
  '<DIV ',
  ' style="display:none"',
  ' display: \t none',
  ' display:block',
  '</div>',
  '</p>',
  '<li',
  '<li>',
  '<td',
  '<th ',
  '<tr>',
  '<br/>',
  '<br \n />',
  '&amp;',
  '&eacute;',
  '\n',
  '\r\n',
  'mailto:pessoa@example.com',
  '<a href="mailto:pessoa@example.com">',
  '<img src="data:image/png;base64,QUFB">',
  '<span title="<a href=\'x ">',
];

function aleatorio(r: () => number, max: number): string {
  const n = 1 + Math.floor(r() * max);
  return Array.from({ length: n }, () => escolher(r, PECAS)).join('');
}

describe('htmlParaTexto linear (seg2-03)', () => {
  it('a mesma saída das expressões antigas em 4 000 entradas malformadas sorteadas', () => {
    const r = sorteador(20261222);
    for (let i = 0; i < 4000; i++) {
      const html = aleatorio(r, i < 3000 ? 12 : 40);
      expect(htmlParaTexto(html), JSON.stringify(html)).toBe(htmlParaTextoPorExpressoes(html));
    }
  });

  it('a mesma saída num corpo comum (casca, links, listas, tabela, prévia)', () => {
    const html =
      '<div style="display:none;max-height:0">prévia</div><style>p{}</style>' +
      '<h1>Título</h1><p>Olá, <a href="https://portal.exemplo.test/app/documentos/1">abrir</a> e ' +
      "<a href='mailto:x@example.com'>escrever</a>.</p><ul><li>um</li><li>dois</li></ul>" +
      '<table><tr><td>a</td><th>b</th></tr></table>linha<br>quebra';
    expect(htmlParaTexto(html)).toBe(htmlParaTextoPorExpressoes(html));
  });

  // As entradas do achado (e as outras trocas que reliam o texto), com o tamanho em que as
  // expressões antigas levavam de segundos a mais de um minuto. Teto folgado: a varredura leva
  // dezenas de ms; as antigas, nesses tamanhos, passavam de 30 s.
  const PATOLOGICOS: [string, string][] = [
    ['<a href="x">t sem </a>', `<p>${'<a href="x">t '.repeat(20_000)}</p>`],
    ['href com aspa simples aberta', `<p>${"<a href='x ".repeat(20_000)}</p>`],
    ['aspa aberta e um link bom no fim', `<p>${"<a href='x ".repeat(20_000)}</p><a href="y">ok</a>`],
    ['<script> sem fechamento', `<p>${'<script>x '.repeat(50_000)}</p>`],
    ['prévia escondida sem </div>', `<p>${'<div style="display:none">x '.repeat(50_000)}</p>`],
    ['<div> sem ">"', `<p>${'<div display: '.repeat(50_000)}`],
    ['<li> sem ">"', '<li '.repeat(200_000)],
    ['<td> sem ">"', '<td '.repeat(200_000)],
    ['<a> sem href, href só no fim', `${'<a x>'.repeat(50_000)}<a href='z'>fim</a>`],
  ];

  for (const [nome, html] of PATOLOGICOS) {
    it(`termina em tempo curto: ${nome} (${Math.round(html.length / 1024)} KB)`, () => {
      const t0 = performance.now();
      htmlParaTexto(html);
      expect(performance.now() - t0).toBeLessThan(2000);
    });
  }

  it('termina em tempo curto também depois do saneador do Node ("<" cru no atributo)', () => {
    const saneado = sanitizarHtml(
      `<p>${'<span title="<a href=\'x ">t</span><img alt="<a href=\'x ">'.repeat(2400)}</p>`,
    );
    expect(saneado).toContain('<a href=');
    const t0 = performance.now();
    htmlParaTexto(saneado);
    expect(performance.now() - t0).toBeLessThan(2000);
  });

  it('a saída das patológicas pequenas é a das expressões antigas', () => {
    for (const [, html] of PATOLOGICOS) {
      const pequeno = html.slice(0, 300);
      expect(htmlParaTexto(pequeno), pequeno).toBe(htmlParaTextoPorExpressoes(pequeno));
    }
  });
});
