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

/**
 * De onde veio um pedido que a página MOSTRA (seg1-04 da revisão da etapa 3,
 * correção das correções): a prévia do layout de e-mail é um GET com os
 * valores no endereço, aberto num quadro da própria tela, e um link de fora
 * não pode fazer o navegador de um administrador mostrar conteúdo do
 * atacante sob a origem do hospital.
 *
 *  - Com Sec-Fetch-Site (navegadores atuais): só `same-origin` é do app.
 *  - Sem ele (navegador sem Fetch Metadata, como Safari anterior ao 16.4, ou
 *    um proxy que tira o cabeçalho): o Origin, se veio, tem de ser o do app;
 *    senão, o Referer, se veio, tem de ser da origem do app. Origin ou
 *    Referer de outra origem, ou ilegível, é de fora.
 *  - Sem nenhum dos três: não há prova (curl, monitoramento, navegador que
 *    cortou o Referer) — quem chama decide o que fazer sem ela.
 */
export function procedenciaDoPedido(
  req: FastifyRequest,
  origemDoApp: string,
): 'do-app' | 'de-fora' | 'sem-prova' {
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined) return site === 'same-origin' ? 'do-app' : 'de-fora';
  const origin = req.headers.origin;
  if (origin !== undefined) return origin === origemDoApp ? 'do-app' : 'de-fora';
  const referer = req.headers.referer;
  if (referer === undefined) return 'sem-prova';
  try {
    return new URL(referer).origin === origemDoApp ? 'do-app' : 'de-fora';
  } catch {
    return 'de-fora';
  }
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
