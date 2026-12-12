<?php
/**
 * Lgpd — utilitários para suporte a LGPD/GDPR.
 *
 * Anonimização preserva o registro (para fins de auditoria/estatística), mas
 * apaga PII: nome, CPF, contato, endereço, foto, observações e arquivos
 * relacionados (documentos, atestados).
 */
class Lgpd
{
    /** Colunas de rh_employees que a anonimização apaga ou substitui (auditoria só com os nomes). */
    public const CAMPOS_ANONIMIZADOS = [
        'full_name', 'cpf', 'email', 'phone',
        'address_street', 'address_number', 'address_complement', 'address_neighborhood',
        'address_city', 'address_state', 'address_zip',
        'regional_council', 'council_number', 'notes', 'photo',
    ];

    /** Título do vencimento do conselho depois da anonimização (sem conselho nem número). */
    public const TITULO_CONSELHO_ANONIMIZADO = 'Conselho Regional';

    /**
     * Tira o conselho e o número do conselho do vencimento e da agenda de um
     * funcionário (anonimização; também usado por scripts/rh-auditoria-reescrever.php
     * para quem já foi anonimizado, sem o número, que a ficha já apagou).
     * Devolve quantas linhas mudaram.
     */
    public static function limparConselho(PDO $db, int $employeeId, string $numero = ''): int
    {
        $n = 0;
        $st = $db->prepare("UPDATE rh_expirations SET title = ? WHERE employee_id = ? AND type = 'conselho_regional' AND title <> ?");
        $st->execute([self::TITULO_CONSELHO_ANONIMIZADO, $employeeId, self::TITULO_CONSELHO_ANONIMIZADO]);
        $n += $st->rowCount();
        $numero = trim($numero);
        if (mb_strlen($numero) >= 3) {
            foreach (['rh_expirations', 'rh_schedules'] as $tabela) {
                $st = $db->prepare(
                    "UPDATE {$tabela} SET title = TRIM(REPLACE(title, ?, '')), description = REPLACE(description, ?, '[anonimizado]')
                      WHERE employee_id = ? AND (INSTR(title, ?) > 0 OR INSTR(COALESCE(description, ''), ?) > 0)"
                );
                $st->execute([$numero, $numero, $employeeId, $numero, $numero]);
                $n += $st->rowCount();
            }
        }
        // A agenda repete o título do vencimento ("Vencimento: <título>").
        $st = $db->prepare(
            "UPDATE rh_schedules s JOIN rh_expirations e ON e.id = s.expiration_id
                SET s.title = CONCAT('Vencimento: ', e.title)
              WHERE e.employee_id = ? AND e.type = 'conselho_regional' AND s.title <> CONCAT('Vencimento: ', e.title)"
        );
        $st->execute([$employeeId]);
        return $n + $st->rowCount();
    }

    /**
     * Anonimiza um funcionário desligado: substitui PII por placeholders e
     * remove arquivos sensíveis. Marca `anonymized_at`.
     */
    public static function anonymizeEmployee(int $employeeId): bool
    {
        $db = Database::getInstance();
        $stmt = $db->prepare('SELECT * FROM rh_employees WHERE id = ?');
        $stmt->execute([$employeeId]);
        $emp = $stmt->fetch();
        if (!$emp) return false;

        if (!empty($emp['anonymized_at'])) return true;

        $db->beginTransaction();
        try {
            // Substitui PII.
            $placeholderName = 'Funcionário Anonimizado #' . $employeeId;
            $placeholderCpf  = sprintf('00000000%03d', $employeeId % 1000);

            $stmt = $db->prepare(
                'UPDATE rh_employees SET
                    full_name = ?, cpf = ?, email = NULL, phone = NULL,
                    address_street = NULL, address_number = NULL, address_complement = NULL,
                    address_neighborhood = NULL, address_city = NULL, address_state = NULL, address_zip = NULL,
                    regional_council = NULL, council_number = NULL,
                    notes = NULL, photo = NULL,
                    anonymized_at = NOW()
                 WHERE id = ?'
            );
            $stmt->execute([$placeholderName, $placeholderCpf, $employeeId]);

            // O cadastro copiou o conselho e o número dele para o título do
            // vencimento automático ("Conselho Regional — COREN 123456") e para a
            // agenda que o espelha (ExpirationController::syncToSchedule): os dois
            // campos que acabaram de sair da ficha. O título vira o genérico, e o
            // número sai de qualquer outro vencimento ou compromisso da pessoa.
            self::limparConselho($db, $employeeId, (string)($emp['council_number'] ?? ''));

            // Apaga foto.
            if (!empty($emp['photo'])) Upload::delete($emp['photo']);

            // Remove e apaga documentos.
            $docs = $db->prepare('SELECT id, file_path FROM rh_employee_documents WHERE employee_id = ?');
            $docs->execute([$employeeId]);
            foreach ($docs->fetchAll() as $d) {
                if ($d['file_path']) Upload::delete($d['file_path']);
            }
            $db->prepare('DELETE FROM rh_employee_documents WHERE employee_id = ?')->execute([$employeeId]);

            // Remove e apaga atestados (mantém só agregados estatísticos).
            $certs = $db->prepare('SELECT id, file_path FROM rh_medical_certificates WHERE employee_id = ?');
            $certs->execute([$employeeId]);
            foreach ($certs->fetchAll() as $c) {
                if ($c['file_path']) Upload::delete($c['file_path']);
            }
            // Mantém o registro do atestado mas remove dados sensíveis (CID, médico).
            $db->prepare(
                'UPDATE rh_medical_certificates
                 SET cid = NULL, doctor_name = NULL, doctor_crm = NULL, notes = NULL, file_path = NULL
                 WHERE employee_id = ?'
            )->execute([$employeeId]);

            // Vacinas: apaga comprovantes e dados identificáveis (lote/notas),
            // mantendo doses/datas para a estatística ocupacional; fecha e
            // limpa as solicitações.
            $vac = $db->prepare('SELECT id, file_path FROM rh_employee_vaccines WHERE employee_id = ?');
            $vac->execute([$employeeId]);
            foreach ($vac->fetchAll() as $v) {
                if ($v['file_path']) Upload::delete($v['file_path']);
            }
            $db->prepare('UPDATE rh_employee_vaccines SET file_path = NULL, file_original_name = NULL, batch = NULL, manufacturer = NULL, notes = NULL, reason = NULL WHERE employee_id = ?')
               ->execute([$employeeId]);
            $db->prepare("UPDATE rh_vaccine_requests SET message = NULL, employee_note = NULL,
                    status = CASE WHEN status IN ('aberta','enviada') THEN 'cancelada' ELSE status END,
                    closed_at = COALESCE(closed_at, NOW()) WHERE employee_id = ?")
               ->execute([$employeeId]);

            // Anonimiza histórico (mantém datas e tipos).
            $db->prepare(
                "UPDATE rh_employee_records
                 SET description = CONCAT('[anonimizado] ', record_type),
                     old_value = NULL, new_value = NULL
                 WHERE employee_id = ?"
            )->execute([$employeeId]);

            // Usuário global vinculado (login = CPF, nome, e-mail): desativa e
            // anonimiza — o ex-funcionário não pode continuar entrando no portal
            // (administradores globais só são desativados manualmente).
            $userStmt = $db->prepare('SELECT u.id, u.is_admin FROM rh_user_profile p JOIN users u ON u.id = p.user_id WHERE p.employee_id = ?');
            $userStmt->execute([$employeeId]);
            $user = $userStmt->fetch();
            if ($user && empty($user['is_admin'])) {
                $db->prepare(
                    'UPDATE users SET active = 0, name = ?, username = ?, email = ?, force_password_change = 1 WHERE id = ?'
                )->execute([$placeholderName, 'anon_' . $employeeId . '_' . (int)$user['id'], 'anon_' . $employeeId . '_' . (int)$user['id'] . EmployeeAccess::NO_EMAIL_DOMAIN, (int)$user['id']]);
            }

            $db->commit();
            if ($user && empty($user['is_admin'])) {
                Core\Audit::log('employee_access.anonymize', 'users', (string)$user['id'], ['employee_id' => $employeeId], null, 'rh');
            }
            // Só os nomes dos campos apagados: gravar a linha antiga aqui
            // guardava na auditoria exatamente o que a anonimização apaga.
            AuditLog::campos('lgpd_anonymize', 'employees', $employeeId, self::CAMPOS_ANONIMIZADOS);
            return true;
        } catch (\Throwable $e) {
            $db->rollBack();
            error_log('Lgpd::anonymizeEmployee falhou: ' . $e->getMessage());
            return false;
        }
    }

    /**
     * Remove um candidato e seu currículo (direito ao esquecimento).
     */
    public static function deleteCandidate(int $candidateId): bool
    {
        $db = Database::getInstance();
        $stmt = $db->prepare('SELECT id, resume_path FROM rh_candidates WHERE id = ?');
        $stmt->execute([$candidateId]);
        $c = $stmt->fetch();
        if (!$c) return false;

        if (!empty($c['resume_path'])) Upload::delete($c['resume_path']);
        $db->prepare('DELETE FROM rh_candidates WHERE id = ?')->execute([$candidateId]);
        AuditLog::log('lgpd_delete_candidate', 'candidates', $candidateId);
        return true;
    }
}
