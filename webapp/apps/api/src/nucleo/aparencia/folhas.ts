/**
 * As folhas da marca servidas pelo app (docs/porte-aparencia.md §3.1, AP14,
 * AP16, AP19, AP46, XA1, XA2, XA5): nada inline, tudo arquivo sob a CSP.
 *
 *  - `{BASE}/marca.css` e `marca-sessao.css`: o bloco de variáveis do módulo
 *    único (Aparencia.cssDaMarca) mais o @font-face da fonte escolhida,
 *    servida do próprio app (`{BASE}/fontes/`, nunca Google Fonts — padrão a
 *    confirmar pelo dono, §4 item 1).
 *  - `{BASE}/css-livre.css?v=<versão>`: o CSS do administrador filtrado DE
 *    NOVO ao servir pelo sanitizarCss (o CssSanitizer::clean do PHP), com
 *    `url('uploads/…')` reescrito para a base dos uploads — o arquivo sai de
 *    outro caminho que o index.php do PHP (padrão a confirmar, §4 item 2).
 *  - `{BASE}/tema-inicial.js`: o trecho que aplica o tema e o menu recolhido
 *    guardados no navegador antes da primeira pintura (Branding::bootScript),
 *    com as mesmas chaves do localStorage do PHP.
 */
import { createHash } from 'node:crypto';
import { sanitizarCss, trimPhp } from '@unificar/documentos';
import { Aparencia } from '@unificar/shared';
import type { Config } from '../../config';
import { baseDosUploads } from '../uploads';
import { logoDoTopo, nomeCurtoDe, nomeDe, urlDaImagem, type MarcaLida, type ValoresMarca } from './marca';

const A = Aparencia;

/** O cabeçalho da folha do CSS livre, como o PHP o escreve (auth.php:51). */
export const CABECALHO_CSS_LIVRE = '/* Administração > Aparência — CSS do administrador */\n';

function sha256(texto: string): string {
  return createHash('sha256').update(texto, 'utf8').digest('hex');
}

/**
 * @font-face da fonte escolhida, se for uma das empacotadas (XA1): os pesos
 * do PHP (Branding::WEB_FONTS), os subconjuntos latin e latin-ext em woff2,
 * com os arquivos no formato do @fontsource (`<pacote>-<subconjunto>-<peso>-normal.woff2`).
 * As fontes do sistema (system, georgia) não têm arquivo.
 */
export function fontesDaFolha(basePath: string, chaveFonte: string): string {
  if (!Object.hasOwn(A.FONTES_EMPACOTADAS, chaveFonte)) return '';
  const f = A.FONTES_EMPACOTADAS[chaveFonte as keyof typeof A.FONTES_EMPACOTADAS];
  const arquivo = f.pacote.replace(/^@fontsource\//, '');
  let css = '';
  for (const peso of f.pesos) {
    for (const sub of A.SUBCONJUNTOS_FONTE) {
      css +=
        `@font-face{font-family:'${f.familia}';font-style:normal;font-display:swap;font-weight:${peso};` +
        `src:url('${basePath}/fontes/${arquivo}-${sub}-${peso}-normal.woff2') format('woff2');` +
        `unicode-range:${A.INTERVALOS_UNICODE[sub]};}\n`;
    }
  }
  return css;
}

export interface Folha {
  css: string;
  /** Os primeiros 16 hexadecimais do SHA-256 da folha: muda quando a marca muda. */
  versao: string;
}

/**
 * A folha da marca (marca.css / marca-sessao.css): o @font-face da fonte e
 * o bloco de variáveis, com o fundo da entrada resolvido para a base dos
 * uploads (o PHP põe o core_url do caminho gravado).
 */
export function folhaDaMarca(
  config: Pick<Config, 'BASE_PATH' | 'UPLOADS_URL' | 'LEGACY_URL'>,
  valores: ValoresMarca,
): Folha {
  const css =
    '/* Administração > Aparência — identidade visual */\n' +
    fontesDaFolha(config.BASE_PATH, valores.font) +
    A.cssDaMarca(valores, urlDaImagem(config, valores.login_bg));
  return { css, versao: sha256(css).slice(0, 16) };
}

export interface CssLivre {
  /** O CSS filtrado ao servir (Branding::customCss), sem o cabeçalho. */
  servido: string;
  /** Branding::customCssVersion: os 10 primeiros hexadecimais do SHA-256 do servido; vazio = sem CSS. */
  versao: string;
  /** Branding::customCssFiltradoAoServir: o gravado aparado difere do servido (AP47). */
  filtradoAoServir: boolean;
}

/** O CSS livre como o PHP o serve: o gravado passa pelo filtro de novo, a cada leitura. */
export function cssLivre(gravado: string): CssLivre {
  const servido = sanitizarCss(gravado);
  return {
    servido,
    versao: servido === '' ? '' : sha256(servido).slice(0, A.LIMITES.versaoCss),
    filtradoAoServir: servido !== trimPhp(gravado),
  };
}

/**
 * O corpo do css-livre.css: o cabeçalho do PHP e o CSS servido, com
 * `url('uploads/…')` (o único endereço relativo de imagem que a CSP aceita)
 * apontado para a base dos uploads (XA2). O filtro já reescreveu todo url()
 * interno como `url('<endereço>')`.
 */
export function corpoDoCssLivre(config: Pick<Config, 'UPLOADS_URL' | 'LEGACY_URL'>, servido: string): string {
  const base = baseDosUploads(config);
  return (
    CABECALHO_CSS_LIVRE +
    servido.replace(/url\('uploads\/([^']*)'\)/g, (_m, resto: string) => `url('${base}/${resto}')`)
  );
}

/**
 * Branding::bootScript, como arquivo fixo: com as mesmas chaves do PHP
 * (portalTema, portalMenu), a escolha feita no PHP continua valendo depois da
 * virada. Aplicar sempre é inofensivo: o atributo só tem regra na folha da
 * marca com o alternador ligado ou o modo automático, e o menu recolhido só
 * no modo "recolhível".
 */
export const TEMA_INICIAL_JS =
  '(function(){try{var d=document.documentElement;' +
  `var t=localStorage.getItem("${A.CHAVES_LOCAL.tema}");` +
  `if(t==="escuro"||t==="claro"){d.setAttribute("${A.ATRIBUTOS_HTML.tema}",t);}` +
  `if(localStorage.getItem("${A.CHAVES_LOCAL.menu}")==="recolhido"){` +
  `d.setAttribute("${A.ATRIBUTOS_HTML.menu}","recolhido");}` +
  '}catch(e){}})();\n';

/**
 * A marca que a tela usa (MarcaDaTela, §8): nome, logos, cor do tema, modo
 * do tema e do menu e a VERSÃO das folhas (o <link> troca quando a marca
 * muda). As variáveis em si vêm das folhas (XA5).
 */
export function marcaDaTela(
  config: Pick<Config, 'BASE_PATH' | 'UPLOADS_URL' | 'LEGACY_URL' | 'APP_NAME'>,
  lida: MarcaLida,
): Aparencia.MarcaDaTela {
  const v = lida.valores;
  const nome = nomeDe(v, lida.orgName, config.APP_NAME);
  const modoTema = Object.hasOwn(A.MODOS_TEMA, v.theme_mode)
    ? (v.theme_mode as keyof typeof A.MODOS_TEMA)
    : 'claro';
  const modoMenu = Object.hasOwn(A.MODOS_MENU, v.sidebar_mode)
    ? (v.sidebar_mode as keyof typeof A.MODOS_MENU)
    : 'fixo';
  return {
    nome,
    nomeCurto: nomeCurtoDe(v, nome),
    corTema: A.cor(A.corSolidaDoTopo(v), A.PADROES_MARCA.primary),
    topoEscuro: A.topoEscuro(v),
    logoTopo: logoDoTopo(config, v),
    favicon: urlDaImagem(config, v.favicon),
    modoTema,
    alternador: v.theme_toggle === '1',
    modoMenu,
    versao: folhaDaMarca(config, v).versao,
    versaoCssLivre: cssLivre(v.custom_css).versao,
  };
}
