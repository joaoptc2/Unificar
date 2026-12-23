/**
 * Ficha da cirurgia (EF37-EF46, paciente.php): os dados como o banco os
 * guarda, o derivado calculado na hora (EF16), as tentativas e os padrões dos
 * formulários (datas, exigência das 7 respostas, valores iniciais dos
 * retornos). A aba do navegador mostra "Ficha da cirurgia", nunca o nome do
 * paciente (XE5).
 */
import { z } from 'zod';
import {
  Alerta,
  DataIso,
  EstadoRetorno,
  FaseTentativa,
  FlagBanco,
  IdCirurgia,
  StatusVigilancia,
} from './comum';

/** Um retorno de 60 ou 90 dias como está gravado (contatoN_data, _resultado, _sinais). */
export const RetornoGravado = z.object({
  data: DataIso.nullable(),
  resultado: z.string().nullable(),
  sinais: FlagBanco,
});
export type RetornoGravado = z.infer<typeof RetornoGravado>;

/** enf_cirurgias sem created_by, created_at e updated_at (a tela do PHP não mostra). */
export const CirurgiaNaFicha = z.object({
  id: IdCirurgia,
  dataCirurgia: DataIso,
  paciente: z.string(),
  medico: z.string(),
  procedimento: z.string(),
  celular: z.string().nullable(),
  email: z.string().nullable(),
  protese: z.number().int(),
  prazoDias: z.number().int(),
  contatoData: DataIso.nullable(),
  contatoResultado: z.string().nullable(),
  febre: FlagBanco,
  vermelhidao: FlagBanco,
  dor: FlagBanco,
  secrecao: z.string().nullable(),
  feridaAbriu: FlagBanco,
  antibiotico: FlagBanco,
  retornoMedico: z.string().nullable(),
  observacoes: z.string().nullable(),
  contato60: RetornoGravado,
  contato90: RetornoGravado,
  classificacao: z.string().nullable(),
  dataDiagnostico: DataIso.nullable(),
  notificado: z.string().nullable(),
  responsavelCcih: z.string().nullable(),
});
export type CirurgiaNaFicha = z.infer<typeof CirurgiaNaFicha>;

/** O que enf_derivar calcula (EF16). Data derivada null = data da cirurgia ilegível (PE8). */
export const DerivadoCirurgia = z.object({
  protese: z.boolean(),
  ligarAPartir: DataIso.nullable(),
  vigiarAte: DataIso.nullable(),
  ligar60: DataIso.nullable(),
  ligar90: DataIso.nullable(),
  status: StatusVigilancia,
  alerta: Alerta,
  r60: EstadoRetorno,
  r90: EstadoRetorno,
  /** Contato de 30 dias gravado antes do marco (paciente.php:261). */
  contatoAntecipado: z.boolean(),
  /** A data da cirurgia gravada não é de calendário (só por SQL manual; PE8). */
  dataCirurgiaInvalida: z.boolean(),
});
export type DerivadoCirurgia = z.infer<typeof DerivadoCirurgia>;

/** Uma tentativa no histórico (paciente.php:323-336), por data e id. */
export const TentativaNaFicha = z.object({
  id: IdCirurgia,
  fase: FaseTentativa,
  data: DataIso,
  /** A chave como gravada; a tela mostra o rótulo de RESULTADOS_CONTATO ou a chave crua. */
  resultado: z.string(),
  sucesso: z.number().int(),
  observacao: z.string().nullable(),
});
export type TentativaNaFicha = z.infer<typeof TentativaNaFicha>;

/** Valores iniciais de um formulário de retorno (paciente.php:475-489). */
export const PadraoRetorno = z.object({
  data: DataIso,
  resultado: z.string(),
  sinais: FlagBanco,
});

export const PadroesFormularios = z.object({
  /** Mínimo dos campos de data: a data da cirurgia válida ou 2000-01-01 (EF46). */
  dataMinima: DataIso,
  /** Máximo: hoje (São Paulo). Numa cirurgia futura, o mínimo passa do máximo. */
  dataMaxima: DataIso,
  /** EF9: as 7 respostas obrigatórias. */
  exigeTodas: z.boolean(),
  /** Data inicial do questionário (paciente.php:388). */
  contatoData: DataIso,
  /** Só com prótese; sem prótese, null (não há cartão dos retornos). */
  retornos: z.object({ '60': PadraoRetorno, '90': PadraoRetorno }).nullable(),
});
export type PadroesFormularios = z.infer<typeof PadroesFormularios>;

export const FichaResposta = z.object({
  cirurgia: CirurgiaNaFicha,
  derivado: DerivadoCirurgia,
  /** As TENTATIVAS_NA_FICHA mais recentes, em ordem de data e id (carga1-02). */
  tentativas: z.array(TentativaNaFicha),
  /** Quantas tentativas a cirurgia tem (as que saem junto na exclusão). */
  totalTentativas: z.number().int().nonnegative(),
  formularios: PadroesFormularios,
});
export type FichaResposta = z.infer<typeof FichaResposta>;
