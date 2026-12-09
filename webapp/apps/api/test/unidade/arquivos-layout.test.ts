/**
 * Imagens do layout embutidas no PDF como data: (nucleo/documentos/arquivos.ts,
 * docs/piloto-intranet.md §5.3, "Assets do próprio sistema"): só de
 * uploads/layouts ou uploads/intranet, pelo caminho canônico, sem "..", sem
 * link simbólico, até 5 MB e com o tipo conferido pelos bytes. Qualquer outra
 * coisa vira '' — a imagem some do PDF, nunca vira leitura de outro arquivo.
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Config } from '../../src/config';
import { dataUriDoUpload, tipoPelosBytes } from '../../src/nucleo/documentos/arquivos';
import { PNG_1PX } from '../apoio/intranet';

let raiz: string;
let fora: string;
let config: Config;

beforeAll(async () => {
  raiz = await mkdtemp(join(tmpdir(), 'unificar-up-'));
  fora = await mkdtemp(join(tmpdir(), 'unificar-fora-'));
  await mkdir(join(raiz, 'layouts'));
  await mkdir(join(raiz, 'intranet'));
  await mkdir(join(raiz, 'rh'));
  await writeFile(join(raiz, 'layouts', 'logo_a.png'), PNG_1PX);
  await writeFile(join(raiz, 'intranet', 'img.png'), PNG_1PX);
  await writeFile(join(raiz, 'rh', 'foto.png'), PNG_1PX);
  await writeFile(join(raiz, 'layouts', 'falso.png'), '<?php echo 1;');
  await writeFile(
    join(raiz, 'layouts', 'grande.png'),
    Buffer.concat([PNG_1PX, Buffer.alloc(5 * 1024 * 1024)]),
  );
  await writeFile(join(fora, 'segredo.png'), PNG_1PX);
  await symlink(join(fora, 'segredo.png'), join(raiz, 'layouts', 'link.png'));
  config = { UPLOADS_DIR: raiz } as Config;
});

afterAll(async () => {
  await rm(raiz, { recursive: true, force: true });
  await rm(fora, { recursive: true, force: true });
});

describe('dataUriDoUpload', () => {
  it('embute PNG de uploads/layouts e uploads/intranet', async () => {
    const esperado = `data:image/png;base64,${PNG_1PX.toString('base64')}`;
    expect(await dataUriDoUpload(config, 'uploads/layouts/logo_a.png')).toBe(esperado);
    expect(await dataUriDoUpload(config, '/uploads/intranet/img.png')).toBe(esperado);
  });

  it('recusa outra pasta, "..", link simbólico, arquivo oculto, falso, grande e inexistente', async () => {
    for (const c of [
      'uploads/rh/foto.png',
      'uploads/layouts/../rh/foto.png',
      'uploads/layouts/..%2frh/foto.png',
      'uploads/layouts/link.png',
      'uploads/layouts/.oculto.png',
      'uploads/layouts/falso.png',
      'uploads/layouts/grande.png',
      'uploads/layouts/nao_existe.png',
      '/etc/passwd',
      'file:///etc/passwd',
      `${raiz}/layouts/logo_a.png`,
      'http://127.0.0.1/uploads/layouts/logo_a.png',
      '',
    ]) {
      expect(await dataUriDoUpload(config, c), c).toBe('');
    }
  });

  it('sem UPLOADS_DIR, nada é embutido', async () => {
    expect(await dataUriDoUpload({} as Config, 'uploads/layouts/logo_a.png')).toBe('');
  });

  it('tipo pelos bytes, não pela extensão', () => {
    expect(tipoPelosBytes(PNG_1PX)).toBe('png');
    expect(tipoPelosBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpg');
    expect(tipoPelosBytes(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]))).toBe(
      'webp',
    );
    expect(tipoPelosBytes(Buffer.from('GIF89a'))).toBeNull();
    expect(tipoPelosBytes(Buffer.from('<svg/>'))).toBeNull();
  });

  it('PNG e JPEG degenerados: a mesma decisão da libmagic do PHP (fid-10)', () => {
    const assinatura = PNG_1PX.subarray(0, 8);
    // recusados pelo mime_content_type (application/octet-stream / text/plain)
    expect(tipoPelosBytes(assinatura)).toBeNull();
    expect(tipoPelosBytes(Buffer.concat([assinatura, Buffer.alloc(200)]))).toBeNull();
    expect(
      tipoPelosBytes(Buffer.concat([assinatura, Buffer.from('\0\0\0\x04CgBI'), Buffer.alloc(20)])),
    ).toBeNull();
    expect(
      tipoPelosBytes(Buffer.concat([assinatura, Buffer.from('\0\0\0\x0cIHDR'), Buffer.alloc(20)])),
    ).toBeNull();
    expect(tipoPelosBytes(Buffer.from([0xff, 0xd8, 0xff]))).toBeNull();
    expect(tipoPelosBytes(Buffer.from([0xff, 0xd8, 0x00, 0x00]))).toBeNull();
    // aceitos (image/png, image/jpeg)
    expect(tipoPelosBytes(PNG_1PX.subarray(0, 16))).toBe('png');
    expect(tipoPelosBytes(Buffer.concat([PNG_1PX.subarray(0, 16), Buffer.alloc(2)]))).toBe('png');
    expect(tipoPelosBytes(Buffer.from([0xff, 0xd8, 0xff, 0x00]))).toBe('jpg');
    expect(tipoPelosBytes(Buffer.from([0xff, 0xd8, 0xff, 0x01]))).toBe('jpg');
  });
});
