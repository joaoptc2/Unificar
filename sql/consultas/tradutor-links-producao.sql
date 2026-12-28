-- ============================================================================
--  Tradutor de endereços antigos — os padrões reais de notifications.link —
--  consulta para o DONO rodar em PRODUÇÃO em T-7 (e de novo em T0, depois
--  do retrato), na preparação da virada (etapa 11; webapp/docs/virada.md
--  V30; migracao-total.md §7.5 e §8.11, passo 14).
--
--  O sino do app traduz na hora de mostrar o link gravado no formato do PHP
--  (index.php?m=...). A lista dos padrões que o código do PHP aceita já é
--  conferida nos testes (o gabarito do tradutor completo); esta consulta
--  mostra os padrões que estão DE FATO gravados, para conferir no tradutor
--  que todo padrão com link tem destino (webapp/apps/api: um teste por
--  padrão novo, se aparecer algum fora do gabarito).
--
--  Agrupa pelos NOMES dos parâmetros, sem valores nem ids: o formato do link
--  (relativo, absoluto ou outro; o host do absoluto não sai), os valores de
--  rota m, page, a, action, tab, slug e url (só nomes de tela: o que não
--  parece um nome vira "(outro)", e um segmento só de dígitos da url vira
--  "(n)"), a
--  lista ordenada das chaves da query, se havia fragmento (#...) e a
--  contagem. Nenhum nome, CPF, busca, protocolo, token ou id sai daqui.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Rode fora do horário de pico: lê a
--  tabela inteira uma vez.
--
--  Rodar com:  mariadb <banco> < sql/consultas/tradutor-links-producao.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) O tamanho, numa linha: quantas notificações, quantas sem link e quantas
--    em cada formato.
-- ----------------------------------------------------------------------------
SELECT
    COUNT(*) AS notificacoes,
    COALESCE(SUM(n.link IS NULL OR TRIM(n.link) = ''), 0) AS sem_link,
    COALESCE(SUM(n.link REGEXP '^/?index[.]php([?#]|$)'), 0) AS relativos,
    COALESCE(SUM(n.link REGEXP '^https?://[^/?#]+(/[^?#]*)?/index[.]php([?#]|$)'), 0) AS absolutos,
    COALESCE(SUM(n.link IS NOT NULL AND TRIM(n.link) <> ''
        AND NOT n.link REGEXP '^/?index[.]php([?#]|$)'
        AND NOT n.link REGEXP '^https?://[^/?#]+(/[^?#]*)?/index[.]php([?#]|$)'), 0) AS outros
FROM notifications n;

-- ----------------------------------------------------------------------------
-- 2) Os padrões, do mais frequente ao menos: um por combinação de formato,
--    valores de rota, chaves e fragmento.
-- ----------------------------------------------------------------------------
WITH
base AS (
    SELECT
        n.id,
        CASE
            WHEN n.link REGEXP '^/?index[.]php([?#]|$)' THEN 'relativo'
            WHEN n.link REGEXP '^https?://[^/?#]+(/[^?#]*)?/index[.]php([?#]|$)' THEN 'absoluto'
            ELSE 'outro'
        END AS formato,
        IF(LOCATE('?', SUBSTRING_INDEX(n.link, '#', 1)) > 0,
           SUBSTRING(SUBSTRING_INDEX(n.link, '#', 1), LOCATE('?', SUBSTRING_INDEX(n.link, '#', 1)) + 1),
           '') AS q,
        IF(LOCATE('#', n.link) > 0, 'sim', '') AS fragmento
    FROM notifications n
    WHERE n.link IS NOT NULL AND TRIM(n.link) <> ''
),
numeros AS (
    SELECT 1 AS i UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
    UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8
    UNION ALL SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12
    UNION ALL SELECT 13 UNION ALL SELECT 14 UNION ALL SELECT 15 UNION ALL SELECT 16
),
pares AS (
    SELECT b.id, nu.i, SUBSTRING_INDEX(SUBSTRING_INDEX(b.q, '&', nu.i), '&', -1) AS par
    FROM base b
    JOIN numeros nu ON nu.i <= 1 + LENGTH(b.q) - LENGTH(REPLACE(b.q, '&', ''))
    WHERE b.formato <> 'outro' AND b.q <> ''
),
partes AS (
    SELECT id, i,
           SUBSTRING_INDEX(par, '=', 1) AS k,
           IF(LOCATE('=', par) > 0, SUBSTRING(par, LOCATE('=', par) + 1), '') AS v
    FROM pares
    WHERE par <> ''
),
chaves AS (
    SELECT
        id, i,
        IF(k REGEXP '^[A-Za-z0-9_]{1,40}$', k, '(outra)') AS chave,
        CASE
            WHEN k = 'url' THEN
                -- Até três segmentos de nome de tela (documents/view/12); um
                -- segmento só de dígitos vira "(n)".
                IF(TRIM(BOTH '/' FROM REPLACE(REPLACE(v, '%2F', '/'), '%2f', '/'))
                       REGEXP '^[A-Za-z0-9_-]{1,40}(/[A-Za-z0-9_-]{1,40}){0,2}$',
                   TRIM(BOTH '/' FROM REGEXP_REPLACE(
                       CONCAT('/', TRIM(BOTH '/' FROM REPLACE(REPLACE(v, '%2F', '/'), '%2f', '/')), '/'),
                       '/[0-9]+(?=/)', '/(n)')),
                   IF(v = '', '', '(outro)'))
            WHEN k IN ('m', 'page', 'a', 'action', 'tab', 'slug') THEN
                IF(v REGEXP '^[A-Za-z_-][A-Za-z0-9_-]{0,39}$', v, IF(v = '', '', '(outro)'))
        END AS valor
    FROM partes
),
por_link AS (
    -- O último valor de um nome repetido vence, como no $_GET do PHP.
    SELECT
        b.id,
        b.formato,
        b.fragmento,
        SUBSTRING_INDEX(GROUP_CONCAT(IF(c.chave = 'm', c.valor, NULL) ORDER BY c.i SEPARATOR '&'), '&', -1) AS m,
        SUBSTRING_INDEX(GROUP_CONCAT(IF(c.chave = 'page', c.valor, NULL) ORDER BY c.i SEPARATOR '&'), '&', -1) AS page,
        SUBSTRING_INDEX(GROUP_CONCAT(IF(c.chave = 'a', c.valor, NULL) ORDER BY c.i SEPARATOR '&'), '&', -1) AS a,
        SUBSTRING_INDEX(GROUP_CONCAT(IF(c.chave = 'action', c.valor, NULL) ORDER BY c.i SEPARATOR '&'), '&', -1) AS action,
        SUBSTRING_INDEX(GROUP_CONCAT(IF(c.chave = 'tab', c.valor, NULL) ORDER BY c.i SEPARATOR '&'), '&', -1) AS tab,
        SUBSTRING_INDEX(GROUP_CONCAT(IF(c.chave = 'slug', c.valor, NULL) ORDER BY c.i SEPARATOR '&'), '&', -1) AS slug,
        SUBSTRING_INDEX(GROUP_CONCAT(IF(c.chave = 'url', c.valor, NULL) ORDER BY c.i SEPARATOR '&'), '&', -1) AS url,
        GROUP_CONCAT(DISTINCT c.chave ORDER BY c.chave SEPARATOR ',') AS chaves
    FROM base b
    LEFT JOIN chaves c ON c.id = b.id
    GROUP BY b.id, b.formato, b.fragmento
)
SELECT
    formato,
    COALESCE(m, '') AS m,
    COALESCE(page, '') AS page,
    COALESCE(a, '') AS a,
    COALESCE(action, '') AS action,
    COALESCE(tab, '') AS tab,
    COALESCE(slug, '') AS slug,
    COALESCE(url, '') AS url,
    COALESCE(chaves, '') AS chaves,
    fragmento,
    COUNT(*) AS links
FROM por_link
GROUP BY formato, m, page, a, action, tab, slug, url, chaves, fragmento
ORDER BY links DESC, formato, m, page, a, action, tab, slug, url, chaves, fragmento;
