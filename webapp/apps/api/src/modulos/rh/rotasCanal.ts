/**
 * Rotas autenticadas do canal de denúncias — {BASE_PATH}/api/rh/denuncias
 * (docs/porte-rh-parte-c.md §3.1; RHC10, RHC17–RHC20, DR201, DR204):
 * a lista e a apuração da comissão, a mensagem ao denunciante e a emissão do
 * bilhete de uso único da abertura.
 *
 * A comissão (preset `comissao`) fica fora do preset `rh` (RHC25). Com
 * RH_CANAL_ADMIN_GLOBAL=nao, o administrador global sem a chave dada recebe
 * 403 aqui (DR204, XR209). Auditoria só do lado da comissão (RHC19): a
 * mensagem da comissão não audita (C/ComplaintController.php:101-121).
 *
 * Revisão 2 (seg2-02): TODAS as rotas daqui são silenciosas no log do Node
 * (logLevel 'silent'; o Nginx também as deixa fora do access log), como o
 * deploy do PHP faz com as telas da comissão: o "incoming request" de uma
 * mensagem da comissão, com o id da denúncia e o milissegundo, era um dos
 * dois relógios que prendiam a resposta do denunciante (o outro era o id
 * global da mensagem, agora sorteado). A auditoria da apuração continua.
 *
 * A emissão do bilhete é silenciosa (logLevel 'silent'): não audita, não
 * loga — nem o "incoming request" do Fastify —, não renova a sessão
 * (naoRenovaSessao: a atividade e o prazo da sessão não ficam com o instante
 * do pedido) e não grava nada no Redis; a cota por conta e o teto global
 * ficam só na memória do processo (DR201; revisão 1, seg1-01, seg1-02).
 */
import { sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import {
  CotaDeBilhetes,
  emitirBilhete,
  encerrada,
  listaDaComissao,
  mensagemDaComissao,
  mensagensDaDenuncia,
  podeVerCanal,
  salvarApuracao,
} from './canal';
import { linhas, naoEncontrado, recusar, sucesso } from './comum';
import { semPermissao } from './rotasFuncionarios';

const MC = RH.MENSAGENS_RH_PARTE_C;
const ParamId = z.object({ id: z.coerce.number().int().positive().max(4294967295) });

/** Detalhe da denúncia para a comissão (RHC18): só as colunas que a tela mostra. */
export interface DenunciaDaComissao {
  id: number;
  protocolo: string;
  situacao: RH.SituacaoDenuncia;
  categoria: string;
  assunto: string;
  relato: string;
  abertaEm: string;
  ocorridoEm: string | null;
  local: string | null;
  envolvidos: string | null;
  contato: string | null;
  comAnexo: boolean;
  responsavel: string | null;
  notasInternas: string | null;
  conclusao: string | null;
  encerradaEm: string | null;
  mensagens: RH.MensagemDenuncia[];
  podeApurar: boolean;
  aceitaMensagem: boolean;
}

export const rotasDoCanal: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;
  /** A cota de bilhetes deste processo (memória; DR201). */
  const cota = new CotaDeBilhetes();

  /** A chave do canal vale (DR204)? Senão, a resposta 403. */
  async function exigirCanal(
    req: FastifyRequest,
    reply: FastifyReply,
    chave: 'complaints.view' | 'complaints.respond',
  ): Promise<FastifyReply | null> {
    const ctx = autenticado(req);
    return (await podeVerCanal(db, ctx.permissoes, config, ctx.usuario.id, chave))
      ? null
      : semPermissao(reply);
  }

  // ------------------------------------------------------------ lista (RHC17)
  app.get(
    '/denuncias',
    {
      logLevel: 'silent',
      config: { perm: 'rh:complaints.view' },
      schema: { querystring: RH.FiltroDenuncias.partial() },
    },
    async (req, reply) => {
      const negado = await exigirCanal(req, reply, 'complaints.view');
      if (negado) return negado;
      const f = RH.FiltroDenuncias.safeParse(req.query);
      return { denuncias: await listaDaComissao(db, f.success ? f.data : { situacao: '', categoria: '' }) };
    },
  );

  // ------------------------------------------------------------ apuração (RHC18)
  app.get(
    '/denuncias/:id',
    { logLevel: 'silent', config: { perm: 'rh:complaints.view' }, schema: { params: ParamId } },
    async (req, reply) => {
      const negado = await exigirCanal(req, reply, 'complaints.view');
      if (negado) return negado;
      const [c] = linhas<{
        id: number;
        protocol: string;
        status: RH.SituacaoDenuncia;
        category: string;
        subject: string;
        body: string;
        aberta: string;
        occurred_at: string | null;
        location: string | null;
        involved: string | null;
        contact: string | null;
        com_anexo: number;
        handler: string | null;
        internal_notes: string | null;
        response: string | null;
        closed_at: string | null;
      }>(
        await db.execute(sql`
          SELECT c.id, c.protocol, c.status, c.category, c.subject, c.body,
                 DATE_FORMAT(c.created_at, '%Y-%m-%d') AS aberta,
                 DATE_FORMAT(c.occurred_at, '%Y-%m-%d') AS occurred_at, c.location, c.involved, c.contact,
                 (c.attachment_path IS NOT NULL AND c.attachment_path <> '') AS com_anexo,
                 u.name AS handler, c.internal_notes, c.response,
                 DATE_FORMAT(c.closed_at, '%Y-%m-%d %H:%i:%s') AS closed_at
            FROM rh_complaints c LEFT JOIN users u ON u.id = c.handled_by
           WHERE c.id = ${req.params.id} LIMIT 1`),
      );
      if (!c) return naoEncontrado(reply, MC.denunciaNaoEncontrada);
      const ctx = autenticado(req);
      const podeApurar = await podeVerCanal(db, ctx.permissoes, config, ctx.usuario.id, 'complaints.respond');
      return {
        id: Number(c.id),
        protocolo: c.protocol,
        situacao: c.status,
        categoria: c.category,
        assunto: c.subject,
        relato: c.body,
        abertaEm: c.aberta,
        ocorridoEm: c.occurred_at,
        local: c.location,
        envolvidos: c.involved,
        contato: c.contact,
        comAnexo: Number(c.com_anexo) === 1,
        responsavel: c.handler ?? null,
        notasInternas: c.internal_notes,
        conclusao: c.response,
        encerradaEm: c.closed_at,
        mensagens: await mensagensDaDenuncia(db, Number(c.id), true),
        podeApurar,
        aceitaMensagem: podeApurar && !encerrada(c.status),
      } satisfies DenunciaDaComissao;
    },
  );

  // ------------------------------------------------------------ salvar apuração (RHC19)
  app.put(
    '/denuncias/:id/apuracao',
    { logLevel: 'silent', config: { perm: 'rh:complaints.respond' }, schema: { params: ParamId } },
    async (req, reply) => {
      const negado = await exigirCanal(req, reply, 'complaints.respond');
      if (negado) return negado;
      const a = RH.ApuracaoDenuncia.safeParse(req.body ?? {});
      if (!a.success) return recusar(reply, RH.MENSAGENS_RH.dadosInvalidos);
      const ctx = autenticado(req);
      const r = await salvarApuracao(db, req.params.id, a.data, ctx.usuario.id);
      if (!r) return naoEncontrado(reply, MC.denunciaNaoEncontrada);
      // Só a comissão (quem apurou, a situação): nada do denunciante.
      await ctx.auditar('update', 'complaints', req.params.id, {
        old: { status: r.antes },
        new: { status: r.depois },
      });
      return sucesso(`${MC.denunciaAtualizada}${RH.ROTULOS_SITUACAO_DENUNCIA[r.depois]}.`);
    },
  );

  // ------------------------------------------------------------ mensagem da comissão (RHC20)
  app.post(
    '/denuncias/:id/mensagens',
    { logLevel: 'silent', config: { perm: 'rh:complaints.respond' }, schema: { params: ParamId } },
    async (req, reply) => {
      const negado = await exigirCanal(req, reply, 'complaints.respond');
      if (negado) return negado;
      const m = RH.MensagemComissao.safeParse(req.body ?? {});
      const corpo = m.success ? m.data.mensagem : '';
      const [c] = linhas<{ status: string }>(
        await db.execute(sql`SELECT status FROM rh_complaints WHERE id = ${req.params.id} LIMIT 1`),
      );
      // XR215: denúncia inexistente é 404 (com o texto do PHP).
      if (!c) return naoEncontrado(reply, MC.escrevaAMensagem);
      if (corpo === '') return recusar(reply, MC.escrevaAMensagem);
      if (encerrada(c.status)) return recusar(reply, MC.denunciaEncerradaComissao, 409);
      await mensagemDaComissao(db, req.params.id, corpo, autenticado(req).usuario.id);
      return sucesso(MC.mensagemComissaoEnviada);
    },
  );

  // ------------------------------------------------------------ bilhete da abertura (DR201)
  app.post(
    '/denuncias/bilhete',
    {
      logLevel: 'silent',
      config: { perm: { todas: ['rh:my.view', 'rh:complaints.create'] }, naoRenovaSessao: true },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      if (!(await podeVerCanal(db, ctx.permissoes, config, ctx.usuario.id, 'complaints.create'))) {
        return semPermissao(reply);
      }
      const b = emitirBilhete(cota, config, ctx.usuario.id);
      if (!b) return reply.code(429).send({ erro: 'muitas_requisicoes', mensagem: MC.canalOcupado });
      return b;
    },
  );
};
