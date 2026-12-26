/**
 * Peças comuns da parte (c) do RH (docs/porte-rh-parte-c.md): o vínculo da
 * conta com o funcionário (EmployeeAccess::departmentOf/employeeIdOf), a
 * porta da Minha Área nas páginas próprias do funcionário (RHC35, RHC51,
 * DR213), o público-alvo dos comunicados e das pesquisas (RHC32, XR214), o
 * departamento inativo já gravado (XR210–XR212, decisão do dono de
 * 23/12/2026) e o corte da U6 nos avisos.
 *
 * Arquivo próprio desta parte (a (b) muda os comuns ao mesmo tempo). Nada
 * aqui loga texto de usuário: só ids e contagens.
 */
import { sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '@unificar/db';
import type { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { emailValidoPhp } from '../../nucleo/email/enderecos';
import { caberNoAviso } from '../manutencao/avisos';
import { DOMINIO_SEM_EMAIL } from './acessos';
import { linhas, recusar } from './comum';
import { conferirVinculo } from './funcionarios';

/** O usuário tem a chave do RH? (o core_can do PHP; o admin global tem todas). */
export async function podeRh(req: FastifyRequest, chave: string): Promise<boolean> {
  const ctx = autenticado(req);
  return ctx.permissoes.pode(ctx.usuario.id, 'rh', chave);
}

/** Alguma das chaves (o core_can_any do PHP). */
export async function podeAlgumaRh(req: FastifyRequest, chaves: readonly string[]): Promise<boolean> {
  for (const c of chaves) if (await podeRh(req, c)) return true;
  return false;
}

/** EmployeeAccess::departmentOf: o departamento do funcionário vinculado (senão o do perfil), ou null. */
export async function departamentoDaConta(db: Db, usuarioId: number): Promise<number | null> {
  const [l] = linhas<{ department_id: number | null; emp_dept: number | null }>(
    await db.execute(sql`
      SELECT p.department_id, e.department_id AS emp_dept
        FROM rh_user_profile p LEFT JOIN rh_employees e ON e.id = p.employee_id
       WHERE p.user_id = ${usuarioId} LIMIT 1`),
  );
  const d = Number(l?.emp_dept ?? l?.department_id ?? 0);
  return d > 0 ? d : null;
}

/** EmployeeAccess::employeeIdOf: o funcionário vinculado à conta (0 sem vínculo). */
export async function funcionarioDaConta(db: Db, usuarioId: number): Promise<number> {
  const [l] = linhas<{ employee_id: number | null }>(
    await db.execute(sql`SELECT employee_id FROM rh_user_profile WHERE user_id = ${usuarioId} LIMIT 1`),
  );
  return Number(l?.employee_id ?? 0);
}

/** Textos da porta da Minha Área (MyController::employeeContext; RHC35). */
export const MENSAGENS_VINCULO = {
  semVinculoComPainel:
    'Seu usuário não está vinculado a um funcionário — a Minha Área é exclusiva de funcionários.',
  semVinculo: 'Seu usuário ainda não está vinculado a um funcionário. Procure o RH.',
  funcionarioInexistente: 'Registro de funcionário não encontrado.',
} as const;

/**
 * A porta das páginas próprias do funcionário (ler comunicado, responder
 * pesquisa; RHC35, RHC51): exige o vínculo com um funcionário que existe.
 * Devolve o departamento do funcionário, ou a resposta de recusa (403 sem
 * vínculo, com o texto do PHP conforme dashboard.view; 404 sem o registro).
 */
export async function vinculoDoPortal(
  req: FastifyRequest,
  reply: FastifyReply,
  db: Db,
): Promise<{ funcionarioId: number; departamento: number | null } | { resposta: FastifyReply }> {
  const usuarioId = autenticado(req).usuario.id;
  const funcionarioId = await funcionarioDaConta(db, usuarioId);
  if (funcionarioId <= 0) {
    const texto = (await podeRh(req, 'dashboard.view'))
      ? MENSAGENS_VINCULO.semVinculoComPainel
      : MENSAGENS_VINCULO.semVinculo;
    return { resposta: recusar(reply, texto, 403) };
  }
  const [f] = linhas<{ department_id: number | null }>(
    await db.execute(sql`SELECT department_id FROM rh_employees WHERE id = ${funcionarioId} LIMIT 1`),
  );
  if (!f) return { resposta: recusar(reply, MENSAGENS_VINCULO.funcionarioInexistente, 404) };
  const d = Number(f.department_id ?? 0);
  return { funcionarioId, departamento: d > 0 ? d : null };
}

/** Uma pessoa do público-alvo (Announcement::audience). */
export interface PessoaDoPublico {
  funcionarioId: number;
  nome: string;
  /** A conta vinculada, só se ATIVA (XR214: o PHP notificava também a inativa, PDR210). */
  usuarioId: number | null;
  /** O e-mail real (o do funcionário, senão o da conta ativa), em minúsculas; null sem e-mail real. */
  emailReal: string | null;
}

/** EmployeeAccess::isPlaceholderEmail: vazio ou o substituto @sem-email.local. */
function emailSubstituto(email: string): boolean {
  return email === '' || email.toLowerCase().endsWith(DOMINIO_SEM_EMAIL);
}

/** trim() do PHP. */
// eslint-disable-next-line no-control-regex -- o trim() do PHP também tira \x0B e NUL
const aparar = (t: string) => t.replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, '');

/**
 * Público-alvo de um comunicado ou pesquisa (RHC32, M/Announcement.php:96-117):
 * funcionários ativos e não anonimizados do departamento (ou todos), a conta
 * vinculada e o e-mail real. Lê só as colunas que o despacho usa.
 */
export async function publicoAlvo(db: Db, departamento: number | null): Promise<PessoaDoPublico[]> {
  const ls = linhas<{
    id: number;
    full_name: string;
    email: string | null;
    user_id: number | null;
    user_email: string | null;
  }>(
    await db.execute(sql`
      SELECT e.id, e.full_name, e.email, u.id AS user_id, u.email AS user_email
        FROM rh_employees e
        LEFT JOIN rh_user_profile p ON p.employee_id = e.id
        LEFT JOIN users u ON u.id = p.user_id AND u.active = 1
       WHERE e.status = 'ativo' AND e.anonymized_at IS NULL
         ${departamento ? sql`AND e.department_id = ${departamento}` : sql``}
       ORDER BY e.id`),
  );
  return ls.map((r) => {
    let email = aparar(r.email ?? '');
    if (email === '' || !emailValidoPhp(email) || emailSubstituto(email)) email = aparar(r.user_email ?? '');
    const real =
      email !== '' && emailValidoPhp(email) && !emailSubstituto(email) ? email.toLowerCase() : null;
    return {
      funcionarioId: Number(r.id),
      nome: r.full_name,
      usuarioId: r.user_id ? Number(r.user_id) : null,
      emailReal: real,
    };
  });
}

/**
 * As opções de departamento de um formulário (vaga, comunicado, pesquisa):
 * os ativos e, na edição, o gravado inativo marcado (XR210–XR212).
 */
export async function opcoesDeDepartamento(db: Db, gravado: number | null): Promise<RH.OpcaoRh[]> {
  const ls = linhas<{ id: number; name: string; active: number }>(
    await db.execute(sql`
      SELECT id, name, active FROM rh_departments
       WHERE active = 1 ${gravado ? sql`OR id = ${gravado}` : sql``}
       ORDER BY name`),
  );
  return ls.map((d) => ({ id: Number(d.id), rotulo: d.name, inativo: Number(d.active) !== 1 }));
}

/**
 * O departamento escolhido pode ser gravado? (decisão do dono de 23/12/2026,
 * item 1): o gravado continua aceito mesmo inativo; um inativo novo é
 * recusado; id que não existe é recusado. null = passou.
 */
export function conferirDepartamento(
  db: Db,
  escolhido: number | null,
  gravado: number | null,
): Promise<string | null> {
  return conferirVinculo(db, 'rh_departments', escolhido ?? 0, gravado);
}

/** O título e a mensagem de um aviso com os cortes da U6 (Notifications::caber). */
export function avisoCortado(titulo: string, mensagem: string | null): { titulo: string; mensagem: string } {
  const a = caberNoAviso({ tipo: 'info', titulo, mensagem: mensagem ?? '', link: null });
  return { titulo: a.titulo, mensagem: a.mensagem };
}

/** O nome do departamento (ou null). */
export async function nomeDoDepartamento(db: Db, id: number | null): Promise<string | null> {
  if (!id) return null;
  const [d] = linhas<{ name: string }>(
    await db.execute(sql`SELECT name FROM rh_departments WHERE id = ${id} LIMIT 1`),
  );
  return d?.name ?? null;
}
