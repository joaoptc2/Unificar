<?php
/**
 * CRON do módulo DOCUMENTOS: documentos CONTROLADOS vencendo/vencidos →
 * notificações (tabela global, module='documentos') + e-mails.
 * Documentos não controlados (is_controlled = 0) não têm validade e são
 * ignorados.
 *
 * Executado pelo cron unificado da plataforma via manifesto:
 *   php cron.php --module=documentos
 *   (ou cron.php?token=<cron_secret>&module=documentos)
 *
 * O núcleo (core/bootstrap.php) já está carregado — este arquivo apenas
 * carrega a infraestrutura do próprio módulo (sem bootstrap próprio).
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
require_once dirname(__DIR__) . '/includes/config.php';
require_once dirname(__DIR__) . '/includes/db.php';
require_once dirname(__DIR__) . '/includes/cache.php';
require_once dirname(__DIR__) . '/includes/security.php';
require_once dirname(__DIR__) . '/includes/session.php';
require_once dirname(__DIR__) . '/includes/helpers.php';
require_once dirname(__DIR__) . '/includes/mailer.php';
require_once dirname(__DIR__) . '/includes/formula.php';
require_once dirname(__DIR__) . '/includes/analysis.php';

foreach (glob(dirname(__DIR__) . '/models/*.php') as $m) require_once $m;

set_time_limit(0);

echo "[" . date('Y-m-d H:i:s') . "] Iniciando verificação...\n";

$total_notifications = 0;
$total_emails        = 0;

/**
 * Link relativo para um documento (as views do núcleo resolvem a partir
 * da raiz da plataforma; e-mails usam url() absoluta quando BASE_URL existe).
 */
$doc_link = function ($doc_id) {
    return 'index.php?' . http_build_query(['m' => 'documentos', 'url' => 'documents/view', 'id' => (int) $doc_id]);
};

/**
 * U6 (correções urgentes da migração total, docs/correcoes-legado.md): o
 * título da notificação é "prefixo + título do documento", e a coluna tem
 * 190 caracteres. Título de documento acima de ~162 caracteres estourava o
 * INSERT (modo estrito) e a rotina PARAVA: nenhum documento depois dele era
 * avisado, de hora em hora, até alguém encurtar o título.
 *
 * Agora o título do documento é cortado com "…" para caber, pela MESMA régua
 * do app novo (tituloDaNotificacao em webapp/apps/api/src/modulos/documentos/
 * indicadores/vencimentos.ts, da etapa 2 da migração; XI11), para os dois
 * gravarem igual: quebra de linha vira espaço; conta em unidades UTF-16
 * (o .length do JavaScript: emoji conta 2); corta em pontos de código
 * inteiros (nunca sobra metade de um emoji nem um byte solto do UTF-8). Uma
 * sequência que junta vários pontos de código (emoji com ZWJ, bandeira, tom
 * de pele, letra + acento combinante) pode ficar partida no corte, igual no
 * app (a paridade da XI11 depende disso). O que cabe sai igual a antes.
 *
 * Só o TÍTULO é cortado. A mensagem continua com o título inteiro e o
 * marcador [doc_id=N] no fim, que é o que a rotina procura para não repetir
 * o aviso (o título do documento tem no máximo 250 caracteres: a mensagem
 * nunca chega perto do limite do TEXT).
 */
$doc_titulo_aviso = function (string $prefixo, string $titulo): string {
    $max    = 190;
    $titulo = str_replace(["\r", "\n", "\0"], ' ', $titulo);
    $utf16  = fn (string $s): int => intdiv(strlen(mb_convert_encoding($s, 'UTF-16LE', 'UTF-8')), 2);
    if ($utf16($prefixo . $titulo) <= $max) {
        return $prefixo . $titulo;
    }
    $sobra   = $max - $utf16($prefixo) - 1;
    $cortado = '';
    $usado   = 0;
    foreach (mb_str_split($titulo, 1, 'UTF-8') as $c) {
        $n = strlen($c) === 4 ? 2 : 1; // fora do plano básico: 2 unidades UTF-16
        if ($usado + $n > $sobra) {
            break;
        }
        $cortado .= $c;
        $usado   += $n;
    }
    return $prefixo . $cortado . '…';
};

/**
 * Uma falha num par documento × gestor não para mais a rotina (U6): fica
 * registrada e a rotina segue. Na saída e no logs/cron_error.log, só ids e
 * o código do erro — nunca o título, a mensagem do banco (que pode citar o
 * valor recusado), nome ou e-mail. No fim, a exceção leva o resumo ao
 * cron.php, que a registra como falha do módulo ("[documentos] ERRO: ...").
 * O aviso que falhou é tentado de novo na rodada seguinte (não foi gravado).
 */
$falhas = [];
$registrar_falha = function (string $etapa, int $doc_id, int $user_id, Throwable $ex) use (&$falhas): void {
    $codigo = $ex instanceof PDOException && isset($ex->errorInfo[0])
        ? 'SQLSTATE ' . $ex->errorInfo[0] . (isset($ex->errorInfo[1]) ? '/' . $ex->errorInfo[1] : '')
        : (new ReflectionClass($ex))->getShortName() . ' ' . $ex->getCode();
    $codigo = preg_replace('/[^A-Za-z0-9_ \/]/', '', (string) $codigo);
    $linha  = sprintf('%s: falha no aviso do documento %d para o usuário %d (%s)', $etapa, $doc_id, $user_id, $codigo);
    $falhas[] = ['doc' => $doc_id, 'codigo' => $codigo];
    echo "FALHA: {$linha}\n";
    @file_put_contents(LOGS_PATH . '/cron_error.log', date('Y-m-d H:i:s') . ' | ' . $linha . "\n", FILE_APPEND | LOCK_EX);
};

try {
    // 1. Documentos vencendo nos próximos N dias (campo notify_days_before por doc)
    $documents = db_query(
        "SELECT d.id, d.title, d.category, d.expiration_date, d.notify_days_before, d.hospital_id
         FROM doc_documents d
         WHERE d.deleted_at IS NULL AND d.is_controlled = 1
           AND d.expiration_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL d.notify_days_before DAY)"
    );

    echo "Documentos vencendo: " . count($documents) . "\n";

    $managers = user_managers_of(); // gestores + admins do módulo (globais)

    foreach ($documents as $doc) {
        $days = (int) ((strtotime($doc['expiration_date']) - strtotime('today')) / 86400);

        foreach ($managers as $user) {
          try {
            // Evita spam: um aviso por documento/usuário a cada 24h
            $exists = db_query_one(
                "SELECT id FROM notifications
                 WHERE user_id = ? AND module = 'documentos' AND type = 'document_expiring'
                   AND message LIKE ? AND created_at > DATE_SUB(NOW(), INTERVAL 1 DAY)",
                // O padrão FECHA o colchete: '%doc_id=1%' casava com '[doc_id=10]',
                // e o aviso do documento 1 era engolido pelo do 10 (11, 12, 100…)
                // sempre que os dois entravam na janela no mesmo período.
                [$user['id'], '%[doc_id=' . $doc['id'] . ']%']
            );
            if ($exists) continue;

            // U6: o título do documento é cortado para caber (ver $doc_titulo_aviso).
            $title = $days === 0
                ? $doc_titulo_aviso('Documento vence HOJE: ', (string) $doc['title'])
                : $doc_titulo_aviso("Documento vence em {$days} dias: ", (string) $doc['title']);
            $msg = sprintf(
                'O documento "%s" (categoria: %s) vence em %s. [doc_id=%d]',
                $doc['title'], $doc['category'],
                date('d/m/Y', strtotime($doc['expiration_date'])),
                $doc['id']
            );

            notification_create($user['id'], $title, $msg, 'document_expiring', $doc_link($doc['id']));
            $total_notifications++;

            // E-mail (Core\Mailer decide se mail.enabled está ativo)
            if (!empty($user['email'])) {
                $body = '<p>Olá ' . e($user['name']) . ',</p>'
                      . '<p>O documento <strong>' . e($doc['title']) . '</strong> '
                      . ($days === 0
                          ? 'vence <strong>HOJE</strong>.'
                          : 'vencerá em <strong>' . $days . ' dia(s)</strong>.')
                      . '</p>'
                      . '<p><strong>Data de validade:</strong> '
                      . date('d/m/Y', strtotime($doc['expiration_date'])) . '<br>'
                      . '<strong>Categoria:</strong> ' . e($doc['category']) . '</p>';

                if (send_mail(
                    $user['email'],
                    '[' . APP_NAME . '] ' . $title,
                    mail_template('Documento vencendo', $body,
                                  url('documents/view?id=' . $doc['id']), 'Ver documento')
                )) {
                    $total_emails++;
                }
            }
          } catch (Throwable $ex) {
            $registrar_falha('vencendo', (int) $doc['id'], (int) $user['id'], $ex);
          }
        }
    }

    // 2. Documentos vencidos (aviso semanal, segundas)
    if ((int) date('N') === 1) {
        $expired = db_query(
            "SELECT id, title, category, expiration_date, hospital_id
             FROM doc_documents
             WHERE deleted_at IS NULL AND is_controlled = 1
               AND expiration_date IS NOT NULL AND expiration_date < CURDATE()"
        );
        echo "Documentos vencidos: " . count($expired) . "\n";

        foreach ($expired as $doc) {
            foreach ($managers as $user) {
              try {
                $exists = db_query_one(
                    "SELECT id FROM notifications
                     WHERE user_id = ? AND module = 'documentos' AND type = 'document_expired'
                       AND message LIKE ? AND created_at > DATE_SUB(NOW(), INTERVAL 7 DAY)",
                    [$user['id'], '%[doc_id=' . $doc['id'] . ']%']
                );
                if ($exists) continue;

                $days_expired = (int) ((strtotime('today') - strtotime($doc['expiration_date'])) / 86400);
                $title = $doc_titulo_aviso('VENCIDO: ', (string) $doc['title']);
                $msg = sprintf(
                    'O documento "%s" está vencido há %d dias (venceu em %s). [doc_id=%d]',
                    $doc['title'], $days_expired,
                    date('d/m/Y', strtotime($doc['expiration_date'])),
                    $doc['id']
                );

                notification_create($user['id'], $title, $msg, 'document_expired', $doc_link($doc['id']));
                $total_notifications++;

                if (!empty($user['email'])) {
                    $body = '<p>Olá ' . e($user['name']) . ',</p>'
                          . '<p>O documento <strong>' . e($doc['title']) . '</strong> '
                          . 'está vencido há <strong>' . $days_expired . ' dia(s)</strong>.</p>';
                    if (send_mail(
                        $user['email'],
                        '[' . APP_NAME . '] ' . $title,
                        mail_template('Documento vencido', $body,
                                      url('documents/view?id=' . $doc['id']), 'Ver documento')
                    )) {
                        $total_emails++;
                    }
                }
              } catch (Throwable $ex) {
                $registrar_falha('vencido', (int) $doc['id'], (int) $user['id'], $ex);
              }
            }
        }
    }

    // Limpezas de login_attempts / password_resets / auditoria são do núcleo.

    echo "Notificações criadas: $total_notifications\n";
    echo "E-mails enviados: $total_emails\n";
    if ($falhas) {
        echo "Falhas: " . count($falhas) . "\n";
    }
    echo "[" . date('Y-m-d H:i:s') . "] Verificação concluída.\n";

} catch (Exception $ex) {
    $msg = "ERRO: " . $ex->getMessage();
    echo $msg . "\n";
    @file_put_contents(
        LOGS_PATH . '/cron_error.log',
        date('Y-m-d H:i:s') . " | " . $msg . "\n",
        FILE_APPEND | LOCK_EX
    );
    throw $ex; // deixa o cron unificado registrar a falha do módulo
}

// U6: as falhas por aviso não param a rotina, mas não podem passar em
// silêncio. A exceção chega ao cron.php, que a registra como falha do módulo
// ("[documentos] ERRO: ..." na saída e no log de erros do PHP), só com
// contagens, ids de documento e códigos de erro.
if ($falhas) {
    $docs    = array_values(array_unique(array_column($falhas, 'doc')));
    $codigos = array_values(array_unique(array_column($falhas, 'codigo')));
    throw new RuntimeException(sprintf(
        'check_expiring: %d aviso(s) não gravado(s) (documentos %s; %s); os demais seguiram. Detalhe por id em modules/documentos/logs/cron_error.log',
        count($falhas),
        implode(', ', array_slice($docs, 0, 20)) . (count($docs) > 20 ? ', …' : ''),
        implode(', ', $codigos)
    ));
}
