/**
 * Contexto AUTENTICADO — onde moram as rotas da conta e as dos módulos.
 *
 * Hooks, na ordem em que rodam em toda requisição deste contexto (antes do
 * corpo ser lido) — a ordem do index.php do PHP (fid-07):
 *  1. conferirOrigem            — Origin/Sec-Fetch-Site nos métodos não-GET;
 *  2. carregarSessaoAutenticada — cookie → sessão no Redis → linha de users
 *                                 (ativa), época de senha e época de backup;
 *                                 sessão que não vale é destruída, mas a
 *                                 recusa (401) espera o passo 5;
 *  3. exigirTrocaDeSenha        — com force_password_change, só as rotas
 *                                 marcadas liberadaNaTrocaDeSenha passam
 *                                 (index.php:29-36, antes do módulo);
 *  4. exigirModuloAtivoDaRota   — rota de módulo desativado → 404
 *                                 (index.php:51-55, antes do login e da
 *                                 permissão);
 *  5. exigirSessao              — sem sessão válida → 401;
 *  6. conferirCsrf              — X-CSRF-TOKEN = token da sessão (não-GET);
 *  7. conferirPermissao         — config.perm da rota contra Core\Perms.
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
import { Nucleo, separarPermKey, type PermKey } from '@unificar/shared';
import { exigirRotaComPermissao } from './acesso';
import { conferirOrigem, metodoSeguro } from './origem';
import { ipDoCliente, registrarAuditoria } from '../nucleo/auditoria';
import { CHAVE_EPOCA_BACKUP } from '../nucleo/autenticacao';
import type { ModuloDefinido } from '../nucleo/modulos';
import { exigirModuloAtivo } from '../nucleo/modulos';
import { Permissoes } from '../nucleo/permissoes';
import { opcoesCookie } from '../rotas/cookies';
import { rotasDaAparencia } from '../rotas/aparencia';
import { rotasDaConta, rotasDoPerfil } from '../rotas/conta';
import { rotasDeContasAdmin } from '../rotas/admin/contas';
import { rotasDeEmailAdmin } from '../rotas/admin/email';
import { rotasDoAssistenteAdmin } from '../rotas/admin/assistente'; // Meu espaço e Assistente (etapa 8)
import { rotasDoSistemaAdmin } from '../rotas/admin/sistema';
import { rotasDeAuditoria } from '../rotas/auditoria';
import { rotasDeLayouts } from '../rotas/layouts';
import { rotasDeNotificacoes } from '../rotas/notificacoes';
import { ADMIN_GLOBAL, QUALQUER_USUARIO, chavesDaPerm, type ContextoAutenticado } from '../tipos';

const { MENSAGENS_NUCLEO } = Nucleo;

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

/** Sessão que não vale mais: destruída agora; a recusa (401) sai em exigirSessao. */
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
  req.falhaDeSessao = { erro, mensagem };
}

async function carregarSessaoAutenticada(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { sessoes, banco, config } = req.server.deps;
  const id = req.cookies[config.nomeCookieSessao];
  const sessao = await sessoes.ler(id, { renovar: req.routeOptions.config.naoRenovaSessao !== true });
  if (!sessao || !id) {
    req.falhaDeSessao = { erro: 'sessao', mensagem: MENSAGENS_ACESSO.sessao };
    return;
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
  // O IP lido agora, com a conexão aberta: a auditoria de uma gravação que
  // termina depois de o cliente sair (o socket fechado não tem mais
  // endereço) grava o IP de quem pediu (v3-telas_fidelidade-01).
  const ip = ipDoCliente(req.ip);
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
          ip,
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

/**
 * O navegador abriu o endereço como página (um link, a barra de endereço):
 * Sec-Fetch-Mode navigate, ou Sec-Fetch-Dest document quando o service
 * worker repassa o pedido.
 */
export function pedidoDeNavegacao(req: FastifyRequest): boolean {
  return req.headers['sec-fetch-mode'] === 'navigate' || req.headers['sec-fetch-dest'] === 'document';
}

/** Sem sessão válida → 401 (depois do módulo desativado, como o requireLogin do index.php). */
async function exigirSessao(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
  if (req.contextoAutenticado) return;
  // web-02: o link aberto direto pelo navegador vai à entrada, como no PHP.
  const volta = req.routeOptions.config.voltaSemSessao;
  if (volta && req.method === 'GET' && pedidoDeNavegacao(req)) {
    const base = req.server.deps.config.BASE_PATH;
    const i = req.url.indexOf('?');
    const consulta = i < 0 ? '' : req.url.slice(i);
    return reply
      .code(303)
      .redirect(`${base}/entrar?volta=${encodeURIComponent(volta(req.params, consulta))}`);
  }
  const falha = req.falhaDeSessao ?? { erro: 'sessao', mensagem: MENSAGENS_ACESSO.sessao };
  return reply.code(401).send(falha);
}

/**
 * R5/fid-07: rota de módulo desativado → 404 "Módulo não encontrado ou
 * desativado." antes do login e da permissão, como o index.php:51-55 — a
 * situação do módulo não é segredo, e quem está sem sessão ou sem permissão
 * recebe a mesma resposta do PHP.
 */
async function exigirModuloAtivoDaRota(
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply | void> {
  const slug = req.routeOptions.config.moduloAtivoExigido;
  if (slug) return exigirModuloAtivo(slug)(req, reply);
}

async function conferirCsrf(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
  if (metodoSeguro(req.method)) return;
  const enviado = req.headers['x-csrf-token'];
  const ctx = autenticado(req);
  if (typeof enviado !== 'string' || !tokensIguais(enviado, ctx.sessao.csrf)) {
    const modulo = req.routeOptions.config.modulo;
    if (
      req.routeOptions.config.auditarRecusaDeCsrf === true &&
      modulo !== undefined &&
      (await ctx.permissoes.temAlguma(ctx.usuario.id, modulo))
    ) {
      // manRejectInvalidCsrf (M/config.php:205-212): a recusa fica na
      // auditoria, com o caminho pedido no lugar do REQUEST_URI. Só para
      // quem tem acesso ao módulo (seg1-02): no PHP, o index.php:84-91
      // (Perms::hasAny) recusa com 403 antes do config.php do módulo, e
      // quem não tem nenhuma chave nele nunca chega a gravar a recusa.
      await ctx.auditar('csrf_rejected', 'request', null, req.url);
    }
    return reply.code(403).send({ erro: 'csrf', mensagem: MENSAGENS_ACESSO.csrf });
  }
}

async function exigirTrocaDeSenha(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
  const ctx = req.contextoAutenticado;
  // sem sessão: segue (o 401 vem depois do módulo desativado)
  if (!ctx) return;
  if (ctx.usuario.forcePasswordChange && req.routeOptions.config.liberadaNaTrocaDeSenha !== true) {
    return reply.code(403).send({ erro: 'troca_de_senha', mensagem: MENSAGENS_ACESSO.trocaDeSenha });
  }
}

async function conferirPermissao(req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> {
  const perm = req.routeOptions.config.perm;
  if (perm === QUALQUER_USUARIO) return;
  const ctx = autenticado(req);
  if (perm === ADMIN_GLOBAL) {
    // Auth::requireGlobalAdmin (N/Auth.php:553-561): só users.is_admin.
    if (ctx.usuario.isAdmin) return;
    return reply.code(403).send({ erro: 'permissao', mensagem: MENSAGENS_NUCLEO.acessoRestritoAdmin });
  }
  const exigidas = chavesDaPerm(perm);
  const chaves: readonly PermKey[] = exigidas?.chaves ?? [];
  let passou = false;
  if (exigidas?.modo === 'todas') {
    passou = chaves.length > 0;
    for (const pk of chaves) {
      const [modulo, chave] = separarPermKey(pk);
      if (!(await ctx.permissoes.pode(ctx.usuario.id, modulo, chave))) {
        passou = false;
        break;
      }
    }
  } else {
    for (const pk of chaves) {
      const [modulo, chave] = separarPermKey(pk);
      if (await ctx.permissoes.pode(ctx.usuario.id, modulo, chave)) {
        passou = true;
        break;
      }
    }
  }
  if (passou) return;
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
      // R5: módulo desativado em Administração > Módulos → 404 em todas as
      // rotas, antes da sessão e da permissão (exigirModuloAtivoDaRota).
      config.moduloAtivoExigido = m.slug;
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
      if (perm === ADMIN_GLOBAL) {
        throw new Error(
          `Rota ${String(rota.method)} ${rota.url} do módulo ${m.slug} não pode exigir ADMIN_GLOBAL: ` +
            'o administrador global é do núcleo; o módulo declara as próprias chaves.',
        );
      }
      if (perm !== undefined && perm !== QUALQUER_USUARIO) {
        for (const pk of chavesDaPerm(perm)?.chaves ?? []) {
          if (!String(pk).startsWith(`${m.slug}:`)) {
            throw new Error(
              `Rota ${String(rota.method)} ${rota.url} do módulo ${m.slug} exige permissão de outro módulo: ${String(pk)}`,
            );
          }
        }
      }
    });
    await escopo.register(m.rotas!);
  };
}

export const contextoAutenticado: FastifyPluginAsyncZod<{ modulos: readonly ModuloDefinido[] }> = async (
  app,
  { modulos },
) => {
  app.decorateRequest('contextoAutenticado', null);
  app.decorateRequest('falhaDeSessao', null);
  app.addHook('onRoute', exigirRotaComPermissao);
  app.addHook('onRequest', conferirOrigem);
  app.addHook('onRequest', carregarSessaoAutenticada);
  app.addHook('onRequest', exigirTrocaDeSenha);
  app.addHook('onRequest', exigirModuloAtivoDaRota);
  app.addHook('onRequest', exigirSessao);
  app.addHook('onRequest', conferirCsrf);
  app.addHook('onRequest', conferirPermissao);

  await app.register(rotasDaConta, { prefix: '/auth', modulos });
  // Perfil, "Meus acessos", segurança e 2FA (etapa 3, porte-administracao.md AD8–AD20).
  await app.register(rotasDoPerfil, { prefix: '/conta' });
  // Cadastro de layouts de documentos: do núcleo, fora do prefixo de módulo.
  await app.register(rotasDeLayouts, { prefix: '/layouts' });
  // Serviços do núcleo (docs/porte-nucleo.md §3.1): o sino e a tela geral de
  // notificações, e a tela de auditoria do administrador global.
  await app.register(rotasDeNotificacoes, { prefix: '/notificacoes', modulos });
  await app.register(rotasDeAuditoria, { prefix: '/admin/auditoria' });
  // Administração › Aparência (docs/porte-aparencia.md §3.1): só o admin global.
  await app.register(rotasDaAparencia, { prefix: '/aparencia' });
  // Administração do núcleo (etapa 3, docs/porte-administracao.md §3.1).
  await app.register(rotasDeContasAdmin, { prefix: '/admin' });
  await app.register(rotasDoSistemaAdmin, { prefix: '/admin', modulos });
  await app.register(rotasDeEmailAdmin, { prefix: '/admin/email' });
  // Meu espaço e Assistente (etapa 8): início — Administração › Assistente (IA), MS133–MS139.
  await app.register(rotasDoAssistenteAdmin, { prefix: '/admin/assistente' });
  // Meu espaço e Assistente (etapa 8): fim
  for (const m of modulos) {
    if (m.rotas) await app.register(rotasDoModulo(m), { prefix: `/${m.slug}` });
  }
};
