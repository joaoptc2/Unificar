/**
 * Rotas da CONTA (contexto autenticado): GET /auth/me, POST /auth/logout,
 * POST /auth/senha. Exigem login mas nenhuma permissão de módulo
 * (QUALQUER_USUARIO) e ficam liberadas durante a troca obrigatória de senha
 * — são exatamente as que a tela de troca precisa, como a lista $liberadas
 * do index.php. Só estas: rota de módulo não pode se declarar liberada
 * (contextos/autenticado.ts recusa subir).
 *
 * O resto da conta (perfil, "Meus acessos", segurança e 2FA; etapa 3,
 * docs/porte-administracao.md AD8–AD20) fica em rotasDoPerfil, sob /conta,
 * também QUALQUER_USUARIO mas fora da troca obrigatória.
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sanitizarHtmlTrocandoLinks } from '@unificar/documentos';
import {
  Administracao,
  ErroApi,
  MENSAGENS_SENHA,
  MeResposta,
  OkResposta,
  TrocaSenhaEntrada,
  problemaNaNovaSenha,
} from '@unificar/shared';
import { paineisDaPessoa } from '../admin/paineis';
import { pendentesComCache } from '../admin/migracoes';
import { autenticado } from '../contextos/autenticado';
import { epocaDaSenha, MENSAGENS_LOGIN } from '../nucleo/autenticacao';
import { atualizarConta, gravadorDaApi, invalidarPedidosDeRedefinicao } from '../nucleo/contas';
import {
  ativarDoisFatores,
  configurarDoisFatores,
  descartarConfiguracao,
  desativarDoisFatores,
  segredoEmConfiguracao,
  type ContextoDoisFatores,
} from '../nucleo/doisFatores';
import { limiteDaConfig } from '../nucleo/limiteLogin';
import { marcaDaTela } from '../nucleo/aparencia/folhas';
import {
  inicioDaMarca,
  lerMarca,
  marcaDoShell,
  nomeDaMarca,
  resolverHrefDoMural,
} from '../nucleo/aparencia/marca';
import { metadadosDosModulos, modulosDoUsuario, type ModuloDefinido } from '../nucleo/modulos';
import { autenticarNoMoodle, usuarioDoMoodle } from '../nucleo/moodle';
import { destinoDoLink } from '../nucleo/tradutor';
import { conferirSenha, gerarHashSenha } from '../nucleo/senhas';
import type { ContextoAutenticado } from '../tipos';
import { QUALQUER_USUARIO } from '../tipos';
import { opcoesCookie } from './cookies';
import { chavesDoModulo } from '@unificar/shared';

const A = Administracao;
const M = Administracao.MENSAGENS_ADMINISTRACAO;
const daConta = { perm: QUALQUER_USUARIO, liberadaNaTrocaDeSenha: true } as const;

export const rotasDaConta: FastifyPluginAsyncZod<{ modulos: readonly ModuloDefinido[] }> = async (
  app,
  { modulos },
) => {
  const { config, sessoes, redis } = app.deps;
  const { db } = app.deps.banco;
  const limite = limiteDaConfig(db, config);
  const gravador = gravadorDaApi(config);
  const moodle = config.MOODLE_ENABLED
    ? {
        url: config.MOODLE_URL,
        servico: config.MOODLE_SERVICE,
        tokenAdmin: config.MOODLE_ADMIN_TOKEN,
        usuarioEstendido: config.MOODLE_EXTENDED_USERNAME_CHARS,
      }
    : null;

  app.get('/me', { config: daConta, schema: { response: { 200: MeResposta } } }, async (req) => {
    const ctx = autenticado(req);
    const u = ctx.usuario;
    // Na troca obrigatória, nada de módulos nem permissões: o PHP só mostra a
    // tela de senha (index.php), e quem acertou a senha inicial (a data de
    // nascimento) não deve conhecer o que a conta acessa sem antes trocá-la
    // — a troca é o que avisa o dono de verdade.
    const [{ modulos: lista, permissoes, desativados }, lida, paineis, migracoesPendentes] =
      await Promise.all([
        u.forcePasswordChange
          ? { modulos: [], permissoes: {}, desativados: [] }
          : modulosDoUsuario({
              db,
              permissoes: ctx.permissoes,
              usuario: { id: u.id, nome: u.name },
              definidos: modulos,
              config, // Meu espaço e Assistente (etapa 8): o filtroDoMenu (MS112)
            }),
        lerMarca(db, ctx.sessao.hospitalId),
        // AD54/AD55: os painéis de módulo que a pessoa alcança (menu e cartões).
        u.forcePasswordChange ? [] : paineisDaPessoa(db, ctx.permissoes, { id: u.id, admin: u.isAdmin }),
        // AD100: o aviso de atualização pendente, só para o admin global.
        u.isAdmin && !u.forcePasswordChange ? pendentesComCache(db, redis, config.MIGRACOES_DIR) : null,
      ]);
    return {
      usuario: {
        id: u.id,
        nome: u.name,
        email: u.email,
        usuario: u.username,
        avatar: u.avatar ?? null,
        admin: u.isAdmin,
        trocarSenha: u.forcePasswordChange,
      },
      csrf: ctx.sessao.csrf,
      modulos: lista,
      modulosDesativados: desativados,
      permissoes,
      marca: marcaDoShell(lida, config.APP_NAME),
      tela: marcaDaTela(config, lida),
      // O mural é filtrado de novo ao ler (XA13), com os links do formato
      // antigo trocados na árvore (revisão 2, seg2-01 e web2-05).
      inicio: inicioDaMarca(lida.valores, u.name, (html) =>
        sanitizarHtmlTrocandoLinks(
          html,
          (href) =>
            destinoDoLink(resolverHrefDoMural(href, config.APP_URL), {
              appUrl: config.APP_URL,
              basePath: config.BASE_PATH,
              modulos,
            })?.caminho ?? null,
        ),
      ),
      moodle: config.MOODLE_ENABLED ? { url: config.MOODLE_URL, rotulo: config.MOODLE_LINK_LABEL } : null,
      paineis,
      migracoesPendentes,
    };
  });

  app.post('/logout', { config: daConta, schema: { response: { 200: OkResposta } } }, async (req, reply) => {
    const ctx = autenticado(req);
    await ctx.auditar('logout', 'users', ctx.usuario.id);
    // XA8: o segredo do 2FA em configuração morre com a sessão.
    await descartarConfiguracao(redis, sessoes.chaveDaSessao(ctx.idSessao));
    await sessoes.destruir(ctx.idSessao);
    reply.clearCookie(config.nomeCookieSessao, opcoesCookie(config));
    return { ok: true as const };
  });

  app.post(
    '/senha',
    {
      config: daConta,
      schema: {
        body: TrocaSenhaEntrada,
        response: { 200: OkResposta, 400: ErroApi, 403: ErroApi, 429: ErroApi },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const u = ctx.usuario;
      const { senhaAtual, novaSenha, confirmacao } = req.body;

      // Mesma ordem do password_save do PHP: senha atual (dispensada na
      // troca obrigatória), tamanho, confirmação.
      //
      // Limite de palpites da senha atual (5 em 15 min por conta, chave
      // "senha:<id>" em login_attempts), o mesmo do PHP desde o L7: sem ele,
      // quem pega uma sessão aberta (o computador do posto de enfermagem)
      // adivinhava a senha atual à vontade e, com ela, ficava com a conta.
      // A falha é reservada ANTES de conferir a senha atual (sem a linha do
      // IP): palpites simultâneos não passam todos pela mesma contagem. Senha
      // atual certa → a reserva é desfeita (o que vier depois não é palpite).
      // pdf2-04/DA2: em produção o app novo não alcança a senha de
      // administrador (a visão das contas não o enxerga): a troca é do
      // comando do servidor (unificar-contas).
      if (!gravador.alcanca(u)) {
        return reply.code(403).send({ erro: 'administrador', mensagem: MENSAGENS_SENHA.administrador });
      }
      const chaveSenha = `senha:${u.id}`;
      if (!u.forcePasswordChange) {
        const reserva = await limite.reservar([chaveSenha], null);
        if (reserva.bloqueado) {
          return reply.code(429).send({ erro: 'bloqueado', mensagem: MENSAGENS_LOGIN.bloqueado });
        }
        // XA7 (PDA3): conta só do Moodle, sem senha local, prova quem é com a
        // senha do MOODLE — a tela promete que definir a senha local é
        // opcional, e o PHP recusava sempre ("Senha atual incorreta.").
        const certa = u.passwordHash
          ? await conferirSenha(senhaAtual, u.passwordHash)
          : u.authSource === 'moodle' && moodle !== null
            ? (
                await autenticarNoMoodle(
                  moodle,
                  usuarioDoMoodle(u.username, moodle.usuarioEstendido),
                  senhaAtual,
                )
              )?.id === Number(u.moodleUserId)
            : await conferirSenha(senhaAtual, null);
        if (!certa) {
          // a reserva fica: é a falha
          return reply.code(400).send({ erro: 'senha_atual', mensagem: MENSAGENS_SENHA.atualIncorreta });
        }
        await limite.desfazer(reserva);
      }
      const problema = problemaNaNovaSenha(novaSenha, confirmacao);
      if (problema) {
        return reply.code(400).send({ erro: 'senha_nova', mensagem: problema });
      }

      const novoHash = await gerarHashSenha(novaSenha);
      await atualizarConta(db, gravador, u.id, {
        campos: { password_hash: novoHash, force_password_change: 0 },
        marcarEpoca: true,
      });
      // seg1-01: um link de redefinição pedido antes não vale mais.
      await invalidarPedidosDeRedefinicao(db, u.id);

      // Esta sessão continua válida (Auth::refreshOwnPwdEpoch); as OUTRAS
      // sessões da pessoa caem já, sem esperar a próxima requisição delas.
      ctx.sessao.pwdEpoch = await epocaDaSenha(db, u.id);
      await sessoes.gravar(ctx.idSessao, ctx.sessao);
      await sessoes.destruirTodasDoUsuario(u.id, ctx.idSessao);
      await limite.registrarSoChave(chaveSenha, true);
      await ctx.auditar('password.change', 'users', u.id);
      return { ok: true as const };
    },
  );
};

/** Perfil, "Meus acessos", segurança e 2FA (AD8–AD20), sob /conta. */
export const rotasDoPerfil: FastifyPluginAsyncZod = async (app) => {
  const { config, sessoes, redis } = app.deps;
  const { db } = app.deps.banco;
  const gravador = gravadorDaApi(config);
  const daPessoa = { perm: QUALQUER_USUARIO } as const;

  const contexto2fa = (ctx: ContextoAutenticado): ContextoDoisFatores => ({
    db,
    redis,
    gravador,
    chaveDaSessao: sessoes.chaveDaSessao(ctx.idSessao),
    usuario: {
      id: ctx.usuario.id,
      email: ctx.usuario.email,
      isAdmin: ctx.usuario.isAdmin,
      twoFactorEnabled: ctx.usuario.twoFactorEnabled,
      twoFactorSecret: ctx.usuario.twoFactorSecret,
    },
  });

  app.get('/perfil', { config: daPessoa, schema: { response: { 200: A.Perfil } } }, async (req) => {
    const ctx = autenticado(req);
    const u = ctx.usuario;
    // AD9: os módulos na ordem da Administração > Módulos, inclusive os
    // desativados, em que a pessoa tem alguma permissão efetiva; os grupos
    // em ordem alfabética (XA6).
    const acessos: Administracao.AcessoDoModulo[] = [];
    for (const m of await metadadosDosModulos(db)) {
      const efetivas = await ctx.permissoes.efetivas(u.id, m.slug);
      if (efetivas.size === 0) continue;
      acessos.push({
        slug: m.slug,
        nome: m.nome,
        icone: m.icone,
        efetivas: efetivas.size,
        total: chavesDoModulo(m.slug).length,
      });
    }
    const grupos = (await db.execute(sql`
        SELECT g.name FROM user_groups g JOIN user_group_members m ON m.group_id = g.id
         WHERE m.user_id = ${u.id} ORDER BY g.name, g.id`)) as unknown as [{ name: string }[]];
    return {
      nome: u.name,
      email: u.email,
      usuario: u.username,
      telefone: u.phone ?? '',
      origem: u.authSource === 'moodle' ? ('moodle' as const) : ('local' as const),
      acessos,
      grupos: grupos[0].map((g) => g.name),
      gravacaoBloqueada: !gravador.alcanca(u),
    };
  });

  app.put(
    '/perfil',
    {
      config: daPessoa,
      schema: { body: A.GravacaoPerfil, response: { 200: A.RespostaComAviso, 400: ErroApi, 403: ErroApi } },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const u = ctx.usuario;
      const { nome, telefone } = A.limparPerfil(req.body);
      const problema = A.problemaNoPerfil(nome, telefone);
      if (problema) return reply.code(400).send({ erro: 'validacao', mensagem: problema });
      if (!gravador.alcanca(u)) {
        return reply.code(403).send({ erro: 'administrador', mensagem: M.contaDeAdministrador });
      }
      await atualizarConta(db, gravador, u.id, { campos: { name: nome, phone: telefone } });
      // XA5: o que mudou, só os nomes das colunas (nunca os valores).
      const campos = [
        ...(nome !== u.name ? ['name'] : []),
        ...(telefone !== (u.phone ?? '') ? ['phone'] : []),
      ];
      if (campos.length > 0) await ctx.auditar('profile.update', 'users', u.id, { campos });
      // O nome da sessão acompanha (C/auth.php:168).
      if (ctx.sessao.nome !== nome) {
        ctx.sessao.nome = nome;
        await sessoes.gravar(ctx.idSessao, ctx.sessao);
      }
      return { ok: true as const, mensagem: M.perfilAtualizado };
    },
  );

  app.get(
    '/seguranca',
    { config: daPessoa, schema: { response: { 200: A.EstadoSeguranca } } },
    async (req) => {
      const ctx = autenticado(req);
      const u = ctx.usuario;
      const configurando =
        !u.twoFactorEnabled &&
        (await segredoEmConfiguracao(redis, sessoes.chaveDaSessao(ctx.idSessao), u.id)) !== null;
      return {
        senhaLocal: u.passwordHash !== null,
        origem: u.authSource === 'moodle' ? ('moodle' as const) : ('local' as const),
        trocaObrigatoria: u.forcePasswordChange,
        doisFatores: u.twoFactorEnabled
          ? ('ativo' as const)
          : configurando
            ? ('configurando' as const)
            : ('desligado' as const),
        gravacaoBloqueada: !gravador.alcanca(u),
      };
    },
  );

  app.post(
    '/2fa/configurar',
    {
      config: daPessoa,
      schema: { response: { 200: A.ConfiguracaoDoisFatores, 400: ErroApi, 403: ErroApi } },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      if (!gravador.alcanca(ctx.usuario)) {
        return reply.code(403).send({ erro: 'administrador', mensagem: M.contaDeAdministrador });
      }
      if (ctx.usuario.twoFactorEnabled) {
        return reply.code(400).send({ erro: 'ja_ativo', mensagem: M.doisFatoresAtivo });
      }
      // AD17: o emissor é o nome da organização (a marca da unidade da sessão).
      const emissor = await nomeDaMarca(db, config.APP_NAME, ctx.sessao.hospitalId);
      return configurarDoisFatores(contexto2fa(ctx), emissor);
    },
  );

  app.post(
    '/2fa/ativar',
    {
      config: daPessoa,
      schema: {
        body: A.CodigoDoisFatores,
        response: { 200: A.RespostaComAviso, 400: ErroApi, 403: ErroApi, 429: ErroApi },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      if (!gravador.alcanca(ctx.usuario)) {
        return reply.code(403).send({ erro: 'administrador', mensagem: M.contaDeAdministrador });
      }
      const r = await ativarDoisFatores(contexto2fa(ctx), req.body.codigo);
      if (!r.ok) return reply.code(r.status).send({ erro: r.erro, mensagem: r.mensagem });
      await ctx.auditar('2fa.enable', 'users', ctx.usuario.id, { ...A.DETALHES_2FA_ATIVADO });
      return { ok: true as const, mensagem: M.doisFatoresAtivado };
    },
  );

  app.post(
    '/2fa/desativar',
    {
      config: daPessoa,
      schema: {
        body: A.CodigoDoisFatores,
        response: { 200: A.RespostaComAviso, 400: ErroApi, 403: ErroApi, 429: ErroApi },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      if (!gravador.alcanca(ctx.usuario)) {
        return reply.code(403).send({ erro: 'administrador', mensagem: M.contaDeAdministrador });
      }
      const r = await desativarDoisFatores(contexto2fa(ctx), req.body.codigo);
      if (!r.ok) return reply.code(r.status).send({ erro: r.erro, mensagem: r.mensagem });
      await ctx.auditar('2fa.disable', 'users', ctx.usuario.id);
      return { ok: true as const, mensagem: M.doisFatoresDesativado };
    },
  );
};
