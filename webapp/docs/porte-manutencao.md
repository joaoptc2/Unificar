# Porte da Manutenção — etapa 7 da migração total (especificação)

Este documento é a especificação da **etapa 7** do plano da migração total
([`migracao-total.md`](migracao-total.md), §3.8, §5): o módulo
**Manutenção** inteiro, em duas partes no mesmo branch.

- **Parte (a), esta especificação:** MAN1 a MAN3 — a base do módulo (o
  adaptador do núcleo, o roteador com as três páginas públicas, o catálogo,
  as notificações do módulo, a busca global, a exportação e a impressão, os
  setores e as categorias na Administração), os **equipamentos** com o código
  de 12 dígitos e as etiquetas, e as **ordens de serviço** com as páginas
  públicas (QR do local, consulta anônima e rastreamento).
- **Parte (b), depois:** MAN4 a MAN7 — preventivas, calibração, calendário e
  a rotina (`cron/run.php`), estoque e técnicos, limpeza e inspeções, painéis,
  indicadores, mapa de calor e relatório ANVISA. A parte (b) **acrescenta**
  requisitos a este documento, a partir do §12 (encaixe), sem reescrever os
  daqui: os números MA continuam (MA201 em diante), as divergências XM e os
  defeitos PDM também.

Etapas desta frente, como nos portes anteriores: **especificar** (este
documento, os contratos Zod em `packages/shared/src/manutencao/`, o schema
Drizzle e as dependências), construir (API, telas), integrar, revisar,
verificar e fechar. Nada é publicado em produção antes do dia da virada (o
deploy prepara, não liga).

Convenções (as mesmas de [`porte-documentos.md`](porte-documentos.md) e
[`porte-nucleo.md`](porte-nucleo.md)):

- **MA**_n_ é um **requisito**: um comportamento observável do PHP atual que
  o porte reproduz, com a origem em `arquivo:linha`. `M/` quer dizer
  `modules/manutencao/`; as linhas são as do PHP em `HEAD` (commit `9ec2aea`,
  22/12/2026).
- **XM**_n_ é uma **divergência deliberada** (§5): segurança, LGPD, defeito do
  PHP corrigido no app ou impossibilidade técnica, cada uma justificada e com
  o teste que a prova.
- **PDM**_n_ é um **defeito do PHP achado neste porte** (§6; os da parte b
  na §18.6), com a reprodução. Pela regra da migração total (plano, §2,
  itens 3 e 4), o defeito é corrigido **só no app novo**. Desde a decisão do
  dono de 24/12/2026 ([`migracao-total.md`](migracao-total.md#2-princípios),
  abertura e §2), o PHP em produção não recebe mais correção, nem a urgente
  de segurança, LGPD ou perda de dado: os defeitos achados (PDM2 a PDM26 da
  parte a e PDM101 a PDM124 da parte b, inclusive o PDM121, de perda de
  dado) ficam registrados aqui e no PHP até a virada. O PDM1 foi corrigido
  no PHP antes dessa decisão, pela correção urgente U7 de 23/12/2026 (XM10).
- **DM**_n_ é uma **decisão tomada por padrão** (§4), registrada como
  "padrão a confirmar pelo dono" e escrita de forma a ser trocada sem refazer
  o resto.
- Textos entre aspas são exatos (acentos, pontuação, travessões). Os textos
  do QR do local **sem acento** ("Solicitacao de limpeza") são assim no PHP e
  são gravados assim no banco: ficam iguais.
- "Gesto": o que a pessoa faz na tela. Os diferenciais comparam o mesmo gesto
  nos dois lados, não só o mesmo dado.

---

## Sumário

1. [Escopo e fontes lidas](#1-escopo-e-fontes-lidas)
2. [Requisitos](#2-requisitos)
3. [Superfície nova](#3-superfície-nova)
4. [Decisões tomadas por padrão (a confirmar pelo dono)](#4-decisões-tomadas-por-padrão-a-confirmar-pelo-dono)
5. [Divergências deliberadas](#5-divergências-deliberadas)
6. [Defeitos do PHP achados](#6-defeitos-do-php-achados)
7. [Testes](#7-testes)
8. [Colunas que o módulo lê e grava](#8-colunas-que-o-módulo-lê-e-grava)
9. [Contratos Zod](#9-contratos-zod)
10. [Schema Drizzle](#10-schema-drizzle)
11. [Dependências](#11-dependências)
12. [Encaixe da parte (b)](#12-encaixe-da-parte-b)
13. [Pendências e riscos](#13-pendências-e-riscos)
14. [Estado no servidor (etapa API, 7a)](#14-estado-no-servidor-etapa-api-7a)
15. [Estado na web (etapa web, 7a)](#15-estado-na-web-etapa-web-7a)
16. [Integração (etapa Integrar, 7a)](#16-integração-etapa-integrar-7a)
17. [Velocidade do porte](#17-velocidade-do-porte)
18. [Parte (b): especificação (MAN4 a MAN7)](#18-parte-b-especificação-man4-a-man7)

---

## 1. Escopo e fontes lidas

### 1.1 O que entra (lido linha a linha)

| Arquivo                                                                                                         |            Linhas | Papel                                                                                        |
| --------------------------------------------------------------------------------------------------------------- | ----------------: | -------------------------------------------------------------------------------------------- |
| `M/module.php`                                                                                                  |               265 | catálogo (19 recursos), 5 presets, menu, painel da Administração, rotas públicas, rotina     |
| `M/index.php`                                                                                                   |                79 | roteador do módulo: páginas válidas, públicas, exportação, padrão                            |
| `M/config.php`                                                                                                  |               590 | adaptador do núcleo: CSRF, aviso, URL, upload, e-mail, auditoria, gestores, paginação, datas |
| `M/lib/asset_code.php`                                                                                          |               213 | código de 12 dígitos (Luhn), geração, garantia, lote, URL do QR                              |
| `M/lib/barcode.php`                                                                                             |               162 | Code 128 (B e C) em SVG e PNG                                                                |
| `M/lib/qrcode.php`                                                                                              |               548 | QR (byte, nível M, versões 1–40, Reed-Solomon, 8 máscaras, penalidade) em SVG e PNG          |
| `M/lib/admin_actions.php`                                                                                       |               170 | setores e categorias (ações do painel da Administração)                                      |
| `M/admin_panel.php`                                                                                             |               235 | painel na Administração central (abas Setores e Categorias de equipamentos)                  |
| `M/export.php`                                                                                                  |               230 | CSV e impressão (OS, calibrações, limpeza)                                                   |
| `M/pages/layout.php`                                                                                            |                37 | aviso do módulo e moldura do núcleo                                                          |
| `M/pages/admin.php`                                                                                             |                31 | rota legada `page=admin` (redireciona e processa POST)                                       |
| `M/pages/search.php`                                                                                            |               171 | busca global                                                                                 |
| `M/pages/notifications.php`                                                                                     |               200 | notificações do módulo (com os avisos gravados no GET)                                       |
| `M/pages/equipment.php`                                                                                         |               588 | lista, cadastro, edição, desativação, busca por código                                       |
| `M/pages/equipment_history.php`                                                                                 |               394 | histórico do equipamento (totais, MTBF, linha do tempo)                                      |
| `M/pages/equipment_label.php`                                                                                   |               347 | etiquetas para impressão                                                                     |
| `M/pages/service_orders.php`                                                                                    |               856 | OS: lista, criação, edição, status, peças, assinatura, link anônimo, exclusão                |
| `M/pages/qr_locations.php`                                                                                      |               187 | locais com QR (cadastro)                                                                     |
| `M/pages/qr_scan.php`                                                                                           |               245 | página pública do QR do local (limpeza ou chamado)                                           |
| `M/pages/anonymous_os.php`                                                                                      |               117 | consulta pública da OS pelo link anônimo                                                     |
| `M/pages/track_os.php`                                                                                          |               185 | rastreamento público da OS                                                                   |
| `M/cron/run.php` (68–106, 289–314)                                                                              |               ~60 | o e-mail por notificação (adaptador) e o passo 5, códigos em lote                            |
| `assets/manutencao/app.js`                                                                                      |               188 | aviso que fecha em 5 s, confirmação `data-confirm`, notificações do sistema operacional      |
| `assets/manutencao/style.css`                                                                                   |               358 | selos por status, criticidade e prioridade                                                   |
| `sql/modules/manutencao.sql`                                                                                    |               411 | as 19 tabelas `man_*` e a unidade padrão                                                     |
| `sql/migrations/007_manutencao.sql`                                                                             |                13 | `asset_code` com chave única                                                                 |
| `tests/caracterizacao/alvos/manutencao.php` e `golden/manutencao.json`                                          | 110 e 1 040 casos | `calcNextDate` (parte b)                                                                     |
| `docs/correcoes-legado.md` (D1, D9, D11, Manutenção) e `docs/roteiro-de-testes/manutencao.md` (MAN-01 a MAN-27) |                 — | correções recentes e os casos dos testadores                                                 |

Lidos também, por serem chamados ou por darem o formato: `index.php`
(despacho de módulo e `is_public`, 66–100), `core/helpers.php`
(`core_url`, `core_module_url`, `core_redirect`), `core/bootstrap.php`
(361–376: o `BASE_URL`), `core/src/AdminPanel.php` (regra das abas),
`core/src/Layout.php` (50–75: o "Configurações do módulo" no fim do menu),
`core/src/Auth.php` (329: o `hospital_id` da sessão) e o que o app novo já
tem: `nucleo/notificacoes.ts`, `nucleo/tradutor.ts`, `nucleo/arquivos/`,
`nucleo/email/fila.ts`, `nucleo/auditoria.ts`, `nucleo/permissoes.ts`
(`usuariosCom`), `nucleo/datas.ts`, `nucleo/tarefas/`,
`nucleo/documentos/paleta.ts` (paleta de impressão), `nucleo/modulos.ts`
(`defineModule`), `contextos/publico.ts` (limite de taxa) e o
`modulos/documentos/` como modelo.

### 1.2 O que fica para a parte (b) (deixar o encaixe)

- **Telas da parte (b):** `dashboard.php` (Painel), `maintenance.php`
  (preventivas e o botão Executar, com a reivindicação atômica e o D1/D9),
  `calibration.php`, `calendar.php`, `stock.php`, `technicians.php`,
  `cleaning.php`, `inspections.php`, `indicators.php`, `heatmap.php`,
  `anvisa_report.php`.
- **A rotina** (`cron/run.php`, passos 1 a 4: OS dos planos vencidos,
  alertas de calibração, estoque baixo, limpeza das notificações lidas, com o
  e-mail por notificação nova). Esta parte entrega o comando
  `manutencao-rotina` só com o passo 5 (códigos em lote, MA45) e o adaptador
  de e-mail (MA19); a parte (b) acrescenta os passos 1 a 4 **antes** dele, na
  ordem do PHP, e o diferencial da rotina inteira.
- **Os goldens:** `golden/manutencao.json` (1 040 casos) e as 86 saídas do D1
  são **todos** do `calcNextDate` — a próxima data do plano —, que esta parte
  não calcula (nenhuma tela da parte (a) avança plano). Valem na parte (b)
  (MAN4), sobre o `somarMeses` que o núcleo já tem (`nucleo/datas.ts`); D3–D5
  (entradas que a produção não manda) só no porte, recusadas.
- **Exportações de calibração e de limpeza** (`M/export.php:81-139` e
  `187-227`): os botões moram nas telas da parte (b) (`calibration.php:261-262`,
  `cleaning.php:531-532`, `anvisa_report.php:100-101`). A forma do CSV e da
  impressão é desta parte (MA92–MA96); os dois tipos entram com as telas.
- **Destinos do tradutor** das páginas da parte (b): até lá, caem na página
  inicial do módulo com `exato: false` (MA101).

### 1.3 O que já existe no núcleo e é usado (não reinventar)

| Serviço do núcleo                                                   | Uso aqui                                                                  |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `notificar()` (`nucleo/notificacoes.ts`)                            | aviso de limpeza pelo QR do local (MA80); link no formato antigo          |
| `remover`, `marcarLida`, `marcarTodas`, `itemParaTela`              | tela de notificações do módulo (MA85–MA88)                                |
| `traduzirEnderecoAntigo` + `enderecosAntigos` do `defineModule`     | mapa do módulo (MA100–MA103)                                              |
| serviço de arquivos, perfil `manutencao` (NC57)                     | foto da OS (MA66, MA81); acrescenta a raiz privada (DM4, XM4)             |
| `enfileirar`/`enfileirarVarios` (`nucleo/email/fila.ts`)            | o e-mail do módulo (MA19), no lugar do `mail()`                           |
| `registrarAuditoria` (`nucleo/auditoria.ts`)                        | todas as auditorias da §2.Q                                               |
| `Permissoes.usuariosCom` (`Perms::usersWith`)                       | gestores do aviso (MA18) e responsáveis atribuíveis da OS (MA61)          |
| `diaValido`, `hojeSaoPaulo`, `agoraSaoPaulo` (`nucleo/datas.ts`)    | datas D9/D11 (MA14), horários de São Paulo                                |
| executor de tarefas, trava `GET_LOCK`, `cron.executor`              | comando `manutencao-rotina` (MA104)                                       |
| `paletaDeImpressao` (`nucleo/documentos/paleta.ts`)                 | cores e fonte das etiquetas (MA54)                                        |
| contexto público (`contextos/publico.ts`), limite por IP no Redis   | páginas públicas (MA78–MA84)                                              |
| contexto autenticado (CSRF por cabeçalho, permissão antes do corpo) | todas as rotas autenticadas; a recusa de CSRF ganha auditoria (MA11, XM2) |

---

## 2. Requisitos

### A. Módulo, acesso, catálogo, menu e roteador

- **MA1** Manifesto (`M/module.php:19-24`): slug `manutencao`, nome
  "Manutenção", ícone `bi-tools`, descrição "Equipamentos (código único,
  etiquetas com código de barras/QR), ordens de serviço, preventivas,
  calibração e limpeza.". O app usa os metadados do catálogo gerado
  (`CATALOGO.manutencao`) e a tabela `modules` (rótulo, ordem, ativo), como
  os outros módulos.
- **MA2** Catálogo de micropermissões (`M/module.php:30-115`): **19
  recursos**, na ordem `dashboard`, `equipment`, `service_orders`, `stock`,
  `maintenance`, `calibration`, `cleaning`, `inspections`, `technicians`,
  `calendar`, `indicators`, `heatmap`, `anvisa`, `qr_locations`,
  `notifications`, `search`, `export`, `sectors`, `categories`, com os
  rótulos e as ações de cada um (por exemplo `equipment.view` = "Visualizar
  (inclui histórico, busca por código e etiquetas)", `stock.create` =
  "Criar/Movimentar", `cleaning.create` e `inspections.create` =
  "Criar/Executar"). **A fonte do catálogo deixa de ser o `module.php`**: ele
  passa a ser um arquivo TypeScript (`packages/shared/src/manutencao/catalogo.ts`,
  §9), conferido contra o `module.php` por teste enquanto o PHP existir
  (plano §6, item 20).
- **MA3** Presets (`M/module.php:121-173`): `admin` "Administrador" (`*`);
  `manager` "Gestor" (tudo menos `sectors.*`); `maintenance` "Manutenção"
  (ver+criar+editar de OS, equipamentos, estoque, preventivas, calibração,
  técnicos e inspeções, mais `categories.view` e as consultas — sem nenhum
  `.delete`); `cleaning` "Limpeza" (`cleaning.*` e consultas);
  `viewer` "Visualizador" (todos os `.view` menos `sectors.view`). As listas
  exatas estão no catálogo TS e no gerado; a ordem das chaves é a do PHP.
- **MA4** Acesso ao módulo (`index.php:84-91`): exige ao menos **uma**
  micropermissão no módulo ("Você não tem acesso a este módulo. Solicite ao
  administrador."); módulo desativado → "Módulo não encontrado ou
  desativado." (404). É a porta comum do núcleo (`exigirModuloAtivo`, o
  `/me`), já portada.
- **MA5** Permissão por página (`M/config.php:76-113`): cada página exige o
  `.view` do seu recurso (mapa `manPagePermission`); página sem mapa → 403
  "Você não tem permissão para esta ação. Solicite ao administrador.". Cada
  escrita exige a ação específica (`core_require('<recurso>.<ação>')` em cada
  bloco POST). No app, cada rota declara a sua `config.perm` (§3.1): nega por
  padrão.
- **MA6** Menu lateral (`M/module.php:180-239`), filtrado pelo `.view` de
  cada item, com as seções e a ordem do PHP: **Principal** — Dashboard
  (`bi-speedometer2`), Equipamentos (`bi-hdd-rack`), Ordens de Serviço
  (`bi-clipboard-check`), Calendário (`bi-calendar3`); **Gestão** — Estoque
  (`bi-box-seam`), Manutenção (`bi-tools`), Calibração (`bi-rulers`),
  Limpeza (`bi-droplet-half`), Inspeções (`bi-clipboard2-pulse`), Técnicos
  (`bi-person-badge`); **Relatórios** — Indicadores (`bi-graph-up`), Mapa de
  Calor (`bi-fire`), ANVISA (`bi-shield-check`); **Sistema** — "Buscar por
  código" (`bi-upc-scan`, chave `equipment-lookup`), QR Codes (`bi-qr-code`),
  Notificações (`bi-bell`). Seção sem item não aparece. No fim, a seção
  **Configuração** com "Configurações do módulo" (`bi-gear`, chave
  `module-settings`) quando a pessoa alcança uma aba do painel (admin global,
  `sectors.view` ou `categories.view`; `core/src/Layout.php:57-72`,
  `core/src/AdminPanel.php`). **Nesta parte**, o menu do app mostra só os
  itens que existem no app (plano §6, item 2): Equipamentos, Ordens de
  Serviço, Buscar por código, QR Codes, Notificações e Configurações do
  módulo; os da parte (b) entram nas mesmas posições quando forem portados,
  e o diferencial do menu compara com o closure do PHP filtrado dessas chaves
  (como Documentos fez com a parte 2).
- **MA7** Roteador (`M/index.php:22-79`): `page` em minúsculas, só
  `[a-z0-9-]`, padrão `dashboard`; `login`/`register` → login do núcleo,
  `logout` → logout; página não pública sem sessão → login; `export` exige
  `export.view`; páginas válidas: `dashboard`, `equipment`,
  `service-orders`, `stock`, `admin`, `maintenance`, `calibration`,
  `cleaning`, `technicians`, `notifications`, `indicators`,
  `anonymous-os`, `qr-scan`, `qr-locations`, `track-os`, `anvisa-report`,
  `heatmap`, `calendar`, `inspections`, `search`; página desconhecida → o
  Painel (com sessão) ou o login. No app, as telas são rotas próprias
  (§3.2); `/manutencao` (a entrada do módulo) leva ao Painel quando ele
  existir (parte b) e, **até lá, ao primeiro item do menu** que a pessoa
  alcança (o padrão do X16 de Documentos); sem item, "sem permissão".
- **MA8** Páginas públicas (`M/module.php:255-259`, `M/index.php:19,33`):
  `anonymous-os`, `qr-scan`, `track-os`, sem login. No app, no contexto
  **público** (`rotasPublicas`, prefixo `/api/publico/manutencao`), nunca no
  contexto sem rastro (não é o canal de denúncias).
- **MA9** Unidade (`M/config.php:123-126`, `core/src/Auth.php:329`): toda
  consulta e gravação das telas autenticadas filtra por `hospital_id` = a
  unidade da sessão (`settings.default_hospital_id`, padrão 1; no app,
  `sessao.hospitalId`). As páginas públicas usam a unidade do local (QR) ou
  da OS (token).
- **MA10** Nome da organização (`M/config.php:133-144`): o
  `hospital_name` da sessão; vazio → o nome da marca (`Branding::name`);
  vazio → `app.name` do config; senão "Manutenção Hospitalar" (`APP_NAME`,
  `M/config.php:20`). No app: `nomeDaMarca` do núcleo com a mesma reserva.
  O `APP_NAME` das páginas públicas é sempre "Manutenção Hospitalar" (o núcleo
  não define a constante; `M/config.php:20`).

### B. Adaptador do núcleo: CSRF, avisos, auditoria, gestores, paginação, datas e número da OS

- **MA11** POST sem token válido nas telas do módulo (`M/config.php:195-225`):
  recusado, com o aviso "Sessão expirada ou token de segurança inválido: o
  formulário não foi enviado. Recarregue a página e tente novamente.",
  **auditoria** `csrf_rejected` (entidade `request`, sem id, detalhes = o
  `REQUEST_URI`, módulo `manutencao`) e volta à mesma tela (303). No painel da
  Administração e na rota legada `page=admin` (`M/admin_panel.php:33-41`,
  `M/pages/admin.php:26-31`), o texto é outro — "Sessão expirada ou token
  inválido. Tente novamente." — e **não** audita. No app, o CSRF é o do
  contexto autenticado (cabeçalho `X-CSRF-TOKEN`, 403 com
  `MENSAGENS_ACESSO.csrf`); as rotas do módulo **fora** da configuração
  declaram `config.auditarRecusaDeCsrf` e a recusa grava a mesma auditoria,
  com o caminho e a query da rota pedida no lugar do `REQUEST_URI` (XM2).
- **MA12** Aviso do módulo (`M/config.php:236-246`, `M/pages/layout.php:20-29`,
  `assets/manutencao/app.js:10-16`): um aviso por vez, tipos `success`,
  `error`, `warning`, `info` (`danger` vale `error`), com botão "Fechar"; some
  sozinho em 5 s. No app, o aviso volta na resposta da ação (`mensagem` e
  `tipo`, como em Documentos) e a tela o mostra igual.
- **MA13** Confirmações (`assets/manutencao/app.js:69-85`): botões e
  formulários com `data-confirm` pedem confirmação com o texto exato do PHP
  (listados em cada requisito); cancelar não envia.
- **MA14** Datas digitadas (`M/config.php:288-297`; D9 e D11): só
  `AAAA-MM-DD` de calendário real (`checkdate`), ano de 1900 a 2100, sem
  quebra de linha no fim (`\z`); os campos `type="date"` levam `min`
  "1900-01-01" e `max` "2100-12-31". Valem para a data de aquisição e de
  instalação do equipamento e a data prevista da OS (nesta parte). No app:
  `diaValido` do núcleo mais a faixa; o contrato Zod recusa antes do banco.
- **MA15** Exibição de data (`M/config.php:299-307`): vazia → "-"; aceita
  `Y-m-d H:i:s` ou `Y-m-d` e formata (`d/m/Y` por padrão, `d/m/Y H:i` onde
  indicado); texto em outro formato sai como está.
- **MA16** Número da OS (`M/config.php:271-277`): `OS-AAAAMMDD-XXXX`, com a
  data do dia no fuso do PHP (São Paulo) e 4 caracteres hexadecimais
  maiúsculos aleatórios (`random_bytes(3)` → 6 hex → os 4 primeiros). A
  coluna tem chave única (`uk_man_os_number`); o PHP não repete o sorteio se
  colidir (o `INSERT` falha e a tela mostra o erro genérico). No app: o mesmo
  formato e, na colisão (1062 em `uk_man_os_number`), um novo sorteio, até 5
  vezes (XM9).
- **MA17** Histórico da OS (`M/config.php:115-121`): `man_os_history` com
  `os_id`, `user_id` (da sessão ou nulo), `user_name` (o nome da sessão ou
  "Sistema"), `action`, `details` (vazio → nulo); falha ao gravar é engolida.
  No app, a linha do histórico entra **na mesma transação** da ação que a
  gera (XM3).
- **MA18** Gestores do aviso (`M/config.php:452-481`): os usuários com a
  micropermissão do assunto (`Perms::usersWith`: ativos, admins globais
  inclusos, negações individuais respeitadas), `active = 1`, ordenados por
  nome; cada um recebe uma notificação do núcleo (módulo `manutencao`); a
  falha de um não impede os outros. No app: `permissoes.usuariosCom` +
  `notificar` (um `INSERT` de várias linhas numa transação; todos ou nenhum).
- **MA19** E-mail do módulo (`M/config.php:381-422`, `M/cron/run.php:95-100`):
  o PHP envia pelo `mail()` nativo, um e-mail por destinatário, assunto
  `[Manutenção] <título>`, corpo HTML `<h3 style="margin:0 0 8px;color:#0f172a">`
  título `</h3><p style="color:#334155;line-height:1.5">` mensagem (com
  `nl2br`) `</p><p style="color:#94a3b8;font-size:12px;margin-top:16px">Enviado
automaticamente pelo cron do módulo Manutenção.</p>`; destinatário vazio ou
  inválido → nada. Nesta parte **nenhuma tela envia e-mail**: só a rotina da
  parte (b). O app troca o `mail()` pela **fila do núcleo** (`enfileirar`,
  módulo `manutencao`, `ref_type` = o tipo da notificação, `ref_id` = o id da
  notificação criada), com o mesmo assunto e o mesmo corpo; a casca visual é
  aplicada no envio (NC27). Um e-mail por usuário por alerta, como o PHP
  pretende (DM2).
- **MA20** Paginação (`M/config.php:487-514`, `560-590`): 20 por página;
  página pela query `pg` (menor que 1 vira 1; **acima da última não é
  corrigida**: a lista vem vazia); o total conta a consulta inteira; os
  links mostram a primeira, a última e ±2 em volta da atual, com "…" nos
  saltos; uma página só → sem links. No app: `pagina` na query, mesmas regras,
  com desempate da ordem pelo id (XM12).
- **MA21** URLs internas (`M/config.php:248-269`): `url(page, params)` =
  `<BASE_URL>/index.php?m=manutencao&page=<page>&<params>` (absoluta na web,
  relativa à raiz no cron). O app não monta URL do PHP para navegar; monta
  **só** os endereços que saem do sistema (QR, links copiáveis, links
  gravados), no formato antigo (DM7).

### C. Setores e categorias (Administração central)

- **MA22** Painel (`M/module.php:244-252`, `M/admin_panel.php:18-28`):
  "Manutenção" (`bi-tools`) na Administração, abas **Setores**
  (`bi-diagram-3`, `sectors.view`) e **Categorias de equipamentos**
  (`bi-tags`, `categories.view`); admin global vê as duas; aba desconhecida
  → Setores; a aba sem permissão → 403 (MA5). Rota legada `page=admin`
  (`M/pages/admin.php:19-24`): GET redireciona para o painel; `tab`, `action`
  ou o POST com "categor" no valor → Categorias, senão Setores.
- **MA23** Lista de setores (`M/lib/admin_actions.php:11-25`,
  `M/admin_panel.php:72-131`): os da unidade, por nome, com a contagem de
  equipamentos ligados (`LEFT JOIN` agregado); colunas Nome, Descrição (ou
  "—"), Status ("Ativo"/"Inativo"), Equipamentos e Ações; título "Setores
  (N)"; vazia: "Nenhum setor cadastrado.". Excluir fica desabilitado quando
  há equipamento ("Em uso por N equipamento(s)"); habilitado, confirma
  "Excluir o setor '<nome>'?".
- **MA24** Criar setor (`M/lib/admin_actions.php:64-76`): `sectors.create`;
  nome aparado obrigatório ("Informe o nome do setor."), descrição opcional
  (vazia → nulo); `INSERT` com a unidade; auditoria `create`/`man_sectors`/id;
  "Setor adicionado!". Formulário "Adicionar setor": "Nome do setor"
  (placeholder "Ex: UTI, Centro Cirúrgico...", `maxlength` 150), "Descrição"
  ("Descrição (opcional)"), botão "Adicionar".
- **MA25** Editar setor (`M/lib/admin_actions.php:77-95`): `sectors.edit`;
  nome obrigatório; status `inactive` só se pedido, senão `active`; `UPDATE`
  na unidade; setor inexistente na unidade → "Setor não encontrado."; senão
  auditoria `update` e "Setor atualizado!". Edição na própria linha (salvar
  ✓, cancelar ✕).
- **MA26** Excluir setor (`M/lib/admin_actions.php:97-115`): `sectors.delete`;
  com equipamento da unidade ligado → "Este setor possui N equipamento(s)
  vinculado(s). Transfira-os para outro setor ou marque o setor como
  inativo."; senão `DELETE` na unidade; apagou → auditoria `delete` e "Setor
  removido."; não achou → "Setor não encontrado.". As chaves estrangeiras
  `SET NULL` (`qr_locations`, `cleaning_*`) soltam o setor das outras tabelas.
- **MA27** Categorias (`M/lib/admin_actions.php:28-40,118-167`,
  `M/admin_panel.php:137-215`): o mesmo das três anteriores, com
  `categories.*`, `man_equipment_categories`, os textos "Informe o nome da
  categoria.", "Categoria adicionada.", "Categoria atualizada.",
  "Categoria não encontrada.", "Esta categoria está em uso por N
  equipamento(s) e não pode ser excluída.", "Categoria removida.", sem
  status; formulário "Adicionar categoria" ("Nome da categoria", placeholder
  "Ex: Monitores, Ventiladores, Bombas de infusão...", `maxlength` 150);
  a contagem maior que zero é um link para a lista de equipamentos filtrada
  pela categoria; confirmação "Excluir a categoria '<nome>'?"; vazia:
  "Nenhuma categoria cadastrada.".
- **MA28** Ação desconhecida no POST do painel (`M/lib/admin_actions.php:169`):
  nada acontece e volta à aba atual.

### D. Equipamentos: lista, filtros, cadastro, edição e desativação

- **MA29** Ações da tela (`M/pages/equipment.php:20-28`): `action` em
  minúsculas só `[a-z_]`, padrão `list`; `categories` (legado) → aba de
  Categorias da Administração; `detail` e `view` → `history`.
- **MA30** Lista (`M/pages/equipment.php:315-461`): `equipment.view`; título
  "Equipamentos"; botões "Buscar por código", "Categorias" (com
  `categories.view`), "Etiquetas dos selecionados" (com o contador; desabilitado
  sem seleção, título "Selecione equipamentos na lista" ou "Abrir etiquetas de
  N equipamento(s)") e "Novo Equipamento" (com `equipment.create`). Colunas:
  seleção (com "Selecionar todos", que fica indeterminado em seleção
  parcial), Identificação (o código formatado, link para o histórico), Nome
  (com "<fabricante> · <modelo>" menor quando há modelo), Cód. patrimonial
  (ou "—"), Setor, Categoria, Criticidade e Status (selos com os rótulos),
  Ações (Histórico, Etiqueta em nova aba, Editar com `equipment.edit`,
  Desativar com `equipment.delete` quando o status não é `inactive`). Vazia:
  "Nenhum equipamento encontrado.". Ordem `created_at DESC`, 20 por página
  (MA20), os links de página mantendo os filtros não vazios.
- **MA31** Filtros (`M/pages/equipment.php:325-347,371-411`): "Buscar"
  (placeholder "Nome, código, identificação ou série...") procura `LIKE
%texto%` em nome, código patrimonial e número de série, e no código de
  identificação com **os dígitos** do texto (ou o texto, se não houver
  dígito); Setor ("Todos" e os setores da unidade), Categoria ("Todas"),
  Status ("Todos" + Ativo, Em Manutenção, Inativo, Quebrado), Criticidade
  ("Todas" + Baixa, Média, Alta, Crítica); botões buscar e limpar. Os valores
  de status e criticidade vão como vieram (valor desconhecido → nenhuma
  linha). Ver XM13 (curingas `%`/`_` literais) e PDM16 (dígitos de um texto
  qualquer entram na busca do código).
- **MA32** Equipamentos sem código (`M/pages/equipment.php:316-323,364-369`):
  o PHP, ao **abrir** a lista, atribui código a até 200 equipamentos e avisa
  "Ainda faltam **N** equipamento(s) sem código de identificação. Eles
  recebem o código em lotes a cada abertura desta tela e pela rotina
  automática do módulo.". No app, o GET **não grava** (XM1): a lista mostra
  quantos faltam, com o texto "Ainda faltam **N** equipamento(s) sem código
  de identificação. Eles recebem o código pela rotina automática do módulo."
  e um botão "Gerar códigos agora" (MA44) para quem tem `equipment.edit`.
- **MA33** Rótulos (`M/pages/equipment.php:172-176`): criticidade `low`
  Baixa, `medium` Média, `high` Alta, `critical` Crítica; status `active`
  Ativo, `maintenance` Em Manutenção, `inactive` Inativo, `broken`
  Quebrado; tipo de OS `preventive` Preventiva, `corrective` Corretiva,
  `predictive` Preditiva, `calibration` Calibração, `inspection` Inspeção;
  prioridade igual à criticidade; status da OS `open` Aberta,
  `in_progress` Em Andamento, `waiting_part` "Ag. Peça", `completed`
  Concluída, `cancelled` Cancelada (a lista de OS usa "Aguardando Peça",
  MA59). Valor fora da lista aparece cru.
- **MA34** Novo equipamento (`M/pages/equipment.php:488-550`): modal "Novo
  Equipamento", campos Nome (obrigatório), Código de identificação
  (placeholder "Automático", `maxlength` 15, só dígitos e espaço, ajuda "12
  dígitos; em branco = gerado."), Cód. patrimonial (`maxlength` 50),
  Fabricante, Modelo, Nº Série, Data Aquisição (MA14), Setor e Categoria
  ("Selecione..." + os da unidade, todos os status), Criticidade (padrão
  Média), Status (padrão o primeiro, Ativo), Instalação (MA14), Vida útil
  (anos, `min` 0), Descrição; botões Cancelar e Adicionar.
- **MA35** Gravar novo (`M/pages/equipment.php:36-88`): `equipment.create`;
  campos aparados; vazios — e o texto "0", que o `?: null` do PHP também
  trata como falso — → nulo; setor, categoria e vida útil `(int)`, 0 →
  nulo; criticidade fora da lista → `medium`; status fora da lista →
  `active`. Validação, na ordem, primeira que falhar: nome vazio "Nome do
  equipamento é obrigatório."; código informado e inválido "Código de
  identificação inválido: informe 12 dígitos com dígito verificador correto
  (ou deixe em branco para gerar automaticamente)."; código em uso por outro
  equipamento (de qualquer unidade) "O código de identificação <formatado> já
  está em uso por outro equipamento."; data inválida "Data de aquisição ou
  de instalação inválida. Confira o dia e o ano (4 dígitos, de 1900 a
  2100).". Erro volta à lista. Grava com `qr_token` = 32 hex aleatórios e o
  código informado (exato) ou um gerado (MA41) com nova tentativa se a chave
  única recusar; auditoria `create`/`equipment`/id com detalhes
  `asset_code=<código>`; aviso "Equipamento adicionado! Código de
  identificação: <formatado>" e vai para o histórico. Falha do banco → "Não
  foi possível salvar o equipamento. Tente novamente; se persistir, avise o
  suporte." (o detalhe só no log, sem dado).
- **MA36** Editar (`M/pages/equipment.php:243-309`): exige
  `equipment.edit` também para **ver** o formulário; equipamento de outra
  unidade ou inexistente → "Equipamento não encontrado." e volta à lista.
  Título "Editar Equipamento", botões Histórico e Voltar; os campos de MA34
  com os valores atuais (o código formatado, placeholder "Gerado
  automaticamente", ajuda "Impresso no código de barras/QR da etiqueta. Só
  altere se for necessário reaproveitar uma etiqueta já impressa."); botão
  "Salvar".
- **MA37** Gravar edição (`M/pages/equipment.php:90-104`): as validações de
  MA35 (o "em uso" ignora o próprio id); equipamento inexistente na unidade
  → "Equipamento não encontrado."; código informado substitui; em branco
  mantém o atual ou, se não houver, gera um (no PHP, sem nova tentativa:
  colisão da chave única → erro genérico; no app, repete na colisão como a
  criação, até 5 vezes — XM32); `UPDATE` de todos os campos na unidade;
  auditoria `update`
  com `asset_code=<código>` só quando o código mudou (senão sem detalhes);
  "Equipamento atualizado!" e vai para o histórico. Erro de validação volta
  ao formulário de edição.
- **MA38** Desativar (`M/pages/equipment.php:112-126,552-582`): botão
  "Desativar" (`equipment.delete`) só para quem não está `inactive`; modal
  "Desativar Equipamento", "Deseja desativar o equipamento **<nome>**?",
  "Motivo da desativação" (obrigatório no navegador, placeholder "Informe o
  motivo da desativação..."), botões Cancelar e Desativar. Grava `status =
'inactive'`, `deactivation_date = NOW()` e o motivo (vazio → nulo);
  auditoria `deactivate`/`equipment`/id; "Equipamento desativado.". Falha →
  "Não foi possível desativar o equipamento. Tente novamente.". O código, as
  OS e o histórico ficam; reativar pela edição (status) não apaga a data nem
  o motivo. Ver PDM14 (id inexistente responde sucesso) e XM21.

### E. Código de identificação (12 dígitos, Luhn) e atribuição em lote

- **MA39** Normalização e formato (`M/lib/asset_code.php:16-19,52-59`): só os
  dígitos (aceita espaços, traços, pontos); exibido em blocos de 4
  separados por espaço ("1234 5678 9012"); vazio → "".
- **MA40** Dígito verificador (`M/lib/asset_code.php:22-49`): Luhn sobre os
  11 primeiros (o dígito à esquerda do DV é dobrado; dobro acima de 9 menos
  9; `(10 − soma mod 10) mod 10`); válido = 12 dígitos depois da
  normalização e DV conferindo.
- **MA41** Geração (`M/lib/asset_code.php:74-87`): primeiro dígito de 1 a 9,
  mais 10 dígitos aleatórios, mais o DV; repete se já existir (até 50
  tentativas; depois, erro "Não foi possível gerar um código de
  identificação único."). No app, gerador criptográfico (`crypto.randomInt`).
- **MA42** Garantir o código de um equipamento (`M/lib/asset_code.php:93-127`):
  devolve o atual se for válido; senão grava um novo com
  `WHERE id = ? AND (asset_code IS NULL OR asset_code = '')`, repetindo na
  colisão da chave única (até 5); se outra requisição preencheu antes,
  devolve o gravado; um código **inválido não vazio** já gravado não é
  trocado (o `UPDATE` não pega) e a função acaba devolvendo esse valor.
- **MA43** URL do QR da etiqueta (`M/lib/asset_code.php:210-213`):
  `<BASE_URL>/index.php?m=manutencao&page=equipment&action=lookup&code=<dígitos>`,
  absoluta. É o que está **impresso nas etiquetas já coladas**. O app imprime
  exatamente esse formato, com a raiz do PHP (a origem do `APP_URL` mais o
  caminho do `LEGACY_URL`, a mesma conta de `fontesDeImagem`), e o tradutor o
  atende para sempre (DM7, MA101).
- **MA44** Atribuição em lote na tela (`M/lib/asset_code.php:147-164`): até
  `MAN_ASSET_CODE_BATCH` = **200** por chamada, em ordem de id, uma falha não
  para as outras (só o log). No app: `POST /equipamentos/codigos`
  (`equipment.edit`), o mesmo teto de 200, devolvendo quantos foram
  atribuídos e quantos faltam; sem auditoria (o PHP não audita).
- **MA45** Atribuição em lote na rotina (`M/cron/run.php:289-308`): teto de
  **5 000** por execução; só roda se faltar algum; saída "Códigos de
  identificação atribuídos: N." com " Restam M para a próxima execução."
  quando sobra. No app: passo 5 do comando `manutencao-rotina` (§3.4), mesma
  ordem e teto, registro de execução só com contagens; de hora em hora. A
  auditoria `cron_run` (`M/cron/run.php:311`) é da rotina inteira e entra na
  parte (b), com os quatro passos.
- **MA46** Gravação com código novo e corrida (`M/lib/asset_code.php:177-201`):
  na criação automática, a chave única é a única garantia atômica: violação
  de unicidade **do `asset_code`** (1062 com o nome da chave na mensagem)
  repete com outro código, até 5 vezes; outra violação sobe.

### F. Busca por código (leitor USB ou QR)

- **MA47** Tela e busca (`M/pages/equipment.php:132-159,184-231`):
  `equipment.view`; título "Buscar equipamento por código" (aba "Buscar por
  código"), botão "Lista de equipamentos", campo "Código de identificação
  (12 dígitos)" (placeholder "0000 0000 0000", numérico, sem
  autocompletar, com foco e seleção ao abrir), botão "Buscar", ajuda "Aponte
  o leitor de código de barras ou QR para a etiqueta (o leitor digita o
  código e confirma automaticamente), ou digite os 12 dígitos com ou sem
  espaços. Também aceita o código patrimonial ou o número de série exatos.",
  rodapé "Pelo celular, basta escanear o QR code da etiqueta — a página de
  histórico abre diretamente."; ao digitar, até 12 dígitos são formatados em
  blocos de 4. Busca (GET `code`, aparado): com 12 dígitos, procura o
  `asset_code` na unidade; não achou e o DV não confere → aviso "Código
  <formatado> inválido (dígito verificador não confere). Verifique a
  leitura."; depois, sem achar, procura o código patrimonial **ou** o número
  de série **exatos** (o texto como veio), o de menor id; achou → vai direto
  ao histórico; senão, "Nenhum equipamento encontrado para \"<texto>\"."
  (quando não houve o aviso do DV). Código vazio → só a tela.

### G. Histórico do equipamento

- **MA48** Carga (`M/pages/equipment_history.php:13-24`): `equipment.view`;
  o equipamento da unidade com o setor e a categoria; inexistente →
  "Equipamento não encontrado." e volta à lista. Sem código, o PHP **grava**
  um na hora (GET com efeito); no app, não (XM1): mostra "Código de
  identificação não gerado." e o botão "Gerar código" (`POST
/equipamentos/:id/codigo`, `equipment.view`, como o efeito do PHP, DM6).
  Título da aba = o nome do equipamento.
- **MA49** Cabeçalho e dados (`M/pages/equipment_history.php:175-217`): nome
  e selo do status; botões "Etiqueta" (nova aba), "Editar"
  (`equipment.edit`), "Nova OS" (`service_orders.create`, leva à lista de
  OS com o modal aberto e o equipamento escolhido, MA61) e "Voltar". Cartão
  "Dados do equipamento": Código de identificação (formatado), Código
  patrimonial, Nº Série, Fabricante, Modelo, Categoria, Setor (ou "—"),
  Unidade (MA10), Criticidade (selo), Aquisição e Instalação (MA15), Vida
  útil (anos), e, se desativado, "Desativado em" (`d/m/Y H:i`) e "Motivo da
  desativação"; a descrição com quebras de linha.
- **MA50** Cartão "Identificação" (`M/pages/equipment_history.php:169-171,221-236`):
  o QR da URL de MA43 em SVG de 160 px (MA58), o Code 128 do código sem
  texto, com 40 de altura, em até 240 px de largura (MA57), o código
  formatado, "Escaneie o QR ou leia o código de barras para abrir esta
  página." e "Imprimir etiqueta" (nova aba).
- **MA51** Totais (`M/pages/equipment_history.php:76-105,239-269`), sobre as
  OS do equipamento na unidade e as peças delas:
  - custo da OS = `max(Σ(custo unitário × qtd das peças) + horas ×
custo/hora, cost)`; "Custo acumulado" = Σ custo das OS + Σ custo das
    calibrações; subtítulo "OS: R$ x · Peças: R$ y · Calibração: R$ z" (peças
    é informativo: já está dentro do custo das OS);
  - falha = OS **corretiva** não cancelada; aberta = `open`, `in_progress`
    ou `waiting_part`; concluída = `completed`;
  - tempo parado = Σ (`downtime_end` ou, se a OS está aberta, agora, ou, se
    não, o próprio início) − `downtime_start`, só quando o fim é maior;
  - período de operação = da instalação, ou da aquisição, ou do cadastro, até
    a desativação (ou agora); MTBF = (período − parado) / 86 400 / falhas,
    em dias, só com falha; disponibilidade = `max(0, 100 − parado × 100 /
período)`, só com período positivo;
  - "Tempo parado": `0 h` (zero ou menos), "D d H h" (com dias) ou "H h MM
    min"; "Disponibilidade: x,x%" ou "—"; "MTBF (simples)": "x,x dias" ou
    "—", com "N falha(s) corretiva(s) desde dd/mm/aaaa" (o início do
    período); "Ordens de serviço": o total, com "N aberta(s) · N concluída(s)
    · N calibração(ões)";
  - valores em reais com `number_format(…, 2, ',', '.')`; as contas de data
    usam o relógio e o fuso de São Paulo (as datas do banco são texto em
    -03:00; `strtotime` lê a data sem hora como meia-noite local).
- **MA52** Linha do tempo (`M/pages/equipment_history.php:118-167,272-318`):
  eventos, cada um com ícone, cor, título, detalhe e data/hora (`d/m/Y H:i`),
  em ordem **decrescente do texto da data** (estável: empate mantém a ordem
  de inserção):
  - "Equipamento cadastrado" — "Código de identificação <formatado>";
    "Equipamento desativado" — o motivo;
  - por OS: "OS <número> — <tipo>: <título>", com o selo do status e link
    para a OS (com `service_orders.view`); detalhe "Status: <rótulo> ·
    Prioridade: <rótulo> · Técnico: <nome ou —>" + " · Custo: R$ x" (se > 0)
    - " · Concluída em dd/mm/aaaa hh:mm" (se concluída); cor: corretiva
      `danger`, preventiva `primary`, outras `info`;
  - por peça da OS: "Peça utilizada na OS <número>: <peça>" + " (<código>)",
    detalhe "<qtd> un × R$ <unit> = R$ <total>";
  - por mudança de status (`man_os_history.action = 'Status alterado'`):
    "OS <número>: Status alterado", detalhe = os detalhes + " · por <nome>";
  - por calibração: "Calibração — <resultado>" (Conforme, Não conforme, Com
    ressalvas), detalhe "Órgão: <órgão ou —>" + " · Resp.: <pessoa>" + " ·
    Próxima: dd/mm/aaaa" + " · Custo: R$ x" (se > 0), na data da calibração
    à meia-noite;
  - por plano: "Plano preventivo criado: <título>", detalhe "Frequência:
    <rótulo> · Próxima: dd/mm/aaaa · Ativo|Inativo"; se executado,
    "Preventiva executada: <título>" — "Plano #<id>";
  - título "Linha do tempo (N)", filtros na tela Tudo, Equipamento, OS,
    Peças, Status, Calibração, Preventiva (só mostram/escondem); vazia:
    "Nenhum evento registrado.".
- **MA53** Tabelas do histórico (`M/pages/equipment_history.php:320-394`):
  "Ordens de Serviço (N)" (OS com link se `service_orders.view`, Título,
  Tipo, Prioridade, Status, Técnico, Criada, Concluída, Custo); vazia:
  "Nenhuma OS registrada para este equipamento."; "Calibrações (N)" (Data,
  Próxima, Resultado em selo, Órgão, Responsável, Custo) e "Planos de
  manutenção preventiva" (Plano, Frequência — Diária, Semanal, Quinzenal,
  Mensal, Trimestral, Semestral, Anual —, Próxima, Última execução
  `d/m/Y H:i`, Status) só quando houver linhas. Ordens: OS por `created_at
DESC`, calibrações por `calibration_date DESC`, planos por `next_date`. As
  calibrações e os planos aparecem a quem tem `equipment.view`, sem exigir
  `calibration.view` nem `maintenance.view` (o rótulo da permissão diz
  "inclui histórico"): paridade.

### H. Etiquetas, Code 128 e QR

- **MA54** Página de etiquetas (`M/pages/equipment_label.php:40-125`):
  `equipment.view`; `ids` (lista separada por vírgula, `(int)` de cada,
  só positivos) ou `id`; no máximo **500**, sem repetidos, na ordem pedida
  (`ORDER BY FIELD`); só os da unidade; sem código, garante um (no app,
  ver MA48: o equipamento sem código fica **de fora** da página com o aviso
  "N equipamento(s) sem código ficaram de fora: gere o código na lista." —
  XM1). Tamanhos `50x30` "50 × 30 mm" (padrão), `70x40` "70 × 40 mm",
  `100x50` "100 × 50 mm", `a4` "A4 — grade 3 × 8" (70 × 37 mm, 3 colunas, 24
  por folha); tamanho desconhecido → `50x30`. Tinta `cor` ou `preto`
  (padrão: `preto` nos térmicos, `cor` na A4); cor de destaque, de texto e
  fraca = `#000000`, `#000000`, `#333333` no preto ou a primária, o texto e
  o "muted" da paleta de impressão (`paletaDeImpressao`); fonte da paleta;
  logo da marca só na tinta `cor`.
- **MA55** Elementos (`M/pages/equipment_label.php:79-98`): `logo`
  Logotipo, `org` Organização, `name` Nome do equipamento, `sector` "Setor e
  código interno", `qr` QR Code, `bar` Código de barras, `code` Código em
  texto; `hide` = lista separada por vírgula (desconhecidos ignorados); se
  **todos** estão ocultos, o código volta. A escolha fica na URL (sobrevive à
  impressão e aos favoritos) e no navegador (`localStorage`
  `manEtiquetaOcultos`): na primeira abertura sem `hide`, a escolha guardada
  é aplicada (recarrega com ela); "Mostrar tudo" apaga a guardada. Marcar ou
  desmarcar recarrega a página com o novo `hide`.
- **MA56** Página (`M/pages/equipment_label.php:127-347`): HTML próprio, sem
  a moldura do portal, título "Etiquetas de equipamento (N)"; barra
  "Tamanho:" (links, o atual destacado), "Mostrar:" (caixas), "Tinta:"
  ("Cores da marca", "Preto puro", "Térmica monocromática: use preto
  puro."), "⎙ Imprimir" (abre a impressão), "Mostrar tudo" e "N etiqueta(s) —
  <organização>"; a barra some na impressão. Sem itens: "Nenhum equipamento
  selecionado para etiqueta.". Cada etiqueta: coluna de texto (logo + org,
  ou só org; o nome em até 2 linhas; "<setor ou 'Setor não definido'> ·
  <código patrimonial>") e o QR quadrado ao lado (classe `qr-only` quando só
  há QR, `no-qr` sem QR); embaixo, o Code 128 (até 24% da altura, mínimo 4
  mm) e o código em texto (Courier, negrito, 4 mm nas etiquetas de 40 mm ou
  mais, 3,2 mm nas menores). O CSS é o do PHP (`M/pages/equipment_label.php:135-203`):
  térmica = uma etiqueta por página com `@page` do tamanho dela; A4 = grade
  3 × 8 com borda tracejada e a faixa de 1 mm na cor de destaque, quebra de
  página a cada 24. Lado do QR no SVG = `round(altura × 4)` px; altura do
  código de barras = `max(20, round(altura × 1,1))`.
- **MA57** Code 128 (`M/lib/barcode.php:40-136`): só dígitos e quantidade
  par → Start C (105) e pares; ímpar → Start B (104), o primeiro dígito em B,
  CODE C (99), o resto em pares; com outros caracteres → Start B, ASCII 32 a
  127 (fora disso, erro); checksum = (start + Σ valor × posição) mod 103;
  Stop (106); padrões das 107 barras da tabela do PHP. SVG: zona de silêncio
  de 10 módulos de cada lado; altura mínima 10; `width`/`height` = o dobro do
  `viewBox`; `<rect>` branco e um `<path>` preto com `M<x> 0h<w>v<h>h-<w>z`
  por barra; com texto: 12 unidades a mais e o `<text>` centralizado
  (monoespaçada, tamanho 9, o código em blocos de 4 quando tem 12 dígitos);
  `role="img"` e `aria-label` = o texto escapado. O gerador do app produz o
  **mesmo texto SVG** (byte a byte) para a mesma entrada (§7.1).
- **MA58** QR (`M/lib/qrcode.php`): modo byte, nível **M**, a menor versão
  1–40 que comporte `4 + (8 ou 16) + 8 × bytes` bits (sem contar o
  terminador); terminador de até 4 bits, completa o byte, preenche com
  `0xEC`/`0x11`; blocos e Reed-Solomon pela tabela M do PHP (GF(256),
  polinômio 0x11D), intercalação da norma; matriz com localizadores,
  separadores, alinhamento (sem os que colidem com os localizadores),
  sincronismo, módulo escuro, formato BCH(15,5) com máscara XOR 0x5412 e
  versão BCH(18,6) a partir da 7; dados em zigue-zague pulando a coluna 6;
  **a máscara escolhida é a de menor penalidade pelas regras 1–4 como o PHP
  as calcula** (`M/lib/qrcode.php:383-457`, com a regra 3 pelos dois
  padrões de 11 módulos em linhas e colunas e a regra 4 pela faixa de 5%),
  empate fica com a primeira; dado vazio → erro. SVG: zona de silêncio de 4
  módulos, lado mínimo 16 px, `<rect>` branco e um `<path>` com um retângulo
  por sequência horizontal de módulos escuros (`M<x> <y>h<n>v1h-<n>z`),
  `role="img"`, `aria-label="QR Code"`. O gerador do app produz a **mesma
  matriz** e o **mesmo texto SVG** (§7.1). PNG (`man_qr_png`,
  `man_barcode_code128_png`) não é usado por nenhuma tela: não é portado.

### I. Ordens de serviço: lista, filtros, criação, edição, status e exclusão

- **MA59** Lista (`M/pages/service_orders.php:638-780`): `service_orders.view`;
  título "Ordens de Serviço"; botões "CSV" e "Imprimir" (nova aba; ver
  MA95, MA97) e "Nova OS" (`service_orders.create`). Colunas OS (número em
  negrito), Título, Tipo, Prioridade (selo), Status — com
  `service_orders.edit`, um seletor que **troca o status ao mudar** (MA63);
  sem, o selo —, Responsável (nome ou "-"), Data (`created_at`, `d/m/Y`),
  Ações (Editar — sempre —, Excluir com `service_orders.delete` e a
  confirmação "Excluir OS <número>?"). Vazia: "Nenhuma OS encontrada.". Ordem
  `created_at DESC`, 20 por página, os links de página com os filtros não
  vazios. Rótulos de status desta lista: Aberta, Em Andamento, **"Aguardando
  Peça"**, Concluída, Cancelada.
- **MA60** Filtros (`M/pages/service_orders.php:639-658,686-712`): "Buscar"
  (placeholder "Número ou título...") com `LIKE %texto%` no número e no
  título; Status ("Todos" + os 5); Tipo ("Todos" + os 5); os valores vão como
  vieram.
- **MA61** Nova OS (`M/pages/service_orders.php:782-850`): modal "Nova Ordem
  de Serviço": Título (obrigatório), Tipo (o **primeiro** da lista,
  Preventiva, vem escolhido), Prioridade (Média), "Equipamento (opcional)"
  ("Nenhum" + os equipamentos **ativos** da unidade, "<cód. patrimonial> -
  <nome>" ou só o nome, por nome), Responsável ("Nenhum" + os usuários ativos
  com `service_orders.edit`, por nome), Data Prevista (MA14), Descrição,
  Observação, Foto (`accept="image/*"`); botões Cancelar e "Criar OS". Com
  `?equipment_id=N` na lista (vindo do histórico), o modal abre sozinho com o
  equipamento escolhido.
- **MA62** Gravar nova (`M/pages/service_orders.php:17-54`):
  `service_orders.create`; título aparado obrigatório ("Título é
  obrigatório."); data prevista inválida → "Data agendada inválida. Confira o
  dia e o ano (4 dígitos, de 1900 a 2100)."; tipo e prioridade **como
  vieram** (o PHP não confere; ver PDM12 e XM9: o app recusa fora do ENUM);
  equipamento e responsável `(int)`, 0 → nulo; foto opcional (MA66); grava
  `status = 'open'`, `created_by` = a pessoa, o número de MA16; auditoria
  `create`/`service_orders`/id; histórico "OS criada" com "Tipo: <valor>,
  Prioridade: <valor>" (os valores crus, `corrective`, `medium`); aviso "OS
  <número> criada com sucesso!"; falha → "Erro ao criar OS. Verifique os
  dados e tente novamente.". Volta à lista. Nenhuma notificação.
- **MA63** Mudar status (`M/pages/service_orders.php:110-158`):
  `service_orders.edit`; status fora dos 5 → nada (volta à lista sem aviso);
  qualquer transição vale (não há regra de quem vem antes); `in_progress`
  grava `started_at = NOW()` (sobrescreve) e, se a OS é **corretiva** e não
  tem `downtime_start`, `downtime_start = NOW()`; `completed` grava
  `completed_at = NOW()` e `downtime_end = NOW()` (mesmo sem início); a
  assinatura opcional (`signature_data` começando por
  `data:image/png;base64,`, até 150 000 caracteres) entra no mesmo `UPDATE`;
  auditoria `status_change` com "Status: <valor>"; histórico "Status
  alterado" com "Novo status: <rótulo>" (Aberta, Em Andamento, Ag. Peça,
  Concluída, Cancelada); "Status atualizado!"; falha → "Não foi possível
  concluir a operação. Tente novamente.". Paridade em tudo (as regras de
  tempo são de negócio).
- **MA64** Tela da OS (`M/pages/service_orders.php:293-394`):
  `service_orders.view` (o PHP mostra o formulário de edição a quem só vê e
  recusa o envio; o app mostra os mesmos dados só para leitura, sem o botão
  de salvar — XM22); OS de outra unidade ou inexistente → "OS não
  encontrada." e volta à lista. Título "Editar OS: <número>", "Voltar";
  campos Título, Tipo, Prioridade, "Equipamento (opcional)", Responsável,
  Data Prevista, Descrição, Observação, Solução, "Foto (substituir)"
  (`accept="image/*"`), "Horas de Trabalho" (passo 0,5, mínimo 0),
  "Custo/Hora (R$)" (passo 0,01, mínimo 0), "Início Parada" e "Fim Parada"
  (só leitura, quando existem, `AAAA-MM-DDThh:mm`); "Foto atual: <caminho>"
  quando há foto (no app, um link "Abrir foto", MA67); "Salvar Alterações".
  As listas de equipamento e responsável **incluem o valor atual** da OS
  mesmo que ele não esteja mais na lista (equipamento não ativo, responsável
  sem permissão), marcado como tal (XM10). O PHP o perdia ao salvar (PDM1)
  até a correção urgente U7, de 23/12/2026; desde então mantém, como o app.
- **MA65** Gravar edição (`M/pages/service_orders.php:56-108`):
  `service_orders.edit`; as validações de MA62; horas e custo/hora vazios →
  nulo, senão `(float)`; foto nova (MA66) substitui `photo_path` (sem foto
  nova, mantém); `UPDATE` de título, tipo, prioridade, equipamento,
  responsável, data prevista, descrição, observação, solução, horas e
  custo/hora na unidade; auditoria `update`; histórico "OS editada" com
  "Título: <título>"; "OS atualizada!"; falha → "Não foi possível concluir a
  operação. Tente novamente.". Volta à lista. O status não muda aqui.
- **MA66** Foto da OS (`M/config.php:309-375`; NC57): opcional; até 5 MB;
  MIME real `image/jpeg`, `image/pjpeg`, `image/png`, `image/gif`,
  `image/webp` ou `application/pdf`, com a extensão canônica do MIME; a
  extensão declarada também tem de estar em `jpg, jpeg, png, gif, webp, pdf`;
  nome `<AAAAMMDD_hhmmss>_<12 hex>.<ext>` na subpasta `os_photos`; token no
  banco `os_photos/<nome>`. Qualquer falha devolve nulo **em silêncio**: a OS
  é gravada sem foto. No app: o perfil `manutencao` do serviço de arquivos,
  o mesmo token, a pasta **privada** (DM4, XM4), o teto de 5 MB lido em fluxo
  e a OS gravada sem foto quando ela é recusada, com o aviso extra "A foto
  não foi aceita (tipo ou tamanho) e a OS foi gravada sem ela." (XM14).
- **MA67** Ver a foto: o PHP não mostra a foto em tela nenhuma (só o
  caminho); ela fica acessível a qualquer um pelo endereço público
  `/uploads/manutencao/os_photos/<nome>`. No app: `GET /os/:id/foto`
  (`service_orders.view`), servida pelo envio do núcleo (`nosniff`, CSP
  `sandbox`, `no-store`, `Content-Disposition: inline`), lendo primeiro a
  raiz privada e depois a pública (fotos antigas); a tela abre em nova aba
  (DM4).
- **MA68** Excluir (`M/pages/service_orders.php:160-172`): `service_orders.delete`,
  confirmação "Excluir OS <número>?"; apaga o histórico da OS e a OS na
  unidade; as peças da OS saem pela chave estrangeira (`ON DELETE CASCADE`)
  **sem voltar ao estoque** (PDM2); auditoria `delete`; "OS excluída.";
  falha → "Erro ao excluir. Verifique os dados e tente novamente.". No app:
  numa transação, as peças voltam ao estoque com a movimentação de entrada
  "Peça devolvida da OS #<id>" (o texto de MA71), depois a OS sai (o
  histórico e as peças pela cascata) — DM5, XM11. A foto fica no disco
  (paridade com o PHP; ver PDM19).

### J. Peças na OS e estoque

- **MA69** Cartão "Peças Utilizadas" (`M/pages/service_orders.php:397-470`):
  aparece se a OS tem peças ou se há peças com saldo; tabela Peça, Código
  (ou "—"), Qtd, Custo Unit., Subtotal (R$), Ações (remover com
  `service_orders.edit`, confirmação "Remover esta peça?"); formulário (com
  `service_orders.edit` e peças com saldo): Peça ("Selecione..." + as peças
  da unidade com `quantity > 0`, de **qualquer status**, por nome,
  "<código> - <nome> (est: <qtd>)"), Quantidade (mínimo 1, padrão 1),
  "Adicionar Peça".
- **MA70** Adicionar peça (`M/pages/service_orders.php:183-221`):
  `service_orders.edit`; quantidade `(int)`, menor que 1 vira 1; peça da
  unidade inexistente → "Peça não encontrada."; saldo menor que a quantidade →
  "Estoque insuficiente para esta peça."; peça já na OS → soma a quantidade
  e **troca o custo unitário pelo atual** da peça; senão insere com o custo
  atual; baixa a quantidade da peça; movimentação `exit` com "Peça utilizada
  na OS #<id da OS>" e `created_by`; "Peça adicionada."; falha → "Erro ao
  adicionar peça. Verifique os dados e tente novamente.". Volta à OS. No
  app: tudo numa transação, com a baixa condicionada ao saldo (`UPDATE ...
SET quantity = quantity - ? WHERE id = ? AND quantity >= ?`) para duas
  requisições não deixarem saldo negativo, e a OS conferida na unidade (XM3,
  PDM3).
- **MA71** Remover peça (`M/pages/service_orders.php:223-247`):
  `service_orders.edit`; a linha da peça da OS, na unidade; achou → devolve
  a quantidade ao estoque, apaga a linha, movimentação `entry` com "Peça
  devolvida da OS #<id da OS>", "Peça removida."; não achou → nenhum aviso;
  falha → "Erro ao remover peça. Verifique os dados e tente novamente.". No
  app, numa transação.
- **MA72** Resumo de custos (`M/pages/service_orders.php:473-504`): só
  quando peças > 0 ou mão de obra > 0; "Custo de Peças", "Custo de Mão de
  Obra" (com "<horas>h x R$ <custo/hora>" quando há horas; as horas como o
  PHP escreve um `float`: `2`, `1.5`), "Custo Total" = peças + mão de obra
  (aqui **sem** o `max` com a coluna `cost` de MA51: paridade).

### K. Assinatura, link anônimo e histórico da OS

- **MA73** Assinatura (`M/pages/service_orders.php:249-262,507-584`): com
  assinatura gravada, o cartão "Assinatura Digital" mostra a imagem
  ("Assinatura registrada"); sem, e com a OS **em andamento ou concluída** e
  `service_orders.edit`, o quadro de desenho (500 × 140, traço de 2 px,
  `#0f172a`, mouse e toque), "Assinatura do responsável", "Limpar", "Salvar
  Assinatura"; quadro em branco envia vazio. Gravar: `service_orders.edit`,
  `data:image/png;base64,` no começo e até 150 000 caracteres → grava e
  "Assinatura salva."; senão "Assinatura inválida."; falha → "Erro ao salvar
  assinatura. Verifique os dados e tente novamente.". Sem auditoria (paridade).
- **MA74** Link anônimo (`M/pages/service_orders.php:174-181,586-603`):
  cartão "Link Anônimo": com token, "Link: <raiz>/index.php?m=manutencao&page=anonymous-os&token=<token>";
  sem, o botão "Gerar Link Anônimo" (`service_orders.edit`). Gerar: token de
  32 hex, grava (um POST repetido troca o token e o link antigo para de
  valer), "Link anônimo gerado! Token: <token>" e volta à OS; sem auditoria.
  O link mostrado no app é o **formato antigo** (DM7), com a raiz de MA43.
- **MA75** Histórico da OS (`M/pages/service_orders.php:605-632`): "Histórico
  desta OS", só com linhas, por `created_at DESC`: data (`d/m/Y`) e hora
  (`H:i`), a ação em selo, os detalhes e "por <nome ou 'Sistema'>". No app,
  com desempate pelo id (XM12).

### L. Locais com QR (cadastro)

- **MA76** Tela (`M/pages/qr_locations.php:53-183`): `qr_locations.view`;
  título "Locais com QR Code", "Novo local" (`qr_locations.create`); aviso
  "Cada local gera um link único. Imprima o QR Code e cole na parede do
  ambiente. Qualquer pessoa pode escanear para solicitar limpeza ou
  manutenção sem precisar de login."; tabela Local (nome e descrição),
  Setor (ou "—"), Status (Ativo/Inativo), Link (o endereço público
  `<raiz>/index.php?m=manutencao&page=qr-scan&token=<token>`, com botão de
  copiar que mostra ✓ por 1,5 s), Ações (Editar, Excluir com a confirmação
  "Excluir '<nome>'?"); vazia: "Nenhum local cadastrado."; ordem por nome. A
  tela **não desenha QR**: o PHP só dá o link. Modal "Novo local": "Nome do
  local" (obrigatório, placeholder "Ex: Quarto 201, Banheiro Ala B"), Setor
  ("Nenhum" + os setores **ativos**), Descrição ("Opcional"), "Criar";
  modal "Editar: <nome>": Nome, Setor, Status, Descrição, "Salvar".
- **MA77** Gravações (`M/pages/qr_locations.php:12-50`): criar
  (`qr_locations.create`): nome obrigatório ("Nome do local é
  obrigatório."), setor `(int)` 0 → nulo, descrição vazia → nulo, token de
  32 hex, auditoria `create`/`qr_locations`/id, "Local criado! Token:
  <token>"; editar (`qr_locations.edit`): nome vazio → **nada, sem aviso**;
  status como veio; auditoria `update`, "Local atualizado!"; excluir
  (`qr_locations.delete`): `DELETE` na unidade, auditoria `delete`, "Local
  removido.". Editar e excluir não conferem se o local existe (sucesso
  mesmo assim; PDM14). No app: status no ENUM, nome vazio recusado com o
  texto da criação e id inexistente → 404 (XM20, XM21); o setor atual
  inativo continua na lista do formulário (PDM1, XM10; no PHP também, desde
  a U7 de 23/12/2026).

### M. Páginas públicas: QR do local, consulta anônima e rastreamento

- **MA78** QR do local — validação (`M/pages/qr_scan.php:14-40,145-152`):
  `token` aparado; vazio → "QR Code inválido — token não informado."; local
  ativo com esse token (com o setor e o nome da unidade de `man_hospitals`);
  não achou → "Local não encontrado ou desativado."; erro do banco → "Sistema
  em configuração. A tabela de locais QR ainda não foi criada. Execute a
  migração SQL.". Erro sem local: cartão "QR Code inválido" com o motivo.
- **MA79** QR do local — escolha (`M/pages/qr_scan.php:202-237`): ícone, o
  nome do local, "<setor> — <unidade>" (só quando há setor); dois cartões:
  **Limpeza** ("Solicitar limpeza deste local", envia na hora) e
  **Manutenção** ("Reportar problema neste local", abre o formulário,
  `v=manutencao`); rodapé "Manutenção Hospitalar". Título da página
  "Solicitação · Manutenção Hospitalar".
- **MA80** QR do local — limpeza (`M/pages/qr_scan.php:48-84,154-164`): POST
  `qr_action=cleaning`; cria a OS na unidade do local: equipamento nulo,
  número de MA16, `type = 'corrective'`, `priority = 'medium'`, `status =
'open'`, título "Solicitacao de limpeza - <local>", descrição
  "Solicitacao de limpeza realizada via QR Code.", observação "Local:
  <local>" + " - Setor: <setor>", `anonymous_token` de 32 hex,
  `created_by` nulo; histórico "Solicitacao de limpeza via QR" com "Local:
  <local>" (no PHP, o usuário da sessão quando o navegador que leu o QR tem
  login — o `addOsHistory` lê `$_SESSION` —, senão nulo e "Sistema"; no app,
  sempre nulo e "Sistema", XM31); notificação (tipo `warning`, título
  "Solicitacao de limpeza", mensagem "Local: <local>[ - Setor: <setor>] (OS
  <número>)", link `index.php?m=manutencao&page=service-orders&action=edit&id=<id>`)
  para quem tem `service_orders.edit` (MA18); tela "Registrado!" com
  "Solicitacao de limpeza registrada (OS <número>) para o local
  \"<local>\". A equipe sera notificada." e "Nova solicitação"; falha →
  "Erro ao registrar solicitacao de limpeza.". O token anônimo **não é
  mostrado** a quem pediu. No app, a OS, o histórico e as notificações numa
  transação.
- **MA81** QR do local — chamado de manutenção (`M/pages/qr_scan.php:86-126,166-200`):
  formulário "Abrir chamado de manutenção" com o local e o setor, "O que
  está acontecendo?" (obrigatório, placeholder "Ex: Ar condicionado não
  funciona"), "Detalhes (opcional)" ("Descreva o problema com mais
  detalhes..."), "Foto (opcional)" (`accept=".jpg,.jpeg,.png,.webp"`; o
  servidor aceita também GIF e PDF, MA66), "Enviar chamado"; os campos
  voltam preenchidos no erro. POST `qr_action=maintenance`: título vazio →
  "Informe um título para o chamado."; foto em `os_photos` (falha →
  sem foto, em silêncio); OS como em MA80, com o título e a descrição
  digitados (descrição vazia → nulo) e a foto; histórico "Criacao via QR
  Code" com "Local: <local>" (o autor como em MA80, XM31); **nenhuma
  notificação** (PDM8, DM10); tela
  "Registrado!" com "Chamado <número> aberto com sucesso para o local
  \"<local>\"."; falha → "Erro ao abrir chamado.". Sem CSRF nem limite no
  PHP; no app, limite de taxa, teto de upload e conferência de origem (MA84,
  XM5).
- **MA82** Consulta anônima (`M/pages/anonymous_os.php:6-117`): `token`
  aparado; vazio → "Token não informado."; OS com esse `anonymous_token` (de
  qualquer unidade), com o nome do equipamento e da unidade; não achou →
  "Ordem de serviço não encontrada."; erro → "Erro ao buscar OS.". Mostra
  "OS <número>", a unidade, o status (Aberta, Em Andamento, "Aguardando
  Peça", Concluída, Cancelada), Título, Tipo, Equipamento (ou "—"), "Criada
  em" (`d/m/Y H:i`), "Data Prevista" (MA15), e, quando há, Descrição,
  Observação e Solução (com quebras de linha); rodapé "Manutenção Hospitalar
  · Consulta pública". Título "OS <número> · Manutenção Hospitalar" ou "OS
  Não encontrada · …". Nenhum nome de pessoa aparece (paridade).
- **MA83** Rastreamento (`M/pages/track_os.php:10-185`): `token` aparado;
  vazio → "Token de rastreamento não informado."; OS com esse
  `tracking_token`; não achou → "Ordem de serviço não encontrada com este
  token."; erro → "Erro ao buscar OS.". Mostra "OS <número>", a unidade, o
  status, Título, Tipo, Equipamento, Setor (do equipamento), "Criada em",
  "Última atualização" (`updated_at` ou `created_at`), Descrição, Solução e o
  **histórico** (ação, detalhes, data e **o nome de quem fez**, por
  `created_at ASC`); rodapé "… · Rastreamento público". **Nenhum código gera
  o `tracking_token`** (só a migração do legado o trouxe,
  `sql/legacy-migration/manutencao.sql:118-124`): a página só responde a
  tokens antigos. No app: continua funcionando, **sem nomes de pessoas**
  (sem o "· <nome>" do histórico) — DM3, XM6.
- **MA84** Proteções das páginas públicas (app): contexto público (sem
  sessão, sem auditoria, limite global por IP), mais um limite próprio para
  os dois POST do QR (§3.3); o corpo do chamado com foto tem teto de 5 MB
  no arquivo e de 6 MB no pedido, lidos em fluxo (a recusa não lê o resto);
  tokens só `[a-f0-9]{1,64}` (o que o PHP grava); token inválido, inexistente
  ou de local inativo dão a **mesma** resposta (404 com o texto do PHP) depois
  da mesma consulta; `x-robots-tag: noindex, nofollow`; nada de CDN (o PHP
  carrega Bootstrap do jsDelivr nas três páginas). Ver XM5.

### N. Notificações do módulo

- **MA85** Tela (`M/pages/notifications.php:106-196`): `notifications.view`;
  as 100 notificações da pessoa com `module = 'manutencao'`, as não lidas
  primeiro, depois por `created_at DESC`; título "Notificações" com o selo
  "N não lida(s)"; botões "Marcar todas como lidas" (só com não lidas) e
  "Limpar lidas" (confirmação "Remover todas as notificações já lidas?");
  cada item com o ícone do tipo (`warning`, `error`, `success`, `info`, ou o
  sino), o título (link quando há), a mensagem, a data (`d/m/Y H:i`), fundo
  destacado se não lida e o botão "Marcar como lida"; vazia: "Nenhuma
  notificação.". No app, o link é o **destino traduzido** (o link cru não sai
  do servidor; XN5 do núcleo) e as do canal de denúncias nunca aparecem aqui
  (são do módulo `rh`).
- **MA86** Marcar uma como lida (`M/pages/notifications.php:38-43`): só a da
  pessoa e do módulo; sem aviso; volta à tela. Marcar todas (`44-49`): as não
  lidas da pessoa no módulo, "Todas as notificações marcadas como lidas.".
  Limpar lidas (`50-55`): apaga as **lidas** da pessoa no módulo, "Notificações
  lidas removidas.". As três exigem só `notifications.view` (a porta da
  página). No app, sobre os serviços do núcleo, restritos a `modulo =
'manutencao'`.
- **MA87** Avisos gravados ao abrir a tela (`M/pages/notifications.php:61-101`):
  o GET grava, **para quem abriu**, um aviso por dia (tipo `warning`) por
  plano ativo com `next_date` vencida ("Manutenção Atrasada" / "Manutenção
  \"<plano>\" do equipamento \"<equipamento>\" está atrasada.", link para
  as preventivas) e por peça ativa com saldo ≤ mínimo ("Estoque Baixo" /
  "Peça \"<peça>\" com estoque baixo: <qtd>/<mín>.", link para a peça),
  conferindo título, mensagem e dia. **No app, nenhum GET grava** (DM1, XM1):
  a tela mostra, acima da lista, um quadro de destaque "Atenção" com as
  mesmas frases (uma linha por plano atrasado e por peça baixa, no máximo 50
  de cada, com "e mais N"), sem gravar nada; a parte (b) decide se o aviso
  de plano atrasado passa para a rotina.
- **MA88** JSON das não lidas (`M/pages/notifications.php:15-30`,
  `assets/manutencao/app.js:150-167`): `format=json` devolvia as 5 últimas
  não lidas do módulo para o aviso do sistema operacional antigo, que só
  rodava sem o sino do núcleo. **Não é portado** (o sino do núcleo é o único
  poller, NC13).
- **MA89** Aviso do sistema operacional (`assets/manutencao/app.js:130-187`):
  nas telas do módulo, se a pessoa **já concedeu** a permissão de
  notificação do navegador (nenhuma tela pede), cada item de `novas` do feed
  do sino vira uma notificação do sistema com o título (ou "Manutenção") e a
  mensagem. No app: pelo gancho `useFeedDeNotificacoes` do núcleo, nas telas
  do módulo, com o mesmo texto; as do canal de denúncias nunca estão em
  `novas` (XN4).

### O. Busca global

- **MA90** Busca (`M/pages/search.php:5-109`): `search.view`; `q` aparado;
  com **2 ou mais** caracteres (o PHP conta bytes, XM17), até 10 de cada, na
  unidade: equipamentos (nome, código patrimonial ou série `LIKE %q%`, ou o
  código de identificação `LIKE` com os dígitos de `q` — ver PDM16 —; id,
  nome, código, identificação, status, criticidade); OS (número ou título);
  peças (nome ou código; com saldo e mínimo); técnicos (nome ou
  especialidade; com especialidade e status). Erro de um bloco não derruba os
  outros. No app, cada bloco exige também o `.view` do recurso
  (`equipment.view`, `service_orders.view`, `stock.view`,
  `technicians.view`): quem não pode abrir o resultado não o vê (XM8).
- **MA91** Tela da busca (`M/pages/search.php:116-235`): título "Busca";
  campo (placeholder "Buscar equipamentos (nome, código de identificação,
  série), OS, peças, técnicos...", foco ao abrir) e "Buscar"; `q` com menos
  de 2 → "Digite ao menos 2 caracteres."; nada achado → "Nenhum resultado
  para \"<q>\"" e "Tente termos diferentes ou mais curtos."; senão "N
  resultado(s) para \"<q>\"" e os cartões: "Equipamentos (N)"
  (Identificação com link para o histórico ou "—", Nome, Cód. patrimonial,
  Criticidade, Status, Histórico e Etiqueta), "Ordens de Serviço (N)" (OS,
  Título, Status com "Ag. Peça", link para a OS), "Peças (N)" (Nome, Código,
  Estoque em selo vermelho se ≤ mínimo, verde senão, link para a peça — parte
  b), "Técnicos (N)" (Nome, Especialidade, Status cru). O PHP não diz em que
  ordem vêm as linhas de cada bloco (sem `ORDER BY`); o app ordena por id.

### P. Exportação e impressão

- **MA92** Porta (`M/export.php:16-25,229-230`; `M/index.php:38-42`):
  `export.view`; `type` em minúsculas só `[a-z_]`; vazio → 400 "Tipo de
  exportação não informado."; desconhecido → 400 "Tipo de exportação
  inválido."; `format` `csv` (padrão) ou `print`. No app, cada tipo exige
  também o `.view` do recurso (`service_orders.view`; na parte b,
  `calibration.view` e `cleaning.view`) — XM8.
- **MA93** CSV (`M/export.php:30-44`): `text/csv; charset=UTF-8`,
  `attachment; filename="<nome>"`, BOM UTF-8, `fputcsv` com separador `;`,
  aspas `"` e **sem** caractere de escape (`""` dentro do campo; campo entre
  aspas quando tem `;`, `"`, quebra de linha, tabulação ou espaço). No app,
  o mesmo formato byte a byte, mais a neutralização de fórmula (XM7).
- **MA94** Impressão (`M/export.php:46-76`): HTML próprio com o título, o
  botão "Imprimir / Salvar como PDF" (some na impressão), "<organização> —
  gerado em dd/mm/aaaa hh:mm — N registro(s)", a tabela (cabeçalho em caixa
  alta, células escapadas com quebras de linha) e o rodapé "ManuHosp
  v5.0.0".
- **MA95** OS (`M/export.php:144-182`): todas as OS da unidade, por
  `created_at DESC`, com equipamento, identificação e responsável; colunas
  OS, Título, Tipo, Prioridade, Status (os **valores gravados**, não os
  rótulos), Equipamento, Identificação (formatada), Responsável, Agendada
  (`d/m/Y` ou vazio), Criada e Concluída (`d/m/Y H:i` ou vazio), Custo ("R$
  x" da coluna `cost`); auditoria `export`/`service_orders`/sem id com
  `count=N format=<csv|print>`; arquivo `ordens_servico_AAAAMMDD_HHMMSS.csv`;
  título da impressão "Ordens de Serviço". Sem teto no PHP (memória e tempo
  do PHP); no app, teto explícito de 20 000 linhas, com recusa clara acima
  (XM7).
- **MA96** Calibrações e limpeza (`M/export.php:81-139,187-227`): mesmas
  regras de MA92–MA94; entram na parte (b) com as telas (o formato está
  descrito lá: colunas, filtros `overdue`/`due_soon`/`ok`, auditorias
  `equipment_calibrations` e `cleaning_executions`, nomes `calibracoes_*` e
  `limpeza_*`).
- **MA97** Botões: na lista de OS, "CSV" e "Imprimir" aparecem a todos (o
  PHP não confere `export.view` para mostrar); no app, só a quem tem
  `export.view` e `service_orders.view` (o clique daria 403).

### Q. Auditoria — exatamente como o PHP grava

`audit_log` com `module = 'manutencao'`, `user_id` da sessão, o IP da
conexão; `details` texto (não JSON); `entity_id` como texto (`M/config.php:425-435`).

| Ação            | Entidade                   | Id  | Detalhes                          | Origem                           |
| --------------- | -------------------------- | --- | --------------------------------- | -------------------------------- |
| `csrf_rejected` | `request`                  | —   | o caminho pedido (`REQUEST_URI`)  | `M/config.php:211`               |
| `create`        | `man_sectors`              | id  | —                                 | `M/lib/admin_actions.php:72`     |
| `update`        | `man_sectors`              | id  | —                                 | `M/lib/admin_actions.php:91`     |
| `delete`        | `man_sectors`              | id  | —                                 | `M/lib/admin_actions.php:109`    |
| `create`        | `man_equipment_categories` | id  | —                                 | `M/lib/admin_actions.php:126`    |
| `update`        | `man_equipment_categories` | id  | —                                 | `M/lib/admin_actions.php:143`    |
| `delete`        | `man_equipment_categories` | id  | —                                 | `M/lib/admin_actions.php:161`    |
| `create`        | `equipment`                | id  | `asset_code=<código>`             | `M/pages/equipment.php:85`       |
| `update`        | `equipment`                | id  | `asset_code=<código>` só se mudou | `M/pages/equipment.php:102`      |
| `deactivate`    | `equipment`                | id  | —                                 | `M/pages/equipment.php:119`      |
| `create`        | `service_orders`           | id  | —                                 | `M/pages/service_orders.php:46`  |
| `update`        | `service_orders`           | id  | —                                 | `M/pages/service_orders.php:100` |
| `status_change` | `service_orders`           | id  | `Status: <valor>`                 | `M/pages/service_orders.php:149` |
| `delete`        | `service_orders`           | id  | —                                 | `M/pages/service_orders.php:166` |
| `create`        | `qr_locations`             | id  | —                                 | `M/pages/qr_locations.php:23`    |
| `update`        | `qr_locations`             | id  | —                                 | `M/pages/qr_locations.php:38`    |
| `delete`        | `qr_locations`             | id  | —                                 | `M/pages/qr_locations.php:47`    |
| `export`        | `service_orders`           | —   | `count=N format=<csv\|print>`     | `M/export.php:169`               |

- **MA98** O que **não** audita (paridade): peças da OS (adicionar e
  remover), assinatura, link anônimo, códigos (garantir e lote), as
  notificações do módulo, a busca, a busca por código, as etiquetas e
  **nada** das páginas públicas (sem sessão; as OS criadas pelo QR não
  auditam). Nenhuma auditoria leva nome, texto livre de OS ou dado pessoal:
  só ids, códigos de equipamento, status e contagens.
- **MA99** O registro de rotina (`settings tarefas.manutencao-rotina.ultima_execucao`
  e o journal) leva só contagens (`codigos`, `restam`), nunca nomes.

### R. Endereços antigos do módulo (tradutor)

- **MA100** Formatos que chegam (NC16, NC60): os links gravados em
  `notifications.link` pelo PHP — relativos `index.php?m=manutencao&...`
  (rotina e QR) e **absolutos** `https://<host>/index.php?m=manutencao&...`
  (os avisos gravados pelo GET de MA87, montados com o `BASE_URL` da
  requisição); os endereços impressos e distribuídos — QR das etiquetas
  (MA43), links dos locais (MA76) e links anônimos (MA74) —, todos absolutos.
  O app **grava e imprime** o formato antigo (DM7). Nota de 23/12/2026: o
  texto dizia "durante o prazo de retorno"; desde a decisão do dono dessa
  data não há prazo de retorno ao PHP (`migracao-total.md`, §2.1). Hoje
  grava e imprime o formato antigo; o formato novo pode ser adotado a partir
  da virada.
- **MA101** Mapa (`modulos/manutencao/enderecosAntigos.ts`, registrado no
  `defineModule`), lendo `page` e `action` como o PHP (minúsculas, só
  `[a-z0-9-]` e `[a-z_]`), ids pelo `(int)` do PHP:

  | `index.php?m=manutencao&...`                                                                                            | Destino                                                                            |
  | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
  | `page=equipment` (sem `action` ou `list`) `[&filter&filter_status&filter_criticality&filter_sector&filter_category&pg]` | `{BASE}/manutencao/equipamentos[?busca&status&criticidade&setor&categoria&pagina]` |
  | `page=equipment&action=lookup[&code=X]`                                                                                 | `{BASE}/manutencao/equipamentos/buscar[?codigo=X]` (o texto inteiro, codificado)   |
  | `page=equipment&action=history\|detail\|view&id=N`                                                                      | `{BASE}/manutencao/equipamentos/N`                                                 |
  | `page=equipment&action=edit&id=N`                                                                                       | `{BASE}/manutencao/equipamentos/N/editar`                                          |
  | `page=equipment&action=label&(id=N\|ids=a,b)[&size&hide&tinta]`                                                         | `{BASE}/api/manutencao/equipamentos/etiquetas?ids=…[&tamanho&ocultar&tinta]`       |
  | `page=equipment&action=categories`                                                                                      | `{BASE}/admin/manutencao/categorias`                                               |
  | `page=service-orders[&filter&filter_status&filter_type&pg]`                                                             | `{BASE}/manutencao/os[?busca&status&tipo&pagina]`                                  |
  | `page=service-orders&equipment_id=N`                                                                                    | `{BASE}/manutencao/os?nova=1&equipamento=N`                                        |
  | `page=service-orders&action=edit&id=N`                                                                                  | `{BASE}/manutencao/os/N`                                                           |
  | `page=qr-locations`                                                                                                     | `{BASE}/manutencao/locais-qr`                                                      |
  | `page=notifications`                                                                                                    | `{BASE}/manutencao/notificacoes`                                                   |
  | `page=search[&q]`                                                                                                       | `{BASE}/manutencao/busca[?q]`                                                      |
  | `page=export&type=service_orders[&format=csv]`                                                                          | `{BASE}/api/manutencao/os/csv`                                                     |
  | `page=export&type=service_orders&format=print`                                                                          | `{BASE}/api/manutencao/os/impressao`                                               |
  | `page=admin[&tab\|action]` (categor… → categorias)                                                                      | `{BASE}/admin/manutencao/setores` ou `/categorias`                                 |
  | `m=admin&a=module&slug=manutencao[&tab=sectors\|categories]`                                                            | `{BASE}/admin/manutencao[/setores\|/categorias]`                                   |
  | `page=qr-scan&token=T[&v=manutencao]`                                                                                   | `{BASE}/publico/manutencao/local?token=T[&v=manutencao]`                           |
  | `page=anonymous-os&token=T`                                                                                             | `{BASE}/publico/manutencao/os?token=T`                                             |
  | `page=track-os&token=T`                                                                                                 | `{BASE}/publico/manutencao/rastrear?token=T`                                       |
  | `page=login\|register\|logout`                                                                                          | `{BASE}/` (o app pede o login)                                                     |
  | sem `page`, `page=dashboard`, as da parte (b) e página desconhecida                                                     | `{BASE}/manutencao`, `exato: false` (até a parte b)                                |

- **MA102** Tokens das páginas públicas no tradutor: só `[a-f0-9]`
  (o resto é removido, como a Intranet faz; vazio → sem destino); o código da
  etiqueta passa como texto (o PHP aceita patrimonial e série, MA47); números
  só com dígitos (`inteiroPositivoPhp`); `exato: false` quando cai na
  página inicial. Nenhum destino sai do domínio (NC64).
- **MA103** As páginas públicas são abertas **sem sessão**: o tradutor da
  etapa 11 (rota pública `/index.php`) responde para elas sem passar pelo
  login — 302 enquanto vale a contingência R2 (até a manhã de D+1) e 301
  depois (`migracao-total.md`, §8.7); as autenticadas caem no login do app e voltam ao destino depois
  dele (o comportamento do PHP quando a etiqueta é lida por quem não está
  logado: login e depois a página). A volta leva a query inteira: a
  etiqueta, o CSV e a impressão abertos sem sessão voltam a eles, com os
  mesmos `ids`, tamanho e filtros, pelas rotas de passagem da web
  (`PaginaDoServidor.tsx`; fid2-01, §16.10).

### S. Rotina desta parte e e-mail

- **MA104** Comando `manutencao-rotina` (§3.4): registrado pelo `jobs` do
  `defineModule`, agenda de hora em hora (o `cron.php` roda aos :05; plano
  §4.2), executor único (`cron.executor = node`) e trava `GET_LOCK` do
  núcleo. Nesta parte faz só o passo 5 (MA45). Rodar duas vezes em sequência
  é seguro (só preenche o que está vazio, com a chave única) e ao mesmo tempo
  também (a trava), mas o PHP **não** tem trava por passo: as duas rotinas
  nunca rodam juntas por causa do executor único (§8.5 do plano).
- **MA105** E-mail: nenhum e-mail sai nesta parte (MA19). O adaptador
  `emailDoAviso` (título e mensagem → assunto e corpo de MA19) e o
  `notificarComEmail` (cria as notificações e enfileira um e-mail por
  usuário com e-mail, `ref_type` = o tipo, `ref_id` = o id da notificação)
  ficam prontos e testados para a parte (b). A contagem esperada de e-mails
  está na DM2. Desde a U6 (23/12/2026) o cron do PHP corta o título longo
  (`Notifications::caber`: 189 caracteres + "…") antes da conferência de
  repetição, do INSERT e do e-mail; o adaptador corta igual (`caberNoAviso`,
  diferencial `manutencao-avisos-titulo-longo`), porque o `notificar` do
  núcleo recusa título longo (XN17). Título com caracteres fora do BMP
  (emoji) também passa: o contrato do `notificar` conta caracteres como o PHP
  e a coluna utf8mb4, porque o `.max()` do zod 4.6 mede texto em pontos de
  código, não em unidades UTF-16 (conferido na revisão da junção da etapa
  7a, rv7a-01; o teste do contrato prende a conta numa troca do zod), e o
  diferencial passa um título com emoji, cortado e não cortado, pelo
  `notificarComEmail`.

---

## 3. Superfície nova

### 3.1 API autenticada — `{BASE_PATH}/api/manutencao/...`

Contexto autenticado (sessão → troca de senha → 401 → CSRF → permissão antes
do corpo), `moduloAtivoExigido: 'manutencao'`. Toda rota declara
`config.perm`; as que gravam fora da configuração declaram também
`auditarRecusaDeCsrf` (MA11). Contratos em `@unificar/shared`, no namespace
`Manutencao` (§9). Respostas de erro: `ErroApi` (403 `permissao`, 404
`nao_encontrado` com o texto do PHP, 422 `validacao` com a mensagem do PHP,
409 `conflito` para a corrida da baixa de estoque).

| Método | Caminho                            | `config.perm`                         | Contrato                                                                             | PHP                                            |
| ------ | ---------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------- |
| GET    | `/equipamentos`                    | `equipment.view`                      | `FiltroEquipamentos` → `ListaEquipamentosResposta`                                   | `page=equipment`                               |
| GET    | `/equipamentos/opcoes`             | `equipment.view`                      | → `OpcoesEquipamento` (setores e categorias da unidade)                              | (selects da lista e dos formulários)           |
| POST   | `/equipamentos`                    | `equipment.create`                    | `EquipamentoEntrada` → `GravacaoEquipamentoResposta`                                 | POST `action=add`                              |
| GET    | `/equipamentos/:id/formulario`     | `equipment.edit`                      | `ParamId` → `EquipamentoEmEdicao`                                                    | `action=edit&id`                               |
| PUT    | `/equipamentos/:id`                | `equipment.edit`                      | `ParamId`, `EquipamentoEntrada` → `GravacaoEquipamentoResposta`                      | POST `action=edit`                             |
| POST   | `/equipamentos/:id/desativar`      | `equipment.delete`                    | `ParamId`, `DesativacaoEntrada` → `MensagemResposta`                                 | POST `action=delete`                           |
| GET    | `/equipamentos/:id/historico`      | `equipment.view`                      | `ParamId` → `HistoricoEquipamento`                                                   | `action=history&id`                            |
| POST   | `/equipamentos/:id/codigo`         | `equipment.view`                      | `ParamId` → `CodigoGarantidoResposta`                                                | (o GET do histórico e da etiqueta, MA48, DM6)  |
| POST   | `/equipamentos/codigos`            | `equipment.edit`                      | → `LoteDeCodigosResposta` (até 200)                                                  | (o GET da lista, MA32, MA44)                   |
| GET    | `/equipamentos/buscar?codigo=`     | `equipment.view`                      | `BuscaPorCodigo` → `BuscaPorCodigoResposta`                                          | `action=lookup&code`                           |
| GET    | `/equipamentos/etiquetas`          | `equipment.view`                      | `ConsultaEtiquetas` → `text/html` (§3.5)                                             | `action=label`                                 |
| GET    | `/os`                              | `service_orders.view`                 | `FiltroOs` → `ListaOsResposta`                                                       | `page=service-orders`                          |
| GET    | `/os/opcoes`                       | `service_orders.view`                 | `ConsultaOpcoesOs` → `OpcoesOs` (equipamentos ativos, responsáveis, peças com saldo) | (selects)                                      |
| POST   | `/os`                              | `service_orders.create`               | multipart `OsEntrada` + `foto` → `GravacaoOsResposta`                                | POST `action=add`                              |
| GET    | `/os/:id`                          | `service_orders.view`                 | `ParamId` → `DetalheOs`                                                              | `action=edit&id`                               |
| PUT    | `/os/:id`                          | `service_orders.edit`                 | multipart `OsEdicaoEntrada` + `foto` → `GravacaoOsResposta`                          | POST `action=edit`                             |
| POST   | `/os/:id/status`                   | `service_orders.edit`                 | `ParamId`, `MudancaStatusEntrada` → `MensagemResposta`                               | POST `action=change_status`                    |
| DELETE | `/os/:id`                          | `service_orders.delete`               | `ParamId` → `MensagemResposta`                                                       | POST `action=delete`                           |
| POST   | `/os/:id/link-anonimo`             | `service_orders.edit`                 | `ParamId` → `LinkAnonimoResposta`                                                    | POST `action=generate_anonymous_link`          |
| POST   | `/os/:id/pecas`                    | `service_orders.edit`                 | `ParamId`, `PecaNaOsEntrada` → `MensagemResposta`                                    | POST `action=add_part`                         |
| DELETE | `/os/:id/pecas/:osPecaId`          | `service_orders.edit`                 | `ParamPecaDaOs` → `MensagemResposta`                                                 | POST `action=remove_part`                      |
| PUT    | `/os/:id/assinatura`               | `service_orders.edit`                 | `ParamId`, `AssinaturaEntrada` → `MensagemResposta`                                  | POST `action=save_signature`                   |
| GET    | `/os/:id/foto`                     | `service_orders.view`                 | `ParamId` → arquivo (envio do núcleo)                                                | **novo** (o PHP serve pela pasta pública, DM4) |
| GET    | `/os/csv`                          | `export.view` + `service_orders.view` | → `text/csv`                                                                         | `page=export&type=service_orders&format=csv`   |
| GET    | `/os/impressao`                    | `export.view` + `service_orders.view` | → `text/html` (§3.5)                                                                 | `page=export&type=service_orders&format=print` |
| GET    | `/locais-qr`                       | `qr_locations.view`                   | → `ListaLocaisQrResposta` (com o link público no formato antigo)                     | `page=qr-locations`                            |
| POST   | `/locais-qr`                       | `qr_locations.create`                 | `LocalQrEntrada` → `CriacaoLocalQrResposta`                                          | POST `action=add`                              |
| PUT    | `/locais-qr/:id`                   | `qr_locations.edit`                   | `ParamId`, `LocalQrEdicaoEntrada` → `MensagemResposta`                               | POST `action=edit`                             |
| DELETE | `/locais-qr/:id`                   | `qr_locations.delete`                 | `ParamId` → `MensagemResposta`                                                       | POST `action=delete`                           |
| GET    | `/notificacoes`                    | `notifications.view`                  | → `NotificacoesDoModulo` (as 100 e os destaques de MA87)                             | `page=notifications`                           |
| POST   | `/notificacoes/:id/lida`           | `notifications.view`                  | `ParamIdNotificacao` → `OkResposta`                                                  | POST `action=mark_read`                        |
| POST   | `/notificacoes/marcar-todas-lidas` | `notifications.view`                  | → `MensagemResposta`                                                                 | POST `action=mark_all_read`                    |
| POST   | `/notificacoes/limpar-lidas`       | `notifications.view`                  | → `MensagemResposta`                                                                 | POST `action=delete_read`                      |
| GET    | `/busca?q=`                        | `search.view`                         | `ConsultaBusca` → `BuscaResposta`                                                    | `page=search`                                  |
| GET    | `/configuracao/setores`            | `sectors.view`                        | → `ListaSetoresResposta`                                                             | aba `sectors`                                  |
| POST   | `/configuracao/setores`            | `sectors.create`                      | `SetorEntrada` → `MensagemResposta`                                                  | `add_sector`                                   |
| PUT    | `/configuracao/setores/:id`        | `sectors.edit`                        | `ParamId`, `SetorEdicaoEntrada` → `MensagemResposta`                                 | `edit_sector`                                  |
| DELETE | `/configuracao/setores/:id`        | `sectors.delete`                      | `ParamId` → `MensagemResposta`                                                       | `delete_sector`                                |
| GET    | `/configuracao/categorias`         | `categories.view`                     | → `ListaCategoriasResposta`                                                          | aba `categories`                               |
| POST   | `/configuracao/categorias`         | `categories.create`                   | `CategoriaEntrada` → `MensagemResposta`                                              | `add_category`                                 |
| PUT    | `/configuracao/categorias/:id`     | `categories.edit`                     | `ParamId`, `CategoriaEntrada` → `MensagemResposta`                                   | `edit_category`                                |
| DELETE | `/configuracao/categorias/:id`     | `categories.delete`                   | `ParamId` → `MensagemResposta`                                                       | `delete_category`                              |

Duas permissões numa rota (`export.view` + `service_orders.view`): o
`config.perm` do núcleo aceita uma lista "todas" (`{ todas: [...] }`,
acrescentada na etapa API — mudança pequena no núcleo, com teste). As rotas da
configuração **não** auditam a recusa de CSRF (MA11).

### 3.2 Rotas da web — `{BASE_PATH}/...`

| Rota                                      | Tela                                                                          | Exige (pelo `/me`)                |
| ----------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------- |
| `/manutencao`                             | entrada: o primeiro item do menu (MA7)                                        | acesso ao módulo                  |
| `/manutencao/equipamentos`                | lista, filtros, seleção, novo (modal), desativar (modal) — MA30–MA38          | `equipment.view`                  |
| `/manutencao/equipamentos/buscar?codigo=` | busca por código (MA47)                                                       | `equipment.view`                  |
| `/manutencao/equipamentos/:id`            | histórico (MA48–MA53)                                                         | `equipment.view`                  |
| `/manutencao/equipamentos/:id/editar`     | edição (MA36–MA37)                                                            | `equipment.edit`                  |
| `/manutencao/os?nova=1&equipamento=N`     | lista de OS, filtros, troca de status, nova OS (modal) — MA59–MA63            | `service_orders.view`             |
| `/manutencao/os/:id`                      | a OS: edição (ou leitura), peças, custos, assinatura, link anônimo, histórico | `service_orders.view`             |
| `/manutencao/locais-qr`                   | locais com QR (MA76–MA77)                                                     | `qr_locations.view`               |
| `/manutencao/notificacoes`                | notificações do módulo e destaques (MA85–MA87)                                | `notifications.view`              |
| `/manutencao/busca?q=`                    | busca global (MA90–MA91)                                                      | `search.view`                     |
| `/admin/manutencao/setores`               | aba Setores (MA23–MA26)                                                       | `sectors.view` ou admin global    |
| `/admin/manutencao/categorias`            | aba Categorias de equipamentos (MA27)                                         | `categories.view` ou admin global |
| `/publico/manutencao/local?token=&v=`     | QR do local (MA78–MA81), sem login                                            | —                                 |
| `/publico/manutencao/os?token=`           | consulta anônima (MA82), sem login                                            | —                                 |
| `/publico/manutencao/rastrear?token=`     | rastreamento sem nomes (MA83), sem login                                      | —                                 |

As etiquetas (`/api/manutencao/equipamentos/etiquetas`) e a impressão das OS
(`/api/manutencao/os/impressao`) abrem em nova aba como páginas HTML do
servidor (§3.5), como no PHP (`target="_blank"`). O que a SPA precisa e o
PHP tem de graça, previsto aqui (regra do plano §2, item 8):

- **Cancelar o envio** da OS com foto: o envio usa o `AbortController` e a
  gravação só acontece depois de o corpo inteiro chegar e passar no teto; um
  envio cancelado não cria OS.
- **Duplo clique** em "Criar OS", "Adicionar Peça", "Gerar Link Anônimo",
  "Limpeza" (público): o botão trava durante o pedido; no servidor, a baixa
  de estoque é condicionada ao saldo (MA70) e o link anônimo só é gerado se
  ainda não houver (o segundo pedido devolve o existente — XM19).
- **Duas abas**: a lista de OS de uma aba fica velha depois de uma troca de
  status na outra; ao voltar o foco, a consulta é refeita (TanStack Query).
  A troca de status não depende do status anterior (paridade, MA63).
- **Rede que cai**: o seletor de status volta ao valor gravado quando o
  pedido falha, com o aviso do erro.
- **Outra pessoa no mesmo navegador**: as chaves de consulta do módulo são
  limpas no logout, como as do núcleo; a escolha das etiquetas no
  `localStorage` (`manEtiquetaOcultos`) é de preferência de impressão, não de
  pessoa (paridade).

### 3.3 API pública — `{BASE_PATH}/api/publico/manutencao/...`

Contexto público (sem sessão, sem auditoria, `RATE_LIMIT_PUBLIC_PER_MIN` por
IP no Redis, conferência de origem nos métodos que gravam), prefixo do
módulo com 404 quando o módulo está desativado (`exigirModuloAtivo`). Nunca o
contexto sem rastro.

| Método | Caminho                | Contrato                                                             | PHP                          |
| ------ | ---------------------- | -------------------------------------------------------------------- | ---------------------------- |
| GET    | `/locais?token=`       | `ConsultaToken` → `LocalPublico` (nome, setor, unidade)              | `page=qr-scan&token`         |
| POST   | `/locais/limpeza`      | `PedidoLimpezaEntrada` → `PedidoPublicoResposta`                     | POST `qr_action=cleaning`    |
| POST   | `/locais/chamado`      | multipart `ChamadoPublicoEntrada` + `foto` → `PedidoPublicoResposta` | POST `qr_action=maintenance` |
| GET    | `/os?token=`           | `ConsultaToken` → `OsAnonima`                                        | `page=anonymous-os&token`    |
| GET    | `/rastreamento?token=` | `ConsultaToken` → `OsRastreada` (sem nomes)                          | `page=track-os&token`        |

Limite próprio dos dois POST, além do global: **10 pedidos por IP em 10
minutos** e **60 por local (token) por hora** (`RATE_LIMIT_MAN_PUBLICO_IP`,
`RATE_LIMIT_MAN_PUBLICO_LOCAL`, chaves `rl:man:` no Redis); acima, 429 com
"Muitas solicitações deste local. Aguarde alguns minutos e tente de novo."
(padrão a confirmar, DM8). Teto do pedido do chamado: 6 MB (5 MB de foto e
os campos de texto), recusado sem ler o resto (413).

Atrás da saída de rede do hospital (IP em `MAN_PUBLICO_IP_EXEMPT`), o limite
por IP não vale e o limite do local conta **por aparelho**: o `GET /locais`
grava o cookie `unificar_man_aparelho` (`<32 hex aleatórios>.<emitido em
segundos>.<HMAC>`, assinado com uma chave derivada do `SESSION_SECRET`;
`HttpOnly`, `SameSite=Strict`, só no caminho `/api/publico/manutencao`, 30
dias), e cada aparelho tem os 60 por hora dele no local. O cookie forjado,
adulterado, vencido (mais de 30 dias), com data no futuro ou ausente cai no
balde "sem aparelho" do local e do IP, com
`RATE_LIMIT_MAN_PUBLICO_SEM_APARELHO` (10) por hora, e o `GET` seguinte
emite um cookie novo. Acima dos baldes por aparelho, um teto do local para
a rede isenta inteira, `RATE_LIMIT_MAN_PUBLICO_LOCAL_REDE` (300) por hora:
quem fabrica um cookie válido por pedido (abrindo a página de novo) não
passa dele. Pedido recusado por um balde não conta no teto. Fora da saída
isenta, nada muda: o balde é do local e do IP. As chaves do Redis levam só
o resumo sha256 (nem o cookie nem o IP) — seg2-01 (§16.10) e seg3-01
(§16.12).

### 3.4 Comando da tarefa

| Tarefa              | O que faz nesta parte                             | Agenda (proposta)                                                   | Parte (b) acrescenta, antes do passo 5    |
| ------------------- | ------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------- |
| `manutencao-rotina` | passo 5: códigos em lote, até 5 000 (MA45, MA104) | `*-*-* *:05:00` (de hora em hora, aos 5 minutos, como o `cron.php`) | passos 1–4 e a auditoria `cron_run` (§12) |

`node dist/tarefas.js manutencao-rotina` — só com `cron.executor = node`,
com a trava `unificar:tarefa:manutencao-rotina`, registro de execução em
`settings tarefas.manutencao-rotina.ultima_execucao` com
`contagens: { codigos, restam }`, journal sem dado pessoal, código de saída
do núcleo (§3.4 do porte do núcleo).

### 3.5 Páginas HTML do servidor

- **Etiquetas** (`GET /api/manutencao/equipamentos/etiquetas?ids=&id=&tamanho=&ocultar=&tinta=`):
  a página de MA54–MA56, montada no servidor (como o papel de Documentos,
  `nucleo/documentos/pagina.ts`): CSP com `nonce` para o `<style>` e o
  `<script>` da barra, `img-src` só `data:` e o logo da marca, sem nada de
  fora; os SVG do QR e do Code 128 saem do gerador compartilhado
  (`packages/shared/src/manutencao/codigos/`, escrito na etapa API). Os nomes da query em
  português (`tamanho`, `ocultar`, `tinta`) aceitam também os do PHP
  (`size`, `hide`) — é o que o tradutor manda e o que os favoritos antigos
  guardaram; aberto sem sessão, o endereço volta inteiro depois do login
  (fid2-01). Teto: os mesmos 500 equipamentos; acima, os 500 primeiros.
  Etiqueta sem código fica de fora com o aviso de MA54.
- **Impressão das OS** (`GET /api/manutencao/os/impressao`): a página de
  MA94, também no servidor, com o teto de MA95.

### 3.6 Configuração nova (`config.ts`, `.env.example`, sem segredo)

| Variável                              | Padrão  | Para quê                                                                                                          |
| ------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------- |
| `RATE_LIMIT_MAN_PUBLICO_IP`           | `10`    | POST públicos do QR por IP em 10 minutos (§3.3)                                                                   |
| `RATE_LIMIT_MAN_PUBLICO_LOCAL`        | `60`    | POST públicos por local por hora (§3.3); atrás da saída isenta, por aparelho                                      |
| `RATE_LIMIT_MAN_PUBLICO_SEM_APARELHO` | `10`    | atrás da saída isenta, POST públicos por local e IP por hora de quem recusa o cookie do aparelho (seg2-01)        |
| `RATE_LIMIT_MAN_PUBLICO_LOCAL_REDE`   | `300`   | atrás da saída isenta, POST públicos por local por hora somando todos os aparelhos (teto da rede isenta, seg3-01) |
| `MAN_PUBLICO_IP_EXEMPT`               | vazio   | saída de rede do hospital: sem o limite por IP; o do local conta por aparelho (seg1-01, seg2-01)                  |
| `MAN_CSV_MAX_LINHAS`                  | `20000` | teto do CSV e da impressão das OS (MA95, XM7)                                                                     |

A raiz dos endereços antigos impressos (MA43, MA74, MA76) sai do `APP_URL` e
do `LEGACY_URL` que já existem (a mesma conta de `fontesDeImagem`); quando o
`LEGACY_URL` virar `UPLOADS_URL` na limpeza do plano (§6, item 19), a raiz
passa a vir de uma variável própria — anotado como pendência (§13).

### 3.7 Onde mora o código

- `packages/shared/src/manutencao/` — catálogo (permissões, presets,
  rótulos), contratos e mensagens (§9); `codigo.ts` com o Luhn (já nesta
  etapa) e `codigos/` com o Code 128 e o QR (etapa API) — puros, sem
  dependência, usados pela API e pela web.
- `packages/db/src/schema/manutencao.ts` — as tabelas de §10.
- `apps/api/src/modulos/manutencao/` — `modulo.ts` (`defineModule`: menu,
  rotas, rotas públicas, `jobs`, `enderecosAntigos`), `rotas*.ts`,
  `consultas.ts`, `codigos.ts` (garantia e lote), `historico.ts` (totais e
  linha do tempo), `etiquetas.ts` (página), `csv.ts`, `avisos.ts` (o
  adaptador de MA18/MA19/MA105), `enderecosAntigos.ts`, `rotasPublicas.ts`,
  `tarefas.ts`.
- `apps/web/src/paginas/manutencao/` — as telas de §3.2.

---

## 4. Decisões tomadas por padrão (a confirmar pelo dono)

Cada decisão está isolada num ponto do código (uma função ou uma constante)
para trocar sem refazer o resto.

| #    | Decisão (padrão adotado)                                                                                                                                                                                                                                                                                                                            | Alternativas                                                                          | Onde trocar                                          |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| DM1  | **Nenhum GET grava.** O aviso "Manutenção Atrasada" e o "Estoque Baixo" que o GET de `notifications.php` gravava viram um **destaque na tela**, sem gravar (MA87). A parte (b) decide se o de plano atrasado passa para a rotina (o de estoque baixo a rotina já grava).                                                                            | o aviso passa para a rotina (um por dia, para quem tem `maintenance.edit`); ou sai    | `avisos.ts` (`destaquesDoModulo`)                    |
| DM2  | **Um e-mail por usuário por alerta**, como o PHP pretende (`M/cron/run.php:86-100`), pela fila do núcleo (plano §10, item 23). Contagem esperada abaixo.                                                                                                                                                                                            | resumo diário por pessoa; e-mail só para alertas de calibração vencida; nenhum e-mail | `avisos.ts` (`notificarComEmail`)                    |
| DM3  | **Rastreamento público continua**, sem nomes de pessoas (o histórico mostra ação, detalhe e data; sai o "· <nome>"). Nenhum código gera o `tracking_token` hoje: a página só atende tokens antigos.                                                                                                                                                 | tirar a página (404 sempre); gerar o token junto com o link anônimo                   | `rotasPublicas.ts` (`osRastreada`)                   |
| DM4  | **Fotos de OS só com login**, nunca de pasta pública: as novas vão para a raiz privada (`STORAGE_DIR/uploads/manutencao/os_photos`, o mesmo token `os_photos/<nome>`); as antigas são lidas da pasta pública e o Nginx da virada passa a negar `/uploads/manutencao/os_photos/`.                                                                    | mover as antigas para a raiz privada no dia D (um script)                             | perfil do serviço de arquivos; `nginx/unificar.conf` |
| DM5  | **Excluir OS devolve as peças ao estoque** (com a movimentação "Peça devolvida da OS #<id>"), como remover a peça já faz: é o defeito do PHP corrigido (PDM2). Não muda regra de negócio: excluir a OS é desfazer o registro, e o registro das peças some junto.                                                                                    | manter o PHP (as peças somem do estoque); recusar excluir OS com peças                | `rotas.ts` (exclusão da OS)                          |
| DM6  | **Código do equipamento sem GET**: a rotina atribui (até 5 000 por hora), o botão "Gerar códigos agora" da lista (até 200, `equipment.edit`) e o "Gerar código" do histórico (`equipment.view`, o mesmo efeito que o PHP tinha ao abrir a tela). Na produção, a rotina do PHP já atribuiu os códigos: o caso deve ser raro.                         | só a rotina; o botão do histórico exigindo `equipment.edit`                           | `codigos.ts`, `config.perm` da rota                  |
| DM7  | **Endereços que saem do sistema no formato antigo**: QR das etiquetas, link dos locais, link anônimo e o link das notificações gravadas. O formato novo pode ser adotado a partir do D; o tradutor atende o antigo para sempre, então não é preciso reimprimir etiquetas.                                                                           | imprimir o endereço novo a partir do D (as etiquetas já coladas continuam valendo)    | `enderecos.ts` (`raizAntiga`, `urlDaEtiqueta`)       |
| DM8  | **Limites das páginas públicas**: 10 POST por IP em 10 min e 60 por local por hora; teto de 5 MB na foto. Atrás da saída de rede isenta do hospital, 60 por local **por aparelho** (cookie assinado), 10 por local para quem recusa o cookie ou manda um inválido (seg2-01, seg3-01) e 300 por local por hora para a rede isenta inteira (seg3-01). | outros números                                                                        | `config.ts`                                          |
| DM9  | **Exportação e busca respeitam o `.view` do recurso** (XM8): quem tem só `export.view` (o preset Limpeza) não baixa mais as OS com o nome dos responsáveis; a busca só mostra o que a pessoa pode abrir.                                                                                                                                            | manter o PHP                                                                          | `config.perm` das rotas; `consultas.ts` (busca)      |
| DM10 | **Chamado de manutenção pelo QR continua sem notificação** (paridade): só a solicitação de limpeza avisa (PDM8). Avisar também é mudança de quem é alertado: fica para o dono.                                                                                                                                                                      | avisar quem tem `service_orders.edit`, como na limpeza                                | `rotasPublicas.ts` (`abrirChamado`)                  |

**Contagem esperada de e-mails (DM2, plano §10 item 23).** A rotina (parte
b) cria, a cada dia, uma notificação por **usuário × assunto** (a
deduplicação é por usuário, tipo, título, link e dia: `M/cron/run.php:71-92`)
e um e-mail para cada uma que criou. Por dia:

    e-mails ≈ U(service_orders.edit) × OS de preventiva geradas no dia
            + U(calibration.edit)    × equipamentos com calibração vencida ou a vencer em 30 dias
            + U(stock.edit)          × peças ativas com saldo ≤ mínimo

onde U(k) = usuários ativos com a chave k e e-mail preenchido (admins
globais inclusos). Os termos de calibração e estoque **se repetem todo dia**
enquanto a situação durar (um equipamento com calibração a vencer em 30
dias gera 30 e-mails por gestor até ser calibrado). No banco de testes
(`scripts/ambiente-testes.php`, 22/12/2026): U = 2 para as três chaves (o
admin e o `teste.manutencao`), 0 OS geradas, 0 calibrações na janela e 1
peça baixa → **2 e-mails por dia**. Na produção, a consulta somente leitura
para o dono contar os números reais está em §13 (item 3).

---

## 5. Divergências deliberadas

| #    | PHP                                                                                                                                                                                                                                                                                                                          | App novo                                                                                                                                                                                                                 | Motivo                                                                                                                                                                | Teste que prova                                                                                                                                                                                                                                 |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XM1  | GET grava: código do equipamento (lista, histórico, etiqueta) e os avisos da tela de notificações (MA32, MA48, MA54, MA87)                                                                                                                                                                                                   | Nenhum GET grava; botões POST explícitos e a rotina (DM1, DM6)                                                                                                                                                           | Defeito (efeito colateral em GET: pré-carregamento, robôs, duas abas e o service worker repetem)                                                                      | integração: `GET` de lista/histórico/etiqueta/notificações com contagem de linhas igual antes e depois                                                                                                                                          |
| XM2  | CSRF por campo do formulário; recusa audita `csrf_rejected` com o `REQUEST_URI`                                                                                                                                                                                                                                              | CSRF do contexto (cabeçalho); a recusa nas rotas do módulo audita igual, com o caminho e a query pedidos, só para quem tem acesso ao módulo (sem nenhuma chave da Manutenção, o 403 sai sem linha na auditoria, seg1-02) | Técnica (SPA) — a auditoria é mantida                                                                                                                                 | integração: POST sem cabeçalho → 403 e a linha `csrf_rejected` com módulo `manutencao`; sem acesso ao módulo, 403 sem linha (`manutencao-revisao3`, seg1-02)                                                                                    |
| XM3  | Peças, status + histórico, OS do QR + histórico + notificações: várias gravações soltas, sem transação; a baixa do estoque confere o saldo antes e desconta depois                                                                                                                                                           | Uma transação por ação; a baixa condicionada ao saldo no próprio `UPDATE`                                                                                                                                                | Defeito (perda de dado: estoque negativo em corrida, histórico sem a ação ou ação sem histórico)                                                                      | integração: duas baixas simultâneas da última unidade → uma passa, a outra recebe "Estoque insuficiente para esta peça."                                                                                                                        |
| XM4  | Foto da OS (pode mostrar paciente) em pasta pública, servida pelo Nginx a quem souber o nome                                                                                                                                                                                                                                 | Foto nova na raiz privada; servida só com login e `service_orders.view`; antigas lidas da pública e negadas pelo Nginx da virada (DM4)                                                                                   | LGPD (dado de saúde)                                                                                                                                                  | integração (sem sessão → 401; sem permissão → 403); smoke do Nginx da virada: `/uploads/manutencao/os_photos/x.jpg` → 404                                                                                                                       |
| XM5  | Páginas públicas sem CSRF, sem limite de taxa, upload de 5 MB lido inteiro, CDN do Bootstrap                                                                                                                                                                                                                                 | Contexto público com limite global e o próprio (§3.3; atrás da saída isenta, o do local por aparelho), conferência de origem, teto lido em fluxo, mesma resposta para token inválido e inexistente, sem CDN              | Segurança                                                                                                                                                             | integração: 11º POST em 10 min → 429; foto de 6 MB → 413 sem gravar; tokens `''`, `zz`, inexistente → mesma resposta                                                                                                                            |
| XM6  | Rastreamento mostra o nome de quem mexeu na OS                                                                                                                                                                                                                                                                               | Sem nomes (DM3)                                                                                                                                                                                                          | LGPD (nome de funcionário numa página pública, sem login)                                                                                                             | integração: o JSON público não tem `user_name` nem nome nenhum                                                                                                                                                                                  |
| XM7  | CSV sem proteção contra fórmula; CSV e impressão sem teto                                                                                                                                                                                                                                                                    | Campo que começa com `=`, `+`, `-`, `@`, tabulação ou retorno ganha um `'` na frente; teto de 20 000 linhas (acima, 413 "Há mais de 20.000 ordens de serviço: o arquivo não foi gerado.")                                | Segurança (injeção de fórmula, PDM11) e técnica (teto explícito)                                                                                                      | diferencial `manutencao-totais` "CSV das OS" (PHP 8.4 `export.php` × `GET /os/csv` com sessões novas nos dois, `Buffer.compare` igual a 0 depois de aplicar ao CSV do PHP só a neutralização dos campos protegidos) e unitário da neutralização |
| XM8  | Exportação só com `export.view`; busca só com `search.view` mostra equipamentos, OS, peças e técnicos                                                                                                                                                                                                                        | Exportação exige também o `.view` do tipo; cada bloco da busca exige o `.view` do recurso (DM9)                                                                                                                          | Defeito (acesso além da permissão do recurso, PDM10)                                                                                                                  | integração com o preset Limpeza: `GET /os/csv` → 403; busca sem o bloco de OS                                                                                                                                                                   |
| XM9  | Tipo e prioridade da OS, status do local, ids de setor/categoria/equipamento/responsável aceitos como vieram; número da OS sem novo sorteio na colisão; limites das colunas derrubam o pedido com o erro genérico                                                                                                            | Contrato Zod: ENUM conferido (422 "Dados inválidos."), ids conferidos na unidade (422 "Setor não encontrado." etc.), novo sorteio do número (até 5), tetos das colunas com mensagem (tabela abaixo)                      | Defeito (PDM12, PDM13) e a regra "todo limite que derruba o pedido vira teto explícito"                                                                               | integração: tipo `xyz` → 422 sem gravar; setor de outra unidade → 422                                                                                                                                                                           |
| XM10 | Editar OS com equipamento não ativo (ou responsável sem permissão) **apagava o vínculo**; editar local QR com setor inativo apagava o setor (até a U7, 23/12/2026)                                                                                                                                                           | O valor atual entra na lista do formulário, marcado, e é mantido ao salvar                                                                                                                                               | Defeito (perda de dado, PDM1), corrigido também no PHP de produção em 23/12/2026 (U7): PHP e app agora concordam                                                      | e2e: equipamento em manutenção com OS → editar a OS → o vínculo continua; integração: `PUT` sem mudar o equipamento mantém; no PHP, `php-manutencao-vinculos` (U7)                                                                              |
| XM11 | Excluir OS não devolve as peças ao estoque                                                                                                                                                                                                                                                                                   | Devolve, numa transação, com a movimentação de entrada (DM5)                                                                                                                                                             | Defeito (PDM2)                                                                                                                                                        | integração: OS com 2 peças → excluir → saldo volta e há a movimentação                                                                                                                                                                          |
| XM12 | Listas por `created_at DESC` (ou por data) sem desempate                                                                                                                                                                                                                                                                     | Desempate pelo id (mais novo primeiro)                                                                                                                                                                                   | Técnica (paginação estável; PDM18)                                                                                                                                    | integração: 25 OS no mesmo segundo → as duas páginas sem repetir nem pular                                                                                                                                                                      |
| XM13 | `LIKE %texto%` sem escapar `%` e `_`                                                                                                                                                                                                                                                                                         | Escapados (`\%`, `\_`): procuram o caractere                                                                                                                                                                             | Defeito (PDM17)                                                                                                                                                       | integração: buscar `50%` não traz tudo                                                                                                                                                                                                          |
| XM14 | Foto recusada (tipo ou tamanho) some em silêncio: a OS é gravada sem ela                                                                                                                                                                                                                                                     | A OS é gravada sem ela (paridade) e a resposta traz o aviso extra de MA66                                                                                                                                                | Tela (a pessoa precisa saber)                                                                                                                                         | integração: `.bmp` → OS criada, `fotoRecusada: true`, sem arquivo                                                                                                                                                                               |
| XM15 | Links das notificações mostrados crus (absolutos ou relativos)                                                                                                                                                                                                                                                               | Destino traduzido (o link cru não sai do servidor)                                                                                                                                                                       | Segurança (núcleo, XN5)                                                                                                                                               | integração do núcleo                                                                                                                                                                                                                            |
| XM16 | `format=json` das notificações do módulo                                                                                                                                                                                                                                                                                     | Não existe (o sino do núcleo é o único poller)                                                                                                                                                                           | Técnica                                                                                                                                                               | —                                                                                                                                                                                                                                               |
| XM17 | Busca: 2 "caracteres" contados em bytes (`strlen`)                                                                                                                                                                                                                                                                           | 2 caracteres de verdade                                                                                                                                                                                                  | Defeito menor (PDM16)                                                                                                                                                 | unitário                                                                                                                                                                                                                                        |
| XM18 | Busca: os dígitos de **qualquer** texto vão para o `LIKE` do código (`OS-2026` acha equipamentos com 2026 no código)                                                                                                                                                                                                         | Os dígitos só procuram o código quando o texto é só dígitos, espaços, pontos e traços                                                                                                                                    | Defeito (PDM16)                                                                                                                                                       | integração: buscar `OS-2026` não traz equipamento                                                                                                                                                                                               |
| XM19 | "Gerar Link Anônimo" repetido troca o token e o link já entregue para de valer                                                                                                                                                                                                                                               | Gera só se não houver; o segundo pedido devolve o existente                                                                                                                                                              | Defeito (PDM20; a tela nem oferece o botão quando há token)                                                                                                           | integração: dois POST → o mesmo token                                                                                                                                                                                                           |
| XM20 | Local QR: status sem conferência; nome vazio na edição ignorado em silêncio                                                                                                                                                                                                                                                  | Status no ENUM; nome vazio → 422 "Nome do local é obrigatório."                                                                                                                                                          | Defeito (PDM15)                                                                                                                                                       | integração                                                                                                                                                                                                                                      |
| XM21 | Desativar equipamento, editar ou excluir local, editar OS com id inexistente (ou de outra unidade) respondem sucesso (e a edição da OS grava auditoria e histórico de uma OS que não existe); trocar o status de uma OS de outra unidade não muda a OS, mas grava a auditoria `status_change` e o histórico **nela** (PDM26) | 404 com o texto do PHP ("Equipamento não encontrado.", "OS não encontrada.", "Local não encontrado."); a troca de status de OS de outra unidade ou inexistente também é 404, sem histórico nem auditoria                 | Defeito (PDM14, PDM26)                                                                                                                                                | integração (`manutencao-revisao3` fid1-07: OS de outra unidade e id inexistente → 404 sem gravar, sem histórico e sem `status_change`)                                                                                                          |
| XM22 | A tela da OS mostra o formulário de edição a quem só tem `service_orders.view` (o envio dá 403)                                                                                                                                                                                                                              | Os mesmos dados só para leitura (`readOnly` nos campos de texto: o Tab chega a eles e o teclado rola o texto longo; as listas desabilitadas), sem "Salvar Alterações" (web2-05)                                          | Tela (nega por padrão)                                                                                                                                                | e2e com o preset Visualizador                                                                                                                                                                                                                   |
| XM23 | Botões CSV e Imprimir a quem não tem `export.view`                                                                                                                                                                                                                                                                           | Só a quem pode (MA97)                                                                                                                                                                                                    | Tela                                                                                                                                                                  | e2e                                                                                                                                                                                                                                             |
| XM24 | Etiqueta de equipamento sem código: o GET grava um                                                                                                                                                                                                                                                                           | Fica de fora com o aviso (MA54)                                                                                                                                                                                          | XM1                                                                                                                                                                   | integração                                                                                                                                                                                                                                      |
| XM25 | O selo de não lidas da tela de notificações conta só as que cabem nas 100 da lista (para em 100)                                                                                                                                                                                                                             | Conta todas as não lidas do módulo                                                                                                                                                                                       | PDM23                                                                                                                                                                 | integração (`manutencao-revisao3` fid1-05: 101 não lidas → lista com 100, selo com todas)                                                                                                                                                       |
| XM28 | Status fora dos 5 na troca de status: só redireciona, sem aviso e sem gravar                                                                                                                                                                                                                                                 | 422 "Dados inválidos." sem gravar                                                                                                                                                                                        | Resposta explícita                                                                                                                                                    | integração (`manutencao-revisao3` fid1-07: `xyz`, `closed`, `OPEN` e vazio → 422 sem gravar nem histórico)                                                                                                                                      |
| XM29 | Data zero (`0000-00-00`, mês ou dia `00`) nas datas do equipamento e das OS: o `strtotime` lê como 30/11/-0001 e o histórico mostra MTBF, MTTR e disponibilidade absurdos (PDM24)                                                                                                                                            | A data zero conta como ausente, como a coluna NULL (`DATA_ZERO` em `historico.ts`)                                                                                                                                       | Correção do defeito (fid2-02)                                                                                                                                         | diferencial `manutencao-fluxos` ("data zero": o app com a data zero = o PHP com a coluna NULL)                                                                                                                                                  |
| XM30 | O histórico do equipamento traz todas as OS, peças, status, calibrações e planos                                                                                                                                                                                                                                             | Totais (custo, MTBF, MTTR, disponibilidade) de todas as OS, lidas em páginas por chave; listas e linha do tempo com os 500 primeiros na ordem do PHP e os `omitidos` na tela                                             | Carga (carga2-01)                                                                                                                                                     | integração `manutencao-revisao2` ("carga2-01")                                                                                                                                                                                                  |
| XM31 | Limpeza e chamado pelo QR do local gravam no histórico da OS o usuário da sessão (`$_SESSION['user_id']`/`user_name` no `addOsHistory`, `M/config.php:115-121`) quando o navegador que leu o QR tem login no PHP; sem sessão, usuário nulo e "Sistema"                                                                       | Sempre usuário nulo e "Sistema": o contexto público não lê a sessão (nem a do app, que viria no mesmo navegador)                                                                                                         | Técnica e privacidade: a página pública não depende de sessão (DM3); o pedido é do local, não de quem o tocou, e o mesmo QR lido com ou sem login dá o mesmo registro | integração (`manutencao-revisao3` fid1-06: limpeza e chamado com o cookie de sessão de um gestor → histórico com usuário nulo e "Sistema", sem auditoria)                                                                                       |
| XM32 | Editar equipamento sem código (campo em branco) gera um código sem nova tentativa: a colisão da chave única dá o erro genérico (`M/pages/equipment.php:90-104`)                                                                                                                                                              | Repete na colisão como a criação (MA46), até 5 vezes                                                                                                                                                                     | Defeito (corrida rara entre dois cadastros)                                                                                                                           | leitura do código (`rotasEquipamentos.ts`, a mesma `comCodigoNovo` da criação)                                                                                                                                                                  |

(XM26 e XM27 ficaram sem uso.)

**XM33 — tema da marca (junção da etapa 4, 24/12/2026):** com a Aparência no
app, as telas do módulo e as páginas públicas do QR (`body.man-publico`)
seguem o tema claro, escuro ou automático da marca. As públicas do PHP
(`qr_scan.php`) carregam só o Bootstrap e o `style.css` do módulo e ficam
sempre claras; no app, a folha da marca vale para todas as páginas, e o
fundo, o texto, os cartões e a linha do rastreio passam aos tokens do tema
(com o valor do PHP como reserva). Para nenhum texto ficar abaixo de 4,5:1
no escuro: os selos `badge-<valor>` e o botão primário das públicas tomam o
texto pela luminância do fundo (cor relativa, como a camada de contraste da
Aparência); o cabeçalho de coluna das tabelas, o link do histórico, da
notificação e da paginação puxam para o texto do tema; a notificação não
lida usa o fundo suave da primária; o cabeçalho branco do cartão público vai
à superfície do tema. Prova: `e2e/aparencia-juncao.spec.ts` (8 telas do módulo e 3 públicas
em claro, escuro e automático com o aparelho escuro).

**Tetos das colunas (XM9)** — o PHP não confere e, com o `sql_mode` estrito
do VPS, o `INSERT`/`UPDATE` falha e a tela mostra o erro genérico:

| Campo                                                  | Teto no app                        | Mensagem (422)                                              |
| ------------------------------------------------------ | ---------------------------------- | ----------------------------------------------------------- |
| nome do equipamento                                    | 200 caracteres                     | "O nome do equipamento pode ter até 200 caracteres."        |
| código patrimonial / fabricante / modelo / nº de série | 50 / 150 / 150 / 100               | "<Campo> pode ter até N caracteres."                        |
| vida útil (anos)                                       | 0 a 65 535 (0 = vazio, como o PHP) | "Vida útil inválida."                                       |
| título da OS                                           | 255 caracteres                     | "O título pode ter até 255 caracteres."                     |
| horas de trabalho / custo por hora                     | 0 a 9 999,99 / 0 a 99 999 999,99   | "Horas de trabalho inválidas." / "Custo por hora inválido." |
| descrição, observação, solução, motivo (TEXT)          | 65 535 bytes                       | "<Campo> é longo demais."                                   |
| nome do setor / categoria                              | 150 caracteres                     | "O nome pode ter até 150 caracteres."                       |
| nome do local QR                                       | 200 caracteres                     | "O nome do local pode ter até 200 caracteres."              |
| título do chamado público                              | 255 caracteres                     | "O título pode ter até 255 caracteres."                     |

---

## 6. Defeitos do PHP achados

| #     | Defeito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Reprodução                                                                                                                                                                                                                                                                            | No app                                                                       |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| PDM1  | **Editar uma OS apaga o vínculo com o equipamento que não está `active`** (em manutenção, quebrado, inativo — justamente o equipamento que tem OS aberta), e com o responsável que perdeu `service_orders.edit` ou foi desligado: o seletor só lista equipamentos ativos e usuários atribuíveis (`M/pages/service_orders.php:268-281,329-342`), o navegador manda "Nenhum" e o `UPDATE` grava nulo. A OS some do histórico, do custo e do MTBF do equipamento. O mesmo no local QR com setor inativo (`M/pages/qr_locations.php:63-65,172`). **Perda de dado em produção.** Corrigido no PHP de produção em 23/12/2026 pela correção urgente U7 (`docs/correcoes-legado.md`): as listas da OS, do local QR e do checklist trazem o valor atual, marcado, e o mantêm ao salvar; PHP e app agora concordam (XM10). | Reproduzido em 22/12/2026 no banco de testes: equipamento 2 em `maintenance`, OS 1 ligada a ele; a tela de edição da OS 1 não tem `<option value="2">`; o envio do formulário como o navegador o faz (`equipment_id=` vazio) deixou `man_service_orders.equipment_id = NULL`.         | XM10                                                                         |
| PDM2  | Excluir OS não devolve as peças ao estoque: a cascata apaga `man_os_parts` e o saldo descontado fica descontado, sem movimentação (`M/pages/service_orders.php:160-172`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | leitura do código; o plano (§3.8, MAN3) já o listava                                                                                                                                                                                                                                  | XM11, DM5                                                                    |
| PDM3  | Peças sem transação: confere o saldo e desconta depois (duas requisições levam o saldo a negativo); a OS informada não é conferida na unidade (peça baixada numa OS de outra unidade, ou falha da chave estrangeira com a OS inexistente, depois da conferência de saldo) (`M/pages/service_orders.php:183-247`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | leitura do código                                                                                                                                                                                                                                                                     | XM3                                                                          |
| PDM4  | Excluir OS apaga o histórico pelo `os_id` sem conferir a unidade antes do `DELETE` da OS (`M/pages/service_orders.php:164`): um id de OS de outra unidade perde o histórico e fica com a OS.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | leitura do código (unidade única hoje: sem efeito na produção)                                                                                                                                                                                                                        | a cascata da OS, na unidade                                                  |
| PDM5  | Foto da OS (pode mostrar paciente) em pasta pública, sem login (`M/config.php:26-28`, `M/pages/service_orders.php:36-38`, `M/pages/qr_scan.php:97-99`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | o plano já o listava; o nome é aleatório (12 hex) mas a pasta é servida                                                                                                                                                                                                               | XM4, DM4                                                                     |
| PDM6  | Rastreamento público mostra o nome de quem mexeu na OS; nenhum código gera o `tracking_token` (`M/pages/track_os.php:269-283`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | leitura do código e `grep tracking_token` (só a leitura e a migração do legado)                                                                                                                                                                                                       | XM6, DM3                                                                     |
| PDM7  | Formulário público sem CSRF, sem limite de taxa e com upload de 5 MB (`M/pages/qr_scan.php:45-126`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | o plano já o listava                                                                                                                                                                                                                                                                  | XM5                                                                          |
| PDM8  | Chamado de manutenção aberto pelo QR **não avisa ninguém** (só a limpeza chama `manNotifyManagers`, `M/pages/qr_scan.php:67-76`): fica na lista até alguém olhar.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | leitura do código                                                                                                                                                                                                                                                                     | paridade, DM10                                                               |
| PDM9  | GET com efeito: códigos na lista, no histórico e na etiqueta; avisos na tela de notificações (MA32, MA48, MA54, MA87).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | leitura do código                                                                                                                                                                                                                                                                     | XM1                                                                          |
| PDM10 | Exportação e busca além da permissão do recurso (o preset Limpeza baixa todas as OS com o nome dos responsáveis; a busca mostra peças e técnicos a quem não tem `stock.view`/`technicians.view`) (`M/export.php:16`, `M/pages/search.php:73`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | leitura do código e do catálogo                                                                                                                                                                                                                                                       | XM8                                                                          |
| PDM11 | CSV sem neutralizar fórmulas (`M/export.php:38-44`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | uma OS com título `=HIPERLINK("x";"y")` vira fórmula no Excel                                                                                                                                                                                                                         | XM7                                                                          |
| PDM12 | Tipo e prioridade da OS não conferidos (`M/pages/service_orders.php:20-21,60-61`): com o `sql_mode` estrito, valor fora do ENUM dá o erro genérico; sem ele, grava `''`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | leitura do código                                                                                                                                                                                                                                                                     | XM9                                                                          |
| PDM13 | Setor, categoria, equipamento e responsável não conferidos na unidade nem na existência (`M/pages/equipment.php:42-43`, `M/pages/service_orders.php:22-23`): id de outra unidade é aceito; id inexistente esbarra na chave estrangeira e dá o erro genérico.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | leitura do código                                                                                                                                                                                                                                                                     | XM9                                                                          |
| PDM14 | Ações sobre id inexistente respondem sucesso: desativar equipamento, editar e excluir local; editar OS grava auditoria e histórico (este falha pela chave estrangeira, em silêncio) de uma OS que não existe (`M/pages/equipment.php:112-126`, `M/pages/qr_locations.php:28-50`, `M/pages/service_orders.php:56-108`). A troca de status com id de outra unidade é PDM26.                                                                                                                                                                                                                                                                                                                                                                                                                                        | leitura do código                                                                                                                                                                                                                                                                     | XM21                                                                         |
| PDM15 | Local QR: status sem conferência (`M/pages/qr_locations.php:34`); nome vazio na edição não grava nem avisa (`:35`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | leitura do código                                                                                                                                                                                                                                                                     | XM20                                                                         |
| PDM16 | Busca: os dígitos de qualquer texto procuram o código de identificação (`M/pages/search.php:85-88`, `M/pages/equipment.php:335-336`); o mínimo de 2 caracteres conta bytes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | buscar `OS-2026` traz equipamentos cujo código contém 2026                                                                                                                                                                                                                            | XM17, XM18                                                                   |
| PDM17 | `LIKE` sem escapar `%` e `_` nas buscas e filtros.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | buscar `%` traz tudo                                                                                                                                                                                                                                                                  | XM13                                                                         |
| PDM18 | Listas sem desempate (`created_at DESC`): com várias linhas no mesmo segundo (OS da rotina, importação), a paginação repete ou pula linhas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | leitura do código (o mesmo de PD20 em Documentos)                                                                                                                                                                                                                                     | XM12                                                                         |
| PDM19 | Foto substituída ou de OS excluída fica no disco, órfã (`M/pages/service_orders.php:91-94,160-172`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | leitura do código                                                                                                                                                                                                                                                                     | paridade (fica para a limpeza de órfãos, decisão do núcleo §4.5 do plano)    |
| PDM20 | "Gerar Link Anônimo" repetido (POST forjado ou duas abas) troca o token e invalida o link já entregue, sem auditoria (`M/pages/service_orders.php:174-181`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | leitura do código                                                                                                                                                                                                                                                                     | XM19                                                                         |
| PDM21 | O logo da etiqueta sai com a URL duplicada (`core_url(Branding::logoUrl())` em `M/pages/equipment_label.php`: `logoUrl()` já é absoluta, e o `core_url` antepõe a base de novo → `https://host/https://host/uploads/...`), e a etiqueta impressa sai sem logo. Reprodução: Aparência com logo, abrir `?page=equipment&action=label&id=<id>` e ver o `src` do `<img class="logo">`. O app monta a URL certa (raiz antiga + caminho de `brand.logo`).                                                                                                                                                                                                                                                                                                                                                              |
| PDM22 | O e-mail dos avisos da rotina sai pelo `mail()` nativo mesmo com o e-mail **desligado** na Administração (`settings` `mail.enabled = 0`): o `sendMail()` do módulo (`M/config.php:381-422`) não consulta a configuração do núcleo, que só o `Mailer` respeita. Num servidor com `sendmail` configurado, a rotina manda e-mail que a TI desligou.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Banco do ambiente de testes (que grava `mail.enabled = 0`): `php cron.php --module=manutencao` com um `sendmail_path` de teste recebeu 2 mensagens (o aviso de estoque baixo do fusível, uma por gestor com e-mail) — `manutencao-rotina-semeado.test.ts` (achado da etapa Integrar). | a parte (b) enfileira na fila do núcleo, que respeita a configuração (MA105) |
| PDM23 | O selo de não lidas da tela de notificações do módulo conta só as notificações que cabem nas 100 da lista (`M/pages/notifications.php:118-122`): com mais de 100 não lidas, o selo para em 100.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 101 notificações não lidas para a mesma pessoa; o selo mostra 100.                                                                                                                                                                                                                    | XM25 (rodada 1, fid1-05)                                                     |
| PDM24 | Data zero nas datas do equipamento ou das OS (`0000-00-00`, `2020-00-10`, possível com o `sql_mode` sem `NO_ZERO_DATE`): o `strtotime()` do histórico lê como 30/11/-0001 e sai MTBF de milhares de anos, disponibilidade "desde 30/11/-0001" e totais sem sentido (`M/pages/equipment.php`, histórico).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `UPDATE man_equipment SET installation_date = '0000-00-00'` num equipamento com OS e abrir o histórico no PHP; o diferencial `manutencao-fluxos` ("data zero") compara as duas páginas.                                                                                               | XM29: conta como ausente (fid2-02)                                           |
| PDM25 | O status da lista de OS submete o formulário no `onchange` do seletor (`M/pages/service_orders.php`, lista): com o teclado, a primeira seta já grava o status seguinte (com histórico e as datas de início e conclusão) e o foco volta ao topo da página (WCAG 3.2.2).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Lista de OS, Tab até o seletor de status de uma linha e seta para baixo: a página recarrega com o status trocado.                                                                                                                                                                     | XMW9: "Aplicar" (web2-04)                                                    |
| PDM26 | Trocar o status de uma OS **de outra unidade** (`M/pages/service_orders.php:110-157`, `change_status`): o `UPDATE ... WHERE id = ? AND hospital_id = ?` não pega nenhuma linha, mas o código segue e grava a auditoria `status_change` ("Status: <status>") e o histórico "Status alterado" na OS da outra unidade, e mostra "Status atualizado!". Com id inexistente, a auditoria é gravada e o histórico falha pela chave estrangeira, em silêncio. Reprodução: com sessão na unidade 1 e `service_orders.edit`, `POST page=service-orders&action=change_status` com `id` de uma OS da unidade 2 e `status=completed` → a OS não muda; `man_os_history` ganha a linha nela e `audit_log` a `status_change`.                                                                                                    | leitura do código (a mesma conta do PDM14)                                                                                                                                                                                                                                            | XM21                                                                         |

Nenhum destes tem correção no PHP nesta frente (o PHP é só leitura); o
PDM21 foi achado na etapa API, o PDM22 na etapa Integrar, o PDM23 na revisão
1, o PDM24 e o PDM25 na revisão 2 e o PDM26 na correção das correções
(nenhum é de segurança, LGPD ou perda de dado; o PDM26 só aparece com mais de
uma unidade, e a produção tem uma). Observação sem efeito em tela: o
`formatDate()` (`M/config.php:299-307`) com uma data sem hora e um formato
com hora (`H:i`) escreve a hora do relógio (o `createFromFormat('Y-m-d')`
preenche o que falta com o agora); nenhuma tela usa essa combinação, e o
diferencial só compara as que existem. O
**PDM1** era perda de dado em produção e foi corrigido no PHP em 23/12/2026
(U7: o valor atual entra nas listas do formulário, como o app faz). Para as
OS que perderam o vínculo antes, valem a consulta e o script da U7
(`sql/consultas/manutencao-vinculos-perdidos-producao.sql`,
`scripts/manutencao-vinculos-perdidos.php`); a da §13 (item 4) é a primeira
versão dela.

---

## 7. Testes

As regras do §20 de Documentos e do §13 do piloto valem desde o primeiro
dia: **começar pelo diferencial contra o PHP** (o PHP é a especificação
executável: `apps/api/test/diferencial`, `harness.php`, `ServidorPhp`,
config de teste do PHP em `apps/api/test/apoio/config-teste.php`),
**comparar o mesmo gesto** da pessoa, **ler só as colunas que a tela
mostra** e **todo limite do PHP que derruba só o pedido vira teto
explícito**. Nenhum teste novo de interoperação "PHP vivo atendendo junto"
(plano §6, item 10).

### 7.1 Diferenciais contra o PHP (funções)

Pelo `harness.php` (o PHP de verdade, `M/config.php` incluído com o núcleo
de teste), em lote:

| Alvo                                                                | Corpus                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Compara                                       |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `man_asset_code_normalize/check_digit/valid/format`                 | 10 000 códigos sorteados (com e sem DV certo), com espaços, traços, pontos, letras, vazio, 11 e 13 dígitos, `0000 0000 0000`                                                                                                                                                                                                                                                                                                                                  | o retorno, igual                              |
| `man_barcode_code128_values/bars/svg`                               | os 12 dígitos de 2 000 códigos; dígitos em quantidade ímpar (1 a 25); ASCII 32–127 (todos os caracteres, um por vez e misturados); vazio e caractere fora (erro); alturas 0, 9, 10, 40, 33, 120; com e sem texto                                                                                                                                                                                                                                              | o texto SVG **byte a byte** (e o erro)        |
| `man_qr_matrix/svg`                                                 | as URLs de etiqueta (MA43) com 2 000 códigos e três raízes; as dos locais e dos links anônimos; textos de 1 a 2 331 bytes que cruzam **todas as 40 versões**; UTF-8; um caso por máscara vencedora (0–7); tamanhos 0, 16, 160, 400; dado vazio (erro) e acima da capacidade (erro)                                                                                                                                                                            | a matriz e o texto SVG **byte a byte**        |
| `generateOsNumber`                                                  | 1 000 números com o relógio fixo                                                                                                                                                                                                                                                                                                                                                                                                                              | o formato (`^OS-\d{8}-[0-9A-F]{4}$`) e a data |
| `manDataValida`, `formatDate`                                       | o corpus do D11 (`tests/caracterizacao`) e datas com hora, vazias, `0000-00-00`, texto                                                                                                                                                                                                                                                                                                                                                                        | o retorno                                     |
| `paginationLinks`                                                   | página atual de −1 a 252 × última de 0 a 250 (o HTML do PHP lido em itens: páginas, a atual e as reticências), contra `itensDaPaginacao` de `packages/shared` — a mesma função que a tela usa                                                                                                                                                                                                                                                                 | a lista de números e reticências              |
| totais do histórico (custo, parado, MTBF, disponibilidade, duração) | 150 equipamentos sorteados (semente fixa) com OS, horas × valor que caem em meio centavo, peças e calibrações, paradas na hora repetida e na hora que não existiu do horário de verão antigo de São Paulo, sem relógio fixo (as datas são todas passadas), no PHP 8.4; compara os textos da página de histórico do PHP (custo e composição, parado, disponibilidade, MTBF, falhas, "desde", número e custo de cada OS) com o JSON do app formatado como o PHP | os valores formatados como a tela mostra      |
| CSV das OS (`export.php`)                                           | uma unidade isolada com 12 OS de títulos especiais (`;`, aspas, quebra de linha, tabulação, `=1+1`, `-5 graus`, `+55`, `@`, acentos, custo alto, a hora que não existiu): os bytes do PHP 8.4 × `GET /os/csv` com `Buffer.compare` (XM7)                                                                                                                                                                                                                      |

Os três últimos estão em `test/diferencial/manutencao-totais.test.ts`
(precisam do PHP 8.4: `PHP84_BIN` ou `/opt/php84/bin/php`).

O gerador do QR e do Code 128 só é aceito quando todos os casos batem; uma
diferença de penalidade muda a máscara e o desenho inteiro, e o leitor do
celular continuaria lendo — por isso a comparação é da matriz, não da
leitura. Um decodificador independente (§11) confere também que os QR do app
são lidos.

### 7.2 Fluxos (efeitos no banco) com o mesmo gesto

Em duas cópias do mesmo banco semeado (`scripts/ambiente-testes.php` mais os
casos de cada teste), o mesmo gesto pelo PHP (`ClientePhp`, formulário com
CSRF, como o navegador manda) e pela API; comparadas as linhas de cada
tabela tocada (sem ids, números sorteados e horários, normalizados) e a
auditoria (`action`, `entity`, `entity_id`, `details`, `module`):

- equipamento: criar com código informado e automático, editar (código
  igual, trocado, em branco num equipamento sem código), desativar;
  validações e mensagens de MA35;
- setores e categorias: criar, editar, excluir livre e em uso (MA23–MA27);
- OS: criar (com e sem foto, com equipamento e responsável), editar, cada
  transição de status (tempos e parada nas corretivas), assinatura (válida,
  grande demais, sem o prefixo), link anônimo, peça (adicionar, somar,
  insuficiente, remover), excluir (divergência XM11 conferida à parte: o
  saldo e a movimentação);
- QR do local: limpeza (OS, histórico e as notificações de quem tem
  `service_orders.edit`, com o link no formato antigo) e chamado com e sem
  foto; local inativo; token inexistente;
- notificações do módulo: marcar uma, marcar todas, limpar lidas (só da
  pessoa e do módulo);
- as telas de leitura comparadas pelo que mostram: a lista e o histórico do
  equipamento, a lista e a tela da OS, a busca, a consulta anônima e o
  rastreamento (menos os nomes, XM6), o CSV (byte a byte menos os campos
  neutralizados, XM7) e a impressão (HTML normalizado), a página de
  etiquetas (HTML normalizado, com a mesma paleta), a busca por código (o
  destino e as mensagens);
- a rotina, passo 5: numa cópia com equipamentos sem código e nada para os
  passos 1–4, o `cron.php --module=manutencao` do PHP e o
  `manutencao-rotina` do app atribuem a mesma quantidade (com o teto de 5 000
  e o "Restam"), todos válidos e únicos.

### 7.3 Integração (API)

- Permissões: cada rota com e sem a sua chave (nega por padrão), cada um
  dos 5 presets contra a tabela de §3.1; o admin global; módulo desativado
  (404); quem só tem `export.view` (XM8).
- CSRF: recusa audita `csrf_rejected` nas rotas do módulo e não na
  configuração (MA11).
- Nenhum GET grava (XM1): contagem de linhas de `man_equipment`,
  `notifications` e `audit_log` igual antes e depois de cada GET.
- Transações e corridas (XM3): duas baixas simultâneas da última unidade;
  falha no meio da criação pelo QR não deixa OS sem histórico.
- Tetos (XM9, XM7, MA84): cada coluna da tabela de §5; CSV com 20 001 OS;
  foto de 6 MB (413 sem ler o resto); 501 ids nas etiquetas.
- Arquivos (XM4): foto nova na raiz privada com o token antigo; foto antiga
  lida da pública; download sem sessão (401), sem permissão (403), com os
  cabeçalhos do núcleo.
- Públicas (XM5, XM6): limites por IP e por local (Redis com prefixo
  aleatório do teste, apagado no fim); mesma resposta para token vazio,
  com outros caracteres, inexistente e de local inativo; nenhum nome no
  rastreamento; nada de sessão nem auditoria.
- Tradutor (MA101): uma linha por padrão, com e sem os parâmetros, nas três
  formas de link (relativo, `/index.php`, absoluto de outro e do mesmo host);
  nenhum destino fora do domínio.
- LGPD: nos logs do Node e no journal da tarefa, nenhum nome, título de OS,
  descrição, e-mail ou token (como os testes do `logSeguro`).

### 7.4 E2E (Playwright, build de produção, `--workers=2`)

Os casos do roteiro dos testadores reescritos para o app, mantendo os
códigos: **MAN-04** (lista, filtros e cadastro), **MAN-05** (datas com ano
errado), **MAN-06** (etiquetas e busca por código), **MAN-07** (lista,
filtros e nova OS), **MAN-08** (status pela lista), **MAN-09** (editar, peça e
estoque insuficiente — o saldo é conferido pela API até a parte b portar o
Estoque), **MAN-10** (data prevista com ano errado), **MAN-22** (link anônimo
numa janela sem sessão), **MAN-23** (exportar e imprimir), **MAN-24** (só QR
Codes e Notificações nesta parte), **MAN-25** (configurações do módulo: o
Gestor vê só Categorias; o admin, as duas abas), **MAN-26** (sem acesso),
**MAN-27** (celular). Novos: o QR do local no celular (limpeza e chamado com
foto), a etiqueta lida por quem não está logado (endereço antigo → login →
histórico), o PDM1 (OS de equipamento em manutenção editada sem perder o
vínculo), a foto aberta só com login, o duplo clique em "Criar OS" e em
"Limpeza".

### 7.5 Leitura de um banco gravado pelo PHP

Um banco semeado pelo PHP (os gestos de §7.2 feitos pela tela do PHP,
congelado) é lido pelo app sem PHP vivo (plano §7.5): notificações com link
relativo e absoluto traduzidas, foto antiga na pasta pública aberta pelo
app, OS do QR com os textos sem acento, equipamentos com código gravado
pelo PHP, histórico com o "Sistema".

---

## 8. Colunas que o módulo lê e grava

Para o levantamento único de privilégios da etapa 11 (plano §5). "L" =
lida, "G" = gravada; `—` = a coluna existe e o app **não** usa nesta parte
(não ler é a regra: §2, item 8 do plano).

| Tabela                       | Lê                                                                                                                                                                                                                                                                                                                                                                                              | Grava                                                                                                                                                                                                                                                                                                   | Não usa                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `man_hospitals`              | `id`, `name` (páginas públicas)                                                                                                                                                                                                                                                                                                                                                                 | —                                                                                                                                                                                                                                                                                                       | o resto                                                                         |
| `man_sectors`                | `id`, `hospital_id`, `name`, `description`, `status`                                                                                                                                                                                                                                                                                                                                            | INSERT (`hospital_id`, `name`, `description`); UPDATE (`name`, `description`, `status`); DELETE                                                                                                                                                                                                         | `created_at`                                                                    |
| `man_equipment_categories`   | `id`, `hospital_id`, `name`, `description`                                                                                                                                                                                                                                                                                                                                                      | INSERT (`hospital_id`, `name`, `description`); UPDATE (`name`, `description`); DELETE                                                                                                                                                                                                                   | `created_at`                                                                    |
| `man_equipment`              | `id`, `hospital_id`, `sector_id`, `category_id`, `code`, `asset_code`, `name`, `manufacturer`, `model`, `serial_number`, `acquisition_date`, `installation_date`, `useful_life_years`, `deactivation_date`, `deactivation_reason`, `criticality`, `status`, `description`, `created_at`                                                                                                         | INSERT (as de cima menos `id`, `deactivation_*`, `created_at`, mais `qr_token`); UPDATE (os campos do formulário e `asset_code`); UPDATE (`status`, `deactivation_date`, `deactivation_reason`); UPDATE (`asset_code`, só onde vazio)                                                                   | `qr_token` (só gravado), `updated_at`                                           |
| `man_service_orders`         | `id`, `hospital_id`, `equipment_id`, `os_number`, `type`, `priority`, `status`, `title`, `description`, `solution`, `observation`, `photo_path`, `signature_data`, `assigned_to`, `created_by`, `scheduled_date`, `started_at`, `completed_at`, `downtime_start`, `downtime_end`, `labor_hours`, `labor_cost_per_hour`, `cost`, `anonymous_token`, `tracking_token`, `created_at`, `updated_at` | INSERT (`hospital_id`, `equipment_id`, `os_number`, `type`, `priority`, `status`, `title`, `description`, `observation`, `photo_path`, `assigned_to`, `created_by`, `scheduled_date`, `anonymous_token`, `created_at`); UPDATE (edição, status com tempos, `signature_data`, `anonymous_token`); DELETE | `estimated_hours`, `actual_hours`, `checklist_template_id`, `checklist_checked` |
| `man_os_history`             | `id`, `os_id`, `user_name`, `action`, `details`, `created_at`                                                                                                                                                                                                                                                                                                                                   | INSERT (`os_id`, `user_id`, `user_name`, `action`, `details`); DELETE pela cascata da OS                                                                                                                                                                                                                | `user_id` (só gravado)                                                          |
| `man_os_parts`               | `id`, `os_id`, `part_id`, `quantity`, `unit_cost`, `created_at`                                                                                                                                                                                                                                                                                                                                 | INSERT (`os_id`, `part_id`, `quantity`, `unit_cost`); UPDATE (`quantity`, `unit_cost`); DELETE                                                                                                                                                                                                          | —                                                                               |
| `man_parts`                  | `id`, `hospital_id`, `code`, `name`, `quantity`, `min_quantity`, `unit_cost`, `status`                                                                                                                                                                                                                                                                                                          | UPDATE (`quantity`)                                                                                                                                                                                                                                                                                     | o resto (Estoque é da parte b)                                                  |
| `man_stock_movements`        | —                                                                                                                                                                                                                                                                                                                                                                                               | INSERT (`hospital_id`, `part_id`, `type`, `quantity`, `reason`, `created_by`)                                                                                                                                                                                                                           | —                                                                               |
| `man_technicians`            | `id`, `hospital_id`, `name`, `specialty`, `status` (busca)                                                                                                                                                                                                                                                                                                                                      | —                                                                                                                                                                                                                                                                                                       | o resto (parte b)                                                               |
| `man_qr_locations`           | `id`, `hospital_id`, `sector_id`, `name`, `description`, `token`, `status`                                                                                                                                                                                                                                                                                                                      | INSERT (`hospital_id`, `sector_id`, `name`, `description`, `token`); UPDATE (`name`, `sector_id`, `description`, `status`); DELETE                                                                                                                                                                      | `created_at`                                                                    |
| `man_maintenance_plans`      | `id`, `hospital_id`, `equipment_id`, `title`, `frequency`, `next_date`, `last_executed`, `status`, `created_at` (histórico e destaque de MA87)                                                                                                                                                                                                                                                  | —                                                                                                                                                                                                                                                                                                       | `description` (parte b)                                                         |
| `man_equipment_calibrations` | `id`, `hospital_id`, `equipment_id`, `calibration_date`, `next_date`, `result`, `responsible_body`, `responsible_person`, `cost` (histórico)                                                                                                                                                                                                                                                    | —                                                                                                                                                                                                                                                                                                       | o resto (parte b; o PHP lê `certificate_path` no histórico e não mostra)        |
| `notifications` (núcleo)     | as colunas do núcleo                                                                                                                                                                                                                                                                                                                                                                            | pelo `notificar`; UPDATE `read_at`; DELETE das lidas da pessoa no módulo                                                                                                                                                                                                                                | —                                                                               |
| `users` (núcleo)             | `id`, `name`, `active` (selects e nomes nas telas internas)                                                                                                                                                                                                                                                                                                                                     | —                                                                                                                                                                                                                                                                                                       | `email` só na parte (b) (o e-mail da rotina)                                    |
| `audit_log`, `settings`      | pelo núcleo                                                                                                                                                                                                                                                                                                                                                                                     | pelo núcleo (auditoria; registro da tarefa)                                                                                                                                                                                                                                                             | —                                                                               |

O app nunca grava `updated_at` (o banco grava, pelo `ON UPDATE`), como o
PHP. O usuário do banco do Node **não** precisa de `DELETE` em
`man_os_history` nem em `man_os_parts` da OS excluída (a cascata é do
banco), mas precisa de `DELETE` em `man_os_parts` (remover a peça) e em
`man_service_orders`.

---

## 9. Contratos Zod

`packages/shared/src/manutencao/`, exportados pelo `@unificar/shared` como o
namespace `Manutencao` (vários nomes coincidem com os de Documentos):

| Arquivo           | Conteúdo                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalogo.ts`     | `PERMISSOES_MANUTENCAO` (os 19 recursos, MA2) e `PRESETS_MANUTENCAO` (MA3) — a **fonte** do catálogo, conferida contra o `module.php` exportado; os ENUMs do banco (criticidade, status do equipamento, tipo, prioridade e status da OS, status do setor e do local, resultado da calibração, frequência) com os rótulos de MA33, MA52, MA53, MA59 e MA82                                                                               |
| `codigo.ts`       | `normalizarCodigo`, `digitoVerificador`, `codigoValido`, `formatarCodigo` (MA39–MA40), puras                                                                                                                                                                                                                                                                                                                                            |
| `comum.ts`        | a coleta com a semântica do PHP (`textoAparado`, `textoOuNulo` — vazio **e "0"** viram nulo, como o `?: null` —, `IdOuNulo`, `inteiroComoPhp`, `DecimalOuNulo`/`floatPhp`, `enumComPadrao`), `dataDigitadaValida` e `DataDigitada` (MA14), `DataBanco`, `DataHoraBanco`, `ParamId`, `ParamPecaDaOs`, `PaginaPedida`, `Paginacao`, `TipoAviso`, `MensagemResposta`, `ErroValidacaoManutencao`, `OpcaoSelect`, `Token` (`[a-f0-9]{1,64}`) |
| `mensagens.ts`    | `MENSAGENS_MANUTENCAO` (avisos, erros, confirmações, com os textos novos do app marcados) e `TEXTOS_GRAVADOS_MANUTENCAO` (histórico da OS, OS do QR sem acento, notificação da limpeza com o link antigo, movimentações, detalhes da auditoria, assunto do e-mail)                                                                                                                                                                      |
| `equipamentos.ts` | `FiltroEquipamentos`, `LinhaEquipamento`, `ListaEquipamentosResposta`, `OpcoesEquipamento`, `EquipamentoEntrada`, `EquipamentoEmEdicao`, `GravacaoEquipamentoResposta`, `DesativacaoEntrada`, `BuscaPorCodigo`, `BuscaPorCodigoResposta`, `CodigoGarantidoResposta`, `LoteDeCodigosResposta`, `HistoricoEquipamento`, `ConsultaEtiquetas`                                                                                               |
| `os.ts`           | `FiltroOs`, `LinhaOs`, `ListaOsResposta`, `ConsultaOpcoesOs`, `OpcoesOs`, `OsEntrada`, `OsEdicaoEntrada`, `GravacaoOsResposta`, `DetalheOs`, `MudancaStatusEntrada`, `PecaNaOsEntrada`, `AssinaturaEntrada`, `LinkAnonimoResposta`                                                                                                                                                                                                      |
| `locais.ts`       | `LocalQr`, `ListaLocaisQrResposta`, `LocalQrEntrada`, `LocalQrEdicaoEntrada`, `CriacaoLocalQrResposta`                                                                                                                                                                                                                                                                                                                                  |
| `publico.ts`      | `ConsultaToken`, `LocalPublico`, `PedidoLimpezaEntrada`, `ChamadoPublicoEntrada`, `PedidoPublicoResposta`, `OsAnonima`, `OsRastreada` (sem nomes)                                                                                                                                                                                                                                                                                       |
| `notificacoes.ts` | `NotificacoesDoModulo` (itens do núcleo e os destaques de MA87)                                                                                                                                                                                                                                                                                                                                                                         |
| `busca.ts`        | `ConsultaBusca`, `BuscaResposta`                                                                                                                                                                                                                                                                                                                                                                                                        |
| `configuracao.ts` | `SetorConfig`, `ListaSetoresResposta`, `SetorEntrada`, `SetorEdicaoEntrada`, `CategoriaConfig`, `ListaCategoriasResposta`, `CategoriaEntrada`                                                                                                                                                                                                                                                                                           |

Regras dos contratos: as entradas reproduzem a coleta do PHP (aparar, vazio
→ nulo, `(int)` → 0 → nulo, ENUM com o padrão do PHP onde o PHP corrige e
recusa onde o PHP falharia, XM9) e os tetos de §5; as respostas levam só as
colunas que a tela mostra; datas como o banco devolve (texto em -03:00). Os
contratos de entrada de texto livre põem só uma barreira de abuso no tamanho:
as regras com mensagem (obrigatório, data, tetos das colunas) ficam no
servidor, na ordem do PHP, porque a primeira que falha é a que a tela mostra.
Onde o PHP falharia no banco (tipo e prioridade da OS, status do local) o
contrato recusa (XM9, XM20). O catálogo (`PERMISSOES_MANUTENCAO`,
`PRESETS_MANUTENCAO`) é conferido contra o `CATALOGO.manutencao` gerado do
`module.php` (`packages/shared/test/manutencao.test.ts`); trocar a fonte do
gerador para o TS é da etapa API. O mesmo teste traz vetores do Luhn tirados
do PHP e o que cada contrato aceita, recusa e completa.

---

## 10. Schema Drizzle

`packages/db/src/schema/manutencao.ts`, escrito à mão a partir do
information_schema de um banco recém-criado (`sql/modules/manutencao.sql` +
migração 007) e conferido por `test/schema-confere.test.ts` (colunas, tipos,
nulidade, padrões, índices — inclusive os que o MariaDB cria para as chaves
estrangeiras, `fk_man_sm_user`, `fk_man_tech_user`, `fk_man_qr_sector`,
`fk_man_calib_user` — e chaves estrangeiras com as regras; conferido em
22/12/2026 num banco criado por `scripts/banco-local.php --recriar`, 126
verificações):

`man_hospitals`, `man_sectors`, `man_equipment_categories`, `man_equipment`,
`man_service_orders`, `man_os_history`, `man_parts`, `man_os_parts`,
`man_stock_movements`, `man_technicians`, `man_qr_locations`,
`man_maintenance_plans`, `man_equipment_calibrations`.

As regras que contam: `ON DELETE CASCADE` de `man_os_history` e
`man_os_parts` (saem com a OS), `RESTRICT` de `man_os_parts.part_id` (peça
usada não sai), `SET NULL` de `equipment_id`, `sector_id`, `category_id`,
`assigned_to` e `created_by`, a chave única de `asset_code`
(`uk_man_equipment_asset_code`), de `os_number` (`uk_man_os_number`) e de
`token` (`uk_man_qr_token`). O `ON UPDATE CURRENT_TIMESTAMP` de `updated_at`
fica de fora do Drizzle de propósito (o banco grava; o app nunca grava a
coluna). As tabelas da parte (b) (`man_cleaning_*`, `man_inspection_*`,
`man_os_checklists`, `man_os_attachments`) entram com ela.

---

## 11. Dependências

Nenhuma dependência nova nesta parte: o QR e o Code 128 são geradores
próprios (a paridade byte a byte com o PHP exige o mesmo algoritmo, inclusive
a penalidade das máscaras, e nenhuma biblioteca garante isso). Para o teste
de leitura independente do QR (§7.1), a etapa API avalia um decodificador
só de desenvolvimento (candidato: `jsqr`, licença Apache-2.0), com versão
exata publicada há mais de duas semanas; se a rede recusar, o teste fica com
a comparação de matriz contra o PHP, que já é suficiente para a paridade.

**Resultado (fechamento):** nenhuma dependência nova em toda a parte (a) —
nenhum `package.json` nem o `pnpm-lock.yaml` mudou no branch. O `jsqr` não
entrou: a comparação do SVG byte a byte contra o PHP nas 40 versões e nas 8
máscaras (`manutencao-codigos`) cobre a paridade; a leitura por um celular
de verdade fica com os testadores (MAN-28 do roteiro).

---

## 12. Encaixe da parte (b)

A parte (b) acrescenta, sem reescrever o que está acima:

- **Requisitos** a partir de **MA201** (Painel, preventivas com a
  reivindicação atômica e o D1/D9, calibração, calendário, estoque e técnicos,
  limpeza e inspeções, indicadores, mapa de calor, ANVISA, a rotina passos
  1–4 com a deduplicação por usuário × tipo × título × link × dia e o
  e-mail por notificação nova, a auditoria `cron_run`, as exportações de
  calibração e limpeza de MA96); divergências a partir de **XM101**;
  defeitos a partir de **PDM101**; decisões a partir de **DM101**.
- **Itens de menu** nas posições de MA6 (o filtro do diferencial do menu
  perde as chaves que forem portadas).
- **Destinos do tradutor** das páginas da parte (b) no lugar do
  `exato: false` de MA101 (com `calibration&status=overdue|due_soon`,
  `stock&action=edit&id`, `maintenance`, `cleaning&action=plans|record`,
  `inspections&action=routes|execute`, `calendar&month`, `heatmap&period`).
- **Passos 1–4** no comando `manutencao-rotina`, **antes** do passo 5, na
  ordem do PHP, com o diferencial da rotina inteira numa cópia do mesmo
  banco (mesmas OS, mesmas notificações, mesmas marcas, mesmos e-mails na
  fila) e as decisões pendentes do plano (§3.8 MAN4: a próxima data a partir
  de hoje no cron e da data do plano no botão; DM1 sobre o aviso de plano
  atrasado).
- **Os goldens** `manutencao.json` e as 86 saídas do D1 no
  `calcNextDate`.
- **Tabelas** novas no schema e na lista do `schema-confere`.

---

## 13. Pendências e riscos

1. **Mudanças pequenas no núcleo** que a etapa API faz neste branch, cada
   uma com teste e com "núcleo" no commit (feitas; a lista completa das
   mudanças no núcleo, com as das revisões, está em §16.10 e §16.12): (a) `config.perm` com lista
   "todas" (§3.1); (b) `auditarRecusaDeCsrf` no contexto autenticado (MA11);
   (c) a raiz privada no perfil `manutencao` do serviço de arquivos, com a
   leitura dupla (privada, depois pública) e o mesmo token (DM4).
2. **Nginx da virada** (etapa 11): negar `/uploads/manutencao/os_photos/`
   (DM4) e mandar `/index.php?m=manutencao&page=qr-scan|anonymous-os|track-os`
   ao tradutor sem exigir sessão (MA103).
3. **Contagem de e-mails na produção** (DM2) — consulta somente leitura,
   só contagens, para o dono:

       SELECT
         (SELECT COUNT(*) FROM man_parts WHERE status = 'active' AND quantity <= min_quantity) AS pecas_baixas,
         (SELECT COUNT(*) FROM (SELECT equipment_id, MAX(next_date) m FROM man_equipment_calibrations GROUP BY equipment_id) t
           WHERE m <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)) AS equipamentos_calibracao_30d,
         (SELECT COUNT(*) FROM man_maintenance_plans WHERE status = 'active' AND next_date IS NOT NULL
           AND next_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)) AS planos_nos_proximos_30d;

   O número de destinatários por chave (U) sai da tela de permissões da
   Administração ou, no ensaio, do `usuariosCom` do app.

4. **PDM1 na produção** (desde a U7, de 23/12/2026, a consulta oficial é a
   `sql/consultas/manutencao-vinculos-perdidos-producao.sql`; esta foi a
   primeira versão) — consulta somente leitura das OS **candidatas** a
   ter perdido o equipamento (sem equipamento, já editadas, não criadas
   pelo QR — essas nascem sem equipamento), só ids e números, para a manutenção conferir à mão (o PHP não
   guarda o equipamento anterior, então não há como recuperar sozinho):

       SELECT so.id, so.os_number
         FROM man_service_orders so
        WHERE so.equipment_id IS NULL
          AND EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id AND h.action = 'OS editada')
          AND NOT EXISTS (SELECT 1 FROM man_os_history h WHERE h.os_id = so.id
                           AND h.action IN ('Criacao via QR Code', 'Solicitacao de limpeza via QR'))
        ORDER BY so.id;

5. **Raiz dos endereços antigos**: hoje sai do `APP_URL` + `LEGACY_URL`;
   quando o `LEGACY_URL` mudar de papel (plano §6, item 19), criar uma
   variável própria.
6. **Roteiro dos testadores**: reescrever MAN-04 a MAN-10 e MAN-22 a MAN-27
   para o app no fechamento desta parte (plano §7.3), mantendo os códigos;
   MAN-01 a MAN-03 e MAN-11 a MAN-21 na parte (b). (Feito na etapa
   Integrar: `docs/roteiro-manutencao.md`, §16.3.)
7. **Anonimizador**: nenhuma tabela nova nesta parte; as colunas
   `photo_path`, `signature_data`, `anonymous_token`, `tracking_token` e
   `man_os_history.user_name` já estão classificadas em
   `scripts/anonimizar-copia.php`.
8. **Privilégios do Node**: as 13 tabelas de §10 entraram em
   `deploy/vps/mariadb/webapp-privilegios.txt` com `-` (nenhum privilégio)
   na especificação; a etapa API trocou cada `-` pelas colunas de §8 (GRANT
   por coluna, com `UPDATE(photo_path)` acrescentado na revisão — carga1-01),
   e o `usuario-do-banco.test.ts` roda a parte (a) inteira com esse usuário
   (§14).
9. **Risco**: o gerador do QR é o ponto de maior custo de fidelidade (40
   versões × 8 máscaras); o corpus de §7.1 cobre todas as versões e todas as
   máscaras vencedoras antes de qualquer tela usar o gerador. (Coberto:
   `manutencao-codigos`, §14.)

---

## 14. Estado no servidor (etapa API, 7a)

O lado servidor de **MA1–MA105** está feito, salvo o que é só tela
(etapa web) e o que a própria especificação deixa de fora (MA88, MA96).
Código em `apps/api/src/modulos/manutencao/` (rotas por recurso, `codigos`,
`historico`, `etiquetas`, `csv`, `avisos`, `fotos`, `enderecosAntigos`,
`tarefas`) e `packages/shared/src/manutencao/codigos.ts` (Code 128 e QR).

| Requisitos        | Servidor                                                                                                                                                                                                                                        | Onde                                                                     | Testes                                                                                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MA1–MA5, MA7–MA11 | feito                                                                                                                                                                                                                                           | `modulo.ts`, `rotas.ts`; núcleo: `perm { todas }`, `auditarRecusaDeCsrf` | `manutencao-rotas` (matriz das 41 rotas × 5 presets, admin e sem nada; CSRF; módulo desligado), `shared/manutencao.test.ts` (catálogo TS = export do PHP) |
| MA6               | feito (o menu do `defineModule`)                                                                                                                                                                                                                | `modulo.ts`                                                              | `manutencao-tradutor` (menu × closure do PHP, presets e conjuntos parciais)                                                                               |
| MA12–MA13         | feito: o aviso do PHP vai em `mensagem` (textos em `MENSAGENS_MANUTENCAO`); confirmar é da tela                                                                                                                                                 | rotas                                                                    | `manutencao-fluxos` (aviso do PHP = `mensagem`)                                                                                                           |
| MA14–MA16         | feito                                                                                                                                                                                                                                           | `comum.ts`, shared                                                       | `manutencao-codigos` (data digitada, formatDate, número da OS e o dia de São Paulo)                                                                       |
| MA17–MA18         | feito                                                                                                                                                                                                                                           | `rotasOs.ts`, `rotasPublicas.ts`, `avisos.ts`                            | `manutencao-fluxos`, `manutencao-rotas`                                                                                                                   |
| MA19, MA105       | nada sai nesta parte; `notificarComEmail` (fila do núcleo, um e-mail por pessoa por aviso, DM2) fica pronto para a parte (b)                                                                                                                    | `avisos.ts`                                                              | —                                                                                                                                                         |
| MA20–MA21         | feito (paginação estável XM12; links no formato antigo, DM7)                                                                                                                                                                                    | `comum.ts`                                                               | `manutencao-rotas`; diferencial `manutencao-totais` (`paginationLinks`)                                                                                   |
| MA22–MA28         | API feita; a tela da Administração é da web                                                                                                                                                                                                     | `rotasConfiguracao.ts`                                                   | `manutencao-rotas`, `manutencao-fluxos` (setor e categoria PHP × app)                                                                                     |
| MA29–MA38         | API feita (lista, filtros, opções, cadastro, edição, desativação); o formulário de edição reaberto vem do banco (web1-01); os filtros da lista ficam no seletor com as opções atrasadas (web1-03); a edição sem código repete na colisão (XM32) | `rotasEquipamentos.ts`                                                   | `manutencao-rotas`, `manutencao-fluxos` (criação e edição cruzadas, linha a linha)                                                                        |
| MA39–MA46         | feito                                                                                                                                                                                                                                           | `codigos.ts`, `tarefas.ts`                                               | `manutencao-codigos` (Luhn, 10 mil), `manutencao-rotina` (cópias do banco)                                                                                |
| MA47–MA53         | feito, sem gravar no GET (XM1); totais conferidos contra o PHP 8.4 (fid1-03, §16.12)                                                                                                                                                            | `rotasEquipamentos.ts`, `historico.ts`                                   | `manutencao-rotas`; diferencial `manutencao-totais` (totais do histórico)                                                                                 |
| MA54–MA58         | feito                                                                                                                                                                                                                                           | `etiquetas.ts`, `shared/manutencao/codigos.ts`                           | `manutencao-codigos` (Code 128 e QR byte a byte: ASCII 32–126, 40 versões, 8 máscaras, UTF-8), `manutencao-rotas` (CSP, teto de 500, ordem)               |
| MA59–MA75         | API feita; os cartões (MA69, MA72) e a tela da OS são da web, com os dados do detalhe                                                                                                                                                           | `rotasOs.ts`, `fotos.ts`                                                 | `manutencao-rotas` (foto na raiz privada, corrida da última unidade, devolução ao excluir), `manutencao-fluxos` (OS, status, peças linha a linha)         |
| MA76–MA77         | feito                                                                                                                                                                                                                                           | `rotasDiversas.ts`                                                       | `manutencao-rotas`                                                                                                                                        |
| MA78–MA84         | feito; cookie do aparelho assinado e teto da rede isenta (seg3-01); o "Registrado!" com o foco e a região viva (web1-07); o autor no histórico é sempre "Sistema" (XM31)                                                                        | `rotasPublicas.ts`                                                       | `manutencao-rotas` (mesma resposta, limites, sem nomes), `manutencao-fluxos` (limpeza pelo QR sem login)                                                  |
| MA85–MA87         | feito; MA87 sem gravar: destaques (DM1)                                                                                                                                                                                                         | `rotasDiversas.ts`, `avisos.ts`                                          | `manutencao-rotas`                                                                                                                                        |
| MA88              | não portado (o sino do núcleo é o único poller, NC13)                                                                                                                                                                                           | —                                                                        | —                                                                                                                                                         |
| MA89              | tela (gancho do núcleo)                                                                                                                                                                                                                         | —                                                                        | —                                                                                                                                                         |
| MA90–MA91         | API feita; a tela é da web                                                                                                                                                                                                                      | `rotasDiversas.ts`                                                       | `manutencao-rotas`                                                                                                                                        |
| MA92–MA95, MA97   | feito (`perm { todas }`, teto `MAN_CSV_MAX_LINHAS` → 413); os botões são da web; o CSV byte a byte igual ao do PHP 8.4 fora dos campos neutralizados (fid1-08)                                                                                  | `rotasOs.ts`, `csv.ts`                                                   | `manutencao-rotas`                                                                                                                                        |
| MA96              | parte (b)                                                                                                                                                                                                                                       | —                                                                        | —                                                                                                                                                         |
| MA98              | feito (as mesmas linhas de `audit_log`)                                                                                                                                                                                                         | rotas                                                                    | `manutencao-fluxos`                                                                                                                                       |
| MA99, MA104       | feito: passo 5 da rotina; timer `unificar-tarefa@manutencao-rotina.timer` (:05)                                                                                                                                                                 | `tarefas.ts`                                                             | `manutencao-rotina`, `implantacao.test.ts`                                                                                                                |
| MA100–MA103       | feito                                                                                                                                                                                                                                           | `enderecosAntigos.ts`                                                    | `manutencao-tradutor` (casos, links da rotina, 3 000 entradas sorteadas: nada fora do domínio)                                                            |

**Decisões tomadas por padrão (a confirmar pelo dono; fáceis de trocar):**
DM1 nenhum GET grava (planos atrasados e peças abaixo do mínimo só em
destaque); DM2 um e-mail por pessoa por aviso — nesta parte nenhum sai, e a
contagem esperada fica a de gestores com e-mail por aviso; DM3 o
rastreamento funciona sem nomes, e **nenhum código gera o
`tracking_token`** (como no PHP); DM4 foto da OS só com login, na raiz
privada — sem `STORAGE_DIR` a foto é recusada (`fotoRecusada`) e a OS é
gravada sem ela; DM5 excluir a OS devolve as peças ao estoque, com a
movimentação de entrada.

**Ajustes de XM feitos nesta etapa:** status, assinatura e remover peça em
OS inexistente → 404 (XM21 estendido); a edição que gera código repete como
a criação (XM32); status fora da lista → 422 "Dados inválidos." (XM28).

**Banco:** as 13 tabelas `man_*` têm GRANT por coluna em
`deploy/vps/mariadb/webapp-privilegios.txt`; o `usuario-do-banco.test.ts`
roda a parte (a) inteira com esse usuário (configuração, equipamentos,
códigos, OS, peças, públicas, busca, CSV, notificações e a rotina) e
confere que apagar equipamento, ler `qr_token` e cadastrar peça são
recusados.

**Configuração nova:** `RATE_LIMIT_MAN_PUBLICO_IP` (10 por 10 min),
`RATE_LIMIT_MAN_PUBLICO_LOCAL` (60 por hora), `MAN_CSV_MAX_LINHAS` (20 000),
no `.env.example` e no `webapp.env.modelo` (as da saída isenta e do teto da
rede isenta, na §3.6).

**Pendências para a implantação (etapa 11):** `STORAGE_DIR` no
`webapp.env.modelo` com a pasta `uploads/manutencao` gravável pelo Node
(`ReadWritePaths` da unit) e o Nginx negando `/uploads/manutencao/os_photos/`
(as fotos antigas continuam lá até a cópia para a raiz privada).

---

## 15. Estado na web (etapa web, 7a)

As telas da parte (a) estão no app, com o mesmo desenho e o mesmo fluxo do
PHP, conferidas lado a lado com o PHP rodando no mesmo banco (1280 px e
390 px: lista, histórico, edição e busca por código do equipamento; lista e
tela da OS; locais com QR; notificações; busca; setores e categorias da
Administração; QR do local, consulta anônima e rastreamento). Nenhuma tela
mostra erro no console, violação de CSP nem rolagem lateral em 390 px (a
violação de `script-src` do `eval` do Zod — o compilador dos esquemas, que o
Zod testa e cai fora em silêncio — não aparecia no console e passou até a
revisão 2: o app agora liga o modo sem `eval` e o vigia dos e2e conta os
eventos `securitypolicyviolation`, web2-06, §16.10); o
service worker continua sem guardar `/api` nem downloads (a regra é do
núcleo e não mudou). Código:

- `apps/web/src/paginas/manutencao/` — `comum.tsx` (área do módulo: módulo
  desligado → 404; sem acesso → 403 "Você não tem acesso a este módulo.
  Solicite ao administrador."; a entrada leva ao primeiro item do menu; o
  aviso do sistema operacional de MA89), `Equipamentos.tsx`,
  `BuscaPorCodigo.tsx`, `HistoricoEquipamento.tsx`, `EditarEquipamento.tsx`,
  `ListaOs.tsx`, `TelaOs.tsx`, `LocaisQr.tsx`, `Notificacoes.tsx`,
  `Busca.tsx`;
- `apps/web/src/paginas/admin/manutencao/Configuracao.tsx` — o painel do
  módulo na Administração (abas Setores e Categorias, cada uma pela sua
  chave);
- `apps/web/src/paginas/publico/Manutencao.tsx` — as três páginas sem
  sessão (`/publico/manutencao/local`, `/os`, `/rastrear`), com a marca
  `man-publico`;
- rotas em `main.tsx`; menu e painel em `menus.ts`; cartão da Visão geral
  da Administração; estilos na seção Manutenção de `estilos/telas.css`.

Toda tela tem os estados de carregando, erro (com "Tentar de novo") e
vazio; os filtros moram no endereço (voltar desfaz o último filtro); as
tabelas viram cartões em 390 px (`data-rotulo`); o menu do módulo é um
diálogo no celular ("Menu do módulo"); janelas com foco preso, Esc fecha e o
foco volta ao botão que abriu.

| Requisitos      | Na web                                                                                                                                                                                                                                                                                                                                                                                              | Tela                                        | E2E                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------- |
| MA1–MA6         | feito: cartão no Início e no topo, menu lateral filtrado pelo `.view` de cada item (o mesmo do `defineModule`), 404 com o módulo desligado, 403 sem acesso                                                                                                                                                                                                                                          | `comum.tsx`, `menus.ts`                     | `manutencao-acesso` (menu de 5 perfis, MAN-26) |
| MA7–MA10        | feito: a entrada `/manutencao` leva ao primeiro item que a pessoa alcança (o Painel é da parte b); endereço desconhecido dentro do módulo, à entrada                                                                                                                                                                                                                                                | `comum.tsx`                                 | `manutencao-acesso`                            |
| MA11–MA13       | feito: CSRF do cliente; o aviso do servidor (`mensagem`) no topo da tela seguinte; as confirmações com o texto exato do PHP                                                                                                                                                                                                                                                                         | todas                                       | todos                                          |
| MA14–MA16       | feito: campos de data com `min`/`max` (ano de 4 dígitos, até 2100) e a recusa do servidor mostrada no formulário                                                                                                                                                                                                                                                                                    | equipamento, OS                             | MAN-05, MAN-10                                 |
| MA17–MA21       | feito (servidor); paginação com o desempate do servidor                                                                                                                                                                                                                                                                                                                                             | listas                                      | MAN-07                                         |
| MA22–MA28       | feito: abas Setores (`sectors.*`) e Categorias (`categories.*`); excluir em uso fica desabilitado com o motivo no nome do botão                                                                                                                                                                                                                                                                     | `Configuracao.tsx`                          | MAN-25                                         |
| MA29–MA38       | feito: lista com filtros, "Novo Equipamento" (janela), edição, "Desativar" com motivo                                                                                                                                                                                                                                                                                                               | `Equipamentos.tsx`, `EditarEquipamento.tsx` | MAN-04, MAN-05, desativar                      |
| MA39–MA46       | feito: "Gerar códigos agora" na lista (quem edita) e "Gerar código" no histórico (quem vê), DM6                                                                                                                                                                                                                                                                                                     | lista, histórico                            | DM6                                            |
| MA47            | feito; o código com letras (patrimônio, série) não perde as letras ao digitar (web1-05)                                                                                                                                                                                                                                                                                                             | `BuscaPorCodigo.tsx`                        | MAN-06                                         |
| MA48–MA53       | feito; totais conferidos contra o PHP 8.4 com meio centavo e as horas do horário de verão (fid1-03)                                                                                                                                                                                                                                                                                                 | `HistoricoEquipamento.tsx`                  | MAN-04, etiqueta sem sessão                    |
| MA54–MA58       | feito: seleção na lista (marcar todos com estado intermediário) e a página de etiquetas do servidor numa aba                                                                                                                                                                                                                                                                                        | `Equipamentos.tsx`                          | MAN-06                                         |
| MA59–MA68       | feito: lista com filtros e busca, status na própria lista, "Nova OS" (janela, com foto), tela da OS; quem só lê vê os dados sem campos editáveis (XM22); a OS reaberta não começa do cache (web1-02); a Nova OS avisa o equipamento que não está ativo (web1-06); Esc e clique fora perguntam antes de descartar o que foi digitado (web1-04); status de OS de outra unidade → 404 (fid1-07, PDM26) | `ListaOs.tsx`, `TelaOs.tsx`                 | MAN-07, MAN-08, MAN-09, MAN-10, XM22, PDM1     |
| MA69–MA72       | feito: peças da OS com o saldo de cada uma, estoque insuficiente avisado, remover; resumo de custos                                                                                                                                                                                                                                                                                                 | `TelaOs.tsx`                                | MAN-09, DM5                                    |
| MA73–MA75       | feito: assinatura em canvas (mouse, toque e caneta), link anônimo (formato antigo, DM7), histórico da OS                                                                                                                                                                                                                                                                                            | `TelaOs.tsx`                                | MAN-22                                         |
| MA76–MA77       | feito: cadastro, edição, exclusão e "Copiar link"; quem só vê não tem os botões                                                                                                                                                                                                                                                                                                                     | `LocaisQr.tsx`                              | MAN-24 (QR Codes)                              |
| MA78–MA84       | feito: QR do local (limpeza com um toque e chamado com foto), consulta anônima e rastreamento sem nomes (DM3); token inválido, inexistente ou de local desativado dão a mesma tela                                                                                                                                                                                                                  | `publico/Manutencao.tsx`                    | `manutencao-publico`                           |
| MA85–MA87       | feito: contagem de não lidas, "Marcar como lida", "Limpar lidas", o quadro "Atenção" só em destaque (DM1); o link antigo abre a tela do app                                                                                                                                                                                                                                                         | `Notificacoes.tsx`                          | MAN-24 (Notificações)                          |
| MA88            | não portado (o sino do núcleo é o único poller, NC13)                                                                                                                                                                                                                                                                                                                                               | —                                           | —                                              |
| MA89            | feito: nas telas do módulo, com a permissão do navegador já concedida, cada novidade do sino vira notificação do sistema (o sino publica as novidades em `notificacoes.ts`; nenhuma tela pede a permissão)                                                                                                                                                                                          | `comum.tsx`, `Sino.tsx`                     | —                                              |
| MA90–MA91       | feito                                                                                                                                                                                                                                                                                                                                                                                               | `Busca.tsx`                                 | busca do módulo                                |
| MA92–MA95, MA97 | feito: "CSV" e "Imprimir" só a quem tem `export.view` e `service_orders.view`                                                                                                                                                                                                                                                                                                                       | `ListaOs.tsx`                               | MAN-23                                         |
| MA96            | parte (b)                                                                                                                                                                                                                                                                                                                                                                                           | —                                           | —                                              |
| MA98–MA105      | servidor (§14); a web não grava auditoria por conta própria                                                                                                                                                                                                                                                                                                                                         | —                                           | —                                              |

**Decisões tomadas por padrão (padrão a confirmar pelo dono; cada uma num
ponto só do código, §4):** DM1 — nenhum GET grava: a tela de notificações
mostra planos atrasados e peças abaixo do mínimo só como destaque; DM2 — um
e-mail por usuário por alerta (servidor; a web não manda e-mail); DM3 — o
rastreamento público não mostra nome de pessoa, e nenhum código gera o
token; DM4 — a foto da OS só abre com login (a tela lê a foto com a sessão e
a mostra numa janela; nunca de pasta pública); DM5 — excluir a OS devolve as
peças ao estoque.

**Divergências da web (além das de §5):**

| #     | PHP                                                                               | App                                                                                                                                                                                                                       |
| ----- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XMW1  | "Abrir foto" abre a imagem numa aba                                               | Abre a janela "Foto da OS <número>" com a imagem lida com a sessão (a CSP do app não carrega imagem de `/api`, e a aba crua esbarra na CSP da resposta, `default-src 'none'`); falha → "Não foi possível abrir a foto."   |
| XMW2  | Tabelas largas rolam de lado no celular                                           | Em 390 px as tabelas viram cartões (rótulo e valor), sem rolagem lateral                                                                                                                                                  |
| XMW3  | Paginação sem o estilo do Bootstrap                                               | A paginação do app (mesmas páginas e tamanho)                                                                                                                                                                             |
| XMW4  | Na busca por código o menu destaca "Equipamentos"                                 | Destaca "Buscar por código" (a tela tem item próprio no menu)                                                                                                                                                             |
| XMW5  | Rótulo da assinatura ao lado do quadro                                            | Rótulo em cima do quadro (cabe em 390 px)                                                                                                                                                                                 |
| XMW6  | Módulo sem acesso e módulo desligado no mesmo `index.php`                         | Ordem do app (a mesma de Documentos): desligado → 404; sem acesso → 403 com o texto do PHP                                                                                                                                |
| XMW7  | A página abre e o navegador deixa o foco no campo `autofocus`                     | O shell, que leva o foco ao título depois de cada navegação, mantém o foco que a tela já pôs num campo (só anuncia o título) — a busca por código fica pronta para o leitor                                               |
| XMW8  | Equipamento sem código não existe na lista (o GET dá o código)                    | Sem código (DM6), a coluna Identificação mostra o travessão da Busca no link do histórico, em vez de um link vazio, sem nome nem área de toque (achado da etapa Integrar, §16.7)                                          |
| XMW9  | O status da lista grava no `onchange` do seletor (PDM25)                          | O seletor não grava; o botão "Aplicar" ao lado grava, e o resultado aparece na linha, com o foco (web2-04)                                                                                                                |
| XMW10 | Cada envio recarrega a página inteira                                             | A OS aberta em duas abas: o que a outra gravou aparece nos campos que a pessoa não mexeu; nos que ela mexeu, fica o texto dela e a tela avisa "alterada em outra tela" antes de salvar por cima (web2-01)                 |
| XMW11 | O aviso da ação aparece no topo da página recarregada                             | O resultado da peça, da assinatura e do link aparece no cartão da ação, com o foco, e só sai na próxima ação ou no "Fechar"; o erro da Nova OS recebe o foco na janela; o aviso global de erro não some sozinho (web2-02) |
| XMW12 | Erro ao abrir o QR do local é sempre "QR Code inválido" (o PHP só erra por token) | Só o 404 é "QR Code inválido"; sem rede, 500 ou 429 mostram "Não foi possível carregar" e "Tentar de novo", e a página tenta sozinha quando a rede volta (web2-03)                                                        |

**Mudança pequena no shell (núcleo da web):** `componentes/Shell.tsx` mantém
o foco que a tela já pôs num campo (XMW7) e mostra a marca do módulo no
painel da Manutenção na Administração, como no de Documentos;
`componentes/Janela.tsx` ganhou `tamanho="lg"` e `icone`; `notificacoes.ts`
publica as novidades do sino (`ouvirNovidades`) para o MA89.

**Fora do módulo, achado ao fechar o e2e:** no formulário de Documentos
(`paginas/documentos/Formulario.tsx`, web-12), o foco no estado do envio do
arquivo saía de um `requestAnimationFrame` disparado depois da leitura de um
byte do arquivo (web-11, com `await`); sob carga o quadro rodava antes de o
estado existir na tela e o foco ficava no `<body>` (o leitor de tela não
anunciava o envio). Agora o foco vem num efeito, depois do commit; o e2e
web-12 (`documentos-correcoes2.spec.ts`) é o teste.

**Endereços que saem do sistema (DM7):** o link anônimo, o "Copiar link"
dos locais e o QR das etiquetas continuam no formato antigo
(`<raiz>/index.php?m=manutencao&page=...`). O Node ainda não atende
`/index.php`: o tradutor desse endereço é do N15 (outra etapa); até lá quem
atende é o PHP, e o e2e MAN-22 abre o mesmo link no app
(`/app/publico/manutencao/os?token=`) e no PHP.

**E2E** (`apps/web/e2e/manutencao-*.spec.ts`, build de produção; 28
casos, na faixa `manutencao` do `playwright.config.ts`, que com
`--workers=2` corre ao lado da faixa das specs anteriores, cada uma com um
worker), com as contas `e2e_man_gestor`, `e2e_man_tecnico`,
`e2e_man_limpeza`, `e2e_man_visualizador` (os presets do módulo) e
`e2e_man_so_qr` (só `qr_locations.*` e `notifications.view`), além do admin e
da conta sem acesso, criadas pelo `e2e/preparar.ts`; os dados fictícios do
módulo (setores, categorias, equipamentos com código, peças, OS, locais,
notificação) vêm de `e2e/apoio/manutencao.ts`:

- `manutencao-equipamentos`: MAN-04 (filtros, cadastro digitando, voltar e
  reabrir), MAN-05 (datas com ano errado no navegador e no servidor), MAN-06
  (duas marcadas, etiquetas, colar o código na busca), etiqueta lida sem
  sessão (entrar leva ao histórico), DM6, desativar (gestor sim; técnico sem
  botão e 403);
- `manutencao-os`: MAN-07 (filtros, busca, "Nova OS" com foto e duplo
  clique → uma OS; a foto na raiz privada), MAN-08, MAN-09 (editar, voltar e
  reabrir, peça e estoque insuficiente), MAN-10, MAN-22, MAN-23 (CSV e
  Imprimir; a Limpeza sem os dois), DM4 (janela da foto; 401 sem sessão;
  arquivo que não é imagem → OS gravada sem foto, com o aviso), PDM1, DM5,
  XM22;
- `manutencao-acesso`: menu de cada perfil, MAN-24 (QR Codes: criar,
  copiar, editar, excluir; Notificações: link antigo, "Atenção" sem gravar,
  marcar e limpar), busca do módulo, MAN-25, MAN-26;
- `manutencao-publico` (390 px): limpeza com toque duplo → uma OS e o
  técnico avisado, chamado com foto sem login, local desativado e token
  inválido, DM3;
- `manutencao-celular`: MAN-27 (11 telas sem rolagem lateral, menu pelo ☰,
  OS criada e status trocado com toque, busca por código) e a "Nova OS" só
  com o teclado.

No e2e, a raiz privada (`STORAGE_DIR`) é o `storage/` ao lado do `uploads/`
temporário (`playwright.config.ts`), nunca o do repositório, e o limite das
páginas públicas por IP sobe para 200 (o e2e inteiro vem de 127.0.0.1).

---

## 16. Integração (etapa Integrar, 7a)

O que a §5 do plano pede no fechamento de cada etapa, feito para a parte (a):
os endereços antigos no tradutor (§16.4), o roteiro dos testadores reescrito
e executado no banco do ambiente de testes (§16.3), as colunas lidas e
gravadas (§16.5) e a rotina no agendador com o diferencial contra o cron do
PHP (§16.2); mais as medições com volume realista (§16.6) e a rodada limpa
(§16.1).

### 16.1 Rodada limpa

`node_modules` e `dist` apagados, bancos recriados
(`scripts/banco-local.php --recriar`), `pnpm install --frozen-lockfile
--offline`, `typecheck`, `lint`, `test`, `e2e --workers=2` e
`verificar:permkeys`, pelo `pesado.sh` da máquina compartilhada:

| Passo                | Resultado                                                                                                |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| `install`            | sem rede, do lockfile                                                                                    |
| `typecheck` e `lint` | verdes (eslint sem erro; Prettier em dia)                                                                |
| `test`               | shared 95, db 126, documentos 82; api 1 184 passaram e 13 pulados (as medições, que só rodam sob pedido) |
| `e2e --workers=2`    | 175 de 175 (8,8 min)                                                                                     |
| `verificar:permkeys` | catálogo em dia (8 módulos, 248 permissões)                                                              |

Na primeira passada do `test`, dois casos de fora do módulo falharam com a
máquina carregada logo depois de um reinício: o "rede bloqueada" da Intranet
(corrigido no teste) e o caso do núcleo do `usuario-do-banco` (intermitente,
sem causa achada). Os dois estão na §16.7, itens 5 e 6. A tabela acima é da
segunda passada, depois da correção.

### 16.2 Rotina: diferencial contra o cron do PHP no banco do ambiente de testes

`test/diferencial/manutencao-rotina-semeado.test.ts` semeia um banco pelo
`scripts/ambiente-testes.php` (os 5 equipamentos do ambiente nascem sem
código; o fusível está abaixo do mínimo; os planos estão no futuro; nenhuma
calibração) e acrescenta três equipamentos de borda (código vazio num
inativo, um código inválido já gravado e um válido). Duas cópias do mesmo
banco: o `php cron.php --module=manutencao` numa (com um `sendmail_path` de
teste que só guarda a mensagem) e o comando `manutencao-rotina` do Node na
outra. Retrato por id, antes e depois, de **todas** as tabelas `man_*`,
`notifications`, `mail_queue`, `audit_log` e `settings`:

- **Passo 5 (o desta parte):** as mesmas 6 linhas de `man_equipment`, só na
  coluna `asset_code` (e no `updated_at` automático), com a mesma linha de
  saída ("Códigos de identificação atribuídos: 6."); o código inválido e o
  válido ficam como estavam; códigos válidos, únicos e sem zero à esquerda.
  Nenhuma outra tabela `man_*` muda em nenhum dos lados.
- **O que o PHP faz a mais é da parte (b), e o teste lista:** o aviso de
  estoque baixo do fusível (passo 3: uma notificação `stock_low` por gestor
  com `stock.edit`) e a auditoria `cron_run` ("os=0 calib=0 stock=1
  codes=6"); em `settings`, as marcas `cron.*` do `cron.php` (o equivalente do
  registro da execução do Node, que guarda só `{codigos, restam}`). A
  `mail_queue` não muda de nenhum lado: o PHP usa o `mail()` nativo.
- **E-mail (MA19, MA105, DM2):** para o mesmo aviso, o adaptador da parte (b)
  (`notificarComEmail`) grava as **mesmas notificações** (usuário, tipo,
  título, mensagem, link) e põe na fila do núcleo **o mesmo e-mail** que o
  `mail()` do PHP mandaria — destinatário, assunto ("[Manutenção] Estoque
  baixo: Fusível 10A", decodificado do `=?UTF-8?B?`) e corpo HTML idênticos —,
  um por gestor com e-mail. No banco do ambiente de testes: **1 aviso → 2
  notificações e 2 e-mails por dia** (o admin e o Gestor da manutenção), a
  contagem esperada da DM2 para este banco. Achado: o PHP manda esses e-mails
  mesmo com o e-mail desligado na Administração (PDM22); a fila do núcleo
  retém (`envio.ts`).
- **Executor trocado no meio (§8.5 do plano)**, numa terceira cópia com 5 003
  equipamentos sem código a mais: com o executor PHP a tarefa não faz nada
  ("executor é o PHP"); o cron do PHP atribui os primeiros 5 000, avisa e
  manda os e-mails; com o executor trocado para `node`, a tarefa termina os
  9 restantes **sem tocar nos códigos que o PHP deu**, sem notificação nem
  linha na fila; com a trava `GET_LOCK` ocupada por outra conexão, ela não
  faz nada ("já há uma execução ... em andamento"); de novo sem trava, a mesma
  linha do PHP com zero. O passo "de volta ao PHP" (o retorno R1) saiu em
  23/12/2026, com a decisão sem prazo de retorno: na contingência R2 o PHP
  volta sobre o retrato da virada, sem nada do que o Node gravou depois.

A parte (b) acrescenta os passos 1–4 e a auditoria `cron_run` a este mesmo
teste (§12): a deduplicação do aviso do dia contra as notificações gravadas
pelo PHP no mesmo dia é o que garante "nenhum envio em dobro" quando a troca
cair no meio de um dia.

### 16.3 Roteiro dos testadores no ambiente de testes

[`docs/roteiro-manutencao.md`](roteiro-manutencao.md): os casos de
`docs/roteiro-de-testes/manutencao.md` desta parte reescritos para o app, com
os mesmos códigos (MAN-04 a MAN-10, MAN-22 a MAN-27) e três casos novos da
migração total (MAN-28 o QR do local no celular, MAN-29 os endereços antigos
— o aviso gravado com o link antigo e a etiqueta lida sem sessão —, MAN-30 a
rotina disparada à mão). MAN-01 a MAN-03 e MAN-11 a MAN-21 entram com a parte
(b). Marcados com ◆ os que mudam de propósito (DM1, DM6, a configuração na
Administração).

Executado passo a passo por `apps/web/e2e-ambiente/manutencao.roteiro.ts`
(configuração `playwright.ambiente.config.ts`, a mesma das outras frentes),
só por HTTP, contra o build de produção na porta da etapa, no banco do
ambiente de testes recém-zerado, com a rotina disparada pelo comando de
verdade (`AMBIENTE_COMANDO_ROTINA`): **16 de 16**; nenhum erro de console,
nenhuma recusa de CSP, e o log da API sem nenhuma linha de aviso ou erro.
Achado e corrigido: a lista de equipamentos mostrava um link vazio na coluna
Identificação para o equipamento ainda sem código (XMW8, §16.7).

### 16.4 Endereços antigos (tradutor)

Os padrões do módulo (MA100–MA103) estão no mapa `enderecosAntigos.ts`,
registrado no `defineModule`, desde a etapa API, e não mudaram: telas
(equipamentos, busca por código, histórico, edição, etiquetas, categorias,
OS, locais, notificações, busca, exportação, a Administração), o QR das
etiquetas (`page=equipment&action=lookup&code=...`), o QR dos locais
(`page=qr-scan&token=...`), o link anônimo (`page=anonymous-os`), o
rastreamento (`page=track-os`), os links que a rotina grava em
`notifications.link` e as páginas da parte (b), que caem na entrada do módulo
com `exato: false` até a parte (b) dar o destino. Testes:
`manutencao-tradutor.test.ts` (43 casos, os links da rotina, 3 000 entradas
sorteadas sem sair do domínio, o menu contra o `module.php`) e, no ambiente de
testes, o MAN-29 (o aviso gravado pela limpeza do QR, no formato antigo, abre a
OS; o destino do QR da etiqueta pede o login e abre o histórico). A rota
pública `/index.php` que atende os endereços impressos é da etapa 11 (N15,
§8.7 do plano), sobre este mesmo mapa.

### 16.5 Colunas lidas e gravadas

A §8 foi conferida contra o código no fim desta etapa: nada mudou (esta etapa
só acrescentou testes e o travessão da XMW8). Os GRANT por coluna de
`deploy/vps/mariadb/webapp-privilegios.txt` continuam os da etapa API, e o
`usuario-do-banco.test.ts` roda a parte (a) inteira com eles.

### 16.6 Medições

`apps/api/test/integracao/manutencao-medicoes.test.ts` (só com
`MEDIR_MANUTENCAO=1`), numa cópia do banco de testes com **25 000
equipamentos** (20 000 com código, 5 000 sem), 50 setores, 30 categorias,
**60 000 OS** (20 000 da unidade, 2 000 delas de um mesmo equipamento, e 40 000
de outra unidade), 26 000 linhas de histórico e 4 000 peças usadas nas OS do
equipamento "pesado", tudo fictício. App novo pelo `fastify.inject` no mesmo
processo; PHP pelo `php -S` com `memory_limit=256M` e
`max_execution_time=120` (os da produção) e um `auto_prepend_file` que mede o
próprio pedido. Máquina compartilhada com outras frentes (4 CPUs, carga
entre 6 e 8): os tempos valem como ordem de grandeza. A tabela é da
primeira rodada completa (as etiquetas do PHP, da segunda); numa segunda
rodada os tempos do app variaram até 30%, para os dois lados, e as consultas
e a memória ficaram iguais.

| Gesto (volume)                             | App: p50 / p95 (ms) | Consultas por pedido | App: pico de heap / RSS do pedido (MB) | Resposta (KB) | PHP: p50 / p95 (ms) | PHP: pico de memória (MB) | PHP: resposta (KB) |
| ------------------------------------------ | ------------------: | -------------------: | -------------------------------------: | ------------: | ------------------: | ------------------------: | -----------------: |
| Lista de equipamentos, 1ª página (25 000)  |            80 / 112 |                    5 |                                0,7 / 0 |           4,8 |       203 / 235 (¹) |                       0,7 |               99,4 |
| Lista de equipamentos, última página       |           107 / 175 |                    5 |                                0,7 / 0 |           4,8 |                   — |                         — |                  — |
| Lista de equipamentos, busca               |            70 / 132 |                    5 |                                0,7 / 0 |           2,8 |                   — |                         — |                  — |
| Lista de equipamentos, setor + criticidade |             18 / 38 |                    5 |                                0,6 / 0 |           0,1 |                   — |                         — |                  — |
| Lista de OS, 1ª página (20 000 da unidade) |             37 / 89 |                    4 |                                0,6 / 0 |           3,5 |           147 / 167 |                       7,8 |                771 |
| Lista de OS, última página                 |            56 / 100 |                    4 |                                0,6 / 0 |           3,6 |           170 / 236 |                       7,8 |                771 |
| Lista de OS, por status / busca            |  29 / 51 · 68 / 157 |                    4 |                                0,6 / 0 |       3,6 · 2 |                   — |                         — |                  — |
| Busca global                               |             54 / 67 |                    6 |                                0,8 / 0 |           1,3 |                   — |                         — |                  — |
| Histórico do equipamento com 2 000 OS      |           229 / 357 |                    8 |                            24,8 / 12,3 |         3 066 |           279 / 371 |                      35,7 |             10 279 |
| Etiquetas de 500 equipamentos (o teto)     |       1 150 / 1 305 |                    6 |                            27,9 / 23,9 |         3 493 |       4 227 / 4 499 |                       1,3 |              3 720 |
| CSV no teto (20 000 OS)                    |           401 / 504 |                    5 |                            30,9 / 11,5 |         2 873 |           309 / 334 |                      46,7 |              2 873 |
| Impressão no teto (20 000 OS)              |           525 / 528 |                    5 |                            53,4 / 18,8 |         4 714 |                   — |                         — |                  — |
| CSV acima do teto (20 001 OS)              |   18 / 23 (413) (²) |                    3 |                                0,4 / 0 |           0,1 |           328 / 513 |                      46,8 |              2 873 |
| Lote de códigos do botão (200)             |                 366 |                  604 |                               14,2 / 0 |             — |                   — |                         — |                  — |

(¹) O GET da lista do PHP ainda **grava** até 200 códigos por pedido enquanto
houver equipamento sem código (PDM9); a 1ª página do app não grava nada (XM1).
(²) Acima de `MAN_CSV_MAX_LINHAS` (20 000) o app recusa com 413 e a mensagem
de MA94, sem montar o arquivo; o PHP monta tudo (46,8 MB com 20 001 linhas:
por volta de 2,3 KB por linha, o `memory_limit` de 256 MB é alcançado perto de
110 000 OS, e aí o pedido cai sem resposta).

**A rotina (5 000 códigos, o comando de verdade):** o `dist/tarefas.js` do
Node levou de 7,7 s a 9,3 s (duas rodadas), com pico de 182–187 MB de memória
residente — dos quais 152 MB são do próprio processo sem trabalho
(`--simular`) — e terminou com zero sem código; o cron do PHP levou de 3,6 s
a 5,0 s para os mesmos 5 000. As duas fazem 3 consultas por equipamento (ler,
conferir se o código sorteado já existe, gravar); o Node é cerca de duas vezes
mais lento por consulta (o Drizzle e o mysql2), o que importa pouco: a rotina
roda de hora em hora e só encontra equipamentos sem código depois de um
cadastro (a produção já tem os códigos, porque a lista do PHP os grava).
O pico fica dentro do `MemoryHigh=384M` da unit `unificar-tarefa@`.

**Leitura:** nenhuma tela passa de 0,4 s no p50 com o volume de anos de uso,
salvo as etiquetas no teto (1,2 s, um quarto do PHP) e o histórico de um
equipamento com 2 000 OS (0,23 s, como o PHP); nenhuma consulta é feita por
linha (as listas fazem de 4 a 6, o histórico 8). O que cresce com o volume
tem teto: 20 000 linhas no CSV e na impressão (31 e 53 MB de heap no teto),
500 etiquetas (o PHP corta igual: 501 pedidas saem 500), 200 códigos por
clique e 5 000 por execução da rotina. **A conferir antes da virada:** se a
produção tiver mais de 20 000 OS na unidade, o CSV e a impressão respondem
413 até `MAN_CSV_MAX_LINHAS` subir (o custo é linear: cerca de 1,6 MB de
heap por mil linhas no CSV e 2,7 MB na impressão); a contagem é
`SELECT COUNT(*) FROM man_service_orders WHERE hospital_id = 1`.

**Revisão 2 (carga2-01, carga2-02; `integracao/manutencao-revisao2.test.ts`,
na rodada normal, máquina compartilhada):**

- **Histórico com teto:** um equipamento com 3 000 OS, 6 000 peças e 9 000
  linhas de status responde com menos de 400 KB (o teste confere o teto), as
  listas e a linha do tempo com 500 itens e os `omitidos` certos, e os
  totais iguais aos de todas as OS. As OS são lidas em páginas de 1 000 por
  chave (`created_at, id`), então a memória do pedido não cresce com o
  número de OS do equipamento; sem vaga própria (como o CSV), porque o
  pedido cede a vez a cada página e o tamanho da resposta é fixo.
- **CSV e impressão em fluxo:** com 50 000 OS, a maior parada do laço de
  eventos durante a montagem caiu de 499–535 ms (tudo montado de uma vez)
  para 24–68 ms (páginas de 5 000 por chave, lotes de 500 cedendo a vez e
  resposta em fluxo). O teto de linhas (`MAN_CSV_MAX_LINHAS`, até 50 000) e
  a vaga por pessoa da rodada 1 continuam.

### 16.7 Achados e correções

1. **XMW8 (web):** com o equipamento ainda sem código (o GET não grava mais,
   DM6), a coluna Identificação da lista era um link sem texto — sem nome
   para o leitor de tela e sem área de toque. Agora mostra o travessão, como a
   Busca. Regressão: `e2e/manutencao-equipamentos.spec.ts` (DM6) confere o
   link "—" na linha do equipamento sem código.
2. **PDM22 (PHP, sem correção):** o e-mail dos avisos da rotina sai pelo
   `mail()` mesmo com o e-mail desligado na Administração (§6).
3. **Teste:** a porta fixa do PHP do `manutencao-fluxos.test.ts` passa a
   aceitar `MAN_PHP_PORTA` (cada etapa da frente tem a sua faixa).
4. **Dado do ambiente de testes (sem mudança):** o
   `scripts/ambiente-testes.php` grava `man_service_orders.assigned_to` com o
   id do técnico (`man_technicians`), mas a coluna é um usuário: os chamados
   de exemplo aparecem com o administrador como responsável, no PHP e no app.
   Fica registrado para quem mantém o semeador; o roteiro não depende disso.
5. **Teste da Intranet instável sob carga (fora do módulo; só o teste
   mudou):** em `intranet-pdf.test.ts` ("rede bloqueada"), a navegação de
   controle do primeiro caso (um navegador comum, com rede, que prova que a
   isca funciona) ainda pede imagens depois do `load`. Com a máquina carregada
   (carga entre 8 e 10 logo depois de um reinício, com todas as frentes na
   rodada), esses pedidos chegavam à isca depois da limpeza e apareciam no
   caso seguinte (`/isca`, `/isca-cabecalho`) como se o motor de PDF tivesse
   ido à rede. Falhou duas vezes seguidas sob carga e passa com a máquina
   folgada. Agora o caso espera as conexões do controle fecharem antes de
   limpar e confere que fecharam. O motor não mudou.
6. **`usuario-do-banco.test.ts`, caso do núcleo (intermitente, sem causa
   achada):** na primeira rodada limpa, a `fila-email` rodada com o usuário
   restrito terminou sem nenhuma mensagem no SMTP de teste. Não se repetiu em
   cinco rodadas do arquivo sozinho, nem com os dois arquivos que rodam antes
   dele (a mesma ordem da rodada), nem na segunda rodada completa (§16.1). A
   asserção passou a mostrar a saída da tarefa (só contagens e códigos) para
   explicar a próxima ocorrência. Fica registrado para a revisão do núcleo.

### 16.8 Estado final de cada requisito (parte a)

| Requisitos  | Estado                                                                                                                                                                                                                                                                                                                                                                 |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MA1–MA21    | feitos (servidor §14, telas §15); MA19 e MA105 sem envio nesta parte, adaptador pronto e conferido contra o `mail()` do PHP (§16.2); MA15 (`formatDate`) com a hora que não existe em São Paulo uma hora adiante, como o PHP, no servidor e na tela (fid2-03); `paginationLinks` conferido contra o PHP 8.4 em toda a faixa e a tela desenha os mesmos itens (fid1-03) |
| MA22–MA28   | feitos (Administração do app, abas por chave)                                                                                                                                                                                                                                                                                                                          |
| MA29–MA38   | feitos; a coluna Identificação sem código mostra o travessão (XMW8)                                                                                                                                                                                                                                                                                                    |
| MA39–MA46   | feitos; a rotina no agendador com o diferencial no banco semeado e a troca do executor (§16.2)                                                                                                                                                                                                                                                                         |
| MA47        | feito                                                                                                                                                                                                                                                                                                                                                                  |
| MA48–MA53   | feitos; com teto (500 itens por lista, totais de todas as OS, `omitidos` na tela: carga2-01, XM30); data zero conta como ausente (fid2-02, XM29)                                                                                                                                                                                                                       |
| MA54–MA58   | feitos (Code 128 e QR byte a byte iguais ao PHP); aberta sem sessão, a etiqueta volta com a query depois do login (fid2-01)                                                                                                                                                                                                                                            |
| MA59–MA68   | feitos; o status da lista grava pelo "Aplicar" (web2-04, XMW9); campos `readOnly` para quem só vê (web2-05, XM22); duas abas sem perder o gravado (web2-01, XMW10)                                                                                                                                                                                                     |
| MA69–MA75   | feitos; o resultado da peça, da assinatura e do link no cartão da ação, com o foco (web2-02, XMW11)                                                                                                                                                                                                                                                                    |
| MA76–MA77   | feitos                                                                                                                                                                                                                                                                                                                                                                 |
| MA78–MA84   | feitos (páginas públicas com limites, sem nomes no rastreamento, DM3); atrás da saída isenta, o limite do local por aparelho (seg2-01); sem rede, 500 ou 429, "Tentar de novo" em vez de "QR Code inválido" (web2-03, XMW12)                                                                                                                                           |
| MA85–MA87   | feitos; MA87 só em destaque (DM1)                                                                                                                                                                                                                                                                                                                                      |
| MA88        | não portado (o sino do núcleo é o único poller, NC13)                                                                                                                                                                                                                                                                                                                  |
| MA89–MA91   | feitos                                                                                                                                                                                                                                                                                                                                                                 |
| MA92–MA95   | feitos; CSV e impressão em fluxo, cedendo a vez (carga2-02); o CSV e a impressão abertos sem sessão voltam a eles depois do login (fid2-01); o teto de linhas medido (§16.6)                                                                                                                                                                                           |
| MA96        | parte (b)                                                                                                                                                                                                                                                                                                                                                              |
| MA97–MA99   | feitos                                                                                                                                                                                                                                                                                                                                                                 |
| MA100–MA103 | feitos no mapa do tradutor; MA103: a volta do login leva a query (fid2-01); a rota pública `/index.php` é da etapa 11 (N15)                                                                                                                                                                                                                                            |
| MA104       | feito: timer `unificar-tarefa@manutencao-rotina.timer` (:05), executor único e `GET_LOCK` (§16.2); o `smoke-test.sh --tarefas` reprova se o timer faltar (carga2-03)                                                                                                                                                                                                   |

Decisões por padrão, todas **a confirmar pelo dono** e cada uma num ponto só
do código: DM1 (nenhum GET grava; destaque na tela), DM2 (um e-mail por
pessoa por aviso — no ambiente de testes, 2 por dia), DM3 (rastreamento sem
nomes; nenhum código gera o `tracking_token`), DM4 (foto da OS só com
login), DM5 (excluir a OS devolve as peças), DM6 a DM10 (§4).

### 16.9 O que fica

- **Parte (b)** neste mesmo branch: MA201 em diante, os passos 1–4 da rotina
  e a auditoria `cron_run` no diferencial da §16.2, MA96 e os casos MAN-01 a
  MAN-03 e MAN-11 a MAN-21 do roteiro.
- **Etapa 11:** `STORAGE_DIR` no `webapp.env.modelo` e no `ReadWritePaths`
  da unit, o Nginx negando `/uploads/manutencao/os_photos/` e a rota pública
  `/index.php` do tradutor.
- **Antes da virada:** a contagem de OS da produção contra o teto do CSV
  (§16.6) e as decisões DM1–DM10 com o dono; o PDM1 (perda de vínculo ao
  editar OS no PHP) foi corrigido no PHP em 23/12/2026 (U7) e fica a
  conferência das OS que o perderam antes (consulta da U7).
- **Núcleo, a decidir (revisão 2):** o limite global das páginas públicas
  (120 pedidos por minuto por IP, `RATE_LIMIT_PUBLIC_PER_MIN`) não conhece a
  saída de rede do hospital: atrás do NAT, todos os aparelhos dividem os 120,
  e um só aparelho que passe disso deixa as páginas do QR em 429 para todos
  por um minuto. O limite do local já é por aparelho (seg2-01); isentar a
  saída do hospital do limite global (ou contá-lo por aparelho) é uma
  mudança do núcleo, que vale para todos os módulos públicos.
- **Rodada 1 da revisão:** o que o commit dela deixou para depois foi feito
  na correção das correções (§16.12).

### 16.10 Revisão, rodada 2

Achados confirmados pela verificação da rodada 2 e o que mudou. Cada um tem
um teste de regressão que **falhou com o defeito de volta e passa com a
correção** — a prova foi feita reintroduzindo cada defeito (no servidor, um
por vez; na web, todos juntos num build só, e cada teste caiu na sua própria
asserção) e desfazendo em seguida. Duas ressalvas, na própria tabela: o
diferencial de fid2-02 passa também no código anterior (fixa a decisão), e
de carga2-03 só a guarda do timer foi provada ao contrário (as conferências
novas do Nginx foram provadas no ensaio, passando). Os revisores não acharam
defeito novo do PHP; esta rodada registrou dois (PDM24, PDM25, §6).

| Achado    | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Teste que prova                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg2-01   | Atrás da saída de rede isenta do hospital (seg1-01), o limite do local valia por local e IP: um aparelho esgotava os 60 do local para todos os outros atrás do mesmo NAT. Agora o balde é **por aparelho** (cookie `unificar_man_aparelho`, gravado no `GET /locais`, §3.3), quem recusa o cookie cai num balde menor do local e do IP (`RATE_LIMIT_MAN_PUBLICO_SEM_APARELHO`, 10 por hora) e, fora da saída isenta, nada muda. As chaves do Redis só levam o resumo sha256.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `integracao/manutencao-revisao2.test.ts` "seg2-01": 61 POST de um aparelho → 60 × 200 e o 429 do local; outro aparelho → 200; sem cookie → 200, 200, 200, 429; o chamado (multipart) conta igual; nenhuma chave com o cookie ou o IP; fora da saída isenta → por IP (200, 200, 429 e 200 de outro IP). Com o balde por IP de volta, o segundo aparelho recebe 429.                                                                            |
| fid2-01   | A etiqueta (e o CSV e a impressão das OS) aberta sem sessão ia à entrada e voltava sem a query — sem `ids`, tamanho e filtros. **Núcleo:** `voltaSemSessao` recebe a query crua (`tipos.ts`, `contextos/autenticado.ts`); as três rotas mandam a volta com ela (`/manutencao/equipamentos/etiquetas?…`, `/manutencao/os/csv?…`, `/manutencao/os/impressao?…`), e a web ganhou rotas de passagem para esses endereços (`PaginaDoServidor.tsx`), que trocam a tela pela página do servidor com a mesma query (`location.replace`, com link e "Voltar" se o navegador não trocar).                                                                                                                                                                                                                                                                                                                                                                                                  | `integracao/manutencao-revisao2.test.ts` "fid2-01" (Location das três páginas com a query) e `e2e/manutencao-revisao2.spec.ts` "fid2-01" (entrar e voltar à etiqueta com `ids` e `tamanho`); o `smoke-test.sh --app` confere o 303 com a volta pelo Nginx. Com o defeito de volta: Location sem a query, e a e2e para na tela do app.                                                                                                         |
| fid2-02   | Data zero nas datas do equipamento e das OS: o PHP calcula o histórico com 30/11/-0001 (PDM24). **Decisão:** a data zero conta como ausente, como a coluna NULL (XM29), explícita no `DATA_ZERO` de `historico.ts`; com só o `created_at` depois de uma desativação, o resultado é o do PHP com NULL (MTBF 0,0, disponibilidade "—").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `diferencial/manutencao-fluxos.test.ts` "histórico do equipamento com data zero" (5 casos: o app com a data zero = a página do PHP com a coluna NULL; a página do PHP com a data zero sai diferente). **Ressalva:** o código anterior já tratava a data zero como ausente por acaso (o `Date.parse` dá `NaN`), e o diferencial passa nele também: o teste fixa a decisão (pega uma troca futura para a conta do PHP), não reproduz uma falha. |
| fid2-03   | A hora que não existiu em São Paulo (início do horário de verão até 2018, e as viradas antigas, com LMT antes de 1914): o PHP (`createFromFormat` e `format`, timelib) mostra uma hora adiante (`2018-11-04 00:30` → `04/11/2018 01:30`); o app mostrava a hora gravada. `Manutencao.formatarDataComoPhp` (`shared/manutencao/datas.ts`) normaliza como o `createFromFormat` e soma a lacuna; o servidor (`comum.ts`) e a web (`comum.tsx`, `formatarData` e `horaDe`) usam a mesma função.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `diferencial/manutencao-codigos.test.ts` "formatDate nas viradas do horário de verão" (inícios de 2008 a 2018, fins de 2009 a 2019 e controles, contra o PHP 8.4) e e2e "fid2-03" (a linha do tempo mostra `04/11/2018 01:30`). Sem a soma da lacuna, os dois falham.                                                                                                                                                                         |
| web2-01   | Duas abas na mesma OS: lançar peça numa recarregava o detalhe, mas o formulário ficava com o que tinha e "Salvar" apagava o que a outra aba gravou. Agora os campos que a pessoa não mexeu acompanham o gravado; nos que ela mexeu e outra tela também mudou, fica o texto dela e a tela avisa "alterada em outra tela" antes de salvar por cima (XMW10).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | e2e "web2-01" (a solução gravada na aba B aparece na A depois da peça e sobrevive ao "Salvar" da A; o campo mexido nas duas fica com o texto da A e o aviso aparece).                                                                                                                                                                                                                                                                         |
| web2-02   | Os avisos da peça sem estoque, da assinatura em branco e do erro da Nova OS apareciam no topo (fora da vista no celular) e sumiam em 5 s, com o foco no `body`. Agora o resultado aparece no cartão da ação (`AvisoDaAcao`), recebe o foco e só sai na próxima ação ou no "Fechar"; o alerta da Nova OS recebe o foco; os botões usam `aria-disabled` (o foco não cai); o aviso global de erro não some sozinho (**núcleo da web:** `avisos.tsx` aceita `ms: 0`) (XMW11).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | e2e "web2-02" a 1280 e 390 px (o aviso à vista, com o foco, ainda lá depois de 5,6 s) e "web2-02 (390 px): erro da Nova OS".                                                                                                                                                                                                                                                                                                                  |
| web2-03   | QR do local sem rede, com 500 ou 429 mostrava "QR Code inválido" (quem lê acha que a etiqueta estragou). Agora só o 404 mostra o texto do PHP; os outros erros mostram "Não foi possível carregar", a mensagem e "Tentar de novo", e a página tenta sozinha quando a rede volta (`refetchOnReconnect` e o evento `online`) (XMW12).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | e2e "web2-03" (500, 429, sem rede e a volta da rede, 404), sem o service worker no meio.                                                                                                                                                                                                                                                                                                                                                      |
| web2-04   | O seletor de status da lista gravava no `change`: a seta do teclado gravava o status seguinte, com histórico e datas — o `onchange=submit` do PHP (PDM25, WCAG 3.2.2). Agora o seletor não grava; o botão "Aplicar" ao lado grava, e o resultado aparece na linha com o foco (XMW9).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | e2e "web2-04" (duas setas sem nenhum POST e o banco igual; Tab e Enter no "Aplicar" → um POST); `manutencao-os.spec.ts` e `manutencao-celular.spec.ts` passaram a usar o "Aplicar".                                                                                                                                                                                                                                                           |
| web2-05   | Quem só vê recebia os campos de texto da OS `disabled`: fora do Tab e sem rolar a descrição longa pelo teclado. Agora `readOnly` (as listas seguem desabilitadas) (XM22).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | e2e "web2-05" (Visualizador: `readOnly`, não `disabled`; o Tab chega à descrição; PageDown rola).                                                                                                                                                                                                                                                                                                                                             |
| web2-06   | O Zod 4 testa o `eval` (o compilador dos esquemas) e a CSP do app recusa: cada tela gerava eventos `securitypolicyviolation`, sem erro no console. Agora `zodSemEval.ts` (`z.config({ jitless: true })`) é o primeiro import do `main.tsx` (**núcleo da web**, vale para todas as telas), e o vigia dos e2e (`apoio/telas.ts`) transforma cada evento de CSP em erro de console: toda e2e passa a recusar violação de CSP.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | e2e "web2-06" (lista de OS, equipamentos e o QR público sem nenhum evento).                                                                                                                                                                                                                                                                                                                                                                   |
| carga2-01 | O histórico do equipamento trazia todas as OS, peças, status, calibrações e planos de uma vez. Agora `historicoConsultas.ts`: os totais (custo, MTBF, MTTR, disponibilidade) somam todas as OS em páginas de 1 000 por chave (`historicoOsPorConsulta`), e as listas e a linha do tempo trazem os 500 primeiros na ordem do PHP (`historicoItensMax`), com `omitidos` (eventos, OS, calibrações, planos) na resposta e na tela ("+N" nas contagens e o aviso abaixo da linha do tempo e da tabela) (XM30). A linha do tempo ganhou chaves de desempate explícitas, para os 500 primeiros serem os mesmos da linha completa.                                                                                                                                                                                                                                                                                                                                                      | `integracao/manutencao-revisao2.test.ts` "carga2-01" (3 000 OS, 6 000 peças, 9 000 status: menos de 400 KB, `omitidos` certos, os 500 eventos iguais aos 500 primeiros da linha do tempo completa, totais iguais aos de todas as OS). Com o teto desligado, as 3 000 OS voltam na resposta.                                                                                                                                                   |
| carga2-02 | O CSV e a impressão das OS eram montados de uma vez: com 50 000 OS o laço de eventos parava 499–535 ms. Agora a consulta lê páginas de 5 000 por chave, a montagem vai em lotes de 500 cedendo a vez (`setImmediate`) e a resposta sai em fluxo (`Readable.from`); a saída é a mesma byte a byte.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `integracao/manutencao-revisao2.test.ts` "carga2-02" (a saída em fluxo igual à dos montadores de antes; com 50 000 OS, a maior parada abaixo de 200 ms no CSV e na impressão — medida 24–68 ms). Com os montadores de antes, 499–535 ms.                                                                                                                                                                                                      |
| carga2-03 | O `smoke-test.sh` e o `ensaio-local.sh` não conferiam a Manutenção publicada. O smoke `--app` agora confere: as telas do shell; 11 rotas da API sem sessão → 401 em JSON com `no-store`; a etiqueta aberta pelo navegador → 303 para a entrada com a volta e a query; `/api/publico/manutencao/locais` sem token → 404 em JSON; acima de 6 MB (POST e PUT da OS, chamado público) → 413 em JSON com a mensagem da API, pelo `Content-Length`; 2 MB na OS chegam ao Node (401/403); 2 MB no resto (setores, assinatura, limpeza pública) → 413; `/uploads/manutencao/` sem listagem. O `--tarefas` exige timer para toda tarefa que o `dist/tarefas.js` publicado declara (e, no mínimo, `fila-email`, `limpeza` e `manutencao-rotina`) — antes, um timer que faltasse passava calado. O ensaio (`tarefas`) roda a `manutencao-rotina` com o executor node e confere o código de 12 dígitos dado a um equipamento fictício, pelo usuário de banco de produção, e o registro `ok`. | `bash -n` e `shellcheck -x` dos dois scripts; o ensaio por `ensaio.sh` (abaixo).                                                                                                                                                                                                                                                                                                                                                              |

**Ensaio do VPS (por `ensaio.sh`, roteiro próprio que termina com `parar`
e `limpar`):** cópia do worktree, `subir`, `validar` e `webapp` sem erro; o `smoke-test.sh --app` com **211 de 211** conferências, entre elas as 24 novas da Manutenção; `tarefas` com a `manutencao-rotina` rodada pelo executor node (o equipamento fictício ganhou o código, registro `ok`) e o `smoke-test.sh --tarefas` com **89 de 89**, entre elas o timer de cada tarefa declarada pelo `dist/tarefas.js` (`fila-email`, `limpeza`, `manutencao-rotina`); `parar` e `limpar` no fim. O e2e contra o Nginx do ensaio (`manutencao-revisao2.spec.ts` e `manutencao-os.spec.ts`) passou **18 de 20**: os dois que falham (MAN-07 e DM4) precisam da foto da OS gravada, e o ensaio não tem `STORAGE_DIR` (a raiz privada das fotos é pendência da etapa 11, §16.9) — a foto é recusada e a OS gravada sem ela, como o `webapp.env.modelo` descreve; nada da rodada 2. A guarda do timer também foi provada ao contrário: com a unit `manutencao-rotina.timer` fora da pasta, o `--tarefas` reprova ("tarefa manutencao-rotina SEM timer"); o script de antes listava os dois timers que achou e passava.

**Rodada final:** `pnpm typecheck` e `pnpm lint` sem erro; `pnpm test` com
1 199 testes da API (10 pulados), 95 do shared, 126 do db e 82 do
documentos, todos passando; e2e completo (`--workers=2`, projetos chromium e
manutencao) com **185 de 185**; `verificar:permkeys` em dia (8 módulos, 248
permissões); `tests/caracterizacao/verificar.php` com os 7 alvos idênticos
ao golden. O `pnpm test` precisa de um banco cujo nome tenha um segmento
de teste (`teste`, `test`, `e2e`…): com outro nome, os 7 testes do
`medir-documentos` (Documentos, não desta rodada) param na trava do script
("não parece de teste"), que é o comportamento esperado dele.

**Novas divergências:** XM29 e XM30 (§5); XMW9 a XMW12 (§15); XM22, XM5 e
DM8 atualizadas. **Defeitos do PHP:** PDM24 e PDM25 (§6).

**Núcleo mudado nesta rodada (fora do módulo, cada um com teste):**
`tipos.ts` e `contextos/autenticado.ts` (a query na volta sem sessão,
fid2-01); `apps/web/src/avisos.tsx` (`ms: 0` não fecha sozinho, web2-02);
`apps/web/src/main.tsx` e `zodSemEval.ts` (Zod sem `eval` em todas as telas,
web2-06); `apps/web/e2e/apoio/telas.ts` (o vigia recusa violação de CSP em
toda e2e).

### 16.11 Revisão, rodada 1 (parcial)

O commit da rodada 1 (`[etapa 7a] revisão 1 (parcial)`) corrigiu seg1-01 a
seg1-03, fid1-01, fid1-02 (núcleo), fid1-04, fid1-05, fid1-07, carga1-01 a
carga1-05 (carga1-05 no núcleo) e carga1-09 e registrou que ficavam para o
commit seguinte os testes de regressão, as correções de web (web1-01 a
web1-07), os diferenciais do histórico, da paginação e do CSV, esta
documentação e a rodada completa. Esse commit seguinte não está neste
branch, e o texto dos achados da rodada 1 também não. Ficam registradas aqui
as divergências que o código da rodada 1 já citava — XM25 e XM28 (§5) e
PDM23 (§6) — e, no estado final (§16.8), só o que a rodada 2 conferiu. Os
testes da rodada 2 cobrem partes da rodada 1 que ela tocou (o limite do QR
de seg1-01, o teto e a vaga do CSV de carga1-03); o resto da rodada 1 ganhou
teste de regressão próprio na correção das correções (§16.12).

### 16.12 Revisão: correção das correções

Uma verificação independente da rodada 2 achou correções que não
resolviam, resolviam pela metade ou não tinham teste que pegasse a volta do
defeito. O que mudou, por achado; cada teste foi provado ao contrário
(o defeito reintroduzido de propósito, o teste reprova; o código restaurado,
passa).

| Achado          | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Teste (e a prova ao contrário)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg3-01         | Atrás da saída isenta, o cookie do aparelho era aceito como veio: um cookie inventado a cada pedido passava 90 de 90. Agora o cookie é `<aleatório>.<emitido>.<HMAC>` com chave derivada do `SESSION_SECRET` e vale 30 dias; o inválido (forjado, formato antigo, adulterado, vencido, do futuro, de outra chave) cai no balde "sem aparelho" (10 por hora) e o `GET` emite um novo. Acima dos aparelhos, o teto do local para a rede isenta inteira (`RATE_LIMIT_MAN_PUBLICO_LOCAL_REDE`, 300 por hora), que só conta pedido aceito. Comentário de `rotasPublicas.ts`, DM8, §3.3, §3.6, `.env.example` e `webapp.env.modelo` atualizados. | `manutencao-revisao3` seg3-01: 90 pedidos com cookies forjados → 3 aceitos (o balde sem aparelho); um cookie válido novo por pedido → para no teto da rede; o vizinho segue aberto; recusados não gastam o teto; os cookies inválidos de cada tipo. Prova: sem conferir a assinatura, sem o teto da rede e contando o recusado no teto, cada um reprova. `implantacao.test.ts`: a chave no modelo e no `.env.example`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| web1-01         | O "Editar Equipamento" reaberto começava do cache da visita anterior (e o "Salvar" apagava o que outra tela gravou). Agora `staleTime: Infinity`, `gcTime: 0` e sem refazer no foco: sempre do banco ao abrir, sem troca por baixo da pessoa.                                                                                                                                                                                                                                                                                                                                                                                              | e2e `manutencao-revisao3` web1-01: abre, sai pela tela, outro grava o fabricante, volta — o campo mostra o gravado e salvar o modelo não o desfaz. Prova: com o arquivo de antes, reprova.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| web1-02         | A OS reaberta mostrava o detalhe do cache enquanto o novo não chegava (o que a pessoa digitasse nesse intervalo ia por cima do que outra aba gravou; o web2-01 só corrigia depois que a resposta chegava). Agora `gcTime: 0` no detalhe.                                                                                                                                                                                                                                                                                                                                                                                                   | e2e web1-02 com duas abas: a aba B grava a solução; a aba A volta à OS com a resposta do servidor atrasada 1,5 s; um observador do DOM anota o primeiro valor que o campo mostra, que tem de ser o gravado. Prova: com o `TelaOs.tsx` de antes, o primeiro valor é o vazio do cache e reprova (sem o observador, o teste passava também no código de antes — o web2-01 trocava o campo logo depois).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| web1-03         | Os quatro seletores da lista de equipamentos eram não controlados: com as opções chegando depois da lista, o setor do endereço sumia do seletor e a busca seguinte o perdia. Agora controlados, sincronizados com o endereço, e o "Buscar" lê o estado.                                                                                                                                                                                                                                                                                                                                                                                    | e2e web1-03: `/opcoes` atrasada 1,5 s, `?setor=<id>` → o seletor mostra o setor; buscar "Monitor" mantém `setor=` no endereço. Prova: com o arquivo de antes, reprova.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| web1-04         | A janela (componente `Janela`, usado na Manutenção e na Administração dos Documentos) fechava no Esc e no clique fora e perdia o que foi digitado. Agora, depois que a pessoa digitou ou escolheu algo, Esc e clique no fundo perguntam "Descartar o que foi digitado nesta janela?"; recusado, a janela fica com o texto; sem nada digitado, fecham direto; "Cancelar" e "Fechar" fecham direto.                                                                                                                                                                                                                                          | e2e web1-04: Esc sem rascunho fecha sem pergunta; com rascunho, Esc e clique fora perguntam e mantêm o texto; aceito, fecha e reabre limpa; "Cancelar" fecha sem pergunta. Prova: com o arquivo de antes, reprova. Os e2e que fecham janelas sem digitar (Documentos, Nova OS pelo teclado, foto da OS) continuam passando.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| web1-05         | A busca por código formatava em blocos qualquer texto com até 12 dígitos e tirava as letras: "SN-AB-0042" virava "0042". Agora só o texto feito de dígitos e espaços vira blocos de 4; o resto fica como foi digitado.                                                                                                                                                                                                                                                                                                                                                                                                                     | e2e web1-05: "123456789012" → "1234 5678 9012"; "SN-AB-0042" fica igual e acha o equipamento pelo número de série. Prova: com o arquivo de antes, reprova.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| web1-06         | "Nova OS" do histórico de um equipamento que não está ativo abria a janela com o seletor em "Nenhum" e o id guardado escondido: a OS saía sem equipamento sem ninguém ver. Agora a janela avisa (`equipamentoNaoAtivoNaNovaOs`, ligado ao seletor por `aria-describedby`) e o seletor fica em "Nenhum" de fato.                                                                                                                                                                                                                                                                                                                            | e2e web1-06: equipamento em manutenção → aviso e seletor vazio; equipamento ativo → selecionado e sem aviso. Prova: com o arquivo de antes, reprova.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| web1-07         | No QR do local, o botão tocado sumia e o foco caía no corpo; o `role="status"` nascia junto com o conteúdo (não era lido). Agora o título "Registrado!" recebe o foco e uma região viva, presente desde o começo, anuncia o texto.                                                                                                                                                                                                                                                                                                                                                                                                         | e2e web1-07: a região viva existe vazia antes do toque; depois da limpeza, o título tem o foco e a região traz "Registrado! Solicitacao de limpeza registrada (OS …)". Prova: com o arquivo de antes, reprova. Como a região oculta repete o texto do cartão, o `manutencao-publico.spec.ts` passou a conferir o parágrafo visível (o `getByText` achava os dois).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| fid1-03         | Os diferenciais dos totais do histórico e do `paginationLinks` não existiam. Agora existem, no PHP 8.4 (§7.1); a paginação da tela passou a ser desenhada por `itensDaPaginacao` (`packages/shared`), a mesma função comparada com o PHP. §14 e §16.8 deixam de dar MA47–MA53 como conferidos sem o diferencial.                                                                                                                                                                                                                                                                                                                           | `manutencao-totais` (totais; `paginationLinks` de −1 a 252 × 0 a 250). Prova: `numeroBr` arredondando com `toFixed` (o meio centavo), `isoSaoPaulo` escolhendo a primeira das duas horas repetidas e a janela da paginação deslocada de uma página reprovam.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| fid1-08         | O XM7 citava um diferencial do CSV que não existia. Agora existe: PHP 8.4 `export.php` × `GET /os/csv`, com `Buffer.compare`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `manutencao-totais` "CSV das OS". Prova: a regra das aspas sem o espaço (o PHP põe entre aspas o campo com espaço) reprova.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| fid1-07         | (a) MA37 dizia "sem nova tentativa" sem dizer que é o PHP, e a §14 citava o XM15 para a edição que repete na colisão: agora MA37 separa o PHP do app e a divergência é o XM32. (b) O status fora dos cinco já era o XM28; ganhou teste. (c) Trocar o status de OS de outra unidade: o app já respondia 404; o PHP grava a auditoria e o histórico na OS da outra unidade — PDM26, XM21 estendido.                                                                                                                                                                                                                                          | `manutencao-revisao3` fid1-07: OS da unidade 2 e id inexistente → 404 sem gravar, sem histórico e sem `status_change`; `xyz`, `closed`, `OPEN` e vazio → 422 sem gravar (XM28). Prova: o `select` do status sem a unidade e o 422 trocado por sucesso, cada um reprova.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| fid1-06         | Nenhuma divergência dizia que a limpeza e o chamado pelo QR gravam "Sistema" mesmo com sessão no navegador (o PHP grava o usuário da sessão). Declarado como XM31 (o contexto público não lê a sessão); MA80 e MA81 dizem o autor nos dois.                                                                                                                                                                                                                                                                                                                                                                                                | `manutencao-revisao3` fid1-06: limpeza e chamado com o cookie de sessão de um gestor → histórico com usuário nulo e "Sistema", sem auditoria. Prova: a rota pública lendo a sessão reprova.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| rodada1-testes  | A rodada 1 tinha ficado sem regressão própria. XM2 diz agora que a recusa de CSRF só audita para quem tem acesso ao módulo; XM25 e XM28 ganharam teste.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `manutencao-revisao3`: seg1-02 (POST sem CSRF de quem não tem acesso → 403 sem `csrf_rejected`; de quem tem → 403 e uma linha); seg1-03 (`pagina=99999999999999999999`, `9007199254740993`, `1000001` → 200 vazio); fid1-04 (tokens em maiúsculas → 200 nas quatro rotas públicas); fid1-05 (101 não lidas → lista de 100 e selo com todas); carga1-05 (`usuariosCom` com 5 e com 60 usuários → as mesmas consultas); carga1-02/03 (segundo pesado da pessoa → 429; vagas do processo cheias → 503; liberada, passa). `manutencao-totais`: fid1-01 (meio centavo do `numeroBr` × PHP 8.4) e fid1-02 (hora repetida do `isoSaoPaulo`). Prova: tirar o `temAlguma`, o teto de página, o `toLowerCase`, a contagem das não lidas, o pré-carregamento e a chave por pessoa, cada um reprova o seu.                                                                                                                                                                                                                                                                  |
| nao-verificados | A verificação não tinha conferido parte da rodada 2. Conferido agora: o e2e `manutencao-revisao2.spec.ts` (web2-01..06) passa na rodada completa; a foto da OS com o usuário de banco de produção (o grant de `photo_path`, carga1-01); os blocos de 1 MB e 6 MB do Nginx da Manutenção contra as rotas e os tetos do Node (carga1-04); o canário do laço de eventos no CSV de 50 000 linhas (carga2-02, `manutencao-revisao2`) na rodada completa.                                                                                                                                                                                        | `usuario-do-banco.test.ts` (com `STORAGE_DIR`): criação e edição com foto em multipart, a foto na raiz privada e servida com login. Prova: sem `photo_path` no `UPDATE` da lista de privilégios, o `PUT` dá 500 e reprova. `implantacao.test.ts` "Nginx × API da Manutenção": 1 MB no resto, 6 MB = `pedidoChamadoBytesMax` nas regras da foto, as regras cobrindo só `POST /os`, `PUT /os/:id` e o chamado público, o 413 em JSON igual ao do Node. Prova: a regra da OS aberta para `/os/*`, 72 MB na OS, 6 MB no resto do público e o texto do 413 trocado, cada um reprova. Ensaio local (Nginx do ensaio na frente do app; corpos de 2, 7 e 80 MB): em `POST /os`, `PUT /os/1` e no chamado público, 2 MB chega ao Node (401 sem sessão; 400 no chamado sem campos) e 7 e 80 MB voltam 413 em JSON com a mensagem do Node; em `configuracao/setores` e `locais/limpeza`, 2 MB já volta 413 do Nginx, na página padrão em HTML (o bloco de 1 MB não tem `error_page` próprio, como o de 1 MB dos Documentos; nenhuma tela manda mais de 1 MB nessas rotas). |

A rodada completa achou um teste instável fora da lista: o diferencial
`manutencao-fluxos` comparava por igualdade o fim da parada (`downtime_end`,
o `NOW()` da conclusão, como os `*_at`), e os dois lados, concluídos com
milissegundos de diferença, caíram em segundos vizinhos. O campo saiu da
igualdade e é conferido à parte: gravado nos dois, a menos de 5 s um do
outro. Prova: sem gravar o fim da parada na conclusão, reprova.
Na mesma rodada, o e2e web1-01 reprovou uma vez depois do
`manutencao-equipamentos.spec.ts`: o endereço da lista muda antes de a tela
trocar (a navegação vai numa transição), e o teste gravava no banco com o
formulário ainda montado. Agora ele espera a lista desenhada e o formulário
fora da tela, e usa a bomba de infusão, cujo formulário nenhum outro e2e
grava. Prova refeita: com o `EditarEquipamento.tsx` de antes, reprova.

Padrões a confirmar pelo dono, mantidos: nenhum GET grava; um e-mail por
pessoa por aviso; rastreamento público sem nomes; foto da OS só com login;
excluir a OS devolve as peças ao estoque; e, novo, o teto de 300 pedidos por
local por hora para a rede isenta (DM8).

### 16.13 Conferência final (fechamento)

Crítica de completude (PHP do módulo × MA1..MA105 × código × testes × docs):
nenhum requisito sem teste nem divergência sem registro além do que as
revisões já fecharam; corrigida a documentação desatualizada (o README com os
45 casos do e2e; §3.1, §11 e §13; a nota do U7 no PDM1). Rodada limpa numa
cópia limpa do branch (clone, sem `node_modules` nem `dist`, bancos recriados,
`pnpm install --frozen-lockfile --offline`):

| Passo                                                    | Resultado                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `typecheck`, `lint`                                      | verdes                                                                                                                                                                                                                                                                                  |
| `verificar:permkeys`                                     | em dia (8 módulos, 248 permissões)                                                                                                                                                                                                                                                      |
| `pnpm test`                                              | shared 95, db 126, documentos 82; api 1 219 passaram e 13 foram pulados (102 arquivos; os 2 pulados de sempre)                                                                                                                                                                          |
| `pnpm e2e --workers=2`                                   | 192 de 192 (11,0 min)                                                                                                                                                                                                                                                                   |
| diferenciais do módulo no PHP 8.4                        | 6 arquivos, 68 testes                                                                                                                                                                                                                                                                   |
| `tests/caracterizacao/verificar.php` (PHP 8.3)           | 7 alvos idênticos ao golden (346 divergências aprovadas)                                                                                                                                                                                                                                |
| `tests/ambiente/testar.php`                              | 199 ok, 0 falha                                                                                                                                                                                                                                                                         |
| `bash -n` e `shellcheck -x` (12 scripts de `deploy/vps`) | sem aviso                                                                                                                                                                                                                                                                               |
| ensaio (`ensaio.sh`)                                     | `subir`, `validar`, `webapp` e `tarefas`; `smoke-test.sh --tarefas` 89 de 89 com a `manutencao-rotina` dando o código ao equipamento fictício; 2 MB chegam ao Node (401/400) e 7 MB voltam 413 em JSON nas rotas de 6 MB; nas de 1 MB, o 413 do Nginx em HTML (já registrado na §16.12) |

Na primeira passada do ensaio, a conferência da `manutencao-rotina` falhou
("já há uma execução em andamento"): a trava da tarefa
(`GET_LOCK('unificar:tarefa:<nome>')`) vale para o servidor MariaDB inteiro, e
um diferencial da rotina rodava ao mesmo tempo, noutro banco do mesmo
servidor. É o comportamento pretendido do executor único (na produção há um
banco por servidor); repetido sem nada em paralelo, passou. Fica a nota para
quem roda testes em paralelo numa máquina compartilhada.

---

## 17. Velocidade do porte

Números da parte (a) inteira, contados no fechamento (23/12/2026), com o
mesmo critério de `docs/porte-documentos.md` §20 e do piloto: linhas totais e
"de código" (sem linhas em branco nem só de comentário). O TypeScript é o
diff contra `9ec2aea` (o commit de onde o branch saiu): arquivos novos
contados inteiros e, nos alterados, só as linhas acrescentadas.

### 17.1 O que foi portado (PHP atual)

| Parte                                                                                                                         | Arquivos |    Linhas | De código |
| ----------------------------------------------------------------------------------------------------------------------------- | -------: | --------: | --------: |
| Entrada e adaptador do núcleo (`module.php`, `index.php`, `config.php`)                                                       |        3 |       934 |       653 |
| Telas e lógica (`pages/` da parte a, `lib/asset_code`, `barcode`, `qrcode`, `admin_actions`, `admin_panel.php`, `export.php`) |       18 |     4 916 |     4 119 |
| Rotina: os trechos portados de `cron/run.php` (68–106, o e-mail do aviso; 289–314, o passo 5)                                 |        1 |        65 |        54 |
| JS e CSS (`assets/manutencao/app.js`, `style.css`)                                                                            |        2 |       546 |       397 |
| SQL das 19 tabelas `man_*` (`sql/modules/manutencao.sql`) e a migração 007                                                    |        2 |       425 |       348 |
| **Total portado**                                                                                                             |   **26** | **6 886** | **5 571** |

Fora da conta: as páginas da parte (b) (painel, preventivas, calibração,
calendário, estoque, técnicos, limpeza, inspeções, indicadores, mapa de calor
e ANVISA) e o resto do `cron/run.php`. O `export.php` entra inteiro, embora as
exportações de calibração e limpeza (MA96) sejam da parte (b).

### 17.2 O que foi escrito (TypeScript)

| Código                                                                                                                   |    Arquivos |           Linhas |        De código |
| ------------------------------------------------------------------------------------------------------------------------ | ----------: | ---------------: | ---------------: |
| Contratos Zod e funções compartilhadas (`packages/shared/src/manutencao`: QR, Code 128, Luhn, datas, números, paginação) |          16 |            2 342 |            1 683 |
| Schema Drizzle das 13 tabelas `man_*`                                                                                    |       1 + 1 |          387 + 1 |              330 |
| API: módulo (`apps/api/src/modulos/manutencao`)                                                                          |          18 |            5 286 |            4 354 |
| API: núcleo e ligações (contextos, `perm { todas }`, raiz privada, datas, `usuariosCom`, config)                         |           9 |            + 316 |            + 214 |
| Telas do módulo, da Administração e as públicas                                                                          |          13 |            5 442 |            4 889 |
| Web: núcleo e ligações (rotas, menu, `Janela`, avisos, `zodSemEval`, sino)                                               |      1 + 11 |         11 + 563 |          2 + 484 |
| `gerar-permkeys.mjs` e o catálogo gerado                                                                                 |           3 |             + 47 |             + 30 |
| **Total**                                                                                                                | **49 + 24** | **13 468 + 927** | **11 258 + 729** |

| Testes                                                                  |    Arquivos |          Linhas |       De código |
| ----------------------------------------------------------------------- | ----------: | --------------: | --------------: |
| Unitários dos contratos (`packages/shared/test`) e o `schema-confere`   |       1 + 1 |        257 + 46 |        226 + 41 |
| Diferenciais contra o PHP vivo (6 + o harness PHP)                      |       7 + 2 |      2 327 + 13 |       1 973 + 8 |
| Integração da API (rotas, revisões 2 e 3, medições; `usuario-do-banco`) |       4 + 3 |     2 682 + 236 |     2 336 + 220 |
| Unitários da API (raiz privada; `implantacao`)                          |       1 + 1 |        68 + 114 |        54 + 102 |
| Apoio dos testes da API                                                 |       1 + 1 |         158 + 4 |         135 + 2 |
| E2E (7 specs), roteiro dos testadores, apoio e configurações            |      11 + 7 |     2 764 + 177 |     2 336 + 137 |
| **Total**                                                               | **25 + 15** | **8 256 + 590** | **7 060 + 510** |

Fora das tabelas: a implantação em `deploy/vps` (1 timer novo e +209 linhas
em 7 arquivos: privilégios por coluna das 13 tabelas, Nginx com 1 MB e 6 MB
nas rotas da Manutenção, `permissoes.sh`, `smoke-test.sh`, `ensaio-local.sh`,
`webapp.env.modelo` e o README) e a documentação (esta especificação, ~2 600
linhas, e o roteiro, ~470).

**Proporções** (linhas de código, arquivos novos; os acréscimos em arquivos
existentes somam ~7% a mais): **2,0 linhas de TS por linha de PHP portada**
(Documentos parte 1: 1,7; piloto: 2,9); **1,3 de testes** (Documentos: 1,8;
piloto: 3,7); **3,3 no total** (Documentos: 3,5; piloto: 6,6). O código sai
maior que o de Documentos por três razões: os geradores de QR e Code 128
(byte a byte iguais ao PHP) ficam nos contratos compartilhados; as telas
reescrevem em React (4 889 linhas de código) o que o PHP fazia em HTML
com Bootstrap, misturado com a lógica nas mesmas `pages/`, e quase nenhum JS
(397 linhas de JS e CSS); e as revisões
acrescentaram tetos que o PHP não tem (histórico com teto, CSV e impressão em
fluxo, vagas para as rotas pesadas, cookie assinado do aparelho). Os testes
saem menores porque os diferenciais usam laços grandes num só caso (Luhn com
10 mil códigos, QR nas 40 versões e 8 máscaras, 3 000 endereços sorteados no
tradutor, a paginação de −1 a 252 páginas).

### 17.3 Testes, por tipo

Contados na execução do fechamento (JSON do Vitest nos arquivos do módulo e
lista do Playwright); os laços dentro de um caso contam como um caso:

| Tipo                                 |  Testes | Onde                                                                                                                                                                                                             |
| ------------------------------------ | ------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unitários dos contratos              |      20 | `packages/shared/test/manutencao.test.ts` (as 13 tabelas `man_*` entram no `schema-confere` do `packages/db`)                                                                                                    |
| Unitários da API                     |       3 | `manutencao-raiz-privada`; acrescentados ao `implantacao` (Nginx × API, timer, chaves do `webapp.env`)                                                                                                           |
| Integração da API                    |      52 | `manutencao-rotas` 31, `manutencao-revisao2` 6, `manutencao-revisao3` 15; acrescentados ao `usuario-do-banco` (a parte (a) com os GRANT de produção, foto da OS); mais 6 de medição, só com `MEDIR_MANUTENCAO=1` |
| Diferenciais contra o PHP vivo       |      68 | `manutencao-tradutor` 43, `manutencao-fluxos` 11, `manutencao-codigos` 7, `manutencao-totais` 3, `manutencao-rotina` 2, `manutencao-rotina-semeado` 2 (os 68 passam também no PHP 8.4)                           |
| E2E (Playwright, build de produção)  |      45 | 7 specs `manutencao-*`, na faixa própria                                                                                                                                                                         |
| Roteiro dos testadores, automatizado |      16 | `e2e-ambiente/manutencao.roteiro.ts` (MAN-04 a MAN-10, MAN-22 a MAN-30)                                                                                                                                          |
| **Total da parte (a)**               | **204** |                                                                                                                                                                                                                  |

### 17.4 Tempo de relógio, por etapa

Pelas datas dos commits do branch (`git log --format='%ci %s' 9ec2aea..HEAD`).
O início da especificação é limitado pelo commit de onde o branch saiu (19:04
de 22/12); as revisões rodam em paralelo (quatro revisores por rodada) e o
intervalo inclui a revisão, a verificação e a correção.

| Etapa                                                               | Fim (commit)          |      Duração |
| ------------------------------------------------------------------- | --------------------- | -----------: |
| Especificar (MA1..MA105, Zod, schema)                               | 22/12 20:52 `d256c6f` |     ≤ 1 h 48 |
| API (servidor, núcleo, diferenciais, integração)                    | 22/12 23:32 `a1c56bf` |       2 h 40 |
| Web (telas, públicas, e2e)                                          | 23/12 04:53 `c661a76` |       5 h 21 |
| Integrar (rodada limpa, rotina no banco semeado, roteiro, medições) | 23/12 12:05 `931f937` |       7 h 12 |
| Revisão 1 (27 achados) e correção parcial                           | 23/12 13:13 `518dba3` |       1 h 08 |
| Revisão 2 (13 achados) e correções                                  | 23/12 15:50 `286fbe4` |       2 h 37 |
| Verificação independente e correção das correções                   | 23/12 18:42 `d255bef` |       2 h 52 |
| Fechamento (crítica, rodada limpa em cópia, ensaio)                 | 23/12 ~19:40          |         ~1 h |
| **Total**                                                           |                       | **~24 h 40** |

**Ritmo:** 6 886 linhas de PHP em ~24 h 40 ≈ **280 linhas por hora de
relógio**, com duas rodadas de revisão, a verificação independente, as sondas
de carga dos revisores e esta conferência final.

**O que foi mais caro:**

- A **Integrar** (7 h 12): a máquina reiniciou no meio; o e2e completo não
  ficava verde com `--workers=2` porque as specs antigas dividem estado
  global, e foi preciso separar a faixa da Manutenção (`playwright.config.ts`);
  e as medições com 25 mil equipamentos e 60 mil OS.
- As **telas** (5 h 21): 13 telas e 3 páginas públicas refeitas em React,
  cada uma comparada lado a lado com o PHP em 1280 e 390 px.
- O **ciclo de revisão** (6 h 37 somando as três etapas): 40 achados
  confirmados; a correção da rodada 1 parou no meio (o contexto se esgotou)
  e o que faltou — testes de regressão, os diferenciais dos totais e do CSV e
  as sete correções da web — precisou de uma etapa a mais ("correção das
  correções").

**O que os portes anteriores barataram:** os serviços do núcleo da etapa 1
(notificações, arquivos com raiz privada, fila de e-mail, tarefas com
`GET_LOCK` e executor único, auditoria, tradutor, `usuariosCom`) entraram com
três mudanças pequenas; Documentos parte 1 deu o molde do CSV, da paleta de
impressão, do envio multipart com limites no Nginx, dos privilégios por
coluna e do `usuario-do-banco`; o `ServidorPhp` e o harness diferencial, o
apoio do e2e (contas, preparo, vigia de CSP), o `deploy/vps` (unit modelo,
smoke, ensaio) e o semeador do ambiente de testes (o roteiro rodou contra ele)
vieram prontos. A especificação de 105 requisitos saiu em menos de 2 h e o
servidor inteiro, com os geradores de QR e Code 128 byte a byte, em 2 h 40.

### 17.5 Comparação com a estimativa

O plano (`migracao-total.md` §5) dá ~11 400 linhas para a etapa 7 inteira e
ritmos de 400 a 464 linhas por hora no bloco A (§11.3, nível 1), × 1,32 com a
verificação independente e a conferência final (nível 2) e × 1,5 com as
sondas ao vivo (nível 3). Para as 6 886 linhas da parte (a):

| Nível                                 | Previsto      | Medido      |
| ------------------------------------- | ------------- | ----------- |
| 1 (duas rodadas e fechamento)         | 14,8 a 17,2 h |             |
| 2 (+ verificação e conferência final) | 19,6 a 22,7 h |             |
| 3 (+ sondas de carga)                 | 22,3 a 25,8 h | **~24,7 h** |

A parte (a) correu no nível 3 (os revisores de carga mediram ao vivo) e caiu
dentro da faixa, perto do teto, sem o desconto da convivência (§11.4: 1 h 45
a 2 h 40 por unidade pesada), que aqui não se aplica porque não houve
interoperação pela tela. Os custos fora do previsto foram o reinício da
máquina, a fila das rodadas pesadas na máquina compartilhada (duas vagas para
todas as frentes) e a correção da rodada 1 refeita. Para a parte (b) (~4 500
linhas restantes do módulo, mais CRUD e rotina), o mesmo ritmo dá ~16 h; com
o molde da parte (a) pronto, a faixa do nível 2 (13 a 15 h) é a referência.

---

## 18. Parte (b): especificação (MAN4 a MAN7)

Acréscimo da etapa 7b (especificar), de 23/12/2026, sobre o PHP em `HEAD`
do branch (`9ec2aea` mais a junção da 7a e as decisões do dono de
23/12/2026). Nada acima deste título foi reescrito: os números continuam
(MA201, XM101, PDM101, DM101) e as convenções do início do documento valem
aqui. Onde a parte (a) já decidiu (núcleo, contexto autenticado, CSV,
impressão, arquivos, tradutor, auditoria), a parte (b) reusa e só registra o
que muda.

### 18.1 Escopo e fontes lidas (linha a linha)

| Arquivo                                                                                |                                              Linhas | O que é                                                                         |
| -------------------------------------------------------------------------------------- | --------------------------------------------------: | ------------------------------------------------------------------------------- |
| `M/pages/dashboard.php`                                                                |                                                 395 | Painel (MAN7)                                                                   |
| `M/pages/maintenance.php`                                                              |                                                 390 | Preventivas e o botão "Gerar OS" (MAN4)                                         |
| `M/pages/calibration.php`                                                              |                                                 606 | Calibração, RDC ANVISA 02/2010, certificados (MAN4)                             |
| `M/pages/calendar.php`                                                                 |                                                ~200 | Calendário do mês (MAN4)                                                        |
| `M/cron/run.php`                                                                       |                                                 344 | Rotina: passos 1–4 e a auditoria `cron_run` (o passo 5 já é da parte a)         |
| `M/pages/stock.php`                                                                    |                                                 485 | Estoque e movimentações (MAN5)                                                  |
| `M/pages/technicians.php`                                                              |                                                 242 | Equipe técnica (MAN5)                                                           |
| `M/pages/cleaning.php`                                                                 |                                                 637 | Checklists e execuções de limpeza, foto e assinatura (MAN6)                     |
| `M/pages/inspections.php`                                                              |                                                 502 | Rotas e execuções de inspeção (MAN6)                                            |
| `M/pages/indicators.php`                                                               |                                                 253 | Indicadores e KPIs (MAN7)                                                       |
| `M/pages/heatmap.php`                                                                  |                                                ~250 | Mapa de calor por setor (MAN7)                                                  |
| `M/pages/anvisa_report.php`                                                            |                                                ~260 | Relatório ANVISA (MAN7)                                                         |
| `M/export.php`                                                                         |                                     81–139, 187–227 | CSV e impressão de calibrações e de limpeza (MA96)                              |
| `M/config.php`                                                                         | 76–101, 271–289, 309–379, 381–423, 452–470, 529–552 | mapa de permissões, número da OS, upload, e-mail, gestores, `calcNextDate`      |
| `M/pages/notifications.php`                                                            |                                              55–101 | os avisos "Manutenção Atrasada" e "Estoque Baixo" gravados pelo GET (MA87, DM1) |
| `M/module.php`                                                                         |                                             180–239 | o menu (MA6)                                                                    |
| `sql/modules/manutencao.sql`                                                           |                                    146–296, 372–402 | as tabelas lidas e gravadas pela parte (b)                                      |
| `tests/caracterizacao/alvos/manutencao.php`, `golden/manutencao.json`, `excecoes.json` |                                                   — | 1 040 casos do `calcNextDate`, 86 exceções do D1                                |
| `docs/analise-comportamentos-legado.md`                                                |                                       D1, D3–D5, D9 | regras de data das preventivas                                                  |
| `docs/correcoes-legado.md`                                                             |                                              U6, U7 | corte do título da notificação; setor inativo nos formulários                   |
| `docs/roteiro-de-testes/manutencao.md`                                                 |                              MAN-01..03, MAN-11..21 | os casos dos testadores que a parte (b) cobre                                   |
| `webapp/apps/api/test/diferencial/php-meses.test.ts`                                   |                                             205–252 | rótulos dos meses do painel e dos indicadores                                   |

Fora da parte (b), com o motivo: `man_os_checklists` e `man_os_attachments`
(nenhuma tela do PHP lê ou grava; ficam fora do schema Drizzle e da lista de
privilégios); o canal de denúncias (não é deste módulo: nada aqui usa o
contexto sem rastro).

### 18.2 Requisitos

#### T. Painel (`dashboard.php`)

- **MA201** Tela "Dashboard" (`M/pages/dashboard.php:124-130`), exige
  `dashboard.view` (`M/config.php:81`); o botão "Indicadores" aparece só com
  `indicators.view` (`:126`). No app é a rota `/manutencao/painel` e a
  entrada do módulo (MA266).
- **MA202** Cartões (`:14-21`, `:150-210`): "Equipamentos" (todos da
  unidade; os ativos ficam no Resumo, fid2-04), "OS Abertas" (`open`, `in_progress`, `waiting_part`), "OS
  Atrasadas" (`open` ou `in_progress` com `scheduled_date < CURDATE()`),
  "Estoque Baixo" (peças **ativas** com `quantity <= min_quantity`), "MTTR
  90d" e "Conformidade Calib."; o "Resumo" mostra também técnicos com status
  diferente de `inactive`, peças ativas e OS concluídas. Tudo da unidade da
  sessão.
- **MA203** MTTR do painel (`:30-38`, `:196`):
  `AVG(TIMESTAMPDIFF(MINUTE, created_at, completed_at)) / 60` das OS
  `completed` com `completed_at` nos últimos 90 dias (`NOW() - 90 dias`);
  mostrado com `number_format(…, 1, ',', '.')` + "h" (ex.: "12,5h"); zero ou
  sem dado → "—". **É a definição adotada também nos indicadores (DM104).**
- **MA204** Conformidade de calibração (`:41-53`, `:207`): da **maior**
  `next_date` de cada equipamento com calibração na unidade, a fração com
  `next_date >= hoje`, `(int) round(ok * 100 / total)` com o `round` do PHP
  (meio para longe do zero: `arredondarComoPhp`); cor de aviso abaixo de 80;
  sem calibração → "—".
- **MA205** Alerta de calibrações vencidas (`:106-118`, `:136-142`): as
  calibrações cuja `next_date` é a maior do equipamento e já passou, até 5,
  por `next_date ASC`; "N equipamento(s) com calibração vencida: a, b, …" e o
  link "ver detalhes" para a calibração filtrada em vencidas. No PHP o N é o
  tamanho da lista (no máximo 5) e um equipamento com duas linhas na mesma
  maior data aparece duas vezes (PDM103); no app, XM113.
- **MA206** Gráfico "OS por mês (últimos 6 meses)" (`:55-80`, `:220`): os 5
  meses anteriores e o atual, do dia 1 (`Core\Datas::meses(-5, 0)`, a
  correção dos meses de 22/12/2026), contagem por `created_at` dentro da
  faixa; meses sem OS com zero. O PHP rotula com `date('M/y')` em **inglês**
  ("Oct/26"; `php-meses.test.ts:205-252` prende isso); no app, rótulos em
  português (XM101).
- **MA207** Gráfico "OS por status" (`:84-91`, `:357-380`): rosca com as
  contagens por status, rótulos "Abertas", "Em andamento", "Aguardando
  peça", "Concluídas", "Canceladas" (o valor cru para status fora da lista) e
  a cor do **estado** do status (`open` informativo, `in_progress` marca,
  `waiting_part` atenção, `completed` sucesso, `cancelled` neutro; `:309-318`).
- **MA208** Últimas OS (`:94-101`, `:240-290`): as 5 mais recentes por
  `created_at DESC` (desempate pelo id no app, XM12), com equipamento; vazio
  → "Nenhuma OS registrada."; "Ver todas" só com `service_orders.view`
  (`:245`).
- **MA209** Gráficos: o PHP carrega o Chart.js 4.4.1 de CDN (`:295`), barrado
  pela CSP do app. No app, o componente `Grafico` de Documentos parte 2
  (Chart.js 4.4.1 empacotado, carregado sob demanda, com a tabela
  equivalente "Ver como tabela" para leitor de tela; XI3 de
  `porte-documentos-parte2.md`). Sem o Chart.js os números continuam na
  tabela.

#### U. Preventivas (`maintenance.php`)

- **MA210** Lista "Manutenção Preventiva" (`M/pages/maintenance.php:142-235`),
  exige `maintenance.view`: os planos da unidade por `next_date ASC` (sem
  paginação; nulos primeiro, como o MariaDB; desempate pelo id no app);
  colunas Equipamento ("código - nome" ou "N/A"), Título, Frequência (rótulo
  de `FrequenciaPlano`), Próxima Data (`d/m/Y`), Última Execução
  (`d/m/Y H:i`), Status ("Ativo"/"Inativo"), Ações. Plano com
  `next_date < hoje` → linha em destaque de perigo e "(Atrasada)" junto da
  data. Vazio → "Nenhum plano cadastrado.". Botões: "Novo Plano"
  (`maintenance.create`, `:167`), Histórico (todos), "Gerar OS"
  (`maintenance.edit`, `:210-216`, com a confirmação "Gerar OS preventiva para
  '<título>'?"), Editar (`maintenance.edit`), Excluir (`maintenance.delete`,
  "Excluir este plano?").
- **MA211** Novo plano (`:17-40`, modal `:280-330`, `maintenance.create`):
  Título (aparado), Equipamento ("Selecione" + equipamentos **ativos** da
  unidade, "código - nome", `:142`), Frequência (padrão mensal), Próxima Data
  (com `min`/`max` 1900–2100), Descrição (vazio → nulo). "Título,
  equipamento e próxima data são obrigatórios." / "Próxima data inválida.
  Confira o dia e o ano (4 dígitos, de 1900 a 2100)." (D9/D11, MA14). Grava
  `status = 'active'`, audita `create maintenance_plans`, "Plano de
  manutenção criado!"; falha → "Não foi possível concluir a operação. Tente
  novamente.". O PHP não confere o equipamento na unidade nem a frequência
  (PDM101, PDM102; no app XM104, XM105). Título até 200 caracteres (coluna;
  teto explícito no app).
- **MA212** Editar plano (`:44-66`, modal `:332-390`, `maintenance.edit`):
  Título, Frequência, Próxima Data, Status, Descrição; o equipamento **não**
  muda. "Título e próxima data são obrigatórios."; a mesma mensagem de data;
  audita `update maintenance_plans`; "Plano atualizado!". O PHP responde
  sucesso com id inexistente (PDM104; no app 404, XM106).
- **MA213** "Gerar OS" (`:69-127`, `maintenance.edit`), com a **reivindicação
  atômica**: lê o plano da unidade (não achou → volta à lista em silêncio; no
  app 404 "Plano não encontrado."); `next_date` inválida → "Este plano está
  sem uma próxima data válida. Edite o plano, informe a data e execute de
  novo." (D9); a próxima data é `calcNextDate(next_date do plano,
frequência)` (**a partir da data do plano**, DM102); acima de 31/12/2100 →
  "A próxima manutenção cairia em dd/mm/aaaa, depois de 31/12/2100, o limite
  das datas do sistema. Edite o plano antes de executar."; numa transação,
  `UPDATE … SET last_executed = NOW(), next_date = ? WHERE id = ? AND
hospital_id = ? AND next_date = <a lida>` — 0 linhas → desfaz e "Este
  plano acabou de ser executado ou alterado por outra pessoa. Confira as OS
  e a próxima data antes de executar de novo."; senão cria a OS (MA214) e
  confirma; audita `execute maintenance_plans`; "OS <número> criada! Próxima
  manutenção: <AAAA-MM-DD>" (a data **crua**, como o PHP). Plano inativo
  também executa (paridade). No app, o pedido leva a data que a tela mostrou
  (XM103).
- **MA214** OS do botão (`:112-117`): `type = 'preventive'`,
  `priority = 'medium'`, `status = 'open'`, título "Manutenção: " + título
  do plano, descrição = a do plano, `created_by` = a pessoa, número de
  `generateOsNumber` (MA28 da parte a), **sem** `scheduled_date`, sem
  histórico da OS e sem notificação (paridade).
- **MA215** Excluir plano (`:129-136`, `maintenance.delete`): `DELETE` na
  unidade, audita `delete maintenance_plans`, "Plano removido." (sempre; no
  app 404 com id inexistente, XM106).
- **MA216** Histórico do plano (`:240-275`): as 20 OS preventivas mais
  recentes **do equipamento** do plano (não do plano: o PHP não liga a OS ao
  plano), colunas OS, Título, Status (rótulo de `ROTULOS_STATUS_OS`), Criada
  e Concluída (`d/m/Y`); vazio → "Nenhuma OS preventiva registrada para este
  equipamento.". O PHP monta um modal por plano na carga (N consultas); o
  app busca ao abrir (`GET /preventivas/:id/historico`).
- **MA217** `calcNextDate` (`M/config.php:529-552`): `monthly`, `quarterly`,
  `semiannual`, `annual` e qualquer valor fora do ENUM (vale como mensal)
  somam 1, 3, 6 e 12 meses pelo `Core\Datas::somarMeses` (D1: o último dia do
  mês de destino, como o `DATE_ADD` do MariaDB); `daily`, `weekly`,
  `biweekly` somam 1, 7 e 14 dias. No app, uma função pura em
  `packages/shared` sobre o `somarMeses` do núcleo, provada pelo golden
  (1 040 casos, com as 86 saídas do D1 de `excecoes.json`); os casos de D3
  (data vazia, "now", "today", relativos), D4 (fora de `AAAA-MM-DD`, com
  hora ou fuso) e D5 (dia inexistente, `0000-00-00`) **são recusados** no
  app (erro), como a análise aprovou, e o comparador os separa pela entrada
  (não há entrada para eles no `excecoes.json`, que é do PHP).

#### V. Rotina `manutencao-rotina`: passos 0 a 4 e a auditoria

A ordem final do comando, numa rodada: **0** (aviso de atraso, DM101), **1**
(preventivas), **2** (calibrações), **3** (estoque), **4** (limpeza das
notificações lidas), **5** (códigos, já da parte a), auditoria `cron_run`.
Cada passo isolado: o erro de um não impede os seguintes
(`M/cron/run.php:186-190`, `:263-265`, `:290-292`, `:315-317`), e a linha de
erro do journal leva só o nome do passo (nunca a mensagem com valores; §3.5
do núcleo).

- **MA218** Passo 1, preventivas automáticas (`M/cron/run.php:122-190`): os
  planos `active` com `next_date` não nula e `<= CURDATE()`, de **todas as
  unidades**, com o nome do equipamento (`LEFT JOIN`); para cada um, a
  próxima data é `calcNextDate(hoje, frequência)` (**a partir de hoje**,
  DM102); reivindica com `UPDATE … SET next_date = <próxima>,
last_executed = NOW() WHERE id = ? AND next_date = <a lida> AND
status = 'active'` e pula se 0 linhas (outra rodada levou); cria a OS
  (`hospital_id` do plano, equipamento, número novo, `preventive`, `medium`,
  `open`, título "[Preventiva] " + título, descrição
  `trim(descrição + "\nGerado automaticamente pelo plano de manutenção #<id>")`,
  `scheduled_date` = a `next_date` **antiga**, `created_at = NOW()`; sem
  `created_by`, sem histórico da OS); notifica (MA223) tipo
  `maintenance_due`, título "Preventiva gerada: " + título do plano,
  mensagem `OS <número> criada automaticamente para o equipamento
"<nome ou —>".`, link
  `index.php?m=manutencao&page=service-orders&action=edit&id=<os>`, para
  `service_orders.edit`. Conta `osCriadas`. A OS que falha depois da
  reivindicação deixa o plano avançado (o PHP aceita: "uma OS a menos com
  rastro"); no app reivindicação e OS vão na mesma transação (XM121).
- **MA219** Passo 2, calibrações (`:192-265`): a calibração de **maior**
  `next_date` de cada equipamento (de todas as unidades, equipamento em
  qualquer status), com `next_date <= hoje + 30 dias`; `dias` =
  diferença em dias corridos de hoje até `next_date` (`%r%a`; no app
  `diasAte` do núcleo em São Paulo). `dias < 0` → tipo
  `calibration_overdue`, título "Calibração VENCIDA: <nome>", mensagem `O
equipamento "<nome>" está com calibração vencida há <|dias|> dia(s).`, link
  `…page=calibration&status=overdue`; `dias <= 15` → `calibration_urgent`,
  "Calibração urgente: <nome>", "Vence em <dias> dia(s). Programe a
  calibração imediatamente.", link `…&status=due_soon`; senão
  `calibration_due_soon`, "Calibração a vencer: <nome>", "Vence em <dias>
  dia(s).", `…&status=due_soon`; para `calibration.edit`. Quando o título
  passa de 190 caracteres (antes do corte), o link ganha
  `&equipment_id=<id>` (`:211-221`, U6 rodada 2), para que dois equipamentos
  com nomes iguais até o corte não se deduplicarem. Conta os equipamentos
  com ao menos uma notificação nova (`calibracoes`). Duas linhas do mesmo
  equipamento na mesma maior data dão duas chamadas; a deduplicação cobre a
  segunda (paridade).
- **MA220** Passo 3, estoque (`:267-292`): peças `active` com
  `quantity <= min_quantity`, de todas as unidades → tipo `stock_low`,
  título "Estoque baixo: <nome>", mensagem "Quantidade atual: <q> / mínimo:
  <m>.", link `index.php?m=manutencao&page=stock&action=edit&id=<peça>`,
  para `stock.edit`. Conta as peças com notificação nova (`estoque`).
- **MA221** Passo 4, notificações lidas antigas (`:294-317`): com a limpeza
  ligada (`cleanup.enabled`, `Nucleo.limpezaLigada`) e o prazo de
  `notifications` maior que zero (`Nucleo.prazoDoAlvo('notifications', …)`,
  o `Cleanup::dias`), `DELETE FROM notifications WHERE module = 'manutencao'
AND read_at IS NOT NULL AND created_at < NOW() - INTERVAL <dias> DAY`;
  senão não apaga nada. Conta `notificacoesApagadas` (ou registra
  `limpezaDesligada`). No app, em lotes como a limpeza do núcleo (teto por
  rodada), porque o PHP apaga tudo num comando.
- **MA222** Envio de cada aviso (`:62-120`, `man_cron_push_notification`):
  (1) o título, a mensagem, o link e o tipo passam primeiro pelo corte da U6
  (`Notifications::caber`: título com 189 caracteres + "…", link longo vira
  nulo; no app `caberNoAviso`, já portado); (2) gestores =
  `manModuleManagers(chave)` (`M/config.php:452-470`: `Perms::usersWith`,
  ativos, por nome; no app `gestoresDoAviso`); (3) para cada gestor, pula se
  já existe notificação do **mesmo usuário, módulo, tipo, link (`<=>`, nulo
  igual a nulo), título e dia** (`DATE(created_at) = CURDATE()`); senão
  grava e, se o gestor tem e-mail, envia **um e-mail para essa
  notificação** (assunto `[Manutenção] <título>`, corpo da MA19); (4) a
  função diz se criou alguma. No app: a deduplicação fica na rotina
  (consulta pelo índice do usuário, no dia de São Paulo) e a gravação mais o
  e-mail pelo `notificarComEmail` (MA105: fila do núcleo, `ref_type` = o
  tipo, `ref_id` = o id da notificação; respeita `mail.enabled` — desligado,
  nada entra na fila, PDM22). A contagem esperada de e-mails está na DM106.
- **MA223** Auditoria e registro (`:340-344`): `audit_log` ação `cron_run`,
  entidade `system`, sem id, detalhes
  `os=<n> calib=<n> stock=<n> codes=<n>` (usuário nulo, módulo
  `manutencao`), uma por rodada, mesmo com passos em erro. O app grava igual
  (o detalhe só tem números) e o registro da tarefa passa a ter as
  contagens `{ atrasos, os, calibracoes, estoque, notificacoesApagadas,
codigos, restam }` (nomes fixos, só números; `Nucleo.ContagensTarefa`).
  `--simular` conta sem gravar nada (nem a auditoria), como a parte (a).
  Desde a revisão 2 (carga2-04, XM128): com algum passo em erro (inclusive o
  erro engolido de um plano ou de um gestor), o registro ganha
  `comErro: [<passos>]` (nomes fixos: `atrasos`, `preventivas`,
  `calibracao`, `estoque`, `notificacoes`, `codigos`, `auditoria`), a
  situação é `falha` (motivo `erro`) e o comando sai com 1.
- **MA224** Agenda, trava e executor: os mesmos do MA104 (de hora em hora
  aos :05; `GET_LOCK('unificar:tarefa:manutencao-rotina')`; só com
  `cron.executor = node`). Duas rodadas em sequência no mesmo dia não
  duplicam OS (a reivindicação) nem notificações (a deduplicação) nem
  e-mails (só a notificação nova gera e-mail).
- **MA225** Passo 0, aviso de manutenção atrasada (DM101): o GET de
  `notifications.php` gravava, **para quem abria a tela** e só da unidade
  dela, um aviso por plano ativo com `next_date < hoje`
  (`M/pages/notifications.php:61-84`: tipo `warning`, título "Manutenção
  Atrasada", mensagem `Manutenção "<título>" do equipamento "<nome>" está
atrasada.` — sem equipamento, `""` —, link absoluto `url('maintenance')`,
  repetição conferida por usuário, título, **mensagem** e dia, sem e-mail).
  No app esse aviso passa para a rotina: para quem tem `maintenance.edit`
  (todas as unidades, como os outros passos), o mesmo tipo, título e
  mensagem, link `index.php?m=manutencao&page=maintenance&id=<plano>` (o id
  no link mantém um aviso por plano na deduplicação de MA222, como a
  mensagem fazia no PHP) e e-mail pela mesma regra. Roda **antes** do passo
  1, porque o passo 1 avança todo plano ativo com `next_date <= hoje`:
  depois dele não sobra plano atrasado. Na operação normal (rotina de hora
  em hora) o passo 0 não acha nada — o plano que vence hoje é levado pelo
  passo 1 na primeira rodada do dia —; ele avisa o atraso acumulado quando a
  rotina ficou parada (no PHP, o aviso também só aparecia com o cron
  parado). Conta `atrasos`. O destaque da tela de notificações (MA87)
  continua, sem gravar.

#### W. Calibração (`calibration.php`)

- **MA226** Lista "Calibração de Equipamentos" (`M/pages/calibration.php:126-160`,
  `:259-360`), exige `calibration.view`: **todas** as calibrações da
  unidade (não só a última de cada equipamento), por `next_date ASC`
  (desempate pelo id no app); filtros `status` = `all` (padrão), `overdue`
  (`next_date < hoje`), `due_soon` (`entre hoje e hoje + 30`), `ok`
  (`> hoje + 30`) e `equipment_id` (inteiro > 0; o select lista todos os
  equipamentos da unidade, "nome (código)", `:162`); colunas Equipamento
  (nome e código), Calibrado em, Próxima (`d/m/Y`), Situação, Resultado
  (rótulo de `ResultadoCalibracao`: "Conforme", "Não conforme", "Com
  ressalvas"), Órgão (ou "-"), Certificado ("Ver" quando há) e Ações
  (Histórico; Executar com `calibration.create`; Editar com
  `calibration.edit`; Excluir com `calibration.delete`, "Excluir este
  registro?"). Vazio → "Nenhuma calibração cadastrada.". Valor de `status`
  fora dos quatro vale como `all` (paridade).
- **MA227** Situação (`calibStatus`, `:189-200`): dias até `next_date` < 0
  "Vencida", ≤ 15 "Urgente", ≤ 30 "A vencer", senão "Em dia"; data ilegível
  → "Indefinido" (no app não ocorre: a coluna é `DATE NOT NULL`; a data zero
  conta como vencida? Não: `0000-00-00` é lida como ausente, XM29, e vira
  "Indefinido").
- **MA228** Cartões (`:166-182`): da **maior** `next_date` por equipamento
  da unidade, "Vencidas" (`< hoje`), "Vencem em 30 dias" (entre hoje e
  hoje + 30) e "Equipamentos com histórico" (quantos equipamentos têm
  calibração).
- **MA229** Registrar calibração (`:22-82`, modal "Nova Calibração"
  `:448-520`, `calibration.create`): Equipamento, Data da calibração (padrão
  hoje), Próxima calibração, Órgão responsável, Responsável, Resultado
  (padrão "conforme"; valor fora do ENUM vira "conforme", paridade), Custo
  (`(float) str_replace(',', '.', …)`: aceita vírgula), Observações,
  Certificado. Ordem das checagens: "Equipamento, data da calibração e
  próxima data são obrigatórios." → "Data da calibração ou próxima
  calibração inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100)." →
  equipamento da unidade, senão "Equipamento inválido." → certificado
  (MA230). Grava com `created_by`; audita `create equipment_calibrations`;
  "Calibração registrada!"; erro do banco → "Erro ao salvar calibração.".
  Tetos das colunas no app: órgão e responsável 200, custo até
  9 999 999 999,99 (`DECIMAL(12,2)`), observações 65 535 bytes.
- **MA230** Certificado (`:58-66`, `M/config.php:309-379`): opcional; até
  5 MB; MIME real `application/pdf`, `image/jpeg`, `image/png`, `image/gif`
  ou `image/webp` e extensão declarada coerente; nome
  `AAAAMMDD_HHMMSS_<12 hex>.<ext>` na subpasta `calibrations` (o token
  gravado é `calibrations/<nome>`); falha → "Falha no upload do certificado
  (aceitos: PDF, JPG, PNG; máx 5MB)." e nada é gravado. Na edição, sem
  arquivo novo, o certificado atual fica (`:84-105`). No PHP o link "Ver" é
  público (`uploadUrl`); no app, só com login e `calibration.view`, na raiz
  privada (DM105).
- **MA231** Editar (`:84-112`, modal "Editar calibração — <nome>"
  `:522-600`, `calibration.edit`, "Substituir certificado (opcional)",
  "Atual: ver certificado") e excluir (`:117-124`, `calibration.delete`,
  "Registro de calibração removido."): na unidade; auditam `update` e
  `delete equipment_calibrations`; "Calibração atualizada!". Sucesso com id
  inexistente no PHP (PDM104; no app 404, XM106). O arquivo do certificado
  trocado ou da calibração excluída **fica** no disco (paridade: é prova da
  RDC; PDM108 registra o órfão).
- **MA232** "Executar calibração" (`:211-256`, `action=execute&equipment_id`,
  `calibration.create`): equipamento da unidade (senão "Equipamento
  inválido." e volta à lista); título "Executar calibração: <nome>";
  formulário da MA229 com o equipamento fixo e a data de hoje;
  "Registrar calibração".
- **MA233** Histórico do equipamento (`:415-445`): as 20 calibrações por
  `calibration_date DESC` (desempate pelo id no app), colunas Data, Próxima,
  Resultado, Órgão ("—"), Responsável ("—"), Custo ("R$ x" com
  `number_format(…, 2, ',', '.')`). Um modal por **linha** da lista no PHP
  (N consultas); no app, sob demanda.
- **MA234** Botões "CSV" e "Imprimir/PDF" (`:261-262`): levam o filtro de
  `status` (não o de equipamento) para o MA263; no PHP aparecem a todos; no
  app só com `export.view` e `calibration.view` (XM114).

#### X. Calendário (`calendar.php`)

- **MA235** Mês (`M/pages/calendar.php:14-60`), exige `calendar.view`:
  `month=AAAA-MM`; fora do padrão, mês fora de 1–12 ou ano fora de
  2000–2100 → o mês atual (São Paulo no app); título "Calendário — <Mês
  Ano>" com os nomes em português; botões mês anterior, próximo e "Hoje";
  grade começando na segunda-feira, o dia de hoje marcado, legenda
  (Manutenção azul, Calibração laranja).
- **MA236** Eventos (`:62-100`, `:140-200`): planos `active` da unidade com
  `next_date` no mês (título + " - " + equipamento, quando há) e **todas**
  as calibrações da unidade com `next_date` no mês ("Calibração: <nome>");
  na célula, até 3 eventos cortados com `mb_strimwidth(…, 0, 25, '...')` e
  "+N mais"; abaixo, "Eventos de <Mês Ano> (N)" com Data, Tipo
  ("Manutenção"/"Calibração") e Descrição, por data (no mesmo dia, os
  planos antes das calibrações; desempate pelo id no app). Vazio → o cartão
  da lista não aparece (fid2-04). O corte com `mb_strimwidth` conta largura (caractere largo
  conta 2) — no app, a mesma regra numa função de `packages/shared`
  (`cortarComoMbStrimwidth`), provada contra o PHP.

#### Y. Estoque (`stock.php`)

- **MA237** Lista "Estoque de Peças" (`M/pages/stock.php:300-400`), exige
  `stock.view`: busca `filter` (`LIKE` em nome ou código; `%`/`_` escapados
  no app, XM13), `filter_stock` = `low` (`quantity <= min_quantity`, ativas
  e inativas) ou `ok`; por nome; paginada de 20 (`pg`, MA20); colunas Código
  ("—"), Nome, Qtd. (em vermelho quando ≤ mínimo), Mín., Unidade, Custo
  Unit. ("R$ x"), Status, Ações (Editar sempre; Excluir com `stock.delete`,
  "Tem certeza que deseja excluir esta peça?"). Vazio → "Nenhuma peça
  cadastrada.". "Nova Peça" com `stock.create`.
- **MA238** Nova peça (`:17-51`, modal `:420-480`, `stock.create`): Nome
  (obrigatório: "Nome da peça é obrigatório."), Código (vazio → nulo),
  Unidade (padrão "un"; o campo vazio grava texto vazio, paridade), Quantidade
  Inicial (`max(0, int)`), Qtd. Mínima (`max(0, int)`, padrão 5), Custo
  Unitário (`max(0, float)`), Fornecedor, Localização, Descrição; com
  quantidade > 0 grava também a movimentação `entry` "Estoque inicial" com
  `created_by`; audita `create parts`; "Peça adicionada ao estoque!". No PHP
  as duas gravações não estão numa transação (PDM105; no app, XM107).
- **MA239** Tela de edição "Editar Peça: <nome>" (`:163-290`): peça da
  unidade (senão "Peça não encontrada." e volta); campos Nome, Código,
  Unidade, Qtd. Mínima, Custo Unitário (R$), Status, Fornecedor,
  Localização, Descrição, "Salvar Alterações" (`stock.edit`, `:55-81`:
  "Nome é obrigatório.", audita `update parts`, "Peça atualizada!"); a
  quantidade não se edita aqui (só por movimentação). O PHP abre a tela com
  o formulário a quem só tem `stock.view` (o envio dá 403); no app, os
  mesmos dados só para leitura (XM115).
- **MA240** Movimentação (`:85-118`, cartão "Lançar Movimentação (Qtd.
  atual: N)", `stock.create`): Tipo "Entrada", "Saída" ou "Ajuste (definir
  qtd.)" (fora disso: "Tipo de movimentação inválido."), Quantidade
  (`max(1, int)`), Motivo (opcional, "Motivo..."); numa transação grava a
  movimentação (com `created_by`) e muda o saldo: entrada soma, saída
  `GREATEST(0, quantidade - q)` (não fica negativo, mas a movimentação grava
  a quantidade pedida, PDM107), ajuste define o saldo (mínimo 1: ajustar
  para zero é impossível, PDM106); audita `stock_movement parts <id>` com
  detalhes `<tipo>: <q>`; "Movimentação registrada!". O PHP não confere a
  peça na unidade (PDM102; no app XM105). Motivo até 255 caracteres.
- **MA241** Histórico de movimentações (`:170-290`): as 20 mais recentes por
  `created_at DESC` com Data (`d/m/Y H:i`), Tipo (rótulo), Quantidade,
  Motivo e Usuário (`users.name`); vazio → "Nenhuma movimentação.".
- **MA242** Excluir peça (`:122-150`, `stock.delete`): usada em alguma OS
  (`man_os_parts`) → "Esta peça já foi usada em ordens de serviço e não pode
  ser excluída. Para tirá-la de uso, edite a peça e mude a situação para
  Inativo."; senão, numa transação, apaga as movimentações e a peça; audita
  `delete parts`; "Peça removida do estoque.".

#### Z. Técnicos (`technicians.php`)

- **MA243** Lista "Equipe Técnica" (`M/pages/technicians.php:65-130`), exige
  `technicians.view`: por nome; "N técnico(s) cadastrado(s)"; colunas Nome,
  Especialidade, Telefone, Email, CREA ("—"), Status ("Disponível",
  "Ocupado", "Folga", "Inativo"); ações Editar (`technicians.edit`) e
  Excluir (`technicians.delete`, "Excluir o técnico '<nome>'?"); vazio →
  "Nenhum técnico cadastrado.".
- **MA244** Novo técnico (`:15-31`, modal `:136-180`, `technicians.create`;
  "Ex: Eletromecânica" na especialidade) e edição (`:33-50`, modal "Editar:
  <nome>" com Status, `technicians.edit`): "Nome é obrigatório.";
  especialidade, telefone, e-mail e CREA vazios → nulo; o novo nasce
  `available`; auditam `create`/`update technicians`; "Técnico
  adicionado!"/"Técnico atualizado!". Excluir (`:52-58`): "Técnico
  removido.". O PHP aceita qualquer status (PDM101; no app XM104) e não
  confere o formato do e-mail nem do telefone (paridade: o app só põe os
  tetos das colunas, 200/150/20/150/50). `user_id` não é usado pelas telas.
- **MA245** Dado pessoal: nome, telefone, e-mail e CREA são dados de pessoa
  (o anonimizador os troca). Nunca vão para log, journal, auditoria (só o
  id, como o PHP) nem para a busca global além do que a parte (a) já mostra
  (MA90). As OS continuam atribuídas a `users`, não a técnicos (DM103).

#### AA. Limpeza (`cleaning.php`)

- **MA246** "Checklists de Limpeza" (`M/pages/cleaning.php:171-334`,
  `action=plans`, `cleaning.view`): por título; colunas Título, Setor
  ("Qualquer"), Tipo ("Concorrente", "Terminal", "Preparatória"),
  Frequência ("Diária", "Semanal", "Quinzenal", "Mensal", "Sob demanda"),
  Itens (contagem), Status (o valor cru, paridade); ações Executar
  (`cleaning.create`), Editar (`cleaning.edit`), Excluir (`cleaning.delete`,
  "Excluir este checklist?"); vazio → "Nenhum checklist cadastrado.".
- **MA247** Novo checklist (modal "Novo checklist", placeholders "Ex: Limpeza
  concorrente — UTI" e "Um item por linha"; `:29-70`, `cleaning.create`) e
  edição (`cleaning.edit`): Título, Setor (ativos da unidade; "Qualquer" = 0
  → nulo), Tipo, Frequência, Itens (uma linha cada, aparadas, vazias fora),
  Instruções; sem título ou sem item → "Título e ao menos um item de
  checklist são obrigatórios."; os itens vão para `checklist_items` como
  JSON (`json_encode` com `JSON_UNESCAPED_UNICODE`: acentos crus, barras
  escapadas `\/`; o app grava o mesmo texto, para o PHP e o app lerem
  igual); auditam `create`/`update cleaning_schedules`; "Checklist criado!"
  / "Checklist atualizado.". O status não muda pela tela. Tipo e frequência
  aceitos como vieram (PDM101; no app XM104).
- **MA248** Excluir checklist (`:73-80`): "Checklist removido."; as execuções
  ficam com `schedule_id` nulo (chave `SET NULL`) e passam a mostrar "—" no
  checklist.
- **MA249** "Registrar execução de limpeza" (`:336-490`, `action=record`,
  `cleaning.create`): sem checklist escolhido, "Selecione um checklist:"
  com os ativos da unidade (vazio → "Nenhum checklist cadastrado. Criar um
  agora."); com ele, o formulário: Setor ("— (usar setor do checklist)" +
  ativos), "Responsável pela execução" (padrão o nome da sessão), uma caixa
  por item, "Foto (opcional)" (`.jpg,.jpeg,.png,.webp`), a assinatura num
  quadro de 500×140 (vazia não vai), Observação, "Registrar execução".
- **MA250** Gravação da execução (`:84-152`): assinatura só se começar com
  `data:image/png;base64,` e tiver até 150 000 caracteres (senão nula, em
  silêncio); com o checklist da unidade, o tipo é o do checklist e o setor
  vazio herda o do checklist; sem responsável → "Informe o nome do
  responsável pela execução."; conformidade = `round(marcados * 100 /
itens do checklist)` (nula sem itens); foto opcional na subpasta
  `cleaning` (falha some em silêncio); `checked_items` =
  `json_encode(array_values(array_map('intval', checked)))` — um 0/1 **por
  posição** do item, na ordem do formulário; grava `executed_by_user` = a
  pessoa; audita `create cleaning_executions` com detalhes
  `compliance=<n>` ou `compliance=n/a`; "Execução de limpeza registrada.".
  O PHP grava o `schedule_id` mesmo de outra unidade ou inexistente (erro
  de chave estrangeira na tela) e o setor sem conferir (PDM102, PDM110);
  conformidade passa de 100 com um envio forjado (PDM109); no app XM105,
  XM109. O app guarda também a cópia dos itens (DM107).
- **MA251** Lista "Execuções de limpeza" (`:492-630`, `cleaning.view`):
  filtros Setor, Tipo (só os três; outro valor não filtra), De (padrão
  hoje − 30) e Até (padrão hoje), datas inválidas valem como em branco
  (D10/D11); por `executed_at DESC`, **até 200** (PDM111; no app XM116);
  cartões dos últimos 30 dias (`NOW() - 30 dias`): "Execuções (30d)",
  "Conformidade média" (`round(média)%` ou "—") e "100% conformes"; colunas
  Data/Hora (`d/m/Y H:i`), Setor ("—"), Tipo, Checklist ("—"), Responsável,
  Conformidade (selo ≥ 90 verde, ≥ 70 amarelo, senão vermelho; "—" sem
  valor), Anexos (foto; assinatura num modal "Assinatura — <responsável>" /
  "Registrada em …"); vazio → "Nenhuma execução no período.". Botões "CSV" e
  "Imprimir" (MA264; no app só com `export.view`, XM114), "Checklists" e
  "Registrar" (`cleaning.create`). O PHP lê `ce.*` (com a assinatura, até
  150 KB por linha) para as 200 linhas; o app não lê a assinatura na lista
  (XM118).
- **MA252** Setor inativo (U7, `:289-314`): o formulário de edição do
  checklist mostra o setor atual inativo marcado, com "(inativo)", e salvar
  sem mexer o mantém. O app reproduz (XM10 da parte a).

#### AB. Inspeções (`inspections.php`)

- **MA253** "Rotas de Inspeção" (`M/pages/inspections.php:151-288`,
  `action=routes`, `inspections.view`): por título; colunas Título,
  Descrição (`mb_strimwidth(…, 0, 60, '...')` ou "—"), Locais (contagem),
  Status (cru); ações Executar (`inspections.create`), Editar
  (`inspections.edit`), Excluir (`inspections.delete`, "Excluir esta
  rota?"); vazio → "Nenhuma rota cadastrada.".
- **MA254** Nova rota (modal "Nova rota de inspeção", "Ex: Ronda noturna -
  Bloco A", "Locais (um por linha)"; `:21-64`, `inspections.create`) e edição
  (com Status "Ativa"/"Inativa", `inspections.edit`): Título, Descrição,
  Locais (uma linha cada, JSON como o MA247); sem título ou sem local →
  "Título e ao menos um local são obrigatórios."; auditam
  `create`/`update inspection_routes`; "Rota de inspeção criada!" / "Rota
  atualizada."; erro → "Erro ao salvar rota. Verifique os dados e tente
  novamente.". Excluir (`:68-79`): "Rota removida." / "Erro ao remover
  rota."; **as execuções da rota saem junto** (chave `CASCADE`; DM108).
- **MA255** "Executar Inspeção" (`:290-412`, `action=execute`,
  `inspections.create`): sem rota, "Selecione uma rota de inspeção:" com as
  ativas (vazio → "Nenhuma rota ativa. Criar uma agora."); com ela, Executor
  (padrão o nome da sessão), "Pontos de inspeção" com OK (marcado),
  Falha e N/A por local e "Observação (opcional)", "Foto (opcional)",
  "Observação geral", "Registrar inspeção".
- **MA256** Gravação (`:83-141`): sem rota ou executor → "Rota e nome do
  executor são obrigatórios."; rota fora da unidade → "Rota não encontrada."
  (erro na consulta: "Erro ao validar rota."); cada ponto vira
  `{location, status, observation}` com status `pass`/`fail`/`na` (outro →
  `na`); o **local vem do campo oculto do formulário** (PDM112; no app, da
  rota, XM110); foto opcional na subpasta `inspections`; grava
  `executed_by` = a pessoa e `executed_by_name`; audita `create
inspection_executions`; "Inspeção registrada com sucesso!"; erro → "Erro
  ao registrar inspeção. Verifique os dados e tente novamente.".
- **MA257** Lista "Inspeções" (`:414-500`, `inspections.view`): por
  `created_at DESC`, até 200 (XM116); cartão "Inspeções (30d)"; colunas Data
  (`d/m/Y H:i`), Rota ("—"), Executor, "% OK" (`round(ok * 100 / pontos)%
(ok/pontos)`, N/A conta nos pontos; selo ≥ 90/≥ 70), Obs
  (`mb_strimwidth(…, 0, 40, '...')`), Anexos (foto); vazio → "Nenhuma
  inspeção registrada.". Botões "Rotas" e "Nova inspeção"
  (`inspections.create`). Os resultados por ponto não aparecem em tela
  nenhuma do PHP (PDM113; DM109).

#### AC. Indicadores (`indicators.php`)

- **MA258** "Indicadores e KPIs" (`M/pages/indicators.php:93-140`),
  `indicators.view`, com o botão "Dashboard": cartões MTTR, MTBF,
  Disponibilidade, Total OS, "Manut. Atrasadas" (planos ativos com
  `next_date < hoje`) e "Estoque Baixo" (peças ativas no mínimo ou abaixo).
  **MTTR**: a definição do painel (MA203, DM104) com o mesmo formato
  ("12,5h"); o PHP usa aqui `AVG(TIMESTAMPDIFF(HOUR, started_at,
completed_at))` de todas as OS concluídas, `round(…, 1)` (XM102).
  **MTBF** (`:30-48`): por equipamento, as OS corretivas por `created_at`,
  a média dos intervalos positivos em dias, `round(…, 1)` + "d" (ou "—");
  no app as datas são lidas como São Paulo (`isoSaoPaulo`), em páginas por
  chave, com o mesmo resultado na hora repetida do horário de verão antigo
  (a lição dos totais do histórico, §7.1). **Disponibilidade**:
  `round(mtbf * 24 * 100 / (mtbf * 24 + mttr), 1)`, ou 100 sem MTBF ou sem
  MTTR (`:50-52`), com o MTTR adotado.
- **MA259** Tabelas (`:141-250`): "OS por Status" (ordem fixa dos 5, contagem,
  `round(…, 1)%` e barra colorida), "OS por Tipo" e "Equipamentos por
  Criticidade" (na ordem do `GROUP BY`; o app ordena pelo ENUM, que é a
  ordem que o MariaDB devolve), "OS por Mês (Últimos 6 Meses)" (só os meses
  com OS, rótulo `AAAA-MM` cru, barra pela razão ao maior, `round`); vazio
  → "Sem dados.". A faixa dos 6 meses é a do painel (MA206).

#### AD. Mapa de calor (`heatmap.php`)

- **MA260** "Mapa de Calor por Setor" (`M/pages/heatmap.php:16-240`),
  `heatmap.view`: `period` 30, 90 ou 365 (outro → 30), botões "30d", "90d",
  "365d"; desde `hoje − N dias 00:00`; por setor **ativo** da unidade, as OS
  dos equipamentos do setor (OS sem equipamento não contam; o setor é o
  **atual** do equipamento) e "QR" = quantos **locais** QR o setor tem (não
  chamados; PDM114); total = OS + QR; por OS decrescente (desempate pelo
  nome no app); cartões "OS no período", "Locais QR", "Setores ativos";
  gráfico de barras horizontais ("Ordens de Serviço", "Locais QR") no
  cartão "Chamados por Setor — Últimos 30 dias/Últimos 90 dias/Último ano";
  tabela Setor, OS, QR, Total, "Volume relativo" (`round(total * 100 /
maior)`, cor ≥ 75 e ≥ 40); vazio → "Nenhum setor cadastrado.".

#### AE. Relatório ANVISA (`anvisa_report.php`)

- **MA261** "Relatório ANVISA" (`M/pages/anvisa_report.php:18-260`),
  `anvisa.view`, três seções com contagem no título e nos cartões
  ("Calibrações Vencidas", "Manutenções Atrasadas", "Sem Plano
  Preventivo"): (1) para cada equipamento da unidade (qualquer status), a
  calibração de **maior `calibration_date`** (desempate pelo id no app), se
  a `next_date` dela já passou: Identificação (código formatado),
  Equipamento (link para o histórico), N/S, Setor, Última Calibração,
  Vencimento, Dias Atraso (`(int)((agora − next_date 00:00) / 86400)` + "d";
  no app a diferença de dias de calendário em São Paulo, que dá o mesmo
  número fora da troca de horário), Órgão, Resultado; vazio → "Nenhuma
  calibração vencida."; (2) planos ativos com `next_date < hoje` (Plano,
  Equipamento, Setor, Frequência, Data Prevista, Dias Atraso, Última
  Execução); vazio → "Nenhuma manutenção atrasada."; (3) equipamentos
  **ativos** sem plano ativo (Identificação, Equipamento, N/S, Setor,
  Criticidade, "Criar plano"); vazio → "Todos os equipamentos possuem plano
  preventivo.".
- **MA262** Botões (`:100-101`): "CSV Calibrações" (todas, sem filtro) e
  "Imprimir" (calibrações vencidas) — o MA263; no app só com `export.view`
  e `calibration.view` (XM114). "Criar plano" leva a
  `maintenance&action=add&equipment_id=<id>`, que o PHP ignora (abre a lista
  sem o modal; PDM115); no app abre "Novo Plano" com o equipamento escolhido
  (DM111), só para quem tem `maintenance.create`.

#### AF. Exportações de calibração e limpeza (MA96)

- **MA263** Calibrações (`M/export.php:81-139`): `export.view` (e
  `calibration.view` no app, XM8); filtro `status`
  (`overdue`/`due_soon`/`ok`, mesmas faixas da MA226; sem filtro de
  equipamento); todas as linhas da unidade por `next_date ASC`; colunas
  Equipamento, Identificação (código formatado), Cód. patrimonial (o
  `code`), Data, Próxima (`d/m/Y`), Resultado (rótulo), Órgão, Responsável,
  Custo ("R$ x"), Observações; auditoria `export equipment_calibrations`
  sem id, `count=<n> format=<csv|print>`; arquivo
  `calibracoes_AAAAMMDD_HHMMSS.csv`; título da impressão "Histórico de
  Calibrações". Formato e neutralização de fórmula da MA93–MA94 e XM7; teto
  de 20 000 linhas como o das OS.
- **MA264** Limpeza (`M/export.php:187-227`): `export.view` (e
  `cleaning.view`); todas as execuções da unidade por `executed_at DESC`
  (sem os filtros da tela, paridade); colunas Data/Hora (`d/m/Y H:i`),
  Setor, Tipo (rótulo), Checklist, Responsável, Conformidade ("N%" ou
  vazio), Observação; auditoria `export cleaning_executions`; arquivo
  `limpeza_AAAAMMDD_HHMMSS.csv`; título "Execuções de Limpeza". Mesmo teto.

#### AG. Menu, entrada, tradutor e destinos

- **MA265** Menu (MA6, `M/module.php:180-239`): entram, nas posições do PHP
  e com o `.view` de cada um, Dashboard e Calendário (Principal); Estoque,
  Manutenção, Calibração, Limpeza, Inspeções e Técnicos (Gestão);
  Indicadores, Mapa de Calor e ANVISA (Relatórios). Com a parte (b) o menu
  do app fica igual ao closure do PHP, e o filtro do diferencial do menu
  (`manutencao-tradutor`) deixa de tirar chaves.
- **MA266** Entrada `/manutencao` (MA7): vai ao Painel para quem tem
  `dashboard.view`; sem ele, ao primeiro item do menu que a pessoa alcança
  (a regra da parte a). O PHP manda ao Painel sempre e mostra 403 a quem não
  tem `dashboard.view` (paridade da porta; a entrada melhor é a da parte a).
- **MA267** Tradutor (`enderecosAntigos.ts`): os destinos da parte (b)
  substituem o `exato: false` de MA101 (tabela em §18.3.4). `page` e
  `action` lidos como o PHP; ids por `inteiroPositivoPhp`; `month` só no
  padrão `AAAA-MM`; `period` só 30/90/365; `status` só os quatro valores;
  nenhum destino sai do domínio (NC64).
- **MA268** Destinos dos destaques e das notificações: os destaques de MA87
  (`destaquesDoModulo`) ganham destino (plano atrasado → Preventivas;
  estoque baixo → a peça), e os links gravados pela rotina (MA218–MA225)
  abrem pela tradução de MA267 (nunca o link cru, XM15).

#### AH. Auditoria — exatamente como o PHP grava (parte b)

Mesmas regras de §2.Q (`audit_log`, módulo `manutencao`, `details` texto,
`entity_id` texto).

| Ação             | Entidade                 | Id  | Detalhes                             | Origem                        |
| ---------------- | ------------------------ | --- | ------------------------------------ | ----------------------------- |
| `create`         | `maintenance_plans`      | id  | —                                    | `M/pages/maintenance.php:35`  |
| `update`         | `maintenance_plans`      | id  | —                                    | `M/pages/maintenance.php:62`  |
| `execute`        | `maintenance_plans`      | id  | —                                    | `M/pages/maintenance.php:119` |
| `delete`         | `maintenance_plans`      | id  | —                                    | `M/pages/maintenance.php:133` |
| `create`         | `equipment_calibrations` | id  | —                                    | `M/pages/calibration.php:80`  |
| `update`         | `equipment_calibrations` | id  | —                                    | `M/pages/calibration.php:107` |
| `delete`         | `equipment_calibrations` | id  | —                                    | `M/pages/calibration.php:122` |
| `create`         | `parts`                  | id  | —                                    | `M/pages/stock.php:46`        |
| `update`         | `parts`                  | id  | —                                    | `M/pages/stock.php:76`        |
| `stock_movement` | `parts`                  | id  | `<entry\|exit\|adjustment>: <q>`     | `M/pages/stock.php:112`       |
| `delete`         | `parts`                  | id  | —                                    | `M/pages/stock.php:142`       |
| `create`         | `technicians`            | id  | —                                    | `M/pages/technicians.php:28`  |
| `update`         | `technicians`            | id  | —                                    | `M/pages/technicians.php:47`  |
| `delete`         | `technicians`            | id  | —                                    | `M/pages/technicians.php:56`  |
| `create`         | `cleaning_schedules`     | id  | —                                    | `M/pages/cleaning.php:59`     |
| `update`         | `cleaning_schedules`     | id  | —                                    | `M/pages/cleaning.php:67`     |
| `delete`         | `cleaning_schedules`     | id  | —                                    | `M/pages/cleaning.php:78`     |
| `create`         | `cleaning_executions`    | id  | `compliance=<n>` ou `compliance=n/a` | `M/pages/cleaning.php:149`    |
| `create`         | `inspection_routes`      | id  | —                                    | `M/pages/inspections.php:51`  |
| `update`         | `inspection_routes`      | id  | —                                    | `M/pages/inspections.php:59`  |
| `delete`         | `inspection_routes`      | id  | —                                    | `M/pages/inspections.php:74`  |
| `create`         | `inspection_executions`  | id  | —                                    | `M/pages/inspections.php:136` |
| `export`         | `equipment_calibrations` | —   | `count=N format=<csv\|print>`        | `M/export.php:126`            |
| `export`         | `cleaning_executions`    | —   | `count=N format=<csv\|print>`        | `M/export.php:214`            |
| `cron_run`       | `system`                 | —   | `os=N calib=N stock=N codes=N`       | `M/cron/run.php:341`          |

- **MA269** O que **não** audita (paridade): as telas de leitura (painel,
  indicadores, mapa de calor, ANVISA, calendário, listas, históricos), as
  notificações e e-mails da rotina, a limpeza das notificações. Nenhuma
  auditoria leva nome, telefone, e-mail, CREA, motivo de movimentação,
  observação ou texto de checklist: só ids, tipos e números.
- **MA270** O registro da rotina e o journal levam só as contagens de MA223
  (nunca título de plano, nome de equipamento, de peça ou de gestor); o
  plano que falha no passo 1 sai no journal só com o id ("ERRO no plano #N
  (passo preventivas).", seg2-01).

#### AI. Arquivos, gestos e sessão (o que o SPA precisa)

- **MA271** Arquivos: certificados (`calibrations/`), fotos de limpeza
  (`cleaning/`) e de inspeção (`inspections/`) seguem a regra da foto da OS
  (DM4, DM105): os novos vão para a raiz privada do perfil `manutencao`
  (`STORAGE_DIR/uploads/manutencao/<subpasta>`), o token gravado continua
  `<subpasta>/<nome>` (o PHP e o app leem igual), os antigos são lidos da
  pasta pública até o dia D, e tudo é servido só com login e o `.view` do
  recurso, com `Content-Disposition` e `nosniff` do serviço de arquivos. A
  assinatura da limpeza é dado do banco (PNG em base64), mostrada só a quem
  tem `cleaning.view`, carregada sob demanda.
- **MA272** Gestos do SPA: cada gravação desliga o botão até a resposta
  (clique duplo não cria duas execuções, duas OS nem duas movimentações); o
  envio cancelado (fechar o modal, sair da tela, queda de rede) não deixa
  gravação pela metade (uma transação por ação; o arquivo recém-enviado é
  apagado se o banco falhar, XM112); duas abas na mesma tela: a segunda vê
  o 409 do "Gerar OS" (XM103) e as listas se atualizam ao voltar ao foco;
  outra pessoa no mesmo navegador: o rascunho do formulário de limpeza e de
  inspeção não fica guardado no navegador (dados de execução não vão para
  `localStorage`).

### 18.3 Superfície nova (parte b)

#### 18.3.1 API autenticada — `{BASE_PATH}/api/manutencao/...`

As regras do §3.1 (contexto autenticado, `moduloAtivoExigido`, `config.perm`
em toda rota, `auditarRecusaDeCsrf` nas que gravam, `ErroApi`). Arquivos em
multipart pelo serviço de arquivos do núcleo (perfil `manutencao`, 5 MB).

| Método | Caminho                                      | `config.perm`                            | Contrato                                                       | PHP                                             |
| ------ | -------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------- |
| GET    | `/painel`                                    | `dashboard.view`                         | → `PainelResposta`                                             | `page=dashboard`                                |
| GET    | `/preventivas`                               | `maintenance.view`                       | → `ListaPlanosResposta`                                        | `page=maintenance`                              |
| GET    | `/preventivas/opcoes`                        | `maintenance.view`                       | → `OpcoesPlano` (equipamentos ativos)                          | (select do modal)                               |
| POST   | `/preventivas`                               | `maintenance.create`                     | `PlanoEntrada` → `GravacaoPlanoResposta`                       | POST `action=add`                               |
| PUT    | `/preventivas/:id`                           | `maintenance.edit`                       | `PlanoEdicaoEntrada` → `MensagemResposta`                      | POST `action=edit`                              |
| POST   | `/preventivas/:id/executar`                  | `maintenance.edit`                       | `ExecucaoPlanoEntrada` → `ExecucaoPlanoResposta` (409 corrida) | POST `action=execute`                           |
| DELETE | `/preventivas/:id`                           | `maintenance.delete`                     | → `MensagemResposta`                                           | POST `action=delete`                            |
| GET    | `/preventivas/:id/historico`                 | `maintenance.view`                       | → `HistoricoPlanoResposta`                                     | (modal "Histórico")                             |
| GET    | `/calibracoes`                               | `calibration.view`                       | `FiltroCalibracoes` → `ListaCalibracoesResposta`               | `page=calibration`                              |
| GET    | `/calibracoes/opcoes`                        | `calibration.view`                       | → `OpcoesCalibracao`                                           | (selects)                                       |
| POST   | `/calibracoes`                               | `calibration.create`                     | multipart `CalibracaoEntrada` + `certificado`                  | POST `action=add`                               |
| POST   | `/calibracoes/:id`                           | `calibration.edit`                       | multipart `CalibracaoEntrada` + `certificado`                  | POST `action=edit`                              |
| DELETE | `/calibracoes/:id`                           | `calibration.delete`                     | → `MensagemResposta`                                           | POST `action=delete`                            |
| GET    | `/calibracoes/equipamento/:id`               | `calibration.view`                       | → `HistoricoCalibracaoResposta`                                | (modal "Histórico"; `action=execute`)           |
| GET    | `/calibracoes/:id/certificado`               | `calibration.view`                       | o arquivo (`Content-Disposition`, `nosniff`)                   | link público `uploads/manutencao/calibrations/` |
| GET    | `/calibracoes/csv`, `/calibracoes/impressao` | `todas: [export.view, calibration.view]` | `ConsultaExportacaoCalibracoes`                                | `page=export&type=calibrations`                 |
| GET    | `/calendario`                                | `calendar.view`                          | `ConsultaCalendario` → `CalendarioResposta`                    | `page=calendar`                                 |
| GET    | `/estoque`                                   | `stock.view`                             | `FiltroEstoque` → `ListaEstoqueResposta`                       | `page=stock`                                    |
| GET    | `/estoque/:id`                               | `stock.view`                             | → `PecaDetalhe` (peça e 20 movimentações)                      | `action=edit&id`                                |
| POST   | `/estoque`                                   | `stock.create`                           | `PecaEntrada` → `GravacaoPecaResposta`                         | POST `action=add`                               |
| PUT    | `/estoque/:id`                               | `stock.edit`                             | `PecaEdicaoEntrada` → `MensagemResposta`                       | POST `action=edit`                              |
| POST   | `/estoque/:id/movimentacoes`                 | `stock.create`                           | `MovimentacaoEntrada` → `MensagemResposta`                     | POST `action=movement`                          |
| DELETE | `/estoque/:id`                               | `stock.delete`                           | → `MensagemResposta` (422 peça usada)                          | POST `action=delete`                            |
| GET    | `/tecnicos`                                  | `technicians.view`                       | → `ListaTecnicosResposta`                                      | `page=technicians`                              |
| POST   | `/tecnicos`                                  | `technicians.create`                     | `TecnicoEntrada`                                               | POST `action=add`                               |
| PUT    | `/tecnicos/:id`                              | `technicians.edit`                       | `TecnicoEdicaoEntrada`                                         | POST `action=edit`                              |
| DELETE | `/tecnicos/:id`                              | `technicians.delete`                     | → `MensagemResposta`                                           | POST `action=delete`                            |
| GET    | `/limpeza/checklists`                        | `cleaning.view`                          | → `ListaChecklistsResposta` (com as opções de setor)           | `action=plans`                                  |
| POST   | `/limpeza/checklists`                        | `cleaning.create`                        | `ChecklistEntrada`                                             | POST `action=plan_add`                          |
| PUT    | `/limpeza/checklists/:id`                    | `cleaning.edit`                          | `ChecklistEntrada`                                             | POST `action=plan_edit`                         |
| DELETE | `/limpeza/checklists/:id`                    | `cleaning.delete`                        | → `MensagemResposta`                                           | POST `action=plan_delete`                       |
| GET    | `/limpeza/execucoes`                         | `cleaning.view`                          | `FiltroExecucoesLimpeza` → `ListaExecucoesLimpezaResposta`     | `page=cleaning`                                 |
| GET    | `/limpeza/execucoes/:id`                     | `cleaning.view`                          | → `DetalheExecucaoLimpeza` (DM109)                             | (não existe no PHP)                             |
| POST   | `/limpeza/execucoes`                         | `cleaning.create`                        | multipart `ExecucaoLimpezaEntrada` + `foto`                    | POST `action=record`                            |
| GET    | `/limpeza/execucoes/:id/foto`                | `cleaning.view`                          | o arquivo                                                      | link público `uploads/manutencao/cleaning/`     |
| GET    | `/limpeza/csv`, `/limpeza/impressao`         | `todas: [export.view, cleaning.view]`    | —                                                              | `page=export&type=cleaning`                     |
| GET    | `/inspecoes/rotas`                           | `inspections.view`                       | → `ListaRotasResposta`                                         | `action=routes`                                 |
| POST   | `/inspecoes/rotas`                           | `inspections.create`                     | `RotaEntrada`                                                  | POST `action=add_route`                         |
| PUT    | `/inspecoes/rotas/:id`                       | `inspections.edit`                       | `RotaEdicaoEntrada`                                            | POST `action=edit_route`                        |
| DELETE | `/inspecoes/rotas/:id`                       | `inspections.delete`                     | `ExclusaoRotaEntrada` → `MensagemResposta` (DM108)             | POST `action=delete_route`                      |
| GET    | `/inspecoes`                                 | `inspections.view`                       | → `ListaInspecoesResposta`                                     | `page=inspections`                              |
| GET    | `/inspecoes/:id`                             | `inspections.view`                       | → `DetalheInspecao` (DM109)                                    | (não existe no PHP)                             |
| POST   | `/inspecoes`                                 | `inspections.create`                     | multipart `ExecucaoInspecaoEntrada` + `foto`                   | POST `action=execute`                           |
| GET    | `/inspecoes/:id/foto`                        | `inspections.view`                       | o arquivo                                                      | link público `uploads/manutencao/inspections/`  |
| GET    | `/indicadores`                               | `indicators.view`                        | → `IndicadoresResposta`                                        | `page=indicators`                               |
| GET    | `/mapa-de-calor`                             | `heatmap.view`                           | `ConsultaMapaDeCalor` → `MapaDeCalorResposta`                  | `page=heatmap`                                  |
| GET    | `/anvisa`                                    | `anvisa.view`                            | → `AnvisaResposta`                                             | `page=anvisa-report`                            |

A edição de calibração usa `POST /calibracoes/:id` (multipart), como a
foto da OS na parte (a): o `PUT` multipart não passa pelo mesmo leitor de
arquivos do núcleo.

#### 18.3.2 Rotas da web — `{BASE_PATH}/...`

| Rota                                                       | Tela                                                       | Exige (pelo `/me`)   |
| ---------------------------------------------------------- | ---------------------------------------------------------- | -------------------- |
| `/manutencao`                                              | entrada: o Painel, ou o primeiro item do menu (MA266)      | acesso ao módulo     |
| `/manutencao/painel`                                       | Painel (MA201–MA209)                                       | `dashboard.view`     |
| `/manutencao/preventivas[?plano=N][&novo=1&equipamento=N]` | planos, novo, editar, gerar OS, histórico (MA210–MA216)    | `maintenance.view`   |
| `/manutencao/calibracao[?status&equipamento]`              | lista, cartões, modais, histórico (MA226–MA234)            | `calibration.view`   |
| `/manutencao/calibracao/executar?equipamento=N`            | executar calibração (MA232)                                | `calibration.create` |
| `/manutencao/calendario[?mes=AAAA-MM]`                     | calendário (MA235–MA236)                                   | `calendar.view`      |
| `/manutencao/estoque[?busca&saldo&pagina]`                 | lista e nova peça (MA237–MA238)                            | `stock.view`         |
| `/manutencao/estoque/:id`                                  | edição (ou leitura), movimentação, histórico (MA239–MA241) | `stock.view`         |
| `/manutencao/tecnicos`                                     | equipe técnica (MA243–MA244)                               | `technicians.view`   |
| `/manutencao/limpeza[?setor&tipo&de&ate]`                  | execuções, cartões, anexos (MA251)                         | `cleaning.view`      |
| `/manutencao/limpeza/checklists`                           | checklists (MA246–MA248)                                   | `cleaning.view`      |
| `/manutencao/limpeza/registrar[?checklist=N]`              | registrar execução (MA249–MA250)                           | `cleaning.create`    |
| `/manutencao/inspecoes`                                    | inspeções (MA257)                                          | `inspections.view`   |
| `/manutencao/inspecoes/rotas`                              | rotas (MA253–MA254)                                        | `inspections.view`   |
| `/manutencao/inspecoes/executar[?rota=N]`                  | executar inspeção (MA255–MA256)                            | `inspections.create` |
| `/manutencao/indicadores`                                  | indicadores (MA258–MA259)                                  | `indicators.view`    |
| `/manutencao/mapa-de-calor[?periodo=30\|90\|365]`          | mapa de calor (MA260)                                      | `heatmap.view`       |
| `/manutencao/anvisa`                                       | relatório ANVISA (MA261–MA262)                             | `anvisa.view`        |

#### 18.3.3 Comando da tarefa

| Tarefa              | O que faz (partes a + b)                                                                                        | Agenda                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `manutencao-rotina` | passo 0 (DM101), 1 preventivas, 2 calibrações, 3 estoque, 4 notificações lidas, 5 códigos, auditoria `cron_run` | `*-*-* *:05:00` (sem mudança) |

Registro em `settings tarefas.manutencao-rotina.ultima_execucao` com
`contagens: { atrasos, os, calibracoes, estoque, notificacoesApagadas,
codigos, restam }` (`Manutencao.ContagensRotinaManutencao`). `--simular`
conta sem gravar. O journal tem uma linha por passo, com o nome fixo do
passo e os números (o PHP imprime frases com os números e a mensagem do
erro; o app nunca imprime a mensagem com valores).

#### 18.3.4 Endereços antigos (destinos que substituem o `exato: false`)

| `index.php?m=manutencao&...`                                       | Destino                                                                  |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| sem `page`, `page=dashboard`                                       | `{BASE}/manutencao` (a entrada; MA266)                                   |
| `page=maintenance[&id=N]`                                          | `{BASE}/manutencao/preventivas[?plano=N]`                                |
| `page=maintenance&action=add[&equipment_id=N]`                     | `{BASE}/manutencao/preventivas?novo=1[&equipamento=N]` (DM111)           |
| `page=calibration[&status=overdue\|due_soon\|ok][&equipment_id=N]` | `{BASE}/manutencao/calibracao[?status=…][&equipamento=N]`                |
| `page=calibration&action=execute&equipment_id=N`                   | `{BASE}/manutencao/calibracao/executar?equipamento=N`                    |
| `page=calendar[&month=AAAA-MM]`                                    | `{BASE}/manutencao/calendario[?mes=AAAA-MM]` (fora do padrão: sem `mes`) |
| `page=stock[&filter&filter_stock=low\|ok&pg]`                      | `{BASE}/manutencao/estoque[?busca&saldo&pagina]`                         |
| `page=stock&action=edit&id=N`                                      | `{BASE}/manutencao/estoque/N`                                            |
| `page=technicians`                                                 | `{BASE}/manutencao/tecnicos`                                             |
| `page=cleaning[&sector_id&type&from&to]`                           | `{BASE}/manutencao/limpeza[?setor&tipo&de&ate]`                          |
| `page=cleaning&action=plans`                                       | `{BASE}/manutencao/limpeza/checklists`                                   |
| `page=cleaning&action=record[&schedule_id=N]`                      | `{BASE}/manutencao/limpeza/registrar[?checklist=N]`                      |
| `page=inspections`                                                 | `{BASE}/manutencao/inspecoes`                                            |
| `page=inspections&action=routes`                                   | `{BASE}/manutencao/inspecoes/rotas`                                      |
| `page=inspections&action=execute[&route_id=N]`                     | `{BASE}/manutencao/inspecoes/executar[?rota=N]`                          |
| `page=indicators`                                                  | `{BASE}/manutencao/indicadores`                                          |
| `page=heatmap[&period=30\|90\|365]`                                | `{BASE}/manutencao/mapa-de-calor[?periodo=N]` (outro: sem `periodo`)     |
| `page=anvisa-report`                                               | `{BASE}/manutencao/anvisa`                                               |
| `page=export&type=calibrations[&status][&format=csv]`              | `{BASE}/api/manutencao/calibracoes/csv[?status]`                         |
| `page=export&type=calibrations[&status]&format=print`              | `{BASE}/api/manutencao/calibracoes/impressao[?status]`                   |
| `page=export&type=cleaning[&format=csv\|print]`                    | `{BASE}/api/manutencao/limpeza/csv` ou `/impressao`                      |

Os links gravados pela rotina (MA218–MA225) e pelo GET antigo de
`notifications.php` (absolutos, MA100) caem nessas linhas; o `exato: false`
fica só para a página desconhecida. O teste é o `manutencao-tradutor`,
ampliado (cada linha acima, com valores fora do esperado e sem destino fora
do domínio).

#### 18.3.5 Configuração

Nenhuma variável nova: os tetos (`csvMaxLinhas`, listas de 200, tamanho dos
arquivos) ficam em `LIMITES_MANUTENCAO`/`LIMITES_GESTAO_MANUTENCAO`; o
e-mail segue `mail.enabled`; a limpeza do passo 4 segue `cleanup.enabled` e
`cleanup.notifications_days` (Administração).

### 18.4 Decisões tomadas por padrão (a confirmar pelo dono)

Cada uma isolada num ponto do código para trocar sem refazer o resto.

| #     | Decisão (padrão adotado)                                                                                                                                                                                                                                                                                                                                                                                                                                              | Alternativas                                                                               | Onde trocar                                        |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| DM101 | **Resolve a DM1: o aviso "Manutenção Atrasada" vai para a rotina** (passo 0, MA225): um por plano atrasado por dia, para quem tem `maintenance.edit`, com a deduplicação da rotina (usuário × tipo × título × link × dia, o id do plano no link) e um e-mail por aviso novo (DM106). O destaque da tela (MA87) continua. Na operação normal não dispara (o passo 1 avança os planos vencidos); dispara para o atraso acumulado.                                       | sem aviso gravado (só o destaque); aviso só para quem abriu a tela, como o PHP, sem e-mail | `rotina.ts` (`passoAtrasos`, ligado por constante) |
| DM102 | **Próxima data: as duas regras do PHP.** A rotina conta a partir de **hoje** (`calcNextDate(hoje)`, `M/cron/run.php:153`); o botão "Gerar OS" a partir da **data do plano** (`calcNextDate(next_date)`, `M/pages/maintenance.php:89`). Um plano vencido há 3 meses que a pessoa executa pelo botão anda 1 mês (e continua vencido); pela rotina, vai para hoje + 1 mês.                                                                                               | as duas a partir de hoje; as duas a partir da data do plano                                | `preventivas.ts` (`baseDaProximaData`)             |
| DM103 | **Técnicos e usuários não se unificam.** `man_technicians` continua um cadastro à parte (nome, especialidade, contato, CREA), sem vínculo com as OS (que usam `users.assigned_to`). A opção registrada: ligar `man_technicians.user_id` (já existe, sem uso) e mostrar o técnico na OS — mudança de regra, para o dono.                                                                                                                                               | unificar (OS atribuídas a técnicos; técnicos com conta)                                    | nenhuma (paridade)                                 |
| DM104 | **MTTR: a definição do painel nas duas telas** (`created_at` → `completed_at`, OS concluídas nos últimos 90 dias, em horas com uma casa e vírgula, MA203). A disponibilidade dos indicadores usa esse MTTR. A definição dos indicadores (`started_at` → `completed_at`, todas as OS, horas inteiras na média) fica registrada como divergência explicada (XM102).                                                                                                     | a dos indicadores nas duas; as duas, com nomes diferentes ("MTTR 90d" e "MTTR execução")   | `paineis.ts` (`mttrHoras`)                         |
| DM105 | **Certificados de calibração e fotos de limpeza e inspeção só com login**, raiz privada, como a DM4: os novos em `STORAGE_DIR/uploads/manutencao/<subpasta>`, o mesmo token; os antigos lidos da pasta pública até o D; o Nginx da virada nega `/uploads/manutencao/{calibrations,cleaning,inspections}/`. O certificado é documento regulatório (RDC 02/2010): continua a quem tem `calibration.view`, com download.                                                 | mover os antigos no D (script); certificado público como no PHP                            | perfil do serviço de arquivos; Nginx               |
| DM106 | **E-mail: um por usuário por aviso novo** (DM2, MA222). Contagem esperada abaixo.                                                                                                                                                                                                                                                                                                                                                                                     | resumo diário; só calibração vencida; nenhum                                               | `avisos.ts` (`notificarComEmail`)                  |
| DM107 | **A execução de limpeza guarda uma cópia dos itens** dentro do `checked_items`, em JSON versionado: `{"versao":2,"itens":["…"],"marcados":[1,0,…]}`. O PHP grava só `[1,0,…]` (marcações por posição) e nunca relê a coluna (só o anonimizador a classifica como código); o app lê os dois formatos. Sem a cópia, editar os itens do checklist muda o sentido das execuções antigas. Nenhuma coluna nova: `sql/` é do PHP e não há executor de migração neste branch. | coluna nova `checklist_snapshot` por migração no D (lista da etapa 11); não copiar         | `limpeza.ts` (`gravarMarcacoesLimpeza`)            |
| DM108 | **Excluir rota com execuções**: mantém a cascata do PHP (as execuções saem junto), mas a confirmação mostra quantas execuções vão sair ("Excluir esta rota e as N inspeções registradas nela?") e o pedido leva essa contagem; se mudou no meio, 409 e a tela pergunta de novo.                                                                                                                                                                                       | recusar excluir rota com execuções (só inativar); manter sem aviso                         | `rotas` de inspeção; `ExclusaoRotaEntrada`         |
| DM109 | **Detalhe da execução de limpeza e da inspeção** (somente leitura): itens marcados (pela cópia, DM107; nas antigas, pelas posições do checklist atual, com o aviso "itens conforme o checklist de hoje") e, na inspeção, cada ponto com OK/Falha/N/A e a observação. O PHP grava e não mostra (PDM113).                                                                                                                                                               | não mostrar (paridade)                                                                     | telas de limpeza e inspeção                        |
| DM110 | **Listas de 200** (limpeza e inspeções): o mesmo teto, com o aviso "Mostrando as 200 mais recentes; use os filtros para ver as outras." quando há mais (o PHP corta em silêncio).                                                                                                                                                                                                                                                                                     | paginação de 20 como as outras listas                                                      | `LIMITES_GESTAO_MANUTENCAO.listaRecentes`          |
| DM111 | **"Criar plano" do relatório ANVISA** abre "Novo Plano" com o equipamento escolhido (o PHP abre a lista e ignora o equipamento, PDM115).                                                                                                                                                                                                                                                                                                                              | levar à lista, como o PHP                                                                  | tela ANVISA; tradutor                              |

**Contagem esperada de e-mails (DM106, plano §10 item 23), atualizada.**
Por dia, com U(k) = usuários ativos com a chave k e e-mail preenchido:

    e-mails ≈ U(maintenance.edit)    × planos atrasados que a rotina não avançou (passo 0; 0 na operação normal)
            + U(service_orders.edit) × OS de preventiva geradas no dia (passo 1)
            + U(calibration.edit)    × equipamentos com calibração vencida ou a vencer em 30 dias (passo 2)
            + U(stock.edit)          × peças ativas com saldo ≤ mínimo (passo 3)

Os termos 2 e 3 se repetem todo dia enquanto durar a situação. No banco de
testes (`scripts/ambiente-testes.php`, 23/12/2026): U = 2 em todas as
chaves, 0 planos atrasados depois do passo 1, 0 OS, 0 calibrações e 1 peça
baixa → **2 e-mails por dia**, como na DM2. Com `mail.enabled` desligado,
nenhum (as notificações continuam).

### 18.5 Divergências deliberadas (parte b)

| #     | PHP                                                                                                                                                                                                                                     | App novo                                                                                                                                                                                                                                                                                                                                                                                                                    | Motivo                                                                                                          | Teste que prova                                                                                                                                                                                                                                                  |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XM101 | Rótulos do gráfico do painel com `date('M/y')` em inglês ("Oct/26")                                                                                                                                                                     | Abreviação em português ("out/26"), os mesmos meses                                                                                                                                                                                                                                                                                                                                                                         | defeito do PHP (PDM116)                                                                                         | `manutencao-gestao-leituras` (diferencial PHP × app no mesmo banco: os mesmos meses e contagens, o rótulo traduzido; fid2-03); `php-meses` continua prendendo o PHP                                                                                              |
| XM102 | Indicadores: MTTR `started_at` → `completed_at`, todas as OS, em horas inteiras                                                                                                                                                         | A definição do painel (DM104)                                                                                                                                                                                                                                                                                                                                                                                               | decisão do dono (duas definições para um nome)                                                                  | `manutencao-gestao-leituras` (diferencial: o MTTR dos indicadores do PHP, o do painel do PHP e o do app, e a disponibilidade de cada lado; fid2-03)                                                                                                              |
| XM103 | "Gerar OS" lê a data do plano no momento do POST: duas abas abertas antes geram duas OS seguidas                                                                                                                                        | O pedido leva a data que a tela mostrou; se a do banco mudou, 409 com a mensagem do MA213                                                                                                                                                                                                                                                                                                                                   | gesto do SPA (duas abas)                                                                                        | integração `preventivas` (duas abas, clique duplo, corrida de 10 pedidos: 1 OS)                                                                                                                                                                                  |
| XM104 | Frequência e status do plano, status do técnico e da peça, tipo e frequência do checklist, status da rota: aceitos como vieram (o banco estrito recusa com erro genérico ou 500)                                                        | ENUM conferido pelo contrato: 400 "Dados inválidos na requisição." (a validação do servidor, antes de qualquer regra; nada é gravado)                                                                                                                                                                                                                                                                                       | defeito do PHP (PDM101)                                                                                         | `manutencao-contratos` e integração de cada rota                                                                                                                                                                                                                 |
| XM105 | Equipamento do plano, peça da movimentação, checklist e setor da execução sem conferência de unidade                                                                                                                                    | Conferidos na unidade: 422 "Equipamento inválido." / "Peça não encontrada." / "Checklist não encontrado." / "Setor inválido."                                                                                                                                                                                                                                                                                               | segurança (IDOR) e PDM102/PDM110                                                                                | integração (ids de outra unidade)                                                                                                                                                                                                                                |
| XM106 | Editar ou excluir plano, calibração, técnico, checklist ou rota inexistente: mensagem de sucesso                                                                                                                                        | 404 com "<Coisa> não encontrado(a)."                                                                                                                                                                                                                                                                                                                                                                                        | defeito do PHP (PDM104)                                                                                         | integração                                                                                                                                                                                                                                                       |
| XM107 | Peça nova e movimentação "Estoque inicial" em dois comandos soltos                                                                                                                                                                      | Uma transação                                                                                                                                                                                                                                                                                                                                                                                                               | perda de dado (PDM105)                                                                                          | fluxo `estoque` (falha simulada na segunda gravação)                                                                                                                                                                                                             |
| XM108 | —                                                                                                                                                                                                                                       | (sem uso)                                                                                                                                                                                                                                                                                                                                                                                                                   | —                                                                                                               | —                                                                                                                                                                                                                                                                |
| XM109 | Conformidade conta as marcações enviadas: com posições a mais passa de 100 (coluna `TINYINT UNSIGNED`: até 255, depois erro)                                                                                                            | Só as posições 0..itens−1 contam (no máximo 100%)                                                                                                                                                                                                                                                                                                                                                                           | defeito do PHP (PDM109)                                                                                         | fluxo `limpeza` (mesmo gesto legítimo dá o mesmo número; o forjado não passa de 100)                                                                                                                                                                             |
| XM110 | Local de cada ponto da inspeção vem do campo oculto do formulário                                                                                                                                                                       | Vem da rota (o pedido manda só a posição, o status e a observação). Revisão 1 (web1-01, §18.17): o pedido também leva os locais que a tela mostrou; se a rota mudou no meio, 409 "A rota mudou enquanto você preenchia; confira os pontos." e nada gravado (a tela guarda o preenchimento e oferece "Carregar a rota atual")                                                                                                | integridade (PDM112)                                                                                            | integração `inspecoes`                                                                                                                                                                                                                                           |
| XM111 | Certificado e fotos em pasta pública, servidos a quem souber o nome                                                                                                                                                                     | Raiz privada, só com login e o `.view` (DM105)                                                                                                                                                                                                                                                                                                                                                                              | LGPD e segurança (PDM117)                                                                                       | integração (sem sessão: 401; sem `.view`: 403) e e2e                                                                                                                                                                                                             |
| XM112 | Upload feito e banco falha: o arquivo fica órfão                                                                                                                                                                                        | O arquivo recém-enviado é apagado quando a gravação falha                                                                                                                                                                                                                                                                                                                                                                   | higiene (PDM108)                                                                                                | integração (falha simulada)                                                                                                                                                                                                                                      |
| XM113 | Alerta de calibrações vencidas do painel conta até 5 e repete equipamento                                                                                                                                                               | Conta todos os equipamentos com a maior `next_date` vencida, sem repetir; mostra até 5 nomes                                                                                                                                                                                                                                                                                                                                | defeito do PHP (PDM103)                                                                                         | `manutencao-gestao-leituras` (diferencial: o PHP com 5 e o equipamento repetido, o app com os 6; fid2-03); `manutencao-paineis` (e2e da tela)                                                                                                                    |
| XM114 | Botões CSV e Imprimir de calibração, limpeza e ANVISA a todos                                                                                                                                                                           | Só a quem tem `export.view` e o `.view` do tipo (o clique daria 403)                                                                                                                                                                                                                                                                                                                                                        | coerência (XM23)                                                                                                | e2e por perfil                                                                                                                                                                                                                                                   |
| XM115 | Tela de edição da peça abre o formulário a quem só tem `stock.view` (o envio dá 403)                                                                                                                                                    | Os mesmos dados só para leitura                                                                                                                                                                                                                                                                                                                                                                                             | coerência (XM22)                                                                                                | e2e (perfil Visualizador)                                                                                                                                                                                                                                        |
| XM116 | Listas de limpeza e de inspeções cortam em 200 em silêncio                                                                                                                                                                              | O mesmo teto, com aviso (DM110)                                                                                                                                                                                                                                                                                                                                                                                             | informação (PDM111)                                                                                             | integração (201 linhas)                                                                                                                                                                                                                                          |
| XM117 | Modais de histórico (planos e calibrações) montados na carga da lista: uma consulta por linha                                                                                                                                           | Buscados ao abrir                                                                                                                                                                                                                                                                                                                                                                                                           | carga (lição da parte a)                                                                                        | medição (§18.7.5)                                                                                                                                                                                                                                                |
| XM118 | Lista de limpeza lê a assinatura (até 150 KB) das 200 linhas                                                                                                                                                                            | A assinatura vem sob demanda (só a marca de que existe)                                                                                                                                                                                                                                                                                                                                                                     | carga e LGPD (a assinatura é dado pessoal)                                                                      | integração (resposta da lista sem `signature_data`)                                                                                                                                                                                                              |
| XM119 | Assinatura inválida (não PNG ou acima de 150 000) e foto recusada somem em silêncio                                                                                                                                                     | Gravado sem ela (paridade) e a resposta traz o aviso "A assinatura não foi gravada (formato ou tamanho inválido)." / "A foto não foi gravada (aceitos: JPG, PNG, WEBP; máx 5MB)."                                                                                                                                                                                                                                           | informação (como XM14)                                                                                          | integração                                                                                                                                                                                                                                                       |
| XM120 | Excluir rota apaga as execuções sem dizer                                                                                                                                                                                               | Confirmação com a contagem (DM108)                                                                                                                                                                                                                                                                                                                                                                                          | perda de dado sem aviso                                                                                         | e2e e integração (409 quando a contagem mudou)                                                                                                                                                                                                                   |
| XM121 | Preventiva automática: plano avança e a OS é criada em comandos separados (OS que falha some, o plano já andou)                                                                                                                         | Reivindicação e OS na mesma transação: se a OS falhar, o plano volta e a próxima rodada tenta de novo                                                                                                                                                                                                                                                                                                                       | perda de dado                                                                                                   | diferencial da rotina (caso com falha forçada) e integração                                                                                                                                                                                                      |
| XM122 | `calcNextDate` com data vazia, relativa, fora de `AAAA-MM-DD` ou dia inexistente devolve uma data (D3–D5)                                                                                                                               | Erro (a entrada nunca chega da tela nem do banco estrito)                                                                                                                                                                                                                                                                                                                                                                   | análise aprovada (D3–D5)                                                                                        | `manutencao-proxima-data` (golden: 1 040 casos; os D3–D5 separados pela entrada)                                                                                                                                                                                 |
| XM123 | Calibrações, planos, checklists e rotas: a lista inteira, com os textos longos (observações de até 64 KB por calibração, descrição do plano)                                                                                            | Até 5 000 linhas ou 8 MB de texto, na ordem da tela, com o aviso "Mostrando N de T … (o limite de tamanho da lista)"; a lista vai sem as observações e a descrição, que vêm ao abrir o registro (`GET /calibracoes/:id`, `GET /preventivas/:id`); 4 listas grandes ao mesmo tempo, fila de 32, depois 503 com `Retry-After` (DM114)                                                                                         | carga: no Node o heap esgotado derruba o processo inteiro (seg1-02, carga1-01; o PHP perde só o pedido, PDM122) | `manutencao-revisao-b1` (cortes por linhas e por bytes, detalhe, 503)                                                                                                                                                                                            |
| XM124 | CSV e impressão de calibrações e de limpeza: exporta tudo o que o filtro pegar                                                                                                                                                          | Acima de 32 MB de texto somado, 413 "A exportação passaria de 32 MB de texto…" antes de ler as linhas (o teto de 20 000 linhas, MA96, continua)                                                                                                                                                                                                                                                                             | carga (seg1-02)                                                                                                 | `manutencao-revisao-b1` (exportações)                                                                                                                                                                                                                            |
| XM125 | O cron não trata sinal: parado no meio, para onde estiver                                                                                                                                                                               | SIGTERM: a rodada para entre um item e o seguinte, não começa os passos seguintes nem o passo 5 (códigos), grava a auditoria do que fez e sai com 0, motivo `interrompida`                                                                                                                                                                                                                                                  | operação (`TimeoutStopSec`, carga1-03)                                                                          | `manutencao-rotina-revisao-b1` (parada no meio, SIGTERM de verdade no comando)                                                                                                                                                                                   |
| XM126 | Passo 4: um `DELETE` só com todas as lidas antigas do módulo                                                                                                                                                                            | No máximo 500 000 por rodada (o teto da limpeza do núcleo, em lotes); a linha do passo diz quantas restam para a próxima                                                                                                                                                                                                                                                                                                    | carga (carga1-04)                                                                                               | `manutencao-rotina-revisao-b1` (teto do passo 4)                                                                                                                                                                                                                 |
| XM127 | Plano aceita descrição até o tamanho do TEXT (65 535 bytes); o passo 1 grava a OS com a descrição + "\nGerado automaticamente pelo plano de manutenção #N" e, acima de ~65 473 bytes, o `INSERT` falha e o resto do passo para (PDM124) | Plano novo ou editado com descrição acima de 65 473 bytes (`DESCRICAO_PLANO_BYTES_MAX`, o TEXT menos o sufixo do maior id) → 422 "A descrição pode ter no máximo …"; o plano antigo já gravado assim vira OS com a descrição cortada em bytes (sem partir caractere) antes do sufixo, e um plano que ainda falhe não para os outros (seg2-01)                                                                               | defeito do PHP (PDM124)                                                                                         | `manutencao-revisao-b2` (seg2-01: 422 acima do teto, multibyte, PUT); `manutencao-rotina-revisao-b2` (plano antigo de 65 500 bytes ganha OS; plano que falha não para os outros)                                                                                 |
| XM128 | `cron.php` registra "ERRO em …" e sai 0 com o passo que falhou                                                                                                                                                                          | O passo que falhou vai para `comErro` nas contagens da rotina; a tarefa devolve `falha` (motivo `erro`), o registro (`tarefas.manutencao-rotina.ultima_execucao`) guarda `situacao=falha` e o comando sai 1, que o timer e o smoke-test enxergam; os outros passos continuam (carga2-04, núcleo)                                                                                                                            | operação                                                                                                        | `manutencao-rotina-revisao-b2` (tabela de peças sumida: saída 1, registro `falha`/`comErro: ['estoque']`, passos seguintes rodam; a rodada seguinte volta a `ok`); `nucleo-tarefas` (falha devolvida → 1)                                                        |
| XM129 | A execução da limpeza grava só as marcações (0/1 por item), sempre cabe                                                                                                                                                                 | A execução grava a cópia dos itens junto (DM107); quando a cópia não cabe no TEXT, grava no formato do PHP; o checklist cuja cópia nem assim caberia é recusado ao gravar (422 "O checklist ficou grande demais…") (seg2-03)                                                                                                                                                                                                | carga                                                                                                           | `manutencao-revisao-b2` (seg2-03: 422 no checklist grande; checklist antigo grande → execução 200 no formato do PHP)                                                                                                                                             |
| XM130 | A lista de inspeções lê as 200 execuções mais recentes com os resultados e a observação inteiros e decodifica o JSON de cada uma (`inspections.php:415-486`; a observação sai cortada em 40 caracteres)                                 | As contagens de pontos e de "OK" saem do banco (`JSON_TABLE`, o mesmo critério do `lerResultadosInspecao`), a observação vem cortada em 41 caracteres e a tela corta em 40 como o PHP; a inteira (e os pontos) só no detalhe; a lista continua nas 200 mais recentes (seg2-02)                                                                                                                                              | carga                                                                                                           | `manutencao-revisao-b2` (seg2-02: 3 execuções de 300 pontos com observação de 60 000 caracteres → a lista inteira com menos de 60 KB, 300 pontos e 100 OK em cada; os resultados fora do comum contados como o leitor conta; o detalhe com a observação inteira) |
| XM131 | Exportações (CSV e impressão) sem teto                                                                                                                                                                                                  | O teto de 32 MB (DM114) conta os bytes **escapados** da saída (o `htmlspecialchars`/`nl2br` da impressão, as aspas dobradas do CSV: a soma crua no banco, `bytesCrus`, decide quando basta; na faixa de dúvida, `passaDoTetoNaSaida` conta o escape no JS, parando no teto, sem `REPLACE` no banco — vc-carga-01), somando todas as colunas de texto, e não os bytes crus; a saída sai em pedaços de até 256 KB (carga2-01) | carga                                                                                                           | `manutencao-revisao-b2` (carga2-01: impressão de calibrações com aspas e quebras → 413 onde o CSV cabe; CSV com aspas → 413; limpeza; tamanho dos pedaços); `manutencao-revisao-b3` (vc-carga-01: a decisão no byte exato, sem `REPLACE`, e o 413 rápido)        |
| XM132 | MTBF dos indicadores: todas as corretivas numa consulta, sem teto                                                                                                                                                                       | Uma consulta só, ordenada e lida em fluxo (`linhasEmFluxo`), com o deslocamento de São Paulo por hora em cache; o pedido entra na vaga de leitura pesada (carga2-02; substitui as páginas de 20 000 do §18.16.7)                                                                                                                                                                                                            | carga                                                                                                           | `manutencao-gestao-rotas` ("MTBF numa passada só": 1 consulta, o mesmo número da referência e da rota; 45 000 corretivas)                                                                                                                                        |
| XM133 | Relatório ANVISA com as três listas inteiras                                                                                                                                                                                            | As três listas com o teto do DM114 (5 000 linhas ou 8 MB, `consultaCortada`) e os totais à parte (`totais`), que os cartões e os títulos mostram; o aviso "Mostrando N de T" em cada lista cortada; o pedido entra na vaga de leitura pesada (carga2-03)                                                                                                                                                                    | carga                                                                                                           | `manutencao-revisao-b2` (carga2-03: totais iguais às listas; corte por linhas e por bytes); `manutencao-gestao-leituras` (as contagens contra o PHP)                                                                                                             |

**Permissão das escritas (revisão 1, seg1-01; revista na correção das
correções, vc-fid-01):** toda escrita da Manutenção, das duas partes, exige o
`.view` do recurso **e** a ação, como o PHP, que chama
`requireModule('<página>')` no topo de cada página antes do
`core_require('<recurso>.<ação>')` do POST (`comView()` em `comum.ts`); uma
guarda no registro das rotas (`exigirViewNaEscrita`) recusa subir a rota que
exigir uma ação sem o `.view` do mesmo recurso. **A exceção, de propósito e
como o PHP:** as seis escritas de setores e categorias (`sectors.create`,
`sectors.edit`, `sectors.delete`, `categories.create`, `categories.edit`,
`categories.delete`; `ESCRITAS_SO_COM_A_ACAO` em `comum.ts`) exigem só a
ação, porque a rota legada `?m=manutencao&page=admin` (`pages/admin.php`) só
chama `requireLogin()` — o roteador do módulo não chama `requireModule` para
ela — e o `manAdminHandlePost` (`lib/admin_actions.php`) faz só o
`core_require` da ação; as listas de setores e categorias continuam exigindo
o `.view`. Testes: `manutencao-gestao-rotas` ("a escrita exige o .view do
recurso": só as ações → 403 nas outras escritas, nada gravado, e setores e
categorias gravam; o preset com a negação individual de `technicians.view`
não lista nem grava técnicos) e o diferencial `manutencao-fluxos`
("vc-fid-01": a mesma conta grava nos dois lados).

### 18.6 Defeitos do PHP achados (parte b)

Nenhum é urgente de segurança, LGPD ou perda de dado a ponto de mexer no
PHP antes da virada (o PDM117, certificado e fotos públicos, já tem o mesmo
tratamento da foto da OS na parte a: a correção é do app e do Nginx da
virada, DM4/DM105). Nota da junção (24/12/2026): por decisão do dono desse
dia ([`migracao-total.md`](migracao-total.md#2-princípios), §2, itens 3 e 4),
nenhum defeito do PHP é mais corrigido no PHP, nem os urgentes; os PDM101 a
PDM124, inclusive o PDM121 (perda de dado, achado depois desta tabela,
§18.16), ficam no PHP até a virada, e o app os corrige.

| #      | Defeito                                                                                                                                                                                                                                                                                                                                                                                                                  | Reprodução                                                                                                                                                                                                                                            | No app                                                                   |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| PDM101 | ENUM sem conferência: frequência e status do plano, status do técnico e da peça, tipo e frequência do checklist, status da rota                                                                                                                                                                                                                                                                                          | POST `maintenance` `action=edit` com `frequency=xyz`: com o `sql_mode` estrito, exceção não tratada (500); sem ele, grava `''`. Idem `technicians` `status=ferias`                                                                                    | XM104                                                                    |
| PDM102 | Ids de outra unidade aceitos: equipamento do plano (`maintenance.php:21`), peça da movimentação (`stock.php:87`), checklist e setor da execução (`cleaning.php:86-87`)                                                                                                                                                                                                                                                   | Na unidade 1, POST `action=add` de plano com `equipment_id` de um equipamento da unidade 2: grava                                                                                                                                                     | XM105                                                                    |
| PDM103 | Alerta do painel conta no máximo 5 e repete o equipamento com duas calibrações na mesma maior data                                                                                                                                                                                                                                                                                                                       | 7 equipamentos vencidos → "5 equipamento(s)…"; duas calibrações do mesmo equipamento com a mesma `next_date` vencida → o nome duas vezes                                                                                                              | XM113                                                                    |
| PDM104 | Sucesso com id inexistente                                                                                                                                                                                                                                                                                                                                                                                               | POST `action=edit&id=999999` em planos, calibrações, técnicos, checklists, rotas: "… atualizado(a)!"                                                                                                                                                  | XM106                                                                    |
| PDM105 | Peça nova e movimentação inicial fora de transação                                                                                                                                                                                                                                                                                                                                                                       | Derrubar a conexão entre os dois `INSERT` (ou trava na tabela de movimentações): a peça fica com saldo e sem movimentação                                                                                                                             | XM107                                                                    |
| PDM106 | Ajuste não define saldo zero                                                                                                                                                                                                                                                                                                                                                                                             | Movimentação `adjustment` com quantidade 0 → `max(1, …)` grava 1                                                                                                                                                                                      | paridade (o teto mínimo 1 fica; o ajuste a zero é uma saída)             |
| PDM107 | Saída maior que o saldo grava a quantidade pedida e zera o saldo                                                                                                                                                                                                                                                                                                                                                         | Saldo 3, saída 10: movimentação "exit 10", saldo 0                                                                                                                                                                                                    | paridade (o histórico mostra o pedido)                                   |
| PDM108 | Arquivo órfão: upload feito e banco falha; certificado substituído ou calibração excluída deixam o arquivo                                                                                                                                                                                                                                                                                                               | POST de calibração com certificado e custo acima de `DECIMAL(12,2)`: "Erro ao salvar calibração." e o arquivo fica em `uploads/manutencao/calibrations/`                                                                                              | XM112 (o falho); o trocado fica (prova regulatória)                      |
| PDM109 | Conformidade acima de 100                                                                                                                                                                                                                                                                                                                                                                                                | Checklist com 2 itens, POST `checked[0]=1&checked[1]=1&checked[2]=1&checked[3]=1` → `compliance_pct = 200`                                                                                                                                            | XM109                                                                    |
| PDM110 | `schedule_id` de outra unidade ou inexistente gravado na execução                                                                                                                                                                                                                                                                                                                                                        | POST `record` com `schedule_id=999999`: erro de chave estrangeira (500); com o id de um checklist de outra unidade: grava ligado a ele (com tipo e itens não aplicados)                                                                               | XM105                                                                    |
| PDM111 | Listas de limpeza e inspeções cortam em 200 sem avisar                                                                                                                                                                                                                                                                                                                                                                   | 201 execuções no período: a tela mostra 200 e nada diz                                                                                                                                                                                                | XM116                                                                    |
| PDM112 | Local do ponto de inspeção vem do formulário                                                                                                                                                                                                                                                                                                                                                                             | POST `execute` com `results[0][location]=Outro lugar`: gravado                                                                                                                                                                                        | XM110                                                                    |
| PDM113 | Resultados por ponto da inspeção e itens marcados da limpeza não aparecem em tela nenhuma                                                                                                                                                                                                                                                                                                                                | Registrar uma inspeção com uma falha e observação: a lista mostra só "% OK"                                                                                                                                                                           | DM109                                                                    |
| PDM114 | Mapa de calor: "QR" conta locais cadastrados, não chamados; OS sem equipamento não contam                                                                                                                                                                                                                                                                                                                                | Setor com 3 locais e nenhum chamado: QR = 3                                                                                                                                                                                                           | paridade (o rótulo da tabela fica "QR"; documentado)                     |
| PDM115 | "Criar plano" do ANVISA ignorado                                                                                                                                                                                                                                                                                                                                                                                         | Clicar: abre a lista de preventivas sem o modal                                                                                                                                                                                                       | DM111                                                                    |
| PDM116 | Rótulos dos meses do painel em inglês                                                                                                                                                                                                                                                                                                                                                                                    | `php-meses.test.ts:205-252`                                                                                                                                                                                                                           | XM101                                                                    |
| PDM117 | Certificados de calibração e fotos de limpeza e inspeção públicos                                                                                                                                                                                                                                                                                                                                                        | `GET /uploads/manutencao/calibrations/<nome>` sem sessão: 200                                                                                                                                                                                         | XM111 (DM105)                                                            |
| PDM118 | Três definições de "última calibração": maior `next_date` (painel, cron, calibração), maior `calibration_date` (ANVISA), todas as linhas (calendário e lista)                                                                                                                                                                                                                                                            | Equipamento com calibração antiga de próxima data longa e uma nova de próxima data curta: o painel o dá em dia, o ANVISA vencido                                                                                                                      | paridade (cada tela mantém a sua; documentado)                           |
| PDM119 | Custo unitário da peça com vírgula vira inteiro (`(float)"12,50"` = 12)                                                                                                                                                                                                                                                                                                                                                  | Só com envio forjado: o campo é `type=number` e o navegador manda ponto                                                                                                                                                                               | paridade com o mesmo gesto (o contrato aceita o ponto)                   |
| PDM120 | Ícones dos cartões "Equipamentos" e "MTTR" do painel invisíveis: o `.bg-primary`/`.bg-secondary` do tema do portal (`assets/core/app.css`) crava a cor cheia com `!important`, o `bg-opacity-10` do Bootstrap deixa de valer e o ícone (`text-primary`/`text-secondary`) fica da cor do fundo                                                                                                                            | Abrir `?m=manutencao&page=dashboard` com o tema padrão: os quadrados dos cartões Equipamentos e MTTR saem cheios, sem o desenho do ícone (os outros quatro mostram o fundo claro)                                                                     | XMW25 (o app usa o fundo claro nos seis)                                 |
| PDM123 | Mapa de calor: o número dentro da barra amarela (setor entre 40% e 74% do maior) sai branco sobre o amarelo do Bootstrap (`.progress-bar` é `color: #fff`; `bg-warning` é #ffc107): contraste 1,63:1, abaixo dos 4,5:1 do WCAG AA (`M/pages/heatmap.php:151-160`)                                                                                                                                                        | Abrir `?m=manutencao&page=heatmap` com um setor de total entre 40% e 74% do maior: o número da barra amarela quase some                                                                                                                               | XMW26 (o app usa texto escuro nas cores claras)                          |
| PDM124 | Passo 1 do cron com plano de descrição acima de ~65 473 bytes (o TEXT do plano aceita até 65 535; a OS soma "\nGerado automaticamente pelo plano de manutenção #N"): o plano é reivindicado e avançado antes da OS, o `INSERT` da OS falha ("Data too long", modo estrito) e o `try` do passo inteiro termina — o plano longo fica sem OS e os planos seguintes só ganham OS na rodada seguinte (`cron/run.php:144-190`) | Leitura do código e reprodução do revisor (seg2-01): plano vencido com descrição de 65 500 bytes antes de outro vencido; `php cron.php --module=manutencao` → "ERRO em preventivas: … Data too long", nenhuma OS nesta rodada, o plano longo avançado | XM127 (recusa ao gravar, corte do plano antigo, falha isolada por plano) |

### 18.7 Testes (parte b)

As regras do §7 valem. Começar pelos diferenciais.

#### 18.7.1 Diferenciais de funções (PHP de verdade pelo `harness.php`)

| Alvo                                                          | Corpus                                                                                                                                                                                                                                                       | Compara         |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| `calcNextDate`                                                | o golden `tests/caracterizacao/golden/manutencao.json` inteiro (1 040 casos, 6 datas de referência) com as 86 saídas do D1 de `excecoes.json`; os casos D3–D5 (468 relativos e os de formato/dia inexistente) separados pela entrada, conferindo erro no app | o retorno       |
| `calibStatus`, faixas de calibração                           | datas de hoje − 400 a hoje + 400, nas 6 datas de referência                                                                                                                                                                                                  | rótulo e faixa  |
| `mb_strimwidth` (25, 40 e 60)                                 | textos ASCII, acentuados, CJK e emoji de 0 a 100 caracteres                                                                                                                                                                                                  | o texto cortado |
| `round` do PHP nos percentuais                                | conformidade, % OK, volume relativo, % por status com metades exatas                                                                                                                                                                                         | o número        |
| `json_encode(..., JSON_UNESCAPED_UNICODE)` dos itens e locais | linhas com barras, aspas, acentos, tabulação, U+2028, emoji                                                                                                                                                                                                  | o texto gravado |

#### 18.7.2 Fluxos (mesmo gesto, efeitos no banco)

Em duas cópias do mesmo banco semeado, o mesmo gesto pelo PHP (`ClientePhp`)
e pela API, comparando as linhas: criar/editar/excluir plano; "Gerar OS"
(OS criada, plano avançado, auditoria `execute`); calibração com e sem
certificado (o arquivo comparado por bytes e o token pelo formato); peça
nova com quantidade; as três movimentações; excluir peça usada (recusa) e
livre; técnico; checklist (o JSON dos itens byte a byte); execução de
limpeza (conformidade, marcações por posição — o app grava o formato da
DM107 e o comparador lê os dois); rota e inspeção; exportações (bytes do CSV
com `Buffer.compare`, como o das OS).

#### 18.7.3 Rotina inteira numa cópia do mesmo banco

`manutencao-rotina-semeado.test.ts` (§16.2) ganha os passos 0–4: banco do
`scripts/ambiente-testes.php` mais casos preparados (planos vencidos em
várias frequências e unidades, plano sem equipamento, calibrações nas três
faixas e duas na mesma maior data, nome de equipamento com 200 caracteres e
dois nomes iguais até o corte, peças no mínimo, notificações lidas antigas,
gestores com e sem e-mail, `mail.enabled` ligado e desligado,
`cleanup.enabled` ligado e desligado), cópia A rodada pelo `cron.php` do PHP
e cópia B pelo `node dist/tarefas.js manutencao-rotina`, com o relógio do
PHP e do app na mesma data. Compara: OS criadas (todas as colunas menos o
sufixo aleatório do número), planos (`next_date`, `last_executed` ao
segundo), notificações (usuário, tipo, título, mensagem, link, dia),
notificações apagadas, auditoria `cron_run` (detalhes), e-mails (PHP: os
`sendMail` capturados pelo `config-teste.php`; app: a fila `mail_queue`
com destinatário, assunto e corpo). O passo 0 entra com uma terceira cópia
(planos atrasados que a rotina não avança) e é comparado ao GET de
`notifications.php` (mesmo título e mensagem) e à regra da DM101. Rodar duas
vezes seguidas: a segunda não cria nada.

#### 18.7.4 Integração (API) e e2e

Integração (vitest, banco `unificar_*` próprio): permissões de cada rota
(nega por padrão, 403 sem a chave, 401 sem sessão, CSRF), unidade em todas
as consultas, tetos, mensagens na ordem do PHP, 404/409/422 de §18.5,
arquivos (raiz privada, tipos, tamanho, órfão apagado), XM103 (corrida de 10
"Gerar OS": uma OS), XM118 (lista sem assinatura), auditoria de cada ação
(só ids e números). E2e (Playwright, build de produção, `--workers=2`): o
menu de 5 perfis (Administrador, Gestor, Manutenção, Limpeza, Visualizador)
com as telas da parte (b); gerar OS com confirmação; calibração com
certificado e download com login; movimentação; registrar limpeza com
assinatura desenhada e foto; executar inspeção; gráficos sob a CSP com a
tabela equivalente; celular (360 px) e teclado; os casos do roteiro MAN-01
a MAN-03 e MAN-11 a MAN-21 reescritos para o app.

#### 18.7.5 Medições

Painel e indicadores com 100 mil OS e 5 mil equipamentos (MTBF em páginas;
numa passada só desde a revisão 2, carga2-02, §18.18);
calendário com 2 mil eventos no mês; lista de estoque com 20 mil peças;
limpeza com 50 mil execuções (lista de 200 sem assinatura); CSV de 20 mil
calibrações; rotina com 5 mil planos vencidos e 2 mil calibrações na janela
(tempo, memória, consultas por plano).

### 18.8 Colunas que o módulo lê e grava (parte b)

Acrescenta à tabela do §8 (o que a parte a já lia continua):

| Tabela                                             | Lê                                                                                                          | Grava                                                                                                                                                                                                                  | Não usa                    |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `man_maintenance_plans`                            | todas                                                                                                       | INSERT (`hospital_id`, `equipment_id`, `title`, `description`, `frequency`, `next_date`, `status`); UPDATE (`title`, `description`, `frequency`, `next_date`, `status`); UPDATE (`next_date`, `last_executed`); DELETE | —                          |
| `man_equipment_calibrations`                       | todas menos `created_by` e `created_at`                                                                     | INSERT (as do formulário, `certificate_path`, `created_by`); UPDATE (as do formulário e `certificate_path`); DELETE                                                                                                    | `created_at`               |
| `man_parts`                                        | todas menos `created_at`                                                                                    | INSERT (`hospital_id`, `code`, `name`, `description`, `unit`, `quantity`, `min_quantity`, `unit_cost`, `supplier`, `location`); UPDATE (o formulário, `status`); UPDATE (`quantity`); DELETE                           | `created_at`               |
| `man_stock_movements`                              | `id`, `part_id`, `type`, `quantity`, `reason`, `created_by`, `created_at`                                   | INSERT (já da parte a); DELETE (as da peça excluída)                                                                                                                                                                   | —                          |
| `man_technicians`                                  | `id`, `hospital_id`, `name`, `specialty`, `phone`, `email`, `crea`, `status`                                | INSERT (`hospital_id`, `name`, `specialty`, `phone`, `email`, `crea`, `status`); UPDATE (os mesmos menos `hospital_id`); DELETE                                                                                        | `user_id`, `created_at`    |
| `man_cleaning_schedules`                           | todas menos `created_at`                                                                                    | INSERT (`hospital_id`, `sector_id`, `title`, `type`, `frequency`, `checklist_items`, `instructions`); UPDATE (os mesmos menos `hospital_id`); DELETE                                                                   | `created_at`               |
| `man_cleaning_executions`                          | todas menos `created_at` (`signature_data` só no pedido da assinatura)                                      | INSERT (`hospital_id`, `schedule_id`, `sector_id`, `type`, `executed_by_name`, `executed_by_user`, `checked_items`, `compliance_pct`, `photo_path`, `signature_data`, `observation`)                                   | `created_at`               |
| `man_inspection_routes`                            | todas menos `created_at`                                                                                    | INSERT (`hospital_id`, `title`, `description`, `locations`, `status`); UPDATE (`title`, `description`, `locations`, `status`); DELETE (com a cascata)                                                                  | `created_at`               |
| `man_inspection_executions`                        | `id`, `hospital_id`, `route_id`, `executed_by_name`, `results`, `photo_path`, `observation`, `created_at`   | INSERT (`hospital_id`, `route_id`, `executed_by`, `executed_by_name`, `results`, `photo_path`, `observation`); DELETE pela cascata da rota                                                                             | `executed_by` (só gravado) |
| `man_service_orders`                               | (parte a) mais `created_at`, `completed_at`, `started_at`, `scheduled_date`, `type`, `status` nas contagens | INSERT pela rotina e pelo "Gerar OS" (`hospital_id`, `equipment_id`, `os_number`, `type`, `priority`, `status`, `title`, `description`, `scheduled_date` ou `created_by`, `created_at`)                                | —                          |
| `man_sectors`, `man_qr_locations`, `man_equipment` | (parte a) — o mapa de calor lê `man_qr_locations.sector_id` e `man_equipment.sector_id`                     | —                                                                                                                                                                                                                      | —                          |
| `notifications` (núcleo)                           | `user_id`, `module`, `type`, `link`, `title`, `created_at` (deduplicação), `read_at`                        | INSERT pelo `notificar`; DELETE das lidas antigas do módulo (passo 4)                                                                                                                                                  | —                          |
| `users` (núcleo)                                   | `id`, `name`, `email`, `active` (gestores da rotina; nome nas movimentações)                                | —                                                                                                                                                                                                                      | —                          |
| `mail_queue`, `audit_log`, `settings` (núcleo)     | pelo núcleo                                                                                                 | pelo núcleo (e-mail da rotina; auditoria; registro da tarefa)                                                                                                                                                          | —                          |

O usuário do banco do Node passa a precisar de: `INSERT, UPDATE, DELETE` em
`man_maintenance_plans`, `man_equipment_calibrations`, `man_parts`,
`man_technicians`, `man_cleaning_schedules`, `man_inspection_routes`;
`INSERT` em `man_cleaning_executions` e `man_inspection_executions` (o
`DELETE` destas é a cascata do banco); `DELETE` em `man_stock_movements` e
em `notifications` (já do núcleo). Lista para a etapa 11 (privilégios por
coluna).

### 18.9 Contratos Zod (parte b)

Novos arquivos em `packages/shared/src/manutencao/`, exportados pelo mesmo
namespace `Manutencao`:

| Arquivo                    | Conteúdo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalogo.ts` (acréscimos) | `StatusTecnico` (`available`, `busy`, `off`, `inactive`, com "Disponível", "Ocupado", "Folga", "Inativo"), `TipoLimpeza` ("Concorrente", "Terminal", "Preparatória"), `FrequenciaLimpeza` ("Diária", "Semanal", "Quinzenal", "Mensal", "Sob demanda"), `ResultadoPonto` (`pass`, `fail`, `na`: "OK", "Falha", "N/A"), `ROTULOS_TIPO_MOVIMENTACAO` ("Entrada", "Saída", "Ajuste"), `LIMITES_GESTAO_MANUTENCAO` (listas de 200, histórico de 20, tetos das colunas, assinatura, arquivos) |
| `gestao.ts`                | a coleta comum da parte (b): `ParamEquipamento`, `jsonComoPhp` (o `json_encode` com `JSON_UNESCAPED_UNICODE`), `linhasDoTexto` (uma por linha, aparadas, vazias fora), `TextoDeLinhas` (o campo de texto de várias linhas) e `lerListaDeTextos` (a lista JSON gravada)                                                                                                                                                                                                                  |
| `preventivas.ts`           | `LinhaPlano`, `ListaPlanosResposta`, `OpcoesPlano`, `PlanoEntrada`, `PlanoEdicaoEntrada`, `GravacaoPlanoResposta`, `ExecucaoPlanoEntrada` (com a data mostrada, XM103), `ExecucaoPlanoResposta`, `LinhaHistoricoPlano`, `HistoricoPlanoResposta`                                                                                                                                                                                                                                        |
| `calibracao.ts`            | `FiltroStatusCalibracao`, `FiltroCalibracoes`, `SituacaoCalibracao`, `LinhaCalibracao`, `CartoesCalibracao`, `ListaCalibracoesResposta`, `OpcoesCalibracao`, `CalibracaoEntrada`, `LinhaHistoricoCalibracao`, `HistoricoCalibracaoResposta`, `ConsultaExportacaoCalibracoes`                                                                                                                                                                                                            |
| `calendario.ts`            | `ConsultaCalendario`, `EventoCalendario`, `CalendarioResposta`                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `estoque.ts`               | `FiltroEstoque`, `LinhaPeca`, `ListaEstoqueResposta`, `PecaEntrada`, `PecaEdicaoEntrada`, `GravacaoPecaResposta`, `MovimentacaoEntrada`, `LinhaMovimentacao`, `PecaDetalhe`                                                                                                                                                                                                                                                                                                             |
| `tecnicos.ts`              | `LinhaTecnico`, `ListaTecnicosResposta`, `TecnicoEntrada`, `TecnicoEdicaoEntrada`                                                                                                                                                                                                                                                                                                                                                                                                       |
| `limpeza.ts`               | `ChecklistLimpeza`, `ListaChecklistsResposta`, `ChecklistEntrada`, `FiltroExecucoesLimpeza`, `LinhaExecucaoLimpeza`, `CartoesLimpeza`, `ListaExecucoesLimpezaResposta`, `ExecucaoLimpezaEntrada`, `DetalheExecucaoLimpeza`, `AssinaturaPng`; `lerMarcacoesLimpeza` e `gravarMarcacoesLimpeza` (os dois formatos do `checked_items`, DM107), `conformidadeLimpeza` (XM109)                                                                                                               |
| `inspecoes.ts`             | `RotaInspecao`, `ListaRotasResposta`, `RotaEntrada`, `RotaEdicaoEntrada`, `ExclusaoRotaEntrada`, `LinhaInspecao`, `ListaInspecoesResposta`, `PontoInspecaoEntrada`, `ExecucaoInspecaoEntrada`, `PontoInspecao`, `DetalheInspecao`; `lerResultadosInspecao`                                                                                                                                                                                                                              |
| `paineis.ts`               | `PainelResposta`, `IndicadoresResposta`, `PeriodoMapa`, `ConsultaMapaDeCalor`, `MapaDeCalorResposta`, `AnvisaResposta`                                                                                                                                                                                                                                                                                                                                                                  |
| `rotina.ts`                | `ContagensRotinaManutencao` (os nomes fixos de MA223) e `TEXTOS_ROTINA_MANUTENCAO` (títulos, mensagens e links gravados pelos passos 0–3, exatos)                                                                                                                                                                                                                                                                                                                                       |

As regras do §9 valem: entradas com a coleta do PHP e só barreira de abuso
no tamanho; as mensagens na ordem do PHP ficam no servidor; respostas só com
o que a tela mostra (a lista de limpeza sem a assinatura). Testes em
`packages/shared/test/manutencao-gestao.test.ts`.

### 18.10 Schema Drizzle (parte b)

`packages/db/src/schema/manutencao.ts` ganha `man_cleaning_schedules`,
`man_cleaning_executions`, `man_inspection_routes` e
`man_inspection_executions`, escritas à mão do information_schema de um
banco recém-criado por `scripts/banco-local.php --recriar` e conferidas por
`test/schema-confere.test.ts` (nomes na lista, e as quatro no conjunto
conferido em padrões, índices e chaves estrangeiras). As regras que contam:
`schedule_id`, `sector_id` e `executed_by_user` da execução de limpeza
`SET NULL`; `route_id` da inspeção `CASCADE` (DM108) e `executed_by` `SET
NULL`; o `TINYINT UNSIGNED` da conformidade; `signature_data` `MEDIUMTEXT`.
Ficam de fora, com o motivo de §18.1: `man_os_checklists` e
`man_os_attachments`.

As quatro entram em `deploy/vps/mariadb/webapp-privilegios.txt` com `-`
(nenhum privilégio): o `usuario-do-banco.test.ts` exige que toda tabela do
schema esteja na lista, e o usuário do Node só ganha as colunas de §18.8 na
etapa da API da parte (b), quando houver rota que as use.

### 18.11 Dependências

Nenhuma dependência nova nesta etapa. Os gráficos (MA209) usam o
**`chart.js` 4.4.1** (MIT, publicado em 04/12/2023) e o componente `Grafico`
de Documentos parte 2 (`apps/web/src/componentes/Grafico.tsx` e
`graficoChart.ts`, branch `migracao/etapa2-documentos-parte2`), a mesma
versão que o PHP usa de CDN. Este branch saiu de `9ec2aea`, que ainda não tem
a parte 2 de Documentos: a etapa web da 7b traz o componente e a dependência
com a mesma versão exata (a junção dos branches fica com uma só entrada no
`package.json` e no `pnpm-lock.yaml`), ou os herda se a junção vier antes.

### 18.12 Pendências e riscos (parte b)

1. **Executor de migração**: a cópia dos itens (DM107) foi para dentro do
   `checked_items` porque não há executor de migração neste branch e `sql/`
   é do PHP. Se o dono preferir a coluna própria, a migração entra na lista
   da etapa 11 e o `gravarMarcacoesLimpeza` passa a gravar só as marcações.
2. **Anonimizador** (`scripts/anonimizar-copia.php`, só leitura aqui): o
   comentário de `man_cleaning_executions.checked_items` diz "índices dos
   itens"; com a DM107 a coluna leva também o texto dos itens (institucional,
   copiado de `checklist_items`, que o anonimizador já mantém). Atualizar o
   comentário na etapa 11.
3. **Nginx da virada**: negar `/uploads/manutencao/{calibrations,cleaning,inspections}/`
   como já nega `os_photos` (DM105), e o `permissoes.sh` criar as subpastas
   na raiz privada.
4. **Volume de e-mail na produção**: a consulta somente leitura de §13 item
   3 ganha os termos do passo 0 e do passo 1 (DM106) para o dono contar.
5. **Chart.js e a junção com Documentos parte 2** (§18.11).
6. **`mb_strimwidth`**: a largura dos caracteres largos segue a tabela do
   mbstring do PHP 8.3/8.4; o diferencial de §18.7.1 prende os casos CJK e
   emoji.

### 18.13 Estado no servidor (etapa API, 7b)

O lado servidor de **MA201–MA272** está feito, salvo o que é só tela (etapa
web: gráficos, modais, confirmações, a assinatura desenhada, o corte do
calendário na tela). Código em `apps/api/src/modulos/manutencao/`
(`rotasGestao.ts`, `arquivosGestao.ts`, `proximaData.ts`, `rotina.ts`; e
`avisos.ts`, `tarefas.ts`, `enderecosAntigos.ts`, `modulo.ts` ajustados) e
`packages/shared/src/manutencao/` (`mensagensGestao.ts`, `largura.ts`).
Privilégios do usuário do banco por coluna em
`deploy/vps/mariadb/webapp-privilegios.txt` (§18.8).

| Requisitos  | Servidor                                                                                                                                                                                                    | Onde                                   | Testes                                                                                                                                                                                 |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MA201–MA209 | feito (`GET /painel`): cartões, MTTR (DM104), conformidade, alerta de calibrações sem repetir (XM113), séries de 6 meses com rótulo em português (XM101), últimas OS; nada grava (DM101)                    | `rotasGestao.ts`                       | `manutencao-gestao-rotas` (GET sem gravação), `usuario-do-banco` (usuário restrito)                                                                                                    |
| MA210–MA216 | feito: lista e opções, criar, editar, "Gerar OS" com a data mostrada (XM103, 409), excluir (404, XM106), histórico sob demanda (XM117)                                                                      | `rotasGestao.ts`                       | `manutencao-gestao-fluxos` (PHP × app linha a linha, auditoria e aviso), `manutencao-gestao-rotas` (corrida de 10 cliques: 1 OS; XM104–XM106)                                          |
| MA217       | feito: as duas regras do PHP (DM102: rotina a partir de hoje, botão a partir da data do plano); entrada fora de AAAA-MM-DD recusada (XM122)                                                                 | `proximaData.ts`                       | `manutencao-proxima-data` (golden inteiro com as 86 exceções do D1; o calendário de 2027–2028 × 13 frequências contra o `calcNextDate` de hoje)                                        |
| MA218–MA225 | feito: passos 0–5 e `cron_run`, na trava e no executor único; o e-mail pela fila só com o e-mail ligado (MA222, DM106); contagens parciais na auditoria como o `$osCreated` do PHP quando um passo falha    | `rotina.ts`, `tarefas.ts`, `avisos.ts` | `manutencao-rotina-gestao` (rotina inteira PHP × Node em cópias do mesmo banco), `manutencao-rotina-semeado`, `manutencao-rotina`, `usuario-do-banco`                                  |
| MA226–MA234 | feito: lista com filtros, situação (`calibStatus`), cartões, registrar e editar em multipart, certificado na raiz privada (DM105, XM111) e sem órfão (XM112), histórico, CSV e impressão (XM114)            | `rotasGestao.ts`, `arquivosGestao.ts`  | `manutencao-gestao-funcoes` (`calibStatus` ± 400 dias em 8 datas), `manutencao-gestao-fluxos` (bytes do certificado e do CSV), `manutencao-gestao-rotas`                               |
| MA235–MA236 | API feita (`GET /calendario?mes=`); o corte de 25 colunas é da tela, com `cortarComoMbStrimwidth` (shared)                                                                                                  | `rotasGestao.ts`, `shared/largura.ts`  | `manutencao-gestao-funcoes` (a tabela inteira do `mb_strwidth` do 8.4, cortes 25/40/60)                                                                                                |
| MA237–MA242 | feito: lista, detalhe (só leitura a quem só vê, XM115), peça nova com a entrada inicial numa transação (XM107), movimentação com trava da linha, excluir (recusa da peça usada)                             | `rotasGestao.ts`                       | `manutencao-gestao-fluxos` (as três movimentações), `manutencao-gestao-rotas` (XM105, XM107 com falha forçada)                                                                         |
| MA243–MA245 | feito                                                                                                                                                                                                       | `rotasGestao.ts`                       | `manutencao-gestao-fluxos`, `manutencao-gestao-rotas`                                                                                                                                  |
| MA246–MA252 | feito: checklists (JSON byte a byte), execução com a cópia dos itens (DM107), conformidade até 100% (XM109), avisos do que não foi gravado (XM119), lista de 200 com aviso (DM110) e sem assinatura (XM118) | `rotasGestao.ts`, `arquivosGestao.ts`  | `manutencao-gestao-fluxos`, `manutencao-gestao-rotas`, `manutencao-gestao-funcoes` (`json_encode`, `round`)                                                                            |
| MA253–MA257 | feito: rotas (JSON dos locais byte a byte), execução com o local da rota (XM110), detalhe (DM109), excluir com a contagem (DM108, 409)                                                                      | `rotasGestao.ts`                       | `manutencao-gestao-fluxos`, `manutencao-gestao-rotas`                                                                                                                                  |
| MA258–MA262 | API feita (indicadores, mapa de calor, ANVISA); gráficos e tabelas equivalentes são da tela                                                                                                                 | `rotasGestao.ts`                       | `manutencao-gestao-rotas`, `usuario-do-banco`, `manutencao-gestao-funcoes` (`round` dos percentuais)                                                                                   |
| MA263–MA264 | feito (CSV byte a byte com o `export.php`; impressão)                                                                                                                                                       | `rotasGestao.ts`                       | `manutencao-gestao-fluxos` (`Buffer.compare`)                                                                                                                                          |
| MA265–MA268 | feito: menu das partes (a) e (b), entrada, tradutor com os destinos novos, destinos dos destaques e das notificações                                                                                        | `modulo.ts`, `enderecosAntigos.ts`     | `manutencao-tradutor` (menu × closure do PHP, ~50 endereços da parte b, nada fora do domínio); `nucleo-sino-php` (os links que o `cron.php` grava abrem a peça e a calibração no sino) |
| MA269–MA270 | feito: auditoria só com ids e números; registro e journal com as contagens                                                                                                                                  | rotas, `tarefas.ts`                    | `manutencao-gestao-rotas` (LGPD), `manutencao-rotina-gestao` (registro sem nome)                                                                                                       |
| MA271–MA272 | feito: arquivos só com login e o `.view` (401/403/404), nosniff; o que a tela precisa vem nas respostas                                                                                                     | `arquivosGestao.ts`, `rotasGestao.ts`  | `manutencao-gestao-rotas`                                                                                                                                                              |

**Decisões DM101–DM111**: todas no código como "padrão a confirmar pelo
dono", cada uma num ponto só: `AVISO_DE_ATRASO_NA_ROTINA` (DM101),
`BASE_DA_PROXIMA_DATA` (DM102), `mttrHoras` (DM104), `SUBPASTAS_GESTAO` e o
perfil privado (DM105), `notificarUmComEmail` (DM106), `gravarMarcacoesLimpeza`
(DM107), `execucoesConfirmadas` (DM108), os detalhes (DM109), `listaRecentes`
(DM110); DM103 e DM111 não pedem código no servidor.

**Ajustes à especificação feitos na implementação** (o comportamento do PHP
continua a referência):

1. **XM104**: a recusa do ENUM vem da validação do contrato (400 "Dados
   inválidos na requisição."), antes de qualquer regra — o efeito é o mesmo
   (nada gravado, o PHP dava erro genérico ou 500). A tabela de §18.5 foi
   alinhada.
2. **MA222 e o núcleo**: o `enfileirar` do núcleo grava sempre (quem
   respeita `mail.enabled` é o envio). A rotina confere a chave
   (`configDoEmail`) e, desligada, grava só as notificações, sem nada na
   fila — como §18.4 promete ("Com `mail.enabled` desligado, nenhum"). O
   `notificarUmComEmail` ganhou a opção `email: false` para isso.
3. **Certificado acima de 5 MB**: o leitor do multipart descarta o arquivo
   antes da rota; a calibração é recusada com "Falha no upload do
   certificado (aceitos: PDF, JPG, PNG; máx 5MB)." e nada é gravado, como o
   `uploadFile` do PHP (`M/pages/calibration.php:60-64`). A foto da limpeza
   e da inspeção acima do teto segue a XM119 (gravado sem ela, com o aviso).
   Achado pelo teste de integração antes do commit.
4. **Largura do `mb_strimwidth`** (§18.12 item 6): a tabela é a do PHP 8.4,
   o da produção (`FAIXAS_LARGAS_MBSTRING`, 122 faixas, gerada pelo próprio
   `mb_strwidth` de cada ponto de código). O 8.3 conta 225 pontos de código
   a menos como largos (trigramas e hexagramas do I Ching, alguns
   ideogramas novos); o diferencial roda no 8.4 e confere a tabela inteira.
5. **Falha no meio da rotina**: um passo que falha não interrompe os
   seguintes, e a auditoria `cron_run` leva o que o passo contou até a falha
   (o `$osCreated` do PHP). Conferido no diferencial com a OS forçada a
   falhar (XM121: no app o plano da falha volta; no PHP ele já andou).

6. **Menu antes das telas**: o servidor já devolve o menu inteiro (MA265),
   como os Documentos fizeram na parte 2. Na web mudou só o que o menu novo
   pedia: a entrada `/manutencao` leva ao primeiro item que a pessoa alcança
   e que já tem tela (`TEM_TELA` em `paginas/manutencao/comum.tsx`; o
   Painel entra nela com a etapa das telas), e o caminho de um item da parte
   (b) cai na página desconhecida do módulo, que leva ao mesmo lugar sem
   voltar para si mesma. O e2e `manutencao-acesso` confere o menu inteiro
   por perfil.

**Medições (§18.7.5)** e o **e2e das telas da parte (b)** ficam para as
etapas web e integrar; os tempos medidos nesta etapa são os dos
diferenciais (a rotina inteira com 11 OS, 31 avisos e 47 e-mails em duas
cópias: ~1 s por lado).

### 18.14 Estado na web (etapa web, 7b)

As telas da parte (b) estão no app, com o mesmo desenho e o mesmo fluxo do
PHP, conferidas lado a lado com o PHP rodando no mesmo banco (1280 px nos
dois e 390 px no app: Painel, Preventivas, Calibração e Executar calibração,
Calendário, Estoque e a peça, Técnicos, Limpeza, Checklists e Registrar,
Inspeções, Rotas e Executar inspeção, Indicadores, Mapa de calor e ANVISA —
17 telas). Nenhuma mostra erro no console, violação de CSP nem rolagem
lateral em 390 px; o service worker continua sem guardar `/api` nem
downloads (regra do núcleo, sem mudança). Código:

- `apps/web/src/paginas/manutencao/` — `gestao.tsx` (o que as telas da
  parte b dividem: cartões de número, a chave do cache, a mensagem do erro,
  os rótulos dos ENUMs), `Painel.tsx`, `Preventivas.tsx`, `Calibracao.tsx`
  (lista e "Executar calibração"), `Calendario.tsx`, `Estoque.tsx`,
  `Peca.tsx`, `Tecnicos.tsx`, `Limpeza.tsx` (lista, checklists e registrar,
  com a assinatura desenhada), `Inspecoes.tsx` (lista, rotas e executar),
  `Indicadores.tsx`, `MapaDeCalor.tsx`, `Anvisa.tsx`;
- `apps/web/src/componentes/Grafico.tsx` e `graficoChart.ts` — o gráfico com
  o Chart.js empacotado (`chart.js` 4.4.1, sem CDN, sob a CSP), o rótulo
  para o leitor de tela e a tabela equivalente ("Ver como tabela"). São
  cópias dos arquivos da frente de Documentos parte 2 (a mesma dependência,
  a mesma versão): no merge das duas frentes fica um só, e o CSS do gráfico
  (`.doc-grafico-*` na seção "Manutenção, parte (b)" de `estilos/telas.css`)
  sai em duplicidade;
- rotas em `main.tsx` (`/manutencao/painel`, `preventivas`, `calibracao`,
  `calibracao/executar`, `calendario`, `estoque`, `estoque/:id`,
  `tecnicos`, `limpeza`, `limpeza/checklists`, `limpeza/registrar`,
  `inspecoes`, `inspecoes/rotas`, `inspecoes/executar`, `indicadores`,
  `mapa-de-calor`, `anvisa`); o item ativo do menu em `menus.ts`
  (`chaveAtiva`: a peça marca "Estoque"; checklists e registro marcam
  "Limpeza"; rotas e execução marcam "Inspeções"); a entrada `/manutencao`
  em `comum.tsx` vai ao Painel para quem tem `dashboard.view` (o primeiro
  item do menu do PHP) e, sem ele, ao primeiro item que a pessoa alcança
  (o `TEM_TELA` provisório da etapa API saiu);
- `apps/web/src/api.ts`: `api.excluir` aceita corpo (a contagem que a
  exclusão da rota leva, DM108).

Toda tela tem os estados de carregando, erro (com "Tentar de novo") e
vazio; os filtros moram no endereço (voltar desfaz o último filtro); as
tabelas viram cartões em 390 px; janelas com foco preso, Esc fecha e o foco
volta a quem abriu; os botões de ícone têm nome (`aria-label` com a coisa:
"Gerar OS do plano …", "Editar a peça …"); cada ponto da inspeção é um grupo
com legenda (o leitor anuncia "2. Corredor da UTI" antes de OK/Falha/N/A);
os gráficos são imagens com nome e têm a tabela equivalente.

| Requisitos  | Na web                                                                                                                                                                                                                                                                                                                                                 | Tela                                               | E2E                                                                                                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MA201–MA209 | feito: alerta das calibrações vencidas (todas contadas, até 5 nomes, XM113), seis cartões, "OS por mês" e "OS por status" com a tabela equivalente, últimas OS e resumo; nada grava (DM101)                                                                                                                                                            | `Painel.tsx`                                       | `manutencao-gestao-leituras` (diferencial dos cartões, Resumo, gráficos e alerta, fid2-03), `manutencao-paineis` (e2e: MA201–MA209, perfis, celular)                                  |
| MA210–MA216 | feito: lista com o atraso em vermelho e "(Atrasada)", "Novo Plano" e editar (janela), "Gerar OS" com a confirmação do PHP e a data mostrada (XM103: a aba velha recebe o aviso e a lista recarrega; o toque duplo gera uma OS), histórico sob demanda (XM117), excluir com a confirmação do PHP; `?plano=N` destaca a linha do aviso da rotina (DM101) | `Preventivas.tsx`                                  | `manutencao-preventivas` (MA210–MA216, MA213/XM103)                                                                                                                                   |
| MA217       | servidor (DM102); a tela mostra a próxima data no aviso, como o PHP (`OS … criada! Próxima manutenção: AAAA-MM-DD`)                                                                                                                                                                                                                                    | `Preventivas.tsx`                                  | MA213/XM103                                                                                                                                                                           |
| MA218–MA225 | servidor (rotina); a web não grava aviso                                                                                                                                                                                                                                                                                                               | —                                                  | —                                                                                                                                                                                     |
| MA226–MA234 | feito: filtros (situação no endereço), cartões, "Nova Calibração" e editar com o certificado (PDF ou imagem), histórico, "Executar calibração" com a data de hoje e o equipamento do endereço (inválido → volta à lista com "Equipamento inválido."), CSV e "Imprimir/PDF" só com `export.view` (XM114)                                                | `Calibracao.tsx`                                   | `manutencao-preventivas` (MA226–MA234)                                                                                                                                                |
| MA235–MA236 | feito: grade começando na segunda, hoje marcado (`aria-current="date"`), mês anterior/"Hoje"/próximo, título cortado em 25 colunas com `cortarComoMbStrimwidth` e o título inteiro no `title`                                                                                                                                                          | `Calendario.tsx`                                   | `manutencao-gestao-leituras` (diferencial da lista do mês, fid2-02/fid2-03), `manutencao-paineis` (e2e: MA235–MA236)                                                                  |
| MA237–MA242 | feito: filtros (nível no endereço), quantidade no mínimo ou abaixo destacada (com o texto para o leitor), "Nova Peça", a peça com movimentações e histórico; só leitura a quem só vê (XM115); peça usada numa OS não sai (a recusa do servidor no aviso)                                                                                               | `Estoque.tsx`, `Peca.tsx`                          | `manutencao-estoque` (MA237–MA242, XM115)                                                                                                                                             |
| MA243–MA245 | feito: cadastro e edição (janela), exclusão com a confirmação do PHP; quem não tem `technicians.delete` não vê o botão                                                                                                                                                                                                                                 | `Tecnicos.tsx`                                     | `manutencao-estoque` (MA243–MA245)                                                                                                                                                    |
| MA246–MA252 | feito: lista com período e setor, detalhe da execução (DM109, com o aviso das antigas), checklists (itens um por linha; o setor desativado continua na opção, U7), registrar com itens, assinatura desenhada (mouse, toque, caneta) e foto, avisos do que não foi gravado (XM119), lista de 200 com o aviso (DM110), CSV                               | `Limpeza.tsx`                                      | `manutencao-limpeza` (MA246–MA252)                                                                                                                                                    |
| MA253–MA257 | feito: lista com detalhe (DM109), rotas (locais um por linha), executar com OK/Falha/N/A e observação por ponto, foto e observação geral; excluir rota com a contagem e a pergunta de novo se mudou (DM108)                                                                                                                                            | `Inspecoes.tsx`                                    | `manutencao-limpeza` (MA253–MA257)                                                                                                                                                    |
| MA258–MA262 | feito: indicadores (cartões, barras de conformidade), mapa de calor com os períodos no endereço, ANVISA com o "Criar plano" (DM111), CSV e impressão                                                                                                                                                                                                   | `Indicadores.tsx`, `MapaDeCalor.tsx`, `Anvisa.tsx` | `manutencao-gestao-leituras` (diferencial dos indicadores, do mapa 30/90/365 e da ANVISA, fid2-03), `manutencao-paineis` (e2e: MA258–MA260, perfis), `manutencao-preventivas` (DM111) |
| MA263–MA264 | feito: os botões CSV (download) e "Imprimir/PDF" (aba nova) de calibração, limpeza e ANVISA                                                                                                                                                                                                                                                            | as três telas                                      | MA226–MA234, MA246–MA252                                                                                                                                                              |
| MA265–MA268 | feito: menu inteiro por perfil, item ativo de cada tela, entrada no Painel, destinos dos destaques e das notificações                                                                                                                                                                                                                                  | `menus.ts`, `comum.tsx`                            | `manutencao-acesso` (menu de 5 perfis), celular                                                                                                                                       |
| MA269–MA270 | servidor; a web não grava auditoria                                                                                                                                                                                                                                                                                                                    | —                                                  | —                                                                                                                                                                                     |
| MA271–MA272 | feito: certificado, fotos e assinatura lidos com a sessão (o PDF baixa; a imagem abre numa janela); sem sessão, 401                                                                                                                                                                                                                                    | `Calibracao.tsx`, `Limpeza.tsx`, `Inspecoes.tsx`   | MA226–MA234, MA246–MA252, MA253–MA257                                                                                                                                                 |

**Decisões tomadas por padrão (padrão a confirmar pelo dono, §18.4):** a web
segue as DM101–DM111 do servidor; nas telas aparecem a DM101 (o painel não
grava o aviso; o link da rotina destaca o plano), a DM104 (o MTTR do painel
nas duas telas, com uma casa), a DM105 (arquivos só com login, sempre pela
sessão), a DM108 (a confirmação com a contagem), a DM109 (as janelas de
detalhe), a DM110 (o aviso das 200) e a DM111 (o "Criar plano" abre o Novo
Plano com o equipamento escolhido). A DM103 (técnicos à parte dos usuários)
e a DM106 (um e-mail por usuário por aviso novo) não pedem nada da web.

**Divergências da web (parte b; continuam as XMW1–XMW12 do §15):**

| #     | PHP                                                                                                                                                                                               | App                                                                                                                                                                                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XMW13 | Gráficos só em `<canvas>`, sem nome nem texto, com o Chart.js do CDN                                                                                                                              | O Chart.js empacotado (a CSP do app não carrega script de fora); cada gráfico é uma imagem com nome e tem o botão "Ver como tabela" com a tabela equivalente (MA209)                                                                                 |
| XMW14 | "ver detalhes" (alerta), "Ver todas" (últimas OS), "Dashboard" (Indicadores), "Criar plano" (ANVISA) e o link do histórico aparecem a todos                                                       | Só a quem pode abrir o destino (`calibration.view`, `service_orders.view`, `dashboard.view`, `maintenance.create`, `equipment.view`); o clique daria 403 (como a XM114)                                                                              |
| XMW15 | O alerta lista os nomes devolvidos (até 5)                                                                                                                                                        | Até 5 nomes e ", …" quando a contagem (todos, XM113) passa dos nomes mostrados                                                                                                                                                                       |
| XMW16 | "OS por status" sem OS desenha um gráfico vazio                                                                                                                                                   | "Nenhuma OS registrada." (o texto da tabela das últimas OS)                                                                                                                                                                                          |
| XMW17 | A peça abre o formulário "Editar Peça" a quem só vê                                                                                                                                               | Título "Peça: <nome>" e os dados sem campos (XM115)                                                                                                                                                                                                  |
| XMW18 | As setas do calendário andam para qualquer ano                                                                                                                                                    | As setas somem fora de 2000–2100 (a faixa de datas do app, MA14); "Hoje" sempre volta                                                                                                                                                                |
| XMW19 | A execução de limpeza e a inspeção não têm tela de detalhe (PDM113)                                                                                                                               | Botão "Detalhes" abre a janela (DM109); nas execuções gravadas pelo PHP, os itens vêm do checklist de hoje com o aviso "Itens conforme o checklist de hoje."                                                                                         |
| XMW20 | Excluir rota apaga as inspeções sem dizer quantas                                                                                                                                                 | A confirmação diz quantas; se mudou entre a lista e o clique (409), a tela pergunta de novo com a contagem nova (DM108)                                                                                                                              |
| XMW21 | Certificado, fotos e assinatura abertos pela URL pública numa aba                                                                                                                                 | Lidos com a sessão (DM105): o certificado PDF baixa; imagem, foto e assinatura abrem numa janela ("Certificado — <equipamento>", "Foto …", "Assinatura — …"); falha → "Não foi possível abrir …"                                                     |
| XMW22 | Cada clique em "Gerar OS" envia o formulário (o toque duplo pode enviar dois)                                                                                                                     | O botão fica ocupado até a resposta; a aba velha recebe a recusa do servidor (XM103) e a lista recarrega                                                                                                                                             |
| XMW23 | Cada envio recarrega a página e o aviso aparece no topo                                                                                                                                           | O aviso do servidor aparece no topo da tela seguinte (o padrão do §15); o erro de um formulário fica na janela, com o foco                                                                                                                           |
| XMW24 | Os rádios OK/Falha/N/A de cada ponto ficam soltos, sem grupo (o nome do ponto é só texto)                                                                                                         | Cada ponto é um grupo com legenda ("1. Recepção principal") e os três rádios com nome; a observação do ponto tem rótulo próprio                                                                                                                      |
| XMW25 | Ícones dos cartões "Equipamentos" e "MTTR" sem desenho (PDM120)                                                                                                                                   | Os seis cartões com o fundo claro da cor do ícone                                                                                                                                                                                                    |
| XMW26 | O número da barra amarela do mapa de calor em branco (PDM123); (no app de antes) os botões do período "30d", "90d", "365d" com um `aria-label` ("Últimos 30 dias") que trocava o nome que aparece | Texto escuro nas barras de cor clara (amarela, azul-clara, clara), contraste de pelo menos 4,5:1 (web1-04); os botões com o texto que aparece no começo do nome e o resto ("(últimos 30 dias)") só para o leitor de tela, sem `aria-label` (web1-05) |

**Achados do servidor nesta etapa (corrigidos com teste, o código é da
etapa API):**

1. **Opções do plano** (`GET /preventivas/opcoes`): o rótulo de equipamento
   sem código saía " - Nome" (o PHP mostra só o nome:
   `maintenance.php:304`). Agora "código - nome" só com código; teste em
   `manutencao-gestao-rotas.test.ts` ("opções do plano"), que falha no
   código antigo.
2. **Contagem de inspeções na lista de rotas** (`GET /inspecoes/rotas`): a
   subconsulta usava `${ir.id}`, que o Drizzle escreve sem qualificar
   (`id`) num select de uma tabela só; dentro da subconsulta a coluna virava
   a da própria execução, e a lista dava a todas as rotas o mesmo número (as
   execuções cujo `route_id` era igual ao próprio id). A confirmação da
   DM108 mostrava a contagem errada e sempre caía no 409. A coluna agora vai
   qualificada pela tabela (`man_inspection_routes.id`); teste novo
   ("a lista de rotas conta as inspeções de cada rota": 3 e 0, falha no
   código antigo com 1 e 1) e o e2e MA253–MA257 (2 → 3, duas perguntas).
   Nenhum outro `sql` da Manutenção faz subconsulta correlacionada.

**Fora do módulo:** `api.excluir` com corpo (acima).

**E2E** (`apps/web/e2e/manutencao-*.spec.ts`, faixa `manutencao`, build de
produção; 14 casos novos, 59 na faixa), com as contas do §15 e os dados
fictícios da parte (b) semeados por `semearParteB` em `e2e/apoio/manutencao.ts`
(planos atrasado, futuro, para gerar OS, para excluir e de título comprido;
calibrações vencida, a vencer e não conforme; técnicos; checklists, um em
setor desativado; uma execução no formato do PHP; rotas, uma com inspeções):

- `manutencao-paineis`: MA201–MA209 (topo → Painel, alerta, cartões,
  gráficos sob a CSP, "Ver como tabela" pelo teclado, "Ver todas", "ver
  detalhes" → calibrações vencidas), MA235–MA236 (o técnico anda pelos
  meses, volta a hoje, título cortado, fim da faixa sem seta), MA258–MA260
  (indicadores e mapa, período no endereço e voltar), perfis (Visualizador
  só lê, Limpeza sem o que é da manutenção) e celular (17 telas da parte b
  sem rolagem lateral, menu pelo ☰);
- `manutencao-preventivas`: MA210–MA216 (plano digitado, data com ano
  errado barrada, editar, histórico, Esc devolve o foco, excluir
  cancelado e confirmado, destaque do link da rotina), MA213/XM103 (toque
  duplo → uma OS; aba velha recusada; o técnico sem excluir e o 403),
  DM111, MA226–MA234 (certificado PDF baixa, sem sessão 401, imagem na
  janela, histórico, executar, CSV, impressão, equipamento inválido);
- `manutencao-estoque`: MA237–MA242 (estoque baixo e voltar, peça nova,
  entrada, reabrir, peça usada recusada, excluir), XM115, MA243–MA245
  (especialidade colada, edição só com o teclado, exclusão);
- `manutencao-limpeza`: MA246–MA252 (checklist com itens colados, setor
  desativado mantido, execução com dois de três itens, assinatura
  desenhada com o mouse e foto — conferidas no banco —, janelas, 401 sem
  sessão, arquivo que não é imagem, voltar e avançar, CSV, período sem
  execução), MA253–MA257 (inspeção com falha e foto pelo técnico, detalhe,
  nova rota, exclusão que pergunta de novo, DM108).

As fotos e os certificados do e2e vão para a raiz privada temporária do
`playwright.config.ts` (§15), nunca para `uploads/` nem `storage/` do
repositório.

**O que fica (parte b, web):**

1. **Merge com Documentos parte 2**: `Grafico.tsx`, `graficoChart.ts`, a
   dependência `chart.js` e o CSS `.doc-grafico-*` existem nas duas frentes;
   ficar com um só.
2. **Medições** das telas (listas de 200, painel e mapa com muitos dados) e
   o roteiro dos testadores da parte (b): etapa Integrar.
3. **PDM120** é do PHP (tema do portal); o app não depende dele.

### 18.15 Estado na implantação (etapa deploy, 7b)

Preparado em `deploy/vps/` **sem ligar nada na produção**: o executor das
rotinas continua `php` (`cron.executor`) e os timers só entram com
`TAREFAS_NODE=1`, como na parte (a). O roteiro de operação está no
`deploy/vps/README.md` (seção "Manutenção (partes a e b)", a tabela das
tarefas, "A rotina da Manutenção" e o Diagnóstico).

**Achado: o Nginx cortava em 1 MB os envios da parte (b).** O bloco da
Manutenção no `nginx/unificar-app.conf` (parte a) deixava 6 MB só para
`POST /os` e `PUT /os/:id`; o certificado de calibração (`POST /calibracoes`,
`POST /calibracoes/:id`), a execução de limpeza com foto e assinatura
(`POST /limpeza/execucoes`) e a inspeção com fotos (`POST /inspecoes`) caíam
no 1 MB do resto da API: um PDF de 2 MB voltava 413 em HTML do Nginx, sem
chegar ao Node (o teto da API é 6 MB, `LIMITES_MANUTENCAO.pedidoChamadoBytesMax`,
e o `conferirTamanho` responde 413 em JSON). A regex agora cobre as quatro
rotas. O teste "Nginx × API da Manutenção (partes a e b, carga1-04)" de
`implantacao.test.ts` enumera, da própria API, as rotas com `conferirTamanho`
no `onRequest` e exige que sejam exatamente as que o Nginx deixa passar com
6 MB (falha no arquivo antigo: 3 rotas contra 7). O `smoke-test.sh --app`
confere os 413 em JSON acima de 6 MB nas quatro, os 2 MB chegando ao Node e
os 2 MB recusados no resto da API da parte (b).

**Raiz privada (DM4, DM105).** Os certificados e as fotos de limpeza e de
inspeção novos vão para `<STORAGE_DIR>/uploads/manutencao/{calibrations,
cleaning,inspections}`, ao lado de `os_photos` (parte a):

- `webapp.env.modelo` ganhou `STORAGE_DIR` (o provisionar preenche com
  `<raiz>/storage`, e o `webapp_conferir_env` lembra quando o webapp.env
  aponta para outro lugar). Vazio, o Node não grava o arquivo (o registro é
  gravado sem ele, como o `uploadFile` do PHP que falha) e a unit sai sem a
  linha de escrita;
- a unit do Node ganhou `ReadWritePaths=-<STORAGE_DIR>/uploads/manutencao`
  (só essa pasta de `storage/`; o "-" deixa a unit subir antes de a pasta
  existir), renderizada por `webapp_manutencao_escrita` (`lib/webapp.sh`),
  que recusa caminho relativo, `/`, `..` ou com espaço;
- o `permissoes.sh`, com o app novo ligado (`WEBAPP_PUBLICAR=1` e o usuário
  do Node criado), deixa `storage/` e `storage/uploads/` do site com o grupo
  do Node e 0710 (o Node só atravessa: não lista nem entra em `logs/`,
  `cache/`, `backups/` nem nas privadas do RH, que seguem 0770 do site), e a
  raiz privada e as quatro subpastas do Node, 0750/0640, sem grupo dividido
  com o PHP (plano da migração, §4.5). A troca passa por 0700 antes de o
  grupo mudar; o `arvore` do site não toca nessas duas pastas nem desce na
  raiz privada; o temporário `.envio-*.part` em andamento fica com o modo
  dele, e o esquecido há mais de 2 h é apagado. Desligado, tudo volta ao site
  (0770/0660). Dois testes em `implantacao.test.ts` rodam o bloco de verdade
  numa pasta temporária ("raiz privada da Manutenção no unificar-permissoes"),
  e cada um destes quatro mutantes os faz falhar: sem a poda da raiz privada,
  sem as pastas fixas, o grupo trocado antes do 0700, o `chmod` no `.part`;
- o `smoke-test.sh --app --raiz` confere `storage` e `storage/uploads`
  (`unificar-webapp 710`), a raiz privada (`unificar-webapp 750`), nada de
  dono estranho nem aberto a outros, o Node gravando em cada subpasta, o Node
  sem listar `storage/` e o `www-data` sem alcançar a raiz privada.

**Banco.** Os privilégios por coluna da parte (b) já estavam em
`mariadb/webapp-privilegios.txt` desde a etapa API (§18.8, §18.13): conferidos
contra o schema Drizzle e o que as rotas e a rotina leem e gravam, sem
mudança. O `usuario-do-banco.test.ts` roda a parte (b) inteira e a rotina com
o usuário restrito (e as recusas: `DELETE` em `man_cleaning_executions`,
`UPDATE` de `hospital_id` em planos, `SELECT` de `executed_by`), e o
`privilegios-webapp` confere o arquivo.

**Rotina `manutencao-rotina`.** A unit modelo (`unificar-tarefa@.service`) e o
timer de hora em hora (`:05`) da parte (a) servem como estão; a rotina não
grava arquivo (sem `ReadWritePaths`) e não fala com nada fora da máquina (o
e-mail vai para a `mail_queue`). Medida no contêiner com o pior caso de
recuperação de atraso (5 000 planos vencidos, 2 000 calibrações na janela,
1 000 peças no mínimo, 20 000 lidas antigas, 6 gestores com e-mail): 1 320 s
e 139 MB na primeira rodada (5 000 OS, 77 502 avisos, 77 502 e-mails), 318 s e
138 MB na seguinte, sem nada novo. `TimeoutStartSec=55min`, `TimeoutStopSec=4min`
e `MemoryMax=512M` ficam (DM113). O custo vem da conferência de repetição dos
avisos, que lê todas as notificações do gestor (o índice de `notifications`
é `user_id, read_at`, como no PHP). **Corrigido na revisão 1 (carga1-02,
§18.17):** a medida "0,2 ms com um índice" não valia para a consulta de
então, que procurava o dia com `DATE(created_at) = CURDATE()` — com o
índice `(user_id, module, type, created_at)` ela só usa o começo dele e lê
todas as notificações do gestor daquele tipo. A consulta agora procura por
faixa (`created_at >= CURDATE() AND created_at < CURDATE() + INTERVAL 1
DAY`, o mesmo resultado). Medida em estado estável (6 gestores × 15 000
notificações em 90 dias, mediana de 200 conferências de um aviso novo): sem
o índice, 14 ms com a faixa ou com o `DATE()`; com o índice, 3,0 ms com o
`DATE()` e 0,16 ms com a faixa (3 linhas lidas). O índice continua por
migração no dia D, lista da etapa 11.

**Decisões (padrão a confirmar pelo dono):**

| #     | Decisão (padrão adotado)                                                                                                                                                                                                                                                                                                                                                                                                           | Alternativas                                                                                           | Onde trocar                                                        |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| DM112 | **Raiz privada só do Node, com travessia**: `storage/` e `storage/uploads/` continuam do site, com o grupo do Node e 0710; a raiz da Manutenção e as subpastas, do Node (0750/0640). Até a virada o PHP grava as fotos antigas na pasta pública e não lê a privada.                                                                                                                                                                | grupo dividido com o PHP (como `uploads/documentos`); `STORAGE_DIR` fora da raiz do portal, só do Node | `permissoes.sh` (bloco de `storage/`), `webapp_manutencao_escrita` |
| DM113 | **Tetos da rotina como estão** (55 min, 4 min para parar, 512 MB): a medida do pior caso cabe; um atraso maior termina nas rodadas seguintes (cada plano reivindicado com a OS na mesma transação). Revisão 1 (§18.17): depois do SIGTERM a rodada para entre um item e o seguinte e não começa o passo 5 (carga1-03); o passo 4 apaga no máximo 500 000 lidas por rodada (carga1-04); os passos leem em páginas de 500 (seg1-03). | prazo maior; um teto de planos por rodada no código                                                    | `systemd/unificar-tarefa@.service`                                 |

**Para a etapa 11 (virada), além de §18.12:**

1. Nginx do modo "sem PHP": negar `/uploads/manutencao/os_photos/`,
   `/calibrations/`, `/cleaning/` e `/inspections/` (os arquivos antigos
   continuam no disco e o Node os lê pela pasta pública até o D, DM4/DM105);
   hoje o Nginx ainda os serve, como o PHP.
2. `permissoes.sh` no modo "sem PHP" (plano §8.3): `storage/uploads` inteira
   do Node, e a travessia de DM112 deixa de ser preciso.
3. O índice `(user_id, module, type, created_at)` em `notifications`, por
   migração (acima). A consulta da rotina já procura o dia por faixa de
   datas (revisão 1, carga1-02), então o índice vale assim que entrar: 14 ms
   → 0,16 ms por conferência com 15 000 notificações por gestor.
4. O item 3 de §18.12: a negação no Nginx continua para a etapa 11; a
   criação das subpastas na raiz privada está feita (acima).

**Ensaio local** (`deploy/vps/ensaio/ensaio-local.sh`, pelo roteiro da
etapa): o passo `tarefas` ganhou o 4c, a rotina inteira pela unit com o
executor `node` (um plano vencido, uma calibração vencida e uma peça sem
saldo de um gestor fictício: 1 OS, 4 avisos e 4 e-mails na fila, a lida
antiga apagada, `cron_run` na auditoria, nada de nome ou e-mail no journal
nem no registro, a segunda rodada sem dobrar, duas ao mesmo tempo com uma OS
só), e o passo 6 confere que, com o executor `php`, a unit não roda (nenhuma
OS, aviso ou e-mail novo, o registro igual). Resultado no ensaio da etapa
(`subir --recriar-banco`, `validar`, `webapp`, o `smoke-test.sh --app --raiz`,
o e2e da Manutenção contra o Nginx do ensaio, `tarefas`, `parar`, `limpar`):
`nginx -t` e `systemd-analyze verify` sem erro; o smoke com 262 conferências
certas (as da parte b e da raiz privada inclusive); 23 casos do e2e
(`manutencao-paineis`, `-preventivas`, `-estoque`, `-limpeza` e `-os`, menos o
MAN-07, que confere a foto na pasta local do e2e) passando, com os arquivos
gravados pelo Node do ensaio na raiz privada (`unificar-webapp`, 0750/0640, nas
quatro subpastas); o 4c e o passo 6 certos, e o `smoke-test.sh --tarefas` com
89 conferências certas.

### 18.16 Integração da parte (b) (etapa Integrar, 7b)

Fechamento da parte (b) no mesmo branch (`migracao/etapa7-manutencao`),
depois da etapa de implantação (§18.15): rodada limpa, a rotina inteira
contra o cron do PHP no banco do ambiente de testes (com o executor trocado
no meio do dia), o roteiro dos testadores das duas partes no app, o
tradutor, as colunas, as medições em volume realista e as correções do que
apareceu.

**Perda de dado no PHP (não corrigido no PHP, por decisão do dono): PDM121.** O passo 1 do cron do PHP (`M/cron/run.php:126-190`)
reivindica o plano vencido (avança o `next_date`) **antes** de gravar a OS,
fora de transação, e sorteia o número com `generateOsNumber()`
(`M/config.php:271-277`: `OS-AAAAMMDD-XXXX`, 4 dígitos hexadecimais, 65 536
por dia, sem novo sorteio). Na primeira colisão com a chave única
`uk_man_os_number`, a exceção sai do laço inteiro: o plano já avançado fica
**sem a OS preventiva daquele período** (só uma linha no log do cron) e os
planos seguintes esperam a próxima rodada. Medido (§18.16.6): com 1 672
planos vencidos, o PHP criou 470 OS, deixou 1 plano avançado sem OS e 1 201
ainda vencidos; o app criou as 1 672 (repete o sorteio até 5 vezes, XM9, e
reivindica o plano e grava a OS na mesma transação). Na operação normal
(poucas OS por dia) a chance por dia é pequena; com atraso acumulado (o
cron parado alguns dias) ou muitos planos, a colisão é quase certa. Por
decisão do dono de 24/12/2026 ("Não precisa se preocupar com o sistema
atual, apenas com o novo.";
[`migracao-total.md`](migracao-total.md#2-princípios), §2, itens 3 e 4), o
PHP não é corrigido: o PDM121, como os demais PDM101–PDM124, fica no PHP até
a virada, e o app já corrige (XM9: novo sorteio até 5 e plano + OS na mesma
transação). A consulta somente leitura que lista os planos com
`last_executed` sem a OS preventiva correspondente
(`sql/consultas/manutencao-planos-sem-os-producao.sql`) fica para a etapa 11
(`migracao-total.md` §5, pendências da etapa 11; nota da junção, 24/12/2026).

#### 18.16.1 Rodada limpa

`node_modules` e `dist` apagados, banco recriado, pelo `pesado.sh` da
frente: `pnpm install --frozen-lockfile --offline`, `pnpm typecheck`,
`pnpm lint`, `pnpm test` (API: 117 arquivos e 1 535 testes certos, 2
arquivos e 13 testes pulados de propósito — as medições só com
`MEDIR_MANUTENCAO=1`; `shared` 129, `db` 142, `documentos` 82), `pnpm e2e
--workers=2` (219 certos, 10,1 min) e `verificar:permkeys` ("catálogo em
dia, 8 módulos, 248 permissões"). A rodada final, depois das correções
desta etapa, está no fim da seção (§18.16.9).

#### 18.16.2 Rotina: diferencial contra o cron do PHP no banco do ambiente de testes

`apps/api/test/diferencial/manutencao-rotina-semeado-b.test.ts`, com o
apoio `test/apoio/rotinaManutencao.ts` (retrato por id das tabelas que a
rotina mexe, cron de teste com o `mail()` capturado por um sendmail local,
nunca enviado). O banco nasce do `scripts/ambiente-testes.php`; por cima,
com os próprios equipamentos e contas do ambiente, um dia com trabalho para
a rotina (planos vencidos, vencendo hoje, novos, desativado; calibrações nas
três faixas, fora da janela e empatadas na maior data; peças no mínimo e
desativada; notificações lidas antigas). Dados fictícios.

1. **Três cópias do mesmo banco**: `php cron.php --module=manutencao` numa,
   a tarefa `manutencao-rotina` do Node noutra (e-mail desligado, como o
   ambiente) e numa terceira com o e-mail ligado. Por id: as mesmas tabelas
   mudam; as mesmas 5 OS (o mesmo conjunto de ids, cada uma com as colunas
   do plano); os mesmos planos avançados para a mesma data; as mesmas
   notificações lidas apagadas; as mesmas linhas de código; a mesma
   auditoria `cron_run` (`os=5 calib=6 stock=2 codes=7`). As notificações
   (PHP 26, Node 34) e os e-mails (PHP 26 pelo `mail()`, Node 34 na fila,
   corpo decodificado) são os do PHP mais os 8 do passo 0 (DM101, dois
   gestores com e-mail), e só eles.
2. **Executor trocado no meio do dia** (plano §8.5): o cron do PHP às H, a
   troca, o Node às H+1 — nenhuma OS, aviso ou e-mail em dobro, e a rodada
   seguinte também não.
3. **O aviso de atraso que o GET de `notifications.php` do PHP gravou no dia
   da troca** (o cron do PHP parado, os planos vencidos, alguém abriu a
   página): o passo 0 não o repete para quem já o recebeu. **Achado e
   corrigido aqui** (§18.16.7, item 1).

Certos no PHP 8.3 e no 8.4 (`PHP_BIN`), 3 de 3 em cada.

**Agendador** (MA104/MA218): o timer `unificar-tarefa@manutencao-rotina`
(`*-*-* *:05:00`), a trava `GET_LOCK` e o executor único seguem os da
§18.15, conferidos no ensaio local daquela etapa (o passo 4c e o passo 6);
o diferencial acima prova a troca do executor no meio do dia.

#### 18.16.3 Roteiro dos testadores no ambiente de testes

[`docs/roteiro-manutencao.md`](roteiro-manutencao.md) agora cobre as duas
partes: os casos MAN-01 a MAN-03 e MAN-11 a MAN-21 de
`docs/roteiro-de-testes/manutencao.md` reescritos para as telas do app, com
os mesmos códigos, e o caso novo MAN-31 (a rotina disparada à mão gera a
preventiva vencida, avisa o atraso uma vez e não repete: DM101 e DM102).
Marcados com ◆ os que mudam de propósito: o MAN-02 (meses em português,
XM101) e o MAN-31. O MAN-08 (o status pelo "Aplicar", com o Dashboard), o
MAN-09 (com a tela Estoque), o MAN-24 (com o Mapa de Calor e a ANVISA) e o
MAN-27 (com o Dashboard no celular) ganharam o que esperava a parte (b).

Executado passo a passo por `apps/web/e2e-ambiente/manutencao.roteiro.ts`
contra o build de produção na porta da etapa, no banco do ambiente de
testes recém-zerado, com o executor do Node e a rotina disparada pelo
comando de verdade (`AMBIENTE_COMANDO_ROTINA`): **31 de 31**; nenhum erro de
console, nenhuma recusa de CSP, e o log da API (nível `warn`) vazio nas seis
execuções. O que falhou no caminho era do próprio arquivo de teste, que
ainda descrevia a tela de antes das revisões da parte (a) (§18.16.7, item
3); nenhuma tela mudou.

#### 18.16.4 Endereços antigos (tradutor)

Os destinos da parte (b) (§18.3.4, MA267) estão no mapa
`enderecosAntigos.ts` desde a etapa API e não mudaram: painel, preventivas
(com `id`, `action=add` e `equipment_id`), calibração (com `status`,
`equipment_id` e `action=execute`), calendário (`month`), estoque
(`filter`, `filter_stock`, `pg`, `action=edit&id`), técnicos, limpeza
(filtros, `action=plans|record`, `schedule_id`), inspeções
(`action=routes|execute`, `route_id`), indicadores, mapa de calor
(`period`), `anvisa-report` e as exportações de calibração e limpeza (CSV e
impressão); a página desconhecida (inclusive `anvisa_report`, que o PHP
também manda para o painel) cai na entrada com `exato: false`. Testes:
`test/diferencial/manutencao-tradutor.test.ts` (88 casos: cada padrão
antigo das duas partes, os links que a rotina do PHP grava, 3 000 entradas
sorteadas sem sair do domínio, o menu contra o `module.php`) e, no ambiente
de testes, o MAN-29 e o MAN-31 (a notificação gravada pela rotina abre a
OS).

Na junção ao principal (24/12/2026; pendência int5r-04 da junção da etapa
5): a página, a ação de equipamentos, o tipo da exportação e os tokens
passam pelo `minusculasPhp` do núcleo (o `strtolower` do PHP 8 só troca
A–Z) em vez do `toLowerCase`, que trocava também o "K" do Kelvin (U+212A) e
o "İ" (U+0130): `page=stocK` (com o Kelvin) ia para o Estoque no app e é
página desconhecida no PHP. Casos novos em `manutencao-tradutor.test.ts`,
que reprovam com o código de antes.

#### 18.16.5 Colunas lidas e gravadas

A §18.8 foi conferida contra o código no fim desta etapa: nada mudou. A
correção do passo 0 (§18.16.7, item 1) passa a ler também
`notifications.message`, que o GRANT por coluna de
`deploy/vps/mariadb/webapp-privilegios.txt` já dá (`SELECT(...,message,...)`);
a do MTBF (item 2) lê as mesmas colunas de `man_service_orders`. O
`usuario-do-banco.test.ts` roda as duas partes, a rotina inteira inclusive,
com esses privilégios.

#### 18.16.6 Medições

`apps/api/test/integracao/manutencao-medicoes-b.test.ts` (só com
`MEDIR_MANUTENCAO=1`; uma cópia própria do banco de testes, apagada no
fim). Volume: 5 000 equipamentos em 30 setores; 100 001 OS em 3 anos; 3 000
planos (1 643 vencidos, 10% inativos); 20 000 calibrações (2 111 eventos no
mês do calendário); 20 000 peças (2 000 no mínimo) e 50 000 movimentações;
200 técnicos; 50 000 execuções de limpeza (4 320 nos últimos 30 dias); 20
rotas e 20 000 inspeções. App: pedidos pelo `inject` da API compilada, com
p50/p95, consultas ao banco por pedido, pico de memória do processo (RSS e
heap) e tamanho da resposta. PHP: as mesmas páginas pelo `php -S` com
`memory_limit` 256M e um medidor de memória por pedido, no mesmo banco.
Máquina de 4 núcleos dividida com as outras frentes: os números valem pela
ordem de grandeza.

| Tela ou operação                                  | App: p50 / p95                    | Consultas | Memória (pico do pedido) | Resposta     | PHP: p50 · memória · resposta                      |
| ------------------------------------------------- | --------------------------------- | --------- | ------------------------ | ------------ | -------------------------------------------------- |
| Painel                                            | 276 / 286 ms                      | 16        | heap +0,8 MB             | 1,7 KB       | 377 ms · 0,7 MB · 35 KB                            |
| Indicadores (MTBF sobre 100 mil OS)               | 536 / 575 ms (era 840 ms, item 2) | 11        | heap +10,9 MB            | 1,3 KB       | 243 ms · 10,4 MB · 35 KB                           |
| Mapa de calor, 30 / 365 dias                      | 133 / 152 ms                      | 4         | < 1 MB                   | 2,9 KB       | 133 / 156 ms · 0,6 MB · 48 KB                      |
| Relatório ANVISA                                  | 91 / 110 ms                       | 5         | heap +12,1 MB            | 1,3 MB       | 110 ms · 14,4 MB · 4,3 MB                          |
| Calendário (2 111 eventos)                        | 18 / 29 ms                        | 4         | heap +6,7 MB             | 176 KB       | 20 ms · 3,4 MB · 603 KB                            |
| Preventivas (3 000 planos)                        | 28 / 36 ms                        | 3         | heap +8,4 MB             | 761 KB       | 644 ms · 54 MB · 25 MB                             |
| Calibração, lista sem filtro (20 000)             | 220 / 278 ms                      | 4         | RSS +13,6 MB             | 6,8 MB       | **500: memória esgotada** (228 MB, 1,8 s) — PDM122 |
| Calibração, só vencidas                           | 116 / 117 ms                      | 4         | heap +26 MB              | 3,4 MB       | —                                                  |
| CSV de 20 000 calibrações / impressão             | 204 / 254 ms                      | 5         | RSS +6,8 / +9,4 MB       | 3,2 / 4,7 MB | CSV 153 ms · 46 MB · 3,2 MB                        |
| CSV acima do teto (20 001)                        | 413 em 5 ms                       | 3         | —                        | —            | exporta tudo (158 ms · 46 MB)                      |
| Estoque: 1ª página / última / busca / saldo baixo | 25 / 33 / 34 / 23 ms              | 4         | < 1 MB                   | 2,8 KB       | 25 / 37 / — / 26 ms · 0,6 MB · 61 KB               |
| Estoque: detalhe da peça                          | 4 ms                              | 4         | < 1 MB                   | 0,5 KB       | 4 ms                                               |
| Técnicos (200)                                    | 4,5 ms                            | 3         | heap +1,3 MB             | 31 KB        | 8 ms · 2,5 MB · 992 KB                             |
| Limpeza / inspeções                               | 10 / 24 ms                        | 5 / 4     | heap +2 MB               | 44 / 29 KB   | 12 / 26 ms                                         |
| CSV de limpeza com 50 000 execuções               | 413 (teto de 20 000, MA96)        | 3         | —                        | —            | 223 ms · 62 MB · 4,7 MB                            |

**Rotina** (o comando compilado, do mesmo estado, no mesmo banco): com
1 672 planos vencidos, o Node levou 49,7 s e pico de 168 MB de RSS (1 672
OS, 10 784 avisos, e-mail desligado); a rodada seguinte, 21,6 s e 165 MB,
nenhuma OS nova; o `--simular`, 0,5 s. O cron do PHP, 27,1 s, mas só 470
OS, 5 094 avisos e 1 201 planos ainda vencidos (PDM121). Cabe nos tetos da
unit (55 min, 512 MB, DM113). A segunda rodada custa pela conferência de
repetição dos avisos (milhares de calibrações e peças por gestor): o
índice `(user_id, module, type, created_at)` em `notifications` da §18.15
continua na lista da etapa 11 — e só serve com a consulta por faixa de
datas, como ficou na revisão 1 (carga1-02, §18.17; com o `DATE()` de antes,
3,0 ms por conferência mesmo com o índice).

#### 18.16.7 Achados e correções

1. **Rotina, passo 0 (DM101), no dia da troca do executor:** o PHP grava o
   aviso "Manutenção Atrasada" no GET de `notifications.php` com o link da
   lista de Preventivas, sem o plano; o passo 0 grava o mesmo aviso com o
   link do plano. A conferência de repetição (usuário, tipo, título, link e
   dia) não reconhecia o aviso do GET, e quem tinha aberto a página no PHP
   naquele dia recebia o atraso de novo, com e-mail. Agora, só no passo 0,
   o aviso de hoje com o mesmo tipo, título e mensagem também conta como já
   dado (`enviarAvisoDaRotina(..., mesmoTextoBasta)` em `rotina.ts`); os
   outros passos continuam pela regra do PHP. Regressão: o caso 3 do
   diferencial (§18.16.2), que falhava antes ("usuário 4: 2 avisos em vez
   de 1").
2. **Indicadores com 100 mil OS:** o MTBF lia as corretivas em páginas de
   5 000, e cada página relê e ordena as OS da unidade (não há índice por
   tipo e equipamento): 840 ms e 14 consultas. Páginas de 20 000
   (`MTBF_LINHAS`; o teto segura um pedido em ~3 MB): 536 ms e 11
   consultas. O cálculo saiu para `mtbfDias()` (`rotasGestao.ts`).
   Regressão: `manutencao-gestao-rotas.test.ts` ("MTBF em páginas"): o
   resultado com páginas de 1, 2, 3 e 7 linhas é o mesmo do tamanho padrão
   (intervalos entre páginas, duas OS no mesmo segundo, a troca de horário
   de 2018, a preventiva fora da conta) e a rota devolve o mesmo número;
   `MTBF_LINHAS` não volta abaixo de 20 000. **Não se sustentou (revisão 2,
   carga2-02, §18.18):** cada página relia e ordenava todas as corretivas da
   unidade; com 300 mil corretivas o pedido levava 13 s (o PHP, 0,7 s) e 12
   pedidos, 83 a 86 s. Agora o MTBF é uma consulta só, ordenada e lida em
   fluxo (`linhasEmFluxo`, `mtbfDias`), dentro da vaga de leitura pesada:
   ~1 s com 300 mil corretivas; o `MTBF_LINHAS` saiu.
3. **Roteiro do ambiente (só o arquivo de teste):** o
   `manutencao.roteiro.ts` da parte (a) ainda descrevia a tela de antes das
   revisões dela (web2-02, web2-04, web1-07): o status da lista agora grava
   pelo "Aplicar", e o resultado da peça, do link anônimo e do status
   aparece junto da ação, não no topo; a página pública repete o resultado
   numa região oculta para o leitor de tela. Também: o cabeçalho dos meses
   do gráfico sai em maiúsculas só pelo CSS (o teste lê o texto, não o que
   aparece), e o nome do plano com parênteses virava grupo na expressão
   regular do teste. Os passos do `roteiro-manutencao.md` foram alinhados
   ao que a tela faz (MAN-08, MAN-09, MAN-27).
4. **PDM122 (PHP, sem correção):** a página Calibração do PHP lista todas as
   calibrações da unidade sem paginação e esgota o `memory_limit` de 256 MB
   com 20 000 (erro 500 em 1,8 s). O app responde a mesma lista em 220 ms
   (6,8 MB de resposta).
5. **Observações sem mudança:** o CSV de limpeza do app para em 20 000
   linhas (413, MA96) onde o PHP exporta tudo (62 MB de memória para 50 000
   linhas); a lista de Preventivas do PHP respondeu 25 MB com 3 000 planos
   (o app, 761 KB). Durante uma das execuções apareceram conexões recusadas
   pelo proxy a `cdn.jsdelivr.net`: o app não referencia CDN nenhuma (o
   Chart.js vai no pacote, sob a CSP, e o vigia de console e CSP do roteiro
   passou em todos os casos); a referência a essa CDN existe só no PHP
   (painel e mapa de calor, MA209).

| #      | Defeito (PHP)                                                                                                                                           | Reprodução                                                                                                 | No app                                                 |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| PDM121 | **Perda de dado (fica no PHP até a virada, decisão de 24/12/2026):** colisão do número da OS no cron aborta o passo 1; o plano reivindicado fica sem OS | 1 672 planos vencidos, `php cron.php --module=manutencao`: 470 OS, 1 plano avançado sem OS, 1 201 vencidos | novo sorteio (até 5) e plano + OS numa transação (XM9) |
| PDM122 | Calibração sem paginação esgota a memória                                                                                                               | 20 000 calibrações, `page=calibration`: 500 por `memory_limit`                                             | 220 ms, 6,8 MB                                         |

#### 18.16.8 Estado final de cada requisito (parte b)

| Requisitos  | Estado                                                                                                                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| MA201–MA209 | feitos (servidor §18.13, telas §18.14); painel medido com 100 mil OS (§18.16.6); MAN-01 e MAN-02 no ambiente                                                                                     |
| MA210–MA217 | feitos; "Gerar OS" e as duas regras da próxima data (DM102) no MAN-11 a MAN-15 e no MAN-31                                                                                                       |
| MA218–MA225 | feitos; a rotina inteira no diferencial do banco semeado, com a troca do executor e o aviso do GET do PHP (§18.16.2); o passo 0 corrigido (§18.16.7, item 1); 1 672 planos de uma vez (§18.16.6) |
| MA226–MA234 | feitos; MAN-16; lista, CSV e impressão de 20 000 calibrações medidos                                                                                                                             |
| MA235–MA236 | feitos; MAN-20; 2 111 eventos no mês em 18 ms                                                                                                                                                    |
| MA237–MA242 | feitos; MAN-09, MAN-17 e MAN-18; 20 000 peças e 50 000 movimentações medidas                                                                                                                     |
| MA243–MA245 | feitos; MAN-19                                                                                                                                                                                   |
| MA246–MA252 | feitos; MAN-21; 50 000 execuções medidas                                                                                                                                                         |
| MA253–MA257 | feitos; MAN-21; 20 000 inspeções medidas                                                                                                                                                         |
| MA258–MA262 | feitos; MAN-03 e MAN-24; o MTBF numa passada só (revisão 2, carga2-02; antes em páginas, §18.16.7, item 2)                                                                                       |
| MA263–MA264 | feitos; o teto do CSV (413) medido                                                                                                                                                               |
| MA265–MA268 | feitos; o tradutor com os destinos das duas partes (§18.16.4) e o menu inteiro no MAN-01                                                                                                         |
| MA269–MA270 | feitos; o registro da rotina só com contagens (o MAN-30 e o MAN-31 conferem a saída do comando)                                                                                                  |
| MA271–MA272 | feitos                                                                                                                                                                                           |

Decisões DM101–DM113: as mesmas das §18.4, §18.14 e §18.15, todas
**padrão a confirmar pelo dono**; nenhuma decisão nova nesta etapa (a
correção do passo 0 é da implementação da DM101, não muda a regra). O
estado dos requisitos que a revisão 1 mexeu, e a DM114, estão na §18.17.

#### 18.16.9 O que fica e rodada final

- **PDM121** (acima): por decisão do dono de 24/12/2026
  ([`migracao-total.md`](migracao-total.md#2-princípios), §2, itens 3 e 4), o
  PHP não é corrigido e o defeito fica no PHP até a virada, como os demais
  PDM101–PDM124; o app já corrige (XM9). A consulta dos planos que já
  perderam a OS (`sql/consultas/manutencao-planos-sem-os-producao.sql`, só
  leitura) fica para a etapa 11.
- **Lista de calibrações sem paginação**, como no PHP (MA226). **Corrigido
  na revisão 1 (seg1-02/carga1-01, §18.17):** "como no PHP" não bastava — no
  PHP o `memory_limit` derruba só o pedido (PDM122), no Node a lista sem teto
  (com as observações de até 64 KB por linha) esgota o heap e derruba o
  processo inteiro, com os pedidos de todos os módulos. Agora as listas que o
  PHP mostra inteiras (calibrações, planos, checklists e rotas) param em
  5 000 linhas ou 8 MB de texto, com o aviso do corte, vão sem os textos
  longos (observações, descrição: vêm ao abrir o registro) e passam por uma
  vaga (4 ao mesmo tempo, fila de 32, 503 com `Retry-After` quando lota);
  as exportações de calibração e limpeza param em 32 MB de texto (413).
  Paginar de verdade continua mudança de tela, para o dono (DM114).
- **Indicadores** ainda 2 vezes o tempo do PHP com 100 mil OS (536 ms contra
  243 ms): o PHP lê todas as corretivas de uma vez, sem teto de memória.
  **Revisto na revisão 2 (carga2-02, §18.18):** a medida de 100 mil não
  previa o caso de 300 mil, em que as páginas davam 13 s; o MTBF agora é uma
  consulta em fluxo (~1 s com 300 mil corretivas e 3 mil equipamentos). Um
  índice `(hospital_id, type, equipment_id, created_at)` em
  `man_service_orders` resolveria; índice novo é migração, para a lista da
  etapa 11.
- **Índice de `notifications`** para a conferência de repetição da rotina
  (§18.15, etapa 11; a consulta já por faixa de datas, §18.17).
- **Etapa 11** (sem mudança): o Nginx da virada negando as pastas públicas
  antigas da Manutenção, a rota pública `/index.php` do tradutor e o
  `permissoes.sh` do modo "sem PHP" (§18.15).

**Rodada final** (depois das correções e dos docs, pelo `pesado.sh`, com
`node_modules` e `dist` apagados e os bancos recriados): install, typecheck
e lint certos; `pnpm test` com a API em 118 arquivos e 1 539 testes certos (3
arquivos e 20 testes pulados de propósito: as medições, inclusive as desta
etapa, só com `MEDIR_MANUTENCAO=1`), `shared` 129, `db` 142, `documentos`
82; `pnpm e2e --workers=2` com 219 certos (10,3 min); `verificar:permkeys`
em dia (8 módulos, 248 permissões). O diferencial da rotina (§18.16.2)
também passou à parte, no PHP 8.3 e no 8.4.

### 18.17 Revisão, rodada 1 (parte b)

Correção dos achados confirmados pela primeira revisão da parte (b)
(segurança, fidelidade, telas, carga e implantação), no mesmo branch. Cada
correção tem um teste de regressão que **falha com o código de antes e passa
com o de agora**: o defeito foi reintroduzido (o arquivo de antes de volta,
ou a linha trocada) e o teste rodado, depois desfeito. Os revisores não
relataram defeito novo do PHP; esta rodada achou um (PDM123, abaixo).

| Achado              | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Teste (falha antes → passa depois)                                                                                                                                                                                                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-01             | As escritas das duas partes exigiam só a ação (`<recurso>.<ação>`); o PHP exige antes o `.view` do recurso (`requireModule` no topo de cada página). As 44 escritas passam por `comView()` (`{ todas: [<recurso>.view, <ação>] }`, `comum.ts`), e a guarda `exigirViewNaEscrita` no registro (`rotas.ts`) não deixa subir rota de ação sem o `.view`. Nenhuma rota ficou sem o `.view` de propósito (§18.5) — revisto na correção das correções (vc-fid-01, §18.19): setores e categorias seguem o PHP e gravam só com a ação.                                                                                                                                                                                                                                                                                                                               | `manutencao-gestao-rotas`, "a escrita exige o .view do recurso (seg1-01)": só as ações → 403 em toda escrita das duas partes e nada gravado; o preset com a negação individual de `technicians.view` não lista nem grava técnicos. Com as rotas de antes: 422/200 em vez de 403                                                                     |
| seg1-02 / carga1-01 | `GET /calibracoes` (e `/preventivas`, `/limpeza/checklists`, `/inspecoes/rotas`, as outras listas que o PHP mostra inteiras) não tinham teto: 20 000 calibrações com observações de 64 KB esgotam o heap do Node e derrubam o processo. Agora `cortarLista()` (`listas.ts`: `ROW_NUMBER`, `SUM` e `COUNT` em janela, uma consulta) para no primeiro de dois tetos, 5 000 linhas ou 8 MB de texto, e a resposta traz `total` e `cortada` (a tela mostra o aviso); a lista vai sem as observações e a descrição, que vêm de `GET /calibracoes/:id` e `GET /preventivas/:id` ao abrir; uma vaga por processo (4 ao mesmo tempo, fila de 32, 503 com `Retry-After: 10`); as exportações de calibração e limpeza (CSV e impressão) recusam acima de 32 MB de texto (413) antes de ler as linhas (DM114, XM123, XM124). A justificativa de §18.16.9 foi corrigida. | `manutencao-revisao-b1`: cortes por linhas e por bytes, sem as observações, o detalhe com elas e o 404; planos, checklists e rotas cortando; 36 listas tomando as vagas → 503 em menos de 5 s e 200 quando soltam; as três exportações → 413. `usuario-do-banco`: os dois detalhes com o usuário restrito. Com o código de antes: os 5 casos falham |
| seg1-03             | A rotina carregava de uma vez todos os planos vencidos com a descrição inteira (e, nos passos 0 e 2, todas as linhas da consulta). Agora os passos 0 a 3 andam em páginas de 500 pela chave (`id > último ORDER BY id LIMIT 500`), e o passo 1 lê a descrição do plano dentro da transação que reivindica o plano e cria a OS.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `manutencao-rotina-revisao-b1`, "seg1-03": 600 planos de 60 000 caracteres — nenhuma consulta traz mais de 500 linhas nem 1 MB, e as 600 OS saem com a descrição inteira (antes: 600 linhas numa consulta). Medida com `MEDIR_MANUTENCAO=1` e `--max-old-space-size=256` (abaixo)                                                                   |
| fid1-01             | Tradutor, `page=cleaning`: `from`/`to` presentes e vazios ou fora de AAAA-MM-DD valem "sem limite" no PHP (`cleaning.php:499-504`); o tradutor os tirava do endereço e a tela aplicava o padrão de 30 dias. Agora vão como `de=todas`/`ate=todas`, que a tela lê como campo em branco, sem mandar a data à API.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `manutencao-tradutor` (os casos de `page=cleaning` com `from=`, `to=` e datas inválidas; 9 falhavam) e o e2e `manutencao-revisao-b1` "fid1-01" (a tela com `de=todas&ate=todas`: campos em branco e o pedido sem `de`/`ate`; com a tela de antes, o pedido ia com `de=todas`)                                                                       |
| fid1-02             | Tradutor, `page=heatmap`: o período segue o `(int)` do PHP (`heatmap.php:16`): `090`, `90abc`, `90.5` e `9e1` valem 90; o resto, o padrão.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `manutencao-tradutor` (os casos de `period`)                                                                                                                                                                                                                                                                                                        |
| web1-01             | A inspeção não sabia se a rota tinha mudado enquanto a pessoa preenchia: os resultados iam por posição e caíam nos pontos novos. A tela congela a rota que mostrou e manda os locais vistos (`locais`); se não forem os da rota, o servidor responde 409 "A rota mudou enquanto você preenchia; confira os pontos." sem gravar nada, a tela guarda o preenchimento e oferece "Carregar a rota atual" (os pontos que continuam ficam marcados). Pedido sem `locais` (cliente antigo) grava como antes (XM110).                                                                                                                                                                                                                                                                                                                                                | `manutencao-revisao-b1` (409 com JSON e com multipart, nada gravado; iguais ou sem `locais` → 200) e o e2e "web1-01" (a rota editada no banco no meio: aviso, nada perdido, "Carregar a rota atual", nada no ponto errado). Com a tela de antes, o e2e falha (não há aviso: a inspeção grava)                                                       |
| web1-03             | Os formulários da parte (b) (plano, calibração, a janela "Nova Peça" do estoque, técnico, checklist e execução de limpeza, rota e inspeção; a tela da peça, com "Editar Peça" e "Lançar Movimentação", só na revisão 2, web2-01) não registravam alterações não salvas: outra pessoa entrando no mesmo navegador recarregava a tela e o digitado se perdia. Agora usam `registrarAlteracoes` (`useAlteracoesDoFormulario`, `gestao.tsx`), e a faixa "outra pessoa" (web-15) aparece no lugar da recarga.                                                                                                                                                                                                                                                                                                                                                     | e2e `manutencao-revisao-b1` "web1-03" (técnico em digitação, outra aba sai e entra com outra conta: a faixa com o nome da outra pessoa, o campo intacto). Com a tela de antes, falha                                                                                                                                                                |
| web1-04             | O número da barra amarela do mapa de calor saía branco sobre o amarelo (1,63:1). Texto escuro nas cores claras (`CORES_DE_TEXTO_ESCURO`, `Barra`); é correção de um defeito do PHP (PDM123, XMW26).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | e2e "web1-04 e web1-05": a barra do setor no meio do maior com `bg-warning` e contraste ≥ 4,5:1 (com a barra de antes: 1,63)                                                                                                                                                                                                                        |
| web1-05             | Os botões do período tinham `aria-label` ("Últimos 30 dias") diferente do texto que aparece ("30d"). Sem `aria-label`; o nome começa pelo texto visível e o resto vai escondido para o leitor de tela ("30d (últimos 30 dias)").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | e2e "web1-04 e web1-05" (o nome, sem `aria-label`, o texto visível só "30d"); `manutencao-paineis` ajustado ao nome novo. Com a tela de antes: o link com esse nome não existe                                                                                                                                                                      |
| carga1-02           | A conferência de repetição dos avisos procurava o dia com `DATE(created_at) = CURDATE()`, que nenhum índice atende (o EXPLAIN da tabela de teste mostrava varredura inteira). Agora `created_at >= CURDATE() AND created_at < CURDATE() + INTERVAL 1 DAY`, o mesmo resultado (`consultaDoAvisoDeHoje`, `rotina.ts`). O índice `(user_id, module, type, created_at)` continua para a etapa 11; §18.15, §18.16.6 e o `deploy/vps/README.md` corrigidos com a medida em estado estável (abaixo).                                                                                                                                                                                                                                                                                                                                                                | `manutencao-rotina-revisao-b1`, "carga1-02": com o índice da etapa 11 criado na cópia, 3 000 avisos antigos e 1 de hoje do gestor, a conferência (aviso novo e repetido) lê menos de 50 linhas (`Handler_read*`); com o `DATE()`: 3 002                                                                                                             |
| carga1-03           | O SIGTERM deixava terminar o passo inteiro e o passo 5 (até 5 000 códigos) rodava depois, além do `TimeoutStopSec=4min`. Agora os passos param entre um item e o seguinte, o passo 5 não começa ("parada pedida; os códigos ficam para a próxima rodada."), a auditoria sai com o que foi feito e o registro com o motivo `interrompida` (`tarefas.ts`) (XM125).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `manutencao-rotina-revisao-b1`: a parada pedida no meio (os passos seguintes e o 5 não começam, motivo `interrompida`) e o SIGTERM de verdade no comando no meio do passo 1 (sai com 0, menos de 600 OS, nenhum plano avançado sem OS, a rodada seguinte termina as 600). Com o código de antes, os dois falham                                     |
| carga1-04           | O passo 4 apagava todas as lidas antigas num só `DELETE`. Agora em lotes até o teto da limpeza do núcleo (`tetoPorAlvo`, 500 000 por rodada); acima, a linha "Notificações antigas removidas: N. Restam X para a próxima rodada (teto de T por rodada)." (XM126).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `manutencao-rotina-revisao-b1`, "carga1-04": 20 lidas antigas com teto 7 → 7 apagadas e a linha "Restam"; a rodada seguinte, no teto padrão, apaga o resto sem a linha (antes: 20 de uma vez)                                                                                                                                                       |

**Medições desta rodada.**

- **seg1-03, a rotina com o heap da unit** (`--max-old-space-size=256`,
  4 200 planos vencidos de 65 000 caracteres, comando compilado num
  processo): código novo, 73,5 s, 156 MB de pico de RSS, 4 200 OS; código de
  antes, "FATAL ERROR: Reached heap limit … JavaScript heap out of memory"
  logo depois de "Atrasos: 4200 plano(s) com aviso novo." (22,4 s, 335 MB,
  nenhuma OS). Caso `it.skipIf(!MEDIR)` de `manutencao-rotina-revisao-b1`.
- **carga1-02, a conferência de repetição em estado estável** (6 gestores
  com 15 000 notificações cada nos últimos 90 dias, metade lidas; mediana e
  p95 de 200 conferências; "lidas" = `Handler_read*` + `Handler_icp_attempts`):

  | Consulta         | Sem o índice           | Com `(user_id, module, type, created_at)` |
  | ---------------- | ---------------------- | ----------------------------------------- |
  | `DATE()` (antes) | 14,3 / 17,8 ms, 15 002 | 3,0 / 3,8 ms, 13 003                      |
  | faixa (agora)    | 14,1 / 16,9 ms, 15 002 | 0,16 / 0,56 ms, 3                         |

  Sem o índice a faixa não muda nada (o MariaDB lê as 15 000 do gestor pelo
  `user_id, read_at`); com ele, só a faixa usa o `created_at`. A medida
  antiga ("0,2 ms com um índice", §18.15) só valeria com a consulta por
  faixa. A rotina inteira não foi medida de novo com o índice.

**Decisão nova (padrão a confirmar pelo dono):**

| #     | Decisão (padrão adotado)                                                                                                                                                                                                                                                                                                                                  | Alternativas                                                                                        | Onde trocar                                                                            |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| DM114 | **Teto das listas que o PHP mostra inteiras** (calibrações, planos, checklists e rotas): 5 000 linhas ou 8 MB de texto, o que vier antes, na ordem da tela, com o aviso "Mostrando N de T … (o limite de tamanho da lista); use os filtros ou exclua os que não servem mais para ver os outros."; exportações de calibração e limpeza até 32 MB de texto. | paginar de verdade (mudança de tela); tetos maiores (com mais memória na unit); só o teto de linhas | `LIMITES_GESTAO_MANUTENCAO.listaInteiraLinhas`, `listaInteiraBytes`, `exportacaoBytes` |

**Divergências novas:** XM123 a XM126 (§18.5) e XMW26 (§18.14); a XM110
ganhou o 409 da rota que mudou. **Defeito novo do PHP:** PDM123 (§18.6), o
branco sobre amarelo do mapa de calor — não é de segurança, LGPD nem perda
de dado.

**Estado final dos requisitos afetados:**

| Requisitos  | Estado depois da revisão 1                                                                                                                                                                          |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MA210–MA217 | feitos; a lista de planos com teto e aviso, a descrição no detalhe (DM114); as escritas com o `.view` (seg1-01)                                                                                     |
| MA218–MA225 | feitos; a rotina em páginas (seg1-03), parando entre itens no SIGTERM sem o passo 5 (carga1-03), o passo 4 com teto por rodada (carga1-04), a conferência dos avisos por faixa de datas (carga1-02) |
| MA226–MA234 | feitos; a lista de calibrações com teto e aviso, as observações no detalhe, a vaga e o 503; o CSV e a impressão com o teto de bytes (DM114)                                                         |
| MA237–MA245 | feitos; as escritas de estoque e técnicos com o `.view`; os formulários com a faixa "outra pessoa" (web1-03)                                                                                        |
| MA246–MA252 | feitos; checklists com teto; o CSV da limpeza com o teto de bytes; o tradutor da limpeza com o "sem limite" do PHP (fid1-01)                                                                        |
| MA253–MA257 | feitos; rotas com teto; a inspeção com os locais vistos e o 409 da rota que mudou (web1-01)                                                                                                         |
| MA258–MA262 | feitos; o mapa de calor com o período pelo `(int)` do PHP no tradutor (fid1-02), a barra amarela legível (web1-04) e os nomes dos períodos (web1-05)                                                |
| MA265–MA268 | feitos; o tradutor com os dois ajustes (fid1-01, fid1-02)                                                                                                                                           |

Nenhum achado ficou sem correção. A implantação (`deploy/vps`) mudou só no
`README.md` (as frases do índice e do SIGTERM e a medida acima): nenhum
script, unit ou modelo mudou, então o ensaio local não foi refeito.

**Rodada final** (pelo `pesado.sh`, depois das correções e dos docs):
`pnpm typecheck` e `pnpm lint` (ESLint e Prettier) certos; `pnpm test` com
`shared` 129, `db` 142, `documentos` 82 e a API em 120 arquivos e 1 563
testes certos (3 arquivos e 21 testes pulados de propósito: as medições, só
com `MEDIR_*`); `pnpm e2e --workers=2` com 223 certos (10,9 min);
`verificar:permkeys` em dia (8 módulos, 248 permissões); `php
tests/caracterizacao/verificar.php` com os 7 alvos idênticos ao golden (346
divergências aprovadas em `excecoes.json`). Uma primeira passada do `pnpm
test` no banco da etapa falhou em 9 casos que não eram das correções: 7 do
`medir-documentos`, que recusa de propósito banco sem "teste" no nome, e 2
porque o e2e anterior tinha deixado no mesmo banco um plano vencido ("Plano
atrasado (e2e)") que a rotina pegava; a rodada acima é num banco recriado
com nome de teste, e o teste da rotina desta revisão passou a desativar, na
cópia dele, os planos que não são seus.

### 18.18 Revisão, rodada 2 (parte b)

Correção dos 14 achados confirmados pela segunda revisão da parte (b)
(segurança, fidelidade, telas e carga), no mesmo branch. Como na rodada 1,
cada correção tem um teste de regressão que **falha com o código de antes e
passa com o de agora**: o arquivo de antes foi posto de volta (ou a linha
trocada), o teste rodado e a troca desfeita. Os revisores não relataram
defeito novo do PHP; esta rodada registra um (PDM124, abaixo). Uma mudança
toca o núcleo: o executor de tarefas aceita a situação `falha` devolvida
pela tarefa (carga2-04).

| Achado    | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Teste (falha antes → passa depois)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg2-01   | O plano aceitava descrição até o TEXT (65 535 bytes), mas o passo 1 grava a OS com a descrição mais "\nGerado automaticamente pelo plano de manutenção #N": acima de ~65 473 bytes o `INSERT` falhava e, como o erro saía do laço, nenhum plano de id maior ganhava OS, em toda rodada. Agora: (1) `POST`/`PUT /preventivas` recusam descrição acima de `DESCRICAO_PLANO_BYTES_MAX` (65 535 menos o sufixo do maior id, `BYTES_SUFIXO_DESCRICAO_OS` = 62) com 422; (2) o plano legado já gravado assim vira OS com a descrição cortada em bytes sem partir caractere, o sufixo inteiro (`descricaoDaOs`, `cortarEmBytes`); (3) cada plano é isolado no passo 1: o erro de um desfaz só a transação dele, sai no journal só com o id ("ERRO no plano #N (passo preventivas).") e os seguintes, de todas as unidades, seguem (XM127, PDM124). | `manutencao-revisao-b2` "seg2-01" (POST e PUT no teto e um byte acima, em ASCII e em multibyte); `manutencao-rotina-revisao-b2` (o corte sem caractere partido e com o maior id; o plano legado de 65 500 bytes antes de outro de outra unidade: as duas OS, sem "ERRO"; um gatilho que recusa a OS de um plano: a do seguinte sai, o recusado continua vencido e ganha a OS na rodada seguinte). Com o código de antes, todos falham                                                                                                                                                                                                                                                                                                           |
| seg2-02   | A lista de inspeções trazia, nas 200 execuções recentes, os resultados (até 64 KB) e a observação inteiros: 200 linhas de 64 KB davam 12,8 MB por pedido e 24 pedidos ao mesmo tempo esgotavam o heap. Agora os pontos e os "OK" são contados no banco (`JSON_TABLE`, o mesmo critério do `lerResultadosInspecao`), a observação vem com 41 caracteres (`LEFT`) e sai cortada em 40 com "..." como no PHP (`inspections.php:486`); o texto inteiro e os pontos só no `GET /inspecoes/:id`. A tela deixou o `title` com a observação (o PHP não tem) (XM130).                                                                                                                                                                                                                                                                                | `manutencao-revisao-b2` "seg2-02": 3 execuções de 300 pontos com observação de 60 000 caracteres → a resposta inteira com menos de 60 KB, 300 pontos e 100 OK em cada, a observação igual ao `cortarComoMbStrimwidth`; 5 resultados fora do comum (objeto, texto, vazio, lista vazia, itens sem objeto) contados como o leitor conta; o detalhe com a observação inteira. Com a rota de antes: falha                                                                                                                                                                                                                                                                                                                                            |
| seg2-03   | O checklist aceitava itens até o TEXT, mas cada execução grava a cópia dos itens com as marcações (DM107) no `checked_items`, também TEXT: um checklist perto do teto gravava, a execução estourava. Agora o checklist cuja cópia não caberia é recusado ao gravar (422 "Os itens do checklist são longos demais…", `bytesDaCopiaDoChecklist`); um checklist antigo assim ainda registra a execução, só com as marcações no formato do PHP (`[1,0,…]`), e o detalhe mostra os itens de hoje (DM109) (XM129).                                                                                                                                                                                                                                                                                                                                | `manutencao-revisao-b2` "seg2-03": itens que cabem no TEXT mas cuja cópia não → 422; checklist legado grande (gravado direto no banco) → execução 200 com `checked_items` no formato do PHP. Com o código de antes, os dois falham                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| fid2-01   | O tradutor normalizava o `action` de todas as páginas (minúsculas, só `[a-z_]`), mas só `equipment.php:20` faz isso; as outras páginas da parte (b) comparam o valor cru (`$_GET['action'] === 'plans'`) e qualquer outro mostra a lista. `action=PLANS`, `re-cord`, `Routes`, `EXECUTE`, `EDIT`, `ADD` caíam na tela da ação; agora caem na lista, como no PHP.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `manutencao-tradutor` (8 casos novos de limpeza, inspeções, calibração, estoque, preventivas e OS; com o tradutor de antes, os 8 falham)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| fid2-02   | O calendário punha " - <equipamento>" sempre que havia nome; o PHP usa a verdade do PHP (`$r['equip_name'] ? …`), e um equipamento chamado "0" fica sem o sufixo. Agora `verdadePhp` (`comum.ts`: null, '' e '0' são falsos).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `manutencao-revisao-b2` "fid2-02" e o diferencial `manutencao-gestao-leituras` (calendário com "mt7lei_Plano do zero" sem " - 0", contra o PHP vivo). Com a rota de antes: os dois falham                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| fid2-03   | XM101, XM102 e XM113 citavam como prova testes que não comparavam com o PHP. Diferencial novo `manutencao-gestao-leituras` (PHP vivo e app no mesmo banco, dados relativos ao `NOW()` do banco): Painel (cartões, Resumo, os rótulos dos meses traduzidos do `date('M/y')` em inglês, XM101; os alertas com o `LIMIT 5` e as repetições do PHP contra os 6 do app, XM113), Indicadores (MTBF, total, atrasadas; o MTTR do PHP, 14h, igual ao SQL `started_at → completed_at`, e o do app, 33,7h, igual ao do Painel, XM102; a disponibilidade de cada um), Mapa de calor nos três períodos, ANVISA (contagens e linhas) e Calendário do mês seguinte. As células "Teste que prova" de XM101, XM102 e XM113 e o estado final da §18.14 citam o diferencial.                                                                                  | `manutencao-gestao-leituras` (7 casos certos; com a `rotasGestao.ts` de antes, 2 falham: os totais da ANVISA e o "0" do calendário)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| fid2-04   | MA202 dizia que o cartão "Equipamentos" contava os ativos e MA236 descrevia o cartão vazio de outro jeito: os textos agora dizem o que o PHP e o app fazem ("Equipamentos" = todos da unidade, os ativos no Resumo; lista vazia → o cartão da lista não aparece).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | só texto; conferido pelo diferencial `manutencao-gestao-leituras` (Equipamentos "10" com um inativo; o Resumo com os ativos)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| web2-01   | A tela da peça ("Editar Peça" e "Lançar Movimentação") ficou de fora do web1-03: outra pessoa entrando no mesmo navegador recarregava a tela e o digitado se perdia. Agora os dois formulários usam `useAlteracoesDoFormulario` e a faixa "outra pessoa" aparece no lugar da recarga; depois de salvar, o registro é limpo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | e2e `manutencao-revisao-b2` "web2-01" (edição e movimentação: digita, outra aba sai e entra com o técnico, a faixa com o nome dele, o menu ainda com o gestor, os campos intactos). Com a tela de antes, os dois falham (a faixa não aparece)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| web2-02   | O `portal.css` do app não tinha o mapeamento que o PHP tem em `assets/core/app.css:625-628`: `.text-success/.text-warning/.text-danger/.text-info` com a cor de texto da marca (`--portal-<estado>-text`, a cor do estado escurecida até 4,5:1), e saíam com a cor pura do Bootstrap. Agora o app tem as quatro regras, como o PHP (não é divergência: volta ao que o PHP faz).                                                                                                                                                                                                                                                                                                                                                                                                                                                             | e2e `manutencao-revisao-b2` "web2-02": Painel, Calibração, Indicadores, ANVISA, Preventivas, Estoque e Executar inspeção com dados que acendem cada cor; todo texto `.text-*` visível com contraste ≥ 4,5:1 (≥ 3:1 se grande) contra o fundo real. Com o CSS de antes, 18 textos abaixo (medidas abaixo)                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| carga2-01 | O teto das exportações (32 MB, DM114) contava os bytes crus das colunas no banco, mas a impressão escapa o HTML (`nl2br`: cada quebra vira 7 bytes; aspas e apóstrofos, 6) e o CSV dobra as aspas: 490 observações de 65 000 quebras somavam 32 MB no banco e 223 MB na impressão; e os pedaços da resposta eram de 500 linhas, qualquer que fosse o tamanho delas. Agora o teto soma os bytes **na saída** de todas as colunas de texto (`bytesNaSaida`, no banco, antes de ler as linhas; trocado na correção das correções pela soma crua mais a conta no JS, vc-carga-01, §18.19) e os pedaços param em 500 linhas ou 256 KB de texto (`TEXTO_POR_PEDACO`) (XM131).                                                                                                                                                                     | `manutencao-revisao-b2` "carga2-01": impressão com 2 observações de 10 000 quebras (20 KB no banco, 140 KB escapadas) e teto de 100 KB → 413; CSV de calibração com 6 000 aspas e impressão da limpeza com 7 000 apóstrofos → 413; os pedaços da resposta param em `TEXTO_POR_PEDACO` mais uma linha. Com o código de antes, os três falham                                                                                                                                                                                                                                                                                                                                                                                                     |
| carga2-02 | O MTBF dos Indicadores lia as corretivas em páginas de 20 000 pela chave (§18.16.7, item 2), mas cada página filtrava e reordenava todas as corretivas da unidade (nenhum índice serve): 300 mil corretivas levavam 13 s (o PHP, 0,7 s) e 12 pedidos ao mesmo tempo, 83-86 s. Agora uma consulta só, ordenada e lida em fluxo pelo pool do mysql2 (`linhasEmFluxo`, `mtbfDias`), o deslocamento de São Paulo calculado uma vez por hora de parede, e o pedido numa vaga de leitura pesada (2 ao mesmo tempo, fila de 32, 503 com `Retry-After`); o `MTBF_LINHAS` saiu (XM132).                                                                                                                                                                                                                                                              | `manutencao-gestao-rotas` "MTBF numa passada só": uma consulta sem `LIMIT`, o valor igual ao do laço do PHP sobre as mesmas linhas (com o horário de verão de 2018) e ao da rota; 45 000 corretivas de outra unidade, uma consulta e o mesmo valor. Com o código de antes, falham (as páginas de 20 000 davam 3 consultas)                                                                                                                                                                                                                                                                                                                                                                                                                      |
| carga2-03 | O relatório ANVISA lia as três listas inteiras (calibrações vencidas, manutenções atrasadas, equipamentos sem plano): no PHP o `memory_limit` derrubava só o pedido; aqui 3 pedidos de 151 MB derrubavam o processo. Agora cada lista vai até os tetos das listas inteiras (DM114: 5 000 linhas ou 8 MB, `consultaCortada`, uma consulta com janela), a resposta traz os totais sem o corte (`totais`), que os cartões e os títulos mostram, a tela avisa "Mostrando N de T …" em cada lista cortada, e o pedido entra na vaga de leitura pesada (XM133).                                                                                                                                                                                                                                                                                   | `manutencao-revisao-b2` "carga2-03": os totais iguais às listas; teto de 1 linha → 1 em cada lista e o total inteiro; teto de 10 bytes → nada e o total inteiro. `manutencao-gestao-leituras` (as contagens contra o PHP). Com o código de antes: falha (sem `totais`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| carga2-04 | A rotina engolia o erro de um passo (e o de um gestor num aviso), escrevia "ERRO no passo X." e terminava com `ok`: o registro, o código de saída e o `OnFailure=` da unit não viam nada. Agora o passo com erro (inclusive o engolido) vai em `comErro` nas contagens, a tarefa devolve `{ situacao: 'falha', motivo: 'erro' }` depois de rodar os outros passos e a auditoria, o registro guarda as contagens com `comErro` e o comando sai com 1. No núcleo: `ResultadoTarefa.situacao` ganhou `falha` e o executor sai com 1 para ela, como para o erro que escapa (XM128).                                                                                                                                                                                                                                                             | `manutencao-rotina-revisao-b2` "carga2-04": com a tabela de peças fora, o comando sai com 1, a linha "ERRO no passo estoque.", os passos 4 e 5 e a auditoria rodam, o registro `falha`/`erro` com `comErro: ['estoque']` válido no contrato; de volta a tabela, a rodada seguinte é `ok`, sem `comErro`. `nucleo-tarefas` (a falha devolvida → 1 e o registro com as contagens); o diferencial `manutencao-rotina-gestao` (par B, a OS que falha por gatilho) passou a esperar a saída 1, `comErro=preventivas` e a linha "ERRO no plano #N (passo preventivas)." — as OS dos dois lados continuam iguais, porque o plano que falha é o último pela chave. Com o código de antes: saída 0 e registro `ok` (o diferencial ajustado também falha) |

**Medições desta rodada.**

- **carga2-02, o MTBF com 300 000 corretivas** (3 000 equipamentos, uma
  unidade, código novo num processo, 5 pedidos seguidos): 984, 1 006,
  1 026, 969 e 965 ms, MTBF 2,1 dias, 171 MB de RSS (o revisor mediu 13 s no
  código de antes e 0,7 s no PHP). Os dados foram criados e apagados na
  cópia de teste.
- **web2-02, o contraste com o CSS de antes** (o e2e no build de antes):
  Painel, Calibração, Indicadores e ANVISA com o número amarelo dos cartões
  em 1,63:1 (o PHP, 5,52:1); ANVISA também 1,96:1 (`text-info`), 4,18:1
  (datas `text-danger`) e 1,51:1 (datas `text-warning`); Preventivas, 3,70:1
  no "(Atrasada)"; Estoque, 4,18:1; Executar inspeção, 4,30:1 em "OK" e
  "Falha". Com o CSS novo, nenhum abaixo.

**Divergências novas:** XM127 a XM133 (§18.5). **Defeito novo do PHP:**
PDM124 (§18.6), a OS do plano de descrição longa que nunca é gerada (o
plano avança sem OS e o resto do passo para naquela rodada). Não é de
segurança nem de LGPD; é perda de uma OS preventiva por plano assim, com a
linha "ERRO em preventivas" no log do cron — não é urgente, e o app não o
repete (XM127). Nenhuma decisão nova.

**Estado final dos requisitos afetados:**

| Requisitos  | Estado depois da revisão 2                                                                                                                                                                           |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MA201–MA209 | feitos; o Painel no diferencial contra o PHP (cartões, Resumo, meses, alertas; fid2-03); o texto do cartão "Equipamentos" corrigido (fid2-04); os números de estado com o contraste do PHP (web2-02) |
| MA210–MA217 | feitos; a descrição do plano com o teto que cabe na OS (seg2-01, XM127)                                                                                                                              |
| MA218–MA225 | feitos; o passo 1 isolado por plano e com o corte do plano legado (seg2-01); o passo com erro em `comErro`, a rodada `falha` e a saída 1 (carga2-04, XM128)                                          |
| MA226–MA234 | feitos; o CSV e a impressão com o teto contado na saída e os pedaços por tamanho (carga2-01, XM131)                                                                                                  |
| MA235–MA236 | feitos; o calendário com a verdade do PHP no nome do equipamento (fid2-02) e no diferencial; o texto de MA236 corrigido (fid2-04)                                                                    |
| MA237–MA245 | feitos; a tela da peça com a faixa "outra pessoa" (web2-01)                                                                                                                                          |
| MA246–MA252 | feitos; o checklist cuja cópia não caberia recusado, a execução do legado no formato do PHP (seg2-03, XM129); o CSV e a impressão da limpeza com o teto contado na saída (carga2-01)                 |
| MA253–MA257 | feitos; a lista de inspeções sem os textos longos, com as contagens do banco (seg2-02, XM130)                                                                                                        |
| MA258–MA262 | feitos; o MTBF numa consulta em fluxo, numa vaga (carga2-02, XM132); Indicadores e Mapa de calor no diferencial (fid2-03); o relatório ANVISA com teto, totais e vaga (carga2-03, XM133)             |
| MA265–MA268 | feitos; o tradutor com o `action` cru fora de equipamentos (fid2-01)                                                                                                                                 |
| MA269–MA270 | feitos; o registro da rotina com `comErro` (nomes fixos) e o journal do plano que falha só com o id                                                                                                  |

Nenhum achado ficou sem correção. A implantação (`deploy/vps`) não mudou: a
unit da rotina já tem `OnFailure=` e o `smoke-test.sh --tarefas` já reprova o
registro com `falha`, então a saída 1 nova chega ao aviso sem mudar script,
unit ou modelo, e o ensaio local não foi refeito. O `deploy/vps/README.md`
lista as contagens do registro da rotina sem a chave nova `comErro` (nomes
fixos de passo, nunca valores); fica para a próxima mudança da implantação,
que refaz o ensaio.

**Rodada final** (pelo `pesado.sh`, depois das correções e dos docs):
`pnpm typecheck` e `pnpm lint` (ESLint e Prettier) certos; `pnpm test` num
banco recriado com nome de teste, com `shared` 129, `db` 142, `documentos`
82 e a API em 123 arquivos e 1 593 testes certos (3 arquivos e 21 testes
pulados de propósito: as medições, só com `MEDIR_*`); `pnpm e2e
--workers=2` com 226 certos (11,5 min); `verificar:permkeys` em dia (8
módulos, 248 permissões); `php tests/caracterizacao/verificar.php` com os 7
alvos idênticos ao golden (346 divergências aprovadas em `excecoes.json`). A
primeira passada do `pnpm test` falhou num caso só, o par B do diferencial
`manutencao-rotina-gestao`, que ainda esperava o comportamento de antes
(saída 0 e "ERRO no passo preventivas."); o teste foi ajustado ao seg2-01 e
ao carga2-04 (acima) e a rodada repetida inteira.

### 18.19 Revisão: correção das correções (parte b)

Uma verificação independente das rodadas 1 e 2 achou correções que estavam
certas no código mas sem teste que pegasse a volta do defeito (seg1-02,
seg2-02, web1-03, carga2-02), uma que resolvia pela metade (fid1-01), uma
que ia além do PHP sem estar declarada (vc-fid-01) e uma que trocava um
custo por outro (vc-carga-01). O que mudou, por achado; cada teste foi
provado ao contrário: o defeito reintroduzido de propósito (a linha trocada
ou o arquivo de antes posto de volta), o teste reprova; o código restaurado,
passa. Uma mudança toca o núcleo: o tradutor de endereços antigos ganhou
`ConsultaAntiga.tem(nome)` (o `isset` do PHP), usado pelo fid1-01.

Os testes de servidor medem o que o pedido pede e recebe do banco com um
espião novo, `test/apoio/espiaoDoBanco.ts` (`espiarBanco`): ele embrulha o
`query`/`execute` das conexões do mysql2 e devolve o texto das consultas e
os bytes que chegaram pelos sockets durante o pedido. Assim a prova não
depende da resposta, que o contrato Zod e os cortes do JS deixavam igual com
ou sem o defeito.

| Achado      | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Teste (falha antes → passa depois)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-02     | Nada na rota (a lista de calibrações já não lia as observações); o teste da rodada 1 não percebia a volta da coluna: o contrato da resposta jogava fora o campo a mais e o teto de bytes da lista só contava órgão e responsável.                                                                                                                                                                                                                                                                                                                                                                                                                                  | `manutencao-revisao-b3` "seg1-02": 5 calibrações com observações de 60 KB; a lista lê do banco menos de 30 000 bytes e nenhuma consulta cita `observations`; o detalhe lê a dele (mais de 60 KB, o controle). Com a coluna de volta na consulta da lista: 306 361 bytes lidos, reprova                                                                                                                                                                                                                                                                                                                      |
| seg2-02     | Nada na rota (a lista de inspeções já trazia `LEFT(ie.observation, 41)`); o corte em 40 com "..." também é feito no JS, então com a coluna inteira a resposta saía igual e o teste da rodada 2 passava.                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `manutencao-revisao-b3` "seg2-02": 3 inspeções com observação de 60 KB acrescentam menos de 10 000 bytes lidos à lista; a consulta tem `LEFT(ie.observation, 41)` e nenhum outro `observation`; a observação sai como o `mb_strimwidth(…, 40, '...')`; o detalhe lê a inteira. Com `ie.observation` inteiro: 180 225 bytes a mais, reprova                                                                                                                                                                                                                                                                  |
| web1-03     | Nada nas telas; o e2e só cobria "Novo Técnico" (e a falta de cobertura já tinha deixado a tela da peça de fora, web2-01). O e2e agora percorre todos os formulários que usam `useAlteracoesDoFormulario`.                                                                                                                                                                                                                                                                                                                                                                                                                                                          | e2e `manutencao-revisao-b3.spec.ts`, 11 casos: Novo Plano, executar calibração, Nova Peça, Editar Peça, Lançar Movimentação, Novo Técnico, Novo checklist, registrar execução de limpeza pelo texto e **só pela assinatura** (o traço no `#sigPad`, que não dispara `change`; o traço continua no quadro depois), Nova rota e executar inspeção — a faixa "outra pessoa", o digitado intacto e o topo do gestor. Com os `onChange`/`onPointerDown={alteracoes.mexeu}` tirados das sete telas (build próprio): os 11 reprovam; tirado só o `onPointerDown` do `Limpeza.tsx`: só o caso da assinatura reprova |
| carga2-02   | A vaga de leitura pesada de `/indicadores` e `/anvisa` não tinha teste. `listas.ts` separa a vaga da resposta: `comVagaDeLeituraPesada` (lança `LeituraPesadaLotada`) e `leituraPesadaComVaga` (o 503 com `Retry-After: 10`), sem mudar o comportamento.                                                                                                                                                                                                                                                                                                                                                                                                           | `manutencao-revisao-b3` "carga2-02/carga2-03": com as 2 vagas e a fila de 32 tomadas, `GET /indicadores` e `GET /anvisa` respondem 503, `Retry-After: 10` e "leituras lotadas" em menos de 5 s; soltas as vagas, 200. Sem a vaga nos Indicadores: 200 em vez de 503, reprova; sem a vaga só no ANVISA: reprova no ANVISA                                                                                                                                                                                                                                                                                    |
| fid1-01     | O tradutor da limpeza tratava `from[]=…`/`to[x]=…` (lista) como ausente e a tela aplicava o padrão de 30 dias; no PHP (`cleaning.php:499-504`) o `is_string` falha e vale "sem limite". Agora, presente como lista, vai `de=todas`/`ate=todas`, como o vazio e o inválido. **Núcleo:** `ConsultaAntiga.tem(nome)` (veio como texto ou lista), implementado em `lerConsultaPhp`.                                                                                                                                                                                                                                                                                    | `manutencao-tradutor`: `from[]=2026-11-01` → `?de=todas`; `to[x]=2026-11-30` → `?ate=todas`; `from[]=…&to=2026-11-30` → `?de=todas&ate=2026-11-30`; `from[=…` (chave quebrada, o PHP não a vê) → a lista sem filtro. `nucleo-tradutor`: em cada consulta do diferencial do `parse_str`, `tem(k)` igual ao `array_key_exists` do PHP. Com o `dataDaLimpeza` de antes: 3 reprovam; com `tem` só para texto: 4 reprovam                                                                                                                                                                                        |
| vc-fid-01   | A rodada 1 (seg1-01) passou a exigir o `.view` também nas escritas de setores e categorias, mas no PHP a rota legada `?m=manutencao&page=admin` só chama `requireLogin()` e o `manAdminHandlePost` faz só o `core_require` da ação (`lib/admin_actions.php`). Decisão: **seguir o PHP**. As seis escritas (`sectors.*`, `categories.*`) exigem só a ação (`ESCRITAS_SO_COM_A_ACAO` em `comum.ts`; a guarda `exigirViewNaEscrita` as deixa de fora); as listas continuam com o `.view`; o texto da §18.5 e da linha seg1-01 da §18.17 corrigido. Não é divergência (volta ao PHP), então não ganhou XM.                                                             | `manutencao-gestao-rotas` "seg1-01": com só as ações, setores e categorias criam, editam e excluem (200), as listas dão 403 e as outras escritas das duas partes continuam 403; a guarda recusa `stock.delete` sem o `.view` e aceita `sectors.create`. Diferencial `manutencao-fluxos` "vc-fid-01": a mesma conta (só `sectors.create` e `categories.create`) grava no PHP (302) e no app (200), as linhas iguais nos dois; o painel do PHP não a mostra e a lista do app dá 403. Com o código de antes: 403 em vez de 200, reprovam os dois                                                               |
| vc-carga-01 | O teto das exportações (carga2-01) contava os bytes escapados no banco com um `REPLACE` por caractere especial e por coluna, em todas as linhas: 200 observações de 65 000 aspas levavam ~6 s de banco, segurando a vaga da exportação, antes de dar 413. Agora: (1) a consulta da contagem soma os bytes **crus** (`SUM(LENGTH(…))`, `bytesCrus`) mais o fixo por linha; acima do teto, 413 sem ler as linhas; (2) se cabe cru, lê as linhas (que cabem no teto) e conta o escape no JS (`bytesDoTextoNaSaida`, os mesmos pesos de antes), parando no primeiro byte acima do teto e cedendo a vez a cada bloco (`passaDoTetoNaSaida`). Nenhum `REPLACE` no banco. | `manutencao-revisao-b3` "vc-carga-01" (4 casos): a conta do JS igual à fórmula SQL de antes em textos com todos os especiais, multibyte e emoji; acima pela soma crua → 413 nas quatro exportações (CSV e impressão de calibrações e de limpeza), sem `REPLACE` e com menos de 20 000 bytes lidos; na faixa de dúvida, teto = total escapado − 1 → 413 e teto = total → 200 nas quatro, sem `REPLACE`; 200 × 65 000 aspas na impressão → 413 em menos de 2,5 s. Com o código de antes: 3 reprovam (o `REPLACE` na consulta; 6 138 ms)                                                                       |

**Medições desta rodada** (cópia de teste, MariaDB local, 200 linhas de
65 000 aspas): `SUM(LENGTH(…))` em 0,015 s; a soma dos `REPLACE` em 5,9 s
(5,2 s com a coluna em binário; 0,03 a 0,05 s quando o caractere não
aparece) — o custo cresce com o número de ocorrências, não com o tamanho. O
pedido de impressão desse caso: 6 138 ms até o 413 com o código de antes,
260 ms com o de agora. Os dados foram criados e apagados na cópia de teste.

**Defeitos do PHP:** nenhum novo. O vc-fid-01 não é registrado como
defeito: no PHP a ação sem o `.view` só existe por concessão individual (os
presets que dão a ação dão o `.view`), e quem a tem grava pela rota legada;
o app agora faz o mesmo. **Divergências:** nenhuma nova; o XM131 diz agora
como o teto é contado. **Decisão nova:** vc-fid-01 segue o PHP (setores e
categorias gravam só com a ação).

A implantação (`deploy/vps`) não mudou e o ensaio local não foi refeito.

**Rodada final** (pelo `pesado.sh`, depois das correções e dos docs):
`pnpm typecheck` e `pnpm lint` (ESLint e Prettier) certos; `pnpm test` num
banco recriado com nome de teste, com `shared` 129, `db` 142, `documentos`
82 e a API em 124 arquivos e 1 605 testes certos (3 arquivos e 21 testes
pulados de propósito: as medições, só com `MEDIR_*`); `pnpm e2e
--workers=2` num banco recriado, com 237 certos (11,8 min; os 11 novos do
web1-03 entre eles); `verificar:permkeys` em dia (8 módulos, 248
permissões); `php tests/caracterizacao/verificar.php` com os 7 alvos
idênticos ao golden (346 divergências aprovadas em `excecoes.json`).

### 18.20 Conferência final (fechamento, parte b)

Crítica de completude: as 11 páginas da parte (b) e os passos 0 a 4 do
`cron/run.php` × MA201..MA272 × código × testes × documentação. Nenhuma
divergência sem registro nem requisito sem código; faltavam testes em três
pontos e a documentação estava atrás das revisões em quatro arquivos. O que
foi feito:

1. **Recusas dos formulários sem comparação com o PHP.** Das mensagens de
   `MENSAGENS_GESTAO_MANUTENCAO`, 27 não apareciam em teste nenhum, e entre
   elas estavam os avisos de validação de todos os formulários da parte (b)
   (MA211–MA213, MA229, MA238–MA240, MA244, MA247, MA250, MA254, MA256): os
   diferenciais de fluxo só percorriam os caminhos que gravam. A edição de
   peça (MA239, "Peça atualizada!") e a de rota (MA254, "Rota atualizada.")
   não tinham diferencial. Novo `manutencao-gestao-validacoes.test.ts` (10
   casos, PHP vivo no mesmo banco): em cada recusa o PHP mostra o aviso
   vermelho com o texto exato e o app responde 422 com o mesmo texto, sem
   auditoria nos dois e com as 10 tabelas `man_*` tocadas idênticas antes e
   depois (MD5 de cada uma). Cobre: plano novo e editado (obrigatórios, 30/02,
   ano 0027, 2101, data em formato brasileiro), "Gerar OS" sem data e além de
   31/12/2100 (D9); calibração (obrigatórios, a ordem das duas mensagens,
   1899-12-31 e data inexistente); peça sem nome, movimentação fora do ENUM;
   técnico sem nome (novo e editado); checklist sem título, com itens em
   branco e editado sem itens; limpeza sem responsável; rota sem título,
   inspeção sem rota ou sem executor, rota inexistente. E as duas edições:
   mesmas linhas nos dois lados (a peça com o status inativo; a rota com os
   bytes do JSON dos locais), a mesma auditoria (`update|parts|`,
   `update|inspection_routes|`) e o mesmo aviso. O app já igualava o PHP:
   nenhum código mudou. Prova ao contrário, com três mutantes em
   `rotasGestao.ts` (status da peça forçado para ativo; as mensagens da
   calibração em ordem trocada; sem a recusa do plano sem data): cada um
   reprova um caso; restaurado, 10 de 10.
2. **Tetos das colunas que o PHP não confere** (MA229, MA238–MA240): o custo
   até 9 999 999 999,99 e as quantidades até 2 147 483 647 não tinham teste.
   Novo caso em `manutencao-gestao-rotas`: calibração com custo acima do teto
   nos dois sinais e em `1e300` → 422 "O custo passou do valor máximo…" no
   campo `custo`, nada gravado, e o próprio teto (`9999999999,99`) grava;
   peça nova com custo, mínimo ou quantidade acima → 422, nada gravado; na
   peça existente, a edição e as movimentações (entrada que passaria do teto
   somada ao saldo, entrada e ajuste acima sozinhos) → 422 no campo
   `quantidade`, saldo e movimentações intactos; a entrada que chega
   exatamente ao teto passa. Sem a conferência do custo da calibração, sem a
   da soma da entrada ou sem a do mínimo, o banco recusa e o pedido dá 500:
   cada mutante reprova o caso.
3. **Avisos de lista cortada sem teste na tela.** O servidor já era testado
   (o `cortada` e o `total` nas integrações das revisões), mas nenhum e2e via
   o aviso. Novo `manutencao-listas-cortadas.spec.ts` (7 casos): a resposta
   verdadeira da API passa pelo navegador com `cortada: true` e um total
   maior; Planos, Calibração, Checklists e Rotas mostram "Mostrando N de T …
   (o limite de tamanho da lista)…" com os números da resposta (e nada sem o
   corte); as execuções de Limpeza e as Inspeções mostram "Mostrando as 200
   mais recentes…"; as três listas do ANVISA avisam cada uma com os seus
   números. Prova com build próprio: com o aviso sempre visível, os quatro
   casos das listas reprovam; com o aviso das Inspeções desligado, o caso
   dele reprova.
4. **Documentação atrás das revisões:** o README do webapp (84 casos no e2e
   da Manutenção; a medição da parte (b) e o comando com
   `manutencao-medicoes-b.test.ts`); `arquitetura.md` §7 (o que as revisões
   mudaram no módulo: `comView()`, `exigirViewNaEscrita`, as vagas em
   `listas.ts`, o 503 com `Retry-After` da DM114 e a situação `falha` da
   tarefa); `migracao-total.md` (a linha do aviso "Manutenção Atrasada" na
   §4.2 e o padrão da 7b no item 23 da §10); `deploy/vps/README.md` (o
   `comErro` do registro da rotina, com os nomes fixos dos passos e a saída
   1, pendente desde o carga2-04).

Ficam sem teste do texto, de propósito: os 404 de técnico, execução,
inspeção e arquivo (o XM106 tem diferencial nos planos e nas calibrações, e a
matriz de permissões usa ids inexistentes em todas as rotas, conferindo o
status), as falhas do banco ao gravar rota e inspeção (o mesmo caminho do
`calibracaoErro`, testado com gatilho) e o teto do título e dos nomes (o do
plano tem teste; os outros usam a mesma função `primeiroTeto`).

Os itens de fechamento do plano (`migracao-total.md` §5) já estavam feitos
nas etapas anteriores: o tradutor dos endereços da parte (b) (§18.16.4, com
teste), o roteiro dos testadores (MAN-01 a MAN-03, MAN-11 a MAN-21 e
MAN-31, §18.16.3), a lista de colunas (§18.16.5, conferida contra os
privilégios de produção em `usuario-do-banco`) e a rotina com diferencial
contra o cron do PHP (§18.16.2, passos 0 a 5 num banco semeado, com o
executor trocado).

#### Rodada final em cópia limpa

Clone do worktree no commit das correções acima (`69fa37e`), sem
`node_modules` nem `dist`, com o `config/config.php` copiado e os bancos
recriados (143 tabelas):

| Verificação                                             | Resultado                                                                                                   |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile --offline`              | ok                                                                                                          |
| `pnpm typecheck` e `pnpm lint` (ESLint e Prettier)      | sem erro nem aviso                                                                                          |
| `pnpm verificar:permkeys`                               | em dia (8 módulos, 248 permissões)                                                                          |
| `pnpm test`                                             | `shared` 129, `db` 142, `documentos` 82 e `api` 1 616 em 125 arquivos, nenhuma falha (as medições, puladas) |
| `pnpm e2e --workers=2` (build de produção)              | 244 de 244 (10,4 min)                                                                                       |
| Diferenciais da Manutenção no PHP 8.4                   | 14 arquivos, 182 casos, nenhuma falha                                                                       |
| `php tests/caracterizacao/verificar.php` (PHP 8.3)      | os 7 alvos idênticos ao golden (346 divergências aprovadas)                                                 |
| `php tests/ambiente/testar.php`                         | 199 conferências, nenhuma falha                                                                             |
| `bash -n` e `shellcheck -x` nos scripts de `deploy/vps` | 12 scripts sem erro nem aviso                                                                               |

**Ensaio do VPS** (por `ensaio.sh`, com roteiro próprio que termina com
`parar` e `limpar`). A primeira tentativa, com o `ensaio-local.sh` chamado
direto do worktree, parou no passo `webapp` antes de mexer em qualquer coisa:
o usuário `deploy` não atravessa a pasta de trabalho (0700), e o
`conferir_leitura` diz exatamente isso. A segunda rodou de uma cópia do
worktree em `/srv`, como na junção da 7a, com banco próprio: `subir
--recriar-banco`, `validar` (`nginx -t`, `php-fpm -t`, `systemd-analyze`,
`visudo`, o `50-unificar.cnf` do MariaDB, o Redis com senha e `noeviction`, o
perfil AppArmor do Chromium, `shellcheck`) e `webapp` sem erro; o
`smoke-test.sh --app --raiz` com **262 de 262** conferências; `tarefas` com o
4c (a rotina inteira pelo executor `node` e o usuário de banco de produção: 1
OS, 4 avisos e 4 e-mails, a lida antiga apagada, `cron_run` na auditoria,
nada de nome ou e-mail no journal, a segunda rodada sem dobrar, duas ao mesmo
tempo com uma OS só), o ACCOUNT LOCK do usuário do PHP e o
`smoke-test.sh --tarefas` com **89 de 89**. O e2e da parte (b) contra o Nginx
do ensaio: 20 passaram, 18 foram pulados de propósito (as revisões b1 a b3
gravam direto no banco do e2e e se desligam com `E2E_URL`) e 1 falhou —
MA210–MA216: na janela "Editar" do plano, o "Salvar" ficou desligado os 30 s
do caso, à espera da descrição do plano (`GET /preventivas/:id`, que a
revisão 1 tirou da lista, seg1-02), sem aviso de erro na janela. O mesmo
caso, com a API usando o usuário de banco com os GRANT de produção
(`E2E_API_DB_USER`) e as specs na mesma ordem, passa (14 de 14).

Uma segunda passada, só com o app e o e2e (o mesmo roteiro, guardando o
rastro do Playwright de cada falha), passou os 39 casos da parte (b) (21
passaram e 18 foram pulados de propósito), sem falha. Na mesma passada, as
preventivas rodadas três vezes seguidas reprovaram da segunda volta em diante
só porque esses casos não se repetem no mesmo banco (o plano "para excluir"
já foi excluído, o "para gerar OS" já teve a data avançada), não por defeito.
A falha da primeira passada fica registrada como **intermitente, sem causa
achada**: o pedido do detalhe não chegou a dar erro (a janela mostraria o
aviso), ficou sem resposta, e a tela não tem limite de tempo para ele; se
acontecer com alguém, o "Salvar" fica desligado até fechar e abrir a janela
de novo, e nada é gravado errado. Pendência para a próxima etapa: um limite
de tempo com aviso nos pedidos de detalhe (plano e calibração) e o rastro do
Playwright guardado também pelo `ensaio-local.sh webapp-testar`.

### 18.21 Velocidade do porte (parte b)

Números da parte (b) inteira, contados no fechamento (24/12/2026), com o
critério de §17: linhas totais e "de código" (sem linhas em branco nem só de
comentário). O TypeScript é o diff contra `d636095` (o commit de onde a 7b
saiu): arquivos novos contados inteiros e, nos alterados, só as linhas
acrescentadas.

#### 18.21.1 O que foi portado (PHP atual)

| Parte                                                                   | Arquivos |    Linhas | De código |
| ----------------------------------------------------------------------- | -------: | --------: | --------: |
| Painel (`dashboard.php`)                                                |        1 |       395 |       338 |
| Preventivas (`maintenance.php`)                                         |        1 |       390 |       341 |
| Calibração (`calibration.php`)                                          |        1 |       606 |       545 |
| Calendário (`calendar.php`)                                             |        1 |       201 |       168 |
| Estoque (`stock.php`)                                                   |        1 |       485 |       431 |
| Técnicos (`technicians.php`)                                            |        1 |       242 |       221 |
| Limpeza (`cleaning.php`)                                                |        1 |       637 |       548 |
| Inspeções (`inspections.php`)                                           |        1 |       502 |       440 |
| Indicadores (`indicators.php`)                                          |        1 |       253 |       223 |
| Mapa de calor (`heatmap.php`)                                           |        1 |       279 |       225 |
| Relatório ANVISA (`anvisa_report.php`)                                  |        1 |       263 |       234 |
| Rotina: `cron/run.php` menos os trechos da parte (a) (68–106 e 289–314) |        1 |       279 |       182 |
| **Total portado**                                                       |   **12** | **4 532** | **3 896** |

Fora da conta, porque entraram na parte (a) (§17.1): `config.php`,
`export.php` (com as exportações de calibração e limpeza), o JS e o CSS do
módulo e o SQL das tabelas.

#### 18.21.2 O que foi escrito (TypeScript)

| Código                                                                                                                                                                                                                    |    Arquivos |             Linhas |        De código |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------: | -----------------: | ---------------: |
| Contratos Zod e funções compartilhadas (`packages/shared/src/manutencao`: calendário, calibração, estoque, gestão, inspeções, largura, limpeza, mensagens, painéis, preventivas, rotina, técnicos; o catálogo e o índice) |      12 + 2 |        1 444 + 141 |       1 071 + 93 |
| Schema Drizzle (as tabelas novas em `manutencao.ts`)                                                                                                                                                                      |       0 + 1 |              + 107 |             + 91 |
| API: módulo (`rotasGestao`, `rotina`, `listas`, `proximaData`, `arquivosGestao`; 11 alterados)                                                                                                                            |      5 + 11 |        3 736 + 574 |      3 263 + 383 |
| API: núcleo (`tarefas/executor.ts`, `tarefas/tipos.ts`, `tradutor.ts`)                                                                                                                                                    |       0 + 3 |               + 24 |              + 9 |
| Telas do módulo (Painel, Preventivas, Calibração, Calendário, Estoque, Peça, Técnicos, Limpeza, Inspeções, Indicadores, Mapa de calor, ANVISA e o `gestao.tsx` comum)                                                     |      13 + 1 |         6 617 + 12 |        6 151 + 1 |
| Web: ligações (o `Grafico` com o Chart.js; `api.ts`, `main.tsx`, `menus.ts`, `portal.css`, `telas.css`)                                                                                                                   |       2 + 5 |          282 + 239 |        233 + 219 |
| **Total**                                                                                                                                                                                                                 | **32 + 23** | **12 079 + 1 097** | **10 718 + 796** |

| Testes                                                                                                                                                         |    Arquivos |            Linhas |         De código |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------: | ----------------: | ----------------: |
| Unitários dos contratos (`manutencao-gestao.test.ts`) e o `schema-confere`                                                                                     |       1 + 1 |          223 + 14 |          194 + 12 |
| Diferenciais contra o PHP vivo (7 novos; `manutencao-tradutor`, `-fluxos`, `-rotina`, `-rotina-semeado`, `nucleo-tradutor`, `nucleo-sino-php` e o harness PHP) |       7 + 7 |       3 391 + 402 |       2 902 + 342 |
| Integração da API (7 novos; `usuario-do-banco` e `nucleo-tarefas`)                                                                                             |       7 + 2 |       3 287 + 334 |       2 831 + 318 |
| Unitários da API (`implantacao`)                                                                                                                               |       0 + 1 |             + 246 |             + 216 |
| Apoio dos testes da API (`espiaoDoBanco`, `rotinaManutencao`; o apoio da Manutenção)                                                                           |       2 + 1 |          225 + 27 |          171 + 20 |
| E2E (8 specs; o apoio da Manutenção e `manutencao-acesso`)                                                                                                     |       8 + 2 |       1 889 + 175 |       1 577 + 159 |
| Roteiro dos testadores automatizado (`e2e-ambiente/manutencao.roteiro.ts`)                                                                                     |       0 + 1 |             + 587 |             + 529 |
| **Total**                                                                                                                                                      | **25 + 15** | **9 015 + 1 785** | **7 675 + 1 596** |

Fora das tabelas: o `package.json` da web e o `pnpm-lock.yaml` (+17 linhas,
o Chart.js 4.4.1), a implantação em `deploy/vps` (+616 linhas em 10
arquivos: privilégios por coluna das tabelas da parte b, a raiz privada e as
subpastas, o Nginx das rotas com arquivo, o timer e os tetos da rotina, o
smoke, o ensaio e o README) e a documentação (esta parte da especificação,
~2 300 linhas, e +520 no roteiro dos testadores).

**Proporções** (linhas de código, arquivos novos; os acréscimos em arquivos
existentes somam ~7% no código e ~20% nos testes): **2,8 linhas de TS por
linha de PHP portada** (parte a: 2,0); **2,0 de testes** (parte a: 1,3);
**4,7 no total** (parte a: 3,3). O código sai maior porque as 11 páginas do
PHP são densas — HTML, SQL e lógica no mesmo arquivo, sem JS próprio — e
viram 13 telas React com gráficos acessíveis (tabela equivalente ao lado de
cada `<canvas>`), calendário, assinatura e foto, a guarda de "outra pessoa"
em todos os formulários (web1-03) e os avisos de lista cortada; e porque as
revisões acrescentaram tetos que o PHP não tem (listas cortadas por linhas e
bytes com vagas por processo, a rotina em páginas de 500, os tetos das
colunas numéricas). Os testes saem maiores que na parte (a) porque quase
todo fluxo da parte (b) grava em várias tabelas, e cada diferencial compara
o banco inteiro tocado (MD5 por tabela) depois do mesmo gesto no PHP e no
app, além dos 69 casos novos do tradutor.

#### 18.21.3 Testes, por tipo

Contados na execução do fechamento (JSON do Vitest nos arquivos do módulo e
lista do Playwright); os laços dentro de um caso contam como um caso:

| Tipo                                 |  Testes | Onde                                                                                                                                                                                                                                                                      |
| ------------------------------------ | ------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unitários dos contratos              |      28 | `packages/shared/test/manutencao-gestao.test.ts` (as tabelas novas entram no `schema-confere` do `packages/db`)                                                                                                                                                           |
| Unitários da API                     |       4 | saldo no `implantacao` (Nginx das rotas com arquivo da parte b, raiz privada, timer e tetos da rotina)                                                                                                                                                                    |
| Integração da API                    |      52 | `manutencao-gestao-rotas` 20, `manutencao-revisao-b1` 5, `-b2` 9, `-b3` 7, `manutencao-rotina-revisao-b1` 5, `-b2` 4; acrescentados ao `nucleo-tarefas` e ao `usuario-do-banco` (1 cada); mais 8 de medição, só com `MEDIR_MANUTENCAO=1`                                  |
| Diferenciais contra o PHP vivo       |     111 | `manutencao-gestao-validacoes` 10, `-gestao-fluxos` 7, `-gestao-leituras` 7, `-gestao-funcoes` 6, `-proxima-data` 4, `-rotina-gestao` 4, `-rotina-semeado-b` 3; acrescentados ao `manutencao-tradutor` (69) e ao `manutencao-fluxos` (1); os 111 passam também no PHP 8.4 |
| E2E (Playwright, build de produção)  |      39 | `manutencao-paineis` 5, `-preventivas` 4, `-estoque` 3, `-limpeza` 2, `-revisao-b1` 4, `-revisao-b2` 3, `-revisao-b3` 11, `-listas-cortadas` 7, na faixa própria da Manutenção                                                                                            |
| Roteiro dos testadores, automatizado |      15 | `e2e-ambiente/manutencao.roteiro.ts` (MAN-01 a MAN-03, MAN-11 a MAN-21 e MAN-31)                                                                                                                                                                                          |
| **Total da parte (b)**               | **249** |                                                                                                                                                                                                                                                                           |

#### 18.21.4 Tempo de relógio, por etapa

Pelas datas dos commits do branch (`git log --format='%ci %s' 9ec2aea..HEAD`,
horário UTC). O início da especificação é limitado pelo commit de onde a 7b
saiu (`d636095`, 21:38 de 23/12); as revisões rodam em paralelo (quatro
revisores por rodada) e o intervalo inclui a revisão, a verificação e a
correção.

| Etapa                                                               | Fim (commit)          |      Duração |
| ------------------------------------------------------------------- | --------------------- | -----------: |
| Especificar (MA201..MA272, Zod, tabelas novas)                      | 23/12 23:18 `4a33c5a` |     ≤ 1 h 40 |
| API (servidor, rotina, diferenciais, integração)                    | 24/12 01:23 `ef895af` |       2 h 05 |
| Web (13 telas, gráficos, e2e)                                       | 24/12 03:10 `02ad3da` |       1 h 47 |
| Implantação (raiz privada, Nginx, rotina medida, ensaio)            | 24/12 04:30 `d7bb8ea` |       1 h 20 |
| Integrar (rodada limpa, rotina no banco semeado, roteiro, medições) | 24/12 05:59 `33b5464` |       1 h 28 |
| Revisão 1 (13 achados) e correções                                  | 24/12 08:56 `d1ca3d3` |       2 h 58 |
| Revisão 2 (14 achados) e correções                                  | 24/12 11:37 `5fa1036` |       2 h 41 |
| Verificação independente e correção das correções (7 pontos)        | 24/12 14:04 `7f36ded` |       2 h 26 |
| Fechamento (crítica, correções, rodada limpa em cópia, ensaio)      | 24/12 ~15:50          |      ~1 h 45 |
| **Total**                                                           |                       | **~18 h 10** |

**Ritmo:** 4 532 linhas de PHP em ~18 h 10 ≈ **250 linhas por hora de
relógio** (parte a: ~280), com as duas rodadas de revisão, as sondas de carga
dos revisores, a verificação independente e esta conferência final.

**O que foi mais caro:** o **ciclo de revisão** (8 h 05 nas três etapas,
quase o mesmo tempo da construção inteira): 27 achados confirmados nas duas
rodadas e 7 pontos da verificação independente, cada correção com um teste
que reprova com o código de antes (o defeito reintroduzido de propósito,
inclusive com o espião do banco quando a resposta não mudava), e uma rodada
completa (`pnpm test` de ~13 min e `pnpm e2e` de ~10 min) por etapa, na fila
das duas vagas de rodada pesada da máquina, que todas as frentes dividem. A
**construção** foi rápida: especificação, servidor, telas, implantação e
integração em 8 h 20 (≈ 540 linhas de PHP por hora), contra ~17 h da parte
(a).

**O que os portes anteriores barataram:** a parte (a) deixou o esqueleto do
módulo — o contexto e o `comum.ts` das rotas, a raiz privada dos arquivos
(as fotos e os certificados entraram por ela), o tradutor com o mapa das
páginas antigas, a tarefa `manutencao-rotina` com unit, timer e trava (a
parte b só acrescentou os passos 0 a 4), o `ServidorPhp` e o harness com o
semeador das tabelas `man_*`, o CSV e a impressão em fluxo, os privilégios
por coluna e o `usuario-do-banco`, a faixa da Manutenção no e2e e o roteiro
automatizado; o núcleo (notificações com o corte do título, fila de e-mail,
executor de tarefas) entrou com três mudanças pequenas (a situação `falha`
da tarefa, a consulta `tem()` do tradutor); e o componente de gráfico de
Documentos parte 2 (Chart.js empacotado, tabela equivalente, cores do tema)
foi trazido para cá.

#### 18.21.5 Comparação com a estimativa

O plano (`migracao-total.md` §5) dá ~11 400 linhas para a etapa 7 inteira e,
em §17.5 acima, ~4 500 para a parte (b): ~16 h no ritmo da parte (a), com a
faixa do nível 2 (13 a 15 h) como referência. Pela conta de §11.3 (bloco A,
400 a 464 linhas por hora no nível 1; × 1,32 no nível 2; × 1,5 no nível 3),
para as 4 532 linhas:

| Nível                                 | Previsto      | Medido      |
| ------------------------------------- | ------------- | ----------- |
| 1 (duas rodadas e fechamento)         | 9,8 a 11,3 h  |             |
| 2 (+ verificação e conferência final) | 12,9 a 15,0 h |             |
| 3 (+ sondas de carga)                 | 14,7 a 17,0 h | **~18,2 h** |

A parte (b) correu no nível 3 (os revisores de carga mediram ao vivo) e o
§11.4 ainda desconta dela de 45 min a 1 h 15 de convivência que não houve (é
uma das cinco unidades "CRUD"), o que põe a faixa em 13,5 a 16,2 h. O medido
ficou acima do teto, por três razões: a verificação independente pediu uma
terceira rodada de correção (2 h 26, como na parte a); as rodadas pesadas
esperaram na fila da máquina compartilhada; e o fechamento repetiu o ensaio
(a pasta de trabalho fechada para o usuário `deploy` e a investigação do
caso do e2e). A construção, por outro lado, ficou bem abaixo do previsto
para ela: o custo que sobra está quase todo na revisão, e é nela que a
estimativa dos módulos seguintes deve pesar.
