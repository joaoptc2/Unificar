/**
 * Rotas da CONTA (contexto autenticado): GET /auth/me, POST /auth/logout,
 * POST /auth/senha. Exigem login mas nenhuma permissão de módulo
 * (QUALQUER_USUARIO) e ficam liberadas durante a troca obrigatória de senha
 * — são exatamente as que a tela de troca precisa, como a lista $liberadas
 * do index.php. Só estas: rota de módulo não pode se declarar liberada
 * (contextos/autenticado.ts recusa subir).
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sanitizarHtmlTrocandoLinks } from '@unificar/documentos';
import {
  ErroApi,
  MENSAGENS_SENHA,
  MeResposta,
  OkResposta,
  TrocaSenhaEntrada,
  problemaNaNovaSenha,
} from '@unificar/shared';
import { autenticado } from '../contextos/autenticado';
import { epocaDaSenha, MENSAGENS_LOGIN } from '../nucleo/autenticacao';
import { limiteDaConfig } from '../nucleo/limiteLogin';
import { marcaDaTela } from '../nucleo/aparencia/folhas';
import { inicioDaMarca, lerMarca, marcaDoShell, resolverHrefDoMural } from '../nucleo/aparencia/marca';
import { adminForaDoAlcance, tabelaDeContas } from '../nucleo/contas';
import { modulosDoUsuario, type ModuloDefinido } from '../nucleo/modulos';
import { destinoDoLink } from '../nucleo/tradutor';
import { conferirSenha, gerarHashSenha } from '../nucleo/senhas';
import { QUALQUER_USUARIO } from '../tipos';
import { opcoesCookie } from './cookies';

const daConta = { perm: QUALQUER_USUARIO, liberadaNaTrocaDeSenha: true } as const;

export const rotasDaConta: FastifyPluginAsyncZod<{ modulos: readonly ModuloDefinido[] }> = async (
  app,
  { modulos },
) => {
  const { config, sessoes } = app.deps;
  const { db } = app.deps.banco;
  const limite = limiteDaConfig(db, config);

  app.get('/me', { config: daConta, schema: { response: { 200: MeResposta } } }, async (req) => {
    const ctx = autenticado(req);
    const u = ctx.usuario;
    // Na troca obrigatória, nada de módulos nem permissões: o PHP só mostra a
    // tela de senha (index.php), e quem acertou a senha inicial (a data de
    // nascimento) não deve conhecer o que a conta acessa sem antes trocá-la
    // — a troca é o que avisa o dono de verdade.
    const [{ modulos: lista, permissoes, desativados }, lida] = await Promise.all([
      u.forcePasswordChange
        ? { modulos: [], permissoes: {}, desativados: [] }
        : modulosDoUsuario({
            db,
            permissoes: ctx.permissoes,
            usuario: { id: u.id, nome: u.name },
            definidos: modulos,
          }),
      lerMarca(db, ctx.sessao.hospitalId),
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
    };
  });

  app.post('/logout', { config: daConta, schema: { response: { 200: OkResposta } } }, async (req, reply) => {
    const ctx = autenticado(req);
    await ctx.auditar('logout', 'users', ctx.usuario.id);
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
      // pdf2-04: em produção o app novo não alcança a senha de administrador
      // (a visão das contas não o enxerga): a troca é feita no PHP.
      const tabela = tabelaDeContas(config);
      if (adminForaDoAlcance(tabela, u)) {
        return reply.code(403).send({ erro: 'administrador', mensagem: MENSAGENS_SENHA.administrador });
      }
      const chaveSenha = `senha:${u.id}`;
      if (!u.forcePasswordChange) {
        const reserva = await limite.reservar([chaveSenha], null);
        if (reserva.bloqueado) {
          return reply.code(429).send({ erro: 'bloqueado', mensagem: MENSAGENS_LOGIN.bloqueado });
        }
        if (!(u.passwordHash && (await conferirSenha(senhaAtual, u.passwordHash)))) {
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
      await db.execute(sql`
        UPDATE ${sql.identifier(tabela)}
           SET password_hash = ${novoHash}, force_password_change = 0, password_changed_at = NOW()
         WHERE id = ${u.id}`);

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
