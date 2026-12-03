<?php
/**
 * Gerador dos goldens de caracterização.
 *
 * Congela o comportamento ATUAL das regras puras do PHP em JSON, para que o
 * porte em TypeScript seja comparado resultado por resultado. O golden não
 * diz o que é CERTO — diz o que o sistema FAZ hoje. Quando o porte divergir,
 * a pergunta é "o legado faz isso mesmo?", e a resposta está aqui.
 *
 * Uso:
 *   php tests/caracterizacao/gerar.php [--alvo=a,b] [--saida=DIR]
 *        [--banco=unificar_carac] [--sem-recriar]
 *
 *   --alvo        só estes alvos (nomes dos arquivos em alvos/, sem .php);
 *   --saida       pasta de destino (padrão: tests/caracterizacao/golden);
 *   --banco       banco de trabalho (padrão: unificar_carac, ou CARAC_BANCO);
 *   --sem-recriar não recria o banco antes (por padrão ele é recriado com
 *                 scripts/banco-local.php --recriar, para o golden nunca
 *                 depender do que sobrou de um ensaio anterior).
 *
 * Como cada alvo roda: um SUBPROCESSO por (alvo, data de referência), com a
 * libfaketime congelando o relógio do PHP naquela data e o banco congelado
 * por SET timestamp. Um caso cujo resultado é igual nas seis datas vira UM
 * caso sem "hoje"; um que muda com a data vira um caso por data, com "hoje"
 * e o sufixo @AAAA-MM-DD no id. Assim o próprio golden mostra quais regras
 * dependem do relógio — e prova que as outras não dependem.
 *
 * Requisitos: PHP CLI com pdo_mysql e mbstring, MariaDB/MySQL acessível
 * (DB_HOST/DB_PORT/DB_USER/DB_PASS, como no banco-local.php) e a libfaketime
 * (apt install faketime).
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("Este script é só para a linha de comando.\n");
}

require __DIR__ . '/lib/comum.php';

use function Carac\{epoch_de, hoje_data, hoje_iso, json_estavel, localizar_libfaketime, raiz_app, raiz_carac};
use const Carac\{DATAS_REFERENCIA, LARGURA_PADRAO};

// ---- Opções ---------------------------------------------------------------
$opt = ['alvo' => null, 'saida' => raiz_carac() . '/golden', 'banco' => getenv('CARAC_BANCO') ?: 'unificar_carac', 'recriar' => true];
foreach (array_slice($argv, 1) as $a) {
    if (str_starts_with($a, '--alvo=')) {
        $opt['alvo'] = array_values(array_filter(explode(',', substr($a, 7))));
    } elseif (str_starts_with($a, '--saida=')) {
        $opt['saida'] = rtrim(substr($a, 8), '/');
    } elseif (str_starts_with($a, '--banco=')) {
        $opt['banco'] = substr($a, 8);
    } elseif ($a === '--sem-recriar') {
        $opt['recriar'] = false;
    } else {
        fwrite(STDERR, "opção desconhecida: {$a}\n");
        exit(2);
    }
}
if (!preg_match('/^[A-Za-z0-9_]{1,64}$/', $opt['banco'])) {
    fwrite(STDERR, "nome de banco inválido: {$opt['banco']}\n");
    exit(2);
}

$disponiveis = array_map(fn ($f) => basename($f, '.php'), glob(raiz_carac() . '/alvos/*.php') ?: []);
sort($disponiveis, SORT_STRING);
$alvos = $opt['alvo'] ?? $disponiveis;
foreach ($alvos as $a) {
    if (!in_array($a, $disponiveis, true)) {
        fwrite(STDERR, "alvo inexistente: {$a} (há: " . implode(', ', $disponiveis) . ")\n");
        exit(2);
    }
}

$lib = localizar_libfaketime();
if ($lib === null) {
    fwrite(STDERR, "libfaketime não encontrada. Instale com: apt install faketime\n"
        . "(ou aponte o arquivo .so com CARAC_LIBFAKETIME). Sem ela o relógio não congela,\n"
        . "e um golden gerado com a data real valeria só por um dia.\n");
    exit(2);
}

if (!is_dir($opt['saida']) && !mkdir($opt['saida'], 0775, true)) {
    fwrite(STDERR, "não consegui criar {$opt['saida']}\n");
    exit(1);
}

/**
 * Roda um comando e devolve [código, stdout, stderr]. Saídas vão para
 * arquivos temporários, não para pipes: com dois pipes cheios ao mesmo
 * tempo o pai e o filho podem esperar um pelo outro para sempre.
 */
function rodar(array $cmd, array $env): array
{
    $out = tempnam(sys_get_temp_dir(), 'carac-out-');
    $err = tempnam(sys_get_temp_dir(), 'carac-err-');
    $proc = proc_open($cmd, [0 => ['file', '/dev/null', 'r'], 1 => ['file', $out, 'w'], 2 => ['file', $err, 'w']], $pipes, raiz_app(), $env);
    if (!is_resource($proc)) {
        return [127, '', 'proc_open falhou'];
    }
    $codigo = proc_close($proc);
    $r = [$codigo, (string) file_get_contents($out), (string) file_get_contents($err)];
    @unlink($out);
    @unlink($err);
    return $r;
}

// Ambiente herdado (PATH, TZ, DB_*...) — o TZ do sistema passa adiante de
// propósito: rodar com TZ=UTC tem de dar o mesmo golden.
$envBase = getenv();
unset($envBase['UNIFICAR_CONFIG'], $envBase['UNIFICAR_DB_NAME']);
// Nada da libfaketime de FORA pode chegar ao filho. Quem roda o gerador
// debaixo de um "faketime -f '-200d'" (ou com uma variável esquecida no
// shell) passaria adiante FAKETIME_SHARED, FAKETIME_STOP_AFTER_SECONDS,
// FAKETIME_TIMESTAMP_FILE, DONT_FAKE_MONOTONIC... e algumas delas trocam o
// relógio congelado por outro NO MEIO da execução — o golden sairia certo
// num dia e errado no outro, sem erro nenhum. O filho recebe só o que o
// gerador define logo abaixo.
foreach (array_keys($envBase) as $var) {
    if (str_contains(strtoupper((string) $var), 'FAKE')) {
        unset($envBase[$var]);
    }
}
if (isset($envBase['LD_PRELOAD'])) {
    // Tira a libfaketime de quem chamou (o "faketime" põe a dele aqui) e
    // mantém o resto, se houver.
    $resto = array_filter(
        preg_split('/[:\s]+/', $envBase['LD_PRELOAD']) ?: [],
        fn (string $so): bool => $so !== '' && !str_contains($so, 'libfaketime')
    );
    if ($resto === []) {
        unset($envBase['LD_PRELOAD']);
    } else {
        $envBase['LD_PRELOAD'] = implode(':', $resto);
    }
}

// ---- Banco limpo ----------------------------------------------------------
if ($opt['recriar']) {
    [$c, $o, $e] = rodar([PHP_BINARY, raiz_app() . '/scripts/banco-local.php', $opt['banco'], '--recriar'], $envBase);
    if ($c !== 0) {
        fwrite(STDERR, "falhou ao recriar o banco {$opt['banco']}:\n{$o}{$e}");
        exit(1);
    }
}

// ---- Alvos ----------------------------------------------------------------
$falhou = false;
foreach ($alvos as $alvo) {
    $t0 = microtime(true);
    $porData = [];
    foreach (DATAS_REFERENCIA as $hoje) {
        $epoch = epoch_de($hoje);
        $arq = tempnam(sys_get_temp_dir(), 'carac-res-');
        $env = $envBase;
        $env['LD_PRELOAD'] = $lib . (isset($envBase['LD_PRELOAD']) && $envBase['LD_PRELOAD'] !== '' ? ':' . $envBase['LD_PRELOAD'] : '');
        // Epoch em segundos (formato %s): não depende do fuso do sistema, ao
        // contrário do "@AAAA-MM-DD hh:mm:ss", que a libfaketime lê no TZ local.
        // Sem "@" o relógio fica PARADO — nenhum caso vira o dia no meio.
        $env['FAKETIME_FMT'] = '%s';
        $env['FAKETIME'] = (string) $epoch;
        // O relógio monotônico segue andando: timeouts de rede dependem dele.
        $env['FAKETIME_DONT_FAKE_MONOTONIC'] = '1';
        $env['CARAC_EPOCH'] = (string) $epoch;
        $env['UNIFICAR_CONFIG'] = raiz_carac() . '/config.carac.php';
        $env['UNIFICAR_DB_NAME'] = $opt['banco'];

        // precision/serialize_precision explícitos nos valores padrão do PHP:
        // um php.ini diferente na máquina não pode mudar como float vira texto.
        [$c, $o, $e] = rodar([
            PHP_BINARY, '-d', 'precision=14', '-d', 'serialize_precision=-1', '-d', 'memory_limit=1G',
            raiz_carac() . '/lib/executar_alvo.php', $alvo, $hoje, $arq,
        ], $env);
        $bruto = (string) @file_get_contents($arq);
        @unlink($arq);
        if ($c !== 0 || $bruto === '') {
            fwrite(STDERR, "ERRO no alvo {$alvo} em {$hoje} (código {$c}):\n{$o}{$e}\n");
            $falhou = true;
            continue 2;
        }
        if ($e !== '' || $o !== '') {
            // Um filho que deu certo não deveria falar nada; se falou, é
            // sinal de aviso fora de caso (no carregamento) — mostrar.
            fwrite(STDERR, "aviso do alvo {$alvo} em {$hoje}:\n{$o}{$e}\n");
        }
        $porData[$hoje] = unserialize($bruto, ['allowed_classes' => false]);
    }

    // Partes que não podem variar com a data.
    $primeiro = $porData[DATAS_REFERENCIA[0]];
    foreach ($porData as $hoje => $r) {
        foreach (['descricao', 'largura', 'fixtures', 'meta'] as $campo) {
            if ($r[$campo] !== $primeiro[$campo]) {
                fwrite(STDERR, "ERRO no alvo {$alvo}: '{$campo}' muda com a data ({$hoje}). Fixtures e meta têm de ser fixas.\n");
                $falhou = true;
                continue 3;
            }
        }
    }

    // Junta as seis execuções: caso igual em todas as datas → um caso só.
    $grupos = [];
    foreach ($porData as $hoje => $r) {
        foreach ($r['casos'] as [$id, $entrada, $saida]) {
            $grupos[$id][$hoje] = [$entrada, $saida];
        }
    }
    $casos = [];
    $comHoje = 0;
    $acrescentar = function (string $id, array $caso) use (&$casos, $alvo): void {
        if (isset($casos[$id])) {
            throw new RuntimeException("alvo {$alvo}: id duplicado depois de juntar as datas: {$id}");
        }
        $casos[$id] = $caso;
    };
    foreach ($grupos as $id => $porHoje) {
        $id = (string) $id;
        $entradas = array_map(fn ($x) => serialize($x[0]), $porHoje);
        $saidas   = array_map(fn ($x) => serialize($x[1]), $porHoje);
        if (count($porHoje) > 1 && count(array_unique($entradas)) > 1) {
            fwrite(STDERR, "ERRO no alvo {$alvo}: o caso '{$id}' tem entradas diferentes em datas diferentes; "
                . "um caso relativo a hoje precisa ter a data no id.\n");
            $falhou = true;
            continue 2;
        }
        if (count($porHoje) === count(DATAS_REFERENCIA) && count(array_unique($saidas)) === 1) {
            [$entrada, $saida] = reset($porHoje);
            $acrescentar($id, ['id' => $id, 'entrada' => $entrada, 'saida' => $saida]);
            continue;
        }
        foreach ($porHoje as $hoje => [$entrada, $saida]) {
            $sufixo = '@' . hoje_data($hoje);
            $idFinal = (count($porHoje) === 1 && str_ends_with($id, $sufixo)) ? $id : $id . $sufixo;
            $acrescentar($idFinal, ['id' => $idFinal, 'hoje' => hoje_iso($hoje), 'entrada' => $entrada, 'saida' => $saida]);
            $comHoje++;
        }
    }
    uksort($casos, 'strcmp');

    $golden = [
        'alvo'             => $alvo,
        'descricao'        => $primeiro['descricao'],
        'formato'          => 1,
        // Versão do PHP que produziu a fotografia (só maior.menor: um
        // 8.3.6 → 8.3.7 não muda regra; um 8.3 → 8.4 pode mudar, e o
        // round() é o candidato conhecido). Fica no cabeçalho para que
        // rodar o verificar.php em outra versão acuse a troca pelo nome, em
        // vez de deixar um golden do 8.3 passar por referência do 8.4.
        'php'              => PHP_MAJOR_VERSION . '.' . PHP_MINOR_VERSION,
        'datas_referencia' => array_map('Carac\hoje_iso', DATAS_REFERENCIA),
        'resumo'           => ['casos' => count($casos), 'casos_com_hoje' => $comHoje],
    ];
    if ($primeiro['meta'] !== null) {
        $golden['meta'] = $primeiro['meta'];
    }
    if ($primeiro['fixtures'] !== null) {
        $golden['fixtures'] = $primeiro['fixtures'];
    }
    $golden['casos'] = array_values($casos);

    $destino = $opt['saida'] . "/{$alvo}.json";
    file_put_contents($destino, json_estavel($golden, (int) ($primeiro['largura'] ?: LARGURA_PADRAO)) . "\n");
    printf("%-22s %6d casos (%d dependem de hoje)  %.1fs\n", $alvo, count($casos), $comHoje, microtime(true) - $t0);
}

exit($falhou ? 1 : 0);
