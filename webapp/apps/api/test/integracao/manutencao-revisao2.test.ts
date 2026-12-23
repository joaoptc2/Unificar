/**
 * Regressões da revisão 2 da Manutenção, parte (a) (docs/porte-manutencao.md
 * §16.10): cada teste falhava antes da correção e passa depois.
 *
 *  - seg2-01: atrás do IP isento (o NAT do hospital), o limite por local
 *    conta por aparelho (cookie do GET do local) e não por IP: 61 POSTs de um
 *    aparelho não bloqueiam o quarto para os outros aparelhos da rede;
 *  - fid2-01: etiquetas, CSV e impressão abertos sem sessão voltam ao próprio
 *    endereço (com a query) depois do login, como o intended_url do PHP;
 *  - carga2-01: o histórico do equipamento tem teto (os N mais recentes nas
 *    listas, os totais sobre tudo) e sai igual ao começo do histórico inteiro;
 *  - carga2-02: o CSV e a impressão das OS no teto máximo (50 000) não param
 *    o laço de eventos num trecho só (lidos em páginas, escritos em lotes e
 *    entregues em fluxo).
 *
 * Dados fictícios, com o prefixo P.
 */
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { manEquipment, manOsHistory, manOsParts, manParts, manServiceOrders, users } from '@unificar/db';
import { Manutencao } from '@unificar/shared';
import {
  arquivoCsv,
  paginaDeImpressao,
  pedacosDaImpressao,
  pedacosDoCsv,
} from '../../src/modulos/manutencao/csv';
import {
  linhaDoTempo,
  totaisDoHistorico,
  type PecaDoHistorico,
} from '../../src/modulos/manutencao/historico';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import {
  chavesDoPreset,
  criarEquipamento,
  criarLocal,
  criarPeca,
  limparManutencao,
} from '../apoio/manutencao';

const M = Manutencao.MENSAGENS_MANUTENCAO;
const P = 'mt7v2_';
const SENHA = 'Senha@Forte1';
const MAN = `${API}/manutencao`;
const PUB = `${API}/publico/manutencao`;
const ISENTO = '203.0.113.10';

let amb: AmbienteTeste;
let sessao: Sessao;
const db = () => amb.deps.banco.db;

/** Uma tabela de 0 a 9999 (quatro dígitos cruzados), para gerar linhas no banco. */
const SEQ = sql.raw(
  `(SELECT a.d + b.d * 10 + c.d * 100 + e.d * 1000 AS n FROM ${[0, 1, 2, 3]
    .map(
      () =>
        '(SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)',
    )
    .map((t, i) => `${t} ${'abce'[i]}`)
    .join(', ')})`,
);

async function apagarOsGeradas(): Promise<void> {
  const oss = sql`(SELECT id FROM (SELECT id FROM man_service_orders WHERE os_number LIKE 'OS-R2%') t)`;
  await db().execute(sql`DELETE FROM man_os_parts WHERE os_id IN ${oss}`);
  await db().execute(sql`DELETE FROM man_os_history WHERE os_id IN ${oss}`);
  await db().execute(sql`DELETE FROM man_service_orders WHERE os_number LIKE 'OS-R2%'`);
}

beforeAll(async () => {
  amb = await montarAmbiente({
    extra: {
      MAN_PUBLICO_IP_EXEMPT: ISENTO,
      RATE_LIMIT_MAN_PUBLICO_LOCAL: '60',
      RATE_LIMIT_MAN_PUBLICO_SEM_APARELHO: '3',
      // O teto global do contexto público não entra nesta conta.
      RATE_LIMIT_PUBLIC_PER_MIN: '10000',
      MAN_CSV_MAX_LINHAS: '50000',
    },
  });
  await apagarOsGeradas();
  await limparManutencao(db(), P);
  await limparFixtures(db(), P);
  const hash = await gerarHashSenha(SENHA);
  const id = await criarUsuario(db(), {
    username: `${P}gestor`,
    hash,
    nome: 'Pessoa gestora',
    email: `${P}gestor@example.com`,
  });
  await conceder(db(), 'user', id, 'manutencao', chavesDoPreset('manager'));
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, `${P}gestor`, SENHA)).sessao!;
}, 90_000);

afterAll(async () => {
  await apagarOsGeradas();
  await limparManutencao(db(), P);
  await limparFixtures(db(), P);
  await amb?.encerrar();
});

// ---------------------------------------------------------------------------
// seg2-01
// ---------------------------------------------------------------------------

describe('seg2-01: limite por local atrás do IP isento', () => {
  it('conta por aparelho: 61 POSTs de um aparelho não bloqueiam o quarto para os outros da mesma rede', async () => {
    const token = 'ab'.repeat(16);
    await criarLocal(db(), `${P}Quarto 7`, token);
    const xff = { 'x-forwarded-for': ISENTO };
    const aparelho = async () => {
      const r = await amb.app.inject({ method: 'GET', url: `${PUB}/locais?token=${token}`, headers: xff });
      expect(r.statusCode).toBe(200);
      const c = r.cookies.find((x) => x.name === 'unificar_man_aparelho');
      expect(c, 'o GET do local entrega o cookie do aparelho').toBeDefined();
      expect(c).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: `${API}/publico/manutencao` });
      return c!.value;
    };
    const a = await aparelho();
    const b = await aparelho();
    // O cookie é assinado pelo servidor (seg3-01): <aleatório>.<emitido>.<hmac>.
    expect(a).toMatch(/^[0-9a-f]{32}\.\d+\.[0-9a-f]{32}$/);
    expect(b).not.toBe(a);
    const limpeza = (cookie?: string) =>
      amb.app.inject({
        method: 'POST',
        url: `${PUB}/locais/limpeza`,
        payload: { token },
        headers: { ...xff, ...(cookie ? { cookie: `unificar_man_aparelho=${cookie}` } : {}) },
      });
    const st: number[] = [];
    for (let i = 0; i < 61; i++) st.push((await limpeza(a)).statusCode);
    expect(st.filter((s) => s === 200)).toHaveLength(60);
    const bloqueado = await limpeza(a);
    expect(bloqueado.statusCode).toBe(429);
    expect(bloqueado.json().mensagem).toBe(M.muitasSolicitacoesDoLocal(60));
    // Outro aparelho da mesma rede (mesmo IP) continua chamando o mesmo quarto.
    expect((await limpeza(b)).statusCode).toBe(200);
    // Sem o cookie: um balde comum pequeno, que não alcança quem tem o cookie.
    const semCookie: number[] = [];
    for (let i = 0; i < 4; i++) semCookie.push((await limpeza()).statusCode);
    expect(semCookie).toEqual([200, 200, 200, 429]);
    expect((await limpeza(b)).statusCode).toBe(200);
    // O chamado (multipart) segue o mesmo balde do aparelho.
    const c = await aparelho();
    const chamado = await amb.app.inject({
      method: 'POST',
      url: `${PUB}/locais/chamado`,
      payload: { token, titulo: `${P}Torneira` },
      headers: { ...xff, cookie: `unificar_man_aparelho=${c}` },
    });
    expect(chamado.statusCode, chamado.body).toBe(200);
    // Nenhuma chave do Redis guarda o cookie ou o IP crus.
    const chaves = await amb.deps.redis.keys(`${amb.deps.config.REDIS_PREFIX}rl:man:*`);
    expect(chaves.join(' ')).not.toContain(a);
    expect(chaves.join(' ')).not.toContain(ISENTO);
  }, 60_000);

  it('fora da rede isenta continua por local e IP', async () => {
    const token = 'cd'.repeat(16);
    await criarLocal(db(), `${P}Quarto 8`, token);
    const outro = await montarAmbiente({
      extra: { RATE_LIMIT_MAN_PUBLICO_LOCAL: '2', RATE_LIMIT_MAN_PUBLICO_IP: '1000' },
    });
    try {
      const post = (ip: string) =>
        outro.app.inject({
          method: 'POST',
          url: `${PUB}/locais/limpeza`,
          payload: { token },
          headers: { 'x-forwarded-for': ip },
        });
      expect([
        (await post('198.51.100.7')).statusCode,
        (await post('198.51.100.7')).statusCode,
        (await post('198.51.100.7')).statusCode,
        (await post('198.51.100.8')).statusCode,
      ]).toEqual([200, 200, 429, 200]);
    } finally {
      await outro.encerrar();
    }
  });
});

// ---------------------------------------------------------------------------
// fid2-01
// ---------------------------------------------------------------------------

describe('fid2-01: páginas do servidor abertas sem sessão voltam ao próprio endereço', () => {
  const navegar = (url: string) =>
    amb.app.inject({ method: 'GET', url, headers: { 'sec-fetch-mode': 'navigate' } });

  it('etiquetas (com ids, tamanho e o que ocultar), CSV e impressão', async () => {
    const etq = await navegar(`${MAN}/equipamentos/etiquetas?ids=7,8&tamanho=a4&ocultar=org`);
    expect(etq.statusCode).toBe(303);
    expect(etq.headers.location).toBe(
      `${API.replace(/\/api$/, '')}/entrar?volta=${encodeURIComponent('/manutencao/equipamentos/etiquetas?ids=7,8&tamanho=a4&ocultar=org')}`,
    );
    for (const [rota, volta] of [
      ['/os/csv', '/manutencao/os/csv'],
      ['/os/impressao', '/manutencao/os/impressao'],
    ] as const) {
      const r = await navegar(`${MAN}${rota}`);
      expect(r.statusCode).toBe(303);
      expect(r.headers.location).toBe(
        `${API.replace(/\/api$/, '')}/entrar?volta=${encodeURIComponent(volta)}`,
      );
    }
    // O fetch da tela continua recebendo o 401 em JSON.
    expect((await amb.app.inject({ method: 'GET', url: `${MAN}/os/csv` })).statusCode).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// carga2-01
// ---------------------------------------------------------------------------

describe('carga2-01: histórico do equipamento com teto', () => {
  it('3 000 OS, 6 000 peças e 9 000 mudanças de status: listas cortadas, totais de tudo, igual ao histórico inteiro', async () => {
    const eqId = await criarEquipamento(db(), `${P}Autoclave`, {
      assetCode: '100000000107',
      installationDate: '2014-03-10',
    });
    await db()
      .update(manEquipment)
      .set({
        status: 'inactive',
        deactivationDate: '2026-07-01 10:00:00',
        deactivationReason: 'Fim da vida útil',
      })
      .where(eq(manEquipment.id, eqId));
    const p1 = await criarPeca(db(), `${P}Filtro`, 100, { code: 'F-1' });
    const p2 = await criarPeca(db(), `${P}Junta`, 100);
    // created_at em trincas iguais (desempate pelo id), peças e status com datas repetidas.
    await db().execute(sql`
      INSERT INTO man_service_orders (hospital_id, equipment_id, os_number, type, priority, status, title,
        created_at, completed_at, downtime_start, downtime_end, cost, labor_hours, labor_cost_per_hour)
      SELECT 1, ${eqId}, CONCAT('OS-R2H-', LPAD(n, 5, '0')),
        IF(n % 3 = 0, 'corrective', 'preventive'), 'medium',
        ELT(1 + n % 5, 'open', 'in_progress', 'waiting_part', 'completed', 'cancelled'),
        CONCAT('Revisão ', n),
        DATE_SUB('2026-06-01 12:00:00', INTERVAL FLOOR(n / 3) HOUR),
        IF(n % 5 = 3, DATE_SUB('2026-06-01 13:00:00', INTERVAL FLOOR(n / 3) HOUR), NULL),
        IF(n % 4 = 0, DATE_SUB('2026-06-01 12:00:00', INTERVAL FLOOR(n / 3) HOUR), NULL),
        IF(n % 4 = 0, DATE_SUB('2026-06-01 15:30:00', INTERVAL FLOOR(n / 3) HOUR), NULL),
        IF(n % 7 = 0, (n % 13) * 1.5, NULL), IF(n % 2 = 0, 0.5, NULL), IF(n % 2 = 0, 10.01, NULL)
      FROM ${SEQ} seq WHERE n < 3000`);
    const oss = sql`(SELECT id, created_at FROM man_service_orders WHERE equipment_id = ${eqId})`;
    await db().execute(sql`
      INSERT INTO man_os_parts (os_id, part_id, quantity, unit_cost, created_at)
      SELECT so.id, IF(k = 0, ${p1}, ${p2}), 1 + so.id % 3, IF(k = 0, 2.5, 0.35),
        DATE_ADD(so.created_at, INTERVAL (so.id % 2) * 20 MINUTE)
      FROM ${oss} so CROSS JOIN (SELECT 0 k UNION ALL SELECT 1) t`);
    await db().execute(sql`
      INSERT INTO man_os_history (os_id, user_name, action, details, created_at)
      SELECT so.id, IF(k = 1, NULL, 'Pessoa fictícia'), 'Status alterado', CONCAT('Novo status: ', k),
        DATE_ADD(so.created_at, INTERVAL k * 30 MINUTE)
      FROM ${oss} so CROSS JOIN (SELECT 0 k UNION ALL SELECT 1 UNION ALL SELECT 2) t`);
    await db().execute(sql`
      INSERT INTO man_os_history (os_id, user_name, action, details, created_at)
      SELECT so.id, NULL, 'OS criada', 'fora da linha do tempo', so.created_at FROM ${oss} so`);

    const r = await amb.app.inject({
      method: 'GET',
      url: `${MAN}/equipamentos/${eqId}/historico`,
      ...comSessao(sessao),
    });
    expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
    const h = r.json<Manutencao.HistoricoEquipamento>();
    const N = Manutencao.LIMITES_MANUTENCAO.historicoItensMax;
    expect(h.os).toHaveLength(N);
    expect(h.eventos).toHaveLength(N);
    expect(h.omitidos).toEqual({
      eventos: 1 + 1 + 3000 + 6000 + 9000 - N,
      os: 3000 - N,
      calibracoes: 0,
      planos: 0,
    });
    // Antes: ~3 MB com tudo; com o teto, poucas centenas de KB.
    expect(r.body.length).toBeLessThan(400_000);

    // A referência: tudo lido de uma vez, como o histórico era montado antes.
    const so = manServiceOrders;
    const todas = await db()
      .select({
        id: so.id,
        osNumber: so.osNumber,
        title: so.title,
        type: so.type,
        status: so.status,
        priority: so.priority,
        createdAt: so.createdAt,
        completedAt: so.completedAt,
        downtimeStart: so.downtimeStart,
        downtimeEnd: so.downtimeEnd,
        cost: so.cost,
        laborHours: so.laborHours,
        laborCostPerHour: so.laborCostPerHour,
        techName: users.name,
      })
      .from(so)
      .leftJoin(users, eq(users.id, so.assignedTo))
      .where(eq(so.equipmentId, eqId))
      .orderBy(desc(so.createdAt), desc(so.id));
    const ids = todas.map((o) => o.id);
    const pecas = await db()
      .select({
        id: manOsParts.id,
        osId: manOsParts.osId,
        quantity: manOsParts.quantity,
        unitCost: manOsParts.unitCost,
        createdAt: manOsParts.createdAt,
        partName: manParts.name,
        partCode: manParts.code,
      })
      .from(manOsParts)
      .innerJoin(manParts, eq(manParts.id, manOsParts.partId))
      .where(inArray(manOsParts.osId, ids))
      .orderBy(asc(manOsParts.createdAt), asc(manOsParts.id));
    const pecasPorOs = new Map<number, PecaDoHistorico[]>();
    for (const p of pecas) pecasPorOs.set(p.osId, [...(pecasPorOs.get(p.osId) ?? []), p]);
    const status = await db()
      .select({
        id: manOsHistory.id,
        osId: manOsHistory.osId,
        action: manOsHistory.action,
        details: manOsHistory.details,
        userName: manOsHistory.userName,
        createdAt: manOsHistory.createdAt,
      })
      .from(manOsHistory)
      .where(inArray(manOsHistory.osId, ids))
      .orderBy(asc(manOsHistory.createdAt), asc(manOsHistory.id));
    const [cadastro] = await db()
      .select({ c: manEquipment.createdAt })
      .from(manEquipment)
      .where(eq(manEquipment.id, eqId));
    const base = {
      codigo: '100000000107',
      createdAt: cadastro!.c,
      installationDate: '2014-03-10',
      acquisitionDate: null,
      deactivationDate: '2026-07-01 10:00:00',
      deactivationReason: 'Fim da vida útil',
    };
    const referencia = linhaDoTempo(
      base,
      todas,
      pecasPorOs,
      status.filter((s) => s.action === 'Status alterado'),
      [],
      [],
    );
    expect(referencia).toHaveLength(1 + 1 + 3000 + 6000 + 9000);
    expect(h.eventos).toEqual(referencia.slice(0, N));
    expect(h.totais).toEqual(totaisDoHistorico(base, todas, pecasPorOs, [], 0));
    expect(h.os.map((o) => o.numero)).toEqual(todas.slice(0, N).map((o) => o.osNumber));
  }, 120_000);
});

// ---------------------------------------------------------------------------
// carga2-02
// ---------------------------------------------------------------------------

/** O maior intervalo entre dois tiques de um relógio de 5 ms enquanto `f` roda (a parada do laço). */
async function maiorParada(f: () => Promise<unknown>): Promise<number> {
  let ultimo = performance.now();
  let maior = 0;
  const relogio = setInterval(() => {
    const agora = performance.now();
    maior = Math.max(maior, agora - ultimo);
    ultimo = agora;
  }, 5);
  try {
    await f();
  } finally {
    clearInterval(relogio);
  }
  return maior;
}

describe('carga2-02: CSV e impressão das OS em lotes', () => {
  it('os pedaços em fluxo dão o mesmo texto do arquivo montado num trecho só', async () => {
    const colunas = ['A', 'B'];
    const linhas = Array.from({ length: 1234 }, (_, i) => [`=x${i}`, `linha;${i}\n"aspas"`]);
    const juntar = async (g: AsyncGenerator<string>) => {
      let t = '';
      for await (const p of g) t += p;
      return t;
    };
    expect(await juntar(pedacosDoCsv(colunas, linhas))).toBe(arquivoCsv(colunas, linhas));
    const dados = {
      titulo: 'T',
      organizacao: 'O',
      geradoEm: '01/01/2026 10:00',
      colunas,
      linhas,
      nonce: 'n',
    };
    expect(await juntar(pedacosDaImpressao(dados))).toBe(paginaDeImpressao(dados));
    expect(await juntar(pedacosDoCsv(colunas, []))).toBe(arquivoCsv(colunas, []));
  });

  it('50 000 OS (o teto máximo do MAN_CSV_MAX_LINHAS): o laço de eventos não para mais que 200 ms', async () => {
    // A unidade fica com exatamente 50 000 OS (o que os outros testes deixaram conta).
    await apagarOsGeradas();
    const [ja] = await db()
      .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
      .from(manServiceOrders)
      .where(eq(manServiceOrders.hospitalId, 1));
    const falta = 50_000 - (ja?.n ?? 0);
    await db().execute(sql`
      INSERT INTO man_service_orders (hospital_id, os_number, type, priority, status, title, created_at, cost)
      SELECT 1, CONCAT('OS-R2C-', LPAD(n + d.k * 10000, 6, '0')), 'corrective', 'medium', 'open',
        CONCAT('Exportação ', n), DATE_SUB('2026-06-01 12:00:00', INTERVAL n + d.k * 10000 MINUTE), 12.5
      FROM ${SEQ} seq CROSS JOIN (SELECT 0 k UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4) d
      WHERE n + d.k * 10000 < ${falta}`);
    for (const rota of ['/os/csv', '/os/impressao']) {
      let resposta: { statusCode: number; body: string } | undefined;
      const parada = await maiorParada(async () => {
        resposta = await amb.app.inject({ method: 'GET', url: `${MAN}${rota}`, ...comSessao(sessao) });
      });
      expect(resposta!.statusCode, rota).toBe(200);
      expect(resposta!.body.length, rota).toBeGreaterThan(1_000_000);
      // Antes: ~500 ms (CSV) e ~870 ms (impressão) num trecho só; depois, 25–70 ms.
      expect(parada, `${rota}: maior parada do laço (ms)`).toBeLessThan(200);
    }
  }, 120_000);
});
