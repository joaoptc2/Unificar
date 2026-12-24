/**
 * Correção das correções da parte (b) (docs/porte-manutencao.md §18.19): os
 * testes que pegam a volta dos defeitos que as rodadas 1 e 2 corrigiram mas
 * cujos testes não percebiam:
 *
 *  - seg1-02: a lista de calibrações não lê as observações do banco (o
 *    contrato da resposta jogava fora o campo a mais e o teto de bytes não as
 *    contava: com a coluna de volta à consulta a resposta saía igual);
 *  - seg2-02: a lista de inspeções lê só 41 caracteres da observação (o corte
 *    em 40 também é feito no JS: com a coluna inteira a resposta saía igual);
 *  - carga2-02/carga2-03: /indicadores e /anvisa passam pela vaga de leitura
 *    pesada (503 com Retry-After quando lota);
 *  - vc-carga-01: o teto de bytes das exportações decide pela soma crua
 *    (SUM(LENGTH), no banco) quando ela basta, e só conta o escape na faixa
 *    de dúvida, no JS, sobre as linhas já lidas e parando quando passa do
 *    teto — nenhum REPLACE no banco.
 *
 * Cada caso mede o que o pedido pede e recebe do banco (espiarBanco): o
 * texto das consultas e os bytes que chegaram pelos sockets.
 */
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Manutencao } from '@unificar/shared';
import { bytesDoTextoNaSaida, FIXO_POR_CAMPO } from '../../src/modulos/manutencao/csv';
import { comVagaDeLeituraPesada, FOLGA_LINHA } from '../../src/modulos/manutencao/listas';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { espiarBanco } from '../apoio/espiaoDoBanco';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import {
  chavesDoPreset,
  criarEquipamento,
  limparGestao,
  limparManutencao,
  pastasDeTeste,
} from '../apoio/manutencao';

const G = Manutencao.MENSAGENS_GESTAO_MANUTENCAO;
const P = 'mt7r3_';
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

const get = (url: string) => amb.app.inject({ method: 'GET', url, ...comSessao(gestor) });
/** O pedido com o espião ligado: a resposta, as consultas e os bytes lidos do banco. */
const medir = (url: string) => espiarBanco(amb.deps.banco, () => get(url));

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

describe('seg1-02: a lista de calibrações não lê as observações', () => {
  it('5 observações de 60 KB: a lista lê do banco poucos KB e nenhuma consulta pede observations; o detalhe lê a dele', async () => {
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) {
      ids.push(
        await insert(
          sql`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date, result, responsible_body, responsible_person, observations)
              VALUES (1, ${equipamento}, CURDATE(), CURDATE() + INTERVAL ${i + 1} DAY, 'conforme', 'Órgão fictício', 'Pessoa fictícia', ${`obs ${i} ${'x'.repeat(60_000)}`})`,
        ),
      );
    }
    const lista = await medir(`${MAN}/calibracoes?equipamento=${equipamento}`);
    expect(lista.resultado.statusCode).toBe(200);
    expect(lista.resultado.json<{ itens: unknown[] }>().itens).toHaveLength(5);
    // Com a coluna na consulta, 5 × 60 KB chegam ao processo (e o contrato os jogaria fora).
    expect(lista.bytesLidos, 'bytes lidos do banco pela lista').toBeLessThan(30_000);
    expect(lista.consultas.length).toBeGreaterThan(0);
    for (const c of lista.consultas) expect(c, 'consulta da lista').not.toMatch(/observations/i);

    // O instrumento mede de verdade: o detalhe traz as observações dele.
    const detalhe = await medir(`${MAN}/calibracoes/${ids[0]}`);
    expect(detalhe.resultado.statusCode).toBe(200);
    expect(detalhe.bytesLidos).toBeGreaterThan(60_000);
    expect(detalhe.consultas.some((c) => /observations/i.test(c))).toBe(true);
  });
});

describe('seg2-02: a lista de inspeções lê só o começo da observação', () => {
  it('3 observações de 60 KB: a lista lê do banco poucos KB a mais, com LEFT(…, 41); o detalhe lê a dele', async () => {
    const rota = await insert(
      sql`INSERT INTO man_inspection_routes (hospital_id, title, locations, status) VALUES (1, ${`${P}rota`}, '["A","B"]', 'active')`,
    );
    // O que a lista lê com o banco como está (outras inspeções da unidade de outros testes).
    const antes = await medir(`${MAN}/inspecoes`);
    expect(antes.resultado.statusCode).toBe(200);
    const pontos = JSON.stringify([
      { location: 'A', status: 'pass', observation: '' },
      { location: 'B', status: 'fail', observation: 'o'.repeat(500) },
    ]);
    let detalheId = 0;
    for (let i = 0; i < 3; i++) {
      detalheId =
        await insert(sql`INSERT INTO man_inspection_executions (hospital_id, route_id, executed_by_name, results, observation)
                                   VALUES (1, ${rota}, ${`${P}executor`}, ${pontos}, ${`Observação ${i} ${'y'.repeat(60_000)}`})`);
    }
    const depois = await medir(`${MAN}/inspecoes`);
    expect(depois.resultado.statusCode).toBe(200);
    const itens = depois.resultado.json<{ itens: { id: number; observacao: string | null }[] }>().itens;
    expect(itens.find((i) => i.id === detalheId)?.observacao).toBe(
      Manutencao.cortarComoMbStrimwidth(`Observação 2 ${'y'.repeat(60_000)}`, 40, '...'),
    );
    // Com a observação inteira na consulta, as 3 linhas novas trariam 180 KB.
    expect(depois.bytesLidos - antes.bytesLidos, 'bytes a mais pelas 3 inspeções novas').toBeLessThan(10_000);
    const daLista = depois.consultas.filter(
      (c) => /man_inspection_executions/.test(c) && /ORDER BY/i.test(c),
    );
    expect(daLista).toHaveLength(1);
    expect(daLista[0]).toMatch(/LEFT\(ie\.observation, 41\)/);
    expect(daLista[0]!.replace(/LEFT\(ie\.observation, 41\)/g, '')).not.toMatch(/observation/);

    const detalhe = await medir(`${MAN}/inspecoes/${detalheId}`);
    expect(detalhe.resultado.statusCode).toBe(200);
    expect(detalhe.bytesLidos).toBeGreaterThan(60_000);
  });
});

describe('carga2-02/carga2-03: Indicadores e ANVISA na vaga de leitura pesada', () => {
  it('com as vagas tomadas, 503 com Retry-After na hora nas duas rotas, e 200 quando soltam', async () => {
    let soltar!: () => void;
    const portao = new Promise<void>((ok) => (soltar = ok));
    // 2 lendo e 32 na fila: a 35ª não espera.
    const presas = Array.from({ length: 34 }, () => comVagaDeLeituraPesada(() => portao));
    try {
      for (const url of [`${MAN}/indicadores`, `${MAN}/anvisa`]) {
        const t0 = Date.now();
        const r = await get(url);
        expect([r.statusCode, r.headers['retry-after'], r.json().mensagem], url).toEqual([
          503,
          '10',
          G.leiturasLotadas,
        ]);
        expect(Date.now() - t0, url).toBeLessThan(5000);
      }
    } finally {
      soltar();
      await Promise.all(presas);
    }
    for (const url of [`${MAN}/indicadores`, `${MAN}/anvisa`])
      expect((await get(url)).statusCode, url).toBe(200);
  });
});

/**
 * A conta de antes, no banco (XM131, carga2-01): um REPLACE por especial. Fica
 * aqui como referência — a decisão nova tem de ser a mesma, sem pedir isto ao
 * banco.
 */
function bytesNaSaidaReferencia(coluna: SQL, formato: 'csv' | 'print'): SQL {
  const x = sql`COALESCE(${coluna}, '')`;
  const quantos = (c: string) => sql`(LENGTH(${x}) - LENGTH(REPLACE(${x}, ${c}, '')))`;
  if (formato === 'csv') return sql`(LENGTH(${x}) + ${quantos('"')} + 3)`;
  return sql`(LENGTH(${x}) + 6 * ${quantos('\n')} + 6 * ${quantos('\r')} + 5 * ${quantos('"')} + 5 * ${quantos("'")} + 4 * ${quantos('&')} + 3 * ${quantos('<')} + 3 * ${quantos('>')} + 9)`;
}

const numero = async (q: SQL) =>
  Number(((await db().execute(q)) as unknown as [{ n: number | string }[]])[0][0]!.n);

/** O total de saída da exportação de calibrações da unidade 1 pela conta de antes. */
const totalCalibracoes = (formato: 'csv' | 'print') => {
  const r = (c: SQL) => bytesNaSaidaReferencia(c, formato);
  return numero(sql`
    SELECT COALESCE(SUM(${r(sql`e.name`)} + ${r(sql`e.asset_code`)} + ${r(sql`e.code`)} + ${r(sql`c.responsible_body`)} + ${r(sql`c.responsible_person`)} + ${r(sql`c.observations`)} + ${FOLGA_LINHA}), 0) AS n
      FROM man_equipment_calibrations c JOIN man_equipment e ON e.id = c.equipment_id
     WHERE c.hospital_id = 1`);
};

/** O total de saída da exportação de limpeza da unidade 1 pela conta de antes. */
const totalLimpeza = (formato: 'csv' | 'print') => {
  const r = (c: SQL) => bytesNaSaidaReferencia(c, formato);
  return numero(sql`
    SELECT COALESCE(SUM(${r(sql`s.name`)} + ${r(sql`cs.title`)} + ${r(sql`ce.executed_by_name`)} + ${r(sql`ce.observation`)} + ${FOLGA_LINHA}), 0) AS n
      FROM man_cleaning_executions ce
      LEFT JOIN man_sectors s ON s.id = ce.sector_id
      LEFT JOIN man_cleaning_schedules cs ON cs.id = ce.schedule_id
     WHERE ce.hospital_id = 1`);
};

describe('vc-carga-01: o teto das exportações decide sem REPLACE no banco', () => {
  const semReplace = (consultas: string[]) => {
    for (const c of consultas) expect(c, 'consulta da exportação').not.toMatch(/REPLACE\s*\(/i);
  };

  it('a conta do JS é a de antes, em textos com todos os especiais e multibyte', async () => {
    const textos = [
      '',
      'simples',
      'aspas "duplas" e \'simples\'',
      'quebras\nde\r\nlinha\r',
      '<b>&amp;</b> & < >',
      'ação, coração, 😀 e "ç"',
      '\n'.repeat(50) + '"'.repeat(30) + "'".repeat(20) + '&<>'.repeat(10),
    ];
    for (const formato of ['csv', 'print'] as const) {
      for (const t of textos) {
        const ref = await numero(sql`SELECT ${bytesNaSaidaReferencia(sql`${t}`, formato)} AS n`);
        expect(
          bytesDoTextoNaSaida(t, formato) + FIXO_POR_CAMPO[formato],
          `${formato}: ${JSON.stringify(t)}`,
        ).toBe(ref);
      }
      expect(bytesDoTextoNaSaida(null, formato)).toBe(0);
    }
  });

  it('acima do teto já pela soma crua: 413 sem REPLACE e sem ler as linhas', async () => {
    const eq = await criarEquipamento(db(), `${P}equipamento exportado`);
    for (let i = 0; i < 3; i++)
      await db().execute(
        sql`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date, result, observations)
            VALUES (1, ${eq}, CURDATE(), CURDATE() + INTERVAL 90 DAY, 'conforme', ${'"'.repeat(60_000)})`,
      );
    const checklist = await insert(
      sql`INSERT INTO man_cleaning_schedules (hospital_id, title, type, frequency, checklist_items)
          VALUES (1, ${`${P}checklist exportado`}, 'concurrent', 'daily', '["a"]')`,
    );
    for (let i = 0; i < 3; i++)
      await db().execute(
        sql`INSERT INTO man_cleaning_executions (hospital_id, schedule_id, type, executed_by_name, observation, created_at)
            VALUES (1, ${checklist}, 'concurrent', 'Executor Fictício', ${"'".repeat(60_000)}, NOW())`,
      );
    LG.exportacaoBytes = 50_000;
    for (const url of [
      `${MAN}/calibracoes/csv`,
      `${MAN}/calibracoes/impressao`,
      `${MAN}/limpeza/csv`,
      `${MAN}/limpeza/impressao`,
    ]) {
      const m = await medir(url);
      expect([m.resultado.statusCode, m.resultado.json().mensagem], url).toEqual([
        413,
        G.exportacaoGrandeDemais(50_000 / 1024 / 1024),
      ]);
      semReplace(m.consultas);
      // As observações de 60 KB não chegam ao processo: a decisão é da soma.
      expect(m.bytesLidos, url).toBeLessThan(20_000);
    }
  });

  it('na faixa de dúvida (cabe cru, não escapado): a mesma decisão da conta de antes, no byte exato, sem REPLACE', async () => {
    const eq = await criarEquipamento(db(), `${P}equipamento na faixa`);
    await db().execute(
      sql`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date, result, responsible_body, observations)
          VALUES (1, ${eq}, CURDATE(), CURDATE() + INTERVAL 120 DAY, 'conforme', ${'Órgão "A" & <B>'}, ${`linha\r\n`.repeat(5000) + '"\'&<>'.repeat(500)})`,
    );
    const checklist = await insert(
      sql`INSERT INTO man_cleaning_schedules (hospital_id, title, type, frequency, checklist_items)
          VALUES (1, ${`${P}checklist "da faixa"`}, 'concurrent', 'daily', '["a"]')`,
    );
    await db().execute(
      sql`INSERT INTO man_cleaning_executions (hospital_id, schedule_id, type, executed_by_name, observation, created_at)
          VALUES (1, ${checklist}, 'concurrent', 'Executor "Fictício"', ${'"aspas"\n'.repeat(4000)}, NOW())`,
    );
    const casos: [string, () => Promise<number>][] = [
      [`${MAN}/calibracoes/impressao`, () => totalCalibracoes('print')],
      [`${MAN}/calibracoes/csv`, () => totalCalibracoes('csv')],
      [`${MAN}/limpeza/impressao`, () => totalLimpeza('print')],
      [`${MAN}/limpeza/csv`, () => totalLimpeza('csv')],
    ];
    for (const [url, total] of casos) {
      const limite = await total();
      // Um byte abaixo do total escapado: recusa; no total: aceita.
      LG.exportacaoBytes = limite - 1;
      const recusa = await medir(url);
      expect(recusa.resultado.statusCode, `${url} com teto ${limite - 1}`).toBe(413);
      semReplace(recusa.consultas);
      LG.exportacaoBytes = limite;
      const aceita = await medir(url);
      expect(aceita.resultado.statusCode, `${url} com teto ${limite}`).toBe(200);
      semReplace(aceita.consultas);
    }
  });

  it('200 observações de 65 000 aspas na impressão: 413 em menos de 2,5 s (a conta no banco levava ~6 s)', async () => {
    const checklist = await insert(
      sql`INSERT INTO man_cleaning_schedules (hospital_id, title, type, frequency, checklist_items)
          VALUES (1, ${`${P}checklist das aspas`}, 'concurrent', 'daily', '["a"]')`,
    );
    await db().execute(
      sql`INSERT INTO man_cleaning_executions (hospital_id, schedule_id, type, executed_by_name, observation, created_at)
          SELECT 1, ${checklist}, 'concurrent', 'Executor Fictício', REPEAT('"', 65000), NOW() FROM seq_1_to_200`,
    );
    // 13 MB crus cabem nos 32 MB; escapados (6 bytes por aspa) dão 78 MB.
    const t0 = Date.now();
    const m = await medir(`${MAN}/limpeza/impressao`);
    const ms = Date.now() - t0;
    expect(m.resultado.statusCode).toBe(413);
    semReplace(m.consultas);
    expect(ms).toBeLessThan(2500);
  }, 60_000);
});
