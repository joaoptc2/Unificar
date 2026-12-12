/**
 * U1 das correções urgentes da migração total (docs/correcoes-legado.md):
 * o QR da tela "Senha e 2FA" do PHP é desenhado na própria página.
 *
 * Antes, a view montava <img src="https://api.qrserver.com/v1/create-qr-code/
 * ?data=otpauth://totp/...&secret=...">: ao abrir a etapa de configuração, o
 * navegador de cada pessoa mandava a um serviço de terceiros o segredo do
 * TOTP, o e-mail dela e o nome do portal. Agora o QR sai da biblioteca
 * qrcode-generator 1.4.4 (MIT), guardada em assets/core/vendor e servida pela
 * mesma origem, e de assets/core/twofa-qr.js; e a tela carrega o Bootstrap e
 * os ícones das cópias em assets/core/vendor, não do CDN do layout.
 *
 *  - HTML (php -S + cliente com cookie): a página não cita host nenhum além
 *    da origem; nenhuma URL leva o segredo, o e-mail ou "otpauth"; os scripts
 *    são da mesma origem e cada arquivo servido é o conferido (SHA-256 abaixo);
 *  - navegador (Chromium): nenhuma requisição sai da origem; o QR desenhado,
 *    lido pixel a pixel e decodificado aqui (test/apoio/lerQr.ts), é a URI
 *    otpauth que o Core\Totp monta; e o código de 6 dígitos tirado do segredo
 *    DO QR ativa o 2FA — o caminho de quem usa o autenticador;
 *  - um segredo em configuração gerado pela tela de antes (a chave antiga da
 *    sessão, que sobrevive à publicação) é descartado: não aparece nem ativa;
 *  - a consulta de produção lista as contas cuja última ativação não tem a
 *    marca da tela nova ({"qr":"local"} na auditoria), sem depender de hora.
 *
 * Dados fictícios (prefixo u1qr_, e-mail @example.com), apagados no fim; as
 * sessões do PHP ficam numa pasta temporária do teste, apagada no fim.
 */
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { lerMatriz, matrizDaImagem } from '../apoio/lerQr';
import { ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

// Tipos mínimos do DOM para o código que roda dentro do navegador (o tsconfig da API não tem a lib DOM).
interface Imagem {
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  decode(): Promise<void>;
}
interface Contexto2d {
  drawImage(i: Imagem, x: number, y: number): void;
  getImageData(x: number, y: number, l: number, a: number): { data: ArrayLike<number> };
}
declare const Image: new () => Imagem;
declare const document: {
  createElement(t: 'canvas'): { width: number; height: number; getContext(t: '2d'): Contexto2d };
  fonts: { ready: Promise<unknown>; check(fonte: string): boolean };
};
declare function getComputedStyle(e: unknown): { display: string };

const P = 'u1qr_';
const SENHA = 'Senha@Forte1';
const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const SEGURANCA = 'index.php?m=auth&a=security';
const BIBLIOTECA = 'assets/core/vendor/qrcode-generator-1.4.4/qrcode.js';
/**
 * SHA-256 de cada arquivo de terceiros que a tela usa, copiados sem alteração
 * dos pacotes do npm (procedência e conferência no ORIGEM.txt de cada pasta).
 */
const CONFERIDOS: Record<string, string> = {
  [BIBLIOTECA]: '18ae399f81182bc9de916e9c77b195df20cc58d6f2d55a62b085a299f1bf1780',
  'assets/core/vendor/bootstrap-5.3.2/bootstrap.min.css':
    '3017df4a76db5f01c2b99b603d88b03106df13bcfe18e67b7c13c2341d3a67df',
  'assets/core/vendor/bootstrap-5.3.2/bootstrap.bundle.min.js':
    '82f64f62bb03c1bc1824b0f9c9e05f70dba33e146818e63cdf5c306c8cf3dedd',
  'assets/core/vendor/bootstrap-icons-1.11.3/bootstrap-icons.min.css':
    'f643d6fe7e679f9de3e16311600c5ef5cd6b098f7a3a8828fcc29255d2b33e62',
  'assets/core/vendor/bootstrap-icons-1.11.3/fonts/bootstrap-icons.woff2':
    '476adf42b40325098fcfa8b36ab3e769186bb4f6ce6a249753e2e1a9c22bf99e',
};
/** Segredo "da tela de antes" (fictício), posto na chave antiga da sessão. */
const SEGREDO_PENDENTE_ANTIGO = 'U1QRPENDENTEANTIGOU1QRPENDENTEAA';

let amb: AmbienteTeste;
let php: ServidorPhp;
let navegador: Browser;

const email = (nome: string) => `${P}${nome}.pessoa.ficticia@example.com`;

/** A URI que o PHP monta para este segredo (Core\Totp::provisioningUri, com a marca do portal). */
function uriEsperada(segredo: string, conta: string): string {
  return execFileSync(
    process.env.PHP_BIN ?? 'php',
    [
      '-r',
      `require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
       echo Core\\Totp::provisioningUri($argv[1], $argv[2], Core\\Branding::name());`,
      '--',
      segredo,
      conta,
    ],
    { cwd: RAIZ, encoding: 'utf8', env: { ...process.env, UNIFICAR_DB_NAME: BANCO } },
  );
}

/** Código TOTP (RFC 6238: SHA-1, 6 dígitos, 30 s) — o que o aplicativo autenticador mostraria. */
function totp(base32: string, agora = Date.now()): string {
  const alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...base32].map((ch) => alfabeto.indexOf(ch).toString(2).padStart(5, '0')).join('');
  const chave = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(Math.floor(agora / 30_000)));
  const h = createHmac('sha1', chave).update(contador).digest();
  const o = h[h.length - 1]! & 0x0f;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Toda URL absoluta (http, https ou //host) citada no HTML. */
function urlsAbsolutas(html: string): string[] {
  const absolutas = [...html.matchAll(/https?:\/\/[^\s"'<>)\\]+/g)].map((m) => m[0]);
  const semEsquema = [
    ...html.matchAll(/(?:src|href|action|srcset|poster|data)\s*=\s*["']?(\/\/[^\s"'<>]+)/gi),
  ].map((m) => `https:${m[1]!}`);
  return [...absolutas, ...semEsquema].map((u) => u.replace(/&amp;/g, '&'));
}

/** Roda um arquivo de sql/consultas com o cliente mariadb, como o dono rodaria (opcional: @publicacao). */
function consultaDeProducao(arquivo: string, publicacao?: string): string {
  const conexao = [
    ...(process.env.DB_HOST ? ['-h', process.env.DB_HOST, '-P', process.env.DB_PORT ?? '3306'] : []),
    '-u',
    process.env.DB_USER ?? 'root',
    ...(process.env.DB_PASSWORD ? [`-p${process.env.DB_PASSWORD}`] : []),
  ];
  const init = publicacao ? [`--init-command=SET @publicacao='${publicacao}'`] : [];
  return execFileSync('mariadb', [...init, ...conexao, BANCO], {
    input: readFileSync(join(RAIZ, arquivo)),
    encoding: 'utf8',
  });
}

/** As linhas (por coluna) do resultado que começa com o cabeçalho dado. */
function linhasDoBloco(saida: string, cabecalho: string): Record<string, string>[] {
  const linhas = saida.split('\n');
  const i = linhas.indexOf(cabecalho);
  if (i < 0) return [];
  const nomes = cabecalho.split('\t');
  const r: Record<string, string>[] = [];
  for (const l of linhas.slice(i + 1)) {
    const v = l.split('\t');
    if (v.length !== nomes.length || !/^\d+$/.test(v[0]!)) break;
    r.push(Object.fromEntries(nomes.map((n, k) => [n, v[k]!])));
  }
  return r;
}

const leva = (u: string, ...trechos: string[]) => {
  const d = decodeURIComponent(u);
  return trechos.some((t) => u.includes(t) || d.includes(t));
};

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  await limparTentativas(amb.deps);
  for (const nome of ['html', 'nav', 'pendente']) {
    await criarUsuario(amb.deps.banco.db, { username: `${P}${nome}`, senha: SENHA, email: email(nome) });
  }
  php = await ServidorPhp.iniciar(BANCO, {}, { sessoesProprias: true });
  navegador = await chromium.launch({ chromiumSandbox: false });
}, 60_000);

afterAll(async () => {
  await navegador?.close();
  await php?.parar();
  if (amb) {
    await limparFixtures(amb.deps.banco.db, P);
    await amb.encerrar();
  }
});

describe('Senha e 2FA: o QR do autenticador é feito na própria página (U1)', () => {
  it('HTML: nenhum host externo na página do 2FA e o segredo em nenhuma URL de terceiro', async () => {
    const c = new ClientePhp(php.url);
    await c.entrar(`${P}html`, SENHA);
    await c.get(SEGURANCA);
    const r = await c.postar('index.php?m=auth&a=twofa_setup', {});
    expect(r.status).toBe(302);
    const html = r.corpo;
    const segredo = /font-monospace[^>]*>([A-Z2-7]{32})</.exec(html)?.[1];
    expect(segredo, 'a chave para digitar continua na página').toBeDefined();

    const origem = new URL(php.url).host;
    const externas = urlsAbsolutas(html).filter((u) => new URL(u).host !== origem);
    const comDado = externas.filter((u) => leva(u, segredo!, email('html'), 'otpauth'));
    expect(comDado, 'URL de outro host com o segredo, o e-mail ou a URI otpauth').toEqual([]);
    expect(html).not.toContain('qrserver');
    // A página inteira (não só o cartão): nenhum host além da origem — nem o CDN do layout.
    expect(externas, 'host externo na página de configuração do 2FA').toEqual([]);

    // O cartão do 2FA inteiro (do título ao fim do conteúdo): nenhum host além da origem.
    const inicio = html.indexOf('Verificação em duas etapas (2FA)');
    const cartao = html.slice(inicio, html.indexOf('</main>', inicio));
    expect(inicio).toBeGreaterThan(0);
    expect(cartao).toContain('id="twofa-qr"');
    expect(urlsAbsolutas(cartao).filter((u) => new URL(u).host !== origem)).toEqual([]);
    expect(cartao).not.toMatch(/<img\b/i);

    // A URI vai num atributo da própria página, igual à que o Core\Totp monta.
    const atributo = /id="twofa-qr"[^>]*data-otpauth="([^"]+)"/.exec(html)?.[1]?.replace(/&amp;/g, '&');
    expect(atributo).toBe(uriEsperada(segredo!, email('html')));

    // Os scripts e estilos: todos da mesma origem; os do QR e do Bootstrap estão lá.
    const recursos = [
      ...html.matchAll(/<script[^>]+src="([^"]+)"/g),
      ...html.matchAll(/<link[^>]+href="([^"]+)"/g),
    ].map((m) => m[1]!.replace(/&amp;/g, '&'));
    for (const r of recursos) expect(new URL(r, php.url).host, r).toBe(origem);
    expect(recursos.filter((r) => /qrcode-generator|twofa-qr/.test(r))).toHaveLength(2);
    expect(recursos.filter((r) => /vendor\/bootstrap(-icons)?-/.test(r))).toHaveLength(3);
    // Cada arquivo de terceiros, no repositório e como o PHP o serve, é o conferido.
    for (const [arquivo, sha] of Object.entries(CONFERIDOS)) {
      const servido = await c.baixar(arquivo);
      expect(servido.status, arquivo).toBe(200);
      expect(createHash('sha256').update(servido.bytes).digest('hex'), arquivo).toBe(sha);
      expect(
        createHash('sha256')
          .update(readFileSync(join(RAIZ, arquivo)))
          .digest('hex'),
        arquivo,
      ).toBe(sha);
    }
  });

  it('um segredo em configuração da tela de antes (chave antiga da sessão) é descartado: não aparece nem ativa', async () => {
    // A sessão sobrevive à publicação (8 h de inatividade): quem clicou em "Configurar 2FA" na
    // tela de antes tem na sessão um segredo que JÁ foi ao serviço externo. Ele não pode ser
    // mostrado de novo nem ativado — senão a ativação, já na tela nova, contaria como segura.
    const c = new ClientePhp(php.url);
    await c.entrar(`${P}pendente`, SENHA);
    const id = c.cookie('portal_sess');
    expect(id, 'cookie da sessão do PHP').toMatch(/^[\w,-]+$/);
    const arquivo = join(php.pastaSessoes!, `sess_${id!}`);
    appendFileSync(arquivo, `2fa_setup_secret|s:32:"${SEGREDO_PENDENTE_ANTIGO}";`);

    const tela = await c.get(SEGURANCA);
    expect(tela.status).toBe(200);
    expect(tela.corpo, 'o segredo da tela de antes não volta à página').not.toContain(
      SEGREDO_PENDENTE_ANTIGO,
    );
    expect(tela.corpo).toContain('Configurar 2FA');
    expect(tela.corpo).not.toContain('id="twofa-qr"');
    expect(readFileSync(arquivo, 'utf8'), 'a chave antiga sai da sessão').not.toContain('2fa_setup_secret|');

    // Mesmo se a página antiga ainda estiver aberta numa aba: o código desse segredo não ativa.
    appendFileSync(arquivo, `2fa_setup_secret|s:32:"${SEGREDO_PENDENTE_ANTIGO}";`);
    const r = await c.postar('index.php?m=auth&a=twofa_activate', { code: totp(SEGREDO_PENDENTE_ANTIGO) });
    expect(r.avisos.map((a) => a.texto)).toContain('Código inválido — o 2FA não foi ativado.');
    const [[conta]] = (await amb.deps.banco.db.execute(
      sql`SELECT two_factor_enabled, two_factor_secret FROM users WHERE username = ${`${P}pendente`}`,
    )) as unknown as [[{ two_factor_enabled: number; two_factor_secret: string | null }]];
    expect(conta.two_factor_enabled).toBe(0);
    expect(conta.two_factor_secret).toBeNull();
    expect(readFileSync(arquivo, 'utf8')).not.toContain(SEGREDO_PENDENTE_ANTIGO);
  });

  it('navegador: nada sai da origem com o segredo; o QR desenhado decodifica para a URI e o código dele ativa o 2FA', async () => {
    const ctx = await navegador.newContext({
      locale: 'pt-BR',
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 1,
    });
    // Tudo o que não é do php -S é anotado e respondido aqui: nenhuma requisição sai da máquina.
    const externas: string[] = [];
    await ctx.route('**/*', (rota) => {
      const u = rota.request().url();
      if (u.startsWith(`${php.url}/`)) return rota.continue();
      externas.push(u);
      return rota.fulfill({ status: 404, body: '' });
    });
    const page = await ctx.newPage();
    const erros: string[] = [];
    page.on('pageerror', (e) => erros.push(String(e)));
    try {
      await page.goto(`${php.url}/index.php?m=auth&a=login`);
      await page.locator('input[name="login"]').fill(`${P}nav`);
      await page.locator('input[name="password"]').fill(SENHA);
      await Promise.all([
        page.waitForURL((u) => !u.search.includes('a=login')),
        page.locator('form[action*="do_login"] button').click(),
      ]);
      // Daqui em diante, só o que a tela "Senha e 2FA" pede (o login e o painel usam o layout com CDN).
      externas.length = 0;
      await page.goto(`${php.url}/${SEGURANCA}`);
      await Promise.all([
        page.waitForURL(/a=security/),
        page.getByRole('button', { name: 'Configurar 2FA' }).click(),
      ]);
      await page.waitForLoadState('load');
      const segredo = ((await page.locator('.font-monospace').first().textContent()) ?? '').trim();
      expect(segredo).toMatch(/^[A-Z2-7]{32}$/);

      const vazou = externas.filter((u) => /qrserver/.test(u) || leva(u, segredo, email('nav'), 'otpauth'));
      expect(vazou, 'requisição a outro host com o segredo do 2FA').toEqual([]);
      expect(externas, 'requisição a outro host na página de configuração do 2FA').toEqual([]);
      // O Bootstrap e os ícones locais carregaram mesmo: a classe .d-inline-block do contêiner do
      // QR vale e a fonte dos ícones (bi-shield-lock do título) está pronta.
      expect(await page.locator('#twofa-qr').evaluate((e) => getComputedStyle(e).display)).toBe(
        'inline-block',
      );
      expect(
        await page.evaluate(async () => {
          await document.fonts.ready;
          return document.fonts.check('16px bootstrap-icons');
        }),
      ).toBe(true);

      const qr = page.locator('#twofa-qr svg');
      await qr.waitFor({ timeout: 5000 });
      const png = await qr.screenshot();
      const { largura, altura, cinza } = await page.evaluate(async (b64: string) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const tela = document.createElement('canvas');
        tela.width = img.naturalWidth;
        tela.height = img.naturalHeight;
        const g = tela.getContext('2d');
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, tela.width, tela.height).data;
        const tons: number[] = [];
        for (let i = 0; i < d.length; i += 4)
          tons.push(Math.round(0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!));
        return { largura: tela.width, altura: tela.height, cinza: tons };
      }, png.toString('base64'));
      const lida = lerMatriz(matrizDaImagem(cinza, largura, altura));
      expect(lida).toBe(uriEsperada(segredo, email('nav')));

      // O autenticador lê o QR e gera o código: o portal aceita e ativa o 2FA.
      const doQr = new URL(lida).searchParams.get('secret')!;
      expect(doQr).toBe(segredo);
      await page.locator('input[name="code"]').fill(totp(doQr));
      await Promise.all([
        page.waitForURL(/a=security/),
        page.getByRole('button', { name: 'Ativar 2FA' }).click(),
      ]);
      expect(await page.locator('.alert-success').first().textContent()).toContain(
        'Verificação em duas etapas ativada.',
      );
      expect(await page.locator('.badge.text-bg-success').first().textContent()).toBe('Ativo');
      expect(erros).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  it('consulta de produção: lista por id as contas cuja última ativação não tem a marca da tela nova', async () => {
    const db = amb.deps.banco.db;
    // Ativou pela tela de antes (registro sem a marca), ativou sem registro na auditoria, e ativou
    // pela tela nova (a marca {"qr":"local"}) DEPOIS de uma ativação antiga — só a última conta.
    const antigo = await criarUsuario(db, {
      username: `${P}antigo`,
      senha: SENHA,
      email: email('antigo'),
      segredo2fa: 'JBSWY3DPEHPK3PXP',
    });
    const semRegistro = await criarUsuario(db, {
      username: `${P}semreg`,
      senha: SENHA,
      email: email('semreg'),
      segredo2fa: 'JBSWY3DPEHPK3PXP',
    });
    const refez = await criarUsuario(db, {
      username: `${P}refez`,
      senha: SENHA,
      email: email('refez'),
      segredo2fa: 'JBSWY3DPEHPK3PXP',
    });
    // Horários "do futuro" e do passado de propósito: a consulta não depende de hora nem de fuso.
    await db.execute(sql`INSERT INTO audit_log (user_id, module, action, entity, entity_id, details, created_at) VALUES
      (${antigo}, NULL, '2fa.enable', 'users', ${String(antigo)}, NULL, '2030-01-10 10:00:00'),
      (${refez}, NULL, '2fa.enable', 'users', ${String(refez)}, NULL, '2026-01-10 10:00:00'),
      (${refez}, NULL, '2fa.disable', 'users', ${String(refez)}, NULL, '2026-02-10 10:00:00'),
      (${refez}, NULL, '2fa.enable', 'users', ${String(refez)}, '{"qr":"local"}', '2026-02-10 10:05:00')`);
    const [[nav]] = (await db.execute(
      sql`SELECT id, two_factor_enabled FROM users WHERE username = ${`${P}nav`}`,
    )) as unknown as [[{ id: number; two_factor_enabled: number }]];
    // A ativação pela tela (teste do navegador) gravou a marca na auditoria.
    const [marcas] = (await db.execute(
      sql`SELECT details FROM audit_log WHERE action = '2fa.enable' AND user_id = ${nav.id}`,
    )) as unknown as [{ details: string | null }[]];
    expect(marcas.map((m) => m.details)).toEqual(['{"qr":"local"}']);

    const saida = consultaDeProducao('sql/consultas/2fa-qr-externo-producao.sql');
    const ids = linhasDoBloco(saida, 'user_id\tis_admin\tactive\tativado_em').map((l) => Number(l.user_id));
    expect(ids).toContain(antigo);
    expect(ids).toContain(semRegistro);
    expect(ids).not.toContain(refez);
    if (nav.two_factor_enabled) expect(ids).not.toContain(nav.id);
    // O mesmo com @publicacao de antes (o parâmetro antigo não muda mais nada).
    expect(consultaDeProducao('sql/consultas/2fa-qr-externo-producao.sql', '2020-01-01 00:00:00')).toBe(
      saida,
    );
    // Nada de nome, e-mail ou segredo na saída.
    expect(saida).not.toMatch(/@example\.com|pessoa\.ficticia|Pessoa u1qr_|JBSWY3DPEHPK3PXP/);
  });
});
