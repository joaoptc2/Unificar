/**
 * Exportação do indicador — porte de indicators_export
 * (M/controllers/indicators.php:548-604; docs/porte-documentos-parte2.md,
 * DI67–DI69) com XI21 (JSON no contrato do app) e XI22 (fórmula no CSV
 * neutralizada nos campos de texto livre: observações e rótulos).
 */
import { Documentos } from '@unificar/shared';
import { linhaCsv } from '../csv';
import {
  vazioPhp,
  type IndicadorEncontrado,
  type LancamentoLido,
  type VariavelDoIndicador,
} from './consultas';

const D = Documentos;
const BOM = '\ufeff';

/**
 * XI22: um campo de texto livre que começa com '=', '+', '-', '@', tabulação
 * ou retorno vira texto no Excel (apóstrofo na frente). Só nos campos que a
 * pessoa digita: os números formatados pelo sistema ("-12,50") ficam como
 * estão.
 */
export function semFormula(texto: string): string {
  return /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto;
}

/** format_date() do módulo: dd/mm/aaaa de um 'AAAA-MM-DD'. */
function dataBr(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : d;
}

/**
 * O CSV (DI68): BOM, cabeçalho "Data", "Valor Calculado", uma coluna por
 * variável ("<rótulo> (<unidade>)" ou só o rótulo) e "Observações"; as
 * linhas na ordem recebida (data decrescente), o valor com as casas do
 * indicador, cada variável com 4 casas ou vazio.
 */
export function csvDoIndicador(
  indicador: Pick<IndicadorEncontrado, 'casas'>,
  variaveis: readonly VariavelDoIndicador[],
  lancamentos: readonly LancamentoLido[],
): string {
  const cabecalho = ['Data', 'Valor Calculado'];
  for (const v of variaveis)
    cabecalho.push(semFormula(v.rotulo + (vazioPhp(v.unidade) ? '' : ` (${v.unidade})`)));
  cabecalho.push('Observações');
  let saida = BOM + linhaCsv(cabecalho);
  for (const l of lancamentos) {
    const linha = [dataBr(l.data), D.formatarNumeroPhp(l.valor, indicador.casas)];
    for (const v of variaveis) {
      const x = Object.hasOwn(l.variaveis, v.codigo) ? l.variaveis[v.codigo] : undefined;
      linha.push(x === undefined ? '' : D.formatarNumeroPhp(x, 4));
    }
    linha.push(semFormula(l.observacoes ?? ''));
    saida += linhaCsv(linha);
  }
  return saida;
}
