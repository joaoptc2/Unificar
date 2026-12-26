/**
 * O Cache-Control das respostas da API (núcleo; docs/porte-rh-parte-d.md,
 * carga1-02 da revisão 1). Toda resposta da API sai com `no-store` (o hook
 * do escopo da API em servidor.ts): ela traz dados pessoais e de saúde. A
 * exceção é controlada e explícita: a rota que serve um arquivo SEM dado
 * pessoal (a imagem de um brinde do catálogo) marca a resposta com o
 * cabeçalho próprio — `private, no-cache`, com ETag e Last-Modified, para o
 * navegador revalidar e receber 304 sem corpo em vez de baixar tudo de novo.
 * Nada muda para as outras rotas; a foto da pessoa continua `no-store`.
 */
import type { FastifyReply } from 'fastify';

const PROPRIO = new WeakMap<FastifyReply, string>();

/** Marca a resposta com um Cache-Control próprio (só para arquivo sem dado pessoal). */
export function cacheProprioNaApi(reply: FastifyReply, valor: 'private, no-cache'): void {
  PROPRIO.set(reply, valor);
}

/** O Cache-Control que o hook da API grava: o próprio da rota, ou `no-store`. */
export function cacheDaRespostaDaApi(reply: FastifyReply): string {
  return PROPRIO.get(reply) ?? 'no-store';
}
