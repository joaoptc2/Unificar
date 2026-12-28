-- ============================================================================
--  Etapa 11 da migração total (webapp/docs/virada.md V11; migracao-total.md
--  §8.2, itens 2 e 4): valores que o Node pode ler diferente do PHP —
--  consulta para o DONO rodar em PRODUÇÃO em T-7 e de novo em T0 (antes das
--  migrações do D).
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Sai uma linha por conferência, só
--  com o nome da conferência, a tabela, a coluna (ou a chave de settings) e
--  a QUANTIDADE de linhas fora do esperado — nunca um valor, um nome ou um
--  id. Tudo 0 = nada a fazer. Uma contagem acima de 0 não é erro por si: vai
--  para a revisão com a TI (o id de cada linha se acha depois, com a mesma
--  condição, na tela do módulo ou numa consulta à parte, fora deste arquivo).
--
--    mariadb <banco> < sql/consultas/virada-dados-producao.sql
--
--  O que cada grupo procura:
--   flag      0/1 gravado como outro número (o PHP lê qualquer não zero
--             como "sim"; o Node também, mas um 2 numa coluna de 0/1 indica
--             gravação por fora das telas);
--   data      data zerada ou inválida (0000-00-00, mês ou dia 00);
--   texto     texto com cara de dupla codificação (UTF-8 lido como latin1 e
--             gravado de novo: "Ã§", "Ã£", "Â "...);
--   hash      senha que não é bcrypt $2y$ (o vazio da instalação nova, a
--             conta "admin" neutralizada, não conta) e bcrypt com custo
--             diferente de 12 (o Node regrava no login, como o PHP);
--   json      JSON inválido onde o Node faz JSON.parse;
--   arquivo   caminho de arquivo fora do formato que o app lê (os mesmos
--             tokens da conferência de arquivos, dist/arquivos-conferir.js);
--   settings  as chaves que o Node passa a ler: security.session_epoch,
--             default_hospital_id, mail.*, cleanup.%_days (XN30: só dígitos),
--             a marca e o tema, cron.last_run_at;
--   email     contas do e-mail pessoal (Meu espaço) com segurança "nenhuma"
--             (porte-meu-espaco.md §12.4: o Node recusa senha sem TLS).
-- ============================================================================

SET NAMES utf8mb4;
SET SESSION TRANSACTION READ ONLY;

SELECT conferencia, tabela, coluna, quantidade FROM (
  -- ---- flag ------------------------------------------------------------------
  SELECT 'flag' AS conferencia, 'users' AS tabela, 'active' AS coluna, COUNT(*) AS quantidade FROM users WHERE active NOT IN (0, 1)
  UNION ALL SELECT 'flag', 'users', 'is_admin', COUNT(*) FROM users WHERE is_admin NOT IN (0, 1)
  UNION ALL SELECT 'flag', 'users', 'two_factor_enabled', COUNT(*) FROM users WHERE two_factor_enabled NOT IN (0, 1)
  UNION ALL SELECT 'flag', 'users', 'force_password_change', COUNT(*) FROM users WHERE force_password_change NOT IN (0, 1)
  UNION ALL SELECT 'flag', 'modules', 'active', COUNT(*) FROM modules WHERE active NOT IN (0, 1)
  UNION ALL SELECT 'flag', 'doc_hospitals', 'is_active', COUNT(*) FROM doc_hospitals WHERE is_active NOT IN (0, 1)
  UNION ALL SELECT 'flag', 'doc_sectors', 'is_active', COUNT(*) FROM doc_sectors WHERE is_active NOT IN (0, 1)
  UNION ALL SELECT 'flag', 'doc_document_categories', 'is_active', COUNT(*) FROM doc_document_categories WHERE is_active NOT IN (0, 1)
  UNION ALL SELECT 'flag', 'brand_themes', 'is_snapshot', COUNT(*) FROM brand_themes WHERE is_snapshot NOT IN (0, 1)
  -- ---- data ------------------------------------------------------------------
  UNION ALL SELECT 'data', 'users', 'last_login_at', COUNT(*) FROM users
            WHERE last_login_at IS NOT NULL AND (YEAR(last_login_at) = 0 OR MONTH(last_login_at) = 0 OR DAYOFMONTH(last_login_at) = 0)
  UNION ALL SELECT 'data', 'doc_documents', 'expiration_date', COUNT(*) FROM doc_documents
            WHERE expiration_date IS NOT NULL AND (YEAR(expiration_date) = 0 OR MONTH(expiration_date) = 0 OR DAYOFMONTH(expiration_date) = 0)
  UNION ALL SELECT 'data', 'doc_documents', 'next_review_date', COUNT(*) FROM doc_documents
            WHERE next_review_date IS NOT NULL AND (YEAR(next_review_date) = 0 OR MONTH(next_review_date) = 0 OR DAYOFMONTH(next_review_date) = 0)
  UNION ALL SELECT 'data', 'rh_employees', 'birth_date', COUNT(*) FROM rh_employees
            WHERE birth_date IS NOT NULL AND (YEAR(birth_date) = 0 OR MONTH(birth_date) = 0 OR DAYOFMONTH(birth_date) = 0)
  UNION ALL SELECT 'data', 'rh_employees', 'admission_date', COUNT(*) FROM rh_employees
            WHERE admission_date IS NOT NULL AND (YEAR(admission_date) = 0 OR MONTH(admission_date) = 0 OR DAYOFMONTH(admission_date) = 0)
  UNION ALL SELECT 'data', 'rh_vacations', 'start_date', COUNT(*) FROM rh_vacations
            WHERE start_date IS NOT NULL AND (YEAR(start_date) = 0 OR MONTH(start_date) = 0 OR DAYOFMONTH(start_date) = 0)
  UNION ALL SELECT 'data', 'rh_expirations', 'expiry_date', COUNT(*) FROM rh_expirations
            WHERE expiry_date IS NOT NULL AND (YEAR(expiry_date) = 0 OR MONTH(expiry_date) = 0 OR DAYOFMONTH(expiry_date) = 0)
  UNION ALL SELECT 'data', 'rh_schedules', 'event_date', COUNT(*) FROM rh_schedules
            WHERE YEAR(event_date) = 0 OR MONTH(event_date) = 0 OR DAYOFMONTH(event_date) = 0
  UNION ALL SELECT 'data', 'man_service_orders', 'created_at', COUNT(*) FROM man_service_orders
            WHERE YEAR(created_at) = 0 OR MONTH(created_at) = 0 OR DAYOFMONTH(created_at) = 0
  UNION ALL SELECT 'data', 'notifications', 'created_at', COUNT(*) FROM notifications
            WHERE YEAR(created_at) = 0 OR MONTH(created_at) = 0 OR DAYOFMONTH(created_at) = 0
  -- ---- texto -----------------------------------------------------------------
  UNION ALL SELECT 'texto', 'users', 'name', COUNT(*) FROM users
            WHERE name REGEXP '[ÃÂ][\\x{0080}-\\x{00BF}]'
  UNION ALL SELECT 'texto', 'rh_employees', 'full_name', COUNT(*) FROM rh_employees
            WHERE full_name REGEXP '[ÃÂ][\\x{0080}-\\x{00BF}]'
  UNION ALL SELECT 'texto', 'doc_documents', 'title', COUNT(*) FROM doc_documents
            WHERE title REGEXP '[ÃÂ][\\x{0080}-\\x{00BF}]'
  UNION ALL SELECT 'texto', 'intra_documents', 'title', COUNT(*) FROM intra_documents
            WHERE title REGEXP '[ÃÂ][\\x{0080}-\\x{00BF}]'
  UNION ALL SELECT 'texto', 'settings', 'setting_value', COUNT(*) FROM settings
            WHERE setting_value REGEXP '[ÃÂ][\\x{0080}-\\x{00BF}]'
  -- ---- hash ------------------------------------------------------------------
  UNION ALL SELECT 'hash', 'users', 'password_hash (fora de $2y$)', COUNT(*) FROM users
            WHERE password_hash IS NOT NULL AND password_hash <> '' AND password_hash NOT LIKE '$2y$%'
  UNION ALL SELECT 'hash', 'users', 'password_hash ($2y$ sem custo 12)', COUNT(*) FROM users
            WHERE password_hash LIKE '$2y$%' AND password_hash NOT LIKE '$2y$12$%'
  -- ---- json ------------------------------------------------------------------
  UNION ALL SELECT 'json', 'brand_themes', 'values_json', COUNT(*) FROM brand_themes
            WHERE values_json IS NOT NULL AND values_json <> '' AND JSON_VALID(values_json) = 0
  UNION ALL SELECT 'json', 'audit_log', 'details', COUNT(*) FROM audit_log
            WHERE details IS NOT NULL AND details <> '' AND JSON_VALID(details) = 0
  UNION ALL SELECT 'json', 'plan_board_cards', 'checklist', COUNT(*) FROM plan_board_cards
            WHERE checklist IS NOT NULL AND checklist <> '' AND JSON_VALID(checklist) = 0
  UNION ALL SELECT 'json', 'plan_boards', 'labels', COUNT(*) FROM plan_boards
            WHERE labels IS NOT NULL AND labels <> '' AND JSON_VALID(labels) = 0
  UNION ALL SELECT 'json', 'plan_diagrams', 'data', COUNT(*) FROM plan_diagrams
            WHERE data IS NOT NULL AND data <> '' AND JSON_VALID(data) = 0
  UNION ALL SELECT 'json', 'settings', 'ia.modelos', COUNT(*) FROM settings
            WHERE setting_key = 'ia.modelos' AND setting_value IS NOT NULL AND setting_value <> '' AND JSON_VALID(setting_value) = 0
  -- ---- arquivo ---------------------------------------------------------------
  UNION ALL SELECT 'arquivo', 'doc_documents', 'file_path', COUNT(*) FROM doc_documents
            WHERE file_path IS NOT NULL AND file_path <> '' AND file_path NOT REGEXP '^[A-Za-z0-9_][A-Za-z0-9_.-]*$'
  UNION ALL SELECT 'arquivo', 'doc_document_versions', 'file_path', COUNT(*) FROM doc_document_versions
            WHERE file_path IS NOT NULL AND file_path <> '' AND file_path NOT REGEXP '^[A-Za-z0-9_][A-Za-z0-9_.-]*$'
  UNION ALL SELECT 'arquivo', 'intra_layouts', 'logo_path', COUNT(*) FROM intra_layouts
            WHERE logo_path IS NOT NULL AND logo_path <> '' AND (logo_path LIKE '%..%' OR logo_path NOT REGEXP '^/?uploads/[a-z_]+/[A-Za-z0-9_.-]+$')
  UNION ALL SELECT 'arquivo', 'intra_layouts', 'background_path', COUNT(*) FROM intra_layouts
            WHERE background_path IS NOT NULL AND background_path <> '' AND (background_path LIKE '%..%' OR background_path NOT REGEXP '^/?uploads/[a-z_]+/[A-Za-z0-9_.-]+$')
  UNION ALL SELECT 'arquivo', 'users', 'avatar', COUNT(*) FROM users
            WHERE avatar IS NOT NULL AND avatar <> '' AND (avatar LIKE '%..%' OR avatar NOT REGEXP '^/?uploads/[a-z_]+/[A-Za-z0-9_.-]+$')
  UNION ALL SELECT 'arquivo', 'chat_message_attachments', 'file_path', COUNT(*) FROM chat_message_attachments
            WHERE file_path LIKE '%..%' OR file_path NOT REGEXP '^uploads/chat/[a-z0-9_-]+/[^/]+$'
  UNION ALL SELECT 'arquivo', 'rh_employee_documents', 'file_path', COUNT(*) FROM rh_employee_documents
            WHERE file_path LIKE '%..%' OR file_path NOT REGEXP '^(storage/)?uploads/[A-Za-z0-9_-]+/[^/]+$'
  UNION ALL SELECT 'arquivo', 'rh_employees', 'photo', COUNT(*) FROM rh_employees
            WHERE photo IS NOT NULL AND photo <> '' AND (photo LIKE '%..%' OR photo NOT REGEXP '^(storage/)?uploads/[A-Za-z0-9_-]+/[^/]+$')
  UNION ALL SELECT 'arquivo', 'man_service_orders', 'photo_path', COUNT(*) FROM man_service_orders
            WHERE photo_path IS NOT NULL AND photo_path <> '' AND (photo_path LIKE '%..%' OR photo_path LIKE '/%' OR photo_path NOT REGEXP '^([A-Za-z0-9_-]+/)?[^/]+$')
  -- ---- settings --------------------------------------------------------------
  UNION ALL SELECT 'settings', 'settings', 'security.session_epoch', COUNT(*) FROM settings
            WHERE setting_key = 'security.session_epoch' AND COALESCE(setting_value, '') NOT REGEXP '^[0-9]{1,19}$'
  UNION ALL SELECT 'settings', 'settings', 'default_hospital_id', COUNT(*) FROM settings s
            WHERE s.setting_key = 'default_hospital_id'
              AND (COALESCE(s.setting_value, '') NOT REGEXP '^[1-9][0-9]{0,9}$'
                   OR NOT EXISTS (SELECT 1 FROM doc_hospitals h WHERE h.id = CAST(s.setting_value AS UNSIGNED) AND h.deleted_at IS NULL))
  UNION ALL SELECT 'settings', 'settings', 'mail.port', COUNT(*) FROM settings
            WHERE setting_key = 'mail.port' AND COALESCE(setting_value, '') NOT REGEXP '^[0-9]{1,5}$'
  UNION ALL SELECT 'settings', 'settings', 'mail.enabled', COUNT(*) FROM settings
            WHERE setting_key = 'mail.enabled' AND COALESCE(setting_value, '') NOT IN ('0', '1', '')
  UNION ALL SELECT 'settings', 'settings', 'mail.encryption', COUNT(*) FROM settings
            WHERE setting_key = 'mail.encryption' AND COALESCE(setting_value, '') NOT IN ('', 'tls', 'ssl', 'none')
  UNION ALL SELECT 'settings', 'settings', 'cleanup.%_days', COUNT(*) FROM settings
            WHERE setting_key LIKE 'cleanup.%_days' AND COALESCE(setting_value, '') NOT REGEXP '^[0-9]{1,5}$'
  UNION ALL SELECT 'settings', 'settings', 'brand.theme_id', COUNT(*) FROM settings s
            WHERE s.setting_key = 'brand.theme_id' AND COALESCE(s.setting_value, '') <> ''
              AND (s.setting_value NOT REGEXP '^[1-9][0-9]{0,9}$'
                   OR NOT EXISTS (SELECT 1 FROM brand_themes t WHERE t.id = CAST(s.setting_value AS UNSIGNED)))
  UNION ALL SELECT 'settings', 'settings', 'brand.primary/accent', COUNT(*) FROM settings
            WHERE setting_key REGEXP '^brand\\.(unit\\.[0-9]+\\.)?(primary|accent)$'
              AND COALESCE(setting_value, '') <> '' AND setting_value NOT REGEXP '^#[0-9A-Fa-f]{6}$'
  UNION ALL SELECT 'settings', 'settings', 'brand.* (imagem)', COUNT(*) FROM settings
            WHERE setting_key REGEXP '^brand\\.(unit\\.[0-9]+\\.)?(logo|logo_light|favicon|login_bg)$'
              AND COALESCE(setting_value, '') <> ''
              AND (setting_value LIKE '%..%' OR setting_value NOT REGEXP '^uploads/branding/[A-Za-z0-9_.-]+$')
  UNION ALL SELECT 'settings', 'settings', 'cron.last_run_at', COUNT(*) FROM settings
            WHERE setting_key = 'cron.last_run_at' AND COALESCE(setting_value, '') <> ''
              AND setting_value NOT REGEXP '^([0-9]{4}-[0-9]{2}-[0-9]{2}( [0-9]{2}:[0-9]{2}:[0-9]{2})?|[0-9]{1,12})$'
  -- ---- email -----------------------------------------------------------------
  UNION ALL SELECT 'email', 'meu_email_contas', 'seguranca = nenhuma', COUNT(*) FROM meu_email_contas
            WHERE seguranca = 'nenhuma' OR smtp_seg = 'nenhuma'
) conferencias
ORDER BY conferencia, tabela, coluna;
