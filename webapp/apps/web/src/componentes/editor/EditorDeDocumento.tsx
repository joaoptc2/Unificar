/**
 * Um editor de documento (DocEditor.init do doc-editor.js) — a folha branca
 * na largura do papel do layout, com a barra completa. A tela do editor da
 * Intranet usa dois: o da capa e o do conteúdo, com a mesma barra.
 *
 * - Conteúdo inicial: como o construtor do Quill faz com o HTML que já está
 *   no elemento (`convert(html + '<p><br></p>')`) — o mesmo Delta, o mesmo
 *   HTML gravado. Vai pelo DOMParser do Quill, sem passar por innerHTML na
 *   página (a CSP recusaria os atributos style do conteúdo).
 * - Sem o Quill (falha ao iniciar), vira uma caixa de texto com o HTML, como
 *   o fallbackTextarea do editor.php.
 * - "Sujo": só alterações do usuário (o text-change com source 'user').
 * - O HTML entregue para salvar é o do editor na forma que a próxima
 *   abertura monta (htmlParaGravar, R31), como o DocEditor.html do PHP.
 */
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import {
  complementarFormatos,
  htmlParaGravar,
  montarBarra,
  nomearControles,
  prepararQuill,
  Quill,
} from './quill';

export interface LayoutDaFolha {
  larguraFolhaMm: number;
  margemEsquerdaMm: number;
  margemDireitaMm: number;
}

export interface ControleDoEditor {
  html(): string;
  sujo(): boolean;
  marcarLimpo(): void;
}

/** DocEditor.applyLayout: largura da folha e margens na moldura, fonte e tamanho na raiz. */
function aplicarNaFolha(
  moldura: HTMLElement | null,
  raiz: HTMLElement | null,
  largura: number,
  margemEsquerda: number,
  margemDireita: number,
  fonte: string,
  tamanho: string,
): void {
  if (moldura) {
    moldura.style.setProperty('--sheet-w', `${largura}mm`);
    moldura.style.setProperty('--sheet-ml', `${margemEsquerda || 15}mm`);
    moldura.style.setProperty('--sheet-mr', `${margemDireita || 15}mm`);
  }
  if (raiz) {
    raiz.style.fontFamily = fonte ? `'${fonte.replace(/'/g, '')}'` : '';
    raiz.style.fontSize = tamanho;
  }
}

export function EditorDeDocumento({
  ref,
  htmlInicial,
  fontes,
  tamanhos,
  folha,
  fonte,
  tamanho,
  placeholder,
  rotulo,
  classeExtra = '',
}: {
  ref: Ref<ControleDoEditor>;
  htmlInicial: string;
  /** Fontes e tamanhos da barra (os do layout da primeira inicialização, como no PHP). */
  fontes: readonly string[];
  tamanhos: readonly string[];
  folha: LayoutDaFolha;
  fonte: string;
  tamanho: string;
  placeholder: string;
  /** Nome acessível da área de edição. */
  rotulo: string;
  classeExtra?: string;
}) {
  const moldura = useRef<HTMLDivElement>(null);
  const barra = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const quill = useRef<Quill | null>(null);
  const sujo = useRef(false);
  const [semQuill, setSemQuill] = useState(false);
  const [texto, setTexto] = useState(htmlInicial);
  const textoAtual = useRef(htmlInicial);
  // A barra e o conteúdo nascem uma vez só, com os valores da primeira montagem.
  const inicial = useRef({ htmlInicial, fontes, tamanhos, placeholder, rotulo });
  const { larguraFolhaMm, margemEsquerdaMm, margemDireitaMm } = folha;

  useEffect(() => {
    const { htmlInicial: html, fontes: fs, tamanhos: ts, placeholder: ph, rotulo: nome } = inicial.current;
    const elBarra = barra.current;
    const elArea = area.current;
    if (!elBarra || !elArea) return;
    let q: Quill;
    try {
      // doc-editor.js: sem lista, Arial e 12pt.
      const listaFontes = fs.length ? fs : ['Arial'];
      const listaTamanhos = ts.length ? ts : ['12pt'];
      prepararQuill(listaFontes, listaTamanhos);
      montarBarra(elBarra, listaFontes, listaTamanhos);
      q = new Quill(elArea, {
        theme: 'snow',
        placeholder: ph || 'Escreva o conteúdo do documento...',
        modules: { toolbar: elBarra },
      });
    } catch {
      setSemQuill(true);
      return;
    }
    nomearControles(elBarra, q.container);
    q.clipboard.addMatcher(Node.ELEMENT_NODE, complementarFormatos);
    const conteudo = html.trim();
    if (conteudo) {
      q.setContents(q.clipboard.convert({ html: `${conteudo}<p><br></p>`, text: '\n' }));
      q.history.clear();
    }
    q.root.setAttribute('aria-label', nome);
    q.root.setAttribute('aria-multiline', 'true');
    q.root.setAttribute('role', 'textbox');
    q.on('text-change', (_delta, _antes, origem) => {
      if (origem === 'user') sujo.current = true;
    });
    quill.current = q;
    return () => {
      // Desfaz o que o Quill montou (o StrictMode do React monta duas vezes em dev).
      quill.current = null;
      q.off('text-change');
      elBarra.replaceChildren();
      elArea.replaceChildren();
      elArea.removeAttribute('class');
    };
  }, []);

  useEffect(() => {
    aplicarNaFolha(
      moldura.current,
      quill.current?.root ?? null,
      larguraFolhaMm,
      margemEsquerdaMm,
      margemDireitaMm,
      fonte,
      tamanho,
    );
  }, [larguraFolhaMm, margemEsquerdaMm, margemDireitaMm, fonte, tamanho]);

  useImperativeHandle(
    ref,
    () => ({
      // Na forma que a próxima abertura monta (R31): htmlParaGravar em ./quill.
      html: () => (quill.current ? htmlParaGravar(quill.current) : textoAtual.current),
      sujo: () => sujo.current,
      marcarLimpo: () => {
        sujo.current = false;
      },
    }),
    [],
  );

  return (
    <div ref={moldura} className={`doc-editor-wrap ${classeExtra}`.trim()}>
      {semQuill ? (
        <textarea
          className="form-control font-monospace"
          rows={14}
          aria-label={rotulo}
          value={texto}
          onChange={(e) => {
            textoAtual.current = e.target.value;
            setTexto(e.target.value);
            sujo.current = true;
          }}
        />
      ) : (
        <>
          <div ref={barra} className="doc-editor-toolbar" />
          <div ref={area} />
        </>
      )}
    </div>
  );
}
