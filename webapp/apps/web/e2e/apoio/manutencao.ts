/**
 * Dados do módulo Manutenção para o e2e (docs/porte-manutencao.md §7.4) — o
 * que o scripts/ambiente-testes.php semeia para o roteiro
 * (docs/roteiro-de-testes/manutencao.md), recriado a cada execução direto no
 * banco do e2e: os quatro setores e as quatro categorias do roteiro, os
 * equipamentos (um em manutenção, para o PDM1, e um sem código, para o
 * "Gerar código"), as duas peças do MAN-09 (FLT-01 com 12 e FUS-10 com 3),
 * as OS de exemplo, dois locais com QR (um desativado) e uma notificação do
 * módulo com o link no formato antigo.
 *
 * Tudo fictício. As tabelas man_* do banco do e2e são esvaziadas aqui (o
 * banco é só de teste): o que um e2e anterior criou some na execução
 * seguinte. As notificações do módulo vão junto.
 */
import { Manutencao } from '@unificar/shared';
import type { abrirBanco } from './banco';
import { CONTAS } from './contas';

type Pool = ReturnType<typeof abrirBanco>['pool'];

/** Os nomes do que é semeado (os testes acham os ids por eles). */
export const MAN = {
  setores: ['UTI', 'Centro Cirúrgico', 'Enfermaria 2º andar', 'Casa de máquinas'] as const,
  setorInativo: 'Setor desativado (e2e)',
  categorias: ['Monitor multiparamétrico', 'Bomba de infusão', 'Ar-condicionado', 'Gerador'] as const,
  equipamentos: {
    monitor: 'Monitor multiparamétrico leito 1',
    bomba: 'Bomba de infusão 07',
    ar: 'Ar-condicionado sala cirúrgica 1',
    gerador: 'Gerador principal',
    enfermaria: 'Monitor multiparamétrico enfermaria',
    ventilador: 'Ventilador pulmonar em manutenção (e2e)',
    semCodigo: 'Desfibrilador sem código (e2e)',
  },
  pecas: { filtro: 'Filtro de ar G4', fusivel: 'Fusível 10A' },
  os: {
    emAndamento: 'Troca de filtro (e2e)',
    pdm1: 'Ventilador parado (e2e)',
    dia31: 'Chamado de teste (aberto em 31/10)',
    preventiva: 'Preventiva concluída (e2e)',
    rastreio: 'Vazamento no teto (e2e)',
    excluir: 'OS para excluir com peça (e2e)',
  },
  locais: { ativo: 'Sala de espera (e2e)', inativo: 'Depósito desativado (e2e)' },
  notificacao: 'OS atribuída a você (e2e)',
  // Parte (b) (docs/porte-manutencao.md §18): planos, calibrações, técnicos,
  // checklists e execuções de limpeza, rotas e inspeções.
  planos: {
    atrasado: 'Plano atrasado (e2e)',
    futuro: 'Plano futuro (e2e)',
    corrida: 'Plano para gerar OS (e2e)',
    excluir: 'Plano para excluir (e2e)',
    comprido: 'Plano com o título bem comprido para cortar no calendário em vinte e cinco colunas (e2e)',
  },
  tecnicos: { um: 'Técnico Fictício Um (e2e)', dois: 'Técnica Fictícia Dois (e2e)' },
  checklists: { uti: 'Checklist UTI (e2e)', inativo: 'Checklist do setor desativado (e2e)' },
  itensUti: ['Recolher o lixo', 'Limpar as superfícies', 'Trocar a roupa de cama'],
  rotas: {
    ronda: 'Ronda noturna (e2e)',
    comInspecoes: 'Rota com inspeções (e2e)',
    inativa: 'Rota inativa (e2e)',
  },
  locaisRonda: ['Recepção principal', 'Corredor da UTI', 'Almoxarifado'],
} as const;

/** A data de daqui a `dias` dias ('AAAA-MM-DD', São Paulo; negativo = atrás). */
export function diaDaqui(dias: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(
    new Date(Date.now() + dias * 86_400_000),
  );
}

/** Tokens públicos fixos (só [a-f0-9], como o PHP grava). */
export const TOKENS = {
  local: 'e2e0a1b2c3d4e5f60718293a4b5c6d7e',
  localInativo: 'e2e0ffffffffffffffffffffffffff01',
  rastreio: 'e2e0aaaabbbbccccddddeeeeffff0001',
} as const;

/** Os códigos de 12 dígitos dos equipamentos (Luhn, como o PHP gera). */
export const CODIGOS = {
  monitor: Manutencao.comDigitoVerificador('73992127788'),
  bomba: Manutencao.comDigitoVerificador('31092779894'),
  ar: Manutencao.comDigitoVerificador('28188815992'),
  gerador: Manutencao.comDigitoVerificador('14115522666'),
  enfermaria: Manutencao.comDigitoVerificador('70134615486'),
  ventilador: Manutencao.comDigitoVerificador('55500012340'),
} as const;

/** A data de hoje em São Paulo ('AAAA-MM-DD'). */
function hoje(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

/** As tabelas man_* na ordem em que podem ser esvaziadas. */
const TABELAS = [
  'man_os_history',
  'man_os_parts',
  'man_os_attachments',
  'man_os_checklists',
  'man_stock_movements',
  'man_cleaning_executions',
  'man_cleaning_schedules',
  'man_inspection_executions',
  'man_inspection_routes',
  'man_equipment_calibrations',
  'man_maintenance_plans',
  'man_service_orders',
  'man_qr_locations',
  'man_technicians',
  'man_parts',
  'man_equipment',
  'man_equipment_categories',
  'man_sectors',
];

async function idDe(pool: Pool, sql: string, valor: string | number): Promise<number> {
  const [linhas] = (await pool.query(sql, [valor])) as unknown as [{ id: number }[]];
  const id = linhas[0]?.id;
  if (!id) throw new Error(`Nada encontrado para ${JSON.stringify(valor)} (${sql}).`);
  return Number(id);
}

export const idDoEquipamento = (pool: Pool, nome: string) =>
  idDe(pool, 'SELECT id FROM man_equipment WHERE name = ? ORDER BY id DESC LIMIT 1', nome);
export const idDaOs = (pool: Pool, titulo: string) =>
  idDe(pool, 'SELECT id FROM man_service_orders WHERE title = ? ORDER BY id DESC LIMIT 1', titulo);
export const idDoUsuario = (pool: Pool, usuario: string) =>
  idDe(pool, 'SELECT id FROM users WHERE username = ?', usuario);

export async function prepararManutencao(pool: Pool): Promise<void> {
  const conexao = await pool.getConnection();
  try {
    await conexao.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const t of TABELAS) await conexao.query(`DELETE FROM ${t}`);
    await conexao.query('SET FOREIGN_KEY_CHECKS = 1');
  } finally {
    conexao.release();
  }
  await pool.query("DELETE FROM notifications WHERE module = 'manutencao'");
  await pool.query("UPDATE modules SET active = 1 WHERE slug = 'manutencao'");

  const [hosp] = (await pool.query('SELECT id FROM man_hospitals ORDER BY id LIMIT 1')) as unknown as [
    { id: number }[],
  ];
  let unidade = hosp[0]?.id;
  if (!unidade) {
    const [r] = (await pool.query(
      "INSERT INTO man_hospitals (name) VALUES ('Unidade Principal')",
    )) as unknown as [{ insertId: number }];
    unidade = r.insertId;
  }
  const tecnico = await idDoUsuario(pool, CONTAS.manTecnico.usuario);

  const setor: Record<string, number> = {};
  for (const nome of MAN.setores) {
    const [r] = (await pool.query(
      "INSERT INTO man_sectors (hospital_id, name, description, status) VALUES (?, ?, 'Setor fictício', 'active')",
      [unidade, nome],
    )) as unknown as [{ insertId: number }];
    setor[nome] = r.insertId;
  }
  await pool.query(
    "INSERT INTO man_sectors (hospital_id, name, description, status) VALUES (?, ?, 'Setor fictício', 'inactive')",
    [unidade, MAN.setorInativo],
  );
  const categoria: Record<string, number> = {};
  for (const nome of MAN.categorias) {
    const [r] = (await pool.query(
      "INSERT INTO man_equipment_categories (hospital_id, name, description) VALUES (?, ?, 'Categoria fictícia')",
      [unidade, nome],
    )) as unknown as [{ insertId: number }];
    categoria[nome] = r.insertId;
  }

  const E = MAN.equipamentos;
  const equipamentos: [string, string, string, string | null, string, string, string | null][] = [
    // nome, setor, categoria, código, criticidade, status, patrimonial
    [E.monitor, 'UTI', 'Monitor multiparamétrico', CODIGOS.monitor, 'high', 'active', 'MON-01'],
    [E.bomba, 'UTI', 'Bomba de infusão', CODIGOS.bomba, 'critical', 'active', 'BIN-07'],
    [E.ar, 'Centro Cirúrgico', 'Ar-condicionado', CODIGOS.ar, 'high', 'active', 'AC-CC1'],
    [E.gerador, 'Casa de máquinas', 'Gerador', CODIGOS.gerador, 'critical', 'active', 'GER-01'],
    [
      E.enfermaria,
      'Enfermaria 2º andar',
      'Monitor multiparamétrico',
      CODIGOS.enfermaria,
      'medium',
      'active',
      'MON-12',
    ],
    [
      E.ventilador,
      'UTI',
      'Monitor multiparamétrico',
      CODIGOS.ventilador,
      'critical',
      'maintenance',
      'VEN-03',
    ],
    [E.semCodigo, 'Centro Cirúrgico', 'Monitor multiparamétrico', null, 'medium', 'active', 'DES-09'],
  ];
  const equipamento: Record<string, number> = {};
  for (const [nome, s, c, codigo, crit, status, patrimonial] of equipamentos) {
    const [r] = (await pool.query(
      `INSERT INTO man_equipment (hospital_id, sector_id, category_id, code, asset_code, name, manufacturer, model,
         serial_number, acquisition_date, installation_date, useful_life_years, criticality, status, description, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'Fabricante fictício', 'Modelo X', ?, '2020-01-31', '2020-02-29', 10, ?, ?,
         'Equipamento fictício do e2e', NOW() - INTERVAL 30 DAY)`,
      [unidade, setor[s], categoria[c], patrimonial, codigo, nome, `SN-E2E-${patrimonial}`, crit, status],
    )) as unknown as [{ insertId: number }];
    equipamento[nome] = r.insertId;
  }

  await pool.query(
    `INSERT INTO man_parts (hospital_id, code, name, unit, quantity, min_quantity, unit_cost, status)
     VALUES (?, 'FLT-01', ?, 'un', 12, 2, 35.50, 'active'), (?, 'FUS-10', ?, 'un', 3, 10, 2.50, 'active')`,
    [unidade, MAN.pecas.filtro, unidade, MAN.pecas.fusivel],
  );

  const data = hoje();
  const O = MAN.os;
  const ordens: [string, string, string, string, number | null, number | null, string | null, string][] = [
    // título, tipo, prioridade, status, equipamento, responsável, token de rastreio, número
    [
      O.emAndamento,
      'corrective',
      'medium',
      'in_progress',
      equipamento[E.monitor]!,
      tecnico,
      null,
      'OS-E2E-0001',
    ],
    [
      O.pdm1,
      'corrective',
      'critical',
      'in_progress',
      equipamento[E.ventilador]!,
      tecnico,
      null,
      'OS-E2E-0002',
    ],
    [O.dia31, 'corrective', 'low', 'completed', equipamento[E.ar]!, tecnico, null, 'OS-E2E-0003'],
    [O.preventiva, 'preventive', 'high', 'completed', equipamento[E.gerador]!, tecnico, null, 'OS-E2E-0004'],
    [
      O.rastreio,
      'corrective',
      'medium',
      'open',
      equipamento[E.enfermaria]!,
      tecnico,
      TOKENS.rastreio,
      'OS-E2E-0005',
    ],
    [O.excluir, 'corrective', 'low', 'open', null, null, null, 'OS-E2E-0006'],
  ];
  for (const [titulo, tipo, prioridade, status, eq, resp, rastreio, numero] of ordens) {
    const [r] = (await pool.query(
      `INSERT INTO man_service_orders (hospital_id, equipment_id, os_number, type, priority, status, title, description,
         assigned_to, created_by, scheduled_date, completed_at, cost, tracking_token, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Defeito fictício do e2e.', ?, ?, ?, ?, ?, ?, NOW() - INTERVAL 1 DAY)`,
      [
        unidade,
        eq,
        numero,
        tipo,
        prioridade,
        status,
        titulo,
        resp,
        tecnico,
        data,
        status === 'completed' ? `${data} 10:00:00` : null,
        status === 'completed' ? 150 : null,
        rastreio,
      ],
    )) as unknown as [{ insertId: number }];
    await pool.query(
      `INSERT INTO man_os_history (os_id, user_id, user_name, action, details, created_at)
       VALUES (?, ?, ?, 'created', 'OS de teste', NOW() - INTERVAL 1 DAY)`,
      [r.insertId, tecnico, CONTAS.manTecnico.nome],
    );
  }

  await pool.query(
    `INSERT INTO man_qr_locations (hospital_id, sector_id, name, description, token, status)
     VALUES (?, ?, ?, 'Local fictício', ?, 'active'), (?, ?, ?, 'Local fictício', ?, 'inactive')`,
    [
      unidade,
      setor['UTI'],
      MAN.locais.ativo,
      TOKENS.local,
      unidade,
      setor['Casa de máquinas'],
      MAN.locais.inativo,
      TOKENS.localInativo,
    ],
  );

  await semearParteB(pool, unidade, equipamento, setor, tecnico);

  // A notificação do módulo como o PHP grava (link relativo no formato antigo).
  const gestor = await idDoUsuario(pool, CONTAS.manGestor.usuario);
  const pdm1 = await idDaOs(pool, O.pdm1);
  await pool.query(
    `INSERT INTO notifications (user_id, module, type, title, message, link, created_at)
     VALUES (?, 'manutencao', 'warning', ?, 'Uma OS fictícia do e2e.', ?, NOW())`,
    [gestor, MAN.notificacao, `index.php?m=manutencao&page=service-orders&action=edit&id=${pdm1}`],
  );
}

/**
 * Parte (b): o que as telas novas leem e gravam, como o PHP grava (os itens e
 * os locais em JSON com `JSON_UNESCAPED_UNICODE`; a execução de limpeza no
 * formato do PHP, só as marcações por posição, para o detalhe mostrar "itens
 * conforme o checklist de hoje", DM109).
 */
async function semearParteB(
  pool: Pool,
  unidade: number,
  equipamento: Record<string, number>,
  setor: Record<string, number>,
  usuario: number,
): Promise<void> {
  const E = MAN.equipamentos;
  const P = MAN.planos;
  const planos: [string, number, string, string][] = [
    [P.atrasado, equipamento[E.gerador]!, diaDaqui(-10), 'monthly'],
    [P.futuro, equipamento[E.ar]!, diaDaqui(20), 'quarterly'],
    [P.corrida, equipamento[E.bomba]!, diaDaqui(5), 'monthly'],
    [P.excluir, equipamento[E.enfermaria]!, diaDaqui(40), 'annual'],
    [P.comprido, equipamento[E.monitor]!, diaDaqui(1), 'weekly'],
  ];
  for (const [titulo, eq, proxima, freq] of planos) {
    await pool.query(
      `INSERT INTO man_maintenance_plans (hospital_id, equipment_id, title, description, frequency, next_date, status)
       VALUES (?, ?, ?, 'Plano fictício do e2e', ?, ?, 'active')`,
      [unidade, eq, titulo, freq, proxima],
    );
  }
  const calibracoes: [number, string, string, string][] = [
    [equipamento[E.monitor]!, diaDaqui(-380), diaDaqui(-20), 'conforme'],
    [equipamento[E.bomba]!, diaDaqui(-355), diaDaqui(10), 'conforme_com_ressalvas'],
    [equipamento[E.ar]!, diaDaqui(-30), diaDaqui(200), 'nao_conforme'],
  ];
  for (const [eq, data, proxima, resultado] of calibracoes) {
    await pool.query(
      `INSERT INTO man_equipment_calibrations (hospital_id, equipment_id, calibration_date, next_date,
         responsible_body, responsible_person, result, cost, observations, created_by)
       VALUES (?, ?, ?, ?, 'Laboratório Fictício', 'Responsável Fictício', ?, 350.00, 'Calibração fictícia', ?)`,
      [unidade, eq, data, proxima, resultado, usuario],
    );
  }
  const T = MAN.tecnicos;
  await pool.query(
    `INSERT INTO man_technicians (hospital_id, name, specialty, phone, email, crea, status)
     VALUES (?, ?, 'Eletromecânica', '(00) 0000-0001', 'tecnico.um@example.com', NULL, 'available'),
            (?, ?, NULL, NULL, NULL, 'CREA-0000', 'busy')`,
    [unidade, T.um, unidade, T.dois],
  );
  const [inativo] = (await pool.query('SELECT id FROM man_sectors WHERE name = ? AND hospital_id = ?', [
    MAN.setorInativo,
    unidade,
  ])) as unknown as [{ id: number }[]];
  const json = (l: readonly string[]) => Manutencao.jsonComoPhp(l);
  const C = MAN.checklists;
  const [chk] = (await pool.query(
    `INSERT INTO man_cleaning_schedules (hospital_id, sector_id, title, type, frequency, checklist_items, instructions, status)
     VALUES (?, ?, ?, 'concurrent', 'daily', ?, 'Usar EPI.\nSeguir o POP.', 'active')`,
    [unidade, setor['UTI'], C.uti, json(MAN.itensUti)],
  )) as unknown as [{ insertId: number }];
  await pool.query(
    `INSERT INTO man_cleaning_schedules (hospital_id, sector_id, title, type, frequency, checklist_items, status)
     VALUES (?, ?, ?, 'terminal', 'on_demand', ?, 'active')`,
    [unidade, inativo[0]?.id ?? null, C.inativo, json(['Desinfetar o colchão', 'Limpar o banheiro'])],
  );
  await pool.query(
    `INSERT INTO man_cleaning_executions (hospital_id, schedule_id, sector_id, type, executed_by_user, executed_by_name,
       checked_items, compliance_pct, observation, executed_at)
     VALUES (?, ?, ?, 'concurrent', ?, 'Pessoa Fictícia (e2e)', '[1,0,1]', 67, 'Faltou roupa de cama.', NOW() - INTERVAL 2 DAY)`,
    [unidade, chk.insertId, setor['UTI'], usuario],
  );
  const R = MAN.rotas;
  await pool.query(
    `INSERT INTO man_inspection_routes (hospital_id, title, description, locations, status)
     VALUES (?, ?, 'Conferir portas e extintores.', ?, 'active'), (?, ?, NULL, ?, 'active'), (?, ?, NULL, ?, 'inactive')`,
    [
      unidade,
      R.ronda,
      json(MAN.locaisRonda),
      unidade,
      R.comInspecoes,
      json(['Casa de máquinas', 'Telhado']),
      unidade,
      R.inativa,
      json(['Garagem']),
    ],
  );
  const [comInsp] = (await pool.query('SELECT id FROM man_inspection_routes WHERE title = ?', [
    R.comInspecoes,
  ])) as unknown as [{ id: number }[]];
  const resultados = Manutencao.jsonComoPhp([
    { location: 'Casa de máquinas', status: 'pass', observation: '' },
    { location: 'Telhado', status: 'fail', observation: 'Calha entupida' },
  ]);
  await pool.query(
    `INSERT INTO man_inspection_executions (hospital_id, route_id, executed_by, executed_by_name, results, observation, created_at)
     VALUES (?, ?, ?, 'Pessoa Fictícia (e2e)', ?, 'Ronda com uma falha no telhado.', NOW() - INTERVAL 3 HOUR),
            (?, ?, ?, 'Pessoa Fictícia (e2e)', ?, NULL, NOW() - INTERVAL 1 DAY)`,
    [unidade, comInsp[0]!.id, usuario, resultados, unidade, comInsp[0]!.id, usuario, resultados],
  );
}

export const idDoPlano = (pool: Pool, titulo: string) =>
  idDe(pool, 'SELECT id FROM man_maintenance_plans WHERE title = ? ORDER BY id DESC LIMIT 1', titulo);
export const idDaPeca = (pool: Pool, nome: string) =>
  idDe(pool, 'SELECT id FROM man_parts WHERE name = ? ORDER BY id DESC LIMIT 1', nome);
export const idDoChecklist = (pool: Pool, titulo: string) =>
  idDe(pool, 'SELECT id FROM man_cleaning_schedules WHERE title = ? ORDER BY id DESC LIMIT 1', titulo);
export const idDaRota = (pool: Pool, titulo: string) =>
  idDe(pool, 'SELECT id FROM man_inspection_routes WHERE title = ? ORDER BY id DESC LIMIT 1', titulo);
