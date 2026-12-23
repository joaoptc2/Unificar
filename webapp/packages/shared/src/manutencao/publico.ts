/**
 * Contratos das páginas públicas (sem login): QR do local (MA78-MA81),
 * consulta anônima da OS (MA82) e rastreamento (MA83, sem nomes: DM3, XM6).
 * O token chega como texto livre: o servidor apara, confere o formato e
 * responde IGUAL para token inválido, inexistente ou de local inativo
 * (MA84) — um 400 do contrato diferenciaria os casos.
 */
import { z } from 'zod';
import { CARACTERES_MAX_TEXTO, DataBanco, DataHoraBanco, textoAparado, textoOuNulo } from './comum';

/** ?token= das três páginas e o campo token dos dois POST. */
export const ConsultaToken = z.object({
  token: z.string().max(255).default(''),
});
export type ConsultaToken = z.infer<typeof ConsultaToken>;

/** O local do QR (MA79): nome, setor e unidade (só quando há setor, a tela mostra "<setor> — <unidade>"). */
export const LocalPublico = z.object({
  nome: z.string(),
  setor: z.string().nullable(),
  unidade: z.string().nullable(),
});
export type LocalPublico = z.infer<typeof LocalPublico>;

/** POST /locais/limpeza (MA80): só o token. */
export const PedidoLimpezaEntrada = ConsultaToken;
export type PedidoLimpezaEntrada = z.infer<typeof PedidoLimpezaEntrada>;

/** POST /locais/chamado (MA81), multipart com a foto opcional. */
export const ChamadoPublicoEntrada = z.object({
  token: z.string().max(255).default(''),
  titulo: textoAparado(),
  descricao: textoOuNulo(CARACTERES_MAX_TEXTO),
});
export type ChamadoPublicoEntrada = z.input<typeof ChamadoPublicoEntrada>;

/** "Registrado!": o número da OS e a frase do PHP. O token anônimo NÃO volta a quem pediu (MA80). */
export const PedidoPublicoResposta = z.object({
  numero: z.string(),
  mensagem: z.string(),
});
export type PedidoPublicoResposta = z.infer<typeof PedidoPublicoResposta>;

/** Consulta anônima (MA82): nenhum nome de pessoa (paridade). */
export const OsAnonima = z.strictObject({
  numero: z.string(),
  unidade: z.string().nullable(),
  status: z.string(),
  titulo: z.string(),
  tipo: z.string(),
  equipamento: z.string().nullable(),
  criadaEm: DataHoraBanco,
  dataPrevista: DataBanco.nullable(),
  descricao: z.string().nullable(),
  observacao: z.string().nullable(),
  solucao: z.string().nullable(),
});
export type OsAnonima = z.infer<typeof OsAnonima>;

/** Uma linha do histórico no rastreamento: ação, detalhes e data — sem o nome (XM6). */
export const HistoricoRastreado = z.strictObject({
  acao: z.string(),
  detalhes: z.string().nullable(),
  em: DataHoraBanco,
});
export type HistoricoRastreado = z.infer<typeof HistoricoRastreado>;

/** Rastreamento (MA83). */
export const OsRastreada = z.strictObject({
  numero: z.string(),
  unidade: z.string().nullable(),
  status: z.string(),
  titulo: z.string(),
  tipo: z.string(),
  equipamento: z.string().nullable(),
  setor: z.string().nullable(),
  criadaEm: DataHoraBanco,
  atualizadaEm: DataHoraBanco,
  descricao: z.string().nullable(),
  solucao: z.string().nullable(),
  historico: z.array(HistoricoRastreado),
});
export type OsRastreada = z.infer<typeof OsRastreada>;
