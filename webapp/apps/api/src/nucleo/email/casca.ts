/**
 * Casca visual única dos e-mails (NC27, NC28; N/MailTemplate.php): cabeçalho
 * com logo e cor, o corpo de quem envia e o rodapé com assinatura e aviso,
 * com os Tokens da marca (a cor do cabeçalho herda a primária; o texto, o
 * contraste). Para tudo o que a tela de Layout grava, a saída é byte a byte a
 * do PHP (diferencial da casca, sem logo).
 *
 * Divergências (docs/porte-nucleo.md §5):
 *  - XN8: os valores de mail.layout.* (e a primária herdada da marca) são
 *    normalizados de novo na LEITURA, pela mesma regra da tela: um valor
 *    gravado fora dela (restauração, SQL) não injeta CSS ou HTML em todo
 *    e-mail;
 *  - XN9: sempre a marca do PORTAL (a fila não pertence a uma unidade);
 *  - PDN1: o logo sai com o APP_URL uma vez só (no PHP sai dobrado ou
 *    relativo e não abre no cliente de e-mail).
 */
import type { Db } from '@unificar/db';
import { escaparHtml, sanitizarHtml, semTagsPhp } from '@unificar/documentos';
import { Aparencia, Nucleo, inteiroPhp } from '@unificar/shared';
import type { Config } from '../../config';
import { lerValoresMarca } from '../aparencia/marca';
import { lerConfiguracao, lerConfiguracoesComPrefixo } from '../settings';

// A conta de cor é a do módulo único dos Tokens (docs/porte-aparencia.md AP12).
const { cor, corDeTexto, PADROES_MARCA } = Aparencia;

type Campo = Nucleo.CampoCasca;
const P = Nucleo.PADROES_CASCA;
const L = Nucleo.LIMITES_CASCA;

/** mb_substr($t, 0, $n) do PHP: os primeiros n caracteres (pontos de código). */
function cortar(texto: string, n: number): string {
  const cps = Array.from(texto);
  return cps.length <= n ? texto : cps.slice(0, n).join('');
}

/** is_numeric() do PHP 8 para texto: espaços nas pontas, sinal, fração e expoente. */
function numericoPhp(v: string): boolean {
  return /^[ \t\n\r\v\f]*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[ \t\n\r\v\f]*$/.test(v);
}

/** Tokens::int: vazio ou não numérico → padrão; senão (int) preso à faixa. */
function inteiroNaFaixa(v: string, min: number, max: number, padrao: number): number {
  if (v.trim() === '') return padrao;
  const n = inteiroPhp(v);
  if (n === 0 && !numericoPhp(v)) return padrao;
  return Math.max(min, Math.min(max, n));
}

/** MailTemplate::normalize (NC28): a regra de cada campo, a mesma da tela de Layout. */
export function normalizarCampoCasca(campo: Campo, cru: string): string {
  // eslint-disable-next-line no-control-regex -- o trim() do PHP também tira \x0B
  const v = cru.replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, '');
  switch (campo) {
    case 'enabled':
    case 'show_logo':
    case 'show_name':
      return v === '1' ? '1' : '0';
    case 'header_bg':
    case 'header_text':
    case 'link_color':
      return cor(v, '');
    case 'body_bg':
    case 'card_bg':
    case 'text_color':
      return cor(v, P[campo]);
    case 'width':
      return String(inteiroNaFaixa(v, L.larguraMin, L.larguraMax, 640));
    case 'radius':
      return String(inteiroNaFaixa(v, L.cantosMin, L.cantosMax, Number(P.radius)));
    case 'font':
      return Object.hasOwn(Nucleo.FONTES_CASCA, v) ? v : P.font;
    case 'signature':
      return cortar(semTagsPhp(v), L.assinaturaMax);
    case 'footer_note':
    case 'footer_extra':
      return cortar(sanitizarHtml(v), L.notaMax);
    default:
      return cortar(v, L.outrosMax);
  }
}

export interface ContextoDaCasca {
  cfg: Record<Campo, string>;
  /** Branding::name() do portal. */
  organizacao: string;
  /** Tokens::brand('primary') do portal, normalizada. */
  primaria: string;
  /** O endereço absoluto do logo do portal ('' sem logo). */
  logo: string;
}

/** Lê a casca e a marca do portal (uma vez por rodada da fila, como o cache do PHP). */
export async function contextoDaCasca(db: Db, config: Config): Promise<ContextoDaCasca> {
  const salvos = await lerConfiguracoesComPrefixo(db, 'mail.layout.');
  const cfg = {} as Record<Campo, string>;
  for (const k of Object.keys(P) as Campo[]) {
    const v = salvos.get(`mail.layout.${k}`);
    cfg[k] = v === undefined ? P[k] : normalizarCampoCasca(k, v);
  }
  const { valores, orgName } = await lerValoresMarca(db, null);
  const organizacao = valores.name || orgName || config.APP_NAME.trim() || 'Portal Corporativo';
  const logoGravado = ((await lerConfiguracao(db, 'brand.logo')) ?? '').trim();
  const logo =
    logoGravado === ''
      ? ''
      : /^https?:\/\//i.test(logoGravado)
        ? logoGravado
        : `${config.origem}/${logoGravado.replace(/^\/+/, '')}`;
  return { cfg, organizacao, primaria: cor(valores.primary, PADROES_MARCA.primary), logo };
}

export interface OpcoesCasca {
  /** Texto da prévia na caixa de entrada (escondido no corpo). */
  previa?: string;
  /** Botão de ação. */
  acao?: { rotulo: string; url: string };
  /** Cor do cabeçalho só desta mensagem (os comunicados urgentes do RH). */
  destaque?: string;
}

/** !empty() do PHP para um texto: nem vazio, nem "0". */
const preenchido = (v: string | undefined): v is string => v !== undefined && v !== '' && v !== '0';

/**
 * MailTemplate::wrap: desligada, ou com o corpo já trazendo <html, o corpo
 * sai intacto; senão monta exatamente a casca do PHP.
 */
export function aplicarCasca(
  assunto: string,
  corpoHtml: string,
  opcoes: OpcoesCasca,
  ctx: ContextoDaCasca,
): string {
  const c = ctx.cfg;
  if (c.enabled !== '1' || /<html/i.test(corpoHtml)) return corpoHtml;

  const largura = inteiroPhp(c.width);
  const raio = inteiroPhp(c.radius);
  const corDoCabecalho = c.header_bg.trim() !== '' ? c.header_bg.trim() : ctx.primaria;
  const comDestaque = opcoes.destaque !== undefined && opcoes.destaque !== '';
  const fundoCabecalho = comDestaque ? cor(opcoes.destaque!, corDoCabecalho) : corDoCabecalho;
  const textoCabecalho = comDestaque
    ? corDeTexto(fundoCabecalho)
    : c.header_text !== ''
      ? c.header_text
      : corDeTexto(corDoCabecalho);
  const link = c.link_color.trim() !== '' ? c.link_color.trim() : ctx.primaria;
  const org = ctx.organizacao;
  const assinatura = c.signature !== '' && c.signature !== '0' ? c.signature : org;
  const e = escaparHtml;

  const previa = preenchido(opcoes.previa)
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;height:0;width:0">${e(opcoes.previa)}</div>`
    : '';

  let cabecalho = '';
  if (c.show_logo === '1' && ctx.logo !== '') {
    cabecalho += `<img src="${e(ctx.logo)}" alt="" height="36" style="display:block;height:36px;max-height:36px;border:0;margin:0 0 8px">`;
  }
  if (c.show_name === '1') {
    cabecalho += `<div style="font-size:11px;letter-spacing:1px;text-transform:uppercase;opacity:.85">${e(org)}</div>`;
  }
  cabecalho += `<h1 style="margin:6px 0 0;font-size:22px;line-height:1.3;font-weight:bold">${e(assunto)}</h1>`;

  const acao =
    opcoes.acao && preenchido(opcoes.acao.url) && preenchido(opcoes.acao.rotulo)
      ? '<p style="margin:24px 0 0">' +
        `<a href="${e(opcoes.acao.url)}" style="display:inline-block;background:${fundoCabecalho}` +
        `;color:${textoCabecalho};text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold">` +
        `${e(opcoes.acao.rotulo)}</a></p>`
      : '';

  return (
    '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    `<title>${e(assunto)}</title></head>` +
    `<body style="margin:0;padding:0;background:${c.body_bg};font-family:${c.font};color:${c.text_color}">` +
    previa +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${c.body_bg};padding:24px 12px">` +
    '<tr><td align="center">' +
    `<table role="presentation" width="${largura}" cellpadding="0" cellspacing="0" border="0" style="width:${largura}px;max-width:100%;background:${c.card_bg};border-radius:${raio}px;overflow:hidden">` +
    `<tr><td style="background:${fundoCabecalho};color:${textoCabecalho};padding:18px 24px">${cabecalho}</td></tr>` +
    `<tr><td style="padding:24px;font-size:15px;line-height:1.55;color:${c.text_color}">` +
    `<style>a{color:${link}}</style>` +
    corpoHtml +
    acao +
    '</td></tr>' +
    '<tr><td style="padding:16px 24px;border-top:1px solid #e6e9ee;font-size:12px;color:#6b7280;line-height:1.5">' +
    `<strong style="color:${c.text_color}">${e(assinatura)}</strong><br>` +
    (c.footer_note !== '' ? `${c.footer_note}<br>` : '') +
    (c.footer_extra !== '' ? c.footer_extra : '') +
    '</td></tr>' +
    '</table></td></tr></table></body></html>'
  );
}
