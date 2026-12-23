<?php
/**
 * CRON DO MÓDULO MANUTENÇÃO
 *
 * Executado pelo cron unificado da raiz (cron.php) através do manifesto
 * do módulo ('cron' => require deste arquivo). A autenticação (CLI ou
 * token) é feita pelo cron da raiz — não há check de segredo aqui.
 *
 * Tarefas:
 *   1. Materializa planos de manutenção preventiva em ordens de serviço
 *      quando `next_date <= hoje`, atualizando a próxima data conforme
 *      a frequência cadastrada.
 *   2. Gera notificações de calibrações vencidas ou a vencer (30 e 15 dias).
 *   3. Gera notificações de peças com estoque abaixo do mínimo.
 *   4. Limpa notificações lidas do módulo com mais de 60 dias.
 *   5. Atribui código de identificação (asset_code) aos equipamentos
 *      que ainda não têm (lib/asset_code.php).
 *
 * Notificações agora são por usuário (tabela global notifications):
 * cada alerta vai para quem tem a micropermissão do assunto
 * (Core\Perms::usersWith — preventivas → service_orders.edit,
 * calibração → calibration.edit, estoque → stock.edit; admins globais
 * sempre incluídos).
 *
 * Idempotência: para cada "assunto × dia × usuário" só gera uma
 * notificação, evitando flood mesmo com múltiplas execuções ao dia.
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
require_once __DIR__ . '/../config.php';

$startedAt = microtime(true);

if (!function_exists('man_cron_log')) {
    function man_cron_log(string $msg): void
    {
        echo '[' . date('Y-m-d H:i:s') . '] ' . $msg . "\n";
    }
}

man_cron_log('Iniciando cron do módulo manutencao');

try {
    $pdo = db();
} catch (Throwable $ex) {
    man_cron_log('ERRO: ' . $ex->getMessage());
    return;
}

if (!function_exists('man_cron_push_notification')) {
    /**
     * Notifica os usuários com a micropermissão indicada (dedupe por
     * usuário × tipo × link × dia). Quando cria ao menos uma notificação,
     * dispara email best-effort. Retorna true se criou alguma nova.
     */
    function man_cron_push_notification(PDO $pdo, string $type, string $title, string $message, ?string $link = null, string $permKey = 'service_orders.edit'): bool
    {
        // U6 (correções urgentes da migração total, docs/correcoes-legado.md):
        // o título é "prefixo + nome" (plano, equipamento ou peça, até 200
        // caracteres) e a coluna tem 190. Acima disso o INSERT dava "Data too
        // long", o aviso não era gravado, o e-mail (que vem depois) não saía e
        // a falha voltava de hora em hora só no log. Os valores passam pela
        // régua da gravação central ANTES da conferência de repetição (que
        // compara o título) e do INSERT; o que cabe sai igual.
        $v = Core\Notifications::caber($title, $message, $link, $type, MAN_MODULE_SLUG);
        $title   = $v['title'];
        $message = (string) $v['message'];
        $link    = $v['link'];
        $type    = (string) $v['type'];

        $createdAny = false;
        $check = $pdo->prepare("
            SELECT 1 FROM notifications
            WHERE user_id = ?
              AND module = ?
              AND type = ?
              AND (link <=> ?)
              AND title = ?
              AND DATE(created_at) = CURDATE()
            LIMIT 1
        ");
        $insert = $pdo->prepare("
            INSERT INTO notifications (user_id, module, type, title, message, link, created_at)
            VALUES (?, ?, ?, ?, ?, ?, NOW())
        ");

        foreach (manModuleManagers($permKey) as $u) {
            try {
                $check->execute([(int) $u['id'], MAN_MODULE_SLUG, $type, $link, $title]);
                if ($check->fetchColumn()) {
                    continue;
                }
                $insert->execute([(int) $u['id'], MAN_MODULE_SLUG, $type, $title, $message, $link]);
                $createdAny = true;

                if (!empty($u['email'])) {
                    $html = '<h3 style="margin:0 0 8px;color:#0f172a">' . htmlspecialchars($title, ENT_QUOTES, 'UTF-8') . '</h3>'
                          . '<p style="color:#334155;line-height:1.5">' . nl2br(htmlspecialchars($message, ENT_QUOTES, 'UTF-8')) . '</p>'
                          . '<p style="color:#94a3b8;font-size:12px;margin-top:16px">Enviado automaticamente pelo cron do módulo Manutenção.</p>';
                    sendMail((string) $u['email'], '[Manutenção] ' . $title, $html);
                }
            } catch (Throwable $ex) {
                error_log('cron manutencao notification error: ' . $ex->getMessage());
            }
        }
        return $createdAny;
    }
}

/* ------------------------------------------------------------------
 * 1. Planos de manutenção preventiva → Ordens de Serviço
 * ------------------------------------------------------------------ */
$osCreated = 0;
try {
    $plans = $pdo->query("
        SELECT mp.*, e.name AS equipment_name
        FROM man_maintenance_plans mp
        LEFT JOIN man_equipment e ON e.id = mp.equipment_id
        WHERE mp.status = 'active'
          AND mp.next_date IS NOT NULL
          AND mp.next_date <= CURDATE()
    ")->fetchAll();

    $insertOs = $pdo->prepare("
        INSERT INTO man_service_orders
            (hospital_id, equipment_id, os_number, type, priority, status,
             title, description, scheduled_date, created_at)
        VALUES (?, ?, ?, 'preventive', 'medium', 'open', ?, ?, ?, NOW())
    ");

    foreach ($plans as $plan) {
        // Reivindica o plano ANTES de criar a OS, AVANÇANDO next_date: o
        // UPDATE só afeta uma linha se next_date ainda for a que lemos, e a
        // coluna que muda é a própria condição — o que importa porque o PDO
        // daqui conta linhas ALTERADAS: a primeira versão só mexia em
        // last_executed, e dois processos no mesmo segundo viam "0 alteradas"
        // ou "1 alterada" por sorte de relógio, não por posse. Dois crons
        // concorrentes leem a mesma lista; só um vence aqui, o outro pula.
        // Se a OS falhar depois disto, o plano já avançou e o erro sai no
        // log — uma OS a menos com rastro é melhor que duas sem.
        $nextDate = calcNextDate(date('Y-m-d'), $plan['frequency']);
        $claim = $pdo->prepare("UPDATE man_maintenance_plans SET next_date = ?, last_executed = NOW()
                                WHERE id = ? AND next_date = ? AND status = 'active'");
        $claim->execute([$nextDate, $plan['id'], $plan['next_date']]);
        if ($claim->rowCount() === 0) {
            continue;
        }
        $osNumber = generateOsNumber();
        $title    = '[Preventiva] ' . $plan['title'];
        $descr    = trim(($plan['description'] ?? '') . "\nGerado automaticamente pelo plano de manutenção #" . $plan['id']);

        $insertOs->execute([
            $plan['hospital_id'],
            $plan['equipment_id'],
            $osNumber,
            $title,
            $descr,
            $plan['next_date'],
        ]);
        $newOsId = (int) $pdo->lastInsertId();

        // (next_date já avançou na reivindicação, acima.)

        man_cron_push_notification(
            $pdo,
            'maintenance_due',
            'Preventiva gerada: ' . $plan['title'],
            'OS ' . $osNumber . ' criada automaticamente para o equipamento "' . ($plan['equipment_name'] ?? '—') . '".',
            'index.php?m=manutencao&page=service-orders&action=edit&id=' . $newOsId,
            'service_orders.edit'
        );

        $osCreated++;
    }
    man_cron_log(sprintf('Preventivas: %d OS criadas.', $osCreated));
} catch (Throwable $ex) {
    man_cron_log('ERRO em preventivas: ' . $ex->getMessage());
}

/* ------------------------------------------------------------------
 * 2. Calibrações vencidas / a vencer
 * ------------------------------------------------------------------ */
$calibNotifs = 0;
try {
    // Pega a calibração mais recente de cada equipamento
    $rows = $pdo->query("
        SELECT c.hospital_id, c.equipment_id, c.next_date, e.name AS equipment_name
        FROM (
            SELECT equipment_id, MAX(next_date) AS max_next
            FROM man_equipment_calibrations
            GROUP BY equipment_id
        ) last
        JOIN man_equipment_calibrations c ON c.equipment_id = last.equipment_id AND c.next_date = last.max_next
        JOIN man_equipment e ON e.id = c.equipment_id
        WHERE c.next_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)
    ")->fetchAll();

    // U6, ajuste da verificação (rodada 2; docs/correcoes-legado.md): o link
    // é o mesmo para todos os equipamentos e a conferência de repetição
    // compara tipo, link e título. Com o título cortado em 190 caracteres,
    // dois equipamentos cujos nomes só diferem depois do corte davam o mesmo
    // título, e o segundo era tomado como repetido e nunca avisado. Quando o
    // título não cabe, o link leva o id do equipamento (a lista de calibração
    // já filtra por ele); o aviso de nome que cabe sai com o link de sempre.
    $linkCalibracao = static function (string $titulo, string $link, int $equipamento): string {
        return mb_strlen($titulo, 'UTF-8') > Core\Notifications::TAMANHOS['title']
            ? $link . '&equipment_id=' . $equipamento
            : $link;
    };

    foreach ($rows as $r) {
        $dt   = new DateTime($r['next_date']);
        $days = (int) (new DateTime('today'))->diff($dt)->format('%r%a');
        $link = 'index.php?m=manutencao&page=calibration&status=overdue';
        $eqId = (int) $r['equipment_id'];

        if ($days < 0) {
            $titulo  = 'Calibração VENCIDA: ' . $r['equipment_name'];
            $created = man_cron_push_notification(
                $pdo,
                'calibration_overdue',
                $titulo,
                'O equipamento "' . $r['equipment_name'] . '" está com calibração vencida há ' . abs($days) . ' dia(s).',
                $linkCalibracao($titulo, $link, $eqId),
                'calibration.edit'
            );
        } elseif ($days <= 15) {
            $titulo  = 'Calibração urgente: ' . $r['equipment_name'];
            $created = man_cron_push_notification(
                $pdo,
                'calibration_urgent',
                $titulo,
                'Vence em ' . $days . ' dia(s). Programe a calibração imediatamente.',
                $linkCalibracao($titulo, 'index.php?m=manutencao&page=calibration&status=due_soon', $eqId),
                'calibration.edit'
            );
        } else {
            $titulo  = 'Calibração a vencer: ' . $r['equipment_name'];
            $created = man_cron_push_notification(
                $pdo,
                'calibration_due_soon',
                $titulo,
                'Vence em ' . $days . ' dia(s).',
                $linkCalibracao($titulo, 'index.php?m=manutencao&page=calibration&status=due_soon', $eqId),
                'calibration.edit'
            );
        }
        if ($created) $calibNotifs++;
    }
    man_cron_log(sprintf('Calibração: %d notificações geradas.', $calibNotifs));
} catch (Throwable $ex) {
    man_cron_log('ERRO em calibração: ' . $ex->getMessage());
}

/* ------------------------------------------------------------------
 * 3. Estoque abaixo do mínimo
 * ------------------------------------------------------------------ */
$stockNotifs = 0;
try {
    $rows = $pdo->query("
        SELECT id, hospital_id, name, quantity, min_quantity
        FROM man_parts
        WHERE status = 'active' AND quantity <= min_quantity
    ")->fetchAll();

    foreach ($rows as $p) {
        $created = man_cron_push_notification(
            $pdo,
            'stock_low',
            'Estoque baixo: ' . $p['name'],
            'Quantidade atual: ' . $p['quantity'] . ' / mínimo: ' . $p['min_quantity'] . '.',
            'index.php?m=manutencao&page=stock&action=edit&id=' . (int) $p['id'],
            'stock.edit'
        );
        if ($created) $stockNotifs++;
    }
    man_cron_log(sprintf('Estoque: %d notificações geradas.', $stockNotifs));
} catch (Throwable $ex) {
    man_cron_log('ERRO em estoque: ' . $ex->getMessage());
}

/* ------------------------------------------------------------------
 * 4. Limpeza de notificações lidas antigas (somente deste módulo)
 * ------------------------------------------------------------------ */
try {
    // Obedece à Administração › Configurações: limpeza desligada ou prazo
    // zero ("nunca apagar") valem aqui também. Antes eram 60 dias cravados,
    // e o cron do módulo apagava o que o núcleo tinha ordem de não tocar.
    $diasNotif = (class_exists('Core\\Cleanup') && Core\Cleanup::habilitado())
        ? Core\Cleanup::dias('notifications') : 0;
    if ($diasNotif > 0) {
        $st = $pdo->prepare("
            DELETE FROM notifications
            WHERE module = ?
              AND read_at IS NOT NULL
              AND created_at < DATE_SUB(NOW(), INTERVAL ? DAY)
        ");
        $st->execute([MAN_MODULE_SLUG, $diasNotif]);
        man_cron_log(sprintf('Notificações antigas removidas: %d.', $st->rowCount()));
    } else {
        man_cron_log('Notificações antigas: limpeza desligada na Administração, nada removido.');
    }
} catch (Throwable $ex) {
    man_cron_log('ERRO ao limpar notificações: ' . $ex->getMessage());
}

/* ------------------------------------------------------------------
 * 5. Código de identificação dos equipamentos sem asset_code
 * ------------------------------------------------------------------ */
$codesAssigned = 0;
try {
    if (man_asset_code_missing_count() > 0) {
        // Teto por execução também aqui: em uma base muito grande a rotina
        // converte 5.000 por rodada em vez de segurar o cron indefinidamente
        // (as execuções seguintes continuam de onde parou).
        $codesAssigned = man_asset_code_ensure_all(5000);
    }
    $stillMissing = man_asset_code_missing_count();
    man_cron_log(sprintf(
        'Códigos de identificação atribuídos: %d.%s',
        $codesAssigned,
        $stillMissing > 0 ? sprintf(' Restam %d para a próxima execução.', $stillMissing) : ''
    ));
} catch (Throwable $ex) {
    man_cron_log('ERRO ao atribuir códigos de identificação: ' . $ex->getMessage());
}

/* ------------------------------------------------------------------ */
auditLog('cron_run', 'system', null, sprintf('os=%d calib=%d stock=%d codes=%d', $osCreated, $calibNotifs, $stockNotifs, $codesAssigned));

$elapsed = round(microtime(true) - $startedAt, 3);
man_cron_log(sprintf('Concluído em %.3fs.', $elapsed));
