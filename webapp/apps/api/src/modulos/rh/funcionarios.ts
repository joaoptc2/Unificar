/**
 * Funcionário: leitura, validação e gravação como o EmployeeController do PHP
 * (docs/porte-rh.md RHA39–RHA56): getFormData/validate na ordem do PHP com as
 * mensagens juntas, os tetos das colunas (XR13), os ENUMs fora da lista
 * (XR14), o valor inativo já gravado aceito e o novo inativo recusado (XR1,
 * decisão do dono), o registro `admissao`, os vencimentos automáticos (ASO e
 * conselho) com a linha na agenda (syncToSchedule) e o registro `alteracao`
 * com "Campo: antigo → novo" (DR7).
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { bytesUtf8, caracteres, linhas, RecusaNaTransacao } from './comum';

const M = RH.MENSAGENS_RH;

/** A linha do funcionário com os nomes do departamento e do cargo (getEmployee) e se estão ativos. */
export interface LinhaFuncionario {
  id: number;
  full_name: string;
  cpf: string;
  birth_date: string | null;
  gender: string;
  phone: string | null;
  email: string | null;
  address_street: string | null;
  address_number: string | null;
  address_complement: string | null;
  address_neighborhood: string | null;
  address_city: string | null;
  address_state: string | null;
  address_zip: string | null;
  job_position_id: number | null;
  department_id: number | null;
  admission_date: string | null;
  contract_type: string;
  status: string;
  termination_date: string | null;
  leave_date: string | null;
  return_date: string | null;
  regional_council: string | null;
  council_number: string | null;
  council_expiry: string | null;
  aso_admissional_date: string | null;
  aso_next_date: string | null;
  photo: string | null;
  notes: string | null;
  anonymized_at: string | null;
  department_name: string | null;
  department_active: number | null;
  position_title: string | null;
  position_active: number | null;
}

const d = (coluna: string) => sql.raw(`DATE_FORMAT(e.${coluna}, '%Y-%m-%d') AS ${coluna}`);

/** As colunas de rh_employees que a ficha, a edição e o acesso leem. */
const COLUNAS_FUNCIONARIO = sql`
  e.id, e.full_name, e.cpf, ${d('birth_date')}, e.gender, e.phone, e.email,
  e.address_street, e.address_number, e.address_complement, e.address_neighborhood,
  e.address_city, e.address_state, e.address_zip, e.job_position_id, e.department_id,
  ${d('admission_date')}, e.contract_type, e.status, ${d('termination_date')}, ${d('leave_date')},
  ${d('return_date')}, e.regional_council, e.council_number, ${d('council_expiry')},
  ${d('aso_admissional_date')}, ${d('aso_next_date')}, e.photo, e.notes,
  DATE_FORMAT(e.anonymized_at, '%Y-%m-%d %H:%i:%s') AS anonymized_at`;

function normalizarLinha(l: LinhaFuncionario): LinhaFuncionario {
  return {
    ...l,
    id: Number(l.id),
    job_position_id: l.job_position_id === null ? null : Number(l.job_position_id),
    department_id: l.department_id === null ? null : Number(l.department_id),
  };
}

/** EmployeeController::getEmployee. */
export async function buscarFuncionario(db: Db, id: number): Promise<LinhaFuncionario | null> {
  if (!(id > 0)) return null;
  const [l] = linhas<LinhaFuncionario>(
    await db.execute(sql`
      SELECT ${COLUNAS_FUNCIONARIO},
             dep.name AS department_name, dep.active AS department_active,
             j.title AS position_title, j.active AS position_active
        FROM rh_employees e
        LEFT JOIN rh_departments dep ON e.department_id = dep.id
        LEFT JOIN rh_job_positions j ON e.job_position_id = j.id
       WHERE e.id = ${id} LIMIT 1`),
  );
  return l ? normalizarLinha(l) : null;
}

/**
 * A linha do funcionário TRAVADA (`FOR UPDATE`) dentro da transação de quem
 * vai gravar nela ou a partir dela (seg2-01 da revisão 2): a edição, o
 * acesso ao portal (criar, redefinir, vincular, criar para todos), as
 * gravações da ficha e a própria anonimização passam por aqui, e a que chega
 * depois espera a outra terminar e lê a linha já gravada — a edição que
 * começou antes da anonimização não devolve o nome e o CPF a um registro
 * anonimizado, e o acesso não sai com o CPF de antes. Só rh_employees é
 * travada (sem o JOIN de departamento e cargo, que trancaria as linhas deles
 * para os outros funcionários); os nomes do departamento e do cargo vêm nulos.
 */
export async function travarFuncionario(t: Db, id: number): Promise<LinhaFuncionario | null> {
  if (!(id > 0)) return null;
  const [l] = linhas<LinhaFuncionario>(
    await t.execute(sql`
      SELECT ${COLUNAS_FUNCIONARIO},
             NULL AS department_name, NULL AS department_active, NULL AS position_title, NULL AS position_active
        FROM rh_employees e WHERE e.id = ${id} LIMIT 1 FOR UPDATE`),
  );
  return l ? normalizarLinha(l) : null;
}

/**
 * Roda `fn` numa transação com a linha do funcionário travada e conferida
 * (seg2-01 da revisão 2): inexistente → 404; anonimizado → a recusa pedida
 * (cada rota tem o seu texto e status, XR31). `fn` recebe a linha lida
 * DEPOIS da trava — é dela que o acesso ao portal tira CPF, nome e
 * nascimento, nunca de uma leitura feita antes da transação.
 */
export async function naTransacaoDoFuncionario<T>(
  db: Db,
  id: number,
  seAnonimizado: { status: number; mensagem: string },
  fn: (t: Db, f: LinhaFuncionario) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const f = await travarFuncionario(t, id);
    if (!f) throw new RecusaNaTransacao(404, M.funcionarioNaoEncontrado);
    if (f.anonymized_at) throw new RecusaNaTransacao(seAnonimizado.status, seAnonimizado.mensagem);
    return fn(t, f);
  });
}

/** Tetos das colunas de texto de rh_employees (sql/modules/rh.sql) com o rótulo da tela (XR13). */
const TETOS_TEXTO: readonly [keyof RH.FuncionarioEntrada, string, number][] = [
  ['full_name', 'Nome Completo', 200],
  ['phone', 'Telefone', 20],
  ['email', 'E-mail', 200],
  ['address_zip', 'CEP', 10],
  ['address_street', 'Rua', 255],
  ['address_number', 'Número', 20],
  ['address_complement', 'Complemento', 100],
  ['address_neighborhood', 'Bairro', 100],
  ['address_city', 'Cidade', 100],
  ['address_state', 'Estado', 2],
  ['council_number', 'Número do Conselho', 50],
];

/** Um id de departamento/cargo e se está ativo (null = não existe). */
async function situacaoDe(db: Db, tabela: 'rh_departments' | 'rh_job_positions', id: number) {
  const [l] = linhas<{ active: number }>(
    await db.execute(sql`SELECT active FROM ${sql.identifier(tabela)} WHERE id = ${id} LIMIT 1`),
  );
  return l ? Boolean(Number(l.active)) : null;
}

/**
 * Departamento ou cargo escolhido (XR1, decisão do dono de 23/12/2026): o
 * valor já gravado continua aceito mesmo inativo; escolher um inativo novo é
 * recusado; id que não existe é recusado (o PHP dava 500 na chave estrangeira).
 */
export async function conferirVinculo(
  db: Db,
  tabela: 'rh_departments' | 'rh_job_positions',
  escolhido: number,
  gravado: number | null,
): Promise<string | null> {
  if (!(escolhido > 0)) return null;
  const ativo = await situacaoDe(db, tabela, escolhido);
  const rotulo = tabela === 'rh_departments' ? 'Departamento' : 'Cargo';
  if (ativo === null) return M.valorInvalido(rotulo);
  if (!ativo && escolhido !== gravado) {
    return tabela === 'rh_departments' ? M.departamentoInativo : M.cargoInativo;
  }
  return null;
}

/**
 * EmployeeController::validate na ordem do PHP (RHA41) e, depois, os tetos
 * (XR13), os ENUMs (XR14) e os vínculos (XR1). Todas as mensagens juntas.
 */
export async function validarFuncionario(
  db: Db,
  f: RH.FuncionarioEntrada,
  excluirId = 0,
  antigo: Pick<LinhaFuncionario, 'department_id' | 'job_position_id'> | null = null,
): Promise<{ erros: string[]; campos: string[] }> {
  const erros: string[] = [];
  const campos: string[] = [];
  const falha = (m: string, campo: string) => {
    erros.push(m);
    campos.push(campo);
  };
  if (f.full_name === '' || f.full_name === '0') falha(M.nomeObrigatorio, 'full_name');
  if (f.cpf === '' || f.cpf === '0') falha(M.cpfObrigatorio, 'cpf');
  else if (!RH.cpfValido(f.cpf)) falha(M.cpfInvalido, 'cpf');
  if (!f.birth_date) falha(M.nascimentoObrigatorio, 'birth_date');
  if (f.gender === '' || f.gender === '0') falha(M.sexoObrigatorio, 'gender');
  if (!f.admission_date) falha(M.admissaoObrigatoria, 'admission_date');
  if (!f.aso_admissional_date) falha(M.asoUltimoObrigatorio, 'aso_admissional_date');
  if (!f.aso_next_date) falha(M.asoProximoObrigatorio, 'aso_next_date');
  else if (f.aso_admissional_date && f.aso_next_date <= f.aso_admissional_date) {
    falha(M.asoProximoDepois, 'aso_next_date');
  }
  if (!(RH.CONSELHOS as readonly string[]).includes(f.regional_council)) {
    falha(M.conselhoInvalido, 'regional_council');
  }
  if (f.regional_council !== 'N/A') {
    if (f.council_number === '' || f.council_number === '0')
      falha(M.conselhoNumeroObrigatorio, 'council_number');
    if (!f.council_expiry) falha(M.conselhoValidadeObrigatoria, 'council_expiry');
  }
  if (f.cpf !== '' && f.cpf !== '0') {
    const [dup] = linhas<{ id: number }>(
      await db.execute(
        excluirId
          ? sql`SELECT id FROM rh_employees WHERE cpf = ${f.cpf} AND id <> ${excluirId} LIMIT 1`
          : sql`SELECT id FROM rh_employees WHERE cpf = ${f.cpf} LIMIT 1`,
      ),
    );
    if (dup) falha(M.cpfDuplicado, 'cpf');
  }

  // ── app: o que o PHP deixava estourar no banco (500 no modo estrito) ──
  for (const [campo, rotulo, max] of TETOS_TEXTO) {
    const v = f[campo];
    if (typeof v === 'string' && caracteres(v) > max) falha(M.textoLongo(rotulo, max), campo);
  }
  if (bytesUtf8(f.notes) > 65_535) falha(M.textoLongo('Observações Gerais', 65_535), 'notes');
  if (f.gender !== '' && f.gender !== '0' && !(RH.GENEROS as readonly string[]).includes(f.gender)) {
    falha(M.valorInvalido('Sexo'), 'gender');
  }
  if (!(RH.CONTRATOS as readonly string[]).includes(f.contract_type)) {
    falha(M.valorInvalido('Tipo de Contrato'), 'contract_type');
  }
  if (!(RH.STATUS_FUNCIONARIO as readonly string[]).includes(f.status)) {
    falha(M.valorInvalido('Status'), 'status');
  }
  const dep = await conferirVinculo(db, 'rh_departments', f.department_id, antigo?.department_id ?? null);
  if (dep) falha(dep, 'department_id');
  const cargo = await conferirVinculo(
    db,
    'rh_job_positions',
    f.job_position_id,
    antigo?.job_position_id ?? null,
  );
  if (cargo) falha(cargo, 'job_position_id');
  return { erros, campos };
}

/** Os valores gravados (o `?: null` do PHP nos ids e datas). */
export function valoresDoFuncionario(f: RH.FuncionarioEntrada) {
  return {
    full_name: f.full_name,
    cpf: f.cpf,
    birth_date: f.birth_date,
    gender: f.gender,
    phone: f.phone,
    email: f.email,
    address_street: f.address_street,
    address_number: f.address_number,
    address_complement: f.address_complement,
    address_neighborhood: f.address_neighborhood,
    address_city: f.address_city,
    address_state: f.address_state,
    address_zip: f.address_zip,
    job_position_id: f.job_position_id > 0 ? f.job_position_id : null,
    department_id: f.department_id > 0 ? f.department_id : null,
    admission_date: f.admission_date,
    contract_type: f.contract_type,
    status: f.status,
    termination_date: f.termination_date,
    leave_date: f.leave_date,
    return_date: f.return_date,
    regional_council: f.regional_council,
    council_number: f.council_number,
    council_expiry: f.council_expiry,
    aso_admissional_date: f.aso_admissional_date,
    aso_next_date: f.aso_next_date,
    notes: f.notes,
  };
}

/** EmployeeController::addRecord. */
export async function registrar(
  t: Db,
  funcionarioId: number,
  tipo: RH.TipoRegistro,
  descricao: string,
  data: string,
  por: number | null,
): Promise<void> {
  await t.execute(sql`
    INSERT INTO rh_employee_records (employee_id, record_type, description, record_date, created_by)
    VALUES (${funcionarioId}, ${tipo}, ${descricao}, ${data}, ${por})`);
}

/**
 * ExpirationController::syncToSchedule: a linha na agenda de um vencimento
 * ("Vencimento: <título>", tipo `vencimento`, vermelho). Com o id do
 * vencimento, cria ou atualiza a linha ligada a ele; sem (0), cria uma solta.
 */
export async function sincronizarAgenda(
  t: Db,
  vencimentoId: number,
  funcionarioId: number,
  titulo: string,
  data: string,
  descricao: string,
  por: number | null,
): Promise<void> {
  let existente: number | null = null;
  if (vencimentoId > 0) {
    const [l] = linhas<{ id: number }>(
      await t.execute(sql`SELECT id FROM rh_schedules WHERE expiration_id = ${vencimentoId} LIMIT 1`),
    );
    existente = l ? Number(l.id) : null;
  }
  const tituloAgenda = M.agendaVencimento(titulo);
  if (existente) {
    await t.execute(sql`
      UPDATE rh_schedules SET employee_id = ${funcionarioId}, title = ${tituloAgenda}, description = ${descricao},
             event_date = ${data}, event_type = 'vencimento', color = '#dc3545'
       WHERE id = ${existente}`);
  } else {
    await t.execute(sql`
      INSERT INTO rh_schedules (employee_id, title, description, event_date, event_type, expiration_id, color, created_by)
      VALUES (${funcionarioId}, ${tituloAgenda}, ${descricao}, ${data}, 'vencimento',
              ${vencimentoId > 0 ? vencimentoId : null}, '#dc3545', ${por})`);
  }
}

/**
 * EmployeeController::autoCreateExpirations (RHA55): o ASO (sempre que há a
 * data do próximo) e o conselho (com conselho e validade), cada um com a
 * linha na agenda.
 */
export async function criarVencimentosAutomaticos(
  t: Db,
  funcionarioId: number,
  f: RH.FuncionarioEntrada,
  por: number | null,
): Promise<void> {
  const desc = M.asoDescricao;
  if (f.aso_next_date) {
    const r = await t.execute(sql`
      INSERT INTO rh_expirations (employee_id, type, title, description, issue_date, expiry_date, alert_days, created_by)
      VALUES (${funcionarioId}, 'aso_periodico', ${M.asoTitulo}, ${desc}, ${f.aso_admissional_date}, ${f.aso_next_date}, 30, ${por})`);
    const id = Number((r as unknown as [{ insertId: number }])[0].insertId);
    await sincronizarAgenda(t, id, funcionarioId, M.asoTitulo, f.aso_next_date, desc, por);
  }
  const conselho = f.regional_council;
  if (conselho !== '' && conselho !== '0' && conselho !== 'N/A' && f.council_expiry) {
    // trim('Conselho Regional — ' . $council . ($number ? ' ' . $number : '')).
    const numero = f.council_number !== '' && f.council_number !== '0' ? ` ${f.council_number}` : '';
    const titulo = `Conselho Regional — ${conselho}${numero}`.trim();
    const r = await t.execute(sql`
      INSERT INTO rh_expirations (employee_id, type, title, description, issue_date, expiry_date, alert_days, created_by)
      VALUES (${funcionarioId}, 'conselho_regional', ${titulo}, ${desc}, NULL, ${f.council_expiry}, 30, ${por})`);
    const id = Number((r as unknown as [{ insertId: number }])[0].insertId);
    await sincronizarAgenda(t, id, funcionarioId, titulo, f.council_expiry, desc, por);
  }
}

/** Rótulos do registro `alteracao` (EmployeeController::detectChanges, DR7). */
const ROTULOS_ALTERACAO: readonly [keyof RH.FuncionarioEntrada & keyof LinhaFuncionario, string][] = [
  ['full_name', 'Nome'],
  ['cpf', 'CPF'],
  ['phone', 'Telefone'],
  ['email', 'E-mail'],
  ['contract_type', 'Contrato'],
  ['status', 'Status'],
  ['department_id', 'Departamento'],
  ['job_position_id', 'Cargo'],
];

/**
 * EmployeeController::detectChanges: "Campo: antigo → novo" unidos por "; ".
 * Diferença (XR20, PDR18): departamento e cargo vazios (NULL no banco, 0 no
 * formulário) contam como o mesmo — o PHP gravava "Departamento:  → 0" em
 * toda edição de quem não tinha departamento.
 */
export function detectarAlteracoes(antigo: LinhaFuncionario, novo: RH.FuncionarioEntrada): string {
  const partes: string[] = [];
  for (const [campo, rotulo] of ROTULOS_ALTERACAO) {
    const ehId = campo === 'department_id' || campo === 'job_position_id';
    const brutoAntigo = antigo[campo];
    const brutoNovo = novo[campo];
    const a = brutoAntigo === null || brutoAntigo === undefined ? '' : String(brutoAntigo);
    const n = brutoNovo === null || brutoNovo === undefined ? '' : String(brutoNovo);
    const vazioA = ehId ? (a === '0' ? '' : a) : a;
    const vazioN = ehId ? (n === '0' ? '' : n) : n;
    if (vazioA !== vazioN) partes.push(`${rotulo}: ${a} → ${n}`);
  }
  return partes.join('; ');
}

/** O tipo do registro da mudança de situação (EmployeeController::update). */
export function tipoDaMudancaDeSituacao(novo: string): RH.TipoRegistro {
  if (novo === 'afastado') return 'afastamento';
  if (novo === 'desligado') return 'desligamento';
  if (novo === 'ativo') return 'retorno';
  return 'alteracao';
}

/** Os campos do formulário que a auditoria U2 compara (os de getFormData). */
export function camposDoFormulario(f: RH.FuncionarioEntrada): Record<string, unknown> {
  return { ...f };
}

// ---------------------------------------------------------------------------
// CSV (RHA27–RHA29, XR11)
// ---------------------------------------------------------------------------

/** Célula que uma planilha leria como fórmula ganha um apóstrofo na frente (XR11). */
export function celulaSegura(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

/** fputcsv($out, $linha, ';', '"', '') do PHP 8.4: aspas só quando precisa, aspas dobradas, sem escape. */
export function linhaCsv(campos: readonly (string | null)[]): string {
  return campos
    .map((c) => {
      const v = c ?? '';
      return /[;"\n\r\t ]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    })
    .join(';');
}
