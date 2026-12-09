-- ============================================================================
--  OPCIONAL (seção 7 de docs/correcoes-datas-producao.md) — corrige a PRÓXIMA
--  REVISÃO de documentos controlados gravada com o ESTOURO DE MÊS pelo
--  formulário antigo ("validade + N meses" pelo strtotime: 31/08/2027 + 6
--  meses gravava 02/03/2028 em vez de 29/02/2028). A diferença é de 1 a 3
--  dias a MAIS; não há risco em deixar como está.
--
--  Só toca documentos cuja próxima revisão é EXATAMENTE a do estouro. Ficam
--  fora os revisados ou aprovados depois ("Registrar revisão" e "Aprovar"
--  somam no banco, com DATE_ADD, sem estouro) — inclusive quando a revisão
--  foi feita 1 a 3 dias depois da validade e a conta do banco deu o mesmo
--  dia do estouro: na dúvida, não mexe. A regra nova é a do DATE_ADD(...,
--  INTERVAL N MONTH) do MariaDB, a mesma de Core\Datas::somarMeses. O bloco 5
--  de sql/consultas/datas-producao.sql lista os mesmos documentos.
--
--  Como rodar: no cliente interativo do MariaDB, a partir da pasta do
--  Unificar (NÃO com "mariadb banco < arquivo"):
--      mariadb <banco>
--      source sql/consultas/datas-corrigir-revisao-documentos.sql
--  (ou cole o arquivo INTEIRO, como está, sem tirar nada). Ele mostra a lista
--  (bloco A), abre uma transação, corrige e mostra quantos mudou (bloco B) e
--  confere de novo (bloco C, tem de dar zero). Então digite COMMIT; para
--  gravar ou ROLLBACK; para desfazer. Fechar o cliente sem COMMIT desfaz
--  tudo. Rodado com "mariadb banco < arquivo", a conexão fecha sem COMMIT e
--  nada é gravado.
--
--  UM ARQUIVO DE CORREÇÃO POR VEZ: termine este com COMMIT ou ROLLBACK antes
--  de rodar outro (datas-corrigir-periodo-ferias.sql, vacinacao-corrigir-...):
--  o START TRANSACTION do próximo GRAVA o que este deixou aberto (COMMIT
--  implícito do MariaDB).
--
--  Trava: a UPDATE só muda linhas dentro de uma transação aberta
--  (@@in_transaction = 1). Se o START TRANSACTION não rodar (cópia pela
--  metade, linha quebrada), ela muda 0 linhas em vez de gravar na hora.
--
--  "Atualizado em": a UPDATE repete o valor de updated_at (d.updated_at =
--  d.updated_at). Sem isso, o MariaDB gravaria nos documentos corrigidos a hora
--  da correção ("ON UPDATE current_timestamp()"), no fuso da sessão do cliente
--  (em geral UTC, 3 h à frente do -03:00 do Unificar), e a página do documento
--  mostraria essa data como "Atualizado em".
--
--  Antes: backup do banco (o backup diário do Unificar serve). A correção não
--  aparece no histórico do documento nem na auditoria, e o "Atualizado em" do
--  documento não muda. Só ids e datas.
-- ============================================================================

-- A) Conferência (somente leitura): o que será corrigido.
SELECT d.id, d.hospital_id, d.status, d.expiration_date, d.review_interval_months,
       d.last_reviewed_at AS revisado_em,
       d.next_review_date AS revisao_gravada,
       DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH) AS revisao_nova,
       d.deleted_at IS NOT NULL AS removido
  FROM doc_documents d
 WHERE d.is_controlled = 1
   AND d.expiration_date IS NOT NULL AND d.next_review_date IS NOT NULL
   AND DAY(d.expiration_date) > 0 AND d.review_interval_months > 0
   AND DAY(d.expiration_date) > DAY(DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH))
   AND d.next_review_date = DATE_ADD(DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH),
         INTERVAL (DAY(d.expiration_date) - DAY(DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH))) DAY)
   AND NOT (d.last_reviewed_at IS NOT NULL
            AND d.next_review_date <=> DATE_ADD(DATE(d.last_reviewed_at), INTERVAL d.review_interval_months MONTH))
 ORDER BY d.next_review_date, d.id;

-- B) Correção, numa transação que só vale com COMMIT digitado.
START TRANSACTION;

UPDATE doc_documents d
   SET d.next_review_date = DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH),
       d.updated_at = d.updated_at
 WHERE @@in_transaction = 1
   AND d.is_controlled = 1
   AND d.expiration_date IS NOT NULL AND d.next_review_date IS NOT NULL
   AND DAY(d.expiration_date) > 0 AND d.review_interval_months > 0
   AND DAY(d.expiration_date) > DAY(DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH))
   AND d.next_review_date = DATE_ADD(DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH),
         INTERVAL (DAY(d.expiration_date) - DAY(DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH))) DAY)
   AND NOT (d.last_reviewed_at IS NOT NULL
            AND d.next_review_date <=> DATE_ADD(DATE(d.last_reviewed_at), INTERVAL d.review_interval_months MONTH));

SELECT ROW_COUNT() AS documentos_corrigidos, @@in_transaction AS transacao_aberta;

-- C) Conferência depois da correção (ainda dentro da transação): tem de dar 0.
SELECT COUNT(*) AS ainda_com_estouro
  FROM doc_documents d
 WHERE d.is_controlled = 1
   AND d.expiration_date IS NOT NULL AND d.next_review_date IS NOT NULL
   AND DAY(d.expiration_date) > 0 AND d.review_interval_months > 0
   AND DAY(d.expiration_date) > DAY(DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH))
   AND d.next_review_date = DATE_ADD(DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH),
         INTERVAL (DAY(d.expiration_date) - DAY(DATE_ADD(d.expiration_date, INTERVAL d.review_interval_months MONTH))) DAY)
   AND NOT (d.last_reviewed_at IS NOT NULL
            AND d.next_review_date <=> DATE_ADD(DATE(d.last_reviewed_at), INTERVAL d.review_interval_months MONTH));

-- Confira os números acima e digite:
--   COMMIT;     (grava)    ou    ROLLBACK;   (desfaz)
