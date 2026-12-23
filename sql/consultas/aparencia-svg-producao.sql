-- ============================================================================
--  U8 das correções urgentes da migração total (docs/correcoes-legado.md):
--  XSS armazenado por SVG enviado na Aparência — consulta para o DONO rodar
--  em PRODUÇÃO.
--
--  Até esta correção, o SVG enviado como logotipo, logotipo para fundo
--  escuro, favicon ou fundo do login era limpo por expressões regulares que
--  deixavam passar <s:script> e entidade de DTD. O arquivo fica em
--  uploads/branding e, aberto direto numa aba, podia rodar script na origem
--  do portal. Esta consulta mostra se há (ou houve) SVG na identidade visual
--  — para rodar scripts/aparencia-svg-conferir.php, que olha o conteúdo de
--  cada arquivo (o banco não enxerga o disco).
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Sai só chave, nome de arquivo
--  gerado pela tela (<campo>_<12 hex>.svg), ids e datas; nunca conteúdo.
--  Quem enviou cada imagem não dá para saber pelo banco: o envio de imagem
--  da Aparência não vai para a auditoria (só os outros campos vão).
--
--  Rodar com:  mariadb <banco> < sql/consultas/aparencia-svg-producao.sql
-- ============================================================================

SET NAMES utf8mb4;

-- ----------------------------------------------------------------------------
-- 1) Chaves da identidade visual (do portal, brand.<campo>, e das unidades,
--    brand.unit.<id>.<campo>) que apontam hoje para um .svg. Esperado: zero
--    ou poucas linhas. Havendo, rodar o script de conferência no servidor.
-- ----------------------------------------------------------------------------
SELECT setting_key AS chave, setting_value AS arquivo, updated_at
  FROM settings
 WHERE setting_key LIKE 'brand.%'
   AND LOWER(setting_value) LIKE '%.svg'
 ORDER BY setting_key;

-- ----------------------------------------------------------------------------
-- 2) Temas salvos (Aparência > Temas) que guardaram um caminho .svg. Só
--    informação: aplicar um tema não troca a imagem atual (as imagens vêm
--    sempre do que está gravado), então eles não trazem o arquivo de volta.
-- ----------------------------------------------------------------------------
SELECT id, is_snapshot, created_at
  FROM brand_themes
 WHERE LOWER(values_json) LIKE '%.svg%'
 ORDER BY id;
