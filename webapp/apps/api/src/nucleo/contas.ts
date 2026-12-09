/**
 * Onde o Node grava as credenciais e o vínculo das contas (achado pdf2-04).
 *
 * Em produção (DB_CONTAS_PELA_VISAO=1, deploy/vps/webapp/webapp.env.modelo)
 * o usuário do MariaDB do Node não tem UPDATE em users.password_hash, e-mail
 * nem no vínculo pelo Moodle: grava pela visão unificar_webapp_contas
 * (deploy/vps/mariadb/webapp-visoes.sql), que não enxerga administradores.
 * Quem tivesse SQL no Node não troca mais a senha (nem o e-mail, nem o
 * vínculo) de um administrador do PHP. O código confere antes — a conta de
 * administrador recebe a recusa com mensagem — e a visão garante no banco.
 *
 * Fora de produção (os testes e o desenvolvimento, com o usuário root do
 * banco local), a mesma gravação vai direto em users; o caminho da visão é
 * exercitado em test/integracao/usuario-do-banco.test.ts, com SÓ os
 * privilégios de produção, e no ensaio local do VPS.
 */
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
