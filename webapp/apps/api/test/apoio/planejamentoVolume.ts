/**
 * Volume fictício do Planejamento para os testes da etapa Integrar
 * (docs/porte-planejamento.md §16): planos com árvores de itens, quadros com
 * colunas, membros, cartões e comentários, diagramas com versões e modelos —
 * tudo inventado, reproduzível (semente fixa) e gravado direto no banco de
 * uma CÓPIA de teste, com ids explícitos (a partir do maior id de cada
 * tabela), para nunca depender da ordem de auto incremento de outra gravação.
 *
 * Usado pelo diferencial do recálculo em lote no banco semeado, pelo
 * diferencial das listas contra a tela do PHP e pelas medições.
 */
import { sql } from 'drizzle-orm';
import type { Banco } from '@unificar/db';
import {
  planBoardCards,
  planBoardColumns,
  planBoardMembers,
  planBoards,
  planCardComments,
  planDiagramVersions,
  planDiagrams,
  planPlanItems,
  planPlans,
  planTemplates,
} from '@unificar/db';
import { codificarDiagrama, type Aresta, type Diagrama, type No, type TipoNo } from '@unificar/diagramas';
import { aleatorio, type Aleatorio } from './planejamento';

type Db = Banco['db'];

const TIPOS_PLANO = ['work_plan', 'strategic', 'operational', 'project', 'pdca', 'other'] as const;
const STATUS_PLANO = ['draft', 'active', 'completed', 'archived'] as const;
const TIPOS_ITEM = ['objective', 'goal', 'action', 'task'] as const;
const STATUS_ITEM = ['pending', 'in_progress', 'done', 'cancelled'] as const;
const PRIORIDADES = ['low', 'medium', 'high'] as const;
const TIPOS_QUADRO = ['kanban', 'scrum', 'custom'] as const;
const PRIORIDADES_CARTAO = ['low', 'medium', 'high', 'urgent'] as const;
const TIPOS_DIAGRAMA = [
  'flowchart',
  'process_map',
  'diagram',
  'org_chart',
  'mind_map',
  'swot',
  'other',
] as const;
const TIPOS_NO: readonly TipoNo[] = [
  'process',
  'decision',
  'io',
  'document',
  'database',
  'subprocess',
  'note',
  'start',
  'end',
];
const SETORES = ['Qualidade', 'Enfermagem', 'TI', 'Manutenção', 'Gestão', ''] as const;
const PALAVRAS = [
  'Revisar', 'Implantar', 'Treinar', 'Auditar', 'Medir', 'Padronizar', 'Comunicar', 'Organizar',
  'protocolo', 'equipe', 'indicador', 'fluxo', 'setor', 'rotina', 'checklist', 'processo',
  'fictício', 'exemplo', 'teste', 'ação', 'melhoria', 'qualidade',
]; // prettier-ignore

/** Datas como o banco grava (texto), a partir de hoje. */
function dia(deslocamento: number): string {
  const d = new Date(Date.now() + deslocamento * 86_400_000);
  return d.toISOString().slice(0, 10);
}
function momento(segundosAtras: number): string {
  const d = new Date(Date.now() - segundosAtras * 1000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function frase(r: Aleatorio, n: number): string {
  return Array.from({ length: n }, () => r.escolher(PALAVRAS)).join(' ');
}

async function proximoId(db: Db, tabela: string): Promise<number> {
  const [linhas] = (await db.execute(
    sql.raw(`SELECT COALESCE(MAX(id), 0) + 1 AS n FROM \`${tabela}\``),
  )) as unknown as [{ n: number | string }[]];
  return Number(linhas[0]!.n);
}

/** Grava em lotes (um INSERT por lote). */
async function emLotes<T>(
  linhas: T[],
  tamanho: number,
  gravar: (lote: T[]) => Promise<unknown>,
): Promise<void> {
  for (let i = 0; i < linhas.length; i += tamanho) await gravar(linhas.slice(i, i + tamanho));
}

export interface ItemGerado {
  id: number;
  planId: number;
  parentId: number | null;
  kind: (typeof TIPOS_ITEM)[number];
  status: (typeof STATUS_ITEM)[number];
  priority: (typeof PRIORIDADES)[number];
  progress: number;
}

export interface OpcoesPlanos {
  semente: number;
  quantos: number;
  /** Itens por plano: mínimo e máximo (0 = plano vazio). */
  itens: [number, number];
  /** Profundidade máxima da árvore (1 = só raízes). */
  profundidade: number;
  usuarios: number[];
  /** Prefixo dos títulos (para achar e apagar). */
  marca: string;
  /** Fração de planos excluídos (deleted_at). */
  excluidos?: number;
  /** Progresso gravado no plano e nos itens com filhos ao acaso (velho), como antes de um recálculo. */
  progressoVelho?: boolean;
  /** Fração das ações e tarefas com prazo vencido e abertas. */
  atrasados?: number;
}

/** Planos com árvores de itens; devolve os ids dos planos e os itens. */
export async function gerarPlanos(
  db: Db,
  op: OpcoesPlanos,
): Promise<{ planos: number[]; itens: ItemGerado[] }> {
  const r = aleatorio(op.semente);
  let idPlano = await proximoId(db, 'plan_plans');
  let idItem = await proximoId(db, 'plan_plan_items');
  const planos: (typeof planPlans.$inferInsert)[] = [];
  const itens: (typeof planPlanItems.$inferInsert)[] = [];
  const gerados: ItemGerado[] = [];
  for (let p = 0; p < op.quantos; p++) {
    const id = idPlano++;
    const inicio = r.inteiro(-400, 30);
    planos.push({
      id,
      title: `${op.marca} ${p + 1} — ${frase(r, 3)}`,
      description: r.chance(0.5) ? frase(r, 8) : null,
      kind: r.escolher(TIPOS_PLANO),
      status: r.escolher(STATUS_PLANO),
      sector: r.escolher(SETORES) || null,
      ownerId: r.chance(0.8) ? r.escolher(op.usuarios) : null,
      startDate: r.chance(0.8) ? dia(inicio) : null,
      endDate: r.chance(0.7) ? dia(inicio + r.inteiro(30, 400)) : null,
      progress: op.progressoVelho ? r.inteiro(0, 100) : 0,
      createdBy: r.escolher(op.usuarios),
      updatedBy: r.escolher(op.usuarios),
      // updated_at distintos: as listas ordenam por ele (empate sem desempate no PHP)
      createdAt: momento(5_000_000 + p * 7),
      updatedAt: momento(p * 61 + r.inteiro(0, 50)),
      deletedAt: op.excluidos && r.chance(op.excluidos) ? momento(3600) : null,
    });
    const n = r.inteiro(op.itens[0], op.itens[1]);
    const doPlano: ItemGerado[] = [];
    for (let k = 0; k < n; k++) {
      // o pai é um item anterior do mesmo plano com profundidade < máxima
      const candidatos = doPlano.filter((i) => profundidadeDe(i, doPlano) < op.profundidade);
      const pai = candidatos.length && r.chance(0.75) ? r.escolher(candidatos) : null;
      const nivel = pai ? Math.min(3, TIPOS_ITEM.indexOf(pai.kind) + 1) : 0;
      const kind = r.chance(0.8) ? TIPOS_ITEM[nivel]! : r.escolher(TIPOS_ITEM);
      const status = r.escolher(STATUS_ITEM);
      const prog = status === 'done' ? 100 : status === 'pending' && r.chance(0.6) ? 0 : r.inteiro(0, 100);
      const item: ItemGerado = {
        id: idItem++,
        planId: id,
        parentId: pai?.id ?? null,
        kind,
        status,
        priority: r.escolher(PRIORIDADES),
        progress: prog,
      };
      doPlano.push(item);
      const atrasado = op.atrasados !== undefined && r.chance(op.atrasados);
      itens.push({
        id: item.id,
        planId: id,
        parentId: item.parentId,
        kind,
        title: `${frase(r, 4)} ${k + 1}`,
        description: r.chance(0.4) ? frase(r, 10) : null,
        whereText: r.chance(0.3) ? frase(r, 2) : null,
        howText: r.chance(0.3) ? frase(r, 6) : null,
        cost: r.chance(0.2) ? `${r.inteiro(0, 99999)}.${String(r.inteiro(0, 99)).padStart(2, '0')}` : null,
        responsibleId: r.chance(0.6) ? r.escolher(op.usuarios) : null,
        responsibleName: r.chance(0.1) ? 'Pessoa Fictícia Externa' : null,
        startDate: r.chance(0.6) ? dia(inicio + r.inteiro(0, 60)) : null,
        dueDate: atrasado ? dia(-r.inteiro(1, 90)) : r.chance(0.7) ? dia(r.inteiro(-120, 240)) : null,
        status: atrasado && (status === 'done' || status === 'cancelled') ? 'in_progress' : status,
        priority: item.priority,
        progress: prog,
        indicator: r.chance(0.2) ? frase(r, 3) : null,
        sortOrder: k,
        completedAt: status === 'done' ? momento(r.inteiro(0, 900_000)) : null,
      });
      if (atrasado && (status === 'done' || status === 'cancelled')) item.status = 'in_progress';
    }
    if (op.progressoVelho) {
      // os itens com filhos ficam com um número velho (o recálculo os acerta)
      const comFilhos = new Set(doPlano.map((i) => i.parentId).filter((x): x is number => x !== null));
      for (const it of itens.slice(itens.length - doPlano.length)) {
        if (comFilhos.has(it.id!)) it.progress = r.inteiro(0, 100);
      }
    }
    gerados.push(...doPlano);
  }
  await emLotes(planos, 500, (l) => db.insert(planPlans).values(l));
  await emLotes(itens, 1000, (l) => db.insert(planPlanItems).values(l));
  return { planos: planos.map((p) => p.id!), itens: gerados };
}

function profundidadeDe(i: ItemGerado, todos: ItemGerado[]): number {
  let d = 1;
  let pai = i.parentId;
  while (pai !== null) {
    d++;
    pai = todos.find((t) => t.id === pai)?.parentId ?? null;
  }
  return d;
}

export interface OpcoesQuadros {
  semente: number;
  quantos: number;
  cartoes: [number, number];
  usuarios: number[];
  marca: string;
  privados?: number;
  arquivados?: number;
  comentariosPorCartao?: number;
  planos?: number[];
}

/** Quadros com 3 a 5 colunas (a última concluída), membros, cartões e comentários. */
export async function gerarQuadros(
  db: Db,
  op: OpcoesQuadros,
): Promise<{ quadros: number[]; cartoes: number }> {
  const r = aleatorio(op.semente);
  let idQuadro = await proximoId(db, 'plan_boards');
  let idColuna = await proximoId(db, 'plan_board_columns');
  let idCartao = await proximoId(db, 'plan_board_cards');
  const quadros: (typeof planBoards.$inferInsert)[] = [];
  const membros: (typeof planBoardMembers.$inferInsert)[] = [];
  const colunas: (typeof planBoardColumns.$inferInsert)[] = [];
  const cartoes: (typeof planBoardCards.$inferInsert)[] = [];
  const comentarios: (typeof planCardComments.$inferInsert)[] = [];
  for (let q = 0; q < op.quantos; q++) {
    const id = idQuadro++;
    const criador = r.escolher(op.usuarios);
    const kind = r.escolher(TIPOS_QUADRO);
    quadros.push({
      id,
      name: `${op.marca} ${q + 1} — ${frase(r, 2)}`,
      description: r.chance(0.5) ? frase(r, 12) : null,
      kind,
      isPrivate: op.privados !== undefined && r.chance(op.privados),
      usePoints: kind === 'scrum',
      sprintDays: kind === 'scrum' ? 14 : null,
      sprintStart: kind === 'scrum' ? dia(-5) : null,
      labels: 'urgente,melhoria,rotina',
      planId: op.planos?.length && r.chance(0.3) ? r.escolher(op.planos) : null,
      createdBy: criador,
      createdAt: momento(4_000_000 + q * 11),
      updatedAt: momento(q * 53 + r.inteiro(0, 40)),
      archivedAt: op.arquivados !== undefined && r.chance(op.arquivados) ? momento(7200) : null,
    });
    membros.push({ boardId: id, userId: criador, role: 'owner' });
    for (const u of op.usuarios) {
      if (u !== criador && r.chance(0.3)) membros.push({ boardId: id, userId: u, role: 'member' });
    }
    const nCol = r.inteiro(3, 5);
    const ids: number[] = [];
    for (let c = 0; c < nCol; c++) {
      const cid = idColuna++;
      ids.push(cid);
      colunas.push({
        id: cid,
        boardId: id,
        name: c === nCol - 1 ? 'Concluído' : `Coluna ${c + 1}`,
        color: '#6c757d',
        wipLimit: c === 1 ? 5 : 0,
        isDone: c === nCol - 1,
        sortOrder: c,
      });
    }
    const n = r.inteiro(op.cartoes[0], op.cartoes[1]);
    for (let k = 0; k < n; k++) {
      const col = r.inteiro(0, nCol - 1);
      const cid = idCartao++;
      cartoes.push({
        id: cid,
        boardId: id,
        columnId: ids[col]!,
        title: `${frase(r, 4)} ${k + 1}`,
        description: r.chance(0.4) ? frase(r, 15) : null,
        assigneeId: r.chance(0.6) ? r.escolher(op.usuarios) : null,
        priority: r.escolher(PRIORIDADES_CARTAO),
        points: kind === 'scrum' ? r.escolher([1, 2, 3, 5, 8]) : null,
        labels: r.chance(0.4) ? r.escolher(['urgente', 'melhoria', 'rotina', 'melhoria,rotina']) : null,
        dueDate: r.chance(0.6) ? dia(r.inteiro(-30, 60)) : null,
        checklist: r.chance(0.3)
          ? JSON.stringify([
              { text: 'Item fictício 1', done: r.chance(0.5) },
              { text: 'Item fictício 2', done: false },
            ])
          : null,
        sortOrder: k,
        createdBy: criador,
        completedAt: col === nCol - 1 ? momento(r.inteiro(0, 900_000)) : null,
      });
      for (let m = 0; m < (op.comentariosPorCartao ?? 0); m++) {
        comentarios.push({
          cardId: cid,
          userId: r.escolher(op.usuarios),
          body: `Comentário fictício ${m + 1}`,
        });
      }
    }
  }
  await emLotes(quadros, 500, (l) => db.insert(planBoards).values(l));
  await emLotes(membros, 1000, (l) => db.insert(planBoardMembers).values(l));
  await emLotes(colunas, 1000, (l) => db.insert(planBoardColumns).values(l));
  await emLotes(cartoes, 1000, (l) => db.insert(planBoardCards).values(l));
  await emLotes(comentarios, 1000, (l) => db.insert(planCardComments).values(l));
  return { quadros: quadros.map((q) => q.id!), cartoes: cartoes.length };
}

/** Um diagrama v1 com `n` nós em grade e arestas entre vizinhos (texto de uma a três linhas). */
export function diagramaGrande(n: number, semente = 7, arestasPorNo = 1): Diagrama {
  const r = aleatorio(semente);
  const colunas = Math.max(1, Math.ceil(Math.sqrt(n)));
  const nodes: No[] = [];
  for (let i = 0; i < n; i++) {
    const tipo = r.escolher(TIPOS_NO);
    nodes.push({
      id: `n${i + 1}`,
      type: tipo,
      x: (i % colunas) * 200 + 20,
      y: Math.floor(i / colunas) * 120 + 20,
      w: 160,
      h: 70,
      text: `${frase(r, r.inteiro(1, 5))} ${i + 1}`,
    });
  }
  const edges: Aresta[] = [];
  let e = 1;
  for (let i = 1; i < n && edges.length < 4000; i++) {
    for (let k = 0; k < arestasPorNo && edges.length < 4000; k++) {
      const de = k === 0 ? i - 1 : r.inteiro(0, n - 1);
      if (de === i) continue;
      edges.push({
        id: `e${e++}`,
        from: `n${de + 1}`,
        to: `n${i + 1}`,
        ...(r.chance(0.2) ? { label: 'sim' } : {}),
      });
    }
  }
  const largura = Math.max(1600, colunas * 200 + 40);
  const altura = Math.max(1000, Math.ceil(n / colunas) * 120 + 40);
  return { v: 1, canvas: { w: largura, h: altura, grid: 20, bg: '#ffffff' }, nodes, edges };
}

export interface OpcoesDiagramas {
  semente: number;
  quantos: number;
  nos: [number, number];
  usuarios: number[];
  marca: string;
  privados?: number;
  excluidos?: number;
  versoes?: number;
  planos?: number[];
  /** Miniatura gravada (o que o PHP grava ao salvar); sem ela, a lista faz na hora. */
  miniatura?: (d: Diagrama) => string | null;
}

export async function gerarDiagramas(db: Db, op: OpcoesDiagramas): Promise<{ diagramas: number[] }> {
  const r = aleatorio(op.semente);
  let id = await proximoId(db, 'plan_diagrams');
  const linhas: (typeof planDiagrams.$inferInsert)[] = [];
  const versoes: (typeof planDiagramVersions.$inferInsert)[] = [];
  for (let k = 0; k < op.quantos; k++) {
    const d = diagramaGrande(r.inteiro(op.nos[0], op.nos[1]), op.semente * 1000 + k);
    const data = codificarDiagrama(d);
    const autor = r.escolher(op.usuarios);
    const nv = Math.max(1, op.versoes ?? 1);
    const titulo = `${op.marca} ${k + 1} — ${frase(r, 2)}`;
    linhas.push({
      id,
      title: titulo,
      description: r.chance(0.5) ? frase(r, 12) : null,
      kind: r.escolher(TIPOS_DIAGRAMA),
      data,
      thumbnailSvg: op.miniatura ? op.miniatura(d) : null,
      planId: op.planos?.length && r.chance(0.3) ? r.escolher(op.planos) : null,
      isPublic: !(op.privados !== undefined && r.chance(op.privados)),
      currentVersion: nv,
      createdBy: autor,
      updatedBy: autor,
      createdAt: momento(3_000_000 + k * 13),
      updatedAt: momento(k * 47 + r.inteiro(0, 30)),
      deletedAt: op.excluidos && r.chance(op.excluidos) ? momento(3600) : null,
    });
    for (let v = 1; v <= nv; v++) {
      versoes.push({
        diagramId: id,
        version: v,
        title: titulo,
        data,
        note: v === 1 ? 'Criado em branco' : null,
        createdBy: autor,
      });
    }
    id++;
  }
  await emLotes(linhas, 50, (l) => db.insert(planDiagrams).values(l));
  await emLotes(versoes, 50, (l) => db.insert(planDiagramVersions).values(l));
  return { diagramas: linhas.map((l) => l.id!) };
}

/** Modelos personalizados de plano e de quadro (ativos e desativados). */
export async function gerarModelos(
  db: Db,
  op: { semente: number; quantos: number; usuarios: number[]; marca: string },
): Promise<number[]> {
  const r = aleatorio(op.semente);
  const linhas: (typeof planTemplates.$inferInsert)[] = [];
  let id = await proximoId(db, 'plan_templates');
  for (let k = 0; k < op.quantos; k++) {
    const plano = r.chance(0.6);
    linhas.push({
      id: id++,
      kind: plano ? 'plan' : 'board',
      name: `${op.marca} ${k + 1} — ${frase(r, 2)}`,
      description: r.chance(0.5) ? frase(r, 10) : null,
      icon: 'bi-clipboard',
      data: plano
        ? JSON.stringify({
            kind: 'work_plan',
            items: [
              {
                kind: 'objective',
                title: 'Objetivo fictício',
                children: [{ kind: 'action', title: 'Ação' }],
              },
            ],
          })
        : JSON.stringify({
            columns: [
              { name: 'A fazer', color: '#6c757d', wip_limit: 0, is_done: 0 },
              { name: 'Feito', color: '#198754', wip_limit: 0, is_done: 1 },
            ],
            labels: ['rotina'],
            points: false,
          }),
      isBuiltin: false,
      active: r.chance(0.8),
      sortOrder: r.inteiro(0, 50),
      createdBy: r.escolher(op.usuarios),
    });
  }
  await emLotes(linhas, 200, (l) => db.insert(planTemplates).values(l));
  return linhas.map((l) => l.id!);
}
