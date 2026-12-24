/**
 * Quadros Kanban/Scrum, colunas, cartões, checklist e comentários
 * (pages/boards.php, pages/api.php:279-510; docs/porte-planejamento.md, PL69
 * a PL107).
 */
import { z } from 'zod';
import {
  DataBanco,
  DataHoraBanco,
  IdOpcional,
  IdRegistro,
  PrioridadeCartao,
  TextoEntrada,
  TipoItem,
  TipoQuadro,
  UsuarioAtivo,
} from './comum';

// ---------------------------------------------------------------- lista

/** Abas da lista (boards.php:497-499); inválido → 'all'. */
export const EscopoQuadros = z.enum(['all', 'mine', 'public', 'archived']);
export type EscopoQuadros = z.infer<typeof EscopoQuadros>;

export const ConsultaListaQuadros = z.object({ escopo: z.string().max(32).optional() });
export type ConsultaListaQuadros = z.infer<typeof ConsultaListaQuadros>;

export const ItemListaQuadros = z.object({
  id: IdRegistro,
  nome: z.string(),
  descricao: z.string().nullable(),
  tipo: TipoQuadro,
  privado: z.boolean(),
  arquivado: z.boolean(),
  planoTitulo: z.string().nullable(),
  criador: z.string().nullable(),
  atualizadoEm: DataHoraBanco,
  cartoesTotal: z.number().int().nonnegative(),
  /** Cartões em coluna concluída. */
  cartoesFeitos: z.number().int().nonnegative(),
  membros: z.number().int().nonnegative(),
});
export type ItemListaQuadros = z.infer<typeof ItemListaQuadros>;

export const ListaQuadrosResposta = z.object({
  escopo: EscopoQuadros,
  quadros: z.array(ItemListaQuadros),
  pode: z.object({ criar: z.boolean(), configurar: z.boolean(), arquivarExcluir: z.boolean() }),
});
export type ListaQuadrosResposta = z.infer<typeof ListaQuadrosResposta>;

// ---------------------------------------------------------------- formulário

/**
 * Configuração do quadro (boards.php:41-57). Etiquetas como digitadas
 * (separadas por vírgula); o servidor normaliza (até 30, cada uma até 40,
 * sem repetir) e confere o teto da coluna (XPL7).
 */
export const QuadroEntrada = z.object({
  nome: TextoEntrada,
  descricao: TextoEntrada.default(''),
  tipo: z.string().max(32).default('kanban'),
  privado: z.boolean().default(false),
  usaPontos: z.boolean().default(false),
  sprintDias: z.union([z.number(), z.string().max(32)]).optional(),
  sprintInicio: z.string().max(32).default(''),
  etiquetas: TextoEntrada.default(''),
  planoId: IdOpcional,
  membros: z.array(z.number().int()).max(10_000).default([]),
});
export type QuadroEntrada = z.input<typeof QuadroEntrada>;

export const NovoQuadroEntrada = QuadroEntrada.extend({
  modeloId: IdOpcional,
  modeloAplicado: IdOpcional,
});
export type NovoQuadroEntrada = z.input<typeof NovoQuadroEntrada>;

/** Modelo de quadro ativo oferecido no "Novo quadro" (boards.php:149-169). */
export const ModeloQuadroParaUso = z.object({
  id: IdRegistro,
  nome: z.string(),
  descricao: z.string().nullable(),
  icone: z.string().nullable(),
  tipo: TipoQuadro,
  etiquetas: z.string(),
  pontos: z.boolean(),
  sprintDias: z.number().int().nonnegative(),
});
export type ModeloQuadroParaUso = z.infer<typeof ModeloQuadroParaUso>;

export const ModelosQuadroResposta = z.object({
  modelos: z.array(ModeloQuadroParaUso),
  /** Planos não excluídos e não arquivados, por título (até 300), do select do formulário novo. */
  planos: z.array(z.object({ id: IdRegistro, titulo: z.string() })),
});
export type ModelosQuadroResposta = z.infer<typeof ModelosQuadroResposta>;

/** Dados do formulário de configurar (boards.php:149-169). */
export const ConfiguracaoQuadroResposta = z.object({
  quadro: z.object({
    id: IdRegistro,
    nome: z.string(),
    descricao: z.string().nullable(),
    tipo: TipoQuadro,
    privado: z.boolean(),
    usaPontos: z.boolean(),
    sprintDias: z.number().int().nullable(),
    sprintInicio: DataBanco.nullable(),
    etiquetas: z.string().nullable(),
    planoId: IdRegistro.nullable(),
  }),
  membros: z.array(IdRegistro),
  usuarios: z.array(UsuarioAtivo),
  planos: z.array(z.object({ id: IdRegistro, titulo: z.string() })),
});
export type ConfiguracaoQuadroResposta = z.infer<typeof ConfiguracaoQuadroResposta>;

// ---------------------------------------------------------------- estado

/** Coluna (lib.php:753-760). */
export const ColunaQuadro = z.object({
  id: IdRegistro,
  nome: z.string(),
  cor: z.string().nullable(),
  wip: z.number().int().nonnegative(),
  concluida: z.boolean(),
  ordem: z.number().int(),
});
export type ColunaQuadro = z.infer<typeof ColunaQuadro>;

export const ItemChecklist = z.object({ texto: z.string(), feito: z.boolean() });
export type ItemChecklist = z.infer<typeof ItemChecklist>;

/** Cartão, no formato de plan_card_to_array (lib.php:717-748). */
export const CartaoQuadro = z.object({
  id: IdRegistro,
  quadroId: IdRegistro,
  colunaId: IdRegistro,
  titulo: z.string(),
  descricao: z.string(),
  responsavelId: IdRegistro.nullable(),
  responsavelNome: z.string(),
  prioridade: PrioridadeCartao,
  pontos: z.number().int().nullable(),
  etiquetas: z.array(z.string()),
  cor: z.string().nullable(),
  prazo: DataBanco.nullable(),
  checklist: z.array(ItemChecklist),
  itemPlanoId: IdRegistro.nullable(),
  itemPlanoTitulo: z.string(),
  ordem: z.number().int(),
  concluidoEm: DataHoraBanco.nullable(),
  comentarios: z.number().int().nonnegative(),
  /** Sem completed_at e prazo < hoje. */
  atrasado: z.boolean(),
  criadoEm: DataHoraBanco,
});
export type CartaoQuadro = z.infer<typeof CartaoQuadro>;

/** Estado do quadro (lib.php:751-763) — a resposta de toda escrita de cartão e coluna. */
export const EstadoQuadro = z.object({
  colunas: z.array(ColunaQuadro),
  cartoes: z.array(CartaoQuadro),
});
export type EstadoQuadro = z.infer<typeof EstadoQuadro>;

export const RespostaQuadro = EstadoQuadro.extend({
  id: IdRegistro.optional(),
  /** 'Limite WIP da coluna "X" excedido (n/m).' depois de mover (api.php:411-414). */
  aviso: z.string().nullable().optional(),
});
export type RespostaQuadro = z.infer<typeof RespostaQuadro>;

/** Burndown da sprint (boards.php:290-337): pontos restantes por dia, até hoje. */
export const Burndown = z
  .object({
    inicio: DataBanco,
    dias: z.number().int().positive(),
    totalPontos: z.number().int().nonnegative(),
    /** Restante ao fim de cada dia, do dia 0 até hoje (no máximo dias + 1 valores). */
    restantes: z.array(z.number().int()),
  })
  .nullable();
export type Burndown = z.infer<typeof Burndown>;

/** Ação ou tarefa que pode ser vinculada a um cartão (lib.php:645-653). */
export const ItemVinculavel = z.object({
  id: IdRegistro,
  titulo: z.string(),
  planoTitulo: z.string(),
  tipo: TipoItem,
});
export type ItemVinculavel = z.infer<typeof ItemVinculavel>;

/** XPL38: `inativo` marca o membro que ficou inativo (continua membro; a tela mostra "(inativo)"). */
export const MembroQuadro = z.object({
  usuarioId: IdRegistro,
  nome: z.string(),
  papel: z.enum(['owner', 'member']),
  inativo: z.literal(true).optional(),
});
export type MembroQuadro = z.infer<typeof MembroQuadro>;

export const DetalheQuadroResposta = EstadoQuadro.extend({
  quadro: z.object({
    id: IdRegistro,
    nome: z.string(),
    descricao: z.string().nullable(),
    tipo: TipoQuadro,
    privado: z.boolean(),
    arquivado: z.boolean(),
    usaPontos: z.boolean(),
    sprintDias: z.number().int().nullable(),
    sprintInicio: DataBanco.nullable(),
    planoId: IdRegistro.nullable(),
    planoTitulo: z.string().nullable(),
  }),
  etiquetas: z.array(z.string()),
  membros: z.array(MembroQuadro),
  usuarios: z.array(UsuarioAtivo),
  itensVinculaveis: z.array(ItemVinculavel),
  burndown: Burndown,
  pontos: z.object({ total: z.number().int(), feitos: z.number().int() }),
  usuarioId: IdRegistro,
  hoje: DataBanco,
  pode: z.object({
    cartoes: z.boolean(),
    configurar: z.boolean(),
    arquivarExcluir: z.boolean(),
    vincularPlano: z.boolean(),
  }),
});
export type DetalheQuadroResposta = z.infer<typeof DetalheQuadroResposta>;

/** O que a exclusão física leva junto, para a confirmação na tela (XPL17). */
export const ExclusaoQuadroResumo = z.object({
  nome: z.string(),
  colunas: z.number().int().nonnegative(),
  cartoes: z.number().int().nonnegative(),
  comentarios: z.number().int().nonnegative(),
  membros: z.number().int().nonnegative(),
});
export type ExclusaoQuadroResumo = z.infer<typeof ExclusaoQuadroResumo>;

export const ExcluirQuadroEntrada = z.object({ confirmar: z.boolean().optional() });
export type ExcluirQuadroEntrada = z.infer<typeof ExcluirQuadroEntrada>;

// ---------------------------------------------------------------- cartões

/**
 * Gravar cartão (api.php:302-355). Coluna inválida → a atual → a primeira;
 * prioridade inválida → média; pontos só se o quadro usa pontos; vínculo só
 * com plans.view (sem ela, o atual fica); checklist até 50 itens.
 */
export const CartaoEntrada = z.object({
  titulo: TextoEntrada,
  colunaId: IdOpcional,
  descricao: TextoEntrada.default(''),
  responsavelId: IdOpcional,
  prioridade: z.string().max(32).default('medium'),
  pontos: z.union([z.number(), z.string().max(32)]).optional(),
  /** Como digitadas (vírgula) ou as caixas marcadas, unidas por vírgula. */
  etiquetas: TextoEntrada.default(''),
  cor: z.string().max(32).default(''),
  prazo: z.string().max(32).default(''),
  itemPlanoId: IdOpcional,
  checklist: z
    .array(z.object({ texto: TextoEntrada, feito: z.boolean().default(false) }))
    .max(10_000)
    .default([]),
});
export type CartaoEntrada = z.input<typeof CartaoEntrada>;

/** Mover (api.php:385-415): a ordem da coluna de destino (até 500 ids). */
export const MoverCartaoEntrada = z.object({
  colunaId: z.number().int(),
  ids: z.array(z.number().int()).max(10_000).default([]),
});
export type MoverCartaoEntrada = z.input<typeof MoverCartaoEntrada>;

export const ParamChecklist = z.object({
  id: z.coerce.number().int().positive().max(4294967295),
  indice: z.coerce.number().int().min(0).max(10_000),
});
export type ParamChecklist = z.infer<typeof ParamChecklist>;

export const ChecklistEntrada = z.object({ feito: z.boolean() });
export type ChecklistEntrada = z.infer<typeof ChecklistEntrada>;

export const ComentarioEntrada = z.object({ texto: TextoEntrada });
export type ComentarioEntrada = z.infer<typeof ComentarioEntrada>;

/** Comentário (api.php:291-299): autor ou "—", data dd/mm/aaaa HH:ii formatada na tela. */
export const ComentarioCartao = z.object({
  id: z.number().int().positive(),
  autor: z.string(),
  texto: z.string(),
  criadoEm: DataHoraBanco,
});
export type ComentarioCartao = z.infer<typeof ComentarioCartao>;

export const ComentariosResposta = z.object({ comentarios: z.array(ComentarioCartao) });
export type ComentariosResposta = z.infer<typeof ComentariosResposta>;

export const DetalheCartaoResposta = z.object({
  cartao: CartaoQuadro,
  comentarios: z.array(ComentarioCartao),
  criador: z.string(),
});
export type DetalheCartaoResposta = z.infer<typeof DetalheCartaoResposta>;

// ---------------------------------------------------------------- colunas

/** Nova coluna (api.php:452-463). */
export const ColunaEntrada = z.object({
  nome: TextoEntrada,
  cor: z.string().max(32).default(''),
  wip: z.union([z.number(), z.string().max(32)]).default(0),
  concluida: z.boolean().default(false),
});
export type ColunaEntrada = z.input<typeof ColunaEntrada>;

/** Editar coluna (api.php:465-484): ausentes ficam como estão. */
export const ColunaAtualizacao = z.object({
  nome: TextoEntrada.optional(),
  cor: z.string().max(32).optional(),
  wip: z.union([z.number(), z.string().max(32)]).optional(),
  concluida: z.boolean().optional(),
});
export type ColunaAtualizacao = z.infer<typeof ColunaAtualizacao>;

/** Excluir coluna (api.php:486-502): com cartões, o destino é obrigatório. */
export const ConsultaExcluirColuna = z.object({ moverPara: z.string().max(32).optional() });
export type ConsultaExcluirColuna = z.infer<typeof ConsultaExcluirColuna>;

export const ReordenarColunasEntrada = z.object({ ids: z.array(z.number().int()).max(10_000) });
export type ReordenarColunasEntrada = z.infer<typeof ReordenarColunasEntrada>;
