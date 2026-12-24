/**
 * Catálogos da identidade visual (Administração › Aparência): as chaves
 * `brand.*` com os padrões, as listas com os rótulos exatos da tela, os
 * temas prontos e os limites. Origem: core/src/Branding.php (DEFAULTS,
 * FONTS, DENSITIES, SHADOWS, SIDEBAR_MODES, THEME_MODES, HOME_*,
 * LOGIN_LAYOUTS, STATES, TOPBAR_STYLES, POR_UNIDADE, presets()) e
 * core/controllers/admin_appearance.php. Especificação:
 * docs/porte-aparencia.md (AP1, AP4, AP5, AP35, AP40, §3.1, §4).
 *
 * A ordem das chaves importa: é a do arquivo exportado (AP58) e a dos
 * campos gravados. A tabela do teste (packages/shared/test/aparencia.test.ts)
 * foi conferida contra o Branding do PHP 8.4.
 */

/** As 44 chaves `brand.<chave>` com o valor padrão, na ordem de Branding::DEFAULTS (AP1). */
export const PADROES_MARCA = {
  name: '',
  short_name: '',
  logo: '',
  logo_light: '',
  favicon: '',
  login_bg: '',
  login_message: '',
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
  theme_mode: 'claro',
  theme_toggle: '0',
  dark_body_bg: '#0f172a',
  dark_sidebar_bg: '#111827',
  dark_primary: '',
  home_greeting: '1',
  home_title: '',
  home_subtitle: '',
  home_layout: 'cartoes',
  home_columns: '4',
  home_show_desc: '1',
  home_show_icons: '1',
  home_message: '',
  home_message_tone: 'info',
  login_layout: 'centralizado',
  login_card_width: '420',
  login_footer: '',
  custom_css: '',
} as const;

export type ChaveMarca = keyof typeof PADROES_MARCA;

/** As chaves na ordem do PHP. */
export const CHAVES_MARCA = Object.keys(PADROES_MARCA) as ChaveMarca[];

/** Prefixo das chaves em `settings` e as chaves soltas que a área grava (AP1, AP2). */
export const SETTINGS_MARCA = {
  prefixo: 'brand.',
  prefixoUnidade: 'brand.unit.',
  temaEmUso: 'brand.theme_id',
  temaPronto: 'brand.preset',
  nomeDaOrganizacao: 'org_name',
  unidadePadrao: 'default_hospital_id',
} as const;

/** Campos de imagem: nunca vêm do formulário, só do envio (AP40, AP43). */
export const CAMPOS_IMAGEM = ['logo', 'logo_light', 'favicon', 'login_bg'] as const;
export type CampoImagemMarca = (typeof CAMPOS_IMAGEM)[number];

/** Rótulo, ajuda e `accept` de cada campo de imagem (admin_appearance.php:49-73). */
export const IMAGENS_DA_TELA: Record<CampoImagemMarca, { rotulo: string; ajuda: string; aceita: string }> = {
  logo: {
    rotulo: 'Logotipo',
    ajuda: 'Aparece no topo e na tela de login. PNG ou SVG com fundo transparente, altura a partir de 80 px.',
    aceita: 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml',
  },
  logo_light: {
    rotulo: 'Logotipo para fundo escuro',
    ajuda: 'Opcional: versão clara do logotipo, usada quando o topo é escuro.',
    aceita: 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml',
  },
  favicon: {
    rotulo: 'Favicon',
    ajuda: 'Ícone da aba do navegador. PNG quadrado (32×32 ou 64×64), SVG ou ICO.',
    aceita: 'image/png,image/svg+xml,image/x-icon,image/vnd.microsoft.icon',
  },
  login_bg: {
    rotulo: 'Fundo da tela de login',
    ajuda: 'Opcional: imagem de fundo da tela de entrada (uma foto do hospital, por exemplo).',
    aceita: 'image/png,image/jpeg,image/webp',
  },
};

/**
 * MIME real aceito → extensão gravada (Branding::uploadImage). O ICO só no
 * favicon. O SVG só depois da limpeza por lista de permissões (XA3) e só
 * enquanto SVG_ACEITO for verdadeiro.
 */
export const MIME_IMAGEM = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
} as const;
export const MIME_SO_FAVICON = ['image/x-icon', 'image/vnd.microsoft.icon'] as const;

/**
 * Padrão a confirmar pelo dono (docs/porte-aparencia.md §4, item 3): o SVG
 * enviado é aceito depois da limpeza por lista de permissões. Se a revisão
 * achar um furo que não dê para fechar, vira `false` (recusar SVG).
 */
export const SVG_ACEITO = true;

/** Pasta das imagens da marca e o formato do nome gravado (AP43). */
export const PASTA_IMAGENS = 'uploads/branding';
export const NOME_IMAGEM = /^(logo|logo_light|favicon|login_bg)_[0-9a-f]{12}\.(png|jpg|gif|webp|svg|ico)$/;

/** Chaves que uma unidade pode sobrepor (Branding::POR_UNIDADE, AP3). */
export const CHAVES_POR_UNIDADE = [
  'name',
  'short_name',
  'logo',
  'logo_light',
  'favicon',
  'primary',
  'accent',
] as const;
/** As que o cartão da unidade mostra e grava (AP60). */
export const CAMPOS_DA_UNIDADE = ['name', 'primary', 'accent'] as const;

/** Fontes com o rótulo da tela e a pilha CSS (Branding::FONTS, AP4). */
export const FONTES = {
  system: {
    rotulo: 'Padrão do sistema',
    pilha: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  },
  inter: { rotulo: 'Inter / Segoe', pilha: "Inter, 'Segoe UI', system-ui, Roboto, Arial, sans-serif" },
  roboto: { rotulo: 'Roboto', pilha: "Roboto, system-ui, 'Segoe UI', Arial, sans-serif" },
  opensans: { rotulo: 'Open Sans', pilha: "'Open Sans', system-ui, 'Segoe UI', Arial, sans-serif" },
  lato: { rotulo: 'Lato', pilha: "Lato, system-ui, 'Segoe UI', Arial, sans-serif" },
  nunito: { rotulo: 'Nunito', pilha: "'Nunito Sans', Nunito, system-ui, 'Segoe UI', Arial, sans-serif" },
  georgia: { rotulo: 'Georgia (serifada)', pilha: "Georgia, 'Times New Roman', serif" },
} as const;
export type ChaveFonte = keyof typeof FONTES;

/**
 * Padrão a confirmar pelo dono (§4, item 1; XA1): as fontes que o PHP
 * buscava no Google Fonts saem empacotadas no build, nos mesmos pesos
 * (Branding::WEB_FONTS), de `{BASE}/fontes/`. `familia` é o nome do
 * `@font-face`; `pacote`, a dependência de onde os arquivos são copiados.
 */
export const FONTES_EMPACOTADAS = {
  inter: { familia: 'Inter', pacote: '@fontsource/inter', pesos: [400, 500, 600, 700] },
  roboto: { familia: 'Roboto', pacote: '@fontsource/roboto', pesos: [400, 500, 700] },
  opensans: { familia: 'Open Sans', pacote: '@fontsource/open-sans', pesos: [400, 600, 700] },
  lato: { familia: 'Lato', pacote: '@fontsource/lato', pesos: [400, 700] },
  nunito: { familia: 'Nunito Sans', pacote: '@fontsource/nunito-sans', pesos: [400, 600, 700] },
} as const satisfies Partial<
  Record<ChaveFonte, { familia: string; pacote: string; pesos: readonly number[] }>
>;

/** Subconjuntos copiados para `{BASE}/fontes/` (woff2). */
export const SUBCONJUNTOS_FONTE = ['latin', 'latin-ext'] as const;

/**
 * O `unicode-range` de cada subconjunto (os mesmos do @fontsource e do
 * Google Fonts): o navegador só baixa o arquivo do latin-ext quando a página
 * tem um caractere dele.
 */
export const INTERVALOS_UNICODE: Record<(typeof SUBCONJUNTOS_FONTE)[number], string> = {
  latin:
    'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,' +
    'U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext':
    'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,' +
    'U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
};

export const DENSIDADES = {
  compact: { rotulo: 'Compacta', escala: '0.85' },
  normal: { rotulo: 'Normal', escala: '1' },
  comfortable: { rotulo: 'Confortável', escala: '1.15' },
} as const;

export const SOMBRAS = {
  nenhuma: { rotulo: 'Sem sombra', card: 'none', topbar: 'none', hover: '0 0 0 1px var(--portal-border)' },
  suave: {
    rotulo: 'Suave',
    card: '0 1px 2px rgba(16,24,40,.04)',
    topbar: '0 1px 6px rgba(0,0,0,.18)',
    hover: '0 8px 22px rgba(16,24,40,.10)',
  },
  destacada: {
    rotulo: 'Destacada',
    card: '0 2px 10px rgba(16,24,40,.10)',
    topbar: '0 2px 12px rgba(0,0,0,.26)',
    hover: '0 14px 34px rgba(16,24,40,.18)',
  },
} as const;

export const MODOS_MENU = {
  fixo: 'Sempre aberto (padrão)',
  recolhivel: 'Aberto, com botão para recolher em ícones',
  icones: 'Só ícones, abre ao passar o mouse',
} as const;

export const MODOS_TEMA = {
  claro: 'Sempre claro',
  escuro: 'Sempre escuro',
  auto: 'Seguir o aparelho de cada pessoa',
} as const;

export const FORMATOS_INICIO = {
  cartoes: 'Cartões com descrição',
  lista: 'Lista compacta (uma linha por módulo)',
  mosaico: 'Mosaico de ícones grandes',
} as const;

/** Só divisores de 12, para a grade fechar certo (Branding::HOME_COLUMNS). */
export const COLUNAS_INICIO = {
  '2': '2 por linha',
  '3': '3 por linha',
  '4': '4 por linha',
  '6': '6 por linha',
} as const;

export const TONS_MURAL = {
  info: 'Informação (azul claro)',
  primary: 'Cor da marca',
  success: 'Positivo (verde)',
  warning: 'Atenção (amarelo)',
  neutro: 'Neutro (cinza)',
} as const;

/** Classe do alerta de cada tom (auth.php:499-503); desconhecido → alert-info. */
export const CLASSES_TOM: Record<keyof typeof TONS_MURAL, string> = {
  info: 'alert-info',
  primary: 'alert-primary',
  success: 'alert-success',
  warning: 'alert-warning',
  neutro: 'alert-secondary',
};

export const LAYOUTS_ENTRADA = {
  centralizado: 'Cartão centralizado',
  lado_a_lado: 'Imagem de um lado, formulário do outro',
} as const;

export const ESTADOS = {
  success: 'Sucesso / conforme',
  warning: 'Alerta / atenção',
  danger: 'Erro / vencido',
  info: 'Informação',
} as const;
export type Estado = keyof typeof ESTADOS;

/**
 * O rótulo de cada campo de cor, como a tela o escreve (os estados vêm de
 * ESTADOS): o aviso de cor inválida do servidor usa o mesmo texto (revisão 1,
 * web1-01).
 */
export const ROTULOS_DAS_CORES = {
  primary: 'Cor primária',
  accent: 'Cor de destaque',
  body_bg: 'Fundo da área de trabalho',
  sidebar_bg: 'Fundo do menu lateral',
  sidebar_text: 'Texto do menu lateral',
  topbar_bg: 'Cor do topo (opcional)',
  success: ESTADOS.success,
  warning: ESTADOS.warning,
  danger: ESTADOS.danger,
  info: ESTADOS.info,
  dark_body_bg: 'Fundo no tema escuro',
  dark_sidebar_bg: 'Menu no tema escuro',
  dark_primary: 'Cor primária no escuro',
} as const;
export type CampoDeCor = keyof typeof ROTULOS_DAS_CORES;

export const ESTILOS_TOPO = {
  gradient: 'Degradê da cor primária',
  solid: 'Cor sólida',
  dark: 'Escura (grafite)',
  light: 'Clara (branca)',
} as const;

/** Temas prontos (Branding::presets()): só para semear os temas salvos (AP5, AP49). */
export const TEMAS_PRONTOS = {
  padrao: {
    rotulo: 'Azul institucional',
    valores: {
      primary: '#0d5c8f',
      accent: '#0f9d8f',
      topbar_style: 'gradient',
      sidebar_bg: '#ffffff',
      sidebar_text: '#495057',
      body_bg: '#f4f6f9',
    },
  },
  saude: {
    rotulo: 'Verde saúde',
    valores: {
      primary: '#1b7f5a',
      accent: '#0d6efd',
      topbar_style: 'gradient',
      sidebar_bg: '#ffffff',
      sidebar_text: '#495057',
      body_bg: '#f3f8f5',
    },
  },
  teal: {
    rotulo: 'Teal moderno',
    valores: {
      primary: '#0f766e',
      accent: '#f59e0b',
      topbar_style: 'solid',
      sidebar_bg: '#ffffff',
      sidebar_text: '#475569',
      body_bg: '#f5f8f8',
    },
  },
  indigo: {
    rotulo: 'Índigo',
    valores: {
      primary: '#4338ca',
      accent: '#06b6d4',
      topbar_style: 'gradient',
      sidebar_bg: '#ffffff',
      sidebar_text: '#4b5563',
      body_bg: '#f5f5fb',
    },
  },
  bordo: {
    rotulo: 'Bordô',
    valores: {
      primary: '#9d174d',
      accent: '#b45309',
      topbar_style: 'solid',
      sidebar_bg: '#ffffff',
      sidebar_text: '#4b5563',
      body_bg: '#faf5f7',
    },
  },
  grafite: {
    rotulo: 'Grafite (escuro)',
    valores: {
      primary: '#2563eb',
      accent: '#22d3ee',
      topbar_style: 'dark',
      sidebar_bg: '#1f2937',
      sidebar_text: '#cbd5e1',
      body_bg: '#111827',
    },
  },
  contrast: {
    rotulo: 'Alto contraste',
    valores: {
      primary: '#00407a',
      accent: '#b30021',
      topbar_style: 'solid',
      sidebar_bg: '#ffffff',
      sidebar_text: '#1f2937',
      body_bg: '#ffffff',
    },
  },
} as const;

/** Faixas numéricas da validação (Branding::normalizeField; AP40). */
export const FAIXAS = {
  radius: { min: 0, max: 24 },
  sidebar_width: { min: 180, max: 360 },
  topbar_height: { min: 44, max: 88 },
  /** (int) 0 → 16 antes da faixa. */
  font_size: { min: 13, max: 20, seZero: 16 },
  /** (int) 0 → 420 antes da faixa. */
  login_card_width: { min: 340, max: 620, seZero: 420 },
} as const;

/** Passo de cada controle deslizante da tela (admin_appearance.php:610-629, 742-745). */
export const PASSOS = {
  font_size: 1,
  radius: 1,
  sidebar_width: 4,
  topbar_height: 2,
  login_card_width: 10,
} as const;

/** Cortes de texto (Branding::normalizeField) e tetos novos do app (§3.1, XA14). */
export const LIMITES = {
  nome: 120,
  mensagemEntrada: 300,
  rodapeEntrada: 400,
  saudacao: 120,
  linhaDeApoio: 200,
  muralAntesDoFiltro: 4000,
  /** Outra chave conhecida sem regra própria (o `default` do match). */
  outro: 500,
  cssCaracteres: 16384,
  /** O TEXT de settings.setting_value e de audit_log.details. */
  textoBytes: 65535,
  imagemBytes: 2 * 1024 * 1024,
  arquivoTemaBytes: 256 * 1024,
  /**
   * Teto do PUT /aparencia (revisão 1, fid1-01): o PHP corta o CSS em 16 384
   * caracteres e o mural em 4 000 e grava o resto; com 64 KB o app recusava
   * o formulário inteiro a partir de ~60 KB colados. Com 1 MB a normalização
   * corta como o PHP; acima, a recusa tem mensagem própria.
   */
  corpoGravacaoBytes: 1024 * 1024,
  nomeTema: 80,
  /** Base do nome repetido: "<nome até 74> (n)". */
  baseNomeRepetido: 74,
  tentativasNomeRepetido: 50,
  descricaoTema: 255,
  nomeNoRetorno: 40,
  retornosGuardados: 5,
  temasListados: 200,
  /** Versão do CSS livre: os primeiros hexadecimais do SHA-256 do servido. */
  versaoCss: 10,
} as const;

/** Formato do arquivo exportado (AP58). */
export const FORMATO_TEMA = 'tema-plataforma-unificada/1';

/** Classes que o CSS livre pode usar sem medo (surfaces.php:19-28). */
export const CLASSES_ESTAVEIS = {
  '.portal-topbar': 'Barra superior',
  '.portal-sidebar': 'Menu lateral',
  '.portal-sidebar-nav': 'Lista de itens do menu',
  '.portal-main': 'Área de conteúdo',
  '.portal-content': 'Miolo com largura máxima',
  '.portal-module-card': 'Cartão de módulo',
  '.portal-avisos': 'Avisos de canto (notificações)',
  '.portal-bare-card': 'Cartão da tela de login',
} as const;

/** Chaves do localStorage (as mesmas do PHP: a escolha continua depois da virada; AP19–AP21). */
export const CHAVES_LOCAL = {
  tema: 'portalTema',
  menu: 'portalMenu',
} as const;

/** Atributos do <html> que o tema e o menu usam (AP14, AP19, AP21). */
export const ATRIBUTOS_HTML = {
  tema: 'data-portal-theme',
  menu: 'data-portal-sidebar',
  modoMenu: 'data-portal-sidebar-mode',
} as const;

/** Espera da pré-visualização (admin_appearance.php:867; preview.js:134). */
export const ESPERA_PREVIA_MS = { digitando: 350, mudanca: 150 } as const;
