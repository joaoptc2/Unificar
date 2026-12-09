/**
 * Regressões das correções no PHP feitas na rodada de integração de
 * 08/12/2026 (problemas menores que os verificadores deixaram em aberto), nas
 * telas que ainda não têm porte: o PHP de verdade (php -S, as mesmas telas
 * que a pessoa usa) e, para as fórmulas, o par formula.php ↔ formula.js.
 *
 *  - Enfermagem/CCIH: questionário antecipado depois do contato realizado
 *    (C10), retorno de 60/90 sem prótese (C6/C7), ligação com data em branco
 *    numa cirurgia futura (C12), enf.resultados_encerram com maiúsculas e o
 *    rótulo do relatório (C11), enf.questionario_exige_todas = 'false' (C9);
 *  - Vacinação do RH: formulário antigo do catálogo não apaga o calendário
 *    (V1), "esquema anterior" único e sem validade (V13), array no POST
 *    (V9/V1), a coluna "Última" com a dose que não conta (V10);
 *  - Manutenção e RH: executar plano em 31/12/2100 (D9) e "%0A" no mês da
 *    escala (D11);
 *  - Fórmulas: o testador lê o texto como o servidor (trim do PHP) e o
 *    caractere invisível traz o código (F9), zero elevado a negativo (F5);
 *  - Planejamento: ação cancelada sai da conta (P3);
 *  - Scripts de revisão (só leitura): funcao_sem_parenteses sem falso
 *    positivo (F3/F6), linha que o banco iguala a uma chave do catálogo e o
 *    "possível defeito" sem grupo (PM1/PM5), dose 0000-00-00 com validade
 *    gravada (D6).
 *
 * Dados fictícios, com prefixo próprio, apagados no fim.
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { consultarPhp } from '../apoio/php';
import { ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const P = 'dcorr_';
const SENHA = 'Senha@Forte1';
const CPF = '000.000.009-77';
const CPF_TREINO = '000.000.010-18';
let amb: AmbienteTeste;
let php: ServidorPhp;
let admin: ClientePhp;

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}
const textos = (r: { avisos: { tipo: string; texto: string }[] }) =>
  r.avisos.map((a) => `${a.tipo}: ${a.texto}`);

/**
 * A data de hoje (± dias) no fuso do PHP (America/Sao_Paulo), e não no do
 * processo: num contêiner em UTC, entre 0 h e 3 h os dois dias diferem e o
 * PHP recusava a tentativa "de hoje" como data futura (falha que dependia do
 * horário em que a suíte rodava).
 */
function dia(deslocamento: number): string {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const v = (t: string) => Number(p.find((x) => x.type === t)!.value);
  const d = new Date(Date.UTC(v('year'), v('month') - 1, v('day') + deslocamento));
  return d.toISOString().slice(0, 10);
}
const br = (iso: string) => iso.split('-').reverse().join('/');

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  const [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]);
  await criarUsuario(amb.deps.banco.db, { username: `${P}admin`, hash: hash!, admin: true });
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test');
  admin = new ClientePhp(php.url);
  await admin.entrar(`${P}admin`, SENHA);
});

afterAll(async () => {
  await php?.parar();
  if (amb) {
    await consulta(sql`DELETE FROM enf_tentativas WHERE cirurgia_id BETWEEN 97001 AND 97099`);
    await consulta(sql`DELETE FROM enf_cirurgias WHERE id BETWEEN 97001 AND 97099`);
    await consulta(sql`DELETE FROM settings WHERE setting_key LIKE 'enf.%'`);
    await consulta(
      sql`DELETE v FROM rh_employee_vaccines v JOIN rh_employees e ON e.id = v.employee_id WHERE e.cpf = ${CPF}`,
    );
    await consulta(sql`DELETE FROM rh_employees WHERE cpf = ${CPF}`);
    await consulta(sql`DELETE FROM rh_employees WHERE cpf = ${CPF_TREINO}`);
    await consulta(sql`DELETE FROM rh_training_catalog WHERE title LIKE ${`${P}%`}`);
    await consulta(sql`DELETE FROM man_service_orders WHERE title LIKE ${`%${P}%`}`);
    await consulta(sql`DELETE FROM man_maintenance_plans WHERE title LIKE ${`${P}%`}`);
    await consulta(sql`DELETE FROM man_equipment WHERE name LIKE ${`${P}%`}`);
    await consulta(sql`DELETE FROM plan_plans WHERE title LIKE ${`${P}%`}`);
    await consulta(
      sql`DELETE FROM doc_indicator_variables WHERE indicator_id IN (SELECT id FROM doc_indicators WHERE name LIKE ${`${P}%`})`,
    );
    await consulta(sql`DELETE FROM doc_indicators WHERE name LIKE ${`${P}%`}`);
    await limparFixtures(amb.deps.banco.db, P);
    await amb.encerrar();
  }
});

describe('Enfermagem/CCIH (PHP)', () => {
  const ficha = (id: number) => `index.php?m=enfermagem&page=paciente&id=${id}`;
  const Q7 = {
    febre: '0',
    vermelhidao: '0',
    dor: '0',
    secrecao: 'nao',
    ferida_abriu: '0',
    antibiotico: '0',
    retorno_medico: 'nao',
  };
  async function cirurgia(id: number, diasAtras: number, protese = 0): Promise<void> {
    await consulta(sql`INSERT INTO enf_cirurgias (id, data_cirurgia, medico, paciente, procedimento, protese, prazo_dias)
      VALUES (${id}, ${dia(-diasAtras)}, 'DR. FICTICIO', ${`${P}PACIENTE ${id}`}, 'ABDOMINOPLASTIA', ${protese}, ${protese ? 90 : 30})`);
  }

  it('questionário com data antes do 30º dia não substitui o contato já realizado (C10)', async () => {
    await cirurgia(97001, 31);
    let r = await admin.postar(ficha(97001), {
      op: 'questionario',
      contato_data: dia(0),
      contato_resultado: 'atendeu',
      ...Q7,
    });
    expect(textos(r)).toEqual(['success: Questionário de 30 dias registrado. Confira o alerta.']);
    r = await admin.postar(ficha(97001), {
      op: 'questionario',
      contato_data: dia(-20),
      contato_resultado: 'atendeu',
      ...Q7,
      febre: '1',
    });
    expect(textos(r)[0]).toMatch(/^danger: O contato de 30 dias já foi realizado em /);
    const [c] = await consulta(sql`SELECT contato_data, febre FROM enf_cirurgias WHERE id = 97001`);
    expect([String(c!.contato_data).slice(0, 10), c!.febre]).toEqual([dia(0), 0]);
  });

  it('retorno de 60/90 dias numa cirurgia sem prótese é recusado (C6/C7)', async () => {
    await cirurgia(97002, 45);
    const r = await admin.postar(ficha(97002), {
      op: 'c90',
      data: dia(-1),
      resultado: 'whatsapp',
      sinais: '1',
    });
    expect(textos(r)).toEqual([
      'danger: Cirurgia sem prótese: não há retorno de 90 dias (a vigilância é de 30 dias). Se a cirurgia tem prótese, corrija em Editar.',
    ]);
    const [c] = await consulta(sql`SELECT contato90_data FROM enf_cirurgias WHERE id = 97002`);
    expect(c!.contato90_data).toBeNull();
  });

  it('ligação com a data em branco numa cirurgia marcada para o futuro é recusada (C12)', async () => {
    await cirurgia(97003, -20);
    const r = await admin.postar(ficha(97003), {
      op: 'tentativa',
      fase: 'd30',
      data: '',
      resultado: 'nao_atendeu',
    });
    expect(textos(r)).toEqual([
      `danger: A cirurgia está marcada para ${br(dia(20))}: ainda não há ligação a registrar. Se a data da cirurgia estiver errada, corrija em Editar.`,
    ]);
    expect(await consulta(sql`SELECT id FROM enf_tentativas WHERE cirurgia_id = 97003`)).toEqual([]);
  });

  it('configuração da CCIH lida sem diferença de maiúsculas, com aviso do que não vale (C11, C9)', async () => {
    await cirurgia(97004, 40);
    await consulta(sql`INSERT INTO settings (setting_key, setting_value) VALUES
      ('enf.resultados_encerram', 'Recusou , atendeu,  duplicado'), ('enf.questionario_exige_todas', 'false')`);
    try {
      let r = await admin.postar(ficha(97004), {
        op: 'tentativa',
        fase: 'd30',
        data: dia(0),
        resultado: 'recusou',
      });
      expect(textos(r)[0]).toMatch(
        /^success: Tentativa registrada\. A vigilância deste paciente foi encerrada/,
      );
      const rel = await admin.get('index.php?m=enfermagem&page=relatorio');
      expect(rel.corpo).toContain('Encerrado (recusou / duplicado)');
      expect(rel.corpo).toMatch(/foram ignorados:\s*<strong>atendeu<\/strong>/);
      r = await admin.postar(ficha(97004), {
        op: 'questionario',
        contato_data: dia(0),
        contato_resultado: 'atendeu',
        febre: '0',
      });
      expect(textos(r)).toEqual(['success: Questionário de 30 dias registrado. Confira o alerta.']);
    } finally {
      await consulta(sql`DELETE FROM settings WHERE setting_key LIKE 'enf.%'`);
    }
  });
});

describe('Vacinação do RH (PHP)', () => {
  let eid = 0;
  let hpv: Linha;
  const ficha = () => `index.php?m=rh&page=employees&action=show&id=${eid}`;
  const vac = (acao: string, campos: Record<string, string | string[]>) =>
    admin.postar(`index.php?m=rh&page=vaccines&action=${acao}`, campos);

  beforeAll(async () => {
    await consulta(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, status)
      VALUES (${`${P}Funcionario Ficticio`}, ${CPF}, '1990-01-10', 'O', '2020-01-15', 'ativo')`);
    [{ id: eid }] = (await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${CPF}`)) as [{ id: number }];
    [hpv] = (await consulta(sql`SELECT * FROM rh_vaccines WHERE \`key\` = 'hpv'`)) as [Linha];
    await admin.get(ficha());
  });
  afterAll(async () => {
    await consulta(sql`UPDATE rh_vaccines SET dose_schedule_days = ${hpv.dose_schedule_days},
      dose_min_gap_days = ${hpv.dose_min_gap_days}, dose_min_from_first_days = ${hpv.dose_min_from_first_days},
      serology_required = ${hpv.serology_required}, next_dose_days = ${hpv.next_dose_days} WHERE id = ${hpv.id}`);
  });

  it('formulário do catálogo aberto antes da publicação não apaga o calendário (V1); array no POST é recusado', async () => {
    let r = await vac('catalog_save', {
      id: String(hpv.id),
      name: 'HPV',
      category: 'recomendada',
      doses_total: '3',
      next_dose_days: '60',
    });
    expect(textos(r)).toEqual(['success: Vacina atualizada.']);
    let [v] = await consulta(
      sql`SELECT dose_schedule_days, dose_min_gap_days FROM rh_vaccines WHERE id = ${hpv.id}`,
    );
    expect([v!.dose_schedule_days, v!.dose_min_gap_days]).toEqual(['0,60,180', '0,30,90']);
    r = await vac('catalog_save', {
      id: String(hpv.id),
      name: 'HPV',
      category: 'recomendada',
      doses_total: '3',
      calendario_por_dose: '1',
      dose_schedule_days: ['0'],
    });
    expect(textos(r)[0]).toMatch(/^danger: Dia de cada dose: use dias separados por vírgula/);
    [v] = await consulta(sql`SELECT dose_schedule_days FROM rh_vaccines WHERE id = ${hpv.id}`);
    expect(v!.dose_schedule_days).toBe('0,60,180');
    r = await vac('store_record', {
      employee_id: String(eid),
      vaccine_id: '1',
      kind: 'sorologia',
      applied_at: '2026-06-01',
      result: ['reagente'],
    });
    expect(textos(r)).toEqual(['danger: Informe o resultado da sorologia.']);
  });

  it('"Esquema anterior completo" é um por vacina e sem validade própria (V13)', async () => {
    const [{ id: dt }] = (await consulta(sql`SELECT id FROM rh_vaccines WHERE \`key\` = 'dt_dtpa'`)) as [
      { id: number },
    ];
    let r = await vac('store_record', {
      employee_id: String(eid),
      vaccine_id: String(dt),
      kind: 'esquema_previo',
      valid_until: '2040-01-01',
    });
    expect(textos(r)).toEqual(['success: Registro de vacina salvo.']);
    r = await vac('store_record', {
      employee_id: String(eid),
      vaccine_id: String(dt),
      kind: 'esquema_previo',
    });
    expect(textos(r)[0]).toMatch(
      /^danger: Esta vacina já tem o registro "Esquema anterior completo \(sem datas\)"/,
    );
    const linhas = await consulta(
      sql`SELECT valid_until FROM rh_employee_vaccines WHERE employee_id = ${eid} AND vaccine_id = ${dt} AND kind = 'esquema_previo'`,
    );
    expect(linhas).toEqual([{ valid_until: null }]);
  });

  it('a coluna "Última" mostra a dose mais recente, com o selo quando ela não conta (V10)', async () => {
    for (const d of ['2026-06-01', '2026-07-01', '2026-07-31']) {
      await vac('store_record', {
        employee_id: String(eid),
        vaccine_id: String(hpv.id),
        kind: 'dose',
        applied_at: d,
      });
    }
    const pagina = (await admin.get(ficha())).corpo;
    const linha = /<td><span class="fw-semibold">HPV<\/span>[\s\S]*?<\/tr>/.exec(pagina)?.[0] ?? '';
    const tds = [...linha.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) =>
      m[1]!
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    );
    expect(tds.slice(1, 3)).toEqual(['2 / 3', '31/07/2026 não conta']);
  });
});

describe('Manutenção e escala do RH (PHP)', () => {
  it('executar um plano de 31/12/2100 não grava 2101 nem cria OS (D9); o mensal de 31/10/2100 vai a 30/11/2100', async () => {
    await admin.get('index.php?m=manutencao&page=maintenance');
    await consulta(sql`INSERT INTO man_equipment (hospital_id, name) VALUES (1, ${`${P}Equip`})`);
    const [{ id: eq }] = (await consulta(sql`SELECT id FROM man_equipment WHERE name = ${`${P}Equip`}`)) as [
      { id: number },
    ];
    await consulta(sql`INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date)
      VALUES (1, ${eq}, ${`${P}semestral`}, 'semiannual', '2100-12-31'), (1, ${eq}, ${`${P}mensal`}, 'monthly', '2100-10-31')`);
    const planos = (await consulta(
      sql`SELECT id, title FROM man_maintenance_plans WHERE title LIKE ${`${P}%`} ORDER BY id`,
    )) as { id: number; title: string }[];
    let r = await admin.postar('index.php?m=manutencao&page=maintenance', {
      action: 'execute',
      id: String(planos[0]!.id),
    });
    expect(textos(r)).toEqual([
      'danger: A próxima manutenção cairia em 30/06/2101, depois de 31/12/2100, o limite das datas do sistema. Edite o plano antes de executar.',
    ]);
    r = await admin.postar('index.php?m=manutencao&page=maintenance', {
      action: 'execute',
      id: String(planos[1]!.id),
    });
    expect(textos(r)[0]).toMatch(/^success: OS .* criada! Próxima manutenção: 2100-11-30$/);
    const datas = await consulta(
      sql`SELECT next_date FROM man_maintenance_plans WHERE title LIKE ${`${P}%`} ORDER BY id`,
    );
    expect(datas.map((d) => String(d.next_date).slice(0, 10))).toEqual(['2100-12-31', '2100-11-30']);
    expect(
      await consulta(sql`SELECT id FROM man_service_orders WHERE title LIKE ${`%${P}semestral`}`),
    ).toEqual([]);
  });

  it('validade do treinamento pelo mês de calendário, como D1/D2 (31/08/2027 + 6 meses = 29/02/2028), sem erro 500 no evento da agenda', async () => {
    await consulta(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, status)
      VALUES (${`${P}Funcionario Treino`}, ${CPF_TREINO}, '1990-01-10', 'O', '2020-01-15', 'ativo')`);
    const [{ id: eid }] = (await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${CPF_TREINO}`)) as [
      { id: number },
    ];
    await consulta(sql`INSERT INTO rh_training_catalog (title, validity_months) VALUES (${`${P}NR-32`}, 6)`);
    const [{ id: cat }] = (await consulta(
      sql`SELECT id FROM rh_training_catalog WHERE title = ${`${P}NR-32`}`,
    )) as [{ id: number }];
    await admin.get('index.php?m=rh&page=trainings');
    const r = await admin.postar('index.php?m=rh&page=trainings&action=record', {
      employee_id: String(eid),
      catalog_id: String(cat),
      title: `${P}NR-32 turma 1`,
      completed_at: '2027-08-31',
      hours: '',
    });
    expect(textos(r)).toEqual(['success: Treinamento registrado.']);
    const [reg] = await consulta(
      sql`SELECT DATE_FORMAT(expires_at, '%Y-%m-%d') AS validade FROM rh_training_records WHERE employee_id = ${eid}`,
    );
    expect(reg!.validade).toBe('2028-02-29');
    const agenda = await consulta(
      sql`SELECT DATE_FORMAT(event_date, '%Y-%m-%d') AS dia, expiration_id FROM rh_schedules WHERE employee_id = ${eid}`,
    );
    expect(agenda).toEqual([{ dia: '2028-02-29', expiration_id: null }]);
  });

  it('mês da escala com "\\n" no fim cai no mês atual (D11)', async () => {
    const r = await admin.get('index.php?m=rh&page=shifts&action=monthly&mes=2027-02%0A');
    const valor =
      /id="f_mes"[^>]*value="([^"]*)"/.exec(r.corpo)?.[1] ??
      /value="([^"]*)"[^>]*id="f_mes"/.exec(r.corpo)?.[1];
    expect(valor).toBe(dia(0).slice(0, 7));
  });
});

describe('Fórmulas: formula.php × assets/documentos/formula.js', () => {
  const exigir = createRequire(import.meta.url);
  exigir(resolve(RAIZ, 'assets/documentos/formula.js'));
  const F = (
    globalThis as unknown as {
      UnificarFormula: { avaliar(e: string, v: Record<string, number>): number; trimPhp(t: string): string };
    }
  ).UnificarFormula;
  const js = (expr: string, vars: Record<string, number>) => {
    try {
      const v = F.avaliar(F.trimPhp(expr), vars);
      return { ok: v };
    } catch (e) {
      return { erro: (e as Error).message };
    }
  };

  it('mesma resposta nos dois, inclusive caractere invisível (com o código) e zero elevado a negativo', () => {
    const casos: [string, Record<string, number>][] = [
      ['a + b ', { a: 5, b: 1 }],
      ['﻿a + b', { a: 5, b: 1 }],
      ['a​+ b', { a: 5, b: 1 }],
      ['a − b', { a: 5, b: 1 }],
      ['a + b ', { a: 5, b: 1 }],
      ['0 ^ -1', {}],
      ['a ^ -3', { a: 0 }],
      ['2 ^ -1', {}],
      ['a ^ 2', { a: 5 }],
    ];
    const php = consultarPhp<{ ok?: number; erro?: string }>(
      casos.map(([expr, vars]) => ({ tipo: 'formulaEvaluate', expr, vars })),
    );
    expect(casos.map(([e, v]) => js(e, v))).toEqual(php);
    expect(php[0]).toEqual({
      erro: "Caractere inválido na fórmula: ' ' (U+00A0, espaço especial ou caractere invisível — apague e digite de novo).",
    });
    expect(php[5]).toEqual({ erro: 'Resultado inválido: a conta não dá um número finito.' });
  });
});

/** Roda um script PHP da linha de comando no banco de teste (como o dono rodaria em produção). */
function phpCli(args: string[]): string {
  return execFileSync(process.env.PHP_BIN ?? 'php', args, {
    cwd: RAIZ,
    encoding: 'utf8',
    env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
  });
}

describe('Planejamento e scripts de revisão (PHP)', () => {
  it('ação cancelada sai da conta; sem ação contável, a conta desce pelos itens de primeiro nível (P3)', async () => {
    await consulta(
      sql`INSERT INTO plan_plans (title, kind, status, progress) VALUES (${`${P}plano`}, 'work_plan', 'active', 0)`,
    );
    const [{ id: pid }] = (await consulta(sql`SELECT id FROM plan_plans WHERE title = ${`${P}plano`}`)) as [
      { id: number },
    ];
    await consulta(sql`INSERT INTO plan_plan_items (plan_id, parent_id, kind, title, status, priority, progress, sort_order)
      VALUES (${pid}, NULL, 'action', 'A', 'cancelled', 'medium', 80, 1), (${pid}, NULL, 'goal', 'M', 'in_progress', 'medium', 60, 2)`);
    const ret = phpCli([
      '-r',
      `$_SERVER['REQUEST_METHOD']='GET'; $_SERVER['SCRIPT_NAME']='/index.php'; require 'scripts/_cli.php'; require 'core/bootstrap.php';
       require_once 'modules/planejamento/lib.php'; echo plan_recalc_progress(${pid});`,
    ]);
    expect(ret).toBe('60');
  });

  it('indicadores-recalcular.php: variável que começa com o nome de uma função não é "função sem parênteses" (F3)', async () => {
    await consulta(sql`INSERT INTO doc_indicators (hospital_id, name, formula) VALUES
      (1, ${`${P}absenteismo`}, '(absenteismo / horas) * 100'), (1, ${`${P}sqrt`}, 'sqrt a * 100')`);
    for (const [nome, vars] of [
      [`${P}absenteismo`, ['absenteismo', 'horas']],
      [`${P}sqrt`, ['a']],
    ] as const) {
      for (const v of vars) {
        await consulta(sql`INSERT INTO doc_indicator_variables (indicator_id, code, label)
          SELECT id, ${v}, ${v} FROM doc_indicators WHERE name = ${nome}`);
      }
    }
    const saida = phpCli(['scripts/indicadores-recalcular.php']);
    const secao2 = /== 2\.[\s\S]*?\n== 3\./.exec(saida)?.[0] ?? '';
    expect(secao2).toContain(`"${P}sqrt": sqrt a * 100  →  função sem parênteses (F3)`);
    expect(secao2).not.toContain(`${P}absenteismo`);
  });

  it('permissoes-revisar.php: aponta a linha que o banco iguala a uma chave e o possível defeito sem grupo (PM5, PM1)', async () => {
    const db = amb.deps.banco.db;
    const u1 = await criarUsuario(db, { username: `${P}semgrupo`, senha: SENHA });
    const u2 = await criarUsuario(db, { username: `${P}acento`, senha: SENHA });
    const negadas = [
      'solicitacoes.view',
      'solicitacoes.enviar',
      'solicitacoes.responder',
      'email.view',
      'email.manage',
      'email.enviar',
      'assistente.usar',
      'formularios.view',
      'formularios.manage',
    ];
    for (const k of negadas) {
      await consulta(
        sql`INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed) VALUES ('user', ${u1}, 'meu', ${k}, 0)`,
      );
    }
    await consulta(
      sql`INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed) VALUES ('user', ${u2}, 'rh', 'employees.víew', 0)`,
    );
    const saida = phpCli(['scripts/permissoes-revisar.php']);
    expect(saida).toMatch(
      new RegExp(
        `\\[rh\\] \\[employees\\.víew\\][^\\n]*\\n\\s+ATENÇÃO: o banco iguala esta linha a \\[rh\\] \\[employees\\.view\\]`,
      ),
    );
    expect(saida).toMatch(new RegExp(`usuário ${u1} \\([^)]*\\) em 'meu': POSSÍVEL DEFEITO sem grupo`));
  });

  it('vacinas-revisar.php: dose em 0000-00-00 com validade gravada pelo código antigo entra na lista 6 (D6)', async () => {
    const [{ id: eid }] = (await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${CPF}`)) as [
      { id: number },
    ];
    const [{ id: flu }] = (await consulta(sql`SELECT id FROM rh_vaccines WHERE \`key\` = 'influenza'`)) as [
      { id: number },
    ];
    // A data zerada entra com o sql_mode padrão do MariaDB (sem NO_ZERO_DATE), como no banco antigo.
    await consulta(sql`INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, valid_until, verified)
      VALUES (${eid}, ${flu}, 'dose', 1, '0000-00-00', '0000-11-30', 1)`);
    const saida = phpCli(['scripts/vacinas-revisar.php']);
    expect(saida).toMatch(
      new RegExp(
        `funcionário ${eid} · influenza · registro \\d+ \\(aplicada em 0000-00-00, validade gravada 0000-11-30\\)`,
      ),
    );
  });
});
