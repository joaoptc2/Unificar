<?php
/**
 * Alvo: core/src/Perms.php — a RESOLUÇÃO DE MICROPERMISSÕES.
 *
 * É a regra que decide o que cada pessoa vê e faz em cada módulo, e por isso
 * a que mais dói se o porte errar em silêncio: uma chave a mais é dado de
 * saúde ou de RH aberto para quem não devia; uma a menos é um setor parado.
 *
 * O que entra no golden:
 *   - Perms::allKeys / Perms::expand: o catálogo de cada módulo (na ordem do
 *     manifesto) e os curingas dos presets ('*', 'recurso.*'), mais padrões
 *     degenerados;
 *   - MATRIZ: cada preset de cada module.php aplicado como a tela de
 *     administração aplica (expand → setGroupGrants num grupo) e como o
 *     scripts/migrate_role_grants.php aplica (expand → setUserGrants), com o
 *     conjunto efetivo resultante em TODOS os módulos;
 *   - Perms::effective para cada usuário da fixture × cada módulo (e slugs
 *     inexistentes ou em outra caixa), cada um num "request" limpo;
 *   - SEQUÊNCIAS: a mesma pessoa consultando módulos em ordens diferentes no
 *     mesmo request — o cache estático do Perms faz o resultado depender da
 *     ordem em um caso (ver README, "comportamentos suspeitos");
 *   - sessão: o administrador global é lido da SESSÃO quando o usuário
 *     consultado é o logado, e do banco nos demais;
 *   - CHAVE A CHAVE: cada uma das 248 chaves dos module.php (contadas no
 *     meta) passa sozinha por concessão de grupo, concessão individual e
 *     negação individual sobre o grupo;
 *   - Perms::usersWith, Perms::can/hasAny, Perms::inheritedFor, o que
 *     setUserGrants/setGroupGrants gravam, e os públicos menores: catalog
 *     (com os rótulos que a tela desenha), grantsOf, groupIdsOf e
 *     isGlobalAdmin. Perms::require fica de fora: ele encerra o processo
 *     com 403 (exit), e isso é teste de ponta a ponta.
 *
 * Fixture: usuários 9001..9021 (cenários), 9100/9101 (matriz), grupos
 * 801..807 (cenários) e 900/901 (matriz). Nomes fictícios. O admin semeado
 * pelo banco-local (id 1) continua lá e aparece no usersWith — ele vai na
 * fotografia de usuários do topo do golden. O porte grava as mesmas linhas
 * e chama a sua função.
 *
 * Relógio: o Perms não lê relógio (o granted_at das linhas gravadas fica de
 * fora da saída). Roda nas seis datas assim mesmo, e o golden prova que
 * nada muda.
 */

declare(strict_types=1);

use Carac as C;
use Core\DB;
use Core\Perms;

/** Módulos consultados em cada usuário: os 8 reais e três slugs "errados". */
const PERMS_MODULOS_CONSULTA = ['chat', 'documentos', 'enfermagem', 'intranet', 'manutencao', 'meu', 'planejamento', 'rh',
    'inexistente', 'RH', 'MEU'];

/**
 * Usuários da fixture: id => [username, is_admin, active, grupos, concessões
 * individuais [módulo, chave, allowed]]. O username diz o cenário.
 */
function perms_usuarios(): array
{
    return [
        9001 => ['adm_global', 1, 1, [], []],
        9002 => ['sem_nada', 0, 1, [], []],
        9003 => ['so_grupo_leitor', 0, 1, [801], []],
        9004 => ['dois_grupos', 0, 1, [801, 802], []],
        9005 => ['grupo_mais_individual', 0, 1, [801], [
            ['documentos', 'documents.export', 1], ['rh', 'my.view', 1]]],
        9006 => ['negacao_sobre_grupo', 0, 1, [801, 802], [
            ['documentos', 'documents.view', 0], ['intranet', 'documents.view', 0]]],
        9007 => ['negacao_sem_grupo', 0, 1, [], [['documentos', 'documents.view', 0]]],
        9008 => ['so_grupo_com_allowed_zero', 0, 1, [803], []],
        9009 => ['allowed_zero_de_grupo_e_concessao', 0, 1, [802, 803], []],
        9010 => ['admin_com_negacao', 1, 1, [], [['documentos', 'documents.view', 0], ['meu', 'agenda.view', 0]]],
        9011 => ['admin_inativo', 1, 0, [], []],
        9012 => ['inativo_com_grupo', 0, 0, [801], []],
        9013 => ['meu_negacoes', 0, 1, [], [['meu', 'email.enviar', 0], ['meu', 'agenda.view', 0]]],
        9014 => ['meu_negacao_outra_caixa', 0, 1, [], [['MEU', 'Agenda.View', 0]]],
        9015 => ['meu_concessoes_grupo_e_individual', 0, 1, [804, 801], [['meu', 'agenda.manage', 1]]],
        9016 => ['chaves_fora_do_catalogo', 0, 1, [806], []],
        9017 => ['allowed_dois', 0, 1, [801], [['documentos', 'documents.view', 2]]],
        9018 => ['individual_redundante', 0, 1, [801], [['documentos', 'documents.view', 1]]],
        9019 => ['comissao_denuncias', 0, 1, [807], []],
        9020 => ['negacao_de_tudo_que_herda', 0, 1, [802], [
            ['documentos', 'documents.view', 0], ['documentos', 'documents.create', 0],
            ['documentos', 'documents.edit', 0], ['planejamento', 'plans.view', 0]]],
        9021 => ['meu_negacao_chave_inexistente', 0, 1, [805], [['meu', 'naoexiste.view', 0]]],
        // Matriz e setUserGrants (o estado deles é refeito a cada caso).
        9100 => ['matriz_via_grupo', 0, 1, [], []],
        9101 => ['matriz_via_usuario', 0, 1, [], []],
    ];
}

/** Grupos: id => [nome, concessões [módulo, chave, allowed]]. */
function perms_grupos(): array
{
    return [
        801 => ['Carac leitores', [
            ['documentos', 'dashboard.view', 1], ['documentos', 'documents.view', 1], ['documentos', 'indicators.view', 1],
            ['intranet', 'documents.view', 1]]],
        802 => ['Carac editores', [
            ['documentos', 'documents.view', 1], ['documentos', 'documents.create', 1], ['documentos', 'documents.edit', 1],
            ['planejamento', 'plans.view', 1]]],
        // Grupo não NEGA: allowed=0 de grupo é simplesmente ignorado.
        803 => ['Carac allowed zero', [
            ['documentos', 'documents.edit', 0], ['documentos', 'documents.delete', 0], ['rh', 'employees.view', 0]]],
        804 => ['Carac meu espaco', [['meu', 'agenda.view', 1]]],
        805 => ['Carac vazio', []],
        // Linhas que a tela nunca grava, mas o banco aceita (import, SQL à mão).
        806 => ['Carac fora do catalogo', [
            ['documentos', 'documents.fly', 1], ['documentos', 'documents.*', 1], ['documentos', '*', 1],
            ['inexistente', 'x.view', 1], ['RH', 'employees.view', 1]]],
        807 => ['Carac comissao', [['rh', 'complaints.view', 1], ['rh', 'complaints.respond', 1]]],
        900 => ['Carac matriz', []],
        901 => ['Carac heranca setUserGrants', []],
    ];
}

function perms_gravar_fixture(): void
{
    $idGrant = 50000;
    foreach (perms_grupos() as $gid => [$nome]) {
        DB::execute('INSERT INTO user_groups (id, name) VALUES (?, ?)', [$gid, $nome]);
    }
    foreach (perms_usuarios() as $uid => [$login, $admin, $ativo]) {
        DB::execute(
            'INSERT INTO users (id, name, username, email, password_hash, is_admin, active) VALUES (?, ?, ?, ?, NULL, ?, ?)',
            [$uid, 'Usuário fictício ' . $login, 'carac_' . $login, "carac_{$login}@exemplo.invalid", $admin, $ativo]
        );
    }
    foreach (perms_grupos() as $gid => [, $concessoes]) {
        foreach ($concessoes as [$mod, $chave, $allowed]) {
            DB::execute(
                "INSERT INTO permission_grants (id, subject_type, subject_id, module_slug, perm_key, allowed) VALUES (?, 'group', ?, ?, ?, ?)",
                [++$idGrant, $gid, $mod, $chave, $allowed]
            );
        }
    }
    foreach (perms_usuarios() as $uid => [, , , $grupos, $concessoes]) {
        foreach ($grupos as $gid) {
            DB::execute('INSERT INTO user_group_members (group_id, user_id) VALUES (?, ?)', [$gid, $uid]);
        }
        foreach ($concessoes as [$mod, $chave, $allowed]) {
            DB::execute(
                "INSERT INTO permission_grants (id, subject_type, subject_id, module_slug, perm_key, allowed) VALUES (?, 'user', ?, ?, ?, ?)",
                [++$idGrant, $uid, $mod, $chave, $allowed]
            );
        }
    }
}

/**
 * Linhas de permission_grants de um conjunto de sujeitos, sem id/granted_at
 * (dependem da ordem de execução e do relógio, não da regra), em ordem
 * binária estável — a collation do banco iguala 'RH' e 'rh'.
 */
function perms_linhas(string $where = '1=1', array $params = []): array
{
    $rows = DB::query(
        "SELECT subject_type, subject_id, module_slug, perm_key, allowed, granted_by FROM permission_grants WHERE {$where}",
        $params
    );
    $out = array_map(fn (array $r): array => [
        'subject_type' => $r['subject_type'], 'subject_id' => (int) $r['subject_id'], 'module_slug' => $r['module_slug'],
        'perm_key' => $r['perm_key'], 'allowed' => (int) $r['allowed'],
        'granted_by' => $r['granted_by'] === null ? null : (int) $r['granted_by'],
    ], $rows);
    usort($out, fn (array $a, array $b): int => strcmp(
        "{$a['subject_type']}|" . str_pad((string) $a['subject_id'], 10, '0', STR_PAD_LEFT) . "|{$a['module_slug']}|{$a['perm_key']}",
        "{$b['subject_type']}|" . str_pad((string) $b['subject_id'], 10, '0', STR_PAD_LEFT) . "|{$b['module_slug']}|{$b['perm_key']}"
    ));
    return $out;
}

/** Desfaz o que a matriz/setUserGrants gravou (sujeitos 9100-9199 e 900-999). */
function perms_limpar_matriz(): void
{
    DB::execute("DELETE FROM permission_grants WHERE (subject_type = 'user' AND subject_id BETWEEN 9100 AND 9199)
                    OR (subject_type = 'group' AND subject_id BETWEEN 900 AND 999)");
    DB::execute('DELETE FROM user_group_members WHERE group_id BETWEEN 900 AND 999 OR user_id BETWEEN 9100 AND 9199');
    Perms::flush();
}

/** effective() num "request" limpo, como lista ordenada de chaves. */
function perms_efetivo(int $uid, string $mod): array
{
    Perms::flush();
    return C\chaves_ordenadas(Perms::effective($uid, $mod));
}

/** Os módulos reais (os que têm module.php), em ordem alfabética. */
function perms_modulos_reais(): array
{
    $m = array_keys(Core\Modules::all());
    sort($m, SORT_STRING);
    return $m;
}

return [
    'descricao' => 'Micropermissões (Core\\Perms): catálogo e curingas, matriz módulo × preset aplicada por grupo e por '
        . 'usuário, effective() por usuário × módulo com grupos, concessões, negação, admin global e o módulo "todos", '
        . 'dependência de ordem do cache, sessão, usersWith, can/hasAny, inheritedFor e setUserGrants/setGroupGrants.',
    'banco' => true,
    'largura' => 200,

    'preparar' => function (): void {
        // Request "anônimo": nenhum usuário logado, o admin vem do banco.
        $_SESSION = [];
        perms_gravar_fixture();
        Perms::flush();
    },

    'fixtures' => function (): array {
        $usuarios = array_map(fn (array $r): array => [
            'id' => (int) $r['id'], 'username' => $r['username'], 'is_admin' => (int) $r['is_admin'], 'active' => (int) $r['active'],
        ], DB::query('SELECT id, username, is_admin, active FROM users ORDER BY id'));
        $grupos = array_map(fn (array $r): array => ['id' => (int) $r['id'], 'name' => $r['name']],
            DB::query('SELECT id, name FROM user_groups ORDER BY id'));
        $membros = array_map(fn (array $r): array => ['group_id' => (int) $r['group_id'], 'user_id' => (int) $r['user_id']],
            DB::query('SELECT group_id, user_id FROM user_group_members ORDER BY user_id, group_id'));
        return [
            'nota' => 'Estado do banco antes de cada caso (users/user_groups/user_group_members/permission_grants). '
                . 'O usuário 1 é o admin semeado pelo scripts/banco-local.php. Os casos de matriz/setUserGrants '
                . 'acrescentam linhas dos sujeitos 9100-9199 e 900-999 no "antes" e elas são apagadas depois de cada caso.',
            'users' => $usuarios,
            'user_groups' => $grupos,
            'user_group_members' => $membros,
            'permission_grants' => perms_linhas(),
        ];
    },

    'meta' => function (): array {
        $catalogo = [];
        $presets = [];
        $total = 0;
        $todos = [];
        $porModulo = [];
        $foraDePreset = [];
        foreach (perms_modulos_reais() as $mod) {
            $mf = Core\Modules::manifest($mod);
            $catalogo[$mod] = Perms::allKeys($mod);
            $porModulo[$mod] = count($catalogo[$mod]);
            $cobertas = [];
            foreach ((array) ($mf['presets'] ?? []) as $chave => $p) {
                $presets[$mod][(string) $chave] = array_values((array) ($p['keys'] ?? []));
                $total++;
                foreach (Perms::expand($mod, (array) ($p['keys'] ?? [])) as $k) {
                    $cobertas[$k] = true;
                }
            }
            // Chave do catálogo que nenhum preset concede: a matriz não a
            // exercitaria (só o bloco "chave/" exercita). Hoje é vazio porque
            // todo módulo tem um preset de administrador com '*'.
            $foraDePreset[$mod] = array_values(array_diff($catalogo[$mod], array_keys($cobertas)));
            if (!empty($mf['todos'])) {
                $todos[] = $mod;
            }
        }
        return [
            'catalogo_allKeys' => $catalogo,
            'presets' => $presets,
            'total_presets' => $total,
            'total_modulos' => count($catalogo),
            'total_chaves' => array_sum($porModulo),
            'chaves_por_modulo' => $porModulo,
            'chaves_fora_de_qualquer_preset' => $foraDePreset,
            'modulos_todos' => $todos,
            'nota' => 'catalogo_allKeys está na ordem do manifesto (é a ordem que allKeys e expand("*") devolvem). '
                . 'Os conjuntos efetivos vão para o golden como listas em ordem crescente (strcmp): effective() devolve '
                . 'um conjunto {chave: true}, sem ordem.',
        ];
    },

    'entre_casos' => function (): void {
        perms_limpar_matriz();
        $_SESSION = [];
    },

    'casos' => function (string $hoje): iterable {
        $modulosReais = perms_modulos_reais();

        // ── 1. expand: padrões degenerados ───────────────────────────────────
        $padroes = [
            'vazio' => ['documentos', []],
            'asterisco' => ['documentos', ['*']],
            'recurso_curinga' => ['documentos', ['documents.*']],
            'recurso_curinga_e_chave_avulsa' => ['documentos', ['documents.*', 'layouts.view']],
            'chave_repetida' => ['documentos', ['documents.view', 'documents.view', 'dashboard.view']],
            'ordem_preservada' => ['documentos', ['layouts.view', 'dashboard.view', 'documents.view']],
            'asterisco_depois_de_outros' => ['documentos', ['layouts.view', '*', 'chave.inexistente']],
            'asterisco_antes_de_outros' => ['documentos', ['*', 'layouts.view']],
            'chave_fora_do_catalogo' => ['documentos', ['documents.fly', 'documents.view']],
            'recurso_inexistente_curinga' => ['documentos', ['inexistente.*']],
            'ponto_asterisco_sozinho' => ['documentos', ['.*']],
            'curinga_sem_ponto' => ['documentos', ['documents*']],
            'curinga_de_acao' => ['documentos', ['*.view']],
            'curinga_em_tres_niveis' => ['documentos', ['documents.view.*']],
            'prefixo_parcial_de_recurso' => ['documentos', ['doc.*']],
            'maiusculas' => ['documentos', ['DOCUMENTS.VIEW', 'Documents.*']],
            'espaco_em_volta' => ['documentos', [' documents.view', 'documents.view ']],
            'texto_vazio' => ['documentos', ['']],
            'modulo_inexistente_asterisco' => ['inexistente', ['*']],
            'modulo_inexistente_chave' => ['inexistente', ['x.view']],
            'modulo_em_maiusculas' => ['RH', ['*']],
            'recurso_sem_acoes_view' => ['rh', ['warnings.*', 'warnings.view', 'dependents.*']],
        ];
        foreach ($padroes as $rot => [$mod, $p]) {
            yield [
                'id' => "expand/padroes/{$rot}",
                'entrada' => ['funcao' => 'Perms::expand', 'modulo' => $mod, 'padroes' => $p],
                'executar' => fn () => Perms::expand($mod, $p),
            ];
        }

        // ── 2. effective: cada usuário da fixture × cada módulo ──────────────
        foreach (perms_usuarios() as $uid => [$login]) {
            if ($uid >= 9100) {
                continue;
            }
            foreach (PERMS_MODULOS_CONSULTA as $mod) {
                yield [
                    'id' => "effective/{$uid}_{$login}/{$mod}",
                    'entrada' => ['funcao' => 'Perms::effective', 'usuario' => $uid, 'modulo' => $mod,
                        'nota' => 'request limpo (Perms::flush antes), ninguém logado'],
                    'executar' => fn () => perms_efetivo($uid, $mod),
                ];
            }
        }
        // Usuário que não existe.
        foreach (['documentos', 'meu'] as $mod) {
            yield [
                'id' => "effective/99999_inexistente/{$mod}",
                'entrada' => ['funcao' => 'Perms::effective', 'usuario' => 99999, 'modulo' => $mod],
                'executar' => fn () => perms_efetivo(99999, $mod),
            ];
        }

        // ── 3. sequências no mesmo request (cache estático) ──────────────────
        $sequencias = [
            'meu_antes_de_documentos' => [9015, ['meu', 'documentos', 'meu']],
            'documentos_antes_de_meu' => [9015, ['documentos', 'meu']],
            'rh_antes_de_meu' => [9015, ['rh', 'meu']],
            'negacoes_meu_documentos_antes' => [9013, ['documentos', 'meu']],
            'grupo_meu_sem_individual_documentos_antes' => [9021, ['documentos', 'meu']],
            'admin_documentos_antes_de_meu' => [9001, ['documentos', 'meu']],
            'leitor_meu_depois_documentos' => [9003, ['documentos', 'meu', 'intranet']],
        ];
        foreach ($sequencias as $rot => [$uid, $ordem]) {
            yield [
                'id' => "sequencia/{$rot}",
                'entrada' => ['funcao' => 'Perms::effective (várias chamadas no mesmo request)', 'usuario' => $uid, 'ordem' => $ordem],
                'executar' => function () use ($uid, $ordem): array {
                    Perms::flush();
                    $out = [];
                    foreach ($ordem as $i => $mod) {
                        $out[] = ['chamada' => $i + 1, 'modulo' => $mod, 'efetivo' => C\chaves_ordenadas(Perms::effective($uid, $mod))];
                    }
                    return $out;
                },
            ];
        }

        // ── 4. sessão: o admin do usuário LOGADO vem da sessão ───────────────
        $sessoes = [
            'logado_comum_com_flag_admin_na_sessao' => [['user_id' => 9002, 'is_global_admin' => true], 9002, 'documentos'],
            'logado_admin_do_banco_sem_flag_na_sessao' => [['user_id' => 9001], 9001, 'documentos'],
            'logado_admin_do_banco_flag_falsa' => [['user_id' => 9001, 'is_global_admin' => false], 9001, 'meu'],
            'logado_outro_consulta_admin_do_banco' => [['user_id' => 9002, 'is_global_admin' => true], 9001, 'documentos'],
            'logado_admin_consulta_comum' => [['user_id' => 9001, 'is_global_admin' => true], 9003, 'documentos'],
            'logado_inativo_admin_flag' => [['user_id' => 9011, 'is_global_admin' => true], 9011, 'rh'],
        ];
        foreach ($sessoes as $rot => [$sessao, $uid, $mod]) {
            yield [
                'id' => "sessao/{$rot}",
                'entrada' => ['funcao' => 'Perms::effective', 'sessao' => $sessao, 'usuario' => $uid, 'modulo' => $mod],
                'executar' => function () use ($sessao, $uid, $mod): array {
                    $_SESSION = $sessao;
                    try {
                        return perms_efetivo($uid, $mod);
                    } finally {
                        $_SESSION = [];
                    }
                },
            ];
        }

        // ── 5. can / hasAny ──────────────────────────────────────────────────
        $consultas = [
            [9003, 'documentos', 'documents.view'], [9003, 'documentos', 'documents.edit'], [9006, 'documentos', 'documents.view'],
            [9006, 'documentos', 'documents.edit'], [9009, 'documentos', 'documents.edit'], [9009, 'documentos', 'documents.delete'],
            [9016, 'documentos', '*'], [9016, 'documentos', 'documents.fly'], [9016, 'documentos', 'documents.view'],
            [9016, 'rh', 'employees.view'], [9016, 'RH', 'employees.view'], [9017, 'documentos', 'documents.view'],
            [9013, 'meu', 'email.enviar'], [9013, 'meu', 'email.view'], [9014, 'meu', 'agenda.view'],
            [9002, 'meu', 'assistente.usar'], [9002, 'meu', 'naoexiste.view'], [9001, 'documentos', 'documents.fly'],
            [9001, 'inexistente', 'x.view'], [9019, 'rh', 'complaints.view'], [9019, 'rh', 'complaints.create'],
            [9005, 'rh', 'my.view'], [9010, 'documentos', 'documents.view'], [99999, 'meu', 'agenda.view'],
        ];
        foreach ($consultas as [$uid, $mod, $chave]) {
            yield [
                'id' => "can/{$uid}/{$mod}/{$chave}",
                'entrada' => ['funcao' => 'Perms::can', 'usuario' => $uid, 'modulo' => $mod, 'chave' => $chave],
                'executar' => function () use ($uid, $mod, $chave): bool {
                    Perms::flush();
                    return Perms::can($uid, $mod, $chave);
                },
            ];
        }
        foreach ([9002, 9008, 9020, 9021, 9013, 9001] as $uid) {
            foreach (['documentos', 'meu', 'planejamento'] as $mod) {
                yield [
                    'id' => "hasAny/{$uid}/{$mod}",
                    'entrada' => ['funcao' => 'Perms::hasAny', 'usuario' => $uid, 'modulo' => $mod],
                    'executar' => function () use ($uid, $mod): bool {
                        Perms::flush();
                        return Perms::hasAny($uid, $mod);
                    },
                ];
            }
        }

        // ── 6. usersWith ─────────────────────────────────────────────────────
        $pares = [
            ['documentos', 'documents.view'], ['documentos', 'documents.edit'], ['documentos', 'documents.export'],
            ['documentos', 'documents.delete'], ['documentos', '*'], ['documentos', 'documents.fly'],
            ['intranet', 'documents.view'], ['planejamento', 'plans.view'], ['meu', 'agenda.view'], ['meu', 'email.enviar'],
            ['rh', 'complaints.view'], ['rh', 'employees.view'], ['RH', 'employees.view'], ['rh', 'my.view'],
            ['inexistente', 'x.view'], ['enfermagem', 'ccih.view'],
        ];
        foreach ($pares as [$mod, $chave]) {
            yield [
                'id' => "usersWith/{$mod}/{$chave}",
                'entrada' => ['funcao' => 'Perms::usersWith', 'modulo' => $mod, 'chave' => $chave,
                    'nota' => 'ids em ordem crescente: as consultas não têm ORDER BY, a ordem não é contrato'],
                'executar' => function () use ($mod, $chave): array {
                    Perms::flush();
                    $ids = Perms::usersWith($mod, $chave);
                    sort($ids);
                    return $ids;
                },
            ];
        }

        // ── 7. inheritedFor ──────────────────────────────────────────────────
        foreach ([9002, 9004, 9006, 9009, 9015, 9016, 9001] as $uid) {
            foreach (['documentos', 'meu', 'RH'] as $mod) {
                yield [
                    'id' => "inheritedFor/{$uid}/{$mod}",
                    'entrada' => ['funcao' => 'Perms::inheritedFor', 'usuario' => $uid, 'modulo' => $mod],
                    'executar' => function () use ($uid, $mod): array {
                        Perms::flush();
                        return C\chaves_ordenadas(Perms::inheritedFor($uid, $mod));
                    },
                ];
            }
        }

        // ── 8. MATRIZ módulo × preset ────────────────────────────────────────
        foreach ($modulosReais as $mod) {
            $mf = Core\Modules::manifest($mod);
            foreach ((array) ($mf['presets'] ?? []) as $preset => $def) {
                $preset = (string) $preset;
                $padroesPreset = array_values((array) ($def['keys'] ?? []));
                $efetivoTodos = function (int $uid) use ($modulosReais): array {
                    $out = [];
                    foreach ($modulosReais as $m) {
                        $out[$m] = perms_efetivo($uid, $m);
                    }
                    return $out;
                };

                // Como a tela Administração > Grupos aplica um preset.
                yield [
                    'id' => "matriz/{$mod}/{$preset}/via_grupo",
                    'entrada' => ['fluxo' => 'expand(modulo, padroes) → setGroupGrants(grupo 900) → effective(usuário 9100, cada módulo)',
                        'modulo' => $mod, 'preset' => $preset, 'padroes' => $padroesPreset,
                        'usuario' => 9100, 'grupos_do_usuario' => [900]],
                    'antes' => fn () => DB::execute('INSERT INTO user_group_members (group_id, user_id) VALUES (900, 9100)'),
                    'executar' => function () use ($mod, $padroesPreset, $efetivoTodos): array {
                        $chaves = Perms::expand($mod, $padroesPreset);
                        Perms::setGroupGrants(900, $mod, $chaves, null);
                        return ['expandido' => $chaves, 'efetivo' => $efetivoTodos(9100)];
                    },
                ];

                // Como o scripts/migrate_role_grants.php aplica um preset.
                yield [
                    'id' => "matriz/{$mod}/{$preset}/via_usuario",
                    'entrada' => ['fluxo' => 'expand(modulo, padroes) → setUserGrants(usuário 9101, sem grupos) → effective(9101, cada módulo)',
                        'modulo' => $mod, 'preset' => $preset, 'padroes' => $padroesPreset,
                        'usuario' => 9101, 'grupos_do_usuario' => []],
                    'executar' => function () use ($mod, $padroesPreset, $efetivoTodos): array {
                        $chaves = Perms::expand($mod, $padroesPreset);
                        Perms::setUserGrants(9101, $mod, $chaves, null);
                        return ['expandido' => $chaves, 'efetivo' => $efetivoTodos(9101)];
                    },
                    'observar' => fn () => ['linhas_gravadas' => perms_linhas("subject_type = 'user' AND subject_id = 9101")],
                ];
            }
        }

        // ── 8b. CHAVE A CHAVE: cada uma das chaves dos module.php ───────────
        // A matriz acima cobre todas as chaves, mas em bloco (o preset de
        // administrador é '*'). Aqui cada chave passa SOZINHA pelos três
        // caminhos que a gravam: concessão de grupo, concessão individual e
        // negação individual sobre o grupo. Uma chave que o porte escreva
        // diferente (ou esqueça no catálogo) aparece pelo nome no diff.
        foreach ($modulosReais as $mod) {
            foreach (Perms::allKeys($mod) as $chave) {
                yield [
                    'id' => "chave/{$mod}/{$chave}",
                    'entrada' => [
                        'fluxo' => '1) setGroupGrants(900, modulo, [chave]) → effective(9100, membro do 900); '
                            . '2) setUserGrants(9101, modulo, [chave]) → effective(9101), can(9101); '
                            . '3) setUserGrants(9100, modulo, []) (desmarca o herdado → negação individual) → effective(9100), can(9100)',
                        'modulo' => $mod, 'chave' => $chave,
                    ],
                    'antes' => fn () => DB::execute('INSERT INTO user_group_members (group_id, user_id) VALUES (900, 9100)'),
                    'executar' => function () use ($mod, $chave): array {
                        Perms::setGroupGrants(900, $mod, [$chave], null);
                        $grupo = perms_efetivo(9100, $mod);
                        Perms::setUserGrants(9101, $mod, [$chave], null);
                        $usuario = perms_efetivo(9101, $mod);
                        Perms::flush();
                        $podeUsuario = Perms::can(9101, $mod, $chave);
                        Perms::setUserGrants(9100, $mod, [], null);
                        $negado = perms_efetivo(9100, $mod);
                        Perms::flush();
                        $podeNegado = Perms::can(9100, $mod, $chave);
                        return [
                            'efetivo_via_grupo' => $grupo,
                            'efetivo_via_usuario' => $usuario, 'can_via_usuario' => $podeUsuario,
                            'efetivo_com_negacao' => $negado, 'can_com_negacao' => $podeNegado,
                        ];
                    },
                ];
            }
        }

        // ── 8c. catalog / grantsOf / groupIdsOf / isGlobalAdmin ─────────────
        // catalog() é o que a tela de permissões desenha (rótulos inclusos):
        // o porte precisa dos mesmos recursos, ações e rótulos.
        foreach ([...$modulosReais, 'inexistente', 'RH'] as $mod) {
            yield [
                'id' => "catalog/{$mod}",
                'entrada' => ['funcao' => 'Perms::catalog', 'modulo' => $mod],
                'executar' => fn () => Perms::catalog($mod),
            ];
        }
        foreach ([['user', 9006], ['user', 9014], ['user', 9017], ['user', 9002], ['group', 801], ['group', 803],
                  ['group', 806], ['group', 99999], ['user', 99999]] as [$tipo, $sid]) {
            yield [
                'id' => "grantsOf/{$tipo}/{$sid}",
                'entrada' => ['funcao' => 'Perms::grantsOf', 'tipo' => $tipo, 'id' => $sid],
                'executar' => fn () => Perms::grantsOf($tipo, $sid),
            ];
        }
        foreach ([9002, 9004, 9015, 9012, 99999] as $uid) {
            yield [
                'id' => "groupIdsOf/{$uid}",
                'entrada' => ['funcao' => 'Perms::groupIdsOf', 'usuario' => $uid,
                    'nota' => 'ids em ordem crescente: a consulta não tem ORDER BY, a ordem não é contrato'],
                'executar' => function () use ($uid): array {
                    Perms::flush();
                    $ids = Perms::groupIdsOf($uid);
                    sort($ids);
                    return $ids;
                },
            ];
        }
        $admins = [
            'admin_ativo' => [[], 9001], 'admin_inativo' => [[], 9011], 'comum' => [[], 9002], 'inexistente' => [[], 99999],
            'logado_comum_com_flag' => [['user_id' => 9002, 'is_global_admin' => true], 9002],
            'logado_admin_sem_flag' => [['user_id' => 9001], 9001],
            'logado_outro_consulta_admin' => [['user_id' => 9002, 'is_global_admin' => true], 9001],
        ];
        foreach ($admins as $rot => [$sessao, $uid]) {
            yield [
                'id' => "isGlobalAdmin/{$rot}",
                'entrada' => ['funcao' => 'Perms::isGlobalAdmin', 'sessao' => $sessao, 'usuario' => $uid],
                'executar' => function () use ($sessao, $uid): bool {
                    $_SESSION = $sessao;
                    try {
                        Perms::flush();
                        return Perms::isGlobalAdmin($uid);
                    } finally {
                        $_SESSION = [];
                    }
                },
            ];
        }

        // ── 9. setUserGrants / setGroupGrants ────────────────────────────────
        $heranca = function (): void {
            DB::execute('INSERT INTO user_group_members (group_id, user_id) VALUES (901, 9101)');
            DB::execute("INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
                         VALUES ('group', 901, 'documentos', 'documents.view', 1), ('group', 901, 'documentos', 'documents.edit', 1),
                                ('group', 901, 'meu', 'agenda.view', 1)");
            // Uma linha individual antiga, que setUserGrants tem de substituir.
            DB::execute("INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed, granted_by)
                         VALUES ('user', 9101, 'documentos', 'layouts.delete', 1, 1), ('user', 9101, 'rh', 'my.view', 1, 1)");
        };
        $estadoHeranca = fn () => ['linhas_gravadas' => perms_linhas(
            "(subject_type = 'user' AND subject_id = 9101) OR (subject_type = 'group' AND subject_id = 901)"
        )];
        $todasMeu = Perms::allKeys('meu');
        $casosSet = [
            'documentos_quer_view_e_export_herda_view_e_edit' => ['documentos', ['documents.view', 'documents.export']],
            'documentos_quer_nada_herda_view_e_edit' => ['documentos', []],
            'documentos_quer_exatamente_o_herdado' => ['documentos', ['documents.edit', 'documents.view']],
            'documentos_chaves_invalidas_e_repetidas' => ['documentos', ['documents.export', 'documents.export', 'documents.fly', '*', '']],
            'meu_todas_menos_email_enviar' => ['meu', array_values(array_diff($todasMeu, ['email.enviar']))],
            'meu_nenhuma' => ['meu', []],
            'meu_todas' => ['meu', $todasMeu],
            'modulo_inexistente' => ['inexistente', ['x.view']],
        ];
        foreach ($casosSet as $rot => [$mod, $quer]) {
            yield [
                'id' => "setUserGrants/{$rot}",
                'entrada' => ['funcao' => 'Perms::setUserGrants', 'usuario' => 9101, 'modulo' => $mod, 'marcadas' => $quer, 'por' => 7,
                    'estado_antes' => 'usuário 9101 no grupo 901 (documentos: documents.view, documents.edit; meu: agenda.view) e '
                        . 'com linhas individuais antigas documentos/layouts.delete=1 e rh/my.view=1'],
                'antes' => $heranca,
                'executar' => function () use ($mod, $quer): array {
                    Perms::setUserGrants(9101, $mod, $quer, 7);
                    return ['efetivo' => perms_efetivo(9101, $mod), 'efetivo_rh' => perms_efetivo(9101, 'rh')];
                },
                'observar' => $estadoHeranca,
            ];
        }
        $casosGrupo = [
            'chaves_invalidas_repetidas_e_vazias' => ['documentos', ['documents.view', 'documents.view', 'documents.fly', '*', '', 'layouts.*']],
            'lista_vazia_apaga_o_modulo' => ['documentos', []],
            'modulo_inexistente' => ['inexistente', ['x.view']],
        ];
        foreach ($casosGrupo as $rot => [$mod, $chaves]) {
            yield [
                'id' => "setGroupGrants/{$rot}",
                'entrada' => ['funcao' => 'Perms::setGroupGrants', 'grupo' => 901, 'modulo' => $mod, 'chaves' => $chaves, 'por' => null,
                    'estado_antes' => 'o mesmo de setUserGrants (grupo 901 com 3 concessões)'],
                'antes' => $heranca,
                'executar' => function () use ($mod, $chaves): array {
                    Perms::setGroupGrants(901, $mod, $chaves, null);
                    return ['efetivo_do_membro_9101' => perms_efetivo(9101, $mod)];
                },
                'observar' => $estadoHeranca,
            ];
        }
    },
];
