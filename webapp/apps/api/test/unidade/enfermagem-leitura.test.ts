/**
 * Leituras puras da Busca Fonada (docs/porte-enfermagem.md, "Revisão,
 * rodada 1"):
 *  - seg1-01/carga1-01: a leitura do CSV é linear — uma aspa solta por linha
 *    (`x",,"` ou `a"b,"c`) fazia cada registro reler o resto do arquivo
 *    (O(n²) de CPU síncrona no único processo do Node: 14 000 linhas de 6
 *    bytes travavam todos os módulos ~13 s antes de o teto recusar);
 *  - fid1-02: BOM UTF-8 seguido de texto Windows-1252 — o PHP descarta o
 *    "ï»¿" do primeiro cabeçalho; o app perdia a coluna da data;
 *  - carga1-06: as sugestões de médicos são lineares na junção (o includes
 *    por nome era O(ativos × usados)) e dão a mesma lista.
 * A semântica da leitura (a mesma do PHP, mais o XE9) é conferida pelos
 * diferenciais contra o PHP vivo (enfermagem-fluxos.test.ts) e pela
 * integração (enfermagem-rotas.test.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  lerPlanilha,
  lerRegistro,
  normalizarCabecalho,
  terminaComAspaAberta,
  textoDoArquivo,
} from '../../src/modulos/enfermagem/importacao';
import { comparacaoNaturalSemCaixa, sugestoesDeMedicos } from '../../src/modulos/enfermagem/regras';

const HOJE = '2026-12-23';

/** Tempo de `fn` em ms (o menor de 3, para a máquina compartilhada não decidir sozinha). */
function tempo(fn: () => unknown): number {
  let melhor = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 3; i++) {
    const a = performance.now();
    fn();
    melhor = Math.min(melhor, performance.now() - a);
  }
  return melhor;
}

describe('seg1-01 / carga1-01: leitura do CSV em tempo linear', () => {
  it('20 000 linhas com aspa solta (x",,") e (a"b,"c): lidas em menos de 1 s, com o resultado de linha única', () => {
    for (const linha of ['x",,"', 'a"b,"c']) {
      const texto = `DATA,MEDICO,PACIENTE\n${`${linha}\n`.repeat(20_000)}`;
      let r: ReturnType<typeof lerPlanilha> | undefined;
      const ms = tempo(() => {
        r = lerPlanilha(texto, HOJE);
      });
      expect(ms, linha).toBeLessThan(1000);
      // A aspa aberta não fecha até o fim do arquivo: cada linha vale sozinha, como no PHP.
      expect(r!.registros, linha).toBe(20_000);
      expect(r!.validas, linha).toEqual([]);
    }
  });

  it('o tempo cresce como o arquivo: o dobro de linhas custa bem menos que o quádruplo', () => {
    const ler = (n: number) => tempo(() => lerPlanilha(`DATA,MEDICO\n${'x",,"\n'.repeat(n)}`, HOJE));
    const t1 = ler(10_000);
    const t2 = ler(40_000);
    // Quadrático daria 16×; linear, ~4×. Folga para a máquina carregada.
    expect(t2).toBeLessThan(Math.max(t1, 1) * 10);
  });

  it('com teto, para no primeiro registro acima dele (o arquivo inteiro não é lido)', () => {
    const texto = `DATA;MEDICO;PACIENTE;PROCEDIMENTO\n${'2026-12-01;D;P;X\n'.repeat(50_000)}`;
    const r = lerPlanilha(texto, HOJE, 10_000);
    expect(r.registros).toBe(10_001);
    expect(r.validas).toHaveLength(10_000);
  });

  it('o campo entre aspas com quebra de linha continua valendo (XE9), também quando fecha linhas depois', () => {
    const r = lerPlanilha(
      'DATA;MEDICO;PACIENTE;PROCEDIMENTO\n2026-12-01;D;"P UM\nSEGUNDA\nTERCEIRA";X\n2026-12-02;D;P DOIS;X\n',
      HOJE,
    );
    expect(r.validas.map((v) => [v.linha, v.paciente])).toEqual([
      [2, 'P UM\nSEGUNDA\nTERCEIRA'],
      [5, 'P DOIS'],
    ]);
  });

  it('terminaComAspaAberta diz o mesmo que lerRegistro sobre atravessar a quebra', () => {
    const casos = ['a,b', '"a,b', 'a,"b', '"a"",b', 'x",,"', 'a"b,"c', '"', '""', ' "a', 'a,', '"a"x,"'];
    for (const l of casos) {
      for (const delim of [',', ';']) {
        const sozinha = lerRegistro([l, 'fim"'], 0, delim, true);
        const atravessou = sozinha !== null && sozinha.proxima === 2;
        expect(terminaComAspaAberta(l, delim, false), `${l} ${delim}`).toBe(atravessou);
      }
    }
  });
});

describe('fid1-02: BOM UTF-8 com o resto em Windows-1252', () => {
  it('o BOM sai antes de decidir a codificação: o cabeçalho é reconhecido e o nome acentuado decodificado', () => {
    const bytes = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from(
        'DATA DA CIRURGIA,MEDICO,PACIENTE,PROCEDIMENTO\r\n2026-12-01,DR X,JOS\xc9,ABDOMINOPLASTIA',
        'latin1',
      ),
    ]);
    const texto = textoDoArquivo(bytes);
    expect(texto.startsWith('DATA DA CIRURGIA')).toBe(true);
    const r = lerPlanilha(texto, HOJE);
    expect(r.validas.map((v) => [v.data, v.paciente])).toEqual([['2026-12-01', 'JOSÉ']]);
  });

  it('o BOM lido como Windows-1252 ("ï»¿", arquivo salvo em UTF-8 depois de aberto como Latin-1) sai do cabeçalho como no $norm do PHP', () => {
    expect(normalizarCabecalho('\u00EF\u00BB\u00BFDATA DA CIRURGIA')).toBe('datadacirurgia');
    expect(normalizarCabecalho('DATA DA CIRURGIA')).toBe('datadacirurgia');
    // Só no começo: no meio, o "ï" segue o NFD de XE9.
    expect(normalizarCabecalho('MÉDICO')).toBe('medico');
  });

  it('com BOM e UTF-8 válido, nada muda', () => {
    const bytes = Buffer.from('\uFEFFDATA,PACIENTE\n2026-12-01,JOSÉ', 'utf8');
    expect(textoDoArquivo(bytes)).toBe('DATA,PACIENTE\n2026-12-01,JOSÉ');
  });
});

describe('carga1-06: sugestões de médicos', () => {
  /** O algoritmo de antes (includes por nome), para conferir que a saída não mudou. */
  function referencia(ativos: readonly string[], usados: readonly string[]): string[] {
    const nomes = [...ativos];
    for (const u of usados) if (u !== '' && !nomes.includes(u)) nomes.push(u);
    return nomes.sort(comparacaoNaturalSemCaixa);
  }

  it('a mesma lista do algoritmo de antes (caixa, vazios, repetidos, números, acentos)', () => {
    const ativos = ['Dr. Fulano', 'DR. FULANO', 'Dra. Beltrana 10', 'Dra. Beltrana 9', 'Ávila', 'zeca'];
    const usados = ['', 'dr. fulano', 'Dr. Fulano', 'Dra. Beltrana 010', 'Zeca', 'ávila', '  Espaço'];
    expect(sugestoesDeMedicos(ativos, usados)).toEqual(referencia(ativos, usados));
  });

  it('40 000 ativos e 40 000 usados (todos distintos por caixa): em menos de 1,5 s', () => {
    // Medido na máquina compartilhada: ~110 ms agora; o includes de antes
    // levava ~0,4 s com 10 000 + 10 000 (passaria num teto de 1 s) e ~30 s
    // com 40 000 + 40 000.
    const ativos = Array.from({ length: 40_000 }, (_, i) => `Dr. Ficticio ${i}`);
    const usados = Array.from({ length: 40_000 }, (_, i) => `DR. FICTICIO ${i}`);
    let r: string[] = [];
    const ms = tempo(() => {
      r = sugestoesDeMedicos(ativos, usados);
    });
    expect(ms).toBeLessThan(1500);
    expect(r).toHaveLength(80_000);
    expect(r.slice(0, 4)).toEqual(['Dr. Ficticio 0', 'DR. FICTICIO 0', 'Dr. Ficticio 1', 'DR. FICTICIO 1']);
  });
});
