/**
 * A mensagem MIME como o Mailer do PHP a monta (NC23–NC25;
 * N/Mailer.php:327-337, 435-553): cabeçalhos na mesma ordem, a versão em
 * texto ANTES da HTML, quebras CRLF, linha começando com ponto dobrada e o
 * assunto codificado sem dobrar a linha. Uma divergência: as partes vão em
 * quoted-printable, não em "8bit" (PDN11). O diferencial compara a mensagem
 * que chega ao SMTP de teste byte a byte depois de decodificar as partes,
 * trocando só Date, Message-ID e a fronteira (aleatórios).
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
 * "A próxima ocorrência a partir de i" sem reler o texto (seg2-03). As
 * perguntas andam quase sempre para a frente: a última resposta vale para
 * todo i entre a pergunta anterior e ela, e "nenhuma" vale para todo i
 * depois. Uma pergunta para trás (raro) relê só até a resposta guardada.
 */
class Proxima {
  private desde = Number.POSITIVE_INFINITY;
  private achada = -1;

  constructor(private readonly buscar: (i: number) => number) {}

  em(i: number): number {
    if (i >= this.desde && (this.achada < 0 || i <= this.achada)) return this.achada;
    const r = this.buscar(i);
    this.desde = i;
    this.achada = r;
    return r;
  }
}

/** Busca sem distinguir maiúsculas do A–Z (as /i do PCRE): `alvo` já em minúsculas. */
function buscaSemCaixa(texto: string, alvo: string): (i: number) => number {
  const re = new RegExp(alvo.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'), 'gi');
  return (i) => {
    re.lastIndex = i;
    const m = re.exec(texto);
    return m ? m.index : -1;
  };
}

/**
 * `<NOME\b[^>]*>` (com /i), trocada por `troca` — o `<li\b[^>]*>` e o
 * `<(td|th)\b[^>]*>` do PHP. Linear: sem um ">" adiante, nenhuma abertura
 * seguinte casa, e a expressão do JavaScript relia o texto até o fim a cada
 * "<li" (seg2-03).
 */
function trocarEtiquetas(texto: string, nomes: string, troca: string): string {
  const abertura = new RegExp(`<(?:${nomes})\\b`, 'gi');
  const maior = new Proxima((i) => texto.indexOf('>', i));
  const partes: string[] = [];
  let copiado = 0;
  for (let m = abertura.exec(texto); m; m = abertura.exec(texto)) {
    const g = maior.em(m.index + m[0].length);
    if (g < 0) break;
    partes.push(texto.slice(copiado, m.index), troca);
    copiado = g + 1;
    abertura.lastIndex = g + 1;
  }
  if (copiado === 0) return texto;
  partes.push(texto.slice(copiado));
  return partes.join('');
}

/**
 * `<(script|style|head)\b[^>]*>.*?</\1>` (/is) trocada por nada, com a
 * semântica da expressão e em tempo linear (seg2-03): a etiqueta vai até o
 * primeiro ">", e o bloco até o primeiro fechamento do MESMO nome.
 */
function semBlocos(texto: string): string {
  const abertura = /<(script|style|head)\b/gi;
  const maior = new Proxima((i) => texto.indexOf('>', i));
  const fechos = new Map<string, Proxima>();
  const fecho = (nome: string) => {
    let f = fechos.get(nome);
    if (!f) fechos.set(nome, (f = new Proxima(buscaSemCaixa(texto, `</${nome}>`))));
    return f;
  };
  const partes: string[] = [];
  let copiado = 0;
  for (let m = abertura.exec(texto); m; m = abertura.exec(texto)) {
    const nome = m[1]!.toLowerCase();
    const g = maior.em(m.index + m[0].length);
    if (g < 0) break;
    const c = fecho(nome).em(g + 1);
    if (c < 0) {
      // Sem fechamento deste nome adiante: as aberturas seguintes deste nome também falham; as dos
      // outros nomes ainda podem casar.
      abertura.lastIndex = m.index + 1;
      continue;
    }
    partes.push(texto.slice(copiado, m.index));
    copiado = c + nome.length + 3;
    abertura.lastIndex = copiado;
  }
  if (copiado === 0) return texto;
  partes.push(texto.slice(copiado));
  return partes.join('');
}

/**
 * `<div[^>]*display:\s*none[^>]*>.*?</div>` (/is) trocada por nada, em tempo
 * linear (seg2-03): a etiqueta vai até o primeiro ">" depois do "<div"; casa
 * se nela houver "display:" + espaços + "none" e, depois dela, um "</div>".
 */
function semPreviaEscondida(texto: string): string {
  const abertura = /<div/gi;
  const escondida = new RegExp(`display:${S}*none`, 'gi');
  const maior = new Proxima((i) => texto.indexOf('>', i));
  const fecho = new Proxima(buscaSemCaixa(texto, '</div>'));
  // Por etiqueta (o mesmo ">"), o maior começo de um "display:none" dentro dela.
  let etiquetaAte = -1;
  let ultimaEscondida = -1;
  const partes: string[] = [];
  let copiado = 0;
  for (let m = abertura.exec(texto); m; m = abertura.exec(texto)) {
    const inicio = m.index + 4;
    const g = maior.em(inicio);
    if (g < 0) break;
    if (g !== etiquetaAte) {
      // Procurado só dentro da etiqueta: a busca no texto inteiro relia até o fim a cada "<div".
      etiquetaAte = g;
      ultimaEscondida = -1;
      const etiqueta = texto.slice(inicio, g);
      escondida.lastIndex = 0;
      for (let e = escondida.exec(etiqueta); e; e = escondida.exec(etiqueta))
        ultimaEscondida = inicio + e.index;
    }
    if (ultimaEscondida < inicio) {
      // Nenhuma outra abertura desta etiqueta tem "display:none" depois dela: pula a etiqueta.
      abertura.lastIndex = g;
      continue;
    }
    const c = fecho.em(g + 1);
    if (c < 0) break;
    partes.push(texto.slice(copiado, m.index));
    copiado = c + 6;
    abertura.lastIndex = copiado;
  }
  if (copiado === 0) return texto;
  partes.push(texto.slice(copiado));
  return partes.join('');
}

/**
 * Os links, com a semântica de `<a\b[^>]*href=(['"])(.*?)\1[^>]*>(.*?)</a>`
 * (/is) do PHP e em tempo linear (seg2-03). A expressão do JavaScript, com os
 * dois quantificadores preguiçosos encadeados que atravessam o ">", crescia
 * mais que cúbico num `</a>` faltando ou num href com aspa aberta: segundos a
 * horas de laço de eventos parado, com a conversa SMTP aberta. Numa abertura
 * `<a`, o `[^>]*` guloso vai até o primeiro ">" e volta: tenta o ÚLTIMO
 * `href=` + aspa da etiqueta primeiro; para cada um, a aspa que fecha é a
 * primeira igual adiante, o ">" depois dela é o primeiro, e o rótulo vai até
 * o primeiro `</a>` depois dele — se qualquer um faltar, as aspas seguintes
 * também não servem, e o `href=` anterior é tentado. Abertura sem nenhum
 * `href=` que sirva: as outras aberturas da mesma etiqueta também não servem.
 *
 * XN26: onde o PCRE do PHP passa do pcre.backtrack_limit (o mesmo texto
 * patológico), o preg_replace_callback devolve null e o PHP pula a troca de
 * TODOS os links do corpo; aqui a troca segue a semântica da expressão.
 */
function trocarLinks(texto: string, trocar: (href: string, rotuloHtml: string) => string): string {
  const abertura = /<a\b/gi;
  const href = /href=['"]/gi;
  const maior = new Proxima((i) => texto.indexOf('>', i));
  const proximaAspa = (aspa: string) => new Proxima((i) => texto.indexOf(aspa, i));
  const aspas = { "'": proximaAspa("'"), '"': proximaAspa('"') };
  // Cada sequência de perguntas anda para a frente na sua própria memória: o "</a>" depois do
  // ">" da etiqueta e, para a aspa que só fecha depois dela (no máximo uma por tipo de aspa e
  // etiqueta), o ">" e o "</a>" seguintes — por tipo de aspa.
  const fechoDaEtiqueta = new Proxima(buscaSemCaixa(texto, '</a>'));
  const longe = {
    "'": {
      maior: new Proxima((i) => texto.indexOf('>', i)),
      fecho: new Proxima(buscaSemCaixa(texto, '</a>')),
    },
    '"': {
      maior: new Proxima((i) => texto.indexOf('>', i)),
      fecho: new Proxima(buscaSemCaixa(texto, '</a>')),
    },
  };
  const partes: string[] = [];
  let copiado = 0;
  for (let m = abertura.exec(texto); m; m = abertura.exec(texto)) {
    const inicio = m.index + 2;
    const fimDaEtiqueta = maior.em(inicio);
    const limite = fimDaEtiqueta < 0 ? texto.length : fimDaEtiqueta;
    // Os `href=` + aspa da etiqueta (procurados só nela), do último para o primeiro.
    const etiqueta = texto.slice(inicio, limite);
    const candidatos: number[] = [];
    href.lastIndex = 0;
    for (let h = href.exec(etiqueta); h; h = href.exec(etiqueta)) candidatos.push(inicio + h.index);
    let achou: { h: number; e: number; g: number; c: number } | null = null;
    for (let k = candidatos.length - 1; k >= 0 && !achou; k--) {
      const h = candidatos[k]!;
      const aspa = texto[h + 5] as "'" | '"';
      const e = aspas[aspa].em(h + 6);
      if (e < 0) continue;
      let g: number;
      let c: number;
      if (fimDaEtiqueta >= 0 && e < fimDaEtiqueta) {
        g = fimDaEtiqueta;
        c = fechoDaEtiqueta.em(g + 1);
      } else {
        g = longe[aspa].maior.em(e + 1);
        if (g < 0) continue;
        c = longe[aspa].fecho.em(g + 1);
      }
      if (c < 0) continue;
      achou = { h, e, g, c };
    }
    if (!achou) {
      if (fimDaEtiqueta < 0) break;
      abertura.lastIndex = fimDaEtiqueta;
      continue;
    }
    partes.push(
      texto.slice(copiado, m.index),
      trocar(texto.slice(achou.h + 6, achou.e), texto.slice(achou.g + 1, achou.c)),
    );
    copiado = achou.c + 4;
    abertura.lastIndex = copiado;
  }
  if (copiado === 0) return texto;
  partes.push(texto.slice(copiado));
  return partes.join('');
}

/**
 * Mailer::htmlParaTexto: fora script/style/head e a prévia escondida; link
 * vira "rótulo (endereço)"; lista, quebra e fim de bloco viram quebras;
 * célula vira tabulação; sem etiquetas; entidades decodificadas; espaços
 * juntados; no máximo uma linha em branco seguida. As trocas que relêem o
 * texto (blocos, prévia, links, `<li>`, `<td>`) são varreduras lineares com
 * a semântica das expressões do PHP (seg2-03).
 */
export function htmlParaTexto(html: string): string {
  let t = html;
  t = semBlocos(t);
  t = semPreviaEscondida(t);
  t = trocarLinks(t, (href, rotuloHtml) => {
    const url = trimPhp(decodificarEntidadesPhp(href));
    const rotulo = trimPhp(semTagsPhp(rotuloHtml));
    if (url === '' || url.startsWith('mailto:')) return rotulo;
    return rotulo === '' || rotulo === url ? url : `${rotulo} (${url})`;
  });
  t = trocarEtiquetas(t, 'li', '\n- ');
  t = t.replace(new RegExp(`<br${S}*/?>`, 'gi'), '\n');
  t = t.replace(/<\/(p|div|tr|h[1-6]|ul|ol|table)>/gi, '\n\n');
  t = trocarEtiquetas(t, 'td|th', '\t');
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

const HEX = '0123456789ABCDEF';

/**
 * Quoted-printable (RFC 2045 §6.7) em bytes. Cada quebra do texto (\r\n,
 * \r ou \n) vira \r\n — a normalização do Mailer::body; cada linha vira
 * linhas de no máximo 76 caracteres, com "=" no fim das quebras suaves; fora
 * de "!".."~" (e o próprio "="), o byte vira "=XX" — inclusive o espaço ou a
 * tabulação no fim de uma linha e o "." no começo de uma (não depende do
 * ponto dobrado da conversa SMTP).
 *
 * carga2-01: direto em Buffer, numa passada que mede e noutra que escreve. A
 * versão por string (uma string por byte e uma árvore de concatenações por
 * linha) gastava ~30 bytes de heap por byte do corpo: um comunicado de ~10 MB
 * (imagem colada) estourava o heap de 256 MB da tarefa, que o PHP entrega
 * com 80 MB.
 *
 * PDN11 (docs/porte-nucleo.md §6): o PHP manda as partes em "8bit", sem
 * limite de linha, e a casca sozinha já passa de 998 bytes numa linha só —
 * acima do limite do SMTP (RFC 5321 §4.5.3.1.6). Um servidor no caminho
 * pode recusar a mensagem ou quebrar a linha no meio (de um endereço de
 * link ou de uma letra acentuada). O cliente de e-mail decodifica e mostra
 * o mesmo texto.
 */
export function quotedPrintable(entrada: Buffer): Buffer {
  const tamanho = passadaQuotedPrintable(entrada, null);
  const saida = Buffer.allocUnsafe(tamanho);
  passadaQuotedPrintable(entrada, saida);
  return saida;
}

/** Uma passada do quoted-printable: sem `saida`, só mede. */
function passadaQuotedPrintable(e: Buffer, saida: Buffer | null): number {
  const n = e.length;
  let o = 0;
  let i = 0;
  let primeira = true;
  for (;;) {
    let fim = i;
    while (fim < n && e[fim] !== 0x0d && e[fim] !== 0x0a) fim++;
    if (!primeira) {
      if (saida) {
        saida[o] = 0x0d;
        saida[o + 1] = 0x0a;
      }
      o += 2;
    }
    primeira = false;
    let atual = 0;
    for (let k = i; k < fim; k++) {
      const b = e[k]!;
      const literal = (b >= 0x21 && b <= 0x7e && b !== 0x3d) || ((b === 0x20 || b === 0x09) && k < fim - 1);
      // 75 + o "=" da quebra suave = 76, o máximo da RFC 2045.
      if (atual + (literal ? 1 : 3) > 75) {
        if (saida) {
          saida[o] = 0x3d;
          saida[o + 1] = 0x0d;
          saida[o + 2] = 0x0a;
        }
        o += 3;
        atual = 0;
      }
      if (literal && !(atual === 0 && b === 0x2e)) {
        if (saida) saida[o] = b;
        o += 1;
        atual += 1;
      } else {
        if (saida) {
          saida[o] = 0x3d;
          saida[o + 1] = HEX.charCodeAt(b >> 4);
          saida[o + 2] = HEX.charCodeAt(b & 15);
        }
        o += 3;
        atual += 3;
      }
    }
    if (fim >= n) return o;
    i = e[fim] === 0x0d && e[fim + 1] === 0x0a ? fim + 2 : fim + 1;
  }
}

/** O quoted-printable de um texto (as quebras normalizadas para \r\n), como texto. */
export function codificarQuotedPrintable(texto: string): string {
  return quotedPrintable(Buffer.from(texto, 'utf8')).toString('latin1');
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
  // PDN11 (XN20): quoted-printable no lugar do 8bit do PHP (linhas de até 76 caracteres).
  if (fronteira === null) linhas.push('Content-Transfer-Encoding: quoted-printable');
  linhas.push('Auto-Submitted: auto-generated');
  if (responder !== '' && ehEmail(responder)) linhas.push(`Reply-To: <${responder}>`);
  return linhas;
}

/**
 * A mensagem inteira que vai depois do DATA (sem o "." final), em pedaços de
 * bytes, na ordem: cabeçalhos, To e Subject, linha em branco, corpo
 * (Mailer::body: com texto, multipart/alternative com o texto primeiro; cada
 * parte em quoted-printable — PDN11, o PHP manda "8bit"); linha começando
 * com "." vira "..".
 *
 * carga2-01: em pedaços, sem juntar o corpo numa string só — a tarefa
 * escreve um por um no socket, respeitando o ritmo dele. A versão em texto
 * corre aqui, antes da conversa (seg2-03): nada de conta longa com a conexão
 * aberta.
 */
export function montarMensagemEmPartes(
  cfg: CabecalhoDoEnvio,
  destino: string,
  assunto: string,
  html: string,
  opcoes: { responderPara?: string } = {},
): Buffer[] {
  const texto = htmlParaTexto(html);
  const fronteira = texto !== '' ? fronteiraNova() : null;
  const linhas = cabecalhos(cfg, fronteira, opcoes);
  linhas.push(`To: <${destino}>`, `Subject: ${codificarCabecalho(assunto)}`);
  const ascii = (t: string) => Buffer.from(t, 'utf8');
  const qpHtml = quotedPrintable(Buffer.from(html, 'utf8'));
  const partes =
    fronteira === null
      ? [ascii(`${linhas.join('\r\n')}\r\n\r\n`), qpHtml]
      : [
          ascii(
            `${linhas.join('\r\n')}\r\n\r\n` +
              `--${fronteira}\r\n` +
              'Content-Type: text/plain; charset=UTF-8\r\n' +
              'Content-Transfer-Encoding: quoted-printable\r\n\r\n',
          ),
          quotedPrintable(Buffer.from(texto, 'utf8')),
          ascii(
            '\r\n\r\n' +
              `--${fronteira}\r\n` +
              'Content-Type: text/html; charset=UTF-8\r\n' +
              'Content-Transfer-Encoding: quoted-printable\r\n\r\n',
          ),
          qpHtml,
          ascii(`\r\n\r\n--${fronteira}--\r\n`),
        ];
  return pontoDobrado(partes);
}

/**
 * preg_replace('/^\./m', '..') sobre os pedaços (o "^" do PCRE em
 * multilinha é o começo e o depois de cada \n), copiando só o pedaço que
 * tiver o que dobrar. No quoted-printable nenhuma linha começa com ".".
 */
export function pontoDobrado(partes: Buffer[]): Buffer[] {
  let inicioDeLinha = true;
  return partes.map((p) => {
    const posicoes: number[] = [];
    if (p.length > 0 && inicioDeLinha && p[0] === 0x2e) posicoes.push(0);
    for (let k = p.indexOf('\n.'); k >= 0; k = p.indexOf('\n.', k + 1)) posicoes.push(k + 1);
    if (p.length > 0) inicioDeLinha = p[p.length - 1] === 0x0a;
    if (posicoes.length === 0) return p;
    const saida = Buffer.allocUnsafe(p.length + posicoes.length);
    let o = 0;
    let de = 0;
    for (const pos of posicoes) {
      o += p.copy(saida, o, de, pos);
      saida[o++] = 0x2e;
      de = pos;
    }
    p.copy(saida, o, de);
    return saida;
  });
}

/** A mensagem inteira como texto (os testes; o envio usa os pedaços). */
export function montarMensagem(
  cfg: CabecalhoDoEnvio,
  destino: string,
  assunto: string,
  html: string,
  opcoes: { responderPara?: string } = {},
): string {
  return Buffer.concat(montarMensagemEmPartes(cfg, destino, assunto, html, opcoes)).toString('utf8');
}
