/**
 * O reenvio em massa calcula os bcrypt dois de cada vez (porte-rh.md §17.6:
 * em série, 800 contas levavam ~190 s, perto dos 300 s do Nginx). Aqui o
 * auxiliar: nunca mais que o limite ao mesmo tempo, todos os itens uma vez,
 * a falha de um rejeita.
 */
import { describe, expect, it } from 'vitest';
import { emParalelo, HASHES_SIMULTANEOS } from '../../src/modulos/rh/acessos';

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('emParalelo (bcrypt do reenvio)', () => {
  it('no máximo o limite ao mesmo tempo, cada item uma vez', async () => {
    let agora = 0;
    let pico = 0;
    const feitos: number[] = [];
    await emParalelo([...Array(25).keys()], HASHES_SIMULTANEOS, async (i) => {
      agora++;
      pico = Math.max(pico, agora);
      await esperar(2 + (i % 3));
      feitos.push(i);
      agora--;
    });
    expect(HASHES_SIMULTANEOS).toBe(2);
    expect(pico).toBe(2);
    expect(feitos.sort((a, b) => a - b)).toEqual([...Array(25).keys()]);
  });

  it('lista vazia e limite maior que a lista', async () => {
    let n = 0;
    await emParalelo([], 2, async () => void n++);
    await emParalelo([1], 4, async () => void n++);
    expect(n).toBe(1);
  });

  it('a falha de um item rejeita', async () => {
    await expect(
      emParalelo([1, 2, 3], 2, async (i) => {
        if (i === 2) throw new Error('falhou');
        await esperar(1);
      }),
    ).rejects.toThrow('falhou');
  });
});
