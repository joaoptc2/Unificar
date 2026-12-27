/**
 * Leitor MIME portado de core/src/Mime.php (docs/porte-meu-espaco.md MS97,
 * DMS5). As mensagens chegam como bytes; aqui viajam como texto "latin1"
 * (um caractere por byte, como a string do PHP) e só viram texto de verdade
 * no fim, com o charset de cada parte (UTF-8 válido é mantido; charset
 * desconhecido não derruba). Anexos só são medidos, nunca guardados.
 */
import { semTagsPhp } from '@unificar/documentos';
import { Meu, trimPhp } from '@unificar/shared';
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

/**
 * O \s do PCRE sem /u (o PHP do Mime.php não usa /u): espaço, \t, \n, \v,
 * \f, \r. O \s do JavaScript também casa U+00A0, U+3000 e outros espaços
 * Unicode — e, na cadeia latin1 dos bytes crus, o byte 0xA0 de um "à" em
 * UTF-8 (revisão 2, fid2-06; XMS25).
 */
const S = '[ \\t\\n\\x0B\\f\\r]';
const ESPACO = new RegExp(S);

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
  const a = new RegExp(`;${S}*${q}${S}*=${S}*"([^"]*)"`, 'i').exec(cabecalho);
  if (a) return a[1]!;
  const b = new RegExp(`;${S}*${q}${S}*=${S}*([^; \\t\\n\\x0B\\f\\r]+)`, 'i').exec(cabecalho);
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

const QUEBRA = new RegExp(`<br${S}*/?>`, 'gi');

/** Mime::htmlParaTexto: o texto do HTML quando não há parte de texto. */
export function htmlParaTexto(html: string): string {
  let t = trocarTags(html, ['script', 'style'], true, '');
  t = t.replace(QUEBRA, '\n');
  t = t.replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n');
  t = trocarTags(t, ['li'], false, '• ');
  t = semTagsPhp(t);
  t = decodificarEntidadesPhp(t);
  t = t.replace(/\n{3,}/g, '\n\n');
  return trimPhp(t);
}

const MESES: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

/**
 * As abreviações de fuso que o strtotime do PHP aceita, com o deslocamento
 * em SEGUNDOS a leste de UTC (as horas locais médias antigas têm segundos) (a tabela do timelib, a mesma no 8.3 e no 8.4;
 * conferida contra o PHP no diferencial `meu-funcoes`). "BRT", "BRST" e
 * "UT" não estão nela: o PHP devolve false, e a data fica vazia nos dois.
 */
// prettier-ignore
const ZONAS: Record<string, number> = {
  acdt: 37800, acst: 34200, addt: -7200, adt: -10800, aedt: 39600, aest: 36000, ahdt: -32400,
  ahst: -36000, akdt: -28800, akst: -32400, amt: -13840, apt: -10800, ast: -14400, awdt: 32400,
  awst: 28800, awt: -10800, bdst: 7200, bdt: -36000, bmt: -14309, bst: 3600, cast: 34200, cat: 7200,
  cddt: -14400, cdt: -18000, cemt: 10800, cest: 7200, cet: 3600, cmt: -15408, cpt: -18000, cst: -21600,
  cwt: -18000, chst: 36000, dmt: -1521, eat: 10800, eddt: -10800, edt: -14400, eest: 10800, eet: 7200,
  emt: -26248, ept: -14400, est: -18000, ewt: -14400, ffmt: -14660, fmt: -4056, gdt: 39600, gmt: 0,
  gst: 36000, hdt: -34200, hkst: 32400, hkt: 28800, hmt: -19776, hpt: -34200, hst: -36000, hwt: -34200,
  iddt: 14400, idt: 10800, imt: 25025, ist: 7200, jdt: 36000, jmt: 8440, jst: 32400, kdt: 36000,
  kmt: 5736, kst: 30600, lst: 9394, mddt: -18000, mdst: 16279, mdt: -21600, mest: 7200, met: 3600,
  mmt: 9017, mpt: -21600, msd: 14400, msk: 10800, mst: -25200, mwt: -21600, nddt: -5400, ndt: -9052,
  npt: -9000, nst: -12600, nwt: -9000, nzdt: 46800, nzmt: 41400, nzst: 43200, pddt: -21600, pdt: -25200,
  pkst: 21600, pkt: 18000, plmt: 25590, pmt: -13236, ppmt: -17340, ppt: -25200, pst: -28800, pwt: -25200,
  qmt: -18840, rmt: 5794, sast: 7200, sdmt: -16800, sjmt: -20173, smt: -13884, sst: -39600, tbmt: 10751,
  tmt: 12344, uct: 0, utc: 0, wast: 7200, wat: 3600, wemt: 7200, west: 3600, wet: 0, wib: 25200,
  wita: 28800, wit: 32400, wmt: 5040, yddt: -25200, ydt: -28800, ypt: -28800, yst: -32400, ywt: -28800,
  // fusos militares de uma letra (sem o J, que o PHP recusa)
  a: 3600, b: 7200, c: 10800, d: 14400, e: 18000, f: 21600, g: 25200, h: 28800, i: 32400, k: 36000,
  l: 39600, m: 43200, n: -3600, o: -7200, p: -10800, q: -14400, r: -18000, s: -21600, t: -25200,
  u: -28800, v: -32400, w: -36000, x: -39600, y: -43200, z: 0,
};

/** O dia da semana na frente (Mime.php:164; o \s do PCRE sem /u). */
const SEM_DIA_DA_SEMANA = new RegExp(`^${S}*[A-Za-z]{3,9},${S}*`);
const DIA_MES_ANO = /^(\d{1,2})[ \t-]+([A-Za-z]{3,9})\.?[ \t-]+(\d{4}|\d{2})(?![\d])/;
const MES_DIA_ANO = /^([A-Za-z]{3,9})\.?[ \t]+(\d{1,2})[ \t,]+(\d{4})(?![\d])/;
const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})(?![\d])/;
/** A hora: minutos e segundos com 1 ou 2 dígitos (com AM/PM, só 2: a conferência é no código). */
const HORA =
  /^[ \t,]*T?(\d{1,2})[:.](\d{1,2})(?:[:.](\d{1,2})(?:[.,]\d+)?)?(?:[ \t]*([AaPp])\.?[Mm]\.?(?![A-Za-z]))?/;
/** O que o timelib pula entre os pedaços depois da hora: espaço, tab, vírgula e ponto. */
const SEP = '[ \\t.,]*';
/** O primeiro fuso numérico: "+0100", "-03", "+01:00", "GMT+1" (o "GMT" só em maiúsculas, como no timelib). */
const DESLOCAMENTO = new RegExp(`^${SEP}(?:GMT)?([+-])(\\d{1,2})(?::?(\\d{2}))?(?![\\d])`);
/** O segundo fuso numérico, que o timelib só reconhece (a regra `tzcorrection`) e ignora. */
const OUTRO_DESLOCAMENTO = new RegExp(`^${SEP}(?:GMT)?[+-](?:2[0-4]|[01]?[0-9]):?(?:[0-5]?[0-9])?`);
/** A regra `tz` do timelib: até 6 letras, com um parêntese logo antes e um logo depois, ou sem. */
const ABREVIACAO = new RegExp(`^${SEP}\\(?([A-Za-z]{1,6})\\)?`);
const FIM = new RegExp(`^${SEP}$`);

/**
 * A data do cabeçalho como o PHP a mostra: sem o dia da semana, pelo
 * strtotime, em date('Y-m-d H:i:s') no fuso de São Paulo (Mime.php:157-171,
 * ImapCliente.php:152-160). Revisão 2 (fid2-03; XMS39): o instante vai ao
 * relógio de São Paulo pelo tzdata (America/Sao_Paulo), com o horário de
 * verão histórico (até 2019), e não mais por UTC−3 fixo; aceitos os
 * formatos que as mensagens usam e o strtotime lê — "16 Dec 2026 15:30:00",
 * "Dec 16 2026", "2026-12-16 15:30", com "T" ou não, AM/PM, segundos com
 * fração —, o deslocamento numérico (com ou sem ":", com ou sem "GMT"), as
 * abreviações da tabela do PHP e um comentário de uma palavra; sem fuso, a
 * hora é a de São Paulo. Fora disso → '' (formatos raros que o strtotime
 * ainda leria ficam vazios: XMS39).
 */
export function dataDoCabecalho(cru: string): string {
  let d = trimPhp(cru).replace(SEM_DIA_DA_SEMANA, '');
  let ano: number;
  let mes: number | undefined;
  let dia: number;
  let m: RegExpExecArray | null;
  if ((m = ISO.exec(d))) {
    ano = Number(m[1]);
    mes = Number(m[2]) - 1;
    dia = Number(m[3]);
    if (mes < 0 || mes > 11) return '';
  } else if ((m = DIA_MES_ANO.exec(d))) {
    dia = Number(m[1]);
    mes = MESES[m[2]!.toLowerCase()];
    ano = Number(m[3]);
    if (m[3]!.length === 2) ano += ano < 70 ? 2000 : 1900;
  } else if ((m = MES_DIA_ANO.exec(d))) {
    mes = MESES[m[1]!.toLowerCase()];
    dia = Number(m[2]);
    ano = Number(m[3]);
  } else return '';
  if (mes === undefined || dia > 31) return '';
  d = d.slice(m[0].length);
  let hora = 0;
  let minuto = 0;
  let segundo = 0;
  const h = HORA.exec(d);
  if (h) {
    hora = Number(h[1]);
    minuto = Number(h[2]);
    segundo = Number(h[3] ?? 0);
    if (minuto > 59 || segundo > 60) return '';
    if (h[4]) {
      // Com AM/PM, o timelib quer minutos e segundos com 2 dígitos ("3:3 PM" é false).
      if (hora < 1 || hora > 12 || h[2]!.length < 2 || (h[3] !== undefined && h[3].length < 2)) return '';
      hora = (hora % 12) + (h[4].toLowerCase() === 'p' ? 12 : 0);
    } else if (hora > 24) return '';
    d = d.slice(h[0].length);
  }
  // Os fusos, como o timelib: o primeiro vale (numérico ou da tabela; fora dela → ''), o segundo
  // só é reconhecido e ignorado ("Double timezone specification" é aviso), o terceiro é erro.
  // O "(UTC)" é um fuso, não um comentário (revisão 3, fid2-03): antes, a hora sem outro fuso
  // ficava como se fosse de São Paulo, 3 ou 4 horas fora.
  let deslocamento: number | null = null;
  for (let fusos = 0; ; fusos++) {
    const n = (fusos === 0 ? DESLOCAMENTO : OUTRO_DESLOCAMENTO).exec(d);
    const z = n ? null : ABREVIACAO.exec(d);
    const achado = n ?? z;
    if (!achado) break;
    if (fusos === 2) return '';
    if (fusos === 0 && n) {
      const hh = Number(n[2]);
      const mm = Number(n[3] ?? 0);
      if (hh > 24 || mm > 59) return '';
      deslocamento = (n[1] === '-' ? -1 : 1) * (hh * 3600 + mm * 60);
    } else if (fusos === 0) {
      const desl = ZONAS[z![1]!.toLowerCase()];
      if (desl === undefined) return '';
      deslocamento = desl;
    }
    d = d.slice(achado[0].length);
  }
  if (!FIM.test(d)) return '';
  // Date.UTC rola o dia 0 e o 30 de fevereiro para o mês vizinho, como o strtotime.
  const parede = Date.UTC(ano, mes, dia, hora, minuto, segundo);
  if (Number.isNaN(parede)) return '';
  const instante =
    deslocamento !== null
      ? parede - deslocamento * 1000
      : Meu.instanteEmSaoPaulo(new Date(parede).toISOString().slice(0, 19).replace('T', ' '));
  return Meu.dataHoraEmSaoPaulo(instante);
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
