/**
 * Catálogos do módulo Documentos (parte 1) que não dependem do banco:
 * status, confidencialidade, origem, tipos de arquivo aceitos, limites e a
 * situação da validade. Valores copiados do PHP — o arquivo e a linha de
 * origem de cada um estão em docs/porte-documentos.md.
 */
import { z } from 'zod';

/** doc_documents.status (ENUM do banco). */
export const StatusDocumento = z.enum(['draft', 'pending_review', 'approved', 'expired', 'archived']);
export type StatusDocumento = z.infer<typeof StatusDocumento>;

/** document_status_label() (M/models/document.php:338-347): rótulos das telas e do histórico. */
export const ROTULOS_STATUS_DOCUMENTO: Record<StatusDocumento, string> = {
  draft: 'Rascunho',
  pending_review: 'Em revisão',
  approved: 'Aprovado',
  expired: 'Vencido',
  archived: 'Arquivado',
};

/** Status que o formulário aceita (M/controllers/documents.php:674); outro vira 'approved'. */
export const STATUS_DO_FORMULARIO = ['draft', 'pending_review', 'approved'] as const;

/** doc_documents.confidentiality. A ordem é a do select do formulário (form.php:168). */
export const Confidencialidade = z.enum(['internal', 'public', 'restricted', 'confidential']);
export type Confidencialidade = z.infer<typeof Confidencialidade>;

export const ROTULOS_CONFIDENCIALIDADE: Record<Confidencialidade, string> = {
  internal: 'Interno',
  public: 'Público',
  restricted: 'Restrito',
  confidential: 'Confidencial',
};

/** doc_documents.source: arquivo enviado ou escrito no sistema (editor com layout). */
export const OrigemDocumento = z.enum(['upload', 'editor']);
export type OrigemDocumento = z.infer<typeof OrigemDocumento>;

/**
 * UPLOAD_ALLOWED_TYPES (M/includes/config.php:36-46): extensão → MIME. A
 * extensão e o MIME real são conferidos SEPARADAMENTE (validate_upload): a
 * extensão tem de estar nas chaves e o MIME detectado nos valores.
 */
export const TIPOS_ARQUIVO_DOCUMENTO = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  txt: 'text/plain',
} as const;
export type ExtensaoDocumento = keyof typeof TIPOS_ARQUIVO_DOCUMENTO;

/** Limites do envio (docs/porte-documentos.md, §6). */
export const UPLOAD_DOCUMENTOS = {
  /** UPLOAD_MAX_SIZE (config.php:35) e o upload_max_filesize da produção: 50 MB. */
  bytesMaxArquivo: 50 * 1024 * 1024,
  /** format_bytes(UPLOAD_MAX_SIZE): o texto da ajuda e da mensagem. */
  rotuloMaxArquivo: '50 MB',
  /** post_max_size da produção (deploy/vps/php-fpm/unificar.conf:79): o pedido inteiro. */
  bytesMaxPedido: 55 * 1024 * 1024,
  rotuloMaxPedido: '55 MB',
  /** FILE_BYTES_MAX do libmagic (o mesmo no PHP): quanto do arquivo o detector de MIME lê. */
  bytesExaminados: 7 * 1024 * 1024,
  /** O accept do campo de arquivo (form.php:201). */
  aceitar: '.pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.txt',
} as const;

/**
 * Tamanho das colunas de doc_documents e das tabelas de configuração
 * (sql/modules/documentos.sql). Acima disso o PHP cai no modo estrito do
 * banco ("Erro ao salvar documento."); o app novo recusa antes, com a
 * mensagem do campo (divergência X6).
 */
export const LIMITES_COLUNAS_DOCUMENTOS = {
  titulo: 250,
  codigo: 50,
  categoria: 100,
  responsavel: 150,
  orgaoEmissor: 150,
  baseLegal: 255,
  /** TEXT: 65 535 bytes em UTF-8. */
  observacoesBytes: 65_535,
  nomeArquivo: 255,
  /** doc_document_versions.notes (TEXT). */
  notasBytes: 65_535,
  setorNome: 150,
  setorCodigo: 30,
  /** doc_sectors.description (TEXT). */
  setorDescricaoBytes: 65_535,
  categoriaNome: 100,
  categoriaDescricao: 255,
  categoriaIcone: 50,
} as const;

/** PAGINATION_PER_PAGE (config.php:52): listas e notificações. */
export const POR_PAGINA_DOCUMENTOS = 20;

/** NOTIFY_DAYS_BEFORE (config.php:49): a janela fixa de "vencendo" das listas. */
export const DIAS_JANELA_VENCENDO = 30;

/** document_list(..., 10000, ...) da exportação (documents.php:601). */
export const LIMITE_LINHAS_CSV = 10_000;

/** document_history($id, 200) (models/document.php:680). */
export const LIMITE_LINHA_DO_TEMPO = 200;

/**
 * carga2-01 (X21): a visualização traz só as versões mais recentes. O PHP
 * lista todas, com as notas inteiras — um documento com 2 000 versões e notas
 * de 64 KB dá 500 só naquele pedido do PHP-FPM; aqui, duas aberturas ao mesmo
 * tempo esgotavam o heap e derrubavam o processo de todos.
 */
export const LIMITE_VERSOES_NA_TELA = 200;

/** carga2-01 (X21): a nota de cada versão vai à tela até este tamanho (caracteres), com "…" quando cortada. */
export const LIMITE_NOTA_DA_VERSAO = 1000;

/**
 * v3-carga_pdf-04 (X22): a visualização traz as confirmações de leitura dos
 * ciclos ANTERIORES até este número (as mais recentes), com o total. O PHP
 * lista todas: 150 000 confirmações (15 pessoas × 10 000 ciclos) davam uma
 * resposta de 15 MB e 1,7 s de laço de eventos parado a cada abertura. As do
 * ciclo corrente vêm todas (uma por pessoa, no máximo).
 */
export const LIMITE_CIENCIAS_ANTERIORES_NA_TELA = 1000;

/** Aviso prévio: max(1, min(365, ...)), padrão 30 (documents.php:660). */
export const AVISO_DIAS = { min: 1, max: 365, padrao: 30 } as const;

/** Revisão a cada N meses: max(1, ...), padrão 12; a tela limita a 60, o servidor não (PD18). */
export const REVISAO_MESES = { min: 1, maxTela: 60, padrao: 12 } as const;

/** Eventos de doc_document_history (a coluna aceita outros; estes são os que o PHP grava). */
export const EventoHistorico = z.enum([
  'created',
  'updated',
  'status',
  'version',
  'ack_reset',
  'acknowledged',
  'reviewed',
  'deleted',
]);
export type EventoHistorico = z.infer<typeof EventoHistorico>;

/**
 * _document_tracked_fields() (models/document.php:183-205): campo do
 * formulário → rótulo gravado nos detalhes do evento 'updated'. A ordem é a
 * do PHP (é a ordem das chaves no JSON e do resumo "Documento editado: ...").
 */
export const ROTULOS_CAMPOS_HISTORICO = [
  ['title', 'Título'],
  ['category', 'Categoria'],
  ['responsible', 'Responsável'],
  ['expiration_date', 'Validade'],
  ['notify_days', 'Aviso (dias)'],
  ['observations', 'Observações'],
  ['sector_id', 'Setor'],
  ['document_code', 'Código'],
  ['confidentiality', 'Confidencialidade'],
  ['review_interval_months', 'Intervalo de revisão'],
  ['issuing_body', 'Órgão emissor'],
  ['legal_basis', 'Base legal'],
  ['is_controlled', 'Controlado'],
  ['content_html', 'Conteúdo do documento'],
  ['cover_html', 'Capa'],
  ['layout_id', 'Layout'],
  ['cover_layout_id', 'Layout da capa'],
  ['font_family', 'Fonte'],
  ['font_size', 'Tamanho da fonte'],
] as const;

/** Classe do selo da situação (expiry_class + o selo "Sem validade" das telas). */
export type ClasseSituacao = 'vencido' | 'proximo' | 'valido' | 'sem_validade';

/**
 * expiry_label()/expiry_class() (M/includes/helpers.php:350-361) e o selo das
 * listas e da visualização: dias de calendário até a validade (negativo =
 * vencido; null = sem validade). "Vencido há 1 dias" como no PHP.
 */
export function situacaoDaValidade(dias: number | null): { classe: ClasseSituacao; rotulo: string } {
  if (dias === null) return { classe: 'sem_validade', rotulo: 'Sem validade' };
  if (dias < 0) return { classe: 'vencido', rotulo: `Vencido há ${Math.abs(dias)} dias` };
  if (dias === 0) return { classe: 'proximo', rotulo: 'Vence hoje' };
  if (dias <= DIAS_JANELA_VENCENDO) return { classe: 'proximo', rotulo: `Vence em ${dias} dias` };
  return { classe: 'valido', rotulo: `Válido (${dias} dias)` };
}

/**
 * format_bytes() (M/includes/helpers.php:212-219): "1.5 MB", "0 B" — o ponto
 * decimal e o round() de até 2 casas do PHP (sem zeros à direita).
 */
export function formatarBytes(bytes: number): string {
  const unidades = ['B', 'KB', 'MB', 'GB'];
  const b = Math.max(bytes, 0);
  let pot = Math.floor((b ? Math.log(b) : 0) / Math.log(1024));
  pot = Math.min(pot, unidades.length - 1);
  const valor = b / 2 ** (10 * pot);
  return `${Math.round(valor * 100) / 100} ${unidades[pot]}`;
}

/** file_icon() (M/includes/helpers.php:363-376): ícone e cor por extensão. */
export function iconeDoArquivo(extensao: string | null | undefined): string {
  const icones: Record<string, string> = {
    pdf: 'bi-file-earmark-pdf text-danger',
    doc: 'bi-file-earmark-word text-primary',
    docx: 'bi-file-earmark-word text-primary',
    xls: 'bi-file-earmark-excel text-success',
    xlsx: 'bi-file-earmark-excel text-success',
    jpg: 'bi-file-earmark-image text-info',
    jpeg: 'bi-file-earmark-image text-info',
    png: 'bi-file-earmark-image text-info',
    txt: 'bi-file-earmark-text text-secondary',
  };
  return icones[(extensao ?? '').toLowerCase()] ?? 'bi-file-earmark text-muted';
}
