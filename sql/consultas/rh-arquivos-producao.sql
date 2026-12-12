-- ============================================================================
--  RH — certificados de treinamento e anexos de advertência apagados pela
--  limpeza de órfãos (correção urgente U3 da migração total, 12/12/2026) —
--  consulta para o DONO rodar em PRODUÇÃO.
--
--  Até esta correção, a limpeza do RH (modules/rh/cron/cleanup.php, de hora
--  em hora) só considerava rh_employee_documents e rh_expirations como
--  referência da pasta documents/ e apagava, 24 h depois do envio, os
--  arquivos de rh_training_records.certificate_path e rh_warnings.file_path,
--  que ficam na mesma pasta. O registro continua, apontando para o nada.
--
--  O banco não enxerga o disco: esta consulta dá o TETO da perda (registros
--  que a limpeza antiga não protegia, com mais de 24 h). Para saber quantos
--  arquivos sumiram de fato (o mesmo critério do download), rode no servidor
--  do portal: php scripts/rh-arquivos-perdidos.php   (com --ids, os ids).
--
--  Tudo aqui é SOMENTE LEITURA (SELECT): só contagens e datas, sem nomes de
--  pessoas nem de arquivos.
--
--  Rodar com:  mariadb <banco> < sql/consultas/rh-arquivos-producao.sql
-- ============================================================================

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 1) Registros com arquivo na pasta documents/ que a limpeza antiga NÃO
--    protegia e que passaram das 24 h (candidatos a arquivo perdido), por
--    tabela, com o mais antigo e o mais recente.
-- ----------------------------------------------------------------------------
SELECT 'rh_training_records.certificate_path' AS coluna, COUNT(*) AS registros,
       MIN(created_at) AS mais_antigo, MAX(created_at) AS mais_recente
  FROM rh_training_records
 WHERE certificate_path IS NOT NULL AND certificate_path <> ''
   AND certificate_path LIKE '%documents/%'
   AND created_at < NOW() - INTERVAL 1 DAY
UNION ALL
SELECT 'rh_warnings.file_path', COUNT(*), MIN(created_at), MAX(created_at)
  FROM rh_warnings
 WHERE file_path IS NOT NULL AND file_path <> ''
   AND file_path LIKE '%documents/%'
   AND created_at < NOW() - INTERVAL 1 DAY;

-- ----------------------------------------------------------------------------
-- 2) Para comparar: todos os registros do RH com arquivo, por coluna (as
--    mesmas de Upload::COLUNAS_DE_ARQUIVO; o script confere cada uma no disco).
-- ----------------------------------------------------------------------------
SELECT 'rh_employee_documents.file_path' AS coluna, COUNT(*) AS com_arquivo
  FROM rh_employee_documents WHERE file_path IS NOT NULL AND file_path <> ''
UNION ALL SELECT 'rh_expirations.file_path', COUNT(*)
  FROM rh_expirations WHERE file_path IS NOT NULL AND file_path <> ''
UNION ALL SELECT 'rh_training_records.certificate_path', COUNT(*)
  FROM rh_training_records WHERE certificate_path IS NOT NULL AND certificate_path <> ''
UNION ALL SELECT 'rh_warnings.file_path', COUNT(*)
  FROM rh_warnings WHERE file_path IS NOT NULL AND file_path <> ''
UNION ALL SELECT 'rh_medical_certificates.file_path', COUNT(*)
  FROM rh_medical_certificates WHERE file_path IS NOT NULL AND file_path <> ''
UNION ALL SELECT 'rh_candidates.resume_path', COUNT(*)
  FROM rh_candidates WHERE resume_path IS NOT NULL AND resume_path <> ''
UNION ALL SELECT 'rh_employee_vaccines.file_path', COUNT(*)
  FROM rh_employee_vaccines WHERE file_path IS NOT NULL AND file_path <> ''
UNION ALL SELECT 'rh_announcements.attachment_path', COUNT(*)
  FROM rh_announcements WHERE attachment_path IS NOT NULL AND attachment_path <> ''
UNION ALL SELECT 'rh_announcements.image_path', COUNT(*)
  FROM rh_announcements WHERE image_path IS NOT NULL AND image_path <> ''
UNION ALL SELECT 'rh_rewards.image_path', COUNT(*)
  FROM rh_rewards WHERE image_path IS NOT NULL AND image_path <> ''
UNION ALL SELECT 'rh_employees.photo', COUNT(*)
  FROM rh_employees WHERE photo IS NOT NULL AND photo <> '';
