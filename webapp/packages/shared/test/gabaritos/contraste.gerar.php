<?php
/**
 * Gerador do gabarito contraste.php84.json: a paridade que o
 * scripts/test_contraste.php conferia entre o servidor (Core\Tokens) e a
 * tela (assets/core/contrast.js) muda de casa para o módulo único dos Tokens
 * (docs/porte-aparencia.md §7.2). Os MESMOS pares: os 18 escolhidos e os 200
 * sorteados pelo mt_rand com a semente 20260915, e o Tokens::contrastReport
 * de cada um, congelados para o teste rodar sem PHP.
 *
 * Uso (no PHP 8.4, o da produção):
 *   /opt/php84/bin/php webapp/packages/shared/test/gabaritos/contraste.gerar.php \
 *     > webapp/packages/shared/test/gabaritos/contraste.php84.json
 *
 * O diferencial apps/api/test/diferencial/aparencia-tokens.test.ts roda este
 * gerador com o PHP da máquina e confere que o gabarito não envelheceu.
 */

declare(strict_types=1);

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 5);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';

use Core\Tokens;

// Os pares de scripts/test_contraste.php, na mesma ordem.
$pares = [
    ['#ffffff', '#000000'], ['#000000', '#ffffff'], ['#ffffff', '#ffffff'],
    ['#0d5c8f', '#ffffff'], ['#ffffff', '#0d5c8f'], ['#ffc107', '#ffffff'],
    ['#198754', '#ffffff'], ['#dc3545', '#ffffff'], ['#0dcaf0', '#ffffff'],
    ['#777777', '#ffffff'], ['#767676', '#ffffff'], ['#949494', '#ffffff'],
    ['#1f2937', '#f4f6f9'], ['#b3005e', '#ffffff'], ['#0f172a', '#111827'],
    ['#abc',    '#def'],    ['#AABBCC', '#123456'], ['#f0f', '#0f0'],
];
mt_srand(20260915);
for ($i = 0; $i < 200; $i++) {
    $pares[] = [
        sprintf('#%06x', mt_rand(0, 0xFFFFFF)),
        sprintf('#%06x', mt_rand(0, 0xFFFFFF)),
    ];
}

$casos = [];
foreach ($pares as [$frente, $fundo]) {
    $casos[] = ['frente' => $frente, 'fundo' => $fundo, 'relatorio' => Tokens::contrastReport($frente, $fundo)];
}
echo json_encode(['php' => PHP_MAJOR_VERSION . '.' . PHP_MINOR_VERSION, 'semente' => 20260915, 'casos' => $casos],
    JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
