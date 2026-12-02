<?php
/**
 * Cria um banco LOCAL do Unificar para testes e ensaios (não usar em produção).
 *
 * Faz o mesmo que o install.php: aplica sql/schema.sql e sql/modules/*.sql
 * statement a statement (Core\Migrations::split), marca todas as migrações
 * como aplicadas e cria um administrador.
 *
 * Uso (CLI):
 *   php scripts/banco-local.php <nome_do_banco> [--recriar]
 *     [--admin-usuario=admin] [--admin-senha=Admin@12345]
 *
 * Conexão: variáveis DB_HOST (padrão: socket local), DB_PORT, DB_USER
 * (padrão root), DB_PASS. Sem DB_HOST usa o socket /run/mysqld/mysqld.sock.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$appDir = dirname(__DIR__);
require $appDir . '/core/src/Migrations.php';

$args = array_slice($argv, 1);
$dbName = '';
$recriar = false;
$admUser = 'admin';
$admPass = 'Admin@12345';
foreach ($args as $a) {
    if ($a === '--recriar') {
        $recriar = true;
    } elseif (str_starts_with($a, '--admin-usuario=')) {
        $admUser = substr($a, 16);
    } elseif (str_starts_with($a, '--admin-senha=')) {
        $admPass = substr($a, 14);
    } elseif ($dbName === '') {
        $dbName = $a;
    }
}
if ($dbName === '' || !preg_match('/^[A-Za-z0-9_]{1,64}$/', $dbName)) {
    fwrite(STDERR, "Uso: php scripts/banco-local.php <nome_do_banco> [--recriar]\n");
    exit(2);
}

$host = getenv('DB_HOST') ?: '';
$port = getenv('DB_PORT') ?: '3306';
$user = getenv('DB_USER') ?: 'root';
$pass = getenv('DB_PASS') ?: '';
$dsn  = $host !== ''
    ? "mysql:host={$host};port={$port};charset=utf8mb4"
    : 'mysql:unix_socket=/run/mysqld/mysqld.sock;charset=utf8mb4';

$pdo = new PDO($dsn, $user, $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
if ($recriar) {
    $pdo->exec("DROP DATABASE IF EXISTS `{$dbName}`");
}
$pdo->exec("CREATE DATABASE IF NOT EXISTS `{$dbName}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
$pdo->exec("USE `{$dbName}`");
$pdo->exec("SET time_zone = '-03:00'");

$files = array_merge([$appDir . '/sql/schema.sql'], glob($appDir . '/sql/modules/*.sql') ?: []);
foreach ($files as $file) {
    foreach (Core\Migrations::split((string) file_get_contents($file)) as $stmt) {
        $pdo->exec($stmt);
    }
}

$pdo->exec('CREATE TABLE IF NOT EXISTS schema_migrations (
    filename VARCHAR(150) PRIMARY KEY,
    applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    notes TEXT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
$mark = $pdo->prepare("INSERT IGNORE INTO schema_migrations (filename, notes) VALUES (?, 'instalação local')");
foreach (glob($appDir . '/sql/migrations/*.sql') ?: [] as $mf) {
    $mark->execute([basename($mf)]);
}

$hash = password_hash($admPass, PASSWORD_BCRYPT, ['cost' => 12]);
$st = $pdo->prepare('SELECT id FROM users WHERE username = ? OR email = ?');
$st->execute([$admUser, $admUser . '@local.test']);
if ($row = $st->fetch(PDO::FETCH_ASSOC)) {
    $pdo->prepare('UPDATE users SET username = ?, password_hash = ?, is_admin = 1, active = 1 WHERE id = ?')
        ->execute([$admUser, $hash, $row['id']]);
} else {
    $pdo->prepare('INSERT INTO users (name, username, email, password_hash, is_admin, active) VALUES (?, ?, ?, ?, 1, 1)')
        ->execute(['Administrador Local', $admUser, $admUser . '@local.test', $hash]);
}

$n = (int) $pdo->query('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = ' . $pdo->quote($dbName))->fetchColumn();
echo "Banco {$dbName} pronto: {$n} tabelas; administrador '{$admUser}'.\n";
