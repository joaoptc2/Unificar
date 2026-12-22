<?php
/**
 * Harness dos diferenciais da ADMINISTRAÇÃO (docs/porte-administracao.md
 * §7.1): executa o código PHP de verdade (core/src: Migrations, Totp,
 * Tokens, BackupRestore; os module.php) e devolve o resultado em JSON, para
 * o Vitest comparar com o porte. Só a consulta higieneRestauracao grava — e
 * os testes a rodam numa CÓPIA do banco (UNIFICAR_DB_NAME), feita do mesmo
 * estado da cópia do outro lado; os gestos que gravam pelas telas vão pelo
 * php -S (test/apoio/servidorPhp.ts).
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 */

declare(strict_types=1);

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 6);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';

use Core\BackupRestore;
use Core\DB;
use Core\Migrations;
use Core\Modules;
use Core\Tokens;
use Core\Totp;

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        case 'dividir':
            // Migrations::split de cada texto (o mesmo que o migrate.php usa).
            $saida[] = array_map(static fn ($t): array => Migrations::split((string) $t), (array) $c['textos']);
            break;

        case 'dividirArquivos':
            // Os arquivos de verdade, lidos pelo PHP (bytes exatos).
            $r = [];
            foreach ((array) $c['arquivos'] as $a) {
                $r[$a] = Migrations::split((string) file_get_contents($raiz . '/' . $a));
            }
            $saida[] = $r;
            break;

        case 'paineis':
            // A chave 'admin' de cada module.php, como o Core\AdminPanel a lê.
            $r = [];
            foreach (Modules::all() as $slug => $m) {
                if (!isset($m['admin']) || !is_array($m['admin'])) {
                    continue;
                }
                $abas = [];
                foreach ((array) ($m['admin']['tabs'] ?? []) as $chave => $t) {
                    $abas[] = [
                        'chave'     => (string) $chave,
                        'rotulo'    => (string) ($t['label'] ?? ''),
                        'icone'     => (string) ($t['icon'] ?? ''),
                        'perm'      => $t['perm'] ?? null,
                        'escondida' => !empty($t['hidden']),
                    ];
                }
                $r[$slug] = [
                    'rotulo' => (string) ($m['admin']['label'] ?? $m['name']),
                    'icone'  => (string) ($m['admin']['icon'] ?? ($m['icon'] ?? 'bi-app')),
                    'abas'   => $abas,
                ];
            }
            $saida[] = $r;
            break;

        case 'uriTotp':
            $saida[] = array_map(
                static fn ($t): string => Totp::provisioningUri((string) $t[0], (string) $t[1], (string) $t[2]),
                (array) $c['casos']
            );
            break;

        case 'codigoTotp':
            $saida[] = array_map(
                static fn ($t): string => Totp::code((string) $t[0], (int) $t[1]),
                (array) $c['casos']
            );
            break;

        case 'contraste':
            $saida[] = array_map(static function ($t): array {
                $r = Tokens::contrastReport((string) $t[0], (string) $t[1]);
                return ['ok' => $r['aa'], 'texto' => $r['texto']];
            }, (array) $c['casos']);
            break;

        case 'higieneRestauracao':
            // BackupRestore::higieneProducao (privada) no banco desta execução.
            $m = new ReflectionMethod(BackupRestore::class, 'higieneProducao');
            $m->setAccessible(true);
            $avisos = [];
            $args = [DB::pdo(), (string) $c['pacote'], (string) $c['modo'], &$avisos];
            $quando = date('d/m/Y H:i');
            $saida[] = ['resultado' => $m->invokeArgs(null, $args), 'quando' => $quando];
            break;

        default:
            throw new RuntimeException('consulta desconhecida: ' . $c['tipo']);
    }
}

echo json_encode(['resultados' => $saida], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
