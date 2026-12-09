<?php
/**
 * Moodle FALSO, só para o ambiente de testes local: responde às duas chamadas
 * que o portal faz no login pelo Moodle (Core\MoodleAuth) com contas
 * inventadas. Nunca aponte o ambiente de testes para o Moodle da produção.
 *
 * Subir (na raiz do repositório, numa porta livre só de loopback):
 *   php -S 127.0.0.1:18741 tests/ambiente/moodle-falso.php
 * e, no config.php DO AMBIENTE DE TESTES:
 *   'moodle' => ['enabled' => true, 'url' => 'http://127.0.0.1:18741', 'service' => 'moodle_mobile_app',
 *                'admin_token' => 'token-falso-admin', 'default_access' => [], 'link_label' => 'Moodle'],
 *
 * Contas (senha de todas: Moodle@2026):
 *   aluno.moodle  id 900001 — a conta "do Moodle" que scripts/ambiente-testes.php já cria no portal
 *   novo.moodle   id 900002 — não existe no portal: o primeiro login cria a conta (auto-provisionamento)
 */

declare(strict_types=1);

// Só no servidor embutido do PHP (php -S), nunca atrás do Nginx/Apache do portal.
if (PHP_SAPI !== 'cli-server') {
    http_response_code(404);
    exit;
}

const MOODLE_FALSO_SENHA = 'Moodle@2026';
const MOODLE_FALSO_CONTAS = [
    'aluno.moodle' => ['id' => 900001, 'fullname' => 'Aluno Moodle (conta fictícia)', 'email' => 'aluno.moodle@moodle-falso.invalid'],
    'novo.moodle'  => ['id' => 900002, 'fullname' => 'Novo Moodle (conta fictícia)', 'email' => 'novo.moodle@moodle-falso.invalid'],
];

header('Content-Type: application/json; charset=utf-8');
$caminho = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$p = $_POST + $_GET;

/** O token de usuário é "falso-<usuario>"; o de administrador, "token-falso-admin". */
if ($caminho === '/login/token.php') {
    $u = strtolower(trim((string) ($p['username'] ?? '')));
    if (isset(MOODLE_FALSO_CONTAS[$u]) && hash_equals(MOODLE_FALSO_SENHA, (string) ($p['password'] ?? ''))) {
        echo json_encode(['token' => 'falso-' . $u]);
    } else {
        echo json_encode(['error' => 'Invalid login, please try again', 'errorcode' => 'invalidlogin']);
    }
    return;
}

if ($caminho === '/webservice/rest/server.php') {
    $token = (string) ($p['wstoken'] ?? '');
    $funcao = (string) ($p['wsfunction'] ?? '');
    if ($funcao === 'core_webservice_get_site_info' && str_starts_with($token, 'falso-')) {
        $u = substr($token, 6);
        if (isset(MOODLE_FALSO_CONTAS[$u])) {
            $c = MOODLE_FALSO_CONTAS[$u];
            echo json_encode(['userid' => $c['id'], 'username' => $u, 'fullname' => $c['fullname'], 'sitename' => 'Moodle falso (testes)']);
            return;
        }
    }
    if ($funcao === 'core_user_get_users_by_field' && $token === 'token-falso-admin') {
        $id = (int) ($p['values'][0] ?? 0);
        foreach (MOODLE_FALSO_CONTAS as $u => $c) {
            if ($c['id'] === $id) {
                echo json_encode([['id' => $id, 'username' => $u, 'fullname' => $c['fullname'], 'email' => $c['email']]]);
                return;
            }
        }
        echo json_encode([]);
        return;
    }
    echo json_encode(['exception' => 'webservice_access_exception', 'errorcode' => 'accessexception', 'message' => 'Acesso negado (Moodle falso)']);
    return;
}

http_response_code(404);
echo json_encode(['error' => 'Moodle falso: rota desconhecida']);
