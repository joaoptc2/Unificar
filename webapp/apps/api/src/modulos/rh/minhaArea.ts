/**
 * Minha Área do funcionário, parte (d) (docs/porte-rh-parte-d.md RHD7-RHD21;
 * C/MyController.php, V/my/*): uma ida ao servidor traz o cabeçalho, as abas
 * visíveis (na ordem canônica, com os selos) e os dados de cada aba
 * registrada. O pedido de férias e o envio do comprovante de vacina chamam
 * os serviços prontos da parte (b) (`pedirFerias`, RHB42, com o aviso aos
 * responsáveis desta parte; `enviarComprovanteDeVacina`, RHB62) — nenhuma
 * regra é reescrita aqui. Rotas sob {BASE_PATH}/api/rh.
 *
 * Registro de abas (DR302): `CARREGADORES_ABAS` mapeia o id da aba (da lista
 * canônica RH.ABAS_MINHA_AREA) ao carregador dela; as da parte (c)
 * (`comunicados`, `pesquisas`, `denuncias`, minhaAreaParteC.ts) entraram na
 * junção (§12.2): a rota só monta as abas registradas e permitidas, na ordem
 * da lista.
 *
 * Sem vínculo (DR305, XR307): 200 com o aviso e nenhuma aba; nada
 * redireciona, então não há laço com a entrada do RH (RHD49). Nada aqui loga
 * nome, texto ou dado de saúde: só ids.
 */
import multipart from '@fastify/multipart';
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import {
  PERFIL_RH,
  PedidoRecusado,
  apagarSemErro,
  caminhoDoToken,
  enviarArquivoDoDisco,
  mimeReal,
  opcoesDoMultipart,
  pedidoGrandeDemais,
  raizesDaConfig,
} from '../../nucleo/arquivos';
import { diasAte } from '../../nucleo/datas';
import {
  MENSAGENS_ENVIO_RH,
  TETO_PEDIDO_RH,
  desfazerEnvio,
  gravarArquivoRh,
  lerFormularioRh,
  veioArquivo,
} from './arquivos';
import { catalogoDoPortal, pontosDoFuncionario, resgatesDoFuncionario } from './brindes';
// parte (c): início
import { abaComunicados, abaDenuncias, abaPesquisas, pendenciasDoPortal } from './minhaAreaParteC';
// parte (c): fim
import { falhou, hoje, linhas, recusar, sucesso } from './comum';
import { pedirFerias } from './ferias';
import { funcionarioDoUsuario } from './parteB';
import { coletar } from './parteD';
import { pode } from './rotasFuncionarios';
import { avisarResponsaveis, solicitacoesDoFuncionario } from './solicitacoes';
import { SUBPASTA_VACINAS } from './vacinas/rotas';
import { avaliarDoFuncionario, enviarComprovanteDeVacina, lerVacina } from './vacinas/servico';
import { paraTela, stringPhp } from './vacinas/motor';

const D = RH.MENSAGENS_RH_D;
const B = RH.MENSAGENS_RH_B;
const M = RH.MENSAGENS_RH;

/** O que cada carregador recebe: o funcionário, a pessoa, o dia e as chaves dela. */
export interface ContextoDaAba {
  db: Db;
  funcionarioId: number;
  usuarioId: number;
  hoje: string;
  pode: (chave: string) => Promise<boolean>;
  /** O saldo (lido uma vez por pedido: Início e Brindes mostram o mesmo). */
  pontos: () => Promise<RH.SaldoPontos>;
}

/** O resultado de um carregador: o selo da aba (null = sem selo) e os dados dela. */
export interface AbaCarregada<T> {
  selo: number | null;
  dados: T;
}

type Carregadores = {
  [K in keyof RH.DadosDasAbas]: (c: ContextoDaAba) => Promise<AbaCarregada<NonNullable<RH.DadosDasAbas[K]>>>;
};

const seloOuNulo = (n: number) => (n > 0 ? n : null);

/** Início (V/my/index.php:48-146; C/MyController.php:30-45). */
async function abaInicio(c: ContextoDaAba): Promise<AbaCarregada<NonNullable<RH.DadosDasAbas['inicio']>>> {
  const pontos = await c.pontos();
  const historico = linhas<{
    id: number;
    points: number;
    category: string | null;
    reason: string;
    created_at: string;
  }>(
    await c.db.execute(sql`
      SELECT s.id, s.points, s.category, s.reason, s.created_at
        FROM rh_employee_scores s WHERE s.employee_id = ${c.funcionarioId} ORDER BY s.created_at DESC`),
  );
  const elogios = linhas<{ id: number; message: string; compliment_from: string | null; created_at: string }>(
    await c.db.execute(sql`
      SELECT c.id, c.message, c.compliment_from, c.created_at
        FROM rh_employee_compliments c WHERE c.employee_id = ${c.funcionarioId} ORDER BY c.created_at DESC`),
  );
  // Próximos 60 dias pelo dia de São Paulo (D10), e não pelo CURDATE() do banco.
  const pendencias = linhas<{ id: number; title: string; type: string; expiry_date: string }>(
    await c.db.execute(sql`
      SELECT id, title, type, expiry_date FROM rh_expirations
       WHERE employee_id = ${c.funcionarioId}
         AND expiry_date BETWEEN ${c.hoje} AND DATE_ADD(${c.hoje}, INTERVAL 60 DAY)
       ORDER BY expiry_date ASC`),
  );
  return {
    selo: null,
    dados: {
      pontos,
      historico: historico.map((s) => ({
        id: Number(s.id),
        data: s.created_at,
        pontos: Number(s.points),
        categoria: s.category,
        motivo: s.reason,
      })),
      elogios: elogios.map((e) => ({
        id: Number(e.id),
        de: e.compliment_from,
        texto: e.message,
        data: e.created_at,
      })),
      proximasPendencias: pendencias.map((p) => ({
        id: Number(p.id),
        titulo: p.title,
        tipo: p.type,
        vencimento: p.expiry_date,
        // XR312: dias de calendário (sem horas).
        dias: diasAte(p.expiry_date, c.hoje) ?? 0,
      })),
      // parte (c): o cartão "Pendências" (comunicados não lidos + pesquisas abertas, §12.2)
      pendenciasDoPortal: await pendenciasDoPortal(c),
    },
  };
}

/** Férias (Vacation::forEmployee; V/my/index.php:149-180). */
async function abaFerias(c: ContextoDaAba): Promise<AbaCarregada<NonNullable<RH.DadosDasAbas['ferias']>>> {
  const l = linhas<{
    id: number;
    start_date: string | null;
    end_date: string | null;
    days: number;
    sold_days: number;
    period_start: string;
    period_end: string;
    status: string;
    approved_at: string | null;
    approved_by_name: string | null;
  }>(
    await c.db.execute(sql`
      SELECT v.id, v.start_date, v.end_date, v.days, v.sold_days, v.period_start, v.period_end, v.status, v.approved_at,
             u.name AS approved_by_name
        FROM rh_vacations v LEFT JOIN users u ON u.id = v.approved_by
       WHERE v.employee_id = ${c.funcionarioId}
       ORDER BY v.start_date DESC, v.id DESC`),
  );
  return {
    selo: null,
    dados: {
      lista: l.map((v) => {
        const decidida = !!v.approved_by_name && (v.status === 'aprovada' || v.status === 'rejeitada');
        return {
          id: Number(v.id),
          inicio: v.start_date,
          fim: v.end_date,
          dias: Number(v.days),
          vendidos: Number(v.sold_days),
          aquisitivoInicio: v.period_start,
          aquisitivoFim: v.period_end,
          status: v.status,
          decididoPor: decidida ? v.approved_by_name : null,
          decididoEm: decidida ? v.approved_at : null,
        };
      }),
    },
  };
}

/** Solicitações (EmployeeRequest::forEmployee; V/my/index.php:210-268). */
async function abaSolicitacoes(
  c: ContextoDaAba,
): Promise<AbaCarregada<NonNullable<RH.DadosDasAbas['solicitacoes']>>> {
  const lista = await solicitacoesDoFuncionario(c.db, c.funcionarioId);
  return {
    // O selo conta as pendentes e as em análise (V/my/index.php:10).
    selo: seloOuNulo(lista.filter((r) => r.status === 'pendente' || r.status === 'em_analise').length),
    dados: { lista, podeCriar: await c.pode('requests.create') },
  };
}

/** Brindes (Reward::catalog, RewardRedemption::forEmployee; V/my/index.php:337-411). */
async function abaBrindes(c: ContextoDaAba): Promise<AbaCarregada<NonNullable<RH.DadosDasAbas['brindes']>>> {
  return {
    selo: null,
    dados: {
      pontos: await c.pontos(),
      resgates: await resgatesDoFuncionario(c.db, c.funcionarioId),
      catalogo: await catalogoDoPortal(c.db),
    },
  };
}

/** Vacinas (Vaccine::evaluateEmployee, VaccineRequest::forEmployee; V/my/_vacinas.php). */
async function abaVacinas(c: ContextoDaAba): Promise<AbaCarregada<NonNullable<RH.DadosDasAbas['vacinas']>>> {
  const avaliacao = await avaliarDoFuncionario(c.db, c.funcionarioId, c.hoje);
  const pedidos = linhas<{
    id: number;
    vaccine_id: number;
    kind: string;
    due_date: string | null;
    message: string | null;
    status: 'aberta' | 'enviada';
    vaccine_name: string;
  }>(
    await c.db.execute(sql`
      SELECT r.id, r.vaccine_id, r.kind, r.due_date, r.message, r.status, v.name AS vaccine_name
        FROM rh_vaccine_requests r JOIN rh_vaccines v ON v.id = r.vaccine_id
       WHERE r.employee_id = ${c.funcionarioId} AND r.status IN ('aberta', 'enviada')
       ORDER BY FIELD(r.status, 'enviada', 'aberta', 'concluida', 'cancelada'), r.created_at DESC`),
  );
  const abertas = pedidos.filter((p) => p.status === 'aberta');
  // O selo (V/my/index.php:23-24): vacinas vencidas ou vencendo + pedidos em aberto.
  const alerta =
    avaliacao.filter(([, a]) => a.status === 'vencida' || a.status === 'vencendo').length + abertas.length;
  return {
    selo: seloOuNulo(alerta),
    dados: {
      // A lista pula a vacina que não se aplica a todos e não tem registro (V/my/_vacinas.php:12).
      situacao: avaliacao
        .filter(([, a]) => Number(a.vaccine.applies_to_all) !== 0 || a.records.length > 0)
        .map(([id, a]) => ({
          ...paraTela(id, a),
          esquema: stringPhp(a.vaccine.schedule) || null,
          sorologiaPendenteMarcada: 'serology_due' in a,
        })),
      pedidos: pedidos.map((p) => ({
        id: Number(p.id),
        vacinaId: Number(p.vaccine_id),
        vacina: p.vaccine_name,
        tipo: p.kind,
        prazo: p.due_date,
        mensagem: p.message,
        status: p.status,
      })),
      opcoes: avaliacao.map(([id, a]) => ({ id, nome: stringPhp(a.vaccine.name) })),
      selecionada: abertas[0] ? Number(abertas[0].vaccine_id) : null,
    },
  };
}

/**
 * O registro das abas (DR302): as desta parte e, no bloco "parte (c)", as de
 * comunicados, pesquisas e denúncias (§12.2 de docs/porte-rh-parte-d.md).
 */
export const CARREGADORES_ABAS: Carregadores = {
  inicio: abaInicio,
  ferias: abaFerias,
  solicitacoes: abaSolicitacoes,
  brindes: abaBrindes,
  vacinas: abaVacinas,
  // parte (c): início
  comunicados: abaComunicados,
  pesquisas: abaPesquisas,
  denuncias: abaDenuncias,
  // parte (c): fim
};

/** As abas registradas e permitidas, na ordem canônica, com os selos e os dados (DR302). */
export async function montarAbas(
  c: ContextoDaAba,
  registro: Partial<Record<string, (c: ContextoDaAba) => Promise<AbaCarregada<unknown>>>> = CARREGADORES_ABAS,
): Promise<{ abas: RH.AbaVisivelMinhaArea[]; dados: Record<string, unknown> }> {
  const abas: RH.AbaVisivelMinhaArea[] = [];
  const dados: Record<string, unknown> = {};
  for (const a of RH.ABAS_MINHA_AREA as readonly RH.AbaMinhaArea[]) {
    const carregar = registro[a.id];
    if (!carregar) continue;
    if (a.perm !== null && !(await c.pode(a.perm))) continue;
    const r = await carregar(c);
    abas.push({ id: a.id, rotulo: a.rotulo, icone: a.icone, selo: r.selo });
    dados[a.id] = r.dados;
  }
  return { abas, dados };
}

/** O cabeçalho (Employee::findWithRelations; V/my/_top.php): sem CPF, e-mail nem nascimento. */
async function cabecalho(db: Db, funcionarioId: number): Promise<RH.CabecalhoMinhaArea | null> {
  const [l] = linhas<{
    full_name: string;
    admission_date: string | null;
    tem_foto: number;
    department_name: string | null;
    position_title: string | null;
  }>(
    await db.execute(sql`
      SELECT e.full_name, e.admission_date, e.photo IS NOT NULL AND e.photo <> '' AS tem_foto,
             d.name AS department_name, j.title AS position_title
        FROM rh_employees e
        LEFT JOIN rh_departments d ON e.department_id = d.id
        LEFT JOIN rh_job_positions j ON e.job_position_id = j.id
       WHERE e.id = ${funcionarioId} LIMIT 1`),
  );
  return l
    ? {
        nome: l.full_name,
        cargo: l.position_title,
        departamento: l.department_name,
        admissao: l.admission_date,
        temFoto: Number(l.tem_foto) === 1,
      }
    : null;
}

/** As chaves da pessoa, lidas uma vez por pedido. */
function chavesDoPedido(req: FastifyRequest): (chave: string) => Promise<boolean> {
  const memo = new Map<string, Promise<boolean>>();
  return (chave) => {
    let p = memo.get(chave);
    if (!p) memo.set(chave, (p = pode(req, chave)));
    return p;
  };
}

export const rotasDaMinhaArea: FastifyPluginAsyncZod = async (app) => {
  const { config } = app.deps;
  const { db } = app.deps.banco;
  const raizes = raizesDaConfig(config);
  await app.register(multipart, opcoesDoMultipart(PERFIL_RH, { quantos: 8, bytesPorCampo: 128 * 1024 }));

  // ---------------------------------------------------------------- a Minha Área (RHD7-RHD20)
  app.get('/minha-area', { config: { perm: 'rh:my.view' } }, async (req) => {
    const ctx = autenticado(req);
    const podeChave = chavesDoPedido(req);
    const dia = hoje();
    const vazio = { abas: [], dados: {}, hoje: dia };
    const emp = await funcionarioDoUsuario(db, ctx.usuario.id);
    if (!emp) {
      const podePainel = await podeChave('dashboard.view');
      return {
        vinculo: {
          ok: false,
          motivo: 'sem_vinculo',
          mensagem: podePainel ? D.semVinculoComPainel : D.semVinculo,
          podePainel,
        },
        cabecalho: null,
        ...vazio,
      } satisfies RH.MinhaAreaResposta;
    }
    const cab = await cabecalho(db, emp);
    if (!cab) {
      return {
        vinculo: {
          ok: false,
          motivo: 'sem_funcionario',
          mensagem: D.funcionarioNaoEncontrado,
          podePainel: await podeChave('dashboard.view'),
        },
        cabecalho: null,
        ...vazio,
      } satisfies RH.MinhaAreaResposta;
    }
    let saldo: Promise<RH.SaldoPontos> | null = null;
    const { abas, dados } = await montarAbas({
      db,
      funcionarioId: emp,
      usuarioId: ctx.usuario.id,
      hoje: dia,
      pode: podeChave,
      pontos: () => (saldo ??= pontosDoFuncionario(db, emp)),
    });
    return {
      vinculo: { ok: true },
      cabecalho: cab,
      abas,
      dados: dados as RH.DadosDasAbas,
      hoje: dia,
    } satisfies RH.MinhaAreaResposta;
  });

  // ---------------------------------------------------------------- a própria foto (RHD8; DR312, XR319)
  app.get('/minha-area/foto', { config: { perm: 'rh:my.view' } }, async (req, reply) => {
    const emp = await funcionarioDoUsuario(db, autenticado(req).usuario.id);
    const [l] = emp
      ? linhas<{ photo: string | null }>(
          await db.execute(sql`SELECT photo FROM rh_employees WHERE id = ${emp} LIMIT 1`),
        )
      : [];
    if (!l?.photo) return reply.code(404).type('text/plain; charset=utf-8').send(M.arquivoNaoEncontrado);
    const real = await caminhoDoToken(PERFIL_RH, raizes, l.photo);
    if (!real) return reply.code(404).type('text/plain; charset=utf-8').send(M.arquivoIndisponivel);
    const mime = await mimeReal(real);
    if (!mime.startsWith('image/'))
      return reply.code(404).type('text/plain; charset=utf-8').send(M.arquivoIndisponivel);
    return enviarArquivoDoDisco(reply, real, {
      nome: `foto.${mime === 'image/png' ? 'png' : 'jpg'}`,
      mime,
      disposicao: 'inline',
      naoAcessivel: M.arquivoIndisponivel,
    });
  });

  // ---------------------------------------------------------------- pedir férias (RHD15; RHB42)
  app.post('/minha-area/ferias', { config: { perm: 'rh:my.view' } }, async (req, reply) => {
    const c = coletar(reply, RH.PedidoFeriasEntrada, req.body, {
      start_date: { rotulo: 'Início das férias' },
      end_date: { rotulo: 'Fim das férias' },
      period_start: { rotulo: 'Período aquisitivo — início' },
      period_end: { rotulo: 'Período aquisitivo — fim' },
      sold_days: { rotulo: 'Vender dias (abono)' },
      notes: { rotulo: 'Observação' },
    });
    if ('resposta' in c) return c.resposta;
    const ctx = autenticado(req);
    // O serviço da parte (b): as recusas e a ordem do PHP; o aviso aos responsáveis é o desta parte (DR301).
    const r = await pedirFerias(db, ctx.usuario.id, c.dados, ctx.auditar, avisarResponsaveis);
    if (!r.ok) return recusar(reply, r.mensagem, r.status);
    return sucesso(r.mensagem, { idFerias: r.idFerias, idSolicitacao: r.idSolicitacao });
  });

  // ---------------------------------------------------------------- enviar comprovante (RHD19; RHB62)
  app.post('/minha-area/vacinas/comprovante', { config: { perm: 'rh:my.view' } }, async (req, reply) => {
    if (pedidoGrandeDemais(req, TETO_PEDIDO_RH)) {
      reply.header('connection', 'close');
      return reply.code(413).send({ erro: 'grande', mensagem: MENSAGENS_ENVIO_RH.pedidoGrande });
    }
    const ctx = autenticado(req);
    let form;
    try {
      form = await lerFormularioRh(
        req,
        config,
        new Set(Object.keys(RH.EnvioComprovanteVacinaEntrada.shape)),
        'file',
        SUBPASTA_VACINAS,
      );
    } catch (e) {
      if (e instanceof PedidoRecusado)
        return reply.code(e.status).send({ erro: e.codigo, mensagem: e.message });
      throw e;
    }
    const descartar = () => apagarSemErro(form.arquivo?.temporario);
    const emp = await funcionarioDoUsuario(db, ctx.usuario.id);
    if (!emp) {
      // XR320: o PHP voltava à Minha Área sem dizer nada; o app diz por quê.
      await descartar();
      return recusar(reply, B.feriasSemVinculo);
    }
    const lido = RH.EnvioComprovanteVacinaEntrada.safeParse(form.campos);
    if (!lido.success || form.cortados.size > 0) {
      await descartar();
      return recusar(reply, M.dadosInvalidos);
    }
    const e = lido.data;
    const dia = hoje();
    // A ordem do PHP (C/VaccineController.php:281-295): vacina e data, depois o arquivo, depois o envio.
    if (!(await lerVacina(db, e.vaccine_id)) || !e.applied_at || e.applied_at > dia) {
      await descartar();
      return recusar(reply, B.vacinaEnvioDataInvalida);
    }
    if (!veioArquivo(form)) return recusar(reply, B.vacinaEnvioSemArquivo, 422, ['file']);
    const env = await gravarArquivoRh(config, form, SUBPASTA_VACINAS);
    if (!env.ok) return recusar(reply, B.vacinaComprovanteRecusado(env.erro), 422, ['file']);
    let r;
    try {
      r = await enviarComprovanteDeVacina(db, {
        funcionarioId: emp,
        usuarioId: ctx.usuario.id,
        entrada: e,
        arquivo: { token: env.token, nomeOriginal: env.nomeOriginal },
        hoje: dia,
      });
    } catch (err) {
      await desfazerEnvio(env);
      return falhou(reply, B.falhaGravacao, req, err);
    }
    if (!r.ok) {
      await desfazerEnvio(env);
      return recusar(reply, r.mensagem, r.status);
    }
    return sucesso(r.mensagem, { id: r.idRegistro });
  });
};
