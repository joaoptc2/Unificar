/**
 * A marca no documento (docs/porte-aparencia.md AP17, AP21, XA5).
 *
 * As cores, a fonte, os cantos e as medidas vêm das FOLHAS da marca servidas
 * pela API — `{BASE}/marca-sessao.css` (com a unidade da sessão, AP3) no
 * shell e `{BASE}/marca.css` (o portal) na entrada — e o CSS livre do
 * administrador de `{BASE}/css-livre.css` (XA2). As duas folhas já vêm no
 * <head> do index.html (antes da primeira pintura, depois do CSS do build);
 * aqui elas só trocam quando a marca muda (a versão do /me ou do /marca), sem
 * piscar: a folha nova entra ao lado da velha e a velha sai quando a nova
 * carrega. Nada inline, nada por `style.setProperty` no <html>: o valor
 * inline venceria a regra do tema escuro.
 *
 * Também aqui: o título "<tela> — <nome>", o theme-color, o favicon enviado,
 * o nome curto do app instalado e o modo do menu lateral no <html>
 * (`data-portal-sidebar-mode`, AP21).
 */
import { Aparencia, type Marca } from '@unificar/shared';
import { BASE } from './api';

const A = Aparencia;

/** O que a tela recebe do /me ou do GET /marca. */
export interface FonteDaMarca {
  marca: Marca;
  tela: Aparencia.MarcaDaTela;
}

/** Qual folha da marca: a da sessão (shell) ou a do portal (entrada, sem unidade). */
export type FolhaDaMarca = 'marca-sessao' | 'marca';

/** O href que cada folha deve ter ('' = desligada); ausente = ainda a do index.html. */
const desejado: Record<string, string> = {};

/**
 * Troca o href de uma folha <link id> sem deixar a tela sem estilo: a nova
 * entra logo depois da antiga, e a antiga sai quando a nova carrega (ou
 * falha). `href` null desliga a folha (CSS livre vazio).
 */
function trocarFolha(id: string, href: string | null): void {
  const atual = document.getElementById(id) as HTMLLinkElement | null;
  if (href === null) {
    if (atual) atual.disabled = true;
    return;
  }
  if (atual && atual.getAttribute('href') === href) {
    atual.disabled = false;
    return;
  }
  const nova = document.createElement('link');
  nova.rel = 'stylesheet';
  nova.href = href;
  const soltar = () => {
    if (atual && atual.isConnected) atual.remove();
    nova.id = id;
  };
  nova.addEventListener('load', soltar, { once: true });
  nova.addEventListener('error', soltar, { once: true });
  if (atual) atual.after(nova);
  else document.head.append(nova);
}

/**
 * A folha `id` na versão pedida (`versao` vazia = desligada). Na primeira
 * vez, a folha do index.html — `base` sem versão, carregada junto com a
 * página — é aceita como a atual, sem pedir de novo.
 */
function garantirFolha(id: string, base: string, versao: string): void {
  const alvo = versao === '' ? '' : `${base}?v=${versao}`;
  if (!(id in desejado)) {
    const link = document.getElementById(id) as HTMLLinkElement | null;
    if (link?.getAttribute('href') === base) {
      desejado[id] = alvo;
      if (alvo === '') link.disabled = true;
      return;
    }
  }
  if (desejado[id] === alvo) return;
  desejado[id] = alvo;
  trocarFolha(id, alvo === '' ? null : alvo);
}

/** Tipo do favicon pela extensão (Branding::faviconTag, AP17). */
function tipoDoIcone(url: string): string {
  const ext = url.toLowerCase().replace(/^.*\./, '');
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'ico') return 'image/x-icon';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  return 'image/png';
}

function metaOuLink(seletor: string): Element | null {
  return document.head.querySelector(seletor);
}

/** O favicon enviado (ou os ícones do app) na aba e no atalho do iPhone. */
function icones(favicon: string | null): void {
  const icon = metaOuLink('link[rel="icon"]') as HTMLLinkElement | null;
  const apple = metaOuLink('link[rel="apple-touch-icon"]') as HTMLLinkElement | null;
  const href = favicon ?? `${BASE}/icones/icon-192.png`;
  if (icon && icon.getAttribute('href') !== href) {
    icon.href = href;
    icon.type = favicon ? tipoDoIcone(favicon) : 'image/png';
    if (favicon) icon.removeAttribute('sizes');
    else icon.setAttribute('sizes', '192x192');
  }
  if (apple && apple.getAttribute('href') !== href) apple.href = href;
}

/**
 * Aplica a marca: título "<tela> — <nome>", theme-color, favicon, nome curto
 * do app instalado, modo do menu lateral e as folhas na versão em uso.
 */
export function aplicarMarca(
  fonte: FonteDaMarca,
  titulo?: string,
  folha: FolhaDaMarca = 'marca-sessao',
): void {
  const { tela } = fonte;
  document.title = titulo ? `${titulo} — ${tela.nome}` : tela.nome;
  metaOuLink('meta[name="theme-color"]')?.setAttribute('content', tela.corTema);
  metaOuLink('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', tela.nomeCurto);
  icones(tela.favicon);
  const raiz = document.documentElement;
  if (tela.modoMenu !== 'fixo') raiz.setAttribute(A.ATRIBUTOS_HTML.modoMenu, tela.modoMenu);
  else raiz.removeAttribute(A.ATRIBUTOS_HTML.modoMenu);
  garantirFolha('portal-marca', `${BASE}/${folha}.css`, tela.versao);
  garantirFolha('portal-css-livre', `${BASE}/css-livre.css`, tela.versaoCssLivre);
}

/**
 * Desliga as folhas da marca e o tema/menu guardados — a amostra da
 * Aparência aplica as próprias (folhas construídas, XA6) e não pode herdar
 * a marca em uso nem a escolha de tema desta pessoa.
 */
export function desligarFolhasDaMarca(): void {
  for (const id of ['portal-marca', 'portal-css-livre']) {
    const link = document.getElementById(id) as HTMLLinkElement | null;
    if (link) link.disabled = true;
  }
  const raiz = document.documentElement;
  raiz.removeAttribute(A.ATRIBUTOS_HTML.tema);
  raiz.removeAttribute(A.ATRIBUTOS_HTML.menu);
  raiz.removeAttribute(A.ATRIBUTOS_HTML.modoMenu);
}

/**
 * Classe do <body> por tipo de tela: o legado usa portal-body (shell) e
 * portal-bare (entrada, erros sem sessão; `is-split` na entrada lado a
 * lado); papel-corpo é a tela do papel timbrado (barra + documento, sem o
 * shell); man-publico, as páginas públicas da Manutenção (o body.bg-light de
 * qr_scan.php, anonymous_os.php e track_os.php); pdg-print-corpo, a
 * impressão do diagrama; rh-print-corpo, a impressão da ficha do RH (o
 * print.php, página solta, sem o espaço da barra do portal).
 */
export function classeDoCorpo(
  classe:
    'portal-body' | 'portal-bare' | 'papel-corpo' | 'man-publico' | 'pdg-print-corpo' | 'rh-print-corpo',
  extra: string[] = [],
): void {
  document.body.className = [classe, ...extra].join(' ');
}
