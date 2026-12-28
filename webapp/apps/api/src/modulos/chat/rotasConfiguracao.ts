/**
 * Configuração do chat na Administração central — {BASE_PATH}/api/chat/
 * configuracao/... — porte do AdminController (docs/porte-chat.md
 * CH38–CH40): categorias de canais, emojis personalizados (teto reduzido,
 * D5) e as regras das mensagens (janela de exclusão). Textos e auditoria do
 * PHP; as gravações de várias linhas numa transação (XC21).
 */
import multipart from '@fastify/multipart';
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod, ZodTypeProvider } from 'fastify-type-provider-zod';
import { Chat, ErroApi, ParamId } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import {
  apagarSemErro,
  contarBytesDoPedido,
  opcoesDoMultipart,
  pedidoGrandeDemais,
} from '../../nucleo/arquivos';
import { gravarConfiguracao, lerConfiguracoes, tabelaDeConfiguracoes } from '../../nucleo/settings';
import {
  apagarArquivos,
  BYTES_MAX_EMOJI,
  PERFIL_EMOJI,
  raizesDoChat,
  receberFormulario,
  TETO_EMOJI_EM_TEXTO,
  urlDoEmoji,
  validarEGuardar,
  type ArquivoGuardado,
} from './anexos';
import { comoDb, RecusaChat, recusar } from './comum';
import { afetadas, idInserido, linhas } from './consultas';
import { CHAVE_EXCECAO_MODERADOR, CHAVE_JANELA, configDaJanela } from './mensagens';
import { CARACTERES_MAX_NOME, mbSubstr, nomeDoEmoji, saneado } from './regras';

const C = Chat;
const M = C.MENSAGENS_CHAT;
const erros = {
  400: ErroApi,
  403: ErroApi,
  404: ErroApi,
  413: ErroApi,
  415: ErroApi,
  422: ErroApi,
  500: ErroApi,
} as const;

export const rotasDaConfiguracao: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;
  const raizes = raizesDoChat(config);

  // -------------------------------------------------------------------------
  // Categorias (CH38)
  // -------------------------------------------------------------------------

  app.get(
    '/categorias',
    { config: { perm: 'chat:categories.view' }, schema: { response: { 200: C.CategoriasResposta } } },
    async () => {
      const categorias = await linhas<{ id: number; name: string; order_num: number }>(
        db,
        sql`SELECT id, name, order_num FROM chat_channel_categories ORDER BY order_num ASC, name ASC`,
      );
      const canais = await linhas<{
        id: number;
        name: string | null;
        type: Chat.TipoCanal;
        category_id: number | null;
      }>(
        db,
        sql`SELECT id, name, type, category_id FROM chat_channels
             WHERE is_archived = 0 AND type <> 'direct' ORDER BY name ASC`,
      );
      return {
        categorias: categorias.map((c) => ({ id: Number(c.id), nome: c.name, ordem: Number(c.order_num) })),
        canais: canais.map((c) => ({
          id: Number(c.id),
          nome: c.name,
          tipo: c.type,
          categoriaId: c.category_id === null ? null : Number(c.category_id),
        })),
      };
    },
  );

  /**
   * saveCategory: nome obrigatório (200), ordem ≥ 0, os canais escolhidos
   * substituem a seleção (só os não diretos), auditoria com nome, ordem e
   * canais — numa transação.
   */
  async function salvarCategoria(
    usuario: number,
    id: number,
    e: { nome: string; ordem: number; canais: readonly number[] },
  ): Promise<number> {
    const nome = mbSubstr(saneado(e.nome), CARACTERES_MAX_NOME);
    const ordem = Math.max(0, e.ordem);
    if (nome === '') throw new RecusaChat(422, 'validacao', M.nomeCategoriaObrigatorio);
    const canais = [...e.canais].filter((c) => c > 0);
    return db.transaction(async (tx) => {
      const t = comoDb(tx);
      let catId = id;
      if (id > 0) {
        const [existe] = await linhas<{ id: number }>(
          t,
          sql`SELECT id FROM chat_channel_categories WHERE id = ${id}`,
        );
        if (!existe) throw new RecusaChat(404, 'nao_encontrada', M.categoriaNaoEncontrada);
        await t.execute(
          sql`UPDATE chat_channel_categories SET name = ${nome}, order_num = ${ordem} WHERE id = ${id}`,
        );
      } else {
        catId = idInserido(
          await t.execute(sql`INSERT INTO chat_channel_categories (name, order_num, created_by, created_at)
            VALUES (${nome}, ${ordem}, ${usuario}, NOW())`),
        );
      }
      await t.execute(sql`UPDATE chat_channels SET category_id = NULL WHERE category_id = ${catId}`);
      if (canais.length > 0) {
        await t.execute(sql`UPDATE chat_channels SET category_id = ${catId}
          WHERE type <> 'direct' AND id IN (${sql.join(
            canais.map((c) => sql`${c}`),
            sql`, `,
          )})`);
      }
      return catId;
    });
  }

  app.post(
    '/categorias',
    {
      config: { perm: 'chat:categories.create' },
      schema: { body: C.CategoriaEntrada, response: { 200: C.CategoriaSalvaResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const ctx = autenticado(req);
        const id = await salvarCategoria(ctx.usuario.id, 0, req.body);
        await ctx.auditar('create_category', 'channel_category', id, {
          old: null,
          new: {
            name: mbSubstr(saneado(req.body.nome), CARACTERES_MAX_NOME),
            order_num: Math.max(0, req.body.ordem),
            channels: req.body.canais.filter((c) => c > 0),
          },
        });
        return { id, mensagem: M.categoriaSalva };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.put(
    '/categorias/:id',
    {
      config: { perm: 'chat:categories.edit' },
      schema: {
        params: ParamId,
        body: C.CategoriaEntrada,
        response: { 200: C.CategoriaSalvaResposta, ...erros },
      },
    },
    async (req, reply) => {
      try {
        const ctx = autenticado(req);
        const id = await salvarCategoria(ctx.usuario.id, req.params.id, req.body);
        await ctx.auditar('update_category', 'channel_category', id, {
          old: null,
          new: {
            name: mbSubstr(saneado(req.body.nome), CARACTERES_MAX_NOME),
            order_num: Math.max(0, req.body.ordem),
            channels: req.body.canais.filter((c) => c > 0),
          },
        });
        return { id, mensagem: M.categoriaSalva };
      } catch (e) {
        return recusar(reply, e);
      }
    },
  );

  app.delete(
    '/categorias/:id',
    {
      config: { perm: 'chat:categories.delete' },
      schema: { params: ParamId, response: { 200: C.MensagemResposta, ...erros } },
    },
    async (req) => {
      const id = req.params.id;
      await db.transaction(async (tx) => {
        const t = comoDb(tx);
        await t.execute(sql`UPDATE chat_channels SET category_id = NULL WHERE category_id = ${id}`);
        await t.execute(sql`DELETE FROM chat_channel_categories WHERE id = ${id}`);
      });
      // Como o PHP: a auditoria sai mesmo com id inexistente.
      await autenticado(req).auditar('delete_category', 'channel_category', id);
      return { mensagem: M.categoriaRemovida };
    },
  );

  // -------------------------------------------------------------------------
  // Emojis personalizados (CH39, D5)
  // -------------------------------------------------------------------------

  app.get(
    '/emojis',
    { config: { perm: 'chat:emojis.view' }, schema: { response: { 200: C.EmojisConfigResposta } } },
    async () => {
      const ls = await linhas<{
        id: number;
        name: string;
        image_path: string;
        creator_name: string | null;
        created_at: string;
      }>(
        db,
        sql`SELECT ce.id, ce.name, ce.image_path, u.name AS creator_name, ce.created_at
              FROM chat_custom_emojis ce LEFT JOIN users u ON u.id = ce.created_by ORDER BY ce.name ASC`,
      );
      return {
        emojis: ls.map((e) => ({
          id: Number(e.id),
          nome: e.name,
          url: urlDoEmoji(config, e.image_path),
          criadoPor: e.creator_name,
          criadoEm: e.created_at,
        })),
        bytesMaximos: BYTES_MAX_EMOJI,
      };
    },
  );

  await app.register(async (bruto) => {
    const escopo = bruto.withTypeProvider<ZodTypeProvider>();
    await escopo.register(multipart, opcoesDoMultipart(PERFIL_EMOJI, { quantos: 1, bytesPorCampo: 4096 }));

    escopo.post(
      '/emojis',
      {
        config: { perm: 'chat:emojis.create' },
        schema: { response: { 200: C.MensagemResposta, ...erros } },
        onRequest: async (req, reply) => {
          if (pedidoGrandeDemais(req, PERFIL_EMOJI.tetos.pedido)) {
            reply.header('connection', 'close');
            return reply.code(413).send({ erro: 'grande', mensagem: M.emojiGrande(TETO_EMOJI_EM_TEXTO) });
          }
        },
      },
      async (req, reply) => {
        let temporario: string | null = null;
        let guardado: ArquivoGuardado | null = null;
        try {
          if (!req.isMultipart()) throw new RecusaChat(415, 'requisicao', 'Requisição inválida.');
          contarBytesDoPedido(req, PERFIL_EMOJI.tetos.pedido);
          const { form, pasta, token } = await receberFormulario(
            req,
            config,
            'emojis',
            'imagem',
            new Set(['nome']),
          );
          temporario = form.arquivo?.temporario ?? null;
          const nome = nomeDoEmoji(form.campos.nome ?? '');
          if (nome === '') throw new RecusaChat(422, 'validacao', M.nomeEmojiObrigatorio);
          const [dup] = await linhas<{ id: number }>(
            db,
            sql`SELECT id FROM chat_custom_emojis WHERE name = ${nome}`,
          );
          if (dup) throw new RecusaChat(422, 'repetido', M.emojiRepetido(nome));
          if (form.descartado) throw new RecusaChat(422, 'arquivo', M.emojiGrande(TETO_EMOJI_EM_TEXTO));
          if (!form.arquivo) throw new RecusaChat(422, 'arquivo', M.nenhumArquivo);
          guardado = await validarEGuardar(form.arquivo, pasta, token, { soImagens: true, publica: true });
          temporario = null;
          const ctx = autenticado(req);
          const id = idInserido(
            await db.execute(sql`INSERT INTO chat_custom_emojis (name, image_path, created_by, created_at)
              VALUES (${nome}, ${guardado.token}, ${ctx.usuario.id}, NOW())`),
          );
          await ctx.auditar('create_emoji', 'custom_emoji', id, { old: null, new: { name: nome } });
          return { mensagem: M.emojiAdicionado(nome) };
        } catch (e) {
          await apagarSemErro(temporario);
          if (guardado) await apagarArquivos(raizes, [guardado.token]);
          return recusar(reply, e);
        }
      },
    );
  });

  app.delete(
    '/emojis/:id',
    {
      config: { perm: 'chat:emojis.delete' },
      schema: { params: ParamId, response: { 200: C.MensagemResposta, ...erros } },
    },
    async (req) => {
      const id = req.params.id;
      const [e] = await linhas<{ name: string; image_path: string }>(
        db,
        sql`SELECT name, image_path FROM chat_custom_emojis WHERE id = ${id}`,
      );
      if (e) {
        // Upload::delete, só nas pastas de emoji (emojis/ e, dos migrados, avatars/).
        const caminho = e.image_path.replace(/^\/+/, '');
        if (/^uploads\/chat\/(?:emojis|avatars)\//.test(caminho)) await apagarArquivos(raizes, [caminho]);
        if (afetadas(await db.execute(sql`DELETE FROM chat_custom_emojis WHERE id = ${id}`)) > 0) {
          await autenticado(req).auditar('delete_emoji', 'custom_emoji', id, {
            old: { name: e.name },
            new: null,
          });
        }
      }
      return { mensagem: M.emojiRemovido };
    },
  );

  // -------------------------------------------------------------------------
  // Mensagens: janela de exclusão (CH40)
  // -------------------------------------------------------------------------

  app.get(
    '/mensagens',
    { config: { perm: 'chat:settings.view' }, schema: { response: { 200: C.MensagensConfigResposta } } },
    async () => {
      const s = await lerConfiguracoes(db, [CHAVE_JANELA, CHAVE_EXCECAO_MODERADOR]);
      const j = configDaJanela(s.get(CHAVE_JANELA), s.get(CHAVE_EXCECAO_MODERADOR));
      return { janelaSegundos: j.janela, excecaoModerador: j.excecaoModerador };
    },
  );

  app.put(
    '/mensagens',
    {
      config: { perm: 'chat:settings.edit' },
      schema: { body: C.MensagensConfigEntrada, response: { 200: C.MensagemResposta, ...erros } },
    },
    async (req) => {
      // Teto de 24 h e piso de 0 ("ninguém exclui"), como o saveSettings.
      const janela = Math.max(0, Math.min(86_400, req.body.janelaSegundos));
      const excecao = req.body.excecaoModerador ? '1' : '0';
      const tabela = tabelaDeConfiguracoes(config);
      await gravarConfiguracao(db, CHAVE_JANELA, String(janela), tabela);
      await gravarConfiguracao(db, CHAVE_EXCECAO_MODERADOR, excecao, tabela);
      await autenticado(req).auditar('chat_settings_saved', 'settings', null, {
        old: null,
        new: { delete_window_seconds: janela, moderator_bypass: excecao },
      });
      return { mensagem: M.configuracoesSalvas };
    },
  );
};
