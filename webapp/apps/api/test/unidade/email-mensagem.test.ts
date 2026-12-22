/**
 * A mensagem MIME do e-mail (nucleo/email/mensagem.ts): as partes em
 * quoted-printable (PDN11, docs/porte-nucleo.md §6). O PHP manda "8bit" sem
 * limite de linha — a casca sozinha já passa de 998 bytes numa linha —, e um
 * servidor no caminho pode recusar a mensagem ou quebrar a linha no meio de
 * um endereço ou de uma letra acentuada. Aqui: nenhuma linha passa de 76
 * caracteres, a decodificação devolve exatamente o texto (acentos, emoji,
 * espaços no fim, "=", ponto no começo, linhas vazias) e o ponto no começo
 * de linha nunca depende do ponto dobrado da conversa SMTP.
 */
import { describe, expect, it } from 'vitest';
import { codificarQuotedPrintable, montarMensagem } from '../../src/nucleo/email/mensagem';
import { decodificarQuotedPrintable, normalizarMensagemSmtp } from '../apoio/nucleo';

const CASOS = [
  '',
  'curto',
  'Olá, ção — 🙂 até logo',
  `${'Texto com acentuação — ção, ã, é. '.repeat(80)}fim`,
  'termina com espaço ',
  'termina com tabulação\t',
  'a=b e =3D literal',
  '.começa com ponto',
  `${'x'.repeat(75)}.depois da quebra suave`,
  `${'é'.repeat(200)}`,
  'linha um\r\n\r\nlinha três\r\n.linha com ponto\r\n',
  `<a href="https://exemplo.test/${'caminho-longo/'.repeat(30)}?a=1&amp;b=2">abrir</a>`,
];

describe('quoted-printable (PDN11)', () => {
  it.each(CASOS.map((c) => [c.slice(0, 30), c]))('%s: ida e volta exata, linhas de até 76', (_n, texto) => {
    const qp = codificarQuotedPrintable(texto);
    expect(decodificarQuotedPrintable(qp)).toBe(texto);
    for (const linha of qp.split('\r\n')) {
      expect(linha.length).toBeLessThanOrEqual(76);
      expect(linha).toMatch(/^[\x21-\x7e \t]*$/);
      expect(linha.startsWith('.')).toBe(false);
      expect(/[ \t]$/.test(linha)).toBe(false);
    }
  });

  it('a mensagem inteira: nenhuma linha acima de 998 bytes, o corpo decodificado igual ao enviado', () => {
    const html = `<p>${'Parágrafo fictício longo com acentuação. '.repeat(60)}</p>\n.ponto no começo`;
    const m = montarMensagem(
      { from: 'portal@example.com', from_name: 'Portal Fictício', reply_to: '' },
      'pessoa@example.com',
      'Assunto fictício',
      html,
    );
    for (const linha of m.split('\r\n')) expect(Buffer.byteLength(linha, 'utf8')).toBeLessThanOrEqual(998);
    expect(m).toContain('Content-Transfer-Encoding: quoted-printable');
    expect(m).not.toContain('8bit');
    const decodificada = normalizarMensagemSmtp(m);
    expect(decodificada).toContain(html.replace(/\n/g, '\r\n'));
    expect(decodificada).toContain('Content-Transfer-Encoding: 8bit');
  });

  it('sem versão em texto (só HTML): uma parte, também em quoted-printable', () => {
    const m = montarMensagem(
      { from: 'portal@example.com', from_name: '', reply_to: '' },
      'pessoa@example.com',
      'Assunto',
      '<img src="x.png">',
    );
    expect(m).toContain(
      'Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable',
    );
    expect(normalizarMensagemSmtp(m)).toMatch(/\r\n\r\n<img src="x\.png">$/);
  });
});
