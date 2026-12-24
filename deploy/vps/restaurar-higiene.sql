-- ============================================================================
--  PLATAFORMA UNIFICADA — higiene depois de carregar um backup no banco
--  (webapp/docs/porte-administracao.md AD107; a mesma do PHP,
--  core/src/BackupRestore.php higieneProducao + sessionEpochBump)
--
--  Rodado pelo restaurar.sh (unificar-restaurar) logo depois da carga do
--  dump, no banco restaurado, com três variáveis definidas antes:
--
--      SET @pacote    = '<id curto do snapshot>';
--      SET @quando    = '<dd/mm/aaaa hh:mm>';
--      SET @modo_fila = 'cancelar' | 'apagar' | 'manter';
--      SOURCE restaurar-higiene.sql;
--
--  O que faz (e por quê):
--   - a fila de e-mail voltou como estava no dia do backup: o que estava
--     'pending' ali JÁ FOI ENTREGUE no mundo real. 'cancelar' (o padrão) marca
--     como falha com o código RESTAURACAO (fica registrado; o aviso da tela da
--     fila alerta que "Reenfileirar falhas" as devolveria, AD112); 'apagar'
--     remove; 'manter' não mexe (a próxima rodada reenvia tudo);
--   - password_resets: um token vale para quem o recebeu; os que voltaram
--     podem já ter sido usados. Zera;
--   - login_attempts: o bloqueio por tentativas voltou ao que era. Zera;
--   - security.session_epoch = max(agora, atual + 1): toda sessão nascida
--     antes cai, no PHP e no Node (nucleo/sessao.ts).
--
--  A limpeza do Redis (sessões, 2FA em andamento, bilhetes do canal de
--  denúncias) é do restaurar.sh: o SQL não alcança o Redis.
--
--  A última consulta devolve só contagens (nunca dado de pessoa).
-- ============================================================================

-- O arquivo é UTF-8: sem isto, o cliente com o padrão latin1 gravaria o
-- texto da fila ("restauração", "já") em mojibake.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

UPDATE mail_queue
   SET status = 'failed', error_code = 'RESTAURACAO',
       last_error = CONCAT('Cancelada pela restauração do backup ', @pacote, ' em ', @quando,
                           ': a fila voltou do pacote e reenviaria e-mails já entregues.'),
       reserved_by = NULL, reserved_at = NULL
 WHERE status = 'pending' AND @modo_fila = 'cancelar';
SET @fila_canceladas = ROW_COUNT();

DELETE FROM mail_queue WHERE status = 'pending' AND @modo_fila = 'apagar';
SET @fila_apagadas = ROW_COUNT();

SET @fila_mantidas = (SELECT COUNT(*) FROM mail_queue WHERE status = 'pending' AND @modo_fila = 'manter');

DELETE FROM password_resets;
SET @password_resets = ROW_COUNT();

DELETE FROM login_attempts;
SET @login_attempts = ROW_COUNT();

-- (int) do PHP: texto não numérico vale 0.
SET @epoca_atual = COALESCE((SELECT CAST(setting_value AS SIGNED) FROM settings
                              WHERE setting_key = 'security.session_epoch'), 0);
SET @epoca = GREATEST(UNIX_TIMESTAMP(), @epoca_atual + 1);
INSERT INTO settings (setting_key, setting_value) VALUES ('security.session_epoch', CAST(@epoca AS CHAR))
    ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value);

SELECT @modo_fila AS modo_fila, @fila_canceladas AS fila_canceladas, @fila_apagadas AS fila_apagadas,
       @fila_mantidas AS fila_mantidas, @password_resets AS password_resets,
       @login_attempts AS login_attempts, @epoca AS epoca_de_sessao;
