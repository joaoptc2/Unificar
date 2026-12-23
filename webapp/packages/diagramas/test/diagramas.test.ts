/**
 * Unidade do pacote de diagramas: as propriedades que valem sem o PHP (o
 * diferencial byte a byte contra o PHP 8.3 e 8.4 está em
 * apps/api/test/diferencial/planejamento-diagramas.test.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  codificarDiagrama,
  decodificarDiagrama,
  decodificarJson,
  deJs,
  diagramaEmBranco,
  ehArray,
  miniaturaDoDiagrama,
  nomeArquivoServidor,
  numeroBr,
  roundPhp,
  svgDoDiagrama,
  validarDiagrama,
  validarModelo,
} from '../src/index';

describe('JSON v1', () => {
  it('lê inválido, vazio e fundo demais como o diagrama em branco', () => {
    const branco = codificarDiagrama(diagramaEmBranco());
    expect(codificarDiagrama(decodificarDiagrama(''))).toBe(branco);
    expect(codificarDiagrama(decodificarDiagrama('{'))).toBe(branco);
    expect(codificarDiagrama(decodificarDiagrama('['.repeat(40) + ']'.repeat(40)))).toBe(branco);
  });

  it('normaliza nós e arestas e o texto canônico relido é o mesmo', () => {
    const d = validarDiagrama(
      deJs({
        nodes: [
          { id: 'a', type: 'start', x: '10.456', y: 5, text: 'Início' },
          { id: 'a', type: 'xyz', x: 1e9, y: -3, text: 'b\r\nc' },
        ],
        edges: [
          { from: 'a', to: 'n1', label: 'sim' },
          { from: 'a', to: 'nao-existe' },
        ],
      }),
    );
    expect(d.nodes.map((n) => n.id)).toEqual(['a', 'n1']);
    expect(d.nodes[0]!.x).toBe(10.46);
    expect(d.nodes[1]!.type).toBe('process');
    expect(d.nodes[1]!.x).toBe(100000);
    expect(d.nodes[1]!.text).toBe('b\nc');
    expect(d.edges).toHaveLength(1);
    const texto = codificarDiagrama(d);
    expect(codificarDiagrama(decodificarDiagrama(texto))).toBe(texto);
  });

  it('json_decode: profundidade 32 aceita 31 níveis', () => {
    expect(decodificarJson('['.repeat(31) + ']'.repeat(31), 32)).toBeDefined();
    expect(decodificarJson('['.repeat(32) + ']'.repeat(32), 32)).toBeUndefined();
    const v = decodificarJson('{"1":2}', 32);
    expect(v !== undefined && ehArray(v) && v.ler(1)).toBe(2);
  });
});

describe('SVG e miniatura', () => {
  it('escapa texto e não põe link na miniatura', () => {
    const d = validarDiagrama(deJs({ nodes: [{ id: 'n1', text: '<b>&"', link: 'https://example.com/a' }] }));
    const svg = svgDoDiagrama(d, { id: 'x' });
    expect(svg).toContain('&lt;b&gt;&amp;&quot;');
    expect(svg).toContain('href="https://example.com/a"');
    expect(miniaturaDoDiagrama(d, 7)).not.toContain('href=');
  });
});

describe('PHP', () => {
  it('round do 8.3 e do 8.4 diferem onde o PHP difere', () => {
    // conferido nos dois binários: 24.57 no 8.3, 24.56 no 8.4
    expect(roundPhp(24.564999999999998, 2, { versao: '8.3' })).toBe(24.57);
    expect(roundPhp(24.564999999999998, 2, { versao: '8.4' })).toBe(24.56);
    expect(roundPhp(1.005, 2, { versao: '8.4' })).toBe(1.01);
  });

  it('número em formato brasileiro e nome de arquivo', () => {
    expect(numeroBr(1234.5)).toBe('1.234,50');
    expect(numeroBr(-0.001)).toBe('0,00');
    expect(nomeArquivoServidor('Fluxo de Admissão', 'svg')).toBe('fluxo-de-admissao.svg');
    expect(nomeArquivoServidor('***', 'json')).toBe('diagrama.json');
  });

  it('modelos: recusa sem itens e normaliza o quadro', () => {
    expect(validarModelo('plan', '{"items":[]}')).toEqual({
      erro: 'Informe ao menos um item (objetivo/meta/ação) no modelo de plano.',
    });
    const r = validarModelo('board', '{"columns":[{"name":"A","wip_limit":"3"}]}');
    expect('json' in r && JSON.parse(r.json)).toEqual({
      kind: 'kanban',
      columns: [{ name: 'A', wip_limit: 3 }],
      labels: [],
      points: false,
    });
  });
});
