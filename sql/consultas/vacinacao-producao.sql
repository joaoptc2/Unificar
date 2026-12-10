-- ============================================================================
--  Vacinação do RH (itens V1, V2, V7, V8, V9, V10, V11, V13, V14, D2 e D6 de
--  docs/analise-comportamentos-legado.md) — consultas para o DONO rodar em
--  PRODUÇÃO. Passo a passo em docs/correcoes-vacinacao-producao.md.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Nada é corrigido automaticamente:
--  cada registro é revisto na ficha do funcionário (RH > Funcionários > aba
--  Vacinas), por quem o RH/SESMT indicar, conferindo com o comprovante.
--  A correção opcional das validades antigas (D2) está à parte, em
--  sql/consultas/vacinacao-corrigir-validade-d2.sql.
--
--  Dados de saúde (LGPD): as consultas devolvem só ids, chaves de vacina e
--  datas — sem nome, CPF ou contato, e sem resultado de exame por pessoa
--  (resultados só aparecem somados). Abra a ficha pelo id do funcionário.
--
--  Os blocos 0 a 8 rodam ANTES de publicar (banco ainda sem a migração 022);
--  o bloco 9, DEPOIS da migração. Rodado inteiro antes da migração, o
--  arquivo termina sem erro: o bloco 9 só avisa para rodá-lo depois. Para os números exatos com o motor novo
--  (inclusive doses antes do intervalo mínimo, V10), rode depois de publicar
--  `php scripts/vacinas-revisar.php` (também só leitura).
--
--  Rodar com:  mariadb <banco> < sql/consultas/vacinacao-producao.sql
--  (ou bloco a bloco, no cliente do banco).
-- ============================================================================

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 0) Catálogo como está hoje (colunas que existem antes da migração 022).
--    Hepatite B (next_dose_days 30) e HPV (60): é o prazo único que cobrava a
--    3ª dose cedo demais (V1). "Dengue (Qdenga / Butantan-DV)" com 2 doses:
--    ver o bloco 8 (V11).
-- ----------------------------------------------------------------------------
SELECT id, `key`, name, doses_total, next_dose_days, booster_months,
       serology, applies_to_all, active
  FROM rh_vaccines
 ORDER BY sort_order, name;

-- ----------------------------------------------------------------------------
-- 1) V8 — sorologias gravadas em vacina SEM "Sorologia associada" no
--    catálogo. Depois da publicação elas deixam de contar (uma "reagente"
--    deixava influenza, COVID-19 ou dT "em dia" para sempre) e a ficha avisa
--    "Sorologia registrada não conta". Quem tinha só a sorologia passa a
--    "pendente" (ou "não se aplica", na vacina que não vale para todos).
--    Se alguma vacina aqui DEVE aceitar sorologia (ex.: IgG de sarampo na
--    tríplice viral), a CCIH preenche "Sorologia associada" no catálogo
--    ANTES de publicar.
-- ----------------------------------------------------------------------------
SELECT v.`key`, v.name, COUNT(*) AS sorologias,
       SUM(LOWER(r.result) = 'reagente') AS reagentes,
       COUNT(DISTINCT r.employee_id) AS funcionarios
  FROM rh_employee_vaccines r
  JOIN rh_vaccines v ON v.id = r.vaccine_id
 WHERE r.kind = 'sorologia'
   AND (v.serology IS NULL OR TRIM(v.serology) = '')
 GROUP BY v.id, v.`key`, v.name
 ORDER BY sorologias DESC;

-- 1b) As mesmas, registro a registro (ids para abrir a ficha).
SELECT r.id AS registro_id, r.employee_id, v.`key`, r.applied_at, r.verified
  FROM rh_employee_vaccines r
  JOIN rh_vaccines v ON v.id = r.vaccine_id
 WHERE r.kind = 'sorologia'
   AND (v.serology IS NULL OR TRIM(v.serology) = '')
 ORDER BY v.`key`, r.employee_id, r.applied_at;

-- ----------------------------------------------------------------------------
-- 2) V9 — sorologias "reagente" a conferir no papel. Até a correção, salvar
--    uma sorologia sem trocar o campo gravava "reagente (imune)". Não há como
--    saber pelo banco quais foram escolhidas de propósito; as gravadas pelo
--    RH SEM comprovante anexado são as primeiras a conferir. Um anti-HBs que
--    no papel é NÃO reagente precisa ser excluído e lançado de novo com o
--    resultado certo (a tela não edita o resultado).
-- ----------------------------------------------------------------------------
SELECT v.`key`, COUNT(*) AS reagentes,
       SUM(r.file_path IS NULL OR r.file_path = '') AS sem_comprovante
  FROM rh_employee_vaccines r
  JOIN rh_vaccines v ON v.id = r.vaccine_id
 WHERE r.kind = 'sorologia' AND LOWER(r.result) = 'reagente'
 GROUP BY v.`key`
 ORDER BY reagentes DESC;

SELECT r.id AS registro_id, r.employee_id, v.`key`, r.applied_at, r.created_at
  FROM rh_employee_vaccines r
  JOIN rh_vaccines v ON v.id = r.vaccine_id
 WHERE r.kind = 'sorologia' AND LOWER(r.result) = 'reagente'
   AND (r.file_path IS NULL OR r.file_path = '')
   AND r.submitted_by_employee = 0
 ORDER BY v.`key`, r.created_at;

-- ----------------------------------------------------------------------------
-- 3) V7 — hepatite B com o esquema completo (doses validadas >= doses do
--    catálogo) e SEM anti-HBs reagente nem dispensa: hoje "em dia"; depois da
--    publicação, "Esquema incompleto — sorologia pendente" (com a data a
--    partir da qual colher). É o custo que o SESMT/PCMSO precisa conhecer
--    antes de publicar (decisão 22). Conta só funcionários ativos. Conta
--    aproximada: não desconta doses antes do intervalo mínimo (V10).
-- ----------------------------------------------------------------------------
SELECT COUNT(*) AS funcionarios_que_passam_a_sorologia_pendente
  FROM (SELECT d.employee_id
          FROM rh_employee_vaccines d
          JOIN rh_vaccines v  ON v.id = d.vaccine_id AND v.`key` = 'hepatite_b'
          JOIN rh_employees e ON e.id = d.employee_id AND e.status = 'ativo'
         WHERE d.kind = 'dose' AND d.verified = 1
         GROUP BY d.employee_id, v.doses_total
        HAVING COUNT(*) >= v.doses_total) x
 WHERE NOT EXISTS (SELECT 1 FROM rh_employee_vaccines s
                     JOIN rh_vaccines v2 ON v2.id = s.vaccine_id AND v2.`key` = 'hepatite_b'
                    WHERE s.employee_id = x.employee_id AND s.verified = 1
                      AND (s.kind = 'dispensa' OR (s.kind = 'sorologia' AND LOWER(s.result) = 'reagente')));

-- 3b) Os mesmos, por funcionário (id, doses, última dose).
SELECT d.employee_id, COUNT(*) AS doses, MAX(d.applied_at) AS ultima_dose
  FROM rh_employee_vaccines d
  JOIN rh_vaccines v  ON v.id = d.vaccine_id AND v.`key` = 'hepatite_b'
  JOIN rh_employees e ON e.id = d.employee_id AND e.status = 'ativo'
 WHERE d.kind = 'dose' AND d.verified = 1
   AND NOT EXISTS (SELECT 1 FROM rh_employee_vaccines s
                    WHERE s.employee_id = d.employee_id AND s.vaccine_id = d.vaccine_id AND s.verified = 1
                      AND (s.kind = 'dispensa' OR (s.kind = 'sorologia' AND LOWER(s.result) = 'reagente')))
 GROUP BY d.employee_id, v.doses_total
HAVING COUNT(*) >= v.doses_total
 ORDER BY ultima_dose;

-- ----------------------------------------------------------------------------
-- 4) V14 — hepatite B: candidatos a "não respondedor (suscetível)": 2
--    esquemas (doses validadas >= 2 x doses do catálogo) e alguma sorologia
--    NÃO reagente. Depois da publicação, quem tiver a última sorologia não
--    reagente depois da última dose passa a esse estado (não se pede mais
--    dose; em acidente com material biológico, conduta pós-exposição).
-- ----------------------------------------------------------------------------
SELECT d.employee_id, COUNT(*) AS doses, MAX(d.applied_at) AS ultima_dose,
       (SELECT MAX(s.applied_at) FROM rh_employee_vaccines s
         WHERE s.employee_id = d.employee_id AND s.vaccine_id = d.vaccine_id
           AND s.kind = 'sorologia' AND s.verified = 1) AS ultima_sorologia
  FROM rh_employee_vaccines d
  JOIN rh_vaccines v ON v.id = d.vaccine_id AND v.`key` = 'hepatite_b'
 WHERE d.kind = 'dose' AND d.verified = 1
   AND EXISTS (SELECT 1 FROM rh_employee_vaccines s
                WHERE s.employee_id = d.employee_id AND s.vaccine_id = d.vaccine_id
                  AND s.kind = 'sorologia' AND s.verified = 1 AND LOWER(s.result) = 'nao_reagente')
 GROUP BY d.employee_id, d.vaccine_id, v.doses_total
HAVING COUNT(*) >= 2 * v.doses_total
 ORDER BY d.employee_id;

-- 4b) Dispensas de hepatite B: alguma pode ter sido o jeito de tirar da
--     cobrança um não respondedor (a tela mostrava "Não se aplica" e
--     escondia que a pessoa é suscetível). Conferir o motivo na ficha; se for
--     o caso, excluir a dispensa e deixar o estado "não respondedor".
SELECT r.id AS registro_id, r.employee_id, r.applied_at, r.created_at
  FROM rh_employee_vaccines r
  JOIN rh_vaccines v ON v.id = r.vaccine_id AND v.`key` = 'hepatite_b'
 WHERE r.kind = 'dispensa'
 ORDER BY r.created_at;

-- ----------------------------------------------------------------------------
-- 5) V13 — dT: funcionários ativos com menos doses que o esquema (em geral,
--    só o reforço registrado: "Esquema incompleto 1/3" pedindo dose em 60
--    dias). Depois da publicação, quem tem o cartão da infância com o esquema
--    completo ganha o registro "Esquema anterior completo (sem datas)" na
--    ficha (tipo novo no formulário), e o reforço passa a valer pela data.
-- ----------------------------------------------------------------------------
SELECT d.employee_id, COUNT(*) AS doses, MAX(d.applied_at) AS ultima_dose
  FROM rh_employee_vaccines d
  JOIN rh_vaccines v  ON v.id = d.vaccine_id AND v.`key` = 'dt_dtpa'
  JOIN rh_employees e ON e.id = d.employee_id AND e.status = 'ativo'
 WHERE d.kind = 'dose' AND d.verified = 1
 GROUP BY d.employee_id, v.doses_total
HAVING COUNT(*) < v.doses_total
 ORDER BY ultima_dose DESC;

-- ----------------------------------------------------------------------------
-- 6) D6 — doses com data impossível (0000-00-00, mês ou dia zero), em geral
--    de restauração ou SQL manual, e validades no "ano zero" que o código
--    antigo gravou a partir delas (0000-11-30). Depois da publicação a
--    vacina aparece "Vencida" com a nota "Data da última dose inválida:
--    corrija o registro." Corrigir excluindo e lançando de novo com a data do
--    comprovante.
-- ----------------------------------------------------------------------------
SELECT r.id AS registro_id, r.employee_id, v.`key`, r.kind, r.applied_at, r.valid_until
  FROM rh_employee_vaccines r
  JOIN rh_vaccines v ON v.id = r.vaccine_id
 WHERE (r.applied_at IS NOT NULL
        AND (YEAR(r.applied_at) = 0 OR MONTH(r.applied_at) = 0 OR DAY(r.applied_at) = 0))
    OR (r.valid_until IS NOT NULL
        AND (YEAR(r.valid_until) < 1900 OR MONTH(r.valid_until) = 0 OR DAY(r.valid_until) = 0))
 ORDER BY r.employee_id, r.id;

-- ----------------------------------------------------------------------------
-- 7) D2 — validades gravadas com o estouro de mês do código antigo: dose em
--    29/02 com reforço de 12 meses gravada até 01/03 (em vez de 28/02);
--    reforços de 1, 3 ou 6 meses em doses dos dias 29 a 31. A diferença é de
--    1 a 3 dias A MAIS. Só aparecem registros cuja validade é exatamente a
--    do estouro (não pega validade digitada à mão). Recalcular é opcional
--    (decisão 19): ver sql/consultas/vacinacao-corrigir-validade-d2.sql.
-- ----------------------------------------------------------------------------
SELECT r.id AS registro_id, r.employee_id, v.`key`, r.applied_at,
       r.valid_until AS validade_gravada,
       DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH) AS validade_pela_regra_nova
  FROM rh_employee_vaccines r
  JOIN rh_vaccines v ON v.id = r.vaccine_id
 WHERE r.kind = 'dose' AND v.booster_months > 0
   AND r.applied_at IS NOT NULL AND r.valid_until IS NOT NULL AND DAY(r.applied_at) > 0
   AND DAY(r.applied_at) > DAY(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH))
   AND r.valid_until = DATE_ADD(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH),
                                INTERVAL (DAY(r.applied_at) - DAY(DATE_ADD(r.applied_at, INTERVAL v.booster_months MONTH))) DAY)
 ORDER BY r.applied_at;

-- ----------------------------------------------------------------------------
-- 8) V11 — dengue. O catálogo tem uma linha só ("Dengue (Qdenga /
--    Butantan-DV)", 2 doses); a Butantan-DV é de dose única (no SUS desde
--    janeiro de 2026), e quem a tomou fica "incompleta 1/2" com uma 2ª dose
--    falsa. A separação é configuração do catálogo (passo 4 do documento).
--    Aqui: as doses de dengue já registradas, com fabricante e lote, para o
--    RH identificar as da Butantan-DV e passá-las para a vacina nova.
-- ----------------------------------------------------------------------------
SELECT id, `key`, name, doses_total, next_dose_days, applies_to_all, active
  FROM rh_vaccines
 WHERE `key` LIKE 'dengue%' OR name LIKE '%engue%';

SELECT r.id AS registro_id, r.employee_id, r.dose_number, r.applied_at,
       r.manufacturer, r.batch
  FROM rh_employee_vaccines r
  JOIN rh_vaccines v ON v.id = r.vaccine_id AND v.`key` = 'dengue'
 WHERE r.kind = 'dose'
 ORDER BY r.employee_id, r.applied_at;

-- ----------------------------------------------------------------------------
-- 9) DEPOIS da migração 022: catálogo com o calendário por dose e a
--    sorologia obrigatória. Esperado no seed: hepatite B 0,30,180 /
--    0,30,60 / 0,30,120 e serology_required = 1; HPV 0,60,180 / 0,30,90 /
--    0,30,150. Uma linha que a CCIH já tinha ajustado (ou deixado em branco
--    pelo catálogo, gravado como '') não é tocada pela migração.
-- ----------------------------------------------------------------------------
-- Antes da migração (sem as colunas novas), uma linha só com o aviso; o
-- SELECT do catálogo novo é montado só quando as colunas existem (um SELECT
-- com coluna que não existe pararia o arquivo com erro).
SET @tem_022 := (SELECT COUNT(*) FROM information_schema.columns
                  WHERE table_schema = DATABASE() AND table_name = 'rh_vaccines' AND column_name = 'dose_schedule_days');
SET @bloco9 := IF(@tem_022 > 0,
  'SELECT id, `key`, name, doses_total, next_dose_days, dose_schedule_days, dose_min_gap_days, dose_min_from_first_days, booster_months, serology, serology_required FROM rh_vaccines ORDER BY sort_order, name',
  'SELECT ''banco ainda sem a migração 022: rode o bloco 9 depois da migração 022'' AS aviso');
PREPARE bloco9 FROM @bloco9;
EXECUTE bloco9;
DEALLOCATE PREPARE bloco9;

-- 9b) O tipo novo de registro existe (deve listar 'esquema_previo').
SHOW COLUMNS FROM rh_employee_vaccines LIKE 'kind';

-- 9c) V10 (revisão de 08/12/2026) — vacinas com intervalo mínimo e SEM "Dia
--     de cada dose". Nelas, a próxima dose passou a ser a maior entre o prazo
--     único ("Próxima dose (dias)") e os mínimos (desde a dose anterior,
--     inclusive uma dose inválida, e desde a 1ª); antes vinha só do prazo
--     único, e a dose aplicada na data indicada podia não contar. Vazio:
--     nada muda. Cada linha: a CCIH confere se o prazo único da vacina já
--     respeita os mínimos (se respeita, as datas não mudam).
--     (Também só depois da migração: antes dela, o mesmo aviso do bloco 9.)
SET @bloco9c := IF(@tem_022 > 0,
  'SELECT id, `key`, name, doses_total, next_dose_days, dose_min_gap_days, dose_min_from_first_days FROM rh_vaccines WHERE COALESCE(dose_schedule_days, '''') = '''' AND (COALESCE(dose_min_gap_days, '''') <> '''' OR COALESCE(dose_min_from_first_days, '''') <> '''') ORDER BY sort_order, name',
  'SELECT ''banco ainda sem a migração 022: rode o bloco 9c depois da migração 022'' AS aviso');
PREPARE bloco9c FROM @bloco9c;
EXECUTE bloco9c;
DEALLOCATE PREPARE bloco9c;
