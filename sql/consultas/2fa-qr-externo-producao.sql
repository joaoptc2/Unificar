-- ============================================================================
--  U1 das correções urgentes da migração total (docs/correcoes-legado.md):
--  QR do 2FA que era gerado por serviço externo — consultas para o DONO rodar
--  em PRODUÇÃO.
--
--  Até esta correção, a tela "Senha e 2FA" mostrava o QR como uma imagem de
--  api.qrserver.com com a URI otpauth:// na URL: cada vez que a etapa de
--  configuração abria, o navegador da pessoa mandava a esse serviço o SEGREDO
--  do TOTP, o e-mail dela e o nome do portal (mesmo que ela digitasse a chave
--  em vez de ler o QR — a imagem carregava sozinha). O segredo continua o
--  mesmo enquanto a pessoa não desativar e ativar o 2FA de novo.
--
--  Como se separa o exposto do seguro: a tela nova grava {"qr":"local"} no
--  `details` da auditoria '2fa.enable', e só ativa segredos gerados por ela
--  (o que ficou pendente na sessão pela tela de antes é descartado). Então o
--  segredo de uma conta com 2FA ativo é seguro SÓ se a última ativação dela
--  tem essa marca; sem a marca (ou sem registro de ativação), ele passou pelo
--  serviço externo. Não depende de hora nem do fuso do servidor — pode rodar
--  antes ou depois de publicar, a qualquer tempo. (O antigo parâmetro
--  @publicacao não é mais usado; passá-lo não muda nada.)
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Sai só id, se é administrador, se
--  está ativa e a data da última ativação — sem nome, e-mail ou segredo. O
--  nome de cada id está em Administração > Usuários.
--
--    mariadb <banco> < sql/consultas/2fa-qr-externo-producao.sql
-- ============================================================================

SET NAMES utf8mb4;

-- ----------------------------------------------------------------------------
-- 1) Contagem. com_2fa = contas com 2FA ativo; segredo_exposto = as que não
--    têm a marca da tela nova na última ativação: o segredo delas passou pelo
--    serviço externo.
-- ----------------------------------------------------------------------------
SELECT COUNT(*) AS com_2fa,
       COALESCE(SUM(NOT t.local_), 0) AS segredo_exposto,
       COALESCE(SUM(NOT t.local_ AND t.is_admin = 1), 0) AS administradores_expostos
  FROM (SELECT u.id, u.is_admin,
               COALESCE((SELECT a.details = '{"qr":"local"}' FROM audit_log a
                          WHERE a.action = '2fa.enable' AND a.user_id = u.id
                          ORDER BY a.id DESC LIMIT 1), 0) AS local_
          FROM users u
         WHERE u.two_factor_enabled = 1) t;

-- ----------------------------------------------------------------------------
-- 2) As contas com o segredo exposto, administradores primeiro. Cada pessoa
--    resolve sozinha em "Senha e 2FA": Desativar (com o código atual) e
--    Configurar 2FA de novo — o segredo novo já não sai do portal. Até lá o
--    2FA continua funcionando; o risco é de quem tiver o segredo E a senha.
-- ----------------------------------------------------------------------------
SELECT t.id AS user_id, t.is_admin, t.active, t.ativado_em
  FROM (SELECT u.id, u.is_admin, u.active,
               (SELECT MAX(a.created_at) FROM audit_log a
                 WHERE a.action = '2fa.enable' AND a.user_id = u.id) AS ativado_em,
               COALESCE((SELECT a.details = '{"qr":"local"}' FROM audit_log a
                          WHERE a.action = '2fa.enable' AND a.user_id = u.id
                          ORDER BY a.id DESC LIMIT 1), 0) AS local_
          FROM users u
         WHERE u.two_factor_enabled = 1) t
 WHERE NOT t.local_
 ORDER BY t.is_admin DESC, t.id;
