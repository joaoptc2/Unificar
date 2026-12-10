<?php
/**
 * Progresso dos planos depois da correção P3/P4/P5 (ramo cancelado não conta,
 * ramo concluído vale 100, ação dentro de ação conta uma vez) — passo a passo
 * em docs/correcoes-formulas-planejamento-producao.md.
 *
 * O progresso gravado em plan_plans.progress (e nos itens com filhos:
 * objetivos, metas, ações com tarefas) só é recalculado quando algum item do
 * plano muda; até lá o painel, a tela do plano e a impressão mostram o valor
 * antigo. Este script roda o MESMO cálculo da tela (plan_recalc_progress) em
 * todos os planos não excluídos e lista o que muda, com o antes e o depois:
 * os planos E os itens com filhos.
 *
 * Uso:
 *   php scripts/planejamento-recalcular.php            SOMENTE LEITURA: só calcula
 *        (nenhum UPDATE, nem dentro de transação): roda com um usuário que só
 *        tem SELECT e não trava linha nenhuma;
 *   php scripts/planejamento-recalcular.php --aplicar  grava (numa transação,
 *        com COMMIT no fim) o progresso novo dos planos e dos itens que mudam,
 *        como aconteceria na próxima edição de cada plano, e registra na
 *        auditoria ("plan_progress_recalculated") cada plano em que algo mudou,
 *        com os itens; precisa do usuário do portal (com permissão de escrita).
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

$tipos = ['objective' => 'objetivo', 'goal' => 'meta', 'action' => 'ação', 'task' => 'tarefa'];
$planos = DB::query('SELECT id, title, progress FROM plan_plans WHERE deleted_at IS NULL ORDER BY id');
$mudam = [];     // planos em que o progresso do plano OU de algum item muda
$nItens = 0;
$pdo = DB::pdo();
try {
    if ($aplicar) {
        $pdo->beginTransaction();
    }
    foreach ($planos as $p) {
        $itens = [];
        $novo = plan_recalc_progress((int) $p['id'], $aplicar, $itens);
        if ($novo !== (int) $p['progress'] || $itens !== []) {
            $mudam[] = ['id' => (int) $p['id'], 'titulo' => (string) $p['title'], 'antes' => (int) $p['progress'], 'depois' => $novo, 'itens' => $itens];
            $nItens += count($itens);
        }
    }
    if ($aplicar) {
        foreach ($mudam as $m) {
            Core\Audit::log('plan_progress_recalculated', 'plan_plans', (string) $m['id'],
                ['antes' => $m['antes'], 'depois' => $m['depois'],
                 'itens' => array_map(fn (array $i) => ['id' => $i['id'], 'antes' => $i['antes'], 'depois' => $i['depois']], $m['itens']),
                 'origem' => 'scripts/planejamento-recalcular.php'],
                null, 'planejamento');
        }
        $pdo->commit();
    }
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    fwrite(STDERR, 'Falhou, nada foi gravado: ' . $e->getMessage() . "\n");
    exit(1);
}

$nPlanos = count(array_filter($mudam, fn (array $m) => $m['antes'] !== $m['depois']));
echo count($planos) . " plano(s) conferido(s); {$nPlanos} mudam de progresso; {$nItens} item(ns) com filhos (objetivo, meta, ação com tarefas) mudam"
    . ($aplicar ? " — GRAVADO.\n" : " (somente leitura: nada foi gravado).\n");
foreach ($mudam as $m) {
    if ($m['antes'] !== $m['depois']) {
        printf("   - plano %d \"%s\": %d%% → %d%%\n", $m['id'], $m['titulo'], $m['antes'], $m['depois']);
    }
    foreach ($m['itens'] as $i) {
        printf("   - item %d (%s) do plano %d: %d%% → %d%%\n", $i['id'], $tipos[$i['tipo']] ?? $i['tipo'], $m['id'], $i['antes'], $i['depois']);
    }
}
if (!$aplicar && $mudam) {
    echo "\nPara gravar: php scripts/planejamento-recalcular.php --aplicar\n";
}
