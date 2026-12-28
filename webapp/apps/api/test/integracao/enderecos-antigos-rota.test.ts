/**
 * A rota pública dos endereços antigos (etapa 11; webapp/docs/virada.md
 * V26–V27; migracao-total.md §8.7): o que o Nginx sem PHP chama para
 * `/index.php?...`. GET e HEAD com Location relativo para uma amostra de cada
 * módulo (tirada do gabarito do tradutor completo); sem equivalente exato →
 * a tela mais próxima com o aviso; sem destino → "este endereço mudou"; POST
 * → "o portal foi atualizado" sem ler nem ecoar o corpo; chat.js antigo →
 * 401 JSON; qr-scan sem cookie → a página pública da Manutenção; 1 000
 * queries sorteadas nunca saem do domínio; o log do Fastify não tem a query;
 * no-store; 302 com ENDERECOS_ANTIGOS_PERMANENTE ausente ou 0 e 301 com 1.
 */
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { carregarConfig } from '../../src/config';
import { ROTA_DOS_ENDERECOS_ANTIGOS } from '../../src/rotas/enderecosAntigos';
import { montarAmbiente, ORIGEM_TESTE, type AmbienteTeste } from '../apoio/ambiente';
import { escolher, sorteador } from '../apoio/nucleo';
import { consultaDoPadrao, lerGabarito, TOKEN_FICTICIO } from '../diferencial/gabaritos/enderecos';
import { ESPERADOS, M } from '../diferencial/gabaritos/enderecos-esperados';

const ROTA = `/app/api${ROTA_DOS_ENDERECOS_ANTIGOS}`;
/** Valores fictícios que nunca podem aparecer no log (nem a query inteira). */
const NOME_FICTICIO = 'PessoaFicticiaDaQuery';
const CPF_FICTICIO = '000.000.001-91';

const logs: string[] = [];
const destino = new Writable({
  write(pedaco: Buffer, _c, feito) {
    logs.push(pedaco.toString('utf8'));
    feito();
  },
});

let amb: AmbienteTeste;
let permanente: AmbienteTeste;

beforeAll(async () => {
  amb = await montarAmbiente({ logger: { level: 'info', stream: destino } });
  permanente = await montarAmbiente({ extra: { ENDERECOS_ANTIGOS_PERMANENTE: '1' } });
});

afterAll(async () => {
  await amb?.encerrar();
  await permanente?.encerrar();
});

const gabarito = Object.keys(lerGabarito().padroes);
const modulo = (p: string) => /^m=([a-z0-9_-]+)/.exec(p)![1]!;
/** Por módulo (e m=auth, m=admin), o primeiro padrão de cada tipo de destino esperado. */
function amostra(tipo: 'exato' | 'proximo' | 'sem'): string[] {
  const vistos = new Set<string>();
  const lista: string[] = [];
  for (const p of gabarito) {
    const e = ESPERADOS[p]!;
    const t = e.startsWith('/') ? 'exato' : e.startsWith('~/') ? 'proximo' : 'sem';
    // Os recursos e o chat.js têm resposta própria (os testes abaixo).
    if (e === M.RECURSO || e === M.CHAT_JS) continue;
    if (t !== tipo || vistos.has(modulo(p))) continue;
    vistos.add(modulo(p));
    lista.push(p);
  }
  return lista;
}

describe('GET e HEAD: o redirecionamento relativo de cada módulo', () => {
  const exatos = amostra('exato');
  it.each(exatos)('%s → a tela equivalente (302)', async (padrao) => {
    for (const method of ['GET', 'HEAD'] as const) {
      const r = await amb.app.inject({ method, url: `${ROTA}?${consultaDoPadrao(padrao)}` });
      expect(r.statusCode, method).toBe(302);
      expect(r.headers.location).toBe(ESPERADOS[padrao]);
      expect(r.headers['cache-control']).toContain('no-store');
      expect(r.body).toBe('');
    }
  });

  it('a amostra cobre todos os módulos do gabarito', () => {
    const modulos = new Set(gabarito.map(modulo));
    expect(new Set(exatos.map(modulo))).toEqual(modulos);
  });

  it.each(amostra('proximo'))('%s → a tela mais próxima com o aviso (302)', async (padrao) => {
    const r = await amb.app.inject({ method: 'GET', url: `${ROTA}?${consultaDoPadrao(padrao)}` });
    expect(r.statusCode).toBe(302);
    const esperado = ESPERADOS[padrao]!.slice(1);
    expect(r.headers.location).toBe(`${esperado}${esperado.includes('?') ? '&' : '?'}aviso=endereco-antigo`);
  });

  it.each(amostra('sem'))('%s → "este endereço mudou" (302)', async (padrao) => {
    const r = await amb.app.inject({ method: 'HEAD', url: `${ROTA}?${consultaDoPadrao(padrao)}` });
    expect(r.statusCode).toBe(302);
    expect(r.headers.location).toBe('/app/endereco-mudou');
  });

  it('a entrada, os recursos do portal antigo e o start_url do manifesto', async () => {
    const casos: [string, string][] = [
      ['', '/app/'],
      ['m=auth&a=login', '/app/entrar'],
      ['m=auth&a=brand_css', '/app/css-livre.css'],
      ['a=manifest', '/app/manifest.webmanifest'],
    ];
    for (const [q, local] of casos) {
      const r = await amb.app.inject({ method: 'GET', url: q ? `${ROTA}?${q}` : ROTA });
      expect([q, r.statusCode, r.headers.location]).toEqual([q, 302, local]);
    }
  });

  it('qr-scan, OS anônima e rastreio sem cookie abrem as páginas públicas da Manutenção', async () => {
    const casos: [string, string][] = [
      [
        `m=manutencao&page=qr-scan&token=${TOKEN_FICTICIO}`,
        `/app/publico/manutencao/local?token=${TOKEN_FICTICIO}`,
      ],
      [
        `m=manutencao&page=anonymous-os&token=${TOKEN_FICTICIO}`,
        `/app/publico/manutencao/os?token=${TOKEN_FICTICIO}`,
      ],
      [
        'm=manutencao&page=track-os&token=OS-FICTICIA-1',
        '/app/publico/manutencao/rastrear?token=OS-FICTICIA-1',
      ],
    ];
    for (const [q, local] of casos) {
      const r = await amb.app.inject({ method: 'GET', url: `${ROTA}?${q}` });
      expect(r.statusCode).toBe(302);
      expect(r.headers.location).toBe(local);
      expect(r.headers['set-cookie']).toBeUndefined();
    }
  });
});

describe('POST antigo e o chat.js antigo', () => {
  it('POST de um formulário antigo → "o portal foi atualizado", sem ler nem ecoar o corpo', async () => {
    const corpo = `nome=${NOME_FICTICIO}&cpf=${encodeURIComponent(CPF_FICTICIO)}`;
    for (const tipo of [
      'application/x-www-form-urlencoded',
      'multipart/form-data; boundary=x',
      'text/plain',
    ]) {
      const r = await amb.app.inject({
        method: 'POST',
        url: `${ROTA}?m=rh&page=employees&action=store`,
        headers: { 'content-type': tipo, origin: ORIGEM_TESTE, 'sec-fetch-site': 'same-origin' },
        payload: corpo,
      });
      // 303 (e não 415): o corpo nunca chegou ao leitor.
      expect([tipo, r.statusCode]).toEqual([tipo, 303]);
      expect(r.headers.location).toBe('/app/portal-atualizado');
      expect(r.body).toBe('');
      expect(r.headers['cache-control']).toContain('no-store');
    }
    // A página antiga com "Referrer-Policy: no-referrer" manda "Origin: null"
    // num formulário: mesmo assim a página, nunca o 403 da origem (a rota não grava nada).
    for (const origin of ['null', 'https://exemplo.invalido']) {
      const r = await amb.app.inject({
        method: 'POST',
        url: `${ROTA}?m=documentos&url=documents/store`,
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin,
          'sec-fetch-site': 'cross-site',
        },
        payload: corpo,
      });
      expect([origin, r.statusCode, r.headers.location]).toEqual([origin, 303, '/app/portal-atualizado']);
    }
  });

  it('o chat.js antigo recebe 401 JSON (GET, POST e o fetch com X-Requested-With)', async () => {
    const pedidos = [
      { method: 'GET' as const, url: `${ROTA}?m=chat&page=api&action=getMessages&channel_id=1` },
      {
        method: 'POST' as const,
        url: `${ROTA}?m=chat&page=api&action=sendMessage`,
        headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGEM_TESTE },
        payload: `message=${NOME_FICTICIO}`,
      },
      { method: 'GET' as const, url: `${ROTA}?m=chat&page=channels&action=members&id=1` },
      {
        method: 'GET' as const,
        url: `${ROTA}?m=chat&page=chat`,
        headers: { 'x-requested-with': 'XMLHttpRequest' },
      },
    ];
    for (const p of pedidos) {
      const r = await amb.app.inject(p);
      expect(r.statusCode, p.url).toBe(401);
      expect(r.headers['content-type']).toContain('application/json');
      expect(r.json()).toEqual({ success: false, error: expect.any(String) });
      expect(r.body).not.toContain(NOME_FICTICIO);
      expect(r.headers['cache-control']).toContain('no-store');
    }
  });
});

describe('nunca sai do domínio, e a query nunca vai ao log', () => {
  it('1 000 queries sorteadas: o Location é sempre um caminho do próprio domínio sob /app/', async () => {
    const r = sorteador(20261228);
    const hostis = [
      '//exemplo.invalido/x',
      'https://exemplo.invalido/',
      '\\\\exemplo.invalido',
      '/%2F%2Fexemplo.invalido',
      'javascript:alert(1)',
      '%0d%0aLocation:%20https://exemplo.invalido',
      '..%2F..%2F',
      '%E2%80%AE',
    ];
    const nomes = [
      'm',
      'page',
      'url',
      'a',
      'action',
      'id',
      'tab',
      'slug',
      'token',
      'q',
      'channel_id',
      'module',
    ];
    const fora: string[] = [];
    for (let i = 0; i < 1000; i++) {
      const base = r() < 0.6 ? consultaDoPadrao(escolher(r, gabarito)) : '';
      const extra = Array.from(
        { length: 1 + Math.floor(r() * 3) },
        () => `${escolher(r, nomes)}=${r() < 0.5 ? escolher(r, hostis) : encodeURIComponent(String(r()))}`,
      ).join('&');
      const q = [base, extra].filter(Boolean).join('&');
      const res = await amb.app.inject({ method: r() < 0.8 ? 'GET' : 'HEAD', url: `${ROTA}?${q}` });
      const local = String(res.headers.location ?? '');
      // O chat.js antigo: 401 JSON, sem Location nenhum.
      if (res.statusCode === 401 && res.headers.location === undefined) continue;
      if (
        res.statusCode !== 302 ||
        !local.startsWith('/app/') ||
        local.startsWith('//') ||
        /[\\\s]/.test(local) ||
        /^[a-z][a-z0-9+.-]*:/i.test(local)
      ) {
        fora.push(`${res.statusCode} ${q} → ${local}`);
      }
    }
    expect(fora).toEqual([]);
  });

  it('o log capturado do Fastify tem o caminho da rota e nenhuma query', async () => {
    logs.length = 0;
    await amb.app.inject({
      method: 'GET',
      url: `${ROTA}?m=enfermagem&page=pacientes&q=${NOME_FICTICIO}&cpf=${encodeURIComponent(CPF_FICTICIO)}`,
    });
    await amb.app.inject({
      method: 'POST',
      url: `${ROTA}?m=rh&page=employees&action=store&busca=${NOME_FICTICIO}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: `cpf=${encodeURIComponent(CPF_FICTICIO)}`,
    });
    const texto = logs.join('');
    expect(texto).toContain(ROTA);
    expect(texto).not.toContain(`${ROTA}?`);
    expect(texto).not.toContain(NOME_FICTICIO);
    expect(texto).not.toContain(CPF_FICTICIO);
    expect(texto).not.toContain(encodeURIComponent(CPF_FICTICIO));
    expect(texto).not.toContain('page=pacientes');
  });
});

describe('302 até a limpeza de D+1, 301 depois (ENDERECOS_ANTIGOS_PERMANENTE)', () => {
  const exato = 'm=enfermagem&page=pacientes';
  it('ausente ou 0: 302; 1: 301 no destino exato (e nos recursos)', async () => {
    const r302 = await amb.app.inject({ method: 'GET', url: `${ROTA}?${exato}` });
    expect(r302.statusCode).toBe(302);
    const r301 = await permanente.app.inject({ method: 'GET', url: `${ROTA}?${exato}` });
    expect(r301.statusCode).toBe(301);
    expect(r301.headers.location).toBe(r302.headers.location);
    const css = await permanente.app.inject({ method: 'GET', url: `${ROTA}?m=auth&a=brand_css` });
    expect(css.statusCode).toBe(301);
  });

  it('com 1, o sem equivalente exato e o sem destino continuam 302 (podem ganhar tela própria)', async () => {
    const proximo = amostra('proximo')[0]!;
    const sem = amostra('sem')[0]!;
    for (const p of [proximo, sem]) {
      const r = await permanente.app.inject({ method: 'GET', url: `${ROTA}?${consultaDoPadrao(p)}` });
      expect([p, r.statusCode]).toEqual([p, 302]);
    }
    const post = await permanente.app.inject({ method: 'POST', url: `${ROTA}?m=rh&page=employees` });
    expect(post.statusCode).toBe(303);
  });

  it('a configuração recusa valor fora de 0/1', () => {
    const base = {
      APP_URL: 'http://localhost:5173',
      DB_USER: 'u',
      DB_NAME: 'unificar',
      SESSION_SECRET: 'x'.repeat(40),
    };
    expect(carregarConfig(base).ENDERECOS_ANTIGOS_PERMANENTE).toBe(false);
    expect(carregarConfig({ ...base, ENDERECOS_ANTIGOS_PERMANENTE: '0' }).ENDERECOS_ANTIGOS_PERMANENTE).toBe(
      false,
    );
    expect(carregarConfig({ ...base, ENDERECOS_ANTIGOS_PERMANENTE: '1' }).ENDERECOS_ANTIGOS_PERMANENTE).toBe(
      true,
    );
    for (const v of ['2', 'true', 'sim', '301', '']) {
      expect(() => carregarConfig({ ...base, ENDERECOS_ANTIGOS_PERMANENTE: v }), v).toThrow(
        /ENDERECOS_ANTIGOS_PERMANENTE/,
      );
    }
  });
});
