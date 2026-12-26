/**
 * Escalas de plantão do RH, parte (b) (docs/porte-rh.md RHB44–RHB52;
 * C/ShiftController.php, M/Shift.php, M/ShiftTemplate.php): a semana por
 * setor, o cadastro com conferência de conflito, a remoção, o pedido e a
 * aprovação de troca, os modelos de turno (só leitura, DR111) e a escala
 * mensal (P/F/A) com a impressão. Rotas sob {BASE_PATH}/api/rh. O pedido de
 * troca do funcionário pela Minha Área é tela da parte (c): ela chama
 * `pedirTrocaDeEscala`.
 *
 * Divergências: conflito com o plantão que vira o dia e horários/tipo
 * validados, início igual ao fim sendo o plantão de 24 h (XR112,
 * PDR113/PDR114); troca só da própria escala (ou com
 * shifts.edit), colega ativo e sem conflito na aprovação (XR111, DR110,
 * PDR111/PDR112); remover inexistente dá 404 (XR117); funcionário ativo do
 * setor (DR115); setor inativo só se já for o da escala (DR114, XR107);
 * plantão do dia determinístico na escala mensal (XR120, DR135).
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import {
  RecusaNaTransacao,
  falhou,
  hoje,
  idInserido,
  linhas,
  naoEncontrado,
  recusar,
  responderRecusa,
  sucesso,
} from './comum';
import { leituraPesadaRh } from './leiturasPesadas';
import { ParamId, erros, funcionarioDoUsuario, lerFuncionario, tetoTexto } from './parteB';
import { pode } from './rotasFuncionarios';

const M = RH.MENSAGENS_RH;
const B = RH.MENSAGENS_RH_B;

/** "HH:MM:SS" → "HH:MM". */
const hhmm = (t: string) => String(t).slice(0, 5);

/** date('Y-m-d', strtotime($d . ' +N days')). */
function somarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d) + dias * 86_400_000).toISOString().slice(0, 10);
}

/** strtotime('monday this week') na data de São Paulo (semana ISO, DR132). */
export function segundaDestaSemana(dia = hoje()): string {
  const [a, m, d] = dia.split('-').map(Number) as [number, number, number];
  const semana = new Date(Date.UTC(a, m - 1, d)).getUTCDay(); // 0 = domingo
  return somarDias(dia, semana === 0 ? -6 : 1 - semana);
}

interface LinhaEscala {
  id: number;
  employee_id: number;
  department_id: number | null;
  shift_date: string;
  start_time: string;
  end_time: string;
  status: string;
  swap_with_id: number | null;
}

async function lerEscala(db: Db, id: number, travar = false): Promise<LinhaEscala | null> {
  const [l] = linhas<LinhaEscala>(
    await db.execute(sql`
      SELECT id, employee_id, department_id, shift_date, start_time, end_time, status, swap_with_id
        FROM rh_shifts WHERE id = ${id} LIMIT 1${travar ? sql` FOR UPDATE` : sql``}`),
  );
  return l
    ? {
        ...l,
        id: Number(l.id),
        employee_id: Number(l.employee_id),
        department_id: l.department_id === null ? null : Number(l.department_id),
        swap_with_id: l.swap_with_id === null ? null : Number(l.swap_with_id),
      }
    : null;
}

/**
 * Shift::hasConflict com a virada do dia (XR112): as escalas do funcionário
 * no dia, na véspera e no dia seguinte, fora `falta`/`trocado`, cujos
 * intervalos absolutos se cruzam com o novo.
 */
export async function temConflito(
  t: Db,
  funcionarioId: number,
  data: string,
  inicio: string,
  fim: string,
  exceto = 0,
): Promise<boolean> {
  const l = linhas<{ shift_date: string; start_time: string; end_time: string }>(
    await t.execute(sql`
      SELECT shift_date, start_time, end_time FROM rh_shifts
       WHERE employee_id = ${funcionarioId} AND shift_date BETWEEN ${somarDias(data, -1)} AND ${somarDias(data, 1)}
         AND status NOT IN ('falta', 'trocado')${exceto ? sql` AND id <> ${exceto}` : sql``}`),
  );
  return l.some((x) =>
    RH.escalasConflitam(
      { data: x.shift_date, inicio: hhmm(x.start_time), fim: hhmm(x.end_time) },
      { data, inicio: hhmm(inicio), fim: hhmm(fim) },
    ),
  );
}

/** Os modelos de turno ativos, por nome (ShiftTemplate::allActive; DR111). */
async function modelosAtivos(db: Db): Promise<RH.ModeloEscala[]> {
  const l = linhas<{ id: number; name: string; work_hours: number; rest_hours: number; color: string }>(
    await db.execute(
      sql`SELECT id, name, work_hours, rest_hours, color FROM rh_shift_templates WHERE active = 1 ORDER BY name, id`,
    ),
  );
  return l.map((x) => ({
    id: Number(x.id),
    nome: x.name,
    horasTrabalho: Number(x.work_hours),
    horasDescanso: Number(x.rest_hours),
    cor: x.color,
  }));
}

/** Os setores ativos por nome e, se o pedido é de um inativo que existe, ele marcado (DR114). */
async function setores(db: Db, pedido: number): Promise<RH.OpcaoRh[]> {
  const l = linhas<{ id: number; name: string; active: number }>(
    await db.execute(sql`
      SELECT id, name, active FROM rh_departments
       WHERE active = 1${pedido ? sql` OR id = ${pedido}` : sql``}
       ORDER BY name, id`),
  );
  return l.map((d) => ({ id: Number(d.id), rotulo: d.name, inativo: Number(d.active) !== 1 }));
}

// ---------------------------------------------------------------------------
// Troca (RHB47, RHB48; XR111, DR110)
// ---------------------------------------------------------------------------

export type ResultadoTroca = { ok: true; mensagem: string } | { ok: false; status: number; mensagem: string };

/**
 * O pedido de troca: a escala tem de ser do funcionário vinculado a quem pede
 * (ou quem pede tem shifts.edit), estar agendada/confirmada, e o colega tem de
 * ser outro funcionário, `ativo`. O PHP só exigia login (PDR111). A tela do
 * funcionário (Minha Área) é da parte (c).
 */
export async function pedirTrocaDeEscala(
  db: Db,
  quem: { usuarioId: number; podeEditar: boolean },
  idEscala: number,
  colegaId: number,
  auditar: (
    acao: string,
    entidade: string,
    id: number | null,
    detalhes: Record<string, unknown> | null,
  ) => Promise<void>,
): Promise<ResultadoTroca> {
  const e = await lerEscala(db, idEscala);
  if (!e) return { ok: false, status: 404, mensagem: B.escalaNaoEncontrada };
  if (!quem.podeEditar) {
    const meu = await funcionarioDoUsuario(db, quem.usuarioId);
    if (meu !== e.employee_id) return { ok: false, status: 403, mensagem: B.escalaTrocaSoDaPropria };
  }
  if (!(RH.SITUACOES_QUE_ACEITAM_TROCA as readonly string[]).includes(e.status))
    return { ok: false, status: 422, mensagem: B.escalaTrocaSituacao };
  const colega = await lerFuncionario(db, colegaId);
  if (!colega || colega.id === e.employee_id || colega.status !== 'ativo' || colega.anonimizado)
    return { ok: false, status: 422, mensagem: B.escalaTrocaColegaInvalido };
  await db.execute(
    sql`UPDATE rh_shifts SET status = 'troca_pendente', swap_with_id = ${colega.id} WHERE id = ${e.id}`,
  );
  await auditar('swap_request', 'shifts', e.id, null);
  return { ok: true, mensagem: B.escalaTrocaPedida };
}

// ---------------------------------------------------------------------------
// Escala mensal (RHB50; XR120, DR135)
// ---------------------------------------------------------------------------

export async function escalaMensal(db: Db, mesPedido: unknown, departamento: number, dia = hoje()) {
  const mes = RH.mesDaEscala(mesPedido, dia.slice(0, 7));
  const [a, m] = mes.split('-').map(Number) as [number, number];
  const diasNoMes = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const primeiro = `${mes}-01`;
  const ultimo = `${mes}-${String(diasNoMes).padStart(2, '0')}`;
  const deptos = await setores(db, 0);
  const deptoNome = departamento ? (deptos.find((d) => d.id === departamento)?.rotulo ?? '') : '';
  const funcionarios = linhas<{
    id: number;
    full_name: string;
    status: string;
    leave_date: string | null;
    return_date: string | null;
    dept_name: string | null;
  }>(
    await db.execute(sql`
      SELECT e.id, e.full_name, e.status, e.leave_date, e.return_date, d.name AS dept_name
        FROM rh_employees e LEFT JOIN rh_departments d ON e.department_id = d.id
       WHERE e.status IN ('ativo', 'afastado') AND e.anonymized_at IS NULL
             ${departamento ? sql`AND e.department_id = ${departamento}` : sql``}
       ORDER BY e.full_name, e.id`),
  );
  // Plantões do mês sem filtro de setor (a cobertura em outro setor aparece na linha da pessoa);
  // com dois no dia, o de menor início (desempate pelo id) — DR135. Com setor, só os das pessoas
  // da grade (XRI101: o PHP lê os do mês inteiro e descarta o resto; o resultado é o mesmo).
  const ids = funcionarios.map((f) => Number(f.id));
  const dasPessoas = (coluna: string) =>
    departamento
      ? ids.length
        ? sql`AND ${sql.raw(coluna)} IN (${sql.join(
            ids.map((i) => sql`${i}`),
            sql`, `,
          )})`
        : sql`AND FALSE`
      : sql``;
  const plantoes = linhas<{
    employee_id: number;
    shift_date: string;
    start_time: string;
    end_time: string;
    status: string;
    color: string | null;
    template_name: string | null;
  }>(
    await db.execute(sql`
      SELECT s.employee_id, s.shift_date, s.start_time, s.end_time, s.status, st.color, st.name AS template_name
        FROM rh_shifts s LEFT JOIN rh_shift_templates st ON s.template_id = st.id
       WHERE s.shift_date BETWEEN ${primeiro} AND ${ultimo} ${dasPessoas('s.employee_id')}
       ORDER BY s.employee_id, s.shift_date, s.start_time, s.id`),
  );
  const porDia = new Map<string, (typeof plantoes)[number]>();
  for (const p of plantoes) {
    const chave = `${Number(p.employee_id)}:${Number(p.shift_date.slice(8, 10))}`;
    if (!porDia.has(chave)) porDia.set(chave, p);
  }
  const ferias = linhas<{ employee_id: number; d0: string | null; d1: string | null }>(
    await db.execute(sql`
      SELECT employee_id, COALESCE(start_date, period_start) AS d0, COALESCE(end_date, period_end) AS d1
        FROM rh_vacations
       WHERE status IN ('aprovada', 'em_gozo', 'concluida')
         AND COALESCE(start_date, period_start) <= ${ultimo} AND COALESCE(end_date, period_end) >= ${primeiro}
         ${dasPessoas('employee_id')}`),
  );
  const feriasPor = new Map<number, [string, string][]>();
  for (const v of ferias) {
    if (!v.d0 || !v.d1) continue;
    const id = Number(v.employee_id);
    feriasPor.set(id, [...(feriasPor.get(id) ?? []), [v.d0, v.d1]]);
  }
  const linhasMensal: RH.LinhaEscalaMensal[] = funcionarios.map((f) => {
    const id = Number(f.id);
    const afIni = f.status === 'afastado' ? f.leave_date || primeiro : null;
    const afFim = f.return_date || null;
    const celulas: RH.CelulaEscalaMensal[] = [];
    const totais = { P: 0, F: 0, A: 0 };
    for (let d = 1; d <= diasNoMes; d++) {
      const data = `${mes}-${String(d).padStart(2, '0')}`;
      const p = porDia.get(`${id}:${d}`);
      if (p) {
        celulas.push({
          tipo: 'P',
          cor: p.color || RH.COR_PADRAO_AGENDA,
          inicio: hhmm(p.start_time),
          fim: hhmm(p.end_time),
          modelo: p.template_name ?? '',
          situacao: p.status,
        });
        totais.P++;
      } else if ((feriasPor.get(id) ?? []).some(([d0, d1]) => data >= d0 && data <= d1)) {
        celulas.push({ tipo: 'F' });
        totais.F++;
      } else if (afIni !== null && data >= afIni && (afFim === null || data <= afFim)) {
        celulas.push({ tipo: 'A' });
        totais.A++;
      } else celulas.push(null);
    }
    return {
      funcionarioId: id,
      funcionario: f.full_name,
      afastado: f.status === 'afastado',
      departamento: f.dept_name,
      celulas,
      totais,
    };
  });
  const mesVizinho = (delta: number) => {
    const t = a * 12 + (m - 1) + delta;
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
  };
  return {
    mes,
    mesPorExtenso: RH.mesPorExtenso(mes),
    diasNoMes,
    mesAnterior: mesVizinho(-1),
    mesSeguinte: mesVizinho(1),
    departamento,
    departamentoNome: deptoNome,
    departamentos: deptos,
    linhas: linhasMensal,
  } satisfies RH.EscalaMensalResposta;
}

// ---------------------------------------------------------------------------
// Rotas
// ---------------------------------------------------------------------------

export const rotasDasEscalas: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;

  // ---------------------------------------------------------------- semana por setor (RHB44)
  app.get(
    '/escalas',
    { config: { perm: 'rh:shifts.view' }, schema: { querystring: RH.FiltroSemanaEscalas } },
    async (req) => {
      const dep = req.query.departamento;
      const inicio = RH.dataRh(req.query.semana) ?? segundaDestaSemana();
      const fim = somarDias(inicio, 6);
      const escalas = dep
        ? linhas<{
            id: number;
            employee_id: number;
            employee_name: string;
            shift_date: string;
            start_time: string;
            end_time: string;
            template_name: string | null;
            color: string | null;
            type: string;
            status: string;
          }>(
            await db.execute(sql`
              SELECT s.id, s.employee_id, e.full_name AS employee_name, s.shift_date, s.start_time, s.end_time,
                     st.name AS template_name, st.color, s.type, s.status
                FROM rh_shifts s JOIN rh_employees e ON s.employee_id = e.id
                LEFT JOIN rh_shift_templates st ON s.template_id = st.id
               WHERE s.department_id = ${dep} AND s.shift_date BETWEEN ${inicio} AND ${fim}
               ORDER BY s.shift_date, s.start_time, s.id`),
          )
        : [];
      const funcionarios = dep
        ? linhas<{ id: number; full_name: string }>(
            await db.execute(sql`
              SELECT id, full_name FROM rh_employees
               WHERE department_id = ${dep} AND status = 'ativo' ORDER BY full_name, id`),
          ).map((f) => ({ id: Number(f.id), rotulo: f.full_name, inativo: false }))
        : [];
      return {
        departamento: dep,
        inicio,
        fim,
        anterior: somarDias(inicio, -7),
        proxima: somarDias(inicio, 7),
        departamentos: await setores(db, dep),
        funcionarios,
        modelos: await modelosAtivos(db),
        escalas: escalas.map((s) => ({
          id: Number(s.id),
          funcionarioId: Number(s.employee_id),
          funcionario: s.employee_name,
          data: s.shift_date,
          inicio: hhmm(s.start_time),
          fim: hhmm(s.end_time),
          modelo: s.template_name,
          cor: s.color,
          tipo: s.type,
          situacao: s.status,
        })),
      } satisfies RH.SemanaEscalasResposta;
    },
  );

  app.get('/escalas/modelos', { config: { perm: 'rh:shifts.view' } }, async () => ({
    modelos: await modelosAtivos(db),
  }));

  app.get(
    '/escalas/mensal',
    { config: { perm: 'rh:shifts.view' }, schema: { querystring: RH.FiltroEscalaMensal } },
    // carga1-02 (revisão 1, XR126): sem setor, a escala lê todos os ativos e
    // afastados com os plantões do mês: entra nas vagas das leituras pesadas.
    async (req, reply) =>
      req.query.departamento
        ? escalaMensal(db, req.query.mes, req.query.departamento)
        : leituraPesadaRh(reply, () => escalaMensal(db, req.query.mes, 0)),
  );

  // ---------------------------------------------------------------- adicionar (RHB45; XR112, DR115)
  app.post(
    '/escalas',
    {
      config: { perm: { todas: ['rh:shifts.view', 'rh:shifts.create'] } },
      schema: { body: RH.EscalaEntrada },
    },
    async (req, reply) => {
      const d = req.body;
      if (!(d.employee_id > 0) || !d.shift_date || d.start_time === '' || d.end_time === '')
        return recusar(reply, B.escalaObrigatorios);
      // fid1-02 (revisão 1): início igual ao fim é o plantão de 24 horas
      // (07:00–07:00, o "Plantonista 24h" do catálogo semeado), que o PHP
      // grava e intervaloDaEscala lê como 24 h; só horário inválido é recusado.
      const ruins = erros(
        !RH.horaDeEscalaValida(d.start_time) || !RH.horaDeEscalaValida(d.end_time)
          ? B.escalaHorarioInvalido
          : null,
        (RH.TIPOS_ESCALA as readonly string[]).includes(d.type) ? null : M.valorInvalido('Tipo'),
        tetoTexto('Observações', d.notes),
      );
      if (ruins.length > 0) return recusar(reply, ruins);
      if (d.department_id > 0) {
        const [dep] = linhas<{ id: number }>(
          await db.execute(sql`SELECT id FROM rh_departments WHERE id = ${d.department_id} LIMIT 1`),
        );
        if (!dep) return recusar(reply, B.escalaSetorInvalido);
      }
      if (d.template_id > 0) {
        const [tpl] = linhas<{ id: number }>(
          await db.execute(sql`SELECT id FROM rh_shift_templates WHERE id = ${d.template_id} LIMIT 1`),
        );
        if (!tpl) return recusar(reply, M.valorInvalido('Template'));
      }
      const f = await lerFuncionario(db, d.employee_id);
      if (
        !f ||
        f.anonimizado ||
        f.status !== 'ativo' ||
        (d.department_id > 0 && f.departamentoId !== d.department_id)
      )
        return recusar(reply, B.escalaFuncionarioForaDoSetor);
      const ctx = autenticado(req);
      let id: number;
      try {
        id = await db.transaction(async (tx) => {
          const t = tx as unknown as Db;
          await lerFuncionario(t, d.employee_id, true);
          if (await temConflito(t, d.employee_id, d.shift_date!, d.start_time, d.end_time))
            throw new RecusaNaTransacao(409, B.escalaConflito);
          const r = await t.execute(sql`
            INSERT INTO rh_shifts (employee_id, department_id, template_id, shift_date, start_time, end_time, type, notes, created_by)
            VALUES (${d.employee_id}, ${d.department_id > 0 ? d.department_id : null},
                    ${d.template_id > 0 ? d.template_id : null}, ${d.shift_date}, ${d.start_time}, ${d.end_time},
                    ${d.type}, ${d.notes === '' ? null : d.notes}, ${ctx.usuario.id})`);
          return idInserido(r);
        });
      } catch (err) {
        return responderRecusa(reply, err) ?? falhou(reply, B.falhaGravacao, req, err);
      }
      await ctx.auditar('create', 'shifts', id, null);
      return sucesso(B.escalaCadastrada, { id, departamento: d.department_id, semana: d.shift_date });
    },
  );

  // ---------------------------------------------------------------- remover (RHB46; XR117)
  app.delete(
    '/escalas/:id',
    { config: { perm: { todas: ['rh:shifts.view', 'rh:shifts.delete'] } }, schema: { params: ParamId } },
    async (req, reply) => {
      const e = await lerEscala(db, req.params.id);
      if (!e) return naoEncontrado(reply, B.escalaNaoEncontrada);
      await db.execute(sql`DELETE FROM rh_shifts WHERE id = ${e.id}`);
      await autenticado(req).auditar('delete', 'shifts', e.id, null);
      return sucesso(B.escalaRemovida, { departamento: e.department_id ?? 0 });
    },
  );

  // ---------------------------------------------------------------- pedir troca (RHB47; XR111)
  app.post(
    '/escalas/:id/troca',
    { config: { perm: 'rh:shifts.view' }, schema: { params: ParamId, body: RH.PedidoTrocaEscalaEntrada } },
    async (req, reply) => {
      const ctx = autenticado(req);
      const r = await pedirTrocaDeEscala(
        db,
        { usuarioId: ctx.usuario.id, podeEditar: await pode(req, 'shifts.edit') },
        req.params.id,
        req.body.swap_employee_id,
        (acao, entidade, id, det) => ctx.auditar(acao, entidade, id, det),
      );
      if (!r.ok) return recusar(reply, r.mensagem, r.status);
      return sucesso(r.mensagem);
    },
  );

  // ---------------------------------------------------------------- aprovar troca (RHB48; XR111)
  app.post(
    '/escalas/:id/troca/aprovar',
    { config: { perm: { todas: ['rh:shifts.view', 'rh:shifts.edit'] } }, schema: { params: ParamId } },
    async (req, reply) => {
      const ctx = autenticado(req);
      try {
        await db.transaction(async (tx) => {
          const t = tx as unknown as Db;
          const e = await lerEscala(t, req.params.id, true);
          if (!e || e.status !== 'troca_pendente') throw new RecusaNaTransacao(422, B.escalaTrocaInvalida);
          const colega = e.swap_with_id ? await lerFuncionario(t, e.swap_with_id, true) : null;
          if (!colega || colega.status !== 'ativo' || colega.anonimizado || colega.id === e.employee_id)
            throw new RecusaNaTransacao(422, B.escalaTrocaColegaInvalido);
          if (await temConflito(t, colega.id, e.shift_date, e.start_time, e.end_time, e.id))
            throw new RecusaNaTransacao(409, B.escalaTrocaConflito);
          await t.execute(
            sql`UPDATE rh_shifts SET employee_id = ${colega.id}, status = 'trocado', swap_with_id = NULL WHERE id = ${e.id}`,
          );
        });
      } catch (err) {
        return responderRecusa(reply, err) ?? falhou(reply, B.falhaGravacao, req, err);
      }
      await ctx.auditar('swap_approved', 'shifts', req.params.id, null);
      return sucesso(B.escalaTrocaAprovada);
    },
  );
};
