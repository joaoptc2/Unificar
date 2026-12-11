/**
 * DocLayout::renderHtml(): a página do documento no papel timbrado — @page
 * no tamanho exato, margens como espaçadores thead/tfoot repetidos, cabeçalho
 * e rodapé fixos ou em fluxo, fundo, capa, CSS do conteúdo em paridade com o
 * editor e o script que promove o cabeçalho em fluxo e pagina a tela.
 *
 * O texto gerado é o MESMO do PHP, byte a byte, para as mesmas entradas
 * (diferencial em apps/api/test/diferencial/documentos-papel.test.ts). Os
 * trechos estáticos foram copiados do DocLayout.php; o script da página é o
 * mesmo texto. O custom_css do layout e o extra_css passam por
 * sanitizarCssDoLayout, os nomes de fonte são escapados para string CSS
 * (stringCss) e '<' sai dos valores da paleta — como no PHP desde a correção
 * das divergências D3 e D4 (CssSanitizer::cleanLayout, DocLayout::cssString).
 * Diferenças, todas registradas na especificação:
 *
 *   - nonce (opcional) nos <style> e <script>: a página é servida com CSP
 *     própria; um </style><script> que escapasse dos filtros não roda;
 *   - cspMeta (opcional): a CSP do PDF, num <meta> logo após o charset;
 *   - D5: cabeçalho, rodapé e modelo de capa do layout sanitizados de novo
 *     (sem efeito em linhas já limpas: o sanitizador é idempotente);
 *   - D24: variável dentro de um valor de atributo → o trecho passa de novo
 *     pela lista de atributos depois da substituição (comVariaveis).
 *
 * O conteúdo e a capa do documento NÃO são sanitizados aqui, como no PHP:
 * quem chama sanitiza (render.php:123-125) — a Intranet faz isso na rota.
 */
import { cssDoConteudo } from './conteudoCss';
import {
  bytesDeCssDeFontes,
  cssDeFontes,
  dimensoes,
  fontesDo,
  stringCss,
  tamanhoCss,
  tamanhosDo,
  vazioPhp,
  type CampoHtmlDoLayout,
  type LayoutDocumento,
} from './layout';
import { escaparHtml, trimPhp } from './php';
import { bytesUtf8 } from './utf8';
import { sanitizarCssDoLayout } from './sanitizarCss';
import { estimarNos, refiltrarAtributos, sanitizarHtml, variavelDentroDeTag } from './sanitizarHtml';
import {
  htmlDoLogo,
  mapaDeVariaveis,
  medirStrtrPhp,
  substituirVariaveis,
  type ContextoVariaveis,
  type MetaPapel,
} from './variaveis';

/** Tokens::printPalette(): as cores e a fonte do papel (o que o renderHtml usa). */
export interface PaletaImpressao {
  primary: string;
  on_primary: string;
  text: string;
  font: string;
}

export interface CapaPapel {
  /** Layout de capa; null/ausente = o próprio layout das páginas. */
  layout?: LayoutDocumento | null;
  /** HTML da capa; vazio = o modelo (cover_html) do layout de capa. */
  html?: string | null;
}

export interface OpcoesPapel {
  titulo: string;
  layout: LayoutDocumento;
  /** Já sanitizado por quem chama. */
  conteudoHtml: string;
  meta?: MetaPapel;
  /** Barra de ações (HTML confiável, montado pelo servidor). As páginas do app novo vão sem barra. */
  barra?: string;
  autoimpressao?: boolean;
  /** null/ausente = sem capa. */
  capa?: CapaPapel | null;
  fonte?: string | null;
  tamanho?: string | null;
  cssExtra?: string;
}

export interface AmbientePapel extends ContextoVariaveis {
  paleta: PaletaImpressao;
  /** Nonce da CSP para os <style>/<script> do papel. */
  nonce?: string;
  /** Conteúdo do <meta http-equiv="Content-Security-Policy"> (PDF). */
  cspMeta?: string;
  /**
   * A refiltragem das variáveis em atributo (D24) por quem chama — a API a
   * guarda pelo texto já trocado (§21.6, sondas ao vivo: 40 pedidos ao mesmo
   * papel refaziam o parse5 da parte 40 vezes). Ausente = refiltrarAtributos.
   * Tem de devolver exatamente o que refiltrarAtributos devolveria.
   */
  refiltrar?: (html: string) => string;
}

/** Um único respiro (mm) entre cabeçalho/rodapé e o corpo, no papel e na tela. */
const RESPIRO = 4;

/**
 * O que o papel reserva no alto e no pé de CADA folha (mm) — os espaçadores
 * do thead/tfoot: margem + cabeçalho/rodapé fixo + respiro —, o que sobra
 * para o corpo (a conta do --doc-body-h, antes do piso de 40 mm) e o limite
 * que o Chromium aceita para repetir o thead e o tfoot: ¼ da altura da
 * página (medido: no A4, 74,25 mm repete e 74,3 mm não). Acima do limite, o
 * papel leva a faixa para o padding da célula do corpo, clonado em cada folha
 * (achado pdf-05, corrigido nos dois lados) — desde que sobrem para o corpo
 * os 40 mm que o papel já supõe (corpoCabe). Sem isso, o padding clonado
 * deixava ~1 mm por folha, o Chromium fatiava as imagens em centenas de
 * folhas e, com as faixas maiores que a página, a impressão travava: nesse
 * layout degenerado o papel fica como antes e o cadastro avisa (D26).
 */
export function faixasDoPapel(layout: LayoutDocumento): {
  topo: number;
  base: number;
  limite: number;
  corpo: number;
} {
  const [, h] = dimensoes(layout.pageSize, layout.orientation);
  const hh = layout.headerHeight ?? 0;
  const fh = layout.footerHeight ?? 0;
  const repeteCabecalho = hh > 0 && parteDoLayout(layout, 'headerHtml') !== '';
  const repeteRodape = fh > 0 && parteDoLayout(layout, 'footerHtml') !== '';
  const topo = layout.marginTop + (repeteCabecalho ? hh + RESPIRO : 0);
  const base = layout.marginBottom + (repeteRodape ? fh + RESPIRO : 0);
  return { topo, base, limite: h / 4, corpo: h - topo - base - 2 };
}

/** O piso do corpo que o papel supõe (o max(40, ...) do --doc-body-h), em mm. */
export const CORPO_MINIMO_MM = 40;

/**
 * Quais faixas vão para o padding clonado da célula na impressão: as acima
 * de ¼ da página, se o corpo ainda tiver o piso de 40 mm. Mesma conta do
 * DocLayout.php ($corpoCabe, $faixaTopo, $faixaBase).
 */
export function faixasNaCelula(topo: number, base: number, h: number): { topo: boolean; base: boolean } {
  const corpoCabe = h - topo - base - 2 >= CORPO_MINIMO_MM;
  return { topo: corpoCabe && topo * 4 > h, base: corpoCabe && base * 4 > h };
}

/** A geometria que o script da página recebe (o objeto C do PHP). */
export interface GeometriaPapel {
  w: number;
  h: number;
  mt: number;
  mb: number;
  hh: number;
  fh: number;
  rh: 0 | 1;
  rf: 0 | 1;
}

const INICIO = String.raw`/* Pré-visualização paginada NA TELA + preparação da impressão.
   1. Cabeçalho/rodapé EM FLUXO (altura não informada no layout) são MEDIDOS
      e promovidos a fixos: assim repetem em toda página, o rodapé vai ao pé
      também na última, e o espaçador do papel recebe a altura real.
   2. A tela monta folhas separadas a partir do conteúdo contínuo, com a
      MESMA geometria do papel (margens, cabeçalho, rodapé e respiro), movendo
      blocos inteiros — e, em listas/tabelas, itens/linhas inteiros, como a
      impressão faz com break-inside:avoid. Numeração de lista continua na
      folha seguinte.
   Falha em silêncio, mantendo a folha contínua, se algo der errado. */
(function () {
`;
const C_ABRE = String.raw`    var C = {
`;
const C_FECHA = String.raw`        hhpx: 0, fhpx: 0
    };
`;
const MM = String.raw`    var MM = 96 / 25.4; // px por mm na tela
`;
const CARREGAR = String.raw`    function quandoCarregar(fn) {
        if (document.readyState === 'complete') { fn(); }
        else { window.addEventListener('load', fn); } // imagens do timbrado já medidas
    }
    quandoCarregar(function () { try { promover(); } catch (e) { if (window.console) { console.warn('cabeçalho em fluxo não promovido:', e); } } paginar(); });

`;
const PROMOVER = String.raw`    /* Mede o cabeçalho/rodapé em fluxo e os transforma em fixos (fora da
       tabela), ajustando os espaçadores do papel para a altura real. */
    function promover() {
        var body = document.querySelector('.sheet-body');
        if (!body) { return; }
        // O Chromium só repete um thead/tfoot com menos de 1/4 da página;
        // acima disso o espaçador não repetiria e o fixo cobriria o texto.
        var limite = C.h * MM / 4 - 1;
        var hf = body.querySelector('.doc-header-flow');
        var cell = body.querySelector('td.doc-cell');
        if (hf && !C.rh && (C.mt * MM + hf.offsetHeight + C.gap * MM) >= limite && cell) {
            // Alto demais para repetir: vira o primeiro bloco do corpo (só na
            // 1ª página), e o thead fica só com a margem — que repete sempre.
            var uma = document.createElement('div'); uma.className = 'doc-header-once doc-hf';
            uma.innerHTML = hf.innerHTML; uma.style.marginBottom = C.gap + 'mm';
            cell.insertBefore(uma, cell.firstChild);
            hf.parentNode.removeChild(hf);
            C.headOnce = uma; hf = null;
            if (window.console) { console.warn('Cabeçalho em fluxo maior que 1/4 da página: aparece só na primeira.'); }
        }
        if (hf && !C.rh && (C.mt * MM + hf.offsetHeight + C.gap * MM) < limite) {
            var hpx = hf.offsetHeight;
            var fixo = document.createElement('div');
            fixo.className = 'doc-header-fixed doc-hf';
            fixo.innerHTML = hf.innerHTML;
            fixo.style.height = hpx + 'px';
            body.insertBefore(fixo, body.querySelector('.doc-table'));
            hf.parentNode.removeChild(hf);
            var sp = body.querySelector('.doc-space-top');
            if (sp) { sp.style.height = (C.mt * MM + hpx + C.gap * MM) + 'px'; }
            C.hhpx = hpx; C.rh = 1;
        }
        var ff = body.querySelector('.doc-footer-flow');
        if (ff && !C.rf && (C.mb * MM + ff.offsetHeight + C.gap * MM) >= limite && cell) {
            var ult = document.createElement('div'); ult.className = 'doc-footer-once doc-hf';
            ult.innerHTML = ff.innerHTML; ult.style.marginTop = C.gap + 'mm';
            cell.appendChild(ult);
            ff.parentNode.removeChild(ff);
            C.footOnce = ult; ff = null;
        }
        if (ff && !C.rf && (C.mb * MM + ff.offsetHeight + C.gap * MM) < limite) {
            var fpx = ff.offsetHeight;
            var fixoF = document.createElement('div');
            fixoF.className = 'doc-footer-fixed doc-hf';
            fixoF.innerHTML = ff.innerHTML;
            fixoF.style.height = fpx + 'px';
            body.insertBefore(fixoF, body.querySelector('.doc-table'));
            ff.parentNode.removeChild(ff);
            var sb = body.querySelector('.doc-space-bottom');
            if (sb) { sb.style.height = (C.mb * MM + fpx + C.gap * MM) + 'px'; }
            C.fhpx = fpx; C.rf = 1;
        }
        // Altura útil do corpo para o limite das imagens (tela e papel).
        var topMm = C.mt + (C.rh ? (C.hhpx ? C.hhpx / MM : C.hh) + C.gap : 0);
        var botMm = C.mb + (C.rf ? (C.fhpx ? C.fhpx / MM : C.fh) + C.gap : 0);
        document.documentElement.style.setProperty('--doc-body-h', Math.max(40, C.h - topMm - botMm - 2) + 'mm');
    }
`;
const PAGINAR = String.raw`
    function paginar() {
        try {
            montar();
        } catch (e) {
            // Qualquer falha: volta à folha contínua, nunca deixa a tela em branco.
            document.body.classList.remove('js-paginado');
            if (window.console) { console.warn('Pré-visualização paginada indisponível:', e); }
        }
    }
    function montar() {
        // Não roda quando a página já está sendo impressa.
        if (window.matchMedia && window.matchMedia('print').matches) { return; }
        var body  = document.querySelector('.sheet-body');
        var wrap  = document.querySelector('.doc-screen-pages');
        if (!body || !wrap) { return; }
        var content = body.querySelector('.doc-content');
        if (!content) { return; }
        var headSrc = body.querySelector('.doc-header-fixed, .doc-header-flow');
        var footSrc = body.querySelector('.doc-footer-fixed, .doc-footer-flow');
        var headHTML = headSrc ? headSrc.innerHTML : '';
        var footHTML = footSrc ? footSrc.innerHTML : '';
        var blocks = Array.prototype.slice.call(content.children);
        if (C.headOnce) { blocks.unshift(C.headOnce); }
        if (C.footOnce) { blocks.push(C.footOnce); }
        if (!blocks.length) { return; }

        wrap.textContent = '';
        // Ativa a versão paginada ANTES de medir: com o contêiner display:none
        // as alturas viriam todas zero e tudo cairia numa página só. A troca é
        // síncrona (a montagem termina antes de qualquer repintura), sem piscar.
        document.body.classList.add('js-paginado');

        var alvo, limite;
        function novaPagina() {
            var pg = document.createElement('div'); pg.className = 'doc-page';
            var headH = 0, footH = 0;
            wrap.appendChild(pg);
            if (headHTML) {
                var h = document.createElement('div'); h.className = 'doc-page-head'; h.innerHTML = headHTML;
                pg.appendChild(h);
                // Mesma caixa do papel: altura fixa, conteúdo alinhado ao topo.
                headH = C.hhpx || (C.hh > 0 ? C.hh * MM : h.offsetHeight);
                h.style.height = headH + 'px';
            }
            if (footHTML) {
                var f = document.createElement('div'); f.className = 'doc-page-foot'; f.innerHTML = footHTML;
                pg.appendChild(f);
                footH = C.fhpx || (C.fh > 0 ? C.fh * MM : f.offsetHeight);
                f.style.height = footH + 'px';
            }
            var b = document.createElement('div'); b.className = 'doc-page-body doc-content';
            b.style.top = (C.mt * MM + (headHTML ? headH + C.gap * MM : 0)) + 'px';
            b.style.bottom = (C.mb * MM + (footHTML ? footH + C.gap * MM : 0)) + 'px';
            pg.appendChild(b);
            alvo = b; limite = b.clientHeight;
            return b;
        }
        function cabe() { return alvo.scrollHeight <= limite + 0.5; }
        function divisivel(el) {
            var t = el.tagName;
            if (t === 'TABLE') { return itensDe(el).length > 1; }          // linhas, não seções
            if (t === 'OL' || t === 'UL') { return el.children.length > 1; }
            if (t === 'PRE') { return (el.textContent || '').indexOf('\n') > 0; }
            if (t === 'DIV' || t === 'SECTION' || t === 'BLOCKQUOTE') { return el.children.length > 1; }
            return false;
        }
        function ehTitulo(el) { return el && /^H[1-4]$/.test(el.tagName); }
        // Clona o elemento SEM os filhos (a "casca" de uma lista/tabela).
        function casca(el) {
            var c = el.cloneNode(false);
            if (el.tagName === 'TABLE') {
                Array.prototype.forEach.call(el.children, function (ch) {
                    if (ch.tagName !== 'TBODY') { c.appendChild(ch.cloneNode(true)); }
                });
                c.appendChild(document.createElement('tbody'));
            }
            return c;
        }
        function destino(cont) { return cont.tagName === 'TABLE' ? cont.querySelector('tbody') : cont; }
        function itensDe(el) {
            if (el.tagName === 'TABLE') {
                var linhas = [];
                Array.prototype.forEach.call(el.children, function (sec) {
                    if (sec.tagName === 'TBODY') { Array.prototype.push.apply(linhas, sec.children); }
                });
                return linhas;
            }
            if (el.tagName === 'PRE') {
                // Um <pre> longo é dividido por linha (clones com parte do texto).
                return (el.textContent || '').split('\n').map(function (l) { var d = document.createElement('div'); d.textContent = l; return d; });
            }
            return Array.prototype.slice.call(el.children);
        }
        function nivelDe(li) { var m = /ql-indent-(\d)/.exec(li.className || ''); return m ? parseInt(m[1], 10) : 0; }
        // Lista/tabela que não cabe: distribui os itens/linhas pelas folhas,
        // repetindo a casca (e o thead) e continuando a numeração.
        function dividir(el) {
            var itens = itensDe(el), cont = casca(el), pre = el.tagName === 'PRE';
            var ordinais = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; // contadores por nível de recuo
            if (alvo.children.length > 1 && ehTitulo(alvo.lastElementChild)) {
                // não deixar o título órfão no pé: ele vai com a lista/tabela
                var t = alvo.removeChild(alvo.lastElementChild);
                alvo.appendChild(t);
                if (!cabe()) { alvo.removeChild(t); novaPagina(); alvo.appendChild(t); }
            }
            alvo.appendChild(cont);
            function continuar() {
                var c = casca(el), reset = [];
                for (var n = 0; n < 10; n++) { if (ordinais[n] > 0) { reset.push('list-' + n + ' ' + ordinais[n]); } }
                if (reset.length) { c.style.counterReset = reset.join(' '); }
                return c;
            }
            for (var j = 0; j < itens.length; j++) {
                var it = pre ? itens[j] : itens[j].cloneNode(true);
                if (pre) { destino(cont).appendChild(document.createTextNode((j ? '\n' : '') + it.textContent)); }
                else { destino(cont).appendChild(it); }
                if (!cabe() && (destino(cont).childNodes.length > 1 || alvo.children.length > 1)) {
                    destino(cont).removeChild(destino(cont).lastChild);
                    if (!destino(cont).childNodes.length) { alvo.removeChild(cont); }
                    novaPagina();
                    cont = continuar();
                    alvo.appendChild(cont);
                    if (pre) { destino(cont).appendChild(document.createTextNode(it.textContent)); }
                    else { destino(cont).appendChild(it); }
                }
                if (!pre && it.getAttribute && it.getAttribute('data-list') === 'ordered') {
                    var nv = nivelDe(it);
                    ordinais[nv]++;
                    for (var k = nv + 1; k < 10; k++) { ordinais[k] = 0; }
                }
            }
        }

        novaPagina();
        for (var i = 0; i < blocks.length; i++) {
            var clone = blocks[i].cloneNode(true);
            alvo.appendChild(clone);
            if (cabe()) { continue; }
            if (divisivel(blocks[i])) {
                alvo.removeChild(clone);
                dividir(blocks[i]);
                continue;
            }
            if (alvo.children.length === 1) {
                // Um único bloco indivisível maior que a página fica sozinho e
                // transborda (imagens já são limitadas à altura útil).
                continue;
            }
            alvo.removeChild(clone);
            // Título órfão: o papel (break-after: avoid) leva o título junto do
            // bloco seguinte; aqui também.
            var orfao = (alvo.children.length > 1 && ehTitulo(alvo.lastElementChild)) ? alvo.removeChild(alvo.lastElementChild) : null;
            novaPagina();
            if (orfao) { alvo.appendChild(orfao); }
            alvo.appendChild(clone);
        }
    }
})();
`;

function objetoC(g: GeometriaPapel): string {
  return (
    C_ABRE +
    `        w: ${g.w}, h: ${g.h}, mt: ${g.mt}, mb: ${g.mb}, gap: ${RESPIRO},\n` +
    `        hh: ${g.hh}, fh: ${g.fh}, rh: ${g.rh}, rf: ${g.rf},\n` +
    C_FECHA
  );
}

/** O script da página (DocLayout.php:526-764), com a geometria deste documento. */
export function scriptDoPapel(g: GeometriaPapel): string {
  return INICIO + objetoC(g) + MM + CARREGAR + PROMOVER + PAGINAR;
}

/**
 * Só o passo "promover" do script (R65), para o PDF: lá o JavaScript da
 * página fica desligado e este mesmo código roda como código do servidor
 * (page.evaluate). Mesmo texto da função do papel.
 */
export function scriptPromover(g: GeometriaPapel): string {
  return `(function () {\n${objetoC(g)}${MM}${PROMOVER}    promover();\n})();\n`;
}

/** Tira '<' de um valor que entra cru num <style> (D4). */
function semMenorQue(v: string): string {
  return v.replace(/</g, '');
}

export interface PapelRenderizado {
  html: string;
  geometria: GeometriaPapel;
}

export function renderizarPapel(o: OpcoesPapel, amb: AmbientePapel): string {
  return montarPapel(o, amb).html;
}

/**
 * As variáveis do layout num trecho já sanitizado. Quando alguma delas está
 * dentro de uma tag (num valor de atributo), o resultado passa de novo pela
 * lista de atributos: o valor substituído (o título, o nome do autor) não
 * pode virar um href "javascript:" nem um style fora da regra (seg-06,
 * divergência D24). Variável no texto, o caso comum, sai como sempre. A
 * refiltragem analisa a parte inteira a cada papel: o custo entra na medida
 * (medidaDoPapel) e a API recusa acima de REFILTRAGEM_MAX (§21.6, item 2).
 */
function comVariaveis(html: string, layout: LayoutDocumento, meta: MetaPapel, amb: AmbientePapel): string {
  const s = substituirVariaveis(html, layout, meta, amb);
  return s !== html && variavelDentroDeTag(html) ? (amb.refiltrar ?? refiltrarAtributos)(s) : s;
}

/**
 * Cabeçalho, rodapé ou modelo de capa do layout, sanitizado: D5, as partes
 * HTML do layout passam pelo sanitizador também na saída — a não ser que
 * quem chama já as tenha sanitizado (o cache da API, item 26: um cabeçalho
 * com 15 MB de imagem embutida custava ~0,5 s de laço de eventos a cada papel).
 */
export function parteDoLayout(l: LayoutDocumento, campo: CampoHtmlDoLayout): string {
  return l.partesSanitizadas ? l.partesSanitizadas[campo] : sanitizarHtml(l[campo] ?? '');
}

/** O que a capa precisa do layout de capa para o CSS (as partes já com as variáveis). */
interface CapaDoPapel {
  cabecalho: string;
  rodape: string;
  mt: number;
  mr: number;
  mb: number;
  ml: number;
  hh: number;
  fh: number;
}

/**
 * A conta do corpoCabe (faixasNaCelula) para a capa: as margens e o
 * cabeçalho/rodapé fixos do layout de capa na folha da capa (a altura da
 * página do documento). Com menos de 40 mm para o conteúdo, ele ficaria com
 * altura 0 entre o cabeçalho e o rodapé (o título da capa sumia e o rodapé
 * passava da margem inferior): nesse layout degenerado a capa fica como
 * antes da correção do R68, e o cadastro avisa (D26). Mesma conta do
 * DocLayout.php ($capaCabe).
 */
function capaCabe(c: CapaDoPapel, h: number): boolean {
  const topo = c.mt + (c.hh > 0 && c.cabecalho !== '' ? c.hh + RESPIRO : 0);
  const base = c.mb + (c.fh > 0 && c.rodape !== '' ? c.fh + RESPIRO : 0);
  return h - topo - base - 2 >= CORPO_MINIMO_MM;
}

/**
 * A capa (R68): dentro das margens do layout de capa, o cabeçalho no alto, o
 * rodapé no pé e o conteúdo ENTRE os dois, com o mesmo respiro das folhas do
 * corpo (a conta do .doc-space-top: margem + cabeçalho + respiro). Cabeçalho
 * e rodapé com altura no layout ocupam essa altura, como os fixos do corpo;
 * sem altura, a do próprio conteúdo. Antes, cabeçalho e conteúdo começavam os
 * dois na margem superior (o título da capa ficava embaixo do cabeçalho) — o
 * que volta só no layout degenerado (capaCabe). Mesmo texto do DocLayout.php.
 */
function cssDaCapa(c: CapaDoPapel, h: number): string {
  if (!capaCabe(c, h))
    return (
      String.raw`    /* Capa de layout degenerado: as margens, o cabeçalho e o rodapé fixos
       ocupam a folha e sobram menos de 40 mm para o conteúdo (a conta das
       folhas do corpo). Entre os dois, o conteúdo ficaria com altura 0 e o
       título da capa sumiria; fica como antes da correção do R68 — o
       conteúdo de margem a margem, por baixo do cabeçalho e do rodapé. */
` +
      `    .cover-header { position: absolute; top: ${c.mt}mm; left: ${c.ml}mm; right: ${c.mr}mm; }\n` +
      `    .cover-footer { position: absolute; bottom: ${c.mb}mm; left: ${c.ml}mm; right: ${c.mr}mm; }\n` +
      `    .cover-content { position: absolute; top: ${c.mt}mm; bottom: ${c.mb}mm; left: ${c.ml}mm; right: ${c.mr}mm; overflow: hidden; }\n`
    );
  const altura = (mm: number) => (mm > 0 ? ` height: ${mm}mm; overflow: hidden;` : '');
  return (
    String.raw`    /* Capa: dentro das margens do layout de capa, o cabeçalho no alto, o
       rodapé no pé e o conteúdo ENTRE os dois, com o respiro das folhas do
       corpo — margem + cabeçalho + respiro até o conteúdo, e conteúdo +
       respiro + rodapé + margem até o pé. Cabeçalho/rodapé com altura no
       layout ocupam essa altura (como os fixos do corpo); sem altura, a do
       próprio conteúdo. Antes o conteúdo começava na margem superior, embaixo
       do cabeçalho, e terminava na inferior, embaixo do rodapé (R68). */
` +
    `    .sheet-cover { display: flex; flex-direction: column; padding: ${c.mt}mm ${c.mr}mm ${c.mb}mm ${c.ml}mm; }\n` +
    `    .cover-header { flex: none; margin-bottom: ${RESPIRO}mm;${altura(c.hh)} }\n` +
    `    .cover-footer { flex: none; margin-top: ${RESPIRO}mm;${altura(c.fh)} }\n` +
    `    .cover-content { flex: 1 1 auto; min-height: 0; overflow: hidden; }\n`
  );
}

/**
 * Na impressão, a faixa acima de ¼ da página sai do espaçador (que o
 * Chromium não repetiria: da 2ª folha em diante o texto subia por cima do
 * cabeçalho ou descia sob o rodapé, achado pdf-05) e vai para o padding da
 * célula do corpo, que se repete em cada folha (box-decoration-break:
 * clone). Até ¼, nada muda. Mesmo texto do DocLayout.php.
 */
function cssDaFaixaNaImpressao(topo: number, base: number, h: number): string {
  const { topo: altoTopo, base: altoBase } = faixasNaCelula(topo, base, h);
  if (!altoTopo && !altoBase) return '';
  return (
    String.raw`        /* Faixa (margem + cabeçalho fixo + respiro, ou o mesmo no pé) acima de
           1/4 da página: o Chromium não repete o espaçador e, da 2ª folha em
           diante, o texto subia por cima do cabeçalho ou descia sob o rodapé
           (pdf-05). A faixa sai do espaçador e vai para o padding da célula do
           corpo, que se repete em cada folha (box-decoration-break: clone). */
` +
    `        .doc-space-top { height: ${altoTopo ? 0 : topo}mm; }\n` +
    `        .doc-space-bottom { height: ${altoBase ? 0 : base}mm; }\n` +
    `        .doc-table > tbody > tr > td.doc-cell { padding-top: ${altoTopo ? topo : 0}mm; padding-bottom: ${altoBase ? base : 0}mm; -webkit-box-decoration-break: clone; box-decoration-break: clone; }\n`
  );
}

/**
 * A capa que o papel desenha: o HTML da capa (ou o modelo do layout de capa,
 * quando ele está vazio) e o layout dela — null sem capa. A mesma escolha em
 * montarPapel e em medirPapel.
 */
function capaEscolhida(o: OpcoesPapel): { lc: LayoutDocumento; modelo: string } | null {
  if (!o.capa) return null;
  const htmlCapa = trimPhp(o.capa.html ?? '');
  const layoutPedido = o.capa.layout ?? null;
  const modeloVazio = layoutPedido?.modeloDeCapaVazio ?? vazioPhp(layoutPedido?.coverHtml);
  if (htmlCapa === '' && modeloVazio) return null;
  const lc = layoutPedido ?? o.layout;
  return { lc, modelo: htmlCapa === '' ? parteDoLayout(lc, 'coverHtml') : htmlCapa };
}

/** O caminho gravado do fundo da capa: o fundo próprio da capa, senão o das páginas; null sem fundo. */
function fundoDaCapa(lc: LayoutDocumento): string | null {
  if (!vazioPhp(lc.coverBackgroundPath)) return lc.coverBackgroundPath!;
  if (!vazioPhp(lc.backgroundPath)) return lc.backgroundPath!;
  return null;
}

/**
 * Quantas vezes o papel escreve a URL do fundo das páginas: no CSS da folha
 * da tela (.sheet-body), no CSS das folhas paginadas (.doc-page) e no <img>
 * fixo da impressão (.doc-bg-fixed). A do fundo da capa sai uma vez.
 */
export const VEZES_DO_FUNDO_NO_PAPEL = 3;

/** O texto fixo do papel (CSS, script, moldura), com folga: o que medirPapel soma ao que varia. */
const TEXTO_FIXO_DO_PAPEL = 96 * 1024;

/**
 * §21.6, item 2: o teto do trabalho da refiltragem (D24) num papel. Uma parte
 * com variável dentro de tag (cabeçalho, rodapé, modelo de capa, a capa do
 * documento) passa INTEIRA, já com as variáveis trocadas, de novo pelo parse5
 * (refiltrarAtributos: uma análise e duas serializações), a cada papel, sem
 * cache. O custo (medidaDoPapel(...).refiltragem) é a soma, nessas partes,
 * dos bytes depois da troca mais PESO_DO_NO_NA_REFILTRAGEM por abertura de
 * tag ou atributo (estimarNos). Medido nesta máquina (Node 22): ~216 ms/MB de texto
 * corrido, ~60 ms/MB de valores de atributo, ~1,5 µs por nó (≈ 7 bytes de
 * texto); com 4 MB de custo, a pior forma (texto corrido) para o laço ~0,9 s.
 * Uma capa de 540 KB com 20 000 <b title="{{titulo}}"> e um título de 240
 * aspas media ~29 MB (abaixo dos 32 MB de PAPEL_MAX_MB) e parava o laço
 * ~1,5–2 s a cada abertura. Acima do teto, a API recusa como papel grande.
 */
export const REFILTRAGEM_MAX = 4 * 1024 * 1024;
export const PESO_DO_NO_NA_REFILTRAGEM = 8;

/** O papel medido antes de montar: os bytes UTF-8 e o custo da refiltragem (D24). */
export interface MedidaDoPapel {
  bytes: number;
  refiltragem: number;
  /**
   * O texto do papel FORA dos corpos das imagens data:, em bytes UTF-8, sem o
   * texto fixo (CSS, script, moldura) nem o CSS do layout — a medida do
   * quanto o Chromium vai paginar (PDF_HTML_MAX_MB, pdf-01), por baixo do que
   * o papel montado terá, para recusar ANTES de montar. Só é contado quando
   * quem mede diz onde estão as imagens (`corposDeImagem`); sem isso, igual a
   * `bytes`.
   */
  foraDasImagens: number;
}

/**
 * Os bytes de um valor de variável depois que refiltrarAtributos
 * re-serializa a parte (escaparTexto/escaparAtributo do sanitizador): o valor
 * entra já escapado (core_e), e só dois caracteres crescem na volta — o
 * U+00A0, que sai como "&nbsp;" (2 bytes viram 6), e o U+0000, que no valor de
 * atributo vira U+FFFD (1 byte vira 3; no texto, some). §21.6, sondas ao vivo:
 * um título "javascript:" + 238 U+00A0 numa capa com <a href="{{titulo}}"> e
 * 8 500 {{titulo}} no texto media 4,2 MB para um papel de 12,3 MB.
 */
export function bytesReserializados(valor: string): number {
  let b = bytesUtf8(valor);
  for (let i = valor.indexOf('\u00A0'); i >= 0; i = valor.indexOf('\u00A0', i + 1)) b += 4;
  for (let i = valor.indexOf('\u0000'); i >= 0; i = valor.indexOf('\u0000', i + 1)) b += 2;
  return b;
}

/**
 * v3-carga_pdf-01/02/03: o tamanho em BYTES UTF-8 do papel que montarPapel
 * vai produzir, medido ANTES de montar e sem montar nada: o conteúdo e a capa
 * já sanitizados, o cabeçalho, o rodapé e o modelo de capa com as variáveis
 * trocadas ({{titulo}} escapado, {{logo}} com a URL inteira — no PDF, o data:
 * da imagem), as URLs dos fundos quantas vezes o papel as escreve, o CSS do
 * layout e o texto fixo. Antes os tetos olhavam só o texto gravado (conteúdo
 * + capa): uma capa de 1 MB de "{{titulo}}" com um título de aspas dava um
 * papel de 156 MB, e um fundo de 5 MB embutido três vezes no PDF passava sem
 * conta — os dois esgotavam o heap antes da recusa.
 *
 * §21.6: a unidade é a dos tetos e das reservas (bytes), contada por
 * varredura (bytesUtf8), sem montar nem copiar; antes somava String.length, e
 * um título de 250 '€' numa capa de 104 000 "{{titulo}}" media ~26 M (abaixo
 * dos 32 MB) para um papel de ~78 MB. Também entra o CSS das fontes e dos
 * tamanhos do layout (cssDeFontes, de intra_layouts.fonts/font_sizes): até
 * ~1 MB cada a partir de uma coluna TEXT de 64 KB, mais que a folga do texto
 * fixo.
 *
 * `tamanhoDaUrl` diz os bytes da URL de um caminho gravado sem precisar
 * dela (o PDF mede pelo tamanho do arquivo, antes de lê-lo); sem ele, a URL
 * de amb.urlDe. A conta é uma estimativa por cima do que varia: o D24
 * (variável dentro de atributo, refiltrada) só tira atributos.
 */
export function medirPapel(
  o: OpcoesPapel,
  amb: AmbientePapel,
  tamanhoDaUrl?: (caminho: string) => number,
): number {
  return medidaDoPapel(o, amb, tamanhoDaUrl).bytes;
}

/**
 * medirPapel e, junto, o custo da refiltragem (REFILTRAGEM_MAX), na mesma
 * passada. Com `corposDeImagem` (os bytes dos corpos das imagens data: de um
 * trecho), também o texto fora das imagens (MedidaDoPapel.foraDasImagens).
 *
 * §21.6, sondas ao vivo: na parte que comVariaveis pode refiltrar (variável
 * dentro de tag), cada valor conta como sai da re-serialização
 * (bytesReserializados) — a refiltragem devolve a parte inteira
 * re-serializada sempre que tira um atributo, e o U+00A0 do título vira
 * "&nbsp;". Antes a medida ficava até ~8 MiB abaixo do papel montado nesse
 * caso, e a recusa só vinha depois de montar ~36 MB.
 */
export function medidaDoPapel(
  o: OpcoesPapel,
  amb: AmbientePapel,
  tamanhoDaUrl?: (caminho: string) => number,
  corposDeImagem?: (html: string) => number,
): MedidaDoPapel {
  const url = tamanhoDaUrl ?? ((c: string) => bytesUtf8(escaparHtml(amb.urlDe(c))));
  const meta = o.meta ?? {};
  const tamanhosDasVariaveis: Record<string, number> = {};
  const reserializados: Record<string, number> = {};
  for (const [k, v] of Object.entries(mapaDeVariaveis({ logoPath: null }, meta, amb))) {
    tamanhosDasVariaveis[k] = bytesUtf8(v);
    reserializados[k] = bytesReserializados(v);
  }
  const logoSemUrl = bytesUtf8(htmlDoLogo(''));
  let refiltragem = 0;
  let fora = 0;
  // Os bytes da parte com as variáveis trocadas; a parte que comVariaveis
  // refiltra (troca alguma variável e tem variável dentro de tag) soma o custo.
  const comVariaveisMedidas = (html: string, l: LayoutDocumento): number => {
    if (html === '') return 0;
    const temLogo = !vazioPhp(l.logoPath);
    const refiltravel = variavelDentroDeTag(html);
    const tamanhos = { ...(refiltravel ? reserializados : tamanhosDasVariaveis) };
    tamanhos['{{logo}}'] = temLogo ? logoSemUrl + url(l.logoPath!) : 0;
    const { bytes, trocas } = medirStrtrPhp(html, tamanhos);
    if (trocas > 0 && refiltravel) refiltragem += bytes + PESO_DO_NO_NA_REFILTRAGEM * estimarNos(html);
    if (corposDeImagem) {
      // o texto: os valores como entram (a re-serialização só cresce), o
      // {{logo}} sem a URL (é imagem) e sem os corpos das imagens da parte
      const texto =
        trocas === 0
          ? bytes
          : medirStrtrPhp(html, { ...tamanhosDasVariaveis, '{{logo}}': temLogo ? logoSemUrl : 0 }).bytes;
      fora += texto - corposDeImagem(html);
    }
    return bytes;
  };
  const layout = o.layout;
  let total = TEXTO_FIXO_DO_PAPEL + bytesUtf8(o.conteudoHtml) + bytesUtf8(escaparHtml(o.titulo));
  total += bytesUtf8(layout.customCss ?? '') + bytesUtf8(o.cssExtra ?? '') + bytesUtf8(o.barra ?? '');
  const cssDasFontes = bytesDeCssDeFontes(fontesDo(layout), tamanhosDo(layout));
  total += cssDasFontes;
  if (corposDeImagem) {
    fora += bytesUtf8(o.conteudoHtml) - corposDeImagem(o.conteudoHtml);
    fora += bytesUtf8(escaparHtml(o.titulo)) + cssDasFontes;
  }
  total += comVariaveisMedidas(parteDoLayout(layout, 'headerHtml'), layout);
  total += comVariaveisMedidas(parteDoLayout(layout, 'footerHtml'), layout);
  if (!vazioPhp(layout.backgroundPath)) total += VEZES_DO_FUNDO_NO_PAPEL * url(layout.backgroundPath!);
  const escolhida = capaEscolhida(o);
  if (escolhida) {
    const { lc, modelo } = escolhida;
    total += comVariaveisMedidas(modelo, lc);
    total += comVariaveisMedidas(parteDoLayout(lc, 'headerHtml'), lc);
    total += comVariaveisMedidas(parteDoLayout(lc, 'footerHtml'), lc);
    const fundo = fundoDaCapa(lc);
    if (fundo !== null) total += url(fundo);
  }
  return { bytes: total, refiltragem, foraDasImagens: corposDeImagem ? fora : total };
}

export function montarPapel(o: OpcoesPapel, amb: AmbientePapel): PapelRenderizado {
  const layout = o.layout;
  const [w, h] = dimensoes(layout.pageSize, layout.orientation);
  const mt = layout.marginTop;
  const mr = layout.marginRight;
  const mb = layout.marginBottom;
  const ml = layout.marginLeft;
  const hh = layout.headerHeight ?? 0;
  const fh = layout.footerHeight ?? 0;

  const meta = o.meta ?? {};
  const cabecalho = comVariaveis(parteDoLayout(layout, 'headerHtml'), layout, meta, amb);
  const rodape = comVariaveis(parteDoLayout(layout, 'footerHtml'), layout, meta, amb);
  const repeteCabecalho = hh > 0 && cabecalho !== '';
  const repeteRodape = fh > 0 && rodape !== '';
  const fundo = vazioPhp(layout.backgroundPath) ? '' : amb.urlDe(layout.backgroundPath!);

  // Capa (opcional): layout próprio (ou o mesmo) + conteúdo.
  let capa: {
    html: string;
    fundo: string;
    cabecalho: string;
    rodape: string;
    mt: number;
    mr: number;
    mb: number;
    ml: number;
    hh: number;
    fh: number;
  } | null = null;
  const escolhida = capaEscolhida(o);
  if (escolhida) {
    const { lc, modelo } = escolhida;
    const caminhoDoFundo = fundoDaCapa(lc);
    capa = {
      html: comVariaveis(modelo, lc, meta, amb),
      fundo: caminhoDoFundo === null ? '' : amb.urlDe(caminhoDoFundo),
      cabecalho: comVariaveis(parteDoLayout(lc, 'headerHtml'), lc, meta, amb),
      rodape: comVariaveis(parteDoLayout(lc, 'footerHtml'), lc, meta, amb),
      mt: lc.marginTop,
      mr: lc.marginRight,
      mb: lc.marginBottom,
      ml: lc.marginLeft,
      hh: lc.headerHeight ?? 0,
      fh: lc.footerHeight ?? 0,
    };
  }

  // O "?:" do PHP: "0" também cai no padrão do layout.
  const fonteDoc = trimPhp(o.fonte ?? '');
  const tamanhoDoc = trimPhp(o.tamanho ?? '');
  const fonte = fonteDoc !== '' && fonteDoc !== '0' ? fonteDoc : (layout.defaultFont ?? '');
  const tamanho = tamanhoDoc !== '' && tamanhoDoc !== '0' ? tamanhoDoc : (layout.defaultFontSize ?? '');
  const fontFamily =
    fonte !== '' ? `'${stringCss(fonte)}', Arial, Helvetica, sans-serif` : 'Arial, Helvetica, sans-serif';
  // Sem tamanho no documento nem no layout, o editor mostra 12pt — o papel
  // usa o MESMO valor, senão o texto reflui.
  const fontSize = tamanho !== '' ? tamanhoCss(tamanho) : '12pt';
  const fontCss = cssDeFontes(fontesDo(layout), tamanhosDo(layout));

  const espacoTopo = mt + (repeteCabecalho ? hh + RESPIRO : 0);
  const espacoBase = mb + (repeteRodape ? fh + RESPIRO : 0);

  const pal = {
    font: semMenorQue(amb.paleta.font),
    text: semMenorQue(amb.paleta.text),
    primary: semMenorQue(amb.paleta.primary),
    on_primary: semMenorQue(amb.paleta.on_primary),
  };
  const cssLayout = sanitizarCssDoLayout(layout.customCss ?? '');
  const cssExtra = sanitizarCssDoLayout(o.cssExtra ?? '');
  const atrNonce = amb.nonce ? ` nonce="${escaparHtml(amb.nonce)}"` : '';
  const cspMeta = amb.cspMeta
    ? `<meta http-equiv="Content-Security-Policy" content="${escaparHtml(amb.cspMeta)}">\n`
    : '';
  const geo: GeometriaPapel = {
    w,
    h,
    mt,
    mb,
    hh,
    fh,
    rh: repeteCabecalho ? 1 : 0,
    rf: repeteRodape ? 1 : 0,
  };

  const partes = [
    String.raw`<!DOCTYPE html>
<html lang="pt-BR">
<head>
`,
    '<meta charset="UTF-8">\n' + cspMeta,
    String.raw`<meta name="viewport" content="width=device-width, initial-scale=1.0">
`,
    `<title>${escaparHtml(o.titulo)}</title>\n`,
    `<style${atrNonce}>\n`,
    `    @page { size: ${w}mm ${h}mm; margin: 0; }\n`,
    String.raw`    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { margin: 0; padding: 0; }
`,
    `    body { font-family: ${pal.font}; font-size: 11pt; color: ${pal.text}; background: #e9edf1; }\n`,
    `    ${fontCss}`,
    `    .doc-content { font-family: ${fontFamily}; font-size: ${fontSize}; line-height: 1.5; }\n`,
    cssDoConteudo(),
    String.raw`    .doc-table { width: 100%; border-collapse: collapse; }
    /* Só as células da MOLDURA (filhas diretas da .doc-table): uma regra
       ${'`'}.doc-table td${'`'} genérica vazava para as tabelas escritas no documento
       e zerava o padding delas. */
    .doc-table > thead > tr > td, .doc-table > tbody > tr > td, .doc-table > tfoot > tr > td { padding: 0; vertical-align: top; }
`,
    `    .doc-table > tbody > tr > td.doc-cell { padding: 0 ${mr}mm 0 ${ml}mm; }\n`,
    `    :root { --doc-body-h: ${Math.max(40, h - espacoTopo - espacoBase - 2)}mm; }\n`,
    `    .doc-space-top { height: ${espacoTopo}mm; }\n`,
    `    .doc-space-bottom { height: ${espacoBase}mm; }\n`,
    `    .doc-hf { padding: 0 ${mr}mm 0 ${ml}mm; }\n`,
    String.raw`    /* Em fluxo (header_height/footer_height = 0): o espaçador .doc-space-top
       JÁ reserva a margem superior; dar padding-top: margem aqui também
       aplicava a margem DUAS vezes em toda página (medido: +25 mm no topo e
       +20 mm no pé). Fica só o respiro até o corpo. */
`,
    `    .doc-header-flow { margin-bottom: ${RESPIRO}mm; }\n`,
    `    .doc-footer-flow { margin-top: ${RESPIRO}mm; }\n`,
    String.raw`    /* flow-root: a medição (offsetHeight) e o clone fixo (overflow hidden)
       passam a incluir as margens de <p>/<h1> do timbrado do mesmo jeito —
       sem isto a 2ª linha de um cabeçalho em parágrafos era cortada. */
    .doc-header-flow, .doc-footer-flow, .doc-hf { display: flow-root; }
    .doc-hf > :first-child { margin-top: 0; } .doc-hf > :last-child { margin-bottom: 0; }
    .doc-screen-pages .doc-page-head > :first-child, .doc-screen-pages .doc-page-foot > :first-child { margin-top: 0; }
    /* Token longo no cabeçalho/rodapé (um título sem espaço em {{titulo}}):
       quebra como no conteúdo — no thead/tfoot em fluxo ele também alargava
       a moldura (pdf-04). */
    .doc-hf, .doc-screen-pages .doc-page-head, .doc-screen-pages .doc-page-foot, .cover-header, .cover-footer { overflow-wrap: anywhere; }

    /* --------- folhas na tela (emulam o papel) --------- */
    .sheet {
`,
    `        width: ${w}mm; min-height: ${h}mm; margin: 16px auto; position: relative;\n`,
    String.raw`        background: #fff; box-shadow: 0 2px 14px rgba(0,0,0,.18); overflow: hidden;
    }
`,
    `    .sheet-body { ${fundo !== '' ? `background: #fff url(${escaparHtml(fundo)}) top left / ${w}mm ${h}mm repeat-y;` : ''} }\n`,
    `    .doc-header-fixed { position: absolute; top: ${mt}mm; left: 0; right: 0; height: ${hh}mm; overflow: hidden; z-index: 2; }\n`,
    `    .doc-footer-fixed { position: absolute; bottom: ${mb}mm; left: 0; right: 0; height: ${fh}mm; overflow: hidden; z-index: 2; }\n`,
    String.raw`    .doc-bg-fixed { display: none; }
    .sheet-cover {
`,
    `        height: ${h}mm; z-index: 10;\n`,
    `        ${capa && capa.fundo !== '' ? `background: #fff url(${escaparHtml(capa.fundo)}) center / 100% 100% no-repeat;` : 'background: #fff;'}`,
    String.raw`    }
`,
    '    ' +
      (capa
        ? cssDaCapa(capa, h) +
          // o recuo da linha do endif só sai quando o bloco do if sai
          '    '
        : ''),
    String.raw`
    /* --------- pré-visualização PAGINADA na tela ---------
       A impressão usa a paginação nativa (thead/tfoot repetem por página).
       Na tela, sem paginação, um documento de várias páginas virava UMA folha
       contínua: o cabeçalho/rodapé apareciam uma vez só e o texto corria pelas
       fronteiras de página, ignorando as margens de topo/rodapé "após a
       primeira página". O JS abaixo monta folhas A4 separadas (repetindo
       cabeçalho, rodapé, fundo e margens). É só para a TELA. */
    .doc-screen-pages { display: none; }
    body.js-paginado .sheet-body { display: none; }
    body.js-paginado .doc-screen-pages { display: block; }
    .doc-screen-pages .doc-page {
`,
    `        width: ${w}mm; height: ${h}mm; position: relative; margin: 16px auto;\n`,
    String.raw`        background: #fff; box-shadow: 0 2px 14px rgba(0,0,0,.18); overflow: hidden;
`,
    `        ${fundo !== '' ? `background-image: url(${escaparHtml(fundo)}); background-size: ${w}mm ${h}mm; background-repeat: no-repeat;` : ''}`,
    String.raw`    }
`,
    `    .doc-screen-pages .doc-page-head { position: absolute; top: ${mt}mm; left: 0; right: 0; padding: 0 ${mr}mm 0 ${ml}mm; overflow: hidden; }\n`,
    `    .doc-screen-pages .doc-page-foot { position: absolute; bottom: ${mb}mm; left: 0; right: 0; padding: 0 ${mr}mm 0 ${ml}mm; overflow: hidden; }\n`,
    `    .doc-screen-pages .doc-page-body { position: absolute; left: 0; right: 0; padding: 0 ${mr}mm 0 ${ml}mm; overflow: hidden; }\n`,
    String.raw`
    /* --------- barra de ações (some na impressão) --------- */
    .intra-toolbar {
`,
    `        position: sticky; top: 0; z-index: 100; background: ${pal.primary}; color: ${pal.on_primary};\n`,
    String.raw`        padding: 8px 14px; display: flex; gap: 8px; align-items: center; font-size: 14px; flex-wrap: wrap;
    }
    .intra-toolbar a, .intra-toolbar button {
        color: #fff; background: rgba(255,255,255,.15); border: 0; padding: 5px 12px; border-radius: 6px;
        text-decoration: none; font-size: 13px; cursor: pointer; font-family: inherit;
    }
    .intra-toolbar a:hover, .intra-toolbar button:hover { background: rgba(255,255,255,.28); }
    .intra-toolbar .spacer { flex: 1; }

    @media print {
        body { background: #fff; }
        .intra-toolbar { display: none !important; }
        /* A impressão SEMPRE usa a folha nativa (paginação por thead/tfoot);
           a versão paginada por JS, que é só da tela, nunca vai para o papel. */
        .doc-screen-pages { display: none !important; }
        body.js-paginado .sheet-body { display: block !important; }
`,
    `        .sheet { width: ${w}mm; min-height: 0; margin: 0; box-shadow: none; overflow: visible; }\n`,
    String.raw`        .sheet-body { background: transparent; }
`,
    `        .sheet-cover { height: ${h}mm; break-after: page; page-break-after: always; position: relative; }\n`,
    '        ' +
      (fundo !== ''
        ? `        .doc-bg-fixed { display: block; position: fixed; top: 0; left: 0; width: ${w}mm; height: ${h}mm; z-index: -1; }\n        .doc-bg-fixed img { width: 100%; height: 100%; }\n` +
          '        '
        : ''),
    String.raw`        /* Sem condição: só existe no DOM quando há cabeçalho/rodapé fixo —
           inclusive o "em fluxo" que o JS promove a fixo depois de medir. */
`,
    `        .doc-header-fixed { position: fixed; top: ${mt}mm; left: 0; right: 0; width: ${w}mm; }\n`,
    `        .doc-footer-fixed { position: fixed; bottom: ${mb}mm; left: 0; right: 0; width: ${w}mm; }\n`,
    cssDaFaixaNaImpressao(espacoTopo, espacoBase, h),
    String.raw`        /* PARIDADE DE PAGINAÇÃO com a tela: o paginador JS move blocos
           inteiros e, em listas/tabelas, itens/linhas inteiros. Sem isto o
           Chromium partia parágrafos entre páginas e o papel ficava com
           outra contagem de páginas e outro conteúdo por folha a partir da
           2ª. Um bloco maior que a página continua sendo partido. */
        .doc-content p, .doc-content h1, .doc-content h2, .doc-content h3, .doc-content h4, .doc-content h5, .doc-content h6,
        .doc-content li, .doc-content tr, .doc-content img { break-inside: avoid; page-break-inside: avoid; }
        .doc-content h1, .doc-content h2, .doc-content h3, .doc-content h4 { break-after: avoid; page-break-after: avoid; }
    }
`,
    `    ${cssLayout}`,
    `    ${cssExtra}`,
    String.raw`</style>
</head>
<body>
`,
    o.barra ? `    <div class="intra-toolbar">${o.barra}</div>\n` : '',
    capa
      ? `<div class="sheet sheet-cover">\n    ${capa.cabecalho !== '' ? `<div class="cover-header">${capa.cabecalho}</div>` : ''}    <div class="cover-content doc-content">${capa.html}</div>\n    ${capa.rodape !== '' ? `<div class="cover-footer">${capa.rodape}</div>` : ''}</div>\n`
      : '',
    String.raw`<div class="sheet sheet-body">
`,
    `    ${fundo !== '' ? `<div class="doc-bg-fixed"><img src="${escaparHtml(fundo)}" alt=""></div>` : ''}`,
    `    ${repeteCabecalho ? `<div class="doc-header-fixed doc-hf">${cabecalho}</div>` : ''}`,
    `    ${repeteRodape ? `<div class="doc-footer-fixed doc-hf">${rodape}</div>` : ''}`,
    String.raw`    <table class="doc-table">
        <thead><tr><td><div class="doc-space-top"></div>
`,
    `            ${!repeteCabecalho && cabecalho !== '' ? `<div class="doc-header-flow doc-hf">${cabecalho}</div>` : ''}`,
    String.raw`        </td></tr></thead>
        <tfoot><tr><td>
`,
    `            ${!repeteRodape && rodape !== '' ? `<div class="doc-footer-flow doc-hf">${rodape}</div>` : ''}`,
    String.raw`            <div class="doc-space-bottom"></div></td></tr></tfoot>
`,
    `        <tbody><tr><td class="doc-cell"><div class="doc-content">${o.conteudoHtml}</div></td></tr></tbody>\n`,
    String.raw`    </table>
</div>
<div class="doc-screen-pages" aria-hidden="true"></div>
`,
    `<script${atrNonce}>\n`,
    scriptDoPapel(geo),
    '</script>\n',
    o.autoimpressao
      ? `<script${atrNonce}>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 400); });</script>\n`
      : '',
    String.raw`</body>
</html>
`,
  ];
  return { html: partes.join(''), geometria: geo };
}
