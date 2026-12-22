/**
 * Endereço de e-mail e higiene do texto que entra no protocolo (NC19;
 * N/MailConfig.php:253-287): o filter_var($v, FILTER_VALIDATE_EMAIL) do PHP,
 * a validação do Mailer (até 254, sem CR/LF/NUL), o clean() e o redact().
 * Conferidos contra o PHP no diferencial do e-mail.
 */
import { bytesUtf8 } from '@unificar/documentos';

/**
 * A expressão do php_filter_validate_email (ext/filter/logical_filters.c,
 * sem FILTER_FLAG_EMAIL_UNICODE), com os modificadores /iD: o JavaScript sem
 * /m já ancora o $ só no fim. A expressão do PHP trabalha com bytes; um byte
 * fora do ASCII nunca casa nas classes dela, e o mesmo vale aqui para
 * qualquer caractere acima de U+007F.
 */
const EMAIL_PHP = new RegExp(
  '^(?!(?:(?:\\x22?\\x5C[\\x00-\\x7E]\\x22?)|(?:\\x22?[^\\x5C\\x22]\\x22?)){255,})' +
    '(?!(?:(?:\\x22?\\x5C[\\x00-\\x7E]\\x22?)|(?:\\x22?[^\\x5C\\x22]\\x22?)){65,}@)' +
    '(?:(?:[\\x21\\x23-\\x27\\x2A\\x2B\\x2D\\x2F-\\x39\\x3D\\x3F\\x5E-\\x7E]+)|' +
    '(?:\\x22(?:[\\x01-\\x08\\x0B\\x0C\\x0E-\\x1F\\x21\\x23-\\x5B\\x5D-\\x7F]|(?:\\x5C[\\x00-\\x7F]))*\\x22))' +
    '(?:\\.(?:(?:[\\x21\\x23-\\x27\\x2A\\x2B\\x2D\\x2F-\\x39\\x3D\\x3F\\x5E-\\x7E]+)|' +
    '(?:\\x22(?:[\\x01-\\x08\\x0B\\x0C\\x0E-\\x1F\\x21\\x23-\\x5B\\x5D-\\x7F]|(?:\\x5C[\\x00-\\x7F]))*\\x22)))*' +
    '@(?:(?:(?!.*[^.]{64,})(?:(?:(?:xn--)?[a-z0-9]+(?:-+[a-z0-9]+)*\\.){1,126}){1,}' +
    '(?:(?:[a-z][a-z0-9]*)|(?:(?:xn--)[a-z0-9]+))(?:-+[a-z0-9]+)*)|' +
    '(?:\\[(?:(?:IPv6:(?:(?:[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){7})|' +
    '(?:(?!(?:.*[a-f0-9][:\\]]){7,})(?:[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){0,5})?::(?:[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){0,5})?)))|' +
    '(?:(?:IPv6:(?:(?:[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){5}:)|' +
    '(?:(?!(?:.*[a-f0-9]:){5,})(?:[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){0,3})?::(?:[a-f0-9]{1,4}(?::[a-f0-9]{1,4}){0,3}:)?)))?' +
    '(?:(?:25[0-5])|(?:2[0-4][0-9])|(?:1[0-9]{2})|(?:[1-9]?[0-9]))' +
    '(?:\\.(?:(?:25[0-5])|(?:2[0-4][0-9])|(?:1[0-9]{2})|(?:[1-9]?[0-9]))){3}))\\]))$',
  'i',
);

/** filter_var($v, FILTER_VALIDATE_EMAIL) !== false (até 320 bytes, como o PHP). */
export function emailValidoPhp(valor: string): boolean {
  if (bytesUtf8(valor) > 320) return false;
  return EMAIL_PHP.test(valor);
}

/** MailConfig::isEmail: não vazio, até 254 bytes, sem CR/LF/NUL e aceito pelo filtro do PHP. */
export function ehEmail(valor: string): boolean {
  if (valor === '' || bytesUtf8(valor) > 254) return false;
  if (/[\r\n\0]/.test(valor)) return false;
  return emailValidoPhp(valor);
}

/** MailConfig::clean: tira CR, LF e NUL e apara (o trim() do PHP). */
export function limpar(valor: string): string {
  // eslint-disable-next-line no-control-regex -- o trim() do PHP também tira \x0B
  return valor.replace(/[\r\n\0]/g, '').replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, '');
}

export const SEGREDO_OCULTO = '••••••';

/** Uma "palavra" que pode ser base64 (o token do AUTH que um servidor repete na recusa). */
const PALAVRA_BASE64 = /[A-Za-z0-9+/]{4,}={0,2}/g;

/**
 * MailConfig::redact: troca por "••••••" a senha, o base64 da senha e o
 * base64 do usuário (só segredos com 3 bytes ou mais) em qualquer texto
 * mostrado ou gravado. Além do PHP (seg1-07, XN25; o PHP não oculta,
 * PDN13): o token do AUTH PLAIN (base64 de "\0usuário\0senha") e qualquer
 * palavra que, decodificada do base64, contenha a senha — um servidor que
 * repete o token na recusa não leva a senha para o erro, a transcrição ou o
 * last_error da fila.
 */
export function ocultarSegredos(texto: string, credenciais: { senha: string; usuario: string }): string {
  const { senha, usuario } = credenciais;
  const segredos = [
    senha,
    senha !== '' ? Buffer.from(senha, 'utf8').toString('base64') : '',
    usuario !== '' ? Buffer.from(usuario, 'utf8').toString('base64') : '',
    senha !== '' ? Buffer.from(`\0${usuario}\0${senha}`, 'utf8').toString('base64') : '',
  ].filter((s) => s !== '');
  let saida = texto;
  for (const s of segredos) {
    if (bytesUtf8(s) >= 3) saida = saida.split(s).join(SEGREDO_OCULTO);
  }
  if (bytesUtf8(senha) >= 3) {
    const crua = Buffer.from(senha, 'utf8');
    saida = saida.replace(PALAVRA_BASE64, (p) =>
      Buffer.from(p, 'base64').includes(crua) ? SEGREDO_OCULTO : p,
    );
  }
  return saida;
}
