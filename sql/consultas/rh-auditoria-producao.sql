-- ============================================================================
--  RH — auditoria do cadastro de funcionários com dado pessoal (correção
--  urgente U2 da migração total, 12/12/2026) — consulta para o DONO rodar em
--  PRODUÇÃO.
--
--  Até esta correção, cadastrar, editar, excluir e anonimizar (LGPD) um
--  funcionário gravava em audit_log a linha inteira (nome, CPF, nascimento,
--  telefone, e-mail, endereço) no formato {"old": ..., "new": ...}; trocar o
--  CPF gravava o antigo e o novo (employee_access.rename). Depois da
--  anonimização o dado pessoal continuava ali. Em volta da ficha, o mesmo
--  com texto sobre a pessoa: edição de vencimento (o título do vencimento do
--  conselho leva o número do conselho), férias (observações) e pontos
--  (motivo). O código novo grava só ids e os NOMES dos campos
--  ({"campos": [...]}). E a anonimização antiga deixava o conselho e o número
--  no título do vencimento do conselho e da agenda.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT) e nenhum comando mostra o conteúdo
--  de `details` nem títulos: só contagens, ids e datas. Para reescrever as
--  linhas antigas (só ids e nomes de campos) e os títulos:
--  php scripts/rh-auditoria-reescrever.php (sem --aplicar só conta e lista
--  ids; com --aplicar grava). Backup antes.
--
--  Rodar com:  mariadb <banco> < sql/consultas/rh-auditoria-producao.sql
-- ============================================================================

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 1) Linhas do RH com dado pessoal em `details`, por entidade e ação. É o que
--    o script reescreve. Depois do script com --aplicar, este bloco volta
--    vazio. Detalhe ilegível (JSON cortado) também conta: começa com a linha
--    do registro e o script o troca por NULL.
-- ----------------------------------------------------------------------------
SELECT entity, action, COUNT(*) AS linhas, MIN(created_at) AS primeira, MAX(created_at) AS ultima
  FROM audit_log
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
 GROUP BY entity, action
 ORDER BY entity, action;

-- ----------------------------------------------------------------------------
-- 2) Quantos funcionários JÁ ANONIMIZADOS ainda têm dado pessoal na
--    auditoria (o caso mais grave: a pessoa pediu ou teve direito ao
--    apagamento): linhas da ficha (entity_id), a troca de CPF do login
--    (entidade users, employee_id no detalhe) e as de vencimento, férias e
--    pontos (employee_id no old/new). Só a contagem.
-- ----------------------------------------------------------------------------
SELECT COUNT(DISTINCT e.id) AS funcionarios_anonimizados_com_dado_na_auditoria
  FROM rh_employees e
  JOIN audit_log a ON a.module = 'rh' AND a.details IS NOT NULL
   AND (
        (a.entity = 'employees' AND a.entity_id = CAST(e.id AS CHAR)
         AND (JSON_VALID(a.details) = 0 OR JSON_CONTAINS_PATH(a.details, 'one', '$.old', '$.new')))
     OR (a.action = 'employee_access.rename' AND JSON_VALID(a.details) = 1
         AND JSON_CONTAINS_PATH(a.details, 'one', '$.from', '$.to')
         AND JSON_VALUE(a.details, '$.employee_id') = CAST(e.id AS CHAR))
     OR (((a.entity = 'expirations' AND a.action = 'update')
          OR (a.entity IN ('vacations', 'employee_scores') AND a.action = 'create'))
         AND JSON_VALID(a.details) = 1
         AND CAST(e.id AS CHAR) IN (JSON_VALUE(a.details, '$.new.employee_id'),
                                    JSON_VALUE(a.details, '$.old.employee_id')))
   )
 WHERE e.anonymized_at IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 3) Para informação (o script NÃO mexe nelas): outras linhas do RH ainda no
--    formato old/new, por entidade e ação. As que sobram levam só status
--    (pedidos, resgates de prêmio, denúncias — estas são do RH mudando o
--    andamento, nunca de quem denuncia).
-- ----------------------------------------------------------------------------
SELECT entity, action, COUNT(*) AS linhas
  FROM audit_log
 WHERE module = 'rh'
   AND details IS NOT NULL
   AND entity <> 'employees'
   AND NOT (entity = 'expirations' AND action = 'update')
   AND NOT (entity IN ('vacations', 'employee_scores') AND action = 'create')
   AND JSON_VALID(details) = 1
   AND JSON_CONTAINS_PATH(details, 'one', '$.old', '$.new')
 GROUP BY entity, action
 ORDER BY linhas DESC;

-- ----------------------------------------------------------------------------
-- 4) Funcionários já anonimizados cujo vencimento do conselho (ou o
--    compromisso que o espelha na agenda) ainda tem conselho e número no
--    título. O script troca o título por "Conselho Regional". Só contagens.
-- ----------------------------------------------------------------------------
SELECT COUNT(DISTINCT x.id) AS vencimentos,
       COUNT(DISTINCT s.id) AS compromissos_na_agenda,
       COUNT(DISTINCT x.employee_id) AS funcionarios
  FROM rh_expirations x
  JOIN rh_employees e ON e.id = x.employee_id AND e.anonymized_at IS NOT NULL
  LEFT JOIN rh_schedules s ON s.expiration_id = x.id AND s.title <> 'Vencimento: Conselho Regional'
 WHERE x.type = 'conselho_regional'
   AND (x.title <> 'Conselho Regional' OR s.id IS NOT NULL);
