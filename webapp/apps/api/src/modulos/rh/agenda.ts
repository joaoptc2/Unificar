/**
 * Agenda do RH, parte (b) (docs/porte-rh.md RHB28–RHB33;
 * C/ScheduleController.php): o feed de eventos do mês (o PHP servia o
 * FullCalendar de CDN, que a CSP do app barra; a tela usa a grade do mês da
 * Manutenção, DR112/XR106), o compromisso manual (novo, edição, exclusão) e
 * as opções do formulário. Rotas sob {BASE_PATH}/api/rh.
 *
 * A agenda nunca mostra CID (XR2, XR4, XR29; RHB33): o evento "Retorno de
 * afastamento" que o PHP grava com " — CID X" na descrição sai sem o trecho
 * (a migração do D apaga o que ficou, 001_rh_cid_fora_do_historico_e_da_agenda).
 * Quem tem `schedules.view` vê o nome do funcionário no evento (DR113, como o
 * PHP). Intervalo do feed com teto (DR131). Divergências: XR114 (editar
 * valida e dá 404), XR116 (excluir pelo formulário), XR117 (excluir
 * inexistente dá 404), XR107 (funcionário com valor inativo), XR127/XR133
 * (ordem das horas, com o compromisso que termina no dia seguinte).
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { falhou, idInserido, linhas, naoEncontrado, recusar, sucesso } from './comum';
import { pode, semPermissao } from './rotasFuncionarios';
import {
  ConsultaOpcoes,
  ParamId,
  conferirFuncionario,
  erros,
  opcoesDeFuncionarios,
  teto,
  tetoTexto,
  corpoBruto,
  guardarCorpoBruto,
  veioPreenchido,
} from './parteB';

const M = RH.MENSAGENS_RH;
const B = RH.MENSAGENS_RH_B;
const L = RH.LIMITES_PARTE_B;

/** O retorno de afastamento que o PHP grava com o CID: o trecho " — CID …" não sai (RHB33). */
const RETORNO_COM_CID = /^(Fim previsto do atestado médico \(\d+ dia\(s\)\)) — CID .*$/s;
export function descricaoSemCid(titulo: string, descricao: string | null): string | null {
  if (descricao === null || titulo !== M.agendaRetornoTitulo) return descricao;
  return descricao.replace(RETORNO_COM_CID, '$1');
}

/** "HH:MM:SS" do banco → "HH:MM" (ou null). */
const hora = (t: string | null) => (t ? t.slice(0, 5) : null);

interface LinhaCompromisso {
  id: number;
  employee_id: number | null;
  title: string;
  description: string | null;
  event_date: string;
  event_time: string | null;
  end_time: string | null;
  event_type: string;
  color: string | null;
}

async function lerCompromisso(db: Db, id: number): Promise<LinhaCompromisso | null> {
  const [l] = linhas<LinhaCompromisso>(
    await db.execute(sql`
      SELECT id, employee_id, title, description, event_date, event_time, end_time, event_type, color
        FROM rh_schedules WHERE id = ${id} LIMIT 1`),
  );
  return l
    ? { ...l, id: Number(l.id), employee_id: l.employee_id === null ? null : Number(l.employee_id) }
    : null;
}

/**
 * As recusas do compromisso (getFormData; XR114 também na edição). A ordem
 * das horas (XR127, XR133): fim igual ou antes do início só com "Termina no
 * dia seguinte" (`dia_seguinte`); na edição, só quando as horas mudam — o
 * registro antigo gravado pelo PHP com o fim antes do início continua
 * editável sem mexer nelas.
 */
function conferir(
  d: RH.CompromissoEntrada,
  corpo: unknown,
  gravado: { event_time: string | null; end_time: string | null } | null = null,
): string[] {
  if (d.title === '' || !d.event_date) return [B.agendaObrigatorios];
  return erros(
    teto('Título', d.title, 200),
    tetoTexto('Descrição', d.description),
    d.event_type === '' && veioPreenchido(corpo, 'event_type') ? M.valorInvalido('Tipo') : null,
    d.event_time !== null && !RH.HORA_VALIDA.test(d.event_time) ? B.agendaHoraInvalida : null,
    d.end_time !== null && !RH.HORA_VALIDA.test(d.end_time) ? B.agendaHoraInvalida : null,
    RH.CorHex.safeParse(d.color).success ? null : M.valorInvalido('Cor'),
    // web1-07 (XR127, XR133): fim depois do início, ou a confirmação de que termina no dia seguinte.
    d.event_time !== null &&
      d.end_time !== null &&
      RH.HORA_VALIDA.test(d.event_time) &&
      RH.HORA_VALIDA.test(d.end_time) &&
      (!gravado || RH.horasDoCompromissoMudaram(gravado, d)) &&
      !RH.ordemDoCompromissoValida(d.event_time, d.end_time, d.dia_seguinte)
      ? B.agendaFimAntesDoInicio
      : null,
  );
}

export const rotasDaAgenda: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;

  // ---------------------------------------------------------------- feed (RHB29; DR131)
  app.get(
    '/agenda/eventos',
    { config: { perm: 'rh:schedules.view' }, schema: { querystring: RH.IntervaloAgenda } },
    async (req) => {
      const l = linhas<LinhaCompromisso & { employee_name: string | null }>(
        await db.execute(sql`
          SELECT s.id, s.employee_id, s.title, s.description, s.event_date, s.event_time, s.end_time,
                 s.event_type, s.color, e.full_name AS employee_name
            FROM rh_schedules s LEFT JOIN rh_employees e ON s.employee_id = e.id
           WHERE s.event_date BETWEEN ${req.query.inicio} AND ${req.query.fim}
           ORDER BY s.event_date ASC, s.event_time ASC, s.id ASC
           LIMIT ${L.eventosFeedAgenda + 1}`),
      );
      const cortado = l.length > L.eventosFeedAgenda;
      return {
        cortado,
        eventos: l.slice(0, L.eventosFeedAgenda).map((ev) => ({
          id: Number(ev.id),
          titulo: ev.employee_name ? `${ev.title} — ${ev.employee_name}` : ev.title,
          data: ev.event_date,
          inicio: hora(ev.event_time),
          fim: hora(ev.end_time),
          diaInteiro: !ev.event_time,
          cor: ev.color || RH.COR_PADRAO_AGENDA,
          tipo: ev.event_type,
          descricao: descricaoSemCid(ev.title, ev.description),
          funcionario: ev.employee_name,
        })),
      } satisfies RH.EventosAgendaResposta;
    },
  );

  // ---------------------------------------------------------------- opções (RHB30; XR107)
  app.get(
    '/agenda/opcoes',
    {
      config: { perm: ['rh:schedules.create', 'rh:schedules.edit'] },
      schema: { querystring: ConsultaOpcoes },
    },
    async (req, reply) => {
      // A porta da rota do R/index.php (RHB2) somada à da ação.
      if (!(await pode(req, 'schedules.view'))) return semPermissao(reply);
      const c = req.query.id ? await lerCompromisso(db, req.query.id) : null;
      return {
        funcionarios: await opcoesDeFuncionarios(db, c?.employee_id ?? null),
      } satisfies RH.OpcoesAgenda;
    },
  );

  // ---------------------------------------------------------------- editar (RHB31)
  app.get(
    '/agenda/:id',
    { config: { perm: { todas: ['rh:schedules.view', 'rh:schedules.edit'] } }, schema: { params: ParamId } },
    async (req, reply) => {
      const c = await lerCompromisso(db, req.params.id);
      if (!c) return naoEncontrado(reply, B.compromissoNaoEncontrado);
      return {
        ...c,
        description: descricaoSemCid(c.title, c.description),
        event_time: hora(c.event_time),
        end_time: hora(c.end_time),
      } satisfies RH.CompromissoParaEditar;
    },
  );

  // ---------------------------------------------------------------- novo (RHB30)
  app.post(
    '/agenda',
    {
      config: { perm: { todas: ['rh:schedules.view', 'rh:schedules.create'] } },
      schema: { body: RH.CompromissoEntrada },
      preValidation: guardarCorpoBruto,
    },
    async (req, reply) => {
      const d = req.body;
      const ruins = conferir(d, corpoBruto(req));
      if (ruins.length > 0) return recusar(reply, ruins);
      if (d.employee_id > 0) {
        const f = await conferirFuncionario(db, d.employee_id, null);
        if (f) return recusar(reply, f.mensagem, f.status);
      }
      const ctx = autenticado(req);
      let id: number;
      try {
        const r = await db.execute(sql`
          INSERT INTO rh_schedules (employee_id, title, description, event_date, event_time, end_time, event_type, color, created_by)
          VALUES (${d.employee_id > 0 ? d.employee_id : null}, ${d.title}, ${d.description}, ${d.event_date},
                  ${d.event_time}, ${d.end_time}, ${d.event_type || 'compromisso'}, ${d.color}, ${ctx.usuario.id})`);
        id = idInserido(r);
      } catch (e) {
        return falhou(reply, B.falhaGravacao, req, e);
      }
      await ctx.auditar('create', 'schedules', id, null);
      return sucesso(B.compromissoCadastrado, { id, data: d.event_date });
    },
  );

  // ---------------------------------------------------------------- atualizar (RHB31; XR114)
  app.put(
    '/agenda/:id',
    {
      config: { perm: { todas: ['rh:schedules.view', 'rh:schedules.edit'] } },
      schema: { params: ParamId, body: RH.CompromissoEntrada },
      preValidation: guardarCorpoBruto,
    },
    async (req, reply) => {
      const antigo = await lerCompromisso(db, req.params.id);
      if (!antigo) return naoEncontrado(reply, B.compromissoNaoEncontrado);
      const d = req.body;
      const ruins = conferir(d, corpoBruto(req), antigo);
      if (ruins.length > 0) return recusar(reply, ruins);
      if (d.employee_id > 0) {
        const f = await conferirFuncionario(db, d.employee_id, antigo.employee_id);
        if (f) return recusar(reply, f.mensagem, f.status);
      }
      try {
        await db.execute(sql`
          UPDATE rh_schedules SET employee_id = ${d.employee_id > 0 ? d.employee_id : null}, title = ${d.title},
                 description = ${d.description}, event_date = ${d.event_date}, event_time = ${d.event_time},
                 end_time = ${d.end_time}, event_type = ${d.event_type || 'compromisso'}, color = ${d.color}
           WHERE id = ${antigo.id}`);
      } catch (e) {
        return falhou(reply, B.falhaGravacao, req, e);
      }
      await autenticado(req).auditar('update', 'schedules', antigo.id, null);
      return sucesso(B.compromissoAtualizado, { data: d.event_date });
    },
  );

  // ---------------------------------------------------------------- excluir (RHB32; XR116, XR117)
  app.delete(
    '/agenda/:id',
    {
      config: { perm: { todas: ['rh:schedules.view', 'rh:schedules.delete'] } },
      schema: { params: ParamId },
    },
    async (req, reply) => {
      const c = await lerCompromisso(db, req.params.id);
      if (!c) return naoEncontrado(reply, B.compromissoNaoEncontrado);
      await db.execute(sql`DELETE FROM rh_schedules WHERE id = ${c.id}`);
      await autenticado(req).auditar('delete', 'schedules', c.id, null);
      return sucesso(B.compromissoExcluido);
    },
  );
};
