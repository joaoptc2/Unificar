/**
 * Atalhos de HTTP para os testes de integração (fastify.inject).
 */
import type { LightMyRequestResponse } from 'fastify';
import type { App } from '../../src/servidor';

export const API = '/app/api';

export interface Sessao {
  cookie: string;
  csrf: string;
}

export function valorCookie(res: LightMyRequestResponse, nome: string): string | undefined {
  return res.cookies.find((c) => c.name === nome && c.value !== '')?.value;
}

export async function entrar(
  app: App,
  login: string,
  senha: string,
  headers: Record<string, string> = {},
): Promise<{ res: LightMyRequestResponse; sessao: Sessao | null }> {
  const res = await app.inject({
    method: 'POST',
    url: `${API}/auth/login`,
    payload: { login, senha },
    headers,
  });
  const cookie = valorCookie(res, 'unificar_sessao');
  const corpo = res.json<{ etapa?: string; csrf?: string }>();
  return { res, sessao: cookie && corpo.csrf ? { cookie, csrf: corpo.csrf } : null };
}

export function comSessao(s: Sessao, extra: Record<string, string> = {}) {
  return { cookies: { unificar_sessao: s.cookie }, headers: { 'x-csrf-token': s.csrf, ...extra } };
}
