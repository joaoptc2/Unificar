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
 *    por nome era O(ativos × usados)) e dão a mesma lista;
 *  - carga2-02 ("Revisão, rodada 2"): a leitura cede o laço de eventos em
 *    fatias curtas — antes, 5 MiB de aspas seguravam o processo inteiro
 *    perto de 1 s por envio;
 *  - carga2-02 ("Revisão: correção das correções"): uma linha de vírgulas
 *    com uma aspa no fim fazia cada campo além dos guardados olhar adiante
 *    pela linha inteira (O(campos × comprimento), ~9 min em 5 MiB, em
 *    trechos de ~1,2 s sem ceder a vez).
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
async function tempo(fn: () => unknown): Promise<number> {
  let melhor = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 3; i++) {
    const a = performance.now();
    await fn();
    melhor = Math.min(melhor, performance.now() - a);
  }
  return melhor;
}

describe('seg1-01 / carga1-01: leitura do CSV em tempo linear', () => {
  it('20 000 linhas com aspa solta (x",,") e (a"b,"c): lidas em menos de 1 s, com o resultado de linha única', async () => {
    for (const linha of ['x",,"', 'a"b,"c']) {
      const texto = `DATA,MEDICO,PACIENTE\n${`${linha}\n`.repeat(20_000)}`;
      let r: Awaited<ReturnType<typeof lerPlanilha>> | undefined;
      const ms = await tempo(async () => {
        r = await lerPlanilha(texto, HOJE);
      });
      expect(ms, linha).toBeLessThan(1000);
      // A aspa aberta não fecha até o fim do arquivo: cada linha vale sozinha, como no PHP.
      expect(r!.registros, linha).toBe(20_000);
      expect(r!.validas, linha).toEqual([]);
    }
  });

  it('o tempo cresce como o arquivo: o dobro de linhas custa bem menos que o quádruplo', async () => {
    const ler = (n: number) => tempo(() => lerPlanilha(`DATA,MEDICO\n${'x",,"\n'.repeat(n)}`, HOJE));
    const t1 = await ler(10_000);
    const t2 = await ler(40_000);
    // Quadrático daria 16×; linear, ~4×. Folga para a máquina carregada.
    expect(t2).toBeLessThan(Math.max(t1, 1) * 10);
  });

  it('com teto, para no primeiro registro acima dele (o arquivo inteiro não é lido)', async () => {
    const texto = `DATA;MEDICO;PACIENTE;PROCEDIMENTO\n${'2026-12-01;D;P;X\n'.repeat(50_000)}`;
    const r = await lerPlanilha(texto, HOJE, 10_000);
    expect(r.registros).toBe(10_001);
    expect(r.validas).toHaveLength(10_000);
  });

  it('o campo entre aspas com quebra de linha continua valendo (XE9), também quando fecha linhas depois', async () => {
    const r = await lerPlanilha(
      'DATA;MEDICO;PACIENTE;PROCEDIMENTO\n2026-12-01;D;"P UM\nSEGUNDA\nTERCEIRA";X\n2026-12-02;D;P DOIS;X\n',
      HOJE,
    );
    expect(r.validas.map((v) => [v.linha, v.paciente])).toEqual([
      [2, 'P UM\nSEGUNDA\nTERCEIRA'],
      [5, 'P DOIS'],
    ]);
  });

  it('terminaComAspaAberta diz o mesmo que lerRegistro sobre atravessar a quebra', async () => {
    const casos = ['a,b', '"a,b', 'a,"b', '"a"",b', 'x",,"', 'a"b,"c', '"', '""', ' "a', 'a,', '"a"x,"'];
    for (const l of casos) {
      for (const delim of [',', ';']) {
        const sozinha = await lerRegistro([l, 'fim"'], 0, delim, true);
        const atravessou = sozinha !== null && sozinha.proxima === 2;
        expect(await terminaComAspaAberta(l, delim, false), `${l} ${delim}`).toBe(atravessou);
      }
    }
  });
});

/**
 * Maior intervalo (ms) sem o laço de eventos do processo atender um temporizador
 * enquanto `fn` corre: é o tempo que qualquer outro pedido (de outra pessoa,
 * de outro módulo) esperaria parado.
 */
async function maiorBloqueio(fn: () => Promise<unknown>): Promise<number> {
  let maior = 0;
  let ultimo = 0;
  let ativo = true;
  const tique = () => {
    const agora = performance.now();
    if (ultimo) maior = Math.max(maior, agora - ultimo);
    ultimo = agora;
    if (ativo) setTimeout(tique, 1);
  };
  setTimeout(tique, 1);
  await new Promise((r) => setTimeout(r, 30));
  maior = 0;
  await fn();
  // O trecho entre a última cedida e o fim também conta.
  await new Promise((r) => setTimeout(r, 5));
  ativo = false;
  return maior;
}

/**
 * Arquivos de `m` caracteres com uma linha só de delimitadores e uma aspa no
 * fim (correção das correções, carga2-02): com as colunas conhecidas, cada
 * campo além do último guardado olhava adiante pela linha inteira; com um
 * cabeçalho sem nenhuma coluna conhecida, todos os campos.
 */
function virgulasComAspaNoFim(m: number): Array<[string, string]> {
  const cab = 'DATA,MEDICO,PACIENTE,PROCEDIMENTO\n';
  const desconhecido = 'X,Y,Z\n';
  const pontoEVirgula = 'DATA;MEDICO;PACIENTE;PROCEDIMENTO\n';
  return [
    ['vírgulas e uma aspa no fim', `${cab}${','.repeat(m - cab.length - 1)}"`],
    [
      'vírgulas e uma aspa no fim, sem coluna conhecida',
      `${desconhecido}${','.repeat(m - desconhecido.length - 1)}"`,
    ],
    ['ponto e vírgula e uma aspa no fim', `${pontoEVirgula}${';'.repeat(m - pontoEVirgula.length - 1)}"`],
    ['espaços e uma aspa depois do último campo', `${cab}a,b,c,d,${' '.repeat(m - cab.length - 9)}"`],
  ];
}

describe('carga2-02: a leitura de 5 MiB cede a vez ao resto do processo', () => {
  const M = 5 * 1024 * 1024;
  const CAB = 'DATA,MEDICO,PACIENTE,PROCEDIMENTO\n';
  // Os piores arquivos do teto de bytes: um campo entre aspas que ocupa tudo
  // (aspas dobradas, sem fechar), vírgulas, linhas vazias, uma aspa aberta por
  // linha, linhas normais (o teto de registros para antes), cabeçalho gigante.
  const piores: Array<[string, string]> = [
    ['só aspas', `${CAB}"${'"'.repeat(M - CAB.length - 1)}`],
    ['aspas dobradas num campo', `${CAB}2026-12-01,D,"${'a""'.repeat(Math.floor((M - 60) / 3))}",X\n`],
    ['vírgulas numa linha', `${CAB}${','.repeat(M - CAB.length)}`],
    ['linhas vazias', `${CAB}${'\n'.repeat(M - CAB.length)}`],
    ['aspa aberta em cada linha', `${CAB}${'x",,"\n'.repeat(Math.floor((M - CAB.length) / 6))}`],
    ['linhas normais', `${CAB}${'2026-12-01,D,P,X\n'.repeat(Math.floor((M - CAB.length) / 17))}`],
    ['cabeçalho de vírgulas', `${','.repeat(M - 1)}\n`],
    ['cabeçalho de palavras', `${'DATA MEDICO PACIENTE,'.repeat(Math.floor(M / 21))}\n`],
    // Correção das correções: vírgulas com uma aspa no fim — cada campo além
    // dos guardados olhava adiante pela linha inteira (~9 min em 5 MiB).
    ...virgulasComAspaNoFim(M),
  ];

  it('nenhum trecho síncrono passa de 300 ms nos piores arquivos de 5 MiB', async () => {
    // Medido na máquina compartilhada (carga ~12): 25-60 ms por trecho agora;
    // a leitura síncrona de antes segurava o processo 0,7-1 s inteiros no
    // arquivo de aspas (e a mesma ordem nos outros).
    for (const [nome, texto] of piores) {
      const ms = await maiorBloqueio(() => lerPlanilha(texto, HOJE, 10_000));
      expect(ms, nome).toBeLessThan(300);
    }
  }, 120_000);

  it('o resultado é o mesmo de uma leitura sem interrupção (o campo gigante sai inteiro)', async () => {
    const campo = 'a"'.repeat(200_000);
    const linha = `2026-12-01,D,"${campo.replaceAll('"', '""')}",X`;
    const reg = await lerRegistro([linha, '2026-12-02,D,P2,X'], 0, ',', true);
    expect(reg!.proxima).toBe(1);
    expect(reg!.campos).toHaveLength(4);
    expect(reg!.campos[2] === campo).toBe(true);
    expect(reg!.campos[3]).toBe('X');
    const r = await lerPlanilha(`${CAB}${linha}\n2026-12-02,D,P2,X\n`, HOJE);
    expect(r.registros).toBe(2);
    expect(r.validas.map((v) => [v.linha, v.paciente])).toEqual([
      [2, campo.slice(0, 200)],
      [3, 'P2'],
    ]);
  });
});

describe('correção das correções, carga2-02: vírgulas com uma aspa no fim', () => {
  it('o tempo cresce como o arquivo: 4× o tamanho custa bem menos que 16×', async () => {
    // Antes: 500 mil vírgulas 1,7 s, 1 milhão 6,1 s, 2 milhões 33,7 s.
    const ler = (m: number) =>
      tempo(async () => {
        for (const [, texto] of virgulasComAspaNoFim(m)) await lerPlanilha(texto, HOJE, 10_000);
      });
    const t1 = await ler(128 * 1024);
    const t4 = await ler(512 * 1024);
    // Quadrático daria 16× (antes: ~0,1 s → ~5 s); linear, ~4× (agora: poucos
    // ms). Folga para a máquina carregada e piso para os tempos pequenos.
    expect(t4, `${t1.toFixed(0)} ms → ${t4.toFixed(0)} ms`).toBeLessThan(Math.max(t1, 25) * 8);
  }, 60_000);

  it('5 MiB: menos de 1 s no total e nenhum trecho síncrono de 300 ms', async () => {
    // Antes: ~9 min no total, em trechos de ~1,2 s sem ceder a vez (o relógio
    // só era olhado a cada ~4 000 campos, cada um percorrendo a linha toda).
    for (const [nome, texto] of virgulasComAspaNoFim(5 * 1024 * 1024)) {
      let total = 0;
      let r: Awaited<ReturnType<typeof lerPlanilha>> | undefined;
      const trecho = await maiorBloqueio(async () => {
        const a = performance.now();
        r = await lerPlanilha(texto, HOJE, 10_000);
        total = performance.now() - a;
      });
      expect(total, `${nome}: total`).toBeLessThan(1000);
      expect(trecho, `${nome}: trecho`).toBeLessThan(300);
      // Um registro (a linha de delimitadores; a aspa não fecha) e nenhuma linha válida.
      expect(r!.registros, nome).toBe(1);
      expect(r!.validas, nome).toEqual([]);
    }
  }, 60_000);

  it('pular os campos que não são guardados não muda nada: campos, fim do registro e "aspa aberta" iguais aos da leitura completa', async () => {
    // Gerador fixo (sem sorte): linhas com delimitadores, aspas soltas e
    // dobradas, espaços antes da aspa e texto depois dela, em até 3 linhas.
    let semente = 20261223;
    const sorte = () => {
      semente = (semente * 1103515245 + 12345) & 0x7fffffff;
      return semente / 0x7fffffff;
    };
    const pedacos = [',', ';', '"', '""', ' ', '\t', 'a', 'b c', ' "', '" ', 'x"y'];
    const linha = () => {
      let s = '';
      const n = Math.floor(sorte() * 16);
      for (let k = 0; k < n; k++) s += pedacos[Math.floor(sorte() * pedacos.length)];
      return s;
    };
    for (let caso = 0; caso < 3000; caso++) {
      const linhas = Array.from({ length: 1 + Math.floor(sorte() * 3) }, linha);
      for (const delim of [',', ';']) {
        for (const multilinha of [true, false]) {
          const completa = await lerRegistro(linhas, 0, delim, multilinha);
          for (const max of [0, 1, 2, 4]) {
            const parcial = await lerRegistro(linhas, 0, delim, multilinha, max);
            const rotulo = `${JSON.stringify(linhas)} ${delim} ${multilinha} ${max}`;
            expect(parcial === null, rotulo).toBe(completa === null);
            if (completa && parcial) {
              expect(parcial.proxima, rotulo).toBe(completa.proxima);
              expect(parcial.campos, rotulo).toEqual(completa.campos.slice(0, max));
            }
          }
        }
        for (const continuando of [false, true]) {
          // "Termina com aspa aberta" = a leitura completa da linha (com um
          // fim que fecha qualquer aspa) atravessa a quebra.
          const l = linhas[0]!;
          const comeco = continuando ? `"${l}` : l;
          const sozinha = await lerRegistro([comeco, 'fim"'], 0, delim, true);
          const atravessou = sozinha !== null && sozinha.proxima === 2;
          expect(
            await terminaComAspaAberta(l, delim, continuando),
            `${JSON.stringify(l)} ${delim} ${continuando}`,
          ).toBe(atravessou);
        }
      }
    }
  }, 60_000);
});

describe('fid1-02: BOM UTF-8 com o resto em Windows-1252', () => {
  it('o BOM sai antes de decidir a codificação: o cabeçalho é reconhecido e o nome acentuado decodificado', async () => {
    const bytes = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from(
        'DATA DA CIRURGIA,MEDICO,PACIENTE,PROCEDIMENTO\r\n2026-12-01,DR X,JOS\xc9,ABDOMINOPLASTIA',
        'latin1',
      ),
    ]);
    const texto = textoDoArquivo(bytes);
    expect(texto.startsWith('DATA DA CIRURGIA')).toBe(true);
    const r = await lerPlanilha(texto, HOJE);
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

  it('40 000 ativos e 40 000 usados (todos distintos por caixa): em menos de 1,5 s', async () => {
    // Medido na máquina compartilhada: ~110 ms agora; o includes de antes
    // levava ~0,4 s com 10 000 + 10 000 (passaria num teto de 1 s) e ~30 s
    // com 40 000 + 40 000.
    const ativos = Array.from({ length: 40_000 }, (_, i) => `Dr. Ficticio ${i}`);
    const usados = Array.from({ length: 40_000 }, (_, i) => `DR. FICTICIO ${i}`);
    let r: string[] = [];
    const ms = await tempo(() => {
      r = sugestoesDeMedicos(ativos, usados);
    });
    expect(ms).toBeLessThan(1500);
    expect(r).toHaveLength(80_000);
    expect(r.slice(0, 4)).toEqual(['Dr. Ficticio 0', 'DR. FICTICIO 0', 'Dr. Ficticio 1', 'DR. FICTICIO 1']);
  });
});
