<?php
/**
 * Alvo: modules/documentos/includes/formula.php
 *
 * formula_evaluate($expression, $vars) é o avaliador das fórmulas dos
 * indicadores (Documentos). Não lê relógio nem banco. O corpus cobre:
 * precedência e associatividade, parênteses, unários, funções e aridade,
 * divisão por zero, variáveis ausentes e com valores estranhos, vírgula e
 * ponto decimais, e entradas inválidas ou maliciosas — que têm de ser
 * RECUSADAS com a mesma exceção e a mesma mensagem no porte.
 *
 * formula_validate() e formula_extract_variables() entram com um corpus
 * menor: são o que a tela usa para validar a fórmula antes de salvar.
 */

declare(strict_types=1);

use Carac as C;

/**
 * Variáveis disponíveis em quase todos os casos. Os valores estranhos são de
 * propósito: o avaliador faz (float) de qualquer coisa, e o porte tem de
 * reproduzir essa coerção (ex.: "1,5" vira 1.0, "abc" vira 0.0).
 */
const FORMULA_VARS = [
    'a' => 5, 'b' => 20, 'c' => 0, 'd' => 2.5, 'e' => -3,
    'meta' => 80, 'realizado' => 72.5, 'total' => 0.0,
    'x_virgula' => '1,5', 'x_ponto' => '1.5', 'x_texto' => 'abc', 'x_vazio' => '',
    'x_nulo' => null, 'x_verdade' => true, 'x_falso' => false, 'x_lista' => [1, 2],
    'x_exp' => '1e3', 'x_espaco' => ' 7 ', 'x_hex' => '0x1A',
    'x_grande' => 1.0e308, 'x_neg_zero' => -0.0,
    '_sublinhado' => 4, 'v1' => 10, 'V1' => 11,
];

/**
 * O pedaço de FORMULA_VARS que a expressão cita. O avaliador só consulta o
 * mapa pelos identificadores que encontra na expressão, então passar o mapa
 * inteiro ou só este pedaço dá o mesmo resultado — e o golden fica legível.
 * É ESTE pedaço que vai para a chamada e para a entrada do caso.
 */
function formula_vars_citadas(mixed $expr): array
{
    preg_match_all('/[A-Za-z_][A-Za-z0-9_]*/', is_string($expr) ? $expr : '', $m);
    return array_intersect_key(FORMULA_VARS, array_flip($m[0]));
}

return [
    'descricao' => 'Avaliador de fórmulas dos indicadores (Documentos): formula_evaluate, formula_validate e '
        . 'formula_extract_variables. Sem relógio e sem banco.',
    'banco' => false,

    'preparar' => function (): void {
        require_once C\raiz_app() . '/modules/documentos/includes/formula.php';
    },

    'casos' => function (string $hoje): iterable {
        $avaliar = [
            // ── números e literais ─────────────────────────────────────────
            'literal/inteiro' => '42',
            'literal/decimal_ponto' => '3.14',
            'literal/decimal_virgula' => '3,14',
            'literal/so_ponto_inicial' => '.5',
            'literal/ponto_final' => '5.',
            'literal/dois_pontos' => '1.2.3',
            'literal/ponto_duplo' => '1..2',
            'literal/zeros_a_esquerda' => '007',
            'literal/notacao_cientifica' => '1e3',
            'literal/hex' => '0x1A',
            'literal/muito_grande' => '1' . str_repeat('0', 400),
            'literal/espacos_em_volta' => "  \t 8 \n ",
            'literal/espaco_dentro_do_numero' => '1 000',
            'literal/virgula_milhar' => '1,000,000',
            'literal/virgula_e_ponto' => '1.234,56',
            'literal/arredondamento_binario' => '0.1 + 0.2',
            // ── precedência e associatividade ──────────────────────────────
            'precedencia/soma_e_produto' => '2 + 3 * 4',
            'precedencia/parenteses' => '(2 + 3) * 4',
            'precedencia/subtracao_esquerda' => '10 - 4 - 3',
            'precedencia/divisao_esquerda' => '100 / 10 / 5',
            'precedencia/potencia_direita' => '2 ^ 3 ^ 2',
            'precedencia/potencia_sobre_produto' => '2 * 3 ^ 2',
            'precedencia/potencia_de_parenteses' => '(2 ^ 3) ^ 2',
            'precedencia/mista' => '1 + 2 * 3 - 4 / 2 ^ 2',
            'precedencia/percentual' => '(a / b) * 100',
            'precedencia/percentual_sem_parenteses' => 'a / b * 100',
            'precedencia/atingimento_meta' => 'realizado / meta * 100',
            // ── unários ────────────────────────────────────────────────────
            'unario/menos_inicial' => '-5',
            'unario/mais_inicial' => '+5',
            'unario/menos_variavel' => '-a',
            'unario/duplo_menos' => '--5',
            'unario/menos_mais' => '-+5',
            'unario/mais_menos' => '+-5',
            'unario/subtrai_negativo' => '1 - -1',
            'unario/soma_negativo' => '1 + -1',
            'unario/vezes_negativo' => '2 * -3',
            'unario/vezes_negativo_mais' => '2 * -3 + 1',
            'unario/vezes_negativo_vezes' => '2 * -3 * 4',
            'unario/divide_negativo_vezes' => '1 / -2 * 4',
            'unario/menos_ao_quadrado' => '-2 ^ 2',
            'unario/parenteses_ao_quadrado' => '(-2) ^ 2',
            'unario/potencia_negativa' => '2 ^ -2',
            'unario/potencia_negativa_vezes' => '2 ^ -2 * 3',
            'unario/menos_parenteses' => '-(2 + 3)',
            'unario/menos_funcao' => '-abs(-3)',
            'unario/apos_virgula' => 'max(-1, -2)',
            'unario/menos_vezes_inicial' => '-2 * 3',
            'unario/menos_mais_inicial' => '-2 + 3',
            'unario/menos_sozinho' => '-',
            // ── funções ────────────────────────────────────────────────────
            'funcao/abs' => 'abs(-7.5)',
            'funcao/sqrt' => 'sqrt(16)',
            'funcao/sqrt_negativo' => 'sqrt(-1)',
            'funcao/round_meio' => 'round(2.5)',
            'funcao/round_meio_negativo' => 'round(-2.5)',
            'funcao/round_meio_baixo' => 'round(0.5)',
            'funcao/round_quase_meio' => 'round(40.49999999999999)',
            'funcao/round_quase_meio_2' => 'round(0.49999999999999994)',
            'funcao/round_produto_binario' => 'round(0.285 * 100)',
            'funcao/round_1_005' => 'round(1.005 * 100)',
            'funcao/min' => 'min(3, 7)',
            'funcao/max' => 'max(3, 7)',
            'funcao/max_virgula_colada' => 'max(1,5)',
            'funcao/max_virgula_colada_espaco' => 'max(1, 5)',
            'funcao/max_decimais_virgula' => 'max(1,5, 2,5)',
            'funcao/min_tres_argumentos' => 'min(1, 2, 3)',
            'funcao/max_um_argumento' => 'max(1)',
            'funcao/abs_dois_argumentos' => 'abs(1, 2)',
            'funcao/abs_sem_argumento' => 'abs()',
            'funcao/aninhadas' => 'max(abs(-3), sqrt(min(16, 25)))',
            'funcao/sem_parenteses' => 'abs 5',
            // Função sem parênteses seguida de operador: o operador tira a
            // função da pilha antes de entrar (ramo "topo é função" do
            // shunting-yard) — abs 5 + 1 = abs(5) + 1.
            'funcao/sem_parenteses_com_operador' => 'abs 5 + 1',
            // Aqui o '-' não é unário (vem depois de uma função), e a função
            // sai da pilha sem argumento: "argumentos insuficientes".
            'funcao/sem_parenteses_negativo' => 'abs -5',
            'funcao/sem_parenteses_virgula' => 'min 3, 4',
            'funcao/potencia_de_funcao' => 'abs(-2) ^ 2',
            'funcao/funcao_vezes_funcao' => 'sqrt(9) * abs(-2)',
            'funcao/nome_maiusculo' => 'ABS(-1)',
            'funcao/desconhecida' => 'floor(2.5)',
            'funcao/pow_nao_existe' => 'pow(2, 3)',
            'funcao/round_de_expressao' => 'round(a / 3 * 100)',
            'funcao/max_de_expressoes' => 'max(a - b, b - a)',
            // ── divisão por zero e não finitos ─────────────────────────────
            'zero/divisao_literal' => '1 / 0',
            'zero/divisao_decimal' => '1 / 0.0',
            'zero/divisao_variavel' => 'a / c',
            'zero/divisao_variavel_float' => 'a / total',
            'zero/zero_por_zero' => '0 / 0',
            'zero/divisao_expressao' => '1 / (a - 5)',
            'zero/divisao_menos_zero' => '1 / x_neg_zero',
            'zero/divisao_numero_minusculo' => '1 / 0.0000000001',
            'zero/potencia_zero_negativa' => '0 ^ -1',
            'zero/zero_elevado_zero' => '0 ^ 0',
            'zero/overflow_produto' => 'x_grande * 10',
            'zero/overflow_potencia' => '10 ^ 400',
            'zero/infinito_menos_infinito' => '10 ^ 400 - 10 ^ 400',
            'zero/raiz_negativa_vezes' => 'sqrt(-4) * 0',
            'zero/potencia_fracionaria_negativa' => '(-8) ^ (1 / 3)',
            // ── variáveis ──────────────────────────────────────────────────
            'variavel/simples' => 'a + b',
            'variavel/ausente' => 'a + z',
            'variavel/ausente_primeira' => 'z',
            'variavel/maiuscula_distinta' => 'v1 + V1',
            'variavel/maiuscula_ausente' => 'A',
            'variavel/sublinhado' => '_sublinhado * 2',
            'variavel/com_digito' => 'v1 * 2',
            'variavel/comeca_com_digito' => '1v',
            'variavel/virgula_decimal_texto' => 'x_virgula * 2',
            'variavel/ponto_decimal_texto' => 'x_ponto * 2',
            'variavel/texto' => 'x_texto + 1',
            'variavel/vazia' => 'x_vazio + 1',
            'variavel/nula' => 'x_nulo + 1',
            'variavel/verdadeiro' => 'x_verdade + 1',
            'variavel/falso' => 'x_falso + 1',
            'variavel/lista' => 'x_lista + 1',
            'variavel/notacao_cientifica' => 'x_exp / 10',
            'variavel/espacos' => 'x_espaco * 2',
            'variavel/hex' => 'x_hex + 0',
            'variavel/negativa' => 'e * e',
            'variavel/decimal' => 'd * 2',
            'variavel/nome_de_funcao_como_variavel' => 'abs + 1',
            'variavel/colada_no_numero' => '2a',
            'variavel/acentuada' => 'número + 1',
            // ── sintaxe inválida ───────────────────────────────────────────
            'invalida/vazia' => '',
            'invalida/so_espacos' => '   ',
            'invalida/so_parenteses' => '()',
            'invalida/abre_sem_fechar' => '(1 + 2',
            'invalida/fecha_sem_abrir' => '1 + 2)',
            'invalida/so_abre' => '(',
            'invalida/so_fecha' => ')',
            'invalida/operador_no_fim' => '1 +',
            'invalida/operador_no_inicio' => '* 2',
            'invalida/operadores_seguidos' => '1 * / 2',
            'invalida/multiplicacao_implicita' => '2 (3)',
            'invalida/multiplicacao_implicita_2' => '(2)(3)',
            'invalida/numeros_separados' => '1 2',
            'invalida/virgula_solta' => '1 , 2',
            'invalida/virgula_no_inicio' => ',1',
            'invalida/virgula_em_parenteses' => '(1, 2)',
            'invalida/porcentagem' => '50%',
            'invalida/modulo' => '7 % 2',
            'invalida/igual' => 'a = 1',
            'invalida/comparacao' => 'a > 1',
            'invalida/colchetes' => '[1 + 2]',
            'invalida/chaves' => '{1}',
            'invalida/x_como_vezes' => '2 x 3',
            'invalida/asterisco_duplo' => '2 ** 3',
            'invalida/sinal_de_vezes_unicode' => '2 × 3',
            'invalida/sinal_de_menos_unicode' => '5 − 3',
            'invalida/expoente_unicode' => '2²',
            'invalida/espaco_sem_quebra' => "1\u{00A0}+ 1",
            'invalida/byte_nulo' => "1\0+1",
            'invalida/parenteses_profundos_ok' => str_repeat('(', 200) . '1' . str_repeat(')', 200),
            'invalida/parenteses_profundos_desbalanceados' => str_repeat('(', 200) . '1' . str_repeat(')', 199),
            // ── maliciosas ─────────────────────────────────────────────────
            'maliciosa/chamada_php' => "system('ls')",
            'maliciosa/funcao_php_sem_aspas' => 'phpinfo()',
            'maliciosa/exec_crase' => '`id`',
            'maliciosa/variavel_php' => '$a + 1',
            'maliciosa/ponto_e_virgula' => '1; DROP TABLE users',
            'maliciosa/aspas' => '"1" + 1',
            'maliciosa/html' => '<script>alert(1)</script>',
            'maliciosa/sql_or' => "1 OR 1=1",
            'maliciosa/barra_invertida' => '1 \\ 2',
            'maliciosa/eval' => 'eval(1)',
            'maliciosa/constante_php' => 'PHP_INT_MAX',
            'maliciosa/pi' => 'M_PI',
            'maliciosa/novo_objeto' => 'new stdClass',
            'maliciosa/tag_php' => '<?php echo 1; ?>',
            'maliciosa/quebra_de_linha' => "1\n+\n2",
            'maliciosa/muito_longa' => implode(' + ', array_fill(0, 2000, '1')),
        ];
        foreach ($avaliar as $id => $expr) {
            $vars = formula_vars_citadas($expr);
            yield [
                'id' => "evaluate/{$id}",
                'entrada' => ['funcao' => 'formula_evaluate', 'expressao' => $expr, 'variaveis' => $vars],
                'executar' => fn () => formula_evaluate($expr, $vars),
            ];
        }

        // Tipos não-string na expressão: o avaliador faz (string) — e um
        // array vira "Array" com aviso, que então é lido como variável.
        $naoString = [
            'tipo/inteiro' => 5, 'tipo/float' => 2.5, 'tipo/nulo' => null, 'tipo/verdadeiro' => true,
            'tipo/falso' => false, 'tipo/lista' => [1],
        ];
        foreach ($naoString as $id => $expr) {
            yield [
                'id' => "evaluate/{$id}",
                'entrada' => ['funcao' => 'formula_evaluate', 'expressao' => $expr, 'variaveis' => ['a' => 5]],
                'executar' => fn () => formula_evaluate($expr, ['a' => 5]),
            ];
        }

        // Variáveis que não existem no mapa padrão.
        $outrasVars = [
            'vars/vazio' => ['1 + 1', []],
            'vars/vazio_com_variavel' => ['a', []],
            'vars/nome_numerico' => ['a', ['0' => 1]],
            'vars/chave_com_espaco' => ['a b', ['a b' => 1, 'a' => 1, 'b' => 2]],
            'vars/sobrepoe_funcao' => ['abs(-1)', ['abs' => 100]],
            'vars/e_como_variavel' => ['1e5', ['e5' => 2]],
        ];
        foreach ($outrasVars as $id => [$expr, $vars]) {
            yield [
                'id' => "evaluate/{$id}",
                'entrada' => ['funcao' => 'formula_evaluate', 'expressao' => $expr, 'variaveis' => $vars],
                'executar' => fn () => formula_evaluate($expr, $vars),
            ];
        }

        // formula_validate: só a lista de NOMES permitidos (todos valem 1).
        $permitidas = ['a', 'b', 'c', 'meta', 'realizado'];
        $validar = [
            'ok' => '(a / b) * 100', 'vazia_e_opcional' => '', 'so_espacos' => '   ',
            'variavel_nao_permitida' => 'a + z', 'divisao_por_zero_com_1' => 'a / (b - 1)',
            'divisao_por_c_vale_1' => 'a / c', 'parenteses' => '(a + b', 'invalido' => 'a ++ * b',
            'caractere' => 'a % b', 'funcao_aridade' => 'max(a)',
        ];
        foreach ($validar as $id => $expr) {
            yield [
                'id' => "validate/{$id}",
                'entrada' => ['funcao' => 'formula_validate', 'expressao' => $expr, 'permitidas' => $permitidas],
                'executar' => fn () => formula_validate($expr, $permitidas),
            ];
        }

        $extrair = [
            'simples' => '(a / b) * 100', 'repetidas' => 'a + a + b', 'funcoes_ignoradas' => 'max(abs(x), round(y))',
            'numeros' => '1 + 2.5', 'notacao_cientifica' => '1e5 + 2E3', 'acentos' => 'número + ação',
            'sublinhado' => '_x + y_1', 'vazia' => '', 'maiusculas' => 'ABS(a) + Max',
        ];
        foreach ($extrair as $id => $expr) {
            yield [
                'id' => "extract_variables/{$id}",
                'entrada' => ['funcao' => 'formula_extract_variables', 'expressao' => $expr],
                'executar' => fn () => formula_extract_variables($expr),
            ];
        }
    },
];
