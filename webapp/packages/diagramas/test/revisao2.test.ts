/**
 * Regressões da revisão, rodada 2, no pacote (docs/porte-planejamento.md, "Revisão, rodada 2"):
 * seg2-01 (etiquetas em tempo linear), fid2-02 (id com "\n" final, como o PCRE) e carga2-03
 * (o piso da miniatura conta as linhas do texto).
 */
import { describe, expect, it } from 'vitest';
import {
  ArrayPhp,
  MINIATURA_MAX_BYTES,
  codificarDiagrama,
  decodificarDiagrama,
  deJs,
  idDiagrama,
  listaEtiquetas,
  miniaturaDoDiagrama,
  pisoDaMiniatura,
  svgDoDiagrama,
  validarDiagrama,
} from '../src';

/** plan_labels_list como o PHP escreve (in_array e array_slice no fim). */
function etiquetasDoPhp(partes: string[]): string[] {
  const out: string[] = [];
  for (const p of partes) {
    const t = p.trim();
    if (t !== '' && [...t].length <= 40 && !out.includes(t)) out.push(t);
  }
  return out.slice(0, 30);
}

describe('seg2-01: listaEtiquetas', () => {
  it('199 mil caracteres com 49 mil partes distintas: linear (antes, ~4 s) e o mesmo resultado do PHP', () => {
    const partes = Array.from({ length: 49_397 }, (_, i) => i.toString(36));
    const texto = partes.join(',');
    expect(texto.length).toBeGreaterThan(190_000);
    const t0 = performance.now();
    const r = listaEtiquetas(texto);
    const ms = performance.now() - t0;
    expect(r).toEqual(etiquetasDoPhp(partes));
    expect(r).toHaveLength(30);
    expect(ms).toBeLessThan(150);
    // o gabarito acima é quadrático como o PHP (in_array em todas as partes, PDP24): sozinho leva
    // segundos e, com a máquina carregada, passava dos 5 s padrão do vitest — o teto medido é o
    // de listaEtiquetas (150 ms), não o do gabarito
  }, 60_000);

  it('repetidas, longas e vazias antes das 30 distintas: as mesmas do PHP', () => {
    const partes = ['a', ' a ', '', 'x'.repeat(41), 'b', ...Array.from({ length: 40 }, (_, i) => `e${i}`)];
    expect(listaEtiquetas(partes.join(','))).toEqual(etiquetasDoPhp(partes));
    expect(listaEtiquetas(deJs(partes))).toEqual(etiquetasDoPhp(partes));
  });
});

describe('fid2-02: o id com "\\n" final (o `$` do PCRE sem D)', () => {
  it('aceita "a\\n" e 40 caracteres + "\\n", recusa "a\\n\\n", e mantém as conexões', () => {
    expect(idDiagrama('a\n')).toBe('a\n');
    expect(idDiagrama(`${'x'.repeat(40)}\n`)).toBe(`${'x'.repeat(40)}\n`);
    expect(idDiagrama('a\n\n')).toBe('');
    expect(idDiagrama(`${'x'.repeat(41)}`)).toBe('');
    const d = validarDiagrama(
      deJs({
        nodes: [{ id: 'a\n', type: 'process' }, { id: 'b' }],
        edges: [{ id: 'e\n', from: 'a\n', to: 'b' }],
      }),
    );
    expect(d.nodes.map((n) => n.id)).toEqual(['a\n', 'b']);
    expect(d.edges).toHaveLength(1);
    // relido do texto canônico (o que o PHP gravaria), continua igual
    const relido = decodificarDiagrama(codificarDiagrama(d));
    expect(relido.nodes[0]!.id).toBe('a\n');
    expect(relido.edges).toHaveLength(1);
  });
});

describe('carga2-03: o piso da miniatura conta as linhas do texto', () => {
  it('120 nós de texto longo em caixas estreitas: nula sem desenhar (antes, ~1 s de desenho)', () => {
    const nodes = Array.from({ length: 120 }, (_, i) => ({
      id: `n${i}`,
      type: 'process',
      x: (i % 12) * 30,
      y: Math.floor(i / 12) * 30,
      w: 10,
      h: 10,
      text: `${'W'.repeat(1990)}${i}`,
    }));
    const d = validarDiagrama(deJs({ nodes, edges: [] }));
    expect(pisoDaMiniatura(d)).toBeGreaterThan(MINIATURA_MAX_BYTES);
    const t0 = performance.now();
    expect(miniaturaDoDiagrama(d, 1)).toBeNull();
    expect(performance.now() - t0).toBeLessThan(400);
  });

  it('o piso fica abaixo do tamanho real (a miniatura dos diagramas comuns não muda)', () => {
    for (const largura of [10, 60, 160, 400]) {
      const d = validarDiagrama(
        deJs({
          nodes: Array.from({ length: 30 }, (_, i) => ({
            id: `n${i}`,
            type: i % 2 ? 'decision' : 'lane',
            w: largura,
            h: 40 + i,
            text: `Etapa ${i} com algumas palavras para quebrar`.repeat(1 + (i % 3)),
          })),
          edges: [],
        }),
      );
      const svg = svgDoDiagrama(d, { thumb: true, links: false, id: 'pdt1' });
      expect(pisoDaMiniatura(d)).toBeLessThanOrEqual(Buffer.byteLength(svg));
      const m = miniaturaDoDiagrama(d, 1);
      expect(m).toBe(Buffer.byteLength(svg) > MINIATURA_MAX_BYTES ? null : svg);
    }
    expect(new ArrayPhp().tamanho).toBe(0);
  });
});
