/**
 * Motor de fórmulas dos indicadores — O módulo único do app (API, prévia do
 * lançamento e testador do cadastro), porte de M/includes/formula.php
 * (docs/porte-documentos-parte2.md, DI51–DI59): tokenização → shunting-yard
 * → avaliação da notação polonesa reversa, sem eval. Substitui o
 * assets/documentos/formula.js.
 *
 *   avaliarFormula(expr, vars)    → número (formula_evaluate); lança ErroFormula
 *   validarFormula(expr, nomes)   → null ou a mensagem (formula_validate)
 *   variaveisDaFormula(expr)      → nomes, na ordem (formula_extract_variables)
 *
 * Especificação executável: tests/caracterizacao/golden/formula.json (197
 * casos) com as saídas aprovadas de excecoes.json (F1–F11), e o formula.php
 * do PHP 8.4 em expressões aleatórias
 * (apps/api/test/diferencial/documentos-formulas.test.ts). As regras do PHP
 * que importam aqui: o texto é lido byte a byte em ASCII (letras e dígitos
 * sem acento), o `trim()` do PHP, o `(float)` dos valores das variáveis
 * (F4), o `round()` do PHP 8.4 sobre `round(x, 9)` e a conferência de
 * número finito a cada passo (F5). As potências usam o `pow()` da
 * plataforma: podem diferir do PHP no último bit (invisível nas casas da
 * tela).
 */
import { trimPhp } from '../login';
import { floatPhp, roundPhp } from './numeros';

/** A InvalidArgumentException do formula.php: a mensagem chega à tela. */
export class ErroFormula extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroFormula';
  }
}

const FUNCOES: Readonly<Record<string, number>> = { abs: 1, min: 2, max: 2, round: 1, sqrt: 1 };
const NOMES_DE_FUNCAO = new Set(Object.keys(FUNCOES));
const NAO_FINITO = 'Resultado inválido: a conta não dá um número finito.';
const DICA_NOME = ' (nomes de variáveis só com letras sem acento, números e _).';

type Token =
  | { tipo: 'num'; valor: number }
  | { tipo: 'fn'; valor: string; argc: number }
  | { tipo: 'op'; valor: string; unario?: boolean };

/** Valores das variáveis: números (o que a API passa) ou texto (convertido pelo `(float)` do PHP, F4). */
export type ValoresDaFormula = Readonly<Record<string, unknown>>;

const digito = (c: string) => c >= '0' && c <= '9';
const letra = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
/** ctype_space do PHP: espaço, \t, \n, \v, \f, \r (só ASCII). */
const espaco = (c: string) => c === ' ' || (c >= '\t' && c <= '\r');

function tokenizar(expressao: string, vars: ValoresDaFormula): Token[] {
  const original = trimPhp(expressao);
  // Vírgula entre dígitos é decimal; a troca tem o mesmo tamanho, então as
  // posições valem para o texto original.
  const expr = original.replace(/(\d),(\d)/g, '$1.$2');
  const n = expr.length;
  const tokens: Token[] = [];
  let i = 0;
  while (i < n) {
    let ch = expr[i]!;
    if (espaco(ch)) {
      i++;
      continue;
    }

    if (digito(ch) || (ch === '.' && i + 1 < n && digito(expr[i + 1]!))) {
      const inicio = i;
      let num = '';
      while (i < n && (digito(expr[i]!) || expr[i] === '.')) num += expr[i++];
      if (num.split('.').length > 2) {
        throw new ErroFormula(
          `Número inválido na fórmula: '${original.slice(inicio, i)}' (não use separador de milhar).`,
        );
      }
      tokens.push({ tipo: 'num', valor: floatPhp(num) });
      continue;
    }

    if (letra(ch) || ch === '_') {
      let id = '';
      while (i < n && (letra(expr[i]!) || digito(expr[i]!) || expr[i] === '_')) id += expr[i++];
      if (i < n) {
        const seguinte = String.fromCodePoint(expr.codePointAt(i)!);
        if (/^\p{L}$/u.test(seguinte))
          throw new ErroFormula(`Caractere inválido na fórmula: '${seguinte}'${DICA_NOME}`);
      }
      const argc = Object.hasOwn(FUNCOES, id) ? FUNCOES[id] : undefined;
      if (argc !== undefined) {
        tokens.push({ tipo: 'fn', valor: id, argc });
      } else {
        if (!Object.hasOwn(vars, id)) throw new ErroFormula(`Variável '${id}' não definida.`);
        tokens.push({ tipo: 'num', valor: floatPhp(vars[id]) });
      }
      continue;
    }

    if ('+-*/^(),'.includes(ch)) {
      tokens.push({ tipo: 'op', valor: ch });
      i++;
      continue;
    }

    // Fora do ASCII: o caractere inteiro na mensagem.
    if (ch.charCodeAt(0) >= 0x80) {
      ch = String.fromCodePoint(expr.codePointAt(i)!);
      if (/^\p{L}$/u.test(ch)) throw new ErroFormula(`Caractere inválido na fórmula: '${ch}'${DICA_NOME}`);
    }
    // Espaço especial ou caractere invisível: a mensagem traz o código.
    if (/^[\p{Z}\p{C}]$/u.test(ch)) {
      const cp = ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0');
      throw new ErroFormula(
        `Caractere inválido na fórmula: '${ch}' (U+${cp}, espaço especial ou caractere invisível — apague e digite de novo).`,
      );
    }
    throw new ErroFormula(`Caractere inválido na fórmula: '${ch}'`);
  }
  return tokens;
}

const PRECEDENCIA: Readonly<Record<string, number>> = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 3 };

function paraRpn(tokens: readonly Token[]): Token[] {
  const saida: Token[] = [];
  const pilha: Token[] = [];
  let anterior: Token | null = null;
  let depoisDeValor = false;
  const nArgs = new Map<number, number>();
  const topo = () => pilha[pilha.length - 1]!;

  for (const tok of tokens) {
    if (anterior !== null && anterior.tipo === 'fn' && !(tok.tipo === 'op' && tok.valor === '(')) {
      throw new ErroFormula(`Use parênteses depois de ${anterior.valor}: ${anterior.valor}(...).`);
    }
    const comecaValor = tok.tipo === 'num' || tok.tipo === 'fn' || (tok.tipo === 'op' && tok.valor === '(');
    if (comecaValor && depoisDeValor) throw new ErroFormula('Falta um operador entre dois valores.');
    depoisDeValor = tok.tipo === 'num' || (tok.tipo === 'op' && tok.valor === ')');

    if (tok.tipo === 'num') {
      saida.push(tok);
    } else if (tok.tipo === 'fn') {
      pilha.push(tok);
    } else if (tok.valor === ',') {
      while (pilha.length > 0 && topo().valor !== '(') saida.push(pilha.pop()!);
      if (pilha.length === 0) throw new ErroFormula('Vírgula fora de função.');
      nArgs.set(pilha.length - 1, (nArgs.get(pilha.length - 1) ?? 1) + 1);
    } else if (Object.hasOwn(PRECEDENCIA, tok.valor)) {
      const unario =
        anterior === null ||
        (anterior.tipo === 'op' && ['+', '-', '*', '/', '^', '(', ','].includes(anterior.valor));
      if (unario && (tok.valor === '-' || tok.valor === '+')) {
        if (tok.valor === '-') {
          // negação = (0 - x); o 0 do PHP é inteiro, sem efeito na conta
          saida.push({ tipo: 'num', valor: 0 });
          pilha.push({ tipo: 'op', valor: '-', unario: true });
        }
        anterior = tok;
        continue;
      }
      const op = tok.valor;
      const pOp = PRECEDENCIA[op]!;
      while (pilha.length > 0) {
        const t = topo();
        // Menos unário: abaixo de ^ e acima de * e / (F1).
        const pTopo =
          t.tipo === 'op' && t.unario
            ? 2.5
            : Object.hasOwn(PRECEDENCIA, t.valor)
              ? PRECEDENCIA[t.valor]!
              : null;
        if (
          t.tipo === 'op' &&
          t.valor !== '(' &&
          pTopo !== null &&
          (pTopo > pOp || (pTopo === pOp && op !== '^'))
        ) {
          saida.push(pilha.pop()!);
        } else if (t.tipo === 'fn') {
          saida.push(pilha.pop()!);
        } else {
          break;
        }
      }
      pilha.push(tok);
    } else if (tok.valor === '(') {
      pilha.push(tok);
      nArgs.set(pilha.length - 1, 1);
    } else if (tok.valor === ')') {
      while (pilha.length > 0 && topo().valor !== '(') saida.push(pilha.pop()!);
      if (pilha.length === 0) throw new ErroFormula('Parênteses desbalanceados.');
      const quantos = nArgs.get(pilha.length - 1) ?? 1;
      nArgs.delete(pilha.length - 1);
      pilha.pop();
      if (pilha.length > 0) {
        const f = topo();
        if (f.tipo === 'fn') {
          if (quantos > f.argc) throw new ErroFormula(`Argumentos demais para ${f.valor}().`);
          saida.push(pilha.pop()!);
        }
      }
    }
    anterior = tok;
  }
  if (anterior !== null && anterior.tipo === 'fn') {
    throw new ErroFormula(`Use parênteses depois de ${anterior.valor}: ${anterior.valor}(...).`);
  }
  while (pilha.length > 0) {
    const resto = pilha.pop()!;
    if (resto.valor === '(' || resto.valor === ')') throw new ErroFormula('Parênteses desbalanceados.');
    saida.push(resto);
  }
  return saida;
}

/** min()/max() do PHP com dois números: empate devolve o primeiro; NaN como o PHP. */
const minPhp = (a: number, b: number) => (a <= b ? a : b);
const maxPhp = (a: number, b: number) => (b <= a ? a : b);

/**
 * Avaliação da notação polonesa reversa. `conferir` = false (validação):
 * só a estrutura — divisão por zero, raiz de negativo e resultado não
 * finito não viram erro (F8).
 */
function avaliarRpn(rpn: readonly Token[], conferir: boolean): number {
  const pilha: number[] = [];
  const conferirTopo = () => {
    if (conferir && !Number.isFinite(pilha[pilha.length - 1]!)) throw new ErroFormula(NAO_FINITO);
  };
  for (const tok of rpn) {
    if (tok.tipo === 'num') {
      if (conferir && !Number.isFinite(tok.valor)) throw new ErroFormula(NAO_FINITO);
      pilha.push(tok.valor);
    } else if (tok.tipo === 'op') {
      if (pilha.length < 2) throw new ErroFormula('Expressão inválida.');
      const b = pilha.pop()!;
      const a = pilha.pop()!;
      switch (tok.valor) {
        case '+':
          pilha.push(a + b);
          break;
        case '-':
          pilha.push(a - b);
          break;
        case '*':
          pilha.push(a * b);
          break;
        case '/':
          if (b === 0 && conferir) throw new ErroFormula('Divisão por zero.');
          pilha.push(a / b);
          break;
        case '^':
          if (a === 0 && b < 0) {
            // Zero elevado a negativo: ±INF sem pow(), como o PHP.
            const negativo = Object.is(a, -0) && Math.floor(b) === b && b % 2 !== 0;
            pilha.push(negativo ? -Infinity : Infinity);
          } else {
            pilha.push(Math.pow(a, b));
          }
          break;
      }
      conferirTopo();
    } else {
      if (pilha.length < tok.argc) throw new ErroFormula(`Argumentos insuficientes para ${tok.valor}().`);
      const args = pilha.splice(pilha.length - tok.argc, tok.argc);
      const x = args[0]!;
      switch (tok.valor) {
        case 'abs':
          pilha.push(Math.abs(x));
          break;
        case 'sqrt':
          if (conferir && x < 0) throw new ErroFormula('Raiz quadrada de número negativo.');
          pilha.push(Math.sqrt(x));
          break;
        case 'round':
          // round(round(x, 9)): o resultado decimal esperado, igual no 8.3 e no 8.4.
          pilha.push(roundPhp(roundPhp(x, 9)));
          break;
        case 'min':
          pilha.push(minPhp(x, args[1]!));
          break;
        case 'max':
          pilha.push(maxPhp(x, args[1]!));
          break;
      }
      conferirTopo();
    }
  }
  if (pilha.length !== 1) throw new ErroFormula('Expressão inválida.');
  if (conferir && !Number.isFinite(pilha[0]!)) throw new ErroFormula(NAO_FINITO);
  return pilha[0]!;
}

/**
 * formula_evaluate (DI56): tokeniza, ordena e avalia conferindo divisão por
 * zero, raiz de negativo e número finito. Lança ErroFormula com a mensagem
 * do PHP.
 */
export function avaliarFormula(expressao: string, vars: ValoresDaFormula): number {
  return avaliarRpn(paraRpn(tokenizar(expressao, vars)), true);
}

/**
 * Número que o avaliador lê de um jeito e quem escreveu quis outro (F6):
 * separador de milhar ("1.000") e vírgula colada entre dígitos dentro de
 * função ("max(1,5)").
 */
function numeroAmbiguo(expr: string): string | null {
  const m = /(?<![\d.])[1-9]\d{0,2}(?:[.,]000)+(?![\d.])/.exec(expr);
  if (m) return `O número '${m[0]}' parece ter separador de milhar; escreva sem separador (ex.: 1000).`;
  const pilha: boolean[] = [];
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '(') {
      pilha.push(/(?<![A-Za-z0-9_])(?:abs|min|max|round|sqrt)[ \t\n\v\f\r]*$/.test(expr.slice(0, i)));
    } else if (ch === ')') {
      pilha.pop();
    } else if (
      ch === ',' &&
      pilha.length > 0 &&
      pilha[pilha.length - 1] &&
      i > 0 &&
      i + 1 < expr.length &&
      digito(expr[i - 1]!) &&
      digito(expr[i + 1]!)
    ) {
      return (
        'Vírgula entre números dentro de função é ambígua: use ponto para decimais (1.5) ' +
        'e vírgula seguida de espaço para separar argumentos (max(a, 5)). round() aceita um argumento só.'
      );
    }
  }
  return null;
}

/**
 * formula_validate (DI57): null se a fórmula serve (vazia também), senão a
 * mensagem do primeiro erro. Confere o número ambíguo e depois só a
 * estrutura, com todas as variáveis valendo 1.
 */
export function validarFormula(expressao: string, nomes: readonly string[]): string | null {
  if (trimPhp(expressao) === '') return null;
  const ambigua = numeroAmbiguo(expressao);
  if (ambigua !== null) return ambigua;
  const falsos: Record<string, number> = Object.create(null) as Record<string, number>;
  for (const v of nomes) falsos[v] = 1;
  try {
    avaliarRpn(paraRpn(tokenizar(expressao, falsos)), false);
    return null;
  } catch (e) {
    if (e instanceof ErroFormula) return e.message;
    throw e;
  }
}

/** formula_extract_variables (DI55): os nomes distintos na ordem de aparição, menos as funções. */
export function variaveisDaFormula(expressao: string): string[] {
  const vistos = new Set<string>();
  for (const m of expressao.matchAll(/[a-zA-Z_][a-zA-Z0-9_]*/g)) {
    if (!NOMES_DE_FUNCAO.has(m[0])) vistos.add(m[0]);
  }
  return [...vistos];
}
