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
import Quill, { Delta, Parchment } from 'quill';
import { matchAttributor } from 'quill/modules/clipboard.js';
import { cssDeFontes, slugFonte, slugTamanho, stringCss, tamanhoCss } from '@unificar/documentos/layout';

export { Quill };

interface AtributoDeClasse {
  whitelist: string[] | undefined;
}

/** O scroll que o Quill passa a todo matcher da conversão. */
type Scroll = Parameters<typeof matchAttributor>[2];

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

interface ChavesDeClasse {
  keys(node: HTMLElement): string[];
  chavesCompostas?: true;
}

/**
 * Fonte e tamanho de nome composto também no modelo do editor (D22,
 * verificação de 09/12/2026). O Parchment do Quill 2.0.3 tira a chave de cada
 * classe cortando o último pedaço depois do hífen (ClassAttributor.keys:
 * "ql-font-times-new-roman" → "ql-font-times-new") e, sem achar o formato,
 * esquece a fonte do trecho sempre que monta um trecho a partir do elemento —
 * ao abrir (o complementarFormatos completava só isso) e ao dividir um trecho
 * na edição. Times New Roman no parágrafo todo e depois cor na 1ª palavra
 * tirava a fonte do resto do parágrafo na hora, e reabrir conteúdo assim
 * perdia a fonte ou criava uma versão. Aqui ql-font-* e ql-size-* dão sempre a
 * chave do formato ("ql-font", "ql-size"); as demais classes, como antes. É o
 * mesmo passo do editor do PHP (keepCompoundClassKeys em
 * assets/core/doc-editor.js).
 */
function chavesCompostas(): void {
  const atributo = Parchment.ClassAttributor as unknown as ChavesDeClasse;
  if (atributo.chavesCompostas) return;
  atributo.keys = (node: HTMLElement): string[] =>
    (node.getAttribute('class') ?? '').split(/\s+/).map((nome) => {
      if (nome.startsWith('ql-font-')) return 'ql-font';
      if (nome.startsWith('ql-size-')) return 'ql-size';
      return nome.split('-').slice(0, -1).join('-');
    });
  atributo.chavesCompostas = true;
}

/** registerFormats + injectCss do doc-editor.js, uma vez por tela de editor. */
export function prepararQuill(fontes: readonly string[], tamanhos: readonly string[]): void {
  chavesCompostas();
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

/** applyFormat de quill/modules/clipboard.js (não exportado): só acrescenta o formato que falta. */
function aplicarFormato(delta: Delta, formato: string, valor: unknown, scroll: Scroll): Delta {
  if (!scroll.query(formato)) return delta;
  return delta.reduce((novo, op) => {
    if (!op.insert) return novo;
    if (op.attributes?.[formato]) return novo.push(op);
    return novo.insert(op.insert, { ...(valor ? { [formato]: valor } : {}), ...op.attributes });
  }, new Delta());
}

/**
 * matchStyles de quill/modules/clipboard.js (não exportado), linha a linha:
 * negrito, itálico, sublinhado e tachado escritos como estilo (o que o Word,
 * o Google Docs e as páginas da web mandam ao colar) e o recuo da primeira
 * linha, que vira uma tabulação.
 */
function estilosComoOQuill(estilo: CSSStyleDeclaration, delta: Delta, scroll: Scroll): Delta {
  const formatos: Record<string, true> = {};
  if (estilo.fontStyle === 'italic') formatos.italic = true;
  if (estilo.textDecoration === 'underline') formatos.underline = true;
  if (estilo.textDecoration === 'line-through') formatos.strike = true;
  if (estilo.fontWeight.startsWith('bold') || parseInt(estilo.fontWeight, 10) >= 700) formatos.bold = true;
  let resultado = Object.entries(formatos).reduce(
    (novo, [nome, valor]) => aplicarFormato(novo, nome, valor, scroll),
    delta,
  );
  if (parseFloat(estilo.textIndent || '0') > 0) resultado = new Delta().insert('\t').concat(resultado);
  return resultado;
}

/**
 * Complemento da conversão HTML → Delta do Quill (clipboard.convert), que
 * roda ao abrir um documento gravado E ao colar, para o editor do app novo
 * chegar ao mesmo Delta — e gravar o mesmo HTML — que o do PHP:
 *
 * - Atributo `style`: o Quill lê node.style no documento do DOMParser, e a
 *   CSP da página (style-src 'self', sem 'unsafe-inline') impede que o
 *   atributo vire estilo ali; tudo o que vem escrito como estilo sumiria só
 *   no app novo — cor do texto e de fundo ao reabrir; ao colar do Word, do
 *   Google Docs ou de uma página, também negrito, itálico, sublinhado,
 *   tachado, alinhamento, direção e o recuo da primeira linha (achado da
 *   etapa Integrar, comparando o colar nos dois editores). Quando a CSP
 *   barrou o estilo, o atributo é lido por CSSOM (style.cssText num elemento
 *   solto, que a CSP não barra) e o nó passa de novo pelos MESMOS passos do
 *   Quill — o matchAttributor dele e a cópia do matchStyles —, com o estilo
 *   legível. Como esses passos só acrescentam o formato que falta, o que a
 *   primeira passada já leu (classes, atributos) fica como estava, e a ordem
 *   dos atributos do Delta (que decide a ordem das propriedades no `style`
 *   gravado) sai igual à do PHP.
 * - Fonte e tamanho com nome composto: o Quill 2 tira a chave da classe
 *   cortando o último pedaço depois do hífen ("ql-font-times-new-roman" →
 *   "ql-font-times-new"), não acha o formato e descarta a fonte. No PHP é
 *   igual: reabrir um documento em Times New Roman, Courier New, Segoe UI,
 *   Trebuchet MS ou num tamanho "10.5pt" e salvar perdia a fonte (D22).
 *   Desde o chavesCompostas (no prepararQuill) o Quill já lê essas classes;
 *   o complemento fica como garantia e não muda nada quando elas foram lidas.
 * - Por último, a ordem dos formatos lidos do elemento volta a ser a do HTML
 *   de origem (ordemDoHtml, R31).
 *
 * Antes de tudo, o marcador de cursor do Quill sai (marcadorDeCursor, abaixo):
 * um documento gravado com ele antes desta versão abria com um espaço comum
 * no lugar do U+FEFF — o matchText do Quill troca todo espaço em branco,
 * U+FEFF incluído, por " " —, e salvar sem mexer gravava esse espaço numa
 * versão nova (verificação 2 de 09/12/2026). O mesmo passo está no editor do
 * PHP (convertMatcher em assets/core/doc-editor.js).
 */
export function complementarFormatos(no: Node, delta: Delta, scroll: Scroll): Delta {
  if (marcadorDeCursor(no)) return new Delta();
  return ordemDoHtml(no, complementarEstiloEClasses(no, delta, scroll), scroll);
}

/**
 * O marcador de cursor do Quill (Cursor em quill/blots/cursor.js: um
 * `<span class="ql-cursor">` com um U+FEFF): o Quill o põe no editor quando
 * alguém escolhe um formato (negrito, cor, tamanho...) com o cursor parado,
 * sem seleção, para guardar o formato até a próxima letra. Não é conteúdo: o
 * Delta do editor não o conta. Marcador "vazio" = só U+FEFF dentro dele (se o
 * navegador empurrou texto ou outro nó para dentro, ele fica como está).
 */
const CONTEUDO_DO_CURSOR = '\uFEFF';
function marcadorDeCursor(no: Node): boolean {
  return (
    no instanceof HTMLElement &&
    no.tagName === 'SPAN' &&
    no.classList.contains('ql-cursor') &&
    (no.textContent ?? '').replaceAll(CONTEUDO_DO_CURSOR, '') === '' &&
    no.querySelector('*') === null
  );
}

/**
 * O HTML do editor sem o marcador de cursor (e sem o U+FEFF dele). O marcador
 * fica no editor até a próxima letra ou o próximo clique: quem escolhia um
 * formato com o cursor parado e salvava gravava
 * `<strong><span class="ql-cursor">U+FEFF</span></strong>`; como o Delta do
 * editor não conta o marcador e a cópia contava, o htmlParaGravar caía no
 * HTML do editor, com o marcador, e a 1ª reabertura o trocava por um espaço
 * (versão nova ao salvar sem mexer). O editor não é mexido: o formato
 * escolhido continua valendo para a próxima letra. O mesmo passo do editor do
 * PHP (withoutCursorMarker em assets/core/doc-editor.js).
 */
function htmlSemCursor(raiz: HTMLElement): string {
  let html = raiz.innerHTML;
  for (const cursor of raiz.querySelectorAll('span.ql-cursor')) {
    html = html.split(cursor.outerHTML).join(cursor.innerHTML.replaceAll(CONTEUDO_DO_CURSOR, ''));
  }
  return html;
}

function complementarEstiloEClasses(no: Node, delta: Delta, scroll: Scroll): Delta {
  if (!(no instanceof HTMLElement)) return delta;
  const estilo = no.getAttribute('style');
  if (estilo && !no.style.cssText) {
    const solto = document.createElement('span');
    solto.style.cssText = estilo;
    if (solto.style.cssText) {
      const legivel = new Proxy(no, {
        get(alvo, prop) {
          if (prop === 'style') return solto.style;
          const valor: unknown = Reflect.get(alvo, prop, alvo);
          return typeof valor === 'function' ? (valor as (...a: unknown[]) => unknown).bind(alvo) : valor;
        },
      });
      delta = estilosComoOQuill(solto.style, matchAttributor(legivel, delta, scroll), scroll);
    }
  }
  const formatos: Record<string, string> = {};
  const fontes = (Quill.import('attributors/class/font') as AtributoDeClasse).whitelist ?? [];
  const tamanhos = (Quill.import('attributors/class/size') as AtributoDeClasse).whitelist ?? [];
  for (const classe of Array.from(no.classList)) {
    if (classe.startsWith('ql-font-') && fontes.includes(classe.slice(8))) formatos.font = classe.slice(8);
    if (classe.startsWith('ql-size-') && tamanhos.includes(classe.slice(8))) formatos.size = classe.slice(8);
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

/**
 * Formatos que o Quill lê de um atributo HTML ou de uma propriedade do
 * `style` sem passar pelo registro (ATTRIBUTE_ATTRIBUTORS e
 * STYLE_ATTRIBUTORS de quill/modules/clipboard.js). Mapa, e não objeto: um
 * nome colado como "constructor" não pode achar nada.
 */
const FORMATO_DO_ATRIBUTO = new Map([
  ['align', 'align'],
  ['dir', 'direction'],
]);
const FORMATO_DO_ESTILO = new Map([
  ['text-align', 'align'],
  ['direction', 'direction'],
  ['font-family', 'font'],
  ['font-size', 'size'],
]);

/**
 * Os formatos que o elemento escreve, na ordem em que aparecem nele e na
 * sequência em que o matchAttributor do Quill os lê: atributos align/dir,
 * as classes na ordem do atributo `class` e as propriedades na ordem do
 * atributo `style` (o texto do atributo, como o StyleAttributor.keys do
 * Quill: vale com ou sem a CSP). Nomes de formato (attrName), sem repetir;
 * ql-font-* e ql-size-* contam pelo prefixo (fonte de nome composto, D22).
 *
 * Classes antes do `style` mesmo quando o elemento traz o `style` primeiro: é
 * a ordem em que a abertura escreve o trecho. O Quill aplica a cor e o fundo
 * pelo `style` do elemento (CSSOM) e o Chromium (Chrome, Edge) só põe o
 * atributo `style` na lista do elemento quando alguém o lê; ao desenhar um
 * trecho com classe e estilo de uma vez, o `class` entra primeiro, qualquer
 * que seja a ordem do Delta. Quem decide a ordem do `class` e do `style` no
 * HTML gravado é o htmlParaGravar, abaixo (verificação de 09/12/2026).
 */
function ordemNoElemento(el: Element, scroll: Scroll): string[] {
  const ordem: string[] = [];
  const anotar = (formato: string | undefined): void => {
    if (formato && !ordem.includes(formato)) ordem.push(formato);
  };
  const registrado = (chave: string): string | undefined => {
    if (!chave) return undefined;
    const a = scroll.query(chave, Parchment.Scope.ATTRIBUTE);
    return a instanceof Parchment.Attributor ? a.attrName : undefined;
  };
  for (const { name } of Array.from(el.attributes)) anotar(FORMATO_DO_ATRIBUTO.get(name));
  for (const classe of Array.from(el.classList)) {
    if (classe.startsWith('ql-font-')) anotar('font');
    else if (classe.startsWith('ql-size-')) anotar('size');
    else anotar(registrado(classe.split('-').slice(0, -1).join('-')));
  }
  for (const declaracao of (el.getAttribute('style') ?? '').split(';')) {
    const propriedade = declaracao.split(':')[0]!.trim();
    if (propriedade) anotar(registrado(propriedade) ?? FORMATO_DO_ESTILO.get(propriedade));
  }
  return ordem;
}

/**
 * Ordem do HTML de origem (R31 do piloto). O Quill 2.0.3 aplica cada
 * formato lido de um elemento À FRENTE dos que já estavam (applyFormat em
 * quill/modules/clipboard.js), e desenha o Delta na ordem dos atributos:
 * `style="background-color: …; color: …"` voltava como
 * `color: …; background-color: …` e, na abertura seguinte, ao contrário; o
 * mesmo com as classes (`ql-font-* ql-size-*`, `ql-align-* ql-indent-*`).
 * Abrir e salvar sem mexer gravava uma versão nova sem ninguém ter mudado
 * nada — e o colado do Google Docs (background-color: transparent em todo
 * trecho colorido) caía sempre nisso.
 *
 * Este passo roda depois dos do Quill e dos complementos acima e só
 * reordena: nos lugares que os formatos lidos DESTE elemento ocupam nos
 * atributos de cada trecho, eles entram na ordem em que aparecem no
 * elemento. Nenhum formato entra, sai ou muda de valor — quem decide o que
 * fica continua sendo o Quill e, na gravação, o sanitizador. O mesmo passo
 * está no editor do PHP (keepSourceOrder em assets/core/doc-editor.js): os
 * dois editores gravam o mesmo HTML para o mesmo colar.
 */
export function ordemDoHtml(no: Node, delta: Delta, scroll: Scroll): Delta {
  if (no.nodeType !== Node.ELEMENT_NODE) return delta;
  const ordem = ordemNoElemento(no as Element, scroll);
  if (ordem.length < 2) return delta;
  let mudou = false;
  const ops = delta.ops.map((op) => {
    const atributos = op.attributes;
    if (!atributos) return op;
    const chaves = Object.keys(atributos);
    const presentes = ordem.filter((f) => Object.hasOwn(atributos, f));
    if (presentes.length < 2) return op;
    let i = 0;
    const novas = chaves.map((c) => (ordem.includes(c) ? presentes[i++]! : c));
    if (novas.every((c, j) => c === chaves[j])) return op;
    mudou = true;
    return { ...op, attributes: Object.fromEntries(novas.map((c) => [c, atributos[c]])) };
  });
  return mudou ? new Delta(ops) : delta;
}

/**
 * O HTML a gravar: a forma que a próxima abertura vai montar (R31,
 * verificação de 09/12/2026). Formatar pela barra em ordens comuns e salvar
 * gravava uma forma que a 1ª reabertura trocava, e abrir e salvar sem mexer
 * criava uma versão, por dois motivos. (a) Pela barra, cada clique formata o
 * trecho numa vez e o `style` já está no elemento quando a fonte ou o tamanho
 * chega: cor no texto todo e depois tamanho na 1ª palavra grava
 * `<span style="color: …" class="ql-size-14pt">`; a abertura desenha os
 * formatos do trecho de uma vez e, no Chromium, o `class` entra antes do
 * `style` (ver ordemNoElemento). (b) Ao desenhar o conteúdo, o Quill põe o
 * texto novo dentro do trecho à esquerda e herda os formatos dele, então a
 * ordem das classes e das propriedades do `style` depende do vizinho:
 * "ql-font-georgia ql-size-14pt" ao lado de um trecho só "ql-size-14pt"
 * voltava como "ql-size-14pt ql-font-georgia" (o mesmo com cor e fundo).
 *
 * Aqui o HTML do editor passa pelo mesmo caminho da abertura (o do
 * EditorDeDocumento: clipboard.convert do HTML + '<p><br></p>' e
 * setContents), num Quill fora da página com o mesmo complemento da
 * conversão, e o que se grava é o resultado: abrir esse resultado monta o
 * mesmo HTML (a forma da abertura é um ponto fixo). Só quando ele tem
 * exatamente o mesmo conteúdo do editor (o mesmo Delta: texto, imagens e
 * formatos, a ordem não conta): a abertura também tira espaços do começo e do
 * fim da linha e junta espaços seguidos (piloto, §11, item 27); nesse caso
 * grava-se o HTML do editor, como antes, e nada do que foi digitado se perde
 * ao salvar. Nos dois casos, sem o marcador de cursor (htmlSemCursor, acima).
 * É o mesmo passo do editor do PHP (htmlToSave em assets/core/doc-editor.js,
 * usado por DocEditor.html). Aqui a tela pede o HTML uma vez por editor a
 * cada salvar (paginas/intranet/Editor.tsx); no PHP, onde o campo do
 * DocEditor.init e a página o pedem no mesmo submit, o htmlToSave guarda o
 * último resultado para não fazer a conta duas vezes.
 */
export function htmlParaGravar(editor: Quill): string {
  const html = htmlSemCursor(editor.root);
  let copia: Quill;
  try {
    copia = new Quill(document.createElement('div'), { modules: { toolbar: false } });
    copia.clipboard.addMatcher(Node.ELEMENT_NODE, complementarFormatos);
    copia.setContents(copia.clipboard.convert({ html: `${html}<p><br></p>`, text: '\n' }), 'silent');
  } catch {
    return html;
  }
  return editor.getContents().diff(copia.getContents()).ops.length === 0 ? copia.root.innerHTML : html;
}

/** Itens da barra (buildToolbar do doc-editor.js), com os títulos e os nomes acessíveis em português. */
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
      /** Primeira opção "Padrão" (sem valor, selected): a fonte ou o tamanho do documento. */
      padrao?: true;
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
        padrao: true,
      },
      {
        tipo: 'lista',
        classe: 'ql-size',
        titulo: 'Tamanho',
        nome: 'Tamanho do trecho',
        opcoes: tamanhos.map((t) => ({ valor: slugTamanho(t), texto: t })),
        padrao: true,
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
        if (c.padrao) {
          // "Padrão" (sem valor, selected), como no buildToolbar do PHP: sem
          // ela o Quill mostrava a primeira opção ("8pt") com o texto em 11pt
          // e, depois de um tamanho escolhido, ficava nele em qualquer trecho
          // (o Quill 2 não limpa o rótulo quando o trecho não tem o formato).
          // Escolher "Padrão" tira o formato do trecho.
          const op = document.createElement('option');
          op.setAttribute('selected', '');
          op.textContent = 'Padrão';
          s.appendChild(op);
        }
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

const NOMES_ALINHAMENTO: Record<string, string> = {
  '': 'Alinhar à esquerda',
  center: 'Centralizar',
  right: 'Alinhar à direita',
  justify: 'Justificar',
};

/**
 * Nome em português de cada cor da paleta padrão do Quill 2.0.3 (COLORS em
 * quill/themes/base.js: a 1ª linha são as cores puras e as outras quatro, os
 * tons muito claro, claro, escuro e muito escuro de cada uma). Mapa, e não
 * objeto: um valor colado como "constructor" não acha nada. O mesmo mapa do
 * editor do PHP (COLOR_NAMES em assets/core/doc-editor.js).
 */
const NOMES_DAS_CORES = new Map([
  ['#000000', 'Preto'],
  ['#e60000', 'Vermelho'],
  ['#ff9900', 'Laranja'],
  ['#ffff00', 'Amarelo'],
  ['#008a00', 'Verde'],
  ['#0066cc', 'Azul'],
  ['#9933ff', 'Roxo'],
  ['#ffffff', 'Branco'],
  ['#facccc', 'Vermelho muito claro'],
  ['#ffebcc', 'Laranja muito claro'],
  ['#ffffcc', 'Amarelo muito claro'],
  ['#cce8cc', 'Verde muito claro'],
  ['#cce0f5', 'Azul muito claro'],
  ['#ebd6ff', 'Roxo muito claro'],
  ['#bbbbbb', 'Cinza claro'],
  ['#f06666', 'Vermelho claro'],
  ['#ffc266', 'Laranja claro'],
  ['#ffff66', 'Amarelo claro'],
  ['#66b966', 'Verde claro'],
  ['#66a3e0', 'Azul claro'],
  ['#c285ff', 'Roxo claro'],
  ['#888888', 'Cinza'],
  ['#a10000', 'Vermelho escuro'],
  ['#b26b00', 'Laranja escuro'],
  ['#b2b200', 'Amarelo escuro'],
  ['#006100', 'Verde escuro'],
  ['#0047b2', 'Azul escuro'],
  ['#6b24b2', 'Roxo escuro'],
  ['#444444', 'Cinza escuro'],
  ['#5c0000', 'Vermelho muito escuro'],
  ['#663d00', 'Laranja muito escuro'],
  ['#666600', 'Amarelo muito escuro'],
  ['#003700', 'Verde muito escuro'],
  ['#002966', 'Azul muito escuro'],
  ['#3d1466', 'Roxo muito escuro'],
]);
/**
 * O item sem valor é o padrão de cada seletor (o Quill deixa sem valor o
 * preto na cor do texto e o branco no fundo): escolhê-lo tira o formato.
 */
const NOMES_DA_COR_PADRAO = new Map([
  ['ql-color', 'Padrão (preto)'],
  ['ql-background', 'Padrão (sem fundo)'],
]);

/**
 * Nomes acessíveis da barra depois do new Quill() (web-09). O Picker do
 * Quill troca cada <select> por <span class="ql-picker"> e copia os
 * atributos para esse span, que não tem papel; o controle de verdade (o
 * .ql-picker-label, role="button") ficava sem nome — o leitor de tela lia
 * "Arial", "8pt", "Normal" ou nada (cor, fundo, alinhamento). Aqui o nome do
 * select vai para o rótulo, cada item ganha o seu e a caixa de link ganha
 * rótulo e um exemplo em português no lugar do "https://quilljs.com". O
 * rótulo continua o botão que o Quill monta (role="button" com aria-expanded
 * e aria-controls apontando para as opções): sem aria-haspopup, que
 * anunciaria uma lista ou um menu que não existem — cada opção é um botão
 * (ui/picker.js do Quill 2.0.3). As cores têm nome em português, não o
 * código ("#e60000" → "Vermelho"). O editor do PHP faz o mesmo, com os
 * mesmos nomes (nameControls em assets/core/doc-editor.js; o e2e "web-09 no
 * PHP" compara as duas barras).
 */
export function nomearControles(barra: HTMLElement, editor: HTMLElement): void {
  for (const picker of barra.querySelectorAll<HTMLElement>('.ql-picker')) {
    const nome = picker.getAttribute('aria-label') ?? picker.getAttribute('title') ?? '';
    const rotulo = picker.querySelector<HTMLElement>('.ql-picker-label');
    if (rotulo && nome) {
      rotulo.setAttribute('aria-label', nome);
      rotulo.title = picker.getAttribute('title') ?? nome;
    }
    const cores = ['ql-color', 'ql-background'].find((c) => picker.classList.contains(c));
    for (const item of picker.querySelectorAll<HTMLElement>('.ql-picker-item')) {
      const valor = item.getAttribute('data-value') ?? '';
      let texto = item.getAttribute('data-label') ?? '';
      if (picker.classList.contains('ql-header')) texto = valor ? `Título ${valor}` : 'Normal';
      else if (picker.classList.contains('ql-align')) texto = NOMES_ALINHAMENTO[valor] ?? valor;
      else if (cores)
        texto = valor
          ? (NOMES_DAS_CORES.get(valor.toLowerCase()) ?? valor)
          : (NOMES_DA_COR_PADRAO.get(cores) ?? '');
      if (texto) item.setAttribute('aria-label', texto);
    }
  }
  const campoLink = editor.querySelector<HTMLInputElement>('.ql-tooltip input[type="text"]');
  if (campoLink) {
    campoLink.setAttribute('aria-label', 'Endereço do link');
    campoLink.setAttribute('data-link', 'https://exemplo.org.br');
    campoLink.placeholder = 'https://exemplo.org.br';
  }
}
