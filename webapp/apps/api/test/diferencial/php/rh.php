<?php
/**
 * Harness dos diferenciais do RH, parte (a) (docs/porte-rh.md §7.1):
 * executa o código PHP de verdade do módulo (helpers Sanitize e
 * EmployeeAccess, a conversão do salário do SalaryHistoryController e o
 * (int) dos pontos do ScoreController) e devolve o resultado em JSON, para
 * o Vitest comparar com o porte em TypeScript.
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 *
 * Nada aqui grava no banco: só funções puras.
 */

declare(strict_types=1);

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 6);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';
require_once $raiz . '/modules/rh/app/helpers/Autoloader.php';
Autoloader::register();

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    $valores = (array) ($c['valores'] ?? []);
    switch ($c['tipo']) {
        case 'string':
            $saida[] = array_map(static fn ($v) => Sanitize::string((string) $v), $valores);
            break;
        case 'cpf':
            $saida[] = array_map(static fn ($v) => [
                'digitos'   => Sanitize::cpf((string) $v),
                'valido'    => Sanitize::isValidCpf((string) $v),
                'formatado' => Sanitize::formatCpf((string) $v),
            ], $valores);
            break;
        case 'data':
            $saida[] = array_map(static fn ($v) => Sanitize::date((string) $v), $valores);
            break;
        case 'email':
            $saida[] = array_map(static fn ($v) => Sanitize::email((string) $v), $valores);
            break;
        case 'telefone':
            $saida[] = array_map(static fn ($v) => Sanitize::phone((string) $v), $valores);
            break;
        case 'int':
            $saida[] = array_map(static fn ($v) => Sanitize::int((string) $v), $valores);
            break;
        case 'intCast':
            // ScoreController: (int) $_POST['points'].
            $saida[] = array_map(static fn ($v) => (int) (string) $v, $valores);
            break;
        case 'salario':
            // SalaryHistoryController::store: str_replace(['.', ','], ['', '.']) e (float).
            $saida[] = array_map(
                static fn ($v) => (float) str_replace(['.', ','], ['', '.'], (string) $v),
                $valores
            );
            break;
        case 'senhaPadrao':
            $saida[] = array_map(
                static fn (array $e) => EmployeeAccess::defaultPassword($e),
                (array) $c['funcionarios']
            );
            break;
        case 'nascimentoValido':
            $saida[] = array_map(
                static fn ($v) => EmployeeAccess::nascimentoValido($v === null ? null : (string) $v, (string) $c['hoje']),
                $valores
            );
            break;
        case 'motivoForaDoReenvio':
            $saida[] = array_map(
                static fn (array $l) => EmployeeAccess::motivoForaDoReenvio($l, (bool) $c['todos'], (string) $c['hoje']),
                (array) $c['contas']
            );
            break;
        default:
            $saida[] = ['erro' => 'tipo desconhecido'];
    }
}

echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
