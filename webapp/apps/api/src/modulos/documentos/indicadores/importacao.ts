/**
 * Importação CSV de lançamentos — porte de _import_csv
 * (M/controllers/indicators.php:1020-1111; docs/porte-documentos-parte2.md,
 * DI71–DI74) com XI13: tetos de bytes, de linhas e de tempo, o BOM tirado,
 * UTF-8 inválido lido como Windows-1252, parada quando a pessoa desiste, e
 * XI15 (o erro do banco não vai à tela). O arquivo (até 2 MB) é lido para a
 * memória e as linhas gravadas uma a uma, cada uma na sua transação, como no
 * PHP. Revisão 1: teto de colunas por linha e o cabeçalho indexado uma vez
 * (seg1-01 — um cabeçalho de 2 milhões de colunas prendia o processo por
 * mais de um minuto), as variáveis lidas uma vez e os valores de cada linha
 * num INSERT só (carga1-06), as datas que o PHP grava certas (fid1-03).
 * Correção das correções: o mapa das variáveis conferido a cada linha
 * (carga1-06), o escopo relido sem o memo do pedido (seg2-02) e o ano de 2
 * ou 3 dígitos com hífen e a hora com 1 dígito (fid1-03).
 * Diferencial: test/diferencial/documentos-importacao.test.ts.
 */
import { Documentos, trimPhp } from '@unificar/shared';
import type { Db } from '@unificar/db';
import type { IndicadorEncontrado, VariavelDoIndicador } from './consultas';
import { vazioPhp } from './consultas';
import { diaValido } from '../../../nucleo/datas';
import { assinaturaDasVariaveis, cabeNaColuna, gravarLancamento, mapaDasVariaveis } from './lancamentos';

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
/** Um registro passou do teto de colunas (seg1-01): o arquivo é recusado antes de gravar. */
export class CsvColunasDemais extends Error {
  constructor() {
    super('colunas demais');
    this.name = 'CsvColunasDemais';
  }
}

export class LeitorCsvPhp {
  private pos = 0;
  /** `maxCampos`: acima disso o registro lança CsvColunasDemais (sem montar o resto). */
  constructor(
    private readonly texto: string,
    private readonly maxCampos = Number.POSITIVE_INFINITY,
  ) {}

  private guardar(campos: (string | null)[], campo: string | null): void {
    if (campos.length >= this.maxCampos) throw new CsvColunasDemais();
    campos.push(campo);
  }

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
        this.guardar(campos, campo);
        if (t < limite) {
          p = t + 1;
          continue;
        }
        return campos;
      }
      let t = p;
      while (t < limite && buf[t] !== ';') t++;
      this.guardar(campos, buf.slice(p, t));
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

/**
 * A chave do `==` do PHP 8 entre dois textos: os dois numéricos comparam como
 * número (o float canônico), os demais como texto. Dois textos são `==` se e
 * só se têm a mesma chave (um numérico e um não numérico nunca são iguais).
 */
function chaveSolta(t: string): string {
  return D.numericoPhp(t) ? `n:${String(D.floatPhp(t))}` : `t:${t}`;
}

/**
 * O cabeçalho indexado UMA vez (seg1-01): a primeira posição de cada chave.
 * `procurar` é o array_search($agulha, $cabecalho) sem `strict` do PHP, em
 * O(1) por agulha — antes, cada agulha (data, código e rótulo de cada
 * variável, valor, observações) percorria o cabeçalho inteiro.
 */
export function indiceDoCabecalho(cabecalho: readonly string[]): (agulha: string) => number {
  const primeira = new Map<string, number>();
  cabecalho.forEach((h, k) => {
    const chave = chaveSolta(h);
    if (!primeira.has(chave)) primeira.set(chave, k);
  });
  return (agulha) => primeira.get(chaveSolta(agulha)) ?? -1;
}

/**
 * A data de uma linha do CSV (fid1-03): `dd/mm/aaaa` (a conversão do PHP) e,
 * do ano para o dia, `AAAA-M-D` ou `AAAA/M/D` (dia e mês com 1 ou 2
 * dígitos) e `AAAAMMDD` — as formas que o strtotime aceita e o MariaDB grava
 * na data pretendida. Correção das correções (fid1-03): também o ano de 2 ou
 * 3 dígitos com hífen — `AA-M-D` com a regra de século do strtotime e do
 * MariaDB (00–69 → 2000–2069, 70–99 → 1970–1999) e `AAA-M-D` como o ano que
 * é (0126) — e a hora depois de espaços ou de `T`, com 1 ou 2 dígitos em cada
 * parte (`1:2`, `7:5:9`, `T7`), ignorada. Fora disso, "data inválida": as
 * formas em que o PHP valida uma data e grava outra — ano de 2 dígitos com
 * barra ou ponto (o strtotime lê `12/01/05` como 01/12/2005 e `26.01.06`
 * como 26/01/2006; o MariaDB grava 2012-01-05 e 2026-01-06), ano de 1
 * dígito (`6-01-08`: 2006 na validação, 0006 no banco), mês ou dia zero
 * (PDI23) — e o resto do texto livre do strtotime, que o MariaDB recusa
 * ("tomorrow", "05-01-2026", "2026-02-30"). Sempre com dia de calendário real
 * e ano ≥ 1 (XI8).
 */
export function dataDaImportacao(texto: string): string | null {
  const t = trimPhp(texto);
  const dois = (n: string) => n.padStart(2, '0');
  let iso: string | null = null;
  const dmy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
  if (dmy) iso = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  // O ano de 2 ou 3 dígitos só com hífen (com barra o strtotime lê outra data ou recusa).
  const amd =
    /^(\d{4}|\d{2,3}(?=-))([-/])(\d{1,2})\2(\d{1,2})(?:(?: +|T)(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.\d+)?)?|T(\d{1,2}))?$/.exec(
      t,
    );
  if (!iso && amd) {
    const [h, m, sg] = [amd[5] ?? amd[8], amd[6], amd[7]].map((x) => (x === undefined ? 0 : Number(x)));
    if (h! > 23 || m! > 59 || sg! > 59) return null;
    iso = `${anoComSeculo(amd[1]!)}-${dois(amd[3]!)}-${dois(amd[4]!)}`;
  }
  const compacta = /^(\d{4})(\d{2})(\d{2})$/.exec(t);
  if (!iso && compacta) iso = `${compacta[1]}-${compacta[2]}-${compacta[3]}`;
  return iso !== null && diaValido(iso) ? iso : null;
}

/**
 * O ano com 4 dígitos: o de 3 como é (126 → 0126) e o de 2 com a regra de
 * século do MariaDB e do strtotime (00–69 → 20xx, 70–99 → 19xx).
 */
function anoComSeculo(ano: string): string {
  if (ano.length === 4) return ano;
  if (ano.length === 3) return `0${ano}`;
  return `${Number(ano) <= 69 ? '20' : '19'}${ano}`;
}

// ---------------------------------------------------------------------------
// Importação
// ---------------------------------------------------------------------------

export interface LimitesDaImportacao {
  linhas: number;
  tempoMs: number;
  /** Colunas por linha (seg1-01); padrão: TETOS_INDICADORES.colunasNaImportacao. */
  colunas?: number;
}

export type ResultadoDaImportacao =
  | { ok: false; erro: string; status: 413 | 422 }
  | {
      ok: true;
      importados: number;
      total: number;
      erros: string[];
      interrompida: 'tempo' | 'cancelada' | 'indicador' | null;
    };

export interface ContextoDaImportacao {
  db: Db;
  indicador: Pick<IndicadorEncontrado, 'id' | 'formula'>;
  variaveis: readonly VariavelDoIndicador[];
  lancadoPor: number;
  limites: LimitesDaImportacao;
  /** A pessoa desistiu (conexão fechada): para na linha corrente. */
  cancelada: () => boolean;
  /**
   * XI20 também na importação (seg2-02 da revisão 2): dentro da transação de
   * cada linha, trava o indicador (FOR UPDATE) e relê a remoção e o escopo de
   * quem importa. false = sumiu ou saiu do escopo: a importação para ali
   * ('indicador'), com as linhas anteriores gravadas. Sem ela, não confere
   * (os testes de unidade da leitura).
   */
  conferirIndicador?: (tx: Db) => Promise<boolean>;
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
  const agora = c.agora ?? (() => Date.now());
  // O teto de tempo conta desde o começo: o cabeçalho e a leitura dos
  // registros também entram (seg1-01).
  const inicio = agora();
  const maxColunas = c.limites.colunas ?? D.TETOS_INDICADORES.colunasNaImportacao;
  const leitor = new LeitorCsvPhp(texto, maxColunas);
  let linhaLida = 1;
  const proximo = (): (string | null)[] | null => {
    try {
      return leitor.proximo();
    } catch (e) {
      if (e instanceof CsvColunasDemais) throw new ColunasDemaisNaLinha(linhaLida);
      throw e;
    }
  };
  try {
    return await importarRegistros(proximo, () => linhaLida++, inicio, agora, c);
  } catch (e) {
    if (e instanceof ColunasDemaisNaLinha) {
      return { ok: false, erro: M.csvColunasDemais(e.linha, maxColunas), status: 422 };
    }
    throw e;
  }
}

class ColunasDemaisNaLinha extends Error {
  constructor(readonly linha: number) {
    super('colunas demais');
  }
}

async function importarRegistros(
  proximo: () => (string | null)[] | null,
  avancar: () => void,
  inicio: number,
  agora: () => number,
  c: ContextoDaImportacao,
): Promise<ResultadoDaImportacao> {
  const cab = proximo();
  if (cab === null) return { ok: false, erro: M.csvVazio, status: 422 };
  avancar();
  const cabecalho = cab.map((h) => trimPhp((h ?? '').toLowerCase()));
  const procurar = indiceDoCabecalho(cabecalho);

  let colData = procurar('data');
  if (colData < 0) colData = procurar('date');
  if (colData < 0) colData = procurar('data_referencia');
  if (colData < 0) return { ok: false, erro: M.csvSemData, status: 422 };

  const mapa: [string, number][] = [];
  for (const v of c.variaveis) {
    let idx = procurar(v.codigo.toLowerCase());
    if (idx < 0) idx = procurar(v.rotulo.toLowerCase());
    if (idx >= 0) mapa.push([v.codigo, idx]);
  }
  let colValor = procurar('valor');
  if (colValor < 0) colValor = procurar('value');
  let colObs = procurar('observacoes');
  if (colObs < 0) colObs = procurar('observations');

  if (RECUSAR_CSV_SEM_VALOR && mapa.length === 0 && colValor < 0) {
    return { ok: false, erro: MENSAGEM_CSV_SEM_VALOR, status: 422 };
  }

  // Teto de linhas (XI13) e de colunas (seg1-01) antes de gravar qualquer uma.
  const registros: (string | null)[][] = [];
  for (let r = proximo(); r !== null; r = proximo()) {
    avancar();
    registros.push(r);
    if (registros.length > c.limites.linhas) return { ok: false, erro: M.csvLinhasDemais, status: 413 };
    if (agora() - inicio > c.limites.tempoMs) {
      return { ok: true, importados: 0, total: registros.length, erros: [], interrompida: 'tempo' };
    }
  }

  // O mapa código → id das variáveis (carga1-06) não é relido a cada linha:
  // a linha confere a assinatura das variáveis depois da trava do indicador e
  // só relê o mapa quando ela muda (correção das correções). Antes, o mapa
  // era o do começo: se outra pessoa tirava uma variável no meio, cada linha
  // seguinte batia na chave estrangeira com o id velho ("erro ao gravar");
  // agora grava sem o valor da variável que saiu, como o PHP (que relê o
  // mapa em cada indicator_data_upsert).
  let idDasVariaveis: ReadonlyMap<string, number> = new Map(c.variaveis.map((v) => [v.codigo, v.id]));
  let assinaturaVista: string | null = null;
  const erros: string[] = [];
  let importados = 0;
  let linha = 1;
  let interrompida: 'tempo' | 'cancelada' | 'indicador' | null = null;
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
    const dataOk = dataDaImportacao(celula(r, colData));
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
    if (D.bytesUtf8(obs) > D.LIMITES_INDICADOR.textoBytes) {
      erros.push(M.linhaObservacaoLonga(linha, D.LIMITES_INDICADOR.textoBytes));
      continue;
    }
    let gravou: boolean;
    try {
      gravou = await c.db.transaction(async (tx) => {
        if (c.conferirIndicador && !(await c.conferirIndicador(tx))) return false;
        if (comValores) {
          // Depois da trava: a edição que mexe nas variáveis trava o
          // indicador antes, então ou já terminou ou espera esta linha.
          const assinatura = await assinaturaDasVariaveis(tx, c.indicador.id);
          if (assinatura !== assinaturaVista) {
            idDasVariaveis = await mapaDasVariaveis(tx, c.indicador.id);
            assinaturaVista = assinatura;
          }
        }
        await gravarLancamento(tx, c.indicador.id, dataOk, valor, obs, c.lancadoPor, valores, idDasVariaveis);
        return true;
      });
    } catch {
      // XI15: o texto do banco não vai à tela.
      erros.push(M.linhaErroGravar(linha));
      continue;
    }
    if (!gravou) {
      interrompida = 'indicador';
      break;
    }
    importados++;
  }
  return { ok: true, importados, total: registros.length, erros, interrompida };
}
