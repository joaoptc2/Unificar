/**
 * Regressões das correções no PHP que só existem nas telas (não têm caso no
 * golden de caracterização) e ainda não tinham teste no repositório — a
 * crítica de completude de 08/12/2026 conferiu os 52 itens "corrigir no PHP"
 * de docs/analise-comportamentos-legado.md e acrescentou aqui os de tela que
 * só tinham sido conferidos por scripts de reprodução fora do repositório.
 * O PHP de verdade (php -S, as mesmas telas que a pessoa usa):
 *
 *  - Enfermagem/CCIH: tentativa "Atendeu" recusada (C8), questionário com
 *    pergunta em branco recusado (C9), retorno de 60 dias sem contato vira
 *    só tentativa (C7), data de contato no futuro ou com ano de 2 dígitos
 *    recusada (C12), cadastro com 30/02 ou ano 0027 recusado (C13);
 *  - Manutenção: plano com ano 0027 recusado (D11) e "Executar" de plano sem
 *    data não cria OS (D9);
 *  - RH: vigência salarial com ano 0027 ou 31/02 recusada (D10/D11);
 *  - Vacinação: sorologia sem resultado (V9) e sorologia em vacina sem
 *    sorologia associada (V8) recusadas;
 *  - Indicadores: fórmula com "1.000" recusada ao salvar (F6); valor "12.500"
 *    recusado e "1.250,5" gravado como 1250,5 (F7);
 *  - Permissões: salvar a ficha de um membro de grupo sem mudar nada não grava
 *    negação no Meu espaço, e desmarcar uma caixa grava só ela (PM1);
 *    administrador rebaixado perde a Administração na próxima tela (PM7).
 *
 * Login (L1–L10) e as regras puras já têm teste próprio (login-*.test.ts,
 * permissoes.test.ts e o golden). Dados fictícios, com prefixo próprio,
 * apagados no fim.
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { adicionarAoGrupo, conceder, criarGrupo, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { consultarPhp } from '../apoio/php';
import { ClientePhp, ServidorPhp, type RespostaPhp } from '../apoio/servidorPhp';

const P = 'dcomp_';
const SENHA = 'Senha@Forte1';
const CPF = '000.000.012-80';
let amb: AmbienteTeste;
let php: ServidorPhp;
let admin: ClientePhp;

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}
/** Avisos da página, sem as tags (o módulo de documentos põe um ícone antes do texto). */
const textos = (r: RespostaPhp) =>
  r.avisos.map((a) => `${a.tipo}: ${a.texto.replace(/<[^>]+>/g, '').trim()}`);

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
    await consulta(sql`DELETE FROM enf_tentativas WHERE cirurgia_id BETWEEN 97101 AND 97199`);
    await consulta(sql`DELETE FROM enf_cirurgias WHERE id BETWEEN 97101 AND 97199`);
    await consulta(sql`DELETE FROM enf_cirurgias WHERE paciente LIKE ${`${P}%`}`);
    await consulta(
      sql`DELETE v FROM rh_employee_vaccines v JOIN rh_employees e ON e.id = v.employee_id WHERE e.cpf = ${CPF}`,
    );
    await consulta(
      sql`DELETE s FROM rh_salary_history s JOIN rh_employees e ON e.id = s.employee_id WHERE e.cpf = ${CPF}`,
    );
    await consulta(sql`DELETE FROM rh_employees WHERE cpf = ${CPF}`);
    await consulta(sql`DELETE FROM man_service_orders WHERE title LIKE ${`%${P}%`}`);
    await consulta(sql`DELETE FROM man_maintenance_plans WHERE title LIKE ${`${P}%`}`);
    await consulta(sql`DELETE FROM man_equipment WHERE name LIKE ${`${P}%`}`);
    await consulta(sql`DELETE dv FROM doc_indicator_data_values dv JOIN doc_indicator_data d ON d.id = dv.data_id
      JOIN doc_indicators i ON i.id = d.indicator_id WHERE i.name LIKE ${`${P}%`}`);
    await consulta(sql`DELETE d FROM doc_indicator_data d JOIN doc_indicators i ON i.id = d.indicator_id
      WHERE i.name LIKE ${`${P}%`}`);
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

  it('tentativa "Atendeu" ou "WhatsApp" é recusada: quem falou com o paciente preenche o questionário (C8)', async () => {
    await cirurgia(97101, 31);
    for (const resultado of ['atendeu', 'whatsapp']) {
      const r = await admin.postar(ficha(97101), { op: 'tentativa', fase: 'd30', data: dia(0), resultado });
      expect(textos(r)).toEqual([
        'danger: Conseguiu falar com o paciente? Preencha o questionário de 30 dias ao lado.',
      ]);
    }
    expect(await consulta(sql`SELECT id FROM enf_tentativas WHERE cirurgia_id = 97101`)).toEqual([]);
  });

  it('questionário com pergunta sem resposta é recusado, com o padrão da CCIH (C9)', async () => {
    await cirurgia(97102, 31);
    const r = await admin.postar(ficha(97102), {
      op: 'questionario',
      contato_data: dia(0),
      contato_resultado: 'atendeu',
      ...Q7,
      dor: '',
    });
    expect(textos(r)).toEqual([
      'danger: Responda as 7 perguntas do questionário antes de salvar. Se a ligação caiu, registre uma tentativa (PACIENTE DESLIGOU).',
    ]);
    const [c] = await consulta(sql`SELECT contato_data FROM enf_cirurgias WHERE id = 97102`);
    expect(c!.contato_data).toBeNull();
  });

  it('retorno de 60 dias sem contato vira só uma tentativa e o retorno continua pendente (C7)', async () => {
    await cirurgia(97103, 61, 1);
    const r = await admin.postar(ficha(97103), {
      op: 'c60',
      data: dia(0),
      resultado: 'nao_atendeu',
      sinais: '',
    });
    expect(textos(r)).toEqual(['success: Tentativa registrada; o retorno de 60 dias continua pendente.']);
    const [c] = await consulta(
      sql`SELECT contato60_data, contato60_resultado, contato60_sinais FROM enf_cirurgias WHERE id = 97103`,
    );
    expect(c).toEqual({ contato60_data: null, contato60_resultado: null, contato60_sinais: null });
    const t = await consulta(
      sql`SELECT fase, resultado, sucesso FROM enf_tentativas WHERE cirurgia_id = 97103`,
    );
    expect(t).toEqual([{ fase: 'd60', resultado: 'nao_atendeu', sucesso: 0 }]);
  });

  it('data de contato no futuro, antes da cirurgia ou com ano de 2 dígitos é recusada (C12)', async () => {
    await cirurgia(97104, 31);
    const casos: [string, RegExp][] = [
      [dia(1), /^danger: Data do contato fora do período \(/],
      [dia(-40), /^danger: Data do contato fora do período \(/],
      [`00${dia(0).slice(2)}`, /^danger: Data do contato inválida \(00/],
      ['2026-02-30', /^danger: Data do contato inválida \(2026-02-30\)/],
    ];
    for (const [data, msg] of casos) {
      const r = await admin.postar(ficha(97104), {
        op: 'questionario',
        contato_data: data,
        contato_resultado: 'atendeu',
        ...Q7,
      });
      expect(textos(r)[0]).toMatch(msg);
    }
    const [c] = await consulta(sql`SELECT contato_data FROM enf_cirurgias WHERE id = 97104`);
    expect(c!.contato_data).toBeNull();
  });

  it('cadastro de cirurgia com 30/02, ano 0027 ou dd/mm/aaaa é recusado; a data certa grava (C13)', async () => {
    await admin.get('index.php?m=enfermagem&page=editar');
    const campos = {
      medico: 'DR. FICTICIO',
      paciente: `${P}PACIENTE NOVO`,
      procedimento: 'ABDOMINOPLASTIA',
    };
    for (const data of ['2026-02-30', '0027-01-31', '01/02/2026', '20261-12-01']) {
      const r = await admin.postar('index.php?m=enfermagem&page=editar', { ...campos, data_cirurgia: data });
      expect(textos(r)[0]).toMatch(
        new RegExp(`^danger: Data da cirurgia inválida \\(${data.replace(/[/]/g, '\\/')}\\): confira o dia`),
      );
    }
    expect(await consulta(sql`SELECT id FROM enf_cirurgias WHERE paciente = ${`${P}PACIENTE NOVO`}`)).toEqual(
      [],
    );
    const r = await admin.postar('index.php?m=enfermagem&page=editar', { ...campos, data_cirurgia: dia(-3) });
    expect(textos(r)).toEqual(['success: Cirurgia cadastrada. Registre as ligações quando chegar o prazo.']);
    const [c] = await consulta(
      sql`SELECT DATE_FORMAT(data_cirurgia, '%Y-%m-%d') AS d FROM enf_cirurgias WHERE paciente = ${`${P}PACIENTE NOVO`}`,
    );
    expect(c!.d).toBe(dia(-3));
  });
});

describe('Manutenção e RH: datas digitadas (PHP)', () => {
  it('plano com ano 0027 ou 2027-02-30 é recusado (D11); "Executar" de plano sem data não cria OS (D9)', async () => {
    await admin.get('index.php?m=manutencao&page=maintenance');
    await consulta(sql`INSERT INTO man_equipment (hospital_id, name) VALUES (1, ${`${P}Equip`})`);
    const [{ id: eq }] = (await consulta(sql`SELECT id FROM man_equipment WHERE name = ${`${P}Equip`}`)) as [
      { id: number },
    ];
    for (const data of ['0027-01-31', '2027-02-30', '2101-01-31']) {
      const r = await admin.postar('index.php?m=manutencao&page=maintenance', {
        action: 'add',
        equipment_id: String(eq),
        title: `${P}plano`,
        frequency: 'monthly',
        next_date: data,
      });
      expect(textos(r)).toEqual([
        'danger: Próxima data inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100).',
      ]);
    }
    expect(await consulta(sql`SELECT id FROM man_maintenance_plans WHERE title = ${`${P}plano`}`)).toEqual(
      [],
    );

    await consulta(sql`INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, frequency, next_date)
      VALUES (1, ${eq}, ${`${P}sem data`}, 'monthly', NULL)`);
    const [{ id: plano }] = (await consulta(
      sql`SELECT id FROM man_maintenance_plans WHERE title = ${`${P}sem data`}`,
    )) as [{ id: number }];
    for (let i = 0; i < 2; i++) {
      const r = await admin.postar('index.php?m=manutencao&page=maintenance', {
        action: 'execute',
        id: String(plano),
      });
      expect(textos(r)).toEqual([
        'danger: Este plano está sem uma próxima data válida. Edite o plano, informe a data e execute de novo.',
      ]);
    }
    expect(
      await consulta(sql`SELECT id FROM man_service_orders WHERE title LIKE ${`%${P}sem data`}`),
    ).toEqual([]);
  });

  it('vigência salarial com ano 0027 ou 31/02/2027 é recusada; 01/02/2027 é 1º de fevereiro (D10/D11)', async () => {
    await consulta(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, status)
      VALUES (${`${P}Funcionario Ficticio`}, ${CPF}, '1990-01-10', 'O', '2020-01-15', 'ativo')`);
    const [{ id: eid }] = (await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${CPF}`)) as [
      { id: number },
    ];
    await admin.get(`index.php?m=rh&page=employees&action=show&id=${eid}`);
    const salvar = (effective_date: string) =>
      admin.postar('index.php?m=rh&page=salary_history&action=store', {
        employee_id: String(eid),
        salary: '3500,00',
        effective_date,
        reason: 'teste',
      });
    for (const data of ['0027-01-31', '31/02/2027', '00/00/0000', '1/2/27']) {
      expect(textos(await salvar(data))).toEqual(['danger: Preencha todos os campos.']);
    }
    expect(textos(await salvar('01/02/2027'))).toEqual(['success: Historico salarial atualizado.']);
    const linhas = await consulta(
      sql`SELECT DATE_FORMAT(effective_date, '%Y-%m-%d') AS d FROM rh_salary_history WHERE employee_id = ${eid}`,
    );
    expect(linhas).toEqual([{ d: '2027-02-01' }]);
  });
});

describe('Vacinação do RH: sorologia (PHP)', () => {
  it('sem resultado escolhido (V9) e em vacina sem sorologia associada (V8): recusada, nada gravado', async () => {
    const [{ id: eid }] = (await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${CPF}`)) as [
      { id: number },
    ];
    const [hepb, flu] = (await consulta(
      sql`SELECT id FROM rh_vaccines WHERE \`key\` IN ('hepatite_b', 'influenza') ORDER BY \`key\` = 'influenza'`,
    )) as [{ id: number }, { id: number }];
    await admin.get(`index.php?m=rh&page=employees&action=show&id=${eid}`);
    const sorologia = (vaccine_id: number, result: string) =>
      admin.postar('index.php?m=rh&page=vaccines&action=store_record', {
        employee_id: String(eid),
        vaccine_id: String(vaccine_id),
        kind: 'sorologia',
        applied_at: '2026-06-01',
        result,
      });
    expect(textos(await sorologia(hepb.id, ''))).toEqual(['danger: Informe o resultado da sorologia.']);
    expect(textos(await sorologia(hepb.id, 'imune'))).toEqual(['danger: Informe o resultado da sorologia.']);
    expect(textos(await sorologia(flu.id, 'reagente'))[0]).toMatch(
      /^danger: Esta vacina não tem sorologia associada no catálogo: a sorologia não muda a situação dela\./,
    );
    expect(
      await consulta(
        sql`SELECT id FROM rh_employee_vaccines WHERE employee_id = ${eid} AND kind = 'sorologia'`,
      ),
    ).toEqual([]);
    expect(textos(await sorologia(hepb.id, 'nao_reagente'))).toEqual(['success: Registro de vacina salvo.']);
    const [s] = await consulta(
      sql`SELECT result FROM rh_employee_vaccines WHERE employee_id = ${eid} AND kind = 'sorologia'`,
    );
    expect(s!.result).toBe('nao_reagente');
  });
});

describe('Indicadores (PHP)', () => {
  const doc = (rota: string) => `index.php?m=documentos&url=${rota}`;

  it('fórmula com "1.000" é recusada ao salvar e nenhum indicador é criado (F6/F2)', async () => {
    await admin.get(doc('indicators/create'));
    const base = {
      name: `${P}infeccao`,
      type: 'monthly',
      goal_direction: 'lower_better',
      chart_type: 'line',
      var_code: ['casos', 'cvc_dia'],
      var_label: ['Casos', 'CVC-dia'],
      var_unit: ['', ''],
    };
    let r = await admin.postar(doc('indicators/store'), { ...base, formula: '(casos / cvc_dia) * 1.000' });
    expect(textos(r)).toEqual([
      "danger: Fórmula inválida: O número '1.000' parece ter separador de milhar; escreva sem separador (ex.: 1000).",
    ]);
    r = await admin.postar(doc('indicators/store'), { ...base, formula: 'round(casos / cvc_dia * 100,2)' });
    expect(textos(r)[0]).toMatch(
      /^danger: Fórmula inválida: Vírgula entre números dentro de função é ambígua/,
    );
    expect(await consulta(sql`SELECT id FROM doc_indicators WHERE name = ${`${P}infeccao`}`)).toEqual([]);
    r = await admin.postar(doc('indicators/store'), { ...base, formula: '(casos / cvc_dia) * 1000' });
    expect(textos(r)).toEqual(['success: Indicador criado com sucesso!']);
  });

  it('valor "12.500" é recusado com a dica; "1.250,5" é gravado como 1250,5 (F7)', async () => {
    const [{ id: ind }] = (await consulta(
      sql`SELECT id FROM doc_indicators WHERE name = ${`${P}infeccao`}`,
    )) as [{ id: number }];
    await admin.get(doc(`indicators/data?id=${ind}`));
    const lancar = (casos: string, cvc: string) =>
      admin.postar(doc('indicators/store_data'), {
        indicator_id: String(ind),
        reference_date: '2026-11-01',
        'var_values[casos]': casos,
        'var_values[cvc_dia]': cvc,
      });
    const r = await lancar('3', '12.500');
    expect(textos(r)[0]).toMatch(
      /^danger: Valor com ponto de milhar para: CVC-dia \(12\.500\)\. Escreva sem o ponto de milhar/,
    );
    expect(await consulta(sql`SELECT id FROM doc_indicator_data WHERE indicator_id = ${ind}`)).toEqual([]);
    expect(textos(await lancar('5', '1.250,5'))).toEqual(['success: Dados lançados com sucesso!']);
    const [d] = await consulta(sql`SELECT value FROM doc_indicator_data WHERE indicator_id = ${ind}`);
    expect(Number(d!.value)).toBeCloseTo((5 / 1250.5) * 1000, 4);
  });
});

describe('Permissões (PHP)', () => {
  /** Lê a ficha de permissões como o navegador a enviaria (caixas marcadas e campos ocultos). */
  function formularioDaFicha(html: string, id: number): Record<string, string | string[]> {
    const campos: Record<string, string | string[]> = { id: String(id) };
    for (const m of html.matchAll(
      /<input type="hidden" name="perms_mostradas\[([^\]]+)\]" value="([^"]*)">/g,
    )) {
      campos[`perms_mostradas[${m[1]}]`] = m[2]!;
    }
    for (const m of html.matchAll(/<input[^>]*name="perms\[([^\]]+)\]\[\]"[^>]*>/g)) {
      const chave = `perms[${m[1]}]`;
      const lista = (campos[chave] as string[] | undefined) ?? [];
      const valor = /value="([^"]*)"/.exec(m[0])?.[1] ?? '';
      if (valor === '' || /\bchecked\b/.test(m[0])) lista.push(valor);
      campos[chave] = lista;
    }
    return campos;
  }

  it('salvar a ficha de um membro de grupo sem mudar nada não grava negação no Meu espaço; desmarcar grava só a caixa desmarcada (PM1)', async () => {
    const db = amb.deps.banco.db;
    const g = await criarGrupo(db, `${P}grupo_meu`);
    await conceder(db, 'group', g, 'meu', ['agenda.view', 'agenda.manage']);
    const u = await criarUsuario(db, { username: `${P}membro`, senha: SENHA });
    await adicionarAoGrupo(db, g, u);
    const ficha = `index.php?m=admin&a=user_perms&id=${u}`;

    let pagina = (await admin.get(ficha)).corpo;
    let campos = formularioDaFicha(pagina, u);
    expect((campos['perms[meu]'] as string[]).filter((k) => k !== '').length).toBe(15);
    let r = await admin.postar('index.php?m=admin&a=user_perms_save', campos);
    expect(textos(r)).toEqual(['info: Nenhuma permissão foi alterada.']);
    expect(
      await consulta(
        sql`SELECT perm_key FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${u}`,
      ),
    ).toEqual([]);

    pagina = (await admin.get(ficha)).corpo;
    campos = formularioDaFicha(pagina, u);
    campos['perms[meu]'] = (campos['perms[meu]'] as string[]).filter((k) => k !== 'notas.view');
    r = await admin.postar('index.php?m=admin&a=user_perms_save', campos);
    expect(textos(r)[0]).toMatch(
      /^success: Permissões do usuário atualizadas: 0 concedida\(s\), 1 revogada\(s\)\./,
    );
    const linhas = await consulta(
      sql`SELECT module_slug, perm_key, allowed FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${u}`,
    );
    expect(linhas).toEqual([{ module_slug: 'meu', perm_key: 'notas.view', allowed: 0 }]);
  });

  it('administrador rebaixado perde a Administração na próxima tela, sem novo login (PM7)', async () => {
    const [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]);
    const id = await criarUsuario(amb.deps.banco.db, { username: `${P}admin2`, hash: hash!, admin: true });
    const outro = new ClientePhp(php.url);
    await outro.entrar(`${P}admin2`, SENHA);
    const antes = await outro.get('index.php?m=admin&a=users');
    expect(antes.status).toBe(200);
    await consulta(sql`UPDATE users SET is_admin = 0 WHERE id = ${id}`);
    const depois = await outro.get('index.php?m=admin&a=users');
    expect(depois.status).toBe(403);
    await consulta(sql`UPDATE users SET is_admin = 1 WHERE id = ${id}`);
    expect((await outro.get('index.php?m=admin&a=users')).status).toBe(200);
  });
});
