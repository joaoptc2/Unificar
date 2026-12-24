/**
 * Administração > Configurações (AD57–AD64; XA15, XA16) —
 * docs/porte-administracao.md. Os alvos, os pisos e os textos da limpeza são
 * os de Nucleo.ALVOS_LIMPEZA (etapa 1).
 */
import { z } from 'zod';
import { inteiroPhp } from '../intranet/comum';
import { trimPhp } from '../login';
import { NOMES_ALVOS_LIMPEZA, prazoParaGravar } from '../nucleo/limpeza';
import { CampoTexto, DataHoraBanco } from './comum';

export const Configuracoes = z.object({
  geral: z.object({
    nomeOrganizacao: z.string(),
    unidadePadrao: z.number().int().positive(),
    sinoAtivo: z.number().int(),
    sinoOculto: z.number().int(),
  }),
  limpeza: z.object({
    ligada: z.boolean(),
    ultimaExecucao: DataHoraBanco.nullable(),
    ultimaContagem: z.number().int().nonnegative().nullable(),
    prazos: z.record(z.string(), z.number().int().nonnegative()),
  }),
  /** Status do e-mail pela configuração efetiva (XA15). */
  email: z.object({
    ligado: z.boolean(),
    host: z.string(),
    porta: z.number().int(),
    remetente: z.string(),
  }),
  /** Integração Moodle (AD63): o token nunca sai, só se está configurado. */
  moodle: z.object({
    ligado: z.boolean(),
    url: z.string(),
    servico: z.string(),
    tokenConfigurado: z.boolean(),
  }),
});
export type Configuracoes = z.infer<typeof Configuracoes>;

const Numero = z.union([z.string().max(40), z.number()]);

export const GravacaoGeral = z.object({
  nomeOrganizacao: CampoTexto.default(''),
  unidadePadrao: Numero.default('1'),
  sinoAtivo: Numero.default('5'),
  sinoOculto: Numero.default('20'),
});
export type GravacaoGeral = z.input<typeof GravacaoGeral>;

/**
 * Teto da unidade padrão (fid1-02 da revisão da etapa 3): o maior id da
 * coluna doc_hospitals.id (INT UNSIGNED). O PHP grava (string) max(1, (int)),
 * que satura em PHP_INT_MAX; o Node, acima de 2^53, perdia a precisão e, a
 * partir de 1e21, gravava "1e+30" (lido de volta como 1). Um número maior que
 * qualquer id possível vira o teto, exato nos dois lados.
 */
export const UNIDADE_PADRAO_MAX = 4_294_967_295;

function inteiro(v: string | number): number {
  return typeof v === 'number' ? Math.trunc(v) : inteiroPhp(v);
}

/**
 * As chaves de settings que o "Salvar" grava (C/admin.php:1163-1167), sem as
 * de HTTPS e HSTS (XA15): nome aparado; unidade 1..UNIDADE_PADRAO_MAX; sino
 * 2..120 e 10..600.
 */
export function normalizarGeral(e: z.output<typeof GravacaoGeral>): Record<string, string> {
  return {
    org_name: trimPhp(e.nomeOrganizacao),
    default_hospital_id: String(Math.min(UNIDADE_PADRAO_MAX, Math.max(1, inteiro(e.unidadePadrao)))),
    'notifications.poll_active': String(Math.max(2, Math.min(120, inteiro(e.sinoAtivo)))),
    'notifications.poll_idle': String(Math.max(10, Math.min(600, inteiro(e.sinoOculto)))),
  };
}

export const GravacaoLimpeza = z.object({
  ligada: z.boolean(),
  prazos: z.record(z.string(), Numero).default({}),
});
export type GravacaoLimpeza = z.input<typeof GravacaoLimpeza>;

/**
 * As chaves que o "Salvar prazos" grava (C/admin.php:1496-1503,
 * Cleanup::save): cleanup.enabled e cada prazo enviado de um alvo conhecido.
 */
export function normalizarLimpeza(e: z.output<typeof GravacaoLimpeza>): Record<string, string> {
  const saida: Record<string, string> = { 'cleanup.enabled': e.ligada ? '1' : '0' };
  for (const alvo of NOMES_ALVOS_LIMPEZA) {
    const cru = e.prazos[alvo];
    if (cru === undefined) continue;
    saida[`cleanup.${alvo}_days`] = String(prazoParaGravar(alvo, String(cru)));
  }
  return saida;
}

/** As chaves de settings que esta tela nunca grava no app (XA15; quem manda no HTTPS é o Nginx). */
export const CHAVES_HTTPS_INTOCADAS = [
  'security.force_https',
  'security.hsts_seconds',
  'security.hsts_subdomains',
] as const;
