/**
 * Rotas do módulo que valem para qualquer pessoa com acesso a ele — o "ao
 * menos uma permissão no módulo" do index.php (D5), declarado como a lista
 * de TODAS as chaves documentos:* (basta uma):
 *
 *  - notificações do módulo (controllers/notifications.php e
 *    models/notification.php; D117–D121): só as da pessoa, com
 *    module = 'documentos', na tabela notifications do núcleo;
 *  - setor em foco (dashboard_switch_sector, api_sectors e o seletor do topo;
 *    D16–D18);
 *  - situação do módulo (api_index; D122).
 *
 * As notificações não são auditadas, como no PHP; a troca do setor em foco é
 * (sector_context_switch).
 */
import { and, desc, eq, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { notifications } from '@unificar/db';
import { Documentos, ErroApi, OkResposta, PERM_KEYS, inteiroPhp, type PermKey } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import {
  acharSetorAtivo,
  escopoDe,
  gravarFoco,
  setorEmFoco,
  setorPermitido,
  setoresOferecidos,
} from './escopo';

const D = Documentos;
const M = D.MENSAGENS_DOCUMENTOS;

/** Qualquer permissão do módulo (o acesso ao módulo do index.php). */
export const QUALQUER_DO_MODULO: readonly PermKey[] = PERM_KEYS.filter((k) => k.startsWith('documentos:'));

const MODULO = 'documentos';

export const rotasDeNotificacoes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;
  const n = notifications;

  const daPessoa = (req: FastifyRequest): SQL =>
    and(eq(n.module, MODULO), eq(n.userId, autenticado(req).usuario.id))!;

  /** notification_count/list: all, unread, read; outro valor = todas. */
  const doFiltro = (filtro: string): SQL | undefined =>
    filtro === 'unread' ? isNull(n.readAt) : filtro === 'read' ? isNotNull(n.readAt) : undefined;

  // ---------------------------------------------------------------------
  // Notificações (D117–D121)
  // ---------------------------------------------------------------------

  app.get(
    '/notificacoes',
    {
      config: { perm: QUALQUER_DO_MODULO },
      schema: { querystring: D.FiltroNotificacoes, response: { 200: D.ListaNotificacoesResposta } },
    },
    async (req) => {
      const onde = and(daPessoa(req), doFiltro(req.query.filtro.trim()));
      const [c] = await db
        .select({ total: sql<number>`COUNT(*)`.mapWith(Number) })
        .from(n)
        .where(onde);
      const total = c?.total ?? 0;
      const porPagina = D.POR_PAGINA_DOCUMENTOS;
      const paginas = Math.max(1, Math.ceil(total / porPagina));
      const pagina = Math.min(Math.max(1, inteiroPhp(req.query.pagina)), paginas);
      // O link gravado pelo cron não aparece na tela (D117): não sai daqui.
      const linhas = await db
        .select({
          id: n.id,
          titulo: n.title,
          mensagem: n.message,
          tipo: n.type,
          em: n.createdAt,
          lidaEm: n.readAt,
        })
        .from(n)
        .where(onde)
        .orderBy(desc(n.createdAt), desc(n.id))
        .limit(porPagina)
        .offset((pagina - 1) * porPagina);
      return {
        itens: linhas.map(({ lidaEm, ...l }) => ({ ...l, lida: lidaEm !== null })),
        paginacao: { total, pagina, paginas, porPagina },
      };
    },
  );

  app.get(
    '/notificacoes/contagem',
    { config: { perm: QUALQUER_DO_MODULO }, schema: { response: { 200: D.ContagemNotificacoesResposta } } },
    async (req) => {
      const [c] = await db
        .select({ total: sql<number>`COUNT(*)`.mapWith(Number) })
        .from(n)
        .where(and(daPessoa(req), isNull(n.readAt)));
      return { naoLidas: c?.total ?? 0 };
    },
  );

  app.post(
    '/notificacoes/:id/lida',
    {
      config: { perm: QUALQUER_DO_MODULO },
      schema: { params: D.ParamIdNotificacao, response: { 200: OkResposta } },
    },
    async (req) => {
      // Só a da pessoa, do módulo e ainda não lida; sem aviso (D118).
      await db
        .update(n)
        .set({ readAt: sql`NOW()` })
        .where(and(eq(n.id, req.params.id), daPessoa(req), isNull(n.readAt)));
      return { ok: true as const };
    },
  );

  app.post(
    '/notificacoes/marcar-todas-lidas',
    {
      config: { perm: QUALQUER_DO_MODULO },
      schema: { response: { 200: D.MensagemResposta, 500: ErroApi } },
    },
    async (req, reply) => {
      try {
        await db
          .update(n)
          .set({ readAt: sql`NOW()` })
          .where(and(daPessoa(req), isNull(n.readAt)));
      } catch (e) {
        req.log.error({ err: e }, 'marcar notificações como lidas falhou');
        return reply.code(500).send({ erro: 'gravacao', mensagem: M.erroAtualizarNotificacoes });
      }
      return { mensagem: M.notificacoesTodasLidas, tipo: 'sucesso' as const };
    },
  );

  app.delete(
    '/notificacoes/:id',
    {
      config: { perm: QUALQUER_DO_MODULO },
      schema: { params: D.ParamIdNotificacao, response: { 200: OkResposta } },
    },
    async (req) => {
      // A tabela do núcleo não tem exclusão lógica: remover = DELETE (D120).
      await db.delete(n).where(and(eq(n.id, req.params.id), daPessoa(req)));
      return { ok: true as const };
    },
  );

  // ---------------------------------------------------------------------
  // Setor em foco (D15–D18)
  // ---------------------------------------------------------------------

  async function estadoDoFoco(req: FastifyRequest) {
    const [foco, setores, escopo] = await Promise.all([
      setorEmFoco(req),
      setoresOferecidos(req),
      escopoDe(req),
    ]);
    return { setorId: foco.id, setorNome: foco.nome, escopoTotal: escopo.total, setores };
  }

  app.get(
    '/setor-em-foco',
    { config: { perm: QUALQUER_DO_MODULO }, schema: { response: { 200: D.SetorEmFocoResposta } } },
    async (req) => estadoDoFoco(req),
  );

  app.put(
    '/setor-em-foco',
    {
      config: { perm: QUALQUER_DO_MODULO },
      schema: { body: D.TrocaSetorEntrada, response: { 200: D.TrocaSetorResposta, 403: ErroApi } },
    },
    async (req) => {
      const ctx = autenticado(req);
      let setorId = req.body.setorId;
      let aviso: string | null = null;
      if (setorId > 0) {
        const s = await acharSetorAtivo(db, setorId, ctx.sessao.hospitalId);
        // Fora do escopo o setor "não existe" para a pessoa: a mesma mensagem de propósito.
        if (!s || !setorPermitido(await escopoDe(req), setorId)) {
          aviso = M.setorNaoEncontradoOuInativo;
          setorId = 0;
        }
      }
      await gravarFoco(req, setorId);
      // O PHP grava o número recebido (até um negativo, que a próxima página zera).
      await ctx.auditar('sector_context_switch', null, null, `sector_id=${setorId}`);
      return { ...(await estadoDoFoco(req)), aviso, tipoAviso: aviso ? ('erro' as const) : null };
    },
  );

  // ---------------------------------------------------------------------
  // Situação do módulo (D122)
  // ---------------------------------------------------------------------

  app.get(
    '/situacao',
    { config: { perm: QUALQUER_DO_MODULO }, schema: { response: { 200: D.SituacaoModuloResposta } } },
    async () => ({ app: 'Gestão Documental' as const, versao: '2.0.0' as const, status: 'ok' as const }),
  );
};
