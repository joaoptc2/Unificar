/**
 * Gravações da Busca Fonada: cadastro e edição (EF56-EF63), tentativa
 * (EF49), questionário (EF50), retornos de 60/90 (EF51), avaliação da CCIH
 * (EF52) e exclusão (EF53, XE4). Os campos são TEXTO, como o $_POST do PHP:
 * o servidor lê Sim/Não ('1', '0', outro → NULL), as listas (valor
 * desconhecido → NULL ou o padrão), as datas (EF13, EF48) e os cortes
 * (mb_substr no tamanho da coluna) com a mesma semântica e as mesmas
 * mensagens. O teto aqui só barra abuso.
 */
import { z } from 'zod';
import { TEXTO_CURTO_MAX_CONTRATO, TEXTO_LONGO_MAX_CONTRATO } from './catalogo';
import { IdCirurgia, MensagemResposta } from './comum';

const textoCurto = z.string().max(TEXTO_CURTO_MAX_CONTRATO);
const campoCurto = z.string().max(64);

/** Sim/Não do formulário: '1', '0' ou vazio (outro valor vale vazio, EF47). */
export const RespostaSimNao = campoCurto.default('');

export const CirurgiaEntrada = z.object({
  /** Só AAAA-MM-DD de calendário, ano de 2000 ao ano que vem (EF13). */
  dataCirurgia: campoCurto.default(''),
  paciente: textoCurto.default(''),
  medico: textoCurto.default(''),
  /** Fica só com os dígitos (EF20). */
  celular: textoCurto.default(''),
  /** Conferido como o FILTER_VALIDATE_EMAIL quando preenchido. */
  email: textoCurto.default(''),
  /** Texto livre no servidor (EF63); a tela oferece os ativos. */
  procedimento: textoCurto.default(''),
  protese: z.boolean().default(false),
});
export type CirurgiaEntrada = z.infer<typeof CirurgiaEntrada>;
export type CirurgiaEntradaFormulario = z.input<typeof CirurgiaEntrada>;

export const CirurgiaGravadaResposta = MensagemResposta.extend({ id: IdCirurgia });
export type CirurgiaGravadaResposta = z.infer<typeof CirurgiaGravadaResposta>;

export const TentativaEntrada = z.object({
  /** 'd30', 'd60' ou 'd90' (outro → 'd30'); a tela manda 'd30'. */
  fase: campoCurto.default('d30'),
  /** Vazia → hoje (EF48). */
  data: campoCurto.default(''),
  /** Uma das chaves sem sucesso de RESULTADOS_CONTATO (EF49). */
  resultado: campoCurto.default(''),
  /** Aparada e cortada em 500; vazia → NULL. */
  observacao: textoCurto.default(''),
});
export type TentativaEntrada = z.infer<typeof TentativaEntrada>;

export const QuestionarioEntrada = z.object({
  /** Vazia → hoje (EF48). */
  contatoData: campoCurto.default(''),
  /** 'atendeu' ou 'whatsapp' (outro → 'atendeu'). */
  contatoResultado: campoCurto.default(''),
  febre: RespostaSimNao,
  vermelhidao: RespostaSimNao,
  dor: RespostaSimNao,
  /** 'nao', 'clara', 'pus' ou vazio. */
  secrecao: campoCurto.default(''),
  feridaAbriu: RespostaSimNao,
  antibiotico: RespostaSimNao,
  /** 'nao', 'rotina', 'extra', 'reinternacao', 'reoperacao' ou vazio. */
  retornoMedico: campoCurto.default(''),
  /** Aparadas e cortadas em 5000; vazias → NULL. */
  observacoes: z.string().max(TEXTO_LONGO_MAX_CONTRATO).default(''),
});
export type QuestionarioEntrada = z.infer<typeof QuestionarioEntrada>;

export const RetornoEntrada = z.object({
  /** Vazia → hoje (EF48). */
  data: campoCurto.default(''),
  /** Uma das chaves de RESULTADOS_CONTATO (outro → 'atendeu', como o PHP). */
  resultado: campoCurto.default(''),
  sinais: RespostaSimNao,
});
export type RetornoEntrada = z.infer<typeof RetornoEntrada>;

export const AvaliacaoEntrada = z.object({
  /** Uma das classificações ou vazio (→ NULL). */
  classificacao: campoCurto.default(''),
  /** Vazia → NULL; preenchida, EF48. */
  dataDiagnostico: campoCurto.default(''),
  /** 'sim', 'nao', 'na' ou vazio (→ NULL). */
  notificado: campoCurto.default(''),
  /** Aparado e cortado em 160; vazio → NULL. */
  responsavelCcih: textoCurto.default(''),
});
export type AvaliacaoEntrada = z.infer<typeof AvaliacaoEntrada>;

/** Segunda confirmação da exclusão (PE3): o servidor exige CONFIRMACAO_EXCLUSAO. */
export const ExclusaoEntrada = z.object({
  confirmacao: z.string().max(64).default(''),
});
export type ExclusaoEntrada = z.infer<typeof ExclusaoEntrada>;
