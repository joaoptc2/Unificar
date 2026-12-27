/**
 * Unidade da revisão 2 do Meu espaço (docs/porte-meu-espaco.md §17):
 *
 *  - seg2-05: o estilo do HTML do e-mail por lista de PERMITIDAS (o
 *    comentário CSS entre o nome e os dois-pontos não passa mais) e sem o
 *    atributo `class` (as utilidades do próprio app não valem dentro da
 *    mensagem);
 *  - carga2-04: o teto de exibição do HTML (estimativa de nós e bytes) e o
 *    custo da sanitização no teto;
 *  - carga2-01: as vagas de envio pelo SMTP pessoal, por pessoa e no
 *    processo.
 */
import { describe, expect, it } from 'vitest';
import { Meu } from '@unificar/shared';
import { lerMensagem } from '../../src/modulos/meu/email/mime';
import {
  comVagaNoEnvio,
  estiloPermitidoNoEmail,
  htmlCabeNaTela,
  htmlSeguroSemImagens,
} from '../../src/modulos/meu/email/servico';
import { requisicaoSegura } from '../../src/modulos/meu/rotasEmail';

const LE = Meu.LIMITES_EMAIL;

describe('seg2-05: estilo por lista de permitidas, sem class', () => {
  it('o comentário CSS entre o nome e os dois-pontos não esconde a posição', () => {
    const casos: [string, string][] = [
      ['position/**/:fixed;inset/**/:0;z-index/**/:99999;background:#fff', 'background:#fff'],
      ['position :fixed; top/* x */: 0; left : 0', ''],
      ['/* a */position/* b */:/* c */fixed; color:red', 'color:red'],
      ['pos/**/ition:fixed;color:blue', 'color:blue'],
      ['position:fixed;inset:0;z-index:99999;background:#fff', 'background:#fff'],
      ['color:red /* sem fechar', 'color:red'],
      ['transform:translate(0,-500px);float:left;-webkit-transform:none;width:100%', 'width:100%'],
      ['margin-top:-900px;margin:0 auto;text-indent:-9999px;padding:4px', 'margin:0 auto; padding:4px'],
      ['margin: 10px -20px', ''],
      ['COLOR:Red;Font-Weight:bold', 'color:Red; font-weight:bold'],
    ];
    for (const [entrada, saida] of casos) expect(estiloPermitidoNoEmail(entrada), entrada).toBe(saida);
  });

  it('no HTML: nenhum style com posição e nenhum class sobra', () => {
    const { html } = htmlSeguroSemImagens(
      [
        '<div style="position/**/:fixed;inset/**/:0;z-index/**/:99999;background:#fff">a</div>',
        '<div class="position-fixed top-0 start-0 vw-100 vh-100 z-3 bg-white">b</div>',
        '<p style="p\\6f sition:fixed">c</p>',
        '<table style="background-color:#ffffff" width="600"><tr><td style="color:#222222">d</td></tr></table>',
      ].join(''),
    );
    expect(html).not.toMatch(/position|inset|z-index|class=/i);
    expect(html).toContain('style="background:#fff"');
    expect(html).toContain('style="background-color:#ffffff"');
    expect(html).toContain('width="600"');
    expect(html).toContain('style="color:#222222"');
  });
});

describe('carga2-04: teto de exibição do HTML do e-mail', () => {
  const mensagem = (corpo: string) =>
    `From: a@example.com\r\nSubject: x\r\nContent-Type: text/html; charset=utf-8\r\n\r\n${corpo}`;

  it('o HTML denso de ~2 MiB não cabe (a tela mostra o texto) e a decisão custa quase nada', () => {
    for (const unidade of ['<p>a</p>', '<i>a</i>', '<a title=x>a</a>', '<p style=color:red>a']) {
      const m = lerMensagem(mensagem(unidade.repeat(Math.floor(2_097_000 / unidade.length))));
      const t = performance.now();
      expect(htmlCabeNaTela(m.html), unidade).toBe(false);
      expect(performance.now() - t, unidade).toBeLessThan(50);
      expect(m.texto.length, unidade).toBeGreaterThan(0);
    }
  });

  it('no teto, a sanitização fica bem abaixo de 200 ms; um boletim comum cabe', () => {
    const boletim = `<table width="600">${'<tr><td style="padding:8px;color:#333"><a href="https://exemplo.example/x">Notícia</a> do dia</td></tr>'.repeat(300)}</table>`;
    expect(htmlCabeNaTela(boletim)).toBe(true);
    for (const unidade of ['<p>a</p>', '<td style="color:red;padding:4px">a</td>', '<div><span>x</span>']) {
      let n = 1;
      while (htmlCabeNaTela(unidade.repeat(n * 2))) n *= 2;
      const html = unidade.repeat(n);
      htmlSeguroSemImagens(html);
      const t = performance.now();
      htmlSeguroSemImagens(html);
      expect(performance.now() - t, unidade).toBeLessThan(200);
    }
    expect(LE.nosHtmlExibido).toBeLessThanOrEqual(20_000);
  });
});

describe('carga2-01: vagas de envio pelo SMTP pessoal', () => {
  it(`1 por pessoa e ${LE.enviosSmtpNoProcesso} no processo; acima disso, 429 sem rodar o envio`, async () => {
    const soltar: (() => void)[] = [];
    let rodando = 0;
    let maximo = 0;
    const envio = () =>
      new Promise<string>((ok) => {
        rodando++;
        maximo = Math.max(maximo, rodando);
        soltar.push(() => {
          rodando--;
          ok('enviado');
        });
      });
    const pedidos: Promise<unknown>[] = [];
    // 3 da mesma pessoa e 1 de cada uma de outras 12
    for (let i = 0; i < 3; i++) pedidos.push(comVagaNoEnvio(1, envio).catch((e: Error) => e));
    for (let p = 2; p <= 13; p++) pedidos.push(comVagaNoEnvio(p, envio).catch((e: Error) => e));
    await new Promise((r) => setTimeout(r, 10));
    expect(maximo).toBe(LE.enviosSmtpNoProcesso);
    for (const s of soltar.splice(0)) s();
    const r = await Promise.all(pedidos);
    const recusas = r.filter((x) => x instanceof Error) as (Error & { status?: number })[];
    expect(recusas.length).toBe(15 - LE.enviosSmtpNoProcesso);
    expect(recusas.every((e) => e.status === 429 && e.message === Meu.NOVAS_MENSAGENS_MEU.envioOcupado)).toBe(
      true,
    );
    // depois de soltar, a vaga volta
    const depois = comVagaNoEnvio(1, envio);
    await new Promise((r) => setTimeout(r, 0));
    for (const s of soltar.splice(0)) s();
    expect(await depois).toBe('enviado');
  });
});

describe('fid2-04 (XMS38): a senha da caixa por http só na própria máquina', () => {
  it('https sempre; por http, só localhost, 127.0.0.1 e [::1] — não os *.local, *.test, *.localhost e 127.* que o PHP aceita', () => {
    const por = (APP_URL: string, protocolo = 'http') => requisicaoSegura(protocolo, { APP_URL });
    expect(por('https://portal.example', 'https')).toBe(true);
    expect(por('http://portal.local', 'https')).toBe(true);
    for (const u of ['http://localhost:5173', 'http://127.0.0.1:8080', 'http://[::1]:8080'])
      expect(por(u), u).toBe(true);
    for (const u of [
      'http://portal.local',
      'http://unificar.test',
      'http://127.0.0.2:8080',
      'http://x.localhost',
    ])
      expect(por(u), u).toBe(false);
  });
});
