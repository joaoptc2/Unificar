# Porte do módulo Documentos — parte 1 (especificação)

Este documento é a especificação do porte da **parte 1** do módulo
**Documentos** (gestão documental da qualidade) para o app novo: documentos
controlados e não controlados, formulário com arquivo enviado ou escrito no
editor com os layouts do hospital, visualização, download, impressão e PDF,
exportação CSV, fluxo de aprovação, ciência, revisão e validade, exclusão,
versões, a configuração do módulo (setores, usuários por setor, categorias),
as notificações do módulo e o setor em foco.

A **parte 2** — indicadores, planos de ação, modelos de indicador,
importação, análise, `formula.php` e o Dashboard (que mistura documentos e
indicadores) — continua no PHP e não é portada aqui; nada desta parte pode
quebrá-la (§5.4). A rotina `cron/check_expiring.php` também continua no PHP
(§5.2).

> **Migração total (12/12/2026).** O dono decidiu que o PHP e o app novo não
> vão atender juntos em produção: tudo é portado e a troca é feita de uma vez
> ([`migracao-total.md`](migracao-total.md)). Com isso, a parte 2 (incluindo
> agora o aviso automático de vencimento e os e-mails) é a próxima etapa de
> porte e pré-requisito da virada; as seções de convivência deste documento
> (§5, X1, §6.5, §7.4, §15.2, §16) ficam como registro do que foi feito, e o
> que delas sai ou continua está na §6 do plano.

> **Sem prazo de retorno (23/12/2026).** O dono decidiu que não é preciso
> manter o PHP funcionando sobre o que o app grava. O que este documento diz
> sobre gravar como o PHP grava (nomes de arquivo, formatos, links antigos)
> vale até a virada; depois dela o app é o único dono do banco e da pasta,
> e pode mudar o que simplificar ou corrigir defeito, por migração
> versionada quando mexer no esquema. Nada obriga mudar o que já funciona,
> e o app continua lendo os dados e os links antigos
> ([`arquitetura.md`](arquitetura.md), §9; plano, §2).

> **Etapa 2 (23/12/2026).** A parte 2 foi portada
> ([`porte-documentos-parte2.md`](porte-documentos-parte2.md)): o Dashboard,
> os indicadores, os planos de ação e a rotina de vencimento também estão no
> app, e o menu leva a eles por rotas internas. A entrada `/documentos`
> passou a abrir o Dashboard (XI29 da parte 2, que substitui o X16 desta
> parte), e o CSV da lista de documentos ganhou a neutralização de fórmula e
> as aspas da RFC 4180 (notas no fim deste documento).

Etapas desta parte, como no piloto (`piloto-intranet.md`): **especificar**
(este documento, os contratos Zod, o schema Drizzle e as dependências),
implementar a **API**, as **telas**, **integrar** com o PHP vivo,
**publicar** no VPS, revisar, verificar, corrigir e conferir a completude.

Convenções:

- **D**_n_ é um **requisito**: um comportamento observável do PHP atual que o
  porte reproduz. Cada um cita a origem como `arquivo:linha`. Para encurtar,
  `M/` quer dizer `modules/documentos/` (ex.: `M/controllers/documents.php`).
  Os outros caminhos são a partir da raiz do repositório. As linhas são as do
  PHP em `HEAD` (commit `1d1b351`, 10/12/2026), que é a referência — já com as
  correções da semana (§1.3).
- **X**_n_ é uma **divergência deliberada** (§4) — só por segurança ou por
  impossibilidade técnica, cada uma justificada.
- **PD**_n_ é um **defeito do PHP achado no porte** (§11), com a reprodução.
  Defeito do PHP não é corrigido nesta etapa: ou o porte o reproduz (paridade,
  e o PD fica registrado para corrigir nos dois lados juntos, como o R31 e o
  R68 do piloto), ou há uma divergência X que o cita. (Migração total,
  12/12/2026: os PD de paridade passam a ser corrigidos só no app novo — ver
  a nota do §11.)
- "Datas D1, D9–D11" (sem negrito) são os itens de
  `docs/correcoes-datas-producao.md`, não requisitos deste documento.
- Textos entre aspas são exatos (acentos, pontuação, travessões). As
  mensagens estão também em `packages/shared/src/documentos/mensagens.ts`.

---

## 1. Escopo e fontes lidas

### 1.1 O que entra (lido linha a linha)

| Arquivo                                                            |     Linhas | Papel                                                                   |
| ------------------------------------------------------------------ | ---------: | ----------------------------------------------------------------------- |
| `M/module.php`                                                     |        175 | manifesto: permissões, presets, menu, painel de configuração, cron      |
| `M/index.php`                                                      |        106 | roteador `url=página/ação/param`, contexto de setor, erros              |
| `M/admin_panel.php`                                                |         57 | abas do painel na Administração central                                 |
| `M/controllers/documents.php`                                      |        766 | listas, formulário, gravação, papel, download, fluxo, CSV               |
| `M/controllers/admin.php`                                          |        320 | setores, usuários do setor, categorias                                  |
| `M/controllers/notifications.php`                                  |         82 | notificações do módulo e contador                                       |
| `M/controllers/profile.php`                                        |         24 | redirecionamentos e troca de setor (compatibilidade)                    |
| `M/controllers/api.php` (menos `api_indicator_data`)               |         44 | contador, setores, situação                                             |
| `M/controllers/dashboard.php` (só `dashboard_switch_sector`)       |         31 | troca do setor em foco                                                  |
| `M/models/document.php`                                            |        735 | consultas, versões, fluxo, ciência, linha do tempo, categorias          |
| `M/models/sector.php`                                              |        278 | setores, vínculo usuário ↔ setor, escopo de visibilidade                |
| `M/models/notification.php`                                        |         84 | notificações (tabela do núcleo, `module = 'documentos'`)                |
| `M/models/user.php`                                                |         53 | leituras de `users`                                                     |
| `M/includes/{security,session,helpers,mailer,config,db,cache}.php` |        939 | CSRF, upload/download, sessão/setor, formatação, paginação, CSV, e-mail |
| `M/includes/html_sanitizer.php`                                    |         23 | `doc_sanitize_html`, `doc_cover_html_or_empty`                          |
| `M/views/documents/{index,uncontrolled,form,view}.php`             |      1 113 | as quatro telas                                                         |
| `M/views/admin/{sectors,sector_users,categories}.php`              |        446 | as três abas de configuração                                            |
| `M/views/notifications/index.php`                                  |         84 | tela de notificações                                                    |
| `assets/documentos/doc-form.js`                                    |        148 | formulário: origem, layouts, fontes, capa, R31                          |
| `assets/documentos/app.js` (partes usadas)                         |        160 | aviso que some em 5 s, confirmações, contador (órfão)                   |
| `sql/modules/documentos.sql` (tabelas `doc_*` da parte 1)          |        449 | esquema; migrações `004`, `012`, `013`                                  |
| **Total**                                                          | **~5 860** |                                                                         |

Lidos também, por serem chamados: `index.php` (raiz), `localizar.php`,
`core/bootstrap.php` (raízes, uploads, cabeçalhos), `core/helpers.php`
(`core_can`, `core_require`, `core_require_any`, `core_admin_url`),
`core/src/{Perms,Audit,AdminPanel,Layout,Datas}.php`,
`core/controllers/admin.php` (`a=module`), o `Core\DocLayout` e os
sanitizadores já portados no piloto (`packages/documentos`) e
`deploy/vps/php-fpm/unificar.conf` (limites de upload da produção).

### 1.2 O que fica para a parte 2 (não portar, não quebrar)

`M/controllers/{indicators,dashboard,reports}.php` (exceto
`dashboard_switch_sector`), `api_indicator_data`, `M/models/indicator.php`,
`M/includes/{formula,analysis,indicator_templates}.php`,
`M/views/{dashboard,indicators}/*`, `assets/documentos/formula.js` e
`M/models/setting.php` (só os indicadores o usam). A rotina
`M/cron/check_expiring.php` fica no PHP (§5.2).

> **Etapa 0 da migração total (12/12/2026).** A restrição "não quebrar" saiu
> do código: a parte 2 é a etapa 2 do plano e pré-requisito da virada, e o
> app não leva mais ao PHP (o menu deixou de mostrar os itens da parte 2 até
> eles serem portados). Gravar `doc_sectors` e `doc_user_sectors` com
> D106–D110 continua, porque é o comportamento do módulo
> ([`migracao-total.md`](migracao-total.md), §6, item 3).

### 1.3 Correções do PHP desta semana que valem como referência

O comportamento de referência é o do PHP atual. Estas correções já estão
nele e entram no porte como estão (nenhuma é desfeita):

| Correção                                                                       | Onde no PHP                                                                              | Requisitos    |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------- |
| R31 — abrir e salvar sem mexer não cria versão                                 | `assets/documentos/doc-form.js:140-147`, `assets/core/doc-editor.js`                     | D46, D59      |
| R68 — capa entre o cabeçalho e o rodapé                                        | `core/src/DocLayout.php` (porte: `packages/documentos/src/renderizar.ts`)                | D88           |
| Capa vazia (DOC-16) — `<p><br></p>` vale vazio                                 | `M/includes/html_sanitizer.php:12-15`, `M/controllers/documents.php:256-257,405,421,719` | D48, D59, D84 |
| Meses de calendário na próxima revisão (datas D1)                              | `M/controllers/documents.php:683-692`, `core/src/Datas.php:55-64`                        | D47, D49      |
| Validade do ano 0 recusada; anos 1–1899 aceitos (DP-24)                        | `M/controllers/documents.php:731-747,755`                                                | D49, D50      |
| Permissões PM1–PM7 (porte já em `nucleo/permissoes.ts`)                        | `core/src/Perms.php`                                                                     | D2, D5        |
| DP-27/DP-28 (papel), DP-29 (versão a mais uma vez), DP-30 (Dashboard, parte 2) | `docs/notas-da-versao.md`, §7                                                            | D59, D88      |

Sobre "F11" e "F14" citados no pedido desta etapa: nos documentos do
repositório, F11 é um item das **fórmulas dos indicadores** (parte 2) e não
há item F14. As correções de capa que valem para a parte 1 são o R68 e a
capa vazia (DOC-16), acima.

---

## 2. Requisitos

### A. Módulo, acesso, menu e roteador

- **D1** Identidade: slug `documentos`, nome "Documentos", ícone
  `bi-file-earmark-text`, descrição "Gestão documental (controlados e não
  controlados), editor com layouts do hospital, indicadores de qualidade e
  planos de ação (PDCA)." (`M/module.php:21-24`). Já vem do catálogo gerado.
- **D2** Permissões usadas pela parte 1 (`M/module.php:34-97`):
  `documents.{view,create,edit,delete,approve,acknowledge,export}`
  (Visualizar, "Criar (upload ou editor)", Editar, Excluir,
  "Aprovar/Reprovar", "Dar ciência", "Exportar / imprimir PDF"),
  `sectors.{view,create,edit,delete,assign,view_all}` e
  `categories.{view,create,edit,delete}`; `layouts.*` é do cadastro de
  layouts do núcleo, já portado. `dashboard.*`, `indicators.*` e `actions.*`
  são da parte 2. Já no catálogo gerado.
- **D3** Presets `admin` (`*`), `gestor` e `operador` (`M/module.php:101-122`).
  Já no catálogo gerado.
- **D4** Menu lateral, nesta ordem (`M/module.php:127-155`): seção
  "Principal" (só aparece com algum item) com "Dashboard" (`dashboard.view`,
  `bi-speedometer2`, chave `dashboard`), "Documentos controlados"
  (`documents.view`, `bi-folder2-open`, `documents`), "Documentos não
  controlados" (`documents.view`, `bi-archive`, `documents-uncontrolled`),
  "Indicadores" (`indicators.view`, `bi-graph-up`, `indicators`) e "Planos de
  Ação" (`actions.view`, `bi-list-check`, `indicators-actions`); seção
  "Padronização" com "Layouts de documentos" (`layouts.view`,
  `bi-layout-text-window-reverse`, `layouts`, aponta para a Administração).
  O núcleo acrescenta no fim a seção "Configuração" com "Configurações do
  módulo" (`bi-gear`, chave `module-settings`) quando a pessoa alcança alguma
  aba do painel do módulo (admin global, `sectors.view` ou `categories.view`)
  (`core/src/Layout.php:57-72`, `core/src/AdminPanel.php:42-63`,
  `M/module.php:158-169`).
- **D5** Acesso ao módulo (`index.php:63-90`, raiz): módulo desativado → 404
  "Módulo não encontrado ou desativado."; sem login → entrada; troca de senha
  obrigatória antes; sem nenhuma permissão no módulo → 403 "Você não tem
  acesso a este módulo. Solicite ao administrador.". Ação sem a permissão →
  403 "Você não tem permissão para esta ação. Solicite ao administrador."
  (`core/src/Perms.php:269-277`).
- **D6** Roteador (`M/index.php:35-105`): `url=página/ação/param`, página
  padrão `dashboard`, hífen vira sublinhado na página e na ação; páginas
  `documents`, `dashboard`, `indicators`, `notifications`, `admin`, `profile`,
  `api`, `reports`; página ou ação desconhecida → 404 "Página não encontrada
  neste módulo."; `logout` → núcleo; exceção não tratada → 500 com o texto
  "Ocorreu um erro interno. Tente novamente ou contate o administrador.".
- **D7** Toda ação que grava exige POST e o token CSRF (aceita
  `_csrf_token`, `csrf_token` ou o cabeçalho `X-CSRF-TOKEN`); token inválido →
  403 "Token CSRF inválido. Recarregue a página e tente novamente."; GET numa
  ação de gravação só redireciona (`M/includes/security.php:28-33` e o
  `if (!is_post())` de cada ação).
- **D8** Avisos (flash) do módulo: tipos sucesso, erro, info e aviso, guardados
  na sessão e mostrados uma vez no topo da tela seguinte, com ícone
  (`check-circle`, `exclamation-circle`, `info-circle`,
  `exclamation-triangle`), botão de fechar e fechamento sozinho em **5 s**
  (`M/includes/session.php:100-112`, `M/includes/helpers.php:73-85`,
  `assets/documentos/app.js:8-18`). Erros de validação vêm juntos num aviso só,
  um por linha.
- **D9** Confirmação antes das ações destrutivas (`data-confirm`), com os
  textos de cada tela (`assets/documentos/app.js:70-89`).
- **D10** Título da aba e item ativo do menu por tela (`page_title`,
  `menu_key`; `M/includes/helpers.php:56-67`).

### B. Setores: escopo de visibilidade e setor em foco

- **D11** Escopo do usuário: admin global ou `sectors.view_all` → todos os
  setores; senão, só os setores em que ele está incluído
  (`doc_user_sectors`), contados só os ativos, não excluídos e da unidade da
  sessão (`M/models/sector.php:157-174,199-217`).
- **D12** Documento sem setor (`sector_id` nulo) é institucional e aparece
  para todos; com setor, só para quem tem o setor no escopo
  (`M/models/sector.php:226-231`). Isso vale para listas, CSV, visualização,
  edição, download, papel e fluxo (`M/models/document.php:109-125`).
- **D13** Filtro das consultas com o setor em foco
  (`M/models/sector.php:241-267`): escopo total → foco > 0 filtra
  `sector_id = foco` (sem os institucionais), sem foco não filtra; escopo
  restrito → foco fora do escopo não devolve nada, foco no escopo filtra
  `sector_id = foco`, sem foco filtra `sector_id IN (escopo) OR sector_id IS
NULL`, e escopo vazio filtra só `sector_id IS NULL`.
- **D14** Setores oferecidos nas telas (seletor e formulário): ativos, não
  excluídos, da unidade, ordem pelo nome, filtrados pelo escopo
  (`M/models/sector.php:29-40,273-278`).
- **D15** Setor em foco guardado na sessão (0 = todos), revalidado a cada
  pedido do módulo: setor inexistente, inativo, de outra unidade ou fora do
  escopo volta o foco a 0 (`M/includes/session.php:65-96`,
  `M/index.php:30-32`).
- **D16** Seletor no topo de todas as telas do módulo, menos as do painel de
  configuração (`M/includes/helpers.php:106-143,166-171`): rótulo "Setor em
  foco:"; opção 0 "Todos os setores" (escopo total) ou "Todos os meus setores";
  opções "nome (código)"; troca ao escolher (sem botão; "Aplicar" sem
  JavaScript); ao lado, conforme o caso: selo "Filtrando por: <nome>", "Sem
  filtro de setor" (escopo total, sem foco), "Você não está incluído em nenhum
  setor — peça ao administrador para incluí-lo" (restrito, sem setores) ou
  "<n> setor(es) atribuído(s) a você".
- **D17** Troca do foco (`M/controllers/dashboard.php:124-154`; o caminho
  antigo `profile/switch-sector` faz o mesmo, `M/controllers/profile.php:21-24`):
  POST com CSRF; `sector_id` > 0 tem de ser ativo, da unidade e do escopo,
  senão aviso de erro "Setor não encontrado ou inativo." (o mesmo texto para
  setor inexistente e fora do escopo, de propósito) e foco 0; auditoria
  `sector_context_switch` com `sector_id=<foco gravado>` (também no caso de
  erro, com 0); volta ao `return` se for caminho interno
  (`^/(?![/\\])[^\r\n\\]*$`), senão ao Dashboard.
- **D18** `api/sectors`: JSON `{current, sectors: [{id, name, code}]}` com os
  setores do escopo; sem login → 401 `{"error":"Não autenticado"}`
  (`M/controllers/api.php:44-55`).

### C. Listas

- **D19** Controlados (`M/controllers/documents.php:18-54`,
  `M/models/document.php:43-107`): exige `documents.view`; filtros `filter`
  (`all`, `valid`, `expiring`, `expired`, `review_pending`; outro valor não
  filtra), `search` (`clean()`), `category` (igualdade exata) e `status`
  (qualquer texto não vazio filtra `status = ?`); da unidade, não excluídos,
  `is_controlled = 1`, escopo e foco (D13).
- **D20** Busca: `LIKE '%texto%'` em título, responsável, categoria e código,
  sem escapar `%` e `_` (curingas valem); a collation `utf8mb4_unicode_ci`
  ignora maiúsculas e acentos (`M/models/document.php:73-77`).
- **D21** Filtros de validade (`M/models/document.php:56-66`,
  `M/includes/config.php:49`): vencidos = validade < hoje; vencendo = validade
  entre hoje e hoje + 30 dias; válidos = validade > hoje + 30 dias (sem validade
  fica fora); revisão pendente = próxima revisão ≤ hoje. Os 30 dias são fixos
  (`NOTIFY_DAYS_BEFORE`), não o "aviso prévio" do documento.
- **D22** Ordem: controlados por "sem validade por último", validade
  crescente, título; não controlados por título (`M/models/document.php:97-99`).
- **D23** Paginação de 20 (`M/includes/helpers.php:278-339`,
  `M/includes/config.php:52`): `page` lido como `(int)`, menor que 1 vira 1,
  maior que o total de páginas vira a última; controles «, 1, …, atual ± 2, …,
  última, », preservando os demais parâmetros; só aparecem com mais de uma
  página.
- **D24** Opções de categoria do filtro: categorias distintas, não vazias, dos
  documentos não excluídos daquele tipo, em ordem alfabética — sem o filtro de
  setor (`M/models/document.php:127-136`; PD14).
- **D25** Tela dos controlados (`M/views/documents/index.php:13-31`): título
  "Documentos controlados" (`bi-folder2-open`); botão "CSV" (com
  `documents.export`) levando os filtros da tela; "Novo documento" (com
  `documents.create`); texto "Documentos com controle de validade, revisão
  periódica, aprovação e ciência. Os documentos apenas armazenados ficam em
  Documentos não controlados." com o link.
- **D26** Filtros na tela (`M/views/documents/index.php:33-80`): Validade
  (Todos, Válidos, Vencendo, Vencidos, Revisão pendente), Status (Todos,
  Rascunho, Em revisão, Aprovado, Arquivado), Categoria (Todas + D24), Buscar
  (placeholder "Título, código, responsável...") e o botão "Filtrar".
- **D27** Colunas dos controlados (`M/views/documents/index.php:95-151`,
  `M/includes/helpers.php:343-376`): **Documento** (ícone
  `bi-file-earmark-richtext` com o título "Escrito no sistema" para o editor,
  ou o ícone da extensão; título com link para a visualização; código; "vN");
  **Categoria** (selo); **Setor** (nome ou "—"); **Validade** (dd/mm/aaaa ou
  "—"); **Status** (selo Rascunho / Em revisão / Aprovado / Vencido /
  Arquivado); **Situação** (selo pela contagem de dias: "Sem validade",
  "Vencido há N dias", "Vence hoje", "Vence em N dias" até 30, "Válido (N
  dias)"; vermelho, amarelo, verde ou claro); **Ações** (Ver; Editar com
  `documents.edit`; "Imprimir / PDF" em nova aba para o editor, senão
  "Baixar" quando há arquivo). Os dias são de calendário, no fuso de São Paulo.
- **D28** Lista vazia (também por filtro): "Nenhum documento controlado
  encontrado." — com " no setor em foco" antes do ponto quando há foco — e o
  botão "Cadastrar" (`documents.create`); rodapé "Total: N" e paginação só com
  itens (`M/views/documents/index.php:84-93,158-163`).
- **D29** Não controlados (`M/controllers/documents.php:56-88`,
  `M/views/documents/uncontrolled.php:1-53`): `documents.view`; só `search` e
  `category`; título "Documentos não controlados" (`bi-archive`); "CSV" com
  `type=uncontrolled`; "Novo documento" já no tipo não controlado; texto
  "Documentos apenas armazenados para acesso fácil (manuais, materiais de
  apoio, formulários, comunicados): sem validade, sem fluxo de aprovação e sem
  avisos de vencimento.".
- **D30** Colunas dos não controlados (`M/views/documents/uncontrolled.php:68-136`):
  **Documento** (ícone, título, código e as observações numa linha cortada);
  **Categoria**; **Setor**; **Responsável** (ou "—"); **Origem** ("Editor · vN"
  ou a extensão em maiúsculas, "ARQUIVO" sem extensão); **Atualizado**
  (dd/mm/aaaa hh:mm); **Ações** (Ver, Editar, Imprimir/PDF ou Baixar e
  "Remover" com `documents.delete` e a confirmação "Remover este
  documento?"). Vazio: "Nenhum documento não controlado encontrado[ no setor
  em foco]." e "Cadastrar" (`M/views/documents/uncontrolled.php:57-66`).

### D. Exportação CSV

- **D31** `documents/export` (`M/controllers/documents.php:592-606`): exige
  `documents.export`; lê `filter`, `search`, `category` e `type`
  (`uncontrolled` → não controlados; qualquer outro → controlados); **o filtro
  de status da tela é ignorado** (PD5); até 10 000 linhas, na ordem da lista,
  com escopo e foco.
- **D32** Colunas (`M/controllers/documents.php:607-627`): Código, Título,
  Categoria, Setor, Responsável; só nos controlados: Validade (dd/mm/aaaa ou
  "—"), Status (o valor gravado: `approved`, `pending_review`...), Situação
  ("Sem validade" ou o rótulo de D27); depois Origem ("Editor"/"Arquivo"),
  Arquivo (nome original), Versão ("vN"), "Cadastrado em" (dd/mm/aaaa hh:mm).
- **D33** Formato (`M/includes/helpers.php:257-274`): BOM UTF-8, separador
  `;`, aspas `"`, escape `\` (o `fputcsv` do PHP: campo entre aspas quando tem
  separador, aspas, barra invertida, quebra de linha, tabulação ou espaço);
  cabeçalho = as chaves da primeira linha; sem linhas, o arquivo tem o BOM e
  uma linha vazia. Nome `documentos_controlados_AAAAMMDD_HHMMSS.csv` ou
  `documentos_nao_controlados_...` (hora de São Paulo); `Content-Type:
text/csv; charset=utf-8`, `attachment`.
- **D34** Auditoria `documents_exported` com `count=N, type=<type>` (`type` é o
  texto recebido; sem ele, `controlled`) (`M/controllers/documents.php:628`).
- **D35** Falha do banco → aviso "Erro ao exportar." e volta à lista do tipo
  (`M/controllers/documents.php:602-606`).

### E. Formulário

- **D36** Novo documento (`M/controllers/documents.php:118-140`): exige
  `documents.create`; `type=uncontrolled` → não controlado, qualquer outro →
  controlado; título da tela "Novo documento controlado" ou "Novo documento
  não controlado".
- **D37** Editar (`M/controllers/documents.php:142-156`): exige
  `documents.edit`; documento inexistente ou fora do escopo → aviso
  "Documento não encontrado." e volta aos controlados; título "Editar
  documento"; o tipo segue o do documento.
- **D38** Cabeçalho (`M/views/documents/form.php:23-54`): "Editar documento" ou
  "Novo documento" com o selo "Controlado"/"Não controlado"; no novo, os
  botões "Controlado" e "Não controlado" trocam o tipo; "Voltar" para a lista
  do tipo; no não controlado, o quadro "Documento não controlado: apenas
  armazenado para acesso fácil — sem validade obrigatória, sem fluxo de
  aprovação/revisão e sem avisos de vencimento.".
- **D39** Campos, nesta ordem (`M/views/documents/form.php:67-181`): Código
  (placeholder "POP-UTI-001"); Título* ("Ex: Alvará de Funcionamento");
  Categoria* (lista das categorias ativas, ordem `sort_order` e nome, primeira
  opção "Selecione...", e a categoria gravada como opção extra quando não está
  na lista; sem categoria ativa nenhuma, campo de texto com as sugestões
  Políticas, Protocolos Clínicos, POPs, Manuais, Contratos, Alvarás e Licenças,
  Certificações, Outros); Setor ("— Sem setor —" + D14; no novo, pré-escolhido o setor em foco —
  e, trocado o "Setor em foco:" com o formulário novo aberto, o PHP recarrega a
  tela com o foco novo pré-escolhido; o app novo leva o campo junto sem
  recarregar, enquanto a pessoa não escolheu um setor ali, e guarda o que já
  foi digitado (fid-07); na
  edição, o do documento — mas o documento institucional, sem setor, vem no
  PHP com o setor em foco pré-escolhido, e salvar sem mexer o move para ele:
  PD23; no app novo vem "— Sem setor —", X20); Responsável; só nos controlados:
  Órgão emissor ("ANVISA, MS, etc"), Validade* (data), Aviso prévio (dias)
  (1–365, padrão 30), Revisão a cada N meses (1–60 na tela, padrão 12), Base
  legal / normativa; Confidencialidade (Interno, Público, Restrito,
  Confidencial; padrão Interno); Observações.
- **D40** Conteúdo (`M/views/documents/form.php:183-210`): escolha "Enviar
  arquivo" ou "Escrever no sistema" (desabilitada sem layout de página
  ativo — e o campo desabilitado não vai no POST: editar documento do editor
  sem layout ativo dá "Envie o arquivo do documento." nos dois lados,
  fid-08); o arquivo aceita `.pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.txt`,
  com a ajuda "Máx: 50 MB — PDF, Word, Excel, imagens ou texto."; na edição,
  "Atual: <nome do arquivo>".
- **D41** Editor (`M/views/documents/form.php:212-268`,
  `M/controllers/documents.php:98-116`, `assets/documentos/doc-form.js`):
  "Layout de página (papel timbrado)" com os layouts ativos de página
  (`page`/`both`), rótulo "nome — tamanho paisagem|retrato", pré-escolhido o
  do documento, senão o padrão, senão o primeiro; "Fonte do texto" e
  "Tamanho" com as listas do layout (trocar de layout recarrega as listas,
  mantendo a escolha quando ela existe no novo); "Capa (opcional)" ("Sem capa"
  - layouts ativos `cover`/`both`); "Conteúdo da capa" só com capa escolhida,
    com as variáveis `{{titulo}} {{codigo}} {{setor}} {{autor}} {{data}}
{{versao}} {{subtitulo}} {{org}} {{logo}}` e o placeholder "Conteúdo da capa
    (título, código, setor...). Deixe vazio para usar o modelo de capa do
    layout."; "Texto do documento"; sem layout ativo, o aviso "Nenhum layout de
    página ativo. Cadastre um em Administração › Padronização › Layouts de
    documentos." com o link.
- **D42** Na edição, "Notas da alteração" (placeholder "Ex: Renovação do
  alvará, atualização do protocolo") e a ajuda "Ao alterar arquivo, conteúdo,
  layout, fonte, título ou validade, a versão anterior é guardada
  automaticamente (vN → vN+1)." (`M/views/documents/form.php:270-277`).
- **D43** Só no novo controlado, "Status inicial": Rascunho, "Enviar para
  revisão" e, com `documents.approve`, "Aprovado (publicar direto)"; padrão
  Aprovado com a permissão, senão "Enviar para revisão"; ajuda "Você pode
  publicar direto ou deixar para aprovação." ou "A publicação depende da
  aprovação de um gestor." (`M/views/documents/form.php:283-300`).
- **D44** Quadro "Como funciona" e os botões "Atualizar"/"Cadastrar" e
  "Cancelar" (`M/views/documents/form.php:302-318`).
- **D45** O editor é o compartilhado (Quill 2.0.3 + `doc-editor.js`), com as
  correções do piloto (barra com "Padrão", nomes em português, fontes de nome
  composto, colar do Word/Docs); no app novo, o componente do piloto
  (`apps/web/src/componentes/editor`).
- **D46** Ao enviar, o HTML gravado é o que a próxima abertura monta
  (`DocEditor.html`, R31); capa sem capa escolhida vai vazia
  (`assets/documentos/doc-form.js:140-147`).

### F. Coleta, validação e gravação (criar)

- **D47** Coleta (`M/controllers/documents.php:644-692`): `is_controlled` =
  1 só se `(int)` do campo for 1 (padrão 1); origem `editor` só com o texto
  exato `editor`, senão `upload`; setor: `(int)`, 0 → nenhum; tem de existir,
  estar ativo, ser da unidade e do escopo, senão fica sem setor (PD3);
  título, categoria, responsável e observações por `clean()` (remove
  caracteres de controle, menos tabulação e quebras, e apara); validade (só
  controlado; texto aparado como veio); aviso = `max(1, min(365, (int) ?: 30))`;
  status do controlado = o enviado (padrão `approved`), fora de
  `draft`/`pending_review`/`approved` vira `approved`, e `approved` sem
  `documents.approve` vira `pending_review` (não controlado: sempre
  `approved`); código, órgão emissor e base legal por `clean()`, vazio → nulo;
  confidencialidade fora da lista → `internal`; intervalo de revisão =
  `max(1, (int) ?: 12)`, sem teto no servidor; próxima revisão = validade
  normalizada (D49) + intervalo em meses de calendário
  (`Core\Datas::somarMeses`: dia que não existe no mês de destino fica no
  último dia dele), só no controlado com validade válida.
- **D48** Editor (`M/controllers/documents.php:694-726`): layout pelo id
  quando existe e está ativo, senão o layout padrão (`findOrDefault`); capa
  pelo id quando existe, está ativa e é `cover`/`both`, senão nenhuma; fonte e
  tamanho fora das listas do layout viram vazios; conteúdo e capa passam pelo
  sanitizador (`Core\HtmlSanitizer`); capa só com layout de capa, e capa sem
  texto nem imagem vale vazia (nulo); fonte/tamanho vazios ficam com o padrão
  do layout (ou nulo). Arquivo enviado: os campos do editor ficam nulos.
- **D49** Validade aceita (`M/controllers/documents.php:742-747`,
  `core/src/Datas.php:44-49`): o texto passa pelo `strtotime`, vira
  `AAAA-MM-DD` e precisa ser dia de calendário com ano ≥ 1. O ano de 1 a 1899
  (ano digitado com 2 dígitos, "0027") continua aceito (DP-24); o ano 0 é
  recusado. (O que o porte aceita está em X5.)
- **D50** Validação, nesta ordem (`M/controllers/documents.php:749-766`):
  "Título é obrigatório." (vazio pelo `empty()`, que também recusa "0");
  "Categoria é obrigatória."; controlado sem validade: "Data de validade é
  obrigatória para documentos controlados."; validade inválida: "Data de
  validade inválida."; editor sem texto e sem imagem: "Escreva o conteúdo do
  documento."; editor sem layout: "Nenhum layout de documento ativo —
  cadastre um em Administração > Padronização > Layouts de documentos.".
- **D51** Arquivo na criação (`M/controllers/documents.php:168-181`): com
  origem "arquivo" e arquivo recebido sem erro → validação (D66), e se passar
  → gravação no disco (D68; falha → "Erro ao salvar o arquivo."); sem arquivo
  (ou com erro de envio) num **não controlado** → "Envie um arquivo ou
  escreva o documento no sistema."; num **controlado**, sem arquivo é aceito
  (inclusive quando o arquivo foi descartado por tamanho: PD7).
- **D52** Com erros: aviso de erro com todas as mensagens e volta ao
  formulário novo do mesmo tipo, que reabre vazio (`M/controllers/documents.php:183-186`;
  ver X9).
- **D53** Gravação (`M/models/document.php:146-177`): `INSERT` em
  `doc_documents` com unidade, título, categoria, responsável, validade (vazia
  → nula), aviso, observações, os dados do arquivo (nome original, nome
  salvo, tamanho, extensão, MIME), `created_by` e as colunas presentes entre
  status, código, órgão, base legal, confidencialidade, intervalo, próxima
  revisão, setor, controlado, origem, conteúdo, capa, layouts, fonte e
  tamanho; `created_at`/`updated_at` = agora. Linha do tempo `created`
  (`to_status`, versão 1, ciclo 1, "Documento cadastrado", quem criou).
- **D54** Sucesso: auditoria `document_created` com `id=N, title=<título>,
controlled=0|1, source=upload|editor`; aviso "Documento cadastrado com
  sucesso!"; vai para a visualização. Falha do banco: "Erro ao salvar
  documento." e volta ao formulário (`M/controllers/documents.php:188-197`; o
  arquivo já gravado fica no disco: PD4).

### G. Edição e versões

- **D55** Gravar a edição (`M/controllers/documents.php:200-214`): exige
  `documents.edit`; documento do id do formulário, no escopo, senão
  "Documento não encontrado." e volta aos controlados.
- **D56** O tipo não muda; no não controlado o status fica `approved`, sem
  validade e sem próxima revisão; no controlado o status não muda pelo
  formulário (`M/controllers/documents.php:216-225`).
- **D57** Arquivo na edição (`M/controllers/documents.php:228-240`): só com
  origem "arquivo" e arquivo recebido sem erro, com a mesma validação; trocar
  de "editor" para "arquivo" sem mandar arquivo, num documento que não tem
  arquivo, → "Envie o arquivo do documento.".
- **D58** Com erros: aviso de erro e volta à edição
  (`M/controllers/documents.php:242-245`).
- **D59** Há versão nova quando (`M/controllers/documents.php:248-260`): veio
  arquivo novo; a validade (como texto) mudou; o título mudou; a origem
  mudou; ou, no editor, mudou o conteúdo, a capa (a gravada como
  `<p><br></p>` antes da correção vale vazia), o layout, o layout da capa, a
  fonte ou o tamanho (comparação como texto, depois do sanitizador; um
  documento antigo pode ganhar uma versão a mais na primeira vez — DP-29).
  Mudar só categoria, responsável, setor, código, observações, órgão, base
  legal, confidencialidade, aviso ou intervalo **não** cria versão.
- **D60** Com versão nova (`M/models/document.php:437-478`): guarda o estado
  anterior em `doc_document_versions` (número = versão atual; arquivo, editor,
  validade, notas, quem e quando; `ON DUPLICATE KEY UPDATE` sobrescreve uma
  linha com o mesmo número), soma 1 em `current_version`, grava na linha do
  tempo `version` ("Nova versão do documento (vN)") e redefine a ciência
  (D98, motivo "nova versão do documento (vN)").
- **D61** Atualização (`M/models/document.php:183-274`): grava os campos
  básicos, o arquivo novo (ou limpa os dados do arquivo quando a origem é o
  editor), as colunas presentes e `updated_at`; lê o "antes" (já com a versão
  somada) e, se algum campo rastreado mudou, grava na linha do tempo
  `updated` com o status anterior nos dois lados, a versão atual, "Documento
  editado: <rótulos>" e os detalhes `{rótulo: {de, para}}` (textos cortados em
  120 caracteres; conteúdo, capa e observações como "N caracteres"; arquivo
  como de "<nome>" para "novo arquivo enviado"). Rótulos: Título, Categoria,
  Responsável, Validade, Aviso (dias), Observações, Setor, Código,
  Confidencialidade, Intervalo de revisão, Órgão emissor, Base legal,
  Controlado, Conteúdo do documento, Capa, Layout, Layout da capa, Fonte,
  Tamanho da fonte.
- **D62** Notas da versão = `clean(version_notes)`
  (`M/controllers/documents.php:248`).
- **D63** Resultado (`M/controllers/documents.php:266-274`): auditoria
  `document_updated` com `id=N, title=<título>` e `, new_version` quando houve
  versão; aviso "Documento atualizado com sucesso!" mais " Nova versão
  registrada." quando houve; falha → "Erro ao atualizar documento."; volta
  sempre à visualização.
- **D64** A edição recalcula a próxima revisão a partir da validade (D47),
  sobrescrevendo a data que "Marcar como revisado" ou a aprovação tinham
  posto (`M/models/document.php:245-250`).
- **D65** Versões listadas da mais nova para a mais antiga, com o nome de quem
  gravou (`M/models/document.php:480-488`).

### H. Upload, arquivo no disco e download

- **D66** Validação do arquivo (`M/includes/security.php:83-113`,
  `M/includes/config.php:35-46`): erro de envio → só "Erro no envio do arquivo
  (código N)."; maior que 50 MB → "Arquivo excede o tamanho máximo permitido
  (50 MB)."; extensão (minúsculas, a partir do último ponto do nome) fora de
  pdf, doc, docx, xls, xlsx, jpg, jpeg, png, txt → "Tipo de arquivo não
  permitido (<ext>)."; MIME **real** (libmagic, `finfo`) detectado e fora da
  lista de MIMEs aceitos → "Tipo MIME do arquivo não é permitido (<mime>).".
  Extensão e MIME são conferidos **separadamente**: um PDF com nome `.docx`
  passa (MIME `application/pdf` aceito) e é gravado com extensão `docx` e
  MIME `application/pdf`; um HTML com nome `.txt` (`text/html`), um `.docx`
  que o libmagic lê como `application/octet-stream` (PD13) e um arquivo vazio
  (`application/x-empty`) são recusados.
- **D67** Limites da produção (`deploy/vps/php-fpm/unificar.conf:78-80`):
  `upload_max_filesize = 50M` e `post_max_size = 55M`. Arquivo acima de 50 MB
  chega com o código de erro 1 e é **ignorado em silêncio** (D51; PD7; a
  mensagem de D66 nunca aparece); pedido acima de 55 MB chega vazio e cai no
  CSRF (D7).
- **D68** Gravação no disco (`M/includes/security.php:119-150`,
  `M/includes/config.php:30-32`): nome `uniqid('doc_', true)` + `.` + extensão
  (ex.: `doc_6b1b4481708519.70097697.pdf`: `doc_` + 13 hexadecimais + 1
  dígito + `.` + 8 dígitos); pasta
  `uploads/documentos/hospital_<unidade da sessão>/` (criada com 0755);
  grava `file_name` = nome original como veio, `file_path` = só o nome salvo,
  `file_size` = bytes do envio, `file_type` = extensão, `mime_type` = MIME real
  (ou o do navegador, se o libmagic não disser nada).
- **D69** Download (`M/controllers/documents.php:344-362`): `documents.view`;
  documento no escopo; documento do editor → vai para o papel; sem documento
  ou sem arquivo → "Arquivo não encontrado." e volta aos controlados; arquivo
  = pasta da unidade da sessão + `basename(file_path)`; MIME gravado ou
  `application/octet-stream`; auditoria `document_downloaded` (`id=N`) antes
  do envio, mesmo que o arquivo falte no disco.
- **D70** Envio (`M/includes/security.php:161-199`, `core/bootstrap.php:380`):
  o caminho real tem de estar dentro de `uploads/documentos`, senão 404
  "Arquivo não encontrado." (texto puro); ilegível → 404 "Arquivo não
  acessível."; cabeçalhos `Content-Type` (o MIME), `Content-Disposition:
attachment; filename="<basename do nome original>"` (UTF-8 cru, aspas sem
  escape: PD17), `Content-Length`, `Cache-Control: private, must-revalidate`,
  `Pragma: private` e `X-Content-Type-Options: nosniff`; envio em blocos de
  8 KB, sem guardar o arquivo na memória.
- **D71** Download de versão (`M/controllers/documents.php:364-382`):
  `documents.view`; documento no escopo; versão pelo id **e** pelo documento;
  versão sem arquivo e com conteúdo do editor → papel daquela versão; sem
  versão ou sem arquivo → "Versão não encontrada." e volta à visualização;
  auditoria `document_version_downloaded` (`doc=N, version=V`); nome = nome
  original ou o salvo; MIME da versão.
- **D72** A exclusão é lógica: não apaga arquivo, versões, ciências nem
  linha do tempo (`M/models/document.php:276-282`). Nenhuma ação apaga arquivo
  do disco.

### I. Visualização

- **D73** `documents/view` (`M/controllers/documents.php:300-342`):
  `documents.view`; inexistente ou fora do escopo → "Documento não
  encontrado." e volta aos controlados; título da aba = título do documento.
- **D74** Cabeçalho (`M/views/documents/view.php:21-47`): código (pequeno),
  ícone (editor ou arquivo) e título; botões "Imprimir / PDF" (editor, nova
  aba, sem impressão automática) ou "Baixar" (com arquivo), "Editar"
  (`documents.edit`) e "Voltar" (lista do tipo).
- **D75** Selos (`M/views/documents/view.php:49-66`): "Controlado"/"Não
  controlado"; nos controlados, o status e a situação (D27); a
  confidencialidade com ícone (Público `bi-globe`, Interno `bi-building`,
  Restrito `bi-lock`, Confidencial `bi-shield-lock`); "Escrito no sistema" ou
  "Arquivo enviado"; "Revisão pendente" quando controlado e a próxima revisão
  é hoje ou antes.
- **D76** Quadro "Informações" (`M/views/documents/view.php:68-129`):
  Categoria; Setor (ou "—"); Responsável (ou "—"); nos controlados, Órgão
  emissor e Base legal quando preenchidos, Validade com "(aviso N dias
  antes)", Próxima revisão com "(a cada N meses)" quando houver, "Aprovado
  por <nome> em dd/mm/aaaa hh:mm" quando houver; no editor, "Layout / fonte":
  nome do layout (ou "Layout padrão" quando não existe mais), " · capa:
  <nome>" e " · <fonte> <tamanho>"; "Cadastrado por <nome ou —> em ...";
  "Atualizado em ..."; Observações (com as quebras de linha) quando houver.
- **D77** No editor, o cartão "Pré-visualização (vN)" com "Abrir para
  imprimir / PDF" e o papel num iframe (`M/views/documents/view.php:132-145`).
- **D78** Ciência, só nos controlados (`M/views/documents/view.php:147-244`):
  "Ciência do documento", selo "ciclo N" (título "As confirmações valem para o
  ciclo atual; mudar o status abre um ciclo novo"), "N leitura(s) neste
  ciclo"; botão "Confirmar que li este documento" para quem tem
  `documents.acknowledge` e ainda não confirmou no ciclo, ou "Você já
  confirmou ciência deste documento."; com redefinição gravada, "As
  confirmações foram redefinidas em dd/mm/aaaa hh:mm — o documento mudou desde
  a última leitura. O que foi confirmado antes continua guardado no histórico
  abaixo."; tabela Usuário / Data / Versão, ou "Ninguém confirmou leitura
  neste ciclo ainda."; ciclos anteriores recolhidos em "Histórico de ciências
  anteriores (N ciclo(s))", cada um "Ciclo N — N leitura(s)" com nome, data,
  "vN · <status>".
- **D79** "Histórico de modificações" com "N registro(s)" (`M/views/documents/view.php:246-309`):
  vazio, "Nenhuma modificação registrada ainda. O histórico começa a partir
  desta versão do sistema."; cada evento com ícone e cor (criado, editado,
  status, versão, redefinição, ciência, revisão, removido), o resumo (ou o
  nome do evento), "data · usuário · vN · ciclo N" e os detalhes (`de`
  riscado → `para`, ou o valor).
- **D80** Coluna da direita (`M/views/documents/view.php:312-340`): no editor,
  "Escrito no sistema", "Visualizar" (papel) e "Imprimir / PDF" (papel com
  impressão automática, só com `documents.export`); com arquivo, o ícone, o
  nome, o tamanho (B/KB/MB/GB com até 2 casas) e "Baixar"; sem nada, "Nenhum
  arquivo anexado".
- **D81** "Ações" (`M/views/documents/view.php:342-404`): nos controlados,
  "Enviar para revisão" (status rascunho e `documents.create`), "Aprovar" e
  "Devolver para rascunho" (em revisão e `documents.approve`), "Marcar como
  revisado" (revisão pendente e `documents.approve`); nos não controlados, a
  frase "Documento não controlado: sem fluxo de aprovação, revisão ou
  ciência."; "Editar" (`documents.edit`); "Remover" (`documents.delete`,
  "Remover este documento?").
- **D82** Versões (`M/views/documents/view.php:406-470`): cartão "Versão vN"
  com "Ao editar, a versão anterior é salva automaticamente." quando não há
  versões; tabela "Histórico de versões" ("N versões anteriores") com Versão,
  Validade (controlados), Conteúdo ("Editor (fonte tamanho)" ou o nome do
  arquivo ou "—"), Por, Data, Notas e as ações imprimir (versão do editor) e
  baixar (versão com arquivo).

### J. Papel: impressão e versões

- **D83** `documents/print/{id}?version=N&pdf=1` (`M/controllers/documents.php:389-431`):
  `documents.view`; documento no escopo, senão "Documento não encontrado.";
  com `version` > 0 e diferente da atual, a versão pelo número — inexistente ou
  sem conteúdo e sem capa → aviso de erro "Versão não encontrada ou sem
  conteúdo do editor." e volta à visualização; usa o conteúdo, a capa, o
  layout (o da versão; nulo herda o do documento), o layout da capa (o da
  versão, sem herdar), a fonte, o tamanho e a data (`created_at` da versão);
  documento de arquivo sem conteúdo → aviso info "Este documento é um arquivo
  enviado — use o download." e volta à visualização.
- **D84** Layout = o do documento ou o padrão; nenhum → página de erro 500
  "Nenhum layout de documento cadastrado — crie um em Administração >
  Padronização > Layouts de documentos."; layout da capa pelo id (mesmo
  inativo); há capa quando o layout da capa existe ou a capa tem conteúdo; a
  capa gravada como `<p><br></p>` vale vazia (`M/controllers/documents.php:403-439`).
- **D85** Barra (`M/controllers/documents.php:441-454`): título, "vN", selo
  "versão do histórico" (amarelo), selo "não controlado" (cinza); botão
  "Imprimir / Salvar em PDF" (só `documents.export`), "Versão atual" (versão do
  histórico) e "Voltar".
- **D86** Impressão automática só com `pdf=1` e `documents.export`; só então
  a auditoria `document_printed` (`id=N, version=V`) (`M/controllers/documents.php:442,456`).
- **D87** O conteúdo e a capa passam pelo sanitizador de novo na saída
  (`M/controllers/documents.php:458-460`).
- **D88** Papel = `Core\DocLayout::renderHtml` (porte do piloto, com R68,
  DP-27, DP-28) com o título, o layout, o conteúdo, meta `title`, `author`
  (quem criou), `date` (dd/mm/aaaa de `updated_at` ou da versão), `version`,
  `code`, `sector` (nome do setor) e `subtitle` (categoria), a capa e a fonte e
  o tamanho do documento (`M/controllers/documents.php:462-481`).

### K. Fluxo de aprovação e revisão

- **D89** Só controlados (`M/controllers/documents.php:488-499`): documento
  fora do escopo → "Documento não encontrado." e volta aos controlados; não
  controlado → aviso "Documentos não controlados não possuem fluxo de
  aprovação/revisão." (tipo aviso) e volta à visualização.
- **D90** Enviar para revisão (`M/controllers/documents.php:501-516`):
  `documents.create`; status `pending_review` (de qualquer status, PD15);
  auditoria `document_submitted` (`id=N`); "Documento enviado para revisão.";
  falha → "Erro ao enviar para revisão.".
- **D91** Aprovar (`M/controllers/documents.php:518-534`): `documents.approve`;
  status `approved` com `approved_by`/`approved_at` (sempre regravados, mesmo
  se já estava aprovado); depois "marcar revisado" com o intervalo do documento
  (D93); auditoria `document_approved`; "Documento aprovado."; falha → "Erro
  ao aprovar.".
- **D92** Devolver (`M/controllers/documents.php:536-551`): `documents.approve`;
  status `draft`; não há motivo; auditoria `document_rejected`; aviso info
  "Documento devolvido para rascunho."; falha → "Erro ao rejeitar.".
- **D93** Marcar como revisado (`M/controllers/documents.php:570-586`,
  `M/models/document.php:349-360`): `documents.approve`; linha do tempo
  `reviewed` ("Revisão registrada — próxima em N mês(es)"); `last_reviewed_at`
  = agora, `next_review_date` = `DATE_ADD(CURDATE(), INTERVAL N MONTH)` (o
  MariaDB fica no último dia do mês quando o dia não existe); auditoria
  `document_reviewed`; "Revisão registrada. Próxima em N meses."; falha →
  "Erro ao registrar revisão.". A ação não confere se a revisão está pendente.
- **D94** Mudança de status (`M/models/document.php:295-347`): grava o status e
  `updated_at`; se igual ao anterior, nada mais; senão, linha do tempo
  `status` ("Status: <rótulo> → <rótulo>", de/para, versão atual, quem) e
  redefinição da ciência (motivo "status alterado para <rótulo>"). Rótulos:
  Rascunho, Em revisão, Aprovado, Vencido, Arquivado.
- **D95** Nenhuma transição envia notificação ou e-mail; só o cron, que fica
  no PHP (§5.1, §5.2).

### L. Ciência

- **D96** Confirmar leitura (`M/controllers/documents.php:553-568`,
  `M/models/document.php:522-549`): `documents.acknowledge`; só controlados (de
  qualquer status); `INSERT IGNORE` com documento, usuário, IP, ciclo, versão e
  status — a segunda confirmação no mesmo ciclo é ignorada; a linha do tempo
  `acknowledged` ("Ciência registrada", ciclo, versão, quem) é gravada sempre
  (PD9); auditoria `document_acknowledged`; "Ciência registrada."; falha →
  "Erro ao registrar ciência.". O IP vem do `client_ip()` do módulo (PD6).
- **D97** Ciclo de ciência (`M/models/document.php:503-520`): `ack_cycle` do
  documento (no mínimo 1); as confirmações valem para o ciclo corrente e as
  antigas ficam como histórico.
- **D98** Redefinição (`M/models/document.php:623-643`): `ack_cycle + 1`,
  `ack_reset_at` = agora, `updated_at` = agora; linha do tempo `ack_reset`
  (ciclo novo, "Confirmações de leitura redefinidas — <motivo>", detalhes
  `{ciclo_anterior, ciclo_novo}`, quem).
- **D99** Leituras (`M/models/document.php:551-616`): as do ciclo corrente com
  nome, data e versão, da mais recente para a mais antiga; o histórico
  agrupado por ciclo (mais recente primeiro); "eu já confirmei" = há linha do
  usuário no ciclo corrente.

### M. Linha do tempo

- **D100** Gravação (`M/models/document.php:654-677`): evento (até 40
  caracteres), de/para, versão, ciclo, resumo (até 255 caracteres), detalhes
  em JSON (`JSON_UNESCAPED_UNICODE`; vazio → nulo), usuário (o informado ou o
  da sessão; 0 → nulo); nunca derruba a ação. Leitura: os 200 mais recentes,
  com o nome do usuário (`M/models/document.php:680-693`).

### N. Exclusão

- **D101** Remover (`M/controllers/documents.php:277-294`,
  `M/models/document.php:276-282`): exige só `documents.delete`; POST com
  CSRF; linha do tempo `deleted` ("Documento removido") e `deleted_at` = agora
  (se ainda não removido) — **sem conferir o escopo de setor nem se o
  documento existe** (PD1, PD10); auditoria `document_deleted` (`id=N`);
  "Documento removido com sucesso."; falha → "Erro ao remover documento.";
  volta aos não controlados se o documento (achado no escopo) for não
  controlado, senão aos controlados.

### O. Configuração: setores, usuários do setor, categorias

- **D102** Painel na Administração central (`M/module.php:158-169`,
  `M/admin_panel.php:38-55`, `core/controllers/admin.php:313-334`): abas
  "Setores" (`sectors.view`, `bi-diagram-3`), "Categorias"
  (`categories.view`, `bi-tags`) e "Usuários do setor" (`sectors.view`,
  escondida da barra); admin global vê todas; sem aba nenhuma → 403 "Você não
  tem permissão para configurar este módulo."; aba sem permissão → 403 "Você
  não tem permissão para esta configuração."; sem aba → a primeira acessível;
  aba desconhecida → 404 "Aba de configuração desconhecida."; módulo
  desativado → 404 "Este módulo não possui painel de configuração."; sem o
  seletor de setor.
- **D103** Caminhos antigos (`M/controllers/admin.php:22-52`): `admin` → aba
  Setores (com `sectors.view`) ou Categorias (exige uma das duas);
  `admin/sectors` e `admin/categories` → a aba; `admin/users` → usuários do
  núcleo; `admin/user-sectors` e `admin/hospitals` → aba Setores. `profile` →
  perfil do núcleo; `profile/change-password` → segurança do núcleo
  (`M/controllers/profile.php:10-19`).
- **D104** Aba Setores (`M/views/admin/sectors.php:8-96`,
  `M/models/sector.php:42-55`): "Setores da unidade" e o texto sobre setores
  independentes; "Novo setor" (`sectors.create`); todos os setores não
  excluídos da unidade (inclusive inativos), por nome; colunas Setor, Sigla
  (ou "—"), Descrição (ou "—"), Documentos (não excluídos), Indicadores (não
  excluídos), Usuários (número com link para os usuários do setor; amarelo e
  título "Nenhum usuário enxerga este setor" quando 0, senão "Ver e editar os
  usuários deste setor"), Status (Ativo/Inativo); ações "Usuários do setor",
  "Editar" (`sectors.edit`) e remover (`sectors.delete`) com a confirmação
  "Remover este setor? Documentos e indicadores vinculados ficam sem setor
  (institucionais, visíveis a todos) e os usuários perdem o vínculo." (que o
  PHP não cumpre: PD2); vazio, "Nenhum setor cadastrado." e "Crie setores como
  UTI, Centro Cirúrgico, PS, etc. e inclua os usuários de cada um.".
- **D105** Janela do setor (`M/views/admin/sectors.php:98-159`): "Novo Setor"
  ou "Editar Setor"; Nome* ("UTI Adulto, Centro Cirúrgico..."), Sigla ("UTI,
  CC, PS..."), Descrição, Status (só na edição: Ativo/Inativo).
- **D106** Criar setor (`M/controllers/admin.php:131-154`,
  `M/models/sector.php:69-76`): `sectors.create`; nome, sigla (vazia → nula) e
  descrição (vazia fica vazia) por `clean()`; nome vazio → "Nome do setor é
  obrigatório."; grava ativo; auditoria `sector_created` (`id=N, name=<nome>`);
  "Setor criado com sucesso!"; falha → "Erro ao criar setor.".
- **D107** Editar setor (`M/controllers/admin.php:156-186`): `sectors.edit`;
  setor inexistente, de outra unidade ou nome vazio → "Dados inválidos.";
  status `(int)` ? ativo : inativo (padrão ativo); grava com `updated_at`; se é
  o setor em foco, desativado zera o foco e renomeado atualiza o nome;
  auditoria `sector_updated` (`id=N`); "Setor atualizado."; falha → "Erro ao
  atualizar setor.".
- **D108** Remover setor (`M/controllers/admin.php:188-209`,
  `M/models/sector.php:86-94`): `sectors.delete`; inexistente ou de outra
  unidade → "Setor não encontrado."; apaga os vínculos de usuários, exclusão
  lógica do setor; documentos e indicadores **continuam** com o setor (PD2);
  zera o foco se era ele; auditoria `sector_deleted` (`id=N`); "Setor
  removido."; falha → "Erro ao remover setor.".
- **D109** Usuários do setor (`M/controllers/admin.php:79-105`,
  `M/views/admin/sector_users.php`): `sectors.view`; setor (`?sector=`) da
  unidade, senão "Setor não encontrado." e volta aos setores; título "Usuários
  do setor — <nome>"; candidatos = todos os usuários ativos por nome, com
  Nome, Usuário e E-mail; marcados os vinculados; sem `sectors.assign`, caixas
  desabilitadas e o aviso "Você pode consultar os usuários deste setor, mas
  não alterá-los (permissão sectors.assign)."; filtro por nome, usuário ou
  e-mail ("Filtrar por nome, usuário ou e-mail"), que esconde sem desmarcar;
  "Marcar visíveis" / "Desmarcar visíveis"; contador "<marcados> de <total>
  usuário(s)" (os marcados contam também vínculos de inativos); vazio
  "Nenhum usuário ativo na plataforma."; "Salvar usuários do setor" e
  "Cancelar" só com `sectors.assign` e algum usuário.
- **D110** Salvar usuários (`M/controllers/admin.php:216-243`,
  `M/models/sector.php:126-154`): `sectors.assign`; setor da unidade; a lista
  enviada é a lista **completa** (ausente = nenhum): inclui os que faltam,
  remove os que saíram (inclusive os inativos que a tela não mostra: PD11);
  um id de usuário inexistente não é gravado (o `INSERT IGNORE` rebaixa a
  falha da chave estrangeira a aviso), mas conta em A (PD24);
  auditoria `sector_users_saved` (`sector=N, add=A, remove=R`); "Usuários do
  setor atualizados (A incluído(s), R removido(s))."; falha → "Erro ao gravar
  os usuários do setor."; volta à tela do setor.
- **D111** Aba Categorias (`M/views/admin/categories.php:8-76`,
  `M/models/document.php:703-708`): "Categorias de documentos" e "Categorias
  oferecidas no cadastro de documentos controlados e não controlados.";
  "Nova categoria" (`categories.create`); todas por ordem e nome; colunas
  Ícone (`bi-folder` sem ícone), Categoria, Descrição (ou "—"), Ordem, Status
  (Ativa/Inativa); "Editar" e remover com "Remover esta categoria? Documentos
  existentes mantêm o nome da categoria."; vazio, "Nenhuma categoria
  cadastrada.".
- **D112** Janela da categoria (`M/views/admin/categories.php:78-147`): "Nova
  Categoria"/"Editar Categoria"; Nome* ("POPs, Protocolos Clínicos..."),
  Descrição, Ícone ("bi-list-check, bi-shield-check..."), Ordem (0), Status
  (na edição).
- **D113** Criar categoria (`M/controllers/admin.php:249-274`): nome vazio →
  "Nome da categoria é obrigatório."; descrição e ícone vazios → nulos; ordem
  pelo `sanitize_int` (`FILTER_VALIDATE_INT`: "05", "007", "1e1", texto e
  vazio viram 0; " 8 " e "+9" valem 8 e 9; o mesmo na edição, D114); ativa; auditoria `category_created` (`id=N, name=<nome>`); "Categoria
  criada com sucesso!"; falha (inclusive nome repetido, pela chave única) →
  "Erro ao criar categoria (nome duplicado?).".
- **D114** Editar categoria (`M/controllers/admin.php:276-303`): sem id ou sem
  nome → "Dados inválidos."; grava todos os campos (status padrão ativo); id
  inexistente grava nada e diz sucesso; auditoria `category_updated` (`id=N`);
  "Categoria atualizada."; falha → "Erro ao atualizar categoria.".
- **D115** Remover categoria (`M/controllers/admin.php:305-320`,
  `M/models/document.php:733-735`): exclusão física (os documentos guardam o
  nome como texto); id inexistente diz sucesso; auditoria `category_deleted`
  (`id=N`); "Categoria removida."; falha → "Erro ao remover categoria.".
- **D116** Toda gravação do painel volta à aba (`M/controllers/admin.php:127-129`).

### P. Notificações e `api.php`

- **D117** Lista (`M/controllers/notifications.php:7-31`,
  `M/models/notification.php:12-36`, `M/views/notifications/index.php`): exige
  login (e o acesso ao módulo, D5); `filter` = `all`, `unread` ou `read` (outro
  = todas); 20 por página; só as do usuário com `module = 'documentos'`, da
  mais nova para a mais antiga (data, depois id); título "Notificações";
  "Marcar todas como lidas"; abas Todas / Não lidas / Lidas; cada uma com o
  ícone do tipo (`document_expiring`, `document_expired`, `info`, `success`,
  `warning`, `danger`, senão sino), destaque e título em negrito quando não
  lida, data, mensagem, "Marcar como lida" (não lidas) e "Remover" ("Remover
  esta notificação?"); vazio, "Nenhuma notificação encontrada."; o link
  gravado pelo cron não aparece na tela.
- **D118** Marcar como lida (`M/controllers/notifications.php:33-44`): só a do
  usuário, do módulo e ainda não lida; sem aviso; volta à lista sem filtro.
- **D119** Marcar todas (`M/controllers/notifications.php:57-69`): "Todas as
  notificações foram marcadas como lidas."; falha → "Erro ao atualizar
  notificações.".
- **D120** Remover (`M/controllers/notifications.php:71-82`): só a do usuário
  e do módulo; sem aviso.
- **D121** Contador (`M/controllers/notifications.php:46-55`,
  `M/controllers/api.php:10-19`): JSON `{count}` com as não lidas do módulo;
  sem login, `{count: 0}`. Nenhuma tela do PHP o usa (o `app.js` procura um
  `#notif-badge` que não existe).
- **D122** `api/index`: `{"app":"Gestão Documental","version":"2.0.0","status":"ok"}`
  (`M/controllers/api.php:57-63`).

### Q. Auditoria — exatamente como o PHP grava

- **D123** Formato (`M/includes/security.php:208-223`,
  `core/src/Audit.php:10-35`): `audit_log` com `user_id` da sessão, `module =
'documentos'`, `action` sem ponto, `entity` e `entity_id` **nulos** e
  `details` em **texto** `chave=valor, ...` (não JSON); IP do `Audit::ip()`.
  Falha ao auditar não derruba a ação. Ações:

  | Ação                          | `details`                                                | Origem              |
  | ----------------------------- | -------------------------------------------------------- | ------------------- |
  | `document_created`            | `id=N, title=<título>, controlled=0\|1, source=<origem>` | `documents.php:190` |
  | `document_updated`            | `id=N, title=<título>` [+ `, new_version`]               | `documents.php:267` |
  | `document_deleted`            | `id=N`                                                   | `documents.php:287` |
  | `document_downloaded`         | `id=N`                                                   | `documents.php:360` |
  | `document_version_downloaded` | `doc=N, version=V`                                       | `documents.php:380` |
  | `document_printed`            | `id=N, version=V`                                        | `documents.php:456` |
  | `document_submitted`          | `id=N`                                                   | `documents.php:509` |
  | `document_approved`           | `id=N`                                                   | `documents.php:527` |
  | `document_rejected`           | `id=N`                                                   | `documents.php:544` |
  | `document_acknowledged`       | `id=N`                                                   | `documents.php:561` |
  | `document_reviewed`           | `id=N`                                                   | `documents.php:579` |
  | `documents_exported`          | `count=N, type=<type>`                                   | `documents.php:628` |
  | `sector_context_switch`       | `sector_id=N`                                            | `dashboard.php:143` |
  | `sector_created`              | `id=N, name=<nome>`                                      | `admin.php:147`     |
  | `sector_updated`              | `id=N`                                                   | `admin.php:179`     |
  | `sector_deleted`              | `id=N`                                                   | `admin.php:202`     |
  | `sector_users_saved`          | `sector=N, add=A, remove=R`                              | `admin.php:233`     |
  | `category_created`            | `id=N, name=<nome>`                                      | `admin.php:267`     |
  | `category_updated`            | `id=N`                                                   | `admin.php:296`     |
  | `category_deleted`            | `id=N`                                                   | `admin.php:313`     |

  (caminhos sob `M/controllers/`). O título e o nome de setor/categoria vão
  para a auditoria como no PHP: é o formato que as telas de auditoria do PHP
  leem. Notificações não são auditadas.

### R. Datas e formatos

- **D124** Datas (`M/includes/helpers.php:202-210,343-361`): data dd/mm/aaaa,
  data e hora dd/mm/aaaa hh:mm, vazio "—"; "dias até vencer" em dias de
  calendário contados de hoje (fuso de São Paulo, o do PHP; `CURDATE()` no fuso
  -03:00 da conexão); "Vencido há 1 dias" como no PHP.

---

## 3. Superfície nova

### 3.1 API autenticada — `{BASE_PATH}/api/documentos/...`

Contexto autenticado (sessão → troca de senha → módulo ativo → 401 → CSRF →
permissão antes do corpo), `config.modulo = 'documentos'`, auditoria com o
módulo `documentos` no formato de D123. "Qualquer" quer dizer a lista de
**todas** as PermKeys `documentos:*` do catálogo (basta uma): é o "ao menos
uma permissão no módulo" do `index.php` (D5), declarado de forma explícita. O
setor em foco da sessão (§3.4) é revalidado a cada pedido (D15). Contratos em
`@unificar/shared` (§8).

| Método | Caminho                                     | `config.perm`           | Contrato                                                              | PHP                                              |
| ------ | ------------------------------------------- | ----------------------- | --------------------------------------------------------------------- | ------------------------------------------------ |
| GET    | `/controlados`                              | `documents.view`        | `FiltroDocumentosControlados` → `ListaDocumentosResposta`             | `url=documents`                                  |
| GET    | `/nao-controlados`                          | `documents.view`        | `FiltroDocumentosNaoControlados` → `ListaDocumentosResposta`          | `url=documents/uncontrolled`                     |
| GET    | `/controlados/csv`                          | `documents.export`      | `FiltroCsvControlados` → `text/csv`                                   | `documents/export`                               |
| GET    | `/nao-controlados/csv`                      | `documents.export`      | `FiltroCsvNaoControlados` → `text/csv`                                | `documents/export&type=uncontrolled`             |
| GET    | `/formulario`                               | `documents.create`      | `ConsultaFormularioNovo` → `DadosFormularioDocumento`                 | `documents/create[&type]`                        |
| GET    | `/documentos/:id/formulario`                | `documents.edit`        | `ParamId` → `DadosFormularioDocumento`                                | `documents/edit&id`                              |
| POST   | `/documentos`                               | `documents.create`      | multipart `CamposDocumento` + `arquivo` → `GravacaoDocumentoResposta` | `documents/store`                                |
| PUT    | `/documentos/:id`                           | `documents.edit`        | idem                                                                  | `documents/update`                               |
| GET    | `/documentos/:id`                           | `documents.view`        | `ParamId` → `DetalheDocumento`                                        | `documents/view&id`                              |
| DELETE | `/documentos/:id`                           | `documents.delete`      | `ParamId` → `ExclusaoDocumentoResposta`                               | `documents/delete`                               |
| GET    | `/documentos/:id/arquivo`                   | `documents.view`        | `ParamId` → arquivo (§6.4) ou 303                                     | `documents/download&id`                          |
| GET    | `/documentos/:id/versoes/:versaoId/arquivo` | `documents.view`        | `ParamVersaoArquivo` → arquivo ou 303                                 | `documents/download-version`                     |
| GET    | `/documentos/:id/papel`                     | `documents.view`        | `ConsultaPapel` → `DadosPapelDocumento`                               | `documents/print/{id}` (barra)                   |
| GET    | `/documentos/:id/papel/pagina`              | `documents.view`        | `ConsultaPaginaPapel` → `text/html` (§3.3)                            | `documents/print/{id}` (papel)                   |
| GET    | `/documentos/:id/pdf`                       | `documents.export`      | `ConsultaPapel` → `application/pdf`                                   | **novo** (X11)                                   |
| POST   | `/documentos/:id/enviar-para-revisao`       | `documents.create`      | `ParamId` → `AcaoFluxoResposta`                                       | `documents/submit`                               |
| POST   | `/documentos/:id/aprovar`                   | `documents.approve`     | idem                                                                  | `documents/approve`                              |
| POST   | `/documentos/:id/devolver`                  | `documents.approve`     | idem                                                                  | `documents/reject`                               |
| POST   | `/documentos/:id/marcar-revisado`           | `documents.approve`     | idem                                                                  | `documents/mark-reviewed`                        |
| POST   | `/documentos/:id/ciencia`                   | `documents.acknowledge` | idem                                                                  | `documents/acknowledge`                          |
| GET    | `/setor-em-foco`                            | qualquer                | → `SetorEmFocoResposta`                                               | seletor + `api/sectors`                          |
| PUT    | `/setor-em-foco`                            | qualquer                | `TrocaSetorEntrada` → `TrocaSetorResposta`                            | `dashboard/switch-sector`                        |
| GET    | `/notificacoes`                             | qualquer                | `FiltroNotificacoes` → `ListaNotificacoesResposta`                    | `notifications`                                  |
| GET    | `/notificacoes/contagem`                    | qualquer                | → `ContagemNotificacoesResposta`                                      | `notifications/count`, `api/notifications-count` |
| POST   | `/notificacoes/:id/lida`                    | qualquer                | `ParamIdNotificacao` → `OkResposta`                                   | `notifications/read`                             |
| POST   | `/notificacoes/marcar-todas-lidas`          | qualquer                | → `MensagemResposta`                                                  | `notifications/readall`                          |
| DELETE | `/notificacoes/:id`                         | qualquer                | `ParamIdNotificacao` → `OkResposta`                                   | `notifications/delete`                           |
| GET    | `/situacao`                                 | qualquer                | → `SituacaoModuloResposta`                                            | `api/index`                                      |
| GET    | `/configuracao/setores`                     | `sectors.view`          | → `ListaSetoresConfigResposta`                                        | aba `sectors`                                    |
| POST   | `/configuracao/setores`                     | `sectors.create`        | `SalvarSetorEntrada` → `CriacaoConfigResposta`                        | `admin/sector-store`                             |
| PUT    | `/configuracao/setores/:id`                 | `sectors.edit`          | `ParamId`, `SalvarSetorEntrada` → `MensagemResposta`                  | `admin/sector-update`                            |
| DELETE | `/configuracao/setores/:id`                 | `sectors.delete`        | `ParamId` → `MensagemResposta`                                        | `admin/sector-delete`                            |
| GET    | `/configuracao/setores/:id/usuarios`        | `sectors.view`          | `ParamId` → `UsuariosDoSetorResposta`                                 | aba `sector_users`                               |
| PUT    | `/configuracao/setores/:id/usuarios`        | `sectors.assign`        | `SalvarUsuariosDoSetorEntrada` → `SalvarUsuariosDoSetorResposta`      | `admin/sector-users-save`                        |
| GET    | `/configuracao/categorias`                  | `categories.view`       | → `ListaCategoriasConfigResposta`                                     | aba `categories`                                 |
| POST   | `/configuracao/categorias`                  | `categories.create`     | `SalvarCategoriaEntrada` → `CriacaoConfigResposta`                    | `admin/category-store`                           |
| PUT    | `/configuracao/categorias/:id`              | `categories.edit`       | `ParamId`, `SalvarCategoriaEntrada` → `MensagemResposta`              | `admin/category-update`                          |
| DELETE | `/configuracao/categorias/:id`              | `categories.delete`     | `ParamId` → `MensagemResposta`                                        | `admin/category-delete`                          |

Respostas de erro: `ErroApi` com os textos de §2 (404 `nao_encontrado`, 403
`permissao`, 409 `nao_controlado` para D89, 422 `validacao` com a lista
`erros` — `ErroValidacaoDocumento` —, 413 `grande` para o pedido acima do
teto, 429 `ocupado` para envios simultâneos demais, 500 com os textos de
falha do banco do PHP: "Erro ao salvar documento." etc.). Os avisos que o PHP
mostra depois de redirecionar voltam no campo `mensagem` (com `tipo` quando
não é sucesso) e a tela os mostra como o `Core\Flash` do piloto.

As rotas que o **navegador abre direto** (download e versões) não respondem
JSON nos casos em que o PHP redireciona com um aviso: respondem **303** para a
tela do app novo com `?aviso=<código>` (`documento-nao-encontrado`,
`arquivo-nao-encontrado`, `versao-nao-encontrada`) e a tela mostra o texto do
código (um mapa fixo em `MENSAGENS_DOCUMENTOS`, nunca texto vindo da URL).
Documento do editor → 303 para o papel (D69, D71). Os 404 de disco de D70
respondem `text/plain` com o texto do PHP.

### 3.2 Gravação (multipart) — `POST /documentos` e `PUT /documentos/:id`

Um pedido `multipart/form-data` só, como o formulário do PHP: os campos de
`CamposDocumento` (texto, com a semântica `(int)`, `clean()` e `empty()` do PHP
— §8) e, opcionalmente, **uma** parte de arquivo `arquivo`. Ordem no servidor:

1. permissão (antes do corpo) e CSRF;
2. documento (edição) no escopo — D55;
3. leitura do multipart **em fluxo** (§6.1): os campos vão para a memória
   (com teto por campo), o arquivo vai direto para um arquivo temporário na
   pasta de destino, contando bytes;
4. coleta (D47, D48) e validação (D50, D51, D57) na ordem do PHP, mais os
   limites de coluna (X6);
5. validação do arquivo (D66) — extensão, MIME real (libmagic, §6.2) — só
   se o arquivo veio inteiro (arquivo acima de 50 MB é descartado como no PHP:
   D67, PD7);
6. transação: documento, versão, linha do tempo e ciência (X10); o arquivo
   temporário vira o nome definitivo (§6.3) **antes** do `COMMIT`; falha →
   `ROLLBACK` e o arquivo novo é apagado (X6);
7. auditoria e resposta (`id`, `versaoAtual`, `novaVersao`, `mensagem`).

### 3.3 A página do papel (`text/html`)

`GET /documentos/:id/papel/pagina?versao=N&imprimir=1` devolve o HTML do porte
de `renderHtml` (piloto, `nucleo/documentos/pagina.ts`) **sem** a barra e sem
a impressão automática no HTML (a barra e a impressão ficam na tela, como no
piloto: X12), com a CSP própria de nonce do piloto (`piloto-intranet.md`,
§3.4) — o `img-src` sem `'self'` (X18). `imprimir=1` com `documents.export`
grava `document_printed` (D86); pedida como subrecurso de outra página
(`Sec-Fetch-Dest: image`...), a página responde 403 sem auditar (X18). O
PDF do servidor (`/pdf`) usa o motor do piloto (`nucleo/documentos/pdf`), com
as mesmas filas, tetos e conferência de imagens.

### 3.4 Setor em foco na sessão do app novo

O PHP guarda o foco em `$_SESSION['doc_sector_id']`. O app novo guarda o
número no registro da sessão do Node (`DadosSessao.setorDocumentos`, campo
opcional novo; ausente = 0) e o revalida a cada pedido do módulo (D15). O
nome não é guardado: sai da consulta que revalida. Os dois focos são
independentes até a ponte de sessão (X1).

> **Migração total (12/12/2026).** Não haverá ponte de sessão nem os dois
> lados atendendo juntos: o foco da sessão do Node é o que vale, e a
> divergência X1 deixa de existir na virada. O Dashboard da parte 2 usa este
> mesmo foco ([`migracao-total.md`](migracao-total.md), §6, item 8).
> **Feito no código em 12/12/2026 (etapa 0):** a X1 e os comentários dela
> saíram de `nucleo/sessao.ts`, `documentos/escopo.ts` e do seletor da tela;
> o código do foco não mudou.

### 3.5 Rotas da web — `{BASE_PATH}/...`

| Rota                                                                | Tela                                             | Exige (pelo `/me`)                  |
| ------------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------- |
| `/documentos`                                                       | redireciona (X16)                                | alguma permissão no módulo          |
| `/documentos/controlados?filtro=&status=&categoria=&busca=&pagina=` | lista dos controlados (D19–D28)                  | `documents.view`                    |
| `/documentos/nao-controlados?categoria=&busca=&pagina=`             | lista dos não controlados (D29, D30)             | `documents.view`                    |
| `/documentos/novo[?tipo=nao-controlado]`                            | formulário novo (D36–D46)                        | `documents.create`                  |
| `/documentos/:id`                                                   | visualização (D73–D82)                           | `documents.view`                    |
| `/documentos/:id/editar`                                            | formulário de edição                             | `documents.edit`                    |
| `/documentos/:id/papel[?versao=N][&imprimir=1]`                     | barra + iframe do papel, fora do shell (D83–D88) | `documents.view`                    |
| `/documentos/notificacoes?filtro=&pagina=`                          | notificações do módulo (D117–D120)               | alguma permissão no módulo          |
| `/admin/documentos`                                                 | redireciona para a primeira aba acessível (D102) | `sectors.view` ou `categories.view` |
| `/admin/documentos/setores`                                         | aba Setores (D104–D108)                          | `sectors.view`                      |
| `/admin/documentos/setores/:id/usuarios`                            | usuários do setor (D109, D110)                   | `sectors.view`                      |
| `/admin/documentos/categorias`                                      | aba Categorias (D111–D115)                       | `categories.view`                   |

O seletor de setor (D16) fica no topo das telas `/documentos/*` (não nas de
`/admin`). As listas e a busca vivem na URL (voltar e recarregar repetem o
filtro, como no PHP). O formulário usa o editor do piloto (carregado sob
demanda) e a mesma barra; a visualização mostra o papel num iframe como a
pré-visualização do PHP (D77). Em celular, as tabelas viram cartões como no
piloto (DOC-38).

### 3.6 Menu (`/me`)

`modulos/documentos/modulo.ts` repete o `menu` do `module.php` (D4) com os
mesmos critérios, ordem, ícones e chaves; o teste diferencial compara com o
closure do PHP, como no piloto. Os itens da **parte 2** (Dashboard,
Indicadores, Planos de Ação) apontam para o PHP (URL absoluta de
`LEGACY_URL`), marcados com `externo: true` no `ItemMenu` (campo opcional novo
em `esquemas.ts`; a tela abre esses itens com navegação normal, fora do
roteador). "Documentos controlados" e "não controlados" apontam para
`/documentos/controlados` e `/documentos/nao-controlados`; "Layouts de
documentos", para `/admin/layouts` (já do app novo); "Configurações do
módulo", para `/admin/documentos` (D4, D102).

> **Etapa 0 da migração total (12/12/2026).** Os itens da parte 2 saíram do
> menu (e o `externo` do `ItemMenu`): o menu mostra só o que existe no app.
> Eles voltam, nas mesmas posições e com os mesmos critérios, com o porte da
> parte 2. O diferencial do menu compara com o closure do PHP sem essas três
> chaves, e o DOC-01 confere o menu sem elas
> ([`migracao-total.md`](migracao-total.md), §6, item 2).

### 3.7 Onde mora o código

- `packages/shared/src/documentos/` — contratos Zod, mensagens, catálogos
  (§8).
- `packages/db/src/schema/documentos.ts` — as tabelas `doc_*` (§9).
- `apps/api/src/modulos/documentos/` — `modulo.ts` (menu), `rotas.ts`
  (documentos, fluxo, papel), `rotasConfiguracao.ts`, `rotasNotificacoes.ts`,
  `escopo.ts` (D11–D15), `consultas.ts` (listas e CSV, só as colunas
  mostradas), `regras.ts` (coleta e validação: `clean`, `sanitize_int`,
  `empty`, validade, próxima revisão), `versoes.ts` (versão, linha do tempo,
  ciência), `arquivos.ts` (§6), `csv.ts` (`fputcsv`), `papel.ts` (sobre o
  `nucleo/documentos` do piloto).
- `apps/api/src/nucleo/datas.ts` — porte de `Core\Datas::dia` e
  `somarMeses` (o RH e a manutenção vão usar o mesmo).
- `apps/web/src/paginas/documentos/` e `apps/web/src/paginas/admin/documentos/`.
- Configuração nova (`config.ts`, `.env.example`, sem segredo):
  `DOCUMENTOS_ENVIOS_POR_PESSOA` (padrão 2), `DOCUMENTOS_ENVIOS_MAX` (padrão
  6), `DOCUMENTOS_DOWNLOADS_POR_PESSOA` (padrão 4) e, desde a correção 1
  (carga-01, §17), os tetos do CSV: `DOCUMENTOS_CSV_POR_PESSOA` (1),
  `DOCUMENTOS_CSV_SIMULTANEOS` (2), `DOCUMENTOS_CSV_FILA` (6) e
  `DOCUMENTOS_CSV_ESPERA_MS` (10000). A pasta é a
  `UPLOADS_DIR` do piloto (`<UPLOADS_DIR>/documentos/hospital_<id>`).

---

## 4. Divergências deliberadas

Só por segurança ou impossibilidade técnica. As de segurança têm o defeito do
PHP correspondente em §11, para corrigir também lá (fechar só de um lado não
protege quem usa a tela antiga).

| #   | PHP                                                                                                                                                                                                                                                                                         | App novo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Por quê                                                                                                                                                                                                                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| X1  | Setor em foco na sessão do PHP                                                                                                                                                                                                                                                              | Na sessão do Node, com as mesmas regras (§3.4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Técnica: as sessões são separadas até a ponte (arquitetura §8). Escolher um setor numa tela não muda o da outra (**Retirada em 12/12/2026**, etapa 0 da migração total: sem ponte nem os dois lados atendendo juntos, o foco da sessão do app é o único e deixa de ser divergência)                        |
| X2  | Remover não confere escopo nem existência: apaga documento de setor que a pessoa não vê e diz "Documento removido com sucesso." para id inexistente (PD1, PD10)                                                                                                                             | Documento fora do escopo ou inexistente → 404 "Documento não encontrado.", nada gravado nem auditado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Segurança: o escopo de setor (D12) é a regra de acesso do módulo; o id no formulário contornava a independência entre setores                                                                                                                                                                              |
| X3  | IP da ciência tirado de `X-Forwarded-For`/`CF-Connecting-IP`/`X-Real-IP` de qualquer origem (PD6)                                                                                                                                                                                           | IP do pedido pelo `trustProxy` só do loopback (o mesmo da auditoria)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Segurança: a ciência é a prova de leitura que a acreditação pede; um cabeçalho inventado gravava qualquer IP                                                                                                                                                                                               |
| X4  | Editar documento de setor **inativo** apaga o setor (o documento vira institucional, visível a todos) (PD3)                                                                                                                                                                                 | Se o setor enviado é o mesmo já gravado no documento, ele é mantido mesmo inativo; setor diferente segue a regra de D47. Na tela, o campo Setor mostra esse setor marcado como "Nome (código) (inativo)" (a API o manda em `setorMantido`), e escolher "— Sem setor —" o tira (fid-02)                                                                                                                                                                                                                                                                                                                                                                           | Segurança: uma edição comum alargava a visibilidade do documento sem ninguém pedir                                                                                                                                                                                                                         |
| X5  | Validade pelo `strtotime` + conversão do MariaDB: "2027/08/31" e "20270831" gravam; "2027-02-30", "tomorrow", "08/31/2027" passam na validação e caem no banco ("Erro ao salvar documento.", PD8); "2027-08-00" e "2027-00-10" passam (o `strtotime` normaliza) e gravam o texto cru (PD25) | Aceita só `AAAA-M-D` (mês e dia com 1 ou 2 dígitos, ano com 4, inclusive 0001–1899 — DP-24) com dia de calendário real e ano ≥ 1; o resto → "Data de validade inválida."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Técnica: reproduzir o `strtotime` e a conversão de texto do MariaDB não é viável; o navegador só envia `AAAA-MM-DD`, então nenhum gesto da tela muda. Nada é gravado nos dois lados (menos no PD25, em que o PHP grava). A data já gravada com dia ou mês zero aparece como no PHP (`dataComoPhp`, fid-09) |
| X6  | Texto acima da coluna (título 250, código 50, nome do arquivo 255...) → "Erro ao salvar documento." e o arquivo enviado fica órfão no disco (PD4); com erro de validação (título só com espaços, por exemplo) o arquivo já foi gravado antes de olhar os erros e também fica órfão (PD26)   | Mensagem por campo (`MENSAGENS_DOCUMENTOS.campoLongo`), nada gravado, e o arquivo novo é apagado em qualquer falha; com erro de validação, o arquivo nem chega à pasta (422 antes de gravar, fid-12)                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Técnica (como o D10 do piloto): o modo estrito do banco recusa nos dois lados; aqui a recusa vem antes, com o motivo, e sem deixar arquivo sem dono no disco                                                                                                                                               |
| X7  | Pedido acima de 55 MB chega vazio e cai no CSRF: 403 "Token CSRF inválido..."                                                                                                                                                                                                               | 413 "O envio passa do limite de 55 MB." (`MENSAGENS_DOCUMENTOS.pedidoGrande`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Técnica: o Node não descarta o corpo em silêncio; o resultado é o mesmo (nada gravado), com o motivo certo                                                                                                                                                                                                 |
| X8  | Download: `filename="<nome cru>"` (UTF-8, aspas sem escape), `Cache-Control: private`                                                                                                                                                                                                       | `filename="<nome em ASCII>"; filename*=UTF-8''<nome>` (RFC 6266), `no-store` (escopo da API), `Content-Security-Policy: sandbox`; o MIME gravado só vale se bem formado, senão `application/octet-stream`                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Segurança e técnica: o Node recusa cabeçalho com caracteres fora do Latin-1, e aspas ou quebra de linha no nome quebrariam o cabeçalho                                                                                                                                                                     |
| X9  | Erro de validação volta ao formulário **vazio**                                                                                                                                                                                                                                             | A tela continua com o que foi preenchido e mostra os erros                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Técnica: o formulário é uma tela do SPA que não recarrega; reabrir vazio exigiria apagar de propósito o que a pessoa digitou                                                                                                                                                                               |
| X10 | Documento, versão, linha do tempo e ciência gravados em comandos soltos; a linha do tempo "nunca lança"; duas edições simultâneas podem gravar o mesmo número de versão (o `ON DUPLICATE KEY` sobrescreve)                                                                                  | Uma transação com `SELECT ... FOR UPDATE` no documento: falha no meio desfaz tudo (inclusive a linha do tempo), e a segunda edição simultânea espera a primeira. Depois da trava, a remoção e o escopo são conferidos de novo (X19, desde a correção 1)                                                                                                                                                                                                                                                                                                                                                                                                          | Técnica (a regra do piloto, arquitetura §9): no caminho normal o resultado no banco é o mesmo                                                                                                                                                                                                              |
| X11 | Só a impressão do navegador                                                                                                                                                                                                                                                                 | Também "Baixar PDF" gerado no servidor, com `documents.export` (motor do piloto)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Recurso do piloto, já aprovado; nada muda no papel                                                                                                                                                                                                                                                         |
| X12 | Barra e `window.print()` dentro do HTML do papel                                                                                                                                                                                                                                            | Barra e impressão na tela; o iframe recebe o papel com CSP de nonce                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Segurança (CSP do app), como o D7 do piloto                                                                                                                                                                                                                                                                |
| X13 | Listas e CSV com `SELECT doc_documents.*` (conteúdo do editor de até 16 MB por linha; 10 000 linhas no CSV); empates de ordem sem desempate (PD20)                                                                                                                                          | Só as colunas mostradas; observações dos não controlados cortadas em 300 caracteres (a tela mostra uma linha); desempate da ordem pelo id, nas listas e nas confirmações de ciência do mesmo segundo                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Técnica (regra do §13 do piloto): o heap do Node é de todos; nada muda na tela                                                                                                                                                                                                                             |
| X14 | Sem teto de envios simultâneos (o PHP-FPM limita os processos)                                                                                                                                                                                                                              | Teto por pessoa (padrão 2) e geral (padrão 6) de envios em andamento → 429 "Há envios demais em andamento. Tente de novo em instantes."; teto de downloads simultâneos por pessoa (padrão 4); downloads no teto pela navegação voltam ao documento com o aviso (web-02). Exportação CSV: uma por pessoa (429 "Há exportações demais em andamento. Tente de novo em instantes."), duas montando ao mesmo tempo e fila de 6 por até 10 s (503), a vaga presa até o arquivo sair pelo socket (carga-01). PDF: a vaga da pessoa só sai depois da entrega (carga-03). Gravação: só o texto do editor acima de 1 MB divide as vagas do papel, não o arquivo (carga-02) | Técnica: cada envio segura um descritor, disco e até 7 MB do detector de tipo; no Node o processo é de todos. Sem teto, 60 exportações de 10 000 linhas ao mesmo tempo esgotavam o heap de 512 MB e derrubavam o processo (§15.5)                                                                          |
| X15 | Detecção de MIME pelo libmagic 5.45 embutido no PHP 8.4                                                                                                                                                                                                                                     | libmagic 5.48 compilado em WebAssembly (`wasmagic`), sobre os mesmos 7 MB iniciais                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Técnica: não há libmagic nativo no Node; no corpus (§7.3) os dois deram o mesmo MIME em todos os casos. Diferença rara em arquivo exótico continua possível e é coberta pelo diferencial                                                                                                                   |
| X16 | O menu leva ao Dashboard do PHP e `index.php?m=documentos` abre o Dashboard                                                                                                                                                                                                                 | `/documentos` leva à lista dos controlados (com `documents.view`), senão ao primeiro item do menu; o Dashboard continua no menu, apontando para o PHP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Técnica: o Dashboard é da parte 2                                                                                                                                                                                                                                                                          |
| X17 | Endpoints `count`/`sectors`/`index` em JSON no formato do PHP                                                                                                                                                                                                                               | Os mesmos dados nos contratos do app novo (`naoLidas`, `setores`...)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Técnica: API nova; os endpoints do PHP continuam lá para o PHP                                                                                                                                                                                                                                             |
| X18 | Um `<img src>` relativo no conteúdo do editor (o sanitizador o aceita) faz o navegador de quem abre a visualização chamar, com o cookie dele, o download, o CSV e a impressão, que auditam em nome dele; o papel sai sem CSP (PD21)                                                         | As seis rotas GET que auditam (arquivo, arquivo da versão, os dois CSV, `papel/pagina`, `pdf`) respondem 403 `subrecurso` ("Este endereço só abre pela tela do sistema."), sem auditar nem gerar nada, a pedido de subrecurso (`Sec-Fetch-Dest` fora de `document`, `iframe`, `frame`, `empty` ou ausente). O `img-src` do papel e da tela sem `'self'`: só `data:`, as pastas de imagens dos layouts (`<LEGACY_URL>/uploads/layouts/` e `/uploads/intranet/`) e, na tela, `/app/icones/` e `/app/assets/`. O HTML gravado e o sanitizador não mudam                                                                                                             | Segurança: a auditoria é a prova de quem baixou, exportou e imprimiu (a mesma família do PD6/X3); a isca não pede clique e grava a cada abertura. Mudar o sanitizador mexe nos dois lados: decisão do dono                                                                                                 |
| X19 | Fluxo e edição conferem escopo e remoção antes da trava, e os `UPDATE` não filtram `deleted_at`: na corrida com a remoção, o documento removido é aprovado ou ganha versão nova; na corrida com a troca de setor, quem saiu do escopo grava por cima (PD22)                                 | Depois do `SELECT ... FOR UPDATE`, a linha é relida com `deleted_at IS NULL` e o escopo reaplicado (`travarNoEscopo`); sumiu ou saiu do escopo → 404 "Documento não encontrado.", nada gravado nem auditado. Os `UPDATE` de status, revisão, versão e edição levam `deleted_at IS NULL`                                                                                                                                                                                                                                                                                                                                                                          | Técnica: a trava de X10 só serve se a conferência vier depois dela; sem corrida o resultado é o mesmo                                                                                                                                                                                                      |
| X20 | Editar documento institucional (sem setor) com um setor em foco: o campo Setor vem com o foco pré-escolhido, e "Atualizar" sem mexer move o documento para o setor em foco (PD23)                                                                                                           | Na edição, o campo vem com o setor do documento — "— Sem setor —" para o institucional; o foco só pré-escolhe no cadastro novo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Segurança: abrir e salvar sem mexer não pode mudar quem vê o documento (a mesma família do PD3/X4). Paridade seria `doc.sectorId ?? foco`; o dono decide (o diferencial fixa a diferença)                                                                                                                  |
| X21 | A visualização lista todas as versões, cada uma com a nota inteira (`TEXT`, até 64 KB)                                                                                                                                                                                                      | As 200 versões mais recentes (`LIMITE_VERSOES_NA_TELA`), a nota cortada em 1 000 caracteres com "…" (`LIMITE_NOTA_DA_VERSAO`; a consulta já traz só `LEFT(notes, 1001)`); o selo mostra o total ("N versões anteriores") e, quando há mais, "Mostrando as 200 versões mais recentes de N."                                                                                                                                                                                                                                                                                                                                                                       | Carga (carga2-01): um documento com 2 000 versões e notas de 64 KB derrubava o processo com duas aberturas ao mesmo tempo; o PHP-FPM divide a carga em processos, o Node é um só. O papel de cada versão continua aberto pela lista                                                                        |
| X22 | A visualização lista todas as confirmações de ciência de todos os ciclos anteriores                                                                                                                                                                                                         | As 1 000 confirmações mais recentes dos ciclos anteriores (`LIMITE_CIENCIAS_ANTERIORES_NA_TELA`; o ciclo corrente vem inteiro); o botão mostra o total de ciclos e, quando há mais, "Mostrando as 1000 confirmações mais recentes de N." (v3-carga_pdf-04, §21)                                                                                                                                                                                                                                                                                                                                                                                                  | Carga (v3-carga_pdf-04): um documento com milhares de confirmações em ciclos anteriores trazia todas na visualização; o PHP-FPM divide a carga em processos, o Node é um só. O ciclo corrente, o que vale para a ciência, vem inteiro, e o histórico inteiro continua no banco                             |

Ficam **iguais** de propósito (paridade, com o defeito registrado em §11 para
corrigir nos dois lados juntos): o CSV ignorar o filtro de status (PD5), a
ciência repetida duplicar a linha do tempo (PD9), o arquivo de 50–55 MB
descartado em silêncio (PD7), a remoção de setor deixar os documentos presos
ao setor removido (PD2), as transições sem conferir o status de origem
(PD15), o CSV sem neutralizar fórmulas (PD16), as categorias do filtro sem
escopo (PD14), o id de usuário inexistente contado como incluído (PD24),
salvar usuários do setor tirar os inativos (PD11), a contagem "N de M" com
bases misturadas (PD12), o .docx lido como `application/octet-stream`
(PD13), o intervalo de revisão sem teto no servidor (PD18), o documento novo
em 8pt quando o layout não tem padrão (PD19) e reabrir documento com layout
ou capa desativados trocar o layout e apagar a capa (PD27).

> **Migração total (12/12/2026).** "Corrigir nos dois lados juntos" deixa de
> valer: estes PD passam a ser corrigidos só no app novo, cada um com teste e
> com o diferencial registrando a divergência aprovada. PD2, PD15 e PD19
> mudam regra de negócio e esperam a decisão do dono
> ([`migracao-total.md`](migracao-total.md), §2, item 3, e §10, item 6).

---

## 5. Decisões de convivência

> **Migração total (12/12/2026).** Esta seção descreve a convivência como foi
> planejada e fica como registro. Com a migração total: o aviso de vencimento
> e os e-mails (§5.1, §5.2) passam ao Node, junto com a parte 2, antes da
> virada, e o `cron.php` do PHP desliga no mesmo passo em que o agendador do
> Node liga; o mapa de §5.3 não vira mais por telas nem por módulo — entra no
> tradutor único de endereços antigos, aplicado inteiro no dia da virada, e
> os endereços que aqui "ficam no PHP" (Dashboard, indicadores, relatórios)
> passam a ter destino no app; a restrição de §5.4 deixa de existir, porque a
> parte 1 do app nunca vai atender ao lado da parte 2 do PHP. Ver
> [`migracao-total.md`](migracao-total.md), §5, §6 e §8.7. O "301" de §5.3
> segue a regra do plano: desde 23/12/2026 (sem prazo de retorno), 302
> enquanto vale a contingência da virada (até a manhã de D+1, prazo
> confirmado pelo dono em 23/12/2026) e 301 depois.

### 5.1 E-mails das transições

O PHP **não** envia e-mail nem notificação em nenhuma transição (enviar para
revisão, aprovar, devolver, revisar, ciência): o único envio do módulo é o
cron (`M/cron/check_expiring.php:56-169`). O app novo também não envia nada
nesta parte. Não há o que duplicar: o Node não precisa do SMTP para a parte 1,
e o `mail.enabled` do PHP continua mandando no cron.

### 5.2 O cron fica no PHP

`php cron.php --module=documentos` continua rodando no PHP
(`M/module.php:172-174`), sobre as mesmas linhas: documentos controlados não
excluídos com validade entre hoje e hoje + `notify_days_before` (aviso por
documento, a cada 24 h) e vencidos (às segundas, a cada 7 dias), para os
gestores (`documents.approve`, admins inclusive), com notificação
(`module = 'documentos'`, tipo `document_expiring`/`document_expired`, link
`index.php?m=documentos&url=documents/view&id=N`) e e-mail. O app novo grava
as mesmas colunas que o cron lê (`is_controlled`, `expiration_date`,
`notify_days_before`, `deleted_at`, `title`, `category`), então documentos
cadastrados de um lado ou do outro entram no aviso igual; as notificações que
o cron cria aparecem na tela de notificações do app novo. O cron migra com o
worker (arquitetura §12, F1), quando for o caso.

### 5.3 Links antigos

Enquanto o PHP existir, todo `index.php?m=documentos&url=...` continua servido
pelo PHP, que lê e grava as mesmas linhas e os mesmos arquivos — os dois lados
valem para o mesmo documento (interoperação, §7.4). Na virada, o Nginx passa a
redirecionar (301, só GET) as telas da parte 1 para o app novo; os POST do PHP
não são redirecionados (nenhuma tela os usa depois da virada). Mapa para o
Nginx:

| URL do PHP (`index.php?m=documentos&...`)                    | Destino no app novo                                                  |
| ------------------------------------------------------------ | -------------------------------------------------------------------- |
| `url=documents[&filter&status&category&search&page]`         | `/app/documentos/controlados[?filtro&status&categoria&busca&pagina]` |
| `url=documents/uncontrolled[&category&search&page]`          | `/app/documentos/nao-controlados[?categoria&busca&pagina]`           |
| `url=documents/create[&type=uncontrolled]`                   | `/app/documentos/novo[?tipo=nao-controlado]`                         |
| `url=documents/view&id=N`                                    | `/app/documentos/N`                                                  |
| `url=documents/edit&id=N`                                    | `/app/documentos/N/editar`                                           |
| `url=documents/print/N[&version=V][&pdf=1]`                  | `/app/documentos/N/papel[?versao=V][&imprimir=1]`                    |
| `url=documents/download&id=N`                                | `/app/api/documentos/documentos/N/arquivo`                           |
| `url=documents/download-version&id=N&version_id=V`           | `/app/api/documentos/documentos/N/versoes/V/arquivo`                 |
| `url=documents/export[&type=uncontrolled]&...`               | `/app/api/documentos/controlados/csv` ou `nao-controlados/csv`       |
| `url=notifications[&filter]`                                 | `/app/documentos/notificacoes[?filtro]`                              |
| `m=admin&a=module&slug=documentos[&tab=sectors\|categories]` | `/app/admin/documentos[/setores\|/categorias]`                       |
| `m=admin&a=module&slug=documentos&tab=sector_users&sector=N` | `/app/admin/documentos/setores/N/usuarios`                           |
| `url=admin`, `url=admin/sectors`, `url=admin/categories`     | `/app/admin/documentos`, `/setores`, `/categorias`                   |

Ficam no PHP, sem redirecionamento: `url=dashboard` (e a página padrão sem
`url`), `url=indicators...`, `url=reports`, `url=api/indicator-data`,
`url=profile...` (já redirecionam para o núcleo) e o link das notificações
antigas do cron, que cai no mapa acima.

### 5.4 A parte 2 não quebra

- O menu do app novo leva os itens da parte 2 ao PHP (§3.6); o menu do PHP,
  nas telas da parte 2, continua levando "Documentos controlados" ao PHP (e,
  depois da virada, ao app novo pelo redirecionamento).
- O Dashboard do PHP lê `doc_documents` e as notificações como sempre: o app
  novo não muda formato de dado nenhum (datas como texto, flags 0/1, status,
  `ack_cycle`, `current_version`).
- O setor em foco do PHP continua sendo o do PHP (X1): o Dashboard filtra pelo
  foco escolhido no PHP.
- Os indicadores usam `doc_sectors` e `doc_user_sectors`: o app novo grava
  essas tabelas com as mesmas regras (D106–D110), então o escopo dos
  indicadores muda igual quando um setor é editado de qualquer lado.
- A tabela `doc_indicators` entra no schema só para a contagem da aba Setores
  (D104), lida só nas colunas `sector_id` e `deleted_at`.

> **Etapa 0 da migração total (12/12/2026).** Esta restrição saiu do código:
> o menu do app não leva mais aos itens da parte 2, e o foco é só o da sessão
> do app (X1 retirada). Continuam as regras de gravação de `doc_sectors` e
> `doc_user_sectors` (D106–D110) e a leitura mínima de `doc_indicators`.

---

## 6. Arquivos

### 6.1 Envio em fluxo

- `@fastify/multipart` (já no projeto) em modo fluxo: nenhuma parte de
  arquivo é lida para a memória. Limites do parser: 1 arquivo, até 40 campos,
  campo de até 16 MiB + 1 byte (o conteúdo e a capa cabem em `MEDIUMTEXT`) e
  arquivo de até **50 MiB** (52 428 800 bytes, o `UPLOAD_MAX_SIZE` e o
  `upload_max_filesize` da produção); o pedido inteiro, até **55 MiB** (o
  `post_max_size`), contado no fluxo — acima disso, 413 (X7). O Nginx de
  `/app` já aceita 72 MB (arquitetura §8).
- O arquivo é escrito, enquanto chega, num temporário **na própria pasta de
  destino** (`<pasta>/.envio-<16 hex>.part`, criado com `wx`), com
  contrapressão (o `pipeline` do Node); nada de `/tmp` (outro sistema de
  arquivos tornaria o passo final uma cópia).
- Arquivo que passa de 50 MiB: o parser corta (`truncated`), o restante da
  parte é drenado e descartado e o temporário é apagado — o documento segue
  como se não tivesse vindo arquivo, como no PHP (D51, D67, PD7). Atenção à
  trava de contrapressão do `@fastify/busboy` 3.2.6 ao descartar uma parte
  (`pnpm-workspace.yaml`): subir para a 3.2.7 a partir de 16/12/2026 e cobrir
  o descarte com teste.
- O temporário é apagado em qualquer saída que não termine no passo 6 de §3.2
  (validação, erro de banco, pedido abortado pelo cliente, teto de tempo).
- Teto de envios simultâneos (X14): por pessoa e geral, conferido **antes** de
  ler o corpo (o pedido recusado nem abre o arquivo).

### 6.2 Validação igual à do PHP

Na ordem de `validate_upload` (D66), com os textos dele:

1. tamanho (só alcançável se o teto do parser for mudado: o corte do passo
   anterior equivale ao `UPLOAD_ERR_INI_SIZE` do PHP);
2. extensão: `pathinfo(nome, PATHINFO_EXTENSION)` em minúsculas — o trecho
   depois do último ponto do **nome base** (o nome sem diretório; sem ponto,
   vazio) —, na lista `pdf, doc, docx, xls, xlsx, jpg, jpeg, png, txt`;
3. MIME real: os primeiros **7 MiB** do temporário (o `FILE_BYTES_MAX` do
   libmagic, igual no PHP) passam pelo libmagic do `wasmagic` em modo MIME; um
   resultado fora da lista de MIMEs aceitos recusa, com o MIME na mensagem. O
   detector é carregado só no primeiro envio (≈ 46 MB de memória, medido) e
   usado por um pedido de cada vez (uma vaga): a detecção leva de 2 a 26 ms
   nos 7 MiB medidos;
4. extensão e MIME continuam independentes, como no PHP (D66).

### 6.3 Nome, pasta e o que vai ao banco

- Pasta: `<UPLOADS_DIR>/documentos/hospital_<unidade da sessão>`, a mesma do
  PHP (`DOC_UPLOADS_PATH`); criada se faltar (0770, ver §6.5).
- Nome: o formato do `uniqid('doc_', true)` — `doc_` + 8 hexadecimais dos
  segundos + 5 hexadecimais dos microssegundos + 1 dígito + `.` + 8 dígitos
  (sorteados com `crypto`) + `.` + extensão; o temporário vira esse nome por
  `link` (falha se o nome existir, e outro é sorteado) seguido de `unlink`.
- Banco, como o PHP (D68): `file_name` = nome original como veio (com o teto
  de 255 de X6), `file_path` = só o nome salvo, `file_size` = bytes recebidos,
  `file_type` = extensão, `mime_type` = o MIME detectado (ou o tipo que o
  navegador mandou, quando o detector não diz nada).
- Um arquivo enviado pelo app novo é baixado pelo PHP e vice-versa (mesma
  pasta, mesmo nome em `file_path`, mesmo MIME) — conferido em §7.4.
- Desde 23/12/2026 (sem prazo de retorno), o nome no formato do `uniqid`
  só precisa valer até a virada; depois dela pode virar um sorteio simples
  (plano, §6, item 17). Não é obrigatório: os nomes antigos continuam
  válidos e o app continua baixando-os.

### 6.4 Download

- Autorização de D69/D71 (permissão, escopo, versão do documento); arquivo =
  pasta da unidade da sessão + `file_path`, que precisa casar com
  `^[A-Za-z0-9_.-]+$` (senão 404 de D70); `realpath` dentro de
  `<UPLOADS_DIR>/documentos` (um link para fora é recusado como no PHP).
- Envio com `createReadStream` e contrapressão; `Content-Length` do `stat`;
  `Content-Type` = MIME gravado se casar com `^[a-z0-9.+-]+/[a-z0-9.+-]+$`,
  senão `application/octet-stream`; `Content-Disposition: attachment;
filename="<nome em ASCII, sem aspas, barra invertida nem controles>";
filename*=UTF-8''<nome em percent-encoding>` (o nome é o `basename` do
  original, como no PHP); `X-Content-Type-Options: nosniff`;
  `Content-Security-Policy: default-src 'none'; sandbox`; `Cache-Control:
no-store` (escopo da API). A auditoria vem antes do envio (D69).
- Teto de downloads simultâneos por pessoa (X14). O link "Baixar" é uma
  navegação: sem sessão, ela vai à entrada com a volta para o documento; no
  teto, volta ao documento com o aviso "Há downloads demais..." (web-02). O
  `fetch` continua recebendo 401 e 429.
- Pedido de subrecurso (`<img>` de outra página, `Sec-Fetch-Dest` fora de
  `document`, `iframe`, `frame` e `empty`) → 403, nada auditado (X18).

### 6.5 Disco no VPS (para a etapa Publicar)

`uploads/documentos/` é privada (0750/0640, sem travessia para o Nginx;
`deploy/vps/permissoes.sh:171-212`). Com o app novo ligado, o PHP-FPM e o Node
precisam ler e gravar a mesma pasta: um grupo comum aos dois usuários, as
pastas `uploads/documentos` e `hospital_*` com 2770 (setgid, para os arquivos
herdarem o grupo), arquivos com leitura de grupo (o PHP grava 0644 pelo
`umask` 022 do FPM; o Node grava 0640) e, como hoje, nenhuma regra do Nginx
servindo `/uploads/documentos/`. Nenhum dos dois lados apaga arquivo de
documento (D72), então não há risco de um apagar o do outro.

Feito na etapa Publicar com uma diferença: 3770 em vez de 2770 (o sticky
impede um usuário de apagar ou renomear o arquivo do outro, além do D72) e
um grupo só dos dois (`unificar-documentos`), §16.2.

### 6.6 Privilégios do banco planejados (para a etapa Publicar)

Hoje `deploy/vps/mariadb/webapp-privilegios.txt` lista as tabelas `doc_*` do
schema sem privilégio (`-`), menos as duas leituras do piloto
(`doc_documents.layout_id`, `doc_hospitals.is_active/deleted_at`). Quando as
rotas existirem: `doc_documents` SELECT, INSERT, UPDATE (sem DELETE: a
exclusão é lógica); `doc_document_versions` SELECT, INSERT, UPDATE (o
`ON DUPLICATE KEY UPDATE`); `doc_document_history` SELECT, INSERT;
`doc_document_acknowledgments` SELECT, INSERT; `doc_document_categories`
SELECT, INSERT, UPDATE, DELETE; `doc_sectors` SELECT, INSERT, UPDATE;
`doc_user_sectors` SELECT, INSERT, DELETE; `doc_indicators` SELECT(sector_id,
deleted_at); `doc_hospitals` como está; `notifications` SELECT, UPDATE(read_at),
DELETE.

Feito na etapa Publicar, mais estreito que o planejado: por coluna, com a
lista levantada pelo próprio MariaDB (§16.1). Sem UPDATE de `hospital_id`,
`is_controlled`, `created_by` e `created_at` em `doc_documents`, sem a
leitura do IP da ciência e do link das notificações.

---

## 7. Testes

### 7.1 Diferenciais contra o PHP (funções)

Pelo harness do piloto (`test/diferencial/php/harness.php`, PHP 8.4 em
`/opt/php84/bin/php` quando houver, como a produção), comparando o porte com o
PHP de verdade:

| Função PHP                                                   | Porte                          | Corpus                                                                                                              |
| ------------------------------------------------------------ | ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `clean`, `sanitize_int` (`FILTER_VALIDATE_INT`), `empty`     | `regras.ts`                    | controles, NBSP, sinais, zeros à esquerda, "1e2", "0", espaços, texto longo                                         |
| `_documents_validade_normalizada` + `Core\Datas::somarMeses` | `regras.ts`, `nucleo/datas.ts` | dias 28–31, 29/02, ano 0001/0027/1899/9999, intervalos 1–1200, os casos do DOC-05/DOC-06                            |
| `_documents_collect_form` / `_documents_validate`            | `regras.ts`                    | formulários sorteados (semente fixa) com todos os campos, com e sem `documents.approve`, setores dentro/fora        |
| `_document_diff`                                             | `versoes.ts`                   | antes/depois sorteados, textos longos, multibyte (corte em 120 por caractere)                                       |
| `document_filter_where` + ordem + paginação                  | `consultas.ts`                 | o mesmo banco: ids devolvidos para cada combinação de filtro, busca (com `%`/`_`), categoria, status, foco e escopo |
| `doc_sector_where`, `doc_sector_allowed`, escopo             | `escopo.ts`                    | usuários com escopo total, restrito, vazio; foco dentro/fora                                                        |
| `expiry_label`, `expiry_class`, `days_until`, `format_bytes` | `@unificar/shared`             | dias −400..400, tamanhos 0..10 GB                                                                                   |
| `csv_response` (`fputcsv` com `;`, `"`, `\`)                 | `csv.ts`                       | campos com espaço, aspas, barra invertida antes de aspas, quebras, tabulação, acentos; arquivo byte a byte          |
| `validate_upload` (extensão e MIME)                          | `arquivos.ts`                  | o corpus de §7.3, mais nomes com vários pontos, sem ponto, maiúsculas, `.PDF`, caminho no nome                      |
| `menu` do `module.php` + "Configurações do módulo"           | `modulo.ts`                    | conjuntos de permissão (como o diferencial de menu do piloto)                                                       |

### 7.2 Fluxos (efeitos no banco)

Cada fluxo é executado no PHP vivo (`php -S` com a raiz pública de teste,
§7.5) e no app novo sobre o mesmo banco, comparando as linhas gravadas
(`doc_documents`, `doc_document_versions`, `doc_document_history`,
`doc_document_acknowledgments`, `doc_sectors`, `doc_user_sectors`,
`doc_document_categories`, `notifications`), a auditoria (ação, `details`,
módulo) e o aviso: criar (controlado/não controlado, arquivo/editor, com e
sem capa, cada erro de D50/D51/D66), editar sem mudança, editar com cada
gatilho de versão de D59 e com cada campo que não gera versão, trocar de
origem, enviar/aprovar/devolver/revisar, ciência (inclusive a repetida),
remover, trocar o foco, cada ação da configuração e das notificações, o CSV
(byte a byte, menos o nome com a hora). O CSV, a troca de origem, a edição do
não controlado com arquivo, a edição com setor em foco, a ordem da categoria
digitada e o id de usuário inexistente entraram na correção 1 (§17, fid-06):
antes, a promessa era maior que a cobertura. Na correção 2 (§18, fid-11)
entraram, comparados com o PHP vivo (não mais com a cópia do trecho do
controller no harness): um passo por gatilho de versão de D59 (layout,
layout da capa, fonte, tamanho, capa, conteúdo, título, validade), um por
campo que não gera versão (categoria, responsável, setor, código,
observações, órgão emissor, base legal, confidencialidade, aviso,
intervalo de revisão e a nota da versão sozinha), cada erro de D50/D51
(título vazio e "0", categoria vazia, controlado sem validade, validade
inválida, editor sem texto, não controlado sem arquivo), os de D66 com
arquivo (vazio, HTML com nome `.txt`) e o D57 na edição; também o arquivo
órfão do PHP na validação (PD26) e as validades com dia ou mês zero no CSV
(fid-09).

### 7.3 Corpus de MIME

Já montado nesta etapa (rascunho da etapa) e conferido: o libmagic do PHP 8.3
(5.43), o do PHP 8.4 (5.45) e o `wasmagic` 1.0.12 (5.48) deram o **mesmo** MIME
para os 25 arquivos (PDF, PNG, JPG, GIF, BMP, SVG, DOC, DOCX de duas origens,
XLS, XLSX, PPT, ZIP, JSON, RTF com nome `.doc`, ELF com nome `.pdf`, GIF com
nome `.png`, PDF com nome `.docx`, texto UTF-8, Latin-1, CSV, HTML e PHP com
nome `.txt`, vazio); o `file` 5.45 do sistema divergiu em dois (SVG e vazio),
por isso não foi escolhido. O teste diferencial guarda esse corpus (gerado na
hora, sem dado pessoal) e acrescenta arquivos acima de 7 MiB (zeros, PDF
e texto com bytes binários depois dos 7 MiB): o mesmo MIME e os mesmos erros
nos dois lados (§13.3).

### 7.4 Interoperação com o PHP vivo

Pela API e pela tela (e2e): documento criado de um lado, aberto, editado,
versionado, aprovado e baixado do outro; arquivo enviado pelo app novo
baixado pelo PHP (mesmo conteúdo, mesmo MIME, nome original no
`Content-Disposition`) e vice-versa; versão com arquivo baixada dos dois
lados; papel do mesmo documento (inclusive versão do histórico e capa vazia)
com o mesmo HTML de `renderHtml` e 0 pixel diferente, como o
`intranet-impressao` do piloto; ciência dada de um lado aparecendo no ciclo do
outro; setor criado e usuários incluídos de um lado mudando o escopo do outro;
categoria criada de um lado aparecendo no formulário do outro; notificação do
cron lida no app novo.

Feito na etapa Integrar: pela API em `documentos-fluxos` (§13.3) e pela tela
em `e2e/documentos-interoperacao.spec.ts` e
`test/diferencial/documentos-impressao.test.ts` (§15.2 e §15.4).

### 7.5 Pasta de uploads própria nos testes

Nenhum teste grava em `/home/user/Unificar/uploads`. O PHP calcula
`UPLOADS_PATH` a partir da raiz pública (`core/bootstrap.php:118`), e a raiz
pública é a pasta do `index.php` (`localizar.php`); por isso os testes montam
uma raiz pública temporária com cópias de `index.php` e `localizar.php`, o
link `assets → <repositório>/assets` e a pasta `uploads/`, e sobem o PHP com
`UNIFICAR_APP=<repositório>` (o código), `UNIFICAR_CONFIG` (o config) e
`UNIFICAR_DB_NAME`; o harness de linha de comando usa `UNIFICAR_PUBLIC` com a
mesma raiz. O app novo aponta `UPLOADS_DIR` para o `uploads/` dessa raiz. Foi
assim que esta etapa observou o PHP (§11). Desde a etapa Integrar o e2e faz o
mesmo (`e2e/apoio/uploads.ts`, `montarRaizPublica`): o PHP do Playwright é
servido dessa raiz (com uma cópia de `cron.php`, para rodar o cron do módulo
no teste de notificações) e a API usa o `uploads/` dela, então o arquivo
enviado por um lado é o mesmo arquivo baixado pelo outro.

### 7.6 Casos do roteiro → e2e

Os casos de `docs/roteiro-de-testes/documentos.md` que valem para a parte 1
viram e2e no app novo (com as contas do ambiente de testes recriadas pelo
`e2e/preparar.ts`: qualidade, enfermagem, rh, funcionário com o acesso padrão,
primeiro acesso e sem acesso):

| Caso                           | E2E no app novo                                                                                                                  |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| DOC-01                         | só a parte do menu (itens, destinos no PHP para Dashboard/Indicadores/Planos, Configurações do módulo); o Dashboard é da parte 2 |
| DOC-02                         | setor em foco: escolher Enfermagem, lista só com os dois; voltar a "Todos os setores"                                            |
| DOC-03                         | colunas, situações, filtros Vencidos/Vencendo/Todos, status Em revisão, busca `POP-ENF`, CSV baixado                             |
| DOC-04                         | selos, Informações (validade, próxima revisão 29/02, layout/fonte), ciência, históricos, Documento, Ações                        |
| DOC-05                         | próxima revisão 30/06 e 29/02 (meses de calendário), "Nova versão registrada."                                                   |
| DOC-06                         | novo no editor com layout/fonte/tamanho pré-escolhidos, validade 29/02/2028 → revisão 28/02/2029                                 |
| DOC-07                         | não controlado com PDF: sem validade, selo "Arquivo enviado", download, frase das Ações                                          |
| DOC-08                         | aprovar, rascunho, enviar para revisão, devolver; selos e linha do tempo                                                         |
| DOC-09                         | revisão pendente, "Marcar como revisado", filtro Revisão pendente                                                                |
| DOC-10                         | validade com ano 0027 aceita e "Vencido" (DP-24)                                                                                 |
| DOC-11                         | abrir e salvar sem mexer duas vezes: sem "Nova versão registrada."                                                               |
| DOC-12, DOC-13, DOC-14, DOC-15 | o editor do piloto no formulário de Documentos (ordem da barra, cursor parado, Times New Roman, barra)                           |
| DOC-16                         | capa com cabeçalho e capa vazia (modelo do layout); "Padrão A4" vazio sem capa e com texto                                       |
| DOC-17                         | link longo quebra na impressão                                                                                                   |
| DOC-18                         | visualizar, imprimir/PDF, versão 1 do histórico                                                                                  |
| DOC-19                         | remover: "Documento removido com sucesso." e some da lista                                                                       |
| DOC-28                         | configurações: aba Setores (colunas, Novo setor), nova categoria oferecida no formulário                                         |
| DOC-29                         | usuários do setor Enfermagem: marcados, contador "N de M usuário(s)", salvar muda o escopo                                       |
| DOC-30, DOC-31                 | já cobertos pelo e2e de layouts do piloto (cadastro do núcleo)                                                                   |
| DOC-32                         | enfermagem: só os dois documentos, sem Novo/Editar, "Ciência registrada.", nome na lista                                         |
| DOC-34                         | primeiro acesso: troca obrigatória antes de tudo, depois ciência                                                                 |
| DOC-35                         | só a parte de documentos: editar e criar pela URL → 403 na tela e na API                                                         |
| DOC-36                         | RH abre o POP pela URL → "Documento não encontrado."; e tenta removê-lo pela API → 404 (X2)                                      |
| DOC-37                         | sem acesso: sem o módulo no menu, 403 "Você não tem acesso a este módulo."                                                       |
| DOC-38                         | celular: menu, lista e documento sem rolagem lateral, ciência e papel                                                            |

Ficam para a parte 2: DOC-20 a DOC-27 (indicadores, fórmulas, lançamentos,
importação, planos de ação) e DOC-33 (Dashboard do funcionário). Além do
roteiro, os e2e de interoperação de §7.4 e um teste por divergência X.

---

## 8. Contratos Zod (`packages/shared/src/documentos/`)

Exportados pelo `index.ts` do `@unificar/shared` como o namespace
`Documentos` (`import { Documentos } from '@unificar/shared'`;
`Documentos.CamposDocumento`, `Documentos.MENSAGENS_DOCUMENTOS`...): vários
nomes coincidem com os da Intranet (`StatusDocumento`,
`ListaDocumentosResposta`, `DocumentoEmEdicao`, `ExclusaoDocumentoResposta`),
e o namespace evita renomear os do piloto. Os campos do multipart chegam como texto e são lidos com a
semântica do PHP no servidor (`(int)`, `clean()`, `empty()`); os tetos dos
contratos só barram abuso — os limites de negócio têm mensagem própria (X6).

| Arquivo           | Conteúdo                                                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `catalogo.ts`     | status e rótulos, confidencialidade, origem, extensões e MIMEs aceitos, limites (upload, pedido, bytes examinados, colunas), paginação, dias de aviso, rótulos da linha do tempo, `situacaoDaValidade` (D27) |
| `comum.ts`        | `DataBanco`, parâmetros de caminho (`ParamVersaoArquivo`, `ParamIdNotificacao`), `ErroValidacaoDocumento`, `MensagemResposta`, `TipoAviso`, `Paginacao`                                                      |
| `mensagens.ts`    | `MENSAGENS_DOCUMENTOS` (todos os textos de §2) e `AVISOS_POR_CODIGO` (§3.1)                                                                                                                                  |
| `listas.ts`       | filtros das listas e do CSV, `ItemListaDocumento`, `ListaDocumentosResposta`                                                                                                                                 |
| `formulario.ts`   | `ConsultaFormularioNovo`, `DadosFormularioDocumento`, `CamposDocumento`, `GravacaoDocumentoResposta`                                                                                                         |
| `detalhe.ts`      | `DetalheDocumento` (informações, ciência, linha do tempo, versões), `ExclusaoDocumentoResposta`, `AcaoFluxoResposta`                                                                                         |
| `papel.ts`        | `ConsultaPapel`, `ConsultaPaginaPapel`, `DadosPapelDocumento`                                                                                                                                                |
| `setores.ts`      | setor em foco e a configuração de setores, usuários do setor e categorias                                                                                                                                    |
| `notificacoes.ts` | filtro, lista, contagem, `SituacaoModuloResposta`                                                                                                                                                            |

E, em `esquemas.ts`, o campo opcional `externo` do `ItemMenu` (§3.6).

Testes desta etapa: `packages/shared/test/documentos.test.ts` (padrões e
recusas dos contratos) e `apps/api/test/diferencial/documentos-contratos.test.ts`
(extensões e MIMEs, `UPLOAD_MAX_SIZE` e o rótulo de `format_bytes`,
`NOTIFY_DAYS_BEFORE`, `PAGINATION_PER_PAGE`, `_document_tracked_fields()`,
`document_status_label()`, `expiry_class()`/`expiry_label()` de -400 a 400
dias, comparados com o PHP carregado sem banco; e todo texto fixo de
`MENSAGENS_DOCUMENTOS` vindo do PHP procurado literalmente no código do
módulo).

---

## 9. Schema Drizzle

`packages/db/src/schema/documentos.ts`, escrito à mão a partir do
`information_schema` de um banco recém-criado (`scripts/banco-local.php`, que
aplica `sql/schema.sql`, `sql/modules/documentos.sql` e as migrações):

| Tabela                         | Lida/gravada na parte 1                                      |
| ------------------------------ | ------------------------------------------------------------ |
| `doc_documents`                | documentos (todas as colunas)                                |
| `doc_document_versions`        | versões                                                      |
| `doc_document_history`         | linha do tempo                                               |
| `doc_document_acknowledgments` | ciência                                                      |
| `doc_document_categories`      | categorias                                                   |
| `doc_sectors`                  | setores                                                      |
| `doc_user_sectors`             | usuários do setor (escopo)                                   |
| `doc_hospitals`                | destino das chaves estrangeiras; o piloto já lê duas colunas |
| `doc_indicators`               | só a contagem da aba Setores (parte 2 usa o resto)           |

`packages/db/test/schema-confere.test.ts` confere todas: colunas, tipos e
nulidade e, como nas tabelas do piloto, padrões, índices (inclusive os
criados pelas chaves estrangeiras, `fk_doc_*`) e chaves estrangeiras com as
regras de `ON DELETE`/`ON UPDATE`. O `ON UPDATE CURRENT_TIMESTAMP` de
`updated_at` fica de fora de propósito (o código novo grava `updated_at = NOW()`
onde o PHP grava, D53, D61, D94, D98). `doc_system_settings` não entra (só a
parte 2 a usa).

Toda tabela do schema tem linha em `deploy/vps/mariadb/webapp-privilegios.txt`
(o `apps/api/test/integracao/usuario-do-banco.test.ts` exige): as `doc_*`
entraram com origem `drizzle` e sem privilégio (`-`), menos `doc_documents`
e `doc_hospitals`, que mantêm as leituras por coluna do piloto
(`SELECT(layout_id)`, `SELECT(is_active,deleted_at)`) e passaram de
`sql-opcional` a `drizzle` — o instalador sempre cria as tabelas do módulo
(`install.php` aplica `sql/modules/*.sql`), então o provisionamento passa a
exigir que existam. Os privilégios das rotas estão planejados no §6.6.

---

## 10. Dependências

| Pacote               | Versão         | Onde                    | Por quê                                                                                                                                             |
| -------------------- | -------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wasmagic`           | 1.0.12 (exata) | `apps/api`              | libmagic 5.48 em WebAssembly para o MIME real (§6.2, X15); publicado em 13/10/2026, licença BSD-2-Clause, sem dependências nem script de instalação |
| `@fastify/multipart` | 10.1.9         | `apps/api` (já existia) | envio em fluxo (§6.1)                                                                                                                               |

O `wasmagic` fica fora do bundle do esbuild (dependência do npm, como as
demais), e o `.wasm` vai junto no `pnpm deploy --prod` (arquivo do pacote).

---

## 11. Defeitos do PHP achados no porte

Reproduzidos no PHP 8.4.28 (`/opt/php84/bin/php -S 127.0.0.1:8101`) sobre o
banco do ambiente de testes (`scripts/ambiente-testes.php`), com a raiz
pública de teste de §7.5. Nenhum foi corrigido nesta etapa. PD21 a PD24
vieram da verificação da 1ª revisão (§17), reproduzidos lá no PHP em `HEAD`;
PD25 e PD26, da verificação da 2ª revisão (§18), também no PHP em `HEAD`;
PD27, do fechamento (§19), reproduzido pelo teste diferencial contra o PHP
em `HEAD`.

> **Migração total (12/12/2026).** A coluna "No porte" continua dizendo o que
> foi feito na parte 1. Daqui em diante: os PD que o app já corrige ficam como
> estão; os de paridade são corrigidos só no app novo (PD2, PD15 e PD19
> esperam a decisão do dono, porque mudam regra de negócio); o PHP só recebe
> correção urgente de segurança, LGPD ou perda de dado
> ([`migracao-total.md`](migracao-total.md), §2, itens 3 e 4).

| #    | Defeito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Reprodução                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | No porte                                                                        |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| PD1  | **Remover ignora o escopo de setor** (`M/controllers/documents.php:277-294`): quem tem `documents.delete` remove documento de setor que não vê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `teste.rh` (só o setor Geral) recebeu `documents.delete`; `documents/view&id=1` (POP da Enfermagem) → "Documento não encontrado."; POST `documents/delete` com `id=1` → "Documento removido com sucesso." e `deleted_at` gravado                                                                                                                                                                                                                                                                                                                                                                           | X2                                                                              |
| PD2  | **Remover setor deixa os documentos presos ao setor removido** (`M/models/sector.php:86-94`): a confirmação promete "ficam sem setor (institucionais, visíveis a todos)", mas `sector_id` fica; quem não tem `sectors.view_all` deixa de ver os documentos, e quem tem vê o nome do setor removido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | setor "Setor Sonda" com `teste.rh` incluído e um documento nele; RH abre (200); remover o setor; o documento continua com `sector_id` 6 e RH recebe "Documento não encontrado."                                                                                                                                                                                                                                                                                                                                                                                                                            | paridade                                                                        |
| PD3  | **Editar documento de setor inativo apaga o setor** (`M/controllers/documents.php:650-653`): o documento vira institucional, visível a todos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | setor Manutenção inativado; salvar a edição do PLN-MAN-001 mandando o próprio `sector_id` → `sector_id` NULL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | X4                                                                              |
| PD4  | **Arquivo órfão** quando a gravação falha depois do upload (título > 250, código > 50, nome de arquivo > 255, validade "2027-02-30")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | três cadastros de não controlado com arquivo e título de 251 caracteres, código de 51, nome de 260 → "Erro ao salvar documento." e três arquivos novos em `uploads/documentos/hospital_1/` sem linha no banco                                                                                                                                                                                                                                                                                                                                                                                              | X6                                                                              |
| PD5  | **CSV ignora o filtro de Status** (`M/controllers/documents.php:601`): o botão leva o status (`M/views/documents/index.php:2-4`) e a exportação passa `''`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | lista com `status=pending_review` mostra só o Protocolo; `documents/export&status=pending_review` traz os quatro controlados                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | paridade                                                                        |
| PD6  | **IP da ciência forjável** (`M/includes/security.php:245-253`): `client_ip()` aceita `X-Forwarded-For` de qualquer origem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `teste.enfermagem` confirma o Protocolo com `X-Forwarded-For: 203.0.113.77` → `ip_address` = 203.0.113.77 na ciência (a auditoria, pelo `Audit::ip()`, grava 127.0.0.1)                                                                                                                                                                                                                                                                                                                                                                                                                                    | X3                                                                              |
| PD7  | **Arquivo de 50–55 MB descartado em silêncio** (`M/controllers/documents.php:170,178`): com `upload_max_filesize` 50M, o arquivo chega com erro 1; o controlado é salvo **sem o arquivo** e com "Documento cadastrado com sucesso!"; a mensagem de tamanho de `validate_upload` é inalcançável                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | PHP com `-d upload_max_filesize=1M -d post_max_size=3M` e um PDF de 1,5 MB num controlado → "Documento cadastrado com sucesso!", `file_name`/`file_path` NULL                                                                                                                                                                                                                                                                                                                                                                                                                                              | paridade (corrigir junto, com a mensagem de D66)                                |
| PD8  | **Validade aceita pela validação e recusada pelo banco**: "2027-02-30", "tomorrow", "08/31/2027" passam no `strtotime` e caem no `INSERT` → "Erro ao salvar documento." em vez de "Data de validade inválida."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | os três num cadastro de controlado → "Erro ao salvar documento."; "2027-08-31 garbage" → "Data de validade inválida."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | X5                                                                              |
| PD9  | **Ciência repetida duplica a linha do tempo e a auditoria** (`M/models/document.php:539-546`): o `INSERT IGNORE` ignora a segunda confirmação, o histórico e a auditoria não                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | dois POST `documents/acknowledge` seguidos (duplo clique) → 1 linha em `doc_document_acknowledgments`, 2 "Ciência registrada" na linha do tempo e 2 `document_acknowledged`                                                                                                                                                                                                                                                                                                                                                                                                                                | paridade                                                                        |
| PD10 | **Remover documento inexistente diz sucesso e audita** (`M/controllers/documents.php:283-288`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | POST `documents/delete` com `id=99999` → "Documento removido com sucesso." e `document_deleted` `id=99999` (a linha do tempo falha em silêncio pela chave estrangeira)                                                                                                                                                                                                                                                                                                                                                                                                                                     | X2                                                                              |
| PD11 | **Salvar usuários do setor tira os inativos** (`M/models/sector.php:126-154`): a tela só lista ativos, então salvar remove o vínculo de quem está inativo. (Até a correção 1 este item dizia também que um id inexistente "grava parte da lista e mostra erro"; não é o que acontece — ver PD24)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | leitura do código (`sector_candidate_users` só ativos; `sector_set_users` remove o que não veio)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | paridade                                                                        |
| PD12 | **Contagem "N de M usuário(s)" mistura bases**: N conta vínculos de inativos, M só ativos (`M/views/admin/sector_users.php:9-11,54`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | leitura do código                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | paridade                                                                        |
| PD13 | **.docx válido recusado**: o libmagic lê alguns `.docx` (o modelo do `python-docx`) como `application/octet-stream` → "Tipo MIME do arquivo não é permitido (application/octet-stream)."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `finfo` do PHP 8.3 e 8.4 sobre `docx/templates/default.docx` → `application/octet-stream` (corpus de §7.3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | paridade                                                                        |
| PD14 | **Categorias do filtro sem escopo** (`M/models/document.php:127-136`): o filtro lista categorias de documentos de setores que a pessoa não vê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | leitura do código                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | paridade                                                                        |
| PD15 | **Transições sem conferir o status de origem**: enviar, aprovar e devolver aceitam qualquer status por POST; aprovar um aprovado regrava `approved_by`/`approved_at` e a próxima revisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | leitura do código (`M/controllers/documents.php:501-551`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | paridade                                                                        |
| PD16 | **CSV sem neutralizar fórmulas** (`=`, `+`, `-`, `@` no começo de um campo): um título como `=HIPERLINK(...)` vira fórmula ao abrir no Excel                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | leitura do código (`csv_response`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | paridade                                                                        |
| PD17 | **Nome do arquivo cru no `Content-Disposition`** (`M/includes/security.php:179`): aspas no nome original quebram o cabeçalho e o nome chega cortado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | leitura do código (`basename` não tira aspas; o UTF-8 vai cru)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | X8                                                                              |
| PD18 | **Intervalo de revisão sem teto no servidor**: a tela limita a 60 meses, o servidor aceita qualquer número (1000 meses → próxima revisão em 2110; um número enorme estoura o ano e cai em "Erro ao salvar documento.")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | cadastro com `review_interval_months=1000` → `next_review_date` 2110-05-31                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | paridade                                                                        |
| PD19 | **Documento novo nasce em 8pt quando o layout não tem fonte e tamanho padrão** (`assets/documentos/doc-form.js:41-53`, `core/src/DocLayout.php:271-282`): `editorConfig` manda `defaultSize` vazio, o `fillSelect` não marca nenhuma opção e o navegador fica na primeira da lista (`DocLayout::defaultSizes()`: 8pt); o layout da instalação ("Padrão A4 (retrato)") vem com `default_font`/`default_font_size` NULL                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | banco recém-instalado (`scripts/banco-local.php`): Novo documento > Escrever no sistema mostra Tamanho 8pt (o `scripts/ambiente-testes.php` contorna configurando Arial 11pt no layout, ver o comentário dele); a mesma tela do app novo mostra 8pt no mesmo banco (achado no e2e desta etapa)                                                                                                                                                                                                                                                                                                             | paridade                                                                        |
| PD20 | **Ordem das confirmações de ciência do mesmo segundo indefinida** (`M/models/document.php:568,592`): `ORDER BY da.acknowledged_at DESC` (e `da.cycle DESC, da.acknowledged_at DESC` nos ciclos anteriores) sem desempate; `acknowledged_at` tem resolução de segundo, então duas confirmações no mesmo segundo saem na ordem que o plano do MariaDB der                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | e2e `documentos-interoperacao` (antes da correção do app novo): Enfermagem confirma no PHP e Qualidade no app novo no mesmo segundo; o PHP listou Enfermagem → Qualidade (a ordem de inserção, neste caso) e o app novo, Qualidade → Enfermagem                                                                                                                                                                                                                                                                                                                                                            | X13 (desempate pelo id: no mesmo segundo, quem confirmou primeiro vem primeiro) |
| PD21 | **Conteúdo do editor dispara, em nome de quem abre, rotas que auditam** (`core/src/HtmlSanitizer.php:259-260` aceita `src` relativo; `M/controllers/documents.php:389` serve o papel sem CSP; a visualização o carrega num iframe, `M/views/documents/view.php:142`): quem tem `documents.create` grava um documento com `<img src="index.php?m=documentos&url=documents/download&id=N">` (ou `documents/export`, ou `documents/print/N&pdf=1`); cada pessoa que abre a visualização grava, sem clicar, `document_downloaded`, `documents_exported` e `document_printed` em nome próprio — inclusive de documento de setor que o autor não vê                                                                                                                                                                                                                                                      | verificação da 1ª revisão (seg-01), PHP 8.4 com o banco do ambiente de testes: `teste.manutencao` (com `documents.create`) grava pelo `documents/store` um documento do editor com as três `<img>` (o sanitizador as mantém); `teste.qualidade` só abre `documents/view&id=8` → o navegador pede `documents/print/8` e, dentro dele, as três URLs como imagem (200, duas vezes); `audit_log` ganha `document_downloaded id=6`, `documents_exported count=5, type=controlled` e `document_printed id=1, version=1` em nome de `teste.qualidade`, duas vezes; o papel responde sem `Content-Security-Policy` | X18                                                                             |
| PD22 | **Fluxo e edição conferem escopo e remoção fora de qualquer trava** (`M/controllers/documents.php:488-489` e `:208` com `document_find`; `M/models/document.php:295-311` e `:228-258` com `UPDATE`/`SELECT` só por `id` e `hospital_id`): na corrida com a remoção, o documento removido é aprovado (ou editado, com versão nova) e a pessoa recebe sucesso; a auditoria registra `document_approved` depois de `document_deleted`                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | verificação da 1ª revisão (seg-02): `php -S` 8.4 com `PHP_CLI_SERVER_WORKERS=4` (com 1 worker o servidor serializa os pedidos e não há corrida); uma sessão do MariaDB segura `SELECT ... FOR UPDATE` no documento 14 (`pending_review`) por 4 s; nesse tempo, DELETE e aprovar com CSRF → os dois 302 de sucesso; banco: `status` `approved` e `deleted_at` preenchido; linha do tempo: removido, `pending_review → approved`, ciência reiniciada, revisado; auditoria: `document_deleted id=14`, `document_approved id=14`                                                                               | X19                                                                             |
| PD23 | **Editar documento institucional com setor em foco o move para o foco** (`M/controllers/documents.php:128`: `'default_sector_id' => $document['sector_id'] ?? get_sector_id()`; `M/views/documents/form.php:120` marca a opção): com `sector_id` NULL, o `??` cai no foco também na edição; abrir Editar e clicar Atualizar sem mexer grava o setor em foco, o documento some para quem não está nele e a linha do tempo registra "Documento editado: Setor"                                                                                                                                                                                                                                                                                                                                                                                                                                       | verificação da 1ª revisão (fid-01): ALV-001 com `sector_id` NULL; `teste.qualidade` escolhe "Qualidade (QUA)" em "Setor em foco:", abre Editar (o campo Setor vem com "Qualidade (QUA)") e clica Atualizar → "Documento atualizado com sucesso!", `sector_id` 2 e histórico `{"Setor":{"de":"","para":"2"}}`; o mesmo gesto no app novo mantém `sector_id` NULL. Fixado no `documentos-fluxos` (fid-01)                                                                                                                                                                                                    | X20                                                                             |
| PD24 | **Id de usuário inexistente contado como incluído** (`M/models/sector.php:139-143`): `sector_set_users` usa `INSERT IGNORE`, e o MariaDB rebaixa a falha da chave estrangeira `fk_doc_us_user` a aviso: os ids válidos são gravados, a tela diz sucesso e o id inexistente entra em "incluído(s)" e no `add=` da auditoria. Pela tela, só com um POST montado ou se o usuário for apagado entre abrir e salvar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | verificação da 1ª revisão (fid-04): setor CCIH só com o usuário 3; marcar o 9 e injetar `user_ids[]=999999` → "Usuários do setor atualizados (2 incluído(s), 0 removido(s))."; vínculos 3 e 9; auditoria `sector=5, add=2, remove=0`. O app novo dá o mesmo (`documentos-fluxos`, fid-04)                                                                                                                                                                                                                                                                                                                  | paridade                                                                        |
| PD25 | **Validade com dia ou mês zero gravada crua** (`M/controllers/documents.php:659`: `_documents_collect_form` guarda `expiration_date` como veio; a validação usa `_documents_validade_normalizada`, o `strtotime`): "2027-08-00" vira 31/07/2027 na validação e na próxima revisão, mas o `INSERT` grava o texto "2027-08-00", que o MariaDB aceita (o `sql_mode` do VPS não tem `NO_ZERO_IN_DATE`). A tela mostra 31/07/2027 (o `format_date` normaliza) e o banco guarda outra coisa; o bloco 7 de `sql/consultas/datas-producao.sql` lista essas linhas. Pelo navegador, só com o campo trocado para texto (POST montado) ou dado legado                                                                                                                                                                                                                                                         | verificação da 2ª revisão (fid-09): POST com `expiration_date=2027-08-00` → "Documento cadastrado com sucesso!", banco `expiration_date` 2027-08-00 e `next_review_date` 2028-07-31; com "2027-00-10" → 2027-00-10 e 2027-12-10                                                                                                                                                                                                                                                                                                                                                                            | X5 (o app recusa); a exibição imita o `format_date`                             |
| PD26 | **Arquivo gravado mesmo com erro de validação** (`M/controllers/documents.php:168-181` no cadastro e `:228-237` na edição): `save_upload()` roda assim que `validate_upload()` aprova o arquivo, sem olhar os erros de `_documents_validate()` já acumulados; o formulário volta com o erro e o arquivo fica na pasta sem linha no banco. Um título só com espaços passa no `required` do navegador e o `clean()` o zera. O PD4 cobre só a falha do `INSERT`/`UPDATE`                                                                                                                                                                                                                                                                                                                                                                                                                              | verificação da 2ª revisão (fid-12): título " " com um PDF válido → "Título é obrigatório."; arquivos na pasta 4 → 5 no cadastro e 3 → 4 na edição, documentos 10 → 10 e o documento editado igual; no app novo, 422 com a mesma mensagem e a pasta igual. Fixado no `documentos-fluxos` (fid-12)                                                                                                                                                                                                                                                                                                           | X6                                                                              |
| PD27 | **Reabrir e salvar documento cujo layout ou capa foi desativado troca o layout e apaga a capa própria** (`M/views/documents/form.php:13-17,224-246`; `M/controllers/documents.php:99-103,696-719`): o formulário só lista os layouts ativos (`DocLayout::active`), então o layout gravado não aparece, nenhuma opção fica marcada e o navegador manda a primeira; na capa, a primeira opção é "Sem capa", e com `cover_layout_id` vazio o controlador grava `cover_html` NULL. Abrir Editar e clicar Atualizar sem mexer gera versão nova (contra o R31), muda o layout e apaga a capa escrita para o documento (fica só na versão anterior do histórico). O caminho comum para chegar aí é a própria Administração: excluir um layout em uso o **desativa** (`core/controllers/admin_layouts.php:470`). É o mesmo mecanismo do R22 da Intranet (`docs/piloto-intranet.md`), lá também em paridade | etapa de fechamento: documento do editor com layout de página e capa; layout e capa desativados; o formulário do PHP sai sem `selected` nos dois `<select>` → o navegador envia o primeiro layout ativo e "Sem capa"; Atualizar → "Documento atualizado com sucesso! Nova versão criada.", `current_version` 2, `layout_id` trocado, `cover_layout_id` e `cover_html` NULL; a capa própria só na versão 1. O app novo faz o mesmo com o mesmo gesto (o layout gravado não está em `layoutsPagina`). Fixado no `documentos-fluxos` ("layout e capa desativados…")                                           | paridade                                                                        |

---

## 12. Pendências e riscos

- **Implementação concluída**: as rotas, o campo `setorDocumentos` da sessão
  (§3.4) e os testes do servidor na etapa API (§13); as telas, o `externo` do
  menu e os e2e do roteiro na etapa Web (§14); a interoperação pela tela, o
  roteiro no ambiente de testes, a paridade da impressão e as medições na
  etapa Integrar (§15); a publicação (opcional, como a do piloto) na etapa
  Publicar (§16), ensaiada localmente. Falta medir no VPS (abaixo) e a
  virada dos endereços antigos (§5.3), que é decisão do dono.
- **Privilégios do usuário do Node**: concedidos por coluna (§16.1).
- **Disco, tetos e Nginx**: feitos (§16.2 a §16.4).
- **`@fastify/busboy` 3.2.7** a partir de 16/12/2026 (descarte de parte, §6.1).
- **Corrigir no PHP e no app novo juntos** (decisão do dono): PD2, PD5, PD7,
  PD9, PD11, PD12, PD13, PD14, PD15, PD16, PD18, PD19, PD24 e PD27 (com o R22
  da Intranet) — e PD1, PD3, PD4, PD6, PD8, PD10, PD17, PD20, PD21, PD22,
  PD23, PD25 e PD26 no PHP, que no app novo já saem corrigidos por X2–X6, X8,
  X13 e X18–X20.
  **Migração total (12/12/2026):** os de paridade passam a ser corrigidos só
  no app novo e os já corrigidos no app não voltam ao PHP
  ([`migracao-total.md`](migracao-total.md), §2, item 3).
- **Memória**: o detector de MIME ocupa ≈ 46 MB depois do primeiro envio
  (§6.2); o PDF do servidor continua como no piloto. Medido no contêiner na
  etapa Integrar (§15.5): o processo da API ficou entre 160 e 330 MB em todas
  as medições (o maior pico com 10 CSV de 5 000 linhas ao mesmo tempo). Sem
  teto, dezenas de CSV ao mesmo tempo derrubavam o processo; o teto da
  correção 1 (X14, carga-01) segura o pico (§15.5). Repetir no VPS com `apps/api/scripts/medir-documentos.mjs --aplicar` (num banco de teste, contra uma segunda instância da API ligada a ele; §15.5) antes de abrir
  para todos, com o `MemoryMax` da unit (`deploy/vps`, §16.6).
- **Notificações**: o link gravado pelo cron não aparece nem no PHP nem no app
  novo (D117); levar a pessoa ao documento pela notificação é melhoria a
  combinar com o dono, nos dois lados.

---

## 13. Estado no servidor (etapa API)

A etapa API (11/12/2026) implementou todo o lado do servidor desta parte em
`apps/api/src/modulos/documentos/` (§3.7), com as rotas de §3.1 exatamente
como especificadas, e os testes de §7 que não dependem das telas. Nenhuma
tela foi feita. Nenhum defeito novo do PHP apareceu nesta etapa: os
diferenciais e os fluxos no PHP vivo deram o mesmo resultado em todos os
casos fora das divergências X (a lista PD de §11 não mudou).

### 13.1 Requisitos

"Feito" = implementado no servidor e coberto pelos testes indicados; "tela"
= só aparência/interação, para a etapa Telas (o servidor já entrega os
dados). Testes: **R** = `apps/api/test/integracao/documentos-rotas.test.ts`
(inject: matriz de permissões, escopo, envio, download, fluxo, auditoria);
**G** = `apps/api/test/diferencial/documentos-regras.test.ts` (o código do
módulo PHP como oráculo, pelo harness `test/diferencial/php/documentos.php`);
**F** = `apps/api/test/diferencial/documentos-fluxos.test.ts` (PHP vivo ×
app novo sobre documentos gêmeos, e interoperação).

| D    | No servidor                                                                          | Onde                                                        | Testes                                    |
| ---- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------- | ----------------------------------------- |
| D1   | feito                                                                                | catálogo gerado, `modulo.ts`                                | verificar:permkeys                        |
| D2   | feito                                                                                | `config.perm` de cada rota                                  | R (matriz)                                |
| D3   | feito                                                                                | catálogo gerado                                             | verificar:permkeys                        |
| D4   | feito                                                                                | `modulo.ts`, `nucleo/modulos.ts` (`externo` + `LEGACY_URL`) | G (menu)                                  |
| D5   | feito                                                                                | contexto autenticado, `QUALQUER_DO_MODULO`                  | R                                         |
| D6   | feito (rotas de §3.1)                                                                | `rotas.ts`, `rotasConfiguracao.ts`, `rotasNotificacoes.ts`  | R                                         |
| D7   | feito                                                                                | CSRF do contexto autenticado                                | R                                         |
| D8   | feito no servidor (`mensagem` + `tipo`); mostrar é da tela                           | respostas das rotas                                         | F (avisos)                                |
| D9   | tela (etapa Telas)                                                                   | —                                                           | —                                         |
| D10  | tela (etapa Telas)                                                                   | —                                                           | —                                         |
| D11  | feito                                                                                | `escopo.ts`                                                 | G (escopo), R                             |
| D12  | feito                                                                                | `escopo.ts` (`filtroDeSetor`)                               | G (listas), R                             |
| D13  | feito                                                                                | `escopo.ts`, `consultas.ts`                                 | G (listas)                                |
| D14  | feito                                                                                | `setoresOferecidos`                                         | G (escopo)                                |
| D15  | feito                                                                                | `setorEmFoco` (revalida e grava 0)                          | R                                         |
| D16  | dados feitos (`GET /setor-em-foco`); seletor é da tela                               | `rotasNotificacoes.ts`                                      | R                                         |
| D17  | feito                                                                                | `PUT /setor-em-foco`                                        | F, R                                      |
| D18  | feito (X17)                                                                          | `GET /setor-em-foco`                                        | R                                         |
| D19  | feito                                                                                | `GET /controlados`                                          | G (listas), R                             |
| D20  | feito                                                                                | `consultas.ts`                                              | G (listas)                                |
| D21  | feito                                                                                | `consultas.ts`                                              | G (listas)                                |
| D22  | feito (+ desempate pelo id, X13)                                                     | `consultas.ts`                                              | G (listas)                                |
| D23  | feito                                                                                | `rotas.ts`                                                  | G (listas)                                |
| D24  | feito                                                                                | `categoriasDaLista`                                         | G                                         |
| D25  | tela (etapa Telas); dados de D19                                                     | —                                                           | —                                         |
| D26  | tela (etapa Telas); dados de D24                                                     | —                                                           | —                                         |
| D27  | dados feitos; tela (etapa Telas)                                                     | `listarDocumentos`                                          | R                                         |
| D28  | tela (etapa Telas)                                                                   | —                                                           | —                                         |
| D29  | feito                                                                                | `GET /nao-controlados`                                      | G (listas), R                             |
| D30  | dados feitos (observações em 300, X13); tela (etapa Telas)                           | `listarDocumentos`                                          | R                                         |
| D31  | feito                                                                                | `GET /controlados/csv`, `/nao-controlados/csv`              | R                                         |
| D32  | feito                                                                                | `rotas.ts`                                                  | R                                         |
| D33  | feito                                                                                | `csv.ts`                                                    | G (byte a byte)                           |
| D34  | feito                                                                                | `rotas.ts`                                                  | R                                         |
| D35  | feito                                                                                | `rotas.ts`                                                  | sem teste automático (falha do banco)     |
| D36  | dados feitos (`GET /formulario`); tela (etapa Telas)                                 | `rotas.ts`                                                  | R                                         |
| D37  | dados feitos (`GET /documentos/:id/formulario`); tela (etapa Telas)                  | `rotas.ts`                                                  | R                                         |
| D38  | tela (etapa Telas)                                                                   | —                                                           | —                                         |
| D39  | tela (etapa Telas); os campos são os de `CamposDocumento`                            | —                                                           | —                                         |
| D40  | tela (etapa Telas)                                                                   | —                                                           | —                                         |
| D41  | tela (etapa Telas); layouts do editor no formulário                                  | —                                                           | —                                         |
| D42  | notas gravadas na versão (servidor); tela (etapa Telas)                              | `rotas.ts`, `versoes.ts`                                    | F                                         |
| D43  | status inicial tratado na coleta (servidor); tela (etapa Telas)                      | `regras.ts`                                                 | G                                         |
| D44  | tela (etapa Telas)                                                                   | —                                                           | —                                         |
| D45  | tela (etapa Telas)                                                                   | —                                                           | —                                         |
| D46  | sanitizador e capa vazia no servidor; a montagem é da tela                           | `regras.ts` (`capaOuVazio`)                                 | G, F                                      |
| D47  | feito                                                                                | `regras.ts`                                                 | G (400 sorteados), F                      |
| D48  | feito                                                                                | `regras.ts`                                                 | G                                         |
| D49  | feito (X5)                                                                           | `regras.ts`, `nucleo/datas.ts`                              | G (domínio e divergências)                |
| D50  | feito                                                                                | `regras.ts`                                                 | G, F                                      |
| D51  | feito                                                                                | `rotas.ts`                                                  | R, F                                      |
| D52  | feito (422 com `erros`; X9 é da tela)                                                | `rotas.ts`                                                  | R, F                                      |
| D53  | feito (X10)                                                                          | `rotas.ts`                                                  | F                                         |
| D54  | feito                                                                                | `rotas.ts`                                                  | F                                         |
| D55  | feito                                                                                | `rotas.ts`                                                  | R, F                                      |
| D56  | feito                                                                                | `ajustarParaEdicao`                                         | G (edição), F                             |
| D57  | feito                                                                                | `rotas.ts`                                                  | R, F                                      |
| D58  | feito (422)                                                                          | `rotas.ts`                                                  | R                                         |
| D59  | feito                                                                                | `houveMudanca`                                              | G (edição), F                             |
| D60  | feito                                                                                | `guardarVersao`, `subirVersao`                              | F                                         |
| D61  | feito                                                                                | `rotas.ts`                                                  | F                                         |
| D62  | feito                                                                                | `rotas.ts`                                                  | F                                         |
| D63  | feito                                                                                | `rotas.ts`                                                  | F                                         |
| D64  | feito                                                                                | `regras.ts`                                                 | G                                         |
| D65  | dados feitos (`DetalheDocumento`)                                                    | `consultas.ts`                                              | R                                         |
| D66  | feito (X15)                                                                          | `validarArquivo`, `mimeReal`                                | G (corpus), R, F                          |
| D67  | feito (PD7, X7)                                                                      | `rotas.ts`, `arquivos.ts`                                   | R                                         |
| D68  | feito                                                                                | `gravarArquivo`                                             | R, F                                      |
| D69  | feito                                                                                | `GET /documentos/:id/arquivo`                               | R, F                                      |
| D70  | feito (X8)                                                                           | `enviarArquivo`                                             | R                                         |
| D71  | feito                                                                                | `GET /documentos/:id/versoes/:versaoId/arquivo`             | R, F                                      |
| D72  | feito                                                                                | `DELETE /documentos/:id`                                    | F                                         |
| D73  | dados feitos (`DetalheDocumento`)                                                    | `GET /documentos/:id`                                       | R, F                                      |
| D74  | dados feitos (`DetalheDocumento`); tela (etapa Telas)                                | `GET /documentos/:id`                                       | R                                         |
| D75  | dados feitos (`DetalheDocumento`); tela (etapa Telas)                                | `GET /documentos/:id`                                       | R                                         |
| D76  | dados feitos (`DetalheDocumento`); tela (etapa Telas)                                | `GET /documentos/:id`                                       | R                                         |
| D77  | dados feitos (`DetalheDocumento`); tela (etapa Telas)                                | `GET /documentos/:id`                                       | R                                         |
| D78  | dados feitos (`DetalheDocumento`); tela (etapa Telas)                                | `GET /documentos/:id`                                       | R                                         |
| D79  | dados feitos (`DetalheDocumento`); tela (etapa Telas)                                | `GET /documentos/:id`                                       | R                                         |
| D80  | dados feitos (`DetalheDocumento`); tela (etapa Telas)                                | `GET /documentos/:id`                                       | R                                         |
| D81  | dados feitos (`DetalheDocumento`); tela (etapa Telas)                                | `GET /documentos/:id`                                       | R                                         |
| D82  | dados feitos (`DetalheDocumento`); tela (etapa Telas)                                | `GET /documentos/:id`                                       | R                                         |
| D83  | feito                                                                                | `/papel`, `/papel/pagina`, `/pdf`                           | R                                         |
| D84  | feito                                                                                | `resolverPapel`                                             | R                                         |
| D85  | dados feitos (`DadosPapelDocumento`); a barra é da tela (X12)                        | `GET /documentos/:id/papel`                                 | R                                         |
| D86  | feito (o PDF do servidor também grava, §13.2)                                        | `rotas.ts`                                                  | R (imprimir=1 com e sem documents.export) |
| D87  | feito                                                                                | `conteudoSanitizado`                                        | R                                         |
| D88  | feito (motor do piloto)                                                              | `papel.ts`, `nucleo/documentos`                             | R                                         |
| D89  | feito (409)                                                                          | `documentoControlado`                                       | R                                         |
| D90  | feito                                                                                | `/enviar-para-revisao`                                      | F, R                                      |
| D91  | feito                                                                                | `/aprovar`                                                  | F, R                                      |
| D92  | feito                                                                                | `/devolver`                                                 | F, R                                      |
| D93  | feito                                                                                | `/marcar-revisado`                                          | F, R                                      |
| D94  | feito                                                                                | `mudarStatus`, `redefinirCiencia`                           | F                                         |
| D95  | feito (nada é enviado)                                                               | —                                                           | leitura do código                         |
| D96  | feito (X3)                                                                           | `/ciencia`, `confirmarCiencia`                              | F, R                                      |
| D97  | feito                                                                                | `versoes.ts`                                                | F                                         |
| D98  | feito                                                                                | `redefinirCiencia`                                          | F                                         |
| D99  | dados feitos                                                                         | `confirmacoesDoDocumento`                                   | R                                         |
| D100 | feito                                                                                | `registrarEvento`                                           | F                                         |
| D101 | feito (X2)                                                                           | `DELETE /documentos/:id`                                    | R, F                                      |
| D102 | permissões e menu feitos; o painel é da tela                                         | `rotasConfiguracao.ts`, `modulo.ts`                         | R, G (menu)                               |
| D103 | tela (etapa Telas) (rotas da web, §5.3)                                              | —                                                           | —                                         |
| D104 | dados feitos (`GET /configuracao/setores`); tela (etapa Telas)                       | `rotasConfiguracao.ts`                                      | R                                         |
| D105 | tela (etapa Telas)                                                                   | —                                                           | —                                         |
| D106 | feito                                                                                | `POST /configuracao/setores`                                | F, R                                      |
| D107 | feito                                                                                | `PUT /configuracao/setores/:id`                             | F, R                                      |
| D108 | feito                                                                                | `DELETE /configuracao/setores/:id`                          | F, R                                      |
| D109 | dados feitos                                                                         | `GET /configuracao/setores/:id/usuarios`                    | R                                         |
| D110 | feito                                                                                | `PUT /configuracao/setores/:id/usuarios`                    | F, R                                      |
| D111 | dados feitos (`GET /configuracao/categorias`); tela (etapa Telas)                    | `rotasConfiguracao.ts`                                      | R                                         |
| D112 | tela (etapa Telas)                                                                   | —                                                           | —                                         |
| D113 | feito                                                                                | `POST /configuracao/categorias`                             | F, R                                      |
| D114 | feito                                                                                | `PUT /configuracao/categorias/:id`                          | F                                         |
| D115 | feito                                                                                | `DELETE /configuracao/categorias/:id`                       | F                                         |
| D116 | tela (etapa Telas)                                                                   | —                                                           | —                                         |
| D117 | feito                                                                                | `GET /notificacoes`                                         | R                                         |
| D118 | feito                                                                                | `POST /notificacoes/:id/lida`                               | F, R                                      |
| D119 | feito                                                                                | `POST /notificacoes/marcar-todas-lidas`                     | F, R                                      |
| D120 | feito                                                                                | `DELETE /notificacoes/:id`                                  | F, R                                      |
| D121 | feito (X17)                                                                          | `GET /notificacoes/contagem`                                | R                                         |
| D122 | feito (X17)                                                                          | `GET /situacao`                                             | R                                         |
| D123 | feito                                                                                | `auditar()` de cada rota                                    | F (todas as linhas), R                    |
| D124 | servidor feito (CSV em dd/mm/aaaa, `diasAte`); a formatação na tela é da etapa Telas | `csv.ts`, `nucleo/datas.ts`                                 | G, R                                      |

### 13.2 Decisões desta etapa

- **PDF do servidor audita como a impressão**: `GET /documentos/:id/pdf`
  grava `document_printed` com `id=N, version=V`, o mesmo de
  `papel/pagina?imprimir=1` com `documents.export` (D86) — baixar o PDF é
  imprimir. Sem `documents.export`, a página não grava nada (como no PHP).
- **X4 na prática**: só quem tem o escopo total (admin, `sectors.view_all`)
  chega a editar documento de setor inativo — o escopo dos demais só tem
  setores ativos (D11), então o documento nem abre para eles, no PHP e no app
  novo. Para esses, o setor inativo do próprio documento continua; outro
  setor inativo, ou o cadastro, recusam (G).
- **Validade**: gravada normalizada (`AAAA-MM-DD`), comparada como o PHP com o
  texto digitado — "2027-8-31" contra o "2027-08-31" gravado é versão nova e
  aparece no diff do histórico, nos dois lados (D59; o navegador sempre manda
  `AAAA-MM-DD`, então pela tela não acontece). Fora do domínio de X5 o PHP
  aceita e o porte recusa: a lista está no teste "fora do domínio" de G.
- **Configuração em transação** (a regra X10 estendida): remover setor
  (vínculos + `deleted_at` + foco), salvar usuários do setor e editar
  categoria vão numa transação só; o resultado no banco é o do PHP (F).
- **Pedido acima de 55 MiB**: com `Content-Length`, 413 antes de ler o corpo
  (X7); sem `Content-Length` (envio em pedaços), a conexão é encerrada ao
  passar de 55 MiB — não há como responder antes de ler.
- **Envio em fluxo e memória** (§6.1): medido no teste "envio de 45 MiB em
  fluxo" de R, com o coletor rodando a cada amostra: o que fica vivo no heap
  e nos `ArrayBuffer` durante o envio é de 7,1 MiB a mais com um arquivo de
  15 MiB e de 7,1 a 15 MiB a mais com um de 45 MiB (o bloco de 7 MiB do
  detector de MIME e os pedaços em trânsito; nunca o arquivo). Sem o coletor
  a cada amostra, o pico de lixo chega a ~40 MiB nos dois tamanhos e é
  recolhido depois.
- **X15 observado**: no corpus, o libmagic 5.45 do PHP 8.4 (o da produção)
  lê um arquivo de 7,5 MiB de um caractere só com bytes binários no fim como
  `application/SIMH-tape-data` (ele examina também o fim do arquivo) e o
  recusa; o 5.43 do PHP 8.3 e o 5.48 do porte o leem como `text/plain`. Com
  texto de verdade do mesmo tamanho os três concordam. O caso fica num teste
  próprio de G, que aceita os dois resultados do PHP.
- **E-mails**: nenhum, como decidido em §5.1 e D95.
- **Aviso de cada ação**: o texto do flash do PHP volta em `mensagem` (e o
  `tipo` quando não é sucesso); F compara os dois textos em todos os passos.

### 13.3 Testes desta etapa

| Arquivo                                      | Casos | O que cobre                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------- | ----: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/integracao/documentos-rotas.test.ts`   |    62 | as 38 rotas × sem a chave, com a chave, admin e negação individual vencendo o grupo (403 antes do corpo); escopo (outro setor com e sem `sectors.view_all`, sem setor); CSRF, 401, módulo desativado; envio (formato do nome salvo, tipos proibidos, PDF com nome `.docx`, caminho no nome, acima de 50 MiB, acima de 55 MiB, X6, X14, heap); download (X8, `../`, link para fora, documento de outro setor); fluxo, ciência, papel, auditoria, CSV, configuração e notificações |
| `test/diferencial/documentos-regras.test.ts` |    18 | `clean`, `sanitize_int`, extensão, `basename`; validade (600 sorteadas + divergências de X5), `somarMeses` (≈ 1 000 pares), `days_until`; coleta + validação (400 formulários sorteados) e edição (200, com "versão nova?" e o diff do histórico); escopo por pessoa e unidade; 200 listas sorteadas; categorias; CSV (200 arquivos byte a byte); `validate_upload` e MIME (corpus gerado na hora, com arquivos acima de 7 MiB); menu por pessoa                                 |
| `test/diferencial/documentos-fluxos.test.ts` |    16 | PHP vivo × app novo: cadastro controlado com arquivo, erros, edição sem e com mudança, enviar/devolver/aprovar/revisar, ciência dupla, remover; editor não controlado com capa; interoperação (abrir e baixar o do outro lado, atual e versão; aprovação começada num lado e terminada no outro; ciência nos dois lados; nome com caminho; outro setor); setores, usuários do setor, categorias, setor em foco e notificações                                                    |

Os três rodam com o PHP local (8.3) e com o da produção
(`PHP_BIN=/opt/php84/bin/php`).

### 13.4 O que fica para as próximas etapas

- **Telas** (D9, D10, D16, D25–D28, D38–D45, D74–D82, D85, D103, D105, D112,
  D116 e a formatação de D124, com `expiry_label`/`expiry_class`/`format_bytes`
  de §7.1) e os e2e do roteiro (§7.6): feitos na etapa Web (§14).
- **Interoperação pela tela** (§7.4): feita na etapa Integrar (§15).
- **Publicar**: privilégios (§6.6, §12), disco (§6.5), tetos no
  `webapp.env` — feitos na etapa Publicar (§16).

---

## 14. Estado nas telas (etapa Web)

A etapa Web (11/12/2026) fez as telas desta parte em `apps/web` sobre as
rotas de §3.1, com o visual e o fluxo das views do PHP (comparadas lado a
lado com o PHP 8.4 no mesmo banco do ambiente de testes: listas, visualização
do POP, edição, papel, setores e usuários do setor), e os e2e do roteiro
(§7.6). Os itens que em §13.1 estavam como "tela (etapa Telas)" estão feitos
na web:

| D                          | Na tela                                                                                                                                                                                 | Onde (`apps/web/src/...`)                                  | E2E (`apps/web/e2e/...`)                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| D4                         | feito: itens da parte 1 no roteador, os da parte 2 (Dashboard, Indicadores, Planos de Ação) com navegação normal para o PHP; item ativo pela tela                                       | `menus.ts`, `componentes/Shell.tsx`                        | `documentos-listas` (DOC-01), `documentos-permissoes` (DOC-32)                                                          |
| D5                         | feito: módulo desativado → 404 antes de tudo; sem permissão no módulo → 403                                                                                                             | `paginas/documentos/comum.tsx` (`AreaDosDocumentos`)       | `documentos-permissoes` (DOC-37, módulo desativado)                                                                     |
| D8                         | feito: os quatro tipos do `_doc_flash_html` (com "info"), com o ícone de cada um, somem em 5 s; erros de validação um por linha                                                         | `avisos.tsx` (`avisarDocumentos`)                          | todos (aviso exato de cada ação)                                                                                        |
| D9, D10                    | feito: estados de carregando, falha e vazio em todas as telas; 404/403 nas páginas de erro do PHP                                                                                       | `comum.tsx`, `componentes/Estados.tsx`                     | `documentos-permissoes`                                                                                                 |
| D16                        | feito: seletor "Setor em foco:" no topo das telas `/documentos/*`, com os selos do PHP; trocar recarrega as listas                                                                      | `paginas/documentos/SeletorDeSetor.tsx`                    | `documentos-listas` (DOC-02), `documentos-configuracao` (DOC-29)                                                        |
| D19–D28, D31–D35           | feito: colunas, selos de status e situação, filtros (validade, status, categoria, busca) na URL, ordem, "Total", paginação de 20, CSV baixado, vazio com e sem foco                     | `paginas/documentos/Listas.tsx`, `comum.tsx` (`Paginacao`) | `documentos-listas` (DOC-03, paginação)                                                                                 |
| D29, D30                   | feito: lista dos não controlados (origem "Editor · vN" ou a extensão, observações numa linha, remover com a confirmação do PHP)                                                         | `Listas.tsx`                                               | `documentos-listas`                                                                                                     |
| D36–D46                    | feito: formulário novo e de edição com todos os campos, arquivo ou editor (o do piloto), layout/fonte/tamanho/capa, notas da versão, status inicial pela permissão                      | `paginas/documentos/Formulario.tsx`                        | `documentos-fluxos` (DOC-05, 06, 07, 10, 11, X9), `documentos-editor` (DOC-12 a 16), `documentos-permissoes` (operador) |
| D73–D82                    | feito: cabeçalho, selos, Informações (com o `empty()` do PHP), pré-visualização, ciência por ciclo, históricos, Documento/Arquivo, Ações por status e permissão                         | `paginas/documentos/Visualizacao.tsx`                      | `documentos-fluxos` (DOC-04, 08, 09, 19), `documentos-permissoes` (DOC-32, 34, 36)                                      |
| D83–D88                    | feito: papel fora do shell com a barra do PHP, versão do histórico, "Imprimir / Salvar em PDF", impressão automática com `?imprimir=1`, "Baixar PDF" (X11)                              | `paginas/documentos/Papel.tsx`                             | `documentos-fluxos` (DOC-18), `documentos-editor` (DOC-16, 17)                                                          |
| D66–D72 (envio e download) | feito: links simples para as rotas de download (o navegador baixa); os avisos do 303 viram o aviso da tela pelo mapa fixo `AVISOS_POR_CODIGO`                                           | `Listas.tsx`, `Visualizacao.tsx`, `comum.tsx`              | `documentos-fluxos` (DOC-07: bytes iguais ao enviado, versão), `documentos-permissoes` (DOC-36)                         |
| D89–D101                   | feito: enviar, aprovar, devolver, marcar revisado, ciência e remover, com o aviso do PHP na própria visualização                                                                        | `Visualizacao.tsx`                                         | `documentos-fluxos`, `documentos-permissoes`                                                                            |
| D102–D116                  | feito: painel "Documentos — configuração" com as abas, setores (contagens, janela de novo/editar, inativar, remover), usuários do setor (filtro, marcar visíveis, contador), categorias | `paginas/admin/documentos/*`, `componentes/Janela.tsx`     | `documentos-configuracao` (DOC-28, 29), `documentos-permissoes` (só `sectors.view`)                                     |
| D103                       | as rotas de §3.5 existem na web; os endereços antigos do PHP (`index.php?m=documentos&url=...`) só mudam de lado na virada, pelo Nginx (§5.3)                                           | `main.tsx`                                                 | —                                                                                                                       |
| D117–D122                  | feito: notificações do módulo (abas, marcar como lida, remover, marcar todas) e o contador no topo (atualiza a cada 60 s)                                                               | `paginas/documentos/Notificacoes.tsx`, `Sino.tsx`          | `documentos-listas` (notificações)                                                                                      |
| D124                       | feito: datas dd/mm/aaaa, `format_bytes` e `file_icon` portados em `packages/shared` (`formatarBytes`, `iconeDoArquivo`) com diferencial contra o PHP                                    | `packages/shared/src/documentos/catalogo.ts`               | `apps/api/test/diferencial/documentos-contratos.test.ts`                                                                |

Em todas: celular sem rolagem lateral (tabelas viram cartões com o rótulo de
cada coluna), teclado e rótulos acessíveis, nenhum erro de console nem recusa
de CSP (`vigiar` em cada teste) e o service worker sem nada de `/app/api/` em
cache, downloads inclusive (`documentos-permissoes`).

### 14.1 Decisões desta etapa

- **Sino do topo**: o PHP mostra no topo o sino unificado do núcleo; aqui o
  topo das telas de Documentos mostra só o contador das notificações do
  módulo (D117), que leva à tela de notificações. O sino unificado é do
  núcleo e vem com ele.
  > **Etapa 1 da migração total, web (12/12/2026).** O sino unificado chegou
  > (`porte-nucleo.md`, §13): o contador de Documentos no topo
  > (`SinoDosDocumentos`, `Sino.tsx`) saiu e o do topo, em todas as telas, é
  > o do sino — as não lidas de todos os módulos, como no PHP. A tela de
  > notificações do módulo continua igual, e as ações dela atualizam o sino.
- **Menu "Configuração dos módulos"** na Administração: só com o item
  Documentos (o único módulo com painel no app novo), visível com
  `sectors.view` ou `categories.view`.
- **Sem bloqueio ao sair do formulário**: o PHP marca o formulário com
  `noWarn` (sair não pergunta nada); aqui também não há aviso de saída, mas o
  formulário alterado conta como "algo por salvar" para a faixa de sessão
  encerrada (web-06), como o editor da Intranet.
- **Erros da configuração dentro da janela** (nome vazio, categoria
  repetida): a janela continua aberta com o erro; no PHP a página recarrega
  com o aviso e a janela fechada. O texto é o mesmo.
- **Janela acessível** (`componentes/Janela.tsx`): foco no primeiro campo ao
  abrir, Tab preso, Esc ou fundo fecham e o foco volta ao botão. O e2e achou
  dois defeitos dela, corrigidos com regressão: o foco ia para o "Fechar" do
  cabeçalho, e a cada letra digitada a janela devolvia o foco ao primeiro
  campo (o efeito dependia da função `fechar`, recriada a cada render).
- **CSV pela `api.baixar`** (fetch com a sessão, nome do arquivo do
  servidor): o PHP abre o endereço do CSV; o arquivo e o nome são os mesmos.
- **Pré-visualização sem a barra** (X12): o iframe da visualização mostra só
  o papel; a barra fica na tela do papel.
- **Contagens dos setores**: a comparação lado a lado achou um defeito da
  etapa API (todas as linhas com as mesmas contagens: o `id` sem tabela nas
  subconsultas correlatas); corrigido em `rotasConfiguracao.ts` com teste em
  `documentos-rotas.test.ts` que falha sem a correção.
- **Título do documento**: código e título com espaço entre eles no `<h1>`
  (o nome acessível e o texto copiado saem "POP-ENF-001 POP — ...", como no
  PHP).
- **Fonte e tamanho do documento novo** seguem o PHP (PD19): sem padrão no
  layout, a primeira opção da lista. O e2e do DOC-06 configura o layout com
  Arial 11pt durante o teste, como o ambiente de testes faz.
- **Depois da 1ª revisão** (§17): sair do formulário cancela o envio em
  andamento (web-01); "Baixar" sem sessão ou no teto volta à entrada ou ao
  documento em vez de mostrar o JSON (web-02); o seletor do topo segue o
  setor em foco trocado em outra aba (web-03); as caixas dos usuários do
  setor sobrevivem à rede cair e voltar (web-04); a lista mostra
  "Atualizando…" enquanto a busca nova não chega (web-05); a página de erro
  do módulo não mostra o seletor do setor (fid-05); e o setor inativo
  mantido aparece no campo Setor (fid-02/web-06).

### 14.2 Contas e dados do e2e

`e2e/apoio/contas.ts` recria os perfis do ambiente de testes (§7.6):
Qualidade (preset Gestor + layouts, setor Qualidade, vê todos os setores),
Enfermagem (leitura e ciência; Enfermagem e Geral), RH (leitura, ciência e
`documents.delete`, para o X2; Geral), funcionário (Manutenção e Geral),
primeiro acesso (troca obrigatória; Enfermagem), operador (preset Operador:
cria sem aprovar; Qualidade) e só `sectors.view`. `e2e/apoio/documentos.ts`
recria os setores, os vínculos, os cinco documentos de exemplo, uma ciência e
três notificações; tudo fictício. Os documentos que os testes criam levam
"E2E " no título e são apagados na execução seguinte; os uploads vão para a
pasta temporária do e2e (`UPLOADS_DIR`), nunca para `uploads/` do repositório.

### 14.3 O que fica para as próximas etapas

- **Interoperação pela tela** (§7.4): feita na etapa Integrar (§15), com o
  papel do mesmo documento aberto no PHP e no app novo com 0 pixel de
  diferença (§15.4).
- **Cron e e-mails** continuam no PHP (§5.1, §5.2).
- **Publicar**: privilégios do usuário do Node em `doc_*` e `notifications`
  (§6.6), disco (§6.5), tetos no `webapp.env` — feitos na etapa Publicar
  (§16).
- **Corrigir junto nos dois lados** (decisão do dono): os PD de §11 marcados
  "paridade", agora também o PD19.

---

## 15. Integração com o PHP vivo (etapa Integrar)

A etapa Integrar (11/12/2026) pôs o app novo e o PHP para trabalhar no mesmo
banco e na mesma pasta de uploads e conferiu, pela tela, que um lado vê
exatamente o que o outro fez; rodou os casos do roteiro da parte 1 num banco
semeado pelo `scripts/ambiente-testes.php`; comparou a impressão dos dois
lados pixel a pixel; e mediu envio, lista e CSV. Achou um defeito do app novo
(o menu do celular, §15.6) e uma diferença de ordem que vem de um defeito do
PHP (PD20, §15.6); os dois foram corrigidos no app novo com teste de
regressão. Nenhum arquivo do PHP foi alterado.

### 15.1 Rodada limpa

Com `node_modules` e todos os `dist` apagados e o banco recriado
(`php scripts/banco-local.php unificar_doc1_int --recriar` → "143 tabelas"):
`pnpm install --frozen-lockfile`, `pnpm typecheck` (5 projetos), `pnpm lint`,
`pnpm verificar:permkeys` ("8 módulos, 248 permissões"), `pnpm test` (shared
36, db 59, documentos 51, api 677 + 4 pulados) e `pnpm e2e` (108) passaram na
primeira execução, sem nada a corrigir. Rodada final, depois das correções e
dos testes novos desta etapa: `pnpm typecheck`, `pnpm lint` e
`pnpm verificar:permkeys` sem erro, `pnpm test` com api 681 + 4 pulados (58
arquivos), `pnpm e2e` com 114 e `php tests/caracterizacao/verificar.php` com
"OK: 7 alvo(s)".

### 15.2 Interoperação pela tela

`apps/web/e2e/documentos-interoperacao.spec.ts` (Playwright, PHP 8.3 do
`php -S` do e2e e a API de produção no mesmo banco e no mesmo `uploads/`,
§7.5). Cada teste lê a visualização dos dois lados do mesmo jeito (título,
selos, Informações, ciência do ciclo e ciclos anteriores, linha do tempo,
"Versão vN", versões, quadro Arquivo/Documento, botões do topo e Ações) e
compara quadro a quadro; as listas também (a mesma linha nos dois lados).

| Teste                         | O que faz                                                                                                                                                                                                                                                                                                         |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| criado no PHP, fechado no app | PHP cadastra controlado com PDF (rascunho); o app baixa os mesmos bytes, edita o título, troca o arquivo (v2, TXT), envia para revisão e aprova; o PHP mostra a mesma visualização e a mesma linha na lista e baixa o atual (TXT) e a v1 (PDF) com os bytes enviados; o app baixa a v1 do PHP                     |
| criado no app, fechado no PHP | app cria no editor com capa e lista numerada (rascunho); o editor do PHP abre o conteúdo; salvar sem mexer não gera versão (R31 cruzado); o PHP acrescenta um passo, muda validade e notas (v2), envia e aprova; o app mostra a mesma visualização, o papel atual e o da v1; reabrir e salvar no app não versiona |
| ciência nos dois lados        | Enfermagem confirma no PHP, Qualidade no app; ordem e ciclo iguais; nova versão no PHP abre o ciclo seguinte com o anterior em "Histórico de ciências anteriores" nos dois lados; Enfermagem confirma de novo                                                                                                     |
| notificações do cron          | documento vencendo em 10 dias criado no app; `php cron.php --module=documentos` (o cron fica no PHP, §5.2); "Documento vence em 10 dias: ..." com a mesma mensagem e a mesma contagem nos dois lados; lida no app → lida no PHP; removida no PHP → some do app                                                    |
| configuração cruzada          | categoria criada no painel do PHP aparece no formulário do app; setor criado no app aparece no formulário do PHP                                                                                                                                                                                                  |
| remover                       | removido no app → "Documento não encontrado." no PHP; removido no PHP → "Documento não encontrado." no app                                                                                                                                                                                                        |

Os seis passaram; com `interoperacao-php.spec.ts` (a Intranet do piloto) e
`--repeat-each 2`, 54 de 54. A comparação achou uma diferença (a ordem da
ciência no mesmo segundo, §15.6); depois da correção, os seis quadros saíram
iguais em todos os passos. O teste da ciência espera o segundo seguinte entre
as duas confirmações para não depender do desempate que o PHP não define
(PD20).

### 15.3 Casos do roteiro no ambiente de testes

Banco semeado por `scripts/ambiente-testes.php ... --recriar` (as contas e os
documentos que o roteiro cita), com a API de produção em `/app` e o PHP 8.4 ao
lado (os links do menu para a parte 2). Cada caso de
`docs/roteiro-de-testes/documentos.md` da parte 1 foi feito no app novo com
Playwright, passo a passo como o roteiro manda (cliques, digitação, contas do
roteiro), conferindo o resultado esperado de cada passo. Resultado: **30
casos, 27 OK, 3 parciais (a parte que é da parte 2), nenhuma falha.**

| Caso   | Resultado | Observação                                                                                                                                                               |
| ------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DOC-01 | parcial   | menu igual ao do PHP; o Dashboard (cartões e quadros) é da parte 2 e abre no PHP                                                                                         |
| DOC-02 | OK        |                                                                                                                                                                          |
| DOC-03 | OK        | CSV baixado com a busca `POP-ENF` aplicada (1 linha)                                                                                                                     |
| DOC-04 | OK        | próxima revisão 29/02/2028 (a cada 6 meses)                                                                                                                              |
| DOC-05 | OK        | 30/06/2027 e 29/02/2028                                                                                                                                                  |
| DOC-06 | OK        |                                                                                                                                                                          |
| DOC-07 | OK        |                                                                                                                                                                          |
| DOC-08 | OK        | o roteiro não diz o setor do documento novo; sem setor ele é institucional e a Enfermagem o vê (igual no PHP, que também começa em "— Sem setor —"); feito com Qualidade |
| DOC-09 | OK        | idem DOC-08                                                                                                                                                              |
| DOC-10 | OK        | idem DOC-08; ano 0027 digitado no campo de data do navegador (o mesmo gesto nos dois lados)                                                                              |
| DOC-11 | OK        | a versão continua v1                                                                                                                                                     |
| DOC-12 | OK        | idem DOC-08                                                                                                                                                              |
| DOC-13 | OK        |                                                                                                                                                                          |
| DOC-14 | OK        |                                                                                                                                                                          |
| DOC-15 | OK        |                                                                                                                                                                          |
| DOC-16 | OK        | capas conferidas no HTML do papel e na captura                                                                                                                           |
| DOC-17 | OK        |                                                                                                                                                                          |
| DOC-18 | OK        | 2 versões anteriores no histórico                                                                                                                                        |
| DOC-19 | OK        |                                                                                                                                                                          |
| DOC-28 | OK        |                                                                                                                                                                          |
| DOC-29 | OK        | "5 de 16 usuário(s)"                                                                                                                                                     |
| DOC-30 | OK        |                                                                                                                                                                          |
| DOC-31 | OK        |                                                                                                                                                                          |
| DOC-32 | OK        |                                                                                                                                                                          |
| DOC-33 | parcial   | só o menu; os cartões do Dashboard do funcionário são da parte 2                                                                                                         |
| DOC-34 | OK        |                                                                                                                                                                          |
| DOC-35 | parcial   | a parte de documentos (403 na tela e na API); os indicadores do passo 3 são da parte 2                                                                                   |
| DOC-36 | OK        |                                                                                                                                                                          |
| DOC-37 | OK        |                                                                                                                                                                          |
| DOC-38 | OK        | depois da correção do menu do celular (§15.6); no celular a Enfermagem não vê "Imprimir" no papel, como no PHP (`documents.export`)                                      |

DOC-20 a DOC-27 (indicadores, fórmulas, lançamentos, importação, planos de
ação) não se aplicam: são da parte 2 e continuam no PHP.

### 15.4 Paridade da impressão

`apps/api/test/diferencial/documentos-impressao.test.ts` abre o papel do mesmo
documento no PHP (`documents/print/{id}`, com e sem `&version=N`) e no app
novo (`/documentos/documentos/:id/papel/pagina`) no Chromium com
`deviceScaleFactor` 1, e compara o HTML (sem a barra e o nonce), a captura da
página inteira e o PDF da impressão (`page.pdf`) e o "Baixar PDF" do servidor.
Casos: layout A4 timbrado com o modelo de capa institucional, tabela e lista;
capa própria e várias páginas; não controlado em A5 com CSS do layout e várias
páginas; versão 1 do histórico. Resultado, com o PHP 8.3 e com o 8.4: HTML
igual, **0 pixel diferente** nas capturas, PDFs com o mesmo número de páginas,
tamanhos e caixas, e 0 pixel diferente nas páginas rasterizadas do `page.pdf`;
o "Baixar PDF" do servidor, que embute as imagens do layout como `data:`,
abaixo de 0,1 % dos pixels. Com `PARIDADE_SAIDA=<pasta>` o teste grava as
capturas lado a lado (PHP à esquerda, app novo à direita) para conferência
visual.

### 15.5 Medições

Contêiner de 4 vCPU e 15 GB, MariaDB 10.11, Node 22 com a API de produção
(`apps/api/dist`), PHP 8.4 (`php -S` com 4 workers) no mesmo banco do ambiente
de testes. Script: `apps/api/scripts/medir-documentos.mjs` (cria o que mede e
apaga no fim; README, "Medição de Documentos"). Os números da tabela são da
execução final do script; os de 10 mil documentos, de uma execução anterior
com o mesmo método.

**Trava contra a produção** (etapa de fechamento): o script cria contas
**administradoras** "medicao.N" e milhares de documentos no banco de
`DB_NAME`, e até aqui gravava por padrão, sem conferir o banco. Agora:

- sem `--aplicar` ele só mostra o plano (etapas, contas, documentos e se o
  banco seria aceito) e sai com 0 — não abre o banco nem a API e não pede
  `MEDIR_SENHA` nem `--pid`;
- com `--aplicar` ele recusa, com código 3 e antes de qualquer conexão, um
  `DB_NAME` sem marca de teste — um segmento do nome (separado por `_`) tem
  de ser `teste`, `testes`, `ensaio`, `doc1`, `medicao`, `e2e` ou `test`, e
  nenhum pode lembrar cópia de dados reais (`restauro`, `prod`, `producao`,
  `real`; v3-trava_deploy-05, §21) — `apps/api/scripts/medir-documentos-trava.mjs`;
- outro nome (uma cópia de homologação no VPS, por exemplo) só com
  `--confirmar-banco <nome>` repetindo exatamente o `DB_NAME`; um
  `--confirmar-banco` diferente também recusa. Nunca no banco da produção em
  uso.

**O que ele apaga** (v3-trava_deploy-01 a 04, §21): só o que a execução criou
— os documentos pelos ids guardados e pela marca sorteada da execução
("Medição-porte &lt;marca&gt; ...", byte a byte), as contas pelos ids —,
também com Ctrl+C, SIGTERM ou SIGHUP; sem nada criado, nada. As contas têm uma
senha sorteada na hora (só na memória). Contas "medicao.N" de antes param o
script antes de medir (código 4). `--remover-sobras` sozinho só lista as
marcas e as contas que ficaram; `--remover-sobras=<marca>` (a marca que a
execução cortada mostrou no começo, "Marca desta execução") apaga os
documentos dessa marca e as contas do script (§21.6). Um documento de
conferência enviado pela API tem de aparecer no banco de `DB_NAME` (senão,
código 5: a API está em outro banco). O banco é aberto como a API o abre
(`DB_SOCKET` vence `DB_HOST`), e os pedidos vão sem `Origin` (`--origem` manda
um). No VPS, a medição usa uma segunda instância da API na caixa da unit,
ligada ao banco de teste (README do `webapp/`, "Medição de Documentos").

Testes: `apps/api/test/unidade/medir-documentos-trava.test.ts` (a regra e o
script de verdade, com um socket inexistente: a recusa sai antes de qualquer
conexão) e `apps/api/test/integracao/medir-documentos.test.ts` (o script de
verdade contra a API e o banco de teste: limpeza, sinal, sobras, banco
trocado, Origin).

```bash
# o plano, sem gravar
DB_NAME=unificar_testes node apps/api/scripts/medir-documentos.mjs --etapas lista,csv
# a medição
MEDIR_SENHA=... DB_SOCKET=/run/mysqld/mysqld.sock DB_NAME=unificar_testes \
  node apps/api/scripts/medir-documentos.mjs --aplicar \
  --url http://127.0.0.1:3000/app --login teste.qualidade --pid <pid da API> \
  [--php http://127.0.0.1:8080] [--uploads <UPLOADS_DIR>] [--documentos 5000] \
  [--etapas envio,simultaneos,lista,csv,csv-carga] [--origem <APP_URL da API>]
```

**Envio de 50 MiB** (52 428 800 bytes, não controlado, PDF fictício, depois do
primeiro envio que carrega o detector de MIME): 5 envios seguidos em 149 a
207 ms (p50 178 ms); processo da API de 161 MiB para 194 MiB no pico (+33 MiB — o
arquivo vai em fluxo para o disco, §6.1; o acréscimo é o bloco de 7 MiB do
detector e os pedaços em trânsito).

**5 envios simultâneos de 50 MiB**:

- de 5 pessoas: os 5 gravados (200), 452 a 733 ms cada, 733 ms no total;
  processo de 180 para 198 MiB no pico;
- da mesma pessoa: 2 gravados e 3 recusados na hora com 429 "Há envios demais
  em andamento. Tente de novo em instantes." (teto por pessoa de X14), 264 ms
  no total. Nenhum temporário (`.envio-*`) ficou na pasta.

**Lista dos controlados com 5 000 documentos** (conteúdo do editor de ~20 KB
cada, ~100 MB no total; pessoa da Qualidade, que vê todos os setores; 20
pedidos depois de aquecer; SELECTs pelo `Com_select` do MariaDB):

| Pedido                     | App novo p50 / p95 | SELECTs | PHP p50 / p95 | SELECTs |
| -------------------------- | -----------------: | ------: | ------------: | ------: |
| primeira página            |         15 / 20 ms |       8 |    23 / 32 ms |      15 |
| filtro Vencendo            |         12 / 23 ms |       8 |    14 / 18 ms |      15 |
| busca `MED-004`            |         22 / 27 ms |       8 |    28 / 44 ms |      15 |
| página 100                 |         18 / 28 ms |       8 |    37 / 48 ms |      15 |
| CSV (5 000 linhas, 788 KB) |         55 / 80 ms |       6 |             — |       — |

Com 10 485 controlados (o dobro): app novo 32/37 (primeira página), 21/29
(Vencendo), 43/52 (busca) e 31/38 ms (página 100); PHP 44/47, 30/33, 56/91 e
55/93 ms; CSV com o teto de 10 000 linhas (1,6 MB) em 93 ms.

As 8 consultas do app novo por pedido da lista: a pessoa, o módulo ativo, os
grupos, as permissões dos grupos, as da pessoa, o `COUNT(*)`, a página (só as
colunas mostradas, X13) e as categorias do filtro. As 15 do PHP (mais o
`SET time_zone`) incluem as mesmas e as da moldura da tela (configurações,
`information_schema`, módulos do menu, setores com contagem para o seletor,
notificações do topo, unidades), e a página vem com `SELECT doc_documents.*`
(o conteúdo do editor de cada linha).

**CSV simultâneo** (pior caso de memória do módulo): com 5 000 linhas, 1, 5 e
10 pedidos ao mesmo tempo em 51, 285 e 562 ms, processo até 331 MiB; com
10 000 linhas, 185, 418 e 812 ms, até 300 MiB. O V8 não devolve logo a memória ao
sistema (o processo fica perto do pico até a próxima coleta grande). Esta
frase dizia que o processo "não cresce sem limite"; a medição só ia até 10
pedidos, e a 1ª revisão mostrou o contrário (carga-01): sem teto, 60
exportações de 10 000 linhas ao mesmo tempo, direto no Node com o heap de
512 MB da unit, levaram o processo a 610 MiB e a `FATAL ERROR: ... JavaScript
heap out of memory` (todos os 60 pedidos sem resposta e o processo fora do
ar); pelo Nginx de produção, com linhas longas (7,6 MB por CSV), 150 pedidos
derrubaram do mesmo jeito.

**CSV com os tetos da correção 1** (X14; `medir-documentos.mjs --aplicar --etapas
csv,csv-carga`, contêiner de 4 vCPU, API de produção com
`--max-old-space-size=512`, 10 000 controlados, CSV de 1 613 250 bytes):

| Pedido                                    | Respostas                   |             Tempo total | Processo (antes → pico) |
| ----------------------------------------- | --------------------------- | ----------------------: | ----------------------: |
| 22 seguidos da mesma pessoa (p50 / p95)   | 22 × 200                    | 112 / 156 ms por pedido |                       — |
| 1 pessoa                                  | 200                         |                  149 ms |           182 → 188 MiB |
| 5 pessoas ao mesmo tempo                  | 5 × 200                     |                  523 ms |           188 → 194 MiB |
| 10 pessoas ao mesmo tempo                 | 8 × 200, 2 × 503            |                  719 ms |           194 → 198 MiB |
| 60 da mesma pessoa ao mesmo tempo         | 1 × 200, 59 × 429           |                  191 ms |           198 → 200 MiB |
| 60 de dez pessoas ao mesmo tempo (6 cada) | 8 × 200, 40 × 429, 12 × 503 |                  771 ms |           200 → 206 MiB |

Duas exportações montam ao mesmo tempo e seis esperam na fila; a nona em
diante (ao mesmo tempo) recebe 503, e a segunda da mesma pessoa, 429 — em todos os casos
o `/healthz` respondeu 200 logo depois e o processo não passou de 206 MiB.
Pedidos seguidos da mesma pessoa não esbarram no teto (a vaga sai quando o
arquivo termina de sair). Conferir no VPS com o `MemoryMax` do serviço
(deploy/vps).

### 15.6 Achados e correções

- **Ordem da ciência no mesmo segundo** (PD20, X13): a comparação da
  visualização achou, numa das execuções, as duas confirmações do ciclo em
  ordem diferente no PHP e no app novo — as duas no mesmo segundo, e nenhum
  dos lados com desempate. O app novo passa a desempatar pelo id
  (`consultas.ts`, `confirmacoesDoDocumento`: ciclo, data e id), com teste em
  `documentos-rotas.test.ts` ("confirmações no mesmo segundo saem na ordem em
  que foram dadas"); o PHP fica como está (PD20) e o e2e não depende desse
  empate.
- **Menu do celular não fechava ao tocar no item da página atual** (DOC-38):
  no PHP o toque recarrega a página e o menu some; no app novo o roteador não
  muda de rota e o menu ficava aberto por cima da tela. `Shell.tsx` fecha o
  menu ao tocar em qualquer item (do roteador ou link para o PHP), com o passo
  novo no e2e do DOC-38 em `documentos-permissoes.spec.ts`, que falha sem a
  correção ("Expected: hidden, Received: visible").

### 15.7 Testes novos desta etapa

| Arquivo                                                  | Casos | O que cobre                                                   |
| -------------------------------------------------------- | ----: | ------------------------------------------------------------- |
| `apps/web/e2e/documentos-interoperacao.spec.ts`          |     6 | §15.2                                                         |
| `apps/api/test/diferencial/documentos-impressao.test.ts` |     3 | §15.4 (4 documentos)                                          |
| `apps/api/test/integracao/documentos-rotas.test.ts`      |    +1 | desempate da ciência (PD20, X13)                              |
| `apps/web/e2e/documentos-permissoes.spec.ts`             |   (1) | DOC-38: tocar no item da página atual fecha o menu do celular |

E o e2e passou a servir o PHP da raiz pública temporária que divide o
`uploads/` com a API (§7.5; `e2e/apoio/uploads.ts`, `playwright.config.ts`).

### 15.8 Estado final de cada requisito

Todos os requisitos D1–D124 estão **feitos** no servidor (§13.1) e na tela
(§14), e cobertos agora também pela integração com o PHP vivo. As colunas
"Integração" citam: **I** = `documentos-interoperacao` (§15.2), **Ro** = casos
do roteiro no ambiente de testes (§15.3), **P** = `documentos-impressao`
(§15.4), **M** = medições (§15.5); **F** = `documentos-fluxos` da etapa API
(§13.3), que já fazia a interoperação pela API.

| Grupo                              | D         | Estado final                                                                                                                                             | Integração                                                                 |
| ---------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| A. Módulo, acesso, menu e roteador | D1–D10    | feito; Dashboard, Indicadores e Planos de Ação abrem no PHP (X16, parte 2); menu do celular corrigido (§15.6)                                            | Ro (DOC-01, 32, 35, 37, 38), I (avisos)                                    |
| B. Setores e setor em foco         | D11–D18   | feito; o setor em foco é de cada sessão (X1); `api/sectors` nos contratos novos (X17)                                                                    | Ro (DOC-02, 29, 36), I (setor do app no PHP)                               |
| C. Listas                          | D19–D30   | feito; só as colunas mostradas e desempate pelo id (X13)                                                                                                 | I (mesma linha), Ro (DOC-03), M                                            |
| D. Exportação CSV                  | D31–D35   | feito; ignora o filtro de status e não neutraliza fórmulas, como o PHP (PD5, PD16)                                                                       | Ro (DOC-03), M                                                             |
| E. Formulário                      | D36–D46   | feito; erros mantêm o preenchido (X9); fonte do documento novo como o PHP (PD19)                                                                         | I (editor dos dois lados, categoria do PHP), Ro (DOC-05 a 07, 10, 12 a 15) |
| F. Coleta, validação e gravação    | D47–D54   | feito; validade em `AAAA-M-D` (X5), texto longo com o motivo (X6), transação (X10)                                                                       | I, F, Ro (DOC-06, 07, 10)                                                  |
| G. Edição e versões                | D55–D65   | feito; abrir e salvar sem mudar não versiona nos dois lados                                                                                              | I (versões e histórico iguais), Ro (DOC-05, 11, 18)                        |
| H. Upload, disco e download        | D66–D72   | feito; libmagic 5.48 em WebAssembly (X15), 413 acima de 55 MB (X7), cabeçalho RFC 6266 (X8), teto de envios (X14); 50–55 MB descartado como no PHP (PD7) | I (mesmos bytes nos dois sentidos, atual e versão), M, Ro (DOC-07)         |
| I. Visualização                    | D73–D82   | feito                                                                                                                                                    | I (quadro a quadro), Ro (DOC-04, 32)                                       |
| J. Papel                           | D83–D88   | feito; barra na tela e CSP de nonce (X12); "Baixar PDF" (X11)                                                                                            | P (0 pixel), I (papel atual e v1), Ro (DOC-16 a 18)                        |
| K. Fluxo de aprovação e revisão    | D89–D95   | feito; sem e-mails nas transições (§5.1); transições sem conferir a origem, como o PHP (PD15)                                                            | I (começado num lado, terminado no outro), Ro (DOC-08, 09)                 |
| L. Ciência                         | D96–D99   | feito; IP do pedido (X3); desempate no mesmo segundo (X13, PD20); duplo clique duplica a linha do tempo como o PHP (PD9)                                 | I (ciclos e anteriores), Ro (DOC-32, 34)                                   |
| M. Linha do tempo                  | D100      | feito                                                                                                                                                    | I                                                                          |
| N. Exclusão                        | D101      | feito; escopo e existência conferidos (X2)                                                                                                               | I (os dois sentidos), Ro (DOC-19, 36)                                      |
| O. Configuração                    | D102–D116 | feito; os endereços antigos do PHP (D103) passam ao app novo na virada, pelo Nginx (§5.3, etapa Publicar)                                                | I (categoria e setor cruzados), Ro (DOC-28 a 31)                           |
| P. Notificações e `api.php`        | D117–D122 | feito; o cron continua no PHP (§5.2); `count`/`index` nos contratos novos (X17); o link gravado pelo cron não aparece nos dois lados (§12)               | I (cron do PHP, lida e removida cruzadas)                                  |
| Q. Auditoria                       | D123      | feito, no formato do `Audit::log`                                                                                                                        | F (todas as linhas)                                                        |
| R. Datas e formatos                | D124      | feito                                                                                                                                                    | I (as datas das telas comparadas), Ro (DOC-04, 05)                         |

### 15.9 O que fica para as próximas etapas

- **Publicar** (§6.5, §6.6, §12): privilégios do usuário do Node em `doc_*` e
  `notifications`, o disco compartilhado de uploads e os tetos no
  `webapp.env` — feitos na etapa Publicar (§16); a troca dos endereços
  antigos no Nginx (§5.3) e as medições de §15.5 repetidas no VPS ficam
  (§16.7).
- **Corrigir junto nos dois lados** (decisão do dono): os PD de §11 marcados
  "paridade"; PD20 no PHP.

---

## 16. Publicação no VPS (etapa Publicar)

A etapa Publicar (11/12/2026) estendeu a publicação **opcional** do app novo
(`WEBAPP_PUBLICAR=1`, `deploy/vps/README.md` §20) aos Documentos parte 1. Com
o app desligado nada muda; ligado, o PHP continua igual — só a pasta
`uploads/documentos` passa a ser dividida com o Node (§16.2) e o pool do
PHP-FPM ganha um grupo. Nenhuma tabela legada foi alterada; nenhum arquivo
do PHP foi mexido. Nenhum defeito novo do PHP apareceu (§11 não mudou).

### 16.1 Privilégios do banco, por coluna

`deploy/vps/mariadb/webapp-privilegios.txt` concede às tabelas da parte 1
**só as colunas** que a API lê ou grava — mais estreito que o planejado em
§6.6. A lista não foi escrita à mão a partir do código: saiu do próprio
MariaDB.

1. **Oráculo**: o e2e inteiro (114 testes, banco novo) rodou com a API —
   só a API — num usuário de banco com todos os privilégios e lendo as contas
   pela visão, como no VPS (`E2E_API_DB_USER`, `DB_CONTAS_PELA_VISAO=1`), e o
   `general_log` gravando os comandos desse usuário: 12 810 comandos, 176
   formas (o comando com os valores trocados por `?`).
2. **Repetição**: cada forma foi repetida, com os valores do log, por um
   usuário que começava só com a lista antiga, numa transação desfeita no fim
   (`ROLLBACK`); a cada recusa (1142 tabela, 1143 coluna), ele ganhava
   exatamente o privilégio que a mensagem do MariaDB pedia, e repetia. 165
   formas passaram; as outras 11 deram erro que não é de privilégio (chave
   duplicada ou chave estrangeira: o comando repetido fora de ordem).
3. **Minimização**: cada coluna acrescentada foi tirada de novo, uma a uma,
   repetindo tudo. Saíram `doc_indicators.id` e `doc_user_sectors.id` da
   leitura.
4. **Testes de integração**: os comandos de `documentos-rotas.test.ts`
   (63 testes) foram capturados e repetidos contra a lista. Só faltou o que é
   dos próprios testes (semear e limpar: `DELETE` em `doc_documents` e
   `doc_sectors`, `INSERT` em `notifications`, `SELECT` de linha inteira) —
   o código de `src/modulos/documentos` não faz `select()` de linha inteira.
5. **Conferência**: o e2e inteiro de novo, agora com a API num usuário com
   os GRANT da lista (113 passaram; o DOC-03 falhou por uma corrida do teste,
   não do banco — §16.6 — e passou 3 vezes seguidas depois da correção); e,
   no ensaio, o e2e com o usuário de produção atrás do Nginx (§16.5).

O que fica de fora, de propósito:

| Tabela                         | Fica de fora                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `doc_documents`                | DELETE (exclusão lógica, D72); UPDATE de `id`, `hospital_id`, `is_controlled`, `created_by`, `created_at`         |
| `doc_document_versions`        | DELETE; gravar o `id` (o `INSERT ... ON DUPLICATE KEY UPDATE` não o cita)                                         |
| `doc_document_history`         | UPDATE, DELETE; a leitura de `from_status` e `to_status` (gravados como no PHP, D100; a tela não os mostra)       |
| `doc_document_acknowledgments` | UPDATE, DELETE; a leitura de `ip_address` (gravado como no PHP, nunca lido pelo Node)                             |
| `doc_document_categories`      | UPDATE de `id` e `created_at`; a leitura de `created_at`                                                          |
| `doc_sectors`                  | DELETE (exclusão lógica); UPDATE de `id`, `hospital_id`, `created_at`; a leitura de `created_at`, `updated_at`    |
| `doc_user_sectors`             | UPDATE; a leitura de `id` e `created_at`                                                                          |
| `doc_indicators`               | tudo menos a leitura de `sector_id` e `deleted_at` (a contagem da aba Setores, D104)                              |
| `notifications`                | INSERT (quem cria é o cron do PHP, §5.2); a leitura de `link` (D117); UPDATE de qualquer coluna além de `read_at` |

Duas regras do MariaDB que a lista respeita: o `INSERT` do Drizzle cita
todas as colunas do schema (as sem valor vão como `DEFAULT`), então o
INSERT de cada tabela lista todas; e o `INSERT ... ON DUPLICATE KEY UPDATE`
das versões (D60) pede UPDATE em todas as colunas do INSERT. Uma coluna nova
que uma migração do PHP acrescente fica fora do alcance do Node até entrar no
schema e na lista — o INSERT não quebra, porque cita só as do schema.

Testes que seguram a lista (`pnpm test`):
`apps/api/test/integracao/usuario-do-banco.test.ts` cria um usuário
descartável com os GRANT do arquivo e roda o fluxo inteiro de um documento
com ele (categoria, setor e usuários do setor criados e editados, envio
controlado com PDF, versão 2 com outro arquivo, download do atual e da
versão 1, enviar/devolver/enviar/aprovar/marcar revisado, ciência,
visualização, listas, CSV, setor em foco, documento do editor com o papel,
notificações lidas, contadas e removidas, as remoções), confere no banco e
no disco, e que o banco recusa o que ficou de fora (15 comandos, entre eles
ler o IP da ciência e o link das notificações, excluir documento, reescrever
a linha do tempo, trocar a unidade do documento); confere também que cada
coluna citada existe na tabela do schema, sem repetição, e a política (só
por coluna nos Documentos, sem DELETE onde a exclusão é lógica). Tirar o
UPDATE de `doc_document_versions` da lista faz o fluxo falhar ("Erro ao
atualizar documento.", 500) — conferido.

### 16.2 A pasta dos arquivos

O PHP-FPM (usuário `unificar`) e o Node (`unificar-webapp`) leem e gravam a
mesma `uploads/documentos/hospital_<id>/` (§6.3). Como ficou:

- **Grupo só dos dois**: `unificar-documentos` (`GRUPO_DOCUMENTOS`), criado
  pela etapa `webapp` do `provisionar.sh` com os dois usuários e mais
  ninguém. O `www-data` (Nginx) não entra: ele continua sem atravessar a
  pasta, e o Nginx continua negando `/uploads/documentos/`. Os processos do
  pool do FPM só ganham o grupo quando são criados de novo: se o usuário do
  PHP acabou de entrar no grupo, o provisionar faz `reload` do FPM.
- **Modos** (`permissoes.sh`, a cada publicação): pastas
  `unificar:unificar-documentos` **3770**, arquivos 0640, nada para os
  outros. O setgid faz arquivo e pasta novos herdarem o grupo; o sticky
  impede um usuário de apagar ou renomear o arquivo do outro (nenhum dos dois
  apaga arquivo de documento, D72; os temporários `.envio-*` e `.saude-*` do
  Node são dele). O Node grava 0640, com o grupo da pasta: o PHP lê pelo
  grupo. O PHP grava 0644 (o `umask` 022 do FPM) e, quando o
  `move_uploaded_file` renomeia o temporário em vez de copiar, o arquivo
  fica com o grupo do próprio PHP (`unificar`, o que o ensaio mostrou): o
  Node lê esse pelo "outros" do 0644, que ninguém de fora alcança, porque as
  pastas não dão nada aos outros. A cada publicação, o `permissoes.sh` deixa
  todos 0640 `unificar:unificar-documentos`. Um `umask` mais fechado no FPM
  (027) faria o Node não ler o arquivo recebido pelo PHP até a próxima
  publicação — o smoke test acusa ("arquivo que o Node não lê").
- **App desligado**: a pasta volta a 0750/0640 `unificar:unificar`, e o
  `permissoes.sh` tira o setgid e o sticky que tinham ficado.
- **Unit**: `ReadWritePaths` só com `uploads/layouts` e `uploads/documentos`;
  o resto do disco é só leitura para o Node (`ProtectSystem=strict`). O
  `UMask=0022` da unit continua (o dos layouts); a API cria a pasta da
  unidade com 0770 mais o setgid e o sticky da pasta-mãe, qualquer que seja o
  `umask` (`criarPastaDaUnidade`, em `arquivos.ts`, com teste em
  `test/unidade/pasta-documentos.test.ts`).
- **A pasta de unidade criada pelo PHP**: o `save_upload` cria
  `hospital_<id>` com `mkdir($dest_dir, 0755, true)`
  (`M/includes/security.php:125`); dentro de uma pasta com setgid ela nasce
  2755 — o grupo certo, mas sem gravação para o grupo, e o Node não grava
  ali. Não é defeito do PHP (sozinho, ele grava como sempre) e o PHP não
  muda. Três defesas: o provisionar já cria em 3770, como o usuário do PHP,
  a pasta de cada unidade (`doc_hospitals` não excluídas e a
  `default_hospital_id`; `webapp_pastas_unidades`); o `permissoes.sh` acerta
  a pasta a cada publicação; e a conferência abaixo reprova enquanto houver
  uma assim. O ensaio faz exatamente isso (`hospital_99` criada como o PHP
  cria: reprovada; depois do `permissoes.sh`: aprovada).

### 16.3 Conferência da pasta: `/app/api/healthz/documentos`

Só pelo loopback (404 de fora; o Nginx também nega pelo domínio): a API cria
e apaga um temporário `.saude-<hex>.part` em `uploads/documentos` e em cada
`hospital_<id>` e responde `{"ok":true,"pastas":N}`, ou 503 com
`{"ok":false,"erro":"sem_pasta"|"sem_gravacao","pasta":"documentos/hospital_N"}`
(sem caminho absoluto, sem nome de arquivo). O `publicar.sh` (passo 7b) a
exige junto com o `/healthz` e a do PDF — se falhar, volta a versão anterior
—, e o `smoke-test.sh --app-porta` também. Pega o que só apareceria no
primeiro envio de alguém: grupo, setgid, `ReadWritePaths` ou a pasta criada
pelo PHP (§16.2). Uma versão anterior aos Documentos (404 sem `"ok"`) passa
com aviso, para a volta de versão funcionar.

### 16.4 Nginx e tetos

- **Corpo**: dentro do `location ^~ /app/` (72 MB, a Intranet), um
  `location /app/api/documentos/` com **1 MB** (o `bodyLimit` padrão do
  Fastify, o de todas as rotas do módulo menos as duas de gravação) e, dentro
  dele, só para `POST /app/api/documentos/documentos` e `PUT
.../documentos/<id>`, **55 MB** (o `post_max_size` do PHP e o
  `bytesMaxPedido` da API, X7). Prefixo comum, não `^~`: as negações de
  arquivo oculto e de `.map` de fora continuam valendo.
- **413 em JSON**: acima de 55 MB o Nginx responde o mesmo corpo que a API
  daria (`{"erro":"grande","mensagem":"O envio passa do limite de 55 MB."}`,
  `M.pedidoGrande`), com `no-store`, e a tela mostra a mensagem.
- `apps/api/test/unidade/implantacao.test.ts` lê o
  `unificar-app.conf` e as rotas de verdade do módulo e falha se: o 55m não
  for o `bytesMaxPedido`; uma rota do módulo aceitar mais de 1 MB fora das
  duas; as rotas com vaga de envio não forem exatamente as duas da regra (ou
  outra rota casar com ela); o texto do 413 mudar de um lado só; o bloco
  aninhado perder o `error_page 502 504` (no Nginx, um `error_page` no bloco
  de dentro apaga os herdados) ou virar `^~`.
- **Tetos** no `webapp.env`: `DOCUMENTOS_ENVIOS_POR_PESSOA` (2),
  `DOCUMENTOS_ENVIOS_MAX` (6), `DOCUMENTOS_DOWNLOADS_POR_PESSOA` (4), X14, e
  os do CSV desde a correção 1 (carga-01, §17): `DOCUMENTOS_CSV_POR_PESSOA`
  (1), `DOCUMENTOS_CSV_SIMULTANEOS` (2), `DOCUMENTOS_CSV_FILA` (6) e
  `DOCUMENTOS_CSV_ESPERA_MS` (10000). Os tetos do PDF e do papel estão em
  `docs/piloto-intranet.md` §5.4. Um `webapp.env` antigo não precisa deles
  (os padrões são os mesmos).
- **SMTP**: nenhum. O Node não envia e-mail na parte 1 (§5.1); o cron e os
  e-mails continuam no PHP (§5.2). O teste confere que o modelo do
  `webapp.env` não tem chave de SMTP.
- **Smoke** (`deploy/vps/smoke-test.sh --app`): a tela
  `/app/documentos/controlados`; 401 em JSON com `no-store` nas rotas da API
  sem sessão (inclusive os dois downloads); o 413 em JSON acima de 55 MB;
  2 MB passam na rota de envio (chega ao Node) e são recusados (413) na
  configuração; `/uploads/documentos/` negado; com `--raiz`, o grupo, o 3770,
  pastas do grupo, com setgid e gravação para ele e nada para os outros,
  arquivos que o Node e o PHP leem (pelo grupo ou pelo "outros" de um 0644),
  o Node grava em cada pasta e o `www-data` não lista. O arquivo que o PHP
  acabou de receber (0644, às vezes com o grupo do PHP, §16.2) é o normal
  entre duas publicações e não reprova — o ensaio reprovou um assim nas duas
  primeiras rodadas, e a conferência foi corrigida (§16.5).

### 16.5 Ensaio local

`deploy/vps/ensaio/ensaio-local.sh` (Nginx 18080/18443 e PHP-FPM 8.3 do
ensaio, o Node na imitação da caixa da unit — raiz só leitura menos os
`ReadWritePaths`, `setpriv --init-groups` —, MariaDB e Redis locais), banco
recriado do zero:

- `subir --recriar-banco`, `validar` e `webapp`: `nginx -t` dos modelos de
  produção com o app desligado e ligado, `php-fpm -t`, `systemd-analyze
verify` das units de produção (inclusive `unificar-webapp.service`, com os
  dois `ReadWritePaths`; `systemd-analyze security` 3.2), `nginx -t` e
  `systemd-analyze verify` do próprio ensaio e `shellcheck` sem avisos. O
  `webapp` criou o grupo `unificar-documentos` com os dois usuários,
  recarregou o FPM do ensaio (os processos do pool passaram a ter o gid do
  grupo, conferido em `/proc/<pid>/status`, e o Node também), aplicou o
  `permissoes.sh` (`uploads/documentos` e `hospital_1` 3770
  `unificar:unificar-documentos`), construiu a versão e subiu o Node na caixa
  (`/app/api/healthz/documentos` → `{"ok":true,"pastas":2}`).
- `webapp-testar`, terceira rodada (a final): o e2e inteiro contra
  `https://portal.ensaio.test:18443/app/` com o usuário de banco de produção
  (os GRANT de §16.1) — **109 passaram, 5 pulados** (os 3 de sempre no modo
  externo e 2 que mexem direto no banco local do teste: as notificações do
  cron do PHP e o D11 do piloto); o sandbox do Chromium; o
  `smoke-test.sh --app --app-porta --raiz` com **182 conferências, TUDO
  CERTO**; o isolamento (o Node grava em `uploads/layouts`,
  `uploads/documentos` e `hospital_1` e em nenhuma outra pasta, o `www-data`
  não atravessa `uploads/documentos`, o banco recusa o IP da ciência, o link
  das notificações, `DELETE` em `doc_documents`, `UPDATE` na linha do tempo,
  trocar a unidade e as fórmulas dos indicadores); a pasta criada pelo PHP
  (`hospital_99` em 2755: `/healthz/documentos` reprova com
  `sem_gravacao`; depois do `permissoes.sh`, 3770 e `{"ok":true,"pastas":3}`);
  o `X-Forwarded-For` forjado; o canal sem rastro.
- O que as duas primeiras rodadas acharam (só no ensaio, nada no app):
  (1) a conferência de modos do smoke reprovava o arquivo que o PHP acabou
  de receber — 0644 e, porque o `move_uploaded_file` renomeou o temporário,
  com o grupo `unificar` — e as iscas do próprio smoke; a regra passou a
  olhar o que importa (pasta do grupo, com setgid e gravação do grupo,
  fechada a outros; arquivo legível pelos dois) e foi conferida com
  arquivos plantados: 0644 do PHP e 0640 do Node passam; 0640 com o grupo do
  PHP (o Node não leria) e uma pasta 2755 reprovam. (2) A conferência de
  isolamento apagava o temporário como o usuário do Node, e o `rm` do
  contêiner (um invólucro do ambiente) não roda para outro usuário: o
  arquivo ficava; passou a apagar como root.
- No fim: `parar` e `limpar` (pasta do ensaio e usuários do banco do
  ensaio removidos), o banco apagado e o grupo `unificar-documentos` do
  contêiner removido.

### 16.6 Testes novos desta etapa

- `apps/api/test/integracao/usuario-do-banco.test.ts`: o fluxo inteiro com
  os GRANT de produção, as recusas, as colunas contra o schema e a política
  (§16.1).
- `apps/api/test/unidade/implantacao.test.ts`: Nginx × rotas da API
  (§16.4), a conferência da pasta no `publicar.sh`, no smoke e no Nginx, o
  `webapp_conferir_documentos` contra um servidor falso (ok, 503, 404 da
  versão antiga, 404 com `"ok"`), o `ReadWritePaths` da unit e as chaves do
  modelo do `webapp.env`.
- `apps/api/test/unidade/pasta-documentos.test.ts`: a pasta da unidade com
  0770 apesar do `umask` 022, 3770 herdado da mãe, pasta existente
  intocada; a conferência sem pasta e com 3 pastas, sem deixar temporário.
- `apps/api/test/integracao/documentos-rotas.test.ts`: `/healthz/documentos`
  200 com `no-store` e sem rastro; 404 de fora do loopback.
- `apps/web/playwright.config.ts`: `E2E_API_DB_USER` (a API do e2e com o
  usuário de produção; README do `webapp/`).
- `apps/web/e2e/documentos-listas.spec.ts`: o DOC-03 lia a lista logo que
  aparecia a primeira linha; com o `keepPreviousData` da tela, a lista da
  busca anterior ainda estava lá (o mesmo SQL levou 6 ms com os dois
  usuários de banco: corrida do teste, não do banco). Agora espera a lista
  certa (`expect.poll`).

### 16.7 O que fica

- **Medir no VPS** (§12, §15.5), antes de abrir para todos, com
  `apps/api/scripts/medir-documentos.mjs --aplicar` contra o `MemoryMax` da
  unit (`WEBAPP_MEMORIA_MAX`, 1,5 GB) — num banco de teste do VPS, servido por
  uma segunda instância da API na caixa da unit (o script confere que a API e
  o `DB_NAME` são o mesmo banco; README do `webapp/`); outro nome só com
  `--confirmar-banco` (trava de §15.5), nunca o da produção em uso.
- **A virada** (§5.3): o redirecionamento dos endereços antigos do PHP para
  o app novo no Nginx é decisão do dono e não foi feito (como no piloto).
- **Unidade nova cadastrada depois da publicação**: a pasta dela nasce pelo
  PHP com 0755 (§16.2) até o próximo `unificar-permissoes`/publicação; a
  conferência acusa. Rodar `sudo unificar-permissoes` depois de cadastrar uma
  unidade.
- **Temporários de um envio interrompido** (`.envio-*.part`, se o processo
  morrer no meio): o `unificar-permissoes` apaga os esquecidos há mais de 2 h
  (carga2-03, §18.1); até lá, ficam na pasta, sem nome de arquivo enviado.
- **`@fastify/busboy` 3.2.7** a partir de 16/12/2026 (§6.1).

---

## 17. Correção da 1ª revisão (rodada 1)

A 1ª revisão leu o porte por quatro lentes (segurança, fidelidade ao PHP,
telas e carga/publicação) e a verificação reproduziu, com sondas próprias,
18 achados: seg-01, seg-02, fid-01 a fid-06, web-01 a web-06, carga-01,
carga-02, carga-03 e carga-05. Todos foram corrigidos no app novo (ou, nos
de fidelidade, registrados como decisão), cada um com um teste que falha sem
a correção — provado reintroduzindo o defeito, rodando o teste e desfazendo.
Os defeitos do PHP que apareceram (PD21 a PD24, §11) **não** foram corrigidos
no PHP: ficam para o dono decidir, como os demais PD.

### 17.1 O que mudou, por achado

| Achado          | O que foi feito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Teste que cobre                                                                                                                                                                                                                                                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg-01          | As seis rotas GET que auditam (arquivo, arquivo da versão, os dois CSV, `papel/pagina` e `pdf`) recusam com 403 `subrecurso` ("Este endereço só abre pela tela do sistema."), sem auditar e sem gerar nada, o pedido que não é navegação, iframe nem `fetch` (`Sec-Fetch-Dest` fora de `document`, `iframe`, `frame`, `empty` ou ausente). O `img-src` do papel e da tela perdeu o `'self'`: só `data:`, as pastas de imagens dos layouts e, na tela, os ícones e `assets/` do app (X18; o defeito do PHP é o PD21) | `integracao/documentos-correcoes.test.ts` (seg-01: as 6 rotas com `image`, `script`, `style`...; aba, iframe, `fetch` e pedido sem o cabeçalho continuam auditando; a impressão pelo iframe audita; as duas CSP); `integracao/intranet-rotas.test.ts` (CSP do papel); e2e `documentos-correcoes` (seg-01: abrir e editar o documento-isca não pede nada à API nem audita) |
| seg-02          | `travarNoEscopo` relê o documento sob `SELECT ... FOR UPDATE`, com `deleted_at IS NULL`, e reaplica o escopo de setor; sumiu ou saiu do escopo → 404 "Documento não encontrado.", nada gravado nem auditado. Vale para remover, enviar, aprovar, devolver, marcar revisado e editar; os `UPDATE` de `versoes.ts` e do PUT levam `deleted_at IS NULL` (X19; PD22)                                                                                                                                                    | `integracao/documentos-correcoes.test.ts` (seg-02: com a trava segurada por outra conexão — aprovar e editar documento removido, editar documento movido para fora do escopo e remover duas vezes dão 404 sem evento nem auditoria; o controle sem corrida)                                                                                                               |
| fid-01          | Mantida a regra do app novo, registrada como X20 (abrir e salvar não muda o setor); o defeito do PHP é o PD23 e o texto do D39 foi corrigido                                                                                                                                                                                                                                                                                                                                                                        | `diferencial/documentos-fluxos.test.ts` (o PHP pré-escolhe o foco, o app não); `integracao/documentos-correcoes.test.ts` (fid-01)                                                                                                                                                                                                                                         |
| fid-02 / web-06 | A API manda `setorMantido` (o setor inativo do documento, quando a pessoa o vê) e o campo Setor o mostra marcado como "Nome (código) (inativo)"; escolher "— Sem setor —" passa a ser uma mudança de verdade e tira o setor (X4 na tela)                                                                                                                                                                                                                                                                            | `integracao/documentos-correcoes.test.ts` (fid-02); e2e `documentos-correcoes` (fid-02/web-06)                                                                                                                                                                                                                                                                            |
| fid-03          | A ordem da categoria vai como foi digitada e o servidor aplica o `sanitize_int` do PHP (`inteiroValidado`, o `FILTER_VALIDATE_INT`) ao criar e ao editar; o contrato aceita número ou texto. D113 corrigido                                                                                                                                                                                                                                                                                                         | `diferencial/documentos-fluxos.test.ts` (sete valores, os mesmos números nos dois lados); e2e `documentos-correcoes` (fid-03: "05" grava 0)                                                                                                                                                                                                                               |
| fid-04          | Corrigidos o PD11, o D110 e o cabeçalho de `rotasConfiguracao.ts`: o id inexistente não grava parte da lista nem dá erro; os dois lados o ignoram e o contam como incluído (PD24, paridade)                                                                                                                                                                                                                                                                                                                         | `diferencial/documentos-fluxos.test.ts` (fid-04: `[b, 999999, c]` dá a mesma mensagem e o mesmo `add=` nos dois lados)                                                                                                                                                                                                                                                    |
| fid-05          | `PaginaDeErroDoModulo` esconde o seletor do setor em foco (e o selo do escopo) nas páginas de erro do módulo: "Acesso negado" do formulário, da lista e da visualização, e a página desconhecida                                                                                                                                                                                                                                                                                                                    | e2e `documentos-correcoes` (fid-05)                                                                                                                                                                                                                                                                                                                                       |
| fid-06          | O diferencial passou a comparar com o PHP vivo o CSV (byte a byte, cinco combinações de filtro, e a auditoria), a troca de origem arquivo → editor → arquivo, a edição do não controlado com arquivo e a edição com setor em foco (§7.2)                                                                                                                                                                                                                                                                            | `diferencial/documentos-fluxos.test.ts` (bloco "CSV, troca de origem, não controlado, foco, ordem e usuários")                                                                                                                                                                                                                                                            |
| web-01          | O envio do formulário leva um `AbortController`; sair do formulário (Cancelar ou qualquer navegação) cancela o envio, o servidor vê a conexão fechar e apaga o temporário, e nada é gravado. A resposta de um envio cancelado não leva mais a tela a lugar nenhum                                                                                                                                                                                                                                                   | e2e `documentos-correcoes` (web-01: Cancelar com o envio a 100 KB/s; o temporário some na hora e nada é gravado)                                                                                                                                                                                                                                                          |
| web-02          | As duas rotas de download aceitam a volta sem sessão (`voltaSemSessao`): a navegação sem sessão vai a `/app/entrar?volta=/documentos/<id>`; no teto de downloads, a navegação volta ao documento com o aviso "downloads-demais". O `fetch` continua recebendo 401 e 429                                                                                                                                                                                                                                             | `integracao/documentos-correcoes.test.ts` (web-02); e2e `documentos-correcoes` (web-02)                                                                                                                                                                                                                                                                                   |
| web-03          | A lista devolve `setorEmFocoId`; quando difere do que o seletor do topo tem em cache, a tela recarrega o seletor (`useConferirFoco`, também no formulário novo)                                                                                                                                                                                                                                                                                                                                                     | e2e `documentos-correcoes` (web-03: duas abas)                                                                                                                                                                                                                                                                                                                            |
| web-04          | A lista dos usuários do setor não é buscada de novo quando a rede volta (`refetchOnReconnect: false`), e as caixas mexidas contam como "algo por salvar" para a faixa de sessão encerrada                                                                                                                                                                                                                                                                                                                           | e2e `documentos-correcoes` (web-04: rede cai e volta; caixas, contador e filtro ficam)                                                                                                                                                                                                                                                                                    |
| web-05          | Enquanto a busca nova não chega, a lista mostra "Atualizando…" (`role="status"`), marca a tabela com `aria-busy`, esmaece as linhas antigas e troca o Total por "…"                                                                                                                                                                                                                                                                                                                                                 | e2e `documentos-correcoes` (web-05)                                                                                                                                                                                                                                                                                                                                       |
| carga-01        | A exportação CSV ganhou tetos: uma por pessoa (429 "Há exportações demais em andamento. Tente de novo em instantes."), duas montando ao mesmo tempo no processo e uma fila de 6 por até 10 s (503 com a mesma mensagem); a vaga só sai quando o arquivo termina de sair pelo socket (`liberarNoFim`). Chaves `DOCUMENTOS_CSV_*` em `config.ts`, no `.env.example` e no modelo do `webapp.env` (X14). Medido em §15.5                                                                                                | `integracao/documentos-correcoes.test.ts` (carga-01: 429, 503, nada auditado; as vagas voltam); `unidade/carga.test.ts` (`liberarNoFim`); `unidade/implantacao.test.ts` (as chaves no modelo)                                                                                                                                                                             |
| carga-02        | O POST e o PUT não reservam mais "documento grande" pelo `Content-Length` (que inclui o arquivo, gravado em fluxo no disco). Só o texto do editor (conteúdo + capa) acima de `PAPEL_PESADO_KB` disputa as vagas do papel, medido campo a campo durante a leitura do formulário, com mensagem própria ("Muitos documentos grandes sendo gravados agora. Tente de novo em alguns segundos.") e `connection: close`                                                                                                    | `integracao/documentos-correcoes.test.ts` (carga-02: com a vaga ocupada por um leitor lento, o envio de arquivo passa; o texto grande recebe 503 com a mensagem da gravação; com a vaga solta, 200)                                                                                                                                                                       |
| carga-03        | O teto de PDF por pessoa solta a vaga só depois da geração **e** da entrega (`liberarNoFim`: `finish` ou `close` da resposta), não mais no `finally` logo depois do `send`                                                                                                                                                                                                                                                                                                                                          | `integracao/documentos-correcoes.test.ts` (carga-03: HTTP de verdade, um PDF de 32 MB não lido segura a vaga — o segundo pedido da pessoa recebe 503 `pdf_ocupado` — e a conexão fechada a devolve); `unidade/carga.test.ts`                                                                                                                                              |
| carga-05        | `conferir_leitura` (`deploy/vps/lib/comum.sh`) é chamada no começo do `webapp` e do `publicar` do ensaio: se o `deploy` não lê o que vai ler do repositório, o ensaio para antes de criar usuário, instalar o Node ou mexer no banco, dizendo a pasta que ele não atravessa. README do `deploy/vps` ("Ensaio local do app novo")                                                                                                                                                                                    | `unidade/implantacao.test.ts` (carga-05: a conferência vem antes de qualquer passo que cria ou instala; recusa com a pasta e o modo, passa com a pasta aberta, recusa arquivo que não existe)                                                                                                                                                                             |

De quebra, ao mexer em `reservarCarga` (a vaga de documento grande do papel,
dividida com a Intranet), apareceu um vazamento: um pedido que esperava na
fila e cuja conexão caiu antes de ganhar a vaga registrava o `close` depois
de ele já ter acontecido, e a vaga ficava presa para sempre.
`liberarNaEntrega` solta na hora quando a resposta já terminou ou foi
destruída (`unidade/carga.test.ts`, "conexão já fechada").

### 17.2 Decisões

- **seg-01, o sanitizador fica igual**: aceitar em `<img src>` só `data:`
  resolveria na origem, mas muda o `HtmlSanitizer` dos dois lados (e o
  diferencial do piloto); é decisão do dono (PD21). O filtro de
  `Sec-Fetch-Dest` fecha também a isca gravada pelo PHP que aponte para
  `/app` (em produção, a mesma origem); a isca que aponta para o
  `index.php` só é barrada na tela do app novo, pela CSP. As rotas GET da
  Intranet não auditam e ficam fora disto.
- **seg-02, divergência e não paridade**: o PHP tem o mesmo resultado na
  mesma corrida (PD22), mas a correção é barata e só muda o caso da corrida;
  sem corrida a resposta é a mesma (X19).
- **fid-01, a regra mais segura**: o app mantém "— Sem setor —" na edição do
  institucional (X20); paridade seria `doc.sectorId ?? foco`. O dono decide
  se corrige o PHP (PD23) ou se o app passa a imitá-lo; o diferencial fixa a
  diferença, então qualquer mudança de um lado aparece.
- **fid-04, paridade**: o id inexistente contado como incluído é defeito dos
  dois lados (PD24), para corrigir junto.
- **carga-01, os números**: 1 por pessoa, 2 simultâneos, fila de 6, 10 s de
  espera — a exportação típica (até 10 000 linhas) leva menos de 200 ms
  (§15.5), então a fila anda depressa e quem é recusado tenta de novo em
  instantes. Ajustáveis no `webapp.env`.
- **web-01 no e2e**: a limitação de rede do Chromium (CDP) fica ligada até o
  fim do teste; desligá-la logo depois de cancelar faz o Chromium reenviar o
  pedido já abortado (efeito da emulação, não da tela: com a limitação
  ligada, o pedido termina em `ERR_ABORTED` e o temporário do servidor some
  na hora).
- **seg-01 no e2e**: a recusa da CSP é lida pelo evento
  `securitypolicyviolation` do documento; o Playwright não repassa ao
  `console` as recusas de imagem.

### 17.3 Testes novos e alterados

| Arquivo                                                  | Testes | O que cobre                                                                                                                                      |
| -------------------------------------------------------- | -----: | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/api/test/integracao/documentos-correcoes.test.ts`  |     17 | novo: seg-01, seg-02 (trava segurada por outra conexão, detectada pelo `PROCESSLIST`), carga-01, carga-02, carga-03, fid-01, fid-02, web-02      |
| `apps/api/test/diferencial/documentos-fluxos.test.ts`    |     +6 | PHP vivo × app novo: CSV, troca de origem, não controlado com arquivo, edição com foco (PD23/X20), ordem (fid-03), usuários do setor (PD24)      |
| `apps/api/test/unidade/carga.test.ts`                    |     +3 | `liberarNaEntrega` e `liberarNoFim`, inclusive a conexão já fechada                                                                              |
| `apps/api/test/unidade/implantacao.test.ts`              |     +2 | carga-05 (ordem dos passos do ensaio; `conferir_leitura` como root) e as chaves `DOCUMENTOS_CSV_*` do modelo                                     |
| `apps/api/test/integracao/intranet-rotas.test.ts`        | ajuste | a CSP do papel sem `'self'` em `img-src`                                                                                                         |
| `apps/api/test/diferencial/documentos-contratos.test.ts` | ajuste | as três mensagens novas (`exportacoesDemais`, `gravacoesGrandesDemais`, `subrecursoRecusado`) na lista das que só existem no app novo (X14, X18) |
| `apps/web/e2e/documentos-correcoes.spec.ts`              |      9 | novo: seg-01, fid-02/web-06, fid-03, fid-05, web-01 a web-05, com o gesto na tela                                                                |
| `apps/api/scripts/medir-documentos.mjs`                  |  etapa | `--etapas csv-carga`: 60 exportações ao mesmo tempo, da mesma pessoa e de dez pessoas (§15.5)                                                    |

Rodar: `pnpm test` (os diferenciais sobem o PHP sozinhos) e `pnpm e2e` na
raiz do `webapp/`, como nas etapas anteriores; só o e2e desta correção:
`pnpm --filter @unificar/web exec playwright test documentos-correcoes`
depois de `pnpm build`.

Ensaio local do VPS (§16.5) com esta correção: `subir`, `webapp` (Node na
caixa da unit atrás do Nginx do ensaio), `webapp-testar` (o e2e inteiro
contra `https://portal.ensaio.test:18443/app/`: 118 passaram, 5 pulados de
propósito no modo externo; smoke `--app` com 182 conferências) e `publicar`
(`--simular`). O e2e do web-01 não olha a pasta dos arquivos quando roda
contra o ensaio (a pasta é a do servidor): lá valem o banco e a tela. A
conferência do carga-05, rodando o `webapp` de uma cópia do repositório numa
pasta `0700`, parou em 0,03 s com "o usuário deploy precisa ler
.../deploy/vps/lib/comum.sh, mas não atravessa /tmp/copia-do-repositorio
(root:root 700)", sem criar `opt/`, `webapp.env` nem o usuário do banco.

### 17.4 O que fica

- **PD21 a PD24 no PHP** (§11, §12): decisão do dono; o app novo já sai
  corrigido em PD21 a PD23 (X18 a X20) e em paridade no PD24.
- **Medir no VPS** (§15.5, §16.7), agora também com
  `--etapas csv-carga`.

---

## 18. Correção da 2ª revisão (rodada 2)

A 2ª revisão leu de novo o porte pelas quatro lentes e a verificação
reproduziu, com sondas próprias, 19 achados: seg2-01, fid-07 a fid-12,
web-07 a web-13 e carga2-01 a carga2-05. Todos foram corrigidos no app novo
(ou, nos de fidelidade que são defeito do PHP, registrados em §11), cada um
com um teste que falha sem a correção — provado reintroduzindo o defeito,
rodando o teste e desfazendo (nos e2e, o build da tela com o código de antes
da correção). Os dois defeitos novos do PHP (PD25, PD26) **não** foram
corrigidos no PHP.

### 18.1 O que mudou, por achado

| Achado    | O que foi feito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Teste que cobre                                                                                                                                                                                                                                                                                                                                                                                        |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| seg2-01   | `serializarErro` (`nucleo/logSeguro.ts`) não apaga mais "a linha dos params" por expressão regular: a mensagem do `DrizzleQueryError` é montada de novo só com o SQL (`Failed query: <sql com ?>`), e outro erro de banco fica só com a primeira linha, sem os literais entre aspas. O stack é refeito com esse cabeçalho limpo mais só as linhas de pilha (o cabeçalho original, que o V8 monta com a mensagem de várias linhas, sai inteiro). Defesa extra: mensagem até 2 000 e stack até 8 000 caracteres no log | `unidade/logSeguro.test.ts` (+3: parâmetros com quebra de linha e HTML do editor, mensagem do mysql2 de várias linhas, tetos); `integracao/documentos-correcoes2.test.ts` (seg2-01: categoria duplicada com descrição de várias linhas e CPF fictício — o log não tem o CPF nem o texto, `err.message` começa por ``Failed query: insert into `doc_document_categories` `` e a causa é `ER_DUP_ENTRY`) |
| fid-07    | O formulário NOVO acompanha o "Setor em foco:" enquanto a pessoa não escolheu um setor no campo: o foco novo (ou "— Sem setor —" para "Todos os setores") passa para o campo sem recarregar a tela; o que já foi digitado fica (o PHP recarrega e perde). Escolhido um setor ali, a escolha fica. `useSetorEmFoco()` em `SeletorDeSetor.tsx` (a mesma consulta do seletor do topo); D39                                                                                                                              | e2e `documentos-correcoes2` (fid-07: trocar o foco com o formulário aberto e cadastrar grava o setor do foco; "Todos os setores" volta o campo para "— Sem setor —"; escolhido outro setor no campo, trocar o foco mantém a escolha)                                                                                                                                                                   |
| fid-08    | Sem layout de página ativo, o formulário não manda `origem=editor` (como o navegador não manda o campo desabilitado do PHP): editar documento do editor sem layout ativo dá "Envie o arquivo do documento." nos dois lados, nada gravado; D40                                                                                                                                                                                                                                                                        | e2e `documentos-correcoes2` (fid-08)                                                                                                                                                                                                                                                                                                                                                                   |
| fid-09    | `dataComoPhp` e `dataHoraComoPhp` (`packages/shared/src/documentos/datas.ts`) fazem o que o `date('d/m/Y', strtotime())` do PHP faz: dia 0 recua para o último dia do mês anterior, mês 0 para dezembro do ano anterior, "0000-00-00" vira "30/11/-0001". Usadas na tela (`dataBr`/`dataHoraBr`) e no CSV. O defeito do PHP (grava o texto cru da validade aceita pela data normalizada) é o PD25                                                                                                                    | `diferencial/documentos-regras.test.ts` (fid-09: o `format_date`/`format_datetime` do PHP sobre um corpus com dia e mês zero); `diferencial/documentos-fluxos.test.ts` (CSV com validades "2027-08-00", "2027-00-10" e "0000-00-00": os mesmos bytes nos dois lados); e2e `documentos-correcoes2` (lista com 31/07/2027)                                                                               |
| fid-10    | A troca de ids na auditoria do diferencial (`trocarIds`) só troca o valor das chaves de id (`id`, `doc`, `sector`, `sector_id`), não qualquer número: `controlled=1` fica mesmo quando o documento do PHP tem id 1                                                                                                                                                                                                                                                                                                   | `diferencial/documentos-fluxos.test.ts` ("a troca de ids na auditoria (fid-10)"; e o arquivo inteiro rodado sozinho num banco recém-criado: 29 passaram)                                                                                                                                                                                                                                               |
| fid-11    | "Houve versão nova?" passou a ser comparado com o PHP vivo, não com a cópia do trecho do controller: um passo por gatilho de D59, um por campo que não gera versão, cada erro de D50/D51/D66 e o D57 na edição (§7.2)                                                                                                                                                                                                                                                                                                | `diferencial/documentos-fluxos.test.ts` (bloco "gatilhos de versão (D59)…", 5 testes); provado com os dois mutantes do achado aplicados numa cópia do repositório (tirar layout/capa/fonte/tamanho dos gatilhos; categoria e setor gerando versão): os testes ficam vermelhos                                                                                                                          |
| fid-12    | Defeito do PHP registrado (PD26, citado em X6). O app novo já devolvia 422 antes de gravar o arquivo; agora isso está fixado                                                                                                                                                                                                                                                                                                                                                                                         | `diferencial/documentos-fluxos.test.ts` (fid-12: título só com espaços e PDF válido — o PHP deixa um arquivo sem linha no banco, no cadastro e na edição; o app novo não grava nada). Provado com o app gravando o arquivo antes de olhar os erros                                                                                                                                                     |
| web-07    | `useAlteracoesDaJanela()` (`paginas/admin/documentos/alteracoesDaJanela.ts`): a Janela de Setor e a de Categoria, mexidas, contam como "algo por salvar"; outra pessoa entrando no mesmo navegador mostra a faixa "Outra pessoa entrou" em vez de adotar a sessão, e a Janela fecha sem enviar se a pessoa da tela mudou                                                                                                                                                                                             | e2e `documentos-correcoes2` (web-07, setores e categorias: nada gravado nem auditado em nome da segunda pessoa)                                                                                                                                                                                                                                                                                        |
| web-08    | O editor da capa entra no "algo por salvar" do formulário (`capa.current?.sujo()`)                                                                                                                                                                                                                                                                                                                                                                                                                                   | e2e `documentos-correcoes2` (web-08: só a capa editada segura a tela, com a faixa, e a capa fica)                                                                                                                                                                                                                                                                                                      |
| web-09    | Usuários do setor: a lista continua na tela quando a consulta falha depois de ter dados (o erro vai só para a faixa), e a configuração só é buscada de novo depois de um Salvar que gravou. O "Continuar" da faixa de sessão busca de novo o `/me` e as consultas ativas que estão em erro                                                                                                                                                                                                                           | e2e `documentos-correcoes2` (web-09: marcar, encerrar a sessão, Salvar, entrar de novo, Continuar — as caixas continuam marcadas e o Salvar seguinte grava)                                                                                                                                                                                                                                            |
| web-10    | `estilos/portal.css` ganhou as cores de texto dos selos do PHP (`--portal-on-success/-warning/-danger/-info` e `.badge.bg-*`): o selo ciano passa de 1,96:1 para 7,50:1                                                                                                                                                                                                                                                                                                                                              | e2e `documentos-correcoes2` (web-10: contraste calculado da cor computada ≥ 4,5:1)                                                                                                                                                                                                                                                                                                                     |
| web-11    | Antes de enviar, o formulário confere que o arquivo escolhido ainda pode ser lido (um byte; o arquivo que o navegador diz ter 0 byte é lido inteiro, porque o Chromium devolve vazio sem erro para o arquivo movido). Se não pode: "Não foi possível ler o arquivo escolhido (ele pode ter sido movido ou apagado). Escolha o arquivo de novo.", o campo limpo e nada enviado                                                                                                                                        | e2e `documentos-correcoes2` (web-11: arquivo renomeado depois de escolhido)                                                                                                                                                                                                                                                                                                                            |
| web-12    | Envio com arquivo por `XMLHttpRequest` (`enviarComProgresso` em `api.ts`), com `upload.onprogress`: região `role="status"` com "Enviando o arquivo… N% — não feche esta tela" e um `<progress>`, depois "Arquivo enviado. Gravando o documento…"; o foco vai para essa região. O cancelamento (web-01) continua pelo `AbortController`, que passa a `xhr.abort()`                                                                                                                                                    | e2e `documentos-correcoes2` (web-12: progresso anunciado e o foco fora do `<body>`)                                                                                                                                                                                                                                                                                                                    |
| web-13    | `PaginaDoPapel` recebe o rótulo do botão de impressão (`rotuloImprimir`) e o aviso da impressão pelo menu cita esse rótulo; sem o botão (sem permissão), cita só o Ctrl+P. Vale para Documentos, Intranet, prévia do layout e cópia pública                                                                                                                                                                                                                                                                          | e2e `documentos-correcoes2` (web-13: com e sem `documents.export`)                                                                                                                                                                                                                                                                                                                                     |
| carga2-01 | A visualização traz as 200 versões mais recentes e a nota cortada em 1 000 caracteres (`LEFT` na consulta), com o total (`versoesTotal`) e o aviso "Mostrando as 200 versões mais recentes de N." (X21)                                                                                                                                                                                                                                                                                                              | `integracao/documentos-correcoes2.test.ts` (carga2-01: 1 001 versões com notas de 64 KB → 200 versões, total 1 001, resposta < 1,5 MB, nota com 1 000 caracteres e "…"); e2e `documentos-correcoes2` (205 versões)                                                                                                                                                                                     |
| carga2-02 | O PDF mede o papel inteiro (conteúdo, capa e o fundo/imagens do layout embutidos): acima de `PDF_PAPEL_MAX_MB` (12) → 422 `pdf_grande`, pelo tamanho gravado antes de ler o documento e de novo com o papel montado, antes de abrir o navegador. A soma dos papéis em montagem ao mesmo tempo tem teto (`PDF_MONTAGEM_MAX_MB`, 16): não cabe → 503 `pdf_ocupado` com `Retry-After: 5`. Vale para Documentos e Intranet (`OrcamentoDeBytes` em `nucleo/documentos/carga.ts`)                                          | `integracao/documentos-correcoes2.test.ts` (carga2-02: 2 × 14 MB → 422 antes de montar; fundo do layout de 1,5 MB + 11 MB → 422 depois de montar; dois de 9 MB ao mesmo tempo → 503 e depois 200); `unidade/carga.test.ts` (`OrcamentoDeBytes`)                                                                                                                                                        |
| carga2-03 | O `unificar-permissoes` não mexe mais nos temporários do Node (`.envio-*.part`, `.saude-*.part`) em `uploads/documentos` e apaga os esquecidos há mais de 2 h. No Node, o `link()` recusado com EPERM cai numa cópia exclusiva (`copyFile` com `COPYFILE_EXCL`)                                                                                                                                                                                                                                                      | `unidade/implantacao.test.ts` (carga2-03: o bloco do `permissoes.sh` rodado de verdade numa pasta temporária — o envio em andamento fica com dono e modo, o esquecido some); `unidade/arquivos-eperm.test.ts` (EPERM → cópia; ENOSPC continua erro)                                                                                                                                                    |
| carga2-04 | Diferença dos vínculos com `Set` (O(n+m)), `INSERT IGNORE` e `DELETE` em lotes de 1 000, e o teto do contrato baixou de 100 000 para 20 000 ids (`MAX_USUARIOS_DO_SETOR`); PD24 continua em paridade                                                                                                                                                                                                                                                                                                                 | `integracao/documentos-correcoes2.test.ts` (carga2-04: a diferença de 100 000 ids contra 3 000 vínculos em menos de 150 ms; 3 000 vinculados e 20 000 ids → 200 em lotes de até 1 000; acima do teto → 400 e nada muda)                                                                                                                                                                                |
| carga2-05 | Teto global dos PDFs prontos que ainda não saíram pelo socket (`PDF_ENTREGA_MAX_MB`, 64): no teto, o PDF novo recebe 503 `pdf_ocupado` com `Retry-After`, antes de ler o documento; os bytes saem da conta no `finish`/`close` da resposta. O comentário do `OOMScoreAdjust` da unit passou a dizer a conta do kernel (pontos = memória ÷ `MemoryMax` × 1000 + adj) e quais tetos sustentam a premissa                                                                                                               | `integracao/documentos-correcoes2.test.ts` (carga2-05: um PDF de 32 MB preso no socket de um cliente lento → 503 para outra pessoa; fechada a conexão, o teto volta); `unidade/implantacao.test.ts` (as chaves no modelo e no `.env.example`, a unit cita `PDF_ENTREGA_MAX_MB` e os pontos)                                                                                                            |

### 18.2 Decisões

- **seg2-01, montar em vez de apagar**: qualquer expressão regular sobre a
  mensagem perde para um valor com quebra de linha; a mensagem limpa é
  montada só com o que não é valor (o SQL com `?`). Vale para todo o app
  (o serializador é do núcleo), não só para Documentos.
- **fid-07, melhor que o PHP sem trocar o resultado**: o documento cai no
  setor do foco, como no PHP, mas sem recarregar a tela nem perder o que já
  foi digitado; a escolha feita no campo vale mais que o foco.
- **fid-08, imitar o navegador**: não é divergência; o app passa a enviar o
  que o navegador enviaria no PHP.
- **fid-09, paridade na exibição**: o app imita o `format_date` (inclusive o
  "-0001"), e a gravação continua recusando a data fora do calendário (X5).
  Corrigir o PHP (gravar a data normalizada, ou recusar) é do dono (PD25).
- **carga2-01, X21**: 200 é o mesmo número da linha do tempo
  (`LIMITE_LINHA_DO_TEMPO`); a nota inteira continua no banco e no papel da
  versão.
- **carga2-03, a varredura no `permissoes.sh`**: o Node não consegue apagar
  temporário de outro dono numa pasta com sticky bit; o script roda como
  root. O `-mmin +120` olha a última escrita: o envio em andamento escreve o
  tempo todo, então só o temporário abandonado passa das 2 h.
- **carga2-04, 20 000**: o PHP de produção tem `max_input_vars` 5 000, então
  nenhuma tela do PHP manda mais que isso; 20 000 deixa folga para hospitais
  grandes sem deixar um pedido segurar o laço de eventos.
- **carga2-05, teto mole**: o PDF já pronto é entregue mesmo que passe um
  pouco do teto (o que se recusa é o próximo); assim nenhum PDF gerado é
  jogado fora.
- **Ensaio com cgroup**: o OOM dentro de um cgroup de 1536M não foi
  reproduzido aqui (mexeria nos cgroups da máquina); a conta está no
  comentário da unit e fica para a medição no VPS (§15.5, §16.7).

### 18.3 Testes novos e alterados

| Arquivo                                                  | Testes | O que cobre                                                                                            |
| -------------------------------------------------------- | -----: | ------------------------------------------------------------------------------------------------------ |
| `apps/api/test/integracao/documentos-correcoes2.test.ts` |      9 | novo: seg2-01, carga2-01 (2), carga2-02 (3), carga2-04 (2), carga2-05                                  |
| `apps/api/test/unidade/logSeguro.test.ts`                |     +3 | seg2-01                                                                                                |
| `apps/api/test/unidade/carga.test.ts`                    |     +1 | `OrcamentoDeBytes`                                                                                     |
| `apps/api/test/unidade/implantacao.test.ts`              |     +2 | carga2-02/05 (modelo, `.env.example`, unit) e carga2-03 (o bloco do `permissoes.sh` rodado de verdade) |
| `apps/api/test/unidade/arquivos-eperm.test.ts`           |      2 | novo: carga2-03 no Node                                                                                |
| `apps/api/test/diferencial/documentos-fluxos.test.ts`    |     +7 | fid-10 (troca de ids), fid-11 (5), fid-12; o CSV com validades de dia e mês zero (fid-09)              |
| `apps/api/test/diferencial/documentos-regras.test.ts`    |     +1 | fid-09 (`format_date`/`format_datetime`)                                                               |
| `apps/api/test/diferencial/php/documentos.php`           |   caso | `formatarData` no harness                                                                              |
| `apps/web/e2e/documentos-correcoes2.spec.ts`             |     11 | novo: fid-07, fid-08, fid-09 + carga2-01, web-07 (2), web-08 a web-13                                  |

Rodar: `pnpm test` e `pnpm e2e` na raiz do `webapp/`, como nas etapas
anteriores; só o e2e desta correção:
`pnpm --filter @unificar/web exec playwright test documentos-correcoes2`
depois de `pnpm build`. Chaves novas no `webapp.env` (e no `.env.example`):
`PDF_PAPEL_MAX_MB`, `PDF_MONTAGEM_MAX_MB` (nunca menor que o anterior; a
configuração recusa) e `PDF_ENTREGA_MAX_MB`.

Ensaio local do VPS (§16.5) com esta correção, `ensaio-local.sh tudo-webapp
--recriar-banco`: `nginx -t`, `systemd-analyze verify` e `shellcheck` sem
aviso; o `permissoes.sh` do ensaio passou com a varredura nova; o e2e inteiro
contra `https://portal.ensaio.test:18443/app/` com 123 passando e 11 pulados
de propósito no modo externo (os que mexem direto no banco, nas sessões, no
`sw.js` ou no cron da máquina do teste); smoke `--app` com 182 conferências.

### 18.4 O que fica

- **PD25 e PD26 no PHP** (§11, §12): decisão do dono; o app novo recusa a
  data fora do calendário (X5) e não grava arquivo com erro de validação.
- **Medir no VPS** (§15.5, §16.7) com os tetos novos do PDF e, se possível,
  o OOM dentro do cgroup da unit.

---

## 19. Fechamento da parte 1 (crítica de completude)

Etapa final: "o que está faltando?", item a item, entre o PHP da parte 1
(telas, botões, campos, mensagens, permissões, erros, e-mails e
notificações), os requisitos D1–D124, o código novo, os testes e esta
especificação. O trabalho é o diff contra `67f621e` (fim da correção 2).

### 19.1 O que foi conferido e como

- **Textos do PHP que não aparecem no código novo**: varredura das telas,
  controladores, modelos e includes da parte 1 (textos entre tags e entre
  aspas). Sobraram só falsos positivos — textos que o JSX quebra em pedaços
  ("Filtrando por: …", "Você não está incluído em nenhum setor — …"),
  `<noscript>` "Aplicar" (a tela do app não funciona sem JavaScript), os
  erros internos do roteador do PHP e o item "Templates de Indicadores"
  (parte 2). Os textos fixos de `MENSAGENS_DOCUMENTOS` já são procurados
  literalmente no PHP por `documentos-contratos`.
- **E-mails e notificações**: só o cron (`M/cron/check_expiring.php`) envia
  e-mail e cria notificação; nenhuma tela da parte 1 o faz (D95). O cron
  continua no PHP (§5.2), nas mesmas tabelas; o app lê, marca como lida e
  remove (D117–D121), e a interoperação com o cron rodado no PHP está em
  `documentos-interoperacao` (§15.2).
- **Perfil e troca de setor** (`M/controllers/profile.php`): os três
  caminhos redirecionam ao núcleo ou delegam à troca de setor (D17, D103) —
  cobertos.
- **Os achados críticos e altos da 2ª revisão** (carga2-02, carga2-01,
  seg2-01): os testes existem, passam e **testam de verdade** — cada um foi
  reintroduzido e o teste ficou vermelho (§19.3). A verificação adversarial
  independente fica com o orquestrador.
- **Citações `arquivo:linha` desta especificação**: conferidas contra o
  tamanho real de cada arquivo do PHP (189 certas). Cinco apontavam para
  linhas que não existem (session.php:353-365 e :309-349, profile.php:93-106,
  sector_users.php:168-213 — numeração de uma versão antiga) e foram
  corrigidas (D8, D15, D17, D103, PD12).
- **Roteiro de testes** (`docs/roteiro-de-testes/documentos.md`): os casos da
  parte 1 refeitos no app novo, no banco semeado por
  `scripts/ambiente-testes.php`, com a API de produção e o PHP 8.4 ao lado,
  com o código desta etapa: **30 casos, 27 OK, 3 parciais (a parte que é da
  parte 2: Dashboard e indicadores), nenhuma falha** — o mesmo resultado de
  §15.3, depois das duas correções.

### 19.2 Achados e o que foi feito

| #   | Achado                                                                                                                                                                                                                                                                                                                                                   | O que foi feito                                                                                                                                                                                                                                                                                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | **Layout em uso por documentos dos Documentos sem teste.** A exclusão de layout (`core/controllers/admin_layouts.php:457-479`, reaproveitada do piloto) conta `doc_documents.layout_id`, e o app novo também (`apps/api/src/rotas/layouts.ts`), mas todos os testes usavam só documento da Intranet: tirar `doc_documents` do laço deixava a suíte verde | Teste diferencial novo em `intranet-fluxos`: layout usado só por um documento dos Documentos → "Layout em uso por documentos — foi desativado em vez de excluído." nos dois lados, mesma linha e mesma auditoria; usado só como capa → excluído, e a chave estrangeira solta a capa do documento (R96). Sem `doc_documents` no laço, o teste falha                      |
| F2  | **O teto do papel do PDF (carga2-02) na Intranet sem teste.** A correção 2 aplicou `PDF_PAPEL_MAX_MB` também à rota de PDF da Intranet (o mesmo motor), mas só a rota dos Documentos tinha teste                                                                                                                                                         | Teste novo em `intranet-carga`: documento com uma foto de ~1,6 MB e pouco texto, `PDF_PAPEL_MAX_MB=1` → 422 `pdf_grande` sem abrir o navegador, e a soma em montagem volta a 0; o PDF comum continua saindo. Sem as duas conferências do teto, o teste falha                                                                                                            |
| F3  | **Defeito do PHP não registrado (PD27)**: depois que a Administração desativa o layout ou a capa de um documento (excluir layout em uso o desativa), reabrir e salvar sem mexer gera versão nova, troca o layout e apaga a capa própria — nos dois lados, porque o app reproduz o formulário do PHP                                                      | Registrado em §11 (PD27, paridade, junto com o R22 da Intranet) e fixado por um teste diferencial com o **mesmo gesto** nos dois lados (`documentos-fluxos`): lê o `<select>` do formulário do PHP como o navegador (opção marcada ou a primeira), aplica a regra da tela do app ao `/formulario` e confere a mesma escolha, a mesma gravação e a capa só na versão 1   |
| F4  | **`medir-documentos.mjs` gravava por padrão** (contas administradoras "medicao.N" e milhares de documentos no banco de `DB_NAME`), sem `--aplicar` e sem conferir o banco                                                                                                                                                                                | Trava (§15.5): sem `--aplicar`, só o plano; com `--aplicar`, recusa banco sem marca de teste, a não ser com `--confirmar-banco <nome>` igual ao `DB_NAME`. Teste de unidade da regra e do script de verdade (`medir-documentos-trava.test.ts`, 10 testes; com o script anterior, 5 falham). Modo de uso atualizado no cabeçalho, em §15.5, §12, §16.7 e nos dois README |
| F5  | Cinco citações `arquivo:linha` desatualizadas nesta especificação (§19.1)                                                                                                                                                                                                                                                                                | Corrigidas                                                                                                                                                                                                                                                                                                                                                              |
| F6  | **Teste que dependia do `TMPDIR`**: o do carga-05 em `implantacao.test.ts` (`conferir_leitura` recusa a pasta que o usuário `nobody` não atravessa) criava a pasta de teste em `os.tmpdir()`; com `TMPDIR` dentro de uma pasta 0700 (o rascunho deste contêiner), a recusa citava essa pasta e o caso "aberta" nunca passava — a rodada final pegou      | O teste usa o `/tmp` do sistema quando alguma pasta acima do `TMPDIR` não é atravessável por outros; passa com e sem o `TMPDIR` do rascunho                                                                                                                                                                                                                             |

Nenhum achado de revisão voltou: a suíte inteira (que tem um teste de
regressão para cada um dos 37 achados das duas rodadas) passou na rodada
final (§19.4).

### 19.3 Os críticos e altos da 2ª revisão, reintroduzidos

Cada correção desfeita no código, o teste rodado e a correção devolvida
(`git checkout` do arquivo; nada ficou alterado):

| Achado                         | Mudança reintroduzida                                                            | Resultado                                                                                                                                                  |
| ------------------------------ | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg2-01 (log com dado pessoal) | `logSeguro.ts` da correção 1 (`a3daff2`)                                         | 3 testes vermelhos: o de integração (`documentos-correcoes2`, categoria com descrição de várias linhas e CPF fictício) e 2 de `logSeguro.test.ts`          |
| carga2-01 (versões sem teto)   | sem o `.limit(LIMITE_VERSOES_NA_TELA)` da consulta das versões                   | vermelho: "expected [ …(1001) ] to have a length of 200 but got 1001"                                                                                      |
| carga2-02 (PDF com fotos)      | `reservarMontagemDePdf` sem o teto do papel e `papelDePdfCabe` sempre verdadeiro | 2 testes vermelhos (o papel de 2 × 14 MB passa a pedir vaga e recebe 503; o papel com a imagem do layout sai 200) — e o teste novo da Intranet (F2) também |

### 19.4 Rodada final

Rodada limpa em 11/12/2026 (13:00–13:19 UTC), com o banco `unificar_doc1_final`
recriado, `E2E_PORT=3190`, `E2E_PHP_PORT=8140` e o `TMPDIR` no rascunho:

| Passo                                                                         | Saída                                                                                                                  |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `node_modules` (raiz, apps e pacotes) e todos os `dist` apagados              | feito                                                                                                                  |
| `php scripts/banco-local.php unificar_doc1_final --recriar`                   | "Banco unificar_doc1_final pronto: 143 tabelas; administrador 'admin'."                                                |
| `pnpm install --frozen-lockfile`                                              | "Done in 2s using pnpm v10.28.0"                                                                                       |
| `pnpm typecheck`                                                              | os 5 projetos "Done"                                                                                                   |
| `pnpm lint`                                                                   | "All matched files use Prettier code style!"                                                                           |
| `pnpm test` (1ª vez)                                                          | shared 36, db 59, documentos 51; api "1 failed \| 764 passed \| 4 skipped" — o teste que dependia do `TMPDIR` (F6)     |
| `pnpm lint` e `pnpm test` de novo (depois de F6 e das seções 19 e 20)         | lint sem erro; shared 36, db 59, documentos 51, api "Test Files 63 passed (63)", "Tests 765 passed \| 4 skipped (769)" |
| `pnpm e2e`                                                                    | "134 passed (6.3m)", sem repetição                                                                                     |
| `pnpm verificar:permkeys`                                                     | "catalogo.gerado.ts em dia (8 módulos, 248 permissões)."                                                               |
| `php tests/caracterizacao/verificar.php`                                      | "OK: 7 alvo(s) idênticos ao golden (346 divergência(s) aprovada(s) em excecoes.json)."                                 |
| `php tests/ambiente/testar.php`                                               | "PASSOU: 199 ok, 0 falha(s)"                                                                                           |
| Roteiro da parte 1 no banco do ambiente de testes (API de produção e PHP 8.4) | "TOTAL: 30 casos, 27 OK, 3 parcial, 0 falha(s)"                                                                        |

Os 4 pulados são os `skipIf` de sempre (dependem do DOM do PHP 8.4). Nenhum
arquivo do PHP mudou (`git status`: só `webapp/` e `deploy/vps/`), e os
goldens da caracterização e os testes do ambiente confirmam que o PHP não
mudou de comportamento. Esta é a rodada do fechamento; a da conferência
final, depois da verificação independente, está em §21.5.

### 19.5 O que continua no PHP

- **A parte 2** (indicadores, planos de ação, modelos, importação, análise,
  `formula.php` e o Dashboard, que mistura documentos e indicadores): os
  itens do menu do app apontam para o PHP (`externo`, X16); nenhum deles foi
  tocado e todos continuam lendo e gravando as mesmas tabelas.
- **O cron de vencimento** (`M/cron/check_expiring.php`, `cron.php
--module=documentos`): avisos e e-mails de vencimento e vencidos, nas
  mesmas tabelas (`doc_documents`, `notifications`); o Node não envia e-mail
  (§5.1, §5.2).
- **Os endereços antigos** (`index.php?m=documentos&url=...`) só passam ao
  app novo na virada pelo Nginx (§5.3), decisão do dono.

> **Migração total (12/12/2026).** Nada disto continua no PHP depois da
> virada única: a parte 2 e o aviso de vencimento com os e-mails são a próxima
> etapa de porte, e os endereços antigos passam ao app de uma vez, pelo
> tradutor único ([`migracao-total.md`](migracao-total.md), §5 e §8.7).
> Desde a etapa 0 (12/12/2026), o menu do app não aponta mais para a parte 2
> no PHP: os itens só voltam com o porte dela.

### 19.6 O que fica

- **Decisões do dono**: os PD marcados "paridade" a corrigir nos dois lados
  juntos (PD2, PD5, PD7, PD9, PD11, PD12, PD13, PD14, PD15, PD16, PD18, PD19,
  PD24 e PD27, com o R22 da Intranet) e os que o app já corrige e o PHP não
  (PD1, PD3, PD4, PD6, PD8, PD10, PD17, PD20–PD23, PD25 e PD26, por X2–X6,
  X8, X13 e X18–X20); a virada dos endereços antigos (§5.3).
  Com a migração total (12/12/2026), os de paridade são corrigidos só no app
  novo, e só PD2, PD15 e PD19 voltam ao dono
  ([`migracao-total.md`](migracao-total.md), §10, item 6).
- **Medir no VPS** com `medir-documentos.mjs --aplicar` num banco de teste,
  contra uma segunda instância da API na caixa da unit (§15.5, §16.7, §21).
- **`@fastify/busboy` 3.2.7** a partir de 16/12/2026 (§6.1).
- A verificação adversarial independente das correções carga2-02, carga2-01
  e seg2-01: feita (§21; 17 achados confirmados e corrigidos, 1 refutado).

---

## 20. Velocidade do porte

Números da parte 1 inteira, para comparar com o piloto
(`docs/piloto-intranet.md`, §13) e estimar o resto. As linhas (§20.1, §20.2)
e os testes (§20.3) foram contados em 11/12/2026, no fechamento, com o que
veio depois resumido no fim de cada seção; o tempo (§20.4) vai até as
sondas ao vivo (§21.6). Mesmo critério do piloto: linhas totais e
"de código" (sem linhas em branco nem só de comentário). O TypeScript é o
diff contra `1d1b351` (o commit anterior à parte 1): arquivos novos contados
inteiros e, nos alterados, as linhas acrescentadas.

### 20.1 O que foi portado (PHP atual)

| Parte                                                                                                                           | Arquivos |    Linhas | De código |
| ------------------------------------------------------------------------------------------------------------------------------- | -------: | --------: | --------: |
| Controladores (`documents`, `admin`, `notifications`, `profile`, `api` sem `api_indicator_data`, troca de setor do `dashboard`) |        6 |     1 267 |       998 |
| Modelos (`document`, `sector`, `notification`)                                                                                  |        3 |     1 097 |       819 |
| Telas (`views/documents/*`, `views/admin/*`, `views/notifications`)                                                             |        8 |     1 643 |     1 554 |
| Includes usados (`security`, `session`, `helpers`, `cache`, `db`, `config`, `html_sanitizer`)                                   |        7 |       985 |       613 |
| Entrada do módulo (`module.php`, `index.php`, `admin_panel.php`)                                                                |        3 |       338 |       241 |
| JS e CSS (`app.js`, `doc-form.js`, `style.css`)                                                                                 |        3 |       541 |       440 |
| SQL das 8 tabelas da parte 1 (`sql/modules/documentos.sql`)                                                                     |        1 |       194 |       191 |
| **Total portado**                                                                                                               |   **31** | **6 065** | **4 856** |

Fora da conta: o `mailer.php` (71 linhas; só o cron o usa), os layouts
(`admin_layouts.php`, portado no piloto e reaproveitado) e o motor de
documentos (papel, sanitizadores, PDF — do piloto).

### 20.2 O que foi escrito (TypeScript)

| Código                                                                                      |    Arquivos |           Linhas | De código |
| ------------------------------------------------------------------------------------------- | ----------: | ---------------: | --------: |
| Contratos Zod e mensagens (`packages/shared/src/documentos`)                                |          11 |            1 144 |       695 |
| Schema Drizzle das 9 tabelas `doc_*`                                                        |           1 |              345 |       292 |
| API: módulo (`apps/api/src/modulos/documentos`)                                             |          11 |            4 414 |     3 448 |
| API: núcleo (datas novo; carga, PDF, log, sessão, contextos alterados: +380 −31 em 13)      |      1 + 13 |        102 + 380 |        61 |
| Telas (listas, formulário, visualização, papel, configuração, notificações; +568 −39 em 12) |     15 + 12 |      4 341 + 568 |     3 888 |
| **Total** (com contratos +9 em 2 e schema +1 em 1 alterados)                                | **39 + 28** | **10 346 + 958** | **8 384** |
| Script de medição e a trava (`apps/api/scripts`)                                            |           3 |              569 |       456 |

| Testes                                                    |    Arquivos |             Linhas | De código |
| --------------------------------------------------------- | ----------: | -----------------: | --------: |
| Unitários dos contratos (`packages/shared/test`) e schema |       1 + 1 |           139 + 58 |       117 |
| Diferenciais contra o PHP vivo (4 + o harness PHP)        |       5 + 1 |         3 529 + 66 |     3 081 |
| Integração da API                                         |       3 + 3 |        2 227 + 323 |     1 922 |
| Unitários da API (implantação, carga, log, disco, trava)  |       3 + 3 |          287 + 470 |       233 |
| Apoio dos testes da API                                   |       1 + 1 |           205 + 32 |       170 |
| E2E (8 specs) e apoio (contas, documentos, telas)         |      10 + 5 |        3 822 + 150 |     3 261 |
| **Total**                                                 | **23 + 14** | **10 209 + 1 099** | **8 784** |

Fora das tabelas: a implantação em `deploy/vps` (+557 −54 em 12 arquivos:
privilégios por coluna, grupo e modos da pasta compartilhada, Nginx com o
corpo de 55 MB só nas rotas de envio, tetos no `webapp.env`, smoke, ensaio e
`permissoes.sh`) e esta especificação (~2 950 linhas no fechamento; ~3 200
com §21). Depois do fechamento, a verificação independente e a conferência
final acrescentaram ~1 370 linhas de código TypeScript (−400) e ~2 090 de
testes (−40), contra `8015b8b` (§21.3, §21.5); a medida e as sondas ao vivo,
~730 linhas de TypeScript (−170) e ~1 500 de testes (−30), com os
comentários, contra `5eb5d40` (§21.6).

**Proporções** (linhas de código, arquivos novos; os acréscimos em arquivos
existentes somam ~10% a mais): **1,7 linha de TS por linha de PHP portada**
(o piloto: 2,9); **1,8 de testes** (o piloto: 3,7); **3,5 no total** (o
piloto: 6,6). O servidor (contratos, schema, API: 4 496 de código) dá 1,6
por linha de PHP do servidor (2 862: controladores, modelos, includes,
entrada e SQL); as telas, 3 888 para 1 994 de PHP/JS/CSS de tela (1,9).

### 20.3 Testes, por tipo

Contados na execução (os laços que geram um teste por rota ou por caso
entram um a um; JSON do Vitest e lista do Playwright na rodada final):

| Tipo                                |   Testes | Onde                                                                                                                                                                                       |
| ----------------------------------- | -------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unitários dos contratos             |       15 | `packages/shared/test/documentos.test.ts` (o schema das 9 tabelas `doc_*` entra no `schema-confere` do `packages/db`)                                                                      |
| Unitários da API                    |       37 | `arquivos-eperm` 2, `pasta-documentos` 5, `medir-documentos-trava` 10; acrescentados a `implantacao` (13: Nginx, unit, tetos, ensaio, `permissoes.sh`), `carga` (4) e `logSeguro` (3)      |
| Integração da API                   |       94 | `documentos-rotas` 64, `documentos-correcoes` 17, `documentos-correcoes2` 9; acrescentados a `usuario-do-banco` (3: o fluxo inteiro com os GRANT de produção) e a `intranet-carga` (1, F2) |
| Diferenciais contra o PHP vivo      |       63 | `documentos-contratos` 10, `documentos-regras` 19, `documentos-fluxos` 30, `documentos-impressao` 3; acrescentado a `intranet-fluxos` (1, F1)                                              |
| E2E (Playwright, build de produção) |       64 | 8 specs `documentos-*` (6 de interoperação com o PHP vivo pela tela)                                                                                                                       |
| **Total da parte 1**                |  **273** |                                                                                                                                                                                            |
| Roteiro (fora da suíte)             | 30 casos | `docs/roteiro-de-testes/documentos.md`, refeito no ambiente de testes (§15.3, §19.1)                                                                                                       |

A tabela é do fechamento (`8015b8b`). Depois dele, a verificação
independente acrescentou uma 9ª spec de e2e (`documentos-correcoes3`, 2
testes) e testes de unidade, integração e diferencial (§21.3), e a conferência
final mais 5 (§21.5). No fechamento, o workspace inteiro tinha 911 testes de
Vitest (4 pulados de propósito, os que dependem do DOM do PHP 8.4) e 134 de
e2e; na conferência final, 968 passaram e 4 pulados no Vitest e 136 no e2e
(§21.5); depois das sondas ao vivo, 1 017 e 4 pulados no Vitest e 136 no
e2e (§21.6). Cobertura dos requisitos:
os 124 com teste (§15.8); os de tela, também pelo mesmo gesto no PHP
(§15.2, §15.3). O piloto teve 353 testes para 3 457 linhas de PHP; a parte 1,
273 para 6 065 — menos por linha porque o papel, o sanitizador e o PDF já
estavam cobertos pelos testes do piloto.

### 20.4 Tempo

Relógio pelas datas dos arquivos de rascunho de cada etapa e pelos commits
do orquestrador; as revisões rodaram quatro frentes em paralelo (segurança,
fidelidade, telas, carga e implantação). Tudo em 11/12/2026 (UTC):

| Etapa                                                                                                             | Relógio      | Parte |
| ----------------------------------------------------------------------------------------------------------------- | ------------ | ----: |
| Especificar (00:21–01:22)                                                                                         | 1 h          |   ~5% |
| API (01:22–02:37)                                                                                                 | 1 h 15       |   ~6% |
| Telas (02:37–03:56)                                                                                               | 1 h 20       |   ~7% |
| Integrar com o PHP vivo (03:56–05:21)                                                                             | 1 h 25       |   ~7% |
| Publicar no VPS (05:21–06:25)                                                                                     | 1 h 05       |   ~5% |
| 1ª revisão, verificação e correção (06:25–09:39)                                                                  | 3 h 10       |  ~16% |
| 2ª revisão, verificação e correção (09:39–12:38)                                                                  | 3 h          |  ~15% |
| Fechamento (12:38–13:25, com um reinício do contêiner)                                                            | ~45 min      |   ~4% |
| Verificação independente das correções da rodada 2 (13:26–16:21; 4 lentes, §21)                                   | ~2 h 55      |  ~15% |
| Conferência final (16:21–17:35; rodada limpa numa cópia nova, crítica dos documentos e correção, §21.5)           | ~1 h 14      |   ~6% |
| Sondas ao vivo e medida em bytes (17:30–19:57; a medida, três rodadas do kit, as correções e o fechamento, §21.6) | ~2 h 27      |  ~12% |
| **Total**                                                                                                         | **~19 h 36** |       |

Construir (especificar, API, telas, integrar) levou ~26%; publicar,
~5%; revisar, verificar e corrigir, ~65% (o piloto, com as duas
rodadas e o fechamento: ~54%, ~5% e ~37%) — as duas rodadas, ~32%; a
verificação independente, ~15%; a conferência final, ~6%; as sondas
ao vivo com a medida, ~12%. As
revisões acharam 37 defeitos reais (18 + 19, os ids de §17 e §18), todos
corrigidos ou registrados com teste; o fechamento achou mais 2 requisitos sem teste e um
defeito do PHP (§19.2); a verificação independente, mais 17 (1 refutado,
§21), quase todos de carga do papel e do PDF e da trava da medição; a
conferência final, 2 falhas de código (uma do PHP) e 12 de documentação
(§21.5); as sondas ao vivo, 12 falhas de carga (10 no código de `5eb5d40`,
duas críticas — o processo caía por falta de memória —, e 2 nos contornos
da medida), 5 corrigidas pela medida e 7 no fechamento, mais um custo que
a própria prova achou (§21.6).

Ritmo: ~6 060 linhas de PHP em ~19 h 36 ≈ **309 linhas de PHP por
hora de relógio** com tudo — 1,6× o do piloto (~190), que teve as
duas rodadas e o fechamento, sem verificação independente, conferência
final nem sondas ao vivo. Até o fechamento, com o mesmo rigor do piloto,
~464 (2,4×); até a verificação independente, ~379 (2,0×); até a
conferência final, ~352 (1,9×).

### 20.5 O que foi mais caro

1. **Telas como SPA** (13 dos 37 achados: web-01 a web-13): cancelar o envio
   e o documento ser gravado mesmo assim; duas abas com o setor em foco
   trocado; a rede que cai e volta apagando o que foi marcado; outra pessoa
   entrando no mesmo navegador no meio de uma janela; o progresso de um
   envio de 50 MB; o link direto de download com a sessão expirada. O PHP,
   com uma página por pedido, tem tudo isso de graça.
2. **Fidelidade do formulário** (12 achados: fid-01 a fid-12): o setor em
   foco pré-escolhido na edição (PD23/X20) e no formulário novo (fid-07),
   datas com dia ou mês zero, a ordem da categoria digitada como "05", os
   gatilhos de versão comparados com uma cópia do controlador em vez do PHP
   vivo (fid-11) — só o diferencial com o mesmo gesto pegou.
3. **Carga num processo só** (9 achados: carga-01 a 03, carga-05 e carga2-01 a 05),
   mesmo com as regras do piloto escritas na especificação (X13, X14): o CSV
   sem teto derrubava o processo, o PDF de um documento com fotos também
   (carga2-02, crítico), mil versões com notas longas na visualização, o
   envio disputando vaga com o papel, o temporário de envio e o
   `unificar-permissoes`.
4. **Arquivos divididos com o PHP**: envio em fluxo com o MIME real
   (libmagic em WebAssembly, X15), o nome no formato do `uniqid`, a pasta
   compartilhada entre dois usuários do sistema (grupo, 3770, `0640`), os
   privilégios do banco tirados do próprio MariaDB coluna a coluna, e o
   log que não pode levar nome de arquivo nem conteúdo (seg2-01).
5. **Segurança** (3 achados, um alto): a auditoria forjável por `<img>` no
   conteúdo (seg-01, PD21), a corrida entre conferir e gravar (seg-02, PD22)
   e o log com dado pessoal (seg2-01).

### 20.6 O que o piloto barateou

- **O motor de documentos inteiro**: papel, sanitizadores, CSS, editor
  Quill, PDF no servidor e as proteções de carga do PDF vieram prontos; a
  paridade da impressão com o PHP saiu com 0 pixel de diferença na primeira
  etapa que a mediu (§15.4). Nenhuma linha do papel foi escrita de novo.
- **Os layouts** (`admin_layouts`): a tela, a API e os testes do piloto
  servem os Documentos sem mudança.
- **A forma de testar**: o harness PHP, o `ServidorPhp`/`ClientePhp`, a raiz
  pública temporária que divide a pasta de uploads e o e2e contra o PHP vivo
  estavam prontos — a etapa API já saiu com os fluxos comparados linha a
  linha com o PHP.
- **A fundação de tela e a publicação**: sessão, avisos, estados,
  `PaginaDoPapel`, o deploy do Node no VPS (unit, Nginx, ensaio, smoke) —
  a etapa Publicar só acrescentou a pasta compartilhada e as colunas.
- **As regras do §13 do piloto**, escritas na especificação desde o
  começo: ler só as colunas mostradas (a lista do app faz 8 SELECTs contra
  15 do PHP), tetos explícitos, comparar com o mesmo gesto, começar pelo
  diferencial. Não impediram os achados de carga, mas cada um virou teto com
  o mesmo padrão (vaga por pessoa, fila curta, recusa barata).

Resultado: o mesmo tipo de módulo (editor, papel, arquivos, fluxo) saiu a
~2,4× a velocidade do piloto até o fechamento (~1,9× contando a
verificação independente e a conferência final; ~1,6× com as sondas ao
vivo), com metade das linhas de TS por linha de PHP.

### 20.7 Estimativa do resto

> **Migração total (12/12/2026).** A estimativa abaixo é a do
> estrangulamento. A da migração total, que parte destes ritmos, desconta o
> que era só da convivência e soma o núcleo, as rotinas, o e-mail, o backup, a
> administração, o ensaio e a virada, está em
> [`migracao-total.md`](migracao-total.md#11-estimativa), §11: **225 a 350 h**
> com duas rodadas de revisão, **286 a 437 h** com a verificação independente
> e a conferência final, **321 a 486 h** com as sondas ao vivo em tudo
> (recomendado: ~270 a 420 h, com o rigor por tipo de módulo). Com a decisão
> de 23/12/2026 (sem prazo de retorno ao PHP), o plano registra (§11.8) que o
> que era só do retorno não tem hora separada e só será medido na etapa 11;
> as faixas continuam as mesmas, e a conta em vigor é a do §11 do plano.

Atualiza a de `docs/piloto-intranet.md`, §13.6 (lá também resumida). O
legado tem ~91 mil linhas de PHP/JS/CSS; o piloto e a parte 1 portaram
~9,5 mil (≈ 10%), e a F0 o login e as permissões. Restam ~81 mil.

- **Documentos parte 2** (indicadores, fórmulas, planos de ação, modelos,
  importação, análise, Dashboard: ~5,5 mil linhas de PHP/JS): fórmulas e
  datas com muitos ramos (o PHP foi corrigido há pouco, com goldens em
  `tests/caracterizacao`), mas sem papel nem arquivo; no ritmo da parte 1,
  **~12–15 h** (~16–20 h com a verificação independente e a conferência
  final; ~18–23 h com as sondas ao vivo).
- **O resto** (~76 mil): no ritmo da parte 1 até o fechamento (~460
  linhas/h, o mesmo rigor do piloto) seriam ~165 h; com a verificação
  independente e a conferência final (~352 linhas/h), ~220 h; com as
  sondas ao vivo (~309 linhas/h), ~245 h; no do piloto, ~400 h. RH e Enfermagem (LGPD, regras com muitos ramos)
  puxam para o ritmo do piloto; os CRUDs sem editor nem papel, para um
  ritmo maior que o da parte 1.

Faixa razoável: **180 a 300 h de relógio** para o resto (antes: 250 a 450 h),
mantendo as duas rodadas de revisão por módulo — elas custaram ~32% do tempo
aqui e acharam 37 defeitos, um crítico; **240 a 400 h** mantendo também a
verificação independente e a conferência final, que custaram ~21% do tempo
e acharam mais 17 defeitos e 14 falhas (2 de código, uma delas do PHP); e
**270 a 460 h** com as sondas ao vivo nos módulos com carga (papel, PDF,
arquivos), que custaram ~12% do tempo e acharam 12 falhas de carga, duas
críticas. A regra que esta parte acrescenta:
**prever na especificação o que a SPA precisa e o PHP tem de graça**
(cancelar envio, duas abas, rede que cai, outra pessoa no mesmo navegador,
progresso), porque foi o maior grupo de achados.

---

## 21. Verificação independente das correções da rodada 2

A verificação independente das correções da rodada 2 (§18, §19) leu de novo
o porte por quatro lentes (logs e LGPD, carga e PDF, telas e fidelidade,
trava da medição e deploy) e confirmou, com sondas próprias, 17 achados (um
18º, telas-03, foi refutado: só aparecia sem o Nginx na frente):
v3-lgpd_logs-01 e 02, v3-carga_pdf-01 a 05, v3-telas_fidelidade-01, 02 e 04
e v3-trava_deploy-01 a 07. Todos foram corrigidos no app novo e no
`deploy/vps`, cada um com um teste que falha sem a correção — provado
reintroduzindo o defeito (o arquivo de `8015b8b`, o commit da etapa
anterior, ou só a linha do defeito), rodando o teste e desfazendo; nos e2e,
com o build da tela com o código de antes. Nenhum achado é defeito do PHP
(§11 não muda); o PHP legado não foi alterado.

### 21.1 O que mudou, por achado

| Achado                 | O que foi feito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| v3-lgpd_logs-01        | `serializarErro` (`nucleo/logSeguro.ts`) não procura mais literais entre aspas na mensagem do banco (um apóstrofo no valor — "Sant'Ana" — fazia o resto do valor, com o CPF, passar). A mensagem do erro do servidor do MariaDB é montada só com o que não é valor: `ER_DUP_ENTRY` vira `Duplicate entry '?' for key '<chave>'` (a chave sai do fim da mensagem, só com letras, números e `_$.`); os erros de texto fixo (trava, deadlock, conexões, tempo, desligamento) ficam com o texto; os outros, `<código>: texto do banco omitido no log`. Erro de sistema (`errno`) fica com a primeira linha cortada no primeiro apóstrofo.                                                                                                                                                  |
| v3-lgpd_logs-02        | Multipart malformado (sem boundary, boundary de mais de 256 caracteres, corpo sem o fim) e envio cortado pelo cliente não são mais "erro não tratado" (nível error, stack, 500): `nucleo/pedidoInterrompido.ts` reconhece os erros do parser (`@fastify/busboy`) e o pedido abortado; o envio de documento devolve 400 `requisicao` ou, cortado, registra só `envio interrompido pelo cliente` (nível info) — `EnvioInterrompido` em `modulos/documentos/arquivos.ts`; o tratador geral do `servidor.ts` faz o mesmo para as outras rotas.                                                                                                                                                                                                                                             |
| v3-carga_pdf-01        | O papel é **medido antes de montar**, com as variáveis do layout já trocadas: `medirPapel` (`packages/documentos/src/renderizar.ts`) soma conteúdo, capa, cabeçalho e rodapé com `tamanhoDoStrtrPhp` (o tamanho do `strtr` sem montar a string), o fundo três vezes (`VEZES_DO_FUNDO_NO_PAPEL`) e 96 KB de texto fixo. Papel da tela, cópia pública e prévias: acima de `PAPEL_MAX_MB` (32) → 422 `papel_grande`; acima de `PAPEL_PESADO_KB`, a vaga do papel pesado e a soma em montagem (`PAPEL_MONTAGEM_MAX_MB`, 64) → 503 com `Retry-After` (`papelDaTela`, `modulos/intranet/papel.ts`). PDF: a mesma medida, com o tamanho das imagens embutidas, contra `PDF_PAPEL_MAX_MB` e `PDF_MONTAGEM_MAX_MB` antes de montar (`montarPapelDoPdf`, `nucleo/documentos/pdf/papelDoPdf.ts`). |
| v3-carga_pdf-02        | A conferência das imagens do PDF não faz mais `replace(/[A-Z]+/g)` sobre o papel inteiro (com fundo de 5 MB três vezes e a capa, o heap de 512 MB acabava antes do teto `pdf_grande`): `trechosDeImagem` (`pdf/imagens.ts`) anda pelos `data:` com `exec`, sem copiar o papel em minúsculas, e o base64 limpo é decodificado direto. A reserva do PDF já conta as imagens do layout (`tamanhosDasImagens`, `imagensCertasNoPapel`).                                                                                                                                                                                                                                                                                                                                                    |
| v3-carga_pdf-03        | `papel` e `pagina` reservam a vaga pelo tamanho gravado do papel INTEIRO — conteúdo, capa e as partes dos layouts de página e de capa (`bytesGravadosDoPapel`, `bytesDoLayout`) —, e o papel medido (§ acima) entra na soma em montagem; cabeçalho de 1,2 MB com a vaga ocupada → 503, não mais 200 com o laço preso. A prévia da Intranet e a do layout no admin passaram pelo mesmo caminho.                                                                                                                                                                                                                                                                                                                                                                                         |
| v3-carga_pdf-04        | A visualização não traz mais todas as ciências de todos os ciclos: o ciclo corrente vem inteiro; os anteriores, as 1 000 confirmações mais recentes (`LIMITE_CIENCIAS_ANTERIORES_NA_TELA`), com `ciclosAnterioresTotal` e `confirmacoesAnterioresTotal` contados no banco (`confirmacoesDoDocumento`, `consultas.ts`). A tela mostra o total de ciclos e o aviso "Mostrando as 1000 confirmações mais recentes de N." (X22).                                                                                                                                                                                                                                                                                                                                                           |
| v3-carga_pdf-05        | O PDF de fotos legítimo não segura mais o laço de eventos de uma vez: a montagem cede a vez (`setImmediate`) entre medir, montar, estilos e conferir imagens; a conferência é a do item 02 (8 MB × 3 em 0,9 s, antes estourava o heap). O teto da soma em montagem, que deixava dois papéis de 12 MB montarem juntos, foi recalibrado: `PDF_MONTAGEM_MAX_MB` padrão 16 → 12 (um papel de cada vez no teto; o `implantacao.test.ts` amarra o modelo do VPS a ≤ 12).                                                                                                                                                                                                                                                                                                                     |
| v3-telas_fidelidade-01 | O PUT e o POST de documento grande que esperavam a vaga e cujo cliente desistiu (Cancelar, aba fechada) não gravam mais: depois da vaga, `clienteSaiu(reply)` (o socket da resposta já fechado) devolve `EnvioInterrompido` antes da transação, e o arquivo enviado é apagado. A auditoria não quebra mais com `req.ip` indefinido (socket já fechado): `ipDoCliente` tolera `undefined`, e o contexto autenticado guarda o IP no começo do pedido.                                                                                                                                                                                                                                                                                                                                    |
| v3-telas_fidelidade-02 | O campo Setor do formulário novo acompanha só a troca do foco feita **nesta aba**, no seletor do topo (`aoTrocarFocoNestaAba`, `SeletorDeSetor.tsx`); antes, seguia a consulta do foco, que é buscada de novo quando a janela volta a ter foco — o foco trocado em outra aba mudava o setor de um formulário já preenchido, e o documento ia para lá. fid-07 (a troca nesta aba leva o campo junto) continua.                                                                                                                                                                                                                                                                                                                                                                          |
| v3-telas_fidelidade-04 | `{{data}}` no papel (cabeçalho, rodapé, capa) é o `date('d/m/Y', strtotime())` do PHP: `dataBr` (`nucleo/documentos/pagina.ts`) passou a usar `Documentos.dataComoPhp` — dia 0 recua para o último dia do mês anterior, mês 0 para dezembro, "0000-00-00" vira "30/11/-0001" — em vez de recortar a string ("00/08/2027").                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| v3-trava_deploy-01     | A limpeza do `medir-documentos.mjs` apaga só o que a execução criou: os ids que a API devolveu (cada envio), os ids dos INSERTs em lote (`insertId` + `affectedRows`, conferidos pela marca) e os documentos com a marca sorteada da execução ("Medição-porte &lt;8 hex&gt; ...", comparada byte a byte), com os arquivos deles; sem nada criado, nada é apagado. Documentos de outras pessoas com "Medição-porte" no título (qualquer caixa ou acento) ficam.                                                                                                                                                                                                                                                                                                                         |
| v3-trava_deploy-02     | Ctrl+C, SIGTERM e SIGHUP param a medição (os pedidos em curso são abortados) e passam pela mesma limpeza (saída 130/143/129). As contas "medicao.N" têm senha sorteada na hora (só na memória), não mais o hash da conta de medição. Contas "medicao.N" de antes param o script ANTES de medir (código 4); `--remover-sobras` apaga as de e-mail `medicao.N@teste.invalid` e os documentos com marca de execução. Erros mostram só a mensagem — nunca o SQL, que levava o hash. O cabeçalho foi corrigido.                                                                                                                                                                                                                                                                             |
| v3-trava_deploy-03     | Antes de medir, um documento de conferência é enviado pela API do `--url` e tem de aparecer no banco de `DB_NAME`; se não aparece, o script o remove pela API e para (código 5). O banco é aberto na ordem da API: `DB_SOCKET` vence `DB_HOST` (`conexaoDoBanco`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| v3-trava_deploy-04     | Os pedidos vão sem `Origin` (a API aceita pedido que não vem de navegador); `--origem` manda o que a pessoa disser. A medição no VPS foi documentada: uma segunda instância da API na caixa da unit (`systemd-run` com o `MemoryMax` e uma cópia do `webapp.env` ligada ao banco de teste) — README do `webapp/`, "Medição de Documentos", e `deploy/vps/README.md`.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| v3-trava_deploy-05     | A marca de teste tem de ser um segmento inteiro do nome (`(^\|_)(testes?\|ensaio\|doc1\|medicao\|e2e\|test)(_\|$)`), e nomes que lembram cópia de dados reais (`restauro`, `prod`, `producao`, `real`) são recusados mesmo com ela: o `unificar_restauro_ensaio` do `restaurar-ensaio.sh` só passa com `--confirmar-banco`.                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| v3-trava_deploy-06     | `permissoes.sh`: os `find` do bloco de `uploads/documentos` têm `-ignore_readdir_race` (o temporário que o Node apaga entre a leitura da pasta e o `stat` não derruba mais o `-mmin` com ENOENT), e o `chown`/`chmod` do `-exec` tolera o arquivo que sumiu depois de o `find` listar (refaz um a um; o que falhou e não existe é ignorado; o que falhou e existe continua parando o script). O `publicar.sh` diz qual passo falhou (passo 5) e o que já foi feito.                                                                                                                                                                                                                                                                                                                    |
| v3-trava_deploy-07     | A poda dos temporários vale só para **arquivo** (`-type f`): uma pasta `.envio-*.part` recebe dono e modo como as outras (antes escapava do `chown`, o `chmod` do site dava EPERM nela e o script parava em toda publicação), com um AVISO no stderr.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

### 21.2 Decisões

- **lgpd_logs-01, nada de expressão regular sobre valores**: como em seg2-01,
  só sai o que não é valor. O texto do erro de chave duplicada perde o valor
  e fica com o nome da chave, que basta para saber o que aconteceu.
- **carga_pdf-01/03, medir em vez de montar**: as variáveis multiplicam o
  papel depois dos tetos de gravação (`{{titulo}}` de 1 MB na capa repetido
  dá centenas de MB); medir com o mesmo `strtr` mas só somando tamanhos
  custa pouco e acontece antes de qualquer string grande existir. A medida
  é por cima (folga de até 96 KB) — nunca deixa passar um papel maior.
- **carga_pdf-04, X22**: 1 000 é folga para hospitais grandes (o ciclo
  corrente, o que importa para a ciência, vem inteiro); o histórico inteiro
  continua no banco.
- **carga_pdf-05, 12 MB**: com `PDF_PAPEL_MAX_MB` 12, o teto da soma em 12 faz
  o segundo papel grande esperar (503 com `Retry-After`), em vez de dois
  papéis de 12 MB disputarem os 512 MB de heap.
- **telas_fidelidade-01, o socket da RESPOSTA**: `req.raw.destroyed` fica
  verdadeiro assim que o corpo é lido, mesmo com o cliente esperando; o que
  diz "o cliente foi embora" é `reply.raw.destroyed` (sondado no Node 22).
- **telas_fidelidade-02, como o PHP**: a página aberta não muda sozinha; o
  envio grava o setor que a tela mostrava. A troca feita na própria aba
  continua levando o campo (fid-07, §18).
- **trava_deploy-01/02, marca sorteada**: a marca byte a byte pega também o
  documento que a API gravou sem chegar a devolver o id (o envio cortado por
  um sinal); a chance de outra pessoa ter um título com a mesma marca de 8
  letras hexadecimais é desprezível.
- **trava_deploy-03, conferir pela escrita**: dois bancos semeados pelo mesmo
  script têm os mesmos ids; só um documento com título sorteado prova que a
  API e o `DB_NAME` são o mesmo banco.
- **trava_deploy-06, tolerar só o que sumiu**: "No such file or directory"
  de arquivo que não existe mais é corrida esperada (o Node termina envios o
  tempo todo); qualquer outro erro continua parando o script.

### 21.3 Testes novos e alterados, e a prova de cada um

| Arquivo                                                                                 |        Testes | Achado                                                    | Sem a correção (defeito reintroduzido)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------------------- | ------------: | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/test/unidade/logSeguro.test.ts`                                               | +4 (17 casos) | lgpd_logs-01                                              | com o `logSeguro.ts` de `8015b8b`: 11 falham, contando o de integração da linha abaixo (Ávila, Ana, avila.MARCAS1…, Arc, 000.000.013-25, 000.000.015-97, datetime, ENOENT…)                                                                                                                                                                                                                                                                                                                                                   |
| `apps/api/test/integracao/documentos-correcoes2.test.ts`                                |            +1 | lgpd_logs-01                                              | categoria "Sant'Ana" duplicada: `expected '{"level":30…' not to contain '000.000.002-72'`                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `apps/api/test/integracao/documentos-correcoes3.test.ts`                                |     15 (novo) | lgpd_logs-02, carga_pdf-01 a 04, telas_fidelidade-01 e 04 | lgpd-02: `expected 'HTTP/1.1 500 Internal Server Error' to match /^HTTP\/1\.1 400/`; carga-01/02/03 (rotas de `8015b8b`): "2928654 bytes: expected 200 to be 422", "2321478 bytes: expected 200 to be 422", 2× "expected 'pendente' to be 503", "expected 200 to be 503"; carga-04: "expected 1500 to be 1000"; telas-01: o título "(editado e cancelado)" gravado (versão 2) e `TypeError: Cannot read properties of undefined (reading 'trim')`; telas-04: papel sem "CAB-DATA 31/07/2027 FIM", "10/12/2026", "30/11/-0001" |
| `apps/api/test/unidade/imagens-heap.test.ts` (+ `test/apoio/conferir-imagens-filho.ts`) |      1 (novo) | carga_pdf-02                                              | filho com `--max-old-space-size=512`: "FATAL ERROR: Reached heap limit … JavaScript heap out of memory" (o novo: "ok 4 4")                                                                                                                                                                                                                                                                                                                                                                                                    |
| `packages/documentos/test/medir.test.ts`                                                |      8 (novo) | carga_pdf-01                                              | (a medida: `tamanhoDoStrtrPhp` = `strtrPhp().length`; `medirPapel` ≥ o papel montado e a menos de 96 KB dele; 1 MB de `{{titulo}}` na capa medido em mais de 156 MB sem montar)                                                                                                                                                                                                                                                                                                                                               |
| `apps/api/test/unidade/implantacao.test.ts`                                             |            +5 | carga_pdf-05, trava_deploy-06/07                          | modelo com 16: `expected 16 to be less than or equal to 12`; `permissoes.sh`/`publicar.sh` de `8015b8b`: 4 falham — "chown: cannot access '…/doc_some.pdf'", "find: '…/.envio-….part': No such file or directory" (corrida de verdade, 20 000 temporários apagados durante o bloco), a pasta `.envio-*.part` sem `chown`, o `publicar.sh` sem a mensagem do passo 5                                                                                                                                                           |
| `apps/api/test/unidade/carga.test.ts`                                                   |        ajuste | carga_pdf-01                                              | (as opções novas `papelMaxBytes`, `papelMontagemMaxBytes`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `apps/api/test/diferencial/documentos-regras.test.ts`                                   |            +1 | telas_fidelidade-04                                       | contra o `formatarData` do PHP vivo: `expected '00/08/2027' to be '31/07/2027'`                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `apps/api/test/unidade/medir-documentos-trava.test.ts`                                  |       +5 (15) | trava_deploy-03/05                                        | com a regra e a ordem antigas na trava: 4 falham — "unificar_restauro_ensaio: expected true to be false", `{ host: '127.0.0.2', port: 3999 }` em vez do socket, "ECONNREFUSED" em vez de "ENOENT", a simulação dizendo que seguiria                                                                                                                                                                                                                                                                                           |
| `apps/api/test/integracao/medir-documentos.test.ts`                                     |      6 (novo) | trava_deploy-01 a 04                                      | com o script de `8015b8b`: 6 falham — todos no login (403 por Origin, achado 04); com o de `8015b8b` só com o Origin trocado pela `APP_URL`: os documentos de terceiros apagados (`expected [] to deeply equal [ 149, 150, 151 ]`) na execução que falha e na que termina, SIGINT sem limpeza (`expected null to be 130`), a conta medicao.7 de antes: mede e cai no `Duplicate entry 'medicao.7'` com o SQL e o hash na saída (`expected 1 to be 4`), banco trocado: `expected +0 to be 5`                                   |
| `apps/web/e2e/documentos-correcoes3.spec.ts`                                            |      2 (novo) | telas_fidelidade-02, carga_pdf-04                         | build com o `Formulario.tsx`/`SeletorDeSetor.tsx` de `8015b8b`: o campo Setor vira a Enfermagem (`Received: "32"`) quando a janela volta a ter foco depois da troca em outra aba; build com as rotas/consultas/tela de `8015b8b`: sem o aviso "Mostrando as 1000 confirmações mais recentes de 1500."                                                                                                                                                                                                                         |

Rodar: `pnpm test` e `pnpm e2e` na raiz do `webapp/`; só o e2e desta
correção: `pnpm --filter @unificar/web exec playwright test documentos-correcoes3`
depois de `pnpm build`. Chaves novas no `webapp.env` (e no `.env.example`):
`PAPEL_MAX_MB` (32) e `PAPEL_MONTAGEM_MAX_MB` (64; nunca menor que o
anterior, a configuração recusa); `PDF_MONTAGEM_MAX_MB` passou a 12. Um
`webapp.env` sem as linhas usa os mesmos valores.

### 21.4 O que fica

- **Medir no VPS** (§15.5, §16.7) com a segunda instância da API na caixa da
  unit, agora que o script confere o banco e só apaga o que criou.
- **Um `kill -9` no meio da medição** ainda deixa as contas (com senha que
  ninguém sabe) e os documentos com a marca: a execução seguinte para antes
  de medir; `--remover-sobras` lista as marcas e
  `--remover-sobras=<marca>` limpa a da execução cortada (§21.6).

### 21.5 Conferência final

A conferência final repetiu a rodada inteira numa cópia nova do repositório
(um worktree em `691d48f`, só com o que o git traz) e leu de novo os
documentos contra o código e o git. Achou 14 falhas: 2 na rodada limpa (F1
e F2) e 12 nos documentos (C1 a C12). Todas se reproduziram antes de
qualquer mudança; nenhuma foi refutada. As duas de código ganharam um teste
que falha sem a correção — provado com o arquivo de `691d48f` de volta, o
teste rodado e a correção refeita; as de texto foram corrigidas onde
estavam. O PHP legado mudou numa linha (F2, cuja falha é dele), com `php -l`
no 8.3 e no 8.4 e o `tests/caracterizacao/verificar.php`.

| Falha | O que falhou                                                                                                                                                                                                                                                                                                                                                                                                                                | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1    | Uma cópia limpa não tem `config/config.php` (fica fora do git). Os apoios dos testes apontavam o PHP para ele, o bootstrap caía no `config.example.php` (`portal_unificado`) e os diferenciais e os de interoperação quebravam sem dizer por quê: no worktree, `documentos-papel` com 5 falhas e `documentos-regras` com 7, "AVISO: nenhum config.php encontrado; usando config.example.php" e `Unknown database 'portal_unificado'` no log | Config versionado dos testes, `apps/api/test/apoio/config-teste.php`: o banco de `UNIFICAR_DB_NAME`, a conexão das mesmas `DB_HOST`, `DB_PORT`, `DB_USER` e `DB_PASSWORD` do Node, e-mail e Moodle desligados, o resto como o `config.example.php`. O `vitest.config.ts` o exporta (`UNIFICAR_CONFIG`) para todo subprocesso; o `ServidorPhp`, o `consultarPhp`, o `consultarDocumentosPhp`, a raiz de teste dos Documentos e os 8 testes que montam um config próprio partem dele (`CONFIG_PHP`, `test/apoio/servidorPhp.ts`); no e2e, o `ambienteDoPhp` (o `php -S` e o cron do `documentos-interoperacao`). O `ServidorPhp.iniciar` e o `e2e/preparar.ts` conferem, antes de subir, que o config existe e lê o banco do teste (`conferirConfigPhp`) e param com a causa. README do `webapp/` ("Banco e Redis dos testes" e "E2E") e `piloto-intranet.md` §6.8 |
| F2    | Com o envio de e-mail desligado, o `Core\Mailer::sendDetailed` gravava no `php_errors.log` "Mailer desabilitado — e-mail para &lt;endereço&gt; não enviado (&lt;assunto&gt;)": o cron de Documentos deixou no e2e 4 linhas com endereço e título do documento. Não é regressão do porte (a linha é de antes)                                                                                                                                | `core/src/Mailer.php`: a linha fica, sem o destinatário e sem o assunto — "Mailer desabilitado — e-mail não enviado (Administração > E-mail)."; quem chama continua recebendo `DESABILITADO`. Registrado em `docs/correcoes-legado.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| C1    | §18 dizia 21 achados e listava 19; os totais davam 39 em vez de 37 (§19.2, §20.4, §20.5, §20.7 e `piloto-intranet.md` §13.6), e o grupo de carga de §20.5 contava o carga-04, que nunca se confirmou                                                                                                                                                                                                                                        | 19 em §18; 37 (18 + 19) nos totais; carga com 9 (carga-01 a 03, carga-05 e carga2-01 a 05)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| C2    | As listas de decisões dos PD em §4, §12 e §19.6 não batiam com a coluna "No porte" de §11                                                                                                                                                                                                                                                                                                                                                   | Paridade: PD2, PD5, PD7, PD9, PD11 a PD16, PD18, PD19, PD24 e PD27; o app corrige: PD1, PD3, PD4, PD6, PD8, PD10, PD17, PD20 a PD23, PD25 e PD26 (X2–X6, X8, X13 e X18–X20) — nas três seções                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| C3    | §20 parava no fechamento: sem a verificação independente (13:26–16:21, 17 achados) e com o fechamento até 13:40 (o commit dele é das 13:24)                                                                                                                                                                                                                                                                                                 | §20.4 com o fechamento até 13:25, a verificação independente e esta conferência; ritmo, proporções e estimativa (§20.7 e `piloto-intranet.md` §13.6) refeitos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| C4    | §20.2 e §20.3 traziam os números do fechamento sem dizer que eram dele; §21 não tinha a saída da rodada final                                                                                                                                                                                                                                                                                                                               | §20.2 e §20.3 dizem de quando são e dão os de agora; a rodada final está abaixo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| C5    | `medir.test.ts` com "9 (novo)" em §21.3; são 8                                                                                                                                                                                                                                                                                                                                                                                              | 8                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| C6    | A linha v3-trava_deploy-05 de §21.1 quebrada: as barras da expressão sem escape dividiam a célula e o código ficou colado no texto                                                                                                                                                                                                                                                                                                          | Barras escapadas (`\|`) e espaços de volta                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| C7    | O X22 de §4 sem a coluna "Por quê"                                                                                                                                                                                                                                                                                                                                                                                                          | A justificativa: carga num processo só (v3-carga_pdf-04)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| C8    | §3.5: `/documentos` "redireciona (X18)"                                                                                                                                                                                                                                                                                                                                                                                                     | X16                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| C9    | §19.6 ainda dava a verificação independente como pendente; §16.7 mandava apagar à mão os `.envio-*.part` (o `unificar-permissoes` os apaga desde o carga2-03); `arquitetura.md` não citava o §21; §21 não dizia do telas-03 refutado                                                                                                                                                                                                        | Os quatro corrigidos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| C10   | §3.7 e §16.4 listavam 3 das 7 chaves `DOCUMENTOS_*`                                                                                                                                                                                                                                                                                                                                                                                         | As quatro do CSV (carga-01) nas duas listas; §16.4 aponta os tetos do PDF e do papel (`piloto-intranet.md` §5.4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| C11   | Caminho de rascunho em §20.4 e num comentário do `implantacao.test.ts`                                                                                                                                                                                                                                                                                                                                                                      | Tirados                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| C12   | "Joana d'Arc" num caso do `logSeguro.test.ts`, sem a marca de fictício                                                                                                                                                                                                                                                                                                                                                                      | "Joana d'Arc Fictícia" (o apóstrofo, que o caso exercita, continua)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

**Decisões.**

- **F1, config dos testes versionado**, em vez de fazer o `config.example.php`
  ler `UNIFICAR_DB_NAME`: o modelo de produção continua sem ler variável de
  ambiente, o PHP legado não muda por uma falha que não é dele e um clone
  novo roda sem passo manual. Os testes deixam de usar o `config/config.php`
  da máquina também quando ele existe: o PHP e o Node leem a conexão das
  mesmas variáveis, e a rodada sai igual no notebook e numa cópia limpa (o
  motivo do `tests/caracterizacao/config.carac.php`).
- **F2, nem o domínio**: um domínio próprio identifica a pessoa como o
  endereço; a linha só precisa dizer que algo não saiu. Feito como correção
  do legado, com teste, à parte do porte.

| Arquivo                                              |   Testes | Falha | Sem a correção                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------- | -------: | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/test/diferencial/php-config-teste.test.ts` | 4 (novo) | F1    | com os apoios, o `vitest.config.ts` e os apoios do e2e de `691d48f`, os 4 falham: o PHP de um subprocesso do vitest carrega `<repositório>/config/config.php`, não o `config-teste.php`; 11 arquivos de teste (os 8 que montam um config, `apoio/documentos.ts`, `e2e/apoio/uploads.ts` e `documentos-interoperacao.spec.ts`) apontam o `config/config.php` (`expected [ …(11) ] to deeply equal []`); o `ServidorPhp` sobe com um config que lê `portal_unificado` e com um config que não existe (`promise resolved … instead of rejecting`) |
| `apps/api/test/diferencial/php-mailer-log.test.ts`   | 1 (novo) | F2    | com o `Mailer.php` de `691d48f`: `expected '[…] Mailer desabilitado — e-mail para pessoa.ficticia.f2@example.com não enviado ([Gestão Documental] Documento vence em 5 dias: POP Fictício F2)' not to contain 'pessoa.ficticia.f2@example.com'`                                                                                                                                                                                                                                                                                                |
| `apps/api/test/unidade/logSeguro.test.ts`            |   ajuste | C12   | (só o valor do caso; os 17 continuam passando)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

**Prova na cópia limpa** (F1): o mesmo worktree em `691d48f`, sem
`config/config.php`, com a correção por cima — `pnpm test` com shared 36, db
59, documentos 59 e api com 67 arquivos, 813 passaram e 4 pulados; nenhum
`Unknown database` (a pasta `storage/logs` do worktree nem chegou a ser
criada).

**Rodada final** (no repositório, banco recriado do zero para o `pnpm test`
e outro para o `pnpm e2e`):

| Passo                                                                                           | Saída                                                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                                                                                | os 5 projetos "Done"                                                                                                                                                                                                    |
| `pnpm lint`                                                                                     | ESLint sem erro; "All matched files use Prettier code style!"                                                                                                                                                           |
| `pnpm test` (banco `unificar_doc1_final_fix_test` recriado)                                     | shared 36, db 59, documentos 59; api "Test Files 68 passed (68)", "Tests 814 passed \| 4 skipped (818)"                                                                                                                 |
| `pnpm e2e` (banco `unificar_doc1_final_fix_e2e` recriado, `E2E_PORT=3399`, `E2E_PHP_PORT=8359`) | "136 passed (6.6m)", sem repetição; no `php_errors.log` do PHP do e2e, as 4 linhas do cron de Documentos são "Mailer desabilitado — e-mail não enviado (Administração > E-mail)": nenhuma com endereço, nenhuma com CPF |
| `pnpm verificar:permkeys`                                                                       | "catalogo.gerado.ts em dia (8 módulos, 248 permissões)."                                                                                                                                                                |
| `php -l core/src/Mailer.php` no 8.3 e no 8.4                                                    | "No syntax errors detected" nos dois                                                                                                                                                                                    |
| `php tests/caracterizacao/verificar.php` (8.3)                                                  | "OK: 7 alvo(s) idênticos ao golden (346 divergência(s) aprovada(s) em excecoes.json)."                                                                                                                                  |
| o mesmo no 8.4                                                                                  | "DIVERGIU SÓ NA VERSÃO DO PHP: nenhum caso mudou" (o golden é do 8.3; a saída 1 é de propósito)                                                                                                                         |
| `shellcheck -x -S warning`                                                                      | nenhum `.sh` mudou nesta conferência                                                                                                                                                                                    |

Os 4 pulados são os `skipIf` de sempre (dependem do DOM do PHP 8.4). O
`pnpm lint` apontou, depois do `pnpm test`, 4 imports de `RAIZ` que a troca
pelo `CONFIG_PHP` deixou sem uso; tirados, os 4 testes, o `docs-ancoras` e o
`php-config-teste` rodaram de novo: 6 arquivos, 76 testes passaram.

**O que fica.**

- **Dois outros registros do PHP com o destinatário no log**, fora do porte
  e do ramo do F2: `modules/manutencao/config.php` ("sendMail failed to
  &lt;endereço&gt;", quando o `mail()` falha) e
  `modules/rh/app/helpers/Mailer.php` ("destinatário inválido —
  &lt;o que foi digitado&gt;"). Corrigidos depois, com o mesmo critério: as
  linhas ficam, sem o endereço ("sendMail: mail() falhou — e-mail não
  enviado." e "Mailer: destinatário inválido — e-mail não enviado."). Os
  dois casos entraram no `php-mailer-log.test.ts`, que falha com as linhas
  antigas (`docs/correcoes-legado.md`).
- **Um `php_errors.log` de antes desta versão** pode ter linhas com endereço
  e título: o rodízio do log as tira.
- **O config dos testes não lê `DB_SOCKET`** (o `Core\DB` não tem socket
  configurável): fora do socket padrão do PHP, use `DB_HOST` e `DB_PORT`.
- **O `config/config.php` local** continua servindo ao portal aberto à mão
  (`docs/ambiente-de-testes.md`); os testes automáticos não dependem mais
  dele.
- O que §21.4 lista (medir no VPS; um `kill -9` no meio da medição).

### 21.6 Medida em bytes e sondas ao vivo

A conferência final deixou cinco hipóteses de leitura de código sobre a
medida do papel (v3-carga_pdf-01/03) e o `medir-documentos.mjs`. As cinco se
confirmaram: cada uma ganhou primeiro um teste, rodado no código de
`5eb5d40` (falhou pelo motivo da hipótese), depois a correção e o mesmo teste
passando. O PHP legado não mudou.

| Item | O que falhou (no código de `5eb5d40`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | `medirPapel` e `tamanhoDoStrtrPhp` somavam `String.length` (unidades UTF-16) e `bytesDoLayout` usava `.length`, mas os tetos e as reservas são bytes. Uma capa de 104 000 `{{titulo}}` com um título de 250 '€' (3 bytes, não escapado) media 26 379 343 — abaixo dos 32 MiB de `PAPEL_MAX_MB` — para um papel de ~78 MB; com '中', o mesmo; com emoji (4 bytes, 2 unidades), ~52 MB. Na API: capa de 5 000 `{{titulo}}` com 240 '€' saía 200 com 3 663 245 bytes (teto de 2 MB no teste); cabeçalho de 400 mil '中' (1,2 MB) não pedia vaga; o PDF reservava 1 756 695 para um papel de 2 486 482 bytes; texto de 600 mil '中' (1,8 MB) passava de `PDF_HTML_MAX_MB` (1,5) contado em caracteres | `bytesUtf8` (`packages/documentos/src/utf8.ts`): bytes UTF-8 por varredura, sem codificar nem copiar e sem `Buffer` (o pacote roda no navegador); o começo ASCII sai pela busca da expressão regular, o resto caractere a caractere (30 milhões de caracteres de HTML em português em ~90 ms; só ASCII, ~30 ms); substituto sem par conta 3 bytes, como o `Buffer.byteLength`. `tamanhoDoStrtrPhp` e `medirPapel` (agora `medidaDoPapel`, que devolve também o custo do item 2) contam bytes em tudo — conteúdo, título, CSS, barra, partes com as variáveis, URLs. Na API, `bytesDoLayout` usa `Buffer.byteLength`; `bytesForaDasImagens` e o `bytesFora` de `conferirImagens` contam bytes (o corpo das imagens sai pelo número de caracteres: base64 é ASCII; se não for, a diferença fica do lado de fora, por cima); `papelDaTela` confere o `Buffer` montado contra `PAPEL_MAX_MB` (rede de segurança, como o PDF já fazia) |
| 2    | Variável dentro de atributo (D24): `comVariaveis` passa a parte inteira, já trocada, de novo pelo parse5 (`refiltrarAtributos`: uma análise e duas serializações), a cada papel, sem cache e fora da medida. Capa de 540 KB com 20 000 `<b title="{{titulo}}">` e título de 250 aspas: medida 29,0 MB (abaixo do teto), `refiltrarAtributos` 1 874 ms, `montarPapel` 1,9–2,2 s, heap de 16,7 para 371,8 MB (o processo aguenta: passou até com `--max-old-space-size=256`). Pela rota: 200 com 29 296 845 bytes e o laço parado 1 495 ms; no PDF (8 000 `<b>`, ~11,6 MB), a recusa vinha depois de montar, com o laço parado 514 ms                                                               | O custo da refiltragem entra na medida (`medidaDoPapel(...).refiltragem`): nas partes que `comVariaveis` refiltra (troca alguma variável e tem variável dentro de tag), os bytes depois da troca mais 8 por abertura de tag ou atributo (`estimarNos`). Teto próprio, `REFILTRAGEM_MAX` (4 MiB de custo): acima dele, `papelDaTela` recusa com 422 `papel_grande` (a mesma mensagem de documento grande) e `montarPapelDoPdf` com `pdf_grande` — antes de montar. Documento normal: custo 0 (sem variável em atributo) ou de poucos bytes (um `<a href="{{titulo}}">` no cabeçalho); os diferenciais contra o PHP continuam passando                                                                                                                                                                                                                                                                                              |
| 3    | `cssDeFontes` (de `intra_layouts.fonts` e `font_sizes`, colunas `TEXT` de até 64 KB) ficava fora da medida, coberto só pela folga de 96 KB do texto fixo. Cada nome vira `.ql-font-<slug>{font-family:'<nome>'}` (~3× o que ocupa no JSON; em texto separado por vírgulas, 2 bytes viram ~28): com as duas colunas cheias em JSON, o papel tinha 626 387 bytes e a medida dava 278 476; em vírgulas, 1 196 863 contra 278 468                                                                                                                                                                                                                                                                     | `bytesDeCssDeFontes` (`layout.ts`) soma os bytes linha a linha, sem juntar o CSS, e entra na medida. O texto fixo do papel mede ~28 KB (a folga de 96 KB continua por cima)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 4    | `capaDoPapel` (Documentos) guardava o "há algo visível?" num mapa à parte de 5 000 capas; com a chave fora do mapa e a capa sanitizada ainda no cache, relia a capa CRUA do banco a cada papel: até 16 MB fora do cache, da linha ATUAL (não da versão cuja chave e cujo tamanho a reserva contou), sem sanitizar nem medir. Não passava pelos mesmos tetos: a reserva olhava o tamanho antigo. No teste, a 2ª abertura depois de 5 001 outras capas leu de novo (2 leituras), trazendo os 2 MB regravados depois de resolver                                                                                                                                                                     | O mapa saiu, e com ele a releitura: a capa guardada no cache é `sanitizar(capaOuVazio(gravada))`, e o sanitizador de '' é '', então capa guardada não vazia é capa visível. A guardada vazia com o texto gravado visível (só um `<script>`) dá o mesmo papel que sem capa — sem layout de capa, o papel não desenha capa vazia (`capaEscolhida`, como o `renderHtml` do PHP); com layout de capa, há capa de qualquer jeito. O "há capa?" continua sendo o do texto gravado (D84/D87)                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 5    | `medir-documentos.mjs --remover-sobras` apagava, por desenho, todo documento cujo título tivesse o formato da marca ("Medição-porte &lt;8 hex&gt; ..."): um documento de outra pessoa intitulado "Medição-porte deadbeef relatório anual da UTI" ia junto, com o arquivo ("Sobras removidas: 1 conta(s) medicao.N e 3 documento(s)", 2 da medição e o de terceiro). A marca não aparecia no começo da execução (só na limpeza)                                                                                                                                                                                                                                                                    | `--remover-sobras` sozinho só **lista**: as marcas com quantos documentos cada uma tem e as contas `medicao.N` (só ids e contagens; nenhum título) — "Nada foi apagado". `--remover-sobras=<marca>` (8 letras hexadecimais; outra coisa → código 2) apaga os documentos dessa marca (com `--uploads`, os arquivos) e as contas do script (e-mail `medicao.N@teste.invalid`, a mesma regra de antes) e diz quais marcas ficaram. Cada medição mostra a marca no começo ("Marca desta execução: &lt;marca&gt;"); o código 4 e a falha da limpeza dizem como listar e apagar. Cabeçalho do script, README do `webapp/` ("Medição de Documentos") e §15.5/§21.4 atualizados; a trava de nome de banco (`medir-documentos-trava.mjs`) não mudou                                                                                                                                                                                        |

**A unidade, conferida em toda comparação com teto e toda reserva** (item 1):
`PAPEL_MAX_MB`, `PAPEL_PESADO_KB` e `PAPEL_MONTAGEM_MAX_MB` contra a medida
(bytes) e contra `bytesGravadosDoPapel` (`OCTET_LENGTH` do conteúdo e da capa
mais `bytesDoLayout`, agora bytes; depois das sondas ao vivo,
`bytesDasPartes`, o `OCTET_LENGTH` das partes calculado pelo banco);
`PDF_PAPEL_MAX_MB` e `PDF_MONTAGEM_MAX_MB`
contra o previsto (o mesmo gravado mais `imagensCertasNoPapel`, o tamanho do
`data:` pelo `lstat`, ASCII) e a medida, e o papel montado pelo
`Buffer.byteLength`; `PDF_HTML_MAX_MB` contra `OCTET_LENGTH` (o portão do
pdf2-03) e contra `bytesForaDasImagens`/`bytesFora` (agora bytes);
`PDF_ENTREGA_MAX_MB` e `PDF_TAMANHO_MAX_MB` contra o `Buffer` do PDF; a vaga
das gravações, pelo `Content-Length` e pelo `Buffer.byteLength` dos campos.
Fica de propósito em outra unidade só o `PAPEL_CACHE_MB`: é memória do heap,
não o tamanho do papel (contada como o V8 guarda o texto: 1 byte por
caractere quando todos estão até U+00FF, 2 nos outros — até as sondas ao
vivo, 2 por unidade UTF-16 sempre, o que expulsava do cache o papel
legítimo de 24 MB; abaixo).

**Decisões.**

- **Item 1, um contador só no pacote, o nativo na API**: o pacote conta por
  varredura (sem `Buffer`); a API, onde só o Node roda, usa o
  `Buffer.byteLength` (~4× mais rápido, o mesmo número, também para o
  substituto sem par — o teste de `bytesUtf8` compara os dois). O texto em
  português fica ~3% mais "pesado" para `PDF_HTML_MAX_MB` que em caracteres;
  CJK, 3×. Em páginas, os bytes são a medida mais justa: uma linha de CJK a
  12pt tem ~40 caracteres (120 bytes) e uma de português ~80 (≈80 bytes).
- **Item 2, teto em vez de cache**: um cache da refiltragem deixaria a
  primeira abertura (e cada título novo) parar o laço do mesmo jeito. O
  custo por forma, medido aqui: ~60–90 ms/MB de valores de atributo,
  ~216 ms/MB de texto corrido, ~1,5 µs por nó (≈ 7 bytes de texto; daí o
  peso 8). Com o custo no teto (4 MiB), `montarPapel` levou: atributos
  257 ms, muitos nós 628–640 ms, tabela 618 ms, lista 710 ms, texto sem
  espaços 653 ms, texto corrido 887 ms — todas abaixo de 1 s. Um cabeçalho
  com uma imagem embutida de 15 MB e uma variável em atributo **na mesma
  parte** (custo 15 M) passa a ser recusado: a refiltragem dele parava o laço
  1 740 ms por papel (com a parte já no cache de sanitizados). O conserto no
  layout é tirar a variável do atributo ou usar o logo do layout
  (`{{logo}}`, no texto) em vez da imagem embutida.
- **Item 4, sem o mapa**: guardar o "visível" ao lado da capa sanitizada
  daria o mesmo resultado com mais estado; a prova de que o papel não muda
  é o teste dos cinco casos (vazia, `<p><br></p>`, só script, texto, só
  imagem, com e sem layout de capa).
- **Item 5, a marca é a confirmação**: as contas continuam identificadas pelo
  nome e pelo e-mail (só as do script) e só são apagadas com a marca dita; a
  lista sem marca não apaga nada, nem as contas.

| Arquivo                                                   |               Testes | Item  | No código de `5eb5d40`                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------- | -------------------: | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/documentos/test/medir.test.ts`                  |             +18 (26) | 1,2,3 | 11 falham no item 1 ("só texto: ação 中 😀: expected 19 to be 26"; "expected 846259 to be greater than or equal to 1784932"; "expected 26379343 to be greater than 78000000", e 52000000 com emoji); 2 no item 3 ("expected 278476 … 626387", "expected 278468 … 1196863"); os 4 do custo da refiltragem usam `medidaDoPapel` e o de paridade de `bytesUtf8` com o `Buffer.byteLength` (2 000 textos sorteados, com substitutos sem par) usa `bytesUtf8` — os dois não existiam |
| `apps/api/test/integracao/documentos-medida.test.ts`      |             4 (novo) | 1     | os 4 falham: "3663245 bytes: expected 200 to be 422" (capa de '€'), "expected 200 to be 503" (cabeçalho de '中' sem vaga), "expected 1756695 to be greater than or equal to 2486482" (soma do PDF), "expected 200 to be 422" (`PDF_HTML_MAX_MB` com '中')                                                                                                                                                                                                                       |
| `apps/api/test/integracao/documentos-refiltragem.test.ts` |             3 (novo) | 2     | 2 falham: "29296845 bytes, laço parado 1495 ms: expected 200 to be 422" (tela) e "laço parado 514 ms: expected 513.9 to be less than 400" (PDF montado antes da recusa); o controle (variáveis em atributo num cabeçalho e numa capa comuns abrem, com o valor no atributo) passa nos dois                                                                                                                                                                                      |
| `apps/api/test/unidade/documentos-capa-cache.test.ts`     |             2 (novo) | 4     | 1 falha: "expected 2 to be 1" (a releitura da capa crua depois de 5 001 outras capas); o dos cinco casos do "há capa?" passa nos dois (é a prova de que o papel não muda)                                                                                                                                                                                                                                                                                                       |
| `apps/api/test/integracao/medir-documentos.test.ts`       | +1 e 2 ajustados (7) | 5     | 3 falham: a marca no começo ("expected undefined to be defined"), o código 4 sem `--remover-sobras=<marca>` e `--remover-sobras` sem marca apagando ("Sobras removidas: 1 conta(s) medicao.N e 3 documento(s) …", com o de terceiro e o arquivo dele)                                                                                                                                                                                                                           |

**Sondas ao vivo.** O kit das sondas — o build de produção
(`NODE_ENV=production`, `node --max-old-space-size=512`, os rate limits de
produção, o Chromium do PDF por um wrapper sem sandbox, porque o contêiner
roda como root), os mesmos documentos e layouts criados pela própria API
(multipart, imagens de ruído geradas na hora), clientes lentos de verdade
(20 000 B/s por 120 s) e a API reiniciada antes de cada plano — rodou em três
códigos: **antes**, o de `5eb5d40`; **medida**, com os cinco itens acima; e
**fechamento**, com as correções desta etapa (abaixo). O MariaDB local tem
`max_allowed_packet` de 16 MB (o do VPS, 64 MB), por isso o papel de 24 MB
do C2 usa dois layouts (página e capa). A tabela mostra, por cenário, o caso
mais pesado: status (n× quando repetido), maior resposta em bytes, pico de
RSS da API (MB), maior tempo da rota de saúde (ms; o laço de eventos parado)
e se a API ficou de pé. Nos contornos G (criados depois da medida) o
"antes" é a medida. No fechamento, os planos com PDF e o C isolado foram
refeitos depois do item 8 (a última correção, só no caminho do PDF); o resto
é da rodada inteira anterior, com o mesmo código fora do PDF.

| Cenário                                                     | Antes                                                                             | Fechamento                                                             |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| A1 capa de aspas (papel de 150 MB), 5×                      | 5×422 · 174 · 202 · 44 · sim                                                      | 5×422 · 174 · 175 · 38 · sim                                           |
| A2 mistura legítima (15 MB), 5×                             | 3×200 + 2×503 · 14 850 559 · 267 · 151 · sim                                      | 3×200 + 2×503 · 14 850 559 · 244 · 265 · sim                           |
| A3 título de '€' (papel de 78 MB), 1×, 5× e 9 pessoas       | 200 (9 pessoas: 2×200 + 7×503) · **78 067 045** · 412 · 317 · sim                 | 422 em todos · 174 · 251 · 75 · sim                                    |
| A4 '€' (papel de 35 MB)                                     | 200 · **35 317 792** · 403 · 132 · sim                                            | 422 · 174 · 186 · 7 · sim                                              |
| A5a variável em atributo, ASCII (5 MB), 5×                  | 5×200 · 5 381 792 · 316 · **1 282** · sim                                         | 5×422 · 174 · 188 · 31 · sim                                           |
| A5b variável em atributo, aspas (30 MB), 5× e 9 pessoas     | 200 (9 pessoas: 3×200 + 6×503) · 30 446 792 · 590 · **4 465** · sim               | 422 em todos · 174 · 184 · 93 · sim                                    |
| A6 logo 20× (controle), 5×                                  | 5×200 · 32 737 · 471 · 5 · sim                                                    | 5×200 · 32 737 · 181 · 5 · sim                                         |
| A1–A6 no PDF, 1× e 5×                                       | 422 (5×: 2×422 + 3×503) · 123 · 234 · 240 · sim                                   | 422 (5×: 2×422 + 3×503) · 123 · 182 · 46 · sim                         |
| B1 fundos de 5 MB: papel 5×; PDF 5×                         | 5×200 · 29 316 · 135 · 17; PDF 422 · sim                                          | 5×200 · 29 316 · 134 · 14; PDF 422 · sim                               |
| B2 PDF legítimo (fundos de 1 MB), 1×, 5× e 2 pessoas        | 200 (2 pessoas: 4×200 + 1×503) · 2 176 273 · 286 · 337 · sim                      | 200 (2 pessoas: 4×200 + 1×503) · 2 176 274 · 281 · 461 · sim           |
| C1 cabeçalho de 10 MB: papel e PDF, frio e repetido         | 200 · 10 017 081 · 449 · 922 (repetido: 995; PDF 473) · sim                       | 200 · 10 017 081 · 454 · 972 (repetido: 4; PDF 389) · sim              |
| C1 papel, 40 lentos de 9 pessoas                            | 3 seguraram + 37×503 · 2,35 MB lidos · 580 · 1 165 · sim                          | 3 seguraram + 37×503 · 2,37 MB lidos · 425 · 951 · sim                 |
| C1 PDF, 40 lentos de 2 pessoas                              | 2 seguraram + 38×503 · 2,32 MB lidos · 440 · 1 008 · sim                          | 2 seguraram + 38×503 · 2,33 MB lidos · 418 · 951 · sim                 |
| C2 papel de 24 MB, frio e repetido; PDF                     | 200 · 23 980 380 · 642 · 2 160 (repetido: **2 738**); PDF 422 · sim               | 200 · 23 980 380 · 669 · 1 402 (repetido: 57); PDF 422 · sim           |
| C2 rota só de metadados, 40× e 80×                          | 40×200 (RSS 723); 80×: conexões derrubadas · 99 · 743 · 732 · **não** (sem heap)  | 40×200 e 80×200 · 99 · 144 · 124 · sim                                 |
| C2 papel, 40 rápidos de 1 pessoa                            | 40 conexões derrubadas · — · 735 · 682 · **não** (sem heap)                       | 2×200 + 38×503 · 23 980 380 · 593 · 1 605 · sim                        |
| C2 papel, 40 rápidos de 9 pessoas                           | 4×503 + 36 derrubadas · 112 · 819 · 1 778 · **não** (sem heap)                    | 13×200 + 27×503 · 23 980 380 · 563 · 1 399 · sim                       |
| C2 papel, 40 lentos de 9 pessoas                            | 2 seguraram + 2×503 + 36 derrubadas · 2,33 MB · 863 · 2 523 · **não** (sem heap)  | 2 seguraram + 38×503 · 2,33 MB lidos · 606 · 1 569 · sim               |
| F1 título de '中' (78 MB) e de emoji (66 MB), 3×; PDF       | 200 · **78 067 792** · 413 · 361; PDF 422 · sim                                   | 422 em todos · 174 · 170 · 37 · sim                                    |
| F3 fontes de 64 KB: base; calibrado no teto                 | 200 · 111 205; no teto 200 com **33 562 453** (acima de 32 MiB) · 453 · 263 · sim | 200 · 111 205; no teto 422 · 174 · 174 · 134 · sim                     |
| G1a título com NBSP × `href` (montado 12 MB), 1×, 5×; PDF   | 200 (5×: 3×200 + 2×503) · **12 269 182** · 233 · 784; PDF 422 depois de montar    | 422 em todos, PDF antes de montar · 174 · 145 · 13 · sim               |
| G1b o mesmo nos layouts de 24 MB, frio e repetido           | 422 depois de montar ~36 MB · 174 · 602 · **2 618** (repetido: 326) · sim         | 422 antes de montar · 174 · 592 · 1 242 (repetido: 7) · sim            |
| G1a, 40 lentos de 9 pessoas                                 | 3 seguraram + 37×503 · RSS 262 · sim                                              | 40×422 · 174 · 154 · 82 · sim                                          |
| G2a lista de 150 mil itens (1,5 MB), 9 pessoas; PDF         | 9×200 · 1 529 212 · 301 · **2 804**; PDF 422 depois de montar · sim               | 9×200 · 1 529 212 · 290 · 813; PDF 422 antes de montar · sim           |
| G2b lista de 88 mil itens (0,9 MB), 40× de 1 e de 9 pessoas | 40×200 · 909 212 · 295 · **7 072** (9 pessoas: 5 386) · sim                       | 40×200 · 909 212 · 306 · 257–418 (9 pessoas: 418) · sim                |
| G2c controle do G2b (variável no texto), 40× de 9 pessoas   | 40×200 · 909 202 · 242 · 293 · sim                                                | 40×200 · 909 202 · 241 · 246 · sim                                     |
| G3 fontes gravadas pelo PHP, documento mínimo               | 200 · 1 062 485 · sim                                                             | 200 · 1 062 485 · 147 · 13 · sim                                       |
| G4b capa só `<script>` × sem capa                           | 200 e 200 · 27 689 (HTML igual) · sim                                             | 200 e 200 · 27 689 · 136 · 13 · sim                                    |
| G5a '€' no teto (33,4 MB), 1× e 9 pessoas; G5b acima        | 200 (9 pessoas: 2×200 + 7×503) · 33 441 936 · 207 · 100; G5b 422 · sim            | 200 (9 pessoas: 3×200 + 6×503) · 33 441 936 · 277 · 222; G5b 422 · sim |

Logs da API no fechamento (22 subidas, uma por plano): nível 30, 13 455;
nível 40, 296 (168 "documento grande recusado: lotado", 68 "papel recusado:
refiltragem grande demais", 39 "grande demais", 21 "soma em montagem no
teto"); nível 50 e 60, 0; nenhum "heap out of memory" (no código da medida,
na mesma máquina, 4 — os quatro C2 marcados "não" acima caíram de novo).
Conteúdo: 0 CPF, 0 e-mail e 0 trecho dos títulos de teste ('€', '中', emoji,
aspas, NBSP, "javascript:", "Sonda ").

Não foram refeitos nesta etapa: o **F4** (a capa que saía do mapa de 5 000
entradas; corrigido no item 4 e medido na rodada da medida: 46 ms e 13 890 B
lidos do banco no alvo depois de 5 001 capas — o caminho da capa do
documento não mudou), o **G3** calibrado no teto (fontes de 64 KB gravadas
pelo PHP: a calibração depende de uma medida local intermediária; o G3 base
foi refeito, igual) e a gravação de layout acima do `max_allowed_packet`
pela tela (provada pelo teste de integração com o pacote real do MariaDB
local, abaixo).

**O que as sondas acharam depois da medida, e o que mudou nesta etapa.** As
sondas acharam 12 falhas de carga: 10 no código de `5eb5d40` (duas críticas,
as quedas por falta de memória) e 2 nos contornos da medida; a medida
corrigiu 5, e as outras 7 estão abaixo (a 7 vem da sonda antes, fora da
medida). Cada uma ganhou primeiro um teste, rodado no código da medida (os
cinco itens acima, sem mais nada: falhou pelo motivo da sonda), depois a
correção e o mesmo teste passando, e a prova ao vivo com o kit, antes e
depois (tabela acima). O item 8 é um achado da própria prova. O PHP legado
não mudou.

1. **Crítica — o papel lia os layouts inteiros antes das barreiras de carga.**
   `resolverPapel` (Documentos e Intranet), a cópia pública, o PDF, o resumo
   e a pré-visualização de layout liam as linhas de `intra_layouts` com as
   três partes HTML (MEDIUMTEXT, até 16 MB cada) a cada pedido, antes do teto
   por pessoa, da vaga e da soma em montagem, e calculavam o resumo da chave
   no laço de eventos. Com dois cabeçalhos de 12 MB, 40 pedidos ao papel (de
   uma pessoa ou de nove, rápidos ou lentos) derrubaram o processo por falta
   de memória (RSS de 735 a 903 MB). **Agora** as rotas leem do layout só as
   colunas leves, os tamanhos das partes (`OCTET_LENGTH`) e o
   "!empty(cover_html)" do PHP (`acharLayoutLeve`, `layoutLeveOuPadrao`,
   `bytesDasPartes`); as partes vêm depois da reserva, pelo cache de
   sanitizados, com a chave levando o `SHA2(coluna, 256)` calculado pelo
   banco (`layoutComPartesDoBanco`): com a parte no cache, o texto cru nem
   chega ao processo; sem ela, só aquela parte é lida, uma de cada vez (o
   laço atende os outros pedidos entre uma e outra), junto com o resumo na
   mesma consulta — se a linha mudou entre o resumo e a leitura, o texto é
   sanitizado para o pedido e não fica sob a chave antiga (`LidoSemGuardar`).
   A pré-visualização de layout reserva pelos tamanhos antes de ler o layout
   inteiro; o resumo, o detalhe do documento, o editor da Intranet e a
   restauração de versão leem só as colunas leves. Nas sondas, os quatro
   cenários que caíam ficam de pé, com RSS de 563 a 606 MB.
2. **Crítica — a rota só de metadados caía com 80 pedidos** (RSS 737–743 MB):
   a mesma causa; agora 80 pedidos dão 80×200 com RSS de 144 MB e a rota de
   saúde em 124 ms.
3. **Alta — a medida deixava de ser limite por cima quando a refiltragem
   re-serializa a parte** (um título "javascript:" + 238 U+00A0 numa capa com
   `<a href="{{titulo}}">`: o U+00A0 sai "&nbsp;", 2 bytes viram 6; medida de
   4,2 MB para um papel de 12,3 MB, e de 28,2 MB para um de 36,2 MB, recusado
   só depois de montar). **Agora**, na parte que pode ser refiltrada
   (variável dentro de tag), cada valor conta como sai da re-serialização
   (`bytesReserializados`: +4 bytes por U+00A0, +2 por U+0000, que no valor
   de atributo vira U+FFFD). Os dois casos dão 422 antes de montar (G1a em
   13 ms de laço; G1b sem montar os ~36 MB).
4. **Média — refiltragem abaixo do teto e papel abaixo de `PAPEL_PESADO_KB`:
   40 pedidos paravam o laço de 4 a 9,5 s.** Cada pedido ao mesmo papel
   refazia o parse5 da parte (200–250 ms cada, em fila). **Agora** o custo da
   refiltragem soma ao tamanho na decisão de documento grande (vaga e teto
   por pessoa), e a refiltragem fica guardada pelo resumo do texto já trocado
   (`RefiltragensGuardadas`, LRU de um quarto de `PAPEL_CACHE_MB`; o
   resultado só depende desse texto): 40 pedidos ao mesmo papel fazem uma
   refiltragem, e a rota de saúde fica em 257–418 ms (9 pessoas no G2a:
   813 ms, antes 2,8 s).
5. **Média — papel legítimo de 24 MB em layouts: 2,2–2,7 s de laço parado
   mesmo repetido.** O cache contava 2 bytes por caractere; o cabeçalho de
   10 MB de um papel (20 MB contados) e os dois de 12 MB de outro (48 MB) não
   cabiam juntos nos 64 MB e se expulsavam. **Agora** o cache conta o que o
   V8 ocupa (1 byte por caractere quando todos estão até U+00FF, o caso do
   base64 de uma imagem; 2 nos outros): os três cabem (34 MB), e o papel
   repetido não lê nem sanitiza nada (C2 repetido: 57 ms de laço; C1, 4 ms).
6. **Baixa — PDF recusado só depois de montar** por `PDF_HTML_MAX_MB` (texto
   fora das imagens) e, como a sonda mostrou no G2a, por `PDF_ELEMENTOS_MAX`.
   **Agora** os dois vêm da medida, antes de ler as imagens e de montar: o
   texto fora dos corpos das imagens `data:` (`MedidaDoPapel.foraDasImagens`,
   por baixo do papel montado: sem o texto fixo nem o CSS do layout) e os
   elementos do conteúdo e da capa (as variáveis entram escapadas, sem tag
   nova). G2a no PDF: 422 em 31 ms (antes, 482 ms depois de montar).
7. **Baixa (da sonda antes) — layout maior que o `max_allowed_packet` do
   banco: 500 "interno"** (conexão derrubada no meio do INSERT, rollback
   falho). **Agora** a gravação soma os bytes da linha e compara com o
   `@@max_allowed_packet` da conexão (menos 64 KB para o resto do comando)
   antes de gravar qualquer imagem: 422 com mensagem
   (`MENSAGENS_LAYOUTS.layoutGrandeParaOBanco`). No MariaDB local (16 MB),
   cabeçalho e rodapé de 9 MB; no VPS (64 MB), as três colunas cheias cabem
   e o caso não aparece.
8. **Achado da própria prova — o item 6 passava mais uma vez, caractere a
   caractere, pelos corpos das imagens.** No C1 (cabeçalho com uma imagem de
   10 MB) o PDF parava o laço 689 ms frio e 347 ms repetido (antes 473 e 110).
   **Agora** o fim do corpo de cada imagem `data:` sai de uma busca só da
   expressão regular (`trechosDeImagem`, que também serve a
   `conferirImagens`): ~22 ms por 10 MB contra ~120 ms; o C1 voltou a 389 ms
   frio e 81 ms repetido.

**Decisões.**

- **Itens 1 e 2, o resumo vem do banco**: o `SHA2` roda no MariaDB, perto do
  texto, e a chave do cache passa a ser id + geração + `updated_at` + campo +
  resumo. Assim a 2ª abertura não traz 24 MB pela rede para descobrir que já
  tinha tudo, e a gravação do PHP no mesmo segundo com o mesmo tamanho
  (item 26 do piloto) continua trocando a chave. A leitura traz texto e
  resumo na mesma consulta, para o texto nunca ficar sob o resumo de outra
  versão.
- **Item 4, teto e cache juntos**: a decisão da medida ("teto em vez de
  cache") continua — o teto barra o caso caro na primeira abertura; o que
  as sondas mostraram foi o caso barato repetido, que só o cache resolve. O
  guardado é o resultado da refiltragem, chaveado pelo texto já trocado (o
  título entra nele): título novo é refiltragem nova, e a reserva conta o
  custo dela de qualquer jeito.
- **Item 5, a conta do V8 e não a do pior caso**: a busca de um caractere
  acima de U+00FF é nativa (alguns ms em 12 MB) e acerta o que o heap guarda;
  o pior caso fazia o cache esquecer justamente as partes grandes, as que
  mais custam para sanitizar de novo.
- **Item 7, conferir antes em vez de aumentar o pacote**: o pacote é do
  servidor do banco (o do VPS já é 64 MB) e o PHP não confere nada; o app
  novo recusa com uma mensagem que diz o que fazer.

| Arquivo                                                     |               Testes | Item       | No código da medida                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------- | -------------------: | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/documentos/test/medir.test.ts`                    |              +5 (31) | 3, 6       | 4 falham: "expected 1844954 to be greater than or equal to 4630247" (U+00A0), "expected 836123 to be greater than or equal to 1565693" (U+0000) e os 2 do texto fora das imagens (`foraDasImagens` não existia); o controle (caractere de controle comum) passa                                                                                                                                               |
| `apps/api/test/unidade/carga.test.ts`                       | +2 e 1 ajustado (14) | 1, 5       | 2 falham: o dos três cabeçalhos de 10 + 12 + 12 MB em 64 MB ("expected 1 to be +0": um saiu do cache) e o de `LidoSemGuardar` ("is not a constructor"); o do LRU passou a usar '€' (2 bytes por caractere no V8)                                                                                                                                                                                              |
| `apps/api/test/unidade/documentos-capa-cache.test.ts`       |          2 ajustados | 1          | o layout de teste no formato leve (tamanhos e "há modelo de capa?" no lugar do texto); os dois continuam provando o "há capa?" da medida                                                                                                                                                                                                                                                                      |
| `apps/api/test/integracao/documentos-layout-grande.test.ts` |             9 (novo) | 1, 2, 4, 7 | os 9 falham: "5243460 caracteres lidos" (rota de metadados e visualização da Intranet), "3146218" (papel repetido), "expected 200 to be 503" (teto da pessoa cheio, no papel, na pré-visualização e na refiltragem pesada), "Cannot read properties of undefined (reading 'refiltragens')", "expected 200 to be 422" (pacote de 4 MB simulado: o layout era gravado) e "500 … interno" (pacote real de 16 MB) |
| `apps/api/test/integracao/documentos-pdf-texto.test.ts`     |             3 (novo) | 6          | 2 falham: "expected vi.fn() to not be called … called 1 times" (o papel era montado antes da recusa, pelo texto e pelos elementos); o controle passa                                                                                                                                                                                                                                                          |
| `apps/api/test/unidade/imagens-pdf.test.ts`                 |              +2 (13) | 8          | 1 falha: "85.5 ms contra 97.4 ms: expected 85.5 to be less than 48.7" (a busca do fim de um corpo de 10 MB comparada com o laço caractere a caractere, no mesmo teste); o de equivalência (2 000 textos sorteados) passa nos dois                                                                                                                                                                             |

**O que fica.**

- A sanitização fria de uma parte de 12 MB ainda para o laço ~1–1,5 s, uma
  vez por versão do layout em cada processo (C2 frio 1 402 ms, G1b frio
  1 242 ms); daí em diante o papel repetido fica em dezenas de ms. Tirá-la do
  laço (um worker) é trabalho de outra etapa.
- O pico de RSS no C2 frio chega a 563–669 MB com a pilha do V8 em 512 MB (o
  RSS soma os buffers do papel montado e do socket); a API ficou de pé em
  todos os cenários. A unit do modelo tem `MemoryHigh` de 1 GB e
  `MemoryMax` de 1,5 GB (`WEBAPP_MEMORIA_ALTA` e `WEBAPP_MEMORIA_MAX` do
  `provisionar.sh`), com folga para esse pico; como o mesmo `MemoryMax`
  também cobre o Chromium do PDF, a soma dos dois fica para a medição no
  VPS.
- A refiltragem guardada ajuda o mesmo papel; papéis diferentes com
  refiltragem perto de `REFILTRAGEM_MAX` refazem cada um, limitados pela vaga
  e pela fila (o custo da refiltragem agora conta para a vaga).
- O B2 (PDF legítimo de 2 MB) com duas pessoas parou o laço 461 ms (na
  medida, 654; em `5eb5d40`, 105): duas montagens de PDF lado a lado, num
  caminho que esta etapa só tocou na medida (item 6) e na busca do item 8;
  fica para a medição no VPS.
- O e2e `web-12` (o progresso do envio com a banda limitada pelo CDP)
  falhou numa das duas rodadas completas desta etapa: o envio terminou em
  1,8 s, antes de o teste conferir o foco, como se o limite de banda não
  valesse. A suspeita do service worker não se confirmou: a rota
  `NetworkOnly` do Workbox para `/app/api/` vale só para GET (o `sw.js`
  gerado registra a rota com `"GET"`), então o envio (POST) segue pela rede
  da própria página. Medido com a página controlada pelo service worker, o
  envio de ~520 KB a 100 KB/s levou 5,4 s em 6 de 6 vezes. O web-12 passou
  13 vezes sozinho, 3 vezes com o arquivo `documentos-correcoes2` inteiro
  (33 de 33) e em mais uma rodada completa (136 de 136). A causa segue em
  aberto; a etapa não mexeu nas telas nem no envio.
- A medição no VPS (§15.5, §16.7) continua pendente; o F4 e o G3 calibrado
  não foram refeitos (acima).

## Nota posterior: PD16 corrigido no app (23/12/2026)

Na revisão 1 da parte 2 (seg1-04, `porte-documentos-parte2.md` §17), o CSV da
lista de documentos passou a neutralizar fórmula (apóstrofo antes de `=`,
`+`, `-`, `@`, tabulação e retorno) em Código, Título, Categoria, Setor,
Responsável e Arquivo (`semFormula` em `modulos/documentos/csv.ts`). O PD16
deixa de ser paridade: é uma divergência de segurança, a mesma da XI22 da
parte 2. Nos campos sem esses começos o CSV continua igual ao do PHP byte a
byte (`documentos-fluxos.test.ts`).

## Nota posterior: CSV com barra e aspas (23/12/2026)

Na revisão 2 da parte 2 (seg2-01, `porte-documentos-parte2.md` §18), o CSV
da lista de documentos e o do indicador passaram a dobrar as aspas sempre, como
manda a RFC 4180 — também depois de uma barra invertida. O `fputcsv` do PHP
(D33, escape `\`) escreve `\"` como está: um leitor RFC 4180 (Excel,
LibreOffice) fecha o campo nessa aspa e o resto da célula vira outro campo,
que pode começar com `=` e escapar da neutralização de fórmula (PDI25 da
parte 2). O D33 continua igual ao PHP byte a byte em tudo o mais — BOM,
separador, quando um campo vai entre aspas, cabeçalho, arquivo vazio —; os
dois só diferem nos campos que têm `\"` (divergência de segurança, a mesma
da XI22). O diferencial (`documentos-regras.test.ts`) compara byte a byte os
arquivos sem `\"` e lê todos os do app com um leitor RFC 4180.
