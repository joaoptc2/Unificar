/**
 * Consultas da lista de documentos e do histórico — documents.php:42-53 e
 * history.php:65-73 — só com as colunas que a tela mostra.
 *
 * O PHP faz `SELECT d.*` e `SELECT v.*`: traz o conteúdo e a capa de cada
 * linha (até 16 MB cada) para montar uma tabela que não os mostra. Lá, um
 * documento com muitas versões grandes estoura o memory_limit só daquele
 * pedido; no Node, o mesmo volume esgota o heap (512 MB na unit) e derruba o
 * processo inteiro, com todos os pedidos em andamento. Mesma ordem, mesmos
 * filtros, mesmo limite e o mesmo resultado na tela; só as colunas mudam.
 * Regressão: test/integracao/consultas-leves.test.ts (heap da produção).
 */
import { and, desc, eq, like } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import { intraDocumentVersions, intraDocuments, intraLayouts, users, type Db } from '@unificar/db';

/** documents.php: LIKE no título sem escapar % e _ (curingas valem), status draft/published, 300 por updated_at. */
export function listaDeDocumentos(db: Db, q: string, status: string | undefined) {
  const uc = alias(users, 'uc');
  const uu = alias(users, 'uu');
  const condicoes = [];
  if (q !== '') condicoes.push(like(intraDocuments.title, `%${q}%`));
  if (status === 'draft' || status === 'published') condicoes.push(eq(intraDocuments.status, status));
  return db
    .select({
      id: intraDocuments.id,
      titulo: intraDocuments.title,
      status: intraDocuments.status,
      publico: intraDocuments.isPublic,
      token: intraDocuments.publicToken,
      versaoAtual: intraDocuments.currentVersion,
      atualizadoEm: intraDocuments.updatedAt,
      layoutNome: intraLayouts.name,
      tamanhoPagina: intraLayouts.pageSize,
      orientacao: intraLayouts.orientation,
      criadoPor: uc.name,
      atualizadoPor: uu.name,
    })
    .from(intraDocuments)
    .leftJoin(intraLayouts, eq(intraLayouts.id, intraDocuments.layoutId))
    .leftJoin(uc, eq(uc.id, intraDocuments.createdBy))
    .leftJoin(uu, eq(uu.id, intraDocuments.updatedBy))
    .where(condicoes.length ? and(...condicoes) : undefined)
    .orderBy(desc(intraDocuments.updatedAt))
    .limit(300);
}

/** history.php: todas as versões do documento, da mais nova para a mais antiga, com autor, layout e capa. */
export function versoesDoHistorico(db: Db, documentoId: number) {
  const l = alias(intraLayouts, 'l');
  const cl = alias(intraLayouts, 'cl');
  return db
    .select({
      versao: intraDocumentVersions.version,
      titulo: intraDocumentVersions.title,
      nota: intraDocumentVersions.note,
      fonte: intraDocumentVersions.fontFamily,
      tamanho: intraDocumentVersions.fontSize,
      criadoEm: intraDocumentVersions.createdAt,
      autor: users.name,
      layoutNome: l.name,
      capaNome: cl.name,
    })
    .from(intraDocumentVersions)
    .leftJoin(users, eq(users.id, intraDocumentVersions.createdBy))
    .leftJoin(l, eq(l.id, intraDocumentVersions.layoutId))
    .leftJoin(cl, eq(cl.id, intraDocumentVersions.coverLayoutId))
    .where(eq(intraDocumentVersions.documentId, documentoId))
    .orderBy(desc(intraDocumentVersions.version));
}
