/**
 * Regressões da revisão 3 da Manutenção, parte (a) — "correção das
 * correções" (docs/porte-manutencao.md §16.12). Cada teste falha com o
 * defeito de volta e passa com a correção:
 *
 *  - seg3-01: atrás do IP isento, um cookie de aparelho inventado a cada
 *    pedido não abre um balde novo (o cookie é assinado pelo servidor) e
 *    todos os aparelhos da rede somam no teto do local;
 *  - fid1-06: a limpeza e o chamado pelo QR gravam "Sistema" mesmo com
 *    sessão (o contexto público não lê a sessão; XM31);
 *  - fid1-07: trocar o status de OS de outra unidade (ou inexistente) → 404,
 *    sem histórico, sem auditoria e sem gravar (XM21, PDM26); status fora
 *    dos cinco → 422 sem gravar (XM28);
 *  - testes que a rodada 1 deixou sem regressão: seg1-02 (recusa de CSRF só
 *    audita para quem tem acesso ao módulo), seg1-03 (página gigante),
 *    fid1-04 (tokens em maiúsculas), fid1-05 (selo com mais de 100 não
 *    lidas), carga1-05 (usuariosCom sem N+1) e carga1-02/03 (vagas do
 *    trabalho pesado: 429 da pessoa e 503 do processo).
 *
 * Dados fictícios, com o prefixo P.
 */
import { randomBytes } from 'node:crypto';
import { and, desc, eq, gt, isNull, like, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLog,
  manOsHistory,
  manQrLocations,
  manServiceOrders,
  notifications,
  type Db,
} from '@unificar/db';
import { Manutencao } from '@unificar/shared';
import { CargaDaManutencao } from '../../src/modulos/manutencao/carga';
import {
  aparelhoDoCookie,
  assinarAparelho,
  chaveDoAparelho,
} from '../../src/modulos/manutencao/rotasPublicas';
import { Permissoes } from '../../src/nucleo/permissoes';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { chavesDoPreset, criarLocal, criarOs, limparManutencao } from '../apoio/manutencao';

const M = Manutencao.MENSAGENS_MANUTENCAO;
const T = Manutencao.TEXTOS_GRAVADOS_MANUTENCAO;
const P = 'mt7v3_';
const SENHA = 'Senha@Forte1';
const MAN = `${API}/manutencao`;
const PUB = `${API}/publico/manutencao`;
const ISENTO = '203.0.113.10';
const COOKIE = 'unificar_man_aparelho';

let amb: AmbienteTeste;
let gestor: number;
let semAcesso: number;
let sessao: Sessao;
let sessaoSemAcesso: Sessao;
const db = () => amb.deps.banco.db;
const xff = { 'x-forwarded-for': ISENTO };

/** Um token de local novo (hexadecimal, 32), único por chamada. */
const novoToken = () => randomBytes(16).toString('hex');

beforeAll(async () => {
  amb = await montarAmbiente({
    extra: {
      MAN_PUBLICO_IP_EXEMPT: ISENTO,
      RATE_LIMIT_MAN_PUBLICO_LOCAL: '60',
      RATE_LIMIT_MAN_PUBLICO_SEM_APARELHO: '3',
      RATE_LIMIT_MAN_PUBLICO_LOCAL_REDE: '20',
      // O teto global do contexto público fica fora da conta (isola o limite do módulo).
      RATE_LIMIT_PUBLIC_PER_MIN: '100000',
    },
  });
  await limparManutencao(db(), P);
  await limparFixtures(db(), P);
  const hash = await gerarHashSenha(SENHA);
  gestor = await criarUsuario(db(), {
    username: `${P}gestor`,
    hash,
    nome: 'Pessoa gestora',
    email: `${P}gestor@example.com`,
  });
  await conceder(db(), 'user', gestor, 'manutencao', chavesDoPreset('manager'));
  semAcesso = await criarUsuario(db(), {
    username: `${P}semacesso`,
    hash,
    nome: 'Pessoa sem acesso',
    email: `${P}semacesso@example.com`,
  });
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, `${P}gestor`, SENHA)).sessao!;
  sessaoSemAcesso = (await entrar(amb.app, `${P}semacesso`, SENHA)).sessao!;
}, 90_000);

afterAll(async () => {
  await db().execute(sql`DELETE FROM man_os_history WHERE os_id IN
    (SELECT id FROM (SELECT id FROM man_service_orders WHERE hospital_id = 2) t)`);
  await db().execute(sql`DELETE FROM man_service_orders WHERE hospital_id = 2`);
  await db().execute(sql`DELETE FROM man_hospitals WHERE id = 2 AND name LIKE ${`${P}%`}`);
  await db()
    .delete(notifications)
    .where(like(notifications.title, `${P}%`));
  await db().delete(auditLog).where(eq(auditLog.userId, gestor));
  await db().delete(auditLog).where(eq(auditLog.userId, semAcesso));
  await limparManutencao(db(), P);
  await limparFixtures(db(), P);
  await amb?.encerrar();
});

const osDoLocal = async (nome: string) =>
  db().$count(manServiceOrders, like(manServiceOrders.observation, `Local: ${nome}%`));

const limpeza = (app: AmbienteTeste['app'], token: string, cookie?: string) =>
  app.inject({
    method: 'POST',
    url: `${PUB}/locais/limpeza`,
    payload: { token },
    headers: { ...xff, ...(cookie !== undefined ? { cookie: `${COOKIE}=${cookie}` } : {}) },
  });

/** O cookie que o GET do local entrega (um aparelho novo). */
async function aparelhoNovo(app: AmbienteTeste['app'], token: string): Promise<string> {
  const r = await app.inject({ method: 'GET', url: `${PUB}/locais?token=${token}`, headers: xff });
  expect(r.statusCode).toBe(200);
  const c = r.cookies.find((x) => x.name === COOKIE);
  expect(c, 'o GET do local entrega o cookie do aparelho').toBeDefined();
  return c!.value;
}

// ---------------------------------------------------------------------------
// seg3-01
// ---------------------------------------------------------------------------

describe('seg3-01: cookie do aparelho assinado e teto do local para a rede isenta', () => {
  it('cookie inventado a cada pedido (formato antigo ou com assinatura falsa) cai no balde sem aparelho: 3 de 90', async () => {
    const nome = `${P}Quarto forjado`;
    const token = novoToken();
    await criarLocal(db(), nome, token);
    const st: number[] = [];
    for (let i = 0; i < 45; i++)
      st.push((await limpeza(amb.app, token, randomBytes(16).toString('hex'))).statusCode);
    const agora = Math.floor(Date.now() / 1000);
    for (let i = 0; i < 45; i++) {
      const falso = `${randomBytes(16).toString('hex')}.${agora}.${randomBytes(16).toString('hex')}`;
      st.push((await limpeza(amb.app, token, falso)).statusCode);
    }
    expect(st.filter((s) => s === 200)).toHaveLength(3);
    expect(st.filter((s) => s === 429)).toHaveLength(87);
    expect(await osDoLocal(nome)).toBe(3);
    // Quem tem o cookie do servidor continua chamando o quarto.
    expect((await limpeza(amb.app, token, await aparelhoNovo(amb.app, token))).statusCode).toBe(200);
  }, 60_000);

  it('um cookie novo e válido a cada pedido para no teto do local para a rede inteira (20)', async () => {
    const nome = `${P}Quarto rede`;
    const token = novoToken();
    await criarLocal(db(), nome, token);
    const st: number[] = [];
    let ultimo429 = '';
    for (let i = 0; i < 90; i++) {
      const r = await limpeza(amb.app, token, await aparelhoNovo(amb.app, token));
      st.push(r.statusCode);
      if (r.statusCode === 429) ultimo429 = r.json().mensagem;
    }
    expect(st.filter((s) => s === 200)).toHaveLength(20);
    expect(await osDoLocal(nome)).toBe(20);
    expect(ultimo429).toBe(M.muitasSolicitacoesDoLocal(60));
    // O teto é do local: outro quarto da mesma rede continua aberto.
    const outro = novoToken();
    await criarLocal(db(), `${P}Quarto vizinho`, outro);
    expect((await limpeza(amb.app, outro, await aparelhoNovo(amb.app, outro))).statusCode).toBe(200);
    // Nenhuma chave do Redis guarda o cookie ou o IP crus.
    const chaves = (await amb.deps.redis.keys(`${amb.deps.config.REDIS_PREFIX}rl:man:*`)).join(' ');
    expect(chaves).not.toContain(ISENTO);
  }, 90_000);

  it('o pedido recusado pelo balde do aparelho não gasta o teto da rede', async () => {
    const outro = await montarAmbiente({
      extra: {
        MAN_PUBLICO_IP_EXEMPT: ISENTO,
        RATE_LIMIT_MAN_PUBLICO_LOCAL: '5',
        RATE_LIMIT_MAN_PUBLICO_LOCAL_REDE: '20',
        RATE_LIMIT_PUBLIC_PER_MIN: '100000',
      },
    });
    try {
      const token = novoToken();
      await criarLocal(db(), `${P}Quarto teimoso`, token);
      const teimoso = await aparelhoNovo(outro.app, token);
      const dele: number[] = [];
      for (let i = 0; i < 30; i++) dele.push((await limpeza(outro.app, token, teimoso)).statusCode);
      expect(dele.filter((s) => s === 200)).toHaveLength(5);
      // Os 25 recusados não contaram: cabem mais 15 de outros aparelhos.
      const outros: number[] = [];
      for (let i = 0; i < 16; i++)
        outros.push((await limpeza(outro.app, token, await aparelhoNovo(outro.app, token))).statusCode);
      expect(outros).toEqual([...Array<number>(15).fill(200), 429]);
    } finally {
      await outro.encerrar();
    }
  }, 60_000);

  it('cookie vencido (mais de 30 dias) ou com a data trocada vale como sem aparelho; o GET entrega um novo', async () => {
    const chave = chaveDoAparelho(amb.deps.config.SESSION_SECRET);
    const agora = Math.floor(Date.now() / 1000);
    const id = randomBytes(16).toString('hex');
    const valido = assinarAparelho(chave, id, agora);
    expect(aparelhoDoCookie(chave, valido, agora)).toBe(id);
    const vencido = assinarAparelho(chave, id, agora - 31 * 86400);
    expect(aparelhoDoCookie(chave, vencido, agora)).toBeNull();
    const [a, , h] = valido.split('.');
    expect(aparelhoDoCookie(chave, `${a}.${agora - 1}.${h}`, agora)).toBeNull();
    expect(aparelhoDoCookie(chave, assinarAparelho(chave, id, agora + 3600), agora)).toBeNull();
    // Assinado com outra chave (outro SESSION_SECRET) não vale.
    expect(aparelhoDoCookie(chaveDoAparelho('x'.repeat(40)), valido, agora)).toBeNull();

    const token = novoToken();
    await criarLocal(db(), `${P}Quarto vencido`, token);
    const st: number[] = [];
    for (let i = 0; i < 4; i++) st.push((await limpeza(amb.app, token, vencido)).statusCode);
    expect(st).toEqual([200, 200, 200, 429]);
    // O GET com o cookie vencido entrega outro; com um válido, não entrega nada.
    const r = await amb.app.inject({
      method: 'GET',
      url: `${PUB}/locais?token=${token}`,
      headers: { ...xff, cookie: `${COOKIE}=${vencido}` },
    });
    const novo = r.cookies.find((x) => x.name === COOKIE)?.value ?? '';
    expect(aparelhoDoCookie(chave, novo, Math.floor(Date.now() / 1000))).not.toBeNull();
    const r2 = await amb.app.inject({
      method: 'GET',
      url: `${PUB}/locais?token=${token}`,
      headers: { ...xff, cookie: `${COOKIE}=${novo}` },
    });
    expect(r2.cookies.find((x) => x.name === COOKIE)).toBeUndefined();
    expect((await limpeza(amb.app, token, novo)).statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// fid1-06
// ---------------------------------------------------------------------------

describe('fid1-06: limpeza e chamado pelo QR gravam "Sistema" mesmo com sessão (XM31)', () => {
  it('com o cookie de sessão de quem está logado, o histórico fica sem autoria e nada é auditado', async () => {
    const nome = `${P}Quarto logado`;
    const token = novoToken();
    await criarLocal(db(), nome, token);
    const desde =
      (await db().select({ id: auditLog.id }).from(auditLog).orderBy(desc(auditLog.id)).limit(1))[0]?.id ?? 0;
    const cookies = { unificar_sessao: sessao.cookie };
    const r1 = await amb.app.inject({
      method: 'POST',
      url: `${PUB}/locais/limpeza`,
      payload: { token },
      cookies,
      headers: { 'x-csrf-token': sessao.csrf },
    });
    expect(r1.statusCode, r1.body).toBe(200);
    const r2 = await amb.app.inject({
      method: 'POST',
      url: `${PUB}/locais/chamado`,
      payload: { token, titulo: `${P}Lâmpada queimada` },
      cookies,
      headers: { 'x-csrf-token': sessao.csrf },
    });
    expect(r2.statusCode, r2.body).toBe(200);
    const historico = await db()
      .select({ userId: manOsHistory.userId, userName: manOsHistory.userName, acao: manOsHistory.action })
      .from(manOsHistory)
      .innerJoin(manServiceOrders, eq(manServiceOrders.id, manOsHistory.osId))
      .where(like(manServiceOrders.observation, `Local: ${nome}%`))
      .orderBy(manOsHistory.id);
    expect(historico).toEqual([
      { userId: null, userName: T.usuarioSistema, acao: T.historicoLimpeza },
      { userId: null, userName: T.usuarioSistema, acao: T.historicoChamado },
    ]);
    expect(await db().$count(auditLog, and(eq(auditLog.userId, gestor), gt(auditLog.id, desde)))).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// fid1-07 (c)
// ---------------------------------------------------------------------------

describe('fid1-07: troca de status de OS de outra unidade', () => {
  it('404 "OS não encontrada.", sem gravar, sem histórico e sem auditoria (o PHP grava os dois na OS da outra unidade, PDM26)', async () => {
    await db().execute(sql`INSERT IGNORE INTO man_hospitals (id, name) VALUES (2, ${`${P}Unidade 2`})`);
    const daOutra = await criarOs(db(), `${P}OS da outra unidade`, { hospitalId: 2, status: 'open' });
    const desde =
      (await db().select({ id: auditLog.id }).from(auditLog).orderBy(desc(auditLog.id)).limit(1))[0]?.id ?? 0;
    for (const id of [daOutra, 2_000_000_000]) {
      const r = await amb.app.inject({
        method: 'POST',
        url: `${MAN}/os/${id}/status`,
        payload: { status: 'completed' },
        ...comSessao(sessao),
      });
      expect(r.statusCode, r.body).toBe(404);
      expect(r.json().mensagem).toBe(M.osNaoEncontrada);
    }
    const [o] = await db()
      .select({ status: manServiceOrders.status, fim: manServiceOrders.completedAt })
      .from(manServiceOrders)
      .where(eq(manServiceOrders.id, daOutra));
    expect(o).toEqual({ status: 'open', fim: null });
    expect(await db().$count(manOsHistory, eq(manOsHistory.osId, daOutra))).toBe(0);
    expect(
      await db().$count(
        auditLog,
        and(eq(auditLog.userId, gestor), eq(auditLog.action, 'status_change'), gt(auditLog.id, desde)),
      ),
    ).toBe(0);
  });

  it('XM28: status fora dos cinco → 422 "Dados inválidos.", sem gravar nem histórico (o PHP só redireciona)', async () => {
    const minha = await criarOs(db(), `${P}OS da unidade`, { status: 'open' });
    for (const status of ['xyz', 'closed', 'OPEN', '']) {
      const r = await amb.app.inject({
        method: 'POST',
        url: `${MAN}/os/${minha}/status`,
        payload: { status },
        ...comSessao(sessao),
      });
      expect([r.statusCode, r.json().mensagem], status).toEqual([422, M.dadosInvalidos]);
    }
    const [o] = await db()
      .select({ status: manServiceOrders.status })
      .from(manServiceOrders)
      .where(eq(manServiceOrders.id, minha));
    expect(o?.status).toBe('open');
    expect(await db().$count(manOsHistory, eq(manOsHistory.osId, minha))).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Rodada 1 sem regressão
// ---------------------------------------------------------------------------

describe('seg1-02: a recusa de CSRF só audita para quem tem acesso ao módulo (XM2)', () => {
  it('sem nenhuma chave da Manutenção: 403 e nenhuma linha csrf_rejected; com acesso: 403 e uma linha', async () => {
    const recusas = (uid: number) =>
      db().$count(auditLog, and(eq(auditLog.userId, uid), eq(auditLog.action, 'csrf_rejected')));
    const semToken = (s: Sessao) =>
      amb.app.inject({
        method: 'POST',
        url: `${MAN}/equipamentos`,
        payload: { nome: `${P}csrf` },
        cookies: { unificar_sessao: s.cookie },
      });
    const antesSem = await recusas(semAcesso);
    expect((await semToken(sessaoSemAcesso)).statusCode).toBe(403);
    expect(await recusas(semAcesso)).toBe(antesSem);
    const antesCom = await recusas(gestor);
    expect((await semToken(sessao)).statusCode).toBe(403);
    expect(await recusas(gestor)).toBe(antesCom + 1);
  });
});

describe('seg1-03: página gigante na lista', () => {
  it.each(['99999999999999999999', '9007199254740993', '1000001'])(
    'pagina=%s → 200 com a lista vazia na última página aceita (equipamentos e OS)',
    async (pagina) => {
      for (const rota of ['equipamentos', 'os']) {
        const r = await amb.app.inject({
          method: 'GET',
          url: `${MAN}/${rota}?pagina=${pagina}`,
          ...comSessao(sessao),
        });
        expect(r.statusCode, `${rota}: ${r.body}`).toBe(200);
        const corpo = r.json();
        expect(corpo.itens).toEqual([]);
        expect(corpo.paginacao.pagina).toBeLessThanOrEqual(Manutencao.LIMITES_MANUTENCAO.paginaMaxima);
      }
    },
  );
});

describe('fid1-04: tokens públicos em maiúsculas (a coluna compara sem caixa, como o PHP)', () => {
  it('QR do local, limpeza, consulta anônima e rastreamento respondem com o token em maiúsculas', async () => {
    const token = novoToken();
    await criarLocal(db(), `${P}Quarto MAIÚSCULO`, token);
    const T_ = token.toUpperCase();
    expect(
      (await amb.app.inject({ method: 'GET', url: `${PUB}/locais?token=${T_}`, headers: xff })).statusCode,
    ).toBe(200);
    expect((await limpeza(amb.app, T_, await aparelhoNovo(amb.app, token))).statusCode).toBe(200);
    const anonimo = novoToken();
    const rastreio = novoToken();
    await criarOs(db(), `${P}OS dos tokens`, { anonymousToken: anonimo, trackingToken: rastreio });
    const os = await amb.app.inject({ method: 'GET', url: `${PUB}/os?token=${anonimo.toUpperCase()}` });
    expect(os.statusCode, os.body).toBe(200);
    expect(os.json().titulo).toBe(`${P}OS dos tokens`);
    const rt = await amb.app.inject({
      method: 'GET',
      url: `${PUB}/rastreamento?token=${rastreio.toUpperCase()}`,
    });
    expect(rt.statusCode, rt.body).toBe(200);
  });
});

describe('fid1-05: o selo conta todas as não lidas do módulo (XM25, PDM23)', () => {
  it('101 não lidas: a lista traz 100 e o selo diz 101', async () => {
    await db()
      .insert(notifications)
      .values(
        Array.from({ length: 101 }, (_, i) => ({
          userId: gestor,
          module: 'manutencao',
          type: 'info',
          title: `${P}Aviso ${i}`,
          message: 'Mensagem de teste',
        })),
      );
    const r = await amb.app.inject({ method: 'GET', url: `${MAN}/notificacoes`, ...comSessao(sessao) });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().itens).toHaveLength(100);
    expect(r.json().naoLidas).toBe(
      await db().$count(
        notifications,
        and(
          eq(notifications.userId, gestor),
          eq(notifications.module, 'manutencao'),
          isNull(notifications.readAt),
        ),
      ),
    );
    expect(r.json().naoLidas).toBeGreaterThanOrEqual(101);
  });
});

describe('carga1-05: usuariosCom sem uma consulta por pessoa', () => {
  /** O banco com um contador de consultas (select e execute). */
  function contando(base: Db): { db: Db; n: () => number } {
    let n = 0;
    const db = new Proxy(base, {
      get(alvo, prop, rec) {
        const v = Reflect.get(alvo, prop, rec) as unknown;
        if (
          (prop === 'select' || prop === 'execute' || prop === 'selectDistinct') &&
          typeof v === 'function'
        ) {
          return (...a: unknown[]) => {
            n++;
            return (v as (...x: unknown[]) => unknown).apply(alvo, a);
          };
        }
        return v;
      },
    });
    return { db, n: () => n };
  }

  it('5 e 60 pessoas com a chave: o mesmo número de consultas', async () => {
    const chave = 'service_orders.edit';
    const hash = await gerarHashSenha(SENHA);
    const criar = async (de: number, ate: number) => {
      for (let i = de; i < ate; i++) {
        const id = await criarUsuario(db(), {
          username: `${P}membro${i}`,
          hash,
          email: `${P}membro${i}@example.com`,
        });
        await conceder(db(), 'user', id, 'manutencao', [chave]);
      }
    };
    const medir = async () => {
      const c = contando(db());
      const ids = await new Permissoes(c.db).usuariosCom('manutencao', chave);
      return { consultas: c.n(), pessoas: ids.length };
    };
    await criar(0, 5);
    const poucos = await medir();
    await criar(5, 60);
    const muitos = await medir();
    expect(muitos.pessoas - poucos.pessoas).toBe(55);
    expect(muitos.consultas).toBe(poucos.consultas);
  }, 60_000);
});

describe('carga1-02/03: vagas do trabalho pesado (etiquetas, CSV e impressão)', () => {
  /** Um pedido e uma resposta mínimos, só com o que a vaga usa. */
  function pedido(uid: number) {
    const req = { contextoAutenticado: { usuario: { id: uid } } } as unknown as FastifyRequest;
    const resp: { status?: number; corpo?: { mensagem: string }; cab: Record<string, string> } = { cab: {} };
    const reply = {
      header(k: string, v: string) {
        resp.cab[k] = v;
        return this;
      },
      code(s: number) {
        resp.status = s;
        return this;
      },
      send(c: { mensagem: string }) {
        resp.corpo = c;
        return this;
      },
    } as unknown as FastifyReply;
    return { req, reply, resp };
  }

  it('a mesma pessoa com um em andamento → 429; o processo sem vaga e sem fila → 503; soltou → passa', async () => {
    const carga = new CargaDaManutencao({
      MAN_PESADOS_SIMULTANEOS: 1,
      MAN_PESADOS_FILA: 0,
      MAN_PESADOS_ESPERA_MS: 50,
    });
    let soltar!: () => void;
    const segura = new Promise<void>((r) => (soltar = r));
    const a = pedido(1);
    const primeiro = carga.comVaga(a.req, a.reply, async () => {
      await segura;
      return 'feito';
    });
    await new Promise((r) => setImmediate(r));
    const deNovo = pedido(1);
    await carga.comVaga(deNovo.req, deNovo.reply, async () => 'não devia rodar');
    expect(deNovo.resp.status).toBe(429);
    expect(deNovo.resp.corpo?.mensagem).toBe(M.pesadoEmAndamento);
    expect(deNovo.resp.cab['retry-after']).toBeDefined();
    const outraPessoa = pedido(2);
    await carga.comVaga(outraPessoa.req, outraPessoa.reply, async () => 'não devia rodar');
    expect(outraPessoa.resp.status).toBe(503);
    expect(outraPessoa.resp.corpo?.mensagem).toBe(M.pesadoLotado);
    soltar();
    expect(await primeiro).toBe('feito');
    const depois = pedido(1);
    expect(await carga.comVaga(depois.req, depois.reply, async () => 'rodou')).toBe('rodou');
    expect(depois.resp.status).toBeUndefined();
  });
});

// O local de teste não sobra ativo para outras suítes.
afterAll(async () => {
  await db()
    .delete(manQrLocations)
    .where(like(manQrLocations.name, `${P}%`));
});
