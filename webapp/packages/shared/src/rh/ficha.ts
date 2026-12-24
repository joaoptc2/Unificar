/**
 * Contratos das gravações da ficha: documentos e EPIs, atestado, histórico
 * salarial, pontos, elogios, catálogo e conclusão de treinamento,
 * advertência, dependente e assinatura (RHA73-RHA89 de docs/porte-rh.md).
 * Arquivos vêm no multipart à parte; a falha do envio é erro (XR5).
 */
import { z } from 'zod';
import { LIMITES_RH, PARENTESCOS, TIPOS_ADVERTENCIA, TIPOS_DOCUMENTO } from './catalogo';
import { CampoData, CampoInteiro, CARACTERES_MAX_TEXTO, enumOuVazio, textoRh } from './comum';

/** Documento/EPI (DocumentController.php:43-77): funcionário, tipo e título obrigatórios. */
export const DocumentoEntrada = z.object({
  employee_id: CampoInteiro,
  doc_type: enumOuVazio(TIPOS_DOCUMENTO),
  title: textoRh(),
  expiry_date: CampoData,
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
  days: CampoInteiro.transform((d) => (d < 1 ? 1 : d)),
  cid: textoRh(),
  doctor_name: textoRh(),
  doctor_crm: textoRh(),
  notes: textoRh(CARACTERES_MAX_TEXTO),
});
export type AtestadoEntrada = z.infer<typeof AtestadoEntrada>;

/**
 * Salário como o PHP lê (SalaryHistoryController.php:8-10):
 * str_replace('.', '') e depois ',' → '.', e (float). "1.234,56" → 1234.56.
 */
export function salarioPhp(valor: string): number {
  const t = valor.replaceAll('.', '').replace(',', '.');
  const m = /^[ \t\n\r\v\f]*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(t);
  const n = m?.[1] ? Number(m[1]) : 0;
  return Number.isFinite(n) ? n : 0;
}

export const SalarioEntrada = z.object({
  employee_id: CampoInteiro,
  salary: z
    .union([z.string().max(64), z.number()])
    .optional()
    .transform((v) => (typeof v === 'number' ? v : salarioPhp(v ?? ''))),
  effective_date: CampoData,
  reason: textoRh(),
});
export type SalarioEntrada = z.infer<typeof SalarioEntrada>;

/** Pontos (ScoreController.php:24-60): diferente de zero e |p| ≤ 1000; motivo obrigatório. */
export const PontosEntrada = z.object({
  employee_id: CampoInteiro,
  points: CampoInteiro,
  reason: textoRh(),
});
export type PontosEntrada = z.infer<typeof PontosEntrada>;

/** Elogio (ComplimentController.php:20-52): até 2000 caracteres (mb_strlen). */
export const ElogioEntrada = z.object({
  employee_id: CampoInteiro,
  message: textoRh(CARACTERES_MAX_TEXTO),
});
export type ElogioEntrada = z.infer<typeof ElogioEntrada>;

/** Treinamento do catálogo (TrainingController.php:13-25). */
export const CatalogoTreinamentoEntrada = z.object({
  title: textoRh(),
  category: textoRh(),
  hours: z
    .union([z.string().max(32), z.number(), z.null()])
    .optional()
    .transform((v) => {
      const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? '').replace(',', '.'));
      return Number.isFinite(n) ? n : 0;
    }),
  validity_months: CampoInteiro,
  mandatory: z
    .union([z.string(), z.number(), z.boolean(), z.null()])
    .optional()
    .transform((v) => v === true || v === 1 || v === '1' || v === 'on'),
});
export type CatalogoTreinamentoEntrada = z.infer<typeof CatalogoTreinamentoEntrada>;

/** Conclusão de treinamento (rota sem tela, TrainingController.php:27-56). */
export const ConclusaoTreinamentoEntrada = z.object({
  employee_id: CampoInteiro,
  catalog_id: CampoInteiro,
  title: textoRh(),
  completion_date: CampoData,
  validity_months: CampoInteiro,
  notes: textoRh(CARACTERES_MAX_TEXTO),
});
export type ConclusaoTreinamentoEntrada = z.infer<typeof ConclusaoTreinamentoEntrada>;

/** Advertência (rota sem tela, WarningController.php:5-20): tipo padrão 'verbal'. */
export const AdvertenciaEntrada = z.object({
  employee_id: CampoInteiro,
  warning_type: enumOuVazio(TIPOS_ADVERTENCIA).transform((t) => (t === '' ? 'verbal' : t)),
  reason: textoRh(CARACTERES_MAX_TEXTO),
  warning_date: CampoData,
});
export type AdvertenciaEntrada = z.infer<typeof AdvertenciaEntrada>;

/** Dependente (rota sem tela, DependentController.php:5-20). */
export const DependenteEntrada = z.object({
  employee_id: CampoInteiro,
  name: textoRh(),
  relationship: enumOuVazio(PARENTESCOS),
  birth_date: CampoData,
  cpf: textoRh(),
});
export type DependenteEntrada = z.infer<typeof DependenteEntrada>;

/** Assinatura (rota sem tela, SignatureController.php:5-19): documento, id e conteúdo. */
export const AssinaturaEntrada = z.object({
  document_type: textoRh(),
  document_id: CampoInteiro,
  content: textoRh(CARACTERES_MAX_TEXTO),
});
export type AssinaturaEntrada = z.infer<typeof AssinaturaEntrada>;

/** Verificação da assinatura: sem IP nem navegador na resposta (XR16). */
export const AssinaturaVerificacao = z.object({
  id: z.number().int().positive(),
  tipoDocumento: z.string(),
  documentoId: z.number().int(),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  assinadaEm: z.string(),
  assinante: z.string().nullable(),
});
export type AssinaturaVerificacao = z.infer<typeof AssinaturaVerificacao>;

export { LIMITES_RH };
