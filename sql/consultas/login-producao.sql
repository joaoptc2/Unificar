-- ============================================================================
--  Login (itens L1–L10 de docs/analise-comportamentos-legado.md) —
--  consultas para o DONO rodar em PRODUÇÃO. Passo a passo em
--  docs/correcoes-login-producao.md.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Nada é corrigido automaticamente:
--  os modelos de correção do fim do arquivo estão COMENTADOS e valem para uma
--  conta por vez, depois de revisar o resultado do SELECT correspondente.
--
--  Rodar com:  mariadb <banco> < sql/consultas/login-producao.sql
--  (ou bloco a bloco, no cliente do banco).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) ANTES de publicar (L9): usuários ou e-mails com ":".
--    Deve vir VAZIO. O login novo recusa qualquer texto com ":"; quem estiver
--    aqui deixa de entrar por esse texto e precisa de outro usuário/e-mail
--    (Administração > Usuários) antes da publicação.
-- ----------------------------------------------------------------------------
SELECT id, username, email, active
  FROM users
 WHERE username LIKE '%:%' OR email LIKE '%:%';

-- ----------------------------------------------------------------------------
-- 2) ANTES de publicar (L5): e-mail de uma conta igual ao usuário de outra.
--    Vazio = o risco era só futuro (as telas agora recusam a colisão). Cada
--    linha: depois da publicação, o texto passa a entrar na conta DONA DO
--    USUÁRIO (usuario_id); a dona do e-mail (email_id) entra pelo próprio
--    usuário. Corrigir trocando o e-mail de uma das duas na Administração.
-- ----------------------------------------------------------------------------
SELECT a.id AS usuario_id, a.username AS texto_em_comum, a.active AS usuario_ativo,
       b.id AS email_id, b.username AS usuario_da_dona_do_email, b.active AS email_ativo
  FROM users a
  JOIN users b ON a.username = b.email AND a.id <> b.id;

-- ----------------------------------------------------------------------------
-- 3) L6 — contas JÁ vinculadas ao Moodle e que têm senha própria.
--    O vínculo antigo casava por usuário ou e-mail e pode ter juntado duas
--    pessoas numa conta. Vínculos já gravados CONTINUAM valendo depois da
--    correção: revisar uma a uma (a pessoa do Moodle é a dona desta conta?).
--    auth_source = 'local' com moodle_user_id preenchido é o sinal mais forte
--    de vínculo feito pelo código antigo numa conta que já existia.
-- ----------------------------------------------------------------------------
SELECT id, username, email, name, auth_source, moodle_user_id, is_admin, active,
       last_login_at, created_at
  FROM users
 WHERE moodle_user_id IS NOT NULL AND password_hash IS NOT NULL
 ORDER BY is_admin DESC, id;

-- 3b) Mais de uma conta com o MESMO moodle_user_id (deve vir vazio).
SELECT moodle_user_id, COUNT(*) AS contas, GROUP_CONCAT(id ORDER BY id) AS ids
  FROM users
 WHERE moodle_user_id IS NOT NULL
 GROUP BY moodle_user_id
HAVING COUNT(*) > 1;

-- 3c) Administradores com vínculo ao Moodle (revisar primeiro: o "admin" do
--     Moodle entrava no "admin" do portal).
SELECT id, username, email, name, moodle_user_id, last_login_at
  FROM users
 WHERE is_admin <> 0 AND moodle_user_id IS NOT NULL;

-- 3d) Rastro do que o login fez com contas do Moodle (só a partir da correção
--     há 'user.moodle_link' e 'user.moodle_link_refused'; antes, só a criação).
SELECT id, created_at, action, entity_id AS conta, details, ip_address
  FROM audit_log
 WHERE action IN ('user.provision_moodle', 'user.moodle_link', 'user.moodle_link_refused')
 ORDER BY id DESC
 LIMIT 200;

-- 3e) L6 — contas SÓ do Moodle (sem senha própria) já vinculadas. O código
--     antigo TROCAVA o moodle_user_id de uma conta assim quando entrava pelo
--     Moodle alguém de OUTRO id com o mesmo usuário ou e-mail: a conta
--     passava a ser de quem entrou por último, e o banco não guarda o id
--     anterior. Para cada linha, conferir no Moodle se o usuário daquele id é
--     esta pessoa: Administração do site > Usuários (pelo id), ou o web
--     service core_user_get_users_by_field com field=id e o moodle_user_id.
--     Se o usuário (username) do Moodle para aquele id não for o desta linha,
--     o vínculo foi trocado: ver o modelo (c) no fim do arquivo.
SELECT id, username, email, name, moodle_user_id, active, last_login_at, created_at
  FROM users
 WHERE moodle_user_id IS NOT NULL AND password_hash IS NULL
 ORDER BY last_login_at DESC, id;

-- 3f) Depois da publicação, acompanhar as recusas 'conta_com_outro_vinculo':
--     alguém entrou certo no Moodle, mas o usuário/e-mail dele casa com uma
--     conta vinculada a OUTRO id. Pode ser um homônimo legítimo, ou o dono da
--     conta cujo vínculo foi trocado pelo código antigo (3e).
SELECT a.id, a.created_at, a.entity_id AS conta, u.username, u.moodle_user_id AS vinculo_atual,
       JSON_VALUE(a.details, '$.moodle_user_id') AS moodle_id_recusado, a.ip_address
  FROM audit_log a
  LEFT JOIN users u ON u.id = a.entity_id
 WHERE a.action = 'user.moodle_link_refused'
   AND JSON_VALUE(a.details, '$.motivo') = 'conta_com_outro_vinculo'
 ORDER BY a.id DESC
 LIMIT 200;

-- 3g) L6 — contas locais SEM senha, SEM vínculo e ATIVAS. Pela regra nova,
--     são as únicas que o login ainda vincula sozinho a quem entrar pelo
--     Moodle com o mesmo usuário ou e-mail (com autocadastro no Moodle, vale
--     também para administradores). São raras (a Administração exige senha e
--     o Moodle sempre grava o vínculo), mas cada linha deve ser conferida:
--     definir uma senha na Administração > Usuários tira a conta da regra.
--     Administradores primeiro.
SELECT id, username, email, name, is_admin, auth_source, created_at, last_login_at
  FROM users
 WHERE password_hash IS NULL AND moodle_user_id IS NULL AND active = 1
 ORDER BY is_admin DESC, id;

-- 3h) Funcionários do RH vinculados a uma conta que veio do Moodle (ou sem
--     senha do portal) com usuário de 11 dígitos (forma de CPF). Até
--     08/12/2026, quem criasse no Moodle um usuário igual ao CPF de um
--     funcionário ainda sem acesso e entrasse no portal ganhava uma conta com
--     esse usuário; quando o RH cadastrava o funcionário, o portal vinculava
--     essa conta a ele ("senha mantida"), com o Meu espaço, as vacinas e as
--     solicitações dele. Desde a correção o RH recusa esse vínculo automático
--     (auditoria 'employee_access.link_refused'), mas os vínculos antigos
--     continuam. Revisar UMA A UMA com a pessoa: a conta do Moodle
--     (moodle_user_id) é dela? Se não for, desfazer o vínculo pela ficha do
--     funcionário no RH (ou chamar o suporte) e criar o acesso de novo.
--     'vinculado_em' é o registro de auditoria do vínculo, quando houver.
SELECT e.id AS funcionario_id, e.full_name AS funcionario, u.id AS conta_id, u.username,
       u.email, u.name AS nome_na_conta, u.auth_source, u.moodle_user_id,
       u.password_hash IS NULL AS sem_senha_do_portal, u.created_at AS conta_criada_em,
       (SELECT MIN(a.created_at) FROM audit_log a
         WHERE a.entity = 'users' AND a.entity_id = CAST(u.id AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_unicode_ci
           AND a.action IN ('employee_access.link', 'employee_access.create')) AS vinculado_em
  FROM rh_user_profile p
  JOIN users u ON u.id = p.user_id
  JOIN rh_employees e ON e.id = p.employee_id
 WHERE u.username REGEXP '^[0-9]{11}$'
   AND (u.moodle_user_id IS NOT NULL OR u.auth_source = 'moodle' OR u.password_hash IS NULL)
 ORDER BY u.created_at;

--     3i) Depois da publicação, as recusas do RH (vínculo automático negado):
SELECT a.id, a.created_at, a.entity_id AS conta, a.details
  FROM audit_log a
 WHERE a.action = 'employee_access.link_refused'
 ORDER BY a.id DESC
 LIMIT 200;

-- ----------------------------------------------------------------------------
-- 4) L6 — o usuário "admin" do portal (recomendação: trocar o nome).
-- ----------------------------------------------------------------------------
SELECT id, username, email, is_admin, active, moodle_user_id, two_factor_enabled, last_login_at
  FROM users
 WHERE username = 'admin';

-- ----------------------------------------------------------------------------
-- 5) L3/L8, etapa 2 — medir as falhas por IP antes de calibrar
--    security.login_max_attempts_ip. login_attempts guarda só ~2 dias (a
--    limpeza apaga o que é mais velho): rodar UMA VEZ POR DIA durante
--    algumas semanas e anotar o resultado.
--
--    5a) maior número de falhas de um mesmo IP em qualquer janela de 15 min
--        (as 20 piores janelas). Só identificadores que são IP de verdade
--        (IS_IPV4/IS_IPV6): as chaves internas (conta:, 2fa:, senha:), os
--        textos digitados sem conta ('login:<texto>') e as do canal de
--        denúncias ('denuncia@<ip>') ficam de fora.
-- ----------------------------------------------------------------------------
SELECT a.identifier AS ip, a.attempted_at AS inicio_da_janela, COUNT(*) AS falhas_em_15_min
  FROM login_attempts a
  JOIN login_attempts b
    ON b.identifier = a.identifier AND b.success = 0
   AND b.attempted_at >= a.attempted_at
   AND b.attempted_at < a.attempted_at + INTERVAL 15 MINUTE
 WHERE a.success = 0
   AND (IS_IPV4(a.identifier) OR IS_IPV6(a.identifier))
 GROUP BY a.id, a.identifier, a.attempted_at
 ORDER BY falhas_em_15_min DESC
 LIMIT 20;

--    5b) por IP, no período guardado: falhas, acertos e contas distintas
--        tentadas (muitas contas num IP só = ou o NAT do hospital, ou alguém
--        testando senhas).
SELECT ip.identifier AS ip,
       SUM(ip.success = 0) AS falhas,
       SUM(ip.success = 1) AS acertos,
       MIN(ip.attempted_at) AS desde,
       MAX(ip.attempted_at) AS ate
  FROM login_attempts ip
 WHERE IS_IPV4(ip.identifier) OR IS_IPV6(ip.identifier)
 GROUP BY ip.identifier
 ORDER BY falhas DESC
 LIMIT 20;

-- ----------------------------------------------------------------------------
-- 6) L10 — senhas gravadas com outro custo/formato que não "$2y$12$" (contas
--    migradas dos sistemas antigos, em geral "$2y$10$"). Conferir um hash de
--    custo 10 é ~4x mais rápido que o de custo 12, e a diferença de tempo
--    dizia de fora que a conta existe. Desde a correção o login certo regrava
--    o hash com custo 12; este número deve cair com o uso. Contas que nunca
--    mais entram continuam aqui (avaliar com o RH se devem ser desativadas).
-- ----------------------------------------------------------------------------
SELECT LEFT(password_hash, 7) AS formato_e_custo, COUNT(*) AS contas,
       SUM(active = 1) AS ativas, MAX(last_login_at) AS ultimo_login
  FROM users
 WHERE password_hash IS NOT NULL
 GROUP BY LEFT(password_hash, 7)
 ORDER BY contas DESC;

-- ----------------------------------------------------------------------------
-- 7) L10, decisão do dono (09/12/2026): reenvio em massa da senha padrão
--    (login = CPF, senha = nascimento ddmmaaaa, troca obrigatória). Passo a
--    passo no §5 de docs/correcoes-login-producao.md. Só contagens: nenhum
--    nome, CPF, data ou hash sai daqui.
--
--    7a) contas por formato/custo do hash, separando as vinculadas a
--        funcionário (as que o reenvio alcança) das demais (administradores e
--        contas da Administração > Usuários: cada uma troca a própria senha).
-- ----------------------------------------------------------------------------
SELECT CASE WHEN u.password_hash IS NULL OR u.password_hash = '' THEN 'sem senha local'
            ELSE LEFT(u.password_hash, 7) END AS formato_e_custo,
       SUM(p.user_id IS NOT NULL) AS vinculadas_a_funcionario,
       SUM(p.user_id IS NULL) AS sem_funcionario,
       COUNT(*) AS contas
  FROM users u
  LEFT JOIN rh_user_profile p ON p.user_id = u.id AND p.employee_id IS NOT NULL
 GROUP BY formato_e_custo
 ORDER BY contas DESC;

--    7b) contas vinculadas a funcionário por motivo, nos dois escopos: a MESMA
--        regra da tela e do script (EmployeeAccess::motivoForaDoReenvio; a
--        primeira condição que vale é o motivo). 'redefinida' = recebe a senha
--        padrão. Rodar ANTES do reenvio (conferir com a prévia da tela ou o
--        script sem --aplicar) e DEPOIS (a linha 'redefinida' do escopo
--        padrão vai a 0; 'ja_custo_12' cresce). Só nas fronteiras de 14 e 100
--        anos a contagem pode diferir da tela por um dia (CURDATE do banco x
--        data do PHP, em fusos diferentes; em 29/02 os dois já fazem a mesma
--        conta, 28/02 quando o dia não existe). Custo 12 = "$2y$12$", "$2a$12$" ou "$2b$12$"
--        (EmployeeAccess::REENVIO_PREFIXOS_CUSTO_12: o mesmo tempo de
--        conferência, sem o resíduo do L10); no 7a os três aparecem separados.
WITH r AS (
  SELECT LEFT(COALESCE(u.password_hash, ''), 7) IN ('$2y$12$', '$2a$12$', '$2b$12$') AS custo_12,
         CASE
           WHEN u.is_admin <> 0 THEN 'administrador'
           WHEN e.anonymized_at IS NOT NULL OR u.username LIKE 'anon\_%' THEN 'conta_anonimizada'
           WHEN u.active <> 1 THEN 'conta_inativa'
           WHEN e.status = 'afastado' THEN 'funcionario_afastado'
           WHEN e.status <> 'ativo' THEN 'funcionario_desligado'
           WHEN (u.password_hash IS NULL OR u.password_hash = '')
                AND (u.moodle_user_id IS NOT NULL OR u.auth_source = 'moodle') THEN 'conta_so_moodle'
           WHEN CHAR_LENGTH(REGEXP_REPLACE(e.cpf, '[^0-9]', '')) <> 11
                OR u.username <> REGEXP_REPLACE(e.cpf, '[^0-9]', '') THEN 'login_diferente_do_cpf'
           WHEN e.birth_date IS NULL OR MONTH(e.birth_date) = 0 OR DAYOFMONTH(e.birth_date) = 0
                OR e.birth_date < CURDATE() - INTERVAL 100 YEAR
                OR e.birth_date > CURDATE() - INTERVAL 14 YEAR THEN 'sem_nascimento_valido'
           ELSE 'redefinida'
         END AS motivo
    FROM rh_user_profile p
    JOIN users u ON u.id = p.user_id
    JOIN rh_employees e ON e.id = p.employee_id
)
SELECT motivo, SUM(padrao) AS escopo_padrao, SUM(todas) AS todas_as_contas
  FROM (
    SELECT CASE WHEN custo_12 THEN 'ja_custo_12' ELSE motivo END AS motivo, 1 AS padrao, 0 AS todas FROM r
    UNION ALL
    SELECT motivo, 0, 1 FROM r
  ) x
 GROUP BY motivo
 ORDER BY FIELD(motivo, 'redefinida', 'ja_custo_12', 'administrador', 'conta_anonimizada', 'conta_inativa',
                'funcionario_desligado', 'funcionario_afastado', 'conta_so_moodle', 'login_diferente_do_cpf',
                'sem_nascimento_valido');

--    7c) depois do reenvio, acompanhar: por dia de reenvio, quantas contas
--        foram redefinidas, quantas já entraram e quantas ainda não trocaram a
--        senha (= a senha delas ainda é a data de nascimento). As que ficarem
--        semanas sem trocar: o RH confirma com a pessoa que recebeu o aviso.
SELECT DATE(a.created_at) AS reenvio_em,
       COUNT(DISTINCT u.id) AS redefinidas,
       COUNT(DISTINCT CASE WHEN u.last_login_at >= a.created_at THEN u.id END) AS ja_entraram,
       COUNT(DISTINCT CASE WHEN u.force_password_change = 1 THEN u.id END) AS ainda_sem_trocar
  FROM audit_log a
  JOIN users u ON u.id = CAST(a.entity_id AS UNSIGNED)
 WHERE a.action = 'employee_access.reset'
   AND a.details LIKE '%"origem":"reenvio_em_massa"%'
 GROUP BY DATE(a.created_at)
 ORDER BY reenvio_em;

-- ============================================================================
--  MODELOS DE CORREÇÃO — COMENTADOS. Uma conta por vez, só depois de revisar
--  o SELECT 3 e confirmar com a pessoa. Trocar <ID> e <MOODLE_ID> pelos
--  valores da linha revisada; o WHERE confere os dois para não pegar outra.
-- ============================================================================

-- (a) Desfazer um vínculo errado (a pessoa do Moodle NÃO é a dona da conta):
--     a dona continua entrando com a senha dela, e a pessoa do Moodle deixa
--     de entrar nesta conta. ATENÇÃO: no caso mais comum (mesmo usuário ou
--     mesmo e-mail nos dois sistemas), o próximo login dela pelo Moodle é
--     RECUSADO ("Credenciais inválidas.", auditoria conta_com_senha_local),
--     porque o texto dela continua casando com esta conta, que tem senha. Ela
--     só ganha conta própria automaticamente se o usuário E o e-mail dela no
--     Moodle não casarem com nenhuma conta daqui. Senão: avisar a pessoa,
--     criar para ela uma conta na Administração > Usuários com OUTRO usuário
--     e e-mail (a tela exige uma senha inicial; ela não precisa usá-la) e
--     vinculá-la pelo modelo (c). Conta vinculada pelo id entra pelo Moodle
--     mesmo quando o texto digitado casa com outra conta.
-- SELECT id, username, email, name, moodle_user_id FROM users WHERE id = <ID> AND moodle_user_id = <MOODLE_ID>;
-- UPDATE users SET moodle_user_id = NULL WHERE id = <ID> AND moodle_user_id = <MOODLE_ID>;

-- (b) O nome/e-mail da conta foi trocado pelos do Moodle (cenário 1 da
--     análise): corrigir na Administração > Usuários (a tela recusa colisão),
--     e redefinir a senha se o e-mail trocado era do atacante.

-- (c) Vincular uma conta ao id CERTO do Moodle (vínculo trocado, achado no
--     3e/3f, ou a conta nova criada no caso do modelo (a)). <ID_CERTO> é o id
--     do Moodle conferido lá com a pessoa; <ID_ATUAL> é o moodle_user_id que
--     está na linha agora (NULL numa conta nova: use "moodle_user_id IS NULL").
--     Antes, conferir que nenhuma outra conta já tem <ID_CERTO> (deve vir vazio):
-- SELECT id, username FROM users WHERE moodle_user_id = <ID_CERTO>;
-- SELECT id, username, email, name, moodle_user_id FROM users WHERE id = <ID> AND moodle_user_id = <ID_ATUAL>;
-- UPDATE users SET moodle_user_id = <ID_CERTO> WHERE id = <ID> AND moodle_user_id = <ID_ATUAL>;
