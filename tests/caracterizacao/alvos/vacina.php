<?php
/**
 * Alvo: modules/rh/app/models/Vaccine.php — o MOTOR DE STATUS da vacinação.
 *
 * Vaccine::evaluate($vaccine, $records) decide o status de UMA vacina para
 * UM funcionário (em_dia / vencendo / vencida / incompleta / pendente /
 * nao_aplica) e calcula validade e próxima dose. Lê "hoje" com date('Y-m-d')
 * e a janela de alerta com strtotime('+60 days') / '+180 days' — por isso
 * roda nas seis datas de referência, com o relógio congelado.
 *
 * As regras vêm do SEED REAL do catálogo (sql/modules/rh.sql: o INSERT da
 * migração 021 mais os UPDATE da 022 — calendário por dose da hepatite B e do
 * HPV e anti-HBs obrigatório), lido do banco recém-criado — não de valores
 * digitados aqui. O motor lê também 'serology' (V8: sorologia só conta onde
 * há sorologia associada), 'serology_required' (V7/V14) e as três listas do
 * calendário por dose (V1/V10). Também entram Vaccine::computeDates (a
 * validade gravada ao registrar uma dose: meses de calendário presos ao fim
 * do mês, D2; data inválida → [null, null], D6) e Vaccine::addDays (mantida
 * como era: D7/D8 são "corrigir só no TS").
 *
 * Saída: o evaluate devolve, entre outras coisas, o próprio catálogo e os
 * próprios registros ('vaccine' e 'records'). Para o golden não repetir a
 * entrada inteira em cada caso, quando forem IDÊNTICOS à entrada eles são
 * gravados como "=entrada.vacina" e "=entrada.registros" (o gerador confere
 * a identidade; se diferirem, o valor real vai para o golden).
 */

declare(strict_types=1);

use Carac as C;

$GLOBALS['carac_catalogo'] = [];

/** Um registro de dose como o banco devolve (só as colunas que o motor lê). */
function vac_dose(int $id, ?string $aplicada, ?int $numero, ?string $validade = null, int|string $verificada = 1): array
{
    return ['id' => $id, 'kind' => 'dose', 'dose_number' => $numero, 'applied_at' => $aplicada,
        'valid_until' => $validade, 'result' => null, 'verified' => $verificada];
}

function vac_sorologia(int $id, ?string $data, string $resultado, int $verificada = 1): array
{
    return ['id' => $id, 'kind' => 'sorologia', 'dose_number' => null, 'applied_at' => $data,
        'valid_until' => null, 'result' => $resultado, 'verified' => $verificada];
}

function vac_dispensa(int $id, ?string $data, int $verificada = 1): array
{
    return ['id' => $id, 'kind' => 'dispensa', 'dose_number' => null, 'applied_at' => $data,
        'valid_until' => null, 'result' => null, 'verified' => $verificada];
}

/** "Esquema anterior completo, comprovado sem datas" (V13): sem data, como o cadastro grava. */
function vac_esquema_previo(int $id, int $verificada = 1): array
{
    return ['id' => $id, 'kind' => 'esquema_previo', 'dose_number' => null, 'applied_at' => null,
        'valid_until' => null, 'result' => null, 'verified' => $verificada];
}

/**
 * Esquema de $n doses terminando em $ultima, espaçadas de 60 dias (a
 * primeira é a mais antiga), na ordem em que recordsOf() devolve: por data.
 */
function vac_esquema(int $n, string $ultima, ?string $validadeUltima = null): array
{
    $out = [];
    for ($k = 1; $k <= $n; $k++) {
        $data = (new DateTimeImmutable($ultima . ' 12:00:00', new DateTimeZone('UTC')))
            ->modify('-' . (60 * ($n - $k)) . ' days')->format('Y-m-d');
        $out[] = vac_dose($k, $data, $k, $k === $n ? $validadeUltima : null);
    }
    return $out;
}

return [
    'descricao' => 'Vacinação do RH: Vaccine::evaluate (status por vacina e funcionário) com o catálogo do seed real, '
        . 'Vaccine::computeDates (validade/próxima dose ao registrar) e Vaccine::addDays.',
    'banco' => true,
    // Linha larga: cada registro e a linha do catálogo cabem numa linha só.
    'largura' => 220,

    'preparar' => function (): void {
        // O mesmo autoloader que o módulo registra no index.php.
        require_once C\raiz_app() . '/modules/rh/app/helpers/Autoloader.php';
        Autoloader::register();
        if (!class_exists('Vaccine')) {
            throw new RuntimeException('classe Vaccine não carregou');
        }
        $GLOBALS['carac_catalogo'] = Core\DB::query(
            'SELECT id, `key`, name, doses_total, next_dose_days, dose_schedule_days, dose_min_gap_days,
                    dose_min_from_first_days, booster_months, serology, serology_required, applies_to_all, active
               FROM rh_vaccines ORDER BY sort_order, name'
        );
        if (count($GLOBALS['carac_catalogo']) === 0) {
            throw new RuntimeException('catálogo de vacinas vazio: o banco foi criado sem o seed de sql/modules/rh.sql?');
        }
    },

    'fixtures' => fn (): array => [
        'catalogo_seed' => [
            'origem' => 'sql/modules/rh.sql (INSERT IGNORE INTO rh_vaccines, igual ao da migração 021, e os UPDATE '
                . 'da migração 022); só as colunas que o motor lê, mais id/key/name para leitura',
            'linhas' => $GLOBALS['carac_catalogo'],
        ],
        'constantes' => ['ALERT_DAYS' => Vaccine::ALERT_DAYS, 'ALERT_DAYS_LONG' => Vaccine::ALERT_DAYS_LONG,
            'MIN_INTERVAL_GRACE_DAYS' => Vaccine::MIN_INTERVAL_GRACE_DAYS, 'SEROLOGY_AFTER_DAYS' => Vaccine::SEROLOGY_AFTER_DAYS],
    ],

    // Troca o eco da entrada por um marcador (ver o cabeçalho).
    'pos_saida' => function (array $saida, mixed $entrada): array {
        if (isset($saida['retorno']['vaccine'], $entrada['vacina']) && $saida['retorno']['vaccine'] === $entrada['vacina']) {
            $saida['retorno']['vaccine'] = '=entrada.vacina';
        }
        if (isset($saida['retorno']['records'], $entrada['registros']) && $saida['retorno']['records'] === $entrada['registros']) {
            $saida['retorno']['records'] = '=entrada.registros';
        }
        return $saida;
    },

    'casos' => function (string $hoje): iterable {
        $dia = C\hoje_data($hoje);
        $rel = fn (string $mod): string => C\data_rel($hoje, $mod);

        // ── evaluate: cada vacina do seed × cenários ─────────────────────────
        foreach ($GLOBALS['carac_catalogo'] as $v) {
            $n = max(1, (int) $v['doses_total']);
            $m = (int) ($v['booster_months'] ?? 0);
            $janela = $m >= 60 ? Vaccine::ALERT_DAYS_LONG : Vaccine::ALERT_DAYS;
            $key = $v['key'];

            // [nome do cenário, registros, depende de hoje?, vacina (opcional)]
            $cen = [];
            $cen[] = ['sem_registros', [], false];
            $cen[] = ['dispensa', [vac_dispensa(1, '2026-06-01')], false];
            $cen[] = ['dispensa_nao_verificada', [vac_dispensa(1, '2026-06-01', 0)], false];
            $cen[] = ['dispensa_com_esquema_e_sorologia', array_merge(vac_esquema($n, '2026-05-01'),
                [vac_sorologia(8, '2026-05-20', 'reagente'), vac_dispensa(9, '2026-06-01')]), false];
            $cen[] = ['sorologia_reagente', [vac_sorologia(1, '2026-03-10', 'reagente')], false];
            $cen[] = ['sorologia_reagente_maiusculas', [vac_sorologia(1, '2026-03-10', 'REAGENTE')], false];
            $cen[] = ['sorologia_reagente_com_espaco', [vac_sorologia(1, '2026-03-10', ' reagente')], false];
            $cen[] = ['sorologia_reagente_nao_verificada', [vac_sorologia(1, '2026-03-10', 'reagente', 0)], false];
            $cen[] = ['sorologia_nao_reagente_sem_doses', [vac_sorologia(1, '2026-10-10', 'nao_reagente')], false];
            $cen[] = ['sorologia_nao_reagente_sem_data', [vac_sorologia(1, null, 'nao_reagente')], false];
            $cen[] = ['sorologia_nao_reagente_apos_esquema', array_merge(vac_esquema($n, '2026-05-01'),
                [vac_sorologia(8, '2026-06-15', 'nao_reagente')]), false];
            $cen[] = ['sorologia_nao_reagente_mesmo_dia_da_ultima_dose', array_merge(vac_esquema($n, '2026-05-01'),
                [vac_sorologia(8, '2026-05-01', 'nao_reagente')]), false];
            $cen[] = ['sorologia_nao_reagente_antes_da_ultima_dose', [vac_sorologia(8, '2025-12-01', 'nao_reagente'),
                ...vac_esquema($n, $rel('-10 days'))], true];
            $cen[] = ['sorologia_reagente_depois_nao_reagente', [vac_sorologia(1, '2026-01-10', 'reagente'),
                vac_sorologia(2, '2026-04-10', 'nao_reagente')], false];
            $cen[] = ['sorologia_nao_reagente_depois_reagente', [vac_sorologia(1, '2026-01-10', 'nao_reagente'),
                vac_sorologia(2, '2026-04-10', 'reagente')], false];
            $cen[] = ['uma_dose_ha_10_dias', [vac_dose(1, $rel('-10 days'), 1)], true];
            $cen[] = ['uma_dose_ha_45_dias', [vac_dose(1, $rel('-45 days'), 1)], true];
            $cen[] = ['uma_dose_numero_nulo', [vac_dose(1, $rel('-10 days'), null)], true];
            $cen[] = ['uma_dose_numero_zero', [vac_dose(1, $rel('-10 days'), 0)], true];
            $cen[] = ['so_dose_nao_verificada', [vac_dose(1, $rel('-10 days'), 1, null, 0)], true];
            $cen[] = ['verificada_como_texto', [vac_dose(1, $rel('-10 days'), 1, null, '1'),
                vac_dose(2, $rel('-5 days'), 2, null, '0')], true];
            if ($n > 1) {
                $cen[] = ['uma_dose_digitada_como_ultima_do_esquema', [vac_dose(1, $rel('-10 days'), $n)], true];
                $cen[] = ['faltando_uma_dose', vac_esquema($n - 1, $rel('-20 days')), true];
            }
            $cen[] = ['esquema_completo_ha_10_dias', vac_esquema($n, $rel('-10 days')), true];
            $cen[] = ['dose_extra_alem_do_esquema', vac_esquema($n + 1, $rel('-10 days')), true];
            $cen[] = ['esquema_fora_de_ordem', array_reverse(vac_esquema($n, $rel('-10 days'))), true];
            $semVerified = array_map(function (array $r): array { unset($r['verified']); return $r; },
                vac_esquema($n, $rel('-10 days')));
            $cen[] = ['registros_sem_campo_verified', $semVerified, true];
            $semData = vac_esquema($n, '2025-01-01');
            $semData[$n - 1]['applied_at'] = null;
            $cen[] = ['ultima_dose_sem_data', $semData, false];
            $cen[] = ['validade_vazia_como_texto', vac_esquema($n, $rel('-10 days'), ''), true];
            // Validade informada (como o cadastro grava) nas bordas da janela.
            foreach (['-1 day' => 'ontem', '+0 days' => 'hoje', "+{$janela} days" => 'fim_da_janela',
                      '+' . ($janela + 1) . ' days' => 'um_dia_apos_a_janela', '+60 days' => 'mais_60_dias',
                      '+61 days' => 'mais_61_dias'] as $mod => $rot) {
                $cen[] = ["validade_informada_{$rot}", vac_esquema($n, '2025-03-01', $rel($mod)), true];
            }
            // Validade calculada pelo motor (sem valid_until gravado).
            if ($m > 0) {
                $cen[] = ["ultima_dose_ha_{$m}_meses", vac_esquema($n, $rel("-{$m} months")), true];
                $cen[] = ["ultima_dose_ha_{$m}_meses_e_1_dia", vac_esquema($n, $rel("-{$m} months -1 day")), true];
                $cen[] = ["ultima_dose_ha_{$m}_meses_menos_{$janela}_dias",
                    vac_esquema($n, $rel("-{$m} months +{$janela} days")), true];
                $cen[] = ["ultima_dose_ha_{$m}_meses_menos_" . ($janela + 1) . '_dias',
                    vac_esquema($n, $rel("-{$m} months +" . ($janela + 1) . ' days')), true];
            }
            $cen[] = ['ultima_dose_em_29_02_2024', vac_esquema($n, '2024-02-29'), false];
            $cen[] = ['ultima_dose_em_29_02_2028', vac_esquema($n, '2028-02-29'), false];
            $cen[] = ['ultima_dose_em_31_01_2027', vac_esquema($n, '2027-01-31'), false];
            // D6: data 0000-00-00 (restauração/SQL manual) na última dose.
            $zero = vac_esquema($n, '2025-01-01');
            $zero[$n - 1]['applied_at'] = '0000-00-00';
            $cen[] = ['ultima_dose_em_0000_00_00', $zero, false];
            // V10: doses de 10 em 10 dias (antes de qualquer intervalo mínimo).
            if ($n > 1) {
                $apertado = [];
                for ($k = 1; $k <= $n; $k++) {
                    $apertado[] = vac_dose($k, $rel('-' . (10 * ($n - $k + 1)) . ' days'), $k);
                }
                $cen[] = ['doses_de_10_em_10_dias', $apertado, true];
            }
            // V13: esquema anterior completo, comprovado sem datas.
            $cen[] = ['esquema_anterior_completo', [vac_esquema_previo(1)], false];
            $cen[] = ['esquema_anterior_e_dose_ha_10_dias', [vac_esquema_previo(1), vac_dose(2, $rel('-10 days'), 1)], true];
            $cen[] = ['esquema_anterior_e_sorologia_nao_reagente', [vac_esquema_previo(1), vac_sorologia(2, '2026-06-15', 'nao_reagente')], false];
            // V7: sorologia não reagente depois do esquema e uma dose extra.
            $cen[] = ['sorologia_nao_reagente_apos_esquema_e_dose_extra', array_merge(vac_esquema($n, '2026-05-01'),
                [vac_sorologia(8, '2026-06-15', 'nao_reagente'), vac_dose(9, '2026-07-15', $n + 1)]), false];
            // V7: nova sorologia não reagente depois da dose extra (2º esquema em curso).
            $cen[] = ['sorologia_nao_reagente_apos_dose_extra', array_merge(vac_esquema($n, '2026-05-01'),
                [vac_sorologia(8, '2026-06-15', 'nao_reagente'), vac_dose(9, '2026-07-15', $n + 1),
                 vac_sorologia(10, '2026-09-01', 'nao_reagente')]), false];
            // V14: dois esquemas completos, cada um seguido de sorologia não reagente.
            $dois = array_merge(vac_esquema($n, '2024-05-01'), [vac_sorologia(20, '2024-06-15', 'nao_reagente')]);
            foreach (vac_esquema($n, '2025-05-01') as $k => $dose) {
                $dose['id'] = 30 + $k;
                $dose['dose_number'] = $n + $k + 1;
                $dois[] = $dose;
            }
            $dois[] = vac_sorologia(40, '2025-06-15', 'nao_reagente');
            $cen[] = ['dois_esquemas_e_duas_sorologias_nao_reagentes', $dois, false];

            // Vacina inativada no catálogo: sem registro não cobra; com
            // registro continua avaliada (histórico).
            $inativa = $v;
            $inativa['active'] = 0;
            $cen[] = ['inativa_sem_registros', [], false, $inativa];
            $cen[] = ['inativa_com_esquema', vac_esquema($n, $rel('-10 days')), true, $inativa];
            if ((int) $v['applies_to_all'] === 0) {
                $todos = $v;
                $todos['applies_to_all'] = 1;
                $cen[] = ['como_se_valesse_para_todos_sem_registros', [], false, $todos];
            }

            foreach ($cen as $c) {
                [$nome, $registros, $relativo] = $c;
                $vac = $c[3] ?? $v;
                yield [
                    'id' => "evaluate/{$key}/{$nome}" . ($relativo ? "@{$dia}" : ''),
                    'entrada' => ['funcao' => 'Vaccine::evaluate', 'vacina' => $vac, 'registros' => $registros],
                    'executar' => fn () => Vaccine::evaluate($vac, $registros),
                ];
            }
        }

        // ── evaluate com regras e registros DEGENERADOS ──────────────────────
        // Nenhum destes sai da tela de cadastro (o banco tem UNSIGNED, ENUM e
        // NOT NULL), mas cada um percorre um ramo do evaluate que o seed não
        // alcança: o reforço negativo cai fora dos dois "incompleta" e vai
        // para a conta de validade com o esquema pela metade; o next_dose_days
        // 0/NULL vira 30 só no caminho da sorologia; o kind desconhecido é
        // ignorado. Datas fixas: quando o resultado muda com "hoje", o
        // gerador separa por data sozinho.
        $base = ['id' => 900, 'key' => 'regra_sintetica', 'name' => 'Regra sintética', 'doses_total' => 3,
            'next_dose_days' => 30, 'booster_months' => null, 'applies_to_all' => 1, 'active' => 1];
        $umaDose = [vac_dose(1, '2026-06-01', 1)];
        $degeneradasEval = [
            'reforco_negativo_esquema_incompleto' => [['booster_months' => -12], $umaDose],
            'reforco_negativo_esquema_completo' => [['booster_months' => -12], vac_esquema(3, '2026-06-01')],
            'doses_total_zero_com_reforco' => [['doses_total' => 0, 'booster_months' => 12], $umaDose],
            'doses_total_nulo_com_reforco' => [['doses_total' => null, 'booster_months' => 12], $umaDose],
            'proxima_dose_zero_sorologia_nao_reagente' => [['next_dose_days' => 0, 'serology' => 'Sorologia sintética'], [vac_sorologia(1, '2026-06-01', 'nao_reagente')]],
            'proxima_dose_nula_sorologia_nao_reagente' => [['next_dose_days' => null, 'serology' => 'Sorologia sintética'], [vac_sorologia(1, '2026-06-01', 'nao_reagente')]],
            'proxima_dose_zero_esquema_incompleto' => [['next_dose_days' => 0], $umaDose],
            'sem_chave_active' => [['active' => '__remover__'], []],
            'sem_chave_booster_esquema_completo' => [['booster_months' => '__remover__'], vac_esquema(3, '2026-06-01')],
            'applies_to_all_texto' => [['applies_to_all' => '1'], []],
            'applies_to_all_texto_zero' => [['applies_to_all' => '0'], []],
            'kind_desconhecido' => [[], [array_merge(vac_dose(1, '2026-06-01', 1), ['kind' => 'reforco'])]],
            'sorologia_resultado_outro_com_esquema_incompleto' => [['serology' => 'Sorologia sintética'], [vac_dose(1, '2026-06-01', 1),
                vac_sorologia(2, '2026-07-01', 'inconclusivo')]],
            'sorologia_nao_reagente_sem_data_com_doses' => [['serology' => 'Sorologia sintética'], [vac_dose(1, '2026-06-01', 1),
                vac_sorologia(2, null, 'nao_reagente')]],
            // D6: sorologia com 0000-00-00 (SQL manual) não inventa data de próxima dose.
            'sorologia_nao_reagente_data_zero' => [['serology' => 'Sorologia sintética'], [vac_sorologia(1, '0000-00-00', 'nao_reagente')]],
            'sorologia_nao_reagente_depois_de_esquema_sem_data' => [['serology' => 'Sorologia sintética'], [vac_dose(1, null, 1),
                vac_sorologia(2, '2026-07-01', 'nao_reagente')]],
            'duas_dispensas_e_duas_sorologias' => [['serology' => 'Sorologia sintética'], [vac_sorologia(1, '2026-01-01', 'nao_reagente'), vac_dispensa(2, '2026-02-01'),
                vac_sorologia(3, '2026-03-01', 'reagente'), vac_dispensa(4, '2026-04-01', 0)]],
            // V8: sorologia em regra SEM sorologia associada não conta.
            'sorologia_reagente_sem_sorologia_associada' => [[], [vac_sorologia(1, '2026-03-01', 'reagente')]],
            // V7: obrigatória sem sorologia associada (não vale) e com reforço (não vale).
            'sorologia_obrigatoria_sem_sorologia_associada' => [['serology_required' => 1], vac_esquema(3, '2026-06-01')],
            'sorologia_obrigatoria_com_reforco' => [['serology_required' => 1, 'serology' => 'Sorologia sintética', 'booster_months' => 12],
                vac_esquema(3, '2026-06-01')],
            'sorologia_obrigatoria_esquema_completo' => [['serology_required' => 1, 'serology' => 'Sorologia sintética'], vac_esquema(3, '2026-06-01')],
            'sorologia_obrigatoria_resultado_outro_apos_esquema' => [['serology_required' => 1, 'serology' => 'Sorologia sintética'],
                array_merge(vac_esquema(3, '2026-06-01'), [vac_sorologia(8, '2026-07-01', 'inconclusivo')])],
            // V1/V10: calendário por dose fora do formato ou mais curto que o esquema.
            'calendario_por_dose_fora_do_formato' => [['dose_schedule_days' => '0;30;180', 'dose_min_gap_days' => 'abc'], vac_esquema(2, '2026-06-01')],
            'calendario_por_dose_mais_curto' => [['dose_schedule_days' => '0,30', 'dose_min_gap_days' => '0,28'], vac_esquema(2, '2026-06-01')],
            'calendario_por_dose_com_dose_sem_data' => [['dose_schedule_days' => '0,30,180', 'dose_min_gap_days' => '0,30,60',
                'dose_min_from_first_days' => '0,30,120'], [vac_dose(1, null, 1), vac_dose(2, '2026-06-01', 2), vac_dose(3, '2026-06-20', 3)]],
            // V10 sem o "Dia de cada dose": a próxima dose (prazo único) tem de
            // respeitar o mínimo desde a dose inválida e o mínimo desde a 1ª.
            'intervalo_minimo_sem_calendario_dose_invalida' => [['doses_total' => 2, 'next_dose_days' => 60,
                'dose_min_gap_days' => '0,56'], [vac_dose(1, '2026-06-01', 1), vac_dose(2, '2026-06-21', 2)]],
            'intervalo_minimo_sem_calendario_repeticao_na_data_antiga' => [['doses_total' => 2, 'next_dose_days' => 60,
                'dose_min_gap_days' => '0,56'], [vac_dose(1, '2026-06-01', 1), vac_dose(2, '2026-06-21', 2), vac_dose(3, '2026-07-31', 2)]],
            'minimo_desde_a_primeira_sem_calendario' => [['dose_min_from_first_days' => '0,0,120'],
                [vac_dose(1, '2026-01-01', 1), vac_dose(2, '2026-01-31', 2)]],
            'intervalo_minimo_reforco_alem_do_esquema' => [['dose_min_gap_days' => '0,30,60', 'booster_months' => 12],
                [vac_dose(1, '2026-01-01', 1), vac_dose(2, '2026-02-01', 2), vac_dose(3, '2026-04-01', 3), vac_dose(4, '2026-04-10', 4)]],
            'validade_informada_menor_que_aplicacao' => [['booster_months' => 12], [vac_dose(1, '2026-06-01', 1),
                vac_dose(2, '2026-07-01', 2), vac_dose(3, '2026-08-01', 3, '2026-01-01')]],
        ];
        foreach ($degeneradasEval as $rot => [$mudanca, $registros]) {
            $vac = array_merge($base, $mudanca);
            foreach ($vac as $k => $x) {
                if ($x === '__remover__') {
                    unset($vac[$k]);
                }
            }
            yield [
                'id' => "evaluate/degenerada/{$rot}",
                'entrada' => ['funcao' => 'Vaccine::evaluate', 'vacina' => $vac, 'registros' => $registros],
                'executar' => fn () => Vaccine::evaluate($vac, $registros),
            ];
        }

        // ── computeDates: o estouro de fim de mês e as bordas ────────────────
        $datasDificeis = [
            '2027-01-29', '2027-01-30', '2027-01-31', '2027-02-28', '2027-03-31', '2027-05-31', '2027-08-31',
            '2027-10-31', '2027-12-31', '2028-01-31', '2028-02-29', '2024-02-29', '2018-11-04', '2018-02-17',
            '2027-02-30', '0000-00-00', '', 'abc', '2027-01-31 23:30:00',
        ];
        foreach ([1, 3, 6, 12, 60, 120] as $meses) {
            $regra = ['doses_total' => 1, 'next_dose_days' => null, 'booster_months' => $meses];
            foreach ($datasDificeis as $data) {
                yield [
                    'id' => "computeDates/reforco_{$meses}_meses/" . ($data === '' ? '(vazia)' : $data),
                    'entrada' => ['funcao' => 'Vaccine::computeDates', 'vacina' => $regra, 'dose' => 1, 'aplicada_em' => $data],
                    'executar' => fn () => Vaccine::computeDates($regra, 1, $data),
                ];
            }
        }
        foreach ([30, 60, 90, 180] as $dias) {
            $regra = ['doses_total' => 3, 'next_dose_days' => $dias, 'booster_months' => null];
            foreach ($datasDificeis as $data) {
                yield [
                    'id' => "computeDates/proxima_em_{$dias}_dias/" . ($data === '' ? '(vazia)' : $data),
                    'entrada' => ['funcao' => 'Vaccine::computeDates', 'vacina' => $regra, 'dose' => 1, 'aplicada_em' => $data],
                    'executar' => fn () => Vaccine::computeDates($regra, 1, $data),
                ];
            }
        }
        // Cada vacina do seed, dose 0 até n+1, aplicada em 31/01/2027.
        foreach ($GLOBALS['carac_catalogo'] as $v) {
            $n = max(1, (int) $v['doses_total']);
            for ($dose = 0; $dose <= $n + 1; $dose++) {
                yield [
                    'id' => "computeDates/seed/{$v['key']}/dose_{$dose}",
                    'entrada' => ['funcao' => 'Vaccine::computeDates', 'vacina' => $v, 'dose' => $dose, 'aplicada_em' => '2027-01-31'],
                    'executar' => fn () => Vaccine::computeDates($v, $dose, '2027-01-31'),
                ];
            }
        }
        // Regras degeneradas.
        $degeneradas = [
            'doses_total_zero' => ['doses_total' => 0, 'next_dose_days' => 30, 'booster_months' => 12],
            'doses_total_nulo' => ['doses_total' => null, 'next_dose_days' => 30, 'booster_months' => 12],
            'sem_prazo_nem_reforco' => ['doses_total' => 3, 'next_dose_days' => null, 'booster_months' => null],
            'prazo_zero' => ['doses_total' => 3, 'next_dose_days' => 0, 'booster_months' => 0],
            'reforco_negativo' => ['doses_total' => 1, 'next_dose_days' => null, 'booster_months' => -12],
            'sem_chaves_opcionais' => ['doses_total' => 2],
        ];
        foreach ($degeneradas as $rot => $regra) {
            foreach ([1, 2, 3] as $dose) {
                yield [
                    'id' => "computeDates/degenerada/{$rot}/dose_{$dose}",
                    'entrada' => ['funcao' => 'Vaccine::computeDates', 'vacina' => $regra, 'dose' => $dose, 'aplicada_em' => '2027-01-31'],
                    'executar' => fn () => Vaccine::computeDates($regra, $dose, '2027-01-31'),
                ];
            }
        }

        // ── addDays ──────────────────────────────────────────────────────────
        foreach ([0, 1, 30, 60, 180, 365, -1, -30] as $dias) {
            foreach (['2027-01-31', '2027-02-28', '2028-02-29', '2027-12-31', '2018-11-03', '', 'abc', '2027-02-30'] as $data) {
                yield [
                    'id' => "addDays/{$dias}/" . ($data === '' ? '(vazia)' : $data),
                    'entrada' => ['funcao' => 'Vaccine::addDays', 'data' => $data, 'dias' => $dias],
                    'executar' => fn () => Vaccine::addDays($data, $dias),
                ];
            }
        }
    },
];
