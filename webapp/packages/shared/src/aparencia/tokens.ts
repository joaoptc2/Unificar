/**
 * O módulo único dos Tokens de aparência (docs/porte-aparencia.md §3.3,
 * AP6–AP15, AP40–AP42): a MESMA conta no servidor (marca, folhas da marca,
 * casca do e-mail, papel, cartaz, etiqueta) e na tela (selo de contraste,
 * pré-visualização, galeria). Porte de core/src/Tokens.php e da parte de
 * cor e normalização de core/src/Branding.php.
 *
 * Funções puras: nada de banco, rede ou DOM. O que o PHP lia de `settings`
 * (a herança dos tokens) chega aqui por parâmetro (`FonteDeTokens`), e os
 * dois campos de texto rico da marca (o mural e o CSS livre) chegam já com o
 * filtro injetado (`FiltrosDaMarca`): a API e a tela usam o sanitizador de
 * @unificar/documentos, que este pacote não pode importar.
 *
 * Paridade: test/aparencia-tokens.test.ts (o gabarito do test_contraste.php,
 * sem PHP) e os diferenciais aparencia-*.test.ts da API (com o PHP vivo).
 */
import { trimPhp } from '../login';
import {
  CHAVES_MARCA,
  COLUNAS_INICIO,
  DENSIDADES,
  ESTADOS,
  ESTILOS_TOPO,
  FONTES,
  FORMATOS_INICIO,
  LAYOUTS_ENTRADA,
  MODOS_MENU,
  MODOS_TEMA,
  PADROES_MARCA,
  SOMBRAS,
  TONS_MURAL,
  type ChaveMarca,
} from './catalogos';
import type { ValoresMarca } from './contratos';

// ── Utilidades do PHP ─────────────────────────────────────────────────────

/** Object.hasOwn com o tipo: "toString" ou "__proto__" nunca são chaves de catálogo. */
function temChave<T extends object>(o: T, k: string): k is Extract<keyof T, string> {
  return Object.hasOwn(o, k);
}

/** strtolower() do PHP 8.2+: só A-Z. */
function minusculasAscii(v: string): string {
  return v.replace(/[A-Z]+/g, (m) => m.toLowerCase());
}

/** mb_substr($v, 0, $n): por ponto de código, não por unidade UTF-16. */
export function cortarPontos(v: string, n: number): string {
  // caminho rápido: sem par substituto, contar unidades é contar pontos
  if (v.length <= n) return v;
  let pontos = 0;
  let i = 0;
  while (i < v.length && pontos < n) {
    const c = v.charCodeAt(i);
    i += c >= 0xd800 && c <= 0xdbff && i + 1 < v.length ? 2 : 1;
    pontos++;
  }
  return v.slice(0, i);
}

/** mb_strlen(). */
export function contarPontos(v: string): number {
  let n = 0;
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < v.length) i++;
    n++;
  }
  return n;
}

/**
 * (int) do PHP 8 sobre texto: espaços iniciais, sinal, dígitos, fração e
 * expoente opcionais ("12abc" → 12, "1e2" → 100, "abc" → 0).
 */
export function inteiroDoPhp(v: string): number {
  const m = /^[ \t\n\r\v\f]*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(v);
  if (!m?.[1]) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

/** is_numeric() do PHP 8 para texto (espaços nas duas pontas, sem hexadecimal). */
export function numericoDoPhp(v: string): boolean {
  return /^[ \t\n\r\v\f]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[ \t\n\r\v\f]*$/.test(v);
}

const preso = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

// ── Normalização (Tokens::isColor, color, int, choice, flag, text; AP6) ──

const RE_COR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** Tokens::isColor: #abc ou #aabbcc, com os espaços do trim() do PHP em volta. */
export function ehCor(valor: string): boolean {
  return RE_COR.test(trimPhp(valor));
}

/**
 * Tokens::color: #rrggbb minúsculo; inválida → a reserva (NUNCA o texto
 * original: o resultado vai para CSS).
 */
export function cor(valor: string, reserva = ''): string {
  const v = trimPhp(valor);
  if (!RE_COR.test(v)) return reserva;
  const m = minusculasAscii(v);
  return m.length === 4 ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}` : m;
}

/** Tokens::int: texto vazio ou não numérico que dá 0 → o padrão; senão preso à faixa. */
export function inteiro(valor: string | number, min: number, max: number, padrao: number): number {
  if (typeof valor === 'string' && trimPhp(valor) === '') return padrao;
  const n = typeof valor === 'number' ? Math.trunc(valor) : inteiroDoPhp(valor);
  if (n === 0 && !(typeof valor === 'number' || numericoDoPhp(valor))) return padrao;
  return preso(n, min, max);
}

/** Tokens::choice: só um valor da lista (ou das chaves do mapa), aparado. */
export function escolha(valor: string, permitidos: readonly string[] | object, padrao: string): string {
  const v = trimPhp(valor);
  const chaves = Array.isArray(permitidos) ? (permitidos as readonly string[]) : null;
  if (chaves) return chaves.includes(v) ? v : padrao;
  return temChave(permitidos, v) ? v : padrao;
}

/** Tokens::flag: "1" para 1/true/on/sim (sem diferenciar maiúsculas), senão "0". */
export function marcador(valor: unknown): '1' | '0' {
  if (typeof valor === 'string') {
    return ['1', 'true', 'on', 'sim'].includes(minusculasAscii(trimPhp(valor))) ? '1' : '0';
  }
  return valor ? '1' : '0';
}

/**
 * Tokens::text: sem etiquetas (o strip_tags do PHP, injetado: o porte fiel
 * mora em @unificar/documentos), CR/LF/TAB viram espaço, aparado, até `max`
 * pontos de código.
 */
export function textoSimples(valor: string, max: number, semEtiquetas: (v: string) => string): string {
  const v = semEtiquetas(valor).replace(/[\r\n\t]+/g, ' ');
  return cortarPontos(trimPhp(v), max);
}

// ── Matemática de cor (Tokens::rgb … isDark; AP7) ─────────────────────────

/** Tokens::rgb: texto inválido vira o azul padrão (0d5c8f), como no PHP. */
export function rgb(hex: string): [number, number, number] {
  let h = trimPhp(hex).replace(/^#+/, '');
  if (h.length === 3) h = h[0]! + h[0]! + h[1]! + h[1]! + h[2]! + h[2]!;
  if (!/^[0-9a-fA-F]{6}$/.test(h)) h = '0d5c8f';
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Tokens::rgbTriplet: "r, g, b". */
export function trinca(hex: string): string {
  return rgb(hex).join(', ');
}

const hex2 = (n: number) => n.toString(16).padStart(2, '0');

/**
 * round() do PHP para os canais: os valores são sempre positivos, onde o
 * Math.round coincide (meio para cima = meio para longe do zero); conferido
 * contra o PHP 8.3 e o 8.4 em todos os canais e fatores que a paleta usa.
 */
const arredondar = (x: number) => Math.sign(x) * Math.round(Math.abs(x));

/** Tokens::shade: clareia (fator > 0) ou escurece (fator ≤ 0) cada canal |fator| do caminho. */
export function sombrear(hex: string, fator: number): string {
  const alvo = fator > 0 ? 255 : 0;
  const f = (c: number) => arredondar(c + (alvo - c) * Math.abs(fator));
  const [r, g, b] = rgb(hex);
  return `#${hex2(f(r))}${hex2(f(g))}${hex2(f(b))}`;
}

/** Tokens::mix: p = 0 devolve a, p = 1 devolve b (p preso a [0, 1]). */
export function misturar(a: string, b: string, p: number): string {
  const q = preso(p, 0, 1);
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  return `#${hex2(arredondar(r1 + (r2 - r1) * q))}${hex2(arredondar(g1 + (g2 - g1) * q))}${hex2(arredondar(b1 + (b2 - b1) * q))}`;
}

/** Luminância relativa da WCAG 2.1 (0 escuro … 1 claro). */
export function luminancia(hex: string): number {
  const f = (c: number) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgb(hex);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** Razão de contraste da WCAG 2.1 (1:1 a 21:1). */
export function razaoDeContraste(a: string, b: string): number {
  const la = luminancia(a);
  const lb = luminancia(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Tokens::contrastColor: "#1f2937" ou "#ffffff" pela RAZÃO (o empate fica com o branco). */
export function corDeTexto(hex: string): '#1f2937' | '#ffffff' {
  const fundo = luminancia(hex);
  const claro = (Math.max(fundo, 1) + 0.05) / (Math.min(fundo, 1) + 0.05);
  const escL = luminancia('#1f2937');
  const esc = (Math.max(fundo, escL) + 0.05) / (Math.min(fundo, escL) + 0.05);
  return esc > claro ? '#1f2937' : '#ffffff';
}

/** Tokens::isDark: sobre ela o texto legível é o branco. */
export function ehEscura(hex: string): boolean {
  return corDeTexto(hex) === '#ffffff';
}

/**
 * Branding::lightenFor (AP8): passos CUMULATIVOS de 8% — para cima sobre
 * fundo escuro, para baixo sobre claro —, até 22 voltas; devolve a cor que
 * atingiu o alvo ou a última tentada. (O Tokens::lightenFor do PHP, com
 * passos de i·5% e reserva fixa, não é chamado por ninguém e não é portado.)
 */
export function clarearAteContraste(hex: string, sobre: string, alvo = 4.5): string {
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

// ── Relatório de contraste (Tokens::contrastReport e contrast.js; AP9) ────

export interface Relatorio {
  ratio: number;
  texto: string;
  aa: boolean;
  aa_large: boolean;
  aaa: boolean;
  nivel: 'ok' | 'aviso' | 'erro';
  resumo: 'AAA' | 'AA' | 'AA só em texto grande' | 'não legível';
}

/**
 * Tokens::contrastReport: frente inválida → #000000, fundo inválido →
 * #ffffff; ratio com 2 casas; texto com 1 casa e vírgula ("4,5:1"). O
 * arredondamento é o do contrast.js (o selo da tela), que o
 * scripts/test_contraste.php conferia contra o PHP com tolerância de 0,011
 * na razão e igualdade de texto, nível e resumo — a mesma régua do teste
 * deste módulo.
 */
export function relatorioDeContraste(frente: string, fundo: string): Relatorio {
  const r = razaoDeContraste(cor(frente, '#000000'), cor(fundo, '#ffffff'));
  const aa = r >= 4.5;
  const aaGrande = r >= 3.0;
  const aaa = r >= 7.0;
  const nivel = aa ? 'ok' : aaGrande ? 'aviso' : 'erro';
  return {
    ratio: Math.round(r * 100) / 100,
    texto: `${r.toFixed(1).replace('.', ',')}:1`,
    aa,
    aa_large: aaGrande,
    aaa,
    nivel,
    resumo:
      nivel === 'ok' ? (aaa ? 'AAA' : 'AA') : nivel === 'aviso' ? 'AA só em texto grande' : 'não legível',
  };
}

/**
 * A cor como o contrast.js a lê no selo (`rgb`): String.prototype.trim (que
 * também tira o espaço sem quebra, U+00A0) e UM "#" só — "##abc" é inválido,
 * como lá (revisão 1, fid1-07; o `rgb` deste módulo segue o Tokens do PHP:
 * tira vários "#" e só os espaços do trim do PHP). Inválida: null.
 */
export function corDoSelo(valor: string): string | null {
  const h = valor.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(h)) return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(h)) return `#${h}`.toLowerCase();
  return null;
}

/** O azul que o `rgb` do contrast.js usa no lugar de uma cor inválida. */
const AZUL_DO_SELO = '#0d5c8f';

/**
 * O selo da tela (contrast.js, `avaliar`): a mesma conta e o mesmo texto do
 * relatório, mas SEM a reserva do contrastReport — como no JavaScript do
 * PHP, uma cor inválida (enquanto a pessoa digita "#12") vale o azul padrão
 * do `rgb` (0d5c8f), e não o preto/branco do servidor; e a cor é lida como
 * lá (corDoSelo).
 */
export function relatorioDoSelo(frente: string, fundo: string): Relatorio {
  const r = razaoDeContraste(corDoSelo(frente) ?? AZUL_DO_SELO, corDoSelo(fundo) ?? AZUL_DO_SELO);
  const aa = r >= 4.5;
  const aaGrande = r >= 3.0;
  const aaa = r >= 7.0;
  const nivel = aa ? 'ok' : aaGrande ? 'aviso' : 'erro';
  return {
    ratio: Math.round(r * 100) / 100,
    texto: `${r.toFixed(1).replace('.', ',')}:1`,
    aa,
    aa_large: aaGrande,
    aaa,
    nivel,
    resumo:
      nivel === 'ok' ? (aaa ? 'AAA' : 'AA') : nivel === 'aviso' ? 'AA só em texto grande' : 'não legível',
  };
}

// ── Herança (Tokens::HERANCA, resolve, brand, printPalette; AP10, AP11) ──

/** De onde cada escopo herda quando o próprio valor está vazio (o caminho termina na marca). */
export const HERANCA = { mail: 'brand', print: 'brand', birthday: 'print', label: 'print' } as const;
export type EscopoDeToken = keyof typeof HERANCA;

/**
 * O que a herança lê: os valores da marca em uso (Branding::all, com as
 * imagens e a sobreposição da unidade que couber) e as chaves soltas de
 * `settings` (`print.<chave>` para o cartaz e a etiqueta). A API lê do banco
 * antes de chamar; a tela passa o que já tem.
 */
export interface FonteDeTokens {
  valores: ValoresMarca;
  /** Settings::get (nulo ou ausente → undefined). */
  lerSetting(chave: string): string | undefined;
}

/** Branding::fontStack: a pilha da chave de fonte (desconhecida → a do sistema). */
export function pilhaDeFonte(chave: string): string {
  return temChave(FONTES, chave) ? FONTES[chave].pilha : FONTES.system.pilha;
}

/** Tokens::brand: a raiz da herança. Valores como gravados (sem normalizar), como no PHP. */
export function tokenDaMarca(chave: string, valores: ValoresMarca): string {
  switch (chave) {
    case 'primary':
      return valores.primary;
    case 'accent':
      return valores.accent;
    case 'text':
      return '#212529';
    case 'surface':
      return '#ffffff';
    case 'body_bg':
      return valores.body_bg;
    case 'font':
      return pilhaDeFonte(valores.font);
    case 'radius':
      return valores.radius;
    default:
      return temChave(valores, chave) ? valores[chave] : '';
  }
}

/**
 * Tokens::resolve: o próprio valor aparado, se não vazio; senão sobe a
 * cadeia — `mail` e `print` vão DIRETO à marca (as chaves mail.* e print.*
 * não são lidas por esta subida); `birthday` e `label` leem `print.<chave>`
 * antes da marca. Teto de 5 voltas, como no PHP.
 */
export function resolverToken(escopo: string, chave: string, proprio: string, fonte: FonteDeTokens): string {
  const v = trimPhp(proprio);
  if (v !== '') return v;
  let atual = escopo;
  for (let i = 0; i < 5; i++) {
    const pai: string = temChave(HERANCA, atual) ? HERANCA[atual] : 'brand';
    if (pai === 'brand') return tokenDaMarca(chave, fonte.valores);
    const herdado = trimPhp(fonte.lerSetting(`${pai}.${chave}`) ?? '');
    if (herdado !== '') return herdado;
    atual = pai;
  }
  return tokenDaMarca(chave, fonte.valores);
}

export interface PaletaDeImpressao {
  primary: string;
  on_primary: string;
  text: string;
  muted: string;
  border: string;
  surface: string;
  font: string;
}

/**
 * Tokens::printPalette: `primary` e `text` do override (normalizados) ou
 * herdados de `print` (a reserva entra como está gravada, sem normalizar);
 * `surface` do override ou #ffffff; `muted`/`border` misturados do texto com
 * a superfície; `font` do override (como veio) ou herdada.
 */
export function paletaDeImpressao(
  override: Partial<Record<'primary' | 'text' | 'surface' | 'font', string>>,
  fonte: FonteDeTokens,
): PaletaDeImpressao {
  const primary = cor(override.primary ?? '', resolverToken('print', 'primary', '', fonte));
  const text = cor(override.text ?? '', resolverToken('print', 'text', '', fonte));
  const surface = cor(override.surface ?? '', '#ffffff');
  return {
    primary,
    on_primary: corDeTexto(primary),
    text,
    muted: misturar(text, surface, 0.45),
    border: misturar(text, surface, 0.85),
    surface,
    font: override.font ?? resolverToken('print', 'font', '', fonte),
  };
}

// ── Cores que seguem a primária (revisão 2, fid2-01 e web2-02; XA36) ──────

/**
 * As duas cores que, vazias, seguem a primária: "Cor do topo" (o topo usa a
 * primária) e "Cor primária no escuro" (o escuro clareia a primária só o
 * quanto for preciso).
 */
export const CORES_QUE_SEGUEM_A_PRIMARIA = ['topbar_bg', 'dark_primary'] as const;

/**
 * A cor de `topbar_bg` ou `dark_primary` igual à primária vale o mesmo que
 * vazia (devolve ''): no PHP a tela mostrava o campo vazio com a primária e
 * o "Salvar" a gravava — depois do primeiro salvar, o escuro não clareava
 * mais a primária (links a 3,14:1 sobre #0f172a, aba ativa a 2,5:1) e o topo
 * deixava de acompanhar a troca da primária. Toda instalação que já salvou a
 * Aparência no PHP tem as duas gravadas assim; por isso a regra vale na
 * leitura (paleta), na tela e na gravação. Divergência XA36 (defeito do PHP
 * PDA27).
 */
export function corPropria(valor: string, primaria: string): string {
  const c = cor(valor, '');
  return c !== '' && c === cor(primaria, PADROES_MARCA.primary) ? '' : valor;
}

// ── Topo (Branding::topbar*; AP15) ────────────────────────────────────────

type ValoresDaPaleta = Pick<ValoresMarca, ChaveMarca>;

function estiloDoTopo(b: ValoresDaPaleta, escuro: boolean): string {
  const estilo = b.topbar_style;
  return escuro && estilo === 'light' ? 'dark' : estilo;
}

function baseDoTopo(b: ValoresDaPaleta, escuro: boolean): string {
  const base = cor(b.topbar_bg, '') || cor(b.primary, PADROES_MARCA.primary);
  return escuro ? sombrear(base, -0.1) : base;
}

/** Branding::topbarBackground: no escuro, o estilo "claro" vira o escuro e a base escurece 10%. */
export function fundoDoTopo(b: ValoresDaPaleta, escuro = false): string {
  const base = baseDoTopo(b, escuro);
  switch (estiloDoTopo(b, escuro)) {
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

/** Branding::topbarText (a base sem o escurecimento do escuro, como no PHP). */
export function textoDoTopo(b: ValoresDaPaleta, escuro = false): string {
  switch (estiloDoTopo(b, escuro)) {
    case 'light':
      return '#1f2937';
    case 'dark':
      return '#f8fafc';
    default:
      return corDeTexto(cor(b.topbar_bg, '') || cor(b.primary, PADROES_MARCA.primary));
  }
}

/** Branding::topbarIsDark: light → falso, dark → verdadeiro, senão a cor gravada (sem normalizar). */
export function topoEscuro(b: ValoresDaPaleta): boolean {
  if (b.topbar_style === 'light') return false;
  if (b.topbar_style === 'dark') return true;
  return ehEscura(b.topbar_bg || b.primary);
}

/** Branding::topbarSolidColor: a cor sólida do topo (theme-color). */
export function corSolidaDoTopo(b: ValoresDaPaleta): string {
  if (b.topbar_style === 'light') return '#ffffff';
  if (b.topbar_style === 'dark') return '#1f2937';
  const base = cor(b.topbar_bg, '') || cor(b.primary, PADROES_MARCA.primary);
  return b.topbar_style === 'gradient' ? sombrear(base, -0.18) : base;
}

// ── Paleta e folha da marca (Branding::palette, cssVariables; AP13, AP14) ─

/** rawurlencode() do PHP (o encodeURIComponent deixa !'()* sem escapar). */
function rawurlencode(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

/**
 * Branding::palette($b, $escuro): as variáveis --portal-* e --bs-* na ordem
 * do PHP (a ordem importa: o texto da folha é comparado byte a byte).
 */
export function paleta(b: ValoresDaPaleta, escuro: boolean): Record<string, string> {
  const P = PADROES_MARCA;
  const bodyBg = escuro ? cor(b.dark_body_bg, P.dark_body_bg) : cor(b.body_bg, P.body_bg);
  const sideBg = escuro ? cor(b.dark_sidebar_bg, P.dark_sidebar_bg) : cor(b.sidebar_bg, P.sidebar_bg);

  let primary = cor(b.primary, P.primary);
  if (escuro) {
    // XA36: a primária no escuro igual à primária vale como vazia (clareia).
    const escolhida = cor(corPropria(b.dark_primary, primary), '');
    primary = escolhida !== '' ? escolhida : clarearAteContraste(primary, bodyBg);
  }
  let accent = cor(b.accent, P.accent);
  if (escuro) accent = clarearAteContraste(accent, bodyBg);

  const sideText = escuro ? '#cbd5e1' : cor(b.sidebar_text, P.sidebar_text);
  const sideDark = ehEscura(sideBg);
  const surface = escuro ? sombrear(bodyBg, 0.1) : '#ffffff';
  const text = ehEscura(bodyBg) ? '#e5e7eb' : '#212529';
  const muted = escuro ? '#9aa4b2' : '#6c757d';
  const border = escuro ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.09)';

  const font = pilhaDeFonte(b.font);
  const scale = temChave(DENSIDADES, b.density) ? DENSIDADES[b.density].escala : '1';
  const shadow = temChave(SOMBRAS, b.shadow) ? SOMBRAS[b.shadow] : SOMBRAS.suave;
  const radius = preso(inteiroDoPhp(b.radius), 0, 24);
  const sideW = preso(inteiroDoPhp(b.sidebar_width), 180, 360);
  const topH = preso(inteiroDoPhp(b.topbar_height), 44, 88);
  const fsize = preso(inteiroDoPhp(b.font_size), 13, 20);
  const cardW = preso(inteiroDoPhp(b.login_card_width), 340, 620);
  const radiusSm = `${Math.max(0, arredondar(radius * 0.6))}px`;

  const v: Record<string, string> = {
    '--portal-primary': primary,
    '--portal-primary-dark': sombrear(primary, escuro ? 0.18 : -0.18),
    '--portal-primary-light': sombrear(primary, escuro ? -0.25 : 0.35),
    '--portal-primary-soft': escuro ? `rgba(${trinca(primary)},.16)` : sombrear(primary, 0.88),
    '--portal-primary-rgb': trinca(primary),
    '--portal-on-primary': corDeTexto(primary),
    '--portal-accent': accent,
    '--portal-accent-rgb': trinca(accent),
    '--portal-on-accent': corDeTexto(accent),
    '--portal-topbar-bg': fundoDoTopo(b, escuro),
    '--portal-topbar-text': textoDoTopo(b, escuro),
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
    '--portal-surface-2': escuro ? sombrear(bodyBg, 0.18) : '#f8fafc',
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

  for (const estado of Object.keys(ESTADOS) as (keyof typeof ESTADOS)[]) {
    let c = cor(b[estado], P[estado]);
    if (escuro) c = clarearAteContraste(c, bodyBg, 4.0);
    v[`--portal-${estado}`] = c;
    v[`--portal-${estado}-rgb`] = trinca(c);
    v[`--portal-on-${estado}`] = corDeTexto(c);
    v[`--portal-${estado}-soft`] = escuro ? `rgba(${trinca(c)},.18)` : sombrear(c, 0.86);
    v[`--portal-${estado}-text`] = clarearAteContraste(c, escuro ? bodyBg : sombrear(c, 0.86), 4.5);
    v[`--bs-${estado}`] = c;
    v[`--bs-${estado}-rgb`] = trinca(c);
  }

  const bsLight = escuro ? sombrear(bodyBg, 0.22) : '#f8f9fa';
  const bsDark = escuro ? '#e5e7eb' : '#212529';
  const toggler =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30">' +
    `<path stroke="${textoDoTopo(b, escuro)}" stroke-width="2"` +
    ' stroke-linecap="round" d="M4 7h22M4 15h22M4 23h22"/></svg>';
  Object.assign(v, {
    '--bs-primary': primary,
    '--bs-primary-rgb': trinca(primary),
    '--bs-secondary': muted,
    '--bs-secondary-rgb': trinca(muted),
    '--bs-light': bsLight,
    '--bs-light-rgb': trinca(bsLight),
    '--bs-dark': bsDark,
    '--bs-dark-rgb': trinca(bsDark),
    '--bs-link-color': sombrear(primary, escuro ? 0.1 : -0.05),
    '--bs-link-hover-color': sombrear(primary, escuro ? 0.3 : -0.25),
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
    '--bs-secondary-bg': escuro ? sombrear(bodyBg, 0.14) : '#e9ecef',
    '--bs-tertiary-bg': escuro ? sombrear(bodyBg, 0.1) : '#f8f9fa',
    '--bs-navbar-toggler-icon-bg': `url("data:image/svg+xml,${rawurlencode(toggler)}")`,
  });
  return v;
}

/** Branding::paletteCss: uma variável por linha, "    --nome: valor;". */
function linhasDaPaleta(vars: Record<string, string>): string {
  let css = '';
  for (const [k, valor] of Object.entries(vars)) css += `    ${k}: ${valor};\n`;
  return css;
}

/**
 * Só endereço de imagem que o próprio app gravou (pasta, nome sorteado):
 * nada que feche o url('…') nem que leve a outra origem por esquema estranho.
 */
const URL_DE_FUNDO = /^(?:https?:\/\/[A-Za-z0-9.:-]+)?\/?[A-Za-z0-9/_.-]+$/;

/**
 * Branding::cssVariables sem o <style> em volta (XA5: a folha é um arquivo
 * servido pelo app): `:root` com a paleta do modo (escura em "escuro", senão
 * a clara); em "auto", o @media do aparelho que não vence a escolha
 * "claro"; com o alternador ligado OU em "auto", as duas regras do atributo
 * (escuro, depois claro); e o fundo da entrada, quando houver. `fundoUrl` é o
 * endereço já resolvido do `login_bg` gravado (no PHP vem do salvo, mesmo na
 * pré-visualização); endereço fora do formato do app é omitido.
 */
export function cssDaMarca(b: ValoresDaPaleta, fundoUrl: string | null = null): string {
  const modo = b.theme_mode;
  const claro = linhasDaPaleta(paleta(b, false));
  const escuro = linhasDaPaleta(paleta(b, true));
  let css = `:root{\n${modo === 'escuro' ? escuro : claro}}\n`;
  if (modo === 'auto') {
    css +=
      '@media (prefers-color-scheme: dark){\n' +
      `  :root:not([data-portal-theme="claro"]){\n${escuro}  }\n}\n`;
  }
  if (b.theme_toggle === '1' || modo === 'auto') {
    css += `:root[data-portal-theme="escuro"]{\n${escuro}}\n`;
    css += `:root[data-portal-theme="claro"]{\n${claro}}\n`;
  }
  if (fundoUrl && URL_DE_FUNDO.test(fundoUrl) && !fundoUrl.includes('..')) {
    css +=
      'body.portal-bare{background-image:linear-gradient(rgba(0,0,0,.45),rgba(0,0,0,.45)),' +
      `url('${fundoUrl}');background-size:cover;background-position:center;}\n`;
  }
  return css;
}

/** A variável da folha da marca com a paleta que está valendo ("claro" ou "escuro"). */
export const VARIAVEL_DO_ESQUEMA = '--portal-esquema';

/**
 * O texto que contrasta com um fundo, nas duas cores de texto da paleta: o
 * claro do tema escuro (#e5e7eb) sobre fundo escuro, o escuro (#212529)
 * sobre fundo claro — a mesma escolha que a paleta faz pelo fundo da página.
 */
export function textoSobre(fundo: string): '#e5e7eb' | '#212529' {
  return ehEscura(fundo) ? '#e5e7eb' : '#212529';
}

/**
 * O texto para onde o título do menu lateral puxa (`--portal-texto-menu`):
 * o "Texto do menu lateral" da paleta (como na revisão 1) quando ele
 * contrasta com o fundo do menu, senão o texto que contrasta com o fundo.
 */
function textoDoMenu(p: Record<string, string>): string {
  const fundo = p['--portal-sidebar-bg']!;
  return razaoDeContraste(p['--portal-sidebar-text']!, fundo) >= 4.5
    ? 'var(--portal-sidebar-text)'
    : textoSobre(fundo);
}

/**
 * O bloco do app que acompanha o cssDaMarca (revisão 2, web2-01): o texto
 * dos alertas, com a MESMA troca de paleta (o modo, o @media do "auto" e as
 * regras do atributo do alternador). Na paleta escura
 * `--portal-alerta-texto` é o texto do tema — o fundo suave do alerta é
 * translúcido sobre o cartão escuro, e o `--portal-<estado>-text`
 * (calculado contra o fundo da página) ficava um pouco abaixo de 4,5:1 —;
 * na clara ela fica sem valor e vale o `--bs-alert-color` (o
 * `--portal-<estado>-text`, calculado contra o próprio fundo suave, como no
 * PHP), e o alerta da primária usa `--portal-alerta-primaria`, a primária
 * escurecida até 4,5:1 sobre o fundo suave dela. Antes a camada de
 * contraste usava o texto do tema nos dois casos, e com fundo escuro no modo
 * claro (o tema pronto "Grafite") o texto claro caía sobre o fundo suave
 * claro: 1,01 a 1,15:1 em todo aviso de tela. Fora do bloco de variáveis do
 * PHP (que continua byte a byte o do cssVariables).
 *
 * Revisão "correção das correções" (web2-01 e web1-07), no mesmo bloco:
 *  - `--portal-esquema`: "claro" ou "escuro", a paleta que está valendo — o
 *    alternador do tema lê esta variável (tema.ts), não a cor pintada: com
 *    fundo escuro no modo claro (o Grafite), a paleta é a clara;
 *  - `--portal-texto-superficie`: o texto da camada de contraste do app
 *    (portal.css) dentro das superfícies (cartão, janela, painel). Na paleta
 *    escura é o texto do tema; na clara, o texto que contrasta com a
 *    superfície (`--portal-surface`, branca) — com o Grafite, o texto do tema
 *    é o claro (escolhido pelo fundo da página) e caía sobre os cartões
 *    brancos: código, texto apagado e botões contornados abaixo de 4,5:1;
 *  - `--portal-link-superficie`: a cor de link da camada (o link-botão)
 *    dentro das superfícies: na clara, o link da paleta escurecido até
 *    4,5:1 sobre a superfície (com a primária padrão ele já passa e não
 *    muda; com uma primária clara, como o #60a5fa, ficava a 4,49:1 depois
 *    da mistura); na escura, o link da paleta;
 *  - `--portal-texto-menu`: o texto para onde o título do menu lateral puxa:
 *    o "Texto do menu lateral" quando ele contrasta (4,5:1) com o fundo do
 *    menu, senão o texto que contrasta com esse fundo (com o menu escuro e o
 *    texto padrão, escuro, o título ficava a 3,2:1).
 */
export function cssDoAppDaMarca(b: ValoresDaPaleta): string {
  const modo = b.theme_mode;
  const primaria = cor(b.primary, PADROES_MARCA.primary);
  const pClara = paleta(b, false);
  const pEscura = paleta(b, true);
  const escuro =
    '    --portal-alerta-texto: var(--portal-text);\n' +
    '    --portal-esquema: escuro;\n' +
    '    --portal-texto-superficie: var(--portal-text);\n' +
    '    --portal-link-superficie: var(--bs-link-color);\n' +
    `    --portal-texto-menu: ${textoDoMenu(pEscura)};\n`;
  const claro =
    '    --portal-alerta-texto: initial;\n' +
    `    --portal-alerta-primaria: ${clarearAteContraste(primaria, sombrear(primaria, 0.88), 4.5)};\n` +
    '    --portal-esquema: claro;\n' +
    `    --portal-texto-superficie: ${textoSobre(pClara['--portal-surface']!)};\n` +
    `    --portal-link-superficie: ${clarearAteContraste(pClara['--bs-link-color']!, pClara['--portal-surface']!, 4.5)};\n` +
    `    --portal-texto-menu: ${textoDoMenu(pClara)};\n`;
  let css = `:root{\n${modo === 'escuro' ? escuro : claro}}\n`;
  if (modo === 'auto') {
    css +=
      '@media (prefers-color-scheme: dark){\n' +
      `  :root:not([data-portal-theme="claro"]){\n${escuro}  }\n}\n`;
  }
  if (b.theme_toggle === '1' || modo === 'auto') {
    css += `:root[data-portal-theme="escuro"]{\n${escuro}}\n`;
    css += `:root[data-portal-theme="claro"]{\n${claro}}\n`;
  }
  return css;
}

// ── Validação campo a campo (Branding::normalizeField/normalizeAll; AP40–AP42) ──

/**
 * Os dois filtros de texto rico (o HtmlSanitizer::clean do mural e o
 * CssSanitizer::clean do CSS livre): o porte fiel é o de @unificar/documentos
 * (`sanitizarHtml`, `sanitizarCss`), injetado por quem chama.
 */
export interface FiltrosDaMarca {
  html(v: string): string;
  css(v: string): string;
}

const CAMPOS_DE_COR = new Set<string>([
  'primary',
  'accent',
  'sidebar_bg',
  'sidebar_text',
  'body_bg',
  'topbar_bg',
  'success',
  'warning',
  'danger',
  'info',
  'dark_body_bg',
  'dark_sidebar_bg',
  'dark_primary',
]);

/** O catálogo de cada campo de lista (a chave do mapa é o valor aceito; Branding::normalizeField). */
const LISTAS: Partial<Record<ChaveMarca, object>> = {
  topbar_style: ESTILOS_TOPO,
  font: FONTES,
  density: DENSIDADES,
  shadow: SOMBRAS,
  sidebar_mode: MODOS_MENU,
  theme_mode: MODOS_TEMA,
  login_layout: LAYOUTS_ENTRADA,
  home_layout: FORMATOS_INICIO,
  home_columns: COLUNAS_INICIO,
  home_message_tone: TONS_MURAL,
};

/**
 * Branding::cortaCss: até `limite` pontos de código; passando, corta e recua
 * até o último "}" dentro do corte (sem "}", fica o corte).
 */
export function cortarCss(css: string, limite: number): string {
  if (contarPontos(css) <= limite) return css;
  const corte = cortarPontos(css, limite);
  const ultima = corte.lastIndexOf('}');
  return ultima >= 0 ? corte.slice(0, ultima + 1) : corte;
}

/**
 * Branding::normalizeField: a ÚNICA fronteira de validação da marca. Tudo
 * aparado antes; cores vazias → "" (= NULL, o padrão), válidas → minúsculas
 * SEM expandir (#abc continua #abc), inválidas → o atual (ou o padrão);
 * listas fora do catálogo → o atual; marcadores "1" só para "1"; números
 * pelo (int) do PHP presos à faixa; textos cortados; mural e CSS filtrados;
 * imagens nunca vêm do formulário (fica o atual); outra chave até 500.
 */
export function normalizarCampo(
  chave: string,
  bruto: string,
  atual: string,
  filtros: FiltrosDaMarca,
): string {
  const raw = trimPhp(bruto);
  const at = atual !== '' ? atual : temChave(PADROES_MARCA, chave) ? PADROES_MARCA[chave] : '';
  if (CAMPOS_DE_COR.has(chave)) return raw === '' ? '' : ehCor(raw) ? minusculasAscii(raw) : at;
  const lista = temChave(LISTAS, chave) ? LISTAS[chave] : undefined;
  if (lista) return temChave(lista, raw) ? raw : at;
  switch (chave) {
    case 'theme_toggle':
    case 'home_greeting':
    case 'home_show_desc':
    case 'home_show_icons':
      return raw === '1' ? '1' : '0';
    case 'radius':
      return String(preso(inteiroDoPhp(raw), 0, 24));
    case 'sidebar_width':
      return String(preso(inteiroDoPhp(raw), 180, 360));
    case 'topbar_height':
      return String(preso(inteiroDoPhp(raw), 44, 88));
    case 'font_size':
      return String(preso(inteiroDoPhp(raw) || 16, 13, 20));
    case 'login_card_width':
      return String(preso(inteiroDoPhp(raw) || 420, 340, 620));
    case 'name':
    case 'short_name':
    case 'home_title':
      return cortarPontos(raw, 120);
    case 'login_message':
      return cortarPontos(raw, 300);
    case 'login_footer':
      return cortarPontos(raw, 400);
    case 'home_subtitle':
      return cortarPontos(raw, 200);
    case 'home_message':
      return filtros.html(cortarPontos(raw, 4000));
    case 'custom_css':
      return filtros.css(cortarCss(raw, 16384));
    case 'logo':
    case 'logo_light':
    case 'favicon':
    case 'login_bg':
      return at;
    default:
      return cortarPontos(raw, 500);
  }
}

/**
 * Branding::normalizeAll (a pré-visualização, AP42): o conjunto inteiro a
 * partir dos PADRÕES, cada chave presente normalizada contra o padrão (não
 * contra o gravado); resultado vazio → o padrão; as imagens vêm do gravado.
 */
export function normalizarTudo(
  entrada: Readonly<Record<string, string>>,
  imagensGravadas: Readonly<Pick<ValoresMarca, 'logo' | 'logo_light' | 'favicon' | 'login_bg'>>,
  filtros: FiltrosDaMarca,
): ValoresMarca {
  const out = { ...PADROES_MARCA } as ValoresMarca;
  for (const k of CHAVES_MARCA) {
    if (!Object.hasOwn(entrada, k)) continue;
    const v = normalizarCampo(k, entrada[k]!, PADROES_MARCA[k], filtros);
    out[k] = v === '' ? PADROES_MARCA[k] : v;
  }
  out.logo = imagensGravadas.logo;
  out.logo_light = imagensGravadas.logo_light;
  out.favicon = imagensGravadas.favicon;
  out.login_bg = imagensGravadas.login_bg;
  return out;
}
