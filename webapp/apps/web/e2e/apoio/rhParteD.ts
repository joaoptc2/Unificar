/**
 * Dados do RH parte (d) para o e2e (docs/porte-rh-parte-d.md §15): a
 * funcionária com conta vinculada (Minha Área), os pontos e um elogio dela,
 * o catálogo de brindes (um ativo com estoque, um caro demais, um inativo),
 * um resgate pendente e uma solicitação aberta pela Ana — recriados a cada
 * execução direto no banco do e2e, depois do prepararRh (que apaga os
 * funcionários; solicitações, pontos e resgates vão junto, ON DELETE
 * CASCADE). Os brindes não caem pelo CASCADE (o resgate os prende,
 * RESTRICT): saem aqui, resgates primeiro. CPF no padrão 000.000.0XX-XX
 * (dígitos verificadores válidos) e e-mail @example.com.
 */
import { execFileSync } from 'node:child_process';
import type { abrirBanco } from './banco';
import { CONTAS } from './contas';
import { RH_E2E } from './rh';

type Pool = ReturnType<typeof abrirBanco>['pool'];

export const RH_D_E2E = {
  // CPF fora da faixa 000.000.010-00..029-99 que o rh-revisao1 (carga1-01) semeia aos
  // milhares: o pnpm test depois do e2e no mesmo banco não colide com esta linha.
  funcionaria: { nome: 'Helena Portal (e2e)', cpf: '000.000.041-89', nascimento: '1992-04-04' },
  pontos: [
    { pontos: 100, motivo: 'Destaque do mês (e2e)', categoria: 'destaque' },
    { pontos: 20, motivo: 'Pontualidade (e2e)', categoria: 'assiduidade' },
  ],
  elogio: { mensagem: 'Atendimento muito cuidadoso (e2e)', de: 'Equipe da UTI (e2e)' },
  brindes: {
    caneca: { nome: 'Caneca térmica (e2e)', custo: 50, estoque: 5 },
    mochila: { nome: 'Mochila executiva (e2e)', custo: 500, estoque: null },
    antigo: { nome: 'Brinde antigo (e2e)', custo: 10, estoque: 3 },
  },
  /** A solicitação aberta pela Ana (o RH responde pela tela). */
  solicitacao: { assunto: 'Declaração de vínculo (e2e)', corpo: 'Preciso para o banco (e2e).' },
} as const;

const digitos = (cpf: string) => cpf.replace(/\D/g, '');

/**
 * Esquece o painel do RH guardado pela API no Redis (DR308: 300 s por bloco,
 * rh:painel:*). O banco é recriado a cada execução direto no SQL, sem passar
 * pelas gravações que o invalidam (RHD43); sem isto uma execução logo depois
 * da outra veria as contagens da anterior. Só as chaves do prefixo deste e2e.
 */
export function esquecerPainelDoRh(): void {
  const prefixo = process.env.E2E_REDIS_PREFIX;
  if (!prefixo) throw new Error('E2E_REDIS_PREFIX ausente: o playwright.config.ts o define.');
  const cli = process.env.REDIS_CLI ?? 'redis-cli';
  const url = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379';
  const chaves = execFileSync(cli, ['-u', url, '--scan', '--pattern', `${prefixo}rh:painel:*`], {
    encoding: 'utf8',
  })
    .split('\n')
    .map((c) => c.trim())
    .filter(Boolean);
  if (chaves.length > 0) execFileSync(cli, ['-u', url, 'DEL', ...chaves]);
}

export async function prepararRhParteD(pool: Pool): Promise<void> {
  esquecerPainelDoRh();
  await pool.query('DELETE FROM rh_reward_redemptions');
  await pool.query('DELETE FROM rh_rewards');
  await pool.query('DELETE FROM rh_requests');

  const umId = async (sql: string, valores: unknown[]): Promise<number> => {
    const [l] = (await pool.query(sql, valores)) as unknown as [{ id: number }[]];
    const id = l[0]?.id;
    if (!id) throw new Error('registro do e2e da parte (d) não encontrado');
    return Number(id);
  };
  const inserir = async (sql: string, valores: unknown[]): Promise<number> => {
    const [r] = (await pool.query(sql, valores)) as unknown as [{ insertId: number }];
    return r.insertId;
  };

  const departamento = await umId('SELECT id FROM rh_departments WHERE name = ?', [
    RH_E2E.departamentos.enfermagem,
  ]);
  const cargo = await umId('SELECT id FROM rh_job_positions WHERE title = ?', [RH_E2E.cargos.tecnico]);
  const F = RH_D_E2E.funcionaria;
  const helena = await inserir(
    `INSERT INTO rh_employees (full_name, cpf, birth_date, gender, email, department_id, job_position_id,
       admission_date, contract_type, status)
     VALUES (?, ?, ?, 'F', 'helena.portal@example.com', ?, ?, '2021-06-01', 'CLT', 'ativo')`,
    [F.nome, digitos(F.cpf), F.nascimento, departamento, cargo],
  );
  const usuario = await umId('SELECT id FROM users WHERE username = ?', [CONTAS.rhFuncionaria.usuario]);
  // A conta sem vínculo nunca fica ligada a uma ficha (o perfil sai se uma execução anterior o deixou).
  await pool.query(
    'DELETE FROM rh_user_profile WHERE user_id IN (SELECT id FROM users WHERE username IN (?, ?))',
    [CONTAS.rhFuncionaria.usuario, CONTAS.rhSemVinculo.usuario],
  );
  await pool.query('INSERT INTO rh_user_profile (user_id, employee_id, department_id) VALUES (?, ?, ?)', [
    usuario,
    helena,
    departamento,
  ]);

  for (const p of RH_D_E2E.pontos) {
    await pool.query(
      'INSERT INTO rh_employee_scores (employee_id, points, reason, category) VALUES (?, ?, ?, ?)',
      [helena, p.pontos, p.motivo, p.categoria],
    );
  }
  await pool.query(
    'INSERT INTO rh_employee_compliments (employee_id, message, compliment_from) VALUES (?, ?, ?)',
    [helena, RH_D_E2E.elogio.mensagem, RH_D_E2E.elogio.de],
  );

  const B = RH_D_E2E.brindes;
  const caneca = await inserir(
    'INSERT INTO rh_rewards (name, description, points_cost, stock, active) VALUES (?, ?, ?, ?, 1)',
    [B.caneca.nome, 'Mantém o café quente no plantão.', B.caneca.custo, B.caneca.estoque],
  );
  await pool.query(
    'INSERT INTO rh_rewards (name, description, points_cost, stock, active) VALUES (?, ?, ?, ?, 1)',
    [B.mochila.nome, null, B.mochila.custo, B.mochila.estoque],
  );
  await pool.query(
    'INSERT INTO rh_rewards (name, description, points_cost, stock, active) VALUES (?, ?, ?, ?, 0)',
    [B.antigo.nome, null, B.antigo.custo, B.antigo.estoque],
  );

  // A Ana: pontos, um resgate pendente da caneca e uma solicitação aberta.
  const ana = await umId('SELECT id FROM rh_employees WHERE full_name = ?', [RH_E2E.funcionarios.ana.nome]);
  await pool.query(
    "INSERT INTO rh_employee_scores (employee_id, points, reason, category) VALUES (?, 80, 'Projeto de qualidade (e2e)', 'projeto')",
    [ana],
  );
  await pool.query(
    "INSERT INTO rh_reward_redemptions (reward_id, employee_id, points_spent, status) VALUES (?, ?, ?, 'pendente')",
    [caneca, ana, B.caneca.custo],
  );
  await pool.query(
    "INSERT INTO rh_requests (employee_id, type, subject, body, status) VALUES (?, 'declaracao', ?, ?, 'pendente')",
    [ana, RH_D_E2E.solicitacao.assunto, RH_D_E2E.solicitacao.corpo],
  );
}
