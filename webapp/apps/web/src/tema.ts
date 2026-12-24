/**
 * Tema claro/escuro por pessoa, menu lateral recolhível e as cores do tema
 * para gráficos (docs/porte-aparencia.md AP19–AP21, AP23; assets/core/app.js
 * do PHP: o alternador, o menu recolhível e o PortalTheme).
 *
 * A escolha vale só neste navegador (localStorage), com as MESMAS chaves do
 * PHP (`portalTema`, `portalMenu`): quem escolheu o tema escuro no portal
 * antigo continua com ele depois da virada. O `{BASE}/tema-inicial.js` aplica
 * os atributos no <html> antes da primeira pintura; aqui ficam o clique e a
 * leitura.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Aparencia } from '@unificar/shared';

const A = Aparencia;
const M = A.MENSAGENS_APARENCIA;

type Escolha = 'escuro' | 'claro' | null;

function atributo(): Escolha {
  const v = document.documentElement.getAttribute(A.ATRIBUTOS_HTML.tema);
  return v === 'escuro' || v === 'claro' ? v : null;
}

function gravar(chave: string, valor: string): void {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    // Navegador sem localStorage (modo privado restrito): vale até recarregar.
  }
}

/** Observa os atributos do <html> (tema e menu) para a tela redesenhar o rótulo. */
function assinar(aviso: () => void): () => void {
  const obs = new MutationObserver(aviso);
  obs.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [A.ATRIBUTOS_HTML.tema, A.ATRIBUTOS_HTML.menu],
  });
  return () => obs.disconnect();
}

/** A escolha de tema desta pessoa neste navegador (o atributo do <html>). */
export function useEscolhaDoTema(): Escolha {
  return useSyncExternalStore(assinar, atributo);
}

/** O rótulo do item do menu do usuário (app.js:271-276). */
export function rotuloDoTema(escolha: Escolha): string {
  if (escolha === 'escuro') return M.temaParaClaro;
  if (escolha === 'claro') return M.temaParaEscuro;
  return M.temaAlternar;
}

/**
 * O clique em "Tema claro/escuro" (app.js:279-291): o oposto da paleta que
 * está valendo, guardado no navegador, e os gráficos avisados
 * (`portal:tema`).
 */
export function alternarTema(): void {
  const novo = esquemaNaTela() === 'escuro' ? 'claro' : 'escuro';
  document.documentElement.setAttribute(A.ATRIBUTOS_HTML.tema, novo);
  gravar(A.CHAVES_LOCAL.tema, novo);
  window.dispatchEvent(new Event('portal:tema'));
}

/**
 * A paleta que está valendo na tela. O PHP (app.js) olhava o aparelho
 * quando não havia escolha, e no modo "Sempre escuro" com aparelho claro o
 * primeiro clique gravava "escuro" — o tema que já estava — e nada mudava
 * (PDA21). A revisão 1 (web1-07) passou a olhar a cor do fundo pintado, e
 * com fundo escuro no modo claro (o tema pronto "Grafite") a página estava
 * na paleta CLARA com fundo escuro: o primeiro clique gravava "claro" e nada
 * mudava. Agora vale a variável que a folha da marca publica em cada bloco
 * da paleta (`--portal-esquema`, no bloco do app: o modo, o @media do "auto"
 * e as regras do atributo do alternador) — a paleta aplicada, não a cor.
 * Sem a folha (falhou ao carregar), o atributo e depois o aparelho.
 */
function esquemaNaTela(): 'escuro' | 'claro' {
  const v = getComputedStyle(document.documentElement).getPropertyValue(A.VARIAVEL_DO_ESQUEMA).trim();
  if (v === 'escuro' || v === 'claro') return v;
  return atributo() ?? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro');
}

function recolhido(): boolean {
  return document.documentElement.getAttribute(A.ATRIBUTOS_HTML.menu) === 'recolhido';
}

/** O menu lateral está recolhido (modo "recolhível"). */
export function useMenuRecolhido(): boolean {
  return useSyncExternalStore(assinar, recolhido);
}

/**
 * O botão "recolher" do menu lateral (app.js:296-320): alterna o atributo,
 * guarda `portalMenu` e manda um `resize` 200 ms depois (gráficos e o
 * editor de diagramas não se redimensionam sozinhos).
 */
export function alternarMenu(): void {
  const d = document.documentElement;
  const estava = recolhido();
  if (estava) d.removeAttribute(A.ATRIBUTOS_HTML.menu);
  else d.setAttribute(A.ATRIBUTOS_HTML.menu, 'recolhido');
  gravar(A.CHAVES_LOCAL.menu, estava ? 'aberto' : 'recolhido');
  window.setTimeout(() => window.dispatchEvent(new Event('resize')), 200);
}

/** As cores do tema em uso para gráficos (PortalTheme, AP23). */
export interface CoresDoTema {
  primary: string;
  accent: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  text: string;
  muted: string;
  surface: string;
  border: string;
  grid: string;
  /** Paleta categórica: a marca e depois os estados. */
  paleta: string[];
}

/** Lê as variáveis computadas do <html> (no documento dado: a amostra lê o dela). */
export function coresDoTema(doc: Document = document): CoresDoTema {
  const estilo = getComputedStyle(doc.documentElement);
  const v = (nome: string, padrao: string) => estilo.getPropertyValue(nome).trim() || padrao;
  const t = {
    primary: v('--portal-primary', '#0d5c8f'),
    accent: v('--portal-accent', '#0f9d8f'),
    success: v('--portal-success', '#198754'),
    warning: v('--portal-warning', '#ffc107'),
    danger: v('--portal-danger', '#dc3545'),
    info: v('--portal-info', '#0dcaf0'),
    text: v('--portal-text', '#212529'),
    muted: v('--portal-muted', '#6c757d'),
    surface: v('--portal-surface', '#ffffff'),
    border: v('--portal-border', 'rgba(0,0,0,.09)'),
    grid: v('--portal-border', 'rgba(0,0,0,.09)'),
  };
  return {
    ...t,
    paleta: [
      t.primary,
      t.accent,
      t.success,
      t.warning,
      t.danger,
      t.info,
      v('--portal-primary-light', '#6295b6'),
      t.muted,
    ],
  };
}

/**
 * As cores do tema para um gráfico desenhado pelo React (o burndown do
 * Planejamento): lidas ao montar e de novo a cada `portal:tema` (o alternador)
 * e a cada troca do esquema do aparelho (o modo automático) — o contrato do
 * AP23, que o PortalTheme do PHP cumpria para o Chart.js.
 */
export function useCoresDoTema(): CoresDoTema {
  const [cores, setCores] = useState(() => coresDoTema());
  useEffect(() => {
    const reler = () => setCores(coresDoTema());
    const aparelho = window.matchMedia('(prefers-color-scheme: dark)');
    window.addEventListener('portal:tema', reler);
    aparelho.addEventListener('change', reler);
    return () => {
      window.removeEventListener('portal:tema', reler);
      aparelho.removeEventListener('change', reler);
    };
  }, []);
  return cores;
}
