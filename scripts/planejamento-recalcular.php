<?php
/**
 * Progresso dos planos depois da correção P3/P4/P5 (ramo cancelado não conta,
 * ramo concluído vale 100, ação dentro de ação conta uma vez) — passo a passo
 * em docs/correcoes-formulas-planejamento-producao.md.
 *
 * O progresso gravado em plan_plans.progress só é recalculado quando algum
 * item do plano muda; até lá o painel, a tela do plano e a impressão mostram o
 * valor antigo. Este script roda o MESMO cálculo da tela (plan_recalc_progress)
 * em todos os planos não excluídos e lista os que mudam, com o antes e o depois.
 *
 * Uso:
 *   php scripts/planejamento-recalcular.php            SOMENTE LEITURA: calcula
 *        dentro de uma transação e a desfaz (ROLLBACK) — nada fica gravado;
 *   php scripts/planejamento-recalcular.php --aplicar  grava (COMMIT) o progresso
 *        novo dos planos que mudam, como aconteceria na próxima edição de cada
 *        um, e registra cada plano na auditoria ("plan_progress_recalculated").
 *
 * Antes de --aplicar: rode sem a opção e confira a lista; backup do banco (o
 * backup diário do Unificar serve).
 */

declare(strict_types=1);

require __DIR__ . '/_cli.php';
require dirname(__DIR__) . '/core/bootstrap.php';
require_once dirname(__DIR__) . '/modules/planejamento/lib.php';

use Core\DB;

$aplicar = false;
foreach (array_slice($argv, 1) as $a) {
    if ($a === '--aplicar') {
        $aplicar = true;
    } else {
        fwrite(STDERR, "Opção desconhecida: {$a}\nUso: php scripts/planejamento-recalcular.php [--aplicar]\n");
        exit(2);
    }
}

$planos = DB::query('SELECT id, title, progress FROM plan_plans WHERE deleted_at IS NULL ORDER BY id');
$pdo = DB::pdo();
$pdo->beginTransaction();
$mudam = [];
try {
    foreach ($planos as $p) {
        $novo = plan_recalc_progress((int) $p['id']);
        if ($novo !== (int) $p['progress']) {
            $mudam[] = ['id' => (int) $p['id'], 'titulo' => (string) $p['title'], 'antes' => (int) $p['progress'], 'depois' => $novo];
        }
    }
    if ($aplicar) {
        foreach ($mudam as $m) {
            Core\Audit::log('plan_progress_recalculated', 'plan_plans', (string) $m['id'],
                ['antes' => $m['antes'], 'depois' => $m['depois'], 'origem' => 'scripts/planejamento-recalcular.php'],
                null, 'planejamento');
        }
        $pdo->commit();
    } else {
        $pdo->rollBack();
    }
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    fwrite(STDERR, 'Falhou, nada foi gravado: ' . $e->getMessage() . "\n");
    exit(1);
}

echo count($planos) . " plano(s) conferido(s); " . count($mudam) . " mudam de progresso"
    . ($aplicar ? " — GRAVADO.\n" : " (somente leitura: nada foi gravado).\n");
foreach ($mudam as $m) {
    printf("   - plano %d \"%s\": %d%% → %d%%\n", $m['id'], $m['titulo'], $m['antes'], $m['depois']);
}
if (!$aplicar && $mudam) {
    echo "\nPara gravar: php scripts/planejamento-recalcular.php --aplicar\n";
}
