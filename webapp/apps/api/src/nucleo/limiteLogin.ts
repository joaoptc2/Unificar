/**
 * Proteção de força bruta no login — porte de Core\RateLimit e de
 * Auth::primeiroAcessoBloqueado, sobre a MESMA tabela login_attempts.
 *
 * Compartilhar a tabela com o PHP é o ponto: as duas telas de login
 * (a antiga e a nova) contam as falhas no mesmo lugar, e alternar entre elas
 * não dobra o número de palpites de ninguém.
 *
 * Semântica (idêntica ao PHP corrigido em 07/12/2026, itens L3/L4/L8 de
 * docs/analise-comportamentos-legado.md):
 *  - chaves: a conta ('conta:<id>', ou chaveDoTexto(texto digitado) quando
 *    não casa com nenhuma conta), o IP, '2fa:<id>' e 'senha:<id>' — todas
 *    com prefixo fixo do sistema;
 *  - bloqueado se a chave soma LOGIN_MAX_ATTEMPTS (5) falhas, OU o IP soma
 *    LOGIN_MAX_ATTEMPTS_IP (100) falhas, na janela de LOGIN_LOCKOUT_MIN (15)
 *    minutos. O teto do IP é bem mais alto porque o hospital inteiro sai
 *    por um IP só (NAT); IPs/redes de LOGIN_IP_EXEMPT ficam sem ele (o limite
 *    da chave continua valendo);
 *  - cada tentativa grava DUAS linhas: uma para a chave e outra para o IP;
 *  - sucesso apaga só as linhas da CHAVE — apagar também as do IP deixava
 *    quem tem uma conta válida zerar o contador do IP a cada login próprio;
 *  - conta de primeiro acesso (force_password_change = 1): teto estrito de
 *    3 falhas por chave na mesma janela;
 *  - limpeza oportunista (1 em 50) do que tem mais de 2 dias.
 * As datas são do relógio do BANCO (NOW(), CURRENT_TIMESTAMP), como no PHP.
 */
import { randomInt } from 'node:crypto';
import { isIP, type BlockList } from 'node:net';
import { sql } from 'drizzle-orm';
import { loginAttempts, type Db } from '@unificar/db';
import { listaDeIpsIsentos } from './ipsIsentos';

export const TETO_PRIMEIRO_ACESSO = 3;

/** identifier é VARCHAR(190); 'login:' ocupa 6. */
const MAX_CARACTERES_DO_TEXTO = 184;

/**
 * Chave do texto digitado que não casa com conta nenhuma: 'login:' + até 184
 * caracteres (code points, como o VARCHAR do banco e o mb_substr do PHP) —
 * a mesma de Auth::chaveDoTexto no PHP.
 *
 * O prefixo fixo é o que impede o texto de virar a chave de outra pessoa.
 * Recusar ':' não bastava: a collation de login_attempts (utf8mb4_unicode_ci)
 * iguala a ':' o dois-pontos de largura total (U+FF1A) e o pequeno (U+FE55), e
 * "conta：<id>", "2fa：<id>" ou "senha：<id>" contavam nas chaves internas —
 * travavam o login, o 2º fator e a troca de senha de qualquer conta só pelo
 * id. "login:..." nenhuma comparação iguala a "conta:", "2fa:", "senha:" ou a
 * um IP. O corte evita o erro do banco com texto longo.
 */
export function chaveDoTexto(login: string): string {
  return `login:${Array.from(login).slice(0, MAX_CARACTERES_DO_TEXTO).join('')}`;
}
/** security.login_max_attempts_ip do PHP (etapa 1: alto, para medir). */
export const MAX_TENTATIVAS_IP_PADRAO = 100;

export interface OpcoesLimite {
  maxTentativas: number;
  janelaMin: number;
  /** Teto do IP; padrão MAX_TENTATIVAS_IP_PADRAO. */
  maxTentativasIp?: number;
  /** IPs/redes sem o teto do IP (LOGIN_IP_EXEMPT); padrão: nenhum. */
  ipsIsentos?: BlockList;
}

export class LimiteLogin {
  constructor(
    private readonly db: Db,
    private readonly opcoes: OpcoesLimite,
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

  /** O IP está em LOGIN_IP_EXEMPT? */
  ipIsento(ip: string): boolean {
    const lista = this.opcoes.ipsIsentos;
    if (!lista || ip === '') return false;
    const versao = isIP(ip);
    if (versao === 0) return false;
    return lista.check(ip, versao === 4 ? 'ipv4' : 'ipv6');
  }

  /** Chave com 5 falhas OU IP (não isento) com o teto do IP. IP vazio = só a chave. */
  async bloqueado(identificador: string, ip: string): Promise<boolean> {
    const pares: [string, number][] = [[identificador, this.opcoes.maxTentativas]];
    if (ip !== '' && !this.ipIsento(ip)) {
      pares.push([ip, this.opcoes.maxTentativasIp ?? MAX_TENTATIVAS_IP_PADRAO]);
    }
    for (const [chave, limite] of pares) {
      if (chave === '') continue;
      if ((await this.falhasRecentes(chave)) >= limite) return true;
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
   * falhas de login de mais ninguém. Mesma semântica do RateLimit::recordKey.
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
      // Só as linhas da chave: apagar as do IP deixava uma conta válida zerar
      // o contador do IP usado contra as contas dos outros.
      await this.db.delete(loginAttempts).where(sql`${loginAttempts.identifier} = ${identificador}`);
    }
    if (randomInt(1, 51) === 1) {
      await this.db
        .delete(loginAttempts)
        .where(sql`${loginAttempts.attemptedAt} < DATE_SUB(NOW(), INTERVAL 2 DAY)`);
    }
  }
}

/** O limite com os valores da configuração (as rotas de entrada e de conta usam o mesmo). */
export function limiteDaConfig(
  db: Db,
  config: {
    LOGIN_MAX_ATTEMPTS: number;
    LOGIN_LOCKOUT_MIN: number;
    LOGIN_MAX_ATTEMPTS_IP: number;
    LOGIN_IP_EXEMPT: string;
  },
): LimiteLogin {
  return new LimiteLogin(db, {
    maxTentativas: config.LOGIN_MAX_ATTEMPTS,
    janelaMin: config.LOGIN_LOCKOUT_MIN,
    maxTentativasIp: config.LOGIN_MAX_ATTEMPTS_IP,
    ipsIsentos: listaDeIpsIsentos(config.LOGIN_IP_EXEMPT),
  });
}
