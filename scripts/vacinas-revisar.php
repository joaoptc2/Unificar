<?php
/**
 * Revisão da vacinação depois das correções V1, V2, V7, V8, V10, V13, V14 e
 * D6 (docs/correcoes-vacinacao-producao.md) — SOMENTE LEITURA.
 *
 * Avalia todos os funcionários ATIVOS com o motor corrigido
 * (Vaccine::evaluateEmployee, o mesmo do painel, da ficha e do cron) e mostra:
 *
 *   1. por vacina, quantos funcionários em cada situação;
 *   2. listas de ids para o RH/SESMT revisar na ficha:
 *      - sorologia pós-vacinal pendente (V7), com a data a partir da qual colher;
 *      - não respondedor — suscetível (V14);
 *      - doses aplicadas antes do intervalo mínimo, que não contam (V10);
 *      - dose numerada como Nª sem as anteriores (V2);
 *      - dose com data de aplicação inválida, 0000-00-00 (D6), com ou sem
 *        validade gravada (o código antigo gravava 0000-11-30);
 *      - sorologias gravadas em vacina sem "Sorologia associada", que
 *        deixaram de contar (V8);
 *      - quantos já têm o "esquema anterior completo (sem datas)" (V13).
 *
 * Uso: php scripts/vacinas-revisar.php
 *
 * Rodar DEPOIS de aplicar a migração 022 (antes dela o catálogo não tem o
 * calendário por dose nem a sorologia obrigatória, e o resultado não diz o
 * que a produção vai mostrar). Não grava nada. O banco é o do config (o
 * mesmo do portal). Dados de saúde (LGPD): só ids de funcionário e de
 * registro, chaves de vacina e datas — sem nome, CPF ou resultado de exame.
 */

declare(strict_types=1);

require __DIR__ . '/_cli.php';
require dirname(__DIR__) . '/core/bootstrap.php';
require_once dirname(__DIR__) . '/modules/rh/app/helpers/Autoloader.php';
Autoloader::register();

use Core\DB;

$colunas = array_column(DB::query('SHOW COLUMNS FROM rh_vaccines'), 'Field');
if (!in_array('dose_schedule_days', $colunas, true) || !in_array('serology_required', $colunas, true)) {
    fwrite(STDERR, "A migração 022 ainda não foi aplicada (rh_vaccines sem o calendário por dose).\n"
        . "Aplique as atualizações de banco (Administração > Atualizações ou php scripts/migrate.php) e rode de novo.\n");
    exit(1);
}

$emps = array_map('intval', array_column(DB::query("SELECT id FROM rh_employees WHERE status = 'ativo' ORDER BY id"), 'id'));
$catalogo = Vaccine::catalog();
$registros = Vaccine::recordsOfMany($emps);

$porVacina = [];           // key => status => n
$listas = ['sorologia' => [], 'nao_respondedor' => [], 'intervalo' => [], 'numeracao' => [], 'data_invalida' => [],
    'sorologia_ignorada' => []];
$previos = 0;
foreach ($emps as $eid) {
    foreach (Vaccine::evaluateEmployee($eid, $catalogo, $registros[$eid] ?? []) as $x) {
        $v = $x['vaccine'];
        $key = (string) $v['key'];
        $porVacina[$key][$x['status']] = ($porVacina[$key][$x['status']] ?? 0) + 1;
        $nota = (string) ($x['note'] ?? '');
        if (array_key_exists('serology_due', $x)) {
            $listas['sorologia'][] = sprintf('funcionário %d · %s · colher a partir de %s', $eid, $key, $x['serology_due'] ?? '(sem data válida)');
        }
        if ($x['status'] === 'nao_respondedor') {
            $listas['nao_respondedor'][] = sprintf('funcionário %d · %s', $eid, $key);
        }
        if (!empty($x['invalid_doses'])) {
            $ids = implode(', ', array_map(fn ($d) => (int) $d['id'] . ' (' . $d['applied_at'] . ')', $x['invalid_doses']));
            $listas['intervalo'][] = sprintf('funcionário %d · %s · registros %s', $eid, $key, $ids);
        }
        if (str_contains($nota, 'sem as anteriores')) {
            $listas['numeracao'][] = sprintf('funcionário %d · %s · dose nº %d', $eid, $key, (int) ($x['last']['dose_number'] ?? 0));
        }
        // Data de aplicação inválida em qualquer dose (0000-00-00 gravado pelo
        // código antigo, que também gravava a validade 0000-11-30): a nota do
        // motor só sai quando a validade gravada é NULL, então confere-se a
        // própria data (D6).
        foreach ($x['records'] as $r) {
            if ($r['kind'] === 'dose' && $r['applied_at'] !== null && !Vaccine::isCalendarDate((string) $r['applied_at'])) {
                $listas['data_invalida'][] = sprintf('funcionário %d · %s · registro %d (aplicada em %s, validade gravada %s)',
                    $eid, $key, (int) $r['id'], $r['applied_at'], $r['valid_until'] ?? 'NULL');
            }
        }
        if (trim((string) ($v['serology'] ?? '')) === '') {
            foreach ($x['records'] as $r) {
                if ($r['kind'] === 'sorologia') {
                    $listas['sorologia_ignorada'][] = sprintf('funcionário %d · %s · registro %d', $eid, $key, (int) $r['id']);
                }
            }
        }
        if (!empty($x['prior_scheme'])) {
            $previos++;
        }
    }
}

echo 'Funcionários ativos avaliados: ', count($emps), "\n\n";
echo "1) Situação por vacina\n";
$status = array_keys(Vaccine::STATUS_LABELS);
printf("   %-16s %s\n", 'vacina', implode(' ', array_map(fn ($s) => str_pad($s, 15), $status)));
foreach ($catalogo as $v) {
    $k = (string) $v['key'];
    printf("   %-16s %s\n", $k, implode(' ', array_map(fn ($s) => str_pad((string) ($porVacina[$k][$s] ?? 0), 15), $status)));
}

$titulos = [
    'sorologia'          => 'Sorologia pós-vacinal pendente (V7) — esquema completo sem sorologia reagente',
    'nao_respondedor'    => 'Não respondedor — suscetível (V14): não aplicar mais doses',
    'intervalo'          => 'Doses antes do intervalo mínimo, que não contam (V10)',
    'numeracao'          => 'Dose numerada como Nª sem as anteriores (V2): registrar as anteriores do comprovante',
    'data_invalida'      => 'Dose com data de aplicação inválida (D6): excluir e lançar de novo com a data certa',
    'sorologia_ignorada' => 'Sorologias em vacina sem "Sorologia associada", que deixaram de contar (V8)',
];
$n = 2;
foreach ($titulos as $chave => $titulo) {
    echo "\n", $n++, ') ', $titulo, ': ', count($listas[$chave]), "\n";
    foreach ($listas[$chave] as $linha) {
        echo '   - ', $linha, "\n";
    }
}
echo "\n", $n, ') Vacinas com "esquema anterior completo (sem datas)" registrado (V13): ', $previos, "\n";
