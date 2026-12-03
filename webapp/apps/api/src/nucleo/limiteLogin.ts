/**
 * Proteção de força bruta no login — porte de Core\RateLimit e de
 * Auth::primeiroAcessoBloqueado, sobre a MESMA tabela login_attempts.
 *
 * Compartilhar a tabela com o PHP é o ponto: as duas telas de login
 * (a antiga e a nova) contam as falhas no mesmo lugar, e alternar entre elas
 * não dobra o número de palpites de ninguém.
 *
 * Semântica (idêntica ao PHP):
 *  - bloqueado se o identificador OU o IP somam LOGIN_MAX_ATTEMPTS (5)
 *    falhas na janela de LOGIN_LOCKOUT_MIN (15) minutos;
 *  - cada tentativa grava DUAS linhas: uma para o identificador e outra
 *    para o IP;
 *  - sucesso apaga as linhas (falhas e sucessos) do identificador e do IP;
 *  - conta de primeiro acesso (force_password_change = 1): teto estrito de
 *    3 falhas por identificador na mesma janela;
 *  - limpeza oportunista (1 em 50) do que tem mais de 2 dias.
 * As datas são do relógio do BANCO (NOW(), CURRENT_TIMESTAMP), como no PHP.
 */
import { randomInt } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { loginAttempts, type Db } from '@unificar/db';

export const TETO_PRIMEIRO_ACESSO = 3;

export class LimiteLogin {
  constructor(
    private readonly db: Db,
    private readonly opcoes: { maxTentativas: number; janelaMin: number },
  ) {}

  private async falhasRecentes(identificador: string): Promise<number> {
    const [linha] = await this.db
      .select({ n: sql<number>`COUNT(*)` })
      .from(loginAttempts)
      .where(
        sql`${loginAttempts.identifier} = ${identificador} AND ${loginAttempts.success} = 0
            AND ${loginAttempts.attemptedAt} > DATE_SUB(NOW(), INTERVAL ${this.opcoes.janelaMin} MINUTE)`,
      );
    return Number(linha?.n ?? 0);
  }

  async bloqueado(identificador: string, ip: string): Promise<boolean> {
    for (const chave of [identificador, ip]) {
      if (chave === '') continue;
      if ((await this.falhasRecentes(chave)) >= this.opcoes.maxTentativas) return true;
    }
    return false;
  }

  async primeiroAcessoBloqueado(identificador: string): Promise<boolean> {
    return (await this.falhasRecentes(identificador)) >= TETO_PRIMEIRO_ACESSO;
  }

  /**
   * Uma linha só, sem a do IP — para limites que não são de login (a senha
   * atual na troca de senha): um palpite errado ali não deve bloquear o IP
   * de um setor inteiro atrás do mesmo NAT, e um acerto não deve zerar as
   * falhas de login de mais ninguém.
   */
  async registrarSoChave(identificador: string, sucesso: boolean): Promise<void> {
    await this.db.insert(loginAttempts).values({ identifier: identificador, success: sucesso });
    if (sucesso) {
      await this.db.delete(loginAttempts).where(sql`${loginAttempts.identifier} = ${identificador}`);
    }
  }

  async registrar(identificador: string, ip: string, sucesso: boolean): Promise<void> {
    await this.db.insert(loginAttempts).values([
      { identifier: identificador, success: sucesso },
      { identifier: ip, success: sucesso },
    ]);
    if (sucesso) {
      await this.db
        .delete(loginAttempts)
        .where(sql`${loginAttempts.identifier} IN (${identificador}, ${ip})`);
    }
    if (randomInt(1, 51) === 1) {
      await this.db
        .delete(loginAttempts)
        .where(sql`${loginAttempts.attemptedAt} < DATE_SUB(NOW(), INTERVAL 2 DAY)`);
    }
  }
}
