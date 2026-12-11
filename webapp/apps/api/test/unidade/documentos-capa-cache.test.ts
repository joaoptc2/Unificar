/**
 * A capa do papel dos Documentos pelo cache de sanitizados —
 * docs/porte-documentos.md, §21.6, item 4.
 *
 * capaDoPapel guardava, num mapa à parte de 5 000 entradas, se a capa
 * gravada "tem algo visível" (doc_cover_html_or_empty, D84/D87). Quando a
 * chave saía do mapa e a capa sanitizada continuava no cache, ela relia a
 * capa CRUA do banco a cada papel: uma leitura de até 16 MB fora do cache,
 * da linha ATUAL (não da versão cuja chave e cujo tamanho a reserva de carga
 * contou), sem passar pela sanitização nem pela medida.
 */
import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { montarPapel, sanitizarHtml, type AmbientePapel } from '@unificar/documentos';
import { CacheDeSanitizados } from '../../src/nucleo/documentos/carga';
import type { LayoutLeve } from '../../src/nucleo/documentos/layouts';
import { opcoesDoPapel, type PapelDoDocumento, type TextoGrande } from '../../src/modulos/documentos/papel';

const MB = 1024 * 1024;

const LAYOUT = {
  id: 1,
  name: 'Layout fictício',
  kind: 'both',
  pageSize: 'A4',
  orientation: 'portrait',
  marginTop: 20,
  marginRight: 15,
  marginBottom: 20,
  marginLeft: 15,
  // §21.6, sondas ao vivo: o papel recebe o layout leve (os tamanhos das partes, sem o texto)
  bytesCabecalho: 0,
  bytesRodape: 0,
  bytesModeloCapa: 0,
  modeloDeCapaVazio: true,
  updatedAt: '2026-12-01 10:00:00',
} as unknown as LayoutLeve;

const AMB: AmbientePapel = {
  org: 'Hospital Fictício',
  hoje: '11/12/2026',
  urlDe: (c) => `/${c}`,
  paleta: { primary: '#0d5c8f', on_primary: '#ffffff', text: '#212529', font: 'Arial, sans-serif' },
};

function pedido(cache: CacheDeSanitizados): FastifyRequest {
  // sem partes nos layouts, o banco não é consultado
  return {
    server: { cargaDocumentos: { cache }, deps: { banco: { db: null } } },
  } as unknown as FastifyRequest;
}

function papel(capa: TextoGrande, capaLayout: LayoutLeve | null = null): PapelDoDocumento {
  return {
    doc: { title: 'Documento fictício', criadoPor: '', documentCode: '', setorNome: '', category: 'POPs' },
    versao: 1,
    historico: false,
    layout: LAYOUT,
    capaLayout,
    conteudo: { chave: 'conteudo', bytes: 8, ler: async () => '<p>x</p>' },
    capa,
    fonte: '',
    tamanho: '',
    data: '2026-12-01 10:00:00',
  } as unknown as PapelDoDocumento;
}

describe('§21.6 item 4: a capa do papel não é relida do banco fora do cache', () => {
  it('com a capa no cache e a chave fora do mapa de 5 000 capas: nenhuma leitura nova (nem da linha regravada com 2 MB)', async () => {
    const cache = new CacheDeSanitizados(64 * MB, sanitizarHtml);
    const req = pedido(cache);
    let linha = '<p>Capa A</p>';
    let leituras = 0;
    const capaA: TextoGrande = {
      chave: 'docs:1:1:2026-12-01 10:00:00:c:13',
      bytes: 13,
      ler: async () => {
        leituras++;
        return linha;
      },
    };
    const primeira = await opcoesDoPapel(req, papel(capaA));
    expect(primeira.capa?.html).toBe('<p>Capa A</p>');
    expect(leituras).toBe(1);
    // outras 5 001 capas vistas depois: a chave da capa A sai do mapa, a capa continua no cache
    for (let i = 0; i < 5001; i++) {
      await opcoesDoPapel(req, papel({ chave: `outra:${i}`, bytes: 8, ler: async () => '<p>y</p>' }));
    }
    expect(cache.tem(capaA.chave)).toBe(true);
    // a linha foi regravada (2 MB) depois de a chave e o tamanho terem sido lidos
    linha = `<p>${'a'.repeat(2 * MB)}</p>`;
    const segunda = await opcoesDoPapel(req, papel(capaA));
    // antes: 2 leituras — a releitura trazia os 2 MB da linha atual, fora da reserva e do cache
    expect(leituras).toBe(1);
    expect(segunda.capa).toEqual(primeira.capa);
  });

  it('o "há capa?" continua o do texto gravado: o mesmo papel para capa vazia, só <p><br></p>, só script e com texto', async () => {
    const casos: [string, string, boolean][] = [
      ['vazia', '', false],
      ['parágrafo vazio do Quill', '<p><br></p>', false],
      ['só script (some na sanitização)', '<script>alert(1)</script>', false],
      ['com texto', '<p>Capa com texto</p>', true],
      ['só imagem', '<p><img src="/uploads/x.png"></p>', true],
    ];
    for (const [nome, gravada, temCapa] of casos) {
      const cache = new CacheDeSanitizados(64 * MB, sanitizarHtml);
      const capa: TextoGrande = { chave: `c:${nome}`, bytes: gravada.length, ler: async () => gravada };
      const o = await opcoesDoPapel(pedido(cache), papel(capa));
      const html = montarPapel(o, AMB).html;
      expect(html.includes('sheet-cover"'), nome).toBe(temCapa);
      // com layout de capa, há capa sempre (o modelo do layout)
      const comLayout = await opcoesDoPapel(
        pedido(cache),
        // layout de capa com modelo (o "!empty(cover_html)" vem do banco; sem bytes, sem leitura)
        papel(capa, { ...LAYOUT, id: 2, modeloDeCapaVazio: false }),
      );
      expect(montarPapel(comLayout, AMB).html.includes('sheet-cover"'), `${nome} com layout`).toBe(true);
    }
  });
});
