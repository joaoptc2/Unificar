-- ============================================================================
--  PLATAFORMA UNIFICADA — visões do usuário do MariaDB do app novo (Node)
--
--  Aplicadas pelo provisionar.sh (lib/webapp.sh, webapp_sql_privilegios),
--  ANTES dos GRANT de webapp-privilegios.txt, pelo usuário que provisiona
--  (o definidor). Nenhuma tabela do PHP muda: a visão é um objeto novo, do
--  código novo, sobre a tabela users.
--
--  unificar_webapp_contas (achado pdf2-04): as colunas de credencial e de
--  vínculo que o Node grava — senha, troca obrigatória, vínculo pelo Moodle,
--  nome e e-mail — só nas contas que NÃO são administradoras do PHP. Antes,
--  com UPDATE(password_hash, email, moodle_user_id...) direto em users,
--  quem tivesse SQL no Node trocava a senha (ou o e-mail, ou o vínculo) do
--  administrador e entrava na Administração do PHP; com o segredo do 2FA
--  legível, nem o 2FA impedia. Agora o Node só grava em users a hora do
--  último acesso; o resto passa por esta visão, que não enxerga is_admin = 1
--  (e o CHECK OPTION impede que um UPDATE leve uma linha para fora dela).
--  A senha de um administrador é trocada no PHP.
-- ============================================================================
CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_contas` AS
  SELECT id, name, email, password_hash, force_password_change, password_changed_at,
         moodle_user_id, auth_source, active
    FROM users
   WHERE is_admin = 0
  WITH CASCADED CHECK OPTION;

-- ============================================================================
--  unificar_webapp_configuracoes (etapa 1 da migração total): as chaves de
--  settings que o Node GRAVA — o registro de execução das tarefas agendadas
--  (tarefas.<nome>.ultima_execucao) e as marcas da limpeza
--  (cleanup.last_run_at, cleanup.last_run_count), como o Core\Cleanup do PHP.
--  O MariaDB não dá privilégio por linha: com INSERT/UPDATE direto em
--  settings, quem tivesse SQL no Node trocaria o servidor de e-mail
--  (mail.host, mail.user), a época das sessões ou a marca do portal. Pela
--  visão, só essas chaves existem, e o CHECK OPTION recusa gravar (ou
--  renomear para) qualquer outra. A LEITURA de settings continua direta
--  (SELECT na tabela, webapp-privilegios.txt). As telas de configuração das
--  próximas etapas acrescentam aqui as chaves que gravarem.
-- ============================================================================
CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_configuracoes` AS
  SELECT setting_key, setting_value
    FROM settings
   WHERE setting_key LIKE 'tarefas.%'
      OR setting_key IN ('cleanup.last_run_at', 'cleanup.last_run_count')
  WITH CASCADED CHECK OPTION;

-- ============================================================================
--  unificar_webapp_auditoria_vencida, unificar_webapp_fila_vencida e
--  unificar_webapp_historico_doc_vencido (achados seg1-06 e fid2-02 da
--  revisão do núcleo; vc-seg-03 da correção das correções): o DELETE da
--  limpeza (nucleo/limpeza.ts) passa por estas visões, que só enxergam o que
--  já venceu pelo PRAZO GRAVADO em settings — o mesmo que o Cleanup::dias do
--  PHP lê: a chave ausente (ou nula) vale o padrão do alvo; 0 = não limpar
--  (a visão fica vazia); acima de 0, no mínimo o piso. Antes, com DELETE
--  direto em audit_log, quem tivesse SQL no Node apagava a trilha de
--  auditoria recente; com DELETE direto em mail_queue, trocava uma pendente
--  por outra com o mesmo id; e com o piso fixo das visões (365 dias no
--  histórico de Documentos, 90 na auditoria), apagava o que o prazo da tela
--  ainda guarda — o histórico de Documentos, cujo padrão é NUNCA apagar (a
--  prova de quem alterou o documento), inteiro depois de um ano.
--
--  Alvo                  chave em settings             padrão   piso
--  audit_log             cleanup.audit_days             365      90
--  mail_queue            cleanup.mail_queue_days         60       7   (só sent/failed)
--  doc_document_history  cleanup.doc_history_days         0     365   (0 = nunca)
--
--  O valor é lido como a tela grava (Cleanup::save: só dígitos); um valor
--  fora desse formato posto à mão (" 400", "1e3") deixa a visão VAZIA — o
--  PHP o leria com (int), mas aqui a dúvida não apaga nada (XN30 de
--  webapp/docs/porte-nucleo.md). O usuário do
--  Node não grava essas chaves (unificar_webapp_configuracoes não as
--  enxerga), então não alarga a própria visão. Sem INSERT nem UPDATE nelas
--  (só SELECT e DELETE, webapp-privilegios.txt).
-- ============================================================================
CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_auditoria_vencida` AS
  SELECT id, created_at
    FROM audit_log
   WHERE COALESCE((SELECT CASE WHEN setting_value IS NULL THEN 365
                              WHEN setting_value REGEXP '^[0-9]{1,5}$' THEN CAST(setting_value AS UNSIGNED)
                              ELSE 0 END
                    FROM settings WHERE setting_key = 'cleanup.audit_days'), 365) > 0
     AND created_at < NOW() - INTERVAL GREATEST(90, COALESCE((SELECT CASE WHEN setting_value IS NULL THEN 365
                              WHEN setting_value REGEXP '^[0-9]{1,5}$' THEN CAST(setting_value AS UNSIGNED)
                              ELSE 0 END
                    FROM settings WHERE setting_key = 'cleanup.audit_days'), 365)) DAY;

CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_fila_vencida` AS
  SELECT id, status, created_at
    FROM mail_queue
   WHERE status IN ('sent', 'failed')
     AND COALESCE((SELECT CASE WHEN setting_value IS NULL THEN 60
                              WHEN setting_value REGEXP '^[0-9]{1,5}$' THEN CAST(setting_value AS UNSIGNED)
                              ELSE 0 END
                    FROM settings WHERE setting_key = 'cleanup.mail_queue_days'), 60) > 0
     AND created_at < NOW() - INTERVAL GREATEST(7, COALESCE((SELECT CASE WHEN setting_value IS NULL THEN 60
                              WHEN setting_value REGEXP '^[0-9]{1,5}$' THEN CAST(setting_value AS UNSIGNED)
                              ELSE 0 END
                    FROM settings WHERE setting_key = 'cleanup.mail_queue_days'), 60)) DAY;

CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_historico_doc_vencido` AS
  SELECT id, created_at
    FROM doc_document_history
   WHERE COALESCE((SELECT CASE WHEN setting_value IS NULL THEN 0
                              WHEN setting_value REGEXP '^[0-9]{1,5}$' THEN CAST(setting_value AS UNSIGNED)
                              ELSE 0 END
                    FROM settings WHERE setting_key = 'cleanup.doc_history_days'), 0) > 0
     AND created_at < NOW() - INTERVAL GREATEST(365, COALESCE((SELECT CASE WHEN setting_value IS NULL THEN 0
                              WHEN setting_value REGEXP '^[0-9]{1,5}$' THEN CAST(setting_value AS UNSIGNED)
                              ELSE 0 END
                    FROM settings WHERE setting_key = 'cleanup.doc_history_days'), 0)) DAY;
