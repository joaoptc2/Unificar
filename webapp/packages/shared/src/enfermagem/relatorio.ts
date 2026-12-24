/**
 * Relatório de indicadores (EF23, EF75-EF77, relatorio.php). As chaves da
 * contagem são as do PHP (enf_contar): o golden de enfermagem compara sem
 * tradução.
 */
import { z } from 'zod';
import { CHAVES_CONTAGEM, CHAVES_PERCENTUAL, type ChaveContagem, type ChavePercentual } from './catalogo';
import { DataIso } from './comum';

/**
 * Mês e ano como texto, lidos como a tela do PHP (EF75): (int), mês fora de
 * 1-12 ou ano fora de 2000 a AAAA+1 viram os atuais. Nunca 422 por isso.
 */
export const ConsultaRelatorio = z.object({
  mes: z.string().max(16).optional(),
  ano: z.string().max(16).optional(),
});
export type ConsultaRelatorio = z.infer<typeof ConsultaRelatorio>;

const formaContagem = Object.fromEntries([
  ...CHAVES_CONTAGEM.map((k) => [k, z.number().int().nonnegative()] as const),
  ...CHAVES_PERCENTUAL.map((k) => [k, z.number().nonnegative()] as const),
]) as Record<ChaveContagem, z.ZodNumber> & Record<ChavePercentual, z.ZodNumber>;

/** Os contadores de enf_contar (lib.php:531-616) e os três percentuais (0 a 1). */
export const ContagemIndicadores = z.object(formaContagem);
export type ContagemIndicadores = z.infer<typeof ContagemIndicadores>;

export const RelatorioResposta = z.object({
  mes: z.number().int().min(1).max(12),
  ano: z.number().int(),
  /** 1º e último dia do mês (pela data da cirurgia). */
  periodo: z.object({ inicio: DataIso, fim: DataIso }),
  doMes: ContagemIndicadores,
  /** Todas as cirurgias cadastradas. */
  acumulado: ContagemIndicadores,
  /** "Encerrado (...)" montado de enf.resultados_encerram (EF8). */
  rotuloEncerrado: z.string(),
  /** Itens de enf.resultados_encerram que não valem (o aviso de EF77). */
  ignorados: z.array(z.string()),
});
export type RelatorioResposta = z.infer<typeof RelatorioResposta>;
