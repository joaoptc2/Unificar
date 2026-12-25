/**
 * Onde o Node grava as credenciais e o vínculo das contas (achado pdf2-04) e
 * o GravadorDeContas da etapa 3 (docs/porte-administracao.md AD113–AD117,
 * decisão DA2).
 *
 * Em produção (DB_CONTAS_PELA_VISAO=1, deploy/vps/webapp/webapp.env.modelo)
 * o usuário do MariaDB do Node não tem UPDATE em users.password_hash, e-mail
 * nem no vínculo pelo Moodle: grava pela visão unificar_webapp_contas
 * (deploy/vps/mariadb/webapp-visoes.sql), que não enxerga administradores.
 * Quem tivesse SQL no Node não troca mais a senha (nem o e-mail, nem o
 * vínculo) de um administrador. O código confere antes — a conta de
 * administrador recebe a recusa com mensagem — e a visão garante no banco.
 *
 * Fora de produção (os testes e o desenvolvimento, com o usuário root do
 * banco local), a mesma gravação vai direto em users; o caminho da visão é
 * exercitado em test/integracao/usuario-do-banco.test.ts, com SÓ os
 * privilégios de produção, e no ensaio local do VPS.
 *
 * GravadorDeContas (AD117): toda gravação de conta da etapa 3 (perfil, 2FA,
 * recuperação, usuários) passa por um gravador só, com três modos:
 *  - 'visao'        produção: pela visão, sem administradores e sem o papel;
 *  - 'direto'       testes e desenvolvimento: direto em users (como o PHP);
 *  - 'privilegiado' só o comando unificar-contas (contas.ts), com a conta do
 *                   MariaDB que o Node não tem: alcança administradores.
 * A opção (a) do dono (visão com administradores e a troca na rota exigindo
 * a senha atual e o 2FA de quem age) é trocar o gravador da API por um que
 * alcance administradores e ligar a rota credenciais-de-admin (padrão a
 * confirmar pelo dono; DA2).
 */
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import type { Config } from '../config';

export const VISAO_DE_CONTAS = 'unificar_webapp_contas';

/** A tabela (ou visão) das gravações de credencial e vínculo. */
export function tabelaDeContas(config: Pick<Config, 'DB_CONTAS_PELA_VISAO'>): string {
  return config.DB_CONTAS_PELA_VISAO ? VISAO_DE_CONTAS : 'users';
}

/** A conta é de administrador e a gravação passaria pela visão (que não a enxerga)? */
export function adminForaDoAlcance(tabela: string, conta: { isAdmin: boolean }): boolean {
  return tabela === VISAO_DE_CONTAS && conta.isAdmin;
}

export type ModoGravador = 'visao' | 'direto' | 'privilegiado';

/**
 * As colunas de conta que a etapa 3 grava (porte-administracao.md §8) e as
 * que a anonimização do RH zera (avatar, cargo, setor e o vínculo pelo
 * Moodle: XR30 de docs/porte-rh.md, seg1-03 da revisão 1).
 */
export type ColunaConta =
  | 'name'
  | 'username'
  | 'email'
  | 'phone'
  | 'password_hash'
  | 'force_password_change'
  | 'active'
  | 'two_factor_secret'
  | 'two_factor_enabled'
  | 'avatar'
  | 'job_title'
  | 'sector'
  | 'moodle_user_id'
  | 'auth_source'
  | 'is_admin';

const COLUNAS: readonly ColunaConta[] = [
  'name',
  'username',
  'email',
  'phone',
  'password_hash',
  'force_password_change',
  'active',
  'two_factor_secret',
  'two_factor_enabled',
  'avatar',
  'job_title',
  'sector',
  'moodle_user_id',
  'auth_source',
  'is_admin',
];

export interface GravadorDeContas {
  modo: ModoGravador;
  /** users ou a visão de contas. */
  tabela: string;
  /** O gravador alcança esta conta? (a visão não enxerga administradores) */
  alcanca(conta: { isAdmin: boolean }): boolean;
  /** Grava o papel de administrador (is_admin)? Nunca pela visão. */
  gravaPapel: boolean;
}

function gravador(modo: ModoGravador): GravadorDeContas {
  const tabela = modo === 'visao' ? VISAO_DE_CONTAS : 'users';
  return {
    modo,
    tabela,
    alcanca: (conta) => modo !== 'visao' || !conta.isAdmin,
    gravaPapel: modo !== 'visao',
  };
}

export const VISAO_DE_REDEFINICOES = 'unificar_webapp_redefinicoes';

/**
 * Onde o pedido de redefinição de senha é gravado (carga_deploy2-02): com o
 * gravador pela visão, pela unificar_webapp_redefinicoes, que não aceita
 * pedido para administrador nem validade maior que 30 minutos
 * (deploy/vps/mariadb/webapp-visoes.sql); nos outros modos, password_resets.
 */
export function tabelaDeRedefinicoes(g: Pick<GravadorDeContas, 'modo'>): string {
  return g.modo === 'visao' ? VISAO_DE_REDEFINICOES : 'password_resets';
}

/** O gravador da API: pela visão em produção, direto nos testes e no desenvolvimento. */
export function gravadorDaApi(config: Pick<Config, 'DB_CONTAS_PELA_VISAO'>): GravadorDeContas {
  return gravador(config.DB_CONTAS_PELA_VISAO ? 'visao' : 'direto');
}

/** O gravador do comando unificar-contas (conta do MariaDB fora do alcance do Node). */
export function gravadorPrivilegiado(): GravadorDeContas {
  return gravador('privilegiado');
}

/** Gravação recusada pelo gravador (conta ou coluna fora do alcance dele). */
export class ContaForaDoAlcance extends Error {
  constructor() {
    super('conta de administrador fora do alcance deste gravador');
    this.name = 'ContaForaDoAlcance';
  }
}

export interface MudancasDeConta {
  campos: Partial<Record<ColunaConta, string | number | null>>;
  /** Grava password_changed_at = NOW() (a época que derruba as sessões). */
  marcarEpoca?: boolean;
}

/**
 * UPDATE de uma conta pelo gravador: só as colunas conhecidas, nunca is_admin
 * pela visão. Devolve as linhas afetadas (0 = a visão não enxergou a conta).
 * `db` pode ser o de uma transação.
 */
export async function atualizarConta(
  db: Db,
  g: GravadorDeContas,
  id: number,
  m: MudancasDeConta,
): Promise<number> {
  const partes: SQL[] = [];
  for (const [coluna, valor] of Object.entries(m.campos) as [ColunaConta, string | number | null][]) {
    if (!COLUNAS.includes(coluna)) throw new Error(`coluna de conta desconhecida: ${coluna}`);
    if (coluna === 'is_admin' && !g.gravaPapel) throw new ContaForaDoAlcance();
    partes.push(sql`${sql.identifier(coluna)} = ${valor}`);
  }
  if (m.marcarEpoca) partes.push(sql`password_changed_at = NOW()`);
  if (partes.length === 0) return 0;
  const r = await db.execute(
    sql`UPDATE ${sql.identifier(g.tabela)} SET ${sql.join(partes, sql`, `)} WHERE id = ${id}`,
  );
  const cabecalho = (Array.isArray(r) ? r[0] : r) as { affectedRows?: number };
  return cabecalho?.affectedRows ?? 0;
}

/**
 * Os pedidos de redefinição de senha ainda pendentes da conta deixam de valer
 * (seg1-01, complemento da XA4). Chamada em todo ponto que muda a credencial,
 * o canal de recuperação ou a ativação da conta: a troca pela própria pessoa,
 * a redefinição pelo link, a gravação do administrador com senha nova, e-mail
 * novo ou mudança de ativação, a desativação e os subcomandos senha, dados
 * --email, ativar e desativar do unificar-contas. Sem isso, um link
 * interceptado (ou enviado ao e-mail antigo) continuava valendo por até 30
 * minutos depois da troca — o PHP faz o mesmo (password_save e o user_save
 * do admin.php não tocam em password_resets; PDA20). Devolve quantos pedidos
 * caíram. `db` pode ser o de uma transação.
 */
export async function invalidarPedidosDeRedefinicao(db: Db, userId: number): Promise<number> {
  const r = await db.execute(
    sql`UPDATE password_resets SET used_at = NOW() WHERE user_id = ${userId} AND used_at IS NULL`,
  );
  const cabecalho = (Array.isArray(r) ? r[0] : r) as { affectedRows?: number };
  return cabecalho?.affectedRows ?? 0;
}
