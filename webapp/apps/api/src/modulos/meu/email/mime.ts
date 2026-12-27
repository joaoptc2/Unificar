/**
 * Leitor MIME portado de core/src/Mime.php (docs/porte-meu-espaco.md MS97,
 * DMS5). As mensagens chegam como bytes; aqui viajam como texto "latin1"
 * (um caractere por byte, como a string do PHP) e só viram texto de verdade
 * no fim, com o charset de cada parte (UTF-8 válido é mantido; charset
 * desconhecido não derruba). Anexos só são medidos, nunca guardados.
 */
import { semTagsPhp } from '@unificar/documentos';
import { trimPhp } from '@unificar/shared';
import { decodificarEntidadesPhp } from '../../../nucleo/email/mensagem';

const PROFUNDIDADE_MAX = 8;

export type Cabecalhos = Record<string, string>;

export interface Parte {
  tipo: string;
  nome: string;
  anexo: boolean;
  /** Texto (já em UTF-8) das partes de texto; bytes "latin1" dos anexos. */
  conteudo: string;
}

export interface MensagemMime {
  de: { nome: string; email: string };
  para: string;
  assunto: string;
  /** 'AAAA-MM-DD HH:MM:SS' em São Paulo, ou '' (strtotime falhou). */
  data: string;
  messageId: string;
  texto: string;
  html: string;
  anexos: { nome: string; tipo: string; bytes: number }[];
}

/** Os bytes de um texto "latin1". */
export function bytesDe(s: string): Buffer {
  return Buffer.from(s, 'latin1');
}

/** Caracteres de controle fora, menos \t \n \r (Mime::limpa). */
export function limpa(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

function utf8(bytes: Buffer): string {
  return new TextDecoder('utf-8').decode(bytes);
}

function utf8Valido(bytes: Buffer): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

function decodificar(bytes: Buffer, charset: string): string | null {
  try {
    return new TextDecoder(charset.toLowerCase()).decode(bytes);
  } catch {
    return null;
  }
}

/** Mime::paraUtf8: o texto da parte no charset declarado, em UTF-8. */
export function paraUtf8(s: string, charsetCru: string): string {
  const charset = trimPhp(charsetCru).toUpperCase() || 'UTF-8';
  const bytes = bytesDe(s);
  if (charset === 'UTF-8' || charset === 'UTF8' || charset === 'US-ASCII') return limpa(utf8(bytes));
  // eslint-disable-next-line no-control-regex
  if (utf8Valido(bytes) && /[^\x00-\x7F]/.test(s)) return limpa(utf8(bytes));
  const r = decodificar(bytes, charset);
  return limpa(r ?? utf8(bytes));
}

/** Mime::separar: cabeçalho e corpo (\r\n\r\n ou \n\n, o que vier antes). */
export function separar(bruto: string): [Cabecalhos, string] {
  let pos = bruto.indexOf('\r\n\r\n');
  let tam = 4;
  const posN = bruto.indexOf('\n\n');
  if (pos === -1 || (posN !== -1 && posN < pos)) {
    pos = posN;
    tam = 2;
  }
  if (pos === -1) return [cabecalhos(bruto), ''];
  return [cabecalhos(bruto.slice(0, pos)), bruto.slice(pos + tam)];
}

/** Mime::cabecalhos: continuação por espaço/tab, chaves minúsculas, o primeiro não vazio vence. */
export function cabecalhos(bloco: string): Cabecalhos {
  const out: Cabecalhos = {};
  let chave = '';
  for (const linha of bloco.split(/\r\n|\n|\r/)) {
    if (linha === '') continue;
    if ((linha[0] === ' ' || linha[0] === '\t') && chave !== '') {
      out[chave] += ' ' + trimPhp(linha);
      continue;
    }
    const p = linha.indexOf(':');
    if (p === -1) continue;
    chave = trimPhp(linha.slice(0, p)).toLowerCase();
    const valor = trimPhp(linha.slice(p + 1));
    out[chave] ??= '';
    if (out[chave] === '') out[chave] = valor;
  }
  return out;
}

const PALAVRA = /=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g;

function decodificarPalavra(charset: string, modo: string, texto: string): string | null {
  const nome = charset.replace(/\*.*$/, '');
  let bytes: Buffer;
  if (modo.toUpperCase() === 'B') {
    bytes = Buffer.from(texto, 'base64');
  } else {
    bytes = bytesDe(
      texto
        .replace(/_/g, ' ')
        .replace(/=([0-9A-Fa-f]{2})/g, (_t, h: string) => String.fromCharCode(parseInt(h, 16))),
    );
  }
  return decodificar(bytes, nome) ?? utf8(bytes);
}

/**
 * Mime::decodeCabecalho (iconv_mime_decode com CONTINUE_ON_ERROR para
 * UTF-8): as palavras `=?charset?B|Q?…?=` decodificadas — o espaço entre
 * duas palavras seguidas some —; o texto cru (bytes) lido como UTF-8.
 */
export function decodeCabecalho(v: string): string {
  if (v === '') return '';
  let saida = '';
  let resto = 0;
  let anteriorFoiPalavra = false;
  for (const m of v.matchAll(PALAVRA)) {
    const antes = v.slice(resto, m.index);
    if (!(anteriorFoiPalavra && /^[ \t\r\n]*$/.test(antes))) saida += utf8(bytesDe(antes));
    const d = decodificarPalavra(m[1]!, m[2]!, m[3]!);
    saida += d ?? m[0];
    anteriorFoiPalavra = d !== null;
    resto = m.index + m[0].length;
  }
  saida += utf8(bytesDe(v.slice(resto)));
  return limpa(saida);
}

const ESPACO = /\s/;

/**
 * O que `/^\s*(.*?)\s*<([^>]+)>\s*$/s` capturaria, numa passada só (revisão
 * 1, carga1-01): a regex tem custo quadrático num valor com milhares de "<"
 * (64 000 "<" = 1,4 s com o laço de eventos parado). A última coisa antes
 * dos espaços finais é o ">"; o endereço não tem ">"; o "<" é o primeiro
 * depois do último ">" anterior, deixando ao menos um caractere no meio.
 */
function separarEndereco(d: string): { nome: string; email: string } | null {
  let fim = d.length - 1;
  while (fim >= 0 && ESPACO.test(d[fim]!)) fim--;
  if (fim < 1 || d[fim] !== '>') return null;
  const ultimoFecha = fim > 0 ? d.lastIndexOf('>', fim - 1) : -1;
  const abre = d.indexOf('<', ultimoFecha + 1);
  if (abre === -1 || abre > fim - 2) return null;
  let ini = 0;
  while (ini < abre && ESPACO.test(d[ini]!)) ini++;
  let fimNome = abre;
  while (fimNome > ini && ESPACO.test(d[fimNome - 1]!)) fimNome--;
  return { nome: d.slice(ini, fimNome), email: d.slice(abre + 1, fim) };
}

/** Mime::endereco: "Nome <email>" ou só o endereço. */
export function endereco(v: string): { nome: string; email: string } {
  const d = decodeCabecalho(v);
  const m = separarEndereco(d);
  const aparar = (t: string) => t.replace(/^[ \t"']+|[ \t"']+$/g, '');
  if (m) return { nome: aparar(m.nome), email: trimPhp(m.email) };
  return { nome: '', email: aparar(d) };
}

/** Mime::parametro: `; nome="valor"` ou `; nome=valor`. */
export function parametro(cabecalho: string, nome: string): string {
  const q = nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const a = new RegExp(`;\\s*${q}\\s*=\\s*"([^"]*)"`, 'i').exec(cabecalho);
  if (a) return a[1]!;
  const b = new RegExp(`;\\s*${q}\\s*=\\s*([^;\\s]+)`, 'i').exec(cabecalho);
  return b ? b[1]!.replace(/^["']+|["']+$/g, '') : '';
}

/** quoted_printable_decode do PHP: quebra suave fora, =XX vira o byte, '=' solto fica. */
export function qpDecode(s: string): string {
  return s
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9A-Fa-f]{2})/g, (_t, h: string) => String.fromCharCode(parseInt(h, 16)));
}

export function decodeCorpo(corpo: string, codificacao: string): string {
  if (codificacao === 'base64') return Buffer.from(corpo.replace(/\s+/g, ''), 'base64').toString('latin1');
  if (codificacao === 'quoted-printable') return qpDecode(corpo);
  return corpo;
}

/** Mime::fatiar: os pedaços entre `--limite`, até o `--limite--`. */
function fatiar(corpo: string, limite: string): string[] {
  const marca = `--${limite}`;
  const pos = corpo.indexOf(marca);
  if (pos === -1) return [];
  const brutas = corpo.slice(pos).split(marca);
  brutas.shift();
  const out: string[] = [];
  for (const p of brutas) {
    if (p.startsWith('--')) break;
    out.push(p.replace(/^[\r\n]+/, ''));
  }
  return out;
}

function partes(cab: Cabecalhos, corpo: string, nivel: number): Parte[] {
  if (nivel > PROFUNDIDADE_MAX) return [];
  const ctypeOrig = cab['content-type'] ?? 'text/plain';
  const tipo = trimPhp(ctypeOrig.toLowerCase().split(';')[0] ?? '');
  if (tipo.startsWith('multipart/')) {
    const limite = parametro(ctypeOrig, 'boundary');
    if (limite === '') return [];
    const out: Parte[] = [];
    for (const pedaco of fatiar(corpo, limite)) {
      const [c2, b2] = separar(pedaco);
      out.push(...partes(c2, b2, nivel + 1));
    }
    return out;
  }
  const codificacao = trimPhp(cab['content-transfer-encoding'] ?? '7bit').toLowerCase();
  let conteudo = decodeCorpo(corpo, codificacao);
  const dispOrig = cab['content-disposition'] ?? '';
  const nome = parametro(dispOrig, 'filename') || parametro(ctypeOrig, 'name');
  const anexo = dispOrig.toLowerCase().startsWith('attachment') || (nome !== '' && !tipo.startsWith('text/'));
  if (!anexo && tipo.startsWith('text/')) conteudo = paraUtf8(conteudo, parametro(ctypeOrig, 'charset'));
  return [{ tipo, nome: decodeCabecalho(nome), anexo, conteudo }];
}

/** O nome da tag que abre em `i` (`<nome` seguido de fim de palavra), entre os pedidos, ou null. */
function tagQueAbre(html: string, i: number, nomes: readonly string[]): string | null {
  for (const nome of nomes) {
    const fim = i + 1 + nome.length;
    if (html.slice(i + 1, fim).toLowerCase() !== nome) continue;
    const depois = html[fim];
    if (depois !== undefined && /\w/.test(depois)) continue;
    return nome;
  }
  return null;
}

/**
 * Troca `<nome\b[^>]*>…</nome>` (com `fechar`) ou `<nome\b[^>]*>` (sem) por
 * `troca`, como a regex global faria, mas numa passada só (revisão 1,
 * carga1-01): `/<(script|style)\b[^>]*>.*?<\/\1>/gis` e `/<li\b[^>]*>/gi`
 * têm custo quadrático em "<style>" ou "<li " repetidos sem fechamento
 * (560 KB = 8,4 s com o laço de eventos parado). O próximo ">" e o próximo
 * fechamento de cada nome são procurados uma vez e reaproveitados enquanto
 * estão à frente — cada busca anda só para a frente.
 */
function trocarTags(html: string, nomes: readonly string[], fechar: boolean, troca: string): string {
  let saida = '';
  let copiado = 0;
  let i = 0;
  let proximoMaior = -2;
  const proximoFecha = new Map<string, number>();
  for (;;) {
    i = html.indexOf('<', i);
    if (i === -1) break;
    const nome = tagQueAbre(html, i, nomes);
    if (nome === null) {
      i++;
      continue;
    }
    const aposNome = i + 1 + nome.length;
    if (proximoMaior !== -1 && proximoMaior < aposNome) proximoMaior = html.indexOf('>', aposNome);
    if (proximoMaior === -1) break; // sem ">" adiante, nenhuma outra tag fecha
    let fimDaTroca = proximoMaior + 1;
    if (fechar) {
      let f = proximoFecha.get(nome) ?? -2;
      if (f !== -1 && f < proximoMaior + 1) {
        const re = new RegExp(`</${nome}>`, 'gi');
        re.lastIndex = proximoMaior + 1;
        f = re.exec(html)?.index ?? -1;
        proximoFecha.set(nome, f);
      }
      if (f === -1) {
        i++;
        continue;
      }
      fimDaTroca = f + nome.length + 3;
    }
    saida += html.slice(copiado, i) + troca;
    copiado = fimDaTroca;
    i = fimDaTroca;
  }
  return saida + html.slice(copiado);
}

/** Mime::htmlParaTexto: o texto do HTML quando não há parte de texto. */
export function htmlParaTexto(html: string): string {
  let t = trocarTags(html, ['script', 'style'], true, '');
  t = t.replace(/<br\s*\/?>/gi, '\n');
  t = t.replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n');
  t = trocarTags(t, ['li'], false, '• ');
  t = semTagsPhp(t);
  t = decodificarEntidadesPhp(t);
  t = t.replace(/\n{3,}/g, '\n\n');
  return trimPhp(t);
}

const MESES: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};
const ZONAS: Record<string, number> = {
  ut: 0,
  utc: 0,
  gmt: 0,
  z: 0,
  est: -300,
  edt: -240,
  cst: -360,
  cdt: -300,
  mst: -420,
  mdt: -360,
  pst: -480,
  pdt: -420,
};

/**
 * A data do cabeçalho como o PHP a mostra: sem o dia da semana, pelo
 * strtotime (aqui: o formato do RFC 5322, "16 Dec 2026 15:30:00 -0300"), no
 * relógio de São Paulo (MS4, UTC−3 sem horário de verão). Fora do formato → ''.
 */
export function dataDoCabecalho(cru: string): string {
  const d = trimPhp(cru).replace(/^\s*[A-Za-z]{3,9},\s*/, '');
  const m =
    /^(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(?:([+-])(\d{2})(\d{2})|([A-Za-z]{1,5}))?/.exec(
      d,
    );
  if (!m) return '';
  const mes = MESES[m[2]!.toLowerCase()];
  if (mes === undefined) return '';
  let ano = Number(m[3]);
  if (m[3]!.length === 2) ano += ano < 70 ? 2000 : 1900;
  let deslocamento = 0;
  if (m[7]) deslocamento = (m[7] === '-' ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9]));
  else if (m[10]) {
    const z = ZONAS[m[10].toLowerCase()];
    if (z === undefined) return '';
    deslocamento = z;
  }
  const utc =
    Date.UTC(ano, mes, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)) - deslocamento * 60_000;
  if (Number.isNaN(utc)) return '';
  return new Date(utc - 3 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
}

/** Mime::mensagem: cabeçalhos, partes, primeiro texto e primeiro HTML, anexos medidos. */
export function lerMensagem(bruto: string): MensagemMime {
  const [cab, corpo] = separar(bruto);
  let texto = '';
  let html = '';
  const anexos: MensagemMime['anexos'] = [];
  for (const p of partes(cab, corpo, 0)) {
    if (p.anexo) {
      anexos.push({ nome: p.nome, tipo: p.tipo, bytes: p.conteudo.length });
      continue;
    }
    if (p.tipo === 'text/plain' && texto === '') texto = p.conteudo;
    else if (p.tipo === 'text/html' && html === '') html = p.conteudo;
  }
  if (texto === '' && html !== '') texto = htmlParaTexto(html);
  return {
    de: endereco(cab.from ?? ''),
    para: decodeCabecalho(cab.to ?? ''),
    assunto: decodeCabecalho(cab.subject ?? ''),
    data: dataDoCabecalho(cab.date ?? ''),
    messageId: (cab['message-id'] ?? '').replace(/^[<> ]+|[<> ]+$/g, ''),
    texto,
    html,
    anexos,
  };
}
