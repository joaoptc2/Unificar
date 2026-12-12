/**
 * Negação por padrão, verificada na SUBIDA do servidor.
 *
 * Toda rota declara, no config, OU a permissão que exige (config.perm) OU
 * que é pública (config.public: true). Uma rota sem nenhum dos dois — o
 * esquecimento clássico que deixa um endpoint aberto — faz o servidor
 * recusar subir, com o método e a URL na mensagem. Não existe "esqueci":
 * existe "não sobe".
 *
 * Além disso, cada contexto só aceita o seu tipo de rota: uma rota pública
 * registrada no contexto autenticado (ou uma com permissão registrada no
 * público) também derruba a subida — a declaração e o lugar precisam bater.
 */
import type { RouteOptions } from 'fastify';
import { PERM_KEYS } from '@unificar/shared';
import { ADMIN_GLOBAL, QUALQUER_USUARIO } from '../tipos';

const CHAVES_VALIDAS = new Set<string>(PERM_KEYS);

function descricao(rota: RouteOptions): string {
  const metodo = Array.isArray(rota.method) ? rota.method.join(',') : rota.method;
  return `${metodo} ${rota.url}`;
}

/** Hook onRoute da raiz: toda rota declara perm OU public — exatamente um. */
export function exigirDeclaracaoDeAcesso(rota: RouteOptions): void {
  const c = rota.config ?? {};
  const temPerm = c.perm !== undefined;
  const publica = c.public === true;
  if (!temPerm && !publica) {
    throw new Error(
      `Rota ${descricao(rota)} sem declaração de acesso: informe config.perm (PermKey, lista ou ` +
        `QUALQUER_USUARIO ou ADMIN_GLOBAL) ou config.public: true. O servidor nega por padrão e não sobe assim.`,
    );
  }
  if (temPerm && publica) {
    throw new Error(`Rota ${descricao(rota)} declara config.perm E config.public: escolha um.`);
  }
  if (temPerm) {
    const especial = c.perm === QUALQUER_USUARIO || c.perm === ADMIN_GLOBAL;
    const lista = especial ? [] : Array.isArray(c.perm) ? c.perm : [c.perm];
    if (!especial && lista.length === 0) {
      throw new Error(`Rota ${descricao(rota)} com config.perm vazio.`);
    }
    for (const pk of lista) {
      if (!CHAVES_VALIDAS.has(pk as string)) {
        throw new Error(`Rota ${descricao(rota)} exige permissão inexistente no catálogo: ${String(pk)}`);
      }
    }
  }
}

/** Hook onRoute do contexto autenticado: só rotas com permissão. */
export function exigirRotaComPermissao(rota: RouteOptions): void {
  if (rota.config?.perm === undefined) {
    throw new Error(`Rota ${descricao(rota)} é pública e foi registrada no contexto autenticado.`);
  }
}

/** Hook onRoute dos contextos sem sessão: só rotas públicas. */
export function exigirRotaPublica(rota: RouteOptions): void {
  if (rota.config?.public !== true) {
    throw new Error(
      `Rota ${descricao(rota)} exige permissão, mas foi registrada num contexto sem sessão ` +
        `(público, estático ou sem rastro): ali não há usuário para conferir.`,
    );
  }
}
