-- ============================================================================
--  002 (migração do D, RH parte b): a ligação do bloco de férias na agenda
--
--  Decisão DR109 da parte (b) (webapp/docs/porte-rh.md §22, padrão a
--  confirmar pelo dono). O PHP liga o bloco das férias na agenda às férias só
--  pelo fim do título — "Ferias: {nome} [vac:{id}]" (VacationController.php:
--  206-210) — e apaga com um LIKE sem os colchetes, que leva junto os blocos
--  de outras férias cujo id termina igual (PDR105). O app novo apaga pelo
--  título exato com os colchetes (XR109) e, depois do D, passa a usar esta
--  coluna, com uma chave estrangeira que apaga o bloco junto com as férias.
--
--  É do D porque ir antes pediria publicar o PHP só para levar a migração
--  (exceção do plano, migracao-total.md §2, itens 1 e 4) e espelhá-la em
--  sql/schema.sql e sql/modules/rh.sql, fora do webapp/. O PHP toleraria a
--  coluna (os INSERT INTO rh_schedules têm lista de colunas e os SELECT *
--  só ganhariam um campo), conferido na DR109. Desde a etapa 11 está em
--  sql/migrations/node/ (a pasta das migrações do D, que o PHP não enxerga),
--  junto com: o código do app que grava e lê a coluna (ferias.ts liga, move e
--  apaga o bloco pela coluna; ferias.ts e anonimizacao.ts continuam
--  reconhecendo o título antigo nas linhas que o preenchimento não ligar), a
--  coluna no schema Drizzle (rh_schedules) e no schema-confere, o GRANT da
--  coluna em deploy/vps/mariadb/webapp-privilegios.txt (origem
--  "migracao-do-d", dado depois das migrações do D) e a classificação da
--  coluna no anonimizador da cópia (scripts/anonimizar-copia.php). Roda no
--  dia da virada, pelo executor do Node com a conta de DDL, depois que o PHP
--  para de gravar (passo 10 do runbook, webapp/docs/virada.md), com o tempo
--  medido no ensaio.
--
--  Idempotente: a coluna, o índice e a chave só entram se faltarem, e o
--  preenchimento só toca as linhas ainda sem a coluna. O id vem do fim exato
--  do título (" [vac:N]", com os colchetes) e só liga quando as férias N
--  existem: o bloco órfão (férias já apagadas) fica sem ligação, como está.
--  As classes [[] e []] evitam barra invertida (vale com qualquer sql_mode).
-- ============================================================================
ALTER TABLE rh_schedules
  ADD COLUMN IF NOT EXISTS vacation_id INT UNSIGNED NULL AFTER expiration_id,
  ADD KEY IF NOT EXISTS idx_rh_sched_vacation (vacation_id);

ALTER TABLE rh_schedules
  ADD CONSTRAINT fk_rh_sched_vacation FOREIGN KEY IF NOT EXISTS (vacation_id)
    REFERENCES rh_vacations (id) ON DELETE CASCADE;

UPDATE rh_schedules s
  JOIN rh_vacations v
    ON v.id = CAST(REGEXP_SUBSTR(s.title, '(?<= [[]vac:)[0-9]{1,10}(?=[]]$)') AS UNSIGNED)
   SET s.vacation_id = v.id
 WHERE s.vacation_id IS NULL
   AND s.title LIKE 'Ferias: % [vac:%]'
   AND s.title REGEXP '^Ferias: .* [[]vac:[0-9]{1,10}[]]$';
