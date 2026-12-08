/**
 * Proteção de força bruta no login — porte de Core\RateLimit (e da trava de
 * 3 da conta de primeiro acesso), sobre a MESMA tabela login_attempts.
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
 *    minutos, contadas antes desta tentativa. O teto do IP é bem mais alto
 *    porque o hospital inteiro sai por um IP só (NAT); IPs/redes de
 *    LOGIN_IP_EXEMPT ficam sem ele (o limite da chave continua valendo);
 *  - cada tentativa de login grava uma linha por chave e uma do IP;
 *  - sucesso apaga só as linhas da CHAVE — apagar também as do IP deixava
 *    quem tem uma conta válida zerar o contador do IP a cada login próprio;
 *  - conta de primeiro acesso (force_password_change = 1): teto estrito de
 *    3 falhas por chave na mesma janela;
 *  - limpeza oportunista (1 em 50) do que tem mais de 2 dias;
 *  - o login, o 2º fator e a troca de senha RESERVAM a tentativa (reservar):
 *    a falha é gravada antes de conferir a senha e a contagem vem depois, já
 *    com ela — RateLimit::reservar no PHP.
 * As datas são do relógio do BANCO (NOW(), CURRENT_TIMESTAMP), como no PHP.
 */
import { randomInt } from 'node:crypto';
import { inArray, sql } from 'drizzle-orm';
import { loginAttempts, type Db } from '@unificar/db';
import { listaDeIpsIsentos, type IpsIsentos } from './ipsIsentos';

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
  ipsIsentos?: IpsIsentos;
}

/** Uma tentativa reservada (ver LimiteLogin.reservar). */
export interface Reserva {
  /** ids das linhas provisórias das chaves. */
  ids: number[];
  /** id da linha provisória do IP (null sem a linha do IP). */
  idIp: number | null;
  /** O IP da reserva (null sem a linha do IP). */
  ip: string | null;
  /** Por chave, as falhas na janela contando esta tentativa. */
  falhas: Map<string, number>;
  bloqueado: boolean;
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

  /** O IP está em LOGIN_IP_EXEMPT? IPv4 só contra itens IPv4, IPv6 só contra IPv6 (ver IpsIsentos). */
  ipIsento(ip: string): boolean {
    const lista = this.opcoes.ipsIsentos;
    if (!lista || ip === '') return false;
    return lista.isento(ip);
  }

  /**
   * Reserva uma tentativa antes de conferir a senha (ou o código): grava a
   * falha — uma linha por chave e, com o IP (ip !== null), uma do IP — e só
   * então conta, já com ela. Conferindo antes e gravando depois
   * (bloqueado → conferirSenha → registrar), requisições simultâneas liam a
   * mesma contagem e passavam todas: 30 senhas erradas em paralelo contra uma
   * conta tiveram todas a senha conferida, com o limite de 5. Contando depois
   * do INSERT, a 6ª requisição vê pelo menos 6 linhas, seja qual for a
   * ordem. RateLimit::reservar no PHP, sobre a mesma tabela.
   *
   * Bloqueada (alguma chave passou de LOGIN_MAX_ATTEMPTS, ou o IP não isento
   * passou do teto do IP), a reserva é desfeita: a recusa por bloqueio não
   * conta. Depois, a tentativa errada deixa as linhas (elas são a falha); a
   * certa chama sucesso().
   */
  async reservar(chaves: string[], ip: string | null): Promise<Reserva> {
    const unicas = [...new Set(chaves.filter((c) => c !== ''))];
    const ids: number[] = [];
    for (const chave of unicas) {
      const [res] = await this.db.insert(loginAttempts).values({ identifier: chave, success: false });
      ids.push(res.insertId);
    }
    let idIp: number | null = null;
    if (ip !== null) {
      // Como sempre: a linha do IP é gravada mesmo sem IP (texto vazio).
      const [res] = await this.db.insert(loginAttempts).values({ identifier: ip, success: false });
      idIp = res.insertId;
    }

    const falhas = new Map<string, number>();
    let bloqueado = false;
    for (const chave of unicas) {
      const n = await this.falhasRecentes(chave);
      falhas.set(chave, n);
      if (n > this.opcoes.maxTentativas) bloqueado = true;
    }
    if (
      ip !== null &&
      ip !== '' &&
      !this.ipIsento(ip) &&
      (await this.falhasRecentes(ip)) > (this.opcoes.maxTentativasIp ?? MAX_TENTATIVAS_IP_PADRAO)
    ) {
      bloqueado = true;
    }

    const reserva: Reserva = { ids, idIp, ip, falhas, bloqueado };
    if (bloqueado) await this.desfazer(reserva);
    if (randomInt(1, 51) === 1) {
      await this.db
        .delete(loginAttempts)
        .where(sql`${loginAttempts.attemptedAt} < DATE_SUB(NOW(), INTERVAL 2 DAY)`);
    }
    return reserva;
  }

  /**
   * Tentativa certa: a linha do IP vira sucesso e TODAS as linhas da chave da
   * conta em que a pessoa entrou somem; as provisórias das outras chaves
   * saem também. As falhas do IP ficam (L3). RateLimit::sucesso no PHP.
   */
  async sucesso(reserva: Reserva, chaveDaConta: string): Promise<void> {
    // A falha provisória do IP sai e entra uma linha de sucesso (DELETE +
    // INSERT): o usuário do banco do app novo não tem UPDATE em
    // login_attempts (deploy/vps/mariadb/webapp-privilegios.txt).
    await this.desfazer(reserva);
    if (reserva.ip !== null) {
      await this.db.insert(loginAttempts).values({ identifier: reserva.ip, success: true });
    }
    await this.db.delete(loginAttempts).where(sql`${loginAttempts.identifier} = ${chaveDaConta}`);
  }

  /** Apaga as linhas da reserva: a tentativa não conta (bloqueio; senha atual certa na troca). */
  async desfazer(reserva: Reserva): Promise<void> {
    const ids = reserva.idIp === null ? reserva.ids : [...reserva.ids, reserva.idIp];
    if (ids.length > 0) await this.db.delete(loginAttempts).where(inArray(loginAttempts.id, ids));
  }

  /**
   * Uma linha só, sem a do IP, para a troca de senha concluída: o acerto
   * apaga as falhas da chave "senha:<id>". Mesma semântica do
   * RateLimit::recordKey.
   */
  async registrarSoChave(identificador: string, sucesso: boolean): Promise<void> {
    await this.db.insert(loginAttempts).values({ identifier: identificador, success: sucesso });
    if (sucesso) {
      await this.db.delete(loginAttempts).where(sql`${loginAttempts.identifier} = ${identificador}`);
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
