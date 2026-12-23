/**
 * As implementações do texto e do quoted-printable de antes da revisão 2
 * (seg2-03, carga2-01), guardadas SÓ como referência dos testes: as
 * expressões do JavaScript (a semântica das do PHP, mas com o retrocesso
 * catastrófico) e o quoted-printable por string (uma string por byte). A
 * implementação nova (src/nucleo/email/mensagem.ts) tem de dar a mesma saída
 * em entradas pequenas, onde estas ainda terminam.
 */
import { semTagsPhp, trimPhp } from '@unificar/documentos';
import { decodificarEntidadesPhp } from '../../src/nucleo/email/mensagem';

/** O \\s do PCRE sem /u. */
const S = '[ \\t\\n\\x0B\\f\\r]';

export function htmlParaTextoPorExpressoes(html: string): string {
  let t = html;
  t = t.replace(/<(script|style|head)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  t = t.replace(new RegExp(`<div[^>]*display:${S}*none[^>]*>[\\s\\S]*?</div>`, 'gi'), '');
  t = t.replace(
    /<a\b[^>]*href=(['"])([\s\S]*?)\1[^>]*>([\s\S]*?)<\/a>/gi,
    (_m, _q, href: string, rotuloHtml: string) => {
      const url = trimPhp(decodificarEntidadesPhp(href));
      const rotulo = trimPhp(semTagsPhp(rotuloHtml));
      if (url === '' || url.startsWith('mailto:')) return rotulo;
      return rotulo === '' || rotulo === url ? url : `${rotulo} (${url})`;
    },
  );
  t = t.replace(/<li\b[^>]*>/gi, '\n- ');
  t = t.replace(new RegExp(`<br${S}*/?>`, 'gi'), '\n');
  t = t.replace(/<\/(p|div|tr|h[1-6]|ul|ol|table)>/gi, '\n\n');
  t = t.replace(/<(td|th)\b[^>]*>/gi, '\t');
  t = semTagsPhp(t);
  t = decodificarEntidadesPhp(t);
  t = t.replace(/[ \t]+/g, ' ');
  t = t.replace(/ *\n */g, '\n');
  t = t.replace(/\n{3,}/g, '\n\n');
  return trimPhp(t);
}

export function quotedPrintablePorTexto(texto: string): string {
  return texto.split('\r\n').map(linhaQuotedPrintable).join('\r\n');
}

function linhaQuotedPrintable(linha: string): string {
  const bytes = Buffer.from(linha, 'utf8');
  const saida: string[] = [];
  let atual = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    const literal =
      (b >= 0x21 && b <= 0x7e && b !== 0x3d) || ((b === 0x20 || b === 0x09) && i < bytes.length - 1);
    let pedaco = literal ? String.fromCharCode(b) : `=${b.toString(16).toUpperCase().padStart(2, '0')}`;
    // 75 + o "=" da quebra suave = 76, o máximo da RFC 2045.
    if (atual.length + pedaco.length > 75) {
      saida.push(`${atual}=`);
      atual = '';
    }
    if (atual === '' && pedaco === '.') pedaco = '=2E';
    atual += pedaco;
  }
  saida.push(atual);
  return saida.join('\r\n');
}
