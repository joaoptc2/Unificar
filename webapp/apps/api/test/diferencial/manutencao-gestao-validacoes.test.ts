/**
 * Recusas e edições da Manutenção, parte (b), NOS DOIS LADOS (conferência
 * final da 7b, docs/porte-manutencao.md §18.20): o PHP de verdade (php -S) e
 * o app novo (inject), com a mesma pessoa e o mesmo gesto. O
 * `manutencao-gestao-fluxos` compara os caminhos que gravam; este compara o
 * que faltava:
 *
 *  - cada mensagem de recusa dos formulários da parte (b), na ordem em que o
 *    PHP confere (campos obrigatórios, data fora da faixa ou inexistente, tipo
 *    de movimentação, checklist sem item, rota sem local, inspeção sem
 *    executor ou com rota que não existe): o flash do PHP é a "mensagem" do
 *    app (422), nenhum dos dois lados grava linha nem auditoria;
 *  - o "Gerar OS" de um plano sem data válida (o ano 0027 do ano digitado com
 *    dois dígitos, D9) e de um plano cuja próxima data passaria de 31/12/2100:
 *    a mesma mensagem (com a data formatada), nenhuma OS, o plano intocado;
 *  - as edições que o fluxo não cobria: a peça (MA239, com a situação
 *    "Inativo") e a rota de inspeção (MA254, com a situação e os locais
 *    trocados): as mesmas linhas, a mesma auditoria e o mesmo aviso.
 *
 * Dados fictícios.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Manutencao } from '@unificar/shared';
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
} from '../apoio/manutencao';
import { ClientePhp, ServidorPhp, portaPedida, type RespostaPhp } from '../apoio/servidorPhp';

const G = Manutencao.MENSAGENS_GESTAO_MANUTENCAO;
const P = 'mt7gv_';
const SENHA = 'Senha@Forte1';
const MAN = `${API}/manutencao`;
const PHP_MAN = 'index.php?m=manutencao&page=';
/**
 * Sem MAN_PHP_PORTA, a primeira porta livre de FAIXA_PORTAS_PHP_TESTE (ou a
 * que o sistema der); com ela, essa porta mais o deslocamento deste arquivo.
 */
const PORTA_PHP = portaPedida('MAN_PHP_PORTA', 5);

let amb: AmbienteTeste;
let php: ServidorPhp;
let pessoa: number;
let ts: Sessao;
let cliente: ClientePhp;
let setor: number;
let equipamento: number;
const db = () => amb.deps.banco.db;
type Linha = Record<string, unknown>;
const linhas = async <T = Linha>(q: ReturnType<typeof sql>) =>
  ((await db().execute(q)) as unknown as [T[]])[0];

/** As tabelas que um gesto recusado não pode tocar. */
const TABELAS = [
  'man_maintenance_plans',
  'man_service_orders',
  'man_equipment_calibrations',
  'man_parts',
  'man_stock_movements',
  'man_technicians',
  'man_cleaning_schedules',
  'man_cleaning_executions',
  'man_inspection_routes',
  'man_inspection_executions',
] as const;

/** Uma "fotografia" das tabelas da parte (b): quantas linhas e a soma de um resumo de cada uma. */
async function fotografia(): Promise<Record<string, string>> {
  const r: Record<string, string> = {};
  for (const t of TABELAS) {
    const [l] = await linhas<{ n: number; h: string | null }>(
      sql`SELECT COUNT(*) AS n, MD5(GROUP_CONCAT(MD5(CONCAT_WS('|', t.id, t.hospital_id)) ORDER BY t.id)) AS h FROM ${sql.raw(t)} t`,
    );
    r[t] = `${l!.n}:${l!.h ?? ''}`;
  }
  return r;
}

const ultimoAudit = async () =>
  Number((await linhas<{ n: number | null }>(sql`SELECT MAX(id) AS n FROM audit_log`))[0]!.n ?? 0);
/** A auditoria da pessoa depois de `desde` (sem o id da entidade, que difere entre os lados). */
const auditoria = async (desde: number) =>
  (
    await linhas<{ a: string; e: string; d: string | null }>(
      sql`SELECT action AS a, entity AS e, details AS d FROM audit_log WHERE user_id = ${pessoa} AND id > ${desde} ORDER BY id`,
    )
  ).map((x) => `${x.a}|${x.e}|${x.d ?? ''}`);

const app = (method: 'POST' | 'PUT', url: string, payload: unknown) =>
  amb.app.inject({ method, url, payload: payload as Record<string, unknown>, ...comSessao(ts) });

type RespostaApp = Awaited<ReturnType<typeof app>>;

/** O mesmo gesto nos dois lados, com a auditoria de cada um. */
async function gesto(noPhp: () => Promise<RespostaPhp>, noApp: () => Promise<RespostaApp>) {
  let desde = await ultimoAudit();
  const rp = await noPhp();
  const audPhp = await auditoria(desde);
  desde = await ultimoAudit();
  const ra = await noApp();
  const audApp = await auditoria(desde);
  return { avisos: rp.avisos, ra, audPhp, audApp };
}

/**
 * O gesto recusado: o PHP mostra um aviso de erro só, o app responde 422 com o
 * mesmo texto, e nada muda no banco nem na auditoria, dos dois lados.
 */
async function recusado(
  esperado: string,
  noPhp: () => Promise<RespostaPhp>,
  noApp: () => Promise<RespostaApp>,
) {
  const antes = await fotografia();
  const g = await gesto(noPhp, noApp);
  expect(g.avisos.map((a) => [a.tipo, a.texto])).toEqual([['danger', esperado]]);
  expect([g.ra.statusCode, g.ra.json().mensagem]).toEqual([422, esperado]);
  expect(g.audPhp).toEqual([]);
  expect(g.audApp).toEqual([]);
  expect(await fotografia()).toEqual(antes);
}

/** A linha sem id e instantes. */
function semVolateis(l: Linha, fora: string[] = []): Linha {
  const r: Linha = {};
  for (const [k, v] of Object.entries(l))
    if (!['id', 'created_at', 'updated_at', ...fora].includes(k)) r[k] = v;
  return r;
}

/** Dois registros iguais (um para cada lado), criados direto no banco. */
async function doisPlanos(
  titulo: string,
  proxima: string,
  frequencia = 'monthly',
): Promise<[number, number]> {
  const ids: number[] = [];
  for (const lado of ['php', 'app']) {
    const [r] = (await db().execute(sql`INSERT INTO man_maintenance_plans
      (hospital_id, equipment_id, title, frequency, next_date, status)
      VALUES (1, ${equipamento}, ${`${titulo} (${lado})`}, ${frequencia}, ${proxima}, 'active')`)) as unknown as [
      { insertId: number },
    ];
    ids.push(r.insertId);
  }
  return [ids[0]!, ids[1]!];
}

async function limpar() {
  await limparGestao(db(), P);
  await db().execute(
    sql`DELETE FROM man_stock_movements WHERE part_id IN (SELECT id FROM man_parts WHERE name LIKE ${`${P}%`})`,
  );
  await db().execute(sql`DELETE FROM man_parts WHERE name LIKE ${`${P}%`}`);
  await limparManutencao(db(), P);
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limpar();
  await limparFixtures(db(), P);
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test', {}, { porta: PORTA_PHP });
  const hash = await gerarHashSenha(SENHA);
  pessoa = await criarUsuario(db(), { username: `${P}gestor`, hash, email: `${P}gestor@example.com` });
  await conceder(db(), 'user', pessoa, 'manutencao', chavesDoPreset('manager'));
  await limparTentativas(amb.deps);
  ts = (await entrar(amb.app, `${P}gestor`, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cliente.entrar(`${P}gestor`, SENHA);
  setor = await criarSetorMan(db(), `${P}UTI`);
  equipamento = await criarEquipamento(db(), `${P}Monitor`, { sectorId: setor });
}, 90_000);

afterAll(async () => {
  await limpar();
  await db().execute(sql`DELETE FROM audit_log WHERE user_id = ${pessoa}`);
  await limparFixtures(db(), P);
  await php?.parar();
  await amb?.encerrar();
});

describe('preventivas (MA211-MA213)', () => {
  it('novo plano: obrigatórios (título, equipamento, data) e data fora da faixa ou inexistente', async () => {
    const base = { frequency: 'monthly', description: '' };
    const casos: [string, Record<string, string>, Record<string, unknown>][] = [
      [
        G.planoObrigatorios,
        { title: '  ', equipment_id: String(equipamento), next_date: '2027-01-31' },
        { titulo: '  ', equipamentoId: equipamento, proximaData: '2027-01-31' },
      ],
      [
        G.planoObrigatorios,
        { title: `${P}Sem equipamento`, equipment_id: '', next_date: '2027-01-31' },
        { titulo: `${P}Sem equipamento`, equipamentoId: 0, proximaData: '2027-01-31' },
      ],
      [
        G.planoObrigatorios,
        { title: `${P}Sem data`, equipment_id: String(equipamento), next_date: ' ' },
        { titulo: `${P}Sem data`, equipamentoId: equipamento, proximaData: ' ' },
      ],
      [
        G.proximaDataInvalida,
        { title: `${P}Dia inexistente`, equipment_id: String(equipamento), next_date: '2027-02-30' },
        { titulo: `${P}Dia inexistente`, equipamentoId: equipamento, proximaData: '2027-02-30' },
      ],
      [
        G.proximaDataInvalida,
        { title: `${P}Ano de dois dígitos`, equipment_id: String(equipamento), next_date: '0027-05-01' },
        { titulo: `${P}Ano de dois dígitos`, equipamentoId: equipamento, proximaData: '0027-05-01' },
      ],
      [
        G.proximaDataInvalida,
        { title: `${P}Depois de 2100`, equipment_id: String(equipamento), next_date: '2101-01-01' },
        { titulo: `${P}Depois de 2100`, equipamentoId: equipamento, proximaData: '2101-01-01' },
      ],
    ];
    for (const [esperado, noPhp, noApp] of casos)
      await recusado(
        esperado,
        () => cliente.postar(`${PHP_MAN}maintenance`, { action: 'add', ...base, ...noPhp }),
        () => app('POST', `${MAN}/preventivas`, { frequencia: 'monthly', descricao: '', ...noApp }),
      );
  });

  it('editar plano: título e data obrigatórios, data em outro formato; o plano fica como estava', async () => {
    const [pp, pa] = await doisPlanos(`${P}Plano a editar`, '2027-03-31');
    const casos: [string, string, string][] = [
      [G.planoEdicaoObrigatorios, '', '2027-03-31'],
      [G.planoEdicaoObrigatorios, `${P}Plano a editar`, ''],
      [G.proximaDataInvalida, `${P}Plano a editar`, '31/03/2027'],
    ];
    for (const [esperado, titulo, data] of casos)
      await recusado(
        esperado,
        () =>
          cliente.postar(`${PHP_MAN}maintenance`, {
            action: 'edit',
            id: String(pp),
            title: titulo,
            frequency: 'monthly',
            next_date: data,
            description: '',
            status: 'active',
          }),
        () =>
          app('PUT', `${MAN}/preventivas/${pa}`, {
            titulo,
            frequencia: 'monthly',
            proximaData: data,
            descricao: '',
            status: 'active',
          }),
      );
    const r = await linhas<{ t: string; n: string }>(
      sql`SELECT title AS t, DATE_FORMAT(next_date, '%Y-%m-%d') AS n FROM man_maintenance_plans WHERE id IN (${pp}, ${pa}) ORDER BY id`,
    );
    expect(r).toEqual([
      { t: `${P}Plano a editar (php)`, n: '2027-03-31' },
      { t: `${P}Plano a editar (app)`, n: '2027-03-31' },
    ]);
  });

  it('"Gerar OS" de plano sem data válida (ano 0027) e de plano que passaria de 31/12/2100', async () => {
    const [sp, sa] = await doisPlanos(`${P}Ano curto`, '0027-05-01');
    await recusado(
      G.planoSemData,
      () => cliente.postar(`${PHP_MAN}maintenance`, { action: 'execute', id: String(sp) }),
      () => app('POST', `${MAN}/preventivas/${sa}/executar`, { dataMostrada: '0027-05-01' }),
    );
    const [lp, la] = await doisPlanos(`${P}No limite`, '2100-12-31', 'monthly');
    await recusado(
      G.planoAlemDoLimite('31/01/2101'),
      () => cliente.postar(`${PHP_MAN}maintenance`, { action: 'execute', id: String(lp) }),
      () => app('POST', `${MAN}/preventivas/${la}/executar`, { dataMostrada: '2100-12-31' }),
    );
    const r = await linhas<{ n: string; e: string | null }>(
      sql`SELECT DATE_FORMAT(next_date, '%Y-%m-%d') AS n, last_executed AS e FROM man_maintenance_plans WHERE id IN (${sp}, ${sa}, ${lp}, ${la}) ORDER BY id`,
    );
    expect(r).toEqual([
      { n: '0027-05-01', e: null },
      { n: '0027-05-01', e: null },
      { n: '2100-12-31', e: null },
      { n: '2100-12-31', e: null },
    ]);
  });
});

describe('calibração (MA229)', () => {
  it('obrigatórios (equipamento e as duas datas) e datas inválidas, na ordem do PHP', async () => {
    const casos: [string, string, string, string][] = [
      [G.calibracaoObrigatorios, '', '2026-11-30', '2027-11-30'],
      [G.calibracaoObrigatorios, String(equipamento), '', '2027-11-30'],
      [G.calibracaoObrigatorios, String(equipamento), '2026-11-30', ''],
      // o obrigatório vem antes da validade: sem equipamento e com data inválida, o primeiro
      [G.calibracaoObrigatorios, '', '2026-02-30', '2027-11-30'],
      [G.calibracaoDataInvalida, String(equipamento), '2026-02-30', '2027-11-30'],
      [G.calibracaoDataInvalida, String(equipamento), '2026-11-30', '30/11/2027'],
      [G.calibracaoDataInvalida, String(equipamento), '1899-12-31', '2027-11-30'],
    ];
    for (const [esperado, eq, data, proxima] of casos)
      await recusado(
        esperado,
        () =>
          cliente.postar(`${PHP_MAN}calibration`, {
            action: 'add',
            equipment_id: eq,
            calibration_date: data,
            next_date: proxima,
            responsible_body: `${P}Laboratório`,
            result: 'conforme',
            cost: '10,00',
          }),
        () =>
          app('POST', `${MAN}/calibracoes`, {
            equipamentoId: eq,
            dataCalibracao: data,
            proximaData: proxima,
            orgao: `${P}Laboratório`,
            resultado: 'conforme',
            custo: '10,00',
          }),
      );
  });
});

describe('estoque (MA238-MA240)', () => {
  it('peça sem nome (nova e na edição) e movimentação de tipo desconhecido', async () => {
    await recusado(
      G.pecaNomeObrigatorio,
      () => cliente.postar(`${PHP_MAN}stock`, { action: 'add', name: '   ', unit: 'un', quantity: '3' }),
      () => app('POST', `${MAN}/estoque`, { nome: '   ', unidade: 'un', quantidade: 3 }),
    );
    const nome = `${P}Filtro HEPA`;
    const ids: number[] = [];
    for (const lado of ['php', 'app']) {
      const [r] = (await db().execute(sql`INSERT INTO man_parts
        (hospital_id, code, name, unit, quantity, min_quantity, unit_cost, status)
        VALUES (1, ${`FH-${lado}`}, ${`${nome} (${lado})`}, 'un', 4, 2, 10.5, 'active')`)) as unknown as [
        { insertId: number },
      ];
      ids.push(r.insertId);
    }
    await recusado(
      G.nomeObrigatorio,
      () =>
        cliente.postar(`${PHP_MAN}stock`, {
          action: 'edit',
          id: String(ids[0]),
          name: '',
          unit: 'un',
          min_quantity: '2',
          unit_cost: '10.5',
          status: 'active',
        }),
      () =>
        app('PUT', `${MAN}/estoque/${ids[1]}`, {
          nome: '',
          unidade: 'un',
          minimo: 2,
          custoUnitario: '10.5',
          status: 'active',
        }),
    );
    await recusado(
      G.movimentacaoInvalida,
      () =>
        cliente.postar(`${PHP_MAN}stock`, {
          action: 'movement',
          part_id: String(ids[0]),
          movement_type: 'transfer',
          movement_qty: '2',
          reason: '',
        }),
      () =>
        app('POST', `${MAN}/estoque/${ids[1]}/movimentacoes`, {
          tipo: 'transfer',
          quantidade: 2,
          motivo: '',
        }),
    );
  });

  it('editar peça (MA239): as mesmas linhas, auditoria e aviso, com a situação Inativo', async () => {
    const nome = `${P}Sensor de SpO2`;
    const ids: number[] = [];
    for (const lado of ['php', 'app']) {
      const [r] = (await db().execute(sql`INSERT INTO man_parts
        (hospital_id, code, name, unit, quantity, min_quantity, unit_cost, status)
        VALUES (1, 'SP-1', ${`${nome} (${lado})`}, 'un', 7, 5, 3, 'active')`)) as unknown as [
        { insertId: number },
      ];
      ids.push(r.insertId);
    }
    const novo = `${P}Sensor de SpO2 adulto`;
    const g = await gesto(
      () =>
        cliente.postar(`${PHP_MAN}stock`, {
          action: 'edit',
          id: String(ids[0]),
          name: ` ${novo} `,
          code: '',
          unit: 'cx',
          min_quantity: '-3',
          unit_cost: '12.345',
          supplier: 'Fornecedor Fictício',
          location: '',
          description: 'Linha 1\nLinha 2',
          status: 'inactive',
        }),
      () =>
        app('PUT', `${MAN}/estoque/${ids[1]}`, {
          nome: ` ${novo} `,
          codigo: '',
          unidade: 'cx',
          minimo: '-3',
          custoUnitario: '12.345',
          fornecedor: 'Fornecedor Fictício',
          localizacao: '',
          descricao: 'Linha 1\nLinha 2',
          status: 'inactive',
        }),
    );
    expect(g.avisos.map((a) => a.texto)).toEqual([G.pecaAtualizada]);
    expect([g.ra.statusCode, g.ra.json().mensagem]).toEqual([200, G.pecaAtualizada]);
    expect(g.audApp).toEqual(g.audPhp);
    expect(g.audPhp).toEqual(['update|parts|']);
    const [lp, la] = await linhas(
      sql`SELECT * FROM man_parts WHERE id IN (${ids[0]}, ${ids[1]}) ORDER BY id`,
    );
    expect(lp!.name).toBe(novo);
    expect(semVolateis(la!)).toEqual(semVolateis(lp!));
  });
});

describe('técnicos (MA244)', () => {
  it('sem nome, no cadastro e na edição', async () => {
    await recusado(
      G.nomeObrigatorio,
      () => cliente.postar(`${PHP_MAN}technicians`, { action: 'add', name: ' ', specialty: 'Elétrica' }),
      () => app('POST', `${MAN}/tecnicos`, { nome: ' ', especialidade: 'Elétrica' }),
    );
    const ids: number[] = [];
    for (const lado of ['php', 'app']) {
      const [r] = (await db().execute(sql`INSERT INTO man_technicians (hospital_id, name, status)
        VALUES (1, ${`${P}Técnico Fictício (${lado})`}, 'available')`)) as unknown as [{ insertId: number }];
      ids.push(r.insertId);
    }
    await recusado(
      G.nomeObrigatorio,
      () =>
        cliente.postar(`${PHP_MAN}technicians`, {
          action: 'edit',
          id: String(ids[0]),
          name: '',
          status: 'busy',
        }),
      () => app('PUT', `${MAN}/tecnicos/${ids[1]}`, { nome: '', status: 'busy' }),
    );
  });
});

describe('limpeza (MA247, MA250)', () => {
  it('checklist sem título ou sem item (só linhas em branco); execução sem responsável', async () => {
    const casos: [string, string][] = [
      ['', 'Piso\nPia'],
      [`${P}Sem itens`, '  \r\n\n  '],
    ];
    for (const [titulo, itens] of casos)
      await recusado(
        G.checklistObrigatorios,
        () =>
          cliente.postar(`${PHP_MAN}cleaning`, {
            action: 'plan_add',
            title: titulo,
            sector_id: String(setor),
            type: 'concurrent',
            frequency: 'daily',
            checklist_items: itens,
          }),
        () =>
          app('POST', `${MAN}/limpeza/checklists`, {
            titulo,
            setorId: setor,
            tipo: 'concurrent',
            frequencia: 'daily',
            itens,
          }),
      );
    const [k] = (await db().execute(sql`INSERT INTO man_cleaning_schedules
      (hospital_id, sector_id, title, type, frequency, checklist_items, status)
      VALUES (1, ${setor}, ${`${P}Checklist da sala`}, 'terminal', 'daily', '["Piso","Pia"]', 'active')`)) as unknown as [
      { insertId: number },
    ];
    // Editar com os itens apagados também é recusado (plan_edit).
    await recusado(
      G.checklistObrigatorios,
      () =>
        cliente.postar(`${PHP_MAN}cleaning`, {
          action: 'plan_edit',
          id: String(k.insertId),
          title: `${P}Checklist da sala`,
          sector_id: String(setor),
          type: 'terminal',
          frequency: 'daily',
          checklist_items: '',
        }),
      () =>
        app('PUT', `${MAN}/limpeza/checklists/${k.insertId}`, {
          titulo: `${P}Checklist da sala`,
          setorId: setor,
          tipo: 'terminal',
          frequencia: 'daily',
          itens: '',
        }),
    );
    await recusado(
      G.responsavelObrigatorio,
      () =>
        cliente.postar(`${PHP_MAN}cleaning`, {
          action: 'record',
          schedule_id: String(k.insertId),
          sector_id: String(setor),
          type: 'terminal',
          executed_by_name: '   ',
          'checked[0]': '1',
          'checked[1]': '1',
          observation: '',
        }),
      () =>
        app('POST', `${MAN}/limpeza/execucoes`, {
          checklistId: k.insertId,
          setorId: setor,
          tipo: 'terminal',
          responsavel: '   ',
          marcados: [0, 1],
        }),
    );
  });
});

describe('inspeções (MA254, MA256)', () => {
  it('rota sem título ou sem local; inspeção sem rota, sem executor ou com rota que não existe', async () => {
    for (const [titulo, locais] of [
      ['', 'Corredor A'],
      [`${P}Sem locais`, ' \n \r\n'],
    ] as const)
      await recusado(
        G.rotaObrigatorios,
        () =>
          cliente.postar(`${PHP_MAN}inspections`, {
            action: 'add_route',
            title: titulo,
            description: '',
            locations: locais,
          }),
        () => app('POST', `${MAN}/inspecoes/rotas`, { titulo, descricao: '', locais }),
      );
    const [r] = (await db().execute(sql`INSERT INTO man_inspection_routes
      (hospital_id, title, locations, status) VALUES (1, ${`${P}Ronda da noite`}, '["Corredor A","Sala 3"]', 'active')`)) as unknown as [
      { insertId: number },
    ];
    const rota = r.insertId;
    for (const [rotaId, executor] of [
      ['0', `${P}Executor`],
      [String(rota), '  '],
    ] as const)
      await recusado(
        G.inspecaoObrigatorios,
        () =>
          cliente.postar(`${PHP_MAN}inspections`, {
            action: 'execute',
            route_id: rotaId,
            executed_by_name: executor,
            'results[0][location]': 'Corredor A',
            'results[0][status]': 'pass',
            'results[0][observation]': '',
            observation: '',
          }),
        () =>
          app('POST', `${MAN}/inspecoes`, {
            rotaId: Number(rotaId),
            executor,
            pontos: [{ posicao: 0, status: 'pass', observacao: '' }],
          }),
      );
    await recusado(
      G.rotaNaoEncontrada,
      () =>
        cliente.postar(`${PHP_MAN}inspections`, {
          action: 'execute',
          route_id: '999999999',
          executed_by_name: `${P}Executor`,
          observation: '',
        }),
      () => app('POST', `${MAN}/inspecoes`, { rotaId: 999999999, executor: `${P}Executor`, pontos: [] }),
    );
  });

  it('editar rota (MA254): título, descrição, locais e situação; as mesmas linhas, auditoria e aviso', async () => {
    const ids: number[] = [];
    for (const lado of ['php', 'app']) {
      const [r] = (await db().execute(sql`INSERT INTO man_inspection_routes
        (hospital_id, title, description, locations, status)
        VALUES (1, ${`${P}Ronda do dia (${lado})`}, 'Antes', '["A","B"]', 'active')`)) as unknown as [
        { insertId: number },
      ];
      ids.push(r.insertId);
    }
    const titulo = `${P}Ronda do dia revista`;
    const locais = ' Casa de máquinas / 2 \n\n"Sala" 4\r\nTelhado ⚠️ ';
    const g = await gesto(
      () =>
        cliente.postar(`${PHP_MAN}inspections`, {
          action: 'edit_route',
          id: String(ids[0]),
          title: titulo,
          description: '',
          locations: locais,
          status: 'inactive',
        }),
      () =>
        app('PUT', `${MAN}/inspecoes/rotas/${ids[1]}`, {
          titulo,
          descricao: '',
          locais,
          status: 'inactive',
        }),
    );
    expect(g.avisos.map((a) => a.texto)).toEqual([G.rotaAtualizada]);
    expect([g.ra.statusCode, g.ra.json().mensagem]).toEqual([200, G.rotaAtualizada]);
    expect(g.audApp).toEqual(g.audPhp);
    expect(g.audPhp).toEqual(['update|inspection_routes|']);
    const [lp, la] = await linhas(
      sql`SELECT * FROM man_inspection_routes WHERE id IN (${ids[0]}, ${ids[1]}) ORDER BY id`,
    );
    expect(semVolateis(la!)).toEqual(semVolateis(lp!));
    expect(Buffer.from(String(la!.locations))).toEqual(Buffer.from(String(lp!.locations)));
    expect(lp!.status).toBe('inactive');
  });
});
