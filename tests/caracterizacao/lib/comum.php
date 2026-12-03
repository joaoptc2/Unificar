<?php
/**
 * Peças comuns ao gerador (processo pai) e ao executor de alvo (subprocesso).
 *
 * Mora aqui tudo o que decide a FORMA do golden: as datas de referência, a
 * normalização de valores que o JSON não representa e o codificador de JSON
 * estável. Se isto mudasse entre o gerar.php e o verificar.php, os dois
 * discordariam sobre o mesmo comportamento — por isso é um arquivo só.
 */

declare(strict_types=1);

namespace Carac;

/** Fuso que o app fixa (config app.timezone). "Hoje" é sempre lido nele. */
const FUSO_APP = 'America/Sao_Paulo';

/**
 * Datas de referência ("hoje") em que todo alvo é executado.
 *
 * Cada uma existe por um motivo — são os dias em que conta de data costuma
 * quebrar:
 *   31/01  fim de mês de 31 dias (o "+1 mês" estoura para março);
 *   28/02  último dia de fevereiro em ano comum;
 *   30/04  fim de mês de 30 dias;
 *   31/12 às 23h30  véspera da virada — em UTC já é 01/01 do ano seguinte, o
 *          que denuncia qualquer conta feita no fuso errado;
 *   01/01 às 00h30  logo depois da virada;
 *   29/02/2028  dia bissexto.
 * O horário é o de Brasília (FUSO_APP), e não o do sistema: o golden não pode
 * depender do fuso da máquina que o gerou.
 */
const DATAS_REFERENCIA = [
    '2027-01-31T10:00:00',
    '2027-02-28T10:00:00',
    '2027-04-30T10:00:00',
    '2027-12-31T23:30:00',
    '2028-01-01T00:30:00',
    '2028-02-29T10:00:00',
];

/** Largura de linha padrão do JSON estável (o alvo pode pedir outra). */
const LARGURA_PADRAO = 120;

function raiz_app(): string
{
    return dirname(__DIR__, 3);
}

function raiz_carac(): string
{
    return dirname(__DIR__);
}

/** Instante (epoch) de uma data de referência, lida no fuso do app. */
function epoch_de(string $hoje): int
{
    return (new \DateTimeImmutable($hoje, new \DateTimeZone(FUSO_APP)))->getTimestamp();
}

/** "2027-01-31T10:00:00" → "2027-01-31T10:00:00-03:00" (como vai para o golden). */
function hoje_iso(string $hoje): string
{
    return (new \DateTimeImmutable($hoje, new \DateTimeZone(FUSO_APP)))->format('Y-m-d\TH:i:sP');
}

/** Só a data ("Y-m-d") de uma data de referência — o sufixo dos ids. */
function hoje_data(string $hoje): string
{
    return substr($hoje, 0, 10);
}

/**
 * Onde está a libfaketime. Procura nos lugares que os pacotes do Debian/
 * Ubuntu (e o make install de quem compila) usam; CARAC_LIBFAKETIME vence.
 */
function localizar_libfaketime(): ?string
{
    $env = getenv('CARAC_LIBFAKETIME');
    if ($env !== false && $env !== '') {
        return is_file($env) ? $env : null;
    }
    $padroes = [
        '/usr/lib/*-linux-gnu/faketime/libfaketime.so.1',
        '/usr/lib/faketime/libfaketime.so.1',
        '/usr/lib64/faketime/libfaketime.so.1',
        '/usr/local/lib/faketime/libfaketime.so.1',
    ];
    foreach ($padroes as $p) {
        foreach (glob($p) ?: [] as $arq) {
            if (is_file($arq)) {
                return $arq;
            }
        }
    }
    return null;
}

/**
 * Deixa um valor representável em JSON SEM perder informação, e com ordem
 * de chaves estável.
 *
 *  - float NAN/INF/-INF → {"$nao_finito": "NAN"|"INF"|"-INF"} (o JSON não
 *    tem esses números; o json_encode do PHP simplesmente falha);
 *  - string que não é UTF-8 válido → {"$bytes_base64": "..."} (acontece, por
 *    exemplo, na mensagem de erro que cita um byte de um caractere acentuado);
 *  - array associativo → chaves em ordem crescente (strcmp). A ordem das
 *    chaves de um objeto NÃO é parte do contrato; listas mantêm a ordem;
 *  - qualquer outra coisa que não seja escalar/array é recusada: um golden
 *    que grava "Object" no lugar de um valor não prova nada.
 */
function normalizar(mixed $v): mixed
{
    if (is_float($v)) {
        if (is_nan($v)) {
            return ['$nao_finito' => 'NAN'];
        }
        if (is_infinite($v)) {
            return ['$nao_finito' => $v > 0 ? 'INF' : '-INF'];
        }
        return $v;
    }
    if (is_string($v)) {
        return mb_check_encoding($v, 'UTF-8') ? $v : ['$bytes_base64' => base64_encode($v)];
    }
    if ($v === null || is_bool($v) || is_int($v)) {
        return $v;
    }
    if (is_array($v)) {
        if (array_is_list($v)) {
            return array_map(__NAMESPACE__ . '\normalizar', $v);
        }
        $out = [];
        foreach ($v as $k => $x) {
            $out[(string) $k] = normalizar($x);
        }
        uksort($out, 'strcmp');
        return $out;
    }
    throw new \RuntimeException('tipo não suportado no golden: ' . get_debug_type($v));
}

function json_escalar(mixed $v): string
{
    return json_encode(
        $v,
        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR
    );
}

/** Versão em uma linha, com espaço depois de ':' e ',' para ler bem. */
function json_inline(mixed $v): string
{
    if (!is_array($v)) {
        return json_escalar($v);
    }
    if ($v === []) {
        return '[]';
    }
    if (array_is_list($v)) {
        return '[' . implode(', ', array_map(__NAMESPACE__ . '\json_inline', $v)) . ']';
    }
    $p = [];
    foreach ($v as $k => $x) {
        $p[] = json_escalar((string) $k) . ': ' . json_inline($x);
    }
    return '{' . implode(', ', $p) . '}';
}

/**
 * JSON indentado e determinístico. Um nó que cabe na largura vai inteiro
 * numa linha; o que não cabe abre uma linha por elemento. Assim um diff do
 * golden mostra o caso que mudou, e não uma parede de colchetes.
 *
 * Espera um valor já normalizado (chaves ordenadas, sem NAN). Indentação
 * de 2 espaços.
 */
function json_estavel(mixed $v, int $largura = LARGURA_PADRAO, int $nivel = 0, int $prefixo = 0): string
{
    if (!is_array($v) || $v === []) {
        return json_inline($v);
    }
    // Cada elemento ocupa pelo menos 3 caracteres ("1, "): uma lista longa
    // nunca cabe numa linha, e montar a versão inline dela à toa custaria
    // copiar megabytes a cada nível (o golden exaustivo do enf_alerta).
    if (count($v) * 3 <= $largura) {
        $inline = json_inline($v);
        if (strlen($inline) + 2 * $nivel + $prefixo <= $largura) {
            return $inline;
        }
    }
    $lista = array_is_list($v);
    $pad = str_repeat('  ', $nivel + 1);
    $partes = [];
    foreach ($v as $k => $x) {
        $chave = $lista ? '' : json_escalar((string) $k) . ': ';
        $partes[] = $pad . $chave . json_estavel($x, $largura, $nivel + 1, strlen($chave));
    }
    return ($lista ? '[' : '{') . "\n" . implode(",\n", $partes) . "\n"
        . str_repeat('  ', $nivel) . ($lista ? ']' : '}');
}

/** Nomes dos níveis de erro, para os avisos registrados no golden. */
function nome_erro(int $tipo): string
{
    return match ($tipo) {
        E_WARNING         => 'Warning',
        E_NOTICE          => 'Notice',
        E_USER_ERROR      => 'User Error',
        E_USER_WARNING    => 'User Warning',
        E_USER_NOTICE     => 'User Notice',
        E_RECOVERABLE_ERROR => 'Recoverable Error',
        default           => 'Erro ' . $tipo,
    };
}

/**
 * Tira de uma mensagem o que é da máquina e não do comportamento: o caminho
 * absoluto da instalação e o "called in X on line N" dos TypeError. Sem isso
 * o golden mudaria ao mover a pasta ou ao inserir uma linha no executor.
 */
function limpar_mensagem(string $msg): string
{
    $msg = preg_replace('/, called in .+ on line \d+/', '', $msg) ?? $msg;
    $raiz = raiz_app();
    $real = realpath($raiz) ?: $raiz;
    return str_replace([$real, $raiz], '<raiz>', $msg);
}
