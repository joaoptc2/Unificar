/**
 * Teto de falhas ao abrir a caixa pessoal (revisão 2, seg2-01; XMS33,
 * PDMS26). O PHP leva cada senha a um LOGIN no IMAP sem contar nada
 * (email.php:74-106): o servidor vira um repetidor de tentativas contra uma
 * conta de terceiros, saindo do IP do VPS — por onde passa a caixa pessoal
 * de todo mundo, e um bloqueio do provedor derruba o recurso para todos.
 *
 * Aqui, as falhas contam numa janela fixa, no Redis do app (com o prefixo
 * da instalação), por PESSOA e por CONTA (usuário + servidor). Passou do
 * teto em qualquer das duas → 429 com o tempo de espera, SEM conectar.
 * O sucesso zera as duas. A conta entra na chave só como HMAC (chave
 * derivada da APP_KEY, que não está no Redis): quem lê o Redis não lê o
 * endereço. Nada disso vai a log.
 */
import { createHmac, hkdfSync } from 'node:crypto';
import type { Redis } from 'ioredis';
import { Meu } from '@unificar/shared';
import { RecusaMeu } from '../comum';

const LE = Meu.LIMITES_EMAIL;

export interface ContaDaTentativa {
  usuario: string;
  host: string;
}

/** O que o serviço de abrir usa: conferir antes de conectar; contar a falha; zerar no sucesso. */
export interface LimiteDeTentativas {
  conferir(eu: number, c: ContaDaTentativa): Promise<void>;
  falhou(eu: number, c: ContaDaTentativa): Promise<void>;
  abriu(eu: number, c: ContaDaTentativa): Promise<void>;
}

/** Recusa por excesso de falhas: 429 com os segundos de espera (o Retry-After). */
export class MuitasTentativas extends RecusaMeu {
  constructor(readonly segundos: number) {
    super(429, 'muitas_tentativas', Meu.NOVAS_MENSAGENS_MEU.muitasTentativasCaixa(Math.ceil(segundos / 60)));
  }
}

function marcaDaConta(appKey: string, c: ContaDaTentativa): string {
  const chave = Buffer.from(
    hkdfSync('sha256', Buffer.from(appKey, 'utf8'), Buffer.alloc(0), 'meu.email.tentativas', 32),
  );
  return createHmac('sha256', chave)
    .update(`${c.usuario.trim().toLowerCase()}\n${c.host.trim().toLowerCase()}`, 'utf8')
    .digest('base64url')
    .slice(0, 32);
}

export function limiteNoRedis(redis: Redis, appKey: string): LimiteDeTentativas {
  const janela = LE.minutosJanelaFalhasCaixa * 60;
  const chaves = (eu: number, c: ContaDaTentativa) => [
    `meu:email:falhas:p:${eu}`,
    `meu:email:falhas:c:${marcaDaConta(appKey, c)}`,
  ];
  return {
    async conferir(eu, c) {
      for (const k of chaves(eu, c)) {
        const n = Number((await redis.get(k)) ?? 0) || 0;
        if (n < LE.falhasAoAbrirCaixa) continue;
        const ttl = await redis.ttl(k);
        if (ttl < 0) await redis.expire(k, janela);
        throw new MuitasTentativas(ttl > 0 ? ttl : janela);
      }
    },
    async falhou(eu, c) {
      for (const k of chaves(eu, c)) {
        const n = await redis.incr(k);
        // A janela começa na primeira falha; uma chave sem prazo (queda entre os dois) ganha o prazo de novo.
        if (n === 1 || (await redis.ttl(k)) < 0) await redis.expire(k, janela);
      }
    },
    async abriu(eu, c) {
      await redis.del(...chaves(eu, c));
    },
  };
}
