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
 *  - DR19 (seg1-01 da revisão 1; padrão a confirmar pelo dono): vincular,
 *    pela ficha ou pelo CPF no cadastro, só conta "comum" — ativa, sem grupos
 *    e sem permissão além do preset `funcionario` do RH; o resto, só quem
 *    gerencia os acessos (employee_access.manage) e com confirmação, nunca
 *    pelo CPF. Redefinir a senha (na ficha, na aba e no reenvio em massa) recusa
 *    a conta que tem permissão que quem age não tem, e nunca reativa a conta.
 *    O PHP vinculava qualquer conta não administradora (inclusive desativada)
 *    e o resetPassword gravava active = 1: quem tinha só employees.edit tomava
 *    a conta de outra pessoa com mais permissões (PDR1).
 *  - XR6: nenhuma resposta traz a senha; os avisos dizem a regra (ddmmaaaa).
 *  - As auditorias de dentro do cadastro (employee_access.*) são juntadas e
 *    gravadas DEPOIS do commit: no PHP elas iam na mesma conexão e caíam
 *    junto com o rollback.
 *
 * As auditorias levam só ids e motivos (LGPD): nada de CPF, nome ou e-mail.
 */
import { sql } from 'drizzle-orm';
import type { Banco, Db } from '@unificar/db';
import {
  CATALOGO,
  RH,
  SLUGS,
  chavesDoModulo,
  emailValidoPhp,
  expandir,
  trimPhp,
  Administracao,
} from '@unificar/shared';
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

/** users.name é VARCHAR(150) (rh_employees.full_name tem 200). */
export const TETO_NOME_DA_CONTA = 150;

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

/**
 * EmployeeAccess::defaultPassword: nascimento ddmmaaaa; sem nascimento válido,
 * o CPF (só dígitos). XR38 (fid2-03 da revisão 2): a data zero que o
 * sql_mode deixa gravar ('0000-00-00', '1990-02-00') conta como "sem
 * nascimento" — o strtotime do PHP a aceitava e gerava '3011-0001' ou
 * '31011990', senhas que ninguém sabe (PDR28).
 */
export function senhaPadrao(f: Pick<FuncionarioParaAcesso, 'birthDate' | 'cpf'>): string {
  const d = f.birthDate ? diaValido(f.birthDate) : null;
  if (d) return `${String(d.dia).padStart(2, '0')}${String(d.mes).padStart(2, '0')}${String(d.ano)}`;
  return RH.cpfDigitos(f.cpf ?? '');
}

/** De onde vem a senha padrão (para o aviso dizer a regra certa, XR38). */
export function regraDaSenha(f: Pick<FuncionarioParaAcesso, 'birthDate'>): RH.RegraDaSenha {
  return f.birthDate && diaValido(f.birthDate) ? 'nascimento' : 'cpf';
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

// ---------------------------------------------------------------------------
// Situação da conta para o RH (DR19, seg1-01 da revisão 1)
// ---------------------------------------------------------------------------

/** O preset `funcionario` do RH, expandido: o que o RH dá a toda conta de funcionário. */
function chavesDoPresetFuncionario(): Set<string> {
  return new Set(expandir('rh', CATALOGO.rh.presets.funcionario.chaves));
}

/** O que o RH precisa saber de uma conta antes de vincular ou redefinir a senha. */
export interface SituacaoDaConta {
  id: number;
  ativa: boolean;
  admin: boolean;
  grupos: number;
  /**
   * As chaves efetivas além do preset `funcionario` do RH, como
   * "módulo:chave" (os módulos de uso pessoal, que todos têm, não contam).
   * Para administrador, ['*'].
   */
  alemDoPreset: string[];
}

/** Conta "comum": ativa, não administradora, sem grupos e sem permissão além do preset funcionario. */
export function contaComum(s: SituacaoDaConta): boolean {
  return s.ativa && !s.admin && s.grupos === 0 && s.alemDoPreset.length === 0;
}

/** As situações de várias contas (quatro consultas por lote de 1 000, Permissoes.carregarVarias). */
export async function situacoesDasContas(
  db: Db,
  ids: readonly number[],
  p: Permissoes = new Permissoes(db),
): Promise<Map<number, SituacaoDaConta>> {
  const mapa = new Map<number, SituacaoDaConta>();
  const unicos = [...new Set(ids)].filter((i) => i > 0);
  const preset = chavesDoPresetFuncionario();
  for (let i = 0; i < unicos.length; i += 1000) {
    const lote = unicos.slice(i, i + 1000);
    const contas = linhas<{ id: number; active: number; is_admin: number }>(
      await db.execute(
        sql`SELECT id, active, is_admin FROM users WHERE id IN (${sql.join(
          lote.map((x) => sql`${x}`),
          sql`, `,
        )})`,
      ),
    );
    await p.carregarVarias(contas.map((c) => ({ id: Number(c.id), admin: Number(c.is_admin) !== 0 })));
    for (const c of contas) {
      const id = Number(c.id);
      const admin = Number(c.is_admin) !== 0;
      const alem: string[] = [];
      if (admin) alem.push('*');
      else {
        for (const m of SLUGS) {
          if (CATALOGO[m].todos) continue;
          for (const k of await p.efetivas(id, m)) if (!(m === 'rh' && preset.has(k))) alem.push(`${m}:${k}`);
        }
      }
      mapa.set(id, {
        id,
        ativa: Number(c.active) === 1,
        admin,
        grupos: (await p.gruposDe(id)).length,
        alemDoPreset: alem.sort(),
      });
    }
  }
  return mapa;
}

export async function situacaoDaConta(db: Db, id: number): Promise<SituacaoDaConta | null> {
  return (await situacoesDasContas(db, [id])).get(id) ?? null;
}

/**
 * As chaves da conta além do preset que quem age NÃO tem (DR19): vazio =
 * quem age já tem tudo o que a conta daria. Quem age sem conta (o comando
 * do servidor) passa `null` e não é conferido.
 */
export async function permissoesQueFaltam(
  p: Permissoes,
  por: number | null,
  alvo: SituacaoDaConta,
): Promise<string[]> {
  if (por === null) return [];
  const faltam: string[] = [];
  const doQueAge = new Map<string, Set<string>>();
  for (const chave of alvo.alemDoPreset) {
    const i = chave.indexOf(':');
    if (i < 0) {
      faltam.push(chave);
      continue;
    }
    const m = chave.slice(0, i);
    let s = doQueAge.get(m);
    if (!s) doQueAge.set(m, (s = await p.efetivas(por, m)));
    if (!s.has(chave.slice(i + 1))) faltam.push(chave);
  }
  return faltam;
}

/**
 * EmployeeAccess::unlinkedUsers, sem administradores (XR10): contas ativas
 * ainda sem funcionário vinculado, em ordem de nome. Só id, nome e login.
 * DR19: quem não gerencia os acessos só vê as contas comuns; quem gerencia vê
 * todas, com as que pedem confirmação marcadas.
 */
export async function contasLivres(db: Db, podeConfirmar: boolean): Promise<RH.ContasLivres['contas']> {
  const contas = linhas<{ id: number; name: string; username: string }>(
    await db.execute(sql`
      SELECT u.id, u.name, u.username FROM users u
        LEFT JOIN rh_user_profile p ON p.user_id = u.id
       WHERE u.active = 1 AND u.is_admin = 0 AND (p.user_id IS NULL OR p.employee_id IS NULL)
       ORDER BY u.name, u.id LIMIT 5000`),
  );
  const situacoes = await situacoesDasContas(
    db,
    contas.map((u) => Number(u.id)),
  );
  const saida: RH.ContasLivres['contas'] = [];
  for (const u of contas) {
    const s = situacoes.get(Number(u.id));
    const exigeConfirmacao = !s || !contaComum(s);
    if (exigeConfirmacao && !podeConfirmar) continue;
    saida.push({ id: Number(u.id), nome: u.name, login: u.username, exigeConfirmacao });
  }
  return saida;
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

/**
 * EmployeeAccess::availableEmail: o e-mail válido (o filter_var do PHP,
 * emailValidoPhp — fid1-01) e livre (como e-mail e como login), senão o
 * substituto.
 */
async function emailDisponivel(db: Db, email: string | null, cpf: string): Promise<string> {
  // mb_strtolower do PHP (EmployeeAccess.php:678), não strtolower: aqui o
  // toLowerCase() é o par certo (baixa também o que não é A–Z) e fica; o
  // minusculasPhp do núcleo é só para os strtolower (só A–Z).
  const e = trimPhp(email ?? '').toLowerCase();
  if (e !== '' && emailValidoPhp(e)) {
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
    // DR19: pelo CPF, só a conta comum. A conta com permissões ou grupos além
    // do perfil de funcionário, ou desativada, fica para quem gerencia os
    // acessos vincular pela ficha, com confirmação.
    const situacao = await situacaoDaConta(db, uid);
    if (!situacao || !contaComum(situacao)) {
      await c.auditar({
        acao: 'employee_access.link_refused',
        entidade: 'users',
        id: uid,
        detalhes: {
          employee_id: f.id,
          motivo: situacao && !situacao.ativa ? 'conta_inativa' : 'conta_com_permissoes',
        },
      });
      return { status: 'error', userId: uid, login: cpf, mensagem: M.acessoVinculoRecusadoPermissoes(cpf) };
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
  // users.name é VARCHAR(150) e rh_employees.full_name, 200: o nome da conta
  // é cortado em 150 caracteres (o INSERT estourava no modo estrito e o
  // "criar para todos" morria no meio, seg1-05/carga1-02 da revisão 1; o PHP
  // também falha nesse cadastro).
  const nomeDaConta = [...f.fullName].slice(0, TETO_NOME_DA_CONTA).join('');
  const r = await db.execute(sql`
    INSERT INTO users (name, username, email, password_hash, active, force_password_change, password_changed_at)
    VALUES (${nomeDaConta}, ${cpf}, ${email}, ${hash}, 1, 1, NOW())`);
  const userId = Number((r as unknown as [{ insertId: number }])[0].insertId);
  await vincular(db, f.id, userId, f.departmentId, c.por);
  await c.auditar({
    acao: 'employee_access.create',
    entidade: 'users',
    id: userId,
    detalhes: { employee_id: f.id },
  });
  return { status: 'created', userId, login: cpf, mensagem: M.acessoCriado(cpf, regraDaSenha(f)) };
}

/**
 * EmployeeAccess::resetPassword (uma pessoa, pela ficha ou pela aba): senha
 * padrão, troca obrigatória e época carimbada (derruba as sessões). XR10:
 * administrador recusado. DR19: a conta com permissão que quem age não tem é
 * recusada, e a conta desativada continua desativada (o PHP gravava
 * active = 1 e reativava a conta bloqueada). Devolve 'sem_acesso', 'admin',
 * 'permissoes' ou o id da conta redefinida.
 */
export async function redefinirSenhaPadrao(
  c: ContextoAcesso,
  f: FuncionarioParaAcesso,
): Promise<
  | { ok: true; userId: number; regra: RH.RegraDaSenha }
  | { ok: false; motivo: 'sem_acesso' | 'admin' | 'permissoes' }
> {
  const ligado = await contaVinculada(c.db, f.id);
  if (!ligado) return { ok: false, motivo: 'sem_acesso' };
  if (ligado.isAdmin || !c.gravador.alcanca({ isAdmin: ligado.isAdmin }))
    return { ok: false, motivo: 'admin' };
  const p = new Permissoes(c.db);
  const situacao = (await situacoesDasContas(c.db, [ligado.id], p)).get(ligado.id);
  if (!situacao || (await permissoesQueFaltam(p, c.por, situacao)).length > 0) {
    return { ok: false, motivo: 'permissoes' };
  }
  const hash = await gerarHashSenha(senhaPadrao(f));
  const n = await atualizarConta(c.db, c.gravador, ligado.id, {
    campos: { password_hash: hash, force_password_change: 1 },
    marcarEpoca: true,
  });
  if (n === 0) return { ok: false, motivo: 'admin' };
  await c.auditar({
    acao: 'employee_access.reset',
    entidade: 'users',
    id: ligado.id,
    detalhes: { employee_id: f.id },
  });
  return { ok: true, userId: ligado.id, regra: regraDaSenha(f) };
}

/**
 * EmployeeAccess::linkExisting (RHA71), com a recusa de administrador
 * (XR10): conta escolhida na ficha, ainda sem funcionário. DR19: a conta que
 * não é comum (permissões ou grupos além do perfil de funcionário, ou
 * desativada) só com `podeConfirmar` (employee_access.manage) e `confirmado`.
 */
export async function vincularContaExistente(
  c: ContextoAcesso,
  f: FuncionarioParaAcesso,
  userId: number,
  opcoes: { podeConfirmar: boolean; confirmado: boolean } = { podeConfirmar: false, confirmado: false },
): Promise<{ ok: boolean; mensagem: string; status: number; exigeConfirmacao?: boolean }> {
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
  const situacao = await situacaoDaConta(c.db, userId);
  if (!situacao || !contaComum(situacao)) {
    if (!opcoes.podeConfirmar) return { ok: false, mensagem: M.contaComPermissoesSemGerencia, status: 403 };
    if (!opcoes.confirmado) {
      return { ok: false, mensagem: M.contaComPermissoesConfirmar, status: 409, exigeConfirmacao: true };
    }
  }
  await vincular(c.db, f.id, userId, f.departmentId, c.por);
  await c.auditar({
    acao: 'employee_access.link',
    entidade: 'users',
    id: userId,
    detalhes:
      situacao && contaComum(situacao) ? { employee_id: f.id } : { employee_id: f.id, confirmado: true },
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
  if (ativo) {
    // XR31 (seg1-04): a conta de um funcionário anonimizado nunca volta a valer.
    const [e] = linhas<{ anon: number }>(
      await c.db.execute(
        sql`SELECT anonymized_at IS NOT NULL AS anon FROM rh_employees WHERE id = ${funcionarioId} LIMIT 1`,
      ),
    );
    if (Number(e?.anon ?? 0) !== 0) return null;
  }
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
  fora: Partial<Record<RH.MotivoDaPrevia, ContaParaReenvio[]>>;
  semVinculoFormatoAntigo: number;
}

/**
 * EmployeeAccess::planoReenvio: o que o reenvio faria agora, sem gravar. Com
 * `por` (quem executa pela tela), as contas com permissão além do perfil de
 * funcionário que quem executa não tem ficam de fora com o motivo do app
 * (DR19); o comando do servidor passa `null`.
 */
export async function planoReenvio(
  db: Db,
  todos: boolean,
  travar = false,
  por: number | null = null,
): Promise<PlanoReenvio> {
  const candidatas: ContaParaReenvio[] = [];
  const fora: PlanoReenvio['fora'] = {};
  const dia = hoje();
  for (const c of await contasParaReenvio(db, travar)) {
    const motivo = motivoForaDoReenvio(c, todos, dia);
    if (motivo === null) candidatas.push(c);
    else (fora[motivo] ??= []).push(c);
  }
  let redefinir = candidatas;
  if (por !== null && candidatas.length > 0) {
    const p = new Permissoes(db);
    const situacoes = await situacoesDasContas(
      db,
      candidatas.map((c) => c.user_id),
      p,
    );
    redefinir = [];
    for (const c of candidatas) {
      const s = situacoes.get(c.user_id);
      if (s && (await permissoesQueFaltam(p, por, s)).length === 0) redefinir.push(c);
      else (fora.permissoes_alem_de_quem_age ??= []).push(c);
    }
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
  fora: Partial<Record<RH.MotivoDaPrevia, number>>;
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
 *
 * XR40 (carga2-02 da revisão 2): o plano refeito dentro da transação tem de
 * ser EXATAMENTE o conferido (o mesmo conjunto de contas, com o mesmo
 * funcionário, nascimento e CPF de cada hash pré-calculado); qualquer
 * diferença desfaz tudo com "mudou desde a prévia" e nenhum bcrypt roda
 * dentro da transação. Antes, a conta que entrava durante o pré-cálculo (um
 * "criar para todos" ao lado, uma reativação) era redefinida sem ter sido
 * confirmada, com o bcrypt em série segurando as travas (~250 ms por conta) —
 * o mesmo desenho do PHP (EmployeeAccess.php:431-453, PDR25).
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
      const plano = await planoReenvio(db, todos, false, por);
      if (esperado !== null && plano.redefinir.length !== esperado) throw new ReenvioRecusado('mudou');
      const hashes = new Map<
        number,
        { employeeId: number; nascimento: string | null; cpf: string; hash: string }
      >();
      // Medição (porte-rh.md §17.6): 800 contas em série eram ~190 s (bcrypt
      // custo 12, ~235 ms cada), perto dos 300 s do Nginx. Dois de cada vez:
      // metade do pool de threads do libuv, o login de quem chega continua
      // sendo atendido no meio.
      await emParalelo(plano.redefinir, HASHES_SIMULTANEOS, async (c) => {
        hashes.set(c.user_id, {
          employeeId: c.employee_id,
          nascimento: c.birth_date,
          cpf: c.cpf,
          hash: await gerarHashSenha(senhaPadrao({ birthDate: c.birth_date, cpf: c.cpf })),
        });
      });
      return await db.transaction(async (tx) => {
        const t = tx as unknown as Db;
        const auditorias: AuditoriaPendente[] = [];
        const refeito = await planoReenvio(t, todos, true, por);
        // XR40: o plano de dentro da transação é o confirmado, conta por conta;
        // senão, nada muda (e nenhum bcrypt roda aqui dentro).
        if (refeito.redefinir.length !== hashes.size) throw new ReenvioRecusado('mudou');
        for (const c of refeito.redefinir) {
          const h = hashes.get(c.user_id);
          if (!h || h.employeeId !== c.employee_id || h.nascimento !== c.birth_date || h.cpf !== c.cpf) {
            throw new ReenvioRecusado('mudou');
          }
        }
        let n = 0;
        let propria = false;
        const contas: number[] = [];
        for (const c of refeito.redefinir) {
          const h = hashes.get(c.user_id)!;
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
        const fora: Partial<Record<RH.MotivoDaPrevia, number>> = {};
        for (const m of RH.MOTIVOS_DA_PREVIA) {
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
