/**
 * Rotas autenticadas do chat — {BASE_PATH}/api/chat/... — porte de
 * ApiController, ChannelController, ChatController e SearchController
 * (docs/porte-chat.md §3.1). Cada rota declara config.perm; as regras do
 * canal (membro, gestão) são conferidas aqui, com os textos do PHP. A
 * auditoria vai no formato do AuditLog do módulo (ação, entidade, id, e
 * `{"old":...,"new":...}` quando há dados) e NUNCA com o texto de uma
 * mensagem (D6).
 *
 * O polling, o pulso e o "digitando" não renovam a sessão (XC10).
 */
import multipart from '@fastify/multipart';
import { sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod, ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { Chat, ErroApi, PERM_KEYS, type PermKey } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import {
  apagarSemErro,
  contarBytesDoPedido,
  opcoesDoMultipart,
  PERFIL_CHAT,
  pedidoGrandeDemais,
} from '../../nucleo/arquivos';
import { PorChave } from '../../nucleo/documentos/carga';
import { lerConfiguracoes } from '../../nucleo/settings';
import {
  apagarArquivos,
  enviarAnexo,
  raizesDoChat,
  receberFormulario,
  urlDoEmoji,
  validarEGuardar,
  type ArquivoGuardado,
} from './anexos';
import {
  abrirDireta,
  adicionarMembro,
  alternarFavorito,
  arquivarCanal,
  configurarCanal,
  criarCanal,
  editarCanal,
  entrarNoCanal,
  podeGerir,
  podeGerirMembros,
  removerMembro,
  sairDoCanal,
} from './canais';
import { JanelaDeFrequencia, RecusaChat, recusar, type Pessoa, type Pode } from './comum';
import {
  acharCanal,
  alteradasDesde,
  BuscaDemorada,
  buscarCanais,
  buscarMensagens,
  canaisDaPessoa,
  canaisPublicos,
  contarFixadas,
  ehMembro,
  garantirCanaisGerais,
  interlocutores,
  linhas,
  marcarLida,
  membrosDoCanal,
  mensagemCompleta,
  mensagensDoCanal,
  mensagensFixadas,
  mensagensNovas,
  naoLidasPorCanal,
  nomesDe,
  pesquisarPessoas,
  quantosMembros,
  reacoesDe,
  respostasDaThread,
  relogioDoBanco,
  ultimoIdDoCanal,
} from './consultas';
import {
  alternarFixada,
  alternarReacao,
  CHAVE_EXCECAO_MODERADOR,
  CHAVE_JANELA,
  configDaJanela,
  conferirCanalDoEnvio,
  conferirConteudo,
  editarMensagem,
  excluirMensagem,
  gravarMensagem,
  type ContextoMensagem,
} from './mensagens';
import { PresencaChat } from './presenca';
import {
  CARACTERES_MAX_BUSCA,
  CARACTERES_MAX_PESQUISA_PESSOAS,
  conteudoDaMensagem,
  emojiDaEntrada,
  emojiDaReacaoValido,
  mbSubstr,
  saneado,
  statusValido,
} from './regras';
import { rotasDaConfiguracao } from './rotasConfiguracao';

const C = Chat;
const M = C.MENSAGENS_CHAT;

/** Qualquer chave do módulo: o acesso ao módulo que o index.php do portal exige (arquivar, membros). */
export const QUALQUER_CHAVE_DO_CHAT: readonly PermKey[] = PERM_KEYS.filter((k) => k.startsWith('chat:'));

/** Erro do chat: o ErroApi com o `podeEntrar` do canal público e o `code` da janela de exclusão. */
const ErroChat = ErroApi.extend({ podeEntrar: z.boolean().optional(), code: z.string().optional() });
const erros = {
  400: ErroChat,
  403: ErroChat,
  404: ErroChat,
  409: ErroChat,
  413: ErroChat,
  415: ErroChat,
  422: ErroChat,
  429: ErroChat,
  500: ErroChat,
} as const;

/** Campos do multipart do envio com anexo (o resto é ignorado, como no POST do PHP). */
const CAMPOS_DO_ENVIO = new Set(['conteudo', 'respostaA', 'mencoes']);

function pessoaDe(req: FastifyRequest): Pessoa {
  const { usuario } = autenticado(req);
  return { id: usuario.id, nome: usuario.name };
}

function podeDe(req: FastifyRequest): Pode {
  const ctx = autenticado(req);
  return (chave) => ctx.permissoes.pode(ctx.usuario.id, 'chat', chave);
}

/** Lista "1,2,3" (o campo mencoes do multipart) → ids positivos. */
function idsDoCampo(v: string | undefined): number[] {
  return (v ?? '')
    .split(',')
    .map((x) => Number.parseInt(x.trim(), 10))
    .filter((n) => Number.isSafeInteger(n) && n > 0 && n <= 4294967295)
    .slice(0, 5000);
}

export const rotasDoChat: FastifyPluginAsyncZod = async (app) => {
  const { config, redis } = app.deps;
  const { db } = app.deps.banco;
  const presenca = new PresencaChat(redis, db);
  const raizes = raizesDoChat(config);
  // seg2-02: canais criados por pessoa por minuto.
  const criacoesDeCanal = new JanelaDeFrequencia(C.CANAIS_POR_MINUTO, 60_000);
  // carga2-02: buscas em andamento no processo e por pessoa.
  const buscasNoProcesso = new PorChave(config.CHAT_BUSCAS_SIMULTANEAS);
  const buscasPorPessoa = new PorChave(config.CHAT_BUSCAS_POR_PESSOA);

  const ctxDe = (req: FastifyRequest): ContextoMensagem => ({
    db,
    presenca,
    pessoa: pessoaDe(req),
    pode: podeDe(req),
  });

  /** O canal existe e a pessoa participa (o "Acesso negado." das leituras da API). */
  async function membroOu403(req: FastifyRequest, canalId: number): Promise<void> {
    if (canalId <= 0 || !(await ehMembro(db, canalId, autenticado(req).usuario.id))) {
      throw new RecusaChat(403, 'acesso', M.acessoNegado);
    }
  }

  // Envio com anexo (CH28): um arquivo até 10 MB e três campos.
  await app.register(async (bruto) => {
    const escopo = bruto.withTypeProvider<ZodTypeProvider>();
    await escopo.register(
      multipart,
      opcoesDoMultipart(PERFIL_CHAT, { quantos: CAMPOS_DO_ENVIO.size, bytesPorCampo: 256 * 1024 }),
    );

    escopo.post(
      '/canais/:id/mensagens/anexo',
      {
        config: { perm: 'chat:chat.create' },
        schema: { params: C.ParamCanal, response: { 200: C.EnviarResposta, ...erros } },
        onRequest: async (req, reply) => {
          if (pedidoGrandeDemais(req, PERFIL_CHAT.tetos.pedido)) {
            reply.header('connection', 'close');
            return reply.code(413).send({ erro: 'grande', mensagem: M.envioGrande });
          }
        },
      },
      async (req, reply) => {
        let guardado: ArquivoGuardado | null = null;
        let temporario: string | null = null;
        try {
          if (!req.isMultipart()) throw new RecusaChat(415, 'requisicao', 'Requisição inválida.');
          const ctx = ctxDe(req);
          const canal = await conferirCanalDoEnvio(ctx, req.params.id);
          contarBytesDoPedido(req, PERFIL_CHAT.tetos.pedido);
          const { form, pasta, token } = await receberFormulario(
            req,
            config,
            'attachments',
            'anexo',
            CAMPOS_DO_ENVIO,
          );
          temporario = form.arquivo?.temporario ?? null;
          if (form.descartado) throw new RecusaChat(422, 'arquivo', 'Arquivo muito grande (máximo 10 MB).');
          const conteudo = conteudoDaMensagem(form.campos.conteudo ?? '');
          const respostaA = Number.parseInt(form.campos.respostaA ?? '', 10);
          const pai = await conferirConteudo(
            ctx,
            canal,
            conteudo,
            form.arquivo !== null,
            Number.isSafeInteger(respostaA) && respostaA > 0 ? respostaA : null,
          );
          if (form.arquivo) {
            guardado = await validarEGuardar(form.arquivo, pasta, token);
            temporario = null;
          }
          const id = await gravarMensagem(
            ctx,
            canal,
            conteudo,
            pai,
            guardado,
            idsDoCampo(form.campos.mencoes),
          );
          await autenticado(req).auditar('send_message', 'message', id);
          const mensagem = await mensagemCompleta(db, presenca, id);
          return { mensagem: mensagem! };
        } catch (e) {
          await apagarSemErro(temporario);
          if (guardado) await apagarArquivos(raizes, [guardado.token]);
          return recusar(reply, e);
        }
      },
    );
  });

  // -------------------------------------------------------------------------
  // Canais (CH5–CH16)
  // -------------------------------------------------------------------------

  app.get(
    '/canais',
    { config: { perm: 'chat:chat.view' }, schema: { response: { 200: C.ListaCanaisResposta } } },
    async (req) => {
      const { id } = pessoaDe(req);
      await garantirCanaisGerais(db, id);
      await presenca.tocar(id);
      return { canais: await canaisDaPessoa(db, presenca, id) };
    },
  );

  app.get(
    '/canais/explorar',
    { config: { perm: 'chat:channels.view' }, schema: { response: { 200: C.ExplorarResposta } } },
    async (req) => ({ canais: await canaisPublicos(db, pessoaDe(req).id) }),
  );

  /** ChannelController::categories: id e nome, por ordem e nome. */
  const categoriasDoFormulario = () =>
    linhas<{ id: number; name: string }>(
      db,
      sql`SELECT id, name FROM chat_channel_categories ORDER BY order_num ASC, name ASC`,
    ).then((ls) => ls.map((l) => ({ id: Number(l.id), nome: String(l.name) })));

  // O formulário "Novo canal" (ChannelController::create): pessoas ativas e categorias.
  app.get(
    '/canais/formulario',
    {
      config: { perm: 'chat:channels.create' },
      schema: { response: { 200: C.FormularioCanalResposta } },
    },
    async () => {
      // User::active, sem teto no PHP; aqui, um teto bem acima do quadro do hospital.
      const ls = await linhas<{ id: number; name: string; job_title: string | null }>(
        db,
        sql`SELECT id, name, job_title FROM users WHERE active = 1 ORDER BY name ASC LIMIT 5000`,
      );
      return {
        pessoas: ls.map((l) => ({ id: Number(l.id), nome: String(l.name), cargo: l.job_title ?? null })),
        categorias: await categoriasDoFormulario(),
      };
    },
  );

  app.post(
    '/canais',
    {
      config: { perm: 'chat:channels.create' },
      schema: { body: C.CriarCanalEntrada, response: { 200: C.CriarCanalResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const p = pessoaDe(req);
        if (!criacoesDeCanal.tentar(String(p.id))) {
          reply.header('retry-after', '60');
          throw new RecusaChat(429, 'ocupado', M.canaisDemais);
        }
        const criado = await criarCanal(db, p, req.body);
        await autenticado(req).auditar('create', 'channel', criado.id, {
          old: null,
          new: { name: criado.nome, type: criado.tipo },
        });
        return { id: criado.id, mensagem: M.canalCriado };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.get(
    '/canais/:id',
    {
      config: { perm: 'chat:chat.view' },
      schema: { params: C.ParamCanal, response: { 200: C.AbrirCanalResposta, ...erros } },
    },
    async (req, reply) => {
      const p = pessoaDe(req);
      const canal = await acharCanal(db, req.params.id);
      if (!canal || canal.arquivado) {
        return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.canalNaoEncontrado });
      }
      if (!(await ehMembro(db, canal.id, p.id))) {
        // CH12: canal público com channels.view → a tela chama a entrada.
        const podeEntrar = canal.tipo === 'public' && (await podeDe(req)('channels.view'));
        return reply.code(403).send({ erro: 'nao_membro', mensagem: M.naoMembro, podeEntrar });
      }
      const [daLista] = await canaisDaPessoa(db, presenca, p.id, canal.id);
      const sincronizadoEm = await relogioDoBanco(db);
      const mensagens = await mensagensDoCanal(db, presenca, canal.id);
      const ultima = mensagens[mensagens.length - 1];
      if (ultima) await marcarLida(db, canal.id, p.id, ultima.id);
      await presenca.tocar(p.id);
      const podeGerirCanal =
        canal.tipo !== 'direct' && (await podeGerir(db, podeDe(req), canal, p.id, 'channels.edit'));
      const s = await lerConfiguracoes(db, [CHAVE_JANELA, CHAVE_EXCECAO_MODERADOR]);
      const janela = configDaJanela(s.get(CHAVE_JANELA), s.get(CHAVE_EXCECAO_MODERADOR));
      return {
        canal: { ...daLista!, naoLidas: 0 },
        mensagens,
        temMais: mensagens.length >= C.MENSAGENS_POR_PAGINA,
        quantosMembros: await quantosMembros(db, canal.id),
        fixadas: await contarFixadas(db, canal.id),
        podeGerir: podeGerirCanal,
        sincronizadoEm,
        exclusao: { janelaSegundos: janela.janela, excecaoModerador: janela.excecaoModerador },
      };
    },
  );

  /** O canal que não é conversa direta e que a pessoa gere (edit/settings). */
  async function canalGerido(req: FastifyRequest, id: number, chave: string, semPermissao: string) {
    const canal = await acharCanal(db, id);
    if (!canal || canal.tipo === 'direct') throw new RecusaChat(404, 'nao_encontrado', M.canalNaoEncontrado);
    if (!(await podeGerir(db, podeDe(req), canal, pessoaDe(req).id, chave))) {
      throw new RecusaChat(403, 'permissao', semPermissao);
    }
    return canal;
  }

  // O formulário "Editar canal" (ChannelController::edit): canal e categorias, com a gestão.
  app.get(
    '/canais/:id/edicao',
    {
      config: { perm: 'chat:channels.view' },
      schema: { params: C.ParamCanal, response: { 200: C.EdicaoCanalResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const canal = await canalGerido(req, req.params.id, 'channels.edit', M.semPermissaoEditarCanal);
        return {
          canal: {
            id: canal.id,
            nome: canal.nome,
            descricao: canal.descricao,
            topico: canal.topico,
            tipo: canal.tipo,
            categoriaId: canal.categoriaId,
          },
          categorias: await categoriasDoFormulario(),
        };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.put(
    '/canais/:id',
    {
      config: { perm: 'chat:channels.view' },
      schema: {
        params: C.ParamCanal,
        body: C.EditarCanalEntrada,
        response: { 200: C.MensagemResposta, ...erros },
      },
    },
    async (req, reply) => {
      try {
        const canal = await canalGerido(req, req.params.id, 'channels.edit', M.semPermissaoEditarCanal);
        const { antes, depois } = await editarCanal(db, canal, req.body);
        await autenticado(req).auditar('update', 'channel', canal.id, { old: antes, new: depois });
        return { mensagem: M.canalAtualizado };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.get(
    '/canais/:id/configuracoes',
    {
      config: { perm: 'chat:channels.view' },
      schema: { params: C.ParamCanal, response: { 200: C.ConfiguracoesCanalResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const canal = await canalGerido(req, req.params.id, 'channels.edit', M.semPermissaoCurta);
        const podeArquivar =
          !canal.geral && (await podeGerir(db, podeDe(req), canal, pessoaDe(req).id, 'channels.delete'));
        return {
          id: canal.id,
          nome: canal.nome,
          somenteLeitura: canal.somenteLeitura,
          retencaoDias: canal.retencaoDias && canal.retencaoDias > 0 ? canal.retencaoDias : null,
          modoLentoSegundos: canal.modoLento,
          maxFixadas: canal.maxFixadas,
          threads: canal.threads,
          podeArquivar,
        };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.put(
    '/canais/:id/configuracoes',
    {
      config: { perm: 'chat:channels.view' },
      schema: {
        params: C.ParamCanal,
        body: C.ConfiguracoesCanalEntrada,
        response: { 200: C.MensagemResposta, ...erros },
      },
    },
    async (req, reply) => {
      try {
        const canal = await canalGerido(req, req.params.id, 'channels.edit', M.semPermissaoCurta);
        await configurarCanal(db, canal, req.body);
        await autenticado(req).auditar('update_channel_settings', 'channel', canal.id);
        return { mensagem: M.configuracoesAtualizadas };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.post(
    '/canais/:id/arquivar',
    {
      config: { perm: QUALQUER_CHAVE_DO_CHAT },
      schema: { params: C.ParamCanal, response: { 200: C.MensagemResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const canal = await acharCanal(db, req.params.id);
        if (!canal) throw new RecusaChat(404, 'nao_encontrado', M.canalNaoEncontrado);
        if (canal.geral) throw new RecusaChat(422, 'geral', M.geralNaoArquiva);
        if (canal.tipo === 'direct') throw new RecusaChat(422, 'direta', M.diretaNaoArquiva);
        if (!(await podeGerir(db, podeDe(req), canal, pessoaDe(req).id, 'channels.delete'))) {
          throw new RecusaChat(403, 'permissao', M.semPermissaoArquivar);
        }
        await arquivarCanal(db, pessoaDe(req), canal);
        await autenticado(req).auditar('archive', 'channel', canal.id);
        return { mensagem: M.canalArquivado };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.get(
    '/canais/:id/membros',
    {
      config: { perm: 'chat:chat.view' },
      schema: { params: C.ParamCanal, response: { 200: C.MembrosResposta, ...erros } },
    },
    async (req, reply) => {
      const p = pessoaDe(req);
      const canal = req.params.id > 0 ? await acharCanal(db, req.params.id) : null;
      if (!canal) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.canalNaoEncontrado });
      if (canal.tipo !== 'public' && !(await ehMembro(db, canal.id, p.id))) {
        return reply.code(403).send({ erro: 'nao_membro', mensagem: M.naoMembro });
      }
      const membros = await membrosDoCanal(db, presenca, canal.id);
      return {
        membros,
        quantos: membros.length,
        podeGerir: await podeGerir(db, podeDe(req), canal, p.id, 'channels.edit'),
      };
    },
  );

  /** O canal (não conversa direta) cujos membros a pessoa gere. */
  async function canalDeMembros(req: FastifyRequest, id: number) {
    const canal = await acharCanal(db, id);
    if (!canal || canal.tipo === 'direct') throw new RecusaChat(400, 'validacao', M.dadosInvalidos);
    if (!(await podeGerirMembros(db, podeDe(req), canal, pessoaDe(req).id))) {
      throw new RecusaChat(403, 'permissao', M.semPermissaoMembros);
    }
    return canal;
  }

  app.post(
    '/canais/:id/membros',
    {
      config: { perm: QUALQUER_CHAVE_DO_CHAT },
      schema: {
        params: C.ParamCanal,
        body: C.MembroEntrada,
        response: { 200: C.MensagemResposta, ...erros },
      },
    },
    async (req, reply) => {
      try {
        if (req.body.usuarioId <= 0) throw new RecusaChat(400, 'validacao', M.dadosInvalidos);
        const canal = await canalDeMembros(req, req.params.id);
        await adicionarMembro(db, pessoaDe(req), canal, req.body.usuarioId);
        await autenticado(req).auditar('add_member', 'channel', canal.id, {
          old: null,
          new: { user_id: req.body.usuarioId },
        });
        return { mensagem: M.membroAdicionado };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.delete(
    '/canais/:id/membros/:usuarioId',
    {
      config: { perm: QUALQUER_CHAVE_DO_CHAT },
      schema: { params: C.ParamMembro, response: { 200: C.MensagemResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const canal = await canalDeMembros(req, req.params.id);
        await removerMembro(db, canal, req.params.usuarioId);
        await autenticado(req).auditar('remove_member', 'channel', canal.id, {
          old: null,
          new: { user_id: req.params.usuarioId },
        });
        return { mensagem: M.membroRemovido };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.post(
    '/canais/:id/entrar',
    {
      config: { perm: 'chat:channels.view' },
      schema: { params: C.ParamCanal, response: { 200: C.MensagemResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const { canal } = await entrarNoCanal(db, pessoaDe(req), req.params.id);
        return { mensagem: M.entrouNoCanal(canal.nome ?? '') };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.post(
    '/canais/:id/sair',
    {
      config: { perm: 'chat:chat.view' },
      schema: { params: C.ParamCanal, response: { 200: C.MensagemResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const canal = await sairDoCanal(db, pessoaDe(req), req.params.id);
        return { mensagem: M.saiuDoCanal(canal.nome ?? '') };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.post(
    '/canais/:id/favorito',
    {
      config: { perm: 'chat:chat.view' },
      schema: { params: C.ParamCanal, response: { 200: C.FavoritoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        await membroOu403(req, req.params.id);
        return {
          canalId: req.params.id,
          favorito: await alternarFavorito(db, req.params.id, pessoaDe(req).id),
        };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.post(
    '/canais/:id/lido',
    {
      config: { perm: 'chat:chat.view' },
      schema: { params: C.ParamCanal, response: { 200: C.LidoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        await membroOu403(req, req.params.id);
        const ultima = await ultimoIdDoCanal(db, req.params.id);
        if (ultima > 0) await marcarLida(db, req.params.id, pessoaDe(req).id, ultima);
        return { canalId: req.params.id, ultimaLida: ultima };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.post(
    '/diretas',
    {
      config: { perm: 'chat:chat.view' },
      schema: { body: C.DiretaEntrada, response: { 200: C.DiretaResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        return { canalId: await abrirDireta(app.deps.banco, pessoaDe(req), req.body.usuarioId) };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  // -------------------------------------------------------------------------
  // Mensagens (CH17–CH24)
  // -------------------------------------------------------------------------

  app.get(
    '/canais/:id/mensagens',
    {
      config: { perm: 'chat:chat.view', naoRenovaSessao: true },
      schema: {
        params: C.ParamCanal,
        querystring: C.PollingConsulta,
        response: { 200: C.PollingResposta, ...erros },
      },
    },
    async (req, reply) => {
      try {
        const p = pessoaDe(req);
        const canalId = req.params.id;
        await membroOu403(req, canalId);
        const { depois, desde, aPartirDe } = req.query;
        const agora = await relogioDoBanco(db);
        const novas = await mensagensNovas(db, presenca, canalId, depois);
        const ultima = novas[novas.length - 1];
        if (ultima) await marcarLida(db, canalId, p.id, ultima.id);
        await presenca.tocar(p.id);
        let alteradas: Chat.PollingResposta['alteradas'] = [];
        let recarregar = false;
        if (depois > 0) {
          const [velho] = desde
            ? await linhas<{ v: number }>(db, sql`SELECT (${desde} < NOW() - INTERVAL 1 DAY) AS v`)
            : [{ v: 1 }];
          if (!desde || Number(velho?.v) === 1) {
            recarregar = true;
          } else {
            alteradas = await alteradasDesde(db, canalId, depois, desde, aPartirDe);
            if (alteradas.length > 200) {
              recarregar = true;
              alteradas = [];
            }
          }
        }
        const reacoes: Record<string, Chat.Reacao[]> = {};
        const vivas = alteradas.filter((a) => !a.excluida).map((a) => a.id);
        for (const [id, r] of await reacoesDe(db, vivas)) reacoes[String(id)] = r;
        for (const id of vivas) reacoes[String(id)] ??= [];
        const quem = await presenca.quemDigita(canalId, p.id);
        const nomes = await nomesDe(db, quem);
        return {
          novas,
          alteradas,
          reacoes,
          digitando: quem.filter((u) => nomes.has(u)).map((u) => ({ usuarioId: u, nome: nomes.get(u)! })),
          sincronizadoEm: agora,
          recarregar,
        };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.get(
    '/canais/:id/mensagens/anteriores',
    {
      config: { perm: 'chat:chat.view' },
      schema: {
        params: C.ParamCanal,
        querystring: C.AnterioresConsulta,
        response: { 200: C.AnterioresResposta, ...erros },
      },
    },
    async (req, reply) => {
      try {
        await membroOu403(req, req.params.id);
        const mensagens = await mensagensDoCanal(db, presenca, req.params.id, req.query.antes);
        return { mensagens, temMais: mensagens.length >= C.MENSAGENS_POR_PAGINA };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.post(
    '/canais/:id/mensagens',
    {
      config: { perm: 'chat:chat.create' },
      schema: { params: C.ParamCanal, body: C.EnviarEntrada, response: { 200: C.EnviarResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const ctx = ctxDe(req);
        const canal = await conferirCanalDoEnvio(ctx, req.params.id);
        const conteudo = conteudoDaMensagem(req.body.conteudo);
        const pai = await conferirConteudo(ctx, canal, conteudo, false, req.body.respostaA);
        const id = await gravarMensagem(ctx, canal, conteudo, pai, null, req.body.mencoes);
        await autenticado(req).auditar('send_message', 'message', id);
        const mensagem = await mensagemCompleta(db, presenca, id);
        return { mensagem: mensagem! };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.put(
    '/mensagens/:id',
    {
      config: { perm: 'chat:chat.edit' },
      schema: {
        params: C.ParamCanal,
        body: C.EditarMensagemEntrada,
        response: { 200: C.EditarMensagemResposta, ...erros },
      },
    },
    async (req, reply) => {
      try {
        const conteudo = await editarMensagem(ctxDe(req), req.params.id, req.body.conteudo);
        // D6: a edição não leva o texto (o PHP gravava o antigo e o novo).
        await autenticado(req).auditar('edit_message', 'message', req.params.id);
        return { id: req.params.id, conteudo };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.delete(
    '/mensagens/:id',
    {
      config: { perm: ['chat:chat.delete', 'chat:chat.moderate'], mensagemPermissao: M.semPermissaoExcluir },
      schema: { params: C.ParamCanal, response: { 200: C.ExcluirMensagemResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const s = await lerConfiguracoes(db, [CHAVE_JANELA, CHAVE_EXCECAO_MODERADOR]);
        const janela = configDaJanela(s.get(CHAVE_JANELA), s.get(CHAVE_EXCECAO_MODERADOR));
        const { paiId, arquivos } = await excluirMensagem(ctxDe(req), req.params.id, janela);
        await apagarArquivos(raizes, arquivos);
        await autenticado(req).auditar('delete_message', 'message', req.params.id);
        return { id: req.params.id, paiId };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.post(
    '/mensagens/:id/reacoes',
    {
      config: { perm: 'chat:chat.view' },
      schema: { params: C.ParamCanal, body: C.ReacaoEntrada, response: { 200: C.ReacaoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const emoji = emojiDaEntrada(req.body.emoji);
        if (!emojiDaReacaoValido(emoji)) throw new RecusaChat(422, 'emoji', M.emojiInvalido);
        const acao = await alternarReacao(ctxDe(req), req.params.id, emoji);
        return { acao, reacoes: (await reacoesDe(db, [req.params.id])).get(req.params.id) ?? [] };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.post(
    '/mensagens/:id/fixar',
    {
      config: { perm: 'chat:chat.moderate', mensagemPermissao: M.semPermissaoFixar },
      schema: { params: C.ParamCanal, response: { 200: C.FixarResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const r = await alternarFixada(ctxDe(req), req.params.id);
        await autenticado(req).auditar(r.fixada ? 'pin_message' : 'unpin_message', 'message', req.params.id);
        return { fixada: r.fixada, id: req.params.id, fixadas: r.fixadas };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.get(
    '/canais/:id/fixadas',
    {
      config: { perm: 'chat:chat.view' },
      schema: { params: C.ParamCanal, response: { 200: C.FixadasResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        await membroOu403(req, req.params.id);
        return { mensagens: await mensagensFixadas(db, req.params.id) };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.get(
    '/mensagens/:id/thread',
    {
      config: { perm: 'chat:chat.view' },
      schema: {
        params: C.ParamCanal,
        querystring: C.ThreadConsulta,
        response: { 200: C.ThreadResposta, ...erros },
      },
    },
    async (req, reply) => {
      try {
        const pai = await mensagemCompleta(db, presenca, req.params.id);
        if (!pai || pai.excluida) throw new RecusaChat(404, 'nao_encontrada', M.mensagemNaoEncontrada);
        await membroOu403(req, pai.canalId);
        const { excluida: _excluida, ...semMarca } = pai;
        const pagina = await respostasDaThread(db, presenca, req.params.id, req.query.antes);
        return { pai: semMarca, ...pagina };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.get(
    '/anexos/:id',
    {
      config: { perm: 'chat:chat.view' },
      schema: { params: C.ParamCanal },
    },
    async (req, reply) => {
      const [a] = await linhas<{
        file_path: string;
        original_name: string;
        file_type: string;
        channel_id: number;
        message_deleted_at: string | null;
      }>(
        db,
        sql`SELECT a.file_path, a.original_name, a.file_type, m.channel_id, m.deleted_at AS message_deleted_at
              FROM chat_message_attachments a
              INNER JOIN chat_messages m ON m.id = a.message_id
             WHERE a.id = ${req.params.id} LIMIT 1`,
      );
      if (!a || a.message_deleted_at !== null) {
        return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.anexoNaoEncontrado });
      }
      if (!(await ehMembro(db, Number(a.channel_id), pessoaDe(req).id))) {
        return reply.code(403).send({ erro: 'acesso', mensagem: M.acessoNegado });
      }
      return enviarAnexo(reply, raizes, { token: a.file_path, nome: a.original_name, tipo: a.file_type });
    },
  );

  // -------------------------------------------------------------------------
  // Presença, status, digitando (CH30–CH33)
  // -------------------------------------------------------------------------

  app.get(
    '/pulso',
    {
      config: { perm: 'chat:chat.view', naoRenovaSessao: true },
      schema: { response: { 200: C.PulsoResposta } },
    },
    async (req) => {
      const { id } = pessoaDe(req);
      await presenca.tocar(id);
      const outros = await interlocutores(db, id);
      const p = await presenca.de(outros);
      const presencaPorId: Record<string, Chat.Presenca> = {};
      for (const u of outros) presencaPorId[String(u)] = p.get(u) ?? 'offline';
      return { naoLidas: await naoLidasPorCanal(db, id), presenca: presencaPorId };
    },
  );

  app.get(
    '/status',
    { config: { perm: 'chat:chat.view' }, schema: { response: { 200: C.StatusResposta } } },
    async (req) => ({ status: await presenca.escolhidoPor(pessoaDe(req).id) }),
  );

  app.put(
    '/status',
    {
      config: { perm: 'chat:chat.view' },
      schema: { body: C.StatusEntrada, response: { 200: C.StatusResposta, ...erros } },
    },
    async (req, reply) => {
      const status = saneado(req.body.status);
      if (!statusValido(status))
        return reply.code(422).send({ erro: 'validacao', mensagem: M.statusInvalido });
      await presenca.escolher(pessoaDe(req).id, status);
      return { status };
    },
  );

  app.post(
    '/canais/:id/digitando',
    {
      config: { perm: 'chat:chat.view', naoRenovaSessao: true },
      schema: {
        params: C.ParamCanal,
        body: C.DigitandoEntrada,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const { id } = pessoaDe(req);
      // Como o PHP: quem não é membro recebe sucesso, sem efeito.
      if (await ehMembro(db, req.params.id, id))
        await presenca.digitando(req.params.id, id, req.body.digitando);
      return { ok: true as const };
    },
  );

  // -------------------------------------------------------------------------
  // Busca, pessoas e emojis (CH35–CH37)
  // -------------------------------------------------------------------------

  app.get(
    '/busca',
    {
      config: { perm: 'chat:search.view' },
      schema: { querystring: C.BuscaConsulta, response: { 200: C.BuscaResposta, ...erros } },
    },
    async (req, reply) => {
      const p = pessoaDe(req);
      const termo = mbSubstr(saneado(req.query.q), CARACTERES_MAX_BUSCA);
      const rapida = req.query.rapida === '1';
      if (termo === '' || (rapida && [...termo].length < 2))
        return { mensagens: [], pessoas: [], canais: [] };
      // carga2-02: LIKE '%termo%' em todas as mensagens dos canais da pessoa
      // (Message::search, a consulta do PHP). No PHP, cada busca ocupa um
      // worker do FPM; aqui, uma das conexões do pool do processo que atende
      // todo o app — dez buscas de termo comum ao mesmo tempo atrasavam o
      // polling de todos em segundos. Teto por pessoa e no processo (429) e
      // tempo máximo da consulta (422).
      const daPessoa = buscasPorPessoa.tentar(String(p.id));
      const doProcesso = daPessoa ? buscasNoProcesso.tentar('todos') : null;
      if (!daPessoa || !doProcesso) {
        daPessoa?.();
        return reply
          .code(429)
          .header('retry-after', '2')
          .send({ erro: 'ocupado', mensagem: daPessoa ? M.buscasDemais : M.buscaEmAndamento });
      }
      try {
        const pessoas = await pesquisarPessoas(db, presenca, termo);
        return {
          mensagens: await buscarMensagens(db, p.id, termo, rapida ? 10 : 50, config.CHAT_BUSCA_TEMPO_MAX_MS),
          pessoas: rapida ? pessoas.filter((x) => x.id !== p.id) : pessoas,
          canais: await buscarCanais(db, termo),
        };
      } catch (e) {
        if (e instanceof BuscaDemorada)
          return reply.code(422).send({ erro: 'busca_demorada', mensagem: M.buscaDemorada });
        throw e;
      } finally {
        daPessoa();
        doProcesso();
      }
    },
  );

  app.get(
    '/usuarios',
    {
      config: { perm: 'chat:chat.view' },
      schema: { querystring: C.UsuariosConsulta, response: { 200: C.UsuariosResposta } },
    },
    async (req) => {
      const termo = mbSubstr(saneado(req.query.q), CARACTERES_MAX_PESQUISA_PESSOAS);
      if (termo === '') return { pessoas: [] };
      return { pessoas: await pesquisarPessoas(db, presenca, termo) };
    },
  );

  app.get(
    '/emojis',
    { config: { perm: 'chat:chat.view' }, schema: { response: { 200: C.EmojisResposta } } },
    async () => {
      const ls = await linhas<{ name: string; image_path: string }>(
        db,
        sql`SELECT name, image_path FROM chat_custom_emojis ORDER BY name ASC`,
      );
      return { emojis: ls.map((e) => ({ nome: e.name, url: urlDoEmoji(config, e.image_path) })) };
    },
  );

  // Configuração na Administração central (CH38–CH40).
  await app.register(rotasDaConfiguracao, { prefix: '/configuracao' });
};
