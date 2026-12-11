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
import { ConsultaCopiaPublica, CopiaPublicaResposta, ErroApi, MENSAGENS_INTRANET } from '@unificar/shared';
import { ipDoCliente } from '../../nucleo/auditoria';
import { ambienteDoPapel, enviarPapel, novoNonce } from '../../nucleo/documentos/pagina';
import {
  Recusa,
  acharDocumentoLeve,
  bytesGravadosDoPapel,
  opcoesDoPapel,
  papelDaTela,
  papelPublico,
  reservarCarga,
  type DocumentoLeve,
} from './papel';

const INDISPONIVEL = { erro: 'nao_encontrado', mensagem: MENSAGENS_INTRANET.copiaIndisponivelTexto } as const;

export const rotasPublicasDaIntranet: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;

  /** render.php:47-52: token filtrado a [a-f0-9] (o resto é removido, não recusado). */
  async function documentoPublico(token: string): Promise<DocumentoLeve | null> {
    const t = token.replace(/[^a-f0-9]/g, '');
    // Sem o conteúdo (até 16 MB): ele só é lido se a versão não estiver no cache (seg-03).
    const d = await acharDocumentoLeve(
      db,
      and(
        eq(intraDocuments.publicToken, t),
        sql`${intraDocuments.isPublic} = 1`,
        eq(intraDocuments.status, 'published'),
      )!,
    );
    // Token vazio também consulta (com ''), para o tempo de resposta não separar os casos.
    return t !== '' && d ? d : null;
  }

  const indisponivel = (reply: FastifyReply) => reply.code(404).send(INDISPONIVEL);

  // D15/seg-07: o JSON público também não é para buscadores.
  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-robots-tag', 'noindex, nofollow');
  });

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
    {
      // Teto próprio, menor que o do resto do contexto público (seg-03).
      config: {
        public: true,
        rateLimit: { max: config.RATE_LIMIT_PAPEL_PUBLICO_PER_MIN, timeWindow: '1 minute' },
      },
      schema: { querystring: ConsultaCopiaPublica },
    },
    async (req: FastifyRequest<{ Querystring: { token: string } }>, reply) => {
      const doc = await documentoPublico(req.query.token);
      if (!doc) return indisponivel(reply);
      try {
        // R56: sempre a versão ATUAL, com o layout do documento ou o padrão.
        const p = await papelPublico(req, doc);
        // Documento grande: vaga e teto por IP (sem sessão, o IP é quem pede).
        // Conta o que está gravado com as partes dos layouts (v3-carga_pdf-03).
        const chave = `ip:${ipDoCliente(req.ip)}`;
        const reservado = await reservarCarga(req, reply, chave, await bytesGravadosDoPapel(req, p));
        const opcoes = await opcoesDoPapel(req, p);
        const nonce = novoNonce();
        const amb = await ambienteDoPapel(app.deps, null, { nonce });
        // Medido antes de montar, com as variáveis do layout (v3-carga_pdf-01).
        const papel = await papelDaTela(req, reply, chave, opcoes, amb, reservado);
        return enviarPapel(reply, config, papel, nonce, { publico: true });
      } catch (e) {
        if (e instanceof Recusa) return reply.code(e.status).send({ erro: e.codigo, mensagem: e.message });
        throw e;
      }
    },
  );
};
