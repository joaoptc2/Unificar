/**
 * v3-carga_pdf-02/05: conferirImagens sobre o papel do PDF com o fundo do
 * layout embutido três vezes e o fundo da capa, num processo separado com o MESMO heap da
 * unit (--max-old-space-size=512). Com o defeito (o papel inteiro passava
 * por replace(/[A-Z]+/g, fn) para ter uma cópia em minúsculas), o filho
 * morria com "FATAL ERROR: Reached heap limit"; corrigido, as imagens são
 * achadas sem copiar o papel e o filho responde.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const FILHO = fileURLToPath(new URL('../apoio/conferir-imagens-filho.ts', import.meta.url));

function conferirNoFilho(mb: number) {
  return spawnSync(process.execPath, ['--max-old-space-size=512', '--import', 'tsx', FILHO, String(mb)], {
    encoding: 'utf8',
    timeout: 120_000,
  });
}

describe('conferirImagens com o heap da produção (v3-carga_pdf-02)', () => {
  it('fundo de 5 MB três vezes e fundo da capa de 5 MB (~27 MB de base64): conferido sem derrubar o processo', () => {
    const r = conferirNoFilho(5);
    expect(r.stderr).not.toMatch(/heap/i);
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe('ok 4 4');
  }, 130_000);
});
