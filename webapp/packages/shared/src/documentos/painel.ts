/**
 * Contrato do Dashboard e da Conformidade (DI86–DI95) e das contagens da
 * rotina de vencimento (§3.4) — docs/porte-documentos-parte2.md.
 */
import { z } from 'zod';
import { DataBanco, DataHoraBanco } from './comum';
import { DecimalBanco } from './indicadores';
import { NotificacaoDoModulo } from './notificacoes';

const contagem = z.number().int().nonnegative();

export const DocumentoDoPainel = z.object({
  id: z.number().int().positive(),
  titulo: z.string(),
  categoria: z.string().nullable(),
  /** Validade (vencendo e vencidos) ou próxima revisão (revisão pendente). */
  data: DataBanco,
  /** days_until: positivo no futuro, negativo no passado. */
  dias: z.number().int(),
});
export type DocumentoDoPainel = z.infer<typeof DocumentoDoPainel>;

export const IndicadorForaDaMeta = z.object({
  id: z.number().int().positive(),
  nome: z.string(),
  categoria: z.string().nullable(),
  ultimo: z.number(),
  meta: DecimalBanco,
  unidade: z.string().nullable(),
  casas: z.number().int().nonnegative(),
});
export type IndicadorForaDaMeta = z.infer<typeof IndicadorForaDaMeta>;

export const PainelResposta = z.object({
  agora: DataHoraBanco,
  /** Janela fixa de "vencendo" (DI87; §5 item 6). */
  janelaVencendoDias: z.number().int().positive(),
  documentos: z.object({
    total: contagem,
    vencidos: contagem,
    vencendo: contagem,
    validos: contagem,
    rascunhos: contagem,
    aguardandoRevisao: contagem,
    revisaoVencida: contagem,
    naoControlados: contagem,
  }),
  vencendo: z.array(DocumentoDoPainel).max(10),
  vencidos: z.array(DocumentoDoPainel).max(10),
  revisaoPendente: z.array(DocumentoDoPainel).max(20),
  indicadores: z.object({
    /** indicator_count: todos do escopo e foco. */
    total: contagem,
    /** Sobre os até 500 da lista (DI89). */
    naMeta: contagem,
    tolerancia: contagem,
    foraDaMeta: contagem,
    semDados: contagem,
    foraDaMetaLista: z.array(IndicadorForaDaMeta),
    limitada: z.boolean(),
  }),
  planos: z.object({ abertos: contagem, atrasados: contagem }),
  notificacoes: z.object({ naoLidas: contagem, recentes: z.array(NotificacaoDoModulo).max(5) }),
  percentuais: z.object({ docsEmDia: z.number(), indicadoresNaMeta: z.number() }),
  /** O setor em foco que o servidor aplicou (0 = todos): a tela o confere com o seletor do topo (web1-02). */
  setorEmFocoId: z.number().int().nonnegative(),
});
export type PainelResposta = z.infer<typeof PainelResposta>;

/** Contagens da tarefa documentos-vencimentos (registro de execução e journal): só números. */
export const ContagensVencimentos = z.object({
  vencendo: contagem,
  vencidos: contagem,
  notificacoes: contagem,
  emails: contagem,
  falhas: contagem,
});
export type ContagensVencimentos = z.infer<typeof ContagensVencimentos>;
