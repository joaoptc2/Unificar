/**
 * Contratos das férias do RH, parte (b): a lista, o cadastro e a edição pelo
 * RH, a decisão (aprovar/rejeitar) e o bloco que as férias põem na agenda;
 * mais a entrada do pedido do funcionário, cujo serviço a parte (b) porta e
 * cuja tela é da parte (c) (Minha Área, RH9). Requisitos RHB34-RHB43 de
 * docs/porte-rh.md.
 */
import { z } from 'zod';
import { LIMITES_RH } from './catalogo';
import {
  CampoData,
  CampoInteiro,
  CARACTERES_MAX_TEXTO,
  DataBanco,
  DataHoraBanco,
  IdRegistro,
  intRh,
  OpcaoRh,
  Paginacao,
  stringRh,
  textoRh,
} from './comum';

/** ENUM `rh_vacations.status`, na ordem da coluna e do filtro (V/vacations/index.php:15). */
export const STATUS_FERIAS = [
  'planejada',
  'solicitada',
  'aprovada',
  'em_gozo',
  'concluida',
  'rejeitada',
] as const;
export type StatusFerias = (typeof STATUS_FERIAS)[number];

/** Rótulos do selo (Vacation::STATUS_LABELS, M/Vacation.php:8-15). */
export const ROTULOS_STATUS_FERIAS: Record<StatusFerias, string> = {
  planejada: 'Planejada',
  solicitada: 'Solicitada',
  aprovada: 'Aprovada',
  rejeitada: 'Rejeitada',
  em_gozo: 'Em gozo',
  concluida: 'Concluída',
};

/**
 * Rótulo das opções do filtro e do status do formulário: `ucfirst` do código
 * cru (V/vacations/index.php:16, form.php:99) — "Em_gozo", "Concluida".
 */
export const rotuloCruDoStatus = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Status que o formulário oferece (V/vacations/form.php:98): não tem "rejeitada". */
export const STATUS_DO_FORMULARIO_FERIAS = [
  'planejada',
  'solicitada',
  'aprovada',
  'em_gozo',
  'concluida',
] as const;

/** Só estas aparecem com editar/aprovar/rejeitar na lista (V/vacations/index.php:40). */
export const STATUS_DECIDIVEIS_FERIAS = ['planejada', 'solicitada'] as const;

/** Não contam na sobreposição (Vacation::overlapping, M/Vacation.php:30). */
export const STATUS_FORA_DA_SOBREPOSICAO = ['rejeitada', 'concluida'] as const;

/** Contam como férias na escala mensal (C/ShiftController.php:216). */
export const STATUS_FERIAS_NA_ESCALA = ['aprovada', 'em_gozo', 'concluida'] as const;

/** Teto do abono no formulário (V/vacations/form.php:89) e no pedido (C/VacationController.php:133). */
export const ABONO_MAXIMO_FERIAS = 10;
/** Parcelas (V/vacations/form.php:82). */
export const PARCELAS_FERIAS = [1, 2, 3] as const;
/** Teto de dias do pedido do funcionário (C/VacationController.php:140-141). */
export const DIAS_MAXIMOS_PEDIDO_FERIAS = 30;
/** Observação do pedido do funcionário (C/VacationController.php:134). */
export const CARACTERES_NOTA_PEDIDO_FERIAS = 1000;

/** Dias de gozo: `|fim − início| + 1`, mínimo 1 (C/VacationController.php:188). */
export function diasDeGozo(inicio: string, fim: string): number {
  const ms =
    Date.UTC(+fim.slice(0, 4), +fim.slice(5, 7) - 1, +fim.slice(8, 10)) -
    Date.UTC(+inicio.slice(0, 4), +inicio.slice(5, 7) - 1, +inicio.slice(8, 10));
  return Math.max(1, Math.abs(Math.round(ms / 86_400_000)) + 1);
}

// ── Bloco na agenda (RHB40, RHB41; DR109) ───────────────────────────────

/** Cor e tipo do bloco (C/VacationController.php:210). */
export const BLOCO_FERIAS_NA_AGENDA = {
  cor: '#6610f2',
  tipo: 'compromisso',
  nomePadrao: 'Funcionario',
} as const;

/** Título do bloco: "Ferias: {nome} [vac:{id}]"; nome vazio vira "Funcionario". */
export function tituloDoBlocoDeFerias(nome: string, idFerias: number): string {
  return `Ferias: ${nome !== '' ? nome : BLOCO_FERIAS_NA_AGENDA.nomePadrao} [vac:${idFerias}]`;
}

/**
 * Id das férias pelo título de um evento no formato do PHP — o fim exato
 * " [vac:{id}]" com os colchetes e o começo "Ferias: " (DR109). O app lê
 * assim as linhas que o PHP gravou e as que a migração do D não ligou.
 */
export function idDasFeriasNoTitulo(titulo: string): number | null {
  const m = /^Ferias: .* \[vac:(\d{1,10})\]$/s.exec(titulo);
  if (!m) return null;
  const id = Number(m[1]);
  return id > 0 && id <= 4294967295 ? id : null;
}

/**
 * Padrão `LIKE` que acha só o bloco destas férias (XR109): o fim exato com os
 * colchetes e o número inteiro. O PHP excluía com `'Ferias:%{id}%'` e levava
 * os blocos de outras férias (PDR105). `%`, `_` e `\` não ocorrem no número.
 */
export const likeDoBlocoDeFerias = (idFerias: number) => `Ferias: % [vac:${idFerias}]`;

// ── Lista (RHB34) ───────────────────────────────────────────────────────

export const FiltroFerias = z.object({
  status: z.enum(STATUS_FERIAS).or(z.literal('')).optional().default(''),
  p: z.coerce.number().int().min(1).max(1_000_000).optional().default(1),
});
export type FiltroFerias = z.infer<typeof FiltroFerias>;

export const ItemFerias = z.object({
  id: IdRegistro,
  funcionarioId: IdRegistro,
  funcionario: z.string(),
  /** Nome do setor ou null ("-" na tela). */
  departamento: z.string().nullable(),
  inicio: DataBanco.nullable(),
  fim: DataBanco.nullable(),
  dias: z.number().int(),
  status: z.enum(STATUS_FERIAS),
});
export type ItemFerias = z.infer<typeof ItemFerias>;

export const ListaFeriasResposta = z.object({ itens: z.array(ItemFerias), paginacao: Paginacao });
export type ListaFeriasResposta = z.infer<typeof ListaFeriasResposta>;

// ── Cadastro e edição pelo RH (RHB35-RHB38) ─────────────────────────────

/**
 * Entrada do formulário do RH (formData, C/VacationController.php:184-199):
 * parcela presa entre 1 e 3; status vazio vira `planejada`; período
 * aquisitivo vazio vira o início/fim do gozo (feito pelo serviço, com os
 * dias). O app recusa (DR116, XR108): fim antes do início, status fora da
 * lista (422), abono fora de 0-10 e, na edição, sobreposição com outras
 * férias e id inexistente (404). O abono vazio é 0 (Sanitize::int).
 */
export const FeriasEntrada = z.object({
  employee_id: CampoInteiro,
  start_date: CampoData,
  end_date: CampoData,
  period_start: CampoData,
  period_end: CampoData,
  sold_days: CampoInteiro,
  installment: CampoInteiro.transform((n) => Math.max(1, Math.min(3, n))),
  status: z
    .union([z.string().max(LIMITES_RH.caracteresFiltro), z.null()])
    .optional()
    .transform((v) => {
      const t = stringRh(v ?? '');
      return t === '' ? 'planejada' : t;
    }),
  notes: textoRh(CARACTERES_MAX_TEXTO),
});
export type FeriasEntrada = z.infer<typeof FeriasEntrada>;

/**
 * Coleta do PHP sobre a entrada já normalizada: dias e período aquisitivo
 * padrão. Sem início ou fim, dias 0 (o serviço recusa antes, RHB36).
 */
export function coletaDasFerias(
  e: Pick<FeriasEntrada, 'start_date' | 'end_date' | 'period_start' | 'period_end'>,
) {
  const dias = e.start_date && e.end_date ? diasDeGozo(e.start_date, e.end_date) : 0;
  return {
    dias,
    periodoInicio: e.period_start ?? e.start_date,
    periodoFim: e.period_end ?? e.end_date,
  };
}

export const FeriasParaEditar = z.object({
  id: IdRegistro,
  employee_id: IdRegistro,
  start_date: DataBanco.nullable(),
  end_date: DataBanco.nullable(),
  period_start: DataBanco,
  period_end: DataBanco,
  days: z.number().int(),
  sold_days: z.number().int(),
  installment: z.number().int(),
  status: z.enum(STATUS_FERIAS),
  notes: z.string().nullable(),
  approved_at: DataHoraBanco.nullable(),
});
export type FeriasParaEditar = z.infer<typeof FeriasParaEditar>;

/** Funcionários do select: os ativos, mais o atual inativo marcado (DR114; o PHP trocava, PDR110). */
export const OpcoesFerias = z.object({ funcionarios: z.array(OpcaoRh) });
export type OpcoesFerias = z.infer<typeof OpcoesFerias>;

/**
 * Decisão (approve, C/VacationController.php:86-100): `aprovar` aprova;
 * qualquer outro valor rejeita, como o PHP. A resposta vai para a
 * solicitação ligada e para o aviso ao funcionário.
 */
export const DecisaoFeriasEntrada = z.object({
  decision: z
    .union([z.string().max(LIMITES_RH.caracteresFiltro), z.null()])
    .optional()
    .transform((v): 'aprovada' | 'rejeitada' => (stringRh(v ?? '') === 'aprovar' ? 'aprovada' : 'rejeitada')),
  response: textoRh(CARACTERES_MAX_TEXTO),
});
export type DecisaoFeriasEntrada = z.infer<typeof DecisaoFeriasEntrada>;

// ── Pedido do funcionário (serviço da parte b, tela da parte c; RHB42) ──

/**
 * Entrada do pedido (request, C/VacationController.php:120-182): abono preso
 * entre 0 e 10; observação cortada em 1000. As regras (datas, passado, 30
 * dias, sobreposição) e a ordem das mensagens são do serviço `pedirFerias`.
 */
export const PedidoFeriasEntrada = z.object({
  start_date: CampoData,
  end_date: CampoData,
  period_start: CampoData,
  period_end: CampoData,
  sold_days: z
    .union([z.string().max(64), z.number(), z.null()])
    .optional()
    .transform((v) => Math.max(0, Math.min(ABONO_MAXIMO_FERIAS, intRh(v ?? 0)))),
  notes: textoRh(CARACTERES_MAX_TEXTO).transform((t) =>
    [...t].slice(0, CARACTERES_NOTA_PEDIDO_FERIAS).join(''),
  ),
});
export type PedidoFeriasEntrada = z.infer<typeof PedidoFeriasEntrada>;
