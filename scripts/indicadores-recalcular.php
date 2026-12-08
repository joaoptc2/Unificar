<?php
/**
 * Indicadores depois das correções de fórmula (F1, F2, F3, F5, F6, F8, F9,
 * F11) e da leitura dos valores digitados (F7) — passo a passo em
 * docs/correcoes-formulas-planejamento-producao.md.
 *
 * Sem --aplicar, SOMENTE LEITURA. Mostra:
 *   1. fórmulas gravadas que a validação nova recusa: o indicador não salva
 *      na próxima edição até a fórmula ser corrigida (com a mensagem que a
 *      tela vai mostrar);
 *   2. fórmulas com os padrões que davam valor errado SEM aviso ("* 1.000",
 *      "round(x,2)", menos depois de / ou ^, função sem parênteses, número
 *      com dois separadores) — a auditoria do bloco 1 de
 *      sql/consultas/formulas-planejamento-producao.sql;
 *   3. lançamentos cujo valor gravado difere do que a fórmula ATUAL dá com
 *      as variáveis guardadas, ou que agora dão erro (raiz de negativo,
 *      divisão por zero, conta que estoura);
 *   4. valores de variável que podem ter sido digitados com ponto de milhar
 *      (F7: "1.250" gravado como 1,25): abaixo de 1000, com 1 a 3 casas
 *      decimais, numa variável cuja mediana no indicador é pelo menos 100
 *      vezes maior. É heurística: confirme cada um com quem lançou.
 *
 * Uso:
 *   php scripts/indicadores-recalcular.php                  revisão de todos
 *   php scripts/indicadores-recalcular.php --indicador=ID   revisão de um, com
 *                                                            a tabela antes/depois
 *   php scripts/indicadores-recalcular.php --indicador=ID --aplicar
 *        regrava, numa transação, o valor dos lançamentos desse indicador que
 *        diferem (o mesmo que abrir "Lançar dados" do mês e salvar de novo,
 *        sem mexer nas variáveis nem nas observações) e registra cada um na
 *        auditoria ("indicator_data_recalculated"). Lançamento que dá erro ou
 *        com variável faltando fica como está e é listado.
 *
 * O que este script NÃO faz: corrigir valor de variável digitado errado (F7).
 * Esse se corrige pela tela de lançamento do mês (ou reimportando o mês), depois
 * de confirmar o valor certo — a fórmula é recalculada ao salvar.
 *
 * Antes de --aplicar: corrija a fórmula do indicador na tela (se for o caso)
 * e faça backup do banco (o backup diário do Unificar serve). Os indicadores
 * são números agregados do hospital: a saída não traz dado de paciente nem de
 * funcionário.
 */

declare(strict_types=1);

require __DIR__ . '/_cli.php';
require dirname(__DIR__) . '/core/bootstrap.php';
require_once dirname(__DIR__) . '/modules/documentos/includes/formula.php';

use Core\DB;

$indicador = null;
$aplicar   = false;
foreach (array_slice($argv, 1) as $a) {
    if (preg_match('/^--indicador=(\d+)$/', $a, $m)) {
        $indicador = (int) $m[1];
    } elseif ($a === '--aplicar') {
        $aplicar = true;
    } else {
        fwrite(STDERR, "Opção desconhecida: {$a}\nUso: php scripts/indicadores-recalcular.php [--indicador=ID [--aplicar]]\n");
        exit(2);
    }
}
if ($aplicar && $indicador === null) {
    fwrite(STDERR, "--aplicar só com --indicador=ID: um indicador por vez, depois de conferir a revisão dele.\n");
    exit(2);
}

$filtro  = $indicador !== null ? ' AND i.id = ?' : '';
$params  = $indicador !== null ? [$indicador] : [];
$inds    = DB::query(
    "SELECT i.id, i.name, i.formula, i.decimal_places FROM doc_indicators i
      WHERE i.deleted_at IS NULL{$filtro} ORDER BY i.id",
    $params
);
if ($indicador !== null && !$inds) {
    fwrite(STDERR, "Indicador {$indicador} não encontrado (ou excluído).\n");
    exit(1);
}
$codigos = [];
foreach (DB::query('SELECT indicator_id, code FROM doc_indicator_variables ORDER BY indicator_id, display_order, id') as $v) {
    $codigos[(int) $v['indicator_id']][] = (string) $v['code'];
}

/** Os padrões do bloco 1 da consulta SQL, com as mesmas expressões. */
function padroes_suspeitos(string $f): array {
    $p = [
        'menos depois de / ou ^ (F1)'           => '/[\/^]\s*-/',
        'dois separadores no número (F2)'       => '/\d[.,]\d*[.,]\d/',
        'separador de milhar, "1.000" (F6)'     => '/(^|[^0-9.])[1-9][0-9]{0,2}([.,]000)+([^0-9.]|$)/',
        'vírgula colada em abs/sqrt/round (F6)' => '/(abs|sqrt|round)\s*\([^()]*\d,\d/',
        // O nome da função tem de terminar ali: "absenteismo", "minutos" e
        // "maximo" são variáveis, não abs/min/max sem parênteses.
        'função sem parênteses (F3)'            => '/(^|[^A-Za-z0-9_])(abs|sqrt|round|min|max)(?![A-Za-z0-9_])\s*[^(\s]/',
    ];
    return array_keys(array_filter($p, fn ($re) => (bool) preg_match($re, $f)));
}

$recusadas = $suspeitas = $difere = $erro = $milhar = [];
$tabela = [];  // só com --indicador
foreach ($inds as $ind) {
    $id      = (int) $ind['id'];
    $formula = trim((string) $ind['formula']);
    $vars    = $codigos[$id] ?? [];

    // 1 e 2: a fórmula
    if ($formula !== '') {
        $msg = $vars ? formula_validate($formula, $vars) : 'Defina ao menos uma variável para usar a fórmula.';
        if ($msg !== null) {
            $recusadas[] = sprintf('indicador %d "%s": %s  →  %s', $id, $ind['name'], $formula, $msg);
        }
        if ($p = padroes_suspeitos($formula)) {
            $suspeitas[] = sprintf('indicador %d "%s": %s  →  %s', $id, $ind['name'], $formula, implode('; ', $p));
        }
    }

    // 3 e 4: os lançamentos
    if (!$vars) {
        continue;
    }
    $linhas = DB::query(
        'SELECT d.id, d.reference_date, d.value, v.code, dv.value AS var_value
           FROM doc_indicator_data d
           LEFT JOIN doc_indicator_data_values dv ON dv.data_id = d.id
           LEFT JOIN doc_indicator_variables v ON v.id = dv.variable_id
          WHERE d.indicator_id = ? AND d.deleted_at IS NULL
          ORDER BY d.reference_date, d.id',
        [$id]
    );
    $lanc = [];
    $porVar = [];
    foreach ($linhas as $l) {
        $did = (int) $l['id'];
        $lanc[$did] ??= ['data' => $l['reference_date'], 'gravado' => (float) $l['value'], 'vars' => []];
        if ($l['code'] !== null) {
            $lanc[$did]['vars'][$l['code']] = (float) $l['var_value'];
            $porVar[$l['code']][] = (float) $l['var_value'];
        }
    }
    $medianas = [];
    foreach ($porVar as $code => $vals) {
        sort($vals);
        $n = count($vals);
        $medianas[$code] = $n % 2 ? $vals[intdiv($n, 2)] : ($vals[$n / 2 - 1] + $vals[$n / 2]) / 2;
    }
    foreach ($lanc as $did => $l) {
        foreach ($l['vars'] as $code => $val) {
            $milesimos = round($val * 1000, 6);
            if ($val > 0 && $val < 1000 && $val != floor($val) && $milesimos == floor($milesimos)
                && $medianas[$code] >= 100 * $val) {
                $milhar[] = sprintf('indicador %d "%s", lançamento %d (%s): %s = %s; mediana da variável = %s',
                    $id, $ind['name'], $did, $l['data'], $code, rtrim(rtrim(number_format($val, 6, ',', ''), '0'), ','),
                    rtrim(rtrim(number_format($medianas[$code], 6, ',', ''), '0'), ','));
            }
        }
        if ($formula === '') {
            continue;
        }
        $faltam = array_diff($vars, array_keys($l['vars']));
        if ($faltam) {
            $erro[] = sprintf('indicador %d, lançamento %d (%s): variável sem valor guardado: %s', $id, $did, $l['data'], implode(', ', $faltam));
            continue;
        }
        try {
            $novo = formula_evaluate($formula, $l['vars']);
        } catch (Throwable $ex) {
            $erro[] = sprintf('indicador %d, lançamento %d (%s): %s', $id, $did, $l['data'], $ex->getMessage());
            continue;
        }
        // DECIMAL(15,4): compara como o banco guardaria
        if (round($novo, 4) !== round($l['gravado'], 4)) {
            $difere[] = sprintf('indicador %d "%s", lançamento %d (%s): gravado %s → recalculado %s',
                $id, $ind['name'], $did, $l['data'], number_format($l['gravado'], 4, ',', '.'), number_format($novo, 4, ',', '.'));
            $tabela[$did] = ['data' => $l['data'], 'antes' => $l['gravado'], 'depois' => round($novo, 4)];
        }
    }
}

$secao = function (string $titulo, array $linhas, string $vazio): void {
    echo "\n== {$titulo} (" . count($linhas) . ")\n";
    if (!$linhas) {
        echo "   {$vazio}\n";
        return;
    }
    foreach ($linhas as $l) {
        echo "   - {$l}\n";
    }
};
echo $indicador !== null ? "Indicador {$indicador}" : 'Todos os indicadores (' . count($inds) . ')';
echo $aplicar ? " — APLICAR\n" : " — revisão (somente leitura)\n";
$secao('1. Fórmulas que a validação nova recusa (o indicador não salva até corrigir)', $recusadas, 'nenhuma');
$secao('2. Fórmulas com padrão que dava valor errado sem aviso (corrigir a fórmula e recalcular)', $suspeitas, 'nenhuma');
$secao('3. Lançamentos cujo valor muda se recalculado com a fórmula atual', $difere, 'nenhum');
$secao('   Lançamentos que não recalculam (ficam como estão)', $erro, 'nenhum');
$secao('4. Valores de variável suspeitos de ponto de milhar (F7: confirmar com quem lançou)', $milhar, 'nenhum');

if (!$aplicar) {
    if ($indicador === null && $difere) {
        echo "\nPara regravar um indicador: php scripts/indicadores-recalcular.php --indicador=ID --aplicar\n";
    }
    exit(0);
}
if (!$tabela) {
    echo "\nNada a regravar.\n";
    exit(0);
}
DB::transaction(function () use ($tabela, $indicador): void {
    foreach ($tabela as $did => $t) {
        DB::execute('UPDATE doc_indicator_data SET value = ? WHERE id = ? AND deleted_at IS NULL', [$t['depois'], $did]);
        Core\Audit::log('indicator_data_recalculated', 'doc_indicator_data', (string) $did,
            ['indicator' => $indicador, 'reference_date' => $t['data'], 'antes' => $t['antes'], 'depois' => $t['depois'],
             'origem' => 'scripts/indicadores-recalcular.php'], null, 'documentos');
    }
});
echo "\nRegravados " . count($tabela) . " lançamento(s) do indicador {$indicador}.\n";
