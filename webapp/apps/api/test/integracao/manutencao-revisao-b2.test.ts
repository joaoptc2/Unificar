/**
 * Revisão 2 da parte (b), o servidor (docs/porte-manutencao.md §18.18):
 *
 *  - seg2-01: a descrição do plano cabe na OS que a rotina gera (POST e PUT);
 *  - seg2-02: a lista de inspeções conta pontos e OK no banco e manda a
 *    observação cortada como o PHP (40 de largura), sem os textos de 64 KB;
 *  - seg2-03: checklist cuja cópia não caberia em cada execução é recusado
 *    (422); o legado (gravado direto) ainda registra a execução, só com as
 *    marcações, como o PHP;
 *  - fid2-02: no calendário, o equipamento chamado "0" não ganha " - 0";
 *  - carga2-01: o teto das exportações conta o texto escapado; os pedaços da
 *    resposta têm tamanho limitado;
 *  - carga2-03: o relatório ANVISA corta cada lista nos tetos e manda os totais.
 */
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Manutencao } from '@unificar/shared';
import { pedacosDaImpressao, pedacosDoCsv, TEXTO_POR_PEDACO } from '../../src/modulos/manutencao/csv';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import {
  chavesDoPreset,
  criarEquipamento,
  criarSetorMan,
  limparGestao,
  limparManutencao,
  pastasDeTeste,
} from '../apoio/manutencao';

const G = Manutencao.MENSAGENS_GESTAO_MANUTENCAO;
const P = 'mt7r2_';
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
let equipamentoZero = 0;
let setor = 0;
const db = () => amb.deps.banco.db;
const insert = async (q: ReturnType<typeof sql>) =>
  Number(((await db().execute(q)) as unknown as [{ insertId: number }])[0].insertId);
const linhas = async <T>(q: ReturnType<typeof sql>) => ((await db().execute(q)) as unknown as [T[]])[0];

const get = (url: string) => amb.app.inject({ method: 'GET', url, ...comSessao(gestor) });
const enviar = (method: 'POST' | 'PUT', url: string, payload: Record<string, unknown>) =>
  amb.app.inject({ method, url, payload, ...comSessao(gestor) });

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
  equipamentoZero = await criarEquipamento(db(), '0');
  setor = await criarSetorMan(db(), `${P}setor`);
}, 120_000);

afterEach(() => {
  Object.assign(LG, ORIGINAIS);
});

afterAll(async () => {
  Object.assign(LG, ORIGINAIS);
  await db().execute(sql`DELETE FROM man_maintenance_plans WHERE equipment_id = ${equipamentoZero}`);
  await db().execute(sql`DELETE FROM man_equipment WHERE id = ${equipamentoZero}`);
  await limparGestao(db(), P);
  await limparManutencao(db(), P);
  await limparFixtures(db(), P);
  await amb?.encerrar();
  pastas?.apagar();
});

describe('seg2-01: a descrição do plano cabe na OS gerada pela rotina', () => {
  it('POST e PUT aceitam até DESCRICAO_PLANO_BYTES_MAX bytes e recusam um a mais (422)', async () => {
    const max = Manutencao.DESCRICAO_PLANO_BYTES_MAX;
    expect(max).toBe(65_535 - Manutencao.BYTES_SUFIXO_DESCRICAO_OS);
    const base = {
      titulo: `${P}plano longo`,
      equipamentoId: equipamento,
      frequencia: 'monthly',
      proximaData: '2030-01-10',
    };
    let r = await enviar('POST', `${MAN}/preventivas`, { ...base, descricao: 'y'.repeat(max + 1) });
    expect(r.statusCode).toBe(422);
    expect(r.json().mensagem).toBe('A descrição é longo demais.');
    // Multibyte: "ç" tem 2 bytes; a conta é em bytes, não em caracteres.
    r = await enviar('POST', `${MAN}/preventivas`, {
      ...base,
      descricao: 'ç'.repeat(Math.floor(max / 2) + 1),
    });
    expect(r.statusCode).toBe(422);
    r = await enviar('POST', `${MAN}/preventivas`, { ...base, descricao: 'y'.repeat(max) });
    expect(r.statusCode).toBe(200);
    const id = r.json<{ id: number }>().id;
    r = await enviar('PUT', `${MAN}/preventivas/${id}`, {
      titulo: base.titulo,
      frequencia: 'monthly',
      proximaData: '2030-01-10',
      status: 'active',
      descricao: 'y'.repeat(max + 1),
    });
    expect(r.statusCode).toBe(422);
  });
});

describe('seg2-02: lista de inspeções sem os textos longos', () => {
  it('conta pontos e OK no banco, corta a observação como o PHP e deixa o texto inteiro no detalhe', async () => {
    const rota = await insert(
      sql`INSERT INTO man_inspection_routes (hospital_id, title, locations, status) VALUES (1, ${`${P}rota`}, '["A","B"]', 'active')`,
    );
    const pontos = Array.from({ length: 300 }, (_, i) => ({
      location: `L${i}`,
      status: i % 3 === 0 ? 'pass' : i % 3 === 1 ? 'fail' : 'na',
      observation: 'o'.repeat(150),
    }));
    const obs = `Observação longa ${'x'.repeat(60_000)}`;
    const ids: number[] = [];
    for (let i = 0; i < 3; i++) {
      ids.push(
        await insert(sql`INSERT INTO man_inspection_executions (hospital_id, route_id, executed_by_name, results, observation)
                         VALUES (1, ${rota}, ${`${P}executor`}, ${JSON.stringify(pontos)}, ${obs})`),
      );
    }
    // Resultados fora do comum: o banco conta como lerResultadosInspecao lê.
    const estranhos = [
      '{"a":1}',
      'não é JSON',
      '',
      '[]',
      '["pass",{"status":["pass"]},{"status":true},{"status":"pass"},{"status":"PASS"}]',
    ];
    for (const r of estranhos)
      ids.push(
        await insert(sql`INSERT INTO man_inspection_executions (hospital_id, route_id, executed_by_name, results, observation)
                         VALUES (1, ${rota}, ${`${P}executor`}, ${r}, NULL)`),
      );
    const r = await get(`${MAN}/inspecoes`);
    expect(r.statusCode).toBe(200);
    // 3 linhas de ~120 KB cada no banco; a lista inteira em poucos KB.
    expect(r.payload.length).toBeLessThan(60_000);
    const itens = r.json<{ itens: { id: number; pontos: number; ok: number; observacao: string | null }[] }>()
      .itens;
    const porId = new Map(itens.map((i) => [i.id, i]));
    for (const id of ids.slice(0, 3)) {
      expect(porId.get(id)).toMatchObject({
        pontos: 300,
        ok: 100,
        observacao: Manutencao.cortarComoMbStrimwidth(obs, 40, '...'),
      });
      expect(porId.get(id)!.observacao!.length).toBeLessThanOrEqual(40);
    }
    estranhos.forEach((texto, i) => {
      const lidos = Manutencao.lerResultadosInspecao(texto);
      expect(porId.get(ids[3 + i]!)).toMatchObject({
        pontos: lidos.length,
        ok: lidos.filter((p) => p.status === 'pass').length,
        observacao: null,
      });
    });
    const d = await get(`${MAN}/inspecoes/${ids[0]}`);
    expect(d.statusCode).toBe(200);
    expect(d.json<{ inspecao: { observacao: string } }>().inspecao.observacao).toBe(obs);
  });
});

describe('seg2-03: a cópia dos itens tem de caber em cada execução de limpeza', () => {
  const itensGrandes = Array.from(
    { length: 500 },
    (_, i) => `${String(i).padStart(3, '0')} ${'i'.repeat(123)}`,
  );
  it('recusa (422) o checklist cujos itens cabem mas a cópia de cada execução não', async () => {
    // O JSON dos itens cabe na coluna; a cópia (com um 0/1 por item) não.
    expect(Buffer.byteLength(Manutencao.jsonComoPhp(itensGrandes))).toBeLessThanOrEqual(65_535);
    expect(Manutencao.bytesDaCopiaDoChecklist(itensGrandes)).toBeGreaterThan(65_535);
    const r = await enviar('POST', `${MAN}/limpeza/checklists`, {
      titulo: `${P}checklist grande`,
      setorId: setor,
      tipo: 'concurrent',
      frequencia: 'daily',
      itens: itensGrandes.join('\n'),
    });
    expect(r.statusCode, r.payload).toBe(422);
    expect(r.json().mensagem).toBe(G.checklistGrandeDemais);
  });

  it('o checklist legado grande ainda registra a execução (200), só com as marcações, como o PHP', async () => {
    const checklist = await insert(sql`
      INSERT INTO man_cleaning_schedules (hospital_id, sector_id, title, type, frequency, checklist_items, status)
      VALUES (1, ${setor}, ${`${P}legado grande`}, 'concurrent', 'daily', ${Manutencao.jsonComoPhp(itensGrandes)}, 'active')`);
    const r = await enviar('POST', `${MAN}/limpeza/execucoes`, {
      checklistId: checklist,
      responsavel: 'Pessoa da limpeza',
      marcados: [0, 2, 499],
    });
    expect(r.statusCode, r.payload).toBe(200);
    const [ex] = await linhas<{ id: number; marcas: string; pct: number }>(
      sql`SELECT id, checked_items AS marcas, compliance_pct AS pct FROM man_cleaning_executions WHERE schedule_id = ${checklist}`,
    );
    const esperadas = itensGrandes.map((_, i) => ([0, 2, 499].includes(i) ? 1 : 0));
    expect(JSON.parse(ex!.marcas)).toEqual(esperadas);
    expect(ex!.pct).toBe(1);
    const d = await get(`${MAN}/limpeza/execucoes/${ex!.id}`);
    expect(d.json<{ itensDeHoje: boolean; itens: { marcado: boolean }[] }>()).toMatchObject({
      itensDeHoje: true,
    });
    expect(d.json<{ itens: { marcado: boolean }[] }>().itens.filter((i) => i.marcado)).toHaveLength(3);
  });
});

describe('fid2-02: calendário com equipamento chamado "0"', () => {
  it('"0" não ganha o sufixo (a verdade do PHP); os outros nomes, sim', async () => {
    await insert(sql`INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date, status)
                     VALUES (1, ${equipamentoZero}, ${`${P}troca`}, 'monthly', '2031-05-10', 'active')`);
    await insert(sql`INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date, status)
                     VALUES (1, ${equipamento}, ${`${P}filtro`}, 'monthly', '2031-05-11', 'active')`);
    const r = await get(`${MAN}/calendario?mes=2031-05`);
    expect(r.statusCode).toBe(200);
    const titulos = r.json<{ eventos: { titulo: string }[] }>().eventos.map((e) => e.titulo);
    expect(titulos).toContain(`${P}troca`);
    expect(titulos).toContain(`${P}filtro - ${P}equipamento`);
  });
});

describe('carga2-01: o teto das exportações conta o que é escrito', () => {
  it('impressão: 2 observações de 10 000 quebras (20 KB no banco, 140 KB escapadas) passam do teto de 100 KB → 413', async () => {
    for (let i = 0; i < 2; i++)
      await insert(sql`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date, result, observations)
                       VALUES (1, ${equipamento}, CURDATE(), CURDATE() + INTERVAL ${400 + i} DAY, 'conforme', ${'\n'.repeat(10_000)})`);
    LG.exportacaoBytes = 100_000;
    let r = await get(`${MAN}/calibracoes/impressao`);
    expect(r.statusCode).toBe(413);
    expect(r.json().mensagem).toBe(G.exportacaoGrandeDemais(100_000 / 1024 / 1024));
    // O CSV não escapa a quebra (fica entre aspas): o mesmo dado cabe.
    r = await get(`${MAN}/calibracoes/csv`);
    expect(r.statusCode).toBe(200);
  });

  it('CSV e limpeza: 6 000 aspas (dobradas no CSV) e 7 000 apóstrofos (6 bytes na impressão)', async () => {
    await db().execute(sql`DELETE FROM man_equipment_calibrations WHERE equipment_id = ${equipamento}`);
    for (let i = 0; i < 9; i++)
      await insert(sql`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date, result, observations)
                       VALUES (1, ${equipamento}, CURDATE(), CURDATE() + INTERVAL ${500 + i} DAY, 'conforme', ${'"'.repeat(6_000)})`);
    LG.exportacaoBytes = 100_000;
    // 9 × 6 000 = 54 KB no banco; no CSV, 108 KB.
    expect((await get(`${MAN}/calibracoes/csv`)).statusCode).toBe(413);
    await insert(sql`INSERT INTO man_cleaning_executions (hospital_id, sector_id, type, executed_by_name, observation)
                     VALUES (1, ${setor}, 'concurrent', 'Pessoa da limpeza', ${"'".repeat(7_000)})`);
    LG.exportacaoBytes = 40_000;
    // 7 KB no banco; 42 KB na impressão (o apóstrofo vira &#039;); no CSV, cabe.
    expect((await get(`${MAN}/limpeza/impressao`)).statusCode).toBe(413);
    expect((await get(`${MAN}/limpeza/csv`)).statusCode).toBe(200);
  });

  it('os pedaços da resposta param em TEXTO_POR_PEDACO (mais uma linha), não em 500 linhas', async () => {
    const linhasGrandes = Array.from({ length: 60 }, () => ['\n'.repeat(64_000)]);
    let maior = 0;
    for await (const p of pedacosDaImpressao({
      titulo: 't',
      organizacao: 'o',
      geradoEm: '01/01/2030 00:00',
      colunas: ['c'],
      linhas: linhasGrandes,
      nonce: 'n',
    }))
      maior = Math.max(maior, p.length);
    // Uma linha escapada tem 7 × 64 000 = 448 000; antes, as 60 linhas iam juntas (26,9 milhões).
    expect(maior).toBeLessThan(TEXTO_POR_PEDACO + 450_000);
    maior = 0;
    for await (const p of pedacosDoCsv(['c'], linhasGrandes)) maior = Math.max(maior, p.length);
    expect(maior).toBeLessThan(TEXTO_POR_PEDACO + 65_000);
  });
});

describe('carga2-03: o relatório ANVISA corta cada lista e manda os totais', () => {
  it('teto de linhas e de bytes por lista, com os totais sem o corte', async () => {
    const eqs: number[] = [];
    for (let i = 0; i < 3; i++) {
      const e = await criarEquipamento(db(), `${P}anvisa ${i}`, { sectorId: setor });
      eqs.push(e);
      await insert(sql`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date, result, responsible_body)
                       VALUES (1, ${e}, '2020-01-01', ${`2020-02-0${i + 1}`}, 'conforme', ${'r'.repeat(150)})`);
    }
    let r = await get(`${MAN}/anvisa`);
    expect(r.statusCode).toBe(200);
    type Rel = Manutencao.AnvisaResposta;
    let rel = r.json<Rel>();
    expect(rel.totais.calibracoesVencidas).toBe(rel.calibracoesVencidas.length);
    expect(rel.totais.semPlano).toBe(rel.semPlano.length);
    const total = rel.totais.calibracoesVencidas;
    expect(total).toBeGreaterThanOrEqual(3);

    LG.listaInteiraLinhas = 1;
    rel = (await get(`${MAN}/anvisa`)).json<Rel>();
    expect(rel.calibracoesVencidas).toHaveLength(1);
    expect(rel.totais.calibracoesVencidas).toBe(total);
    expect(rel.semPlano.length).toBeLessThanOrEqual(1);
    expect(rel.manutencoesAtrasadas.length).toBeLessThanOrEqual(1);

    // Teto de bytes: nada cabe (o primeiro já passa) e o total vem da contagem.
    LG.listaInteiraLinhas = ORIGINAIS.listaInteiraLinhas;
    LG.listaInteiraBytes = 10;
    r = await get(`${MAN}/anvisa`);
    rel = r.json<Rel>();
    expect(rel.calibracoesVencidas).toHaveLength(0);
    expect(rel.totais.calibracoesVencidas).toBe(total);
    await db().execute(
      sql`DELETE FROM man_equipment_calibrations WHERE equipment_id IN (${sql.join(eqs, sql`, `)})`,
    );
  });
});
