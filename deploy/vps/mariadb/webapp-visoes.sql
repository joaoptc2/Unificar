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
--  unificar_webapp_auditoria_vencida e unificar_webapp_fila_vencida (achado
--  seg1-06 da revisão do núcleo): o DELETE da limpeza (nucleo/limpeza.ts)
--  passa por estas visões, que só enxergam o que já passou do PISO do alvo
--  (Nucleo.ALVOS_LIMPEZA: auditoria 90 dias; fila, enviadas e falhadas com
--  mais de 7 dias). Antes, com DELETE direto em audit_log, quem tivesse SQL
--  no Node apagava a trilha de auditoria recente (inclusive o "Mostrar IP" e
--  as ações do PHP); com DELETE direto em mail_queue, apagava uma mensagem
--  pendente e a regravava com o mesmo id e outro destinatário (o UPDATE por
--  coluna não impedia). O prazo configurado na tela (365 dias, por exemplo)
--  continua no WHERE da limpeza; a visão só põe o piso. Sem INSERT nem
--  UPDATE nelas (só SELECT e DELETE, webapp-privilegios.txt).
-- ============================================================================
CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_auditoria_vencida` AS
  SELECT id, created_at
    FROM audit_log
   WHERE created_at < NOW() - INTERVAL 90 DAY;

CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_fila_vencida` AS
  SELECT id, status, created_at
    FROM mail_queue
   WHERE status IN ('sent', 'failed')
     AND created_at < NOW() - INTERVAL 7 DAY;

-- ============================================================================
--  unificar_webapp_historico_doc_vencido (achado fid2-02 da revisão do
--  núcleo, rodada 2): o alvo doc_history da limpeza (prazo padrão "nunca",
--  piso de 365 dias) é configurável na tela de Limpeza, que grava
--  cleanup.doc_history_days em settings, igual ao PHP. Sem DELETE nenhum em
--  doc_document_history, a limpeza do Node registrava o alvo em comErro e
--  não apagava o que o PHP apagaria. Pela visão, só some o que passou do
--  piso: a história recente (a prova de quem alterou o documento) continua
--  fora do alcance de quem tem SQL no Node. Só SELECT e DELETE.
-- ============================================================================
CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_historico_doc_vencido` AS
  SELECT id, created_at
    FROM doc_document_history
   WHERE created_at < NOW() - INTERVAL 365 DAY;
