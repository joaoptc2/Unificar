/**
 * Contratos dos comunicados (RH10; docs/porte-rh-parte-c.md, RHC26–RHC37,
 * XR210–XR214, XR230). O formulário vem em multipart (capa e anexo); o HTML
 * do editor é sanitizado no servidor (sanitizarHtml de Documentos) e o texto
 * puro é derivado dele.
 */
import { z } from 'zod';
import { cortarCaracteres } from '../administracao/comum';
import {
  CampoData,
  CampoInteiro,
  CampoMarcado,
  DataBanco,
  DataHoraBanco,
  IdRegistro,
  OpcaoRh,
  stringRh,
} from './comum';
import { LIMITES_RH_PARTE_C, TIPOS_COMUNICADO, type TipoComunicado } from './parteC';

function textoCortado(max: number) {
  return z
    .unknown()
    .optional()
    .transform((v) => (typeof v === 'string' ? cortarCaracteres(stringRh(v), max) : ''));
}

/** Formulário (RHC28, RHC29): tipo fora da lista → informativo; departamento 0 → null. */
export const FormularioComunicado = z.object({
  titulo: textoCortado(LIMITES_RH_PARTE_C.caracteresTituloComunicado),
  tipo: z
    .unknown()
    .optional()
    .transform((v): TipoComunicado =>
      typeof v === 'string' && (TIPOS_COMUNICADO as readonly string[]).includes(v)
        ? (v as TipoComunicado)
        : 'informativo',
    ),
  resumo: textoCortado(LIMITES_RH_PARTE_C.caracteresResumoComunicado),
  /** HTML do editor (sanitizado no servidor); teto de abuso de 2 MB. */
  corpoHtml: z.string().max(2_000_000).optional().default(''),
  /** Texto simples, quando o editor não carregou. */
  corpoTexto: z.string().max(200_000).optional().default(''),
  departamentoId: CampoInteiro.transform((n) => (n > 0 ? n : null)),
  validade: CampoData,
  fixar: CampoMarcado,
  portal: CampoMarcado,
  enviarEmail: CampoMarcado,
  publicarAgora: CampoMarcado,
  despublicar: CampoMarcado,
  removerCapa: CampoMarcado,
  removerAnexo: CampoMarcado,
});
export type FormularioComunicado = z.infer<typeof FormularioComunicado>;

/** Cartão da lista (RHC27). */
export const ComunicadoDaLista = z.object({
  id: IdRegistro,
  titulo: z.string(),
  trecho: z.string(),
  tipo: z.enum(TIPOS_COMUNICADO),
  publicadoEm: DataHoraBanco.nullable(),
  criadoEm: DataHoraBanco,
  validade: DataBanco.nullable(),
  fixo: z.boolean(),
  rascunho: z.boolean(),
  expirado: z.boolean(),
  departamento: z.string().nullable(),
  autor: z.string().nullable(),
  capa: z.boolean(),
  anexo: z.boolean(),
  lido: z.boolean(),
  /** Só para quem gerencia. */
  leituras: z.number().int().nonnegative().optional(),
  portal: z.boolean().optional(),
  email: z.boolean().optional(),
  emailEnviadoEm: DataHoraBanco.nullable().optional(),
});
export type ComunicadoDaLista = z.infer<typeof ComunicadoDaLista>;

/** Leitura (RHC34, RHC35): o HTML já sanitizado ou o texto. */
export const ComunicadoLeitura = ComunicadoDaLista.omit({ trecho: true }).extend({
  resumo: z.string().nullable(),
  corpoHtml: z.string().nullable(),
  corpoTexto: z.string(),
  nomeAnexo: z.string().nullable(),
});
export type ComunicadoLeitura = z.infer<typeof ComunicadoLeitura>;

/** Opções do formulário: departamentos ativos e o inativo já gravado, marcado (XR211). */
export const OpcoesComunicado = z.object({ departamentos: z.array(OpcaoRh) });
export type OpcoesComunicado = z.infer<typeof OpcoesComunicado>;

/** Resultado do despacho (RHC31): só contagens. */
export const DespachoComunicado = z.object({
  notificados: z.number().int().nonnegative(),
  emailsEnfileirados: z.number().int().nonnegative(),
});
export type DespachoComunicado = z.infer<typeof DespachoComunicado>;
