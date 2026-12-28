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
--
--  RH, parte (a) (etapa 6, porte-rh.md XR30, seg1-03 da revisão 1): a
--  anonimização do funcionário zera também o avatar, o cargo e o setor da
--  conta vinculada (não administradora) — as três entram na visão, com o
--  mesmo filtro, só para serem apagadas.
-- ============================================================================
CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_contas` AS
  SELECT id, name, username, email, phone, password_hash, force_password_change, password_changed_at,
         moodle_user_id, auth_source, active, two_factor_secret, two_factor_enabled,
         avatar, job_title, sector
    FROM users
   WHERE is_admin = 0
  WITH CASCADED CHECK OPTION;

-- ============================================================================
--  unificar_webapp_redefinicoes (carga_deploy2-02 da revisão da etapa 3): o
--  pedido de redefinição de senha que o Node grava, só para conta que NÃO é
--  administradora do PHP e com a validade de 30 minutos do PHP
--  (core/controllers/auth.php, forgot_send). Com INSERT direto em
--  password_resets, quem tivesse SQL no Node gravava um pedido para o
--  administrador, com o resumo de um token escolhido e validade em 2099; no
--  PHP (no ar até a virada), o reset_save aceitava a linha e trocava a senha
--  do administrador — o mesmo efeito que a visão de contas fecha. O próprio Node
--  já recusa redefinir administrador (o gravador não o alcança, DA2), então a
--  linha recusada não tem uso legítimo. O CHECK OPTION recusa a linha de
--  administrador, de conta que não existe e de validade maior que 30 minutos
--  depois do created_at (que o Node não grava: vem do DEFAULT do banco). O
--  resto (ler o pedido, marcar como usado, apagar na limpeza) continua
--  direto na tabela: nenhum desses dá acesso.
-- ============================================================================
CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_redefinicoes` AS
  SELECT id, user_id, token_hash, expires_at, used_at, created_at
    FROM password_resets
   WHERE user_id IN (SELECT id FROM users WHERE is_admin = 0)
     AND expires_at <= created_at + INTERVAL 30 MINUTE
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
--  MAIL_LOCK=1. Nunca security.% nem cron.executor.
--
--  Aparência (etapa 4; publicada na etapa 11, webapp/docs/virada.md V7 e
--  porte-aparencia.md §3.8): brand.% — a marca, a marca por unidade
--  (brand.unit.<id>.*), brand.theme_id e as imagens (uploads/branding/...),
--  gravadas pela tela de Aparência com o INSERT ... ON DUPLICATE KEY UPDATE de
--  sempre (org_name já estava).
--
--  Meu espaço (etapa 8, porte-meu-espaco.md): a marca d'água dos lembretes
--  da agenda (meu.lembretes.ate, gravada pela tarefa meu-lembretes na mesma
--  transação dos avisos) e as chaves da Administração › Assistente (ia.ativo,
--  ia.chave — cifrada com a APP_KEY —, ia.modelo, ia.teto_centavos e a lista
--  de modelos e preços ia.modelos). O interruptor meu.email.ativo NÃO entra:
--  o Node só o lê.
-- ============================================================================
CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_configuracoes` AS
  SELECT setting_key, setting_value
    FROM settings
   WHERE setting_key LIKE 'tarefas.%'
      OR setting_key IN ('cleanup.last_run_at', 'cleanup.last_run_count',
                         'chat.delete_window_seconds', 'chat.moderator_bypass_delete_window')
      OR setting_key IN ('org_name', 'default_hospital_id', 'notifications.poll_active',
                         'notifications.poll_idle', 'cleanup.enabled')
      OR setting_key IN ('cleanup.audit_days', 'cleanup.notifications_days', 'cleanup.mail_queue_days',
                         'cleanup.mail_tests_days', 'cleanup.login_attempts_days',
                         'cleanup.password_resets_days', 'cleanup.doc_history_days',
                         'cleanup.logs_days', 'cleanup.backup_tmp_days')
      OR setting_key LIKE 'mail.layout.%'
      OR setting_key LIKE 'mail.inbox.%'
      OR setting_key LIKE 'rh.birthdays.%' -- RH parte (c): o cartaz dos aniversariantes (RHC80)
      OR setting_key LIKE 'brand.%' -- Aparência (etapa 11, V7): a marca, as unidades, o tema aplicado
      -- Meu espaço e Assistente (etapa 8): início — a marca d'água da tarefa
      -- meu-lembretes (DMS1) e a Administração › Assistente (MS134, DMS6)
      OR setting_key IN ('meu.lembretes.ate', 'ia.ativo', 'ia.chave', 'ia.modelo', 'ia.teto_centavos', 'ia.modelos')
      -- Meu espaço e Assistente (etapa 8): fim
      OR setting_key IN ('mail.enabled', 'mail.host', 'mail.port', 'mail.encryption', 'mail.user', 'mail.pass', 'mail.from', 'mail.from_name', 'mail.reply_to', 'mail.ehlo', 'mail.timeout', 'mail.fallback_mail') -- só com MAIL_LOCK=0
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
--  webapp/docs/porte-nucleo.md). Desde a etapa 3, a tela de Limpeza do app
--  novo grava essas chaves pela unificar_webapp_configuracoes (como a do
--  PHP): quem tivesse o SQL do Node alarga a própria visão só até onde o
--  administrador alarga pela tela — o prazo cai no máximo até o PISO, que
--  fica aqui e não numa chave (XA37 de webapp/docs/porte-administracao.md).
--  Isso desfaz em parte a garantia do vc-seg-03 (o Node não gravava essas
--  chaves) e está pendente de decisão do dono (DA7, §12 do mesmo arquivo):
--  restringir aqui os valores que o Node pode gravar ou manter como está.
--  Sem INSERT nem UPDATE nas tabelas vencidas por estas visões (só SELECT e
--  DELETE, webapp-privilegios.txt).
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

-- ============================================================================
--  unificar_webapp_fila_anonimizada (RH parte (c), revisão 2, seg2-04 de
--  webapp/docs/porte-rh-parte-c.md): a anonimização do funcionário tira da
--  fila de e-mail as mensagens endereçadas à pessoa (destinatário, nome e
--  assunto ficavam até a retenção). O usuário do banco do Node não tem
--  DELETE direto em mail_queue (garantia do núcleo, acima): o limpador passa
--  a mensagem a 'failed' com error_code 'ANONIMIZADO' (o UPDATE de estado que
--  ele já tem) e apaga por esta visão, que só enxerga as marcadas assim.
--  Alcance novo, aceito (DR205): quem tiver o SQL do Node apaga uma mensagem
--  qualquer de imediato, marcando-a antes — já podia suprimi-la (UPDATE de
--  estado); não troca o conteúdo de nenhuma (o INSERT não escolhe id).
-- ============================================================================
CREATE OR REPLACE SQL SECURITY DEFINER VIEW `unificar_webapp_fila_anonimizada` AS
  SELECT id, status, error_code
    FROM mail_queue
   WHERE status = 'failed' AND error_code = 'ANONIMIZADO';
