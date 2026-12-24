# Porte do Planejamento — etapa 9 da migração total (especificação)

Este documento é a especificação da **etapa 9** do plano da migração total
([`migracao-total.md`](migracao-total.md), §3.3, §3.7 e §5): portar o módulo
**Planejamento** inteiro — Painel, planos de trabalho (árvore 5W2H, progresso,
Gantt, impressão no papel timbrado), quadros Kanban/Scrum, diagramas com o
editor visual, versões e exportações, e os modelos predefinidos. São os itens
[PLA1](migracao-total.md#pla1-planejamento-base-e-painel) a
[PLA5](migracao-total.md#pla5-modelos-predefinidos) do plano.

Etapas desta frente, como nos portes anteriores: **especificar** (este
documento, os contratos Zod em `packages/shared/src/planejamento/`, o schema
Drizzle das tabelas `plan_*` e as dependências), construir (API, telas,
editor), revisar, verificar e fechar. Nada de rota ou tela nesta etapa.

Convenções (as mesmas de [`porte-nucleo.md`](porte-nucleo.md) e
[`porte-documentos.md`](porte-documentos.md)):

- **PL**_n_ é um **requisito**: um comportamento observável do PHP atual que
  o porte reproduz, com a origem em `arquivo:linha`. Caminhos a partir da raiz
  do repositório; `M/` quer dizer `modules/planejamento/` e `A/` quer dizer
  `assets/planejamento/` (ex.: `M/pages/api.php:217`). As linhas são as do
  PHP em `HEAD` da branch desta etapa (commit `9ec2aea`).
- **XPL**_n_ é uma **divergência deliberada** (§6): só por segurança, LGPD,
  defeito do PHP corrigido ou impossibilidade técnica, cada uma justificada e
  com o teste que a prova.
- **PDP**_n_ é um **defeito do PHP achado neste porte** (§7), com a
  reprodução. Pela regra da migração total (plano, §2), o defeito é corrigido
  **só no app novo** (quando corrigido); o PHP não muda.
- "**Padrão a confirmar pelo dono**" marca uma decisão tomada por padrão que
  o dono ainda confirma (§4). Cada uma foi escrita para trocar fácil: o lugar
  da troca está indicado.
- Textos entre aspas são exatos (acentos, pontuação, travessões).
- "Gesto": o que a pessoa faz na tela. Os diferenciais comparam o mesmo gesto
  nos dois lados, não só o mesmo dado.

---

## Sumário

1. [Escopo e fontes lidas](#1-escopo-e-fontes-lidas)
2. [Requisitos](#2-requisitos)
3. [Superfície nova](#3-superfície-nova)
4. [Decisões do dono e padrões a confirmar](#4-decisões-do-dono-e-padrões-a-confirmar)
5. [Editor de diagramas: medição e decisão](#5-editor-de-diagramas-medição-e-decisão)
6. [Divergências deliberadas](#6-divergências-deliberadas)
7. [Defeitos do PHP achados](#7-defeitos-do-php-achados)
8. [Testes](#8-testes)
9. [Colunas lidas e gravadas](#9-colunas-lidas-e-gravadas)
10. [Contratos Zod](#10-contratos-zod)
11. [Schema Drizzle](#11-schema-drizzle)
12. [Dependências](#12-dependências)
13. [Pendências e riscos](#13-pendências-e-riscos)
14. [Estado no servidor (etapa API)](#14-estado-no-servidor-etapa-api)
15. [Estado na web (etapa Web)](#15-estado-na-web-etapa-web)
16. [Integração (etapa Integrar)](#16-integração-etapa-integrar)
17. [Revisão, rodada 1](#17-revisão-rodada-1)
18. [Revisão, rodada 2](#18-revisão-rodada-2)
19. [Revisão: correção das correções](#19-revisão-correção-das-correções)
20. [Fechamento: conferência final](#20-fechamento-conferência-final)
21. [Velocidade do porte](#21-velocidade-do-porte)

---

## 1. Escopo e fontes lidas

### 1.1 O que foi lido (linha a linha)

| Arquivo                                                | Linhas | O que tem                                                                  |
| ------------------------------------------------------ | -----: | -------------------------------------------------------------------------- |
| `M/module.php`                                         |    100 | permissões, perfis, menu                                                   |
| `M/index.php`                                          |     29 | roteador (`page`)                                                          |
| `M/lib.php`                                            |    811 | catálogos, normalizações, progresso, quadros visíveis, helpers             |
| `M/lib/diagram.php`                                    |    890 | JSON v1 (validação), geometria, renderizador SVG                           |
| `M/pages/dashboard.php`                                |    251 | Painel                                                                     |
| `M/pages/plans.php`                                    |    720 | planos: lista, formulário, página (árvore/5W2H/Gantt), impressão, ações    |
| `M/pages/api.php`                                      |    514 | API JSON: itens, cartões, colunas, comentários                             |
| `M/pages/boards.php`                                   |    539 | quadros: lista, formulário, tela (burndown, modais), ações                 |
| `M/pages/diagrams.php`                                 |   1012 | diagramas: lista, criar, editor, salvar, versões, ver, exportar, imprimir  |
| `M/pages/templates.php`                                |    438 | modelos: lista, formulário com editores, validação, ações                  |
| `A/plans.js`                                           |    517 | árvore do plano e editores estruturados dos modelos                        |
| `A/boards.js`                                          |    512 | quadro: render, filtros, arrastar e soltar, modais                         |
| `A/diagram-editor.js`                                  |   1560 | editor visual (geometria em JS, render, exportação, impressão)             |
| `A/style.css`, `A/diagram-editor.css`                  |    260 | estilos do módulo e do editor                                              |
| `sql/modules/planejamento.sql`                         |    284 | 10 tabelas `plan_*` e 11 modelos de sistema (= `sql/migrations/008_*.sql`) |
| `tests/caracterizacao/alvos/planejamento.php` + golden |      — | 27 casos de `plan_recalc_progress`; 3 exceções em `excecoes.json`          |
| `scripts/planejamento-recalcular.php`                  |     94 | recálculo em lote (prévia e `--aplicar`)                                   |

Também lidos: [`docs/correcoes-legado.md`](../../docs/correcoes-legado.md#planejamento)
(P2 a P5), [`docs/notas-da-versao.md`](../../docs/notas-da-versao.md) (DP-26,
DP-27, DP-40, DP-46), [`docs/correcoes-php84.md`](../../docs/correcoes-php84.md#2-round-no-php-84),
[`docs/roteiro-de-testes/planejamento.md`](../../docs/roteiro-de-testes/planejamento.md)
(PLAN-01 a PLAN-18) e, do núcleo, [`porte-nucleo.md`](porte-nucleo.md) (NC16
diz que os links das notificações do Planejamento são absolutos).

### 1.2 O que o módulo usa do núcleo

| Serviço do núcleo (já portado)                 | Onde o Planejamento usa                                        |
| ---------------------------------------------- | -------------------------------------------------------------- |
| `notificar()` (`nucleo/notificacoes.ts`)       | 3 notificações (PL49, PL96, PL102)                             |
| `registrarAuditoria()` (`nucleo/auditoria.ts`) | as ações auditadas de PL152                                    |
| tradutor (`nucleo/tradutor.ts`)                | `enderecosAntigos` do módulo (§3.5) e os links dos nós (XPL12) |
| papel e PDF (`nucleo/documentos/`)             | impressão do plano (PL64–PL68)                                 |
| datas (`hojeSaoPaulo`, `agoraSaoPaulo`)        | atrasos, Gantt, burndown, Painel                               |
| contexto autenticado, `config.perm`, CSRF      | todas as rotas                                                 |

O módulo **não** tem rotina no cron (`M/module.php` não declara `cron`), não
recebe arquivos (nenhum upload), não manda e-mail (as notificações só vão ao
sino) e não tem página pública.

### 1.3 O que fica para as etapas seguintes

- **Construção:** API, telas, o pacote de diagramas (§5) e o editor.
- **Publicação:** privilégios do banco coluna a coluna (§9; nesta etapa as
  tabelas entram em `webapp-privilegios.txt` com "-"), tetos de corpo no
  Nginx para `/app/api/planejamento/diagramas/*/desenho` (2 MB, PL125).
- **Fechamento** ([`migracao-total.md`](migracao-total.md), §5): os casos do
  roteiro reescritos para o app, a lista final de colunas, o recálculo em
  lote rodado com diferencial numa cópia do banco.

---

## 2. Requisitos

### A. Módulo, acesso e roteamento

- **PL1 — Permissões e perfis.** 20 chaves em 5 recursos (`dashboard.view`;
  `plans.view/create/edit/delete/export`; `boards.view/create/edit/delete/cards`;
  `diagrams.view/create/edit/delete/export`; `templates.view/create/edit/delete`)
  com os rótulos de `M/module.php:24-68`; perfis administrador (`*`), gestor,
  colaborador e leitor (`M/module.php:70-85`). Já estão no catálogo gerado
  (`packages/shared/src/permissoes/catalogo.gerado.ts`).
- **PL2 — Menu.** Seção "Planejamento" com Painel (`bi-speedometer2`), Planos
  de trabalho (`bi-clipboard2-check`), Quadros (`bi-kanban`), Fluxogramas e
  diagramas (`bi-diagram-3`) e Modelos (`bi-grid-1x2`), cada um só com a
  permissão `view` do recurso, nessa ordem; sem nenhum, sem seção
  (`M/module.php:87-99`).
- **PL3 — Páginas.** `page` em minúsculas, só `[a-z0-9-]`, ausente =
  `dashboard`; desconhecida → 404 "Página não encontrada no módulo
  Planejamento." (`M/index.php:12-27`).
- **PL4 — Ações.** `action` vem do GET ou do POST e só guarda `[a-z_]` (sem
  passar para minúsculas: `action=VIEW` vira vazio), ausente = `list`. Ação
  desconhecida num GET cai na lista; num POST de formulário redireciona para a
  lista (`M/pages/plans.php:21,131`; `M/pages/boards.php:20,132`;
  `M/pages/templates.php:20,218`); nos diagramas, com o aviso "Ação inválida."
  (`M/pages/diagrams.php:30,408-409`).
- **PL5 — Permissão de cada página.** `dashboard.view`
  (`M/pages/dashboard.php:11`), `plans.view` (`M/pages/plans.php:19`),
  `boards.view` (`M/pages/boards.php:18`), `diagrams.view`
  (`M/pages/diagrams.php:28`), `templates.view` (`M/pages/templates.php:18`);
  a API exige a permissão de cada ação (`M/pages/api.php:37-43`).
- **PL6 — CSRF.** Todo POST: formulários com `Csrf::check` (419 do núcleo);
  API com `Csrf::validate` pelo cabeçalho `X-CSRF-TOKEN` ou `_csrf_token` → 419
  "Sessão expirada ou token inválido. Recarregue a página."
  (`M/pages/api.php:32-34`); salvar diagrama com o token no corpo JSON → 419
  "Sessão expirada. Recarregue a página e tente novamente."
  (`M/pages/diagrams.php:202-204`).
- **PL7 — API JSON.** Leituras (`plan_tree`, `board_state`, `card_get`) por
  GET; escritas só por POST (405 "Método não permitido."); ação fora das
  listas → 404 "Ação inválida." (`M/pages/api.php:19-31,512-513`); sem a
  permissão → 403 "Você não tem permissão para esta ação."
  (`M/pages/api.php:40-42`); resposta com `Cache-Control: no-store`
  (`M/lib.php:96-109`).
- **PL8 — Usuários das listas de escolha.** Id e nome dos usuários **ativos**,
  por nome (`M/lib.php:53-63`): responsável do plano, do item e do cartão,
  membros do quadro e o filtro de responsável da lista de planos. No app,
  também os inativos já gravados, marcados (XPL38).

### B. Painel

- **PL9 — Contagens** (`M/pages/dashboard.php:20-40`), cada uma só com a
  permissão de ver o recurso (senão 0): planos `active`; planos `draft` ou
  `active` (para o "+N rascunho"); ações atrasadas (tipo ação ou tarefa,
  `pending`/`in_progress`, prazo < hoje, em planos `draft`/`active` não
  excluídos); quadros visíveis não arquivados (PL69; a consulta é a da lista,
  até 300); diagramas não excluídos (os privados só do autor, salvo
  `diagrams.delete`).
- **PL10 — Cartões de número** (`M/pages/dashboard.php:127-132`): "Planos
  ativos" (+ " (+N rascunho)" quando há rascunhos), "Ações atrasadas"
  (vermelho se > 0, verde se 0), "Quadros ativos", "Diagramas"; cada um é link
  (planos com `status=active`, os outros sem filtro) só com a permissão.
- **PL11 — Botões do topo** (`M/pages/dashboard.php:117-125`): "Novo plano"
  (`plans.create`), "Novo quadro" (`boards.create`), "Novo diagrama"
  (`diagrams.create`), "Modelos" (`templates.view`).
- **PL12 — Minhas ações** (`M/pages/dashboard.php:43-49,144-153`): itens com
  responsável = eu, `pending`/`in_progress`, plano não excluído e **não
  arquivado** (concluído entra); ordem: sem prazo por último, prazo,
  prioridade alta → baixa, id; até 15. Linha: tipo, título (link ao plano),
  "Alta" se alta, plano (40 de largura com "…"), prazo dd/mm/aaaa ou "—"
  (vermelho se < hoje), status e progresso.
- **PL13 — Meus cartões** (`M/pages/dashboard.php:52-58,154-163`): cartões com
  responsável = eu, quadro não arquivado, sem `completed_at`, coluna não
  concluída; ordem: sem prazo por último, prazo, prioridade urgente → baixa,
  id; até 15. Linha: "Cartão", título (link ao quadro com o cartão), prioridade
  se alta/urgente, quadro (40), prazo, nome da coluna. O PHP não confere a
  privacidade do quadro (PDP1 → XPL2).
- **PL14 — Vazio:** "Nenhuma ação de plano ou cartão atribuído a você está
  pendente." (`M/pages/dashboard.php:139`).
- **PL15 — Próximos vencimentos** (`M/pages/dashboard.php:61-99,170-191`):
  itens de qualquer tipo, `pending`/`in_progress`, de planos `draft`/`active`,
  com prazo ≤ hoje + 30 dias (os atrasados entram), até 20 por prazo e id;
  cartões de quadros visíveis não arquivados, sem `completed_at`, prazo ≤ hoje
  \+ 30, até 20; as duas listas juntas por prazo (ordem estável: no empate, os
  itens antes dos cartões) e cortadas em 15. Colunas: Prazo (vermelho com
  ícone se < hoje, amarelo se = hoje), Item (ícone do tipo e link), Onde (36),
  Quem (usuário ou nome livre; no cartão, o responsável) ou "—". Vazio:
  "Nenhuma ação ou cartão com prazo nos próximos 30 dias."
- **PL16 — Planos em andamento** (`M/pages/dashboard.php:102-108,193-220`):
  só com `plans.view`; 6 planos `draft`/`active` por `updated_at` desc;
  título, status, barra e %, "· feitas/total ações" (só tipo ação),
  responsável, "· até dd/mm/aaaa"; vazio: "Nenhum plano em aberto." e, com
  `plans.create`, "Criar o primeiro."; link "ver todos".
- **PL17 — Quadros recentes** (`M/pages/dashboard.php:109,222-248`): só com
  `boards.view`; os 6 primeiros da lista visível; nome, tipo, barra com
  `round(feitos·100/total)`, "feitos/total cartões", "· N membro(s)", cadeado
  se privado; vazio: "Nenhum quadro." e, com `boards.create`, "Criar o
  primeiro."

### C. Planos: lista

- **PL18 — Filtros** (`M/pages/plans.php:621-646,663-686`): busca (`q`, com
  trim, `LIKE` em título, setor e descrição — `%` e `_` digitados valem como
  curinga); status (padrão `open` = rascunho e ativo; vazio = todos; um dos 4
  status; outro valor = todos); tipo (um dos 6, senão todos); responsável
  (`owner` > 0). Excluídos nunca aparecem.
- **PL19 — Consulta** (`M/pages/plans.php:647-655`): `updated_at` desc, até
  300, com ações (tipo ação) feitas/total e atrasados (qualquer tipo, prazo <
  `CURDATE()`, `pending`/`in_progress`).
- **PL20 — Tela** (`M/pages/plans.php:657-718`): "Planos de trabalho", "Novo
  plano" (`plans.create`); colunas Plano (+ setor), Tipo, Responsável ("—"),
  Período ("d a d", sem o " a" que sobra), Progresso, Ações (feitas/total +
  selo vermelho com os atrasados), Status e botões: imprimir em nova aba
  (`plans.export`), editar (`plans.edit`), excluir (`plans.delete`, com
  "Excluir o plano e todos os seus itens?"). Vazio: "Nenhum plano encontrado."
  Opções: "Em aberto (rascunho/ativo)", "Todos os status", "Todos os tipos",
  "Todos os responsáveis"; dica "Buscar por título, setor ou descrição".

### D. Planos: formulário e ações

- **PL21 — Abrir o formulário** (`M/pages/plans.php:239-249`): `plans.create`
  ou `plans.edit`; editar um plano que não existe → "Plano não encontrado." e
  lista; plano arquivado → aviso (amarelo) "Plano arquivado: desarquive para
  editar." e volta à página do plano.
- **PL22 — Campos** (`M/pages/plans.php:276-324`): "Título \*" (200), "Tipo"
  (6; padrão "Plano de trabalho" ou o tipo do modelo pedido em `?template`),
  "Status" (Rascunho/Ativo/Concluído; arquivado aparece como "Arquivado"
  desabilitado), "Setor / área" (150), "Responsável geral" (usuários ativos;
  no novo, eu), "Início", "Término previsto", "Descrição / contexto".
- **PL23 — Modelo no novo** (`M/pages/plans.php:250-262,329-348,353-369`):
  "Começar a partir de um modelo" com "Em branco" e os modelos de plano ativos
  (ordem, nome), com ícone (padrão `bi-file-earmark`) e descrição; `?template`
  pré-seleciona; ao trocar o modelo, o título vazio recebe o nome do modelo e o
  tipo recebe o do modelo; `tpl_applied` guarda qual modelo o formulário já
  refletiu.
- **PL24 — Validação** (`M/pages/plans.php:42-60`): "Informe o título do
  plano."; datas inválidas viram vazias; término antes do início → "A data de
  término deve ser posterior ao início."; título cortado em 200, setor em 150,
  descrição com trim (vazia → nula); responsável só se ativo; tipo inválido →
  plano de trabalho; status inválido → o atual (novo: rascunho). O erro volta
  ao formulário com o aviso. No app, o responsável já gravado continua mesmo
  inativo (XPL38).
- **PL25 — Editar** (`M/pages/plans.php:61-69`): grava os campos, o status e
  `updated_by`; auditoria `planejamento.plan_update` `{title}`; "Plano
  atualizado."; vai à página do plano. Não toca progresso nem modelo.
- **PL26 — Criar** (`M/pages/plans.php:70-96`): modelo só se for de plano e
  ativo; o tipo do modelo prevalece quando o formulário não o refletia
  (`tpl_applied` ≠ id) e é válido; numa transação, o plano (`template_id`,
  `created_by`, `updated_by`) e os itens do modelo; depois recalcula o
  progresso; auditoria `planejamento.plan_create` `{title, template_id}`;
  avisos 'Plano criado a partir do modelo "X".' ou "Plano criado. Adicione os
  objetivos, metas e ações."
- **PL27 — Itens do modelo** (`M/lib.php:605-642`): ordem por nível a partir
  de 0; tipo inválido → ação (com pai) ou objetivo; prioridade padrão média;
  título 300, onde 200, responsável livre 150, indicador 255, por quê e como
  sem corte; custo com 2 casas se numérico.
- **PL28 — Arquivar e desarquivar** (`M/pages/plans.php:104-111`):
  `plans.delete`; status `archived`, e desarquivar volta **sempre** a Ativo;
  auditoria `planejamento.plan_archive`/`plan_unarchive` `{title}`; "Plano
  arquivado." / "Plano desarquivado (status: Ativo)."
- **PL29 — Excluir** (`M/pages/plans.php:113-119,466,708`): `plans.delete`;
  exclusão **lógica** (`deleted_at`); auditoria `planejamento.plan_delete`
  `{title}`; "Plano excluído."; confirmação "Excluir o plano e todos os seus
  itens?" (PDP10).
- **PL30 — Mudar o status** (`M/pages/plans.php:121-129,481-490`):
  `plans.edit`; só fora de arquivado e para rascunho/ativo/concluído;
  'Status alterado para "Ativo".'; sem auditoria. Botão "Ativar plano" no
  rascunho e "Marcar plano como concluído" no ativo; nenhum no concluído.
- **PL31 — Plano inexistente.** POST para plano que não existe → "Plano não
  encontrado." (`M/pages/plans.php:99-102`); plano excluído é inexistente em
  todas as telas (`M/lib.php:381-392`).

### E. Página do plano

- **PL32 — Acesso** (`M/pages/plans.php:379-384`): `plans.view`; inexistente
  → 404 "Plano não encontrado.". **Sem privacidade:** quem tem `plans.view` vê
  todos os planos (padrão a confirmar pelo dono, §4).
- **PL33 — Cabeçalho** (`M/pages/plans.php:436-473`): título, tipo, status,
  setor, responsável, período; botões "Imprimir / PDF" (`plans.export`, nova
  aba), "Quadro deste plano" (`boards.create`), "Diagrama deste plano"
  (`diagrams.create`), "Editar dados" (`plans.edit`, aparece também no
  arquivado), Arquivar/Desarquivar e excluir (`plans.delete`), "Voltar".
- **PL34 — Resumo** (`M/pages/plans.php:477-502`): "Progresso geral" N% e
  barra; "Média das ações ponderada pela prioridade. Ações concluídas:
  feitas/total" (tipo ação) e " · N atrasado(s)" (qualquer item); descrição com
  quebras ou "Sem descrição." + "Adicionar" (`plans.edit`); no arquivado,
  "Plano arquivado: somente leitura."
- **PL35 — Edição na página** (`M/pages/plans.php:388`): `plans.edit` e plano
  não arquivado — controla o "concluído" de cada item, os botões dos itens e
  "Novo objetivo".
- **PL36 — Abas** (`M/pages/plans.php:506-510`; `A/plans.js:260-268`):
  "Árvore de itens", "Tabela 5W2H", "Gantt", sem recarregar.
- **PL37 — Árvore** (`A/plans.js:70-121`): por item, alternar (se tem
  filhos), caixa de concluído (desabilitada se cancelado), tipo, título,
  responsável, prazo (vermelho se atrasado), "Alta", "Cancelado" ou "Em
  andamento", barra e %; com edição: adicionar (o próximo tipo; não em
  tarefa), editar, subir, descer, excluir; sem edição: "Detalhes". "Expandir"
  e "Recolher" tudo. Ordem por `sort_order` e id.
- **PL38 — Formulário do item** (`A/plans.js:134-153`): "O quê (título) \*"
  (300), Tipo, Prioridade, "Por quê (justificativa)", "Como (passos)", "Onde"
  (200), "Quem (usuário)" ("— (nome livre abaixo)"), "Quem (nome livre)"
  (150), Início, Prazo, "Quanto custa (R$)" (passo 0,01, mín. 0), Status,
  Progresso (0–100, passo 5), "Indicador / evidência" (255).
- **PL39 — Detalhes** (`A/plans.js:155-166`): Por quê, Onde, Como, Quem,
  Quando (início – prazo), Quanto custa (R$ com 2 casas), Indicador, Status
  (N%), Prioridade — só os preenchidos.
- **PL40 — Adicionar** (`A/plans.js:168-178,240-253`): tipo sugerido = o
  próximo do pai (objetivo → meta → ação → tarefa; na raiz, objetivo; sob um
  pai, "Objetivo" não é oferecido); título 300.
- **PL41 — Avisos da árvore** (`A/plans.js:207-234`): "Item adicionado.",
  "Item salvo.", "Item concluído." / "Item reaberto.", "Item excluído.";
  excluir pede 'Excluir "T" e seus N subitem(ns)?' (sem subitens, só
  'Excluir "T"?').
- **PL42 — Tabela 5W2H** (`M/pages/plans.php:526-558`): árvore em pré-ordem,
  recuo de 8 + 18 px por nível, objetivo e meta em destaque; colunas O quê
  (+ "Indicador: …"), Por quê, Onde, Quando (início – prazo; vermelho se
  atrasado), Quem, Como, Quanto ("R$ 1.234,56"), Prior., Status, Progresso.
  Vazio: "Nenhum item cadastrado."
- **PL43 — Gantt: janela** (`M/pages/plans.php:400-424`): itens (pré-ordem)
  com início ou prazo; janela do primeiro dia do mês da menor data (itens e
  plano) ao último dia do mês da maior, no máximo 36 meses (a janela termina
  no último mês listado); `span` = dias da janela; posição de uma data =
  (data − início)/`span`·100, limitada a 0–100.
- **PL44 — Gantt: barras** (`M/pages/plans.php:564-600`): s = início ou
  prazo, e = prazo ou início (e < s → e = s); largura = max(0,6; pos(e) −
  pos(s) + 100/`span`); cor: concluído (verde), atrasado (vermelho),
  cancelado (cinza), demais (azul); preenchimento interno = progresso; 3
  letras do tipo; dica "d – d · N%"; meses "jan/25"; linha de hoje se dentro da
  janela; legenda; sem datas: "Informe datas de início/prazo nos itens (ou no
  plano) para montar o cronograma."

### F. Itens do plano (API)

- **PL45 — Ler a árvore** (`M/pages/api.php:133-143`): `plans.view`; plano
  existente; devolve o progresso **gravado** (sem recalcular) e os itens no
  formato de `M/lib.php:406-434` (`overdue` = aberto e prazo < hoje;
  `responsible_label` = nome do usuário ou o nome livre).
- **PL46 — Plano editável** (`M/pages/api.php:46-66`): toda escrita de item
  exige `plans.edit`, plano existente (404 "Plano não encontrado.") e não
  arquivado (409 "Plano arquivado: desarquive para editar."); item que não
  existe → 404 "Item não encontrado.".
- **PL47 — Adicionar** (`M/pages/api.php:145-177`): "Informe o título do
  item." (400); pai de outro plano → "Item pai inválido."; pai tarefa →
  "Tarefas não podem ter subitens."; tipo inválido → o próximo do pai
  (objetivo → meta → ação → tarefa → tarefa) ou objetivo na raiz; tipo válido
  explícito é aceito sem conferir a hierarquia; `sort_order` = maior do nível
  \+ 1; prioridade padrão média; título 300; marca `updated_by` no plano.
- **PL48 — Editar** (`M/pages/api.php:179-216`): título vazio → erro;
  ausentes, título, status, prioridade, tipo e progresso ficam como estão;
  ausentes, os textos, datas, custo e responsável ficam **nulos**; progresso
  inteiro 0–100, e concluído força 100; `completed_at`: concluído mantém a data
  já gravada ou usa agora, outro status zera; responsável só se ativo (senão
  nulo, e vale o nome livre, 150); com usuário, o nome livre fica nulo; custo
  com vírgula ou ponto, 2 casas, vazio nulo; onde 200, indicador 255; datas
  inválidas nulas. O tipo pode ser trocado sem conferir a hierarquia (PDP13).
  No app, o responsável já gravado continua mesmo inativo (XPL38).
- **PL49 — Notificação ao responsável** (`M/pages/api.php:217-220`): quando
  o responsável passa a ser um usuário diferente de mim e do anterior:
  "Você é responsável por um item do plano", mensagem = título (200), link
  para a página do plano, tipo `info`, módulo `planejamento`.
- **PL50 — Concluir e reabrir** (`M/pages/api.php:224-234`): `done` = 1
  (padrão) → concluído, 100, `completed_at` = agora (sobrescreve); outro valor
  → em andamento, `completed_at` nulo, progresso = min(atual, 99).
- **PL51 — Excluir** (`M/pages/api.php:236-241`): apaga o item e a subárvore
  (CASCADE); auditoria `planejamento.plan_item_delete` `{plan_id, title}`; os
  cartões ligados perdem o vínculo (SET NULL).
- **PL52 — Mover** (`M/pages/api.php:243-262`): sobe ou desce trocando com o
  vizinho do mesmo pai (ordem `sort_order`, id) e renumera todos os irmãos de
  0 a n−1; no limite, só renumera.
- **PL53 — Reordenar** (`M/pages/api.php:264-274`; `M/lib.php:149-153`):
  até 500 ids positivos sem repetição; posição = índice; só os do plano e do
  pai informado mudam; os irmãos fora da lista ficam como estão.
- **PL54 — Resposta das escritas** (`M/pages/api.php:69-74`): recalcula
  (PL56–PL61) e devolve `{progresso, itens}` (+ `id` no adicionar);
  adicionar, editar e concluir gravam `updated_by` no plano
  (`M/pages/api.php:176,221,233`); excluir, mover e reordenar não.
- **PL55 — `updated_at` é do banco.** As tabelas têm `ON UPDATE
CURRENT_TIMESTAMP` (`sql/modules/planejamento.sql:35,56,90,114,163,201`): o
  valor muda quando alguma coluna muda (inclusive o progresso no recálculo);
  gravar o mesmo `updated_by` de novo não muda nada. O Node emite os mesmos
  `UPDATE` e nunca grava `updated_at`, **exceto** onde o PHP grava
  `updated_at = NOW()` à mão (quadro, PL97).

### G. Progresso

- **PL56 — Valor de um item** (`M/lib.php:499-525`): cancelado = fora da
  conta (nulo); concluído = 100; sem filhos = o progresso gravado; com filhos
  = média ponderada (baixa 1, média 2, alta 3; outra 2) dos filhos não nulos;
  todos nulos → o progresso gravado.
- **PL57 — O que entra na conta do plano** (`M/lib.php:529-558`): as ações
  não canceladas sem ancestral cancelado nem ancestral do tipo ação (P3, P4,
  DP-26); se não houver nenhuma, os itens de primeiro nível (pai nulo ou 0);
  ancestral de outro plano ou ciclo não travam (`M/lib.php:539-550`).
- **PL58 — Concluído acima vale 100** (P5, `M/lib.php:561-563`).
- **PL59 — Progresso do plano** (`M/lib.php:577-583`): `round(round(média
ponderada, 9))` limitado a 0–100; sem nada para somar → 0 (DP-46).
- **PL60 — Contêineres** (`M/lib.php:571-597`): todo item com filhos tem o
  valor calculado; os que não estão concluídos nem cancelados recebem
  `round(round(valor, 9))` se for diferente do gravado — no PHP, sem limite
  (P2 → XPL8).
- **PL61 — Gravação** (`M/lib.php:481-487,598-600`): o progresso do plano é
  sempre gravado; a prévia (sem gravar) devolve os itens com filhos que
  mudariam: `[id, tipo, antes, depois]`.
- **PL62 — Gabarito.** Os 27 casos de
  `tests/caracterizacao/golden/planejamento.json`, com as 3 exceções de
  `tests/caracterizacao/excecoes.json` (P3, P4, P5) e a do P2 (XPL8).
- **PL63 — Item que perdeu os filhos** fica com o progresso gravado (que era
  a média deles), sem "lembrar" o antigo (DP-40).

### H. Impressão do plano

- **PL64 — Acesso** (`M/pages/plans.php:137-148`): `plans.export`; plano
  inexistente → 404 "Plano não encontrado."; layout = `?layout` ou o padrão;
  nenhum → 500 "Nenhum layout de documento cadastrado — crie um em
  Administração > Layouts de documentos."
- **PL65 — Conteúdo** (`M/pages/plans.php:155-194`): título; "tipo ·
  status"; quadro Responsável geral, Setor / área, Período, Progresso (+
  Descrição); "Plano de ação (5W2H)" com O quê (What), Por quê (Why), Onde
  (Where), Quando (When), Quem (Who), Como (How), Quanto (How much), Status;
  recuo de 6 + 14 px por nível, objetivo e meta em negrito; "Tipo: título" e
  "Indicador: …"; "R$ 1.234,56"; "Rótulo (N%)" + prioridade; vazio "Nenhum
  item cadastrado."
- **PL66 — Metadados do papel** (`M/pages/plans.php:197-204,231`): título;
  autor = responsável ou criador; data de hoje dd/mm/aaaa; versão 1; setor;
  subtítulo = rótulo do tipo; CSS extra `.doc-content th, .doc-content td {
vertical-align: top; }`.
- **PL67 — Capa** (`M/pages/plans.php:153,205-217`): com `?cover` não vazio;
  a capa do layout ou a padrão (subtítulo em caixa alta, título, setor,
  "Responsável: X", período ou a data de hoje). Usa o motor do papel já
  portado (DP-27 vale).
- **PL68 — Barra** (`M/pages/plans.php:218-229`): título, "Salvar em PDF /
  Imprimir", "Com capa"/"Sem capa", "Voltar"; `?pdf` não vazio imprime ao
  abrir.

### I. Quadros: lista e privacidade

- **PL69 — Privacidade** (`M/lib.php:83-93,688-697,785-801`): quadro público
  é visível a quem tem `boards.view`; privado, só ao criador, aos membros e a
  quem tem `boards.delete`. Vale em **todas** as rotas de quadro, cartão,
  coluna e comentário (`M/pages/api.php:77-88`;
  `M/pages/boards.php:30,140,267`).
- **PL70 — Lista** (`M/pages/boards.php:497-539`; `M/lib.php:785-811`): abas
  Todos, Meus quadros (criador ou membro), Públicos, Arquivados (escopo
  inválido → Todos); `updated_at` desc, até 300; colunas Quadro (cadeado,
  descrição com 90, plano), Tipo, Cartões (feitos/total — feitos = em coluna
  concluída), Membros, Criado por ("—"), Atualização (dd/mm/aaaa HH:ii);
  botões Configurar (`boards.edit`, não arquivado), Arquivar/Desarquivar e
  excluir (`boards.delete`; "Excluir o quadro e todos os cartões?"). Vazio:
  "Nenhum quadro." / "Nenhum quadro arquivado."

### J. Quadros: formulário

- **PL71 — Abrir** (`M/pages/boards.php:138-148`): novo com `boards.create`;
  configurar com `boards.edit` e quadro visível; inexistente ou sem acesso →
  "Quadro não encontrado." (lista); arquivado → aviso "Quadro arquivado:
  desarquive para alterar as configurações."
- **PL72 — Campos** (`M/pages/boards.php:181-209`): "Nome \*" (150; no novo
  com `?template`, o nome do modelo), Tipo (Kanban, Scrum, Personalizado),
  Descrição, "Etiquetas disponíveis (separadas por vírgula)" (500), "Plano de
  trabalho vinculado" (planos não excluídos e não arquivados por título, até
  300; `?plan_id` pré-seleciona), "Usar pontos (story points)", "Duração da
  sprint (dias)" (1–365), "Início da sprint atual", "Quadro privado (somente
  membros, autor e gestores)", Membros (vários; no novo, eu) com "Segure Ctrl
  (ou Cmd) para selecionar vários. O autor do quadro é sempre membro."
- **PL73 — Modelo no novo** (`M/pages/boards.php:212-221,236-255`): "Em
  branco (A fazer / Em andamento / Concluído)" e os modelos de quadro ativos;
  trocar preenche nome vazio, tipo, etiquetas, pontos e sprint; "O modelo
  define as colunas iniciais, etiquetas, pontos e sprint. Você pode ajustar as
  colunas depois no próprio quadro."; ao configurar, as colunas aparecem só
  para leitura (cor, "WIP N", "concluída") com "Adicione, renomeie, reordene
  ou exclua colunas diretamente no quadro (menu de cada coluna)."
- **PL74 — Validação** (`M/pages/boards.php:41-57`): "Informe o nome do
  quadro."; tipo inválido → Kanban; privado e pontos por "não vazio"; sprint
  inteira > 0 limitada a 1–365, senão nula; início válido ou nulo; etiquetas
  normalizadas (`M/lib.php:156-167`: até 30, cada uma até 40, sem repetir)
  unidas por ","; plano não excluído (arquivado vale), senão nulo; membros até
  200 ids.
- **PL75 — Modelo na criação** (`M/pages/boards.php:62-76`;
  `M/lib.php:305-343,766-782`): só de quadro e ativo; se `tpl_applied` ≠ id,
  prevalecem tipo, pontos, sprint (se o modelo tiver) e etiquetas (se o
  formulário veio sem); as colunas do modelo, ou as 3 padrão ("A fazer"
  `#0d6efd`, "Em andamento" `#fd7e14`, "Concluído" `#198754` concluída), na
  ordem.
- **PL76 — Membros** (`M/pages/boards.php:79-87`): apaga todos e insere os
  usuários ativos da lista mais o dono (o criador; ao configurar um quadro sem
  criador, quem configura), com papel `owner`/`member`. No app, quem já era
  membro continua se continuar marcado, mesmo inativo (XPL38).
- **PL77 — Gravar** (`M/pages/boards.php:89-112`): auditoria
  `planejamento.board_update` `{name}` / `planejamento.board_create`
  `{name, template_id}`; "Quadro atualizado." / 'Quadro criado a partir do
  modelo "X".' / "Quadro criado."
- **PL78 — Arquivar e desarquivar** (`M/pages/boards.php:118-124`):
  `boards.delete`; `archived_at` = agora / nulo; auditoria
  `planejamento.board_archive`/`board_unarchive` `{name}`; "Quadro
  arquivado." (vai aos arquivados) / "Quadro desarquivado." (vai ao quadro).
- **PL79 — Excluir** (`M/pages/boards.php:125-131`): `boards.delete`;
  exclusão **física** com colunas, cartões, comentários e membros (CASCADE);
  auditoria `planejamento.board_delete` `{name}`; "Quadro excluído." —
  mantida, com confirmação clara (padrão a confirmar, §4; XPL17).
- **PL80 — POST para quadro inexistente ou sem acesso** → "Quadro não
  encontrado." (`M/pages/boards.php:30-33`).

### K. Tela do quadro

- **PL81 — Acesso** (`M/pages/boards.php:266-279`): 404 "Quadro não
  encontrado ou sem acesso."; cartões com `boards.cards` e quadro não
  arquivado; configurar com `boards.edit` e não arquivado; vincular a ação de
  plano só com `plans.view`.
- **PL82 — Cabeçalho** (`M/pages/boards.php:357-388`): nome, tipo,
  "privado", "arquivado", descrição, "N membro(s)", plano (link), "Sprint: d a
  d (N dias)" (Scrum com início), "Pontos: feitos/total" (com pontos);
  botões "Novo cartão", "Nova coluna", "Configurar", Arquivar/Desarquivar,
  excluir e "Voltar", cada um com sua permissão.
- **PL83 — Pontos** (`M/pages/boards.php:282-289`): total = soma dos pontos;
  feitos = soma dos cartões com `completed_at`.
- **PL84 — Burndown** (`M/pages/boards.php:290-337,399-409`): só Scrum com
  início e duração; dias de 0 à duração, até hoje; restante = total − pontos
  concluídos até as 23:59:59 do dia; linha ideal tracejada do total a 0; 5
  marcas no eixo, datas dd/mm a cada `ceil(dias/14)`; 640 × 200; botão
  "Burndown" mostra e esconde; sem início/duração: "Defina o início e a
  duração da sprint em Configurar para ver o burndown."
- **PL85 — Colunas** (`A/boards.js:87-119`): cor no topo (padrão `#adb5bd`),
  nome, marca de concluída, "n" ou "n/WIP", pontos da coluna (com pontos),
  menu (configurar), "Limite WIP excedido" se n > WIP > 0, "+ Cartão"; sem
  colunas: "Este quadro não tem colunas." (+ ' Use "Nova coluna" para criar a
  primeira.' para quem configura).
- **PL86 — Cartão** (`A/boards.js:121-144`): borda na cor, etiquetas, título,
  "Urgente"/"Alta", prazo (vermelho se atrasado), pontos, checklist
  feitos/total (verde se completo), comentários, vínculo com plano (título na
  dica), iniciais do responsável; esmaecido se concluído ou em coluna
  concluída.
- **PL87 — Filtros** (`M/pages/boards.php:390-398`; `A/boards.js:73-84,492-506`):
  "Buscar cartão…" (título, descrição e etiquetas, sem diferenciar
  maiúsculas), responsável ("Todos os responsáveis", "Meus cartões", "Sem
  responsável", membros), etiqueta (se houver); "n de m cartão(ões)" ou "m
  cartão(ões)"; sem recarregar.
- **PL88 — Arrastar** (`A/boards.js:159-238`): só com cartões liberados;
  marca de soltura; ao soltar, reordena na tela e manda a ordem da coluna de
  destino; erro → volta ao estado do servidor e avisa; o aviso de WIP da API
  aparece.
- **PL89 — `?card=N`** abre o cartão ao carregar
  (`M/pages/boards.php:353`; `A/boards.js:507-510`).
- **PL90 — Janela do cartão** (`M/pages/boards.php:414-459`;
  `A/boards.js:357-416`): "Título \*" (300), Coluna, Descrição, Responsável
  (usuários ativos), Prioridade (padrão Média), Prazo, Cor (com "sem cor"),
  Pontos (0–999, com pontos), Etiquetas (caixas das etiquetas do quadro; sem
  etiquetas no quadro, texto "separadas por vírgula" até 255), "Ação do plano
  vinculada" (com `plans.view`), Checklist ("Novo item da checklist"),
  Comentários (cartão já gravado; "Escreva um comentário…", "Comentar"),
  criador; excluir ('Excluir o cartão "T"?'), "Fechar", "Salvar". _Nota de
  23/12/2026 (junção ao principal):_ a janela do app passou a perguntar
  "Descartar o que foi digitado nesta janela?" no Esc e no clique fora depois
  que algo foi digitado (web1-04 da Manutenção, componente `Janela`); o
  comentário já enviado não conta como rascunho (campo com
  `data-rascunho="se-preenchido"`), o que ficou escrito sem "Comentar" e
  qualquer outro campo mudado contam — e2e "janela do cartão" em
  `planejamento.spec.ts`.
- **PL91 — Ações que podem ser vinculadas** (`M/lib.php:645-653`;
  `M/pages/boards.php:346-348`): ações e tarefas de planos não excluídos — só
  do plano do quadro, se houver; senão, dos planos rascunho/ativos — por título
  do plano, ordem e id, até 400; sem `plans.view`, nenhuma.

### L. Cartões (API)

- **PL92 — Ler** (`M/pages/api.php:283-300`): `boards.view` e quadro visível;
  cartão (`M/lib.php:717-748`), **todos** os comentários (por data e id; nome
  do autor ou "—"; dd/mm/aaaa HH:ii) e o nome do criador.
- **PL93 — Gravar** (`M/pages/api.php:302-355`): `boards.cards`, quadro
  visível e não arquivado (409 "Quadro arquivado: desarquive para alterar.");
  "Informe o título do cartão."; coluna do quadro (inválida → a atual na
  edição → a primeira; sem colunas: "O quadro não tem colunas. Configure o
  quadro primeiro."); responsável só se ativo (no app, o já gravado continua
  mesmo inativo: XPL38); prioridade inválida → média;
  pontos só se o quadro usa pontos (0–999), senão nulos; etiquetas
  normalizadas; vínculo: com `plans.view`, item de plano não excluído (sem
  conferir tipo nem estado), senão nulo; sem `plans.view`, mantém o vínculo
  atual; checklist até 50 itens (texto 200, feito 0/1); cor `#rrggbb` ou nula;
  prazo válido ou nulo; descrição com trim; título 300.
- **PL94 — Editar** (`M/pages/api.php:356-366`): `completed_at` mantido (ou
  agora) em coluna concluída, nulo nas outras; trocar de coluna sincroniza o
  item ligado (PL98).
- **PL95 — Criar** (`M/pages/api.php:367-377`): no fim da coluna
  (`sort_order` = maior + 1); `created_by`; `completed_at` = agora se a coluna
  for concluída; auditoria `planejamento.card_create` `{board_id, title}`.
- **PL96 — Notificação** (`M/pages/api.php:378-381`): responsável diferente
  de mim e do anterior → "Cartão atribuído a você", "título(200) — quadro",
  link do quadro com o cartão (ver XPL3).
- **PL97 — Resposta** (`M/pages/api.php:99-103,382,406`): gravar e mover
  fazem `updated_at = NOW()` no quadro; toda escrita de cartão e coluna
  devolve o estado do quadro (colunas e cartões) + `id` ou `aviso`.
- **PL98 — Sincronizar com o plano** (`M/pages/api.php:110-127`): só se quem
  mexe tem `plans.edit` e o cartão tem vínculo; entrou em coluna concluída →
  item concluído, 100, `completed_at` agora; saiu → de concluído para em
  andamento, `completed_at` nulo (progresso mantido); recalcula o plano. O PHP
  não confere plano arquivado nem excluído (PDP7 → XPL9).
- **PL99 — Mover** (`M/pages/api.php:385-415`): coluna do quadro, senão
  "Coluna inválida."; até 500 ids (+ o próprio cartão); numa transação: coluna
  e `completed_at` (mantém/agora ou nulo) e `sort_order` = índice só dos
  listados que estão na coluna; sincroniza quando mudou de coluna e de estado
  concluído; aviso 'Limite WIP da coluna "X" excedido (n/m).' quando passa do
  WIP.
- **PL100 — Excluir** (`M/pages/api.php:417-422`): comentários juntos;
  auditoria `planejamento.card_delete` `{board_id, title}`.
- **PL101 — Checklist** (`M/pages/api.php:424-433`): índice existente →
  feito 0/1 e regrava a lista; senão, nada.
- **PL102 — Comentar** (`M/pages/api.php:435-450`): "Escreva o
  comentário."; texto cortado em 4000; notifica o responsável (≠ eu) "Novo
  comentário no cartão" com o título (200) e o link; devolve os comentários.

### M. Colunas (API)

- **PL103 — Adicionar** (`M/pages/api.php:452-463`): `boards.edit`; "Informe
  o nome da coluna."; nome 100; cor ou nula; WIP 0–999; concluída; no fim.
- **PL104 — Editar** (`M/pages/api.php:465-484`): "Coluna não encontrada."
  (404); ausentes, cor, WIP, concluída e nome ficam como estão (nome vazio é
  erro); virar ou deixar de ser concluída ajusta o `completed_at` de todos os
  cartões dela — sem sincronizar planos (PDP9).
- **PL105 — Excluir** (`M/pages/api.php:486-502`): com cartões, exige destino
  no mesmo quadro (409 "A coluna tem N cartão(ões). Escolha a coluna de destino
  para movê-los."), move ajustando `completed_at`; apaga.
- **PL106 — Reordenar** (`M/pages/api.php:504-510`): até 500 ids; só as do
  quadro.
- **PL107 — Janela da coluna** (`M/pages/boards.php:462-480`;
  `A/boards.js:421-470`): "Nome \*" (100), Cor (padrão `#0d6efd`), "Limite WIP
  (0 = sem limite)", "Coluna de concluídos"; excluir com destino ("Escolha a
  coluna de destino para os cartões." se faltar; 'Excluir a coluna "X" e mover
  N cartão(ões)?'); setas para a esquerda e a direita reordenam.

### N. Diagramas: lista, privacidade e criação

- **PL108 — Privacidade** (`M/pages/diagrams.php:91-116,897-900`): público é
  visível a quem tem `diagrams.view`; privado, só ao autor e a quem tem
  `diagrams.delete` (diagrama não tem membros). Vale em ver, editar, salvar,
  versões, exportar, imprimir, propriedades, excluir, restaurar e salvar como
  modelo (403 "Este diagrama é privado."); inexistente → 404 "Diagrama não
  encontrado.".
- **PL109 — Lista** (`M/pages/diagrams.php:890-1012`): tipo (7), busca (100
  caracteres; título ou descrição), Todos/"Meus diagramas" (autor), plano
  (`?plan_id`, "Diagramas do plano #N · ver todos"); `updated_at` desc, até
  120; cartão com miniatura (abre o editor com `diagrams.edit`, senão a
  visualização), título, cadeado, tipo, "vN", plano, descrição (90), "autor ·
  data"; botões Visualizar, Editar, Versões, Excluir ('Excluir o diagrama
  "T"?'); "N diagrama(s)"; vazio "Nenhum diagrama encontrado." e "Criar o
  primeiro diagrama".
- **PL110 — Miniaturas** (`M/pages/diagrams.php:161-172,926-935`): gravadas
  ao salvar (SVG até 262 144 bytes; maior, nenhuma); faltando, até 40 por
  página são feitas na hora, sem gravar.
- **PL111 — Novo** (`M/pages/diagrams.php:415-511`): `diagrams.create`;
  "Título" (200; exemplo "Ex.: Fluxo de admissão do paciente"), Tipo,
  "Descrição (opcional)", "Plano de trabalho vinculado" (rascunho/ativos, até
  300, só se houver), "Público (visível a todos com acesso aos diagramas)"
  marcado, com "Desmarcado: só você e os gestores do módulo veem este
  diagrama."; "Começar a partir de": "Em branco" e os modelos ativos com
  miniatura, ícone e descrição (110); escolher um modelo troca o tipo pelo
  mapa de nomes (`M/pages/diagrams.php:423`, PDP6).
- **PL112 — Criar** (`M/pages/diagrams.php:256-292`): título (linha 200) ou o
  nome do modelo ou "Novo diagrama"; tipo inválido → Fluxograma; descrição
  (texto 5000); modelo inexistente ou inativo → "Modelo não encontrado ou
  inativo."; plano não excluído, senão nenhum; dados = modelo validado ou o
  diagrama em branco; numa transação: diagrama (versão 1), miniatura e versão
  1 com a nota 'Criado a partir do modelo "X"' ou "Criado em branco";
  auditoria `planejamento.diagram_create` `{title, kind, template_id}`;
  "Diagrama criado. Edite-o e clique em Salvar para gravar as alterações.";
  vai ao editor (com `diagrams.edit`) ou à visualização.

### O. Diagramas: o JSON v1

- **PL113 — Formato** (`M/lib/diagram.php:11-16,26-71`):
  `{v:1, canvas:{w,h,grid,bg}, nodes:[…], edges:[…]}`; 7 tipos de diagrama;
  13 tipos de nó com rótulo, tamanho e cores; em branco: 1600 × 1000, grade 20,
  fundo `#ffffff`.
- **PL114 — Tela** (`M/lib/diagram.php:176-182`): `w` e `h` 200–20000
  (padrão 1600/1000), `grid` 0–200 (20), arredondados a 2 casas e **truncados**
  para inteiro; `bg` cor válida (inclui `none`) ou `#ffffff`.
- **PL115 — Nós** (`M/lib/diagram.php:185-244`): até 2000; tipo desconhecido
  → `process`; id `^[A-Za-z0-9_-]{1,40}$` sem repetir; inválidos e repetidos
  recebem `n1`, `n2`… pulando os ids válidos declarados; `x`/`y` ±100000
  (0); `w`/`h` 10–20000 (padrão do tipo); números pelo `is_numeric` do PHP
  (aceita espaços, expoente, "5." e ".5"; recusa "0x1A"), finitos, com 2
  casas; texto plano sem caracteres de controle (menos `\n` e `\t`), CRLF →
  LF, 2000 caracteres; `fill`/`stroke`/`color` `#rgb`, `#rrggbb` ou
  `#rrggbbaa` em minúsculas, `none`/`transparent` → `none`; `fontSize` inteiro
  6–120 (truncado); `bold` só `true` (pelo "não vazio" do PHP: `"false"` é
  verdadeiro); `align` left/center/right; `strokeWidth` 0–20; `link` (PL117).
- **PL116 — Arestas** (`M/lib/diagram.php:246-308`): até 4000; origem e
  destino com id válido e existente, senão a aresta some; ids `e1`, `e2`… nos
  inválidos e repetidos; `label` (200); `fromSide`/`toSide` top, right, bottom,
  left; `style` só `dashed`; `arrow` end, both, none; `route` só `straight`;
  `color` válida e diferente de `none`; `width` 0,5–12; até 50 pontos `{x,y}`
  ou `[x,y]`.
- **PL117 — Link do nó** (`M/lib/diagram.php:94-116`): até 500 bytes, sem
  caracteres de controle; recusa `//`, `\\` e `/\` (protocolo relativo),
  aspas, `<`, `>` e crase; aceita `http(s)://`, `mailto:`, `/`, `./`,
  `index.php` e `?`.
- **PL118 — Textos de uma linha** (`M/lib/diagram.php:122-142`): título,
  nota, nome — texto plano com `\n`/`\t` → espaço, espaços repetidos → um,
  trim e corte (título 200, nota 255, nome de modelo 150, descrição de modelo
  500); texto com UTF-8 inválido vira vazio.
- **PL119 — Ler o JSON gravado** (`M/lib/diagram.php:316-327`): inválido,
  vazio ou com mais de 31 níveis de lista/objeto (`json_decode` com
  profundidade 32) → diagrama em branco; sempre passa pela validação.
- **PL120 — Texto canônico** (`M/lib/diagram.php:330-333`): `json_encode`
  sem escapar unicode e barras, na ordem de chaves da validação (nó: id, type,
  x, y, w, h, text, fill, stroke, color, fontSize, bold, align, strokeWidth,
  link; aresta: id, from, to, label, fromSide, toSide, style, arrow, route,
  color, width, points); números no formato mais curto (sem ".0"), `-0`
  escrito "-0", U+2028/U+2029 como `\u2028`/`\u2029`. "Mudou" = texto
  canônico diferente.

### P. Diagramas: geometria e SVG

- **PL121 — Medida e quebra de texto** (`M/lib/diagram.php:340-415`):
  largura por caractere em "em" (espaço e `ijl|!.,:;'` 0,28; `ftrI()[]-`
  0,36; `mwMW@` 0,88; maiúscula 0,68; demais 0,56; fora do ASCII, maiúscula
  pelo `mb_strtoupper`/`mb_strtolower`); quebra nas palavras (espaços), palavra
  maior que a largura por caractere (code point), linhas vazias mantidas,
  `rtrim` do PHP em cada parágrafo.
- **PL122 — Formas, portas e rotas** (`M/lib/diagram.php:418-585,603-756`):
  estilo por tipo, portas nos 4 lados, lados automáticos pela posição relativa,
  saída de 24 px, rota ortogonal ou reta, pontos manuais, simplificação,
  ponto médio do rótulo, caixa de texto por tipo, contorno do desenho.
- **PL123 — SVG** (`M/lib/diagram.php:591-600,758-890`): `viewBox` da tela
  ou do contorno (ajustado ou miniatura) com folga 20 (mín. 40); números com
  até 2 casas sem zeros à direita e "-0" → "0" (`number_format` do PHP);
  fundo; marcadores de seta por cor (início e fim) com o prefixo do `id`;
  raias atrás, depois arestas, depois nós; rótulo de aresta 12 px com fundo
  branco (opacidade 0,92) e quebra em 220; link do nó como
  `<a href xlink:href target="_blank" rel="noopener">` só com `links` (padrão:
  sim, menos na miniatura); escapes XML (`ENT_XML1 | ENT_QUOTES`).
- **PL124 — Miniatura** (`M/pages/diagrams.php:163-172`): 100% × 100%, sem
  links, prefixo `pdt{id}`; acima de 262 144 bytes, sem miniatura.

### Q. Diagramas: salvar, versões e propriedades

- **PL125 — Salvar** (`M/pages/diagrams.php:190-246`): `diagrams.edit` (403
  "Sem permissão para editar diagramas."); corpo acima de 2 097 152 bytes → 413
  "Diagrama muito grande (limite de 2 MB)."; JSON inválido (inclui UTF-8
  inválido e mais de 31 níveis) → 400 "JSON inválido."; CSRF no corpo (PL6);
  id em `?id` ou no corpo; 404/403 (PL108); título (linha 200; vazio → o
  atual); nota (255); dados validados (PL114–PL117); mudou = texto canônico
  diferente do gravado (normalizado de novo); com mudança: versão + 1, linha
  de versão (título, dados, nota, autor) e o diagrama (título, dados,
  miniatura, versão, `updated_by`); sem mudança e com outro título: só o
  título; auditoria `planejamento.diagram_save` `{title, version}` só com
  mudança; resposta `{versão, mudou, título, gravado em dd/mm/aaaa HH:ii}`;
  falha → 500 "Erro ao gravar: " + mensagem da exceção (PDP4 → XPL4).
- **PL126 — Restaurar** (`M/pages/diagrams.php:314-336`): `diagrams.edit`;
  "Versão não encontrada."; nova versão = atual + 1 com os dados da escolhida,
  o título **atual** e a nota "Restaurado da versão V"; miniatura; auditoria
  `planejamento.diagram_restore` `{from_version, version}`; "Versão V
  restaurada como versão W."; volta às versões.
- **PL127 — Propriedades** (`M/pages/diagrams.php:339-358,564-582`):
  `diagrams.edit`; título (vazio → o atual), tipo (inválido → o atual),
  descrição (5000; vazia → nula), plano (não excluído, senão nenhum; o plano já
  ligado aparece mesmo fora da lista), público; auditoria
  `planejamento.diagram_update` `{title, kind, is_public}`; "Propriedades
  atualizadas."; volta ao editor (ou à visualização com `back=view`).
- **PL128 — Excluir** (`M/pages/diagrams.php:305-311`): `diagrams.delete`;
  lógica (`deleted_at`, `updated_by`); auditoria `planejamento.diagram_delete`
  `{title}`; "Diagrama excluído."
- **PL129 — Salvar como modelo** (`M/pages/diagrams.php:361-406,584-601`):
  `templates.create` (e `templates.edit` para atualizar um existente); nome
  (linha 150; vazio → título do diagrama); descrição (linha 500; vazia ao
  atualizar → a do modelo); dados = o JSON do editor (até 2 MB, profundidade
  32, validado) ou o gravado; ícone pelo tipo do diagrama; novo: ordem = maior
  dos de diagrama + 1, não sistema, ativo; atualizar um modelo de diagrama que
  não existe → "Modelo não encontrado."; auditoria
  `planejamento.template_create`/`template_update` `{name, from_diagram}`;
  'Modelo "N" criado a partir deste diagrama.' / 'Modelo "N" atualizado com o
  diagrama atual.' (sem os limites dos modelos: PDP8 → XPL10).
- **PL130 — Versões** (`M/pages/diagrams.php:741-802`): por versão desc, com
  nota, título (se diferente do atual), data, autor ("—") e tamanho "N,N KB";
  "atual"; ver uma versão (`?v`; inexistente → "Versão não encontrada."); SVG
  da versão (`diagrams.export`); restaurar (`diagrams.edit`, menos na atual;
  "Restaurar a versão V? Uma nova versão será criada."); vazio "Nenhuma versão
  gravada."

### R. Diagramas: ver, exportar, imprimir

- **PL131 — Visualizar** (`M/pages/diagrams.php:679-736`): SVG ajustado (100%)
  com links; título, tipo, "vN", "Privado"; "Criado por X em d · atualizado d
  por Y"; plano (link; "Plano #N" sem título); "Voltar", "Editar"
  (`diagrams.edit`), "Versões", SVG/PNG/JSON/Imprimir (`diagrams.export`),
  "Excluir" (`diagrams.delete`; "Excluir este diagrama?"); descrição.
- **PL132 — Exportar** (`M/pages/diagrams.php:174-179,862-885`):
  `diagrams.export`; `?v` (inexistente → a atual); `format=json` ou SVG
  (padrão); JSON com 4 espaços (`JSON_PRETTY_PRINT`) do diagrama normalizado;
  SVG com o cabeçalho XML, ajustado e com links; nome do arquivo transliterado
  para ASCII, o que não for letra/dígito/`_`/`-` vira "-", minúsculas, vazio
  → "diagrama", sufixo `-vN`; `nosniff`, `no-store`, `Content-Length`;
  auditoria `planejamento.diagram_export` `{format, version}`.
- **PL133 — Imprimir** (`M/pages/diagrams.php:807-857`): `diagrams.export`;
  `?v`, `?size` a4/a3 (padrão A4), `?auto` (padrão: imprime ao abrir);
  paisagem, margem 10 mm; barra (A4, A3, "Imprimir / PDF", "Fechar") que some
  na impressão; título (+ " (vN)"); "tipo · autor · atualizado em d · A4
  paisagem"; SVG ajustado sem links.
- **PL134 — PNG** (`A/diagram-editor.js:457-477`): no navegador; escala
  min(3, max(1, 2400/largura)); fundo branco; erro → "Não foi possível gerar o
  PNG neste navegador."

### S. Editor visual

- **PL135 — Abrir** (`M/pages/diagrams.php:516-562`): sem `diagrams.edit` vai
  à visualização; título editável (200; Enter tira o foco), tipo, "vN",
  cadeado se privado; Salvar, Versões, SVG/PNG/JSON/Imprimir
  (`diagrams.export`), Propriedades, "Salvar como modelo"
  (`templates.create`), Visualizar.
- **PL136 — Ferramentas** (`A/diagram-editor.js:534-712`): barra (desfazer,
  refazer, zoom, ajustar, grade, encaixe, frente/trás, alinhar ×6,
  distribuir ×2, excluir, duplicar, exportar, imprimir, tela cheia); paleta dos
  13 tipos (arrastar para inserir); painel de propriedades — nó (tipo, texto,
  cores, fonte, negrito, alinhamento, borda, x/y com um só selecionado, w/h,
  link), aresta (rótulo, estilo, seta, rota, espessura, cor, lados), tela
  (largura, altura, grade, fundo) e a nota da versão.
- **PL137 — Gestos** (`A/diagram-editor.js:1004-1236,1407-1440`): selecionar
  (clique, Shift, faixa), mover com encaixe na grade, redimensionar, conectar
  pelas portas, reconectar as pontas, editar texto com duplo clique
  (Ctrl+Enter confirma, Esc cancela), raias se ajustam ao conteúdo, a tela
  cresce, zoom de 10% a 400% (roda, botões, ajustar), arrastar a tela com
  espaço.
- **PL138 — Atalhos** (`A/diagram-editor.js:1237-1272`): Ctrl+Z,
  Ctrl+Shift+Z/Ctrl+Y, Ctrl+C/V/D/A/S, Ctrl+Shift+]/[, Delete/Backspace, Esc,
  "+"/"=", "−"/"\_", "0", "F", F2/Enter (editar texto), setas (Shift = 10;
  sem seleção, rola a tela).
- **PL139 — Desfazer** até 100 passos (`A/diagram-editor.js:713-733`).
- **PL140 — Salvar no editor** (`A/diagram-editor.js:999-1001,1500-1530`;
  `M/pages/diagrams.php:613-662`): título vazio → "Informe o título do
  diagrama."; sucesso → "Diagrama salvo (versão N)." ou "Nenhuma alteração no
  desenho — título atualizado."; erro → "Não foi possível salvar: …" ou "Falha
  de rede ao salvar: …"; "● " no título da aba com alterações; aviso ao sair
  com alterações; Propriedades e "Salvar como modelo" salvam antes, se houver
  alterações.
- **PL141 — Nome dos arquivos no navegador** (`A/diagram-editor.js:1531-1534`):
  sem acentos, o resto que não for letra/dígito/`_`/`-` vira "-", minúsculas,
  vazio → "diagrama".

### T. Modelos

- **PL142 — Lista** (`M/pages/templates.php:348-438`): `templates.view`; abas
  Todos/Plano/Quadro/Diagrama; desativados só com `templates.edit` ("Ver
  desativados"/"Ver ativos" e o alerta "Exibindo modelos desativados (não
  aparecem para uso)."); agrupados por tipo ("Modelos de plano de trabalho",
  "Modelos de quadro", "Modelos de diagrama / fluxograma"), por tipo, ordem e
  nome; cartão com ícone, nome, "sistema" ou o criador ("personalizado"),
  "desativado", descrição e resumo (PL143); "Usar modelo" (ativo e com a
  permissão de criar o recurso), Editar, Duplicar, Ativar/Desativar, Excluir
  (não sistema; "Excluir o modelo definitivamente?"). Vazio: "Nenhum
  modelo[ desativado][ deste tipo]."
- **PL143 — Resumo** (`M/pages/templates.php:91-125`): plano "N item(ns) ·
  tipo" + os 3 primeiros títulos (60); quadro: colunas com cor e WIP e "tipo ·
  pontos · sprint Nd · etiquetas"; diagrama: miniatura (1 a 120 nós) ou "N
  elemento(s), M conexão(ões)".
- **PL144 — Formulário** (`M/pages/templates.php:224-343`;
  `A/plans.js:275-517`): `templates.create`/`templates.edit`; tipo fixo ao
  editar; "Nome \*" (150), Descrição (500), "Ícone (Bootstrap Icons)" com
  sugestões, Ordem; editor de plano (árvore com tipo de plano e "detalhes"
  5W2H), de quadro (colunas com cor, WIP e concluída; tipo; etiquetas; pontos;
  sprint 0–365; padrão 3 colunas com WIP 3 na do meio), de diagrama (JSON,
  "Validar / formatar", "Abrir no editor de diagramas", pré-visualização).
- **PL145 — Validação** (`M/pages/templates.php:25-88`): até 512 KB (bruto e
  normalizado: "O conteúdo do modelo é grande demais (máximo de 512 KB)."); JSON
  (profundidade 64) "O conteúdo do modelo não é um JSON válido."; plano sem
  itens → "Informe ao menos um item (objetivo/meta/ação) no modelo de plano.";
  quadro sem colunas → "Informe ao menos uma coluna no modelo de quadro.";
  diagrama: lista `nodes` ('O JSON do diagrama deve conter a lista "nodes" (e
  opcionalmente "edges" e "canvas").'), até 400 nós ("O diagrama tem N
  elementos — o máximo por modelo é 400."), até 800 conexões ("O diagrama tem
  conexões demais — o máximo por modelo é 800."), elemento/conexão inválidos
  ("O elemento nº N do diagrama é inválido." / "A conexão nº N do diagrama é
  inválida."), e a validação v1.
- **PL146 — Gravar** (`M/pages/templates.php:139-178`): "Tipo de modelo
  inválido."; "Informe o nome do modelo."; ícone `^bi-[a-z0-9-]{1,50}$` ou
  nulo; descrição 500; ordem inteira; auditoria `planejamento.template_create`
  /`template_update` `{name, kind}`; "Modelo criado." / "Modelo atualizado.";
  volta à lista do tipo.
- **PL147 — Normalização** (`M/lib.php:258-343`): plano: até 4 níveis,
  título obrigatório (300), tipo padrão por nível, campos 5W2H (onde 200,
  demais 2000), prioridade, custo com 2 casas, até 200 por lista; quadro: até
  20 colunas (nome 100, cor, WIP ≤ 999, concluída), tipo (Kanban), etiquetas,
  pontos, sprint ≤ 365.
- **PL148 — Duplicar** (`M/pages/templates.php:184-195`): `templates.create`;
  nome + " (cópia)" (150), mesmo conteúdo, ordem + 1, ativo, não sistema;
  auditoria `planejamento.template_duplicate` `{from, name}`; "Modelo
  duplicado. Ajuste o nome e o conteúdo da cópia."; abre a edição.
- **PL149 — Ativar e desativar** (`M/pages/templates.php:197-204`):
  `templates.edit`; auditoria `planejamento.template_activate`/`deactivate`
  `{name}`; "Modelo ativado." / "Modelo desativado (não aparece mais para
  uso)."
- **PL150 — Excluir** (`M/pages/templates.php:206-216`): `templates.delete`;
  de sistema → "Modelos fornecidos pelo sistema não podem ser excluídos —
  apenas desativados."; exclusão física (planos, quadros e diagramas ficam com
  modelo nulo); auditoria `planejamento.template_delete` `{name, kind}`;
  "Modelo excluído."
- **PL151 — Modelos de sistema** (`sql/modules/planejamento.sql:231-284`):
  11 sementes (3 de plano, 3 de quadro, 5 de diagrama) com `is_builtin = 1`.

### U. Auditoria, datas e endereços

- **PL152 — Ações auditadas** (módulo `planejamento`, usuário da sessão,
  detalhes como o PHP grava: JSON sem escapar unicode, com a barra escapada —
  `jsonComoPhp` do núcleo):

  | Ação                                                                               | Entidade           | Detalhes                         |
  | ---------------------------------------------------------------------------------- | ------------------ | -------------------------------- |
  | `planejamento.plan_create`                                                         | `plan_plans`       | `{title, template_id}`           |
  | `planejamento.plan_update`                                                         | `plan_plans`       | `{title}`                        |
  | `planejamento.plan_archive` / `plan_unarchive` / `plan_delete`                     | `plan_plans`       | `{title}`                        |
  | `planejamento.plan_item_delete`                                                    | `plan_plan_items`  | `{plan_id, title}`               |
  | `planejamento.board_create`                                                        | `plan_boards`      | `{name, template_id}`            |
  | `planejamento.board_update` / `board_archive` / `board_unarchive` / `board_delete` | `plan_boards`      | `{name}`                         |
  | `planejamento.card_create` / `card_delete`                                         | `plan_board_cards` | `{board_id, title}`              |
  | `planejamento.diagram_create`                                                      | `plan_diagrams`    | `{title, kind, template_id}`     |
  | `planejamento.diagram_save`                                                        | `plan_diagrams`    | `{title, version}`               |
  | `planejamento.diagram_update`                                                      | `plan_diagrams`    | `{title, kind, is_public}`       |
  | `planejamento.diagram_restore`                                                     | `plan_diagrams`    | `{from_version, version}`        |
  | `planejamento.diagram_delete`                                                      | `plan_diagrams`    | `{title}`                        |
  | `planejamento.diagram_export`                                                      | `plan_diagrams`    | `{format, version}`              |
  | `planejamento.template_create` / `template_update` (formulário)                    | `plan_templates`   | `{name, kind}`                   |
  | `planejamento.template_create` / `template_update` (do diagrama)                   | `plan_templates`   | `{name, from_diagram}`           |
  | `planejamento.template_duplicate`                                                  | `plan_templates`   | `{from, name}`                   |
  | `planejamento.template_activate` / `template_deactivate`                           | `plan_templates`   | `{name}`                         |
  | `planejamento.template_delete`                                                     | `plan_templates`   | `{name, kind}`                   |
  | `plan_progress_recalculated` (recálculo em lote, sem usuário)                      | `plan_plans`       | `{antes, depois, itens, origem}` |

  Sem auditoria: adicionar, editar, concluir, mover e reordenar item; status
  do plano; editar e mover cartão; colunas; checklist; comentário. O título
  vai como digitado (com trim, sem o corte da coluna), como no PHP
  (`M/pages/plans.php:66,94`; `M/pages/boards.php:95,110`).

- **PL153 — Datas** (`M/lib.php:112-139`): hoje e agora no fuso de São Paulo;
  "dd/mm/aaaa" e "dd/mm/aaaa HH:ii"; data de formulário só `AAAA-MM-DD` que
  exista no calendário, senão vazia.
- **PL154 — Endereços antigos.** Todo endereço `index.php?m=planejamento&…`
  que o PHP gera (menus, links, notificações já gravadas com o endereço
  absoluto, favoritos) leva à tela equivalente (§3.5), lido como o roteador do
  PHP o lê (PL3, PL4).

### V. Recálculo em lote

- **PL155 — Script manual** (`scripts/planejamento-recalcular.php:1-94`): sem
  rotina no cron; confere todos os planos não excluídos por id; sem opção, só
  mostra (nada gravado; usuário de banco só leitura serve); `--aplicar` grava
  numa transação e audita `plan_progress_recalculated` (sem usuário, módulo
  `planejamento`) por plano que mudou; falha → "Falhou, nada foi gravado: …" e
  saída 1; opção desconhecida → saída 2. Resumo: "N plano(s) conferido(s); N
  mudam de progresso; N item(ns) com filhos (objetivo, meta, ação com tarefas)
  mudam" e a lista — o PHP imprime o título do plano (XPL16).

---

## 3. Superfície nova

### 3.1 Convenções da API

- Base `{BASE_PATH}/api/planejamento`; tudo no contexto **autenticado**; toda
  rota declara `config.perm` (a chave `planejamento:<recurso>.<ação>` do PHP;
  lista = qualquer uma). Escritas com CSRF do app (cabeçalho), como as demais.
  As rotas das páginas `plans.php`, `boards.php`, `diagrams.php` e
  `templates.php` declaram também `config.permPagina` (o `.view` da página,
  que o PHP exige com `core_require` antes de qualquer ação; PL5): um gancho
  do módulo confere a chave da página antes da chave da ação (seg1-01, §17).
  As rotas da `api.php` (itens, cartões, colunas) não têm a da página, como
  no PHP.
- Erro no formato do app (`{erro, mensagem}`, `ErroApi`), com a mensagem exata
  do PHP e o mesmo código onde a API do PHP tinha código (400, 403, 404, 405,
  409, 413, 419); nas ações que no PHP eram formulário (redirecionavam com
  aviso), validação → 422, inexistente → 404, arquivado → 409. Sucesso das
  ações de formulário → `{mensagem, tipo}` com o aviso que o PHP mostraria.
- Privacidade (PL69, PL108) antes de tudo: quadro ou diagrama que a pessoa
  não vê responde como inexistente (404) nas rotas de quadro e com 403 "Este
  diagrama é privado." nas de diagrama, como no PHP.
- Corpo JSON padrão até 1 MiB; o desenho do diagrama tem teto próprio de
  2 097 152 bytes (`bodyLimit` da rota), com a mensagem do PHP no 413
  (PL125).
- Datas `AAAA-MM-DD` e `AAAA-MM-DD HH:MM:SS` como o banco devolve; a tela
  formata.

### 3.2 Rotas da API

| Método e caminho                              | Permissão                   | Antes, a da página | Requisito   |
| --------------------------------------------- | --------------------------- | ------------------ | ----------- |
| `GET /painel`                                 | `dashboard.view`            | —                  | PL9–PL17    |
| `GET /usuarios`                               | `plans.view`, `boards.view` | —                  | PL8         |
| `GET /planos`                                 | `plans.view`                | —                  | PL18–PL20   |
| `GET /planos/modelos`                         | `plans.create`              | `plans.view`       | PL23        |
| `POST /planos`                                | `plans.create`              | `plans.view`       | PL24, PL26  |
| `GET /planos/:id`                             | `plans.view`                | —                  | PL32–PL44   |
| `GET /planos/:id/edicao`                      | `plans.edit`                | `plans.view`       | PL24, PL25  |
| `PUT /planos/:id`                             | `plans.edit`                | `plans.view`       | PL24, PL25  |
| `POST /planos/:id/status`                     | `plans.edit`                | `plans.view`       | PL30        |
| `POST /planos/:id/arquivar` · `/desarquivar`  | `plans.delete`              | `plans.view`       | PL28        |
| `DELETE /planos/:id`                          | `plans.delete`              | `plans.view`       | PL29        |
| `GET /planos/:id/papel` · `/pdf`              | `plans.export`              | `plans.view`       | PL64–PL68   |
| `GET /planos/:id/itens`                       | `plans.view`                | —                  | PL45        |
| `POST /planos/:id/itens`                      | `plans.edit`                | —                  | PL47        |
| `POST /planos/:id/itens/reordenar`            | `plans.edit`                | —                  | PL53        |
| `PUT /itens/:id`                              | `plans.edit`                | —                  | PL48, PL49  |
| `POST /itens/:id/concluir`                    | `plans.edit`                | —                  | PL50        |
| `POST /itens/:id/mover`                       | `plans.edit`                | —                  | PL52        |
| `DELETE /itens/:id`                           | `plans.edit`                | —                  | PL51        |
| `GET /quadros`                                | `boards.view`               | —                  | PL70        |
| `GET /quadros/modelos`                        | `boards.create`             | `boards.view`      | PL73        |
| `POST /quadros`                               | `boards.create`             | `boards.view`      | PL74–PL77   |
| `GET /quadros/:id`                            | `boards.view`               | —                  | PL81–PL91   |
| `GET /quadros/:id/estado`                     | `boards.view`               | —                  | PL97        |
| `GET /quadros/:id/configuracao`               | `boards.edit`               | `boards.view`      | PL71–PL73   |
| `PUT /quadros/:id`                            | `boards.edit`               | `boards.view`      | PL74–PL77   |
| `POST /quadros/:id/arquivar` · `/desarquivar` | `boards.delete`             | `boards.view`      | PL78        |
| `GET /quadros/:id/exclusao`                   | `boards.delete`             | `boards.view`      | XPL17       |
| `DELETE /quadros/:id`                         | `boards.delete`             | `boards.view`      | PL79        |
| `POST /quadros/:id/cartoes`                   | `boards.cards`              | —                  | PL93, PL95  |
| `GET /cartoes/:id`                            | `boards.view`               | —                  | PL92        |
| `PUT /cartoes/:id`                            | `boards.cards`              | —                  | PL93, PL94  |
| `POST /cartoes/:id/mover`                     | `boards.cards`              | —                  | PL99        |
| `DELETE /cartoes/:id`                         | `boards.cards`              | —                  | PL100       |
| `POST /cartoes/:id/checklist/:indice`         | `boards.cards`              | —                  | PL101       |
| `POST /cartoes/:id/comentarios`               | `boards.cards`              | —                  | PL102       |
| `POST /quadros/:id/colunas`                   | `boards.edit`               | —                  | PL103       |
| `POST /quadros/:id/colunas/reordenar`         | `boards.edit`               | —                  | PL106       |
| `PUT /colunas/:id`                            | `boards.edit`               | —                  | PL104       |
| `DELETE /colunas/:id`                         | `boards.edit`               | —                  | PL105       |
| `GET /diagramas`                              | `diagrams.view`             | —                  | PL109       |
| `GET /diagramas/modelos`                      | `diagrams.create`           | `diagrams.view`    | PL111       |
| `POST /diagramas`                             | `diagrams.create`           | `diagrams.view`    | PL112       |
| `GET /diagramas/:id`                          | `diagrams.view`             | —                  | PL131       |
| `PUT /diagramas/:id/desenho`                  | `diagrams.edit`             | `diagrams.view`    | PL125       |
| `PUT /diagramas/:id/propriedades`             | `diagrams.edit`             | `diagrams.view`    | PL127       |
| `DELETE /diagramas/:id`                       | `diagrams.delete`           | `diagrams.view`    | PL128       |
| `GET /diagramas/:id/versoes`                  | `diagrams.view`             | —                  | PL130       |
| `GET /diagramas/:id/versoes/:versao`          | `diagrams.view`             | —                  | PL130       |
| `POST /diagramas/:id/restaurar`               | `diagrams.edit`             | `diagrams.view`    | PL126       |
| `GET /diagramas/:id/exportar`                 | `diagrams.export`           | `diagrams.view`    | PL132       |
| `POST /diagramas/:id/modelo`                  | `templates.create`          | `diagrams.view`    | PL129       |
| `GET /modelos`                                | `templates.view`            | —                  | PL142       |
| `GET /modelos/:id`                            | `templates.edit`            | `templates.view`   | PL144       |
| `POST /modelos`                               | `templates.create`          | `templates.view`   | PL145–PL147 |
| `PUT /modelos/:id`                            | `templates.edit`            | `templates.view`   | PL145–PL147 |
| `POST /modelos/:id/duplicar`                  | `templates.create`          | `templates.view`   | PL148       |
| `POST /modelos/:id/alternar`                  | `templates.edit`            | `templates.view`   | PL149       |
| `DELETE /modelos/:id`                         | `templates.delete`          | `templates.view`   | PL150       |

O Gantt (PL43–PL44) e o burndown (PL84) são calculados na API com as datas de
São Paulo e vão como números; a tela desenha. O papel do plano usa o motor do
núcleo (`renderizarPapel`, CSP com nonce do papel) e o PDF, o motor do PDF.

### 3.3 Rotas da web

`/planejamento` (Painel); `/planejamento/planos`, `/planos/novo`,
`/planos/:id`, `/planos/:id/editar`, `/planos/:id/papel` (abre o papel em
nova aba); `/planejamento/quadros`, `/quadros/novo`, `/quadros/:id`,
`/quadros/:id/configurar`; `/planejamento/diagramas`, `/diagramas/novo`,
`/diagramas/:id`, `/diagramas/:id/editar`, `/diagramas/:id/versoes`,
`/diagramas/:id/imprimir`; `/planejamento/modelos`, `/modelos/novo`,
`/modelos/:id/editar`. Arrastar cartões tem o equivalente pelo teclado
(cartão com foco: setas mudam de coluna e de posição; a mesma rota de mover).

### 3.4 Comandos

Nenhuma tarefa agendada. O recálculo em lote (PL155) vira o script do
operador `apps/api/scripts/planejamento-recalcular.mjs` (como os de medição),
com a mesma prévia, o mesmo `--aplicar` numa transação, as mesmas saídas 1 e 2
e a mesma auditoria; a saída só traz ids e números (XPL16).

### 3.5 Endereços antigos (tradutor)

O mapa `enderecosAntigos` do módulo, lido como o roteador do PHP o lê (`page`
em minúsculas só `[a-z0-9-]`, ausente = `dashboard`; `action` só `[a-z_]` sem
passar para minúsculas, desconhecida = lista; ids pelo `(int)` do PHP; os
filtros com `lerConsultaPhp`). `exato: true` em todos.

| Endereço antigo (`index.php?m=planejamento&…`)                            | Tela nova                                                      |
| ------------------------------------------------------------------------- | -------------------------------------------------------------- |
| sem `page`, `page=dashboard`                                              | `/planejamento`                                                |
| `page=plans[&q&status&kind&owner]`                                        | `/planejamento/planos[?busca&status&tipo&responsavel]`         |
| `page=plans&action=create[&template]`                                     | `/planejamento/planos/novo[?modelo]`                           |
| `page=plans&action=edit&id`                                               | `/planejamento/planos/:id/editar`                              |
| `page=plans&action=view&id`                                               | `/planejamento/planos/:id`                                     |
| `page=plans&action=print&id[&cover][&pdf][&layout]`                       | `/planejamento/planos/:id/papel[?capa=1&imprimir=1&layout]`    |
| `page=boards[&scope]`                                                     | `/planejamento/quadros[?escopo]`                               |
| `page=boards&action=create[&template&plan_id]`                            | `/planejamento/quadros/novo[?modelo&plano]`                    |
| `page=boards&action=edit&id`                                              | `/planejamento/quadros/:id/configurar`                         |
| `page=boards&action=view&id[&card]`                                       | `/planejamento/quadros/:id[?cartao]`                           |
| `page=diagrams[&kind&q&scope&plan_id]`                                    | `/planejamento/diagramas[?tipo&busca&escopo&plano]`            |
| `page=diagrams&action=create[&template&plan_id&kind]`                     | `/planejamento/diagramas/novo[?modelo&plano&tipo]`             |
| `page=diagrams&action=edit&id`                                            | `/planejamento/diagramas/:id/editar`                           |
| `page=diagrams&action=view&id`                                            | `/planejamento/diagramas/:id`                                  |
| `page=diagrams&action=versions&id[&v]`                                    | `/planejamento/diagramas/:id/versoes[?v]`                      |
| `page=diagrams&action=print&id[&size&v&auto]`                             | `/planejamento/diagramas/:id/imprimir[?tamanho&v&auto]`        |
| `page=diagrams&action=export&id[&format&v]`                               | o download da API (`/api/planejamento/diagramas/:id/exportar`) |
| `page=templates[&kind&inactive]`                                          | `/planejamento/modelos[?tipo&inativos=1]`                      |
| `page=templates&action=create[&kind]`                                     | `/planejamento/modelos/novo[?tipo]`                            |
| `page=templates&action=edit&id`                                           | `/planejamento/modelos/:id/editar`                             |
| `page=api&…`, ação de POST (`save`, `delete`…), id ausente onde é exigido | nenhum (`null`: o tradutor leva à página inicial)              |
| `m=admin&a=module&slug=planejamento…`                                     | nenhum (o módulo não tem tela na Administração)                |

As notificações gravadas pelo PHP têm o endereço **absoluto**
(`core_module_url`, `M/pages/api.php:219,380,445`); o `destinoDoLink` do
núcleo já reconhece o mesmo domínio e traduz.

### 3.6 Onde mora o código

- `apps/api/src/modulos/planejamento/`: `modulo.ts` (`defineModule`: menu
  PL2, rotas, `enderecosAntigos`), `rotas/*.ts`, `progresso.ts` (PL56–PL61),
  `consultas.ts`, `papel.ts`.
- `packages/diagramas/` (novo, puro, sem dependência): JSON v1, validação,
  texto canônico, geometria e o SVG em texto, usado pela API e pela web (§5).
- `apps/web/src/modulos/planejamento/`: telas, o quadro e o editor.
- `packages/shared/src/planejamento/`: os contratos (§10).

> **Etapa API (22/12/2026).** O módulo ficou em arquivos por assunto, sem
> `rotas/` nem `consultas.ts`: `modulo.ts` (menu e registro), `comum.ts`
> (recusas, tetos das colunas, `col()` para colunas qualificadas nas
> subconsultas, link no formato antigo), `painel.ts` (Painel e `GET
/usuarios`), `planos.ts` (planos, itens e o Gantt), `progresso.ts`,
> `papel.ts` (papel e PDF do plano), `quadros.ts` (quadros, cartões, colunas
> e o burndown), `diagramas.ts`, `modelos.ts` e `enderecosAntigos.ts`. O
> recálculo em lote mora em `apps/api/src/planejamentoRecalcular.ts`
> (entrada `dist/planejamento-recalcular.js` do build) e o script do operador
> em `apps/api/scripts/planejamento-recalcular.mjs`.

---

## 4. Decisões do dono e padrões a confirmar

| #   | Decisão                                                                                                                                                                           | Situação                                                                   | Onde trocar                                                                                                                        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **DP-26:** ação cancelada sai da conta; com alguma ação no plano, o progresso é a média só das ações (PL57)                                                                       | mantida como no PHP; padrão a confirmar pelo dono                          | o filtro das ações em `progresso.ts`                                                                                               |
| D2  | **Planos sem privacidade:** quem tem `plans.view` vê todos (PL32)                                                                                                                 | mantida como no PHP; padrão a confirmar pelo dono                          | o filtro de consulta de planos (um só lugar)                                                                                       |
| D3  | **Editor de diagramas:** reescrito em TypeScript/React, com o JSON v1 compatível nos dois sentidos (§5)                                                                           | decidido por medição e risco; padrão a confirmar pelo dono                 | plano B descrito em §5                                                                                                             |
| D4  | **Exclusão física do quadro** em cascata, com confirmação clara na tela (PL79, XPL17)                                                                                             | mantida como no PHP; padrão a confirmar pelo dono                          | a rota `DELETE /quadros/:id`                                                                                                       |
| D5  | **DP-40:** item que perdeu os filhos não volta ao progresso antigo (PL63)                                                                                                         | mantida (decidida na versão de testes)                                     | —                                                                                                                                  |
| D6  | **DP-46:** `round(round(x, 9))` nas bordas do ponto flutuante (PL59–PL60)                                                                                                         | mantida                                                                    | —                                                                                                                                  |
| D7  | **P2:** progresso dos contêineres limitado a 0–100 (XPL8)                                                                                                                         | corrigido só no app (P2 manda corrigir no TS)                              | —                                                                                                                                  |
| D8  | Coluna excluída ou trocada de "concluída" **não** sincroniza o plano (PDP9)                                                                                                       | mantida como no PHP; padrão a confirmar pelo dono                          | a rota de colunas                                                                                                                  |
| D9  | Texto da confirmação de excluir plano ("e todos os seus itens", exclusão lógica — PDP10)                                                                                          | mantido como no PHP; padrão a confirmar pelo dono                          | `MENSAGENS_PLANEJAMENTO.confirmarExcluirPlano`                                                                                     |
| D10 | Responsável de item **sem `plans.view`** recebe o aviso "Você é responsável por um item do plano" e não abre o plano (PL49; refutado como defeito na revisão, rodada 2 — seg2-05) | mantido como no PHP; padrão a confirmar pelo dono (conferência final, §20) | o `notificar()` da edição de item em `planos.ts` (conferir `plans.view` do destinatário antes de avisar, ou recusar o responsável) |

> **Etapa API (22/12/2026).** D1 a D4 seguem como **padrão a confirmar pelo
> dono**, implementados assim e trocáveis num lugar só: D1 (DP-26 como no
> PHP) — `contaComoAcao` em `apps/api/src/modulos/planejamento/progresso.ts`;
> D2 (planos sem privacidade) — `acharPlano` e a lista em `planos.ts`, sem
> filtro por pessoa; D3 (editor reescrito em TypeScript/React, JSON v1
> compatível nos dois sentidos) — o lado do servidor está em
> `packages/diagramas` e o texto canônico, a miniatura e o SVG exportado são
> iguais byte a byte aos do PHP nos dois sentidos (§14.3); D4 (exclusão
> física do quadro em cascata, com confirmação clara) — `DELETE /quadros/:id`
> exige `confirmar: true` e `GET /quadros/:id/exclusao` dá à tela o que será
> apagado (XPL17).

---

## 5. Editor de diagramas: medição e decisão

O plano pede "decidir entre reescrever em React e embutir o atual sob CSP com
base em medição e risco". Medido nesta etapa com o `A/diagram-editor.js` atual
num servidor estático com a **CSP do app** (`script-src 'self'`,
`style-src 'self'`), Chromium sem interface, 4 vCPU Xeon 2,1 GHz:

**Desempenho do editor atual** (redesenho completo a cada mudança):

| Nós  | Elementos SVG |     JSON | Redesenho (mediana / máx.) |
| ---- | ------------: | -------: | -------------------------: |
| 50   |           492 |   7,5 KB |               2,6 / 4,1 ms |
| 200  |         1 803 |  30,8 KB |              6,8 / 10,3 ms |
| 500  |         4 426 |  78,0 KB |             23,5 / 24,6 ms |
| 1000 |         8 797 | 156,9 KB |             29,0 / 62,2 ms |
| 2000 |        17 683 | 319,7 KB |             60,2 / 93,2 ms |

Arrastar um nó num diagrama de 1000 nós: 30 movimentos em 2 409 ms (~80 ms
por movimento: trava a 12 quadros por segundo).

**Sob a CSP do app:** exportar SVG e PNG funcionou; nenhuma violação na
página. A **impressão quebra**: o editor abre uma janela, escreve o HTML com
`document.write` e depende de `<script>` e `onclick` inline — bloqueados
("Executing inline script violates … script-src 'self'"; o `onclick` não é
compilado). Também usam `oninput` inline o formulário do item
(`A/plans.js:149`) e os botões da impressão do diagrama
(`M/pages/diagrams.php:844-852`).

**Paridade da geometria JS × PHP** (60 diagramas gerados com dados
bagunçados, `normalize` do JS × `plan_diagram_validate` do PHP, e quebra de
texto e rotas dos dois lados):

- a normalização difere em **60 de 60**: o JS arredonda a tela onde o PHP
  trunca (`fontSize` 13,7 → 14 no JS, 13 no PHP), não limita `x`/`y`/`w`,
  mantém caracteres de controle no texto, aceita `transparent` sem trocar por
  `none`, e **não reserva os ids declarados** — gera um id que colide com um
  declarado mais adiante e reaponta arestas para o nó errado (PDP12);
- a quebra de texto difere em 15 de 300 textos (todos com emoji: o JS conta
  UTF-16 e corta um emoji ao meio, deixando "\ud83e" sozinho);
- os pontos das arestas diferem em 33 de 60 diagramas.

**Decisão: reescrever** (padrão a confirmar pelo dono, D3):

1. Um pacote puro `packages/diagramas` com o JSON v1, a validação (cópia
   exata de `plan_diagram_validate`, inclusive `is_numeric`, o truncamento, o
   `round` do PHP e a reserva de ids), o texto canônico (PL120), a geometria
   **por code point** e o SVG em texto byte a byte igual ao `plan_diagram_svg`.
   A mesma geometria serve à API (miniatura, exportação, validação do salvar)
   e ao navegador (editor, visualização, impressão, PNG): **um código só**,
   conferido contra o PHP (§8).
2. O editor em React desenha com as mesmas primitivas, mas por nó memorizado:
   mover redesenha só o que mudou (meta: ≤ 16 ms por movimento com 1000 nós e
   ≤ 33 ms com 2000, medido no fechamento). A camada de seleção é separada do
   desenho.
3. Acessível: barra e painel por teclado; conectar dois nós também pelo
   painel (origem e destino em listas), não só arrastando.
4. Impressão sem script inline: a rota `/planejamento/diagramas/:id/imprimir`
   (CSS de impressão com página A4 ou A3 paisagem, a impressão automática
   pelo JS do pacote, respeitando `?auto`); o botão Imprimir **do editor**
   imprime o desenho atual (salvo ou não) numa camada de impressão da própria
   página, como o PHP imprime o que está na tela.
5. Compatibilidade nos dois sentidos: o app lê qualquer JSON que o PHP gravou
   (validação idêntica) e grava só JSON v1 que o PHP leria igual (a validação
   do PHP sobre o texto do app devolve o mesmo texto — conferido no
   diferencial).
   _Nota de 23/12/2026 (decisão do dono: sem prazo de retorno ao PHP,
   `migracao-total.md` §2, item 1):_ a leitura pelo PHP só é exigida até a
   virada. O app pode continuar gravando o JSON v1, sem obrigação de mudar o
   formato.

**Por que não embutir o atual:** exigiria reescrever a impressão de qualquer
jeito (CSP), manter duas geometrias (a do JS, que diverge, e a do servidor),
corrigir o bug dos ids no JS e aceitar 80 ms por movimento em diagramas
grandes. O custo de reescrever a geometria cai porque ela é pura e tem o PHP
como gabarito.

**Plano B** (se a reescrita do editor passar do prazo da etapa): servir o
`diagram-editor.js` atual como arquivo estático do app, com três trocas — a
`normalize` do JS substituída pela do pacote (que já existe para a API), a
impressão trocada pela rota acima e o `oninput` inline removido — e o salvar
apontando para a API nova. O servidor continua normalizando (o PHP já
renormalizava), então o JSON gravado é o mesmo.

---

## 6. Divergências deliberadas

| #     | Divergência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Motivo                                                                                  | Teste que prova                                                                                                                                                                                                               |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XPL1  | Links das notificações gravados **relativos** (`index.php?m=planejamento&page=plans&action=view&id=N`), no formato `LinkFormatoAntigo` do núcleo; o PHP grava o endereço absoluto, que depende do cabeçalho `Host` do pedido (`M/pages/api.php:219,380,445`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | segurança (link fora do domínio)                                                        | integração: notificação gravada pelo Node e aberta no sino, traduzida                                                                                                                                                         |
| XPL2  | "Meus cartões pendentes" no Painel respeita a privacidade do quadro (PDP1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | segurança                                                                               | integração: cartão atribuído em quadro privado de outro, sem ser membro                                                                                                                                                       |
| XPL3  | Notificação de cartão atribuído e de comentário só a quem vê o quadro (PDP2); sem acesso, nada é gravado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | segurança/LGPD                                                                          | integração: atribuir a quem não é membro de quadro privado                                                                                                                                                                    |
| XPL4  | Falha ao gravar diagrama → 500 "Erro ao gravar o diagrama. Tente novamente." (novo), com o erro só no log do servidor (PDP4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | segurança                                                                               | integração `planejamento-fechamento.test.ts` (conferência final, §20): um gatilho de teste faz o INSERT da versão falhar — 500 com a mensagem própria, sem o texto do banco na resposta nem no log, só o código; nada gravado |
| XPL5  | Concorrência no salvar diagrama: o corpo leva `versaoBase`; se a versão gravada mudou e o conteúdo difere → 409 "O diagrama foi salvo em outra tela (versão N). O seu desenho não foi gravado." (novo); conteúdo igual → ok sem nova versão; chave única repetida → o mesmo 409, não 500 (PDP5). Na tela (web1-05), o 409 abre uma faixa com quem salvou e quando (do histórico) e três saídas: **Sobrescrever** (com confirmação; grava como versão seguinte, e a da outra tela fica no histórico, como no PHP), **Salvar como novo diagrama** (com `diagrams.create`) e **Baixar meu desenho (JSON)**                                                                                                                                                                                                                                                                                                  | perda de dado                                                                           | integração: duas gravações da mesma base; duas simultâneas                                                                                                                                                                    |
| XPL6  | Reordenar e mover (itens, cartões, colunas) numa transação com trava dos irmãos e numeração completa: os que não vieram na lista vão ao fim, na ordem atual (o PHP numera só os listados e deixa empates sob concorrência, `M/pages/api.php:268-273,403-405,507-509`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | integridade                                                                             | integração: lista incompleta e dois movimentos simultâneos                                                                                                                                                                    |
| XPL7  | Tetos explícitos onde o PHP derruba o pedido (modo estrito, erro 1406/1264 → 500): etiquetas unidas acima de 500 (quadro) ou 255 (cartão) → 422 "As etiquetas não cabem no limite de N caracteres (somadas, com as vírgulas)." (novo); texto acima de 65 535 bytes numa coluna TEXT → 422 'O campo "X" passa do tamanho máximo (64 KB).' (novo); ordem do modelo fora do INT → 422 (PDP3); na etapa API, também o custo acima do `DECIMAL(12,2)` → 422 'O campo "Quanto custa (R$)" passa do valor máximo (9.999.999.999,99).' (novo) e a ordem fora do INT, no formulário e ao duplicar → 422 "A ordem do modelo passa do valor máximo (2.147.483.647)." (novo)                                                                                                                                                                                                                                         | defeito do PHP corrigido                                                                | integração: 30 etiquetas de 40 caracteres; descrição de 70 KB                                                                                                                                                                 |
| XPL8  | P2: progresso dos contêineres limitado a 0–100 (o PHP grava, por exemplo, 228 num item vindo de importação com progresso fora da faixa)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | defeito do PHP corrigido (P2)                                                           | gabarito `progress_acima_de_100` com esta exceção                                                                                                                                                                             |
| XPL9  | Sincronização cartão → item não escreve em plano arquivado ou excluído (PDP7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | defeito do PHP corrigido                                                                | integração: mover para "Concluído" cartão ligado a plano arquivado                                                                                                                                                            |
| XPL10 | "Salvar como modelo" aplica os limites dos modelos (512 KB, 400 nós, 800 conexões) com as mensagens de `M/pages/templates.php` (PDP8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | defeito do PHP corrigido                                                                | integração: diagrama de 500 nós salvo como modelo                                                                                                                                                                             |
| XPL11 | Miniaturas da lista e dos modelos mostradas como imagem (`<img src="data:image/svg+xml,…">`), nunca inseridas no HTML; o SVG continua sendo o do gerador do servidor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | segurança (defesa em camadas)                                                           | e2e `planejamento-fechamento.spec.ts` (§20): a miniatura é `<img data:>`; texto de nó com `<script>` e `onerror` sai escapado no SVG e não roda                                                                               |
| XPL12 | Links relativos dos nós (`index.php…`, `?…`, `./…`) resolvidos contra a base antiga (`/index.php`) e, quando apontam para `index.php`, traduzidos pelo tradutor; `http(s)://`, `mailto:` e `/…` ficam como estão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | impossibilidade técnica (a SPA mudou de endereço)                                       | unidade da resolução; e2e clicando num nó                                                                                                                                                                                     |
| XPL13 | Impressão do diagrama sem script inline (rota da SPA com CSS de impressão; §5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | impossibilidade técnica (CSP)                                                           | e2e sem violação de CSP, com A4/A3 e `?auto=0`                                                                                                                                                                                |
| XPL14 | Nome do arquivo exportado: transliteração equivalente à do `iconv` para os caracteres latinos (sem acento; ß → ss, æ → ae, œ → oe, ø → o, ł → l, đ → d); outros símbolos somem (o `iconv` da glibc troca alguns, como € → EUR)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | impossibilidade técnica                                                                 | unidade conferida contra o PHP para os latinos                                                                                                                                                                                |
| XPL15 | Corpo da API dos itens e cartões tipado por contrato: campos com tipo errado (lista onde se espera texto) → 400, em vez do `(string)` do PHP sobre uma lista                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | segurança                                                                               | integração com `title[]=x`                                                                                                                                                                                                    |
| XPL16 | Recálculo em lote imprime só ids e números (o PHP imprime o título do plano, texto livre que pode ter nome de pessoa); na falha, só o código do erro ("Falhou, nada foi gravado: <código>"); a auditoria leva em `origem` o caminho do script novo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | LGPD                                                                                    | unidade da saída do script                                                                                                                                                                                                    |
| XPL17 | Excluir quadro exige `confirmar: true` no corpo, e a tela mostra antes o que será apagado (colunas, cartões, comentários, membros — `GET /quadros/:id/exclusao`) (D4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | segurança (exclusão física)                                                             | integração: sem a confirmação → 400 "Confirme a exclusão do quadro." (novo)                                                                                                                                                   |
| XPL18 | Ciclo na árvore de itens (um pai apontando para um descendente; só por edição direta no banco ou importação): o recálculo para no primeiro item repetido, em vez da recursão sem fim do PHP (PDP15)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | defeito do PHP corrigido                                                                | `planejamento-progresso.test.ts` ("XPL18"); o diferencial sorteado usa ids crescentes (sem ciclo) e dá o mesmo que o PHP                                                                                                      |
| XPL19 | "Salvar como modelo" corta o nome em 150 caracteres (o tamanho da coluna); sem nome, o título do diagrama (até 200) também é cortado — no PHP, título acima de 150 sem nome dá 500 (PDP16)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | defeito do PHP corrigido                                                                | integração (XPL10, nome longo)                                                                                                                                                                                                |
| XPL20 | Escrita sem o cabeçalho CSRF → 403 `{erro: 'csrf'}`, o do contexto autenticado de todos os módulos (a API do PHP respondia 419)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | uniformidade do núcleo                                                                  | integração ("escrita sem o cabeçalho CSRF")                                                                                                                                                                                   |
| XPL21 | O papel do plano servido pela API não traz a barra nem o `?pdf` que imprime ao abrir (PL68): a barra (imprimir, com/sem capa, voltar) é da tela da web, que abre o papel e oferece o PDF do servidor (`GET /planos/:id/pdf`), como nos Documentos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | impossibilidade técnica (CSP sem script inline)                                         | integração (papel com CSP de nonce; PDF)                                                                                                                                                                                      |
| XPL22 | A capa de um layout entra no papel do plano depois do sanitizador do núcleo (o mesmo dos Documentos); o PHP usa o `cover_html` do layout cru nesse caminho (PDP17)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | segurança (defesa em camadas)                                                           | integração `planejamento-fechamento.test.ts` (§20): capa com `<script>`, `onerror` e `javascript:` sai sanitizada; os scripts do papel são só os do motor, com nonce                                                          |
| XPL23 | Gantt e burndown contam dias do calendário; o PHP conta segundos ÷ 86 400 no fuso de São Paulo, que só difere numa janela que cruza uma troca de horário de verão (datas até fevereiro de 2019)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | impossibilidade técnica (o resultado do PHP nesse caso é uma fração de dia sem sentido) | diferencial da tela (cronograma e burndown iguais em datas atuais)                                                                                                                                                            |
| XPL24 | `GET /quadros/modelos` também devolve os planos não arquivados para o vínculo do formulário de quadro (o PHP lia na própria página, `M/pages/boards.php:156,191`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | tela da SPA (a página não consulta o banco)                                             | integração `planejamento-rotas.test.ts` ("o formulário de quadro recebe os planos não arquivados para vincular")                                                                                                              |
| XPL25 | `GET /diagramas/:id` também devolve os modelos de diagrama (com `templates.edit`), os planos (com `diagrams.edit`) e o mapa `links` da XPL12 (link relativo traduzido pelo tradutor; sem tela equivalente, o Início)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | tela da SPA                                                                             | integração `planejamento-rotas.test.ts` (XPL12/XPL25)                                                                                                                                                                         |
| XPL26 | "Salvar como modelo" e "Propriedades" não recarregam o editor: o modelo leva o desenho atual (salvo ou não, como o PHP); as Propriedades gravam antes o desenho com alterações (o PHP gravava e recarregava)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | tela da SPA (o desenho não se perde)                                                    | e2e `planejamento-fechamento.spec.ts` (§20): o modelo grava o desenho não salvo e o editor continua com ele; e2e `planejamento-revisao2.spec.ts` web2-03 (Propriedades depois de um conflito)                                 |
| XPL27 | Erro do servidor ao gravar um modelo aparece no próprio formulário, sem perder o que foi digitado (o PHP voltava ao formulário recarregado)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | tela da SPA                                                                             | e2e `planejamento-fechamento.spec.ts` (§20): o 422 `custo_grande` no formulário, com o nome, o item e o custo digitados                                                                                                       |
| XPL28 | As páginas do plano e do quadro usam o conteúdo com margem e rolagem da página do app; só o editor de diagramas ocupa a janela inteira (no PHP a página do plano não rola — PDP19)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | defeito do PHP corrigido                                                                | e2e `planejamento-fechamento.spec.ts` (§20): plano de 40 itens, o último alcançado com a roda do mouse                                                                                                                        |
| XPL29 | Alternativas de teclado onde o PHP só tinha o mouse: cartão do quadro com foco (setas mudam de coluna e de posição, anunciadas), abas do plano com setas, itens da paleta e o painel "Sem o mouse" do editor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | acessibilidade                                                                          | e2e `planejamento.spec.ts` (plano, quadro e diagrama pelo teclado) e `planejamento-revisao1.spec.ts` (web1-03, web1-04)                                                                                                       |
| XPL30 | Impressão do diagrama numa folha: a página impressa é uma coluna da altura da folha e o desenho ocupa o que sobra do título e dos dados (o PHP usa `height: calc(100vh - 40px)` na figura e o desenho vai para uma 2ª folha, PDP20)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | defeito do PHP corrigido                                                                | e2e `planejamento-revisao1.spec.ts` web1-06: PDF da rota em A4 e A3 e do Imprimir do editor com 1 página                                                                                                                      |
| XPL31 | Tetos dos diagramas grandes (o PHP derruba só o pedido; no Node um laço trava todo mundo): desenho acima de 256 KB ocupa uma vaga da pessoa (1) e do processo (2) → 429 "Outro diagrama grande seu ainda está sendo processado…" / 503 "O servidor está processando outros diagramas grandes agora…" (novos), com `Retry-After: 5`; a lista gera miniaturas faltantes só dentro de 250 ms por pedido e guarda na memória as que passariam do teto; miniatura cujo piso já passa do teto não é desenhada (fica nula, como o PHP quando passa do teto)                                                                                                                                                                                                                                                                                                                                                     | carga (seg1-02, carga1-01, carga1-02)                                                   | integração `planejamento-carga.test.ts`                                                                                                                                                                                       |
| XPL32 | Editor no celular (< 576 px): paleta e propriedades em gaveta aberta pelos botões "Formas" e "Propriedades" da barra (o PHP mantém as duas colunas e deixa 74 px de desenho a 390 px)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | acessibilidade/uso no celular (web1-02)                                                 | e2e web1-02: inserir forma e mudar a cor a 390 px                                                                                                                                                                             |
| XPL33 | Foco pelo teclado preservado: na árvore do plano, Cancelar/Salvar devolvem o foco ao "Editar" (ou "Adicionar") do item e mover/concluir ao mesmo controle, com `aria-disabled` durante a escrita; no quadro, setas seguidas mantêm o foco no cartão (respostas fora de ordem são ignoradas, os movimentos vão um de cada vez e, com um movimento a caminho, uma releitura velha do quadro não traz o cartão de volta). No PHP o foco vai para o `body` (PDP21)                                                                                                                                                                                                                                                                                                                                                                                                                                           | acessibilidade (web1-03, web1-04)                                                       | e2e web1-03 e web1-04                                                                                                                                                                                                         |
| XPL34 | Etiquetas digitadas no quadro ou no cartão acima de 2 000 caracteres → 400 "As etiquetas digitadas passam de 2.000 caracteres…" (novo); abaixo disso, a lista é a do PHP (as 30 primeiras distintas de até 40 caracteres), conferida em tempo linear (seg2-01; o PHP aceita qualquer tamanho e gasta tempo quadrático, PDP24)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | carga (processo único)                                                                  | pacote `packages/diagramas/test/revisao2.test.ts` (199 mil caracteres em menos de 150 ms, mesmo resultado do PHP); integração `planejamento-revisao2.test.ts` (400 na hora; o vizinho não espera)                             |
| XPL35 | Miniaturas dos modelos de diagrama ("Novo diagrama" e lista de modelos) guardadas na memória por conteúdo, com o piso e o teto de 256 KB das miniaturas dos diagramas (acima: o ícone no "Novo diagrama" e a contagem na lista) e só dentro de 250 ms por pedido (carga2-01; o PHP desenha todas, de qualquer tamanho, a cada abertura)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | carga (processo único)                                                                  | integração `planejamento-revisao2.test.ts` (carga2-01: modelos largos sem os 20 MB de SVG, abaixo de 2 s; miniatura nova depois de editar)                                                                                    |
| XPL36 | Todo salvar do desenho e todo "Salvar como modelo" ocupam a vaga da pessoa: o segundo simultâneo da mesma pessoa → 429 com `Retry-After`, com a mensagem do que segura a vaga — "Outro salvamento seu ainda está em andamento…" (novo, vc-carga-01) ou, se for um diagrama grande, a da XPL31 — e o editor espera o `Retry-After` e tenta de novo uma vez, com o desenho na tela; o "Salvar como modelo" decide o trabalho pesado pelos bytes de fato lidos, com ou sem `Content-Length` (carga2-03 da correção das correções), e conta antes de decodificar os nós e as conexões que a validação certamente mantém; corpo acima de 528 KB → 413 "O conteúdo do modelo é grande demais (máximo de 512 KB)."; o piso da miniatura conta também as linhas do texto (carga2-03)                                                                                                                             | carga (processo único)                                                                  | integração `planejamento-revisao2.test.ts` e `planejamento-revisao3.test.ts`; e2e `planejamento-revisao3.spec.ts`                                                                                                             |
| XPL37 | Defeitos do PHP corrigidos sem mudar regra: criar quadros ao mesmo tempo sem impasse (PDP23); criar cartão ou coluna sob a trava do quadro (sem impasse com mover/reordenar); o recálculo em lote trava as linhas dos planos (PDP26); a linha "Hoje" do Gantt desenhada dentro da trilha (PDP25); o atraso do cartão também em texto e o nome acessível com prioridade, atraso, etiquetas e checklist (PDP27); link de nó que vira `//host` vai ao Início; as setas, com filtro, contam só os cartões visíveis                                                                                                                                                                                                                                                                                                                                                                                           | defeito do PHP corrigido / acessibilidade                                               | integração `planejamento-revisao2.test.ts` (seg2-02, seg2-03, carga2-02, carga2-05); e2e `planejamento-revisao2.spec.ts` (web2-01, web2-04, web2-05)                                                                          |
| XPL38 | Responsável e membro que ficaram inativos (decisão do dono de 23/12/2026, "Deixa para o app novo", `migracao-total.md` §10, item 5): o responsável já gravado do plano (PL24), do item (PL48) e do cartão (PL93) continua aceito ao salvar mesmo inativo, e quem já é membro do quadro continua membro se continuar marcado (PL76; desmarcado, sai); as listas de escolha (PL8) trazem esses inativos marcados (`inativo: true`; a tela mostra "Nome (inativo)") — `GET /usuarios?plano=N` (o responsável e os dos itens do plano), a tela do quadro (os responsáveis dos cartões) e a configuração (os membros). Escolher um inativo **novo** continua anulado, e a lista sem vínculo continua só com os ativos, como no PHP. O PHP só lista ativos e anula o inativo ao salvar: editar o plano, o item, o cartão ou o quadro apagava o vínculo (o defeito do tipo da U7, que fica sem correção no PHP) | decisão do dono (defeito do PHP corrigido só no app)                                    | integração `planejamento-inativos.test.ts`; diferencial `planejamento-inativos.test.ts` (PHP × app: a única diferença é essa); e2e `planejamento-inativos.spec.ts`                                                            |

**XPL38 por registro (junção ao principal, revisão rev9-01 e rev9-04):** a
lista de escolha da API junta os inativos de todos os registros da tela (os
responsáveis de todos os cartões do quadro; o do plano e os de todos os itens),
mas cada formulário só oferece os ativos e o inativo gravado **nele**
(`opcoesDoRegistro`, em `apps/web/src/paginas/planejamento/comum.tsx`, como a
U7 da Manutenção): o formulário do plano não oferece o inativo de um item, um
item não oferece o de outro, e o cartão novo ou outro cartão não oferecem o de
um cartão — escolhê-lo seria escolher um inativo novo, que a API anula. O
filtro de responsável da tela do quadro lista os membros e marca o inativo
"(inativo)" (`membros[].inativo`); o PHP o lista sem marca.

**XPL39 — tema da marca (junção da etapa 4, 24/12/2026):** com a Aparência
no app, o módulo segue o tema claro, escuro ou automático da marca, inclusive
a camada de contraste. O burndown (PL84) desenha com as cores do tema
(`useCoresDoTema`, em `apps/web/src/tema.ts`, sobre o `coresDoTema` da AP23):
a linha real e os pontos na primária, a ideal, os eixos e os rótulos no
texto suave, a grade na borda, e ganha uma legenda; o PHP desenha com
`#0d6efd`, `#adb5bd`, `#6c757d` e `#f1f3f5` fixos. As cores de interface
fixas do `planejamento.css` passam aos tokens: o botão "Salvar" com
alterações por salvar é o aviso do tema com o texto escuro (o laranja fixo
com texto branco ficava em 2,6:1), o texto sobre a primária, o acento e as
cores de estado vai pela luminância do fundo, o link e o rótulo do cartão
puxam para o texto do tema, o "+ Cartão" do pé da coluna sai do `btn-light`
claro fixo para a segunda superfície do tema e a aba ativa das listas toma o
texto pela luminância da primária. Continuam fixas, por serem dados ou papel:
a cor escolhida pelo usuário (coluna do quadro, forma do diagrama), as cores
de categoria de ação e tarefa, a página e a grade do editor de diagramas e a
página impressa. Prova: `e2e/aparencia-juncao.spec.ts` (painel, listas,
plano com Gantt, quadro com burndown, editor limpo e com alteração, em
claro, escuro e automático, e as cores do burndown iguais às do tema antes e
depois de "Tema claro/escuro").

Texto com UTF-8 inválido dentro de um corpo JSON comum (itens, cartões,
formulários) chega ao módulo com o caractere trocado por U+FFFD (é o leitor
JSON do app); o PHP gravaria os bytes como vieram. A tela sempre manda UTF-8
válido.

Corrigido sem divergência de resultado (é como o PHP faz): o JSON do desenho
com UTF-8 inválido ou mais de 31 níveis é recusado com "JSON inválido." (o
`JSON.parse` do Node trocaria o UTF-8 inválido por U+FFFD e não tem limite de
profundidade — a API confere os dois antes).

---

## 7. Defeitos do PHP achados

Nenhum é urgente de segurança, LGPD ou perda de dado na produção a ponto de
pedir correção no PHP antes da virada: os dois de privacidade (PDP1, PDP2)
mostram o **título** de um cartão de quadro privado a quem foi escolhido como
responsável dele.

- **PDP1 — Painel mostra cartões de quadro privado.** `M/pages/dashboard.php:52-58`
  não aplica `plan_boards_visible`. Reprodução: A cria um quadro privado
  (só A membro) e um cartão com responsável B (a lista de responsáveis traz
  todos os usuários ativos, `M/pages/boards.php:425`); B abre o Painel e vê o
  título do cartão, o nome do quadro e a coluna; ao clicar, "Quadro não
  encontrado ou sem acesso.". Corrigido no app (XPL2).
- **PDP2 — Notificações de cartão para quem não vê o quadro.**
  `M/pages/api.php:378-381,443-446`: a notificação leva o título do cartão e o
  nome do quadro privado. Mesma reprodução do PDP1 (e um comentário no
  cartão). Corrigido no app (XPL3).
- **PDP3 — Pedido derrubado por tamanho.** `plan_labels_list`
  (`M/lib.php:156-167`) aceita 30 etiquetas de 40 caracteres: unidas, até
  1 229 caracteres; a coluna é `VARCHAR(255)` no cartão e `VARCHAR(500)` no
  quadro e o banco roda em modo estrito. Reproduzido no banco desta etapa:
  `UPDATE plan_board_cards SET labels = <1229 caracteres>` → erro 1406 "Data
  too long for column 'labels'" (no PHP, 500). O mesmo acontece com as colunas
  TEXT sem corte (descrição do plano, do item, do quadro e do cartão; "Como"
  do item) acima de 65 535 bytes, e com a ordem do modelo acima do INT (1264).
  Corrigido no app (XPL7).
- **PDP4 — Mensagem da exceção na resposta.** `M/pages/diagrams.php:239-241`
  devolve "Erro ao gravar: " + `getMessage()` (o texto do erro do banco).
  Corrigido no app (XPL4).
- **PDP5 — Duas gravações do mesmo diagrama.** Duas abas abertas: a última a
  salvar vence sem aviso (a outra perde o trabalho). Duas gravações ao mesmo
  tempo calculam a mesma versão e a segunda bate na chave única
  `uq_plan_diag_version` → 500 com a mensagem do PDP4. Corrigido no app
  (XPL5).
- **PDP6 — Tipo do diagrama ao escolher o modelo.** O mapa
  `M/pages/diagrams.php:423` usa os nomes "Fluxograma", "Mapa de processo",
  "SIPOC", "SWOT" e "Organograma", mas as sementes se chamam "Fluxograma
  básico", "Mapa de processo (raias)", "SIPOC", "Matriz SWOT" e "Organograma"
  (`sql/modules/planejamento.sql:262-282`): só SIPOC e Organograma trocam o
  tipo. Mantido como no PHP (o tipo continua escolhido à mão); registrado para
  o dono.
- **PDP7 — Plano arquivado ou excluído alterado pelo quadro.**
  `M/pages/api.php:110-127` marca o item concluído e recalcula o plano mesmo
  arquivado (somente leitura) ou excluído. Reprodução: cartão ligado a uma ação
  de plano arquivado, movido para "Concluído" por quem tem `plans.edit`.
  Corrigido no app (XPL9).
- **PDP8 — "Salvar como modelo" fura os limites dos modelos.**
  `M/pages/diagrams.php:361-406` aceita até 2 MB e 2000 nós, enquanto o
  formulário de modelos limita a 512 KB, 400 nós e 800 conexões
  (`M/pages/templates.php:25-28`). Corrigido no app (XPL10).
- **PDP9 — Coluna "concluída" e o plano.** Mover um cartão sincroniza a ação
  ligada (PL98), mas trocar a coluna de "concluída" ou excluí-la movendo os
  cartões (`M/pages/api.php:481-483,499`) só ajusta o `completed_at`. Mantido
  (D8).
- **PDP10 — Excluir plano.** A confirmação diz "e todos os seus itens", mas a
  exclusão é lógica; quadros e diagramas continuam ligados ao plano excluído e
  mostram o título com um link que dá 404 (`M/pages/boards.php:367`;
  `M/pages/diagrams.php:695`). Mantido (D9).
- **PDP11 — Contagem de quadros no Painel** limitada a 300 (usa a consulta
  da lista, `M/pages/dashboard.php:29-30`; `M/lib.php:808`). Mantido.
- **PDP12 — Editor JS** (só no JS; corrigido pela reescrita, §5): ids
  gerados sem reservar os declarados (reaponta arestas), quebra de texto que
  corta emoji (UTF-16) e normalização diferente da do servidor.
- **PDP13 — Tipo do item trocado livremente.** `M/pages/api.php:188` aceita
  trocar para "tarefa" um item que tem filhos (a regra "Tarefas não podem ter
  subitens" vale só ao adicionar). Mantido.
- **PDP14 — Versão pedida inexistente** no exportar e no imprimir usa a atual
  sem aviso e audita o número pedido (`M/pages/diagrams.php:865-870`).
  Mantido.

- **PDP15 — Ciclo na árvore trava o recálculo.** `plan_recalc_progress`
  (`M/lib.php:488-602`) desce pelos filhos sem guardar quem já visitou.
  Reprodução: `UPDATE plan_plan_items SET parent_id = <id de um filho> WHERE
id = <id do pai>` (só por edição direta no banco ou importação) e editar
  qualquer item do plano (ou rodar `scripts/planejamento-recalcular.php`): o
  PHP entra em recursão até estourar a memória (500 na tela, erro fatal no
  script). Achado no diferencial sorteado, que gerava ids repetidos. Não é
  alcançável pela tela. Corrigido no app (XPL18).
- **PDP16 — "Salvar como modelo" com título longo dá 500.**
  `M/pages/diagrams.php:363-369`: sem nome, o modelo recebe o título do
  diagrama (até 200 caracteres) numa coluna `VARCHAR(150)` em modo estrito.
  Reprodução: diagrama com título de 180 caracteres, "Salvar como modelo"
  com o nome vazio → erro 1406 → 500. Corrigido no app (XPL19).
- **PDP17 — Capa do layout sem o sanitizador no papel do plano.**
  `M/pages/plans.php:207-216` passa `$layout['cover_html']` como o HTML pronto
  da capa, e o `DocLayout::render` só sanitiza o `cover_html` quando o HTML
  vem vazio (`core/src/DocLayout.php:417-421`). O cadastro de layouts já
  sanitiza ao gravar (`core/controllers/admin_layouts.php:420`), então o risco
  fica nas linhas antigas ou gravadas fora da tela. Não é urgente (exige quem
  administra layouts ou acesso ao banco). Corrigido no app (XPL22).
- **PDP18 — Custo com separador de milhar.** `M/pages/api.php:198`
  (`str_replace(',', '.')` e `(float)`): "1.234,5" vira "1.234.5" e o
  `(float)` para no segundo ponto — grava 1,23. Mantido como no PHP (a tela
  manda o campo numérico, sem milhar); o diferencial de fluxos confere o
  mesmo valor nos dois lados.

- **PDP19 — Página do plano não rola (etapa Web).** A página do plano usa
  o layout `fluid` do portal (`M/pages/plans.php:612`), e o
  `.portal-content-fluid` (`assets/core/app.css:313`) tem altura da janela
  e `overflow: hidden`, sem rolagem própria na árvore: num plano com mais
  itens do que cabem na tela, os de baixo ficam inalcançáveis (nem a roda do
  mouse nem End mostram). **Reprodução:** no banco do ambiente de testes,
  acrescente 40 objetivos ao plano de exemplo e abra
  `?m=planejamento&page=plans&action=view&id=1` em 1280 × 800: o conteúdo
  mede 1 977 px numa caixa de 744 px, a página não rola (altura 800) e o
  último objetivo fica em y = 1 987. O quadro não sofre disso (cada coluna
  rola). Nada se perde (os itens continuam na Tabela 5W2H e no papel). No
  app, a página do plano rola normalmente (XPL28).

- **PDP20 — Impressão do diagrama em 2 folhas (revisão, rodada 1).**
  `M/pages/diagrams.php:835`: a figura tem `height: calc(100vh - 40px)` e o
  título com a linha de dados passa de 40 px, então o SVG (que não se
  divide) vai inteiro para a 2ª folha e a 1ª sai só com o cabeçalho.
  Reprodução: `page.pdf()` de
  `index.php?m=planejamento&page=diagrams&action=print&id=1&size=a4&auto=0`
  → MediaBox `['842x595','842x595']`; com `size=a3`,
  `['1191x842','1191x842']`. Corrigido no app (XPL30).
- **PDP21 — Foco perdido na árvore do plano (revisão, rodada 1).** Depois de
  mover um item pelo teclado ("Mover para baixo"), o foco vai para
  `BODY.portal-body`, porque o `renderPlan` de `assets/planejamento/plans.js`
  refaz a lista com `innerHTML`. Defeito de acessibilidade, não urgente.
  Corrigido no app (XPL33).
- **PDP22 — Quebra de texto quadrática no desenho (revisão, rodada 1).**
  `plan_diagram_wrap` (`M/lib/diagram.php`, perto da linha 366) refaz a
  largura de toda a linha a cada palavra. Reprodução (carga_deploy): uma lista
  com 900 nós largos (w=20000, texto `'a '`×1000, 1,8 MB) no PHP 8.4 com
  `php -S` e `max_execution_time` 30 s respondeu 500 depois de 37,6 s,
  "Maximum execution time of 30 seconds exceeded in
  modules/planejamento/lib/diagram.php on line 366"; com os 120 s da
  produção, cada lista seguraria um processo do FPM por dezenas de segundos
  (o vizinho foi atendido em 37 ms). Não foi conferido se o salvar do PHP
  aceita esse desenho. No app a quebra é linear, com as mesmas somas de
  ponto flutuante do PHP (o SVG continua byte a byte igual), mais os tetos
  da XPL31.

- **PDP23 — Impasse ao criar quadros ao mesmo tempo (revisão, rodada 2).**
  `M/pages/boards.php:79-109`: dentro da transação da criação, `$saveMembers`
  faz `DELETE FROM plan_board_members WHERE board_id = ?` com o id novo (sem
  linhas) e depois um `INSERT IGNORE` por membro. Em REPEATABLE READ, o DELETE
  vazio trava o intervalo do fim do índice, e duas criações ao mesmo tempo se
  bloqueiam nos INSERTs. Reprodução (seguranca): a mesma sequência de SQL em
  12 clientes `mysql` paralelos no MariaDB 10.11 → 3 sem erro e 9 × "ERROR
  1213 (40001) Deadlock found when trying to get lock" (no PHP, 500). Não há
  perda de dado (a transação é desfeita); repetir resolve. Corrigido no app
  (XPL37).
- **PDP24 — Etiquetas em tempo quadrático (revisão, rodada 2).**
  `plan_labels_list` (`M/lib.php:156-167`) confere a repetição com
  `in_array` a cada parte e só corta em 30 no fim. Reprodução (seguranca): a
  função extraída do próprio `lib.php`, no PHP 8.4, sobre 198 996 caracteres
  com 49 397 partes distintas → `partes=49397 saida=30 ms=5855`, num único
  processo (no FPM, prende um worker; `max_execution_time` 120). No app, a
  conta é linear e há teto de entrada (XPL34).
- **PDP25 — Linha "Hoje" do Gantt fora do lugar com rolagem (revisão,
  rodada 2).** `M/pages/plans.php:598` posiciona a linha no contêiner que rola
  com `calc(label + (100% − label) × hoje)`; o 100% é a largura visível, não a
  da trilha. Reprodução (web): plano de 01/01/2025 a 31/12/2027, hoje
  23/12/2026, 1 280 px → a linha em x=756 sob "jan/26" (dez/26 em 1181–1221);
  no celular, em qualquer plano que role. Corrigido no app (XPL37).
- **PDP26 — Recálculo em lote sem trava (revisão, rodada 2).**
  `scripts/planejamento-recalcular.php:47-74` lê os planos e os itens sem
  trava; duas execuções com `--aplicar` ao mesmo tempo gravam a mesma mudança
  e auditam duas vezes. Reprodução (carga_deploy, no script do app, que
  copiava o PHP): 400 planos → 800 linhas de `plan_progress_recalculated`. O
  progresso final fica certo. Corrigido no app (XPL37).
- **PDP27 — Atraso do cartão só pela cor (revisão, rodada 2).**
  `assets/planejamento/boards.js:133` marca o prazo vencido só com
  `text-danger` (WCAG 1.4.1). Corrigido no app (XPL37).
- **PDP28 — Modelo de plano com custo acima do DECIMAL(12,2) (revisão,
  rodada 2).** `M/pages/templates.php` aceita e grava um item com
  `"cost": 99999999999`; criar um plano desse modelo (`M/pages/plans.php:70-96`
  com `plan_instantiate_items`, `M/lib.php:605-642`) falha no INSERT em modo
  estrito → 500, nada gravado. Reprodução (fidelidade): `templates save` 302
  "Modelo criado."; `plans save` com o `template_id` → 500, 0 planos. No app,
  422 nas duas pontas (XPL7).

---

## 8. Testes

> **Etapa API (22/12/2026).** O que foi feito, arquivo por arquivo, está em
> §14.3; o que ficou para as telas e o editor, em §14.4.

Ambiente: banco `unificar_<etapa>_*` criado por `scripts/banco-local.php`,
dados fictícios de `scripts/ambiente-testes.php` (usuário
`teste.planejamento`), PHP vivo nas portas 8900–8949 e API nas 3900–3949.

### 8.1 Diferenciais contra o PHP

- **Contratos** (`apps/api/test/diferencial/planejamento-contratos.test.ts`,
  nesta etapa): rótulos, tipos de nó, tipos de diagrama, o diagrama em branco,
  os limites e as cores conferidos contra `M/lib.php` e `M/lib/diagram.php`
  carregados sem banco; as mensagens procuradas literalmente no PHP.
- **Progresso:** os 27 casos do gabarito (com as exceções) e um gerador
  aleatório de árvores (semente fixa, 2 000 planos: tipos, status,
  prioridades, profundidade até 6, pais em outro plano, ciclos) — `progresso.ts`
  × `plan_recalc_progress` com `$gravar = false` (plano e itens que mudam),
  rodado no 8.3 (`/usr/bin/php`) e no 8.4 (`/opt/php84/bin/php`).
- **Diagramas:** os 60 documentos bagunçados da medição + gerador aleatório
  (números como texto, `is_numeric` nas bordas, -0, emoji, U+2028, ids
  repetidos e reservados) → validação e texto canônico iguais byte a byte;
  `plan_diagram_svg` (miniatura, ajustado, com e sem links) igual byte a byte;
  quebra de texto e rotas iguais; o `round`/`number_format` do PHP nas bordas
  (1,005; 2,675; meios exatos) nos dois PHP. Ida e volta: o JSON do app
  validado pelo PHP devolve o mesmo texto.
- **Mesmo gesto, mesmas linhas:** com o mesmo banco, cada ação feita pelo PHP
  (POST com sessão e CSRF) e pela API nova a partir do mesmo estado,
  comparando as linhas de `plan_*`, `audit_log` (ação, entidade, detalhes) e
  `notifications` (menos o link absoluto, XPL1): criar plano com e sem modelo,
  itens (adicionar, editar com campos ausentes, concluir, mover, reordenar,
  excluir), quadros (criar com modelo, membros, arquivar, excluir), cartões
  (gravar, mover com WIP e sincronização, checklist, comentar), colunas,
  diagramas (criar, salvar com e sem mudança, restaurar, propriedades, salvar
  como modelo, exportar), modelos (validar, duplicar, alternar, excluir).
- **Consultas:** Painel, listas e filtros com o mesmo banco semeado e o
  relógio fixo (vencimentos, atrasos, ordem estável, cortes 15/20/6/300/120).
- **Papel:** HTML do papel do plano (com e sem capa) igual ao do PHP depois da
  normalização já usada nos Documentos.
- **Recálculo em lote:** prévia e `--aplicar` do script novo × o do PHP numa
  cópia do banco: os mesmos ids e números, a mesma auditoria.
- **Inativos já gravados (XPL38, na junção ao principal):** as listas de
  escolha e as gravações de plano, item, cartão e membros com a mesma entrada
  nos dois lados (`planejamento-inativos.test.ts`): a única diferença é o
  inativo já gravado, que o app mantém e o PHP anula.

### 8.2 Integração (API)

Permissões de cada rota com os 4 perfis e sem acesso; privacidade de quadro
e diagrama em todas as rotas; CSRF; os erros e mensagens de PL7, PL46, PL93,
PL105, PL125; as XPL de §6 (XPL38, os inativos já gravados, em
`planejamento-inativos.test.ts`); o 413 do desenho exatamente acima de 2 097 152
bytes; `updated_at` (PL55) depois de gravar o mesmo `updated_by`; LGPD: nenhum
título, nome ou texto de comentário nos logs.

### 8.3 E2E (Playwright, build de produção, `--workers=2`)

Casos PLAN-01 a PLAN-18 do roteiro reescritos para o app; árvore e Gantt;
quadro com arrastar pelo mouse e pelo teclado, filtros e `?cartao=`;
editor: inserir, conectar (arrastando e pelo painel), desfazer, salvar,
versões, restaurar, exportar SVG/PNG/JSON, imprimir sem violação de CSP;
celular (PLAN-18); `deviceScaleFactor` 1 nas capturas; os inativos já gravados
marcados "(inativo)" nos formulários, só no registro em que estão gravados (não
no cartão novo nem em outro item ou cartão), e no filtro de responsável da tela
do quadro (XPL38, `planejamento-inativos.spec.ts`).

---

## 9. Colunas lidas e gravadas

Levantadas do código PHP (o que o app novo precisa para fazer o mesmo). Na
publicação, os privilégios saem daqui e são conferidos pelo próprio MariaDB,
como nos Documentos (na especificação, as 10 tabelas entraram em
`deploy/vps/mariadb/webapp-privilegios.txt` com "-"; na revisão, rodada 1,
ganharam os GRANT por coluna conferidos pelo MariaDB — carga1-04, §17).

| Tabela                  | Lê                                                                 | Grava                                                                                                                                                                                                                                                                                                                    | Apaga                       |
| ----------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| `plan_templates`        | todas                                                              | INSERT kind, name, description, icon, data, is_builtin, active, sort_order, created_by; UPDATE name, description, icon, data, sort_order, active                                                                                                                                                                         | sim (não sistema)           |
| `plan_plans`            | todas                                                              | INSERT title, description, kind, sector, owner_id, start_date, end_date, status, template_id, created_by, updated_by; UPDATE os mesmos menos template_id/created_by + progress, deleted_at                                                                                                                               | não (lógica)                |
| `plan_plan_items`       | todas                                                              | INSERT plan_id, parent_id, kind, title, description, where_text, how_text, cost, responsible_name, indicator, priority, sort_order; UPDATE kind, title, description, where_text, how_text, cost, responsible_id, responsible_name, start_date, due_date, status, priority, progress, indicator, completed_at, sort_order | sim (subárvore por CASCADE) |
| `plan_boards`           | todas                                                              | INSERT name, description, kind, is_private, use_points, sprint_days, sprint_start, labels, plan_id, template_id, created_by; UPDATE os mesmos menos template_id/created_by + updated_at, archived_at                                                                                                                     | sim (físico, CASCADE)       |
| `plan_board_members`    | board_id, user_id, role                                            | INSERT board_id, user_id, role                                                                                                                                                                                                                                                                                           | sim                         |
| `plan_board_columns`    | todas                                                              | INSERT board_id, name, color, wip_limit, is_done, sort_order; UPDATE name, color, wip_limit, is_done, sort_order                                                                                                                                                                                                         | sim                         |
| `plan_board_cards`      | todas                                                              | INSERT board_id, column_id, title, description, assignee_id, priority, points, labels, color, due_date, checklist, plan_item_id, sort_order, created_by, completed_at; UPDATE os mesmos menos board_id/created_by                                                                                                        | sim                         |
| `plan_card_comments`    | id, card_id, user_id, body, created_at                             | INSERT card_id, user_id, body                                                                                                                                                                                                                                                                                            | não (CASCADE com o cartão)  |
| `plan_diagrams`         | todas                                                              | INSERT title, description, kind, data, thumbnail_svg, plan_id, template_id, is_public, current_version, created_by, updated_by; UPDATE title, description, kind, data, thumbnail_svg, plan_id, is_public, current_version, updated_by, deleted_at                                                                        | não (lógica)                |
| `plan_diagram_versions` | id, diagram_id, version, title, data, note, created_by, created_at | INSERT diagram_id, version, title, data, note, created_by                                                                                                                                                                                                                                                                | não                         |
| `users`                 | id, name, active                                                   | —                                                                                                                                                                                                                                                                                                                        | —                           |
| `notifications`         | —                                                                  | pelo `notificar()` do núcleo                                                                                                                                                                                                                                                                                             | —                           |
| `audit_log`             | —                                                                  | pelo `registrarAuditoria()` do núcleo                                                                                                                                                                                                                                                                                    | —                           |

O papel do plano lê o que o motor do núcleo já lê (layouts e marca).

---

## 10. Contratos Zod

Em `packages/shared/src/planejamento/`, exportados pelo `@unificar/shared`
como o namespace `Planejamento` (vários nomes — `StatusPlano`,
`ListaResposta` — colidiriam com os de Documentos e da Intranet):

- `comum.ts` — os enums e rótulos do PHP (tipos e status de item e plano,
  prioridades, tipos de quadro, modelo e diagrama), as cores dos selos, os
  pesos da prioridade, o próximo tipo, as colunas padrão, `LIMITES_PLANEJAMENTO`
  (todos os cortes e tetos citados nos PL), parâmetros de caminho e as respostas
  curtas.
- `mensagens.ts` — `MENSAGENS_PLANEJAMENTO`, cópia exata dos textos do PHP
  (os novos marcados "novo").
- `painel.ts` — resposta do Painel.
- `planos.ts` — lista e filtros, formulário, item (formato de
  `plan_item_to_array`), entradas dos itens, resposta das escritas, Gantt,
  detalhe do plano, modelos para uso, consulta do papel.
- `quadros.ts` — lista, formulário, colunas, cartões, checklist,
  comentários, burndown, detalhe, estado, exclusão (XPL17), entradas.
- `diagramas.ts` — o JSON v1 já normalizado (nó, aresta, tela), os tipos de
  nó com padrões, lista, criação, desenho (entrada com `versaoBase`, XPL5, e
  resposta), propriedades, versões, exportação, salvar como modelo.
- `modelos.ts` — conteúdo normalizado dos modelos de plano e quadro, lista,
  entrada, detalhe, os limites dos modelos e os ícones sugeridos.

Os dados do desenho chegam como `unknown` (a validação é a do PHP, no pacote
de diagramas, e nunca recusa: normaliza); o contrato tipa a saída.

---

## 11. Schema Drizzle

`packages/db/src/schema/planejamento.ts`: as 10 tabelas `plan_*`, escritas à
mão a partir do `information_schema` de um banco recém-criado
(`scripts/banco-local.php --recriar`) e conferidas por
`packages/db/test/schema-confere.test.ts` (colunas, tipos, nulidade, padrões,
auto incremento, índices — inclusive os `fk_*` que o MariaDB cria para as
chaves estrangeiras — e chaves estrangeiras com as regras de `ON DELETE`).
`TINYINT(1)` com `flagPhp`; datas e datas-horas como texto; `updated_at` sem o
`ON UPDATE` (é do banco, PL55). As regras que o porte usa: CASCADE de itens
(subárvore e plano), de colunas/cartões/membros/comentários (quadro e
cartão) e das versões (diagrama); SET NULL de responsável, criador, modelo,
plano ligado e item ligado; a chave única `(diagram_id, version)` (XPL5).

---

## 12. Dependências

Nenhuma nova nesta etapa. O pacote `packages/diagramas` (construção) é puro,
sem dependência.

> **Etapa API (22/12/2026).** Continua sem dependência nova: o pacote
> `@unificar/diagramas` (workspace) só tem como desenvolvimento o `vitest` e o
> `@types/node` nas versões que o resto do monorepo já usa; a API e a web o
> recebem como `workspace:*`. React, TanStack Query, Bootstrap e o motor do papel/PDF já
> estão no app.

---

## 13. Pendências e riscos

- **Ordem dos `round` no 8.3 e no 8.4:** a produção roda o 8.4
  ([`notas-da-versao.md`](../../docs/notas-da-versao.md), DP-46); o porte copia
  o `round` e o `number_format` do PHP e confere nos dois binários.
- **Desempenho do editor reescrito:** a meta de §5 é conferida no
  fechamento; se não for atingida com 2000 nós, o plano B continua valendo.
- **Gesto de arrastar pelo teclado** é novo (o PHP só tem o mouse): entra
  no e2e e no roteiro.
- **Roteiro:** os casos PLAN-01 a PLAN-18 serão reescritos para o app no
  fechamento ([`migracao-total.md`](migracao-total.md), §5). Feito na etapa
  Integrar (§16.3).
- **PDP6, PDP9, PDP10, PDP11, PDP13, PDP14** mantidos como no PHP; o dono
  decide se algum vira correção (cada um é uma troca pequena).
- **Etapa API (22/12/2026):** PDP18 também mantido; o que ficou para as
  próximas etapas está em §14.4.

---

## 14. Estado no servidor (etapa API)

A etapa API (22/12/2026) implementou todo o lado do servidor do
Planejamento: o módulo em `apps/api/src/modulos/planejamento/` (§3.6), o
pacote `packages/diagramas/`, as rotas de §3.2 (mais `GET
/planos/:id/edicao`, os dados do formulário de edição), o tradutor de §3.5 e
o script de §3.4, sobre os serviços do núcleo (`notificar()`, auditoria,
tradutor, motor do papel e do PDF). Nenhuma tela. Nenhuma rotina agendada.
Nenhum defeito do PHP achado é urgente de segurança, LGPD ou perda de dado
(PDP15 a PDP18, §7).

### 14.1 Requisitos

"Feito" = implementado no servidor e coberto pelos testes indicados; "dados
feitos; tela" = o servidor já entrega o que a tela mostra, e a aparência é da
etapa Telas; "tela" ou "editor" = só aparência ou interação, para as etapas
Telas e Editor. Testes (em `apps/api/test/`): **R** =
`integracao/planejamento-rotas.test.ts`; **F** =
`diferencial/planejamento-fluxos.test.ts` (PHP vivo × app no mesmo banco);
**G** = `diferencial/planejamento-progresso.test.ts`; **D** =
`diferencial/planejamento-diagramas.test.ts` e
`packages/diagramas/test/diagramas.test.ts`; **C** =
`diferencial/planejamento-contratos.test.ts` (etapa Especificar).

| PL    | No servidor                                                                                      | Onde                                                               | Testes                                                             |
| ----- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| PL1   | feito                                                                                            | catálogo gerado; `config.perm` de cada rota                        | R (matriz, perfis), verificar:permkeys                             |
| PL2   | feito                                                                                            | `modulo.ts` (`menuDoPlanejamento`)                                 | R (menu)                                                           |
| PL3   | feito no tradutor; a página 404 é da tela                                                        | `enderecosAntigos.ts`                                              | R (endereços antigos)                                              |
| PL4   | feito no tradutor                                                                                | `enderecosAntigos.ts`                                              | R (endereços antigos)                                              |
| PL5   | feito                                                                                            | `config.perm` (lista = qualquer uma)                               | R (matriz)                                                         |
| PL6   | feito (cabeçalho do app, XPL20)                                                                  | contexto autenticado                                               | R (CSRF)                                                           |
| PL7   | feito (§3.1)                                                                                     | `comum.ts` (`responderRecusa`) e cada rota                         | R                                                                  |
| PL8   | feito                                                                                            | `GET /usuarios` (`painel.ts`)                                      | R (matriz)                                                         |
| PL9   | feito                                                                                            | `GET /painel`                                                      | F (Painel)                                                         |
| PL10  | dados feitos; os cartões de número são da tela                                                   | `painel.ts`                                                        | F (números e o "(+N rascunho)")                                    |
| PL11  | dados feitos (`pode`); os botões são da tela                                                     | `painel.ts`                                                        | —                                                                  |
| PL12  | feito                                                                                            | `painel.ts`                                                        | F (Painel)                                                         |
| PL13  | feito (XPL2)                                                                                     | `painel.ts`                                                        | F (Painel), R (XPL2)                                               |
| PL14  | tela (etapa Telas)                                                                               | —                                                                  | —                                                                  |
| PL15  | feito                                                                                            | `painel.ts`                                                        | F (Painel)                                                         |
| PL16  | feito                                                                                            | `painel.ts`                                                        | F (Painel)                                                         |
| PL17  | feito                                                                                            | `painel.ts` (`quadrosVisiveis`)                                    | F (Painel)                                                         |
| PL18  | feito                                                                                            | `GET /planos`                                                      | R (matriz); sem diferencial próprio dos filtros (§14.4)            |
| PL19  | feito                                                                                            | `planos.ts`                                                        | R                                                                  |
| PL20  | tela (etapa Telas)                                                                               | —                                                                  | —                                                                  |
| PL21  | dados feitos (`GET /planos/modelos`, `GET /planos/:id/edicao`); tela                             | `planos.ts`                                                        | R (matriz)                                                         |
| PL22  | feito                                                                                            | `PlanoEntrada`, `lerPlano`                                         | F                                                                  |
| PL23  | feito                                                                                            | `GET /planos/modelos`                                              | R (matriz)                                                         |
| PL24  | feito                                                                                            | `lerPlano`                                                         | F, R                                                               |
| PL25  | feito                                                                                            | `PUT /planos/:id`                                                  | R                                                                  |
| PL26  | feito                                                                                            | `POST /planos`                                                     | F (linhas e auditoria)                                             |
| PL27  | feito                                                                                            | `instanciarItens`                                                  | F (a partir de modelo)                                             |
| PL28  | feito                                                                                            | `planos.ts`                                                        | R                                                                  |
| PL29  | feito (lógica, PDP10)                                                                            | `DELETE /planos/:id`                                               | R (matriz)                                                         |
| PL30  | feito (409 em arquivado)                                                                         | `POST /planos/:id/status`                                          | R                                                                  |
| PL31  | feito (404)                                                                                      | `acharPlano`                                                       | R                                                                  |
| PL32  | feito (D2)                                                                                       | `GET /planos/:id`                                                  | R (matriz, perfis)                                                 |
| PL33  | dados feitos; tela                                                                               | `GET /planos/:id`                                                  | F (leitura cruzada)                                                |
| PL34  | dados feitos; tela                                                                               | `GET /planos/:id`                                                  | —                                                                  |
| PL35  | dados feitos (`pode`); tela                                                                      | `GET /planos/:id`                                                  | R (arquivado: 409)                                                 |
| PL36  | tela (etapa Telas)                                                                               | —                                                                  | —                                                                  |
| PL37  | dados feitos (pré-ordem); tela                                                                   | `emPreOrdem`                                                       | F                                                                  |
| PL38  | tela; os campos são os de `ItemEntrada`                                                          | —                                                                  | —                                                                  |
| PL39  | tela (etapa Telas)                                                                               | —                                                                  | —                                                                  |
| PL40  | dados feitos (o próximo tipo sem `tipo`); tela                                                   | `POST /planos/:id/itens`                                           | F                                                                  |
| PL41  | textos feitos (`MENSAGENS_PLANEJAMENTO`); tela                                                   | `packages/shared`                                                  | C                                                                  |
| PL42  | dados feitos; tela                                                                               | `GET /planos/:id`                                                  | F (a mesma tabela no papel)                                        |
| PL43  | feito                                                                                            | `montarGantt`                                                      | F (cronograma da tela do PHP)                                      |
| PL44  | feito                                                                                            | `montarGantt`                                                      | F (cronograma da tela do PHP)                                      |
| PL45  | feito                                                                                            | `GET /planos/:id/itens`                                            | R                                                                  |
| PL46  | feito (409)                                                                                      | `planoEditavel`                                                    | R                                                                  |
| PL47  | feito                                                                                            | `POST /planos/:id/itens`                                           | F, R                                                               |
| PL48  | feito                                                                                            | `PUT /itens/:id`                                                   | F (linha a linha), R (XPL7, XPL15)                                 |
| PL49  | feito (XPL1)                                                                                     | `PUT /itens/:id`                                                   | F (aviso), R                                                       |
| PL50  | feito                                                                                            | `POST /itens/:id/concluir`                                         | F, R                                                               |
| PL51  | feito                                                                                            | `DELETE /itens/:id`                                                | R (matriz)                                                         |
| PL52  | feito (XPL6)                                                                                     | `POST /itens/:id/mover`                                            | R (matriz)                                                         |
| PL53  | feito (XPL6)                                                                                     | `POST /planos/:id/itens/reordenar`                                 | R (XPL6)                                                           |
| PL54  | feito                                                                                            | `respostaItens`                                                    | R                                                                  |
| PL55  | feito (do banco)                                                                                 | —                                                                  | R (PL55)                                                           |
| PL56  | feito                                                                                            | `progresso.ts`                                                     | G (gabarito e 2 000 planos no 8.3 e no 8.4)                        |
| PL57  | feito                                                                                            | `progresso.ts`                                                     | G (gabarito e 2 000 planos no 8.3 e no 8.4)                        |
| PL58  | feito                                                                                            | `progresso.ts`                                                     | G (gabarito e 2 000 planos no 8.3 e no 8.4)                        |
| PL59  | feito                                                                                            | `progresso.ts`                                                     | G (gabarito e 2 000 planos no 8.3 e no 8.4)                        |
| PL60  | feito (XPL8, XPL18)                                                                              | `progresso.ts`                                                     | G (gabarito e 2 000 planos no 8.3 e no 8.4)                        |
| PL61  | feito                                                                                            | `progresso.ts` (`recalcularPlano`)                                 | G (gabarito e 2 000 planos no 8.3 e no 8.4), F (recálculo)         |
| PL62  | feito                                                                                            | `progresso.ts`                                                     | G (27 casos e 3 exceções)                                          |
| PL63  | feito                                                                                            | `progresso.ts`                                                     | G (gabarito e 2 000 planos no 8.3 e no 8.4)                        |
| PL64  | feito                                                                                            | `GET /planos/:id/papel` · `/pdf`                                   | R (matriz, papel, PDF)                                             |
| PL65  | feito                                                                                            | `conteudoDoPlano`                                                  | F (o mesmo conteúdo do PHP), R                                     |
| PL66  | feito                                                                                            | `opcoesDoPapel`                                                    | R                                                                  |
| PL67  | feito (XPL22)                                                                                    | `opcoesDoPapel`, `capaPadrao`                                      | R (capa padrão)                                                    |
| PL68  | tela (XPL21)                                                                                     | —                                                                  | —                                                                  |
| PL69  | feito                                                                                            | `veQuadro`, `sqlQuadroVisivel`                                     | R (PL69)                                                           |
| PL70  | feito                                                                                            | `GET /quadros`                                                     | R, F (quadros recentes)                                            |
| PL71  | dados feitos (`GET /quadros/modelos`, `/configuracao`); tela                                     | `quadros.ts`                                                       | R (matriz)                                                         |
| PL72  | feito                                                                                            | `lerQuadro`                                                        | F                                                                  |
| PL73  | feito                                                                                            | `GET /quadros/modelos`                                             | R (matriz)                                                         |
| PL74  | feito                                                                                            | `lerQuadro`                                                        | F, R                                                               |
| PL75  | feito                                                                                            | `POST /quadros`                                                    | F (a partir de modelo)                                             |
| PL76  | feito                                                                                            | `gravarMembros`                                                    | F                                                                  |
| PL77  | feito                                                                                            | `POST /quadros`, `PUT /quadros/:id`                                | F                                                                  |
| PL78  | feito                                                                                            | `quadros.ts`                                                       | R (matriz)                                                         |
| PL79  | feito (D4, XPL17)                                                                                | `DELETE /quadros/:id`                                              | R (XPL17)                                                          |
| PL80  | feito (404)                                                                                      | `quadroDaApi`                                                      | R (PL69)                                                           |
| PL81  | feito                                                                                            | `GET /quadros/:id`                                                 | R (PL69)                                                           |
| PL82  | dados feitos; tela                                                                               | `GET /quadros/:id`                                                 | R                                                                  |
| PL83  | dados feitos; tela                                                                               | `GET /quadros/:id`                                                 | F (burndown)                                                       |
| PL84  | feito                                                                                            | `burndown`                                                         | F (burndown da tela do PHP)                                        |
| PL85  | dados feitos; tela                                                                               | `estadoDoQuadro`                                                   | F                                                                  |
| PL86  | dados feitos; tela                                                                               | `cartaoParaTela`                                                   | F                                                                  |
| PL87  | tela (etapa Telas)                                                                               | —                                                                  | —                                                                  |
| PL88  | tela (a rota é a de PL99)                                                                        | —                                                                  | —                                                                  |
| PL89  | tela (etapa Telas)                                                                               | —                                                                  | —                                                                  |
| PL90  | dados feitos (`GET /cartoes/:id`); tela                                                          | `quadros.ts`                                                       | R                                                                  |
| PL91  | feito                                                                                            | `GET /quadros/:id` (`itensVinculaveis`)                            | R (matriz)                                                         |
| PL92  | feito                                                                                            | `GET /cartoes/:id`                                                 | R (PL69)                                                           |
| PL93  | feito (XPL7)                                                                                     | `quadros.ts`                                                       | F, R (XPL7)                                                        |
| PL94  | feito                                                                                            | `PUT /cartoes/:id`                                                 | R                                                                  |
| PL95  | feito                                                                                            | `POST /quadros/:id/cartoes`                                        | F, R                                                               |
| PL96  | feito (XPL1, XPL3)                                                                               | `avisarSeVe`                                                       | R (XPL3)                                                           |
| PL97  | feito                                                                                            | `GET /quadros/:id/estado`                                          | R                                                                  |
| PL98  | feito (XPL9)                                                                                     | `sincronizarItem`                                                  | R (XPL9)                                                           |
| PL99  | feito (XPL6)                                                                                     | `POST /cartoes/:id/mover`                                          | F, R                                                               |
| PL100 | feito                                                                                            | `DELETE /cartoes/:id`                                              | R (matriz)                                                         |
| PL101 | feito                                                                                            | `POST /cartoes/:id/checklist/:indice`                              | R (matriz)                                                         |
| PL102 | feito (XPL3)                                                                                     | `POST /cartoes/:id/comentarios`                                    | F, R (XPL3)                                                        |
| PL103 | feito                                                                                            | `POST /quadros/:id/colunas`                                        | R (matriz)                                                         |
| PL104 | feito (PDP9 mantido)                                                                             | `PUT /colunas/:id`                                                 | R (matriz)                                                         |
| PL105 | feito                                                                                            | `DELETE /colunas/:id`                                              | R (matriz)                                                         |
| PL106 | feito (XPL6)                                                                                     | `POST /quadros/:id/colunas/reordenar`                              | R (matriz)                                                         |
| PL107 | tela (etapa Telas)                                                                               | —                                                                  | —                                                                  |
| PL108 | feito                                                                                            | `diagramaVisivel`                                                  | R (PL108)                                                          |
| PL109 | feito                                                                                            | `GET /diagramas`                                                   | R                                                                  |
| PL110 | feito (na hora, até 40)                                                                          | `GET /diagramas`                                                   | D, F (miniatura byte a byte)                                       |
| PL111 | feito (PDP6 mantido)                                                                             | `GET /diagramas/modelos`                                           | R (matriz)                                                         |
| PL112 | feito                                                                                            | `POST /diagramas`                                                  | F (em branco e a partir de modelo)                                 |
| PL113 | feito                                                                                            | `packages/diagramas` (`json.ts`, `validar.ts`, `serializar.ts`)    | D                                                                  |
| PL114 | feito                                                                                            | `packages/diagramas` (`json.ts`, `validar.ts`, `serializar.ts`)    | D                                                                  |
| PL115 | feito                                                                                            | `packages/diagramas` (`json.ts`, `validar.ts`, `serializar.ts`)    | D                                                                  |
| PL116 | feito                                                                                            | `packages/diagramas` (`json.ts`, `validar.ts`, `serializar.ts`)    | D                                                                  |
| PL117 | feito                                                                                            | `packages/diagramas` (`json.ts`, `validar.ts`, `serializar.ts`)    | D                                                                  |
| PL118 | feito                                                                                            | `packages/diagramas` (`json.ts`, `validar.ts`, `serializar.ts`)    | D                                                                  |
| PL119 | feito                                                                                            | `packages/diagramas` (`json.ts`, `validar.ts`, `serializar.ts`)    | D                                                                  |
| PL120 | feito                                                                                            | `packages/diagramas` (`json.ts`, `validar.ts`, `serializar.ts`)    | D                                                                  |
| PL121 | feito                                                                                            | `packages/diagramas` (`geometria.ts`, `svg.ts`)                    | D, F                                                               |
| PL122 | feito                                                                                            | `packages/diagramas` (`geometria.ts`, `svg.ts`)                    | D, F                                                               |
| PL123 | feito                                                                                            | `packages/diagramas` (`geometria.ts`, `svg.ts`)                    | D, F                                                               |
| PL124 | feito                                                                                            | `packages/diagramas` (`geometria.ts`, `svg.ts`)                    | D, F                                                               |
| PL125 | feito (XPL4, XPL5)                                                                               | `PUT /diagramas/:id/desenho`                                       | F, R (413, JSON, XPL5); XPL4 sem teste automático (falha do banco) |
| PL126 | feito                                                                                            | `POST /diagramas/:id/restaurar`                                    | R                                                                  |
| PL127 | feito                                                                                            | `PUT /diagramas/:id/propriedades`                                  | F, R                                                               |
| PL128 | feito (lógica)                                                                                   | `DELETE /diagramas/:id`                                            | R (matriz)                                                         |
| PL129 | feito (XPL10, XPL19)                                                                             | `POST /diagramas/:id/modelo`                                       | R (XPL10, XPL19)                                                   |
| PL130 | feito                                                                                            | `GET /diagramas/:id/versoes[/:versao]`                             | F, R                                                               |
| PL131 | dados feitos (`GET /diagramas/:id`); tela                                                        | `diagramas.ts`                                                     | R                                                                  |
| PL132 | feito (XPL14, PDP14 mantido)                                                                     | `GET /diagramas/:id/exportar`                                      | F (SVG e JSON byte a byte, mesmo nome), R                          |
| PL133 | tela (XPL13)                                                                                     | —                                                                  | —                                                                  |
| PL134 | tela (o PNG sai do SVG no navegador)                                                             | —                                                                  | —                                                                  |
| PL135 | editor (etapa Editor); o servidor já recebe e devolve o JSON v1                                  | —                                                                  | —                                                                  |
| PL136 | editor (etapa Editor); o servidor já recebe e devolve o JSON v1                                  | —                                                                  | —                                                                  |
| PL137 | editor (etapa Editor); o servidor já recebe e devolve o JSON v1                                  | —                                                                  | —                                                                  |
| PL138 | editor (etapa Editor); o servidor já recebe e devolve o JSON v1                                  | —                                                                  | —                                                                  |
| PL139 | editor (etapa Editor); o servidor já recebe e devolve o JSON v1                                  | —                                                                  | —                                                                  |
| PL140 | editor (etapa Editor); o servidor já recebe e devolve o JSON v1                                  | —                                                                  | —                                                                  |
| PL141 | editor; o nome igual ao do servidor está em `packages/diagramas` (`nomes.ts`)                    | —                                                                  | D                                                                  |
| PL142 | feito                                                                                            | `GET /modelos`                                                     | R                                                                  |
| PL143 | feito                                                                                            | `resumoDoModelo`                                                   | R                                                                  |
| PL144 | dados feitos (`GET /modelos/:id`); tela                                                          | `modelos.ts`                                                       | R (matriz)                                                         |
| PL145 | feito (XPL7)                                                                                     | `modelos.ts`                                                       | R, D (`validarModelo`)                                             |
| PL146 | feito                                                                                            | `POST /modelos`, `PUT /modelos/:id`                                | F, R                                                               |
| PL147 | feito                                                                                            | `packages/diagramas` (`modelos.ts`)                                | F (o mesmo JSON normalizado), D                                    |
| PL148 | feito                                                                                            | `POST /modelos/:id/duplicar`                                       | R                                                                  |
| PL149 | feito                                                                                            | `POST /modelos/:id/alternar`                                       | R                                                                  |
| PL150 | feito                                                                                            | `DELETE /modelos/:id`                                              | R                                                                  |
| PL151 | feito (409)                                                                                      | `modelos.ts`                                                       | R                                                                  |
| PL152 | feito                                                                                            | `auditar()` de cada rota                                           | F (as mesmas linhas), R                                            |
| PL153 | servidor feito (hoje em São Paulo, data de formulário como o PHP, XPL23); o dd/mm/aaaa é da tela | `comum.ts`, `nucleo/datas.ts`                                      | F                                                                  |
| PL154 | feito                                                                                            | `enderecosAntigos.ts`                                              | R                                                                  |
| PL155 | feito (XPL16)                                                                                    | `planejamentoRecalcular.ts`, `scripts/planejamento-recalcular.mjs` | R, F (o script do PHP e o do app)                                  |

### 14.2 Decisões desta etapa

- **Os quatro padrões a confirmar pelo dono** (D1 a D4, §4) ficaram como o
  PHP, cada um trocável num lugar só (a nota de §4 diz onde).
- **Colunas qualificadas nas subconsultas.** O Drizzle escreve a coluna sem
  a tabela num `select` de uma tabela só (`` `id` ``); dentro de uma
  subconsulta correlacionada (contagem de cartões, de membros, de ações) isso
  apontava para a tabela de dentro. O módulo usa `col()` (`comum.ts`), que
  escreve `` `tabela`.`coluna` ``; os testes do Painel e das listas pegaram o
  erro.
- **Formulário de edição do plano** tem rota própria (`GET
/planos/:id/edicao`, `plans.edit`), como a de configuração do quadro: a
  página do plano (`plans.view`) não entrega o que só quem edita vê.
- **Papel do plano**: o HTML do conteúdo reproduz o do PHP com os mesmos
  espaços (o diferencial compara o trecho byte a byte); capa padrão quando o
  layout não tem capa; PDF pelo motor do PDF, com a auditoria e os tetos do
  papel dos Documentos.
- **Desenho do diagrama**: corpo lido cru (até 2 097 152 bytes, 413 com a
  mensagem do PHP acima disso), JSON conferido como o `json_decode` do PHP
  (UTF-8 válido, 31 níveis) antes de qualquer `JSON.parse`; a gravação trava
  o diagrama (`SELECT … FOR UPDATE`) e a chave única repetida vira o 409 de
  XPL5.
- **Recálculo em lote**: `node apps/api/scripts/planejamento-recalcular.mjs`
  (prévia) ou `… --aplicar` (numa transação, auditoria `plan_progress_recalculated`
  sem usuário e com IP vazio, como o PHP pela linha de comando); códigos 0, 1
  e 2 como os do PHP; lê o `.env` do webapp e usa o `dist/` quando o código
  TypeScript não está à mão (produção).
- **Redis nos testes**: `PREFIXO_REDIS_TESTE` troca o prefixo das chaves dos
  testes (padrão `teste-webapp`), para rodar ao lado de outras frentes na
  mesma máquina.

### 14.3 Testes desta etapa

| Arquivo                                           | Casos | O que cobre                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------- | ----: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/integracao/planejamento-rotas.test.ts`      |    26 | as 62 rotas lidas da tabela de §3.2 × sem acesso (403), só a chave da rota e os perfis gestor, colaborador, leitor e administrador; menu (PL2); CSRF; planos e itens (aviso com o link antigo traduzido pelo tradutor, custo acima da coluna, auditoria, recálculo); plano arquivado (409) e papel com CSP de nonce e capa; PDF; XPL6, XPL7 (TEXT acima de 64 KB, etiquetas), XPL9, XPL15; quadros privados (404 em todas as rotas), XPL2, XPL3, PL55, XPL17; diagramas privados (403), 413 exato, JSON/UTF-8/profundidade, XPL5, versões, restaurar, exportar, auditoria, XPL10, XPL19; modelos; tradutor (cada endereço antigo e nunca para fora do app); recálculo (no processo e pelo script, códigos 0 e 2); nenhum título, nome, e-mail ou comentário nos logs |
| `test/diferencial/planejamento-fluxos.test.ts`    |    10 | PHP vivo (127.0.0.1:8902) × app no mesmo banco: plano e itens (linhas, auditoria, aviso), leitura cruzada (tela e papel do PHP abrindo o plano do app), cronograma, burndown e Painel lidos do HTML da tela do PHP contra os números da API, quadro/cartão/comentário, diagrama (texto canônico, miniatura e versões; SVG e JSON exportados byte a byte, nos dois sentidos), criar a partir de modelo de sistema (plano, quadro, diagrama), modelo, recálculo (o script do PHP e o do app no mesmo estado)                                                                                                                                                                                                                                                           |
| `test/diferencial/planejamento-progresso.test.ts` |    31 | os 27 casos do gabarito com as exceções e a XPL8; 2 000 planos sorteados no 8.3 e no 8.4; XPL18                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `test/diferencial/planejamento-diagramas.test.ts` |    11 | validação, texto canônico, JSON com 4 espaços e SVG (5 opções) byte a byte contra `M/lib/diagram.php`, ida e volta, quebra de linhas, números nas bordas, nomes de arquivo (XPL14), modelos, perfis 8.3 × 8.4                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `packages/diagramas/test/diagramas.test.ts`       |     7 | unidade do pacote: diagrama em branco, normalização, profundidade, SVG escapado e sem links na miniatura, `round` do 8.3 e do 8.4, número brasileiro, nome de arquivo, modelos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

Os diferenciais rodam com o PHP local (8.3) e com o da produção (8.4) onde
o resultado depende da versão (progresso, números do SVG).

> **Revisão, rodada 2 (fid2-04).** `phpsDoTeste()` (`test/apoio/planejamento.ts`)
> descobre a versão de cada binário (o `PHP_BIN`, o `PHP84_BIN` ou
> `/opt/php84/bin/php` e o `php` do PATH) e monta o perfil por ela, sem repetir
> versão: com a convenção do projeto `PHP_BIN=/opt/php84/bin/php`, o 8.4 não é
> mais comparado ao perfil 8.3. Os diferenciais vivos (`ServidorPhp` e os
> scripts) usam o `PHP_BIN`; a rodada final passa os diferenciais do
> Planejamento uma segunda vez com `PHP_BIN=/opt/php84/bin/php` (§18.4).

### 14.4 O que fica para as próximas etapas

- **Telas** (PL14, PL20, PL36, PL38, PL39, PL68, PL87–PL89, PL107, PL133,
  PL134 e a aparência dos "dados feitos") e os e2e de §8.3.
- **Editor** (PL135–PL141), sobre o JSON v1 que o servidor já lê e grava.
- **Diferencial das listas e filtros** (PL18, PL70, PL109, PL142) contra a
  tela do PHP, como o do Painel: fica para a etapa Integrar (feito: §16.4).
- **XPL4** sem teste automático (exige derrubar o banco no meio da
  gravação); o código só registra o código do erro.
- **Publicar**: os privilégios das 10 tabelas `plan_*` (§9) no
  `webapp-privilegios.txt` e o script de recálculo no VPS.

---

## 15. Estado na web (etapa Web)

A etapa Web (23/12/2026) fez todas as telas do Planejamento em
`apps/web/src/paginas/planejamento/` (rotas de §3.3, no menu do módulo pelas
permissões de PL2), sobre a API da §14, com a aparência do PHP (o
`assets/planejamento/style.css` e o `diagram-editor.css` copiados para
`apps/web/src/estilos/planejamento.css`, com os acréscimos marcados) e o
fluxo do PHP. Comparação lado a lado com o PHP vivo no mesmo banco semeado
pelo `scripts/ambiente-testes.php` (1280 × 800 e 390 × 844,
`deviceScaleFactor` 1): Painel, listas, página do plano, formulários, quadro,
diagrama (ver, editor, versões, novo) e modelos ficam iguais; as diferenças
que sobram estão em §15.3. Em todas as telas: carregando, erro e vazio;
celular de 390 px sem rolagem de lado; teclado e leitor de tela; nenhum erro
de console nem recusa de CSP; o service worker não guarda `/api` nem
downloads (regra do app, inalterada).

### 15.1 Requisitos na web

"Feito na web" = a tela faz o que o requisito pede e o e2e indicado passa
pelo gesto da pessoa. E2E: `apps/web/e2e/planejamento.spec.ts` — **P**
(plano), **I** (5W2H, papel e PDF, o leitor imprimindo), **Q** (quadro),
**K** (colunas com WIP, checklist, vínculo com a ação e o painel), **D**
(diagrama), **M** (modelos), **A** (permissões), **C** (celular). Os
requisitos só de servidor (F, G, L, M, O, P, U e V de §2) já estavam feitos
na §14 e as telas apenas os usam.

| PL          | Na web       | Onde (em `paginas/planejamento/`)                                                                                           | E2E     |
| ----------- | ------------ | --------------------------------------------------------------------------------------------------------------------------- | ------- |
| PL1–PL8     | feito na web | `comum.tsx` (`AreaDoPlanejamento`: 404 do módulo desativado, 403 com a mensagem do PHP, `pode`), `menus.ts`, `main.tsx`     | A, C    |
| PL9–PL17    | feito na web | `Painel.tsx` (números, minhas ações e cartões, vencimentos, planos em andamento, quadros recentes)                          | P, K, C |
| PL18–PL20   | feito na web | `ListaPlanos.tsx` (filtros na URL, tabela, imprimir em nova aba, excluir)                                                   | P, A, C |
| PL21–PL31   | feito na web | `FormularioPlano.tsx` (modelo, `modeloAplicado`), `PaginaPlano.tsx` (status, arquivar, excluir)                             | P, I    |
| PL32–PL44   | feito na web | `PaginaPlano.tsx` (resumo, abas Árvore/Tabela 5W2H/Gantt com setas), `ArvoreDoPlano.tsx`                                    | P, I    |
| PL45–PL63   | feito na web | `ArvoreDoPlano.tsx` (adicionar, editar 5W2H, concluir, mover, excluir; o progresso vem da API)                              | P, I    |
| PL64–PL68   | feito na web | `PapelPlano.tsx` (papel com e sem capa, imprimir, baixar PDF; `?imprimir=1`)                                                | I       |
| PL69–PL70   | feito na web | `ListaQuadros.tsx` (abas, privacidade da API), `ExclusaoQuadro.tsx`                                                         | Q, C    |
| PL71–PL80   | feito na web | `FormularioQuadro.tsx` (modelo, planos para vincular, membros, sprint, privado)                                             | Q, K    |
| PL81–PL102  | feito na web | `TelaQuadro.tsx` (filtros, burndown, arrastar, teclado, `?cartao=`), `JanelasDoQuadro.tsx` (cartão, checklist, comentários) | Q, K    |
| PL103–PL107 | feito na web | `JanelasDoQuadro.tsx` (`JanelaColuna`: nome, cor, WIP, concluída, reordenar, excluir movendo os cartões)                    | K       |
| PL108–PL112 | feito na web | `ListaDiagramas.tsx`, `NovoDiagrama.tsx` (modelos, tipo sugerido, plano, público)                                           | D, A, C |
| PL113–PL124 | feito na web | `desenho.tsx` (o SVG do pacote `@unificar/diagramas`, a mesma árvore do servidor)                                           | D       |
| PL125–PL130 | feito na web | `EditorDiagrama.tsx` (salvar com `versaoBase`, propriedades), `VersoesDiagrama.tsx` (restaurar)                             | D       |
| PL131–PL134 | feito na web | `VerDiagrama.tsx` (SVG/JSON do servidor, PNG no navegador), `ImprimirDiagrama.tsx` (A4/A3, sem script inline)               | D       |
| PL135–PL141 | feito na web | `EditorDiagrama.tsx`, `editor/Tela.tsx`, `editor/operacoes.ts` (§15.2)                                                      | D, C    |
| PL142–PL151 | feito na web | `ListaModelos.tsx`, `FormularioModelo.tsx` (árvore do plano, colunas do quadro, JSON do diagrama)                           | M       |
| PL152–PL155 | feito (§14)  | auditoria, datas, tradutor e recálculo no servidor; a web só mostra                                                         | —       |

O papel e o PDF também têm testes de integração (§14.3), e as colunas
também (`planejamento-rotas.test.ts`).

### 15.2 Editor de diagramas (D3)

Reescrito em React, como decidido em §5, com o JSON v1 compatível nos dois
sentidos: o editor só lê e grava o que a validação do pacote aceita, e o
desenho (formas, textos, arestas, marcadores) sai de **uma árvore só**
(`packages/diagramas/src/elementos.ts`), que o servidor serializa em SVG e o
navegador desenha como elementos React — o SVG do servidor continuou igual
byte a byte (corpus de 600 SVGs com o mesmo hash antes e depois, e o
diferencial de §14.3 contra o PHP). Barra, paleta (clique insere no centro;
arrastar solta no ponto), área de desenho (mover, redimensionar, conectar
pelas portas, reconectar pontas, seleção por faixa, Espaço + arrastar e
botão do meio para mover a tela, roda para o zoom, duplo clique para o
texto), painel de propriedades (forma, conector, diagrama), atalhos de
PL138, desfazer até 100 passos, "● " no título com alterações e aviso ao
sair (navegação do app, fechar a aba e o Sair do menu). Acessibilidade além
do PHP: os itens da paleta são botões (Enter insere), e o painel tem "Sem o
mouse" — escolher qualquer elemento e conectar dois nós por listas.
Impressão do editor: imprime o desenho atual (salvo ou não) numa camada da
própria página com página nomeada A4 paisagem, sem a janela com
`document.write` e script inline do PHP (bloqueada pela CSP do app).

### 15.3 Decisões e diferenças desta etapa

- **D1 a D4** seguem como **padrão a confirmar pelo dono** (§4), e a tela
  não muda nada: D2 — a lista de planos mostra todos a quem tem
  `plans.view`; D4 — "Excluir quadro" abre a confirmação com o que será
  apagado (colunas, cartões, comentários, membros) antes de "Excluir
  definitivamente".
- **XPL24 (novo).** `GET /quadros/modelos` também devolve os planos para o
  vínculo do formulário de quadro (o PHP lia na própria página).
- **XPL25 (novo).** `GET /diagramas/:id` também devolve os modelos de
  diagrama (para "Salvar como modelo", com `templates.edit`), os planos (para
  as Propriedades, com `diagrams.edit`) e o mapa `links` da XPL12: link
  relativo de nó (`index.php?…`, `?…`, `./…`) traduzido para o endereço do
  app pelo tradutor do núcleo; sem tela equivalente, o link leva ao Início
  (testes em `planejamento-rotas.test.ts`).
- **XPL26 (novo).** "Salvar como modelo" e "Propriedades" não recarregam o
  editor: o modelo leva o desenho atual (salvo ou não, como no PHP); as
  Propriedades gravam antes o desenho com alterações (o PHP só gravava antes
  das Propriedades e recarregava).
- **XPL27 (novo).** Erro do servidor ao gravar um modelo aparece no próprio
  formulário, sem perder o que foi digitado (o PHP voltava ao formulário
  recarregado).
- **XPL28 (novo).** As páginas do plano e do quadro usam o conteúdo com
  margem e rolagem da página do app; só o editor de diagramas ocupa a
  janela inteira (o `portal-content-fluid` do PHP, sem margem e sem
  rolagem — PDP19).
- **XPL29 (novo).** Alternativas de teclado onde o PHP só tinha o mouse:
  cartão do quadro com foco (setas mudam de coluna e de posição, anunciadas
  para o leitor de tela), abas do plano com setas, itens da paleta e o painel
  "Sem o mouse" do editor.
- **Celular.** Abaixo de 576 px a paleta e o painel do editor saem da
  lateral e abrem como gaveta sobre o desenho, pelos botões "Formas" e
  "Propriedades" da barra (XPL32; até a revisão, rodada 1, eles sumiam e não
  havia como inserir uma forma no celular — web1-02); as colunas do quadro ficam com
  260 px e o rótulo do Gantt com 140 px; as tabelas rolam dentro do cartão
  (o rótulo escondido "Operações" deixou de alargar a página).

### 15.4 Testes desta etapa

| Arquivo                                      | Casos | O que cobre                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------- | ----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/web/e2e/planejamento.spec.ts`          |     8 | plano (P), 5W2H, papel com e sem capa, imprimir e PDF, o leitor com `?imprimir=1` (I), quadro (Q), colunas com WIP, checklist, vínculo com a ação e "Minhas ações e cartões pendentes" com a privacidade do quadro (K), diagrama (D, com copiar/colar nó), modelos (M, com o JSON colado pela área de transferência), permissões com Gestor, Colaborador, Leitor e sem o módulo (A), celular (C) |
| `test/integracao/planejamento-rotas.test.ts` |    +2 | XPL12/XPL25 (links traduzidos, modelos e planos por permissão) e XPL24 (planos não arquivados no formulário do quadro)                                                                                                                                                                                                                                                                           |

As contas do e2e (`e2e_pla_gestor`, `e2e_pla_colab`, `e2e_pla_colab2`,
`e2e_pla_leitor`) seguem os presets do `module.php` e são criadas pelo
`e2e/preparar.ts`, que também apaga o que uma execução anterior deixou
(prefixo "E2E ").

### 15.5 O que fica para as próximas etapas

- **Integrar:** casos PLAN-01 a PLAN-18 do roteiro no banco do ambiente de
  testes contra o app; diferencial das listas e filtros contra a tela do PHP
  (§14.4); medições do editor com diagramas grandes (2 000 nós). Feito em
  §16 (o editor no navegador continua com a medição de §5 e §15.2).
- **Publicar:** inalterado (§14.4).

---

## 16. Integração (etapa Integrar)

A etapa Integrar (23/12/2026) juntou o servidor (§14) e as telas (§15) e
conferiu o módulo inteiro contra o PHP com volume e com o ambiente dos
testadores: rodada limpa, a rotina (o recálculo em lote) num banco semeado,
o roteiro PLAN-01 a PLAN-18 reescrito e executado no app, os endereços
antigos tirados do próprio código do PHP, as listas e os filtros contra a
tela do PHP, as colunas, e as medições. Nada mudou no PHP; nenhum defeito
novo do PHP foi achado, e nenhum dos de §7 é urgente de segurança, LGPD ou
perda de dado.

### 16.1 Rodada limpa

Apagados `node_modules` e `dist`, bancos recriados pelo
`scripts/banco-local.php` (143 tabelas), `pnpm install --frozen-lockfile
--offline`, `pnpm typecheck`, `pnpm lint`, `pnpm verificar:permkeys` (8
módulos, 248 permissões) e `pnpm test` verdes: diagramas 7, shared 86, db
114, documentos 82 e API 99 arquivos (1 323 casos, 7 pulados — as medições,
que só rodam com a variável própria). O primeiro `pnpm e2e --workers=2`
teve 142 casos verdes e 3 vermelhos, todos de outros módulos e do mesmo
tipo (Documentos: `seg-01`, `web-01` e "reabrir" da interoperação), causados
pelo teste que desliga um módulo inteiro rodando ao mesmo tempo no outro
worker. A correção é a da etapa 5 (Enfermagem, commit `88e689d`), trazida
idêntica para não divergir na junção: a trava `comTrava` do
`e2e/apoio/banco.ts`, o projeto `modulo-desligado` do
`playwright.config.ts` (roda depois de todos os outros) e o `flushSync` do
formulário de Documentos (web-12). O resultado da rodada final está em
§16.9.

### 16.2 Rotinas: o recálculo em lote no banco semeado

O Planejamento não tem rotina agendada (PL155; nada em `module.php`, no
`cron.php` nem no `modulo.ts`): a única "rotina" é o script do operador,
rodado à mão antes da virada (§3.4). Ele foi conferido como as rotinas dos
outros módulos, em `test/diferencial/planejamento-recalculo-semeado.test.ts`:

- banco semeado pelo `scripts/ambiente-testes.php` (o plano de exemplo
  começa com o progresso velho de 30%, de propósito) e, por cima, 240 planos
  fictícios com árvores de até 4 níveis, tipos e status variados, itens com
  filhos com números velhos e 8% de planos excluídos;
- duas cópias do mesmo banco: `php scripts/planejamento-recalcular.php`
  numa e `node apps/api/scripts/planejamento-recalcular.mjs` (o comando de
  verdade, num processo à parte) na outra;
- a prévia dos dois lista os mesmos planos e itens com o mesmo antes e
  depois (o PHP imprime o título do plano, o app só o id: XPL16) e não grava
  nada;
- o `--aplicar` dos dois deixa as mesmas linhas (progresso de cada plano e
  de cada item, por id), a mesma auditoria (uma linha
  `plan_progress_recalculated` por plano que mudou, sem usuário, módulo
  `planejamento`; só a origem difere, o caminho de cada script), os planos
  excluídos intocados e nenhuma notificação nem e-mail (`notifications` e
  `mail_queue` iguais aos de antes);
- **executor trocado no meio**: o comando do outro lado, rodado depois, diz
  "0 mudam" e não audita de novo — nada em dobro.

O teste achou um defeito do app (§16.7, item 1): a saída do comando do Node
saía cortada quando a saída era um cano ou um socket.

### 16.3 Roteiro dos testadores no ambiente de testes

Os casos PLAN-01 a PLAN-18 de `docs/roteiro-de-testes/planejamento.md`
foram reescritos para o app, com os mesmos códigos, em
[`roteiro-planejamento.md`](roteiro-planejamento.md), e executados **passo a
passo** no navegador por `apps/web/e2e-ambiente/planejamento.roteiro.ts`
(`playwright.ambiente.config.ts`, o mesmo da Enfermagem), contra o build de
produção da API servindo a web, num banco recém-semeado pelo
`scripts/ambiente-testes.php`, com as contas `teste.planejamento`,
`teste.qualidade` e `teste.semacesso` e só HTTP (nenhuma leitura direta do
banco, para o mesmo arquivo servir no VPS de testes). Os casos rodam na
ordem do roteiro e mudam os dados como os testadores mudariam (PLAN-04 a
PLAN-08 no mesmo plano; PLAN-12 no plano do PLAN-10).

Resultado final: **18 de 18 verdes**, nenhuma linha de aviso ou erro no log
da API. As correções foram todas do próprio roteiro escrito (o app fazia o
que o PHP faz); o texto de `roteiro-planejamento.md` foi ajustado onde a
descrição não batia com a tela:

| Caso    | O que o roteiro dizia                 | O que a tela faz (como o PHP)                                                                              |
| ------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| PLAN-03 | "Hoje" escrito no Gantt               | a linha de hoje é marcada pelo `title="Hoje"` (`M/pages/plans.php`, mesma marca)                           |
| PLAN-10 | o título do modelo vem preenchido     | o campo começa vazio e é obrigatório (`M/pages/plans.php:278`); o roteiro manda digitar um título          |
| PLAN-14 | a ação vinculada pelo título sozinho  | a opção mostra "plano › ação" (como o `<select>` do PHP); o passo procura pelo trecho                      |
| PLAN-15 | Enter confirma o texto do nó          | o texto é um campo de várias linhas: Enter quebra a linha e **Ctrl+Enter** confirma (como o editor do PHP) |
| PLAN-18 | um botão "menu" qualquer              | no celular o menu lateral é um diálogo aberto por **Menu do módulo** (☰) e fechado com Esc                |
| todos   | "sem F5" em gestos que não conferimos | tirado: o roteiro só afirma o que o teste confere                                                          |

### 16.4 Endereços antigos, listas e filtros contra o PHP

**Endereços antigos** (PL154, §3.5), em
`test/diferencial/planejamento-enderecos.test.ts` (47 casos):

- os padrões de GET são **tirados do cabeçalho de cada
  `modules/planejamento/pages/*.php`** (e as ações de POST de cada página,
  que não têm destino) e comparados com a tabela de 20 padrões do tradutor:
  um padrão novo no PHP sem destino no app quebra o teste;
- cada chamada `plan_url(...)` e `pdg_url(...)` do código do módulo cai num
  padrão conhecido (nenhum par página/ação fora da tabela);
- os links que as notificações do PHP gravam (`core_module_url`, absolutos,
  de outro host) vão para a tela certa do app, e nunca para fora do domínio;
  a API JSON, página desconhecida e a Administração não têm destino.

E, no navegador, `e2e/planejamento.spec.ts` ganhou "endereços antigos do
PHP": cada padrão gravado num aviso (relativo e absoluto) abre pela rota
`/notificacoes/:id/abrir` a tela do app com o título certo, sem "não
encontrado" e sem sair do domínio.

**Listas e filtros** (PL18–PL20, PL69, PL70, PL108, PL109, PL142), pendentes
desde a etapa API (§14.4), em `test/diferencial/planejamento-listas.test.ts`:
numa cópia do banco do ambiente de testes com 420 planos, 420 quadros, 150
diagramas e 30 modelos fictícios por cima, a mesma pessoa abre a mesma lista
com os mesmos filtros no PHP vivo (lendo o HTML da tela) e no app (a API que
a tela mostra), e se comparam **na ordem** as linhas e o que cada uma
mostra:

- planos: 25 combinações de status (padrão "em aberto", vazio, cada um,
  inválido), tipo (os 6 e inválido), responsável (incluindo negativo), busca
  (trim, sem acento, `%` e `_` como curinga, nada encontrado) e combinações;
  título, setor, tipo, responsável, período, progresso, ações feitas/total,
  atrasadas e status; o teto de 300;
- quadros: as abas Todos, Meus, Públicos, Arquivados, inválida e sem aba;
  cadeado, descrição com 90, plano, cartões feitos/total, membros, criador,
  atualização e os botões; o teto de 300;
- diagramas: Todos, Meus, inválido, os 7 tipos e inválido, busca (com o
  corte em 100 caracteres), plano e combinações; editar ou ver, cadeado,
  tipo, versão, plano, descrição com 90, "autor · data", excluir, a
  contagem "N diagrama(s)"; o teto de 120;
- modelos: as abas Todos, Plano, Quadro, Diagrama e inválida, com e sem
  "Ver desativados"; grupo, nome, "sistema" ou o criador, "desativado",
  descrição e "Usar modelo";
- tudo com duas pessoas: a gestora (todas as permissões: vê os privados) e
  a colaboradora (só ver e criar quadro e diagrama: a privacidade e os
  "meus" valem; o "Ver desativados" sem `templates.edit` é ignorado).

Nenhuma diferença: as listas, os filtros, a ordem, os tetos e a privacidade
são os do PHP.

### 16.5 Colunas lidas e gravadas

A tabela de §9 foi conferida contra o código do módulo
(`apps/api/src/modulos/planejamento/`) e continua exata: o app lê e grava
as mesmas colunas das 10 tabelas `plan_*` que o PHP, e nas tabelas do
núcleo só lê `users` (id, name, active) e grava `notifications` e
`audit_log` pelos serviços do núcleo. Nenhuma coluna nova, nenhuma tabela
nova, nenhuma migração. A mudança de §16.7 (item 2) só deixa de gravar o
`sort_order` que já estava certo; o recálculo em lote grava só `progress`
de `plan_plans` e `plan_plan_items` e a linha de auditoria. Os privilégios
por coluna ficam para a etapa Publicar (§16.10).

### 16.6 Medições

Em `test/integracao/planejamento-medicoes.test.ts` (só com
`MEDIR_PLANEJAMENTO=1`; o README diz como rodar), numa cópia do banco do
ambiente de testes com volume fictício por cima: 3 000 planos (um deles com
2 000 itens em 4 níveis), 300 quadros (um com 1 000 cartões e comentários),
200 diagramas (um de 2 000 nós, 372,6 KB de desenho) e 60 modelos. O mesmo
gesto no app (pedido pelo `inject`, no mesmo processo, com a sessão de
`teste.planejamento`) e no PHP vivo (`php -S` com `memory_limit = 256M` e
`max_execution_time = 120`, os da produção). Do app: tempo (p50/p95 de 10
pedidos, 5 no papel), consultas ao banco por pedido (contadas nas conexões
do mysql2), o pico do heap acima do que estava vivo e o tamanho da resposta.
Do PHP: tempo e pico de memória do pedido (`memory_get_peak_usage`, por um
`auto_prepend_file` só da medição). Máquina sem outras medições ao mesmo
tempo (a primeira rodada, com outras frentes medindo junto, deu tempos 2 a
3 vezes maiores nos dois lados, com as mesmas proporções).

| Gesto                                                 | App p50/p95 (ms) | Consultas | Heap (MB) | Resposta (KB) | PHP p50/p95 (ms) | PHP memória (MB) |
| ----------------------------------------------------- | ---------------: | --------: | --------: | ------------: | ---------------: | ---------------: |
| Painel                                                |          47 / 54 |        15 |       3,6 |            12 |          34 / 36 |                2 |
| Lista de planos, todos (3 000; teto 300)              |          25 / 27 |         6 |       3,0 |          76,6 |          30 / 32 |                4 |
| Lista de planos, busca                                |          16 / 20 |         6 |       1,6 |          27,3 |          14 / 16 |                2 |
| Lista de quadros (300)                                |          24 / 32 |         6 |       3,6 |          89,5 |          28 / 34 |                4 |
| Lista de diagramas (teto 120, miniaturas na hora)     |        191 / 249 |         7 |      32,8 |         885,2 |        145 / 146 |               10 |
| Lista de modelos                                      |          15 / 20 |         6 |       3,4 |          48,2 |           8 / 10 |                6 |
| Plano de 2 000 itens: página                          |          66 / 78 |         7 |      14,2 |       1 274,3 |        118 / 125 |             25,9 |
| Plano de 2 000 itens: árvore (API dos itens)          |          40 / 62 |         7 |      13,5 |         882,3 |                — |                — |
| Plano de 2 000 itens: papel                           |          70 / 74 |        13 |      16,3 |       1 395,5 |          40 / 43 |               16 |
| Plano de 2 000 itens: editar um item (recalcula)      |          59 / 71 |        12 |      17,8 |         882,4 |                — |                — |
| Quadro de 1 000 cartões: tela                         |          65 / 83 |        11 |      12,3 |         518,1 |          39 / 41 |               14 |
| Quadro de 1 000 cartões: estado                       |          66 / 89 |         8 |       3,3 |         461,6 |                — |                — |
| Quadro de 1 000 cartões: mover cartão (§16.7, item 2) |          50 / 62 |        18 |       4,6 |         461,6 |                — |                — |
| Diagrama de 2 000 nós: abrir                          |          60 / 70 |         8 |      14,0 |         309,0 |        117 / 128 |               12 |
| Diagrama de 2 000 nós: salvar                         |        238 / 284 |        12 |      42,2 |           0,1 |                — |                — |
| Diagrama de 2 000 nós: versões                        |          10 / 15 |         7 |       1,2 |           1,6 |                — |                — |
| Diagrama de 2 000 nós: exportar SVG                   |        173 / 216 |         7 |      35,7 |       1 755,5 |        117 / 151 |               12 |
| Recálculo em lote, prévia (3 001 planos)              |            1 173 |     2 857 |         — |             — |              731 |                — |

Leitura:

- **Mover cartão**: na primeira rodada, 215 consultas por pedido (248 ms de
  p50) — uma por cartão da coluna, como o PHP (`M/pages/api.php:403-405`).
  Corrigido (§16.7, item 2): 18 consultas e 50 ms.
- **Listas, Painel, plano, quadro e diagrama** ficam na mesma ordem de
  grandeza do PHP; a página do plano grande e a abertura do diagrama grande
  são mais rápidas no app; o papel, a tela do quadro e a lista de modelos
  são mais lentos, sem passar de 90 ms no p95.
- **Lista de diagramas e exportar SVG** são os mais pesados (191 ms e
  173 ms de p50, 33 e 36 MB de pico do heap): as miniaturas de até 40
  diagramas sem miniatura gravada são feitas na hora, como no PHP (PL110),
  e o SVG do diagrama de 2 000 nós tem 1,7 MB. O pico é passageiro e fica
  longe do teto da unidade do systemd; nada a corrigir agora.
- **Salvar o diagrama de 2 000 nós** (238 ms, 42 MB): valida, normaliza,
  grava o texto canônico, a versão e a miniatura; o PHP não tem o gesto
  equivalente medido (o editor do PHP manda o mesmo JSON).
- **Recálculo em lote**: 1,2 s contra 0,7 s do PHP para 3 001 planos, uma
  consulta por plano nos dois (o custo é o da ida e volta ao banco); é um
  comando do operador, rodado uma vez, e o tempo é aceitável.
- **Não medidos aqui**: o PDF do plano grande (o motor do PDF tem as
  próprias medições, em `piloto-intranet.md` e `porte-documentos.md`) e o
  editor de diagramas no navegador com 2 000 nós (medido em §5 e §15.2, que
  continuam valendo).

### 16.7 Achados e correções

| #   | Achado                                                                                                                                                                                            | Correção                                                                                                                                                                                       | Teste de regressão                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A saída do `planejamento-recalcular.mjs` saía **cortada** (215 de 959 linhas) quando a saída padrão era um cano ou um socket: o `process.exit()` encerrava o processo antes de a escrita terminar | `src/planejamentoRecalcular.ts` devolve o código por `process.exitCode`, e o processo termina sozinho depois de entregar tudo                                                                  | `planejamento-recalculo-semeado.test.ts` (a prévia dos dois com as mesmas linhas): vermelho antes, verde depois                                           |
| 2   | **Mover um cartão** numa coluna cheia fazia uma consulta por cartão da coluna (215 consultas num quadro de 1 000 cartões; o mesmo ao reordenar colunas)                                           | `numerarComTrava` (`modulos/planejamento/quadros.ts`) continua numerando a coluna inteira na mesma ordem (XPL6), mas só grava as linhas cuja posição muda, num `UPDATE … CASE` por lote de 500 | `integracao/planejamento-numeracao.test.ts` (80 cartões: 96 consultas antes, vermelho; menos de 30 depois, com a numeração completa e a ordem conferidas) |
| 3   | No e2e completo com 2 workers, o teste que desliga um módulo derrubava testes de Documentos no outro worker                                                                                       | a correção da etapa 5, idêntica (§16.1)                                                                                                                                                        | a própria rodada final (§16.9)                                                                                                                            |

Fora do módulo, registrado e sem mudança: o executor das tarefas do núcleo
(`src/tarefas.ts`) termina com `process.exit()` do mesmo jeito do item 1; a
saída dele é curta (uma linha de resumo) e o registro vai para o banco, mas
a mesma troca por `process.exitCode` vale lá quando o núcleo for mexido.

### 16.8 Estado final de cada requisito

| PL          | Estado final | Testes                                                                                          |
| ----------- | ------------ | ----------------------------------------------------------------------------------------------- |
| PL1–PL8     | feito        | R (matriz, perfis, menu, CSRF), verificar:permkeys; e2e A, C; roteiro PLAN-01, PLAN-17, PLAN-18 |
| PL9–PL17    | feito        | F (Painel contra o HTML do PHP); e2e P, K, C; roteiro PLAN-01, PLAN-09                          |
| PL18–PL20   | feito        | **listas (§16.4)**; R; e2e P, A, C; roteiro PLAN-02, PLAN-12                                    |
| PL21–PL31   | feito        | F (plano e itens, modelo de sistema); R; e2e P, I; roteiro PLAN-10, PLAN-12                     |
| PL32–PL44   | feito        | F (cronograma do Gantt contra o HTML do PHP); e2e P, I; roteiro PLAN-02, PLAN-03, PLAN-09       |
| PL45–PL63   | feito        | F, G (gabarito e 2 000 planos no 8.3 e no 8.4), R (XPL6); e2e P, I; roteiro PLAN-04 a PLAN-08   |
| PL64–PL68   | feito        | R (papel, CSP, capa, PDF), F (leitura cruzada); e2e I; roteiro PLAN-11                          |
| PL69–PL70   | feito        | **listas (§16.4)**; R (privados: 404 em todas as rotas); e2e Q, C; roteiro PLAN-13, PLAN-14     |
| PL71–PL80   | feito        | F (quadro, membros, colunas), R (XPL17); e2e Q, K; roteiro PLAN-14                              |
| PL81–PL102  | feito        | F (cartão, comentário, burndown), R, **numeração (§16.7)**; e2e Q, K; roteiro PLAN-13, PLAN-14  |
| PL103–PL107 | feito        | R (WIP, reordenar, excluir movendo), **numeração (§16.7)**; e2e K; roteiro PLAN-13              |
| PL108–PL112 | feito        | **listas (§16.4)**; F (modelo de sistema); R (privados: 403); e2e D, A, C; roteiro PLAN-15      |
| PL113–PL124 | feito        | D (texto canônico, JSON e SVG byte a byte contra `M/lib/diagram.php`); e2e D                    |
| PL125–PL130 | feito        | F (salvar duas vezes, versões, miniatura), R (XPL5, restaurar); e2e D; roteiro PLAN-15          |
| PL131–PL134 | feito        | F (SVG e JSON exportados nos dois sentidos); e2e D; roteiro PLAN-15                             |
| PL135–PL141 | feito        | e2e D, C (editor reescrito, §15.2); roteiro PLAN-15                                             |
| PL142–PL151 | feito        | **listas (§16.4)**; F (modelo); R; e2e M; roteiro PLAN-16                                       |
| PL152–PL153 | feito        | R (auditoria, datas), F (as mesmas linhas de auditoria)                                         |
| PL154       | feito        | R; **endereços (§16.4)**: padrões tirados do PHP e o e2e que abre cada destino                  |
| PL155       | feito        | F; **recálculo no banco semeado (§16.2)**, com o executor trocado no meio                       |

As divergências deliberadas (XPL1 a XPL25 em §6, XPL26 a XPL29 em §15.3)
e os defeitos do PHP mantidos (PDP6, PDP9, PDP10, PDP11, PDP13, PDP14 e
PDP18, §7 e §13) seguem como estavam; os quatro padrões a confirmar pelo
dono (D1 a D4, §4: DP-26 como no PHP, planos sem privacidade, editor de
diagramas reescrito em React com o JSON v1 e a exclusão física do quadro em
cascata com confirmação) continuam como padrão a confirmar.

### 16.9 Rodada final

Com tudo desta etapa no lugar (as correções de §16.7, os testes novos e os
documentos): `pnpm typecheck`, `pnpm lint` e `pnpm verificar:permkeys`
verdes; `pnpm test` verde — diagramas 7, shared 86, db 114, documentos 82 e
API 101 arquivos (1 331 casos; pulados os 12 das medições, que só rodam com
a variável própria); `pnpm e2e --workers=2` com **156 de 156 verdes**
(incluindo o caso novo dos endereços antigos e o projeto
`modulo-desligado`); o roteiro de §16.3 de novo sobre esse build, 18 de 18,
sem aviso nem erro no log da API.

| Teste novo desta etapa                                    | Casos | O que cobre                                                                         |
| --------------------------------------------------------- | ----: | ----------------------------------------------------------------------------------- |
| `test/diferencial/planejamento-recalculo-semeado.test.ts` |     3 | recálculo em lote no banco semeado, PHP × Node, executor trocado no meio (§16.2)    |
| `test/diferencial/planejamento-enderecos.test.ts`         |    47 | padrões antigos tirados do código do PHP × tradutor; links das notificações (§16.4) |
| `test/diferencial/planejamento-listas.test.ts`            |     4 | listas e filtros × tela do PHP, duas pessoas, com volume (§16.4)                    |
| `test/integracao/planejamento-numeracao.test.ts`          |     3 | mover cartão numa coluna cheia: numeração completa e consultas por pedido (§16.7)   |
| `test/integracao/planejamento-medicoes.test.ts`           |     5 | as medições de §16.6 (só com `MEDIR_PLANEJAMENTO=1`)                                |
| `apps/web/e2e/planejamento.spec.ts`                       |    +1 | endereços antigos gravados num aviso abrem a tela do app (§16.4)                    |
| `apps/web/e2e-ambiente/planejamento.roteiro.ts`           |    18 | PLAN-01 a PLAN-18 no ambiente de testes (§16.3)                                     |

O volume fictício dos testes vem de `test/apoio/planejamentoVolume.ts`
(semente fixa, ids explícitos, só em cópias de banco apagadas no fim).

### 16.10 O que fica para as próximas etapas

- **Publicar:** o script de recálculo no VPS (os privilégios por coluna
  das 10 tabelas `plan_*` foram escritos na revisão, rodada 1 — carga1-04,
  §17) (o comando de §3.4, rodado pelo operador uma vez antes da virada; não
  há timer a criar).
- **Revisão e verificação** (as rodadas seguintes da frente): o PDF do plano
  grande e o editor com 2 000 nós no navegador não foram medidos de novo
  nesta etapa (§16.6).
- **Dono:** os padrões a confirmar de §4 (D1 a D4) e os PDP mantidos.

---

## 17. Revisão, rodada 1

Os 17 achados confirmados da 1ª rodada de revisão (segurança, fidelidade,
web e carga/implantação) foram corrigidos, cada um com um teste que falhou no
código de antes e passa no de agora (o defeito foi reintroduzido para provar
a falha e desfeito em seguida). Nenhum defeito do PHP achado nesta rodada é
urgente de segurança, LGPD ou perda de dado na produção (PDP20 a PDP22, §7).

Nas telas, a prova foi o e2e `planejamento-revisao1.spec.ts` contra um build
com as telas e as mensagens de antes (o servidor já corrigido): os 8 testes
falharam. O ensaio local do VPS (Nginx na frente do Node, usuário de banco
montado por `webapp-privilegios.txt`) rodou `planejamento.spec.ts` e
`planejamento-revisao1.spec.ts`: os 17 passaram. Foi esse ensaio que mostrou
a volta do cartão à coluna do meio que a 1ª versão da correção do web1-03
ainda tinha (ver a linha do web1-03).

### 17.1 O que mudou, por achado

| Id        | O que mudou                                                                                                                                                                                                                                                                                                                                                                             | Teste (falhou antes → passa)                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-01   | As 32 rotas das páginas exigem também o `.view` da página (`config.permPagina`, conferido por um gancho `onRequest` do módulo; um gancho `onRoute` recusa no arranque chave fora do catálogo ou que não seja `planejamento:*.view`). A coluna "Antes, a da página" da tabela de §3.2 diz qual. Revogar o `.view` (negação individual sobre a concessão do grupo) corta a página inteira | integração `planejamento-rotas.test.ts`: matriz (só a chave da ação → 403; com a da página → passa), perfis, negação do `.view` sobre o grupo; com o gancho desligado, 2 falhas (200 em vez de 403)                                                                                                                                                                                                                                             |
| seg1-02   | A lista de diagramas não regera sem limite as miniaturas que passam do teto: orçamento de 250 ms por pedido, lembrança (id → versão) das que passam do teto e piso da miniatura (XPL31)                                                                                                                                                                                                 | integração `planejamento-carga.test.ts`: 12 diagramas de 2 000 nós; sem a lembrança e o orçamento, a lista nunca marcava e levou 96,8 s                                                                                                                                                                                                                                                                                                         |
| seg1-03   | "Salvar como modelo" com `dados` de profundidade acima do limite cai no desenho em branco, como o `json_decode` do PHP que devolve `null` (antes, 500 interno)                                                                                                                                                                                                                          | diferencial `planejamento-fluxos.test.ts` (20 000 níveis): antes, 500                                                                                                                                                                                                                                                                                                                                                                           |
| fid1-01   | `cortarLargura` usa a tabela de larguras do `mb_strwidth` do PHP 8.3 e 8.4 (gerada dos binários por `gerar-unicode.mjs`): emoji e CJK contam 2 colunas, como no `mb_strimwidth`                                                                                                                                                                                                         | diferencial `planejamento-diagramas.test.ts` (cortes de 36, 40, 60, 90 e 110 contra o PHP 8.3 e 8.4): antes, 2 falhas                                                                                                                                                                                                                                                                                                                           |
| fid1-02   | Propriedades com título `"0"` (ou vazio) mantêm o título atual (o `?:` do PHP)                                                                                                                                                                                                                                                                                                          | diferencial `planejamento-fluxos.test.ts`: antes, o título virava "0"                                                                                                                                                                                                                                                                                                                                                                           |
| fid1-03   | A busca de cartões apara o termo antes de comparar (o `trim()` do `applyFilters`); o campo guarda o que foi digitado                                                                                                                                                                                                                                                                    | e2e `planejamento-revisao1.spec.ts` (" leito", "leito ", " leito ")                                                                                                                                                                                                                                                                                                                                                                             |
| fid1-04   | O diferencial da auditoria normaliza os ids (plano, quadro, diagrama, modelo, cartão, item) por chave, não por posição                                                                                                                                                                                                                                                                  | `planejamento-fluxos.test.ts`, "o normalizador da auditoria"                                                                                                                                                                                                                                                                                                                                                                                    |
| web1-01   | Formulários de plano, quadro e modelo, os da árvore e as janelas de cartão e coluna contam como "algo por salvar" (regra web-15): com outra pessoa no navegador, aparece a faixa, o texto fica e nada é gravado nem auditado em nome dela; aberto e não mexido, o envio não sai                                                                                                         | e2e web1-01 (plano e janela do cartão): antes, sem faixa, texto perdido                                                                                                                                                                                                                                                                                                                                                                         |
| web1-02   | Editor no celular com gaveta "Formas" e "Propriedades" (XPL32)                                                                                                                                                                                                                                                                                                                          | e2e web1-02 (390 px: inserir, mudar a cor, salvar)                                                                                                                                                                                                                                                                                                                                                                                              |
| web1-03   | Movimentos pelo teclado vão ao servidor um de cada vez; só a resposta do último vale; com um movimento a caminho, uma releitura do quadro que chegue (pedida pela resposta de um movimento anterior) não substitui a tela; o foco volta ao cartão também depois da resposta (XPL33)                                                                                                     | e2e web1-03, com atrasos de rede controlados: (1) duas setas a 30 ms com a 1ª resposta chegando depois da 2ª tecla; (2) a resposta do 3º movimento chega antes da 4ª tecla e a releitura volta com a coluna do meio enquanto o 4º está a caminho. Foco no cartão, colunas vistas sem volta, banco na coluna final. Antes, sem foco; sem a guarda da releitura, a parte 2 via "A fazer, Em andamento, A fazer" (achado no ensaio atrás do Nginx) |
| web1-04   | Árvore do plano: `aria-disabled` durante a escrita e foco devolvido ao controle do item (XPL33)                                                                                                                                                                                                                                                                                         | e2e web1-04 (Cancelar, Salvar, mover, concluir só pelo teclado)                                                                                                                                                                                                                                                                                                                                                                                 |
| web1-05   | Conflito no editor: faixa com quem salvou e quando, Sobrescrever (a versão da outra tela fica no histórico), Salvar como novo diagrama e Baixar meu desenho (XPL5)                                                                                                                                                                                                                      | e2e web1-05 (duas abas): versões 4, 3, 2, 1; JSON baixado com a Nota; cópia com o desenho da 2ª aba                                                                                                                                                                                                                                                                                                                                             |
| web1-06   | Impressão numa folha (XPL30)                                                                                                                                                                                                                                                                                                                                                            | e2e web1-06 (rota A4 e A3, Imprimir do editor): antes, 2 páginas                                                                                                                                                                                                                                                                                                                                                                                |
| carga1-01 | Quebra de texto linear com as mesmas somas de ponto flutuante do PHP; piso da miniatura (não desenha o que certamente passa do teto); o salvar, o restaurar e o exportar de desenho grande entram nas vagas (XPL31)                                                                                                                                                                     | integração `planejamento-carga.test.ts` (nós largos): antes, laço de 31,8 s no salvar                                                                                                                                                                                                                                                                                                                                                           |
| carga1-02 | Tetos de diagramas grandes por pessoa e por processo, com 429/503 e `Retry-After: 5` (XPL31); a comparação "mudou?" usa a lembrança do texto canônico em vez de recodificar o gravado                                                                                                                                                                                                   | integração `planejamento-carga.test.ts` (vagas e comparação)                                                                                                                                                                                                                                                                                                                                                                                    |
| carga1-03 | Mover cartão e reordenar colunas travam primeiro a linha do quadro (`FOR UPDATE`), na mesma ordem para todos: some o impasse (1213) entre movimentos simultâneos                                                                                                                                                                                                                        | integração `planejamento-numeracao.test.ts`: 20 rodadas A/B; antes `{200: 32, 500: 8}`, agora `{200: 40}`                                                                                                                                                                                                                                                                                                                                       |
| carga1-04 | `webapp-privilegios.txt`: GRANT por coluna das 10 tabelas `plan_*` (INSERT em todas as colunas, porque o Drizzle as lista todas; DELETE só onde o PHP apaga fisicamente; sem regravar `created_by`/`template_id`); comentário corrigido                                                                                                                                                 | `usuario-do-banco.test.ts`: fluxo inteiro com esse usuário e as recusas; com a lista antiga, 2 falhas (lista com "-" e painel 500)                                                                                                                                                                                                                                                                                                              |

### 17.2 Estado final dos requisitos afetados

- **PL5** — feito, agora com a chave da página antes da da ação (era só a da
  ação).
- **PL87** (busca do quadro) — feito, com o termo aparado.
- **PL125, PL127, PL130** (salvar, propriedades, versões do diagrama) —
  feitos; o conflito do salvar tem saída sem perder o trabalho (XPL5).
- **PL133** (impressão) — feito, numa folha (XPL30).
- **PL135 a PL141** (editor) — feitos, também no celular (XPL32).
- **PL37 a PL41** (árvore) e **PL90** (mover cartão) — feitos, com o foco
  preservado (XPL33).
- **§9** — os privilégios por coluna estão escritos e conferidos.

### 17.3 Divergências novas

XPL30 (impressão numa folha), XPL31 (tetos dos diagramas grandes), XPL32
(editor no celular) e XPL33 (foco preservado), em §6; a XPL5 ganhou a faixa
do conflito na tela.

---

## 18. Revisão, rodada 2

Os 18 achados confirmados da 2ª rodada de revisão (segurança, fidelidade,
web e carga/implantação) foram corrigidos, cada um com um teste que falhou no
código de antes e passa no de agora. A prova foi feita de uma vez por
camada: os testes novos rodaram contra os fontes da HEAD anterior
(`git stash` dos fontes, testes mantidos) e falharam — 3 de 5 no pacote de
diagramas (os 2 que passaram conferem que nada mudou), 13 de 13 na
integração (`planejamento-revisao2.test.ts`), os 5 do e2e
`planejamento-revisao2.spec.ts` contra um build com as telas de antes e o
fid2-04 com `PHP_BIN=/opt/php84/bin/php` — e passam com as correções. Nenhum
achado mexeu em `deploy/vps/`. Nenhum defeito do PHP achado nesta rodada é
urgente de segurança, LGPD ou perda de dado na produção (PDP23 a PDP28, §7).

### 18.1 O que mudou, por achado

| Id        | O que mudou                                                                                                                                                                                                                                                                           | Teste (falhou antes → passa)                                                                                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| seg2-01   | `listaEtiquetas` confere a repetição num `Set` e para na 30ª etiqueta (o resultado é o do `array_slice` do PHP, em tempo linear); etiquetas digitadas acima de 2 000 caracteres → 400 com mensagem própria (XPL34)                                                                    | pacote `revisao2.test.ts` (199 mil caracteres: antes 6,4 s, agora < 150 ms, igual ao PHP); integração: o cartão com 199 mil caracteres → 400 na hora e o painel do vizinho não espera                  |
| seg2-02   | A criação do quadro grava os membros num só `INSERT IGNORE`, sem o `DELETE` vazio que travava o fim do índice; os ativos lidos numa consulta (PDP23, XPL37)                                                                                                                           | integração: 12 criações simultâneas com membros, todas 200 e com os 3 membros (antes, 500 por impasse)                                                                                                 |
| seg2-03   | `linksDosNos` devolve null (vai ao Início) quando o caminho resolvido começa com `//`                                                                                                                                                                                                 | integração: `.//evil.example/phish`, `./\evil.example/phish`, `index.php/..//evil.example/x` → null; `./pagina?x=1` continua `/pagina?x=1`                                                             |
| seg2-04   | O salvar do desenho lê o corpo cru com qualquer `Content-Type` (`text/plain` e `*`, como o `php://input`) e confere que é o Buffer antes de ler                                                                                                                                       | integração: `text/plain` com JSON → 200 (versão 2); vazio → 400 "JSON inválido." (antes, 500 com stack no log)                                                                                         |
| fid2-01   | `exigirCabemEtiquetas` conta code points (`mbStrlen`), como a coluna utf8mb4                                                                                                                                                                                                          | integração: cartão com 255 caracteres de emoji → 200 (CHAR_LENGTH 255), 256 → 422; quadro com 449 → criar e editar 200 (antes, 422)                                                                    |
| fid2-02   | `idDiagrama` (e a regex do contrato) aceitam um `\n` final, como o `$` do PCRE sem D: o id fica intacto e as conexões ficam                                                                                                                                                           | pacote: `'a\n'`, 40 + `\n` aceitos, `'a\n\n'` recusado, aresta mantida e relida do canônico; diferencial: `preg_match` do PHP 8.3 e 8.4 contra `idDiagrama` em 8 ids                                   |
| fid2-03   | Custo de item acima do `DECIMAL(12,2)` → 422 `custo_grande` ao gravar o modelo de plano e, antes da transação, ao criar plano de um modelo já gravado (XPL7, PDP28)                                                                                                                   | integração: modelo com custo 99999999999 → 422; plano de um modelo assim gravado direto no banco (como o PHP grava) → 422, nenhum plano (antes, 500)                                                   |
| fid2-04   | `phpsDoTeste` monta o perfil pela versão de cada binário e não repete versão (§14.3)                                                                                                                                                                                                  | diferencial `planejamento-diagramas.test.ts` com `PHP_BIN=/opt/php84/bin/php`: antes, o 8.4 levava o perfil 8.3                                                                                        |
| web2-01   | A linha "Hoje" do Gantt é desenhada dentro de cada trilha (cabeçalho e linhas), com `left: hoje%`, na escala das barras (PDP25, XPL37)                                                                                                                                                | e2e: plano de 36 meses a 390 px (o Gantt rola) e a 1 280 px — a linha cai na célula do mês de hoje                                                                                                     |
| web2-02   | O arrasto da paleta escuta `pointercancel` e termina sem inserir                                                                                                                                                                                                                      | e2e (Pixel 5, toque por CDP): deslizar sobre "Inserir Processo" na gaveta, tocar no desenho → nenhum fantasma, nenhum nó, "Salvo (v1)"                                                                 |
| web2-03   | "Gravar" nas Propriedades, quando o desenho não pôde ser salvo antes, diz no próprio modal por quê e aponta as saídas da faixa                                                                                                                                                        | e2e (duas abas): conflito → o alerta do modal diz "O desenho não pôde ser salvo…"; o tipo não muda                                                                                                     |
| web2-04   | Com filtro, ↑/↓ trocam com o vizinho visível (a ordem inteira vai ao servidor, os escondidos ficam onde estão) e o anúncio dá a posição da tela; ←/→ põem o cartão junto do visível da mesma posição (XPL37)                                                                          | e2e: "leito" no filtro, foco no D, ↑ → tela [D, A], anúncio "posição 1.", D no topo do banco                                                                                                           |
| web2-05   | O nome acessível do cartão inclui prioridade, prazo com "atrasado", etiquetas e "checklist n de m"; o atraso aparece também em texto (PDP27, XPL37)                                                                                                                                   | e2e: `aria-label` "Trocar filtro, prioridade urgente, prazo 10/01/2020, atrasado, etiquetas: infra, checklist 1 de 2" e o texto "atrasado"                                                             |
| carga2-01 | Miniaturas dos modelos de diagrama na memória por conteúdo (sha1), com piso e teto de 256 KB e orçamento de 250 ms por pedido; null mostra o ícone (XPL35)                                                                                                                            | integração: modelos de 245 e 120 nós largos → "Novo diagrama" sem os 20 MB de SVG, em menos de 2 s, miniaturas nulas; a lista de modelos idem                                                          |
| carga2-02 | Criar cartão e criar coluna numa transação que trava o quadro primeiro (o `MAX + 1` sob a trava)                                                                                                                                                                                      | integração: 20 rodadas de criar × reordenar colunas × criar × mover, ao mesmo tempo → 80 × 200 (antes, 500 por impasse)                                                                                |
| carga2-03 | O piso da miniatura conta 25 bytes por linha de texto (texto longo em caixa estreita não é mais desenhado); todo salvar e o "Salvar como modelo" ocupam a vaga da pessoa; o "Salvar como modelo" tem `bodyLimit` de 528 KB, conta os nós antes de decodificar e entra na vaga (XPL36) | pacote: 120 nós de 2 000 caracteres em caixa de 10 px → null sem desenhar; o piso fica abaixo do real nos diagramas comuns; integração: a vaga da pessoa em todo salvar; corpo de 600 KB → 413 na hora |
| carga2-04 | `numerar` dos itens grava só as linhas que mudam, num `UPDATE … CASE` por lote, como o dos cartões                                                                                                                                                                                    | integração: mover o 1º de 2 000 irmãos → menos de 40 consultas (antes, 2 012), numeração completa                                                                                                      |
| carga2-05 | O `--aplicar` do recálculo em lote lê os planos com `FOR UPDATE` dentro da transação: a segunda execução espera a primeira e não acha mais o que mudar (PDP26, XPL37)                                                                                                                 | integração: duas execuções simultâneas → uma linha de auditoria por plano (antes, duas)                                                                                                                |

Dois testes antigos mudaram junto, porque a regra mudou: em
`planejamento-carga.test.ts`, o caso da XPL31 agora espera 429 também para o
desenho pequeno enquanto a mesma pessoa segura uma vaga (XPL36: todo salvar
ocupa a vaga da pessoa) e, solta a vaga, 200 sem vaga do processo presa; em
`planejamento-contratos.test.ts`, a mensagem nova `propriedadesDesenhoNaoSalvo`
(web2-03) entrou na lista das que não existem no PHP.

### 18.2 Estado final dos requisitos afetados

- **PL41–PL44** (Gantt) — feitos, com a linha "Hoje" no lugar também
  quando o cronograma rola.
- **PL74, PL93–PL95** (etiquetas do quadro e do cartão) — feitos; o teto da
  coluna conta caracteres e a entrada tem teto próprio (XPL34).
- **PL74–PL77** (criar quadro) — feitos, sem impasse em criações simultâneas.
- **PL90, PL99, PL103, PL106** (cartões e colunas) — feitos; criar, mover e
  reordenar ao mesmo tempo não dão 500.
- **PL52, PL53** (mover e reordenar itens) — feitos, com consultas
  proporcionais ao que muda.
- **PL111, PL143** (modelos de diagrama no "Novo diagrama" e na lista) —
  feitos, com as miniaturas guardadas e com teto (XPL35).
- **PL119** (JSON v1: ids) — feito, igual ao PHP também no `\n` final.
- **PL125, PL127, PL129** (salvar, propriedades, salvar como modelo) — feitos;
  qualquer `Content-Type`, mensagem no modal depois de um conflito, vagas e
  teto do corpo (XPL36).
- **PL131** (links dos nós) — feito; nada sai do portal por `//host`.
- **PL145–PL147** (modelos de plano) — feitos, com o teto do custo.
- **PL152–PL155** (recálculo em lote) — feitos, sem auditoria em dobro.
- **PL87–PL90** (quadro pelo teclado e leitor de tela) — feitos (XPL29,
  XPL33, XPL37).

### 18.3 Divergências novas

XPL34 (teto de entrada das etiquetas), XPL35 (miniaturas dos modelos), XPL36
(vagas e teto do salvar como modelo) e XPL37 (defeitos do PHP corrigidos sem
mudar regra), em §6; a XPL7 ganhou o custo dos modelos de plano. Defeitos do
PHP novos: PDP23 a PDP28 (§7).

### 18.4 Rodada final

Com tudo desta rodada no lugar: `pnpm typecheck`, `pnpm lint` e
`pnpm verificar:permkeys` verdes (o `prettier --check` do lint pediu, na
primeira passada, a formatação de 5 arquivos desta rodada; formatados, os
testes de integração do Planejamento rodaram de novo, 52 verdes); `pnpm test` verde — shared 86, diagramas
12 (2 arquivos), db 114, documentos 82 e API 103 arquivos (1 361 casos;
pulados os 12 das medições, que só rodam com a variável própria). A primeira
passada do `pnpm test` pegou 3 casos antigos presos à regra de antes: os
dois testes ajustados em §18.1 e o seg1-02 de `planejamento-carga.test.ts`,
que falhava só porque a vaga do caso anterior ficava presa quando a
asserção dele quebrava; com o ajuste, a segunda passada ficou verde. Os
diferenciais do Planejamento com o PHP 8.4 (`PHP_BIN=/opt/php84/bin/php`):
7 arquivos, 219 casos verdes. `pnpm e2e --workers=2`: **169 de 169 verdes**,
com os 5 de `planejamento-revisao2.spec.ts`. `php
tests/caracterizacao/verificar.php`: os 7 alvos idênticos ao golden
(planejamento com 27 casos e 3 divergências aprovadas; 346 no total).

| Teste novo desta rodada                                    | Casos | O que cobre                                                           |
| ---------------------------------------------------------- | ----: | --------------------------------------------------------------------- |
| `packages/diagramas/test/revisao2.test.ts`                 |     5 | seg2-01, fid2-02, carga2-03 (piso da miniatura)                       |
| `apps/api/test/integracao/planejamento-revisao2.test.ts`   |    13 | seg2-01 a seg2-04, fid2-01, fid2-03, carga2-01 a carga2-05            |
| `apps/api/test/diferencial/planejamento-diagramas.test.ts` |    +2 | fid2-04 (perfil pela versão do binário), fid2-02 (`preg_match` × Zod) |
| `apps/web/e2e/planejamento-revisao2.spec.ts`               |     5 | web2-01 a web2-05                                                     |

## 19. Revisão: correção das correções

Uma verificação independente das rodadas 1 e 2 achou três pontos: um teste
que não pegava a volta do defeito (carga1-02, e a parte 1 do seg1-02), uma
correção pela metade (carga2-03) e uma regressão nova (vc-carga-01). Os três
foram corrigidos, cada um com um teste que falha sem a correção. A prova foi
feita de dois jeitos: (1) reintroduzindo cada defeito no código de agora,
uma mutação por vez, com os testes novos rodando contra ela; (2) rodando os
testes novos contra os fontes da HEAD anterior (`2415194`). Nenhum item mexeu
em `deploy/vps/`. Nenhum defeito do PHP novo.

### 19.1 O que mudou, por item

| Id          | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Teste (falha sem a correção → passa)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| carga1-02   | Só o teste mudou: a correção da rodada 1 funcionava, mas o teste exigia apenas laço < 400 ms depois de lembrar, e o orçamento de 250 ms escondia o redesenho a cada abertura (~300 ms). Agora `miniaturaDoDiagrama` é embrulhada num `vi.fn` (a mesma função) e o teste conta os desenhos e as idas à carga                                                                                                                                                                                                                                                                                                                                                                                                                                               | integração `planejamento-carga.test.ts`: depois de lembrar, duas aberturas da lista sem nenhuma chamada a `carga.miniatura` nem a `miniaturaDoDiagrama`; a lista do desenho largo do carga1-01 não desenha; uma `CargaDiagramas` nova desenha a mesma versão grande uma vez só (outra versão desenha de novo). Mutações: sem a consulta à lembrança na carga → "chamada 2 vezes, esperado 1"; sem o filtro da lista → "miniatura chamada 21 vezes"; as duas juntas (a do verificador) → 2 testes falham                                                                                                                                                                                                                   |
| carga2-03   | O "Salvar como modelo" decide o trabalho pesado pelos bytes de fato lidos: um `preParsing` da rota conta o que passa para o leitor do Fastify (o limite do corpo continua o dele), em vez do cabeçalho `Content-Length`, que vale 0 num corpo em pedaços. A contagem prévia (`contagemPreviaDoModelo`) passou a contar também as conexões que a validação certamente mantém — as que ligam ids de texto válidos dos nós mantidos, até 4 000 (limite inferior: ids gerados e números ficam para a validação) — antes de decodificar como o PHP, validar e codificar; e só vale quando o PHP decodificaria o mesmo JSON (mais níveis que o `json_decode` aceita ou UTF-16 sem par → sem contagem prévia, o desenho gravado é usado, como antes da contagem) | integração `planejamento-revisao3.test.ts`: corpo de ~500 KB em 3 pedaços sem `Content-Length`, processo cheio → 503 com `Retry-After: 5` (antes, 422 depois de decodificar e validar); corpo pequeno em pedaços com o processo cheio → 200; 1 170 conexões → 422 "conexões demais" sem chamar `decodificarJson` nem `validarDiagrama` (antes, chamados); 900 conexões com 850 soltas → contagem 50 e modelo gravado; ids numéricos → contagem 0 e a validação recusa; 401 nós com UTF-16 sem par → sem contagem prévia, 200 (antes, 422 pelo corpo). Mutações: `Content-Length` de volta, sem a recusa prévia das conexões, sem a guarda do UTF-16, conexões contadas sem conferir os ids — cada uma derruba o seu teste |
| vc-carga-01 | A recusa da vaga da pessoa diz o que a segura: `CargaDiagramas` lembra se quem segura é pesado; outro salvamento abaixo do limiar → 429 "Outro salvamento seu ainda está em andamento. Aguarde alguns segundos e tente de novo." (novo); outro diagrama grande → a mensagem de antes. No editor, salvar, "Salvar como novo" e "Salvar como modelo" tratam o 429/503 "ocupado": avisam, esperam o `Retry-After` (de 1 a 30 s, lido pelo cliente da API em `ErroDaApi.esperarSegundos`) e tentam de novo uma vez, com o desenho e a nota na tela. O comentário de `cargaDiagramas.ts` e a XPL36 dizem agora o que o código faz                                                                                                                              | integração `planejamento-revisao3.test.ts`: vaga presa por um salvamento pequeno → salvar e "Salvar como modelo" dão 429 com a mensagem nova; presa por um diagrama grande → a mensagem do diagrama grande; solta, os salvamentos seguintes passam. e2e `planejamento-revisao3.spec.ts`: o primeiro PUT recebe 429 com `Retry-After: 1` → aviso "…tenta de novo em 1 s", segundo PUT depois de ≥ 0,9 s, "Salvo (v2)". Contra o editor de antes: o aviso não aparece (o editor mostrava "Não foi possível salvar") e o teste falha. Mutação no servidor (sempre a mensagem do diagrama grande) → o teste da mensagem falha                                                                                                 |

Um teste antigo mudou junto, porque a regra mudou: em
`planejamento-revisao2.test.ts`, a segunda entrada da mesma pessoa com a vaga
presa por um salvamento pequeno agora devolve `'salvamento'` (antes,
`'pessoa'`, que levava a mensagem do diagrama grande).

### 19.2 Divergências e mensagens

A XPL36 (§6) ganhou a mensagem do salvamento em andamento, a nova tentativa
do editor, os bytes de fato lidos e a contagem prévia das conexões. Duas
mensagens novas em `MENSAGENS_PLANEJAMENTO`: `salvamentoEmAndamento` (na
lista das que não existem no PHP, `planejamento-contratos.test.ts`) e
`salvarDeNovoEm` (o aviso do editor). O cliente da API da web lê o
`Retry-After` das recusas em segundos (`ErroDaApi.esperarSegundos`, null sem
o cabeçalho); nenhuma outra tela muda.

### 19.3 Testes novos

| Teste                                                    | Casos | O que cobre                                                                     |
| -------------------------------------------------------- | ----: | ------------------------------------------------------------------------------- |
| `apps/api/test/integracao/planejamento-carga.test.ts`    |   (4) | carga1-02: desenhos e idas à carga contados (casos existentes, mais rígidos)    |
| `apps/api/test/integracao/planejamento-revisao3.test.ts` |     5 | carga2-03 (bytes lidos, conexões, limite inferior, UTF-16 sem par), vc-carga-01 |
| `apps/web/e2e/planejamento-revisao3.spec.ts`             |     1 | vc-carga-01: o editor tenta de novo depois do `Retry-After`                     |

### 19.4 Rodada final

Com tudo desta etapa no lugar: `pnpm typecheck`, `pnpm lint` e
`pnpm verificar:permkeys` verdes (248 permissões, catálogo em dia). `pnpm
test`: shared 86, diagramas 12, db 114, documentos 82 e API 106 arquivos
(1 378 casos, 12 pulados das medições); os 7 casos de
`medir-documentos.test.ts` falharam só porque o script recusa, de
propósito, um banco cujo nome não tem um segmento de teste (o banco desta
etapa não tem) — rodados de novo, sozinhos, num banco com esse segmento:
7 de 7 verdes; todo o resto verde. `pnpm e2e --workers=2`: 167 verdes, 1
falha e 2 que não rodaram por depender do projeto que falhou; a falha foi o
"admin global" de `nucleo-auditoria.spec.ts`, que espera `login` na primeira
linha da atividade recente e recebeu um `intranet.document_update` gravado no
mesmo instante pelo outro worker (corrida entre testes do núcleo, sem relação
com o Planejamento); o arquivo sozinho (3 de 3) e os 2 do projeto
`modulo-desligado` (2 de 2) passaram em seguida, e o
`planejamento-revisao3.spec.ts` passou na rodada. `php
tests/caracterizacao/verificar.php`: os 7 alvos idênticos ao golden
(planejamento com 27 casos e 3 divergências aprovadas; 346 no total).
Nenhum arquivo de `deploy/vps/` mudou: o ensaio do VPS não foi refeito.

---

## 20. Fechamento: conferência final

Conferência final (23/12/2026), depois da correção das correções (§19):
crítica de completude, correções com teste, rodada limpa numa cópia limpa
do branch e a velocidade do porte (§21).

### 20.1 O que foi comparado

- **O PHP do módulo inteiro** (17 arquivos, 8 531 linhas: as seis páginas,
  `lib.php`, `lib/diagram.php`, `module.php`, `index.php`, os cinco arquivos
  de `assets/planejamento/`, o SQL e `scripts/planejamento-recalcular.php`)
  contra PL1–PL155 (§2), o código novo e os testes: telas, rotas, botões,
  campos, mensagens, permissões, casos de erro. O módulo não tem rotina
  agendada nem e-mail; as notificações (PL49, PL96, PL102) e as exportações
  (papel e PDF do plano, SVG, JSON e PNG do diagrama) já estavam cobertas por
  diferencial, integração e e2e (§16.8).
- **Cada divergência** do §6 e do §15.3 contra o teste que o documento diz
  que a prova — procurado no código dos testes, não só no nome.
- **Os itens de fechamento** da §5 do plano (§20.3) e os documentos
  (`porte-planejamento.md`, `migracao-total.md`, `README.md`,
  `arquitetura.md`; `deploy/vps/README.md` não muda nesta etapa).

### 20.2 Achados e correções

| #   | Achado                                                                                                                                                                                                                                                                                                                                                                                                             | Correção                                                                                                                 | Teste                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| FC1 | **Defeito do porte.** O Drizzle 0.45 embrulha o erro do mysql2 num `DrizzleQueryError` (o código fica em `cause`). O `ehChaveRepetida` de `diagramas.ts` lia o número só no erro de fora: uma versão já gravada adiante (sobra de uma gravação interrompida) dava 500 "Erro ao gravar o diagrama" em vez do 409 "salvo em outra tela" (XPL5), no salvar e no restaurar; e o log da XPL4 saía sem o código do banco | `erroDoBanco()` percorre o `cause` e devolve só o código e o número do MariaDB (nunca a mensagem); usado no 409 e no log | integração `planejamento-fechamento.test.ts` (XPL4 e XPL5): os dois falham no código de antes                                                 |
| FC2 | XPL4 sem teste automático desde a etapa API (§14.4: "exige derrubar o banco no meio")                                                                                                                                                                                                                                                                                                                              | —                                                                                                                        | o mesmo arquivo: um gatilho de teste (`SIGNAL`) faz o INSERT da versão falhar; 500 com a mensagem própria, sem o texto do banco; nada gravado |
| FC3 | XPL22 (capa do layout sanitizada no papel) "sem teste próprio aqui"                                                                                                                                                                                                                                                                                                                                                | —                                                                                                                        | o mesmo arquivo; com a capa crua (mutação conferida e desfeita) o teste falha                                                                 |
| FC4 | XPL11 dizia "e2e: texto com `<script>` aparece escapado", mas nenhum e2e conferia                                                                                                                                                                                                                                                                                                                                  | —                                                                                                                        | e2e `planejamento-fechamento.spec.ts`                                                                                                         |
| FC5 | XPL26, XPL27 e XPL28 (§15.3) sem teste                                                                                                                                                                                                                                                                                                                                                                             | —                                                                                                                        | e2e `planejamento-fechamento.spec.ts`, com o gesto da pessoa (inserir e "Salvar como modelo", digitar o custo e gravar, roda do mouse)        |
| FC6 | O §6 não tinha XPL24 a XPL29 (só no §15.3; o §16.8 apontava para os dois lugares) e XPL34, XPL35 e XPL37 estavam sem a coluna do teste                                                                                                                                                                                                                                                                             | o §6 passa a ter XPL1 a XPL37, cada uma com o teste                                                                      | —                                                                                                                                             |
| FC7 | O seg2-05 (refutado na revisão, rodada 2, "no máximo padrão a confirmar") não estava no documento                                                                                                                                                                                                                                                                                                                  | D10 em §4                                                                                                                | —                                                                                                                                             |
| FC8 | Documentos desatualizados: o sumário parava no §18; o `README.md` só citava `planejamento.spec.ts`; `arquitetura.md` não tinha as telas, o editor nem as vagas dos diagramas; `migracao-total.md` não dizia que a etapa 9 terminou nem como rodar o recálculo antes do D                                                                                                                                           | atualizados                                                                                                              | —                                                                                                                                             |
| FC9 | Teste instável na rodada limpa: o caso do seg2-01 em `packages/diagramas/test/revisao2.test.ts` estourou os 5 s do vitest pelo gabarito quadrático, e o `pnpm -r run test` parou ali (§20.4)                                                                                                                                                                                                                       | teto próprio de 60 s no caso, com o motivo                                                                               | a 2ª rodada limpa, verde                                                                                                                      |

Nenhum defeito novo do PHP. Nenhum defeito do núcleo bloqueou a etapa (o
`erroDoBanco` ficou no módulo; `nucleo/errosBanco.ts` já percorre o `cause`
para a tabela ausente).

### 20.3 Itens de fechamento da §5 do plano

- **Tradutor:** os padrões antigos do módulo estão em §3.5 e em
  `enderecosAntigos.ts`, conferidos contra o próprio código do PHP (47
  casos) e com um e2e que abre cada destino a partir de um aviso (§16.4).
- **Roteiro dos testadores:** [`roteiro-planejamento.md`](roteiro-planejamento.md),
  PLAN-01 a PLAN-18 reescritos para o app, executados por
  `apps/web/e2e-ambiente/planejamento.roteiro.ts` no banco do ambiente de
  testes (§16.3).
- **Colunas lidas e gravadas:** §9, conferida em §16.5; os privilégios por
  coluna das 10 tabelas `plan_*` estão em
  `deploy/vps/mariadb/webapp-privilegios.txt` (§17, carga1-04), com o fluxo
  inteiro feito pelo usuário restrito em `usuario-do-banco.test.ts`.
- **Rotinas:** nenhuma agendada (o PHP não tem cron no módulo). O recálculo
  em lote é um comando do operador, com diferencial PHP × Node no banco
  semeado (§16.2) e trava das linhas (PDP26). Antes do D (PLA2), rodar uma
  vez a prévia e depois `--aplicar` — `node <versão>/api/dist/planejamento-recalcular.js`
  ou o script do PHP, que dão o mesmo resultado.

### 20.4 Rodada limpa final (saída real)

Numa cópia limpa do branch (`git clone` do worktree, `config/config.php`
copiado, sem `node_modules` nem `dist`, bancos recriados,
`pnpm install --frozen-lockfile --offline`); comandos pesados pelo trava da
máquina, como nas etapas anteriores.

| Verificação                                                                        | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`, `pnpm lint`, `pnpm verificar:permkeys`                           | verdes                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `pnpm test`                                                                        | 1ª cópia (`ba33da9`): parou no pacote `@unificar/diagramas` — o caso do seg2-01 estourou os 5 s do vitest pelo gabarito quadrático (FC9, abaixo); 2ª cópia (`84b9824`, com o teto próprio): **verde** — shared 86, diagramas 12, db 114, documentos 82; API 105 arquivos (2 pulados) com 1 369 casos e 12 pulados (as medições)                                                                                                  |
| `pnpm e2e --workers=2`                                                             | 171 verdes, 1 vermelho e 2 que não rodaram: o vermelho é o "admin global" de `nucleo-auditoria.spec.ts`, a corrida entre os dois workers já registrada em §19.4 (espera `login` na primeira linha da atividade e recebe o `intranet.document_update` do outro worker); os 2 são do projeto `modulo-desligado`, que depende dele. Sozinhos: `nucleo-auditoria` 3/3 e `modulo-desligado` 2/2. Os 27 casos do Planejamento passaram |
| Diferenciais do módulo no PHP 8.4 (`PHP_BIN=/opt/php84/bin/php`, `planejamento-*`) | 7 arquivos, 219 verdes                                                                                                                                                                                                                                                                                                                                                                                                           |
| `php tests/caracterizacao/verificar.php` (8.3)                                     | "OK: 7 alvo(s) idênticos ao golden (346 divergência(s) aprovada(s) em excecoes.json)"                                                                                                                                                                                                                                                                                                                                            |
| `php tests/ambiente/testar.php`                                                    | "PASSOU: 199 ok, 0 falha(s)" — o PHP não mudou de comportamento                                                                                                                                                                                                                                                                                                                                                                  |
| `deploy/vps`: `bash -n` e `shellcheck -x`                                          | 12 scripts, 0 falha; `shellcheck` sem aviso                                                                                                                                                                                                                                                                                                                                                                                      |
| Ensaio local do VPS (subir, validar, webapp, e2e, parar, limpar)                   | todos com saída 0; os 27 casos e2e do Planejamento (`planejamento*.spec.ts`) verdes atrás do Nginx do ensaio, com o usuário de banco de produção (os GRANT por coluna de `webapp-privilegios.txt`); rodado de uma cópia do branch fora da pasta de rascunho, que o usuário de deploy não atravessa                                                                                                                               |

**FC9 — teste instável (do porte, só no teste).** O caso "199 mil caracteres
com 49 mil partes distintas" de `packages/diagramas/test/revisao2.test.ts`
mede `listaEtiquetas` (abaixo de 150 ms), mas o gabarito ao lado é escrito
como o `plan_labels_list` do PHP (quadrático, PDP24) e leva alguns segundos;
com a máquina carregada passou dos 5 s padrão, e o `pnpm -r run test` para
no primeiro pacote que falha — o resto da suíte não rodou. O caso ganhou um
teto próprio de 60 s, com o motivo no comentário (commit `84b9824`).

### 20.5 Estado final e o que fica

- **Requisitos:** PL1–PL155 feitos, cada um com teste (§16.8); as
  divergências XPL1–XPL37 estão todas no §6, cada uma com o teste que a
  prova.
- **Para o dono:** os padrões a confirmar D1–D4 e D8–D10 (§4) e os defeitos
  do PHP mantidos por mudarem regra de negócio (PDP6, PDP9, PDP10, PDP11,
  PDP13, PDP14 e PDP18, §7).
- **Para a etapa 11 (preparação da virada):** o recálculo em lote no
  roteiro do D (§20.3); a suíte e2e completa com 2 workers ainda tem testes
  instáveis de outros módulos (a corrida do `nucleo-auditoria`, §19.4).
- **Não medido de novo:** o PDF do plano de 2 000 itens e o editor com 2 000
  nós no navegador (§16.6; a medição do §5 continua valendo).

---

## 21. Velocidade do porte

Números da etapa 9 inteira, para comparar com os portes anteriores
([`porte-documentos.md`](porte-documentos.md#20-velocidade-do-porte), §20;
[`piloto-intranet.md`](piloto-intranet.md#13-velocidade-do-porte), §13; o
núcleo, `porte-nucleo.md` §20, no branch principal) e para conferir a
estimativa do plano ([`migracao-total.md`](migracao-total.md#11-estimativa),
§5 e §11). Mesmo critério: linhas totais e "de código" (sem linha em branco
nem linha só de comentário). Contados na conferência final (23/12/2026) por
um script de rascunho sobre o diff de `webapp/` e `deploy/` desde `9ec2aea`
(o commit de onde o branch saiu): arquivos novos inteiros e, nos alterados,
as linhas acrescentadas; sem o `pnpm-lock.yaml`.

### 21.1 O que foi portado (PHP)

| Parte                                                                                                | Arquivos |    Linhas | De código |
| ---------------------------------------------------------------------------------------------------- | -------: | --------: | --------: |
| Páginas (`M/pages/`: `api`, `boards`, `dashboard`, `diagrams`, `plans`, `templates`)                 |        6 |     3 474 |     3 148 |
| Biblioteca e entrada (`M/lib.php`, `M/lib/diagram.php`, `M/module.php`, `M/index.php`)               |        4 |     1 830 |     1 519 |
| JS e CSS (`A/boards.js`, `A/plans.js`, `A/diagram-editor.js`, `A/diagram-editor.css`, `A/style.css`) |        5 |     2 849 |     2 641 |
| SQL das 10 tabelas (`sql/modules/planejamento.sql`)                                                  |        1 |       284 |       234 |
| Recálculo em lote (`scripts/planejamento-recalcular.php`)                                            |        1 |        94 |        63 |
| **Total portado**                                                                                    |   **17** | **8 531** | **7 605** |

Fora da conta: o motor de papel e PDF, os sanitizadores, o `notificar()`, o
tradutor e a auditoria (núcleo e piloto, usados sem mudança) e o golden
`planejamento.json` (da caracterização).

### 21.2 O que foi escrito (TypeScript, testes e publicação)

| Código                                                                                                                                                  |    Arquivos |     Linhas |  De código |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------: | ---------: | ---------: |
| API (`apps/api/src/modulos/planejamento/`, 12 arquivos; `planejamentoRecalcular.ts` e o comando; alterados: registro de módulos, build, `package.json`) |      13 + 3 |      5 675 |      4 902 |
| Telas e editor (`apps/web/src/paginas/planejamento/`, `estilos/planejamento.css`; alterados: rotas, menus, `api.ts`, `Janela`, `PaginaDoPapel`, marca)  |     25 + 10 |     12 104 |     11 241 |
| Pacote `@unificar/diagramas` (JSON v1, validação, texto canônico, geometria, elementos, SVG; sem o `unicode.gerado.ts`, 24 linhas geradas)              |          15 |      2 730 |      2 192 |
| Contratos Zod e mensagens (`packages/shared/src/planejamento/`)                                                                                         |       8 + 1 |      1 755 |      1 328 |
| Schema Drizzle das 10 tabelas `plan_*`                                                                                                                  |       1 + 1 |        316 |        272 |
| **Total do código**                                                                                                                                     | **62 + 15** | **22 580** | **19 935** |

| Testes                                                                                                                           |    Linhas | De código |
| -------------------------------------------------------------------------------------------------------------------------------- | --------: | --------: |
| Diferenciais contra o PHP (7 arquivos `planejamento-*` e o harness `diferencial/php/planejamento.php`)                           |     3 262 |     2 876 |
| Integração (7 arquivos `planejamento-*` e os casos novos em `usuario-do-banco` e `nucleo-arquivos`)                              |     3 093 |     2 742 |
| Apoio da API (`planejamento.ts`, `planejamentoVolume.ts`; `servidorPhp.ts` e `ambiente.ts` alterados)                            |       590 |       514 |
| Unidade dos pacotes (`diagramas` 2 arquivos, `shared/test/planejamento.test.ts`, as `plan_*` no `schema-confere`)                |       378 |       321 |
| E2E (5 specs `planejamento*`, apoio e contas) e os ajustes de outras specs (a trava do `comTrava`, igual à da etapa 5: +170 −98) |     1 845 |     1 536 |
| Roteiro dos testadores no ambiente (`e2e-ambiente/planejamento.roteiro.ts`)                                                      |       562 |       507 |
| **Total dos testes**                                                                                                             | **9 730** | **8 496** |

Publicação: `deploy/vps/mariadb/webapp-privilegios.txt`, +23 linhas (os
GRANT por coluna das 10 tabelas). Documentos: esta especificação (~2 800
linhas no fechamento) e o roteiro (65).

**Proporções** (linhas de código): **2,6 linhas de TypeScript por linha de
PHP portada** (Documentos parte 1: 1,7; núcleo: 1,8; piloto: 2,9); **1,1 de
testes** (Documentos: 1,8; núcleo: 3,0; piloto: 3,7); **3,7 no total**
(Documentos: 3,5; núcleo: 4,8; piloto: 6,6). O servidor (API, contratos,
schema e o pacote de diagramas: 8 694 de código) dá 1,8 por linha de PHP do
servidor (páginas, biblioteca, SQL e script: 4 964); o que pesa são as telas
e o editor — 11 241 linhas de código para 2 641 de JS/CSS (mais o HTML das
páginas): o editor de 1 560 linhas de JS virou um editor React com teclado,
gaveta no celular, conflito de versão e nova tentativa, e cada tela de
página inteira do PHP virou uma tela com estado (algo por salvar, outra
pessoa no navegador, rede que cai). Os testes pesam menos que no núcleo
porque o papel, o PDF, as notificações e o tradutor já estavam cobertos; o
diferencial do progresso e do desenho usa o golden e o PHP como oráculo com
poucos arquivos e muitos casos por laço.

### 21.3 Testes, por tipo

Os casos do módulo, contados na rodada limpa (os laços que geram um caso
por linha do gabarito ou por endereço entram um a um):

| Tipo                                |  Testes | Onde                                                                                                                                                                                                                                                              |
| ----------------------------------- | ------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unidade                             |      27 | `packages/diagramas` 12 (`diagramas.test.ts` 7, `revisao2.test.ts` 5); `packages/shared/test/planejamento.test.ts` 11; as 10 tabelas `plan_*` no `schema-confere` 4                                                                                               |
| Integração da API                   |      61 | `planejamento-rotas` 31, `planejamento-revisao2` 13, `planejamento-revisao3` 5, `planejamento-carga` 4, `planejamento-numeracao` 4, `planejamento-fechamento` 3 e o caso carga1-04 em `usuario-do-banco`; mais 5 medições que só rodam com `MEDIR_PLANEJAMENTO=1` |
| Diferenciais contra o PHP (8.3/8.4) |     219 | `planejamento-contratos` 106, `planejamento-enderecos` 47, `planejamento-progresso` 31, `planejamento-diagramas` 15, `planejamento-fluxos` 13, `planejamento-listas` 4, `planejamento-recalculo-semeado` 3                                                        |
| E2E (Playwright, build de produção) |      27 | `planejamento.spec.ts` 9, `planejamento-revisao1.spec.ts` 8, `planejamento-revisao2.spec.ts` 5, `planejamento-fechamento.spec.ts` 4, `planejamento-revisao3.spec.ts` 1                                                                                            |
| **Total**                           | **334** |                                                                                                                                                                                                                                                                   |
| Roteiro (fora da suíte)             |      18 | `e2e-ambiente/planejamento.roteiro.ts`, PLAN-01 a PLAN-18 no ambiente de testes (§16.3)                                                                                                                                                                           |

Desses, 29 trazem no próprio nome o id de um achado das revisões ou a
divergência da conferência final (outros ficam num bloco com o id no nome, e
alguns achados ganharam caso num teste que já existia). Na rodada
limpa, o workspace inteiro teve 1 663 casos de Vitest verdes (12 pulados) e
174 de e2e. O piloto teve 353 testes para 3 457 linhas de PHP; Documentos
parte 1, 273 para 6 065; o núcleo, 362 para 4 366; o Planejamento, 334 para
8 531 — menos por linha porque o golden e o PHP como oráculo cobrem o
progresso e o desenho com poucos casos e muitos dados por caso.

### 21.4 Tempo

Relógio pelas datas dos commits do branch (`git log --format='%ci %s'
9ec2aea..HEAD`) e pela criação do branch (22/12, 19:33, no reflog). As
revisões rodaram as quatro lentes em paralelo, na mesma máquina (4 CPUs, duas
vagas para comando pesado) que as revisões e correções de outras frentes; as
janelas abaixo incluem essa espera, que não deu para separar.

| Etapa                                                                  | Quando (UTC)              |      Relógio |
| ---------------------------------------------------------------------- | ------------------------- | -----------: |
| Especificar                                                            | 22/12, 19:33–20:38        |       1 h 05 |
| API                                                                    | 22/12, 20:38–23:48        |       3 h 10 |
| Telas e editor                                                         | 22/12 23:48 – 23/12 03:50 |       4 h 02 |
| Integrar                                                               | 23/12, 03:50–05:28        |       1 h 38 |
| **Construção**                                                         |                           |   **9 h 55** |
| Revisão, rodada 1 (4 lentes), verificação dos achados e correção       | 23/12, 05:28–14:29        |       9 h 01 |
| Revisão, rodada 2, verificação e correção                              | 23/12, 14:29–16:31        |       2 h 02 |
| Verificação independente das correções e correção das correções        | 23/12, 16:31–18:44        |       2 h 13 |
| Conferência final (esta; retomada depois de uma interrupção no começo) | 23/12, 18:44–~19:55       |      ~1 h 10 |
| **Total**                                                              | 22–23/12                  | **~24 h 21** |

Construir levou ~41% do tempo; revisar, verificar e corrigir, ~54%; a
conferência final, ~5% (Documentos parte 1: ~26%, ~65% e ~6%; o núcleo:
~35% e ~65%). A janela da rodada 1 (9 h) é a que mais pesa e a que mais
inclui espera da máquina. As revisões confirmaram 38 defeitos (17 na rodada
1, 18 na rodada 2, 3 na verificação independente) e refutaram 2 (carga1-05 e
seg2-05, este registrado como D10); todos corrigidos com teste. A
conferência final achou 1 defeito de código (FC1), 1 teste instável (FC9),
6 divergências sem teste e 3 pontos de documentação (§20.2).

**Ritmo:** ~8 530 linhas de PHP em ~9 h 55 de construção ≈ **860 linhas por
hora** só construindo (núcleo: ~720; Documentos parte 1: ~1 000, com o motor
do piloto pronto). No **nível 1** do plano (construção, as duas rodadas com
as correções e a conferência final: ~22 h 08) ≈ **385 linhas por hora**; no
**nível 2** (tudo, com a verificação independente e a correção das
correções: ~24 h 21) ≈ **350** (Documentos parte 1: ~352; núcleo: ~250).

**Contra a estimativa** (`migracao-total.md` §5: 8 400 linhas; §11.3, bloco
A a 400–464 linhas por hora): 18 a 21 h no nível 1 e 24 a 28 h no nível 2
(× 1,32). Saiu ~22 h no nível 1 — um pouco acima da faixa, todo o excesso na
janela da rodada 1 — e ~24 h no nível 2, na ponta baixa da faixa. O ritmo do
nível 1 (385) ficou logo abaixo dos 400 que a §11.3 usa para "o chat em tempo
real e o editor de diagramas": para os módulos com editor, a ponta de cima
da faixa do bloco A é a que vale.

### 21.5 O que foi mais caro

1. **Carga num processo só, nos diagramas** (8 achados em três rodadas:
   seg1-02, carga1-01, carga1-02, carga2-01, carga2-03, seg2-01, vc-carga-01
   e o teste do carga1-02): no PHP um laço quadrático derruba só o pedido;
   no Node a quebra de texto, a lista de etiquetas e as miniaturas paravam
   todo mundo. Terminou em vagas por pessoa e por processo, orçamento de
   tempo para as miniaturas, memória das que passam do teto e a nova
   tentativa do editor (XPL31, XPL34 a XPL36).
2. **Telas como SPA** (11 achados: web1-01 a web1-06, web2-01 a web2-05):
   outra pessoa no mesmo navegador com algo por salvar, conflito de versão
   entre abas, foco e teclado na árvore e no quadro, gaveta no celular, a
   linha "Hoje" do Gantt com rolagem, o fantasma do arrasto cancelado.
3. **Fidelidade de bytes** (8 achados: fid1-01 a fid1-04, fid2-01 a
   fid2-04): a tabela do `mb_strwidth`, caracteres contados em code points,
   o `$` do PCRE sem `D`, o `?:` do PHP, o `DECIMAL(12,2)`, o `trim` do JS e
   os próprios diferenciais (normalizador e o perfil do PHP 8.4).
4. **Concorrência na numeração** (5 achados: carga1-03, carga2-02,
   carga2-04, carga2-05, seg2-02): impasses do InnoDB entre mover, reordenar
   e criar, os membros com `DELETE` vazio, uma consulta por irmão; terminou
   em trava do quadro sempre na mesma ordem e `UPDATE … CASE` em lote.
5. **Permissões e privilégios** (seg1-01 e carga1-04): o `.view` da página
   antes da chave da ação, e os GRANT por coluna das 10 tabelas.

### 21.6 O que os portes anteriores barataram

- **O motor de papel e PDF** (piloto e Documentos): o papel do plano com
  capa, layout e PDF (PL64–PL68) saiu na etapa API sem uma linha de PDF
  nova, e a capa passou pelo sanitizador que já existia (XPL22).
- **O núcleo da etapa 1**: `notificar()` com o link no formato antigo e o
  tradutor (XPL1, PL154), a auditoria, os contextos e o `perm` de cada rota;
  nada foi reinventado.
- **A forma de testar**: o harness PHP, o `ServidorPhp` e o golden
  `planejamento.json` deram o progresso e o desenho byte a byte contra o PHP
  8.3 e 8.4 desde a etapa API; as contas por preset, o `vigiar` (console e
  CSP) e a trava `comTrava` com o projeto `modulo-desligado` (da etapa 5,
  copiados sem mudança) serviram ao e2e.
- **A publicação**: o padrão do `usuario-do-banco.test.ts` e dos GRANT por
  coluna (Documentos) transformou a lista de colunas (§9) em privilégios
  numa única correção.
- **As regras escritas na especificação** (§13 do piloto, §20 de
  Documentos: tetos explícitos, ler só as colunas mostradas, comparar o
  mesmo gesto, começar pelo diferencial): não impediram os achados de carga,
  mas cada um virou teto no mesmo padrão (vaga por pessoa, recusa barata,
  `Retry-After`).
