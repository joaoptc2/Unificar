<?php
/**
 * Ajudantes usados pelos arquivos de alvo (alvos/*.php) dentro do
 * subprocesso: captura de saída/avisos/exceções e conta de datas relativas
 * para montar as ENTRADAS dos casos.
 */

declare(strict_types=1);

namespace Carac;

/**
 * Roda uma chamada do legado e devolve TUDO o que ela produziu:
 *   {"retorno": ...}                      quando volta normalmente;
 *   {"excecao": {"classe", "mensagem"}}   quando lança;
 *   + "avisos": [...]       warnings/notices emitidos (sem E_DEPRECATED:
 *                            depreciação muda de uma versão do PHP para a
 *                            outra sem o comportamento mudar);
 *   + "saida_padrao": "..." o que a função imprimiu, se imprimiu.
 *
 * O tratador devolve true, o que deixa a execução seguir exatamente como o
 * PHP seguiria depois de um warning — só que agora o warning fica gravado.
 */
function executar_capturando(callable $fn): array
{
    $avisos = [];
    set_error_handler(static function (int $tipo, string $msg) use (&$avisos): bool {
        if (($tipo & (E_DEPRECATED | E_USER_DEPRECATED)) !== 0) {
            return true;
        }
        $avisos[] = nome_erro($tipo) . ': ' . limpar_mensagem($msg);
        return true;
    });
    ob_start();
    try {
        $saida = ['retorno' => $fn()];
    } catch (\Throwable $e) {
        $saida = ['excecao' => ['classe' => get_class($e), 'mensagem' => limpar_mensagem($e->getMessage())]];
    } finally {
        $impresso = (string) ob_get_clean();
        restore_error_handler();
    }
    if ($impresso !== '') {
        $saida['saida_padrao'] = $impresso;
    }
    if ($avisos !== []) {
        $saida['avisos'] = $avisos;
    }
    return $saida;
}

/**
 * Data relativa a "hoje" para montar a ENTRADA de um caso ("Y-m-d").
 *
 * A conta é do gerador, não do código sob teste: DateTimeImmutable::modify
 * ao meio-dia em UTC (meio-dia para nenhuma virada de fuso mexer no dia).
 * O "-12 months" de 29/02 cai em 01/03 — tudo bem: o que vai para o golden
 * é a data concreta resultante, e o id do caso diz a conta que a gerou.
 */
function data_rel(string $hoje, string $modificador): string
{
    $base = new \DateTimeImmutable(substr($hoje, 0, 10) . ' 12:00:00', new \DateTimeZone('UTC'));
    return $base->modify($modificador)->format('Y-m-d');
}

/** Data de hoje ("Y-m-d") da referência. */
function hoje_ymd(string $hoje): string
{
    return substr($hoje, 0, 10);
}

/**
 * Produto cartesiano de domínios: ['a' => [1, 2], 'b' => [x]] → lista de
 * ['a' => 1, 'b' => x], ... na ordem em que os domínios foram declarados
 * (o primeiro campo varia mais devagar).
 *
 * @param array<string, list<mixed>> $dominios
 * @return \Generator<int, array<string, mixed>>
 */
function produto(array $dominios): \Generator
{
    if ($dominios === []) {
        yield [];
        return;
    }
    $campo = array_key_first($dominios);
    $valores = $dominios[$campo];
    unset($dominios[$campo]);
    foreach ($valores as $v) {
        foreach (produto($dominios) as $resto) {
            yield [$campo => $v] + $resto;
        }
    }
}

/** Ordena uma lista de chaves de permissão (o conjunto não tem ordem no contrato). */
function chaves_ordenadas(array $set): array
{
    $k = array_map('strval', array_keys($set));
    sort($k, SORT_STRING);
    return $k;
}
