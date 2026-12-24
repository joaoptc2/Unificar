/**
 * Diferenciais de funções da parte (b) da Manutenção (docs/porte-manutencao.md
 * §18.7.1), contra o PHP de verdade pelo harness (test/diferencial/php/
 * manutencao.php):
 *
 *  - `calibStatus` (MA227, M/pages/calibration.php): hoje − 400 a hoje + 400
 *    dias em 8 datas de referência (as 6 do golden e duas na virada do
 *    horário de verão de 2018, quando a meia-noite não existia);
 *  - `mb_strimwidth(…, 0, 25|40|60, '...')` e `mb_strwidth` (MA236, MA250,
 *    MA258): ASCII, acentos, CJK, emoji, largura cheia, de 0 a 100
 *    caracteres, e os 225 pontos de código que o 8.4 conta como largos e o
 *    8.3 não;
 *  - `round` nos percentuais (conformidade, % OK, volume relativo, % por
 *    status, MA204–MA212, MA249, MA258) com as metades exatas, e nos
 *    indicadores de uma casa (MTTR, MTBF, disponibilidade);
 *  - `json_encode(…, JSON_UNESCAPED_UNICODE)` dos itens, locais, marcações e
 *    resultados gravados (MA247, MA249, MA254, MA257): barras, aspas, acentos,
 *    tabulação, controles, U+2028/U+2029, emoji.
 *
 * O PHP da produção é o 8.4 (PHP84_BIN, /opt/php84/bin/php ou PHP_BIN): a
 * largura e o round são conferidos nele; sem um 8.4 na máquina, esses dois
 * são pulados com o motivo. O resto vale nas duas versões e roda também no
 * PHP padrão. Dados fictícios.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Manutencao } from '@unificar/shared';
import { situacaoCalibracao } from '../../src/modulos/manutencao/rotasGestao';
import { consultarManutencaoPhp } from '../apoio/manutencao';

/** O PHP 8.4 da máquina (ou nada). */
function php84(): string | null {
  const candidatos = [process.env.PHP84_BIN, '/opt/php84/bin/php', process.env.PHP_BIN, 'php'].filter(
    (c): c is string => Boolean(c) && (c!.includes('/') ? existsSync(c!) : true),
  );
  for (const c of candidatos) {
    try {
      const v = execFileSync(c, ['-r', 'echo PHP_VERSION;'], { encoding: 'utf8' });
      if (/^8\.(4|[5-9])\./.test(v)) return c;
    } catch {
      /* próximo */
    }
  }
  return null;
}
const PHP84 = php84();

/** O harness com o PHP 8.4 (o PHP_BIN é o que o harness lê). */
function no84<T>(consultas: ({ tipo: string } & Record<string, unknown>)[]): T[] {
  const antes = process.env.PHP_BIN;
  process.env.PHP_BIN = PHP84!;
  try {
    return consultarManutencaoPhp<T>(consultas);
  } finally {
    if (antes === undefined) delete process.env.PHP_BIN;
    else process.env.PHP_BIN = antes;
  }
}

/** As versões a conferir para o que não muda entre 8.3 e 8.4: a padrão e, se houver, a 8.4. */
function emCadaPhp<T>(
  consultas: ({ tipo: string } & Record<string, unknown>)[],
): { versao: string; r: T[] }[] {
  const saidas = [consultarManutencaoPhp<unknown>([{ tipo: 'versao' }, ...consultas])];
  if (PHP84) saidas.push(no84<unknown>([{ tipo: 'versao' }, ...consultas]));
  return saidas.map(([versao, ...r]) => ({ versao: String(versao), r: r as T[] }));
}

const somarDias = (dia: string, n: number) =>
  new Date(Date.parse(`${dia}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe('calibStatus (MA227)', () => {
  it('as faixas vencida / urgente (≤ 15) / a vencer (≤ 30) / em dia em 8 datas de referência, ± 400 dias', () => {
    const referencias = [
      '2027-01-31',
      '2027-02-28',
      '2027-04-30',
      '2027-12-31',
      '2028-01-01',
      '2028-02-29',
      '2018-11-03',
      '2018-02-16',
    ];
    const casos: [string, string][] = [];
    for (const hoje of referencias) for (let k = -400; k <= 400; k++) casos.push([somarDias(hoje, k), hoje]);
    const app = casos.map(([p, h]) => Manutencao.ROTULOS_SITUACAO_CALIBRACAO[situacaoCalibracao(p, h)]);
    for (const { versao, r } of emCadaPhp<string[]>([{ tipo: 'calibStatus', casos }])) {
      const divergentes = casos
        .filter((_, i) => r[0]![i] !== app[i])
        .map(([p, h], i) => `${h}→${p}: ${r[0]![i]}`);
      expect(divergentes, `PHP ${versao}`).toEqual([]);
    }
    expect(new Set(app)).toEqual(new Set(['Vencida', 'Urgente', 'A vencer', 'Em dia']));
    // Sem data (0000-00-00 do banco frouxo): "Indefinido" no app (o PHP leria uma data de 2 mil anos atrás, XM29).
    expect(Manutencao.ROTULOS_SITUACAO_CALIBRACAO[situacaoCalibracao('0000-00-00', '2027-01-31')]).toBe(
      'Indefinido',
    );
  });
});

/** Gerador com semente (mulberry32): o mesmo sorteio a cada rodada. */
function sorteio(semente: number) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe.skipIf(!PHP84)(
  `mb_strimwidth e mb_strwidth (PHP 8.4 da produção${PHP84 ? '' : ': sem PHP 8.4 na máquina'})`,
  () => {
    it('textos ASCII, acentuados, CJK, emoji e de largura cheia de 0 a 100 caracteres, nas larguras 25, 40 e 60', () => {
      const pedacos = [
        'a',
        'Z',
        ' ',
        '9',
        'ç',
        'é',
        'Ã',
        'ü',
        '中',
        '文',
        'ア',
        '한',
        '😀',
        '🧯',
        '👍🏽',
        'Ａ',
        '１',
        '…',
        '–',
        '\u0301',
        '\u200b',
        '☰',
        '䷀',
        '⿼',
        '\u{1f1e7}\u{1f1f7}',
      ];
      const r = sorteio(7101);
      const textos: string[] = [
        '',
        'a'.repeat(25),
        'a'.repeat(26),
        '中'.repeat(12) + 'a',
        '中'.repeat(13),
        'ab中cd',
      ];
      for (let n = 0; n <= 100; n++) {
        for (let k = 0; k < 6; k++) {
          let t = '';
          for (let i = 0; i < n; i++) t += pedacos[Math.floor(r() * pedacos.length)];
          textos.push(t);
        }
      }
      // Cada ponto de código da diferença 8.3 × 8.4 e as bordas das faixas, sozinho e repetido.
      for (const [a, b] of Manutencao.FAIXAS_LARGAS_MBSTRING) {
        for (const cp of [a - 1, a, b, b + 1]) {
          if (cp >= 0xd800 && cp <= 0xdfff) continue;
          const c = String.fromCodePoint(cp);
          textos.push(c, c.repeat(13), `x${c.repeat(12)}`);
        }
      }
      const casos = textos.flatMap((t) => [25, 40, 60].map((w) => [t, w] as [string, number]));
      const [doPhp] = no84<{ cortado: string; largura: number }[]>([{ tipo: 'strimwidth', casos }]);
      const divergentes = casos
        .map(([t, w], i) => ({ t, w, php: doPhp![i]!, app: Manutencao.cortarComoMbStrimwidth(t, w) }))
        .filter((d) => d.php.cortado !== d.app || d.php.largura !== Manutencao.larguraComoMbStrwidth(d.t));
      expect(divergentes).toEqual([]);
      expect(casos.length).toBeGreaterThan(2000);
    });

    it('a tabela inteira: mb_strwidth de cada ponto de código (0 a U+10FFFF, menos os substitutos) = a do app', () => {
      // Em blocos, pelo harness: a largura de um texto com cada ponto de código do bloco é a soma.
      const casos: [string, number][] = [];
      const largurasApp: number[] = [];
      for (let ini = 0; ini <= 0x10ffff; ini += 0x1000) {
        let t = '';
        let w = 0;
        for (let cp = ini; cp < Math.min(ini + 0x1000, 0x110000); cp++) {
          if (cp >= 0xd800 && cp <= 0xdfff) continue;
          t += String.fromCodePoint(cp);
          w += Manutencao.larguraComoMbStrwidth(String.fromCodePoint(cp));
        }
        casos.push([t, 1_000_000]);
        largurasApp.push(w);
      }
      const [doPhp] = no84<{ largura: number }[]>([{ tipo: 'strimwidth', casos }]);
      expect(doPhp!.map((x) => x.largura)).toEqual(largurasApp);
    });
  },
);

describe.skipIf(!PHP84)(
  `round dos percentuais e indicadores (PHP 8.4 da produção${PHP84 ? '' : ': sem PHP 8.4 na máquina'})`,
  () => {
    it('round($a * 100 / $b) e round(…, 1) para todo a ≤ b ≤ 240, com as metades exatas', () => {
      const casos: [number, number, number][] = [];
      for (let b = 1; b <= 240; b++)
        for (let a = 0; a <= b; a++) for (const casas of [0, 1]) casos.push([a, b, casas]);
      const [doPhp] = no84<number[]>([{ tipo: 'round', casos }]);
      const divergentes = casos.filter(
        ([a, b, c], i) => Manutencao.arredondarComoPhp((a * 100) / b, c) !== doPhp![i],
      );
      expect(divergentes).toEqual([]);
      // As metades exatas estão no corpus (1/8 = 12,5 %; 1/16 = 6,25 %; 1/80 = 1,25 %).
      expect(casos.some(([a, b, c]) => a === 1 && b === 8 && c === 0)).toBe(true);
    });

    it('round(x, 1) do MTTR (minutos / 60), do MTBF (dias médios) e da disponibilidade', () => {
      const r = sorteio(7102);
      const valores: number[] = [0.05, 0.15, 0.25, 0.35, 0.45, 1.25, 2.675, 1.005, 12.45, 99.95, 100.05];
      for (let m = 0; m <= 6000; m++) valores.push(m / 60);
      for (let k = 0; k < 3000; k++) {
        const mtbf = Math.floor(r() * 4000) / Math.max(1, Math.floor(r() * 50));
        const mttr = Math.floor(r() * 9000) / 600;
        valores.push(mtbf, (mtbf * 24 * 100) / (mtbf * 24 + mttr));
      }
      const casos = valores.map((v) => [v, 1] as [number, number]);
      const [doPhp] = no84<number[]>([{ tipo: 'roundFloat', casos }]);
      expect(casos.filter(([v, c], i) => Manutencao.arredondarComoPhp(v, c) !== doPhp![i])).toEqual([]);
    });
  },
);

describe('json_encode(…, JSON_UNESCAPED_UNICODE) do que a parte (b) grava', () => {
  it('itens, locais, marcações e resultados: o mesmo texto, byte a byte', () => {
    const textos = [
      'Piso',
      'Banheiro / pia',
      'Aspas "duplas" e \'simples\'',
      'Contrabarra \\ final\\',
      'Acentuação: ação, pôr, ü, ñ',
      'Tab\taqui',
      'Controle \u0001\u001f\u007f',
      'Separadores \u2028 e \u2029',
      'Emoji 🧽🧴👍🏽',
      'CJK 清洁',
      '<script>alert(1)</script> & &amp;',
      '</',
      '',
      ' ',
      'Barra no fim /',
      'https://exemplo.test/a?b=c',
      'Quebra\nde linha\r\n',
      '\u00a0não separável',
      '\ufeffBOM',
    ];
    const valores: unknown[] = [
      textos,
      textos.slice(0, 3),
      [],
      [0, 2, 5, 7],
      [1],
      textos.map((t, i) => ({
        location: t,
        status: i % 3 === 0 ? 'ok' : i % 3 === 1 ? 'problem' : 'na',
        observation: t,
      })),
      [{ location: 'Corredor', status: 'ok', observation: '' }],
    ];
    for (const { versao, r } of emCadaPhp<string[]>([{ tipo: 'jsonEncode', valores }])) {
      expect(
        valores.map((v) => Manutencao.jsonComoPhp(v)),
        `PHP ${versao}`,
      ).toEqual(r[0]);
    }
  });
});
