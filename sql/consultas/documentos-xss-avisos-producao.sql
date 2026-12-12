-- ============================================================================
--  U5 das correções urgentes da migração total (docs/correcoes-legado.md):
--  XSS armazenado nos avisos do módulo Documentos — consulta para o DONO rodar
--  em PRODUÇÃO.
--
--  Até esta correção, o aviso "Plano de ação vinculado a "<nome>"." saía como
--  HTML (o nome do indicador rodava como código no navegador de quem
--  vinculasse um plano a ele) e a categoria do indicador fechava o atributo
--  do gráfico "Situação por categoria" na tela Indicadores. Depois da
--  publicação, os dois aparecem como texto: o que estiver gravado deixa de
--  rodar. Esta consulta mostra se alguém já gravou HTML/JS nesses campos —
--  para saber se houve tentativa e corrigir o nome pela própria tela.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Nome e categoria de indicador não
--  são dado pessoal; created_by é o id de quem cadastrou (nome em
--  Administração > Usuários).
--
--  Rodar com:  mariadb <banco> < sql/consultas/documentos-xss-avisos-producao.sql
--  (o SET NAMES abaixo faz nome e categoria com acento saírem certos mesmo
--  com o cliente no padrão latin1).
-- ============================================================================

SET NAMES utf8mb4;

-- ----------------------------------------------------------------------------
-- 1) Contagem: indicadores (inclusive os excluídos) com marcação HTML ou
--    JavaScript no nome ou na categoria, ou com apóstrofo na categoria (o que
--    fechava o atributo do gráfico). Esperado: 0 e 0.
-- ----------------------------------------------------------------------------
SELECT COALESCE(SUM(name REGEXP '[<>]|javascript:|on[a-z]+[[:space:]]*='), 0) AS nome_suspeito,
       COALESCE(SUM(category REGEXP '[<>]|javascript:|on[a-z]+[[:space:]]*=|'''), 0) AS categoria_suspeita
  FROM doc_indicators;

-- ----------------------------------------------------------------------------
-- 2) Quais. Abrir cada um em Documentos > Indicadores (agora aparece como
--    texto) e trocar o nome/categoria; quem cadastrou está em created_by.
-- ----------------------------------------------------------------------------
SELECT id, hospital_id, sector_id, created_by, created_at, updated_at, deleted_at,
       LEFT(name, 120) AS nome, LEFT(category, 100) AS categoria
  FROM doc_indicators
 WHERE name REGEXP '[<>]|javascript:|on[a-z]+[[:space:]]*='
    OR category REGEXP '[<>]|javascript:|on[a-z]+[[:space:]]*=|'''
 ORDER BY id;
