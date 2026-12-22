/**
 * Importação CSV de lançamentos — porte de _import_csv
 * (M/controllers/indicators.php:1020-1111; docs/porte-documentos-parte2.md,
 * DI71–DI74) com XI13: tetos de bytes, de linhas e de tempo, o BOM tirado,
 * UTF-8 inválido lido como Windows-1252, parada quando a pessoa desiste, e
 * XI15 (o erro do banco não vai à tela). O arquivo (até 2 MB) é lido para a
 * memória e as linhas gravadas uma a uma, cada uma na sua transação, como no
 * PHP. Diferencial: test/diferencial/documentos-importacao.test.ts.
 */
import { Documentos, trimPhp } from '@unificar/shared';
import type { Db } from '@unificar/db';
import type { IndicadorEncontrado, VariavelDoIndicador } from './consultas';
import { vazioPhp } from './consultas';
import { cabeNaColuna, dataDeReferencia, gravarLancamento } from './lancamentos';

const D = Documentos;
const M = D.MENSAGENS_INDICADORES;

/**
 * CSV sem coluna de variável nem de valor — **padrão a confirmar pelo dono**
 * (docs/porte-documentos-parte2.md §5, item 9; PDI12):
 *  - false (padrão): como o PHP — cada linha entra com valor 0;
 *  - true: o arquivo é recusado ("Nenhuma coluna de variável nem de valor no
 *    cabeçalho.").
 */
export const RECUSAR_CSV_SEM_VALOR = false;
export const MENSAGEM_CSV_SEM_VALOR = 'Nenhuma coluna de variável nem de valor no cabeçalho.';

// ---------------------------------------------------------------------------
// fgetcsv($h, 0, ';', '"', '\\') do PHP 8 (ext/standard/file.c, php_fgetcsv)
// ---------------------------------------------------------------------------

/** isspace() do C (locale C): espaço, \t, \n, \v, \f, \r. */
const espacoC = (c: string) => c === ' ' || (c >= '\t' && c <= '\r');

/** php_fgetcsv_lookup_trailing_spaces: tira um "\r\n", "\n" ou "\r" do fim. */
function semFimDeLinha(t: string): string {
  if (t.endsWith('\r\n')) return t.slice(0, -2);
  if (t.endsWith('\n') || t.endsWith('\r')) return t.slice(0, -1);
  return t;
}

/**
 * Os registros de um CSV como o fgetcsv do PHP os lê, um por chamada: as
 * linhas (até "\n"), campos por ';', aspas '"' com '""' e o escape '\'
 * (que fica no texto e impede a aspa seguinte de fechar), aspas que
 * atravessam linhas, espaços antes da aspa ignorados, linha em branco =
 * [null]. Devolve null no fim do texto.
 */
export class LeitorCsvPhp {
  private pos = 0;
  constructor(private readonly texto: string) {}

  private linha(): string | null {
    if (this.pos >= this.texto.length) return null;
    const fim = this.texto.indexOf('\n', this.pos);
    const ate = fim === -1 ? this.texto.length : fim + 1;
    const l = this.texto.slice(this.pos, ate);
    this.pos = ate;
    return l;
  }

  proximo(): (string | null)[] | null {
    let buf = this.linha();
    if (buf === null) return null;
    let limite = semFimDeLinha(buf).length;
    let fimDeLinha = buf.slice(limite);
    const campos: (string | null)[] = [];
    let p = 0;
    let primeiro = true;
    for (;;) {
      // espaços antes de uma aspa são pulados
      if (p < limite) {
        let t = p;
        while (t < limite && buf[t] !== ';' && espacoC(buf[t]!)) t++;
        if (t < limite && buf[t] === '"') p = t;
      }
      if (primeiro && p === limite) {
        campos.push(null);
        return campos;
      }
      primeiro = false;
      if (p < limite && buf[p] === '"') {
        p++;
        let campo = '';
        let inicio = p;
        let estado = 0; // 0 normal, 1 depois do escape, 2 depois de uma aspa
        for (;;) {
          if (p >= limite) {
            if (estado === 2) {
              campo += buf.slice(inicio, p - 1);
              inicio = p;
              break;
            }
            // fim da linha dentro das aspas: junta a próxima linha
            campo += buf.slice(inicio, p) + fimDeLinha;
            const prox = this.linha();
            if (prox === null) {
              inicio = p;
              break;
            }
            buf = prox;
            limite = semFimDeLinha(buf).length;
            fimDeLinha = buf.slice(limite);
            p = 0;
            inicio = 0;
            estado = 0;
            continue;
          }
          const c = buf[p]!;
          if (estado === 1) {
            p++;
            estado = 0;
          } else if (estado === 2) {
            if (c !== '"') {
              campo += buf.slice(inicio, p - 1);
              inicio = p;
              break;
            }
            campo += buf.slice(inicio, p);
            p++;
            inicio = p;
            estado = 0;
          } else {
            if (c === '"') estado = 2;
            else if (c === '\\') estado = 1;
            p++;
          }
        }
        // o resto até o separador entra no campo
        let t = p;
        while (t < limite && buf[t] !== ';') t++;
        campo += buf.slice(inicio, t);
        campos.push(campo);
        if (t < limite) {
          p = t + 1;
          continue;
        }
        return campos;
      }
      let t = p;
      while (t < limite && buf[t] !== ';') t++;
      campos.push(buf.slice(p, t));
      if (t < limite) {
        p = t + 1;
        continue;
      }
      return campos;
    }
  }
}

// ---------------------------------------------------------------------------
// Codificação (XI13)
// ---------------------------------------------------------------------------

/** O texto do arquivo: UTF-8 (sem o BOM) ou, se não for UTF-8 válido, Windows-1252. */
export function textoDoArquivo(bytes: Uint8Array): string {
  let texto: string;
  try {
    texto = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    texto = new TextDecoder('windows-1252').decode(bytes);
  }
  return texto.startsWith('\ufeff') ? texto.slice(1) : texto;
}

/** O `==` do PHP 8 entre dois textos: os dois numéricos comparam como número. */
function igualSolto(a: string, b: string): boolean {
  if (D.numericoPhp(a) && D.numericoPhp(b)) return D.floatPhp(a) === D.floatPhp(b);
  return a === b;
}

/** array_search($agulha, $cabecalho) sem `strict`: a primeira posição, ou -1. */
function procurar(cabecalho: readonly string[], agulha: string): number {
  return cabecalho.findIndex((h) => igualSolto(h, agulha));
}

// ---------------------------------------------------------------------------
// Importação
// ---------------------------------------------------------------------------

export interface LimitesDaImportacao {
  linhas: number;
  tempoMs: number;
}

export type ResultadoDaImportacao =
  | { ok: false; erro: string; status: 413 | 422 }
  | {
      ok: true;
      importados: number;
      total: number;
      erros: string[];
      interrompida: 'tempo' | 'cancelada' | null;
    };

export interface ContextoDaImportacao {
  db: Db;
  indicador: Pick<IndicadorEncontrado, 'id' | 'formula'>;
  variaveis: readonly VariavelDoIndicador[];
  lancadoPor: number;
  limites: LimitesDaImportacao;
  /** A pessoa desistiu (conexão fechada): para na linha corrente. */
  cancelada: () => boolean;
  /** Relógio (os testes o fixam). */
  agora?: () => number;
}

/**
 * _import_csv (DI72–DI74): cabeçalho com `data`/`date`/`data_referencia`,
 * cada variável pela coluna do código ou do rótulo, `valor`/`value`,
 * `observacoes`/`observations` (em minúsculas e aparados); por linha, a
 * data (dd/mm/aaaa vira aaaa-mm-dd), as variáveis (F7), o valor (fórmula
 * com algum valor de variável; senão a coluna de valor; senão a soma) e o
 * upsert de DI63, cada linha na sua transação.
 */
export async function importarCsv(texto: string, c: ContextoDaImportacao): Promise<ResultadoDaImportacao> {
  const leitor = new LeitorCsvPhp(texto);
  const cab = leitor.proximo();
  if (cab === null) return { ok: false, erro: M.csvVazio, status: 422 };
  const cabecalho = cab.map((h) => trimPhp((h ?? '').toLowerCase()));

  let colData = procurar(cabecalho, 'data');
  if (colData < 0) colData = procurar(cabecalho, 'date');
  if (colData < 0) colData = procurar(cabecalho, 'data_referencia');
  if (colData < 0) return { ok: false, erro: M.csvSemData, status: 422 };

  const mapa: [string, number][] = [];
  for (const v of c.variaveis) {
    let idx = procurar(cabecalho, v.codigo.toLowerCase());
    if (idx < 0) idx = procurar(cabecalho, v.rotulo.toLowerCase());
    if (idx >= 0) mapa.push([v.codigo, idx]);
  }
  let colValor = procurar(cabecalho, 'valor');
  if (colValor < 0) colValor = procurar(cabecalho, 'value');
  let colObs = procurar(cabecalho, 'observacoes');
  if (colObs < 0) colObs = procurar(cabecalho, 'observations');

  if (RECUSAR_CSV_SEM_VALOR && mapa.length === 0 && colValor < 0) {
    return { ok: false, erro: MENSAGEM_CSV_SEM_VALOR, status: 422 };
  }

  // Teto de linhas antes de gravar qualquer uma (XI13).
  const registros: (string | null)[][] = [];
  for (let r = leitor.proximo(); r !== null; r = leitor.proximo()) {
    registros.push(r);
    if (registros.length > c.limites.linhas) return { ok: false, erro: M.csvLinhasDemais, status: 413 };
  }

  const agora = c.agora ?? (() => Date.now());
  const inicio = agora();
  const erros: string[] = [];
  let importados = 0;
  let linha = 1;
  let interrompida: 'tempo' | 'cancelada' | null = null;
  const celula = (r: (string | null)[], idx: number) => r[idx] ?? '';

  for (const r of registros) {
    if (c.cancelada()) {
      interrompida = 'cancelada';
      break;
    }
    if (agora() - inicio > c.limites.tempoMs) {
      interrompida = 'tempo';
      break;
    }
    linha++;
    let data = trimPhp(celula(r, colData));
    const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(data);
    if (dmy) data = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    const dataOk = dataDeReferencia(data);
    if (!dataOk) {
      erros.push(M.linhaDataInvalida(linha));
      continue;
    }
    const valores: Record<string, number> = Object.create(null) as Record<string, number>;
    let pulou = false;
    for (const [codigo, idx] of mapa) {
      const bruto = celula(r, idx);
      const n = D.lerNumero(bruto);
      if (n.valor === null) {
        erros.push(
          n.ambiguo
            ? M.linhaVariavelComMilhar(linha, codigo, trimPhp(bruto))
            : M.linhaVariavelInvalida(linha, codigo),
        );
        pulou = true;
        break;
      }
      valores[codigo] = n.valor;
    }
    if (pulou) continue;

    let valor: number | null = null;
    const comValores = Object.keys(valores).length > 0;
    if (!vazioPhp(c.indicador.formula) && comValores) {
      try {
        valor = D.avaliarFormula(c.indicador.formula, valores);
      } catch (e) {
        if (!(e instanceof D.ErroFormula)) throw e;
        erros.push(M.linhaErroFormula(linha, e.message));
        continue;
      }
    } else if (colValor >= 0) {
      const bruto = celula(r, colValor);
      const n = D.lerNumero(bruto);
      valor = n.valor;
      if (valor === null && n.ambiguo) {
        erros.push(M.linhaValorComMilhar(linha, trimPhp(bruto)));
        continue;
      }
    } else {
      // array_sum: zero sem nenhuma coluna de variável (PDI12, §5 item 9)
      let s = 0;
      for (const [codigo] of mapa) s += valores[codigo]!;
      valor = s;
    }
    if (valor === null) {
      erros.push(M.linhaSemValor(linha));
      continue;
    }
    const obs = colObs >= 0 ? trimPhp(celula(r, colObs)) : '';
    if (!cabeNaColuna(valor, valores)) {
      erros.push(M.linhaErroGravar(linha));
      continue;
    }
    try {
      await c.db.transaction((tx) =>
        gravarLancamento(tx, c.indicador.id, dataOk, valor, obs, c.lancadoPor, valores),
      );
      importados++;
    } catch {
      // XI15: o texto do banco não vai à tela.
      erros.push(M.linhaErroGravar(linha));
    }
  }
  return { ok: true, importados, total: registros.length, erros, interrompida };
}
