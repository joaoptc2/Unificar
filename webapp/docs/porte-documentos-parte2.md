# Porte do módulo Documentos — parte 2 (especificação)

Especificação da **etapa 2** da migração total
([`migracao-total.md`](migracao-total.md), §5, itens DOC2–DOC9 da §3.7): o
que a parte 1 ([`porte-documentos.md`](porte-documentos.md)) deixou no PHP.
Com ela o módulo Documentos fica inteiro no app: **indicadores** (lista e
painel, cadastro, visualização com análise estatística, exportação), o
**motor de fórmulas**, os **lançamentos**, a **importação CSV**, os
**modelos de indicador**, os **planos de ação**, o **Dashboard** com a seção
**Conformidade** (que vira a entrada `/documentos`) e a **rotina de
vencimento** com as notificações e os e-mails, que passa ao agendador do
núcleo ([`porte-nucleo.md`](porte-nucleo.md)).

Etapas, como nos portes anteriores: **especificar** (este documento, os
contratos Zod, o schema Drizzle e as dependências), **API**, **telas**,
**integrar**, revisar, verificar e fechar — sem interoperação com o PHP vivo
e sem publicação por módulo (plano, §5 e §6).

Convenções:

- **DI**_n_ é um **requisito**: comportamento observável do PHP que o porte
  reproduz, com a origem `arquivo:linha`. `M/` quer dizer
  `modules/documentos/`. As linhas são as do PHP em `9ec2aea` (22/12/2026).
- **XI**_n_ é uma **divergência deliberada** (§4): segurança, LGPD, defeito
  do PHP corrigido no app (regra da migração total, plano §2, item 3) ou
  impossibilidade técnica — cada uma com o teste que a prova.
- **PDI**_n_ é um **defeito do PHP achado** nesta etapa (§6), com a
  reprodução. Não é corrigido no PHP (fora de webapp/ é leitura).
- **Padrão a confirmar pelo dono** (§5): decisão tomada por padrão, com o
  ponto de troca isolado e testado.
- Os requisitos D1–D124 da parte 1 continuam valendo (escopo de setor D11–D15,
  setor em foco D15–D18, avisos D8, confirmações D9, auditoria D123, datas
  D124). Textos entre aspas são exatos (vão para
  `packages/shared/src/documentos/mensagensIndicadores.ts`).

---

## 1. Escopo e fontes lidas

### 1.1 O que entra (lido linha a linha)

| Arquivo                                                                          |     Linhas | Papel                                                                                            |
| -------------------------------------------------------------------------------- | ---------: | ------------------------------------------------------------------------------------------------ |
| `M/controllers/indicators.php`                                                   |      1 112 | lista e painel, cadastro, visualização, lançamentos, exportação, importação, planos de ação      |
| `M/controllers/dashboard.php` (menos `dashboard_switch_sector`, já portado: D17) |        123 | Dashboard e Conformidade                                                                         |
| `M/controllers/reports.php`                                                      |         11 | redireciona para `dashboard#conformidade`                                                        |
| `M/controllers/api.php` (`api_indicator_data`)                                   |         19 | série de um indicador em JSON                                                                    |
| `M/controllers/profile.php`                                                      |         24 | redirecionamentos (tradutor)                                                                     |
| `M/models/indicator.php`                                                         |        484 | consultas, gravação, variáveis, lançamentos, séries                                              |
| `M/models/document.php:362-429` (estatísticas e listas do Dashboard)             |         68 | contagens e listas de vencidos, vencendo e revisão pendente                                      |
| `M/models/notification.php`, `M/models/user.php`, `M/models/setting.php`         |        205 | notificações do módulo (Dashboard), usuários ativos, gestores da rotina; `setting()` não é usado |
| `M/includes/formula.php`                                                         |        365 | avaliador de fórmulas                                                                            |
| `M/includes/analysis.php`                                                        |        172 | estatística descritiva, tendência, meta, comparação                                              |
| `M/includes/indicator_templates.php`                                             |        480 | catálogo fixo de 34 modelos                                                                      |
| `M/includes/{helpers,security,session,config,mailer}.php`                        |        885 | formatação, CSV, CSRF, auditoria, constantes, e-mail                                             |
| `M/views/indicators/{index,form,view,data_form,import,templates,actions}.php`    |      1 853 | as sete telas                                                                                    |
| `M/views/dashboard/index.php`                                                    |        423 | Dashboard e Conformidade                                                                         |
| `M/cron/check_expiring.php`                                                      |        186 | rotina de vencimento                                                                             |
| `M/module.php`, `M/index.php`                                                    |        281 | permissões, menu, roteador, rotina                                                               |
| `assets/documentos/formula.js`                                                   |        288 | o mesmo avaliador no navegador                                                                   |
| `sql/modules/documentos.sql:248-421` (tabelas `doc_indicator*`)                  |        174 | esquema                                                                                          |
| `tests/caracterizacao/{alvos/formula.php,golden/formula.json,excecoes.json}`     |          — | golden das fórmulas: 197 casos e as saídas aprovadas de F1–F11                                   |
| **Total (PHP/JS)**                                                               | **~6 100** |                                                                                                  |

Lidos também, por serem chamados: `core/src/Perms.php:283-318`
(`usersWith`, os gestores da rotina), `core/src/Mailer.php:48-80` (envio
síncrono e casca), `core/helpers.php:16-27` (`core_url`,
`core_module_url`), `core/bootstrap.php:360-375` (`BASE_URL` no CLI),
`cron.php` (trava e isolamento por módulo), `docs/notas-da-versao.md` §7
(DP-25, DP-30), `docs/roteiro-de-testes/documentos.md` (DOC-01, DOC-20 a
DOC-27, DOC-33, DOC-35) e, do app, `nucleo/notificacoes.ts`,
`nucleo/tarefas/*`, `nucleo/email/{fila,casca}.ts`, `nucleo/tradutor.ts`,
`modulos/documentos/{escopo,modulo,enderecosAntigos}.ts`.

### 1.2 Fora desta etapa

- `doc_indicator_imports` (log de importação da migração 007) e
  `doc_system_settings`: o PHP não lê nem grava nenhuma das duas (o
  `_import_csv` não registra nada; `setting()` não tem chamador). O app
  também não.
- A tela de notificações do módulo e a troca do setor em foco já estão no app
  (D17, D117–D122).

---

## 2. Requisitos

### A. Módulo, menu, entrada e permissões

- **DI1** Permissões desta parte (`M/module.php:30-66`):
  `dashboard.view` ("Dashboard (inclui conformidade)"),
  `indicators.{view,create,edit,delete,record,import,export}` (Visualizar,
  Criar, Editar, Excluir, "Lançar dados", Importar, Exportar) e
  `actions.{view,create,edit,delete}`. `actions.delete` existe e nenhuma tela
  o usa (não há exclusão nem edição de ação). Já no catálogo gerado.
- **DI2** Menu (`M/module.php:127-155`): na seção "Principal", "Dashboard"
  (`dashboard.view`, `bi-speedometer2`, chave `dashboard`) antes dos
  documentos; depois deles "Indicadores" (`indicators.view`, `bi-graph-up`,
  `indicators`) e "Planos de Ação" (`actions.view`, `bi-list-check`,
  `indicators-actions`). Voltam ao `menuDosDocumentos` nas posições do PHP
  (a etapa 0 os tirou: plano §6, item 2).
- **DI3** Item ativo do menu (`M/includes/helpers.php:56-67` e o
  `menu_key` de cada ação): lista, cadastro, edição, visualização,
  lançamento, importação e modelos → `indicators`; planos → `indicators-actions`;
  Dashboard → `dashboard`.
- **DI4** Entrada do módulo: `index.php?m=documentos` sem `url` abre o
  Dashboard (`M/index.php:39`, `$page = 'dashboard'`), que exige
  `dashboard.view` (`M/controllers/dashboard.php:9`); sem ela, 403 "Você não
  tem permissão para esta ação. Solicite ao administrador." (D5).
- **DI5** Toda ação que grava exige POST com CSRF (D7); GET numa ação de
  gravação só redireciona para a lista (`if (!is_post()) redirect(...)` de
  cada ação, `M/controllers/indicators.php:254,281,322,436,524,813,852,898`).
- **DI6** O seletor de setor em foco (D16) aparece no topo de todas as telas
  desta parte (`M/includes/helpers.php:171-174`) e o foco filtra lista,
  Dashboard, Conformidade e planos (DI8, DI78, DI87–DI91).

### B. Indicadores: lista e painel (`indicators_index`)

- **DI7** Exige `indicators.view` (`M/controllers/indicators.php:18`).
  Filtros pela URL (`:22-27`): `type` (texto cru: filtra se não vazio,
  inclusive valores fora do seletor, como `weekly`), `search` (`clean`,
  `LIKE` em nome **ou** descrição), `category` (`clean`, igualdade),
  `accreditation` (`clean`, `LIKE %valor%`), `responsible_user_id`
  (`sanitize_int`, filtra se > 0) e `goal` (`met`, `tolerance`, `missed`,
  `no_data`; outro valor é ignorado) (`M/models/indicator.php:43-59`).
- **DI8** Escopo e foco: `doc_sector_where('i.', foco)` — as regras D11–D13
  sobre `doc_indicators.sector_id` (indicador sem setor é visível a todos)
  (`M/models/indicator.php:48-51`); só a unidade da sessão e não excluídos.
- **DI9** Ordem pelo nome, **até 500** (`M/controllers/indicators.php:35`,
  `M/models/indicator.php:70-86`, `ORDER BY i.name ASC LIMIT 500`), com o
  nome do setor e do responsável.
- **DI10** Para cada indicador, a série inteira de lançamentos não removidos
  em ordem de data (`indicator_data_series_many`, uma consulta,
  `M/models/indicator.php:356-373`) dá (`M/controllers/indicators.php:41-65`):
  os 12 últimos valores (sparkline), o último valor e a data dele, a
  quantidade de lançamentos, a situação da meta pelo último valor
  (`stats_goal_status`, DI46; nula sem lançamento ou sem `goal_numeric`) e,
  com 2 ou mais lançamentos, a tendência (`stats_trend`, DI45: direção e %
  de variação); com menos, sem tendência e 0%.
- **DI11** Cartões contados **antes** do filtro de situação
  (`M/controllers/indicators.php:72-78`): total, na meta, tolerância, fora da
  meta e sem dados (situação nula). Depois, o filtro `goal` (`:80-83`;
  `no_data` = situação nula).
- **DI12** Agrupamento por categoria (`:85-95`): vazia vira "Sem categoria";
  grupos e o gráfico por categoria em ordem `ksort` do PHP (chaves de texto;
  textos numéricos comparados como número — DI108); dentro do grupo, a ordem
  pelo nome de DI9.
- **DI13** Cabeçalho "Indicadores" (`M/views/indicators/index.php:25-42`):
  "Planos de ação" (`actions.view`), "Criar a partir de modelo" e "Novo
  indicador" (`indicators.create`).
- **DI14** Filtros (`:45-107`): "Setor" só leitura com o nome do setor em
  foco ou "Todos os setores" (dica "Altere no seletor 'Setor em foco' no
  topo da página"); "Periodicidade" (Todas, Diário, Mensal, Anual);
  "Categoria" (Todas + categorias distintas da unidade, em ordem, DI16);
  "Acreditação" (Todas + acreditações distintas, DI16); "Responsável" (Todos
  - usuários ativos por nome, `M/models/user.php:31-35`); "Buscar"
    (placeholder "Nome ou descrição..."); botões "Filtrar" e "Limpar" (só com
    algum filtro, inclusive o de situação). O filtro de situação ativo vai junto
    ao filtrar.
- **DI15** Cartões (`:110-163`), cada um um link que mantém os filtros e troca
  a situação: "Total" (com " (N sem dados/meta)" quando há), "Na meta", "Fora
  da meta", "Dentro da tolerância"; o cartão da situação escolhida fica
  marcado. Aviso (`:165-175`), só sem filtro de situação: com algum fora da
  meta, "**N** indicador(es) fora da meta no último lançamento." e "Ver
  quais"; senão, com algum indicador, "Nenhum indicador fora da meta" + " (N
  dentro da tolerância)" quando houver + ".".
- **DI16** Categorias e acreditações dos filtros (`M/models/indicator.php:89-106,126-138`):
  distintas, não vazias, da unidade, **sem escopo de setor** (PDI8, XI9); as
  acreditações são partidas por vírgula, aparadas e ordenadas (`ksort`).
- **DI17** Vazio (`:177-191`): "Nenhum indicador encontrado" + " para os
  filtros selecionados" (com filtro) ou " no setor em foco" (com foco) + ".";
  sem filtro e com `indicators.create`, "Criar a partir de modelo" e
  "Cadastrar indicador".
- **DI18** Gráficos (`:194-219,328-413`): "Situação geral" (rosca: Na meta,
  Dentro da tolerância, Fora da meta, Sem dados) e "Situação por categoria"
  (barras empilhadas: Na meta, Tolerância, Fora da meta, Sem dados; eixo Y
  inteiro a partir de zero). Cores por estado (sucesso, aviso, perigo,
  neutro), do tema; redesenho ao trocar o tema claro/escuro.
- **DI19** Tabela por categoria (`:221-326`): cabeçalho com o nome, a
  quantidade e "N fora da meta" quando houver; colunas Indicador (link para a
  visualização, selo da acreditação, nome do responsável), Setor ("—"),
  Período (Diário, Semanal, Mensal, Trimestral, Semestral, Anual ou o valor
  cru), Último (`format_number` com as casas do indicador + unidade + data
  dd/mm/aaaa; "—" sem lançamento), Meta (`goal_numeric` formatado ou "—"),
  Status ("✓" Na meta, "~" Dentro da tolerância, "✗" Fora da meta; "—" com a
  dica "Sem dados ou sem meta numérica"), Tendência (seta para cima verde,
  para baixo vermelha, traço cinza, com a dica "x,y%" — o módulo da variação
  com 1 casa — e a cor não depende da direção da meta), Evolução (sparkline
  dos 12 últimos, verde na meta, vermelha fora, azul nos demais), N
  (lançamentos) e Ações: "Ver / análise"; "Lançar dados"
  (`indicators.record`); "Planos de ação" (`actions.view`); "Editar"
  (`indicators.edit`); "Remover" (`indicators.delete`, confirmação "Remover
  este indicador e seus lançamentos?").
- **DI20** `indicators/dashboard` (antigo painel) redireciona para a lista com
  a mesma consulta (`M/controllers/indicators.php:207-213`).

### C. Cadastro e edição do indicador

- **DI21** Novo (`indicators_create`, `M/controllers/indicators.php:120-169`):
  `indicators.create`; título "Novo Indicador". Com `?template=<slug>`
  conhecido, o formulário vem preenchido pelo modelo (nome, periodicidade,
  unidade, meta, direção — padrão `higher_better` —, tolerância — padrão 0
  —, fórmula, categoria, casas — padrão 2 —, descrição, tipo de gráfico —
  padrão `line` —, referência e fonte, acreditação, `template_slug` e as
  variáveis) e aviso info "Template carregado: **<nome>**. Revise os campos e
  salve."; slug desconhecido abre em branco, sem aviso.
- **DI22** Edição (`:215-250`): `indicators.edit`; indicador inexistente,
  removido, de outra unidade ou de setor fora do escopo → aviso de erro
  "Indicador não encontrado." e volta à lista (`indicator_find`,
  `M/models/indicator.php:108-124`). Título "Editar Indicador".
- **DI23** Depois de uma recusa ao salvar, o formulário volta com o que a
  pessoa tinha preenchido, uma vez só, no mesmo contexto (novo ou a edição
  daquele id) (`:152-157,233-238,615-626`).
- **DI24** Setor sugerido: no novo, o do modelo/recusa ou o setor em foco; na
  edição, o do indicador (`:166,247`). Setores oferecidos: os do escopo,
  ativos, da unidade, por nome (D14); opções "nome (código)" e "— Sem setor
  —" (`M/views/indicators/form.php:75-87`, dica "Usado pelo seletor "Setor em
  foco" e pelos planos de ação.").
- **DI25** Campos e textos (`M/views/indicators/form.php`): "Nome"
  (obrigatório, placeholder "Ex: Taxa de infecção hospitalar"),
  "Periodicidade" (Diário, Mensal, Anual; no novo, Mensal), "Categoria" (com
  as sugestões Qualidade, Segurança do Paciente, Controle de Infecção,
  Satisfação, Produção, Outros), "Unidade", "Casas decimais" (0 a 6),
  "Setor", "Responsável" ("— Não definido —" + usuários ativos), "Descrição";
  "Variáveis (medidas coletadas)" com o texto de ajuda, linhas Código
  (`[a-zA-Z][a-zA-Z0-9_]*`), Rótulo, Unidade e remover, "Adicionar" e uma
  linha vazia quando não há variáveis; "Fórmula de cálculo": "Expressão"
  (placeholder "Ex: (a/b)*100") e a ajuda de operadores, funções ("sempre com
  parênteses") e exemplos; "Meta": "Valor" (mostra `goal_numeric` quando não
  nulo, senão o texto `goal`), "Tolerância" ("Margem aceitável."), "Direção"
  ("Quanto MAIOR, melhor (≥ meta)", "Quanto MENOR, melhor (≤ meta)", "Alvo
  exato (|valor − meta| ≤ tol.)"); "Tipo de gráfico" (Linha, Barras, Área);
  "Benchmark externo" ("Valor de referência", "Fonte"); "Acreditações /
  referências" ("Separe por vírgula."); "Criar"/"Atualizar" e "Cancelar"
  (volta à visualização na edição, à lista no novo). Os campos ocultos
  `variables_legacy` (texto legado) e `template_slug` vão de volta como
  vieram.
- **DI26** "Testar fórmula" (`M/views/indicators/form.php:177-183,313-408`):
  uma caixa numérica por código de variável preenchido; primeiro a validação
  do servidor (DI57) — "Erro: <mensagem>" em vermelho —, depois "Preencha as
  variáveis acima para testar." enquanto falta valor, e "Resultado: <valor
  com 4 casas>" ou "Erro: <mensagem>" (DI56). Texto inicial "Preencha as
  variáveis e a fórmula para ver o resultado."; fórmula vazia, texto vazio.
  Código de variável vira texto, nunca HTML (U5).
- **DI27** Coleta (`_indicators_collect_form`, `M/controllers/indicators.php:628-679`):
  `clean()` (D47) em nome, unidade, meta, fórmula, categoria, descrição,
  `variables_legacy`, fonte, acreditação e `template_slug` (vazio → nulo);
  `type`, `goal_direction` (padrão `higher_better`) e `chart_type` (padrão
  `line`) crus; casas = `sanitize_int` limitado a 0..6 (vazio vale 0, campo
  ausente vale 2); responsável `sanitize_int` (0 → nulo); setor
  `sanitize_int` (0 → nulo) e só vale se ativo, da unidade e do escopo, senão
  nulo (PDI3, XI4).
- **DI28** Números da meta (`:656-663`): referência, meta e tolerância com a
  vírgula trocada por ponto e `is_numeric` — "1.000" vale 1 (DP-25, §5);
  meta não numérica fica só como texto (`goal_numeric` nulo); tolerância não
  numérica vale 0; referência não numérica, nula.
- **DI29** Variáveis (`:665-676`): `var_code[]`, `var_label[]`,
  `var_unit[]`; linha com código e rótulo vazios é ignorada.
- **DI30** Validação, nesta ordem e com estes textos (`:681-723`): "Nome do
  indicador é obrigatório."; "Periodicidade inválida." (só `daily`, `monthly`,
  `yearly`); "Direção da meta inválida."; "Tipo de gráfico inválido."; por
  variável, "Variável #N: código e rótulo são obrigatórios.", "Código '<c>'
  inválido (use letras, começando com letra).", "Código de variável
  duplicado: '<c>'." (comparação exata); fórmula não vazia sem variáveis,
  "Defina ao menos uma variável para usar a fórmula."; senão, "Fórmula
  inválida: <mensagem de DI57>". Os erros vêm juntos num aviso, um por linha.
- **DI31** Criar (`:252-277`, `M/models/indicator.php:161-190`): transação;
  `INSERT` com unidade, nome, periodicidade, unidade de medida, meta (texto),
  `variables` (legado), descrição, `created_by` e as 13 colunas da migração
  003, `created_at = updated_at = NOW()`; as variáveis com `display_order` =
  posição (0, 1, ...); auditoria `indicator_created`; aviso "Indicador criado
  com sucesso!" e vai à visualização.
- **DI32** Atualizar (`:279-318`, `M/models/indicator.php:192-262`): o
  indicador tem de existir no escopo (DI22); `UPDATE ... WHERE id AND
hospital_id` das mesmas colunas e `updated_at = NOW()`; variáveis
  sincronizadas pelo código: as que continuam têm rótulo, unidade e ordem
  atualizados; as novas entram; as que saíram são apagadas **com os valores
  delas em todos os lançamentos** (chave estrangeira em cascata, sem aviso —
  PDI5, XI6); auditoria `indicator_updated`; "Indicador atualizado com
  sucesso!".
- **DI33** Falha ao gravar (`:271-275,312-316,760-777`): "Erro ao criar
  indicador" / "Erro ao atualizar indicador" + ". Verifique os logs em
  logs/app_errors.log." — ou, para administrador ou com depuração ligada, o
  texto do banco ("Detalhe: ..."; "o schema do banco está desatualizado" para
  coluna ou tabela ausente) (XI15); o formulário volta preenchido.
- **DI34** Remover (`:320-334`, `M/models/indicator.php:264-269`):
  `indicators.delete`; remoção lógica (`deleted_at = NOW()`) por id e
  unidade, **sem conferir o escopo de setor** nem a existência (PDI1, XI1);
  auditoria `indicator_deleted`; "Indicador removido."; falha "Erro ao
  remover indicador.". Lançamentos, variáveis e planos ficam no banco.

### D. Visualização e análise (`indicators_view`)

- **DI35** Exige `indicators.view`; inexistente ou fora do escopo → "Indicador
  não encontrado." e volta à lista (`M/controllers/indicators.php:340-389`).
  Título da aba: o nome do indicador.
- **DI36** Carrega (`:354-369`): as variáveis (ordem de exibição, id); os
  **200** lançamentos mais recentes (data decrescente) com os valores das
  variáveis e o nome de quem lançou (`indicator_data_list`,
  `M/models/indicator.php:299-337`); a série **inteira** em ordem de data
  para a análise (`indicator_data_series`); a série inteira de cada variável
  (`indicator_variable_series`, `:379-399`).
- **DI37** Cabeçalho (`M/views/indicators/view.php:32-64`): "Lançar Dados"
  (`indicators.record`), "CSV" (`indicators.export`, só com lançamentos),
  "Editar" (`indicators.edit`), "Voltar"; linha com a periodicidade (Diário,
  Mensal, Anual ou o valor cru), a categoria e "Unidade: **x**". Não há
  botão para a importação (PDI10) nem para os planos.
- **DI38** Cartões, com algum lançamento (`:67-150`): "Último valor" (casas do
  indicador) com o selo "✓ Meta atingida" / "~ Na tolerância" / "✗ Fora da
  meta"; "Média (n=N)" e "σ <desvio>"; "Mín / Máx"; e "Dentro da meta" (%
  com 1 casa: verde a partir de 80, amarelo a partir de 50, vermelho abaixo)
  quando há meta numérica, senão "Tendência" (o módulo da variação % com 1
  casa, seta e cor pela direção). N, média, desvio, mínimo e máximo são da
  série inteira (DI36).
- **DI39** Período anterior (`:151-161`), com 2 ou mais lançamentos: aviso
  verde (variação ≥ 0) ou vermelho, "Período anterior: <anterior> →
  <atual> (+<variação> · +<%>%)", o % só quando o anterior não é zero.
- **DI40** Configuração (`:166-212`): Meta (formatada + unidade + " (±
  <tolerância com 2 casas>)" quando > 0 + o rótulo da direção) ou "—";
  Benchmark (quando há: valor + unidade + fonte); Acreditação (selos, partida
  por vírgula); Fórmula; Variáveis (código, rótulo, unidade); "Cadastrado
  por". Descrição com quebras de linha. "Remover Indicador"
  (`indicators.delete`, confirmação "Remover este indicador e TODOS os seus
  dados?").
- **DI41** "Evolução" (`:239-258,338-509`): sem lançamento, "Nenhum dado
  lançado ainda."; senão o gráfico dos **200 mais recentes** em ordem de
  data (rótulos dd/mm/aaaa): barras se o tipo é `bar`, senão linha (`area`
  preenchida); séries "Valor" (pontos fora de ±3σ em vermelho), "Meta"
  (tracejada), "Meta+tol" e "Meta-tol" (com tolerância > 0), "Benchmark",
  e, com 3 ou mais pontos, "Média", "LSC (3σ)" e "LIC (3σ)" (média e desvio
  amostral **dos pontos do gráfico**); dica "<série>: <valor com as casas>
  <unidade>"; eixo Y com a unidade, eixo X "Período". Com variáveis, a troca
  "Resultado" / "Por variável" (uma linha por variável, rótulo "<rótulo>
  (<código>)", cores da paleta na ordem) — que mistura os rótulos dos 200
  mais recentes com as séries inteiras das variáveis (PDI6, XI7).
- **DI42** "Distribuição" (`:260-265,469-485`), quando a série inteira tem 5
  ou mais lançamentos: histograma dos pontos do gráfico com
  `min(10, ceil(√n))` faixas de largura `(máx − mín) / faixas` (ou 1),
  rótulos "a–b" com as casas do indicador, eixo Y inteiro.
- **DI43** "Histórico" (`:267-333`): selo "N registros" (N ≤ 200); colunas
  Data, Valor (casas do indicador), um código de variável por coluna (valor
  com 2 casas ou "—"), Status ("✓", "~", "✗" pela situação do valor contra a
  meta; "—" sem meta numérica), "Por" (quem lançou ou "—") e, com
  `indicators.record`, "Editar" (lançamento com `data_id`) e "Remover"
  (confirmação "Remover este lançamento?"). Vazio: "Nenhum dado lançado.".

### E. Análise estatística (`M/includes/analysis.php`)

- **DI44** `stats_describe` (`:12-45`): sobre os valores como `float`; vazio
  → contagem 0, soma 0 e o resto nulo; senão contagem, média, mediana (média
  dos dois do meio com n par, sobre a cópia ordenada), mínimo, máximo, soma,
  desvio padrão **amostral** (0 com um valor), primeiro e último.
- **DI45** `stats_trend` (`:51-77`): menos de 2 valores → estável, inclinação
  0, variação 0; senão a regressão linear com x = posição (0..n−1):
  inclinação = Σ(x−x̄)(y−ȳ) / Σ(x−x̄)² (0 se o denominador é 0); variação %
  = (último − primeiro) / |primeiro| × 100 (0 se o primeiro é 0); estável se
  |inclinação| < 1% de |média|, senão `up` ou `down` pelo sinal.
- **DI46** `stats_goal_status` (`:83-104`): meta nula ou "" → nulo;
  `higher_better`: ≥ meta "met", ≥ meta − tol (tol > 0) "tolerance", senão
  "missed"; `lower_better`: o espelho; `target`: |v − meta| ≤ tol "met", ≤ 2
  tol "tolerance", senão "missed" (com tol 0, só o valor exato fica na meta);
  outra direção → nulo.
- **DI47** `stats_goal_attainment` (`:109-117`): % dos valores "met" ou
  "tolerance" (nulo sem valores ou sem meta).
- **DI48** `stats_period_comparison` (`:126-143`): com 2 ou mais pontos,
  atual = último, anterior = penúltimo, variação e % (nulo com anterior 0);
  ignora a periodicidade.
- **DI49** `analysis_full` (`:150-172`): os quatro acima, mais a situação do
  último valor e o % na meta só quando a meta não é nula nem "".
- **DI50** A situação de um valor usa sempre `goal_numeric`, a direção e
  `(float) goal_tolerance` do indicador (lista, visualização, histórico,
  prévia do lançamento, Dashboard).

### F. Motor de fórmulas (`M/includes/formula.php`, `assets/documentos/formula.js`)

- **DI51** Tokenização (`formula.php:105-189`): texto aparado pelo `trim` do
  PHP; vírgula **entre dígitos** vira ponto (decimal); espaços ASCII
  ignorados; número = dígitos e pontos (mais de um ponto → "Número inválido
  na fórmula: '<como foi escrito>' (não use separador de milhar)."); nome =
  letra ASCII ou `_` seguidos de letras, dígitos e `_`; letra acentuada
  colada ao nome → "Caractere inválido na fórmula: '<letra>' (nomes de
  variáveis só com letras sem acento, números e _)."; funções `abs`, `round`,
  `sqrt` (1 argumento), `min`, `max` (2); nome que não é função nem variável
  → "Variável '<nome>' não definida."; operadores `+ - * / ^ ( ) ,`; fora do
  ASCII, o caractere inteiro na mensagem; espaço especial ou invisível →
  "Caractere inválido na fórmula: '<c>' (U+XXXX, espaço especial ou
  caractere invisível — apague e digite de novo)."; o resto → "Caractere
  inválido na fórmula: '<c>'".
- **DI52** Valor de variável convertido com o `(float)` do PHP (texto "1,5"
  vale 1, "abc" e "" valem 0 — F4, mantido; os chamadores só passam
  números).
- **DI53** Ordem (`:191-288`): shunting-yard com `^` associativo à direita;
  menos unário como (0 − x) com precedência entre `*`/`/` e `^` (F1: `2 ^ -2
  - 3`= 0,75;`-2 ^ 2`= −4);`+` unário ignorado; "Use parênteses depois de
    <f>: <f>(...)." (F3); "Falta um operador entre dois valores." e
    "Argumentos demais para <f>()." (F11); "Vírgula fora de função.";
    "Parênteses desbalanceados.".
- **DI54** Avaliação (`:295-365`): "Expressão inválida." (pilha errada);
  "Divisão por zero."; "Raiz quadrada de número negativo."; "Argumentos
  insuficientes para <f>()."; `round` = `round(round(x, 9))` com meio para
  longe do zero (o mesmo no PHP 8.3 e 8.4); `min`/`max` devolvem o primeiro
  no empate; zero elevado a negativo dá ±INF sem chamar `pow`; "Resultado
  inválido: a conta não dá um número finito." conferido em cada número de
  entrada, a cada passo e no fim (F5).
- **DI55** `formula_extract_variables` (`:59-70`): nomes distintos na ordem
  de aparição, menos as funções.
- **DI56** `formula_evaluate` = tokenizar + ordenar + avaliar com conferência
  de valores (`:23-27`); devolve `float`.
- **DI57** `formula_validate` (`:33-53,80-99`): vazio (depois do `trim`) →
  nulo; antes de tudo, número com separador de milhar ("O número '1.000'
  parece ter separador de milhar; escreva sem separador (ex.: 1000).") e
  vírgula entre dígitos dentro de função ("Vírgula entre números dentro de
  função é ambígua: use ponto para decimais (1.5) e vírgula seguida de
  espaço para separar argumentos (max(a, 5)). round() aceita um argumento
  só.") (F6); depois a estrutura com todas as variáveis valendo 1, **sem**
  conferir divisão por zero, raiz negativa nem finitude (F8); devolve a
  mensagem do primeiro erro.
- **DI58** O golden `tests/caracterizacao/golden/formula.json` (197 casos) com
  as saídas de `excecoes.json` para os 35 ids de F1–F11 é a especificação
  executável; a classe `InvalidArgumentException` equivale a "recusou com
  esta mensagem" (README da caracterização, item 4).
- **DI59** O mesmo avaliador roda no navegador (prévia e testador): `round` do
  PHP 8.4, `trim` do PHP, leitura de números de DI61 (`formula.js:1-288`).

### G. Lançamentos

- **DI60** Formulário (`indicators_data`, `M/controllers/indicators.php:395-432`;
  `M/views/indicators/data_form.php`): `indicators.record`; indicador no
  escopo (senão "Indicador não encontrado."); título "Lançar Dados — <nome>";
  com `data_id` de um lançamento não removido do indicador, vem preenchido
  (data, valores, observações); outro `data_id` abre em branco. Data padrão:
  a do lançamento ou hoje (fuso de São Paulo); ajuda "Se já existir
  lançamento nesta data, os valores serão substituídos."; uma caixa por
  variável (rótulo, código, unidade; valor gravado com 4 casas e vírgula, sem
  zeros à direita) ou, sem variáveis, "Valor do indicador" (o valor gravado,
  cru) com a unidade; "Observações"; "Resultado calculado" (prévia com as
  casas do indicador e a unidade ou "unidade"; "—" sem valor; o aviso de
  milhar "Sem ponto de milhar: 1250 (ou 1,25 se for decimal; 1.250,5 também
  vale)." ou "Erro na fórmula: <mensagem>"); com meta numérica, "Meta:
  <meta> <unidade> (± <tol>)" e o selo "Aguardando valor" / "✓ Meta
  atingida" / "~ Na tolerância" / "✗ Fora da meta"; a fórmula; "Salvar
  lançamento". O formulário **não** envia o `data_id`: a gravação é pela
  data (DI63).
- **DI61** Leitura de número (`_indicators_parse_decimal`, `:735-749`, F7):
  aparado; "1.250,5" (milhar e vírgula) → 1250,5; "1.250" ou "6.000" (ponto
  de milhar ambíguo, sem vírgula) → recusado como ambíguo; vírgula vira
  ponto; vazio ou não numérico (`is_numeric`) → nulo; não finito → nulo.
- **DI62** Gravar (`indicators_store_data`, `:434-520`): `indicators.record`;
  indicador no escopo; erros juntos, nesta ordem: "Data de referência
  inválida." (vazia ou recusada pelo `strtotime` — XI8); por variável, "Valor
  com ponto de milhar para: <rótulo> (<texto>). Escreva sem o ponto de
  milhar (ex.: 1250) ou, se for decimal, com vírgula (ex.: 1,25); 1.250,5
  também vale." ou "Valor numérico obrigatório para: <rótulo>."; o valor:
  com fórmula **e** variáveis, `formula_evaluate` só se todas as variáveis
  forem válidas ("Erro na fórmula: <mensagem>"); sem variáveis, o valor
  direto ("Valor com ponto de milhar (<texto>). <dica>" ou "Valor numérico é
  obrigatório."); com variáveis e sem fórmula, a soma. Com erro, volta ao
  formulário (o PHP perde o que foi digitado — XI16).
- **DI63** Upsert (`M/models/indicator.php:406-454`): transação; procura o
  lançamento **não removido** do indicador naquela data: existe → `UPDATE`
  de valor, observações e quem lançou e apaga os valores das variáveis;
  senão `INSERT` (com `created_at = NOW()`); depois insere um valor por
  variável do indicador (código desconhecido é ignorado). A chave única
  (indicador, data) inclui os removidos: lançar de novo uma data removida
  falha (PDI2, §5).
- **DI64** Formato gravado: o valor e os valores das variáveis vão ao banco
  como o texto do `float` do PHP (`precision` 14: 1/3 → "0.33333333333333",
  1e15 → "1.0E+15") e o MariaDB arredonda para 4 casas (`value`
  DECIMAL(15,4)) e 6 casas (`doc_indicator_data_values.value` DECIMAL(18,6));
  valor fora da coluna (|v| ≥ 10¹¹) falha no modo estrito.
- **DI65** Sucesso: auditoria `indicator_data_saved` e "Dados lançados com
  sucesso!"; falha do banco: "Erro ao salvar dados."; nos dois casos, vai à
  visualização (`:508-519`).
- **DI66** Remover (`indicators_delete_data`, `:522-542`): `indicators.record`;
  o indicador no escopo; `UPDATE ... SET deleted_at = NOW() WHERE id AND
indicator_id` (sem conferir se existe ou se já foi removido); auditoria
  `indicator_data_deleted`; "Lançamento removido."; indicador fora do escopo
  ou falha: "Erro ao remover lançamento."; volta à visualização.

### H. Exportação e série em JSON

- **DI67** `indicators/export` (`:548-604`): `indicators.export`; indicador
  inexistente ou fora do escopo → JSON 404 `{"error":"Indicador não
encontrado"}` (também com `format=csv`); falha de leitura → 500
  `{"error":"Erro interno"}`.
- **DI68** CSV (`format=csv`): os **10 000** lançamentos mais recentes em
  ordem de data **decrescente**; cabeçalho "Data", "Valor Calculado", um por
  variável ("<rótulo> (<unidade>)" ou só o rótulo) e "Observações"; linhas
  com a data dd/mm/aaaa, o valor com as casas do indicador (vírgula decimal,
  ponto de milhar), cada variável com 4 casas ou vazio, as observações cruas;
  `fputcsv` com `;`, BOM UTF-8, `Content-Disposition: attachment;
filename="indicador_<id>_<AAAAMMDD_HHMMSS>.csv"`; auditoria
  `indicator_exported_csv` (`M/includes/helpers.php:260-277`).
- **DI69** JSON (qualquer outro `format`, padrão `json`): o indicador (todas as
  colunas, mais os nomes de quem cadastrou, do setor e do responsável), as
  variáveis, os mesmos 10 000 lançamentos (com os valores das variáveis por
  código e o nome de quem lançou) e a análise da série inteira (DI49). Não
  audita. Nenhuma tela leva a ele.
- **DI70** `api/indicator-data` (`M/controllers/api.php:21-39`): sem login →
  401 `{"error":"Não autenticado"}`; sem `indicators.view` → 403
  `{"error":"Sem permissão"}`; senão `{indicator, data}` com a série inteira
  (id, data, valor, observações); indicador inexistente → `indicator: null`
  e `data: []`. Nenhuma tela o chama.

### I. Importação CSV (`indicators_import`, `_import_csv`)

- **DI71** Tela (`M/controllers/indicators.php:938-968`,
  `M/views/indicators/import.php`): `indicators.import`; indicador no escopo
  (senão "Indicador não encontrado."); título "Importar Dados — <nome>";
  "Arquivo CSV" (`.csv,.txt`), "Separador: ponto-e-vírgula (;). Encoding:
  UTF-8.", "Importar"; quadro "Formato esperado": `data` (obrigatória,
  "dd/mm/aaaa ou aaaa-mm-dd"), cada variável (código e rótulo) ou `valor`,
  `observacoes` (não obrigatória), a linha sobre números sem ponto de milhar
  e um exemplo com o cabeçalho e uma linha. Nenhuma tela tem link para ela
  (PDI10).
- **DI72** Arquivo (`:1020-1050`): sem arquivo ou com erro de envio →
  "Selecione um arquivo CSV."; não abre → "Erro ao abrir arquivo."; sem
  cabeçalho → "Arquivo vazio ou formato inválido."; cabeçalho lido com `;`,
  aspas `"` e escape `\`, cada nome aparado e em minúsculas (`mb_strtolower`);
  coluna da data `data`, `date` ou `data_referencia` (senão "Coluna "data"
  não encontrada no cabeçalho."); cada variável pela coluna com o código, ou
  com o rótulo, em minúsculas; `valor`/`value`; `observacoes`/`observations`.
  O BOM não é tirado (o CSV que o próprio sistema exporta não volta — PDI11,
  XI13) e texto em Latin-1 não casa os rótulos acentuados (XI13).
- **DI73** Por linha (`:1052-1101`), contando a linha do cabeçalho como 1:
  data `dd/mm/aaaa` vira `aaaa-mm-dd`; data vazia ou recusada pelo
  `strtotime` → "Linha N: data inválida."; variável não numérica → "Linha N:
  valor inválido para '<código>'." ou "Linha N: valor com ponto de milhar
  para '<código>' (<texto>). <dica>" (a linha toda é pulada); o valor: com
  fórmula e **algum** valor de variável, a fórmula ("Linha N: erro na
  fórmula (<mensagem>)"); senão, com a coluna `valor`, o número dela
  (ambíguo → "Linha N: valor com ponto de milhar (<texto>). <dica>"); senão
  a soma das variáveis — **zero** quando o CSV não tem coluna de variável nem
  de valor (PDI12); sem valor → "Linha N: valor não calculado."; observações
  aparadas; upsert de DI63 linha a linha, cada uma na sua transação; falha
  do banco → "Linha N: " + os 100 primeiros caracteres da mensagem do banco
  (XI15).
- **DI74** Resultado (`:1104-1111`, `import.php:11-32`): auditoria
  `indicator_imported`; aviso verde (sem erros) ou amarelo "**I**
  lançamentos importados de **T** linhas." (T = linhas depois do cabeçalho,
  inclusive as em branco) e "**E** erros:" com os 10 primeiros e "... e
  mais N erros"; erro de arquivo em vermelho. Sem teto de linhas, de tamanho
  ou de tempo além dos do PHP-FPM (XI13).

### J. Modelos de indicador

- **DI75** Catálogo fixo (`M/includes/indicator_templates.php:9-480`): 34
  modelos em 10 categorias (Gestão, Mortalidade, Controle de Infecção,
  Segurança do Paciente, Centro Cirúrgico, Obstetrícia, Pronto-Socorro,
  Satisfação, Farmácia, Financeiro), cada um com slug, nome, categoria,
  periodicidade, unidade, descrição, fórmula, variáveis (código, rótulo,
  unidade), meta, direção, tolerância, referência, fonte, acreditação, tipo
  de gráfico e casas; categorias na ordem da primeira aparição
  (`indicator_template_categories`, `:472-476`).
- **DI76** Galeria (`indicators_templates`, `M/controllers/indicators.php:174-201`,
  `M/views/indicators/templates.php`): `indicators.create`; título
  "Templates de Indicadores"; "Criar em branco", "Voltar"; o texto de
  apresentação; filtros "Categoria" (igualdade) e "Buscar" (`clean`;
  contém, sem diferenciar maiúsculas, no nome ou na descrição; placeholder
  "Nome ou descrição..."), "Filtrar"; grupos por categoria em `ksort`, com
  ícone e quantidade; cartão com nome, descrição cortada em **120 bytes**
  (PDI9, XI10), "Meta: <meta ou —> <unidade>", "Bench: <referência>" (só não
  vazia), a acreditação, "Fórmula:", "Variáveis:" (códigos) e "Usar este
  template" (DI21). Vazio: "Nenhum template encontrado para os filtros
  selecionados.".
- **DI77** As fórmulas dos 34 modelos passam em `formula_validate` com as
  variáveis do próprio modelo.

### K. Planos de ação (PDCA)

- **DI78** Lista (`indicators_actions`, `:783-809`): `actions.view`; com
  `indicator_id` de um indicador do escopo, só os planos dele; indicador
  inexistente ou fora do escopo → todos; planos não removidos de indicadores
  não removidos da unidade, com o filtro de setor **e foco** sobre o
  indicador (`_action_list`, `:972-984`); ordem pela situação (pendente, em
  andamento, concluída, cancelada) e pelo prazo crescente (nulos primeiro).
  A lista de indicadores do escopo e do foco (até 500, DI9) alimenta os
  seletores.
- **DI79** Tela (`M/views/indicators/actions.php`): título "Planos de Ação";
  "Nova Ação" (`actions.create`, com o indicador ou algum indicador
  disponível); "Voltar ao indicador" ou "Voltar"; "Indicador: <nome>" no
  filtro; cartões Pendentes, Em andamento, Concluídas e Atrasadas (prazo
  passado e não concluída nem cancelada); vazio "Nenhuma ação registrada.";
  colunas Ação (título e os **80 primeiros bytes** da descrição — PDI9),
  Indicador (só sem filtro; link), Tipo (Corretiva, Preventiva, Melhoria),
  Responsável ("—"), Prazo (dd/mm/aaaa ou "—", e "ATRASADA"), Status
  (Pendente, Em andamento, Concluída, Cancelada) e ações; linha atrasada em
  destaque.
- **DI80** Atrasada na lista = `strtotime(prazo) < time()`: a ação vence às
  00:00 do próprio prazo (PDI7; o Dashboard usa `prazo < CURDATE()`, DI91).
- **DI81** Ações da linha (`actions.php:112-142`), com `actions.edit`:
  "Vincular a outro indicador" (havendo indicadores); "Iniciar" (pendente →
  em andamento); "Concluir" (em andamento → concluída). Não há cancelar,
  editar nem excluir.
- **DI82** Nova ação (`actions.php:152-243`): com o indicador da tela, o campo
  desabilitado e o texto "Para vincular a ação a outro indicador, abra todos
  os planos de ação."; sem indicador e sem nenhum disponível, "Nenhum
  indicador disponível nos seus setores. Cadastre um indicador antes de criar
  o plano de ação." e "Registrar" desabilitado; senão o seletor
  "Indicador" agrupado por setor ("Sem setor"), em `ksort`, com "—
  Selecione o indicador —" e a ajuda "O plano de ação sempre pertence a um
  indicador — é dele que sai a meta que a ação persegue."; "Título da ação"
  (obrigatório, "O que será feito?"), "Tipo" (Corretiva, Preventiva,
  Melhoria), "Prazo" (data), "Responsável" (texto livre, "Quem vai
  executar?"), "Causa raiz" ("Por que o indicador saiu da meta?"),
  "Descrição da ação"; "Cancelar", "Registrar".
- **DI83** Gravar (`indicators_action_store`, `:811-848`, `_action_create`
  `:986-1000`): `actions.create`; título vazio → "Título da ação é
  obrigatório." (volta à lista do indicador); sem indicador → "Selecione o
  indicador ao qual o plano de ação pertence."; indicador fora do escopo ou
  inexistente → "Indicador não encontrado nos seus setores." (volta a todos);
  `INSERT` de indicador, título, descrição, responsável, prazo (vazio →
  nulo), `pending`, `created_by`, tipo e causa raiz (tipo fora da lista ou
  prazo que o MariaDB recusa → falha); auditoria `action_created`; "Ação
  registrada com sucesso."; falha "Erro ao registrar ação.".
- **DI84** Situação (`indicators_action_update_status`, `:850-889`,
  `_action_set_status` `:1002-1016`): `actions.edit`; a ação tem de ser de
  indicador da unidade, no escopo **e no foco** (senão "Ação não
  encontrada."); `new_status` em pendente, em andamento, concluída ou
  cancelada (senão "Status inválido."), de qualquer situação para qualquer
  outra; `updated_at = NOW()`; concluída grava `completed_at = NOW()` e, se
  vier `verification` não vazio, a verificação e `verified_at` (nenhuma
  tela envia); auditoria `action_status_changed`; "Status atualizado."; falha
  "Erro ao atualizar status."; volta à lista do indicador da ação.
- **DI85** Vínculo (`indicators_action_relink`, `:896-932`): `actions.edit`;
  a ação no escopo e no foco (senão "Ação não encontrada."); o indicador de
  destino no escopo (senão "Selecione um indicador válido dos seus
  setores."); `UPDATE` do indicador e de `updated_at`; auditoria
  `action_relinked`; aviso "Plano de ação vinculado a "<nome>"." **como
  texto** (U5); falha "Erro ao vincular o indicador."; volta a todos os
  planos. Modal "Vincular indicador" com "Ação: <título>" (texto) e o
  seletor agrupado por setor já no indicador atual.

### L. Dashboard e Conformidade (`dashboard_index`)

- **DI86** Exige `dashboard.view`; setor em foco da sessão
  (`M/controllers/dashboard.php:8-118`). Erro em alguma consulta zera o que
  faltou e a tela abre assim mesmo.
- **DI87** Contagens dos documentos **controlados** não removidos da unidade,
  com o filtro de setor e foco (`document_stats`,
  `M/models/document.php:369-396`): total; vencidos (validade < hoje);
  vencendo (validade entre hoje e hoje + **30** dias — `NOTIFY_DAYS_BEFORE`,
  não o campo do documento, §5); válidos (validade > hoje + 30); rascunhos;
  aguardando revisão; revisão vencida (`next_review_date ≤ hoje`); e os não
  controlados.
- **DI88** Listas (`:398-429`): os 10 vencendo (validade crescente), os 10
  vencidos (validade decrescente) e os 20 com revisão periódica pendente
  (`next_review_date` crescente), com id, título, categoria e a data.
- **DI89** Indicadores: total no escopo e foco (`indicator_count`, sem o teto
  de 500); e, sobre os até 500 da lista (DI9), na meta, tolerância, fora da
  meta e sem dados pelo último lançamento, e a lista dos fora da meta (nome,
  categoria, último, meta, unidade, casas) (`dashboard.php:41,49-75`).
- **DI90** Notificações: as não lidas e as 5 mais recentes do módulo da
  pessoa (D117; `M/models/notification.php:38-51`).
- **DI91** Planos abertos (pendente ou em andamento) e atrasados (abertos com
  prazo < hoje) de indicadores da unidade, no escopo e foco
  (`dashboard.php:77-88`).
- **DI92** Percentuais (`:93-96`): docs em dia = válidos × 100 / total (1
  casa; 0 sem documentos — os sem validade contam no total e não nos
  válidos); indicadores na meta = (na meta + tolerância) × 100 / (na meta +
  tolerância + fora) (1 casa; 0 sem nenhum com dados).
- **DI93** Tela (`M/views/dashboard/index.php`): "Dashboard", "Conformidade"
  (âncora), data e hora de agora; "Bem-vindo, <nome>." e o setor em foco ou
  "Todos os setores"; cartões Controlados, Não controlados, Vencidos,
  Vencendo (links às listas da parte 1 com o filtro), Indicadores e "Ações
  abertas" (+ " (N atrasadas)"), estes dois **sem link** para quem não tem
  `indicators.view` / `actions.view` (DP-30); "Documentos vencidos" (lista,
  "Nenhum documento vencido") e "Documentos vencendo (próximos 30 dias)"
  (lista com "Vence hoje" / "Vence em N dias", "Nenhum documento próximo do
  vencimento"); "Notificações recentes" (+ "N não lidas"; título, data e
  hora, mensagem; não lida em destaque; "Ver todas"; "Nenhuma notificação
  recente").
- **DI94** Conformidade (`:225-421`): "Conformidade — documentos controlados
  e indicadores · <setor>", "Documentos não controlados não entram no
  cálculo."; cartões "Docs em dia" e "Indicadores na meta" (cor por faixa:
  80/50), "Docs vencidos", "Revisões pendentes"; quadro "Documentos
  controlados" (Válidos, Vencendo, Vencidos e, havendo, Rascunhos e
  Aguardando revisão); quadro "Indicadores" (Na meta, Tolerância, Fora da
  meta, Sem dados e, havendo planos, "N plano(s) de ação em aberto · N
  atrasado(s)", link com `actions.view`); "Indicadores fora da meta (último
  lançamento)" (nome — link com `indicators.view` —, categoria ou "Sem
  categoria", último em vermelho com a unidade, meta, e "Planos de ação" com
  `actions.view`); "Documentos com revisão periódica pendente" (título,
  categoria, revisão prevista, "N dias" de atraso).
- **DI95** `reports` redireciona para `dashboard#conformidade`, com
  `dashboard.view` (`M/controllers/reports.php:8-11`).

### M. Rotina de vencimento (`cron/check_expiring.php`)

- **DI96** Disparo: o `cron.php` da raiz, **de hora em hora**, com a trava por
  módulo e o isolamento num subprocesso (`cron.php:37-57,166-220`,
  `M/module.php:172-174`); sem `CRON_AUTORIZADO`, 404 (`check_expiring.php:25-28`).
- **DI97** Vencendo (`:57-63`): documentos controlados não removidos de
  **todas as unidades**, em qualquer situação e de qualquer setor, com
  validade entre hoje e hoje + `notify_days_before` **do documento**
  (`CURDATE()` no fuso -03:00 da conexão).
- **DI98** Gestores (`:67`, `M/models/user.php:42-53`,
  `core/src/Perms.php:283-318`): usuários ativos que são administradores
  globais ou têm `documentos`/`documents.approve` concedida a eles ou a um
  grupo deles (`allowed = 1`), menos quem a perde no `Perms::can` (negação
  individual); com id, nome e e-mail, por nome. **De todas as unidades e
  setores** — inclusive de setores que eles não veem (§10, item 24 do plano;
  §5).
- **DI99** Para cada documento vencendo e cada gestor (`:69-120`): dias = (validade
  − hoje) / 86 400 (inteiro); pula se já existe notificação dele, do
  módulo, tipo `document_expiring`, com `[doc_id=N]` na mensagem e criada
  nas últimas 24 h (`created_at > NOW() - INTERVAL 1 DAY`; o padrão fecha o
  colchete: o 1 não casa o 10); senão grava a notificação (DI100) e, com
  e-mail válido, envia o e-mail (DI101).
- **DI100** Notificação de vencendo: título "Documento vence HOJE: <título>"
  (dias = 0) ou "Documento vence em <dias> dias: <título>"; mensagem `O
documento "<título>" (categoria: <categoria>) vence em <dd/mm/aaaa>.
[doc_id=<id>]` (categoria nula sai vazia); tipo `document_expiring`; link
  **relativo no formato antigo** `index.php?m=documentos&url=documents%2Fview&id=<id>`
  (`:52-54,85-95`).
- **DI101** E-mail de vencendo (`:98-118`, `M/includes/mailer.php:74-123`):
  assunto "[Gestão Documental] " + o título da notificação; corpo
  `mail_template('Documento vencendo', ...)` — documento HTML completo com o
  cabeçalho "Gestão Documental", "Olá <nome>,", "O documento **<título>**
  vence **HOJE**." ou "vencerá em **N dia(s)**.", "Data de validade:",
  "Categoria:", o botão "Ver documento" para
  `BASE_URL/index.php?m=documentos&url=documents%2Fview&id=<id>` e o rodapé
  "Este é um e-mail automático. Por favor, não responda." / "© <ano> Gestão
  Documental"; textos escapados. Como o corpo já traz `<html`, a casca do
  núcleo não é aplicada (`core/src/Mailer.php:76-80`). Envio **síncrono**
  pelo `Core\Mailer::send` (um por destinatário).
- **DI102** Vencidos, **só às segundas** (`date('N') === 1`, fuso de São Paulo)
  (`:122-169`): controlados não removidos com validade < hoje, de todas as
  unidades; para cada um e cada gestor, pula se há notificação
  `document_expired` com `[doc_id=N]` nos últimos **7 dias**; título
  "VENCIDO: <título>"; mensagem `O documento "<título>" está vencido há
<dias> dias (venceu em <dd/mm/aaaa>). [doc_id=<id>]`; mesmo link; e-mail
  `mail_template('Documento vencido', ...)` com "está vencido há **N
  dia(s)**." e o botão.
- **DI103** Saída (`:43,65,130,173-175`): "[AAAA-MM-DD HH:MM:SS] Iniciando
  verificação...", "Documentos vencendo: N", "Documentos vencidos: N" (às
  segundas), "Notificações criadas: N", "E-mails enviados: N" (os aceitos
  pelo SMTP), "[...] Verificação concluída."; só contagens, nenhum título ou
  nome. Erro: "ERRO: <mensagem>" na saída e em
  `M/logs/cron_error.log`, e a exceção sobe ao `cron.php`, que segue com os
  outros módulos e sai com 0 (`:177-186`; PDN10 do núcleo).
- **DI104** Uma falha no meio (por exemplo, o título da notificação passar de
  190 caracteres: documento com título acima de ~162) **interrompe a rotina
  inteira**: os documentos seguintes ficam sem aviso nem e-mail, a cada hora,
  até alguém encurtar o título (PDI4, reproduzido; XI11). Corrigido no PHP
  pela U6 (23/12/2026): o `check_expiring` corta o título pela mesma régua do
  app e segue; desde a junção com o branch principal (24/12/2026) o XI11 é
  paridade no diferencial.

### N. Auditoria (D123)

- **DI105** Mesmo formato da parte 1 (`audit_log`, módulo `documentos`,
  `entity` e `entity_id` nulos, `details` em texto `chave=valor`):

  | Ação                     | `details`                                   | Origem (`M/controllers/indicators.php`) |
  | ------------------------ | ------------------------------------------- | --------------------------------------- |
  | `indicator_created`      | `id=N, name=<nome>`                         | `:268`                                  |
  | `indicator_updated`      | `id=N`                                      | `:309`                                  |
  | `indicator_deleted`      | `id=N`                                      | `:327`                                  |
  | `indicator_data_saved`   | `indicator=N, data=D, value=<float do PHP>` | `:513`                                  |
  | `indicator_data_deleted` | `indicator=N, data=D`                       | `:535`                                  |
  | `indicator_exported_csv` | `id=N`                                      | `:581`                                  |
  | `indicator_imported`     | `indicator=N, imported=I, errors=E`         | `:1104`                                 |
  | `action_created`         | `indicator=N`                               | `:841`                                  |
  | `action_status_changed`  | `action=A, status=<situação>`               | `:882`                                  |
  | `action_relinked`        | `action=A, indicator=N`                     | `:925`                                  |

  O valor de `indicator_data_saved` é o `float` interpolado pelo PHP (25.0 →
  "25"; 1/3 → "0.33333333333333"). A exportação JSON, as leituras e a rotina
  não auditam.

### O. Formatos e detalhes do PHP

- **DI106** `format_number` = `number_format(float, casas, ',', '.')` (com o
  arredondamento do PHP 8.4); `format_date` dd/mm/aaaa, vazio "—"
  (`M/includes/helpers.php:205-226`); `days_until`/`expiry_label` da parte
  1 (D124).
- **DI107** Os valores DECIMAL chegam como texto ("95.0000") e são
  convertidos com `(float)` onde o PHP converte; `goal_numeric` é testado
  contra `null` (DI50).
- **DI108** `ksort` (DI12, DI16, DI76, DI82): o `SORT_REGULAR` do PHP 8 —
  dois textos numéricos comparados como número, senão comparação de bytes.
- **DI109** Hora de "agora" (Dashboard, data padrão do lançamento, nome do
  CSV, dia da semana da rotina) no fuso de São Paulo; datas do banco em
  -03:00 (D124).

### P. Endereços antigos (para o tradutor)

- **DI110** Padrões de `index.php?m=documentos&url=...` desta parte (lidos como
  o roteador os lê, `M/index.php:36-45`: página/ação/parâmetro, hífen →
  sublinhado; o id do parâmetro do caminho ou de `id`):

  | Antigo (`url=`)                                                                                                                                                                           | Destino no app                                                                             |
  | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
  | (vazio), `dashboard`, `dashboard/index`                                                                                                                                                   | `/documentos`                                                                              |
  | `reports`, `reports/index`                                                                                                                                                                | `/documentos` (seção Conformidade, `#conformidade`)                                        |
  | `indicators`, `indicators/index`, `indicators/dashboard`                                                                                                                                  | `/documentos/indicadores?periodicidade=&busca=&categoria=&acreditacao=&responsavel=&meta=` |
  | `indicators/templates&category=&search=`                                                                                                                                                  | `/documentos/indicadores/modelos?categoria=&busca=`                                        |
  | `indicators/create&template=`                                                                                                                                                             | `/documentos/indicadores/novo?modelo=`                                                     |
  | `indicators/view[/id]&id=`                                                                                                                                                                | `/documentos/indicadores/:id`                                                              |
  | `indicators/edit[/id]&id=`                                                                                                                                                                | `/documentos/indicadores/:id/editar`                                                       |
  | `indicators/data[/id]&id=&data_id=`                                                                                                                                                       | `/documentos/indicadores/:id/lancamento?lancamento=`                                       |
  | `indicators/import&id=`                                                                                                                                                                   | `/documentos/indicadores/:id/importar`                                                     |
  | `indicators/export[/id]&id=&format=`                                                                                                                                                      | `/api/documentos/indicadores/:id/exportar?formato=`                                        |
  | `indicators/actions&indicator_id=`                                                                                                                                                        | `/documentos/planos-de-acao?indicador=`                                                    |
  | `api/indicator_data&id=`                                                                                                                                                                  | `/api/documentos/indicadores/:id/serie`                                                    |
  | `profile`, `profile/index`, `profile/change_password`                                                                                                                                     | as telas do núcleo de perfil e segurança quando existirem (etapa 3); até lá, `/documentos` |
  | ações de gravação (`store`, `update`, `delete`, `store_data`, `delete_data`, `action_store`, `action_update_status`, `action_relink`, `dashboard/switch_sector`, `profile/switch_sector`) | nenhum (`null`: "este endereço mudou")                                                     |

  O link gravado pela rotina (`documents/view&id=N`, DI100) já é traduzido pelo
  mapa da parte 1. As notificações gravadas pelo PHP e pelo app têm o mesmo
  formato.

---

## 3. Superfície nova

### 3.1 API autenticada — `{BASE_PATH}/api/documentos/...`

Mesmo contexto da parte 1 (sessão → troca de senha → módulo ativo → 401 →
CSRF → permissão antes do corpo; `config.modulo = 'documentos'`; setor em
foco revalidado a cada pedido, D15). Contratos em `@unificar/shared`, no
namespace `Documentos` (§9). Corpos em JSON, menos a importação (multipart).

| Método | Caminho                                      | `config.perm`       | Contrato                                                     | PHP                                  |
| ------ | -------------------------------------------- | ------------------- | ------------------------------------------------------------ | ------------------------------------ |
| GET    | `/painel`                                    | `dashboard.view`    | → `PainelResposta`                                           | `dashboard`                          |
| GET    | `/indicadores`                               | `indicators.view`   | `FiltroIndicadores` → `ListaIndicadoresResposta`             | `indicators`, `indicators/dashboard` |
| GET    | `/indicadores/modelos`                       | `indicators.create` | `FiltroModelos` → `ListaModelosResposta`                     | `indicators/templates`               |
| GET    | `/indicadores/formulario`                    | `indicators.create` | `ConsultaFormularioIndicador` → `DadosFormularioIndicador`   | `indicators/create[&template]`       |
| GET    | `/indicadores/:id/formulario`                | `indicators.edit`   | `ParamId` → `DadosFormularioIndicador`                       | `indicators/edit`                    |
| POST   | `/indicadores`                               | `indicators.create` | `CamposIndicador` → `GravacaoIndicadorResposta`              | `indicators/store`                   |
| PUT    | `/indicadores/:id`                           | `indicators.edit`   | `CamposIndicador` → `GravacaoIndicadorResposta`              | `indicators/update`                  |
| DELETE | `/indicadores/:id`                           | `indicators.delete` | `ParamId` → `MensagemResposta`                               | `indicators/delete`                  |
| GET    | `/indicadores/:id`                           | `indicators.view`   | `ParamId` → `DetalheIndicador`                               | `indicators/view`                    |
| GET    | `/indicadores/:id/serie`                     | `indicators.view`   | `ParamId` → `SerieIndicadorResposta`                         | `api/indicator-data`                 |
| GET    | `/indicadores/:id/lancamento`                | `indicators.record` | `ConsultaFormularioLancamento` → `DadosFormularioLancamento` | `indicators/data[&data_id]`          |
| POST   | `/indicadores/:id/lancamentos`               | `indicators.record` | `CamposLancamento` → `GravacaoLancamentoResposta`            | `indicators/store_data`              |
| DELETE | `/indicadores/:id/lancamentos/:lancamentoId` | `indicators.record` | `ParamLancamento` → `MensagemResposta`                       | `indicators/delete_data`             |
| GET    | `/indicadores/:id/exportar?formato=csv`      | `indicators.export` | → `text/csv` (DI68)                                          | `indicators/export&format=csv`       |
| GET    | `/indicadores/:id/exportar?formato=json`     | `indicators.export` | → `ExportacaoIndicadorJson`                                  | `indicators/export`                  |
| GET    | `/indicadores/:id/importacao`                | `indicators.import` | `ParamId` → `DadosImportacao`                                | `indicators/import` (GET)            |
| POST   | `/indicadores/:id/importacao`                | `indicators.import` | multipart `arquivo` → `ResultadoImportacao`                  | `indicators/import` (POST)           |
| GET    | `/planos-de-acao`                            | `actions.view`      | `FiltroPlanos` → `ListaPlanosResposta`                       | `indicators/actions`                 |
| POST   | `/planos-de-acao`                            | `actions.create`    | `NovaAcaoEntrada` → `MensagemResposta` (+ `indicadorId`)     | `indicators/action_store`            |
| POST   | `/planos-de-acao/:id/situacao`               | `actions.edit`      | `TrocaSituacaoAcaoEntrada` → `MensagemResposta`              | `indicators/action_update_status`    |
| POST   | `/planos-de-acao/:id/vinculo`                | `actions.edit`      | `TrocaVinculoAcaoEntrada` → `MensagemResposta`               | `indicators/action-relink`           |

Respostas de erro: `ErroApi` (404 `nao_encontrado` com "Indicador não
encontrado.", "Lançamento não encontrado." ou "Ação não encontrada."; 403
`permissao`; 409 `variaveis_com_valores` para a remoção de variável sem
confirmação, XI6; 413 `grande` e 429 `ocupado` na importação e na
exportação, XI13 e XI2; 422 `validacao` com a lista `erros` nas mensagens de
DI30, DI62, DI83 e XI19; 500 com os textos genéricos do PHP sem o texto do
banco, XI15). Os avisos que o PHP mostra depois de redirecionar voltam em
`mensagem` (com `tipo`), como na parte 1.

A exportação CSV é aberta pelo navegador: responde como os CSV da parte 1
(mesmos tetos `DOCUMENTOS_CSV_*`, 403 `subrecurso` para `Sec-Fetch-Dest` de
subrecurso, X18; 303 para a tela com `?aviso=indicador-nao-encontrado`
quando o indicador não existe, em vez do JSON 404 do PHP).

### 3.2 Rotas da web — `{BASE_PATH}/...`

| Rota                                                                                       | Tela                                 | Exige (pelo `/me`)                                        |
| ------------------------------------------------------------------------------------------ | ------------------------------------ | --------------------------------------------------------- |
| `/documentos`                                                                              | Dashboard e Conformidade (DI86–DI95) | `dashboard.view`; sem ela, o primeiro item do menu (XI29) |
| `/documentos/indicadores?periodicidade=&busca=&categoria=&acreditacao=&responsavel=&meta=` | lista e painel (DI7–DI19)            | `indicators.view`                                         |
| `/documentos/indicadores/modelos?categoria=&busca=`                                        | galeria de modelos (DI76)            | `indicators.create`                                       |
| `/documentos/indicadores/novo?modelo=`                                                     | cadastro (DI21–DI31)                 | `indicators.create`                                       |
| `/documentos/indicadores/:id`                                                              | visualização e análise (DI35–DI43)   | `indicators.view`                                         |
| `/documentos/indicadores/:id/editar`                                                       | edição (DI22–DI32)                   | `indicators.edit`                                         |
| `/documentos/indicadores/:id/lancamento?lancamento=`                                       | lançamento (DI60–DI65)               | `indicators.record`                                       |
| `/documentos/indicadores/:id/importar`                                                     | importação (DI71–DI74)               | `indicators.import`                                       |
| `/documentos/planos-de-acao?indicador=`                                                    | planos de ação (DI78–DI85)           | `actions.view`                                            |

O seletor de setor em foco fica no topo de todas. Filtros na URL (voltar e
recarregar repetem, como no PHP). Os formulários usam os componentes da
parte 1 (avisos, estados, confirmação). O que a SPA precisa e o PHP tem de
graça, previsto desde já (regra da parte 1, §20.7): o envio da importação
pode ser cancelado (a gravação para na linha corrente e a resposta diz quantas
entraram); duas abas com focos diferentes (cada pedido usa o foco da sessão
naquele momento, e a tela recarrega a lista ao voltar ao foco); rede que cai
(o lançamento só some do formulário depois da resposta de sucesso); outra
pessoa no mesmo navegador (as chaves de consulta são limpas no logout).

**Gráficos** (XI3): um componente `Grafico` sobre o Chart.js empacotado no
build (importação só dos controladores usados: linha, barra, rosca), lido sob
demanda nas telas que têm gráfico; cores pelos estados do tema (as mesmas
variáveis CSS que o tema do app já expõe), redesenho na troca claro/escuro;
cada gráfico tem ao lado uma **tabela equivalente** visualmente oculta (ou um
"Ver como tabela") para leitor de tela, com os mesmos números; rótulos e
valores entram como dado do Chart.js, nunca como atributo HTML montado com
texto do usuário.

### 3.3 Menu (`/me`)

`menuDosDocumentos` volta a ter, nas posições do PHP (DI2): "Dashboard"
(`/documentos`, `dashboard.view`) antes de "Documentos controlados";
"Indicadores" (`/documentos/indicadores`, `indicators.view`) e "Planos de
Ação" (`/documentos/planos-de-acao`, `actions.view`) depois de "Documentos
não controlados". O diferencial do menu volta a comparar com o closure do
PHP sem exclusões e o DOC-01 confere o menu inteiro.

### 3.4 Tarefa agendada

| Tarefa                   | Agenda (`OnCalendar`)             | O que faz                        |
| ------------------------ | --------------------------------- | -------------------------------- |
| `documentos-vencimentos` | `*-*-* *:05:00` (de hora em hora) | DI97–DI102 com XI11, XI12 e XI14 |

Registrada pelo `jobs` do `defineModule` dos Documentos; passa pelo executor
único (`cron.executor = node`), pela trava (`GET_LOCK` com o nome `unificar:tarefa:documentos-vencimentos:` mais os 7 primeiros caracteres do MD5 do nome do banco (carga1-06 do núcleo; um banco não trava o outro no mesmo servidor))
e pelo registro de execução do núcleo (`porte-nucleo.md` §3.4 e §3.5).
`--simular` só conta (nada gravado nem enfileirado). Contagens do registro e
do journal: `vencendo`, `vencidos`, `notificacoes`, `emails`, `falhas` (só
números; nenhum título, nome ou e-mail). O "agora" vem do relógio do processo
no fuso de São Paulo (o teste o fixa); "hoje" é o `CURDATE()` da conexão
(-03:00), como no PHP.

Ordem dentro de uma execução, como no PHP: os vencendo, depois (às
segundas) os vencidos. Cada par documento × gestor é uma unidade: a
notificação e o e-mail entram juntos numa transação curta (o `notificar` e o
`enfileirar` do núcleo na mesma conexão); falha num par conta em `falhas` e
a rotina segue (XI11).

### 3.5 Onde mora o código

- `packages/shared/src/documentos/` — contratos (§9); `formula.ts` (**o**
  motor de fórmulas, DI51–DI59, usado pela API, pela prévia e pelo testador
  da tela — substitui o `formula.js`); `numeros.ts` (leitura F7 — DI61 —, o
  texto do `float` do PHP — DI64, DI105 —, `number_format` — DI106 — e o
  `(float)` do PHP — DI52); `analise.ts` (DI44–DI49, funções puras);
  `modelos.ts` (o catálogo dos 34 modelos como dado, DI75);
  `mensagensIndicadores.ts`.
- `packages/db/src/schema/documentos.ts` — as tabelas `doc_indicator_*` (§10).
- `apps/api/src/modulos/documentos/indicadores/` — `rotas.ts`, `consultas.ts`
  (lista, painel, série em fluxo — só as colunas mostradas), `regras.ts`
  (coleta e validação), `gravacao.ts` (indicador e variáveis), `lancamentos.ts`
  (upsert), `importacao.ts`, `exportacao.ts`, `planos.ts`, `painel.ts`,
  `vencimentos.ts` (a tarefa) e `destinatarios.ts` (os gestores do aviso, o
  ponto de troca da §5, item 1); `enderecosAntigos.ts` ganha os padrões de
  DI110.
- `apps/web/src/paginas/documentos/` — `Painel.tsx`, `Indicadores.tsx`,
  `IndicadorFormulario.tsx`, `Indicador.tsx`, `Lancamento.tsx`,
  `Importacao.tsx`, `Modelos.tsx`, `PlanosDeAcao.tsx`;
  `apps/web/src/componentes/Grafico.tsx` (Chart.js + tabela).
- Configuração nova (`config.ts`, `.env.example`, sem segredo):
  `DOCUMENTOS_IMPORTACAO_MAX_BYTES` (2 097 152), `DOCUMENTOS_IMPORTACAO_MAX_LINHAS`
  (5 000), `DOCUMENTOS_IMPORTACAO_TEMPO_MS` (60 000),
  `DOCUMENTOS_IMPORTACOES_POR_PESSOA` (1), `DOCUMENTOS_IMPORTACOES_MAX` (2) e
  `DOCUMENTOS_SERIE_MAX_PONTOS` (50 000). A exportação usa os tetos
  `DOCUMENTOS_CSV_*` da parte 1.

---

## 4. Divergências deliberadas

Cada uma com o teste que a prova (o diferencial registra a divergência
aprovada, plano §2, item 3). "Defeito" = defeito do PHP corrigido só no app.

| #    | PHP                                                                                                                                                | App novo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Por quê                                                                | Teste                                                                                                                                                                                                                                     |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XI1  | Remover indicador não confere escopo nem existência (PDI1); remover lançamento inexistente ou já removido diz "Lançamento removido."               | Fora do escopo, removido ou inexistente → 404 "Indicador não encontrado." / "Lançamento não encontrado.", nada gravado nem auditado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | segurança (independência entre setores)                                | integração: pessoa do setor A remove indicador do setor B                                                                                                                                                                                 |
| XI2  | Lista para em 500 sem aviso; lista, Conformidade, visualização e JSON carregam séries inteiras; planos sem limite (PDI17)                          | Mesmos 500 pela ordem do nome, com o aviso "Mostrando os 500 primeiros de N indicadores (ordem pelo nome)."; séries lidas em fluxo, uma por vez (só a do indicador corrente em memória), teto `DOCUMENTOS_SERIE_MAX_PONTOS` por série (acima, os mais recentes, com aviso); na lista, o corte das séries no teto total de pontos aparece na tela (aviso e `*` na tendência de cada indicador cortado — correção das correções, carga1-03); Dashboard lê só o último lançamento; planos até 1 000 com aviso e cartões contados no banco; exportação em fluxo com os 10 000 do PHP e os tetos de CSV da parte 1                                                                                                                   | carga num processo só (regra da parte 1)                               | integração: 600 indicadores, série de 60 000 pontos, memória                                                                                                                                                                              |
| XI3  | Chart.js 4.4.1 de CDN (barrado pela CSP do app), só canvas                                                                                         | Chart.js 4.4.1 empacotado no build, tabela equivalente para leitor de tela                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | impossibilidade técnica (CSP) e acessibilidade                         | e2e: gráfico desenha sob a CSP; tabela com os mesmos números                                                                                                                                                                              |
| XI4  | Editar indicador de setor inativo apaga o setor (vira visível a todos) (PDI3)                                                                      | O setor gravado é mantido mesmo inativo, marcado "(inativo)" no campo (como X4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | defeito (escopo)                                                       | diferencial de fluxo com setor desativado                                                                                                                                                                                                 |
| XI5  | Indicador `weekly`, `quarterly` ou `semester`: a edição não marca opção e salva como Diário sem avisar (PDI13)                                     | A periodicidade gravada aparece marcada "(legado)" e pode ser mantida; escolher outra só entre Diário, Mensal e Anual                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | defeito (perda silenciosa)                                             | diferencial de fluxo com `weekly`                                                                                                                                                                                                         |
| XI6  | Remover variável apaga os valores dela em todos os lançamentos, sem aviso (PDI5)                                                                   | Sem `confirmarRemocaoDeVariaveis`, 409 `variaveis_com_valores` com código e quantidade de lançamentos afetados; a tela pede confirmação ("Remover a variável <c> apaga os valores dela em N lançamentos.")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | defeito (perda de dado)                                                | integração                                                                                                                                                                                                                                |
| XI7  | "Por variável" mistura os rótulos dos 200 mais recentes com as séries inteiras (PDI6)                                                              | As séries das variáveis são as dos mesmos lançamentos do gráfico, alinhadas pela data (sem valor → lacuna)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | defeito                                                                | unidade da montagem das séries                                                                                                                                                                                                            |
| XI8  | Data de referência pelo `strtotime` ("tomorrow", "+1 week" aceitos; "2027-02-30" cai no banco: "Erro ao salvar dados.") (PDI20)                    | No lançamento, só `AAAA-MM-DD` (o campo de data do navegador só manda essa forma). Na importação, as formas em que o strtotime e o MariaDB leem a mesma data: `dd/mm/aaaa`, `AAAA-M-D`, `AAAA/M/D`, `AAAAMMDD`, `AA-M-D` (00–69 → 20xx, 70–99 → 19xx) e `AAA-M-D`, com a hora (1 ou 2 dígitos em cada parte, depois de espaços ou de `T`) ignorada (revisão 1 e correção das correções, fid1-03). Sempre dia de calendário real e ano ≥ 1. O resto, "Data de referência inválida." / "Linha N: data inválida.": as formas em que o PHP valida uma data e grava outra (ano de 2 dígitos com barra ou ponto, ano de 1 dígito, mês ou dia zero — PDI23) e o texto livre do strtotime que o banco recusa ("tomorrow", "2027-02-30") | defeito (PDI20, PDI23); lista fechada porque o strtotime não tem porte | diferencial: no domínio aceito, a mesma data do PHP (corpus das datas da revisão 1, do ano de 2 dígitos e do de 3 dígitos com hora de 1 dígito); caso próprio para as que o PHP grava diferente da validada                               |
| XI9  | Categorias e acreditações dos filtros de todos os setores (PDI8)                                                                                   | Só as dos indicadores do escopo da pessoa (sem o foco, como no PHP)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | defeito (escopo, como PD14)                                            | integração com pessoa restrita                                                                                                                                                                                                            |
| XI10 | Descrição da ação (80) e do modelo (120) cortadas em bytes: texto cortado no meio de um acento some (PDI9)                                         | Corte nos mesmos limites em caracteres                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | defeito                                                                | unidade                                                                                                                                                                                                                                   |
| XI11 | Até a U6 (23/12/2026), um erro num documento (título acima de ~162 caracteres) interrompia a rotina inteira (PDI4); desde a U6 o PHP corta e segue | Paridade desde a U6: o app corta igual e avisa todos os gestores. O título do documento é cortado para a notificação caber nos 190 caracteres (com "…"; medidos em unidades UTF-16, o limite do `notificar`); quebra de linha no título vira espaço (o título é de uma linha só, XN17 do núcleo); erro num par documento × gestor conta em `falhas` e a rotina segue                                                                                                                                                                                                                                                                                                                                                            | defeito (avisos perdidos)                                              | diferencial da rotina com título de 171 caracteres                                                                                                                                                                                        |
| XI12 | E-mail síncrono pelo `Core\Mailer`; link do e-mail com `BASE_URL`, relativo quando `app.base_url` está vazio no CLI (PDI14)                        | E-mail pela fila do núcleo (módulo `documentos`, ref. `documento_vencendo`/`documento_vencido` e o id; 3 tentativas), corpo idêntico (DI101); link sempre absoluto: origem do `APP_URL` + `/index.php?m=documentos&url=documents%2Fview&id=N` (formato antigo: vale depois da virada pelo tradutor); "emails" conta os enfileirados                                                                                                                                                                                                                                                                                                                                                                                             | plano (§4.1, DOC9) e defeito                                           | diferencial da rotina (assunto, destinatário, corpo)                                                                                                                                                                                      |
| XI13 | Importação sem teto, BOM não tirado, só UTF-8, sem link na tela (PDI10, PDI11)                                                                     | Leitura em fluxo; tetos de bytes, linhas e tempo (413 "O arquivo passa do limite de 2 MB." / "O arquivo passa de 5000 linhas; divida em partes.", parada por tempo com o total gravado); BOM tirado; UTF-8 inválido lido como Windows-1252; "Importar CSV" na visualização com `indicators.import`; uma importação por pessoa                                                                                                                                                                                                                                                                                                                                                                                                   | carga, defeito e plano (DOC5)                                          | integração com corpus (BOM, Latin-1, 5 001 linhas)                                                                                                                                                                                        |
| XI14 | Dedupe por `message LIKE '%[doc_id=N]%'`: um título com "[doc_id=N]" engole o aviso de outro documento, e `_` é curinga (PDI15)                    | Marcador no **fim** da mensagem (`LIKE '%[doc_id=N]'` com `_` escapado) — as mensagens do PHP terminam assim, então as notificações dele continuam contando no dia da virada                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | defeito                                                                | diferencial da rotina (PHP grava, Node roda: nada novo)                                                                                                                                                                                   |
| XI15 | Mensagem do banco na tela: ao administrador ou com depuração (DI33) e a qualquer um na importação (DI73) (PDI19)                                   | Só os textos genéricos ("Erro ao criar indicador.", "Linha N: erro ao gravar."); o detalhe vai ao log só com a classe e o código                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | segurança                                                              | integração                                                                                                                                                                                                                                |
| XI16 | Erro de validação no lançamento e no plano volta ao formulário vazio                                                                               | A tela continua com o que foi preenchido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | SPA (como X9)                                                          | e2e                                                                                                                                                                                                                                       |
| XI17 | Na lista de planos, "ATRASADA" desde as 00:00 do próprio prazo; no Dashboard, só depois (PDI7)                                                     | Atrasada = prazo < hoje (São Paulo) nas duas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | defeito                                                                | unidade + e2e                                                                                                                                                                                                                             |
| XI18 | Códigos "a" e "A" passam na validação e o banco recusa (collation sem maiúsculas): "Erro ao criar indicador" (PDI16)                               | "Código de variável duplicado: '<c>'." também sem diferenciar maiúsculas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | defeito                                                                | diferencial de regras                                                                                                                                                                                                                     |
| XI19 | Texto acima da coluna → erro genérico do banco                                                                                                     | Mensagem por campo (`MENSAGENS_INDICADORES.campoLongo`), nada gravado: nome 200, unidade 50, meta 50, fórmula 500, fonte 200, acreditação 200, categoria 100, código 30, rótulo 150, unidade da variável 50, título da ação 200, responsável da ação 150                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | defeito (como X6)                                                      | integração                                                                                                                                                                                                                                |
| XI20 | Gravações conferem escopo e remoção antes e gravam sem trava (corrida com a remoção e com a troca de setor) (PDI21)                                | Depois de `SELECT ... FOR UPDATE` no indicador (e na ação), relê com `deleted_at IS NULL` e reaplica o escopo; os `UPDATE` levam `deleted_at IS NULL`. A importação faz o mesmo em cada linha: a transação da linha trava o indicador, relê setor e remoção e confere o escopo da pessoa — o vínculo com o setor relido a cada linha, a conta ativa e as permissões a cada segundo (correção das correções, seg2-02; antes, o escopo do começo do pedido); se o indicador saiu do escopo ou foi removido, ou a pessoa perdeu o vínculo ou a permissão, para com o total já gravado e `interrompida: 'indicador'` (revisão 2, seg2-02)                                                                                           | segurança (como X19)                                                   | integração com duas conexões; importação de 3 000 linhas com troca de setor, remoção e `DELETE` no meio (`documentos2-revisao2.test.ts`); vínculo apagado, setor desativado e permissão retirada no meio (`documentos2-revisao3.test.ts`) |
| XI21 | JSON da exportação e de `api/indicator-data` no formato do PHP (`i.*`)                                                                             | Os mesmos dados nos contratos do app (`ExportacaoIndicadorJson`, `SerieIndicadorResposta`), 404 quando o indicador não existe                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | contrato (como X17)                                                    | contratos                                                                                                                                                                                                                                 |
| XI22 | CSV exportado com observações cruas (começando por `=`, `+`, `-`, `@`)                                                                             | O mesmo tratamento do CSV da parte 1 (correção do PD16); aspas sempre dobradas, como manda a RFC 4180, também depois de uma barra — o PHP escreve `\"` como está (PDI25), então os dois CSV diferem byte a byte só nos campos que têm `\"` (revisão 2, seg2-01)                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | segurança (fórmula no CSV)                                             | diferencial do CSV: byte a byte nos arquivos sem `\"`, leitura RFC 4180 de todos; integração com `\";=9+9`                                                                                                                                |
| XI23 | Meta, tolerância e referência leem "1.000" como 1 (DP-25)                                                                                          | A leitura F7 (DI61): "1.000" recusado ("Meta com ponto de milhar (1.000). <dica>", idem tolerância e referência), "1.250,5" vale 1250,5 — **padrão a confirmar** (§5, item 3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | defeito (leitura silenciosa errada)                                    | diferencial de regras com a lista das entradas que divergem                                                                                                                                                                               |
| XI24 | Lançar de novo uma data removida: "Erro ao salvar dados." (PDI2)                                                                                   | O lançamento removido daquela data é reaproveitado (`deleted_at = NULL`, novos valor, observações, quem lançou e valores das variáveis) — **padrão a confirmar** (§5, item 4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | defeito                                                                | diferencial de fluxo                                                                                                                                                                                                                      |
| XI25 | Cartões Controlados, Não controlados, Vencidos e Vencendo do Dashboard levam a um 403 para quem não tem `documents.view`                           | Sem link, como os de indicadores e ações (DP-30)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | defeito (extensão do DP-30)                                            | e2e                                                                                                                                                                                                                                       |
| XI26 | Exportação do indicador inexistente pelo navegador: JSON 404 mesmo com `format=csv`                                                                | 303 para a tela com o aviso (como os downloads da parte 1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | SPA                                                                    | integração                                                                                                                                                                                                                                |
| XI27 | Valor ou variável fora da coluna (\|v\| ≥ 10¹¹) só falha no banco: "Erro ao salvar dados."                                                         | Conferido antes de gravar, com a mesma mensagem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | carga (não depender do erro do banco)                                  | integração                                                                                                                                                                                                                                |
| XI28 | Tipo da ação fora da lista ou prazo inválido só falham no banco: "Erro ao registrar ação."                                                         | Conferidos antes de gravar (prazo como XI8), com a mesma mensagem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | idem                                                                   | integração                                                                                                                                                                                                                                |
| XI29 | Sem `dashboard.view`, a entrada do módulo dá 403                                                                                                   | `/documentos` leva ao primeiro item do menu que a pessoa alcança (substitui o X16 da parte 1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | SPA                                                                    | e2e DOC-33                                                                                                                                                                                                                                |
| XI30 | Desvio-padrão com `pow($d, 2)` da glibc, que difere de `$d * $d` no último bit em ~0,08% dos casos (2 526 em 3 milhões, medido)                    | `d * d` (o `Math.pow` do V8 não reproduz o `pow` da glibc); a média, a soma e o resto da análise saem idênticos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | impossibilidade técnica                                                | diferencial da análise: desvio com até 8 ulps, em menos de 10% das séries                                                                                                                                                                 |

Ficam **iguais** de propósito (o PHP é a especificação): a lista e a
Conformidade sobre os 500 primeiros pela ordem do nome (DI9, DI89, com o
aviso de XI2); a tendência verde para cima mesmo em "quanto menor, melhor"
(DI19); a média, o desvio e o histograma da tela sobre os 200 do gráfico
enquanto os cartões usam a série inteira (DI38, DI41, DI42); o lançamento
pela data (editar e trocar a data cria outro, DI60); as transições livres dos
planos (DI84); o filtro do foco na troca de situação e de vínculo (DI84,
DI85); a janela fixa de 30 dias do Dashboard (DI87); os gestores de todas as
unidades e setores (DI98); a cadência de hora em hora e os prazos de 24 h e
7 dias (DI96, DI99, DI102); e as mensagens com o rótulo da variável como
veio (texto, nunca HTML).

---

## 5. Padrões a confirmar pelo dono

Decididos por padrão nesta etapa, cada um com o ponto de troca isolado e um
teste que fixa o comportamento escolhido (trocar = mudar uma constante ou uma
função e o teste correspondente).

1. **Avisos de vencimento a gestores de setores que eles não veem** (plano
   §10, item 24). **Padrão: como o PHP** — todos os usuários ativos com
   `documents.approve` (e os administradores globais), de todas as unidades
   e setores (DI98). Ponto de troca: `destinatariosDoAviso(documento,
gestores)` em `indicadores/destinatarios.ts`, que hoje devolve todos; a
   alternativa "restringir ao escopo" é filtrar por `setorPermitido` do
   escopo de cada gestor (documento sem setor continua indo a todos). Teste:
   unidade da função e o diferencial da rotina com gestor sem o setor do
   documento.
2. **PD2, PD15 e PD19** (plano §10, item 6). **Padrão: como o PHP**, sem
   novidade nesta parte; o indicador de setor removido fica com o
   `sector_id` do setor removido e some para quem tem escopo restrito, como
   os documentos (PD2).
3. **DP-25 — meta, tolerância e referência "1.000"**. A correção não muda
   regra de negócio (a meta continua a mesma coisa; só a entrada ambígua
   deixa de ser lida em silêncio como outra), então **o app corrige** (XI23)
   com a mesma leitura dos lançamentos (F7). Ponto de troca: a constante
   `LEITURA_DA_META` (`'f7'` | `'php'`) em `packages/shared/src/documentos/numeros.ts`;
   `'php'` volta ao `str_replace + is_numeric`. Teste: diferencial de regras
   com as duas listas.
4. **Lançar de novo uma data removida** (DOC4). Também não muda regra (a data
   volta a ter um lançamento, como uma correção), então **o app corrige**
   (XI24) reaproveitando a linha removida — sem `DELETE` e sem mexer na chave
   única. Ponto de troca: `REUSAR_LANCAMENTO_REMOVIDO` em
   `indicadores/lancamentos.ts`; alternativas para o dono: recusar com uma
   mensagem clara ("Já houve um lançamento nesta data, removido; ...") ou
   apagar a linha removida (exigiria `DELETE` em `doc_indicator_data`).
   Teste: diferencial de fluxo (XI24) e
   `integracao/documentos2-fechamento.test.ts`, que prova os dois caminhos
   pelo parâmetro `reusarRemovido` de `gravarLancamento` sem mudar a
   constante (conferência final, §20.1).
5. **Cadência da rotina** (plano §10, item 11). **Padrão: de hora em hora**,
   no minuto 5 (`*-*-* *:05:00`), mantendo as janelas de 24 h e 7 dias.
6. **Janela de "vencendo" do Dashboard** (risco do DOC8): **padrão: 30 dias
   fixos, como o PHP** (DI87); a rotina usa o `notify_days_before` de cada
   documento. Unificar muda o número que o gestor vê: fica para o dono.
   Ponto de troca: `JANELA_VENCENDO_DO_PAINEL` em `indicadores/painel.ts`.
   Teste: o valor em `documentos2-fechamento.test.ts` e os números do
   Dashboard contra a página do PHP (`documentos-indicadores-telas`).
7. **DP-30**: sem a permissão, os cartões mostram o número sem link (como o
   PHP); estendido aos cartões de documentos (XI25). Alternativa: esconder.
8. **Planos de ação sem cancelar, editar nem excluir na tela** (DI81;
   `actions.delete` sem uso) e **verificação de eficácia sem campo** (DI84):
   **padrão: como o PHP**. Acrescentar é funcionalidade nova, para o dono.
9. **CSV sem coluna de variável nem de valor** (PDI12): cada linha entra com
   valor 0, como no PHP. Recusar o arquivo ("Nenhuma coluna de variável nem
   de valor no cabeçalho.") muda o que a importação aceita: fica para o dono.
   Ponto de troca: `RECUSAR_CSV_SEM_VALOR` em `indicadores/importacao.ts`.
   Teste: o valor em `documentos2-fechamento.test.ts` e o caso "sem variável
   nem valor (PDI12)" do corpus contra o PHP (`documentos-importacao`).

---

## 6. Defeitos do PHP achados

Só o PDI4 foi corrigido no PHP: pela U6, nas correções urgentes de
23/12/2026 autorizadas pelo dono. Os outros ficam no PHP até a virada
(decisão do dono de 23/12/2026: defeito do PHP corrigido só no app novo,
`migracao-total.md` §2, item 3), e o app já os corrige, cada um com teste —
entre eles o PDI1 (XI1), o PDI21 (XI20) e o PDI25 (XI22). Os de segurança e
de perda de aviso estavam no topo do relatório da etapa para o orquestrador.

| #     | Defeito                                                                                                                                                                                                                                  | Reprodução                                                                                                                                                                                                                                                                    | No app                                  |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| PDI1  | Remover indicador ignora o escopo de setor e a existência (`M/controllers/indicators.php:320-334` chama `indicator_soft_delete` sem `indicator_find`)                                                                                    | Pessoa com `indicators.delete` e escopo só do setor A: POST `indicators/delete` com o id de um indicador do setor B → removido, "Indicador removido."; id inexistente → a mesma mensagem                                                                                      | XI1                                     |
| PDI2  | Relançar uma data removida falha: a chave única (indicador, data) conta as linhas removidas                                                                                                                                              | Lançar 01/10, remover, lançar 01/10 de novo → "Erro ao salvar dados."                                                                                                                                                                                                         | XI24 (§5)                               |
| PDI3  | Editar indicador cujo setor foi desativado tira o setor (`:651-654`): o indicador passa a ser visível a todos                                                                                                                            | Desativar o setor, abrir a edição e clicar "Atualizar" sem mexer → `sector_id` nulo                                                                                                                                                                                           | XI4                                     |
| PDI4  | Título de documento acima de ~162 caracteres faz o `INSERT` da notificação (título 190) falhar no modo estrito e a rotina **para**: nenhum documento depois dele é avisado, a cada hora                                                  | Reproduzido em 22/12/2026: documento de 171 caracteres vencendo em 5 dias e outro curto em 6 → "ERRO: SQLSTATE[22001] ... Data too long for column 'title'", nenhuma notificação, e o `cron.php` sai com 0                                                                    | Corrigido no PHP (U6); XI11 em paridade |
| PDI5  | Remover variável apaga os valores dela em todos os lançamentos sem aviso (cascata)                                                                                                                                                       | Indicador com `a`, `b` e lançamentos; editar, tirar `b`, "Atualizar" → valores de `b` apagados                                                                                                                                                                                | XI6                                     |
| PDI6  | "Por variável" desalinha rótulos e pontos com mais de 200 lançamentos ou com variável sem valor em algum lançamento                                                                                                                      | 210 lançamentos → os rótulos são os 200 mais recentes e as séries das variáveis começam no mais antigo                                                                                                                                                                        | XI7                                     |
| PDI7  | Ação "ATRASADA" no próprio dia do prazo na lista dos planos e não atrasada no Dashboard                                                                                                                                                  | Ação com prazo hoje: a lista mostra "ATRASADA"; o cartão do Dashboard não a conta                                                                                                                                                                                             | XI17                                    |
| PDI8  | Filtros de categoria e acreditação da lista mostram valores de indicadores de setores fora do escopo                                                                                                                                     | Pessoa só do setor A vê no filtro a categoria e a acreditação que só existem num indicador do setor B                                                                                                                                                                         | XI9                                     |
| PDI9  | `e(substr(..., 0, N))` corta em bytes: corte no meio de um acento devolve texto vazio (o `e()` passa `ENT_QUOTES` sem `ENT_SUBSTITUTE`)                                                                                                  | Descrição de ação com "ç" na 80ª posição de byte → a linha da lista sai sem descrição                                                                                                                                                                                         | XI10                                    |
| PDI10 | A tela de importação não tem link (só pela URL)                                                                                                                                                                                          | DOC-26 do roteiro manda trocar `view` por `import` na barra de endereço                                                                                                                                                                                                       | XI13                                    |
| PDI11 | O CSV exportado pelo próprio sistema não importa de volta (BOM no primeiro cabeçalho; rótulos com " (unidade)")                                                                                                                          | Exportar e importar o mesmo arquivo → "Coluna "data" não encontrada no cabeçalho."                                                                                                                                                                                            | XI13 (o BOM)                            |
| PDI12 | CSV sem coluna de variável nem de valor grava 0 em cada linha                                                                                                                                                                            | Indicador sem fórmula; CSV só com `data;observacoes` → cada linha importada com valor 0                                                                                                                                                                                       | mantido (§5, item 9)                    |
| PDI13 | Periodicidade legada (`weekly`, `quarterly`, `semester`) vira Diário ao editar sem aviso                                                                                                                                                 | Indicador `weekly` (aceito pelo ENUM, gravado por versão antiga): na edição nenhuma opção vem marcada, o navegador marca a primeira e "Atualizar" sem mexer grava Diário                                                                                                      | XI5                                     |
| PDI14 | O link do e-mail da rotina é relativo quando `app.base_url` está vazio (no CLI o `BASE_URL` fica vazio)                                                                                                                                  | `core/bootstrap.php:361-366`; o e-mail sai com `href="/index.php?..."`                                                                                                                                                                                                        | XI12                                    |
| PDI15 | O dedupe da rotina casa o marcador em qualquer lugar da mensagem: título com "[doc_id=3]" num documento 7 suprime o aviso do 3                                                                                                           | Documento 7 com título "Ver [doc_id=3]" avisado antes → o 3 fica sem aviso por 24 h                                                                                                                                                                                           | XI14                                    |
| PDI16 | Códigos de variável "a" e "A" passam na validação (exata) e o banco recusa (`uk_doc_indvar_code` sem maiúsculas)                                                                                                                         | Duas variáveis `a` e `A` → "Erro ao criar indicador. Verifique os logs..."                                                                                                                                                                                                    | XI18                                    |
| PDI17 | Lista e Conformidade param em 500 indicadores sem aviso, e o cartão "Indicadores" do Dashboard conta todos                                                                                                                               | 600 indicadores: o cartão diz 600 e a Conformidade soma 500                                                                                                                                                                                                                   | XI2 (aviso)                             |
| PDI18 | (paridade registrada) Cartões da visualização sobre a série inteira; média, 3σ e histograma sobre os 200 do gráfico                                                                                                                      | Indicador com 300 lançamentos: "Média (n=300)" difere da linha "Média" do gráfico                                                                                                                                                                                             | mantido                                 |
| PDI19 | Mensagem do banco exposta na tela (admin/depuração no cadastro; qualquer pessoa na importação)                                                                                                                                           | Importação com valor fora da coluna → "Linha 2: SQLSTATE[22003]: Numeric value out of range..."                                                                                                                                                                               | XI15                                    |
| PDI20 | Data de referência validada só pelo `strtotime`                                                                                                                                                                                          | `reference_date=tomorrow` grava amanhã; `2027-02-30` → "Erro ao salvar dados."                                                                                                                                                                                                | XI8                                     |
| PDI21 | Edição, lançamento, importação e planos sem trava: corrida com a remoção e com a troca de setor (a importação, `M/controllers/indicators.php:1020` `_import_csv`, confere o indicador uma vez e grava as linhas sem trava nem releitura) | Duas abas: remover o indicador numa e atualizar na outra → o removido é atualizado; importar um CSV de 3 000 linhas numa aba e, na outra, remover o indicador ou trocar o setor → as linhas seguintes gravam no removido ou no setor que a pessoa não vê (revisão 2, seg2-02) | XI20                                    |
| PDI22 | A linha de evolução da lista (`.dash-spark`, um Chart.js com `responsive` e sem caixa de altura) cresce até a altura da linha da tabela                                                                                                  | Lista com um indicador de 14 lançamentos e nome curto: o traço ocupa ~140 px de altura e estica a linha (captura da etapa web, §14)                                                                                                                                           | SVG de 25 px (§14)                      |

---

Achados na revisão 1 (§17), também sem correção no PHP (numerados PDI21 e
PDI22 até a revisão 2, que os renumerou: os dois números já eram da tabela
acima — fid2-06, §18):

- **PDI23** — a importação grava datas diferentes das que valida: `2026-00-05`
  e `2026-01-00` passam pelo `strtotime` (como 05/12/2025 e 31/12/2025) e o
  MariaDB grava a data com mês ou dia zero; `12/01/05` passa como 01/12/2005 e
  é gravado 2012-01-05; `26.01.06` passa como 26/01/2006 e é gravado
  2026-01-06; `6-01-08` passa como 2006-01-08 e é gravado 0006-01-08.
  Reprodução: importar um CSV `data;valor` com essas linhas num indicador sem
  variáveis e ler `reference_date` em `doc_indicator_data`. No app, "Linha N:
  data inválida." (XI8; `documentos-importacao.test.ts`, caso "o PHP valida
  uma data e grava outra"). Até a correção das correções este item citava
  também `26-01-05` e `2026-1-05 1:2`, que o PHP grava certo (2026-01-05) e o
  app passou a aceitar (§19, fid1-03).
- **PDI24** — editar um indicador cujo responsável ficou inativo apaga o
  responsável: a opção não está no `<select>` e "Atualizar" sem mexer manda
  vazio (o mesmo de PDI3 para o setor). No app, o gravado vem marcado
  "(inativo)" (web1-03, §17).

Achados na revisão 2 (§18), também sem correção no PHP:

- **PDI25** — o CSV do PHP (`csv_response`, `M/includes/helpers.php:260-274`)
  usa `fputcsv` com escape `\`: uma barra seguida de aspas (`\"`) sai
  como está, sem dobrar a aspa. Um leitor RFC 4180 (Excel, LibreOffice) vê a
  aspa como fim do campo e o resto da célula começa outro campo — que pode
  começar com `=` e virar fórmula. É um caminho de fórmula no CSV além do
  PD16 (`porte-documentos.md` §11): mesmo neutralizando o começo de cada
  campo, o pedaço depois do `\"` escaparia. Vale para as duas exportações do
  PHP (lista de documentos e indicador). No app, aspas sempre dobradas
  (seg2-01, XI22).
- **PDI26** — contraste abaixo do AA (4,5:1) em telas do PHP, medido no
  tema padrão: "Ver quais" do aviso da lista de indicadores 3,70:1; selo de
  acreditação nos modelos 1,96:1; código do modelo de CSV na importação
  4,16:1; linha de ação atrasada nos planos 3,84:1. No app, as quatro
  passam de 4,5:1 (web1-04, web2-02).
- **PDI27** — a 390 px de largura, uma palavra longa sem espaço (categoria,
  unidade, rótulo de variável, título de ação) faz a página do PHP rolar de
  lado: largura da página 1 260 px na lista, 3 157 px na visualização, 1 836
  px no lançamento e 1 982 px nos planos. No app, nenhuma rola (web2-04).

## 7. Testes

Regras da parte 1 (§20): começar pelo diferencial contra o PHP; comparar com
o **mesmo gesto** da pessoa (o mesmo POST que a tela do PHP faz, no mesmo
banco, contra a rota do app); ler só as colunas que a tela mostra; todo
limite do PHP que "derruba só o pedido" vira teto explícito testado. Sem
interoperação com o PHP vivo (plano §6, item 10). Bancos só
`unificar_doc2_*`; SMTP só o `smtpFalso.ts`; uploads numa pasta temporária.

### 7.1 Diferenciais de funções (contra o PHP de verdade, pelo `harness.php`)

- **Fórmulas** (`diferencial/documentos-formulas.test.ts`): os 197 casos do
  golden com as saídas de `excecoes.json` (comparador do README da
  caracterização: número por valor, exceção por mensagem); um gerador com
  semente fixa de expressões aleatórias (números com vírgula e ponto,
  unários, funções com e sem parênteses, variáveis presentes e ausentes,
  Unicode, invisíveis, milhar) contra o `formula.php` do PHP 8.4 —
  `formula_evaluate`, `formula_validate` e `formula_extract_variables` —,
  no mínimo 20 000 expressões, valor por igualdade exata (as potências
  podem diferir no último bit: comparadas com tolerância de 1 ulp e
  listadas). O mesmo módulo roda na tela: o teste da web importa o mesmo
  arquivo.
- **Números**: `_indicators_parse_decimal` × `lerNumero` (aleatórios e
  bordas); o texto do `float` do PHP (precision 14) × `floatParaTextoPhp`;
  `number_format` (8.4) × `numberFormatPhp`; `(float)` de texto × `floatPhp`;
  `ksort` × `ordenarComoKsort`.
- **Análise** (não há golden): `stats_describe`, `stats_trend`,
  `stats_goal_status`, `stats_goal_attainment`, `stats_period_comparison` e
  `analysis_full` × `analise.ts` sobre séries aleatórias (vazia, 1, 2,
  constante, zeros, negativas, grandes, com DECIMAL vindo como texto) e
  metas/tolerâncias/direções sorteadas, inclusive `target` com tolerância 0
  e direção desconhecida; igualdade exata dos `float`. Antes do D, o
  resultado vira gabarito congelado (plano §7.4).
- **Coleta e validação** do cadastro (sorteadas, como na parte 1): mesmas
  mensagens na mesma ordem e os mesmos valores coletados, com a lista das
  divergências aprovadas (XI4, XI5, XI18, XI19, XI23).
- **Modelos**: `json_encode(indicator_templates())` × `modelos.ts` (mesmos
  34, mesma ordem, mesmos números); cada fórmula passa em `validarFormula`.
- **E-mail**: `mail_template(...)` dos dois tipos × o corpo do app, byte a
  byte (o ano do rodapé pelo mesmo relógio).

### 7.2 Diferenciais de fluxo (efeitos no banco, mesmo gesto)

Num banco `unificar_doc2_*` semeado, a mesma sequência pelo PHP
(`ServidorPhp`) e pelo app, comparando as linhas gravadas (sem ids e
horários): criar e editar indicador (com modelo, variáveis novas, renomeadas
e removidas — XI6 —, setor inativo — XI4 —, periodicidade legada — XI5);
remover (XI1); lançar com fórmula, soma e valor direto, substituir na mesma
data, remover e relançar (XI24); importar o corpus de CSV (válido, milhar,
data inválida, sem coluna de valor — PDI12 —, BOM e Latin-1 — XI13);
criar ação, trocar situação, trocar vínculo; exportar CSV (byte a byte fora o
nome do arquivo e o XI22) e JSON (mesmo conteúdo no contrato novo); e os
números da lista, da visualização e do Dashboard lidos da página do PHP
contra a resposta da API, com e sem setor em foco, para pessoas de escopo
total e restrito.

### 7.3 Rotina (contra o cron do PHP, numa cópia do mesmo banco)

`diferencial/documentos-vencimentos.test.ts`: dois bancos copiados do mesmo
semeado (documentos vencendo em 0, 1, 30 e 31 dias, `notify_days_before`
diferentes, vencidos, removidos, não controlados, de outra unidade, sem
categoria; gestores por concessão direta, por grupo, administrador, negação
individual, inativo, sem e-mail); o `php cron.php --module=documentos` com o
relógio fixado num dia comum e numa segunda-feira, e a tarefa do app com o
mesmo relógio: mesmas notificações (destinatário, tipo, título, mensagem,
link), mesmos e-mails (o PHP capturado pelo `smtpFalso.ts`; o app lido da
`mail_queue`: destinatário, assunto, corpo); as janelas de 24 h e 7 dias nas
bordas; **o dia da virada** (o PHP roda, depois o app no mesmo banco: nada
novo); as divergências XI11, XI12 e XI14 listadas; e o journal e o registro
de execução sem título, nome nem e-mail (busca pelos valores semeados).

### 7.4 Integração (API)

Cada rota nega sem a permissão e sem CSRF; escopo e foco em todas (pessoa
restrita não alcança indicador, lançamento nem ação de outro setor por id);
XI2 (600 indicadores, série de 60 000 pontos com a memória medida), XI6, XI13
(tetos e cancelamento), XI15, XI19, XI20 (duas conexões), XI26, XI27, XI28;
a exportação com os tetos e o 403 de subrecurso da parte 1; a tarefa pelo
executor (executor PHP → nada; trava ocupada → nada; `--simular`).

### 7.5 E2E (Playwright, build de produção)

Os casos do roteiro reescritos para o app: DOC-01 (menu completo, entrada no
Dashboard), DOC-20 a DOC-27, DOC-33 e DOC-35; gráficos desenhados sob a CSP
e a tabela equivalente lida por papel (a11y); celular (tabelas viram
cartões, como na parte 1); duas abas com focos diferentes; cancelar a
importação; a rede que cai no lançamento.

Feito na etapa web (§14): `apps/web/e2e/documentos-indicadores.spec.ts` (o
que grava) e `apps/web/e2e/documentos-indicadores-telas.spec.ts` (o que só
lê), cada um com as suas contas, e o DOC-01 da parte 1 em
`documentos-listas.spec.ts`.

---

## 8. Colunas lidas e gravadas (para o levantamento único da etapa 11)

| Tabela                      | Lê                                                                                                                                                                                                                                                                                                            | Grava                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `doc_indicators`            | id, hospital_id, sector_id, name, type, unit, goal, variables, formula, goal_numeric, goal_direction, goal_tolerance, benchmark_value, benchmark_source, responsible_user_id, accreditation, template_slug, chart_type, category, decimal_places, description, created_by, created_at, updated_at, deleted_at | INSERT(hospital_id, sector_id, name, type, unit, goal, variables, formula, goal_numeric, goal_direction, goal_tolerance, benchmark_value, benchmark_source, responsible_user_id, accreditation, template_slug, chart_type, category, decimal_places, description, created_by, created_at, updated_at); UPDATE(as mesmas menos hospital_id, created_by e created_at; deleted_at) |
| `doc_indicator_variables`   | id, indicator_id, code, label, unit, display_order, created_at (JSON)                                                                                                                                                                                                                                         | INSERT(indicator_id, code, label, unit, display_order); UPDATE(code, label, unit, display_order); DELETE                                                                                                                                                                                                                                                                        |
| `doc_indicator_data`        | id, indicator_id, reference_date, value, observations, recorded_by, created_at (JSON), deleted_at                                                                                                                                                                                                             | INSERT(indicator_id, reference_date, value, observations, recorded_by, created_at); UPDATE(value, observations, recorded_by, deleted_at)                                                                                                                                                                                                                                        |
| `doc_indicator_data_values` | id (JSON), data_id, variable_id, value                                                                                                                                                                                                                                                                        | INSERT(data_id, variable_id, value); DELETE                                                                                                                                                                                                                                                                                                                                     |
| `doc_indicator_actions`     | id, indicator_id, title, description, action_type, responsible, due_date, status, deleted_at                                                                                                                                                                                                                  | INSERT(indicator_id, title, description, responsible, due_date, status, created_by, action_type, root_cause); UPDATE(status, updated_at, completed_at, verification, verified_at, indicator_id)                                                                                                                                                                                 |
| `doc_documents`             | id, hospital_id, sector_id, title, category, status, is_controlled, expiration_date, notify_days_before, next_review_date, deleted_at                                                                                                                                                                         | —                                                                                                                                                                                                                                                                                                                                                                               |
| `doc_sectors`               | id, hospital_id, name, code, is_active, deleted_at (como na parte 1)                                                                                                                                                                                                                                          | —                                                                                                                                                                                                                                                                                                                                                                               |
| `doc_user_sectors`          | user_id, sector_id (o escopo, como na parte 1; a importação relê o vínculo a cada linha, seg2-02)                                                                                                                                                                                                             | —                                                                                                                                                                                                                                                                                                                                                                               |
| `users`                     | id, name, active (listas e nomes; a importação relê `active` a cada segundo, seg2-02); is_admin e email (só a rotina)                                                                                                                                                                                         | —                                                                                                                                                                                                                                                                                                                                                                               |
| `permission_grants`         | subject_type, subject_id, module_slug, perm_key, allowed (a rotina, `usersWith`; e a importação, que relê `indicators.import` e `sectors.view_all` a cada segundo, seg2-02)                                                                                                                                   | —                                                                                                                                                                                                                                                                                                                                                                               |
| `user_group_members`        | group_id, user_id (a rotina e a releitura das permissões na importação)                                                                                                                                                                                                                                       | —                                                                                                                                                                                                                                                                                                                                                                               |
| `notifications`             | id, user_id, module, type, title, message, created_at, read_at (Dashboard e dedupe da rotina; o `id` também como corte da janela dos já avisados, carga2-04)                                                                                                                                                  | INSERT pelo `notificar` (user_id, module, type, title, message, link, created_at)                                                                                                                                                                                                                                                                                               |
| `mail_queue`                | —                                                                                                                                                                                                                                                                                                             | INSERT pelo `enfileirar` do núcleo                                                                                                                                                                                                                                                                                                                                              |
| `audit_log`                 | —                                                                                                                                                                                                                                                                                                             | INSERT pelo serviço de auditoria (DI105)                                                                                                                                                                                                                                                                                                                                        |
| `settings`                  | `cron.executor` (executor), as chaves do registro de execução e as `mail.*` do `configDoEmail` (a rotina usa só o `mail.enabled` efetivo, §16.2)                                                                                                                                                              | `tarefas.documentos-vencimentos.ultima_execucao` (pela visão de configurações do núcleo)                                                                                                                                                                                                                                                                                        |

Sem `DELETE` em `doc_indicators`, `doc_indicator_data` nem
`doc_indicator_actions` (exclusões lógicas). Conferida de novo na
conferência final (§20.1) contra o código depois das revisões e contra
`deploy/vps/mariadb/webapp-privilegios.txt`: as leituras que as revisões
acrescentaram (vínculo e permissões relidos pela importação, `id` das
notificações na rotina, `LEFT(description, 80)` dos planos) já tinham
privilégio; o `SELECT ... FOR UPDATE` das travas só pede `SELECT` no
MariaDB, e o `usuario-do-banco.test.ts` passa a importação inteira com o
usuário de produção. `doc_indicator_imports` e
`doc_system_settings` ficam sem privilégio.

---

## 9. Contratos Zod (`packages/shared/src/documentos/`)

Arquivos novos, exportados pelo namespace `Documentos`:

- `indicadores.ts` — `Periodicidade` (com as legadas), `DirecaoMeta`,
  `TipoGrafico`, `SituacaoMeta`, `FiltroIndicadores`, `ItemListaIndicador`,
  `CartoesIndicadores`, `ListaIndicadoresResposta`,
  `ConsultaFormularioIndicador`, `VariavelIndicador`, `CamposIndicador`,
  `DadosFormularioIndicador`, `GravacaoIndicadorResposta`,
  `ErroVariaveisComValores`, `Analise`, `LancamentoNoHistorico`,
  `DetalheIndicador`, `SerieIndicadorResposta`, `ExportacaoIndicadorJson`,
  `FiltroModelos`, `ModeloIndicador`, `ListaModelosResposta`.
- `lancamentos.ts` — `ParamLancamento`, `ConsultaFormularioLancamento`,
  `DadosFormularioLancamento`, `CamposLancamento`,
  `GravacaoLancamentoResposta`, `DadosImportacao`, `ResultadoImportacao`.
- `planos.ts` — `TipoAcao`, `SituacaoAcao`, `FiltroPlanos`, `ItemPlano`,
  `ListaPlanosResposta`, `NovaAcaoEntrada`, `TrocaSituacaoAcaoEntrada`,
  `TrocaVinculoAcaoEntrada`.
- `painel.ts` — `PainelResposta` (contagens, listas, notificações,
  conformidade, planos) e `ContagensVencimentos` (registro da tarefa).
- `mensagensIndicadores.ts` — `MENSAGENS_INDICADORES` (os textos exatos de
  §2) e os limites de coluna (`LIMITES_INDICADOR`).

O motor de fórmulas, a leitura de números, a análise e o catálogo de modelos
(§3.5) são código desta etapa, não contrato: entram na etapa API, com os
diferenciais de §7.1.

## 10. Schema Drizzle

`packages/db/src/schema/documentos.ts` ganha `docIndicatorVariables`,
`docIndicatorData`, `docIndicatorDataValues` e `docIndicatorActions`
(`docIndicators` já existia), escritos à mão a partir do information_schema
de um banco recém-criado (`unificar_doc2_espec`, `sql/modules/documentos.sql`

- migrações) e conferidos pelo `packages/db/test/schema-confere.test.ts`:
  colunas, tipos, nulidade, padrões, índices (inclusive os criados para as
  chaves estrangeiras) e chaves estrangeiras com as regras. DATE e DATETIME
  como texto; DECIMAL como texto (`value` 15,4 e 18,6); o `ON UPDATE
CURRENT_TIMESTAMP` de `doc_indicator_actions.updated_at` fica de fora (o app
  grava `updated_at = NOW()` onde o PHP grava). `doc_indicator_imports` e
  `doc_system_settings` não são declaradas (§1.2).

## 11. Dependências

- **`chart.js` 4.4.1** (MIT, publicada em 04/12/2023) em `apps/web`, com a
  dependência `@kurkle/color` 0.3.4 (MIT): a mesma versão que o PHP carrega
  do CDN, agora empacotada no build e importada sob demanda (XI3). Instalada
  com `pnpm add --save-exact`.
- Nada novo na API: o multipart da importação usa o serviço de arquivos do
  núcleo (`nucleo/arquivos`, busboy); a leitura do CSV é um porte do
  `fgetcsv` (separador `;`, aspas `"`, escape `\`) em fluxo; a codificação,
  o `TextDecoder` do Node (`utf-8` com `fatal`, senão `windows-1252`); a
  fila de e-mail, as notificações, a auditoria e o executor de tarefas são do
  núcleo.

## 12. Pendências e riscos

- **Fórmulas gravadas que a validação recusa** (plano, DOC3): antes do D, a
  revisão pela consulta somente leitura que já existe
  (`sql/consultas/formulas-planejamento-producao.sql`); o app só valida ao
  salvar (como o PHP, F6), então uma fórmula gravada continua calculando.
- **Precisão gravada**: o valor vai ao banco como o texto do `float` do PHP
  (DI64) para o MariaDB arredondar igual; o teste de fluxo confere o texto
  gravado.
- **Gestores de setores que não veem** (§5, item 1) e a **janela do
  Dashboard** (§5, item 6): decisões do dono.
- **PDI1** está em produção (fora de webapp/ é leitura): relatado ao
  orquestrador; fica no PHP até a virada (decisão do dono). O **PDI4** foi
  corrigido no PHP pela U6 (23/12/2026).
- O núcleo pode mudar na revisão da etapa 1 em paralelo (serviços de
  notificação, fila, executor): esta especificação usa só as funções
  públicas listadas na §3.3 do `porte-nucleo.md`.
- O que a junção com o branch principal precisa saber (o PDI4 corrigido no
  PHP pela U6, a decisão sem prazo de retorno, os arquivos divididos): §20.2;
  o que a junção fez (24/12/2026): §20.4.

---

## 13. Estado na etapa API (servidor, 22/12/2026)

Todos os requisitos DI1–DI110 têm o lado do servidor feito. O que é só tela
(item ativo do menu, gráfico, selos, âncora, campos e botões) fica para a
etapa das telas: a API já entrega os dados e as mensagens.

| Bloco                       | Requisitos  | Servidor                                     | Onde                                                                                         | Teste                                                     |
| --------------------------- | ----------- | -------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| A. Módulo, menu, entrada    | DI1–DI6     | feito (DI3 e o seletor de DI6 são da tela)   | `modulo.ts` (menu sem exclusões, `jobs`), `indicadores/rotas.ts` (`config.perm`, CSRF, foco) | matriz de permissões (21 rotas), menu × closure do PHP    |
| B. Lista e painel           | DI7–DI20    | feito                                        | `indicadores/consultas.ts`, `rotas.ts` (`GET /indicadores`)                                  | integração (lista, escopo, filtros), regras               |
| C. Cadastro e edição        | DI21–DI34   | feito                                        | `indicadores/regras.ts`, `gravacao.ts`                                                       | fluxo PHP × app (linhas gêmeas), integração (XI6, XI19)   |
| D. Visualização             | DI35–DI43   | feito (selos e gráfico são da tela)          | `rotas.ts` (`GET /indicadores/:id`, `/serie`)                                                | integração, fluxo (interoperação)                         |
| E. Análise                  | DI44–DI50   | feito                                        | `packages/shared/src/documentos/analise.ts`                                                  | diferencial (3 000 séries; XI30)                          |
| F. Fórmulas                 | DI51–DI59   | feito; o mesmo avaliador serve à tela (DI59) | `packages/shared/src/documentos/formula.ts`, `numeros.ts`                                    | golden 197 + 35 exceções, 20 000 expressões sorteadas     |
| G. Lançamentos              | DI60–DI66   | feito                                        | `indicadores/lancamentos.ts`                                                                 | fluxo PHP × app, integração (XI8, XI24, XI27)             |
| H. Exportação e série       | DI67–DI70   | feito                                        | `indicadores/exportacao.ts`, `rotas.ts`                                                      | fluxo (bytes do CSV iguais), integração (X18, XI22, XI26) |
| I. Importação               | DI71–DI74   | feito                                        | `indicadores/importacao.ts`                                                                  | fluxo PHP × app, integração (BOM, Latin-1, tetos de XI13) |
| J. Modelos                  | DI75–DI77   | feito                                        | `packages/shared/src/documentos/modelos.ts`                                                  | diferencial (os 34 modelos e as fórmulas)                 |
| K. Planos de ação           | DI78–DI85   | feito                                        | `indicadores/planos.ts`                                                                      | fluxo PHP × app (criar, situação, vínculo)                |
| L. Dashboard e Conformidade | DI86–DI95   | feito (a tela de DI93 é da etapa web)        | `indicadores/painel.ts`                                                                      | integração                                                |
| M. Rotina de vencimento     | DI96–DI104  | feito: tarefa `documentos-vencimentos`       | `indicadores/vencimentos.ts`, `destinatarios.ts`                                             | diferencial contra o `cron.php` (abaixo)                  |
| N. Auditoria                | DI105       | feito                                        | `rotas.ts` (`auditar`)                                                                       | fluxo e integração (texto `chave=valor` igual ao do PHP)  |
| O. Formatos                 | DI106–DI109 | feito                                        | `numeros.ts` (`numberFormatPhp`, `floatParaTextoPhp`, `ordenarComoKsort`)                    | diferencial (8 000 + 5 000 + 500 casos)                   |
| P. Endereços antigos        | DI110       | feito                                        | `enderecosAntigos.ts`                                                                        | `nucleo-tradutor.test.ts`                                 |

**A rotina.** A tarefa `documentos-vencimentos` (`*-*-* *:05:00`) passa
pelo executor único, pela trava `GET_LOCK` e pelo registro de execução do
núcleo; o registro e a saída levam só `vencendo`, `vencidos`,
`notificacoes`, `emails` e `falhas`. A notificação sai pelo `notificar` e o
e-mail pela fila (`enfileirar`), um par documento × gestor por transação.
O diferencial (`diferencial/documentos-vencimentos.test.ts`) roda o
`php cron.php --module=documentos` de verdade e a tarefa do app em duas
cópias do mesmo banco: as mesmas notificações linha a linha; os e-mails do
PHP (enviados na hora ao SMTP de teste) e os do app (entregues pela fila ao
mesmo SMTP) com as mensagens normalizadas iguais; o app depois do PHP e o
PHP depois do app não avisam de novo; a segunda-feira com o PHP sob a
libfaketime (vencidos, inclusive com validade no horário de verão de
2018/2019); e as divergências XI11 (até a U6 o PHP parava na hora do título
longo e o app avisava todos; desde a junção com o branch principal, paridade:
os dois cortam igual e avisam todos) e XI14 (marcador no meio da mensagem e "_" curinga).
O `mail_template` é conferido byte a byte em 600 combinações. No VPS, a
agenda é o `deploy/vps/systemd/unificar-tarefa@documentos-vencimentos.timer`
(a mesma do código, conferida pelo `implantacao.test.ts`; sem complemento de
rede, porque a tarefa só grava no banco e quem fala com o SMTP é a
`fila-email`), ligado só no dia da virada, como as tarefas do núcleo.

**Padrões a confirmar pelo dono (§5), como ficaram no código.** Cada um tem a
constante (ou a função) de troca e o teste que fixa o padrão:

| Item                                           | Padrão                    | Ponto de troca                                                                | Teste                                                |
| ---------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------- |
| §10 item 24 (gestores de setores que não veem) | todos, como o PHP         | `AVISO_A_GESTORES` e `destinatariosDoAviso` em `indicadores/destinatarios.ts` | unidade das duas políticas e o diferencial da rotina |
| PD2, PD15, PD19 (§10 item 6)                   | como o PHP                | — (nenhuma novidade nesta parte)                                              | —                                                    |
| DP-25 (meta "1.000")                           | leitura F7                | `LEITURA_DA_META` em `packages/shared/src/documentos/numeros.ts`              | diferencial com as duas listas                       |
| Relançar data removida                         | reaproveitar a linha      | `REUSAR_LANCAMENTO_REMOVIDO` em `indicadores/lancamentos.ts`                  | fluxo (XI24) e integração                            |
| §10 item 11 (cadência)                         | de hora em hora, minuto 5 | `AGENDA_DOS_VENCIMENTOS` em `indicadores/vencimentos.ts` e o timer do VPS     | integração (declaração da tarefa) e `implantacao`    |
| Janela do Dashboard                            | 30 dias fixos             | `JANELA_VENCENDO_DO_PAINEL` em `indicadores/painel.ts`                        | integração                                           |
| CSV sem coluna de valor (PDI12)                | grava 0, como o PHP       | `RECUSAR_CSV_SEM_VALOR` em `indicadores/importacao.ts`                        | regras                                               |

**Privilégios do banco.** `deploy/vps/mariadb/webapp-privilegios.txt` passou
a ter as cinco tabelas desta parte por coluna (§8), sem `DELETE` onde a
exclusão é lógica; o `usuario-do-banco.test.ts` roda o fluxo inteiro (e a
rotina, simulando) com só esses `GRANT` e confere as recusas.

**Testes desta etapa.** `diferencial/documentos-formulas.test.ts`,
`documentos-numeros.test.ts`, `documentos-analise.test.ts`,
`documentos-vencimentos.test.ts` e `documentos2-fluxos.test.ts` (PHP vivo ×
app sobre indicadores gêmeos, e interoperação nos dois sentidos);
`integracao/documentos-indicadores.test.ts` (matriz de permissões, CSRF,
escopo, tetos, auditoria, logs sem dado pessoal, a tarefa pelo executor) e
o bloco da parte 2 em `integracao/usuario-do-banco.test.ts`; o menu e o
tradutor nos testes que já existiam. No e2e, o DOC-01
(`apps/web/e2e/documentos-listas.spec.ts`) confere o menu inteiro, na ordem
do PHP, com o destino de cada item, sem navegar às telas que ainda não
existem.

**Na web, só o necessário para o menu novo não quebrar a entrada:** a
entrada `/documentos` (`EntradaDosDocumentos`) continua levando aos
controlados (X16) e, sem `documents.view`, ao primeiro item do menu que não
seja ela mesma (o "Dashboard" aponta para `/documentos`; sem esse filtro a
entrada ficaria em branco). O XI29 (entrar no Dashboard) é da etapa das
telas.

**O e2e com dois workers.** A suíte (parte 1, núcleo, Intranet) foi
escrita para um worker só (`workers: 1` no `playwright.config.ts`): com
`--workers=2`, arquivos diferentes usam as mesmas contas ao mesmo tempo e
uma conta conta a auditoria, as notificações ou os arquivos da pasta que a
outra gravou. O seg-01 e o web-01 (`documentos-correcoes.spec.ts`), que
falhavam assim nas duas rodadas, passaram a olhar só o que o próprio teste
grava, e o web-12 (`documentos-correcoes2.spec.ts`) espera o foco em vez
de olhá-lo uma vez só; os demais casos que dependem do estado global da conta
(o contador do sino da Qualidade, a lista da auditoria) e os da
interoperação com o PHP, sensíveis à máquina carregada, seguem precisando de
um worker, e a etapa das telas, que escreve o e2e desta parte, deve partir
desse limite.

**Fica para as próximas etapas.** (Feito na etapa web: §14.) As telas (§3.2) e o e2e (§7.5): o menu já
leva a `/documentos`, `/documentos/indicadores` e
`/documentos/planos-de-acao`, que a etapa das telas cria (até lá, esses
dois caminhos mostram a página desconhecida do módulo, e não a
visualização de um documento). A virada da rotina (desligar o `cron` do módulo no PHP) segue o
executor único do núcleo (`cron.executor`).

## 14. Estado na etapa web (telas, 23/12/2026)

Todas as telas da §3.2 existem no app, dentro do menu do módulo e conforme
as permissões do `/me`, com o mesmo visual e o mesmo fluxo do PHP (as classes
e os textos das views; o CSS do `assets/documentos/style.css` portado em
`apps/web/src/estilos/telas.css`, sob `.doc-modulo`). O que a §13 deixou
"para a etapa das telas" está feito; o que era só servidor continua só no
servidor.

| Bloco                       | Requisitos  | Na web | Onde (`apps/web/src/`)                                                                                   | E2E                                                   |
| --------------------------- | ----------- | ------ | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| A. Módulo, menu, entrada    | DI1–DI6     | feito  | `paginas/documentos/Painel.tsx` (`EntradaDosDocumentos`, XI29), `menus.ts` (item ativo), `main.tsx`      | DOC-01 (as duas versões), XI29, DOC-33                |
| B. Lista e painel           | DI7–DI20    | feito  | `Indicadores.tsx` (cartões com a situação na URL, filtros, aviso dos 500, rosca e barras, tabelas)       | filtros na URL, gráficos, escopo, só leitura, celular |
| C. Cadastro e edição        | DI21–DI34   | feito  | `IndicadorFormulario.tsx` (modelo, variáveis, "Testar fórmula", XI4, XI5, XI6), `Modelos.tsx`            | DOC-20/21/22, XI6                                     |
| D. Visualização             | DI35–DI43   | feito  | `Indicador.tsx` (cartões, comparação, Evolução, "Por variável" — XI7, Distribuição, histórico)           | gráficos, DOC-23/24/25, teclado                       |
| E. Análise                  | DI44–DI50   | feito  | os números vêm da API (`analise.ts`); a tela só os mostra                                                | gráficos (média, LSC, LIC na legenda da tabela)       |
| F. Fórmulas                 | DI51–DI59   | feito  | o testador e a prévia usam `avaliarFormula`/`validarFormula` do `@unificar/shared` — a conta do servidor | DOC-20/21/22 ("Resultado: 25.0000", "-25.0000")       |
| G. Lançamentos              | DI60–DI66   | feito  | `Lancamento.tsx` (prévia e selo da meta, aviso do milhar, o digitado fica no erro — XI16)                | DOC-23/24/25, rede que cai                            |
| H. Exportação e série       | DI67–DI70   | feito  | botão "CSV" da visualização (navegação comum: o service worker não guarda `/api`)                        | DOC-26 (baixar e conferir o cache)                    |
| I. Importação               | DI71–DI74   | feito  | `Importacao.tsx` (progresso, "Cancelar envio", 10 primeiros erros, foco no resultado; botão — XI13)      | DOC-26 (formato, erro de milhar, cancelar)            |
| J. Modelos                  | DI75–DI77   | feito  | `Modelos.tsx` (categoria e busca na URL, "Usar este template")                                           | DOC-20                                                |
| K. Planos de ação           | DI78–DI85   | feito  | `PlanosDeAcao.tsx` (cartões, "ATRASADA", Iniciar, Concluir, Vincular, Nova Ação na janela — XI16)        | DOC-27, escopo, só leitura                            |
| L. Dashboard e Conformidade | DI86–DI95   | feito  | `Painel.tsx` (cartões com link só com a permissão — DP-30/XI25, vencidos, vencendo, `#conformidade`)     | DOC-01, DOC-33                                        |
| M. Rotina de vencimento     | DI96–DI104  | —      | só servidor (§13)                                                                                        | —                                                     |
| N. Auditoria                | DI105       | —      | só servidor                                                                                              | —                                                     |
| O. Formatos                 | DI106–DI109 | feito  | `indicadoresComum.tsx` (`num`, `pct1`, selos, `ordenarComoKsort` na escolha do indicador do plano)       | os números conferidos nas tabelas                     |
| P. Endereços antigos        | DI110       | —      | só servidor (o tradutor leva às rotas da §3.2)                                                           | —                                                     |

**Gráficos (XI3).** `componentes/Grafico.tsx` lê o Chart.js 4.4.1 (já
dependência do app) sob demanda, de `componentes/graficoChart.ts`, que
registra só os controladores usados (linha, barra, rosca): o build gera um
pedaço próprio (`graficoChart-*.js`, ~184 KB) que só desce nas telas com
gráfico; nenhum pedido sai para CDN. As cores vêm das variáveis do tema
(`--portal-*`) e o gráfico é redesenhado na troca claro/escuro; com
"reduzir movimento", sem animação. O `<canvas>` tem `role="img"` e nome; ao
lado, a tabela com os mesmos números, oculta visualmente (lida pelo leitor
de tela) e aberta pelo botão "Ver como tabela" — ou já aberta, se o Chart.js
não carregar. O Chart.js só põe `width`/`height` no canvas: nada de estilo em
linha, compatível com a CSP do app (`style-src 'self'`).

**Comparação com o PHP rodando.** O PHP (`php -S 127.0.0.1:8403`, o config
dos testes) e o app (API na 3402) no mesmo banco, a mesma conta, capturas
lado a lado com `deviceScaleFactor` 1 em 1280 px e 390 px de: Dashboard,
lista, modelos, novo, visualização, lançamento, importação e planos. Ficaram
iguais na estrutura, nos textos, nos números e nas cores dos selos. Ajustado
depois da comparação: o cartão de número encolhe o ícone antes do rótulo,
como no PHP (o rótulo só quebra entre palavras; abaixo de 360 px a palavra
longa também quebra, para não rolar de lado); os textos de estado
(`.text-warning`, `.text-info` e companhia) e o `.bg-light` com as cores
legíveis do tema, como o `assets/core/app.css` do PHP faz (o amarelo e o
ciano do Bootstrap ficavam abaixo do contraste AA; a fórmula em `<code>`
ficava rosa). Diferenças que ficam, de propósito:

- a linha de evolução da lista é um traço em SVG de 25 px de altura (no PHP,
  um Chart.js por linha, cujo canvas cresce até a altura da linha — PDI22);
- na visualização, o botão "Importar CSV" (XI13) faz os botões do topo
  descerem para uma segunda linha em 1280 px;
- cada gráfico tem o "Ver como tabela" embaixo;
- os botões de ação dos planos ficam lado a lado (no PHP, a coluna estreita
  os empilha).

**Correções no servidor feitas nesta etapa** (achadas pelo e2e com o socket
de verdade; o `inject` dos testes de integração não as mostrava):

- **Importação sempre "0 lançamentos importados".** A rota marcava o envio
  como cancelado quando `req.raw.destroyed` — e o Node destrói o pedido
  assim que o corpo acaba de ser lido. Toda importação de verdade parava
  antes da primeira linha, sem erro nenhum na tela. Agora vale só a conexão
  caída (`reply.raw.destroyed` ou o socket destruído). Teste:
  `integracao/documentos-indicadores.test.ts`, "importação por um socket de
  verdade" (falha no código do commit anterior com `importados: 0`, passa
  depois).
- **Seletor do topo desatualizado depois da troca do foco em outra aba**
  (o web-03 da parte 1, na lista de indicadores): a resposta da lista passou
  a trazer `setorEmFocoId` (`ListaIndicadoresResposta`), que a tela confere
  com o seletor (`useConferirFoco`); e "Filtrar" sem mudar nada lê a lista de
  novo, como o formulário GET do PHP. Testes: integração ("a lista diz o
  setor em foco que aplicou") e e2e ("setor em foco em duas abas").
- **Teste do fluxo PHP × app que dependia dos ids do banco.** O
  `diferencial/documentos2-fluxos.test.ts` trocava todo `=<id>` da auditoria
  pela marca do id; num banco em que o lançamento removido do PHP ganhou o
  id 90, o `value=90` do PHP virava marca e o do app não. A troca passou a
  valer só nas chaves que levam id (`id`, `indicator`, `data`, `action`).

**Estados, celular, teclado, leitor de tela.** Toda tela tem carregando
(`role="status"`), erro com "Tentar de novo" (falha da lista) ou a página de
erro do módulo (403 "Você não tem permissão para esta ação. Solicite ao
administrador.", 404 com volta à lista e o aviso do PHP) e o vazio com o
texto do PHP. Em 390 px nenhuma tela rola de lado e as tabelas viram
cartões (`tabela-empilhada`, com o rótulo de cada célula) — com textos de
tamanho comum; uma palavra longa sem espaço na categoria, na unidade ou no
rótulo de variável fazia a lista, a visualização e o lançamento rolarem até a
revisão 2 (web2-04, §18: `doc-quebra` nesses textos e e2e a 390 px). Os cartões que são
link têm foco visível; os botões de ícone têm nome; a janela da Nova Ação
fecha com Esc e devolve o foco ao botão; o resultado da importação recebe o
foco. O e2e confere console e CSP em todos os casos (`vigiar`).

**E2E.** `apps/web/e2e/documentos-indicadores.spec.ts` (grava: DOC-20 a
DOC-27, XI6, remover; conta `e2e_ind_gestor`, indicadores próprios "E2E
...") e `documentos-indicadores-telas.spec.ts` (só lê: DOC-01, gráficos,
escopo, DOC-35, DOC-33, XI29, filtros na URL, duas abas, celular, teclado;
contas `e2e_ind_analista`, `e2e_ind_restrito`, `e2e_ind_leitor`,
`e2e_ind_funcionario`, `e2e_ind_so_indicadores`); os indicadores e planos de
exemplo vêm do `e2e/apoio/indicadores.ts`, recriados pelo `preparar.ts`. O
DOC-01 da parte 1 (`documentos-listas.spec.ts`) passou a entrar no
Dashboard. Os gestos são os da pessoa: digitar, colar o endereço numa aba
nova, enviar o arquivo pelo campo, cancelar o envio, voltar e avançar,
reabrir o lançamento.

**O e2e com dois workers.** A suíte inteira roda com `--workers=2`. Os dois
arquivos desta parte não dividem conta com nenhum outro (nem entre si), o que
grava só mexe nos indicadores que o próprio teste cria, e a lista é lida
depois do `aria-busy` sair (a anterior fica na tela enquanto a nova chega):
rodam em paralelo com o resto. Nas execuções completas com dois workers, os
casos que falharam foram os que a §13 já apontava, de arquivos anteriores:
o contador do sino da Qualidade (outro arquivo criou uma notificação para a
mesma conta), a atividade recente da Visão geral (um layout criado pelo outro
worker passou à frente do login), a prévia de um layout pela Intranet
(o `intranet-permissoes` desativa o módulo por um instante, como o
`documentos-permissoes` faz com Documentos), o foco no envio estrangulado
(web-12) e os casos longos da interoperação do editor com o PHP vivo
(prazo). Esses oito arquivos rodam sem nada ao lado: na etapa, todos
formavam o projeto `chromium-sozinho` (a lista `SOZINHOS` do
`playwright.config.ts`); desde a junção ao principal (24/12/2026, §20.4),
três continuam em `SOZINHOS` (`nucleo-notificacoes`, `interoperacao-php` e
`documentos-interoperacao`), no projeto `chromium-sozinho`, que roda depois
das faixas `chromium` e `manutencao` e com um worker só (`dependencies` e
`workers: 1` do projeto), e os outros cinco (`documentos-listas`,
`nucleo-auditoria`, `documentos-permissoes`, `intranet-permissoes` e
`documentos-correcoes2`) estão na lista `EXCLUSIVOS` do principal e rodam no
projeto `exclusivos`, no fim, um de cada vez: nenhuma conferência mudou, só
quem roda ao lado de quem. Os prazos dos casos longos da interoperação do
editor ganharam folga (`FOLGA`), porque a máquina pode estar ocupada por
outro trabalho. Na execução final da etapa (`pnpm e2e --workers=2`, com a
máquina de 4 CPUs sob carga de outras frentes), os 164 casos passaram.
Como um caso que falha no projeto `chromium` impede o `chromium-sozinho`
de começar (é a `dependencies` do Playwright), uma falha ali aparece como
"N não rodaram" nos arquivos de `SOZINHOS` (os de `EXCLUSIVOS` rodam mesmo
assim: o projeto `exclusivos` é o "teardown" do projeto vazio `base`).

**Padrões a confirmar pelo dono, na tela.** Nada novo: os da §13 continuam
como ficaram, e a tela só os mostra — §10 item 24 (todos os gestores com
`documents.approve`, como o PHP), PD2/PD15/PD19 (como o PHP), DP-25 (a meta
"1.000" recusada com a mensagem do milhar ao salvar o indicador), relançar
uma data removida (o formulário avisa "Se já existir lançamento nesta data,
os valores serão substituídos." e o lançamento reaproveita a linha) e §10
item 11 (de hora em hora). Trocar qualquer um continua sendo trocar a
constante da §13.

---

## 15. Estado na etapa deploy (VPS, 23/12/2026)

Preparado, **não ligado** em produção: o executor continua `php`
(`cron.executor`), os timers das tarefas só ligam com `TAREFAS_NODE=1` no
`unificar.env` e nada é publicado antes da virada (plano §2 e §8.5). O
runbook é o `deploy/vps/README.md` (seção 20: Nginx, banco e "Tarefas
agendadas do app novo").

**A rotina de vencimento como tarefa do agendador.** O timer
`deploy/vps/systemd/unificar-tarefa@documentos-vencimentos.timer`
(`OnCalendar=*-*-* *:05:00`, `RandomizedDelaySec=60`, `Persistent=true`;
§10 item 11, padrão a confirmar pelo dono) chama a MESMA unit modelo
`unificar-tarefa@.service` das tarefas do núcleo, **sem complemento**: o
`dist/tarefas.js` só abre o banco pelo socket (nem Redis, nem SMTP, nem
HTTP; quem fala com o SMTP é a `fila-email`), então a rede da unit modelo
(`IPAddressDeny=any`, `IPAddressAllow=localhost`) basta e nenhuma
`ReadWritePaths` é preciso. O `provisionar.sh` (etapa `webapp`) instala o
timer junto com os outros por `webapp_renderizar_tarefas` (todos os
`unificar-tarefa@*.timer` da pasta), confere que toda tarefa do
`dist/tarefas.js --listar` da versão publicada tem timer e só os liga com
`TAREFAS_NODE=1`; o `implantacao.test.ts` confere que a agenda do timer é
a `AGENDA_DOS_VENCIMENTOS` do código. No dia da virada a primeira rodada é
à mão (`systemctl start unificar-tarefa@documentos-vencimentos.service`,
runbook, passo 15), como as do núcleo.

**Privilégios do usuário do banco do Node.** A lista
`deploy/vps/mariadb/webapp-privilegios.txt` já tinha, desde a etapa API, as
cinco tabelas da parte 2 por coluna (§8) e o que a rotina lê (as colunas de
`doc_documents` da parte 1, `users`, `permission_grants`,
`user_group_members`, `doc_user_sectors`) e grava (`notifications` pelo
`notificar`, `mail_queue` pelo `enfileirar`). Conferido de novo contra o
schema Drizzle e contra as mudanças da etapa web (o `setorEmFocoId` da lista
vem da sessão, sem coluna nova): nada mudou. Os testes que conferem
continuam os mesmos — `usuario-do-banco.test.ts` (o bloco da parte 2 com as
21 rotas e a rotina simulada num usuário só com a lista),
`implantacao.test.ts` e, no ensaio, o `conferir_webapp_isolamento` (o banco
recusa `DELETE` em `doc_indicators`).

**Achado desta etapa, corrigido: a importação CSV morria no Nginx entre 1 e
2 MB.** O bloco `location /app/api/documentos/` do
`deploy/vps/nginx/unificar-app.conf` limita o corpo a 1 MB (o `bodyLimit`
padrão do Fastify), mas a importação (XI13) é multipart lido em fluxo, fora
do `bodyLimit`, com teto de 2 MB (`DOCUMENTOS_IMPORTACAO_MAX_BYTES`) mais
64 KB de envelope. Um CSV de 1,5 MB, que a API aceita, recebia do Nginx a
página de erro 413 dele, e a tela mostrava "Erro 413." em vez da mensagem.
O teste que conferia os limites olhava só o `bodyLimit` das rotas e não
pegou. Agora a rota tem `location` própria: `client_max_body_size 2112k`
(o teto + a folga, `FOLGA_DO_ENVELOPE_DA_IMPORTACAO` exportada de
`indicadores/rotas.ts`), acima disso o mesmo 413 em JSON do Node
(`csvGrande`, "O arquivo passa do limite de 2 MB.") e `proxy_read_timeout
90s`, além dos 60 s de `DOCUMENTOS_IMPORTACAO_TEMPO_MS` — ao bater no teto
de tempo o Node para e responde quantas linhas gravou, e um 504 do Nginx
antes disso esconderia da pessoa o que entrou. Três casos novos no
`implantacao.test.ts` amarram o teto ao modelo do `webapp.env` e ao padrão
da API, a mensagem e o tempo, e conferem que a regra pega só a rota da
importação (falham contra o `unificar-app.conf` anterior). O
`smoke-test.sh --app` manda um CSV de 2 MB (chega ao Node, 401 sem sessão)
e um `Content-Length` acima do teto (413 em JSON com a mensagem). Mudar o
teto no `webapp.env` pede mudar o Nginx e a mensagem juntos (comentário no
modelo).

**smoke-test e README.** O `smoke-test.sh --app` ganhou a parte 2: as telas
(`/app/documentos`, que é o Dashboard, `/app/documentos/indicadores`,
`/app/documentos/planos-de-acao`), 401 em JSON com `no-store` sem sessão no
painel, nos indicadores, nos modelos, num indicador, na série, no CSV da
exportação, na tela de importação e nos planos, a importação de 2 MB e o 413
acima do teto, e 1 MB no resto da API dos indicadores. O `--tarefas` já
percorria todos os timers instalados: a `documentos-vencimentos` entra
sozinha (unit válida e, com o executor `node`, a última execução sem falha).
O README ganhou o Nginx da importação, a rotina na tabela das tarefas (sem
complemento de rede), o parágrafo dos privilégios da parte 2 e as linhas da
parte 2 nas tabelas do ensaio.

**Ensaio local** (`deploy/vps/ensaio/ensaio-local.sh tarefas`). A tarefa
roda pela unit modelo preenchida, na imitação da caixa, com o usuário de
banco de produção, contra um documento controlado fictício que vence em 10
dias e um gestor fictício com `documents.approve` (os destinatários do PHP,
§10 item 24):

| Passo                             | O que prova                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| executor `php`                    | sai com 0, "executor é o PHP", nenhum aviso nem e-mail do documento, nenhum registro                                                                                                                                                                                                                                                                 |
| executor `node`                   | um aviso por gestor ativo com a permissão; o do gestor fictício com o marcador `[doc_id=N]`, o título "Documento vence em 10 dias: …" e o link no formato antigo (`index.php?m=documentos&url=documents%2Fview&id=N`); o e-mail na fila (`pending`) com o link absoluto pela origem do `APP_URL`; registro `ok` pela visão; journal só com contagens |
| a hora seguinte                   | a segunda rodada não cria aviso nem e-mail (o "já avisado" pelo marcador)                                                                                                                                                                                                                                                                            |
| `fila-email`                      | entrega os e-mails da rotina ao SMTP de teste local (`sent`)                                                                                                                                                                                                                                                                                         |
| trava                             | com a trava do banco (`unificar:tarefa:documentos-vencimentos:` mais o MD5 do nome do banco, 7 caracteres) ocupada, sai com 0 sem fazer nada                                                                                                                                                                                                         |
| retorno (`unificar-executor php`) | um aviso apagado não volta (quem avisaria é o `cron.php`); o registro não muda. Desde 23/12/2026 vale só como prova da troca do executor: é a contingência R2, sobre o retrato da virada e até a manhã de D+1 (o R1 saiu)                                                                                                                            |

**Resultado do ensaio (23/12/2026, pelo `ensaio.sh` da máquina).** O
`tarefas` passou inteiro nas três rodadas do ensaio: com o executor
`node`, 2 avisos e 2 e-mails do documento fictício (o administrador do
banco do ensaio e o gestor fictício), registro `ok`, a segunda rodada sem
nada novo e a `fila-email` entregando os 2; o `smoke-test.sh --tarefas`
deu "TUDO CERTO" com as três tarefas (`documentos-vencimentos`,
`fila-email`, `limpeza`). No `webapp-testar`, o `smoke-test.sh --app`
passou inteiro pelo Nginx do ensaio (201 conferências, com as novas da
parte 2: as telas, os 401 sem sessão, a importação de 2 MB chegando ao Node
e o 413 em JSON acima do teto), assim como o sandbox do Chromium, o
isolamento (com as recusas novas da parte 2 no banco: excluir indicador,
lançamento ou ação, trocar a unidade de um indicador, reescrever uma ação,
ler a causa e a verificação), a pasta criada pelo PHP, o `X-Forwarded-For`
forjado e o canal sem rastro.

**Achado do e2e pelo Nginx do ensaio, corrigido (só no teste).** O caso
"gráficos sob a CSP" (`documentos-indicadores-telas.spec.ts`) contava os
pedidos "de fora" comparando com a origem da página no momento do pedido;
no primeiro pedido (o login) a página ainda é `about:blank`, e o filtro
final só perdoava `localhost` e `127.0.0.1`. No `pnpm e2e` passava; contra
`https://portal.ensaio.test:18443` (o `E2E_URL` do ensaio), o login caía
como pedido de fora. Agora a origem do app vem do `baseURL` do Playwright.
O app não mudou.

O e2e inteiro pelo Nginx do ensaio, com o usuário de banco de produção e o
Node na caixa da unit: na terceira rodada, 151 casos passaram, 12 ficaram
de fora por só valerem contra o servidor local, e 1 falhou — o web-12
abaixo, antes do ajuste. O caso dos gráficos, já corrigido, passou.

**web-12 (parte 1), endurecido (só no teste).** Com a máquina carregada, o
caso do envio com progresso (`documentos-correcoes2.spec.ts`) falhou em 2
de 4 execuções completas, no `pnpm e2e` e no e2e pelo Nginx do ensaio: com
500 KB a 100 KB/s, o envio às vezes acabava antes de o foco ser olhado, e a
tela já tinha ido para o documento. Agora o foco é olhado logo que o estado
do envio aparece, e o arquivo tem cerca de 1,5 MB (uns 15 s de envio). Com
o ajuste, passou sozinho duas vezes seguidas e no arquivo inteiro.

## 16. Estado na etapa Integrar (23/12/2026)

Fechamento da construção da parte 2 (plano §5): a rodada limpa, a rotina
contra o cron do PHP num banco do ambiente de testes, o roteiro dos
testadores executado no app, os endereços antigos e as colunas conferidos,
e as medições com volume de um hospital grande. Com a parte 1, o módulo
Documentos está inteiro no app. Nada foi ligado em produção (o executor
continua `php`).

### 16.1 Rodada limpa

Com `node_modules` e `dist` apagados, os bancos recriados e
`pnpm install --frozen-lockfile --offline`: `pnpm typecheck`,
`pnpm lint`, `pnpm test`, `pnpm e2e --workers=2` e
`pnpm verificar:permkeys`. Tudo verde, de primeira:

- `pnpm typecheck`, `pnpm lint` (eslint e Prettier) e
  `pnpm verificar:permkeys` ("catálogo em dia (8 módulos, 248
  permissões)");
- `pnpm test`: shared 84, db 90 e documentos 82 testes; api com 100
  arquivos passando e 2 pulados (as medições desta parte e as do núcleo,
  que só rodam com `MEDIR_DOC2=1` e `MEDIR=1`), 1 180 testes passando e 11
  pulados;
- `pnpm e2e --workers=2`: 164 passaram em 8,1 min (os arquivos que mexem
  em estado global no projeto `chromium-sozinho`, §14).

### 16.2 A rotina contra o cron do PHP num banco do ambiente de testes

`apps/api/test/diferencial/documentos-vencimentos-semeado.test.ts` (além
do diferencial da etapa API, em banco de teste, que continua): o banco é
semeado pelo `scripts/ambiente-testes.php` (o Alvará que vence em 20 dias,
o Plano vencido há 9, o POP do ano que vem, as contas fictícias com os
seus grupos) e, por cima, ganha documentos nas bordas: um que vence hoje,
um no limite dos 30 dias e um um dia fora dela, um removido, um não
controlado, um sem setor, um com `<`, `&` e aspas no título e na
categoria e um vencido há 40 dias; um gestor sem e-mail e um inativo (os
dois com `documents.approve`); e dois avisos de antes do Alvará, um de 2 h
(não repete) e um de 25 h (avisa de novo), com os ids do próprio ambiente.
Duas cópias do mesmo banco: o `php cron.php --module=documentos` numa e o
comando de verdade da tarefa (`tarefas.ts documentos-vencimentos`, com
`cron.executor = node`) na outra. Conferido, e passando:

- **as mesmas linhas, por id:** o `CHECKSUM TABLE` de todas as tabelas
  antes e depois mostra que o PHP muda só `notifications` e, em
  `settings`, a marca do `cron.php` (`cron.sem_isolamento`); o Node,
  `notifications`, `mail_queue` e, em `settings`, só a chave do registro
  da execução — nada mais; as notificações novas são iguais por id
  (pessoa, módulo, tipo, título, mensagem com o `[doc_id=N]`, link
  relativo no formato antigo, lida);
- **as mesmas mensagens:** o assunto e o corpo (decodificado) que o PHP
  entregou ao SMTP de teste são os que o Node gravou na `mail_queue`; a
  `fila-email` do núcleo depois entrega ao mesmo SMTP as mesmas
  mensagens, com o link absoluto pela origem do `APP_URL`;
- **o envio desligado, como o ambiente vem** (`mail.enabled = 0`): as
  mesmas notificações, e nenhum e-mail sai nem fica na fila (correção
  desta etapa, §16.6);
- **a segunda-feira** (os vencidos: o Plano de 9 dias e um de 40), com o
  PHP sob a libfaketime;
- **o executor trocado no meio, sem envio em dobro** (plano §8.5): o PHP
  roda e o Node, depois da troca, não avisa de novo. Até 23/12/2026 havia
  também o passo de volta ao PHP antes de a fila sair (retorno R1: o PHP
  entregava a fila uma vez só e não avisava de novo); o R1 saiu com a
  decisão sem prazo de retorno, e o bloco saiu do
  `documentos-vencimentos-semeado.test.ts` na junção com o branch principal
  (24/12/2026, §20.4). Na contingência R2 o PHP volta sobre o retrato da
  virada, até a manhã de D+1, sem nada do que o Node gravou depois.

O diferencial também rodou à mão no banco do roteiro (§16.3): a tarefa
pelo `dist/tarefas.js`, com o executor no Node, avisou o Alvará às duas
contas com `documents.approve` (o administrador e a Qualidade), com o link
antigo e o marcador, e não enfileirou e-mail (o envio do ambiente vem
desligado). O registro da execução só traz contagens.

A rotina fica no agendador do núcleo como a tarefa `documentos-vencimentos`
(`AGENDA_DOS_VENCIMENTOS`, `*-*-* *:05:00`; o timer do VPS repete a agenda
e o `implantacao.test.ts` confere; §15). No dia da virada, o cron do PHP do
módulo para pelo executor único (`cron.executor`), como as tarefas do
núcleo.

### 16.3 Roteiro dos testadores no ambiente de testes

Os casos de `docs/roteiro-de-testes/documentos.md` reescritos para o app
estão em [`roteiro-documentos.md`](roteiro-documentos.md), com os mesmos
códigos (DOC-01 a DOC-38) e dois casos novos (DOC-39, a rotina disparada à
mão, e DOC-40, o link antigo gravado na notificação). Os que a parte 2
mudou ou criou rodam passo a passo em
`apps/web/e2e-ambiente/documentos.roteiro.ts`, contra um app já no ar, só
por HTTP e com as contas de teste do ambiente:

```bash
php ../scripts/ambiente-testes.php <banco> --recriar
# suba a API (build de produção) com DB_NAME=<banco>, na porta que quiser;
# para o DOC-39 e o DOC-40, dispare antes a tarefa com o executor no Node:
#   (settings: cron.executor = node) node apps/api/dist/tarefas.js documentos-vencimentos
cd apps/web && AMBIENTE_URL=http://localhost:<porta> AMBIENTE_VENCIMENTOS_RODOU=1 \
  npx playwright test -c playwright.ambiente.config.ts
```

Semeie de novo antes de repetir: os casos gravam (o DOC-20 cria o indicador
que o DOC-23 a DOC-27 usam). Resultado nesta etapa, no banco recém-semeado
e com a API do build de produção: **16 de 16 casos passaram** (DOC-01,
DOC-02, DOC-20 a DOC-27, DOC-33, DOC-35, DOC-37, DOC-38, DOC-39 e DOC-40;
31,6 s). Os casos só da parte 1 foram executados na integração dela
([`porte-documentos.md`](porte-documentos.md#153-casos-do-roteiro-no-ambiente-de-testes))
e as telas deles não mudaram.

Nenhum defeito do app apareceu. Quatro passos do roteiro estavam errados e
foram corrigidos no roteiro e no arquivo de execução: o setor do Dashboard
aparece na saudação (a opção do seletor não é texto visível) e as opções
do seletor trazem o código ("Qualidade (QUA)"), como no portal; no DOC-21
as variáveis precisam do rótulo (sem ele, a recusa é a da variável, antes
da fórmula, como no PHP); no celular, o menu do módulo abre pelo botão
**Menu do módulo** (o **Alternar navegação** abre os módulos do topo); e a
categoria do Alvará no ambiente é "Licença / Alvará".

### 16.4 Endereços antigos, colunas e agendador

- **Tradutor (DI110):** os padrões antigos da parte 2 (`dashboard`,
  `reports`, `indicators`, `indicators/dashboard`, `/templates`,
  `/create`, `/view`, `/edit`, `/data`, `/import`, `/export` e
  `/actions`, com e sem id no caminho, e os que só gravam e não têm tela)
  estão em `apps/api/src/modulos/documentos/enderecosAntigos.ts`, cada um
  com o caso em `apps/api/test/diferencial/nucleo-tradutor.test.ts`. O
  DOC-40 abre pelo sino o link gravado no formato antigo pela rotina.
- **Colunas lidas e gravadas:** a tabela da §8 confere com o código e com
  `deploy/vps/mariadb/webapp-privilegios.txt` (o `usuario-do-banco.test.ts`
  e o `schema-confere` passam). A única leitura nova desta etapa é a do
  `mail.enabled` efetivo pela rotina (o `SELECT` em `settings` já existia).
- **Agendador:** §16.2.

### 16.5 Medições

`apps/api/test/integracao/documentos2-medicoes.test.ts` (só com
`MEDIR_DOC2=1`, fora do `pnpm test`), numa cópia do banco de testes com
volume de um hospital grande e fictício: 2 000 indicadores com 24 meses
cada, um indicador com 60 000 lançamentos diários e duas variáveis (acima
do teto `DOCUMENTOS_SERIE_MAX_PONTOS`), 3 000 ações e 3 000 documentos
controlados (300 vencendo, 150 vencidos). Pela pilha da API
(`app.inject`): a mediana e o máximo de 5 pedidos depois de um de
aquecimento, o pico de RSS e de heap do processo Node acima do repouso
(amostrado a cada 5 ms) e as consultas ao banco por pedido. Máquina de 4
CPUs compartilhada com outras frentes.

| Tela ou operação                                           | Mediana | Máximo | Consultas | RSS (pico) | Heap (pico) | Resposta |
| ---------------------------------------------------------- | ------- | ------ | --------- | ---------- | ----------- | -------- |
| Lista de indicadores (2 001, teto 500)                     | 386 ms  | 459 ms | 10        | 53 MB      | 43 MB       | 214 KB   |
| Lista filtrada (busca)                                     | 22 ms   | 41 ms  | 9         | 2 MB       | 7 MB        | 7 KB     |
| Dashboard                                                  | 106 ms  | 123 ms | 13        | 3 MB       | 11 MB       | 31 KB    |
| Visualização do indicador grande (200 recentes + análise)  | 343 ms  | 455 ms | 8         | 58 MB      | 57 MB       | 31 KB    |
| Série JSON do indicador grande (teto de 50 000 pontos)     | 300 ms  | 479 ms | 4         | 43 MB      | 1 MB        | 3,4 MB   |
| Exportação CSV (10 000 lançamentos)                        | 297 ms  | 465 ms | 27        | 7 MB       | 36 MB       | 346 KB   |
| Exportação JSON                                            | 529 ms  | 631 ms | 27        | 23 MB      | 87 MB       | 1,6 MB   |
| Planos de ação (3 000, teto 1 000)                         | 31 ms   | 33 ms  | 5         | 2 MB       | 11 MB       | 326 KB   |
| Formulário de lançamento                                   | 5 ms    | 10 ms  | 4         | 0          | 2 MB        | —        |
| Modelos                                                    | 5 ms    | 19 ms  | 2         | 0          | 3 MB        | 21 KB    |
| Lançamento no indicador grande                             | 11 ms   | 13 ms  | 14        | 0          | 5 MB        | —        |
| 5 visualizações do indicador grande ao mesmo tempo (total) | 653 ms  | —      | 45        | 12 MB      | 67 MB       | —        |
| Importação de 5 000 linhas (o teto; 185 KB)                | 14,2 s  | —      | 40 005    | 1 MB       | 94 MB       | —        |

**A rotina de vencimento**, 300 documentos vencendo × 12 destinatários (10
gestores fictícios e os dois administradores do banco de testes, todos com
`documents.approve`, DI98), com o envio ligado: o Node gravou 3 600
notificações e enfileirou 3 600 e-mails em 11,4 s (25 238 consultas; pico
de RSS de 0,1 MB acima do repouso), e a segunda rodada, que não avisa de
novo, levou 1,9 s. O `cron.php --module=documentos` na outra cópia do
mesmo banco levou 11,3 s para as mesmas 3 600 notificações e mandou os 3 600
e-mails na hora a um SMTP de teste local; no Node, quem fala com o SMTP é
a `fila-email` do núcleo (medida em
[`porte-nucleo.md`](porte-nucleo.md)), em lotes, fora da rotina.

Leitura:

- **Os tetos explícitos seguram o pior caso.** O PHP carrega a série
  inteira na visualização e na exportação; o app lê os 200 recentes para a
  tabela, a série até `DOCUMENTOS_SERIE_MAX_PONTOS` (50 000) para os
  gráficos e a análise, 10 000 no CSV e 500 indicadores na lista (como o
  PHP). A memória do pior pedido (a série de 3,4 MB e as 5 visualizações
  simultâneas) fica abaixo de 70 MB acima do repouso.
- **A exportação ficou 8 vezes mais rápida nesta etapa** (CSV de 2,47 s
  para 0,30 s; JSON de 2,20 s para 0,53 s), pela correção da consulta dos
  valores (§16.6).
- **A importação** faz 8 consultas por linha (a mesma transação por
  linha do PHP, com o `SELECT … FOR UPDATE` da chave única): 5 000 linhas
  em 14 s, com folga sobre o teto de tempo `DOCUMENTOS_IMPORTACAO_TEMPO_MS`
  (60 s) e o `proxy_read_timeout` do Nginx (90 s, §15).
- **A rotina** custa no Node o mesmo que no PHP, e não segura conexão com
  o SMTP.

### 16.6 Correções desta etapa (cada uma com teste)

1. **Exportação e visualização lentas com muitos lançamentos.** O
   `lancamentosRecentes` lia os valores das variáveis com a junção com
   `doc_indicator_variables` e um `IN` de 1 000 ids; a partir de 1 000
   (`in_predicate_conversion_threshold`), o MariaDB troca o `IN` por uma
   tabela derivada e o plano passava a ler a tabela de valores inteira
   pelo índice da variável, a cada lote — 1,4 s só nisso para os 10 000
   lançamentos do CSV. Agora os valores saem pelo índice de `data_id`, em
   lotes de 500 (`LOTE_DOS_VALORES`), sem a junção, e o código da variável
   vem numa consulta pelos ids que apareceram (o mesmo `INNER JOIN` de
   antes, em duas consultas). Teste:
   `apps/api/test/integracao/documentos-indicadores-valores.test.ts` (as
   consultas que saem, as linhas lidas pelo servidor ao lado de um
   indicador com 40 000 valores e os valores certos em cada lançamento).
2. **Rotina com o envio de e-mail desligado.** O `send_mail` do PHP recusa
   na hora quando o envio está desligado, e o e-mail não sai nem depois. O
   app enfileirava mesmo assim: a fila do núcleo guardava a mensagem como
   retida e a mandaria, com o prazo já velho, no dia em que o envio fosse
   ligado. Agora a rotina olha o `mail.enabled` efetivo (o mesmo
   `configDoEmail` da fila) e não enfileira. Teste: o caso "envio
   desligado" do diferencial semeado (§16.2).
3. **Ordem dos avisos.** O app ordenava os documentos por id; o PHP não
   ordena, e a ordem é a do plano do banco (a do índice da validade). Com
   o `ORDER BY` a mais, as notificações saíam com os mesmos conteúdos e
   ids trocados. Agora o `SELECT` é o do PHP, e as notificações e os
   e-mails saem com os mesmos ids. Teste: "as mesmas linhas por id" do
   diferencial semeado.
4. Só nos testes: a medição da rotina conta os destinatários de verdade (o
   banco de testes tem administradores com `documents.approve`), e o
   roteiro teve os quatro passos da §16.3 corrigidos.

Nenhum defeito novo do PHP nesta etapa; PDI1 e PDI4 (§6) continuam como
estavam (o PDI4 foi corrigido no PHP pela U6 depois, em 23/12/2026; §20.4).

### 16.7 Estado final dos requisitos

| Bloco                         | Requisitos  | Estado                                                                                                                                                                                                                      |
| ----------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Módulo, menu e entrada     | DI1–DI6     | Feito. Menu na ordem do PHP (`documentos-regras`), entrada no Dashboard (XI29), DOC-01 e DOC-02 no roteiro                                                                                                                  |
| B. Lista de indicadores       | DI7–DI20    | Feito. Teto de 500 como o PHP; fluxos no diferencial com o mesmo gesto; DOC-20 e DOC-38                                                                                                                                     |
| C. Cadastro e edição          | DI21–DI34   | Feito. DI34 diverge de propósito (PDI1: o app confere escopo e existência, 404)                                                                                                                                             |
| D. Visualização e análise     | DI35–DI43   | Feito. 200 recentes na tabela; série com teto explícito (§16.5)                                                                                                                                                             |
| E. Análise estatística        | DI44–DI50   | Feito. Diferencial contra o `analysis.php` (XI30 aprovada)                                                                                                                                                                  |
| F. Motor de fórmulas          | DI51–DI59   | Feito. Um módulo em `packages/shared`, conferido contra os 197 goldens, o `excecoes.json` e o `formula.php` em entradas aleatórias; DOC-21 e DOC-22                                                                         |
| G. Lançamentos                | DI60–DI66   | Feito. DP-25 com a leitura F7 e relançar data removida reaproveitando a linha (§5, padrões a confirmar); DOC-23 a DOC-25                                                                                                    |
| H. Exportação e série         | DI67–DI70   | Feito. CSV de até 10 000; 8 vezes mais rápido nesta etapa (§16.6)                                                                                                                                                           |
| I. Importação CSV             | DI71–DI74   | Feito. Tetos explícitos (2 MB, 5 000 linhas, 60 s; Nginx em 2 112 KB, §15); DOC-26                                                                                                                                          |
| J. Modelos                    | DI75–DI77   | Feito. 34 modelos, fórmulas válidas; DOC-20                                                                                                                                                                                 |
| K. Planos de ação             | DI78–DI85   | Feito. Teto de 1 000; DOC-27                                                                                                                                                                                                |
| L. Dashboard e Conformidade   | DI86–DI95   | Feito. DP-30 estendido aos cartões (§5); DOC-01, DOC-02 e DOC-33                                                                                                                                                            |
| M. Rotina de vencimento       | DI96–DI104  | Feito. Tarefa do agendador, diferencial contra o cron em banco de teste e no banco do ambiente (§16.2); §10 item 24 como o PHP (padrão a confirmar); XI11 em paridade com o PHP desde a U6 (PDI4 corrigido nos dois, §20.4) |
| N. Auditoria                  | DI105       | Feito. Pelo serviço do núcleo, só ids e contagens                                                                                                                                                                           |
| O. Formatos e detalhes do PHP | DI106–DI109 | Feito                                                                                                                                                                                                                       |
| P. Endereços antigos          | DI110       | Feito. Tradutor com teste (§16.4); DOC-40                                                                                                                                                                                   |

## 17. Revisão, rodada 1 (23/12/2026)

Cada achado confirmado foi corrigido com um teste de regressão. A prova de
cada teste: o defeito foi reintroduzido no código (mutante), o teste falhou,
e o código voltou. Os testes novos:

- `apps/api/test/unidade/documentos2-revisao1.test.ts` (unidade);
- `apps/api/test/integracao/documentos2-revisao1.test.ts` (integração, com
  espião de consultas e três ambientes de tetos);
- `apps/api/test/integracao/documentos2-responsavel-inativo.test.ts`;
- `apps/api/test/diferencial/documentos-indicadores-regras.test.ts`
  (coleta e validação sorteadas, 160 formulários, PHP × app);
- `apps/api/test/diferencial/documentos-importacao.test.ts` (corpus de
  importação, PHP × app, 26 arquivos + divergências);
- `apps/api/test/diferencial/documentos-indicadores-telas.test.ts` (números
  da lista, da visualização e do Dashboard, HTML do PHP × API);
- `apps/web/e2e/documentos-revisao1-parte2.spec.ts` (web1-01, web1-02,
  web1-04).

### 17.1 Servidor

| Id                  | O que mudou                                                                                                                                                                                                                                                                                         | Teste (e o mutante que ele mata)                                                                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| seg1-01             | Cabeçalho indexado uma vez (`indiceDoCabecalho`, a primeira posição de cada chave do `==` do PHP 8, em vez de `findIndex` por variável); teto de colunas por linha (`TETOS_INDICADORES.colunasNaImportacao`, 1 000) no leitor, com "Linha N: mais de M colunas…"; o relógio começa antes da leitura | integração (cabeçalho de 2 MB com 200 variáveis: 422 em poucos ms, laço de eventos livre) e unidade; mutante "leitor sem teto" falha nos dois                            |
| seg1-02 / carga1-02 | Visualização e série leem só data e valor (sem `observations`); histórico sem observações; observação, descrição, causa raiz e verificação com teto de 65 535 bytes UTF-8 (a coluna TEXT), com mensagem                                                                                             | integração (consultas sem `observations`; 65 536 bytes → 422, 65 535 → grava); mutantes "sem teto de bytes" e "visualização lendo observações" falham                    |
| seg1-03             | A lista de planos corta a descrição no banco (`LEFT(description, 80)`); descrição e causa raiz com o teto de bytes                                                                                                                                                                                  | integração (o SQL tem `LEFT`, a resposta 80 caracteres); mutante "descrição inteira" falha                                                                               |
| carga1-01           | Exportação CSV e JSON em fluxo, lendo os lançamentos em lotes de 200 por data (chave única); estimativa de tamanho no banco antes de começar e teto `DOCUMENTOS_EXPORTACAO_MAX_BYTES` (CSV → volta à visualização com aviso; JSON → 413)                                                            | integração (dois lotes para 301 lançamentos, mesmo conteúdo; tetos 413/303); mutante "lote de 100 mil" falha                                                             |
| carga1-03           | Teto total de pontos da lista (`DOCUMENTOS_LISTA_MAX_PONTOS`): as séries mais longas são cortadas por igual (`tetoPorSerie`), a contagem N continua a de verdade e a resposta diz `limiteDasSeries`                                                                                                 | integração (teto 1 000: séries de 330, N 900); mutante "sem teto total" falha                                                                                            |
| carga1-05           | Os "já avisados" da rotina lidos uma vez por execução e tipo (`avisadosNaJanela`), não um `LIKE` por par documento × pessoa                                                                                                                                                                         | integração (no máximo 2 consultas a `notifications`, sem repetir aviso); mutante "jaAvisado por par" falha                                                               |
| carga1-06           | Importação: variáveis lidas uma vez e um INSERT de valores por linha                                                                                                                                                                                                                                | integração (30 linhas → 30 INSERTs de valores); mutante "um INSERT por variável" falha                                                                                   |
| seg1-04             | O CSV da parte 1 neutraliza fórmula (`semFormula`) em Código, Título, Categoria, Setor, Responsável e Arquivo — o PD16 corrigido no app também na parte 1, o que torna verdadeira a justificativa de XI22                                                                                           | integração (linha com `'+SUM(…)`); mutante "Título sem neutralizar" falha; `documentos-fluxos.test.ts` (parte 1) continua igual ao PHP byte a byte nos casos sem fórmula |

### 17.2 Fidelidade

| Id      | O que mudou                                                                                                                                                                                                                                                                                                                                  | Teste (e o mutante que ele mata)                                                                                                                                                                               |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| fid1-01 | Os diferenciais prometidos agora existem: coleta e validação sorteadas contra o harness (`coletarIndicador`) e o POST do PHP de verdade; corpus de importação PHP × app; números das telas (lista, visualização, Dashboard) com e sem foco, escopo total e restrito. Os cabeçalhos de `regras.ts` e `importacao.ts` citam os arquivos certos | M1 (trocar a ordem de "Periodicidade inválida." e "Direção da meta inválida.") falha no sorteio; M2 (sem o aviso de milhar na coluna `valor`) falha no corpus; "N da lista errado" falha nos números das telas |
| fid1-02 | Arquivo escolhido de 0 byte → "Arquivo vazio ou formato inválido." (como o PHP); só a parte sem nome de arquivo é "Selecione um arquivo CSV."                                                                                                                                                                                                | corpus (caso "arquivo de 0 byte", igual ao PHP) e integração; mutante "0 byte como Selecione" falha                                                                                                            |
| fid1-03 | A data da importação aceita o que o PHP grava certo: `dd/mm/aaaa`, `AAAA-M-D`, `AAAA/M/D`, `AAAAMMDD` e com hora (hora ignorada), sempre com dia de calendário real                                                                                                                                                                          | corpus ("datas da revisão 1", igual ao PHP) e integração; mutante "data estrita" falha                                                                                                                         |

### 17.3 Telas

| Id      | O que mudou                                                                                                                                                                                                                                                                                                               | Teste                                                                                                                                          |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| web1-01 | Importação: os dados da tela não buscam de novo com o foco da janela (`refetchOnWindowFocus: false`, `staleTime: Infinity`), o fim do envio marca as outras consultas sem buscar (`refetchType: 'none'`) e um erro de nova busca com dados na tela não troca a tela pelo erro. Visualização: o mesmo, sem a busca no foco | e2e com GET 502 e a aba saindo e voltando: o resultado da importação fica na tela, nenhuma nova busca; a visualização continua com o histórico |
| web1-02 | Dashboard e Planos de ação recebem `setorEmFocoId` e conferem o seletor do topo (`useConferirFoco`), como a lista                                                                                                                                                                                                         | e2e com duas abas (o foco trocado na outra aba aparece no topo sem recarregar); integração (`setorEmFocoId` no painel e nos planos)            |
| web1-03 | O formulário de edição traz o responsável gravado mesmo inativo, marcado "(inativo)" (como XI4); "Atualizar" sem mexer mantém o responsável                                                                                                                                                                               | integração `documentos2-responsavel-inativo.test.ts`; mutante "formulário só com os ativos" falha                                              |
| web1-04 | Selos de acreditação em `text-bg-info` (texto escuro); "Ver quais" e o texto apagado das linhas atrasadas na cor de perigo do tema; `<code>` em cartão, alerta e tabela na cor do texto                                                                                                                                   | e2e mede o contraste (WCAG 2.1, primeiro fundo opaco) de cada ponto: ≥ 4,5:1                                                                   |

Limites honestos dos testes de tela desta rodada: o e2e de web1-01 passa
com a correção, mas também passou no build sem ela (o cenário não monta a
nova busca que falha no build de produção), então não prova o defeito; os
e2e de web1-02 e web1-04 ficaram como `test.fixme` (o de web1-02 não monta a
volta do foco no build de produção; o de web1-04 ainda acusa um ponto abaixo
de 4,5:1 depois da correção). A parte de servidor de web1-02
(`setorEmFocoId` no painel e nos planos) tem teste de integração; web1-03 tem
teste de integração com mutante. Fica para a rodada 2.

Na rodada 2 (web2-02 e web2-03, §18.3) esses limites caíram: o e2e de web1-01
prova o defeito (service worker bloqueado e o apoio que chega ao TanStack — o
mutante sem a correção falha), e os de web1-02 e web1-04 deixaram de ser
`test.fixme` e passam.

### 17.4 Divergências novas ou alteradas (§4)

- **XI2**: agora verdadeiro também para a exportação (em fluxo, lotes de 200) e
  para a lista (teto total de pontos, `limiteDasSeries` e o aviso
  `seriesLimitadas`, que só passou a aparecer na tela na correção das
  correções, §19); a série (`api/indicator-data`) e o histórico da
  visualização não trazem mais as observações (só a exportação as tem).
- **XI8**: a importação aceita as formas de data que o PHP grava certas
  (fid1-03); as que ele grava erradas ou manda ao banco com erro são "data
  inválida" (PDI23; XI15 para o texto do banco).
- **XI13**: teto de 1 000 colunas por linha, com a linha na mensagem.
- **XI22**: a justificativa ("o mesmo tratamento do CSV da parte 1") passou a
  valer — a parte 1 também neutraliza fórmula (seg1-04; PD16 corrigido no app).
- **Novas**: 65 535 bytes UTF-8 em observação, descrição, causa raiz e
  verificação (o PHP deixa o banco recusar ou cortar); teto de bytes da
  exportação (`DOCUMENTOS_EXPORTACAO_MAX_BYTES`, padrão 64 MiB); responsável
  inativo mantido no formulário (PDI24).

### 17.5 Estado final dos requisitos afetados

- DI7–DI20 (lista): feito; números iguais ao PHP pelo diferencial das telas
  (com e sem foco, total e restrito); teto total de pontos explícito.
- DI21–DI34 (cadastro): feito; ordem das mensagens pelo sorteio contra o PHP;
  responsável inativo mantido (divergência deliberada).
- DI35–DI43 (visualização): feito; cartões iguais ao PHP; sem ler
  observações.
- DI60–DI66 (lançamentos): feito; teto de bytes da observação.
- DI67–DI70 (exportação e série): feito; exportação em fluxo com teto;
  série sem observações.
- DI71–DI74 (importação): feito; corpus PHP × app, datas e 0 byte como o PHP,
  teto de colunas, sem bloquear o processo.
- DI78–DI85 (planos): feito; descrição cortada no banco, tetos de bytes,
  foco conferido na tela.
- DI86–DI95 (Dashboard): feito; números iguais ao PHP; foco conferido na
  tela.
- DI96–DI104 (rotina): feito; uma consulta de "já avisados" por execução.

Os §7 e §16.7 continuam valendo com estes testes somados; os testes que eles
prometiam e não existiam (fid1-01) são os desta seção.

## 18. Revisão, rodada 2 (23/12/2026)

Mesma regra da rodada 1: cada achado confirmado foi corrigido com um teste de
regressão, e a prova do teste é o mutante — o defeito reintroduzido no
código, o teste falhando, o código de volta. Os testes novos ou alterados:

- `apps/api/test/integracao/documentos2-revisao2.test.ts` (integração, 18
  casos, com espião de consultas, contadores do MariaDB e quatro ambientes de
  tetos);
- `apps/api/test/diferencial/documentos-regras.test.ts` (CSV contra o PHP:
  byte a byte e leitura RFC 4180) e o caso `lerCsvRfc4180` do harness
  (`test/diferencial/php/documentos.php`, o `fgetcsv` com escape vazio);
- `apps/api/test/diferencial/documentos-numeros.test.ts` (`ksort` com chaves em
  ciclo, contra o PHP);
- `apps/api/test/unidade/implantacao.test.ts` (chaves `DOCUMENTOS_*` no
  modelo e no `.env.example`);
- `apps/api/test/unidade/docs-ancoras.test.ts` (ids repetidos nos defeitos do
  PHP);
- `apps/web/e2e/documentos-revisao2-parte2.spec.ts` (web2-01, web2-04) e
  `apps/web/e2e/documentos-revisao1-parte2.spec.ts` (web2-02, web2-03 e os
  testes de web1-01, web1-02 e web1-04, que deixaram de ser `test.fixme`).

### 18.1 Servidor e carga

| Id        | O que mudou                                                                                                                                                                                                                                                                                                                                                    | Teste (e o mutante que ele mata)                                                                                                                                                                                                                                    |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg2-01   | `linhaCsv` (`modulos/documentos/csv.ts`) dobra toda aspa do campo (RFC 4180), também depois de uma barra; o PHP escreve `\"` como está e a aspa fecha o campo num leitor RFC 4180, abrindo uma célula que podia começar com `=` (PDI25). Vale para o CSV da lista de documentos (parte 1) e o do indicador. O resto do formato segue o do PHP (D33)            | integração: CSV do indicador e da parte 1 com `\";=9+9` lidos como RFC 4180 (as células esperadas, nenhuma começando com `=`); diferencial: byte a byte nos arquivos sem `\"` (≥ 30), leitura RFC 4180 de todos (≥ 100). Mutante "escape como o PHP" falha nos dois |
| seg2-02   | A importação confere o indicador em cada linha, dentro da transação da linha: `SELECT ... FOR UPDATE` no indicador, relê setor e `deleted_at` e reaplica o escopo de quem importa (lido uma vez por pedido). Se o indicador foi removido ou saiu do escopo, para com o total já gravado e `interrompida: 'indicador'`, com a mensagem na tela (XI20 estendida) | integração: 3 000 linhas com, no meio, a troca do setor, a remoção e o `DELETE` por outra pessoa — nenhuma linha depois da mudança, `interrompida: 'indicador'`. Mutante "sem conferir por linha" falha nos três (`interrompida` nula)                              |
| carga2-01 | A vaga de exportação vem antes da estimativa (a soma dos tamanhos das observações lê os textos); a estimativa conta direto em `doc_indicator_data` a partir da data de corte dos 10 000 mais recentes (`ORDER BY reference_date DESC LIMIT 1 OFFSET`), sem tabela derivada — nada de tabela temporária em disco                                                | integração: `Created_tmp_disk_tables` não muda; limite 20 → 20 lançamentos; sem vaga → 429 sem nenhuma consulta com `LENGTH(observations)`. Mutantes "tabela derivada" (4 tabelas em disco) e "estimativa antes da vaga" falham                                     |
| carga2-02 | A exportação de indicadores tem vagas próprias no processo (os mesmos `DOCUMENTOS_CSV_SIMULTANEOS`, `_FILA` e `_ESPERA_MS`; a vaga por pessoa continua a da parte 1) e um teto de tempo da vaga à entrega (`DOCUMENTOS_EXPORTACAO_TEMPO_MS`, 10 min): quem lê devagar demais tem a conexão cortada e a vaga volta                                              | integração com dois leitores que não leem: o CSV da parte 1 segue 200; a exportação de indicador recebe 503 e, passado o teto (1,5 s no teste), 200. Mutantes "vagas da parte 1" e "sem teto de tempo" falham (503 em vez de 200)                                   |
| carga2-03 | A estimativa conta as observações em dobro (pior caso do escape: aspas e barras viram 2 bytes) e a saída em fluxo conta os bytes escritos: passou do teto, a resposta é cortada (`comTetoDeBytes`), com o id do indicador no log                                                                                                                               | integração (teto 64 KiB): 40 000 aspas → 413 / 303 `exportacao-grande`; 15 000 `CHAR(1)` (6 bytes no JSON, 1 na estimativa) → corte em ≤ 65 536 bytes, JSON incompleto; o pequeno sai inteiro. Mutantes "sem o dobro" e "sem contar bytes" falham                   |
| carga2-04 | Os "já avisados" da rotina (`avisadosNaJanela`) leem só a janela: o menor id dentro dela sai de uma varredura para trás pela chave primária (`corteDaJanela`, passos de 1 000) e a consulta leva `id >= ?`. Nenhum índice novo em tabela do PHP                                                                                                                | integração: 20 000 notificações antigas e 2 recentes → menos de 5 000 leituras de linha (`Handler_read%`), o mesmo resultado do `jaAvisado`. Mutante "sem `id >=`" falha (22 003 leituras)                                                                          |
| carga2-05 | Lista de indicadores e série com teto por pessoa (`DOCUMENTOS_LISTA_POR_PESSOA`, padrão 2): acima, 429 com `retry-after` e "Há consultas de indicadores suas em andamento. Tente de novo em instantes."                                                                                                                                                        | integração (teto 1): 6 pedidos simultâneos da mesma pessoa → ao menos um 429 e um 200; outra pessoa, 200. Mutante "sem teto" falha (nenhum 429)                                                                                                                     |
| carga2-06 | `DOCUMENTOS_LISTA_MAX_PONTOS`, `DOCUMENTOS_LISTA_POR_PESSOA`, `DOCUMENTOS_EXPORTACAO_MAX_BYTES` e `DOCUMENTOS_EXPORTACAO_TEMPO_MS` no `deploy/vps/webapp/webapp.env.modelo` e no `.env.example`, com o padrão da API e o que cada uma faz; o comentário das vagas do CSV diz que a exportação de indicador tem as suas                                         | unidade (`implantacao.test.ts`): toda chave `DOCUMENTOS_*` da API está nos dois arquivos com o padrão da API. Mutante "chave tirada do modelo" falha                                                                                                                |

### 18.2 Fidelidade

| Id      | O que mudou                                                                                                                                                                                                                                                                                                                         | Teste (e o mutante que ele mata)                                                                                                                                          |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| fid2-01 | `ordenarComoKsort` usa o `zend_sort` do PHP 8 portado à letra (redes fixas até 5, inserção até 16, o híbrido da libc++ acima, desempate pela ordem de entrada). O comparador de chaves do PHP não é transitivo quando inteiros e textos começados por dígito se misturam (10 < "5S" < 9 < 10); o `sort` do V8 chegava a outra ordem | diferencial: 3 300 listas sorteadas com chaves em ciclo, de 3 a 60 itens, iguais ao `ksort` do PHP, e o caso do achado `['11','9','5S','10']`. Mutante "sort do V8" falha |
| fid2-02 | XI17 ganhou teste: atrasada = prazo antes de hoje (São Paulo) na lista, nos cartões dos planos e no Dashboard                                                                                                                                                                                                                       | integração: prazos ontem, hoje e amanhã → atrasada só ontem; cartão 1; Dashboard +1. Mutantes "`<=` hoje" na lista, nos cartões e no Dashboard falham                     |
| fid2-03 | XI9 ganhou teste: os filtros de categoria e acreditação só trazem as dos setores da pessoa, e o setor em foco não os muda (como o PHP)                                                                                                                                                                                              | integração com pessoa restrita a um setor. Mutantes "categorias de todos os setores", "categorias pelo foco" e "acreditações de todos os setores" falham                  |
| fid2-04 | XI2 ganhou teste: lista com 501 indicadores → os 500 primeiros pelo nome, `totalAntesDoTeto` 501 e `limitada`; planos com 1 001 ações → 1 000 itens, total 1 001 e `limitada`                                                                                                                                                       | integração. Mutantes "sem o +1 do teto" (`limitada` falsa) e "planos sem corte" (1 001 itens) falham                                                                      |
| fid2-05 | XI28 ganhou teste: tipo fora da lista e prazo inválido (`xyz`, `2026-02-30`, `abc`, `31/12/2026`) → 422 "Erro ao registrar ação." sem gravar; `0` e vazio → prazo nulo; `2026-02-28` gravado                                                                                                                                        | integração. Mutante "sem conferir tipo e prazo" falha (500 do banco em vez de 422)                                                                                        |
| fid2-06 | PDI21 e PDI22 estavam definidos duas vezes no §6 (a tabela e a lista da revisão 1): os da revisão 1 viraram PDI23 e PDI24, e as citações do §17.4 foram corrigidas                                                                                                                                                                  | unidade (`docs-ancoras.test.ts`): cada id da seção "Defeitos do PHP achados" de um documento de porte é definido uma vez só. Mutante "PDI23 de volta a PDI21" falha       |

### 18.3 Telas

| Id      | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                               | Teste                                                                                                                                                                                                                                                                                                                             |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| web2-01 | A rota de exportação declara a volta sem sessão (`voltaSemSessao`): aberta pelo navegador sem sessão, 303 para `/app/entrar?volta=/documentos/indicadores/<id>` (id fora do formato: volta à lista); sem a permissão de exportar, 303 para a visualização com `?aviso=sem-permissao`; sem vaga (429/503), 303 com `?aviso=exportacoes-demais`. O `fetch` continua recebendo 401/403/429 em JSON                                                           | integração: navegação sem sessão → 303 com a volta, `fetch` → 401; sem permissão → 303 com o aviso e corpo vazio, `fetch` → 403 JSON; sem vaga → 303 com o aviso. e2e com duas abas (Sair na B, "CSV" na A) → tela de entrada com a volta. Mutante "sem `voltaSemSessao`" falha nos dois (no e2e a aba fica na URL da exportação) |
| web2-02 | `portal.css` ganhou as regras de estado dos alertas que o `assets/core/app.css` do PHP tem (`.alert-success`, `-warning`, `-danger`, `-info` com `--portal-X-soft` de fundo e `--portal-X-text` de texto). Sem elas o fundo era o `#f8d7da` do Bootstrap com o texto da marca: "Ver quais" no aviso de vencidos dava 4,46:1                                                                                                                               | e2e de web1-04 (axe, contraste) deixou de ser `test.fixme` e passa; antes da correção falhava com 4,4615:1 em "Ver quais"                                                                                                                                                                                                         |
| web2-03 | O apoio `voltarParaAba` dispara `visibilitychange` no `document` com `bubbles: true` (o TanStack escuta na `window`; o evento sem bolha não chegava) e os dois testes de web1-01 rodam com o service worker bloqueado (`serviceWorkers: 'block'`): com ele, a busca da tela passa pelo `fetch` do worker, que o `page.route` não intercepta, e a contagem ficava em 0 mesmo quando a tela buscava de novo. web1-02 e web1-04 deixaram de ser `test.fixme` | os testes de web1-01 matam agora o mutante "sem `refetchOnWindowFocus: false`" na importação e na visualização (contagem 2 e 1, esperado 0). Com o apoio antigo, o mesmo mutante passava em web1-01 e web1-02 falhava por tempo — o apoio antigo não chegava ao TanStack                                                          |
| web2-04 | `doc-quebra` (`overflow-wrap: anywhere; min-width: 0`, e `white-space: normal` em `.badge` e `.input-group-text`) na categoria e na unidade da lista, no nome, na unidade e nos rótulos de variável da visualização (`.doc-tabela-configuracao td`) e nos rótulos e unidades do lançamento                                                                                                                                                                | e2e a 390 px com nome, categoria, rótulo, título e descrição de 70 caracteres sem espaço e unidades de 48: lista, visualização, lançamento e planos sem rolagem lateral (`semRolagemHorizontal`). Antes da correção: `scrollWidth` 917 na lista                                                                                   |

Limites desta parte: o "antes" de web2-04 foi provado por uma rodada que
falhou antes da correção (não por mutante, porque a correção é só CSS em
quatro telas); os planos de ação já não rolavam e entram no teste para não
regredir. O teste de web2-02 é o de web1-04 da rodada 1, que agora roda.

### 18.4 Divergências novas ou alteradas (§4)

- **XI2**: agora com teste (fid2-04).
- **XI9**, **XI17**, **XI28**: agora com teste (fid2-03, fid2-02, fid2-05).
- **XI20**: vale também para a importação, linha a linha, e a importação ganha
  um motivo de parada, `interrompida: 'indicador'` (seg2-02).
- **XI22**: aspas sempre dobradas; o CSV difere do PHP byte a byte só nos
  campos que têm `\"` (seg2-01, PDI25). A mesma divergência vale para o D33 da
  parte 1 (nota no fim de `porte-documentos.md`).
- **Novas**: vagas próprias da exportação de indicadores no processo e teto de
  tempo de 10 min (carga2-02); estimativa com o dobro das observações e corte
  da saída no teto de bytes (carga2-03); teto de lista e série por pessoa, com
  429 (carga2-05); a exportação aberta pelo navegador volta à tela com aviso
  em vez de mostrar JSON — sem sessão, à entrada com volta à visualização; sem
  permissão ou sem vaga, à visualização com o aviso (web2-01).
- **Resíduo aceito (fid2-01)**: com chaves em ciclo (categorias ou
  acreditações como "5S" junto de "9" e "10"), a ordem dos grupos da
  Conformidade depende da ordem em que chegam ao `ksort`. O porte do
  `zend_sort` dá a mesma ordem do PHP para a mesma entrada; nas acreditações,
  porém, a entrada vem de um `SELECT DISTINCT` sem `ORDER BY` no PHP, e a
  consulta do app é outra (só os setores da pessoa, XI9), então a ordem pode
  diferir. Só a ordem dos grupos muda (nenhum número), e só com esses nomes.

### 18.5 Estado final dos requisitos afetados

- DI7–DI20 (lista): feito; filtros com o escopo testado (XI9), 500 com aviso
  testado (XI2), ordem dos grupos como a do PHP também com chaves em ciclo
  (resíduo nas acreditações, §18.4); teto de consultas por pessoa; a 390 px
  sem rolagem com palavras longas.
- DI35–DI43 (visualização): feito; a 390 px sem rolagem com palavras longas;
  o link "CSV" volta à tela com aviso quando não pode exportar.
- DI60–DI66 (lançamentos): feito; a 390 px sem rolagem.
- DI67–DI70 (exportação e série): feito; CSV com aspas dobradas (RFC 4180);
  vagas próprias, teto de tempo, estimativa sem tabela temporária e depois da
  vaga, teto de bytes também na saída; série com teto por pessoa.
- DI71–DI74 (importação): feito; escopo e remoção conferidos a cada linha.
- DI78–DI85 (planos): feito; atrasada testada (XI17), validação do tipo e do
  prazo testada (XI28), 1 000 com aviso testado; a 390 px sem rolagem.
- DI86–DI95 (Dashboard): feito; atrasados como a lista (XI17).
- DI96–DI104 (rotina): feito; "já avisados" só na janela, pela chave
  primária.
- Configuração do VPS: as quatro chaves novas no modelo, conferidas pelo
  `pnpm test`. No ensaio local, `subir` e `validar` passaram com o modelo
  novo (modelo preenchido sem marcador sobrando, `shellcheck` sem avisos); o
  passo `webapp` não rodou nesta máquina porque o usuário `deploy` não
  alcança a pasta onde estava o repositório (limite do ambiente, não do
  modelo).

## 19. Revisão: correção das correções (23/12/2026)

A verificação das rodadas 1 e 2 achou sete pontos em que a correção não
fechava o achado (ou o teste não pegava a volta do defeito). Mesma regra das
rodadas anteriores: cada um corrigido com um teste que falha sem a correção e
passa com ela, provado por mutante — o defeito reintroduzido, o teste
falhando, o código de volta. Os testes novos ou alterados:

- `apps/api/test/integracao/documentos2-revisao3.test.ts` (integração, 6
  casos: carga1-06, seg2-02 em três formas, web1-02 e fid1-03);
- `apps/api/test/integracao/documentos2-revisao1.test.ts` (o caso de
  carga1-06 da rodada 1 conta as conferências do mapa das variáveis);
- `apps/api/test/unidade/documentos2-revisao1.test.ts` (as formas de data da
  importação, aceitas e recusadas);
- `apps/api/test/diferencial/documentos-importacao.test.ts` (dois casos novos
  no corpus, contra o PHP, e o caso de divergência de XI8 refeito);
- `apps/web/e2e/documentos-revisao3-parte2.spec.ts` (carga1-03, web2-04,
  vc2-web-01) e `apps/web/e2e/documentos-revisao1-parte2.spec.ts` (web1-02
  nos planos, invertido).

### 19.1 Servidor

| Id        | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Teste (e o mutante que ele mata)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| carga1-06 | A importação guardava o mapa código → id das variáveis lido uma vez no começo: se outra pessoa tirava uma variável no meio (edição com `confirmarRemocaoDeVariaveis`), a linha seguinte gravava o valor com o id apagado e caía na chave estrangeira ("Linha N: erro ao gravar."). Agora, na transação de cada linha e depois da trava do indicador, uma consulta de assinatura (`COUNT`, `MAX(id)` e `MD5` dos pares id:código de `doc_indicator_variables`) confere o mapa; mudou, ele é relido (`mapaDasVariaveis`). A edição também trava o indicador antes de trocar as variáveis, então a primeira leitura depois da trava já vê a troca confirmada. Continua um INSERT de valores por linha                                                                                                           | integração: 3 000 linhas com `aa` e `bb` e, depois da linha 200, a edição de outra pessoa que tira `bb` → 3 000 importadas, nenhum erro, 3 000 lançamentos só com `aa`. O caso da rodada 1 passou a contar 30 assinaturas e no máximo 2 leituras do mapa em 30 linhas. Mutante "sem reler o mapa" falha ("Linha 206: erro ao gravar.")                                                                                                                                                                                                                                         |
| seg2-02   | A conferência por linha da rodada 2 reaplicava o escopo lido uma vez no começo do pedido (memorizado): tirar a pessoa do setor, desativar o setor ou retirar a permissão de importar no meio não parava a importação, enquanto o lançamento avulso no mesmo instante já dava 404. Agora (`conferenciaDaImportacao`) cada linha relê, na transação dela e depois da trava do indicador, o vínculo da pessoa com o setor do indicador (`vinculadaAoSetorAgora`, as mesmas condições do escopo: vínculo, setor ativo, da unidade); a cada segundo (`RELER_PERMISSOES_MS`) relê também a conta ativa e as permissões `indicators.import` e `sectors.view_all` (instância nova de `Permissoes`, sem o cache do pedido). Perdeu: para com o total gravado e `interrompida: 'indicador'`                            | integração, com uma importação longa e a mudança no meio: vínculo apagado e setor desativado (`is_active = 0`) → `interrompida: 'indicador'`, no máximo uma linha depois da mudança, e o lançamento avulso 404; concessão `indicators.import` retirada → para em até um segundo. Mutantes "escopo memorizado" (vínculo e setor desativado: `interrompida` nula) e "sem reler as permissões" (segue até o fim) falham                                                                                                                                                           |
| fid1-03   | A rodada 1 recusava `AA-MM-DD`, que o PHP grava certo (o strtotime lê ano-mês-dia e o MariaDB grava a mesma data, com a mesma regra de século), sob a justificativa "defeito (como X5)", falsa para essa forma. Sondadas no PHP 8.4 com o MariaDB estrito, forma a forma (a data que o strtotime lê × a que o banco grava), a importação passou a aceitar também `AA-M-D` (00–69 → 20xx, 70–99 → 19xx), `AAA-M-D` (o ano como é: 0126) e a hora com 1 dígito em cada parte, depois de espaços ou de `T` (`1:2`, `7:5:9`, `T7`). Continuam "data inválida" as formas em que o PHP valida uma data e grava outra — `12/01/05` (validada 01/12/2005, gravada 2012-01-05), `26.01.06` (26/01/2006 × 2026-01-06), `6-01-08` (2006 × 0006), mês ou dia zero — e o texto que o banco recusa. XI8 e PDI23 reescritos | unidade (as formas aceitas e as recusadas); diferencial contra o PHP: corpus "ano de 2 dígitos com hífen" e "ano de 3 dígitos e hora com 1 dígito", iguais ao PHP também nas recusas do strtotime, e o caso de divergência refeito (o PHP grava as 5 linhas em datas diferentes das validadas; o app recusa as 5); integração: 4 aceitas e 3 recusadas, gravadas nas datas certas. Mutantes "só ano de 4 dígitos" (unidade, corpus e integração), "barra e ponto com 2 dígitos aceitos" (caso de divergência) e "sem 3 dígitos nem hora de 1 dígito" (unidade e corpus) falham |

Limite de seg2-02: a retirada de uma permissão vale em até um segundo (as
linhas gravadas nesse intervalo ficam); o vínculo com o setor e o setor
desativado valem na linha seguinte. Ler as permissões a cada linha custaria
três consultas por linha numa importação de até 60 s.

### 19.2 Telas

| Id         | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Teste (e o mutante que ele mata)                                                                                                                                                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| carga1-03  | O servidor já cortava as séries da lista no teto total de pontos e respondia `limiteDasSeries`, mas nenhuma tela o lia: a tendência de um indicador com muitos lançamentos passava a usar só os mais recentes, sem aviso. Agora a lista mostra o aviso `seriesLimitadas` ("Indicadores com muitos lançamentos (marcados com \*): a tendência de cada um usa os N lançamentos mais recentes.") e marca com `*` a tendência de cada indicador cortado (N maior que o limite), com o recorte no `title` e no texto para leitor de tela. A tendência não é recalculada sobre a série inteira: o teto existe justamente para não ler a série inteira | e2e com a resposta da lista ajustada (`limiteDasSeries` 100; um indicador com 300 lançamentos, outro com 40): aviso visível, `*` e o recorte só no de 300. Mutantes "sem o aviso" e "sem a marca" falham, cada um na sua asserção                          |
| web1-02    | O e2e da rodada 2 nos planos esperava "Todos" — o mesmo valor que o foco fixo em 0 dá — e a integração só olhava o foco 0: `setorEmFocoId` fixo em 0 nos planos ou no painel passava. O e2e agora parte de "Todos" e troca para um setor na outra aba (a tela tem de mostrá-lo); a integração grava o foco num setor e confere o painel e os planos com esse id, e depois com 0                                                                                                                                                                                                                                                                 | integração (painel e planos com o setor em foco gravado) e e2e com duas abas. Mutantes "foco 0 nos planos" (integração; e2e mostra "Todos os setores" em vez de "Enfermagem (ENF)") e "foco 0 no painel" (integração) falham                               |
| web2-04    | A 390 px a fórmula longa sem espaço, dentro de `<code>`, ainda alargava a visualização: o `code { word-wrap: break-word }` do reboot do Bootstrap vence o `overflow-wrap: anywhere` herdado de `.doc-quebra` e não reduz a largura mínima da célula. Agora `.doc-quebra code` e `.doc-tabela-configuracao code` têm o `overflow-wrap: anywhere` deles                                                                                                                                                                                                                                                                                           | e2e a 390 px com três variáveis de código com 30 caracteres e a fórmula `((c1+c2)/(c2+c3))*(c1/c3)*100` com esses códigos: visualização, importação e lançamento sem rolagem lateral. Mutante "sem a regra do `code`" falha (`scrollWidth` 1 051 para 390) |
| vc2-web-01 | A importação guardava o "Formato esperado" com `staleTime: Infinity` e o cache padrão de 5 min: voltar à tela na mesma aba, depois de as variáveis mudarem em outra, mostrava as antigas (e o modelo de CSV sem a coluna nova). Agora com `gcTime: 0`, como o lançamento e o formulário: ao sair da tela o cache vai embora e a volta busca de novo; dentro da tela continua sem busca de fundo (web1-01)                                                                                                                                                                                                                                       | e2e: a aba A abre a importação (só `aa`) e volta à visualização pelo link "Voltar"; a aba B troca as variáveis para `aa` e `bb`; A abre a importação de novo → `bb` aparece, com duas buscas. Mutante "sem `gcTime: 0`" falha (`bb` não aparece)           |

Os mutantes da web foram provados com o build de produção, dois a dois em
arquivos diferentes (aviso e regra do `code` num build; marca e `gcTime`
noutro): em cada build falharam só os testes dos dois mutantes, e o terceiro
passou.

### 19.3 Divergências e defeitos do PHP alterados

- **XI2**: o corte das séries da lista agora aparece na tela (carga1-03). O
  §17.4 dizia que havia o aviso `seriesLimitadas`: a mensagem existia, a tela
  não a mostrava.
- **XI8**: reescrita — as formas que a importação aceita, as que recusa e o
  motivo de cada uma (fid1-03).
- **XI20**: a importação relê o vínculo com o setor a cada linha e as
  permissões a cada segundo, em vez do escopo do começo do pedido (seg2-02).
- **PDI23**: reescrito. Saíram `26-01-05` e `2026-1-05 1:2`, que o PHP grava
  certo (2026-01-05) e o app passou a aceitar; entraram `12/01/05`,
  `26.01.06` e `6-01-08`, com a reprodução.

### 19.4 Estado final dos requisitos afetados

- DI7–DI20 (lista): o corte das séries avisado e marcado na tendência.
- DI35–DI43 (visualização): a fórmula longa também cabe a 390 px.
- DI71–DI74 (importação): mapa das variáveis conferido a cada linha; vínculo
  com o setor relido a cada linha e permissões a cada segundo; as datas que o
  PHP grava certas, inclusive `AA-M-D`, `AAA-M-D` e a hora com 1 dígito; o
  "Formato esperado" atual ao voltar à tela.
- DI78–DI85 (planos) e DI86–DI95 (Dashboard): o foco trocado num setor
  testado na integração e na tela.

## 20. Conferência final (23/12/2026)

Fechamento da etapa 2: a crítica de completude contra o PHP do módulo, a
especificação (DI1–DI110), o código, os testes e os documentos; as
correções do que faltava, cada uma com teste; e a rodada limpa numa cópia
limpa do branch (§20.3).

### 20.1 Crítica de completude

Conferido item a item, sem achado novo de comportamento:

- **Telas e rotas.** As 21 ações do `indicators.php` (lista, painel,
  cadastro, modelos, edição, gravação, remoção, visualização, lançamento,
  exportação, importação e as quatro dos planos), o `dashboard_index`, o
  `reports`, o `api_indicator_data` e os redirecionamentos do `profile`
  têm rota na API (§3.1, 20 rotas, a exportação com dois formatos), tela na
  web (§3.2) ou padrão no tradutor (DI110), com a mesma permissão do
  `core_require` de cada ação (matriz na integração; revisões 1 e 2).
- **Menu, permissões e entrada**: DI1–DI6 (DOC-01, `documentos-regras`
  contra o closure do PHP, XI29).
- **Rotina, e-mails e notificações**: DI96–DI104 contra o `cron.php` em duas
  cópias do mesmo banco (`documentos-vencimentos`, 9 casos, e
  `documentos-vencimentos-semeado`, 4 casos, no banco do ambiente de
  testes); marcador `[doc_id=N]`, link antigo nas notificações, link
  absoluto com a origem do `APP_URL` no e-mail, fuso de São Paulo, envio
  desligado sem enfileirar, segunda-feira sob a libfaketime.
- **Exportações e importação**: CSV e JSON (DI67–DI70) e o corpus da
  importação contra o PHP (DI71–DI74, XI8, XI15, PDI12, PDI23).
- **Divergências**: cada XI da §4 (e as alteradas nas §17.4, §18.4 e §19.3)
  tem o teste que a prova; os mutantes das revisões estão nas §17 a §19.
- **Itens de fechamento da §5 do plano**: padrões antigos no tradutor
  (§16.4, `nucleo-tradutor.test.ts`); roteiro dos testadores reescrito
  ([`roteiro-documentos.md`](roteiro-documentos.md), DOC-01 a DOC-40, e
  `e2e-ambiente/documentos.roteiro.ts`, §16.3); colunas lidas e gravadas
  (§8, conferida de novo abaixo); a rotina no agendador com diferencial
  contra o cron do PHP (§16.2).
- **Dependência nova**: só o `chart.js` 4.4.1 (com `@kurkle/color` 0.3.4)
  da especificação (§11). Nenhuma outra em todas as etapas.

O que faltava, corrigido nesta conferência:

| O que                                                                                                                                                                                                                                                                                                | Correção                                                                                                                                                  | Teste (e o mutante)                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O ponto de troca "relançar uma data removida" (§5, item 4) só tinha teste do caminho adotado; o caminho "como o PHP" (`DataJaUsada`, "Erro ao salvar dados.") nunca rodava, e o comentário da constante citava um teste que não existia                                                              | `gravarLancamento` recebe `reusarRemovido` (padrão: `REUSAR_LANCAMENTO_REMOVIDO`); as rotas não o passam. O comentário cita os testes que provam o padrão | `integracao/documentos2-fechamento.test.ts`: com `false`, recusa e a transação volta inteira (linha removida, valor e variáveis de antes); sem o parâmetro, a mesma linha reaproveitada. Mutante "ignora o parâmetro" falha |
| Os pontos de troca dos itens 6 (janela do Dashboard) e 9 (CSV sem coluna de valor) da §5 não citavam teste                                                                                                                                                                                           | Os valores ficam fixados no mesmo arquivo; o comportamento já estava provado contra o PHP                                                                 | `documentos2-fechamento.test.ts`, `documentos-indicadores-telas` (números do Dashboard) e `documentos-importacao` (caso PDI12)                                                                                              |
| §8 desatualizada depois das revisões: as variáveis também gravam `code` (a troca de maiúsculas, XI18) e a importação relê o vínculo com o setor e as permissões (seg2-02); a rotina usa o `id` das notificações como corte (carga2-04)                                                               | §8 atualizada; o `webapp-privilegios.txt` já cobria tudo (o `usuario-do-banco.test.ts` faz a importação inteira com o usuário de produção)                | —                                                                                                                                                                                                                           |
| Documentos fora deste: `arquitetura.md` dizia "faltam as telas"; o `README.md` não citava os e2e das revisões, a medição nem o roteiro da parte 2; o `porte-documentos.md` ainda dizia que a parte 2 era a próxima etapa (e o X16 da entrada); o `migracao-total.md` não tinha o estado do DOC1–DOC9 | Notas datadas e trechos atualizados nos quatro                                                                                                            | `docs-ancoras.test.ts`                                                                                                                                                                                                      |

### 20.2 O que a junção com o branch principal precisa saber

Este branch saiu de `9ec2aea` (22/12/2026). Desde então o branch principal
mudou o que segue, e a junção tem de acertar:

- **PDI4 corrigido no PHP pela U6** (correções urgentes de 23/12/2026,
  `ce85abb` no principal): o `check_expiring` passou a cortar o título da
  notificação pela mesma régua do app (`tituloDaNotificacao`, XI11) e a
  seguir adiante quando um aviso falha. Depois da junção, o caso "XI11" de
  `diferencial/documentos-vencimentos.test.ts` — que espera o PHP parar com
  "ERRO:" e gravar zero notificações — tem de virar paridade (os dois
  cortam igual e avisam todos); o PDI4 sai da lista dos defeitos em
  produção; e os dois diferenciais da rotina (o de banco de teste e o
  semeado) precisam rodar de novo, porque a U6 também mudou a gravação das
  notificações do módulo no PHP (`models/notification.php` e
  `core/src/Notifications.php`).
- **Decisão sem prazo de retorno** (23/12/2026): pela nota "Frentes em
  andamento" do plano no principal, esta etapa segue o princípio antigo até
  a junção e os ajustes do documento de porte são feitos nela. O que aqui
  depende do princípio antigo: o link das notificações no formato antigo
  (o tradutor o leva à tela nova; continua útil até D+1, no R2) e gravar
  tudo no formato que o PHP lê (nenhuma tabela nova, nenhum `ALTER`).
- **Arquivos divididos alterados por este branch**:
  - menu e rotas: `apps/api/src/modulos/documentos/modulo.ts` (itens da
    parte 2 nas posições do PHP e `jobs: [tarefaVencimentos]`),
    `apps/api/src/modulos/documentos/rotas.ts`, `apps/web/src/menus.ts`,
    `apps/web/src/main.tsx`, `apps/web/src/paginas/documentos/comum.tsx`;
  - parte 1 dos Documentos: `csv.ts` (neutralização de fórmula e aspas da
    RFC 4180), `escopo.ts` (`vinculadaAoSetorAgora`), `enderecosAntigos.ts`
    (DI110);
  - configuração: `apps/api/src/config.ts`, `webapp/.env.example`,
    `deploy/vps/webapp/webapp.env.modelo` (chaves `DOCUMENTOS_*`);
  - banco: `packages/db/src/schema/documentos.ts` e
    `deploy/vps/mariadb/webapp-privilegios.txt` (as quatro tabelas da parte
    2 por coluna);
  - deploy: `deploy/vps/nginx/unificar-app.conf` (importação CSV),
    `deploy/vps/smoke-test.sh`, `deploy/vps/ensaio/ensaio-local.sh`,
    `deploy/vps/README.md` e o timer novo
    `deploy/vps/systemd/unificar-tarefa@documentos-vencimentos.timer`;
  - testes de outros: `integracao/nucleo-arquivos.test.ts` (só o teste:
    a rota de teste devolve o corpo), `integracao/usuario-do-banco.test.ts`,
    `unidade/implantacao.test.ts`, `unidade/docs-ancoras.test.ts`,
    `diferencial/nucleo-tradutor.test.ts`, `diferencial/documentos-regras.test.ts`;
  - web e e2e: `apps/web/package.json` e `pnpm-lock.yaml` (`chart.js`),
    `estilos/portal.css` (cores dos alertas, como o `app.css` do PHP) e
    `estilos/telas.css`, `playwright.config.ts` (projeto `chromium-sozinho`
    e a lista `SOZINHOS`), `e2e/apoio/contas.ts` (seis contas novas),
    `e2e/preparar.ts`, `documentos-listas`, `documentos-correcoes`,
    `documentos-correcoes2` e `interoperacao-php`; o
    `playwright.ambiente.config.ts` e o `e2e-ambiente` no
    `apps/web/tsconfig.json` são iguais byte a byte aos das outras frentes;
  - documentos: `arquitetura.md`, `migracao-total.md`, `porte-documentos.md`,
    `README.md`.
- **Catálogo de permissões e núcleo**: o catálogo gerado não mudou (as
  chaves da parte 2 já existiam; `verificar:permkeys` em dia). O código de
  produção do núcleo não mudou nesta etapa.
- **Para rodar depois da junção**: a trava das tarefas (`GET_LOCK` com o
  nome `unificar:tarefa:<nome>`) valia para o servidor MariaDB inteiro, então
  os testes de trava de frentes diferentes rodando ao mesmo tempo podiam
  colidir (no principal, desde a carga1-06, o nome leva o MD5 do nome do
  banco, e a colisão some entre bancos diferentes); no e2e, uma falha no projeto `chromium` impede o
  `chromium-sozinho` de começar (os arquivos de `SOZINHOS` aparecem como
  "não rodaram").

### 20.3 Rodada limpa final

Numa cópia limpa do branch (`git clone` do worktree, `checkout` de
`9df02ff`, o `config.php` copiado, sem `node_modules` nem `dist`, bancos
recriados, `pnpm install --frozen-lockfile --offline`), com os comandos
pesados pela trava da máquina e a saída real:

| Verificação                                                                          | Resultado                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                                                                     | ok (42 s)                                                                                                                                                                                                                                                                                                                                                                   |
| `pnpm lint` (eslint e prettier)                                                      | ok (104 s)                                                                                                                                                                                                                                                                                                                                                                  |
| `pnpm verificar:permkeys`                                                            | ok                                                                                                                                                                                                                                                                                                                                                                          |
| `pnpm test` (banco `unificar_doc2_final_teste`)                                      | ok: api 1 357 passaram e 11 pulados (as medições, fora do `pnpm test`); shared 84, db 90, documentos 82                                                                                                                                                                                                                                                                     |
| `pnpm e2e --workers=2` (API na 3440, PHP na 8440)                                    | ok: 173 passaram (8,3 min), sem repetir nenhum                                                                                                                                                                                                                                                                                                                              |
| Diferenciais do módulo no PHP 8.4 (os 9 da parte 2, os 2 da parte 1 e o do tradutor) | ok: 12 arquivos, 232 casos                                                                                                                                                                                                                                                                                                                                                  |
| `php tests/caracterizacao/verificar.php` (8.3)                                       | ok: 7 alvos idênticos ao golden (346 divergências aprovadas)                                                                                                                                                                                                                                                                                                                |
| `php tests/ambiente/testar.php`                                                      | ok: 199, nenhuma falha                                                                                                                                                                                                                                                                                                                                                      |
| `bash -n` e `shellcheck -x` (os 12 scripts de `deploy/vps`)                          | ok                                                                                                                                                                                                                                                                                                                                                                          |
| Ensaio do VPS (`ensaio.sh`: subir, validar, webapp, tarefas, parar e limpar)         | ok: subir, validar (nginx -t, php-fpm -t, systemd-analyze, `shellcheck` sem avisos), webapp (o Node na caixa da unit, 200 pelo Nginx), tarefas (`documentos-vencimentos` pela unit com o usuário de produção: com o executor `php` não faz nada; com o `node` avisa 2 e enfileira 2, não repete na hora seguinte e respeita a trava; timer `*-*-* *:05:00`), parar e limpar |

Tudo passou de primeira. O PHP não mudou de comportamento: o
`verificar.php` e o `testar.php` dão o mesmo resultado das etapas
anteriores.

### 20.4 Junção com o branch principal (24/12/2026)

O merge em `integra/2` acertou o que a §20.2 listava:

- **XI11 em paridade** (U6): o caso de `diferencial/documentos-vencimentos.test.ts`
  compara os dois lados — o PHP sai com 0 e sem "ERRO:", as notificações do
  Node são as do PHP (título de 190 caracteres terminado em "…", um aviso por
  gestor) e o SMTP de teste recebe do Node o mesmo que recebeu do PHP. Os
  dois diferenciais da rotina (o de banco de teste e o semeado) rodaram de
  novo em PHP 8.3 e 8.4. O PDI4 saiu da lista dos defeitos em produção.
- **Decisão sem prazo de retorno** (23/12/2026): o link do e-mail no
  formato antigo vale pelo tradutor (XI12, sem "retorno ao PHP"); o bloco do
  retorno R1 saiu do `documentos-vencimentos-semeado.test.ts` (plano §5, a
  lista da etapa 11); a linha "retorno" do ensaio vale só como prova da troca
  do executor (R2, até a manhã de D+1). Procurados no documento e nos testes
  da etapa: "prazo de retorno", "retorno ao PHP", "R1" e "o PHP de retorno";
  o que sobra são as notas datadas que contam a decisão.
- **Trava por banco**: o ensaio e esta especificação usam o nome com o MD5 do
  banco (`unificar:tarefa:documentos-vencimentos:` + 7 caracteres), o do
  núcleo no principal.
- **Responsável inativo** (PDI24, decisão do dono de 23/12/2026, plano §10,
  item 5: o valor gravado continua aceito mesmo inativo e aparece marcado
  "(inativo)"; escolher um inativo novo continua recusado): o servidor passou
  a recusar o inativo novo — no cadastro e na troca, o responsável inativo
  vira "sem responsável" (um id que não existe segue o caminho do PHP: a
  chave estrangeira recusa a gravação, e o diferencial sorteado continua
  igual), e o gravado continua numa edição que não mexe nele (`integracao/documentos2-responsavel-inativo.test.ts`, os
  dois casos). Na revisão da junção (int2r-02), o comentário do
  `regras.ts` passou a dizer o mesmo, e o id que não existe ganhou teste: no
  `documentos2-responsavel-inativo` (cadastro e edição recusados com "Erro
  ao criar/atualizar indicador", nada gravado nem trocado) e, contra o PHP
  de verdade, no `diferencial/documentos-indicadores-regras.test.ts` (os
  dois param na chave estrangeira com a mesma mensagem, sem linha).
- **Gráficos com as cores do tema** (etapa 4 no principal): o `Grafico.tsx`
  lê `coresDoTema()` (`web/src/tema.ts`, AP23) e redesenha quando o tema muda
  também no modo automático (o aparelho troca de esquema) e quando a folha
  da marca chega; a tabela equivalente para o leitor de tela continua. O e2e
  `aparencia-juncao.spec.ts` ("gráficos dos Documentos (parte 2)…") confere a
  série na primária do tema no claro e no escuro, o contraste (rótulos 4,5:1,
  séries e meta 3:1) e a tabela; sem a troca, a série continua na primária do
  claro depois de o aparelho ir para o escuro e o teste falha.
- **Contraste nas três paletas**: o Dashboard, a lista, o formulário, a
  visualização, os modelos, o lançamento, a importação e os planos de ação
  entraram nos laços do `aparencia-juncao.spec.ts` (claro, escuro e
  automático com o aparelho escuro). No escuro, o "Ver quais" da lista
  (4,13:1) e a descrição de uma ação atrasada nos planos (3,18:1) usavam o
  `--portal-danger-text`, calculado para a paleta clara; agora usam o texto
  do tema sobre o fundo suave (`--portal-alerta-texto`), como os alertas.
- **Projetos do Playwright**: o principal já tinha a lista `EXCLUSIVOS`
  (projeto `exclusivos`, o "teardown" do projeto vazio `base`, no fim e um
  de cada vez) e o projeto `modulo-desligado` da etapa 9. Dos oito arquivos
  que a parte 2 punha em `SOZINHOS`, cinco já estavam em `EXCLUSIVOS`
  (`documentos-listas`, `nucleo-auditoria`, `documentos-permissoes`,
  `intranet-permissoes` e `documentos-correcoes2`) e ficaram só lá; os
  outros três (`documentos-interoperacao`, `interoperacao-php` e
  `nucleo-notificacoes`) continuam em `SOZINHOS`, no projeto
  `chromium-sozinho`, que depende de `chromium` e `manutencao`, e o
  `modulo-desligado` passou a depender do `chromium-sozinho` (cada faixa
  depende só da anterior). A §14 e o `README.md` do webapp descrevem a
  divisão.
- **Frescor da rotina no smoke-test** (revisão da junção, int2r-01): o
  `prazo_da_tarefa` do `deploy/vps/smoke-test.sh` (carga1-05, do principal)
  não conhecia a `documentos-vencimentos`, que caía no prazo da diária
  (26 h); como roda de hora em hora, aos :05 (o mesmo timer da
  `manutencao-rotina`), o prazo passou a ser 3 h, a tarefa entrou na lista
  fixa das que têm de ter timer (sem depender do `dist/tarefas.js`) e o
  `deploy/vps/README.md` cita os dois. O
  `integracao/executor-unico.test.ts` (carga1-05) reprova um "ok" de 4 h
  atrás e aprova um de 70 min; com o smoke de antes, o teste falha.

## 21. Velocidade do porte

Medida no fechamento, para refazer a conta da §11 do plano
([`migracao-total.md`](migracao-total.md), §11.7: "o primeiro ponto de
conferência é a etapa 2").

### 21.1 Linhas

**PHP portado: 5 728 linhas** nos 17 arquivos só da parte 2 —
`controllers/indicators.php` (1 112), `controllers/dashboard.php` (154),
`controllers/reports.php` (11), `models/indicator.php` (484),
`includes/formula.php` (365), `includes/analysis.php` (172),
`includes/indicator_templates.php` (480), as sete telas de
`views/indicators/` (2 053), `views/dashboard/index.php` (423),
`cron/check_expiring.php` (186) e `assets/documentos/formula.js` (288) —,
mais **174 linhas de SQL** das quatro tabelas (`sql/modules/documentos.sql`).
Com os trechos dos arquivos divididos com a parte 1 (o `api_indicator_data`,
as contagens do `models/document.php`, os modelos de notificação e usuário,
o menu do `module.php`), dá os ~6 100 da §1.1 e da §5 do plano.

**TypeScript e CSS novos** (linhas acrescentadas em `git diff --numstat
9ec2aea..HEAD`, sem contar documentos):

| Parte                                                                       |     Código |     Testes |
| --------------------------------------------------------------------------- | ---------: | ---------: |
| `apps/api/src` (rotas, consultas, gravação, importação, exportação, rotina) |      4 661 |          — |
| `apps/web/src` (sete telas, gráfico, CSS)                                   |      5 310 |          — |
| `packages/shared/src` (fórmulas, números, análise, contratos, modelos¹)     |      2 991 |          — |
| `packages/db/src` (schema das quatro tabelas)                               |        126 |          — |
| Diferenciais contra o PHP (com o harness `documentos2.php`)                 |          — |      4 191 |
| Integração                                                                  |          — |      3 858 |
| Unidade e pacotes                                                           |          — |        459 |
| E2E e configuração do Playwright                                            |          — |      1 922 |
| Roteiro dos testadores (`e2e-ambiente`)                                     |          — |        495 |
| Outros (apoio dos testes)                                                   |          — |         92 |
| **Total**                                                                   | **13 088** | **11 017** |

¹ `modelos.ts` (1 026 linhas) é o catálogo dos 34 modelos como dado.

Fora da tabela: 275 linhas em `deploy/vps` (timer, Nginx, smoke, ensaio,
privilégios, modelo do env), 42 de configuração (dependência, `.env`) e
~2 600 de documentos. Razão: **2,3 linhas de código TS por linha de PHP**
(a parte 1 e a Manutenção ficaram perto disso) e **1,9 de teste**.

### 21.2 Testes da parte 2 por tipo

Casos declarados (`vitest list` e `playwright test --list`):

| Tipo                                           | Arquivos | Casos | O que roda dentro                                                                                                                                                                       |
| ---------------------------------------------- | -------: | ----: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Diferencial contra o PHP (8.3 e 8.4)           |        9 |    49 | 197 goldens + 35 exceções e 20 000 expressões sorteadas; 160 formulários sorteados; corpus de importação; 3 300 listas do `ksort`; 40 000 `number_format`; a rotina contra o `cron.php` |
| Integração (API, banco real)                   |        7 |    68 | matriz das 20 rotas, escopo, tetos, cargas, corridas da importação, privilégios (mais o bloco da parte 2 em `usuario-do-banco`)                                                         |
| Unidade (API e `packages/shared`)              |        2 |    18 | datas da importação, leitor do CSV, contratos                                                                                                                                           |
| E2E (Playwright, build de produção)            |        5 |    26 | telas, gestos, duas abas, celular, CSP, contraste, gráficos                                                                                                                             |
| Roteiro dos testadores no ambiente de testes   |        1 |    16 | DOC-01, DOC-02, DOC-20 a DOC-27, DOC-33, DOC-35, DOC-37 a DOC-40                                                                                                                        |
| Medições (fora do `pnpm test`, `MEDIR_DOC2=1`) |        1 |     — | §16.5                                                                                                                                                                                   |

Os testes já existentes que a etapa mudou (DOC-01, `documentos-regras`,
`nucleo-tradutor`, `implantacao`, `docs-ancoras`) não entram na contagem.

### 21.3 Tempo de relógio por etapa

Pelas datas dos commits do branch (criado de `9ec2aea` em 22/12/2026 às
19h27, horário UTC):

| Etapa                                                      | Fim (commit)              |     Relógio |
| ---------------------------------------------------------- | ------------------------- | ----------: |
| Especificar                                                | 22/12 20h08 `d0e3166`     |      0 h 41 |
| API                                                        | 22/12 23h50 `4bd3b76`     |      3 h 42 |
| Telas                                                      | 23/12 02h55 `3b430f0`     |      3 h 05 |
| Deploy                                                     | 23/12 05h13 `567fae7`     |      2 h 18 |
| Integrar                                                   | 23/12 12h05 `a52d275`     |      6 h 52 |
| Revisão 1 e correções                                      | 23/12 15h16 `bef70f5`     |      3 h 11 |
| Revisão 2 e correções                                      | 23/12 18h48 `b611e42`     |      3 h 32 |
| Verificação independente e correção das correções          | 23/12 22h05 `0721dd5`     |      3 h 17 |
| Conferência final (crítica, rodada limpa, este fechamento) | 23/12 22h52 (este commit) |      0 h 46 |
| **Total**                                                  |                           | **27 h 25** |

A construção (especificar a integrar) levou 16 h 38, com duas retomadas
depois de a máquina reiniciar (telas e integrar); revisar, verificar e
corrigir, 10 h 00, mais o fechamento.

### 21.4 Ritmo, o mais caro e o que os portes anteriores barataram

**Ritmo.** Com as ~6 100 linhas da etapa em 27 h 25 de relógio, foram **~225 linhas de PHP por hora** com todo o rigor (construção, duas rodadas de revisão com as sondas de carga, a verificação independente, a correção das correções e esta conferência). Sem a verificação independente e a correção das correções (o nível 1 da §11.3 do plano: construção, duas rodadas e o fechamento, 24 h 08), **~255 linhas por hora**. Só a construção (16 h 38): ~365 linhas por hora. Revisar, verificar e corrigir levou 39% do tempo e confirmou 42 achados (17 na rodada 1, 18 na rodada 2 e 7 na verificação das correções), quase todos de memória e carga, de gesto da SPA ou de fidelidade fina; nenhum de segurança no app.

**O mais caro:**

- **Integrar (6 h 52)**: a rotina contra o `cron.php` no banco semeado do
  ambiente de testes (com o SMTP de teste e a libfaketime), o roteiro
  reescrito e executado no navegador (16 casos), as medições com o volume de
  um hospital grande — e a retomada depois do reinício.
- **Memória e carga, nas três revisões**: as observações (`TEXT`) lidas em
  tela, série e exportação; a exportação montada inteira; a lista dos planos
  com a descrição inteira; a importação (cabeçalho largo, N+1, corridas com a
  edição e com a troca de setor). Cada achado pediu teste com banco grande
  e mutante.
- **Fidelidade fina**: as formas de data que o `strtotime` aceita e o
  MariaDB grava diferente (três idas e voltas), o `ksort` do PHP 8 portado
  à letra, o leitor de CSV contra o `fgetcsv`.
- **A máquina dividida**: 4 núcleos com carga de 6 a 8 o dia inteiro; os
  e2e com dois workers falharam por tempo em telas fora da etapa e pediram
  rodadas repetidas.

**O que os portes anteriores barataram:**

- **O núcleo pronto** (etapa 1): a rotina de vencimento coube no
  `defineModule` com o executor, a trava e o registro, o `notificar`, a fila
  de e-mail, a casca e o tradutor — sem reinventar nada; o timer do VPS é
  uma linha nova sobre a unit genérica.
- **A parte 1**: escopo e foco de setor, o CSV, as permissões, as telas e os
  componentes, o apoio do e2e e o roteiro já reescrito pela metade.
- **As fórmulas já corrigidas no PHP** (F1–F11, 07/12/2026) com golden e
  exceções aprovadas: o motor TS nasceu conferido.
- **O harness diferencial e o banco do ambiente de testes**, que deixaram o
  diferencial da rotina e o roteiro rodar sem preparo novo.

### 21.5 Comparação com a estimativa do plano

O plano (§5) previa **~6 100 linhas** para a etapa 2, e (§11.7) "se ela
sair perto de 6 100 linhas em 13 a 15 h no nível 1, a faixa vale". Saíram
as 6 100 linhas, em 27 h 25 de relógio, 2,0 vezes os 14 h do meio da faixa do nível 1. Mesmo sem a verificação independente e a correção das correções (24 h 08), a etapa custou 1,6 a 1,9 vez a faixa. Parte é do ambiente (duas retomadas depois de reinícios e a máquina dividida com outras frentes, que as datas dos commits não separam), mas a revisão de carga e de fidelidade é trabalho real que a faixa não previa para um módulo "como a parte 1". O que muda na conta: o ritmo do bloco A (§11.3: 400 a 464 linhas por hora no nível 1) fica em ~255 medido, e o resto do bloco A (35 800 − 6 100 = 29 700 linhas) passa de 64 a 74 h para ~117 h no nível 1 (~133 h com o rigor desta etapa). A nota "Etapa 2 medida" da §11.7 do plano registra a conta.
