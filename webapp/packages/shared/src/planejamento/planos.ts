/**
 * Planos de trabalho e os itens da árvore 5W2H (pages/plans.php,
 * pages/api.php:133-274; docs/porte-planejamento.md, PL18 a PL68).
 */
import { z } from 'zod';
import {
  DataBanco,
  DataHoraBanco,
  IdOpcional,
  IdRegistro,
  PrioridadeItem,
  StatusItem,
  StatusPlano,
  StatusPlanoEditavel,
  TextoEntrada,
  TipoItem,
  TipoPlano,
} from './comum';

// ---------------------------------------------------------------- lista

/**
 * Filtros da lista (plans.php:621-646), como texto, como o PHP os lê: status
 * 'open' (padrão) = rascunho e ativo, '' = todos, um dos 4 status, outro valor
 * = todos; tipo fora dos 6 = todos; responsável > 0.
 */
export const ConsultaListaPlanos = z.object({
  busca: z.string().max(1000).optional(),
  status: z.string().max(32).optional(),
  tipo: z.string().max(32).optional(),
  responsavel: z.string().max(32).optional(),
});
export type ConsultaListaPlanos = z.infer<typeof ConsultaListaPlanos>;

export const ItemListaPlanos = z.object({
  id: IdRegistro,
  titulo: z.string(),
  setor: z.string().nullable(),
  tipo: TipoPlano,
  status: StatusPlano,
  responsavel: z.string().nullable(),
  inicio: DataBanco.nullable(),
  fim: DataBanco.nullable(),
  progresso: z.number().int(),
  acoesTotal: z.number().int().nonnegative(),
  acoesFeitas: z.number().int().nonnegative(),
  atrasados: z.number().int().nonnegative(),
});
export type ItemListaPlanos = z.infer<typeof ItemListaPlanos>;

export const ListaPlanosResposta = z.object({
  planos: z.array(ItemListaPlanos),
  pode: z.object({ criar: z.boolean(), editar: z.boolean(), excluir: z.boolean(), exportar: z.boolean() }),
});
export type ListaPlanosResposta = z.infer<typeof ListaPlanosResposta>;

// ---------------------------------------------------------------- formulário

/**
 * Dados do plano (plans.php:42-60). Texto como digitado: o servidor faz o trim,
 * os cortes (200/150), as datas inválidas → vazias, o tipo inválido → plano de
 * trabalho e o responsável inativo → nenhum, como o PHP.
 */
export const PlanoEntrada = z.object({
  titulo: TextoEntrada,
  descricao: TextoEntrada.default(''),
  tipo: z.string().max(32).default('work_plan'),
  status: z.string().max(32).optional(),
  setor: TextoEntrada.default(''),
  responsavelId: IdOpcional,
  inicio: z.string().max(32).default(''),
  fim: z.string().max(32).default(''),
});
export type PlanoEntrada = z.input<typeof PlanoEntrada>;

/** Criar: o modelo escolhido e qual modelo o formulário já refletia (tpl_applied, plans.php:70-80). */
export const NovoPlanoEntrada = PlanoEntrada.extend({
  modeloId: IdOpcional,
  modeloAplicado: IdOpcional,
});
export type NovoPlanoEntrada = z.input<typeof NovoPlanoEntrada>;

export const StatusPlanoEntrada = z.object({ status: StatusPlanoEditavel });
export type StatusPlanoEntrada = z.infer<typeof StatusPlanoEntrada>;

/** Modelo de plano ativo oferecido no "Novo plano" (plans.php:250-262). */
export const ModeloPlanoParaUso = z.object({
  id: IdRegistro,
  nome: z.string(),
  descricao: z.string().nullable(),
  icone: z.string().nullable(),
  /** O tipo do modelo (válido) ou plano de trabalho. */
  tipoPlano: TipoPlano,
});
export type ModeloPlanoParaUso = z.infer<typeof ModeloPlanoParaUso>;

export const ModelosPlanoResposta = z.object({ modelos: z.array(ModeloPlanoParaUso) });
export type ModelosPlanoResposta = z.infer<typeof ModelosPlanoResposta>;

/** O plano para o formulário de edição. */
export const PlanoEmEdicao = z.object({
  id: IdRegistro,
  titulo: z.string(),
  descricao: z.string().nullable(),
  tipo: TipoPlano,
  status: StatusPlano,
  setor: z.string().nullable(),
  responsavelId: IdRegistro.nullable(),
  inicio: DataBanco.nullable(),
  fim: DataBanco.nullable(),
});
export type PlanoEmEdicao = z.infer<typeof PlanoEmEdicao>;

// ---------------------------------------------------------------- itens

/** Item da árvore, no formato de plan_item_to_array (lib.php:406-434). */
export const ItemPlano = z.object({
  id: IdRegistro,
  planoId: IdRegistro,
  paiId: IdRegistro.nullable(),
  tipo: TipoItem,
  titulo: z.string(),
  /** "Por quê". */
  descricao: z.string(),
  onde: z.string(),
  /** "Como". */
  como: z.string(),
  custo: z.number().nullable(),
  responsavelId: IdRegistro.nullable(),
  /** Nome livre (quando não é usuário). */
  responsavelNome: z.string(),
  /** O que a tela mostra: nome do usuário ou o nome livre. */
  responsavelRotulo: z.string(),
  inicio: DataBanco.nullable(),
  prazo: DataBanco.nullable(),
  status: StatusItem,
  prioridade: PrioridadeItem,
  progresso: z.number().int(),
  indicador: z.string(),
  ordem: z.number().int(),
  concluidoEm: DataHoraBanco.nullable(),
  /** Aberto (nem concluído nem cancelado) e prazo < hoje (São Paulo). */
  atrasado: z.boolean(),
});
export type ItemPlano = z.infer<typeof ItemPlano>;

/** Resposta de toda escrita de item: recalculado (api.php:69-74). */
export const RespostaItens = z.object({
  progresso: z.number().int().min(0).max(100),
  itens: z.array(ItemPlano),
  id: IdRegistro.optional(),
});
export type RespostaItens = z.infer<typeof RespostaItens>;

/** Adicionar (api.php:145-177): tipo inválido → o próximo do pai ou objetivo. */
export const NovoItemEntrada = z.object({
  titulo: TextoEntrada,
  tipo: z.string().max(32).optional(),
  paiId: IdOpcional,
  prioridade: z.string().max(32).optional(),
});
export type NovoItemEntrada = z.input<typeof NovoItemEntrada>;

/**
 * Editar (api.php:179-216). Ausentes: título, status, prioridade, tipo e
 * progresso ficam como estão; os demais ficam NULOS (é o que o PHP faz — a
 * tela manda sempre todos).
 */
export const ItemEntrada = z.object({
  titulo: TextoEntrada.optional(),
  tipo: z.string().max(32).optional(),
  status: z.string().max(32).optional(),
  prioridade: z.string().max(32).optional(),
  progresso: z.union([z.number(), z.string().max(32)]).optional(),
  descricao: TextoEntrada.optional(),
  onde: TextoEntrada.optional(),
  como: TextoEntrada.optional(),
  /** Como digitado: vírgula ou ponto; vazio = nulo. */
  custo: z.string().max(64).optional(),
  responsavelId: IdOpcional,
  responsavelNome: TextoEntrada.optional(),
  inicio: z.string().max(32).optional(),
  prazo: z.string().max(32).optional(),
  indicador: TextoEntrada.optional(),
});
export type ItemEntrada = z.input<typeof ItemEntrada>;

/** Concluir (true, o padrão) ou reabrir (api.php:224-234). */
export const ConcluirItemEntrada = z.object({ concluido: z.boolean().default(true) });
export type ConcluirItemEntrada = z.input<typeof ConcluirItemEntrada>;

export const MoverItemEntrada = z.object({ direcao: z.enum(['up', 'down']).default('down') });
export type MoverItemEntrada = z.input<typeof MoverItemEntrada>;

/** Reordenar os filhos de um pai (api.php:264-274; até 500 ids). */
export const ReordenarItensEntrada = z.object({
  paiId: IdOpcional,
  ids: z.array(z.number().int()).max(10_000),
});
export type ReordenarItensEntrada = z.infer<typeof ReordenarItensEntrada>;

// ---------------------------------------------------------------- página do plano

/** Uma barra do Gantt (plans.php:576-596), já calculada na API (números do PHP). */
export const BarraGantt = z.object({
  itemId: IdRegistro,
  profundidade: z.number().int().nonnegative(),
  tipo: TipoItem,
  titulo: z.string(),
  inicio: DataBanco,
  fim: DataBanco,
  esquerda: z.number(),
  largura: z.number(),
  classe: z.enum(['concluido', 'atrasado', 'cancelado', 'andamento']),
  progresso: z.number().int(),
});
export type BarraGantt = z.infer<typeof BarraGantt>;

/** O cronograma (plans.php:400-424,560-604); null quando não há datas. */
export const GanttPlano = z
  .object({
    inicio: DataBanco,
    fim: DataBanco,
    dias: z.number().positive(),
    /** Primeiro dia de cada mês, com a largura em % (dias do mês / dias × 100). */
    meses: z.array(z.object({ mes: DataBanco, largura: z.number() })),
    barras: z.array(BarraGantt),
    /** Posição da linha de hoje (0–100) ou null fora da janela. */
    hoje: z.number().nullable(),
  })
  .nullable();
export type GanttPlano = z.infer<typeof GanttPlano>;

export const DetalhePlanoResposta = z.object({
  plano: z.object({
    id: IdRegistro,
    titulo: z.string(),
    descricao: z.string().nullable(),
    tipo: TipoPlano,
    status: StatusPlano,
    setor: z.string().nullable(),
    responsavel: z.string().nullable(),
    inicio: DataBanco.nullable(),
    fim: DataBanco.nullable(),
    progresso: z.number().int(),
  }),
  itens: z.array(ItemPlano),
  resumo: z.object({
    acoesTotal: z.number().int().nonnegative(),
    acoesFeitas: z.number().int().nonnegative(),
    atrasados: z.number().int().nonnegative(),
  }),
  gantt: GanttPlano,
  hoje: DataBanco,
  pode: z.object({
    editar: z.boolean(),
    editarDados: z.boolean(),
    arquivarExcluir: z.boolean(),
    exportar: z.boolean(),
    criarQuadro: z.boolean(),
    criarDiagrama: z.boolean(),
  }),
});
export type DetalhePlanoResposta = z.infer<typeof DetalhePlanoResposta>;

/** Papel do plano (plans.php:137-234): ?capa e ?imprimir não vazios valem, ?layout pelo (int) do PHP. */
export const ConsultaPapelPlano = z.object({
  capa: z.string().max(32).optional(),
  imprimir: z.string().max(32).optional(),
  layout: z.string().max(32).optional(),
});
export type ConsultaPapelPlano = z.infer<typeof ConsultaPapelPlano>;
