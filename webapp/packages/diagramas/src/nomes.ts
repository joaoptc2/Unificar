/**
 * Nome do arquivo exportado.
 *
 *  - nomeArquivoServidor: pdg_file_name do PHP (exportar SVG/JSON, PL132):
 *    iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE'), o que não for letra, dígito,
 *    "_" ou "-" vira "-", sem "-" nas pontas, minúsculas, vazio → "diagrama".
 *    A transliteração da glibc não existe no Node: aqui ficam os acentos
 *    (decomposição NFD) e as letras e sinais latinos que ela troca (ß → ss,
 *    æ → ae, € → EUR...); o que ela trocaria por "?" vira "-" nos dois lados,
 *    e os símbolos fora da tabela somem (divergência XPL14, conferida contra
 *    o PHP para os latinos).
 *  - nomeArquivoNavegador: fileName do editor (assets/planejamento/
 *    diagram-editor.js:1532, PL141): NFD sem as marcas, o resto como acima.
 */
const TROCAS: Record<string, string> = {
  ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ø: 'o', Ø: 'O', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D',
  þ: 'th', Þ: 'TH', ð: 'd', Ð: 'D', ĳ: 'ij', Ĳ: 'IJ', ŀ: 'l', ſ: 's', ƒ: 'f', Ǉ: 'LJ', ǈ: 'Lj', ǉ: 'lj',
  ǌ: 'nj', ı: 'i', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '©': '(C)', '®': '(R)', '™': '(TM)', '«': '<<',
  '»': '>>', '‹': '<', '›': '>', '„': ',,', '‚': ',', '…': '...', '–': '-', '—': '--', '‐': '-', '“': '"',
  '”': '"', '‘': "'", '’': "'", '±': '+-', '×': 'x', '÷': '/', '¼': ' 1/4 ', '½': ' 1/2 ', '¾': ' 3/4 ',
  '¹': '1', '²': '2', '³': '3', µ: 'u', '·': '.', '¸': ',', º: 'o', ª: 'a', '¢': 'c', '¡': '!',
}; // prettier-ignore

function base(texto: string): string {
  const s = texto
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return s !== '' ? s : 'diagrama';
}

/** pdg_file_name($titulo, $ext). */
export function nomeArquivoServidor(titulo: string, ext: string): string {
  let ascii = '';
  for (const ch of titulo.normalize('NFC')) {
    if (ch.charCodeAt(0) < 0x80) {
      ascii += ch;
      continue;
    }
    const troca = TROCAS[ch];
    if (troca !== undefined) {
      ascii += troca;
      continue;
    }
    const semMarca = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    ascii += /^[\x20-\x7e]+$/.test(semMarca) ? semMarca : '?';
  }
  return `${base(ascii)}.${ext}`;
}

/** fileName(ext) do editor. */
export function nomeArquivoNavegador(titulo: string, ext: string): string {
  return `${base(titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))}.${ext}`;
}
