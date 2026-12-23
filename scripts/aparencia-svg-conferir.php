<?php
/**
 * SVGs já gravados na Aparência (uploads/branding) diante da limpeza nova
 * (correção urgente U8 da migração total, 23/12/2026) — SOMENTE LEITURA por
 * padrão.
 *
 * Até a correção, a limpeza do SVG enviado como logo, logo claro, favicon ou
 * fundo do login era por expressões regulares e deixava passar <s:script>
 * (prefixo ligado ao espaço de nomes do SVG) e entidade de DTD que virava
 * <script>. Um arquivo assim continua em uploads/branding até alguém trocá-lo.
 * Este script passa cada .svg da pasta pela limpeza nova (Core\SvgSanitizer)
 * e diz, para cada um, se ela o aceitaria igual, se mudaria (reescreveria) ou
 * se o recusaria, e quais chaves brand.* apontam para ele.
 *
 * Uso:
 *   php scripts/aparencia-svg-conferir.php            SOMENTE LEITURA: lista;
 *   php scripts/aparencia-svg-conferir.php --aplicar  conserta:
 *     - "mudaria" e usado por alguma chave: grava o SVG limpo com um NOME
 *       NOVO (o endereço muda, então nenhum navegador reaproveita o arquivo
 *       antigo do cache) e aponta as chaves para ele;
 *     - "mudaria" e sem chave: reescreve no mesmo lugar;
 *     - "recusaria": tira o arquivo da pasta pública e limpa as chaves que
 *       apontavam para ele (a imagem volta ao padrão; envie outra pela tela);
 *     - "igual": nada.
 *     O original de tudo o que mudou fica guardado em
 *     <storage>/aparencia-svg-u8/<data-hora>/ (fora da pasta pública: uma
 *     cópia em uploads/branding continuaria servida e, no Apache, um nome
 *     como x.svg.bak ainda sai como SVG). Cada arquivo tratado vai para a
 *     auditoria (appearance.svg_u8) só com o nome gerado do arquivo e as
 *     chaves.
 *
 * Saída: só nome do arquivo (o gerado pela tela, <campo>_<12 hex>.svg),
 * tamanho em bytes, situação e chaves. Nunca o conteúdo. Rodar de novo
 * depois de --aplicar não muda nada. Rodar no servidor do portal, com o
 * config dele (o banco e a pasta de lá). A consulta
 * sql/consultas/aparencia-svg-producao.sql lista as mesmas chaves pelo banco.
 *
 * Código de saída: 0 tudo lido (e, com --aplicar, tudo tratado); 1 se a pasta
 * ou algum arquivo não pôde ser lido ou gravado, ou se o banco não pôde ser
 * lido ou gravado (banco errado ou fora do ar: a mensagem diz o motivo, sem
 * conteúdo; no meio do --aplicar, o que já foi tratado está listado acima e
 * os originais ficam na cópia em storage/); 2 para opção errada.
 */

declare(strict_types=1);

require __DIR__ . '/_cli.php';
require dirname(__DIR__) . '/core/bootstrap.php';

use Core\Audit;
use Core\Branding;
use Core\DB;
use Core\Settings;
use Core\SvgSanitizer;

$aplicar = false;
foreach (array_slice($argv, 1) as $a) {
    if ($a === '--aplicar') {
        $aplicar = true;
    } else {
        fwrite(STDERR, "Opção desconhecida: {$a}\nUso: php scripts/aparencia-svg-conferir.php [--aplicar]\n");
        exit(2);
    }
}

// Banco errado, fora do ar ou que falha no meio do --aplicar: diz o motivo e
// sai com 1 (sem isto o PHP morria calado, com 255, e o motivo só aparecia no
// log de erros). A mensagem do banco não traz conteúdo de SVG nem dado.
// Ajuste da verificação (U8, rodada 2): só a falha do banco (PDOException) se
// diz do banco. Outra falha (classe ou arquivo que falta, como ao rodar este
// script sobre o código de antes da U8, sem core/src/SvgSanitizer.php) diz que
// o script precisa do código desta versão.
$guarda = null;
set_exception_handler(function (\Throwable $e) use (&$guarda): void {
    fwrite(STDERR, ($e instanceof \PDOException
            ? 'Erro: não foi possível ler o banco ou gravar nele (' . $e->getMessage() . '). '
            : 'Erro: falha inesperada (' . get_class($e) . ': ' . $e->getMessage() . '). Esta conferência roda com '
              . 'o código desta versão (precisa de core/src/SvgSanitizer.php): rode-a depois de publicar, ou a '
              . 'partir do pacote novo. ')
        . ($guarda === null
            ? "Nada foi alterado.\n"
            : "O que já foi tratado está listado acima; os originais estão em {$guarda}. "
              . "Rode de novo sem opção para ver o que falta (chave que aponta para arquivo que saiu da pasta aparece na lista).\n"));
    exit(1);
});

$pastaRel = Branding::UPLOAD_DIR;
$pasta = BASE_PATH . '/' . $pastaRel;
$problemas = 0;

// Chaves brand.* (do portal e das unidades) que apontam para um .svg.
$chavesPorArquivo = [];
$ausentes = [];
foreach (DB::query(
    "SELECT setting_key, setting_value FROM settings
      WHERE setting_key LIKE 'brand.%' AND LOWER(setting_value) LIKE '%.svg'
      ORDER BY setting_key"
) as $linha) {
    $valor = (string) $linha['setting_value'];
    $nome = str_starts_with($valor, $pastaRel . '/') ? substr($valor, strlen($pastaRel) + 1) : null;
    if ($nome === null || str_contains($nome, '/') || !is_file($pasta . '/' . $nome)) {
        $ausentes[] = (string) $linha['setting_key'];
        continue;
    }
    $chavesPorArquivo[$nome][] = (string) $linha['setting_key'];
}

// Os .svg da pasta (link simbólico não é seguido: só aparece como aviso).
$arquivos = [];
if (is_dir($pasta)) {
    $lista = @scandir($pasta);
    if ($lista === false) {
        fwrite(STDERR, "Não consegui ler {$pastaRel}.\n");
        exit(1);
    }
    foreach ($lista as $nome) {
        if ($nome[0] !== '.' && preg_match('/\.svg$/i', $nome) === 1) {
            $arquivos[] = $nome;
        }
    }
}

$situacoes = [];
foreach ($arquivos as $nome) {
    $caminho = $pasta . '/' . $nome;
    if (is_link($caminho) || !is_file($caminho)) {
        $situacoes[$nome] = ['situacao' => 'não é arquivo comum (não tocado)', 'bytes' => null, 'limpo' => null];
        $problemas++;
        continue;
    }
    $conteudo = @file_get_contents($caminho);
    if ($conteudo === false) {
        $situacoes[$nome] = ['situacao' => 'ilegível', 'bytes' => null, 'limpo' => null];
        $problemas++;
        continue;
    }
    $limpo = SvgSanitizer::clean($conteudo);
    $situacoes[$nome] = [
        'situacao' => $limpo === null ? 'recusaria' : ($limpo === $conteudo ? 'igual' : 'mudaria'),
        'bytes'    => strlen($conteudo),
        'limpo'    => $limpo,
    ];
}

echo "SVGs em {$pastaRel} diante da limpeza nova (U8):\n\n";
printf("  %-34s %10s  %-10s %s\n", 'arquivo', 'bytes', 'situação', 'chaves que apontam para ele');
$contagem = ['igual' => 0, 'mudaria' => 0, 'recusaria' => 0];
foreach ($situacoes as $nome => $s) {
    if (isset($contagem[$s['situacao']])) {
        $contagem[$s['situacao']]++;
    }
    printf("  %-34s %10s  %-10s %s\n", $nome, $s['bytes'] === null ? '-' : (string) $s['bytes'], $s['situacao'],
        implode(', ', $chavesPorArquivo[$nome] ?? []) ?: '(nenhuma)');
}
if ($situacoes === []) {
    echo "  (nenhum .svg na pasta)\n";
}
if ($ausentes !== []) {
    echo "\nChaves que apontam para um .svg que não está na pasta (a tela mostra imagem quebrada): "
       . implode(', ', $ausentes) . ".\n";
}
printf("\nTotal: %d arquivo(s); igual %d, mudaria %d, recusaria %d.\n",
    count($situacoes), $contagem['igual'], $contagem['mudaria'], $contagem['recusaria']);

if (!$aplicar) {
    echo $contagem['mudaria'] + $contagem['recusaria'] > 0
        ? "Nada foi gravado. Para consertar (com backup do banco antes): --aplicar\n"
        : "Nada foi gravado. Não há o que consertar.\n";
    exit($problemas > 0 ? 1 : 0);
}

// ---------------------------------------------------------------------------
// --aplicar
// ---------------------------------------------------------------------------
$aTratar = array_filter($situacoes, fn ($s) => $s['situacao'] === 'mudaria' || $s['situacao'] === 'recusaria');
if ($aTratar === []) {
    echo "Nada a consertar.\n";
    exit($problemas > 0 ? 1 : 0);
}
$guarda = STORAGE_PATH . '/aparencia-svg-u8/' . date('Ymd-His');
if (!is_dir($guarda) && !@mkdir($guarda, 0700, true) && !is_dir($guarda)) {
    fwrite(STDERR, "Não consegui criar a pasta da cópia em storage/; nada foi alterado.\n");
    exit(1);
}

/** Grava sem deixar arquivo pela metade: temporário na mesma pasta e rename. */
function u8_gravar(string $destino, string $conteudo): bool
{
    $tmp = $destino . '.u8tmp-' . bin2hex(random_bytes(4));
    if (@file_put_contents($tmp, $conteudo) === false) {
        return false;
    }
    @chmod($tmp, 0644);
    if (!@rename($tmp, $destino)) {
        @unlink($tmp);
        return false;
    }
    return true;
}

$feito = ['reescrito' => 0, 'renomeado' => 0, 'retirado' => 0];
foreach ($aTratar as $nome => $s) {
    $caminho = $pasta . '/' . $nome;
    $chaves = $chavesPorArquivo[$nome] ?? [];
    if (!@copy($caminho, $guarda . '/' . $nome)) {
        echo "  {$nome}: não consegui guardar a cópia; não foi alterado.\n";
        $problemas++;
        continue;
    }
    if ($s['situacao'] === 'recusaria') {
        if (!@unlink($caminho)) {
            echo "  {$nome}: não consegui tirar da pasta pública.\n";
            $problemas++;
            continue;
        }
        foreach ($chaves as $k) {
            Settings::set($k, null);
        }
        $feito['retirado']++;
        Audit::log('appearance.svg_u8', 'settings', null,
            ['acao' => 'retirado', 'arquivo' => $nome, 'chaves' => $chaves], null, 'admin');
        echo "  {$nome}: retirado da pasta pública" . ($chaves ? '; chaves limpas: ' . implode(', ', $chaves) : '') . ".\n";
        continue;
    }
    if ($chaves === []) {
        if (!u8_gravar($caminho, (string) $s['limpo'])) {
            echo "  {$nome}: não consegui reescrever.\n";
            $problemas++;
            continue;
        }
        $feito['reescrito']++;
        Audit::log('appearance.svg_u8', 'settings', null,
            ['acao' => 'reescrito', 'arquivo' => $nome, 'chaves' => []], null, 'admin');
        echo "  {$nome}: reescrito no mesmo lugar (nenhuma chave aponta para ele).\n";
        continue;
    }
    // Nome novo no mesmo padrão da tela (<campo>_<12 hex>.svg): o endereço muda
    // e o navegador não reaproveita do cache o arquivo de antes.
    $prefixo = preg_match('/^([a-z_]+)_[0-9a-f]{12}\.svg$/', $nome, $m) === 1 ? $m[1] : 'svg';
    $novo = $prefixo . '_' . bin2hex(random_bytes(6)) . '.svg';
    if (!u8_gravar($pasta . '/' . $novo, (string) $s['limpo'])) {
        echo "  {$nome}: não consegui gravar o limpo; não foi alterado.\n";
        $problemas++;
        continue;
    }
    foreach ($chaves as $k) {
        Settings::set($k, $pastaRel . '/' . $novo);
    }
    if (!@unlink($caminho)) {
        echo "  {$nome}: as chaves já apontam para {$novo}, mas o arquivo antigo não saiu da pasta pública: apague-o.\n";
        $problemas++;
    }
    $feito['renomeado']++;
    Audit::log('appearance.svg_u8', 'settings', null,
        ['acao' => 'reescrito', 'arquivo' => $nome, 'novo' => $novo, 'chaves' => $chaves], null, 'admin');
    echo "  {$nome}: reescrito como {$novo}; chaves apontadas para ele: " . implode(', ', $chaves) . ".\n";
}
Branding::forget();

printf("\nFeito: %d reescrito(s) com nome novo, %d reescrito(s) no lugar, %d retirado(s). Cópias em %s.\n",
    $feito['renomeado'], $feito['reescrito'], $feito['retirado'], $guarda);
exit($problemas > 0 ? 1 : 0);
