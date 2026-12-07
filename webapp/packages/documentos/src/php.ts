/**
 * Funções do PHP que o motor de documentos usa e que o JavaScript não tem
 * com a mesma semântica. Cada uma é conferida contra o PHP de verdade nos
 * testes diferenciais (apps/api/test/diferencial).
 *
 * Regra que vale para todas: as funções de texto do PHP sem o modificador /u
 * trabalham com bytes e só conhecem o ASCII. strtolower() não baixa "Á",
 * trim() não tira o espaço inseparável, \s não casa U+00A0. O JavaScript faz
 * tudo isso em Unicode — e um porte "natural" mudaria o resultado justamente
 * nos textos com acento.
 */
import { trimPhp } from '@unificar/shared';

export { trimPhp };

/** ltrim() do PHP (mesma lista do trim: espaço, \t, \n, \r, \0, \x0B). */
export function ltrimPhp(valor: string): string {
  // eslint-disable-next-line no-control-regex
  return valor.replace(/^[ \t\n\r\0\x0B]+/, '');
}

/** strtolower() do PHP 8.2+: só A-Z, independente de locale. */
export function minusculasAscii(valor: string): string {
  return valor.replace(/[A-Z]+/g, (m) => m.toLowerCase());
}

/** htmlspecialchars($v, ENT_QUOTES, 'UTF-8') — o core_e() do PHP. */
export function escaparHtml(valor: string): string {
  return valor.replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#039;',
  );
}

/** addslashes() do PHP: barra antes de ', ", \ e \0 (este vira "\0"). */
export function addslashes(valor: string): string {
  return valor.replace(/[\\'"\0]/g, (c) => (c === '\0' ? '\\0' : `\\${c}`));
}

/** isspace() do C (locale "C"): espaço, \t, \n, \v, \f, \r. */
function espacoC(c: string | undefined): boolean {
  return c === ' ' || c === '\t' || c === '\n' || c === '\x0B' || c === '\f' || c === '\r';
}

/**
 * strip_tags($html) do PHP 8 sem lista de permitidas — porte da máquina de
 * estados de php_strip_tags_ex (ext/standard/string.c): tags com aspas que
 * escondem '>', profundidade de '<' dentro de tag, comentários <!-- -->,
 * <!DOCTYPE>, <? ... ?> e <?xml. O nulo é descartado.
 *
 * Uso no porte: a regra "a capa tem texto?" (intra_collect_layout_fields,
 * modules/intranet/lib.php:220), aplicada à saída do sanitizador.
 */
export function semTagsPhp(texto: string): string {
  const fim = texto.length;
  let saida = '';
  let estado = 0;
  let profundidade = 0;
  let aspas = '';
  let lc = '';
  let parenteses = 0;
  let xml = false;
  let p = 0;
  const em = (i: number) => (i >= 0 && i < fim ? texto[i] : '\0');

  while (p < fim) {
    const c = texto[p]!;
    if (estado === 0) {
      if (c === '\0') {
        // descartado
      } else if (c === '<') {
        if (aspas) {
          // dentro de aspas abertas por uma tag anterior: ignorado
        } else if (espacoC(texto[p + 1])) {
          saida += c;
        } else {
          lc = '<';
          estado = 1;
        }
      } else if (c === '>') {
        if (profundidade) profundidade--;
        else if (!aspas) saida += c;
      } else {
        saida += c;
      }
      p++;
      continue;
    }

    if (estado === 1) {
      if (c === '<') {
        if (!aspas && !espacoC(texto[p + 1])) profundidade++;
      } else if (c === '>') {
        if (profundidade) {
          profundidade--;
        } else if (!aspas) {
          lc = '>';
          if (!(xml && p >= 1 && em(p - 1) === '-')) {
            aspas = '';
            estado = 0;
            xml = false;
          }
        }
      } else if (c === '"' || c === "'") {
        if (p !== 0 && (!aspas || c === aspas)) aspas = aspas ? '' : c;
      } else if (c === '!') {
        if (p >= 1 && em(p - 1) === '<') {
          estado = 3;
          lc = c;
        }
      } else if (c === '?') {
        if (p >= 1 && em(p - 1) === '<') {
          parenteses = 0;
          estado = 2;
        }
      }
      p++;
      continue;
    }

    if (estado === 2) {
      if (c === '(') {
        if (lc !== '"' && lc !== "'") {
          lc = '(';
          parenteses++;
        }
      } else if (c === ')') {
        if (lc !== '"' && lc !== "'") {
          lc = ')';
          parenteses--;
        }
      } else if (c === '>') {
        if (profundidade) {
          profundidade--;
        } else if (!aspas && !parenteses && p >= 1 && lc !== '"' && em(p - 1) === '?') {
          aspas = '';
          estado = 0;
        }
      } else if (c === '"' || c === "'") {
        if (p >= 1 && em(p - 1) !== '\\') {
          if (lc === c) lc = '';
          else if (lc !== '\\') lc = c;
        }
        if (p !== 0 && (!aspas || c === aspas)) aspas = aspas ? '' : c;
      } else if (c === 'l' || c === 'L') {
        if (
          p > 4 &&
          (em(p - 1) === 'm' || em(p - 1) === 'M') &&
          (em(p - 2) === 'x' || em(p - 2) === 'X') &&
          em(p - 3) === '?' &&
          em(p - 4) === '<'
        ) {
          estado = 1;
          xml = true;
        }
      }
      p++;
      continue;
    }

    if (estado === 3) {
      if (c === '>') {
        if (profundidade) {
          profundidade--;
        } else if (!aspas) {
          aspas = '';
          estado = 0;
        }
      } else if (c === '"' || c === "'") {
        if (p !== 0 && em(p - 1) !== '\\' && (!aspas || c === aspas)) aspas = aspas ? '' : c;
      } else if (c === '-') {
        if (p >= 2 && em(p - 1) === '-' && em(p - 2) === '!') estado = 4;
      } else if (c === 'E' || c === 'e') {
        // exceção do <!DOCTYPE: volta ao estado de tag comum
        if (p > 6 && minusculasAscii(texto.slice(p - 6, p)) === 'doctyp') estado = 1;
      }
      p++;
      continue;
    }

    // estado 4: dentro de <!-- ... -->
    if (c === '>' && !aspas && p >= 2 && em(p - 1) === '-' && em(p - 2) === '-') {
      aspas = '';
      estado = 0;
    }
    p++;
  }
  return saida;
}
