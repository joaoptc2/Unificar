/**
 * Autenticação — porte linha a linha de Core\Auth::attempt (core/src/Auth.php)
 * e da parte de Core\Auth::establish que não é sessão.
 *
 * Ordem (a mesma do PHP, e a ordem importa para o limite de tentativas):
 *  1. login vazio ou senha vazia → recusa, sem contar tentativa;
 *  2. normaliza o identificador (CPF pontuado → dígitos);
 *  3. login com ':' → "Credenciais inválidas.", sem contar tentativa (bytes
 *     que não são UTF-8, que o PHP também recusa, não chegam aqui: o corpo é
 *     JSON);
 *  4. procura por e-mail OU usuário (a collation do banco ignora maiúsculas);
 *     se o e-mail de uma conta for o usuário de outra, vale o usuário;
 *  5. chave do limite = 'conta:<id>' (ou chaveDoTexto(texto), sem conta);
 *     chave OU IP bloqueado → recusa, sem contar tentativa;
 *  6. conta de primeiro acesso com 3 falhas na janela → conta a falha e
 *     recusa com a MESMA resposta da senha errada (mensagem, status e tempo:
 *     um bcrypt e, com o Moodle ligado, a ida ao Moodle);
 *  7. senha local confere: inativo → (ida ao Moodle, se ligado) conta a falha
 *     e recusa como senha errada; ativo → regrava o hash se o custo não é 12
 *     e entra;
 *  8. Moodle (se ligado): confere lá; vínculo automático só com conta sem
 *     senha local, sem outro vínculo e ativa (recusa auditada);
 *  9. senão, conta a falha: "Credenciais inválidas."
 */
import { and, eq, or, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { settings, users, type Db } from '@unificar/db';
import { normalizarLogin } from '@unificar/shared';
import { registrarAuditoria } from './auditoria';
import { chaveDoTexto, type LimiteLogin } from './limiteLogin';
import { autenticarNoMoodle, provisionarDoMoodle, type ConfigMoodle, type LinhaUsuario } from './moodle';
import { conferirSenha, gerarHashSenha, hashPrecisaRegravar } from './senhas';

export const MENSAGENS_LOGIN = {
  vazio: 'Informe usuário e senha.',
  bloqueado: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
  /**
   * A única recusa de credenciais: senha errada, login inexistente, conta
   * desativada e trava da conta de primeiro acesso (L1/L2/L10). A orientação
   * "procure o RH" é texto fixo da tela de entrada, igual para todos.
   */
  invalidas: 'Credenciais inválidas.',
  codigoInvalido: 'Código inválido. Tente novamente.',
  codigoBloqueado: 'Muitas tentativas de código. Faça login novamente mais tarde.',
  verificacaoExpirada: 'Sessão de verificação expirada. Faça login novamente.',
} as const;

export type ResultadoLogin =
  | { ok: true; usuario: LinhaUsuario }
  | {
      ok: false;
      motivo: 'vazio' | 'bloqueado' | 'invalidas';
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

/**
 * Com o Moodle ligado, a senha errada só é recusada depois da ida ao Moodle.
 * As recusas que acontecem antes (trava do primeiro acesso; conta desativada
 * com a senha certa) fazem a mesma ida, com o resultado descartado: voltar
 * mais cedo dizia, pelo tempo, que o CPF é de primeiro acesso (L1) ou que a
 * senha da conta desativada é a certa (L2). Auth::igualarTempoDoMoodle no PHP.
 */
async function igualarTempoDoMoodle(deps: DependenciasLogin, login: string, senha: string): Promise<void> {
  if (deps.moodle) await autenticarNoMoodle(deps.moodle, login, senha);
}

/**
 * Regrava com custo 12 o hash de quem acabou de entrar com a senha certa,
 * quando o gravado tem outro custo/formato (contas migradas dos sistemas
 * antigos). Sem tocar em password_changed_at: é a mesma senha, as outras
 * sessões continuam. Auth::regravarHashSeAntigo no PHP (L10), com a mesma
 * exceção: senha com byte NUL não é regravada (o PHP não consegue gerar esse
 * hash, e o bcrypt dos dois lados trata o NUL de forma diferente).
 */
async function regravarHashSeAntigo(db: Db, usuario: LinhaUsuario, senha: string): Promise<void> {
  const antigo = usuario.passwordHash;
  if (!antigo || senha.includes('\0') || !hashPrecisaRegravar(antigo)) return;
  await db
    .update(users)
    .set({ passwordHash: await gerarHashSenha(senha) })
    .where(and(eq(users.id, usuario.id), eq(users.passwordHash, antigo)));
}

export async function tentarLogin(
  deps: DependenciasLogin,
  loginBruto: string,
  senha: string,
  ip: string,
): Promise<ResultadoLogin> {
  const login = normalizarLogin(loginBruto);
  if (login === '' || senha === '') return recusa('vazio');
  // ':' não existe em CPF, e-mail nem nos usuários criados pelo sistema (a
  // tela de usuários recusa): recusa sem gravar nada. Quem impede o texto de
  // cair numa chave interna é chaveDoTexto() (o prefixo 'login:').
  if (login.includes(':')) return recusa('invalidas');

  const [usuario] = await deps.db
    .select()
    .from(users)
    .where(or(eq(users.email, login), eq(users.username, login)))
    // e-mail de uma pessoa = usuário de outra: vale o usuário (L5)
    .orderBy(sql`(${users.username} = ${login}) DESC`, users.id)
    .limit(1);

  // Um contador por CONTA (e-mail e usuário eram contadores separados) — a
  // mesma chave 'conta:<id>' do PHP, que divide a tabela. Sem conta, o texto
  // com o prefixo próprio 'login:'.
  const chave = usuario ? `conta:${usuario.id}` : chaveDoTexto(login);
  if (await deps.limite.bloqueado(chave, ip)) return recusa('bloqueado');

  // A contagem roda para TODO login, exista a conta ou não, e a recusa é a da
  // senha errada, com o tempo de um bcrypt (e da ida ao Moodle, se ligado): a
  // mensagem própria (e a resposta mais rápida) diziam que o login existe e
  // ainda usa a senha inicial.
  const primeiroAcessoBloqueado = await deps.limite.primeiroAcessoBloqueado(chave);
  if (usuario?.forcePasswordChange && primeiroAcessoBloqueado) {
    await conferirSenha(senha, undefined);
    await igualarTempoDoMoodle(deps, login, senha);
    await deps.limite.registrar(chave, ip, false);
    return recusa('invalidas');
  }

  // conferirSenha gasta o tempo de um bcrypt mesmo sem usuário (ver senhas.ts).
  if (await conferirSenha(senha, usuario?.passwordHash)) {
    if (!usuario!.active) {
      // "Usuário desativado" só aparecia com a senha CERTA e a confirmava;
      // a resposta também não pode chegar antes da de uma senha errada.
      await igualarTempoDoMoodle(deps, login, senha);
      await deps.limite.registrar(chave, ip, false);
      return recusa('invalidas');
    }
    await regravarHashSeAntigo(deps.db, usuario!, senha);
    await deps.limite.registrar(chave, ip, true);
    return { ok: true, usuario: usuario! };
  }

  if (deps.moodle) {
    const m = await autenticarNoMoodle(deps.moodle, login, senha);
    if (m) {
      const r = await provisionarDoMoodle(deps.db, m, usuario ?? null);
      if (!r.ok) {
        // Sem senha, token ou e-mail no registro: só os números e o motivo.
        await registrarAuditoria(
          deps.db,
          {
            acao: 'user.moodle_link_refused',
            entidade: 'users',
            entidadeId: r.recusa.contaId,
            detalhes: { moodle_user_id: m.id, motivo: r.recusa.motivo, casou_por: r.recusa.casouPor },
            usuarioId: null,
            ip,
          },
          deps.log,
        );
      } else {
        const { usuario: local, criado, vinculadoAgora } = r;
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
        } else if (vinculadoAgora) {
          await registrarAuditoria(
            deps.db,
            {
              acao: 'user.moodle_link',
              entidade: 'users',
              entidadeId: local.id,
              detalhes: { moodle_user_id: m.id, casou_por: vinculadoAgora.casouPor },
              usuarioId: null,
              ip,
            },
            deps.log,
          );
        }
        if (!local.active) {
          // Como a conta desativada local: mesma resposta, e a falha conta.
          await deps.limite.registrar(chave, ip, false);
          return recusa('invalidas');
        }
        // O sucesso apaga as falhas da conta em que a pessoa ENTROU.
        await deps.limite.registrar(`conta:${local.id}`, ip, true);
        return { ok: true, usuario: local };
      }
    }
  }

  await deps.limite.registrar(chave, ip, false);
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
