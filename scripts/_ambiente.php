<?php
/**
 * Peças comuns do ambiente de testes — scripts/ambiente-testes.php (banco
 * com dados fictícios) e scripts/anonimizar-copia.php (cópia da produção).
 *
 * O que mora aqui é o que os dois precisam decidir do MESMO jeito:
 *
 *   - qual é o banco do portal (o do config.php), que nenhum dos dois toca;
 *   - como conectar ao servidor de banco (as mesmas variáveis do
 *     scripts/banco-local.php: DB_HOST, DB_PORT, DB_USER, DB_PASS);
 *   - as marcas gravadas em `settings` que dizem "este banco é de testes";
 *   - a senha de teste e os CPFs fictícios.
 *
 * Carregado depois de _cli.php e de core/bootstrap.php (que lê o config).
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}

/**
 * A senha de teste. Só vale no ambiente de testes: nenhuma conta da produção
 * tem esta senha, e o guia do ambiente avisa que ela nunca deve ser usada lá.
 * Tem 10 caracteres (a troca de senha exige 8) para os testadores poderem
 * digitá-la de novo na tela de troca, se quiserem.
 */
const AMB_SENHA_TESTE = 'Teste@2026';

/** Marca do banco criado por scripts/ambiente-testes.php (settings.setting_key). */
const AMB_MARCA_SEMEADO = 'ambiente.testes';

/**
 * Marca que a PESSOA grava, à mão, na cópia restaurada da produção, para
 * autorizar o anonimizador. O valor tem de ser o nome do próprio banco: uma
 * marca que veio junto num dump restaurado com outro nome não vale.
 */
const AMB_MARCA_COPIA = 'ambiente.copia_anonimizavel';

/** Gravada pelo anonimizador ao terminar (data e hora). */
const AMB_MARCA_ANONIMIZADO = 'ambiente.anonimizado_em';

/** Nome de banco aceito (o mesmo do banco-local.php). */
function amb_nome_valido(string $nome): bool
{
    return (bool) preg_match('/^[A-Za-z0-9_]{1,64}$/', $nome);
}

/**
 * Os nomes do banco do portal segundo o config.php que o núcleo carregou:
 * o valor como está agora e o valor sem a variável UNIFICAR_DB_NAME (o
 * config local lê o nome dela; quem rodar o script com ela apontando para
 * outro banco não pode escapar da recusa por isso).
 *
 * @return list<string>
 */
function amb_bancos_do_portal(): array
{
    $nomes = [];
    $atual = (string) Core\Config::get('db.name', '');
    if ($atual !== '') {
        $nomes[] = $atual;
    }
    if (defined('CONFIG_FILE') && is_file(CONFIG_FILE)) {
        $antes = getenv('UNIFICAR_DB_NAME');
        putenv('UNIFICAR_DB_NAME');
        try {
            $cfg = (static fn (string $f) => require $f)(CONFIG_FILE);
            $semVariavel = is_array($cfg) ? (string) ($cfg['db']['name'] ?? '') : '';
            if ($semVariavel !== '') {
                $nomes[] = $semVariavel;
            }
        } finally {
            if ($antes !== false) {
                putenv('UNIFICAR_DB_NAME=' . $antes);
            }
        }
    }
    return array_values(array_unique($nomes));
}

/** O nome é o do banco do portal? (sem diferença de maiúsculas: o MariaDB pode não diferenciar) */
function amb_e_banco_do_portal(string $nome): bool
{
    foreach (amb_bancos_do_portal() as $p) {
        if (strcasecmp($p, $nome) === 0) {
            return true;
        }
    }
    return false;
}

/** Variáveis de conexão (as do banco-local.php). @return array{host:string,port:string,user:string,pass:string} */
function amb_conexao(): array
{
    return [
        'host' => (string) (getenv('DB_HOST') ?: ''),
        'port' => (string) (getenv('DB_PORT') ?: '3306'),
        'user' => (string) (getenv('DB_USER') ?: 'root'),
        'pass' => (string) (getenv('DB_PASS') ?: ''),
    ];
}

/** Conexão com o servidor de banco, sem banco escolhido (ou já no $banco). */
function amb_pdo(?string $banco = null): PDO
{
    $c = amb_conexao();
    $dsn = $c['host'] !== ''
        ? "mysql:host={$c['host']};port={$c['port']};charset=utf8mb4"
        : 'mysql:unix_socket=/run/mysqld/mysqld.sock;charset=utf8mb4';
    if ($banco !== null) {
        $dsn .= ';dbname=' . $banco;
    }
    $pdo = new PDO($dsn, $c['user'], $c['pass'], [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec("SET time_zone = '-03:00'");
    return $pdo;
}

function amb_banco_existe(PDO $pdo, string $banco): bool
{
    $st = $pdo->prepare('SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name = ?');
    $st->execute([$banco]);
    return (int) $st->fetchColumn() > 0;
}

function amb_qtd_tabelas(PDO $pdo, string $banco): int
{
    $st = $pdo->prepare('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = ?');
    $st->execute([$banco]);
    return (int) $st->fetchColumn();
}

/** Valor de uma chave de `settings` do banco, ou null (sem a tabela ou sem a chave). */
function amb_setting(PDO $pdo, string $banco, string $chave): ?string
{
    $st = $pdo->prepare("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = ? AND table_name = 'settings'");
    $st->execute([$banco]);
    if ((int) $st->fetchColumn() === 0) {
        return null;
    }
    $st = $pdo->prepare('SELECT setting_value FROM `' . $banco . '`.settings WHERE setting_key = ?');
    $st->execute([$chave]);
    $v = $st->fetchColumn();
    return $v === false ? null : (string) $v;
}

/** O banco tem a marca de "criado por scripts/ambiente-testes.php" com o nome dele mesmo? */
function amb_marcado_como_semeado(PDO $pdo, string $banco): bool
{
    $v = amb_setting($pdo, $banco, AMB_MARCA_SEMEADO);
    if ($v === null) {
        return false;
    }
    $dados = json_decode($v, true);
    return is_array($dados) && ($dados['banco'] ?? null) === $banco;
}

/** O banco foi marcado (à mão) como cópia que pode ser anonimizada, com o nome dele mesmo? */
function amb_marcado_como_copia(PDO $pdo, string $banco): bool
{
    return amb_setting($pdo, $banco, AMB_MARCA_COPIA) === $banco;
}

/** Os dois dígitos verificadores de um CPF de 9 dígitos. */
function amb_cpf_dv(string $base9): string
{
    $d = $base9;
    for ($t = 9; $t < 11; $t++) {
        $soma = 0;
        for ($i = 0; $i < $t; $i++) {
            $soma += (int) $d[$i] * (($t + 1) - $i);
        }
        $d .= (string) (((10 * $soma) % 11) % 10);
    }
    return substr($d, 9, 2);
}

/**
 * CPF fictício (11 dígitos, verificadores válidos) a partir de um número.
 * 1 a 99 caem no padrão 000.000.0XX-XX, o dos dados semeados e dos testes;
 * números maiores continuam começando por 000 (000.XXX.XXX-XX).
 */
function amb_cpf(int $numero): string
{
    if ($numero < 1 || $numero > 999999) {
        throw new InvalidArgumentException('CPF fictício fora da faixa 1..999999');
    }
    $base = '000' . sprintf('%06d', $numero);
    return $base . amb_cpf_dv($base);
}

/** 00000000191 → 000.000.001-91 */
function amb_cpf_formatado(string $cpf): string
{
    return substr($cpf, 0, 3) . '.' . substr($cpf, 3, 3) . '.' . substr($cpf, 6, 3) . '-' . substr($cpf, 9, 2);
}

/** Avisos sobre o config.php desta instalação que valem para qualquer ambiente de testes. */
function amb_avisos_do_config(): void
{
    if (Core\Config::get('moodle.enabled', false)) {
        fwrite(STDERR, "AVISO: o login pelo Moodle está LIGADO no config.php desta instalação. No ambiente de testes,\n"
            . "       deixe-o desligado ou aponte para um Moodle de TESTES — nunca para o da produção.\n");
    }
    if (Core\Config::get('mail.lock', false) && Core\Config::get('mail.enabled', false)) {
        fwrite(STDERR, "AVISO: o envio de e-mail está LIGADO e travado (mail.lock) no config.php: a marca mail.enabled = 0 do\n"
            . "       banco não vale. No ambiente de testes, desligue o envio no config.php.\n");
    }
}
