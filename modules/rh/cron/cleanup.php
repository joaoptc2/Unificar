<?php
/**
 * CRON: Limpeza de dados antigos (módulo RH).
 *
 * Executado pelo cron UNIFICADO da plataforma via manifesto do módulo
 * (module.php → 'cron'). Limita-se aos dados do módulo:
 *  - notificações do módulo (module='rh') já lidas e antigas;
 *  - flags de notificação de vencimentos renovados;
 *  - rate-limit do formulário público (rh_public_submissions);
 *  - arquivos órfãos em /storage/uploads/rh/ (privados) e /uploads/rh/ (legado);
 *  - cache em arquivo expirado.
 *
 * login_attempts / password_resets / audit_log são do núcleo — a limpeza
 * dessas tabelas deixou de ser responsabilidade do módulo.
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

/** Pastas varridas pela limpeza (as outras nunca são apagadas por ela). */
const RH_PASTAS_LIMPAS = ['documents', 'certificates', 'resumes'];

/**
 * Remove arquivos em {storage/uploads/rh | uploads/rh}/{documents,
 * certificates,resumes}/ que nenhuma coluna de arquivo do RH referencia
 * (Upload::COLUNAS_DE_ARQUIVO — todas, e não só as da pasta: a mesma pasta
 * documents/ guarda documentos, anexos de vencimento, certificados de
 * treinamento e anexos de advertência; com só as duas primeiras, os outros
 * eram apagados 24 h depois do envio — correção urgente U3, 12/12/2026).
 * Arquivos com menos de 24h são preservados (margem para uploads pendentes).
 *
 * Na dúvida, não apaga: se alguma referência não puder ser lida, nada é
 * apagado nesta rodada; arquivo com nome que o Upload não gera (32 hex +
 * "_" + data + extensão) fica e só é contado. A saída registra os dois casos
 * sem nomes de arquivo (um nome posto à mão pode ter o nome de alguém).
 *
 * @return array{removidos:int, duvida:int, suspensa:?string}
 */
function rh_cleanup_orphan_files(PDO $db): array
{
    $r = ['removidos' => 0, 'duvida' => 0, 'suspensa' => null];
    $roots = array_unique([rtrim(Upload::privateDir(), '/') . '/', rtrim(Upload::baseDir(), '/') . '/']);

    $referenced = [];
    foreach (Upload::COLUNAS_DE_ARQUIVO as [$table, $col]) {
        try {
            $stmt = $db->query("SELECT `{$col}` FROM `{$table}` WHERE `{$col}` IS NOT NULL AND `{$col}` <> ''");
            foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $path) {
                $referenced[basename((string)$path)] = true;
            }
        } catch (\Throwable $e) {
            // Sem conferir todas as referências, qualquer apagamento é chute.
            $r['suspensa'] = "{$table}.{$col}";
            error_log("rh cleanup: limpeza de órfãos suspensa — não foi possível ler {$table}.{$col} ("
                . get_class($e) . '); nada foi apagado');
            return $r;
        }
    }

    foreach (RH_PASTAS_LIMPAS as $sub) {
        foreach ($roots as $root) {
            $dir = $root . $sub . '/';
            if (!is_dir($dir)) continue;
            foreach (glob($dir . '*') ?: [] as $file) {
                if (!is_file($file)) continue;
                $base = basename($file);
                if ($base === '.htaccess' || $base === '.gitkeep') continue;
                if (filemtime($file) > time() - 86400) continue;
                if (isset($referenced[$base])) continue;
                if (!preg_match('/^[0-9a-f]{32}_\d+\.[a-z0-9]+$/', $base)) {
                    $r['duvida']++;
                    continue;
                }
                if (@unlink($file)) {
                    $r['removidos']++;
                }
            }
        }
    }
    return $r;
}

echo "[" . date('Y-m-d H:i:s') . "] [rh] Iniciando limpeza...\n";

try {
    $db = Database::getInstance();

    // 1. Notificações do módulo lidas — com o prazo da Administração, que
    //    também sabe dizer "desligado" e "nunca apagar" (0). Eram 90 dias
    //    cravados, ignorando as duas.
    $diasNotif = (class_exists('Core\\Cleanup') && Core\Cleanup::habilitado())
        ? Core\Cleanup::dias('notifications') : 0;
    if ($diasNotif > 0) {
        $stmt = $db->prepare(
            "DELETE FROM notifications
             WHERE module = 'rh' AND read_at IS NOT NULL
               AND created_at < DATE_SUB(NOW(), INTERVAL ? DAY)"
        );
        $stmt->execute([$diasNotif]);
        echo "  Notificações antigas removidas: {$stmt->rowCount()}\n";
    } else {
        echo "  Notificações antigas: limpeza desligada na Administração, nada removido\n";
    }

    // 2. Resetar flags de notificação para vencimentos renovados
    // SÓ o vencimento RENOVADO perde a marca. A condição antiga pegava TODO
    // vencimento ainda no futuro — inclusive o que acabou de ser avisado pelo
    // check_expirations, que roda logo antes neste mesmo cron. Resultado
    // medido: a cada execução (de hora em hora, como o checkup manda
    // agendar) o mesmo alerta saía de novo, com e-mail, para cada
    // administrador. Renovado é: já venceu e foi avisado, e agora tem data
    // futura; ou foi avisado na janela prévia e agora está fora dela.
    $stmt = $db->prepare(
        "UPDATE rh_expirations SET notified_at = NULL, notified_expired_at = NULL
         WHERE (notified_expired_at IS NOT NULL AND expiry_date > CURDATE())
            OR (notified_at IS NOT NULL
                AND expiry_date > DATE_ADD(CURDATE(), INTERVAL COALESCE(alert_days, 30) DAY))"
    );
    $stmt->execute();
    echo "  Flags de vencimento resetadas: {$stmt->rowCount()}\n";

    // 3. Rate-limit do formulário público com mais de 30 dias
    $stmt = $db->prepare("DELETE FROM rh_public_submissions WHERE submitted_at < DATE_SUB(NOW(), INTERVAL 30 DAY)");
    $stmt->execute();
    echo "  Registros de rate-limit removidos: {$stmt->rowCount()}\n";

    // 4. Arquivos órfãos em /storage/uploads/rh/ e /uploads/rh/
    $orphans = rh_cleanup_orphan_files($db);
    if ($orphans['suspensa'] !== null) {
        echo "  Arquivos órfãos: limpeza de órfãos suspensa — não foi possível ler {$orphans['suspensa']}; nada foi apagado\n";
    } else {
        echo "  Arquivos órfãos removidos: {$orphans['removidos']}\n";
        if ($orphans['duvida'] > 0) {
            echo "  Sem referência, mantido(s) na dúvida (nome que o upload do RH não gera): {$orphans['duvida']}\n";
        }
    }

    // 5. Cache em arquivo expirado
    if (class_exists('FileCache')) {
        $purged = FileCache::purgeExpired();
        echo "  Entradas de cache expiradas removidas: {$purged}\n";
    }

    echo "[" . date('Y-m-d H:i:s') . "] [rh] Limpeza concluída.\n";
} catch (Exception $e) {
    echo "[ERRO] " . $e->getMessage() . "\n";
}
