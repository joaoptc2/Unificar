-- ============================================================================
--  U6 das correções urgentes da migração total (docs/correcoes-legado.md):
--  a rotina de vencimento de Documentos parava no meio por causa de título
--  longo — consulta para o DONO rodar em PRODUÇÃO.
--
--  Até esta correção, o título da notificação era "Documento vence em N dias: "
--  (ou "Documento vence HOJE: ", ou "VENCIDO: " às segundas) + o título do
--  documento, e a coluna notifications.title tem 190 caracteres. Quando a soma
--  passava de 190, o INSERT falhava e modules/documentos/cron/check_expiring.php
--  PARAVA: aquele documento e todos os que vinham depois dele na rodada ficavam
--  sem aviso e sem e-mail, de hora em hora, até alguém encurtar o título. O
--  cron.php terminava com código 0.
--
--  Esta consulta mostra QUAIS documentos causavam a parada hoje e QUANTOS
--  outros estavam na mesma janela (os que deixaram de ser avisados). Nada a
--  reparar no banco: com a correção publicada, a próxima rodada (de hora em
--  hora) avisa todos os que estão na janela, porque nenhum desses avisos foi
--  gravado e a rotina só pula quem já foi avisado nas últimas 24 h (vencendo)
--  ou nos últimos 7 dias (vencidos).
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Sai só id, setor (sector_id), tamanho
--  do título e datas — nunca o título.
--
--  Rodar com:  mariadb <banco> < sql/consultas/documentos-titulo-longo-producao.sql
-- ============================================================================

SET NAMES utf8mb4;

-- ----------------------------------------------------------------------------
-- 1) Os documentos que PARAVAM a rotina hoje: controlados, não excluídos, na
--    janela de aviso (vencendo: de hoje até hoje + notify_days_before; vencidos:
--    validade antes de hoje, rodada das segundas), com prefixo + título acima
--    de 190 caracteres. "excesso" = quantos caracteres passavam da coluna.
--    O prefixo de "vencendo" tem 22 caracteres no dia ("vence HOJE") e
--    26 + os dígitos dos dias nos outros ("vence em 5 dias" = 27).
--    Esperado depois da correção: a lista pode continuar com linhas (o título
--    do documento não muda), mas a rotina passa a cortá-lo na notificação.
-- ----------------------------------------------------------------------------
SELECT d.id,
       d.sector_id,
       CHAR_LENGTH(d.title)                                   AS titulo_caracteres,
       d.expiration_date                                      AS validade,
       IF(d.expiration_date < CURDATE(), 'vencido', 'vencendo') AS situacao,
       CHAR_LENGTH(d.title)
         + IF(d.expiration_date < CURDATE(), 9,
              IF(DATEDIFF(d.expiration_date, CURDATE()) = 0, 22,
                 26 + CHAR_LENGTH(DATEDIFF(d.expiration_date, CURDATE()))))
         - 190                                                AS excesso
  FROM doc_documents d
 WHERE d.deleted_at IS NULL AND d.is_controlled = 1 AND d.expiration_date IS NOT NULL
   AND (d.expiration_date < CURDATE()
        OR d.expiration_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL d.notify_days_before DAY))
HAVING excesso > 0
 ORDER BY situacao, d.id;

-- ----------------------------------------------------------------------------
-- 2) Quantos ficaram sem aviso por causa deles (estimativa). A rotina lia os
--    documentos sem ORDER BY — na prática, em ordem de id — e parava no
--    primeiro título longo: os documentos da janela com id a partir dele não
--    eram avisados. E a parada valia para a rodada INTEIRA: os "vencendo" vêm
--    primeiro, e um título longo entre eles parava a rotina antes do bloco dos
--    "vencido" (o aviso semanal, das segundas), que então não saía para
--    NENHUM vencido, nem para os de título curto.
--    "na_janela" é o total da janela; "sem_aviso_estimado":
--      - vencendo: os de id maior ou igual ao primeiro título longo deles;
--      - vencido: TODOS, quando há título longo em "vencendo" (motivo
--        'parada antes, em vencendo'); senão, os de id maior ou igual ao
--        primeiro título longo deles;
--      - 0 quando nada parou.
--    "motivo" diz qual das paradas vale para a linha (NULL quando nada parou).
--    Os vencidos só entram na rotina às segundas: nos outros dias, a linha
--    'vencido' diz o que aconteceria (ou aconteceu) na segunda.
-- ----------------------------------------------------------------------------
WITH janela AS (
    SELECT d.id,
           IF(d.expiration_date < CURDATE(), 'vencido', 'vencendo') AS situacao,
           CHAR_LENGTH(d.title)
             + IF(d.expiration_date < CURDATE(), 9,
                  IF(DATEDIFF(d.expiration_date, CURDATE()) = 0, 22,
                     26 + CHAR_LENGTH(DATEDIFF(d.expiration_date, CURDATE()))))
             - 190 AS excesso
      FROM doc_documents d
     WHERE d.deleted_at IS NULL AND d.is_controlled = 1 AND d.expiration_date IS NOT NULL
       AND (d.expiration_date < CURDATE()
            OR d.expiration_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL d.notify_days_before DAY))
), primeiro AS (
    SELECT situacao, MIN(id) AS id FROM janela WHERE excesso > 0 GROUP BY situacao
)
SELECT j.situacao,
       COUNT(*)                                   AS na_janela,
       MAX(p.id)                                  AS primeiro_id_longo,
       CASE
           WHEN j.situacao = 'vencido' AND (SELECT COUNT(*) FROM primeiro WHERE situacao = 'vencendo') > 0
               THEN COUNT(*)
           ELSE COALESCE(SUM(p.id IS NOT NULL AND j.id >= p.id), 0)
       END                                        AS sem_aviso_estimado,
       CASE
           WHEN j.situacao = 'vencido' AND (SELECT COUNT(*) FROM primeiro WHERE situacao = 'vencendo') > 0
               THEN 'parada antes, em vencendo'
           WHEN MAX(p.id) IS NOT NULL THEN 'parada neste bloco'
       END                                        AS motivo
  FROM janela j
  LEFT JOIN primeiro p ON p.situacao = j.situacao
 GROUP BY j.situacao
 ORDER BY j.situacao;

-- ----------------------------------------------------------------------------
-- 3) Risco enquanto a correção não for publicada: controlados ainda FORA da
--    janela cujo título já passa de 160 caracteres (com "vence em 30 dias: ",
--    28 de prefixo, 163 bastam para estourar). Cada um vai parar a rotina no
--    dia em que entrar na janela. Esperado depois da correção: sem efeito.
-- ----------------------------------------------------------------------------
SELECT d.id, d.sector_id, CHAR_LENGTH(d.title) AS titulo_caracteres, d.expiration_date AS validade,
       DATE_SUB(d.expiration_date, INTERVAL d.notify_days_before DAY) AS entra_na_janela_em
  FROM doc_documents d
 WHERE d.deleted_at IS NULL AND d.is_controlled = 1 AND d.expiration_date IS NOT NULL
   AND d.expiration_date > DATE_ADD(CURDATE(), INTERVAL d.notify_days_before DAY)
   AND CHAR_LENGTH(d.title) > 160
 ORDER BY entra_na_janela_em, d.id;

-- ----------------------------------------------------------------------------
-- 4) Manutenção (ajuste da verificação, rodada 1): a rotina diária do módulo
--    (modules/manutencao/cron/run.php) também gravava o aviso com INSERT
--    próprio, com o título "Calibração VENCIDA/urgente/a vencer: " + nome do
--    equipamento, "Estoque baixo: " + nome da peça ou "Preventiva gerada: " +
--    título do plano (até 200 caracteres). Acima de 190, o aviso não era
--    gravado e o e-mail (que vem depois) não saía, de hora em hora; a rotina
--    seguia. Esta lista mostra o que estoura HOJE, só com tipo, id e tamanhos:
--      tipo 'calibracao': equipamento com a calibração mais recente vencida ou
--                         a vencer em 30 dias;
--      tipo 'estoque':    peça ativa com saldo no mínimo ou abaixo;
--      tipo 'plano':      plano ativo (a cada vez que vence, a OS é criada
--                         normalmente; só o aviso dela se perdia).
--    Nada a reparar: com a correção, o título é cortado para caber; os avisos
--    de calibração e de estoque saem na próxima rodada (nunca foram
--    gravados). O aviso de uma preventiva já gerada não volta, mas a OS
--    existe e está na lista de OS.
-- ----------------------------------------------------------------------------
SELECT 'calibracao'                                              AS tipo,
       e.id,
       CHAR_LENGTH(e.name)                                       AS nome_caracteres,
       CHAR_LENGTH(e.name) + IF(DATEDIFF(c.next_date, CURDATE()) > 15, 21, 20) AS aviso_caracteres
  FROM man_equipment e
  JOIN (SELECT equipment_id, MAX(next_date) AS next_date
          FROM man_equipment_calibrations GROUP BY equipment_id) c ON c.equipment_id = e.id
 WHERE c.next_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)
   AND CHAR_LENGTH(e.name) + IF(DATEDIFF(c.next_date, CURDATE()) > 15, 21, 20) > 190
UNION ALL
SELECT 'estoque', p.id, CHAR_LENGTH(p.name), CHAR_LENGTH(p.name) + 15
  FROM man_parts p
 WHERE p.status = 'active' AND p.quantity <= p.min_quantity AND CHAR_LENGTH(p.name) + 15 > 190
UNION ALL
SELECT 'plano', mp.id, CHAR_LENGTH(mp.title), CHAR_LENGTH(mp.title) + 19
  FROM man_maintenance_plans mp
 WHERE mp.status = 'active' AND CHAR_LENGTH(mp.title) + 19 > 190
 ORDER BY tipo, id;

-- ----------------------------------------------------------------------------
-- 5) RH (conferência final da U6): o aviso de vencimento do RH
--    (modules/rh/cron/check_expirations.php) também gravava com INSERT
--    próprio, com o título "Vencimento próximo: " (20 caracteres) ou
--    "VENCIDO: " (9) + o título do vencimento (até 200). Acima de 190, o
--    INSERT falhava e a rotina do RH PARAVA ali: nenhum vencimento seguinte
--    era avisado nem marcado como avisado, e o e-mail, que sai antes do
--    aviso, ia de novo a cada rodada, de hora em hora, a quem cuida dos
--    vencimentos.
--    Lista os vencimentos de funcionário ativo que estão na janela de aviso e
--    AINDA SEM AVISO ("proximo": vence de hoje até hoje + alert_days, sem
--    notified_at; "vencido": já venceu, sem notified_expired_at). Com a rotina
--    em dia, esta lista fica vazia logo depois da rodada de hora em hora;
--    antes da correção, cada linha é alguém sem aviso, e "estoura" = 1 marca
--    o vencimento que parava a rotina (o de e-mail repetido). Só id, tamanho
--    do título e validade: nunca o título nem o funcionário.
--    Nada a reparar: com a correção, a próxima rodada avisa e marca todos
--    (um e-mail por vencimento, como sempre foi).
-- ----------------------------------------------------------------------------
SELECT 'proximo'                         AS situacao,
       ex.id,
       CHAR_LENGTH(ex.title)             AS titulo_caracteres,
       CHAR_LENGTH(ex.title) + 20 > 190  AS estoura,
       ex.expiry_date                    AS validade
  FROM rh_expirations ex
  JOIN rh_employees e ON e.id = ex.employee_id
 WHERE e.status = 'ativo'
   AND ex.notified_at IS NULL
   AND ex.expiry_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL ex.alert_days DAY)
UNION ALL
SELECT 'vencido', ex.id, CHAR_LENGTH(ex.title), CHAR_LENGTH(ex.title) + 9 > 190, ex.expiry_date
  FROM rh_expirations ex
  JOIN rh_employees e ON e.id = ex.employee_id
 WHERE e.status = 'ativo'
   AND ex.notified_expired_at IS NULL
   AND ex.expiry_date < CURDATE()
 ORDER BY situacao, validade, id;
