/**
 * Contratos do recrutamento (RH11; docs/porte-rh-parte-c.md, RHC53–RHC70,
 * XR210, XR215–XR220, XR226): vagas, etapas, kanban, avaliação, banco de
 * talentos, candidatura pública, acompanhamento e exclusão pelo token.
 */
import { z } from 'zod';
import { cortarCaracteres } from '../administracao/comum';
import {
  CampoCpf,
  CampoEmail,
  CampoInteiro,
  CampoMarcado,
  CampoTelefone,
  DataHoraBanco,
  IdRegistro,
  OpcaoRh,
  stringRh,
} from './comum';
import {
  LIMITES_RH_PARTE_C,
  SITUACOES_CANDIDATO,
  SITUACOES_PROGRESSO_CANDIDATO,
  SITUACOES_VAGA,
  type SituacaoVaga,
} from './parteC';

function texto(max: number) {
  return z
    .unknown()
    .optional()
    .transform((v) => (typeof v === 'string' ? cortarCaracteres(stringRh(v), max) : ''));
}

/** Token de acompanhamento da candidatura: 64 hexadecimais (bin2hex de 32 bytes). */
export const TOKEN_CANDIDATURA = /^[0-9a-f]{64}$/;

/** Vaga (RHC54, RHC56): título obrigatório também na edição (XR215); situação fora → mantém. */
export const FormularioVaga = z.object({
  titulo: texto(LIMITES_RH_PARTE_C.caracteresTituloVaga),
  descricao: texto(20_000),
  requisitos: texto(20_000),
  departamentoId: CampoInteiro.transform((n) => (n > 0 ? n : null)),
  situacao: z
    .unknown()
    .optional()
    .transform((v): SituacaoVaga | null =>
      typeof v === 'string' && (SITUACOES_VAGA as readonly string[]).includes(v) ? (v as SituacaoVaga) : null,
    ),
});
export type FormularioVaga = z.infer<typeof FormularioVaga>;

export const VagaDaLista = z.object({
  id: IdRegistro,
  titulo: z.string(),
  descricao: z.string().nullable(),
  departamento: z.string().nullable(),
  situacao: z.enum(SITUACOES_VAGA),
  candidatos: z.number().int().nonnegative(),
  criadaEm: DataHoraBanco,
});
export type VagaDaLista = z.infer<typeof VagaDaLista>;

/** Coluna do kanban (RHC55): "Inscritos" (etapa null) e uma por etapa. */
export const ColunaDoProcesso = z.object({
  etapaId: IdRegistro.nullable(),
  nome: z.string(),
  candidatos: z.array(
    z.object({
      id: IdRegistro,
      nome: z.string(),
      email: z.string(),
      curriculo: z.boolean(),
      situacao: z.enum(SITUACOES_CANDIDATO),
    }),
  ),
});
export type ColunaDoProcesso = z.infer<typeof ColunaDoProcesso>;

/** Mover (RHC57): soltar em "Inscritos" não é aceito. */
export const MoverCandidato = z.object({
  candidatoId: z.coerce.number().int().positive().max(4294967295),
  etapaId: z.coerce.number().int().positive().max(4294967295),
});
export type MoverCandidato = z.infer<typeof MoverCandidato>;

/** Avaliar (RHC58): ENUM fora da lista → 422 (XR215). */
export const AvaliarCandidato = z.object({
  candidatoId: z.coerce.number().int().positive().max(4294967295),
  etapaId: z.coerce.number().int().positive().max(4294967295),
  resultado: z.enum(['aprovado', 'reprovado']),
  notas: texto(20_000),
  bancoDeTalentos: CampoMarcado,
});
export type AvaliarCandidato = z.infer<typeof AvaliarCandidato>;

/** Candidatura pública (RHC61, RHC62): a ordem das recusas é do servidor. */
export const CandidaturaPublica = z.object({
  vagaId: z.coerce.number().int().positive().max(4294967295),
  nome: z
    .unknown()
    .optional()
    .transform((v) => (typeof v === 'string' ? stringRh(v) : '')),
  email: CampoEmail,
  telefone: CampoTelefone,
  cpf: CampoCpf,
  area: texto(100),
  experiencia: z
    .unknown()
    .optional()
    .transform((v) => (typeof v === 'string' ? stringRh(v) : '')),
  aceite: CampoMarcado,
  /** Isca e carimbo do formulário (o PHP recusa robôs pelos dois). */
  site: z.string().max(200).optional().default(''),
  carimbo: z.string().max(100).optional().default(''),
});
export type CandidaturaPublica = z.infer<typeof CandidaturaPublica>;

/** Recibo da candidatura (XR216): o token inteiro, mostrado uma vez. */
export const ReciboCandidatura = z.object({ token: z.string().regex(TOKEN_CANDIDATURA) });
export type ReciboCandidatura = z.infer<typeof ReciboCandidatura>;

/** Acompanhar e excluir (RHC64, RHC65): só POST, token por igualdade exata (XR216). */
export const TokenCandidatura = z.object({ token: z.string().max(200) });
export type TokenCandidatura = z.infer<typeof TokenCandidatura>;

export const CandidaturaAcompanhada = z.object({
  nome: z.string(),
  vaga: z.string().nullable(),
  situacao: z.enum(SITUACOES_CANDIDATO),
  etapaAtual: z.string().nullable(),
  progresso: z.array(
    z.object({
      etapa: z.string(),
      situacao: z.enum(SITUACOES_PROGRESSO_CANDIDATO),
      quando: DataHoraBanco.nullable(),
    }),
  ),
});
export type CandidaturaAcompanhada = z.infer<typeof CandidaturaAcompanhada>;

/** Banco de talentos (RHC66): busca literal (XR219), área exata, 20 por página. */
export const FiltroBancoDeTalentos = z.object({
  busca: z.string().max(200).optional().default(''),
  area: z.string().max(100).optional().default(''),
  pagina: z.coerce.number().int().positive().max(100_000).optional().default(1),
});
export type FiltroBancoDeTalentos = z.infer<typeof FiltroBancoDeTalentos>;

/** Escapa %, _ e \ para um LIKE literal (XR219). */
export function likeLiteral(valor: string): string {
  return valor.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export const OpcoesVaga = z.object({ departamentos: z.array(OpcaoRh) });
export type OpcoesVaga = z.infer<typeof OpcoesVaga>;
