/**
 * Cliente da API. Mesma origem, cookie de sessão HttpOnly (o JavaScript não
 * o vê) e o token CSRF da sessão no cabeçalho X-CSRF-TOKEN de todo método
 * que muda estado — o mesmo nome que o PHP aceita (Core\Csrf).
 *
 * O token fica só em memória: chega no login e em cada /auth/me.
 */
import type { z } from 'zod';
import { ErroApi } from '@unificar/shared';

export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
const PREFIXO_API = `${BASE}/api`;

let tokenCsrf = '';
export function definirCsrf(token: string): void {
  tokenCsrf = token;
}

export class ErroDaApi extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

async function pedir<T>(metodo: string, caminho: string, esquema: z.ZodType<T>, corpo?: unknown): Promise<T> {
  const cabecalhos: Record<string, string> = { accept: 'application/json' };
  if (corpo !== undefined) cabecalhos['content-type'] = 'application/json';
  if (metodo !== 'GET' && tokenCsrf) cabecalhos['x-csrf-token'] = tokenCsrf;

  let resposta: Response;
  try {
    resposta = await fetch(`${PREFIXO_API}${caminho}`, {
      method: metodo,
      headers: cabecalhos,
      credentials: 'same-origin',
      body: corpo === undefined ? null : JSON.stringify(corpo),
    });
  } catch {
    throw new ErroDaApi(0, 'rede', 'Sem conexão com o servidor. Verifique a rede e tente novamente.');
  }

  const json: unknown = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    const erro = ErroApi.safeParse(json);
    throw new ErroDaApi(
      resposta.status,
      erro.success ? erro.data.erro : 'desconhecido',
      erro.success ? erro.data.mensagem : `Erro ${resposta.status}.`,
    );
  }
  return esquema.parse(json);
}

export const api = {
  get: <T>(caminho: string, esquema: z.ZodType<T>) => pedir('GET', caminho, esquema),
  post: <T>(caminho: string, esquema: z.ZodType<T>, corpo?: unknown) =>
    pedir('POST', caminho, esquema, corpo ?? {}),
};
