<?php
/**
 * Revisão das permissões gravadas depois das correções PM1, PM4, PM5 e PM6
 * (docs/correcoes-permissoes-producao.md) — SOMENTE LEITURA.
 *
 * Compara cada linha de permission_grants com o catálogo dos module.php (o
 * que o SQL de sql/consultas/permissoes-producao.sql não consegue: o catálogo
 * vive no código) e diz o que muda com o código corrigido:
 *
 *   1. linhas fora do catálogo (PM4): '*', 'documents.*', chave removida de
 *      um module.php, módulo que não existe — deixam de conceder e de abrir o
 *      módulo no menu;
 *   2. linhas em outra caixa ou com espaço no fim (PM5/PM6): passam a valer
 *      no módulo/chave em minúsculas — negação passa a NEGAR, concessão passa
 *      a CONCEDER;
 *   3. negações individuais no Meu espaço (PM1): por pessoa, o que está
 *      negado, o que os grupos dela concedem e as caixas que nem um nem
 *      outro cobre (em geral, criadas depois do último salvamento da ficha).
 *      "Perfil do defeito" = membro de grupo que concede caixas do Meu
 *      espaço e com negações exatamente fora do que o grupo concede.
 *
 * Uso: php scripts/permissoes-revisar.php
 *
 * Não grava nada. O banco é o do config (o mesmo do portal). Mostra o id e o
 * nome das pessoas (o que Administração > Usuários já mostra), sem CPF,
 * e-mail ou usuário de login.
 */

declare(strict_types=1);

require __DIR__ . '/_cli.php';
require dirname(__DIR__) . '/core/bootstrap.php';

use Core\DB;
use Core\Modules;
use Core\Perms;

$nomes = [];
foreach (DB::query('SELECT id, name FROM users') as $u) {
    $nomes['user'][(int) $u['id']] = (string) $u['name'];
}
foreach (DB::query('SELECT id, name FROM user_groups') as $g) {
    $nomes['group'][(int) $g['id']] = (string) $g['name'];
}
$sujeito = fn (array $r): string => sprintf('%s %d (%s)', $r['subject_type'] === 'user' ? 'usuário' : 'grupo',
    (int) $r['subject_id'], $nomes[$r['subject_type']][(int) $r['subject_id']] ?? '?');
$catalogo = [];
$noCatalogo = function (string $slug, string $key) use (&$catalogo): bool {
    $catalogo[$slug] ??= array_flip(Perms::allKeys($slug));
    return isset($catalogo[$slug][$key]);
};

$linhas = DB::query('SELECT id, subject_type, subject_id, module_slug, perm_key, allowed, granted_at
                       FROM permission_grants ORDER BY subject_type, subject_id, module_slug, perm_key');

// ---- 1 e 2 ----------------------------------------------------------------
$fora = $caixa = [];
foreach ($linhas as $r) {
    $slugG = (string) $r['module_slug'];
    $keyG  = (string) $r['perm_key'];
    $slug  = Perms::norm($slugG);
    $key   = Perms::norm($keyG);
    $nega  = (int) $r['allowed'] !== 1;
    $desc  = sprintf('#%d %s: [%s] [%s] allowed=%d', $r['id'], $sujeito($r), $slugG, $keyG, $r['allowed']);
    if (!$noCatalogo($slug, $key)) {
        $fora[] = $desc . ($nega
            ? '  — negação de chave que não existe: sem efeito antes e depois'
            : '  — DEIXA de conceder' . (Modules::manifest($slug) === null ? " (módulo '{$slug}' não existe)" : ''));
    } elseif ($slug !== $slugG || $key !== $keyG) {
        $caixa[] = $desc . "  — passa a valer como [{$slug}] [{$key}]: " . ($nega ? 'passa a NEGAR' : 'passa a CONCEDER');
    }
}
echo "1) Linhas fora do catálogo (PM4): " . count($fora) . "\n";
foreach ($fora as $l) {
    echo "   {$l}\n";
}
echo "\n2) Linhas em outra caixa ou com espaço no fim, dentro do catálogo (PM5/PM6): " . count($caixa) . "\n";
foreach ($caixa as $l) {
    echo "   {$l}\n";
}

// ---- 3 ----------------------------------------------------------------------
$todos = array_keys(array_filter(Modules::all(), fn (array $m): bool => !empty($m['todos'])));
echo "\n3) Negações individuais nos módulos de uso pessoal (" . implode(', ', $todos) . ") (PM1)\n";
$n = 0;
foreach ($todos as $mod) {
    $chaves = Perms::allKeys($mod);
    $porUsuario = [];
    foreach ($linhas as $r) {
        if ($r['subject_type'] === 'user' && (int) $r['allowed'] === 0 && Perms::norm((string) $r['module_slug']) === $mod) {
            $porUsuario[(int) $r['subject_id']]['negadas'][] = Perms::norm((string) $r['perm_key']);
            $porUsuario[(int) $r['subject_id']]['quando'][] = (string) $r['granted_at'];
        }
    }
    foreach ($porUsuario as $uid => $d) {
        $n++;
        Perms::flush();
        $doGrupo = array_keys(Perms::inheritedFor($uid, $mod));
        $negadas = array_values(array_intersect($chaves, $d['negadas']));
        $soltas  = array_values(array_diff($chaves, $negadas, $doGrupo));
        $perfil  = $doGrupo !== [] && array_intersect($negadas, $doGrupo) === []
            ? 'PERFIL DO DEFEITO (provável negação gravada pela ficha, não por decisão)'
            : ($doGrupo === [] ? 'sem grupo que conceda caixas aqui (provável negação intencional)' : 'misto: conferir');
        printf("   usuário %d (%s) em '%s': %s\n      negadas (%d): %s\n      concedidas por grupo: %s\n"
            . "      nem negadas nem do grupo: %s\n      última gravação: %s — revisar em index.php?m=admin&a=user_perms&id=%d\n",
            $uid, $nomes['user'][$uid] ?? '?', $mod, $perfil, count($negadas), implode(', ', $negadas) ?: '—',
            implode(', ', $doGrupo) ?: '—', implode(', ', $soltas) ?: '—', max($d['quando']), $uid);
    }
}
if ($n === 0) {
    echo "   nenhuma\n";
}
