/**
 * Férias do RH, parte (b) (docs/porte-rh.md RHB34–RHB43;
 * C/VacationController.php, M/Vacation.php): a lista, o cadastro e a edição
 * pelo RH, a decisão (aprovar/rejeitar, com a solicitação ligada e o aviso ao
 * funcionário), a exclusão e o bloco que as férias põem na agenda. Também os
 * SERVIÇOS que a parte (c) chama: `pedirFerias` (o pedido da Minha Área,
 * RHB42) e `decidirFerias` (a tela Solicitações, RHB43). Rotas sob
 * {BASE_PATH}/api/rh.
 *
 * Ligação férias ↔ agenda (DR109): pela coluna `rh_schedules.vacation_id`
 * (migração do D 002, etapa 11, V4), com a chave que apaga o bloco junto com
 * as férias. O título continua "Ferias: {nome} [vac:{id}]" (o que a agenda
 * mostra desde o PHP), e um bloco antigo sem a coluna (gravado pelo PHP e não
 * ligado pelo preenchimento da migração) continua reconhecido pelo fim exato
 * do título (XR109).
 * Excluir apaga SÓ o bloco destas férias (XR109; o PHP levava os de outras,
 * PDR105). A decisão sempre sincroniza a agenda (XR110, DR117). Validações no
 * cadastro e na edição (XR108, DR116); funcionário com valor inativo (XR107).
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { somarMeses } from '../../nucleo/datas';
import { notificar } from '../../nucleo/notificacoes';
import { caberNoAviso } from '../manutencao/avisos';
import {
  RecusaNaTransacao,
  camposPreenchidos,
  detalhesU2,
  falhou,
  formatarDataPhp,
  hoje,
  idInserido,
  linhas,
  naoEncontrado,
  paginar,
  recusar,
  responderRecusa,
  sucesso,
} from './comum';
import {
  ConsultaOpcoes,
  ParamId,
  conferirFuncionario,
  erros,
  funcionarioDoUsuario,
  lerFuncionario,
  opcoesDeFuncionarios,
  tetoTexto,
  usuarioDoFuncionario,
} from './parteB';

const M = RH.MENSAGENS_RH;
const B = RH.MENSAGENS_RH_B;

interface LinhaFerias {
  id: number;
  employee_id: number;
  period_start: string;
  period_end: string;
  start_date: string | null;
  end_date: string | null;
  days: number;
  sold_days: number;
  installment: number;
  status: RH.StatusFerias;
  notes: string | null;
  approved_at: string | null;
}

export async function lerFerias(db: Db, id: number): Promise<LinhaFerias | null> {
  const [l] = linhas<LinhaFerias>(
    await db.execute(sql`
      SELECT id, employee_id, period_start, period_end, start_date, end_date, days, sold_days, installment,
             status, notes, approved_at
        FROM rh_vacations WHERE id = ${id} LIMIT 1`),
  );
  return l
    ? {
        ...l,
        id: Number(l.id),
        employee_id: Number(l.employee_id),
        days: Number(l.days),
        sold_days: Number(l.sold_days),
        installment: Number(l.installment),
      }
    : null;
}

/** Vacation::overlapping: férias do funcionário fora de rejeitada/concluída que cruzam o período. */
export async function feriasSobrepostas(
  db: Db,
  funcionarioId: number,
  inicio: string,
  fim: string,
  exceto = 0,
): Promise<boolean> {
  const [l] = linhas<{ x: number }>(
    await db.execute(sql`
      SELECT 1 AS x FROM rh_vacations
       WHERE employee_id = ${funcionarioId} AND status NOT IN ('rejeitada', 'concluida')
         AND start_date <= ${fim} AND end_date >= ${inicio}${exceto ? sql` AND id <> ${exceto}` : sql``}
       LIMIT 1`),
  );
  return !!l;
}

// ---------------------------------------------------------------------------
// Bloco na agenda (RHB40, RHB41; DR109, XR109)
// ---------------------------------------------------------------------------

/**
 * O bloco DESTAS férias na agenda: o ligado pela coluna (V4) ou, sem a
 * ligação, o de título exato com " [vac:{id}]" (o antigo, XR109). Um bloco
 * ligado a OUTRAS férias nunca entra, mesmo que o título tenha sido editado
 * na agenda e termine igual.
 */
export const blocoDasFerias = (idFerias: number) =>
  sql`(vacation_id = ${idFerias} OR (vacation_id IS NULL AND title LIKE ${RH.likeDoBlocoDeFerias(idFerias)}))`;

/** Apaga o bloco DESTAS férias na agenda (pela coluna ou, nos antigos, pelo título). */
export async function apagarBlocoDeFerias(t: Db, idFerias: number, soCompromisso = false): Promise<number> {
  const r = await t.execute(sql`
    DELETE FROM rh_schedules WHERE ${blocoDasFerias(idFerias)}${
      soCompromisso ? sql` AND event_type = 'compromisso'` : sql``
    }`);
  return (r as unknown as [{ affectedRows: number }])[0].affectedRows;
}

/**
 * syncSchedule: sem início ou fim, nada; senão apaga o bloco destas férias e
 * cria "Ferias: {nome} [vac:{id}]" na data de início (um dia só, DR118),
 * ligado pela coluna vacation_id (V4). Editar as férias move o bloco assim
 * (apaga e cria na data nova).
 */
export async function sincronizarBlocoDeFerias(
  t: Db,
  idFerias: number,
  dados: { employee_id: number; start_date: string | null; end_date: string | null },
  por: number | null,
): Promise<void> {
  if (!dados.start_date || !dados.end_date) return;
  await apagarBlocoDeFerias(t, idFerias);
  const f = await lerFuncionario(t, dados.employee_id);
  const C = RH.BLOCO_FERIAS_NA_AGENDA;
  await t.execute(sql`
    INSERT INTO rh_schedules (employee_id, title, event_date, end_time, event_type, vacation_id, color, created_by)
    VALUES (${dados.employee_id}, ${RH.tituloDoBlocoDeFerias(f?.nome ?? '', idFerias)}, ${dados.start_date}, NULL,
            ${C.tipo}, ${idFerias}, ${C.cor}, ${por})`);
}

// ---------------------------------------------------------------------------
// Decisão (RHB39, RHB43; XR110, DR117)
// ---------------------------------------------------------------------------

/**
 * Vacation::decide + a agenda: grava a decisão, sincroniza as solicitações
 * `pendente`/`em_analise` ligadas, avisa quem pediu (ou o usuário vinculado)
 * e — nas duas telas (Férias e Solicitações) — refaz o bloco na aprovação e o
 * tira na rejeição (XR110). Devolve null se as férias não existem.
 */
export async function decidirFerias(
  db: Db,
  idFerias: number,
  status: 'aprovada' | 'rejeitada',
  por: number | null,
  resposta: string,
): Promise<LinhaFerias | null> {
  return db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const [trava] = linhas<{ id: number }>(
      await t.execute(sql`SELECT id FROM rh_vacations WHERE id = ${idFerias} LIMIT 1 FOR UPDATE`),
    );
    if (!trava) return null;
    const vac = await lerFerias(t, idFerias);
    if (!vac) return null;
    await t.execute(
      sql`UPDATE rh_vacations SET status = ${status}, approved_by = ${por}, approved_at = NOW() WHERE id = ${idFerias}`,
    );
    // COALESCE(NULLIF(?, ''), response) do PHP sem ler a resposta antiga (o
    // usuário do Node não tem SELECT em rh_requests.response, §26): sem
    // resposta nova, a coluna não entra no UPDATE.
    await t.execute(sql`
      UPDATE rh_requests SET status = ${status}${resposta !== '' ? sql`, response = ${resposta}` : sql``},
             responded_by = ${por}, responded_at = NOW()
       WHERE vacation_id = ${idFerias} AND status IN ('pendente', 'em_analise')`);
    const [pedido] = linhas<{ requested_by: number | null }>(
      await t.execute(
        sql`SELECT requested_by FROM rh_requests WHERE vacation_id = ${idFerias} ORDER BY id DESC LIMIT 1`,
      ),
    );
    const usuario = pedido?.requested_by
      ? Number(pedido.requested_by)
      : await usuarioDoFuncionario(t, vac.employee_id);
    if (usuario) {
      // seg1-04 (revisão 1): com a resposta longa, a mensagem passa de 65 535
      // bytes; o PHP a corta (Notifications::caber, U6: 65 532 bytes + "…") e
      // o app faz o mesmo, em vez de o notificar() recusar e a decisão virar 500.
      const aviso = caberNoAviso({
        tipo: status === 'aprovada' ? 'success' : 'warning',
        titulo: B.avisoFeriasDecididasTitulo(status),
        // Sanitize::formatDate: sem data, "-" (o texto do contrato espera as datas ISO).
        mensagem:
          `Sua solicitação de férias (${formatarDataPhp(vac.start_date)} a ${formatarDataPhp(vac.end_date)}) foi ${status}.` +
          (resposta !== '' ? ` ${resposta}` : ''),
        link: 'index.php?m=rh&page=my#ferias',
      });
      await notificar(t, {
        destinatarios: [usuario],
        modulo: 'rh',
        tipo: aviso.tipo,
        titulo: aviso.titulo,
        mensagem: aviso.mensagem,
        link: aviso.link,
      });
    }
    if (status === 'aprovada') await sincronizarBlocoDeFerias(t, idFerias, vac, por);
    else await apagarBlocoDeFerias(t, idFerias);
    return { ...vac, status };
  });
}

// ---------------------------------------------------------------------------
// Pedido do funcionário (RHB42; serviço da parte b, tela da parte c)
// ---------------------------------------------------------------------------

/** O aviso aos responsáveis da solicitação (EmployeeRequest::notifyResponders): a parte (c) o fornece (DR128). */
export type AvisarResponsaveis = (
  db: Db,
  idSolicitacao: number,
  nome: string,
  assunto: string,
) => Promise<void>;

export type ResultadoPedido =
  | { ok: true; mensagem: string; idFerias: number; idSolicitacao: number }
  | { ok: false; status: number; mensagem: string };

/**
 * VacationController::request: o pedido de férias do funcionário pela Minha
 * Área, com as mensagens na ordem do PHP; período aquisitivo padrão em meses
 * de calendário (D1); a férias `solicitada` e a solicitação em transação; a
 * auditoria `request` com o id da solicitação. A tela e a rota são da parte (c).
 */
export async function pedirFerias(
  db: Db,
  usuarioId: number,
  e: RH.PedidoFeriasEntrada,
  auditar: (
    acao: string,
    entidade: string,
    id: number | null,
    detalhes: Record<string, unknown> | null,
  ) => Promise<void>,
  avisarResponsaveis?: AvisarResponsaveis,
  dia = hoje(),
): Promise<ResultadoPedido> {
  const emp = await funcionarioDoUsuario(db, usuarioId);
  if (!emp) return { ok: false, status: 422, mensagem: B.feriasSemVinculo };
  if (!e.start_date || !e.end_date) return { ok: false, status: 422, mensagem: B.feriasPedidoDatas };
  if (e.end_date < e.start_date) return { ok: false, status: 422, mensagem: B.feriasFimAntesDoInicio };
  if (e.start_date < dia) return { ok: false, status: 422, mensagem: B.feriasPedidoPassado };
  const dias = RH.diasDeGozo(e.start_date, e.end_date);
  if (dias > RH.DIAS_MAXIMOS_PEDIDO_FERIAS)
    return { ok: false, status: 422, mensagem: B.feriasPedidoMaisDe30 };
  if (e.sold_days + dias > RH.DIAS_MAXIMOS_PEDIDO_FERIAS)
    return { ok: false, status: 422, mensagem: B.feriasPedidoVendidos };
  if (await feriasSobrepostas(db, emp, e.start_date, e.end_date))
    return { ok: false, status: 409, mensagem: B.feriasPedidoSobreposto };
  const funcionario = await lerFuncionario(db, emp);
  const assunto = [...B.feriasPedidoAssunto(e.start_date, e.end_date, dias)].slice(0, 200).join('');
  const corpo = [
    'Solicitação de férias enviada pelo portal.',
    `Período de gozo: ${formatarDataPhp(e.start_date)} a ${formatarDataPhp(e.end_date)} (${dias} dias)`,
    ...(e.period_start || e.period_end
      ? [`Período aquisitivo: ${formatarDataPhp(e.period_start)} a ${formatarDataPhp(e.period_end)}`]
      : []),
    `Abono pecuniário (dias vendidos): ${e.sold_days}`,
    ...(e.notes !== '' ? [`Observação: ${e.notes}`] : []),
  ]
    .join('\n')
    .trim();
  let ids: { vac: number; req: number };
  try {
    ids = await db.transaction(async (tx) => {
      const t = tx as unknown as Db;
      const r = await t.execute(sql`
        INSERT INTO rh_vacations (employee_id, period_start, period_end, start_date, end_date, days, sold_days,
                                  installment, status, notes, created_by)
        VALUES (${emp}, ${e.period_start ?? somarMeses(e.start_date!, -12)}, ${e.period_end ?? e.start_date},
                ${e.start_date}, ${e.end_date}, ${dias}, ${e.sold_days}, 1, 'solicitada', ${e.notes || null}, ${usuarioId})`);
      const vac = idInserido(r);
      const r2 = await t.execute(sql`
        INSERT INTO rh_requests (employee_id, type, vacation_id, subject, body, requested_by, status)
        VALUES (${emp}, 'ferias', ${vac}, ${assunto}, ${corpo}, ${usuarioId}, 'pendente')`);
      return { vac, req: idInserido(r2) };
    });
  } catch {
    return { ok: false, status: 500, mensagem: B.feriasPedidoFalhou };
  }
  await auditar('request', 'vacations', ids.vac, { new: { request_id: ids.req } });
  if (avisarResponsaveis) await avisarResponsaveis(db, ids.req, funcionario?.nome ?? 'Funcionário', assunto);
  return { ok: true, mensagem: B.feriasPedidoEnviado, idFerias: ids.vac, idSolicitacao: ids.req };
}

// ---------------------------------------------------------------------------
// Rotas do RH
// ---------------------------------------------------------------------------

/** Coleta + recusas do formulário do RH (formData; DR116, XR108). */
function conferirEntrada(e: RH.FeriasEntrada): string[] {
  if (!(e.employee_id > 0) || !e.start_date || !e.end_date) return [B.feriasObrigatorios];
  return erros(
    e.end_date < e.start_date ? B.feriasFimAntesDoInicio : null,
    (RH.STATUS_FERIAS as readonly string[]).includes(e.status) ? null : M.valorInvalido('Status'),
    e.sold_days < 0 || e.sold_days > RH.ABONO_MAXIMO_FERIAS ? M.valorInvalido('Abono pecuniario') : null,
    tetoTexto('Observacoes', e.notes),
  );
}

/** Os campos que o PHP grava (formData + created_by), na ordem dele, para a auditoria U2. */
function dadosDoPhp(e: RH.FeriasEntrada) {
  const c = RH.coletaDasFerias(e);
  return {
    employee_id: e.employee_id,
    period_start: c.periodoInicio,
    period_end: c.periodoFim,
    start_date: e.start_date,
    end_date: e.end_date,
    days: c.dias,
    sold_days: e.sold_days,
    installment: e.installment,
    status: e.status,
    notes: e.notes,
  };
}

export const rotasDasFerias: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;

  // ---------------------------------------------------------------- lista (RHB34)
  app.get(
    '/ferias',
    { config: { perm: 'rh:vacations.view' }, schema: { querystring: RH.FiltroFerias } },
    async (req) => {
      const onde = req.query.status !== '' ? sql`WHERE v.status = ${req.query.status}` : sql``;
      const [c] = linhas<{ n: number }>(
        await db.execute(
          sql`SELECT COUNT(*) AS n FROM rh_vacations v JOIN rh_employees e ON v.employee_id = e.id ${onde}`,
        ),
      );
      const pag = paginar(Number(c?.n ?? 0), req.query.p);
      const l = linhas<{
        id: number;
        employee_id: number;
        full_name: string;
        department_name: string | null;
        start_date: string | null;
        end_date: string | null;
        days: number;
        status: RH.StatusFerias;
      }>(
        await db.execute(sql`
          SELECT v.id, v.employee_id, e.full_name, d.name AS department_name, v.start_date, v.end_date, v.days, v.status
            FROM rh_vacations v JOIN rh_employees e ON v.employee_id = e.id
            LEFT JOIN rh_departments d ON e.department_id = d.id
            ${onde}
           ORDER BY v.start_date DESC, v.id DESC
           LIMIT ${pag.porPagina} OFFSET ${pag.deslocamento}`),
      );
      return {
        itens: l.map((x) => ({
          id: Number(x.id),
          funcionarioId: Number(x.employee_id),
          funcionario: x.full_name,
          departamento: x.department_name,
          inicio: x.start_date,
          fim: x.end_date,
          dias: Number(x.days),
          status: x.status,
        })),
        paginacao: { total: pag.total, pagina: pag.pagina, paginas: pag.paginas, porPagina: pag.porPagina },
      } satisfies RH.ListaFeriasResposta;
    },
  );

  app.get(
    '/ferias/opcoes',
    {
      config: { perm: ['rh:vacations.create', 'rh:vacations.edit'] },
      schema: { querystring: ConsultaOpcoes },
    },
    async (req) => {
      const v = req.query.id ? await lerFerias(db, req.query.id) : null;
      return {
        funcionarios: await opcoesDeFuncionarios(db, v?.employee_id ?? null),
      } satisfies RH.OpcoesFerias;
    },
  );

  app.get(
    '/ferias/:id',
    { config: { perm: 'rh:vacations.edit' }, schema: { params: ParamId } },
    async (req, reply) => {
      const v = await lerFerias(db, req.params.id);
      if (!v) return naoEncontrado(reply, B.feriasNaoEncontradas);
      return v satisfies RH.FeriasParaEditar;
    },
  );

  // ---------------------------------------------------------------- gravar (RHB36, RHB37, RHB40)
  app.post(
    '/ferias',
    { config: { perm: 'rh:vacations.create' }, schema: { body: RH.FeriasEntrada } },
    async (req, reply) => {
      const e = req.body;
      const ruins = conferirEntrada(e);
      if (ruins.length > 0) return recusar(reply, ruins);
      const f = await conferirFuncionario(db, e.employee_id, null);
      if (f) return recusar(reply, f.mensagem, f.status);
      const ctx = autenticado(req);
      const dados = dadosDoPhp(e);
      let id: number;
      try {
        id = await db.transaction(async (tx) => {
          const t = tx as unknown as Db;
          // A trava do funcionário serializa dois cadastros simultâneos (sobreposição conferida dentro).
          await lerFuncionario(t, e.employee_id, true);
          if (await feriasSobrepostas(t, e.employee_id, e.start_date!, e.end_date!))
            throw new RecusaNaTransacao(409, B.feriasSobrepostas);
          const r = await t.execute(sql`
            INSERT INTO rh_vacations (employee_id, period_start, period_end, start_date, end_date, days, sold_days,
                                      installment, status, notes, created_by)
            VALUES (${dados.employee_id}, ${dados.period_start}, ${dados.period_end}, ${dados.start_date}, ${dados.end_date},
                    ${dados.days}, ${dados.sold_days}, ${dados.installment}, ${dados.status}, ${dados.notes}, ${ctx.usuario.id})`);
          const novo = idInserido(r);
          await sincronizarBlocoDeFerias(t, novo, dados, ctx.usuario.id);
          return novo;
        });
      } catch (err) {
        return responderRecusa(reply, err) ?? falhou(reply, B.falhaGravacao, req, err);
      }
      // U2: só os nomes dos campos preenchidos (as observações são texto livre sobre a pessoa).
      await ctx.auditar(
        'create',
        'vacations',
        id,
        detalhesU2(camposPreenchidos({ ...dados, created_by: ctx.usuario.id }), {
          employee_id: e.employee_id,
        }),
      );
      return sucesso(B.feriasCadastradas, { id });
    },
  );

  // ---------------------------------------------------------------- atualizar (RHB38; XR108)
  app.put(
    '/ferias/:id',
    { config: { perm: 'rh:vacations.edit' }, schema: { params: ParamId, body: RH.FeriasEntrada } },
    async (req, reply) => {
      const antigo = await lerFerias(db, req.params.id);
      if (!antigo) return naoEncontrado(reply, B.feriasNaoEncontradas);
      const e = req.body;
      const ruins = conferirEntrada(e);
      if (ruins.length > 0) return recusar(reply, ruins);
      const f = await conferirFuncionario(db, e.employee_id, antigo.employee_id);
      if (f) return recusar(reply, f.mensagem, f.status);
      const ctx = autenticado(req);
      const dados = dadosDoPhp(e);
      try {
        await db.transaction(async (tx) => {
          const t = tx as unknown as Db;
          await lerFuncionario(t, e.employee_id, true);
          if (
            !['rejeitada', 'concluida'].includes(dados.status) &&
            (await feriasSobrepostas(t, e.employee_id, e.start_date!, e.end_date!, antigo.id))
          )
            throw new RecusaNaTransacao(409, B.feriasSobrepostas);
          await t.execute(sql`
            UPDATE rh_vacations SET employee_id = ${dados.employee_id}, period_start = ${dados.period_start},
                   period_end = ${dados.period_end}, start_date = ${dados.start_date}, end_date = ${dados.end_date},
                   days = ${dados.days}, sold_days = ${dados.sold_days}, installment = ${dados.installment},
                   status = ${dados.status}, notes = ${dados.notes}
             WHERE id = ${antigo.id}`);
          await sincronizarBlocoDeFerias(t, antigo.id, dados, ctx.usuario.id);
        });
      } catch (err) {
        return responderRecusa(reply, err) ?? falhou(reply, B.falhaGravacao, req, err);
      }
      await ctx.auditar('update', 'vacations', antigo.id, null);
      return sucesso(B.feriasAtualizadas);
    },
  );

  // ---------------------------------------------------------------- decidir (RHB39; XR110)
  app.post(
    '/ferias/:id/decisao',
    { config: { perm: 'rh:vacations.edit' }, schema: { params: ParamId, body: RH.DecisaoFeriasEntrada } },
    async (req, reply) => {
      const ctx = autenticado(req);
      const { decision: status, response } = req.body;
      // seg1-04 (revisão 1, XR125): a resposta vai para rh_requests.response
      // (TEXT, 65 535 bytes); acima disso, 422 com o campo, e nada muda (o PHP
      // dava 500 deixando as férias aprovadas sem a solicitação, PDR129).
      const longa = tetoTexto('Resposta', response);
      if (longa) return recusar(reply, longa, 422, ['response']);
      const vac = await decidirFerias(db, req.params.id, status, ctx.usuario.id, response);
      if (!vac) return naoEncontrado(reply, B.feriasNaoEncontradas);
      await ctx.auditar('approve', 'vacations', vac.id, { new: { status } });
      return sucesso(B.feriasDecididas(status));
    },
  );

  // ---------------------------------------------------------------- excluir (RHB41; XR109, XR119)
  app.delete(
    '/ferias/:id',
    { config: { perm: 'rh:vacations.delete' }, schema: { params: ParamId } },
    async (req, reply) => {
      const v = await lerFerias(db, req.params.id);
      if (!v) return naoEncontrado(reply, B.feriasNaoEncontradas);
      await db.transaction(async (tx) => {
        const t = tx as unknown as Db;
        // Só o bloco destas férias (o PHP apagava os de outras, PDR105).
        await apagarBlocoDeFerias(t, v.id, true);
        await t.execute(sql`DELETE FROM rh_vacations WHERE id = ${v.id}`);
      });
      await autenticado(req).auditar('delete', 'vacations', v.id, null);
      return sucesso(B.feriasExcluidas);
    },
  );
};
