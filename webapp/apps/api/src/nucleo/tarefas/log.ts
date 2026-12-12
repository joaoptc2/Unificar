/**
 * O log das tarefas: uma linha por evento na saída do comando (o journal da
 * unit), só com o nível, um texto fixo e campos com números e códigos. Quem
 * chama nunca passa e-mail, assunto, título, nome nem mensagem de erro.
 */
import type { FastifyBaseLogger } from 'fastify';

type Campos = Record<string, string | number | boolean | null>;

function formatar(nivel: string, a: unknown, b?: string): string {
  const campos = typeof a === 'object' && a !== null ? (a as Campos) : {};
  const texto = typeof a === 'string' ? a : (b ?? '');
  const extras = Object.entries(campos)
    .filter(([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v))
    .map(([k, v]) => `${k}=${String(v)}`)
    .join(' ');
  return `[${nivel}] ${texto}${extras ? ` ${extras}` : ''}`;
}

/** Um logger mínimo (info, warn, error) que escreve linhas pela saída da tarefa. */
export function logDaTarefa(
  linha: (texto: string) => void,
): Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'> {
  return {
    info: (a: unknown, b?: string) => linha(formatar('info', a, b)),
    warn: (a: unknown, b?: string) => linha(formatar('aviso', a, b)),
    error: (a: unknown, b?: string) => linha(formatar('erro', a, b)),
  };
}
