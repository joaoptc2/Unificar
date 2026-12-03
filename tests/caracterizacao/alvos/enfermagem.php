<?php
/**
 * Alvo: modules/enfermagem/lib.php — prazos, STATUS e INDICADORES da Busca
 * Fonada da CCIH (o alerta tem golden próprio e exaustivo: enf_alerta).
 *
 *   enf_add_dias   soma de dias com strtotime (data inválida volta igual);
 *   enf_status     status do contato de 30 dias — lê date('Y-m-d');
 *   enf_derivar    datas de ligar/vigiar, status, alerta e retornos 60/90
 *                  (vencido/aguardando comparam com date('Y-m-d'));
 *   enf_contar     contagens do relatório (lê as tentativas do banco);
 *   enf_indicadores  mês e acumulado, agrupando por data_cirurgia (banco).
 *
 * Relógio: só date('Y-m-d') (PHP). Nenhuma das funções usa NOW()/CURDATE()
 * no SQL; o banco é congelado assim mesmo (SET timestamp) para as fixtures.
 *
 * Fixture "enf_base": cirurgias com datas FIXAS de 2026-11 a 2028-02, que
 * caem em situações diferentes conforme a data de referência. Dados
 * fictícios — nenhum paciente real. As linhas vão inteiras para o topo do
 * golden: o porte grava as mesmas linhas e chama a sua função.
 */

declare(strict_types=1);

use Carac as C;

/** Linha completa de enf_cirurgias, com padrões neutros. */
function enf_fix_cirurgia(int $id, string $data, int $protese, int $prazo, array $mais = []): array
{
    return array_merge([
        'id' => $id, 'data_cirurgia' => $data, 'medico' => 'DR. FICTICIO ' . ($id % 3 + 1),
        'paciente' => 'PACIENTE FICTICIO ' . str_pad((string) $id, 3, '0', STR_PAD_LEFT),
        'celular' => null, 'email' => null, 'procedimento' => $protese ? 'MAMOPLASTIA DE AUMENTO (PRÓTESE)' : 'ABDOMINOPLASTIA',
        'protese' => $protese, 'prazo_dias' => $prazo,
        'contato_data' => null, 'contato_resultado' => null, 'febre' => null, 'vermelhidao' => null, 'dor' => null,
        'secrecao' => null, 'ferida_abriu' => null, 'antibiotico' => null, 'retorno_medico' => null, 'observacoes' => null,
        'contato60_data' => null, 'contato60_resultado' => null, 'contato60_sinais' => null,
        'contato90_data' => null, 'contato90_resultado' => null, 'contato90_sinais' => null,
        'classificacao' => null, 'data_diagnostico' => null, 'notificado' => null, 'responsavel_ccih' => null,
        'created_by' => null, 'created_at' => '2026-01-01 00:00:00', 'updated_at' => '2026-01-01 00:00:00',
    ], $mais);
}

function enf_fix_questionario(string $contato, array $sinais = []): array
{
    return array_merge([
        'contato_data' => $contato, 'contato_resultado' => 'atendeu', 'febre' => 0, 'vermelhidao' => 0, 'dor' => 0,
        'secrecao' => 'nao', 'ferida_abriu' => 0, 'antibiotico' => 0, 'retorno_medico' => 'nao',
    ], $sinais);
}

function enf_fixture_base(): array
{
    $q = 'enf_fix_questionario';
    $cir = [
        enf_fix_cirurgia(1, '2026-11-10', 0, 30, $q('2026-12-12') + ['classificacao' => 'sem_infeccao', 'notificado' => 'na']),
        enf_fix_cirurgia(2, '2026-12-20', 1, 90, $q('2027-01-22', ['febre' => 1, 'secrecao' => 'clara', 'retorno_medico' => 'extra'])
            + ['contato60_data' => '2027-02-20', 'contato60_resultado' => 'atendeu', 'contato60_sinais' => 0,
               'classificacao' => 'isc_superficial', 'notificado' => 'sim', 'data_diagnostico' => '2027-01-25']),
        enf_fix_cirurgia(3, '2027-01-01', 0, 30),
        enf_fix_cirurgia(4, '2027-01-05', 0, 30),
        enf_fix_cirurgia(5, '2027-01-15', 1, 90),
        enf_fix_cirurgia(6, '2027-01-31', 0, 30),
        enf_fix_cirurgia(7, '2027-01-01', 0, 30),
        enf_fix_cirurgia(8, '2027-02-28', 1, 90),
        enf_fix_cirurgia(9, '2027-12-01', 1, 90, $q('2028-01-02', ['secrecao' => 'pus', 'retorno_medico' => 'reoperacao'])
            + ['classificacao' => 'isc_orgao', 'notificado' => 'nao']),
        // Questionário pela metade e sem data de contato: febre=0 já tira o "sem alerta".
        enf_fix_cirurgia(10, '2027-12-31', 0, 30, ['febre' => 0]),
        enf_fix_cirurgia(11, '2028-01-31', 1, 90),
        enf_fix_cirurgia(12, '2028-02-29', 0, 30),
        enf_fix_cirurgia(13, '2027-11-15', 1, 90, $q('2027-12-16', ['vermelhidao' => 1, 'dor' => 1])
            + ['contato60_sinais' => 1, 'classificacao' => 'em_investigacao']),
        enf_fix_cirurgia(14, '2027-03-01', 0, 30, $q('2027-04-01', ['antibiotico' => 1]) + ['classificacao' => 'em_investigacao']),
        enf_fix_cirurgia(15, '2027-04-30', 1, 90, $q('2027-05-31', ['ferida_abriu' => 1])
            + ['contato60_data' => '2027-06-29', 'contato60_sinais' => 1, 'contato90_data' => '2027-07-29', 'contato90_sinais' => 0,
               'classificacao' => 'isc_profunda']),
        enf_fix_cirurgia(16, '2027-06-15', 0, 30, $q('2027-07-16') + ['classificacao' => 'outra', 'notificado' => 'sim']),
        // Prazo fora do padrão (60 sem prótese) e prótese com prazo 30: o
        // prazo GRAVADO manda no _vigiar_ate; a prótese manda nos retornos.
        enf_fix_cirurgia(17, '2027-02-01', 0, 60),
        enf_fix_cirurgia(18, '2027-12-31', 1, 30),
        enf_fix_cirurgia(19, '2027-01-31', 1, 90, ['contato90_data' => '2027-05-01', 'contato90_resultado' => 'atendeu']),
        enf_fix_cirurgia(20, '2027-01-20', 0, 30, ['classificacao' => 'isc_superficial', 'notificado' => 'sim']),
    ];
    $t = fn (int $id, int $cir, string $fase, string $data, string $res, int $ok) => [
        'id' => $id, 'cirurgia_id' => $cir, 'fase' => $fase, 'data' => $data, 'resultado' => $res, 'sucesso' => $ok,
        'observacao' => null, 'created_by' => null, 'created_at' => '2026-01-01 00:00:00',
    ];
    $tent = [
        $t(1, 1, 'd30', '2026-12-12', 'atendeu', 1),
        $t(2, 2, 'd30', '2027-01-20', 'nao_atendeu', 0),
        $t(3, 2, 'd30', '2027-01-22', 'atendeu', 1),
        $t(4, 2, 'd60', '2027-02-20', 'atendeu', 1),
        $t(5, 3, 'd30', '2027-01-31', 'caixa', 0),
        $t(6, 4, 'd30', '2027-02-04', 'nao_atendeu', 0),
        $t(7, 4, 'd30', '2027-02-05', 'caixa', 0),
        $t(8, 4, 'd30', '2027-02-06', 'incorreto', 0),
        // Sucesso registrado só na tentativa, sem questionário (contato_data nulo).
        $t(9, 5, 'd30', '2027-02-14', 'whatsapp', 1),
        // Tentativas só de 60 dias não contam para o status de 30.
        $t(10, 8, 'd60', '2027-04-29', 'nao_atendeu', 0),
        $t(11, 8, 'd90', '2027-05-29', 'nao_atendeu', 0),
        // Quatro tentativas d30 sem sucesso (mais de 3).
        $t(12, 17, 'd30', '2027-03-03', 'nao_atendeu', 0),
        $t(13, 17, 'd30', '2027-03-04', 'nao_atendeu', 0),
        $t(14, 17, 'd30', '2027-03-05', 'nao_atendeu', 0),
        $t(15, 17, 'd30', '2027-03-06', 'recusou', 0),
        $t(16, 9, 'd30', '2028-01-02', 'atendeu', 1),
        $t(17, 13, 'd30', '2027-12-16', 'atendeu', 1),
        $t(18, 14, 'd30', '2027-04-01', 'atendeu', 1),
        $t(19, 15, 'd30', '2027-05-31', 'atendeu', 1),
        $t(20, 16, 'd30', '2027-07-16', 'atendeu', 1),
        // Sucesso DEPOIS de três falhas: o sucesso vence.
        $t(21, 19, 'd30', '2027-03-01', 'nao_atendeu', 0),
        $t(22, 19, 'd30', '2027-03-02', 'nao_atendeu', 0),
        $t(23, 19, 'd30', '2027-03-03', 'nao_atendeu', 0),
        $t(24, 19, 'd30', '2027-03-04', 'atendeu', 1),
    ];
    return ['enf_cirurgias' => $cir, 'enf_tentativas' => $tent];
}

function enf_inserir(string $tabela, array $linhas): void
{
    foreach ($linhas as $l) {
        $cols = array_keys($l);
        Core\DB::execute(
            "INSERT INTO {$tabela} (`" . implode('`, `', $cols) . '`) VALUES (' . implode(', ', array_fill(0, count($cols), '?')) . ')',
            array_values($l)
        );
    }
}

/** Linha sintética (em memória) para enf_derivar/enf_status. */
function enf_linha(string $data, int $protese, array $mais = []): array
{
    return enf_fix_cirurgia(900, $data, $protese, $protese ? 90 : 30, $mais);
}

return [
    'descricao' => 'Busca Fonada da CCIH: enf_add_dias, enf_status, enf_derivar, enf_contar e enf_indicadores '
        . '(fixture enf_base no banco; o alerta exaustivo está no golden enf_alerta).',
    'banco' => true,

    'preparar' => function (): void {
        require_once C\raiz_app() . '/modules/enfermagem/lib.php';
        $f = enf_fixture_base();
        enf_inserir('enf_cirurgias', $f['enf_cirurgias']);
        enf_inserir('enf_tentativas', $f['enf_tentativas']);
    },

    'fixtures' => fn (): array => ['enf_base' => enf_fixture_base()],

    'casos' => function (string $hoje): iterable {
        $dia = C\hoje_data($hoje);
        $rel = fn (string $mod): string => C\data_rel($hoje, $mod);

        // ── enf_add_dias ─────────────────────────────────────────────────────
        foreach ([30, 60, 90, 0, -1] as $dias) {
            foreach (['2027-01-31', '2027-02-28', '2027-12-31', '2028-02-29', '2027-11-30', '', 'abc', '2027-02-30'] as $data) {
                yield [
                    'id' => "enf_add_dias/{$dias}/" . ($data === '' ? '(vazia)' : $data),
                    'entrada' => ['funcao' => 'enf_add_dias', 'data' => $data, 'dias' => $dias],
                    'executar' => fn () => enf_add_dias($data, $dias),
                ];
            }
        }

        // ── enf_status: tentativas e a borda dos 30 dias ────────────────────
        $tent = fn (string $fase, int|string $ok, ?string $semFase = null) => $semFase === null
            ? ['fase' => $fase, 'sucesso' => $ok, 'data' => '2027-01-10', 'resultado' => 'x']
            : ['sucesso' => $ok, 'data' => '2027-01-10', 'resultado' => 'x'];
        $statusFixos = [
            'contato_registrado' => [['data_cirurgia' => '2027-01-01', 'contato_data' => '2027-01-20'], []],
            'contato_vazio_e_sem_tentativa' => [['data_cirurgia' => '2026-06-01', 'contato_data' => ''], []],
            'sucesso_d30' => [['data_cirurgia' => '2026-06-01', 'contato_data' => null], [$tent('d30', 0), $tent('d30', 1)]],
            'sucesso_como_texto' => [['data_cirurgia' => '2026-06-01', 'contato_data' => null], [$tent('d30', '1')]],
            'tres_falhas' => [['data_cirurgia' => '2026-06-01', 'contato_data' => null], [$tent('d30', 0), $tent('d30', 0), $tent('d30', 0)]],
            'duas_falhas' => [['data_cirurgia' => '2026-06-01', 'contato_data' => null], [$tent('d30', 0), $tent('d30', 0)]],
            'falha_sem_fase_conta_como_d30' => [['data_cirurgia' => '2026-06-01', 'contato_data' => null], [$tent('', 0, 'sem')]],
            'tres_falhas_sem_fase' => [['data_cirurgia' => '2026-06-01', 'contato_data' => null],
                [$tent('', 0, 'sem'), $tent('', 0, 'sem'), $tent('', 0, 'sem')]],
            'so_tentativas_d60_d90' => [['data_cirurgia' => '2026-06-01', 'contato_data' => null], [$tent('d60', 1), $tent('d90', 0)]],
            'data_invalida' => [['data_cirurgia' => '', 'contato_data' => null], []],
            'data_texto' => [['data_cirurgia' => 'abc', 'contato_data' => null], []],
            'data_futura_distante' => [['data_cirurgia' => '2099-01-01', 'contato_data' => null], []],
        ];
        foreach ($statusFixos as $rot => [$c, $ts]) {
            yield [
                'id' => "enf_status/{$rot}",
                'entrada' => ['funcao' => 'enf_status', 'cirurgia' => $c, 'tentativas' => $ts],
                'executar' => fn () => enf_status($c, $ts),
            ];
        }
        foreach ([29, 30, 31] as $d) {
            $c = ['data_cirurgia' => $rel("-{$d} days"), 'contato_data' => null];
            yield [
                'id' => "enf_status/cirurgia_ha_{$d}_dias@{$dia}",
                'entrada' => ['funcao' => 'enf_status', 'cirurgia' => $c, 'tentativas' => []],
                'executar' => fn () => enf_status($c, []),
            ];
        }

        // ── enf_derivar com linha em memória: as bordas de 30/60/90 dias ────
        foreach ([0, 1] as $protese) {
            foreach ([29, 30, 31, 59, 60, 61, 89, 90, 91] as $d) {
                $c = enf_linha($rel("-{$d} days"), $protese);
                yield [
                    'id' => "enf_derivar/memoria/protese_{$protese}/ha_{$d}_dias@{$dia}",
                    'entrada' => ['funcao' => 'enf_derivar', 'cirurgia' => $c, 'tentativas' => []],
                    'executar' => fn () => enf_derivar($c, []),
                ];
            }
        }
        $memoriaFixas = [
            'retornos_60_90_realizados' => enf_linha('2026-06-01', 1, ['contato60_data' => '2026-08-01', 'contato90_data' => '2026-09-01']),
            'retorno_60_texto_vazio' => enf_linha('2026-06-01', 1, ['contato60_data' => '']),
            'sem_protese_com_retornos' => enf_linha('2026-06-01', 0, ['contato60_data' => '2026-08-01']),
            'protese_como_texto' => enf_linha('2026-06-01', 0, ['protese' => '1']),
            'prazo_texto' => enf_linha('2026-06-01', 0, ['prazo_dias' => '45']),
            'data_invalida' => enf_linha('', 1),
            'data_31_01_mais_30' => enf_linha('2027-01-31', 1),
            'data_29_02_mais_90' => enf_linha('2028-02-29', 1),
            'questionario_completo_vermelho' => enf_linha('2026-06-01', 0, enf_fix_questionario('2026-07-01', ['secrecao' => 'pus'])),
        ];
        foreach ($memoriaFixas as $rot => $c) {
            yield [
                'id' => "enf_derivar/memoria/{$rot}",
                'entrada' => ['funcao' => 'enf_derivar', 'cirurgia' => $c, 'tentativas' => []],
                'executar' => fn () => enf_derivar($c, []),
            ];
        }

        // ── enf_derivar com as linhas da fixture (como as telas de lista) ───
        $ids = array_column(enf_fixture_base()['enf_cirurgias'], 'id');
        foreach ($ids as $id) {
            yield [
                'id' => "enf_derivar/fixture/cirurgia_{$id}",
                'entrada' => ['funcao' => 'enf_derivar', 'fixture' => 'enf_base', 'cirurgia_id' => $id,
                    'tentativas' => 'enf_tentativas_mapa (lidas do banco em bloco)'],
                'executar' => function () use ($id) {
                    $c = Core\DB::queryOne('SELECT * FROM enf_cirurgias WHERE id = ?', [$id]);
                    return enf_derivar($c, enf_tentativas_mapa([$id])[$id] ?? []);
                },
            ];
        }
        // Sem tentativas passadas: a própria função consulta o banco.
        foreach ([2, 4, 6] as $id) {
            yield [
                'id' => "enf_derivar/fixture_tentativas_nulas/cirurgia_{$id}",
                'entrada' => ['funcao' => 'enf_derivar', 'fixture' => 'enf_base', 'cirurgia_id' => $id, 'tentativas' => null],
                'executar' => function () use ($id) {
                    return enf_derivar(Core\DB::queryOne('SELECT * FROM enf_cirurgias WHERE id = ?', [$id]));
                },
            ];
        }

        // ── enf_contar ───────────────────────────────────────────────────────
        $conjuntos = [
            'todas' => $ids,
            'nenhuma' => [],
            'com_protese' => [2, 5, 8, 9, 11, 13, 15, 18, 19],
            'sem_protese' => [1, 3, 4, 6, 7, 10, 12, 14, 16, 17, 20],
            'iscs' => [2, 9, 15, 20],
            'so_aguardando_ou_ligar' => [6, 7, 11, 12],
        ];
        foreach ($conjuntos as $rot => $lista) {
            yield [
                'id' => "enf_contar/{$rot}",
                'entrada' => ['funcao' => 'enf_contar', 'fixture' => 'enf_base', 'cirurgia_ids' => $lista],
                'executar' => function () use ($lista) {
                    $rows = $lista === [] ? [] : Core\DB::query(
                        'SELECT * FROM enf_cirurgias WHERE id IN (' . implode(',', array_fill(0, count($lista), '?')) . ') ORDER BY id',
                        $lista
                    );
                    return enf_contar($rows);
                },
            ];
        }

        // enf_contar com linhas EM MEMÓRIA (ids sem tentativas no banco): os
        // ramos que a fixture não alcança — relato de reinternação, sinais do
        // retorno de 90 dias, prótese ainda "aguardando" o retorno, sinais
        // informados SEM data de contato (o alerta conta, os relatos não),
        // classificação fora da lista e "notificado" sem ISC. Datas em 2099
        // para nada depender de "hoje".
        $q = 'enf_fix_questionario';
        $memoriaContar = [
            'reinternacao_com_contato' => [enf_fix_cirurgia(951, '2026-06-01', 0, 30, $q('2026-07-01', ['retorno_medico' => 'reinternacao', 'febre' => 1]))],
            'sinais_sem_data_de_contato' => [enf_fix_cirurgia(952, '2026-06-01', 0, 30, ['febre' => 1, 'secrecao' => 'pus', 'vermelhidao' => 1,
                'dor' => 1, 'ferida_abriu' => 1, 'antibiotico' => 1, 'retorno_medico' => 'reoperacao'])],
            'retorno_90_com_sinais' => [enf_fix_cirurgia(953, '2026-01-10', 1, 90, $q('2026-02-10') + [
                'contato60_data' => '2026-03-11', 'contato60_sinais' => 0, 'contato90_data' => '2026-04-10', 'contato90_sinais' => 1])],
            'protese_aguardando_retornos' => [enf_fix_cirurgia(954, '2099-01-01', 1, 90)],
            'sinais_60_90_sem_protese_nao_contam' => [enf_fix_cirurgia(955, '2026-01-10', 0, 30, ['contato60_sinais' => 1, 'contato90_sinais' => 1])],
            'classificacao_fora_da_lista_e_notificado' => [enf_fix_cirurgia(956, '2026-06-01', 0, 30, ['classificacao' => 'xyz', 'notificado' => 'sim']),
                enf_fix_cirurgia(957, '2026-06-01', 1, 90, ['classificacao' => 'isc_profunda', 'notificado' => 'na'])],
            'alerta_amarelo_unico_sinal' => [enf_fix_cirurgia(958, '2026-06-01', 0, 30, $q('2026-07-01', ['secrecao' => 'clara']))],
            'protese_texto_e_sinais_texto' => [enf_fix_cirurgia(959, '2026-01-10', 0, 30, ['protese' => '1', 'contato60_sinais' => '1',
                'contato90_sinais' => '1'])],
        ];
        foreach ($memoriaContar as $rot => $rows) {
            yield [
                'id' => "enf_contar/memoria/{$rot}",
                'entrada' => ['funcao' => 'enf_contar', 'linhas' => $rows,
                    'nota' => 'linhas em memória; os ids não têm tentativas em enf_tentativas'],
                'executar' => fn () => enf_contar($rows),
            ];
        }

        // ── enf_indicadores ─────────────────────────────────────────────────
        $meses = [[11, 2026], [12, 2026], [1, 2027], [2, 2027], [4, 2027], [6, 2027], [8, 2027], [12, 2027],
                  [1, 2028], [2, 2028], [2, 2100], [0, 2027], [13, 2027]];
        foreach ($meses as [$mes, $ano]) {
            yield [
                'id' => sprintf('enf_indicadores/%04d-%02d', $ano, $mes),
                'entrada' => ['funcao' => 'enf_indicadores', 'fixture' => 'enf_base', 'mes' => $mes, 'ano' => $ano],
                'executar' => fn () => enf_indicadores($mes, $ano),
            ];
        }
    },
];
