/**
 * Serviços da vacinação do RH (docs/porte-rh.md RHB53–RHB65): leitura do
 * catálogo e dos registros (de um ou de muitos funcionários, numa consulta
 * só, como o PHP), a avaliação pelo motor (./motor.ts), a solicitação de
 * comprovante com o aviso e o e-mail pela fila (VaccineRequest::request e
 * ::notifyEmployee), o fechamento das solicitações resolvidas
 * (closeRequestsIfResolved), o envio do comprovante pelo funcionário (serviço
 * da parte b, tela da parte c; RHB62) e a contagem do painel (DR125).
 *
 * Os textos dos avisos e e-mails são os do PHP (DR120): o nome da vacina, as
 * datas e, para o RH, o nome do funcionário — nada de motivo de dispensa nem
 * resultado de sorologia. Nada daqui loga texto: só ids e contagens.
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { enfileirar } from '../../../nucleo/email/fila';
import { notificar } from '../../../nucleo/notificacoes';
import { Permissoes } from '../../../nucleo/permissoes';
import { formatarDataPhp, idInserido, linhas } from '../comum';
import { escaparHtml } from '../parteB';
import { emailDeVerdade } from '../rotasFuncionarios';
import {
  avaliarFuncionario,
  avaliarVacina,
  calcularDatas,
  intPhp,
  resumir,
  type AvaliacaoMotor,
  type RegistroMotor,
  type VacinaMotor,
} from './motor';

const B = RH.MENSAGENS_RH_B;

export type LinhaVacina = VacinaMotor & {
  id: number;
  name: string;
  category: string;
  applies_to_all: number;
  active: number;
};
export type LinhaRegistro = RegistroMotor & { id: number; employee_id: number; vaccine_id: number };

/**
 * As colunas do catálogo que a API lê (etapa 6b, Deploy): todas as que o
 * motor, a tela e a aba `vaccines` usam — não `sources` nem `created_at`, que
 * nenhuma tela mostra. Lista explícita, e não `SELECT *`, porque o usuário do
 * banco do Node tem SELECT por coluna (deploy/vps/mariadb/webapp-privilegios.txt):
 * com `*`, uma coluna nova na tabela derrubaria a leitura inteira.
 */
const COLUNAS_VACINA = sql.raw(
  'id, `key`, name, category, target, doses_total, schedule, next_dose_days, dose_schedule_days, ' +
    'dose_min_gap_days, dose_min_from_first_days, booster_months, validity_rule, serology, ' +
    'serology_required, applies_to_all, notes, active, sort_order',
);

/**
 * As colunas dos registros de vacina que a API lê: todas menos `created_at` e
 * `updated_at` (pelo mesmo motivo de COLUNAS_VACINA).
 */
const COLUNAS_REGISTRO = sql.raw(
  'id, employee_id, vaccine_id, kind, dose_number, dose_label, applied_at, valid_until, batch, ' +
    'manufacturer, result, reason, file_path, file_original_name, notes, verified, verified_by, ' +
    'submitted_by_employee, alert_notified_at, expired_notified_at, created_by',
);

/** Vaccine::catalog: as ativas (ou todas), por sort_order e nome. */
export async function catalogo(db: Db, soAtivas = true): Promise<LinhaVacina[]> {
  return linhas<LinhaVacina>(
    await db.execute(
      sql`SELECT ${COLUNAS_VACINA} FROM rh_vaccines${soAtivas ? sql` WHERE active = 1` : sql``} ORDER BY sort_order, name`,
    ),
  );
}

export async function lerVacina(db: Db, id: number): Promise<LinhaVacina | null> {
  if (!(id > 0)) return null;
  const [l] = linhas<LinhaVacina>(
    await db.execute(sql`SELECT ${COLUNAS_VACINA} FROM rh_vaccines WHERE id = ${id} LIMIT 1`),
  );
  return l ?? null;
}

/** Vaccine::recordsOfMany: os registros de vários funcionários, agrupados por funcionário e vacina. */
export async function registrosDeVarios(
  db: Db,
  ids: readonly number[],
): Promise<Map<number, Map<number, LinhaRegistro[]>>> {
  const mapa = new Map<number, Map<number, LinhaRegistro[]>>();
  const unicos = [...new Set(ids.filter((x) => x > 0))];
  for (let i = 0; i < unicos.length; i += 1000) {
    const lote = unicos.slice(i, i + 1000);
    const l = linhas<LinhaRegistro>(
      await db.execute(sql`
        SELECT ${COLUNAS_REGISTRO} FROM rh_employee_vaccines
         WHERE employee_id IN (${sql.join(
           lote.map((x) => sql`${x}`),
           sql`, `,
         )})
         ORDER BY applied_at, id`),
    );
    for (const r of l) {
      const e = Number(r.employee_id);
      const v = Number(r.vaccine_id);
      if (!mapa.has(e)) mapa.set(e, new Map());
      const porVacina = mapa.get(e)!;
      porVacina.set(v, [...(porVacina.get(v) ?? []), r]);
    }
  }
  // A ordem dos funcionários do PHP vinha do SELECT; a ordem de cada lista é a do ORDER BY.
  return mapa;
}

/** Vaccine::recordsOf: os registros de um funcionário, por vacina (applied_at, id). */
export async function registrosDe(db: Db, funcionarioId: number): Promise<Map<number, LinhaRegistro[]>> {
  return (await registrosDeVarios(db, [funcionarioId])).get(funcionarioId) ?? new Map();
}

/** Vaccine::evaluateEmployee de um funcionário (catálogo ativo e, se preciso, o inteiro). */
export async function avaliarDoFuncionario(
  db: Db,
  funcionarioId: number,
  hoje: string,
  cat?: { ativo: LinhaVacina[]; inteiro: LinhaVacina[] },
): Promise<Array<[number, AvaliacaoMotor]>> {
  const c = cat ?? { ativo: await catalogo(db), inteiro: await catalogo(db, false) };
  return avaliarFuncionario(c.ativo, c.inteiro, await registrosDe(db, funcionarioId), hoje);
}

/**
 * VaccineRequest::open: a solicitação em aberto (aberta/enviada) do
 * funcionário para a vacina.
 *
 * `travar` (XR132): leitura que trava (`FOR UPDATE`), que no InnoDB lê a
 * última versão gravada, e não a foto da transação. É a reconferência do
 * `abrirSolicitacao` depois de esperar a vez na linha do funcionário: uma
 * leitura comum, numa transação REPEATABLE READ que já tinha lido antes (a
 * da rotina), via a foto antiga e não enxergava o pedido que outra conexão
 * acabara de gravar.
 */
export async function solicitacaoEmAberto(
  db: Db,
  funcionarioId: number,
  vacinaId: number,
  opcoes: { travar?: boolean } = {},
): Promise<{ id: number } | null> {
  const [l] = linhas<{ id: number }>(
    await db.execute(sql`
      SELECT id FROM rh_vaccine_requests
       WHERE employee_id = ${funcionarioId} AND vaccine_id = ${vacinaId} AND status IN ('aberta', 'enviada')
       ORDER BY id DESC LIMIT 1${opcoes.travar ? sql` FOR UPDATE` : sql``}`),
  );
  return l ? { id: Number(l.id) } : null;
}

/**
 * Isolamento das transações que abrem solicitação (XR132): READ COMMITTED.
 * Cada leitura comum vê o que já foi gravado e as leituras que travam não
 * travam os vãos do índice (no REPEATABLE READ, dois pedidos de funcionários
 * vizinhos no índice `idx_rh_vr_emp` podiam se travar um ao outro no INSERT
 * e um deles cair com impasse). A correção não depende disso: a
 * reconferência do `abrirSolicitacao` trava e lê a última versão em qualquer
 * isolamento — isto só tira os vãos e deixa as leituras da rotina frescas.
 */
export const ISOLAMENTO_DA_SOLICITACAO = { isolationLevel: 'read committed' } as const;

/**
 * VaccineRequest::notifyEmployee: o aviso ao usuário vinculado (se houver) e
 * o e-mail pela fila do núcleo para o endereço de verdade (o substituto
 * `@sem-email.local` não recebe); marca `notified_at`. Devolve se enfileirou.
 */
export async function avisarFuncionarioDaSolicitacao(db: Db, id: number): Promise<{ email: boolean }> {
  const [r] = linhas<{
    kind: RH.TipoSolicitacaoVacina;
    due_date: string | null;
    message: string | null;
    vaccine_name: string;
    full_name: string;
    user_id: number | null;
  }>(
    await db.execute(sql`
      SELECT r.kind, r.due_date, r.message, v.name AS vaccine_name, e.full_name, p.user_id
        FROM rh_vaccine_requests r
        JOIN rh_vaccines v ON v.id = r.vaccine_id
        JOIN rh_employees e ON e.id = r.employee_id
        LEFT JOIN rh_user_profile p ON p.employee_id = e.id
       WHERE r.id = ${id}
       LIMIT 1`),
  );
  if (!r) return { email: false };
  const titulo = B.avisoPedidoVacinaTitulo(r.kind, r.vaccine_name);
  const msg =
    'O RH solicita o comprovante de vacinação' +
    (r.due_date ? ` até ${formatarDataPhp(r.due_date)}` : '') +
    '.' +
    (r.message ? ` ${r.message}` : '');
  let email = false;
  if (r.user_id) {
    await notificar(db, {
      destinatarios: [Number(r.user_id)],
      modulo: 'rh',
      tipo: 'warning',
      titulo: [...titulo].length > 190 ? `${[...titulo].slice(0, 189).join('')}…` : titulo,
      mensagem: msg,
      link: 'index.php?m=rh&page=my&tab=vacinas',
    });
    const [u] = linhas<{ email: string | null }>(
      await db.execute(sql`SELECT email FROM users WHERE id = ${Number(r.user_id)} LIMIT 1`),
    );
    const para = emailDeVerdade(u?.email ?? null);
    if (para) {
      const n = await enfileirar(db, {
        para,
        assunto: B.emailPedidoVacinaAssunto(titulo),
        html:
          `<p>${escaparHtml(B.emailPedidoVacinaSaudacao(r.full_name))}</p><p>${escaparHtml(msg)}</p>` +
          `<p>${B.emailPedidoVacinaFecho}</p>`,
        modulo: 'rh',
        refTipo: 'vaccine_request',
        refId: id,
      });
      email = n > 0;
    }
  }
  await db.execute(sql`UPDATE rh_vaccine_requests SET notified_at = NOW() WHERE id = ${id}`);
  return { email };
}

/**
 * VaccineRequest::request: cria a solicitação se não houver uma em aberto e
 * avisa o funcionário; devolve o id (novo ou o já existente) e se é nova.
 *
 * seg1-03 (revisão 1, XR123): a conferência e o INSERT ficam numa transação
 * que trava a linha do funcionário (`SELECT … FOR UPDATE`): pedidos
 * simultâneos para o mesmo funcionário (duplo clique, duas abas, dois
 * usuários, "Pedir a todos" em paralelo, a rotina junto de um pedido manual)
 * esperam a vez e veem a solicitação do primeiro — uma solicitação, um aviso,
 * um e-mail. O PHP conferia e inseria sem trava (PDR124). O aviso sai depois
 * do COMMIT, só para a nova; chamada dentro de outra transação (a rotina), a
 * de cá vira um savepoint e a trava vai até o fim da de fora.
 *
 * Correção das correções (XR132): a reconferência, depois da trava, é uma
 * leitura que trava (`solicitacaoEmAberto(…, { travar: true })`). Com a
 * leitura comum, a chamada de dentro da transação da rotina — que já tinha
 * lido "nenhuma aberta" antes de esperar a trava — reconferia na foto antiga
 * da transação e gravava um segundo pedido em cima do que o "Pedir
 * comprovante" (ou outra conexão) gravara durante a espera. Sozinha, a
 * transação é READ COMMITTED (ISOLAMENTO_DA_SOLICITACAO).
 */
export async function abrirSolicitacao(
  db: Db,
  p: {
    funcionarioId: number;
    vacinaId: number;
    tipo: RH.TipoSolicitacaoVacina;
    por: number | null;
    mensagem: string | null;
    prazo: string | null;
  },
): Promise<{ id: number; nova: boolean; email: boolean }> {
  // Dentro de outra transação (a rotina) vira savepoint e o isolamento é o da de fora.
  const r = await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await t.execute(sql`SELECT id FROM rh_employees WHERE id = ${p.funcionarioId} FOR UPDATE`);
    const ja = await solicitacaoEmAberto(t, p.funcionarioId, p.vacinaId, { travar: true });
    if (ja) return { id: ja.id, nova: false };
    const ins = await t.execute(sql`
      INSERT INTO rh_vaccine_requests (employee_id, vaccine_id, kind, requested_by, due_date, message)
      VALUES (${p.funcionarioId}, ${p.vacinaId}, ${p.tipo}, ${p.por}, ${p.prazo}, ${p.mensagem || null})`);
    return { id: idInserido(ins), nova: true };
  }, ISOLAMENTO_DA_SOLICITACAO);
  if (!r.nova) return { id: r.id, nova: false, email: false };
  const { email } = await avisarFuncionarioDaSolicitacao(db, r.id);
  return { id: r.id, nova: true, email };
}

/**
 * closeRequestsIfResolved: com o registro verificado, se a vacina ficou em
 * dia, não se aplica, não respondedor (fecha tudo) ou incompleta sem
 * comprovante pendente (fecha só a de renovação), conclui as solicitações em
 * aberto da vacina.
 */
export async function fecharSolicitacoesResolvidas(
  db: Db,
  funcionarioId: number,
  vacinaId: number,
  registroId: number,
  por: number | null,
  hoje: string,
): Promise<void> {
  const vacina = await lerVacina(db, vacinaId);
  if (!vacina) return;
  const ev = avaliarVacina(vacina, (await registrosDe(db, funcionarioId)).get(vacinaId) ?? [], hoje);
  if (
    ['em_dia', 'nao_aplica', 'nao_respondedor'].includes(ev.status) ||
    (ev.status === 'incompleta' && ev.unverified === 0)
  ) {
    await db.execute(sql`
      UPDATE rh_vaccine_requests SET status = 'concluida', employee_vaccine_id = COALESCE(employee_vaccine_id, ${registroId}),
             closed_by = ${por}, closed_at = NOW()
       WHERE employee_id = ${funcionarioId} AND vaccine_id = ${vacinaId} AND status IN ('aberta', 'enviada')
             ${ev.status === 'incompleta' ? sql`AND kind = 'renovacao'` : sql``}`);
  }
}

/** hasPriorScheme: o "esquema anterior completo" validado nesta vacina (V13). */
export async function temEsquemaPrevio(db: Db, funcionarioId: number, vacinaId: number): Promise<boolean> {
  const [l] = linhas<{ x: number }>(
    await db.execute(sql`
      SELECT 1 AS x FROM rh_employee_vaccines
       WHERE employee_id = ${funcionarioId} AND vaccine_id = ${vacinaId} AND kind = 'esquema_previo' AND verified = 1
       LIMIT 1`),
  );
  return !!l;
}

/** doseForDates: com o esquema anterior, toda dose nova é reforço (ganha a validade do catálogo). */
export function doseParaDatas(vacina: VacinaMotor, dose: number, previo: boolean): number {
  return previo ? Math.max(dose, intPhp(vacina.doses_total ?? 1)) : dose;
}

/** As doses já registradas do funcionário nesta vacina (a próxima é contagem + 1). */
export async function contarDoses(db: Db, funcionarioId: number, vacinaId: number): Promise<number> {
  const [l] = linhas<{ n: number }>(
    await db.execute(sql`
      SELECT COUNT(*) AS n FROM rh_employee_vaccines
       WHERE employee_id = ${funcionarioId} AND vaccine_id = ${vacinaId} AND kind = 'dose'`),
  );
  return Number(l?.n ?? 0);
}

/** A validade calculada de uma dose (computeDates com doseForDates). */
export async function validadeCalculada(
  db: Db,
  vacina: VacinaMotor,
  funcionarioId: number,
  vacinaId: number,
  dose: number,
  aplicadaEm: string,
): Promise<string | null> {
  const previo = await temEsquemaPrevio(db, funcionarioId, vacinaId);
  return calcularDatas(vacina, doseParaDatas(vacina, dose, previo), aplicadaEm)[0];
}

/**
 * Vaccine::alertCounts (painel da parte c, DR125): quantos funcionários
 * ativos têm alguma vacina vencida, vencendo e pendente/incompleta.
 */
export async function contagemDeVacinasEmAlerta(db: Db, hoje: string) {
  const emps = linhas<{ id: number }>(
    await db.execute(sql`SELECT id FROM rh_employees WHERE status = 'ativo'`),
  ).map((e) => Number(e.id));
  const ativo = await catalogo(db);
  const inteiro = await catalogo(db, false);
  const regs = await registrosDeVarios(db, emps);
  let vencida = 0;
  let vencendo = 0;
  let pendente = 0;
  for (const id of emps) {
    const s = resumir(avaliarFuncionario(ativo, inteiro, regs.get(id) ?? new Map(), hoje));
    if (s.vencida > 0) vencida++;
    if (s.vencendo > 0) vencendo++;
    if (s.pendente > 0 || s.incompleta > 0) pendente++;
  }
  return { vencida, vencendo, pendente, funcionarios: emps.length };
}

/** Core\Perms::usersWith('rh', chave): admins globais ativos e quem tem a chave (negações respeitadas). */
export async function usuariosComChaveRh(db: Db, chave: string): Promise<number[]> {
  return new Permissoes(db).usuariosCom('rh', chave);
}

// ---------------------------------------------------------------------------
// Envio do comprovante pelo funcionário (RHB62; tela da parte c)
// ---------------------------------------------------------------------------

export type ResultadoEnvioComprovante =
  { ok: true; mensagem: string; idRegistro: number } | { ok: false; status: number; mensagem: string };

/**
 * VaccineController::my_submit sem o upload (a rota da parte c grava o
 * arquivo pelo serviço de arquivos e passa o token): dose NÃO verificada,
 * `submitted_by_employee`, a solicitação em aberto vira `enviada` e o RH
 * (vaccines.edit) é avisado.
 */
export async function enviarComprovanteDeVacina(
  db: Db,
  p: {
    funcionarioId: number;
    usuarioId: number;
    entrada: RH.EnvioComprovanteVacinaEntrada;
    arquivo: { token: string; nomeOriginal: string };
    hoje: string;
  },
): Promise<ResultadoEnvioComprovante> {
  const vacina = await lerVacina(db, p.entrada.vaccine_id);
  const aplicada = p.entrada.applied_at;
  if (!vacina || !aplicada || aplicada > p.hoje)
    return { ok: false, status: 422, mensagem: B.vacinaEnvioDataInvalida };
  const vid = Number(vacina.id);
  const dose = (await contarDoses(db, p.funcionarioId, vid)) + 1;
  const validade = await validadeCalculada(db, vacina, p.funcionarioId, vid, dose, aplicada);
  const nota = p.entrada.notes === '' ? null : p.entrada.notes;
  const r = await db.execute(sql`
    INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, applied_at, valid_until, file_path,
                                      file_original_name, notes, verified, submitted_by_employee, created_by)
    VALUES (${p.funcionarioId}, ${vid}, 'dose', ${dose}, ${aplicada}, ${validade}, ${p.arquivo.token},
            ${[...p.arquivo.nomeOriginal].slice(0, 255).join('')}, ${nota}, 0, 1, ${p.usuarioId})`);
  const idRegistro = idInserido(r);
  const aberta = await solicitacaoEmAberto(db, p.funcionarioId, vid);
  if (aberta) {
    await db.execute(sql`
      UPDATE rh_vaccine_requests SET status = 'enviada', employee_vaccine_id = ${idRegistro}, employee_note = ${nota},
             responded_at = NOW()
       WHERE id = ${aberta.id}`);
  }
  const [f] = linhas<{ full_name: string }>(
    await db.execute(sql`SELECT full_name FROM rh_employees WHERE id = ${p.funcionarioId} LIMIT 1`),
  );
  const rh = await usuariosComChaveRh(db, 'vaccines.edit');
  if (rh.length > 0) {
    const titulo = B.avisoComprovanteParaValidarTitulo(String(vacina.name));
    await notificar(db, {
      destinatarios: rh,
      modulo: 'rh',
      tipo: 'info',
      titulo: [...titulo].length > 190 ? `${[...titulo].slice(0, 189).join('')}…` : titulo,
      mensagem: B.avisoComprovanteParaValidarMensagem(f?.full_name ?? 'Funcionário'),
      link: `index.php?m=rh&page=employees&action=show&id=${p.funcionarioId}#tabVacinas`,
    });
  }
  return { ok: true, mensagem: B.vacinaEnvioFeito, idRegistro };
}
