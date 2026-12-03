<?php
/**
 * Alvo: enf_alerta($c) de modules/enfermagem/lib.php — EXAUSTIVO.
 *
 * O alerta (vermelho / amarelo / verde / vazio) é a triagem que manda a
 * enfermagem avisar a CCIH. Por ser regra clínica de dado de saúde, aqui não
 * vale amostra: entram TODAS as combinações dos oito campos que a função lê,
 * com NULL incluído, nos valores que o banco aceita (ENUM e TINYINT(1)
 * NULL de enf_cirurgias):
 *
 *   contato_data   NULL | '' | '2027-01-15'                      (3)
 *   febre          NULL | 0 | 1                                  (3)
 *   vermelhidao    NULL | 0 | 1                                  (3)
 *   dor            NULL | 0 | 1                                  (3)
 *   secrecao       NULL | 'nao' | 'clara' | 'pus'                (4)
 *   ferida_abriu   NULL | 0 | 1                                  (3)
 *   antibiotico    NULL | 0 | 1                                  (3)
 *   retorno_medico NULL | 'nao' | 'rotina' | 'extra' | 'reinternacao' | 'reoperacao'  (6)
 *
 *   3 × 3 × 3 × 3 × 4 × 3 × 3 × 6 = 17.496 combinações.
 *
 * O '' em contato_data não é valor de coluna DATE, mas é o que um formulário
 * manda; a função trata com empty(), e o porte precisa tratar igual.
 *
 * Id de cada combinação: "combinacao/" + um código por campo, na ordem
 * acima, separado por '-': N = NULL, V = '' (vazio), D = data; 0/1 nos
 * sim/não; secreção n/c/p; retorno n/r/e/i/o (nao, rotina, extra,
 * reinternacao, reoperacao). Ex.: combinacao/D-1-0-N-p-0-1-e.
 *
 * Além do produto, alguns casos fora do domínio do banco (texto '1', valor
 * 2, chave ausente) registram as coerções que a função faz.
 */

declare(strict_types=1);

use Carac as C;

const ENF_ALERTA_DOMINIOS = [
    'contato_data'   => [null, '', '2027-01-15'],
    'febre'          => [null, 0, 1],
    'vermelhidao'    => [null, 0, 1],
    'dor'            => [null, 0, 1],
    'secrecao'       => [null, 'nao', 'clara', 'pus'],
    'ferida_abriu'   => [null, 0, 1],
    'antibiotico'    => [null, 0, 1],
    'retorno_medico' => [null, 'nao', 'rotina', 'extra', 'reinternacao', 'reoperacao'],
];

function enf_alerta_codigo(string $campo, mixed $v): string
{
    if ($v === null) {
        return 'N';
    }
    return match ($campo) {
        'contato_data'   => $v === '' ? 'V' : 'D',
        'secrecao'       => ['nao' => 'n', 'clara' => 'c', 'pus' => 'p'][$v],
        'retorno_medico' => ['nao' => 'n', 'rotina' => 'r', 'extra' => 'e', 'reinternacao' => 'i', 'reoperacao' => 'o'][$v],
        default          => (string) $v,
    };
}

return [
    'descricao' => 'Alerta da Busca Fonada da CCIH (enf_alerta): produto cartesiano completo dos 8 campos lidos, '
        . 'com NULL — 17.496 combinações — mais casos fora do domínio do banco.',
    'banco' => false,
    // Uma combinação por linha: o diff de uma regra que mudou aponta a linha.
    'largura' => 320,

    'preparar' => function (): void {
        require_once C\raiz_app() . '/modules/enfermagem/lib.php';
    },

    'meta' => function (): array {
        $tamanhos = array_map('count', ENF_ALERTA_DOMINIOS);
        return [
            'dominios' => ENF_ALERTA_DOMINIOS,
            'total_combinacoes' => (int) array_product($tamanhos),
            'conta' => implode(' × ', $tamanhos) . ' = ' . array_product($tamanhos),
        ];
    },

    'casos' => function (string $hoje): iterable {
        $total = 0;
        foreach (C\produto(ENF_ALERTA_DOMINIOS) as $c) {
            $cod = [];
            foreach ($c as $campo => $v) {
                $cod[] = enf_alerta_codigo($campo, $v);
            }
            $total++;
            yield [
                'id' => 'combinacao/' . implode('-', $cod),
                'entrada' => $c,
                'executar' => fn () => enf_alerta($c),
            ];
        }
        if ($total !== 17496) {
            throw new RuntimeException("produto cartesiano gerou {$total} combinações, esperado 17496");
        }

        // Fora do domínio do banco: coerções.
        $base = array_fill_keys(array_keys(ENF_ALERTA_DOMINIOS), null);
        $extras = [
            'febre_texto_1' => ['febre' => '1'],
            'febre_texto_0' => ['febre' => '0'],
            'febre_2' => ['febre' => 2],
            'febre_verdadeiro' => ['febre' => true],
            'ferida_texto_1' => ['ferida_abriu' => '1'],
            'secrecao_maiuscula_pus' => ['secrecao' => 'PUS'],
            'secrecao_vazia' => ['secrecao' => ''],
            'retorno_vazio' => ['retorno_medico' => ''],
            'retorno_maiusculo' => ['retorno_medico' => 'REINTERNACAO'],
            'contato_texto_zero' => ['contato_data' => '0'],
            'contato_data_zero' => ['contato_data' => '0000-00-00'],
            'tudo_zero_sem_contato' => ['febre' => 0, 'vermelhidao' => 0, 'dor' => 0, 'ferida_abriu' => 0, 'antibiotico' => 0],
            'so_vermelhidao_sem_contato' => ['vermelhidao' => 1],
            'so_dor_e_antibiotico_sem_contato' => ['dor' => 1, 'antibiotico' => 1],
        ];
        foreach ($extras as $rot => $mudanca) {
            $c = array_merge($base, $mudanca);
            yield ['id' => "fora_do_dominio/{$rot}", 'entrada' => $c, 'executar' => fn () => enf_alerta($c)];
        }
        // Chaves ausentes (linha parcial): os quatro campos lidos sem ?? geram aviso.
        $parciais = [
            'vazio' => [],
            'so_contato' => ['contato_data' => '2027-01-15'],
            'so_febre_1' => ['febre' => 1],
            'contato_e_pus' => ['contato_data' => '2027-01-15', 'secrecao' => 'pus'],
        ];
        foreach ($parciais as $rot => $c) {
            yield ['id' => "chaves_ausentes/{$rot}", 'entrada' => $c, 'executar' => fn () => enf_alerta($c)];
        }
    },
];
