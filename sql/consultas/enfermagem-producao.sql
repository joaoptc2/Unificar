-- ============================================================================
--  Enfermagem / CCIH — vigilância pós-alta (itens C1, C4, C6–C13 de
--  docs/analise-comportamentos-legado.md) — consultas para o DONO rodar em
--  PRODUÇÃO. Passo a passo em docs/correcoes-enfermagem-producao.md.
--
--  Tudo aqui é SOMENTE LEITURA (SELECT). Nada é corrigido automaticamente:
--  a correção de cada registro é feita pela própria ficha do paciente
--  (Enfermagem > Pacientes > ficha, endereço ...&page=paciente&id=<id>), por
--  quem a CCIH indicar, depois de conferir o caso.
--
--  Dados de saúde (LGPD): as consultas devolvem só o id da cirurgia e datas —
--  sem nome, telefone ou e-mail. Abra a ficha pelo id. Não exporte o
--  resultado para fora da CCIH.
--
--  "Marco" = o mesmo "Ligar a partir de" da ficha: data da cirurgia + 30 dias
--  (contato de 30 dias), + 60 e + 90 (retornos). A contagem do "dia 1" não
--  mudou (item C14).
--
--  Rodar com:  mariadb <banco> < sql/consultas/enfermagem-producao.sql
--  (ou bloco a bloco, no cliente do banco).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) ANTES de publicar (C12/C13): datas com ano fora da faixa nova
--    (2000 até o ano que vem), datas de contato antes da cirurgia ou no
--    futuro. Depois da publicação a tela recusa essas datas ao salvar: quem
--    abrir a ficha de uma delas e salvar o questionário/retorno sem corrigir
--    recebe a mensagem. Corrigir a data da cirurgia em Editar e a do contato
--    no próprio formulário, conferindo com o prontuário.
-- ----------------------------------------------------------------------------
-- 1a) Data da cirurgia com ano fora de 2000..ano que vem (ano de 2 dígitos =
--     00AA, ou dígitos trocados como 2062).
SELECT id, data_cirurgia, protese, created_at
  FROM enf_cirurgias
 WHERE data_cirurgia < '2000-01-01'
    OR YEAR(data_cirurgia) > YEAR(CURDATE()) + 1
 ORDER BY data_cirurgia;

-- 1b) Contato de 30 dias, retornos e diagnóstico com data fora da faixa,
--     antes da cirurgia ou depois de hoje.
SELECT id, data_cirurgia, contato_data, contato60_data, contato90_data, data_diagnostico
  FROM enf_cirurgias
 WHERE (contato_data     IS NOT NULL AND (contato_data     < '2000-01-01' OR contato_data     < data_cirurgia OR contato_data     > CURDATE()))
    OR (contato60_data   IS NOT NULL AND (contato60_data   < '2000-01-01' OR contato60_data   < data_cirurgia OR contato60_data   > CURDATE()))
    OR (contato90_data   IS NOT NULL AND (contato90_data   < '2000-01-01' OR contato90_data   < data_cirurgia OR contato90_data   > CURDATE()))
    OR (data_diagnostico IS NOT NULL AND (data_diagnostico < '2000-01-01' OR data_diagnostico < data_cirurgia OR data_diagnostico > CURDATE()))
 ORDER BY id;

-- 1c) Tentativas de ligação com data fora da faixa, antes da cirurgia ou no
--     futuro (o histórico não é editável pela tela: só conferir/anotar).
SELECT t.id AS tentativa_id, t.cirurgia_id, t.fase, t.data, t.resultado, c.data_cirurgia
  FROM enf_tentativas t
  JOIN enf_cirurgias c ON c.id = t.cirurgia_id
 WHERE t.data < '2000-01-01' OR t.data < c.data_cirurgia OR t.data > CURDATE()
 ORDER BY t.cirurgia_id, t.id;

-- ----------------------------------------------------------------------------
-- 2) C7 — retornos de 60/90 dias gravados como "Realizado" SEM contato
--    (resultado de uma ligação sem sucesso: NÃO ATENDEU, CAIXA POSTAL...).
--    Depois da publicação eles deixam de valer como realizados e voltam a
--    aparecer em "Retornos vencidos" (ou "Encerrado", se houver óbito,
--    recusa ou duplicado): a CCIH precisa LIGAR de novo para cada um.
--    (Resultado vazio/NULL com data continua valendo como contato.)
-- ----------------------------------------------------------------------------
SELECT id, data_cirurgia, protese,
       contato60_data, contato60_resultado, contato60_sinais,
       contato90_data, contato90_resultado, contato90_sinais
  FROM enf_cirurgias
 WHERE (contato60_data IS NOT NULL AND contato60_resultado NOT IN ('atendeu', 'whatsapp'))
    OR (contato90_data IS NOT NULL AND contato90_resultado NOT IN ('atendeu', 'whatsapp'))
 ORDER BY data_cirurgia;

-- 2b) Quantos são, por retorno.
SELECT SUM(contato60_data IS NOT NULL AND contato60_resultado NOT IN ('atendeu', 'whatsapp')) AS retorno60_sem_contato,
       SUM(contato90_data IS NOT NULL AND contato90_resultado NOT IN ('atendeu', 'whatsapp')) AS retorno90_sem_contato
  FROM enf_cirurgias;

-- ----------------------------------------------------------------------------
-- 3) C6 — sinais de infecção relatados nos retornos de 60/90 dias.
--    Antes eles NÃO geravam "AVISAR CCIH"; depois da publicação, todos estes
--    aparecem em vermelho no painel. A CCIH deve avaliar cada um (os sem
--    classificação ou "em investigação" primeiro): é a janela da infecção
--    profunda/órgão-cavidade com prótese, de notificação obrigatória.
-- ----------------------------------------------------------------------------
SELECT id, data_cirurgia, protese, contato60_data, contato60_sinais,
       contato90_data, contato90_sinais, classificacao, notificado
  FROM enf_cirurgias
 WHERE contato60_sinais = 1 OR contato90_sinais = 1
 ORDER BY (classificacao IS NULL OR classificacao = 'em_investigacao') DESC, data_cirurgia;

-- ----------------------------------------------------------------------------
-- 4) C8 — contato de 30 dias fechado só por uma tentativa de sucesso, SEM
--    questionário (nenhuma resposta, nunca teve alerta). A tela nova não
--    deixa mais registrar assim. Com alguma tentativa de sucesso a partir do
--    marco de 30 dias (so_antes_do_marco = 0), continuam "Contato realizado":
--    a CCIH decide se liga de novo para preencher o questionário. Com todas
--    as de sucesso ANTES do marco (so_antes_do_marco = 1), voltam para
--    "Ligar" no dia da publicação (C10) — estes também entram no bloco 6.
-- ----------------------------------------------------------------------------
SELECT c.id, c.data_cirurgia,
       (SELECT MIN(t.data) FROM enf_tentativas t
         WHERE t.cirurgia_id = c.id AND t.fase = 'd30' AND t.sucesso = 1) AS sucesso_em,
       NOT EXISTS (SELECT 1 FROM enf_tentativas t
                    WHERE t.cirurgia_id = c.id AND t.fase = 'd30' AND t.sucesso = 1
                      AND (t.data >= DATE_ADD(c.data_cirurgia, INTERVAL 30 DAY)
                           OR YEAR(t.data) = 0 OR MONTH(t.data) = 0 OR DAY(t.data) = 0)) AS so_antes_do_marco
  FROM enf_cirurgias c
 WHERE c.contato_data IS NULL
   AND EXISTS (SELECT 1 FROM enf_tentativas t WHERE t.cirurgia_id = c.id AND t.fase = 'd30' AND t.sucesso = 1)
 ORDER BY c.data_cirurgia;

-- ----------------------------------------------------------------------------
-- 5) C9 — questionário salvo com perguntas SEM resposta ("não perguntado").
--    O alerta tratava a pergunta em branco como "não" e podia mostrar "Sem
--    queixas". A tela nova exige as 7 respostas; estes ficam como estão: a
--    CCIH revê e, se preciso, liga de novo para completar.
-- ----------------------------------------------------------------------------
SELECT id, data_cirurgia, contato_data,
       (febre IS NULL) + (vermelhidao IS NULL) + (dor IS NULL) + (secrecao IS NULL)
     + (ferida_abriu IS NULL) + (antibiotico IS NULL) + (retorno_medico IS NULL) AS perguntas_sem_resposta
  FROM enf_cirurgias
 WHERE contato_data IS NOT NULL
   AND (febre IS NULL OR vermelhidao IS NULL OR dor IS NULL OR secrecao IS NULL
        OR ferida_abriu IS NULL OR antibiotico IS NULL OR retorno_medico IS NULL)
 ORDER BY data_cirurgia;

-- ----------------------------------------------------------------------------
-- 6) C10 — contato de 30 dias (ou retorno de 60/90) registrado ANTES do
--    marco. Depois da publicação a vigilância desses pacientes deixa de estar
--    encerrada: os de 30 dias voltam para "Ligar" (se não houver tentativa
--    de sucesso depois do marco) e os retornos voltam para "Vencido". O
--    alerta das respostas antecipadas continua valendo. Rode antes para a
--    CCIH saber quantas ligações vão reaparecer na fila.
--    Entram também os contatos sem questionário fechados só por tentativa de
--    sucesso, quando todas elas são anteriores ao marco (motivo =
--    'so_tentativa_antes_do_marco'; ver bloco 4). Data zerada ou ilegível
--    ('0000-00-00') continua valendo como contato (C2) e fica de fora.
-- ----------------------------------------------------------------------------
SELECT c.id, c.data_cirurgia, c.contato_data,
       IF(c.contato_data IS NULL, 'so_tentativa_antes_do_marco', 'questionario_antes_do_marco') AS motivo,
       DATE_ADD(c.data_cirurgia, INTERVAL 30 DAY) AS marco_30,
       DATEDIFF(COALESCE(c.contato_data,
                (SELECT MAX(t.data) FROM enf_tentativas t
                  WHERE t.cirurgia_id = c.id AND t.fase = 'd30' AND t.sucesso = 1)),
                c.data_cirurgia) AS contato_no_dia
  FROM enf_cirurgias c
 WHERE ((c.contato_data IS NOT NULL
         AND YEAR(c.contato_data) > 0 AND MONTH(c.contato_data) > 0 AND DAY(c.contato_data) > 0
         AND c.contato_data < DATE_ADD(c.data_cirurgia, INTERVAL 30 DAY))
     OR (c.contato_data IS NULL
         AND EXISTS (SELECT 1 FROM enf_tentativas t
                      WHERE t.cirurgia_id = c.id AND t.fase = 'd30' AND t.sucesso = 1)))
   AND NOT EXISTS (SELECT 1 FROM enf_tentativas t
                    WHERE t.cirurgia_id = c.id AND t.fase = 'd30' AND t.sucesso = 1
                      AND (t.data >= DATE_ADD(c.data_cirurgia, INTERVAL 30 DAY)
                           OR YEAR(t.data) = 0 OR MONTH(t.data) = 0 OR DAY(t.data) = 0))
 ORDER BY c.data_cirurgia;

SELECT id, data_cirurgia, contato60_data, contato90_data,
       DATE_ADD(data_cirurgia, INTERVAL 60 DAY) AS marco_60,
       DATE_ADD(data_cirurgia, INTERVAL 90 DAY) AS marco_90
  FROM enf_cirurgias
 WHERE protese = 1
   AND ((contato60_data IS NOT NULL AND contato60_data < DATE_ADD(data_cirurgia, INTERVAL 60 DAY))
     OR (contato90_data IS NOT NULL AND contato90_data < DATE_ADD(data_cirurgia, INTERVAL 90 DAY)))
 ORDER BY data_cirurgia;

-- ----------------------------------------------------------------------------
-- 7) C11 — ligações com óbito, recusa ou cadastro duplicado. Depois da
--    publicação estas cirurgias passam a "Encerrado" (saem da fila de
--    ligação) e o óbito vira "AVISAR CCIH". Conferir os óbitos com a CCIH
--    (desfecho de infecção dentro da janela?) e os duplicados (excluir o
--    cadastro repetido pela ficha, depois de conferir qual é o certo).
-- ----------------------------------------------------------------------------
SELECT t.cirurgia_id, t.fase, t.data, t.resultado, c.data_cirurgia, c.classificacao
  FROM enf_tentativas t
  JOIN enf_cirurgias c ON c.id = t.cirurgia_id
 WHERE t.resultado IN ('faleceu', 'recusou', 'duplicado')
 UNION
SELECT id, 'd60', contato60_data, contato60_resultado, data_cirurgia, classificacao
  FROM enf_cirurgias WHERE contato60_resultado IN ('faleceu', 'recusou', 'duplicado')
 UNION
SELECT id, 'd90', contato90_data, contato90_resultado, data_cirurgia, classificacao
  FROM enf_cirurgias WHERE contato90_resultado IN ('faleceu', 'recusou', 'duplicado')
 ORDER BY 4, 1;

-- ----------------------------------------------------------------------------
-- 8) C1/C4 — respostas do questionário gravadas SEM data de contato. Deve vir
--    VAZIO (só uma carga manual por SQL cria isso). Se vier algo, depois da
--    publicação essas cirurgias passam a ter alerta e a contar nos relatos.
-- ----------------------------------------------------------------------------
SELECT id, data_cirurgia
  FROM enf_cirurgias
 WHERE contato_data IS NULL
   AND (febre IS NOT NULL OR vermelhidao IS NOT NULL OR dor IS NOT NULL OR secrecao IS NOT NULL
        OR ferida_abriu IS NOT NULL OR antibiotico IS NOT NULL OR retorno_medico IS NOT NULL);

-- ----------------------------------------------------------------------------
-- 9) Configuração (C9 e C11): o que está gravado em settings. Vazio = valem
--    os padrões do código (questionário exige as 7 respostas; óbito, recusa
--    e duplicado encerram a vigilância).
-- ----------------------------------------------------------------------------
SELECT setting_key, setting_value
  FROM settings
 WHERE setting_key IN ('enf.questionario_exige_todas', 'enf.resultados_encerram');
