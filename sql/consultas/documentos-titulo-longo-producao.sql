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
--    eram avisados. "na_janela" é o total da janela; "sem_aviso_estimado", os
--    de id maior ou igual ao primeiro título longo (0 quando nada parou).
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
       COALESCE(SUM(p.id IS NOT NULL AND j.id >= p.id), 0) AS sem_aviso_estimado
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
