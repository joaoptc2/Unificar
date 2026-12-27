/**
 * Sessões em Redis, com store próprio (sem @fastify/session): o formato do
 * registro é o da sessão do app e precisa ficar sob nosso controle. Nenhum
 * outro sistema o lê (no dia da virada cada pessoa entra de novo, uma vez:
 * docs/migracao-total.md, §6, itens 1 e 7).
 *
 * Chaves (todas sob o REDIS_PREFIX da instalação):
 *   sess:<h>              hash { dados: JSON da sessão, atividade: ms do último
 *                         uso }; TTL = inatividade (renovado a cada uso). A
 *                         atividade fica num campo à parte para que o "toque"
 *                         de cada requisição não regrave os dados: duas
 *                         requisições simultâneas não desfazem uma a gravação
 *                         da outra (ex.: a época de senha renovada na troca).
 *   user:<id>:sessions    conjunto dos <h> de um usuário (revogar todas)
 *   pre2fa:<h>            login pela metade, à espera do segundo fator (5 min)
 *
 * <h> é o HMAC-SHA256 do ID com o SESSION_SECRET, nunca o ID em si: quem ler
 * o Redis (um dump de backup, um acesso indevido ao serviço) não sai com
 * cookies prontos para uso. O cookie leva o ID; o Redis só conhece o HMAC.
 *
 * Regras herdadas de Core\Session/Core\Auth:
 *  - inatividade de 8 h (security.session_lifetime);
 *  - ID novo a cada login (anti-fixation) — aqui o login sempre CRIA uma
 *    sessão nova e destrói a que o cookie trazia;
 *  - logout destrói.
 * Acréscimo: teto absoluto (SESSION_MAX_SECONDS), que o PHP não tinha.
 */
import { createHmac, randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';

export interface DadosSessao {
  v: 1;
  userId: number;
  nome: string;
  email: string;
  avatar: string | null;
  /** login_time do PHP (segundos). */
  loginEm: number;
  /** pwd_epoch: UNIX_TIMESTAMP(password_changed_at) no login (relógio do banco). */
  pwdEpoch: number;
  /** _backup_epoch: settings['security.session_epoch'] quando a sessão nasceu. */
  backupEpoch: number;
  /** hospital_id/hospital_name: compatibilidade com módulos legados. */
  hospitalId: number;
  hospitalNome: string;
  /** Token CSRF sincronizado (64 hex, como bin2hex(random_bytes(32)) no PHP). */
  csrf: string;
  /** Milissegundos. */
  criadaEm: number;
  ultimaAtividade: number;
  /**
   * Setor em foco dos Documentos (o $_SESSION['doc_sector_id'] do PHP; 0 ou
   * ausente = todos). Revalidado a cada pedido do módulo
   * (modulos/documentos/escopo.ts).
   */
  setorDocumentos?: number;
}

export type NovaSessao = Omit<DadosSessao, 'v' | 'csrf' | 'criadaEm' | 'ultimaAtividade'>;

export interface OpcoesSessao {
  inatividadeSeg: number;
  tetoSeg: number;
  /** Relógio injetável (testes de expiração). Milissegundos. */
  agora?: () => number;
}

const FORMATO_ID = /^[A-Za-z0-9_-]{43}$/;
const TTL_PRE2FA_SEG = 300;

// Atualiza um campo do hash e renova o TTL — só se a sessão ainda existir.
// Sem a condição, um toque logo depois da expiração recriaria um registro
// pela metade.
const SCRIPT_ATUALIZAR_SE_EXISTIR = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
redis.call('PEXPIRE', KEYS[1], ARGV[3])
return 1
`;

// Meu espaço (etapa 8): grava o campo extra só numa sessão viva (com 'dados').
const SCRIPT_EXTRA_SE_VIVA = `
if redis.call('HEXISTS', KEYS[1], 'dados') == 0 then return 0 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
return 1
`;

type Persistido = Omit<DadosSessao, 'ultimaAtividade'>;

function separar(s: DadosSessao): { dados: string; atividade: string } {
  const { ultimaAtividade, ...resto } = s;
  return { dados: JSON.stringify(resto satisfies Persistido), atividade: String(ultimaAtividade) };
}

export class ArmazemSessoes {
  private readonly agora: () => number;

  constructor(
    private readonly redis: Redis,
    private readonly segredo: string,
    private readonly opcoes: OpcoesSessao,
  ) {
    this.agora = opcoes.agora ?? Date.now;
  }

  private hash(id: string): string {
    return createHmac('sha256', this.segredo).update(id).digest('hex');
  }

  /**
   * Chave estável da sessão para registros amarrados a ela (o segredo do 2FA
   * em configuração, nucleo/doisFatores.ts): o mesmo HMAC das chaves sess:,
   * nunca o ID do cookie.
   */
  chaveDaSessao(id: string): string {
    return this.hash(id);
  }

  private ttlMs(s: DadosSessao, agora: number): number {
    const restanteTeto = s.criadaEm + this.opcoes.tetoSeg * 1000 - agora;
    return Math.max(1, Math.min(this.opcoes.inatividadeSeg * 1000, restanteTeto));
  }

  async criar(dados: NovaSessao): Promise<{ id: string; sessao: DadosSessao }> {
    const id = randomBytes(32).toString('base64url');
    const agora = this.agora();
    const sessao: DadosSessao = {
      v: 1,
      ...dados,
      csrf: randomBytes(32).toString('hex'),
      criadaEm: agora,
      ultimaAtividade: agora,
    };
    const h = this.hash(id);
    const conjunto = `user:${dados.userId}:sessions`;
    await this.redis
      .multi()
      .hset(`sess:${h}`, separar(sessao))
      .pexpire(`sess:${h}`, this.ttlMs(sessao, agora))
      .sadd(conjunto, h)
      .expire(conjunto, this.opcoes.tetoSeg)
      .exec();
    return { id, sessao };
  }

  /**
   * Lê a sessão e marca a atividade. Devolve null (e apaga) se o ID não
   * existe, está malformado ou passou da inatividade ou do teto absoluto.
   * As duas expirações são conferidas aqui, e não só pelo TTL do Redis, para
   * que valham também com o relógio dos testes.
   *
   * `renovar: false` lê sem marcar a atividade nem renovar o TTL (XN3 de
   * docs/porte-nucleo.md): o sino pergunta sozinho a cada poucos segundos, e
   * uma aba esquecida num computador de setor não pode manter a sessão viva.
   */
  async ler(id: string | undefined, opcoes: { renovar?: boolean } = {}): Promise<DadosSessao | null> {
    if (!id || !FORMATO_ID.test(id)) return null;
    const h = this.hash(id);
    const bruto = await this.redis.hgetall(`sess:${h}`);
    if (!bruto.dados) {
      if (Object.keys(bruto).length > 0) await this.redis.del(`sess:${h}`);
      return null;
    }
    let s: DadosSessao;
    try {
      s = { ...(JSON.parse(bruto.dados) as Persistido), ultimaAtividade: Number(bruto.atividade) };
    } catch {
      await this.redis.del(`sess:${h}`);
      return null;
    }
    const agora = this.agora();
    if (
      s.v !== 1 ||
      agora - s.ultimaAtividade > this.opcoes.inatividadeSeg * 1000 ||
      agora - s.criadaEm > this.opcoes.tetoSeg * 1000
    ) {
      await this.apagarPorHash(h, s.userId);
      return null;
    }
    if (opcoes.renovar === false) return s;
    s.ultimaAtividade = agora;
    await this.redis.eval(
      SCRIPT_ATUALIZAR_SE_EXISTIR,
      1,
      `sess:${h}`,
      'atividade',
      agora,
      this.ttlMs(s, agora),
    );
    return s;
  }

  /** Regrava os dados da sessão (ex.: época de senha renovada depois da troca). */
  async gravar(id: string, s: DadosSessao): Promise<void> {
    const agora = this.agora();
    await this.redis.eval(
      SCRIPT_ATUALIZAR_SE_EXISTIR,
      1,
      `sess:${this.hash(id)}`,
      'dados',
      separar(s).dados,
      this.ttlMs(s, agora),
    );
  }

  async destruir(id: string | undefined): Promise<void> {
    if (!id || !FORMATO_ID.test(id)) return;
    const h = this.hash(id);
    const bruto = await this.redis.hget(`sess:${h}`, 'dados');
    let userId: number | null = null;
    if (bruto) {
      try {
        userId = (JSON.parse(bruto) as Persistido).userId;
      } catch {
        // registro corrompido: apaga do mesmo jeito
      }
    }
    await this.apagarPorHash(h, userId);
  }

  private async apagarPorHash(h: string, userId: number | null): Promise<void> {
    const m = this.redis.multi().del(`sess:${h}`);
    if (userId !== null) m.srem(`user:${userId}:sessions`, h);
    await m.exec();
  }

  /**
   * Derruba todas as sessões de um usuário, exceto (opcionalmente) a atual.
   * É o que a troca de senha faz com os outros dispositivos — além da época
   * de senha, que já as invalidaria na próxima requisição.
   */
  async destruirTodasDoUsuario(userId: number, excetoId?: string): Promise<number> {
    const conjunto = `user:${userId}:sessions`;
    const manter = excetoId && FORMATO_ID.test(excetoId) ? this.hash(excetoId) : null;
    const hashes = await this.redis.smembers(conjunto);
    const derrubar = hashes.filter((h) => h !== manter);
    if (derrubar.length === 0) return 0;
    const m = this.redis.multi();
    for (const h of derrubar) {
      m.del(`sess:${h}`);
      m.srem(conjunto, h);
    }
    await m.exec();
    return derrubar.length;
  }

  // ---- Meu espaço e Assistente (etapa 8): início -------------------------
  // Um campo extra por sessão (docs/porte-meu-espaco.md §3.6, DMS4): a senha
  // da caixa de e-mail pessoal, já cifrada por quem chama, no MESMO hash da
  // sessão — morre com ela (logout, expiração, troca de senha que derruba as
  // sessões). Gravado só com a sessão viva (o HSET num hash que não existe
  // criaria uma chave sem prazo); não mexe no prazo nem na atividade.

  private static readonly FORMATO_CAMPO_EXTRA = /^[a-z0-9_]{1,40}$/;

  private chaveExtra(id: string, campo: string): { chave: string; campo: string } | null {
    if (!FORMATO_ID.test(id) || !ArmazemSessoes.FORMATO_CAMPO_EXTRA.test(campo)) return null;
    return { chave: `sess:${this.hash(id)}`, campo: `x:${campo}` };
  }

  /** Grava o campo extra se a sessão existe; devolve false quando não existe. */
  async gravarExtra(id: string, campo: string, valor: string): Promise<boolean> {
    const k = this.chaveExtra(id, campo);
    if (!k) return false;
    const r = await this.redis.eval(SCRIPT_EXTRA_SE_VIVA, 1, k.chave, k.campo, valor);
    return Number(r) === 1;
  }

  async lerExtra(id: string, campo: string): Promise<string | null> {
    const k = this.chaveExtra(id, campo);
    if (!k) return null;
    return this.redis.hget(k.chave, k.campo);
  }

  async apagarExtra(id: string, campo: string): Promise<void> {
    const k = this.chaveExtra(id, campo);
    if (k) await this.redis.hdel(k.chave, k.campo);
  }
  // ---- Meu espaço e Assistente (etapa 8): fim ----------------------------

  // ---- Login pela metade (senha certa, falta o segundo fator) ----------
  // No PHP isto vivia na própria sessão ($_SESSION['2fa_pending_user_id']).
  // Aqui é um registro separado e curto: nenhuma sessão com usuário existe
  // antes do segundo fator, nem por um instante.

  async criarPendente2fa(userId: number): Promise<string> {
    const id = randomBytes(32).toString('base64url');
    await this.redis.set(
      `pre2fa:${this.hash(id)}`,
      JSON.stringify({ userId, em: this.agora() }),
      'EX',
      TTL_PRE2FA_SEG,
    );
    return id;
  }

  async lerPendente2fa(id: string | undefined): Promise<{ userId: number } | null> {
    if (!id || !FORMATO_ID.test(id)) return null;
    const bruto = await this.redis.get(`pre2fa:${this.hash(id)}`);
    if (!bruto) return null;
    const p = JSON.parse(bruto) as { userId: number; em: number };
    // A mesma janela do PHP: 300 s desde a senha.
    if (this.agora() - p.em > TTL_PRE2FA_SEG * 1000) {
      await this.apagarPendente2fa(id);
      return null;
    }
    return { userId: p.userId };
  }

  async apagarPendente2fa(id: string | undefined): Promise<void> {
    if (!id || !FORMATO_ID.test(id)) return;
    await this.redis.del(`pre2fa:${this.hash(id)}`);
  }
}
