/**
 * Atributos dos cookies do app. HttpOnly sempre (o JavaScript da página não
 * precisa — nem deve — ler o ID da sessão), SameSite=Lax como o PHP, Path=/
 * (exigência do prefixo __Host-) e Secure quando o APP_URL é https.
 */
import type { CookieSerializeOptions } from '@fastify/cookie';
import type { Config } from '../config';

export function opcoesCookie(config: Config, maxAgeSeg?: number): CookieSerializeOptions {
  return {
    path: '/',
    httpOnly: true,
    secure: config.cookieSeguro,
    sameSite: 'lax',
    // Sem maxAge: cookie de sessão do navegador (lifetime 0, como no PHP).
    ...(maxAgeSeg !== undefined ? { maxAge: maxAgeSeg } : {}),
  };
}
