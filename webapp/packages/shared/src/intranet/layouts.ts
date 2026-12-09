/**
 * Contratos do cadastro de layouts de documentos (papel timbrado) —
 * core/controllers/admin_layouts.php. Os layouts são do NÚCLEO: as rotas
 * ficam em /api/layouts (fora do prefixo de um módulo) e aceitam a permissão
 * layouts.<ação> de qualquer módulo que declare o recurso (hoje Intranet e
 * Documentos), além do admin global — a regra de AdminPanel::canManageLayouts.
 *
 * A gravação é multipart (logo e imagens de fundo vão junto, como no PHP).
 * Os campos de texto chegam como texto e são normalizados no servidor com a
 * semântica do PHP ((int), !empty(), trim, limites 0..60 e 0..80) — ver
 * docs/piloto-intranet.md, R92. Os arquivos (logo, fundo, fundoCapa) são
 * conferidos pelo conteúdo, com os limites de IMAGENS_LAYOUT.
 */
import { z } from 'zod';
import { Orientacao, UsoLayout } from './catalogo';
import { CARACTERES_MAX_CONTRATO_MEDIUMTEXT, IdRegistro } from './comum';

// ---------------------------------------------------------------------------
// Lista (GET /layouts)
// ---------------------------------------------------------------------------

export const ItemListaLayouts = z.object({
  id: IdRegistro,
  nome: z.string(),
  descricao: z.string().nullable(),
  uso: UsoLayout,
  tamanhoPagina: z.string(),
  orientacao: Orientacao,
  margens: z.object({
    superior: z.number().int().nonnegative(),
    direita: z.number().int().nonnegative(),
    inferior: z.number().int().nonnegative(),
    esquerda: z.number().int().nonnegative(),
  }),
  padrao: z.boolean(),
  ativo: z.boolean(),
  /** Ícone "Possui imagem de fundo". */
  temFundo: z.boolean(),
  /** Ícone "Possui modelo de capa". */
  temModeloCapa: z.boolean(),
  /** Documentos da Intranet que usam o layout nas páginas (intra_documents.layout_id). */
  documentos: z.number().int().nonnegative(),
});
export type ItemListaLayouts = z.infer<typeof ItemListaLayouts>;

export const ListaLayoutsResposta = z.object({
  /** ORDER BY active DESC, is_default DESC, name. */
  itens: z.array(ItemListaLayouts),
});
export type ListaLayoutsResposta = z.infer<typeof ListaLayoutsResposta>;

/** GET /layouts/:id/resumo — nome para a barra da pré-visualização (layouts.view). */
export const ResumoLayout = z.object({ id: IdRegistro, nome: z.string() });
export type ResumoLayout = z.infer<typeof ResumoLayout>;

// ---------------------------------------------------------------------------
// Formulário (GET /layouts/:id — layouts.edit)
// ---------------------------------------------------------------------------

export const LayoutParaEdicao = z.object({
  id: IdRegistro,
  nome: z.string(),
  descricao: z.string(),
  uso: UsoLayout,
  tamanhoPagina: z.string(),
  orientacao: Orientacao,
  margemSuperior: z.number().int().nonnegative(),
  margemDireita: z.number().int().nonnegative(),
  margemInferior: z.number().int().nonnegative(),
  margemEsquerda: z.number().int().nonnegative(),
  cabecalhoHtml: z.string(),
  rodapeHtml: z.string(),
  /** mm; 0 = em fluxo (só na primeira página, até o script promovê-lo). */
  alturaCabecalho: z.number().int().nonnegative(),
  alturaRodape: z.number().int().nonnegative(),
  modeloCapaHtml: z.string(),
  cssAdicional: z.string(),
  /** DocLayout::fontsOf(): as marcadas (as padrão quando o layout não restringe). */
  fontes: z.array(z.string()),
  /** DocLayout::sizesOf(). */
  tamanhosFonte: z.array(z.string()),
  fontePadrao: z.string(),
  tamanhoFontePadrao: z.string(),
  /** URLs para a miniatura do formulário; null quando não há imagem. */
  logoUrl: z.string().nullable(),
  fundoUrl: z.string().nullable(),
  fundoCapaUrl: z.string().nullable(),
  padrao: z.boolean(),
  ativo: z.boolean(),
  /** Novo: o CSS adicional tem trechos que o renderizador descarta (MENSAGENS_LAYOUTS.cssSeraFiltrado). */
  cssSeraFiltrado: z.boolean(),
  /**
   * Novo (D26): aviso quando as margens e as faixas fixas deixam menos de 40 mm de corpo por
   * folha (MENSAGENS_LAYOUTS.faixaGrandeDemais). Desde a correção do pdf-05 nos dois lados, a
   * faixa acima de ¼ da página não avisa mais: a impressão a leva para o padding da célula.
   * A mesma conta vale para a capa com este layout (R68): abaixo dos 40 mm, a capa fica como
   * antes, com o texto por baixo do cabeçalho — a mensagem diz isso também.
   */
  avisosDeFaixa: z.array(z.string()),
});
export type LayoutParaEdicao = z.infer<typeof LayoutParaEdicao>;

// ---------------------------------------------------------------------------
// Gravação (POST /layouts e PUT /layouts/:id — multipart)
// ---------------------------------------------------------------------------

/** Campo repetível do multipart (fontes[], tamanhos[]): um valor chega como texto, vários como lista. */
const CampoMultiplo = z
  .union([z.string().max(200), z.array(z.string().max(200)).max(200)])
  .default([])
  .transform((v) => (Array.isArray(v) ? v : [v]));

const Texto = (max: number) => z.string().max(max).optional();

/**
 * Campos de texto do formulário de layout. Ausente ≠ vazio, como no PHP:
 * margem ausente vale o padrão (20/15/20/15), margem '' vale 0 ((int) '').
 * Caixas de marcar (padrao, ativo, remover*) seguem o !empty() do PHP:
 * ausente, '' e '0' são "desmarcado" (marcadoPhp).
 */
export const SalvarLayoutCampos = z.object({
  /** Aparado; vazio → MENSAGENS_LAYOUTS.informeNome. */
  nome: Texto(4096),
  descricao: Texto(4096),
  /** both | page | cover; outro valor → both. */
  uso: Texto(32),
  /** Chave de TAMANHOS_PAGINA; outro valor → A4. */
  tamanhoPagina: Texto(32),
  /** 'landscape' → paisagem; qualquer outro valor → retrato. */
  orientacao: Texto(32),
  margemSuperior: Texto(32),
  margemDireita: Texto(32),
  margemInferior: Texto(32),
  margemEsquerda: Texto(32),
  /**
   * Sanitizados (HtmlSanitizer); vazio → NULL. Sem teto próprio no PHP: a
   * coluna (MEDIUMTEXT, 16 MB em bytes) é conferida no servidor, com mensagem
   * que diz qual campo passou; o teto daqui é só barreira de abuso (fid-08:
   * com 1 milhão de caracteres, uma capa com imagem embutida gravada pelo PHP
   * não podia mais ser salva no app novo, nem só para desativar o layout).
   */
  cabecalhoHtml: Texto(CARACTERES_MAX_CONTRATO_MEDIUMTEXT),
  rodapeHtml: Texto(CARACTERES_MAX_CONTRATO_MEDIUMTEXT),
  modeloCapaHtml: Texto(CARACTERES_MAX_CONTRATO_MEDIUMTEXT),
  alturaCabecalho: Texto(32),
  alturaRodape: Texto(32),
  /** Gravado como digitado (aparado); filtrado só na renderização (divergência D3). TEXT: até 65 535 bytes. */
  cssAdicional: Texto(65_535),
  /** Caixas marcadas (fontes[] no PHP). */
  fontes: CampoMultiplo,
  /** "Outras fontes", separadas por vírgula; cada uma filtrada a letras, números, espaço e hífen. */
  fontesExtras: Texto(4096),
  /** Caixas marcadas (font_sizes[] no PHP); cada uma filtrada a [0-9a-z.]. */
  tamanhosFonte: CampoMultiplo,
  fontePadrao: Texto(255),
  tamanhoFontePadrao: Texto(255),
  padrao: Texto(16),
  ativo: Texto(16),
  removerLogo: Texto(16),
  removerFundo: Texto(16),
  removerFundoCapa: Texto(16),
});
export type SalvarLayoutCampos = z.input<typeof SalvarLayoutCampos>;

export const SalvarLayoutResposta = z.object({
  id: IdRegistro,
  mensagem: z.string(),
  /** O CSS adicional gravado não é o digitado: a tela mostra a mensagem como aviso. */
  cssFiltrado: z.boolean(),
  /** Novo (D26): layout com menos de 40 mm de corpo por folha; a tela mostra como aviso. */
  avisosDeFaixa: z.array(z.string()),
});
export type SalvarLayoutResposta = z.infer<typeof SalvarLayoutResposta>;

// ---------------------------------------------------------------------------
// Exclusão (DELETE /layouts/:id)
// ---------------------------------------------------------------------------

/**
 * Em uso por documentos (Intranet ou Documentos) → desativado, com aviso;
 * senão excluído — inclusive quando o id não existia (o PHP responde
 * "Layout excluído." do mesmo jeito).
 */
export const ExclusaoLayoutResposta = z.object({
  resultado: z.enum(['excluido', 'desativado']),
  mensagem: z.string(),
});
export type ExclusaoLayoutResposta = z.infer<typeof ExclusaoLayoutResposta>;
