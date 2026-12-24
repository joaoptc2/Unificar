/**
 * Presença, status escolhido e "digitando" do chat no Redis
 * (docs/porte-chat.md §3.4, XC8). O PHP guardava o status em chat_presence
 * (preso em "online" quando a aba morria sem avisar, PDC9) e o "digitando"
 * em arquivos JSON (que não servem a mais de um processo). Aqui:
 *
 *  - `chat:vivo:<pessoa>` (90 s): renovada pelo polling e pelo pulso; sem
 *    ela, a pessoa está offline, qualquer que seja o status escolhido;
 *  - `chat:status:<pessoa>` (30 dias): online, away ou dnd — o "Não
 *    perturbe" sobrevive ao recarregar (PDC10). Escolher `offline` (o
 *    sair da página) só apaga a `vivo`;
 *  - `chat:visto:<pessoa>` (60 s, SET NX): a trava de um minuto do
 *    last_seen_at, como a sessão do PHP fazia (User::updateLastSeen);
 *  - `chat:digitando:<canal>`: conjunto ordenado pessoa → fim da validade.
 *
 * chat_presence continua gravada no formato do PHP (status ao escolher,
 * last_seen_at a cada minuto), para o PHP enquanto ele é o sistema. Sem prazo
 * de retorno (decisão de 23/12/2026; docs/porte-chat.md §19.9), a gravação
 * pode sair depois da virada, passada a contingência R2, se nada do app ler a
 * tabela. Nenhum nome vai para o Redis: só ids.
 */
import { sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { Db } from '@unificar/db';
import type { Chat } from '@unificar/shared';

type Presenca = Chat.Presenca;
type Escolhido = 'online' | 'away' | 'dnd';

export const SEGUNDOS_VIVO = 90;
export const SEGUNDOS_STATUS = 30 * 24 * 3600;
export const SEGUNDOS_VISTO = 60;
/** "Digitando" vale 6 s (a tela renova a cada 3 s enquanto há texto). */
export const MS_DIGITANDO = 6000;
const SEGUNDOS_CHAVE_DIGITANDO = 10;

const chaveVivo = (u: number) => `chat:vivo:${u}`;
const chaveStatus = (u: number) => `chat:status:${u}`;
const chaveVisto = (u: number) => `chat:visto:${u}`;
const chaveDigitando = (c: number) => `chat:digitando:${c}`;

function escolhido(v: string | null): Escolhido {
  return v === 'away' || v === 'dnd' ? v : 'online';
}

export class PresencaChat {
  constructor(
    private readonly redis: Redis,
    private readonly db: Db,
  ) {}

  /**
   * A pessoa está com o chat aberto (polling, pulso, envio): renova a `vivo`
   * e, no máximo uma vez por minuto, o chat_presence.last_seen_at.
   */
  async tocar(usuario: number): Promise<void> {
    const [, visto] = await this.redis
      .multi()
      .set(chaveVivo(usuario), '1', 'EX', SEGUNDOS_VIVO)
      .set(chaveVisto(usuario), '1', 'EX', SEGUNDOS_VISTO, 'NX')
      .exec()
      .then((r) => (r ?? []).map(([, v]) => v));
    if (visto === 'OK') {
      await this.db.execute(sql`INSERT INTO chat_presence (user_id, last_seen_at) VALUES (${usuario}, NOW())
        ON DUPLICATE KEY UPDATE last_seen_at = NOW()`);
    }
  }

  /** O status escolhido (o que a tela mostra no seletor); padrão online. */
  async escolhidoPor(usuario: number): Promise<Escolhido> {
    return escolhido(await this.redis.get(chaveStatus(usuario)));
  }

  /**
   * userStatus (CH30): grava o status como o PHP (chat_presence.status e
   * last_seen_at) e o guarda no Redis; `offline` (sair da página) só apaga a
   * `vivo` e mantém o escolhido para a próxima abertura.
   */
  async escolher(usuario: number, status: Presenca): Promise<void> {
    if (status === 'offline') {
      await this.redis.del(chaveVivo(usuario));
    } else {
      await this.redis
        .multi()
        .set(chaveStatus(usuario), status, 'EX', SEGUNDOS_STATUS)
        .set(chaveVivo(usuario), '1', 'EX', SEGUNDOS_VIVO)
        .exec();
    }
    await this.db
      .execute(sql`INSERT INTO chat_presence (user_id, status, last_seen_at) VALUES (${usuario}, ${status}, NOW())
      ON DUPLICATE KEY UPDATE status = VALUES(status), last_seen_at = NOW()`);
  }

  /** Presença efetiva de várias pessoas: sem `vivo` → offline; com ela, o escolhido. */
  async de(usuarios: readonly number[]): Promise<Map<number, Presenca>> {
    const unicos = [...new Set(usuarios)];
    const mapa = new Map<number, Presenca>();
    if (unicos.length === 0) return mapa;
    const vivos = await this.redis.mget(unicos.map(chaveVivo));
    const status = await this.redis.mget(unicos.map(chaveStatus));
    unicos.forEach((u, i) => mapa.set(u, vivos[i] ? escolhido(status[i] ?? null) : 'offline'));
    return mapa;
  }

  /** Quem está online (para o @here): a presença efetiva diferente de offline. */
  async online(usuarios: readonly number[]): Promise<number[]> {
    const p = await this.de(usuarios);
    return usuarios.filter((u) => p.get(u) !== 'offline');
  }

  /** typing (CH33): marca ou desmarca a pessoa no canal. */
  async digitando(canal: number, usuario: number, sim: boolean): Promise<void> {
    const chave = chaveDigitando(canal);
    if (sim) {
      await this.redis
        .multi()
        .zadd(chave, Date.now() + MS_DIGITANDO, String(usuario))
        .expire(chave, SEGUNDOS_CHAVE_DIGITANDO)
        .exec();
    } else {
      await this.redis.zrem(chave, String(usuario));
    }
  }

  /** Quem está digitando no canal agora, sem a própria pessoa. */
  async quemDigita(canal: number, exceto: number): Promise<number[]> {
    const chave = chaveDigitando(canal);
    const agora = Date.now();
    await this.redis.zremrangebyscore(chave, '-inf', agora);
    const ids = await this.redis.zrangebyscore(chave, agora, '+inf');
    return ids.map(Number).filter((u) => Number.isInteger(u) && u > 0 && u !== exceto);
  }
}
