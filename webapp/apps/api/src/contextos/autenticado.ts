/**
 * Contexto AUTENTICADO — onde moram as rotas da conta e as dos módulos.
 *
 * Hooks, na ordem em que rodam em toda requisição deste contexto (antes do
 * corpo ser lido):
 *  1. conferirOrigem            — Origin/Sec-Fetch-Site nos métodos não-GET;
 *  2. carregarSessaoAutenticada — cookie → sessão no Redis → linha de users
 *                                 (ativa), época de senha e época de backup;
 *  3. conferirCsrf              — X-CSRF-TOKEN = token da sessão (não-GET);
 *  4. exigirTrocaDeSenha        — com force_password_change, só as rotas
 *                                 marcadas liberadaNaTrocaDeSenha passam;
 *  5. conferirPermissao         — config.perm da rota contra Core\Perms.
 *
 * A auditoria (request.contextoAutenticado.auditar) só existe aqui. Os
 * contextos irmãos (público, sem rastro, estático) não herdam nenhum destes
 * hooks nem o decorator — encapsulamento do Fastify, verificado em teste.
 */
import { timingSafeEqual } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { settings, users } from '@unificar/db';
import { separarPermKey, type PermKey } from '@unificar/shared';
import { exigirRotaComPermissao } from './acesso';
import { conferirOrigem, metodoSeguro } from './origem';
import { ipDoCliente, registrarAuditoria } from '../nucleo/auditoria';
import { CHAVE_EPOCA_BACKUP } from '../nucleo/autenticacao';
import type { ModuloDefinido } from '../nucleo/modulos';
import { exigirModuloAtivo } from '../nucleo/modulos';
import { Permissoes } from '../nucleo/permissoes';
import { opcoesCookie } from '../rotas/cookies';
import { rotasDaConta } from '../rotas/conta';
import { rotasDeLayouts } from '../rotas/layouts';
import { QUALQUER_USUARIO, type ContextoAutenticado } from '../tipos';

export const MENSAGENS_ACESSO = {
  sessao: 'Sua sessão expirou. Entre novamente.',
  senhaTrocada: 'Sua senha foi alterada. Entre novamente.',
  restaurado: 'O sistema foi restaurado de um backup; entre de novo.',
  csrf: 'Sessão expirada ou token inválido. Recarregue a página e tente novamente.',
  trocaDeSenha: 'Você precisa definir uma nova senha antes de continuar.',
  permissao: 'Você não tem permissão para esta ação. Solicite ao administrador.',
} as const;

/** O contexto garantido pelos hooks. Lança se chamado fora do contexto autenticado. */
export function autenticado(req: FastifyRequest): ContextoAutenticado {
  const ctx = req.contextoAutenticado;
  if (!ctx) throw new Error('autenticado() chamado fora do contexto autenticado');
  return ctx;
}

async function encerrar(
  req: FastifyRequest,
  reply: FastifyReply,
  id: string | undefined,
  erro: string,
  mensagem: string,
) {
  const { sessoes, config } = req.server.deps;
  await sessoes.destruir(id);
  reply.clearCookie(config.nomeCookieSessao, opcoesCookie(config));
  return reply.code(401).send({ erro, mensagem });
}

async function carregarSessaoAutenticada(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply | void> {
  const { sessoes, banco, config } = req.server.deps;
  const id = req.cookies[config.nomeCookieSessao];
  const sessao = await sessoes.ler(id);
  if (!sessao || !id) {
    return reply.code(401).send({ erro: 'sessao', mensagem: MENSAGENS_ACESSO.sessao });
  }

  // Uma consulta: a linha do usuário (só se ATIVO, como Auth::user()), a
  // época da senha no relógio do banco e a época de restauração de backup.
  const [linha] = await banco.db
    .select({
      usuario: users,
      pwdEpoch: sql<number>`COALESCE(UNIX_TIMESTAMP(${users.passwordChangedAt}), 0)`,
      backupEpoch: sql<string | null>`(SELECT ${settings.settingValue} FROM ${settings}
                                        WHERE ${settings.settingKey} = ${CHAVE_EPOCA_BACKUP})`,
    })
    .from(users)
    .where(and(eq(users.id, sessao.userId), eq(users.active, true)))
    .limit(1);

  if (!linha) {
    // usuário removido ou desativado
    return encerrar(req, reply, id, 'sessao', MENSAGENS_ACESSO.sessao);
  }
  if (Number(linha.pwdEpoch) > sessao.pwdEpoch) {
    // Senha trocada/redefinida depois que esta sessão nasceu (outro
    // dispositivo, cookie furtado): é exatamente o que a troca deve revogar.
    return encerrar(req, reply, id, 'sessao', MENSAGENS_ACESSO.senhaTrocada);
  }
  const epocaBackup = Number.parseInt(linha.backupEpoch ?? '0', 10) || 0;
  if (epocaBackup > 0 && sessao.backupEpoch < epocaBackup) {
    // Restauração de backup: o usuário pode não existir no banco que voltou
    // e as permissões dele são as de antes (Core\Session::start).
    return encerrar(req, reply, id, 'restaurado', MENSAGENS_ACESSO.restaurado);
  }

  const usuario = linha.usuario;
  req.contextoAutenticado = {
    idSessao: id,
    sessao,
    usuario,
    permissoes: new Permissoes(banco.db, { userId: usuario.id, admin: usuario.isAdmin }),
    auditar: (acao, entidade, entidadeId, detalhes) =>
      registrarAuditoria(
        banco.db,
        {
          acao,
          entidade: entidade ?? null,
          entidadeId: entidadeId ?? null,
          detalhes: detalhes ?? null,
          usuarioId: usuario.id,
          modulo: req.routeOptions.config.modulo ?? null,
          ip: ipDoCliente(req.ip),
        },
        req.log,
      ),
  };
}

function tokensIguais(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

async function conferirCsrf(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
  if (metodoSeguro(req.method)) return;
  const enviado = req.headers['x-csrf-token'];
  const ctx = autenticado(req);
  if (typeof enviado !== 'string' || !tokensIguais(enviado, ctx.sessao.csrf)) {
    return reply.code(403).send({ erro: 'csrf', mensagem: MENSAGENS_ACESSO.csrf });
  }
}

async function exigirTrocaDeSenha(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
  if (
    autenticado(req).usuario.forcePasswordChange &&
    req.routeOptions.config.liberadaNaTrocaDeSenha !== true
  ) {
    return reply.code(403).send({ erro: 'troca_de_senha', mensagem: MENSAGENS_ACESSO.trocaDeSenha });
  }
}

async function conferirPermissao(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
  const perm = req.routeOptions.config.perm;
  if (perm === QUALQUER_USUARIO) return;
  const ctx = autenticado(req);
  const exigidas: readonly PermKey[] =
    perm === undefined ? [] : Array.isArray(perm) ? perm : [perm as PermKey];
  for (const pk of exigidas) {
    const [modulo, chave] = separarPermKey(pk);
    if (await ctx.permissoes.pode(ctx.usuario.id, modulo, chave)) return;
  }
  return reply.code(403).send({
    erro: 'permissao',
    mensagem: req.routeOptions.config.mensagemPermissao ?? MENSAGENS_ACESSO.permissao,
  });
}

/**
 * Registra as rotas de um módulo: prefixo /<slug>, config.modulo preenchido
 * (vai para audit_log.module) e toda permissão exigida conferida contra o
 * próprio módulo — uma rota da Intranet não pode depender de chave do RH.
 */
function rotasDoModulo(m: ModuloDefinido): FastifyPluginAsyncZod {
  return async (escopo) => {
    escopo.addHook('onRoute', (rota) => {
      const config = (rota.config ??= {});
      config.modulo = m.slug;
      // A troca obrigatória de senha libera só as rotas da conta (/me,
      // /senha, /logout). Uma rota de módulo que se declarasse liberada
      // abriria dados a quem acabou de acertar a senha inicial.
      if (config.liberadaNaTrocaDeSenha === true) {
        throw new Error(
          `Rota ${String(rota.method)} ${rota.url} do módulo ${m.slug} não pode ser liberadaNaTrocaDeSenha: ` +
            'só as rotas da conta passam durante a troca obrigatória.',
        );
      }
      const perm = config.perm;
      if (perm !== undefined && perm !== QUALQUER_USUARIO) {
        for (const pk of Array.isArray(perm) ? perm : [perm]) {
          if (!String(pk).startsWith(`${m.slug}:`)) {
            throw new Error(
              `Rota ${String(rota.method)} ${rota.url} do módulo ${m.slug} exige permissão de outro módulo: ${String(pk)}`,
            );
          }
        }
      }
    });
    // R5: módulo desativado em Administração > Módulos → 404 em todas as rotas.
    escopo.addHook('onRequest', exigirModuloAtivo(m.slug));
    await escopo.register(m.rotas!);
  };
}

export const contextoAutenticado: FastifyPluginAsyncZod<{ modulos: readonly ModuloDefinido[] }> = async (
  app,
  { modulos },
) => {
  app.decorateRequest('contextoAutenticado', null);
  app.addHook('onRoute', exigirRotaComPermissao);
  app.addHook('onRequest', conferirOrigem);
  app.addHook('onRequest', carregarSessaoAutenticada);
  app.addHook('onRequest', conferirCsrf);
  app.addHook('onRequest', exigirTrocaDeSenha);
  app.addHook('onRequest', conferirPermissao);

  await app.register(rotasDaConta, { prefix: '/auth', modulos });
  // Cadastro de layouts de documentos: do núcleo, fora do prefixo de módulo.
  await app.register(rotasDeLayouts, { prefix: '/layouts' });
  for (const m of modulos) {
    if (m.rotas) await app.register(rotasDoModulo(m), { prefix: `/${m.slug}` });
  }
};
