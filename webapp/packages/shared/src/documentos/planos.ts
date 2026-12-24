/**
 * Contratos dos planos de ação (PDCA) — docs/porte-documentos-parte2.md,
 * DI78–DI85. Não há edição nem exclusão de ação (DI81, §5 item 8).
 */
import { z } from 'zod';
import { DataBanco } from './comum';

export const TipoAcao = z.enum(['corrective', 'preventive', 'improvement']);
export type TipoAcao = z.infer<typeof TipoAcao>;

export const SituacaoAcao = z.enum(['pending', 'in_progress', 'done', 'cancelled']);
export type SituacaoAcao = z.infer<typeof SituacaoAcao>;

/** `indicator_id` do PHP: indicador fora do escopo ou inexistente mostra todos. */
export const FiltroPlanos = z.object({ indicador: z.string().max(32).default('') });
export type FiltroPlanos = z.input<typeof FiltroPlanos>;

export const ItemPlano = z.object({
  id: z.number().int().positive(),
  indicadorId: z.number().int().positive(),
  indicadorNome: z.string(),
  titulo: z.string(),
  /** Os 80 primeiros caracteres (XI10). */
  descricao: z.string().nullable(),
  tipo: TipoAcao,
  responsavel: z.string().nullable(),
  prazo: DataBanco.nullable(),
  situacao: SituacaoAcao,
  /** Prazo < hoje e não concluída nem cancelada (XI17). */
  atrasada: z.boolean(),
});
export type ItemPlano = z.infer<typeof ItemPlano>;

export const ListaPlanosResposta = z.object({
  indicador: z.object({ id: z.number().int().positive(), nome: z.string() }).nullable(),
  cartoes: z.object({
    pendentes: z.number().int().nonnegative(),
    emAndamento: z.number().int().nonnegative(),
    concluidas: z.number().int().nonnegative(),
    atrasadas: z.number().int().nonnegative(),
  }),
  /** Ordem: situação (pendente, em andamento, concluída, cancelada) e prazo. */
  itens: z.array(ItemPlano),
  total: z.number().int().nonnegative(),
  /** app (XI2): passou do teto de 1 000. */
  limitada: z.boolean(),
  /** Indicadores do escopo e do foco (até 500), para os seletores, agrupáveis pelo setor. */
  indicadores: z.array(
    z.object({ id: z.number().int().positive(), nome: z.string(), setor: z.string().nullable() }),
  ),
  /** O setor em foco que o servidor aplicou (0 = todos): a tela o confere com o seletor do topo (web1-02). */
  setorEmFocoId: z.number().int().nonnegative(),
});
export type ListaPlanosResposta = z.infer<typeof ListaPlanosResposta>;

/** Nova ação (DI83): texto cru; tipo e prazo conferidos pelo servidor (XI28). */
export const NovaAcaoEntrada = z.object({
  indicadorId: z.string().max(32).default(''),
  titulo: z.string().max(10_000).default(''),
  descricao: z.string().max(100_000).default(''),
  tipo: z.string().max(64).default('corrective'),
  causaRaiz: z.string().max(100_000).default(''),
  responsavel: z.string().max(10_000).default(''),
  prazo: z.string().max(64).default(''),
});
export type NovaAcaoEntrada = z.input<typeof NovaAcaoEntrada>;

export const TrocaSituacaoAcaoEntrada = z.object({
  situacao: z.string().max(64),
  /** Gravada só com "concluída" e não vazia (DI84); nenhuma tela do PHP envia. */
  verificacao: z.string().max(100_000).default(''),
});
export type TrocaSituacaoAcaoEntrada = z.input<typeof TrocaSituacaoAcaoEntrada>;

export const TrocaVinculoAcaoEntrada = z.object({ indicadorId: z.string().max(32) });
export type TrocaVinculoAcaoEntrada = z.input<typeof TrocaVinculoAcaoEntrada>;
