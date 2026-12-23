/**
 * Indicadores do relatório (enf_indicadores, lib.php:508-526; EF23, EF75):
 * o mês (pela data da cirurgia, regra ANVISA) e o acumulado, contados numa
 * passada só pelas cirurgias em lotes de 1 000, com as colunas mínimas
 * (XE7). O PHP lia `SELECT *` do mês e de todas as cirurgias a cada abertura.
 */
import type { Db } from '@unificar/db';
import { percorrerParaRelatorio } from './consultas';
import { fecharContagem, novaContagem, periodoDoMes, somarNaContagem, type Contagem } from './regras';

export interface Indicadores {
  mes: number;
  ano: number;
  periodo: { inicio: string; fim: string };
  doMes: Contagem;
  acumulado: Contagem;
}

/** Lança MesInvalido com mês fora de 1–12 (XE11): a rota corrige antes, como a tela. */
export async function indicadores(
  db: Db,
  mes: number,
  ano: number,
  hoje: string,
  encerram: readonly string[],
): Promise<Indicadores> {
  const periodo = periodoDoMes(mes, ano);
  const doMes = novaContagem();
  const acumulado = novaContagem();
  await percorrerParaRelatorio(db, encerram, (c, t) => {
    somarNaContagem(acumulado, c, t.regras, hoje, encerram, t.total);
    // BETWEEN do PHP sobre a coluna DATE; '0000-00-00' fica fora, como no banco.
    if (c.dataCirurgia >= periodo.inicio && c.dataCirurgia <= periodo.fim) {
      somarNaContagem(doMes, c, t.regras, hoje, encerram, t.total);
    }
  });
  return { mes, ano, periodo, doMes: fecharContagem(doMes), acumulado: fecharContagem(acumulado) };
}
