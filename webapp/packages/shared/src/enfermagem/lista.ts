/**
 * Lista de pacientes (EF31-EF36, pacientes.php) e as opções dos filtros e do
 * cadastro. A consulta é um POST com o filtro no CORPO: a busca por nome, o
 * procedimento e o médico nunca vão para a URL (XE3). Os campos são texto,
 * como no PHP: valor desconhecido em status ou alerta devolve lista vazia
 * (EF32), mês ou ano fora da faixa ignoram o filtro de mês (EF31, XE14).
 */
import { z } from 'zod';
import { TEXTO_CURTO_MAX_CONTRATO } from './catalogo';
import { Alerta, DataIso, IdCirurgia, JanelaVigilancia, StatusVigilancia } from './comum';

const textoCurto = z.string().max(TEXTO_CURTO_MAX_CONTRATO);
const campoCurto = z.string().max(40);

export const FiltroCirurgias = z.object({
  /** Nome, médico ou celular (LIKE nos três, EF31). Só no corpo do POST. */
  busca: textoCurto.default(''),
  /** Uma das chaves de status, 'fila' (ligar + em andamento, XE13) ou vazio. */
  status: campoCurto.default(''),
  /** 'vermelho', 'amarelo', 'verde' ou vazio (não há filtro "sem alerta"). */
  alerta: campoCurto.default(''),
  /** '1', '0' ou vazio. */
  protese: campoCurto.default(''),
  /** 'vencido' (retorno de 60 ou 90 vencido, XE13) ou vazio. */
  retorno: campoCurto.default(''),
  /** Igualdade sem caixa nem acento (collation). Só no corpo do POST. */
  procedimento: textoCurto.default(''),
  /** Igualdade sem caixa nem acento (collation). Só no corpo do POST. */
  medico: textoCurto.default(''),
  /** Mês 1-12 e ano 2000-9999 filtram pela data da cirurgia; fora disso, sem filtro de mês. */
  mes: campoCurto.default(''),
  ano: campoCurto.default(''),
  /** Sem mês: false = janela de vigilância (PE1); true = todas as datas. */
  todasAsDatas: z.boolean().default(false),
  /** (int) do PHP: menor que 1 vira 1; maior que o total vira a última. */
  pagina: campoCurto.default('1'),
});
export type FiltroCirurgias = z.infer<typeof FiltroCirurgias>;
export type FiltroCirurgiasEntrada = z.input<typeof FiltroCirurgias>;

/** Uma linha da tabela (pacientes.php:170-183): só as colunas que a tela mostra (XE7). */
export const ItemListaCirurgias = z.object({
  id: IdCirurgia,
  paciente: z.string(),
  dataCirurgia: DataIso,
  medico: z.string(),
  procedimento: z.string(),
  protese: z.boolean(),
  status: StatusVigilancia,
  alerta: Alerta,
});
export type ItemListaCirurgias = z.infer<typeof ItemListaCirurgias>;

export const PaginacaoEnfermagem = z.object({
  total: z.number().int().nonnegative(),
  pagina: z.number().int().positive(),
  paginas: z.number().int().positive(),
  porPagina: z.number().int().positive(),
});
export type PaginacaoEnfermagem = z.infer<typeof PaginacaoEnfermagem>;

export const ListaCirurgiasResposta = z.object({
  itens: z.array(ItemListaCirurgias),
  paginacao: PaginacaoEnfermagem,
  /** A janela em vigor (sem mês e sem "todas as datas"); null quando não há janela. */
  janela: JanelaVigilancia.nullable(),
});
export type ListaCirurgiasResposta = z.infer<typeof ListaCirurgiasResposta>;

/**
 * Opções dos filtros e do cadastro (EF21, EF22): procedimentos ativos e
 * sugestões de médicos, cada lista com até TETO_NOMES_POR_RESPOSTA nomes
 * (seg2-01, XE23); `...Cortados` diz que havia mais.
 */
export const OpcoesResposta = z.object({
  procedimentos: z.array(z.object({ nome: z.string(), protesePadrao: z.boolean() })),
  medicos: z.array(z.string()),
  procedimentosCortados: z.boolean(),
  medicosCortados: z.boolean(),
});
export type OpcoesResposta = z.infer<typeof OpcoesResposta>;
