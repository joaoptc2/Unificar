/**
 * Processo filho do teste de heap de conferirImagens (v3-carga_pdf-02/05,
 * test/unidade/imagens-heap.test.ts): um papel com um "fundo" PNG de N MB
 * embutido três vezes (como o papel do PDF escreve o fundo do layout) e
 * outro de N MB no fundo da capa — o layout da reprodução, os dois no teto
 * de 5 MB do cadastro —,
 * conferido com o heap que a unit da produção dá ao Node
 * (--max-old-space-size=512). Com o defeito, o replace(/[A-Z]+/g, fn) sobre
 * o papel inteiro juntava cada pedaço maiúsculo do base64 num FixedArray e o
 * processo morria com "FATAL ERROR: Reached heap limit" antes de responder.
 */
import { randomBytes } from 'node:crypto';
import { conferirImagens } from '../../src/nucleo/documentos/pdf/imagens';

const mb = Number(process.argv[2] ?? 10);
const ihdr = Buffer.alloc(25);
ihdr.writeUInt32BE(13, 0);
ihdr.write('IHDR', 4, 'latin1');
ihdr.writeUInt32BE(1000, 8);
ihdr.writeUInt32BE(1000, 12);
ihdr[16] = 8;
ihdr[17] = 2;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  ihdr,
  randomBytes(Math.round(mb * 1_048_576)),
]);
const uri = `data:image/png;base64,${png.toString('base64')}`;
const capa = `data:image/png;base64,${Buffer.concat([png.subarray(0, 33), randomBytes(png.length - 33)]).toString('base64')}`;
const papel =
  `<style>.sheet-body{background:url(${uri})}.sheet-cover{background:url(${capa})}` +
  `.doc-page{background-image:url(${uri})}</style>` +
  `<div class="doc-bg-fixed"><img src="${uri}" alt=""></div><p>Texto do documento</p>`;
const r = conferirImagens(papel, { megapixelsPorImagem: 40, megapixelsNoTotal: 150 });
process.stdout.write(`ok ${r.imagens} ${r.megapixels}\n`);
