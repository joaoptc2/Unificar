/**
 * Core\Auth::establish: abre a sessão do usuário que acabou de provar quem é
 * (senha, ou senha + segundo fator).
 *
 * Grava o mesmo que o PHP grava na sessão (id, nome, e-mail, avatar,
 * login_time, pwd_epoch, hospital_id/hospital_name e a época de backup),
 * atualiza users.last_login_at e registra 'login' em audit_log com o mesmo
 * formato (entidade 'users', id do usuário, sem módulo).
 *
 * Diferença deliberada: com 2FA ligado, o PHP chamava establish() já na
 * senha — auditava 'login' e atualizava last_login_at antes do segundo
 * fator — e depois de novo no código. Aqui isso só acontece uma vez, quando
 * a sessão de fato nasce.
 */
import { eq, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { users } from '@unificar/db';
import type { Dependencias } from '../tipos';
import { registrarAuditoria } from './auditoria';
import { epocaDaSenha, epocaDeBackup, hospitalPadrao } from './autenticacao';
import { nomeDaMarca } from './marca';
import type { LinhaUsuario } from './moodle';
import type { DadosSessao } from './sessao';

export async function estabelecerSessao(
  deps: Dependencias,
  usuario: LinhaUsuario,
  ip: string,
  log: FastifyBaseLogger,
): Promise<{ id: string; sessao: DadosSessao }> {
  const { db } = deps.banco;
  const hospitalId = await hospitalPadrao(db);
  const [pwdEpoch, backupEpoch, hospitalNome] = await Promise.all([
    epocaDaSenha(db, usuario.id),
    epocaDeBackup(db),
    nomeDaMarca(db, deps.config.APP_NAME, hospitalId),
  ]);
  const criada = await deps.sessoes.criar({
    userId: usuario.id,
    nome: usuario.name,
    email: usuario.email,
    avatar: usuario.avatar ?? null,
    loginEm: Math.floor(Date.now() / 1000),
    pwdEpoch,
    backupEpoch,
    hospitalId,
    hospitalNome,
  });
  await db
    .update(users)
    .set({ lastLoginAt: sql`NOW()` })
    .where(eq(users.id, usuario.id));
  await registrarAuditoria(
    db,
    { acao: 'login', entidade: 'users', entidadeId: usuario.id, usuarioId: usuario.id, modulo: null, ip },
    log,
  );
  return criada;
}
