-- ============================================================================
--  Datas do RH e da manutenção (itens D1, D9, D10 e D11 de
--  docs/analise-comportamentos-legado.md) — consultas para o DONO rodar em
--  PRODUÇÃO. Passo a passo em docs/correcoes-datas-producao.md.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Nada é corrigido automaticamente:
--  cada registro é corrigido pela própria tela (Manutenção > Planos /
--  Calibrações / Equipamentos / OS; RH > ficha do funcionário, férias,
--  vencimentos...), por quem o setor indicar, depois de conferir no papel.
--  Exceção: o que os blocos 5 e 6 listam (estouros de mês da próxima revisão
--  de documento e do período aquisitivo de férias) tem correção opcional em
--  lote em arquivos PRÓPRIOS, que só gravam com COMMIT digitado:
--  datas-corrigir-revisao-documentos.sql e datas-corrigir-periodo-ferias.sql.
--
--  Dados de RH (LGPD): as consultas devolvem só ids e datas — sem nome, CPF,
--  telefone ou e-mail. Abra o registro pelo id. O canal de denúncias
--  (rh_complaints) só é CONTADO, nunca listado.
--
--  "Fora da faixa" = o que as telas passam a recusar:
--    manutenção: ano fora de 1900..2100;   RH: ano abaixo de 1900.
--  Mês ou dia zero (0000-00-00, 2027-00-10) também conta.
--
--  Rodar com:  mariadb <banco> < sql/consultas/datas-producao.sql
--  (ou bloco a bloco, no cliente do banco).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) ANTES de publicar (D9/D11): planos de manutenção sem próxima data válida.
--    Depois da publicação o botão "Executar" desses planos NÃO cria OS e pede
--    para editar o plano ("Este plano está sem uma próxima data válida...").
--    Antes, cada clique criava mais uma OS e o plano não andava. Corrigir em
--    Manutenção > Planos > Editar, com a data combinada com o setor.
--    (O cron diário ignora plano com data nula e, com 0000-00-00 ou ano 00AA,
--    gera a OS no dia e passa a contar de hoje — isso não mudou.)
-- ----------------------------------------------------------------------------
SELECT id, equipment_id, frequency, status, next_date, last_executed
  FROM man_maintenance_plans
 WHERE next_date IS NULL
    OR YEAR(next_date) < 1900 OR YEAR(next_date) > 2100
    OR MONTH(next_date) = 0 OR DAY(next_date) = 0
 ORDER BY status, id;

-- 1b) OS repetidas que o "Executar" pode ter criado para esses planos: OS
--     preventivas com o mesmo título "Manutenção: <plano>" no mesmo dia.
--     Conferir com o setor e cancelar as repetidas pela tela da OS.
SELECT so.title, DATE(so.created_at) AS dia, COUNT(*) AS quantas,
       GROUP_CONCAT(so.id ORDER BY so.id) AS ids_das_os
  FROM man_service_orders so
 WHERE so.type = 'preventive' AND so.title LIKE 'Manutenção: %'
 GROUP BY so.hospital_id, so.title, DATE(so.created_at)
HAVING COUNT(*) > 1
 ORDER BY dia DESC;

-- ----------------------------------------------------------------------------
-- 2) Informativo (D1): planos ativos cuja próxima data cai no dia 29, 30 ou 31.
--    Ao executar (ou quando o cron rodar nesses dias), a próxima data passa a
--    ser o ÚLTIMO dia do mês de destino (31/01 mensal -> 28/02) em vez de
--    pular para o mês seguinte (03/03). Depois de fevereiro, um plano "fim de
--    mês" fica no dia 28 (não há coluna para guardar o dia original): se o
--    setor quiser o dia 30/31 de volta, é só editar a data do plano.
-- ----------------------------------------------------------------------------
SELECT id, equipment_id, frequency, next_date
  FROM man_maintenance_plans
 WHERE status = 'active'
   AND frequency IN ('monthly', 'quarterly', 'semiannual', 'annual')
   AND DAY(next_date) >= 29
 ORDER BY next_date;

-- 2b) Planos que JÁ estão no dia 1, 2 ou 3 e foram executados ao menos uma
--     vez: podem ter sido empurrados pelo estouro antigo (31/01 -> 03/03 ->
--     03/04...). Só o setor sabe a data combinada; conferir e editar se for
--     o caso. (Lista larga de propósito: muitos planos são mesmo do dia 1.)
SELECT id, equipment_id, frequency, next_date, last_executed
  FROM man_maintenance_plans
 WHERE status = 'active'
   AND frequency IN ('monthly', 'quarterly', 'semiannual', 'annual')
   AND DAY(next_date) <= 3
   AND last_executed IS NOT NULL
 ORDER BY next_date;

-- ----------------------------------------------------------------------------
-- 3) ANTES de publicar (D11): outras datas da manutenção fora de 1900..2100.
--    Depois da publicação a tela recusa salvar o registro sem corrigir a data
--    ("... inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100).").
-- ----------------------------------------------------------------------------
SELECT 'calibracao' AS onde, id, equipment_id, calibration_date AS data1, next_date AS data2
  FROM man_equipment_calibrations
 WHERE YEAR(calibration_date) NOT BETWEEN 1900 AND 2100 OR MONTH(calibration_date) = 0 OR DAY(calibration_date) = 0
    OR YEAR(next_date) NOT BETWEEN 1900 AND 2100 OR MONTH(next_date) = 0 OR DAY(next_date) = 0
UNION ALL
SELECT 'equipamento', id, NULL, acquisition_date, installation_date
  FROM man_equipment
 WHERE (acquisition_date IS NOT NULL AND (YEAR(acquisition_date) NOT BETWEEN 1900 AND 2100 OR MONTH(acquisition_date) = 0 OR DAY(acquisition_date) = 0))
    OR (installation_date IS NOT NULL AND (YEAR(installation_date) NOT BETWEEN 1900 AND 2100 OR MONTH(installation_date) = 0 OR DAY(installation_date) = 0))
UNION ALL
SELECT 'os_agendada', id, equipment_id, scheduled_date, NULL
  FROM man_service_orders
 WHERE scheduled_date IS NOT NULL
   AND (YEAR(scheduled_date) NOT BETWEEN 1900 AND 2100 OR MONTH(scheduled_date) = 0 OR DAY(scheduled_date) = 0)
 ORDER BY onde, id;

-- ----------------------------------------------------------------------------
-- 4) ANTES de publicar (D10/D11): datas do RH com ano abaixo de 1900 (ano
--    digitado com 2 dígitos vira 00AA) ou com mês/dia zero. Contagem por
--    coluna; depois da publicação o formulário não salva até a data ser
--    corrigida (o navegador avisa "o valor deve ser 01/01/1900 ou posterior";
--    um envio sem o navegador grava a data como vazia).
-- ----------------------------------------------------------------------------
SELECT 'rh_employees.birth_date' AS coluna, COUNT(*) AS fora_da_faixa FROM rh_employees WHERE YEAR(birth_date) < 1900 OR MONTH(birth_date) = 0 OR DAY(birth_date) = 0
UNION ALL SELECT 'rh_employees.admission_date', COUNT(*) FROM rh_employees WHERE YEAR(admission_date) < 1900 OR MONTH(admission_date) = 0 OR DAY(admission_date) = 0
UNION ALL SELECT 'rh_employees.termination_date', COUNT(*) FROM rh_employees WHERE YEAR(termination_date) < 1900 OR MONTH(termination_date) = 0 OR DAY(termination_date) = 0
UNION ALL SELECT 'rh_employees.leave_date', COUNT(*) FROM rh_employees WHERE YEAR(leave_date) < 1900 OR MONTH(leave_date) = 0 OR DAY(leave_date) = 0
UNION ALL SELECT 'rh_employees.return_date', COUNT(*) FROM rh_employees WHERE YEAR(return_date) < 1900 OR MONTH(return_date) = 0 OR DAY(return_date) = 0
UNION ALL SELECT 'rh_employees.council_expiry', COUNT(*) FROM rh_employees WHERE YEAR(council_expiry) < 1900 OR MONTH(council_expiry) = 0 OR DAY(council_expiry) = 0
UNION ALL SELECT 'rh_employees.aso_admissional_date', COUNT(*) FROM rh_employees WHERE YEAR(aso_admissional_date) < 1900 OR MONTH(aso_admissional_date) = 0 OR DAY(aso_admissional_date) = 0
UNION ALL SELECT 'rh_employees.aso_next_date', COUNT(*) FROM rh_employees WHERE YEAR(aso_next_date) < 1900 OR MONTH(aso_next_date) = 0 OR DAY(aso_next_date) = 0
UNION ALL SELECT 'rh_employee_dependents.birth_date', COUNT(*) FROM rh_employee_dependents WHERE YEAR(birth_date) < 1900 OR MONTH(birth_date) = 0 OR DAY(birth_date) = 0
UNION ALL SELECT 'rh_employee_records.record_date', COUNT(*) FROM rh_employee_records WHERE YEAR(record_date) < 1900 OR MONTH(record_date) = 0 OR DAY(record_date) = 0
UNION ALL SELECT 'rh_employee_vaccines.applied_at', COUNT(*) FROM rh_employee_vaccines WHERE YEAR(applied_at) < 1900 OR MONTH(applied_at) = 0 OR DAY(applied_at) = 0
UNION ALL SELECT 'rh_employee_vaccines.valid_until', COUNT(*) FROM rh_employee_vaccines WHERE YEAR(valid_until) < 1900 OR MONTH(valid_until) = 0 OR DAY(valid_until) = 0
UNION ALL SELECT 'rh_vaccine_requests.due_date', COUNT(*) FROM rh_vaccine_requests WHERE YEAR(due_date) < 1900 OR MONTH(due_date) = 0 OR DAY(due_date) = 0
UNION ALL SELECT 'rh_expirations.issue_date', COUNT(*) FROM rh_expirations WHERE YEAR(issue_date) < 1900 OR MONTH(issue_date) = 0 OR DAY(issue_date) = 0
UNION ALL SELECT 'rh_expirations.expiry_date', COUNT(*) FROM rh_expirations WHERE YEAR(expiry_date) < 1900 OR MONTH(expiry_date) = 0 OR DAY(expiry_date) = 0
UNION ALL SELECT 'rh_medical_certificates.issue_date', COUNT(*) FROM rh_medical_certificates WHERE YEAR(issue_date) < 1900 OR MONTH(issue_date) = 0 OR DAY(issue_date) = 0
UNION ALL SELECT 'rh_salary_history.effective_date', COUNT(*) FROM rh_salary_history WHERE YEAR(effective_date) < 1900 OR MONTH(effective_date) = 0 OR DAY(effective_date) = 0
UNION ALL SELECT 'rh_schedules.event_date', COUNT(*) FROM rh_schedules WHERE YEAR(event_date) < 1900 OR MONTH(event_date) = 0 OR DAY(event_date) = 0
UNION ALL SELECT 'rh_shifts.shift_date', COUNT(*) FROM rh_shifts WHERE YEAR(shift_date) < 1900 OR MONTH(shift_date) = 0 OR DAY(shift_date) = 0
UNION ALL SELECT 'rh_surveys.starts_at', COUNT(*) FROM rh_surveys WHERE YEAR(starts_at) < 1900 OR MONTH(starts_at) = 0 OR DAY(starts_at) = 0
UNION ALL SELECT 'rh_surveys.ends_at', COUNT(*) FROM rh_surveys WHERE YEAR(ends_at) < 1900 OR MONTH(ends_at) = 0 OR DAY(ends_at) = 0
UNION ALL SELECT 'rh_training_records.completed_at', COUNT(*) FROM rh_training_records WHERE YEAR(completed_at) < 1900 OR MONTH(completed_at) = 0 OR DAY(completed_at) = 0
UNION ALL SELECT 'rh_training_records.expires_at', COUNT(*) FROM rh_training_records WHERE YEAR(expires_at) < 1900 OR MONTH(expires_at) = 0 OR DAY(expires_at) = 0
UNION ALL SELECT 'rh_vacations.start_date', COUNT(*) FROM rh_vacations WHERE YEAR(start_date) < 1900 OR MONTH(start_date) = 0 OR DAY(start_date) = 0
UNION ALL SELECT 'rh_vacations.end_date', COUNT(*) FROM rh_vacations WHERE YEAR(end_date) < 1900 OR MONTH(end_date) = 0 OR DAY(end_date) = 0
UNION ALL SELECT 'rh_vacations.period_start', COUNT(*) FROM rh_vacations WHERE YEAR(period_start) < 1900 OR MONTH(period_start) = 0 OR DAY(period_start) = 0
UNION ALL SELECT 'rh_vacations.period_end', COUNT(*) FROM rh_vacations WHERE YEAR(period_end) < 1900 OR MONTH(period_end) = 0 OR DAY(period_end) = 0
UNION ALL SELECT 'rh_warnings.incident_date', COUNT(*) FROM rh_warnings WHERE YEAR(incident_date) < 1900 OR MONTH(incident_date) = 0 OR DAY(incident_date) = 0
UNION ALL SELECT 'rh_announcements.expires_at', COUNT(*) FROM rh_announcements WHERE YEAR(expires_at) < 1900 OR MONTH(expires_at) = 0 OR DAY(expires_at) = 0
-- canal de denúncias: só a contagem (nada que identifique a denúncia)
UNION ALL SELECT 'rh_complaints.occurred_at (só contagem)', COUNT(*) FROM rh_complaints WHERE YEAR(occurred_at) < 1900 OR MONTH(occurred_at) = 0 OR DAY(occurred_at) = 0;

-- 4b) Ids dos funcionários com alguma data da ficha fora da faixa (abrir em
--     RH > Funcionários > ficha, endereço ...&page=employees&action=edit&id=<id>).
--     As mesmas condições do bloco 4 (ano abaixo de 1900, mês ou dia zero).
SELECT id, birth_date, admission_date, termination_date, leave_date, return_date,
       council_expiry, aso_admissional_date, aso_next_date
  FROM rh_employees
 WHERE YEAR(birth_date) < 1900 OR MONTH(birth_date) = 0 OR DAY(birth_date) = 0
    OR YEAR(admission_date) < 1900 OR MONTH(admission_date) = 0 OR DAY(admission_date) = 0
    OR YEAR(termination_date) < 1900 OR MONTH(termination_date) = 0 OR DAY(termination_date) = 0
    OR YEAR(leave_date) < 1900 OR MONTH(leave_date) = 0 OR DAY(leave_date) = 0
    OR YEAR(return_date) < 1900 OR MONTH(return_date) = 0 OR DAY(return_date) = 0
    OR YEAR(council_expiry) < 1900 OR MONTH(council_expiry) = 0 OR DAY(council_expiry) = 0
    OR YEAR(aso_admissional_date) < 1900 OR MONTH(aso_admissional_date) = 0 OR DAY(aso_admissional_date) = 0
    OR YEAR(aso_next_date) < 1900 OR MONTH(aso_next_date) = 0 OR DAY(aso_next_date) = 0
 ORDER BY id;

-- 4c) Doses de vacina com data de aplicação ou validade fora da faixa (a dose
--     com ano 00AA vai para o começo da lista e deixa de ser a "última"; a
--     validade 00AA marca "vencida" sem ser). Abrir pela ficha do funcionário,
--     aba Vacinas. A validade calculada é assunto da área de vacinação (D2/D6).
SELECT id, employee_id, vaccine_id, kind, dose_number, applied_at, valid_until, verified
  FROM rh_employee_vaccines
 WHERE YEAR(applied_at) < 1900 OR MONTH(applied_at) = 0 OR DAY(applied_at) = 0
    OR YEAR(valid_until) < 1900 OR MONTH(valid_until) = 0 OR DAY(valid_until) = 0
 ORDER BY employee_id, vaccine_id, id;

-- ============================================================================
--  Estouros de mês achados de passagem (correção de 09/12/2026, a mesma regra
--  do D1: meses de calendário, presos ao último dia do mês). Passo a passo em
--  docs/correcoes-datas-producao.md, seção 7. Os blocos 5 a 7 são SOMENTE
--  LEITURA, como o resto deste arquivo (ele roda inteiro e só lê).
--
--  A correção opcional em lote NÃO está aqui: cada uma tem o seu arquivo,
--  que lista, corrige numa transação e só grava com COMMIT digitado (como
--  rodar, no cabeçalho de cada um):
--    bloco 5 -> sql/consultas/datas-corrigir-revisao-documentos.sql
--    bloco 6 -> sql/consultas/datas-corrigir-periodo-ferias.sql
--    bloco 7 -> sem correção em lote (cada documento em "Editar").
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 5) Documentos controlados com a PRÓXIMA REVISÃO gravada com o estouro. O
--    formulário somava "validade + N meses" pelo strtotime: 31/08/2027 + 6
--    meses gravava 02/03/2028 em vez de 29/02/2028 (1 a 3 dias a MAIS). Lista
--    só os documentos cuja próxima revisão é EXATAMENTE a do estouro. Os que
--    foram revisados ou aprovados depois ("Registrar revisão"/"Aprovar" somam
--    no banco, com DATE_ADD, sem estouro) ficam fora — inclusive quando a
--    revisão foi feita 1 a 3 dias depois da validade e a conta do banco deu o
--    mesmo dia do estouro (a última linha do filtro; na dúvida, não mexe).
--    revisado_em mostra a última revisão registrada. Só ids e datas.
-- ----------------------------------------------------------------------------
SELECT d.id, d.hospital_id, d.status, d.expiration_date, d.review_interval_months,
       d.last_reviewed_at AS revisado_em,
       d.next_review_date AS revisao_gravada,
       DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH) AS revisao_nova,
       d.deleted_at IS NOT NULL AS removido
  FROM doc_documents d
 WHERE d.is_controlled = 1
   AND d.expiration_date IS NOT NULL AND d.next_review_date IS NOT NULL
   AND DAY(d.expiration_date) > 0 AND d.review_interval_months > 0
   AND DAY(d.expiration_date) > DAY(DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH))
   AND d.next_review_date = DATE_ADD(DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH),
         INTERVAL (DAY(d.expiration_date) - DAY(DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH))) DAY)
   AND NOT (d.last_reviewed_at IS NOT NULL
            AND d.next_review_date <=> DATE_ADD(DATE(d.last_reviewed_at), INTERVAL d.review_interval_months MONTH))
 ORDER BY d.next_review_date, d.id;

-- Correção opcional em lote: sql/consultas/datas-corrigir-revisao-documentos.sql.

-- ----------------------------------------------------------------------------
-- 6) Férias pedidas no Meu espaço com gozo começando em 29/02 e sem o INÍCIO
--    do período aquisitivo informado: o portal gravou o início como 01/03 do
--    ano anterior ("-1 year" do strtotime) em vez de 28/02. Lista só as férias
--    cujo início de período é EXATAMENTE o do estouro e que o próprio portal
--    calculou, pelo texto da solicitação que ele grava junto (rh_requests, 3ª
--    linha; o texto não é editado depois): os dois em branco (sem a linha
--    "Período aquisitivo" e com o fim do período = início do gozo) ou só o
--    FIM informado ("Período aquisitivo: - a <fim>", com o fim gravado ainda
--    igual). Ficam fora o início digitado pela pessoa (mesmo 01/03), o fim
--    mudado depois pelo RH e as férias sem a solicitação do portal. Os
--    padrões de texto não têm acento ("Per_odo"). Só ids e datas.
-- ----------------------------------------------------------------------------
SELECT v.id, v.employee_id, v.status, v.start_date, v.period_start AS inicio_gravado,
       DATE_SUB(v.start_date, INTERVAL 1 YEAR) AS inicio_novo, v.period_end
  FROM rh_vacations v
 WHERE MONTH(v.start_date) = 2 AND DAY(v.start_date) = 29
   AND v.period_start = DATE_ADD(DATE_SUB(v.start_date, INTERVAL 1 YEAR), INTERVAL 1 DAY)
   AND EXISTS (SELECT 1 FROM rh_requests r
                WHERE r.vacation_id = v.id AND r.type = 'ferias'
                  AND (   (v.period_end = v.start_date
                           AND SUBSTRING_INDEX(SUBSTRING_INDEX(r.body, CHAR(10 USING utf8mb4), 3), CHAR(10 USING utf8mb4), -1)
                               LIKE 'Abono pecuni_rio%')
                       OR SUBSTRING_INDEX(SUBSTRING_INDEX(r.body, CHAR(10 USING utf8mb4), 3), CHAR(10 USING utf8mb4), -1)
                          LIKE CONCAT('Per_odo aquisitivo: - a ', DATE_FORMAT(v.period_end, '%d/%m/%Y'))))
 ORDER BY v.start_date, v.id;

-- Correção opcional em lote: sql/consultas/datas-corrigir-periodo-ferias.sql.

-- ----------------------------------------------------------------------------
-- 7) Documentos controlados com a VALIDADE antes de 1900 ou com mês/dia zero
--    (0000-00-00). A tela de documentos passou a recusar a validade do ano 0
--    ("Data de validade inválida."): antes ela era aceita, com uma próxima
--    revisão também no ano 0 (recusada_pela_tela = 1). Para esses, abrir o
--    documento em "Editar" e informar a validade certa (o campo de data não
--    mostra o ano 0 e vem vazio). Os anos 1 a 1899 (ano digitado com 2
--    dígitos, família do D11) continuam aceitos: é decisão do dono (seção 7.5
--    de docs/correcoes-datas-producao.md), e esta lista mostra quantos há.
--    Só ids e datas.
-- ----------------------------------------------------------------------------
SELECT d.id, d.hospital_id, d.status, d.expiration_date AS validade,
       d.next_review_date AS revisao_gravada,
       YEAR(d.expiration_date) < 1 AS recusada_pela_tela,
       d.deleted_at IS NOT NULL AS removido
  FROM doc_documents d
 WHERE d.is_controlled = 1
   AND (YEAR(d.expiration_date) < 1900 OR MONTH(d.expiration_date) = 0 OR DAY(d.expiration_date) = 0)
 ORDER BY d.expiration_date, d.id;
