/**
 * Exportação do indicador — porte de indicators_export
 * (M/controllers/indicators.php:548-604; docs/porte-documentos-parte2.md,
 * DI67–DI69) com XI21 (JSON no contrato do app) e XI22 (fórmula no CSV
 * neutralizada nos campos de texto livre: observações e rótulos).
 *
 * Revisão 1 (carga1-01, seg1-02): o CSV e o JSON saem EM FLUXO — os
 * lançamentos são lidos em lotes (lancamentosEmLotes) e cada lote vira
 * texto e vai para a resposta antes de o próximo ser lido; nada de montar o
 * arquivo inteiro na memória (com 200 variáveis ou observações de 64 KB,
 * duas exportações ao mesmo tempo derrubavam o processo). O tamanho é
 * estimado antes (tamanhoDaExportacao) contra DOCUMENTOS_EXPORTACAO_MAX_BYTES.
 */
import { Documentos } from '@unificar/shared';
import { linhaCsv, semFormula } from '../csv';
import {
  vazioPhp,
  type IndicadorEncontrado,
  type LancamentoExportado,
  type VariavelDoIndicador,
} from './consultas';

const D = Documentos;
const BOM = '\ufeff';

export { semFormula };

/** format_date() do módulo: dd/mm/aaaa de um 'AAAA-MM-DD'. */
function dataBr(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : d;
}

/**
 * Bytes estimados da exportação (o maior dos dois formatos, o JSON): as
 * observações no pior caso do escape — cada aspa e cada barra invertida
 * viram 2 bytes no JSON, e a aspa dobra no CSV (carga2-03: contadas como
 * estão, observações cheias de aspas passavam pela estimativa e a resposta
 * chegava a quase o dobro do teto) —, ~32 bytes por valor de variável e ~160
 * por lançamento. Serve para recusar antes de começar (carga1-01); o que a
 * conta não cobre (caracteres de controle, que o JSON escreve com 6 bytes,
 * ou nomes longos) é contido por comTetoDeBytes durante a saída.
 */
export function bytesEstimados(t: {
  lancamentos: number;
  bytesObservacoes: number;
  valores: number;
}): number {
  return t.bytesObservacoes * 2 + t.valores * 32 + t.lancamentos * 160;
}

/** A exportação passou do teto de bytes no meio da saída (carga2-03). */
export class ExportacaoAcimaDoTeto extends Error {
  constructor(readonly teto: number) {
    super(`exportação acima de ${teto} bytes`);
    this.name = 'ExportacaoAcimaDoTeto';
  }
}

/**
 * Conta os bytes UTF-8 dos pedaços da exportação e lança
 * ExportacaoAcimaDoTeto antes do pedaço que passaria do teto: a resposta é
 * cortada e nunca vai além de DOCUMENTOS_EXPORTACAO_MAX_BYTES (carga2-03).
 */
export async function* comTetoDeBytes(partes: AsyncIterable<string>, teto: number): AsyncGenerator<string> {
  let escritos = 0;
  for await (const p of partes) {
    escritos += Buffer.byteLength(p, 'utf8');
    if (escritos > teto) throw new ExportacaoAcimaDoTeto(teto);
    yield p;
  }
}

/** O cabeçalho do CSV (DI68): BOM, "Data", "Valor Calculado", uma coluna por variável e "Observações". */
export function cabecalhoCsv(variaveis: readonly VariavelDoIndicador[]): string {
  const cabecalho = ['Data', 'Valor Calculado'];
  for (const v of variaveis)
    cabecalho.push(semFormula(v.rotulo + (vazioPhp(v.unidade) ? '' : ` (${v.unidade})`)));
  cabecalho.push('Observações');
  return BOM + linhaCsv(cabecalho);
}

/**
 * As linhas do CSV de um lote (DI68), na ordem recebida (data decrescente):
 * o valor com as casas do indicador, cada variável com 4 casas ou vazio.
 */
export function linhasCsv(
  indicador: Pick<IndicadorEncontrado, 'casas'>,
  variaveis: readonly VariavelDoIndicador[],
  lancamentos: readonly LancamentoExportado[],
): string {
  let saida = '';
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

/** O CSV inteiro de uma vez (testes e lotes pequenos): o mesmo texto do fluxo. */
export function csvDoIndicador(
  indicador: Pick<IndicadorEncontrado, 'casas'>,
  variaveis: readonly VariavelDoIndicador[],
  lancamentos: readonly LancamentoExportado[],
): string {
  return cabecalhoCsv(variaveis) + linhasCsv(indicador, variaveis, lancamentos);
}

/** O CSV em fluxo: o cabeçalho e um pedaço de texto por lote. */
export async function* csvEmFluxo(
  indicador: Pick<IndicadorEncontrado, 'casas'>,
  variaveis: readonly VariavelDoIndicador[],
  lotes: AsyncIterable<LancamentoExportado[]>,
): AsyncGenerator<string> {
  yield cabecalhoCsv(variaveis);
  for await (const lote of lotes) yield linhasCsv(indicador, variaveis, lote);
}

type JsonExportacao = Documentos.ExportacaoIndicadorJson;

/** Um lançamento no formato do contrato ExportacaoIndicadorJson (as chaves na ordem do contrato). */
function lancamentoJson(l: LancamentoExportado): JsonExportacao['lancamentos'][number] {
  return {
    id: l.id,
    data: l.data,
    valor: l.valor,
    porNome: l.porNome,
    variaveis: { ...l.variaveis },
    observacoes: l.observacoes,
    criadoEm: l.criadoEm,
  };
}

/**
 * O JSON (DI69, XI21) em fluxo, no contrato ExportacaoIndicadorJson: o
 * indicador e as variáveis, os lançamentos um lote por vez e a análise no
 * fim. O texto é o mesmo de JSON.stringify(corpo) do objeto inteiro (o teste
 * confere com o parse do contrato).
 */
export async function* jsonEmFluxo(
  cabeca: Pick<JsonExportacao, 'indicador' | 'variaveis'>,
  lotes: AsyncIterable<LancamentoExportado[]>,
  analise: () => JsonExportacao['analise'],
): AsyncGenerator<string> {
  yield `{"indicador":${JSON.stringify(cabeca.indicador)},"variaveis":${JSON.stringify(cabeca.variaveis)},"lancamentos":[`;
  let primeiro = true;
  for await (const lote of lotes) {
    let pedaco = '';
    for (const l of lote) {
      pedaco += (primeiro ? '' : ',') + JSON.stringify(lancamentoJson(l));
      primeiro = false;
    }
    yield pedaco;
  }
  yield `],"analise":${JSON.stringify(analise())}}`;
}
