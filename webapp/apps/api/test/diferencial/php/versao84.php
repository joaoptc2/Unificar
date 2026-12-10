<?php
/**
 * Companheiro do php-versao-84.test.ts: chama, no PHP de verdade (o do PATH
 * ou o PHP_BIN), as funções que mudaram de comportamento entre o PHP 8.3 e o
 * 8.4 da produção (docs/correcoes-php84.md).
 *
 * Uso 1 (stdin JSON, como o harness.php): {"consultas": [...]}
 *   - {"tipo": "somarDias", "data": "2027-02-28", "dias": -1}
 *       → {"vacina": Vaccine::addDays(...), "enfermagem": enf_add_dias(...)}
 *   - {"tipo": "progressoDoPlano", "plano": 984001}
 *       → plan_recalc_progress e o que ficou gravado (o teste grava o plano antes)
 *
 * Uso 2: php versao84.php download
 *   stream_download() do Documentos com um buffer de saída aberto, como no
 *   portal; escreve em stderr cada aviso que o PHP der, inclusive os calados
 *   com @ (um manipulador de erros vê os dois). Sai 0 sem aviso nenhum.
 */

declare(strict_types=1);

$raiz = dirname(__DIR__, 6);

if (($argv[1] ?? '') === 'download') {
    $avisos = [];
    set_error_handler(static function (int $no, string $msg) use (&$avisos): bool {
        $avisos[] = "aviso do PHP ({$no}): {$msg}";
        return true;
    });
    $pasta = sys_get_temp_dir() . '/unificar-download-' . bin2hex(random_bytes(6));
    mkdir($pasta);
    $arquivo = $pasta . '/documento.bin';
    // 20 KB: três voltas do laço de 8 KB
    file_put_contents($arquivo, str_repeat('x', 20 * 1024));
    define('DOC_UPLOADS_PATH', $pasta);
    require $raiz . '/modules/documentos/includes/security.php';
    register_shutdown_function(static function () use (&$avisos, $arquivo, $pasta): void {
        @unlink($arquivo);
        @rmdir($pasta);
        fwrite(STDERR, $avisos ? implode("\n", $avisos) . "\n" : '');
        if ($avisos) {
            exit(1);
        }
    });
    ob_start();
    stream_download($arquivo, 'documento.bin');
    exit; // stream_download termina com exit
}

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        case 'somarDias':
            require_once $raiz . '/modules/enfermagem/lib.php';
            if (!class_exists('Autoloader')) {
                require_once $raiz . '/modules/rh/app/helpers/Autoloader.php';
                Autoloader::register();
            }
            $saida[] = [
                'vacina'     => Vaccine::addDays((string) $c['data'], (int) $c['dias']),
                'enfermagem' => enf_add_dias((string) $c['data'], (int) $c['dias']),
            ];
            break;

        case 'progressoDoPlano':
            require_once $raiz . '/modules/planejamento/lib.php';
            $id = (int) $c['plano'];
            $retorno = plan_recalc_progress($id);
            $itens = [];
            foreach (Core\DB::query('SELECT id, progress FROM plan_plan_items WHERE plan_id = ? ORDER BY id', [$id]) as $r) {
                $itens[(string) ((int) $r['id'] - $id * 1000)] = (int) $r['progress'];
            }
            $saida[] = [
                'retorno'        => $retorno,
                'plano_progress' => (int) Core\DB::queryOne('SELECT progress FROM plan_plans WHERE id = ?', [$id])['progress'],
                'itens_progress' => $itens,
            ];
            break;

        default:
            fwrite(STDERR, "tipo desconhecido: {$c['tipo']}\n");
            exit(2);
    }
}

echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
