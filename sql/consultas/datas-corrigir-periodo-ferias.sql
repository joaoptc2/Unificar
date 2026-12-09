-- ============================================================================
--  OPCIONAL (seção 7 de docs/correcoes-datas-producao.md) — corrige o INÍCIO
--  DO PERÍODO AQUISITIVO das férias pedidas no Meu espaço com gozo em 29/02
--  em que a pessoa NÃO informou o início do período: o código antigo gravava
--  01/03 do ano anterior ("-1 year" do strtotime) em vez de 28/02. A
--  diferença é de 1 dia, só no período aquisitivo sugerido; o gozo não muda.
--  Não há risco em deixar como está.
--
--  Só toca férias cujo início de período é EXATAMENTE o do estouro e que o
--  próprio portal calculou. Quem diz o que a pessoa preencheu é o texto da
--  solicitação que o portal grava junto (rh_requests, 3ª linha; o texto não é
--  editado depois):
--    - os dois em branco: não há linha "Período aquisitivo" e o fim do
--      período é o próprio início do gozo;
--    - só o FIM informado: a linha é "Período aquisitivo: - a <fim>" e o fim
--      gravado ainda é esse.
--  Ficam FORA: o início digitado pela pessoa (mesmo que seja 01/03, como o de
--  quem foi admitido em 1º de março), o fim mudado depois pelo RH e as férias
--  sem a solicitação do portal (a tela do RH não faz essa conta). O bloco 6
--  de sql/consultas/datas-producao.sql lista as mesmas férias. Os padrões de
--  texto não têm acento ("Per_odo"), para não depender do conjunto de
--  caracteres do cliente.
--
--  Como rodar: no cliente interativo do MariaDB, a partir da pasta do
--  Unificar (NÃO com "mariadb banco < arquivo"):
--      mariadb <banco>
--      source sql/consultas/datas-corrigir-periodo-ferias.sql
--  (ou cole o arquivo INTEIRO, como está, sem tirar nada). Ele mostra a lista
--  (bloco A), abre uma transação, corrige e mostra quantas mudou (bloco B) e
--  confere de novo (bloco C, tem de dar zero). Então digite COMMIT; para
--  gravar ou ROLLBACK; para desfazer. Fechar o cliente sem COMMIT desfaz
--  tudo. Rodado com "mariadb banco < arquivo", a conexão fecha sem COMMIT e
--  nada é gravado.
--
--  UM ARQUIVO DE CORREÇÃO POR VEZ: termine este com COMMIT ou ROLLBACK antes
--  de rodar outro (datas-corrigir-revisao-documentos.sql,
--  vacinacao-corrigir-...): o START TRANSACTION do próximo GRAVA o que este
--  deixou aberto (COMMIT implícito do MariaDB).
--
--  Trava: a UPDATE só muda linhas dentro de uma transação aberta
--  (@@in_transaction = 1). Se o START TRANSACTION não rodar (cópia pela
--  metade, linha quebrada), ela muda 0 linhas em vez de gravar na hora.
--
--  "Atualizado em": a UPDATE repete o valor de updated_at (v.updated_at =
--  v.updated_at); sem isso, o MariaDB gravaria a hora da correção, no fuso da
--  sessão do cliente.
--
--  Antes: backup do banco (o backup diário do Unificar serve). A correção não
--  aparece na auditoria e não muda o "Atualizado em" das férias. Dados de RH
--  (LGPD): só ids e datas (o texto da solicitação é lido, não mostrado).
-- ============================================================================

-- A) Conferência (somente leitura): o que será corrigido.
SELECT v.id, v.employee_id, v.status, v.start_date, v.period_start AS inicio_gravado,
       DATE_SUB(v.start_date, INTERVAL 1 YEAR) AS inicio_novo, v.period_end
  FROM rh_vacations v
 WHERE MONTH(v.start_date) = 2 AND DAY(v.start_date) = 29
   AND v.period_start = DATE_ADD(DATE_SUB(v.start_date, INTERVAL 1 YEAR), INTERVAL 1 DAY)
   AND EXISTS (SELECT 1 FROM rh_requests r
                WHERE r.vacation_id = v.id AND r.type = 'ferias'
                  AND (   (v.period_end = v.start_date
                           AND SUBSTRING_INDEX(SUBSTRING_INDEX(r.body, CHAR(10 USING utf8mb4), 3), CHAR(10 USING utf8mb4), -1)
                               LIKE 'Abono pecuni_rio%')
                       OR SUBSTRING_INDEX(SUBSTRING_INDEX(r.body, CHAR(10 USING utf8mb4), 3), CHAR(10 USING utf8mb4), -1)
                          LIKE CONCAT('Per_odo aquisitivo: - a ', DATE_FORMAT(v.period_end, '%d/%m/%Y'))))
 ORDER BY v.start_date, v.id;

-- B) Correção, numa transação que só vale com COMMIT digitado.
START TRANSACTION;

UPDATE rh_vacations v
   SET v.period_start = DATE_SUB(v.start_date, INTERVAL 1 YEAR),
       v.updated_at = v.updated_at
 WHERE @@in_transaction = 1
   AND MONTH(v.start_date) = 2 AND DAY(v.start_date) = 29
   AND v.period_start = DATE_ADD(DATE_SUB(v.start_date, INTERVAL 1 YEAR), INTERVAL 1 DAY)
   AND EXISTS (SELECT 1 FROM rh_requests r
                WHERE r.vacation_id = v.id AND r.type = 'ferias'
                  AND (   (v.period_end = v.start_date
                           AND SUBSTRING_INDEX(SUBSTRING_INDEX(r.body, CHAR(10 USING utf8mb4), 3), CHAR(10 USING utf8mb4), -1)
                               LIKE 'Abono pecuni_rio%')
                       OR SUBSTRING_INDEX(SUBSTRING_INDEX(r.body, CHAR(10 USING utf8mb4), 3), CHAR(10 USING utf8mb4), -1)
                          LIKE CONCAT('Per_odo aquisitivo: - a ', DATE_FORMAT(v.period_end, '%d/%m/%Y'))));

SELECT ROW_COUNT() AS ferias_corrigidas, @@in_transaction AS transacao_aberta;

-- C) Conferência depois da correção (ainda dentro da transação): tem de dar 0.
SELECT COUNT(*) AS ainda_com_estouro
  FROM rh_vacations v
 WHERE MONTH(v.start_date) = 2 AND DAY(v.start_date) = 29
   AND v.period_start = DATE_ADD(DATE_SUB(v.start_date, INTERVAL 1 YEAR), INTERVAL 1 DAY)
   AND EXISTS (SELECT 1 FROM rh_requests r
                WHERE r.vacation_id = v.id AND r.type = 'ferias'
                  AND (   (v.period_end = v.start_date
                           AND SUBSTRING_INDEX(SUBSTRING_INDEX(r.body, CHAR(10 USING utf8mb4), 3), CHAR(10 USING utf8mb4), -1)
                               LIKE 'Abono pecuni_rio%')
                       OR SUBSTRING_INDEX(SUBSTRING_INDEX(r.body, CHAR(10 USING utf8mb4), 3), CHAR(10 USING utf8mb4), -1)
                          LIKE CONCAT('Per_odo aquisitivo: - a ', DATE_FORMAT(v.period_end, '%d/%m/%Y'))));

-- Confira os números acima e digite:
--   COMMIT;     (grava)    ou    ROLLBACK;   (desfaz)
