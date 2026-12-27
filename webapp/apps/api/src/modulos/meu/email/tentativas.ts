/**
 * Teto de falhas ao abrir a caixa pessoal (revisão 2, seg2-01; revisão 3,
 * verif-seg-01; XMS33, PDMS26). O PHP leva cada senha a um LOGIN no IMAP sem
 * contar nada (email.php:74-106): o servidor vira um repetidor de tentativas
 * contra uma conta de terceiros, saindo do IP do VPS — por onde passa a
 * caixa pessoal de todo mundo, e um bloqueio do provedor derruba o recurso
 * para todos.
 *
 * Aqui, só a credencial recusada pelo servidor conta (o serviço chama
 * `falhou` só com `CredencialRecusada`: porta fechada, TLS quebrado ou
 * servidor fora do ar não contam), numa janela fixa no Redis do app (com o
 * prefixo da instalação), em três contadores:
 *
 *  - por PESSOA NA CONTA (`pc:<id>:<marca>`): o teto curto. A falha de uma
 *    pessoa não barra outra que grave a mesma conta — na revisão 2 o teto
 *    era só por conta, e um colega que gravasse o endereço e o servidor de
 *    outra pessoa (públicos num hospital) e errasse 5 vezes trancava a caixa
 *    do dono, mesmo com a senha certa;
 *  - por PESSOA (`p:<id>`): o teto de quem troca de conta para seguir
 *    tentando. Gravar a configuração de novo não zera nenhum dos dois (senão
 *    regravar viraria o jeito de tentar sem fim); corrigir o usuário ou o
 *    servidor já é outra conta, e erro de rede não conta;
 *  - por CONTA (`c:<marca>`), somando todo mundo: o teto alto contra o
 *    ataque espalhado por várias pessoas. Passou dele, só espera quem nunca
 *    abriu aquela conta pelo portal; quem já abriu (a marca `abriu:<id>:<marca>`,
 *    gravada no sucesso e renovada a cada abertura) abre — o dono não fica
 *    trancado pelos outros.
 *
 * Passou de um teto → 429 com o tempo de espera, SEM conectar. O sucesso
 * zera os contadores da pessoa (o da conta continua: ele mede a pressão sobre
 * a conta, que o sucesso de um não desfaz). A conta entra nas chaves só como
 * HMAC (chave derivada da APP_KEY, que não está no Redis): quem lê o Redis
 * não lê o endereço. Nada disso vai a log.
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

/** O que o serviço de abrir usa: conferir antes de conectar; contar a credencial recusada; zerar no sucesso. */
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

/** As chaves de uma tentativa (sem o prefixo da instalação, que o cliente do Redis põe). */
export function chavesDaTentativa(appKey: string, eu: number, c: ContaDaTentativa) {
  const marca = marcaDaConta(appKey, c);
  return {
    naConta: `meu:email:falhas:pc:${eu}:${marca}`,
    daPessoa: `meu:email:falhas:p:${eu}`,
    daConta: `meu:email:falhas:c:${marca}`,
    jaAbriu: `meu:email:abriu:${eu}:${marca}`,
  };
}

export function limiteNoRedis(redis: Redis, appKey: string): LimiteDeTentativas {
  const janela = LE.minutosJanelaFalhasCaixa * 60;
  const contadas = async (k: string) => Number((await redis.get(k)) ?? 0) || 0;
  const recusar = async (k: string): Promise<never> => {
    const ttl = await redis.ttl(k);
    if (ttl < 0) await redis.expire(k, janela);
    throw new MuitasTentativas(ttl > 0 ? ttl : janela);
  };
  return {
    async conferir(eu, c) {
      const k = chavesDaTentativa(appKey, eu, c);
      if ((await contadas(k.naConta)) >= LE.falhasAoAbrirCaixa) await recusar(k.naConta);
      if ((await contadas(k.daPessoa)) >= LE.falhasAoAbrirCaixaPorPessoa) await recusar(k.daPessoa);
      if (
        (await contadas(k.daConta)) >= LE.falhasNaContaParaQuemNuncaAbriu &&
        (await redis.exists(k.jaAbriu)) === 0
      )
        await recusar(k.daConta);
    },
    async falhou(eu, c) {
      const k = chavesDaTentativa(appKey, eu, c);
      for (const chave of [k.naConta, k.daPessoa, k.daConta]) {
        const n = await redis.incr(chave);
        // A janela começa na primeira falha; uma chave sem prazo (queda entre os dois) ganha o prazo de novo.
        if (n === 1 || (await redis.ttl(chave)) < 0) await redis.expire(chave, janela);
      }
    },
    async abriu(eu, c) {
      const k = chavesDaTentativa(appKey, eu, c);
      await redis.del(k.naConta, k.daPessoa);
      await redis.set(k.jaAbriu, '1', 'EX', LE.diasLembrarCaixaAberta * 86_400);
    },
  };
}
