/**
 * Locais com QR (MA76, MA77), notificações do módulo (MA85–MA88) e busca
 * global (MA90, MA91) da Manutenção. Sob {BASE_PATH}/api/manutencao.
 *
 * Notificações: só as da pessoa com module = 'manutencao', pelos serviços do
 * núcleo; o link gravado (formato antigo) sai TRADUZIDO, nunca cru (XN5); o
 * GET não grava nada (DM1): os avisos que o PHP gravava viram destaques.
 * Busca: cada bloco exige o `.view` do recurso (XM8, DM9).
 */
import { and, asc, desc, eq, isNotNull, isNull, like, or, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  manEquipment,
  manParts,
  manQrLocations,
  manSectors,
  manServiceOrders,
  manTechnicians,
  notifications,
} from '@unificar/db';
import { Manutencao, OkResposta, trimPhp } from '@unificar/shared';
import { z } from 'zod';
import { autenticado } from '../../contextos/autenticado';
import { itemParaTela, marcarLida } from '../../nucleo/notificacoes';
import { destinoDoLink } from '../../nucleo/tradutor';
import { MODULOS } from '../index';
import { destaquesDoModulo } from './avisos';
import {
  SLUG,
  bytesUtf8,
  comView,
  likeContendo,
  linkDoLocal,
  termoDoCodigo,
  tokenHex,
  unidadeDa,
} from './comum';
import { recusar } from './rotasConfiguracao';

const { MENSAGENS_MANUTENCAO: M, LIMITES_MANUTENCAO: L, LIMITES_COLUNAS_MANUTENCAO: LC } = Manutencao;

const ParamIdNotificacao = z.object({ id: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER) });

export const rotasDiversas: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;

  // ------------------------------------------------------- locais (MA76-77)
  app.get(
    '/locais-qr',
    {
      config: { perm: 'manutencao:qr_locations.view' },
      schema: { response: { 200: Manutencao.ListaLocaisQrResposta } },
    },
    async (req) => {
      const hid = unidadeDa(req);
      const locais = await db
        .select({
          id: manQrLocations.id,
          nome: manQrLocations.name,
          descricao: manQrLocations.description,
          setorId: manQrLocations.sectorId,
          setor: manSectors.name,
          status: manQrLocations.status,
          token: manQrLocations.token,
        })
        .from(manQrLocations)
        .leftJoin(manSectors, eq(manSectors.id, manQrLocations.sectorId))
        .where(eq(manQrLocations.hospitalId, hid))
        .orderBy(asc(manQrLocations.name), asc(manQrLocations.id));
      // Setores ATIVOS do select; o setor atual de um local, se inativo, entra marcado (XM10).
      const emUso = new Set(locais.map((l) => l.setorId).filter((s): s is number => s !== null));
      const setores = await db
        .select({ id: manSectors.id, rotulo: manSectors.name, status: manSectors.status })
        .from(manSectors)
        .where(eq(manSectors.hospitalId, hid))
        .orderBy(asc(manSectors.name), asc(manSectors.id));
      return {
        itens: locais.map(({ token, ...l }) => ({ ...l, link: linkDoLocal(config, token) })),
        setores: setores
          .filter((s) => s.status === 'active' || emUso.has(s.id))
          .map((s) => ({ id: s.id, rotulo: s.rotulo, ativo: s.status === 'active' })),
      };
    },
  );

  /** Nome (obrigatório e teto), descrição (teto) e setor da unidade (XM9, XM20). */
  async function conferirLocal(
    hid: number,
    d: { nome: string; setorId: number | null; descricao: string | null },
  ): Promise<{ mensagem: string; campo: string } | null> {
    if (d.nome === '') return { mensagem: M.nomeLocalObrigatorio, campo: 'nome' };
    if ([...d.nome].length > LC.nomeLocal) return { mensagem: M.nomeLocalLongo, campo: 'nome' };
    if (d.descricao !== null && bytesUtf8(d.descricao) > LC.textoBytes) {
      return { mensagem: M.textoLongo('A descrição'), campo: 'descricao' };
    }
    if (d.setorId !== null) {
      const [s] = await db
        .select({ id: manSectors.id })
        .from(manSectors)
        .where(and(eq(manSectors.id, d.setorId), eq(manSectors.hospitalId, hid)))
        .limit(1);
      if (!s) return { mensagem: M.setorNaoEncontrado, campo: 'setorId' };
    }
    return null;
  }

  app.post(
    '/locais-qr',
    {
      config: { perm: comView('manutencao:qr_locations.create') },
      schema: { body: Manutencao.LocalQrEntrada, response: { 200: Manutencao.CriacaoLocalQrResposta } },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const erro = await conferirLocal(hid, req.body);
      if (erro) return recusar(reply, erro.mensagem, erro.campo);
      const token = tokenHex(16);
      const [r] = await db.insert(manQrLocations).values({
        hospitalId: hid,
        sectorId: req.body.setorId,
        name: req.body.nome,
        description: req.body.descricao,
        token,
      });
      await autenticado(req).auditar('create', 'qr_locations', r.insertId);
      return {
        mensagem: M.localCriado(token),
        tipo: 'sucesso' as const,
        id: r.insertId,
        token,
        link: linkDoLocal(config, token),
      };
    },
  );

  app.put(
    '/locais-qr/:id',
    {
      config: { perm: comView('manutencao:qr_locations.edit') },
      schema: { params: Manutencao.ParamId, body: Manutencao.LocalQrEdicaoEntrada },
    },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const erro = await conferirLocal(hid, req.body);
      if (erro) return recusar(reply, erro.mensagem, erro.campo);
      const [existe] = await db
        .select({ id: manQrLocations.id })
        .from(manQrLocations)
        .where(and(eq(manQrLocations.id, req.params.id), eq(manQrLocations.hospitalId, hid)))
        .limit(1);
      if (!existe) return recusar(reply, M.localNaoEncontrado, undefined, 404);
      await db
        .update(manQrLocations)
        .set({
          name: req.body.nome,
          sectorId: req.body.setorId,
          description: req.body.descricao,
          status: req.body.status,
        })
        .where(and(eq(manQrLocations.id, req.params.id), eq(manQrLocations.hospitalId, hid)));
      await autenticado(req).auditar('update', 'qr_locations', req.params.id);
      return { mensagem: M.localAtualizado, tipo: 'sucesso' as const };
    },
  );

  app.delete(
    '/locais-qr/:id',
    { config: { perm: comView('manutencao:qr_locations.delete') }, schema: { params: Manutencao.ParamId } },
    async (req, reply) => {
      const [r] = await db
        .delete(manQrLocations)
        .where(and(eq(manQrLocations.id, req.params.id), eq(manQrLocations.hospitalId, unidadeDa(req))));
      if (r.affectedRows === 0) return recusar(reply, M.localNaoEncontrado, undefined, 404);
      await autenticado(req).auditar('delete', 'qr_locations', req.params.id);
      return { mensagem: M.localRemovido, tipo: 'sucesso' as const };
    },
  );

  // --------------------------------------------------- notificações (MA85)
  const n = notifications;
  const daPessoa = (req: FastifyRequest) =>
    and(eq(n.userId, autenticado(req).usuario.id), eq(n.module, SLUG));
  const traduzir = (link: string | null): string | null =>
    destinoDoLink(link, { appUrl: config.APP_URL, basePath: config.BASE_PATH, modulos: MODULOS })?.caminho ??
    null;
  // As do módulo nunca são do canal de denúncias (o canal é module = 'rh',
  // XN21): sem id opaco nem hora cheia, e o segredo do id opaco não é usado
  // (marcarLida com id positivo nunca acha uma do canal).
  const tela = { traduzir, segredo: '' };

  app.get(
    '/notificacoes',
    {
      config: { perm: 'manutencao:notifications.view' },
      schema: { response: { 200: Manutencao.NotificacoesDoModulo } },
    },
    async (req) => {
      const linhas = await db
        .select({
          id: n.id,
          titulo: n.title,
          mensagem: n.message,
          link: n.link,
          modulo: n.module,
          tipo: n.type,
          lidaEm: n.readAt,
          em: n.createdAt,
        })
        .from(n)
        .where(daPessoa(req))
        // As não lidas primeiro, depois as mais novas (desempate pelo id, XM12).
        .orderBy(sql`${n.readAt} IS NULL DESC`, desc(n.createdAt), desc(n.id))
        .limit(L.notificacoesDaTela);
      // O selo conta TODAS as não lidas do módulo (XM25, fid1-05): o PHP
      // contava só as que cabiam nas 100 da lista (notifications.php:118-122)
      // e o selo parava em 100 (PDM23).
      const [c] = await db
        .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
        .from(n)
        .where(and(daPessoa(req), isNull(n.readAt)));
      return {
        itens: linhas.map((l) => itemParaTela({ ...l, doCanal: false }, autenticado(req).usuario.id, tela)),
        naoLidas: c?.n ?? 0,
        destaques: await destaquesDoModulo(db, unidadeDa(req)),
      };
    },
  );

  app.post(
    '/notificacoes/:id/lida',
    {
      config: { perm: 'manutencao:notifications.view' },
      schema: { params: ParamIdNotificacao, response: { 200: OkResposta } },
    },
    async (req) => {
      // Só a da pessoa e do módulo (sem aviso, como o PHP).
      const [dela] = await db
        .select({ id: n.id })
        .from(n)
        .where(and(eq(n.id, req.params.id), daPessoa(req)))
        .limit(1);
      if (dela) await marcarLida(db, autenticado(req).usuario.id, req.params.id, tela.segredo);
      return { ok: true as const };
    },
  );

  app.post(
    '/notificacoes/marcar-todas-lidas',
    { config: { perm: 'manutencao:notifications.view' } },
    async (req) => {
      await db
        .update(n)
        .set({ readAt: sql`NOW()` })
        .where(and(daPessoa(req), isNull(n.readAt)));
      return { mensagem: M.todasMarcadasLidas, tipo: 'sucesso' as const };
    },
  );

  app.post(
    '/notificacoes/limpar-lidas',
    { config: { perm: 'manutencao:notifications.view' } },
    async (req) => {
      await db.delete(n).where(and(daPessoa(req), isNotNull(n.readAt)));
      return { mensagem: M.lidasRemovidas, tipo: 'sucesso' as const };
    },
  );

  // ---------------------------------------------------------- busca (MA90)
  app.get(
    '/busca',
    {
      config: { perm: 'manutencao:search.view' },
      schema: { querystring: Manutencao.ConsultaBusca, response: { 200: Manutencao.BuscaResposta } },
    },
    async (req) => {
      const q = trimPhp(req.query.q);
      // XM17: 2 caracteres de verdade (o PHP contava bytes).
      if ([...q].length < L.buscaMinimo) {
        return { q, curta: q !== '', equipamentos: null, os: null, pecas: null, tecnicos: null };
      }
      const ctx = autenticado(req);
      const pode = (chave: string) => ctx.permissoes.pode(ctx.usuario.id, SLUG, chave);
      const hid = unidadeDa(req);
      const l = likeContendo(q);
      const max = L.buscaPorBloco;
      // Erro de um bloco não derruba os outros (paridade).
      const bloco = async <T>(chave: string, consulta: () => Promise<T[]>): Promise<T[] | null> => {
        if (!(await pode(chave))) return null;
        try {
          return await consulta();
        } catch (e) {
          req.log.warn({ err: e, bloco: chave }, 'manutencao: bloco da busca falhou');
          return [];
        }
      };
      const [equipamentos, os, pecas, tecnicos] = await Promise.all([
        bloco('equipment.view', () =>
          db
            .select({
              id: manEquipment.id,
              nome: manEquipment.name,
              codigoPatrimonial: manEquipment.code,
              codigo: manEquipment.assetCode,
              status: manEquipment.status,
              criticidade: manEquipment.criticality,
            })
            .from(manEquipment)
            .where(
              and(
                eq(manEquipment.hospitalId, hid),
                or(
                  like(manEquipment.name, l),
                  like(manEquipment.code, l),
                  like(manEquipment.serialNumber, l),
                  like(manEquipment.assetCode, likeContendo(termoDoCodigo(q))),
                ),
              ),
            )
            .orderBy(asc(manEquipment.id))
            .limit(max),
        ),
        bloco('service_orders.view', () =>
          db
            .select({
              id: manServiceOrders.id,
              numero: manServiceOrders.osNumber,
              titulo: manServiceOrders.title,
              status: manServiceOrders.status,
            })
            .from(manServiceOrders)
            .where(
              and(
                eq(manServiceOrders.hospitalId, hid),
                or(like(manServiceOrders.osNumber, l), like(manServiceOrders.title, l)),
              ),
            )
            .orderBy(asc(manServiceOrders.id))
            .limit(max),
        ),
        bloco('stock.view', () =>
          db
            .select({
              id: manParts.id,
              nome: manParts.name,
              codigo: manParts.code,
              quantidade: manParts.quantity,
              minimo: manParts.minQuantity,
            })
            .from(manParts)
            .where(and(eq(manParts.hospitalId, hid), or(like(manParts.name, l), like(manParts.code, l))))
            .orderBy(asc(manParts.id))
            .limit(max),
        ),
        bloco('technicians.view', () =>
          db
            .select({
              id: manTechnicians.id,
              nome: manTechnicians.name,
              especialidade: manTechnicians.specialty,
              status: manTechnicians.status,
            })
            .from(manTechnicians)
            .where(
              and(
                eq(manTechnicians.hospitalId, hid),
                or(like(manTechnicians.name, l), like(manTechnicians.specialty, l)),
              ),
            )
            .orderBy(asc(manTechnicians.id))
            .limit(max),
        ),
      ]);
      return { q, curta: false, equipamentos, os, pecas, tecnicos };
    },
  );
};
