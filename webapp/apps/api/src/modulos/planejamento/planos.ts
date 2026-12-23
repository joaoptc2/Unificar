/**
 * Planos de trabalho e os itens da árvore 5W2H — porte de pages/plans.php
 * (lista, formulário, ações, página do plano com o Gantt) e da parte de itens
 * de pages/api.php (docs/porte-planejamento.md, PL18–PL63). Sem privacidade
 * (D2, padrão a confirmar pelo dono): quem tem plans.view vê todos os planos —
 * o único filtro é o `naoExcluido` deste arquivo.
 *
 * Divergências aplicadas aqui: XPL1 (link relativo na notificação), XPL6
 * (mover e reordenar numa transação com trava dos irmãos e numeração
 * completa), XPL7 (tetos de TEXT e do custo), XPL15 (corpo tipado).
 */
import { and, asc, desc, eq, inArray, isNull, like, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { planPlanItems, planPlans, planTemplates, users, type Db } from '@unificar/db';
import {
  ArrayPhp,
  decodificarJsonModelo,
  deJs,
  ehArray,
  ehNumerico,
  intPhp,
  mbSubstr,
  paraArray,
  paraFloat,
  paraTexto,
  roundPhp,
  trimPhp,
  vazio,
  type ValorPhp,
} from '@unificar/diagramas';
import { ErroApi, ParamId, Planejamento as P } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import {
  agora,
  avisar,
  col,
  cortar,
  dataOuNulo,
  exigirCabeTexto,
  hoje,
  idOuNulo,
  L,
  linkAntigo,
  listaIds,
  M,
  ouNulo,
  pode,
  Recusa,
  responderRecusa,
  texto,
  usuarioId,
  usuarioMantido,
} from './comum';
import { recalcularPlano } from './progresso';

const TIPOS_PLANO = Object.keys(P.ROTULOS_TIPO_PLANO);
const STATUS_PLANO = Object.keys(P.ROTULOS_STATUS_PLANO);
const TIPOS_ITEM = Object.keys(P.ROTULOS_TIPO_ITEM);
const STATUS_ITEM = Object.keys(P.ROTULOS_STATUS_ITEM);
const PRIORIDADES = Object.keys(P.ROTULOS_PRIORIDADE_ITEM);

/** DECIMAL(12,2): acima disso o banco em modo estrito derruba o pedido (XPL7). */
export const CUSTO_MAX = 9999999999.99;

const erros = { 400: ErroApi, 403: ErroApi, 404: ErroApi, 409: ErroApi, 422: ErroApi } as const;

// ---------------------------------------------------------------- leitura

export interface PlanoLinha {
  id: number;
  title: string;
  description: string | null;
  kind: P.TipoPlano;
  status: P.StatusPlano;
  sector: string | null;
  ownerId: number | null;
  startDate: string | null;
  endDate: string | null;
  progress: number;
  ownerName: string | null;
  creatorName: string | null;
}

/** plan_find_plan: plano não excluído (D2: sem privacidade). */
export async function acharPlano(db: Db, id: number): Promise<PlanoLinha | null> {
  if (id <= 0) return null;
  const p = planPlans;
  const [r] = await db
    .select({
      id: p.id,
      title: p.title,
      description: p.description,
      kind: p.kind,
      status: p.status,
      sector: p.sector,
      ownerId: p.ownerId,
      startDate: p.startDate,
      endDate: p.endDate,
      progress: p.progress,
      ownerName: sql<string | null>`(SELECT name FROM users WHERE id = ${col(p.ownerId)})`,
      creatorName: sql<string | null>`(SELECT name FROM users WHERE id = ${col(p.createdBy)})`,
    })
    .from(p)
    .where(and(eq(p.id, id), isNull(p.deletedAt)))
    .limit(1);
  return r ?? null;
}

const COLUNAS_ITEM = {
  id: planPlanItems.id,
  planId: planPlanItems.planId,
  parentId: planPlanItems.parentId,
  kind: planPlanItems.kind,
  title: planPlanItems.title,
  description: planPlanItems.description,
  whereText: planPlanItems.whereText,
  howText: planPlanItems.howText,
  cost: planPlanItems.cost,
  responsibleId: planPlanItems.responsibleId,
  responsibleName: planPlanItems.responsibleName,
  startDate: planPlanItems.startDate,
  dueDate: planPlanItems.dueDate,
  status: planPlanItems.status,
  priority: planPlanItems.priority,
  progress: planPlanItems.progress,
  indicator: planPlanItems.indicator,
  sortOrder: planPlanItems.sortOrder,
  completedAt: planPlanItems.completedAt,
  nomeUsuario: users.name,
};

export type ItemLinha = Awaited<ReturnType<typeof itensDoPlano>>[number];

/** plan_plan_items: os itens com o nome do responsável, por sort_order e id. */
export async function itensDoPlano(db: Db, planoId: number) {
  return db
    .select(COLUNAS_ITEM)
    .from(planPlanItems)
    .leftJoin(users, eq(users.id, planPlanItems.responsibleId))
    .where(eq(planPlanItems.planId, planoId))
    .orderBy(asc(planPlanItems.sortOrder), asc(planPlanItems.id));
}

/** plan_item_to_array. */
export function itemParaTela(r: ItemLinha, dia: string): P.ItemPlano {
  const aberto = r.status !== 'done' && r.status !== 'cancelled';
  return {
    id: r.id,
    planoId: r.planId,
    paiId: r.parentId,
    tipo: r.kind,
    titulo: r.title,
    descricao: r.description ?? '',
    onde: r.whereText ?? '',
    como: r.howText ?? '',
    custo: r.cost !== null ? Number(r.cost) : null,
    responsavelId: r.responsibleId,
    responsavelNome: r.responsibleName ?? '',
    responsavelRotulo: r.responsibleId ? (r.nomeUsuario ?? '') : (r.responsibleName ?? ''),
    inicio: r.startDate || null,
    prazo: r.dueDate || null,
    status: r.status,
    prioridade: r.priority,
    progresso: r.progress,
    indicador: r.indicator ?? '',
    ordem: r.sortOrder,
    concluidoEm: r.completedAt || null,
    atrasado: aberto && Boolean(r.dueDate) && r.dueDate! < dia,
  };
}

/** plan_items_flat_ordered: pré-ordem com a profundidade. */
export function emPreOrdem<T extends { id: number; parentId: number | null }>(
  itens: readonly T[],
): (T & { profundidade: number })[] {
  const porPai = new Map<number, T[]>();
  for (const r of itens) {
    const k = r.parentId ?? 0;
    const l = porPai.get(k);
    if (l) l.push(r);
    else porPai.set(k, [r]);
  }
  const out: (T & { profundidade: number })[] = [];
  const andar = (pai: number, prof: number, vistos: Set<number>) => {
    for (const r of porPai.get(pai) ?? []) {
      if (vistos.has(r.id)) continue;
      vistos.add(r.id);
      out.push({ ...r, profundidade: prof });
      andar(r.id, prof + 1, vistos);
    }
  };
  andar(0, 0, new Set());
  return out;
}

// ---------------------------------------------------------------- Gantt (PL43, PL44)

const diaUtc = (d: string): number =>
  Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
const ymd = (t: number): string => new Date(t).toISOString().slice(0, 10);
const primeiroDoMes = (d: string): string => `${d.slice(0, 7)}-01`;
function ultimoDoMes(d: string): string {
  const a = Number(d.slice(0, 4));
  const m = Number(d.slice(5, 7));
  return ymd(Date.UTC(a, m, 0));
}
const proximoMes = (d: string): string => {
  const a = Number(d.slice(0, 4));
  const m = Number(d.slice(5, 7));
  return ymd(Date.UTC(a, m, 1));
};
const diasDoMes = (d: string): number => Number(ultimoDoMes(d).slice(8, 10));

/**
 * O cronograma (plans.php:400-424, 560-604) em números. As datas como dias
 * do calendário (São Paulo não tem horário de verão desde 2019: a conta do
 * PHP por strtotime dá o mesmo).
 */
export function montarGantt(
  plano: Pick<PlanoLinha, 'startDate' | 'endDate'>,
  itens: readonly (ItemLinha & { profundidade: number })[],
  dia: string,
): P.GanttPlano {
  const comDatas = itens.filter((g) => g.dueDate || g.startDate);
  let gMin: string | null = plano.startDate || null;
  let gMax: string | null = plano.endDate || null;
  for (const g of comDatas) {
    for (const d of [g.startDate, g.dueDate]) {
      if (d) {
        gMin = gMin === null || d < gMin ? d : gMin;
        gMax = gMax === null || d > gMax ? d : gMax;
      }
    }
  }
  if (!gMin || !gMax || comDatas.length === 0) return null;
  const inicio = primeiroDoMes(gMin);
  let fim = ultimoDoMes(gMax);
  const meses: string[] = [];
  let cur = inicio;
  while (cur <= fim && meses.length < L.ganttMeses) {
    meses.push(cur);
    cur = proximoMes(cur);
  }
  fim = ultimoDoMes(meses[meses.length - 1]!);
  const span = Math.max(1, (diaUtc(fim) - diaUtc(inicio)) / 86400000 + 1);
  const pct = (d: string): number =>
    Math.max(0.0, Math.min(100.0, ((diaUtc(d) - diaUtc(inicio)) / 86400000 / span) * 100));
  const barras = comDatas.map((g) => {
    const s = (g.startDate || g.dueDate)!;
    let e = (g.dueDate || g.startDate)!;
    if (e < s) e = s;
    const esquerda = pct(s);
    const largura = Math.max(L.ganttLarguraMinima, pct(e) - esquerda + (1 / span) * 100);
    const atrasado =
      g.status !== 'done' && g.status !== 'cancelled' && Boolean(g.dueDate) && g.dueDate! < dia;
    const classe: 'concluido' | 'atrasado' | 'cancelado' | 'andamento' =
      g.status === 'done'
        ? 'concluido'
        : atrasado
          ? 'atrasado'
          : g.status === 'cancelled'
            ? 'cancelado'
            : 'andamento';
    return {
      itemId: g.id,
      profundidade: g.profundidade,
      tipo: g.kind,
      titulo: g.title,
      inicio: s,
      fim: e,
      esquerda,
      largura,
      classe,
      progresso: g.progress,
    };
  });
  return {
    inicio,
    fim,
    dias: span,
    meses: meses.map((m) => ({ mes: m, largura: (diasDoMes(m) / span) * 100 })),
    barras,
    hoje: dia >= inicio && dia <= fim ? pct(dia) : null,
  };
}

// ---------------------------------------------------------------- escrita: plano

interface DadosPlano {
  titulo: string;
  campos: {
    title: string;
    description: string | null;
    kind: P.TipoPlano;
    sector: string | null;
    ownerId: number | null;
    startDate: string | null;
    endDate: string | null;
  };
  status: P.StatusPlanoEditavel | P.StatusPlano;
}

/**
 * plans.php:42-60: a validação e os cortes do formulário. `donoAtual`: o responsável já
 * gravado (edição), que continua aceito mesmo inativo (XPL38).
 */
async function lerPlano(
  db: Db,
  b: P.PlanoEntrada,
  atual: P.StatusPlano | null,
  donoAtual: number | null = null,
): Promise<DadosPlano> {
  const titulo = trimPhp(b.titulo);
  const tipo = (TIPOS_PLANO.includes(b.tipo ?? '') ? b.tipo : 'work_plan') as P.TipoPlano;
  const status = (
    ['draft', 'active', 'completed'].includes(b.status ?? '') ? b.status : (atual ?? 'draft')
  ) as P.StatusPlano;
  const dono = await usuarioMantido(db, idOuNulo(b.responsavelId), donoAtual);
  const inicio = dataOuNulo(b.inicio ?? '');
  const fim = dataOuNulo(b.fim ?? '');
  if (titulo === '') throw new Recusa(422, 'validacao', M.informeTituloPlano);
  if (inicio && fim && fim < inicio) throw new Recusa(422, 'validacao', M.terminoAntesDoInicio);
  const descricao = ouNulo(trimPhp(b.descricao ?? ''));
  exigirCabeTexto('Descrição / contexto', descricao);
  return {
    titulo,
    campos: {
      title: mbSubstr(titulo, L.tituloPlano),
      description: descricao,
      kind: tipo,
      sector: ouNulo(cortar(b.setor ?? '', L.setorPlano)),
      ownerId: dono,
      startDate: inicio,
      endDate: fim,
    },
    status,
  };
}

/** O custo de um item do modelo como o plan_instantiate_items grava (round(float, 2)), ou null. */
function custoDoModelo(custo: ValorPhp | null): number | null {
  return custo !== null && ehNumerico(custo) ? roundPhp(paraFloat(custo), 2) : null;
}

/**
 * fid2-03 (XPL7): algum item do modelo (em qualquer nível que o plan_instantiate_items
 * percorre) tem custo acima do DECIMAL(12,2)? No PHP o INSERT falha no modo estrito e o
 * pedido cai (500); aqui, 422 com a mensagem do custo antes de abrir a transação.
 */
export function modeloPassaDoCusto(itens: ArrayPhp): boolean {
  for (const it of itens.valores()) {
    if (!ehArray(it)) continue;
    if (trimPhp(paraTexto(it.ler('title') ?? '')) === '') continue;
    const c = custoDoModelo(it.ler('cost'));
    if (c !== null && Math.abs(c) > CUSTO_MAX) return true;
    const filhos = it.ler('children');
    if (!vazio(filhos) && ehArray(filhos) && modeloPassaDoCusto(filhos)) return true;
  }
  return false;
}

/** plan_instantiate_items: a árvore do modelo dentro do plano (dentro da transação). */
async function instanciarItens(
  db: Db,
  planoId: number,
  itens: ArrayPhp,
  paiId: number | null,
): Promise<number> {
  let n = 0;
  let ordem = 0;
  for (const it of itens.valores()) {
    if (!ehArray(it)) continue;
    const titulo = trimPhp(paraTexto(it.ler('title') ?? ''));
    if (titulo === '') continue;
    const k = it.ler('kind') ?? '';
    const tipo = typeof k === 'string' && TIPOS_ITEM.includes(k) ? k : paiId ? 'action' : 'objective';
    const pr = it.ler('priority') ?? '';
    const prioridade = typeof pr === 'string' && PRIORIDADES.includes(pr) ? pr : 'medium';
    const naoVazio = (v: ValorPhp): boolean => (v ?? '') !== '';
    const desc = it.ler('description');
    const onde = it.ler('where_text');
    const como = it.ler('how_text');
    const custo = it.ler('cost');
    const resp = it.ler('responsible_name');
    const ind = it.ler('indicator');
    const [r] = await db.insert(planPlanItems).values({
      planId: planoId,
      parentId: paiId,
      kind: tipo as P.TipoItem,
      title: mbSubstr(titulo, L.tituloItem),
      description: naoVazio(desc) ? paraTexto(desc) : null,
      whereText: naoVazio(onde) ? mbSubstr(paraTexto(onde), L.ondeItem) : null,
      howText: naoVazio(como) ? paraTexto(como) : null,
      cost: custoDoModelo(custo) !== null ? String(custoDoModelo(custo)) : null,
      responsibleName: naoVazio(resp) ? mbSubstr(paraTexto(resp), L.responsavelLivre) : null,
      indicator: naoVazio(ind) ? mbSubstr(paraTexto(ind), L.indicadorItem) : null,
      priority: prioridade as P.PrioridadeItem,
      sortOrder: ordem++,
    });
    n++;
    const filhos = it.ler('children');
    if (!vazio(filhos) && ehArray(filhos)) n += await instanciarItens(db, planoId, filhos, r.insertId);
  }
  return n;
}

// ---------------------------------------------------------------- escrita: itens

/** plan_api_plan_editable: existe e não está arquivado (plans.edit já conferida na rota). */
async function planoEditavel(db: Db, id: number): Promise<PlanoLinha> {
  const p = await acharPlano(db, id);
  if (!p) throw new Recusa(404, 'nao_encontrado', M.planoNaoEncontrado);
  if (p.status === 'archived') throw new Recusa(409, 'arquivado', M.planoArquivadoEditar);
  return p;
}

async function acharItem(db: Db, id: number) {
  if (id <= 0) throw new Recusa(404, 'nao_encontrado', M.itemNaoEncontrado);
  const [i] = await db.select().from(planPlanItems).where(eq(planPlanItems.id, id)).limit(1);
  if (!i) throw new Recusa(404, 'nao_encontrado', M.itemNaoEncontrado);
  return i;
}

/** plan_api_plan_response: recalcula e devolve a árvore. */
async function respostaItens(db: Db, planoId: number, extra: { id?: number } = {}): Promise<P.RespostaItens> {
  const { progresso } = await recalcularPlano(db, planoId);
  const dia = hoje();
  return { progresso, itens: (await itensDoPlano(db, planoId)).map((r) => itemParaTela(r, dia)), ...extra };
}

const marcarAutor = (db: Db, planoId: number, uid: number) =>
  db.update(planPlans).set({ updatedBy: uid }).where(eq(planPlans.id, planoId));

interface Irmaos {
  ids: number[];
  /** id → sort_order gravado */
  posicao: Map<number, number>;
}

/** Irmãos de um item (mesmo plano e pai), travados, na ordem sort_order, id (XPL6). */
async function irmaosTravados(db: Db, planoId: number, paiId: number | null): Promise<Irmaos> {
  const pai = paiId ? sql`parent_id = ${paiId}` : sql`parent_id IS NULL`;
  const [linhas] = (await db.execute(
    sql`SELECT id, sort_order AS ordem FROM plan_plan_items WHERE plan_id = ${planoId} AND ${pai} ORDER BY sort_order, id FOR UPDATE`,
  )) as unknown as [{ id: number; ordem: number }[]];
  return {
    ids: linhas.map((l) => Number(l.id)),
    posicao: new Map(linhas.map((l) => [Number(l.id), Number(l.ordem)])),
  };
}

/**
 * Numera os irmãos na ordem dada (0, 1, 2…). carga2-04: como o numerarComTrava dos cartões
 * (§16.7), só grava as linhas cuja posição muda, num UPDATE … CASE por lote de 500 — antes era um
 * UPDATE por irmão (2 012 consultas para mover um item entre 2 000), com todos eles travados.
 */
async function numerar(db: Db, ids: readonly number[], posicao: Map<number, number>): Promise<void> {
  const mudam = ids.flatMap((id, i) => (posicao.get(id) === i ? [] : [[id, i] as const]));
  for (let k = 0; k < mudam.length; k += 500) {
    const lote = mudam.slice(k, k + 500);
    const casos = sql.join(
      lote.map(([id, i]) => sql`WHEN ${id} THEN ${i}`),
      sql` `,
    );
    const lista = sql.join(
      lote.map(([id]) => sql`${id}`),
      sql`, `,
    );
    await db.execute(
      sql`UPDATE plan_plan_items SET sort_order = CASE id ${casos} END WHERE id IN (${lista})`,
    );
  }
}

// ---------------------------------------------------------------- rotas

export const rotasDosPlanos: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;

  // ---- lista (PL18–PL20)
  app.get(
    '/planos',
    {
      config: { perm: 'planejamento:plans.view' },
      schema: { querystring: P.ConsultaListaPlanos, response: { 200: P.ListaPlanosResposta } },
    },
    async (req) => {
      const p = planPlans;
      const q = trimPhp(req.query.busca ?? '');
      const status = req.query.status ?? 'open';
      const tipo = req.query.tipo ?? '';
      const dono = intPhp(deJs(req.query.responsavel ?? ''));
      const conds: SQL[] = [isNull(p.deletedAt)];
      if (status === 'open') conds.push(inArray(p.status, ['draft', 'active']));
      else if (STATUS_PLANO.includes(status)) conds.push(eq(p.status, status as P.StatusPlano));
      if (TIPOS_PLANO.includes(tipo)) conds.push(eq(p.kind, tipo as P.TipoPlano));
      if (dono > 0) conds.push(eq(p.ownerId, dono));
      // % e _ digitados valem como curinga, como no PHP
      if (q !== '')
        conds.push(or(like(p.title, `%${q}%`), like(p.sector, `%${q}%`), like(p.description, `%${q}%`))!);
      const linhas = await db
        .select({
          id: p.id,
          titulo: p.title,
          setor: p.sector,
          tipo: p.kind,
          status: p.status,
          responsavel: sql<string | null>`(SELECT name FROM users WHERE id = ${col(p.ownerId)})`,
          inicio: p.startDate,
          fim: p.endDate,
          progresso: p.progress,
          acoesTotal:
            sql<number>`(SELECT COUNT(*) FROM plan_plan_items i WHERE i.plan_id = ${col(p.id)} AND i.kind = 'action')`.mapWith(
              Number,
            ),
          acoesFeitas:
            sql<number>`(SELECT COUNT(*) FROM plan_plan_items i WHERE i.plan_id = ${col(p.id)} AND i.kind = 'action' AND i.status = 'done')`.mapWith(
              Number,
            ),
          atrasados:
            sql<number>`(SELECT COUNT(*) FROM plan_plan_items i WHERE i.plan_id = ${col(p.id)} AND i.due_date < CURDATE() AND i.status IN ('pending','in_progress'))`.mapWith(
              Number,
            ),
        })
        .from(p)
        .where(and(...conds))
        .orderBy(desc(p.updatedAt))
        .limit(L.listaPlanos);
      const [criar, editar, excluir, exportar] = await Promise.all([
        pode(req, 'plans.create'),
        pode(req, 'plans.edit'),
        pode(req, 'plans.delete'),
        pode(req, 'plans.export'),
      ]);
      return {
        planos: linhas.map((l) => ({ ...l, inicio: l.inicio || null, fim: l.fim || null })),
        pode: { criar, editar, excluir, exportar },
      };
    },
  );

  // ---- modelos para o "Novo plano" (PL23)
  app.get(
    '/planos/modelos',
    {
      config: { perm: 'planejamento:plans.create', permPagina: 'planejamento:plans.view' },
      schema: { response: { 200: P.ModelosPlanoResposta } },
    },
    async () => {
      const t = planTemplates;
      const linhas = await db
        .select({ id: t.id, nome: t.name, descricao: t.description, icone: t.icon, data: t.data })
        .from(t)
        .where(and(eq(t.kind, 'plan'), eq(t.active, true)))
        .orderBy(asc(t.sortOrder), asc(t.name));
      return {
        modelos: linhas.map((l) => {
          const k = decodificarJsonModelo(l.data).ler('kind');
          return {
            id: l.id,
            nome: l.nome,
            descricao: l.descricao,
            icone: l.icone,
            tipoPlano: (typeof k === 'string' && TIPOS_PLANO.includes(k) ? k : 'work_plan') as P.TipoPlano,
          };
        }),
      };
    },
  );

  // ---- criar (PL24, PL26, PL27)
  app.post(
    '/planos',
    {
      config: { perm: 'planejamento:plans.create', permPagina: 'planejamento:plans.view' },
      schema: { body: P.NovoPlanoEntrada, response: { 200: P.CriadoResposta, ...erros } },
    },
    async (req, reply) => {
      const uid = usuarioId(req);
      try {
        const d = await lerPlano(db, req.body, null);
        let campos = d.campos;
        const t = planTemplates;
        const idModelo = idOuNulo(req.body.modeloId);
        const [achado] = idModelo
          ? await db
              .select({ id: t.id, kind: t.kind, active: t.active, name: t.name, data: t.data })
              .from(t)
              .where(eq(t.id, idModelo))
              .limit(1)
          : [];
        const modelo = achado && achado.kind === 'plan' && achado.active ? achado : null;
        const dados = modelo ? decodificarJsonModelo(modelo.data) : new ArrayPhp();
        const tipoModelo = dados.ler('kind');
        if (
          modelo &&
          (req.body.modeloAplicado ?? 0) !== modelo.id &&
          typeof tipoModelo === 'string' &&
          TIPOS_PLANO.includes(tipoModelo)
        ) {
          campos = { ...campos, kind: tipoModelo as P.TipoPlano };
        }
        if (modelo && modeloPassaDoCusto(paraArray(dados.ler('items'))))
          throw new Recusa(422, 'custo_grande', M.custoGrande);
        const novo = await db.transaction(async (tx) => {
          const [r] = await tx.insert(planPlans).values({
            ...campos,
            status: d.status,
            templateId: modelo ? modelo.id : null,
            createdBy: uid,
            updatedBy: uid,
          });
          if (modelo) await instanciarItens(tx, r.insertId, paraArray(dados.ler('items')), null);
          return r.insertId;
        });
        await recalcularPlano(db, novo);
        await autenticado(req).auditar('planejamento.plan_create', 'plan_plans', novo, {
          title: d.titulo,
          template_id: modelo ? modelo.id : null,
        });
        return {
          id: novo,
          tipo: 'sucesso' as const,
          mensagem: modelo ? M.planoCriadoDoModelo(modelo.name) : M.planoCriado,
        };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- página do plano (PL32–PL44)
  app.get(
    '/planos/:id',
    {
      config: { perm: 'planejamento:plans.view' },
      schema: { params: ParamId, response: { 200: P.DetalhePlanoResposta, 404: ErroApi } },
    },
    async (req, reply) => {
      const plano = await acharPlano(db, req.params.id);
      if (!plano) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.planoNaoEncontrado });
      const dia = hoje();
      const linhas = await itensDoPlano(db, plano.id);
      const itens = linhas.map((r) => itemParaTela(r, dia));
      const [editar, apagar, exportar, criarQuadro, criarDiagrama] = await Promise.all([
        pode(req, 'plans.edit'),
        pode(req, 'plans.delete'),
        pode(req, 'plans.export'),
        pode(req, 'boards.create'),
        pode(req, 'diagrams.create'),
      ]);
      return {
        plano: {
          id: plano.id,
          titulo: plano.title,
          descricao: plano.description,
          tipo: plano.kind,
          status: plano.status,
          setor: plano.sector,
          responsavel: plano.ownerName,
          inicio: plano.startDate || null,
          fim: plano.endDate || null,
          progresso: plano.progress,
        },
        itens,
        resumo: {
          acoesTotal: itens.filter((i) => i.tipo === 'action').length,
          acoesFeitas: itens.filter((i) => i.tipo === 'action' && i.status === 'done').length,
          atrasados: itens.filter((i) => i.atrasado).length,
        },
        gantt: montarGantt(plano, emPreOrdem(linhas), dia),
        hoje: dia,
        pode: {
          editar: editar && plano.status !== 'archived',
          editarDados: editar,
          arquivarExcluir: apagar,
          exportar,
          criarQuadro,
          criarDiagrama,
        },
      };
    },
  );

  // ---- o plano para o formulário de edição (PL21)
  app.get(
    '/planos/:id/edicao',
    {
      config: { perm: 'planejamento:plans.edit', permPagina: 'planejamento:plans.view' },
      schema: { params: ParamId, response: { 200: P.PlanoEmEdicao, 404: ErroApi, 409: ErroApi } },
    },
    async (req, reply) => {
      const p = await acharPlano(db, req.params.id);
      if (!p) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.planoNaoEncontrado });
      if (p.status === 'archived')
        return reply.code(409).send({ erro: 'arquivado', mensagem: M.planoArquivadoEditar });
      return {
        id: p.id,
        titulo: p.title,
        descricao: p.description,
        tipo: p.kind,
        status: p.status,
        setor: p.sector,
        responsavelId: p.ownerId,
        inicio: p.startDate || null,
        fim: p.endDate || null,
      };
    },
  );

  // ---- editar (PL25)
  app.put(
    '/planos/:id',
    {
      config: { perm: 'planejamento:plans.edit', permPagina: 'planejamento:plans.view' },
      schema: { params: ParamId, body: P.PlanoEntrada, response: { 200: P.AvisoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const p = await acharPlano(db, req.params.id);
        if (!p) throw new Recusa(404, 'nao_encontrado', M.planoNaoEncontrado);
        if (p.status === 'archived') throw new Recusa(409, 'arquivado', M.planoArquivadoEditar);
        const d = await lerPlano(db, req.body, p.status, p.ownerId);
        await db
          .update(planPlans)
          .set({ ...d.campos, status: d.status, updatedBy: usuarioId(req) })
          .where(eq(planPlans.id, p.id));
        await autenticado(req).auditar('planejamento.plan_update', 'plan_plans', p.id, { title: d.titulo });
        return { mensagem: M.planoAtualizado, tipo: 'sucesso' as const };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- mudar o status (PL30)
  app.post(
    '/planos/:id/status',
    {
      config: { perm: 'planejamento:plans.edit', permPagina: 'planejamento:plans.view' },
      schema: { params: ParamId, body: P.StatusPlanoEntrada, response: { 200: P.AvisoResposta, ...erros } },
    },
    async (req, reply) => {
      const p = await acharPlano(db, req.params.id);
      if (!p) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.planoNaoEncontrado });
      if (p.status === 'archived')
        return reply.code(409).send({ erro: 'arquivado', mensagem: M.planoArquivadoEditar });
      await db
        .update(planPlans)
        .set({ status: req.body.status, updatedBy: usuarioId(req) })
        .where(eq(planPlans.id, p.id));
      return { mensagem: M.statusAlterado(req.body.status), tipo: 'sucesso' as const };
    },
  );

  // ---- arquivar e desarquivar (PL28)
  for (const acao of ['arquivar', 'desarquivar'] as const) {
    app.post(
      `/planos/:id/${acao}`,
      {
        config: { perm: 'planejamento:plans.delete', permPagina: 'planejamento:plans.view' },
        schema: { params: ParamId, response: { 200: P.AvisoResposta, 404: ErroApi } },
      },
      async (req, reply) => {
        const p = await acharPlano(db, req.params.id);
        if (!p) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.planoNaoEncontrado });
        const arquivar = acao === 'arquivar';
        await db
          .update(planPlans)
          .set({ status: arquivar ? 'archived' : 'active', updatedBy: usuarioId(req) })
          .where(eq(planPlans.id, p.id));
        await autenticado(req).auditar(
          arquivar ? 'planejamento.plan_archive' : 'planejamento.plan_unarchive',
          'plan_plans',
          p.id,
          { title: p.title },
        );
        return { mensagem: arquivar ? M.planoArquivado : M.planoDesarquivado, tipo: 'sucesso' as const };
      },
    );
  }

  // ---- excluir: lógica (PL29; D9)
  app.delete(
    '/planos/:id',
    {
      config: { perm: 'planejamento:plans.delete', permPagina: 'planejamento:plans.view' },
      schema: { params: ParamId, response: { 200: P.AvisoResposta, 404: ErroApi } },
    },
    async (req, reply) => {
      const p = await acharPlano(db, req.params.id);
      if (!p) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.planoNaoEncontrado });
      await db
        .update(planPlans)
        .set({ deletedAt: sql`NOW()`, updatedBy: usuarioId(req) })
        .where(eq(planPlans.id, p.id));
      await autenticado(req).auditar('planejamento.plan_delete', 'plan_plans', p.id, { title: p.title });
      return { mensagem: M.planoExcluido, tipo: 'sucesso' as const };
    },
  );

  // ---- itens: ler (PL45)
  app.get(
    '/planos/:id/itens',
    {
      config: { perm: 'planejamento:plans.view' },
      schema: { params: ParamId, response: { 200: P.RespostaItens, 404: ErroApi } },
    },
    async (req, reply) => {
      const p = await acharPlano(db, req.params.id);
      if (!p) return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.planoNaoEncontrado });
      const dia = hoje();
      // o progresso GRAVADO, sem recalcular
      return {
        progresso: p.progress,
        itens: (await itensDoPlano(db, p.id)).map((r) => itemParaTela(r, dia)),
      };
    },
  );

  // ---- itens: adicionar (PL47)
  app.post(
    '/planos/:id/itens',
    {
      config: { perm: 'planejamento:plans.edit' },
      schema: { params: ParamId, body: P.NovoItemEntrada, response: { 200: P.RespostaItens, ...erros } },
    },
    async (req, reply) => {
      try {
        const plano = await planoEditavel(db, req.params.id);
        const paiId = idOuNulo(req.body.paiId);
        const titulo = trimPhp(req.body.titulo);
        let tipo = req.body.tipo ?? '';
        if (titulo === '') throw new Recusa(400, 'validacao', M.informeTituloItem);
        if (paiId) {
          const pai = await acharItem(db, paiId);
          if (pai.planId !== plano.id) throw new Recusa(400, 'validacao', M.itemPaiInvalido);
          if (!TIPOS_ITEM.includes(tipo)) tipo = P.PROXIMO_TIPO[pai.kind];
          if (pai.kind === 'task') throw new Recusa(400, 'validacao', M.tarefaSemSubitens);
        } else if (!TIPOS_ITEM.includes(tipo)) {
          tipo = 'objective';
        }
        const i = planPlanItems;
        const [max] = await db
          .select({ m: sql<number>`COALESCE(MAX(${i.sortOrder}), -1)`.mapWith(Number) })
          .from(i)
          .where(and(eq(i.planId, plano.id), paiId ? eq(i.parentId, paiId) : isNull(i.parentId)));
        const prioridade = PRIORIDADES.includes(req.body.prioridade ?? '') ? req.body.prioridade! : 'medium';
        const [r] = await db.insert(i).values({
          planId: plano.id,
          parentId: paiId,
          kind: tipo as P.TipoItem,
          title: mbSubstr(titulo, L.tituloItem),
          priority: prioridade as P.PrioridadeItem,
          sortOrder: (max?.m ?? -1) + 1,
        });
        await marcarAutor(db, plano.id, usuarioId(req));
        return await respostaItens(db, plano.id, { id: r.insertId });
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- itens: reordenar os filhos de um pai (PL53; XPL6)
  app.post(
    '/planos/:id/itens/reordenar',
    {
      config: { perm: 'planejamento:plans.edit' },
      schema: {
        params: ParamId,
        body: P.ReordenarItensEntrada,
        response: { 200: P.RespostaItens, ...erros },
      },
    },
    async (req, reply) => {
      try {
        const plano = await planoEditavel(db, req.params.id);
        const paiId = idOuNulo(req.body.paiId);
        const pedidos = listaIds(req.body.ids, L.idsReordenar);
        await db.transaction(async (tx) => {
          const irmaos = await irmaosTravados(tx, plano.id, paiId);
          const existe = new Set(irmaos.ids);
          const listados = [...new Set(pedidos.filter((id) => existe.has(id)))];
          const vistos = new Set(listados);
          const resto = irmaos.ids.filter((id) => !vistos.has(id));
          await numerar(tx, [...listados, ...resto], irmaos.posicao);
        });
        return await respostaItens(db, plano.id);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- itens: editar (PL48, PL49)
  app.put(
    '/itens/:id',
    {
      config: { perm: 'planejamento:plans.edit' },
      schema: { params: ParamId, body: P.ItemEntrada, response: { 200: P.RespostaItens, ...erros } },
    },
    async (req, reply) => {
      try {
        const uid = usuarioId(req);
        const item = await acharItem(db, req.params.id);
        const plano = await planoEditavel(db, item.planId);
        const b = req.body;
        const titulo = trimPhp(b.titulo ?? item.title);
        if (titulo === '') throw new Recusa(400, 'validacao', M.informeTituloItem);
        const status = (STATUS_ITEM.includes(b.status ?? '') ? b.status : item.status) as P.StatusItem;
        const prioridade = (
          PRIORIDADES.includes(b.prioridade ?? '') ? b.prioridade : item.priority
        ) as P.PrioridadeItem;
        const tipo = (TIPOS_ITEM.includes(b.tipo ?? '') ? b.tipo : item.kind) as P.TipoItem;
        let progresso = Math.max(0, Math.min(100, intPhp(deJs(b.progresso ?? item.progress))));
        if (status === 'done') progresso = 100;
        const resp = await usuarioMantido(db, idOuNulo(b.responsavelId), item.responsibleId);
        const custoTexto = trimPhp(texto(b.custo ?? ''));
        const custo = custoTexto !== '' ? roundPhp(paraFloat(custoTexto.replace(/,/g, '.')), 2) : null;
        if (custo !== null && Math.abs(custo) > CUSTO_MAX)
          throw new Recusa(422, 'custo_grande', M.custoGrande);
        const concluidoEm = status === 'done' ? item.completedAt || agora() : null;
        const descricao = ouNulo(trimPhp(b.descricao ?? ''));
        const como = ouNulo(trimPhp(b.como ?? ''));
        exigirCabeTexto('Por quê (justificativa)', descricao);
        exigirCabeTexto('Como (passos)', como);
        await db
          .update(planPlanItems)
          .set({
            kind: tipo,
            title: mbSubstr(titulo, L.tituloItem),
            description: descricao,
            whereText: ouNulo(cortar(b.onde ?? '', L.ondeItem)),
            howText: como,
            cost: custo !== null ? String(custo) : null,
            responsibleId: resp,
            responsibleName: resp ? null : ouNulo(cortar(b.responsavelNome ?? '', L.responsavelLivre)),
            startDate: dataOuNulo(b.inicio ?? ''),
            dueDate: dataOuNulo(b.prazo ?? ''),
            status,
            priority: prioridade,
            progress: progresso,
            indicator: ouNulo(cortar(b.indicador ?? '', L.indicadorItem)),
            completedAt: concluidoEm,
          })
          .where(eq(planPlanItems.id, item.id));
        if (resp && resp !== uid && resp !== (item.responsibleId ?? 0)) {
          await avisar(
            db,
            resp,
            M.notificacaoResponsavelItem,
            mbSubstr(titulo, L.tituloNotificacao),
            linkAntigo({ page: 'plans', action: 'view', id: plano.id }),
          );
        }
        await marcarAutor(db, plano.id, uid);
        return await respostaItens(db, plano.id);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- itens: concluir e reabrir (PL50)
  app.post(
    '/itens/:id/concluir',
    {
      config: { perm: 'planejamento:plans.edit' },
      schema: { params: ParamId, body: P.ConcluirItemEntrada, response: { 200: P.RespostaItens, ...erros } },
    },
    async (req, reply) => {
      try {
        const item = await acharItem(db, req.params.id);
        const plano = await planoEditavel(db, item.planId);
        const i = planPlanItems;
        if (req.body.concluido) {
          await db
            .update(i)
            .set({ status: 'done', progress: 100, completedAt: sql`NOW()` })
            .where(eq(i.id, item.id));
        } else {
          await db
            .update(i)
            .set({ status: 'in_progress', completedAt: null, progress: sql`LEAST(${i.progress}, 99)` })
            .where(eq(i.id, item.id));
        }
        await marcarAutor(db, plano.id, usuarioId(req));
        return await respostaItens(db, plano.id);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- itens: mover (PL52; XPL6)
  app.post(
    '/itens/:id/mover',
    {
      config: { perm: 'planejamento:plans.edit' },
      schema: { params: ParamId, body: P.MoverItemEntrada, response: { 200: P.RespostaItens, ...erros } },
    },
    async (req, reply) => {
      try {
        const item = await acharItem(db, req.params.id);
        const plano = await planoEditavel(db, item.planId);
        await db.transaction(async (tx) => {
          const irmaos = await irmaosTravados(tx, plano.id, item.parentId);
          const ids = irmaos.ids;
          const pos = ids.indexOf(item.id);
          if (pos < 0) return;
          const troca = req.body.direcao === 'up' ? pos - 1 : pos + 1;
          if (troca >= 0 && troca < ids.length) [ids[pos], ids[troca]] = [ids[troca]!, ids[pos]!];
          await numerar(tx, ids, irmaos.posicao);
        });
        return await respostaItens(db, plano.id);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- itens: excluir a subárvore (PL51)
  app.delete(
    '/itens/:id',
    {
      config: { perm: 'planejamento:plans.edit' },
      schema: { params: ParamId, response: { 200: P.RespostaItens, ...erros } },
    },
    async (req, reply) => {
      try {
        const item = await acharItem(db, req.params.id);
        const plano = await planoEditavel(db, item.planId);
        await db.delete(planPlanItems).where(eq(planPlanItems.id, item.id));
        await autenticado(req).auditar('planejamento.plan_item_delete', 'plan_plan_items', item.id, {
          plan_id: plano.id,
          title: item.title,
        });
        return await respostaItens(db, plano.id);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );
};
