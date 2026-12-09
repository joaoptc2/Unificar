/**
 * Limites do sanitizador diante de marcação hostil (achados seg-08 e seg-13
 * da 2ª verificação do piloto):
 *
 *  - aninhamento profundo: a caminhada e a serialização eram recursivas e,
 *    a partir de ~5 000 níveis (25 KB de '<div>'), estouravam a pilha
 *    ("Maximum call stack size exceeded"): erro 500 na gravação e em toda
 *    leitura, inclusive na cópia pública anônima;
 *  - densidade de nós: o parse5 monta a árvore inteira e 8 MB de '<p>a</p>'
 *    passavam dos 512 MB de heap da unit. A conta de nós para a montagem no
 *    teto (HtmlPesadoDemais) — e o teste em processo separado, com o heap da
 *    produção, está em apps/api/test/unidade/sanitizador-heap.test.ts;
 *  - irmãos removidos aos milhares não podem custar tempo quadrático.
 */
import { describe, expect, it } from 'vitest';
import { HtmlPesadoDemais, NOS_HTML_MAX, estimarNos, sanitizarHtml } from '../src';

describe('aninhamento profundo (seg-13)', () => {
  it('20 000 níveis: sanitiza sem estourar a pilha e mantém todos os níveis', () => {
    const fundo = `${'<div>'.repeat(20_000)}x`;
    const s = sanitizarHtml(fundo);
    expect(s.match(/<div>/g)).toHaveLength(20_000);
    expect(s.match(/<\/div>/g)).toHaveLength(20_000);
    expect(s).toContain('>x</div>');
  });

  it('profundo com elementos desembrulhados e atributos filtrados no meio: a mesma decisão nó a nó', () => {
    const nivel = '<section><x-a><span class="ql-size-large" onclick="1">';
    const s = sanitizarHtml(`${nivel.repeat(5_000)}fim`);
    expect(s.match(/<section>/g)).toHaveLength(5_000);
    expect(s.match(/<span class="ql-size-large">/g)).toHaveLength(5_000);
    expect(s).not.toContain('x-a');
    expect(s).not.toContain('onclick');
  });

  it('a forma iterativa dá a mesma saída da recursiva num documento comum', () => {
    const doc =
      '<h1 style="color:red" onmouseover="x">Título</h1><p>a<b>b<i>c</i></b><!-- c --><script>x</script>' +
      '<x-y>des<em>embrulha</em></x-y><a href="javascript:1" target="x">l</a><img src="data:image/png;base64,AA==">' +
      '</p><table><tr><td colspan="2a">1</td></tr></table><template><p>t</p></template>&nbsp;&lt;';
    expect(sanitizarHtml(doc)).toBe(
      '<h1 style="color:red">Título</h1><p>a<b>b<i>c</i></b>des<em>embrulha</em>' +
        '<a href="#" target="_blank" rel="noopener noreferrer">l</a><img src="data:image/png;base64,AA=="></p>' +
        '<table><tbody><tr><td colspan="2">1</td></tr></tbody></table>&nbsp;&lt;',
    );
  });
});

describe('teto de nós (seg-08)', () => {
  it('usada como lista.map(sanitizarHtml): o índice do map não vira teto', () => {
    // um teto opcional como segundo parâmetro recebia o índice (0, 1, 2...)
    // e o primeiro item já passava "do teto" — pego pelos diferenciais
    expect(['<p>a</p>', '<p><b>b</b></p>', '<p>c</p>'].map(sanitizarHtml)).toEqual([
      '<p>a</p>',
      '<p><b>b</b></p>',
      '<p>c</p>',
    ]);
  });

  it('8 MB de <p>a</p> → HtmlPesadoDemais, sem montar a árvore inteira', () => {
    const t0 = performance.now();
    expect(() => sanitizarHtml('<p>a</p>'.repeat(1_048_576))).toThrow(HtmlPesadoDemais);
    expect(performance.now() - t0).toBeLessThan(5_000);
  });

  it('logo abaixo do teto passa; logo acima, não (elementos + textos)', () => {
    const pares = Math.floor(NOS_HTML_MAX / 2) - 10;
    expect(sanitizarHtml('<p>a</p>'.repeat(pares)).length).toBe(pares * 8);
    expect(() => sanitizarHtml('<p>a</p>'.repeat(pares + 20))).toThrow(HtmlPesadoDemais);
  });

  it('milhões de atributos numa tag só: recusado pela estimativa, antes do tokenizador juntá-los', () => {
    const tag = `<p ${Array.from({ length: NOS_HTML_MAX + 1 }, (_, i) => `a${i}`).join(' ')}>x</p>`;
    expect(estimarNos(tag)).toBeGreaterThan(NOS_HTML_MAX);
    expect(() => sanitizarHtml(tag)).toThrow(HtmlPesadoDemais);
  });

  it('nós que o texto não mostra (reconstrução dos elementos de formatação) também contam', () => {
    // 1 000 <b> distintos fechados pelo </div> continuam na lista de formatação
    // ativa: cada '<div>x</div>' seguinte recria os 1 000 (60 KB → 5 milhões de nós)
    const abertos = Array.from({ length: 1_000 }, (_, i) => `<b class="c${i}">`).join('');
    const html = `<div>${abertos}</div>${'<div>x</div>'.repeat(5_000)}`;
    expect(estimarNos(html)).toBeLessThan(20_000); // a estimativa não vê; o parser conta
    const t0 = performance.now();
    expect(() => sanitizarHtml(html)).toThrow(HtmlPesadoDemais);
    expect(performance.now() - t0).toBeLessThan(5_000);
    // controle: com poucas repetições, a saída mostra a multiplicação
    expect(sanitizarHtml(`<div>${abertos}</div>${'<div>x</div>'.repeat(20)}`).match(/<b /g)).toHaveLength(
      21_000,
    );
  });

  it('documentos grandes e legítimos passam: 15 MB de texto, imagem de 16 MB, tabela de 8 000 linhas', () => {
    expect(sanitizarHtml(`<p>${'palavra '.repeat(1_900_000)}</p>`).length).toBeGreaterThan(15_000_000);
    expect(sanitizarHtml(`<p><img src="data:image/png;base64,${'A'.repeat(16_000_000)}"></p>`)).toContain(
      'base64,AAAA',
    );
    const linha = `<tr>${'<td data-row="row-1">12345</td>'.repeat(10)}</tr>`;
    expect(sanitizarHtml(`<table><tbody>${linha.repeat(8_000)}</tbody></table>`)).toContain('<td>12345</td>');
  });

  it('300 mil comentários e 300 mil elementos desembrulhados em tempo linear', () => {
    let t0 = performance.now();
    expect(sanitizarHtml('<!--c-->'.repeat(300_000))).toBe('');
    expect(performance.now() - t0).toBeLessThan(3_000);
    t0 = performance.now();
    expect(sanitizarHtml('<x-a>a</x-a>'.repeat(250_000))).toBe('a'.repeat(250_000));
    expect(performance.now() - t0).toBeLessThan(3_000);
  });
});
