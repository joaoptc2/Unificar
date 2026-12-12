-- ============================================================================
--  RH — pesquisas "anônimas" com horário que liga a resposta a quem
--  respondeu (correção urgente U4 da migração total, 12/12/2026) — consulta
--  para o DONO rodar em PRODUÇÃO.
--
--  Até esta correção, a resposta (rh_survey_responses, sem user_id) e a
--  participação (rh_survey_participations, com user_id) eram gravadas no
--  mesmo segundo: um JOIN pelo horário dizia quem respondeu o quê. Os ids das
--  respostas seguiam a ordem de chegada, o que também ajudava. O código novo
--  grava, nas pesquisas anônimas, a resposta com a data fixa da pesquisa
--  (o dia em que foi criada, sem hora) e id aleatório, e a participação só
--  com o dia; e o contador de ids fica acima da faixa dos ids aleatórios
--  (migração 023), para a sequência das respostas identificadas não saltar
--  onde entrou uma anônima.
--
--  O critério é a resposta SEM usuário (user_id NULL), seja qual for a
--  marca de hoje da pesquisa: uma pesquisa respondida anônima e trocada para
--  identificada depois continua com as respostas anônimas ligáveis.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT) e só devolve contagens e ids de
--  PESQUISA: nada de quem respondeu, nem o que respondeu. Para corrigir os
--  dados já gravados: php scripts/rh-pesquisas-anonimas.php (sem --aplicar
--  só conta; com --aplicar trunca os horários e embaralha os ids). Backup
--  antes.
--
--  Rodar com:  mariadb <banco> < sql/consultas/rh-pesquisas-anonimas-producao.sql
-- ============================================================================

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 1) O tamanho do problema, numa linha. Depois do script com --aplicar, as
--    quatro colunas voltam 0.
--    respostas_com_horario:           respostas sem usuário que ainda não
--                                     levam a data fixa da pesquisa
--    participacoes_com_horario:       participações com hora em pesquisa que
--                                     tem resposta sem usuário (o código novo
--                                     grava só o dia)
--    respostas_ligaveis_pelo_segundo: respostas sem usuário que o JOIN pelo
--                                     horário exato liga a uma participação
--                                     (o ataque)
--    pesquisas:                       pesquisas afetadas
-- ----------------------------------------------------------------------------
SELECT
    (SELECT COUNT(*)
       FROM rh_survey_responses r
       JOIN rh_surveys s ON s.id = r.survey_id
      WHERE r.user_id IS NULL
        AND r.created_at <> TIMESTAMP(DATE(s.created_at))) AS respostas_com_horario,
    (SELECT COUNT(*)
       FROM rh_survey_participations p
      WHERE TIME(p.completed_at) <> '00:00:00'
        AND EXISTS (SELECT 1 FROM rh_survey_responses r
                     WHERE r.survey_id = p.survey_id AND r.user_id IS NULL)) AS participacoes_com_horario,
    (SELECT COUNT(DISTINCT r.id)
       FROM rh_survey_responses r
       JOIN rh_survey_participations p ON p.survey_id = r.survey_id AND p.completed_at = r.created_at
      WHERE r.user_id IS NULL
        AND TIME(r.created_at) <> '00:00:00') AS respostas_ligaveis_pelo_segundo,
    (SELECT COUNT(DISTINCT r.survey_id)
       FROM rh_survey_responses r
       JOIN rh_surveys s ON s.id = r.survey_id
      WHERE r.user_id IS NULL
        AND r.created_at <> TIMESTAMP(DATE(s.created_at))) AS pesquisas;

-- ----------------------------------------------------------------------------
-- 2) Por pesquisa afetada (id, contagens e se está marcada anônima hoje;
--    abra pelo id em RH > Pesquisas para saber qual é).
-- ----------------------------------------------------------------------------
SELECT s.id AS pesquisa_id,
       s.anonymous AS anonima_hoje,
       SUM(r.user_id IS NULL AND r.created_at <> TIMESTAMP(DATE(s.created_at))) AS respostas_com_horario,
       (SELECT COUNT(*) FROM rh_survey_participations p
         WHERE p.survey_id = s.id AND TIME(p.completed_at) <> '00:00:00') AS participacoes_com_horario
  FROM rh_surveys s
  JOIN rh_survey_responses r ON r.survey_id = s.id
 GROUP BY s.id, s.anonymous
HAVING SUM(r.user_id IS NULL) > 0
   AND (respostas_com_horario > 0 OR participacoes_com_horario > 0)
 ORDER BY s.id;

-- ----------------------------------------------------------------------------
-- 3) Para informação (o script NÃO mexe nisso): respostas COM user_id em
--    pesquisa hoje marcada como anônima. Acontece quando a pesquisa foi
--    criada identificada e depois marcada "anônima" (o formulário deixa
--    trocar com respostas registradas): essas respostas foram dadas
--    identificadas e continuam ligadas à pessoa.
-- ----------------------------------------------------------------------------
SELECT COUNT(*) AS respostas_identificadas_em_pesquisa_anonima,
       COUNT(DISTINCT r.survey_id) AS pesquisas
  FROM rh_survey_responses r
  JOIN rh_surveys s ON s.id = r.survey_id
 WHERE s.anonymous = 1
   AND r.user_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4) O contador de ids das respostas (AUTO_INCREMENT): tem de estar ACIMA
--    de 2^40 (a faixa dos ids aleatórios das anônimas). 0 = migração 023
--    ainda não aplicada (o script e a próxima resposta o sobem).
-- ----------------------------------------------------------------------------
SELECT AUTO_INCREMENT > 1099511627776 AS contador_acima_dos_ids_anonimos
  FROM information_schema.TABLES
 WHERE TABLE_SCHEMA = DATABASE()
   AND TABLE_NAME = 'rh_survey_responses';
