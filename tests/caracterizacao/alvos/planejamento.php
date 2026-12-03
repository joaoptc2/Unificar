<?php
/**
 * Alvo: plan_recalc_progress($planId) de modules/planejamento/lib.php
 *
 * Recalcula o % de um plano a partir da árvore de itens (objetivo → meta →
 * ação → tarefa) e GRAVA o resultado: plan_plans.progress e o progress de
 * cada contêiner (item com filhos) que não está concluído/cancelado. A
 * regra, lida da função:
 *   - cancelado não conta (nem no numerador, nem no peso);
 *   - concluído vale 100, tenha o progress que tiver;
 *   - folha vale o próprio progress; contêiner vale a média dos filhos
 *     ponderada pela prioridade (low=1, medium=2, high=3);
 *   - o plano é a média ponderada das AÇÕES (de qualquer nível); só sem
 *     nenhuma ação é que entram os itens de primeiro nível;
 *   - round() do PHP no fim, limitado a 0..100 (o do plano; o dos
 *     contêineres não é limitado).
 *
 * Não lê relógio. Cada caso é um plano próprio, gravado no banco antes da
 * chamada (dentro da transação do executor); a saída traz o retorno e o
 * estado DEPOIS — progress do plano e de cada item —, que é o que a tela
 * mostra. A ordem dos itens (sort_order, id) entra na entrada porque decide
 * a ordem das somas em ponto flutuante.
 */

declare(strict_types=1);

use Carac as C;

const PLAN_PESO = ['low' => 1, 'medium' => 2, 'high' => 3];

/**
 * Item de plano: [id, pai, tipo, status, prioridade, progress, sort_order].
 * Os ids são locais ao plano e viram plano*1000 + id no banco.
 */
function plan_item(int $id, ?int $pai, string $tipo, string $status, string $prioridade, int $progress, int $ordem = 0): array
{
    return ['id' => $id, 'parent_id' => $pai, 'kind' => $tipo, 'status' => $status,
        'priority' => $prioridade, 'progress' => $progress, 'sort_order' => $ordem];
}

/** Os cenários: nome => [progress inicial do plano, itens]. */
function plan_cenarios(): array
{
    $i = 'plan_item';
    $c = [];
    $c['vazio'] = [0, []];
    $c['vazio_com_progress_antigo'] = [55, []];
    $c['acoes_planas_mesmo_peso'] = [0, [
        $i(1, null, 'action', 'pending', 'medium', 0, 1), $i(2, null, 'action', 'in_progress', 'medium', 50, 2),
        $i(3, null, 'action', 'in_progress', 'medium', 100, 3),
    ]];
    $c['acoes_pesos_diferentes'] = [0, [
        $i(1, null, 'action', 'in_progress', 'low', 100, 1), $i(2, null, 'action', 'in_progress', 'high', 0, 2),
    ]];
    $c['concluida_vale_100'] = [0, [
        $i(1, null, 'action', 'done', 'medium', 10, 1), $i(2, null, 'action', 'pending', 'medium', 0, 2),
    ]];
    $c['cancelada_nao_conta'] = [0, [
        $i(1, null, 'action', 'cancelled', 'high', 0, 1), $i(2, null, 'action', 'in_progress', 'low', 40, 2),
    ]];
    $c['todas_canceladas'] = [77, [
        $i(1, null, 'action', 'cancelled', 'high', 90, 1), $i(2, null, 'action', 'cancelled', 'low', 40, 2),
    ]];
    // Meio exato: o round do PHP arredonda para longe do zero.
    $c['meio_exato_62_5'] = [0, [
        $i(1, null, 'action', 'in_progress', 'medium', 25, 1), $i(2, null, 'action', 'done', 'medium', 0, 2),
    ]];
    $c['meio_exato_0_5'] = [0, [
        $i(1, null, 'action', 'in_progress', 'medium', 1, 1), $i(2, null, 'action', 'pending', 'medium', 0, 2),
    ]];
    $c['dizima_33_3'] = [0, [
        $i(1, null, 'action', 'done', 'medium', 0, 1), $i(2, null, 'action', 'pending', 'medium', 0, 2),
        $i(3, null, 'action', 'pending', 'medium', 0, 3),
    ]];
    $c['dizima_66_6'] = [0, [
        $i(1, null, 'action', 'done', 'medium', 0, 1), $i(2, null, 'action', 'done', 'medium', 0, 2),
        $i(3, null, 'action', 'pending', 'medium', 0, 3),
    ]];
    // Hierarquia completa: há ações, então SÓ elas entram na conta do plano
    // (inclusive a ação com tarefas, que vale a média das tarefas).
    $c['hierarquia_com_acoes'] = [0, [
        $i(1, null, 'objective', 'in_progress', 'high', 0, 1),
        $i(2, 1, 'goal', 'in_progress', 'medium', 0, 1),
        $i(3, 2, 'action', 'in_progress', 'high', 0, 1),
        $i(4, 3, 'task', 'done', 'medium', 0, 1),
        $i(5, 3, 'task', 'pending', 'low', 30, 2),
        $i(6, 2, 'action', 'pending', 'low', 20, 2),
        $i(7, 1, 'goal', 'pending', 'medium', 0, 2),
        $i(8, 7, 'task', 'in_progress', 'medium', 80, 1),
        $i(9, null, 'objective', 'pending', 'medium', 0, 2),
    ]];
    // Sem ações: entram os itens de primeiro nível.
    $c['sem_acoes_primeiro_nivel'] = [0, [
        $i(1, null, 'objective', 'in_progress', 'high', 0, 1),
        $i(2, 1, 'goal', 'in_progress', 'medium', 0, 1),
        $i(3, 2, 'task', 'in_progress', 'medium', 60, 1),
        $i(4, 2, 'task', 'pending', 'medium', 0, 2),
        $i(5, null, 'goal', 'pending', 'low', 10, 2),
    ]];
    // Contêiner concluído/cancelado: vale 100 / some, e não é regravado.
    $c['conteiner_concluido_e_cancelado'] = [0, [
        $i(1, null, 'objective', 'done', 'medium', 40, 1),
        $i(2, 1, 'task', 'pending', 'medium', 0, 1),
        $i(3, null, 'objective', 'cancelled', 'medium', 0, 2),
        $i(4, 3, 'task', 'in_progress', 'medium', 90, 1),
        $i(5, null, 'objective', 'in_progress', 'medium', 0, 3),
        $i(6, 5, 'task', 'in_progress', 'medium', 50, 1),
    ]];
    // Contêiner cujos filhos estão todos cancelados: fica com o próprio progress.
    $c['conteiner_filhos_cancelados'] = [0, [
        $i(1, null, 'goal', 'in_progress', 'medium', 35, 1),
        $i(2, 1, 'task', 'cancelled', 'medium', 100, 1),
        $i(3, 1, 'task', 'cancelled', 'high', 0, 2),
    ]];
    // Ação dentro de ação: as duas entram na conta do plano.
    $c['acao_dentro_de_acao'] = [0, [
        $i(1, null, 'action', 'in_progress', 'medium', 0, 1),
        $i(2, 1, 'action', 'in_progress', 'medium', 40, 1),
        $i(3, 1, 'task', 'done', 'medium', 0, 2),
    ]];
    // Ação dentro de um objetivo CANCELADO: o cancelamento do ancestral não
    // tira a ação da conta do plano (o pool é "toda ação, de qualquer
    // nível"), embora o objetivo em si não conte.
    $c['acao_dentro_de_objetivo_cancelado'] = [0, [
        $i(1, null, 'objective', 'cancelled', 'medium', 0, 1),
        $i(2, 1, 'action', 'in_progress', 'medium', 50, 1),
        $i(3, null, 'action', 'pending', 'medium', 0, 2),
    ]];
    // Ação dentro de ação CONCLUÍDA: a de fora vale 100 e não é regravada;
    // a de dentro entra na conta com o próprio progress.
    $c['acao_dentro_de_acao_concluida'] = [0, [
        $i(1, null, 'action', 'done', 'high', 10, 1),
        $i(2, 1, 'action', 'in_progress', 'low', 30, 1),
    ]];
    // Contêiner (não ação) com filho cancelado e filho concluído, num plano
    // sem ações: a média ignora o cancelado mesmo sendo de peso alto.
    $c['conteiner_misto_sem_acoes'] = [0, [
        $i(1, null, 'goal', 'pending', 'low', 0, 1),
        $i(2, 1, 'task', 'cancelled', 'high', 0, 1),
        $i(3, 1, 'task', 'done', 'medium', 0, 2),
        $i(4, 1, 'task', 'pending', 'low', 10, 3),
    ]];
    // progress fora de 0..100 (TINYINT UNSIGNED aceita até 255).
    $c['progress_acima_de_100'] = [0, [
        $i(1, null, 'goal', 'in_progress', 'medium', 0, 1),
        $i(2, 1, 'task', 'in_progress', 'medium', 255, 1),
        $i(3, 1, 'task', 'in_progress', 'medium', 200, 2),
    ]];
    // Conteiner com progress gravado que já bate com o calculado: não é regravado.
    $c['conteiner_ja_correto'] = [0, [
        $i(1, null, 'goal', 'in_progress', 'medium', 50, 1),
        $i(2, 1, 'task', 'in_progress', 'medium', 50, 1),
    ]];
    // Mesma árvore, ordem invertida: a ordem decide a ordem das somas.
    $c['ordem_sort_order_invertida'] = [0, [
        $i(1, null, 'action', 'in_progress', 'high', 33, 3), $i(2, null, 'action', 'in_progress', 'low', 67, 2),
        $i(3, null, 'action', 'in_progress', 'medium', 50, 1),
    ]];
    // Borda de ponto flutuante: a média dá 40.49999999999999. O round do
    // PHP 8.3 ("pré-arredondamento") devolve 41; Math.round daria 40.
    // Achado por busca: G=(95·2+57·1)/3, O=(G·1+46·1)/2, plano=(O·3+5·2)/5.
    $c['borda_flutuante_40_49999'] = [0, [
        $i(1, null, 'objective', 'in_progress', 'high', 0, 1),
        $i(2, 1, 'goal', 'in_progress', 'low', 0, 1),
        $i(3, 2, 'task', 'in_progress', 'medium', 95, 1),
        $i(4, 2, 'task', 'in_progress', 'low', 57, 2),
        $i(5, 1, 'task', 'in_progress', 'low', 46, 2),
        $i(6, null, 'task', 'in_progress', 'medium', 5, 2),
    ]];
    $c['borda_flutuante_52_49999'] = [0, [
        $i(1, null, 'objective', 'in_progress', 'high', 0, 1),
        $i(2, 1, 'goal', 'in_progress', 'medium', 0, 1),
        $i(3, 2, 'task', 'in_progress', 'high', 29, 1),
        $i(4, 2, 'task', 'in_progress', 'medium', 7, 2),
        $i(5, 2, 'task', 'in_progress', 'medium', 82, 3),
        $i(6, 2, 'task', 'in_progress', 'medium', 19, 4),
        $i(7, 1, 'task', 'in_progress', 'high', 87, 2),
        $i(8, null, 'task', 'in_progress', 'low', 13, 2),
    ]];
    return $c;
}

/** Item cujo pai está em OUTRO plano (o FK aceita; a conta ignora o pai). */
const PLAN_PAI_EM_OUTRO_PLANO = 'pai_em_outro_plano';

function plan_gravar(int $planoId, int $progressInicial, array $itens, ?int $paiExterno = null): void
{
    Core\DB::execute('INSERT INTO plan_plans (id, title, kind, status, progress) VALUES (?, ?, ?, ?, ?)',
        [$planoId, "Plano de caracterização {$planoId}", 'work_plan', 'active', $progressInicial]);
    foreach ($itens as $it) {
        $pai = $it['parent_id'] === null ? null : $planoId * 1000 + $it['parent_id'];
        if ($it['parent_id'] === -1) {
            $pai = $paiExterno;
        }
        Core\DB::execute(
            'INSERT INTO plan_plan_items (id, plan_id, parent_id, kind, title, status, priority, progress, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$planoId * 1000 + $it['id'], $planoId, $pai, $it['kind'], "Item {$it['id']}", $it['status'],
             $it['priority'], $it['progress'], $it['sort_order']]
        );
    }
}

function plan_estado(int $planoId): array
{
    $p = Core\DB::queryOne('SELECT progress FROM plan_plans WHERE id = ?', [$planoId]);
    $itens = [];
    foreach (Core\DB::query('SELECT id, progress FROM plan_plan_items WHERE plan_id = ? ORDER BY id', [$planoId]) as $r) {
        $itens[(string) ((int) $r['id'] - $planoId * 1000)] = (int) $r['progress'];
    }
    return ['plano_progress' => (int) $p['progress'], 'itens_progress' => $itens];
}

return [
    'descricao' => 'Progresso de plano (Planejamento): plan_recalc_progress — retorno e o que fica gravado no plano e '
        . 'nos itens, com árvores, pesos, estados, arredondamento e bordas de ponto flutuante.',
    'banco' => true,

    'preparar' => function (): void {
        require_once C\raiz_app() . '/modules/planejamento/lib.php';
    },

    'meta' => fn (): array => [
        'pesos_por_prioridade' => PLAN_PESO,
        'ids_no_banco' => 'cada caso grava um plano com id próprio; o item de id local N vira plano*1000+N',
    ],

    'casos' => function (string $hoje): iterable {
        $planoId = 0;
        foreach (plan_cenarios() as $nome => [$progressInicial, $itens]) {
            $planoId++;
            $pid = $planoId;
            yield [
                'id' => "plan_recalc_progress/{$nome}",
                'entrada' => ['funcao' => 'plan_recalc_progress', 'plano' => ['progress' => $progressInicial], 'itens' => $itens],
                'antes' => fn () => plan_gravar($pid, $progressInicial, $itens),
                'executar' => fn () => plan_recalc_progress($pid),
                'observar' => fn () => plan_estado($pid),
            ];
        }

        // Item com pai em outro plano: precisa de um plano "vizinho" antes.
        $vizinho = ++$planoId;
        $pid = ++$planoId;
        $itens = [
            plan_item(1, null, 'goal', 'in_progress', 'medium', 0, 1),
            plan_item(2, 1, 'task', 'in_progress', 'medium', 80, 1),
            plan_item(3, -1, 'task', 'in_progress', 'high', 10, 2),
        ];
        yield [
            'id' => 'plan_recalc_progress/' . PLAN_PAI_EM_OUTRO_PLANO,
            'entrada' => ['funcao' => 'plan_recalc_progress', 'plano' => ['progress' => 0], 'itens' => $itens,
                'nota' => 'parent_id -1 = um item de OUTRO plano (o FK de parent_id não amarra o plano)'],
            'antes' => function () use ($vizinho, $pid, $itens) {
                plan_gravar($vizinho, 0, [plan_item(1, null, 'goal', 'pending', 'medium', 0, 1)]);
                plan_gravar($pid, 0, $itens, $vizinho * 1000 + 1);
            },
            'executar' => fn () => plan_recalc_progress($pid),
            'observar' => fn () => plan_estado($pid) + ['vizinho' => plan_estado($vizinho)],
        ];
        // Mesma situação com uma AÇÃO de pai externo: agora ela entra na conta.
        $vizinho2 = ++$planoId;
        $pid2 = ++$planoId;
        $itens2 = [
            plan_item(1, null, 'action', 'in_progress', 'medium', 20, 1),
            plan_item(2, -1, 'action', 'in_progress', 'medium', 90, 2),
        ];
        yield [
            'id' => 'plan_recalc_progress/acao_com_pai_em_outro_plano',
            'entrada' => ['funcao' => 'plan_recalc_progress', 'plano' => ['progress' => 0], 'itens' => $itens2,
                'nota' => 'parent_id -1 = um item de OUTRO plano'],
            'antes' => function () use ($vizinho2, $pid2, $itens2) {
                plan_gravar($vizinho2, 0, [plan_item(1, null, 'goal', 'pending', 'medium', 0, 1)]);
                plan_gravar($pid2, 0, $itens2, $vizinho2 * 1000 + 1);
            },
            'executar' => fn () => plan_recalc_progress($pid2),
            'observar' => fn () => plan_estado($pid2),
        ];
        // Plano que não existe.
        yield [
            'id' => 'plan_recalc_progress/plano_inexistente',
            'entrada' => ['funcao' => 'plan_recalc_progress', 'plano_id' => 999999, 'nota' => 'nenhuma linha em plan_plans'],
            'executar' => fn () => plan_recalc_progress(999999),
        ];
    },
];
