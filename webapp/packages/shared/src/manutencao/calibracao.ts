/**
 * Calibração (M/pages/calibration.php, M/export.php:81-139;
 * docs/porte-manutencao.md MA226-MA234, MA263).
 */
import { z } from 'zod';
import { ResultadoCalibracao } from './catalogo';
import {
  CARACTERES_MAX_TEXTO,
  DataBanco,
  IdOuNulo,
  IdRegistro,
  OpcaoSelect,
  enumComPadrao,
  floatPhp,
  textoAparado,
  textoOuNulo,
} from './comum';

/** Filtro de situação (M/pages/calibration.php:130-146): outro valor vale como `all`, como o PHP. */
export const FiltroStatusCalibracao = z.enum(['all', 'overdue', 'due_soon', 'ok']);
export type FiltroStatusCalibracao = z.infer<typeof FiltroStatusCalibracao>;

const statusComPadrao = z
  .unknown()
  .optional()
  .transform((v): FiltroStatusCalibracao => {
    const r = FiltroStatusCalibracao.safeParse(v);
    return r.success ? r.data : 'all';
  });

export const FiltroCalibracoes = z.object({
  status: statusComPadrao,
  equipamento: IdOuNulo,
});
export type FiltroCalibracoes = z.input<typeof FiltroCalibracoes>;

/** `calibStatus` (MA227): < 0 vencida, ≤ 15 urgente, ≤ 30 a vencer, senão em dia. */
export const SituacaoCalibracao = z.enum(['vencida', 'urgente', 'a_vencer', 'em_dia', 'indefinida']);
export type SituacaoCalibracao = z.infer<typeof SituacaoCalibracao>;

export const ROTULOS_SITUACAO_CALIBRACAO: Record<SituacaoCalibracao, string> = {
  vencida: 'Vencida',
  urgente: 'Urgente',
  a_vencer: 'A vencer',
  em_dia: 'Em dia',
  indefinida: 'Indefinido',
};

export const LinhaCalibracao = z.object({
  id: IdRegistro,
  equipamentoId: IdRegistro,
  equipamento: z.string(),
  equipamentoCodigo: z.string().nullable(),
  dataCalibracao: DataBanco,
  proximaData: DataBanco,
  situacao: SituacaoCalibracao,
  resultado: z.string(),
  orgao: z.string().nullable(),
  responsavel: z.string().nullable(),
  custo: z.number(),
  temCertificado: z.boolean(),
});
export type LinhaCalibracao = z.infer<typeof LinhaCalibracao>;

/**
 * A calibração aberta na edição (seg1-02): a linha da lista e as observações
 * (até 64 KB), que saíram da lista e são lidas só aqui, uma de cada vez.
 */
export const CalibracaoEmEdicao = LinhaCalibracao.extend({ observacoes: z.string().nullable() });
export type CalibracaoEmEdicao = z.infer<typeof CalibracaoEmEdicao>;
export const DetalheCalibracaoResposta = z.object({ calibracao: CalibracaoEmEdicao });
export type DetalheCalibracaoResposta = z.infer<typeof DetalheCalibracaoResposta>;

/** Cartões (MA228): da maior `next_date` por equipamento. */
export const CartoesCalibracao = z.object({
  vencidas: z.number().int().nonnegative(),
  vencemEm30Dias: z.number().int().nonnegative(),
  equipamentosComHistorico: z.number().int().nonnegative(),
});
export type CartoesCalibracao = z.infer<typeof CartoesCalibracao>;

export const ListaCalibracoesResposta = z.object({
  itens: z.array(LinhaCalibracao),
  cartoes: CartoesCalibracao,
  /** Calibrações no filtro (as mostradas são as primeiras, até os tetos de LIMITES_GESTAO_MANUTENCAO). */
  total: z.number().int().nonnegative(),
  cortada: z.boolean(),
});
export type ListaCalibracoesResposta = z.infer<typeof ListaCalibracoesResposta>;

/** Todos os equipamentos da unidade, "nome (código)" (M/pages/calibration.php:162). */
export const OpcoesCalibracao = z.object({ equipamentos: z.array(OpcaoSelect) });
export type OpcoesCalibracao = z.infer<typeof OpcoesCalibracao>;

/**
 * Registrar ou editar (MA229): datas aparadas (a validade, na ordem, no
 * servidor); resultado fora do ENUM vira "conforme" (paridade); custo pelo
 * `(float) str_replace(',', '.')` do PHP (aceita vírgula); textos vazios →
 * nulos. Em multipart: o certificado vai no campo `certificado`.
 */
export const CalibracaoEntrada = z.object({
  equipamentoId: IdOuNulo,
  dataCalibracao: textoAparado(64),
  proximaData: textoAparado(64),
  orgao: textoOuNulo(),
  responsavel: textoOuNulo(),
  resultado: enumComPadrao(ResultadoCalibracao.options, 'conforme'),
  custo: z
    .union([z.string().max(64), z.number(), z.null()])
    .optional()
    .transform((v) => (typeof v === 'number' ? v : floatPhp((v ?? '0').replace(/,/g, '.')))),
  observacoes: textoOuNulo(CARACTERES_MAX_TEXTO),
});
export type CalibracaoEntrada = z.input<typeof CalibracaoEntrada>;
export type CalibracaoColetada = z.output<typeof CalibracaoEntrada>;

/** Nome do campo do certificado no multipart. */
export const CAMPO_CERTIFICADO = 'certificado';

/** Histórico do equipamento (MA233): as 20 por `calibration_date DESC`. */
export const LinhaHistoricoCalibracao = z.object({
  dataCalibracao: DataBanco,
  proximaData: DataBanco,
  resultado: z.string(),
  orgao: z.string().nullable(),
  responsavel: z.string().nullable(),
  custo: z.number(),
});
export type LinhaHistoricoCalibracao = z.infer<typeof LinhaHistoricoCalibracao>;

export const HistoricoCalibracaoResposta = z.object({
  equipamento: z.object({ id: IdRegistro, nome: z.string(), codigo: z.string().nullable() }),
  itens: z.array(LinhaHistoricoCalibracao),
});
export type HistoricoCalibracaoResposta = z.infer<typeof HistoricoCalibracaoResposta>;

/** CSV e impressão (MA263): só o filtro de situação (o de equipamento não vai, como o PHP). */
export const ConsultaExportacaoCalibracoes = z.object({ status: statusComPadrao });
export type ConsultaExportacaoCalibracoes = z.input<typeof ConsultaExportacaoCalibracoes>;
