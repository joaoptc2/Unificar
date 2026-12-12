<?php
/**
 * Registros do RH que apontam para um arquivo que não existe mais —
 * SOMENTE LEITURA (correção urgente U3 da migração total, 12/12/2026).
 *
 * Até a correção, a limpeza de órfãos do RH (modules/rh/cron/cleanup.php,
 * de hora em hora) só olhava duas colunas para a pasta documents/ e apagava,
 * 24 h depois do envio, os certificados de treinamento e os anexos de
 * advertência guardados ali. O registro ficou, apontando para o nada. Este
 * script mede a perda que já aconteceu, para o dono decidir se recupera os
 * arquivos de um backup.
 *
 * Para cada coluna de arquivo do RH (Upload::COLUNAS_DE_ARQUIVO) conta os
 * registros com arquivo e quantos deles o sistema não encontra no disco (o
 * mesmo Upload::resolvePath que o download usa: pasta privada e, para os
 * antigos, a pasta pública). O banco sozinho não enxerga o disco, por isso
 * isto é um script, e não uma consulta SQL.
 *
 * Uso:
 *   php scripts/rh-arquivos-perdidos.php         contagens por tabela e coluna;
 *   php scripts/rh-arquivos-perdidos.php --ids   e os ids dos registros sem arquivo.
 *
 * Código de saída 0 com tudo lido; 1 se alguma coluna não pôde ser lida
 * (banco errado ou tabela que falta: o total não vale); 2 para opção errada.
 *
 * Não grava nada (não há --aplicar). Saída sem nomes de pessoas nem de
 * arquivos (o nome original pode identificar alguém): só tabela, coluna,
 * contagens e ids. Rodar no servidor do portal, com o config dele (o banco e
 * a pasta de dados de lá).
 */

declare(strict_types=1);

require __DIR__ . '/_cli.php';
require dirname(__DIR__) . '/core/bootstrap.php';
require_once dirname(__DIR__) . '/modules/rh/app/helpers/Autoloader.php';
Autoloader::register();

use Core\DB;

$comIds = false;
foreach (array_slice($argv, 1) as $a) {
    if ($a === '--ids') {
        $comIds = true;
    } else {
        fwrite(STDERR, "Opção desconhecida: {$a}\nUso: php scripts/rh-arquivos-perdidos.php [--ids]\n"
            . "(Este script só lê: não há --aplicar.)\n");
        exit(2);
    }
}

$linhas = [];
$totalPerdidos = 0;
foreach (Upload::COLUNAS_DE_ARQUIVO as [$tabela, $coluna]) {
    try {
        $registros = DB::query("SELECT id, `{$coluna}` AS caminho FROM `{$tabela}`
                                 WHERE `{$coluna}` IS NOT NULL AND `{$coluna}` <> '' ORDER BY id");
    } catch (Throwable $e) {
        $linhas[] = [$tabela, $coluna, null, null, []];
        continue;
    }
    $perdidos = [];
    foreach ($registros as $r) {
        if (Upload::resolvePath((string) $r['caminho']) === null) {
            $perdidos[] = (int) $r['id'];
        }
    }
    $totalPerdidos += count($perdidos);
    $linhas[] = [$tabela, $coluna, count($registros), count($perdidos), $perdidos];
}

echo "Registros do RH com arquivo, e quantos apontam para arquivo inexistente:\n\n";
printf("  %-42s %12s %14s\n", 'tabela.coluna', 'com arquivo', 'inexistentes');
foreach ($linhas as [$tabela, $coluna, $com, $sem, $ids]) {
    if ($com === null) {
        printf("  %-42s %12s %14s\n", "{$tabela}.{$coluna}", '(não lida)', '-');
        continue;
    }
    printf("  %-42s %12d %14d\n", "{$tabela}.{$coluna}", $com, $sem);
    if ($comIds && $ids) {
        echo '      ids: ' . wordwrap(implode(', ', $ids), 100, "\n           ") . "\n";
    }
}
// Coluna não lida (banco errado, tabela que falta): o total não vale — antes
// saía "0" com código 0 e quem lia só o total achava que não havia perda.
$naoLidas = count(array_filter($linhas, fn ($l) => $l[2] === null));
if ($naoLidas > 0) {
    echo "\nATENÇÃO: não foi possível ler {$naoLidas} coluna(s) (marcadas \"(não lida)\"): o total abaixo não"
       . " conta essas tabelas. Confira o banco do config (é o do portal?).\n";
}
echo "\nTotal de registros sem o arquivo" . ($naoLidas > 0 ? ' (só nas colunas lidas)' : '') . ": {$totalPerdidos}.";
echo $totalPerdidos > 0 && !$comIds ? " Para os ids (recuperar do backup): --ids\n" : "\n";
echo "Nada foi gravado.\n";
exit($naoLidas > 0 ? 1 : 0);
