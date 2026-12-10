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
--  Como rodar: no cliente interativo do MariaDB, a partir da pasta do
--  Unificar (NÃO com "mariadb banco < arquivo"):
--      mariadb <banco>
--      source sql/consultas/vacinacao-corrigir-validade-d2.sql
--  (ou cole o arquivo INTEIRO, como está, sem tirar nada). Ele mostra a lista
--  (bloco A), abre uma transação, corrige e mostra quantos mudou (bloco B) e
--  confere de novo (bloco C, tem de dar zero). Então digite COMMIT; para
--  gravar ou ROLLBACK; para desfazer. Fechar o cliente sem COMMIT desfaz
--  tudo. Rodado com "mariadb banco < arquivo", a conexão fecha sem COMMIT e
--  nada é gravado. A UPDATE só grava dentro da transação (@@in_transaction):
--  colada sozinha, sem o START TRANSACTION, ela muda 0 registros.
--
--  UM ARQUIVO DE CORREÇÃO POR VEZ: termine este com COMMIT ou ROLLBACK antes
--  de rodar outro (datas-corrigir-revisao-documentos.sql,
--  datas-corrigir-periodo-ferias.sql): o START TRANSACTION do próximo GRAVA o
--  que este deixou aberto (COMMIT implícito do MariaDB).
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
   SET r.valid_until = DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH),
       r.updated_at = r.updated_at
 WHERE @@in_transaction = 1
   AND r.kind = 'dose' AND v.booster_months > 0
   AND r.applied_at IS NOT NULL AND r.valid_until IS NOT NULL AND DAY(r.applied_at) > 0
   AND DAY(r.applied_at) > DAY(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH))
   AND r.valid_until = DATE_ADD(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH),
                                INTERVAL (DAY(r.applied_at) - DAY(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH))) DAY);

SELECT ROW_COUNT() AS registros_corrigidos, @@in_transaction AS transacao_aberta;

-- C) Conferência depois da correção (ainda dentro da transação): tem de dar 0.
SELECT COUNT(*) AS ainda_com_estouro
  FROM rh_employee_vaccines r
  JOIN rh_vaccines v ON v.id = r.vaccine_id
 WHERE r.kind = 'dose' AND v.booster_months > 0
   AND r.applied_at IS NOT NULL AND r.valid_until IS NOT NULL AND DAY(r.applied_at) > 0
   AND DAY(r.applied_at) > DAY(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH))
   AND r.valid_until = DATE_ADD(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH),
                                INTERVAL (DAY(r.applied_at) - DAY(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH))) DAY);

-- Confira e digite:
--   COMMIT;     (grava)    ou    ROLLBACK;   (desfaz)
