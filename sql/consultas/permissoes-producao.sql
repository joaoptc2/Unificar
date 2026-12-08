-- ============================================================================
--  Permissões (itens PM1, PM4–PM7 de docs/analise-comportamentos-legado.md) —
--  consultas para o DONO rodar em PRODUÇÃO. Passo a passo em
--  docs/correcoes-permissoes-producao.md.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Nada é corrigido automaticamente: a
--  revisão das negações do "Meu espaço" é feita pela própria ficha de
--  permissões (Administração > Usuários > Permissões, endereço
--  index.php?m=admin&a=user_perms&id=<user_id>), uma pessoa por vez, depois
--  de conferir com quem gravou — uma negação pode ter sido intencional.
--
--  As consultas devolvem o id e o nome da pessoa (o que a tela de usuários já
--  mostra ao administrador) — sem CPF, e-mail ou usuário de login.
--
--  A comparação EXATA com o catálogo de cada module.php (chave que não existe
--  mais, '*', 'documents.*') está em scripts/permissoes-revisar.php, também
--  somente leitura: o catálogo vive no código, não no banco.
--
--  Rodar com:
--    mariadb --default-character-set=utf8mb4 <banco> < sql/consultas/permissoes-producao.sql
--  (ou bloco a bloco, no cliente do banco). O arquivo começa com SET NAMES
--  utf8mb4: sem isso o cliente padrão do MariaDB conecta em latin1 e os nomes
--  acentuados dos blocos 1 e 4 saem trocados. A colação vai junto
--  (utf8mb4_unicode_ci, a das tabelas): só "SET NAMES utf8mb4" deixa a conexão
--  em utf8mb4_general_ci na MariaDB 10.x, e o bloco 2 parava com "Illegal mix
--  of collations" (ERROR 1267) — o cliente em lote para no primeiro erro, e os
--  blocos 2 a 7 não rodavam.
-- ============================================================================

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 1) PM1 — negações individuais gravadas no "Meu espaço" (módulo 'meu').
--    É o alvo da revisão. Antes da correção, salvar a ficha de quem é membro
--    de um grupo que concede alguma caixa do Meu espaço gravava como NEGAÇÃO
--    todas as caixas que o grupo não concede (a ficha as mostrava
--    desmarcadas por engano), e a pessoa perdia e-mail, tarefas, notas,
--    formulários e solicitações.
--    Como ler:
--      - em_grupo_que_concede_meu = 1 e concedidas_por_grupo preenchido:
--        perfil do defeito; se chaves_negadas são "tudo menos o que o grupo
--        concede", é quase certo que foi a ficha (e não uma decisão);
--      - em_grupo_que_concede_meu = 0: NÃO exclui o defeito. O cálculo com
--        defeito também partia das concessões INDIVIDUAIS no Meu espaço (o
--        mesmo salvamento as apagava). Se chaves_negadas são só caixas
--        criadas depois da versão inicial (agenda, notas e tarefas livres;
--        solicitações, e-mail, assistente e formulários negados), é possível
--        defeito — scripts/permissoes-revisar.php marca esses como
--        "POSSÍVEL DEFEITO sem grupo". Os demais, provavelmente intencionais;
--      - ultima_gravacao: setUserGrants apaga e regrava as linhas do módulo
--        a cada salvamento, então é a data do último salvamento da ficha.
-- ----------------------------------------------------------------------------
SELECT u.id                                   AS user_id,
       u.name                                 AS nome,
       u.active                               AS ativo,
       u.is_admin                             AS admin,
       COUNT(*)                               AS qtd_negadas,
       GROUP_CONCAT(g.perm_key ORDER BY g.perm_key SEPARATOR ', ') AS chaves_negadas,
       MAX(g.granted_at)                      AS ultima_gravacao,
       GROUP_CONCAT(DISTINCT g.granted_by)    AS gravado_por_user_id,
       EXISTS (SELECT 1 FROM permission_grants gg
                 JOIN user_group_members m ON m.group_id = gg.subject_id
                WHERE gg.subject_type = 'group' AND m.user_id = u.id
                  AND gg.module_slug = 'meu' AND gg.allowed = 1) AS em_grupo_que_concede_meu,
       (SELECT GROUP_CONCAT(DISTINCT gg.perm_key ORDER BY gg.perm_key SEPARATOR ', ')
          FROM permission_grants gg
          JOIN user_group_members m ON m.group_id = gg.subject_id
         WHERE gg.subject_type = 'group' AND m.user_id = u.id
           AND gg.module_slug = 'meu' AND gg.allowed = 1)  AS concedidas_por_grupo
  FROM permission_grants g
  JOIN users u ON u.id = g.subject_id
 WHERE g.subject_type = 'user' AND g.module_slug = 'meu' AND g.allowed = 0
 GROUP BY u.id, u.name, u.active, u.is_admin
 ORDER BY em_grupo_que_concede_meu DESC, qtd_negadas DESC, u.id;

-- ----------------------------------------------------------------------------
-- 2) PM1 — salvamentos da ficha dessas pessoas (quem salvou e quando).
--    O registro antigo não guarda o que mudou (details vazio); a partir da
--    correção, details traz {"concedidas": {...}, "revogadas": {...}}.
--    Ajuda a perguntar a quem salvou se a negação foi de propósito.
-- ----------------------------------------------------------------------------
SELECT a.entity_id        AS user_id,
       a.created_at       AS salvo_em,
       a.user_id          AS salvo_por_user_id,
       adm.name           AS salvo_por,
       a.details
  FROM audit_log a
  LEFT JOIN users adm ON adm.id = a.user_id
 WHERE a.action = 'perms.user_update' AND a.entity = 'users'
   AND a.entity_id IN (SELECT CAST(subject_id AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_unicode_ci
                         FROM permission_grants
                        WHERE subject_type = 'user' AND module_slug = 'meu' AND allowed = 0)
 ORDER BY a.entity_id + 0, a.created_at;

-- ----------------------------------------------------------------------------
-- 3) PM1 — grupos que concedem caixas do Meu espaço (a condição do defeito)
--    e quantos membros cada um tem. Um grupo salvo com "Marcar tudo" no Meu
--    espaço ficou parcial quando o módulo ganhou caixas novas (6 → 11 → 14
--    → 15): é normal aparecer aqui. Depois da correção essas concessões não
--    mudam nada (o Meu espaço já é de todos), mas também não fazem mal.
-- ----------------------------------------------------------------------------
SELECT gr.id AS group_id, gr.name AS grupo,
       COUNT(DISTINCT gg.perm_key) AS qtd_caixas_meu,
       GROUP_CONCAT(DISTINCT gg.perm_key ORDER BY gg.perm_key SEPARATOR ', ') AS caixas_meu,
       (SELECT COUNT(*) FROM user_group_members m WHERE m.group_id = gr.id) AS membros
  FROM permission_grants gg
  JOIN user_groups gr ON gr.id = gg.subject_id
 WHERE gg.subject_type = 'group' AND gg.module_slug = 'meu' AND gg.allowed = 1
 GROUP BY gr.id, gr.name
 ORDER BY membros DESC, gr.id;

-- ----------------------------------------------------------------------------
-- 4) PM5/PM6 — linhas com módulo ou chave fora do padrão de caixa/espaço.
--    Deve vir vazio (só SQL à mão ou importação gravam assim). Depois da
--    publicação, cada linha passa a valer como o banco a compara:
--      - allowed = 0 (negação): passa a NEGAR de verdade (antes, 'RH' ou
--        'Agenda.View' não negava nada) — a pessoa PERDE o acesso;
--      - allowed = 1 (concessão): passa a conceder no módulo em minúsculas
--        (se a chave existir no catálogo) — a pessoa pode GANHAR o acesso.
--    Conferir cada linha com quem a gravou antes de publicar.
-- ----------------------------------------------------------------------------
SELECT g.id, g.subject_type, g.subject_id,
       CASE g.subject_type WHEN 'user' THEN u.name ELSE gr.name END AS sujeito,
       CONCAT('[', g.module_slug, ']') AS modulo_gravado,
       CONCAT('[', g.perm_key, ']')    AS chave_gravada,
       -- como o PHP corrigido lê (Perms::norm: minúsculas, espaços do FIM
       -- fora). Espaço ou tabulação no COMEÇO não é ignorado nem pelo banco
       -- nem pelo PHP: essa linha continua sem valer, antes e depois.
       CONCAT('[', LOWER(TRIM(TRAILING ' ' FROM g.module_slug)), ']') AS modulo_lido,
       CONCAT('[', LOWER(TRIM(TRAILING ' ' FROM g.perm_key)), ']')    AS chave_lida,
       g.allowed, g.granted_at, g.granted_by
  FROM permission_grants g
  LEFT JOIN users u        ON g.subject_type = 'user'  AND u.id  = g.subject_id
  LEFT JOIN user_groups gr ON g.subject_type = 'group' AND gr.id = g.subject_id
 WHERE BINARY g.module_slug <> LOWER(TRIM(g.module_slug))
    OR BINARY g.perm_key    <> LOWER(TRIM(g.perm_key))
 ORDER BY g.subject_type, g.subject_id, g.module_slug, g.perm_key;

-- ----------------------------------------------------------------------------
-- 5) PM4 — linhas que não têm a forma "recurso.ação" ('*', 'documents.*',
--    texto livre). Deve vir vazio. Depois da publicação, elas deixam de
--    conceder e de abrir o módulo no menu. Chave com a forma certa mas que
--    não existe (mais) no module.php não aparece aqui: rode
--    php scripts/permissoes-revisar.php.
-- ----------------------------------------------------------------------------
SELECT g.module_slug, g.perm_key, g.subject_type, g.allowed, COUNT(*) AS linhas
  FROM permission_grants g
 WHERE g.perm_key NOT REGEXP '^[A-Za-z0-9_]+\\.[A-Za-z0-9_]+ *$'
 GROUP BY g.module_slug, g.perm_key, g.subject_type, g.allowed
 ORDER BY g.module_slug, g.perm_key;

-- ----------------------------------------------------------------------------
-- 6) PM3 (mantido) — permissão com valor diferente de 0 e 1. Deve vir vazio.
--    Informativo: o comportamento não mudou (2 continua negando no caminho
--    comum e não negando no Meu espaço). A regra no banco é a decisão 38,
--    opcional e fora desta rodada.
-- ----------------------------------------------------------------------------
SELECT id, subject_type, subject_id, module_slug, perm_key, allowed
  FROM permission_grants
 WHERE allowed NOT IN (0, 1);

-- ----------------------------------------------------------------------------
-- 7) PM7 — administradores globais ativos AGORA. Depois da publicação, o
--    papel vale na hora para as sessões abertas: quem estiver aqui sem dever
--    perde o acesso de administrador na próxima tela que abrir, assim que
--    for rebaixado (Administração > Usuários) — sem esperar novo login. E
--    promover alguém também vale na hora.
-- ----------------------------------------------------------------------------
SELECT id AS user_id, name AS nome, last_login_at
  FROM users
 WHERE is_admin <> 0 AND active = 1
 ORDER BY id;

-- ============================================================================
--  MODELO DE CORREÇÃO — COMENTADO. Uma linha por vez, só se o dono
--  preferir SQL à ficha: apagar uma linha que o banco iguala a uma chave do
--  catálogo por acento ou caixa fora do ASCII ("email.víew" = "email.view"),
--  apontada por php scripts/permissoes-revisar.php (seção 1, "ATENÇÃO: o
--  banco iguala esta linha a ..."). O caminho recomendado é a ficha (a
--  gravação do módulo apaga a linha e grava a chave certa, com auditoria).
--  Trocar <ID> pelo número depois de "#" na saída do script; o SELECT tem de
--  devolver exatamente a linha listada (mesmo sujeito, módulo e chave).
--  Depois, regravar a permissão pela ficha, se ela deve valer.
-- ============================================================================
-- SELECT id, subject_type, subject_id, module_slug, perm_key, allowed, granted_at
--   FROM permission_grants WHERE id = <ID>;
-- DELETE FROM permission_grants WHERE id = <ID>;
