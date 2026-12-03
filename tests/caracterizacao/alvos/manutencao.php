<?php
/**
 * Alvo: calcNextDate($currentDate, $frequency) de modules/manutencao/config.php
 *
 * É a conta da PRÓXIMA DATA de um plano de manutenção preventiva (tela de
 * planos ao executar, e o cron ao gerar a OS). Usa new DateTime($currentDate)
 * no fuso do app e DateTime::modify com o intervalo da frequência. Não lê o
 * relógio — EXCETO quando a data vem vazia ou relativa ("", "now", "today"),
 * porque aí o DateTime parte de agora. O golden mostra isso: só esses casos
 * saem com "hoje".
 *
 * Carregamento: o config.php declara funções globais (redirect, url,
 * paginate, flash...) e constantes, e puxa as bibliotecas do módulo. Aqui ele
 * é incluído INTEIRO, num subprocesso só dele, que é o que o legado faz. Se
 * a inclusão falhar, a função é extraída do arquivo com o tokenizer
 * (lib/extrair_funcao.php) — sem cópia à mão. O modo usado vai para o "meta"
 * do golden; CARAC_MANUTENCAO_MODO=tokenizer força a extração (serve para
 * provar que os dois modos dão o mesmo resultado).
 */

declare(strict_types=1);

use Carac as C;

$GLOBALS['carac_manutencao_carregamento'] = null;

return [
    'descricao' => 'Próxima data de plano de manutenção preventiva: calcNextDate(data, frequência) — todas as '
        . 'frequências do ENUM, valores fora dele, e datas de referência difíceis.',
    'banco' => false,

    'preparar' => function (): void {
        $arquivo = C\raiz_app() . '/modules/manutencao/config.php';
        if (getenv('CARAC_MANUTENCAO_MODO') !== 'tokenizer') {
            try {
                require_once $arquivo;
                $GLOBALS['carac_manutencao_carregamento'] = 'include';
                return;
            } catch (\Throwable $e) {
                fwrite(STDERR, 'include do config.php da manutenção falhou (' . $e->getMessage()
                    . "); extraindo calcNextDate com o tokenizer.\n");
            }
        }
        require_once C\raiz_carac() . '/lib/extrair_funcao.php';
        C\carregar_funcao_extraida($arquivo, 'calcNextDate');
        $GLOBALS['carac_manutencao_carregamento'] = 'tokenizer';
    },

    'meta' => fn (): array => [
        'carregamento' => $GLOBALS['carac_manutencao_carregamento'],
        'frequencias_do_enum' => ['daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'semiannual', 'annual'],
        'nota' => 'Frequência fora do mapa cai em "+1 month". "on_demand" é do ENUM da limpeza (man_cleaning_plans), '
            . 'que não chama calcNextDate; entra aqui só para registrar o que aconteceria.',
    ],

    'casos' => function (string $hoje): iterable {
        $frequencias = [
            'daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'semiannual', 'annual',
            // Fora do mapa:
            '(vazia)' => '', 'on_demand', 'MONTHLY', 'mensal', 'yearly', 'espaco_antes' => ' monthly',
        ];
        $datas = [
            // fins de mês e o estouro do "+N months"
            '2027-01-28', '2027-01-29', '2027-01-30', '2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30',
            '2027-05-31', '2027-06-30', '2027-08-31', '2027-09-30', '2027-10-31', '2027-11-30', '2027-12-31',
            '2028-01-30', '2028-01-31', '2028-02-28', '2028-02-29', '2028-08-31', '2028-12-31', '2024-02-29',
            '2026-12-31',
            // horário de verão (antigo, em SP): meia-noite que não existiu e
            // hora repetida — o DateTime ajusta a hora, e a data?
            '2017-10-15', '2018-11-03', '2018-11-04', '2018-02-17', '2019-02-16',
            // com hora / fuso explícito
            'hora_fim_do_dia' => '2027-01-31 23:59:59',
            'meia_noite' => '2027-03-31 00:00:00',
            'utc_z' => '2027-01-31T10:00:00Z',
            'utc_z_fim_do_dia' => '2027-01-31T23:30:00Z',
            'offset_brasilia' => '2027-01-31T23:30:00-03:00',
            // formatos que o DateTime aceita (ou não) — o porte tem de recusar/aceitar igual
            'barra_dia_mes' => '31/01/2027',
            'barra_ambigua' => '01/02/2027',
            'barra_iso' => '2027/01/31',
            'compacta' => '20270131',
            'traco_dia_mes' => '31-01-2027',
            'sem_zero' => '2027-1-5',
            'espacos' => ' 2027-01-31 ',
            '30_de_fevereiro' => '2027-02-30',
            'mes_13' => '2027-13-01',
            'dia_32' => '2027-01-32',
            'data_zero' => '0000-00-00',
            'texto' => 'abc',
            // relativas: partem do relógio
            '(vazia)' => '',
            'now' => 'now',
            'today' => 'today',
            'tomorrow' => 'tomorrow',
            'ultimo_dia_do_mes' => 'last day of this month',
            'mais_um_mes' => '+1 month',
        ];
        foreach ($frequencias as $rotF => $freq) {
            $rotF = is_int($rotF) ? $freq : $rotF;
            foreach ($datas as $rotD => $data) {
                $rotD = is_int($rotD) ? $data : $rotD;
                yield [
                    'id' => "calcNextDate/{$rotF}/{$rotD}",
                    'entrada' => ['data' => $data, 'frequencia' => $freq],
                    'executar' => fn () => calcNextDate($data, $freq),
                ];
            }
        }
    },
];
