/**
 * DocLayout::contentCss(): o CSS do conteúdo no papel, em paridade com o
 * editor (Quill "snow") — margens zeradas, listas com data-list desenhadas
 * por contadores, recuos ql-indent-1..9, alinhamentos. O texto é o mesmo do
 * PHP, byte a byte (conferido no diferencial).
 *
 * overflow-wrap: anywhere — link ou token longo sem ponto de quebra quebra
 * em qualquer ponto. O "anywhere" entra na largura mínima da célula da
 * moldura, o "break-word" não: sem ele a linha longa alargava a tabela da
 * moldura e cortava à direita TODAS as linhas, na tela, na impressão e (até
 * aqui só ali havia a correção) no PDF do servidor — achado pdf-04, corrigido
 * nos dois lados juntos.
 */
const BASE = String.raw`    .doc-content { word-wrap: break-word; overflow-wrap: anywhere; tab-size: 4; counter-reset: list-0 list-1 list-2 list-3 list-4 list-5 list-6 list-7 list-8 list-9; }
    /* Espaços/quebras preservados só DENTRO dos blocos (como o Quill grava):
       no contêiner, pre-wrap transformaria as quebras de linha do código-fonte
       de capas e HTML legado em linhas em branco. */
    .doc-content p, .doc-content h1, .doc-content h2, .doc-content h3, .doc-content h4, .doc-content h5, .doc-content h6 { white-space: pre-wrap; }
    .doc-content p, .doc-content ol, .doc-content ul, .doc-content pre, .doc-content blockquote,
    .doc-content h1, .doc-content h2, .doc-content h3, .doc-content h4, .doc-content h5, .doc-content h6 { margin: 0; padding: 0; }
    .doc-content p, .doc-content h1, .doc-content h2, .doc-content h3, .doc-content h4, .doc-content h5, .doc-content h6 { counter-set: list-0 list-1 list-2 list-3 list-4 list-5 list-6 list-7 list-8 list-9; }
    .doc-content h1 { font-size: 2em; } .doc-content h2 { font-size: 1.5em; } .doc-content h3 { font-size: 1.17em; }
    .doc-content h4 { font-size: 1em; } .doc-content h5 { font-size: .83em; } .doc-content h6 { font-size: .67em; }
    .doc-content a { color: #0b57d0; }
    .doc-content img { max-width: 100%; max-height: var(--doc-body-h, 240mm); object-fit: contain; }
    .doc-content blockquote { border-left: 4px solid #ccc; margin: 5px 0; padding-left: 16px; }
    .doc-content pre { white-space: pre-wrap; margin: 5px 0; padding: 5px 10px; border-radius: 3px; background: #f0f0f0; }
    .doc-content table { border-collapse: collapse; table-layout: fixed; width: 100%; }
    .doc-content td, .doc-content th { border: 1px solid #000; padding: 2px 5px; }
    .doc-content ol, .doc-content ul { padding-left: 1.5em; }
    .doc-content li[data-list] { list-style-type: none; padding-left: 1.5em; position: relative; }
    .doc-content .ql-ui { position: absolute; }
    .doc-content li > .ql-ui:before { display: inline-block; margin-left: -1.5em; margin-right: .3em; text-align: right; white-space: nowrap; width: 1.2em; }
    .doc-content li[data-list=bullet] > .ql-ui:before { content: '\2022'; }
    .doc-content li[data-list=checked] > .ql-ui:before { content: '\2611'; }
    .doc-content li[data-list=unchecked] > .ql-ui:before { content: '\2610'; }
    .doc-content li[data-list] { counter-set: list-1 list-2 list-3 list-4 list-5 list-6 list-7 list-8 list-9; }
    .doc-content li[data-list=ordered] { counter-increment: list-0; }
    .doc-content li[data-list=ordered] > .ql-ui:before { content: counter(list-0, decimal) '. '; }
    .ql-align-center { text-align: center; } .ql-align-right { text-align: right; } .ql-align-justify { text-align: justify; }
`;

const ESTILOS = ['decimal', 'lower-alpha', 'lower-roman'];

let cache: string | null = null;

export function cssDoConteudo(): string {
  if (cache !== null) return cache;
  let css = BASE;
  // Níveis de recuo 1..9: parágrafo recua 3em por nível; item de lista
  // 3em + 1.5em; listas numeradas alternam decimal / alfa / romano.
  for (let n = 1; n <= 9; n++) {
    const resto: string[] = [];
    for (let k = n + 1; k <= 9; k++) resto.push(`list-${k}`);
    css += `    .doc-content .ql-indent-${n}:not(.ql-direction-rtl) { padding-left: ${3 * n}em; }\n`;
    css += `    .doc-content li.ql-indent-${n}:not(.ql-direction-rtl) { padding-left: ${3 * n + 1.5}em; }\n`;
    css += `    .doc-content li[data-list=ordered].ql-indent-${n} { counter-increment: list-${n}; }\n`;
    css += `    .doc-content li[data-list=ordered].ql-indent-${n} > .ql-ui:before { content: counter(list-${n}, ${ESTILOS[n % 3]}) '. '; }\n`;
    if (resto.length > 0) {
      css += `    .doc-content li[data-list].ql-indent-${n} { counter-set: ${resto.join(' ')}; }\n`;
    }
  }
  cache = css;
  return css;
}
