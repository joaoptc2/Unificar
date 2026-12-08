/**
 * Porte de Core\CssSanitizer (core/src/CssSanitizer.php) e a variante usada
 * no papel timbrado (divergência D3 da especificação).
 *
 * sanitizarCss é o porte fiel — inclusive de um efeito do PHP descoberto no
 * diferencial: o escape final de '<' e '>' acontece ANTES da conferência de
 * estabilidade, então qualquer CSS com '<' ou '>' (um seletor de filhos
 * ".a > p", por exemplo) volta vazio. Na Aparência isso apaga o CSS inteiro;
 * o porte reproduz porque é o comportamento da tela que ainda está no PHP.
 *
 * sanitizarCssDoLayout é o filtro aplicado ao custom_css dos layouts, na
 * gravação e na renderização: as mesmas voltas, com '<' escapado e '>'
 * mantido — o combinador de filhos é CSS legítimo e, sem '<', não fecha o
 * <style>. O PHP passou a fazer o mesmo (CssSanitizer::cleanLayout; antes o
 * custom_css entrava cru no <style>, divergência D3) e os dois são
 * comparados caso a caso no diferencial.
 *
 * As voltas (as duas funções, como no PHP desde 08/12/2026): todos os
 * escapes decodificados, image-set()/-webkit-image-set() (e src()/image())
 * trocados por "none", porque aceitam o endereço em string, sem url(), e
 * url(...) lido também como o navegador lê. Antes o clean da Aparência só
 * decodificava escapes hexadecimais e só trocava o url(...) da regex:
 * "@\import", "u\rl(https://…)" e image-set("https://…") passavam.
 *
 * A troca de url(...) é percorrida à mão: a regex do PHP
 *   /url\(\s*(['"]?)([^'")]*)\1\s*\)/i
 * custa tempo quadrático num texto com milhares de "url(" sem ')' — e o
 * filtro roda a cada renderização de documento. O resultado é o mesmo da
 * regex (conferido no diferencial com milhares de casos aleatórios).
 */
import { ltrimPhp, minusculasAscii, trimPhp } from './php';

const BLOQUEADOS = [
  '</style',
  '<script',
  '<!--',
  '-->',
  '@import',
  'expression(',
  'javascript:',
  'vbscript:',
  'behavior:',
  '-moz-binding',
  'data:text/html',
];

const ESPACO = new Set([' ', '\t', '\n', '\x0B', '\f', '\r']);
/** Onde termina um url( sem aspas: ')', aspas, '(' ou espaço do CSS. */
const FIM_URL_SEM_ASPAS = new Set([')', '"', "'", '(', ...ESPACO]);

/** str_ireplace($busca, '', $texto) do PHP 8 (maiúsculas só ASCII). */
function tirarSemCaixa(texto: string, busca: string): string {
  const padrao = new RegExp(busca.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&'), 'gi');
  return texto.replace(padrao, '');
}

/**
 * CssSanitizer::urlPermitida: o endereço aponta para dentro da própria
 * instalação? Tab e quebras de linha saem antes da decisão, como no leitor de
 * endereços do navegador (WHATWG URL), que os apaga: url('/<tab>/host/x') —
 * ou url('/\9/host/x') — é "//host/x", externo.
 */
function urlInterna(url: string): boolean {
  if (url === '') return true;
  const u = ltrimPhp(url.replace(/[\t\n\r]/g, '').replace(/\\/g, '/'));
  if (u.startsWith('//')) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,/i.test(u);
  return (
    u.startsWith('/') ||
    u.startsWith('./') ||
    u.startsWith('../') ||
    u.startsWith('uploads/') ||
    u.startsWith('assets/') ||
    !u.includes('/')
  );
}

/**
 * Equivalente linear de preg_replace_callback('/url\(\s*([\'"]?)([^\'")]*)\1\s*\)/i').
 * Numa posição "url(": pula espaços; com aspas, o conteúdo vai até a próxima
 * aspa/parêntese e precisa fechar com a MESMA aspa seguida de ')'; sem aspas,
 * o conteúdo vai até a próxima aspa/parêntese e precisa terminar em ')'.
 * Qualquer outra forma não casa (a regex não tem outro caminho de
 * retrocesso que dê certo).
 */
function trocarUrls(css: string): string {
  const n = css.length;
  // proximaParada[i]: índice do primeiro ' " ou ) a partir de i (n se não houver).
  const proximaParada = new Int32Array(n + 1);
  proximaParada[n] = n;
  for (let i = n - 1; i >= 0; i--) {
    const c = css[i];
    proximaParada[i] = c === "'" || c === '"' || c === ')' ? i : proximaParada[i + 1]!;
  }
  let saida = '';
  let copiadoAte = 0;
  let i = 0;
  while (i + 4 <= n) {
    const ini = css.indexOf('(', i);
    if (ini < 3) {
      if (ini < 0) break;
      i = ini + 1;
      continue;
    }
    const p = ini - 3;
    if (p < i || css.slice(p, ini).toLowerCase() !== 'url' || /[^\x20-\x7E]/.test(css.slice(p, ini))) {
      i = ini + 1;
      continue;
    }
    let j = ini + 1;
    while (j < n && ESPACO.has(css[j]!)) j++;
    const aspa = css[j] === "'" || css[j] === '"' ? css[j]! : '';
    const inicioConteudo = aspa ? j + 1 : j;
    const fimConteudo = proximaParada[inicioConteudo]!;
    let k = fimConteudo;
    let casou = false;
    if (aspa) {
      if (css[k] === aspa) {
        k++;
        while (k < n && ESPACO.has(css[k]!)) k++;
        casou = css[k] === ')';
      }
    } else {
      casou = css[k] === ')';
    }
    if (!casou) {
      i = ini + 1;
      continue;
    }
    const conteudo = trimPhp(css.slice(inicioConteudo, fimConteudo));
    saida += css.slice(copiadoAte, p) + (urlInterna(conteudo) ? `url('${conteudo}')` : 'none');
    copiadoAte = k + 1;
    i = k + 1;
  }
  return saida + css.slice(copiadoAte);
}

/**
 * Segunda passada sobre url(...), lendo como o
 * tokenizador CSS do navegador: entre aspas, o endereço vai até a aspa de
 * fechamento (um ')' no meio não encerra nada); sem aspas, até ')'; e o fim
 * do texto fecha a string e a função. A regex do PHP não vê dois casos que o
 * navegador busca: url('//terceiro/x?)') e um url( sem fechamento no fim do
 * CSS. Endereço externo, ou forma que o navegador não aceita → none.
 * (Sem efeito no que a primeira passada já trocou por url('interno').)
 *
 * A busca de "url(" usa minúsculas só ASCII, calculadas uma vez: o
 * toLowerCase() do JavaScript muda o comprimento do texto em alguns
 * caracteres ("İ" vira dois), e as posições achadas no texto em minúsculas
 * deixavam de ser as do original — "İİa{background:url('//x/y?)')}" passava
 * com o endereço externo. Também deixava o filtro quadrático. Os espaços são
 * os do CSS (o \s do JavaScript inclui U+00A0 e outros). O mesmo que o
 * CssSanitizer::cleanLayout do PHP, byte a byte.
 */
function neutralizarUrls(css: string): string {
  const n = css.length;
  const baixo = minusculasAscii(css);
  let saida = '';
  let copiadoAte = 0;
  let i = 0;
  while (true) {
    const p = baixo.indexOf('url(', i);
    if (p < 0) break;
    let j = p + 4;
    while (j < n && ESPACO.has(css[j]!)) j++;
    let valor: string | null = null;
    let fim: number;
    const aspa = css[j] === "'" || css[j] === '"' ? css[j]! : '';
    if (aspa) {
      let k = j + 1;
      while (k < n && css[k] !== aspa && css[k] !== '\n' && css[k] !== '\r' && css[k] !== '\f') k++;
      if (k < n && css[k] !== aspa) {
        fim = k; // quebra de linha na string: string inválida, nada é buscado
      } else {
        const conteudo = css.slice(j + 1, k);
        let m = k < n ? k + 1 : n;
        while (m < n && ESPACO.has(css[m]!)) m++;
        if (m >= n || css[m] === ')') {
          valor = conteudo;
          fim = m < n ? m + 1 : n;
        } else {
          fim = m;
        }
      }
    } else {
      let k = j;
      while (k < n && !FIM_URL_SEM_ASPAS.has(css[k]!)) k++;
      const conteudo = css.slice(j, k);
      let m = k;
      while (m < n && ESPACO.has(css[m]!)) m++;
      if (m >= n || css[m] === ')') {
        valor = conteudo;
        fim = m < n ? m + 1 : n;
      } else {
        // "bad url": o navegador descarta até o próximo ')'
        const f = css.indexOf(')', m);
        fim = f < 0 ? n : f + 1;
      }
    }
    if (valor === null || !urlInterna(trimPhp(valor)) || valor.includes("'")) {
      saida += css.slice(copiadoAte, p) + 'none';
      copiadoAte = fim;
    }
    i = Math.max(fim, p + 4);
  }
  return saida + css.slice(copiadoAte);
}

/** Caractere de nome CSS: letra ASCII, dígito, '_', '-' ou qualquer caractere não ASCII. */
function caractereDeNome(c: string): boolean {
  return /[A-Za-z0-9_-]/.test(c) || c.charCodeAt(0) >= 0x80;
}

const PARES: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

/** Posição logo depois do ')' que fecha a função aberta antes de j (ou o fim do texto). */
function fimDaFuncao(css: string, inicio: number): number {
  const n = css.length;
  const pilha = [')'];
  let j = inicio;
  while (j < n) {
    const c = css[j]!;
    if (c === '"' || c === "'") {
      let k = j + 1;
      while (k < n && css[k] !== c && css[k] !== '\n' && css[k] !== '\r' && css[k] !== '\f') k++;
      j = k < n && css[k] === c ? k + 1 : k;
      continue;
    }
    if (c === '/' && css[j + 1] === '*') {
      const f = css.indexOf('*/', j + 2);
      j = f < 0 ? n : f + 2;
      continue;
    }
    const fecha = PARES[c];
    if (fecha !== undefined) {
      pilha.push(fecha);
    } else if (c === pilha[pilha.length - 1]) {
      pilha.pop();
      if (pilha.length === 0) return j + 1;
    }
    j++;
  }
  return n;
}

/**
 * image-set(...), -webkit-image-set(...), src(...) e image(...) viram
 * "none", do nome ao parêntese que fecha a função: nelas uma string vale como
 * endereço — image-set("https://host/x.png" 1x) busca o arquivo sem nenhum
 * url() —, então a regra dos url() não as alcança. O fim é lido como o
 * navegador lê (strings e comentários não contam; (), [] e {} fecham aos
 * pares; sem fechamento, vai até o fim do texto). Tempo linear. O mesmo que
 * CssSanitizer::neutralizarFuncoesDeEndereco do PHP.
 */
function neutralizarFuncoesDeEndereco(css: string): string {
  let saida = '';
  let copiadoAte = 0;
  let i = 0;
  while (true) {
    const ini = css.indexOf('(', i);
    if (ini < 0) break;
    let p = ini;
    while (p > copiadoAte && caractereDeNome(css[p - 1]!)) p--;
    const nome = minusculasAscii(css.slice(p, ini));
    if (!/^(?:-[a-z0-9]+-)?(?:image-set|image|src)$/.test(nome)) {
      i = ini + 1;
      continue;
    }
    const fim = fimDaFuncao(css, ini + 1);
    saida += css.slice(copiadoAte, p) + 'none';
    copiadoAte = fim;
    i = fim;
  }
  return saida + css.slice(copiadoAte);
}

/**
 * Escapes hexadecimais (\40 import, \0040...) viram o caractere, como no
 * PHP. Código de ponto de "surrogate" (\d800) vira vazio — no PHP também,
 * desde a correção do TypeError (erro 500 na Aparência, divergência D18).
 */
function decodificarHex(css: string): string {
  // eslint-disable-next-line no-control-regex
  return css.replace(/\\([0-9a-fA-F]{1,6})[ \t\n\x0B\f\r]?/g, (_m, hex: string) => {
    const codigo = parseInt(hex, 16);
    if (codigo <= 0 || codigo >= 0x110000 || (codigo >= 0xd800 && codigo <= 0xdfff)) return '';
    return String.fromCodePoint(codigo);
  });
}

/**
 * Todos os escapes CSS, não só os hexadecimais: "\" + caractere comum vale o
 * próprio caractere para o navegador (u\rl( é url(, @\import é @import), e
 * "\" + quebra de linha some (CssSanitizer::decodificarEscapes).
 */
function decodificarTudo(css: string): string {
  return decodificarHex(css).replace(/\\(\r\n|[\s\S])?/g, (_m, c: string | undefined) =>
    c === undefined || c === '\n' || c === '\r\n' || c === '\r' || c === '\f' ? '' : c,
  );
}

function tirarControles(css: string): string {
  // eslint-disable-next-line no-control-regex
  return css.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

/**
 * As voltas do CssSanitizer::filtrar (clean e cleanLayout); devolve o texto e
 * se estabilizou. Os escapes são decodificados (todos) a cada volta — senão a
 * remoção de um trecho bloqueado podia juntar "\" e "75rl(" num escape novo,
 * que o navegador leria como "url(".
 */
function filtrar(entrada: string): { css: string; estavel: boolean } {
  let css = tirarControles(decodificarHex(entrada));
  let antes: string | null = null;
  let voltas = 0;
  while (antes !== css && voltas++ < 60) {
    antes = css;
    css = tirarControles(decodificarTudo(css));
    // eslint-disable-next-line no-control-regex
    css = css.replace(/@[ \t\n\x0B\f\r]*import(?![A-Za-z0-9_])[^;{}]*;?/gi, '');
    for (const proibido of BLOQUEADOS) css = tirarSemCaixa(css, proibido);
    css = neutralizarFuncoesDeEndereco(css);
    css = trocarUrls(css);
    css = neutralizarUrls(css);
  }
  return { css, estavel: antes === css };
}

/** CssSanitizer::clean. */
export function sanitizarCss(entrada: string): string {
  if (trimPhp(entrada) === '') return '';
  const { css: filtrado, estavel } = filtrar(entrada);
  const css = filtrado.replace(/</g, '\\3c ').replace(/>/g, '\\3e ');
  // O PHP compara o texto da última volta com o texto JÁ escapado: qualquer
  // '<' ou '>' torna os dois diferentes e o resultado é vazio.
  if (!estavel || css !== filtrado) return '';
  return trimPhp(css);
}

/** CssSanitizer::wouldChange. */
export function cssMudaria(css: string): boolean {
  return sanitizarCss(css) !== trimPhp(css);
}

/**
 * Filtro do CSS adicional do layout (e do extra_css), na gravação e na
 * renderização do papel — CssSanitizer::cleanLayout no PHP. Mesmas regras do
 * CssSanitizer; '<' escapado, '>' preservado; texto que não estabiliza → vazio.
 */
export function sanitizarCssDoLayout(entrada: string): string {
  if (trimPhp(entrada) === '') return '';
  const { css, estavel } = filtrar(entrada);
  if (!estavel) return '';
  return trimPhp(css.replace(/</g, '\\3c '));
}

/** O CSS do layout será alterado pelo filtro da renderização? (aviso do formulário) */
export function cssDoLayoutSeraFiltrado(css: string): boolean {
  return sanitizarCssDoLayout(css) !== trimPhp(css);
}
