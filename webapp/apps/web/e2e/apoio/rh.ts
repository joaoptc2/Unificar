/**
 * Dados do RH parte (a) para o e2e (docs/porte-rh.md §15): departamentos e
 * cargos (um de cada inativo, XR1), funcionários fictícios, um atestado com
 * CID (XR4), o histórico de salário e um vencimento, recriados a cada
 * execução direto no banco do e2e. CPFs no padrão 000.000.0XX-XX (dígitos
 * verificadores válidos) e e-mails @example.com.
 *
 * O banco é só de teste: funcionários, cargos e departamentos são apagados
 * aqui (as tabelas filhas vão por ON DELETE CASCADE), e as contas de
 * funcionário criadas pela tela (login = CPF) somem junto.
 *
 * Parte (b) (docs/porte-rh.md §21): férias (uma solicitada, uma planejada,
 * uma aprovada), uma escala da semana com modelo de turno, um compromisso
 * geral de hoje na agenda e, na vacinação, a 1ª dose de Hepatite B validada,
 * a 2ª enviada pelo funcionário (aguardando validação) e uma solicitação
 * automática em aberto. Os modelos de turno e o catálogo de vacinas são os
 * do banco (sql/modules/rh.sql); as vacinas criadas pelo e2e têm "(e2e)" no
 * nome e são apagadas aqui.
 */
import type { abrirBanco } from './banco';
import { CONTAS } from './contas';

type Pool = ReturnType<typeof abrirBanco>['pool'];

export const RH_E2E = {
  departamentos: {
    enfermagem: 'Enfermagem (e2e)',
    administrativo: 'Administrativo (e2e)',
    antigo: 'Setor antigo (e2e)',
  },
  cargos: { tecnico: 'Técnico de enfermagem (e2e)', extinto: 'Cargo extinto (e2e)' },
  funcionarios: {
    ana: { nome: 'Ana Exemplo (e2e)', cpf: '000.000.001-91', nascimento: '1990-05-10' },
    bruno: { nome: 'Bruno Antigo (e2e)', cpf: '000.000.002-72', nascimento: '1985-11-20' },
    carla: { nome: 'Carla Desligada (e2e)', cpf: '000.000.003-53', nascimento: '1979-02-28' },
    xavier: {
      nome: '<img src=x onerror=alert(1)> Xavier (e2e)',
      cpf: '000.000.004-34',
      nascimento: '1995-01-01',
    },
    davi: { nome: 'Davi Excluir (e2e)', cpf: '000.000.006-04', nascimento: '1988-08-08' },
    elisa: { nome: 'Elisa Anonimizar (e2e)', cpf: '000.000.007-87', nascimento: '1991-09-09' },
    fabio: { nome: 'Fábio Acesso (e2e)', cpf: '000.000.008-68', nascimento: '1993-03-03' },
    gil: { nome: 'Gil Envios (e2e)', cpf: '000.000.009-49', nascimento: '1987-12-12' },
  },
  /** Parte (b): o compromisso geral de hoje e o modelo de turno da escala semeada. */
  compromisso: 'Reunião de equipe (e2e)',
  modelo: '12x36 Dia',
  /** CPF livre para o cadastro feito pela tela. */
  cpfLivre: '000.000.005-15',
  atestado: { cid: 'J11.1', medico: 'Dra. Fictícia (e2e)', crm: '000000-SP', dias: 3 },
} as const;

const digitos = (cpf: string) => cpf.replace(/\D/g, '');

export async function prepararRh(pool: Pool): Promise<void> {
  const contas = Object.values(CONTAS).map((c) => c.usuario);
  // Contas de funcionário criadas pela tela: ligadas pelo perfil do RH ou com o login de um CPF fictício.
  await pool.query(
    `DELETE FROM users WHERE is_admin = 0 AND username NOT IN (?) AND (
       id IN (SELECT user_id FROM rh_user_profile WHERE user_id IS NOT NULL AND employee_id IS NOT NULL)
       OR username REGEXP '^0000000[0-9]{4}$')`,
    [['admin', ...contas]],
  );
  // Parte (b): o compromisso geral (sem funcionário) não cai pelo CASCADE.
  await pool.query('DELETE FROM rh_schedules');
  await pool.query('DELETE FROM rh_employees');
  await pool.query("DELETE FROM rh_vaccines WHERE name LIKE '%(e2e)%'");
  await pool.query('DELETE FROM rh_job_positions');
  await pool.query('DELETE FROM rh_departments');
  await pool.query("DELETE FROM rh_training_catalog WHERE title LIKE 'E2E %'");

  const inserir = async (sql: string, valores: unknown[]): Promise<number> => {
    const [r] = (await pool.query(sql, valores)) as unknown as [{ insertId: number }];
    return r.insertId;
  };
  const D = RH_E2E.departamentos;
  const dep = {
    enfermagem: await inserir('INSERT INTO rh_departments (name, active) VALUES (?, 1)', [D.enfermagem]),
    administrativo: await inserir('INSERT INTO rh_departments (name, active) VALUES (?, 1)', [
      D.administrativo,
    ]),
    antigo: await inserir('INSERT INTO rh_departments (name, active) VALUES (?, 0)', [D.antigo]),
  };
  const cargo = {
    tecnico: await inserir('INSERT INTO rh_job_positions (title, department_id, active) VALUES (?, ?, 1)', [
      RH_E2E.cargos.tecnico,
      dep.enfermagem,
    ]),
    extinto: await inserir('INSERT INTO rh_job_positions (title, department_id, active) VALUES (?, ?, 0)', [
      RH_E2E.cargos.extinto,
      dep.antigo,
    ]),
  };

  const F = RH_E2E.funcionarios;
  const funcionario = (
    f: { nome: string; cpf: string; nascimento: string },
    extra: {
      genero: 'M' | 'F' | 'O';
      departamento: number;
      cargo: number | null;
      contrato: string;
      situacao: 'ativo' | 'afastado' | 'desligado';
      email?: string;
      desligamento?: string;
      afastamento?: string;
      notas?: string;
    },
  ) =>
    inserir(
      `INSERT INTO rh_employees (full_name, cpf, birth_date, gender, phone, email, address_city, address_state,
         department_id, job_position_id, admission_date, contract_type, status, termination_date, leave_date, notes,
         aso_admissional_date, aso_next_date)
       VALUES (?, ?, ?, ?, '(11) 90000-0000', ?, 'Cidade Fictícia', 'SP', ?, ?, '2020-03-01', ?, ?, ?, ?, ?,
         '2020-02-20', DATE_ADD(CURDATE(), INTERVAL 200 DAY))`,
      [
        f.nome,
        digitos(f.cpf),
        f.nascimento,
        extra.genero,
        extra.email ?? null,
        extra.departamento,
        extra.cargo,
        extra.contrato,
        extra.situacao,
        extra.desligamento ?? null,
        extra.afastamento ?? null,
        extra.notas ?? null,
      ],
    );
  const comum = {
    departamento: dep.enfermagem,
    cargo: cargo.tecnico,
    contrato: 'CLT',
    situacao: 'ativo',
  } as const;
  const ana = await funcionario(F.ana, {
    ...comum,
    genero: 'F',
    email: 'ana.exemplo@example.com',
    notas: 'Primeira linha da observação.\nSegunda linha da observação.',
  });
  await funcionario(F.bruno, {
    genero: 'M',
    departamento: dep.antigo,
    cargo: cargo.extinto,
    contrato: 'PJ',
    situacao: 'afastado',
    afastamento: '2024-01-10',
  });
  await funcionario(F.carla, {
    genero: 'F',
    departamento: dep.administrativo,
    cargo: null,
    contrato: 'Temporario',
    situacao: 'desligado',
    desligamento: '2023-12-31',
  });
  await funcionario(F.xavier, { ...comum, genero: 'M', departamento: dep.administrativo, cargo: null });
  await funcionario(F.davi, { ...comum, genero: 'M' });
  // A anonimização (LGPD) é só para quem já foi desligado (como no PHP).
  await funcionario(F.elisa, {
    ...comum,
    genero: 'F',
    email: 'elisa.anonimizar@example.com',
    situacao: 'desligado',
    desligamento: '2024-06-30',
  });
  const fabio = await funcionario(F.fabio, { ...comum, genero: 'M' });
  const gil = await funcionario(F.gil, { ...comum, genero: 'O' });

  const A = RH_E2E.atestado;
  await pool.query(
    `INSERT INTO rh_medical_certificates (employee_id, issue_date, days, cid, doctor_name, doctor_crm)
     VALUES (?, DATE_SUB(CURDATE(), INTERVAL 10 DAY), ?, ?, ?, ?)`,
    [ana, A.dias, A.cid, A.medico, A.crm],
  );
  await pool.query(
    `INSERT INTO rh_salary_history (employee_id, salary, reason, effective_date)
     VALUES (?, 2500.00, 'Admissão', '2020-03-01'), (?, 2750.00, 'Reajuste anual', '2023-01-01')`,
    [ana, ana],
  );
  await pool.query(
    `INSERT INTO rh_expirations (employee_id, type, title, issue_date, expiry_date, status, alert_days)
     VALUES (?, 'aso_periodico', 'ASO periódico (e2e)', '2024-01-01', DATE_ADD(CURDATE(), INTERVAL 20 DAY),
       'proximo_vencimento', 30)`,
    [ana],
  );

  // ── Parte (b) ──────────────────────────────────────────────────────────
  await pool.query(
    `INSERT INTO rh_vacations (employee_id, period_start, period_end, start_date, end_date, days, status)
     VALUES (?, '2029-01-01', '2029-12-31', '2030-01-07', '2030-01-16', 10, 'solicitada'),
            (?, '2029-01-01', '2029-12-31', '2030-02-04', '2030-02-13', 10, 'planejada'),
            (?, '2029-01-01', '2029-12-31', '2030-03-04', '2030-03-13', 10, 'aprovada')`,
    [ana, fabio, gil],
  );
  await pool.query(
    `INSERT INTO rh_shifts (employee_id, department_id, template_id, shift_date, start_time, end_time, type, status)
     SELECT ?, ?, id, CURDATE(), '07:00:00', '19:00:00', 'regular', 'agendado'
       FROM rh_shift_templates WHERE name = ? ORDER BY id LIMIT 1`,
    [ana, dep.enfermagem, RH_E2E.modelo],
  );
  await pool.query(
    `INSERT INTO rh_schedules (employee_id, title, description, event_date, event_time, end_time, event_type, color)
     VALUES (NULL, ?, 'Pauta da reunião (e2e)', CURDATE(), '09:00:00', '10:00:00', 'reuniao', '#198754')`,
    [RH_E2E.compromisso],
  );
  await pool.query(
    `INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, verified,
       submitted_by_employee)
     SELECT ?, id, 'dose', 1, '2024-01-10', 1, 0 FROM rh_vaccines WHERE \`key\` = 'hepatite_b'
     UNION ALL
     SELECT ?, id, 'dose', 2, '2024-02-15', 0, 1 FROM rh_vaccines WHERE \`key\` = 'hepatite_b'`,
    [ana, ana],
  );
  await pool.query(
    `INSERT INTO rh_vaccine_requests (employee_id, vaccine_id, kind, status)
     SELECT ?, id, 'pendente', 'aberta' FROM rh_vaccines WHERE \`key\` = 'triplice_viral'`,
    [gil],
  );
}
