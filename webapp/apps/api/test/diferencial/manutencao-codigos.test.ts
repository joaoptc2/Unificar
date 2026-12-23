/**
 * Diferenciais das funções puras da Manutenção contra o PHP de verdade
 * (docs/porte-manutencao.md §7.1; MA29–MA34, MA48–MA53, MA62, MA8):
 *
 *  - o código de identificação (Luhn de 12 dígitos): normalização, dígito,
 *    validade e formatação num corpus de 10 mil códigos sorteados e nas
 *    bordas (vazio, espaços, traços, dígitos de outras escritas);
 *  - o Code 128 (subconjunto B/C): o SVG byte a byte e os valores, com todo
 *    o ASCII imprimível, números pares e ímpares, alturas e os erros;
 *  - o QR Code (nível M): a matriz e o SVG byte a byte nas 40 versões, nas 8
 *    máscaras, com UTF-8, nos tamanhos das etiquetas e nos erros;
 *  - o número da OS (formato e dia de São Paulo), a data digitada (1900 a
 *    2100, dia que existe) e o formatDate do PHP.
 */
import { describe, expect, it } from 'vitest';
import { Manutencao } from '@unificar/shared';
import { formatarDataPhp, numeroDeOs } from '../../src/modulos/manutencao/comum';
import { consultarManutencaoPhp } from '../apoio/manutencao';
import { escolher, sorteador } from '../apoio/nucleo';

type Erro = { erro: string; mensagem: string };
const ehErro = (v: unknown): v is Erro => typeof v === 'object' && v !== null && 'erro' in v;

/** O resultado do TS no formato do harness: valor ou {erro, mensagem}. */
function tentar<T>(f: () => T): T | Erro {
  try {
    return f();
  } catch (e) {
    if (e instanceof Manutencao.EntradaDeCodigoInvalida) {
      return { erro: 'InvalidArgumentException', mensagem: e.message };
    }
    throw e;
  }
}

describe('código de identificação (Luhn)', () => {
  it('10 mil códigos sorteados e as bordas, iguais ao PHP', () => {
    const r = sorteador(7101);
    const valores: string[] = [];
    for (let i = 0; i < 10_000; i++) {
      const onze = Array.from({ length: 11 }, () => Math.floor(r() * 10)).join('');
      const dv = Math.floor(r() * 10);
      valores.push(
        escolher(r, [`${onze}${dv}`, `${onze.slice(0, 4)} ${onze.slice(4, 8)} ${onze.slice(8)}${dv}`, onze]),
      );
    }
    valores.push(
      '',
      ' ',
      '0',
      '000000000000',
      '1234-5678-9012',
      ' 1234 5678 9012 ',
      'abc',
      '12345678901234',
      '١٢٣٤٥٦٧٨٩٠١٢',
      '1234\n5678\t9012',
      'PAT-001',
    );
    const [php] = consultarManutencaoPhp<
      { normalizado: string; dv: number; valido: boolean; formatado: string }[]
    >([{ tipo: 'codigo', valores }]);
    const ts = valores.map((v) => {
      const normalizado = Manutencao.normalizarCodigo(v);
      return {
        normalizado,
        dv: Manutencao.digitoVerificador(normalizado.slice(0, 11)),
        valido: Manutencao.codigoValido(v),
        formatado: Manutencao.formatarCodigo(v),
      };
    });
    expect(ts).toEqual(php);
    // O corpus tem válidos e inválidos.
    expect(php!.filter((x) => x.valido).length).toBeGreaterThan(500);
    expect(php!.filter((x) => !x.valido).length).toBeGreaterThan(500);
  });
});

describe('Code 128', () => {
  it('SVG byte a byte e valores: ASCII 32–126, números pares e ímpares, alturas e erros', () => {
    const r = sorteador(7102);
    const textos: string[] = [];
    for (let c = 32; c <= 126; c++) textos.push(String.fromCharCode(c));
    for (let n = 1; n <= 24; n++) textos.push(Array.from({ length: n }, () => Math.floor(r() * 10)).join(''));
    for (let i = 0; i < 120; i++) {
      const tamanho = 1 + Math.floor(r() * 30);
      textos.push(
        Array.from({ length: tamanho }, () => String.fromCharCode(32 + Math.floor(r() * 95))).join(''),
      );
    }
    textos.push(
      '100000000008',
      '1000 0000 0008',
      'AB1234567890',
      '12AB34',
      '1234567890123\n',
      '',
      'ção',
      '\t',
      '~\x7f',
      'x'.repeat(200),
    );
    const casos = textos.map((texto, i) => ({
      texto,
      altura: [50, 30, 1, 0, 120][i % 5]!,
      comTexto: i % 3 !== 0,
    }));
    const [svgs, valores] = consultarManutencaoPhp<unknown[]>([
      { tipo: 'code128', casos },
      { tipo: 'code128Valores', textos },
    ]);
    const tsSvg = casos.map((c) => tentar(() => Manutencao.svgCode128(c.texto, c.altura, c.comTexto)));
    const tsValores = textos.map((t) => tentar(() => Manutencao.valoresCode128(t)));
    for (let i = 0; i < casos.length; i++) {
      expect(tsSvg[i], JSON.stringify(casos[i])).toEqual(svgs![i]);
      expect(tsValores[i], JSON.stringify(textos[i])).toEqual(valores![i]);
    }
    expect(svgs!.filter(ehErro).length).toBeGreaterThanOrEqual(3);
  });
});

describe('QR Code', () => {
  it('matriz e SVG byte a byte nas 40 versões e nas 8 máscaras, UTF-8, tamanhos e erros', () => {
    const r = sorteador(7103);
    // O maior número de bytes de cada versão (nível M, modo byte), pelo porte.
    const capacidade: number[] = [];
    for (let n = 1, v = 1; v <= 40 && n < 3000; n++) {
      let versao: number;
      try {
        versao = Manutencao.versaoQr(n);
      } catch {
        capacidade[v] = n - 1;
        break;
      }
      if (versao > v) {
        capacidade[v] = n - 1;
        v = versao;
      }
    }
    const aleatorio = (n: number) =>
      Array.from({ length: n }, () => String.fromCharCode(33 + Math.floor(r() * 94))).join('');
    const dados: string[] = [];
    for (let v = 1; v <= 40; v++) {
      const max = capacidade[v]!;
      dados.push(aleatorio(max));
      if (v <= 10) dados.push(aleatorio(Math.max(1, max - 1 - Math.floor(r() * 5))));
    }
    // As URLs das etiquetas e dos locais (formato antigo), com códigos sorteados.
    for (let i = 0; i < 40; i++) {
      const onze = Array.from({ length: 11 }, () => Math.floor(r() * 10)).join('');
      const codigo = Manutencao.comDigitoVerificador(onze);
      dados.push(
        `https://portal.exemplo.test/index.php?m=manutencao&page=equipment&action=lookup&code=${codigo}`,
      );
      dados.push(
        `https://portal.exemplo.test/index.php?m=manutencao&page=qr-scan&token=${Buffer.from(onze).toString('hex').slice(0, 32)}`,
      );
    }
    dados.push('ção e acentuação', '🙂 manutenção', 'a', '', 'x'.repeat(2400));
    const casos = dados.map((dado, i) => ({ dado, tamanho: [148, 160, 200, 57, 330][i % 5]! }));
    const [php] = consultarManutencaoPhp<({ linhas: string[]; svg: string } | Erro)[]>([
      { tipo: 'qr', casos },
    ]);
    const mascaras = new Set<number>();
    const versoes = new Set<number>();
    for (let i = 0; i < casos.length; i++) {
      const { dado, tamanho } = casos[i]!;
      const esperado = php![i]!;
      const ts = tentar(() => {
        const m = Manutencao.matrizQr(dado);
        mascaras.add(m.mascara);
        versoes.add(m.versao);
        return { linhas: m.matriz.map((l) => l.join('')), svg: Manutencao.svgQr(dado, tamanho) };
      });
      expect(ts, `${dado.slice(0, 40)} (${Buffer.byteLength(dado)} bytes)`).toEqual(esperado);
    }
    expect(versoes.size).toBe(40);
    expect(mascaras.size).toBe(8);
    expect(php!.filter(ehErro).map((e) => e.mensagem)).toEqual([
      'QR Code: dado vazio.',
      'Dado grande demais para um QR Code (máx. ~2300 bytes em nível M).',
    ]);
  }, 120_000);
});

describe('número da OS, data digitada e formatDate', () => {
  it('OS-AAAAMMDD-XXXX com o dia de São Paulo, como o PHP', () => {
    const [php] = consultarManutencaoPhp<{ numeros: string[]; hoje: string }>([
      { tipo: 'numeroOs', quantos: 50 },
    ]);
    for (const n of php!.numeros) expect(n).toMatch(Manutencao.FORMATO_NUMERO_OS);
    const ts = Array.from({ length: 50 }, () => numeroDeOs());
    for (const n of ts) expect(n).toMatch(Manutencao.FORMATO_NUMERO_OS);
    expect(ts[0]!.slice(3, 11)).toBe(php!.hoje);
    // Na virada do dia em São Paulo (03:00 UTC), o dia é o de lá.
    expect(numeroDeOs(new Date('2026-03-01T02:59:59Z')).slice(3, 11)).toBe('20260228');
    expect(numeroDeOs(new Date('2026-03-01T03:00:00Z')).slice(3, 11)).toBe('20260301');
  });

  it('data digitada: dia que existe, ano de 1900 a 2100', () => {
    const valores = [
      '2026-02-28',
      '2026-02-29',
      '2024-02-29',
      '1900-01-01',
      '1899-12-31',
      '2100-12-31',
      '2101-01-01',
      '0026-01-01',
      '20260-01-01',
      '2026-13-01',
      '2026-04-31',
      '2026-1-1',
      '',
      ' 2026-01-01',
      '2026-01-01 ',
      '2026-01-01T00:00',
      'abc',
    ];
    const [php] = consultarManutencaoPhp<boolean[]>([{ tipo: 'dataValida', valores }]);
    expect(valores.map((v) => Manutencao.dataDigitadaValida(v))).toEqual(php);
  });

  it('formatDate: formatos usados pelas telas, vazios e datas fora do calendário', () => {
    const casos: [string | null, string][] = [];
    for (const d of [
      null,
      '',
      '0',
      '2026-12-22',
      '2026-12-22 08:05:09',
      '2024-02-29 23:59:59',
      '0000-00-00',
      '0000-00-00 00:00:00',
      '2026-02-30',
      '1999-12-31 00:00:00',
    ]) {
      // Data sem hora só com formato sem hora: o createFromFormat('Y-m-d') do PHP preenche a
      // hora com a do relógio (nenhuma tela usa essa combinação).
      const soData = d !== null && /^\d{4}-\d{2}-\d{2}$/.test(d);
      for (const f of soData ? ['d/m/Y', 'Y-m-d'] : ['d/m/Y', 'd/m/Y H:i', 'd/m/Y H:i:s', 'Y-m-d', 'H:i']) {
        casos.push([d, f]);
      }
    }
    const [php] = consultarManutencaoPhp<string[]>([{ tipo: 'formatDate', casos }]);
    expect(casos.map(([d, f]) => formatarDataPhp(d, f))).toEqual(php);
  });

  it('formatDate nas viradas do horário de verão de São Paulo (fid2-03): a hora que não existe vai 1 h adiante', () => {
    // Inícios (00:00 vira 01:00) e fins (23:00–23:59 do sábado se repete) de 2008 a 2019.
    const inicios = [
      '2008-10-19',
      '2009-10-18',
      '2010-10-17',
      '2011-10-16',
      '2012-10-21',
      '2013-10-20',
      '2014-10-19',
      '2015-10-18',
      '2016-10-16',
      '2017-10-15',
      '2018-11-04',
    ];
    const fins = [
      '2009-02-14',
      '2010-02-20',
      '2011-02-19',
      '2012-02-25',
      '2013-02-16',
      '2014-02-15',
      '2015-02-21',
      '2016-02-20',
      '2017-02-18',
      '2018-02-17',
      '2019-02-16',
    ];
    const datas: string[] = [];
    for (const d of inicios)
      datas.push(`${d} 00:00:00`, `${d} 00:30:00`, `${d} 00:59:59`, `${d} 01:00:00`, `${d} 01:30:00`);
    for (const d of fins) datas.push(`${d} 22:59:59`, `${d} 23:00:00`, `${d} 23:30:00`, `${d} 23:59:59`);
    // A véspera do início (23:59) e horas comuns, de controle; um dia que não existe (31/02) na virada.
    datas.push('2018-11-03 23:59:59', '2026-12-22 00:30:00', '1999-12-31 00:00:00', '2018-10-35 00:30:00');
    const casos: [string, string][] = [];
    for (const d of datas) for (const f of ['d/m/Y H:i', 'd/m/Y H:i:s', 'd/m/Y']) casos.push([d, f]);
    const [php] = consultarManutencaoPhp<string[]>([{ tipo: 'formatDate', casos }]);
    expect(casos.map(([d, f]) => formatarDataPhp(d, f))).toEqual(php);
    // O mesmo texto que a web mostra (a mesma função do pacote compartilhado).
    expect(Manutencao.formatarDataComoPhp('2018-11-04 00:30:00', 'd/m/Y H:i')).toBe('04/11/2018 01:30');
  });
});
