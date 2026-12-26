/**
 * Aniversariantes do RH (RH13; docs/porte-rh-parte-c.md RHC78–RHC82,
 * XR222, XR229, DR212): a lista do mês, o cartaz A4 (H/BirthdayPoster.php:
 * modo visual e avançado, os marcadores, a tabela {{lista}}, o filtro de CSS)
 * e o passo `aniversarios` da rh-rotina (o check_birthdays.php), que escreve
 * só ids e contagens.
 */
import { readFile, stat } from 'node:fs/promises';
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { escaparHtml, sanitizarHtml, semTagsPhp, type LayoutDocumento } from '@unificar/documentos';
import { Aparencia, RH, trimPhp } from '@unificar/shared';
import { PERFIL_RH, caminhoDoToken, mimeReal, type RaizesDeArquivo } from '../../nucleo/arquivos';
import { lerValoresMarca } from '../../nucleo/aparencia/marca';
import { decodificarEntidadesPhp } from '../../nucleo/email/mensagem';
import { notificar } from '../../nucleo/notificacoes';
import { Permissoes } from '../../nucleo/permissoes';
import { gravarConfiguracao, lerConfiguracao, lerConfiguracoesComPrefixo } from '../../nucleo/settings';
import { hoje, linhas } from './comum';
import { avisoCortado } from './parteC';

const P = RH.PREFIXO_SETTINGS_CARTAZ;
const VD = RH.PADROES_VISUAIS_CARTAZ;

export const MENSAGENS_ANIVERSARIOS = {
  salvo: 'Layout do cartaz de aniversariantes salvo.',
  avancado: 'HTML e CSS gerados a partir do visual. Agora o cartaz usa o modo avançado.',
  restaurado: 'Opções visuais restauradas.',
  vazio: 'Nenhum aniversariante neste mês.',
  tituloAviso: 'Aniversariante(s) do dia!',
} as const;

/** A configuração efetiva (BirthdayPoster::settings + visual). */
export interface ConfigCartaz extends RH.VisualCartaz {
  mode: 'visual' | 'avancado';
  layout_id: number;
  title: string;
  intro_html: string;
  item_html: string;
  css: string;
  show_photo: boolean;
  order: 'day' | 'name';
}

/** (int) do PHP sobre texto: o prefixo numérico, senão 0. */
function intPhp(v: string): number {
  const m = /^\s*[+-]?\d+/.exec(v);
  return m ? Number.parseInt(m[0], 10) : 0;
}

export function introPadrao(): string {
  return (
    '<p class="bd-intro">Parabéns a todos os colaboradores que celebram mais um ano de vida em {{mes}} de {{ano}}. ' +
    'Que este novo ciclo seja repleto de saúde, alegria e conquistas! 🎉</p>'
  );
}

export function itemPadrao(): string {
  return (
    '<div class="bd-grid">\n' +
    '{{#cada}}\n' +
    '  <div class="bd-card">\n' +
    '    <div class="bd-day">🎂 <span>{{dia}}</span></div>\n' +
    '    {{foto}}\n' +
    '    <div class="bd-name">{{nome}}</div>\n' +
    '    <div class="bd-meta">{{cargo}}</div>\n' +
    '    <div class="bd-meta bd-dept">{{departamento}}</div>\n' +
    '  </div>\n' +
    '{{/cada}}\n' +
    '</div>'
  );
}

export function cssPadrao(marca: string): string {
  const sobre = Aparencia.corDeTexto(marca);
  return (
    `.bd-title { text-align:center; color:${marca}; font-size:22pt; margin:0 0 4mm; }\n` +
    '.bd-intro { text-align:center; color:#444; margin:0 0 6mm; }\n' +
    '.bd-grid { display:flex; flex-wrap:wrap; gap:4mm; justify-content:center; }\n' +
    '.bd-card { width:52mm; border:1px solid #e3e8ee; border-radius:4mm; padding:4mm 3mm; text-align:center;\n' +
    '  background:#fbfcfe; break-inside:avoid; page-break-inside:avoid; }\n' +
    '.bd-day { font-size:14pt; font-weight:bold; color:#d63384; }\n' +
    '.bd-day span { display:inline-block; min-width:9mm; }\n' +
    '.bd-photo { width:26mm; height:26mm; border-radius:50%; object-fit:cover; margin:2mm auto; display:block; border:2px solid #fff; box-shadow:0 0 0 1px #dfe5ec; }\n' +
    '.bd-name { font-weight:bold; font-size:11pt; margin-top:1mm; }\n' +
    '.bd-meta { font-size:8.5pt; color:#666; }\n' +
    `.bd-dept { color:${marca}; }\n` +
    '.bd-table { width:100%; border-collapse:collapse; }\n' +
    `.bd-table th { background:${marca}; color:${sobre}; text-align:left; padding:2mm; font-size:9.5pt; }\n` +
    '.bd-table td { padding:1.5mm 2mm; border-bottom:1px solid #e3e8ee; font-size:9.5pt; }\n' +
    '.bd-empty { text-align:center; color:#888; padding:10mm 0; }'
  );
}

/**
 * BirthdayPoster::sanitizeCss: str_replace (com caixa) de </style e <script,
 * depois expression(, @import e javascript: sem caixa, e o trim. O filtro de
 * CSS do papel (sanitizarCssDoLayout) passa por cima no render.
 */
export function sanitizarCssDoCartaz(css: string): string {
  const semTags = css.split('</style').join('').split('<script').join('');
  return trimPhp(semTags.replace(/expression\s*\(|@import|javascript:/gi, ''));
}

/** A marca e o print.primary (a cor do cartaz herda a da impressão, depois a da marca). */
async function fonteDeTokens(db: Db): Promise<Aparencia.FonteDeTokens> {
  const { valores } = await lerValoresMarca(db, null);
  const impressao = await lerConfiguracao(db, 'print.primary');
  return { valores, lerSetting: (k) => (k === 'print.primary' ? impressao : undefined) };
}

/** BirthdayPoster::settings: os gravados com os padrões e as faixas. */
export async function lerConfigCartaz(db: Db): Promise<ConfigCartaz> {
  const g = await lerConfiguracoesComPrefixo(db, P);
  const get = (k: string, d: string) => g.get(P + k) ?? d;
  const bool = (k: keyof typeof VD) => get(k, VD[k] ? '1' : '0') === '1';
  const { valores } = await lerValoresMarca(db, null);
  const modelo = get('model', VD.model);
  const forma = get('photo_shape', VD.photo_shape);
  const s: ConfigCartaz = {
    mode: get('mode', 'visual') === 'avancado' ? 'avancado' : 'visual',
    layout_id: intPhp(get('layout_id', '0')),
    title: get('title', 'Aniversariantes de {{mes}}'),
    intro_html: get('intro_html', introPadrao()),
    item_html: get('item_html', itemPadrao()),
    css: get('css', cssPadrao(valores.primary)),
    show_photo: get('show_photo', '1') === '1',
    order: get('order', 'day') === 'name' ? 'name' : 'day',
    model: (modelo in RH.MODELOS_CARTAZ ? modelo : VD.model) as RH.ModeloCartaz,
    columns: Math.max(1, Math.min(4, intPhp(get('columns', String(VD.columns))))),
    accent: Aparencia.cor(get('accent', VD.accent), ''),
    card_bg: Aparencia.cor(get('card_bg', VD.card_bg), VD.card_bg),
    text_color: Aparencia.cor(get('text_color', VD.text_color), VD.text_color),
    border: bool('border'),
    title_size: Math.max(8, Math.min(48, intPhp(get('title_size', String(VD.title_size))))),
    font_size: Math.max(6, Math.min(24, intPhp(get('font_size', String(VD.font_size))))),
    photo_shape: (forma in RH.FORMAS_FOTO ? forma : VD.photo_shape) as RH.FormaFoto,
    photo_size: Math.max(8, Math.min(60, intPhp(get('photo_size', String(VD.photo_size))))),
    show_day: bool('show_day'),
    show_date: bool('show_date'),
    show_position: bool('show_position'),
    show_department: bool('show_department'),
    show_age: bool('show_age'),
    show_emoji: bool('show_emoji'),
  };
  if (s.item_html.trim() === '') s.item_html = itemPadrao();
  return s;
}

/** BirthdayPoster::buildItemHtml (modo visual). */
export function corpoDoVisual(c: RH.VisualCartaz & { show_photo: boolean }): string {
  const foto = c.show_photo ? '    {{foto}}\n' : '';
  const emoji = c.show_emoji ? '🎂 ' : '';
  if (c.model === 'tabela') return '{{lista}}';
  let l = '';
  if (c.show_day && !c.show_date) l += `    <div class="bd-day">${emoji}<span>{{dia}}</span></div>\n`;
  else if (c.show_date) l += `    <div class="bd-day">${emoji}<span>{{data}}</span></div>\n`;
  l += foto;
  l += '    <div class="bd-name">{{nome}}</div>\n';
  if (c.show_position) l += '    <div class="bd-meta">{{cargo}}</div>\n';
  if (c.show_department) l += '    <div class="bd-meta bd-dept">{{departamento}}</div>\n';
  if (c.show_age) l += '    <div class="bd-meta bd-age">{{idade}} anos</div>\n';
  return `<div class="bd-grid bd-${c.model}">\n{{#cada}}\n  <div class="bd-card">\n${l}  </div>\n{{/cada}}\n</div>`;
}

/** BirthdayPoster::buildCss (modo visual). */
export function cssDoVisual(c: RH.VisualCartaz, destaque: string): string {
  const sobre = Aparencia.corDeTexto(destaque);
  const fs = c.font_size;
  const cols = Math.max(1, Math.min(4, c.columns));
  const borda = c.border ? '1px solid #e3e8ee' : 'none';
  const p = c.photo_size;
  const raio = c.photo_shape === 'quadrado' ? '0' : c.photo_shape === 'arredondado' ? '3mm' : '50%';
  const cartao = Math.max(30, Math.floor((180 - (cols - 1) * 4) / cols));
  const bg = c.card_bg;
  const txt = c.text_color;
  let css = `.bd-title { text-align:center; color:${destaque}; font-size:${c.title_size}pt; margin:0 0 4mm; }\n`;
  css += '.bd-intro { text-align:center; color:#444; margin:0 0 6mm; }\n';
  css += `.bd-photo { width:${p}mm; height:${p}mm; border-radius:${raio}; object-fit:cover; margin:2mm auto; display:block; border:2px solid #fff; box-shadow:0 0 0 1px #dfe5ec; }\n`;
  css += `.bd-name { font-weight:bold; font-size:${fs}pt; margin-top:1mm; color:${txt}; }\n`;
  css += `.bd-meta { font-size:${Math.max(6, fs - 2.5)}pt; color:#666; }\n`;
  css += `.bd-dept { color:${destaque}; }\n`;
  css += '.bd-empty { text-align:center; color:#888; padding:10mm 0; }\n';
  if (c.model === 'cartoes') {
    css += '.bd-grid { display:flex; flex-wrap:wrap; gap:4mm; justify-content:center; }\n';
    css += `.bd-card { width:${cartao}mm; border:${borda}; border-radius:4mm; padding:4mm 3mm; text-align:center;\n`;
    css += `  background:${bg}; break-inside:avoid; page-break-inside:avoid; }\n`;
    css += `.bd-day { font-size:${fs + 3}pt; font-weight:bold; color:${destaque}; }\n`;
    css += '.bd-day span { display:inline-block; min-width:9mm; }\n';
  } else if (c.model === 'lista') {
    css += '.bd-grid { display:block; }\n';
    css += `.bd-card { display:flex; align-items:center; gap:4mm; border:${borda}; border-bottom:1px solid #e3e8ee;\n`;
    css += `  border-radius:0; padding:2.5mm 2mm; background:${bg}; text-align:left;\n`;
    css += '  break-inside:avoid; page-break-inside:avoid; }\n';
    css += '.bd-card .bd-photo { margin:0; flex:0 0 auto; }\n';
    css += '.bd-card .bd-name { flex:1 1 auto; margin:0; }\n';
    css += `.bd-day { font-size:${fs + 1}pt; font-weight:bold; color:${destaque}; min-width:16mm; }\n`;
    css += '.bd-meta { min-width:35mm; }\n';
  } else if (c.model === 'faixas') {
    css += '.bd-grid { display:block; }\n';
    css += `.bd-card { display:flex; align-items:center; gap:5mm; border:none; border-left:3mm solid ${destaque};\n`;
    css += `  border-radius:0 3mm 3mm 0; padding:4mm; margin-bottom:3mm; background:${bg}; text-align:left;\n`;
    css += '  break-inside:avoid; page-break-inside:avoid; }\n';
    css += '.bd-card .bd-photo { margin:0; flex:0 0 auto; }\n';
    css += `.bd-card .bd-name { flex:1 1 auto; margin:0; font-size:${fs + 3}pt; }\n`;
    css += `.bd-day { font-size:${fs + 6}pt; font-weight:bold; color:${destaque}; min-width:20mm; text-align:center; }\n`;
  } else {
    const t = Math.max(7, fs - 1.5);
    css += '.bd-table { width:100%; border-collapse:collapse; }\n';
    css += `.bd-table th { background:${destaque}; color:${sobre}; text-align:left; padding:2mm; font-size:${t}pt; }\n`;
    css += `.bd-table td { padding:1.5mm 2mm; border-bottom:1px solid #e3e8ee; font-size:${t}pt; color:${txt}; }\n`;
    css += `.bd-table tr:nth-child(even) td { background:${bg}; }\n`;
    css += `.bd-photo { width:${Math.min(p, 14)}mm; height:${Math.min(p, 14)}mm; margin:0; }\n`;
  }
  return css;
}

/** BirthdayPoster::effective: no modo visual, o corpo e o CSS gerados (os gravados são ignorados). */
export async function efetiva(db: Db, c: ConfigCartaz): Promise<ConfigCartaz> {
  if (c.mode === 'avancado') return c;
  const destaque = Aparencia.resolverToken('birthday', 'primary', c.accent, await fonteDeTokens(db));
  return { ...c, item_html: corpoDoVisual(c), css: cssDoVisual(c, destaque) };
}

/** A configuração da tela (ConfiguracaoCartaz) aplicada sobre a gravada, normalizada como o save. */
export function daTela(base: ConfigCartaz, t: RH.ConfiguracaoCartaz): ConfigCartaz {
  return {
    ...base,
    ...RH.normalizarVisualCartaz(t.visual),
    mode: t.modo,
    layout_id: Math.max(0, Math.trunc(t.layoutId)),
    title: t.titulo,
    intro_html: t.introHtml,
    item_html: t.itemHtml,
    css: t.css,
    show_photo: t.mostrarFoto,
    order: t.ordem,
  };
}

export function paraTela(c: ConfigCartaz): RH.ConfiguracaoCartaz {
  const { mode, layout_id, title, intro_html, item_html, css, show_photo, order, ...visual } = c;
  return {
    modo: mode,
    layoutId: layout_id,
    titulo: title,
    introHtml: intro_html,
    itemHtml: item_html,
    css,
    mostrarFoto: show_photo,
    ordem: order,
    visual,
  };
}

/** BirthdayPoster::save: título sem tags, HTML pelo sanitizador dos documentos, CSS filtrado. */
export async function gravarConfigCartaz(db: Db, c: ConfigCartaz, tabela = 'settings'): Promise<void> {
  const v = RH.normalizarVisualCartaz(c as unknown as Record<string, unknown>);
  const valores: Record<string, string> = {
    mode: c.mode === 'avancado' ? 'avancado' : 'visual',
    layout_id: String(Math.max(0, Math.trunc(c.layout_id))),
    title: trimPhp(semTagsPhp(c.title)),
    intro_html: sanitizarHtml(c.intro_html),
    item_html: sanitizarHtml(c.item_html),
    css: sanitizarCssDoCartaz(c.css),
    show_photo: c.show_photo ? '1' : '0',
    order: c.order === 'name' ? 'name' : 'day',
    model: v.model,
    columns: String(v.columns),
    accent: v.accent,
    card_bg: v.card_bg,
    text_color: v.text_color,
    border: v.border ? '1' : '0',
    title_size: String(v.title_size),
    font_size: String(v.font_size),
    photo_shape: v.photo_shape,
    photo_size: String(v.photo_size),
    show_day: v.show_day ? '1' : '0',
    show_date: v.show_date ? '1' : '0',
    show_position: v.show_position ? '1' : '0',
    show_department: v.show_department ? '1' : '0',
    show_age: v.show_age ? '1' : '0',
    show_emoji: v.show_emoji ? '1' : '0',
  };
  for (const [k, valor] of Object.entries(valores)) await gravarConfiguracao(db, P + k, valor, tabela);
}

// ---------------------------------------------------------------------------
// Lista e cartaz
// ---------------------------------------------------------------------------

export interface LinhaAniversariante {
  id: number;
  full_name: string;
  birth_year: number;
  birth_day: number;
  photo: string | null;
  department_name: string | null;
  position_title: string | null;
}

/** BirthdayPoster::employees: ativos e não anonimizados com nascimento no mês. */
export async function aniversariantesDoMes(
  db: Db,
  mes: number,
  departamento: number,
  ordem: 'day' | 'name' = 'day',
): Promise<LinhaAniversariante[]> {
  const ls = linhas<LinhaAniversariante>(
    await db.execute(sql`
      SELECT e.id, e.full_name, YEAR(e.birth_date) AS birth_year, DAY(e.birth_date) AS birth_day, e.photo,
             d.name AS department_name, j.title AS position_title
        FROM rh_employees e
        LEFT JOIN rh_departments d ON e.department_id = d.id
        LEFT JOIN rh_job_positions j ON e.job_position_id = j.id
       WHERE MONTH(e.birth_date) = ${mes} AND e.status = 'ativo' AND e.anonymized_at IS NULL
         ${departamento > 0 ? sql`AND e.department_id = ${departamento}` : sql``}
       ORDER BY ${ordem === 'name' ? sql`e.full_name ASC, e.id` : sql`DAY(e.birth_date) ASC, e.full_name ASC, e.id`}`),
  );
  return ls.map((l) => ({
    ...l,
    id: Number(l.id),
    birth_year: Number(l.birth_year),
    birth_day: Number(l.birth_day),
  }));
}

/** A foto como `data:` (XR229): só de quem está na lista; o que não abrir fica sem foto. */
async function fotoEmbutida(raizes: RaizesDeArquivo, token: string | null): Promise<string> {
  if (!token) return '';
  const real = await caminhoDoToken(PERFIL_RH, raizes, token);
  if (!real) return '';
  try {
    const mime = await mimeReal(real);
    if (mime !== 'image/jpeg' && mime !== 'image/png') return '';
    const b = await readFile(real);
    return `<img class="bd-photo" src="data:${mime};base64,${b.toString('base64')}" alt="">`;
  } catch {
    return '';
  }
}

/** As fotos dos aniversariantes passariam do teto do papel (carga2-04): recusa antes de ler. */
export class FotosDoCartazGrandesDemais extends Error {
  constructor() {
    super('fotos do cartaz acima do teto do papel');
  }
}

/** Quantas vezes cada foto entra no cartaz: `{{foto}}` no bloco `{{#cada}}` e a coluna da `{{lista}}`. */
export function vezesDaFoto(tpl: string, c: ConfigCartaz): number {
  if (!c.show_photo) return 0;
  let n = 0;
  for (const m of tpl.matchAll(/\{\{#cada\}\}([\s\S]*?)\{\{\/cada\}\}/g)) {
    n += (m[1]!.match(/\{\{foto\}\}/g) ?? []).length;
  }
  return n + (tpl.includes('{{lista}}') ? 1 : 0);
}

/**
 * carga2-04: o tamanho que as fotos ocupariam embutidas (base64 = 4/3 do
 * arquivo, mais a etiqueta), medido pelo `stat` de cada arquivo, sem ler
 * nenhum. Acima do teto, recusa antes de montar (antes, todas as fotos eram
 * lidas e convertidas e só o papel pronto era medido: 750 fotos de 5 MB eram
 * ~5 GB na memória do processo).
 */
export async function conferirFotosDoCartaz(
  raizes: RaizesDeArquivo,
  rows: readonly LinhaAniversariante[],
  vezes: number,
  tetoBytes: number,
): Promise<void> {
  if (vezes === 0) return;
  let total = 0;
  for (const r of rows) {
    if (!r.photo) continue;
    const real = await caminhoDoToken(PERFIL_RH, raizes, r.photo);
    if (!real) continue;
    const t = await stat(real).catch(() => null);
    if (!t) continue;
    total += (Math.ceil(t.size / 3) * 4 + 80) * vezes;
    if (total > tetoBytes) throw new FotosDoCartazGrandesDemais();
  }
}

/** BirthdayPoster::expandItems, com a foto embutida. */
export async function expandirItens(
  tpl: string,
  rows: readonly LinhaAniversariante[],
  mes: number,
  ano: number,
  c: ConfigCartaz,
  raizes: RaizesDeArquivo,
): Promise<string> {
  const e = escaparHtml;
  const dois = (n: number) => String(n).padStart(2, '0');
  const usaFoto = vezesDaFoto(tpl, c) > 0;
  const vars = new Map<number, Record<string, string>>();
  for (const r of rows) {
    vars.set(r.id, {
      '{{nome}}': e(r.full_name),
      '{{dia}}': dois(r.birth_day),
      '{{data}}': `${dois(r.birth_day)}/${dois(mes)}`,
      '{{departamento}}': e(r.department_name ?? ''),
      '{{cargo}}': e(r.position_title ?? ''),
      // carga2-04: a foto só é lida se o modelo a usa.
      '{{foto}}': usaFoto ? await fotoEmbutida(raizes, r.photo) : '',
      '{{idade}}': String(ano - r.birth_year),
    });
  }
  const strtr = (s: string, m: Record<string, string>) =>
    s.replace(/\{\{(nome|dia|data|departamento|cargo|foto|idade)\}\}/g, (t) => m[t] ?? t);
  let out = tpl.replace(/\{\{#cada\}\}([\s\S]*?)\{\{\/cada\}\}/g, (_t, bloco: string) =>
    rows.map((r) => strtr(bloco, vars.get(r.id)!)).join(''),
  );
  if (out.includes('{{lista}}')) {
    const colData = c.show_date || c.show_day;
    let cab = '';
    if (colData) cab += '<th>Dia</th>';
    if (c.show_photo) cab += '<th></th>';
    cab += '<th>Nome</th>';
    if (c.show_position) cab += '<th>Cargo</th>';
    if (c.show_department) cab += '<th>Departamento</th>';
    if (c.show_age) cab += '<th>Idade</th>';
    let t = `<table class="bd-table"><thead><tr>${cab}</tr></thead><tbody>`;
    for (const r of rows) {
      const v = vars.get(r.id)!;
      t += '<tr>';
      if (colData) t += `<td>${c.show_date ? v['{{data}}'] : v['{{dia}}']}</td>`;
      if (c.show_photo) t += `<td>${v['{{foto}}']}</td>`;
      t += `<td>${v['{{nome}}']}</td>`;
      if (c.show_position) t += `<td>${v['{{cargo}}']}</td>`;
      if (c.show_department) t += `<td>${v['{{departamento}}']}</td>`;
      if (c.show_age) t += `<td>${v['{{idade}}']}</td>`;
      t += '</tr>';
    }
    t += '</tbody></table>';
    out = out.split('{{lista}}').join(t);
  }
  return out;
}

/** O layout mínimo quando não há nenhum (A4 retrato, margens 20/15/20/15). */
export const LAYOUT_MINIMO: LayoutDocumento = {
  pageSize: 'A4',
  orientation: 'portrait',
  marginTop: 20,
  marginRight: 15,
  marginBottom: 20,
  marginLeft: 15,
};

/** O conteúdo do cartaz (BirthdayPoster::render, sem o papel): título, introdução e corpo. */
export async function conteudoDoCartaz(
  db: Db,
  c: ConfigCartaz,
  mes: number,
  ano: number,
  departamento: number,
  organizacao: string,
  raizes: RaizesDeArquivo,
  tetoBytes = Number.POSITIVE_INFINITY,
): Promise<{ titulo: string; tituloTexto: string; html: string; css: string; total: number }> {
  const rows = await aniversariantesDoMes(db, mes, departamento, c.order);
  await conferirFotosDoCartaz(raizes, rows, vezesDaFoto(c.item_html, c), tetoBytes);
  const e = escaparHtml;
  const marcas: Record<string, string> = {
    '{{mes}}': e(RH.MESES_RH[mes] ?? ''),
    '{{ano}}': String(ano),
    '{{org}}': e(organizacao),
    '{{total}}': String(rows.length),
  };
  const trocar = (s: string) => s.replace(/\{\{(mes|ano|org|total)\}\}/g, (t) => marcas[t] ?? t);
  const titulo = trocar(e(semTagsPhp(c.title)));
  const intro = trocar(c.intro_html);
  let corpo = trocar(await expandirItens(c.item_html, rows, mes, ano, c, raizes));
  if (rows.length === 0) corpo = `<div class="bd-empty">${MENSAGENS_ANIVERSARIOS.vazio}</div>`;
  return {
    titulo,
    tituloTexto: decodificarEntidadesPhp(titulo),
    html: `<h1 class="bd-title">${titulo}</h1>${intro}${corpo}`,
    css: sanitizarCssDoCartaz(c.css),
    total: rows.length,
  };
}

// ---------------------------------------------------------------------------
// Passo `aniversarios` da rh-rotina (RHC82, DR212, XR222)
// ---------------------------------------------------------------------------

/**
 * check_birthdays.php: os ativos que fazem aniversário hoje; havendo algum,
 * um aviso por dia a cada conta com birthdays.view (admins incluídos) que
 * ainda não o recebeu hoje. Devolve só contagens.
 */
export async function passoAniversarios(o: {
  db: Db;
  simular: boolean;
}): Promise<RH.RelatorioAniversariosRh> {
  const { db } = o;
  const dia = hoje();
  const [, mes, d] = dia.split('-').map(Number) as [number, number, number];
  const nomes = linhas<{ full_name: string }>(
    await db.execute(sql`
      SELECT e.full_name FROM rh_employees e
       WHERE DAY(e.birth_date) = ${d} AND MONTH(e.birth_date) = ${mes} AND e.status = 'ativo'
       ORDER BY e.id`),
  ).map((l) => l.full_name);
  if (nomes.length === 0) return { aniversariantes: 0, avisosAniversario: 0 };
  const titulo = MENSAGENS_ANIVERSARIOS.tituloAviso;
  const contas = await new Permissoes(db).usuariosCom('rh', 'birthdays.view');
  // carga1-04: pelas contas (o índice idx_notif_user alcança) e pela faixa do
  // dia em created_at (sem DATE(), que obrigava a varrer a tabela inteira).
  const jaAvisadas = new Set(
    contas.length === 0
      ? []
      : linhas<{ user_id: number }>(
          await db.execute(sql`
            SELECT DISTINCT user_id FROM notifications
             WHERE user_id IN (${sql.join(
               contas.map((c) => sql`${c}`),
               sql`, `,
             )})
               AND module = 'rh' AND title = ${titulo}
               AND created_at >= ${dia} AND created_at < ${dia} + INTERVAL 1 DAY`),
        ).map((l) => Number(l.user_id)),
  );
  const destinatarios = contas.filter((u) => !jaAvisadas.has(u));
  if (destinatarios.length === 0 || o.simular) {
    return { aniversariantes: nomes.length, avisosAniversario: o.simular ? destinatarios.length : 0 };
  }
  const aviso = avisoCortado(titulo, `Hoje fazem aniversário: ${nomes.join(', ')}.`);
  const n = await notificar(db, {
    destinatarios,
    modulo: 'rh',
    tipo: 'info',
    titulo: aviso.titulo,
    mensagem: aviso.mensagem,
    link: `index.php?m=rh&page=birthdays&month=${mes}`,
  });
  return { aniversariantes: nomes.length, avisosAniversario: n };
}
