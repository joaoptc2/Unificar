/**
 * Corpus de HTML do sanitizador (docs/piloto-intranet.md, §6.3). Tudo
 * sintético — nenhum documento real do hospital (LGPD).
 *
 * `estavel: true` marca o HTML bem formado em que o parser HTML5 (PHP 8.4,
 * parse5) e o libxml (PHP 8.3) montam a mesma árvore e serializam igual: só
 * esses entram na comparação fim a fim com o PHP 8.3 local. Os demais são
 * comparados fim a fim só quando o PHP_BIN é um 8.4; com o 8.3, a lógica do
 * sanitizador é conferida pela caminhada sobre a mesma árvore (htmlWalk) e
 * as propriedades (idempotência, reparse estável).
 */
export interface CasoHtml {
  nome: string;
  html: string;
  estavel?: boolean;
}

const PNG_1PX =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** Formatos que o Quill 2.0.3 grava (a barra inteira do doc-editor.js, R24). */
const QUILL: CasoHtml[] = [
  { nome: 'parágrafo simples', html: '<p>Texto do procedimento.</p>', estavel: true },
  { nome: 'linha vazia do Quill', html: '<p><br></p>', estavel: true },
  {
    nome: 'títulos H1-H4',
    html: '<h1>Título</h1><h2>Seção</h2><h3>Subseção</h3><h4>Item</h4><p>Corpo</p>',
    estavel: true,
  },
  {
    nome: 'negrito, itálico, sublinhado, tachado',
    html: '<p><strong>negrito</strong> <em>itálico</em> <u>sublinhado</u> <s>tachado</s></p>',
    estavel: true,
  },
  {
    nome: 'cor e fundo em style',
    html: '<p><span style="color: rgb(230, 0, 0); background-color: rgb(255, 255, 0);">alerta</span></p>',
    estavel: true,
  },
  { nome: 'sub e sobrescrito', html: '<p>H<sub>2</sub>O e x<sup>2</sup></p>', estavel: true },
  {
    nome: 'alinhamentos',
    html: '<p class="ql-align-center">centro</p><p class="ql-align-right">direita</p><p class="ql-align-justify">justificado</p>',
    estavel: true,
  },
  {
    nome: 'lista com data-list e ql-ui',
    html:
      '<ol><li data-list="ordered"><span class="ql-ui" contenteditable="false"></span>um</li>' +
      '<li data-list="ordered" class="ql-indent-1"><span class="ql-ui" contenteditable="false"></span>um.um</li>' +
      '<li data-list="bullet"><span class="ql-ui" contenteditable="false"></span>marcador</li>' +
      '<li data-list="checked"><span class="ql-ui" contenteditable="false"></span>feito</li>' +
      '<li data-list="unchecked"><span class="ql-ui" contenteditable="false"></span>pendente</li></ol>',
    estavel: true,
  },
  {
    nome: 'recuos 1 a 8',
    html: Array.from({ length: 8 }, (_, i) => `<p class="ql-indent-${i + 1}">nível ${i + 1}</p>`).join(''),
    estavel: true,
  },
  { nome: 'citação', html: '<blockquote>Citação do regimento.</blockquote>', estavel: true },
  {
    nome: 'bloco de código do Quill 2',
    html: '<div class="ql-code-block-container" spellcheck="false"><div class="ql-code-block">linha 1</div><div class="ql-code-block">linha 2</div></div>',
    estavel: true,
  },
  {
    nome: 'link do Quill',
    html: '<p><a href="https://intranet.exemplo.org/normas" rel="noopener noreferrer" target="_blank">normas</a></p>',
    estavel: true,
  },
  { nome: 'imagem embutida', html: `<p><img src="data:image/png;base64,${PNG_1PX}"></p>`, estavel: true },
  {
    nome: 'classes de fonte e tamanho',
    html: '<p><span class="ql-font-times-new-roman ql-size-14pt">Times 14</span> <span class="ql-size-10-5pt">10,5</span></p>',
    estavel: true,
  },
  { nome: 'espaços múltiplos com NBSP', html: '<p>a&nbsp;&nbsp; b&nbsp;c</p>' },
  { nome: 'NBSP literal', html: '<p>a\u00A0b</p>' },
  {
    nome: 'cabeçalho do layout semeado',
    html: '<div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #999;padding-bottom:2mm"><div>{{logo}} <strong>{{org}}</strong></div><div style="font-size:9pt;text-align:right">{{titulo}}</div></div>',
    estavel: true,
  },
  {
    nome: 'rodapé do layout semeado',
    html: '<div style="border-top:1px solid #999;padding-top:2mm;font-size:8pt;display:flex;justify-content:space-between"><span>{{org}}</span><span>Versão {{versao}} — {{data}}</span></div>',
    estavel: true,
  },
];

/** Tabelas coladas do Word e do Google Docs, conteúdo legado. */
const TABELAS: CasoHtml[] = [
  {
    nome: 'tabela com colgroup, thead, colspan e rowspan',
    html:
      '<table width="100%" style="border-collapse:collapse"><colgroup><col span="2" width="30%"><col width="70%"></colgroup>' +
      '<thead><tr><th scope="col" colspan="2">Cabeçalho</th><th>Obs.</th></tr></thead>' +
      '<tbody><tr><td rowspan="2" valign="top">A</td><td align="center">B</td><td>C</td></tr><tr><td>D</td><td>E</td></tr></tbody></table>',
    estavel: true,
  },
  {
    nome: 'tabela do Word com o:p e mso',
    html: '<table class="MsoTableGrid"><tbody><tr><td width="200" style="mso-border-alt:solid windowtext .5pt"><p class="MsoNormal">Item<o:p></o:p></p></td></tr></tbody></table>',
  },
  { nome: 'td fora de tabela', html: '<td>solto</td><p>depois</p>' },
  {
    nome: 'tabela dentro de lista',
    html: '<ul><li>item<table><tbody><tr><td>x</td></tr></tbody></table></li></ul>',
  },
  {
    nome: 'lista legada sem data-list',
    html: '<ul><li>um</li><li>dois</li></ul><ol start="3" type="a"><li value="5">c</li></ol>',
    estavel: true,
  },
  { nome: 'font legado', html: '<p><font face="Arial" color="red">texto</font></p>', estavel: true },
  {
    nome: 'atributos numéricos com lixo',
    html: '<table><tbody><tr><td colspan="2abc" rowspan="x">a</td><td width="50%;" height="10px">b</td></tr></tbody></table>',
    estavel: true,
  },
  {
    nome: 'dl, figure, abbr, time',
    html: '<dl><dt>Termo</dt><dd>Def</dd></dl><figure><figcaption>Fig</figcaption></figure><p><abbr title="Hospital">H</abbr> <time datetime="2026-01-01">1º</time></p>',
    estavel: true,
  },
];

/** Imagens data: em todos os formatos aceitos e recusados. */
const IMAGENS: CasoHtml[] = [
  ...['png', 'jpeg', 'jpg', 'gif', 'webp', 'bmp', 'svg+xml'].map((t) => ({
    nome: `data:image/${t}`,
    html: `<p><img src="data:image/${t};base64,${PNG_1PX}" alt="x"></p>`,
    estavel: true,
  })),
  { nome: 'base64 com quebras e espaços', html: `<img src="data:image/png;base64,iVBOR w0KG\ngoAAA">` },
  { nome: 'DATA: em maiúsculas', html: `<img src="DATA:IMAGE/PNG;BASE64,${PNG_1PX}">`, estavel: true },
  { nome: 'svg utf8 sem base64', html: '<img src="data:image/svg+xml;utf8,<svg onload=alert(1)>">' },
  { nome: 'data:text/html em src', html: '<img src="data:text/html;base64,PHNjcmlwdD4=">', estavel: true },
  { nome: 'data: em href', html: `<a href="data:image/png;base64,${PNG_1PX}">x</a>`, estavel: true },
  { nome: 'imagem externa', html: '<img src="https://terceiro.exemplo.com/pixel.gif">', estavel: true },
  { nome: 'imagem relativa', html: '<img src="/uploads/x.png"><img src="img.png">', estavel: true },
];

/** XSS conhecidos (OWASP e variações). */
const XSS: CasoHtml[] = [
  { nome: 'script', html: '<script>alert(1)</script><p>ok</p>', estavel: true },
  { nome: 'script maiúsculo e espaço', html: '< SCRIPT >alert(1)</ script ><p>ok</p>' },
  { nome: 'img onerror', html: '<img src=x onerror=alert(1)>' },
  { nome: 'onload com aspas', html: '<p onclick="alert(1)" onmouseover=\'x\'>a</p>', estavel: true },
  { nome: 'svg onload', html: '<svg onload=alert(1)><circle></circle></svg><p>a</p>' },
  { nome: 'javascript: no href', html: '<a href="javascript:alert(1)">a</a>', estavel: true },
  {
    nome: 'javascript: com entidades decimais',
    html: '<a href="&#106;&#97;&#118;&#97;&#115;&#99;&#114;&#105;&#112;&#116;&#58;alert(1)">a</a>',
  },
  { nome: 'javascript: com hexadecimais', html: '<a href="&#x6A;avascript:alert(1)">a</a>' },
  { nome: 'javascript: com tab', html: '<a href="jav\tascript:alert(1)">a</a>' },
  { nome: 'javascript: com quebra', html: '<a href="jav&#10;ascript:alert(1)">a</a>' },
  { nome: 'javascript: com &colon;', html: '<a href="javascript&colon;alert(1)">a</a>' },
  { nome: 'JAVASCRIPT maiúsculo', html: '<a href="JaVaScRiPt:alert(1)">a</a>', estavel: true },
  { nome: 'nulo no esquema', html: '<a href="java\u0000script:alert(1)">a</a>' },
  { nome: 'vbscript', html: '<a href="vbscript:msgbox(1)">a</a>', estavel: true },
  { nome: 'iframe srcdoc', html: '<iframe srcdoc="<script>alert(1)</script>"></iframe><p>a</p>' },
  { nome: 'object data', html: '<object data="x.swf"></object><p>a</p>' },
  { nome: 'embed', html: '<embed src="x.swf"><p>a</p>' },
  { nome: 'form action', html: '<form action="https://x"><input name="a"><button>b</button></form><p>a</p>' },
  { nome: 'input autofocus onfocus', html: '<input autofocus onfocus=alert(1)><p>a</p>' },
  { nome: 'details ontoggle', html: '<details open ontoggle=alert(1)><summary>s</summary>t</details>' },
  { nome: 'video source onerror', html: '<video><source onerror="alert(1)"></video><p>a</p>' },
  { nome: 'base href', html: '<base href="https://x/"><p>a</p>' },
  { nome: 'meta refresh', html: '<meta http-equiv="refresh" content="0;url=https://x"><p>a</p>' },
  { nome: 'link import', html: '<link rel="import" href="https://x"><p>a</p>' },
  { nome: 'template script', html: '<template><script>alert(1)</script></template><p>a</p>' },
  { nome: 'xmp', html: '<xmp><img src=x onerror=alert(1)></xmp>' },
  { nome: 'plaintext', html: '<p>a</p><plaintext><b>x</b>' },
  { nome: 'listing', html: '<listing><b>x</b></listing>' },
  { nome: 'CDATA em svg', html: '<svg><![CDATA[<img src=x onerror=alert(1)>]]></svg><p>a</p>' },
  { nome: 'comentário malformado 1', html: '<!--><img src=x onerror=alert(1)>-->' },
  { nome: 'comentário malformado 2', html: '<!-- --!><img src=x onerror=alert(1)>-->' },
  { nome: 'comentário comum', html: '<p>a<!-- nota --></p>', estavel: true },
  { nome: 'processing instruction', html: '<?xml version="1.0"?><p>a</p>' },
  {
    nome: 'style no atributo com url',
    html: '<p style="background:url(https://x/p.gif)">a</p>',
    estavel: true,
  },
  { nome: 'style com expression', html: '<p style="width: expression(alert(1))">a</p>', estavel: true },
  { nome: 'style com barra invertida', html: '<p style="color:\\72 ed">a</p>', estavel: true },
  { nome: 'style com comentário', html: '<p style="beh/**/avior:url(x)">a</p>', estavel: true },
  { nome: 'class com lixo', html: '<p class="a b<c &quot;d">x</p>' },
  {
    nome: 'target inválido',
    html: '<a href="/x" target="_top">a</a><a href="/y" target="_self">b</a>',
    estavel: true,
  },
  {
    nome: 'mailto e tel',
    html: '<a href="mailto:qualidade@exemplo.org">m</a> <a href="tel:+5511999999999">t</a>',
    estavel: true,
  },
  { nome: 'atributo desconhecido e data-*', html: '<p data-x="1" id="a" name="b">x</p>', estavel: true },
];

/** mXSS e casos do algoritmo de construção da árvore. */
const MXSS: CasoHtml[] = [
  {
    nome: 'noscript com título',
    html: '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
  },
  { nome: 'svg + style', html: '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">' },
  {
    nome: 'math mtext table mglyph style',
    html: '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
  },
  {
    nome: 'form math mtext',
    html: '<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>',
  },
  { nome: 'adoção por tabela', html: '<table><a href="/x">a</a><tr><td>b</td></tr></table>' },
  { nome: 'select style', html: '<select><style><img src=x onerror=alert(1)></style></select>' },
  { nome: 'a aninhado', html: '<a href="/1">um<a href="/2">dois</a></a>' },
  { nome: 'p aninhado', html: '<p>um<p>dois</p></p>' },
  { nome: 'image vira img', html: '<image src="/x.png">' },
  { nome: 'body e html com atributos', html: '<body onload=alert(1)><html lang="x"><p>a</p>' },
  { nome: 'frameset no corpo', html: '<frameset><frame src="x"></frameset><p>a</p>' },
  { nome: 'tags com dois-pontos', html: '<x:script>alert(1)</x:script><p>a</p>' },
  { nome: 'atributo com aspa no nome', html: '<p a"b="c" title="t">x</p>' },
];

export const CORPUS_HTML: readonly CasoHtml[] = [...QUILL, ...TABELAS, ...IMAGENS, ...XSS, ...MXSS];

/** Vetores do filtro rápido (quickFilter), comparados direto. */
export const VETORES_FILTRO_RAPIDO: readonly string[] = [
  '<script>x</script>',
  '<SCRIPT src=a>x</SCRIPT >',
  '< script >x</ script >',
  '<script>a<script>b</script>c</script>',
  '<script>sem fim',
  '<scriptx>a</scriptx>',
  '<style>a{}</style><b>ok</b>',
  '<iframe src=x>',
  '<form/>',
  '<embed src=a/>',
  '<object data=a',
  '<p onclick="a" onmouseover=\'b\' onload=c>x</p>',
  '<p\nonclick="a">x</p>',
  '<a href=javascript:alert(1)>a</a>',
  '<a href = " javascript:alert(1)">a</a>',
  '<a href=\'javascript:x\' src="javascript:y">',
  '<img src=JAVASCRIPT:x>',
  '<p ON=x onclick>a</p>',
  '<p one="1">a</p>',
  '<script>\n</script>',
  '<style>a</STYLE>',
  '<script a="</script>">x</script>',
];
