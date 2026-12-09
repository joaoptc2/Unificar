-- ============================================================================
--  Papel timbrado (DocLayout) — quem é afetado pelas correções da versão para
--  testes de 09/12/2026: capa sob o cabeçalho (R68), faixa de margem +
--  cabeçalho/rodapé acima de 1/4 da página (pdf-05), variáveis do layout
--  dentro de atributos (seg-06, D24) e style com image-set()/data: (seg-02,
--  D25). Explicação em webapp/docs/piloto-intranet.md (§11, itens 13, 18 e 19)
--  e em docs/correcoes-legado.md.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Nenhum documento muda no banco: o
--  papel é montado na hora de abrir, imprimir ou gerar o PDF. As listas servem
--  para avisar quem usa esses layouts de que a IMPRESSÃO muda. Saem só ids,
--  nomes de layout e contagens — nenhum título nem conteúdo de documento.
--
--  Rodar com:
--    mariadb --default-character-set=utf8mb4 <banco> < sql/consultas/papel-producao.sql
-- ============================================================================

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- O layout padrão que o DocLayout::findOrDefault usa quando o documento não
-- tem layout (ou o dele foi excluído): o primeiro padrão ativo.
SET @padrao := (SELECT id FROM intra_layouts WHERE is_default = 1 AND active = 1 ORDER BY id LIMIT 1);

-- ----------------------------------------------------------------------------
-- 1) R68 — documentos com CAPA cujo layout de capa tem cabeçalho ou rodapé.
--    Desde a correção, o conteúdo da capa começa abaixo do cabeçalho (margem +
--    altura do cabeçalho + 4 mm) e termina acima do rodapé: o título da capa
--    desce e o espaço da capa diminui. Capa sem layout de capa usa o layout de
--    página (como no PHP de sempre). Uma linha por layout de capa, com quantos
--    documentos o usam na Intranet e no módulo Documentos. Exceção: layout de
--    capa cujas margens + cabeçalho e rodapé com altura fixa (+ 4 mm cada)
--    deixam menos de 40 mm na folha da capa — a capa dele fica como antes (o
--    texto por baixo do cabeçalho), senão o título sumiria.
-- ----------------------------------------------------------------------------
SELECT l.id AS layout_capa, l.name AS layout, l.header_height AS altura_cabecalho_mm,
       l.footer_height AS altura_rodape_mm,
       SUM(d.origem = 'intranet') AS docs_intranet, SUM(d.origem = 'documentos') AS docs_documentos
FROM (
    SELECT 'intranet' AS origem, COALESCE(cl.id, pl.id, @padrao) AS capa, x.cover_html
    FROM intra_documents x
    LEFT JOIN intra_layouts cl ON cl.id = x.cover_layout_id
    LEFT JOIN intra_layouts pl ON pl.id = x.layout_id
    WHERE x.cover_layout_id IS NOT NULL OR TRIM(COALESCE(x.cover_html, '')) <> ''
    UNION ALL
    SELECT 'documentos', COALESCE(cl.id, pl.id, @padrao), x.cover_html
    FROM doc_documents x
    LEFT JOIN intra_layouts cl ON cl.id = x.cover_layout_id
    LEFT JOIN intra_layouts pl ON pl.id = x.layout_id
    WHERE x.deleted_at IS NULL
      AND (x.cover_layout_id IS NOT NULL OR TRIM(COALESCE(x.cover_html, '')) <> '')
) d
JOIN intra_layouts l ON l.id = d.capa
WHERE (TRIM(COALESCE(d.cover_html, '')) <> '' OR TRIM(COALESCE(l.cover_html, '')) NOT IN ('', '0'))
  AND (TRIM(COALESCE(l.header_html, '')) <> '' OR TRIM(COALESCE(l.footer_html, '')) <> '')
GROUP BY l.id, l.name, l.header_height, l.footer_height
ORDER BY SUM(1) DESC, l.id;

-- ----------------------------------------------------------------------------
-- 2) pdf-05 — layouts com margem + cabeçalho fixo + 4 mm (ou margem inferior +
--    rodapé fixo + 4 mm) acima de 1/4 da altura da página. Na impressão, da 2ª
--    folha em diante, o texto subia por cima do cabeçalho (ou descia sob o
--    rodapé); agora fica entre os dois e cabe menos texto por folha (o
--    documento pode ganhar folhas). corpo_mm < 40: layout degenerado, que fica
--    como antes (o cadastro do app novo avisa).
-- ----------------------------------------------------------------------------
SELECT id, name, page_size, orientation, faixa_topo_mm, faixa_base_mm, altura_mm,
       altura_mm - faixa_topo_mm - faixa_base_mm - 2 AS corpo_mm
FROM (
    SELECT id, name, page_size, orientation,
           margin_top + IF(header_height > 0 AND TRIM(COALESCE(header_html, '')) <> '', header_height + 4, 0) AS faixa_topo_mm,
           margin_bottom + IF(footer_height > 0 AND TRIM(COALESCE(footer_html, '')) <> '', footer_height + 4, 0) AS faixa_base_mm,
           CASE WHEN orientation = 'landscape' THEN
                CASE page_size WHEN 'A3' THEN 297 WHEN 'A5' THEN 148 WHEN 'Letter' THEN 216 WHEN 'Oficio' THEN 216 ELSE 210 END
           ELSE CASE page_size WHEN 'A3' THEN 420 WHEN 'A5' THEN 210 WHEN 'Letter' THEN 279 WHEN 'Oficio' THEN 330 ELSE 297 END
           END AS altura_mm
    FROM intra_layouts
) f
WHERE faixa_topo_mm * 4 > altura_mm OR faixa_base_mm * 4 > altura_mm
ORDER BY id;

-- ----------------------------------------------------------------------------
-- 3) seg-06 (D24) — variável do layout ({{titulo}}, {{autor}}...) DENTRO de
--    uma tag, no cabeçalho, no rodapé ou no modelo de capa (lista aproximada,
--    por padrão de texto). Desde a correção, o atributo cujo valor substituído
--    não passa no filtro sai (um href "javascript:", um style com url() de
--    terceiros); com valores comuns, nada muda. Conferir cada layout: um link
--    do timbrado montado com {{...}} pode ficar sem destino.
-- ----------------------------------------------------------------------------
SELECT id, name,
       COALESCE(header_html, '') REGEXP '<[^>]*[{][{]' AS no_cabecalho,
       COALESCE(footer_html, '') REGEXP '<[^>]*[{][{]' AS no_rodape,
       COALESCE(cover_html, '') REGEXP '<[^>]*[{][{]' AS no_modelo_de_capa
FROM intra_layouts
WHERE CONCAT_WS(' ', header_html, footer_html, cover_html) REGEXP '<[^>]*[{][{]'
ORDER BY id;

-- O mesmo na capa própria dos documentos (só a contagem e os ids).
SELECT 'intranet' AS origem, COUNT(*) AS documentos, GROUP_CONCAT(id ORDER BY id SEPARATOR ',') AS ids
FROM intra_documents WHERE COALESCE(cover_html, '') REGEXP '<[^>]*[{][{]'
UNION ALL
SELECT 'documentos', COUNT(*), GROUP_CONCAT(id ORDER BY id SEPARATOR ',')
FROM doc_documents WHERE deleted_at IS NULL AND COALESCE(cover_html, '') REGEXP '<[^>]*[{][{]';

-- ----------------------------------------------------------------------------
-- 4) seg-02 (D25) — style com image-set(), cross-fade(), element(), image(),
--    src() ou data: (lista aproximada) no cabeçalho, no rodapé ou no modelo de
--    capa dos layouts — o papel sanitiza essas partes de novo na hora de
--    montar — e no conteúdo ou na capa própria dos documentos. O editor não
--    gera isso (só HTML colado ou importado); desde a correção, o atributo
--    style inteiro sai na tela, na impressão e no PDF (a cor e o negrito do
--    mesmo trecho também, se estiverem no mesmo style).
-- ----------------------------------------------------------------------------
SELECT id, name,
       COALESCE(header_html, '') REGEXP 'style[[:space:]]*=[^>]*(image-set[(]|cross-fade[(]|element[(]|image[(]|src[(]|data:)' AS estilo_no_cabecalho,
       COALESCE(footer_html, '') REGEXP 'style[[:space:]]*=[^>]*(image-set[(]|cross-fade[(]|element[(]|image[(]|src[(]|data:)' AS estilo_no_rodape,
       COALESCE(cover_html, '') REGEXP 'style[[:space:]]*=[^>]*(image-set[(]|cross-fade[(]|element[(]|image[(]|src[(]|data:)' AS estilo_no_modelo_de_capa
FROM intra_layouts
WHERE CONCAT_WS(' ', header_html, footer_html, cover_html) REGEXP 'style[[:space:]]*=[^>]*(image-set[(]|cross-fade[(]|element[(]|image[(]|src[(]|data:)'
ORDER BY id;

-- O mesmo no conteúdo e na capa própria dos documentos (só a contagem e os ids).
SELECT 'intranet' AS origem, COUNT(*) AS documentos, GROUP_CONCAT(id ORDER BY id SEPARATOR ',') AS ids
FROM intra_documents
WHERE CONCAT_WS(' ', content_html, cover_html) REGEXP 'style[[:space:]]*=[^>]*(image-set[(]|cross-fade[(]|element[(]|image[(]|src[(]|data:)'
UNION ALL
SELECT 'documentos', COUNT(*), GROUP_CONCAT(id ORDER BY id SEPARATOR ',')
FROM doc_documents
WHERE deleted_at IS NULL
  AND CONCAT_WS(' ', content_html, cover_html) REGEXP 'style[[:space:]]*=[^>]*(image-set[(]|cross-fade[(]|element[(]|image[(]|src[(]|data:)';
