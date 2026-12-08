<?php
/**
 * Lista os layouts de documentos cujo CSS adicional o filtro de segurança
 * MUDA (Core\CssSanitizer::layoutWouldChange) — SOMENTE LEITURA.
 *
 * Desde a correção D3 (docs/correcoes-layouts-producao.md), o CSS adicional
 * do layout passa pelo filtro também na impressão: um layout gravado antes
 * muda de aparência no dia da publicação se o filtro trocar algo dele. O
 * bloco 1 de sql/consultas/layouts-producao.sql acha o CSS suspeito por
 * padrão de texto; este script usa o PRÓPRIO filtro, então lista também o
 * CSS legítimo que passa a sair como "none" — imagem SVG em data: sem base64
 * (url("data:image/svg+xml,%3Csvg…")) e caminho relativo com subpasta fora de
 * uploads/ e assets/ (url(img/fundo.png)) — e o que só é normalizado
 * (url(x.png) vira url('x.png'), escape vira o caractere).
 *
 * Uso: php scripts/layouts-css-filtrado.php [--completo]
 *   --completo  mostra o CSS gravado e o filtrado inteiros (o padrão mostra
 *               só as linhas que mudam, cortadas em 300 caracteres)
 *
 * Não grava nada. O banco é o do config (o mesmo do portal).
 */

declare(strict_types=1);

require __DIR__ . '/_cli.php';
require dirname(__DIR__) . '/core/bootstrap.php';

use Core\CssSanitizer;
use Core\DB;

$completo = in_array('--completo', $argv ?? [], true);

$layouts = DB::query(
    "SELECT l.id, l.name, l.active, l.is_default, l.custom_css, l.updated_at,
            (SELECT COUNT(*) FROM intra_documents d WHERE d.layout_id = l.id OR d.cover_layout_id = l.id) AS docs_intranet,
            (SELECT COUNT(*) FROM doc_documents d WHERE d.layout_id = l.id OR d.cover_layout_id = l.id)   AS docs_documentos
       FROM intra_layouts l
      WHERE l.custom_css IS NOT NULL AND TRIM(l.custom_css) <> ''
      ORDER BY l.active DESC, l.is_default DESC, l.id"
);

/** Corta uma linha para caber na tela, mostrando os caracteres invisíveis que importam. */
function lcf_mostra(string $linha, bool $completo): string
{
    $linha = str_replace(["\t", "\r"], ['<TAB>', '<CR>'], $linha);
    if (!$completo && mb_strlen($linha, 'UTF-8') > 300) {
        $linha = mb_substr($linha, 0, 300, 'UTF-8') . '…';
    }
    return $linha;
}

$achados = 0;
foreach ($layouts as $l) {
    $original = (string) $l['custom_css'];
    if (!CssSanitizer::layoutWouldChange($original)) {
        continue;
    }
    $achados++;
    $filtrado = CssSanitizer::cleanLayout($original);
    $noneAntes  = substr_count(strtolower($original), 'none');
    $noneDepois = substr_count(strtolower($filtrado), 'none');
    $efeito = $filtrado === ''
        ? 'O CSS INTEIRO deixa de ser aplicado (texto montado para enganar o filtro)'
        : ($noneDepois > $noneAntes
            ? 'algo deixa de ser aplicado: ' . ($noneDepois - $noneAntes) . ' url()/image-set() trocado(s) por none'
            : 'só normalização ou trecho bloqueado removido (aspas do url(), escapes, "<" escapado, @import/expression…)');

    printf(
        "\n#%d %s%s%s — documentos: %d na Intranet, %d em Documentos; alterado em %s\n  efeito: %s\n",
        (int) $l['id'],
        (string) $l['name'],
        (int) $l['active'] === 1 ? '' : ' (inativo)',
        (int) $l['is_default'] === 1 ? ' (padrão)' : '',
        (int) $l['docs_intranet'],
        (int) $l['docs_documentos'],
        (string) $l['updated_at'],
        $efeito
    );

    if ($completo) {
        echo "  --- gravado ---\n" . lcf_mostra($original, true) . "\n  --- como sai no papel ---\n" . lcf_mostra($filtrado, true) . "\n";
        continue;
    }
    // Linha a linha (o filtro não junta nem parte linhas, a não ser quando
    // apaga um trecho que tinha quebra de linha: aí as linhas restantes
    // aparecem como "gravado" sem par).
    $a = preg_split('/\R/', trim($original)) ?: [];
    $b = preg_split('/\R/', $filtrado) ?: [];
    if (count($a) !== count($b)) {
        echo "  (o número de linhas muda: use --completo para ver o texto inteiro)\n";
    }
    $n = max(count($a), count($b));
    for ($i = 0; $i < $n; $i++) {
        $x = $a[$i] ?? '';
        $y = $b[$i] ?? '';
        if ($x === $y) {
            continue;
        }
        printf("  linha %d\n    gravado:  %s\n    no papel: %s\n", $i + 1, lcf_mostra($x, false), lcf_mostra($y, false));
    }
}

printf("\n%d de %d layout(s) com CSS adicional têm CSS que o filtro muda.\n", $achados, count($layouts));
echo "Nada foi gravado. Para cada um: abrir em Administração > Padronização > Layouts de documentos,\n"
   . "conferir o papel e salvar (a gravação filtra). CSS legítimo trocado por none: trocar a imagem\n"
   . "por um arquivo em uploads/ (ou data:image/...;base64,) e salvar de novo.\n";
