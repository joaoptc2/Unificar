/**
 * Modelos predefinidos de plano, quadro e diagrama (pages/templates.php;
 * lib.php:258-343; docs/porte-planejamento.md, PL142 a PL151).
 */
import { z } from 'zod';
import {
  DataHoraBanco,
  IdRegistro,
  PrioridadeItem,
  TextoEntrada,
  TipoItem,
  TipoModelo,
  TipoPlano,
  TipoQuadro,
} from './comum';

/**
 * Um item da árvore de um modelo de plano, normalizado
 * (plan_normalize_template_items, lib.php:258-302): até 4 níveis, campos
 * vazios ausentes, até 200 por lista.
 */
export const NoModeloPlano = z.object({
  kind: TipoItem,
  title: z.string(),
  description: z.string().optional(),
  how_text: z.string().optional(),
  where_text: z.string().optional(),
  indicator: z.string().optional(),
  responsible_name: z.string().optional(),
  priority: PrioridadeItem.optional(),
  cost: z.number().optional(),
  get children() {
    return z.array(NoModeloPlano).optional();
  },
});
export type NoModeloPlano = z.infer<typeof NoModeloPlano>;

/** Conteúdo gravado de um modelo de plano (templates.php:40-46). */
export const ConteudoModeloPlano = z.object({
  kind: TipoPlano,
  items: z.array(NoModeloPlano),
});
export type ConteudoModeloPlano = z.infer<typeof ConteudoModeloPlano>;

/** Coluna de um modelo de quadro normalizado (lib.php:308-331). */
export const ColunaModeloQuadro = z.object({
  name: z.string(),
  color: z.string().optional(),
  wip_limit: z.number().int().positive().max(999).optional(),
  is_done: z.literal(1).optional(),
});
export type ColunaModeloQuadro = z.infer<typeof ColunaModeloQuadro>;

/** Conteúdo gravado de um modelo de quadro (plan_normalize_board_template, lib.php:305-343). */
export const ConteudoModeloQuadro = z.object({
  kind: TipoQuadro,
  columns: z.array(ColunaModeloQuadro).max(20),
  labels: z.array(z.string()),
  points: z.boolean(),
  sprint_days: z.number().int().positive().max(365).optional(),
});
export type ConteudoModeloQuadro = z.infer<typeof ConteudoModeloQuadro>;

/** Ícones sugeridos no formulário (templates.php:246). */
export const ICONES_SUGERIDOS = [
  'bi-clipboard2-check',
  'bi-bullseye',
  'bi-arrow-repeat',
  'bi-kanban',
  'bi-exclamation-triangle',
  'bi-diagram-3',
  'bi-diagram-2',
  'bi-layout-three-columns',
  'bi-table',
  'bi-grid-3x3-gap',
  'bi-list-check',
  'bi-flag',
  'bi-lightbulb',
  'bi-gear',
  'bi-people',
  'bi-hospital',
  'bi-heart-pulse',
  'bi-shield-check',
  'bi-graph-up',
  'bi-calendar-check',
] as const;

/** Ícone por tipo de modelo e títulos dos grupos da lista (templates.php:371-372). */
export const ICONES_TIPO_MODELO: Record<TipoModelo, string> = {
  plan: 'bi-clipboard2-check',
  board: 'bi-kanban',
  diagram: 'bi-diagram-3',
};
export const TITULOS_GRUPO_MODELO: Record<TipoModelo, string> = {
  plan: 'Modelos de plano de trabalho',
  board: 'Modelos de quadro',
  diagram: 'Modelos de diagrama / fluxograma',
};

/** Ícone aceito (templates.php:158); fora disso, nulo. */
export const ICONE_MODELO = /^bi-[a-z0-9-]{1,50}$/;

// ---------------------------------------------------------------- lista

/** Filtros (templates.php:348-356): tipo fora dos 3 = todos; inativos só com templates.edit. */
export const ConsultaListaModelos = z.object({
  tipo: z.string().max(32).optional(),
  inativos: z.string().max(32).optional(),
});
export type ConsultaListaModelos = z.infer<typeof ConsultaListaModelos>;

/** Resumo do conteúdo para o cartão (plan_template_summary, templates.php:91-125). */
export const ResumoModelo = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('plan'),
    itens: z.number().int().nonnegative(),
    tipoPlano: z.string(),
    primeiros: z.array(z.string()),
  }),
  z.object({
    tipo: z.literal('board'),
    colunas: z.array(z.object({ nome: z.string(), cor: z.string(), wip: z.number().int().nonnegative() })),
    tipoQuadro: z.string(),
    pontos: z.boolean(),
    sprintDias: z.number().int().nonnegative(),
    etiquetas: z.array(z.string()),
  }),
  z.object({
    tipo: z.literal('diagram'),
    /** SVG da miniatura (1 a 120 nós), mostrado como imagem (XPL11); null = contagem. */
    miniatura: z.string().nullable(),
    nos: z.number().int().nonnegative(),
    arestas: z.number().int().nonnegative(),
  }),
]);
export type ResumoModelo = z.infer<typeof ResumoModelo>;

export const ItemListaModelos = z.object({
  id: IdRegistro,
  tipo: TipoModelo,
  nome: z.string(),
  descricao: z.string().nullable(),
  icone: z.string().nullable(),
  sistema: z.boolean(),
  ativo: z.boolean(),
  ordem: z.number().int(),
  criador: z.string().nullable(),
  resumo: ResumoModelo,
  /** "Usar modelo": ativo e com a permissão de criar o recurso. */
  podeUsar: z.boolean(),
});
export type ItemListaModelos = z.infer<typeof ItemListaModelos>;

export const ListaModelosResposta = z.object({
  inativos: z.boolean(),
  modelos: z.array(ItemListaModelos),
  pode: z.object({ criar: z.boolean(), editar: z.boolean(), excluir: z.boolean() }),
});
export type ListaModelosResposta = z.infer<typeof ListaModelosResposta>;

// ---------------------------------------------------------------- formulário

/**
 * Gravar modelo (templates.php:139-178). `conteudo` é o JSON como texto (o
 * campo `data` do PHP): o servidor confere o tamanho bruto (512 KB), decodifica
 * com profundidade 64 e normaliza pelo tipo. Ao editar, o tipo é o gravado.
 */
export const ModeloEntrada = z.object({
  tipo: z.string().max(32).optional(),
  nome: TextoEntrada,
  descricao: TextoEntrada.default(''),
  icone: z.string().max(1000).default(''),
  ordem: z.union([z.number(), z.string().max(64)]).default(0),
  conteudo: z.string().max(4_000_000),
});
export type ModeloEntrada = z.input<typeof ModeloEntrada>;

export const DetalheModeloResposta = z.object({
  modelo: z.object({
    id: IdRegistro,
    tipo: TipoModelo,
    nome: z.string(),
    descricao: z.string().nullable(),
    icone: z.string().nullable(),
    sistema: z.boolean(),
    ativo: z.boolean(),
    ordem: z.number().int(),
    atualizadoEm: DataHoraBanco,
  }),
  /** Conteúdo para o editor do tipo: plano e quadro normalizados; diagrama como gravado. */
  conteudo: z.unknown(),
});
export type DetalheModeloResposta = z.infer<typeof DetalheModeloResposta>;
