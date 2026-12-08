-- ============================================================================
--  Layouts de documentos e Intranet (falhas de segurança achadas no piloto,
--  divergências D3, D4, D8 e D9 de webapp/docs/piloto-intranet.md) —
--  consultas para o DONO rodar em PRODUÇÃO. Passo a passo em
--  docs/correcoes-layouts-producao.md.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Nada é corrigido automaticamente:
--  o modelo de correção do fim do arquivo está COMENTADO e vale para um
--  documento por vez, depois de revisar o resultado do SELECT correspondente.
--
--  Rodar com:
--    mariadb --default-character-set=utf8mb4 <banco> < sql/consultas/layouts-producao.sql
--  (ou bloco a bloco, no cliente do banco, depois do SET NAMES abaixo). Precisa
--  do MariaDB 10.6 ou mais novo (JSON_TABLE); a produção usa 10.11 ou 11.8.
--  O cliente padrão do MariaDB conecta em latin1: sem o SET NAMES, os textos
--  acentuados saem trocados ("Restaura��o"). As contas do bloco 3 não usam
--  literal acentuado, para não depender disso. A colação vai no SET NAMES
--  (utf8mb4_unicode_ci, a das tabelas): só "SET NAMES utf8mb4" deixa a
--  conexão em utf8mb4_general_ci na MariaDB 10.x.
--
--  Para a lista EXATA dos layouts cujo CSS o filtro muda (inclusive CSS
--  legítimo que passa a sair como "none"), rodar também:
--    php scripts/layouts-css-filtrado.php
-- ============================================================================

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 1) D3 — layouts com CSS adicional suspeito (lista aproximada, por padrão de
--    texto; a lista exata é a do scripts/layouts-css-filtrado.php).
--    Depois da publicação, o papel filtra o CSS na saída (nada disso chega ao
--    navegador), mas a linha gravada continua como estava até alguém salvar o
--    layout de novo (a gravação filtra e avisa). Cada linha: abrir o layout em
--    Administração > Padronização > Layouts de documentos — o formulário avisa "O CSS
--    adicional tem trechos que não são aplicados por segurança" quando o
--    filtro muda alguma coisa —, conferir o que era aquilo e salvar.
--    tem_menor_que, tem_style, tem_import, url_externa, tem_script_css: sinal
--    forte de tentativa de injeção. url_externa marca também as formas que o
--    navegador busca sem parecer externas: image-set()/src()/image() (o
--    endereço vai em string, sem url()) e tab ou quebra de linha dentro de
--    url(), literal ou escrita \9, \a, \d ("/<tab>/host/x" é "//host/x"
--    para o navegador). tem_barra_invertida sozinho pode ser CSS legítimo
--    (content: "\201C"), mas também é como se disfarça "u\rl(" e
--    "@\import": revisar. O "\3c " que o próprio filtro grava no lugar de
--    '<' não conta: um layout salvo pelo formulário depois da publicação sai
--    da lista (antes de 08/12/2026 ele continuava listado para sempre).
-- ----------------------------------------------------------------------------
SELECT x.*
  FROM (SELECT l.id, l.name, l.active, l.is_default, CHAR_LENGTH(l.custom_css) AS tamanho,
               l.custom_css LIKE '%<%'                                        AS tem_menor_que,
               LOWER(l.custom_css) LIKE '%</style%'
                 OR LOWER(l.custom_css) LIKE '%<script%'
                 OR l.custom_css LIKE '%<!--%'                                AS tem_style,
               LOWER(l.custom_css) LIKE '%@import%'                           AS tem_import,
               LOWER(l.custom_css) REGEXP 'url\\(\\s*[\'"]?\\s*(https?:|//|\\\\)'
                 OR LOWER(l.custom_css) REGEXP '(^|[^a-z0-9_-])(-[a-z0-9]+-)?(image-set|image|src)\\('
                 OR LOWER(l.custom_css) REGEXP 'url\\([^)]*([\\t\\n\\r]|\\\\0{0,5}[9ad]([^0-9a-f]|$))'
                                                                              AS url_externa,
               LOWER(l.custom_css) REGEXP 'expression|javascript:|vbscript:|behavior|-moz-binding' AS tem_script_css,
               REGEXP_REPLACE(l.custom_css, '\\\\3c( |$)', '') LIKE '%\\\\%'      AS tem_barra_invertida,
               (SELECT COUNT(*) FROM intra_documents d WHERE d.layout_id = l.id OR d.cover_layout_id = l.id) AS docs_intranet,
               (SELECT COUNT(*) FROM doc_documents d WHERE d.layout_id = l.id OR d.cover_layout_id = l.id)   AS docs_documentos,
               l.updated_at
          FROM intra_layouts l
         WHERE l.custom_css IS NOT NULL) AS x
 WHERE x.tem_menor_que OR x.tem_style OR x.tem_import OR x.url_externa
    OR x.tem_script_css OR x.tem_barra_invertida
 ORDER BY x.active DESC, x.is_default DESC, x.id;

-- 1b) O texto inteiro do CSS de um layout listado acima (troque o id).
-- SELECT id, name, custom_css FROM intra_layouts WHERE id = 0;

-- ----------------------------------------------------------------------------
-- 2) D4 — nomes de fonte fora do conjunto seguro (letras, números, espaço e
--    hífen). A gravação agora só aceita esse conjunto e o papel escapa o nome
--    na saída; linhas antigas continuam como estavam até o layout ser salvo
--    de novo (ao salvar, o nome é limpo: confira se a fonte ainda é a certa).
-- ----------------------------------------------------------------------------
-- 2a) Fonte padrão do layout.
SELECT l.id, l.name, l.active, l.default_font
  FROM intra_layouts l
 WHERE l.default_font IS NOT NULL
   AND (l.default_font REGEXP '[^\\p{L}\\p{N} -]' OR l.default_font <> TRIM(l.default_font));

-- 2b) Fontes marcadas do layout (lista em JSON).
SELECT l.id, l.name, l.active, f.fonte
  FROM intra_layouts l,
       JSON_TABLE(l.fonts, '$[*]' COLUMNS (fonte VARCHAR(500) PATH '$')) AS f
 WHERE l.fonts IS NOT NULL AND JSON_VALID(l.fonts)
   AND (f.fonte REGEXP '[^\\p{L}\\p{N} -]' OR f.fonte <> TRIM(f.fonte));

-- 2c) Lista de fontes que nem é JSON válido (deve vir vazio).
SELECT id, name, fonts FROM intra_layouts WHERE fonts IS NOT NULL AND NOT JSON_VALID(fonts);

-- 2d) Fonte gravada no próprio documento (Intranet e Documentos) fora do
--     conjunto seguro. Ela vem da lista do layout; aqui só aparece se a lista
--     tinha o nome suspeito quando o documento foi salvo.
SELECT 'intranet' AS modulo, id, title, font_family FROM intra_documents
 WHERE font_family IS NOT NULL AND font_family REGEXP '[^\\p{L}\\p{N} -]'
UNION ALL
SELECT 'documentos', id, title, font_family FROM doc_documents
 WHERE font_family IS NOT NULL AND font_family REGEXP '[^\\p{L}\\p{N} -]';

-- ----------------------------------------------------------------------------
-- 3) D9 — documentos TRAVADOS pelo erro antigo da restauração.
--    Restaurar uma versão cujo layout tinha sido excluído gravava a versão
--    nova e depois dava erro 500 ao atualizar o documento. Ficava uma versão
--    "órfã" com número maior que o atual, e TODO salvamento seguinte do
--    documento dava erro 500 (o número da próxima versão já existia). A
--    correção impede casos novos, mas NÃO destrava os antigos: cada linha
--    aqui precisa do modelo de correção do fim do arquivo.
--    igual_a_restaurada = 1: a versão órfã é cópia exata da versão que se
--    tentou restaurar (o caso esperado; apagá-la não perde conteúdo).
--    A nota é "Restauração da versão vN"; a conta lê o N depois do último
--    " v" e não usa o texto acentuado (que um cliente em latin1 leria errado
--    e daria NULL em todas as linhas).
-- ----------------------------------------------------------------------------
SELECT d.id AS documento_id, d.title, d.current_version,
       v.version AS versao_orfa, v.note, v.layout_id, v.created_at, v.created_by,
       (SELECT o.content_html <=> v.content_html AND o.cover_html <=> v.cover_html AND o.title <=> v.title
          FROM intra_document_versions o
         WHERE o.document_id = v.document_id
           AND v.note LIKE 'Restaura%'
           AND v.note REGEXP ' v[0-9]+$'
           AND o.version = CAST(SUBSTRING_INDEX(v.note, ' v', -1) AS UNSIGNED)
       ) AS igual_a_restaurada
  FROM intra_documents d
  JOIN intra_document_versions v ON v.document_id = d.id AND v.version > d.current_version
 ORDER BY d.id, v.version;

-- 3b) Versões que apontam para layout ou capa que não existem mais
--     (informativo). Restaurar uma delas agora cai no layout padrão (layout
--     NULL), sem erro; ver uma delas no histórico já caía no padrão.
SELECT v.document_id, v.version, v.layout_id, v.cover_layout_id
  FROM intra_document_versions v
 WHERE (v.layout_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM intra_layouts l WHERE l.id = v.layout_id))
    OR (v.cover_layout_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM intra_layouts l WHERE l.id = v.cover_layout_id))
 ORDER BY v.document_id, v.version;

-- ----------------------------------------------------------------------------
-- 4) D8 — sinais de gravação interrompida no meio (antes não havia
--    transação). Devem vir vazios; cada linha é um documento a conferir.
-- ----------------------------------------------------------------------------
-- 4a) Documento cuja versão atual não está no histórico.
SELECT d.id, d.title, d.current_version, d.created_at
  FROM intra_documents d
 WHERE NOT EXISTS (SELECT 1 FROM intra_document_versions v
                    WHERE v.document_id = d.id AND v.version = d.current_version);

-- ----------------------------------------------------------------------------
-- 5) CSS livre da Aparência (Administração > Aparência), servido em todas as
--    páginas, inclusive a de login. Desde 08/12/2026 ele é filtrado ao
--    SERVIR com o filtro novo, e a tela da Aparência avisa ao abrir quando o
--    texto gravado não passa inteiro pelo filtro. Esta consulta diz, antes de
--    publicar, se vale abrir a Aparência depois (§3 do documento):
--    endereco = 1: url(, image-set, src(, image( ou @import — com o filtro
--    novo, o que for externo vira "none" (era buscado em terceiros);
--    barra = 1: barra invertida — pode ser disfarce (u\rl(, @\import) ou CSS
--    legítimo com escape (.md\:flex, content:"\""), que o filtro novo
--    desfaz e pode mudar de sentido. Vazio ou 0/0: nada a fazer.
-- ----------------------------------------------------------------------------
SELECT setting_key, CHAR_LENGTH(setting_value) AS tamanho,
       setting_value LIKE '%\\\\%' AS barra,
       LOWER(setting_value) REGEXP 'url\\(|image-set|@import|(^|[^a-z0-9_-])(src|image)\\(' AS endereco
  FROM settings
 WHERE setting_key = 'brand.custom_css' AND setting_value <> '';

-- ============================================================================
--  MODELO DE CORREÇÃO (COMENTADO) — destravar UM documento do bloco 3.
--  Recomendado: apagar a(s) versão(ões) órfã(s). A restauração que as gravou
--  nunca chegou ao documento (ele continua como todos o veem hoje), e a
--  versão órfã é cópia de uma versão que continua no histórico
--  (igual_a_restaurada = 1). Se igual_a_restaurada vier 0 ou NULL, NÃO
--  apague: guarde o conteúdo antes (SELECT * da versão) e decida caso a caso.
--  Fazer backup antes. Trocar 0 pelo id do documento nas três linhas.
-- ============================================================================
-- START TRANSACTION;
-- SELECT id, version, note FROM intra_document_versions
--  WHERE document_id = 0
--    AND version > (SELECT current_version FROM intra_documents WHERE id = 0);
-- DELETE FROM intra_document_versions
--  WHERE document_id = 0
--    AND version > (SELECT current_version FROM (SELECT current_version FROM intra_documents WHERE id = 0) AS atual);
-- -- conferir: o bloco 3 não lista mais o documento; então
-- COMMIT;   -- ou ROLLBACK;
