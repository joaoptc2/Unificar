<?php
/**
 * Avaliador seguro de fórmulas matemáticas.
 *
 * Suporta: números decimais, operadores + - * / ^, parênteses,
 *          variáveis alfanuméricas e funções: abs, min, max, round, sqrt.
 *
 * Implementação: tokenização → shunting-yard (infix → RPN) → avaliação.
 * NÃO usa eval() e bloqueia caracteres desconhecidos.
 *
 * A prévia da tela de lançamento e o testador do cadastro usam a mesma regra,
 * portada em assets/documentos/formula.js: uma mudança aqui vai para lá.
 *
 * Uso:
 *   formula_evaluate('(a/b)*100', ['a' => 5, 'b' => 20]);  // 25.0
 *   formula_validate('(a+b)*c', ['a', 'b', 'c']);           // null ou string de erro
 */

/**
 * Avalia a fórmula com os valores das variáveis.
 * @throws InvalidArgumentException em caso de erro sintático ou variável ausente
 */
function formula_evaluate($expression, array $vars) {
    $tokens = _formula_tokenize($expression, $vars);
    $rpn    = _formula_to_rpn($tokens);
    return _formula_eval_rpn($rpn);
}

/**
 * Valida uma fórmula dada a lista de variáveis permitidas.
 * Retorna null se OK, ou string com a mensagem de erro.
 */
function formula_validate($expression, array $allowed_vars) {
    if (trim($expression) === '') return null; // fórmula opcional
    $ambigua = _formula_ambiguous_number((string) $expression);
    if ($ambigua !== null) return $ambigua;
    try {
        $dummy = [];
        foreach ($allowed_vars as $v) $dummy[$v] = 1;
        // Substitui variáveis desconhecidas por zero para teste? Não —
        // preferimos falhar com variável não declarada.
        $tokens = _formula_tokenize($expression, $dummy);
        $rpn    = _formula_to_rpn($tokens);
        // Só a ESTRUTURA: com todas as variáveis valendo 1, "a / (b - 1)"
        // dava "Divisão por zero" e a fórmula válida era recusada. Divisão
        // por zero, raiz de negativo e resultado não finito dependem dos
        // dados reais: quem avisa é o lançamento.
        _formula_eval_rpn($rpn, false);
        return null;
    } catch (Throwable $ex) {
        return $ex->getMessage();
    }
}

/**
 * Extrai os nomes de variáveis referenciados na fórmula.
 * Ignora nomes de funções.
 */
function formula_extract_variables($expression) {
    $functions = ['abs', 'min', 'max', 'round', 'sqrt'];
    $vars = [];
    if (preg_match_all('/[a-zA-Z_][a-zA-Z0-9_]*/', $expression, $m)) {
        foreach ($m[0] as $name) {
            if (!in_array($name, $functions, true)) {
                $vars[$name] = true;
            }
        }
    }
    return array_keys($vars);
}

/**
 * Números que o avaliador lê de um jeito e quem escreveu quis outro. Só na
 * validação (tela de salvar): fórmulas já gravadas continuam avaliando igual.
 *  - "1.000", "10.000", "1,000": separador de milhar — o avaliador lê 1, 10, 1
 *    (num indicador "por mil", o valor saía mil vezes menor, sem aviso);
 *  - "max(1,5)", "round(x*100,2)": vírgula colada entre dígitos dentro de
 *    função vira ponto decimal (max(1.5), round(x*100.2)).
 */
function _formula_ambiguous_number(string $expression): ?string {
    if (preg_match('/(?<![\d.])[1-9]\d{0,2}(?:[.,]000)+(?![\d.])/', $expression, $m)) {
        return "O número '{$m[0]}' parece ter separador de milhar; escreva sem separador (ex.: 1000).";
    }
    $stack = [];
    $len = strlen($expression);
    for ($i = 0; $i < $len; $i++) {
        $ch = $expression[$i];
        if ($ch === '(') {
            $stack[] = (bool) preg_match('/(?<![A-Za-z0-9_])(?:abs|min|max|round|sqrt)\s*$/', substr($expression, 0, $i));
        } elseif ($ch === ')') {
            array_pop($stack);
        } elseif ($ch === ',' && $stack && end($stack) && $i > 0 && $i + 1 < $len
                  && ctype_digit($expression[$i - 1]) && ctype_digit($expression[$i + 1])) {
            return 'Vírgula entre números dentro de função é ambígua: use ponto para decimais (1.5) '
                 . 'e vírgula seguida de espaço para separar argumentos (max(a, 5)). round() aceita um argumento só.';
        }
    }
    return null;
}

// ═══════════════════════════════════════════════════════════════════════════
//  Internos
// ═══════════════════════════════════════════════════════════════════════════

function _formula_tokenize($expression, array $vars) {
    // Converte vírgulas decimais (ex.: 0,5) para pontos, MANTENDO a vírgula
    // de separação de argumentos (ex.: max(a, b)). Regra: vírgula entre
    // dígitos ou após ponto → é decimal. A troca é byte a byte (mesmo
    // tamanho): $original serve para mostrar o número como foi escrito.
    $original   = trim((string) $expression);
    $expression = preg_replace('/(\d),(\d)/', '$1.$2', $original);
    $len    = strlen($expression);
    $tokens = [];
    $i      = 0;
    $functions = ['abs' => 1, 'min' => 2, 'max' => 2, 'round' => 1, 'sqrt' => 1];

    while ($i < $len) {
        $ch = $expression[$i];

        if (ctype_space($ch)) { $i++; continue; }

        // Número
        if (ctype_digit($ch) || ($ch === '.' && $i + 1 < $len && ctype_digit($expression[$i + 1]))) {
            $inicio = $i;
            $num = '';
            while ($i < $len && (ctype_digit($expression[$i]) || $expression[$i] === '.')) {
                $num .= $expression[$i++];
            }
            // "1.2.3", "1.234,56", "1,000,000": antes virava 1.2, 1.234, 1
            // (o (float) para no segundo ponto), sem aviso.
            if (substr_count($num, '.') > 1) {
                $escrito = substr($original, $inicio, $i - $inicio);
                throw new InvalidArgumentException("Número inválido na fórmula: '$escrito' (não use separador de milhar).");
            }
            $tokens[] = ['type' => 'num', 'value' => (float) $num];
            continue;
        }

        // Identificador (variável ou função)
        if (ctype_alpha($ch) || $ch === '_') {
            $id = '';
            while ($i < $len && (ctype_alnum($expression[$i]) || $expression[$i] === '_')) {
                $id .= $expression[$i++];
            }
            // "número": a leitura parava no "ú" e acusava a variável 'n'.
            if ($i < $len && preg_match('/\G\p{L}/u', $expression, $mm, 0, $i)) {
                throw new InvalidArgumentException("Caractere inválido na fórmula: '{$mm[0]}' "
                    . "(nomes de variáveis só com letras sem acento, números e _).");
            }
            if (isset($functions[$id])) {
                $tokens[] = ['type' => 'fn', 'value' => $id, 'argc' => $functions[$id]];
            } else {
                if (!array_key_exists($id, $vars)) {
                    throw new InvalidArgumentException("Variável '$id' não definida.");
                }
                $tokens[] = ['type' => 'num', 'value' => (float) $vars[$id]];
            }
            continue;
        }

        // Operadores e separadores
        if (strpos('+-*/^(),', $ch) !== false) {
            $tokens[] = ['type' => 'op', 'value' => $ch];
            $i++;
            continue;
        }

        // Fora do ASCII (sinal de menos ou de vezes copiado do Word, "²", espaço
        // sem quebra, letra acentuada): mostra o caractere inteiro, não só o
        // primeiro byte — meio caractere UTF-8 fazia o e() da tela devolver
        // texto vazio ("Fórmula inválida: " em branco).
        if (ord($ch) >= 0x80 && preg_match('/\G./su', $expression, $mm, 0, $i)) {
            if (preg_match('/^\p{L}$/u', $mm[0])) {
                throw new InvalidArgumentException("Caractere inválido na fórmula: '{$mm[0]}' "
                    . "(nomes de variáveis só com letras sem acento, números e _).");
            }
            $ch = $mm[0];
        }
        // Espaço especial ou caractere invisível (espaço sem quebra e BOM,
        // comuns ao colar do Word; caracteres de controle): entre aspas ele
        // parece vazio ou um espaço comum, então a mensagem traz o código.
        if (preg_match('/^[\p{Z}\p{C}]$/u', $ch) === 1) {
            throw new InvalidArgumentException(sprintf("Caractere inválido na fórmula: '%s' (U+%04X, espaço especial ou "
                . "caractere invisível — apague e digite de novo).", $ch, mb_ord($ch, 'UTF-8')));
        }
        throw new InvalidArgumentException("Caractere inválido na fórmula: '$ch'");
    }
    return $tokens;
}

function _formula_to_rpn(array $tokens) {
    $prec   = ['+' => 1, '-' => 1, '*' => 2, '/' => 2, '^' => 3];
    $rassoc = ['^' => true];
    $output = [];
    $stack  = [];
    $prev   = null;
    // Shunting-yard não confere a ORDEM dos tokens: "a b +" (pós-fixa) e
    // "round(a, b) +" passavam e davam a + b. Dois valores seguidos sem
    // operador entre eles e argumentos demais numa função viram erro.
    $after_operand = false;
    $argcount      = [];   // nº de argumentos de cada '(' aberto, pela posição na pilha

    foreach ($tokens as $tok) {
        // "abs 5 + 1" valia 6 e "sqrt a * 100" era sqrt(a) * 100 sem aviso.
        if ($prev !== null && $prev['type'] === 'fn' && !($tok['type'] === 'op' && $tok['value'] === '(')) {
            throw new InvalidArgumentException("Use parênteses depois de {$prev['value']}: {$prev['value']}(...).");
        }
        $starts_operand = $tok['type'] === 'num' || $tok['type'] === 'fn'
            || ($tok['type'] === 'op' && $tok['value'] === '(');
        if ($starts_operand && $after_operand) {
            throw new InvalidArgumentException("Falta um operador entre dois valores.");
        }
        $after_operand = $tok['type'] === 'num' || ($tok['type'] === 'op' && $tok['value'] === ')');
        if ($tok['type'] === 'num') {
            $output[] = $tok;
        } elseif ($tok['type'] === 'fn') {
            $stack[] = $tok;
        } elseif ($tok['type'] === 'op' && $tok['value'] === ',') {
            while (!empty($stack) && end($stack)['value'] !== '(') {
                $output[] = array_pop($stack);
            }
            if (empty($stack)) throw new InvalidArgumentException("Vírgula fora de função.");
            $argcount[count($stack) - 1] = ($argcount[count($stack) - 1] ?? 1) + 1;
        } elseif ($tok['type'] === 'op' && in_array($tok['value'], ['+', '-', '*', '/', '^'], true)) {
            // Detecta operador unário (-x, +x)
            $is_unary = ($prev === null)
                || ($prev['type'] === 'op' && in_array($prev['value'], ['+', '-', '*', '/', '^', '(', ','], true));
            if ($is_unary && ($tok['value'] === '-' || $tok['value'] === '+')) {
                if ($tok['value'] === '-') {
                    // Implementa negação como (0 - x)
                    $output[] = ['type' => 'num', 'value' => 0];
                    $stack[]  = ['type' => 'op', 'value' => '-', 'unary' => true];
                }
                // '+' unário é no-op
                $prev = $tok;
                continue;
            }
            $op = $tok['value'];
            while (!empty($stack)) {
                $top = end($stack);
                // Menos unário vale mais que * e / (e menos que ^): em
                // "1 / -2 * 4" ele tem de sair da pilha antes do "*", senão
                // vira 1 / -(2 * 4). Mantém -2 ^ 2 = -(2 ^ 2).
                $topPrec = !empty($top['unary']) ? 2.5 : ($prec[$top['value']] ?? null);
                if ($top['type'] === 'op' && $top['value'] !== '('
                    && $topPrec !== null
                    && ( ($topPrec > $prec[$op])
                       || ($topPrec === $prec[$op] && empty($rassoc[$op])) )) {
                    $output[] = array_pop($stack);
                } elseif ($top['type'] === 'fn') {
                    $output[] = array_pop($stack);
                } else {
                    break;
                }
            }
            $stack[] = $tok;
        } elseif ($tok['value'] === '(') {
            $stack[] = $tok;
            $argcount[count($stack) - 1] = 1;
        } elseif ($tok['value'] === ')') {
            while (!empty($stack) && end($stack)['value'] !== '(') {
                $output[] = array_pop($stack);
            }
            if (empty($stack)) throw new InvalidArgumentException("Parênteses desbalanceados.");
            $nargs = $argcount[count($stack) - 1] ?? 1;
            unset($argcount[count($stack) - 1]);
            array_pop($stack); // descarta '('
            if (!empty($stack) && end($stack)['type'] === 'fn') {
                if ($nargs > end($stack)['argc']) {
                    throw new InvalidArgumentException("Argumentos demais para " . end($stack)['value'] . "().");
                }
                $output[] = array_pop($stack);
            }
        }
        $prev = $tok;
    }
    if ($prev !== null && $prev['type'] === 'fn') {
        throw new InvalidArgumentException("Use parênteses depois de {$prev['value']}: {$prev['value']}(...).");
    }
    while (!empty($stack)) {
        $top = array_pop($stack);
        if ($top['value'] === '(' || $top['value'] === ')') {
            throw new InvalidArgumentException("Parênteses desbalanceados.");
        }
        $output[] = $top;
    }
    return $output;
}

/**
 * $check_values = false (validação): só a estrutura — divisão por zero, raiz
 * de negativo e resultado não finito não viram erro, porque com todas as
 * variáveis valendo 1 não dizem nada dos dados reais.
 */
function _formula_eval_rpn(array $rpn, bool $check_values = true) {
    $naoFinito = "Resultado inválido: a conta não dá um número finito.";
    $stack = [];
    foreach ($rpn as $tok) {
        if ($tok['type'] === 'num') {
            // Número enorme escrito na fórmula ou valor de variável que já
            // chega infinito (1e400): sem isto, 1 / INF dava 0 sem aviso.
            if ($check_values && !is_finite((float) $tok['value'])) {
                throw new InvalidArgumentException($naoFinito);
            }
            $stack[] = $tok['value'];
        } elseif ($tok['type'] === 'op') {
            if (count($stack) < 2) throw new InvalidArgumentException("Expressão inválida.");
            $b = array_pop($stack);
            $a = array_pop($stack);
            switch ($tok['value']) {
                case '+': $stack[] = $a + $b; break;
                case '-': $stack[] = $a - $b; break;
                case '*': $stack[] = $a * $b; break;
                case '/':
                    if ($b == 0) {
                        if ($check_values) throw new InvalidArgumentException("Divisão por zero.");
                        $stack[] = fdiv($a, $b); break;
                    }
                    $stack[] = $a / $b; break;
                case '^':
                    // Zero elevado a expoente negativo: o resultado IEEE (±INF)
                    // sem chamar pow(), que o PHP 8.4 depreciou nesse caso
                    // (aviso com debug ligado). A conferência abaixo dá o erro
                    // de conta não finita, como antes.
                    if ($a == 0 && $b < 0) {
                        $negativo = fdiv(1.0, (float) $a) < 0 && floor((float) $b) == $b && fmod((float) $b, 2.0) != 0.0;
                        $stack[] = $negativo ? -INF : INF;
                        break;
                    }
                    $stack[] = pow($a, $b); break;
            }
            // Checa a cada passo, não só no fim: min(5, NAN) devolve 5 e
            // 1 / INF dá 0 — o NAN/INF sumiria no meio da conta.
            if ($check_values && !is_finite((float) end($stack))) {
                throw new InvalidArgumentException($naoFinito);
            }
        } elseif ($tok['type'] === 'fn') {
            $argc = $tok['argc'];
            if (count($stack) < $argc) throw new InvalidArgumentException("Argumentos insuficientes para {$tok['value']}().");
            $args = [];
            for ($k = 0; $k < $argc; $k++) array_unshift($args, array_pop($stack));
            switch ($tok['value']) {
                case 'abs':   $stack[] = abs($args[0]); break;
                case 'sqrt':
                    if ($check_values && $args[0] < 0) throw new InvalidArgumentException("Raiz quadrada de número negativo.");
                    $stack[] = sqrt($args[0]); break;
                // round(round(x, 9)): o resultado decimal que a pessoa espera
                // (1,005 × 100 = 100,49999999999999 no ponto flutuante → 101) e
                // o mesmo no PHP 8.3 e no 8.4, cujo round() deixou de
                // "pré-arredondar" e dava 100 (docs/correcoes-php84.md#2-round-no-php-84).
                case 'round': $stack[] = round(round($args[0], 9)); break;
                case 'min':   $stack[] = min($args[0], $args[1]); break;
                case 'max':   $stack[] = max($args[0], $args[1]); break;
            }
            if ($check_values && !is_finite((float) end($stack))) {
                throw new InvalidArgumentException($naoFinito);
            }
        }
    }
    if (count($stack) !== 1) throw new InvalidArgumentException("Expressão inválida.");
    if ($check_values && !is_finite((float) $stack[0])) {
        throw new InvalidArgumentException($naoFinito);
    }
    return (float) $stack[0];
}
