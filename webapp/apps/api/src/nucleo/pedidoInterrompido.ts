/**
 * Corpo de pedido que não chegou inteiro, ou que não é multipart de verdade
 * (v3-lgpd_logs-02).
 *
 * O parser de multipart (@fastify/busboy) e o http do Node lançam erros sem
 * statusCode quando o corpo está malformado ("Multipart: Boundary not
 * found", "The needle cannot have a length bigger than 256.", "Unexpected
 * end of multipart data") ou quando o cliente fecha a conexão no meio do
 * envio ("aborted", ECONNRESET). Sem tratamento, esses erros caíam no
 * setErrorHandler como "erro não tratado": nível error, com o stack, e
 * resposta 500. O cancelamento legítimo do envio (web-01: Cancelar ou sair
 * da tela durante o upload) gravava um erro do servidor a cada gesto do
 * usuário. Aqui os dois casos são reconhecidos: o malformado é recusa do
 * cliente (400); o interrompido é o fim do pedido, registrado no máximo em
 * info, sem stack.
 */
import type { FastifyRequest } from 'fastify';

/** Mensagens dos erros do @fastify/busboy (e do streamsearch dentro dele). */
const MENSAGEM_DO_PARSER =
  /^(Multipart: Boundary not found|Boundary required|Unexpected end of multipart data|\w+ terminated early due to unexpected end of multipart data|The needle cannot (have a length bigger than 256|be an empty String\/Buffer)\.|Unsupported Content-Type\.|Missing Content-Type-header\.)$/;

/** O erro veio do parser do multipart (corpo malformado), não do disco nem do código. */
export function erroDoParserMultipart(e: unknown): boolean {
  if (!(e instanceof Error) || 'syscall' in e) return false;
  return MENSAGEM_DO_PARSER.test(e.message);
}

/**
 * O cliente fechou a conexão antes de o corpo chegar inteiro: o "aborted"
 * (ECONNRESET) do IncomingMessage, o fechamento prematuro visto pelo
 * @fastify/multipart, ou o pipeline do arquivo parado porque o fluxo da
 * parte foi destruído — este último só conta com o pedido já destruído.
 */
export function pedidoInterrompidoPeloCliente(req: FastifyRequest, e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  const codigo = (e as { code?: unknown }).code;
  if (codigo === 'ECONNRESET' && e.message === 'aborted') return true;
  if (codigo === 'FST_MP_PREMATURE_CLOSE') return true;
  return codigo === 'ERR_STREAM_PREMATURE_CLOSE' && (req.raw.destroyed || req.raw.aborted === true);
}
