/**
 * Autenticação — porte linha a linha de Core\Auth::attempt (core/src/Auth.php)
 * e da parte de Core\Auth::establish que não é sessão.
 *
 * Ordem (a mesma do PHP, e a ordem importa para o limite de tentativas):
 *  1. login vazio ou senha vazia → recusa, sem contar tentativa;
 *  2. normaliza o identificador (CPF pontuado → dígitos);
 *  3. identificador OU IP bloqueado → recusa, sem contar tentativa;
 *  4. procura por e-mail OU usuário (a collation do banco ignora maiúsculas);
 *  5. conta de primeiro acesso com 3 falhas na janela → conta a falha e recusa;
 *  6. senha local confere: inativo → conta a falha e recusa; ativo → sucesso;
 *  7. Moodle (se ligado): confere lá e provisiona o usuário local;
 *  8. senão, conta a falha: "Credenciais inválidas."
 */
import { eq, or, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { settings, users, type Db } from '@unificar/db';
import { normalizarLogin } from '@unificar/shared';
import { registrarAuditoria } from './auditoria';
import type { LimiteLogin } from './limiteLogin';
import { autenticarNoMoodle, provisionarDoMoodle, type ConfigMoodle, type LinhaUsuario } from './moodle';
import { conferirSenha } from './senhas';

export const MENSAGENS_LOGIN = {
  vazio: 'Informe usuário e senha.',
  bloqueado: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
  primeiroAcesso: 'Muitas tentativas nesta conta de primeiro acesso. Aguarde e procure o RH se precisar.',
  desativado: 'Usuário desativado. Procure o administrador.',
  invalidas: 'Credenciais inválidas.',
  codigoInvalido: 'Código inválido. Tente novamente.',
  codigoBloqueado: 'Muitas tentativas de código. Faça login novamente mais tarde.',
  verificacaoExpirada: 'Sessão de verificação expirada. Faça login novamente.',
} as const;

export type ResultadoLogin =
  | { ok: true; usuario: LinhaUsuario }
  | {
      ok: false;
      motivo: 'vazio' | 'bloqueado' | 'primeiroAcesso' | 'desativado' | 'invalidas';
      mensagem: string;
    };

export interface DependenciasLogin {
  db: Db;
  limite: LimiteLogin;
  moodle: ConfigMoodle | null;
  log: FastifyBaseLogger;
}

function recusa(motivo: Exclude<ResultadoLogin, { ok: true }>['motivo']): ResultadoLogin {
  return { ok: false, motivo, mensagem: MENSAGENS_LOGIN[motivo] };
}

export async function tentarLogin(
  deps: DependenciasLogin,
  loginBruto: string,
  senha: string,
  ip: string,
): Promise<ResultadoLogin> {
  const login = normalizarLogin(loginBruto);
  if (login === '' || senha === '') return recusa('vazio');

  if (await deps.limite.bloqueado(login, ip)) return recusa('bloqueado');

  const [usuario] = await deps.db
    .select()
    .from(users)
    .where(or(eq(users.email, login), eq(users.username, login)))
    .limit(1);

  // A contagem roda para TODO login, exista a conta ou não. Consultar só
  // quando a conta existe e é de primeiro acesso deixava essas respostas uma
  // consulta mais lentas — e a diferença de tempo apontava, de fora, quais
  // logins são de primeiro acesso (senha inicial = data de nascimento).
  const primeiroAcessoBloqueado = await deps.limite.primeiroAcessoBloqueado(login);
  if (usuario?.forcePasswordChange && primeiroAcessoBloqueado) {
    await deps.limite.registrar(login, ip, false);
    return recusa('primeiroAcesso');
  }

  // conferirSenha gasta o tempo de um bcrypt mesmo sem usuário (ver senhas.ts).
  if (await conferirSenha(senha, usuario?.passwordHash)) {
    if (!usuario!.active) {
      await deps.limite.registrar(login, ip, false);
      return recusa('desativado');
    }
    await deps.limite.registrar(login, ip, true);
    return { ok: true, usuario: usuario! };
  }

  if (deps.moodle) {
    const m = await autenticarNoMoodle(deps.moodle, login, senha);
    if (m) {
      const { usuario: local, criado } = await provisionarDoMoodle(deps.db, m, usuario ?? null);
      if (criado) {
        await registrarAuditoria(
          deps.db,
          {
            acao: 'user.provision_moodle',
            entidade: 'users',
            entidadeId: local.id,
            detalhes: 'Usuário criado via Moodle',
            usuarioId: null,
            ip,
          },
          deps.log,
        );
      }
      // Como no PHP: inativo pelo Moodle não conta tentativa.
      if (!local.active) return recusa('desativado');
      await deps.limite.registrar(login, ip, true);
      return { ok: true, usuario: local };
    }
  }

  await deps.limite.registrar(login, ip, false);
  return recusa('invalidas');
}

/** Época (relógio do banco) da última troca de senha — Auth::pwdEpoch. */
export async function epocaDaSenha(db: Db, userId: number): Promise<number> {
  const [l] = await db
    .select({ e: sql<number>`COALESCE(UNIX_TIMESTAMP(${users.passwordChangedAt}), 0)` })
    .from(users)
    .where(eq(users.id, userId));
  return Number(l?.e ?? 0);
}

/** settings['security.session_epoch'] — avançada por BackupRestore a cada restauração. */
export const CHAVE_EPOCA_BACKUP = 'security.session_epoch';

export async function epocaDeBackup(db: Db): Promise<number> {
  const [l] = await db
    .select({ v: settings.settingValue })
    .from(settings)
    .where(eq(settings.settingKey, CHAVE_EPOCA_BACKUP));
  return Number.parseInt(l?.v ?? '0', 10) || 0;
}

/** hospital_id da sessão: settings['default_hospital_id'] (padrão '1'), como o establish do PHP. */
export async function hospitalPadrao(db: Db): Promise<number> {
  const [l] = await db
    .select({ v: settings.settingValue })
    .from(settings)
    .where(eq(settings.settingKey, 'default_hospital_id'));
  return Number.parseInt(l?.v ?? '1', 10) || 0;
}
