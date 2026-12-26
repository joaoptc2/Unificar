/**
 * Rotas da vacinação do RH, parte (b) (docs/porte-rh.md RHB53–RHB64;
 * C/VaccineController.php): o painel, as solicitações, a aba Vacinas da
 * ficha, o registro (dose, dispensa, sorologia, esquema anterior), a
 * validação e a recusa do comprovante, a exclusão, os pedidos (um e a todos),
 * o cancelamento e o catálogo (aba `vaccines` da Administração, em /config).
 *
 * Dado de saúde: o resultado da sorologia, o motivo da dispensa e o tipo do
 * registro só saem na aba Vacinas da ficha, para quem tem employees.view E
 * vaccines.view — a mesma porta da ficha do PHP (EmployeeController::show,
 * revisão 1, seg1-01) — e nunca vão para a auditoria (XR115, DR122; o PHP
 * gravava o tipo, PDR119). Divergências: salvar vacina inexistente do
 * catálogo dá 404 (XR118); cancelar ou excluir inexistente dá 404 (XR117);
 * recusar só comprovante pendente (XR122); "Pedir a todos" uma execução por
 * vez, contando só as solicitações novas (XR124); painel com vagas (XR126).
 */
import multipart from '@fastify/multipart';
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { z } from 'zod';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { autenticado } from '../../../contextos/autenticado';
import { PERFIL_RH, apagarSemErro, opcoesDoMultipart } from '../../../nucleo/arquivos';
import {
  apagarArquivoRh,
  desfazerEnvio,
  gravarArquivoRh,
  veioArquivo,
  type ResultadoEnvio,
} from '../arquivos';
import {
  RecusaNaTransacao,
  afetadas,
  esquecerPainel,
  falhou,
  hoje,
  idInserido,
  linhas,
  naoEncontrado,
  recusar,
  sucesso,
} from '../comum';
import { leituraPesadaRh } from '../leiturasPesadas';
import { ParamId, leitorDeFormulario, lerFuncionario } from '../parteB';
import {
  avaliarFuncionario,
  calcularDatas,
  intPhp,
  paraTela,
  resumir,
  stringPhp,
  type AvaliacaoMotor,
  type RegistroMotor,
} from './motor';
import {
  abrirSolicitacao,
  avaliarDoFuncionario,
  catalogo,
  contarDoses,
  doseParaDatas,
  fecharSolicitacoesResolvidas,
  lerVacina,
  registrosDeVarios,
  solicitacaoEmAberto,
  temEsquemaPrevio,
} from './servico';

const M = RH.MENSAGENS_RH;
const B = RH.MENSAGENS_RH_B;
const L = RH.LIMITES_PARTE_B;

/** A subpasta privada dos comprovantes (Upload::handle('file', 'vaccines')). */
export const SUBPASTA_VACINAS = 'vaccines';

/** A chave gerada do catálogo: iconv ASCII//TRANSLIT, minúsculas, [^a-z0-9]+ → _, 36 caracteres. */
export function chaveDaVacina(nome: string): string {
  const especiais: Record<string, string> = {
    ß: 'ss',
    æ: 'ae',
    Æ: 'AE',
    œ: 'oe',
    Œ: 'OE',
    ø: 'o',
    Ø: 'O',
    ł: 'l',
    Ł: 'L',
    đ: 'd',
    Đ: 'D',
    þ: 'th',
    Þ: 'TH',
  };
  const ascii = [...nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '')]
    .map((c) => (c.charCodeAt(0) < 128 ? c : (especiais[c] ?? '?')))
    .join('');
  const base = (ascii !== '' ? ascii : nome)
    .replace(/[A-Z]/g, (c) => c.toLowerCase())
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return [...(base || 'vacina')].slice(0, 36).join('');
}

/** Data de calendário AAAA-MM-DD (o que a tela formata), senão null. */
function dataOuNulo(v: unknown): string | null {
  const t = stringPhp(v);
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
}

/**
 * A avaliação da aba Vacinas da ficha (V/employees/_vaccines_tab.php): a do
 * painel (paraTela) mais o que a view lê de `$x` e do catálogo — a sorologia
 * que conta, as doses fora do intervalo mínimo (V10) e a última dose
 * aplicada, mesmo a que não conta (o "Última" da view).
 */
export function paraFicha(id: number, a: AvaliacaoMotor): RH.AvaliacaoVacinaDaFicha {
  const invalidas = a.invalid_doses ?? [];
  let ultima: RegistroMotor | null = a.last;
  let naoConta = false;
  for (const inv of invalidas) {
    if (!ultima || stringPhp(inv.applied_at) > stringPhp(ultima.applied_at)) {
      ultima = inv;
      naoConta = true;
    }
  }
  const lote = ultima ? stringPhp(ultima.batch) : '';
  const reforco = intPhp(a.vaccine.booster_months);
  return {
    ...paraTela(id, a),
    esquema: stringPhp(a.vaccine.schedule) || null,
    reforcoMeses: reforco > 0 ? reforco : null,
    sorologiaNoCatalogo: stringPhp(a.vaccine.serology).trim() !== '',
    sorologia: a.serology
      ? {
          aplicadaEm: dataOuNulo(a.serology.applied_at),
          reagente: stringPhp(a.serology.result).toLowerCase() === 'reagente',
        }
      : null,
    sorologiaPendenteMarcada: 'serology_due' in a,
    idsNaoContam: invalidas.map((d) => intPhp(d.id)).filter((x) => x > 0),
    ultimaAplicada: ultima
      ? { id: intPhp(ultima.id), aplicadaEm: dataOuNulo(ultima.applied_at), lote: lote || null, naoConta }
      : null,
  };
}

export const rotasDasVacinas: FastifyPluginAsyncZod = async (app) => {
  const { config, redis } = app.deps;
  const { db } = app.deps.banco;
  const ler = leitorDeFormulario(config);
  await app.register(multipart, opcoesDoMultipart(PERFIL_RH, { quantos: 16, bytesPorCampo: 128 * 1024 }));

  // ---------------------------------------------------------------- painel (RHB53)
  app.get(
    '/vacinas',
    { config: { perm: 'rh:vaccines.view' }, schema: { querystring: RH.FiltroPainelVacinas } },
    // carga1-02 (revisão 1, XR126): o painel lê todos os ativos e registros;
    // sem limite de simultâneos, ~25 painéis com 9 000 ativos esgotavam o heap
    // e derrubavam o processo de todos os módulos.
    async (req, reply) => leituraPesadaRh(reply, () => painelDeVacinas(req.query)),
  );

  async function painelDeVacinas(f: z.infer<typeof RH.FiltroPainelVacinas>) {
    const dia = hoje();
    const emps = linhas<{ id: number; full_name: string; department_name: string | null }>(
      await db.execute(sql`
          SELECT e.id, e.full_name, d.name AS department_name
            FROM rh_employees e LEFT JOIN rh_departments d ON d.id = e.department_id
           WHERE e.status = 'ativo'${f.departamento ? sql` AND e.department_id = ${f.departamento}` : sql``}
           ORDER BY e.full_name, e.id`),
    );
    const ativo = await catalogo(db);
    const inteiro = await catalogo(db, false);
    const regs = await registrosDeVarios(
      db,
      emps.map((e) => Number(e.id)),
    );
    const colunas = ativo.filter((v) => Number(v.applies_to_all) === 1);
    const totais = Object.fromEntries(RH.SITUACOES_VACINA.map((s) => [s, 0])) as Record<
      RH.SituacaoVacina,
      number
    >;
    const linhasPainel: z.infer<typeof RH.LinhaPainelVacinas>[] = [];
    for (const e of emps) {
      const id = Number(e.id);
      const ev = avaliarFuncionario(ativo, inteiro, regs.get(id) ?? new Map(), dia);
      const resumo = resumir(ev);
      for (const s of RH.SITUACOES_VACINA) totais[s] += resumo[s];
      const daVacina = f.vacina ? ev.find(([vid]) => vid === f.vacina) : undefined;
      if (daVacina) {
        if (f.status !== '' && daVacina[1].status !== f.status) continue;
      } else if (f.status !== '' && resumo[f.status] === 0) continue;
      const porId = new Map(ev);
      linhasPainel.push({
        funcionarioId: id,
        funcionario: e.full_name,
        departamento: e.department_name,
        celulas: colunas.map((v) => {
          const a = porId.get(Number(v.id))!;
          return {
            situacao: a.status,
            doses: a.doses,
            dosesTotal: a.doses_total,
            validade: a.valid_until && /^\d{4}-\d{2}-\d{2}$/.test(a.valid_until) ? a.valid_until : null,
            naoVerificados: a.unverified,
          };
        }),
        outras: ev.filter(([, a]) => Number(a.vaccine.applies_to_all) !== 1 && a.status !== 'nao_aplica')
          .length,
      });
    }
    const [pv] = linhas<{ n: number }>(
      await db.execute(sql`SELECT COUNT(*) AS n FROM rh_vaccine_requests WHERE status = 'enviada'`),
    );
    const deptos = linhas<{ id: number; name: string }>(
      await db.execute(sql`SELECT id, name FROM rh_departments WHERE active = 1 ORDER BY name, id`),
    );
    return {
      colunas: colunas.map((v) => ({ id: Number(v.id), nome: v.name })),
      linhas: linhasPainel,
      totais,
      paraValidar: Number(pv?.n ?? 0),
      vacinas: ativo.map((v) => ({ id: Number(v.id), rotulo: v.name, inativo: false })),
      departamentos: deptos.map((d) => ({ id: Number(d.id), rotulo: d.name, inativo: false })),
    } satisfies RH.PainelVacinasResposta;
  }

  // ---------------------------------------------------------------- solicitações (RHB54)
  app.get(
    '/vacinas/solicitacoes',
    { config: { perm: 'rh:vaccines.view' }, schema: { querystring: RH.FiltroSolicitacoesVacina } },
    async (req) => {
      const st = req.query.status;
      const l = linhas<{
        id: number;
        employee_id: number;
        employee_name: string;
        department_name: string | null;
        vaccine_name: string;
        kind: RH.TipoSolicitacaoVacina;
        requested_by: number | null;
        due_date: string | null;
        status: RH.StatusSolicitacaoVacina;
        created_at: string;
      }>(
        await db.execute(sql`
          SELECT r.id, r.employee_id, e.full_name AS employee_name, d.name AS department_name, v.name AS vaccine_name,
                 r.kind, r.requested_by, r.due_date, r.status, r.created_at
            FROM rh_vaccine_requests r
            JOIN rh_vaccines v ON v.id = r.vaccine_id
            JOIN rh_employees e ON e.id = r.employee_id
            LEFT JOIN rh_departments d ON d.id = e.department_id
           ${st !== '' ? sql`WHERE r.status = ${st}` : sql``}
           ORDER BY FIELD(r.status, 'enviada', 'aberta', 'concluida', 'cancelada'), r.created_at DESC, r.id DESC
           LIMIT ${L.solicitacoesVacina + 1}`),
      );
      return {
        cortado: l.length > L.solicitacoesVacina,
        itens: l.slice(0, L.solicitacoesVacina).map((r) => ({
          id: Number(r.id),
          funcionarioId: Number(r.employee_id),
          funcionario: r.employee_name,
          departamento: r.department_name,
          vacina: r.vaccine_name,
          tipo: r.kind,
          automatica: r.requested_by === null,
          prazo: r.due_date,
          status: r.status,
          abertaEm: r.created_at,
        })),
      };
    },
  );

  // ---------------------------------------------------------------- aba Vacinas da ficha (RHB64)
  // seg1-01 (revisão 1): a porta da ficha do PHP (employees.view, :259) mais a
  // da aba (vaccines.view, :321-322). Só com vaccines.view, a sorologia, o
  // motivo da dispensa e as observações não saem (o painel e as solicitações
  // do PHP, abertos só com vaccines.view, não mostram esses campos).
  app.get(
    '/funcionarios/:id/vacinas',
    { config: { perm: { todas: ['rh:employees.view', 'rh:vaccines.view'] } }, schema: { params: ParamId } },
    async (req, reply) => {
      const f = await lerFuncionario(db, req.params.id);
      if (!f) return naoEncontrado(reply, M.funcionarioNaoEncontrado);
      const ev = await avaliarDoFuncionario(db, f.id, hoje());
      const registros = linhas<{
        id: number;
        vaccine_id: number;
        vaccine_name: string;
        kind: RH.TipoRegistroVacina;
        dose_number: number | null;
        dose_label: string | null;
        applied_at: string | null;
        valid_until: string | null;
        batch: string | null;
        manufacturer: string | null;
        result: string | null;
        reason: string | null;
        tem: number;
        notes: string | null;
        verified: number;
        submitted_by_employee: number;
        created_by_name: string | null;
      }>(
        await db.execute(sql`
          SELECT r.id, r.vaccine_id, v.name AS vaccine_name, r.kind, r.dose_number, r.dose_label, r.applied_at,
                 r.valid_until, r.batch, r.manufacturer, r.result, r.reason,
                 (r.file_path IS NOT NULL AND r.file_path <> '') AS tem, r.notes, r.verified,
                 r.submitted_by_employee, u.name AS created_by_name
            FROM rh_employee_vaccines r
            JOIN rh_vaccines v ON v.id = r.vaccine_id
            LEFT JOIN users u ON u.id = r.created_by
           WHERE r.employee_id = ${f.id}
           ORDER BY r.applied_at, r.id`),
      );
      const solicitacoes = linhas<{
        id: number;
        vaccine_id: number;
        vaccine_name: string;
        kind: string;
        due_date: string | null;
        status: string;
        created_at: string;
        requested_by_name: string | null;
        requested_by: number | null;
      }>(
        await db.execute(sql`
          SELECT r.id, r.vaccine_id, v.name AS vaccine_name, r.kind, r.due_date, r.status, r.created_at,
                 u.name AS requested_by_name, r.requested_by
            FROM rh_vaccine_requests r
            JOIN rh_vaccines v ON v.id = r.vaccine_id
            LEFT JOIN users u ON u.id = r.requested_by
           WHERE r.employee_id = ${f.id}
           ORDER BY FIELD(r.status, 'enviada', 'aberta', 'concluida', 'cancelada'), r.created_at DESC, r.id DESC`),
      );
      return {
        funcionarioId: f.id,
        avaliacoes: ev.map(([id, a]) => paraFicha(id, a)),
        registros: registros.map((r) => ({
          id: Number(r.id),
          vacinaId: Number(r.vaccine_id),
          vacina: r.vaccine_name,
          tipo: r.kind,
          dose: r.dose_number === null ? null : Number(r.dose_number),
          rotuloDose: r.dose_label,
          aplicadaEm: r.applied_at,
          validade: r.valid_until,
          lote: r.batch,
          fabricante: r.manufacturer,
          resultado: r.result,
          motivo: r.reason,
          temArquivo: Number(r.tem) === 1,
          observacoes: r.notes,
          verificado: Number(r.verified) === 1,
          enviadoPeloFuncionario: Number(r.submitted_by_employee) === 1,
          criadoPor: r.created_by_name,
        })),
        solicitacoes: solicitacoes.map((s) => ({
          id: Number(s.id),
          vacinaId: Number(s.vaccine_id),
          vacina: s.vaccine_name,
          tipo: s.kind as RH.TipoSolicitacaoVacina,
          prazo: s.due_date,
          status: s.status as RH.StatusSolicitacaoVacina,
          abertaEm: s.created_at,
          pedidoPor: s.requested_by_name,
          automatica: s.requested_by === null,
        })),
      } satisfies RH.FichaVacinasResposta;
    },
  );

  // ---------------------------------------------------------------- registrar (RHB56; XR115)
  app.post('/vacinas/registros', { config: { perm: 'rh:vaccines.edit' } }, async (req, reply) => {
    const lido = await ler(req, reply, RH.RegistroVacinaEntrada, 'file', SUBPASTA_VACINAS);
    if ('resposta' in lido) return lido.resposta;
    const { dados: d, form } = lido;
    const descartar = () => apagarSemErro(form.arquivo?.temporario);
    const vacina = await lerVacina(db, d.vaccine_id);
    const func = d.employee_id > 0 ? await lerFuncionario(db, d.employee_id) : null;
    if (!func || !vacina) {
      await descartar();
      return recusar(reply, B.vacinaOuFuncionarioInvalido);
    }
    if (func.anonimizado) {
      await descartar();
      return recusar(reply, M.anonimizadoNaoEdita, 409);
    }
    const vid = Number(vacina.id);
    const tipo = d.kind;
    const aplicada = tipo === 'esquema_previo' ? null : d.applied_at;
    const recusa = (msg: string) => descartar().then(() => recusar(reply, msg));
    if (!['dispensa', 'esquema_previo'].includes(tipo) && !aplicada) return recusa(B.vacinaInformeData);
    if (tipo === 'sorologia' && !(RH.RESULTADOS_SOROLOGIA as readonly string[]).includes(d.result))
      return recusa(B.vacinaInformeResultado);
    if (tipo === 'sorologia' && stringPhp(vacina.serology).trim() === '')
      return recusa(B.vacinaSorologiaSemAssociacao);
    if (tipo === 'esquema_previo' && (await temEsquemaPrevio(db, func.id, vid)))
      return recusa(B.vacinaEsquemaPrevioRepetido);
    let dose = d.dose_number;
    if (tipo === 'dose' && dose === 0) dose = (await contarDoses(db, func.id, vid)) + 1;
    const previo = tipo === 'dose' && (await temEsquemaPrevio(db, func.id, vid));
    let validade =
      tipo === 'dose' ? calcularDatas(vacina, doseParaDatas(vacina, dose, previo), aplicada ?? '')[0] : null;
    if (tipo !== 'esquema_previo' && d.valid_until) validade = d.valid_until;
    let env: ResultadoEnvio | null = null;
    if (veioArquivo(form)) {
      env = await gravarArquivoRh(config, form, SUBPASTA_VACINAS);
      if (!env.ok) return recusar(reply, B.vacinaComprovanteRecusado(env.erro), 422, ['file']);
    }
    const ctx = autenticado(req);
    const motivo =
      tipo === 'dispensa'
        ? d.reason || B.vacinaMotivoDispensaPadrao
        : tipo === 'esquema_previo'
          ? d.reason || RH.ROTULO_ESQUEMA_PREVIO
          : null;
    let id: number;
    try {
      const r = await db.execute(sql`
        INSERT INTO rh_employee_vaccines (employee_id, vaccine_id, kind, dose_number, dose_label, applied_at, valid_until,
                batch, manufacturer, result, reason, file_path, file_original_name, notes, verified, verified_by, created_by)
        VALUES (${func.id}, ${vid}, ${tipo}, ${tipo === 'dose' ? dose : null}, ${d.dose_label || (previo ? 'Reforço' : null)},
                ${aplicada}, ${validade}, ${d.batch || null}, ${d.manufacturer || null},
                ${tipo === 'sorologia' ? d.result : null}, ${motivo},
                ${env?.ok ? env.token : null}, ${env?.ok ? [...env.nomeOriginal].slice(0, 255).join('') : null},
                ${d.notes || null}, 1, ${ctx.usuario.id}, ${ctx.usuario.id})`);
      id = idInserido(r);
    } catch (e) {
      await desfazerEnvio(env);
      return falhou(reply, B.falhaGravacao, req, e);
    }
    // XR115: sem o tipo do registro (dispensa/sorologia é dado de saúde; o PHP o gravava, PDR119).
    // AuditLog::log do PHP põe o dado em details.new; sem o `kind` (XR115).
    await ctx.auditar('create', 'employee_vaccines', id, { new: { employee_id: func.id, vaccine_id: vid } });
    await fecharSolicitacoesResolvidas(db, func.id, vid, id, ctx.usuario.id, hoje());
    await esquecerPainel(redis, req);
    return sucesso(B.vacinaRegistroSalvo, { id });
  });

  // ---------------------------------------------------------------- validar / recusar (RHB57)
  app.post(
    '/vacinas/registros/:id/validacao',
    {
      config: { perm: 'rh:vaccines.edit' },
      schema: { params: ParamId, body: RH.ValidacaoComprovanteEntrada },
    },
    async (req, reply) => {
      const [r] = linhas<{
        id: number;
        employee_id: number;
        vaccine_id: number;
        applied_at: string | null;
        dose_number: number | null;
        file_path: string | null;
        verified: number;
      }>(
        await db.execute(sql`
          SELECT id, employee_id, vaccine_id, applied_at, dose_number, file_path, verified
            FROM rh_employee_vaccines WHERE id = ${req.params.id} LIMIT 1`),
      );
      if (!r) return naoEncontrado(reply, B.vacinaRegistroNaoEncontrado);
      const ctx = autenticado(req);
      const d = req.body;
      if (d.reject) {
        // seg1-02 (revisão 1, XR122): recusar apaga só o comprovante ainda não
        // validado. O PHP apagava qualquer registro com vaccines.edit (PDR123):
        // dose, dispensa ou sorologia validada sumia sem vaccines.delete. A
        // conferência vai de novo no DELETE, para a validação concorrente.
        if (Number(r.verified) !== 0) return recusar(reply, B.vacinaRecusaSoPendente, 409);
        // Revisão 1 (XR131): a solicitação volta a "aberta" ANTES do DELETE. A
        // FK fk_rh_vr_ev é ON DELETE SET NULL: o PHP apagava primeiro e o
        // UPDATE por employee_vaccine_id não achava mais nada — a solicitação
        // ficava "enviada", sem comprovante, apesar do aviso (PDR130).
        const apagou = await db
          .transaction(async (tx) => {
            const t = tx as unknown as Db;
            await t.execute(
              sql`UPDATE rh_vaccine_requests SET status = 'aberta', employee_vaccine_id = NULL WHERE employee_vaccine_id = ${r.id}`,
            );
            const res = await t.execute(
              sql`DELETE FROM rh_employee_vaccines WHERE id = ${r.id} AND verified = 0`,
            );
            // Validado entre a leitura e aqui: desfaz o UPDATE.
            if (afetadas(res) !== 1) throw new RecusaNaTransacao(409, B.vacinaRecusaSoPendente);
            return true;
          })
          .catch((e: unknown) => {
            if (e instanceof RecusaNaTransacao) return false;
            throw e;
          });
        if (!apagou) return recusar(reply, B.vacinaRecusaSoPendente, 409);
        if (r.file_path) await apagarArquivoRh(config, r.file_path);
        await ctx.auditar('reject', 'employee_vaccines', Number(r.id), null);
        return sucesso(B.vacinaComprovanteDevolvido);
      }
      const vacina = await lerVacina(db, Number(r.vaccine_id));
      const aplicada = d.applied_at ?? r.applied_at;
      const dose = Math.max(1, d.dose_number || Number(r.dose_number || 1));
      const previo = await temEsquemaPrevio(db, Number(r.employee_id), Number(r.vaccine_id));
      let validade = vacina
        ? calcularDatas(vacina, doseParaDatas(vacina, dose, previo), aplicada ?? '')[0]
        : null;
      if (d.valid_until) validade = d.valid_until;
      const validou = await db.execute(sql`
        UPDATE rh_employee_vaccines SET applied_at = ${aplicada}, dose_number = ${dose}, valid_until = ${validade},
               verified = 1, verified_by = ${ctx.usuario.id}
         WHERE id = ${r.id}`);
      // Conferência final (XR134): recusado ou excluído entre a leitura e o
      // UPDATE, nada foi validado — 404, sem auditar nem fechar solicitação. O
      // PHP respondia "Comprovante validado." sobre a linha apagada (PDR132).
      if (afetadas(validou) !== 1) return naoEncontrado(reply, B.vacinaRegistroNaoEncontrado);
      await ctx.auditar('verify', 'employee_vaccines', Number(r.id), null);
      await fecharSolicitacoesResolvidas(
        db,
        Number(r.employee_id),
        Number(r.vaccine_id),
        Number(r.id),
        ctx.usuario.id,
        hoje(),
      );
      await esquecerPainel(redis, req);
      return sucesso(B.vacinaComprovanteValidado);
    },
  );

  // ---------------------------------------------------------------- excluir registro (RHB58)
  app.delete(
    '/vacinas/registros/:id',
    { config: { perm: 'rh:vaccines.delete' }, schema: { params: ParamId } },
    async (req, reply) => {
      const [r] = linhas<{ id: number; file_path: string | null }>(
        await db.execute(
          sql`SELECT id, file_path FROM rh_employee_vaccines WHERE id = ${req.params.id} LIMIT 1`,
        ),
      );
      if (!r) return naoEncontrado(reply, B.vacinaRegistroNaoEncontrado);
      await db.execute(sql`DELETE FROM rh_employee_vaccines WHERE id = ${r.id}`);
      if (r.file_path) await apagarArquivoRh(config, r.file_path);
      await autenticado(req).auditar('delete', 'employee_vaccines', Number(r.id), null);
      await esquecerPainel(redis, req);
      return sucesso(B.vacinaRegistroExcluido);
    },
  );

  // ---------------------------------------------------------------- pedir comprovante (RHB59)
  app.post(
    '/vacinas/solicitacoes',
    { config: { perm: 'rh:vaccines.edit' }, schema: { body: RH.SolicitacaoVacinaEntrada } },
    async (req, reply) => {
      const d = req.body;
      const vacina = await lerVacina(db, d.vaccine_id);
      const func = d.employee_id > 0 ? await lerFuncionario(db, d.employee_id) : null;
      if (!func || !vacina) return recusar(reply, B.vacinaOuFuncionarioInvalido);
      if (func.anonimizado) return recusar(reply, M.anonimizadoNaoEdita, 409);
      const ctx = autenticado(req);
      const r = await abrirSolicitacao(db, {
        funcionarioId: func.id,
        vacinaId: Number(vacina.id),
        tipo: d.kind,
        por: ctx.usuario.id,
        mensagem: d.message,
        prazo: d.due_date,
      });
      await ctx.auditar('request', 'vaccine_requests', r.id, null);
      return sucesso(B.vacinaSolicitacaoEnviada, { id: r.id });
    },
  );

  // ---------------------------------------------------------------- pedir a todos (RHB60)
  app.post(
    '/vacinas/solicitacoes/lote',
    { config: { perm: 'rh:vaccines.edit' }, schema: { body: RH.SolicitarTodasVacinasEntrada } },
    async (req, reply) => {
      const d = req.body;
      const ctx = autenticado(req);
      // carga1-01 (revisão 1, XR124): uma execução por vez no banco (outra aba,
      // outra pessoa ou o novo clique depois do "tente de novo" recebe 409 em
      // vez de disputar os mesmos pares). Cada solicitação ainda é atômica
      // (abrirSolicitacao, XR123): a rotina e o pedido manual não duplicam.
      const conexao = await req.server.deps.banco.pool.getConnection();
      const nomeTrava = "CONCAT('unificar.rh_vacinas_lote.', MD5(DATABASE()))";
      try {
        const [l] = await conexao.query(`SELECT GET_LOCK(${nomeTrava}, 0) AS ok`);
        if (Number((l as { ok: number | null }[])[0]?.ok) !== 1) {
          return recusar(reply, B.vacinaLoteEmAndamento, 409);
        }
        const ids = d.employee_id
          ? [d.employee_id]
          : linhas<{ id: number }>(
              await db.execute(sql`SELECT id FROM rh_employees WHERE status = 'ativo'`),
            ).map((e) => Number(e.id));
        const ativo = await catalogo(db);
        const inteiro = await catalogo(db, false);
        const regs = await registrosDeVarios(db, ids);
        const dia = hoje();
        let n = 0;
        try {
          for (const eid of ids) {
            for (const [vid, e] of avaliarFuncionario(ativo, inteiro, regs.get(eid) ?? new Map(), dia)) {
              const venc = e.status === 'vencida' || e.status === 'vencendo';
              const alvo =
                venc || (d.include_pending && (e.status === 'pendente' || e.status === 'incompleta'));
              if (!alvo || (await solicitacaoEmAberto(db, eid, vid))) continue;
              const s = await abrirSolicitacao(db, {
                funcionarioId: eid,
                vacinaId: vid,
                tipo: venc ? 'renovacao' : 'pendente',
                por: ctx.usuario.id,
                mensagem: null,
                prazo: e.valid_until && /^\d{4}-\d{2}-\d{2}$/.test(e.valid_until) ? e.valid_until : null,
              });
              // Só as novas (o PHP contava também a aberta por outro no meio, `$n++`).
              if (s.nova) n++;
            }
          }
        } finally {
          await ctx.auditar('request_all', 'vaccine_requests', null, {
            new: { count: n, employee_id: d.employee_id },
          });
        }
        return sucesso(B.vacinaSolicitacoesEnviadas(n), { quantas: n });
      } finally {
        try {
          await conexao.query(`SELECT RELEASE_LOCK(${nomeTrava})`);
        } catch {
          // conexão perdida: o banco solta a trava junto com a conexão
        }
        conexao.release();
      }
    },
  );

  // ---------------------------------------------------------------- cancelar (RHB61; XR117)
  app.post(
    '/vacinas/solicitacoes/:id/cancelar',
    { config: { perm: 'rh:vaccines.edit' }, schema: { params: ParamId } },
    async (req, reply) => {
      const [s] = linhas<{ id: number }>(
        await db.execute(sql`SELECT id FROM rh_vaccine_requests WHERE id = ${req.params.id} LIMIT 1`),
      );
      if (!s) return naoEncontrado(reply, B.vacinaSolicitacaoNaoEncontrada);
      const ctx = autenticado(req);
      await db.execute(sql`
        UPDATE rh_vaccine_requests SET status = 'cancelada', closed_by = ${ctx.usuario.id}, closed_at = NOW()
         WHERE id = ${s.id} AND status IN ('aberta', 'enviada')`);
      await ctx.auditar('cancel', 'vaccine_requests', Number(s.id), null);
      return sucesso(B.vacinaSolicitacaoCancelada);
    },
  );
};

// ---------------------------------------------------------------------------
// Catálogo (aba vaccines da Administração; RHB3, RHB63; XR118)
// ---------------------------------------------------------------------------

/** Os campos do catálogo como o PHP os grava (catalog_save), ou a recusa. */
function dadosDoCatalogo(d: RH.VacinaCatalogoEntrada): { erro: string } | { dados: Record<string, unknown> } {
  if (d.name === '') return { erro: B.catalogoInformeNome };
  for (const campo of ['dose_schedule_days', 'dose_min_gap_days', 'dose_min_from_first_days'] as const) {
    if (d[campo] === null) return { erro: B.catalogoListaInvalida(RH.ROTULOS_LISTAS_DE_DIAS[campo]) };
  }
  return {
    dados: {
      name: d.name,
      category: d.category,
      target: d.target || null,
      doses_total: d.doses_total,
      schedule: d.schedule || null,
      next_dose_days: d.next_dose_days,
      dose_schedule_days: d.dose_schedule_days,
      dose_min_gap_days: d.dose_min_gap_days,
      dose_min_from_first_days: d.dose_min_from_first_days,
      booster_months: d.booster_months,
      validity_rule: d.validity_rule || null,
      serology: d.serology || null,
      serology_required: d.serology_required ? 1 : 0,
      applies_to_all: d.applies_to_all ? 1 : 0,
      notes: d.notes || null,
      sort_order: d.sort_order,
    },
  };
}

function paraCatalogo(v: Record<string, unknown>): RH.VacinaDoCatalogo {
  const n = (x: unknown) => (x === null || x === undefined ? null : Number(x));
  return {
    id: Number(v.id),
    key: String(v.key),
    name: String(v.name),
    category: String(v.category),
    target: (v.target as string | null) ?? null,
    doses_total: Number(v.doses_total),
    schedule: (v.schedule as string | null) ?? null,
    next_dose_days: n(v.next_dose_days),
    dose_schedule_days: (v.dose_schedule_days as string | null) ?? null,
    dose_min_gap_days: (v.dose_min_gap_days as string | null) ?? null,
    dose_min_from_first_days: (v.dose_min_from_first_days as string | null) ?? null,
    booster_months: n(v.booster_months),
    validity_rule: (v.validity_rule as string | null) ?? null,
    serology: (v.serology as string | null) ?? null,
    serology_required:
      v.serology_required === null || v.serology_required === undefined
        ? null
        : Number(v.serology_required) === 1,
    applies_to_all: Number(v.applies_to_all) === 1,
    notes: (v.notes as string | null) ?? null,
    active: Number(v.active) === 1,
    sort_order: Number(v.sort_order),
  };
}

export const rotasDoCatalogoDeVacinas: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;

  app.get('/vacinas', { config: { perm: 'rh:vaccines.config' } }, async () => ({
    itens: (await catalogo(db, false)).map((v) => paraCatalogo(v as unknown as Record<string, unknown>)),
  }));

  app.post(
    '/vacinas',
    { config: { perm: 'rh:vaccines.config' }, schema: { body: RH.VacinaCatalogoEntrada } },
    async (req, reply) => {
      const r = dadosDoCatalogo(req.body);
      if ('erro' in r) return recusar(reply, r.erro);
      const base = chaveDaVacina(req.body.name);
      let chave = base;
      for (let n = 1; ;) {
        const [ja] = linhas<{ x: number }>(
          await db.execute(sql`SELECT 1 AS x FROM rh_vaccines WHERE \`key\` = ${chave} LIMIT 1`),
        );
        if (!ja) break;
        chave = `${base}_${++n}`;
      }
      const d = r.dados;
      let id: number;
      try {
        const ins = await db.execute(sql`
          INSERT INTO rh_vaccines (\`key\`, name, category, target, doses_total, schedule, next_dose_days, dose_schedule_days,
                 dose_min_gap_days, dose_min_from_first_days, booster_months, validity_rule, serology, serology_required,
                 applies_to_all, notes, active, sort_order)
          VALUES (${chave}, ${d.name}, ${d.category}, ${d.target}, ${d.doses_total}, ${d.schedule}, ${d.next_dose_days},
                  ${d.dose_schedule_days}, ${d.dose_min_gap_days}, ${d.dose_min_from_first_days}, ${d.booster_months},
                  ${d.validity_rule}, ${d.serology}, ${d.serology_required}, ${d.applies_to_all}, ${d.notes}, 1, ${d.sort_order})`);
        id = idInserido(ins);
      } catch {
        return recusar(reply, B.catalogoFalhaAoAdicionar, 409);
      }
      await autenticado(req).auditar('create', 'vaccines', id, null);
      return sucesso(B.catalogoAdicionada, { id });
    },
  );

  app.put(
    '/vacinas/:id',
    { config: { perm: 'rh:vaccines.config' }, schema: { params: ParamId, body: RH.VacinaCatalogoEntrada } },
    async (req, reply) => {
      const v = await lerVacina(db, req.params.id);
      if (!v) return naoEncontrado(reply, B.catalogoNaoEncontrada);
      const r = dadosDoCatalogo(req.body);
      if ('erro' in r) return recusar(reply, r.erro);
      const d = r.dados;
      try {
        await db.execute(sql`
          UPDATE rh_vaccines SET name = ${d.name}, category = ${d.category}, target = ${d.target},
                 doses_total = ${d.doses_total}, schedule = ${d.schedule}, next_dose_days = ${d.next_dose_days},
                 dose_schedule_days = ${d.dose_schedule_days}, dose_min_gap_days = ${d.dose_min_gap_days},
                 dose_min_from_first_days = ${d.dose_min_from_first_days}, booster_months = ${d.booster_months},
                 validity_rule = ${d.validity_rule}, serology = ${d.serology}, serology_required = ${d.serology_required},
                 applies_to_all = ${d.applies_to_all}, notes = ${d.notes}, sort_order = ${d.sort_order}
           WHERE id = ${Number(v.id)}`);
      } catch {
        return recusar(reply, B.catalogoFalhaAoAdicionar, 409);
      }
      await autenticado(req).auditar('update', 'vaccines', Number(v.id), null);
      return sucesso(B.catalogoAtualizada);
    },
  );

  app.post(
    '/vacinas/:id/alternar',
    { config: { perm: 'rh:vaccines.config' }, schema: { params: ParamId } },
    async (req, reply) => {
      const v = await lerVacina(db, req.params.id);
      if (!v) return naoEncontrado(reply, B.catalogoNaoEncontrada);
      await db.execute(sql`UPDATE rh_vaccines SET active = 1 - active WHERE id = ${Number(v.id)}`);
      await autenticado(req).auditar('toggle', 'vaccines', Number(v.id), null);
      return { ativa: Number(v.active) !== 1 };
    },
  );

  app.delete(
    '/vacinas/:id',
    { config: { perm: 'rh:vaccines.config' }, schema: { params: ParamId } },
    async (req, reply) => {
      const v = await lerVacina(db, req.params.id);
      if (!v) return naoEncontrado(reply, B.catalogoNaoEncontrada);
      const [c] = linhas<{ n: number }>(
        await db.execute(sql`
          SELECT (SELECT COUNT(*) FROM rh_employee_vaccines WHERE vaccine_id = ${Number(v.id)})
               + (SELECT COUNT(*) FROM rh_vaccine_requests WHERE vaccine_id = ${Number(v.id)}) AS n`),
      );
      if (Number(c?.n ?? 0) > 0) return recusar(reply, B.catalogoEmUso, 409);
      await db.execute(sql`DELETE FROM rh_vaccines WHERE id = ${Number(v.id)}`);
      await autenticado(req).auditar('delete', 'vaccines', Number(v.id), null);
      return sucesso(B.catalogoRemovida);
    },
  );
};
