<?php

declare(strict_types=1);

namespace Core;

use DateTimeImmutable;
use DateTimeZone;

/**
 * Contas com MESES DE CALENDÁRIO — a regra aprovada pelo dono nos itens D1 e
 * D2 de docs/analise-comportamentos-legado.md, num lugar só.
 *
 * Por que existe
 * --------------
 * O "+N months" do strtotime/DateTime não soma meses de calendário: ele soma
 * ao número do mês e deixa o dia transbordar. 31/08 + 6 meses vira 31/02, que
 * o PHP "corrige" para 02 ou 03/03; 29/02/2028 - 1 ano vira 01/03/2027. Dois
 * sintomas, a mesma causa:
 *
 *   • uma data futura (próxima revisão, validade) sai alguns dias DEPOIS do
 *     que a regra manda;
 *   • uma série de meses contada a partir de hoje ("os últimos 6 meses") nos
 *     dias 29, 30 e 31 repete um mês e pula outro.
 *
 * A regra
 * -------
 *   • somarMeses(): soma meses de calendário e, se o dia não existe no mês de
 *     destino, fica no ÚLTIMO dia dele (31/08 + 6 = 28/02, ou 29/02 em ano
 *     bissexto; 29/02/2028 - 12 = 28/02/2027). É a mesma conta do
 *     DATE_ADD(..., INTERVAL N MONTH) do MariaDB.
 *   • meses(): séries de meses partem SEMPRE do dia 1 do mês de referência,
 *     então nenhum mês se repete nem some.
 *
 * Vaccine::addMonths (RH, D2) e calcNextDate (manutenção, D1) delegam a
 * somarMeses() — a saída deles não mudou (golden de caracterização).
 */
final class Datas
{
    /**
     * 'AAAA-MM-DD' de calendário real (ano a partir de 1) como data à meia-noite
     * em UTC; qualquer outra coisa (vazio, 2027-02-30, 2027-2-1, com hora) → null.
     */
    public static function dia(string $data): ?DateTimeImmutable
    {
        $d = DateTimeImmutable::createFromFormat('!Y-m-d', $data, new DateTimeZone('UTC'));
        return ($d !== false && $d->format('Y-m-d') === $data && (int) $d->format('Y') >= 1) ? $d : null;
    }

    /**
     * Soma (ou subtrai, com $meses negativo) meses de calendário a uma data
     * 'AAAA-MM-DD'. Dia que não existe no mês de destino fica no último dia
     * dele. Data inválida → null.
     */
    public static function somarMeses(string $data, int $meses): ?string
    {
        $d = self::dia($data);
        if ($d === null) {
            return null;
        }
        $alvo = $d->modify('first day of this month')->modify(sprintf('%+d months', $meses));
        $dia  = min((int) $d->format('j'), (int) $alvo->format('t'));
        return $alvo->setDate((int) $alvo->format('Y'), (int) $alvo->format('n'), $dia)->format('Y-m-d');
    }

    /**
     * Série de meses ('AAAA-MM') do deslocamento $de ao $ate, contados a
     * partir do mês de $hoje ('AAAA-MM-DD'; padrão: hoje no fuso do app),
     * sempre a partir do dia 1. meses(-5, 0) = os 5 meses anteriores e o
     * atual; meses(0, 5) = o atual e os 5 seguintes.
     *
     * @return list<string>
     */
    public static function meses(int $de, int $ate, ?string $hoje = null): array
    {
        $base = self::dia($hoje ?? date('Y-m-d')) ?? self::dia(date('Y-m-d'));
        $base = $base->modify('first day of this month');
        $out = [];
        for ($i = $de; $i <= $ate; $i++) {
            $out[] = $base->modify(sprintf('%+d months', $i))->format('Y-m');
        }
        return $out;
    }

    /**
     * Faixa de datas de uma série de meses (a de meses()), para a consulta
     * bater com os rótulos: [dia 1 do primeiro mês, dia 1 do mês seguinte ao
     * último) — use "coluna >= início AND coluna < fim", que vale para DATE e
     * DATETIME.
     *
     * @param list<string> $meses
     * @return array{0: string, 1: string}
     */
    public static function faixa(array $meses): array
    {
        $inicio = reset($meses) . '-01';
        $fim    = (string) self::somarMeses(end($meses) . '-01', 1);
        return [$inicio, $fim];
    }
}
