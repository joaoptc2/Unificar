/**
 * Contratos das listas de documentos controlados e não controlados e da
 * exportação CSV (M/controllers/documents.php: documents_index,
 * documents_uncontrolled, documents_export; M/models/document.php).
 *
 * Os filtros chegam como texto, como no PHP: um valor desconhecido não é erro
 * (não filtra). A lista lê só as colunas que a tela mostra (X13).
 */
import { z } from 'zod';
import { OrigemDocumento, StatusDocumento } from './catalogo';
import { DataBanco, DataHoraBanco, IdRegistro, PaginaPedida, Paginacao } from './comum';

/** Teto de abuso dos textos de filtro (o PHP não tem nenhum). */
const TEXTO_FILTRO = z.string().max(1000);

// ---------------------------------------------------------------------------
// Filtros (GET /controlados, /nao-controlados e os CSV)
// ---------------------------------------------------------------------------

export const FiltroDocumentosControlados = z.object({
  /** all, valid, expiring, expired, review_pending; outro valor não filtra (D19, D21). */
  filtro: z.string().max(64).default('all'),
  /** clean() no servidor; LIKE %busca% em título, responsável, categoria e código (D20). */
  busca: TEXTO_FILTRO.default(''),
  /** Igualdade exata com a categoria gravada (texto). */
  categoria: TEXTO_FILTRO.default(''),
  /** Qualquer texto não vazio filtra status = ? (D19). */
  status: z.string().max(64).default(''),
  pagina: PaginaPedida,
});
export type FiltroDocumentosControlados = z.input<typeof FiltroDocumentosControlados>;

export const FiltroDocumentosNaoControlados = z.object({
  busca: TEXTO_FILTRO.default(''),
  categoria: TEXTO_FILTRO.default(''),
  pagina: PaginaPedida,
});
export type FiltroDocumentosNaoControlados = z.input<typeof FiltroDocumentosNaoControlados>;

/**
 * CSV dos controlados: os filtros da lista. O status vem no link (como no
 * PHP) e é aceito, mas não filtra — paridade com o PHP, que o ignora (PD5).
 */
export const FiltroCsvControlados = FiltroDocumentosControlados.omit({ pagina: true });
export type FiltroCsvControlados = z.input<typeof FiltroCsvControlados>;

export const FiltroCsvNaoControlados = FiltroDocumentosNaoControlados.omit({ pagina: true });
export type FiltroCsvNaoControlados = z.input<typeof FiltroCsvNaoControlados>;

// ---------------------------------------------------------------------------
// Resposta das listas
// ---------------------------------------------------------------------------

export const ItemListaDocumento = z.object({
  id: IdRegistro,
  titulo: z.string(),
  /** document_code; null quando vazio. */
  codigo: z.string().nullable(),
  categoria: z.string(),
  /** Nome do setor (ou null: "—"). */
  setor: z.string().nullable(),
  responsavel: z.string().nullable(),
  /** Só nos não controlados: as observações, cortadas em 300 caracteres (a tela mostra uma linha). */
  observacoes: z.string().nullable(),
  origem: OrigemDocumento,
  /** file_type (extensão) para o ícone e a coluna Origem; null sem arquivo. */
  extensao: z.string().nullable(),
  /** Há arquivo para baixar (file_path preenchido). */
  temArquivo: z.boolean(),
  status: StatusDocumento,
  validade: DataBanco.nullable(),
  /** Dias de calendário até a validade, contados de hoje em São Paulo (null sem validade). */
  diasParaVencer: z.number().int().nullable(),
  versaoAtual: z.number().int().nonnegative(),
  atualizadoEm: DataHoraBanco,
});
export type ItemListaDocumento = z.infer<typeof ItemListaDocumento>;

export const ListaDocumentosResposta = z.object({
  itens: z.array(ItemListaDocumento),
  paginacao: Paginacao,
  /** Opções do filtro de categoria (D24): distintas, não vazias, sem o filtro de setor. */
  categorias: z.array(z.string()),
  /** Há setor em foco: a lista vazia diz "... no setor em foco." (D28, D30). */
  comSetorEmFoco: z.boolean(),
  /**
   * O setor em foco que o servidor aplicou (0 = todos). A tela confere com o
   * seletor do topo: trocado em outra aba, o seletor se atualiza (web-03).
   */
  setorEmFocoId: z.number().int().nonnegative(),
});
export type ListaDocumentosResposta = z.infer<typeof ListaDocumentosResposta>;
