/**
 * A mensagem MIME como o Mailer do PHP a monta (NC23–NC25;
 * N/Mailer.php:327-337, 435-553): cabeçalhos na mesma ordem, a versão em
 * texto ANTES da HTML, quebras CRLF, linha começando com ponto dobrada e o
 * assunto codificado sem dobrar a linha. O diferencial compara a mensagem
 * que chega ao SMTP de teste, byte a byte, trocando só Date, Message-ID e a
 * fronteira (aleatórios).
 */
import { randomBytes } from 'node:crypto';
import { decodeHTMLStrict } from 'entities';
import { semTagsPhp, trimPhp } from '@unificar/documentos';
import { ehEmail, limpar } from './enderecos';

// ---------------------------------------------------------------------------
// html_entity_decode($t, ENT_QUOTES | ENT_HTML5, 'UTF-8')
// ---------------------------------------------------------------------------

/** O ponto de código pode sair de uma entidade numérica no HTML5 do PHP (unicode_cp_is_allowed)? */
function permitidoNoHtml5(cp: number): boolean {
  return (
    (cp >= 0x20 && cp <= 0x7e) ||
    (cp >= 0x09 && cp <= 0x0d && cp !== 0x0b) ||
    (cp >= 0xa0 && cp <= 0xd7ff) ||
    (cp >= 0xe000 && cp <= 0x10ffff && (cp & 0xffff) < 0xfffe && (cp < 0xfdd0 || cp > 0xfdef))
  );
}

/**
 * As entidades com ponto e vírgula, como o PHP decodifica: as nomeadas do
 * HTML5 e as numéricas cujo ponto de código o HTML5 aceita; o resto fica
 * como está (o PHP não decodifica &amp sem ";" nem &#128;).
 */
export function decodificarEntidadesPhp(texto: string): string {
  return texto.replace(
    /&(#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/g,
    (todo: string, corpo: string) => {
      if (corpo.startsWith('#')) {
        const hex = corpo[1] === 'x' || corpo[1] === 'X';
        const digitos = corpo.slice(hex ? 2 : 1);
        if (digitos.length > (hex ? 6 : 7)) return todo;
        const cp = parseInt(digitos, hex ? 16 : 10);
        return permitidoNoHtml5(cp) ? String.fromCodePoint(cp) : todo;
      }
      const decodificado = decodeHTMLStrict(todo);
      return decodificado !== todo ? decodificado : todo;
    },
  );
}

// ---------------------------------------------------------------------------
// Versão em texto (NC24)
// ---------------------------------------------------------------------------

/** O \s do PCRE sem /u: espaço, \t, \n, \v, \f, \r (o \s do JavaScript também casa U+00A0 e outros). */
const S = '[ \\t\\n\\x0B\\f\\r]';

/**
 * Mailer::htmlParaTexto: fora script/style/head e a prévia escondida; link
 * vira "rótulo (endereço)"; lista, quebra e fim de bloco viram quebras;
 * célula vira tabulação; sem etiquetas; entidades decodificadas; espaços
 * juntados; no máximo uma linha em branco seguida.
 */
export function htmlParaTexto(html: string): string {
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

// ---------------------------------------------------------------------------
// Cabeçalhos e corpo (NC23, NC25)
// ---------------------------------------------------------------------------

/** Mailer::encodeHeader: clean() e, com qualquer caractere fora de \x20-\x7E, =?UTF-8?B?...?= sem dobrar. */
export function codificarCabecalho(texto: string): string {
  const t = limpar(texto);
  return /[^\x20-\x7E]/.test(t) ? `=?UTF-8?B?${Buffer.from(t, 'utf8').toString('base64')}?=` : t;
}

const DIAS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MESES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** date('r') do PHP no fuso de São Paulo: "Sat, 12 Dec 2026 10:00:00 -0300". */
export function dataRfc2822(agora = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'longOffset',
  }).formatToParts(agora);
  const v = (t: string) => partes.find((p) => p.type === t)?.value ?? '';
  const ano = Number(v('year'));
  const mes = Number(v('month'));
  const dia = Number(v('day'));
  const semana = DIAS[new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay()]!;
  const fuso = /GMT([+-])(\d{2}):?(\d{2})?/.exec(v('timeZoneName'));
  const desloc = fuso ? `${fuso[1]}${fuso[2]}${fuso[3] ?? '00'}` : '+0000';
  return `${semana}, ${String(dia).padStart(2, '0')} ${MESES[mes - 1]} ${ano} ${v('hour')}:${v('minute')}:${v('second')} ${desloc}`;
}

/** Mailer::boundary: "=_Portal_" + 24 hexadecimais. */
export function fronteiraNova(): string {
  return `=_Portal_${randomBytes(12).toString('hex')}`;
}

export interface CabecalhoDoEnvio {
  from: string;
  from_name: string;
  reply_to: string;
}

/** Mailer::headers: From, Date, Message-ID, MIME-Version, Content-Type, Auto-Submitted e Reply-To (se válido). */
export function cabecalhos(
  cfg: CabecalhoDoEnvio,
  fronteira: string | null,
  opcoes: { responderPara?: string } = {},
): string[] {
  const de = limpar(cfg.from);
  const nome = limpar(cfg.from_name);
  const responder = limpar(opcoes.responderPara ?? cfg.reply_to ?? '');
  const arroba = de.lastIndexOf('@');
  const dominio = arroba >= 0 ? de.slice(arroba + 1) : 'localhost';
  const linhas = [
    `From: ${codificarCabecalho(nome)} <${de}>`,
    `Date: ${dataRfc2822()}`,
    `Message-ID: <${randomBytes(12).toString('hex')}@${dominio}>`,
    'MIME-Version: 1.0',
    fronteira !== null
      ? `Content-Type: multipart/alternative; boundary="${fronteira}"`
      : 'Content-Type: text/html; charset=UTF-8',
  ];
  if (fronteira === null) linhas.push('Content-Transfer-Encoding: 8bit');
  linhas.push('Auto-Submitted: auto-generated');
  if (responder !== '' && ehEmail(responder)) linhas.push(`Reply-To: <${responder}>`);
  return linhas;
}

/** Mailer::body: com texto, multipart/alternative (texto primeiro); quebras normalizadas para CRLF. */
export function corpoDaMensagem(html: string, texto: string | null, fronteira: string | null): string {
  const crlf = (t: string) => t.replace(/\r\n|\r|\n/g, '\r\n');
  if (texto === null || fronteira === null) return crlf(html);
  return crlf(
    `--${fronteira}\r\n` +
      'Content-Type: text/plain; charset=UTF-8\r\n' +
      'Content-Transfer-Encoding: 8bit\r\n\r\n' +
      `${texto}\r\n\r\n` +
      `--${fronteira}\r\n` +
      'Content-Type: text/html; charset=UTF-8\r\n' +
      'Content-Transfer-Encoding: 8bit\r\n\r\n' +
      `${html}\r\n\r\n` +
      `--${fronteira}--\r\n`,
  );
}

/**
 * A mensagem inteira que vai depois do DATA (sem o "." final): cabeçalhos,
 * To e Subject, linha em branco, corpo; linha começando com "." vira "..".
 */
export function montarMensagem(
  cfg: CabecalhoDoEnvio,
  destino: string,
  assunto: string,
  html: string,
  opcoes: { responderPara?: string } = {},
): string {
  const texto = htmlParaTexto(html);
  const fronteira = texto !== '' ? fronteiraNova() : null;
  const linhas = cabecalhos(cfg, fronteira, opcoes);
  linhas.push(`To: <${destino}>`, `Subject: ${codificarCabecalho(assunto)}`);
  const mensagem = `${linhas.join('\r\n')}\r\n\r\n${corpoDaMensagem(html, texto !== '' ? texto : null, fronteira)}`;
  // preg_replace('/^\./m', '..'): "^" do PCRE em multilinha é o começo e o depois de cada \n.
  return mensagem.replace(/(^|\n)\./g, '$1..');
}
