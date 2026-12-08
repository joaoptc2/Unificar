-- ============================================================================
--  Fórmulas dos indicadores e progresso do planejamento (itens F1–F11 e P3–P5
--  de docs/analise-comportamentos-legado.md) — consultas para o DONO rodar em
--  PRODUÇÃO, ANTES de publicar a correção. Passo a passo em
--  docs/correcoes-formulas-planejamento-producao.md.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Nada é corrigido automaticamente.
--  A conferência exata (com o código PHP de verdade, e não com expressões
--  regulares) está em scripts/indicadores-recalcular.php (sem --aplicar, não
--  grava nada) e scripts/planejamento-recalcular.php (idem).
--
--  Os indicadores são números agregados do hospital (taxas, contagens do
--  mês): nenhuma consulta devolve dado de paciente ou de funcionário.
--
--  Rodar com:  mariadb <banco> < sql/consultas/formulas-planejamento-producao.sql
--  (ou bloco a bloco, no cliente do banco).
-- ============================================================================

-- Nomes de indicador e de plano com acento saem legíveis no cliente.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 1) Fórmulas de indicador com os padrões que davam valor errado SEM erro
--    visível (auditoria da análise, testada num banco descartável):
--      menos_apos_div_ou_pot       F1  "a / -b * 100" valia a / -(b * 100)
--      dois_separadores            F2  "1.234,56" valia 1,234
--      milhar_1_000                F6  "* 1.000" valia * 1
--      virgula_colada_funcao_1_arg F6  "round(x*100,2)" virava round(x*100.2)
--      funcao_sem_parenteses       F3  "sqrt a * 100" valia sqrt(a) * 100
--                                      (variável que só começa com o nome de
--                                      uma função — absenteismo, minutos,
--                                      maximo — não conta)
--    Cada linha é um indicador cuja fórmula precisa ser corrigida na tela de
--    edição (depois da publicação, a validação recusa "1.000", "round(x,2)",
--    "max(1,5)" e função sem parênteses: o indicador não salva até corrigir)
--    e cujos lançamentos precisam ser recalculados (scripts/indicadores-recalcular.php).
--    Não pega "a * 1.500" (ambíguo de verdade: 1,5 ou 1500): confira à mão.
-- ----------------------------------------------------------------------------
SELECT id, name, formula,
       formula REGEXP '[/^][[:space:]]*-'                                   AS menos_apos_div_ou_pot,
       formula REGEXP '[0-9][.,][0-9]*[.,][0-9]'                            AS dois_separadores,
       formula REGEXP '(^|[^0-9.])[1-9][0-9]{0,2}([.,]000)+([^0-9.]|$)'     AS milhar_1_000,
       formula REGEXP '(abs|sqrt|round)[[:space:]]*\\([^()]*[0-9],[0-9]'   AS virgula_colada_funcao_1_arg,
       formula REGEXP '(^|[^A-Za-z0-9_])(abs|sqrt|round|min|max)(?![A-Za-z0-9_])[[:space:]]*[^([:space:]]' AS funcao_sem_parenteses
  FROM doc_indicators
 WHERE deleted_at IS NULL AND formula IS NOT NULL AND formula <> ''
HAVING menos_apos_div_ou_pot OR dois_separadores OR milhar_1_000 OR virgula_colada_funcao_1_arg OR funcao_sem_parenteses;

-- ----------------------------------------------------------------------------
-- 2) Quantos lançamentos cada indicador do bloco 1 tem (o tamanho do
--    recálculo). Os valores das variáveis ficam guardados em
--    doc_indicator_data_values: o recálculo parte deles.
-- ----------------------------------------------------------------------------
SELECT i.id AS indicador_id, i.name, i.formula,
       COUNT(d.id) AS lancamentos, MIN(d.reference_date) AS primeiro, MAX(d.reference_date) AS ultimo
  FROM doc_indicators i
  JOIN doc_indicator_data d ON d.indicator_id = i.id AND d.deleted_at IS NULL
 WHERE i.deleted_at IS NULL AND i.formula IS NOT NULL AND i.formula <> ''
   AND (i.formula REGEXP '[/^][[:space:]]*-'
        OR i.formula REGEXP '[0-9][.,][0-9]*[.,][0-9]'
        OR i.formula REGEXP '(^|[^0-9.])[1-9][0-9]{0,2}([.,]000)+([^0-9.]|$)'
        OR i.formula REGEXP '(abs|sqrt|round)[[:space:]]*\\([^()]*[0-9],[0-9]'
        OR i.formula REGEXP '(^|[^A-Za-z0-9_])(abs|sqrt|round|min|max)(?![A-Za-z0-9_])[[:space:]]*[^([:space:]]')
 GROUP BY i.id, i.name, i.formula
 ORDER BY lancamentos DESC;

-- ----------------------------------------------------------------------------
-- 3) Fórmulas com caractere fora do ASCII (sinal de menos "−", "×", "²",
--    espaço sem quebra, letra acentuada) — F9. Não deveriam existir (a
--    validação já recusava, com a mensagem em branco); se aparecer, o
--    indicador foi gravado por outro caminho e não calcula.
-- ----------------------------------------------------------------------------
SELECT id, name, formula
  FROM doc_indicators
 WHERE deleted_at IS NULL AND formula IS NOT NULL AND formula <> ''
   AND CONVERT(formula USING ascii) <> formula;

-- ----------------------------------------------------------------------------
-- 4) F7 — valores de variável que podem ter sido digitados ou importados com
--    ponto de milhar ("1.250" gravado como 1,25). Não dá para saber com
--    certeza: a consulta lista valores abaixo de 1000, com 1 a 3 casas
--    decimais, numa variável cuja MÉDIA no indicador é pelo menos 100 vezes
--    maior. Cada linha precisa ser conferida com quem lançou (ou com a
--    planilha de origem); a correção é pela tela de lançamento (ver o passo a
--    passo). A versão em PHP do script usa a MEDIANA, que erra menos.
-- ----------------------------------------------------------------------------
SELECT i.id AS indicador_id, i.name AS indicador, v.code AS variavel,
       d.id AS lancamento_id, d.reference_date, dv.value AS valor_gravado,
       ROUND(m.media, 2) AS media_da_variavel, d.value AS resultado_gravado
  FROM doc_indicator_data_values dv
  JOIN doc_indicator_data d      ON d.id = dv.data_id AND d.deleted_at IS NULL
  JOIN doc_indicator_variables v ON v.id = dv.variable_id
  JOIN doc_indicators i          ON i.id = d.indicator_id AND i.deleted_at IS NULL
  JOIN (SELECT dv2.variable_id, AVG(dv2.value) AS media
          FROM doc_indicator_data_values dv2
          JOIN doc_indicator_data d2 ON d2.id = dv2.data_id AND d2.deleted_at IS NULL
         GROUP BY dv2.variable_id) m ON m.variable_id = dv.variable_id
 WHERE dv.value > 0 AND dv.value < 1000
   AND dv.value <> FLOOR(dv.value)
   AND dv.value * 1000 = FLOOR(dv.value * 1000)
   AND m.media >= 100 * dv.value
 ORDER BY i.id, v.code, d.reference_date;

-- ----------------------------------------------------------------------------
-- 5) Planejamento — planos cujo progresso muda com a regra nova (P3, P4,
--    P5). O progresso gravado só é recalculado quando algum item do plano
--    muda; até lá a tela mostra o valor antigo. A lista exata (com o valor
--    antes e depois) sai de scripts/planejamento-recalcular.php.
--      em_ramo_cancelado  P3  ação com objetivo/meta/ação cancelados acima
--      dentro_de_acao     P4  ação dentro de outra ação (contava duas vezes)
--      em_ramo_concluido  P5  ação com objetivo/meta/ação concluídos acima
-- ----------------------------------------------------------------------------
WITH RECURSIVE anc AS (
    SELECT id AS item, parent_id AS anc FROM plan_plan_items WHERE kind = 'action'
    UNION ALL
    SELECT anc.item, i.parent_id FROM anc JOIN plan_plan_items i ON i.id = anc.anc WHERE anc.anc IS NOT NULL
)
SELECT p.id AS plano_id, p.title AS plano, p.progress AS progresso_gravado,
       SUM(c.status = 'cancelled') > 0 AS em_ramo_cancelado,
       SUM(c.kind = 'action')      > 0 AS dentro_de_acao,
       SUM(c.status = 'done')      > 0 AS em_ramo_concluido,
       COUNT(DISTINCT a.id)            AS acoes_afetadas
  FROM anc
  JOIN plan_plan_items c ON c.id = anc.anc
  JOIN plan_plan_items a ON a.id = anc.item AND a.plan_id = c.plan_id
  JOIN plan_plans p      ON p.id = a.plan_id AND p.deleted_at IS NULL
 WHERE c.status IN ('cancelled', 'done') OR c.kind = 'action'
 GROUP BY p.id, p.title, p.progress
 ORDER BY p.id;

-- ----------------------------------------------------------------------------
-- 6) Itens com progress fora de 0..100 (não deveria haver nenhum; P2 é
--    corrigido só no app novo).
-- ----------------------------------------------------------------------------
SELECT id, plan_id, progress FROM plan_plan_items WHERE progress > 100;
