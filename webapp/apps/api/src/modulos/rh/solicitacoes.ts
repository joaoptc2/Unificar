/**
 * Solicitações ao RH, parte (d) (docs/porte-rh-parte-d.md RHD22-RHD28;
 * C/RequestController.php, M/EmployeeRequest.php): a lista (todas para quem
 * responde, só as próprias para os demais), o pedido do funcionário pela
 * Minha Área com o aviso aos responsáveis (`avisarResponsaveis`, que o
 * pedido de férias da parte b também usa, DR301/DR128) e a resposta do RH —
 * com férias ligadas, a decisão vai pelo serviço da parte (b)
 * (`decidirFerias`, XR110), depois do mesmo teto da rota de férias (XR125).
 * Rotas sob {BASE_PATH}/api/rh.
 *
 * Divergências: solicitação já decidida não é respondida de novo (409,
 * XR304/PDR305), com a linha travada na transação (duas respostas
 * simultâneas: a segunda dá 409); tipo e status fora da lista dão 422
 * (XR305); tetos com 422 e o campo (XR306). Nada aqui loga assunto, texto,
 * resposta ou nome: só ids.
 */
import { sql, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { RecusaNaTransacao, falhou, idInserido, linhas, recusar, responderRecusa, sucesso } from './comum';
import { decidirFerias, type AvisarResponsaveis } from './ferias';
import { ParamId, funcionarioDoUsuario, lerFuncionario, tetoTexto, usuarioDoFuncionario } from './parteB';
import { avisar, coletar, ouNulo, vazioPhp, type RotulosDosCampos } from './parteD';
import { pode } from './rotasFuncionarios';
import { usuariosComChaveRh } from './vacinas/servico';

const D = RH.MENSAGENS_RH_D;
const APP = RH.MENSAGENS_APP_RH_D;
const L = RH.LINKS_AVISOS_RH_D;
const T = RH.TETOS_SOLICITACAO;

const ROTULOS_NOVA: RotulosDosCampos = {
  tipo: { rotulo: 'Tipo' },
  assunto: { rotulo: 'Assunto', teto: T.assunto },
  corpo: { rotulo: 'Detalhes', teto: T.corpo },
};
const ROTULOS_RESPOSTA: RotulosDosCampos = {
  status: { rotulo: 'Status' },
  resposta: { rotulo: 'Resposta', teto: T.resposta },
};

/**
 * EmployeeRequest::notifyResponders: cada usuário com requests.respond no RH
 * (admins globais inclusive, Core\Perms::usersWith) recebe "Nova
 * solicitação: {assunto}" (U6: título cortado), sem e-mail (o PHP não manda).
 */
export const avisarResponsaveis: AvisarResponsaveis = async (db, _idSolicitacao, nome, assunto) => {
  await avisar(db, await usuariosComChaveRh(db, 'requests.respond'), {
    tipo: 'info',
    titulo: RH.tituloNovaSolicitacao(assunto),
    mensagem: RH.mensagemNovaSolicitacao(nome),
    link: L.solicitacoesPendentes,
  });
};

/** Transições aceitas na resposta (XR304): decidida não volta; em análise só vai a aprovada ou rejeitada. */
export function respostaAceita(atual: string, novo: RH.StatusSolicitacao): boolean {
  if (atual === 'pendente') return true;
  if (atual === 'em_analise') return novo === 'aprovada' || novo === 'rejeitada';
  return false;
}

interface LinhaDaLista {
  id: number;
  employee_id: number;
  type: RH.TipoSolicitacao;
  vacation_id: number | null;
  subject: string;
  body: string | null;
  status: RH.StatusSolicitacao;
  response: string | null;
  responded_at: string | null;
  created_at: string;
  employee_name: string;
  department_name: string | null;
  responded_by_name: string | null;
  vac_start: string | null;
  vac_end: string | null;
  vac_days: number | null;
  vac_sold: number | null;
  vac_pstart: string | null;
  vac_pend: string | null;
  vac_status: string | null;
}

/** RequestController::index: o filtro como veio (fora da lista, nenhuma linha), a ordem e o teto do PHP. */
export async function listarSolicitacoes(
  db: Db,
  f: { status: string; tipo: string; soDoFuncionario: number | null | undefined },
): Promise<RH.LinhaSolicitacao[]> {
  const conds: SQL[] = [];
  // `if ($status)`: o "0" também não filtra.
  if (!vazioPhp(f.status)) conds.push(sql`r.status = ${f.status}`);
  if (!vazioPhp(f.tipo)) conds.push(sql`r.type = ${f.tipo}`);
  // Sem requests.respond: só as do próprio funcionário (sem vínculo, `employee_id = NULL`: nenhuma).
  if (f.soDoFuncionario !== undefined)
    conds.push(f.soDoFuncionario ? sql`r.employee_id = ${f.soDoFuncionario}` : sql`r.employee_id = NULL`);
  const onde = conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``;
  const l = linhas<LinhaDaLista>(
    await db.execute(sql`
      SELECT r.id, r.employee_id, r.type, r.vacation_id, r.subject, r.body, r.status, r.response, r.responded_at,
             r.created_at, e.full_name AS employee_name, d.name AS department_name, u.name AS responded_by_name,
             v.start_date AS vac_start, v.end_date AS vac_end, v.days AS vac_days, v.sold_days AS vac_sold,
             v.period_start AS vac_pstart, v.period_end AS vac_pend, v.status AS vac_status
        FROM rh_requests r
        JOIN rh_employees e ON r.employee_id = e.id
        LEFT JOIN rh_departments d ON d.id = e.department_id
        LEFT JOIN users u ON u.id = r.responded_by
        LEFT JOIN rh_vacations v ON v.id = r.vacation_id
       ${onde}
       ORDER BY FIELD(r.status, 'pendente', 'em_analise', 'aprovada', 'rejeitada'), r.created_at DESC
       LIMIT ${T.lista}`),
  );
  return l.map((r) => ({
    id: Number(r.id),
    tipo: r.type,
    assunto: r.subject,
    corpo: r.body,
    status: r.status,
    resposta: r.response,
    respondidoPor: r.responded_by_name,
    respondidoEm: r.responded_at,
    criadoEm: r.created_at,
    funcionario: { id: Number(r.employee_id), nome: r.employee_name, departamento: r.department_name },
    // V/requests/index.php: a linha das férias só no tipo `ferias` com vacation_id.
    ferias:
      r.type === 'ferias' && r.vacation_id && r.vac_status !== null
        ? {
            inicio: r.vac_start,
            fim: r.vac_end,
            dias: Number(r.vac_days ?? 0),
            vendidos: Number(r.vac_sold ?? 0),
            aquisitivoInicio: r.vac_pstart,
            aquisitivoFim: r.vac_pend,
            status: r.vac_status,
          }
        : null,
  }));
}

/** EmployeeRequest::forEmployee (a aba Solicitações da Minha Área): mais recentes primeiro, sem teto. */
export async function solicitacoesDoFuncionario(
  db: Db,
  funcionarioId: number,
): Promise<RH.LinhaSolicitacaoPortal[]> {
  const l = linhas<{
    id: number;
    type: RH.TipoSolicitacao;
    subject: string;
    status: RH.StatusSolicitacao;
    response: string | null;
    created_at: string;
    responded_by_name: string | null;
    vac_start: string | null;
    vac_end: string | null;
    vac_days: number | null;
    vac_status: string | null;
  }>(
    await db.execute(sql`
      SELECT r.id, r.type, r.subject, r.status, r.response, r.created_at, u.name AS responded_by_name,
             v.start_date AS vac_start, v.end_date AS vac_end, v.days AS vac_days, v.status AS vac_status
        FROM rh_requests r
        LEFT JOIN users u ON u.id = r.responded_by
        LEFT JOIN rh_vacations v ON v.id = r.vacation_id
       WHERE r.employee_id = ${funcionarioId}
       ORDER BY r.created_at DESC`),
  );
  return l.map((r) => ({
    id: Number(r.id),
    tipo: r.type,
    assunto: r.subject,
    status: r.status,
    resposta: r.response,
    respondidoPor: r.responded_by_name,
    criadoEm: r.created_at,
    // V/my/index.php:232: `$r['type'] === 'ferias' && $r['vac_start']`.
    ferias:
      r.type === 'ferias' && r.vac_start
        ? { inicio: r.vac_start, fim: r.vac_end, dias: Number(r.vac_days ?? 0), status: r.vac_status ?? '' }
        : null,
  }));
}

export const rotasDasSolicitacoes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;

  // ---------------------------------------------------------------- lista (RHD23, RHD24)
  app.get(
    '/solicitacoes',
    { config: { perm: 'rh:requests.view' }, schema: { querystring: RH.FiltroSolicitacoes } },
    async (req) => {
      const ctx = autenticado(req);
      const podeResponder = await pode(req, 'requests.respond');
      const itens = await listarSolicitacoes(db, {
        status: req.query.status,
        tipo: req.query.tipo,
        soDoFuncionario: podeResponder ? undefined : await funcionarioDoUsuario(db, ctx.usuario.id),
      });
      return {
        itens,
        podeResponder,
        podeMinhaArea: await pode(req, 'my.view'),
      } satisfies RH.ListaSolicitacoesResposta;
    },
  );

  // ---------------------------------------------------------------- criar (RHD26, RHD27)
  app.post('/solicitacoes', { config: { perm: 'rh:requests.create' } }, async (req, reply) => {
    const ctx = autenticado(req);
    // A ordem do PHP: o vínculo primeiro, depois o assunto.
    const emp = await funcionarioDoUsuario(db, ctx.usuario.id);
    if (!emp) return recusar(reply, D.semVinculoNaAcao);
    const c = coletar(reply, RH.NovaSolicitacaoEntrada, req.body, ROTULOS_NOVA);
    if ('resposta' in c) return c.resposta;
    const e = c.dados;
    let id: number;
    try {
      const r = await db.execute(sql`
        INSERT INTO rh_requests (employee_id, type, subject, body, requested_by, status)
        VALUES (${emp}, ${e.tipo}, ${e.assunto}, ${ouNulo(e.corpo)}, ${ctx.usuario.id}, 'pendente')`);
      id = idInserido(r);
    } catch (err) {
      return falhou(reply, D.falhaGenerica, req, err);
    }
    await ctx.auditar('create', 'requests', id, null);
    const f = await lerFuncionario(db, emp);
    await avisarResponsaveis(db, id, f?.nome ?? 'Funcionário', e.assunto);
    return sucesso(D.solicitacaoEnviada, { id });
  });

  // ---------------------------------------------------------------- responder (RHD28; XR304, XR125)
  app.post(
    '/solicitacoes/:id/resposta',
    { config: { perm: 'rh:requests.respond' }, schema: { params: ParamId } },
    async (req, reply) => {
      const ctx = autenticado(req);
      const c = coletar(reply, RH.RespostaSolicitacaoEntrada, req.body, ROTULOS_RESPOSTA);
      if ('resposta' in c) return c.resposta;
      const { status, resposta } = c.dados;
      // XR125 (porte-rh.md §28.1): o mesmo teto da rota de férias antes de decidir.
      const longa = tetoTexto('Resposta', resposta);
      if (longa) return recusar(reply, longa, 422, ['resposta']);
      const id = req.params.id;
      // As férias ligadas, lidas antes, para travar na ordem da rota de férias (férias → solicitação).
      const [antes] = linhas<{ vacation_id: number | null }>(
        await db.execute(sql`SELECT vacation_id FROM rh_requests WHERE id = ${id} LIMIT 1`),
      );
      if (!antes) return recusar(reply, D.solicitacaoNaoEncontrada, 404);
      try {
        await db.transaction(async (tx) => {
          const t = tx as unknown as Db;
          if (antes.vacation_id)
            await t.execute(
              sql`SELECT id FROM rh_vacations WHERE id = ${antes.vacation_id} LIMIT 1 FOR UPDATE`,
            );
          const [s] = linhas<{
            employee_id: number;
            vacation_id: number | null;
            subject: string;
            requested_by: number | null;
            status: string;
          }>(
            await t.execute(sql`
              SELECT employee_id, vacation_id, subject, requested_by, status
                FROM rh_requests WHERE id = ${id} LIMIT 1 FOR UPDATE`),
          );
          if (!s) throw new RecusaNaTransacao(404, D.solicitacaoNaoEncontrada);
          if (!respostaAceita(s.status, status)) throw new RecusaNaTransacao(409, APP.jaRespondida);
          const gravar = () =>
            t.execute(sql`
              UPDATE rh_requests SET status = ${status}, response = ${ouNulo(resposta)}, responded_by = ${ctx.usuario.id},
                     responded_at = NOW()
               WHERE id = ${id}`);
          if (s.vacation_id && status !== 'em_analise') {
            // Vacation::decide (avisa o funcionário e refaz/tira o bloco da agenda) e depois a solicitação.
            await decidirFerias(t, Number(s.vacation_id), status, ctx.usuario.id, resposta);
            await gravar();
            return;
          }
          await gravar();
          const usuario = s.requested_by
            ? Number(s.requested_by)
            : await usuarioDoFuncionario(t, Number(s.employee_id));
          if (usuario) {
            await avisar(t, [usuario], {
              tipo: status === 'aprovada' ? 'success' : status === 'rejeitada' ? 'warning' : 'info',
              titulo: RH.tituloSolicitacaoRespondida(status, s.subject),
              mensagem: resposta !== '' ? resposta : D.respostaPadraoSolicitacao,
              link: L.minhasSolicitacoes,
            });
          }
        });
      } catch (err) {
        return responderRecusa(reply, err) ?? falhou(reply, D.falhaGenerica, req, err);
      }
      await ctx.auditar('respond', 'requests', id, { new: { status } });
      return sucesso(RH.solicitacaoRespondida(status));
    },
  );
};
