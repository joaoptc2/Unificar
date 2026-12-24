/**
 * Revisão 1 da parte (b), as rotas (docs/porte-manutencao.md §18.17):
 *
 *  - seg1-02/carga1-01 (DM114): as listas que o PHP mostra inteiras
 *    (calibrações, planos, checklists e rotas) param no primeiro dos tetos de
 *    linhas e de bytes e avisam do corte (`total`, `cortada`); a lista de
 *    calibrações vai sem as observações e a de planos sem a descrição (até
 *    64 KB cada, lidas pelo detalhe na edição); uma vaga por processo para as
 *    listas (503 com Retry-After quando lotada); as exportações têm teto de
 *    bytes também (413);
 *  - web1-01 (XM110): a inspeção manda os locais que a pessoa viu; se a rota
 *    mudou desde que o formulário abriu, 409 e nada gravado.
 *
 * Os tetos são trocados em tempo de execução (o objeto do catálogo é o mesmo
 * das rotas) e voltam no fim de cada caso. Dados fictícios, com o prefixo P.
 */
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Manutencao } from '@unificar/shared';
import { comVagaDeLista } from '../../src/modulos/manutencao/listas';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { multipart } from '../apoio/intranet';
import {
  chavesDoPreset,
  criarEquipamento,
  limparGestao,
  limparManutencao,
  pastasDeTeste,
} from '../apoio/manutencao';

const G = Manutencao.MENSAGENS_GESTAO_MANUTENCAO;
const P = 'mt7r1_';
const SENHA = 'Senha@Forte1';
const MAN = `${API}/manutencao`;
type Tetos = { listaInteiraLinhas: number; listaInteiraBytes: number; exportacaoBytes: number };
const LG = Manutencao.LIMITES_GESTAO_MANUTENCAO as unknown as Tetos;
const ORIGINAIS: Tetos = {
  listaInteiraLinhas: LG.listaInteiraLinhas,
  listaInteiraBytes: LG.listaInteiraBytes,
  exportacaoBytes: LG.exportacaoBytes,
};

let amb: AmbienteTeste;
let pastas: ReturnType<typeof pastasDeTeste>;
let gestor: Sessao;
let equipamento = 0;
const db = () => amb.deps.banco.db;
const insert = async (q: ReturnType<typeof sql>) =>
  Number(((await db().execute(q)) as unknown as [{ insertId: number }])[0].insertId);
const contar = async (q: ReturnType<typeof sql>) =>
  Number(((await db().execute(q)) as unknown as [{ n: number }[]])[0][0]!.n);

const get = (url: string) => amb.app.inject({ method: 'GET', url, ...comSessao(gestor) });
const postJson = (url: string, payload: Record<string, unknown>) =>
  amb.app.inject({ method: 'POST', url, payload, ...comSessao(gestor) });

beforeAll(async () => {
  pastas = pastasDeTeste();
  amb = await montarAmbiente({ extra: { UPLOADS_DIR: pastas.uploads, STORAGE_DIR: pastas.storage } });
  await limparGestao(db(), P);
  await limparManutencao(db(), P);
  await limparFixtures(db(), P);
  const login = `${P}gestor`;
  const id = await criarUsuario(db(), {
    username: login,
    hash: await gerarHashSenha(SENHA),
    nome: 'Pessoa gestora',
    email: `${login}@example.com`,
  });
  await conceder(db(), 'user', id, 'manutencao', chavesDoPreset('manager'));
  await limparTentativas(amb.deps);
  gestor = (await entrar(amb.app, login, SENHA)).sessao!;
  equipamento = await criarEquipamento(db(), `${P}equipamento`);
}, 120_000);

afterEach(() => {
  Object.assign(LG, ORIGINAIS);
});

afterAll(async () => {
  Object.assign(LG, ORIGINAIS);
  await limparGestao(db(), P);
  await limparManutencao(db(), P);
  await limparFixtures(db(), P);
  await amb?.encerrar();
  pastas?.apagar();
});

describe('seg1-02/carga1-01: listas inteiras com teto, detalhe para a edição e vaga', () => {
  it('calibrações: corta no teto de linhas e no de bytes, sem as observações; o detalhe as traz', async () => {
    for (let i = 0; i < 5; i++) {
      await db().execute(
        sql`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date, result, responsible_body, responsible_person, observations)
            VALUES (1, ${equipamento}, CURDATE(), CURDATE() + INTERVAL ${i + 1} DAY, 'conforme', ${'o'.repeat(200)}, ${'p'.repeat(200)}, ${`obs ${i} ${'x'.repeat(60_000)}`})`,
      );
    }
    const url = `${MAN}/calibracoes?equipamento=${equipamento}`;
    let r = await get(url);
    expect(r.statusCode).toBe(200);
    let corpo = r.json<{ itens: Record<string, unknown>[]; total: number; cortada: boolean }>();
    expect([corpo.itens.length, corpo.total, corpo.cortada]).toEqual([5, 5, false]);
    // Sem as observações (60 KB cada): a lista inteira cabe em poucos KB.
    expect(corpo.itens.every((c) => !('observacoes' in c))).toBe(true);
    expect(r.payload.length).toBeLessThan(20_000);

    LG.listaInteiraLinhas = 3;
    r = await get(url);
    corpo = r.json();
    expect([corpo.itens.length, corpo.total, corpo.cortada]).toEqual([3, 5, true]);

    // 200 + 200 bytes do órgão e do responsável + a folga de cada linha: cabem 2 em 2 000.
    LG.listaInteiraLinhas = ORIGINAIS.listaInteiraLinhas;
    LG.listaInteiraBytes = 2000;
    r = await get(url);
    corpo = r.json();
    expect([corpo.itens.length, corpo.total, corpo.cortada]).toEqual([2, 5, true]);
    // A ordem da tela (próxima data) continua: as duas primeiras.
    const primeiro = corpo.itens[0]!.id as number;

    const d = await get(`${MAN}/calibracoes/${primeiro}`);
    expect(d.statusCode).toBe(200);
    expect(d.json<{ calibracao: { observacoes: string } }>().calibracao.observacoes).toMatch(
      /^obs 0 x{60000}$/,
    );
    expect((await get(`${MAN}/calibracoes/999999999`)).statusCode).toBe(404);
  });

  it('planos: corta no teto e vai sem a descrição; o detalhe a traz; checklists e rotas também cortam', async () => {
    for (let i = 0; i < 3; i++) {
      await db().execute(
        sql`INSERT INTO man_maintenance_plans (hospital_id, title, description, frequency, next_date)
            VALUES (1, ${`${P}plano ${i}`}, ${`descrição ${i} ${'d'.repeat(60_000)}`}, 'monthly', '1990-01-0${i + 1}')`,
      );
      await db().execute(
        sql`INSERT INTO man_cleaning_schedules (hospital_id, title, type, frequency, checklist_items)
            VALUES (1, ${`${P}checklist ${i}`}, 'concurrent', 'daily', '["a"]')`,
      );
      await db().execute(
        sql`INSERT INTO man_inspection_routes (hospital_id, title, locations) VALUES (1, ${`${P}rota ${i}`}, '["x"]')`,
      );
    }
    let r = await get(`${MAN}/preventivas`);
    expect(r.statusCode).toBe(200);
    let planos = r.json<{ itens: Record<string, unknown>[]; total: number; cortada: boolean }>();
    expect(planos.itens.every((p) => !('descricao' in p))).toBe(true);
    const meus = planos.itens.filter((p) => String(p.titulo).startsWith(P));
    expect(meus).toHaveLength(3);

    LG.listaInteiraLinhas = 2;
    r = await get(`${MAN}/preventivas`);
    planos = r.json();
    // Os planos de 1990 vêm primeiro (ordem da próxima data).
    expect(planos.itens.map((p) => p.titulo)).toEqual([`${P}plano 0`, `${P}plano 1`]);
    expect(planos.total).toBeGreaterThanOrEqual(3);
    expect(planos.cortada).toBe(true);

    const d = await get(`${MAN}/preventivas/${meus[0]!.id as number}`);
    expect(d.statusCode).toBe(200);
    expect(d.json<{ plano: { descricao: string } }>().plano.descricao).toMatch(/^descrição 0 d{60000}$/);
    expect((await get(`${MAN}/preventivas/999999999`)).statusCode).toBe(404);

    LG.listaInteiraLinhas = 1;
    for (const url of [`${MAN}/limpeza/checklists`, `${MAN}/inspecoes/rotas`]) {
      const l = (await get(url)).json<{ itens: unknown[]; total: number; cortada: boolean }>();
      expect(l.itens).toHaveLength(1);
      expect(l.total).toBeGreaterThanOrEqual(3);
      expect(l.cortada).toBe(true);
    }
  });

  it('com as vagas das listas tomadas, a lista responde 503 com Retry-After na hora, e volta quando soltam', async () => {
    let soltar!: () => void;
    const portao = new Promise<void>((ok) => (soltar = ok));
    // 4 montando e 32 na fila: a 37ª não espera.
    const presas = Array.from({ length: 36 }, () => comVagaDeLista(() => portao));
    try {
      const t0 = Date.now();
      const r = await get(`${MAN}/calibracoes?equipamento=${equipamento}`);
      expect([r.statusCode, r.headers['retry-after'], r.json().mensagem]).toEqual([
        503,
        '10',
        G.listasLotadas,
      ]);
      expect(Date.now() - t0).toBeLessThan(5000);
    } finally {
      soltar();
      await Promise.all(presas);
    }
    expect((await get(`${MAN}/calibracoes?equipamento=${equipamento}`)).statusCode).toBe(200);
  });

  it('exportações: acima do teto de bytes, 413 com a mensagem, antes de ler as linhas', async () => {
    // Uma calibração e uma execução de limpeza com observação longa, deste arquivo (limparGestao as apaga).
    await db().execute(
      sql`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date, result, observations)
          VALUES (1, ${equipamento}, CURDATE(), CURDATE() + INTERVAL 60 DAY, 'conforme', ${'w'.repeat(5000)})`,
    );
    const checklist = await insert(
      sql`INSERT INTO man_cleaning_schedules (hospital_id, title, type, frequency, checklist_items)
          VALUES (1, ${`${P}checklist exportado`}, 'concurrent', 'daily', '["a"]')`,
    );
    await db().execute(
      sql`INSERT INTO man_cleaning_executions (hospital_id, schedule_id, type, executed_by_name, observation, created_at)
          VALUES (1, ${checklist}, 'concurrent', 'Executor Fictício', ${'z'.repeat(5000)}, NOW())`,
    );
    for (const url of [`${MAN}/calibracoes/csv`, `${MAN}/limpeza/csv`, `${MAN}/calibracoes/impressao`]) {
      expect((await get(url)).statusCode, url).toBe(200);
    }
    LG.exportacaoBytes = 1000;
    for (const url of [`${MAN}/calibracoes/csv`, `${MAN}/limpeza/csv`, `${MAN}/calibracoes/impressao`]) {
      const r = await get(url);
      expect([r.statusCode, r.json().mensagem], url).toEqual([
        413,
        G.exportacaoGrandeDemais(1000 / 1024 / 1024),
      ]);
    }
  });
});

describe('web1-01: a rota mudou enquanto a pessoa preenchia', () => {
  it('locais diferentes dos da rota: 409 e nada gravado; iguais ou sem locais (cliente antigo): grava', async () => {
    const rota = await insert(
      sql`INSERT INTO man_inspection_routes (hospital_id, title, locations) VALUES (1, ${`${P}rota viva`}, '["Corredor A","Sala B"]')`,
    );
    const execucoes = () =>
      contar(sql`SELECT COUNT(*) AS n FROM man_inspection_executions WHERE route_id = ${rota}`);
    const pontos = [
      { posicao: 0, status: 'pass', observacao: '' },
      { posicao: 1, status: 'fail', observacao: 'vazamento' },
    ];
    // O formulário foi aberto com outra lista (alguém trocou "Sala B" por "Sala C" no meio).
    let r = await postJson(`${MAN}/inspecoes`, {
      rotaId: rota,
      executor: 'Executor Fictício',
      pontos,
      observacao: '',
      locais: ['Corredor A', 'Sala C'],
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([409, G.rotaMudou]);
    expect(await execucoes()).toBe(0);
    // A mesma conferência pelo multipart (o que a tela manda, com foto ou sem).
    const m = multipart({
      rotaId: String(rota),
      executor: 'Executor Fictício',
      pontos: JSON.stringify(pontos),
      observacao: '',
      locais: JSON.stringify(['Corredor A']),
    });
    r = await amb.app.inject({
      method: 'POST',
      url: `${MAN}/inspecoes`,
      payload: m.payload,
      ...comSessao(gestor, m.headers),
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([409, G.rotaMudou]);
    expect(await execucoes()).toBe(0);

    r = await postJson(`${MAN}/inspecoes`, {
      rotaId: rota,
      executor: 'Executor Fictício',
      pontos,
      observacao: '',
      locais: ['Corredor A', 'Sala B'],
    });
    expect([r.statusCode, r.json().mensagem]).toEqual([200, G.inspecaoRegistrada]);
    r = await postJson(`${MAN}/inspecoes`, {
      rotaId: rota,
      executor: 'Executor Fictício',
      pontos,
      observacao: '',
    });
    expect(r.statusCode).toBe(200);
    expect(await execucoes()).toBe(2);
  });
});
