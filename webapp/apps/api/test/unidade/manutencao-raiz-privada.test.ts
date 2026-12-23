/**
 * A raiz privada da Manutenção no serviço de arquivos do núcleo
 * (docs/porte-manutencao.md DM4, XM4): a foto nova da OS vai para
 * <STORAGE_DIR>/uploads/manutencao/<sub>, nunca para a pasta pública; sem
 * STORAGE_DIR não há destino (a foto é recusada); a leitura procura primeiro
 * na raiz privada e depois na pública (as fotos que o PHP gravou continuam
 * abrindo); subpasta e token com caminho são recusados.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERFIL_MANUTENCAO } from '../../src/nucleo/arquivos/perfis';
import { caminhoDoToken, destinoDoEnvio, raizesDaConfig } from '../../src/nucleo/arquivos/raizes';

let pasta: string;

beforeAll(() => {
  pasta = mkdtempSync(join(tmpdir(), 'man7-raiz-'));
});
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

const gravar = (relativo: string, conteudo = 'x') => {
  const caminho = join(pasta, relativo);
  mkdirSync(dirname(caminho), { recursive: true });
  writeFileSync(caminho, conteudo);
  return caminho;
};

describe('raiz privada da Manutenção', () => {
  it('o destino é a pasta privada, com o token <sub>/<nome>', () => {
    const raizes = raizesDaConfig({
      UPLOADS_DIR: join(pasta, 'uploads'),
      STORAGE_DIR: join(pasta, 'storage'),
    });
    const d = destinoDoEnvio(PERFIL_MANUTENCAO, raizes, { sub: 'os_photos' })!;
    expect(d.pasta).toBe(join(pasta, 'storage/uploads/manutencao/os_photos'));
    expect(d.token('a.png')).toBe('os_photos/a.png');
    expect(destinoDoEnvio(PERFIL_MANUTENCAO, raizes, { sub: '../rh' })).toBeNull();
    expect(destinoDoEnvio(PERFIL_MANUTENCAO, raizes, { sub: 'a/b' })).toBeNull();
  });

  it('sem STORAGE_DIR não há destino, mesmo com a pasta pública', () => {
    const raizes = raizesDaConfig({ UPLOADS_DIR: join(pasta, 'uploads'), STORAGE_DIR: '' });
    expect(destinoDoEnvio(PERFIL_MANUTENCAO, raizes, { sub: 'os_photos' })).toBeNull();
  });

  it('a leitura prefere a raiz privada e ainda acha as fotos antigas na pública', async () => {
    const raizes = raizesDaConfig({
      UPLOADS_DIR: join(pasta, 'uploads'),
      STORAGE_DIR: join(pasta, 'storage'),
    });
    const privada = gravar('storage/uploads/manutencao/os_photos/nova.png', 'privada');
    const antiga = gravar('uploads/manutencao/os_photos/antiga.png', 'publica');
    gravar('uploads/manutencao/os_photos/nova.png', 'sombra');
    expect(await caminhoDoToken(PERFIL_MANUTENCAO, raizes, 'os_photos/nova.png')).toBe(privada);
    expect(await caminhoDoToken(PERFIL_MANUTENCAO, raizes, 'os_photos/antiga.png')).toBe(antiga);
    for (const ruim of [
      '../rh/documents/x.pdf',
      '/etc/passwd',
      'os_photos/../../x',
      'os_photos\\x.png',
      '',
    ]) {
      expect(await caminhoDoToken(PERFIL_MANUTENCAO, raizes, ruim), ruim).toBeNull();
    }
  });
});
