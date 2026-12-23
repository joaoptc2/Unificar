/**
 * Leitura da identidade visual (docs/porte-aparencia.md AP1–AP3, AP15,
 * AP17, AP22, AP25–AP27; Core\Branding::all/name/shortName/logo*): as 44
 * chaves `brand.*` de `settings` com os padrões, o nome com as reservas e a
 * sobreposição por unidade. A conta de cor é a do módulo único
 * (@unificar/shared, Aparencia.*).
 *
 * Duas leituras, de propósito (XA9, corrige PDA2):
 *  - a do PORTAL (unidade null): a tela de Aparência, as gravações, a
 *    exportação, os temas, a galeria, a entrada e o manifesto;
 *  - a da SESSÃO (unidade da sessão): o shell e o Início — a sobreposição
 *    da unidade (as 7 chaves de POR_UNIDADE) só vale com mais de uma unidade
 *    ativa, como no PHP.
 */
import { inArray, like, or, sql } from 'drizzle-orm';
import { settings, type Db } from '@unificar/db';
import { Aparencia, trimPhp, type Marca } from '@unificar/shared';
import type { Config } from '../../config';
import { tabelaAusente } from '../errosBanco';
import { urlDoUpload } from '../uploads';

const A = Aparencia;
export type ValoresMarca = Aparencia.ValoresMarca;
/** Os padrões das 44 chaves (Branding::DEFAULTS). */
export const PADROES: Readonly<ValoresMarca> = A.PADROES_MARCA;

/** A transação do Drizzle (mesmos métodos do banco). */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** O banco ou uma transação aberta. */
export type Conexao = Db | Tx;

export interface MarcaLida {
  /** Os valores em uso (com a sobreposição da unidade, quando pedida e quando vale). */
  valores: ValoresMarca;
  /** settings.org_name aparado (AP2). */
  orgName: string;
  /** As chaves brand.* e org_name como estão no banco (sem as nulas). */
  gravadas: ReadonlyMap<string, string>;
}

/** As linhas brand.% e org_name (uma consulta; a nula conta como ausente, Settings::get). */
async function lerLinhas(db: Conexao): Promise<Map<string, string>> {
  const linhas = await db
    .select({ k: settings.settingKey, v: settings.settingValue })
    .from(settings)
    .where(or(like(settings.settingKey, 'brand.%'), inArray(settings.settingKey, ['org_name'])));
  const mapa = new Map<string, string>();
  for (const l of linhas) if (l.v !== null) mapa.set(l.k, l.v);
  return mapa;
}

/** Branding::multiUnidade: mais de uma unidade ativa em doc_hospitals (tabela ausente = uma só). */
export async function multiUnidade(db: Conexao): Promise<boolean> {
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

/** Os valores do portal a partir das linhas: gravado não vazio, senão o padrão (Branding::all). */
export function valoresDoPortal(gravadas: ReadonlyMap<string, string>): ValoresMarca {
  const v = { ...A.PADROES_MARCA } as ValoresMarca;
  for (const k of A.CHAVES_MARCA) {
    const salvo = gravadas.get(`brand.${k}`);
    if (salvo !== undefined && salvo !== '') v[k] = salvo;
  }
  return v;
}

/** Branding::unitOverrides: as chaves de POR_UNIDADE gravadas para a unidade (não vazias). */
export function sobreposicaoDaUnidade(
  gravadas: ReadonlyMap<string, string>,
  unidade: number,
): Partial<Record<(typeof A.CHAVES_POR_UNIDADE)[number], string>> {
  const out: Partial<Record<(typeof A.CHAVES_POR_UNIDADE)[number], string>> = {};
  if (unidade <= 0) return out;
  for (const k of A.CHAVES_POR_UNIDADE) {
    const v = gravadas.get(`${A.SETTINGS_MARCA.prefixoUnidade}${unidade}.${k}`);
    if (v !== undefined && v !== '') out[k] = v;
  }
  return out;
}

/**
 * A marca em uso. `unidade` null = o PORTAL (XA9); um número = a unidade da
 * sessão, que sobrepõe as 7 chaves só com mais de uma unidade ativa.
 */
export async function lerMarca(db: Conexao, unidade: number | null): Promise<MarcaLida> {
  const gravadas = await lerLinhas(db);
  const valores = valoresDoPortal(gravadas);
  if (unidade !== null && unidade > 0) {
    const sobre = sobreposicaoDaUnidade(gravadas, unidade);
    if (Object.keys(sobre).length > 0 && (await multiUnidade(db))) Object.assign(valores, sobre);
  }
  return { valores, orgName: trimPhp(gravadas.get('org_name') ?? ''), gravadas };
}

/** Branding::name: brand.name → org_name aparado → app.name aparado → "Portal Corporativo". */
export function nomeDe(valores: ValoresMarca, orgName: string, nomeReserva: string): string {
  return valores.name || orgName || trimPhp(nomeReserva) || 'Portal Corporativo';
}

/**
 * Branding::shortName: `get('short_name') ?: name()` — no PHP o texto "0" é
 * falso e cai para o nome (revisão 1, fid1-08; no JS "0" é verdadeiro).
 */
export function nomeCurtoDe(valores: ValoresMarca, nome: string): string {
  return valores.short_name !== '' && valores.short_name !== '0' ? valores.short_name : nome;
}

/** core_url() de uma imagem gravada (uploads/branding/…): o endereço público, ou null. */
export function urlDaImagem(
  config: Pick<Config, 'UPLOADS_URL' | 'LEGACY_URL'>,
  caminho: string,
): string | null {
  return caminho === '' ? null : urlDoUpload(config, caminho);
}

/**
 * Branding::topbarLogoUrl (AP22): topo escuro → logo_light (ou, sem ele, o
 * logo); topo claro → logo.
 */
export function logoDoTopo(
  config: Pick<Config, 'UPLOADS_URL' | 'LEGACY_URL'>,
  v: ValoresMarca,
): string | null {
  const logo = urlDaImagem(config, v.logo);
  if (!A.topoEscuro(v)) return logo;
  return urlDaImagem(config, v.logo_light) ?? logo;
}

/**
 * A marca no formato do shell (`Marca` dos contratos): nome e cores. As
 * variáveis CSS não viajam mais no JSON: a tela usa as folhas da marca
 * (`{BASE}/marca.css` e `marca-sessao.css`, XA5).
 */
export function marcaDoShell(lida: MarcaLida, nomeReserva: string): Marca {
  const { valores } = lida;
  const nome = nomeDe(valores, lida.orgName, nomeReserva);
  return {
    nome,
    nomeCurto: nomeCurtoDe(valores, nome),
    corPrimaria: A.cor(valores.primary, A.PADROES_MARCA.primary),
    corTema: A.corSolidaDoTopo(valores),
    topoEscuro: A.topoEscuro(valores),
  };
}

/** A marca pronta para o shell (compatível com o antigo carregarMarca). */
export async function carregarMarca(db: Db, nomeReserva: string, hospitalId: number | null): Promise<Marca> {
  return marcaDoShell(await lerMarca(db, hospitalId), nomeReserva);
}

/** Branding::name() — o nome que o establish do PHP grava em hospital_name. */
export async function nomeDaMarca(db: Db, nomeReserva: string, hospitalId: number | null): Promise<string> {
  const { valores, orgName } = await lerMarca(db, hospitalId);
  return nomeDe(valores, orgName, nomeReserva);
}

/** Compatível com o antigo lerValoresMarca (paleta do papel, casca do e-mail). */
export async function lerValoresMarca(
  db: Db,
  hospitalId: number | null,
): Promise<{ valores: ValoresMarca; orgName: string }> {
  const { valores, orgName } = await lerMarca(db, hospitalId);
  return { valores, orgName };
}

/**
 * A entrada com a marca (AP25; V/bare.php): sempre a do portal (a tela de
 * entrada não tem sessão). O lado a lado só vale com o fundo enviado.
 */
export function entradaDaMarca(
  config: Pick<Config, 'UPLOADS_URL' | 'LEGACY_URL'>,
  v: ValoresMarca,
): Aparencia.EntradaDaMarca {
  const fundo = urlDaImagem(config, v.login_bg);
  return {
    logo: urlDaImagem(config, v.logo),
    mensagem: v.login_message,
    rodape: v.login_footer,
    layout: v.login_layout === 'lado_a_lado' && fundo ? 'lado_a_lado' : 'centralizado',
    fundo,
  };
}

/**
 * O href de um link do mural resolvido como o navegador o resolvia no PHP
 * (revisão 2, web2-05): o mural aparecia em `/index.php`, e um link relativo
 * — `./index.php?m=…`, `../index.php`, `?m=…`, `index.php` — abria o módulo
 * lá. Aberto a partir de {BASE}/, o mesmo link caía no 404 de texto puro
 * ({BASE}/index.php) ou de volta no Início ({BASE}/?m=…). Aqui o relativo
 * vira o endereço absoluto do próprio host em `/index.php`, que o tradutor
 * (destinoDoLink) já sabe levar ao app. Link com esquema (absoluto, mailto:…),
 * com barra no começo, só de fragmento (#…) ou que não cai em `/index.php`
 * fica como está.
 */
export function resolverHrefDoMural(href: string, appUrl: string): string {
  const bruto = href.trim();
  if (bruto === '' || bruto.startsWith('#') || /[\s\\]/.test(bruto)) return href;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(bruto) || /^\/(?!\/)/.test(bruto)) return href;
  try {
    const base = new URL('/index.php', appUrl);
    const url = new URL(bruto, base);
    return url.host === base.host && url.pathname === '/index.php' ? url.href : href;
  } catch {
    return href;
  }
}

/**
 * A página inicial com as opções da marca (AP26–AP29; auth.php:476-564):
 * o título já com {nome}/{primeiro_nome} trocados (ou o "Olá, <primeiro> 👋"
 * do PHP), a linha de apoio, o formato e o mural FILTRADO DE NOVO ao ler
 * (XA13). `filtrarMural` é o sanitizador do mural (HtmlSanitizer::clean) com
 * os links do formato antigo trocados pelo destino no app NA ÁRVORE
 * analisada (revisão 1, web1-06; revisão 2, seg2-01:
 * `sanitizarHtmlTrocandoLinks` de @unificar/documentos — uma expressão
 * regular sobre o HTML pronto fechava o atributo em que o link estava
 * escrito como texto).
 */
export function inicioDaMarca(
  v: ValoresMarca,
  nomeDoUsuario: string,
  filtrarMural: (html: string) => string,
): Aparencia.InicioDaMarca {
  const primeiro = trimPhp(nomeDoUsuario).split(' ')[0] ?? '';
  const titulo =
    v.home_title !== ''
      ? v.home_title.split('{nome}').join(nomeDoUsuario).split('{primeiro_nome}').join(primeiro)
      : A.MENSAGENS_APARENCIA.saudacaoPadrao(primeiro);
  const mural = trimPhp(v.home_message) !== '' ? filtrarMural(v.home_message) : '';
  const formato = Object.hasOwn(A.FORMATOS_INICIO, v.home_layout)
    ? (v.home_layout as keyof typeof A.FORMATOS_INICIO)
    : 'cartoes';
  const colunas = Object.hasOwn(A.COLUNAS_INICIO, v.home_columns)
    ? (v.home_columns as keyof typeof A.COLUNAS_INICIO)
    : '4';
  const tom = Object.hasOwn(A.TONS_MURAL, v.home_message_tone)
    ? (v.home_message_tone as keyof typeof A.TONS_MURAL)
    : 'info';
  return {
    saudacao: v.home_greeting === '1',
    titulo,
    subtitulo: v.home_subtitle !== '' ? v.home_subtitle : A.MENSAGENS_APARENCIA.linhaDeApoioPadrao,
    formato,
    colunas,
    descricao: v.home_show_desc === '1',
    icones: v.home_show_icons === '1',
    mural: trimPhp(mural) !== '' ? mural : '',
    tom,
  };
}
