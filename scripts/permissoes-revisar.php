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
 *      módulo no menu. Entre elas, as que a COLLATION do banco
 *      (utf8mb4_unicode_ci) iguala a uma chave do catálogo por acento ou caixa
 *      fora do ASCII ('email.víew' = 'email.view' para o banco, não para o
 *      código): a negação não nega, e o índice único impede gravar a chave
 *      certa ao lado dela por SQL. São apontadas com o caminho pela ficha: a
 *      gravação de um módulo (Perms::setUserGrants/setGroupGrants) apaga as
 *      linhas do módulo pela mesma collation, inclusive esta, e grava a chave
 *      certa;
 *   2. linhas em outra caixa ou com espaço no fim (PM5/PM6): passam a valer
 *      no módulo/chave em minúsculas — negação passa a NEGAR, concessão passa
 *      a CONCEDER;
 *   3. negações individuais no Meu espaço (PM1): por pessoa, o que está
 *      negado, o que os grupos dela concedem e as caixas que nem um nem
 *      outro cobre (em geral, criadas depois do último salvamento da ficha).
 *      "Perfil do defeito" = membro de grupo que concede caixas do Meu
 *      espaço e com negações exatamente fora do que o grupo concede. Sem
 *      grupo, o defeito também atingia quem tinha concessões INDIVIDUAIS
 *      antigas no Meu espaço (o mesmo salvamento as apagava): quando as
 *      negações estão só nas caixas criadas DEPOIS da versão inicial
 *      (solicitações, e-mail, assistente, formulários...) e as da versão
 *      inicial (agenda, notas e tarefas) ficaram livres, a pessoa é apontada
 *      como "possível defeito".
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
/**
 * A chave (ou o módulo) que o BANCO considera igual ao texto gravado, pela
 * collation da coluna, sem ser igual para o código (Perms::norm só baixa
 * ASCII e tira espaço do fim). null quando não há.
 */
$igualNoBanco = function (string $gravado, array $candidatos): ?string {
    foreach ($candidatos as $c) {
        $r = DB::queryOne(
            'SELECT CONVERT(? USING utf8mb4) COLLATE utf8mb4_unicode_ci = CONVERT(? USING utf8mb4) COLLATE utf8mb4_unicode_ci AS igual',
            [$gravado, $c]
        );
        if ($r !== null && (int) $r['igual'] === 1) {
            return (string) $c;
        }
    }
    return null;
};
/** As caixas da versão inicial do Meu espaço (2cb88a5, 16/09/2026). */
const PR_MEU_ORIGINAIS = ['agenda.view', 'agenda.manage', 'notas.view', 'notas.manage', 'tarefas.view', 'tarefas.manage'];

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
        $slugBanco = Modules::manifest($slug) !== null ? $slug : $igualNoBanco($slugG, array_keys(Modules::all()));
        $keyBanco  = $slugBanco !== null ? $igualNoBanco($keyG, Perms::allKeys($slugBanco)) : null;
        $fora[] = $desc . ($nega
            ? '  — negação de chave que não existe: sem efeito antes e depois'
            : '  — DEIXA de conceder' . (Modules::manifest($slug) === null ? " (módulo '{$slug}' não existe)" : ''))
            . ($keyBanco !== null
                ? "\n        ATENÇÃO: o banco iguala esta linha a [{$slugBanco}] [{$keyBanco}] (acento ou caixa fora do ASCII), o código não:"
                  . ($nega ? ' a negação NÃO nega' : ' a concessão NÃO concede')
                  . ". Não é preciso apagar por SQL: se a linha deve valer, abra a ficha "
                  . ($r['subject_type'] === 'user' ? 'de permissões do usuário' : 'do grupo')
                  . " em Administração, " . ($nega ? 'desmarque' : 'marque') . " essa caixa do módulo e salve —"
                  . " a gravação do módulo apaga as linhas dele, inclusive esta, e grava a chave certa."
                  . " Se não deve valer, nada a fazer: ela não tem efeito e a próxima gravação do módulo na ficha a apaga."
                : '');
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
        $novas   = $mod === 'meu' ? array_values(array_diff($chaves, PR_MEU_ORIGINAIS)) : [];
        $perfil  = $doGrupo !== [] && array_intersect($negadas, $doGrupo) === []
            ? 'PERFIL DO DEFEITO (provável negação gravada pela ficha, não por decisão)'
            : ($doGrupo === []
                ? ($negadas !== [] && $novas !== [] && array_diff($negadas, $novas) === []
                    ? 'POSSÍVEL DEFEITO sem grupo: as negações estão só em caixas criadas depois da versão inicial '
                      . '(agenda, notas e tarefas, as da versão inicial, ficaram livres) — o efeito do defeito em quem '
                      . 'tinha concessões individuais antigas; conferir com quem salvou'
                    : 'sem grupo que conceda caixas aqui (provável negação intencional; conferir mesmo assim)')
                : 'misto: conferir');
        printf("   usuário %d (%s) em '%s': %s\n      negadas (%d): %s\n      concedidas por grupo: %s\n"
            . "      nem negadas nem do grupo: %s\n      última gravação: %s — revisar em index.php?m=admin&a=user_perms&id=%d\n",
            $uid, $nomes['user'][$uid] ?? '?', $mod, $perfil, count($negadas), implode(', ', $negadas) ?: '—',
            implode(', ', $doGrupo) ?: '—', implode(', ', $soltas) ?: '—', max($d['quando']), $uid);
    }
}
if ($n === 0) {
    echo "   nenhuma\n";
}
