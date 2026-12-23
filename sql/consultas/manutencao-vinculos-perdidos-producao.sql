-- ============================================================================
--  Manutenção — vínculos apagados ao editar (correção urgente U7 da migração
--  total, 23/12/2026) — consulta para o DONO rodar em PRODUÇÃO.
--
--  Até esta correção, os formulários de edição da Manutenção só listavam o
--  que estava ativo, e salvar sem mexer no campo gravava NULL:
--    - OS: o equipamento que não está 'active' (em manutenção, quebrado,
--      inativo) e o responsável que perdeu service_orders.edit ou foi
--      desligado — a OS some do histórico, do custo e do MTBF do equipamento;
--    - local QR e checklist de limpeza: o setor inativo.
--
--  O PHP não guarda o valor anterior. A única pista segura é o equipamento
--  com que a OS NASCEU quando ela veio de um plano de manutenção (a rotina
--  diária escreve "Gerado automaticamente pelo plano de manutenção #N" no FIM
--  da descrição, depois da descrição livre do plano — vale a ÚLTIMA marca,
--  porque a descrição do plano pode trazer a marca de outro plano copiada de
--  uma OS antiga; o botão "Executar" grava a auditoria 'execute' do plano no
--  mesmo instante). O script scripts/manutencao-vinculos-perdidos.php usa estes
--  mesmos critérios: sem --aplicar só lista; com --aplicar religa SÓ as linhas
--  com situacao = 'religavel' do bloco 2. O resto é para a manutenção
--  conferir à mão (abrir a OS pelo número, o local ou o checklist pelo id).
--
--  O bloco 2 parte da consulta da especificação (webapp/docs/
--  porte-manutencao.md §13, item 4), conferida contra o schema: as OS sem
--  equipamento já editadas, menos as nascidas no QR (nascem sem equipamento)
--  — mas as do QR editadas DUAS vezes ou mais entram (a primeira edição pode
--  ter posto um equipamento, e a segunda, apagado).
--
--  Data de corte (ajuste da verificação, rodada 2): depois da publicação, a
--  tela de edição mostra o equipamento que saiu da lista, e "Nenhum" passa a
--  ser escolha de quem editou. Por isso o bloco 2 só dá 'religavel' à OS cuja
--  edição é ANTERIOR à publicação, lida da variável @publicado_em (a data e a
--  hora em que a versão corrigida entrou no ar, no fuso do portal). Sem a
--  variável (antes de publicar), toda edição conta como anterior.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT) e só devolve ids, números de OS,
--  contagens e o status do equipamento: nada de nome, título ou texto livre.
--
--  Rodar com:  mariadb <banco> < sql/consultas/manutencao-vinculos-perdidos-producao.sql
--  Depois de publicar, com a data de corte:
--    mariadb --init-command="SET @publicado_em='AAAA-MM-DD HH:MM:SS'" <banco> \
--      < sql/consultas/manutencao-vinculos-perdidos-producao.sql
-- ============================================================================

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 1) O tamanho do problema, numa linha (teto: nem toda linha perdeu algo —
--    "Nenhum" também pode ter sido escolhido de propósito).
--    os_sem_equipamento_editadas:  as OS do bloco 2
--    os_sem_responsavel_editadas:  as OS do bloco 3
--    locais_qr_sem_setor_editados: os locais do bloco 4
--    checklists_sem_setor_editados: os checklists do bloco 5
-- ----------------------------------------------------------------------------
SELECT
    (SELECT COUNT(*)
       FROM man_service_orders so
      WHERE so.equipment_id IS NULL
        AND EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada')
        AND NOT (EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id
                          AND h.action IN ('Criacao via QR Code', 'Solicitacao de limpeza via QR'))
                 AND (SELECT COUNT(*) FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada') < 2)
    ) AS os_sem_equipamento_editadas,
    (SELECT COUNT(*)
       FROM man_service_orders so
      WHERE so.assigned_to IS NULL
        AND EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada')
        AND (EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS criada')
             OR (SELECT COUNT(*) FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada') >= 2)
    ) AS os_sem_responsavel_editadas,
    (SELECT COUNT(*)
       FROM man_qr_locations ql
      WHERE ql.sector_id IS NULL
        AND EXISTS (SELECT 1 FROM audit_log a WHERE a.module = 'manutencao' AND a.entity = 'qr_locations'
                       AND a.action = 'update' AND a.entity_id = ql.id)
    ) AS locais_qr_sem_setor_editados,
    (SELECT COUNT(*)
       FROM man_cleaning_schedules cs
      WHERE cs.sector_id IS NULL
        AND EXISTS (SELECT 1 FROM audit_log a WHERE a.module = 'manutencao' AND a.entity = 'cleaning_schedules'
                       AND a.action = 'update' AND a.entity_id = cs.id)
    ) AS checklists_sem_setor_editados;

-- ----------------------------------------------------------------------------
-- 2) OS sem equipamento já editadas, uma por linha.
--    edicoes:                     quantas vezes a OS foi salva na edição
--    pista:                       'rotina' (OS da rotina diária, pela última
--                                 marca na descrição), 'executar' (botão
--                                 Executar do plano, pela auditoria) ou NULL
--                                 (sem pista)
--    marcas:                      quantas marcas da rotina a descrição tem
--    plano_id:                    o plano de onde a OS nasceu
--    equipamento_sugerido:        o equipamento desse plano (o de nascença)
--    status_do_equipamento_hoje:  active | maintenance | broken | inactive
--    situacao:
--      'religavel'                       editada uma vez só, antes de
--                                        @publicado_em (quando definida),
--                                        equipamento de nascença fora de uso
--                                        hoje e sem auditoria dele desde a
--                                        edição e, pela marca, uma marca só (o
--                                        script religa com --aplicar);
--      'conferir: equipamento sugerido'  pista existe, mas a OS foi editada
--                                        mais de uma vez, ou depois da
--                                        publicação, ou o equipamento está
--                                        ativo hoje, ou foi alterado depois da
--                                        edição, ou a descrição tem mais de
--                                        uma marca;
--      'conferir: sem pista'             nada no banco diz qual era.
-- ----------------------------------------------------------------------------
SELECT c.os_id,
       c.os_number,
       c.edicoes,
       c.pista,
       c.marcas,
       c.plano_id,
       e.id AS equipamento_sugerido,
       e.status AS status_do_equipamento_hoje,
       CASE
           WHEN e.id IS NULL THEN 'conferir: sem pista'
           WHEN c.edicoes = 1 AND e.status <> 'active' AND NOT (c.pista = 'rotina' AND c.marcas > 1)
                AND (@publicado_em IS NULL OR c.primeira_edicao < CAST(@publicado_em AS DATETIME))
                AND NOT EXISTS (SELECT 1 FROM audit_log a
                                 WHERE a.module = 'manutencao' AND a.entity = 'equipment'
                                   AND a.entity_id = e.id AND a.created_at >= c.primeira_edicao)
               THEN 'religavel'
           ELSE 'conferir: equipamento sugerido'
       END AS situacao
  FROM (
        SELECT b.*,
               CASE
                   WHEN b.nasceu_na_tela_ou_qr = 1 THEN NULL
                   WHEN b.created_by IS NULL AND b.plano_da_marca > 0 THEN 'rotina'
                   WHEN b.created_by IS NOT NULL AND b.execucoes_na_janela = 1 AND b.os_na_janela = 1 THEN 'executar'
               END AS pista,
               CASE
                   WHEN b.nasceu_na_tela_ou_qr = 1 THEN NULL
                   WHEN b.created_by IS NULL AND b.plano_da_marca > 0 THEN b.plano_da_marca
                   WHEN b.created_by IS NOT NULL AND b.execucoes_na_janela = 1 AND b.os_na_janela = 1 THEN b.plano_executado
               END AS plano_id
          FROM (
                SELECT so.id AS os_id,
                       so.os_number,
                       so.hospital_id,
                       so.created_by,
                       (SELECT COUNT(*) FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada') AS edicoes,
                       (SELECT MIN(h.created_at) FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada') AS primeira_edicao,
                       EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id
                                AND h.action IN ('OS criada', 'Criacao via QR Code', 'Solicitacao de limpeza via QR')) AS nasceu_na_tela_ou_qr,
                       -- o número logo depois da ÚLTIMA marca da rotina (0 = sem marca ou sem número)
                       IF(LOCATE('Gerado automaticamente pelo plano de manutenção #' COLLATE utf8mb4_bin, so.description) > 0
                          AND SUBSTRING_INDEX(so.description, 'Gerado automaticamente pelo plano de manutenção #' COLLATE utf8mb4_bin, -1)
                              REGEXP '^[0-9]',
                          CAST(SUBSTRING_INDEX(so.description, 'Gerado automaticamente pelo plano de manutenção #' COLLATE utf8mb4_bin, -1)
                               AS UNSIGNED),
                          0) AS plano_da_marca,
                       -- quantas marcas a descrição tem (mais de uma: só sugestão)
                       (CHAR_LENGTH(so.description)
                        - CHAR_LENGTH(REPLACE(so.description, 'Gerado automaticamente pelo plano de manutenção #' COLLATE utf8mb4_bin, '')))
                         DIV CHAR_LENGTH('Gerado automaticamente pelo plano de manutenção #') AS marcas,
                       -- auditorias 'execute' de plano pela mesma pessoa até 5 s depois da OS
                       (SELECT COUNT(*) FROM audit_log a
                         WHERE a.module = 'manutencao' AND a.action = 'execute' AND a.entity = 'maintenance_plans'
                           AND a.user_id = so.created_by
                           AND a.created_at BETWEEN so.created_at AND so.created_at + INTERVAL 5 SECOND) AS execucoes_na_janela,
                       (SELECT MIN(a.entity_id) + 0 FROM audit_log a
                         WHERE a.module = 'manutencao' AND a.action = 'execute' AND a.entity = 'maintenance_plans'
                           AND a.user_id = so.created_by
                           AND a.created_at BETWEEN so.created_at AND so.created_at + INTERVAL 5 SECOND) AS plano_executado,
                       -- OS da mesma pessoa, sem histórico de criação, até 5 s antes dessa auditoria (tem de ser só esta)
                       (SELECT COUNT(*) FROM man_service_orders s2
                         WHERE s2.created_by = so.created_by
                           AND s2.created_at BETWEEN
                               (SELECT MIN(a.created_at) FROM audit_log a
                                 WHERE a.module = 'manutencao' AND a.action = 'execute' AND a.entity = 'maintenance_plans'
                                   AND a.user_id = so.created_by
                                   AND a.created_at BETWEEN so.created_at AND so.created_at + INTERVAL 5 SECOND) - INTERVAL 5 SECOND
                               AND
                               (SELECT MIN(a.created_at) FROM audit_log a
                                 WHERE a.module = 'manutencao' AND a.action = 'execute' AND a.entity = 'maintenance_plans'
                                   AND a.user_id = so.created_by
                                   AND a.created_at BETWEEN so.created_at AND so.created_at + INTERVAL 5 SECOND)
                           AND NOT EXISTS (SELECT 1 FROM man_os_history h2 WHERE h2.os_id = s2.id
                                            AND h2.action IN ('OS criada', 'Criacao via QR Code', 'Solicitacao de limpeza via QR'))) AS os_na_janela
                  FROM man_service_orders so
                 WHERE so.equipment_id IS NULL
                   AND EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada')
                   AND NOT (EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id
                                     AND h.action IN ('Criacao via QR Code', 'Solicitacao de limpeza via QR'))
                            AND (SELECT COUNT(*) FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada') < 2)
               ) b
       ) c
  LEFT JOIN man_maintenance_plans p ON p.id = c.plano_id AND p.hospital_id = c.hospital_id
  LEFT JOIN man_equipment e ON e.id = p.equipment_id AND e.hospital_id = c.hospital_id
 ORDER BY c.os_id;

-- ----------------------------------------------------------------------------
-- 3) OS sem responsável que podem tê-lo perdido: nascidas na tela (podem ter
--    nascido com responsável) e editadas, ou editadas duas vezes ou mais. O
--    banco não diz quem era. Pista para a conferência: o id de usuário de
--    quem mudou o status da OS por último (quem trabalhou nela, em geral).
-- ----------------------------------------------------------------------------
SELECT so.id AS os_id,
       so.os_number,
       (SELECT COUNT(*) FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada') AS edicoes,
       (SELECT h.user_id FROM man_os_history h
         WHERE h.os_id = so.id AND h.action = 'Status alterado'
         ORDER BY h.id DESC LIMIT 1) AS pista_usuario_que_mudou_o_status
  FROM man_service_orders so
 WHERE so.assigned_to IS NULL
   AND EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada')
   AND (EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS criada')
        OR (SELECT COUNT(*) FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada') >= 2)
 ORDER BY so.id;

-- ----------------------------------------------------------------------------
-- 4) Locais QR sem setor que já foram editados (auditoria 'update'). O banco
--    não diz qual era o setor.
-- ----------------------------------------------------------------------------
SELECT ql.id AS local_id,
       (SELECT COUNT(*) FROM audit_log a WHERE a.module = 'manutencao' AND a.entity = 'qr_locations'
           AND a.action = 'update' AND a.entity_id = ql.id) AS edicoes
  FROM man_qr_locations ql
 WHERE ql.sector_id IS NULL
   AND EXISTS (SELECT 1 FROM audit_log a WHERE a.module = 'manutencao' AND a.entity = 'qr_locations'
                  AND a.action = 'update' AND a.entity_id = ql.id)
 ORDER BY ql.id;

-- ----------------------------------------------------------------------------
-- 5) Checklists de limpeza sem setor que já foram editados. Pista: os setores
--    gravados nas execuções do checklist (o registro de execução usa o setor
--    do checklist quando a pessoa não escolhe outro).
-- ----------------------------------------------------------------------------
SELECT cs.id AS checklist_id,
       (SELECT COUNT(*) FROM audit_log a WHERE a.module = 'manutencao' AND a.entity = 'cleaning_schedules'
           AND a.action = 'update' AND a.entity_id = cs.id) AS edicoes,
       (SELECT GROUP_CONCAT(DISTINCT ce.sector_id ORDER BY ce.sector_id)
          FROM man_cleaning_executions ce WHERE ce.schedule_id = cs.id AND ce.sector_id IS NOT NULL) AS setores_nas_execucoes
  FROM man_cleaning_schedules cs
 WHERE cs.sector_id IS NULL
   AND EXISTS (SELECT 1 FROM audit_log a WHERE a.module = 'manutencao' AND a.entity = 'cleaning_schedules'
                  AND a.action = 'update' AND a.entity_id = cs.id)
 ORDER BY cs.id;
