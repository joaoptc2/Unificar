/**
 * Leituras da Manutenção, parte (b), NOS DOIS LADOS (docs/porte-manutencao.md
 * §18.18, fid2-03): o PHP de verdade (php -S) e o app novo (inject) leem o
 * MESMO banco, numa unidade só do teste (a da sessão dos dois lados), e se
 * compara o que cada um mostra:
 *
 *  - Painel (dashboard.php × /painel): os cartões, o Resumo, as OS por mês
 *    (os mesmos meses e contagens; o rótulo em português no app, XM101), as
 *    OS por status e o alerta de calibração vencida — o PHP conta até 5 e
 *    repete o equipamento com duas calibrações no mesmo vencimento; o app
 *    conta todos, sem repetir (XM113). Os dois números são afirmados;
 *  - Indicadores (indicators.php × /indicadores): os cartões. O MTTR é a
 *    divergência decidida (XM102/DM104): o PHP dos indicadores mostra
 *    started_at → completed_at de todas as OS (horas inteiras na média), o do
 *    painel created_at → completed_at dos últimos 90 dias; o app mostra o do
 *    painel nas duas telas. Os três números são afirmados, e a
 *    disponibilidade de cada lado com o seu MTTR;
 *  - Mapa de calor 30/90/365 (heatmap.php × /mapa-de-calor): os setores na
 *    ordem, as OS, os locais QR, o total e os totais gerais;
 *  - ANVISA (anvisa_report.php, page=anvisa-report × /anvisa): as três contagens e as linhas;
 *  - Calendário (calendar.php × /calendario): a lista do mês, com o
 *    equipamento chamado "0" (o título sem " - 0", como o PHP, fid2-02).
 *
 * Dados fictícios.
 */
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, settings } from '@unificar/db';
import { Manutencao } from '@unificar/shared';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { chavesDoPreset } from '../apoio/manutencao';
import { ClientePhp, ServidorPhp, portaPedida } from '../apoio/servidorPhp';

const P = 'mt7lei_';
const SENHA = 'Senha@Forte1';
const MAN = `${API}/manutencao`;
const PHP_MAN = 'index.php?m=manutencao&page=';
/**
 * Sem MAN_PHP_PORTA, a primeira porta livre de FAIXA_PORTAS_PHP_TESTE (ou a
 * que o sistema der); com ela, essa porta mais o deslocamento deste arquivo.
 */
const PORTA_PHP = portaPedida('MAN_PHP_PORTA', 4);

let amb: AmbienteTeste;
let php: ServidorPhp;
let cliente: ClientePhp;
let sessao: Sessao;
let pessoa: number;
let unidade: number;
let antes: { settingValue: string | null } | undefined;
/** AAAA-MM do mês seguinte (o do calendário). */
let mesSeguinte: string;
const db = () => amb.deps.banco.db;
type Linha = Record<string, unknown>;
const linhas = async <T = Linha>(q: ReturnType<typeof sql>) =>
  ((await db().execute(q)) as unknown as [T[]])[0];
const inserir = async (q: ReturnType<typeof sql>) =>
  ((await db().execute(q)) as unknown as [{ insertId: number }])[0].insertId;

async function app<T>(url: string): Promise<T> {
  const r = await amb.app.inject({ method: 'GET', url: `${MAN}${url}`, ...comSessao(sessao) });
  expect(r.statusCode, `${url}: ${r.body.slice(0, 300)}`).toBe(200);
  return r.json<T>();
}
async function pagina(caminho: string): Promise<string> {
  const r = await cliente.get(`${PHP_MAN}${caminho}`);
  expect(r.status, caminho).toBe(200);
  expect(r.destino, caminho).toBeNull();
  return r.corpo;
}

const texto = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

/** Os cartões (stat-value + stat-label) da página do PHP: rótulo → valor mostrado. */
function cartoesPhp(html: string): Record<string, string> {
  const r: Record<string, string> = {};
  for (const m of html.matchAll(
    /<div class="stat-value[^"]*">([\s\S]*?)<\/div>\s*<div class="stat-label">([\s\S]*?)<\/div>/g,
  ))
    r[texto(m[2]!)] = texto(m[1]!);
  return r;
}

/** As linhas `<tbody>` de cada tabela da página, na ordem. */
const corpos = (html: string) => [...html.matchAll(/<tbody>([\s\S]*?)<\/tbody>/g)].map((m) => m[1]!);
/** As células de cada linha de um `<tbody>`, em texto. */
const celulas = (tbody: string) =>
  [...tbody.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) =>
    [...m[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => texto(c[1]!)),
  );
/** Uma variável `var nome = <json>;` do script da página. */
function variavel(html: string, nome: string): unknown {
  const m = new RegExp(`var ${nome}\\s*=\\s*(\\[[^\\n]*?\\]);`).exec(html);
  expect(m, `var ${nome}`).not.toBeNull();
  return JSON.parse(m![1]!);
}

/** O float do PHP impresso (`echo 1.5` → "1.5", `echo 2.0` → "2"). */
const floatComoPhp = (v: number) => (Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(14))));
const dataBr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const MES_INGLES: Record<string, string> = {
  Jan: 'jan',
  Feb: 'fev',
  Mar: 'mar',
  Apr: 'abr',
  May: 'mai',
  Jun: 'jun',
  Jul: 'jul',
  Aug: 'ago',
  Sep: 'set',
  Oct: 'out',
  Nov: 'nov',
  Dec: 'dez',
};

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(db(), P);
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test', {}, { porta: PORTA_PHP });

  unidade = await inserir(sql`INSERT INTO man_hospitals (name) VALUES (${`${P}Unidade das leituras`})`);
  [antes] = await db().select().from(settings).where(eq(settings.settingKey, 'default_hospital_id'));
  await db()
    .insert(settings)
    .values({ settingKey: 'default_hospital_id', settingValue: String(unidade) })
    .onDuplicateKeyUpdate({ set: { settingValue: String(unidade) } });

  const [relogio] = await linhas<{ agora: string; mes: string }>(
    sql`SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s') AS agora,
               DATE_FORMAT(DATE_ADD(CURDATE(), INTERVAL 1 MONTH), '%Y-%m') AS mes`,
  );
  const { agora, mes } = relogio!;
  mesSeguinte = mes;
  const U = unidade;
  const h = (dias: number, horas = 0) => sql`${agora} - INTERVAL ${dias * 24 + horas} HOUR`;

  const setor = async (nome: string, status = 'active') =>
    inserir(
      sql`INSERT INTO man_sectors (hospital_id, name, status) VALUES (${U}, ${`${P}${nome}`}, ${status})`,
    );
  const SA = await setor('Setor A');
  const SB = await setor('Setor B');
  await setor('Setor inativo', 'inactive');
  const equip = async (nome: string, setorId: number | null, crit: string, status = 'active') =>
    inserir(
      sql`INSERT INTO man_equipment (hospital_id, sector_id, name, criticality, status)
          VALUES (${U}, ${setorId}, ${nome}, ${crit}, ${status})`,
    );
  const EA1 = await equip(`${P}Monitor A`, SA, 'critical');
  const EA2 = await equip(`${P}Bomba A`, SA, 'high');
  const EB1 = await equip(`${P}Ventilador B`, SB, 'medium', 'inactive');
  const E0 = await equip('0', SB, 'low');
  const calib: number[] = [];
  for (let k = 1; k <= 6; k++) calib.push(await equip(`${P}Calib ${k}`, null, 'medium'));

  // OS (created/started/completed relativos ao mesmo "agora").
  const os = async (
    n: number,
    eqId: number | null,
    tipo: string,
    status: string,
    criada: ReturnType<typeof sql>,
    iniciada: ReturnType<typeof sql> | null,
    concluida: ReturnType<typeof sql> | null,
    agendada: ReturnType<typeof sql> | null = null,
  ) =>
    db().execute(
      sql`INSERT INTO man_service_orders (hospital_id, equipment_id, os_number, type, priority, status, title,
            created_at, started_at, completed_at, scheduled_date)
          VALUES (${U}, ${eqId}, ${`OS-LEI-${n}`}, ${tipo}, 'medium', ${status}, ${`${P}OS ${n}`},
            ${criada}, ${iniciada ?? sql`NULL`}, ${concluida ?? sql`NULL`}, ${agendada ?? sql`NULL`})`,
    );
  await os(1, EA1, 'corrective', 'completed', h(10), h(9, 3), h(9));
  await os(2, EA1, 'corrective', 'completed', h(40), h(39), h(38, -5));
  await os(3, EA2, 'corrective', 'completed', h(200), h(199, 10), h(199));
  await os(4, EA2, 'corrective', 'completed', h(20), null, h(19));
  await os(5, EA1, 'corrective', 'open', h(5), null, null, sql`CURDATE() - INTERVAL 2 DAY`);
  await os(6, EB1, 'preventive', 'in_progress', h(70), h(69), null);
  await os(7, E0, 'corrective', 'waiting_part', h(100), null, null);
  await os(8, null, 'inspection', 'cancelled', h(2), null, null);

  for (const [nome, s] of [
    ['QR A1', SA],
    ['QR A2', SA],
    ['QR B1', SB],
    ['QR solto', null],
  ] as const)
    await db().execute(
      sql`INSERT INTO man_qr_locations (hospital_id, sector_id, name, token, status)
          VALUES (${U}, ${s}, ${`${P}${nome}`}, ${`${P}${nome}`.replace(/\W/g, '')}, 'active')`,
    );

  await db().execute(
    sql`INSERT INTO man_parts (hospital_id, name, quantity, min_quantity, status) VALUES
        (${U}, ${`${P}Fusível`}, 1, 5, 'active'), (${U}, ${`${P}Filtro`}, 10, 2, 'active'),
        (${U}, ${`${P}Peça inativa`}, 0, 5, 'inactive')`,
  );
  await db().execute(
    sql`INSERT INTO man_technicians (hospital_id, name, status) VALUES
        (${U}, ${`${P}Técnico 1`}, 'available'), (${U}, ${`${P}Técnico 2`}, 'busy'), (${U}, ${`${P}Técnico 3`}, 'inactive')`,
  );

  // Calibrações: seis vencidas (a mais velha com DUAS linhas no mesmo vencimento), duas em dia.
  const calibracao = async (eqId: number, proxima: ReturnType<typeof sql>, feita: ReturnType<typeof sql>) =>
    db().execute(
      sql`INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date, result, responsible_body)
          VALUES (${U}, ${eqId}, ${feita}, ${proxima}, 'conforme', 'Laboratório Fictício')`,
    );
  await calibracao(calib[0]!, sql`CURDATE() - INTERVAL 30 DAY`, sql`CURDATE() - INTERVAL 395 DAY`);
  await calibracao(calib[0]!, sql`CURDATE() - INTERVAL 30 DAY`, sql`CURDATE() - INTERVAL 400 DAY`);
  for (let k = 2; k <= 6; k++)
    await calibracao(
      calib[k - 1]!,
      sql`CURDATE() - INTERVAL ${k} DAY`,
      sql`CURDATE() - INTERVAL ${365 + k} DAY`,
    );
  await calibracao(EA1, sql`CURDATE() + INTERVAL 100 DAY`, sql`CURDATE() - INTERVAL 265 DAY`);
  await calibracao(EA2, sql`${`${mes}-15`}`, sql`CURDATE() - INTERVAL 300 DAY`);

  // Planos: um atrasado, um inativo atrasado (fora) e dois no mês seguinte (um do equipamento "0").
  const plano = async (
    titulo: string,
    eqId: number | null,
    proxima: ReturnType<typeof sql>,
    status = 'active',
  ) =>
    db().execute(
      sql`INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date, status)
          VALUES (${U}, ${eqId}, ${`${P}${titulo}`}, 'monthly', ${proxima}, ${status})`,
    );
  await plano('Plano atrasado', EA1, sql`CURDATE() - INTERVAL 3 DAY`);
  await plano('Plano inativo', EA2, sql`CURDATE() - INTERVAL 9 DAY`, 'inactive');
  await plano('Plano do zero', E0, sql`${`${mes}-10`}`);
  await plano('Plano mensal', EA2, sql`${`${mes}-10`}`);

  const hash = await gerarHashSenha(SENHA);
  pessoa = await criarUsuario(db(), { username: `${P}gestor`, hash, email: `${P}gestor@example.com` });
  await conceder(db(), 'user', pessoa, 'manutencao', chavesDoPreset('manager'));
  // Sessões novas: a unidade vem do default_hospital_id na entrada (PHP e app).
  await limparTentativas(amb.deps);
  sessao = (await entrar(amb.app, `${P}gestor`, SENHA)).sessao!;
  cliente = new ClientePhp(php.url);
  await limparTentativas(amb.deps);
  await cliente.entrar(`${P}gestor`, SENHA);
}, 120_000);

afterAll(async () => {
  if (antes) {
    await db()
      .update(settings)
      .set({ settingValue: antes.settingValue })
      .where(eq(settings.settingKey, 'default_hospital_id'));
  } else if (amb) {
    await db().delete(settings).where(eq(settings.settingKey, 'default_hospital_id'));
  }
  if (unidade) {
    for (const t of [
      'man_service_orders',
      'man_equipment_calibrations',
      'man_maintenance_plans',
      'man_qr_locations',
      'man_parts',
      'man_technicians',
      'man_equipment',
      'man_sectors',
    ])
      await db().execute(sql`DELETE FROM ${sql.raw(t)} WHERE hospital_id = ${unidade}`);
    await db().execute(sql`DELETE FROM man_hospitals WHERE id = ${unidade}`);
  }
  if (pessoa) await db().delete(auditLog).where(eq(auditLog.userId, pessoa));
  if (amb) await limparFixtures(db(), P);
  await php?.parar();
  await amb?.encerrar();
});

describe('leituras da parte (b): o PHP e o app no mesmo banco (fid2-03)', () => {
  it('Painel: cartões, Resumo, OS por mês (XM101) e por status, e o alerta de calibração (XM113)', async () => {
    const html = await pagina('dashboard');
    const a = await app<Manutencao.PainelResposta>('/painel');
    const c = a.cartoes;
    const k = cartoesPhp(html);
    // MA202 (fid2-04): o cartão "Equipamentos" é o total da unidade; os ativos ficam no Resumo.
    expect(k).toEqual({
      Equipamentos: String(c.equipamentosTotal),
      'OS Abertas': String(c.osAbertas),
      'OS Atrasadas': String(c.osAtrasadas),
      'Estoque Baixo': String(c.estoqueBaixo),
      'MTTR 90d':
        c.mttrHoras !== null && c.mttrHoras > 0 ? `${Manutencao.numeroComoPhp(c.mttrHoras, 1)}h` : '—',
      'Conformidade Calib.': c.conformidadeCalibracao !== null ? `${c.conformidadeCalibracao}%` : '—',
    });
    // Os números esperados do cenário (os dois lados poderiam errar juntos).
    expect(k).toMatchObject({
      Equipamentos: '10',
      'OS Abertas': '3',
      'OS Atrasadas': '1',
      'Estoque Baixo': '1',
      'MTTR 90d': '33,7h',
      'Conformidade Calib.': '25%',
    });

    const resumo = Object.fromEntries(
      celulas(corpos(html).find((b) => b.includes('Equipamentos Ativos'))!).map(([r, v]) => [r, v]),
    );
    expect(resumo).toEqual({
      'Equipamentos Ativos': String(c.equipamentosAtivos),
      'OS Concluídas': String(c.osConcluidas),
      'Técnicos Ativos': String(c.tecnicos),
      'Peças em Estoque': String(c.pecasAtivas),
    });
    expect(resumo).toEqual({
      'Equipamentos Ativos': '9',
      'OS Concluídas': '4',
      'Técnicos Ativos': '2',
      'Peças em Estoque': '2',
    });

    // XM101: os mesmos meses e contagens; o rótulo do PHP em inglês, o do app em português.
    const rotulos = variavel(html, 'labels') as string[];
    const valores = variavel(html, 'vals') as number[];
    expect(a.osPorMes.map((p) => p.total)).toEqual(valores);
    expect(a.osPorMes.map((p) => p.rotulo)).toEqual(
      rotulos.map((r) => `${MES_INGLES[r.slice(0, 3)]}${r.slice(3)}`),
    );
    expect(rotulos.every((r) => /^[A-Z][a-z]{2}\/\d\d$/.test(r))).toBe(true);
    expect(valores.reduce((s, v) => s + v, 0)).toBeGreaterThan(0);

    const nomesStatus = variavel(html, 'statusNomes') as string[];
    const totaisStatus = variavel(html, 'statusVals') as number[];
    expect(Object.fromEntries(a.osPorStatus.map((p) => [p.rotulo, p.total]))).toEqual(
      Object.fromEntries(nomesStatus.map((n, i) => [n, totaisStatus[i]])),
    );

    // XM113: o PHP conta até 5 linhas e repete o equipamento com duas calibrações no mesmo
    // vencimento; o app conta os 6 equipamentos, sem repetir, e mostra até 5 nomes.
    const alerta = /<strong>(\d+) equipamento\(s\) com calibração vencida:<\/strong>([\s\S]*?)<a /.exec(html);
    expect(alerta).not.toBeNull();
    const nomesPhp = texto(alerta![2]!)
      .split(', ')
      .map((n) => n.trim());
    expect(Number(alerta![1])).toBe(5);
    expect(nomesPhp).toEqual([`${P}Calib 1`, `${P}Calib 1`, `${P}Calib 6`, `${P}Calib 5`, `${P}Calib 4`]);
    expect(a.calibracoesVencidas.total).toBe(6);
    expect(a.calibracoesVencidas.nomes).toEqual([...new Set(nomesPhp)].concat(`${P}Calib 3`).slice(0, 5));
  });

  it('Indicadores: os mesmos cartões; o MTTR dos dois jeitos do PHP e o adotado no app (XM102)', async () => {
    const html = await pagina('indicators');
    const a = await app<Manutencao.IndicadoresResposta>('/indicadores');
    const k = cartoesPhp(html);
    expect(k['MTBF']).toBe(a.mtbfDias !== null && a.mtbfDias > 0 ? `${floatComoPhp(a.mtbfDias)}d` : '—');
    expect(k['MTBF']).toBe('71.7d');
    expect(k['Total OS']).toBe(String(a.totalOs));
    expect(k['Total OS']).toBe('8');
    expect(k['Manut. Atrasadas']).toBe(String(a.planosAtrasados));
    expect(k['Manut. Atrasadas']).toBe('1');
    expect(k['Estoque Baixo']).toBe(String(a.estoqueBaixo));

    // XM102: o MTTR dos indicadores do PHP (started_at → completed_at, todas as OS, horas inteiras)…
    const [mttrSql] = await linhas<{ horas: string }>(
      sql`SELECT AVG(TIMESTAMPDIFF(HOUR, started_at, completed_at)) AS horas FROM man_service_orders
          WHERE hospital_id = ${unidade} AND status = 'completed' AND started_at IS NOT NULL AND completed_at IS NOT NULL`,
    );
    const mttrPhp = Manutencao.arredondarComoPhp(Number(mttrSql!.horas), 1);
    expect(k['MTTR']).toBe(`${floatComoPhp(mttrPhp)}h`);
    expect(k['MTTR']).toBe('14h');
    // …o do painel do PHP (created_at → completed_at, 90 dias) e o do app nas duas telas (DM104).
    const painel = cartoesPhp(await pagina('dashboard'));
    expect(painel['MTTR 90d']).toBe('33,7h');
    expect(`${Manutencao.numeroComoPhp(a.mttrHoras!, 1)}h`).toBe(painel['MTTR 90d']);
    expect(`${Manutencao.numeroComoPhp(a.mttrHoras!, 1)}h`).not.toBe(k['MTTR']);
    // A disponibilidade de cada lado com o seu MTTR.
    const disp = (mttr: number) => Manutencao.arredondarComoPhp((71.7 * 24 * 100) / (71.7 * 24 + mttr), 1);
    expect(k['Disponibilidade']).toBe(`${floatComoPhp(disp(mttrPhp))}%`);
    expect(k['Disponibilidade']).toBe('99.2%');
    expect(a.disponibilidade).toBe(disp(Manutencao.arredondarComoPhp(a.mttrHoras!, 1)));
    expect(a.disponibilidade).toBe(98.1);
  });

  it.each([30, 90, 365] as const)(
    'Mapa de calor (%i dias): os mesmos setores, na mesma ordem, com OS, locais QR e total',
    async (periodo) => {
      const html = await pagina(`heatmap&period=${periodo}`);
      const a = await app<Manutencao.MapaDeCalorResposta>(`/mapa-de-calor?periodo=${periodo}`);
      const doPhp = celulas(corpos(html)[0]!).map(([s, o, q, t]) => [s, Number(o), Number(q), Number(t)]);
      expect(a.setores.map((s) => [s.setor, s.os, s.locaisQr, s.total])).toEqual(doPhp);
      const esperado = {
        30: [
          [`${P}Setor A`, 3, 2, 5],
          [`${P}Setor B`, 0, 1, 1],
        ],
        90: [
          [`${P}Setor A`, 4, 2, 6],
          [`${P}Setor B`, 1, 1, 2],
        ],
        365: [
          [`${P}Setor A`, 5, 2, 7],
          [`${P}Setor B`, 2, 1, 3],
        ],
      }[periodo];
      expect(doPhp).toEqual(esperado);
      const k = cartoesPhp(html);
      expect(k['OS no período']).toBe(String(a.totalOs));
      expect(k['Locais QR']).toBe(String(a.totalLocaisQr));
      expect(k['Setores ativos']).toBe(String(a.setores.length));
    },
  );

  it('ANVISA: as mesmas três contagens e as mesmas linhas', async () => {
    const html = await pagina('anvisa-report');
    const a = await app<Manutencao.AnvisaResposta>('/anvisa');
    const k = cartoesPhp(html);
    expect(k).toMatchObject({
      'Calibrações Vencidas': String(a.totais.calibracoesVencidas),
      'Manutenções Atrasadas': String(a.totais.manutencoesAtrasadas),
      'Sem Plano Preventivo': String(a.totais.semPlano),
    });
    expect(k['Calibrações Vencidas']).toBe('6');
    expect(k['Manutenções Atrasadas']).toBe('1');
    const [calib, manut, semPlano] = corpos(html).map(celulas);
    // Calibrações: equipamento, vencimento e dias de atraso, na ordem do vencimento.
    expect(a.calibracoesVencidas.map((c) => [c.nome, dataBr(c.vencimento), `${c.diasAtraso}d`])).toEqual(
      calib!.map((l) => [l[1], l[5], l[6]]),
    );
    expect(
      a.manutencoesAtrasadas.map((m) => [m.plano, m.equipamento ?? '—', dataBr(m.dataPrevista)]),
    ).toEqual(manut!.map((l) => [l[0], l[1], l[4]]));
    // Sem plano: o mesmo conjunto (o PHP não desempata a ordem dentro da criticidade).
    expect(a.semPlano.map((e) => e.nome).sort()).toEqual(semPlano!.map((l) => l[1]!).sort());
    expect(a.semPlano.map((e) => e.nome)).toContain(`${P}Calib 1`);
  });

  it('Calendário do mês seguinte: a mesma lista de eventos; o equipamento "0" sem " - 0" (fid2-02)', async () => {
    const html = await pagina(`calendar&month=${mesSeguinte}`);
    const a = await app<Manutencao.CalendarioResposta>(`/calendario?mes=${mesSeguinte}`);
    const lista = corpos(html).at(-1)!;
    const doPhp = celulas(lista).map(([d, t, titulo]) => [d, t, titulo]);
    expect(
      a.eventos.map((e) => [dataBr(e.data), e.tipo === 'manutencao' ? 'Manutenção' : 'Calibração', e.titulo]),
    ).toEqual(doPhp);
    expect(doPhp.map((l) => l[2])).toEqual(
      expect.arrayContaining([
        `${P}Plano do zero`,
        `${P}Plano mensal - ${P}Bomba A`,
        `Calibração: ${P}Bomba A`,
      ]),
    );
  });
});
