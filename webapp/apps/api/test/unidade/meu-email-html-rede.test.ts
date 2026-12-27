/**
 * Corpo da mensagem e saída de rede da caixa pessoal (docs/porte-meu-espaco.md,
 * "Revisão, rodada 1"):
 *
 *  - seg1-02: o estilo do remetente não tira nada do lugar (position:fixed,
 *    z-index, top/left/inset, transform cobriam o portal inteiro);
 *  - seg1-03/web1-07: imagem remota com barra invertida ou sem barras
 *    ("\\host", "/\host", "https:\\host", "https:host") é bloqueada como
 *    as outras, e o aviso acende também quando o sanitizador já removeu o
 *    fundo, o pôster ou o url();
 *  - seg1-04 (núcleo): as faixas IPv6 que embutem IPv4 ou levam a túnel
 *    (::/96, ::ffff:0:0:0/96, 2002::/16, 64:ff9b:1::/48, 100::/64,
 *    2001::/32, fec0::/10, 3fff::/20) são recusadas, em texto e em hexa,
 *    e a segunda camada do deploy (WEBAPP_REDES_INTERNAS) traz todas.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { htmlSeguroSemImagens } from '../../src/modulos/meu/email/servico';
import { conferirHostPessoal, HostRecusado, type RedeEmailPessoal } from '../../src/modulos/meu/email/rede';
import {
  ipPermitido,
  REDES_INTERNAS_IPV4,
  REDES_INTERNAS_IPV6,
  REDES_NUNCA_IPV4,
  REDES_NUNCA_IPV6,
} from '../../src/nucleo/email/redeSegura';

describe('seg1-02: estilo de posição sai do corpo da mensagem', () => {
  it('o overlay de tela cheia com link para fora perde position/top/left/z-index; o resto do estilo fica', () => {
    const { html } = htmlSeguroSemImagens(
      '<p style="position:fixed;top:0;left:0;width:100%;height:100%;background:red;z-index:99999">cobre <a href="https://fora.example/">clique</a></p>',
    );
    expect(html).not.toMatch(/position|z-index|top:|left:/i);
    expect(html).toContain('width:100%');
    expect(html).toContain('background:red');
    expect(html).toContain('clique');
  });

  it('absolute com inset e transform, sticky, right/bottom e inset-inline também saem', () => {
    for (const estilo of [
      'position:absolute;inset:0;transform:translate(0,-500px)',
      'position: sticky; bottom: 0',
      'right:0;bottom:0;inset-inline-start:0;translate:10px 10px;rotate:5deg;scale:3',
      'POSITION:FIXED;Z-INDEX:1',
    ]) {
      const { html } = htmlSeguroSemImagens(`<div style="${estilo};color:blue">x</div>`);
      expect(html, estilo).not.toMatch(
        /position|z-index|inset|transform|translate|rotate|scale|right:|bottom:/i,
      );
      expect(html, estilo).toContain('color:blue');
    }
  });

  it('estilo que fica vazio some; estilo sem posição fica igual', () => {
    expect(htmlSeguroSemImagens('<p style="position:fixed">x</p>').html).toBe('<p>x</p>');
    expect(htmlSeguroSemImagens('<p style="color:red;font-weight:bold">x</p>').html).toContain(
      'color:red; font-weight:bold',
    );
  });
});

describe('seg1-03/web1-07: imagens remotas bloqueadas em todas as formas', () => {
  it.each([
    '\\\\evil.example/a.png',
    '/\\evil.example/a.png',
    'https:\\\\evil.example/a.png',
    'https:/\\evil.example/a.png',
    'https:evil.example/a.png',
    'http:evil.example/a.png',
    '//evil.example/a.png',
    'https://evil.example/a.png',
    'HTTPS://evil.example/a.png',
    'a.png',
    ' \t//evil.example/a.png',
  ])('<img src="%s"> sai e acende o aviso', (src) => {
    const r = htmlSeguroSemImagens(`<p>oi</p><img src="${src}">`);
    expect(r.html).not.toContain('<img');
    expect(r.bloqueadas).toBe(true);
  });

  it('a imagem embutida (data:image) fica e não acende o aviso', () => {
    const dado = 'data:image/png;base64,iVBORw0KGgo=';
    const r = htmlSeguroSemImagens(`<img src="${dado}" alt="x">`);
    expect(r.html).toContain('<img');
    expect(r.bloqueadas).toBe(false);
  });

  it('o que o sanitizador já tira sozinho (fundo, pôster, url(), srcset) acende o aviso', () => {
    for (const h of [
      '<table background="https://evil.example/f.png"><tr><td>x</td></tr></table>',
      '<video poster="https://evil.example/p.png"></video>',
      '<p style="background:url(https://evil.example/u.png)">x</p>',
      '<img srcset="\\\\evil.example/s.png 2x">',
    ]) {
      expect(htmlSeguroSemImagens(h).bloqueadas, h).toBe(true);
    }
    expect(htmlSeguroSemImagens('<p>texto simples</p>').bloqueadas).toBe(false);
  });
});

describe('seg1-04 (núcleo): faixas IPv6 especiais recusadas', () => {
  it.each([
    '::127.0.0.1',
    '::7f00:1',
    '::a00:1',
    '::ffff:0:7f00:1',
    '2002:7f00:1::1',
    '2002:a00:1::1',
    '64:ff9b:1::7f00:1',
    '64:ff9b::7f00:1',
    '100::1',
    '2001::1',
    'fec0::1',
    '3fff::1',
    '::1',
    '::',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
  ])('%s → recusado (com ou sem a exceção do servidor)', (ip) => {
    expect(ipPermitido(ip, null)).toBe(false);
    expect(ipPermitido(ip, { isento: () => true } as never)).toBe(false);
  });

  it.each(['2001:4860:4860::8888', '2606:4700::1111', '2a00:1450:4001::1', '8.8.8.8', '::ffff:8.8.8.8'])(
    '%s (público) → aceito',
    (ip) => {
      expect(ipPermitido(ip, null)).toBe(true);
    },
  );

  it('caixa pessoal: o literal e o nome que resolve para ::127.0.0.1 ou 2002:7f00:1::1 são recusados', async () => {
    const dns = new Map([
      ['a.example', ['::127.0.0.1']],
      ['b.example', ['2002:7f00:1::1']],
      ['c.example', ['8.8.8.8', 'fec0::1']],
    ]);
    const rede: RedeEmailPessoal = {
      resolver: async (h) => dns.get(h) ?? [],
      enderecoDeConexao: (ip) => ip,
      portasImap: [993],
      portasSmtp: [465],
    };
    for (const h of ['::127.0.0.1', 'a.example', 'b.example', 'c.example']) {
      await expect(conferirHostPessoal(rede, h), h).rejects.toBeInstanceOf(HostRecusado);
    }
  });

  it('a segunda camada do deploy (WEBAPP_REDES_INTERNAS da unit) traz todas as redes da trava', () => {
    const webapp = readFileSync(
      fileURLToPath(new URL('../../../../../deploy/vps/lib/webapp.sh', import.meta.url)),
      'utf8',
    );
    const linha = /^WEBAPP_REDES_INTERNAS='([^']*)'/m.exec(webapp);
    expect(linha).not.toBeNull();
    const redes = new Set(linha![1]!.split(/\s+/));
    for (const [rede, bits] of [
      ...REDES_NUNCA_IPV4,
      ...REDES_NUNCA_IPV6,
      ...REDES_INTERNAS_IPV4,
      ...REDES_INTERNAS_IPV6,
    ]) {
      // O loopback fica de fora da lista: a unit o libera (IPAddressAllow=localhost).
      if (rede === '127.0.0.0') continue;
      expect(redes, `${rede}/${bits}`).toContain(`${rede}/${bits}`);
    }
  });
});
