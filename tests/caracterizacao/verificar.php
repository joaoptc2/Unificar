<?php
/**
 * Verificador dos goldens de caracterização — o passo da CI.
 *
 * Regenera TODOS os goldens num diretório temporário (com o mesmo gerar.php,
 * banco recriado do zero, relógio congelado) e compara com os versionados em
 * tests/caracterizacao/golden. Sai 0 se tudo bate; sai 1 com um resumo da
 * divergência (casos novos, sumidos e alterados, com o primeiro ponto onde a
 * saída difere) se qualquer coisa mudou.
 *
 * Por que regenerar em vez de só ler o golden: o golden é a fotografia do
 * que o PHP FAZ. Se alguém mexer numa regra do legado (de propósito ou não),
 * a fotografia nova sai diferente da versionada e este script acusa — antes
 * de o porte em TypeScript passar a ser comparado com um comportamento que
 * já não existe.
 *
 * Divergência APROVADA pelo dono (ex.: bug corrigido no legado): registrada
 * em excecoes.json, nunca editando o golden à mão. Ver README.md. Uma
 * exceção aceita, para aquele caso, a saída do golden OU a "saida_esperada"
 * declarada — qualquer terceira saída continua sendo divergência.
 *
 * Golden de outra versão do PHP (campo "php" do cabeçalho): se essa é a
 * ÚNICA diferença (nenhum caso mudou), o resumo diz isso com todas as letras,
 * em vez de "é regressão", mas o código de saída continua 1: um golden do 8.3
 * não pode passar calado como referência do 8.4 (README, "Versão do PHP").
 *
 * Uso:
 *   php tests/caracterizacao/verificar.php [--alvo=a,b] [--banco=unificar_carac]
 *        [--manter] [--max-linhas=N] [--golden=DIR]
 *
 *   --manter      não apaga o diretório temporário (para inspecionar/diff);
 *   --max-linhas  quantas divergências mostrar por alvo (padrão 15);
 *   --golden      compara com os goldens de outra pasta (padrão: golden/ ao
 *                 lado deste script; usado pelos testes do próprio script).
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("Este script é só para a linha de comando.\n");
}

require __DIR__ . '/lib/comum.php';

use function Carac\{raiz_app, raiz_carac};

$opt = ['alvo' => null, 'banco' => getenv('CARAC_BANCO') ?: 'unificar_carac', 'manter' => false, 'max' => 15, 'golden' => null];
foreach (array_slice($argv, 1) as $a) {
    if (str_starts_with($a, '--alvo=')) {
        $opt['alvo'] = substr($a, 7);
    } elseif (str_starts_with($a, '--banco=')) {
        $opt['banco'] = substr($a, 8);
    } elseif ($a === '--manter') {
        $opt['manter'] = true;
    } elseif (str_starts_with($a, '--max-linhas=')) {
        $opt['max'] = max(1, (int) substr($a, 13));
    } elseif (str_starts_with($a, '--golden=')) {
        $opt['golden'] = substr($a, 9);
    } else {
        fwrite(STDERR, "opção desconhecida: {$a}\n");
        exit(2);
    }
}

$dirGolden = $opt['golden'] ?? raiz_carac() . '/golden';
if (!is_dir($dirGolden)) {
    fwrite(STDERR, "pasta de goldens não encontrada: {$dirGolden}\n");
    exit(2);
}
$tmp = sys_get_temp_dir() . '/carac-verificar-' . getmypid() . '-' . bin2hex(random_bytes(4));
if (!mkdir($tmp, 0700, true)) {
    fwrite(STDERR, "não consegui criar {$tmp}\n");
    exit(2);
}
$limpar = function () use ($tmp, $opt): void {
    if ($opt['manter']) {
        fwrite(STDERR, "goldens regenerados mantidos em {$tmp}\n");
        return;
    }
    foreach (glob($tmp . '/*') ?: [] as $f) {
        @unlink($f);
    }
    @rmdir($tmp);
};

// ---- 1. Regenerar ----------------------------------------------------------
$cmd = [PHP_BINARY, raiz_carac() . '/gerar.php', '--saida=' . $tmp, '--banco=' . $opt['banco']];
if ($opt['alvo'] !== null) {
    $cmd[] = '--alvo=' . $opt['alvo'];
}
$proc = proc_open($cmd, [0 => ['file', '/dev/null', 'r'], 1 => STDOUT, 2 => STDERR], $pipes, raiz_app());
$codigoGerar = is_resource($proc) ? proc_close($proc) : 127;
if ($codigoGerar !== 0) {
    fwrite(STDERR, "\nFALHOU: o gerador saiu com código {$codigoGerar} — nada foi comparado.\n");
    $limpar();
    exit(1);
}

// ---- 2. Exceções aprovadas -------------------------------------------------
$arqExcecoes = raiz_carac() . '/excecoes.json';
$excecoes = [];
if (is_file($arqExcecoes)) {
    try {
        $ex = json_decode((string) file_get_contents($arqExcecoes), true, 512, JSON_THROW_ON_ERROR);
    } catch (JsonException $e) {
        fwrite(STDERR, "excecoes.json inválido: {$e->getMessage()}\n");
        $limpar();
        exit(1);
    }
    foreach ((array) ($ex['excecoes'] ?? []) as $i => $e) {
        foreach (['alvo', 'id', 'tipo', 'motivo', 'aprovado_por', 'aprovado_em'] as $campo) {
            if (!isset($e[$campo]) || !is_string($e[$campo]) || trim($e[$campo]) === '') {
                fwrite(STDERR, "excecoes.json: a exceção #{$i} está sem '{$campo}'. Exceção sem dono e sem motivo não vale.\n");
                $limpar();
                exit(1);
            }
        }
        if (!in_array($e['tipo'], ['bug_corrigido', 'mudanca_de_regra'], true)) {
            fwrite(STDERR, "excecoes.json: a exceção #{$i} tem tipo '{$e['tipo']}'; use 'bug_corrigido' ou 'mudanca_de_regra'.\n");
            $limpar();
            exit(1);
        }
        $data = DateTimeImmutable::createFromFormat('!Y-m-d', $e['aprovado_em']);
        if ($data === false || $data->format('Y-m-d') !== $e['aprovado_em']) {
            fwrite(STDERR, "excecoes.json: a exceção #{$i} tem aprovado_em '{$e['aprovado_em']}'; use AAAA-MM-DD.\n");
            $limpar();
            exit(1);
        }
        // Duas entradas para o mesmo caso: a segunda apagaria a primeira em
        // silêncio, e ninguém saberia qual saída foi a aprovada.
        if (isset($excecoes[$e['alvo']][$e['id']])) {
            fwrite(STDERR, "excecoes.json: o caso {$e['alvo']}/{$e['id']} aparece mais de uma vez.\n");
            $limpar();
            exit(1);
        }
        $excecoes[$e['alvo']][$e['id']] = $e;
    }
}

// ---- 3. Comparar -----------------------------------------------------------

/** Texto curto de um valor para o resumo. */
function curto(mixed $v, int $max = 160): string
{
    $s = json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
    $s = $s === false ? '(não serializável)' : $s;
    return strlen($s) > $max ? substr($s, 0, $max) . '…' : $s;
}

/** Primeiro caminho onde dois valores diferem: [caminho, a, b]. */
function primeira_diferenca(mixed $a, mixed $b, string $caminho = ''): ?array
{
    if ($a === $b) {
        return null;
    }
    if (is_array($a) && is_array($b)) {
        foreach (array_unique(array_merge(array_keys($a), array_keys($b))) as $k) {
            $sub = $caminho . (is_int($k) ? "[{$k}]" : ".{$k}");
            if (!array_key_exists($k, $a)) {
                return [$sub, '(ausente)', $b[$k]];
            }
            if (!array_key_exists($k, $b)) {
                return [$sub, $a[$k], '(ausente)'];
            }
            $d = primeira_diferenca($a[$k], $b[$k], $sub);
            if ($d !== null) {
                return $d;
            }
        }
        return null;
    }
    return [$caminho === '' ? '(raiz)' : $caminho, $a, $b];
}

$alvos = $opt['alvo'] !== null
    ? array_values(array_filter(explode(',', $opt['alvo'])))
    : array_map(fn ($f) => basename($f, '.php'), glob(raiz_carac() . '/alvos/*.php') ?: []);
sort($alvos, SORT_STRING);

$divergiu = false;
$aprovadas = 0;

// Golden versionado sem alvo correspondente: alguém apagou o alvo e esqueceu o golden.
if ($opt['alvo'] === null) {
    foreach (glob($dirGolden . '/*.json') ?: [] as $g) {
        if (!in_array(basename($g, '.json'), $alvos, true)) {
            echo "\n✗ golden/" . basename($g) . ": não há alvos/" . basename($g, '.json') . ".php que o gere.\n";
            $divergiu = true;
        }
    }
}

// Toda divergência achada até aqui é só o cabeçalho "php"? (Ver o resumo.)
$soVersaoPhp = true;
$versoesGolden = [];
foreach ($alvos as $alvo) {
    $versionado = "{$dirGolden}/{$alvo}.json";
    $novo = "{$tmp}/{$alvo}.json";
    $linhas = [];
    $linhasPhp = 0;

    if (!is_file($versionado)) {
        echo "\n✗ {$alvo}: não há golden versionado (golden/{$alvo}.json). Rode gerar.php e versione.\n";
        $divergiu = true;
        $soVersaoPhp = false;
        continue;
    }
    if (!is_file($novo)) {
        echo "\n✗ {$alvo}: o gerador não produziu {$alvo}.json.\n";
        $divergiu = true;
        $soVersaoPhp = false;
        continue;
    }
    $bytesIguais = hash_file('sha256', $versionado) === hash_file('sha256', $novo);
    if ($bytesIguais && !isset($excecoes[$alvo])) {
        echo "✓ {$alvo}\n";
        continue;
    }

    $a = json_decode((string) file_get_contents($versionado), true, 512, JSON_THROW_ON_ERROR);
    $b = json_decode((string) file_get_contents($novo), true, 512, JSON_THROW_ON_ERROR);

    // Cabeçalho: tudo menos os casos.
    foreach (array_unique(array_merge(array_keys($a), array_keys($b))) as $campo) {
        if ($campo === 'casos') {
            continue;
        }
        $d = primeira_diferenca($a[$campo] ?? null, $b[$campo] ?? null, $campo);
        if ($d !== null) {
            $linhas[] = "  ~ cabeçalho {$d[0]}: golden=" . curto($d[1]) . '  agora=' . curto($d[2])
                . ($campo === 'php' ? "\n      (golden gerado em outra versão do PHP: ver \"Versão do PHP\" no README antes de regenerar)" : '');
            if ($campo === 'php') {
                $linhasPhp++;
                $versoesGolden[(string) json_encode($a['php'] ?? null)] = true;
            }
        }
    }

    $casosA = array_column($a['casos'] ?? [], null, 'id');
    $casosB = array_column($b['casos'] ?? [], null, 'id');
    $exAlvo = $excecoes[$alvo] ?? [];
    $aprovadasAlvo = 0;

    foreach ($exAlvo as $id => $e) {
        if (!isset($casosA[$id])) {
            $linhas[] = "  ! exceção órfã: o caso '{$id}' não existe no golden (excecoes.json)";
        }
    }
    foreach ($casosA as $id => $ca) {
        if (!isset($casosB[$id])) {
            $linhas[] = "  - sumiu: {$id}";
            continue;
        }
        $cb = $casosB[$id];
        $d = primeira_diferenca($ca, $cb);
        if ($d === null) {
            continue;
        }
        // A exceção só cobre a SAÍDA: entrada e "hoje" têm de ser os mesmos,
        // senão já não é o mesmo caso.
        if (isset($exAlvo[$id]) && ($ca['entrada'] ?? null) === ($cb['entrada'] ?? null)
            && ($ca['hoje'] ?? null) === ($cb['hoje'] ?? null)) {
            $e = $exAlvo[$id];
            // Compara em forma canônica (chaves de objeto em ordem): quem
            // escreve a saida_esperada à mão não precisa acertar a ordem das
            // chaves, só os valores — e os tipos (62 é inteiro, 62.0 é float,
            // como no golden).
            if (array_key_exists('saida_esperada', $e)
                && Carac\normalizar($cb['saida']) === Carac\normalizar($e['saida_esperada'])) {
                $aprovadas++;
                $aprovadasAlvo++;
                continue;
            }
        }
        $linhas[] = "  ~ mudou: {$id}\n      em {$d[0]}: golden=" . curto($d[1]) . '  agora=' . curto($d[2]);
    }
    foreach ($casosB as $id => $cb) {
        if (!isset($casosA[$id])) {
            $linhas[] = "  + novo:  {$id}";
        }
    }
    if ($linhas === [] && !$bytesIguais && $aprovadasAlvo === 0) {
        $linhas[] = '  ~ mesmo conteúdo, bytes diferentes: o golden não foi gravado pelo gerar.php (editado à mão?)';
    }

    if ($linhas === []) {
        echo "✓ {$alvo}" . ($aprovadasAlvo ? " ({$aprovadasAlvo} divergência(s) aprovada(s) em excecoes.json)" : '') . "\n";
        continue;
    }
    $divergiu = true;
    if (count($linhas) !== $linhasPhp) {
        $soVersaoPhp = false;
    }
    echo "\n✗ {$alvo}: " . count($linhas) . " divergência(s)\n";
    foreach (array_slice($linhas, 0, $opt['max']) as $l) {
        echo $l, "\n";
    }
    if (count($linhas) > $opt['max']) {
        echo '  … e mais ' . (count($linhas) - $opt['max']) . " (use --max-linhas=N ou --manter e um diff)\n";
    }
}

$limpar();

if ($divergiu && $soVersaoPhp) {
    // Nenhum caso mudou: só a versão do PHP que gerou o golden. Não é
    // regressão, e quem roda na versão da produção não deve ler "desfaça a
    // mudança"; mas o código de saída fica 1 (ver o cabeçalho deste script).
    echo "\nDIVERGIU SÓ NA VERSÃO DO PHP: nenhum caso mudou. O golden foi gerado no PHP "
        . implode(', ', array_keys($versoesGolden)) . ' e este é o "' . PHP_MAJOR_VERSION . '.' . PHP_MINOR_VERSION . "\".\n"
        . "  - Não é regressão: o comportamento do código é o que o golden registra.\n"
        . "  - Para esta versão virar a referência, siga \"Versão do PHP\" no README da caracterização\n"
        . "    (regenerar com o gerar.php nesta versão e versionar o golden).\n"
        . "  - O código de saída continua 1 de propósito: um golden de outra versão não passa calado.\n";
    exit(1);
}
if ($divergiu) {
    echo "\nDIVERGIU. O comportamento do PHP não é mais o que o golden registra.\n"
        . "  - Se a mudança é no TESTE (alvo novo/alterado): rode gerar.php e versione o golden junto.\n"
        . "  - Se é no LEGADO e foi aprovada pelo dono: registre em excecoes.json (README.md).\n"
        . "  - Senão, é regressão: desfaça a mudança no legado.\n";
    exit(1);
}
echo "\nOK: " . count($alvos) . " alvo(s) idênticos ao golden" . ($aprovadas ? " ({$aprovadas} divergência(s) aprovada(s) em excecoes.json)" : '') . ".\n";
exit(0);
