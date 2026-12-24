<?php
/**
 * Harness dos diferenciais da MANUTENÇÃO (docs/porte-manutencao.md §7.1):
 * executa o código PHP de verdade do módulo (M/config.php com as
 * bibliotecas lib/asset_code.php, lib/barcode.php e lib/qrcode.php) e
 * devolve o resultado em JSON, para o Vitest comparar com o porte em
 * TypeScript.
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 *
 * Nada aqui grava no banco: só funções puras do módulo.
 */

declare(strict_types=1);

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 6);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';
require $raiz . '/modules/manutencao/config.php';

/** Executa e devolve o valor ou {"erro": classe}. */
function man_harness_tentar(callable $f): mixed
{
    try {
        return $f();
    } catch (Throwable $ex) {
        return ['erro' => get_class($ex), 'mensagem' => $ex->getMessage()];
    }
}

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        case 'codigo':
            $saida[] = array_map(static fn ($v): array => [
                'normalizado' => man_asset_code_normalize((string) $v),
                'dv'          => man_asset_code_check_digit(substr(man_asset_code_normalize((string) $v), 0, 11)),
                'valido'      => man_asset_code_valid((string) $v),
                'formatado'   => man_asset_code_format((string) $v),
            ], (array) $c['valores']);
            break;

        case 'code128':
            $saida[] = array_map(static fn (array $e): mixed => man_harness_tentar(
                static fn () => man_barcode_code128_svg((string) $e['texto'], (int) $e['altura'], (bool) $e['comTexto'])
            ), (array) $c['casos']);
            break;

        case 'code128Valores':
            $saida[] = array_map(static fn ($t): mixed => man_harness_tentar(
                static fn () => man_barcode_code128_values((string) $t)
            ), (array) $c['textos']);
            break;

        case 'qr':
            $saida[] = array_map(static function (array $e): mixed {
                return man_harness_tentar(static function () use ($e): array {
                    $m = man_qr_matrix((string) $e['dado']);
                    return [
                        'linhas' => array_map(static fn (array $l): string => implode('', $l), $m),
                        'svg'    => man_qr_svg((string) $e['dado'], (int) $e['tamanho']),
                    ];
                });
            }, (array) $c['casos']);
            break;

        case 'numeroOs':
            $n = (int) $c['quantos'];
            $lista = [];
            for ($i = 0; $i < $n; $i++) {
                $lista[] = generateOsNumber();
            }
            $saida[] = ['numeros' => $lista, 'hoje' => date('Ymd')];
            break;

        case 'dataValida':
            $saida[] = array_map(static fn ($v): bool => manDataValida((string) $v), (array) $c['valores']);
            break;

        case 'formatDate':
            $saida[] = array_map(
                static fn (array $e): string => formatDate($e[0] === null ? null : (string) $e[0], (string) $e[1]),
                (array) $c['casos']
            );
            break;

        case 'paginacao':
            $saida[] = array_map(
                static fn (array $e): string => paginationLinks((int) $e[0], (int) $e[1], 'x'),
                (array) $c['casos']
            );
            break;

        // Parte (b), §18.7.1.
        case 'calcNextDate':
            $saida[] = array_map(static fn (array $e): mixed => man_harness_tentar(
                static fn () => calcNextDate((string) $e[0], (string) $e[1])
            ), (array) $c['casos']);
            break;

        case 'calibStatus':
            // A função é da página (M/pages/calibration.php): o texto dela, sem a página.
            if (!function_exists('calibStatus')) {
                $fonte = (string) file_get_contents($raiz . '/modules/manutencao/pages/calibration.php');
                if (!preg_match('/^function calibStatus\(.*?^\}$/ms', $fonte, $m)) {
                    throw new RuntimeException('calibStatus não encontrada');
                }
                eval($m[0]);
            }
            $saida[] = array_map(
                static fn (array $e): string => calibStatus((string) $e[0], new DateTime((string) $e[1]))['label'],
                (array) $c['casos']
            );
            break;

        case 'strimwidth':
            $saida[] = array_map(static fn (array $e): array => [
                'cortado' => mb_strimwidth((string) $e[0], 0, (int) $e[1], '...'),
                'largura' => mb_strwidth((string) $e[0]),
            ], (array) $c['casos']);
            break;

        case 'round':
            // Os percentuais das telas: round($a * 100 / $b, $casas), com $a e $b inteiros.
            $saida[] = array_map(
                static fn (array $e): float => round(((int) $e[0]) * 100 / ((int) $e[1]), (int) $e[2]),
                (array) $c['casos']
            );
            break;

        case 'roundFloat':
            $saida[] = array_map(
                static fn (array $e): float => round((float) $e[0], (int) $e[1]),
                (array) $c['casos']
            );
            break;

        case 'jsonEncode':
            $saida[] = array_map(
                static fn ($v): string => (string) json_encode($v, JSON_UNESCAPED_UNICODE),
                (array) $c['valores']
            );
            break;

        case 'versao':
            $saida[] = PHP_VERSION;
            break;

        default:
            $saida[] = ['erro' => 'tipo desconhecido'];
    }
}

echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
