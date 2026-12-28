/**
 * Tradutor de endereços antigos (docs/porte-nucleo.md NC60–NC64; plano da
 * migração total §4.7 e §8.7; webapp/docs/virada.md V25–V27): recebe a query
 * de um `index.php?...` do PHP — de um link gravado em notifications.link, de
 * um favorito, de um e-mail ou de um QR impresso — e devolve o caminho da
 * tela equivalente no app, SEMPRE relativo ao próprio domínio e dentro do
 * BASE_PATH. Fica para sempre: os QR impressos e os links gravados não mudam.
 *
 * Uma função só, sem banco: o sino e a tela geral traduzem na hora de
 * mostrar (o link continua gravado no formato antigo), e a rota pública que
 * o Nginx chama para `/index.php?...` (rotas/enderecosAntigos.ts) usa a
 * mesma, com o código do redirecionamento pelo ENDERECOS_ANTIGOS_PERMANENTE
 * (302 até a limpeza de D+1, 301 depois). Cada módulo registra o seu mapa
 * pelo `enderecosAntigos` do defineModule; aqui moram só o do núcleo
 * (início, notificações, auditoria, o cadastro de layouts e a Aparência, que
 * são do núcleo). A lista completa dos padrões do PHP e o destino de cada um
 * estão em test/diferencial/gabaritos (enderecos-antigos.json e
 * enderecos-esperados.ts), conferidos por tradutor-completo.test.ts.
 *
 * Nada que não tenha rota interna vira destino: módulo ainda não portado,
 * link de outro host, parâmetro inválido → null (a tela fica onde está). O
 * caminho sai conferido pelo contrato CaminhoInterno: nunca `//`, esquema,
 * barra invertida ou espaço, mesmo que um mapa de módulo erre.
 */
import { Nucleo, inteiroPhp } from '@unificar/shared';
import type { ModuloDefinido } from './modulos';

/**
 * Os parâmetros de um index.php?... como o PHP os enxerga em $_GET
 * (parse_str): o último valor de um nome repetido vence; `nome[]` vira lista
 * (aqui: não é texto, e quem pede o texto recebe undefined).
 */
export interface ConsultaAntiga {
  /** $_GET[nome] quando é texto; undefined quando ausente ou lista. */
  texto(nome: string): string | undefined;
  /**
   * isset($_GET[nome]): o nome veio na query, como texto ou como lista. Para
   * a página que trata "veio, mas não é texto válido" diferente de "não veio"
   * (o `from[]=` da limpeza da Manutenção, fid1-01).
   */
  tem(nome: string): boolean;
}

/** O destino que um mapa de módulo devolve: caminho relativo ao BASE_PATH. */
export interface DestinoNoModulo {
  /** Começa por '/', sem o BASE_PATH (ex.: '/documentos/12'). */
  caminho: string;
  /** Parâmetros da query, na ordem; valores vazios ficam de fora. */
  consulta?: ReadonlyArray<readonly [string, string]>;
  /** Falso quando caiu na página inicial do módulo por não haver tela equivalente. */
  exato: boolean;
  /**
   * Fragmento (#...), sem o '#': o token da redefinição de senha (etapa 3,
   * XA2: no fragmento ele não vai ao servidor nem ao log de ninguém) ou o que
   * a tela do app entende (ex.: `msg-120`, a mensagem do chat que o link
   * aponta). Só sai se casar com FRAGMENTO_SEGURO; o resto é descartado.
   */
  fragmento?: string;
}

/**
 * Fragmento que pode seguir no caminho traduzido: o token da redefinição
 * (XA2, só o formato do PHP) ou letras, dígitos, '-' e '_', até 64 (o das telas).
 */
const FRAGMENTO_SEGURO = /^(?:token=[0-9a-f]{64}|[A-Za-z0-9_-]{1,64})$/;

/**
 * Mapa de um módulo. `via` = 'modulo' para `index.php?m=<slug>&...` e
 * 'admin' para `index.php?m=admin&a=module&slug=<slug>&...` (o painel de
 * configuração do módulo na Administração do PHP). `fragmento` = o que vinha
 * depois do '#' no link gravado (sem o '#'), quando havia: o mapa decide se a
 * tela dele o entende (DestinoNoModulo.fragmento).
 */
export type MapaEnderecosAntigos = (
  q: ConsultaAntiga,
  via: 'modulo' | 'admin',
  fragmento?: string,
) => DestinoNoModulo | null;

// ---------------------------------------------------------------------------
// Decodificação como o PHP (php_default_treat_data + php_url_decode)
// ---------------------------------------------------------------------------

const decodificadorUtf8 = new TextDecoder('utf-8');

/** urldecode() do PHP: '+' vira espaço; %XX vira o byte; % solto fica como está. */
export function urldecodePhp(texto: string): string {
  const bytes: number[] = [];
  const cru = new TextEncoder().encode(texto);
  for (let i = 0; i < cru.length; i++) {
    const b = cru[i]!;
    if (b === 0x2b) {
      bytes.push(0x20);
    } else if (b === 0x25 && i + 2 < cru.length && ehHex(cru[i + 1]) && ehHex(cru[i + 2])) {
      bytes.push(parseInt(String.fromCharCode(cru[i + 1]!, cru[i + 2]!), 16));
      i += 2;
    } else {
      bytes.push(b);
    }
  }
  return decodificadorUtf8.decode(new Uint8Array(bytes));
}

function ehHex(b: number | undefined): boolean {
  return (
    b !== undefined && ((b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x46) || (b >= 0x61 && b <= 0x66))
  );
}

/**
 * parse_str() da query (sem o '?' e sem o fragmento): pares separados por
 * '&', nome e valor decodificados; espaço e ponto no nome viram '_' (até o
 * primeiro '['), como o PHP faz ao registrar a variável; nome com '[' vira
 * lista.
 */
export function lerConsultaPhp(query: string): ConsultaAntiga {
  const valores = new Map<string, string | null>();
  for (const par of query.split('&')) {
    if (par === '') continue;
    const i = par.indexOf('=');
    let nome = urldecodePhp(i >= 0 ? par.slice(0, i) : par).replace(/^ +/, '');
    const valor = i >= 0 ? urldecodePhp(par.slice(i + 1)) : '';
    const colchete = nome.indexOf('[');
    const base = (colchete >= 0 ? nome.slice(0, colchete) : nome).replace(/[ .]/g, '_');
    if (base === '' || base.includes('\0')) continue;
    if (colchete >= 0 && nome.indexOf(']', colchete) > colchete) {
      valores.set(base, null);
      continue;
    }
    nome = colchete >= 0 ? base + nome.slice(colchete).replace(/\[/, '_') : base;
    valores.set(nome, valor);
  }
  return {
    texto: (nome) => {
      const v = valores.get(nome);
      return typeof v === 'string' ? v : undefined;
    },
    tem: (nome) => valores.has(nome),
  };
}

// ---------------------------------------------------------------------------
// Leitura de números como o PHP
// ---------------------------------------------------------------------------

/**
 * filter_var($v, FILTER_VALIDATE_INT) (o sanitize_int dos Documentos):
 * espaços das pontas ignorados, sinal opcional, sem zero à esquerda; fora
 * disso → null. Só os positivos interessam a um endereço de tela.
 */
export function inteiroValidoPhp(v: string | undefined): number | null {
  if (v === undefined) return null;
  const t = v.replace(/^[ \t\r\n\v\0]+|[ \t\r\n\v\0]+$/g, '');
  if (!/^[+-]?(?:0|[1-9]\d*)$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** (int) $v do PHP, só os positivos (o (int) $_GET['id'] da Intranet e do núcleo). */
export function inteiroPositivoPhp(v: string | undefined): number | null {
  if (v === undefined) return null;
  const n = inteiroPhp(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** !empty($_GET[x]) do PHP para um texto: nem vazio, nem "0". */
export function naoVazioPhp(v: string | undefined): boolean {
  return v !== undefined && v !== '' && v !== '0';
}

// ---------------------------------------------------------------------------
// Núcleo (NC63) e o cadastro de layouts (NC62, a parte m=admin)
// ---------------------------------------------------------------------------

/** As abas de Administração > E-mail (core_mail_tabs) → o sufixo da rota do app. */
const ABAS_DO_EMAIL: ReadonlyMap<string, string> = new Map([
  ['config', ''],
  ['layout', '/layout'],
  ['test', '/teste'],
  ['inbox', '/recebimento'],
  ['queue', '/fila'],
  ['diag', '/diagnostico'],
  ['log', '/historico'],
]);

/** As telas da Administração do núcleo (etapa 3, docs/porte-administracao.md AD120). */
function mapaDaAdministracao(q: ConsultaAntiga, a: string): DestinoNoModulo | null {
  const id = () => inteiroPositivoPhp(q.texto('id'));
  switch (a) {
    case 'index':
      return { caminho: '/admin', exato: true };
    case 'users':
      return { caminho: '/admin/usuarios', consulta: [['busca', (q.texto('q') ?? '').trim()]], exato: true };
    case 'user_form': {
      const n = id();
      return { caminho: n ? `/admin/usuarios/${n}` : '/admin/usuarios/novo', exato: true };
    }
    case 'user_perms': {
      const n = id();
      return n ? { caminho: `/admin/usuarios/${n}/permissoes`, exato: true } : null;
    }
    case 'groups':
      return { caminho: '/admin/grupos', exato: true };
    case 'group_form': {
      const n = id();
      return { caminho: n ? `/admin/grupos/${n}` : '/admin/grupos/novo', exato: true };
    }
    case 'modules':
      return { caminho: '/admin/modulos', exato: true };
    case 'settings':
      return { caminho: '/admin/configuracoes', exato: true };
    case 'migrations':
      return { caminho: '/admin/atualizacoes', exato: true };
    case 'health':
      return { caminho: '/admin/checkup', exato: true };
    case 'backup':
      // As abas do backup do PHP não existem no app (DA1): a tela de status.
      return { caminho: '/admin/backup', exato: !naoVazioPhp(q.texto('tab')) };
    case 'mailqueue':
      return { caminho: '/admin/email/fila', exato: true };
    case 'mail': {
      // core_mail_tab (C/admin_mail.php:48-52): array_key_exists com a caixa
      // como veio — "LOG" ou "constructor" abrem a Configuração (fid2-04).
      const aba = q.texto('tab') ?? 'config';
      const sufixo = ABAS_DO_EMAIL.get(aba);
      const n = aba === 'log' ? id() : null;
      return { caminho: `/admin/email${sufixo ?? ''}${n ? `/${n}` : ''}`, exato: sufixo !== undefined };
    }
    default:
      // Ações só de POST (as gravações, os temas, o backup): sem destino. A
      // Aparência (etapa 4) tem destino em mapaDoNucleo e o Assistente
      // (etapa 8) em traduzirEnderecoAntigo, antes daqui.
      return null;
  }
}

function mapaDoNucleo(q: ConsultaAntiga, m: string): DestinoNoModulo | null | 'modulo' {
  // index.php:55-58: m vazio e m=auth vão ao mesmo core/controllers/auth.php, que lê a ação de `a`
  // (vazia = 'portal' com sessão, :22-25): index.php?a=forgot é a tela de recuperação (fid2-03 da
  // etapa 3); ação que ele não conhece é 404 (:406-407).
  if (m === '' || m === 'auth') {
    const a = minusculasPhp(q.texto('a') ?? '').replace(/[^a-z0-9_]/g, '');
    // O portal inicial (docs/porte-aparencia.md §3.9). brand_css e manifest
    // são recursos, não telas: sem destino (a rota pública dos endereços antigos
    // responde pelo recurso novo).
    if (a === '' || a === 'portal') return { caminho: '/', exato: true };
    if (a === 'notifications') return { caminho: '/notificacoes', exato: true };
    // Abrir é uma ação (marca como lida): sem equivalente exato (XN1).
    if (a === 'notification_open') return { caminho: '/notificacoes', exato: false };
    // Conta (etapa 3, docs/porte-administracao.md AD120).
    if (a === 'login' || a === 'two_factor') return { caminho: '/entrar', exato: true };
    if (a === 'forgot') return { caminho: '/esqueci-senha', exato: true };
    if (a === 'reset') {
      // XA2: o token (só o formato do PHP) vai no fragmento, nunca na query do app.
      const token = q.texto('token') ?? '';
      return /^[0-9a-f]{64}$/.test(token)
        ? { caminho: '/redefinir-senha', fragmento: `token=${token}`, exato: true }
        : { caminho: '/esqueci-senha', exato: false };
    }
    if (a === 'profile') return { caminho: '/perfil', exato: true };
    if (a === 'security') return { caminho: '/perfil/seguranca', exato: true };
    // Sair é POST no app: o link antigo não sai, vai ao Início.
    if (a === 'logout') return { caminho: '/', exato: false };
    return null;
  }
  if (m === 'admin') {
    // core/controllers/admin.php:31: sem `a`, 'index' (a Visão geral da Administração).
    const a = minusculasPhp(q.texto('a') ?? 'index').replace(/[^a-z0-9_]/g, '');
    if (a === 'index') return { caminho: '/admin', exato: true };
    if (a === 'audit') {
      const modulo = (q.texto('module') ?? '').trim();
      return { caminho: '/admin/auditoria', consulta: [['modulo', modulo]], exato: true };
    }
    if (a === 'layouts') return { caminho: '/admin/layouts', exato: true };
    if (a === 'layout_form') {
      const id = inteiroPositivoPhp(q.texto('id'));
      return { caminho: id ? `/admin/layouts/${id}` : '/admin/layouts/novo', exato: true };
    }
    if (a === 'layout_preview') {
      const id = inteiroPositivoPhp(q.texto('id'));
      return id ? { caminho: `/admin/layouts/${id}/previa`, exato: true } : null;
    }
    // Administração › Aparência (docs/porte-aparencia.md §3.9).
    if (a === 'appearance') return { caminho: '/admin/aparencia', exato: true };
    if (a === 'surfaces') return { caminho: '/admin/aparencia/galeria', exato: true };
    if (a === 'theme_preview') {
      const id = inteiroPositivoPhp(q.texto('id'));
      return id ? { caminho: `/admin/aparencia/temas/${id}/amostra`, exato: true } : null;
    }
    // O download é um gesto: a tela da Aparência, sem equivalente exato.
    if (a === 'appearance_export') return { caminho: '/admin/aparencia', exato: false };
    if (a === 'module') return 'modulo';
    return mapaDaAdministracao(q, a);
  }
  return 'modulo';
}

// ---------------------------------------------------------------------------
// Montagem e conferência da saída (NC64)
// ---------------------------------------------------------------------------

function montar(basePath: string, d: DestinoNoModulo): Nucleo.DestinoTraduzido | null {
  if (!d.caminho.startsWith('/') || d.caminho.startsWith('//')) return null;
  const consulta = (d.consulta ?? [])
    .filter(([, v]) => v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  const fragmento = d.fragmento !== undefined && FRAGMENTO_SEGURO.test(d.fragmento) ? `#${d.fragmento}` : '';
  const caminho = `${basePath}${d.caminho === '/' ? '/' : d.caminho}${consulta ? `?${consulta}` : ''}${fragmento}`;
  const conferido = Nucleo.DestinoTraduzido.safeParse({ caminho, exato: d.exato });
  if (!conferido.success || !conferido.data.caminho.startsWith(`${basePath}/`)) return null;
  return conferido.data;
}

export interface OpcoesTradutor {
  /** O BASE_PATH do app (ex.: '/app'). */
  basePath: string;
  /** Os módulos definidos no app: só eles têm mapa. */
  modulos: readonly ModuloDefinido[];
}

/**
 * A query de um index.php?... (sem o '?' e sem o fragmento) → o destino no
 * app, ou null quando não há rota interna. `fragmento` (sem o '#'): o do link
 * gravado, que só segue se o mapa do módulo o aceitar.
 */
/**
 * preg_replace('/[^a-z0-9_-]/', '', strtolower($v)) do PHP: o strtolower do
 * PHP 8 só troca A–Z (o toLowerCase do JS trocaria também o "K" do Kelvin e
 * o "İ", que o PHP deixa e depois tira). O slug do módulo e a aba do painel
 * de configuração passam por aqui (admin.php:326; fid2-01).
 */
export function nomeNormalizadoPhp(v: string | undefined): string {
  return minusculasPhp(v ?? '').replace(/[^a-z0-9_-]/g, '');
}

/** strtolower() do PHP 8: só A–Z. */
export function minusculasPhp(v: string): string {
  return v.replace(/[A-Z]/g, (c) => c.toLowerCase());
}

export function traduzirEnderecoAntigo(
  query: string,
  opcoes: OpcoesTradutor,
  fragmento?: string,
): Nucleo.DestinoTraduzido | null {
  const q = lerConsultaPhp(query);
  // index.php: o MODULE_SLUG sai de $_GET['m'] com as mesmas regras do PHP
  // (minúsculas, só [a-z0-9_-]); ausente = o portal.
  const m = nomeNormalizadoPhp(q.texto('m'));
  // Meu espaço e Assistente (etapa 8): início — Administração › Assistente
  // (IA) (index.php?m=admin&a=assistente; docs/porte-meu-espaco.md §6): a
  // tela é da etapa das telas do Meu espaço (DMS12); enquanto o módulo está
  // sem telas, nenhum destino, como antes.
  if (m === 'admin' && minusculasPhp(q.texto('a') ?? '').replace(/[^a-z0-9_]/g, '') === 'assistente') {
    const meu = opcoes.modulos.find((x) => x.slug === 'meu');
    return meu && !meu.semTelas
      ? montar(opcoes.basePath, { caminho: '/admin/assistente', exato: true })
      : null;
  }
  // Meu espaço e Assistente (etapa 8): fim
  const nucleo = mapaDoNucleo(q, m);
  if (nucleo === null) return null;
  if (nucleo !== 'modulo') return montar(opcoes.basePath, nucleo);

  const via = m === 'admin' ? 'admin' : 'modulo';
  const slug = via === 'admin' ? nomeNormalizadoPhp(q.texto('slug')) : m;
  const modulo = opcoes.modulos.find((x) => x.slug === slug);
  // módulo sem telas no app ainda (semTelas): nenhum destino interno
  if (!modulo?.enderecosAntigos || modulo.semTelas) return null;
  const d = modulo.enderecosAntigos(q, via, fragmento);
  return d ? montar(opcoes.basePath, d) : null;
}

export interface OpcoesDoLink extends OpcoesTradutor {
  /** O APP_URL: um link absoluto só é nosso se for deste host. */
  appUrl: string;
}

/**
 * O destino de um link gravado em notifications.link (NC16): relativo
 * (`index.php?...`, `/index.php?...`) ou absoluto do mesmo host
 * (`http(s)://<host>[/<pasta>]/index.php?...`), com ou sem fragmento (que só
 * segue se o mapa do módulo o entender: o `#msg-N` das menções do chat). Link
 * de outro host, sem `index.php` ou vazio → null.
 */
export function destinoDoLink(link: string | null, opcoes: OpcoesDoLink): Nucleo.DestinoTraduzido | null {
  const bruto = (link ?? '').trim();
  if (bruto === '' || /[\s\\]/.test(bruto)) return null;
  const cerquilha = bruto.indexOf('#');
  const semFragmento = cerquilha >= 0 ? bruto.slice(0, cerquilha) : bruto;
  const fragmento = cerquilha >= 0 ? bruto.slice(cerquilha + 1) : undefined;
  let resto: string;
  if (/^https?:\/\//i.test(semFragmento)) {
    let url: URL;
    let nosso: URL;
    try {
      url = new URL(semFragmento);
      nosso = new URL(opcoes.appUrl);
    } catch {
      return null;
    }
    if (url.hostname.toLowerCase() !== nosso.hostname.toLowerCase() || url.username || url.password) {
      return null;
    }
    if (!/(?:^|\/)index\.php$/.test(url.pathname)) return null;
    resto = url.search.replace(/^\?/, '');
  } else {
    const m = /^\/?index\.php(?:\?(.*))?$/.exec(semFragmento);
    if (!m) return null;
    resto = m[1] ?? '';
  }
  return traduzirEnderecoAntigo(resto, opcoes, fragmento);
}
