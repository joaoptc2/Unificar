-- ============================================================================
--  022 — RH/Vacinas: calendário por dose, sorologia obrigatória e esquema
--  anterior completo (itens V1, V7, V10, V13 e V14 de
--  docs/analise-comportamentos-legado.md)
--
--  CALENDÁRIO POR DOSE (rh_vaccines, V1/V10)
--    Um prazo único (next_dose_days) não descreve esquemas de intervalos
--    desiguais: a 3ª dose de hepatite B era cobrada 30 dias depois da 2ª e a
--    de HPV 60 dias depois, antes do intervalo mínimo. Três listas de dias,
--    uma posição por dose (a 1ª é a 1ª dose), editáveis no catálogo:
--      dose_schedule_days        dia RECOMENDADO de cada dose, contado da 1ª
--      dose_min_gap_days         intervalo MÍNIMO desde a dose anterior
--      dose_min_from_first_days  intervalo MÍNIMO desde a 1ª dose
--    Uma dose aplicada mais de 4 dias antes de um mínimo não conta.
--    Valores iniciais (a CCIH pode trocar no catálogo):
--      Hepatite B  0,30,180 · mínimos 0,30,60 e 0,30,120 — os meses do PNI/MS
--                  (1 mês entre 1ª e 2ª; 3ª ≥ 2 meses após a 2ª e ≥ 4 meses
--                  após a 1ª, o mesmo texto do esquema no seed), 1 mês = 30 dias.
--      HPV         0,60,180 · mínimos 0,30,90 e 0,30,150 (1 mês; 3 meses;
--                  5 meses desde a 1ª, o maior dos mínimos publicados).
--    Só preenche a linha do seed (doses_total = 3 e a "Próxima dose (dias)"
--    do seed ou em branco, que é o ajuste provisório recomendado até esta
--    versão) e só se o calendário nunca foi configurado (NULL; o catálogo
--    grava '' quando a CCIH deixa o campo em branco).
--
--  SOROLOGIA OBRIGATÓRIA (rh_vaccines.serology_required, V7/V14)
--    1 = o esquema completo só fica "em dia" com a sorologia reagente; não
--    reagente depois de 2 esquemas = "não respondedor (suscetível)". NULL =
--    nunca configurado (vale 0). Marca só a hepatite B com a sorologia
--    descrita (anti-HBs do trabalhador da saúde, NR-32 32.2.4.17.3).
--
--  ESQUEMA ANTERIOR COMPLETO (rh_employee_vaccines.kind, V13)
--    Novo tipo de registro 'esquema_previo': "esquema básico completo,
--    comprovado sem datas" (ex.: dT da infância). Conta como esquema completo
--    e o reforço segue a data da última dose registrada.
--
--  Não apaga nem reescreve registro de funcionário. Idempotente: o runner
--  tolera "coluna já existe", o MODIFY repete a mesma definição e os UPDATE
--  só tocam linhas ainda não configuradas.
-- ============================================================================

SET NAMES utf8mb4;

ALTER TABLE rh_vaccines ADD COLUMN dose_schedule_days VARCHAR(100) NULL COMMENT 'dia recomendado de cada dose contado da 1ª (ex.: 0,30,180); vazio = prazo único' AFTER next_dose_days;
ALTER TABLE rh_vaccines ADD COLUMN dose_min_gap_days VARCHAR(100) NULL COMMENT 'intervalo mínimo desde a dose anterior (ex.: 0,30,60)' AFTER dose_schedule_days;
ALTER TABLE rh_vaccines ADD COLUMN dose_min_from_first_days VARCHAR(100) NULL COMMENT 'intervalo mínimo desde a 1ª dose (ex.: 0,30,120)' AFTER dose_min_gap_days;
ALTER TABLE rh_vaccines ADD COLUMN serology_required TINYINT(1) NULL COMMENT '1 = esquema completo só fica em dia com sorologia reagente; NULL = não configurado (vale 0)' AFTER serology;

ALTER TABLE rh_employee_vaccines MODIFY COLUMN kind ENUM('dose','dispensa','sorologia','esquema_previo') NOT NULL DEFAULT 'dose';

UPDATE rh_vaccines SET dose_schedule_days = '0,30,180', dose_min_gap_days = '0,30,60', dose_min_from_first_days = '0,30,120'
 WHERE `key` = 'hepatite_b' AND doses_total = 3 AND (next_dose_days = 30 OR next_dose_days IS NULL)
   AND dose_schedule_days IS NULL AND dose_min_gap_days IS NULL AND dose_min_from_first_days IS NULL;
UPDATE rh_vaccines SET dose_schedule_days = '0,60,180', dose_min_gap_days = '0,30,90', dose_min_from_first_days = '0,30,150'
 WHERE `key` = 'hpv' AND doses_total = 3 AND (next_dose_days = 60 OR next_dose_days IS NULL)
   AND dose_schedule_days IS NULL AND dose_min_gap_days IS NULL AND dose_min_from_first_days IS NULL;
UPDATE rh_vaccines SET serology_required = 1
 WHERE `key` = 'hepatite_b' AND serology_required IS NULL AND serology IS NOT NULL AND TRIM(serology) <> '';
