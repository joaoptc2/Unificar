/**
 * Tamanho em bytes UTF-8 de um texto, sem codificá-lo (§21.6 de
 * docs/porte-documentos.md). Os tetos do papel (PAPEL_MAX_MB,
 * PAPEL_MONTAGEM_MAX_MB, PDF_PAPEL_MAX_MB, PDF_HTML_MAX_MB) e as reservas de
 * carga são bytes — o papel sai pelo socket e vai ao Chromium em UTF-8 —, e
 * String.length conta unidades UTF-16: um '€' ou um '中' é 1 unidade e 3
 * bytes; um emoji, 2 unidades e 4 bytes.
 *
 * Conta por varredura, sem alocar (o pacote roda também no navegador: nada
 * de Buffer). O começo ASCII, o caso comum (HTML, base64 das imagens), sai
 * pela busca da expressão regular; dali em diante, caractere a caractere
 * (~3 ns por caractere: 30 milhões de caracteres de HTML em português em
 * ~90 ms; só ASCII, ~30 ms). Substituto sem par conta 3 bytes, como o U+FFFD
 * que o Buffer e o TextEncoder escrevem no lugar dele — o mesmo número do
 * Buffer.byteLength(texto, 'utf8') da API.
 */
// eslint-disable-next-line no-control-regex
const NAO_ASCII = /[^\x00-\x7F]/;

export function bytesUtf8(texto: string): number {
  const primeiro = texto.search(NAO_ASCII);
  if (primeiro < 0) return texto.length;
  let n = texto.length;
  for (let i = primeiro; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    if (c < 0x80) continue;
    if (c < 0x800) {
      n += 1;
    } else if (
      c >= 0xd800 &&
      c <= 0xdbff &&
      i + 1 < texto.length &&
      (texto.charCodeAt(i + 1) & 0xfc00) === 0xdc00
    ) {
      // par substituto: 2 unidades, 4 bytes
      n += 2;
      i++;
    } else {
      n += 2;
    }
  }
  return n;
}
