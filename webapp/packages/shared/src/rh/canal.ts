/**
 * Contratos do canal de denúncias anônimo (RH8; docs/porte-rh-parte-c.md,
 * RHC9–RHC25, DR201–DR204, XR201–XR209).
 *
 * Anonimato estrutural: nenhum contrato de entrada leva usuário, IP ou
 * horário; a abertura e a resposta do denunciante passam pelo contexto sem
 * rastro. Os campos de texto seguem o PHP (trim e corte em caracteres; campo
 * enviado em lista vale vazio, ComplaintController::texto).
 */
import { z } from 'zod';
import { cortarCaracteres } from '../administracao/comum';
import { trimPhp } from '../login';
import { dataRh, DataBanco, IdRegistro } from './comum';
import {
  CATEGORIAS_DENUNCIA,
  LIMITES_RH_PARTE_C,
  SITUACOES_DENUNCIA,
  type CategoriaDenuncia,
  type SituacaoDenuncia,
} from './parteC';

/** Protocolo (Complaint.php:47-81): DEN-<ano>-<6 caracteres do alfabeto sem 0, 1, I e O>. */
export const ALFABETO_PROTOCOLO = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
/** Formato aceito na consulta (ComplaintController.php:236-294): o do PHP, mais largo que o alfabeto. */
export const PROTOCOLO_DENUNCIA = /^DEN-\d{4}-[A-Z0-9]{6}$/;
/** Chave de acompanhamento: 32 hexadecimais minúsculos (16 bytes aleatórios). */
export const CHAVE_DENUNCIA = /^[0-9a-f]{32}$/;

/** strtoupper/strtolower do PHP 8: só ASCII (o 'ı' turco não vira 'I'). */
function maiusculasAscii(v: string): string {
  return v.replace(/[a-z]+/g, (s) => s.toUpperCase());
}
function minusculasAscii(v: string): string {
  return v.replace(/[A-Z]+/g, (s) => s.toLowerCase());
}

/** Protocolo como o PHP o lê: aparado e em maiúsculas; fora do formato → null. */
export function normalizarProtocolo(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const p = maiusculasAscii(trimPhp(valor));
  return PROTOCOLO_DENUNCIA.test(p) ? p : null;
}

/** Chave como o PHP a lê: aparada e em minúsculas; fora do formato → null. */
export function normalizarChave(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const k = minusculasAscii(trimPhp(valor));
  return CHAVE_DENUNCIA.test(k) ? k : null;
}

/**
 * Hora cheia de um 'AAAA-MM-DD HH:MM:SS' (o PHP grava created_at assim:
 * Complaint.php:47-81; o app também nas mensagens da comissão, XR206).
 */
export function horaCheia(dataHora: string): string {
  return `${dataHora.slice(0, 13)}:00:00`;
}

/** Campo de texto do canal: string aparada e cortada; qualquer outra coisa vale vazio. */
function textoDoCanal(max: number) {
  return z
    .unknown()
    .optional()
    .transform((v) => (typeof v === 'string' ? cortarCaracteres(trimPhp(v), max) : ''));
}

/** Bilhete de uso único (DR201): emitido pela rota autenticada, gasto pela rota sem rastro. */
export const BilheteDenuncia = z.object({
  bilhete: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  /** Segundos até vencer (RH_CANAL_BILHETE_MINUTOS). */
  validoPor: z.number().int().positive(),
});
export type BilheteDenuncia = z.infer<typeof BilheteDenuncia>;

/**
 * Abertura (RHC11): categoria fora da lista vale `outro`; assunto 200;
 * relato 20 000 com no mínimo 20 caracteres; envolvidos 300, local e
 * contato 200; data pelo Sanitize::date. A ordem das recusas é do servidor.
 */
export const AberturaDenuncia = z.object({
  bilhete: z.string().max(100),
  categoria: z
    .unknown()
    .optional()
    .transform((v): CategoriaDenuncia => {
      const t = typeof v === 'string' ? trimPhp(v) : '';
      return (CATEGORIAS_DENUNCIA as string[]).includes(t) ? (t as CategoriaDenuncia) : 'outro';
    }),
  assunto: textoDoCanal(LIMITES_RH_PARTE_C.caracteresAssuntoDenuncia),
  relato: textoDoCanal(LIMITES_RH_PARTE_C.caracteresRelatoDenuncia),
  consentimento: z
    .unknown()
    .optional()
    .transform((v) => v !== undefined && v !== null && v !== '' && v !== '0' && v !== false),
  envolvidos: textoDoCanal(LIMITES_RH_PARTE_C.caracteresEnvolvidos),
  local: textoDoCanal(LIMITES_RH_PARTE_C.caracteresLocal),
  contato: textoDoCanal(LIMITES_RH_PARTE_C.caracteresContato),
  ocorridoEm: z
    .unknown()
    .optional()
    .transform((v) => (typeof v === 'string' ? dataRh(v) : null)),
});
export type AberturaDenuncia = z.infer<typeof AberturaDenuncia>;

/** Relato com pelo menos 20 caracteres (mb_strlen) e assunto preenchido (RHC11). */
export function relatoSuficiente(a: Pick<AberturaDenuncia, 'assunto' | 'relato'>): boolean {
  return a.assunto !== '' && Array.from(a.relato).length >= LIMITES_RH_PARTE_C.caracteresMinimoRelato;
}

/** Recibo (RHC16): só na resposta do POST (XR201); nunca em sessão, cookie ou Redis. */
export const ReciboDenuncia = z.object({
  protocolo: z.string().regex(PROTOCOLO_DENUNCIA),
  chave: z.string().regex(CHAVE_DENUNCIA),
});
export type ReciboDenuncia = z.infer<typeof ReciboDenuncia>;

/** Consulta pública (RHC21): só POST (XR205). */
export const ConsultaDenuncia = z.object({
  protocolo: z.unknown().optional().transform(normalizarProtocolo),
  chave: z.unknown().optional().transform(normalizarChave),
});
export type ConsultaDenuncia = z.infer<typeof ConsultaDenuncia>;

/** Resposta do denunciante (RHC23): protocolo e chave de novo, e o texto (5 000). */
export const RespostaDenunciante = ConsultaDenuncia.extend({
  mensagem: textoDoCanal(LIMITES_RH_PARTE_C.caracteresMensagemDenuncia),
});
export type RespostaDenunciante = z.infer<typeof RespostaDenunciante>;

/** Mensagem da conversa como o denunciante e a comissão a veem (a do denunciante só com a data, RHC18/RHC21). */
export const MensagemDenuncia = z.object({
  autor: z.enum(['denunciante', 'comissao']),
  /** Nome da conta (só para a comissão e só nas mensagens da comissão). */
  nome: z.string().nullable(),
  corpo: z.string(),
  /** Data (AAAA-MM-DD) para o denunciante; data e hora cheia para a comissão. */
  quando: z.string(),
});
export type MensagemDenuncia = z.infer<typeof MensagemDenuncia>;

/** Resultado da consulta pública (RHC21): sem relato, sem id, sem nomes. */
export const DenunciaConsultada = z.object({
  protocolo: z.string(),
  situacao: z.enum(SITUACOES_DENUNCIA),
  abertaEm: DataBanco,
  categoria: z.enum(CATEGORIAS_DENUNCIA as [CategoriaDenuncia, ...CategoriaDenuncia[]]),
  assunto: z.string(),
  conclusao: z.string().nullable(),
  mensagens: z.array(MensagemDenuncia),
  aceitaMensagem: z.boolean(),
});
export type DenunciaConsultada = z.infer<typeof DenunciaConsultada>;

/** Filtros da lista da comissão (RHC17): valor exato; vazio = todos. */
export const FiltroDenuncias = z.object({
  situacao: z.enum(SITUACOES_DENUNCIA).or(z.literal('')).default(''),
  categoria: z
    .enum(CATEGORIAS_DENUNCIA as [CategoriaDenuncia, ...CategoriaDenuncia[]])
    .or(z.literal(''))
    .default(''),
});
export type FiltroDenuncias = z.infer<typeof FiltroDenuncias>;

/** Linha da lista da comissão (RHC17). "Aberta em" só com a data. */
export const DenunciaDaLista = z.object({
  id: IdRegistro,
  protocolo: z.string(),
  categoria: z.string(),
  assunto: z.string(),
  situacao: z.enum(SITUACOES_DENUNCIA),
  responsavel: z.string().nullable(),
  abertaEm: DataBanco,
  mensagens: z.number().int().nonnegative(),
  aguardando: z.boolean(),
  comAnexo: z.boolean(),
});
export type DenunciaDaLista = z.infer<typeof DenunciaDaLista>;

/** Salvar apuração (RHC19): situação fora da lista mantém a atual (null). */
export const ApuracaoDenuncia = z.object({
  situacao: z
    .unknown()
    .optional()
    .transform((v): SituacaoDenuncia | null =>
      typeof v === 'string' && (SITUACOES_DENUNCIA as readonly string[]).includes(v)
        ? (v as SituacaoDenuncia)
        : null,
    ),
  notasInternas: textoDoCanal(LIMITES_RH_PARTE_C.caracteresNotasInternas),
  conclusao: textoDoCanal(LIMITES_RH_PARTE_C.caracteresConclusao),
});
export type ApuracaoDenuncia = z.infer<typeof ApuracaoDenuncia>;

/** Mensagem da comissão (RHC20). */
export const MensagemComissao = z.object({
  mensagem: textoDoCanal(LIMITES_RH_PARTE_C.caracteresMensagemDenuncia),
});
export type MensagemComissao = z.infer<typeof MensagemComissao>;

/**
 * Relatório do passo `canal` da rotina (DR219): só contagens. canalRespostas
 * conta as MENSAGENS do denunciante nas horas tratadas (fid1-05); canalAnexos,
 * os anexos levados da espera para a pasta definitiva (seg1-04);
 * canalAnexosSemAcesso, presente só quando a pasta recusou a gravação.
 */
export const RelatorioCanalRh = z.object({
  canalDenuncias: z.number().int().nonnegative(),
  canalRespostas: z.number().int().nonnegative(),
  canalNotificacoes: z.number().int().nonnegative(),
  canalAnexos: z.number().int().nonnegative(),
  canalAnexosSemAcesso: z.number().int().nonnegative().optional(),
});
export type RelatorioCanalRh = z.infer<typeof RelatorioCanalRh>;
