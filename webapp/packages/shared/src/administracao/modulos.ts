/**
 * Administração > Módulos (AD48–AD50; XA14) — docs/porte-administracao.md.
 */
import { z } from 'zod';
import { inteiroPhp } from '../intranet/comum';
import { trimPhp } from '../login';
import { cortarCaracteres } from './comum';

/** Ícone próprio aceito (C/admin.php:1094): bi- e até 50 de [a-z0-9-]. */
export const ICONE_PROPRIO = /^bi-[a-z0-9-]{1,50}$/;

export const LIMITES_MODULO = {
  rotulo: 100,
  ordemMin: 0,
  ordemMax: 9999,
} as const;

export const LinhaModuloAdmin = z.object({
  slug: z.string(),
  /** Nome e ícone do catálogo (o "manifesto"). */
  nome: z.string(),
  icone: z.string(),
  descricao: z.string(),
  /** modules.label e modules.custom_icon (nulos = os do catálogo). */
  rotulo: z.string().nullable(),
  iconeProprio: z.string().nullable(),
  ordem: z.number().int(),
  noTopo: z.boolean(),
  ativo: z.boolean(),
  /** Slug no banco sem módulo no catálogo: o selo "arquivos ausentes". */
  semCatalogo: z.boolean(),
  /** Módulo do catálogo ainda sem linha em modules (o GET não grava, XA14). */
  semLinha: z.boolean(),
});
export type LinhaModuloAdmin = z.infer<typeof LinhaModuloAdmin>;

export const ListaModulosAdmin = z.object({ modulos: z.array(LinhaModuloAdmin) });
export type ListaModulosAdmin = z.infer<typeof ListaModulosAdmin>;

/** Uma linha enviada, com os campos como o formulário do PHP: texto e caixas. */
export const EntradaModulo = z.object({
  slug: z.string().regex(/^[a-z0-9_-]{1,50}$/),
  rotulo: z.string().max(1000).default(''),
  icone: z.string().max(1000).default(''),
  ordem: z.union([z.string().max(40), z.number()]).default('0'),
  noTopo: z.boolean().default(false),
  ativo: z.boolean().default(false),
});
export type EntradaModulo = z.input<typeof EntradaModulo>;

export const GravacaoModulos = z.object({
  modulos: z.array(EntradaModulo).max(200),
});
export type GravacaoModulos = z.input<typeof GravacaoModulos>;

/** As colunas que o UPDATE do PHP grava (C/admin.php:1083-1096). */
export interface ColunasModulo {
  active: 0 | 1;
  sort_order: number;
  show_in_topbar: 0 | 1;
  label: string | null;
  custom_icon: string | null;
}

/**
 * Normalização de uma linha (C/admin.php:1080-1096): ordem com (int) e presa
 * em 0..9999; rótulo aparado, vazio vira nulo e o resto vai até 100
 * caracteres; ícone aparado e aceito só no padrão, senão nulo.
 */
export function normalizarModulo(e: z.output<typeof EntradaModulo>): ColunasModulo {
  const rotulo = trimPhp(e.rotulo);
  const icone = trimPhp(e.icone);
  const ordem = typeof e.ordem === 'number' ? Math.trunc(e.ordem) : inteiroPhp(e.ordem);
  return {
    active: e.ativo ? 1 : 0,
    sort_order: Math.max(LIMITES_MODULO.ordemMin, Math.min(LIMITES_MODULO.ordemMax, ordem)),
    show_in_topbar: e.noTopo ? 1 : 0,
    label: rotulo !== '' ? cortarCaracteres(rotulo, LIMITES_MODULO.rotulo) : null,
    custom_icon: icone !== '' && ICONE_PROPRIO.test(icone) ? icone : null,
  };
}
