/**
 * Barreiras de carga das páginas pesadas de documento (seg-03, seg-04,
 * pdf-03): cache de sanitizados com sanitização única por versão, vagas com
 * fila curta e teto por pessoa.
 */
import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import {
  CacheDeSanitizados,
  CargaDeDocumentos,
  LidoSemGuardar,
  Lotado,
  PorChave,
  Vagas,
  grupoDoLayout,
  layoutComPartesSanitizadas,
  liberarNaEntrega,
  liberarNoFim,
  OrcamentoDeBytes,
  type LayoutComPartes,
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
    // '€' passa de U+00FF: o V8 guarda o texto com 2 bytes por caractere (50 caracteres)
    const cache = new CacheDeSanitizados(100, (h) => h);
    await cache.obter('a', async () => '€'.repeat(20));
    await cache.obter('b', async () => '€'.repeat(20));
    expect([cache.tem('a'), cache.tem('b')]).toEqual([true, true]);
    await cache.obter('a', async () => 'nunca'); // usa "a": "b" vira o mais antigo
    await cache.obter('c', async () => '€'.repeat(20));
    expect([cache.tem('a'), cache.tem('b'), cache.tem('c')]).toEqual([true, false, true]);
    expect(await cache.obter('grande', async () => '€'.repeat(30))).toBe('€'.repeat(30));
    expect(cache.tem('grande')).toBe(false);
    expect(cache.estado().bytes).toBeLessThanOrEqual(100);
  });

  it('§21.6, sondas ao vivo: texto só com caracteres até U+00FF conta 1 byte por caractere (cabeçalho de 10 MB e dois de 12 MB cabem juntos em 64 MB)', async () => {
    const MB = 1024 * 1024;
    const cache = new CacheDeSanitizados(64 * MB, (h) => h);
    // o base64 de uma imagem embutida: ASCII (o V8 guarda 1 byte por caractere)
    const c1 = 'A'.repeat(10 * MB);
    const c2a = 'B'.repeat(12 * MB);
    const c2b = 'C'.repeat(12 * MB);
    await cache.obter('c1', async () => c1);
    await cache.obter('c2a', async () => c2a);
    await cache.obter('c2b', async () => c2b);
    const antes = cache.sanitizacoes;
    // a 2ª volta (C1 e C2 de novo, no mesmo processo) não sanitiza nada
    for (const k of ['c1', 'c2a', 'c2b']) await cache.obter(k, async () => 'nunca');
    // antes: 2 bytes por caractere (20 + 24 + 24 = 68 MB > 64): o C1 saía e voltava a sanitizar
    expect(cache.sanitizacoes - antes).toBe(0);
    expect(cache.estado().bytes).toBe(34 * MB);
    expect(CacheDeSanitizados.tamanho('ação')).toBe(4);
    expect(CacheDeSanitizados.tamanho('“aspas”')).toBe(14);
  });

  it('LidoSemGuardar: o texto lido é sanitizado para o pedido, mas não fica sob a chave pedida', async () => {
    const cache = new CacheDeSanitizados(1024 * 1024, (h) => h.toUpperCase());
    expect(await cache.obter('k', async () => new LidoSemGuardar('novo'))).toBe('NOVO');
    expect(cache.tem('k')).toBe(false);
    expect(await cache.obter('k', async () => 'velho')).toBe('VELHO');
    expect(cache.tem('k')).toBe(true);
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

describe('layoutComPartesSanitizadas (item 26): as partes do layout pelo cache', () => {
  const layout: LayoutComPartes = {
    id: 7,
    pageSize: 'A4',
    orientation: 'portrait',
    marginTop: 25,
    marginRight: 15,
    marginBottom: 20,
    marginLeft: 15,
    headerHtml: '<p>Cabeçalho A {{titulo}}</p>',
    footerHtml: '<p>Rodapé v{{versao}}</p>',
    coverHtml: '   ',
    updatedAt: '2026-12-09 10:00:05',
  };
  const partes = async (cache: CacheDeSanitizados, l: LayoutComPartes) =>
    (await layoutComPartesSanitizadas(cache, l)).partesSanitizadas;

  it('o PHP grava a parte de novo no MESMO segundo e com o mesmo tamanho: o papel usa a parte nova', async () => {
    const cache = new CacheDeSanitizados(1024 * 1024, (h) => `[${h}]`);
    expect(await partes(cache, layout)).toEqual({
      headerHtml: '[<p>Cabeçalho A {{titulo}}</p>]',
      footerHtml: '[<p>Rodapé v{{versao}}</p>]',
      coverHtml: '', // só espaços: '' sem passar pelo cache
    });
    expect(cache.sanitizacoes).toBe(2);
    // a 2ª leitura da mesma versão não sanitiza
    await partes(cache, layout);
    expect(cache.sanitizacoes).toBe(2);
    // gravado pelo PHP de novo no mesmo segundo (o updated_at não muda), com
    // uma letra trocada (o mesmo tamanho), sem passar pelo app novo (nada de
    // esquecer): antes, a chave era id, geração, updated_at, campo e TAMANHO,
    // e o papel continuava com o "Cabeçalho A" até a chave sair do cache
    const mesmoSegundo = { ...layout, headerHtml: '<p>Cabeçalho B {{titulo}}</p>' };
    expect(mesmoSegundo.headerHtml.length).toBe(layout.headerHtml!.length);
    expect((await partes(cache, mesmoSegundo))?.headerHtml).toBe('[<p>Cabeçalho B {{titulo}}</p>]');
    // só a parte que mudou é sanitizada de novo; o rodapé continua no cache
    expect(cache.sanitizacoes).toBe(3);
    // e a volta ao texto anterior (outra gravação no mesmo segundo) também é vista
    expect((await partes(cache, layout))?.headerHtml).toBe('[<p>Cabeçalho A {{titulo}}</p>]');
  });

  it('gravação pelo app novo (esquecer) e pelo PHP com outro updated_at trocam a chave', async () => {
    const cache = new CacheDeSanitizados(1024 * 1024, (h) => `[${h}]`);
    await partes(cache, layout);
    cache.esquecer(grupoDoLayout(7));
    expect(cache.estado().itens).toBe(0);
    await partes(cache, layout);
    expect(cache.sanitizacoes).toBe(4);
    await partes(cache, { ...layout, updatedAt: '2026-12-09 10:00:06' });
    expect(cache.sanitizacoes).toBe(6);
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

  it('OrcamentoDeBytes (carga2-02, carga2-05): reserva o que cabe, recusa o que passa e devolve uma vez só', () => {
    const o = new OrcamentoDeBytes(100);
    const a = o.tentar(60);
    expect(a).not.toBeNull();
    expect(o.tentar(41)).toBeNull();
    const b = o.tentar(40)!;
    expect(o.lotado()).toBe(true);
    a!();
    a!();
    expect(o.estado().emUso).toBe(40);
    // somar não confere (o PDF já pronto), mas conta para o próximo pedido
    const c = o.somar(500);
    expect(o.lotado()).toBe(true);
    expect(o.tentar(1)).toBeNull();
    c();
    b();
    expect(o.estado()).toEqual({ emUso: 0, max: 100 });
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
        pdfPapelMaxBytes: 100,
        pdfMontagemMaxBytes: 100,
        pdfEntregaMaxBytes: 100,
        papelMaxBytes: 100,
        papelMontagemMaxBytes: 100,
        downloadsPorPessoa: 1,
        csvPorPessoa: 1,
        csvSimultaneos: 1,
        csvFila: 0,
        csvEsperaMs: 50,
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

/** Uma resposta falsa: o EventEmitter faz o papel do http.ServerResponse. */
function resposta(estado: { destroyed?: boolean; writableFinished?: boolean } = {}) {
  return Object.assign(new EventEmitter(), { destroyed: false, writableFinished: false, ...estado });
}

describe('liberarNaEntrega e liberarNoFim (carga-01, carga-03)', () => {
  it('a vaga sai no finish ou no close, uma vez só', () => {
    let soltas = 0;
    const r = resposta();
    liberarNaEntrega(r, () => soltas++);
    expect(soltas).toBe(0);
    r.emit('finish');
    r.emit('close');
    expect(soltas).toBe(1);
  });

  it('conexão já fechada (a pessoa desistiu na fila): sai na hora', () => {
    let soltas = 0;
    liberarNaEntrega(resposta({ destroyed: true }), () => soltas++);
    expect(soltas).toBe(1);
  });

  it('liberarNoFim: só depois do trabalho E da entrega, em qualquer ordem', () => {
    let soltas = 0;
    const r1 = resposta();
    const fim1 = liberarNoFim(r1, () => soltas++);
    fim1(); // a geração acabou, a resposta ainda não saiu (cliente lento)
    expect(soltas).toBe(0);
    r1.emit('finish');
    expect(soltas).toBe(1);

    const r2 = resposta();
    const fim2 = liberarNoFim(r2, () => soltas++);
    r2.emit('close'); // desistiu no meio da geração
    expect(soltas).toBe(1);
    fim2();
    fim2();
    expect(soltas).toBe(2);
  });
});
