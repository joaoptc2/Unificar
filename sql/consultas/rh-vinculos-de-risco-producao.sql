-- ============================================================================
--  RH — vínculos de conta de risco (PDR1) — consulta para o DONO rodar em
--  PRODUÇÃO, na preparação da virada (etapa 11 de
--  webapp/docs/migracao-total.md).
--
--  No PHP, quem opera o RH (employees.edit ou employee_access.manage)
--  vincula a um funcionário qualquer conta, inclusive a de um administrador
--  sem 2FA ou a de uma pessoa com grupos e permissões, e redefine a senha
--  dela para a data de nascimento do funcionário (força a troca no próximo
--  login e reativa a conta): quem sabe a data entra com a conta
--  (webapp/docs/porte-rh.md §6, PDR1 e a extensão da revisão 1). Por decisão
--  do dono de 24/12/2026 o PHP não é corrigido até a virada; o app novo
--  recusa o administrador (XR10) e só vincula ou redefine a conta "comum"
--  (DR19). Esta consulta acha o que já pode ter acontecido:
--
--    1) vínculos de funcionário (rh_user_profile) com conta de administrador;
--    2) contas de administrador com a troca de senha obrigatória pendente e
--       sem 2FA — o rastro de uma senha redefinida pelo RH que ninguém
--       trocou ainda (também aparece o administrador recém-criado que nunca
--       entrou: confira);
--    3) contas vinculadas a funcionário que não são "comuns": em algum grupo
--       ou com concessão individual além do preset `funcionario` do RH (os
--       módulos de uso pessoal, que todos têm, não contam; a negação também
--       não). Pode listar a mais: uma concessão antiga que não dá nada a
--       mais, ou o funcionário que é mesmo gestor. Confira cada id pela
--       Administração (ficha de permissões da conta) e pela ficha do
--       funcionário.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT) e só devolve ids, contagens e
--  marcas 0/1: nada de nome, login, e-mail, CPF ou data de nascimento.
--
--  Rodar com:  mariadb <banco> < sql/consultas/rh-vinculos-de-risco-producao.sql
-- ============================================================================

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 0) O tamanho do problema, numa linha (cada coluna conta as linhas do bloco
--    de mesmo número).
-- ----------------------------------------------------------------------------
SELECT
    (SELECT COUNT(*)
       FROM rh_user_profile p
       JOIN users u ON u.id = p.user_id
      WHERE p.employee_id IS NOT NULL AND u.is_admin = 1) AS vinculos_com_administrador,
    (SELECT COUNT(*)
       FROM users u
      WHERE u.is_admin = 1 AND u.force_password_change = 1 AND u.two_factor_enabled = 0) AS administradores_sem_2fa_com_troca_pendente,
    (SELECT COUNT(*)
       FROM rh_user_profile p
       JOIN users u ON u.id = p.user_id
      WHERE p.employee_id IS NOT NULL
        AND u.is_admin = 0
        AND (EXISTS (SELECT 1 FROM user_group_members g WHERE g.user_id = u.id)
             OR EXISTS (
                 SELECT 1
                   FROM permission_grants c
                  WHERE c.subject_type = 'user'
                    AND c.subject_id = u.id
                    AND c.allowed = 1
                    AND c.module_slug <> 'meu'
                    AND NOT (c.module_slug = 'rh'
                             AND c.perm_key IN ('my.view', 'requests.view', 'requests.create', 'announcements.view',
                                                'surveys.view', 'rewards.view', 'complaints.create'))))) AS vinculadas_nao_comuns;

-- ----------------------------------------------------------------------------
-- 1) Vínculos de funcionário com conta de administrador, um por linha.
--    conta_id:        a conta (Administração › Usuários)
--    funcionario_id:  o funcionário (RH › Funcionários)
--    ativa:           1 = a conta está ativa
--    troca_pendente:  1 = a próxima entrada exige trocar a senha
--    com_2fa:         1 = a conta tem 2FA
-- ----------------------------------------------------------------------------
SELECT u.id AS conta_id,
       p.employee_id AS funcionario_id,
       u.active AS ativa,
       u.force_password_change AS troca_pendente,
       u.two_factor_enabled AS com_2fa
  FROM rh_user_profile p
  JOIN users u ON u.id = p.user_id
 WHERE p.employee_id IS NOT NULL
   AND u.is_admin = 1
 ORDER BY u.id;

-- ----------------------------------------------------------------------------
-- 2) Administradores sem 2FA com a troca de senha obrigatória pendente.
--    conta_id:     a conta
--    ativa:        1 = a conta está ativa
--    vinculada:    1 = ligada a um funcionário (bloco 1)
--    ja_entrou:    1 = já entrou alguma vez (0 = conta nova: confira)
-- ----------------------------------------------------------------------------
SELECT u.id AS conta_id,
       u.active AS ativa,
       (SELECT COUNT(*) FROM rh_user_profile p WHERE p.user_id = u.id AND p.employee_id IS NOT NULL) AS vinculada,
       (u.last_login_at IS NOT NULL) AS ja_entrou
  FROM users u
 WHERE u.is_admin = 1
   AND u.force_password_change = 1
   AND u.two_factor_enabled = 0
 ORDER BY u.id;

-- ----------------------------------------------------------------------------
-- 3) Contas vinculadas a funcionário que não são "comuns" (DR19).
--    conta_id:        a conta
--    funcionario_id:  o funcionário
--    ativa:           1 = a conta está ativa
--    grupos:          em quantos grupos a conta está
--    concessoes:      concessões individuais além do preset funcionario
--    troca_pendente:  1 = a próxima entrada exige trocar a senha
-- ----------------------------------------------------------------------------
SELECT conta_id, funcionario_id, ativa, grupos, concessoes, troca_pendente
  FROM (
      SELECT u.id AS conta_id,
             p.employee_id AS funcionario_id,
             u.active AS ativa,
             (SELECT COUNT(*) FROM user_group_members g WHERE g.user_id = u.id) AS grupos,
             (SELECT COUNT(*)
                FROM permission_grants c
               WHERE c.subject_type = 'user'
                 AND c.subject_id = u.id
                 AND c.allowed = 1
                 AND c.module_slug <> 'meu'
                 AND NOT (c.module_slug = 'rh'
                          AND c.perm_key IN ('my.view', 'requests.view', 'requests.create', 'announcements.view',
                                             'surveys.view', 'rewards.view', 'complaints.create'))) AS concessoes,
             u.force_password_change AS troca_pendente
        FROM rh_user_profile p
        JOIN users u ON u.id = p.user_id
       WHERE p.employee_id IS NOT NULL
         AND u.is_admin = 0
  ) t
 WHERE grupos > 0 OR concessoes > 0
 ORDER BY conta_id;
