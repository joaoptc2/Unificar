<?php
/**
 * Reescreve a auditoria antiga do cadastro de funcionários do RH para só
 * ids e nomes de campos (correção urgente U2 da migração total, 12/12/2026).
 *
 * Até a correção, cadastrar, editar, excluir e anonimizar (LGPD) um
 * funcionário gravava em audit_log a linha inteira ({"old": ..., "new": ...},
 * com nome, CPF, nascimento, telefone, e-mail e endereço), e a troca de CPF
 * gravava o antigo e o novo (employee_access.rename). Em volta da ficha, o
 * mesmo com texto sobre a pessoa: a edição de vencimento (o título do
 * vencimento do conselho leva o número do conselho), o cadastro de férias
 * (observações) e o de pontos (motivo). O código novo grava {"campos": [...]};
 * este script deixa as linhas já gravadas no mesmo formato:
 *
 *   employees create          → {"campos": [campos preenchidos]}
 *   employees update          → {"campos": [campos que mudaram]}
 *   employees lgpd_anonymize  → {"campos": [campos que a anonimização apaga]}
 *   employees delete          → NULL (o id do funcionário já está em entity_id)
 *   employee_access.rename    → {"employee_id": N, "campos": ["username"]}
 *   expirations update        → {"employee_id": N, "campos": [campos que mudaram]}
 *   vacations create, employee_scores create
 *                             → {"employee_id": N, "campos": [campos preenchidos]}
 *   detalhe ilegível (JSON cortado) → NULL
 *
 * Ação, entidade, ids, usuário, IP e data ficam como estavam.
 *
 * E, para quem JÁ foi anonimizado pela rotina antiga: o vencimento do
 * conselho (e o compromisso que o espelha na agenda) ainda tem no título o
 * conselho e o número, que a ficha já apagou. O título vira "Conselho
 * Regional" (Lgpd::limparConselho, o mesmo da anonimização de agora).
 *
 * Uso:
 *   php scripts/rh-auditoria-reescrever.php            SOMENTE LEITURA:
 *        contagens por ação e os ids das linhas de audit_log;
 *   php scripts/rh-auditoria-reescrever.php --aplicar  reescreve, numa
 *        transação (todas ou nenhuma).
 *
 * Antes de --aplicar: backup do banco. Saída só com contagens e ids (LGPD):
 * nunca o conteúdo de `details`. Rodar de novo não muda nada. O banco é o do
 * config (o mesmo do portal). A contagem também está em
 * sql/consultas/rh-auditoria-producao.sql (bloco 1).
 */

declare(strict_types=1);

require __DIR__ . '/_cli.php';
require dirname(__DIR__) . '/core/bootstrap.php';
require_once dirname(__DIR__) . '/modules/rh/app/helpers/Autoloader.php';
Autoloader::register();

use Core\DB;

$aplicar = false;
foreach (array_slice($argv, 1) as $a) {
    if ($a === '--aplicar') {
        $aplicar = true;
    } else {
        fwrite(STDERR, "Opção desconhecida: {$a}\nUso: php scripts/rh-auditoria-reescrever.php [--aplicar]\n");
        exit(2);
    }
}

/** As linhas com dado pessoal (o mesmo critério do bloco 1 da consulta de produção). */
function rh_aud_linhas(bool $travar = false): array
{
    return DB::query(
        "SELECT id, action, entity, details FROM audit_log
          WHERE module = 'rh'
            AND details IS NOT NULL
            AND (
                 ((   (entity = 'employees' AND action IN ('create', 'update', 'delete', 'lgpd_anonymize'))
                   OR (entity = 'expirations' AND action = 'update')
                   OR (entity IN ('vacations', 'employee_scores') AND action = 'create'))
                  AND (JSON_VALID(details) = 0 OR JSON_CONTAINS_PATH(details, 'one', '$.old', '$.new')))
              OR (action = 'employee_access.rename'
                  AND (JSON_VALID(details) = 0 OR JSON_CONTAINS_PATH(details, 'one', '$.from', '$.to')))
            )
          ORDER BY id" . ($travar ? ' FOR UPDATE' : '')
    );
}

/** Vencimentos do conselho de funcionários já anonimizados ainda com conselho/número no título (bloco 4 da consulta). */
function rh_aud_conselhos(): array
{
    return DB::query(
        "SELECT x.id, x.employee_id FROM rh_expirations x
           JOIN rh_employees e ON e.id = x.employee_id
          WHERE e.anonymized_at IS NOT NULL AND x.type = 'conselho_regional'
            AND (x.title <> ? OR EXISTS (SELECT 1 FROM rh_schedules s
                                          WHERE s.expiration_id = x.id AND s.title <> CONCAT('Vencimento: ', ?)))
          ORDER BY x.id",
        [Lgpd::TITULO_CONSELHO_ANONIMIZADO, Lgpd::TITULO_CONSELHO_ANONIMIZADO]
    );
}

/** O detalhe novo (só ids e nomes de campos), ou null. */
function rh_aud_novo(array $l): ?string
{
    $d = json_decode((string) $l['details'], true);
    if (!is_array($d)) {
        return null; // cortado ou ilegível: não há como separar nomes de valores
    }
    if ($l['action'] === 'employee_access.rename') {
        $n = [];
        if (isset($d['employee_id']) && is_numeric($d['employee_id'])) {
            $n['employee_id'] = (int) $d['employee_id'];
        }
        $n['campos'] = ['username'];
        return json_encode($n, JSON_UNESCAPED_UNICODE);
    }
    $old = is_array($d['old'] ?? null) ? $d['old'] : null;
    $new = is_array($d['new'] ?? null) ? $d['new'] : null;
    $campos = match ($l['action']) {
        'create'         => $new !== null ? AuditLog::camposPreenchidos($new) : [],
        'update'         => ($old !== null && $new !== null)
                                ? AuditLog::camposAlterados($old, $new)
                                : array_map('strval', array_keys($new ?? $old ?? [])),
        'lgpd_anonymize' => Lgpd::CAMPOS_ANONIMIZADOS,
        default          => [], // delete: o id já está em entity_id
    };
    // Fora da ficha (vencimento, férias, pontos), o id do funcionário fica: é id, não dado.
    $novo = [];
    $func = $new['employee_id'] ?? $old['employee_id'] ?? null;
    if ($l['entity'] !== 'employees' && is_numeric($func)) {
        $novo['employee_id'] = (int) $func;
    }
    if ($campos) {
        $novo['campos'] = array_values($campos);
    }
    return $novo ? json_encode($novo, JSON_UNESCAPED_UNICODE) : null;
}

/** Ids em linhas de até ~100 caracteres. */
function rh_aud_ids(array $ids): string
{
    return '      ' . wordwrap(implode(', ', $ids), 100, "\n      ");
}

// Banco errado ou sem as tabelas: diz o motivo e sai com erro (antes: rc 255
// sem mensagem nenhuma no terminal, só no php_errors.log). Nada foi gravado.
set_exception_handler(function (\Throwable $e): void {
    fwrite(STDERR, "Erro: não foi possível ler o banco ou gravar nele (" . $e->getMessage() . "). Nada foi gravado.\n");
    exit(1);
});

$linhas = rh_aud_linhas();
$conselhos = rh_aud_conselhos();
$porAcao = [];
foreach ($linhas as $l) {
    $porAcao[(string) $l['action']][] = (int) $l['id'];
}
ksort($porAcao);

echo "Auditoria do RH com dado pessoal (cadastro de funcionários e em volta dele): " . count($linhas) . " linha(s).\n";
foreach ($porAcao as $acao => $ids) {
    printf("  %-24s %5d  ids de audit_log:\n%s\n", $acao, count($ids), rh_aud_ids($ids));
}
echo "Vencimentos do conselho de funcionários já anonimizados com conselho/número no título: " . count($conselhos) . ".\n";
if ($conselhos) {
    echo "  ids de rh_expirations:\n" . rh_aud_ids(array_map(fn ($c) => (int) $c['id'], $conselhos)) . "\n";
}

if (!$aplicar) {
    echo ($linhas || $conselhos)
        ? "\nNada foi gravado. Para reescrever (só ids e nomes de campos; título genérico), depois do backup: --aplicar\n"
        : "\nNada a fazer.\n";
    exit(0);
}
if (!$linhas && !$conselhos) {
    echo "\nNada a fazer.\n";
    exit(0);
}

[$feitas, $titulos] = DB::transaction(function (): array {
    $n = 0;
    foreach (rh_aud_linhas(true) as $l) {
        $n += DB::execute(
            'UPDATE audit_log SET details = ? WHERE id = ? AND details = ?',
            [rh_aud_novo($l), (int) $l['id'], (string) $l['details']]
        );
    }
    $t = 0;
    foreach (array_unique(array_map(fn ($c) => (int) $c['employee_id'], rh_aud_conselhos())) as $func) {
        $t += Lgpd::limparConselho(DB::pdo(), $func);
    }
    return [$n, $t];
});

echo "\nReescritas: {$feitas} linha(s) de audit_log; títulos de vencimento/agenda trocados: {$titulos}."
   . " Rode a consulta (blocos 1, 2 e 4) ou este script de novo: deve dar 0.\n";
