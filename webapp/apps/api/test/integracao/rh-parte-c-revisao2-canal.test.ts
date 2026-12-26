/**
 * Regressões da revisão 2 da parte (c) do RH no canal de denúncias
 * (docs/porte-rh-parte-c.md, "Revisão, rodada 2"): cada caso falhava com o
 * defeito e passa com a correção.
 *
 *  - seg2-01: o envio sem rastro não toca o Redis — nenhuma chave nasce nem
 *    tem o OBJECT IDLETIME zerado no segundo da denúncia (o gasto do bilhete
 *    fica na memória do processo);
 *  - seg2-03: o sal do HMAC do endereço não vai para o Redis: depois de uma
 *    consulta errada, a única chave do canal é o contador de falhas;
 *  - seg2-02: o id das mensagens é um passeio sorteado por denúncia (cresce
 *    dentro da conversa, não entre denúncias), a hora continua cheia, e as
 *    rotas da comissão não escrevem nada no log;
 *  - fid2-02: a apuração grava responded_at quando a conclusão GRAVADA muda
 *    (comparação binária: só caixa diferente também conta);
 *  - fid2-03: "0" nas notas e na conclusão vira NULL, como o `?: null` do PHP.
 *
 * Dados fictícios.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RH } from '@unificar/shared';
import {
  FAIXA_PRIMEIRA_MENSAGEM,
  GastosDosBilhetes,
  ID_MENSAGEM_MAXIMO,
  ID_MENSAGEM_MINIMO,
  PASSO_MAXIMO_MENSAGEM,
  proximoIdDaMensagem,
  textoOuNulo,
} from '../../src/modulos/rh/canal';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';

const P = 'rh6s_';
const SENHA = 'Senha@Forte1';
type Quem = 'func' | 'comissao';
const CHAVES: Record<Quem, string[]> = {
  func: ['my.view', 'complaints.create'],
  comissao: ['complaints.view', 'complaints.respond'],
};
const ids = {} as Record<Quem, number>;
const sessoes = {} as Record<Quem, Sessao>;
const denuncias: number[] = [];
const linhasDeLog: string[] = [];
const destino = new Writable({
  write(pedaco: Buffer, _enc, feito) {
    linhasDeLog.push(pedaco.toString());
    feito();
  },
});
let amb: AmbienteTeste;
let sonda: Redis;
let pasta = '';
const db = () => amb.deps.banco.db;
type Linha = Record<string, unknown>;
async function q(c: ReturnType<typeof sql>): Promise<Linha[]> {
  return ((await db().execute(c)) as unknown as [Linha[]])[0];
}
const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** As cotas e as horas cheias: não começar um caso a segundos da virada. */
async function longeDaVirada(): Promise<void> {
  const resto = 3_600_000 - (Date.now() % 3_600_000);
  if (resto < 30_000) await esperar(resto + 1_000);
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'rh6s-'));
  amb = await montarAmbiente({
    extra: {
      UPLOADS_DIR: join(pasta, 'uploads'),
      STORAGE_DIR: join(pasta, 'storage'),
      RH_CANAL_BILHETES_POR_CONTA: '50',
      RH_CANAL_BILHETES_POR_HORA: '200',
    },
    logger: { level: 'info', stream: destino },
  });
  sonda = new Redis(amb.deps.config.REDIS_URL, { maxRetriesPerRequest: 2 });
  await limparFixtures(db(), P);
  const hash = await gerarHashSenha(SENHA);
  for (const quem of Object.keys(CHAVES) as Quem[]) {
    const login = `${P}${quem}`;
    ids[quem] = await criarUsuario(db(), {
      username: login,
      hash,
      nome: `Pessoa ${quem}`,
      email: `${login}@example.com`,
      admin: false,
    });
    await conceder(db(), 'user', ids[quem], 'rh', CHAVES[quem]);
    await limparTentativas(amb.deps);
    sessoes[quem] = (await entrar(amb.app, login, SENHA)).sessao!;
  }
}, 120_000);

afterAll(async () => {
  for (const d of denuncias) {
    await db().execute(sql`DELETE FROM rh_complaint_messages WHERE complaint_id = ${d}`);
    await db().execute(
      sql`DELETE FROM notifications WHERE module = 'rh' AND link = ${`index.php?m=rh&page=complaints&action=show&id=${d}`}`,
    );
    await db().execute(sql`DELETE FROM rh_complaints WHERE id = ${d}`);
  }
  await db().execute(sql`DELETE FROM audit_log WHERE user_id IN (${ids.func ?? 0}, ${ids.comissao ?? 0})`);
  await limparFixtures(db(), P);
  await sonda?.quit();
  await amb?.encerrar();
  if (pasta) rmSync(pasta, { recursive: true, force: true });
});

const rh = (quem: Quem, method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) =>
  amb.app.inject({
    method,
    url: `${API}/rh${url}`,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...comSessao(sessoes[quem]),
  });

const semRastro = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
  amb.app.inject({
    method: 'POST',
    url: `${API}/sem-rastro/rh${url}`,
    payload: payload as Record<string, unknown>,
    headers: { origin: amb.deps.config.origem, ...headers },
  });

const abrir = (bilhete: string) => {
  const mp = multipart({
    bilhete,
    categoria: 'assedio_moral',
    assunto: `${P}Assunto fictício`,
    relato: 'Relato fictício com mais de vinte caracteres.',
    consentimento: '1',
  });
  return semRastro('/denuncias', mp.payload, mp.headers);
};

async function bilhete(): Promise<string> {
  const b = await rh('func', 'POST', '/denuncias/bilhete', {});
  expect(b.statusCode, b.body).toBe(200);
  return b.json<{ bilhete: string }>().bilhete;
}

async function novaDenuncia(): Promise<{ id: number; recibo: RH.ReciboDenuncia }> {
  const r = await abrir(await bilhete());
  expect(r.statusCode, r.body).toBe(201);
  const recibo = r.json<RH.ReciboDenuncia>();
  const [l] = await q(sql`SELECT id FROM rh_complaints WHERE protocol = ${recibo.protocolo}`);
  const id = Number(l!.id);
  denuncias.push(id);
  return { id, recibo };
}

/** Todas as chaves deste teste no Redis, com o OBJECT IDLETIME (s). */
async function fotoDoRedis(): Promise<Map<string, number>> {
  const foto = new Map<string, number>();
  for (const c of await sonda.keys(`${amb.deps.config.REDIS_PREFIX}*`)) {
    const ocioso = (await sonda.call('OBJECT', 'IDLETIME', c)) as number | null;
    if (ocioso !== null) foto.set(c, Number(ocioso));
  }
  return foto;
}

// ---------------------------------------------------------------------------
describe('seg2-01: o envio sem rastro não toca o Redis', () => {
  it('nenhuma chave nasce e nenhuma tem o IDLETIME zerado no segundo do envio', async () => {
    await longeDaVirada();
    const b = await bilhete();
    // O IDLETIME tem resolução de 1 s: espera o bastante para que toda chave
    // já existente esteja com pelo menos 2 s de ócio.
    await esperar(2_200);
    const antes = await fotoDoRedis();
    const r = await abrir(b);
    expect(r.statusCode, r.body).toBe(201);
    denuncias.push(
      Number(
        (
          await q(sql`SELECT id FROM rh_complaints WHERE protocol = ${r.json<RH.ReciboDenuncia>().protocolo}`)
        )[0]!.id,
      ),
    );
    const depois = await fotoDoRedis();
    const novas = [...depois.keys()].filter((c) => !antes.has(c));
    expect(novas, 'chaves criadas pelo envio').toEqual([]);
    const tocadas = [...depois.entries()].filter(([, ocioso]) => ocioso < 1).map(([c]) => c);
    expect(tocadas, 'chaves com o IDLETIME do segundo do envio').toEqual([]);
  });

  it('o mesmo bilhete não vale duas vezes (o gasto fica na memória)', async () => {
    const b = await bilhete();
    expect((await abrir(b)).statusCode).toBe(201);
    const outra = await abrir(b);
    expect(outra.statusCode).toBe(403);
    const ultimas = await q(
      sql`SELECT id FROM rh_complaints WHERE subject = ${`${P}Assunto fictício`} AND id NOT IN (${sql.join(
        denuncias.map((d) => sql`${d}`),
        sql`, `,
      )})`,
    );
    for (const l of ultimas) denuncias.push(Number(l.id));
    expect(ultimas).toHaveLength(1);
  });

  it('os gastos de um balde que saiu da validade são descartados', () => {
    const g = new GastosDosBilhetes();
    expect(g.gastar(100, 'a', 100, 2)).toBe(true);
    expect(g.gastar(100, 'a', 101, 2)).toBe(false);
    expect(g.gastar(101, 'b', 101, 2)).toBe(true);
    expect(g.baldes()).toBe(2);
    // No balde 104, o 100 e o 101 (mais de 2 baldes atrás) somem.
    expect(g.gastar(104, 'c', 104, 2)).toBe(true);
    expect(g.baldes()).toBe(1);
  });
});

// ---------------------------------------------------------------------------
describe('seg2-03: o sal do HMAC fica fora do Redis', () => {
  it('depois de uma consulta errada, a única chave do canal é o contador de falhas, com um número', async () => {
    await longeDaVirada();
    const { recibo } = await novaDenuncia();
    const erro = await semRastro(
      '/denuncias/consulta',
      { protocolo: recibo.protocolo, chave: 'ERRADA' },
      { 'x-unificar-canal-origem': '198.51.100.31' },
    );
    expect(erro.statusCode).toBe(422);
    const pre = amb.deps.config.REDIS_PREFIX;
    const doCanal = (await sonda.keys(`${pre}rh:canal:*`)).map((c) => c.slice(pre.length));
    expect(doCanal.length).toBeGreaterThan(0);
    expect(
      doCanal.every((c) => /^rh:canal:falhas:[0-9a-f]{32}$/.test(c)),
      doCanal.join(', '),
    ).toBe(true);
    for (const c of doCanal) {
      expect(await sonda.type(`${pre}${c}`)).toBe('string');
      expect(await sonda.get(`${pre}${c}`)).toMatch(/^\d+$/);
    }
    // Nenhum valor no Redis deste teste guarda 32 bytes em hexa (o sal de antes).
    for (const c of await sonda.keys(`${pre}*`)) {
      if ((await sonda.type(c)) !== 'string') continue;
      expect(await sonda.get(c), c).not.toMatch(/^[0-9a-f]{64}$/);
    }
  });
});

// ---------------------------------------------------------------------------
describe('seg2-02: ids das mensagens por denúncia e comissão fora do log', () => {
  it('mensagens intercaladas de duas denúncias: o id cresce dentro de cada conversa e não segue a ordem global', async () => {
    await longeDaVirada();
    const a = await novaDenuncia();
    const b = await novaDenuncia();
    const ordem: { den: number; id: number }[] = [];
    const ultimoId = async (den: number) =>
      Number(
        (await q(sql`SELECT MAX(id) AS m FROM rh_complaint_messages WHERE complaint_id = ${den}`))[0]!.m,
      );
    for (let i = 0; i < 10; i++) {
      const alvo = i % 2 === 0 ? a : b;
      if (i % 4 < 2) {
        const r = await semRastro('/denuncias/resposta', {
          protocolo: alvo.recibo.protocolo,
          chave: alvo.recibo.chave,
          mensagem: `Mensagem fictícia ${i} do denunciante.`,
        });
        expect(r.statusCode, r.body).toBe(200);
      } else {
        const r = await rh('comissao', 'POST', `/denuncias/${alvo.id}/mensagens`, {
          mensagem: `Mensagem fictícia ${i} da comissão.`,
        });
        expect(r.statusCode, r.body).toBe(200);
      }
      ordem.push({ den: alvo.id, id: await ultimoId(alvo.id) });
    }
    for (const den of [a.id, b.id]) {
      const daConversa = ordem.filter((o) => o.den === den).map((o) => o.id);
      expect(daConversa).toEqual([...daConversa].sort((x, y) => x - y));
      expect(new Set(daConversa).size).toBe(daConversa.length);
      for (const id of daConversa) {
        expect(id).toBeGreaterThanOrEqual(ID_MENSAGEM_MINIMO);
        expect(id).toBeLessThanOrEqual(ID_MENSAGEM_MAXIMO);
      }
    }
    const globais = ordem.map((o) => o.id);
    expect(globais, 'a ordem de gravação não se lê nos ids').not.toEqual([...globais].sort((x, y) => x - y));
    // A hora continua cheia, nos dois lados.
    const horas = await q(
      sql`SELECT DISTINCT DATE_FORMAT(created_at, '%i:%s') AS ms FROM rh_complaint_messages WHERE complaint_id IN (${a.id}, ${b.id})`,
    );
    expect(horas).toEqual([{ ms: '00:00' }]);
    // A conversa da comissão e do acompanhamento sai na ordem de gravação.
    const vista = await rh('comissao', 'GET', `/denuncias/${a.id}`);
    expect(vista.statusCode, vista.body).toBe(200);
    const corpos = vista
      .json<{ mensagens: { corpo?: string; body?: string; mensagem?: string }[] }>()
      .mensagens.map((m) => m.corpo ?? m.body ?? m.mensagem ?? '');
    expect(corpos.map((c) => /Mensagem fictícia (\d+)/.exec(c)?.[1])).toEqual(['0', '2', '4', '6', '8']);
  });

  it('o passeio: começa na faixa sorteada, anda de 1 a 2^16 e não passa do teto', () => {
    for (let i = 0; i < 200; i++) {
      const primeiro = proximoIdDaMensagem(null);
      expect(primeiro).toBeGreaterThanOrEqual(ID_MENSAGEM_MINIMO);
      expect(primeiro).toBeLessThan(ID_MENSAGEM_MINIMO + FAIXA_PRIMEIRA_MENSAGEM);
      const segundo = proximoIdDaMensagem(primeiro);
      expect(segundo - primeiro).toBeGreaterThanOrEqual(1);
      expect(segundo - primeiro).toBeLessThanOrEqual(PASSO_MAXIMO_MENSAGEM);
    }
    expect(proximoIdDaMensagem(ID_MENSAGEM_MAXIMO - 1)).toBe(ID_MENSAGEM_MAXIMO);
  });

  it('as rotas da comissão (lista, denúncia, apuração, mensagem) não escrevem nada no log', async () => {
    await longeDaVirada();
    const { id } = await novaDenuncia();
    linhasDeLog.length = 0;
    expect((await rh('comissao', 'GET', '/denuncias')).statusCode).toBe(200);
    expect((await rh('comissao', 'GET', `/denuncias/${id}`)).statusCode).toBe(200);
    expect(
      (await rh('comissao', 'POST', `/denuncias/${id}/mensagens`, { mensagem: 'Pergunta fictícia.' }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await rh('comissao', 'PUT', `/denuncias/${id}/apuracao`, {
          situacao: 'em_apuracao',
          notasInternas: '',
          conclusao: '',
        })
      ).statusCode,
    ).toBe(200);
    const log = linhasDeLog.join('');
    expect(log).not.toContain('/rh/denuncias');
    expect(log).not.toContain('denuncias');
    // O log funciona (outra rota escreve): o silêncio é das rotas do canal.
    await rh('comissao', 'GET', '/me-nao-existe');
    expect(linhasDeLog.join('').length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
describe('fid2-02 e fid2-03: apuração', () => {
  const linha = async (id: number) =>
    (
      await q(
        sql`SELECT internal_notes, response, responded_at, DATE_FORMAT(responded_at, '%i:%s') AS ms FROM rh_complaints WHERE id = ${id}`,
      )
    )[0]!;

  it('fid2-02: conclusão sem mensagem anterior grava a hora cheia; mudar só a caixa da conclusão também grava', async () => {
    await longeDaVirada();
    const { id } = await novaDenuncia();
    const salvar = (conclusao: string) =>
      rh('comissao', 'PUT', `/denuncias/${id}/apuracao`, {
        situacao: 'em_apuracao',
        notasInternas: '',
        conclusao,
      });
    expect((await salvar('Conclusão fictícia')).statusCode).toBe(200);
    let l = await linha(id);
    expect(l.response).toBe('Conclusão fictícia');
    expect(l.ms).toBe('00:00');
    // Volta o responded_at para uma data antiga e muda só a caixa.
    await db().execute(sql`UPDATE rh_complaints SET responded_at = '2001-01-01 10:00:00' WHERE id = ${id}`);
    expect((await salvar('conclusão fictícia')).statusCode).toBe(200);
    l = await linha(id);
    expect(l.response).toBe('conclusão fictícia');
    expect(String(l.responded_at)).not.toMatch(/^2001-01-01/);
    // A mesma conclusão de novo: responded_at fica como está.
    await db().execute(sql`UPDATE rh_complaints SET responded_at = '2001-01-01 10:00:00' WHERE id = ${id}`);
    expect((await salvar('conclusão fictícia')).statusCode).toBe(200);
    expect(String((await linha(id)).responded_at)).toMatch(/^2001-01-01 10:00:00/);
  });

  it('fid2-03: "0" nas notas internas e na conclusão vira NULL (e não conta como conclusão nova)', async () => {
    await longeDaVirada();
    const { id } = await novaDenuncia();
    const r = await rh('comissao', 'PUT', `/denuncias/${id}/apuracao`, {
      situacao: 'em_apuracao',
      notasInternas: '0',
      conclusao: '0',
    });
    expect(r.statusCode, r.body).toBe(200);
    const l = await linha(id);
    expect(l.internal_notes).toBeNull();
    expect(l.response).toBeNull();
    expect(l.responded_at).toBeNull();
    expect(textoOuNulo('0')).toBeNull();
    expect(textoOuNulo('')).toBeNull();
    expect(textoOuNulo('00')).toBe('00');
    expect(textoOuNulo(' 0')).toBe(' 0');
  });
});
