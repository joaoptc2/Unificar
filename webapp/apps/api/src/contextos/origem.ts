/**
 * Checagem de origem para métodos que mudam estado (OWASP: "verifying origin
 * with standard headers").
 *
 * No contexto PÚBLICO é a defesa contra login CSRF — um site de terceiros
 * fazendo o navegador da vítima entrar na conta do atacante. Não há sessão
 * para prender um token antes do login, mas o navegador diz de onde vem o
 * pedido: Sec-Fetch-Site e Origin. No contexto AUTENTICADO ela se soma ao
 * token sincronizado (defesa em profundidade).
 *
 * Pedido sem nenhum dos dois cabeçalhos não vem de um navegador moderno
 * (curl, monitoramento, testes) e, portanto, não pode ser CSRF — passa.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';

const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function metodoSeguro(metodo: string): boolean {
  return METODOS_SEGUROS.has(metodo);
}

export function origemConfiavel(req: FastifyRequest, origemDoApp: string): boolean {
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return false;
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== origemDoApp) return false;
  return true;
}

export async function conferirOrigem(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
  if (metodoSeguro(req.method)) return;
  if (!origemConfiavel(req, req.server.deps.config.origem)) {
    return reply.code(403).send({
      erro: 'origem',
      mensagem: 'Pedido recusado: ele não partiu desta aplicação.',
    });
  }
}
