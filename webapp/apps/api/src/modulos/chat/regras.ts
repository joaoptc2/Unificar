/**
 * Regras puras do chat portadas do PHP (docs/porte-chat.md §3.3), conferidas
 * contra as funções de verdade pelo diferencial chat-regras: o saneamento do
 * Sanitize, o slug, a validação do emoji da reação, os tokens de menção, o
 * nome do emoji personalizado e a janela de exclusão em texto. E as peças das
 * divergências: o título de notificação que cabe no notificar() (XC7) e a
 * base do slug que cabe na coluna (XC14).
 */
import { trimPhp } from '@unificar/shared';

/** Conteúdo e edição: mb_substr(..., 0, 10000) (ApiController:48 e :232). */
export const CARACTERES_MAX_CONTEUDO = 10_000;
/** Nome de canal e de categoria: mb_substr(..., 0, 200). */
export const CARACTERES_MAX_NOME = 200;
/** Tópico do canal: mb_substr(..., 0, 500). */
export const CARACTERES_MAX_TOPICO = 500;
/** Termo da busca de mensagens (SearchController:223) e da pesquisa de pessoas (ApiController:519). */
export const CARACTERES_MAX_BUSCA = 200;
export const CARACTERES_MAX_PESQUISA_PESSOAS = 100;
/** Coluna TEXT do MariaDB (description do canal): 65 535 bytes em UTF-8 (XC15). */
export const BYTES_MAX_TEXT = 65_535;
/** Coluna VARCHAR(200) do slug (XC14). */
export const CARACTERES_MAX_SLUG = 200;
/** Título de notifications (VARCHAR(190), o limite do notificar() do núcleo). */
export const CARACTERES_MAX_TITULO = 190;

/** Sem metades de par substituto (um JSON pode trazer "\ud800"): viram U+FFFD antes de qualquer conta. */
export function bemFormado(v: string): string {
  // O String.prototype.toWellFormed (ES2024) fora do lib ES2023 do projeto.
  return v.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
}

/** mb_substr($v, 0, $n) do PHP em UTF-8: conta pontos de código, não unidades UTF-16. */
export function mbSubstr(v: string, n: number): string {
  let i = 0;
  let pontos = 0;
  while (i < v.length && pontos < n) {
    const c = v.codePointAt(i)!;
    i += c > 0xffff ? 2 : 1;
    pontos++;
  }
  return v.slice(0, i);
}

/** mb_strlen do PHP em UTF-8. */
export function mbStrlen(v: string): number {
  let n = 0;
  for (const _ of v) n++;
  return n;
}

/** Sanitize::string: aparado (o trim do PHP) e com \r\n e \r virando \n. */
export function saneado(v: string): string {
  return trimPhp(bemFormado(v).replace(/\r\n?/g, '\n'));
}

/** O conteúdo de uma mensagem como o PHP o grava: saneado e cortado em 10 000 caracteres. */
export function conteudoDaMensagem(v: string): string {
  return mbSubstr(saneado(v), CARACTERES_MAX_CONTEUDO);
}

/** Bytes de um texto em UTF-8 (o que o MariaDB conta numa coluna TEXT). */
export function bytesUtf8(v: string): number {
  return Buffer.byteLength(v, 'utf8');
}

/** Sanitize::slug (modules/chat/app/helpers/Sanitize.php:55-68). */
export function slugComoOPhp(v: string): string {
  let s = trimPhp(bemFormado(v)).toLowerCase();
  s = s.replace(/[àáâãäå]/gu, 'a');
  s = s.replace(/[èéêë]/gu, 'e');
  s = s.replace(/[ìíîï]/gu, 'i');
  s = s.replace(/[òóôõö]/gu, 'o');
  s = s.replace(/[ùúûü]/gu, 'u');
  s = s.replace(/ç/gu, 'c');
  s = s.replace(/ñ/gu, 'n');
  s = s.replace(/[^a-z0-9]+/g, '-');
  return s.replace(/^-+|-+$/g, '');
}

/**
 * XC14: a base do slug com espaço para o sufixo "-<10 dígitos>" dentro dos
 * 200 caracteres da coluna (o PHP passava do tamanho e o banco em modo
 * estrito recusava o canal).
 */
export function baseDoSlug(slug: string, reservar = 11): string {
  return slug.slice(0, CARACTERES_MAX_SLUG - reservar).replace(/-+$/, '');
}

/**
 * O emoji de uma reação é aceito? (ApiController:336-347): personalizado
 * `:nome:` ou um emoji de verdade — até 12 caracteres, sem <, >, aspas,
 * espaço (o do Unicode, como o \s do PHP) nem letra ou dígito ASCII. Recebe o texto já como o PHP o
 * lê: saneado e cortado em 50.
 */
export function emojiDaReacaoValido(emoji: string): boolean {
  const personalizado = /^:[a-z0-9_]{1,48}:$/.test(emoji);
  const deVerdade = emoji !== '' && mbStrlen(emoji) <= 12 && !PROIBIDOS_NO_EMOJI.test(emoji);
  return personalizado || deVerdade;
}

/**
 * O \s do PHP com /u: o PHP liga o PCRE2_UCP junto com o /u, e o \s vira o
 * \h e o \v do PCRE2 — espaços horizontais e verticais do Unicode, com o
 * U+0085 e o U+180E, sem o U+FEFF (o \s do JavaScript é outro conjunto).
 */
const ESPACO_PHP =
  '\\t\\n\\v\\f\\r \\u0085\\u00A0\\u1680\\u180E\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000';
/** [<>"\'\s A-Za-z0-9] do toggleReaction, com o \s do PHP. */
const PROIBIDOS_NO_EMOJI = new RegExp(`[<>"'${ESPACO_PHP}A-Za-z0-9]`, 'u');

/** O emoji como o PHP o recebe: mb_substr(Sanitize::string(...), 0, 50). */
export function emojiDaEntrada(v: string): string {
  return mbSubstr(saneado(v), 50);
}

/** Menções coletivas (ApiController:23): @canal/@channel/@todos → todos; @here/@aqui → os online. */
export const MENCOES_COLETIVAS: Readonly<Record<string, 'channel' | 'here'>> = {
  canal: 'channel',
  channel: 'channel',
  todos: 'channel',
  here: 'here',
  aqui: 'here',
};

/**
 * Os tokens de menção do texto (processMentions, ApiController:783-797):
 * `@` sem letra, número, marca combinante, pontuação conectora ou `@` antes
 * (o \w do PHP com /u é Unicode), seguido de letras, números, `_`, `.` e
 * `-`; repetidos contam uma vez, na ordem em que aparecem (array_unique).
 * Devolve o token e a chave (em minúsculas, sem os pontos do fim).
 */
export function tokensDeMencao(conteudo: string): { token: string; chave: string }[] {
  if (conteudo === '') return [];
  const vistos = new Set<string>();
  const saida: { token: string; chave: string }[] = [];
  // (?<![\w@]) do PHP: com o /u (PCRE2_UCP) o \w é, no PCRE2 10.43 ou mais
  // novo (o PHP 8.4 da produção), [\p{L}\p{N}\p{Mn}\p{Pc}] — o 10.42 do PHP
  // 8.3 local não tinha \p{Mn} nem \p{Pc} (fid1-01; porte-chat.md §12.2).
  for (const m of conteudo.matchAll(/(?<![\p{L}\p{N}\p{Mn}\p{Pc}_@])@([\p{L}\p{N}_.-]+)/gu)) {
    const token = m[1]!;
    if (vistos.has(token)) continue;
    vistos.add(token);
    saida.push({ token, chave: token.replace(/\.+$/, '').toLowerCase() });
  }
  return saida;
}

/**
 * O nome do emoji personalizado (AdminController:172-174): sem `:`, espaço e
 * tab nas pontas, em minúsculas, o que não é [a-z0-9_] vira `_`, até 50, sem
 * `_` nas pontas.
 */
export function nomeDoEmoji(v: string): string {
  const cru = saneado(v).replace(/^[: \t]+|[: \t]+$/g, '');
  const nome = mbSubstr(cru.toLowerCase().replace(/[^a-z0-9_]+/g, '_'), 50);
  return nome.replace(/^_+|_+$/g, '');
}

/** "1 minuto", "5 minutos", "2 horas", "30 segundos" (ApiController::janelaEmTexto). */
export function janelaEmTexto(segundos: number): string {
  if (segundos % 3600 === 0 && segundos >= 3600) {
    const h = segundos / 3600;
    return `${h}${h === 1 ? ' hora' : ' horas'}`;
  }
  if (segundos % 60 === 0 && segundos >= 60) {
    const m = segundos / 60;
    return `${m}${m === 1 ? ' minuto' : ' minutos'}`;
  }
  return `${segundos}${segundos === 1 ? ' segundo' : ' segundos'}`;
}

/** Message::deleteWindowSeconds: padrão 60; vazio ou não numérico → 60; de 0 a 86 400. */
export function janelaDeExclusao(valor: string | undefined): number {
  const v = valor ?? '60';
  if (v === '' || !/^[0-9]+$/.test(v)) return 60;
  return Math.max(0, Math.min(86_400, Number(v)));
}

/**
 * XC7: título de notificação que o notificar() aceita — sem quebra de linha
 * nem NUL (o nome de um canal pode ter \n) e até 190 unidades (o Zod conta
 * UTF-16; o VARCHAR, pontos de código: o menor dos dois vale), cortado com
 * reticências sem partir um par substituto. O PHP, desde a U6 (23/12/2026),
 * corta em pontos de código e grava a quebra de linha (Notifications::caber):
 * os dois só diferem com caractere fora do BMP ou \r, \n e \0 no título
 * (chat-regras.test.ts).
 */
export function tituloDoAviso(titulo: string): string {
  const t = titulo.replace(/[\r\n\0]+/g, ' ');
  if (t.length <= CARACTERES_MAX_TITULO) return t;
  let corte = CARACTERES_MAX_TITULO - 1;
  const c = t.charCodeAt(corte - 1);
  if (c >= 0xd800 && c <= 0xdbff) corte--;
  return `${t.slice(0, corte)}…`;
}

/** O status aceito pelo userStatus (ApiController:504). */
export function statusValido(v: string): v is 'online' | 'away' | 'dnd' | 'offline' {
  return v === 'online' || v === 'away' || v === 'dnd' || v === 'offline';
}

/** Escapa os curingas do LIKE (Message::escapeLike e User::search). */
export function escaparLike(v: string): string {
  return v.replace(/[\\%_]/g, (c) => `\\${c}`);
}
