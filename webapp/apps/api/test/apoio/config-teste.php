<?php
/**
 * O config.php do PHP de verdade nos testes do webapp (vitest e e2e).
 *
 * Por que um arquivo versionado, e não o config/config.php da máquina: o
 * config/config.php fica fora do git, e um clone novo só traz o
 * config.example.php, que fixa o banco 'portal_unificado'. Sem um config que
 * lesse o banco do teste, o PHP caía no exemplo e os diferenciais e os de
 * interoperação quebravam com "Unknown database" (conferência final, F1 —
 * webapp/docs/porte-documentos.md, §21.5). Este arquivo deixa variar só o que
 * é da máquina, pelas MESMAS variáveis que os testes do Node já leem
 * (DB_HOST, DB_PORT, DB_USER, DB_PASSWORD), e o banco vem de UNIFICAR_DB_NAME,
 * que os apoios exportam com o DB_NAME do teste.
 *
 * Quem aponta o PHP para cá (UNIFICAR_CONFIG, degrau 2 da busca do
 * core/bootstrap.php): o apps/api/vitest.config.ts, para todo subprocesso do
 * vitest; o ServidorPhp e os apoios (test/apoio/servidorPhp.ts); e, no e2e,
 * o e2e/apoio/uploads.ts. Os testes que precisam de outro config (Moodle
 * ligado, pasta de dados temporária) partem deste com require.
 *
 * O resto segue o config.example.php (e-mail e Moodle desligados, debug pela
 * variável UNIFICAR_DEBUG). Nada aqui é carregado pela web de produção.
 */

return [
    'app' => [
        'name'     => 'Portal Corporativo',
        // Nulo: o PHP detecta o BASE_URL pelo Host (o php -S numa porta livre).
        'base_url' => null,
        'timezone' => 'America/Sao_Paulo',
        'debug'    => (bool) getenv('UNIFICAR_DEBUG'),
        'key'      => 'chave-fixa-dos-testes-do-webapp-nao-usar-em-producao',
    ],

    'db' => [
        // Sem DB_HOST: 'localhost' faz o PDO usar o socket local, que é como
        // o MariaDB de desenvolvimento aceita o root sem senha.
        'host'     => getenv('DB_HOST') ?: 'localhost',
        'port'     => (int) (getenv('DB_PORT') ?: 3306),
        'name'     => getenv('UNIFICAR_DB_NAME') ?: 'unificar_webapp_test',
        'user'     => getenv('DB_USER') ?: 'root',
        'pass'     => getenv('DB_PASSWORD') ?: '',
        'charset'  => 'utf8mb4',
        'timezone' => 'app',
    ],

    'moodle' => [
        'enabled'                 => false,
        'url'                     => 'https://moodle.exemplo.com.br',
        'service'                 => 'moodle_mobile_app',
        'admin_token'             => '',
        'extended_username_chars' => false,
        'default_access'          => [],
        'link_label'              => 'Moodle',
    ],

    'mail' => [
        'enabled'       => false,
        'host'          => 'smtp.exemplo.com.br',
        'port'          => 587,
        'user'          => '',
        'pass'          => '',
        'encryption'    => 'tls',
        'from'          => 'nao-responda@exemplo.com.br',
        'from_name'     => 'Portal Corporativo',
        'reply_to'      => '',
        'ehlo'          => '',
        'timeout'       => 15,
        'fallback_mail' => 'auto',
        'dkim_selector' => '',
    ],

    'security' => [
        'session_name'          => 'portal_sess',
        'session_lifetime'      => 60 * 60 * 8,
        'login_max_attempts'    => 5,
        'login_window_min'      => 10,
        'login_lockout_min'     => 15,
        'login_max_attempts_ip' => 100,
        'login_ip_exempt'       => [],
        'trust_proxy'           => false,
    ],

    'paths' => [
        'storage' => '',
    ],

    'cron_secret' => 'segredo-fixo-dos-testes-do-webapp',
];
