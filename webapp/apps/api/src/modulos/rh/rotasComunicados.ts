/**
 * Rotas dos comunicados — {BASE_PATH}/api/rh/comunicados (docs/porte-rh-parte-c.md
 * §3.1; RHC26–RHC37, XR210, XR213–XR215, XR223, XR230). O formulário vem em
 * multipart com a capa e o anexo no mesmo envio; os arquivos novos são
 * gravados antes da transação e os antigos só saem depois do COMMIT (XR213).
 */
import multipart from '@fastify/multipart';
import { sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { Nucleo, RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import {
  PERFIL_RH,
  PedidoRecusado,
  apagarSemErro,
  caminhoDoToken,
  enviarArquivoDoDisco,
  mimeReal,
  pedidoGrandeDemais,
  raizesDaConfig,
} from '../../nucleo/arquivos';
import { apagarArquivoRh } from './arquivos';
import {
  SUBPASTAS_PARTE_C,
  descartarFormulario,
  gravarArquivoParteC,
  lerFormularioComArquivos,
  type EnvioParteC,
} from './arquivosParteC';
import { falhou, idInserido, naoEncontrado, recusar, sucesso } from './comum';
import {
  buscarComunicado,
  comunicadoParaLeitura,
  derivarCorpo,
  despachar,
  despachoSemDerrubar,
  listaDeComunicados,
  marcarLido,
  mensagemComDespacho,
  podeLerComunicado,
  publicadoAgora,
  visivelPara,
  type LinhaComunicado,
} from './comunicados';
import {
  conferirDepartamento,
  departamentoDaConta,
  opcoesDeDepartamento,
  podeAlgumaRh,
  podeRh,
  vinculoDoPortal,
} from './parteC';

const M = RH.MENSAGENS_RH_PARTE_C;
const MN = Nucleo.MENSAGENS_NUCLEO;
const L = RH.LIMITES_RH_PARTE_C;

/** Capa (5 MB) + anexo (5 MB) + o corpo do editor (2 MB) + folga: o post_max_size desta rota. */
export const TETO_PEDIDO_COMUNICADO = 14 * 1024 * 1024;
const BYTES_CORPO = 2_100_000;

const CAMPOS = new Set([
  'titulo',
  'tipo',
  'resumo',
  'corpoHtml',
  'corpoTexto',
  'departamentoId',
  'validade',
  'fixar',
  'portal',
  'enviarEmail',
  'publicarAgora',
  'despublicar',
  'removerCapa',
  'removerAnexo',
]);
const ARQUIVOS = { capa: SUBPASTAS_PARTE_C.capa, anexo: SUBPASTAS_PARTE_C.anexoComunicado } as const;

const GERENCIA = ['announcements.create', 'announcements.edit'] as const;
const ParamId = z.object({ id: z.coerce.number().int().positive().max(4294967295) });

/** O comunicado como a tela de edição o carrega. */
export interface ComunicadoEdicao extends RH.ComunicadoLeitura {
  departamentoId: number | null;
  portalMarcado: boolean;
  enviarEmail: boolean;
  enviadoEm: string | null;
}

export const rotasDosComunicados: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;
  const raizes = raizesDaConfig(config);

  await app.register(multipart, {
    throwFileSizeLimit: false,
    limits: {
      fileSize: PERFIL_RH.tetos.arquivo,
      files: 2,
      fields: CAMPOS.size + 2,
      fieldSize: BYTES_CORPO,
      parts: CAMPOS.size + 4,
    },
  });

  // ------------------------------------------------------------------ lista (RHC27, DR213, XR223)
  app.get('/comunicados', { config: { perm: 'rh:announcements.view' } }, async (req) => {
    const usuarioId = autenticado(req).usuario.id;
    if (await podeAlgumaRh(req, GERENCIA)) {
      return { itens: await listaDeComunicados(db, usuarioId, { tipo: 'gerencia' }), gerencia: true };
    }
    const departamento = await departamentoDaConta(db, usuarioId);
    const tipo = (await podeRh(req, 'my.view')) ? 'portal' : 'restrito';
    return { itens: await listaDeComunicados(db, usuarioId, { tipo, departamento }), gerencia: false };
  });

  // ------------------------------------------------------------------ opções do formulário (XR210)
  app.get(
    '/comunicados/opcoes',
    {
      config: { perm: ['rh:announcements.create', 'rh:announcements.edit'] },
      schema: {
        querystring: z.object({ id: z.coerce.number().int().nonnegative().max(4294967295).optional() }),
      },
    },
    async (req) => {
      const atual = req.query.id ? await buscarComunicado(db, req.query.id) : null;
      return {
        departamentos: await opcoesDeDepartamento(db, atual?.department_id ?? null),
      } satisfies RH.OpcoesComunicado;
    },
  );

  // ------------------------------------------------------------------ criar (RHC28–RHC31)
  app.post(
    '/comunicados',
    { config: { perm: { todas: ['rh:announcements.view', 'rh:announcements.create'] } } },
    async (req, reply) => gravar(req, reply, null),
  );

  // ------------------------------------------------------------------ edição (RHC28, XR210)
  app.get(
    '/comunicados/:id/edicao',
    {
      config: { perm: { todas: ['rh:announcements.view', 'rh:announcements.edit'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const a = await buscarComunicado(db, req.params.id);
      if (!a) return naoEncontrado(reply, M.comunicadoNaoEncontrado);
      const leitura = await comunicadoParaLeitura(db, a, autenticado(req).usuario.id, true);
      const comunicado: ComunicadoEdicao = {
        ...leitura,
        departamentoId: a.department_id,
        portalMarcado: a.show_in_portal === 1,
        enviarEmail: a.send_email === 1,
        enviadoEm: a.emailed_at,
      };
      return { comunicado, opcoes: { departamentos: await opcoesDeDepartamento(db, a.department_id) } };
    },
  );

  app.put(
    '/comunicados/:id',
    {
      config: { perm: { todas: ['rh:announcements.view', 'rh:announcements.edit'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const antigo = await buscarComunicado(db, req.params.id);
      if (!antigo) return naoEncontrado(reply, M.comunicadoNaoEncontrado);
      return gravar(req, reply, antigo);
    },
  );

  // ------------------------------------------------------------------ publicar rascunho (RHC33)
  app.post(
    '/comunicados/:id/publicar',
    {
      config: { perm: { todas: ['rh:announcements.view', 'rh:announcements.create'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const id = req.params.id;
      const a = await buscarComunicado(db, id);
      if (!a) return naoEncontrado(reply, M.comunicadoNaoEncontrado);
      if (a.published_at) return { mensagem: '', tipo: 'sucesso' as const, id };
      const r = await db.execute(
        sql`UPDATE rh_announcements SET published_at = NOW() WHERE id = ${id} AND published_at IS NULL`,
      );
      if (Number((r as unknown as [{ affectedRows: number }])[0].affectedRows) === 0) {
        return { mensagem: '', tipo: 'sucesso' as const, id };
      }
      await autenticado(req).auditar('publish', 'announcements', id);
      const { despacho, pendente } = await despachoSemDerrubar(req.log, () => despachar(db, config, id));
      return sucesso(mensagemComDespacho(M.comunicadoPublicado, despacho, pendente), { id, despacho });
    },
  );

  // ------------------------------------------------------------------ excluir (RHC36, XR215)
  app.delete(
    '/comunicados/:id',
    {
      config: { perm: { todas: ['rh:announcements.view', 'rh:announcements.delete'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const id = req.params.id;
      const a = await buscarComunicado(db, id);
      if (!a) return naoEncontrado(reply, M.comunicadoNaoEncontrado);
      await db.execute(sql`DELETE FROM rh_announcements WHERE id = ${id}`);
      await apagarArquivoRh(config, a.image_path);
      await apagarArquivoRh(config, a.attachment_path);
      await autenticado(req).auditar('delete', 'announcements', id);
      return sucesso(M.comunicadoExcluido);
    },
  );

  // ------------------------------------------------------------------ leitura no módulo (RHC34)
  app.get(
    '/comunicados/:id',
    { config: { perm: 'rh:announcements.view' }, schema: { params: ParamId } },
    async (req, reply) => {
      const usuarioId = autenticado(req).usuario.id;
      const a = await buscarComunicado(db, req.params.id);
      const gerencia = await podeAlgumaRh(req, GERENCIA);
      if (!a || !(await podeLerComunicado(db, a, gerencia, await departamentoDaConta(db, usuarioId)))) {
        return naoEncontrado(reply, M.comunicadoIndisponivel);
      }
      await marcarLido(db, a.id, usuarioId);
      return comunicadoParaLeitura(db, a, usuarioId, gerencia);
    },
  );

  // ------------------------------------------------------------------ capa (RHC34, XR230)
  app.get(
    '/comunicados/:id/capa',
    { config: { perm: 'rh:announcements.view' }, schema: { params: ParamId } },
    async (req, reply) => {
      const usuarioId = autenticado(req).usuario.id;
      const a = await buscarComunicado(db, req.params.id);
      const gerencia = await podeAlgumaRh(req, GERENCIA);
      const texto = (s: number, m: string) => reply.code(s).type('text/plain; charset=utf-8').send(m);
      if (!a || !(await podeLerComunicado(db, a, gerencia, await departamentoDaConta(db, usuarioId)))) {
        return texto(404, M.comunicadoIndisponivel);
      }
      if (!a.image_path) return texto(404, MN.arquivoNaoEncontrado);
      const real = await caminhoDoToken(PERFIL_RH, raizes, a.image_path);
      if (!real) return texto(404, MN.arquivoNaoDisponivel);
      return enviarArquivoDoDisco(reply, real, {
        nome: 'capa',
        mime: await mimeReal(real),
        disposicao: 'inline',
        naoAcessivel: MN.arquivoNaoDisponivel,
      });
    },
  );

  // ------------------------------------------------------------------ leitura no portal (RHC35)
  app.get(
    '/comunicados/:id/portal',
    {
      config: { perm: { todas: ['rh:my.view', 'rh:announcements.view'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const v = await vinculoDoPortal(req, reply, db);
      if ('resposta' in v) return v.resposta;
      const usuarioId = autenticado(req).usuario.id;
      const a = await buscarComunicado(db, req.params.id);
      if (!a || a.show_in_portal !== 1 || !(await visivelAgora(a, v.departamento))) {
        return naoEncontrado(reply, M.comunicadoIndisponivel);
      }
      await marcarLido(db, a.id, usuarioId);
      return comunicadoParaLeitura(db, a, usuarioId, false);
    },
  );

  async function visivelAgora(a: LinhaComunicado, departamento: number | null): Promise<boolean> {
    const r = await db.execute(
      sql`SELECT DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s') AS agora, DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS hoje`,
    );
    const relogio = (r as unknown as [{ agora: string; hoje: string }[]])[0][0]!;
    return visivelPara(a, departamento, relogio);
  }

  // ------------------------------------------------------------------ gravação (store/update)
  async function gravar(
    req: FastifyRequest,
    reply: FastifyReply,
    antigo: LinhaComunicado | null,
  ): Promise<FastifyReply | object> {
    if (pedidoGrandeDemais(req, TETO_PEDIDO_COMUNICADO)) {
      return recusar(reply, 'O envio passou do tamanho máximo. Escolha arquivos menores.', 413);
    }
    let form;
    try {
      form = await lerFormularioComArquivos(req, config, CAMPOS, ARQUIVOS, TETO_PEDIDO_COMUNICADO);
    } catch (e) {
      if (e instanceof PedidoRecusado) return recusar(reply, e.message, e.status);
      throw e;
    }
    const novos: EnvioParteC[] = [];
    const desfazer = async () => {
      for (const n of novos) if (n.ok) await apagarSemErro(n.caminho);
      await descartarFormulario(form);
    };
    try {
      if (form.cortados.has('corpoHtml') || form.cortados.has('corpoTexto')) {
        await desfazer();
        return recusar(reply, 'O corpo do comunicado passou do tamanho máximo.', 413);
      }
      const p = RH.FormularioComunicado.safeParse(form.campos);
      if (!p.success) {
        await desfazer();
        return recusar(reply, Nucleo.MENSAGENS_NUCLEO.requisicaoInvalida, 400);
      }
      const f = p.data;
      const corpo = derivarCorpo(f.corpoHtml, f.corpoTexto);
      if (f.titulo === '' || corpo.texto === '') {
        await desfazer();
        return recusar(reply, M.comunicadoObrigatorios);
      }
      const recusaDept = await conferirDepartamento(db, f.departamentoId, antigo?.department_id ?? null);
      if (recusaDept) {
        await desfazer();
        return recusar(reply, recusaDept, 422, ['departamentoId']);
      }

      // Capa (só jpg/jpeg/png, pasta pública) e anexo (privado), antes de qualquer gravação.
      let capa: { token: string } | null | undefined; // undefined = fica a gravada
      let anexo: { token: string; nome: string } | null | undefined;
      if (form.arquivos.capa || form.descartados.has('capa')) {
        const r = await gravarArquivoParteC(
          config,
          form.arquivos.capa ?? null,
          form.descartados.has('capa'),
          ARQUIVOS.capa,
          L.extensoesCapa,
        );
        novos.push(r);
        if (!r.ok) {
          await desfazer();
          return recusar(reply, `Imagem: ${r.erro}`);
        }
        capa = { token: r.token };
      } else if (f.removerCapa && antigo?.image_path) {
        capa = null;
      }
      if (form.arquivos.anexo || form.descartados.has('anexo')) {
        const r = await gravarArquivoParteC(
          config,
          form.arquivos.anexo ?? null,
          form.descartados.has('anexo'),
          ARQUIVOS.anexo,
        );
        novos.push(r);
        if (!r.ok) {
          await desfazer();
          return recusar(reply, `Anexo: ${r.erro}`);
        }
        anexo = { token: r.token, nome: Array.from(r.nomeOriginal).slice(0, L.caracteresNomeAnexo).join('') };
      } else if (f.removerAnexo && antigo?.attachment_path) {
        anexo = null;
      }

      const enviarEmail = antigo?.emailed_at ? antigo.send_email === 1 : f.enviarEmail;
      const publicado = !antigo
        ? f.publicarAgora
          ? sql`NOW()`
          : sql`NULL`
        : f.publicarAgora && !antigo.published_at
          ? sql`NOW()`
          : !f.publicarAgora && f.despublicar
            ? sql`NULL`
            : sql`${antigo.published_at}`;
      // `mb_substr(...) ?: null` do PHP: o "0" também é falso (revisão 2, fid2-03).
      const resumo = f.resumo === '' || f.resumo === '0' ? null : f.resumo;
      const validade = f.validade === '' ? null : f.validade;

      let id: number;
      try {
        if (!antigo) {
          id = idInserido(
            await db.execute(sql`
              INSERT INTO rh_announcements
                (title, summary, body, body_html, type, department_id, published_at, expires_at, pinned,
                 image_path, attachment_path, attachment_name, show_in_portal, send_email, created_by)
              VALUES (${f.titulo}, ${resumo}, ${corpo.texto}, ${corpo.html}, ${f.tipo}, ${f.departamentoId},
                      ${publicado}, ${validade}, ${f.fixar ? 1 : 0}, ${capa?.token ?? null},
                      ${anexo?.token ?? null}, ${anexo?.nome ?? null}, ${f.portal ? 1 : 0}, ${enviarEmail ? 1 : 0},
                      ${autenticado(req).usuario.id})`),
          );
        } else {
          id = antigo.id;
          const trocas = [
            sql`title = ${f.titulo}`,
            sql`summary = ${resumo}`,
            sql`body = ${corpo.texto}`,
            sql`body_html = ${corpo.html}`,
            sql`type = ${f.tipo}`,
            sql`department_id = ${f.departamentoId}`,
            sql`published_at = ${publicado}`,
            sql`expires_at = ${validade}`,
            sql`pinned = ${f.fixar ? 1 : 0}`,
            sql`show_in_portal = ${f.portal ? 1 : 0}`,
            sql`send_email = ${enviarEmail ? 1 : 0}`,
          ];
          if (capa !== undefined) trocas.push(sql`image_path = ${capa?.token ?? null}`);
          if (anexo !== undefined) {
            trocas.push(sql`attachment_path = ${anexo?.token ?? null}`);
            trocas.push(sql`attachment_name = ${anexo?.nome ?? null}`);
          }
          await db.execute(sql`UPDATE rh_announcements SET ${sql.join(trocas, sql`, `)} WHERE id = ${id}`);
        }
      } catch (e) {
        await desfazer();
        return falhou(reply, 'Não foi possível salvar o comunicado.', req, e);
      }
      // XR213: os arquivos antigos só saem depois da gravação.
      if (antigo && capa !== undefined) await apagarArquivoRh(config, antigo.image_path);
      if (antigo && anexo !== undefined) await apagarArquivoRh(config, antigo.attachment_path);
      await autenticado(req).auditar(antigo ? 'update' : 'create', 'announcements', id);

      const gravado = await buscarComunicado(db, id);
      const base = antigo
        ? M.comunicadoAtualizado
        : gravado?.published_at
          ? M.comunicadoPublicado
          : M.comunicadoRascunho;
      let despacho: RH.DespachoComunicado = { notificados: 0, emailsEnfileirados: 0 };
      let pendente = false;
      if (gravado && (await publicadoAgora(db, gravado.published_at))) {
        ({ despacho, pendente } = await despachoSemDerrubar(req.log, () => despachar(db, config, id)));
      }
      return reply
        .code(antigo ? 200 : 201)
        .send(sucesso(mensagemComDespacho(base, despacho, pendente), { id, despacho }));
    } finally {
      await descartarFormulario(form);
    }
  }
};
