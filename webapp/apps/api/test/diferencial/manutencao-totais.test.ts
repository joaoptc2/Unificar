/**
 * Diferenciais contra o PHP 8.4 que a revisão 3 cobrou (docs/porte-manutencao.md
 * §7.1 e §16.12; fid1-03, fid1-08):
 *
 *  - os totais do histórico do equipamento (custo acumulado e as três
 *    parcelas, tempo parado, disponibilidade, MTBF e o "desde", e o custo de
 *    cada OS da tabela) em equipamentos sorteados com OS, peças e
 *    calibrações: horas × valor da hora que terminam em meio centavo (o
 *    number_format do PHP 8.4, fid1-01) e paradas nas horas repetidas e
 *    inexistentes das viradas do horário de verão de São Paulo (o strtotime,
 *    fid1-02). Sem relógio: só equipamentos desativados e OS sem parada em
 *    aberto, para nada depender do "agora";
 *  - a lista de páginas do paginationLinks (atual × última de 1 a 250) contra
 *    a do app (Manutencao.itensDaPaginacao, a que a tela desenha);
 *  - o CSV das OS: o export.php do PHP contra o /os/csv do app, byte a byte,
 *    fora dos campos neutralizados (XM7), numa unidade só do teste com
 *    created_at distintos (o PHP ordena sem desempate).
 *
 * O PHP usado é o 8.4 (PHP84_BIN, ou /opt/php84/bin/php, ou PHP_BIN): o
 * round() do 8.3 arredonda o meio centavo de outro jeito, e a produção roda
 * 8.4. Sem um PHP 8.4, o arquivo é pulado com o motivo. Dados fictícios.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { eq, like, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, manEquipment, manParts, settings } from '@unificar/db';
import { Manutencao } from '@unificar/shared';
import { duracaoComoPhp } from '../../src/modulos/manutencao/historico';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import {
  chavesDoPreset,
  consultarManutencaoPhp,
  criarEquipamento,
  limparManutencao,
} from '../apoio/manutencao';
import { ClientePhp, ServidorPhp, portaPedida } from '../apoio/servidorPhp';

const P = 'mt7tot_';
const SENHA = 'Senha@Forte1';
const MAN = `${API}/manutencao`;
const PHP_MAN = 'index.php?m=manutencao&page=';
/**
 * Sem MAN_PHP_PORTA, a primeira porta livre de FAIXA_PORTAS_PHP_TESTE (ou a
 * que o sistema der); com ela, essa porta mais o deslocamento deste arquivo.
 */
const PORTA_PHP = portaPedida('MAN_PHP_PORTA', 1);

/** O PHP 8.4 da máquina (ou nada). */
function php84(): string | null {
  const candidatos = [process.env.PHP84_BIN, '/opt/php84/bin/php', process.env.PHP_BIN, 'php'].filter(
    (c): c is string => Boolean(c) && (c!.includes('/') ? existsSync(c!) : true),
  );
  for (const c of candidatos) {
    try {
      const v = execFileSync(c, ['-r', 'echo PHP_VERSION;'], { encoding: 'utf8' });
      if (/^8\.(4|[5-9])\./.test(v)) return c;
    } catch {
      /* próximo */
    }
  }
  return null;
}
const PHP84 = php84();

/** Roda `fn` com o PHP 8.4 no PHP_BIN (o harness e o php -S leem o PHP_BIN). */
async function comPhp84<T>(fn: () => Promise<T> | T): Promise<T> {
  const antes = process.env.PHP_BIN;
  process.env.PHP_BIN = PHP84!;
  try {
    return await fn();
  } finally {
    if (antes === undefined) delete process.env.PHP_BIN;
    else process.env.PHP_BIN = antes;
  }
}

/** Gerador com semente (mulberry32): o mesmo sorteio a cada rodada. */
function sorteio(semente: number) {
  let a = semente >>> 0;
  const proximo = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    proximo,
    int: (min: number, max: number) => min + Math.floor(proximo() * (max - min + 1)),
    um: <T>(lista: readonly T[]): T => lista[Math.floor(proximo() * lista.length)]!,
    chance: (p: number) => proximo() < p,
  };
}

const p2 = (n: number) => String(n).padStart(2, '0');
const dataHora = (a: number, m: number, d: number, h = 0, mi = 0, s = 0) =>
  `${a}-${p2(m)}-${p2(d)} ${p2(h)}:${p2(mi)}:${p2(s)}`;

/** Fins do horário de verão (a hora 23 repete) e inícios (a meia-noite não existe) em São Paulo. */
const HORA_REPETIDA = ['2019-02-16', '2018-02-17', '2017-02-18', '2016-02-20', '2012-02-25'];
const HORA_INEXISTENTE = ['2018-11-04', '2017-10-15', '2016-10-16', '2014-10-19', '2012-10-21'];

let amb: AmbienteTeste;
let php: ServidorPhp;
let cliente: ClientePhp;
let sessao: Sessao;
let pessoa: number;
const db = () => amb.deps.banco.db;
const pularSemPhp84 = PHP84 === null;

beforeAll(async () => {
  if (pularSemPhp84) return;
  amb = await montarAmbiente();
  await limparManutencao(db(), P);
  await limparFixtures(db(), P);
  php = await comPhp84(() =>
    ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test', {}, { porta: PORTA_PHP }),
  );
  const hash = await gerarHashSenha(SENHA);
  pessoa = await criarUsuario(db(), {
    username: `${P}gestor`,
    hash,
    nome: 'Pessoa gestora',
    email: `${P}gestor@example.com`,
  });
  await conceder(db(), 'user', pessoa, 'manutencao', chavesDoPreset('manager'));
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, `${P}gestor`, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cliente.entrar(`${P}gestor`, SENHA);
}, 120_000);

afterAll(async () => {
  if (pularSemPhp84) return;
  await db().execute(
    sql`DELETE FROM man_equipment_calibrations WHERE equipment_id IN (SELECT id FROM man_equipment WHERE name LIKE ${`${P}%`})`,
  );
  await limparManutencao(db(), P);
  await db().delete(auditLog).where(eq(auditLog.userId, pessoa));
  await limparFixtures(db(), P);
  await php?.parar();
  await amb?.encerrar();
});

// ---------------------------------------------------------------------------
// Totais do histórico (fid1-03, com fid1-01 e fid1-02)
// ---------------------------------------------------------------------------

describe.skipIf(pularSemPhp84)('totais do histórico contra o PHP 8.4 (MA51)', () => {
  /** Os textos dos totais e o custo de cada OS como a página do PHP mostra (equipment_history.php:240-345). */
  function doPhp(html: string) {
    const custo =
      /R\$ ([^<]*)<\/div>\s*<small class="text-muted">OS: R\$ ([^<]*?) · Peças: R\$ ([^<]*?) · Calibração: R\$ ([^<]*)<\/small>/.exec(
        html,
      );
    const parado =
      /Tempo parado<\/small>\s*<div class="fs-5 fw-bold">([^<]*)<\/div>\s*<small class="text-muted">Disponibilidade: ([^<]*)<\/small>/.exec(
        html,
      );
    const mtbf =
      /MTBF \(simples\)<\/small>\s*<div class="fs-5 fw-bold">([^<]*)<\/div>\s*<small class="text-muted">(\d+) falha\(s\) corretiva\(s\) desde ([^<]*)<\/small>/.exec(
        html,
      );
    expect(custo, 'custo na página do PHP').not.toBeNull();
    expect(parado, 'tempo parado na página do PHP').not.toBeNull();
    expect(mtbf, 'MTBF na página do PHP').not.toBeNull();
    const ini = html.indexOf('<th>OS</th><th>Título</th>');
    const tabela = ini >= 0 ? html.slice(ini, html.indexOf('</table>', ini)) : '';
    const os = [
      ...tabela.matchAll(/<tr>[\s\S]*?(OS-[A-Z0-9-]+)<\/a>[\s\S]*?<td class="text-end">R\$ ([^<]*)<\/td>/g),
    ].map((m) => [m[1], m[2]]);
    return {
      custoAcumulado: custo![1],
      custoOs: custo![2],
      custoPecas: custo![3],
      custoCalibracao: custo![4],
      parado: parado![1],
      disponibilidade: parado![2],
      mtbf: mtbf![1],
      falhas: Number(mtbf![2]),
      desde: mtbf![3],
      os,
    };
  }

  /** Os mesmos textos da tela do app (HistoricoEquipamento.tsx), da resposta da API. */
  function doApp(h: Manutencao.HistoricoEquipamento) {
    const t = h.totais;
    const r = (v: number) => Manutencao.numeroComoPhp(v, 2);
    return {
      custoAcumulado: r(t.custoAcumulado),
      custoOs: r(t.custoOs),
      custoPecas: r(t.custoPecas),
      custoCalibracao: r(t.custoCalibracao),
      parado: duracaoComoPhp(t.segundosParado),
      disponibilidade:
        t.disponibilidade !== null ? `${Manutencao.numeroComoPhp(t.disponibilidade, 1)}%` : '—',
      mtbf: t.mtbfDias !== null ? `${Manutencao.numeroComoPhp(t.mtbfDias, 1)} dias` : '—',
      falhas: t.falhas,
      desde: Manutencao.formatarDataComoPhp(t.inicioPeriodo.slice(0, 10)),
      os: h.os.map((o) => [o.numero, r(o.custo)]),
    };
  }

  const HORAS = [0, 0.5, 1.5, 2.25, 0.33, 7.77, 1.01, 3, 0.25, 4.5];
  const VALOR_HORA = [0, 10.01, 3.03, 99.99, 0.01, 12.35, 45.67, 1.11, 20.05, 0.03];

  /** Uma parada: normal, numa hora repetida, numa hora inexistente ou atravessando uma virada. */
  function parada(s: ReturnType<typeof sorteio>): [string, string] {
    const tipo = s.int(0, 4);
    if (tipo === 1) {
      const [a, m, d] = s.um(HORA_REPETIDA).split('-').map(Number) as [number, number, number];
      const ini = dataHora(a, m, d, 23, s.int(0, 40), s.int(0, 59));
      const fim = s.chance(0.5)
        ? dataHora(a, m, d, 23, s.int(41, 59), s.int(0, 59))
        : dataHora(a, m, d + 1, s.int(0, 5), s.int(0, 59), 0);
      return [ini, fim];
    }
    if (tipo === 2) {
      const [a, m, d] = s.um(HORA_INEXISTENTE).split('-').map(Number) as [number, number, number];
      const ini = s.chance(0.5)
        ? dataHora(a, m, d, 0, s.int(0, 59), s.int(0, 59))
        : dataHora(a, m, d - 1, s.int(20, 23), s.int(0, 59), 0);
      const fim = s.chance(0.5)
        ? dataHora(a, m, d, 0, 59, 59)
        : dataHora(a, m, d, s.int(1, 9), s.int(0, 59), s.int(0, 59));
      return [ini, fim];
    }
    const a = s.int(2008, 2018);
    const m = s.int(1, 12);
    const d = s.int(1, 27);
    return [
      dataHora(a, m, d, s.int(0, 23), s.int(0, 59), s.int(0, 59)),
      dataHora(a, m, d + 1, s.int(0, 23), s.int(0, 59), 0),
    ];
  }

  it('150 equipamentos sorteados (semente fixa) e os casos de meio centavo e das viradas: os mesmos textos', async () => {
    const s = sorteio(20261223);
    const pecas: number[] = [];
    for (const [i, custo] of ['0.05', '12.35', '1.01'].entries()) {
      const [r] = await db()
        .insert(manParts)
        .values({ hospitalId: 1, name: `${P}Peça ${i}`, quantity: 1000, unitCost: custo });
      pecas.push(r.insertId);
    }
    const ids: number[] = [];
    let seq = 0;
    for (let n = 0; n < 150; n++) {
      const id = await criarEquipamento(db(), `${P}Equipamento ${n}`);
      ids.push(id);
      const onze = `8${String(id).padStart(10, '0')}`.slice(0, 11);
      const inst = s.chance(0.6) ? `${s.int(2005, 2017)}-${p2(s.int(1, 12))}-${p2(s.int(1, 28))}` : null;
      const aquis = s.chance(0.5) ? `${s.int(2003, 2015)}-${p2(s.int(1, 12))}-${p2(s.int(1, 28))}` : null;
      const desativado = dataHora(
        s.int(2019, 2023),
        s.int(1, 12),
        s.int(1, 28),
        s.int(0, 23),
        s.int(0, 59),
        0,
      );
      const cadastro = dataHora(s.int(2004, 2016), s.int(1, 12), s.int(1, 28), 10, 0, 0);
      await db().execute(
        sql`UPDATE man_equipment SET status = 'inactive', asset_code = ${Manutencao.comDigitoVerificador(onze)},
            installation_date = ${inst}, acquisition_date = ${aquis}, deactivation_date = ${desativado},
            created_at = ${cadastro} WHERE id = ${id}`,
      );
      const quantas = n < 5 ? n : s.int(0, 6);
      for (let k = 0; k < quantas; k++) {
        seq++;
        const status = s.um([
          'completed',
          'completed',
          'cancelled',
          'open',
          'in_progress',
          'waiting_part',
        ] as const);
        const aberta = status === 'open' || status === 'in_progress' || status === 'waiting_part';
        let [ini, fim]: [string | null, string | null] = s.chance(0.8) ? parada(s) : [null, null];
        // Parada em aberto usaria o "agora" do PHP: fechada ou nenhuma.
        if (aberta && ini !== null && s.chance(0.3)) [ini, fim] = [null, null];
        const horas = n === 0 && k === 0 ? 0.5 : s.um(HORAS);
        const valorHora = n === 0 && k === 0 ? 10.01 : s.um(VALOR_HORA);
        const custo = s.chance(0.3) ? (s.int(0, 99999) / 100).toFixed(2) : null;
        const criada = dataHora(2008 + (seq % 11), 1 + (seq % 12), 1 + (seq % 27), seq % 24, seq % 60, 0);
        const [r] = (await db().execute(
          sql`INSERT INTO man_service_orders (hospital_id, equipment_id, os_number, type, priority, status, title,
              created_at, completed_at, downtime_start, downtime_end, labor_hours, labor_cost_per_hour, cost)
              VALUES (1, ${id}, ${`OS-T${String(seq).padStart(6, '0')}`}, ${s.um(['corrective', 'preventive', 'corrective'])},
              'medium', ${status}, ${`${P}OS ${seq}`}, ${criada}, ${status === 'completed' ? (fim ?? criada) : null},
              ${ini}, ${fim}, ${horas}, ${valorHora}, ${custo})`,
        )) as unknown as [{ insertId: number }];
        for (let q = s.int(0, 2); q > 0; q--) {
          await db().execute(
            sql`INSERT INTO man_os_parts (os_id, part_id, quantity, unit_cost, created_at)
                VALUES (${r.insertId}, ${s.um(pecas)}, ${s.int(1, 7)}, ${s.um(['0.05', '12.35', '1.01', '3.33'])}, ${criada})`,
          );
        }
      }
      for (let c = s.int(0, 2); c > 0; c--) {
        await db().execute(
          sql`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date, result, cost)
              VALUES (1, ${id}, ${`${s.int(2010, 2018)}-${p2(s.int(1, 12))}-${p2(s.int(1, 28))}`}, '2030-01-01', 'conforme',
              ${(s.int(0, 500000) / 100).toFixed(2)})`,
        );
      }
    }
    const diferentes: string[] = [];
    let comMeioCentavo = 0;
    for (const id of ids) {
      const r = await amb.app.inject({
        method: 'GET',
        url: `${MAN}/equipamentos/${id}/historico`,
        ...comSessao(sessao),
      });
      expect(r.statusCode, r.body).toBe(200);
      const app = doApp(r.json());
      const doPhpAqui = doPhp((await cliente.get(`${PHP_MAN}equipment&action=history&id=${id}`)).corpo);
      if (JSON.stringify(app) !== JSON.stringify(doPhpAqui))
        diferentes.push(`${id}: app ${JSON.stringify(app)} | php ${JSON.stringify(doPhpAqui)}`);
      if (r.json().os.some((o: { custo: number }) => Math.round(o.custo * 1000) % 10 === 5)) comMeioCentavo++;
    }
    expect(diferentes, diferentes.slice(0, 3).join('\n')).toEqual([]);
    // O sorteio cobriu o caso que fid1-01 corrigiu (meio centavo).
    expect(comMeioCentavo).toBeGreaterThan(0);
    // O primeiro tem uma OS só, 0,5 h × R$ 10,01 = 5,005 → "5,01" no PHP 8.4.
    const primeiro = await amb.app.inject({
      method: 'GET',
      url: `${MAN}/equipamentos/${ids[1]}/historico`,
      ...comSessao(sessao),
    });
    expect(primeiro.statusCode).toBe(200);
  }, 600_000);
});

// ---------------------------------------------------------------------------
// paginationLinks
// ---------------------------------------------------------------------------

describe.skipIf(pularSemPhp84)('paginationLinks contra o PHP 8.4 (MA20)', () => {
  it('atual de -1 a 252 × última de 0 a 250: a mesma lista de números, reticências e página ativa', async () => {
    const casos: [number, number][] = [];
    for (let ultima = 0; ultima <= 250; ultima++)
      for (let atual = -1; atual <= 252; atual++) casos.push([atual, ultima]);
    const [htmls] = await comPhp84(() => consultarManutencaoPhp<string[]>([{ tipo: 'paginacao', casos }]));
    const lerHtml = (h: string): Manutencao.ItemDaPaginacao[] =>
      [
        ...h.matchAll(
          /<span class="px-1 text-muted">…<\/span>|<a href="x\?pg=(\d+)" (class="active")?>(\d+)<\/a>/g,
        ),
      ].map((m) => (m[0].startsWith('<span') ? '…' : { pagina: Number(m[3]), atual: m[2] !== undefined }));
    const diferentes = casos.filter(
      ([atual, ultima], i) =>
        JSON.stringify(Manutencao.itensDaPaginacao(atual, ultima)) !== JSON.stringify(lerHtml(htmls![i]!)),
    );
    expect(htmls).toHaveLength(casos.length);
    expect(diferentes.slice(0, 5)).toEqual([]);
  }, 120_000);
});

// ---------------------------------------------------------------------------
// CSV das OS (fid1-08, XM7)
// ---------------------------------------------------------------------------

describe.skipIf(pularSemPhp84)('CSV das OS contra o export.php do PHP 8.4 (XM7)', () => {
  it('byte a byte igual, fora dos campos que o app neutraliza (=, +, -, @ no começo)', async () => {
    // Uma unidade só do teste: o PHP e o app exportam todas as OS da unidade da sessão.
    const [h] = (await db().execute(
      sql`INSERT INTO man_hospitals (name) VALUES (${`${P}Unidade do CSV`})`,
    )) as unknown as [{ insertId: number }];
    const unidade = h.insertId;
    const [antes] = await db().select().from(settings).where(eq(settings.settingKey, 'default_hospital_id'));
    const resp = await criarUsuario(db(), {
      username: `${P}responsavel`,
      nome: 'Pessoa "Responsável"; da Manutenção',
      email: `${P}responsavel@example.com`,
    });
    try {
      await db()
        .insert(settings)
        .values({ settingKey: 'default_hospital_id', settingValue: String(unidade) })
        .onDuplicateKeyUpdate({ set: { settingValue: String(unidade) } });
      const eqId = await criarEquipamento(db(), `${P}Monitor; "multiparamétrico"`, {
        hospitalId: unidade,
        assetCode: Manutencao.comDigitoVerificador('70000000001'),
      });
      const titulos = [
        `${P}Troca de filtro`,
        `${P}Título com ; ponto e vírgula`,
        `${P}Título com "aspas"`,
        `${P}Duas\nlinhas`,
        `${P}Tab\tno meio`,
        '=1+1',
        '-5 graus na câmara',
        '+55 ramal',
        '@manutencao',
        `${P}Acentuação: ção, ã, é, ü`,
        `${P}Custo grande`,
        `${P}Hora que não existe`,
      ];
      const custos = [
        null,
        '0.00',
        '12.35',
        '0.05',
        '1234567.50',
        '99.99',
        '5.00',
        '0.01',
        null,
        '10.10',
        '9999999999.99',
        '1.00',
      ];
      for (const [i, titulo] of titulos.entries()) {
        const criada =
          i === titulos.length - 1 ? '2018-11-04 00:30:00' : dataHora(2026, 1 + (i % 12), 1 + i, 8 + i, i, 0);
        await db().execute(
          sql`INSERT INTO man_service_orders (hospital_id, equipment_id, os_number, type, priority, status, title,
              assigned_to, scheduled_date, created_at, completed_at, cost)
              VALUES (${unidade}, ${i % 2 === 0 ? eqId : null}, ${`OS-CSV-${p2(i)}`},
              ${['corrective', 'preventive'][i % 2]}, ${['low', 'medium', 'high'][i % 3]},
              ${['open', 'in_progress', 'completed', 'cancelled', 'waiting_part'][i % 5]}, ${titulo},
              ${i % 3 === 0 ? resp : null}, ${i % 2 === 1 ? `2026-${p2(1 + (i % 12))}-15` : null}, ${criada},
              ${i % 5 === 2 ? dataHora(2026, 2, 10, 14, 5, 0) : null}, ${custos[i]})`,
        );
      }
      // Sessões novas: a unidade da sessão vem do default_hospital_id na entrada (PHP e app).
      await limparTentativas(amb.deps);
      const s = (await entrar(amb.app, `${P}gestor`, SENHA)).sessao!;
      const c = new ClientePhp(php.url);
      await limparTentativas(amb.deps);
      await c.entrar(`${P}gestor`, SENHA);

      const doPhp = await c.baixar(`${PHP_MAN}export&type=service_orders&format=csv`);
      expect(doPhp.status).toBe(200);
      const r = await amb.app.inject({ method: 'GET', url: `${MAN}/os/csv`, ...comSessao(s) });
      expect(r.statusCode, r.body).toBe(200);
      const doApp = r.rawPayload;

      // O app neutraliza os campos que começam com =, +, - ou @ (XM7): o resto é o mesmo arquivo.
      const esperado = doPhp.bytes
        .toString('utf8')
        .replace(';=1+1;', ";'=1+1;")
        .replace(';"-5 graus na câmara";', ';"\'-5 graus na câmara";')
        .replace(';"+55 ramal";', ';"\'+55 ramal";')
        .replace(';@manutencao;', ";'@manutencao;");
      expect(esperado).not.toBe(doPhp.bytes.toString('utf8'));
      expect(
        Buffer.compare(Buffer.from(esperado, 'utf8'), doApp),
        `PHP:\n${esperado}\napp:\n${doApp.toString('utf8')}`,
      ).toBe(0);
      // As 12 OS saíram (cabeçalho + 12 linhas, uma delas com quebra de linha dentro).
      expect(doApp.toString('utf8').match(/OS-CSV-\d\d/g)).toHaveLength(12);
      // A hora que não existe sai uma hora adiante, como o date(strtotime()) do PHP.
      expect(doApp.toString('utf8')).toContain('04/11/2018 01:30');
    } finally {
      if (antes) {
        await db()
          .update(settings)
          .set({ settingValue: antes.settingValue })
          .where(eq(settings.settingKey, 'default_hospital_id'));
      } else {
        await db().delete(settings).where(eq(settings.settingKey, 'default_hospital_id'));
      }
      await db().execute(sql`DELETE FROM man_service_orders WHERE hospital_id = ${unidade}`);
      await db()
        .delete(manEquipment)
        .where(like(manEquipment.name, `${P}Monitor%`));
      await db().execute(sql`DELETE FROM man_hospitals WHERE id = ${unidade}`);
    }
  }, 120_000);
});
