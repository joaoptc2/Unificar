/**
 * Contratos do formulário de documento (novo e edição) e da gravação
 * (M/controllers/documents.php: documents_create, documents_edit,
 * documents_store, documents_update, _documents_collect_form,
 * _documents_validate; M/views/documents/form.php).
 *
 * A gravação é um multipart (campos + uma parte de arquivo "arquivo"), como o
 * formulário do PHP. Os campos chegam como TEXTO e o servidor os lê com a
 * semântica do PHP — (int)/FILTER_VALIDATE_INT, clean(), empty() —, na
 * ordem de validação do PHP. Os tetos daqui só barram abuso; os limites de
 * coluna têm mensagem própria no servidor (X6).
 */
import { z } from 'zod';
import { CARACTERES_MAX_CONTRATO_MEDIUMTEXT } from '../intranet/comum';
import { LayoutNoEditor } from '../intranet/documentos';
import { Confidencialidade, OrigemDocumento } from './catalogo';
import { DataBanco, IdRegistro } from './comum';

// ---------------------------------------------------------------------------
// Dados do formulário (GET /formulario e GET /documentos/:id/formulario)
// ---------------------------------------------------------------------------

/** ?tipo=nao-controlado → não controlado; qualquer outro valor → controlado (D36). */
export const ConsultaFormularioNovo = z.object({
  tipo: z.string().max(64).default(''),
});
export type ConsultaFormularioNovo = z.input<typeof ConsultaFormularioNovo>;

/** Uma categoria ativa de doc_document_categories (ordem sort_order, nome). */
export const CategoriaDoFormulario = z.object({
  id: IdRegistro,
  nome: z.string(),
});
export type CategoriaDoFormulario = z.infer<typeof CategoriaDoFormulario>;

/** Um setor oferecido ao usuário (ativo, da unidade, do escopo — D14). */
export const SetorOferecido = z.object({
  id: IdRegistro,
  nome: z.string(),
  /** Sigla; a tela mostra "nome (sigla)". */
  codigo: z.string().nullable(),
});
export type SetorOferecido = z.infer<typeof SetorOferecido>;

/** O documento como o formulário de edição o preenche. */
export const DocumentoEmEdicao = z.object({
  id: IdRegistro,
  controlado: z.boolean(),
  titulo: z.string(),
  codigo: z.string().nullable(),
  categoria: z.string(),
  setorId: z.number().int().nullable(),
  responsavel: z.string().nullable(),
  orgaoEmissor: z.string().nullable(),
  validade: DataBanco.nullable(),
  avisoDias: z.number().int().nonnegative(),
  revisaoMeses: z.number().int().nonnegative(),
  baseLegal: z.string().nullable(),
  confidencialidade: Confidencialidade,
  observacoes: z.string().nullable(),
  origem: OrigemDocumento,
  /** "Atual: <nome>" no campo de arquivo (file_name). */
  nomeArquivo: z.string().nullable(),
  /** Conteúdo e capa do editor, sanitizados na saída (como na Intranet). */
  conteudoHtml: z.string(),
  capaHtml: z.string(),
  layoutId: z.number().int().nullable(),
  capaLayoutId: z.number().int().nullable(),
  fonte: z.string().nullable(),
  tamanho: z.string().nullable(),
  /** "(vN → vN+1)" na ajuda das notas. */
  versaoAtual: z.number().int().nonnegative(),
});
export type DocumentoEmEdicao = z.infer<typeof DocumentoEmEdicao>;

export const DadosFormularioDocumento = z.object({
  /** null no formulário novo. */
  documento: DocumentoEmEdicao.nullable(),
  /** Tipo do formulário: o do documento na edição; o de ?tipo no novo. */
  controlado: z.boolean(),
  /** Categorias ativas; vazia → campo de texto com sugestões (D39). */
  categorias: z.array(CategoriaDoFormulario),
  setores: z.array(SetorOferecido),
  /**
   * Setor pré-escolhido: o do documento na edição (institucional continua sem
   * setor, X20), ou o setor em foco no novo (0 = nenhum).
   */
  setorPadraoId: z.number().int().nullable(),
  /**
   * O setor gravado no documento que não está em `setores` (inativo) e que a
   * gravação mantém (X4): a tela o mostra como opção "(inativo)", escolhida,
   * para mostrar o que vai ser gravado (fid-02). null no resto.
   */
  setorMantido: SetorOferecido.nullable(),
  /** DocLayout::active('page') e active('cover'), com a configuração do editor de cada um. */
  layoutsPagina: z.array(LayoutNoEditor),
  layoutsCapa: z.array(LayoutNoEditor),
  /** Layout pré-escolhido: o do documento, senão o padrão, senão o primeiro (D41). */
  layoutAtualId: z.number().int().nullable(),
  capaAtualId: z.number().int().nullable(),
  fonteAtual: z.string(),
  tamanhoAtual: z.string(),
  /** documents.approve: oferece "Aprovado (publicar direto)" e o deixa como padrão (D43). */
  podeAprovar: z.boolean(),
});
export type DadosFormularioDocumento = z.infer<typeof DadosFormularioDocumento>;

// ---------------------------------------------------------------------------
// Gravação (POST /documentos e PUT /documentos/:id), campos do multipart
// ---------------------------------------------------------------------------

/** Barreira de abuso dos campos curtos (o teto por campo do multipart vale antes). */
const CURTO = z.string().max(100_000);

export const CamposDocumento = z.object({
  /** is_controlled: só "1" (pelo (int)) é controlado; padrão "1". Ignorado na edição (D56). */
  controlado: z.string().max(64).default('1'),
  titulo: CURTO.default(''),
  categoria: CURTO.default(''),
  /** (int); 0, inexistente, inativo ou fora do escopo → sem setor (D47, X4). */
  setorId: z.string().max(64).default(''),
  responsavel: CURTO.default(''),
  /** Só controlado; AAAA-M-D com dia real e ano ≥ 1 (D49, X5). */
  validade: z.string().max(64).default(''),
  /** max(1, min(365, (int) ?: 30)). */
  avisoDias: z.string().max(64).default('30'),
  /** max(1, (int) ?: 12), sem teto no servidor (PD18). */
  revisaoMeses: z.string().max(64).default('12'),
  observacoes: CURTO.default(''),
  codigo: CURTO.default(''),
  orgaoEmissor: CURTO.default(''),
  baseLegal: CURTO.default(''),
  /** Fora da lista → internal. */
  confidencialidade: z.string().max(64).default('internal'),
  /** Só no novo controlado; fora de draft/pending_review/approved → approved; sem approve → pending_review. */
  status: z.string().max(64).default('approved'),
  /** "editor" (exato) ou arquivo. */
  origem: z.string().max(64).default('upload'),
  layoutId: z.string().max(64).default(''),
  capaLayoutId: z.string().max(64).default(''),
  fonte: CURTO.default(''),
  tamanho: CURTO.default(''),
  /** HTML do editor (DocEditor.html, R31); sanitizado no servidor. */
  conteudoHtml: z.string().max(CARACTERES_MAX_CONTRATO_MEDIUMTEXT).default(''),
  capaHtml: z.string().max(CARACTERES_MAX_CONTRATO_MEDIUMTEXT).default(''),
  /** Só na edição: "Notas da alteração" (clean). */
  notasVersao: CURTO.default(''),
});
export type CamposDocumento = z.input<typeof CamposDocumento>;

/** Nome da parte de arquivo do multipart. */
export const CAMPO_ARQUIVO_DOCUMENTO = 'arquivo';

export const GravacaoDocumentoResposta = z.object({
  id: IdRegistro,
  versaoAtual: z.number().int().positive(),
  /** Na edição: houve versão nova (D59). No cadastro: false. */
  novaVersao: z.boolean(),
  /** "Documento cadastrado com sucesso!" ou "Documento atualizado com sucesso![ Nova versão registrada.]". */
  mensagem: z.string(),
});
export type GravacaoDocumentoResposta = z.infer<typeof GravacaoDocumentoResposta>;
