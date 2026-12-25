/**
 * Gravações da ficha — documentos e EPIs, atestados, histórico salarial,
 * pontos, elogios, treinamentos (catálogo e conclusão), advertências,
 * dependentes, assinaturas — e o download por tipo (docs/porte-rh.md
 * RHA19–RHA22, RHA73–RHA89; §3.1). Rotas sob {BASE_PATH}/api/rh.
 *
 * As portas repetem o PHP (RHA2, RHA10): a do roteador (employee_documents.view
 * para documents, certificates.create para certificates, trainings.view para
 * trainings; as páginas sem porta de rota só têm a da ação) E a da ação.
 * Id inexistente é 404 (XR15); a falha do envio é erro e nada é gravado
 * (XR5); os tetos das colunas têm mensagem (XR13); o ENUM fora da lista é
 * 422 (XR14). As rotas sem tela do PHP (conclusão de treinamento,
 * advertência, dependente, assinatura) ficam sem tela (DR3).
 *
 * seg2-03/fid2-05 (revisão 2, XR31): funcionário anonimizado não recebe dado
 * novo (409) — atestado com CID, dependente, salário, pontos, elogio,
 * documento, treinamento, advertência, assinatura. A conferência é feita cedo
 * (sem gravar o arquivo) e de novo dentro da transação, com a linha do
 * funcionário travada (a anonimização que corre junto espera ou é esperada).
 * O PHP aceitava, e o atestado devolvia o anonimizado a "afastado" (PDR24).
 */
import { createHash } from 'node:crypto';
import multipart from '@fastify/multipart';
import { sql } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { ipDoCliente } from '../../nucleo/auditoria';
import {
  PERFIL_RH,
  PedidoRecusado,
  apagarSemErro,
  baixarPorTipo,
  opcoesDoMultipart,
  pedidoGrandeDemais,
  permDaRotaDeDownload,
  raizesDaConfig,
} from '../../nucleo/arquivos';
import { somarMeses } from '../../nucleo/datas';
import {
  MENSAGENS_ENVIO_RH,
  SUBPASTAS_RH,
  TETO_PEDIDO_RH,
  TIPOS_DOWNLOAD_RH,
  apagarArquivoRh,
  desfazerEnvio,
  gravarArquivoRh,
  lerFormularioRh,
  veioArquivo,
  type ResultadoEnvio,
} from './arquivos';
// parte (c): início
import { tiposDeDownloadParteC } from './arquivosParteC';
// parte (c): fim
import {
  bytesUtf8,
  caracteres,
  detalhesU2,
  esquecerPainel,
  falhou,
  linhas,
  naoEncontrado,
  RecusaNaTransacao,
  recusar,
  responderRecusa,
  sucesso,
} from './comum';
import { conferirVinculo, registrar, sincronizarAgenda } from './funcionarios';
import { pode, semPermissao, somarDias } from './rotasFuncionarios';

const M = RH.MENSAGENS_RH;

/** Teto de texto (mb_strlen) com o rótulo; null = passou. */
function teto(rotulo: string, valor: string, max: number): string | null {
  return caracteres(valor) > max ? M.textoLongo(rotulo, max) : null;
}
/** Teto de uma coluna TEXT (65 535 bytes). */
function tetoTexto(rotulo: string, valor: string): string | null {
  return bytesUtf8(valor) > 65_535 ? M.textoLongo(rotulo, 65_535) : null;
}
const erros = (...l: (string | null)[]): string[] => l.filter((x): x is string => x !== null);

type Situacao = 'ok' | 'inexistente' | 'anonimizado';

/**
 * O funcionário pode receber dado novo? Inexistente: o PHP gravava e
 * estourava a chave estrangeira (XR15). Anonimizado: XR31 (seg2-03). Com
 * `travar`, a linha fica presa até o fim da transação.
 */
async function situacaoParaGravar(t: Db, id: number, travar = false): Promise<Situacao> {
  const [l] = linhas<{ anon: number }>(
    await t.execute(
      sql`SELECT anonymized_at IS NOT NULL AS anon FROM rh_employees WHERE id = ${id} LIMIT 1${travar ? sql` FOR UPDATE` : sql``}`,
    ),
  );
  if (!l) return 'inexistente';
  return Number(l.anon) !== 0 ? 'anonimizado' : 'ok';
}

/** A recusa da situação: 404 sem o funcionário, 409 para o anonimizado (XR31). */
function recusarSituacao(reply: FastifyReply, s: Exclude<Situacao, 'ok'>): FastifyReply {
  return s === 'inexistente'
    ? naoEncontrado(reply, M.funcionarioNaoEncontrado)
    : recusar(reply, M.anonimizadoNaoEdita, 409);
}

/** Grava na ficha numa transação com o funcionário travado e conferido (seg2-01/seg2-03). */
async function gravarNaFicha<T>(db: Db, id: number, fn: (t: Db) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const s = await situacaoParaGravar(t, id, true);
    if (s === 'inexistente') throw new RecusaNaTransacao(404, M.funcionarioNaoEncontrado);
    if (s === 'anonimizado') throw new RecusaNaTransacao(409, M.anonimizadoNaoEdita);
    return fn(t);
  });
}

const ParamId = z.object({ id: z.coerce.number().int().positive().max(4294967295) });

export const rotasDaFicha: FastifyPluginAsyncZod = async (app) => {
  const { config, redis } = app.deps;
  const { db } = app.deps.banco;
  const raizes = raizesDaConfig(config);
  // parte (c): início — os tipos de download do comunicado, do currículo e da denúncia (RHC6).
  const tiposDeDownload = { ...TIPOS_DOWNLOAD_RH, ...tiposDeDownloadParteC(config) };
  // parte (c): fim

  await app.register(multipart, opcoesDoMultipart(PERFIL_RH, { quantos: 12, bytesPorCampo: 128 * 1024 }));

  function grandeDemais(req: FastifyRequest, reply: FastifyReply): FastifyReply | null {
    if (!pedidoGrandeDemais(req, TETO_PEDIDO_RH)) return null;
    reply.header('connection', 'close');
    return reply.code(413).send({ erro: 'grande', mensagem: MENSAGENS_ENVIO_RH.pedidoGrande });
  }

  /** Lê o formulário (multipart ou JSON) e coleta pelo contrato; recusa vira a resposta. */
  async function ler<S extends z.ZodTypeAny>(
    req: FastifyRequest,
    reply: FastifyReply,
    esquema: S,
    campoArquivo: string,
    sub: string,
  ): Promise<
    { resposta: FastifyReply } | { dados: z.output<S>; form: Awaited<ReturnType<typeof lerFormularioRh>> }
  > {
    const grande = grandeDemais(req, reply);
    if (grande) return { resposta: grande };
    const aceitos = new Set(Object.keys((esquema as unknown as z.ZodObject<z.ZodRawShape>).shape));
    let form;
    try {
      form = await lerFormularioRh(req, config, aceitos, campoArquivo, sub);
    } catch (e) {
      if (e instanceof PedidoRecusado)
        return { resposta: reply.code(e.status).send({ erro: e.codigo, mensagem: e.message }) };
      throw e;
    }
    const lido = esquema.safeParse(form.campos);
    if (!lido.success || form.cortados.size > 0) {
      await apagarSemErro(form.arquivo?.temporario);
      return { resposta: recusar(reply, M.dadosInvalidos) };
    }
    return { dados: lido.data, form };
  }

  // ---------------------------------------------------------------- resumo para os formulários
  app.get(
    '/funcionarios/:id/resumo',
    {
      config: { perm: ['rh:employee_documents.create', 'rh:certificates.create'] },
      schema: { params: RH.ParamFuncionario },
    },
    async (req, reply) => {
      // documents: employee_documents.view (rota) + .create; certificates: certificates.create.
      const docs =
        (await pode(req, 'employee_documents.view')) && (await pode(req, 'employee_documents.create'));
      if (!docs && !(await pode(req, 'certificates.create'))) return semPermissao(reply);
      const [l] = linhas<{ id: number; full_name: string }>(
        await db.execute(sql`SELECT id, full_name FROM rh_employees WHERE id = ${req.params.id} LIMIT 1`),
      );
      if (!l) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      return { id: Number(l.id), nome: l.full_name, tiposDocumento: [...RH.TIPOS_DOCUMENTO] };
    },
  );

  // ---------------------------------------------------------------- documentos e EPIs (RHA77, RHA78)
  app.post(
    '/funcionarios/:id/documentos',
    {
      config: { perm: { todas: ['rh:employee_documents.view', 'rh:employee_documents.create'] } },
      schema: { params: RH.ParamFuncionario },
    },
    async (req, reply) => {
      const lido = await ler(req, reply, RH.DocumentoEntrada, 'file', SUBPASTAS_RH.documentos);
      if ('resposta' in lido) return lido.resposta;
      const { dados, form } = lido;
      const id = req.params.id;
      if (dados.doc_type === '' || dados.title === '') {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, M.preenchaObrigatoriosDoc);
      }
      const ruins = erros(
        (RH.TIPOS_DOCUMENTO as readonly string[]).includes(dados.doc_type) ? null : M.valorInvalido('Tipo'),
        teto('Título', dados.title, 200),
        tetoTexto('Observações', dados.notes),
      );
      if (ruins.length > 0) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, ruins);
      }
      const situacao = await situacaoParaGravar(db, id);
      if (situacao !== 'ok') {
        await apagarSemErro(form.arquivo?.temporario);
        return recusarSituacao(reply, situacao);
      }
      const env = await gravarArquivoRh(config, form, SUBPASTAS_RH.documentos);
      if (!env.ok) return recusar(reply, M.falhaNoEnvio(env.erro), 422, ['file']);
      let novo: number;
      try {
        novo = await gravarNaFicha(db, id, async (t) => {
          const r = await t.execute(sql`
            INSERT INTO rh_employee_documents (employee_id, doc_type, title, file_path, file_original_name, file_size, notes, uploaded_by)
            VALUES (${id}, ${dados.doc_type}, ${dados.title}, ${env.token}, ${env.nomeOriginal.slice(0, 255)}, ${env.bytes},
                    ${dados.notes}, ${autenticado(req).usuario.id})`);
          return Number((r as unknown as [{ insertId: number }])[0].insertId);
        });
      } catch (e) {
        await desfazerEnvio(env);
        return responderRecusa(reply, e) ?? falhou(reply, M.falhaCadastro, req, e);
      }
      await autenticado(req).auditar('create', 'employee_documents', novo, null);
      return sucesso(M.documentoEnviado, { id: novo });
    },
  );

  app.delete(
    '/documentos/:id',
    {
      config: { perm: { todas: ['rh:employee_documents.view', 'rh:employee_documents.delete'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const [d] = linhas<{ id: number; file_path: string }>(
        await db.execute(
          sql`SELECT id, file_path FROM rh_employee_documents WHERE id = ${req.params.id} LIMIT 1`,
        ),
      );
      if (!d) return naoEncontrado(reply, M.arquivoNaoEncontrado);
      await db.execute(sql`DELETE FROM rh_employee_documents WHERE id = ${d.id}`);
      await apagarArquivoRh(config, d.file_path);
      await autenticado(req).auditar('delete', 'employee_documents', Number(d.id), null);
      return sucesso(M.documentoExcluido);
    },
  );

  // ---------------------------------------------------------------- atestados (RHA73–RHA76, XR4, XR17)
  app.post(
    '/funcionarios/:id/atestados',
    { config: { perm: 'rh:certificates.create' }, schema: { params: RH.ParamFuncionario } },
    async (req, reply) => {
      const lido = await ler(req, reply, RH.AtestadoEntrada, 'file', SUBPASTAS_RH.atestados);
      if ('resposta' in lido) return lido.resposta;
      const { dados, form } = lido;
      const id = req.params.id;
      if (!dados.issue_date) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, M.preenchaObrigatoriosAtestado);
      }
      const ruins = erros(
        dados.days > RH.LIMITES_RH.diasAtestado ? M.valorInvalido('Dias de afastamento') : null,
        teto('CID', dados.cid, 20),
        teto('Médico', dados.doctor_name, 200),
        teto('CRM', dados.doctor_crm, 50),
        tetoTexto('Observações', dados.notes),
      );
      if (ruins.length > 0) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, ruins);
      }
      const situacao = await situacaoParaGravar(db, id);
      if (situacao !== 'ok') {
        await apagarSemErro(form.arquivo?.temporario);
        return recusarSituacao(reply, situacao);
      }
      let env: ResultadoEnvio | null = null;
      if (veioArquivo(form)) {
        env = await gravarArquivoRh(config, form, SUBPASTAS_RH.atestados);
        if (!env.ok) return recusar(reply, M.falhaNoEnvio(env.erro), 422, ['file']);
      }
      const ctx = autenticado(req);
      const retorno = somarDias(dados.issue_date, dados.days);
      let certId: number;
      try {
        // seg2-03: a linha travada e conferida antes do INSERT — o anonimizado
        // não volta a "afastado" nem ganha CID, médico e compromisso na agenda.
        certId = await gravarNaFicha(db, id, async (t) => {
          const r = await t.execute(sql`
            INSERT INTO rh_medical_certificates (employee_id, issue_date, days, cid, doctor_name, doctor_crm, notes, file_path, created_by)
            VALUES (${id}, ${dados.issue_date}, ${dados.days}, ${dados.cid}, ${dados.doctor_name}, ${dados.doctor_crm},
                    ${dados.notes}, ${env?.ok ? env.token : null}, ${ctx.usuario.id})`);
          const novo = Number((r as unknown as [{ insertId: number }])[0].insertId);
          const [s] = linhas<{ status: string }>(
            await t.execute(sql`SELECT status FROM rh_employees WHERE id = ${id} LIMIT 1 FOR UPDATE`),
          );
          await t.execute(sql`
            UPDATE rh_employees SET status = 'afastado', leave_date = ${dados.issue_date}, return_date = ${retorno}
             WHERE id = ${id}`);
          if (s?.status !== 'afastado') {
            // XR4: o histórico não leva o CID (o PHP copiava).
            await registrar(
              t,
              id,
              'afastamento',
              M.registroAfastamento(dados.days, retorno),
              dados.issue_date!,
              ctx.usuario.id,
            );
          }
          // XR4: a agenda (vista por schedules.view) também não leva o CID.
          await t.execute(sql`
            INSERT INTO rh_schedules (employee_id, title, description, event_date, event_type, color, created_by)
            VALUES (${id}, ${M.agendaRetornoTitulo}, ${M.agendaRetornoDescricao(dados.days)}, ${retorno}, 'compromisso',
                    '#fd7e14', ${ctx.usuario.id})`);
          return novo;
        });
      } catch (e) {
        await desfazerEnvio(env);
        return responderRecusa(reply, e) ?? falhou(reply, M.falhaAtestado, req, e);
      }
      // XR17: só o id do funcionário e os NOMES dos campos (sem datas nem CID).
      const preenchidos = (
        ['issue_date', 'days', 'cid', 'doctor_name', 'doctor_crm', 'notes'] as const
      ).filter((k) => String(dados[k] ?? '') !== '');
      await ctx.auditar(
        'create',
        'medical_certificates',
        certId,
        detalhesU2([...preenchidos, ...(env?.ok ? ['file_path'] : [])], { employee_id: id }),
      );
      await esquecerPainel(redis, req);
      return sucesso(M.atestadoCadastrado(retorno), { id: certId });
    },
  );

  // ---------------------------------------------------------------- histórico salarial (RHA79, RHA80)
  app.post(
    '/funcionarios/:id/salarios',
    {
      config: { perm: 'rh:salary_history.create' },
      schema: { params: RH.ParamFuncionario, body: RH.SalarioEntrada },
    },
    async (req, reply) => {
      const d = req.body;
      if (!(d.salary > 0) || !d.effective_date) return recusar(reply, M.preenchaTodos);
      const ruins = erros(
        d.salary > 9_999_999_999.99 ? M.valorInvalido('Salário') : null,
        teto('Motivo', d.reason, 200),
      );
      if (ruins.length > 0) return recusar(reply, ruins);
      let novo: number;
      try {
        novo = await gravarNaFicha(db, req.params.id, async (t) => {
          const r = await t.execute(sql`
            INSERT INTO rh_salary_history (employee_id, salary, reason, effective_date, created_by)
            VALUES (${req.params.id}, ${String(d.salary)}, ${d.reason}, ${d.effective_date}, ${autenticado(req).usuario.id})`);
          return Number((r as unknown as [{ insertId: number }])[0].insertId);
        });
      } catch (e) {
        const recusa = responderRecusa(reply, e);
        if (recusa) return recusa;
        throw e;
      }
      await autenticado(req).auditar('create', 'salary_history', novo, null);
      return sucesso(M.salarioAtualizado, { id: novo });
    },
  );

  app.delete(
    '/salarios/:id',
    { config: { perm: 'rh:salary_history.delete' }, schema: { params: ParamId } },
    async (req, reply) => {
      const r = await db.execute(sql`DELETE FROM rh_salary_history WHERE id = ${req.params.id}`);
      if ((r as unknown as [{ affectedRows: number }])[0].affectedRows === 0)
        return naoEncontrado(reply, M.registroRemovido);
      await autenticado(req).auditar('delete', 'salary_history', req.params.id, null);
      return sucesso(M.registroRemovido);
    },
  );

  // ---------------------------------------------------------------- pontos (RHA81)
  app.post(
    '/funcionarios/:id/pontos',
    { config: { perm: 'rh:scores.create' }, schema: { params: RH.ParamFuncionario, body: RH.PontosEntrada } },
    async (req, reply) => {
      const d = req.body;
      if (d.points === 0 || d.reason === '') return recusar(reply, M.pontosObrigatorios);
      if (Math.abs(d.points) > RH.LIMITES_RH.pontosMaximo) return recusar(reply, M.pontosFaixa);
      // XR39 (carga2-01 da revisão 2): o motivo tem o teto do elogio; a coluna
      // TEXT aceitava 65 535 bytes e milhares deles derrubavam a ficha.
      const ruins = erros(
        teto('Categoria', d.category, 50),
        teto('Motivo', d.reason, RH.LIMITES_RH.caracteresMotivoPontos),
      );
      if (ruins.length > 0) return recusar(reply, ruins);
      const id = req.params.id;
      let novo: number;
      try {
        novo = await gravarNaFicha(db, id, async (t) => {
          const r = await t.execute(sql`
            INSERT INTO rh_employee_scores (employee_id, points, reason, category, created_by)
            VALUES (${id}, ${d.points}, ${d.reason}, ${d.category === '' ? null : d.category}, ${autenticado(req).usuario.id})`);
          return Number((r as unknown as [{ insertId: number }])[0].insertId);
        });
      } catch (e) {
        const recusa = responderRecusa(reply, e);
        if (recusa) return recusa;
        throw e;
      }
      // U2: o motivo é texto livre sobre a pessoa — só os nomes dos campos.
      await autenticado(req).auditar(
        'create',
        'employee_scores',
        novo,
        detalhesU2(['employee_id', 'points', 'reason'], { employee_id: id }),
      );
      return sucesso(M.pontosLancados, { id: novo });
    },
  );

  app.delete(
    '/pontos/:id',
    { config: { perm: 'rh:scores.delete' }, schema: { params: ParamId } },
    async (req, reply) => {
      const r = await db.execute(sql`DELETE FROM rh_employee_scores WHERE id = ${req.params.id}`);
      if ((r as unknown as [{ affectedRows: number }])[0].affectedRows === 0)
        return naoEncontrado(reply, M.lancamentoRemovido);
      await autenticado(req).auditar('delete', 'employee_scores', req.params.id, null);
      return sucesso(M.lancamentoRemovido);
    },
  );

  // ---------------------------------------------------------------- elogios (RHA82)
  app.post(
    '/funcionarios/:id/elogios',
    {
      config: { perm: 'rh:compliments.create' },
      schema: { params: RH.ParamFuncionario, body: RH.ElogioEntrada },
    },
    async (req, reply) => {
      const d = req.body;
      if (d.message === '') return recusar(reply, M.elogioObrigatorio);
      if (caracteres(d.message) > RH.LIMITES_RH.caracteresElogio) return recusar(reply, M.elogioLongo);
      const ruim = teto('De quem', d.compliment_from, 200);
      if (ruim) return recusar(reply, ruim);
      const id = req.params.id;
      let novo: number;
      try {
        novo = await gravarNaFicha(db, id, async (t) => {
          const r = await t.execute(sql`
            INSERT INTO rh_employee_compliments (employee_id, message, compliment_from, created_by)
            VALUES (${id}, ${d.message}, ${d.compliment_from === '' ? null : d.compliment_from}, ${autenticado(req).usuario.id})`);
          return Number((r as unknown as [{ insertId: number }])[0].insertId);
        });
      } catch (e) {
        const recusa = responderRecusa(reply, e);
        if (recusa) return recusa;
        throw e;
      }
      await autenticado(req).auditar('create', 'employee_compliments', novo, null);
      return sucesso(M.elogioRegistrado, { id: novo });
    },
  );

  app.delete(
    '/elogios/:id',
    { config: { perm: 'rh:compliments.delete' }, schema: { params: ParamId } },
    async (req, reply) => {
      const r = await db.execute(sql`DELETE FROM rh_employee_compliments WHERE id = ${req.params.id}`);
      if ((r as unknown as [{ affectedRows: number }])[0].affectedRows === 0)
        return naoEncontrado(reply, M.elogioRemovido);
      await autenticado(req).auditar('delete', 'employee_compliments', req.params.id, null);
      return sucesso(M.elogioRemovido);
    },
  );

  // ---------------------------------------------------------------- treinamentos (RHA83–RHA86)
  app.get('/treinamentos', { config: { perm: 'rh:trainings.view' } }, async (req) => {
    const catalogo = linhas<{
      id: number;
      title: string;
      description: string | null;
      category: string | null;
      hours: string | null;
      mandatory: number;
      validity_months: number | null;
      department_name: string | null;
    }>(
      await db.execute(sql`
        SELECT tc.id, tc.title, tc.description, tc.category, tc.hours, tc.mandatory, tc.validity_months,
               d.name AS department_name
          FROM rh_training_catalog tc LEFT JOIN rh_departments d ON tc.department_id = d.id
         WHERE tc.active = 1 ORDER BY tc.title, tc.id`),
    );
    const vencendo = linhas<{
      id: number;
      employee_id: number;
      title: string;
      expires_at: string;
      employee_name: string;
    }>(
      await db.execute(sql`
        SELECT tr.id, tr.employee_id, tr.title, DATE_FORMAT(tr.expires_at, '%Y-%m-%d') AS expires_at, e.full_name AS employee_name
          FROM rh_training_records tr JOIN rh_employees e ON tr.employee_id = e.id
         WHERE tr.expires_at BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL ${RH.LIMITES_RH.diasTreinamentoVencendo} DAY)
           AND e.status = 'ativo'
         ORDER BY tr.expires_at, tr.id`),
    );
    return {
      catalogo: catalogo.map((c) => ({
        id: Number(c.id),
        titulo: c.title,
        descricao: c.description,
        categoria: c.category,
        horas: c.hours,
        obrigatorio: Number(c.mandatory) === 1,
        validadeMeses: c.validity_months === null ? null : Number(c.validity_months),
        departamento: c.department_name,
      })),
      vencendo: vencendo.map((v) => ({
        id: Number(v.id),
        funcionarioId: Number(v.employee_id),
        funcionario: v.employee_name,
        titulo: v.title,
        vence: v.expires_at,
      })),
      aviso: vencendo.length > 0 ? M.treinamentosVencendo(vencendo.length) : null,
      podeCriar: await pode(req, 'trainings.create'),
    };
  });

  app.post(
    '/treinamentos/catalogo',
    {
      config: { perm: { todas: ['rh:trainings.view', 'rh:trainings.create'] } },
      schema: { body: RH.CatalogoTreinamentoEntrada },
    },
    async (req, reply) => {
      const d = req.body;
      if (d.title === '' || d.title === '0') return recusar(reply, M.tituloObrigatorioTreino);
      const dep = await conferirVinculo(db, 'rh_departments', d.department_id, null);
      const ruins = erros(
        teto('Título', d.title, 200),
        teto('Categoria', d.category, 100),
        tetoTexto('Descrição', d.description),
        d.hours !== null && (d.hours < 0 || d.hours > 9999.9) ? M.valorInvalido('Carga horária') : null,
        d.validity_months > RH.LIMITES_RH.mesesValidadeTreinamento || d.validity_months < 0
          ? M.valorInvalido('Validade (meses)')
          : null,
        dep,
      );
      if (ruins.length > 0) return recusar(reply, ruins);
      const r = await db.execute(sql`
        INSERT INTO rh_training_catalog (title, description, category, hours, mandatory, validity_months, department_id)
        VALUES (${d.title}, ${d.description}, ${d.category}, ${d.hours === null ? null : String(d.hours)},
                ${d.mandatory ? 1 : 0}, ${d.validity_months > 0 ? d.validity_months : null},
                ${d.department_id > 0 ? d.department_id : null})`);
      const novo = Number((r as unknown as [{ insertId: number }])[0].insertId);
      await autenticado(req).auditar('create', 'training_catalog', novo, null);
      return sucesso(M.treinamentoAdicionado, { id: novo });
    },
  );

  app.post(
    '/funcionarios/:id/treinamentos',
    {
      config: { perm: { todas: ['rh:trainings.view', 'rh:trainings.create'] } },
      schema: { params: RH.ParamFuncionario },
    },
    async (req, reply) => {
      const lido = await ler(
        req,
        reply,
        RH.ConclusaoTreinamentoEntrada,
        'certificate',
        SUBPASTAS_RH.documentos,
      );
      if ('resposta' in lido) return lido.resposta;
      const { dados, form } = lido;
      const id = req.params.id;
      if (dados.title === '' || !dados.completed_at) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, M.preenchaObrigatoriosTreino);
      }
      const ruins = erros(
        teto('Título', dados.title, 200),
        tetoTexto('Observações', dados.notes),
        dados.hours !== null && (dados.hours < 0 || dados.hours > 9999.9)
          ? M.valorInvalido('Carga horária')
          : null,
      );
      if (ruins.length > 0) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, ruins);
      }
      const situacao = await situacaoParaGravar(db, id);
      if (situacao !== 'ok') {
        await apagarSemErro(form.arquivo?.temporario);
        return recusarSituacao(reply, situacao);
      }
      let vence: string | null = null;
      let catalogo: number | null = null;
      if (dados.catalog_id > 0) {
        const [c] = linhas<{ id: number; validity_months: number | null }>(
          await db.execute(
            sql`SELECT id, validity_months FROM rh_training_catalog WHERE id = ${dados.catalog_id} LIMIT 1`,
          ),
        );
        if (!c) {
          await apagarSemErro(form.arquivo?.temporario);
          return recusar(reply, M.valorInvalido('Treinamento do catálogo'));
        }
        catalogo = Number(c.id);
        // RHA85: meses de calendário (Vaccine::addMonths = somarMeses).
        const meses = Number(c.validity_months ?? 0);
        if (meses > 0) vence = somarMeses(dados.completed_at, meses);
      }
      let env: ResultadoEnvio | null = null;
      if (veioArquivo(form)) {
        env = await gravarArquivoRh(config, form, SUBPASTAS_RH.documentos);
        if (!env.ok) return recusar(reply, M.falhaNoEnvio(env.erro), 422, ['certificate']);
      }
      const ctx = autenticado(req);
      let novo: number;
      try {
        novo = await gravarNaFicha(db, id, async (t) => {
          const r = await t.execute(sql`
            INSERT INTO rh_training_records (employee_id, catalog_id, title, completed_at, expires_at, hours, certificate_path, notes, created_by)
            VALUES (${id}, ${catalogo}, ${dados.title}, ${dados.completed_at}, ${vence},
                    ${dados.hours === null ? null : String(dados.hours)}, ${env?.ok ? env.token : null}, ${dados.notes}, ${ctx.usuario.id})`);
          const idNovo = Number((r as unknown as [{ insertId: number }])[0].insertId);
          if (vence) {
            await sincronizarAgenda(
              t,
              0,
              id,
              M.agendaTreinamento(dados.title),
              vence,
              M.agendaTreinamentoDescricao,
              ctx.usuario.id,
            );
          }
          return idNovo;
        });
      } catch (e) {
        await desfazerEnvio(env);
        return responderRecusa(reply, e) ?? falhou(reply, M.falhaCadastro, req, e);
      }
      await ctx.auditar('create', 'training_records', novo, null);
      return sucesso(M.treinamentoRegistrado, { id: novo });
    },
  );

  app.delete(
    '/treinamentos/registros/:id',
    {
      config: { perm: { todas: ['rh:trainings.view', 'rh:trainings.delete'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const [r] = linhas<{ id: number; certificate_path: string | null }>(
        await db.execute(
          sql`SELECT id, certificate_path FROM rh_training_records WHERE id = ${req.params.id} LIMIT 1`,
        ),
      );
      if (!r) return naoEncontrado(reply, M.registroRemovido);
      await db.execute(sql`DELETE FROM rh_training_records WHERE id = ${r.id}`);
      if (r.certificate_path) await apagarArquivoRh(config, r.certificate_path);
      await autenticado(req).auditar('delete', 'training_records', Number(r.id), null);
      return sucesso(M.registroRemovido);
    },
  );

  // ---------------------------------------------------------------- advertências (RHA87, sem tela)
  app.post(
    '/funcionarios/:id/advertencias',
    { config: { perm: 'rh:warnings.create' }, schema: { params: RH.ParamFuncionario } },
    async (req, reply) => {
      const lido = await ler(req, reply, RH.AdvertenciaEntrada, 'file', SUBPASTAS_RH.documentos);
      if ('resposta' in lido) return lido.resposta;
      const { dados, form } = lido;
      const id = req.params.id;
      if (dados.reason === '' || !dados.incident_date) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, M.preenchaTodos);
      }
      const ruins = erros(
        (RH.TIPOS_ADVERTENCIA as readonly string[]).includes(dados.type) ? null : M.valorInvalido('Tipo'),
        tetoTexto('Motivo', dados.reason),
        teto('Testemunhas', dados.witnesses, 500),
      );
      if (ruins.length > 0) {
        await apagarSemErro(form.arquivo?.temporario);
        return recusar(reply, ruins);
      }
      const situacao = await situacaoParaGravar(db, id);
      if (situacao !== 'ok') {
        await apagarSemErro(form.arquivo?.temporario);
        return recusarSituacao(reply, situacao);
      }
      let env: ResultadoEnvio | null = null;
      if (veioArquivo(form)) {
        env = await gravarArquivoRh(config, form, SUBPASTAS_RH.documentos);
        if (!env.ok) return recusar(reply, M.falhaNoEnvio(env.erro), 422, ['file']);
      }
      let novo: number;
      try {
        novo = await gravarNaFicha(db, id, async (t) => {
          const r = await t.execute(sql`
            INSERT INTO rh_warnings (employee_id, type, reason, incident_date, witnesses, file_path, created_by)
            VALUES (${id}, ${dados.type}, ${dados.reason}, ${dados.incident_date}, ${dados.witnesses},
                    ${env?.ok ? env.token : null}, ${autenticado(req).usuario.id})`);
          return Number((r as unknown as [{ insertId: number }])[0].insertId);
        });
      } catch (e) {
        await desfazerEnvio(env);
        return responderRecusa(reply, e) ?? falhou(reply, M.falhaCadastro, req, e);
      }
      await autenticado(req).auditar('create', 'warnings', novo, null);
      return sucesso(M.advertenciaRegistrada, { id: novo });
    },
  );

  app.delete(
    '/advertencias/:id',
    { config: { perm: 'rh:warnings.delete' }, schema: { params: ParamId } },
    async (req, reply) => {
      const [w] = linhas<{ id: number; file_path: string | null }>(
        await db.execute(sql`SELECT id, file_path FROM rh_warnings WHERE id = ${req.params.id} LIMIT 1`),
      );
      if (!w) return naoEncontrado(reply, M.advertenciaRemovida);
      await db.execute(sql`DELETE FROM rh_warnings WHERE id = ${w.id}`);
      if (w.file_path) await apagarArquivoRh(config, w.file_path);
      await autenticado(req).auditar('delete', 'warnings', Number(w.id), null);
      return sucesso(M.advertenciaRemovida);
    },
  );

  // ---------------------------------------------------------------- dependentes (RHA88, sem tela)
  app.post(
    '/funcionarios/:id/dependentes',
    {
      config: { perm: 'rh:dependents.create' },
      schema: { params: RH.ParamFuncionario, body: RH.DependenteEntrada },
    },
    async (req, reply) => {
      const d = req.body;
      if (d.full_name === '' || d.full_name === '0') return recusar(reply, M.dependenteNomeObrigatorio);
      const ruins = erros(
        (RH.PARENTESCOS as readonly string[]).includes(d.relationship) ? null : M.valorInvalido('Parentesco'),
        teto('Nome', d.full_name, 200),
        teto('CPF', d.cpf, 14),
        tetoTexto('Observações', d.notes),
      );
      if (ruins.length > 0) return recusar(reply, ruins);
      const id = req.params.id;
      let novo: number;
      try {
        novo = await gravarNaFicha(db, id, async (t) => {
          const r = await t.execute(sql`
            INSERT INTO rh_employee_dependents (employee_id, full_name, cpf, birth_date, relationship, for_health_plan, for_ir, notes)
            VALUES (${id}, ${d.full_name}, ${d.cpf}, ${d.birth_date}, ${d.relationship}, ${d.for_health_plan ? 1 : 0},
                    ${d.for_ir ? 1 : 0}, ${d.notes})`);
          return Number((r as unknown as [{ insertId: number }])[0].insertId);
        });
      } catch (e) {
        const recusa = responderRecusa(reply, e);
        if (recusa) return recusa;
        throw e;
      }
      await autenticado(req).auditar('create', 'employee_dependents', novo, null);
      return sucesso(M.dependenteCadastrado, { id: novo });
    },
  );

  app.delete(
    '/dependentes/:id',
    { config: { perm: 'rh:dependents.delete' }, schema: { params: ParamId } },
    async (req, reply) => {
      const r = await db.execute(sql`DELETE FROM rh_employee_dependents WHERE id = ${req.params.id}`);
      if ((r as unknown as [{ affectedRows: number }])[0].affectedRows === 0)
        return naoEncontrado(reply, M.dependenteRemovido);
      await autenticado(req).auditar('delete', 'employee_dependents', req.params.id, null);
      return sucesso(M.dependenteRemovido);
    },
  );

  // ---------------------------------------------------------------- assinaturas (RHA89, sem tela, XR16)
  app.post(
    '/assinaturas',
    { config: { perm: 'rh:signatures.create' }, schema: { body: RH.AssinaturaEntrada } },
    async (req, reply) => {
      const d = req.body;
      if (
        !(d.employee_id > 0) ||
        d.document_type === '' ||
        d.document_title === '' ||
        d.content_to_sign === ''
      ) {
        return recusar(reply, M.assinaturaDadosInsuficientes);
      }
      const ruins = erros(
        teto('Tipo do documento', d.document_type, 100),
        teto('Título do documento', d.document_title, 200),
      );
      if (ruins.length > 0) return recusar(reply, ruins);
      const navegador = String(req.headers['user-agent'] ?? '');
      let novo: number;
      try {
        novo = await gravarNaFicha(db, d.employee_id, async (t) => {
          const r = await t.execute(sql`
            INSERT INTO rh_digital_signatures (employee_id, document_type, document_id, document_title, content_hash, signer_ip, signer_user_agent)
            VALUES (${d.employee_id}, ${d.document_type}, ${d.document_id > 0 ? d.document_id : null}, ${d.document_title},
                    ${createHash('sha256').update(d.content_to_sign, 'utf8').digest('hex')},
                    ${ipDoCliente(req.ip).slice(0, 45)}, ${[...navegador].slice(0, 500).join('')})`);
          return Number((r as unknown as [{ insertId: number }])[0].insertId);
        });
      } catch (e) {
        const recusa = responderRecusa(reply, e);
        if (recusa) return recusa;
        throw e;
      }
      await autenticado(req).auditar('sign', 'digital_signatures', novo, null);
      // XR16: sem voltar ao Referer (o PHP redirecionava para qualquer endereço).
      return sucesso(M.assinado, { id: novo });
    },
  );

  app.get(
    '/assinaturas/:id',
    { config: { perm: 'rh:signatures.view' }, schema: { params: ParamId } },
    async (req, reply) => {
      const [s] = linhas<{
        id: number;
        employee_id: number;
        document_type: string;
        document_id: number | null;
        document_title: string;
        content_hash: string;
        signed_at: string;
      }>(
        await db.execute(sql`
          SELECT id, employee_id, document_type, document_id, document_title, content_hash,
                 DATE_FORMAT(signed_at, '%Y-%m-%d %H:%i:%s') AS signed_at
            FROM rh_digital_signatures WHERE id = ${req.params.id} LIMIT 1`),
      );
      if (!s) return naoEncontrado(reply, M.assinaturaNaoEncontrada);
      // XR16: sem o IP nem o navegador de quem assinou (o PHP devolvia a linha inteira).
      return {
        id: Number(s.id),
        funcionarioId: Number(s.employee_id),
        tipoDocumento: s.document_type,
        documentoId: s.document_id === null ? null : Number(s.document_id),
        tituloDocumento: s.document_title,
        hash: s.content_hash,
        assinadaEm: s.signed_at,
      } satisfies RH.AssinaturaVerificacao;
    },
  );

  // ---------------------------------------------------------------- download por tipo (RHA19–RHA22)
  app.get(
    '/arquivos/:tipo/:id',
    {
      config: {
        perm: permDaRotaDeDownload(tiposDeDownload),
        voltaSemSessao: (p) => {
          const { tipo, id } = p as { tipo: string; id: string };
          return `/api/rh/arquivos/${encodeURIComponent(tipo)}/${encodeURIComponent(id)}`;
        },
      },
      schema: { params: z.object({ tipo: z.string().max(40), id: z.string().max(40) }) },
    },
    async (req, reply) =>
      baixarPorTipo(req, reply, tiposDeDownload, raizes, {
        tipo: req.params.tipo,
        id: RH.intRh(req.params.id),
      }),
  );
};
