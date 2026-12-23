/**
 * Painel do Planejamento (pages/dashboard.php; docs/porte-planejamento.md,
 * PL9 a PL17). Cada bloco só vem com a permissão de ver o recurso; sem ela,
 * as contagens são 0 e as listas vêm vazias, como no PHP.
 */
import { z } from 'zod';
import {
  DataBanco,
  IdRegistro,
  PrioridadeCartao,
  PrioridadeItem,
  StatusItem,
  StatusPlano,
  TipoItem,
  TipoQuadro,
} from './comum';

/** Os números do topo (dashboard.php:20-40). */
export const ContagensPainel = z.object({
  planosAtivos: z.number().int().nonnegative(),
  /** draft + active: a tela mostra " (+N rascunho)" quando passa dos ativos. */
  planosEmAberto: z.number().int().nonnegative(),
  acoesAtrasadas: z.number().int().nonnegative(),
  /** Quadros visíveis não arquivados (a consulta da lista: no máximo 300 — PDP11). */
  quadros: z.number().int().nonnegative(),
  diagramas: z.number().int().nonnegative(),
});
export type ContagensPainel = z.infer<typeof ContagensPainel>;

/** Minhas ações pendentes (dashboard.php:43-49). */
export const MinhaAcao = z.object({
  id: IdRegistro,
  titulo: z.string(),
  tipo: TipoItem,
  status: StatusItem,
  prioridade: PrioridadeItem,
  progresso: z.number().int(),
  prazo: DataBanco.nullable(),
  planoId: IdRegistro,
  planoTitulo: z.string(),
});
export type MinhaAcao = z.infer<typeof MinhaAcao>;

/** Meus cartões pendentes (dashboard.php:52-58; com a privacidade do quadro, XPL2). */
export const MeuCartao = z.object({
  id: IdRegistro,
  titulo: z.string(),
  prioridade: PrioridadeCartao,
  prazo: DataBanco.nullable(),
  pontos: z.number().int().nullable(),
  quadroId: IdRegistro,
  quadroNome: z.string(),
  colunaNome: z.string(),
});
export type MeuCartao = z.infer<typeof MeuCartao>;

/** Próximos vencimentos e atrasos, itens e cartões juntos (dashboard.php:61-99). */
export const Vencimento = z.object({
  tipo: z.enum(['item', 'cartao']),
  id: IdRegistro,
  titulo: z.string(),
  prazo: DataBanco,
  /** Título do plano ou nome do quadro. */
  onde: z.string(),
  /** Responsável (usuário ou nome livre do item); vazio = "—". */
  quem: z.string(),
  planoId: IdRegistro.nullable(),
  quadroId: IdRegistro.nullable(),
});
export type Vencimento = z.infer<typeof Vencimento>;

/** Planos em andamento (dashboard.php:102-108). */
export const PlanoRecente = z.object({
  id: IdRegistro,
  titulo: z.string(),
  status: StatusPlano,
  progresso: z.number().int(),
  fim: DataBanco.nullable(),
  responsavel: z.string().nullable(),
  acoesTotal: z.number().int().nonnegative(),
  acoesFeitas: z.number().int().nonnegative(),
});
export type PlanoRecente = z.infer<typeof PlanoRecente>;

/** Quadros recentes (dashboard.php:109,222-248). */
export const QuadroRecente = z.object({
  id: IdRegistro,
  nome: z.string(),
  tipo: TipoQuadro,
  privado: z.boolean(),
  cartoesTotal: z.number().int().nonnegative(),
  cartoesFeitos: z.number().int().nonnegative(),
  membros: z.number().int().nonnegative(),
});
export type QuadroRecente = z.infer<typeof QuadroRecente>;

export const PainelResposta = z.object({
  hoje: DataBanco,
  contagens: ContagensPainel,
  minhasAcoes: z.array(MinhaAcao),
  meusCartoes: z.array(MeuCartao),
  vencimentos: z.array(Vencimento),
  planosRecentes: z.array(PlanoRecente),
  quadrosRecentes: z.array(QuadroRecente),
  pode: z.object({
    verPlanos: z.boolean(),
    verQuadros: z.boolean(),
    verDiagramas: z.boolean(),
    verModelos: z.boolean(),
    criarPlano: z.boolean(),
    criarQuadro: z.boolean(),
    criarDiagrama: z.boolean(),
  }),
});
export type PainelResposta = z.infer<typeof PainelResposta>;
