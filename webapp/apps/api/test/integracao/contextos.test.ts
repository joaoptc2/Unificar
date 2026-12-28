/**
 * Garantias ESTRUTURAIS da árvore de contextos:
 *  - o contexto SEM RASTRO não tem nenhum hook nem decorator do autenticado,
 *    não escreve log, não lê nem renova sessão, não enxerga IP, cookie ou
 *    user-agent, e não deixa sair Set-Cookie;
 *  - o contexto ESTÁTICO serve o shell com cache correto, cai no index.html
 *    para rotas do React Router e não engole 404 de API.
 */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defineModule } from '../../src/nucleo/modulos';
import { intranet } from '../../src/modulos/intranet/modulo';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, entrar } from '../apoio/http';

const P = 'tctx_';
const SENHA = 'Senha@Forte1';

describe('contexto SEM RASTRO', () => {
  let amb: AmbienteTeste;
  const linhasDeLog: string[] = [];
  const destino = new Writable({
    write(pedaco: Buffer, _enc, feito) {
      linhasDeLog.push(pedaco.toString());
      feito();
    },
  });

  // O canal de denúncias do RH, como ele vai se registrar na migração.
  const rh = defineModule({
    slug: 'rh',
    menu: () => [],
    rotasSemRastro: async (app) => {
      app.post('/denuncia', { config: { public: true } }, async (req, reply) => {
        reply.setCookie('rastreio', 'nao-pode-sair');
        req.log.info({ ip: req.ip }, 'tentativa de log dentro do sem rastro');
        return {
          temContexto: req.contextoAutenticado !== undefined,
          temDecorator: 'contextoAutenticado' in req,
          ip: req.ip,
          ips: req.ips ?? [],
          cookies: req.cookies,
          userAgent: req.headers['user-agent'] ?? null,
          encaminhado: req.headers['x-forwarded-for'] ?? null,
        };
      });
    },
  });

  beforeAll(async () => {
    amb = await montarAmbiente({ modulos: [intranet, rh], logger: { level: 'trace', stream: destino } });
    await limparFixtures(amb.deps.banco.db, P);
    await criarUsuario(amb.deps.banco.db, { username: `${P}func`, senha: SENHA });
  });

  afterAll(async () => {
    await limparFixtures(amb.deps.banco.db, P);
    await limparTentativas(amb.deps);
    await amb.encerrar();
  });

  it('os hooks do autenticado não existem na rota sem rastro', () => {
    const mapa = amb.app.printRoutes({ includeHooks: true, commonPrefix: false });
    // Os hooks de uma rota são as linhas "•" logo abaixo dela, até o próximo
    // nó da árvore (├── / └──, em qualquer nível). A árvore aninha os
    // caminhos que têm um nó em comum (o curinga 404 do sem rastro cria um
    // em /sem-rastro/), por isso a rota é procurada pelo final do caminho.
    const bloco = (rota: string) => {
      const i = mapa.indexOf(rota);
      expect(i, rota).toBeGreaterThanOrEqual(0);
      const resto = mapa.slice(i + rota.length);
      const fim = resto.search(/\n[│ ]*[├└]── /);
      return fim === -1 ? resto : resto.slice(0, fim);
    };
    const doAutenticado = [
      'carregarSessaoAutenticada',
      'conferirCsrf',
      'exigirTrocaDeSenha',
      'conferirPermissao',
    ];
    const me = bloco('/app/api/auth/me (GET)');
    const denuncia = bloco('rh/denuncia (POST)');
    for (const h of doAutenticado) {
      expect(me).toContain(h);
      expect(denuncia).not.toContain(h);
    }
    expect(denuncia).toContain('apagarIdentificadores');
    expect(denuncia).toContain('semCookies');
  });

  it('não lê sessão, não vê IP/cookie/user-agent, não marca o navegador e não escreve log', async () => {
    const { sessao } = await entrar(amb.app, `${P}func`, SENHA);
    // TTL da sessão encurtado: se a rota tocasse a sessão, ele voltaria a 8 h.
    const prefixo = amb.deps.config.REDIS_PREFIX;
    const [chave] = (await amb.deps.redis.keys(`${prefixo}sess:*`)).map((c) => c.slice(prefixo.length));
    await amb.deps.redis.pexpire(chave!, 60_000);

    linhasDeLog.length = 0;
    const r = await amb.app.inject({
      method: 'POST',
      url: `${API}/sem-rastro/rh/denuncia`,
      payload: { relato: 'texto' },
      cookies: { unificar_sessao: sessao!.cookie },
      headers: { 'x-forwarded-for': '198.51.100.7', 'user-agent': 'Navegador-Identificavel/1.0' },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({
      temContexto: false,
      temDecorator: false,
      ip: '0.0.0.0',
      ips: [],
      cookies: {},
      userAgent: null,
      encaminhado: null,
    });
    expect(r.headers['set-cookie']).toBeUndefined();
    expect(r.headers['cache-control']).toBe('no-store');
    expect(linhasDeLog.join('')).toBe('');
    expect(await amb.deps.redis.pttl(chave!)).toBeLessThanOrEqual(60_000);

    // Controle: fora do sem rastro, o log de acesso existe (o captador funciona).
    await amb.app.inject({ method: 'GET', url: `${API}/healthz` });
    expect(linhasDeLog.join('')).toContain('/app/api/healthz');
  });
});

describe('contexto ESTÁTICO (build do web)', () => {
  let amb: AmbienteTeste;
  let dist: string;

  beforeAll(async () => {
    dist = await mkdtemp(join(tmpdir(), 'unificar-dist-'));
    await mkdir(join(dist, 'assets'));
    await writeFile(join(dist, 'index.html'), '<!doctype html><title>shell</title>');
    await writeFile(join(dist, 'assets', 'app-abc123.js'), 'console.log(1)');
    await writeFile(join(dist, 'assets', 'app-abc123.js.map'), '{"version":3,"sources":["segredo.ts"]}');
    await writeFile(join(dist, 'sw.js.map'), '{"version":3}');
    await writeFile(join(dist, 'sw.js'), '// sw');
    amb = await montarAmbiente({ extra: { WEB_DIST: dist } });
  });

  afterAll(async () => {
    await amb.encerrar();
    await rm(dist, { recursive: true, force: true });
  });

  const get = (url: string) => amb.app.inject({ method: 'GET', url });

  it('assets com hash são imutáveis; index.html e sw.js revalidam', async () => {
    const asset = await get('/app/assets/app-abc123.js');
    expect(asset.statusCode).toBe(200);
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    for (const url of ['/app/', '/app/sw.js']) {
      const r = await get(url);
      expect(r.statusCode).toBe(200);
      expect(r.headers['cache-control']).toBe('no-cache');
    }
  });

  it('rota do React Router cai no shell; API desconhecida continua 404 em JSON', async () => {
    const spa = await get('/app/intranet/documentos');
    expect(spa.statusCode).toBe(200);
    expect(spa.body).toContain('<title>shell</title>');
    expect(spa.headers['content-security-policy']).toContain("default-src 'self'");
    const api = await get('/app/api/rota-que-nao-existe');
    expect(api.statusCode).toBe(404);
    expect(api.json().erro).toBe('nao_encontrado');
  });

  it('não sai da pasta do build', async () => {
    const r = await get('/app/..%2f..%2fetc%2fpasswd');
    expect(r.body).not.toContain('root:');
  });

  it('mapas de código não saem nem por outro nome do mesmo arquivo (pdf-08, seg-12)', async () => {
    for (const url of [
      '/app/assets/app-abc123.js.map',
      '/app/assets/app-abc123.js.map/',
      '/app/assets/app-abc123.js.map%2F',
      '/app/assets/app-abc123.js.map/.',
      '/app/assets/APP-ABC123.JS.MAP',
      '/app/sw.js.map/',
    ]) {
      const r = await get(url);
      expect(r.statusCode, url).toBe(404);
      expect(r.body, url).not.toContain('"version":3');
    }
    // e um arquivo comum também só pelo nome canônico
    for (const url of [
      '/app/assets/app-abc123.js/',
      '/app/assets/app-abc123.js/.',
      '/app/assets//app-abc123.js',
    ]) {
      expect((await get(url)).statusCode, url).toBe(404);
    }
  });

  it('arquivo que não existe sob /app/assets (ou com extensão) é 404, não o shell com 200 (web-20)', async () => {
    for (const url of [
      '/app/assets/Editor-ANTIGO.js',
      '/app/assets/qualquer.css',
      '/app/icones/nao-existe.png',
    ]) {
      const r = await get(url);
      expect(r.statusCode, url).toBe(404);
      expect(r.headers['content-type'], url).not.toContain('text/html');
    }
    // as rotas do app continuam no shell
    expect((await get('/app/intranet/editor/12')).statusCode).toBe(200);
    expect((await get('/app/publico/intranet/documento')).statusCode).toBe(200);
  });

  it('manifesto do PWA com o nome da marca e os ícones', async () => {
    const r = await get('/app/manifest.webmanifest');
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toContain('application/manifest+json');
    const m = r.json();
    expect(m).toMatchObject({ start_url: '/app/', scope: '/app/', display: 'standalone', lang: 'pt-BR' });
    expect(m.name).toBeTruthy();
    expect(m.icons.map((i: { purpose: string }) => i.purpose)).toEqual(['any', 'any', 'maskable']);
  });
});

// parte (c) do RH: início — as telas do canal de denúncias no contexto
// estático (docs/porte-rh-parte-c.md §3.8, §16 Deploy): o mesmo shell, numa
// rota sem log nenhum, sem cache e só para nomes de tela.
describe('contexto ESTÁTICO × telas do canal de denúncias (parte c do RH)', () => {
  let amb: AmbienteTeste;
  let dist: string;
  const linhasDeLog: string[] = [];
  const destino = new Writable({
    write(pedaco: Buffer, _enc, feito) {
      linhasDeLog.push(pedaco.toString());
      feito();
    },
  });

  beforeAll(async () => {
    dist = await mkdtemp(join(tmpdir(), 'unificar-dist-canal-'));
    await mkdir(join(dist, 'assets'));
    await writeFile(join(dist, 'index.html'), '<!doctype html><title>shell</title>');
    await writeFile(join(dist, 'assets', 'app-abc123.js'), 'console.log(1)');
    amb = await montarAmbiente({ extra: { WEB_DIST: dist }, logger: { level: 'trace', stream: destino } });
  });

  afterAll(async () => {
    await amb.encerrar();
    await rm(dist, { recursive: true, force: true });
  });

  const get = (url: string) =>
    amb.app.inject({ method: 'GET', url, headers: { 'x-forwarded-for': '198.51.100.9' } });

  it('as telas do canal saem com o shell, sem cache, sem cookie e sem linha de log', async () => {
    linhasDeLog.length = 0;
    for (const url of ['/app/canal/denuncia', '/app/canal/acompanhar']) {
      const r = await get(url);
      expect(r.statusCode, url).toBe(200);
      expect(r.body, url).toContain('<title>shell</title>');
      expect(r.headers['cache-control'], url).toBe('no-store');
      expect(r.headers['set-cookie'], url).toBeUndefined();
    }
    const tudo = linhasDeLog.join('');
    expect(tudo).not.toContain('/canal');
    expect(tudo).not.toContain('198.51.100.9');

    // Controle: fora do contexto estático (a API), o pedido é registrado (o
    // captador funciona). O contexto estático inteiro é silencioso desde a
    // etapa 11 (V17), então o controle não pode ser uma tela.
    await get('/app/api/healthz');
    expect(linhasDeLog.join('')).toContain('/app/api/healthz');
  });

  // Etapa 11 (webapp/docs/virada.md V17; DR221): o que a tela do canal
  // carrega junto com ela não deixa linha de log nem o IP no Redis.
  it('os arquivos do app e as folhas da marca não geram linha de log, e o teto por IP não guarda o endereço', async () => {
    linhasDeLog.length = 0;
    const urls = [
      '/app/assets/app-abc123.js',
      '/app/marca.css',
      '/app/marca-sessao.css',
      '/app/css-livre.css',
      '/app/tema-inicial.js',
      '/app/manifest.webmanifest',
      '/app/',
      '/app/rh/denuncias/1',
    ];
    for (const url of urls) {
      const r = await get(url);
      expect(r.statusCode, url).toBe(200);
    }
    const tudo = linhasDeLog.join('');
    expect(tudo).toBe('');
    expect(tudo).not.toContain('198.51.100.9');
    // As folhas da marca contam pedidos por endereço no Redis: a chave é uma
    // impressão (HMAC com segredo do processo), nunca o endereço em claro.
    const prefixo = amb.deps.config.REDIS_PREFIX;
    const chaves = await amb.deps.redis.keys(`${prefixo}rl:estatico:*`);
    expect(chaves.length).toBeGreaterThan(0);
    for (const c of chaves) {
      expect(c).not.toContain('198.51.100.9');
      // a chave do @fastify/rate-limit por rota é "<método><caminho>-<chave>"
      expect(c).toMatch(/-[0-9a-f]{32}$/);
    }
    // Controle: a API continua no log.
    await get('/app/api/healthz');
    expect(linhasDeLog.join('')).toContain('/app/api/healthz');
  });

  it('só nomes de tela: arquivo, subpasta, maiúscula ou vazio é 404 sem o shell (e sem log)', async () => {
    linhasDeLog.length = 0;
    for (const url of [
      '/app/canal/',
      '/app/canal/denuncia.js',
      '/app/canal/assets/app-abc123.js',
      '/app/canal/denuncia/1',
      '/app/canal/DENUNCIA',
      '/app/canal/..%2findex.html',
    ]) {
      const r = await get(url);
      expect(r.statusCode, url).toBe(404);
      expect(r.headers['cache-control'], url).toBe('no-store');
      expect(r.headers['content-type'], url).not.toContain('text/html');
    }
    expect(linhasDeLog.join('')).not.toContain('/canal');
  });
});
// parte (c) do RH: fim
