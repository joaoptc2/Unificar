/**
 * Conferência de megapixels do PDF (achado seg-02): toda URL data: de imagem
 * é lida como o navegador a lê — parâmetros no tipo, escapes %XX e espaços no
 * base64 — e o que não dá para medir é recusado, não ignorado. Antes, um
 * style com image-set('data:image/png;x=y;base64,...') ou um base64 com %XX
 * passavam sem contar, e o Chromium decodificava uma imagem de 400 MP.
 */
import { describe, expect, it } from 'vitest';
import { estiloPermitido, sanitizarCssDoLayout, sanitizarHtml } from '@unificar/documentos';
import { ErroPdf } from '../../src/nucleo/documentos/pdf/erros';
import { bytesDosCorposDeImagem, conferirImagens } from '../../src/nucleo/documentos/pdf/imagens';
import { PNG_1PX } from '../apoio/intranet';

const LIMITES = { megapixelsPorImagem: 40, megapixelsNoTotal: 150 };

/** PNG que declara 20 000 × 20 000 no cabeçalho (o image-size lê só o cabeçalho). */
function pngGigante(): Buffer {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4);
  ihdr.writeUInt32BE(20000, 8);
  ihdr.writeUInt32BE(20000, 12);
  ihdr.writeUInt8(8, 16);
  ihdr.writeUInt8(0, 17);
  return Buffer.concat([PNG_1PX.subarray(0, 8), ihdr, PNG_1PX.subarray(33)]);
}

const B64 = pngGigante().toString('base64');
/** O mesmo base64 com o primeiro caractere escrito como %XX (o navegador decodifica antes). */
const B64_ESCAPADO = `%${B64.charCodeAt(0).toString(16)}${B64.slice(1)}`;

const recusa = (html: string) => () => conferirImagens(html, LIMITES);

describe('conferirImagens', () => {
  it('controle: <img> com o PNG gigante → recusado', () => {
    expect(recusa(`<img src="data:image/png;base64,${B64}">`)).toThrow(ErroPdf);
  });

  it('tipo com parâmetro (;x=y) também é contado', () => {
    expect(recusa(`<p style="background-image:image-set('data:image/png;x=y;base64,${B64}' 1x)">`)).toThrow(
      ErroPdf,
    );
    expect(recusa(`a{background:url(data:IMAGE/PNG ; charset=x;base64,${B64})}`)).toThrow(ErroPdf);
  });

  it('escape %XX e espaços no base64 também são contados', () => {
    expect(recusa(`a{background:url('data:image/png;base64,${B64_ESCAPADO}')}`)).toThrow(ErroPdf);
    const comEspacos = B64.replace(/(.{10})/g, '$1 \n');
    expect(recusa(`<img src="data:image/png;base64,${comEspacos}">`)).toThrow(ErroPdf);
  });

  it('imagem que não dá para medir → recusada (antes: ignorada)', () => {
    const lixo = Buffer.from('isto não é uma imagem, mas o navegador poderia tentar').toString('base64');
    expect(recusa(`<img src="data:image/png;base64,${lixo}">`)).toThrow(ErroPdf);
    expect(recusa(`a{b:url('data:image/webp;base64,${lixo}')}`)).toThrow(ErroPdf);
  });

  it('imagens pequenas e texto comum passam; "Data: 09/12/2026, às 10h" não é imagem', () => {
    const r = conferirImagens(
      `<p>Data: 09/12/2026, às 10h. Metadata: x, y</p><img src="data:image/png;base64,${PNG_1PX.toString('base64')}">` +
        `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:">` +
        `<img src="data:image/png;base64,">`,
      LIMITES,
    );
    expect(r.imagens).toBe(1);
    expect(r.megapixels).toBeCloseTo(0.000001);
  });

  it('SVG embutido acima de 2 MB → recusado', () => {
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${' '.repeat(2 * 1024 * 1024)}</svg>`);
    expect(recusa(`<img src="data:image/svg+xml;base64,${svg.toString('base64')}">`)).toThrow(ErroPdf);
  });
});

describe('SVG embutido: o que ele embute também conta (seg-11)', () => {
  const ns = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';
  const comSvg = (corpo: string) =>
    `<p><img src="data:image/svg+xml;base64,${Buffer.from(`<svg ${ns} width="10" height="10">${corpo}</svg>`).toString('base64')}"></p>`;

  it('o PNG de 400 MP dentro de um SVG de 10×10 → recusado, como o mesmo PNG direto', () => {
    expect(recusa(`<img src="data:image/png;base64,${B64}">`)).toThrow(ErroPdf);
    expect(recusa(comSvg(`<image width="10" height="10" href="data:image/png;base64,${B64}"/>`))).toThrow(
      ErroPdf,
    );
    expect(recusa(comSvg(`<image xlink:href="data:image/png;base64,${B64}"/>`))).toThrow(ErroPdf);
    // escondido por entidades do XML: o Chromium decodifica, a conferência também
    expect(recusa(comSvg(`<image href="&#100;ata:image/png;base64,${B64}"/>`))).toThrow(ErroPdf);
  });

  it('formas de esconder outra imagem dentro do SVG → recusadas', () => {
    const svgInterno = Buffer.from(`<svg ${ns}><image href="data:image/png;base64,${B64}"/></svg>`);
    for (const corpo of [
      // SVG dentro de SVG (base64 e %XX)
      `<image href="data:image/svg+xml;base64,${svgInterno.toString('base64')}"/>`,
      `<image href="data:image/svg+xml,%3Csvg%3E%3Cimage href='%64ata:image/png;base64,${B64}'/%3E%3C/svg%3E"/>`,
      // url() com dado, CSS com escape, @import, DTD com entidade própria
      `<rect fill="url(data:image/png;base64,${B64})"/>`,
      `<style>rect{fill:url("\\64 ata:image/png;base64,${B64}")}</style>`,
      `<style>@import "x.css";</style>`,
      `<!DOCTYPE svg [<!ENTITY a "data:image/png;base64,${B64}">]><image href="&a;"/>`,
      // conteúdo HTML e endereços externos
      `<foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><img src="data:image/png;base64,${B64}"/></div></foreignObject>`,
      `<image href="https://exemplo.test/a.png"/>`,
      `<feImage href="x.png"/>`,
      // "data:" solto em qualquer outro atributo
      `<text style="background:image-set('data:image/png;base64,${B64}' 1x)">x</text>`,
    ]) {
      expect(recusa(comSvg(corpo)), corpo.slice(0, 60)).toThrow(ErroPdf);
    }
    // outra codificação (UTF-16) também
    const utf16 = Buffer.from(`\ufeff<svg ${ns}></svg>`, 'utf16le');
    expect(recusa(`<img src="data:image/svg+xml;base64,${utf16.toString('base64')}">`)).toThrow(ErroPdf);
  });

  it('SVG comum passa: gradiente por url(#id), <use href="#id">, imagem pequena embutida (que conta nos megapixels)', () => {
    const r = conferirImagens(
      comSvg(
        '<defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient>' +
          '<circle id="c" r="2"/></defs><rect width="10" height="10" fill="url(#g)" style="fill:url(\'#g\')"/>' +
          `<use href="#c"/><use xlink:href="#c"/><image href="data:image/png;base64,${PNG_1PX.toString('base64')}"/>` +
          '<text>A &amp; B &lt; C</text>',
      ),
      LIMITES,
    );
    expect(r.imagens).toBe(1);
    expect(r.megapixels).toBeCloseTo(0.000001);
  });
});

describe('style e CSS do layout não levam imagem por image-set() (D25)', () => {
  it('estiloPermitido recusa image-set, -webkit-image-set, cross-fade, element, image, src e data:', () => {
    for (const s of [
      "background-image:image-set('data:image/png;x=y;base64,iVBORw0KGgo=' 1x)",
      'background-image:-webkit-image-set("data:image/png;base64,iVBORw0KGgo=" 1x)',
      'background:cross-fade(50%, red, blue)',
      'background:element(#x)',
      'background:image("a.png")',
      'background:src("a.png")',
      'content:"data:x"',
      'background-image: IMAGE-SET( "x" 1x )',
    ]) {
      expect(estiloPermitido(s), s).toBe('');
    }
    // o que o editor grava continua passando
    for (const s of [
      'color: rgb(230, 0, 0);',
      'background-color: #ff0',
      'text-align:center',
      'font-family: Arial',
    ]) {
      expect(estiloPermitido(s)).toBe(s);
    }
    expect(
      sanitizarHtml(`<p style="background-image:image-set('data:image/png;base64,${B64}' 1x)">x</p>`),
    ).toBe('<p>x</p>');
  });

  it('no CSS do layout, image-set() inteiro vira none (já era assim; o %XX no url() é medido pelo PDF)', () => {
    expect(
      sanitizarCssDoLayout(
        ".doc-content{background-image:image-set('data:image/png;x=y;base64,iVBORw0KGgo=' 1x)}",
      ),
    ).toBe('.doc-content{background-image:none}');
    // o url('data:image/png;base64,%XX...') continua (é imagem interna); quem barra é a conferência do PDF
    const css = sanitizarCssDoLayout(`a{background:url('data:image/png;base64,${B64_ESCAPADO}')}`);
    expect(recusa(css)).toThrow(ErroPdf);
  });
});

describe('fim do corpo das imagens data: (§21.6, sondas ao vivo)', () => {
  /** O que o scanner fazia antes: caractere a caractere até aspas, parêntese ou tag. */
  function corposCaractereACaractere(html: string): number {
    const fins = new Set(['"', "'", '(', ')', '<', '>']);
    let total = 0;
    const re = /data:image\/png;base64,/g;
    for (let m = re.exec(html); m; m = re.exec(html)) {
      let fim = m.index + m[0].length;
      while (fim < html.length && !fins.has(html[fim]!)) fim++;
      total += fim - (m.index + m[0].length);
      re.lastIndex = fim;
    }
    return total;
  }

  it('o mesmo fim de antes, sorteado (aspas, apóstrofo, parênteses, tags, fim do texto, corpo vazio)', () => {
    const pedacos = ['"', "'", '(', ')', '<', '>', ' ', 'AAAA', 'b+/=', '\n', 'data:image/png;base64,', 'x'];
    let semente = 7;
    const sorteio = () => (semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let n = 0; n < 2000; n++) {
      let html = '';
      const partes = 1 + Math.floor(sorteio() * 30);
      for (let k = 0; k < partes; k++) html += pedacos[Math.floor(sorteio() * pedacos.length)];
      expect(bytesDosCorposDeImagem(html), JSON.stringify(html)).toBe(corposCaractereACaractere(html));
    }
  });

  it('cabeçalho com uma imagem de 10 MB: a busca do fim leva menos da metade do laço caractere a caractere', () => {
    const corpo = 'QUFB'.repeat(2_500_000);
    const html = `<p>Cabeçalho</p><img src="data:image/png;base64,${corpo}" alt="x">`;
    const tempo = (f: () => number) => {
      let melhor = Infinity;
      for (let i = 0; i < 3; i++) {
        const t = performance.now();
        expect(f()).toBe(corpo.length);
        melhor = Math.min(melhor, performance.now() - t);
      }
      return melhor;
    };
    const antes = tempo(() => corposCaractereACaractere(html));
    const agora = tempo(() => bytesDosCorposDeImagem(html));
    expect(agora, `${agora.toFixed(1)} ms contra ${antes.toFixed(1)} ms`).toBeLessThan(antes / 2);
  });
});
