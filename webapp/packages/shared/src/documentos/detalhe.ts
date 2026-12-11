/**
 * Contratos da visualização de um documento (documents_view e
 * M/views/documents/view.php), da exclusão e das ações do fluxo de aprovação,
 * revisão e ciência.
 *
 * A visualização leva só o que a tela mostra: os nomes de quem confirmou
 * leitura vão sem o e-mail que o PHP também consulta (D99).
 */
import { z } from 'zod';
import { Confidencialidade, OrigemDocumento, StatusDocumento } from './catalogo';
import { DataBanco, DataHoraBanco, IdRegistro, TipoAviso } from './comum';

// ---------------------------------------------------------------------------
// Visualização (GET /documentos/:id)
// ---------------------------------------------------------------------------

export const InformacoesDocumento = z.object({
  id: IdRegistro,
  controlado: z.boolean(),
  titulo: z.string(),
  codigo: z.string().nullable(),
  categoria: z.string(),
  setor: z.string().nullable(),
  responsavel: z.string().nullable(),
  orgaoEmissor: z.string().nullable(),
  baseLegal: z.string().nullable(),
  confidencialidade: Confidencialidade,
  status: StatusDocumento,
  validade: DataBanco.nullable(),
  avisoDias: z.number().int().nonnegative(),
  diasParaVencer: z.number().int().nullable(),
  proximaRevisao: DataBanco.nullable(),
  revisaoMeses: z.number().int().nonnegative(),
  /** Controlado com a próxima revisão hoje ou antes: selo e botão "Marcar como revisado" (D75, D81). */
  revisaoPendente: z.boolean(),
  aprovadoPor: z.string().nullable(),
  aprovadoEm: DataHoraBanco.nullable(),
  origem: OrigemDocumento,
  /** Editor: nome do layout (null = "Layout padrão", o layout não existe mais), capa, fonte, tamanho. */
  layout: z.string().nullable(),
  capa: z.string().nullable(),
  fonte: z.string().nullable(),
  tamanho: z.string().nullable(),
  criadoPor: z.string().nullable(),
  criadoEm: DataHoraBanco,
  atualizadoEm: DataHoraBanco,
  observacoes: z.string().nullable(),
  /** Arquivo enviado (nome original, bytes, extensão); null sem arquivo. */
  arquivo: z
    .object({
      nome: z.string().nullable(),
      tamanho: z.number().int().nonnegative().nullable(),
      extensao: z.string().nullable(),
    })
    .nullable(),
  versaoAtual: z.number().int().nonnegative(),
  cicloCiencia: z.number().int().positive(),
  /** ack_reset_at: o aviso "As confirmações foram redefinidas em ..." (D78). */
  cienciaRedefinidaEm: DataHoraBanco.nullable(),
});
export type InformacoesDocumento = z.infer<typeof InformacoesDocumento>;

export const ConfirmacaoLeitura = z.object({
  usuario: z.string(),
  em: DataHoraBanco,
  versao: z.number().int().nonnegative().nullable(),
  /** Só nos ciclos anteriores: o status em que a leitura foi dada. */
  status: z.string().nullable(),
});
export type ConfirmacaoLeitura = z.infer<typeof ConfirmacaoLeitura>;

export const CienciaDocumento = z.object({
  ciclo: z.number().int().positive(),
  /** Do ciclo corrente, da mais recente para a mais antiga. */
  confirmacoes: z.array(ConfirmacaoLeitura),
  euConfirmei: z.boolean(),
  /**
   * Ciclos anteriores, do mais recente para o mais antigo (recolhidos na tela),
   * com só as LIMITE_CIENCIAS_ANTERIORES_NA_TELA confirmações mais recentes (X22).
   */
  ciclosAnteriores: z.array(
    z.object({ ciclo: z.number().int().positive(), confirmacoes: z.array(ConfirmacaoLeitura) }),
  ),
  /** Quantos ciclos anteriores têm confirmação (pode passar do que veio em ciclosAnteriores). */
  ciclosAnterioresTotal: z.number().int().nonnegative(),
  /** Quantas confirmações os ciclos anteriores têm ao todo (o aviso "Mostrando as N mais recentes de M"). */
  confirmacoesAnterioresTotal: z.number().int().nonnegative(),
});
export type CienciaDocumento = z.infer<typeof CienciaDocumento>;

/** Detalhe de um campo alterado ({de, para}) ou outro valor gravado no JSON (ex.: ciclo_novo). */
export const DetalheEvento = z.union([
  z.object({ de: z.string(), para: z.string() }),
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
]);

export const EventoLinhaDoTempo = z.object({
  id: z.number().int().positive(),
  /** created, updated, status, version, ack_reset, acknowledged, reviewed, deleted (ou outro gravado). */
  evento: z.string(),
  resumo: z.string().nullable(),
  em: DataHoraBanco,
  usuario: z.string().nullable(),
  versao: z.number().int().nullable(),
  ciclo: z.number().int().nullable(),
  /** O JSON de details já decodificado; null quando vazio ou ilegível. */
  detalhes: z.record(z.string(), DetalheEvento).nullable(),
});
export type EventoLinhaDoTempo = z.infer<typeof EventoLinhaDoTempo>;

export const VersaoDocumento = z.object({
  /** Id da linha (o download da versão usa este id). */
  id: IdRegistro,
  versao: z.number().int().nonnegative(),
  validade: DataBanco.nullable(),
  /** Versão com conteúdo ou capa do editor: "Editor (fonte tamanho)" e o ícone de imprimir. */
  editor: z.boolean(),
  fonte: z.string().nullable(),
  tamanho: z.string().nullable(),
  nomeArquivo: z.string().nullable(),
  temArquivo: z.boolean(),
  por: z.string().nullable(),
  em: DataHoraBanco,
  notas: z.string().nullable(),
});
export type VersaoDocumento = z.infer<typeof VersaoDocumento>;

export const DetalheDocumento = z.object({
  documento: InformacoesDocumento,
  /** Só nos controlados; null nos não controlados. */
  ciencia: CienciaDocumento.nullable(),
  /** Até 200 eventos, do mais recente para o mais antigo. */
  linhaDoTempo: z.array(EventoLinhaDoTempo),
  /** Da mais nova para a mais antiga; só as LIMITE_VERSOES_NA_TELA mais recentes (X21). */
  versoes: z.array(VersaoDocumento),
  /** Quantas versões anteriores o documento tem (o selo da tela; pode passar do que veio em versoes). */
  versoesTotal: z.number().int().nonnegative(),
});
export type DetalheDocumento = z.infer<typeof DetalheDocumento>;

// ---------------------------------------------------------------------------
// Exclusão (DELETE /documentos/:id) e fluxo (POST /documentos/:id/...)
// ---------------------------------------------------------------------------

export const ExclusaoDocumentoResposta = z.object({
  /** "Documento removido com sucesso." */
  mensagem: z.string(),
  /** Para onde a tela volta: a lista do tipo do documento (D101). */
  destino: z.enum(['controlados', 'nao_controlados']),
});
export type ExclusaoDocumentoResposta = z.infer<typeof ExclusaoDocumentoResposta>;

/** Enviar para revisão, aprovar, devolver, marcar revisado e ciência: o aviso da tela seguinte. */
export const AcaoFluxoResposta = z.object({
  mensagem: z.string(),
  /** "Documento devolvido para rascunho." é info no PHP; os demais, sucesso. */
  tipo: TipoAviso,
});
export type AcaoFluxoResposta = z.infer<typeof AcaoFluxoResposta>;
