/**
 * Identidade visual — o pedaço de Core\Branding/Core\Tokens que o shell novo
 * precisa: nome, nome curto, cor do topo e as variáveis CSS do tema CLARO
 * (Branding::palette($b, false)), lidas de settings ('brand.*') como o PHP
 * lê. Assim o app novo abre com a mesma cara do antigo, e uma troca de cor
 * em Administração > Aparência vale para os dois.
 *
 * As contas de cor são cópia fiel das do PHP (conferidas pelo teste
 * diferencial test/diferencial/marca.test.ts). O tema escuro, o CSS livre do
 * administrador e as imagens (logo, fundo do login) ficam para quando a
 * tela de Aparência migrar.
 */
import { inArray, like, or, sql } from 'drizzle-orm';
import { settings, type Db } from '@unificar/db';
import type { Marca } from '@unificar/shared';
import { tabelaAusente } from './errosBanco';

export const PADROES = {
  name: '',
  short_name: '',
  primary: '#0d5c8f',
  accent: '#0f9d8f',
  topbar_style: 'gradient',
  topbar_bg: '',
  sidebar_bg: '#ffffff',
  sidebar_text: '#495057',
  body_bg: '#f4f6f9',
  font: 'system',
  radius: '8',
  density: 'normal',
  sidebar_width: '248',
  topbar_height: '56',
  font_size: '16',
  shadow: 'suave',
  sidebar_mode: 'fixo',
  success: '#198754',
  warning: '#ffc107',
  danger: '#dc3545',
  info: '#0dcaf0',
  login_card_width: '420',
} as const;

export type ValoresMarca = Record<keyof typeof PADROES, string>;

/** Chaves que uma unidade pode sobrepor (Branding::POR_UNIDADE, sem as imagens). */
const POR_UNIDADE = ['name', 'short_name', 'primary', 'accent'] as const;

const FONTES: Record<string, string> = {
  system: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  inter: "Inter, 'Segoe UI', system-ui, Roboto, Arial, sans-serif",
  roboto: "Roboto, system-ui, 'Segoe UI', Arial, sans-serif",
  opensans: "'Open Sans', system-ui, 'Segoe UI', Arial, sans-serif",
  lato: "Lato, system-ui, 'Segoe UI', Arial, sans-serif",
  nunito: "'Nunito Sans', Nunito, system-ui, 'Segoe UI', Arial, sans-serif",
  georgia: "Georgia, 'Times New Roman', serif",
};
/** Branding::fontStack(): a pilha CSS de uma chave de fonte (desconhecida = a do sistema). */
export function pilhaDeFonte(chave: string): string {
  return FONTES[chave] ?? FONTES.system!;
}
const DENSIDADES: Record<string, string> = { compact: '0.85', normal: '1', comfortable: '1.15' };
const SOMBRAS: Record<string, { card: string; topbar: string; hover: string }> = {
  nenhuma: { card: 'none', topbar: 'none', hover: '0 0 0 1px var(--portal-border)' },
  suave: {
    card: '0 1px 2px rgba(16,24,40,.04)',
    topbar: '0 1px 6px rgba(0,0,0,.18)',
    hover: '0 8px 22px rgba(16,24,40,.10)',
  },
  destacada: {
    card: '0 2px 10px rgba(16,24,40,.10)',
    topbar: '0 2px 12px rgba(0,0,0,.26)',
    hover: '0 14px 34px rgba(16,24,40,.18)',
  },
};

// ── Matemática de cor (Core\Tokens) ──────────────────────────────────────

export function ehCor(v: string): boolean {
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v.trim());
}

export function cor(v: string, reserva = ''): string {
  const t = v.trim();
  if (!ehCor(t)) return reserva;
  const m = t.toLowerCase();
  return m.length === 4 ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}` : m;
}

function rgb(hex: string): [number, number, number] {
  let h = hex.trim().replace(/^#+/, '');
  if (h.length === 3) h = h[0]! + h[0]! + h[1]! + h[1]! + h[2]! + h[2]!;
  if (h.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(h)) h = '0d5c8f';
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function trinca(hex: string): string {
  return rgb(hex).join(', ');
}

const hex2 = (n: number) => n.toString(16).padStart(2, '0');

/** Clareia (fator > 0) ou escurece (fator < 0). round() do PHP = meio para longe do zero. */
export function sombrear(hex: string, fator: number): string {
  const alvo = fator > 0 ? 255 : 0;
  const f = (c: number) => Math.round(c + (alvo - c) * Math.abs(fator));
  const [r, g, b] = rgb(hex);
  return `#${hex2(f(r))}${hex2(f(g))}${hex2(f(b))}`;
}

export function luminancia(hex: string): number {
  const f = (c: number) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgb(hex);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contraste(a: string, b: string): number {
  const la = luminancia(a);
  const lb = luminancia(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export function corDeTexto(hex: string): string {
  const fundo = luminancia(hex);
  const claro = (Math.max(fundo, 1) + 0.05) / (Math.min(fundo, 1) + 0.05);
  const escL = luminancia('#1f2937');
  const esc = (Math.max(fundo, escL) + 0.05) / (Math.min(fundo, escL) + 0.05);
  return esc > claro ? '#1f2937' : '#ffffff';
}

export function ehEscura(hex: string): boolean {
  return corDeTexto(hex) === '#ffffff';
}

/** Branding::lightenFor (passos de 8%; não confundir com o de Core\Tokens). */
export function clarearPara(hex: string, sobre: string, alvo = 4.5): string {
  const fundo = luminancia(sobre);
  const subir = ehEscura(sobre);
  let c = hex;
  for (let i = 0; i < 22; i++) {
    const l = luminancia(c);
    if ((Math.max(l, fundo) + 0.05) / (Math.min(l, fundo) + 0.05) >= alvo) return c;
    c = sombrear(c, subir ? 0.08 : -0.08);
  }
  return c;
}

/** (int) do PHP para texto: número inicial ou 0. */
function inteiroPhp(v: string): number {
  const n = Number.parseInt(v.trim(), 10);
  return Number.isNaN(n) ? 0 : n;
}

/** rawurlencode() do PHP (encodeURIComponent deixa !'()* sem escapar). */
function rawurlencode(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

// ── Topo (Branding::topbarBackground/topbarText/topbarIsDark/topbarSolidColor), tema claro ──

function baseDoTopo(b: ValoresMarca): string {
  return cor(b.topbar_bg, '') || cor(b.primary, PADROES.primary);
}

export function fundoDoTopo(b: ValoresMarca): string {
  const base = baseDoTopo(b);
  switch (b.topbar_style) {
    case 'solid':
      return base;
    case 'dark':
      return 'linear-gradient(90deg, #111827, #1f2937)';
    case 'light':
      return '#ffffff';
    default:
      return `linear-gradient(90deg, ${sombrear(base, -0.22)}, ${base})`;
  }
}

export function textoDoTopo(b: ValoresMarca): string {
  if (b.topbar_style === 'light') return '#1f2937';
  if (b.topbar_style === 'dark') return '#f8fafc';
  return corDeTexto(baseDoTopo(b));
}

export function topoEscuro(b: ValoresMarca): boolean {
  if (b.topbar_style === 'light') return false;
  if (b.topbar_style === 'dark') return true;
  return ehEscura(b.topbar_bg || b.primary);
}

export function corSolidaDoTopo(b: ValoresMarca): string {
  if (b.topbar_style === 'light') return '#ffffff';
  if (b.topbar_style === 'dark') return '#1f2937';
  const base = baseDoTopo(b);
  return b.topbar_style === 'gradient' ? sombrear(base, -0.18) : base;
}

/** Branding::palette($b, false): as variáveis do tema claro. */
export function paletaClara(b: ValoresMarca): Record<string, string> {
  const bodyBg = cor(b.body_bg, PADROES.body_bg);
  const sideBg = cor(b.sidebar_bg, PADROES.sidebar_bg);
  const primary = cor(b.primary, PADROES.primary);
  const accent = cor(b.accent, PADROES.accent);
  const sideText = cor(b.sidebar_text, PADROES.sidebar_text);
  const sideDark = ehEscura(sideBg);
  const surface = '#ffffff';
  const text = ehEscura(bodyBg) ? '#e5e7eb' : '#212529';
  const muted = '#6c757d';
  const border = 'rgba(0,0,0,.09)';
  const font = FONTES[b.font] ?? FONTES.system!;
  const scale = DENSIDADES[b.density] ?? '1';
  const shadow = SOMBRAS[b.shadow] ?? SOMBRAS.suave!;
  const radius = Math.max(0, Math.min(24, inteiroPhp(b.radius)));
  const sideW = Math.max(180, Math.min(360, inteiroPhp(b.sidebar_width)));
  const topH = Math.max(44, Math.min(88, inteiroPhp(b.topbar_height)));
  const fsize = Math.max(13, Math.min(20, inteiroPhp(b.font_size)));
  const cardW = Math.max(340, Math.min(620, inteiroPhp(b.login_card_width)));
  const radiusSm = `${Math.max(0, Math.round(radius * 0.6))}px`;

  const v: Record<string, string> = {
    '--portal-primary': primary,
    '--portal-primary-dark': sombrear(primary, -0.18),
    '--portal-primary-light': sombrear(primary, 0.35),
    '--portal-primary-soft': sombrear(primary, 0.88),
    '--portal-primary-rgb': trinca(primary),
    '--portal-on-primary': corDeTexto(primary),
    '--portal-accent': accent,
    '--portal-accent-rgb': trinca(accent),
    '--portal-on-accent': corDeTexto(accent),
    '--portal-topbar-bg': fundoDoTopo(b),
    '--portal-topbar-text': textoDoTopo(b),
    '--portal-topbar-h': `${topH}px`,
    '--portal-sidebar-bg': sideBg,
    '--portal-sidebar-text': sideText,
    '--portal-sidebar-hover': sideDark ? 'rgba(255,255,255,.08)' : sombrear(primary, 0.92),
    '--portal-sidebar-active-bg': sideDark ? 'rgba(255,255,255,.12)' : sombrear(primary, 0.88),
    '--portal-sidebar-active': sideDark ? '#ffffff' : sombrear(primary, -0.18),
    '--portal-sidebar-heading': sideDark ? 'rgba(255,255,255,.55)' : '#94a3b8',
    '--portal-sidebar-border': sideDark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.06)',
    '--portal-sidebar-w': `${sideW}px`,
    '--portal-sidebar-w-min': '64px',
    '--portal-body-bg': bodyBg,
    '--portal-surface': surface,
    '--portal-surface-2': '#f8fafc',
    '--portal-text': text,
    '--portal-muted': muted,
    '--portal-border': border,
    '--portal-radius': `${radius}px`,
    '--portal-radius-sm': radiusSm,
    '--portal-font': font,
    '--portal-font-size': `${fsize}px`,
    '--portal-density': scale,
    '--portal-shadow-card': shadow.card,
    '--portal-shadow-topbar': shadow.topbar,
    '--portal-shadow-hover': shadow.hover,
    '--portal-login-card-w': `${cardW}px`,
  };

  for (const estado of ['success', 'warning', 'danger', 'info'] as const) {
    const c = cor(b[estado], PADROES[estado]);
    v[`--portal-${estado}`] = c;
    v[`--portal-${estado}-rgb`] = trinca(c);
    v[`--portal-on-${estado}`] = corDeTexto(c);
    v[`--portal-${estado}-soft`] = sombrear(c, 0.86);
    v[`--portal-${estado}-text`] = clarearPara(c, sombrear(c, 0.86), 4.5);
    v[`--bs-${estado}`] = c;
    v[`--bs-${estado}-rgb`] = trinca(c);
  }

  const bsLight = '#f8f9fa';
  const toggler =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30">' +
    `<path stroke="${textoDoTopo(b)}" stroke-width="2"` +
    ' stroke-linecap="round" d="M4 7h22M4 15h22M4 23h22"/></svg>';
  Object.assign(v, {
    '--bs-primary': primary,
    '--bs-primary-rgb': trinca(primary),
    '--bs-secondary': muted,
    '--bs-secondary-rgb': trinca(muted),
    '--bs-light': bsLight,
    '--bs-light-rgb': trinca(bsLight),
    '--bs-dark': '#212529',
    '--bs-dark-rgb': trinca('#212529'),
    '--bs-link-color': sombrear(primary, -0.05),
    '--bs-link-hover-color': sombrear(primary, -0.25),
    '--bs-link-color-rgb': trinca(primary),
    '--bs-border-radius': `${radius}px`,
    '--bs-border-radius-sm': radiusSm,
    '--bs-border-radius-lg': `${radius + 4}px`,
    '--bs-border-color': border,
    '--bs-body-font-family': font,
    '--bs-body-font-size': `${fsize}px`,
    '--bs-body-bg': bodyBg,
    '--bs-body-color': text,
    '--bs-body-color-rgb': trinca(text),
    '--bs-emphasis-color': text,
    '--bs-secondary-color': `rgba(${trinca(text)}, .75)`,
    '--bs-tertiary-color': `rgba(${trinca(text)}, .5)`,
    '--bs-emphasis-color-rgb': trinca(text),
    '--bs-secondary-color-rgb': trinca(muted),
    '--bs-secondary-bg': '#e9ecef',
    '--bs-tertiary-bg': '#f8f9fa',
    '--bs-navbar-toggler-icon-bg': `url("data:image/svg+xml,${rawurlencode(toggler)}")`,
  });
  return v;
}

// ── Leitura de settings (Branding::all/name/shortName) ───────────────────

export async function lerValoresMarca(
  db: Db,
  hospitalId: number | null,
): Promise<{ valores: ValoresMarca; orgName: string }> {
  const linhas = await db
    .select({ k: settings.settingKey, v: settings.settingValue })
    .from(settings)
    .where(or(like(settings.settingKey, 'brand.%'), inArray(settings.settingKey, ['org_name'])));
  const mapa = new Map(linhas.map((l) => [l.k, l.v]));

  const valores = { ...PADROES } as ValoresMarca;
  for (const k of Object.keys(PADROES) as (keyof ValoresMarca)[]) {
    const salvo = mapa.get(`brand.${k}`);
    if (salvo !== null && salvo !== undefined && salvo !== '') valores[k] = salvo;
  }

  // Sobreposição por unidade: só com mais de uma unidade ativa, como o PHP.
  if (hospitalId !== null && hospitalId > 0 && (await multiUnidade(db))) {
    for (const k of POR_UNIDADE) {
      const v = mapa.get(`brand.unit.${hospitalId}.${k}`);
      if (v !== null && v !== undefined && v !== '') valores[k] = v;
    }
  }
  return { valores, orgName: (mapa.get('org_name') ?? '').trim() };
}

async function multiUnidade(db: Db): Promise<boolean> {
  try {
    const r = await db.execute(
      sql`SELECT COUNT(*) AS n FROM doc_hospitals WHERE deleted_at IS NULL AND is_active = 1`,
    );
    return Number((r as unknown as [{ n: number }[]])[0][0]?.n ?? 0) > 1;
  } catch (erro) {
    // Instalação sem o módulo Documentos: uma unidade só. Outro erro
    // (permissão negada, banco fora) sobe, em vez de mudar a marca calado.
    if (tabelaAusente(erro)) return false;
    throw erro;
  }
}

/**
 * A marca pronta para o shell. hospitalId: o da sessão (null na tela de
 * login, onde o PHP também não aplica a unidade).
 */
export async function carregarMarca(db: Db, nomeReserva: string, hospitalId: number | null): Promise<Marca> {
  const { valores, orgName } = await lerValoresMarca(db, hospitalId);
  const nome = valores.name || orgName || nomeReserva.trim() || 'Portal Corporativo';
  return {
    nome,
    nomeCurto: valores.short_name || nome,
    corPrimaria: cor(valores.primary, PADROES.primary),
    corTema: corSolidaDoTopo(valores),
    topoEscuro: topoEscuro(valores),
    variaveis: paletaClara(valores),
  };
}

/** Branding::name() — o nome que o establish do PHP grava em hospital_name. */
export async function nomeDaMarca(db: Db, nomeReserva: string, hospitalId: number | null): Promise<string> {
  const { valores, orgName } = await lerValoresMarca(db, hospitalId);
  return valores.name || orgName || nomeReserva.trim() || 'Portal Corporativo';
}
