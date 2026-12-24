/**
 * Contratos das gravações da ficha: documentos e EPIs, atestado, histórico
 * salarial, pontos, elogios, catálogo e conclusão de treinamento,
 * advertência, dependente e assinatura (RHA73-RHA89 de docs/porte-rh.md).
 * Os nomes dos campos são os dos formulários e das rotas do PHP. Arquivos
 * vêm no multipart à parte; a falha do envio é erro (XR5).
 *
 * Os campos de ENUM (tipo de documento, de advertência, parentesco) vêm como
 * texto: o vazio ganha o padrão do PHP e o valor fora da lista é recusado
 * pelo servidor com 422 (XR14) — o PHP dava 500 no modo estrito.
 */
import { z } from 'zod';
import { LIMITES_RH } from './catalogo';
import {
  CampoCpf,
  CampoData,
  CampoDecimalOuNulo,
  CampoInteiro,
  CampoMarcado,
  CARACTERES_MAX_TEXTO,
  floatPhp,
  intCastPhp,
  textoRh,
} from './comum';

/** Documento/EPI (DocumentController.php:43-77): funcionário, tipo e título obrigatórios. */
export const DocumentoEntrada = z.object({
  employee_id: CampoInteiro,
  doc_type: textoRh(),
  title: textoRh(),
  notes: textoRh(CARACTERES_MAX_TEXTO),
});
export type DocumentoEntrada = z.infer<typeof DocumentoEntrada>;

/**
 * Atestado (CertificateController.php:46-60): `days` com padrão 1 e mínimo
 * 1 (menor vira 1); o app põe o teto de LIMITES_RH.diasAtestado (XR13).
 */
export const AtestadoEntrada = z.object({
  employee_id: CampoInteiro,
  issue_date: CampoData,
  days: z
    .union([z.string().max(64), z.number(), z.null()])
    .optional()
    .transform((v) => (v === undefined ? 1 : CampoInteiro.parse(v)))
    .transform((d) => (d < 1 ? 1 : d)),
  cid: textoRh(),
  doctor_name: textoRh(),
  doctor_crm: textoRh(),
  notes: textoRh(CARACTERES_MAX_TEXTO),
});
export type AtestadoEntrada = z.infer<typeof AtestadoEntrada>;

/**
 * Salário como o PHP lê (SalaryHistoryController.php:8): str_replace de
 * todos os '.' por '' e de todas as ',' por '.', e (float). "1.234,56" → 1234.56.
 */
export function salarioPhp(valor: string): number {
  return floatPhp(valor.replaceAll('.', '').replaceAll(',', '.'));
}

export const SalarioEntrada = z.object({
  employee_id: CampoInteiro,
  salary: z
    .union([z.string().max(64), z.number()])
    .optional()
    .transform((v) => (typeof v === 'number' ? v : salarioPhp(v ?? '0'))),
  effective_date: CampoData,
  reason: textoRh(),
});
export type SalarioEntrada = z.infer<typeof SalarioEntrada>;

/**
 * Pontos (ScoreController.php:24-60): `(int)$_POST['points']` (não o
 * Sanitize::int), diferente de zero e |p| ≤ 1000; motivo obrigatório.
 */
export const PontosEntrada = z.object({
  employee_id: CampoInteiro,
  points: z
    .union([z.string().max(64), z.number(), z.null()])
    .optional()
    .transform((v) => intCastPhp(v)),
  reason: textoRh(CARACTERES_MAX_TEXTO),
  category: textoRh(),
});
export type PontosEntrada = z.infer<typeof PontosEntrada>;

/** Elogio (ComplimentController.php:20-52): até 2000 caracteres (mb_strlen). */
export const ElogioEntrada = z.object({
  employee_id: CampoInteiro,
  message: textoRh(CARACTERES_MAX_TEXTO),
  compliment_from: textoRh(),
});
export type ElogioEntrada = z.infer<typeof ElogioEntrada>;

/** Treinamento do catálogo (TrainingController.php:13-25). */
export const CatalogoTreinamentoEntrada = z.object({
  title: textoRh(),
  description: textoRh(CARACTERES_MAX_TEXTO),
  category: textoRh(),
  /** `$_POST['hours'] ? (float)$_POST['hours'] : null`. */
  hours: CampoDecimalOuNulo,
  validity_months: CampoInteiro,
  mandatory: CampoMarcado,
  department_id: CampoInteiro,
});
export type CatalogoTreinamentoEntrada = z.infer<typeof CatalogoTreinamentoEntrada>;

/**
 * Conclusão de treinamento (rota sem tela, TrainingController.php:27-56): a
 * validade vem do catálogo (validity_months), o vencimento em meses de
 * calendário (RHA85).
 */
export const ConclusaoTreinamentoEntrada = z.object({
  employee_id: CampoInteiro,
  catalog_id: CampoInteiro,
  title: textoRh(),
  completed_at: CampoData,
  hours: CampoDecimalOuNulo,
  notes: textoRh(CARACTERES_MAX_TEXTO),
});
export type ConclusaoTreinamentoEntrada = z.infer<typeof ConclusaoTreinamentoEntrada>;

/** Advertência (rota sem tela, WarningController.php:5-20): tipo vazio vira 'verbal'. */
export const AdvertenciaEntrada = z.object({
  employee_id: CampoInteiro,
  type: textoRh().transform((t) => (t === '' ? 'verbal' : t)),
  reason: textoRh(CARACTERES_MAX_TEXTO),
  incident_date: CampoData,
  witnesses: textoRh(),
});
export type AdvertenciaEntrada = z.infer<typeof AdvertenciaEntrada>;

/** Dependente (rota sem tela, DependentController.php:5-20): parentesco vazio vira 'outro'. */
export const DependenteEntrada = z.object({
  employee_id: CampoInteiro,
  full_name: textoRh(),
  cpf: CampoCpf,
  birth_date: CampoData,
  relationship: textoRh().transform((t) => (t === '' ? 'outro' : t)),
  for_health_plan: CampoMarcado,
  for_ir: CampoMarcado,
  notes: textoRh(CARACTERES_MAX_TEXTO),
});
export type DependenteEntrada = z.infer<typeof DependenteEntrada>;

/** Assinatura (rota sem tela, SignatureController.php:5-19). */
export const AssinaturaEntrada = z.object({
  employee_id: CampoInteiro,
  document_type: textoRh(),
  document_id: CampoInteiro,
  document_title: textoRh(),
  content_to_sign: textoRh(CARACTERES_MAX_TEXTO),
});
export type AssinaturaEntrada = z.infer<typeof AssinaturaEntrada>;

/** Verificação da assinatura: sem IP nem navegador na resposta (XR16). */
export const AssinaturaVerificacao = z.object({
  id: z.number().int().positive(),
  funcionarioId: z.number().int().positive(),
  tipoDocumento: z.string(),
  documentoId: z.number().int().nullable(),
  tituloDocumento: z.string(),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  assinadaEm: z.string(),
});
export type AssinaturaVerificacao = z.infer<typeof AssinaturaVerificacao>;

export { LIMITES_RH };
