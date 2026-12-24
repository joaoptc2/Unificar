/**
 * Setores e categorias de equipamentos — o painel da Manutenção na
 * Administração central (docs/porte-manutencao.md MA22–MA28;
 * M/lib/admin_actions.php). Rotas sob {BASE_PATH}/api/manutencao/configuracao.
 * O admin global alcança as duas abas (tem todas as chaves do catálogo).
 *
 * Como no PHP, a recusa de CSRF desta tela NÃO é auditada (MA11): estas
 * rotas não declaram auditarRecusaDeCsrf. As escritas exigem só a ação
 * (sectors.* / categories.*), sem o `.view`, como o manAdminHandlePost da rota
 * legada page=admin (vc-fid-01, ESCRITAS_SO_COM_A_ACAO em comum.ts); as listas
 * exigem o `.view`, como o painel (admin_panel.php:24).
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { manEquipment, manEquipmentCategories, manSectors } from '@unificar/db';
import { Manutencao } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { bytesUtf8, unidadeDa } from './comum';

const { MENSAGENS_MANUTENCAO: M, LIMITES_COLUNAS_MANUTENCAO: LC } = Manutencao;

/** 422 com a mensagem do PHP. */
export function recusar(reply: FastifyReply, mensagem: string, campo?: string, status = 422) {
  return reply.code(status).send({
    erro: status === 404 ? 'nao_encontrado' : status === 409 ? 'conflito' : 'validacao',
    mensagem,
    ...(campo ? { campo } : {}),
  });
}

/** Uma recusa com o código e o texto (500 da gravação, 413, 429...). */
export function falhar(reply: FastifyReply, status: number, erro: string, mensagem: string) {
  return reply.code(status).send({ erro, mensagem });
}

/** Nome (obrigatório e teto) e descrição (teto em bytes) do setor ou da categoria. */
function conferirNomeEDescricao(
  reply: FastifyReply,
  nome: string,
  descricao: string | null,
  obrigatorio: string,
  teto: number,
): FastifyReply | null {
  if (nome === '') return recusar(reply, obrigatorio, 'nome');
  if ([...nome].length > teto) return recusar(reply, M.nomeSetorLongo, 'nome');
  if (descricao !== null && bytesUtf8(descricao) > LC.textoBytes)
    return recusar(reply, M.textoLongo('Descrição'), 'descricao');
  return null;
}

export const rotasDaConfiguracao: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;

  const auditar = (req: FastifyRequest, acao: string, entidade: string, id: number) =>
    autenticado(req).auditar(acao, entidade, id);

  // ---------------------------------------------------------------- setores
  app.get(
    '/setores',
    {
      config: { perm: 'manutencao:sectors.view' },
      schema: { response: { 200: Manutencao.ListaSetoresResposta } },
    },
    async (req) => {
      const linhas = await db
        .select({
          id: manSectors.id,
          nome: manSectors.name,
          descricao: manSectors.description,
          status: manSectors.status,
          equipamentos: sql<number>`COUNT(${manEquipment.id})`.mapWith(Number),
        })
        .from(manSectors)
        .leftJoin(manEquipment, eq(manEquipment.sectorId, manSectors.id))
        .where(eq(manSectors.hospitalId, unidadeDa(req)))
        .groupBy(manSectors.id)
        .orderBy(asc(manSectors.name), asc(manSectors.id));
      return { itens: linhas };
    },
  );

  app.post(
    '/setores',
    { config: { perm: 'manutencao:sectors.create' }, schema: { body: Manutencao.SetorEntrada } },
    async (req, reply) => {
      const { nome, descricao } = req.body;
      const ruim = conferirNomeEDescricao(reply, nome, descricao, M.informeNomeSetor, LC.nomeSetor);
      if (ruim) return ruim;
      const [r] = await db
        .insert(manSectors)
        .values({ hospitalId: unidadeDa(req), name: nome, description: descricao });
      await auditar(req, 'create', 'man_sectors', r.insertId);
      return { mensagem: M.setorAdicionado, tipo: 'sucesso' as const };
    },
  );

  app.put(
    '/setores/:id',
    {
      config: { perm: 'manutencao:sectors.edit' },
      schema: { params: Manutencao.ParamId, body: Manutencao.SetorEdicaoEntrada },
    },
    async (req, reply) => {
      const { nome, descricao, status } = req.body;
      const ruim = conferirNomeEDescricao(reply, nome, descricao, M.informeNomeSetor, LC.nomeSetor);
      if (ruim) return ruim;
      const hid = unidadeDa(req);
      await db
        .update(manSectors)
        .set({ name: nome, description: descricao, status })
        .where(and(eq(manSectors.id, req.params.id), eq(manSectors.hospitalId, hid)));
      const [existe] = await db
        .select({ id: manSectors.id })
        .from(manSectors)
        .where(and(eq(manSectors.id, req.params.id), eq(manSectors.hospitalId, hid)))
        .limit(1);
      if (!existe) return recusar(reply, M.setorNaoEncontrado, undefined, 404);
      await auditar(req, 'update', 'man_sectors', req.params.id);
      return { mensagem: M.setorAtualizado, tipo: 'sucesso' as const };
    },
  );

  app.delete(
    '/setores/:id',
    { config: { perm: 'manutencao:sectors.delete' }, schema: { params: Manutencao.ParamId } },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const [uso] = await db
        .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
        .from(manEquipment)
        .where(and(eq(manEquipment.sectorId, req.params.id), eq(manEquipment.hospitalId, hid)));
      if ((uso?.n ?? 0) > 0) return recusar(reply, M.setorEmUso(uso!.n), undefined, 409);
      const [r] = await db
        .delete(manSectors)
        .where(and(eq(manSectors.id, req.params.id), eq(manSectors.hospitalId, hid)));
      if (r.affectedRows === 0) return recusar(reply, M.setorNaoEncontrado, undefined, 404);
      await auditar(req, 'delete', 'man_sectors', req.params.id);
      return { mensagem: M.setorRemovido, tipo: 'sucesso' as const };
    },
  );

  // ------------------------------------------------------------- categorias
  app.get(
    '/categorias',
    {
      config: { perm: 'manutencao:categories.view' },
      schema: { response: { 200: Manutencao.ListaCategoriasResposta } },
    },
    async (req) => {
      const linhas = await db
        .select({
          id: manEquipmentCategories.id,
          nome: manEquipmentCategories.name,
          descricao: manEquipmentCategories.description,
          equipamentos: sql<number>`COUNT(${manEquipment.id})`.mapWith(Number),
        })
        .from(manEquipmentCategories)
        .leftJoin(manEquipment, eq(manEquipment.categoryId, manEquipmentCategories.id))
        .where(eq(manEquipmentCategories.hospitalId, unidadeDa(req)))
        .groupBy(manEquipmentCategories.id)
        .orderBy(asc(manEquipmentCategories.name), asc(manEquipmentCategories.id));
      return { itens: linhas };
    },
  );

  app.post(
    '/categorias',
    {
      config: { perm: 'manutencao:categories.create' },
      schema: { body: Manutencao.CategoriaEntrada },
    },
    async (req, reply) => {
      const { nome, descricao } = req.body;
      const ruim = conferirNomeEDescricao(reply, nome, descricao, M.informeNomeCategoria, LC.nomeCategoria);
      if (ruim) return ruim;
      const [r] = await db
        .insert(manEquipmentCategories)
        .values({ hospitalId: unidadeDa(req), name: nome, description: descricao });
      await auditar(req, 'create', 'man_equipment_categories', r.insertId);
      return { mensagem: M.categoriaAdicionada, tipo: 'sucesso' as const };
    },
  );

  app.put(
    '/categorias/:id',
    {
      config: { perm: 'manutencao:categories.edit' },
      schema: { params: Manutencao.ParamId, body: Manutencao.CategoriaEntrada },
    },
    async (req, reply) => {
      const { nome, descricao } = req.body;
      const ruim = conferirNomeEDescricao(reply, nome, descricao, M.informeNomeCategoria, LC.nomeCategoria);
      if (ruim) return ruim;
      const hid = unidadeDa(req);
      await db
        .update(manEquipmentCategories)
        .set({ name: nome, description: descricao })
        .where(and(eq(manEquipmentCategories.id, req.params.id), eq(manEquipmentCategories.hospitalId, hid)));
      const [existe] = await db
        .select({ id: manEquipmentCategories.id })
        .from(manEquipmentCategories)
        .where(and(eq(manEquipmentCategories.id, req.params.id), eq(manEquipmentCategories.hospitalId, hid)))
        .limit(1);
      if (!existe) return recusar(reply, M.categoriaNaoEncontrada, undefined, 404);
      await auditar(req, 'update', 'man_equipment_categories', req.params.id);
      return { mensagem: M.categoriaAtualizada, tipo: 'sucesso' as const };
    },
  );

  app.delete(
    '/categorias/:id',
    { config: { perm: 'manutencao:categories.delete' }, schema: { params: Manutencao.ParamId } },
    async (req, reply) => {
      const hid = unidadeDa(req);
      const [uso] = await db
        .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
        .from(manEquipment)
        .where(and(eq(manEquipment.categoryId, req.params.id), eq(manEquipment.hospitalId, hid)));
      if ((uso?.n ?? 0) > 0) return recusar(reply, M.categoriaEmUso(uso!.n), undefined, 409);
      const [r] = await db
        .delete(manEquipmentCategories)
        .where(and(eq(manEquipmentCategories.id, req.params.id), eq(manEquipmentCategories.hospitalId, hid)));
      if (r.affectedRows === 0) return recusar(reply, M.categoriaNaoEncontrada, undefined, 404);
      await auditar(req, 'delete', 'man_equipment_categories', req.params.id);
      return { mensagem: M.categoriaRemovida, tipo: 'sucesso' as const };
    },
  );
};
