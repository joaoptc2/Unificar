/**
 * Peças comuns das rotas e dos serviços do chat: a recusa com status e
 * texto do PHP, a transação vista como Db (o notificar() e as consultas
 * recebem a transação) e a pessoa da ação.
 */
import type { FastifyReply } from 'fastify';
import type { Db } from '@unificar/db';
import { EnvioInterrompido, PedidoRecusado } from '../../nucleo/arquivos';

/** Uma recusa da regra do chat: status HTTP, código e o texto do PHP. */
export class RecusaChat extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensagem: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(mensagem);
  }
}

/** A transação do Drizzle no lugar de um Db (mesma interface de consulta; aninhar vira SAVEPOINT). */
export function comoDb(tx: unknown): Db {
  return tx as Db;
}

/** Quem faz a ação: o id e o nome da sessão (o Session::userName do PHP). */
export interface Pessoa {
  id: number;
  nome: string;
}

/** O que a regra do chat pergunta das permissões (as chaves do módulo chat). */
export type Pode = (chave: string) => Promise<boolean>;

/** As recusas da regra (RecusaChat) e do envio (PedidoRecusado) viram a resposta; o resto sobe. */
export function recusar(reply: FastifyReply, e: unknown): FastifyReply {
  // v3-lgpd_logs-02: o cliente desistiu do envio; nada de stack nem nível error.
  if (e instanceof EnvioInterrompido) reply.request.log.info('envio interrompido pelo cliente');
  if (e instanceof RecusaChat)
    return reply.code(e.status).send({ erro: e.codigo, mensagem: e.message, ...e.extra });
  if (e instanceof PedidoRecusado) return reply.code(e.status).send({ erro: e.codigo, mensagem: e.message });
  throw e;
}

/** Erros de corrida do InnoDB que uma nova tentativa da transação inteira resolve. */
const CODIGOS_DE_CORRIDA = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);

/**
 * Repete a transação inteira num impasse do InnoDB (dois cliques na mesma
 * reação, duas respostas na mesma thread ao mesmo tempo): a transação
 * desfeita não deixou nada, e a nova tentativa vê o estado de quem venceu.
 */
export async function comRetentativa<T>(fn: () => Promise<T>, tentativas = 5): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const erro = e as { code?: string; cause?: { code?: string } };
      const codigo = erro.code ?? erro.cause?.code;
      if (!codigo || !CODIGOS_DE_CORRIDA.has(codigo) || i >= tentativas) throw e;
      await new Promise((ok) => setTimeout(ok, 5 * i + Math.floor(Math.random() * 20)));
    }
  }
}

/**
 * Teto de frequência por chave (a pessoa) numa janela deslizante (seg2-02).
 * Guardado no processo: o Node do app é um processo só, e o teto só barra
 * rajada — uma reinicialização que o zere não abre brecha que importe.
 */
export class JanelaDeFrequencia {
  private readonly vezes = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly janelaMs: number,
  ) {}

  /** true = pode (e conta a vez); false = já está no teto da janela. */
  tentar(chave: string, agora = Date.now()): boolean {
    const desde = agora - this.janelaMs;
    const lista = (this.vezes.get(chave) ?? []).filter((t) => t > desde);
    const pode = lista.length < this.max;
    if (pode) lista.push(agora);
    this.vezes.set(chave, lista);
    if (this.vezes.size > 10_000) {
      for (const [k, l] of this.vezes) if (!l.some((t) => t > desde)) this.vezes.delete(k);
    }
    return pode;
  }
}
