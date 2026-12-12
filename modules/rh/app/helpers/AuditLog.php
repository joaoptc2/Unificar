<?php
/**
 * AuditLog — adaptador do log de auditoria unificado (Core\Audit).
 * Grava na tabela global `audit_log` com module = 'rh'.
 * Mantém a assinatura legada (old/new data serializados em `details`).
 *
 * Cadastro de pessoas (funcionários): use AuditLog::campos(), nunca old/new.
 * A linha inteira do funcionário (nome, CPF, nascimento, contato, endereço)
 * ia para `details` e sobrevivia à anonimização LGPD. A auditoria do RH
 * segue o resto do sistema: só ids, a ação e os NOMES dos campos.
 */
class AuditLog
{
    public static function log(
        string $action,
        ?string $tableName = null,
        ?int $recordId = null,
        ?array $oldData = null,
        ?array $newData = null
    ): void {
        $details = null;
        if ($oldData !== null || $newData !== null) {
            $details = [];
            if ($oldData !== null) $details['old'] = $oldData;
            if ($newData !== null) $details['new'] = $newData;
        }

        Core\Audit::log(
            $action,
            $tableName,
            $recordId !== null ? (string)$recordId : null,
            $details,
            Session::userId(),
            'rh'
        );
    }

    /**
     * Auditoria só com ids (LGPD): a ação, o registro e os NOMES dos campos
     * tocados — nunca os valores. `$extra` leva só ids ou códigos (nada
     * digitado sobre a pessoa).
     *
     * @param string[] $campos
     * @param array<string,int|string|null> $extra
     */
    public static function campos(string $action, string $tableName, int $recordId, array $campos, array $extra = []): void
    {
        $details = $extra;
        if ($campos) {
            $details['campos'] = array_values(array_unique(array_map('strval', $campos)));
        }
        Core\Audit::log($action, $tableName, (string)$recordId, $details ?: null, Session::userId(), 'rh');
    }

    /** Nomes dos campos de $new preenchidos (cadastro). */
    public static function camposPreenchidos(array $new): array
    {
        return array_keys(array_filter($new, fn ($v) => self::normalizar($v) !== ''));
    }

    /**
     * Nomes dos campos de $new cujo valor difere de $old. Vazio, NULL e 0
     * contam como o mesmo "sem valor" (o formulário manda 0 no select vazio
     * e o banco devolve NULL).
     */
    public static function camposAlterados(array $old, array $new): array
    {
        $alterados = [];
        foreach ($new as $campo => $valor) {
            if (self::normalizar($old[$campo] ?? null) !== self::normalizar($valor)) {
                $alterados[] = (string)$campo;
            }
        }
        return $alterados;
    }

    private static function normalizar($v): string
    {
        if ($v === null || $v === false || $v === 0 || $v === '0') return '';
        return is_scalar($v) ? trim((string)$v) : (string)json_encode($v);
    }
}
