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
--
--  Conta e Administração (etapa 3 da migração total, porte-administracao.md
--  §3.7 e DA2): a mesma visão, com o MESMO filtro e o MESMO CHECK OPTION,
--  ganha as colunas que as telas de contas comuns gravam — usuário,
--  telefone e o 2FA (ativar e desativar no perfil; zerar pela tela de
--  usuários). is_admin continua fora (o Node nunca promove nem rebaixa) e a
--  senha, o 2FA, os dados e a ativação de um ADMINISTRADOR são trocados pelo
--  comando do servidor (unificar-contas), com uma conta do MariaDB que o
--  Node não tem (mariadb/contas-privilegios.txt).
-- ============================================================================
CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_contas` AS
  SELECT id, name, username, email, phone, password_hash, force_password_change, password_changed_at,
         moodle_user_id, auth_source, active, two_factor_secret, two_factor_enabled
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
--  (SELECT na tabela, webapp-privilegios.txt).
--
--  Conta e Administração (etapa 3, porte-administracao.md §3.7): as chaves
--  que as telas da Administração gravam e apagam — o Geral (nome da
--  organização, unidade padrão, intervalos do sino), os prazos da limpeza,
--  a casca do e-mail (mail.layout.*) e a caixa de recebimento
--  (mail.inbox.*). As do SMTP (mail.enabled ... mail.pass) só entram com
--  MAIL_LOCK=0: com a trava (o mail.lock do PHP, decisão DA5) a tela não
--  grava o servidor de e-mail e a visão também não o deixa gravar — um Node
--  invadido não redireciona os e-mails (inclusive os de recuperação de
--  senha). A linha marcada "só com MAIL_LOCK=0" é tirada pelo
--  webapp_sql_privilegios (lib/webapp.sh) quando o webapp.env tem
--  MAIL_LOCK=1. Nunca security.%, cron.executor nem brand.%.
-- ============================================================================
CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_configuracoes` AS
  SELECT setting_key, setting_value
    FROM settings
   WHERE setting_key LIKE 'tarefas.%'
      OR setting_key IN ('cleanup.last_run_at', 'cleanup.last_run_count')
      OR setting_key IN ('org_name', 'default_hospital_id', 'notifications.poll_active',
                         'notifications.poll_idle', 'cleanup.enabled')
      OR setting_key IN ('cleanup.audit_days', 'cleanup.notifications_days', 'cleanup.mail_queue_days',
                         'cleanup.mail_tests_days', 'cleanup.login_attempts_days',
                         'cleanup.password_resets_days', 'cleanup.doc_history_days',
                         'cleanup.logs_days', 'cleanup.backup_tmp_days')
      OR setting_key LIKE 'mail.layout.%'
      OR setting_key LIKE 'mail.inbox.%'
      OR setting_key IN ('mail.enabled', 'mail.host', 'mail.port', 'mail.encryption', 'mail.user', 'mail.pass', 'mail.from', 'mail.from_name', 'mail.reply_to', 'mail.ehlo', 'mail.timeout', 'mail.fallback_mail') -- só com MAIL_LOCK=0
  WITH CASCADED CHECK OPTION;
