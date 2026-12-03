<?php
/**
 * Extrai o código-fonte de UMA função global de um arquivo PHP, com o
 * tokenizer (token_get_all), em tempo de execução.
 *
 * Para que serve: alguns arquivos do legado misturam a função que queremos
 * caracterizar com declarações globais e efeitos colaterais de inclusão
 * (o config.php da manutenção define constantes, funções como redirect() e
 * url(), e puxa bibliotecas). Quando incluir o arquivo inteiro não é viável,
 * a alternativa honesta é ler a função DIRETO DO ARQUIVO no momento do teste
 * — nunca uma cópia colada à mão, que deixaria de acompanhar o legado na
 * primeira edição e passaria a testar a cópia.
 *
 * Só funções de nível superior (fora de classe e de outra função); o trecho
 * vai de "function" até a chave que fecha o corpo.
 */

declare(strict_types=1);

namespace Carac;

function extrair_funcao(string $arquivo, string $nome): string
{
    $tokens = token_get_all((string) file_get_contents($arquivo));
    $n = count($tokens);
    $profundidade = 0;
    for ($i = 0; $i < $n; $i++) {
        $t = $tokens[$i];
        if (!is_array($t)) {
            // Chaves soltas e as de "${" / "{$" contam para saber se estamos
            // no nível superior.
            if ($t === '{') {
                $profundidade++;
            } elseif ($t === '}') {
                $profundidade--;
            }
            continue;
        }
        if ($t[0] === T_CURLY_OPEN || $t[0] === T_DOLLAR_OPEN_CURLY_BRACES) {
            $profundidade++;
            continue;
        }
        if ($t[0] !== T_FUNCTION || $profundidade !== 0) {
            continue;
        }
        // Próximo token significativo tem de ser o nome procurado.
        $j = $i + 1;
        while ($j < $n && is_array($tokens[$j]) && $tokens[$j][0] === T_WHITESPACE) {
            $j++;
        }
        if (!is_array($tokens[$j] ?? null) || $tokens[$j][0] !== T_STRING || strcasecmp($tokens[$j][1], $nome) !== 0) {
            continue;
        }
        // Do "function" até fechar a chave do corpo.
        $src = '';
        $nivel = 0;
        $abriu = false;
        for ($k = $i; $k < $n; $k++) {
            $tk = $tokens[$k];
            $texto = is_array($tk) ? $tk[1] : $tk;
            $src .= $texto;
            if ($tk === '{' || (is_array($tk) && ($tk[0] === T_CURLY_OPEN || $tk[0] === T_DOLLAR_OPEN_CURLY_BRACES))) {
                $nivel++;
                $abriu = true;
            } elseif ($tk === '}') {
                $nivel--;
                if ($abriu && $nivel === 0) {
                    return $src;
                }
            }
        }
        throw new \RuntimeException("função {$nome} sem fim em {$arquivo}");
    }
    throw new \RuntimeException("função {$nome} não encontrada no nível superior de {$arquivo}");
}

/**
 * Define a função extraída no processo atual. Grava num arquivo temporário e
 * inclui (em vez de eval) para que um erro de sintaxe aponte um arquivo.
 */
function carregar_funcao_extraida(string $arquivo, string $nome): void
{
    $src = extrair_funcao($arquivo, $nome);
    $tmp = tempnam(sys_get_temp_dir(), 'carac-fn-');
    file_put_contents($tmp, "<?php\n// extraído de " . basename(dirname($arquivo)) . '/' . basename($arquivo) . "\n" . $src . "\n");
    try {
        require $tmp;
    } finally {
        @unlink($tmp);
    }
}
