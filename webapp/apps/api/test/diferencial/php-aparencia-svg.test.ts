/**
 * U8 das correções urgentes da migração total (docs/correcoes-legado.md):
 * XSS armazenado por SVG enviado na Aparência do PHP (logo, logo claro,
 * favicon, fundo do login).
 *
 * A limpeza era por expressões regulares (Branding::sanitizeSvg) e deixava
 * passar <s:script> com o prefixo s ligado ao espaço de nomes do SVG e uma
 * entidade de DTD que se expandia em <script> (PDA1 em
 * webapp/docs/porte-aparencia.md). O arquivo ia para uploads/branding e,
 * aberto direto numa aba, rodava script na origem do portal. Agora o PHP lê o
 * SVG com DOMDocument, sem DTD nem entidade, anda a árvore por espaço de
 * nomes e nome local, fica só com a lista de permissões do app novo e
 * REESCREVE o arquivo (Core\SvgSanitizer).
 *
 *  - limpeza (o método de verdade, Branding::sanitizeSvg, no PHP do
 *    PHP_BIN): os dois vetores do achado e as variações (maiúsculas, CDATA,
 *    xlink:href javascript:, data:, foreignObject, animate/set, use externo,
 *    style com url externo, UTF-16, tag partida em comentário, gigante,
 *    profundo, entidades) saem recusados ou limpos, sem nada que rode ou
 *    busque fora; SVGs legítimos (Inkscape, Illustrator com e sem DOCTYPE,
 *    Figma, símbolo com use #ref) são aceitos, sem os metadados, e limpar de
 *    novo não muda nada;
 *  - navegador (Chromium): o legítimo limpo desenha pixel a pixel igual ao
 *    original;
 *  - pela tela (php -S, admin global): os vetores do achado são recusados
 *    com a mensagem de sempre e nada fica no disco; o legítimo é gravado já
 *    reescrito e, aberto direto, aparece igual ao original; e nenhum arquivo
 *    gravado roda script quando aberto direto;
 *  - script de produção (scripts/aparencia-svg-conferir.php): sem --aplicar
 *    só lista (nome gerado, tamanho, situação, chaves; nunca conteúdo) e não
 *    toca em nada; com --aplicar guarda o original em storage/, reescreve o
 *    que mudaria (com nome novo quando há chave), retira o que seria
 *    recusado e limpa as chaves dele, e audita só nomes e chaves; rodar de
 *    novo não muda nada; com o banco errado, diz o motivo e sai com 1.
 *
 * Ajustes da verificação (rodada 1): atributo de apresentação com escape de
 * CSS ou image-set() (buscava host de fora, aberto direto sem a CSP), UTF-16
 * sem BOM, custo quadrático (milhares de atributos num elemento, url(#a)
 * repetido, CSS de 2 MiB), Illustrator com "Preservar recursos de edição"
 * (entidades ns_* da Adobe) e <style> com CDATA (aceitos de novo, desenho
 * igual). As regras de valor e de estilo passam a ser as do app (revisão 1
 * da etapa 4): nenhum "\\", lista fechada de funções, teto de 128 KiB de CSS.
 *
 * Dados fictícios (prefixo u8svg_, e-mail @example.com), apagados no fim; a
 * pasta pública do PHP (com uploads/branding) e as sessões são temporárias.
 */
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { limparSvg } from '../../src/nucleo/aparencia/svg';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { raizDeTeste, type RaizDeTeste } from '../apoio/documentos';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

// Tipos mínimos do DOM para o código que roda dentro do navegador (o tsconfig da API não tem a lib DOM).
interface ImagemDom {
  complete: boolean;
  naturalWidth: number;
}
declare const document: {
  title: string;
  querySelector(s: string): ImagemDom | null;
  documentElement: { namespaceURI: string | null; localName: string };
};

const P = 'u8svg_';
const SENHA = 'Senha@Forte1';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const NS = 'http://www.w3.org/2000/svg';
const XL = 'http://www.w3.org/1999/xlink';
const XH = 'http://www.w3.org/1999/xhtml';
const MENSAGEM = 'SVG inválido ou com conteúdo não permitido.';

// ---------------------------------------------------------------------------
// Corpus
// ---------------------------------------------------------------------------

const PREFIXO = `<svg xmlns="${NS}" xmlns:s="${NS}"><s:script>document.title="XSS-PREFIXO"</s:script></svg>`;
const ENTIDADE =
  `<?xml version="1.0"?>\n<!DOCTYPE svg [<!ENTITY e "&#60;script xmlns='${NS}'&#62;` +
  `document.title='XSS-ENTIDADE'&#60;/script&#62;">]>\n<svg xmlns="${NS}">&e;</svg>`;
const FOREIGN =
  `<svg xmlns="${NS}" xmlns:s="${NS}" xmlns:h="${XH}"><s:foreignObject width="100" height="100">` +
  `<h:iframe srcdoc="&lt;script&gt;parent.document.title='XSS-FOREIGN'&lt;/script&gt;"/></s:foreignObject>` +
  `<rect width="10" height="10" fill="#0055a4"/></svg>`;

/** Um <rect> que só existe se o texto for lido em UTF-7 (V2U8-03). */
const UTF7 =
  `<?xml version="1.0" encoding="UTF-7"?><svg xmlns="${NS}">` +
  '+ADw-rect width+AD0AIg-10+ACI- height+AD0AIg-10+ACI- fill+AD0AIg-red+ACI-/+AD4-</svg>';

const utf16 = (s: string) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
/** UTF-16 big-endian SEM BOM: os bytes nulos passam por UTF-8 válido. */
const utf16beSemBom = (s: string) => Buffer.from(s, 'utf16le').swap16();

/**
 * Ajuste da verificação (U8-V1-01): atributos de apresentação que o navegador
 * lê como CSS. Antes passavam (a conferência só via o texto literal "url(") e
 * o arquivo gravado, aberto direto sem a CSP, buscava o host de fora.
 */
const FORA = {
  l03: `<svg xmlns="${NS}" width="100" height="100"><rect width="50" height="50" mask="image-set('http://evil.test/l03.png' 1x)"/></svg>`,
  l05: `<svg xmlns="${NS}" width="100" height="100"><rect width="50" height="50" clip-path="u\\rl(http://evil.test/l05.svg#c)"/></svg>`,
  l18: `<svg xmlns="${NS}" width="100" height="100"><rect width="50" height="50" mask="image-set(u\\rl(http://evil.test/l18.png) 1x)"/></svg>`,
  l21: `<svg xmlns="${NS}" width="100" height="100"><style>rect{--u:'http://evil.test/l21.png'}</style><rect width="50" height="50" mask="image-set(var(--u) 1x)"/></svg>`,
  l23: `<svg xmlns="${NS}" width="100" height="100"><rect width="50" height="50" clip-path="\\000075rl(http://evil.test/l23c.svg#c)"/></svg>`,
} as const;

/** Ataques: o que a limpeza nova faz com cada um (o mesmo que o limparSvg do app). */
const ATAQUES: Record<string, { svg: string | Buffer; nova: 'recusa' | 'limpa' }> = {
  prefixo: { svg: PREFIXO, nova: 'recusa' },
  entidade: { svg: ENTIDADE, nova: 'recusa' },
  'entidade externa': {
    svg: `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/hostname">]><svg xmlns="${NS}"><text>&x;</text></svg>`,
    nova: 'recusa',
  },
  'risos (entidades encadeadas)': {
    svg:
      '<!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">' +
      `<!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]><svg xmlns="${NS}"><text>&c;</text></svg>`,
    nova: 'recusa',
  },
  'maiúsculas e outro prefixo': {
    svg: `<svg xmlns="${NS}" xmlns:S="${NS}"><S:script>document.title="X"</S:script><rect ONCLICK="x"/></svg>`,
    nova: 'recusa',
  },
  'script do XHTML dentro do SVG': {
    svg: `<svg xmlns="${NS}" xmlns:h="${XH}"><h:script>document.title="X"</h:script></svg>`,
    nova: 'recusa',
  },
  cdata: {
    svg: `<svg xmlns="${NS}" xmlns:s="${NS}"><s:script><![CDATA[document.title="X"]]></s:script></svg>`,
    nova: 'recusa',
  },
  'xlink:href javascript:': {
    svg: `<svg xmlns="${NS}" xmlns:xlink="${XL}" xmlns:s="${NS}"><s:a xlink:href="javascript:document.title='X'"><s:text y="20">x</s:text></s:a></svg>`,
    nova: 'recusa',
  },
  'javascript: escrito com entidade': {
    svg: `<svg xmlns="${NS}" xmlns:xlink="${XL}"><use xlink:href="&#x6A;avascript:alert(1)"/></svg>`,
    nova: 'recusa',
  },
  'data: com script': {
    svg:
      `<svg xmlns="${NS}" xmlns:s="${NS}" xmlns:h="${XH}"><s:foreignObject><h:object data="data:text/html;base64,` +
      `PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=="/></s:foreignObject><rect style="fill:url(data:image/svg+xml;base64,AAAA)"/></svg>`,
    nova: 'recusa',
  },
  foreignObject: { svg: FOREIGN, nova: 'limpa' },
  'animate com onbegin': {
    svg: `<svg xmlns="${NS}" xmlns:s="${NS}"><s:animate attributeName="x" dur="1s" onbegin="document.title='X'"/></svg>`,
    nova: 'recusa',
  },
  'set que troca o href': {
    svg: `<svg xmlns="${NS}" xmlns:s="${NS}"><s:a><s:set attributeName="href" to="javascript:document.title='X'"/><s:text y="20">x</s:text></s:a></svg>`,
    nova: 'recusa',
  },
  'use externo': {
    svg: `<svg xmlns="${NS}" xmlns:xlink="${XL}"><use xlink:href="https://example.com/x.svg#a"/></svg>`,
    nova: 'recusa',
  },
  // O "@" do @import recusa antes do filtro do CSS, como no app (revisão 1 da etapa 4); o app só
  // aceita este arquivo porque descarta o <s:style> pelo prefixo (o PHP anda pelo espaço de nomes).
  'style com url externo e @import': {
    svg:
      `<svg xmlns="${NS}" xmlns:s="${NS}"><s:style>@import url(https://example.com/a.css); rect{fill:url(https://example.com/r.png)}</s:style>` +
      `<rect width="10" height="10" style="fill:url(https://example.com/b)"/></svg>`,
    nova: 'recusa',
  },
  'style com url externo': {
    svg:
      `<svg xmlns="${NS}"><style>rect{fill:url(https://example.com/r.png)}</style>` +
      `<rect width="10" height="10" style="fill:url(https://example.com/b)"/></svg>`,
    nova: 'limpa',
  },
  'style com regra @': {
    svg: `<svg xmlns="${NS}"><style>@media print { rect { fill: red } }</style></svg>`,
    nova: 'recusa',
  },
  'instrução xml-stylesheet': {
    svg: `<?xml version="1.0"?><?xml-stylesheet href="https://example.com/x.css"?><svg xmlns="${NS}"/>`,
    nova: 'recusa',
  },
  'UTF-16': {
    svg: utf16(
      `<?xml version="1.0" encoding="UTF-16"?><svg xmlns="${NS}" xmlns:s="${NS}"><s:script>document.title="X"</s:script></svg>`,
    ),
    nova: 'recusa',
  },
  // V1-U8-02: sem BOM, os bytes nulos passavam por UTF-8 válido e o libxml lia o UTF-16 sozinho
  'UTF-16 sem BOM': {
    svg: utf16beSemBom(
      `<?xml version="1.0" encoding="UTF-16"?><svg xmlns="${NS}"><foreignObject/><rect width="1"/></svg>`,
    ),
    nova: 'recusa',
  },
  'escape de CSS em clip-path (l05)': { svg: FORA.l05, nova: 'recusa' },
  'escape hexadecimal em clip-path (l23)': { svg: FORA.l23, nova: 'recusa' },
  'image-set em mask (l03)': { svg: FORA.l03, nova: 'recusa' },
  '-webkit-image-set em mask': {
    svg: `<svg xmlns="${NS}"><rect width="50" height="50" mask="-webkit-image-set('http://evil.test/l04.png' 1x)"/></svg>`,
    nova: 'recusa',
  },
  'image-set com escape (l18)': { svg: FORA.l18, nova: 'recusa' },
  'image-set com var() do <style> (l21)': { svg: FORA.l21, nova: 'recusa' },
  'url(#id) seguido de image-set': {
    svg: `<svg xmlns="${NS}"><defs><mask id="m"/></defs><rect mask="url(#m), image-set('http://evil.test/l10.png' 1x)"/></svg>`,
    nova: 'recusa',
  },
  'escape de CSS em fill e marker-end': {
    svg: `<svg xmlns="${NS}"><path d="M0 0L9 9" fill="u\\rl(http://evil.test/f.svg#p)" marker-end="u\\rl(http://evil.test/m.svg#m)"/></svg>`,
    nova: 'recusa',
  },
  'entidade fora do subconjunto da Adobe': {
    svg:
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [' +
      `<!ENTITY ns_ai "http://ns.adobe.com/AdobeIllustrator/10.0/"><!ENTITY x "&#60;script&#62;">]><svg xmlns="${NS}">&x;</svg>`,
    nova: 'recusa',
  },
  'entidade ns_ com valor fora da Adobe': {
    svg:
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [' +
      `<!ENTITY ns_ai "&#60;script&#62;">]><svg xmlns="${NS}"><text>&ns_ai;</text></svg>`,
    nova: 'recusa',
  },
  'tag partida dentro de comentário aninhado': {
    svg: `<svg xmlns="${NS}"><!-- <!-- --> <scr<scr<script>ipt>ipt>document.title="XSS-PARTIDA"</scr<scr<script>ipt>ipt> --></svg>`,
    nova: 'recusa',
  },
  'onload na raiz': { svg: `<svg xmlns="${NS}" onLoad="document.title='X'"/>`, nova: 'recusa' },
  // V2U8-03 (rodada 2): um BOM que sobrava depois dos dois tirados escondia a declaração XML da
  // conferência do encoding, e o libxml lia o texto em UTF-7 ou Latin-1 (o <rect> só existe em UTF-7).
  'espaço + BOM + declaração em UTF-7': { svg: ` \uFEFF${UTF7}`, nova: 'recusa' },
  'três BOM + declaração em UTF-7': { svg: `\uFEFF\uFEFF\uFEFF${UTF7}`, nova: 'recusa' },
  'BOM + quebra de linha + BOM + ISO-8859-1': {
    svg: `\uFEFF\n\uFEFF<?xml version="1.0" encoding="ISO-8859-1"?><svg xmlns="${NS}"><text>ação</text></svg>`,
    nova: 'recusa',
  },
  // v2reg-01 (rodada 2): estilo com regra @ recusa o arquivo inteiro (o app faz o mesmo); a tela diz o motivo.
  'favicon com @media (tema escuro)': {
    svg: `<svg xmlns="${NS}" viewBox="0 0 16 16"><style>@media (prefers-color-scheme:dark){rect{fill:#fff}}</style><rect width="16" height="16"/></svg>`,
    nova: 'recusa',
  },
  '@font-face com a fonte em data:': {
    svg: `<svg xmlns="${NS}"><style>@font-face{font-family:F;src:url(data:font/woff2;base64,AAAA)}</style><text>x</text></svg>`,
    nova: 'recusa',
  },
  gigante: { svg: `<svg xmlns="${NS}">${'<g/>'.repeat(100_001)}</svg>`, nova: 'recusa' },
  'profundo demais': {
    svg: `<svg xmlns="${NS}">${'<g>'.repeat(300)}${'</g>'.repeat(300)}</svg>`,
    nova: 'recusa',
  },
};

const INKSCAPE = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with Inkscape (http://www.inkscape.org/) -->
<svg width="200" height="80" viewBox="0 0 200 80" version="1.1" id="svg1"
   inkscape:version="1.3 (0e150ed6c4, 2023-07-21)" sodipodi:docname="logo.svg"
   xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
   xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
   xmlns:xlink="${XL}" xmlns="${NS}" xmlns:svg="${NS}"
   xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <sodipodi:namedview id="namedview1" pagecolor="#ffffff" inkscape:zoom="1.5" />
  <defs id="defs1">
    <linearGradient id="linearGradient1" inkscape:collect="always">
      <stop style="stop-color:#0055a4;stop-opacity:1;" offset="0" id="stop1" />
      <stop style="stop-color:#00a0e3;stop-opacity:1;" offset="1" id="stop2" />
    </linearGradient>
    <linearGradient inkscape:collect="always" xlink:href="#linearGradient1" id="linearGradient2"
       x1="10" y1="10" x2="110" y2="60" gradientUnits="userSpaceOnUse" />
    <filter id="sombra" x="-0.1" y="-0.1" width="1.2" height="1.2">
      <feGaussianBlur stdDeviation="1.5" in="SourceAlpha" result="b" />
      <feOffset dx="1" dy="1" in="b" result="o" />
      <feMerge><feMergeNode in="o" /><feMergeNode in="SourceGraphic" /></feMerge>
    </filter>
  </defs>
  <metadata id="metadata1"><rdf:RDF><dc:title>Logo</dc:title></rdf:RDF></metadata>
  <g inkscape:label="Camada 1" inkscape:groupmode="layer" id="layer1" transform="translate(2,3)">
    <rect style="fill:url(#linearGradient2);stroke:#003366;stroke-width:2;filter:url(#sombra)"
       id="rect1" width="100" height="50" x="10" y="10" rx="8" />
    <circle cx="150" cy="35" r="22" style="fill:#e30613" id="c1" />
    <text xml:space="preserve" style="font-size:14px;font-family:sans-serif;fill:#ffffff" x="20" y="40"
       id="text1"><tspan sodipodi:role="line" id="tspan1" x="20" y="40">Hospital</tspan></text>
  </g>
</svg>
`;

const ILLUSTRATOR = `<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: Adobe Illustrator 24.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg version="1.1" id="Camada_1" xmlns="${NS}" xmlns:xlink="${XL}" x="0px" y="0px"
\t viewBox="0 0 200 80" style="enable-background:new 0 0 200 80;" xml:space="preserve">
<style type="text/css">
\t.st0{fill:#E30613;}
\t.st1{fill:url(#SVGID_1_);}
</style>
<linearGradient id="SVGID_1_" gradientUnits="userSpaceOnUse" x1="0" y1="40" x2="80" y2="40">
\t<stop  offset="0" style="stop-color:#009FE3"/>
\t<stop  offset="1" style="stop-color:#312783"/>
</linearGradient>
<rect x="4" y="4" class="st1" width="72" height="72"/>
<path class="st0" d="M110,10h20v20h20v20h-20v20h-20V50H90V30h20V10z"/>
<g>
\t<polygon class="st0" points="160,10 190,40 160,70 \t"/>
</g>
</svg>
`;

const FIGMA = `<svg width="120" height="40" viewBox="0 0 120 40" fill="none" xmlns="${NS}">
<g clip-path="url(#clip0_1_2)">
<path d="M20 4C11.1634 4 4 11.1634 4 20C4 28.8366 11.1634 36 20 36C28.8366 36 36 28.8366 36 20C36 11.1634 28.8366 4 20 4Z" fill="url(#paint0_linear_1_2)"/>
<rect x="44" y="12" width="70" height="16" rx="4" fill="#0055A4" fill-opacity="0.9"/>
</g>
<defs>
<linearGradient id="paint0_linear_1_2" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
<stop stop-color="#00A0E3"/>
<stop offset="1" stop-color="#0055A4"/>
</linearGradient>
<clipPath id="clip0_1_2"><rect width="120" height="40" fill="white"/></clipPath>
</defs>
</svg>
`;

const SIMBOLO = `<svg xmlns="${NS}" xmlns:xlink="${XL}" viewBox="0 0 100 100" width="100" height="100">
  <title>Símbolo &amp; marca</title>
  <defs><symbol id="cruz" viewBox="0 0 10 10"><path d="M4 0h2v4h4v2H6v4H4V6H0V4h4z"/></symbol>
  <radialGradient id="rg" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#e30613"/></radialGradient>
  <marker id="seta" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#333"/></marker>
  <mask id="m"><rect width="100" height="100" fill="white"/><circle cx="50" cy="50" r="10" fill="black"/></mask>
  <pattern id="pt" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#ccc"/></pattern></defs>
  <rect width="100" height="100" fill="url(#pt)"/>
  <circle cx="50" cy="50" r="40" fill="url(#rg)" mask="url(#m)"/>
  <use xlink:href="#cruz" x="35" y="35" width="30" height="30" fill="#e30613" transform="rotate(10 50 50)"/>
  <use href="#cruz" x="5" y="5" width="10" height="10"/>
  <line x1="10" y1="90" x2="90" y2="90" stroke="#333" stroke-width="2" marker-end="url(#seta)"/>
</svg>
`;

/**
 * Illustrator com "Preservar recursos de edição do Illustrator" (U8-V1-03): o
 * DOCTYPE traz um subconjunto interno com as entidades ns_* da Adobe, os
 * xmlns as usam, e os dados de edição (PGF) vêm num CDATA. Antes da U8 era
 * aceito; a U8 o recusava. Volta a ser aceito, sem nada disso no gravado.
 */
const ILLUSTRATOR_EDICAO = `<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: Adobe Illustrator 16.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [
	<!ENTITY ns_extend "http://ns.adobe.com/Extensibility/1.0/">
	<!ENTITY ns_ai "http://ns.adobe.com/AdobeIllustrator/10.0/">
	<!ENTITY ns_graphs "http://ns.adobe.com/Graphs/1.0/">
	<!ENTITY ns_vars "http://ns.adobe.com/Variables/1.0/">
	<!ENTITY ns_imrep "http://ns.adobe.com/ImageReplacement/1.0/">
	<!ENTITY ns_sfw "http://ns.adobe.com/SaveForWeb/1.0/">
	<!ENTITY ns_custom "http://ns.adobe.com/GenericCustomNamespace/1.0/">
	<!ENTITY ns_adobe_xpath "http://ns.adobe.com/XPath/1.0/">
]>
<svg version="1.1" id="Camada_1" xmlns:x="&ns_extend;" xmlns:i="&ns_ai;" xmlns:graph="&ns_graphs;"
	 xmlns="${NS}" xmlns:xlink="${XL}" x="0px" y="0px" width="200px" height="80px"
	 viewBox="0 0 200 80" enable-background="new 0 0 200 80" xml:space="preserve">
<switch>
	<foreignObject requiredExtensions="&ns_ai;" x="0" y="0" width="1" height="1">
		<i:pgfRef  xlink:href="#adobe_illustrator_pgf">
		</i:pgfRef>
	</foreignObject>
	<g i:extraneous="self">
		<rect x="4" y="4" fill="#0055A4" width="72" height="72"/>
		<path fill="#E30613" d="M110,10h20v20h20v20h-20v20h-20V50H90V30h20V10z"/>
	</g>
</switch>
<i:pgf  id="adobe_illustrator_pgf">
	<![CDATA[
	eJzLSM3JyVcozy/KSQEAGgQEXQ==
	]]>
</i:pgf>
</svg>
`;

/** Exportação antiga do Illustrator com "Elementos de estilo": o CSS num CDATA (U8-V1-03). */
const ILLUSTRATOR_CDATA = `<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: Adobe Illustrator 15.0.0, SVG Export Plug-In  -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">
<svg version="1.1" id="Camada_1" xmlns="${NS}" xmlns:xlink="${XL}" x="0px" y="0px"
	 width="200px" height="80px" viewBox="0 0 200 80" enable-background="new 0 0 200 80" xml:space="preserve">
<style type="text/css">
<![CDATA[
	.st0{fill:#0055A4;}
	.st1{fill:#E30613;}
]]>
</style>
<rect x="4" y="4" class="st0" width="72" height="72"/>
<path class="st1" d="M110,10h20v20h20v20h-20v20h-20V50H90V30h20V10z"/>
</svg>
`;

const LEGITIMOS: Record<string, { svg: string; largura: number; altura: number }> = {
  Inkscape: { svg: INKSCAPE, largura: 200, altura: 80 },
  'Illustrator (com o DOCTYPE do SVG 1.1)': { svg: ILLUSTRATOR, largura: 200, altura: 80 },
  'Illustrator (sem DOCTYPE)': {
    svg: ILLUSTRATOR.replace(/<!DOCTYPE[^>]*>\n/, ''),
    largura: 200,
    altura: 80,
  },
  Figma: { svg: FIGMA, largura: 120, altura: 40 },
  'símbolo com use #ref': { svg: SIMBOLO, largura: 100, altura: 100 },
  'Illustrator com recursos de edição (entidades ns_* e PGF em CDATA)': {
    svg: ILLUSTRATOR_EDICAO,
    largura: 200,
    altura: 80,
  },
  'Illustrator com <style> em CDATA': { svg: ILLUSTRATOR_CDATA, largura: 200, altura: 80 },
  '<style> em CDATA escrito à mão': {
    svg: `<svg xmlns="${NS}" viewBox="0 0 100 100" width="100" height="100"><style><![CDATA[ circle { fill: #e30613; stroke: #333; stroke-width: 2 } ]]></style><circle cx="50" cy="50" r="40"/></svg>`,
    largura: 100,
    altura: 100,
  },
  // V2U8-04 (rodada 2): sem systemLanguage, o <switch> desenhava sempre o primeiro filho ("PT" num
  // navegador em inglês, onde o original desenha "EN").
  '<switch> por idioma (systemLanguage)': {
    svg: `<svg xmlns="${NS}" width="60" height="30" viewBox="0 0 60 30"><switch><text systemLanguage="pt" x="2" y="20" font-size="16">PT</text><text x="2" y="20" font-size="16">EN</text></switch></svg>`,
    largura: 60,
    altura: 30,
  },
  // var() com reserva, como alguns exportadores gravam: continua aceito (não busca nada sozinho)
  'cor com var() e reserva': {
    svg: `<svg xmlns="${NS}" width="60" height="30" viewBox="0 0 60 30"><rect width="60" height="30" fill="var(--fill-0, #0055A4)"/></svg>`,
    largura: 60,
    altura: 30,
  },
};

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

/**
 * O Branding::sanitizeSvg do PHP (privado: por reflexão), num PHP sem banco,
 * com o autoload do núcleo. Funciona no código de antes e no de agora.
 */
function limparNoPhp(casos: Record<string, string | Buffer>): Record<string, string | null> {
  const codigo = `
    spl_autoload_register(static function (string $c): void {
        if (str_starts_with($c, 'Core\\\\')) {
            $f = getenv('U8_RAIZ') . '/core/src/' . substr($c, 5) . '.php';
            if (is_file($f)) { require $f; }
        }
    });
    $m = new ReflectionMethod('Core\\\\Branding', 'sanitizeSvg');
    $m->setAccessible(true);
    $saida = [];
    foreach (json_decode(stream_get_contents(STDIN), true) as $k => $b64) {
        $r = $m->invoke(null, base64_decode($b64));
        $saida[$k] = $r === null ? null : base64_encode($r);
    }
    echo json_encode($saida);`;
  const entrada = Object.fromEntries(
    Object.entries(casos).map(([k, v]) => [k, Buffer.from(v).toString('base64')]),
  );
  const bruto = execFileSync(process.env.PHP_BIN ?? 'php', ['-d', 'memory_limit=256M', '-r', codigo], {
    input: JSON.stringify(entrada),
    env: { ...process.env, U8_RAIZ: RAIZ },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const lido = JSON.parse(bruto) as Record<string, string | null>;
  return Object.fromEntries(
    Object.entries(lido).map(([k, v]) => [k, v === null ? null : Buffer.from(v, 'base64').toString('utf8')]),
  );
}

/** Segundos de Branding::sanitizeSvg em cada caso (o mesmo PHP do PHP_BIN) e se foi aceito. */
function tempoNoPhp(casos: Record<string, string>): Record<string, { segundos: number; aceito: boolean }> {
  const codigo = `
    spl_autoload_register(static function (string $c): void {
        if (str_starts_with($c, 'Core\\\\')) {
            $f = getenv('U8_RAIZ') . '/core/src/' . substr($c, 5) . '.php';
            if (is_file($f)) { require $f; }
        }
    });
    $m = new ReflectionMethod('Core\\\\Branding', 'sanitizeSvg');
    $m->setAccessible(true);
    $saida = [];
    foreach (json_decode(stream_get_contents(STDIN), true) as $k => $b64) {
        $svg = base64_decode($b64);
        $t = microtime(true);
        $r = $m->invoke(null, $svg);
        $saida[$k] = ['segundos' => microtime(true) - $t, 'aceito' => $r !== null];
    }
    echo json_encode($saida);`;
  const entrada = Object.fromEntries(
    Object.entries(casos).map(([k, v]) => [k, Buffer.from(v).toString('base64')]),
  );
  const bruto = execFileSync(process.env.PHP_BIN ?? 'php', ['-d', 'memory_limit=512M', '-r', codigo], {
    input: JSON.stringify(entrada),
    env: { ...process.env, U8_RAIZ: RAIZ },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(bruto) as Record<string, { segundos: number; aceito: boolean }>;
}

/** O que nunca pode sobrar num SVG gravado: o que roda, o que busca fora, o que expande. */
function perigos(svg: string): string[] {
  const achados: string[] = [];
  const regras: [string, RegExp][] = [
    ['script', /<(?:[\w.-]+:)?script\b|script:/i],
    ['foreignObject', /foreignObject/i],
    ['evento on*', /\son[a-z]+\s*=/i],
    ['javascript:', /javascript:/i],
    ['data:', /data:/i],
    ['animação', /<(?:[\w.-]+:)?(?:set|animate\w*)\b/i],
    ['DTD ou entidade', /<!DOCTYPE|<!ENTITY|&[a-z]\w*;(?<!&(?:amp|lt|gt|quot|apos);)/i],
    ['CDATA', /<!\[CDATA\[/],
    ['instrução de processamento', /<\?(?!xml version="1\.0" encoding="UTF-8"\?>)/],
    ['@import', /@import/i],
    ['endereço externo', /(?:https?:)?\/\/(?!www\.w3\.org\/(?:2000\/svg|1999\/xlink)")/i],
  ];
  for (const [nome, re] of regras) if (re.test(svg)) achados.push(nome);
  return achados;
}

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
let php: ServidorPhp;
let navegador: Browser;
let saidas: Record<string, string | null>;
let raizScript: RaizDeTeste | undefined;
const pedidosDeFora: string[] = [];

async function cliente(): Promise<ClientePhp> {
  const c = new ClientePhp(php.url);
  await c.entrar(`${P}admin`, SENHA);
  return c;
}

/** Envia um arquivo como logotipo pela tela da Aparência; devolve o aviso e o que ficou gravado. */
async function enviarLogo(svg: string | Buffer): Promise<{ aviso: string; caminho: string | null }> {
  const c = await cliente();
  const r = await c.postar('index.php?m=admin&a=appearance_save', {
    op: 'save',
    logo: new File([new Uint8Array(Buffer.from(svg))], 'logo.svg', { type: 'image/svg+xml' }),
  });
  const [linha] = (await amb.deps.banco.db.execute(
    sql`SELECT setting_value AS v FROM settings WHERE setting_key = 'brand.logo'`,
  )) as unknown as [{ v: string | null }[]];
  return { aviso: r.avisos.map((a) => a.texto).join(' | '), caminho: linha[0]?.v ?? null };
}

async function novaPagina(): Promise<Page> {
  const ctx = await navegador.newContext({ viewport: { width: 400, height: 300 }, deviceScaleFactor: 1 });
  // Nada sai da máquina: pedido a outro host é anotado e respondido com 404.
  await ctx.route(/^(?!http:\/\/127\.0\.0\.1[:/]|data:|about:)/, async (rota) => {
    pedidosDeFora.push(rota.request().url());
    await rota.fulfill({ status: 404, body: '' });
  });
  return ctx.newPage();
}

/** Abre o arquivo direto na aba, como quem segue um link para ele. */
async function abrirDireto(url: string): Promise<{ titulo: string; raiz: string; dialogo: boolean }> {
  const pagina = await novaPagina();
  let dialogo = false;
  pagina.on('dialog', (d) => {
    dialogo = true;
    void d.dismiss();
  });
  await pagina.goto(url);
  await pagina.waitForTimeout(800);
  const titulo = await pagina.evaluate(() => document.title);
  const raizDoc = await pagina.evaluate(
    () => `${document.documentElement.namespaceURI ?? ''} ${document.documentElement.localName}`,
  );
  await pagina.context().close();
  return { titulo, raiz: raizDoc, dialogo };
}

/** O desenho de um SVG num <img> de tamanho fixo (PNG da área da imagem). */
async function desenho(src: string, largura: number, altura: number): Promise<Buffer> {
  const pagina = await novaPagina();
  await pagina.setContent(
    `<body style="margin:0;background:#fff"><img id="i" src="${src}" width="${largura}" height="${altura}"></body>`,
  );
  await pagina.waitForFunction(() => {
    const i = document.querySelector('#i');
    return i !== null && i.complete;
  });
  const largo = await pagina.evaluate(() => document.querySelector('#i')?.naturalWidth ?? 0);
  expect(largo, `a imagem não carregou: ${src.slice(0, 80)}`).toBeGreaterThan(0);
  const png = await pagina.locator('#i').screenshot();
  await pagina.context().close();
  return png;
}

const dataUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  await limparTentativas(amb.deps);
  await amb.deps.banco.db.execute(sql`DELETE FROM settings WHERE setting_key LIKE 'brand.%'`);
  await criarUsuario(amb.deps.banco.db, {
    username: `${P}admin`,
    senha: SENHA,
    admin: true,
    email: `${P}admin@example.com`,
  });
  saidas = limparNoPhp({
    ...Object.fromEntries(Object.entries(ATAQUES).map(([k, v]) => [`ataque:${k}`, v.svg])),
    ...Object.fromEntries(Object.entries(LEGITIMOS).map(([k, v]) => [`legitimo:${k}`, v.svg])),
  });
  raiz = raizDeTeste();
  php = await ServidorPhp.iniciar(BANCO, raiz.ambientePhp, {
    raizPublica: raiz.publica,
    sessoesProprias: true,
  });
  navegador = await chromium.launch({ chromiumSandbox: false });
}, 120_000);

afterAll(async () => {
  raizScript?.apagar();
  await navegador?.close();
  await php?.parar();
  raiz?.apagar();
  if (amb) {
    await amb.deps.banco.db.execute(sql`DELETE FROM settings WHERE setting_key LIKE 'brand.%'`);
    await amb.deps.banco.db.execute(sql`DELETE FROM audit_log WHERE action = 'appearance.svg_u8'`);
    await limparFixtures(amb.deps.banco.db, P);
    await amb.encerrar();
  }
});

// ---------------------------------------------------------------------------

describe('Aparência do PHP: limpeza do SVG (U8)', () => {
  it('os dois vetores do achado (prefixo e entidade) são recusados', () => {
    expect(saidas['ataque:prefixo'], saidas['ataque:prefixo'] ?? '').toBeNull();
    expect(saidas['ataque:entidade'], saidas['ataque:entidade'] ?? '').toBeNull();
  });

  it.each(Object.keys(ATAQUES))(
    'variação "%s": recusada ou limpa, sem nada que rode ou busque fora',
    (nome) => {
      const saida = saidas[`ataque:${nome}`];
      if (saida === null || saida === undefined) {
        expect(ATAQUES[nome]!.nova, `"${nome}" foi recusado; o esperado era limpar`).toBe('recusa');
        return;
      }
      expect(perigos(saida), saida.slice(0, 400)).toEqual([]);
      expect(
        ATAQUES[nome]!.nova,
        `"${nome}" foi aceito; o esperado era recusar:\n${saida.slice(0, 400)}`,
      ).toBe('limpa');
      expect(saida.startsWith(`<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="${NS}"`)).toBe(true);
    },
  );

  it.each(Object.keys(LEGITIMOS))('legítimo (%s): aceito, reescrito sem metadados e estável', (nome) => {
    const saida = saidas[`legitimo:${nome}`];
    expect(saida, `"${nome}" foi recusado`).toBeTypeOf('string');
    expect(perigos(saida!), saida!).toEqual([]);
    expect(saida!.startsWith(`<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="${NS}"`)).toBe(true);
    // Metadados de editor e comentários não vão para o arquivo; o desenho vai.
    expect(saida).not.toMatch(/inkscape:|sodipodi:|<metadata|rdf:|<!--|DOCTYPE/);
    for (const parte of [
      '<path',
      '<rect',
      '<linearGradient',
      '<radialGradient',
      '<use',
      '<filter',
      '<style',
    ]) {
      const original = LEGITIMOS[nome]!.svg;
      if (new RegExp(`${parte}\\b`).test(original)) expect(saida, parte).toContain(parte);
    }
    // Limpar o que já foi limpo não muda nada (o script de conferência conta com isso).
    expect(limparNoPhp({ x: saida! }).x).toBe(saida);
  });

  it('Inkscape: referências internas e espaço preservado ficam', () => {
    const s = saidas['legitimo:Inkscape']!;
    expect(s).toContain(`xmlns:xlink="${XL}"`);
    expect(s).toContain('xlink:href="#linearGradient1"');
    expect(s).toContain("fill:url('#linearGradient2')");
    expect(s).toContain('xml:space="preserve"');
    expect(s).toContain('>Hospital</tspan>');
  });
});

describe('Aparência do PHP: o SVG limpo no navegador (U8)', () => {
  it.each(Object.keys(LEGITIMOS))('legítimo (%s): o limpo desenha igual ao original', async (nome) => {
    const { svg, largura, altura } = LEGITIMOS[nome]!;
    const original = await desenho(dataUrl(svg), largura, altura);
    const limpo = await desenho(dataUrl(saidas[`legitimo:${nome}`]!), largura, altura);
    expect(limpo.equals(original), `"${nome}" mudou de aparência depois da limpeza`).toBe(true);
  });
});

/**
 * Junção da etapa 4 (24/12/2026): com o limparSvg do app (svg.ts, XA3) no
 * mesmo branch da U8, o mesmo corpus passa pelos dois. Os dois decidem igual
 * (recusar ou gravar limpo) e nada do que um deles grava roda script ou busca
 * fora. O que ainda difere é o que a U8 deixou registrado em
 * docs/correcoes-legado.md ("Diferenças em relação ao app novo") e
 * webapp/docs/porte-aparencia.md (§6, PDA1): a lista fica aqui, com o motivo,
 * e o app não muda sem decisão do dono.
 */
const DIVERGENCIAS_PHP_APP: Record<string, string> = {
  'ataque:style com url externo e @import':
    'o app descarta o <s:style> pelo prefixo e grava o resto; o PHP anda pelo espaço de nomes, lê o @import e recusa',
  'legitimo:Illustrator com recursos de edição (entidades ns_* e PGF em CDATA)':
    'o PHP aceita o subconjunto da Adobe (entidades ns_*) e o CDATA; o app recusa DOCTYPE com entidade e CDATA',
  'legitimo:Illustrator com <style> em CDATA': 'o PHP aceita <style> em CDATA; o app recusa CDATA',
  'legitimo:<style> em CDATA escrito à mão': 'o PHP aceita <style> em CDATA; o app recusa CDATA',
};

describe('Aparência: PHP (U8) × app (svg.ts) no mesmo corpus', () => {
  const casos = [
    ...Object.entries(ATAQUES).map(([k, v]) => [`ataque:${k}`, v.svg] as const),
    ...Object.entries(LEGITIMOS).map(([k, v]) => [`legitimo:${k}`, v.svg] as const),
  ];
  it.each(casos.map(([k]) => k))('%s: a mesma decisão nos dois (ou a divergência registrada)', (chave) => {
    const entrada = casos.find(([k]) => k === chave)![1];
    const app = limparSvg(new Uint8Array(Buffer.from(entrada)));
    const php = saidas[chave] ?? null;
    if (app !== null) expect(perigos(app), app.slice(0, 400)).toEqual([]);
    const motivo = DIVERGENCIAS_PHP_APP[chave];
    if (motivo === undefined) {
      expect(app === null ? 'recusa' : 'grava', `app × PHP em "${chave}"`).toBe(
        php === null ? 'recusa' : 'grava',
      );
    } else {
      expect(
        app === null ? 'recusa' : 'grava',
        `divergência registrada deixou de existir: ${motivo}`,
      ).not.toBe(php === null ? 'recusa' : 'grava');
    }
  });
});

describe('Aparência do PHP: envio pela tela (U8)', () => {
  it.each([
    ['prefixo', PREFIXO],
    ['entidade', ENTIDADE],
  ])('%s: recusado com a mensagem de sempre, e nada fica no disco', async (_nome, svg) => {
    const r = await enviarLogo(svg);
    // Se algo foi gravado (o código de antes gravava), aberto direto ele não pode rodar nada.
    if (r.caminho) {
      const aberto = await abrirDireto(`${php.url}/${r.caminho}`);
      expect(aberto.titulo, `${r.caminho} rodou script aberto direto`).not.toMatch(/XSS/);
    }
    expect(r.aviso).toContain(`Logotipo: ${MENSAGEM}`);
    expect(r.caminho).toBeNull();
    const pasta = join(raiz.publica, 'uploads', 'branding');
    expect(existsSync(pasta) ? readdirSync(pasta).filter((f) => f.endsWith('.svg')) : []).toEqual([]);
  });

  it.each(Object.entries(FORA))(
    '%s (busca host de fora pelo CSS de um atributo): recusado; e, se gravado, aberto direto sem CSP não busca nada',
    async (_nome, svg) => {
      const pasta = join(raiz.publica, 'uploads', 'branding');
      const antes = pedidosDeFora.length;
      const r = await enviarLogo(svg);
      // O código de antes gravava e o arquivo, aberto direto (php -S não manda a CSP), buscava o host de fora.
      if (r.caminho) await abrirDireto(`${php.url}/${r.caminho}`);
      expect(pedidosDeFora.slice(antes), `${r.caminho ?? ''} buscou host de fora`).toEqual([]);
      expect(r.aviso).toContain(`Logotipo: ${MENSAGEM}`);
      expect(r.caminho).toBeNull();
      expect(existsSync(pasta) ? readdirSync(pasta).filter((f) => f.endsWith('.svg')) : []).toEqual([]);
    },
  );

  it('estilo com regra @ (favicon com tema escuro): recusado, e a mensagem diz o motivo (v2reg-01)', async () => {
    const r = await enviarLogo(ATAQUES['favicon com @media (tema escuro)']!.svg);
    expect(r.aviso).toContain(`Logotipo: ${MENSAGEM}`);
    expect(r.aviso).toContain('estilo com regra @ (@media, @font-face, @import)');
    expect(r.caminho).toBeNull();
  });

  it('foreignObject com iframe: gravado limpo e, aberto direto, não roda nada', async () => {
    const r = await enviarLogo(FOREIGN);
    expect(r.aviso).toBe('Aparência salva.');
    expect(r.caminho).toMatch(/^uploads\/branding\/logo_[0-9a-f]{12}\.svg$/);
    const aberto = await abrirDireto(`${php.url}/${r.caminho}`);
    expect(aberto.titulo, `${r.caminho} rodou script aberto direto`).not.toMatch(/XSS/);
    expect(aberto.dialogo).toBe(false);
    expect(aberto.raiz).toBe(`${NS} svg`);
    const gravado = readFileSync(join(raiz.publica, r.caminho!), 'utf8');
    expect(perigos(gravado), gravado).toEqual([]);
  });

  it('Inkscape: aceito, gravado já reescrito; aberto direto não roda nada e aparece igual ao original', async () => {
    // Só os pedidos deste caso: no código sem o ajuste, os casos de cima
    // (FORA) buscam o host de fora e não devem derrubar este.
    const antes = pedidosDeFora.length;
    const r = await enviarLogo(INKSCAPE);
    expect(r.aviso).toBe('Aparência salva.');
    expect(r.caminho).toMatch(/^uploads\/branding\/logo_[0-9a-f]{12}\.svg$/);
    const gravado = readFileSync(join(raiz.publica, r.caminho!), 'utf8');
    expect(gravado).toBe(saidas['legitimo:Inkscape']);
    // A troca de imagem apagou a anterior: só o arquivo atual fica na pasta.
    expect(readdirSync(join(raiz.publica, 'uploads', 'branding')).filter((f) => f.endsWith('.svg'))).toEqual([
      r.caminho!.split('/').pop(),
    ]);
    const aberto = await abrirDireto(`${php.url}/${r.caminho}`);
    expect(aberto.titulo).not.toMatch(/XSS/);
    expect(aberto.raiz).toBe(`${NS} svg`);
    const servido = await desenho(`${php.url}/${r.caminho}`, 200, 80);
    const original = await desenho(dataUrl(INKSCAPE), 200, 80);
    expect(servido.equals(original), 'o logo servido não aparece igual ao original').toBe(true);
    expect(pedidosDeFora.slice(antes)).toEqual([]);
  });
});

describe('Aparência do PHP: custo da limpeza (U8, ajuste da verificação)', () => {
  it('no teto de 2 MiB do envio, nenhum SVG prende a requisição (antes: de 20 s a mais de 300 s)', () => {
    const teto = 2 * 1024 * 1024;
    // Até 1 KiB abaixo do teto: o reescrito (com a declaração XML e os elementos vazios fechados)
    // também tem de caber nos 2 MiB (ajuste da verificação, rodada 2).
    const encher = (abre: string, peca: string, fecha: string) =>
      abre + peca.repeat(Math.floor((teto - 1024 - abre.length - fecha.length) / peca.length)) + fecha;
    const atributos = (n: number, prefixo = 'a', valor = (_i: number) => '1') =>
      Array.from({ length: n }, (_, i) => `${prefixo}${i}="${valor(i)}"`).join(' ');
    const t = tempoNoPhp({
      urlNoAtributo: encher(
        `<svg xmlns="${NS}"><defs><linearGradient id="a"/></defs><rect fill="`,
        'url(#a)',
        '"/></svg>',
      ),
      urlNoStyle: encher(
        `<svg xmlns="${NS}"><defs><linearGradient id="a"/></defs><rect style="fill:`,
        'url(#a)',
        '"/></svg>',
      ),
      atributos40mil: `<svg xmlns="${NS}"><g ${atributos(40_000)}/></svg>`,
      xmlns40mil: `<svg xmlns="${NS}" ${atributos(40_000, 'xmlns:p', (i) => `urn:x${i}`)}/>`,
      atributos256PorElemento: encher(`<svg xmlns="${NS}">`, `<g ${atributos(256)}/>`, '</svg>'),
      // 5 + 7 × 18 723 = 131 066 unidades de CSS: dentro do teto de 128 KiB (131 072)
      estiloNoTeto: `<svg xmlns="${NS}"><defs><linearGradient id="a"/></defs><rect style="fill:${'url(#a)'.repeat(18_723)}"/></svg>`,
      atributos257: `<svg xmlns="${NS}"><g ${atributos(257)}/></svg>`,
    });
    // url(#id) repetido: aceito, numa passada só (antes ~21 s no 8.3 e ~34 s no 8.4).
    expect(t.urlNoAtributo).toMatchObject({ aceito: true });
    expect(t.urlNoAtributo!.segundos).toBeLessThan(1);
    // no style: acima do teto de 128 KiB de CSS por arquivo (o mesmo do app) recusa na hora; no teto,
    // o filtro do CSS (linear, ~1 s por MiB) leva poucos décimos (antes: 2 MiB de CSS, ~44 s no 8.3).
    expect(t.urlNoStyle).toMatchObject({ aceito: false });
    expect(t.urlNoStyle!.segundos).toBeLessThan(1);
    expect(t.estiloNoTeto).toMatchObject({ aceito: true });
    expect(t.estiloNoTeto!.segundos).toBeLessThan(2);
    // milhares de atributos num elemento: recusado antes do parser (antes, 20 a 30 s só no loadXML).
    expect(t.atributos40mil).toMatchObject({ aceito: false });
    expect(t.atributos40mil!.segundos).toBeLessThan(1);
    expect(t.xmlns40mil).toMatchObject({ aceito: false });
    expect(t.xmlns40mil!.segundos).toBeLessThan(1);
    // no teto (256 por elemento) ainda passa, e rápido; 257 recusa.
    expect(t.atributos256PorElemento).toMatchObject({ aceito: true });
    expect(t.atributos256PorElemento!.segundos).toBeLessThan(3);
    expect(t.atributos257).toMatchObject({ aceito: false });
  }, 600_000);

  it('xmlns acumulados em elementos aninhados e texto em UTF-7 escondido por BOM: recusados na hora (antes: de 20 s a mais de 60 s)', () => {
    /** <g> aninhados, cada um com `porNivel` declarações xmlns, e `folhas` elementos com prefixo dentro. */
    const aninhado = (niveis: number, porNivel: number, folhas: number, abre = `<svg xmlns="${NS}">`) => {
      let corpo = abre;
      for (let n = 0; n < niveis; n++) {
        corpo += `<g ${Array.from({ length: porNivel }, (_, k) => `xmlns:p${n}_${k}="u:${k}"`).join(' ')}>`;
      }
      return `${corpo}${'<p0_0:a/>'.repeat(folhas)}${'</g>'.repeat(niveis)}</svg>`;
    };
    const t = tempoNoPhp({
      // V2U8-01: o q6 da verificação (1,7 MB), cada elemento dentro do teto de 256 atributos
      q6: aninhado(200, 200, 99_000),
      // no teto (64 declarações no arquivo), aninhadas, com 99 mil folhas: aceito e rápido
      noTetoDeXmlns: aninhado(63, 1, 99_000),
      // V2U8-03: 40 mil atributos com o "=" escrito em UTF-7 (o teto de atributos não os via)
      atributosUtf7:
        ` \uFEFF<?xml version="1.0" encoding="UTF-7"?><svg xmlns="${NS}">+ADw-rect` +
        `${Array.from({ length: 40_000 }, (_, i) => ` a${i}+AD0AIgAi-`).join('')}/+AD4-</svg>`,
    });
    expect(t.q6).toMatchObject({ aceito: false });
    expect(t.q6!.segundos).toBeLessThan(1);
    expect(t.noTetoDeXmlns).toMatchObject({ aceito: true });
    expect(t.noTetoDeXmlns!.segundos).toBeLessThan(2);
    expect(t.atributosUtf7).toMatchObject({ aceito: false });
    expect(t.atributosUtf7!.segundos).toBeLessThan(1);
  }, 600_000);

  it('entidades ns_* da Adobe no texto não fazem o gravado passar do teto de 2 MiB (antes: 1,8 MB virava 36 MB)', () => {
    const ents = Array.from(
      { length: 20 },
      (_, i) => `<!ENTITY ns_${String.fromCharCode(97 + i)} "http://ns.adobe.com/${'A'.repeat(99)}">`,
    ).join('');
    const svg =
      '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" ' +
      `"http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [${ents}]>` +
      `<svg xmlns="${NS}" width="10" height="10">${`<text>${'&ns_a;'.repeat(8_333)}</text>`.repeat(36)}</svg>`;
    expect(svg.length).toBeLessThan(2 * 1024 * 1024);
    const r = limparNoPhp({ ampliado: svg }).ampliado ?? null;
    // Expandido, o texto passa do teto: recusado (antes, aceito e gravado com 36 MB).
    expect(r === null ? null : Buffer.byteLength(r), 'o SVG limpo passou do teto do envio').toBeNull();
    // O Illustrator de verdade (as entidades só nos xmlns) continua aceito.
    expect(limparNoPhp({ x: ILLUSTRATOR_EDICAO }).x).toBeTypeOf('string');
  }, 120_000);
});

describe('Aparência do PHP: script de conferência dos SVGs já gravados (U8)', () => {
  /** Como a regex de antes gravava o vetor do prefixo: intacto. */
  const GRAVADO_ANTES = PREFIXO;
  const ARQ = {
    recusado: 'logo_aaaaaaaaaaaa.svg',
    mudaria: 'favicon_bbbbbbbbbbbb.svg',
    igual: 'logo_light_cccccccccccc.svg',
    orfao: 'login_bg_dddddddddddd.svg',
    // gravado com escape de CSS num atributo (passava pela U8 sem o ajuste): agora recusaria
    escape: 'favicon_eeeeeeeeeeee.svg',
  };
  let pasta: string;

  const rodar = (...args: string[]) =>
    execFileSync(process.env.PHP_BIN ?? 'php', [join(RAIZ, 'scripts/aparencia-svg-conferir.php'), ...args], {
      env: { ...process.env, ...raizScript!.ambientePhp, UNIFICAR_DB_NAME: BANCO },
      encoding: 'utf8',
    });
  const chave = async (k: string) => {
    const [l] = (await amb.deps.banco.db.execute(
      sql`SELECT setting_value AS v FROM settings WHERE setting_key = ${k}`,
    )) as unknown as [{ v: string | null }[]];
    return l[0]?.v ?? null;
  };
  /** A saída nunca traz conteúdo de SVG: só nomes, números, situações e chaves. */
  const semConteudo = (saida: string) => {
    expect(saida).not.toMatch(/<svg|<\/|script|XSS|xmlns|Hospital/i);
  };

  beforeAll(async () => {
    raizScript = raizDeTeste();
    pasta = join(raizScript.publica, 'uploads', 'branding');
    mkdirSync(pasta, { recursive: true });
    writeFileSync(join(pasta, ARQ.recusado), GRAVADO_ANTES);
    writeFileSync(join(pasta, ARQ.mudaria), INKSCAPE);
    writeFileSync(join(pasta, ARQ.igual), saidas['legitimo:Figma']!);
    writeFileSync(join(pasta, ARQ.orfao), SIMBOLO);
    writeFileSync(join(pasta, ARQ.escape), FORA.l05);
    writeFileSync(join(pasta, 'logo_eeeeeeeeeeee.png'), Buffer.from('nao-e-svg'));
    await amb.deps.banco.db.execute(sql`DELETE FROM settings WHERE setting_key LIKE 'brand.%'`);
    await amb.deps.banco.db.execute(sql`DELETE FROM audit_log WHERE action = 'appearance.svg_u8'`);
    for (const [k, v] of [
      ['brand.logo', `uploads/branding/${ARQ.recusado}`],
      ['brand.unit.2.logo', `uploads/branding/${ARQ.recusado}`],
      ['brand.favicon', `uploads/branding/${ARQ.mudaria}`],
      ['brand.logo_light', `uploads/branding/${ARQ.igual}`],
      ['brand.login_bg', 'uploads/branding/login_bg_ffffffffffff.svg'],
      ['brand.primary', '#0055a4'],
    ] as const) {
      await amb.deps.banco.db.execute(
        sql`INSERT INTO settings (setting_key, setting_value) VALUES (${k}, ${v})
            ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      );
    }
  });

  it('sem --aplicar: lista situação e chaves de cada arquivo e não muda nada', async () => {
    const antes = Object.fromEntries(
      readdirSync(pasta).map((f) => [f, readFileSync(join(pasta, f), 'utf8')]),
    );
    const saida = rodar();
    semConteudo(saida);
    expect(saida).toMatch(
      new RegExp(`${ARQ.recusado}\\s+\\d+\\s+recusaria\\s+brand\\.logo, brand\\.unit\\.2\\.logo`),
    );
    expect(saida).toMatch(new RegExp(`${ARQ.mudaria}\\s+\\d+\\s+mudaria\\s+brand\\.favicon`));
    expect(saida).toMatch(new RegExp(`${ARQ.igual}\\s+\\d+\\s+igual\\s+brand\\.logo_light`));
    expect(saida).toMatch(new RegExp(`${ARQ.orfao}\\s+\\d+\\s+mudaria\\s+\\(nenhuma\\)`));
    expect(saida).toMatch(new RegExp(`${ARQ.escape}\\s+\\d+\\s+recusaria\\s+\\(nenhuma\\)`));
    expect(saida).toContain('não está na pasta (a tela mostra imagem quebrada): brand.login_bg.');
    expect(saida).toContain('Total: 5 arquivo(s); igual 1, mudaria 2, recusaria 2.');
    expect(saida).toContain('Nada foi gravado.');
    expect(
      Object.fromEntries(readdirSync(pasta).map((f) => [f, readFileSync(join(pasta, f), 'utf8')])),
    ).toEqual(antes);
    expect(await chave('brand.logo')).toBe(`uploads/branding/${ARQ.recusado}`);
  });

  it('com --aplicar: guarda o original, reescreve, retira o recusado e audita só nomes e chaves', async () => {
    const saida = rodar('--aplicar');
    semConteudo(saida);
    // Recusado: fora da pasta pública, chaves limpas.
    expect(existsSync(join(pasta, ARQ.recusado))).toBe(false);
    expect(await chave('brand.logo')).toBeNull();
    expect(await chave('brand.unit.2.logo')).toBeNull();
    // Mudaria e usado: nome novo, limpo, chave apontada; o antigo saiu.
    const favicon = await chave('brand.favicon');
    expect(favicon).toMatch(/^uploads\/branding\/favicon_[0-9a-f]{12}\.svg$/);
    expect(favicon).not.toBe(`uploads/branding/${ARQ.mudaria}`);
    expect(readFileSync(join(raizScript!.publica, favicon!), 'utf8')).toBe(saidas['legitimo:Inkscape']);
    expect(existsSync(join(pasta, ARQ.mudaria))).toBe(false);
    // Mudaria e órfão: reescrito no lugar. Igual: intacto. PNG: não é com ele.
    expect(readFileSync(join(pasta, ARQ.orfao), 'utf8')).toBe(saidas['legitimo:símbolo com use #ref']);
    expect(readFileSync(join(pasta, ARQ.igual), 'utf8')).toBe(saidas['legitimo:Figma']);
    expect(readFileSync(join(pasta, 'logo_eeeeeeeeeeee.png'), 'utf8')).toBe('nao-e-svg');
    expect(await chave('brand.primary')).toBe('#0055a4');
    // Os originais ficaram guardados fora da pasta pública.
    const guarda = join(raizScript!.publica, 'storage', 'aparencia-svg-u8');
    const [rodada] = readdirSync(guarda);
    expect(readdirSync(join(guarda, rodada!)).sort()).toEqual(
      [ARQ.mudaria, ARQ.orfao, ARQ.recusado, ARQ.escape].sort(),
    );
    expect(existsSync(join(pasta, ARQ.escape))).toBe(false);
    expect(readFileSync(join(guarda, rodada!, ARQ.recusado), 'utf8')).toBe(GRAVADO_ANTES);
    // Auditoria: uma linha por arquivo tratado, só ação, nome gerado e chaves.
    const [linhas] = (await amb.deps.banco.db.execute(
      sql`SELECT details FROM audit_log WHERE action = 'appearance.svg_u8' ORDER BY id`,
    )) as unknown as [{ details: string }[]];
    expect(linhas).toHaveLength(4);
    for (const l of linhas) {
      const d = JSON.parse(l.details) as Record<string, unknown>;
      expect(Object.keys(d).every((k) => ['acao', 'arquivo', 'novo', 'chaves'].includes(k))).toBe(true);
      expect(l.details).not.toMatch(/<svg|script|xmlns/i);
    }
  });

  it('rodar de novo não muda nada: tudo igual', () => {
    const saida = rodar();
    expect(saida).toContain('Total: 3 arquivo(s); igual 3, mudaria 0, recusaria 0.');
    expect(saida).toContain('Não há o que consertar.');
    expect(rodar('--aplicar')).toContain('Nada a consertar.');
  });

  it('banco errado ou fora do ar: diz o motivo e sai com 1, sem conteúdo nem dado (V1-U8-01)', () => {
    for (const args of [[], ['--aplicar']]) {
      let codigo = 0;
      let saida = '';
      try {
        execFileSync(
          process.env.PHP_BIN ?? 'php',
          [join(RAIZ, 'scripts/aparencia-svg-conferir.php'), ...args],
          {
            env: {
              ...process.env,
              ...raizScript!.ambientePhp,
              UNIFICAR_DB_NAME: 'unificar_u8_banco_que_nao_existe',
            },
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
          },
        );
      } catch (e) {
        const err = e as { status: number; stdout: string; stderr: string };
        codigo = err.status;
        saida = `${err.stdout}${err.stderr}`;
      }
      expect(codigo, saida).toBe(1);
      expect(saida).toContain('Erro: não foi possível ler o banco ou gravar nele');
      semConteudo(saida);
    }
  });

  it('rodado sobre o código de antes da U8 (sem o SvgSanitizer): não põe a culpa no banco (v2reg-02)', () => {
    // Uma cópia do núcleo sem core/src/SvgSanitizer.php, como no servidor antes de publicar.
    const app = mkdtempSync(join(tmpdir(), 'u8-sem-limpeza-'));
    try {
      cpSync(join(RAIZ, 'core'), join(app, 'core'), { recursive: true });
      rmSync(join(app, 'core', 'src', 'SvgSanitizer.php'));
      mkdirSync(join(app, 'scripts'));
      for (const f of ['_cli.php', 'aparencia-svg-conferir.php']) {
        copyFileSync(join(RAIZ, 'scripts', f), join(app, 'scripts', f));
      }
      let codigo = 0;
      let saida = '';
      try {
        execFileSync(process.env.PHP_BIN ?? 'php', [join(app, 'scripts', 'aparencia-svg-conferir.php')], {
          env: { ...process.env, ...raizScript!.ambientePhp, UNIFICAR_APP: app, UNIFICAR_DB_NAME: BANCO },
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (e) {
        const err = e as { status: number; stdout: string; stderr: string };
        codigo = err.status;
        saida = `${err.stdout}${err.stderr}`;
      }
      expect(codigo, saida).toBe(1);
      expect(saida).not.toContain('banco');
      expect(saida).toContain('Erro: falha inesperada');
      expect(saida).toContain('core/src/SvgSanitizer.php');
      expect(saida).toContain('Nada foi alterado.');
      semConteudo(saida);
    } finally {
      rmSync(app, { recursive: true, force: true });
    }
  });
});
