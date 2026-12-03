<?php
/**
 * Configuração usada SÓ pelos testes de caracterização (golden master).
 *
 * Por que um arquivo próprio, e não o config/config.php da máquina: o golden
 * tem de sair igual no notebook de quem desenvolve e na CI. O config local
 * fica fora do git e cada um tem o seu — um debug ligado aqui, um fuso
 * trocado ali, e o mesmo código passaria a gerar golden diferente sem
 * ninguém ter mexido em regra nenhuma. Este arquivo fixa o que influencia o
 * resultado (fuso, debug) e deixa variar só o que é da máquina (onde está o
 * banco), pelas MESMAS variáveis que o scripts/banco-local.php já lê.
 *
 * O gerador aponta o núcleo para cá com UNIFICAR_CONFIG (degrau 2 da busca
 * do bootstrap) em cada subprocesso; nada aqui é carregado pela web.
 */

return [
    'app' => [
        'name'     => 'Portal Corporativo',
        'base_url' => null,
        // O fuso que o app fixa. Os alvos com "hoje" dependem dele, e o
        // subprocesso confere que foi este o fuso aplicado antes de rodar.
        'timezone' => 'America/Sao_Paulo',
        // Debug desligado como em produção: muda error_reporting, e o golden
        // registra os avisos que o código emite.
        'debug'    => false,
        'key'      => 'chave-fixa-dos-testes-de-caracterizacao-nao-usar-em-producao',
    ],

    'db' => [
        // Sem DB_HOST: 'localhost' faz o PDO usar o socket local, que é como
        // o MariaDB de desenvolvimento aceita o root sem senha.
        'host'     => getenv('DB_HOST') ?: 'localhost',
        'port'     => (int) (getenv('DB_PORT') ?: 3306),
        'name'     => getenv('UNIFICAR_DB_NAME') ?: 'unificar_carac',
        'user'     => getenv('DB_USER') ?: 'root',
        'pass'     => getenv('DB_PASS') ?: '',
        'charset'  => 'utf8mb4',
        // Banco no mesmo fuso do PHP, como o app faz por padrão.
        'timezone' => 'app',
    ],

    'mail'   => ['enabled' => false],
    'moodle' => ['enabled' => false],
    'paths'  => ['storage' => ''],
];
