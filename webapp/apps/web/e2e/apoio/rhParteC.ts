/**
 * Dados e contas do e2e da parte (c) do RH (docs/porte-rh-parte-c.md §15):
 * setores, funcionários fictícios com conta vinculada (o portal do
 * funcionário), a comissão do canal de denúncias, um aniversariante do dia,
 * um desligado (a atribuição do onboarding não o lista, XR221) e os itens
 * gravados com um setor que foi desativado (XR210–XR212, decisão do dono de
 * 23/12/2026). Recriados a cada execução direto no banco do e2e, depois do
 * preparo da parte (a) (que apaga todos os funcionários e setores).
 *
 * Arquivo próprio desta parte (as contas não entram no contas.ts, que a
 * parte b também mexe). CPFs no padrão 000.000.0XX-XX com dígitos válidos;
 * e-mails @example.com. As denúncias do banco do e2e são apagadas inteiras
 * (o banco é só de teste): a lista da comissão mostra só as desta execução.
 */
import { expect, type Page } from '@playwright/test';
import { RH, expandir } from '@unificar/shared';
import type { abrirBanco } from './banco';
import { SENHA } from './contas';

type Pool = ReturnType<typeof abrirBanco>['pool'];

const funcionario = expandir('rh', RH.PRESETS_RH.funcionario.chaves);

/** As contas desta parte (a do RH completo é a `rhCompleto` do contas.ts). */
export const CONTAS_C = {
  /** Funcionária do setor de Comunicação, com o preset "Funcionário" (abre denúncia, lê comunicado, responde pesquisa). */
  func: { usuario: 'e2e_rhc_func', nome: 'Fernanda Portal (e2e c)', concessoes: funcionario },
  /** Funcionário de outro setor (fora do público dos itens do setor de Comunicação). */
  outro: { usuario: 'e2e_rhc_outro', nome: 'Otávio Outro Setor (e2e c)', concessoes: funcionario },
  /** A comissão de ética (preset "comissao", fora do preset "rh"). */
  comissao: {
    usuario: 'e2e_rhc_comissao',
    nome: 'Cecília Comissão (e2e c)',
    concessoes: expandir('rh', RH.PRESETS_RH.comissao.chaves),
  },
  /** Só lê as denúncias (complaints.view sem complaints.respond). */
  leitor: { usuario: 'e2e_rhc_leitor', nome: 'Lia Leitora (e2e c)', concessoes: ['complaints.view'] },
  /** Portal sem a chave de abrir denúncia. */
  semCanal: { usuario: 'e2e_rhc_semcanal', nome: 'Sérgio Sem Canal (e2e c)', concessoes: ['my.view'] },
} as const;
export type ContaC = keyof typeof CONTAS_C;

export const RHC_E2E = {
  departamentos: {
    comunicacao: 'Comunicação (e2e c)',
    outro: 'Outro setor (e2e c)',
    desativado: 'Setor desativado (e2e c)',
  },
  funcionarios: {
    func: { nome: 'Fernanda Portal (e2e c)', cpf: '000.000.020-54', email: 'fernanda.portal@example.com' },
    outro: { nome: 'Otávio Outro Setor (e2e c)', cpf: '000.000.021-35', email: 'otavio.outro@example.com' },
    aniversariante: { nome: 'Beatriz Aniversário (e2e c)', cpf: '000.000.022-16' },
    desligado: { nome: 'Davi Desligado (e2e c)', cpf: '000.000.023-05' },
  },
  /** Itens gravados com o setor que depois foi desativado (XR210–XR212). */
  comSetorDesativado: {
    comunicado: 'E2E c Comunicado do setor desativado',
    pesquisa: 'E2E c Pesquisa do setor desativado',
    vaga: 'E2E c Vaga do setor desativado',
  },
} as const;

const digitos = (cpf: string) => cpf.replace(/\D/g, '');

/** Os ids gravados pelo preparo (lidos de volta pelos testes que precisam). */
export async function idsRhC(pool: Pool): Promise<{
  departamentos: Record<keyof typeof RHC_E2E.departamentos, number>;
  funcionarios: Record<keyof typeof RHC_E2E.funcionarios, number>;
}> {
  const D = RHC_E2E.departamentos;
  const [deps] = (await pool.query('SELECT id, name FROM rh_departments WHERE name IN (?)', [
    Object.values(D),
  ])) as unknown as [{ id: number; name: string }[]];
  const dep = (n: string) => Number(deps.find((d) => d.name === n)?.id);
  const F = RHC_E2E.funcionarios;
  const [funcs] = (await pool.query('SELECT id, cpf FROM rh_employees WHERE cpf IN (?)', [
    Object.values(F).map((f) => digitos(f.cpf)),
  ])) as unknown as [{ id: number; cpf: string }[]];
  const func = (cpf: string) => Number(funcs.find((f) => f.cpf === digitos(cpf))?.id);
  return {
    departamentos: { comunicacao: dep(D.comunicacao), outro: dep(D.outro), desativado: dep(D.desativado) },
    funcionarios: {
      func: func(F.func.cpf),
      outro: func(F.outro.cpf),
      aniversariante: func(F.aniversariante.cpf),
      desligado: func(F.desligado.cpf),
    },
  };
}

export async function prepararRhParteC(pool: Pool): Promise<void> {
  const inserir = async (sql: string, valores: unknown[]): Promise<number> => {
    const [r] = (await pool.query(sql, valores)) as unknown as [{ insertId: number }];
    return r.insertId;
  };
  // Restos de execuções anteriores (as tabelas filhas vão por ON DELETE CASCADE).
  await pool.query('DELETE FROM rh_complaints');
  await pool.query("DELETE FROM rh_announcements WHERE title LIKE 'E2E c %'");
  await pool.query("DELETE FROM rh_surveys WHERE title LIKE 'E2E c %'");
  await pool.query("DELETE FROM rh_recruitment_jobs WHERE title LIKE 'E2E c %'");
  await pool.query("DELETE FROM rh_candidates WHERE email LIKE 'e2e.c.%@example.com'");
  await pool.query('DELETE FROM rh_public_submissions');
  await pool.query("DELETE FROM rh_onboarding_templates WHERE name LIKE 'E2E c %'");
  // O layout do cartaz volta ao padrão (o e2e de aniversariantes grava e troca de modo).
  await pool.query("DELETE FROM settings WHERE setting_key LIKE 'rh.birthdays.%'");
  await pool.query("DELETE FROM notifications WHERE module = 'rh' AND title LIKE '%E2E c %'");

  const hash = await (async () => {
    const [l] = (await pool.query("SELECT password_hash FROM users WHERE username = 'admin'")) as unknown as [
      { password_hash: string }[],
    ];
    return l[0]!.password_hash;
  })();
  const contas: Record<string, number> = {};
  for (const [chave, conta] of Object.entries(CONTAS_C)) {
    await pool.query(
      `INSERT INTO users (name, username, email, password_hash, is_admin, active, force_password_change)
       VALUES (?, ?, ?, ?, 0, 1, 0)
       ON DUPLICATE KEY UPDATE name = VALUES(name), password_hash = VALUES(password_hash),
         is_admin = 0, active = 1, force_password_change = 0, two_factor_enabled = 0`,
      [conta.nome, conta.usuario, `${conta.usuario}@e2e.invalid`, hash],
    );
    const [l] = (await pool.query('SELECT id FROM users WHERE username = ?', [conta.usuario])) as unknown as [
      { id: number }[],
    ];
    const id = l[0]!.id;
    contas[chave] = id;
    await pool.query("DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ?", [id]);
    await pool.query('DELETE FROM user_group_members WHERE user_id = ?', [id]);
    await pool.query('DELETE FROM rh_user_profile WHERE user_id = ?', [id]);
    await pool.query('DELETE FROM notifications WHERE user_id = ?', [id]);
    for (const chave of conta.concessoes) {
      await pool.query(
        `INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
         VALUES ('user', ?, 'rh', ?, 1)`,
        [id, chave],
      );
    }
  }
  await pool.query('DELETE FROM login_attempts WHERE identifier IN (?)', [
    Object.values(CONTAS_C).map((c) => c.usuario),
  ]);

  const D = RHC_E2E.departamentos;
  const dep = {
    comunicacao: await inserir('INSERT INTO rh_departments (name, active) VALUES (?, 1)', [D.comunicacao]),
    outro: await inserir('INSERT INTO rh_departments (name, active) VALUES (?, 1)', [D.outro]),
    desativado: await inserir('INSERT INTO rh_departments (name, active) VALUES (?, 0)', [D.desativado]),
  };
  const F = RHC_E2E.funcionarios;
  const novo = (
    f: { nome: string; cpf: string; email?: string },
    departamento: number,
    nascimento: string,
    situacao: 'ativo' | 'desligado' = 'ativo',
  ) =>
    inserir(
      `INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, department_id, admission_date,
         contract_type, status, termination_date)
       VALUES (?, ?, ?, 'O', ?, ?, '2021-02-01', 'CLT', ?, ?)`,
      [
        f.nome,
        digitos(f.cpf),
        nascimento,
        f.email ?? null,
        departamento,
        situacao,
        situacao === 'desligado' ? '2024-05-31' : null,
      ],
    );
  const hoje = new Date();
  const mesDia = `${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
  const func = await novo(F.func, dep.comunicacao, '1992-01-15');
  const outro = await novo(F.outro, dep.outro, '1989-07-07');
  // Nascido em 1990 no dia e no mês de hoje (29/02 vira 28/02 num ano não bissexto: não importa ao teste).
  await novo(F.aniversariante, dep.comunicacao, `1990-${mesDia === '02-29' ? '02-28' : mesDia}`);
  await novo(F.desligado, dep.comunicacao, '1980-03-03', 'desligado');
  await pool.query(
    'INSERT INTO rh_user_profile (user_id, employee_id, department_id) VALUES (?, ?, ?), (?, ?, ?)',
    [contas.func, func, dep.comunicacao, contas.outro, outro, dep.outro],
  );

  // XR210–XR212: um comunicado, uma pesquisa e uma vaga gravados com um setor que foi desativado depois.
  const S = RHC_E2E.comSetorDesativado;
  await pool.query(
    `INSERT INTO rh_announcements (title, body, body_html, type, department_id, show_in_portal, send_email,
       published_at, created_by)
     VALUES (?, 'Texto do comunicado do setor desativado.', '<p>Texto do comunicado do setor desativado.</p>',
       'informativo', ?, 1, 0, NOW(), NULL)`,
    [S.comunicado, dep.desativado],
  );
  const pesquisa = await inserir(
    `INSERT INTO rh_surveys (title, type, status, department_id, anonymous, show_in_portal, send_email)
     VALUES (?, 'pulse', 'rascunho', ?, 0, 1, 0)`,
    [S.pesquisa, dep.desativado],
  );
  await pool.query(
    `INSERT INTO rh_survey_questions (survey_id, question, type, required, sort_order)
     VALUES (?, 'Como foi a semana?', 'rating', 1, 1)`,
    [pesquisa],
  );
  const vaga = await inserir(
    "INSERT INTO rh_recruitment_jobs (title, description, department_id, status) VALUES (?, 'Vaga de teste.', ?, 'aberta')",
    [S.vaga, dep.desativado],
  );
  const etapas = ['Triagem', 'Entrevista RH', 'Teste Prático', 'Entrevista Final', 'Contratação'];
  for (const [i, nome] of etapas.entries()) {
    await pool.query('INSERT INTO rh_recruitment_steps (job_id, name, step_order) VALUES (?, ?, ?)', [
      vaga,
      nome,
      i + 1,
    ]);
  }
}

/** Login no app com uma conta desta parte (a tela de entrada, como a pessoa). */
export async function entrarC(page: Page, conta: ContaC): Promise<void> {
  await page.goto('/app/entrar');
  await page.getByLabel('CPF, e-mail ou usuário').fill(CONTAS_C[conta].usuario);
  await page.getByLabel('Senha').fill(SENHA);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/app\/?$/);
}
