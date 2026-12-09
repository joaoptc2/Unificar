/**
 * Contratos das rotas de documentos da Intranet: lista, exclusão, dados do
 * editor e gravação (modules/intranet/pages/documents.php e editor.php).
 *
 * Os limites de tamanho daqui só barram abuso (o PHP não tem nenhum: manda o
 * post_max_size). As regras de negócio — título vazio, título acima de 200
 * caracteres, layout inexistente — ficam no servidor, que responde com o
 * texto do PHP (MENSAGENS_INTRANET), e não com o "Dados inválidos" genérico
 * da validação.
 */
import { z } from 'zod';
import { Orientacao, UsoLayout } from './catalogo';
import {
  CARACTERES_MAX_CONTRATO_CURTO,
  CARACTERES_MAX_CONTRATO_MEDIUMTEXT,
  DataHoraBanco,
  IdRegistro,
  StatusDocumento,
} from './comum';

// ---------------------------------------------------------------------------
// Lista (GET /intranet/documentos)
// ---------------------------------------------------------------------------

export const FiltroDocumentos = z.object({
  /** Busca no título (LIKE %q%, depois do trim; % e _ valem como curinga, como no PHP). */
  q: z.string().max(1000).default(''),
  /** Só 'draft' e 'published' filtram; qualquer outro valor lista todos (como o PHP). */
  status: z.string().max(32).default(''),
});
export type FiltroDocumentos = z.infer<typeof FiltroDocumentos>;

export const ItemListaDocumentos = z.object({
  id: IdRegistro,
  titulo: z.string(),
  status: StatusDocumento,
  /** is_public: selo "pública" e botão de copiar o link (também em rascunho, como no PHP). */
  publico: z.boolean(),
  /** URL absoluta da cópia pública no app novo; null quando o documento não é público. */
  linkPublico: z.string().nullable(),
  /** null quando o layout do documento foi excluído (LEFT JOIN): a tela mostra "—". */
  layout: z
    .object({
      nome: z.string(),
      tamanhoPagina: z.string(),
      orientacao: Orientacao,
    })
    .nullable(),
  versaoAtual: z.number().int().nonnegative(),
  atualizadoEm: DataHoraBanco,
  /** Nome de updated_by, senão de created_by; null quando nenhum dos dois existe mais ("—"). */
  atualizadoPor: z.string().nullable(),
});
export type ItemListaDocumentos = z.infer<typeof ItemListaDocumentos>;

export const ListaDocumentosResposta = z.object({
  /** ORDER BY updated_at DESC, no máximo 300 — sem paginação, como no PHP. */
  itens: z.array(ItemListaDocumentos),
});
export type ListaDocumentosResposta = z.infer<typeof ListaDocumentosResposta>;

// ---------------------------------------------------------------------------
// Exclusão (DELETE /intranet/documentos/:id)
// ---------------------------------------------------------------------------

/**
 * Documento inexistente não é erro no PHP: volta à lista sem mensagem.
 * Aqui: excluido false e mensagem null.
 */
export const ExclusaoDocumentoResposta = z.object({
  excluido: z.boolean(),
  mensagem: z.string().nullable(),
});
export type ExclusaoDocumentoResposta = z.infer<typeof ExclusaoDocumentoResposta>;

// ---------------------------------------------------------------------------
// Dados do editor (GET /intranet/editor e GET /intranet/editor/:id)
// ---------------------------------------------------------------------------

/**
 * DocLayout::editorConfig(): o que o editor precisa saber de um layout de
 * página — fontes e tamanhos permitidos, padrões, largura da folha e
 * margens laterais (mm).
 */
export const ConfigEditor = z.object({
  fontes: z.array(z.string()),
  tamanhos: z.array(z.string()),
  /** '' quando o layout não define. */
  fontePadrao: z.string(),
  tamanhoPadrao: z.string(),
  larguraFolhaMm: z.number().int().positive(),
  margemEsquerdaMm: z.number().int().nonnegative(),
  margemDireitaMm: z.number().int().nonnegative(),
});
export type ConfigEditor = z.infer<typeof ConfigEditor>;

/** Um layout nos selects do editor (intra_layouts_editor_json + rótulo do option). */
export const LayoutNoEditor = z.object({
  id: IdRegistro,
  nome: z.string(),
  tamanhoPagina: z.string(),
  orientacao: Orientacao,
  uso: UsoLayout,
  config: ConfigEditor,
});
export type LayoutNoEditor = z.infer<typeof LayoutNoEditor>;

export const DocumentoEmEdicao = z.object({
  id: IdRegistro,
  titulo: z.string(),
  layoutId: z.number().int().nullable(),
  capaLayoutId: z.number().int().nullable(),
  /** Já sanitizados na saída (divergência D2: o PHP os entrega ao editor como estão no banco). */
  conteudoHtml: z.string(),
  capaHtml: z.string(),
  fonte: z.string().nullable(),
  tamanho: z.string().nullable(),
  status: StatusDocumento,
  publico: z.boolean(),
  /** Mostrado no cartão "Publicação" só com documents.publish e is_public. */
  linkPublico: z.string().nullable(),
  versaoAtual: z.number().int().nonnegative(),
});
export type DocumentoEmEdicao = z.infer<typeof DocumentoEmEdicao>;

export const DadosEditor = z.object({
  /** null em "Novo documento". */
  documento: DocumentoEmEdicao.nullable(),
  /** DocLayout::active('page'): ativos com kind page ou both, padrão primeiro, depois por nome. */
  layoutsPagina: z.array(LayoutNoEditor),
  /** DocLayout::active('cover'): ativos com kind cover ou both. */
  layoutsCapa: z.array(LayoutNoEditor),
  /**
   * intra_find_layout(layout do documento, ou null em novo): o layout
   * pré-selecionado. Pode ser um layout inativo, que não está em
   * layoutsPagina — aí o select fica no primeiro da lista, como no PHP.
   * null quando não existe layout nenhum.
   */
  layoutAtualId: z.number().int().nullable(),
  /** editorConfig() do layout atual (os padrões do núcleo quando não há layout). */
  configAtual: ConfigEditor,
});
export type DadosEditor = z.infer<typeof DadosEditor>;

// ---------------------------------------------------------------------------
// Gravação (POST /intranet/documentos e PUT /intranet/documentos/:id)
// ---------------------------------------------------------------------------

export const SalvarDocumentoEntrada = z.object({
  /**
   * Aparado no servidor (trim do PHP); vazio → MENSAGENS_INTRANET.informeTitulo.
   * Os tetos de título, nota, conteúdo e capa aqui são só barreira de abuso:
   * a coluna é conferida no servidor com a mensagem do D10 (fid-09).
   */
  titulo: z.string().max(CARACTERES_MAX_CONTRATO_CURTO),
  /** "O que mudou nesta edição?" (opcional); aparado; vazio → NULL na versão. */
  nota: z.string().max(CARACTERES_MAX_CONTRATO_CURTO).default(''),
  /** HTML do editor; sanitizado no servidor antes de comparar e gravar. */
  conteudoHtml: z.string().max(CARACTERES_MAX_CONTRATO_MEDIUMTEXT).default(''),
  /** 0 ou null → layout padrão; inexistente ou inativo → layout padrão. */
  layoutId: z.number().int().nullable().default(null),
  /** Sem capa: null. Inexistente, inativo ou só de páginas → sem capa. */
  capaLayoutId: z.number().int().nullable().default(null),
  /** Ignorado sem capa; vazio (sem texto nem imagem) → modelo de capa do layout. */
  capaHtml: z.string().max(CARACTERES_MAX_CONTRATO_MEDIUMTEXT).default(''),
  /** Fora da lista do layout → NULL (fonte padrão do layout). */
  fonte: z.string().max(255).default(''),
  tamanho: z.string().max(255).default(''),
  /** Só com documents.publish; só 'published' publica, qualquer outro valor é rascunho. */
  status: z.string().max(32).default(''),
  /** Só com documents.publish. */
  publico: z.boolean().default(false),
});
export type SalvarDocumentoEntrada = z.input<typeof SalvarDocumentoEntrada>;

export const SalvarDocumentoResposta = z.object({
  id: IdRegistro,
  versaoAtual: z.number().int().positive(),
  /** Houve nova versão no histórico (criação, ou edição com alteração de conteúdo). */
  versaoRegistrada: z.boolean(),
  mensagem: z.string(),
});
export type SalvarDocumentoResposta = z.infer<typeof SalvarDocumentoResposta>;
