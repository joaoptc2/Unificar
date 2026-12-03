<?php
/**
 * Exporta os manifestos dos módulos PHP (modules/<slug>/module.php) como JSON.
 *
 * É a ponte entre as duas metades do sistema durante a convivência: o
 * catálogo de permissões continua nascendo no module.php, que o PHP lê em
 * toda requisição, e o TypeScript recebe uma cópia GERADA dele
 * (packages/shared/src/permissoes/catalogo.gerado.ts). Duas fontes escritas
 * à mão divergiriam no primeiro módulo que ganhasse uma ação nova; uma fonte
 * e uma cópia gerada, conferida no teste, não.
 *
 * Só sai o que é dado (slug, nome, ícone, descrição, 'todos', catálogo de
 * permissões e presets) e a PRESENÇA das chaves que são código (menu,
 * is_public, cron, display_name). Os closures não são executados aqui: o
 * manifesto é carregado sem o núcleo e sem banco, e nenhum deles roda na
 * carga — é a mesma garantia que o Core\Modules já pressupõe.
 *
 * Uso: php webapp/scripts/exportar-manifestos.php [caminho/para/modules]
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$base = $argv[1] ?? dirname(__DIR__, 2) . '/modules';
$arquivos = glob(rtrim($base, '/') . '/*/module.php') ?: [];
// glob() já devolve em ordem alfabética; a ordem explícita protege contra
// GLOB_NOSORT em alguma plataforma e é a mesma ordem inicial do Core\Modules.
sort($arquivos, SORT_STRING);

$modulos = [];
foreach ($arquivos as $arquivo) {
    $m = require $arquivo;
    if (!is_array($m) || empty($m['slug'])) {
        continue;
    }

    $permissoes = [];
    foreach ((array) ($m['permissions'] ?? []) as $recurso => $def) {
        $acoes = [];
        foreach ((array) ($def['actions'] ?? []) as $acao => $rotulo) {
            $acoes[(string) $acao] = (string) $rotulo;
        }
        $permissoes[(string) $recurso] = [
            'rotulo' => (string) ($def['label'] ?? $recurso),
            'acoes'  => $acoes,
        ];
    }

    $presets = [];
    foreach ((array) ($m['presets'] ?? []) as $chave => $def) {
        $presets[(string) $chave] = [
            'rotulo' => (string) ($def['label'] ?? $chave),
            'chaves' => array_values(array_map('strval', (array) ($def['keys'] ?? []))),
        ];
    }

    $modulos[] = [
        'slug'           => (string) $m['slug'],
        'nome'           => (string) ($m['name'] ?? $m['slug']),
        'icone'          => (string) ($m['icon'] ?? 'bi-app'),
        'descricao'      => (string) ($m['description'] ?? ''),
        'todos'          => !empty($m['todos']),
        'temMenu'        => isset($m['menu']) && is_callable($m['menu']),
        'temRotaPublica' => isset($m['is_public']) && is_callable($m['is_public']),
        'temCron'        => isset($m['cron']) && is_callable($m['cron']),
        'nomePorPessoa'  => isset($m['display_name']) && is_callable($m['display_name']),
        'permissoes'     => $permissoes,
        'presets'        => $presets,
    ];
}

// Objetos vazios precisam sair como {} e não como [] (PHP não distingue).
echo json_encode(
    ['modulos' => $modulos],
    JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR
), "\n";
