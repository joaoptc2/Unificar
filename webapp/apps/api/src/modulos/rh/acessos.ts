/**
 * Acesso do funcionário ao portal — o EmployeeAccess do PHP
 * (modules/rh/app/helpers/EmployeeAccess.php; docs/porte-rh.md RHA67–RHA72,
 * RHA90–RHA96): login = CPF, senha inicial = nascimento ddmmaaaa (sem
 * nascimento, o CPF — decisão do dono: mantida), troca obrigatória, e-mail
 * real ou substituto, preset `funcionario` somado ao que a conta já tem, o
 * vínculo em rh_user_profile e o reenvio em massa da senha padrão com trava,
 * transação e conferência "mudou desde a prévia".
 *
 * Diferenças deliberadas:
 *  - XR10 (PDR1): conta de administrador global não é listada, vinculada nem
 *    redefinida pelo RH. O PHP aceitava — o operador do RH trocava a senha
 *    de um administrador pela data de nascimento que escolhesse. Em
 *    produção, o gravador pela visão unificar_webapp_contas também não
 *    enxerga administradores (a barreira do banco); aqui a recusa é explícita.
 *  - XR6: nenhuma resposta traz a senha; os avisos dizem a regra (ddmmaaaa).
 *  - As auditorias de dentro do cadastro (employee_access.*) são juntadas e
 *    gravadas DEPOIS do commit: no PHP elas iam na mesma conexão e caíam
 *    junto com o rollback.
 *
 * As auditorias levam só ids e motivos (LGPD): nada de CPF, nome ou e-mail.
 */
import { sql } from 'drizzle-orm';
import type { Banco, Db } from '@unificar/db';
import { CATALOGO, RH, chavesDoModulo, expandir, Administracao } from '@unificar/shared';
import { atualizarConta, type GravadorDeContas } from '../../nucleo/contas';
import { diaValido, somarMeses } from '../../nucleo/datas';
import { emailSubstituto } from '../../nucleo/moodle';
import { Permissoes } from '../../nucleo/permissoes';
import { gerarHashSenha } from '../../nucleo/senhas';
import { hoje, linhas } from './comum';

const M = RH.MENSAGENS_RH;

/** O e-mail substituto do RH (EmployeeAccess::NO_EMAIL_DOMAIN). */
export const DOMINIO_SEM_EMAIL = '@sem-email.local';

/** O que o acesso precisa do funcionário (linha de rh_employees). */
export interface FuncionarioParaAcesso {
  id: number;
  cpf: string;
  birthDate: string | null;
  email: string | null;
  fullName: string;
  departmentId: number | null;
}

/** Quantos bcrypt o reenvio em massa calcula ao mesmo tempo (o pool do libuv tem 4 threads). */
export const HASHES_SIMULTANEOS = 2;

/** Roda `fn` em cada item com no máximo `limite` ao mesmo tempo; rejeita na primeira falha. */
export async function emParalelo<T>(
  itens: readonly T[],
  limite: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let proximo = 0;
  const trabalhador = async (): Promise<void> => {
    while (proximo < itens.length) await fn(itens[proximo++]!);
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limite, itens.length)) }, trabalhador));
}

/** Uma auditoria a gravar depois (as de dentro de uma transação). */
export interface AuditoriaPendente {
  acao: string;
  entidade: string;
  id: number | null;
  detalhes: Record<string, unknown> | null;
}

export type Auditor = (a: AuditoriaPendente) => void | Promise<void>;

export interface ContextoAcesso {
  db: Db;
  gravador: GravadorDeContas;
  /** Quem age (users.id) — o $by do PHP. */
  por: number | null;
  auditar: Auditor;
}

export interface ResultadoEnsure {
  status: 'created' | 'exists' | 'linked' | 'error';
  userId: number;
  login: string;
  mensagem: string;
}

/** EmployeeAccess::defaultPassword: nascimento ddmmaaaa; sem nascimento válido, o CPF (só dígitos). */
export function senhaPadrao(f: Pick<FuncionarioParaAcesso, 'birthDate' | 'cpf'>): string {
  const d = f.birthDate ? diaValido(f.birthDate) : null;
  if (d) return `${String(d.dia).padStart(2, '0')}${String(d.mes).padStart(2, '0')}${String(d.ano)}`;
  return RH.cpfDigitos(f.cpf ?? '');
}

/**
 * EmployeeAccess::nascimentoValido: data de calendário 'AAAA-MM-DD' entre 100
 * e 14 anos antes de hoje, em meses de calendário (somarMeses, D1).
 */
export function nascimentoValido(data: string | null | undefined, dia: string = hoje()): boolean {
  const texto = data ?? '';
  const iso = RH.dataRh(texto);
  if (iso === null || iso !== texto) return false;
  const minimo = somarMeses(dia, -100 * 12);
  const maximo = somarMeses(dia, -14 * 12);
  return minimo !== null && maximo !== null && iso >= minimo && iso <= maximo;
}

/** Uma linha de contasParaReenvio (sem o hash: só a classe da senha). */
export interface ContaParaReenvio {
  user_id: number;
  username: string;
  is_admin: number;
  active: number;
  auth_source: string | null;
  moodle_user_id: number | null;
  senha: 'sem_senha' | 'custo_12' | 'outro';
  employee_id: number;
  full_name: string;
  cpf: string;
  birth_date: string | null;
  status: string;
  anonymized_at: string | null;
  department_id: number | null;
}

/** EmployeeAccess::motivoForaDoReenvio: a primeira regra que vale, na ordem do PHP. */
export function motivoForaDoReenvio(
  c: Pick<
    ContaParaReenvio,
    | 'senha'
    | 'is_admin'
    | 'anonymized_at'
    | 'username'
    | 'active'
    | 'status'
    | 'moodle_user_id'
    | 'auth_source'
    | 'cpf'
    | 'birth_date'
  >,
  todos: boolean,
  dia: string = hoje(),
): RH.MotivoForaDoReenvio | null {
  if (!todos && c.senha === 'custo_12') return 'ja_custo_12';
  if (Number(c.is_admin ?? 0) !== 0) return 'administrador';
  if ((c.anonymized_at ?? '') !== '' || (c.username ?? '').startsWith('anon_')) return 'conta_anonimizada';
  if (Number(c.active ?? 0) !== 1) return 'conta_inativa';
  const status = c.status ?? '';
  if (status !== 'ativo') return status === 'afastado' ? 'funcionario_afastado' : 'funcionario_desligado';
  if (
    c.senha === 'sem_senha' &&
    (Number(c.moodle_user_id ?? 0) !== 0 || (c.auth_source ?? '') === 'moodle')
  ) {
    return 'conta_so_moodle';
  }
  const cpf = RH.cpfDigitos(c.cpf ?? '');
  if (cpf.length !== 11 || (c.username ?? '') !== cpf) return 'login_diferente_do_cpf';
  if (!nascimentoValido(c.birth_date, dia)) return 'sem_nascimento_valido';
  return null;
}

/** A conta vinculada ao funcionário (EmployeeAccess::linkedUser). */
export interface ContaVinculada {
  id: number;
  name: string;
  username: string;
  email: string;
  active: boolean;
  isAdmin: boolean;
  lastLoginAt: string | null;
  forcePasswordChange: boolean;
}

export async function contaVinculada(db: Db, funcionarioId: number): Promise<ContaVinculada | null> {
  const [u] = linhas<{
    id: number;
    name: string;
    username: string;
    email: string;
    active: number;
    is_admin: number;
    last_login_at: string | null;
    force_password_change: number;
  }>(
    await db.execute(sql`
      SELECT u.id, u.name, u.username, u.email, u.active, u.is_admin,
             DATE_FORMAT(u.last_login_at, '%Y-%m-%d %H:%i:%s') AS last_login_at, u.force_password_change
        FROM rh_user_profile p JOIN users u ON u.id = p.user_id
       WHERE p.employee_id = ${funcionarioId} LIMIT 1`),
  );
  if (!u) return null;
  return {
    id: Number(u.id),
    name: u.name,
    username: u.username,
    email: u.email,
    active: Boolean(Number(u.active)),
    isAdmin: Boolean(Number(u.is_admin)),
    lastLoginAt: u.last_login_at,
    forcePasswordChange: Boolean(Number(u.force_password_change)),
  };
}

/**
 * EmployeeAccess::unlinkedUsers, sem administradores (XR10): contas ativas
 * ainda sem funcionário vinculado, em ordem de nome. Só id, nome e login.
 */
export async function contasLivres(db: Db): Promise<{ id: number; nome: string; login: string }[]> {
  return linhas<{ id: number; name: string; username: string }>(
    await db.execute(sql`
      SELECT u.id, u.name, u.username FROM users u
        LEFT JOIN rh_user_profile p ON p.user_id = u.id
       WHERE u.active = 1 AND u.is_admin = 0 AND (p.user_id IS NULL OR p.employee_id IS NULL)
       ORDER BY u.name, u.id LIMIT 5000`),
  ).map((u) => ({ id: Number(u.id), nome: u.name, login: u.username }));
}

/**
 * EmployeeAccess::grantPreset: as chaves do preset `funcionario` somadas às
 * efetivas da conta, gravadas como o Perms::setUserGrants (só o que difere da
 * herança dos grupos). Administrador não recebe (já tem tudo).
 */
export async function aplicarPresetFuncionario(db: Db, userId: number, por: number | null): Promise<void> {
  const [u] = linhas<{ is_admin: number }>(
    await db.execute(sql`SELECT is_admin FROM users WHERE id = ${userId} LIMIT 1`),
  );
  if (!u || Number(u.is_admin) !== 0) return;
  const validas = chavesDoModulo('rh');
  const preset = expandir('rh', CATALOGO.rh.presets.funcionario.chaves);
  const p = new Permissoes(db, { userId, admin: false });
  const atuais = await p.efetivas(userId, 'rh');
  const desejado = new Set([...atuais, ...preset]);
  const herdadas = new Set(await p.herdadasDe(userId, 'rh'));
  if (CATALOGO.rh.todos) for (const k of validas) herdadas.add(k);
  const registros = Administracao.registrosDoUsuario(
    validas,
    validas.filter((k) => desejado.has(k)),
    [...herdadas],
  );
  await db.execute(
    sql`DELETE FROM permission_grants WHERE subject_type = 'user' AND subject_id = ${userId} AND module_slug = 'rh'`,
  );
  for (const r of registros) {
    await db.execute(sql`
      INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed, granted_by)
      VALUES ('user', ${userId}, 'rh', ${r.chave}, ${r.permitido ? 1 : 0}, ${por})`);
  }
}

/** EmployeeAccess::link: solta o funcionário de outras contas, grava o vínculo e aplica o preset. */
export async function vincular(
  db: Db,
  funcionarioId: number,
  userId: number,
  departamentoId: number | null,
  por: number | null,
): Promise<void> {
  const dep = departamentoId && departamentoId > 0 ? departamentoId : null;
  await db.execute(
    sql`UPDATE rh_user_profile SET employee_id = NULL WHERE employee_id = ${funcionarioId} AND user_id <> ${userId}`,
  );
  await db.execute(sql`
    INSERT INTO rh_user_profile (user_id, employee_id, department_id) VALUES (${userId}, ${funcionarioId}, ${dep})
    ON DUPLICATE KEY UPDATE employee_id = VALUES(employee_id), department_id = VALUES(department_id)`);
  await aplicarPresetFuncionario(db, userId, por);
}

/** EmployeeAccess::availableEmail: o e-mail válido e livre (como e-mail e como login), senão o substituto. */
async function emailDisponivel(db: Db, email: string | null, cpf: string): Promise<string> {
  const e = (email ?? '').trim().toLowerCase();
  if (e !== '' && RH.CampoEmail.parse(e) === e) {
    const [dup] = linhas<{ id: number }>(
      await db.execute(sql`SELECT id FROM users WHERE email = ${e} OR username = ${e} LIMIT 1`),
    );
    if (!dup) return e;
  }
  return emailSubstituto(db, cpf, DOMINIO_SEM_EMAIL);
}

/**
 * EmployeeAccess::ensure, na ordem do PHP (RHA68): CPF inválido → erro; já
 * vinculado → exists; conta com login = CPF → de outro funcionário (erro),
 * conta que não prova identidade (L6, RHA70), administrador (XR10) ou
 * vínculo; conta com e-mail = CPF → erro; senão cria a conta e vincula.
 */
export async function garantirAcesso(c: ContextoAcesso, f: FuncionarioParaAcesso): Promise<ResultadoEnsure> {
  const { db } = c;
  const cpf = RH.cpfDigitos(f.cpf ?? '');
  if (!RH.cpfValido(cpf))
    return { status: 'error', userId: 0, login: cpf, mensagem: M.acessoCpfInvalido(cpf) };

  const ligado = await contaVinculada(db, f.id);
  if (ligado) {
    return {
      status: 'exists',
      userId: ligado.id,
      login: ligado.username,
      mensagem: M.acessoJaExiste(ligado.username),
    };
  }

  const [existente] = linhas<{
    id: number;
    moodle_user_id: number | null;
    auth_source: string | null;
    sem_senha: number;
    is_admin: number;
  }>(
    await db.execute(sql`
      SELECT id, moodle_user_id, auth_source, password_hash IS NULL AS sem_senha, is_admin
        FROM users WHERE username = ${cpf} LIMIT 1`),
  );
  if (existente) {
    const uid = Number(existente.id);
    const [outro] = linhas<{ employee_id: number }>(
      await db.execute(sql`
        SELECT employee_id FROM rh_user_profile
         WHERE user_id = ${uid} AND employee_id IS NOT NULL AND employee_id <> ${f.id} LIMIT 1`),
    );
    if (outro) return { status: 'error', userId: uid, login: cpf, mensagem: M.acessoCpfDeOutro(cpf) };
    let motivo: 'conta_do_moodle' | 'conta_sem_senha_do_portal' | null = null;
    if (Number(existente.moodle_user_id ?? 0) !== 0 || (existente.auth_source ?? '') === 'moodle') {
      motivo = 'conta_do_moodle';
    } else if (Number(existente.sem_senha) !== 0) {
      motivo = 'conta_sem_senha_do_portal';
    }
    if (motivo !== null) {
      await c.auditar({
        acao: 'employee_access.link_refused',
        entidade: 'users',
        id: uid,
        detalhes: { employee_id: f.id, motivo },
      });
      return { status: 'error', userId: uid, login: cpf, mensagem: M.acessoVinculoRecusado(cpf, motivo) };
    }
    if (
      Number(existente.is_admin) !== 0 ||
      !c.gravador.alcanca({ isAdmin: Number(existente.is_admin) !== 0 })
    ) {
      // XR10: a conta de administrador não é vinculada ao funcionário pelo RH.
      await c.auditar({
        acao: 'employee_access.link_refused',
        entidade: 'users',
        id: uid,
        detalhes: { employee_id: f.id, motivo: 'conta_administrador' },
      });
      return { status: 'error', userId: uid, login: cpf, mensagem: M.contaAdministrador };
    }
    await vincular(db, f.id, uid, f.departmentId, c.por);
    await c.auditar({
      acao: 'employee_access.link',
      entidade: 'users',
      id: uid,
      detalhes: { employee_id: f.id, origem: 'cpf' },
    });
    return { status: 'linked', userId: uid, login: cpf, mensagem: M.acessoVinculadoPorCpf(cpf) };
  }

  const [cruzado] = linhas<{ id: number }>(
    await db.execute(sql`SELECT id FROM users WHERE email = ${cpf} LIMIT 1`),
  );
  if (cruzado)
    return { status: 'error', userId: Number(cruzado.id), login: cpf, mensagem: M.acessoEmailCpf(cpf) };

  const hash = await gerarHashSenha(senhaPadrao(f));
  const email = await emailDisponivel(db, f.email, cpf);
  // INSERT só com as colunas concedidas ao Node (is_admin fica no padrão 0);
  // password_changed_at = NOW() é o Auth::stampPwdChange do PHP.
  const r = await db.execute(sql`
    INSERT INTO users (name, username, email, password_hash, active, force_password_change, password_changed_at)
    VALUES (${f.fullName}, ${cpf}, ${email}, ${hash}, 1, 1, NOW())`);
  const userId = Number((r as unknown as [{ insertId: number }])[0].insertId);
  await vincular(db, f.id, userId, f.departmentId, c.por);
  await c.auditar({
    acao: 'employee_access.create',
    entidade: 'users',
    id: userId,
    detalhes: { employee_id: f.id },
  });
  return { status: 'created', userId, login: cpf, mensagem: M.acessoCriado(cpf) };
}

/**
 * EmployeeAccess::resetPassword (uma pessoa, pela ficha ou pela aba): senha
 * padrão, troca obrigatória, conta reativada e época carimbada (derruba as
 * sessões). XR10: administrador recusado. Devolve 'sem_acesso', 'admin' ou o
 * id da conta redefinida.
 */
export async function redefinirSenhaPadrao(
  c: ContextoAcesso,
  f: FuncionarioParaAcesso,
): Promise<{ ok: true; userId: number } | { ok: false; motivo: 'sem_acesso' | 'admin' }> {
  const ligado = await contaVinculada(c.db, f.id);
  if (!ligado) return { ok: false, motivo: 'sem_acesso' };
  if (ligado.isAdmin || !c.gravador.alcanca({ isAdmin: ligado.isAdmin }))
    return { ok: false, motivo: 'admin' };
  const hash = await gerarHashSenha(senhaPadrao(f));
  const n = await atualizarConta(c.db, c.gravador, ligado.id, {
    campos: { password_hash: hash, force_password_change: 1, active: 1 },
    marcarEpoca: true,
  });
  if (n === 0) return { ok: false, motivo: 'admin' };
  await c.auditar({
    acao: 'employee_access.reset',
    entidade: 'users',
    id: ligado.id,
    detalhes: { employee_id: f.id },
  });
  return { ok: true, userId: ligado.id };
}

/**
 * EmployeeAccess::linkExisting (RHA71), com a recusa de administrador
 * (XR10): conta escolhida na ficha, ainda sem funcionário.
 */
export async function vincularContaExistente(
  c: ContextoAcesso,
  f: FuncionarioParaAcesso,
  userId: number,
): Promise<{ ok: boolean; mensagem: string; status: number }> {
  if (userId <= 0) return { ok: false, mensagem: M.selecioneUsuario, status: 422 };
  if (await contaVinculada(c.db, f.id)) return { ok: false, mensagem: M.jaPossuiUsuario, status: 422 };
  const [u] = linhas<{ id: number; name: string; username: string; is_admin: number }>(
    await c.db.execute(sql`SELECT id, name, username, is_admin FROM users WHERE id = ${userId} LIMIT 1`),
  );
  if (!u) return { ok: false, mensagem: M.usuarioNaoEncontrado, status: 404 };
  if (Number(u.is_admin) !== 0) return { ok: false, mensagem: M.contaAdministrador, status: 403 };
  const [outro] = linhas<{ employee_id: number }>(
    await c.db.execute(
      sql`SELECT employee_id FROM rh_user_profile WHERE user_id = ${userId} AND employee_id IS NOT NULL LIMIT 1`,
    ),
  );
  if (outro) return { ok: false, mensagem: M.usuarioDeOutro, status: 422 };
  await vincular(c.db, f.id, userId, f.departmentId, c.por);
  await c.auditar({
    acao: 'employee_access.link',
    entidade: 'users',
    id: userId,
    detalhes: { employee_id: f.id },
  });
  return { ok: true, mensagem: M.usuarioVinculado(u.name, u.username), status: 200 };
}

/** EmployeeAccess::syncDepartment. */
export async function sincronizarDepartamento(
  db: Db,
  funcionarioId: number,
  dep: number | null,
): Promise<void> {
  await db.execute(
    sql`UPDATE rh_user_profile SET department_id = ${dep} WHERE employee_id = ${funcionarioId}`,
  );
}

/**
 * EmployeeAccess::setLinkedUserActive: desligar desativa a conta vinculada
 * (administrador não, com aviso); voltar de desligado reativa. Devolve o
 * aviso ou null.
 */
export async function ativarContaVinculada(
  c: ContextoAcesso,
  funcionarioId: number,
  ativo: boolean,
): Promise<string | null> {
  const ligado = await contaVinculada(c.db, funcionarioId);
  if (!ligado || ligado.active === ativo) return null;
  if (ligado.isAdmin && !ativo) {
    return `O usuário vinculado (${ligado.username}) é administrador global e NÃO foi desativado automaticamente — revise na administração central.`;
  }
  if (!c.gravador.alcanca({ isAdmin: ligado.isAdmin })) return null;
  await atualizarConta(c.db, c.gravador, ligado.id, { campos: { active: ativo ? 1 : 0 } });
  await c.auditar({
    acao: ativo ? 'employee_access.activate' : 'employee_access.deactivate',
    entidade: 'users',
    id: ligado.id,
    detalhes: { employee_id: funcionarioId },
  });
  return ativo
    ? `Acesso ao sistema do usuário ${ligado.username} reativado.`
    : `Acesso ao sistema do usuário ${ligado.username} desativado.`;
}

/**
 * EmployeeAccess::syncUsername: o login que era o CPF antigo passa para o
 * novo, se o novo não for login nem e-mail de outra conta.
 */
export async function sincronizarLogin(
  c: ContextoAcesso,
  funcionarioId: number,
  cpfAntigo: string,
  cpfNovo: string,
): Promise<string | null> {
  const antigo = RH.cpfDigitos(cpfAntigo);
  const novo = RH.cpfDigitos(cpfNovo);
  if (antigo === novo || novo.length !== 11) return null;
  const ligado = await contaVinculada(c.db, funcionarioId);
  if (!ligado || ligado.username !== antigo) return null;
  const [dup] = linhas<{ id: number }>(
    await c.db.execute(
      sql`SELECT id FROM users WHERE (username = ${novo} OR email = ${novo}) AND id <> ${ligado.id} LIMIT 1`,
    ),
  );
  if (dup) {
    return `O login do usuário vinculado NÃO foi alterado para o novo CPF: já existe outro usuário com o login ou o e-mail ${RH.formatarCpf(novo)}.`;
  }
  if (!c.gravador.alcanca({ isAdmin: ligado.isAdmin })) return null;
  await atualizarConta(c.db, c.gravador, ligado.id, { campos: { username: novo } });
  await c.auditar({
    acao: 'employee_access.rename',
    entidade: 'users',
    id: ligado.id,
    detalhes: { employee_id: funcionarioId, campos: ['username'] },
  });
  return `Login do usuário vinculado atualizado para o novo CPF (${RH.formatarCpf(novo)}).`;
}

// ---------------------------------------------------------------------------
// Aba "Acessos dos funcionários" (RHA90–RHA92)
// ---------------------------------------------------------------------------

export interface LinhaVisaoGeral {
  id: number;
  full_name: string;
  cpf: string;
  birth_date: string | null;
  email: string | null;
  department_id: number | null;
  department_name: string | null;
  user_id: number | null;
  username: string | null;
  user_email: string | null;
  user_active: number | null;
  last_login_at: string | null;
  force_password_change: number | null;
}

/** EmployeeAccess::overview: funcionários ativos e não anonimizados, com a conta (ou nada), por nome. */
export async function visaoGeral(db: Db): Promise<LinhaVisaoGeral[]> {
  return linhas<LinhaVisaoGeral>(
    await db.execute(sql`
      SELECT e.id, e.full_name, e.cpf, DATE_FORMAT(e.birth_date, '%Y-%m-%d') AS birth_date, e.email, e.department_id,
             d.name AS department_name,
             u.id AS user_id, u.username, u.email AS user_email, u.active AS user_active,
             DATE_FORMAT(u.last_login_at, '%Y-%m-%d %H:%i:%s') AS last_login_at, u.force_password_change
        FROM rh_employees e
        LEFT JOIN rh_departments d ON d.id = e.department_id
        LEFT JOIN rh_user_profile p ON p.employee_id = e.id
        LEFT JOIN users u ON u.id = p.user_id
       WHERE e.status = 'ativo' AND e.anonymized_at IS NULL
       ORDER BY e.full_name, e.id`),
  );
}

// ---------------------------------------------------------------------------
// Reenvio em massa da senha padrão (RHA93–RHA96)
// ---------------------------------------------------------------------------

const SQL_CUSTO_12 = sql.raw(
  `LEFT(u.password_hash, 7) IN (${RH.PREFIXOS_CUSTO_12.map((p) => `'${p}'`).join(', ')})`,
);

/** contasParaReenvio: as contas vinculadas a funcionário, sem o hash. */
async function contasParaReenvio(db: Db, travar: boolean): Promise<ContaParaReenvio[]> {
  return linhas<ContaParaReenvio>(
    await db.execute(sql`
      SELECT u.id AS user_id, u.username, u.is_admin, u.active, u.auth_source, u.moodle_user_id,
             CASE WHEN u.password_hash IS NULL OR u.password_hash = '' THEN 'sem_senha'
                  WHEN ${SQL_CUSTO_12} THEN 'custo_12'
                  ELSE 'outro' END AS senha,
             e.id AS employee_id, e.full_name, e.cpf, DATE_FORMAT(e.birth_date, '%Y-%m-%d') AS birth_date, e.status,
             DATE_FORMAT(e.anonymized_at, '%Y-%m-%d %H:%i:%s') AS anonymized_at, e.department_id
        FROM rh_user_profile p
        JOIN users u ON u.id = p.user_id
        JOIN rh_employees e ON e.id = p.employee_id
       ORDER BY e.full_name, u.id${travar ? sql` FOR UPDATE` : sql``}`),
  ).map((c) => ({ ...c, user_id: Number(c.user_id), employee_id: Number(c.employee_id) }));
}

export interface PlanoReenvio {
  todos: boolean;
  redefinir: ContaParaReenvio[];
  fora: Partial<Record<RH.MotivoForaDoReenvio, ContaParaReenvio[]>>;
  semVinculoFormatoAntigo: number;
}

/** EmployeeAccess::planoReenvio: o que o reenvio faria agora, sem gravar. */
export async function planoReenvio(db: Db, todos: boolean, travar = false): Promise<PlanoReenvio> {
  const redefinir: ContaParaReenvio[] = [];
  const fora: PlanoReenvio['fora'] = {};
  const dia = hoje();
  for (const c of await contasParaReenvio(db, travar)) {
    const motivo = motivoForaDoReenvio(c, todos, dia);
    if (motivo === null) redefinir.push(c);
    else (fora[motivo] ??= []).push(c);
  }
  const [s] = linhas<{ n: number }>(
    await db.execute(sql`
      SELECT COUNT(*) AS n FROM users u
        LEFT JOIN rh_user_profile p ON p.user_id = u.id AND p.employee_id IS NOT NULL
       WHERE p.user_id IS NULL AND u.password_hash IS NOT NULL AND u.password_hash <> ''
         AND NOT ${SQL_CUSTO_12}`),
  );
  return { todos, redefinir, fora, semVinculoFormatoAntigo: Number(s?.n ?? 0) };
}

/** Recusa prevista do reenvio (antes de gravar qualquer coisa). */
export class ReenvioRecusado extends Error {
  constructor(readonly motivo: 'em_andamento' | 'mudou') {
    super(motivo);
    this.name = 'ReenvioRecusado';
  }
}

export interface ResultadoReenvio {
  redefinidas: number;
  fora: Partial<Record<RH.MotivoForaDoReenvio, number>>;
  todos: boolean;
  propriaConta: boolean;
  /** As contas redefinidas (para derrubar as sessões). */
  contas: number[];
}

/**
 * EmployeeAccess::reenviarSenhaPadrao: trava GET_LOCK (a mesma do PHP e do
 * script: o nome leva o banco), conferência "mudou desde a prévia", hashes
 * calculados ANTES da transação, plano refeito com FOR UPDATE dentro dela,
 * tudo ou nada; cada conta com employee_access.reset {employee_id, origem};
 * no fim, employee_access.reset_bulk só com contagens.
 */
export async function reenviarSenhaPadrao(
  banco: Banco,
  gravador: GravadorDeContas,
  todos: boolean,
  por: number | null,
  esperado: number | null,
  origem: 'tela' | 'script',
): Promise<{ resultado: ResultadoReenvio; auditorias: AuditoriaPendente[] }> {
  const conexao = await banco.pool.getConnection();
  const nomeTrava = "CONCAT('unificar.reenvio_senha.', MD5(DATABASE()))";
  try {
    const [l] = await conexao.query(`SELECT GET_LOCK(${nomeTrava}, 0) AS ok`);
    if (Number((l as { ok: number | null }[])[0]?.ok) !== 1) throw new ReenvioRecusado('em_andamento');
    try {
      const { db } = banco;
      const plano = await planoReenvio(db, todos);
      if (esperado !== null && plano.redefinir.length !== esperado) throw new ReenvioRecusado('mudou');
      const hashes = new Map<number, { employeeId: number; nascimento: string | null; hash: string }>();
      // Medição (porte-rh.md §17.6): 800 contas em série eram ~190 s (bcrypt
      // custo 12, ~235 ms cada), perto dos 300 s do Nginx. Dois de cada vez:
      // metade do pool de threads do libuv, o login de quem chega continua
      // sendo atendido no meio.
      await emParalelo(plano.redefinir, HASHES_SIMULTANEOS, async (c) => {
        hashes.set(c.user_id, {
          employeeId: c.employee_id,
          nascimento: c.birth_date,
          hash: await gerarHashSenha(senhaPadrao({ birthDate: c.birth_date, cpf: c.cpf })),
        });
      });
      return await db.transaction(async (tx) => {
        const t = tx as unknown as Db;
        const auditorias: AuditoriaPendente[] = [];
        const refeito = await planoReenvio(t, todos, true);
        let n = 0;
        let propria = false;
        const contas: number[] = [];
        for (const c of refeito.redefinir) {
          let h = hashes.get(c.user_id);
          if (!h || h.employeeId !== c.employee_id || h.nascimento !== c.birth_date) {
            h = {
              employeeId: c.employee_id,
              nascimento: c.birth_date,
              hash: await gerarHashSenha(senhaPadrao({ birthDate: c.birth_date, cpf: c.cpf })),
            };
          }
          // Em massa: só conta ativa e não administradora (defesa a mais; a
          // visão de produção já não enxerga administradores).
          const r = await t.execute(sql`
            UPDATE ${sql.identifier(gravador.tabela)}
               SET password_hash = ${h.hash}, force_password_change = 1, password_changed_at = NOW()
             WHERE id = ${c.user_id} AND active = 1${gravador.tabela === 'users' ? sql` AND is_admin = 0` : sql``}`);
          const afet = (r as unknown as [{ affectedRows: number }])[0].affectedRows;
          if (afet !== 1) continue;
          n++;
          contas.push(c.user_id);
          propria = propria || (por !== null && c.user_id === por);
          auditorias.push({
            acao: 'employee_access.reset',
            entidade: 'users',
            id: c.user_id,
            detalhes: { employee_id: c.employee_id, origem: 'reenvio_em_massa' },
          });
        }
        const fora: Partial<Record<RH.MotivoForaDoReenvio, number>> = {};
        for (const m of RH.MOTIVOS_EM_ORDEM) {
          const lista = refeito.fora[m];
          if (lista && lista.length > 0) fora[m] = lista.length;
        }
        auditorias.push({
          acao: 'employee_access.reset_bulk',
          entidade: 'users',
          id: null,
          // json_encode de array vazio do PHP: [] (não {}).
          detalhes: {
            escopo: todos ? 'todos' : 'padrao',
            redefinidas: n,
            fora: Object.keys(fora).length > 0 ? fora : [],
            origem,
          },
        });
        return { resultado: { redefinidas: n, fora, todos, propriaConta: propria, contas }, auditorias };
      });
    } finally {
      try {
        await conexao.query(`SELECT RELEASE_LOCK(${nomeTrava})`);
      } catch {
        // conexão perdida: o banco solta a trava junto com a conexão
      }
    }
  } finally {
    conexao.release();
  }
}
