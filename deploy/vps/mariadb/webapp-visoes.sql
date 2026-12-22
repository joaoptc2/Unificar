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
--  Etapa 10 (chat): a janela de exclusão das mensagens e a exceção do
--  moderador (chat.delete_window_seconds, chat.moderator_bypass_delete_window),
--  gravadas pela aba "Mensagens" da configuração do chat.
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
      OR setting_key IN ('cleanup.last_run_at', 'cleanup.last_run_count',
                         'chat.delete_window_seconds', 'chat.moderator_bypass_delete_window')
  WITH CASCADED CHECK OPTION;
