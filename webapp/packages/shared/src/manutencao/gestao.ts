/**
 * Peças comuns da parte (b) da Manutenção (docs/porte-manutencao.md §18):
 * o JSON dos itens e locais gravado como o PHP grava, as linhas de um campo
 * de texto e os parâmetros de caminho.
 */
import { z } from 'zod';
import { trimPhp } from '../login';
import { LIMITES_GESTAO_MANUTENCAO } from './catalogo';
import { IdRegistro, MensagemResposta } from './comum';

/** `:id` do equipamento (histórico de calibrações, MA233). */
export const ParamEquipamento = z.object({ id: z.coerce.number().int().positive() });
export type ParamEquipamento = z.infer<typeof ParamEquipamento>;

/**
 * Uma linha por item (MA247, MA254: `preg_split('/\r?\n/')`, `trim` do PHP,
 * vazias fora). Um `\r` sozinho não separa, como no PHP.
 */
export function linhasDoTexto(texto: string): string[] {
  return trimPhp(texto)
    .split(/\r?\n/)
    .map((l) => trimPhp(l))
    .filter((l) => l !== '');
}

/**
 * `json_encode($valor, JSON_UNESCAPED_UNICODE)` do PHP para listas de textos
 * e números (os itens do checklist, os locais da rota, as marcações): o
 * `JSON.stringify` mais o que o PHP escapa e o JS não — a barra (`\/`) e os
 * separadores de linha U+2028 e U+2029 (o PHP só os deixa crus com
 * JSON_UNESCAPED_LINE_TERMINATORS). Assim o texto gravado pelo app é o
 * mesmo que o PHP gravaria.
 */
export function jsonComoPhp(valor: unknown): string {
  return JSON.stringify(valor)
    .replace(/\//g, '\\/')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Lista de textos guardada como JSON (itens, locais); o que não for lista de textos vira lista vazia, como o `?: []` do PHP. */
export function lerListaDeTextos(json: string | null): string[] {
  if (json === null || json === '') return [];
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : String(x))) : [];
  } catch {
    return [];
  }
}

/** Campo de itens/locais: texto livre, uma linha cada (a barreira de abuso no número de linhas). */
export const TextoDeLinhas = z
  .string()
  .max(LIMITES_GESTAO_MANUTENCAO.itensMax * 1000)
  .optional()
  .transform((v) => linhasDoTexto(v ?? ''))
  .refine((l) => l.length <= LIMITES_GESTAO_MANUTENCAO.itensMax, { message: 'Itens demais.' });

/**
 * Resposta das gravações da parte (b): a mensagem do PHP, o id gravado (quando
 * há) e, nas execuções de limpeza e de inspeção, os avisos do que não foi
 * gravado junto (a foto ou a assinatura recusadas, XM119).
 */
export const GravacaoGestaoResposta = MensagemResposta.extend({
  id: IdRegistro.optional(),
  avisos: z.array(z.string()).default([]),
});
export type GravacaoGestaoResposta = z.infer<typeof GravacaoGestaoResposta>;
