/**
 * Revisão 1 da Aparência (docs/porte-aparencia.md, "Revisão, rodada 1"), a
 * parte do módulo compartilhado:
 *
 * - fid1-07: o selo de contraste ao lado dos seletores de cor lê a cor como
 *   o assets/core/contrast.js do PHP — o próprio arquivo do legado roda aqui
 *   (num contexto isolado do node:vm) e as duas contas são comparadas em
 *   casos escolhidos ("##abc", espaço sem quebra, BOM, inválidas) e em pares
 *   sorteados com semente fixa;
 * - seg1-01: o seletor de atributo sobre `value` do CSS livre é neutralizado
 *   (semSeletorDeValor) sem mexer no resto da folha.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { Aparencia } from '../src';

const A = Aparencia;
const aqui = dirname(fileURLToPath(import.meta.url));

interface AvaliacaoDoLegado {
  ratio: number;
  texto: string;
  aa: boolean;
  aa_large: boolean;
  aaa: boolean;
  nivel: string;
  resumo: string;
}

/** O PortalContraste do PHP, carregado do arquivo do legado. */
function contrasteDoLegado(): (frente: string, fundo: string) => AvaliacaoDoLegado {
  const codigo = readFileSync(resolve(aqui, '../../../../assets/core/contrast.js'), 'utf8');
  const janela: { PortalContraste?: { avaliar: (f: string, g: string) => AvaliacaoDoLegado } } = {};
  runInContext(codigo, createContext({ window: janela }));
  const avaliar = janela.PortalContraste?.avaliar;
  if (!avaliar) throw new Error('contrast.js não definiu window.PortalContraste');
  return (f, g) => ({ ...avaliar(f, g) });
}

/** Gerador determinístico (mulberry32): os mesmos pares a cada execução. */
function sorteador(semente: number): () => number {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('fid1-07: o selo de contraste lê a cor como o contrast.js', () => {
  const legado = contrasteDoLegado();

  const ESCOLHIDOS = [
    '#abc',
    '##abc',
    '###aabbcc',
    'abc',
    '#ABCDEF',
    ' #aabbcc ',
    '\u00a0#abc',
    '#abc\u00a0',
    '\u00a0\u00a0#1f2937\u00a0',
    '\ufeff#fff',
    '\u2003#000',
    '\t#fff\n',
    '#12',
    '#1234',
    '#ggg',
    '#abcd',
    '',
    ' ',
    '#',
    '#0d5c8f',
    '#ffffff',
    '#000000',
  ];

  it('mesmo texto, nível, resumo e razão nos casos escolhidos (todas as combinações)', () => {
    const divergentes: string[] = [];
    for (const f of ESCOLHIDOS) {
      for (const g of ESCOLHIDOS) {
        const ts = A.relatorioDoSelo(f, g);
        const php = legado(f, g);
        if (JSON.stringify(ts) !== JSON.stringify(php)) {
          divergentes.push(
            `${JSON.stringify(f)} sobre ${JSON.stringify(g)}: legado ${php.texto} | TS ${ts.texto}`,
          );
        }
      }
    }
    expect(divergentes).toEqual([]);
  });

  it('o caso da revisão: "##abc" e "\\u00a0#abc" como o contrast.js (não como o Tokens do servidor)', () => {
    // contrast.js: "##abc" é inválido (vale o azul 0d5c8f); "\u00a0#abc" é #aabbcc.
    expect(A.relatorioDoSelo('##abc', '#ffffff').texto).toBe(legado('##abc', '#ffffff').texto);
    expect(A.relatorioDoSelo('##abc', '#ffffff').texto).toBe(A.relatorioDoSelo('#0d5c8f', '#ffffff').texto);
    expect(A.relatorioDoSelo('\u00a0#abc', '#000000').texto).toBe(
      A.relatorioDoSelo('#aabbcc', '#000000').texto,
    );
    expect(A.corDoSelo('##abc')).toBeNull();
    expect(A.corDoSelo('\u00a0#ABC\u00a0')).toBe('#aabbcc');
  });

  it('mil pares sorteados (semente 20261223) com sujeira de digitação', () => {
    const sortear = sorteador(20261223);
    const HEX = '0123456789abcdefABCDEF';
    const SUJEIRA = ['', '', '', ' ', '\u00a0', '#', '\t', 'g'];
    const um = (): string => {
      const tam = sortear() < 0.5 ? 3 : 6;
      let h = '';
      for (let i = 0; i < tam; i++) h += HEX[Math.floor(sortear() * HEX.length)];
      const antes = SUJEIRA[Math.floor(sortear() * SUJEIRA.length)]!;
      const depois = SUJEIRA[Math.floor(sortear() * SUJEIRA.length)]!;
      return `${antes}${sortear() < 0.9 ? '#' : ''}${h}${depois}`;
    };
    const divergentes: string[] = [];
    for (let i = 0; i < 1000; i++) {
      const f = um();
      const g = um();
      const ts = A.relatorioDoSelo(f, g);
      const php = legado(f, g);
      if (JSON.stringify(ts) !== JSON.stringify(php))
        divergentes.push(`${JSON.stringify(f)} / ${JSON.stringify(g)}`);
    }
    expect(divergentes).toEqual([]);
  });
});

describe('seg1-01: seletor sobre value no CSS livre', () => {
  const S = A.semSeletorDeValor;

  it('neutraliza [value…] em qualquer forma e mantém a regra', () => {
    expect(S('input[value$="a"]{color:red}')).toBe('input[data-portal-sem-valor$="a"]{color:red}');
    expect(S('input[type=password][VALUE^=x]{b:1}')).toBe(
      'input[type=password][data-portal-sem-valor^=x]{b:1}',
    );
    expect(S('input[ value ~= "a" ]{b:1}')).toBe('input[ data-portal-sem-valor ~= "a" ]{b:1}');
    expect(S('input[*|value="a"]{b:1}')).toBe('input[*|data-portal-sem-valor="a"]{b:1}');
    expect(S('input[|value="a"]{b:1}')).toBe('input[|data-portal-sem-valor="a"]{b:1}');
    expect(S('input[svg|value="a"]{b:1}')).toBe('input[svg|data-portal-sem-valor="a"]{b:1}');
    expect(S('input[/* x */value="a"]{b:1}')).toBe('input[data-portal-sem-valor="a"]{b:1}');
    expect(S('input[va\\lue="a"]{b:1}')).toBe('input[data-portal-sem-valor="a"]{b:1}');
  });

  it('não mexe no que não é seletor de value', () => {
    const intactos = [
      'a[href^="https"]{color:red}',
      'input[data-value="a"]{b:1}',
      'input[valued="a"]{b:1}',
      '.x::after{content:"[value=a]"}',
      "p{background:url('/x[value].png')}",
      'input[name="value"]{b:1}',
      '@media (min-width:1px){.a{b:1}}',
    ];
    for (const css of intactos) expect(S(css), css).toBe(css);
  });

  it('o comentário sai do texto servido (escondia o nome dentro do colchete)', () => {
    expect(S('/* nota */a{b:1}')).toBe('a{b:1}');
  });
});
