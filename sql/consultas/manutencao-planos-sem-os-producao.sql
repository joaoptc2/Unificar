-- ============================================================================
--  Manutenção — planos preventivos que avançaram sem a OS (PDM121) —
--  consulta para o DONO rodar em PRODUÇÃO, na preparação da virada (etapa 11
--  de webapp/docs/migracao-total.md).
--
--  O passo 1 do cron do PHP (modules/manutencao/cron/run.php) reivindica o
--  plano vencido (avança next_date e grava last_executed = NOW()) ANTES de
--  gravar a OS, fora de transação, e sorteia o número da OS sem tentar de
--  novo: na colisão com a chave única uk_man_os_number, o plano já avançado
--  fica SEM a OS preventiva daquele período (webapp/docs/porte-manutencao.md
--  §18.16, PDM121). Por decisão do dono de 24/12/2026 o PHP não é corrigido;
--  o app novo sorteia de novo e grava o plano e a OS na mesma transação (XM9).
--
--  Critério: um plano com last_executed sem nenhuma OS preventiva da mesma
--  unidade criada entre 1 minuto antes de last_executed e 1 dia depois que
--  seja dele — pela marca que a rotina escreve no fim da descrição
--  ("Gerado automaticamente pelo plano de manutenção #<id>", do PHP e do
--  app) ou pelo título do botão "Gerar OS"/"Executar" da tela de planos
--  ("Manutenção: <título do plano>", sem marca, no PHP e no app).
--
--  Só a ÚLTIMA execução de cada plano é conferida (o banco não guarda as
--  anteriores). Pode listar a mais: a OS apagada depois pela tela e a
--  execução manual de um plano cujo título mudou depois dela. Confira à mão,
--  abrindo o plano pelo id na tela de Preventivas.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT) e só devolve ids e contagens: nada
--  de título, descrição ou nome.
--
--  Rodar com:  mariadb <banco> < sql/consultas/manutencao-planos-sem-os-producao.sql
-- ============================================================================

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 1) O tamanho do problema, numa linha.
--    planos_executados:  planos com last_executed
--    planos_sem_os:      os do bloco 2
-- ----------------------------------------------------------------------------
SELECT
    (SELECT COUNT(*) FROM man_maintenance_plans p WHERE p.last_executed IS NOT NULL) AS planos_executados,
    (SELECT COUNT(*)
       FROM man_maintenance_plans p
      WHERE p.last_executed IS NOT NULL
        AND NOT EXISTS (
            SELECT 1
              FROM man_service_orders o
             WHERE o.hospital_id = p.hospital_id
               AND o.type = 'preventive'
               AND o.created_at >= p.last_executed - INTERVAL 1 MINUTE
               AND o.created_at < p.last_executed + INTERVAL 1 DAY
               AND (TRIM(o.description) LIKE CONCAT('%Gerado automaticamente pelo plano de manutenção #', p.id)
                    OR o.title = CONCAT('Manutenção: ', p.title)))
    ) AS planos_sem_os;

-- ----------------------------------------------------------------------------
-- 2) Os planos da última execução sem OS, um por linha.
--    plano_id:        o plano (tela de Preventivas)
--    hospital_id:     a unidade
--    equipamento_id:  o equipamento do plano (NULL se foi removido)
-- ----------------------------------------------------------------------------
SELECT p.id AS plano_id,
       p.hospital_id,
       p.equipment_id AS equipamento_id
  FROM man_maintenance_plans p
 WHERE p.last_executed IS NOT NULL
   AND NOT EXISTS (
       SELECT 1
         FROM man_service_orders o
        WHERE o.hospital_id = p.hospital_id
          AND o.type = 'preventive'
          AND o.created_at >= p.last_executed - INTERVAL 1 MINUTE
          AND o.created_at < p.last_executed + INTERVAL 1 DAY
          AND (TRIM(o.description) LIKE CONCAT('%Gerado automaticamente pelo plano de manutenção #', p.id)
               OR o.title = CONCAT('Manutenção: ', p.title)))
 ORDER BY p.hospital_id, p.id;
