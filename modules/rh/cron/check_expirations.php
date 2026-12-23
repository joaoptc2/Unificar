<?php
/**
 * CRON: Verificar vencimentos e gerar notificações (módulo RH).
 *
 * Executado pelo cron UNIFICADO da plataforma via manifesto do módulo
 * (module.php → 'cron'). O núcleo autentica/agenda a execução — não há
 * mais token próprio nem bootstrap de sessão aqui.
 */


// Este arquivo só existe para ser chamado pelo cron da raiz (cron.php), que é
// quem confere CLI ou token. Sem esta guarda a frase acima era uma suposição:
// um GET direto no arquivo executava a rotina inteira, sem autenticação
// nenhuma — reproduzido em modules/manutencao/cron/run.php, que respondeu
// HTTP 200 e rodou as cinco tarefas. O .htaccess não salva: o Nginx o ignora,
// o Apache com AllowOverride None também, e o do próprio módulo manutenção
// bloqueava o arquivo `cron.php` e não a PASTA `cron/`.
// 404, e não 403: quem pediu não precisa saber que o arquivo existe.
if (!defined('CRON_AUTORIZADO')) {
    http_response_code(404);
    exit;
}
echo "[" . date('Y-m-d H:i:s') . "] [rh] Iniciando verificação de vencimentos...\n";

try {
    $db = Database::getInstance();
    $today = date('Y-m-d');

    // 1. Buscar vencimentos que vencem nos próximos N dias (conforme alert_days)
    $stmt = $db->prepare(
        "SELECT ex.*, e.full_name as employee_name
         FROM rh_expirations ex
         JOIN rh_employees e ON ex.employee_id = e.id
         WHERE e.status = 'ativo'
         AND ex.expiry_date BETWEEN ? AND DATE_ADD(?, INTERVAL ex.alert_days DAY)
         AND ex.notified_at IS NULL"
    );
    $stmt->execute([$today, $today]);
    $upcoming = $stmt->fetchAll();

    echo "Encontrados " . count($upcoming) . " vencimentos próximos.\n";

    // 2. Buscar vencimentos já vencidos não notificados
    $stmt = $db->prepare(
        "SELECT ex.*, e.full_name as employee_name
         FROM rh_expirations ex
         JOIN rh_employees e ON ex.employee_id = e.id
         WHERE e.status = 'ativo'
         AND ex.expiry_date < ?
         AND ex.notified_expired_at IS NULL"
    );
    $stmt->execute([$today]);
    $expired = $stmt->fetchAll();

    echo "Encontrados " . count($expired) . " vencimentos expirados.\n";

    // 3. Buscar quem deve ser notificado: usuários com a micropermissão de
    //    editar vencimentos (expirations.edit) — Core\Perms::usersWith já
    //    inclui os administradores globais.
    $adminIds = Core\Perms::usersWith('rh', 'expirations.edit');
    $admins = [];
    if ($adminIds) {
        $in = implode(',', array_fill(0, count($adminIds), '?'));
        $stmt = $db->prepare("SELECT id, email, name FROM users WHERE id IN ({$in})");
        $stmt->execute($adminIds);
        $admins = $stmt->fetchAll();
    }

    // U6 (correções urgentes da migração total, docs/correcoes-legado.md): a
    // gravação passa pela do núcleo, que ajusta título, mensagem e link ao
    // tamanho das colunas. O INSERT próprio que ficava aqui estourava o título
    // (190) com "Vencimento próximo: " ou "VENCIDO: " + um título de mais de
    // uns 170 caracteres: a rotina parava, os vencimentos seguintes ficavam
    // sem aviso e o e-mail (que sai antes) se repetia de hora em hora.
    $notify = function (int $userId, string $type, string $title, string $message, string $link): void {
        Core\Notifications::add($userId, $title, $message, $link, $type, 'rh');
    };

    // 4. Gerar notificações para vencimentos próximos
    foreach ($upcoming as $exp) {
        $diff = (int)(new DateTime($today))->diff(new DateTime($exp['expiry_date']))->format('%r%a');
        $title = "Vencimento próximo: {$exp['title']}";
        $message = "{$exp['employee_name']} — {$exp['title']} vence em {$diff} dia(s) ({$exp['expiry_date']}).";
        $link = "index.php?m=rh&page=expirations&action=edit&id={$exp['id']}";

        $emailSent = false;
        foreach ($admins as $admin) {
            $mailed = Mailer::sendExpiryAlert(
                $admin['email'],
                $exp['employee_name'],
                $exp['title'],
                date('d/m/Y', strtotime($exp['expiry_date']))
            );
            if ($mailed) $emailSent = true;
            $notify((int)$admin['id'], 'warning', $title, $message, $link);
        }

        // Marcar como notificado
        $db->prepare('UPDATE rh_expirations SET notified_at = NOW() WHERE id = ?')->execute([$exp['id']]);

        echo "  [ALERTA] {$exp['employee_name']} — {$exp['title']} (vence em {$diff}d)" . ($emailSent ? ' [e-mail]' : '') . "\n";
    }

    // 5. Gerar notificações para vencimentos expirados
    foreach ($expired as $exp) {
        $title = "VENCIDO: {$exp['title']}";
        $message = "{$exp['employee_name']} — {$exp['title']} VENCEU em " . date('d/m/Y', strtotime($exp['expiry_date'])) . ".";
        $link = "index.php?m=rh&page=expirations&action=edit&id={$exp['id']}";

        $emailSent = false;
        foreach ($admins as $admin) {
            $mailed = Mailer::sendExpiryAlert(
                $admin['email'],
                $exp['employee_name'],
                $exp['title'] . ' (VENCIDO)',
                date('d/m/Y', strtotime($exp['expiry_date']))
            );
            if ($mailed) $emailSent = true;
            $notify((int)$admin['id'], 'danger', $title, $message, $link);
        }

        // Marcar como notificado
        $db->prepare('UPDATE rh_expirations SET notified_expired_at = NOW() WHERE id = ?')->execute([$exp['id']]);

        echo "  [VENCIDO] {$exp['employee_name']} — {$exp['title']}" . ($emailSent ? ' [e-mail]' : '') . "\n";
    }

    // 6. Verificar conselhos regionais prestes a vencer
    $stmt = $db->prepare(
        "SELECT e.id, e.full_name, e.regional_council, e.council_number, e.council_expiry
         FROM rh_employees e
         WHERE e.status = 'ativo'
         AND e.council_expiry IS NOT NULL
         AND e.council_expiry BETWEEN ? AND DATE_ADD(?, INTERVAL 30 DAY)"
    );
    $stmt->execute([$today, $today]);
    $councils = $stmt->fetchAll();

    foreach ($councils as $c) {
        $diff = (int)(new DateTime($today))->diff(new DateTime($c['council_expiry']))->format('%r%a');
        $title = "Conselho Regional próximo do vencimento";
        $message = "{$c['full_name']} — {$c['regional_council']} {$c['council_number']} vence em {$diff} dia(s).";
        $link = "index.php?m=rh&page=employees&action=show&id={$c['id']}";

        foreach ($admins as $admin) {
            // Evitar duplicatas no mesmo dia
            $check = $db->prepare(
                "SELECT id FROM notifications WHERE user_id = ? AND module = 'rh' AND title = ? AND DATE(created_at) = ?"
            );
            $check->execute([$admin['id'], $title, $today]);
            if (!$check->fetch()) {
                $notify((int)$admin['id'], 'warning', $title, $message, $link);
            }
        }

        echo "  [CONSELHO] {$c['full_name']} — {$c['regional_council']} (vence em {$diff}d)\n";
    }

    echo "[" . date('Y-m-d H:i:s') . "] [rh] Verificação de vencimentos concluída com sucesso.\n";

} catch (Exception $e) {
    echo "[ERRO] " . $e->getMessage() . "\n";
}
