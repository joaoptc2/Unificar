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
 *     com o Moodle ligado, também a chave do usuário como o Moodle o lê
 *     (usuarioDoMoodle). A falha é RESERVADA (gravada) antes de conferir a
 *     senha; alguma chave OU o IP no limite → recusa, e a reserva é desfeita;
 *  6. conta de primeiro acesso com 3 falhas na janela → a falha fica e a
 *     recusa é a MESMA da senha errada (mensagem, status e tempo: um bcrypt
 *     e, com o Moodle ligado, a ida ao Moodle);
 *  7. senha local confere: inativo → (ida ao Moodle, se ligado) a falha fica
 *     e recusa como senha errada; ativo → regrava o hash se o custo não é 12
 *     e entra (a reserva vira o sucesso);
 *  8. Moodle (se ligado): confere lá o usuário limpo; vínculo automático só
 *     com conta sem senha local, sem outro vínculo e ativa (recusa auditada);
 *  9. senão, a falha (a reserva) fica: "Credenciais inválidas."
 */
import { eq, or, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { settings, users, type Db } from '@unificar/db';
import { normalizarLogin } from '@unificar/shared';
import { registrarAuditoria } from './auditoria';
import { adminForaDoAlcance } from './contas';
import type { AcessoPadrao } from './acessosPadrao';
import { chaveDoTexto, TETO_PRIMEIRO_ACESSO, type LimiteLogin } from './limiteLogin';
import {
  autenticarNoMoodle,
  provisionarDoMoodle,
  usuarioDoMoodle,
  type ConfigMoodle,
  type LinhaUsuario,
} from './moodle';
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
  /** Onde gravar o rehash e o vínculo pelo Moodle: users ou a visão de produção (pdf2-04). */
  tabelaContas?: string;
  /** Acessos padrão das contas criadas pelo Moodle (MOODLE_DEFAULT_ACCESS; DA3). */
  acessosPadrao?: readonly AcessoPadrao[];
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
 * Recebe o usuário já como o Moodle o lê (null: o Moodle não seria consultado).
 */
async function igualarTempoDoMoodle(
  deps: DependenciasLogin,
  loginMoodle: string | null,
  senha: string,
): Promise<void> {
  if (deps.moodle && loginMoodle !== null) await autenticarNoMoodle(deps.moodle, loginMoodle, senha);
}

/**
 * Regrava com custo 12 o hash de quem acabou de entrar com a senha certa,
 * quando o gravado tem outro custo/formato (contas migradas dos sistemas
 * antigos). Sem tocar em password_changed_at: é a mesma senha, as outras
 * sessões continuam. Auth::regravarHashSeAntigo no PHP (L10), com a mesma
 * exceção: senha com byte NUL não é regravada (o PHP não consegue gerar esse
 * hash, e o bcrypt dos dois lados trata o NUL de forma diferente).
 */
async function regravarHashSeAntigo(
  db: Db,
  usuario: LinhaUsuario,
  senha: string,
  tabela: string,
): Promise<void> {
  const antigo = usuario.passwordHash;
  if (!antigo || senha.includes('\0') || !hashPrecisaRegravar(antigo)) return;
  // pdf2-04: a conta de administrador fica como está (o PHP regrava no próximo login dele)
  if (adminForaDoAlcance(tabela, usuario)) return;
  const novo = await gerarHashSenha(senha);
  await db.execute(sql`
    UPDATE ${sql.identifier(tabela)} SET password_hash = ${novo}
     WHERE id = ${usuario.id} AND password_hash = ${antigo}`);
}

/** A conta de um texto de login: por e-mail ou usuário; na colisão, vale o usuário (L5). */
async function contaPeloLogin(db: Db, login: string): Promise<LinhaUsuario | undefined> {
  const [usuario] = await db
    .select()
    .from(users)
    .where(or(eq(users.email, login), eq(users.username, login)))
    .orderBy(sql`(${users.username} = ${login}) DESC`, users.id)
    .limit(1);
  return usuario;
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

  const usuario = await contaPeloLogin(deps.db, login);

  // Um contador por CONTA (e-mail e usuário eram contadores separados) — a
  // mesma chave 'conta:<id>' do PHP, que divide a tabela. Sem conta, o texto
  // com o prefixo próprio 'login:'.
  let chave = usuario ? `conta:${usuario.id}` : chaveDoTexto(login);
  let chaves = [chave];

  // Com o Moodle ligado, o Moodle recebe o usuário como ele mesmo o lê
  // (usuarioDoMoodle) e o palpite conta TAMBÉM na chave desse usuário (a
  // conta local que ele casa, ou 'login:<usuário do Moodle>'): com o texto
  // cru, "jsilva!" entrava no Moodle como "jsilva" numa chave nova a cada
  // variante. Sem conta pelo texto digitado, só a chave do Moodle conta. A
  // conta casada pelo usuário do Moodle é a que o vínculo automático
  // considera. Auth::attempt no PHP.
  let loginMoodle: string | null = null;
  let existenteMoodle = usuario;
  if (deps.moodle) {
    const limpo = usuarioDoMoodle(login, deps.moodle.usuarioEstendido);
    if (limpo !== '') {
      loginMoodle = limpo;
      existenteMoodle = limpo === login ? usuario : await contaPeloLogin(deps.db, limpo);
      const chaveMoodle = existenteMoodle ? `conta:${existenteMoodle.id}` : chaveDoTexto(limpo);
      if (!usuario) chave = chaveMoodle;
      chaves = [...new Set([chave, chaveMoodle])];
    }
  }

  // A falha é gravada ANTES de conferir a senha e a contagem vem depois, já
  // com ela (reservar): conferindo antes e gravando depois, tentativas
  // simultâneas passavam todas pela mesma contagem. Chave (qualquer uma) ou
  // IP no limite → recusa sem contar. A tentativa errada deixa a reserva: ela
  // é a falha.
  const reserva = await deps.limite.reservar(chaves, ip);
  if (reserva.bloqueado) return recusa('bloqueado');

  // A contagem roda para TODO login, exista a conta ou não (é a da reserva),
  // e a recusa é a da senha errada, com o tempo de um bcrypt (e da ida ao
  // Moodle, se ligado): a mensagem própria (e a resposta mais rápida) diziam
  // que o login existe e ainda usa a senha inicial. A reserva conta esta
  // tentativa: mais de 3 = já havia 3.
  const primeiroAcessoBloqueado = (reserva.falhas.get(chave) ?? 0) > TETO_PRIMEIRO_ACESSO;
  if (usuario?.forcePasswordChange && primeiroAcessoBloqueado) {
    await conferirSenha(senha, undefined);
    await igualarTempoDoMoodle(deps, loginMoodle, senha);
    return recusa('invalidas');
  }

  // conferirSenha gasta o tempo de um bcrypt mesmo sem usuário (ver senhas.ts).
  if (await conferirSenha(senha, usuario?.passwordHash)) {
    if (!usuario!.active) {
      // "Usuário desativado" só aparecia com a senha CERTA e a confirmava;
      // a resposta também não pode chegar antes da de uma senha errada.
      await igualarTempoDoMoodle(deps, loginMoodle, senha);
      return recusa('invalidas');
    }
    await regravarHashSeAntigo(deps.db, usuario!, senha, deps.tabelaContas ?? 'users');
    await deps.limite.sucesso(reserva, chave);
    return { ok: true, usuario: usuario! };
  }

  if (deps.moodle && loginMoodle !== null) {
    const m = await autenticarNoMoodle(deps.moodle, loginMoodle, senha);
    if (m) {
      const r = await provisionarDoMoodle(
        deps.db,
        m,
        existenteMoodle ?? null,
        deps.tabelaContas ?? 'users',
        deps.acessosPadrao ?? [],
      );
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
        // Como a conta desativada local: mesma resposta, e a falha (a reserva) conta.
        if (!local.active) return recusa('invalidas');
        // O sucesso apaga as falhas da conta em que a pessoa ENTROU.
        await deps.limite.sucesso(reserva, `conta:${local.id}`);
        return { ok: true, usuario: local };
      }
    }
  }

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
