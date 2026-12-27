/**
 * Leitor MIME da caixa pessoal sem custo quadrático (docs/porte-meu-espaco.md,
 * "Revisão, rodada 1", carga1-01). `htmlParaTexto` e `endereco` usavam regex
 * com retrocesso quadrático — 560 KB de "<style>" paravam o laço de eventos
 * da API por 8 s; um From com 64 000 "<", por 1,4 s. Aqui:
 *
 *  - entradas hostis de 2 MiB (e o From de 64 000 "<") terminam rápido;
 *  - o resultado é IGUAL ao das regex antigas em milhares de entradas
 *    sorteadas (mesmo comportamento, só sem o custo).
 */
import { describe, expect, it } from 'vitest';
import { semTagsPhp } from '@unificar/documentos';
import { trimPhp } from '@unificar/shared';
import { decodeCabecalho, endereco, htmlParaTexto, lerMensagem } from '../../src/modulos/meu/email/mime';
import { decodificarEntidadesPhp } from '../../src/nucleo/email/mensagem';

const MIB = 1_048_576;

/** As versões com regex, como estavam (a referência de comportamento). */
function enderecoAntigo(d: string): { nome: string; email: string } | null {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/s.exec(d);
  return m ? { nome: m[1]!, email: m[2]! } : null;
}
function tirarScriptEstiloAntigo(h: string): string {
  return h.replace(/<(script|style)\b[^>]*>.*?<\/\1>/gis, '');
}
function liAntigo(h: string): string {
  return h.replace(/<li\b[^>]*>/gi, '• ');
}

function medir<T>(f: () => T): { ms: number; r: T } {
  const t = performance.now();
  const r = f();
  return { ms: performance.now() - t, r };
}

/** Gerador determinístico (os casos se repetem a cada execução). */
function sorteador(semente: number) {
  let x = semente >>> 0;
  return (n: number) => {
    x = (Math.imul(x, 1_664_525) + 1_013_904_223) >>> 0;
    return x % n;
  };
}

describe('carga1-01: entradas hostis terminam em tempo linear', () => {
  it('2 MiB de "<style>" sem fechamento no corpo só HTML: lerMensagem em menos de 1 s', () => {
    const corpo = '<style>'.repeat(Math.floor((2 * MIB) / 7));
    const bruto = `From: a <a@example.com>\r\nContent-Type: text/html\r\n\r\n${corpo}`;
    const { ms, r } = medir(() => lerMensagem(bruto));
    expect(ms).toBeLessThan(1_000);
    expect(r.html.length).toBe(corpo.length);
  });

  it('2 MiB de "<script x" sem ">", de "<li " e de "<br " também', () => {
    for (const pedaco of ['<script x', '<li ', '<br ', '<scr', '</style', '<style></scrip']) {
      const html = pedaco.repeat(Math.floor((2 * MIB) / pedaco.length));
      const { ms } = medir(() => htmlParaTexto(html));
      expect(ms, pedaco).toBeLessThan(1_000);
    }
  });

  it('From com 64 000 "<" (e 64 000 "<a" e "<>"): endereco em menos de 200 ms', () => {
    for (const v of [
      '<'.repeat(64_000),
      '<a'.repeat(64_000),
      '<>'.repeat(64_000) + '<x>',
      ' <'.repeat(64_000) + '>',
    ]) {
      const { ms } = medir(() => endereco(v));
      expect(ms).toBeLessThan(200);
    }
  });

  it('controle: HTML normal de 2 MiB com <style> fechado vira texto', () => {
    const html = '<style>p{color:red}</style><p>linha</p>'.repeat(Math.floor((2 * MIB) / 40));
    const { ms, r } = medir(() => htmlParaTexto(html));
    expect(ms).toBeLessThan(2_000);
    expect(r.startsWith('linha')).toBe(true);
    expect(r).not.toContain('color');
  });
});

describe('carga1-01: o mesmo resultado das regex antigas', () => {
  const PECAS_HTML = [
    '<script>',
    '<SCRIPT type="x">',
    '</script>',
    '</SCRIPT>',
    '<style>',
    '<Style media=x>',
    '</style>',
    '</sTyle>',
    '<scripts>',
    '<script-x>',
    '<li>',
    '<LI class="a">',
    '<lia>',
    '<li',
    '>',
    '<',
    'a',
    ' ',
    '\n',
    'texto',
    '</li>',
    '<br/>',
  ];
  const PECAS_END = ['<', '>', 'a', ' ', '\t', '\n', '"', "'", 'Nome', 'x@example.com', '<<', '>>', 'é'];

  it('htmlParaTexto: script/style e <li> em 4 000 entradas sorteadas', () => {
    const sortear = sorteador(20261227);
    for (let k = 0; k < 4_000; k++) {
      const n = 1 + sortear(24);
      let h = '';
      for (let j = 0; j < n; j++) h += PECAS_HTML[sortear(PECAS_HTML.length)];
      // A sequência antiga, passo a passo, e o mesmo fim (strip_tags, entidades, trim).
      let antigo = tirarScriptEstiloAntigo(h);
      antigo = antigo.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n');
      antigo = liAntigo(antigo);
      expect(htmlParaTexto(h), JSON.stringify(h)).toBe(posTroca(antigo));
    }
  });

  it('endereco: 6 000 valores sorteados', () => {
    const sortear = sorteador(1234567);
    for (let k = 0; k < 6_000; k++) {
      const n = sortear(14);
      let v = '';
      for (let j = 0; j < n; j++) v += PECAS_END[sortear(PECAS_END.length)];
      const d = decodeCabecalho(v);
      const antigo = enderecoAntigo(d);
      const aparar = (t: string) => t.replace(/^[ \t"']+|[ \t"']+$/g, '');
      const esperado = antigo
        ? { nome: aparar(antigo.nome), email: trimPhp(antigo.email) }
        : { nome: '', email: aparar(d) };
      expect(endereco(v), JSON.stringify(v)).toEqual(esperado);
    }
  });
});

/** O resto de htmlParaTexto depois das trocas (strip_tags, entidades, quebras, trim), para comparar com a sequência antiga. */
function posTroca(t: string): string {
  let r = semTagsPhp(t);
  r = decodificarEntidadesPhp(r);
  r = r.replace(/\n{3,}/g, '\n\n');
  return trimPhp(r);
}
