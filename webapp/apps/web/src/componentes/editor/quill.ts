/**
 * Quill 2.0.3 do npm, configurado como o assets/core/doc-editor.js do PHP:
 * fontes e tamanhos como classes (ql-font-<slug>, ql-size-<slug>) com lista
 * branca do layout, e o CSS dessas classes e dos seletores da barra.
 *
 * Diferenças só de meio, não de resultado:
 * - Os slugs vêm de @unificar/documentos/layout (o mesmo DocLayout::fontSlug
 *   que o papel usa no CSS), em vez da cópia em JavaScript do doc-editor.js:
 *   a classe gravada pelo editor e a regra do papel saem da mesma função.
 * - O CSS entra por uma folha construída (CSSStyleSheet + adoptedStyleSheets),
 *   e não por um <style> injetado, que a CSP (style-src 'self') bloquearia.
 *   Os nomes de fonte vão escapados como string CSS (D4).
 * - O registro vale por tela de editor aberta, como no PHP vale por página
 *   carregada (o `registered` do doc-editor.js): numa SPA, abrir outro
 *   documento é abrir outra página.
 */
import Quill, { Delta } from 'quill';
import { cssDeFontes, slugFonte, slugTamanho, stringCss, tamanhoCss } from '@unificar/documentos/layout';

export { Quill };

interface AtributoDeClasse {
  whitelist: string[] | undefined;
}

let folha: CSSStyleSheet | null = null;

function cssDosSeletores(fontes: readonly string[], tamanhos: readonly string[]): string {
  let css = '';
  for (const f of fontes) {
    const s = slugFonte(f);
    const nome = stringCss(f);
    css +=
      `.ql-snow .ql-picker.ql-font .ql-picker-label[data-value="${s}"]::before,` +
      `.ql-snow .ql-picker.ql-font .ql-picker-item[data-value="${s}"]::before{content:'${nome}';font-family:'${nome}'}\n`;
  }
  for (const t of tamanhos) {
    const s = slugTamanho(t);
    css +=
      `.ql-snow .ql-picker.ql-size .ql-picker-label[data-value="${s}"]::before,` +
      `.ql-snow .ql-picker.ql-size .ql-picker-item[data-value="${s}"]::before{content:'${tamanhoCss(t)}'}\n`;
  }
  return css;
}

/** registerFormats + injectCss do doc-editor.js, uma vez por tela de editor. */
export function prepararQuill(fontes: readonly string[], tamanhos: readonly string[]): void {
  const fonte = Quill.import('attributors/class/font') as AtributoDeClasse;
  fonte.whitelist = fontes.map(slugFonte);
  Quill.register(fonte as never, true);
  const tamanho = Quill.import('attributors/class/size') as AtributoDeClasse;
  tamanho.whitelist = tamanhos.map(slugTamanho);
  Quill.register(tamanho as never, true);

  const css = cssDeFontes(fontes, tamanhos) + cssDosSeletores(fontes, tamanhos);
  if (!folha) {
    folha = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, folha];
  }
  folha.replaceSync(css);
}

/**
 * Complemento da conversão HTML → Delta do Quill ao abrir um documento
 * gravado (clipboard.convert), para nada se perder na reabertura:
 *
 * - Fonte e tamanho com nome composto: o Quill 2 tira a chave da classe
 *   cortando o último pedaço depois do hífen ("ql-font-times-new-roman" →
 *   "ql-font-times-new"), não acha o formato e descarta a fonte. No PHP é
 *   igual: reabrir um documento em Times New Roman, Courier New, Segoe UI,
 *   Trebuchet MS ou num tamanho "10.5pt" e salvar perdia a fonte (D22).
 * - Cor do texto e de fundo: o Quill lê node.style do documento do
 *   DOMParser, e a CSP da página (style-src 'self', sem 'unsafe-inline')
 *   impede que o atributo style vire estilo ali — a cor sumiria só no app
 *   novo. Aqui o atributo é lido por CSSOM (style.cssText), que a CSP não
 *   barra, num elemento solto.
 *
 * Só acrescenta o que faltou: formato já presente no Delta fica como está.
 */
export function complementarFormatos(no: Node, delta: Delta): Delta {
  if (!(no instanceof Element)) return delta;
  const formatos: Record<string, string> = {};
  const fontes = (Quill.import('attributors/class/font') as AtributoDeClasse).whitelist ?? [];
  const tamanhos = (Quill.import('attributors/class/size') as AtributoDeClasse).whitelist ?? [];
  for (const classe of Array.from(no.classList)) {
    if (classe.startsWith('ql-font-') && fontes.includes(classe.slice(8))) formatos.font = classe.slice(8);
    if (classe.startsWith('ql-size-') && tamanhos.includes(classe.slice(8))) formatos.size = classe.slice(8);
  }
  const estilo = no.getAttribute('style');
  if (estilo) {
    const solto = document.createElement('span');
    solto.style.cssText = estilo;
    if (solto.style.color) formatos.color = solto.style.color;
    if (solto.style.backgroundColor) formatos.background = solto.style.backgroundColor;
  }
  if (Object.keys(formatos).length === 0) return delta;
  return delta.ops.reduce((novo, op) => {
    if (op.insert === undefined) return novo;
    const atributos = { ...op.attributes };
    for (const [formato, valor] of Object.entries(formatos)) {
      if (atributos[formato] === undefined || atributos[formato] === null || atributos[formato] === '') {
        atributos[formato] = valor;
      }
    }
    return novo.insert(op.insert, atributos);
  }, new Delta());
}

/** Itens da barra (doc-editor.js:61-80), com os títulos em português. */
type Controle =
  | { tipo: 'botao'; classe: string; titulo: string; valor?: string }
  | {
      tipo: 'lista';
      /** Nome acessível, quando o título repetiria o de um campo da tela ("Tamanho"). */
      nome?: string;
      classe: string;
      titulo: string;
      opcoes?: { valor: string; texto: string }[];
      vazia?: true;
    };

function grupos(fontes: readonly string[], tamanhos: readonly string[]): Controle[][] {
  return [
    [
      {
        tipo: 'lista',
        classe: 'ql-font',
        titulo: 'Fonte',
        nome: 'Fonte do trecho',
        opcoes: fontes.map((f) => ({ valor: slugFonte(f), texto: f })),
      },
      {
        tipo: 'lista',
        classe: 'ql-size',
        titulo: 'Tamanho',
        nome: 'Tamanho do trecho',
        opcoes: tamanhos.map((t) => ({ valor: slugTamanho(t), texto: t })),
      },
    ],
    [{ tipo: 'lista', classe: 'ql-header', titulo: 'Título', nome: 'Nível de título', vazia: true }],
    [
      { tipo: 'botao', classe: 'ql-bold', titulo: 'Negrito' },
      { tipo: 'botao', classe: 'ql-italic', titulo: 'Itálico' },
      { tipo: 'botao', classe: 'ql-underline', titulo: 'Sublinhado' },
      { tipo: 'botao', classe: 'ql-strike', titulo: 'Tachado' },
    ],
    [
      { tipo: 'lista', classe: 'ql-color', titulo: 'Cor do texto' },
      { tipo: 'lista', classe: 'ql-background', titulo: 'Cor de fundo' },
    ],
    [
      { tipo: 'botao', classe: 'ql-script', valor: 'sub', titulo: 'Subscrito' },
      { tipo: 'botao', classe: 'ql-script', valor: 'super', titulo: 'Sobrescrito' },
    ],
    [
      { tipo: 'lista', classe: 'ql-align', titulo: 'Alinhamento' },
      { tipo: 'botao', classe: 'ql-list', valor: 'ordered', titulo: 'Lista numerada' },
      { tipo: 'botao', classe: 'ql-list', valor: 'bullet', titulo: 'Lista' },
      { tipo: 'botao', classe: 'ql-indent', valor: '-1', titulo: 'Diminuir recuo' },
      { tipo: 'botao', classe: 'ql-indent', valor: '+1', titulo: 'Aumentar recuo' },
    ],
    [
      { tipo: 'botao', classe: 'ql-blockquote', titulo: 'Citação' },
      { tipo: 'botao', classe: 'ql-code-block', titulo: 'Bloco de código' },
      { tipo: 'botao', classe: 'ql-link', titulo: 'Link' },
      { tipo: 'botao', classe: 'ql-image', titulo: 'Imagem' },
    ],
    [{ tipo: 'botao', classe: 'ql-clean', titulo: 'Limpar formatação' }],
  ];
}

/**
 * Monta a barra no elemento (buildToolbar do doc-editor.js), com a API do
 * DOM em vez de innerHTML: nome de fonte nunca é interpretado como HTML.
 * O React não gerencia estes filhos — o Quill os transforma em seletores.
 */
export function montarBarra(
  destino: HTMLElement,
  fontes: readonly string[],
  tamanhos: readonly string[],
): void {
  destino.replaceChildren();
  for (const grupo of grupos(fontes, tamanhos)) {
    const span = document.createElement('span');
    span.className = 'ql-formats';
    for (const c of grupo) {
      if (c.tipo === 'botao') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = c.classe;
        if (c.valor !== undefined) b.value = c.valor;
        b.title = c.titulo;
        b.setAttribute('aria-label', c.titulo);
        span.appendChild(b);
      } else {
        const s = document.createElement('select');
        s.className = c.classe;
        s.title = c.titulo;
        s.setAttribute('aria-label', c.nome ?? c.titulo);
        for (const o of c.opcoes ?? []) {
          const op = document.createElement('option');
          op.value = o.valor;
          op.textContent = o.texto;
          s.appendChild(op);
        }
        if (c.vazia) {
          // <option value="1"></option>...<option selected></option> (títulos H1–H4)
          for (const v of ['1', '2', '3', '4']) {
            const op = document.createElement('option');
            op.value = v;
            s.appendChild(op);
          }
          const normal = document.createElement('option');
          normal.setAttribute('selected', '');
          s.appendChild(normal);
        }
        span.appendChild(s);
      }
    }
    destino.appendChild(span);
  }
}
