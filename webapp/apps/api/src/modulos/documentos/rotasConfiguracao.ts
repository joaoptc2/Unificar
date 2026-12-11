/**
 * Configuração do módulo — {BASE_PATH}/api/documentos/configuracao/... —
 * porte de modules/documentos/controllers/admin.php e models/sector.php
 * (setores, usuários do setor, categorias; D102–D116). As telas moram na
 * Administração do app novo (/admin/documentos); as regras e os textos são
 * os do PHP, e a auditoria vai no formato do audit_log() do módulo.
 *
 * Salvar os usuários do setor e remover um setor rodam numa transação (X10,
 * a regra do piloto: uma falha no meio desfaz tudo). No caminho normal o
 * resultado é o do PHP — inclusive com um id de usuário inexistente: o
 * INSERT IGNORE dos dois lados rebaixa a falha da chave estrangeira a aviso,
 * grava os ids válidos, diz sucesso e conta o inexistente em "incluído(s)" e
 * no add= da auditoria (PD24, paridade; fid-04).
 */
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  docDocumentCategories,
  docDocuments,
  docIndicators,
  docSectors,
  docUserSectors,
  users,
} from '@unificar/db';
import { Documentos, ErroApi, ParamId } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { acharSetor, esquecerEscopo, gravarFoco } from './escopo';
import { falsoPhp, inteiroValidado, limparPhp, ouNulo } from './regras';

const D = Documentos;
const M = D.MENSAGENS_DOCUMENTOS;
const erros = { 404: ErroApi, 422: ErroApi, 500: ErroApi } as const;

/** Linhas por INSERT/DELETE na gravação dos usuários do setor (carga2-04). */
export const LOTE_USUARIOS_DO_SETOR = 1000;

function* emLotes<T>(itens: readonly T[], tamanho: number): Generator<T[]> {
  for (let i = 0; i < itens.length; i += tamanho) yield itens.slice(i, i + tamanho);
}

/**
 * array_diff dos dois lados (sector_set_users), com Set: O(n + m). Com
 * includes, 100 000 ids contra 3 000 vínculos paravam o laço de eventos por
 * ~1,3 s a cada pedido (carga2-04).
 */
export function diferencaDeVinculos(
  atuais: readonly number[],
  desejados: readonly number[],
): { incluir: number[]; remover: number[] } {
  const jaVinculados = new Set(atuais);
  const querVinculados = new Set(desejados);
  return {
    incluir: desejados.filter((u) => !jaVinculados.has(u)),
    remover: atuais.filter((u) => !querVinculados.has(u)),
  };
}

function auditar(req: FastifyRequest, acao: string, detalhes: string): Promise<void> {
  return autenticado(req).auditar(acao, null, null, detalhes);
}

export const rotasDaConfiguracao: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;

  /** sector_find() + "da unidade da sessão" (o filtro de todas as ações de setor). */
  async function setorDaUnidade(req: FastifyRequest, id: number) {
    const s = await acharSetor(db, id);
    return s && s.hospitalId === autenticado(req).sessao.hospitalId ? s : null;
  }

  // ---------------------------------------------------------------------
  // Setores (D104–D108)
  // ---------------------------------------------------------------------

  app.get(
    '/setores',
    {
      config: { perm: 'documentos:sectors.view' },
      schema: { response: { 200: D.ListaSetoresConfigResposta } },
    },
    async (req) => {
      const s = docSectors;
      // A coluna do setor qualificada com a tabela: numa consulta de uma tabela
      // só, o Drizzle escreve só `id`, e dentro da subconsulta o `id` seria o
      // da tabela de dentro (todas as linhas saíam com a mesma contagem).
      const idDoSetor = sql`${sql.identifier('doc_sectors')}.${sql.identifier('id')}`;
      // sector_list_all(): todos os não excluídos da unidade (inclusive
      // inativos), por nome, com as contagens da tabela.
      const linhas = await db
        .select({
          id: s.id,
          nome: s.name,
          codigo: s.code,
          descricao: s.description,
          ativo: s.isActive,
          documentos:
            sql<number>`(SELECT COUNT(*) FROM ${docDocuments} d WHERE d.sector_id = ${idDoSetor} AND d.deleted_at IS NULL)`.mapWith(
              Number,
            ),
          indicadores:
            sql<number>`(SELECT COUNT(*) FROM ${docIndicators} i WHERE i.sector_id = ${idDoSetor} AND i.deleted_at IS NULL)`.mapWith(
              Number,
            ),
          usuarios:
            sql<number>`(SELECT COUNT(*) FROM ${docUserSectors} us WHERE us.sector_id = ${idDoSetor})`.mapWith(
              Number,
            ),
        })
        .from(s)
        .where(and(eq(s.hospitalId, autenticado(req).sessao.hospitalId), isNull(s.deletedAt)))
        .orderBy(asc(s.name));
      return {
        setores: linhas.map((l) => ({
          ...l,
          codigo: falsoPhp(l.codigo) ? null : l.codigo,
          descricao: falsoPhp(l.descricao) ? null : l.descricao,
        })),
      };
    },
  );

  app.post(
    '/setores',
    {
      config: { perm: 'documentos:sectors.create' },
      schema: { body: D.SalvarSetorEntrada, response: { 200: D.CriacaoConfigResposta, ...erros } },
    },
    async (req, reply) => {
      const nome = limparPhp(req.body.nome);
      const codigo = ouNulo(limparPhp(req.body.codigo));
      const descricao = limparPhp(req.body.descricao);
      if (falsoPhp(nome))
        return reply.code(422).send({ erro: 'validacao', mensagem: M.nomeSetorObrigatorio });
      let id: number;
      try {
        const [r] = await db.insert(docSectors).values({
          hospitalId: autenticado(req).sessao.hospitalId,
          name: nome,
          code: codigo,
          description: descricao,
          isActive: true,
        });
        id = r.insertId;
      } catch (e) {
        req.log.error({ err: e }, 'criação de setor falhou');
        return reply.code(500).send({ erro: 'gravacao', mensagem: M.erroCriarSetor });
      }
      esquecerEscopo(req);
      await auditar(req, 'sector_created', `id=${id}, name=${nome}`);
      return { id, mensagem: M.setorCriado };
    },
  );

  app.put(
    '/setores/:id',
    {
      config: { perm: 'documentos:sectors.edit' },
      schema: {
        params: ParamId,
        body: D.SalvarSetorEntrada,
        response: { 200: D.MensagemResposta, ...erros },
      },
    },
    async (req, reply) => {
      const id = req.params.id;
      const nome = limparPhp(req.body.nome);
      const codigo = ouNulo(limparPhp(req.body.codigo));
      const descricao = limparPhp(req.body.descricao);
      const ativo = req.body.ativo;
      // Aqui o PHP compara com '' (um nome "0" passa), e não com o empty() da criação.
      if (!(await setorDaUnidade(req, id)) || nome === '') {
        return reply.code(422).send({ erro: 'validacao', mensagem: M.dadosInvalidos });
      }
      try {
        await db
          .update(docSectors)
          .set({ name: nome, code: codigo, description: descricao, isActive: ativo, updatedAt: sql`NOW()` })
          .where(eq(docSectors.id, id));
      } catch (e) {
        req.log.error({ err: e }, 'edição de setor falhou');
        return reply.code(500).send({ erro: 'gravacao', mensagem: M.erroAtualizarSetor });
      }
      esquecerEscopo(req);
      // O setor em foco desativado volta o foco a "todos" (renomear não muda nada aqui: o nome sai da consulta).
      if (!ativo && (autenticado(req).sessao.setorDocumentos ?? 0) === id) await gravarFoco(req, 0);
      await auditar(req, 'sector_updated', `id=${id}`);
      return { mensagem: M.setorAtualizado, tipo: 'sucesso' as const };
    },
  );

  app.delete(
    '/setores/:id',
    {
      config: { perm: 'documentos:sectors.delete' },
      schema: { params: ParamId, response: { 200: D.MensagemResposta, ...erros } },
    },
    async (req, reply) => {
      const id = req.params.id;
      if (!(await setorDaUnidade(req, id))) {
        return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.setorNaoEncontrado });
      }
      try {
        // sector_soft_delete(): o vínculo some junto; os documentos e
        // indicadores CONTINUAM com o setor (PD2, paridade).
        await db.transaction(async (tx) => {
          await tx.delete(docUserSectors).where(eq(docUserSectors.sectorId, id));
          await tx
            .update(docSectors)
            .set({ deletedAt: sql`NOW()` })
            .where(eq(docSectors.id, id));
        });
      } catch (e) {
        req.log.error({ err: e }, 'remoção de setor falhou');
        return reply.code(500).send({ erro: 'gravacao', mensagem: M.erroRemoverSetor });
      }
      esquecerEscopo(req);
      if ((autenticado(req).sessao.setorDocumentos ?? 0) === id) await gravarFoco(req, 0);
      await auditar(req, 'sector_deleted', `id=${id}`);
      return { mensagem: M.setorRemovido, tipo: 'sucesso' as const };
    },
  );

  // ---------------------------------------------------------------------
  // Usuários do setor (D109, D110)
  // ---------------------------------------------------------------------

  app.get(
    '/setores/:id/usuarios',
    {
      config: { perm: 'documentos:sectors.view' },
      schema: { params: ParamId, response: { 200: D.UsuariosDoSetorResposta, ...erros } },
    },
    async (req, reply) => {
      const setor = await setorDaUnidade(req, req.params.id);
      if (!setor) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.setorNaoEncontrado });
      const [vinculados, candidatos] = await Promise.all([
        db
          .select({ id: docUserSectors.userId })
          .from(docUserSectors)
          .where(eq(docUserSectors.sectorId, setor.id)),
        // sector_candidate_users(): todos os ativos da plataforma, por nome.
        db
          .select({ id: users.id, nome: users.name, usuario: users.username, email: users.email })
          .from(users)
          .where(sql`${users.active} = 1`)
          .orderBy(asc(users.name)),
      ]);
      return {
        setor: { id: setor.id, nome: setor.name },
        usuarios: candidatos,
        vinculados: vinculados.map((v) => v.id),
      };
    },
  );

  app.put(
    '/setores/:id/usuarios',
    {
      config: { perm: 'documentos:sectors.assign' },
      schema: {
        params: ParamId,
        body: D.SalvarUsuariosDoSetorEntrada,
        response: { 200: D.SalvarUsuariosDoSetorResposta, ...erros },
      },
    },
    async (req, reply) => {
      const setor = await setorDaUnidade(req, req.params.id);
      if (!setor) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.setorNaoEncontrado });
      // sector_set_users(): a lista COMPLETA — os que faltam entram, os que
      // saíram saem (inclusive os inativos que a tela não mostra: PD11).
      const desejados = [...new Set(req.body.usuarioIds.filter((u) => u > 0))];
      let incluidos: number[];
      let removidos: number[];
      try {
        ({ incluidos, removidos } = await db.transaction(async (tx) => {
          const atuais = (
            await tx
              .select({ id: docUserSectors.userId })
              .from(docUserSectors)
              .where(eq(docUserSectors.sectorId, setor.id))
          ).map((v) => v.id);
          const { incluir, remover } = diferencaDeVinculos(atuais, desejados);
          // E em lotes: um INSERT de ~97 mil linhas estourava a pilha do
          // Drizzle (mergeQueries) e a gravação inteira dava 500. O IGNORE
          // continua linha a linha, como o INSERT IGNORE de cada id do PHP.
          for (const lote of emLotes(incluir, LOTE_USUARIOS_DO_SETOR)) {
            await tx
              .insert(docUserSectors)
              .ignore()
              .values(lote.map((u) => ({ userId: u, sectorId: setor.id })));
          }
          for (const lote of emLotes(remover, LOTE_USUARIOS_DO_SETOR)) {
            await tx
              .delete(docUserSectors)
              .where(and(eq(docUserSectors.sectorId, setor.id), inArray(docUserSectors.userId, lote)));
          }
          return { incluidos: incluir, removidos: remover };
        }));
      } catch (e) {
        req.log.error({ err: e }, 'gravação dos usuários do setor falhou');
        return reply.code(500).send({ erro: 'gravacao', mensagem: M.erroGravarUsuariosDoSetor });
      }
      esquecerEscopo(req);
      await auditar(
        req,
        'sector_users_saved',
        `sector=${setor.id}, add=${incluidos.length}, remove=${removidos.length}`,
      );
      return {
        incluidos: incluidos.length,
        removidos: removidos.length,
        mensagem: M.usuariosDoSetorAtualizados(incluidos.length, removidos.length),
      };
    },
  );

  // ---------------------------------------------------------------------
  // Categorias (D111–D115)
  // ---------------------------------------------------------------------

  app.get(
    '/categorias',
    {
      config: { perm: 'documentos:categories.view' },
      schema: { response: { 200: D.ListaCategoriasConfigResposta } },
    },
    async () => {
      const c = docDocumentCategories;
      const linhas = await db
        .select({
          id: c.id,
          nome: c.name,
          descricao: c.description,
          icone: c.icon,
          ordem: c.sortOrder,
          ativa: c.isActive,
        })
        .from(c)
        .orderBy(asc(c.sortOrder), asc(c.name));
      return { categorias: linhas };
    },
  );

  app.post(
    '/categorias',
    {
      config: { perm: 'documentos:categories.create' },
      schema: { body: D.SalvarCategoriaEntrada, response: { 200: D.CriacaoConfigResposta, ...erros } },
    },
    async (req, reply) => {
      const nome = limparPhp(req.body.nome);
      if (falsoPhp(nome))
        return reply.code(422).send({ erro: 'validacao', mensagem: M.nomeCategoriaObrigatorio });
      let id: number;
      try {
        const [r] = await db.insert(docDocumentCategories).values({
          name: nome,
          description: ouNulo(limparPhp(req.body.descricao)),
          icon: ouNulo(limparPhp(req.body.icone)),
          sortOrder: inteiroValidado(req.body.ordem),
          isActive: true,
        });
        id = r.insertId;
      } catch (e) {
        // Inclusive nome repetido (a chave única, pela collation do banco).
        req.log.warn({ err: e }, 'criação de categoria falhou');
        return reply.code(500).send({ erro: 'gravacao', mensagem: M.erroCriarCategoria });
      }
      await auditar(req, 'category_created', `id=${id}, name=${nome}`);
      return { id, mensagem: M.categoriaCriada };
    },
  );

  app.put(
    '/categorias/:id',
    {
      config: { perm: 'documentos:categories.edit' },
      schema: {
        params: ParamId,
        body: D.SalvarCategoriaEntrada,
        response: { 200: D.MensagemResposta, ...erros },
      },
    },
    async (req, reply) => {
      const id = req.params.id;
      const nome = limparPhp(req.body.nome);
      if (falsoPhp(nome)) return reply.code(422).send({ erro: 'validacao', mensagem: M.dadosInvalidos });
      try {
        // Id inexistente não grava nada e diz sucesso, como no PHP.
        await db
          .update(docDocumentCategories)
          .set({
            name: nome,
            description: ouNulo(limparPhp(req.body.descricao)),
            icon: ouNulo(limparPhp(req.body.icone)),
            sortOrder: inteiroValidado(req.body.ordem),
            isActive: req.body.ativa,
          })
          .where(eq(docDocumentCategories.id, id));
      } catch (e) {
        req.log.warn({ err: e }, 'edição de categoria falhou');
        return reply.code(500).send({ erro: 'gravacao', mensagem: M.erroAtualizarCategoria });
      }
      await auditar(req, 'category_updated', `id=${id}`);
      return { mensagem: M.categoriaAtualizada, tipo: 'sucesso' as const };
    },
  );

  app.delete(
    '/categorias/:id',
    {
      config: { perm: 'documentos:categories.delete' },
      schema: { params: ParamId, response: { 200: D.MensagemResposta, ...erros } },
    },
    async (req, reply) => {
      const id = req.params.id;
      try {
        // Exclusão física: os documentos guardam o NOME da categoria como texto.
        await db.delete(docDocumentCategories).where(eq(docDocumentCategories.id, id));
      } catch (e) {
        req.log.warn({ err: e }, 'remoção de categoria falhou');
        return reply.code(500).send({ erro: 'gravacao', mensagem: M.erroRemoverCategoria });
      }
      await auditar(req, 'category_deleted', `id=${id}`);
      return { mensagem: M.categoriaRemovida, tipo: 'sucesso' as const };
    },
  );
};
