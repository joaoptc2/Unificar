/**
 * Seletor de atributo sobre `value` no CSS livre do administrador
 * (docs/porte-aparencia.md, revisão 1, seg1-01): neutralizado no CSS
 * servido (`{BASE}/css-livre.css`) e na amostra.
 *
 * Por quê: o React copia o que se digita num campo controlado para o
 * ATRIBUTO value, e uma regra como
 * `input[type=password][value$="a"] { background: url('/app/icones/k-61.png') }`
 * fazia o navegador pedir um endereço por tecla — a senha digitada na
 * entrada ia parar no log de pedidos da API. No PHP o campo é HTML comum e o
 * atributo não muda. A raiz é corrigida na tela (os campos de senha e de
 * código não são controlados); isto é a segunda camada, para qualquer outro
 * campo controlado do app.
 *
 * Como: o nome do atributo `value` (em qualquer caixa, com ou sem prefixo de
 * espaço de nomes `ns|`, `*|` ou `|`) dentro de `[...]` vira
 * `data-portal-sem-valor` — o seletor continua válido e não casa com nada; o
 * resto da folha não muda. Comentários e strings são pulados na leitura (um
 * `[` dentro de "..." não é seletor), e os comentários saem do texto servido
 * (um comentário dentro do colchete escondia o nome). O texto que chega aqui
 * já passou pelo sanitizarCss, que desfaz todo escape com barra invertida.
 *
 * Revisão 2 (seg2-02): as quebras de linha são as do navegador. O
 * pré-processamento do CSS troca CR, FF e CRLF por LF antes de ler, e uma
 * string termina (inválida) na quebra; o sanitizarCss tira o FF, mas mantém
 * o CR. Com `a{b:"x\r}` no começo e o resto sem quebra de linha, esta
 * leitura (que só parava em LF) pareava cada aspa com a seguinte e via todo
 * `[value` "dentro de uma string" — o navegador fechava a string no CR e as
 * regras valiam. Agora o texto é normalizado antes de ler e SERVIDO
 * normalizado: as duas leituras andam juntas.
 */

const SUBSTITUTO = 'data-portal-sem-valor';

const ehEspaco = (c: string) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
const ehDoNome = (c: string) => /[A-Za-z0-9_\\-]/.test(c) || c.charCodeAt(0) >= 0x80;

/** O pré-processamento do CSS (CSS Syntax 3, §3.3): CRLF, CR e FF viram LF. */
export function quebrasDoCss(css: string): string {
  return css.replace(/\r\n?|\f/g, '\n');
}

export function semSeletorDeValor(entrada: string): string {
  const css = quebrasDoCss(entrada);
  let saida = '';
  let i = 0;
  const n = css.length;
  while (i < n) {
    const c = css[i]!;
    if (c === '/' && css[i + 1] === '*') {
      const fim = css.indexOf('*/', i + 2);
      i = fim < 0 ? n : fim + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && css[j] !== c && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1;
      saida += css.slice(i, Math.min(j + 1, n));
      i = j + 1;
      continue;
    }
    if (c !== '[') {
      saida += c;
      i++;
      continue;
    }
    // Dentro do colchete: espaços e comentários, o prefixo opcional e o nome.
    saida += '[';
    i++;
    const pular = () => {
      for (;;) {
        if (i < n && ehEspaco(css[i]!)) saida += css[i++];
        else if (css[i] === '/' && css[i + 1] === '*') {
          const fim = css.indexOf('*/', i + 2);
          i = fim < 0 ? n : fim + 2;
        } else return;
      }
    };
    const lerNome = () => {
      const ini = i;
      while (i < n && ehDoNome(css[i]!)) i++;
      return css.slice(ini, i);
    };
    pular();
    let nome = css[i] === '*' ? (i++, '*') : lerNome();
    if (css[i] === '|' && css[i + 1] !== '=') {
      saida += `${nome}|`;
      i++;
      pular();
      nome = lerNome();
    }
    saida += nome.replace(/\\/g, '').toLowerCase() === 'value' ? SUBSTITUTO : nome;
  }
  return saida;
}

/** Caractere que continua um nome do CSS (letra, dígito, '_', '-' ou não ASCII). */
const continuaNome = (c: string | undefined) => c !== undefined && ehDoNome(c) && c !== '\\';

/**
 * Revisão 2 (seg2-03): a regra `@font-face` sai do CSS livre servido e da
 * amostra, inteira (do `@` ao `}` que fecha o bloco, contando (), [] e {}
 * aos pares, com strings e comentários pulados, como o navegador lê um
 * bloco). Por quê: com uma face por caractere (`unicode-range`) aplicada ao
 * campo de login, o navegador de quem entra baixa só as faces dos caracteres
 * que aparecem no campo — o conjunto dos dígitos do CPF ia para o log de
 * pedidos, sem depender de campo controlado (a neutralização do `[value]`
 * não alcança). O PHP faz o mesmo (PDA26); as fontes da marca já vêm
 * empacotadas em {BASE}/fontes/ (XA1), e o CSS livre não tem outra fonte
 * para declarar. Divergência XA35.
 */
export function semFontFace(entrada: string): string {
  const css = quebrasDoCss(entrada);
  const n = css.length;
  let saida = '';
  let i = 0;
  const pularString = (j: number): number => {
    const aspa = css[j]!;
    let k = j + 1;
    while (k < n && css[k] !== aspa && css[k] !== '\n') k += css[k] === '\\' ? 2 : 1;
    return Math.min(k + 1, n);
  };
  const pularComentario = (j: number): number => {
    const fim = css.indexOf('*/', j + 2);
    return fim < 0 ? n : fim + 2;
  };
  while (i < n) {
    const c = css[i]!;
    if (c === '/' && css[i + 1] === '*') {
      const fim = pularComentario(i);
      saida += css.slice(i, fim);
      i = fim;
      continue;
    }
    if (c === '"' || c === "'") {
      const fim = pularString(i);
      saida += css.slice(i, fim);
      i = fim;
      continue;
    }
    if (c !== '@' || css.slice(i + 1, i + 10).toLowerCase() !== 'font-face' || continuaNome(css[i + 10])) {
      saida += c;
      i++;
      continue;
    }
    // A regra inteira: o prelúdio até o primeiro ';' ou '{' fora de (), [],
    // e o bloco até o '}' que o fecha.
    const pilha: string[] = [];
    let j = i + 10;
    while (j < n) {
      const d = css[j]!;
      if (d === '"' || d === "'") {
        j = pularString(j);
        continue;
      }
      if (d === '/' && css[j + 1] === '*') {
        j = pularComentario(j);
        continue;
      }
      j++;
      if (d === '(') pilha.push(')');
      else if (d === '[') pilha.push(']');
      else if (d === '{') pilha.push('}');
      else if (d === pilha[pilha.length - 1]) {
        pilha.pop();
        if (d === '}' && pilha.length === 0) break;
      } else if (d === ';' && pilha.length === 0) break;
    }
    i = j;
  }
  return saida;
}

/**
 * O CSS livre como o app o serve (o css-livre.css e a amostra da tela),
 * depois do sanitizarCss: quebras de linha do navegador, seletor sobre
 * `value` neutralizado (seg1-01, seg2-02) e sem `@font-face` (seg2-03).
 */
export function cssLivreParaServir(filtrado: string): string {
  return semFontFace(semSeletorDeValor(filtrado));
}
