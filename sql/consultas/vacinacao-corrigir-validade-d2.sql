-- ============================================================================
--  OPCIONAL (decisão 19 do relatório: "fica a seu critério") — recalcula as
--  validades de vacina gravadas pelo código antigo com o ESTOURO DE MÊS (item
--  D2 de docs/analise-comportamentos-legado.md): dose em 29/02 com reforço de
--  12 meses gravada até 01/03 em vez de 28/02; reforço de 1, 3 ou 6 meses em
--  dose dos dias 29 a 31. A diferença é de 1 a 3 dias a MAIS; não há risco em
--  deixar como está. Passo a passo em docs/correcoes-vacinacao-producao.md.
--
--  Só toca registros cuja validade é EXATAMENTE a do estouro (aplicação +
--  N meses do catálogo transbordando para o mês seguinte). Validade digitada
--  à mão ("Validade (se diferente)"), reforço trocado no catálogo depois da
--  dose ou data inválida ficam fora. A regra nova é a do DATE_ADD(...,
--  INTERVAL N MONTH) do MariaDB, a mesma de Vaccine::addMonths.
--
--  Como rodar (no cliente interativo, NÃO com "mariadb banco < arquivo"):
--    1. rode o bloco A e confira a lista;
--    2. rode o bloco B: ele abre uma transação, corrige e mostra o resultado;
--    3. se estiver certo, digite COMMIT; se não, ROLLBACK.
--  Rodado inteiro com "mariadb banco < arquivo", a conexão fecha sem COMMIT e
--  o MariaDB desfaz a transação: nada é gravado.
--
--  Antes: backup do banco (o backup diário do Unificar serve).
-- ============================================================================

-- A) Conferência (somente leitura): o que seria corrigido.
SELECT r.id AS registro_id, r.employee_id, v.`key`, r.applied_at,
       r.valid_until AS validade_gravada,
       DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH) AS validade_nova
  FROM rh_employee_vaccines r
  JOIN rh_vaccines v ON v.id = r.vaccine_id
 WHERE r.kind = 'dose' AND v.booster_months > 0
   AND r.applied_at IS NOT NULL AND r.valid_until IS NOT NULL AND DAY(r.applied_at) > 0
   AND DAY(r.applied_at) > DAY(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH))
   AND r.valid_until = DATE_ADD(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH),
                                INTERVAL (DAY(r.applied_at) - DAY(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH))) DAY)
 ORDER BY r.applied_at;

-- B) Correção, numa transação que só vale com COMMIT digitado.
START TRANSACTION;

UPDATE rh_employee_vaccines r
  JOIN rh_vaccines v ON v.id = r.vaccine_id
   SET r.valid_until = DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH)
 WHERE r.kind = 'dose' AND v.booster_months > 0
   AND r.applied_at IS NOT NULL AND r.valid_until IS NOT NULL AND DAY(r.applied_at) > 0
   AND DAY(r.applied_at) > DAY(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH))
   AND r.valid_until = DATE_ADD(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH),
                                INTERVAL (DAY(r.applied_at) - DAY(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH))) DAY);

SELECT ROW_COUNT() AS registros_corrigidos;

-- Repetir o bloco A agora deve devolver zero linhas. Confira e digite:
--   COMMIT;     (grava)    ou    ROLLBACK;   (desfaz)
