/**
 * Quadros Kanban/Scrum, colunas, cartões, checklist e comentários — porte de
 * pages/boards.php e da parte de quadros de pages/api.php
 * (docs/porte-planejamento.md, PL69–PL107).
 *
 * A privacidade (PL69) vale em TODAS as rotas daqui: quadro privado só para
 * o criador, os membros e quem tem boards.delete — e sempre com boards.view,
 * como o plan_board_can_view do PHP. Quem não vê recebe "não encontrado".
 *
 * Divergências aplicadas aqui: XPL3 (notificação só a quem vê o quadro), XPL6
 * (mover e reordenar numa transação com trava e numeração completa), XPL7
 * (tetos das etiquetas e dos textos), XPL9 (a sincronização não escreve em
 * plano arquivado ou excluído), XPL17 (exclusão física com `confirmar` e o
 * resumo do que será apagado).
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  planBoardCards,
  planBoardColumns,
  planBoardMembers,
  planBoards,
  planCardComments,
  planPlanItems,
  planPlans,
  planTemplates,
  users,
  type Db,
} from '@unificar/db';
import {
  ArrayPhp,
  codificarValorPhp,
  decodificarJsonModelo,
  deJs,
  ehArray,
  intPhp,
  mbSubstr,
  normalizarModeloQuadro,
  paraTexto,
  trimPhp,
  vazio,
  type ModeloQuadro,
} from '@unificar/diagramas';
import { ErroApi, ParamId, Planejamento as P } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { jsonComoPhp } from '../../nucleo/auditoria';
import {
  agora,
  avisar,
  col,
  corOuNulo,
  dataOuNulo,
  etiquetas,
  etiquetasDaEntrada,
  exigirCabemEtiquetas,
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
  usuariosAtivos,
} from './comum';
import { recalcularPlano } from './progresso';

const TIPOS_QUADRO = Object.keys(P.ROTULOS_TIPO_QUADRO);
const PRIORIDADES_CARTAO = Object.keys(P.ROTULOS_PRIORIDADE_CARTAO);
const erros = { 400: ErroApi, 403: ErroApi, 404: ErroApi, 409: ErroApi, 422: ErroApi } as const;

// ---------------------------------------------------------------- quadro e privacidade

export interface QuadroLinha {
  id: number;
  name: string;
  description: string | null;
  kind: P.TipoQuadro;
  isPrivate: boolean;
  usePoints: boolean;
  sprintDays: number | null;
  sprintStart: string | null;
  labels: string | null;
  planId: number | null;
  createdBy: number | null;
  archivedAt: string | null;
  planTitle: string | null;
}

/** plan_find_board: o quadro com o título do plano ligado (mesmo excluído: PDP10). */
export async function acharQuadro(db: Db, id: number): Promise<QuadroLinha | null> {
  if (id <= 0) return null;
  const b = planBoards;
  const [r] = await db
    .select({
      id: b.id,
      name: b.name,
      description: b.description,
      kind: b.kind,
      isPrivate: b.isPrivate,
      usePoints: b.usePoints,
      sprintDays: b.sprintDays,
      sprintStart: b.sprintStart,
      labels: b.labels,
      planId: b.planId,
      createdBy: b.createdBy,
      archivedAt: b.archivedAt,
      planTitle: sql<string | null>`(SELECT title FROM plan_plans WHERE id = ${col(b.planId)})`,
    })
    .from(b)
    .where(eq(b.id, id))
    .limit(1);
  return r ?? null;
}

/**
 * plan_board_can_view para uma pessoa qualquer (a da sessão ou o destinatário
 * de uma notificação, XPL3): boards.view e, se privado, criador, membro ou
 * boards.delete.
 */
export async function veQuadro(
  db: Db,
  permissoes: { pode(uid: number, modulo: string, chave: string): Promise<boolean> },
  uid: number,
  q: Pick<QuadroLinha, 'id' | 'isPrivate' | 'createdBy'>,
): Promise<boolean> {
  if (!(await permissoes.pode(uid, 'planejamento', 'boards.view'))) return false;
  if (!q.isPrivate) return true;
  if (uid === (q.createdBy ?? 0)) return true;
  const [m] = await db
    .select({ u: planBoardMembers.userId })
    .from(planBoardMembers)
    .where(and(eq(planBoardMembers.boardId, q.id), eq(planBoardMembers.userId, uid)))
    .limit(1);
  if (m) return true;
  return permissoes.pode(uid, 'planejamento', 'boards.delete');
}

/** Condição SQL da privacidade (plan_boards_visible) para a pessoa `uid`. */
export function sqlQuadroVisivel(uid: number): SQL {
  return sql`(${planBoards.isPrivate} = 0 OR ${planBoards.createdBy} = ${uid}
    OR EXISTS (SELECT 1 FROM plan_board_members m WHERE m.board_id = ${planBoards.id} AND m.user_id = ${uid}))`;
}

/** plan_boards_visible($archived, $scope): até 300, por updated_at desc. */
export async function quadrosVisiveis(
  db: Db,
  uid: number,
  verTodos: boolean,
  arquivados: boolean,
  escopo: string,
) {
  const b = planBoards;
  const conds: SQL[] = [arquivados ? isNotNull(b.archivedAt) : isNull(b.archivedAt)];
  if (!verTodos) conds.push(sqlQuadroVisivel(uid));
  if (escopo === 'mine') {
    conds.push(
      sql`(${col(b.createdBy)} = ${uid} OR EXISTS (SELECT 1 FROM plan_board_members m2 WHERE m2.board_id = ${col(b.id)} AND m2.user_id = ${uid}))`,
    );
  } else if (escopo === 'public') {
    conds.push(eq(b.isPrivate, false));
  }
  return db
    .select({
      id: b.id,
      nome: b.name,
      descricao: b.description,
      tipo: b.kind,
      privado: b.isPrivate,
      arquivado: sql<number>`${b.archivedAt} IS NOT NULL`.mapWith((v) => Boolean(Number(v))),
      planoTitulo: sql<string | null>`(SELECT title FROM plan_plans p WHERE p.id = ${col(b.planId)})`,
      criador: sql<string | null>`(SELECT name FROM users u WHERE u.id = ${col(b.createdBy)})`,
      atualizadoEm: b.updatedAt,
      cartoesTotal:
        sql<number>`(SELECT COUNT(*) FROM plan_board_cards c WHERE c.board_id = ${col(b.id)})`.mapWith(
          Number,
        ),
      cartoesFeitos:
        sql<number>`(SELECT COUNT(*) FROM plan_board_cards c JOIN plan_board_columns col ON col.id = c.column_id WHERE c.board_id = ${col(b.id)} AND col.is_done = 1)`.mapWith(
          Number,
        ),
      membros:
        sql<number>`(SELECT COUNT(*) FROM plan_board_members m3 WHERE m3.board_id = ${col(b.id)})`.mapWith(
          Number,
        ),
    })
    .from(b)
    .where(and(...conds))
    .orderBy(desc(b.updatedAt))
    .limit(L.listaQuadros);
}

// ---------------------------------------------------------------- estado

/** plan_card_to_array. */
function cartaoParaTela(c: Awaited<ReturnType<typeof cartoesDoQuadro>>[number], dia: string): P.CartaoQuadro {
  const lista: P.ItemChecklist[] = [];
  for (const ck of decodificarJsonModelo(c.checklist).valores()) {
    if (ehArray(ck) && ck.definido('text'))
      lista.push({ texto: paraTexto(ck.ler('text')), feito: !vazio(ck.ler('done')) });
  }
  return {
    id: c.id,
    quadroId: c.boardId,
    colunaId: c.columnId,
    titulo: c.title,
    descricao: c.description ?? '',
    responsavelId: c.assigneeId,
    responsavelNome: c.assigneeName ?? '',
    prioridade: c.priority,
    pontos: c.points,
    etiquetas: etiquetas(c.labels ?? ''),
    cor: c.color || null,
    prazo: c.dueDate || null,
    checklist: lista,
    itemPlanoId: c.planItemId,
    itemPlanoTitulo: c.planItemTitle ?? '',
    ordem: c.sortOrder,
    concluidoEm: c.completedAt || null,
    comentarios: c.comentarios,
    atrasado: !c.completedAt && Boolean(c.dueDate) && c.dueDate! < dia,
    criadoEm: c.createdAt,
  };
}

function cartoesDoQuadro(db: Db, quadroId: number, cartaoId?: number) {
  const c = planBoardCards;
  return db
    .select({
      id: c.id,
      boardId: c.boardId,
      columnId: c.columnId,
      title: c.title,
      description: c.description,
      assigneeId: c.assigneeId,
      assigneeName: users.name,
      priority: c.priority,
      points: c.points,
      labels: c.labels,
      color: c.color,
      dueDate: c.dueDate,
      checklist: c.checklist,
      planItemId: c.planItemId,
      planItemTitle: planPlanItems.title,
      sortOrder: c.sortOrder,
      completedAt: c.completedAt,
      createdAt: c.createdAt,
      createdBy: c.createdBy,
      comentarios:
        sql<number>`(SELECT COUNT(*) FROM plan_card_comments cc WHERE cc.card_id = ${col(c.id)})`.mapWith(
          Number,
        ),
    })
    .from(c)
    .leftJoin(users, eq(users.id, c.assigneeId))
    .leftJoin(planPlanItems, eq(planPlanItems.id, c.planItemId))
    .where(cartaoId ? eq(c.id, cartaoId) : eq(c.boardId, quadroId))
    .orderBy(asc(c.sortOrder), asc(c.id));
}

async function colunasDoQuadro(db: Db, quadroId: number) {
  const k = planBoardColumns;
  return db.select().from(k).where(eq(k.boardId, quadroId)).orderBy(asc(k.sortOrder), asc(k.id));
}

/** plan_board_state: colunas e cartões. */
export async function estadoDoQuadro(db: Db, quadroId: number): Promise<P.EstadoQuadro> {
  const dia = hoje();
  const [colunas, cartoes] = await Promise.all([
    colunasDoQuadro(db, quadroId),
    cartoesDoQuadro(db, quadroId),
  ]);
  return {
    colunas: colunas.map((c) => ({
      id: c.id,
      nome: c.name,
      cor: c.color || null,
      wip: c.wipLimit,
      concluida: c.isDone,
      ordem: c.sortOrder,
    })),
    cartoes: cartoes.map((c) => cartaoParaTela(c, dia)),
  };
}

/** Burndown (boards.php:290-337): o que resta ao fim de cada dia da sprint, até hoje. */
export function burndown(q: QuadroLinha, cartoes: readonly P.CartaoQuadro[], dia: string): P.Burndown {
  if (q.kind !== 'scrum' || !q.sprintStart || !q.sprintDays) return null;
  const total = cartoes.reduce((s, c) => s + (c.pontos ?? 0), 0);
  const ini = Date.UTC(
    Number(q.sprintStart.slice(0, 4)),
    Number(q.sprintStart.slice(5, 7)) - 1,
    Number(q.sprintStart.slice(8, 10)),
  );
  const restantes: number[] = [];
  for (let d = 0; d <= q.sprintDays; d++) {
    const data = new Date(ini + d * 86400000).toISOString().slice(0, 10);
    if (data > dia) break;
    const fimDoDia = `${data} 23:59:59`;
    let feitos = 0;
    for (const c of cartoes) if (c.concluidoEm && c.concluidoEm <= fimDoDia) feitos += c.pontos ?? 0;
    restantes.push(Math.max(0, total - feitos));
  }
  return { inicio: q.sprintStart, dias: q.sprintDays, totalPontos: total, restantes };
}

// ---------------------------------------------------------------- formulário do quadro

interface DadosQuadro {
  nome: string;
  campos: {
    name: string;
    description: string | null;
    kind: P.TipoQuadro;
    isPrivate: boolean;
    usePoints: boolean;
    sprintDays: number | null;
    sprintStart: string | null;
    labels: string | null;
    planId: number | null;
  };
  membros: number[];
  etiquetasLidas: string[];
}

async function lerQuadro(db: Db, b: P.QuadroEntrada): Promise<DadosQuadro> {
  const nome = trimPhp(b.nome);
  if (nome === '') throw new Recusa(422, 'validacao', M.informeNomeQuadro);
  const tipo = (TIPOS_QUADRO.includes(b.tipo ?? '') ? b.tipo : 'kanban') as P.TipoQuadro;
  let sprint: number | null = intPhp(deJs(b.sprintDias ?? 0)) || null;
  sprint = sprint ? Math.max(1, Math.min(L.sprintDiasMax, sprint)) : null;
  let planoId = idOuNulo(b.planoId);
  if (planoId) {
    const [p] = await db
      .select({ id: planPlans.id })
      .from(planPlans)
      .where(and(eq(planPlans.id, planoId), isNull(planPlans.deletedAt)))
      .limit(1);
    if (!p) planoId = null;
  }
  const descricao = ouNulo(trimPhp(b.descricao ?? ''));
  exigirCabeTexto('Descrição', descricao);
  const lidas = etiquetasDaEntrada(b.etiquetas);
  return {
    nome,
    campos: {
      name: mbSubstr(nome, L.nomeQuadro),
      description: descricao,
      kind: tipo,
      isPrivate: Boolean(b.privado),
      usePoints: Boolean(b.usaPontos),
      sprintDays: sprint,
      sprintStart: dataOuNulo(b.sprintInicio ?? ''),
      labels: lidas.length > 0 ? lidas.join(',') : null,
      planId: planoId,
    },
    membros: listaIds(b.membros, L.membros),
    etiquetasLidas: lidas,
  };
}

/**
 * $saveMembers: apaga e grava os ativos da lista mais o dono. XPL38 (decisão do dono de
 * 23/12/2026): quem já era membro continua membro mesmo inativo, se continuar na lista
 * (desmarcado, sai); um inativo NOVO na lista é ignorado, como no PHP.
 *
 * seg2-02: num quadro novo não há o que apagar — o DELETE vazio, dentro da transação da
 * criação, travava o intervalo do fim do índice (REPEATABLE READ) e duas criações ao mesmo
 * tempo se bloqueavam nos INSERTs (impasse 1213 → 500; o PHP faz igual). Na criação, só um
 * INSERT IGNORE com todas as linhas. Na edição (sem transação, como no PHP), apaga e grava.
 */
async function gravarMembros(
  db: Db,
  quadroId: number,
  membros: number[],
  dono: number,
  novo = false,
): Promise<void> {
  const atuais = new Set(
    novo
      ? []
      : (
          await db
            .select({ u: planBoardMembers.userId })
            .from(planBoardMembers)
            .where(eq(planBoardMembers.boardId, quadroId))
        ).map((m) => m.u),
  );
  if (!novo) await db.delete(planBoardMembers).where(eq(planBoardMembers.boardId, quadroId));
  const todos = [...membros, dono].filter((m, i, l) => l.indexOf(m) === i);
  if (todos.length === 0) return;
  const ativos = new Set(
    (
      await db
        .select({ id: users.id })
        .from(users)
        .where(and(inArray(users.id, todos), eq(users.active, true)))
    ).map((u) => u.id),
  );
  const linhas = todos.filter((m) => ativos.has(m) || atuais.has(m));
  if (linhas.length === 0) return;
  await db.execute(
    sql`INSERT IGNORE INTO plan_board_members (board_id, user_id, role) VALUES ${sql.join(
      linhas.map((m) => sql`(${quadroId}, ${m}, ${m === dono ? 'owner' : 'member'})`),
      sql`, `,
    )}`,
  );
}

/** plan_board_create_columns: as do modelo ou as 3 padrão. */
async function criarColunas(db: Db, quadroId: number, colunas: ModeloQuadro['columns']): Promise<void> {
  const lista = colunas.length > 0 ? colunas : P.COLUNAS_PADRAO_QUADRO.map((c) => ({ ...c }));
  let ordem = 0;
  for (const c of lista) {
    await db.insert(planBoardColumns).values({
      boardId: quadroId,
      name: mbSubstr(c.name, L.nomeColuna),
      color: corOuNulo(c.color ?? ''),
      wipLimit: c.wip_limit ?? 0,
      isDone: Boolean(c.is_done),
      sortOrder: ordem++,
    });
  }
}

// ---------------------------------------------------------------- cartões: apoio

/** plan_api_board($id, $perm): visível e, para escrever, não arquivado. */
async function quadroDaApi(
  req: Parameters<typeof autenticado>[0],
  db: Db,
  id: number,
  escrita: boolean,
): Promise<QuadroLinha> {
  const q = await acharQuadro(db, id);
  const ctx = autenticado(req);
  if (!q || !(await veQuadro(db, ctx.permissoes, ctx.usuario.id, q))) {
    throw new Recusa(404, 'nao_encontrado', M.quadroNaoEncontrado);
  }
  if (escrita && q.archivedAt) throw new Recusa(409, 'arquivado', M.quadroArquivadoAlterar);
  return q;
}

async function acharCartao(db: Db, id: number) {
  const [c] = id > 0 ? await db.select().from(planBoardCards).where(eq(planBoardCards.id, id)).limit(1) : [];
  if (!c) throw new Recusa(404, 'nao_encontrado', M.cartaoNaoEncontrado);
  return c;
}

async function acharColuna(db: Db, id: number, quadroId?: number) {
  const k = planBoardColumns;
  const [c] = await db
    .select()
    .from(k)
    .where(quadroId === undefined ? eq(k.id, id) : and(eq(k.id, id), eq(k.boardId, quadroId)))
    .limit(1);
  return c ?? null;
}

const tocarQuadro = (db: Db, id: number) =>
  db
    .update(planBoards)
    .set({ updatedAt: sql`NOW()` })
    .where(eq(planBoards.id, id));

/**
 * plan_api_sync_linked_item: a ação ligada acompanha a coluna concluída — só
 * com plans.edit; XPL9: plano arquivado ou excluído não muda.
 */
async function sincronizarItem(
  req: Parameters<typeof autenticado>[0],
  db: Db,
  itemId: number | null,
  agoraFeito: boolean,
): Promise<void> {
  if (!itemId || !(await pode(req, 'plans.edit'))) return;
  const [it] = await db
    .select({
      id: planPlanItems.id,
      planId: planPlanItems.planId,
      status: planPlanItems.status,
      planoStatus: planPlans.status,
      excluido: planPlans.deletedAt,
    })
    .from(planPlanItems)
    .innerJoin(planPlans, eq(planPlans.id, planPlanItems.planId))
    .where(eq(planPlanItems.id, itemId))
    .limit(1);
  if (!it || it.planoStatus === 'archived' || it.excluido) return;
  if (agoraFeito && it.status !== 'done') {
    await db
      .update(planPlanItems)
      .set({ status: 'done', progress: 100, completedAt: sql`NOW()` })
      .where(eq(planPlanItems.id, it.id));
  } else if (!agoraFeito && it.status === 'done') {
    await db
      .update(planPlanItems)
      .set({ status: 'in_progress', completedAt: null })
      .where(eq(planPlanItems.id, it.id));
  } else {
    return;
  }
  await recalcularPlano(db, it.planId);
}

/** XPL3: a notificação do cartão só vai a quem vê o quadro (o título e o nome do quadro são dele). */
async function avisarSeVe(
  req: Parameters<typeof autenticado>[0],
  db: Db,
  q: QuadroLinha,
  destino: number,
  titulo: string,
  msg: string,
  cartaoId: number,
) {
  const ctx = autenticado(req);
  if (!(await veQuadro(db, ctx.permissoes, destino, q))) return;
  await avisar(
    db,
    destino,
    titulo,
    msg,
    linkAntigo({ page: 'boards', action: 'view', id: q.id, card: cartaoId }),
  );
}

async function comentariosDoCartao(db: Db, cartaoId: number): Promise<P.ComentarioCartao[]> {
  const c = planCardComments;
  const linhas = await db
    .select({ id: c.id, autor: users.name, texto: c.body, criadoEm: c.createdAt })
    .from(c)
    .leftJoin(users, eq(users.id, c.userId))
    .where(eq(c.cardId, cartaoId))
    .orderBy(asc(c.createdAt), asc(c.id));
  return linhas.map((l) => ({
    id: Number(l.id),
    autor: l.autor ?? '—',
    texto: l.texto,
    criadoEm: l.criadoEm,
  }));
}

/**
 * Trava as linhas e numera: os listados primeiro (na ordem da lista), o resto depois, na ordem
 * atual (XPL6). Só grava as linhas cuja posição muda, num UPDATE por lote de 500 (§16.7: uma
 * consulta por cartão fazia 215 consultas ao mover num quadro de 1 000 cartões).
 */
async function numerarComTrava(
  db: Db,
  tabela: 'plan_board_cards' | 'plan_board_columns',
  onde: SQL,
  pedidos: readonly number[],
): Promise<void> {
  const [linhas] = (await db.execute(
    sql`SELECT id, sort_order AS ordem FROM ${sql.raw(tabela)} WHERE ${onde} ORDER BY sort_order, id FOR UPDATE`,
  )) as unknown as [{ id: number; ordem: number }[]];
  const atuais = linhas.map((l) => Number(l.id));
  const posicao = new Map(linhas.map((l) => [Number(l.id), Number(l.ordem)]));
  const existe = new Set(atuais);
  const listados = [...new Set(pedidos.filter((id) => existe.has(id)))];
  const vistos = new Set(listados);
  const ordem = [...listados, ...atuais.filter((id) => !vistos.has(id))];
  const mudam = ordem.flatMap((id, i) => (posicao.get(id) === i ? [] : [[id, i] as const]));
  for (let k = 0; k < mudam.length; k += 500) {
    const lote = mudam.slice(k, k + 500);
    const casos = sql.join(
      lote.map(([id, i]) => sql`WHEN ${id} THEN ${i}`),
      sql` `,
    );
    const ids = sql.join(
      lote.map(([id]) => sql`${id}`),
      sql`, `,
    );
    await db.execute(
      sql`UPDATE ${sql.raw(tabela)} SET sort_order = CASE id ${casos} END WHERE id IN (${ids})`,
    );
  }
}

/**
 * carga1-03: trava a linha do quadro antes de mexer na ordem dos cartões ou das colunas. Mover um
 * cartão para a coluna X (UPDATE do cartão e depois a trava dos cartões de X) enquanto outra pessoa
 * reordena X (a trava dos cartões de X, que inclui o dela) fazia um ciclo de travas: o InnoDB
 * desfazia uma das duas (1213) e a pessoa recebia 500. Com o quadro travado primeiro, os gestos do
 * mesmo quadro passam um de cada vez, sempre na mesma ordem.
 */
async function travarQuadro(db: Db, quadroId: number): Promise<void> {
  await db.execute(sql`SELECT id FROM plan_boards WHERE id = ${quadroId} FOR UPDATE`);
}

const ParamColuna = z.object({ id: z.coerce.number().int().positive().max(4294967295) });

// ---------------------------------------------------------------- rotas

export const rotasDosQuadros: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;

  const resposta = async (
    quadroId: number,
    extra: Partial<P.RespostaQuadro> = {},
  ): Promise<P.RespostaQuadro> => ({
    ...(await estadoDoQuadro(db, quadroId)),
    ...extra,
  });

  // ---- lista (PL70)
  app.get(
    '/quadros',
    {
      config: { perm: 'planejamento:boards.view' },
      schema: { querystring: P.ConsultaListaQuadros, response: { 200: P.ListaQuadrosResposta } },
    },
    async (req) => {
      const e = req.query.escopo ?? '';
      const escopo = (['all', 'mine', 'public', 'archived'].includes(e) ? e : 'all') as P.EscopoQuadros;
      const verTodos = await pode(req, 'boards.delete');
      const linhas = await quadrosVisiveis(
        db,
        usuarioId(req),
        verTodos,
        escopo === 'archived',
        escopo === 'archived' ? 'all' : escopo,
      );
      const [criar, configurar] = await Promise.all([pode(req, 'boards.create'), pode(req, 'boards.edit')]);
      return { escopo, quadros: linhas, pode: { criar, configurar, arquivarExcluir: verTodos } };
    },
  );

  // ---- modelos para o "Novo quadro" (PL73)
  app.get(
    '/quadros/modelos',
    {
      config: { perm: 'planejamento:boards.create', permPagina: 'planejamento:boards.view' },
      schema: { response: { 200: P.ModelosQuadroResposta } },
    },
    async () => {
      const t = planTemplates;
      const linhas = await db
        .select({ id: t.id, nome: t.name, descricao: t.description, icone: t.icon, data: t.data })
        .from(t)
        .where(and(eq(t.kind, 'board'), eq(t.active, true)))
        .orderBy(asc(t.sortOrder), asc(t.name));
      // O select "Plano de trabalho vinculado" do formulário novo (boards.php:157).
      const planos = await db
        .select({ id: planPlans.id, titulo: planPlans.title })
        .from(planPlans)
        .where(and(isNull(planPlans.deletedAt), ne(planPlans.status, 'archived')))
        .orderBy(asc(planPlans.title))
        .limit(L.planosNoSelect);
      return {
        planos,
        modelos: linhas.map((l) => {
          const d = normalizarModeloQuadro(decodificarJsonModelo(l.data));
          return {
            id: l.id,
            nome: l.nome,
            descricao: l.descricao,
            icone: l.icone,
            tipo: d.kind as P.TipoQuadro,
            etiquetas: d.labels.join(', '),
            pontos: d.points,
            sprintDias: d.sprint_days ?? 0,
          };
        }),
      };
    },
  );

  // ---- criar (PL74–PL77)
  app.post(
    '/quadros',
    {
      config: { perm: 'planejamento:boards.create', permPagina: 'planejamento:boards.view' },
      schema: { body: P.NovoQuadroEntrada, response: { 200: P.CriadoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const uid = usuarioId(req);
        const d = await lerQuadro(db, req.body);
        const campos = { ...d.campos };
        const t = planTemplates;
        const idModelo = idOuNulo(req.body.modeloId);
        const [achado] = idModelo
          ? await db
              .select({ id: t.id, kind: t.kind, active: t.active, name: t.name, data: t.data })
              .from(t)
              .where(eq(t.id, idModelo))
              .limit(1)
          : [];
        const modelo = achado && achado.kind === 'board' && achado.active ? achado : null;
        const dm = modelo ? normalizarModeloQuadro(decodificarJsonModelo(modelo.data)) : null;
        if (modelo && dm && (req.body.modeloAplicado ?? 0) !== modelo.id) {
          campos.kind = dm.kind as P.TipoQuadro;
          campos.usePoints = dm.points;
          campos.sprintDays = dm.sprint_days ? dm.sprint_days : campos.sprintDays;
          const lbl = d.etiquetasLidas.length > 0 ? d.etiquetasLidas : dm.labels;
          campos.labels = lbl.length > 0 ? lbl.join(',') : null;
        }
        exigirCabemEtiquetas(campos.labels, L.colunaEtiquetasQuadro);
        const novo = await db.transaction(async (tx) => {
          const t2 = tx as unknown as Db;
          const [r] = await t2
            .insert(planBoards)
            .values({ ...campos, templateId: modelo ? modelo.id : null, createdBy: uid });
          await criarColunas(t2, r.insertId, dm?.columns ?? []);
          await gravarMembros(t2, r.insertId, d.membros, uid, true);
          return r.insertId;
        });
        await autenticado(req).auditar('planejamento.board_create', 'plan_boards', novo, {
          name: d.nome,
          template_id: modelo ? modelo.id : null,
        });
        return {
          id: novo,
          tipo: 'sucesso' as const,
          mensagem: modelo ? M.quadroCriadoDoModelo(modelo.name) : M.quadroCriado,
        };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- tela do quadro (PL81–PL91)
  app.get(
    '/quadros/:id',
    {
      config: { perm: 'planejamento:boards.view' },
      schema: { params: ParamId, response: { 200: P.DetalheQuadroResposta, 404: ErroApi } },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const q = await acharQuadro(db, req.params.id);
      if (!q || !(await veQuadro(db, ctx.permissoes, ctx.usuario.id, q))) {
        return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.quadroNaoEncontradoOuSemAcesso });
      }
      const dia = hoje();
      const estado = await estadoDoQuadro(db, q.id);
      const [cartoes, configurar, arquivarExcluir, vincularPlano] = await Promise.all([
        pode(req, 'boards.cards'),
        pode(req, 'boards.edit'),
        pode(req, 'boards.delete'),
        pode(req, 'plans.view'),
      ]);
      const membros = await db
        .select({
          usuarioId: planBoardMembers.userId,
          nome: users.name,
          papel: planBoardMembers.role,
          ativo: users.active,
        })
        .from(planBoardMembers)
        .innerJoin(users, eq(users.id, planBoardMembers.userId))
        .where(eq(planBoardMembers.boardId, q.id))
        .orderBy(asc(users.name));
      let vinculaveis: P.ItemVinculavel[] = [];
      if (vincularPlano) {
        const i = planPlanItems;
        const p = planPlans;
        vinculaveis = await db
          .select({ id: i.id, titulo: i.title, planoTitulo: p.title, tipo: i.kind })
          .from(i)
          .innerJoin(p, eq(p.id, i.planId))
          .where(
            and(
              isNull(p.deletedAt),
              inArray(i.kind, ['action', 'task']),
              q.planId ? eq(p.id, q.planId) : inArray(p.status, ['draft', 'active']),
            ),
          )
          .orderBy(asc(p.title), asc(i.sortOrder), asc(i.id))
          .limit(L.acoesVinculaveis);
      }
      const total = estado.cartoes.reduce((s, c) => s + (c.pontos ?? 0), 0);
      const feitos = estado.cartoes.reduce((s, c) => s + (c.concluidoEm ? (c.pontos ?? 0) : 0), 0);
      return {
        ...estado,
        quadro: {
          id: q.id,
          nome: q.name,
          descricao: q.description,
          tipo: q.kind,
          privado: q.isPrivate,
          arquivado: Boolean(q.archivedAt),
          usaPontos: q.usePoints,
          sprintDias: q.sprintDays,
          sprintInicio: q.sprintStart || null,
          planoId: q.planId,
          planoTitulo: q.planTitle,
        },
        etiquetas: etiquetas(q.labels ?? ''),
        // XPL38: o membro que ficou inativo continua membro e vem marcado (o filtro de
        // responsável da tela o mostra como "(inativo)"; o PHP o lista sem marca).
        membros: membros.map((m) => ({
          usuarioId: m.usuarioId,
          nome: m.nome ?? '',
          papel: m.papel,
          ...(m.ativo ? {} : { inativo: true as const }),
        })),
        // XPL38: os responsáveis já gravados nos cartões entram mesmo inativos (marcados).
        usuarios: await usuariosAtivos(
          db,
          estado.cartoes.map((c) => c.responsavelId),
        ),
        itensVinculaveis: vinculaveis,
        burndown: burndown(q, estado.cartoes, dia),
        pontos: { total, feitos },
        usuarioId: ctx.usuario.id,
        hoje: dia,
        pode: {
          cartoes: cartoes && !q.archivedAt,
          configurar: configurar && !q.archivedAt,
          arquivarExcluir,
          vincularPlano,
        },
      };
    },
  );

  // ---- estado (board_state)
  app.get(
    '/quadros/:id/estado',
    {
      config: { perm: 'planejamento:boards.view' },
      schema: { params: ParamId, response: { 200: P.EstadoQuadro, 404: ErroApi } },
    },
    async (req, reply) => {
      try {
        const q = await quadroDaApi(req, db, req.params.id, false);
        return await estadoDoQuadro(db, q.id);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- configurar: dados do formulário (PL71–PL73)
  app.get(
    '/quadros/:id/configuracao',
    {
      config: { perm: 'planejamento:boards.edit', permPagina: 'planejamento:boards.view' },
      schema: {
        params: ParamId,
        response: { 200: P.ConfiguracaoQuadroResposta, 404: ErroApi, 409: ErroApi },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const q = await acharQuadro(db, req.params.id);
      if (!q || !(await veQuadro(db, ctx.permissoes, ctx.usuario.id, q))) {
        return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.quadroNaoEncontrado });
      }
      if (q.archivedAt)
        return reply.code(409).send({ erro: 'arquivado', mensagem: M.quadroArquivadoConfigurar });
      const membros = await db
        .select({ u: planBoardMembers.userId })
        .from(planBoardMembers)
        .where(eq(planBoardMembers.boardId, q.id));
      const planos = await db
        .select({ id: planPlans.id, titulo: planPlans.title })
        .from(planPlans)
        .where(and(isNull(planPlans.deletedAt), ne(planPlans.status, 'archived')))
        .orderBy(asc(planPlans.title))
        .limit(L.planosNoSelect);
      return {
        quadro: {
          id: q.id,
          nome: q.name,
          descricao: q.description,
          tipo: q.kind,
          privado: q.isPrivate,
          usaPontos: q.usePoints,
          sprintDias: q.sprintDays,
          sprintInicio: q.sprintStart || null,
          etiquetas: q.labels,
          planoId: q.planId,
        },
        membros: membros.map((m) => m.u),
        // XPL38: os membros atuais entram mesmo inativos (marcados), para continuar membros.
        usuarios: await usuariosAtivos(
          db,
          membros.map((m) => m.u),
        ),
        planos,
      };
    },
  );

  // ---- configurar: gravar (PL74, PL76, PL77)
  app.put(
    '/quadros/:id',
    {
      config: { perm: 'planejamento:boards.edit', permPagina: 'planejamento:boards.view' },
      schema: { params: ParamId, body: P.QuadroEntrada, response: { 200: P.AvisoResposta, ...erros } },
    },
    async (req, reply) => {
      try {
        const ctx = autenticado(req);
        const q = await acharQuadro(db, req.params.id);
        if (!q || !(await veQuadro(db, ctx.permissoes, ctx.usuario.id, q))) {
          throw new Recusa(404, 'nao_encontrado', M.quadroNaoEncontrado);
        }
        if (q.archivedAt) throw new Recusa(409, 'arquivado', M.quadroArquivadoConfigurar);
        const d = await lerQuadro(db, req.body);
        exigirCabemEtiquetas(d.campos.labels, L.colunaEtiquetasQuadro);
        await db.update(planBoards).set(d.campos).where(eq(planBoards.id, q.id));
        await gravarMembros(db, q.id, d.membros, q.createdBy || ctx.usuario.id);
        await ctx.auditar('planejamento.board_update', 'plan_boards', q.id, { name: d.nome });
        return { mensagem: M.quadroAtualizado, tipo: 'sucesso' as const };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- arquivar e desarquivar (PL78)
  for (const acao of ['arquivar', 'desarquivar'] as const) {
    app.post(
      `/quadros/:id/${acao}`,
      {
        config: { perm: 'planejamento:boards.delete', permPagina: 'planejamento:boards.view' },
        schema: { params: ParamId, response: { 200: P.AvisoResposta, 404: ErroApi } },
      },
      async (req, reply) => {
        const ctx = autenticado(req);
        const q = await acharQuadro(db, req.params.id);
        if (!q || !(await veQuadro(db, ctx.permissoes, ctx.usuario.id, q))) {
          return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.quadroNaoEncontrado });
        }
        const arquivar = acao === 'arquivar';
        await db
          .update(planBoards)
          .set({ archivedAt: arquivar ? sql`NOW()` : null })
          .where(eq(planBoards.id, q.id));
        await ctx.auditar(
          arquivar ? 'planejamento.board_archive' : 'planejamento.board_unarchive',
          'plan_boards',
          q.id,
          {
            name: q.name,
          },
        );
        return { mensagem: arquivar ? M.quadroArquivado : M.quadroDesarquivado, tipo: 'sucesso' as const };
      },
    );
  }

  // ---- o que a exclusão física leva junto (XPL17)
  app.get(
    '/quadros/:id/exclusao',
    {
      config: { perm: 'planejamento:boards.delete', permPagina: 'planejamento:boards.view' },
      schema: { params: ParamId, response: { 200: P.ExclusaoQuadroResumo, 404: ErroApi } },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const q = await acharQuadro(db, req.params.id);
      if (!q || !(await veQuadro(db, ctx.permissoes, ctx.usuario.id, q))) {
        return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.quadroNaoEncontrado });
      }
      const [r] = (await db.execute(sql`SELECT
          (SELECT COUNT(*) FROM plan_board_columns WHERE board_id = ${q.id}) AS colunas,
          (SELECT COUNT(*) FROM plan_board_cards WHERE board_id = ${q.id}) AS cartoes,
          (SELECT COUNT(*) FROM plan_card_comments cc JOIN plan_board_cards c ON c.id = cc.card_id WHERE c.board_id = ${q.id}) AS comentarios,
          (SELECT COUNT(*) FROM plan_board_members WHERE board_id = ${q.id}) AS membros`)) as unknown as [
        { colunas: number; cartoes: number; comentarios: number; membros: number }[],
      ];
      const c = r[0]!;
      return {
        nome: q.name,
        colunas: Number(c.colunas),
        cartoes: Number(c.cartoes),
        comentarios: Number(c.comentarios),
        membros: Number(c.membros),
      };
    },
  );

  // ---- excluir: física, em cascata, com confirmação (PL79; D4; XPL17)
  app.delete(
    '/quadros/:id',
    {
      config: { perm: 'planejamento:boards.delete', permPagina: 'planejamento:boards.view' },
      schema: {
        params: ParamId,
        body: P.ExcluirQuadroEntrada.optional(),
        response: { 200: P.AvisoResposta, ...erros },
      },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const q = await acharQuadro(db, req.params.id);
      if (!q || !(await veQuadro(db, ctx.permissoes, ctx.usuario.id, q))) {
        return reply.code(404).send({ erro: 'nao_encontrado', mensagem: M.quadroNaoEncontrado });
      }
      if (req.body?.confirmar !== true) {
        return reply.code(400).send({ erro: 'confirmacao', mensagem: M.confirmeExclusaoQuadro });
      }
      await db.delete(planBoards).where(eq(planBoards.id, q.id));
      await ctx.auditar('planejamento.board_delete', 'plan_boards', q.id, { name: q.name });
      return { mensagem: M.quadroExcluido, tipo: 'sucesso' as const };
    },
  );

  // ---- cartões: gravar (PL93–PL97)
  async function gravarCartao(
    req: Parameters<typeof autenticado>[0],
    quadroIdDaRota: number | null,
    cartaoId: number | null,
    b: P.CartaoEntrada,
  ): Promise<P.RespostaQuadro> {
    const uid = usuarioId(req);
    const atual = cartaoId ? await acharCartao(db, cartaoId) : null;
    const q = await quadroDaApi(req, db, atual ? atual.boardId : (quadroIdDaRota ?? 0), true);
    const titulo = trimPhp(b.titulo);
    if (titulo === '') throw new Recusa(400, 'validacao', M.informeTituloCartao);
    const pedida = b.colunaId ?? atual?.columnId ?? 0;
    let coluna = await acharColuna(db, pedida, q.id);
    if (!coluna && atual) coluna = await acharColuna(db, atual.columnId, q.id);
    if (!coluna) {
      const [primeira] = await colunasDoQuadro(db, q.id);
      if (!primeira) throw new Recusa(400, 'validacao', M.quadroSemColunas);
      coluna = primeira;
    }
    const responsavel = await usuarioMantido(db, idOuNulo(b.responsavelId), atual?.assigneeId ?? null);
    const prioridade = (
      PRIORIDADES_CARTAO.includes(b.prioridade ?? '') ? b.prioridade : 'medium'
    ) as P.PrioridadeCartao;
    const pt = trimPhp(texto(b.pontos ?? ''));
    const pontos = pt !== '' && q.usePoints ? Math.max(0, Math.min(L.pontosMax, intPhp(pt))) : null;
    const lbl = etiquetasDaEntrada(b.etiquetas);
    const unidas = lbl.length > 0 ? lbl.join(',') : null;
    exigirCabemEtiquetas(unidas, L.colunaEtiquetasCartao);
    let itemPlano: number | null;
    if (await pode(req, 'plans.view')) {
      itemPlano = idOuNulo(b.itemPlanoId);
      if (itemPlano) {
        const [ok] = await db
          .select({ id: planPlanItems.id })
          .from(planPlanItems)
          .innerJoin(planPlans, eq(planPlans.id, planPlanItems.planId))
          .where(and(eq(planPlanItems.id, itemPlano), isNull(planPlans.deletedAt)))
          .limit(1);
        if (!ok) itemPlano = null;
      }
    } else {
      itemPlano = atual ? atual.planItemId : null;
    }
    const lista: { text: string; done: number }[] = [];
    for (const ck of b.checklist ?? []) {
      const t = trimPhp(ck.texto);
      if (t !== '') lista.push({ text: mbSubstr(t, L.checklistTexto), done: ck.feito ? 1 : 0 });
      if (lista.length >= L.checklistItens) break;
    }
    const descricao = ouNulo(trimPhp(b.descricao ?? ''));
    exigirCabeTexto('Descrição', descricao);
    const campos = {
      columnId: coluna.id,
      title: mbSubstr(titulo, L.tituloCartao),
      description: descricao,
      assigneeId: responsavel,
      priority: prioridade,
      points: pontos,
      labels: unidas,
      color: corOuNulo(b.cor ?? ''),
      dueDate: dataOuNulo(b.prazo ?? ''),
      checklist: lista.length > 0 ? jsonComoPhp(lista) : null,
      planItemId: itemPlano,
    };
    let id: number;
    if (atual) {
      await db
        .update(planBoardCards)
        .set({ ...campos, completedAt: coluna.isDone ? atual.completedAt || agora() : null })
        .where(eq(planBoardCards.id, atual.id));
      id = atual.id;
      if (atual.columnId !== coluna.id) await sincronizarItem(req, db, itemPlano, coluna.isDone);
    } else {
      // carga2-02: a criação trava o quadro primeiro, na ordem dos outros gestos (quadro →
      // colunas → cartões). O INSERT avulso pedia S na linha do quadro (chave estrangeira)
      // segurando X na linha nova, enquanto mover/reordenar, com o quadro em X, pedia a linha
      // nova no FOR UPDATE: impasse (1213 → 500). E o MAX(sort_order) + 1 passa a ser lido sob a trava.
      const colunaId = coluna.id;
      id = await db.transaction(async (tx) => {
        const t2 = tx as unknown as Db;
        await travarQuadro(t2, q.id);
        const [max] = await t2
          .select({ m: sql<number>`COALESCE(MAX(${planBoardCards.sortOrder}), -1)`.mapWith(Number) })
          .from(planBoardCards)
          .where(eq(planBoardCards.columnId, colunaId));
        const [r] = await t2.insert(planBoardCards).values({
          boardId: q.id,
          ...campos,
          sortOrder: (max?.m ?? -1) + 1,
          createdBy: uid,
          completedAt: coluna.isDone ? agora() : null,
        });
        return r.insertId;
      });
      await autenticado(req).auditar('planejamento.card_create', 'plan_board_cards', id, {
        board_id: q.id,
        title: titulo,
      });
    }
    if (responsavel && responsavel !== uid && responsavel !== (atual?.assigneeId ?? 0)) {
      await avisarSeVe(
        req,
        db,
        q,
        responsavel,
        M.notificacaoCartaoAtribuido,
        `${mbSubstr(titulo, L.tituloNotificacao)} — ${q.name}`,
        id,
      );
    }
    await tocarQuadro(db, q.id);
    return resposta(q.id, { id });
  }

  app.post(
    '/quadros/:id/cartoes',
    {
      config: { perm: 'planejamento:boards.cards' },
      schema: { params: ParamId, body: P.CartaoEntrada, response: { 200: P.RespostaQuadro, ...erros } },
    },
    async (req, reply) => {
      try {
        return await gravarCartao(req, req.params.id, null, req.body);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  app.put(
    '/cartoes/:id',
    {
      config: { perm: 'planejamento:boards.cards' },
      schema: { params: ParamId, body: P.CartaoEntrada, response: { 200: P.RespostaQuadro, ...erros } },
    },
    async (req, reply) => {
      try {
        return await gravarCartao(req, null, req.params.id, req.body);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- cartões: ler (PL92)
  app.get(
    '/cartoes/:id',
    {
      config: { perm: 'planejamento:boards.view' },
      schema: { params: ParamId, response: { 200: P.DetalheCartaoResposta, 404: ErroApi } },
    },
    async (req, reply) => {
      try {
        const c = await acharCartao(db, req.params.id);
        await quadroDaApi(req, db, c.boardId, false);
        const [linha] = await cartoesDoQuadro(db, c.boardId, c.id);
        const [criador] = c.createdBy
          ? await db.select({ n: users.name }).from(users).where(eq(users.id, c.createdBy)).limit(1)
          : [];
        return {
          cartao: cartaoParaTela(linha!, hoje()),
          comentarios: await comentariosDoCartao(db, c.id),
          criador: criador?.n ?? '',
        };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- cartões: mover (PL99; XPL6)
  app.post(
    '/cartoes/:id/mover',
    {
      config: { perm: 'planejamento:boards.cards' },
      schema: { params: ParamId, body: P.MoverCartaoEntrada, response: { 200: P.RespostaQuadro, ...erros } },
    },
    async (req, reply) => {
      try {
        const c = await acharCartao(db, req.params.id);
        const q = await quadroDaApi(req, db, c.boardId, true);
        const coluna = await acharColuna(db, req.body.colunaId, q.id);
        if (!coluna) throw new Recusa(400, 'validacao', M.colunaInvalida);
        const ids = listaIds(req.body.ids, L.idsReordenar);
        if (!ids.includes(c.id)) ids.push(c.id);
        const antes = await acharColuna(db, c.columnId);
        const agoraFeito = coluna.isDone;
        await db.transaction(async (tx) => {
          const t2 = tx as unknown as Db;
          await travarQuadro(t2, q.id);
          await t2.execute(sql`UPDATE plan_board_cards SET column_id = ${coluna.id},
              completed_at = ${agoraFeito ? sql`COALESCE(completed_at, NOW())` : sql`NULL`}
            WHERE id = ${c.id} AND board_id = ${q.id}`);
          await numerarComTrava(
            t2,
            'plan_board_cards',
            sql`board_id = ${q.id} AND column_id = ${coluna.id}`,
            ids,
          );
          await tocarQuadro(t2, q.id);
        });
        if (c.columnId !== coluna.id && Boolean(antes?.isDone) !== agoraFeito) {
          await sincronizarItem(req, db, c.planItemId, agoraFeito);
        }
        const [n] = await db
          .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
          .from(planBoardCards)
          .where(eq(planBoardCards.columnId, coluna.id));
        const total = n?.n ?? 0;
        const aviso =
          coluna.wipLimit > 0 && total > coluna.wipLimit
            ? M.limiteWip(coluna.name, total, coluna.wipLimit)
            : null;
        return await resposta(q.id, { aviso });
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- cartões: excluir (PL100)
  app.delete(
    '/cartoes/:id',
    {
      config: { perm: 'planejamento:boards.cards' },
      schema: { params: ParamId, response: { 200: P.RespostaQuadro, ...erros } },
    },
    async (req, reply) => {
      try {
        const c = await acharCartao(db, req.params.id);
        const q = await quadroDaApi(req, db, c.boardId, true);
        await db.delete(planBoardCards).where(eq(planBoardCards.id, c.id));
        await autenticado(req).auditar('planejamento.card_delete', 'plan_board_cards', c.id, {
          board_id: q.id,
          title: c.title,
        });
        return await resposta(q.id);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- checklist (PL101)
  app.post(
    '/cartoes/:id/checklist/:indice',
    {
      config: { perm: 'planejamento:boards.cards' },
      schema: {
        params: P.ParamChecklist,
        body: P.ChecklistEntrada,
        response: { 200: P.RespostaQuadro, ...erros },
      },
    },
    async (req, reply) => {
      try {
        const c = await acharCartao(db, req.params.id);
        const q = await quadroDaApi(req, db, c.boardId, true);
        const lista = decodificarJsonModelo(c.checklist);
        const it = lista.ler(req.params.indice);
        if (ehArray(it)) {
          it.definir('done', req.body.feito ? 1 : 0);
          await db
            .update(planBoardCards)
            .set({ checklist: codificarValorPhp(ArrayPhp.de(lista.valores())) })
            .where(eq(planBoardCards.id, c.id));
        }
        return await resposta(q.id);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- comentários (PL102; XPL3)
  app.post(
    '/cartoes/:id/comentarios',
    {
      config: { perm: 'planejamento:boards.cards' },
      schema: {
        params: ParamId,
        body: P.ComentarioEntrada,
        response: { 200: P.ComentariosResposta, ...erros },
      },
    },
    async (req, reply) => {
      try {
        const uid = usuarioId(req);
        const c = await acharCartao(db, req.params.id);
        const q = await quadroDaApi(req, db, c.boardId, true);
        const corpo = trimPhp(req.body.texto);
        if (corpo === '') throw new Recusa(400, 'validacao', M.escrevaComentario);
        await db
          .insert(planCardComments)
          .values({ cardId: c.id, userId: uid, body: mbSubstr(corpo, L.comentario) });
        if (c.assigneeId && c.assigneeId !== uid) {
          await avisarSeVe(
            req,
            db,
            q,
            c.assigneeId,
            M.notificacaoComentario,
            mbSubstr(c.title, L.tituloNotificacao),
            c.id,
          );
        }
        return { comentarios: await comentariosDoCartao(db, c.id) };
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- colunas: adicionar (PL103)
  app.post(
    '/quadros/:id/colunas',
    {
      config: { perm: 'planejamento:boards.edit' },
      schema: { params: ParamId, body: P.ColunaEntrada, response: { 200: P.RespostaQuadro, ...erros } },
    },
    async (req, reply) => {
      try {
        const q = await quadroDaApi(req, db, req.params.id, true);
        const nome = trimPhp(req.body.nome);
        if (nome === '') throw new Recusa(400, 'validacao', M.informeNomeColuna);
        // carga2-02: como a criação de cartão, sob a trava do quadro (o MAX + 1 e o INSERT)
        const novaId = await db.transaction(async (tx) => {
          const t2 = tx as unknown as Db;
          await travarQuadro(t2, q.id);
          const [max] = await t2
            .select({ m: sql<number>`COALESCE(MAX(${planBoardColumns.sortOrder}), -1)`.mapWith(Number) })
            .from(planBoardColumns)
            .where(eq(planBoardColumns.boardId, q.id));
          const [r] = await t2.insert(planBoardColumns).values({
            boardId: q.id,
            name: mbSubstr(nome, L.nomeColuna),
            color: corOuNulo(req.body.cor ?? ''),
            wipLimit: Math.max(0, Math.min(L.wipMax, intPhp(deJs(req.body.wip ?? 0)))),
            isDone: Boolean(req.body.concluida),
            sortOrder: (max?.m ?? -1) + 1,
          });
          return r.insertId;
        });
        return await resposta(q.id, { id: novaId });
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- colunas: reordenar (PL106; XPL6)
  app.post(
    '/quadros/:id/colunas/reordenar',
    {
      config: { perm: 'planejamento:boards.edit' },
      schema: {
        params: ParamId,
        body: P.ReordenarColunasEntrada,
        response: { 200: P.RespostaQuadro, ...erros },
      },
    },
    async (req, reply) => {
      try {
        const q = await quadroDaApi(req, db, req.params.id, true);
        const ids = listaIds(req.body.ids, L.idsReordenar);
        await db.transaction(async (tx) => {
          await travarQuadro(tx, q.id);
          await numerarComTrava(tx, 'plan_board_columns', sql`board_id = ${q.id}`, ids);
        });
        return await resposta(q.id);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- colunas: editar (PL104; D8: sem sincronizar planos)
  app.put(
    '/colunas/:id',
    {
      config: { perm: 'planejamento:boards.edit' },
      schema: {
        params: ParamColuna,
        body: P.ColunaAtualizacao,
        response: { 200: P.RespostaQuadro, ...erros },
      },
    },
    async (req, reply) => {
      try {
        const col = await acharColuna(db, req.params.id);
        if (!col) throw new Recusa(404, 'nao_encontrado', M.colunaNaoEncontrada);
        const q = await quadroDaApi(req, db, col.boardId, true);
        const b = req.body;
        const nome = trimPhp(b.nome ?? col.name);
        if (nome === '') throw new Recusa(400, 'validacao', M.informeNomeColuna);
        const concluida = b.concluida !== undefined ? b.concluida : col.isDone;
        await db
          .update(planBoardColumns)
          .set({
            name: mbSubstr(nome, L.nomeColuna),
            color: b.cor !== undefined ? corOuNulo(b.cor) : col.color,
            wipLimit:
              b.wip !== undefined ? Math.max(0, Math.min(L.wipMax, intPhp(deJs(b.wip)))) : col.wipLimit,
            isDone: concluida,
          })
          .where(eq(planBoardColumns.id, col.id));
        if (concluida !== col.isDone) {
          await db.execute(
            sql`UPDATE plan_board_cards SET completed_at = ${concluida ? sql`COALESCE(completed_at, NOW())` : sql`NULL`} WHERE column_id = ${col.id}`,
          );
        }
        return await resposta(q.id);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  // ---- colunas: excluir (PL105; D8)
  app.delete(
    '/colunas/:id',
    {
      config: { perm: 'planejamento:boards.edit' },
      schema: {
        params: ParamColuna,
        querystring: P.ConsultaExcluirColuna,
        response: { 200: P.RespostaQuadro, ...erros },
      },
    },
    async (req, reply) => {
      try {
        const col = await acharColuna(db, req.params.id);
        if (!col) throw new Recusa(404, 'nao_encontrado', M.colunaNaoEncontrada);
        const q = await quadroDaApi(req, db, col.boardId, true);
        const [n] = await db
          .select({ n: sql<number>`COUNT(*)`.mapWith(Number) })
          .from(planBoardCards)
          .where(eq(planBoardCards.columnId, col.id));
        const total = n?.n ?? 0;
        if (total > 0) {
          const destinoId = intPhp(deJs(req.query.moverPara ?? '0'));
          const destino = destinoId ? await acharColuna(db, destinoId, q.id) : null;
          if (!destino || destino.id === col.id)
            throw new Recusa(409, 'coluna_com_cartoes', M.colunaComCartoes(total));
          await db.execute(
            sql`UPDATE plan_board_cards SET column_id = ${destino.id},
                completed_at = ${destino.isDone ? sql`COALESCE(completed_at, NOW())` : sql`NULL`}
              WHERE column_id = ${col.id}`,
          );
        }
        await db.delete(planBoardColumns).where(eq(planBoardColumns.id, col.id));
        return await resposta(q.id);
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );
};
