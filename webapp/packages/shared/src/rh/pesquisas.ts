/**
 * Contratos das pesquisas (RH10; docs/porte-rh-parte-c.md, RHC38–RHC52,
 * XR212, U4). As perguntas e a conferência das respostas estão em
 * perguntas.ts (reutilizáveis).
 */
import { z } from 'zod';
import { cortarCaracteres } from '../administracao/comum';
import {
  CampoData,
  CampoInteiro,
  CampoMarcado,
  DataBanco,
  DataHoraBanco,
  IdRegistro,
  OpcaoRh,
  stringRh,
} from './comum';
import { EstatisticaDaPergunta, OpcoesPergunta, TIPOS_PERGUNTA } from './perguntas';
import {
  LIMITES_RH_PARTE_C,
  SITUACOES_PESQUISA,
  TIPOS_PESQUISA,
  type SituacaoPesquisa,
  type TipoPesquisa,
} from './parteC';

/** Formulário (RHC40, RHC41): tipo fora → clima; situação fora → rascunho; descrição vazia ou "0" → null. */
export const FormularioPesquisa = z.object({
  titulo: z
    .unknown()
    .optional()
    .transform((v) =>
      typeof v === 'string' ? cortarCaracteres(stringRh(v), LIMITES_RH_PARTE_C.caracteresTituloPesquisa) : '',
    ),
  descricao: z
    .unknown()
    .optional()
    .transform((v) => {
      const t = typeof v === 'string' ? stringRh(v) : '';
      return t === '' || t === '0' ? null : t;
    }),
  tipo: z
    .unknown()
    .optional()
    .transform((v): TipoPesquisa =>
      typeof v === 'string' && (TIPOS_PESQUISA as readonly string[]).includes(v)
        ? (v as TipoPesquisa)
        : 'clima',
    ),
  situacao: z
    .unknown()
    .optional()
    .transform((v): SituacaoPesquisa =>
      typeof v === 'string' && (SITUACOES_PESQUISA as readonly string[]).includes(v)
        ? (v as SituacaoPesquisa)
        : 'rascunho',
    ),
  anonima: CampoMarcado,
  departamentoId: CampoInteiro.transform((n) => (n > 0 ? n : null)),
  portal: CampoMarcado,
  enviarEmail: CampoMarcado,
  inicio: CampoData,
  fim: CampoData,
  /** As perguntas do construtor; normalizadas por normalizarPerguntas. */
  perguntas: z.array(z.unknown()).max(200).default([]),
});
export type FormularioPesquisa = z.infer<typeof FormularioPesquisa>;

/** Pergunta como o formulário de resposta a mostra. */
export const PerguntaDaPesquisa = z.object({
  id: IdRegistro,
  pergunta: z.string(),
  tipo: z.enum(TIPOS_PERGUNTA),
  opcoes: OpcoesPergunta.nullable(),
  obrigatoria: z.boolean(),
  apoio: z.string().nullable(),
});
export type PerguntaDaPesquisa = z.infer<typeof PerguntaDaPesquisa>;

/** Cartão da lista (RHC39). */
export const PesquisaDaLista = z.object({
  id: IdRegistro,
  titulo: z.string(),
  tipo: z.enum(TIPOS_PESQUISA),
  situacao: z.enum(SITUACOES_PESQUISA),
  anonima: z.boolean(),
  portal: z.boolean(),
  email: z.boolean(),
  emailEnviadoEm: DataHoraBanco.nullable(),
  departamento: z.string().nullable(),
  perguntas: z.number().int().nonnegative(),
  participacoes: z.number().int().nonnegative(),
  inicio: DataBanco.nullable(),
  fim: DataBanco.nullable(),
  aberta: z.boolean(),
});
export type PesquisaDaLista = z.infer<typeof PesquisaDaLista>;

/** Resultados (RHC48). */
export const ResultadoPesquisa = z.object({
  pesquisa: PesquisaDaLista.extend({ descricao: z.string().nullable() }),
  participantes: z.number().int().nonnegative(),
  publico: z.number().int().nonnegative(),
  /** min(100, round(participantes × 100 / público)); null sem público. */
  taxa: z.number().int().min(0).max(100).nullable(),
  perguntas: z.array(z.object({ pergunta: PerguntaDaPesquisa, estatistica: EstatisticaDaPergunta })),
});
export type ResultadoPesquisa = z.infer<typeof ResultadoPesquisa>;

/** Resposta (RHC49): pergunta → valor (texto, número ou lista na múltipla). */
export const RespostaPesquisa = z.object({
  respostas: z.record(
    z.string().regex(/^\d{1,10}$/),
    z.union([z.string().max(20_000), z.number(), z.array(z.string().max(1000)).max(500), z.null()]),
  ),
});
export type RespostaPesquisa = z.infer<typeof RespostaPesquisa>;

/** Opções do formulário: departamentos ativos e o inativo já gravado, marcado (XR212). */
export const OpcoesPesquisa = z.object({ departamentos: z.array(OpcaoRh) });
export type OpcoesPesquisa = z.infer<typeof OpcoesPesquisa>;

/** Texto do erro da resposta (RHC49): até 60 caracteres de cada pergunta, separadas por "; ". */
export function trechoDaPergunta(pergunta: string): string {
  return cortarCaracteres(pergunta, LIMITES_RH_PARTE_C.caracteresPerguntaNoErro);
}

/** Aberta (RHC47): ativa e hoje entre início e fim (os vazios não limitam). */
export function pesquisaAberta(
  p: { situacao: SituacaoPesquisa; inicio: string | null; fim: string | null },
  hoje: string,
): boolean {
  if (p.situacao !== 'ativa') return false;
  if (p.inicio !== null && hoje < p.inicio) return false;
  if (p.fim !== null && hoje > p.fim) return false;
  return true;
}
