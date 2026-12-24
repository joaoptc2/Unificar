/**
 * O filter_var($v, FILTER_VALIDATE_EMAIL) do PHP, para quem precisa da mesma
 * resposta do PHP sobre um endereço: o e-mail do núcleo (NC19,
 * apps/api/src/nucleo/email/enderecos.ts) e o Sanitize::email do RH
 * (docs/porte-rh.md RHA44, fid1-01 da revisão 1). Conferido contra o PHP nos
 * diferenciais do e-mail e do RH.
 */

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
  if (new TextEncoder().encode(valor).length > 320) return false;
  return EMAIL_PHP.test(valor);
}
