<?php
/**
 * Harness dos testes DIFERENCIAIS: executa o código PHP de verdade (o núcleo
 * carregado como em scripts/test_contraste.php) e devolve o resultado em JSON,
 * para o Vitest comparar com o porte em TypeScript.
 *
 * Entrada (stdin): {"consultas": [{"tipo": "...", ...}, ...]}
 * Saída (stdout):  {"resultados": [...]} na mesma ordem.
 *
 * O banco vem de UNIFICAR_DB_NAME (o teste exporta unificar_webapp_test).
 * Nada aqui grava no banco.
 */

declare(strict_types=1);

$_SERVER['REQUEST_METHOD'] = 'GET';
$_SERVER['SCRIPT_NAME']    = '/index.php';
$raiz = dirname(__DIR__, 6);
require $raiz . '/scripts/_cli.php';
require $raiz . '/core/bootstrap.php';

use Core\Branding;
use Core\Modules;
use Core\Perms;
use Core\Totp;

$entrada = json_decode((string) stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$saida = [];

foreach ($entrada['consultas'] as $c) {
    switch ($c['tipo']) {
        // Conjunto efetivo "canônico": cache limpo antes de cada chamada.
        case 'effective':
            Perms::flush();
            $set = array_keys(Perms::effective((int) $c['user'], (string) $c['module']));
            sort($set, SORT_STRING);
            $saida[] = $set;
            break;

        // Várias chamadas na MESMA "requisição" (sem flush entre elas), para
        // documentar a dependência de ordem do cache do PHP.
        case 'effectiveSequencia':
            Perms::flush();
            $r = [];
            foreach ($c['modules'] as $m) {
                $set = array_keys(Perms::effective((int) $c['user'], (string) $m));
                sort($set, SORT_STRING);
                $r[$m] = $set;
            }
            $saida[] = $r;
            break;

        case 'usersWith':
            Perms::flush();
            $ids = Perms::usersWith((string) $c['module'], (string) $c['key']);
            $saida[] = array_map('intval', $ids);
            break;

        case 'expand':
            $saida[] = Perms::expand((string) $c['module'], (array) $c['patterns']);
            break;

        // Menu do manifesto com um conjunto de permissões concedidas.
        case 'menu':
            $m = Modules::manifest((string) $c['module']);
            $concedidas = array_flip((array) $c['granted']);
            $can = static fn (string $k): bool => isset($concedidas[$k]);
            $secoes = ($m['menu'])($can);
            $saida[] = array_map(static fn (array $s): array => [
                'titulo' => (string) ($s['heading'] ?? ''),
                'itens'  => array_map(static fn (array $i): array => [
                    'rotulo' => (string) $i['label'],
                    'icone'  => (string) ($i['icon'] ?? ''),
                    'chave'  => (string) ($i['key'] ?? ''),
                ], $s['items'] ?? []),
            ], $secoes);
            break;

        // Paleta do tema claro (método privado; Reflection só no teste).
        case 'paleta':
            $b = array_merge(Branding::DEFAULTS, (array) $c['valores']);
            $metodo = new ReflectionMethod(Branding::class, 'palette');
            $saida[] = $metodo->invoke(null, $b, false);
            break;

        case 'totp':
            $saida[] = Totp::code((string) $c['secret'], (int) $c['slice']);
            break;

        case 'passwordHash':
            $saida[] = password_hash((string) $c['senha'], PASSWORD_BCRYPT, ['cost' => 12]);
            break;

        case 'passwordVerify':
            $saida[] = password_verify((string) $c['senha'], (string) $c['hash']);
            break;

        default:
            fwrite(STDERR, "tipo desconhecido: {$c['tipo']}\n");
            exit(2);
    }
}

echo json_encode(['resultados' => $saida], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
