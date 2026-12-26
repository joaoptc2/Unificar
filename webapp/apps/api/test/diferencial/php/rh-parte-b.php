<?php
/**
 * Harness dos diferenciais do RH, parte (b) (docs/porte-rh.md §25.1; revisão
 * 1, fid1-05): executa o código PHP de verdade e devolve o resultado em JSON
 * para o Vitest comparar com o porte.
 *
 *  - evaluate:    Vaccine::evaluate($vacina, $registros) — o "hoje" é o relógio
 *                 do PHP (o teste roda sob libfaketime);
 *  - overlapping: Vacation::overlapping(funcionário, início, fim, exceto);
 *  - conflito:    Shift::hasConflict(funcionário, data, início, fim, exceto);
 *  - mensal:      ShiftController::buildMonthly() (privado, por reflexão), com
 *                 o mês e o setor em $_GET, como a tela.
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 *
 * Nada aqui grava no banco: só leituras e funções puras. Os avisos do PHP
 * (Warning) não entram na saída (o comparador da caracterização os ignora).
 */

declare(strict_types=1);

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 6);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';
require_once $raiz . '/modules/rh/app/helpers/Autoloader.php';
Autoloader::register();
set_error_handler(static fn (): bool => true, E_WARNING | E_NOTICE | E_DEPRECATED);

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        case 'hoje':
            $saida[] = date('Y-m-d');
            break;
        case 'evaluate':
            $r = Vaccine::evaluate((array) $c['vacina'], (array) $c['registros']);
            unset($r['records'], $r['vaccine']);
            $saida[] = $r;
            break;
        case 'overlapping':
            $saida[] = Vacation::overlapping(
                (int) $c['funcionario'],
                (string) $c['inicio'],
                (string) $c['fim'],
                (int) ($c['exceto'] ?? 0),
            );
            break;
        case 'conflito':
            $saida[] = Shift::hasConflict(
                (int) $c['funcionario'],
                (string) $c['data'],
                (string) $c['inicio'],
                (string) $c['fim'],
                (int) ($c['exceto'] ?? 0),
            );
            break;
        case 'mensal':
            $_GET = ['mes' => (string) $c['mes'], 'department' => (string) ($c['setor'] ?? '0')];
            $controle = new ShiftController();
            $metodo = new ReflectionMethod($controle, 'buildMonthly');
            $metodo->setAccessible(true);
            $d = $metodo->invoke($controle);
            $saida[] = [
                'mes'       => $d['mes'],
                'diasNoMes' => $d['diasNoMes'],
                'ids'       => array_map(static fn ($e) => (int) $e['id'], $d['employees']),
                'grade'     => $d['grade'],
                'totais'    => $d['totais'],
            ];
            break;
        default:
            throw new RuntimeException('tipo desconhecido: ' . (string) $c['tipo']);
    }
}

echo json_encode(['resultados' => $saida], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
