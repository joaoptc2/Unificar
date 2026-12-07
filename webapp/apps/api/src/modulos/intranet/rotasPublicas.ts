/**
 * Cópia pública da Intranet — {BASE_PATH}/api/publico/intranet/... — sem
 * login (render.php:46-81, R55-R57). Contexto público: sem sessão, sem
 * auditoria (como no PHP), limite de requisições por IP.
 *
 * Todo motivo de recusa (token vazio ou com outros caracteres, token que
 * não existe, documento em rascunho, documento não público) dá a MESMA
 * resposta: 404 com o mesmo corpo e os mesmos cabeçalhos, depois da mesma
 * consulta. Nada diferencia "existe mas não está público" de "não existe".
 */
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { intraDocuments } from '@unificar/db';
import { renderizarPapel, sanitizarHtml } from '@unificar/documentos';
import { ConsultaCopiaPublica, CopiaPublicaResposta, ErroApi, MENSAGENS_INTRANET } from '@unificar/shared';
import { layoutOuPadrao } from '../../nucleo/documentos/layouts';
import { ambienteDoPapel, dataBr, enviarPapel, novoNonce } from '../../nucleo/documentos/pagina';
import { autorDo, type LinhaDocumento } from './papel';
import { capaDo } from './regras';

const INDISPONIVEL = { erro: 'nao_encontrado', mensagem: MENSAGENS_INTRANET.copiaIndisponivelTexto } as const;

export const rotasPublicasDaIntranet: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;

  /** render.php:47-52: token filtrado a [a-f0-9] (o resto é removido, não recusado). */
  async function documentoPublico(token: string): Promise<LinhaDocumento | null> {
    const t = token.replace(/[^a-f0-9]/g, '');
    const [d] = await db
      .select()
      .from(intraDocuments)
      .where(
        and(
          eq(intraDocuments.publicToken, t),
          sql`${intraDocuments.isPublic} = 1`,
          eq(intraDocuments.status, 'published'),
        ),
      )
      .limit(1);
    // Token vazio também consulta (com ''), para o tempo de resposta não separar os casos.
    return t !== '' && d ? d : null;
  }

  const indisponivel = (reply: FastifyReply) => reply.code(404).send(INDISPONIVEL);

  app.get(
    '/documento',
    {
      config: { public: true },
      schema: { querystring: ConsultaCopiaPublica, response: { 200: CopiaPublicaResposta, 404: ErroApi } },
    },
    async (req, reply) => {
      const doc = await documentoPublico(req.query.token);
      if (!doc) return indisponivel(reply);
      return { titulo: doc.title };
    },
  );

  app.get(
    '/documento/pagina',
    { config: { public: true }, schema: { querystring: ConsultaCopiaPublica } },
    async (req: FastifyRequest<{ Querystring: { token: string } }>, reply) => {
      const doc = await documentoPublico(req.query.token);
      if (!doc) return indisponivel(reply);
      // R56: sempre a versão ATUAL, com o layout do documento ou o padrão.
      const layout = await layoutOuPadrao(db, doc.layoutId);
      if (!layout) {
        return reply
          .code(500)
          .send({ erro: 'sem_layout', mensagem: MENSAGENS_INTRANET.nenhumLayoutCadastrado });
      }
      const capa = await capaDo(db, doc);
      const nonce = novoNonce();
      const amb = await ambienteDoPapel(app.deps, null, { nonce });
      const html = renderizarPapel(
        {
          titulo: doc.title,
          layout,
          conteudoHtml: sanitizarHtml(doc.contentHtml ?? ''),
          capa: capa ? { layout: capa.layout ?? null, html: sanitizarHtml(capa.html ?? '') } : null,
          fonte: doc.fontFamily,
          tamanho: doc.fontSize,
          meta: {
            title: doc.title,
            author: await autorDo(db, doc),
            date: dataBr(doc.updatedAt),
            version: doc.currentVersion,
          },
        },
        amb,
      );
      return enviarPapel(reply, config, html, nonce, { publico: true });
    },
  );
};
