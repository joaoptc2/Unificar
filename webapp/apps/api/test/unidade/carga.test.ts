/**
 * Barreiras de carga das páginas pesadas de documento (seg-03, seg-04,
 * pdf-03): cache de sanitizados com sanitização única por versão, vagas com
 * fila curta e teto por pessoa.
 */
import { describe, expect, it } from 'vitest';
import {
  CacheDeSanitizados,
  CargaDeDocumentos,
  Lotado,
  PorChave,
  Vagas,
} from '../../src/nucleo/documentos/carga';

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('CacheDeSanitizados', () => {
  it('a mesma versão é sanitizada uma vez, inclusive com 20 pedidos simultâneos', async () => {
    let leituras = 0;
    const cache = new CacheDeSanitizados(1024 * 1024, (h) => h.toUpperCase());
    const ler = async () => {
      leituras++;
      await espera(20);
      return 'abc';
    };
    const r = await Promise.all(Array.from({ length: 20 }, () => cache.obter('d:1:1', ler)));
    expect(new Set(r)).toEqual(new Set(['ABC']));
    expect([leituras, cache.sanitizacoes]).toEqual([1, 1]);
    // depois, nem lê o banco
    expect(await cache.obter('d:1:1', ler)).toBe('ABC');
    expect(leituras).toBe(1);
    // outra versão (outra chave): lê e sanitiza de novo
    expect(await cache.obter('d:1:2', ler)).toBe('ABC');
    expect([leituras, cache.sanitizacoes]).toEqual([2, 2]);
  });

  it('LRU com teto em bytes; item que tomaria mais de metade do cache não entra', async () => {
    const cache = new CacheDeSanitizados(100, (h) => h); // 2 bytes por caractere: 50 caracteres
    await cache.obter('a', async () => 'x'.repeat(20));
    await cache.obter('b', async () => 'y'.repeat(20));
    expect([cache.tem('a'), cache.tem('b')]).toEqual([true, true]);
    await cache.obter('a', async () => 'nunca'); // usa "a": "b" vira o mais antigo
    await cache.obter('c', async () => 'z'.repeat(20));
    expect([cache.tem('a'), cache.tem('b'), cache.tem('c')]).toEqual([true, false, true]);
    expect(await cache.obter('grande', async () => 'g'.repeat(30))).toBe('g'.repeat(30));
    expect(cache.tem('grande')).toBe(false);
    expect(cache.estado().bytes).toBeLessThanOrEqual(100);
  });

  it('falha na leitura não fica no cache nem trava os próximos', async () => {
    const cache = new CacheDeSanitizados(1000, (h) => h);
    await expect(
      cache.obter('x', async () => {
        throw new Error('banco fora');
      }),
    ).rejects.toThrow('banco fora');
    expect(await cache.obter('x', async () => 'ok')).toBe('ok');
  });
});

describe('Vagas e PorChave', () => {
  it('vagas tomadas → fila; fila cheia → Lotado na hora; espera vencida → Lotado', async () => {
    const v = new Vagas(1, 1, 50);
    const a = await v.entrar();
    const b = v.entrar(); // vai para a fila
    await expect(v.entrar()).rejects.toBeInstanceOf(Lotado); // fila cheia
    a();
    const liberarB = await b;
    expect(v.estado()).toEqual({ ocupadas: 1, naFila: 0 });
    const c = v.entrar();
    await expect(c).rejects.toBeInstanceOf(Lotado); // esperou 50 ms e desistiu
    liberarB();
    liberarB(); // liberar duas vezes não devolve duas vagas
    expect(v.estado()).toEqual({ ocupadas: 0, naFila: 0 });
  });

  it('teto por chave', () => {
    const p = new PorChave(2);
    const a1 = p.tentar('pessoa:1')!;
    const a2 = p.tentar('pessoa:1')!;
    expect(p.tentar('pessoa:1')).toBeNull();
    expect(p.tentar('pessoa:2')).not.toBeNull();
    a1();
    a1();
    expect(p.quantos('pessoa:1')).toBe(1);
    a2();
    expect(p.quantos('pessoa:1')).toBe(0);
  });

  it('reservar: documento pequeno não reserva; grande usa o teto da pessoa e a vaga', async () => {
    const carga = new CargaDeDocumentos(
      {
        cacheBytes: 1000,
        pesadoBytes: 100,
        pesadosSimultaneos: 1,
        pesadosFila: 0,
        pesadosEsperaMs: 50,
        pesadosPorPessoa: 1,
        pdfPorPessoa: 1,
      },
      (h) => h,
    );
    const pequenos = await Promise.all([carga.reservar('p:1', 10), carga.reservar('p:1', 100)]);
    expect(carga.vagas.estado().ocupadas).toBe(0);
    pequenos.forEach((l) => l());
    const g = await carga.reservar('p:1', 101);
    await expect(carga.reservar('p:1', 500)).rejects.toMatchObject({ motivo: 'pessoa' });
    await expect(carga.reservar('p:2', 500)).rejects.toMatchObject({ motivo: 'vagas' });
    // a recusa por vaga devolve o teto da pessoa
    expect(carga.porPessoa.quantos('p:2')).toBe(0);
    g();
    (await carga.reservar('p:2', 500))();
  });
});
