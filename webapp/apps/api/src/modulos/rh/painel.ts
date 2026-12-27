/**
 * Painel (Dashboard) do RH, parte (d) (docs/porte-rh-parte-d.md RHD38-RHD43;
 * C/DashboardController.php, V/dashboard/index.php). Rota sob
 * {BASE_PATH}/api/rh.
 *
 * Registro de blocos (DR303): a lista canônica (RH.BLOCOS_PAINEL_RH) diz a
 * ordem, a chave e a política de cache de cada bloco; `CARREGADORES_PAINEL`
 * diz como calcular os desta parte. A rota monta só os blocos registrados que
 * a pessoa pode ver. Os da parte (c) — vagas_abertas, candidatos_por_status,
 * aniversariantes, denuncias_abertas — entraram no registro na junção
 * (painelParteC.ts, §12.2).
 *
 * Cache (DR308, padrão a confirmar pelo dono): no Redis, sob o keyPrefix da
 * instalação (que separa bancos que dividem o Redis), 300 s, por bloco:
 *  - `comum` (sem chave além de dashboard.view): um valor só, na chave do dia
 *    que a parte (a) já invalida (`chavePainel`, rh:painel:global:{dia});
 *  - `proprio`: chave própria do bloco (rh:painel:vacinas:{dia}), lida e
 *    calculada só para quem tem a chave do bloco (XR311: sem vaccines.view o
 *    cálculo pesado nem roda);
 *  - `usuario`: nunca em cache (não lidas, comprovantes para validar).
 * Bloco indisponível (carga1-vc-01, correção das correções): o bloco que lê
 * pelas vagas das leituras pesadas (hoje, só o de vacinas, DR323) e não
 * consegue vaga sai como null ("indisponível agora"), sem ir ao cache, e os
 * outros blocos saem inteiros com 200 — o painel nunca é recusado por
 * causa de um bloco. A tela mostra o cartão com "Tentar de novo".
 * Nenhum bloco de outra chave cai no valor comum, então ninguém recebe do
 * cache o bloco que não pode ver. O valor só leva o que a tela mostra (o
 * nome do funcionário nas listas de vencimento e de hoje; nenhum CPF,
 * e-mail ou nascimento). Falha do Redis: calcula sem cache.
 *
 * Datas pelo dia de São Paulo (D10), não pelo CURDATE() do banco; os 6 meses
 * do gráfico começam no dia 1 (Core\Datas::meses, D9/D11; roteiro RH-02).
 * Nada aqui loga nome: só contagens.
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { agoraSaoPaulo } from '../../nucleo/datas';
import {
  SEGUNDOS_CACHE_PAINEL,
  calculosDoPainel,
  chaveDoBlocoDoPainel,
  chavePainel,
  geracaoAtualDoPainel,
  hoje,
  linhas,
} from './comum';
import { LeituraPesadaRhLotada, comVagaDeLeituraPesadaRh } from './leiturasPesadas';
import { pode } from './rotasFuncionarios';
import { contagemDeVacinasEmAlerta } from './vacinas/servico';
// parte (c): início
import { CARREGADORES_PAINEL_PARTE_C } from './painelParteC';
// parte (c): fim
import { resumoDeVencimentos } from './vencimentos';

/** O que cada carregador recebe. */
export interface ContextoDoPainel {
  db: Db;
  dia: string;
  usuarioId: number;
}

type Blocos = Required<RH.BlocosDoPainel>;
type Carregadores = { [K in keyof Blocos]: (c: ContextoDoPainel) => Promise<Blocos[K]> };

const n = (v: unknown) => Number(v ?? 0);

/** Core\Datas::meses(0, 5, $hoje) e Datas::faixa: os 6 meses (AAAA-MM) e o dia seguinte à faixa. */
export function seisMesesAFrente(dia: string): { meses: string[]; fimExclusivo: string } {
  const ano = Number(dia.slice(0, 4));
  const mes = Number(dia.slice(5, 7));
  const am = (total: number) => {
    const a = Math.floor(total / 12);
    return `${String(a).padStart(4, '0')}-${String(total - a * 12 + 1).padStart(2, '0')}`;
  };
  const base = ano * 12 + (mes - 1);
  const meses = [0, 1, 2, 3, 4, 5].map((k) => am(base + k));
  return { meses, fimExclusivo: `${am(base + 6)}-01` };
}

/**
 * O registro dos blocos (DR303): os desta parte e, no bloco "parte (c)", os
 * de vagas, candidatos, aniversariantes e denúncias (painelParteC.ts, §12.2).
 */
export const CARREGADORES_PAINEL: Carregadores = {
  // parte (c): início
  ...CARREGADORES_PAINEL_PARTE_C,
  // parte (c): fim
  /** Employee::countByStatus (todos, inclusive os anonimizados, como o PHP). */
  async contagem_por_status({ db }) {
    const l = linhas<{ status: string; total: number }>(
      await db.execute(sql`SELECT status, COUNT(*) AS total FROM rh_employees GROUP BY status`),
    );
    const r = { ativo: 0, afastado: 0, desligado: 0 } as Record<string, number>;
    for (const x of l) r[x.status] = n(x.total);
    const total = Object.values(r).reduce((a, b) => a + b, 0);
    return { ativo: r.ativo ?? 0, afastado: r.afastado ?? 0, desligado: r.desligado ?? 0, total };
  },
  /** Expiration::expiredCount pelo serviço da parte (b) (DR125): ativos, antes de hoje. */
  async vencidos({ db, dia }) {
    return (await resumoDeVencimentos(db, dia)).vencidos;
  },
  /**
   * Vaccine::alertCounts pelo serviço da parte (b) (DR125): cache próprio, só com vaccines.view (XR311).
   * carga1-01 (revisão 1, DR323): a leitura é a mesma do GET /vacinas (todos os ativos × todos os
   * registros, na memória) e entra nas mesmas vagas do DR139/XR126; lotado, LeituraPesadaRhLotada,
   * que o montarPainel transforma em bloco indisponível (null), fora do cache (carga1-vc-01).
   */
  async vacinas({ db, dia }) {
    return comVagaDeLeituraPesadaRh(() => contagemDeVacinasEmAlerta(db, dia));
  },
  /** VaccineRequest::pendingValidationCount (por usuário: sempre fresco). */
  async validacoes_vacina({ db }) {
    const [l] = linhas<{ n: number }>(
      await db.execute(sql`SELECT COUNT(*) AS n FROM rh_vaccine_requests WHERE status = 'enviada'`),
    );
    return n(l?.n);
  },
  /** Employee::countByDepartment: só os setores com alguém ativo, do maior para o menor (empate pelo nome, XR324). */
  async por_departamento({ db }) {
    const l = linhas<{ name: string; total: number }>(
      await db.execute(sql`
        SELECT d.name, COUNT(e.id) AS total
          FROM rh_departments d
          LEFT JOIN rh_employees e ON e.department_id = d.id AND e.status = 'ativo'
         GROUP BY d.id, d.name
        HAVING total > 0
         ORDER BY total DESC, d.name ASC, d.id ASC`),
    );
    return l.map((x) => ({ rotulo: x.name, total: n(x.total) }));
  },
  /** Employee::countByContract (ativos; empate pelo tipo, XR324). */
  async por_contrato({ db }) {
    const l = linhas<{ contract_type: string | null; total: number }>(
      await db.execute(sql`
        SELECT contract_type, COUNT(*) AS total FROM rh_employees WHERE status = 'ativo'
         GROUP BY contract_type ORDER BY total DESC, contract_type ASC`),
    );
    return l.map((x) => ({ rotulo: x.contract_type, total: n(x.total) }));
  },
  /** Expiration::upcomingByMonth de hoje ao fim do 6.º mês, com os 6 rótulos (zeros incluídos). */
  async vencimentos_por_mes({ db, dia }) {
    const { meses, fimExclusivo } = seisMesesAFrente(dia);
    const l = linhas<{ ym: string; total: number }>(
      await db.execute(sql`
        SELECT DATE_FORMAT(ex.expiry_date, '%Y-%m') AS ym, COUNT(*) AS total
          FROM rh_expirations ex JOIN rh_employees e ON ex.employee_id = e.id
         WHERE e.status = 'ativo' AND ex.expiry_date >= ${dia} AND ex.expiry_date < ${fimExclusivo}
         GROUP BY ym ORDER BY ym ASC`),
    );
    const porMes = new Map(l.map((x) => [x.ym, n(x.total)]));
    return meses.map((m) => ({ mes: m, rotulo: RH.rotuloMesCurto(m), total: porMes.get(m) ?? 0 }));
  },
  /** Expiration::upcoming(30, 10): os 10 próximos dos ativos, por data (empate pelo id, XR324). */
  async proximos_vencimentos({ db, dia }) {
    const l = linhas<{
      id: number;
      employee_id: number;
      employee_name: string;
      title: string;
      expiry_date: string;
    }>(
      await db.execute(sql`
        SELECT ex.id, ex.employee_id, e.full_name AS employee_name, ex.title, ex.expiry_date
          FROM rh_expirations ex JOIN rh_employees e ON ex.employee_id = e.id
         WHERE e.status = 'ativo' AND ex.expiry_date BETWEEN ${dia} AND DATE_ADD(${dia}, INTERVAL 30 DAY)
         ORDER BY ex.expiry_date ASC, ex.id ASC
         LIMIT 10`),
    );
    return l.map((x) => ({
      id: n(x.id),
      funcionarioId: n(x.employee_id),
      funcionario: x.employee_name,
      titulo: x.title,
      vencimento: x.expiry_date,
    }));
  },
  /** Os compromissos de hoje (rh_schedules), por hora (empate pelo id, XR324). */
  async compromissos_hoje({ db, dia }) {
    const l = linhas<{ id: number; title: string; event_time: string | null; employee_name: string | null }>(
      await db.execute(sql`
        SELECT s.id, s.title, s.event_time, e.full_name AS employee_name
          FROM rh_schedules s LEFT JOIN rh_employees e ON s.employee_id = e.id
         WHERE s.event_date = ${dia}
         ORDER BY s.event_time ASC, s.id ASC`),
    );
    return l.map((x) => ({
      id: n(x.id),
      hora: x.event_time ? x.event_time.slice(0, 5) : null,
      titulo: x.title,
      funcionario: x.employee_name,
    }));
  },
  /** Employee::recentAdmissions(30) (sem filtro de situação, como o PHP). */
  async admissoes_30_dias({ db, dia }) {
    const [l] = linhas<{ n: number }>(
      await db.execute(
        sql`SELECT COUNT(*) AS n FROM rh_employees WHERE admission_date >= DATE_SUB(${dia}, INTERVAL 30 DAY)`,
      ),
    );
    return n(l?.n);
  },
  /** As não lidas do módulo RH da pessoa (fora do cache comum, como o PHP). */
  async notificacoes_nao_lidas({ db, usuarioId }) {
    const [l] = linhas<{ n: number }>(
      await db.execute(sql`
        SELECT COUNT(*) AS n FROM notifications WHERE user_id = ${usuarioId} AND module = 'rh' AND read_at IS NULL`),
    );
    return n(l?.n);
  },
};

type Registro = Partial<Record<string, (c: ContextoDoPainel) => Promise<unknown>>>;

/**
 * Lê do cache ou calcula e guarda (300 s). Falha do Redis: calcula sem cache.
 * Com o cache vazio, no máximo um cálculo por chave no processo (§17.7,
 * carga1-01): quem chega enquanto ele corre espera o mesmo resultado; se uma
 * gravação o tornou velho (esquecerPainel no meio), ele não grava o cache e
 * quem chega depois espera ele acabar — o primeiro a voltar começa o
 * recálculo, os outros esperam esse. Nunca dois cálculos da mesma chave ao
 * mesmo tempo, por mais gravações que haja.
 */
async function doCache<T>(
  redis: Redis,
  chave: string,
  calcular: () => Promise<T>,
  req: FastifyRequest,
): Promise<T> {
  try {
    const v = await redis.get(chave);
    if (v) return JSON.parse(v) as T;
  } catch (e) {
    req.log.warn({ tipo: (e as Error).name }, 'rh: cache do painel indisponível');
  }
  for (;;) {
    const geracao = geracaoAtualDoPainel();
    const andando = calculosDoPainel.get(chave);
    if (andando) {
      if (andando.geracao === geracao) return (await andando.valor) as T;
      // Velho: o resultado não serve, mas ele segue sendo o único da chave. O registro
      // sai antes de a promessa terminar (finally abaixo), então a volta nunca o reencontra.
      await andando.valor.catch(() => undefined);
      continue;
    }
    const registro = { geracao } as { geracao: number; valor: Promise<unknown> };
    calculosDoPainel.set(chave, registro);
    registro.valor = (async () => {
      try {
        await Promise.resolve(); // o cálculo começa depois do registro
        const r = await calcular();
        if (geracaoAtualDoPainel() !== geracao) return r;
        try {
          await redis.set(chave, JSON.stringify(r), 'EX', SEGUNDOS_CACHE_PAINEL);
        } catch (e) {
          req.log.warn({ tipo: (e as Error).name }, 'rh: cache do painel não gravado');
        }
        return r;
      } finally {
        if (calculosDoPainel.get(chave) === registro) calculosDoPainel.delete(chave);
      }
    })();
    return (await registro.valor) as T;
  }
}

/**
 * carga1-vc-01: o bloco que precisa de uma vaga das leituras pesadas e não a
 * conseguiu sai como null (indisponível agora). Como a recusa sobe antes de
 * o doCache gravar, o null nunca vai ao cache; quem esperava o mesmo cálculo
 * recebe a mesma recusa e também vê o bloco indisponível. Outro erro segue.
 */
async function ouIndisponivel<T>(valor: Promise<T>): Promise<T | null> {
  try {
    return await valor;
  } catch (e) {
    if (e instanceof LeituraPesadaRhLotada) return null;
    throw e;
  }
}

/**
 * Monta os blocos registrados que a pessoa pode ver, na ordem da lista, com
 * a política de cache de cada um (DR303, DR308). Um bloco com chave própria
 * que não conseguiu vaga das leituras pesadas vem null (carga1-vc-01).
 */
export async function montarPainel(
  redis: Redis,
  c: ContextoDoPainel,
  podeChave: (chave: string) => Promise<boolean>,
  req: FastifyRequest,
  registro: Registro = CARREGADORES_PAINEL,
): Promise<RH.BlocosDoPainel> {
  const visiveis: (typeof RH.BLOCOS_PAINEL_RH)[number][] = [];
  for (const b of RH.BLOCOS_PAINEL_RH) {
    if (!registro[b.id]) continue;
    if (b.perm !== null && !(await podeChave(b.perm))) continue;
    visiveis.push(b);
  }
  // O valor comum só tem blocos sem chave própria: o mesmo para todos com dashboard.view.
  const comuns = RH.BLOCOS_PAINEL_RH.filter((b) => b.cache === 'comum' && b.perm === null && registro[b.id]);
  const valorComum = visiveis.some((b) => b.cache === 'comum')
    ? await doCache(
        redis,
        chavePainel(c.dia),
        async () => {
          const r: Record<string, unknown> = {};
          for (const b of comuns) r[b.id] = await registro[b.id]!(c);
          return r;
        },
        req,
      )
    : {};
  const blocos: Record<string, unknown> = {};
  for (const b of visiveis) {
    if (b.cache === 'comum') blocos[b.id] = valorComum[b.id];
    else if (b.cache === 'proprio')
      blocos[b.id] = await ouIndisponivel(
        doCache(redis, chaveDoBlocoDoPainel(b.id, c.dia), () => registro[b.id]!(c), req),
      );
    else blocos[b.id] = await ouIndisponivel(registro[b.id]!(c));
  }
  return blocos;
}

export const rotasDoPainel: FastifyPluginAsyncZod = async (app) => {
  const { redis } = app.deps;
  const { db } = app.deps.banco;

  // ---------------------------------------------------------------- painel (RHD38-RHD42)
  app.get('/painel', { config: { perm: 'rh:dashboard.view' } }, async (req) => {
    const ctx = autenticado(req);
    const memo = new Map<string, Promise<boolean>>();
    const podeChave = (chave: string) => {
      let p = memo.get(chave);
      if (!p) memo.set(chave, (p = pode(req, chave)));
      return p;
    };
    const dia = hoje();
    // carga1-vc-01: sem vaga das leituras pesadas, só o bloco de vacinas vem null; o painel abre.
    const blocos = await montarPainel(redis, { db, dia, usuarioId: ctx.usuario.id }, podeChave, req);
    return {
      agora: agoraSaoPaulo().slice(0, 16),
      blocos,
      links: {
        funcionarios: await podeChave('employees.view'),
        vencimentos: await podeChave('expirations.view'),
        agenda: await podeChave('schedules.view'),
        vacinas: await podeChave('vaccines.view'),
        // parte (c): o "Ver Todos" dos aniversariantes
        aniversariantes: await podeChave('birthdays.view'),
      },
    } satisfies RH.PainelResposta;
  });
};
