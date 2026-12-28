/**
 * Os passos da parte (b) da rotina do RH (docs/porte-rh.md RHB20–RHB27 e
 * RHB65; §21.4), na ordem do cron do PHP (R/module.php:424-427): aniversários
 * (parte c) → `vencimentos` (cron/check_expirations.php) → `vacinas`
 * (cron/check_vaccines.php) → limpeza (parte a).
 *
 * Vencimentos: aviso uma vez na janela prévia (notified_at) e uma vez vencido
 * (notified_expired_at) a quem tem expirations.edit, com o e-mail PELA FILA
 * do núcleo (o PHP manda síncrono, XR102/DR106; com mail.enabled desligado
 * nada entra na fila); a marca é reservada por linha ANTES de avisar
 * (`UPDATE … WHERE … IS NULL`, XR104/DR107), na mesma transação do aviso e do
 * e-mail — duas rodadas ao mesmo tempo (ou a primeira do app depois do PHP,
 * na virada) não avisam de novo. Conselho regional: um aviso por destinatário
 * × funcionário × janela, sem repetir o que o vencimento `conselho_regional`
 * da mesma data já cobre — já avisado ou com alert_days ≥ 30 (XR103/DR104,
 * revisão 1 fid1-01); o aviso que o PHP gravou na janela
 * (com o link da ficha) também conta, para a virada não avisar em dobro. Títulos cortados como o PHP depois da
 * U6 (caberNoAviso: 189 + "…").
 *
 * Vacinas: as doses vencendo/vencidas avisam o RH (vaccines.edit) e o próprio
 * funcionário uma vez por dose (alert_notified_at/expired_notified_at,
 * reservadas do mesmo jeito) e abrem a renovação automática se não houver
 * solicitação em aberto (com o aviso e o e-mail do VaccineRequest::request).
 *
 * Saída e registro só com ids e contagens (decisão do dono de 23/12/2026,
 * item 2; XR105): nada de nome, título, vacina, e-mail ou mensagem de erro.
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import type { Config } from '../../config';
import { enfileirar } from '../../nucleo/email/fila';
import { notificar } from '../../nucleo/notificacoes';
import { caberNoAviso } from '../manutencao/avisos';
import { afetadas, hoje as hojeSp, linhas } from './comum';
import { dataBrB, emailDeVencimento, emailLigado, marcaDoEmailRh } from './parteB';
import { avaliarFuncionario } from './vacinas/motor';
import {
  abrirSolicitacao,
  catalogo,
  ISOLAMENTO_DA_SOLICITACAO,
  registrosDeVarios,
  solicitacaoEmAberto,
  usuariosComChaveRh,
} from './vacinas/servico';

const B = RH.MENSAGENS_RH_B;

export interface ContextoPasso {
  db: Db;
  config: Config;
  simular: boolean;
  linha: (texto: string) => void;
  /** O "hoje" de São Paulo (os testes fixam). */
  hoje?: string;
}

/** Até 200 ids na linha da saída (o resto vira "+N"). */
export function listaDeIds(ids: readonly number[]): string {
  if (ids.length === 0) return '-';
  const mostrados = ids.slice(0, 200).join(',');
  return ids.length > 200 ? `${mostrados} +${ids.length - 200}` : mostrados;
}

interface Destinatario {
  id: number;
  email: string | null;
}

async function destinatarios(db: Db, chave: string): Promise<Destinatario[]> {
  const ids = await usuariosComChaveRh(db, chave);
  if (ids.length === 0) return [];
  const l = linhas<{ id: number; email: string | null }>(
    await db.execute(
      sql`SELECT id, email FROM users WHERE id IN (${sql.join(
        ids.map((i) => sql`${i}`),
        sql`, `,
      )}) ORDER BY id`,
    ),
  );
  return l.map((u) => ({ id: Number(u.id), email: u.email }));
}

// ---------------------------------------------------------------------------
// Vencimentos (RHB20–RHB27)
// ---------------------------------------------------------------------------

export async function passoVencimentos(
  ctx: ContextoPasso,
): Promise<RH.RelatorioVencimentosRh & { conselhosCobertos: number; idsProximosMarcados: number[] }> {
  const { db } = ctx;
  const dia = ctx.hoje ?? hojeSp();
  const rel = {
    proximos: 0,
    vencidos: 0,
    conselhos: 0,
    conselhosCobertos: 0,
    notificacoes: 0,
    emails: 0,
    ignoradosPorMarca: 0,
    comErro: 0,
    idsMarcados: [] as number[],
    /** Os avisados como próximos nesta rodada (a limpeza não zera a marca deles, XR121). */
    idsProximosMarcados: [] as number[],
  };
  type Venc = { id: number; title: string; expiry_date: string; employee_name: string };
  const proximos = linhas<Venc>(
    await db.execute(sql`
      SELECT ex.id, ex.title, ex.expiry_date, e.full_name AS employee_name
        FROM rh_expirations ex JOIN rh_employees e ON ex.employee_id = e.id
       WHERE e.status = 'ativo'
         AND ex.expiry_date BETWEEN ${dia} AND DATE_ADD(${dia}, INTERVAL ex.alert_days DAY)
         AND ex.notified_at IS NULL
       ORDER BY ex.id`),
  );
  const vencidos = linhas<Venc>(
    await db.execute(sql`
      SELECT ex.id, ex.title, ex.expiry_date, e.full_name AS employee_name
        FROM rh_expirations ex JOIN rh_employees e ON ex.employee_id = e.id
       WHERE e.status = 'ativo' AND ex.expiry_date < ${dia} AND ex.notified_expired_at IS NULL
       ORDER BY ex.id`),
  );
  rel.proximos = proximos.length;
  rel.vencidos = vencidos.length;
  const quem = await destinatarios(db, 'expirations.edit');
  const comEmail = !ctx.simular && (await emailLigado(db, ctx.config));
  const marca = comEmail ? await marcaDoEmailRh(db, ctx.config) : { nome: '', primaria: '' };

  const avisar = async (exp: Venc, vencido: boolean) => {
    const id = Number(exp.id);
    const coluna = vencido ? sql.raw('notified_expired_at') : sql.raw('notified_at');
    const link = `index.php?m=rh&page=expirations&action=edit&id=${id}`;
    const aviso = caberNoAviso(
      vencido
        ? {
            tipo: 'danger',
            titulo: B.avisoVencidoTitulo(exp.title),
            mensagem: B.avisoVencidoMensagem(exp.employee_name, exp.title, exp.expiry_date),
            link,
          }
        : {
            tipo: 'warning',
            titulo: B.avisoVencimentoProximoTitulo(exp.title),
            mensagem: B.avisoVencimentoProximoMensagem(
              exp.employee_name,
              exp.title,
              RH.diasEntre(dia, exp.expiry_date),
              exp.expiry_date,
            ),
            link,
          },
    );
    if (ctx.simular) {
      rel.notificacoes += quem.length;
      return;
    }
    try {
      const r = await db.transaction(async (tx) => {
        const t = tx as unknown as Db;
        // XR104/DR107: só quem reserva a marca avisa (outra rodada, ou o PHP na virada, já marcou).
        const res = await t.execute(
          sql`UPDATE rh_expirations SET ${coluna} = NOW() WHERE id = ${id} AND ${coluna} IS NULL`,
        );
        if (afetadas(res) !== 1) return null;
        let emails = 0;
        if (quem.length > 0) {
          await notificar(t, {
            destinatarios: quem.map((q) => q.id),
            modulo: 'rh',
            tipo: aviso.tipo,
            titulo: aviso.titulo,
            mensagem: aviso.mensagem,
            link: aviso.link,
          });
          if (comEmail) {
            const item = vencido ? B.emailVencimentoItemVencido(exp.title) : exp.title;
            const { assunto, html } = emailDeVencimento(
              marca,
              exp.employee_name,
              item,
              dataBrB(exp.expiry_date),
            );
            for (const q of quem) {
              if (!q.email || q.email.trim() === '') continue;
              const n = await enfileirar(t, {
                para: q.email,
                assunto,
                html,
                modulo: 'rh',
                refTipo: 'expiration',
                refId: id,
              });
              if (n > 0) emails++;
            }
          }
        }
        return { emails };
      });
      if (r === null) {
        rel.ignoradosPorMarca++;
        return;
      }
      rel.notificacoes += quem.length;
      rel.emails += r.emails;
      rel.idsMarcados.push(id);
      if (!vencido) rel.idsProximosMarcados.push(id);
    } catch {
      rel.comErro++;
    }
  };
  for (const exp of proximos) await avisar(exp, false);
  for (const exp of vencidos) await avisar(exp, true);

  // Conselho regional (RHB25; XR103, DR104).
  const conselhos = linhas<{
    id: number;
    full_name: string;
    regional_council: string | null;
    council_number: string | null;
    council_expiry: string;
  }>(
    await db.execute(sql`
      SELECT e.id, e.full_name, e.regional_council, e.council_number, e.council_expiry
        FROM rh_employees e
       WHERE e.status = 'ativo' AND e.council_expiry IS NOT NULL
         AND e.council_expiry BETWEEN ${dia} AND DATE_ADD(${dia}, INTERVAL ${RH.DIAS_AVISO_CONSELHO} DAY)
       ORDER BY e.id`),
  );
  rel.conselhos = conselhos.length;
  for (const c of conselhos) {
    const funcionario = Number(c.id);
    try {
      const venc = linhas<{
        id: number;
        expiry_date: string;
        alert_days: number;
        notified_at: string | null;
      }>(
        await db.execute(sql`
          SELECT id, expiry_date, alert_days, notified_at FROM rh_expirations
           WHERE employee_id = ${funcionario} AND type = 'conselho_regional'
           ORDER BY (expiry_date = ${c.council_expiry}) DESC, expiry_date DESC, id DESC`),
      );
      const mesmaData = venc[0] && venc[0].expiry_date === c.council_expiry ? venc[0] : null;
      // fid1-01 (revisão 1, DR104): o vencimento `conselho_regional` da mesma
      // data só cobre o aviso do conselho se já avisou (notified_at, inclusive
      // nesta rodada) ou se a janela dele começa junto ou antes da do conselho
      // (alert_days ≥ 30). Com alert_days menor e ainda sem aviso, ninguém
      // seria avisado entre 30 dias e alert_days antes: o aviso do conselho
      // sai, com o link do vencimento.
      if (
        mesmaData &&
        (mesmaData.notified_at !== null || Number(mesmaData.alert_days) >= RH.DIAS_AVISO_CONSELHO)
      ) {
        rel.conselhosCobertos++;
        continue;
      }
      const linkFicha = `index.php?m=rh&page=employees&action=show&id=${funcionario}`;
      const link = venc[0]
        ? `index.php?m=rh&page=expirations&action=edit&id=${Number(venc[0].id)}`
        : linkFicha;
      const aviso = caberNoAviso({
        tipo: 'warning',
        titulo: B.avisoConselhoTitulo,
        mensagem: B.avisoConselhoMensagem(
          c.full_name,
          c.regional_council ?? '',
          c.council_number ?? '',
          RH.diasEntre(dia, c.council_expiry),
        ),
        link,
      });
      const inicioJanela = new Date(
        Date.parse(`${c.council_expiry}T00:00:00Z`) - RH.DIAS_AVISO_CONSELHO * 86_400_000,
      )
        .toISOString()
        .slice(0, 10);
      const n = await db.transaction(async (tx) => {
        const t = tx as unknown as Db;
        // Serializa as rodadas por funcionário: a conferência e o aviso ficam juntos.
        await t.execute(sql`SELECT id FROM rh_employees WHERE id = ${funcionario} FOR UPDATE`);
        if (quem.length === 0) return 0;
        // A conferência usa o idx_notif_dedup (user_id, module, title,
        // created_at; migração do D 004, etapa 11, V5): antes dele, só o
        // idx_notif_user servia, e cada conselho lia todas as notificações
        // dos destinatários (porte-rh.md §31.3).
        const ja = new Set(
          linhas<{ user_id: number }>(
            await t.execute(sql`
              SELECT DISTINCT user_id FROM notifications
               WHERE module = 'rh' AND title = ${aviso.titulo} AND link IN (${aviso.link}, ${linkFicha})
                 AND created_at >= ${inicioJanela}
                 AND user_id IN (${sql.join(
                   quem.map((q) => sql`${q.id}`),
                   sql`, `,
                 )})`),
          ).map((x) => Number(x.user_id)),
        );
        const faltam = quem.filter((q) => !ja.has(q.id)).map((q) => q.id);
        if (faltam.length === 0 || ctx.simular) return faltam.length;
        await notificar(t, {
          destinatarios: faltam,
          modulo: 'rh',
          tipo: aviso.tipo,
          titulo: aviso.titulo,
          mensagem: aviso.mensagem,
          link: aviso.link,
        });
        return faltam.length;
      });
      rel.notificacoes += n;
    } catch {
      rel.comErro++;
    }
  }

  const sufixo = ctx.simular ? ' (simulação)' : '';
  ctx.linha(
    `[rh] vencimentos${sufixo}: próximos ${rel.proximos}, vencidos ${rel.vencidos}, conselhos ${rel.conselhos} ` +
      `(cobertos pelo vencimento ${rel.conselhosCobertos}); notificações ${rel.notificacoes}, e-mails ${rel.emails}; ` +
      `já marcados ${rel.ignoradosPorMarca}; com erro ${rel.comErro}`,
  );
  ctx.linha(`[rh] vencimentos marcados (ids): ${listaDeIds(rel.idsMarcados)}`);
  return rel;
}

// ---------------------------------------------------------------------------
// Vacinas (RHB65; DR121)
// ---------------------------------------------------------------------------

export async function passoVacinas(
  ctx: ContextoPasso,
): Promise<RH.RelatorioVacinasRh & { jaAvisados: number }> {
  const inicio = Date.now();
  const { db } = ctx;
  const dia = ctx.hoje ?? hojeSp();
  const rel = {
    avaliados: 0,
    avisos: 0,
    renovacoesAbertas: 0,
    emails: 0,
    ignoradosPorMarca: 0,
    jaAvisados: 0,
    comErro: 0,
    ms: 0,
    idsMarcados: [] as number[],
  };
  const emps = linhas<{ id: number; full_name: string; user_id: number | null }>(
    await db.execute(sql`
      SELECT e.id, e.full_name, p.user_id
        FROM rh_employees e LEFT JOIN rh_user_profile p ON p.employee_id = e.id
       WHERE e.status = 'ativo'
       ORDER BY e.id`),
  );
  const ativo = await catalogo(db);
  const inteiro = await catalogo(db, false);
  const regs = await registrosDeVarios(
    db,
    emps.map((e) => Number(e.id)),
  );
  const rh = await usuariosComChaveRh(db, 'vaccines.edit');
  rel.avaliados = emps.length;
  for (const e of emps) {
    const eid = Number(e.id);
    for (const [vid, x] of avaliarFuncionario(ativo, inteiro, regs.get(eid) ?? new Map(), dia)) {
      if ((x.status !== 'vencendo' && x.status !== 'vencida') || !x.last) continue;
      const dose = x.last;
      const vencida = x.status === 'vencida';
      const coluna = vencida ? 'expired_notified_at' : 'alert_notified_at';
      if (dose[coluna] !== null && dose[coluna] !== undefined && dose[coluna] !== '') {
        rel.jaAvisados++;
        continue;
      }
      const nome = String(x.vaccine.name);
      const valida = x.valid_until && /^\d{4}-\d{2}-\d{2}$/.test(x.valid_until) ? x.valid_until : null;
      const situacao = vencida ? 'vencida' : 'vencendo';
      const titulo = B.avisoRotinaVacinaTitulo(situacao, nome);
      const msgRh = B.avisoRotinaVacinaMensagemRh(e.full_name, nome, situacao, valida, x.note ?? null);
      const msgFunc = B.avisoRotinaVacinaMensagemFuncionario(nome, situacao, valida);
      if (ctx.simular) {
        rel.avisos += rh.length;
        if (!(await solicitacaoEmAberto(db, eid, vid))) rel.renovacoesAbertas++;
        continue;
      }
      try {
        // XR132: READ COMMITTED (ISOLAMENTO_DA_SOLICITACAO): a conferência
        // "já há solicitação aberta?" abaixo lê o que já foi gravado, e o
        // abrirSolicitacao, aqui um savepoint, reconfere com leitura que trava.
        const r = await db.transaction(async (tx) => {
          const t = tx as unknown as Db;
          const res = await t.execute(
            sql`UPDATE rh_employee_vaccines SET ${sql.raw(coluna)} = NOW() WHERE id = ${Number(dose.id)} AND ${sql.raw(coluna)} IS NULL`,
          );
          if (afetadas(res) !== 1) return null;
          if (rh.length > 0) {
            const a = caberNoAviso({
              tipo: vencida ? 'warning' : 'info',
              titulo,
              mensagem: msgRh,
              link: `index.php?m=rh&page=employees&action=show&id=${eid}#tabVacinas`,
            });
            await notificar(t, {
              destinatarios: rh,
              modulo: 'rh',
              tipo: a.tipo,
              titulo: a.titulo,
              mensagem: a.mensagem,
              link: a.link,
            });
          }
          if (e.user_id) {
            const a = caberNoAviso({
              tipo: 'warning',
              titulo,
              mensagem: msgFunc,
              link: 'index.php?m=rh&page=my&tab=vacinas',
            });
            await notificar(t, {
              destinatarios: [Number(e.user_id)],
              modulo: 'rh',
              tipo: a.tipo,
              titulo: a.titulo,
              mensagem: a.mensagem,
              link: a.link,
            });
          }
          let aberta = false;
          let email = false;
          if (!(await solicitacaoEmAberto(t, eid, vid))) {
            const s = await abrirSolicitacao(t, {
              funcionarioId: eid,
              vacinaId: vid,
              tipo: 'renovacao',
              por: null,
              mensagem: B.vacinaRenovacaoAutomatica,
              prazo: valida,
            });
            aberta = s.nova;
            email = s.email;
          }
          return { aberta, email };
        }, ISOLAMENTO_DA_SOLICITACAO);
        if (r === null) {
          rel.ignoradosPorMarca++;
          continue;
        }
        rel.avisos += rh.length;
        if (r.aberta) rel.renovacoesAbertas++;
        if (r.email) rel.emails++;
        rel.idsMarcados.push(Number(dose.id));
      } catch {
        rel.comErro++;
      }
    }
  }
  rel.ms = Date.now() - inicio;
  const sufixo = ctx.simular ? ' (simulação)' : '';
  ctx.linha(
    `[rh] vacinas${sufixo}: avaliados ${rel.avaliados}, avisos ${rel.avisos}, renovações abertas ${rel.renovacoesAbertas}, ` +
      `e-mails ${rel.emails}; já avisados ${rel.jaAvisados}, já marcados ${rel.ignoradosPorMarca}; com erro ${rel.comErro}; ${rel.ms} ms`,
  );
  ctx.linha(`[rh] doses marcadas (ids): ${listaDeIds(rel.idsMarcados)}`);
  return rel;
}
