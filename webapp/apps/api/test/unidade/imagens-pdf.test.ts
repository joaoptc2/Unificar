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
import { conferirImagens } from '../../src/nucleo/documentos/pdf/imagens';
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
