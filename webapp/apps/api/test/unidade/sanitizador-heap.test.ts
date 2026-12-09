/**
 * seg-08: uma única gravação de marcação densa (8 MB de '<p>a</p>') esgotava
 * os 512 MB de heap da unit (--max-old-space-size=512, unificar-webapp.service)
 * e derrubava o processo inteiro da API, com todos os pedidos em andamento.
 * O teste roda o sanitizador num processo separado com o MESMO heap: com o
 * defeito, o filho morre ("FATAL ERROR: Reached heap limit", código ≠ 0);
 * corrigido, a montagem para no teto de nós e o filho responde "recusado".
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const FILHO = fileURLToPath(new URL('../apoio/sanitizar-filho.ts', import.meta.url));

function sanitizarNoFilho(mb: number) {
  return spawnSync(process.execPath, ['--max-old-space-size=512', '--import', 'tsx', FILHO, String(mb)], {
    encoding: 'utf8',
    timeout: 120_000,
  });
}

describe('sanitizador com o heap da produção (seg-08)', () => {
  it('8 MB de <p>a</p> com 512 MB de heap: recusado, sem derrubar o processo', () => {
    const r = sanitizarNoFilho(8);
    expect(r.stderr).not.toMatch(/heap/i);
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe('recusado');
  }, 130_000);

  it('controle: 1 MB de <p>a</p> passa', () => {
    const r = sanitizarNoFilho(1);
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe(`ok ${1_048_576}`);
  }, 130_000);
});
