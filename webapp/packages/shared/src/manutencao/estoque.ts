/**
 * Estoque (M/pages/stock.php; docs/porte-manutencao.md MA237-MA242).
 */
import { z } from 'zod';
import { StatusAtivo, TipoMovimentacao } from './catalogo';
import {
  CARACTERES_MAX_TEXTO,
  DataHoraBanco,
  IdRegistro,
  MensagemResposta,
  PaginaPedida,
  Paginacao,
  floatPhp,
  inteiroComoPhp,
  textoAparado,
  textoOuNulo,
} from './comum';

/** Filtro da lista (MA237): `filter` → busca, `filter_stock` → saldo (`low`/`ok`; outro não filtra). */
export const FiltroEstoque = z.object({
  busca: textoAparado(200),
  saldo: z
    .unknown()
    .optional()
    .transform((v): 'low' | 'ok' | null => (v === 'low' || v === 'ok' ? v : null)),
  pagina: PaginaPedida,
});
export type FiltroEstoque = z.input<typeof FiltroEstoque>;

export const LinhaPeca = z.object({
  id: IdRegistro,
  codigo: z.string().nullable(),
  nome: z.string(),
  quantidade: z.number().int(),
  minimo: z.number().int(),
  unidade: z.string().nullable(),
  custoUnitario: z.number(),
  status: z.string(),
});
export type LinhaPeca = z.infer<typeof LinhaPeca>;

export const ListaEstoqueResposta = z.object({ itens: z.array(LinhaPeca), paginacao: Paginacao });
export type ListaEstoqueResposta = z.infer<typeof ListaEstoqueResposta>;

/** `max(0, (int))` e `max(0, (float))` do PHP (MA238). */
const inteiroNaoNegativo = (padrao: number) => inteiroComoPhp(padrao).transform((n) => Math.max(0, n));
const custoNaoNegativo = z
  .union([z.string().max(64), z.number(), z.null()])
  .optional()
  .transform((v) => Math.max(0, typeof v === 'number' ? v : floatPhp(v ?? '0')));

/**
 * Nova peça (MA238): nome aparado (obrigatório no servidor); unidade
 * aparada com padrão "un" quando o campo não vem (vazio grava vazio, como o
 * PHP); quantidade e mínimo `max(0, int)` (mínimo padrão 5); custo
 * `max(0, float)`; textos vazios → nulos.
 */
export const PecaEntrada = z.object({
  nome: textoAparado(),
  codigo: textoOuNulo(),
  unidade: textoAparado(64).default('un'),
  quantidade: inteiroNaoNegativo(0),
  minimo: inteiroNaoNegativo(5),
  custoUnitario: custoNaoNegativo,
  fornecedor: textoOuNulo(),
  localizacao: textoOuNulo(),
  descricao: textoOuNulo(CARACTERES_MAX_TEXTO),
});
export type PecaEntrada = z.input<typeof PecaEntrada>;
export type PecaColetada = z.output<typeof PecaEntrada>;

/** Edição (MA239): sem a quantidade; com o status no ENUM (XM104). */
export const PecaEdicaoEntrada = PecaEntrada.omit({ quantidade: true }).extend({
  status: StatusAtivo.default('active'),
});
export type PecaEdicaoEntrada = z.input<typeof PecaEdicaoEntrada>;

export const GravacaoPecaResposta = MensagemResposta.extend({ id: IdRegistro });
export type GravacaoPecaResposta = z.infer<typeof GravacaoPecaResposta>;

/**
 * Movimentação (MA240): o tipo vai como texto — fora dos três, o servidor
 * responde "Tipo de movimentação inválido." (a mensagem do PHP);
 * quantidade `max(1, int)`; motivo vazio → nulo.
 */
export const MovimentacaoEntrada = z.object({
  tipo: z.string().max(32).default('entry'),
  quantidade: inteiroComoPhp(1).transform((n) => Math.max(1, n)),
  motivo: textoOuNulo(),
});
export type MovimentacaoEntrada = z.input<typeof MovimentacaoEntrada>;

export const LinhaMovimentacao = z.object({
  tipo: TipoMovimentacao.or(z.string()),
  quantidade: z.number().int(),
  motivo: z.string().nullable(),
  usuario: z.string().nullable(),
  em: DataHoraBanco,
});
export type LinhaMovimentacao = z.infer<typeof LinhaMovimentacao>;

/** A tela da peça (MA239, MA241): os campos e as 20 movimentações mais recentes. */
export const PecaDetalhe = z.object({
  peca: LinhaPeca.extend({
    fornecedor: z.string().nullable(),
    localizacao: z.string().nullable(),
    descricao: z.string().nullable(),
  }),
  movimentacoes: z.array(LinhaMovimentacao),
});
export type PecaDetalhe = z.infer<typeof PecaDetalhe>;
