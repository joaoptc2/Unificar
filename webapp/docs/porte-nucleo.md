# Porte dos serviços do núcleo — etapas 0 e 1 da migração total (especificação)

Este documento é a especificação das **etapas 0 e 1** do plano da migração
total ([`migracao-total.md`](migracao-total.md), §4, §5 e §6): tirar do app o
que só servia à convivência com o PHP (etapa 0) e portar os **serviços do
núcleo** de que todos os módulos que faltam dependem (etapa 1):
notificações e sino, arquivos (envio e download), tarefas agendadas, e-mail e
fila, tela de auditoria e o tradutor de endereços antigos.

Etapas desta frente, como nos portes anteriores: **especificar** (este
documento, os contratos Zod em `packages/shared/src/nucleo/`, o schema
Drizzle e as dependências), construir (API, tarefas, telas), revisar,
verificar e fechar. Nada do app novo é ligado em produção antes do dia da
virada (o deploy prepara, não liga).

> **Sem prazo de retorno (23/12/2026).** O dono decidiu: "não precisa fazer a
> portabilidade de forma que o sistema funcione ainda no PHP antigo, a
> prioridade é migrar tudo para webapp" (plano, §2 e §10, item 1). Não há mais
> o retorno R1 ("volta com os dados"): depois da virada o app novo é o único
> dono do banco, e só resta a contingência R2 (restaurar o retrato da virada
> e religar o PHP), até a manhã de D+1, prazo confirmado pelo dono em
> 23/12/2026 (plano, §8.12). Esta etapa
> foi construída e revisada com o princípio anterior; o código funciona sem o
> PHP e o texto abaixo fica como registro. O que muda na leitura:
>
> - "Até o fim do prazo de retorno" (§3.5, §21.1) passa a valer só até a
>   virada. Depois dela, tabela, coluna ou índice novos entram por migração
>   versionada conferida pelo `schema-confere`; antes dela, só o que o PHP de
>   produção tolera. As migrações do porte ficam em `sql/migrations/node/`,
>   que o PHP não lê; em `sql/migrations` ficam só as que o PHP aplica (as
>   de hoje, as das correções urgentes e a do porte que for antes da
>   virada, espelhada no `schema.sql` ou no `sql/modules`). A que o PHP não
>   tolera roda no dia da virada, a partir da `node/` (plano, §2, item 1).
> - Em todo o documento, onde o texto fala em "retorno ao PHP", "retorno
>   R1", "PHP de retorno" ou só "o retorno" no sentido de voltar ao PHP (por
>   exemplo §3.5, XN15, XN28, §14, §15.2, §16 a §18, §19.3, §20, §21.2, §21.3
>   e §21.6), era o R1. O `unificar-executor php` continua no `deploy/vps`,
>   mas só serve à contingência R2. Ele roda antes da restauração (plano,
>   §8.12, passo 2), sobre o banco de depois do D, e o que fecha e grava ali
>   é desfeito pelo retrato, que é de antes de o Node rodar a fila: não há
>   nele marca da espera (XN31) nem pendente com 3 tentativas reservada
>   (vc-carga-03). Ali, o que importa é desligar os timers do Node. Ele roda
>   de novo depois da restauração (passo 4), para gravar
>   `cron.executor = php` no banco restaurado: o retrato pode trazer `node`,
>   se o `node --confirmar` rodou antes dele. Os testes que provam o caminho
>   Node → PHP ficam até a etapa 11, que os apaga ou os congela em gabarito
>   (plano, §5 e §7.4); deixam de ser requisito de produção.
> - O link das notificações no formato antigo (NC16) continua sendo o que o
>   `notificar` grava, e o tradutor o lê para sempre. Deixa de ser obrigatório
>   para o que vier depois da virada. Quem passar a gravar a rota nova muda,
>   no mesmo commit, a régua do canal de denúncias (§4.7; plano, §4.3).
> - O 302 da rota pública `/index.php` (§11, etapa 11) vale só enquanto vale a
>   contingência R2; depois, 301.
>
> Nada disso obriga mudar o que já funciona.

Convenções (as mesmas de [`porte-documentos.md`](porte-documentos.md)):

- **NC**_n_ é um **requisito**: um comportamento observável do PHP atual que
  o porte reproduz, com a origem em `arquivo:linha`. Caminhos a partir da
  raiz do repositório; `N/` quer dizer `core/src/` (ex.: `N/Mailer.php`). As
  linhas são as do PHP em `HEAD` (commit `8c3c5f3`, 12/12/2026).
- **XN**_n_ é uma **divergência deliberada** (§5): só por segurança, LGPD ou
  impossibilidade técnica, cada uma justificada.
- **PDN**_n_ é um **defeito do PHP achado neste porte** (§6), com a
  reprodução. Pela regra da migração total (plano, §2, itens 3 e 4), o
  defeito é corrigido **só no app novo**; o PHP só recebe o que for urgente
  de segurança, LGPD ou perda de dado.
- Textos entre aspas são exatos (acentos, pontuação, travessões).
- "Gesto": o que a pessoa faz na tela. Os diferenciais comparam o mesmo
  gesto nos dois lados, não só o mesmo dado.

---

## Sumário

1. [Escopo e fontes lidas](#1-escopo-e-fontes-lidas)
2. [Requisitos](#2-requisitos)
3. [Superfície nova](#3-superfície-nova)
4. [Decisões desta etapa](#4-decisões-desta-etapa)
5. [Divergências deliberadas](#5-divergências-deliberadas)
6. [Defeitos do PHP achados](#6-defeitos-do-php-achados)
7. [Testes](#7-testes)
8. [Contratos Zod](#8-contratos-zod)
9. [Schema Drizzle](#9-schema-drizzle)
10. [Dependências](#10-dependências)
11. [Pendências e encaixes para as próximas etapas](#11-pendências-e-encaixes-para-as-próximas-etapas)
12. [Estado no servidor (etapa API)](#12-estado-no-servidor-etapa-api)
13. [Estado na web (etapa Web)](#13-estado-na-web-etapa-web)
14. [Estado na publicação (etapa Deploy)](#14-estado-na-publicação-etapa-deploy)
15. [Estado final (etapa Integrar)](#15-estado-final-etapa-integrar)
16. [Revisão, rodada 1](#16-revisão-rodada-1)
17. [Revisão, rodada 2](#17-revisão-rodada-2)
18. [Revisão: correção das correções](#18-revisão-correção-das-correções)
19. [Conferência final](#19-conferência-final)
20. [Velocidade do porte](#20-velocidade-do-porte)
21. [Decisão do dono: espera entre as tentativas da fila](#21-decisão-do-dono-espera-entre-as-tentativas-da-fila)

---

## 1. Escopo e fontes lidas

### 1.1 O que entra (lido linha a linha)

| Arquivo                                                          | Linhas | Papel                                                                       |
| ---------------------------------------------------------------- | -----: | --------------------------------------------------------------------------- |
| `N/Notifications.php`                                            |    118 | gravação, contagem, últimas, feed, intervalos do sino, marcar lida          |
| `core/controllers/auth.php` (334–404, 776–814)                   |    109 | rotas do sino, contagem, feed, marcar, abrir e a tela geral                 |
| `core/views/layout.php` (102–129)                                |     28 | o sino no topo (contador e lista renderizados no servidor)                  |
| `N/Layout.php` (107)                                             |      1 | contador de não lidas do topo                                               |
| `assets/core/app.js` (57–248)                                    |    192 | o poller do sino, a lista, os avisos de canto, os ouvintes dos módulos      |
| `N/Mailer.php`                                                   |    554 | envio SMTP, códigos de erro, mensagem MIME, versão em texto                 |
| `N/MailerException.php`                                          |     29 | exceção com código, etapas e transcrição                                    |
| `N/MailConfig.php`                                               |    288 | configuração efetiva (settings × config.php), validação de endereço         |
| `N/MailSecret.php`                                               |    108 | cifra das senhas guardadas (AES-256-GCM, `v1:`)                             |
| `N/MailTemplate.php`                                             |    255 | casca visual única dos e-mails                                              |
| `N/MailQueue.php`                                                |    250 | fila `mail_queue`: enfileirar, reservar, enviar, reter, estatística         |
| `N/Audit.php`                                                    |     65 | gravação da auditoria e o IP                                                |
| `core/controllers/admin.php` (29–52, 74, 241–311, 1396–1700)     |   ~360 | acesso, atividade recente, tela de auditoria, limpeza, fila                 |
| `N/Cleanup.php`                                                  |    341 | limpeza: 9 alvos, prazos, pisos, lotes, simulação                           |
| `N/Backup.php` (44–109, 225–380, 1950–2010)                      |   ~260 | pasta de backup, limpeza do `tmp/`, agendamento (o que a limpeza usa)       |
| `cron.php`                                                       |    337 | ordem do núcleo, travas, marcas, subprocessos dos módulos                   |
| `N/Settings.php`                                                 |     65 | leitura e gravação de `settings` (valor nulo = ausente)                     |
| `N/Tokens.php`                                                   |    349 | cor, número, contraste e herança (a casca usa)                              |
| `N/Branding.php` (120–311)                                       |   ~190 | nome, logo, primária e a sobreposição por unidade                           |
| `core/helpers.php` (15–57)                                       |     43 | `core_url`, `core_module_url`, `core_redirect`                              |
| `core/bootstrap.php` (111–118, 263–290, 359–376)                 |    ~50 | raízes, `STORAGE_PATH`, `BASE_URL` na web e na linha de comando             |
| `modules/rh/app/helpers/Upload.php`                              |    341 | envio do RH: tetos, MIME, nome, raízes pública e privada, tokens            |
| `modules/rh/app/controllers/DownloadController.php`              |    154 | download autenticado por tipo, com permissão por tipo                       |
| `modules/chat/app/helpers/Upload.php` e `config/app.php` (12–37) |    181 | envio do chat: 10 MB, MIME × extensão, imagem decodificável                 |
| `modules/manutencao/config.php` (27–29, 309–375, 455–485)        |   ~100 | envio da manutenção e o aviso aos gestores                                  |
| Escritores de `notifications` nos módulos (lista em NC16)        |      — | formatos de link que o tradutor precisa entender                            |
| `modules/rh/app/models/Complaint.php` (150–213)                  |     64 | notificações do canal de denúncias (hora truncada)                          |
| `sql/schema.sql` e migrações 003 e 010                           |      — | `mail_queue`, `mail_tests`, `password_resets`, `notifications`, `audit_log` |

Lidos também, por serem chamados ou por darem o formato: `N/Auth.php`
(`requireGlobalAdmin`, as ações que auditam), `index.php` (quando
`MODULE_SLUG` existe), `N/BackupRestore.php` (1280–1300: o código
`RESTAURACAO` que a restauração grava na fila), `config/config.example.php`
(bloco `mail`, `app.key`), `deploy/vps/systemd/unificar-cron.*` e
`unificar-backup.*`, `deploy/vps/backup.sh` (o backup externo diário) e o
que o app novo já tem: `nucleo/auditoria.ts`, `nucleo/marca.ts`,
`nucleo/modulos.ts` (contrato `jobs`), `modulos/documentos/arquivos.ts`,
`rotasNotificacoes.ts` e `Sino.tsx` de Documentos.

### 1.2 O que fica para as etapas seguintes (deixar o encaixe)

- **Telas de administração do e-mail** (configurar, testar, diagnosticar,
  fila, caixa de entrada IMAP; `admin_mail.php`, `MailTester`,
  `MailDiagnostics`, `MailInbox`): etapa 3. Esta etapa entrega o que elas vão
  usar: a configuração efetiva (NC17–NC19), o envio instrumentado com etapas e
  transcrição (NC20–NC26), a cifra (NC29) e a fila com estatística (NC30–NC33).
- **Backup** (decisão N7, plano §10 item 5): etapa 3. A limpeza desta etapa
  confere o backup do dia pelo comprovante do backup externo (§4.2) e o alvo
  `backup_tmp` lê a pasta configurada (NC45).
- **Rotinas dos módulos**: Documentos na etapa 2 (DOC9), RH na etapa 6,
  Manutenção na etapa 7. Esta etapa entrega o comando, o registro pelo `jobs`
  do `defineModule`, a trava, o executor único e o registro de execução (§3.4).
- **Rota pública `/index.php`** do tradutor: etapa 11. Esta etapa entrega a
  função única e o seu uso no sino.
- **Configurações** (Administração > Configurações: intervalos do sino, prazos
  da limpeza, "Executar agora"): etapa 3. As chaves de `settings` e as regras
  de leitura estão aqui (NC6, NC39–NC42).

### 1.3 Etapa 0: o que sai do código

Do plano, §6 itens 1, 2, 3 e 8 (os testes de interoperação ficam até a
virada, item 10). Inventário levantado no código em 12/12/2026:

| Item (plano §6)                   | Onde                                                                                                                                                                                                                                                                                                                                                                                                              | O que muda                                                                                                                                                                                                                                                                                                                               |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Ponte de sessão                | `apps/api/src/nucleo/sessao.ts` (cabeçalho, campo `setorDocumentos`), `modulos/documentos/escopo.ts` (cabeçalho)                                                                                                                                                                                                                                                                                                  | Saem as menções à ponte e o "até a ponte"; o registro deixa de ser contrato externo (fica só por ser a sessão do app)                                                                                                                                                                                                                    |
| 2. Menu e telas que apontam o PHP | `nucleo/modulos.ts` (`comLegado`, `legadoUrl`, `migrado`, `url` do PHP), `modulos/documentos/modulo.ts` (`noPhp`, itens `externo`), `rotas/conta.ts` (`legadoUrl`), `shared/src/esquemas.ts` (`ItemMenu.externo`, `ModuloNoMenu.migrado`/`url`), `web/src/menus.ts` (links da Administração do PHP), `Shell.tsx`, `Inicio.tsx`, `documentos/comum.tsx`, `NaoEncontrada.tsx` ("ainda não foi migrado"), e2e DOC-01 | O menu, o topo e o Início mostram só módulos definidos no app; módulo sem `defineModule` não aparece; Documentos fica só com os itens da parte 1 (Dashboard, Indicadores e Planos de Ação saem até a etapa 2); a Administração do app mostra só as telas que existem no app; a página de não encontrado diz só que o endereço não existe |
| 3. "A parte 2 não quebra"         | comentários em `web/src/main.tsx` e `documentos/comum.tsx` (X16)                                                                                                                                                                                                                                                                                                                                                  | Saem as referências à parte 2 continuar no PHP; o X16 continua (a entrada `/documentos` leva aos controlados até a etapa 2 portar o Dashboard)                                                                                                                                                                                           |
| 8. Divergência X1                 | `nucleo/sessao.ts`, `documentos/escopo.ts`, `rotasNotificacoes.ts`, `rotasConfiguracao.ts`, `web/.../SeletorDeSetor.tsx`                                                                                                                                                                                                                                                                                          | O código do setor em foco fica; saem a divergência e os comentários                                                                                                                                                                                                                                                                      |
| Descrição do workspace            | `webapp/package.json` ("convivendo com o PHP pelo padrão strangler")                                                                                                                                                                                                                                                                                                                                              | Vira a da migração total                                                                                                                                                                                                                                                                                                                 |

Fica (plano §6, "manter até a virada"): `LEGACY_URL` nas imagens dos layouts e
na CSP (item 19), o catálogo gerado dos `module.php` (item 20), os
diferenciais e os testes de interoperação existentes (itens 10, 21 e 22).

> **Feito em 12/12/2026 (construção da etapa 0).** O que mudou e as decisões:
>
> - **Contrato do `/me`** (`shared/src/esquemas.ts`): `ModuloNoMenu` sem
>   `migrado` e sem `url` (a tela de cada módulo é `/<slug>`), `ItemMenu` sem
>   `externo`, `MeResposta` sem `legadoUrl`. Mudar o contrato quebra a
>   compilação de quem dependia dos campos: foi o que achou todos os pontos.
> - **Registro de módulos** (`nucleo/modulos.ts`): `modulosDoUsuario` recebe
>   `definidos` e só põe no menu os módulos com `defineModule`, na ordem e com
>   os rótulos da tabela `modules`, para quem tem ao menos uma permissão. As
>   **permissões e os desativados continuam calculados para o catálogo
>   inteiro**: servem só para esconder, e há regras que olham outros módulos
>   (`podeLayouts` aceita `layouts.*` de qualquer módulo que declare o
>   recurso; a porta de cada módulo confere "desativado" antes de "sem
>   acesso"). O `NOME_POR_PESSOA` do "Meu espaço" fica pronto para quando o
>   módulo entrar (um teste de integração o exercita com um "Meu espaço" de
>   teste).
> - **Documentos** (`modulos/documentos/modulo.ts`): o menu é o do
>   `module.php` sem Dashboard, Indicadores e Planos de Ação. O diferencial do
>   menu compara com o closure do PHP filtrado dessas três chaves (e confere
>   que o filtro não é vazio); o filtro sai do teste quando a etapa 2 devolver
>   os itens, nas mesmas posições. Quem só tem permissões da parte 2 vê o
>   módulo com o menu vazio (ou só com os layouts), e `/documentos` leva ao
>   primeiro item ou responde "sem permissão" (o Dashboard, que o PHP
>   abriria, ainda não existe no app).
> - **Administração** (`web/src/menus.ts`): só "Padronização › Layouts de
>   documentos" (quem pode ver layouts) e "Configuração dos módulos ›
>   Documentos" (quem alcança uma aba do painel). A seção "Administração"
>   (Visão geral e os itens do admin global) volta quando houver tela no app
>   (auditoria nesta etapa 1; o resto na etapa 3), com os critérios do
>   `admin_sidebar`.
> - **Telas:** o Shell e o Início usam só `NavLink`/`Link` do roteador; a
>   entrada de Documentos navega só para rotas do app; a página de não
>   encontrado diz "O endereço não existe.".
> - **Comentários:** saíram a ponte de sessão (`sessao.ts`, `escopo.ts`), a
>   X1 (`sessao.ts`, `escopo.ts`, `SeletorDeSetor.tsx`) e "a parte 2 continua
>   no PHP" (`main.tsx`, `comum.tsx`, `modulo.ts`, `modulos/index.ts`). O
>   comentário do `LEGACY_URL` (`config.ts`, `.env.example`) diz o que ele
>   ainda faz: as imagens dos layouts e a CSP.
> - **Testes:** `integracao/acesso.test.ts` (o `/me` só com módulos do app,
>   sem `index.php` nem `legado`; o nome por pessoa com um módulo de teste),
>   `diferencial/documentos-regras.test.ts` (menu sem a parte 2), e2e DOC-01
>   (menu sem a parte 2 e nenhum `href` com `index.php`), `layouts.spec.ts`
>   (o menu da Administração) e `shell.spec.ts` (Início e topo só com Intranet
>   e Documentos para o administrador global; `/rh` cai no não encontrado).
>   Os testes de interoperação não foram tocados.

---

## 2. Requisitos

### A. Notificações e sino

- **NC1** Tabela única `notifications` (`sql/schema.sql`; `N/Notifications.php:8-19`):
  `id`, `user_id` (obrigatório, FK em `users` com `ON DELETE CASCADE`),
  `module` (até 40), `type` (até 60), `title` (até 190, obrigatório),
  `message` (TEXT), `link` (até 255), `read_at` (nulo = não lida),
  `created_at` (padrão `CURRENT_TIMESTAMP`). `Notifications::add` grava uma
  linha por destinatário com `module` = o informado ou o `MODULE_SLUG` da
  requisição; não audita nem loga.
- **NC2** Limites: nenhum escritor do PHP confere o tamanho de `title` ou de
  `link` antes do `INSERT`; com o `sql_mode` estrito do VPS, título acima de
  190 caracteres derruba o pedido no meio de um laço de destinatários (os
  anteriores já gravados). Ver XN17.
- **NC3** Contagem de não lidas (`N/Notifications.php:21-31`): `user_id = ? AND read_at IS NULL`,
  opcionalmente por `module`; o topo conta todas (`N/Layout.php:107`).
- **NC4** Últimas N (`N/Notifications.php:34-44`): `ORDER BY created_at DESC, id DESC LIMIT max(1, N)`;
  o sino usa 10, a tela geral 200 (`core/controllers/auth.php:779-782`).
- **NC5** Feed do sino (`N/Notifications.php:67-108`; `core/controllers/auth.php:350-372`):
  `since = max(0, (int) since)`; resposta com `count` (não lidas de todos os
  módulos), `items` (as 10 últimas), `last_id` (o maior id entre os itens),
  `novas` (itens com id > `since`, só quando `since` > 0) e `poll` (`ativo`,
  `oculto`, em segundos); cada item só com `id`, `title`, `message` (`''`
  quando nulo), `link` (`''` quando nulo), `module` (`''`), `type` (`''`),
  `read` (booleano) e `created_at` em ISO-8601 com o fuso
  (`2026-12-12T10:00:00-03:00`); `Cache-Control: no-store`; sem sessão, 401
  com `{"erro":"sessao","count":0,"items":[],"novas":[]}`; a sessão é
  fechada antes da consulta (o sino não segura a navegação).
- **NC6** Intervalos do sino (`N/Notifications.php:52-58`): `settings`
  `notifications.poll_active` (padrão 5) e `notifications.poll_idle` (padrão
  20), lidos com `(int)`; aba visível presa em 2..120 s; escondida em 10..600
  s, com 0 (ou texto) valendo o padrão 20. A tela de Configurações grava os
  mesmos limites (`core/controllers/admin.php:1167-1168`).
- **NC7** Marcar como lida (`N/Notifications.php:110-117`): com id,
  `UPDATE ... SET read_at = NOW() WHERE user_id = ? AND id = ?` (regrava
  `read_at` mesmo se já lida); sem id, todas as não lidas da pessoa. Pela
  tela (`core/controllers/auth.php:374-385`): POST com CSRF, `id` > 0 marca
  uma, senão todas; responde `{"ok":true,"count":<não lidas>}`; sem sessão ou
  sem POST, 401 `{"ok":false}`.
- **NC8** "Marcar todas como lidas" pelo link (`core/controllers/auth.php:387-391`):
  GET, marca todas e volta ao `Referer` (ou `index.php`). Ver XN2.
- **NC9** Abrir uma notificação (`core/controllers/auth.php:393-404`,
  `core/helpers.php:50-57`): só a da própria pessoa; marca como lida (NC7) e,
  com link, redireciona para ele — URL `http(s)://` como está, relativa
  prefixada com `BASE_URL`; sem link ou id alheio, vai para a tela geral. Ver
  XN1.
- **NC10** Contagem em JSON (`core/controllers/auth.php:340-343`): `{"count":N}`
  das não lidas; sem sessão, `{"count":0}`.
- **NC11** Tela geral (`core/controllers/auth.php:776-814`): título
  "Notificações" (ícone `bi-bell`), botão "Marcar todas como lidas" (ícone
  `bi-check2-all`); as 200 últimas (NC4); cada uma com o selo do módulo (ou
  "portal"), o título, a data `dd/mm/aaaa hh:mm` e a mensagem (se houver,
  menor e esmaecida); não lida em negrito; cada uma abre por NC9; vazia,
  "Nenhuma notificação."; sem menu lateral de módulo. Nem a tela geral nem o
  sino removem notificações: remover existe só nas telas de módulo
  (Documentos, `porte-documentos.md` D120; Manutenção), sempre restrito à
  pessoa e ao módulo.
- **NC12** Sino no topo (`core/views/layout.php:102-129`): ícone `bi-bell`
  com `aria-label="Notificações"`; contador com as não lidas (acima de 99,
  "99+"; escondido em 0); menu com o cabeçalho "Notificações" e o link
  "marcar todas como lidas"; as 10 últimas (selo do módulo ou "portal",
  título, data `dd/mm/aaaa hh:mm`; não lida em negrito, lida esmaecida); no
  rodapé, "ver todas" (tela geral). Na primeira pintura (a do servidor,
  `core/views/layout.php:116-123`) cada item aponta **direto** para o link
  gravado (ou `#`), sem passar por NC9 — não marca como lida; a primeira
  resposta do poller (NC13) troca os itens pelos de abrir. No app, todo item
  abre por NC9 desde a primeira pintura (XN1).
- **NC13** Poller do sino (`assets/core/app.js:74-205`): um só para o portal
  (os módulos penduram seus contadores com `aoAtualizar`); intervalos de
  partida 5 000 e 20 000 ms, trocados pelos do servidor
  (`ativo = max(2000, poll.ativo·1000)`, `oculto = max(5000, poll.oculto·1000)`);
  falha seguida afasta os pedidos (`min(base·2^falhas, 120 000)`, `falhas` ≤ 5;
  zera no sucesso); nunca dois pedidos ao mesmo tempo; voltar à aba (visível)
  ou ao foco busca na hora; clicar no sino busca antes de abrir; a lista é
  redesenhada com o link de abrir (NC9) quando a notificação tem link e `#`
  quando não tem, e o tempo relativo ("agora" abaixo de 60 s, "há N min"
  abaixo de 1 h, "há N h" abaixo de 24 h, senão `dd/mm/aaaa`); lista vazia,
  "Nenhuma notificação."; a primeira resposta da página não anuncia nada; as
  seguintes anunciam até 3 itens com id maior que o maior já visto
  (`ultimoId`, que passa a `max(ultimoId, last_id)`); os ouvintes recebem a
  resposta com `novas` calculadas no navegador, e a falha de um não derruba
  os outros; `atualizar()` força uma busca.
- **NC14** Avisos de canto (`assets/core/app.js:208-248`): caixa com
  `aria-live="polite"`; cada aviso com o título (ou "Notificação") e a
  mensagem, se houver; com link, clicável (`role="link"`, `tabindex="0"`,
  Enter) e abre por NC9; some em 8 s (300 ms de transição).
- **NC15** Notificações do canal de denúncias (`modules/rh/app/models/Complaint.php:171-213`):
  para quem tem `rh:complaints.view` (`Perms::usersWith`), módulo `rh`, link
  `index.php?m=rh&page=complaints&action=show&id=<id>`; "Nova denúncia
  <protocolo>" / "Categoria: <rótulo>. Abra para apurar." (tipo `warning`) e
  "Nova mensagem na denúncia <protocolo>" / "O denunciante respondeu." (tipo
  `info`); a hora é truncada para `hh:00:00` por um `UPDATE` feito logo depois
  (título igual, `created_at` no último minuto). Nada de quem denunciou entra
  na notificação. No PHP, o sino as conta e as anuncia em segundos (NC5,
  NC13). Ver XN4 e XN16.
- **NC16** Formatos de link gravados hoje (o que o tradutor precisa
  entender; levantado nos escritores):

  | Origem                                                                                                                                                      | Formato gravado                                                                                                                                  |
  | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
  | Documentos, rotina de vencimento (`modules/documentos/cron/check_expiring.php:52-54`)                                                                       | relativo, com `http_build_query`: `index.php?m=documentos&url=documents%2Fview&id=N` (a barra codificada)                                        |
  | RH, rotinas e telas (`check_expirations.php:80,104,139`, `check_birthdays.php:48`, `check_vaccines.php:50,55`, controladores e modelos)                     | relativo: `index.php?m=rh&page=...[&action=...][&id=N][#aba]`, inclusive com fragmento (`#tabVacinas`, `#ferias`)                                |
  | Canal de denúncias (NC15)                                                                                                                                   | relativo: `index.php?m=rh&page=complaints&action=show&id=N`                                                                                      |
  | Manutenção, rotina (`modules/manutencao/cron/run.php:200`) e telas (`url()` do módulo)                                                                      | relativo `index.php?m=manutencao&page=...`                                                                                                       |
  | Meu espaço (`modules/meu/pages/solicitacoes.php:62,110`, `formulario.php:81`) e Planejamento (`modules/planejamento/pages/api.php:218,379,444`, `plan_url`) | **absoluto**, pelo `core_module_url`: `<BASE_URL>/index.php?m=...` com o `BASE_URL` detectado do `Host` do pedido (`core/bootstrap.php:361-376`) |
  | Chat (`modules/chat/app/helpers/Notification.php:53-62`)                                                                                                    | relativo; `index.php?...` sem `m=` ganha `m=chat&`                                                                                               |

### B. E-mail: configuração e envio

- **NC17** Configuração efetiva (`N/MailConfig.php:30-118`): campos e padrões
  de fábrica `enabled` "0", `host` "", `port` "587", `encryption` "tls"
  (`tls`, `ssl` ou `''`), `user` "", `from` "", `from_name` "", `reply_to`
  "", `ehlo` "", `timeout` "15", `fallback_mail` "auto". Três estados por
  chave em `settings` (`mail.<campo>`): **ausente** (ou valor nulo:
  `N/Settings.php:22`) herda do bloco `mail` do `config/config.php` (booleano
  vira "1"/"0") e depois do padrão; **vazio** é vazio deliberado; **valor**
  sobrescreve. Com `mail.lock = true` no arquivo, `settings` é ignorado. A
  senha (`mail.pass`) segue a mesma regra, decifrada por NC29
  (`N/MailConfig.php:196-205`).
- **NC18** Derivados (`N/MailConfig.php:130-182`, `N/Mailer.php:155-156,402-417`):
  porta fora de 1..65535 vale 587; remetente = o configurado, senão
  `mail.from` do arquivo, senão `nao-responda@localhost`; nome do remetente =
  o configurado, senão o nome da organização (`Branding::name()`: `brand.name`
  → `org_name` → `app.name` → "Portal Corporativo", `N/Branding.php:287-299`);
  EHLO = o configurado, senão o nome da máquina se tiver ponto, senão
  `localhost.localdomain`; tempo limite preso em 3..60 (0 ou texto = 15);
  `fallback_mail` `1` sempre, `0` nunca, `auto` só sem `host`.
- **NC19** Endereço e higiene (`N/MailConfig.php:253-287`): endereço válido =
  não vazio, até 254 caracteres, sem CR, LF ou NUL, e aceito pelo
  `FILTER_VALIDATE_EMAIL`; `clean()` tira CR, LF e NUL e apara; `redact()`
  troca por `••••••` a senha, o base64 da senha e o base64 do usuário (só
  segredos com 3 ou mais caracteres) em qualquer texto mostrado ou gravado.
- **NC20** Fluxo do envio (`N/Mailer.php:67-144`): aplica a casca (NC27) a
  menos que o envio seja "cru"; destino inválido → `ENDERECO_INVALIDO`
  "Endereço de destino inválido."; remetente inválido → `ENDERECO_INVALIDO`
  "Endereço do remetente inválido: <remetente>"; envio desligado →
  `DESABILITADO` "Envio de e-mail desligado (Administração > E-mail)." (e
  uma linha de log sem destinatário nem assunto); com `host`, conversa SMTP
  (NC22); sem `host` e sem fallback → `SEM_SERVIDOR` "Nenhum servidor SMTP
  configurado (Administração > E-mail)."; com fallback, a função `mail()` do
  PHP (`path` = `mail`; falha → `FUNCAO_MAIL`). O resultado traz `ok`,
  `path` (`nenhum`, `smtp` ou `mail`), `code`, `error` (já com `redact`),
  `steps` (etapa → ms), `transcript` e `ms`. Ver XN7.
- **NC21** Códigos de falha (`N/Mailer.php:30-45`): `DESABILITADO`,
  `SEM_SERVIDOR`, `ENDERECO_INVALIDO`, `DNS`, `CONEXAO`, `TEMPO_ESGOTADO`,
  `SAUDACAO`, `EHLO`, `STARTTLS`, `TLS`, `AUTENTICACAO`,
  `AUTENTICACAO_NAO_SUPORTADA`, `REMETENTE_RECUSADO`,
  `DESTINATARIO_RECUSADO`, `MENSAGEM_RECUSADA`, `FUNCAO_MAIL`; e
  `RESTAURACAO`, que só a restauração grava na fila
  (`N/BackupRestore.php:1291-1294`). O app novo acrescenta
  `REDEFINICAO_VENCIDA`, que só a rodada da fila grava, quando o link de
  redefinição de senha venceu ou foi usado antes do envio (revisão 1 da
  Administração, seg1-02; ver `porte-administracao.md`, XA30).
- **NC22** Conversa SMTP (`N/Mailer.php:152-399`), na ordem:
  1. nome do servidor resolvido antes de conectar (pulado para IP) → `DNS`
     "Não foi possível resolver o endereço do servidor (<host>).";
  2. conexão (`ssl://` direto quando `encryption = ssl`), com o certificado
     conferido (`verify_peer`, `verify_peer_name`, SNI) → falha com "timed out"
     no texto vira `TEMPO_ESGOTADO`, senão `CONEXAO`: "Conexão com
     <host>:<porta> falhou: <detalhe ou "sem detalhe">.";
  3. orçamento **total** de 3× o tempo limite (no PHP, também abaixo de 80%
     do `max_execution_time`); cada leitura espera no máximo o menor entre o
     tempo limite e o que sobra; estourou → `TEMPO_ESGOTADO` "A conversa com o
     servidor passou do tempo previsto." ou "O servidor não respondeu em
     <t>s.";
  4. saudação 220, senão `SAUDACAO` "O servidor não apresentou a saudação
     esperada: <resposta>";
  5. `EHLO <ehlo>` → 250, senão `EHLO`;
  6. com `tls`: `STARTTLS` → 220 (senão `STARTTLS`), negociação TLS (falha →
     `TLS` "O certificado do servidor não pôde ser validado: <detalhe>" quando
     o detalhe fala de certificado, senão "A negociação TLS falhou: <detalhe>"
     ou "A negociação TLS falhou."), e `EHLO` de novo (rótulo "EHLO (após
     TLS)");
  7. com usuário: sem "AUTH" nas capacidades → `AUTENTICACAO_NAO_SUPORTADA`
     "O servidor não anunciou suporte a autenticação (AUTH). Se ele não exige
     usuário e senha, deixe esses campos em branco."; com LOGIN, `AUTH LOGIN`
     → 334, usuário em base64 → 334, senha em base64 → 235; senão com PLAIN,
     `AUTH PLAIN base64(\0usuário\0senha)` → 235; senão
     `AUTENTICACAO_NAO_SUPORTADA` "O servidor só aceita métodos de
     autenticação que o sistema não implementa (anunciou: <até 200
     caracteres>)."; recusa → `AUTENTICACAO`;
  8. `MAIL FROM:<remetente>` → 250 (`REMETENTE_RECUSADO`), `RCPT TO:<destino>`
     → 250 ou 251 (`DESTINATARIO_RECUSADO`), `DATA` → 354
     (`MENSAGEM_RECUSADA`);
  9. a mensagem (NC23) seguida de `\r\n.\r\n` → 250, senão
     `MENSAGEM_RECUSADA` "A mensagem foi recusada pelo servidor: <resposta>";
     conexão caída → `MENSAGEM_RECUSADA` "A conexão caiu durante o envio da
     mensagem.";
  10. `QUIT` sem esperar resposta: nada depois do 250 transforma o envio em
      falha.

  Resposta de várias linhas: lê até a linha cujo 4º caractere é espaço (linhas
  de até 998 bytes). Recusa de um comando: `O servidor recusou na etapa
"<rótulo>": <resposta>` com o código da etapa; escrita falhou → `CONEXAO`
  "A conexão caiu durante <rótulo>."; qualquer outra falha → `CONEXAO`. O
  socket é sempre fechado. Etapas medidas (ms): `dns`, `conexao`,
  `saudacao`, `ehlo`, `tls`, `ehlo_tls`, `autenticacao`, `envelope`,
  `mensagem`. A transcrição (só quando pedida) traz `C:`/`S:` com `redact`,
  os comandos secretos como `••••••` e a mensagem como "<mensagem de N
  bytes>".

- **NC23** Mensagem MIME (`N/Mailer.php:327-337,435-497`): cabeçalhos nesta
  ordem — `From: <nome codificado> <remetente>`, `Date:` (RFC 2822 no fuso de
  São Paulo), `Message-ID: <24 hex aleatórios@domínio do remetente>`,
  `MIME-Version: 1.0`, `Content-Type: multipart/alternative;
boundary="=_Portal_<24 hex>"` (ou `text/html; charset=UTF-8` seguido de
  `Content-Transfer-Encoding: 8bit` quando não há versão em texto),
  `Auto-Submitted: auto-generated`, `Reply-To: <endereço>` (só se válido),
  `To: <destino>` (sem nome: `to_name` não é usado), `Subject:` codificado;
  linha em branco; corpo com a parte em texto **antes** da HTML, as duas
  `text/...; charset=UTF-8` e `8bit`, fechamento `--<fronteira>--`; quebras
  normalizadas para CRLF; linha começando com `.` vira `..`. No app, as partes
  vão em `quoted-printable` (XN20, PDN11).
- **NC24** Versão em texto (`N/Mailer.php:507-545`): tira `script`, `style`,
  `head` e o `div` escondido da prévia; link vira "rótulo (endereço)" (o
  endereço sozinho quando o rótulo é vazio ou igual; `mailto:` vira só o
  rótulo); `<li>` vira "\n- ", `<br>` "\n", fim de `p`, `div`, `tr`, `h1`–`h6`,
  `ul`, `ol`, `table` vira "\n\n", `<td>`/`<th>` tabulação; tira as etiquetas,
  decodifica as entidades (HTML5), junta espaços, apara cada linha, no máximo
  uma linha em branco seguida e apara o todo.
- **NC25** Cabeçalho codificado (`N/Mailer.php:547-553`): `clean()` e, com
  qualquer caractere fora de `\x20-\x7E`, `=?UTF-8?B?<base64 do texto
inteiro>?=` (sem dobrar a linha).
- **NC26** Log (`N/Mailer.php:94,111,117`): envio desligado grava "Mailer
  desabilitado — e-mail não enviado (Administração > E-mail)."; falha SMTP
  grava "SMTP falhou [<código>]: <mensagem>" — a mensagem traz a resposta do
  servidor, que costuma repetir o endereço do destinatário (PDN6). Ver XN6.
  (Desde 22/12/2026, `ca279a5`, o PHP grava só "SMTP falhou [<código>].")

### C. E-mail: casca, cifra e fila

- **NC27** Casca (`N/MailTemplate.php:27-243`): configuração em `settings`
  `mail.layout.<chave>` com os padrões `enabled` "1", `header_bg` "" (vazio =
  primária da marca), `header_text` "" (vazio = contraste), `show_logo` "1",
  `show_name` "1", `body_bg` "#f3f5f8", `card_bg` "#ffffff", `text_color`
  "#222222", `link_color` "" (vazio = primária), `font` "Arial, Helvetica,
  sans-serif", `width` "640", `radius` "12", `signature` "" (vazio = nome da
  organização), `footer_note` "Esta é uma mensagem automática do portal. Não
  responda a este e-mail.", `footer_extra` "". Desligada, ou com o corpo já
  trazendo `<html` (sem diferenciar maiúsculas), o corpo sai intacto. Ligada,
  monta exatamente: `<!DOCTYPE html><html lang="pt-BR"><head><meta
charset="UTF-8"><meta name="viewport"
content="width=device-width,initial-scale=1"><title>` + assunto escapado +
  `</title></head><body style="margin:0;padding:0;background:<body_bg>;font-family:<font>;color:<text_color>">`,
  a prévia escondida (opcional), a tabela externa com `padding:24px 12px`, o
  cartão de `<width>` px com `border-radius:<radius>px`, o cabeçalho
  (`background:<header_bg>;color:<header_text>;padding:18px 24px`) com o logo
  (se `show_logo` e houver logo: `<img ... height="36" ...>`), o nome da
  organização em caixa alta (se `show_name`) e o assunto num `<h1>`; o corpo
  (`padding:24px;font-size:15px;line-height:1.55`) com
  `<style>a{color:<link_color>}</style>`, o corpo do remetente e o botão de
  ação (opcional); o rodapé com a assinatura em negrito, a nota e o extra. A
  cor do cabeçalho herda pela cadeia `mail` → marca (`N/Tokens.php:285-321`:
  `brand.primary`, padrão `#0d5c8f`), e a do texto do cabeçalho vem de
  `Tokens::contrastColor` (`#1f2937` ou `#ffffff`, `N/Tokens.php:196-203`);
  com `accent` (comunicados urgentes do RH), a cor do cabeçalho daquela
  mensagem é a dela, e o texto, o contraste dela. O nome da organização e o
  logo saem da marca da unidade da sessão (`N/Branding.php:194-270`): na
  fila do cron (linha de comando, sem sessão), a do portal. Ver XN8, XN9 e
  PDN1.
- **NC28** Normalização dos campos da casca (`N/MailTemplate.php:89-133`,
  usada ao gravar pela tela): flags "1"/"0"; cores `#abc`/`#aabbcc` em
  minúsculas com 6 dígitos (inválida → padrão do campo ou vazio,
  `N/Tokens.php:62-83`); largura 320..900 (padrão 640) e cantos 0..24
  (padrão 12) por `Tokens::int` (`N/Tokens.php:86-96`); fonte só das 8 pilhas
  conhecidas; assinatura sem etiquetas, até 120; nota e extra pelo
  `HtmlSanitizer::clean`, até 500.
- **NC29** Cifra das senhas guardadas (`N/MailSecret.php:20-107`): formato
  `v1:<base64(nonce de 12 bytes | tag de 16 | texto cifrado)>`, AES-256-GCM
  com a chave `sha256("mail.secret|" + app.key)` em bytes (sem `app.key`,
  `"sem-chave"`); sem OpenSSL, `p1:<base64>` (só ofuscação); `reveal`:
  vazio → vazio, `p1:` → base64 decodificado, sem prefixo → o próprio texto
  (gravado antes do formato), `v1:` com menos de 29 bytes, base64 inválido,
  tag recusada ou chave errada → vazio; "ilegível" = `v1:` cujo `reveal` dá
  vazio; "chave de exemplo" = `app.key` vazia ou contendo
  `troque-esta-chave`. Usada em `mail.pass`, `mail.inbox.password` e
  `ia.chave` (`N/MailConfig.php:237`, `N/MailInbox.php:83-104`,
  `N/Assistente.php:88-104`).
- **NC30** Enfileirar (`N/MailQueue.php:18-68,236-243`): destino aparado e
  aceito pelo `FILTER_VALIDATE_EMAIL`, senão nada é gravado (devolve 0);
  assunto cortado em 250 caracteres; `module` = o informado ou o
  `MODULE_SLUG`; `ref_type`, `ref_id` e `to_name` opcionais; devolve o id. Em
  lote, ignora vazios e repetidos (minúsculas, aparado). A mensagem de teste
  vai com `module = 'core'`, `ref_type = 'mail_test'` e `is_test = 1`. O corpo
  é gravado **sem** a casca: ela é aplicada na hora do envio (NC20).
- **NC31** Processar a fila (`N/MailQueue.php:90-201`):
  1. bilhete da rodada de 16 hex; limite preso em 1..1000;
  2. reserva do lote: `UPDATE mail_queue SET reserved_by = <bilhete>, reserved_at = NOW()
WHERE status = 'pending' AND attempts < 3 AND (reserved_at IS NULL OR reserved_at < NOW() - INTERVAL 10 MINUTE)
ORDER BY id ASC LIMIT <limite>`; nenhuma reservada → zeros;
  3. leitura das reservadas, por id;
  4. para cada linha, a **reivindicação da linha** troca o bilhete por um
     bilhete de linha (16 hex) e renova `reserved_at`, com
     `WHERE id = ? AND reserved_by = <bilhete da rodada> AND status = 'pending'`;
     0 linhas → foi roubada, pula;
  5. envio (NC20, com a casca);
  6. sucesso → `status = 'sent'`, `attempts + 1`, `sent_at = NOW()`,
     `last_error` e `error_code` nulos, `delivery = <path>`, reserva limpa;
  7. falha de **configuração** (`DESABILITADO`, `SEM_SERVIDOR`,
     `AUTENTICACAO`, `AUTENTICACAO_NAO_SUPORTADA`, `DNS`, `FUNCAO_MAIL`) →
     grava `last_error` (até 500; vazio vira "Falha no envio.") e
     `error_code`, limpa a reserva e **não** gasta tentativa ("retida");
  8. outra falha → `attempts + 1`, `status = 'failed'` na 3ª, senão
     `pending`, `last_error`, `error_code`, reserva limpa;
  9. toda gravação dos passos 6–8 confere `reserved_by = <bilhete da linha>`;
  10. devolve `{sent, failed, retried, held}`.

  No app novo, a falha do passo 8 que não é a 3ª grava a marca da última
  tentativa (`reserved_at = NOW()` com `reserved_by` nulo) e a linha só
  volta ao lote do passo 2 passados 60 min (XN31, decisão do dono de
  23/12/2026; §21); a retida do passo 7 não espera.

- **NC32** Estatística e manutenção da fila (`N/MailQueue.php:204-233`):
  contagem por `status` e "retidas" = `pending` com `error_code` preenchido
  (PDN4); últimas N (1..500, por id decrescente); "reenfileirar falhas":
  `failed` → `pending` com `attempts = 0` e reserva limpa.
- **NC33** Fila na rotina (`cron.php:56-68`): até 300 por rodada; saída
  "[core] fila de e-mails...", "[core] e-mails: N enviado(s), N falha(s), N
  reagendado(s), N retida(s)" e, havendo retidas, "[core] as retidas esperam
  conserto da configuração (Administração > E-mail)"; erro →
  "[core] ERRO na fila de e-mails: <mensagem>". "Processar agora" da tela usa
  200 (`core/controllers/admin.php:1684-1689`, etapa 3).

### D. Auditoria

- **NC34** Gravação (`N/Audit.php:10-35`; já portada em `nucleo/auditoria.ts`):
  `user_id` (o informado ou o da sessão), `module` (o informado ou o
  `MODULE_SLUG`; nas rotas `m=auth`, nulo), `action`, `entity`, `entity_id`,
  `details` (texto, ou JSON do `json_encode` com `JSON_UNESCAPED_UNICODE`) e
  `ip_address`; falha ao gravar vai para o log e não derruba a ação. Na linha
  de comando, `user_id` nulo e IP vazio (`''`, não nulo). A limpeza audita
  assim (NC42).
- **NC35** IP (`N/Audit.php:37-64`): o endereço da conexão; cabeçalhos de
  proxy só com `security.trust_proxy`. No app, `trustProxy` só do loopback
  (já portado, `arquitetura.md` §2).
- **NC36** Tela de auditoria (`core/controllers/admin.php:1396-1439`; acesso
  em `:36-52`, só administrador global, 403 "Acesso restrito aos
  administradores da plataforma." — `N/Auth.php:553-561`; item "Auditoria"
  com `bi-journal-text` no menu da Administração, `:74`): título "Log de
  auditoria" (`bi-journal-text`); filtro "Todos os módulos", `core`, `admin`
  e os módulos instalados (`Modules::all()`), que envia ao trocar;
  `WHERE a.module = ?` quando há filtro; as **300** últimas por id
  decrescente; colunas Quando (`dd/mm/aaaa hh:mm:ss`), Usuário (nome por
  `LEFT JOIN users`, ou "—"), Módulo (selo com o módulo ou "core"), Ação,
  Entidade (`<entidade> #<id>` aparado de `" #"`) e IP; `details` não
  aparece. Título da aba "Auditoria".
- **NC37** Atividade recente (`core/controllers/admin.php:257,290-306`, na
  Visão geral do administrador global): as **12** últimas; colunas Quando
  (`dd/mm hh:mm`), Usuário, Módulo (selo, "core" quando nulo) e Ação; cartão
  "Atividade recente". A Visão geral é da etapa 3; a consulta, desta.
- **NC38** O que não audita: as notificações (nenhuma ação de NC3–NC14); o
  canal de denúncias (nenhuma ação do denunciante, `arquitetura.md` §3).

### E. Limpeza

- **NC39** Alvos (`N/Cleanup.php:32-87`), na ordem em que rodam:

  | Alvo              | Rótulo                                  | Padrão (dias) | Piso | Tabela e coluna de data           | Condição extra                            |
  | ----------------- | --------------------------------------- | ------------: | ---: | --------------------------------- | ----------------------------------------- |
  | `audit`           | Registros de auditoria                  |           365 |   90 | `audit_log.created_at`            | —                                         |
  | `notifications`   | Notificações já lidas                   |            90 |    7 | `notifications.created_at`        | `read_at IS NOT NULL`                     |
  | `mail_queue`      | Fila de e-mail (enviados e descartados) |            60 |    7 | `mail_queue.created_at`           | `status IN ('sent','failed','cancelled')` |
  | `mail_tests`      | Histórico de testes de e-mail           |            30 |    1 | `mail_tests.created_at`           | —                                         |
  | `login_attempts`  | Tentativas de login                     |            30 |    7 | `login_attempts.attempted_at`     | —                                         |
  | `password_resets` | Pedidos de redefinição de senha         |             7 |    1 | `password_resets.created_at`      | —                                         |
  | `doc_history`     | Histórico de modificações de documentos |     0 (nunca) |  365 | `doc_document_history.created_at` | —                                         |
  | `logs`            | Arquivos de log                         |            60 |    7 | arquivos (NC44)                   | —                                         |
  | `backup_tmp`      | Arquivos temporários de backup          |             2 |    1 | pastas (NC45)                     | —                                         |

  Os textos de ajuda de cada alvo (`detalhe`) são os de `N/Cleanup.php:37-85`
  (para a tela da etapa 3). `cancelled` não existe no `ENUM` de
  `mail_queue.status` (condição morta, sem efeito).

- **NC40** Prazo de cada alvo (`N/Cleanup.php:92-126`): `settings`
  `cleanup.<alvo>_days`, lido com `(int)` do PHP (texto = 0); 0 ou menos =
  não limpar; senão `max(piso, valor)`. Gravar (tela): 0 ou entre o piso e
  3 650.
- **NC41** Ligada? (`N/Cleanup.php:128-131`): `settings` `cleanup.enabled`,
  padrão "1"; só "1" liga. A rotina desligada imprime "[core] limpeza:
  desativada nas configurações" (`cron.php:99-101`).
- **NC42** Execução (`N/Cleanup.php:145-189`): alvo com prazo 0 é pulado; a
  falha de um alvo vai para o log e não impede os outros (o item guarda a
  mensagem); fora da simulação, grava `cleanup.last_run_at` (`AAAA-MM-DD
hh:mm:ss`, São Paulo) e `cleanup.last_run_count` (total) e, com total > 0,
  audita `cleanup.run` (entidade `settings`, sem id, detalhes
  `{"registros":N}`, módulo `core`); devolve o total, os itens (`label`,
  `dias`, `qtd`, `bytes`, `erro` e `pulado`), se foi simulação e o tempo.
- **NC43** Alvos de tabela (`N/Cleanup.php:194-249`): tabela inexistente
  (conferida no `information_schema`) conta 0; condição `<coluna> < NOW() -
INTERVAL <dias> DAY` (relógio do banco, fuso -03:00) mais a extra; conta
  antes; na simulação, devolve a contagem; senão apaga em lotes de **2 000**
  (`DELETE ... LIMIT 2000`) enquanto o lote vier cheio e até **500 000**
  linhas por alvo e rodada, devolvendo as apagadas.
- **NC44** Alvo `logs` (`N/Cleanup.php:252-297`): arquivos `*.log*` de
  `STORAGE_PATH/logs`, `BASE_PATH/logs` e `modules/*/logs` com data de
  modificação anterior ao prazo; o log em uso pelo PHP (o `error_log` do
  bootstrap) é **esvaziado**, os outros apagados (falha ao apagar não conta);
  conta arquivos e bytes. Ver XN13.
- **NC45** Alvo `backup_tmp` (`N/Cleanup.php:300-325`, `N/Backup.php:283-334,360-380`):
  na execução, só pastas `backup-*` e `restore-*` (nunca link) de
  `<pasta de backup>/tmp` cujo arquivo mais recente da árvore seja mais velho
  que o prazo (`dias × 86 400` s); apaga e conta pastas e bytes (pasta que
  não sumiu não conta); na simulação, conta **arquivos soltos** de `tmp/`
  (PDN2). A pasta de backup segue `N/Backup.php:119-200` (`backup.path`, a
  irmã da instalação ou `storage/backups`).
- **NC46** Retenção dos pacotes de backup (`N/Cleanup.php:331-340`, chamada
  pelo `cron.php:93-98` logo depois da limpeza): é do backup (N7, etapa 3).
- **NC47** "Executar agora" (`core/controllers/admin.php:1505-1524`): GET
  simula, POST com CSRF executa; aviso "Simulação — seriam removidos N
  registro(s). <rótulo>: N · ..." ou "Limpeza concluída — removidos N
  registro(s). ..." ("nada fora do prazo" sem itens). Tela da etapa 3; usa a
  mesma trava da rotina (§3.4).

### F. Rotinas (cron)

- **NC48** Ordem do núcleo (`cron.php:55-154`), cada passo protegido sozinho
  (um erro não impede o seguinte): fila de e-mail (NC33) → backup agendado
  (`Backup::runScheduled`, `N/Backup.php:1958-2000`: depois da hora marcada e
  com o último pacote mais velho que 20 h) → limpeza (NC41–NC45) e retenção
  dos pacotes → sonda de exposição (a cada 20 h) → `cron.last_run_at`
  (`AAAA-MM-DD hh:mm:ss`). A limpeza roda **depois** do backup de propósito
  ("o backup do dia é feito antes de qualquer coisa ser apagada",
  `cron.php:81-83`), mas roda mesmo que o backup esteja desligado ou falhe.
- **NC49** Trava (`cron.php:37-53`): `flock` exclusivo e sem espera em
  `STORAGE_PATH/cron.lock` (execução completa) ou `cron-<slug>.lock`
  (`--module=<slug>`); ocupada → "já há um cron em andamento; esta execução
  não faz nada." e código 0.
- **NC50** Módulos (`cron.php:162-277`): o `cron` de cada manifesto num
  subprocesso `php cron.php --module=<slug>`; sem subprocesso, só o
  primeiro, com `cron.sem_isolamento` = os que não rodaram (vazio quando
  todos rodam); nenhum módulo com `cron` e módulos ativos no banco → erro;
  termina com "concluído em <data>".
- **NC51** Agendamento no VPS (`deploy/vps/systemd/unificar-cron.timer`): de
  hora em hora aos :05, `Persistent=true`; backup externo diário às 02:40 com
  até 15 min de atraso aleatório (`unificar-backup.timer`).
- **NC52** Gatilho por URL com token (`cron.php:20-28`): sai (no VPS o Nginx
  já não executa `cron.php`; plano §8.5).

### G. Arquivos (envio e download)

- **NC53** Envio do RH (`modules/rh/app/helpers/Upload.php:122-235`): até
  5 MB (5 242 880 bytes); extensões `pdf, jpg, jpeg, png, doc, docx, xls,
xlsx` (com restrição opcional por chamada); MIME real
  (`finfo`) em `application/pdf`, `image/jpeg`, `image/png`,
  `application/msword`, `.wordprocessingml.document`, `application/vnd.ms-excel`,
  `.spreadsheetml.sheet`; mensagens "Nenhum arquivo enviado.", "Arquivo excede
  o tamanho máximo permitido (5MB).", "Extensão de arquivo não permitida:
  .<ext>", "Tipo de arquivo não permitido: <mime>", "Erro ao mover o
  arquivo. Verifique as permissões do diretório." e as de erro do PHP
  (`:329-339`); nome `<32 hex>_<unix>.<ext>`; subpasta só com
  `[a-z0-9_-]`; subpastas **públicas** `employees`, `photos`,
  `announcements`, `rewards` em `UPLOADS_PATH/rh/<sub>` (token
  `uploads/<sub>/<nome>`), as demais **privadas** em
  `STORAGE_PATH/uploads/rh/<sub>` (token `storage/uploads/<sub>/<nome>`).
- **NC54** Caminho a partir do token do RH (`Upload.php:258-292`): recusa
  `..`; `storage/uploads/<resto>` procura em `STORAGE_PATH/uploads/rh` e
  depois em `UPLOADS_PATH/rh` (arquivos antigos); `uploads/<resto>` (ou sem
  prefixo) só em `UPLOADS_PATH/rh`; o `realpath` tem de cair dentro da raiz;
  privado = token começando com `storage/`.
- **NC55** Download autenticado por tipo (`DownloadController.php:24-153`):
  exige login; `type` e `id` obrigatórios (400 "Requisição inválida."); cada
  tipo com a sua permissão (`document` → `employee_documents.view`;
  `certificate` → `certificates.view`; `expiration` → `expirations.view`;
  `announcement` → `announcements.view` e a regra de leitura do comunicado;
  `resume` → `recruitment.view` ou `talent_pool.view`; `vaccine` →
  `vaccines.view` ou o próprio funcionário; `complaint` → `complaints.view`);
  tipo desconhecido → 400 "Tipo inválido."; sem linha → 404 "Arquivo não
  encontrado."; sem arquivo → 404 "Arquivo não disponível."; audita
  `download` com o tipo e o id **antes** de enviar; envia com o MIME do
  arquivo, `Content-Disposition: inline; filename="<nome>"` (aspas, barra
  invertida, CR e LF trocados por `_`; sem extensão, ganha a do arquivo),
  `nosniff` e `Cache-Control: private, max-age=0, no-cache`.
- **NC56** Envio do chat (`modules/chat/app/helpers/Upload.php:17-80`,
  `config/app.php:12-37`): até 10 MB; arquivo vazio recusado; MIME real
  numa lista fechada e a extensão tem de estar entre as daquele MIME;
  imagem tem de ser decodificável; nome `<32 hex>.<ext>`; pasta
  `UPLOADS_PATH/chat/<sub>`; token `uploads/chat/<sub>/<nome>` (relativo à
  raiz pública); nome original `basename` cortado em 250; `attachments` é
  privada (entrega pelo endpoint do módulo, a quem é do canal); `emojis` e
  `avatars`, públicas.
- **NC57** Envio da manutenção (`modules/manutencao/config.php:27-29,309-375`):
  até 5 MB; MIME real `image/jpeg`, `image/pjpeg`, `image/png`, `image/gif`,
  `image/webp`, `application/pdf`, com a extensão canônica do MIME; a
  extensão declarada também precisa estar na lista; subpasta
  `[a-z0-9_-]`; nome `<AAAAMMDD_hhmmss>_<12 hex>.<ext>`; pasta
  `UPLOADS_PATH/manutencao/<sub>`; token `<sub>/<nome>`; qualquer falha
  devolve nulo, sem mensagem.
- **NC58** Documentos (já portado, `porte-documentos.md` §6): até 50 MiB, MIME
  real pelo libmagic, nome no formato do `uniqid`, pasta
  `UPLOADS_PATH/documentos/hospital_<unidade>`, token = só o nome.
- **NC59** Raízes e tokens, em resumo: a raiz pública `UPLOADS_PATH`
  (`<raiz pública>/uploads`, `core/bootstrap.php:118`) e a privada
  `STORAGE_PATH/uploads` (`core/bootstrap.php:263-290`); o token gravado no
  banco é um **token**, não um caminho, e cada módulo o interpreta a partir
  da sua pasta (tabela em §3.3). O canal de denúncias (`rh_complaints.attachment_path`,
  pasta `complaints/`) fica fora de toda listagem e varredura
  (`Upload.php:46-48`).

### H. Tradutor de endereços antigos

- **NC60** Entrada: a query de um `index.php?...` (o parâmetro `m` escolhe o
  módulo; os demais, a tela) vinda (a) de um link gravado em
  `notifications.link` (NC16: relativo `index.php?`, `/index.php?`, absoluto
  `http(s)://<host>[/<pasta>]/index.php?`, com a barra de `url=` codificada
  ou não, com ou sem fragmento) ou (b) de um endereço antigo pedido ao
  servidor (etapa 11). Query decodificada como o PHP (`application/x-www-form-urlencoded`).
- **NC61** Mapa de Documentos parte 1 ([`porte-documentos.md`](porte-documentos.md),
  §5.3), com os parâmetros traduzidos (`filter` → `filtro`, `status` →
  `status`, `category` → `categoria`, `search` → `busca`, `page` → `pagina`,
  `type=uncontrolled` → `tipo=nao-controlado`, `version` → `versao`, `pdf=1`
  → `imprimir=1`, `version_id` → o segmento da versão):

  | `index.php?m=documentos&...`                                                     | Destino                                                                              |
  | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
  | `url=documents[&filter&status&category&search&page]`                             | `{BASE}/documentos/controlados[?filtro&status&categoria&busca&pagina]`               |
  | `url=documents/uncontrolled[&category&search&page]`                              | `{BASE}/documentos/nao-controlados[?categoria&busca&pagina]`                         |
  | `url=documents/create[&type=uncontrolled]`                                       | `{BASE}/documentos/novo[?tipo=nao-controlado]`                                       |
  | `url=documents/view&id=N`                                                        | `{BASE}/documentos/N`                                                                |
  | `url=documents/edit&id=N`                                                        | `{BASE}/documentos/N/editar`                                                         |
  | `url=documents/print/N[&version=V][&pdf=1]`                                      | `{BASE}/documentos/N/papel[?versao=V][&imprimir=1]`                                  |
  | `url=documents/download&id=N`                                                    | `{BASE}/api/documentos/documentos/N/arquivo`                                         |
  | `url=documents/download-version&id=N&version_id=V`                               | `{BASE}/api/documentos/documentos/N/versoes/V/arquivo`                               |
  | `url=documents/export[&type=uncontrolled]&...`                                   | `{BASE}/api/documentos/controlados/csv` ou `.../nao-controlados/csv`, com os filtros |
  | `url=notifications[&filter]`                                                     | `{BASE}/documentos/notificacoes[?filtro]`                                            |
  | `m=admin&a=module&slug=documentos[&tab=sectors\|categories]`                     | `{BASE}/admin/documentos[/setores\|/categorias]`                                     |
  | `m=admin&a=module&slug=documentos&tab=sector_users&sector=N`                     | `{BASE}/admin/documentos/setores/N/usuarios`                                         |
  | `url=admin`, `url=admin/sectors`, `url=admin/categories`                         | `{BASE}/admin/documentos`, `/setores`, `/categorias`                                 |
  | sem `url`, `url=dashboard`, `url=indicators...`, `url=reports`, `url=profile...` | `{BASE}/documentos` (sem equivalente exato até a etapa 2)                            |

- **NC62** Mapa da Intranet ([`piloto-intranet.md`](piloto-intranet.md),
  §3.6):

  | `index.php?m=intranet&...`                                     | Destino                                                  |
  | -------------------------------------------------------------- | -------------------------------------------------------- |
  | (sem `page`) ou `page=documents[&q&status]`                    | `{BASE}/intranet/documentos[?q&status]`                  |
  | `page=editor[&id=N]`                                           | `{BASE}/intranet/editor[/N]`                             |
  | `page=history&id=N`                                            | `{BASE}/intranet/documentos/N/historico`                 |
  | `page=view&id=N[&v=X]`                                         | `{BASE}/intranet/documentos/N/ver[?v=X]`                 |
  | `page=print&id=N[&v=X]`                                        | `{BASE}/intranet/documentos/N/imprimir[?v=X]`            |
  | `page=preview&id=L`                                            | `{BASE}/intranet/layouts/L/previa`                       |
  | `page=layouts[...]`                                            | `{BASE}/admin/layouts`                                   |
  | `page=public&token=T[&pdf=1]`                                  | `{BASE}/publico/intranet/documento?token=T[&pdf=1]`      |
  | `m=admin&a=layouts` / `layout_form[&id]` / `layout_preview&id` | `{BASE}/admin/layouts`, `/novo` ou `/:id`, `/:id/previa` |

- **NC63** Núcleo desta etapa. O `index.php` despacha `m` vazio e
  `m=auth` para o mesmo `core/controllers/auth.php`, que lê a ação de `a`
  (fid1-02): `m` vazio ou `auth` com `a` vazia ou `portal` (e `index.php`
  sozinho, o `start_url` do manifesto do PHP) → `{BASE}/` (exato);
  `a=notifications` → `{BASE}/notificacoes`; `a=notification_open&id=N` →
  `{BASE}/notificacoes` (sem equivalente exato: abrir é uma ação, XN1);
  outra ação (perfil, segurança, sair...) → nenhum destino (a tela ainda não
  existe no app). `m=admin` com `a` vazia ou `index` (a Visão geral) →
  `{BASE}/admin` (exato); `m=admin&a=audit[&module=X]` →
  `{BASE}/admin/auditoria[?modulo=X]`.
- **NC64** Saída: um caminho **relativo ao próprio domínio**, começando por
  `{BASE}/` (o `BASE_PATH`, hoje `/app`), nunca `//`, nunca esquema, nunca
  barra invertida; números só com dígitos; textos e o token codificados com
  `encodeURIComponent`; mais a marca `exato` (falso quando caiu na página
  inicial do módulo). Padrão sem destino (módulo ainda não portado, link de
  outro host, parâmetro inválido) → **nenhum destino**. Cada porte acrescenta
  os padrões do seu módulo (plano §5).

---

## 3. Superfície nova

### 3.1 API autenticada — `{BASE_PATH}/api/...`

Contexto autenticado (sessão → troca de senha → 401 → CSRF → permissão antes
do corpo). As rotas do núcleo não são de módulo (não há `moduloAtivoExigido`).
`ADMIN_GLOBAL` é um valor novo de `config.perm`, como o `QUALQUER_USUARIO`:
só o administrador global passa, com a recusa "Acesso restrito aos
administradores da plataforma." (NC36). Contratos em `@unificar/shared`, no
namespace `Nucleo` (§8).

| Método | Caminho                            | `config.perm`      | Contrato                                                       | PHP                                                        |
| ------ | ---------------------------------- | ------------------ | -------------------------------------------------------------- | ---------------------------------------------------------- |
| GET    | `/notificacoes/feed?desde=<id>`    | `QUALQUER_USUARIO` | `ConsultaFeed` → `FeedNotificacoes` (não renova a sessão, XN3) | `m=auth&a=notifications_feed`                              |
| GET    | `/notificacoes/contagem`           | `QUALQUER_USUARIO` | → `ContagemNaoLidas` (não renova a sessão)                     | `notifications_count`                                      |
| GET    | `/notificacoes`                    | `QUALQUER_USUARIO` | → `ListaNotificacoesGeral` (as 200 últimas)                    | `notifications`                                            |
| POST   | `/notificacoes/:id/abrir`          | `QUALQUER_USUARIO` | `ParamIdNotificacao` → `AberturaNotificacao`                   | `notification_open`                                        |
| POST   | `/notificacoes/:id/lida`           | `QUALQUER_USUARIO` | `ParamIdNotificacao` → `ContagemNaoLidas`                      | `notifications_read_ajax` com id                           |
| POST   | `/notificacoes/marcar-todas-lidas` | `QUALQUER_USUARIO` | → `ContagemNaoLidas`                                           | `notifications_read_ajax` sem id, `notifications_read_all` |
| GET    | `/admin/auditoria?modulo=&antes=`  | `ADMIN_GLOBAL`     | `FiltroAuditoria` → `PaginaAuditoria`                          | `m=admin&a=audit`                                          |
| GET    | `/admin/auditoria/recentes`        | `ADMIN_GLOBAL`     | → `AtividadeRecente` (12 linhas)                               | Visão geral, atividade recente                             |
| POST   | `/admin/auditoria/:id/ip`          | `ADMIN_GLOBAL`     | `ParamIdAuditoria` → `IpRevelado` (audita, XN10)               | **novo**                                                   |

Respostas de erro: `ErroApi` (404 `nao_encontrado` para notificação ou linha
de outra pessoa ou inexistente; 403 `permissao` com o texto de NC36; 401 do
contexto). As notificações e a abertura **não** auditam (NC38); revelar o IP
audita `audit.ip_revelado` (entidade `audit_log`, id da linha, sem
detalhes, módulo `admin`).

O **download autenticado por tipo** (NC55) não ganha rota nesta etapa: o
serviço de arquivos (§3.3) entrega a função de envio e a regra de tipos, e as
rotas nascem com cada módulo (RH na etapa 6), declarando a permissão do tipo
em `config.perm`. Documentos passa a usar o serviço sem mudar rota nem
comportamento.

### 3.2 Rotas da web — `{BASE_PATH}/...`

| Rota                              | Tela                                                                            | Exige (pelo `/me`)   |
| --------------------------------- | ------------------------------------------------------------------------------- | -------------------- |
| (todas, no Shell)                 | sino no topo (NC12–NC14), substitui o `SinoDosDocumentos`                       | sessão               |
| `/notificacoes`                   | tela geral (NC11): abrir marca como lida e só segue para rota interna (XN1)     | sessão               |
| `/admin/auditoria?modulo=&antes=` | tela de auditoria (NC36), com paginação por cursor (XN11) e IP mascarado (XN10) | administrador global |

O sino segue o padrão das telas do app (TanStack Query, `api.ts`): uma
consulta só, com a chave `['nucleo','notificacoes','feed']`, intervalo
calculado como em NC13 e pausada quando a sessão cai (401 leva ao aviso de
sessão, sem insistir); os módulos leem o mesmo feed por um gancho
(`useFeedDeNotificacoes`), em vez de abrir outro poller (os "ouvintes" de
NC13). O que a SPA precisa e o PHP tem de graça: duas abas (cada uma com o
seu poller, como no PHP; nenhuma grava nada além do "lida"), rede que cai e
volta (o recuo de NC13), outra pessoa no mesmo navegador (as chaves de
consulta são limpas no logout, como já é feito), a primeira resposta depois
de trocar de pessoa não anuncia (NC13).

### 3.3 Serviços do núcleo (funções internas)

`apps/api/src/nucleo/`:

- **`notificacoes.ts`** — `notificar(db, destinatarios, { modulo, tipo,
titulo, mensagem, link })`: um `INSERT` de várias linhas
  numa transação; título de 1 a 190 caracteres, link no **formato antigo**
  (NC16; até 255) ou nulo, tipo até 60, em caracteres contados como a
  coluna utf8mb4 e as funções `mb_*` do PHP contam, pontos de código (um
  emoji conta 1: o `.max()` do zod 4.6 já mede assim; conferido na junção
  da etapa 7a, rv7a-01) — fora disso, erro de programação antes de gravar
  (XN17); **recusa** notificação do canal de denúncias
  (revisão 2, seg2-01: o canal só entra por `notificarCanalDaHora(db, {
hora, notificacoes })`, a gravação da tarefa da hora cheia — só de uma
  hora já encerrada, com `created_at` = a hora cheia; XN29); não
  audita e não loga nada além de contagens. Também `contarNaoLidas`,
  `ultimas`, `feed`, `marcarLida`, `marcarTodas`, `remover` (para as telas de
  módulo, como a de Documentos) e o filtro do canal (XN4).
- **`tradutor.ts`** — `traduzirEnderecoAntigo(query, { basePath })` e
  `destinoDoLink(link, { appUrl, basePath })` (NC60–NC64), puras, sem banco.
  Os mapas por módulo moram em `modulos/<slug>/enderecosAntigos.ts` e são
  registrados pelo `defineModule` (campo novo `enderecosAntigos`); os do
  núcleo, em `nucleo/tradutor.ts`.
- **`email/`** — `config.ts` (NC17–NC19: `settings` por cima da camada de
  arquivo, que no Node é o `webapp.env` `MAIL_*`), `smtp.ts` (NC20–NC23, com
  `node:net`/`node:tls`; nos testes, aceita um `ca` próprio por parâmetro,
  nunca por configuração), `mensagem.ts` (NC23–NC25), `casca.ts` (NC27,
  NC28), `segredo.ts` (NC29, `node:crypto`), `fila.ts` (NC30–NC32). Nenhuma
  função loga destinatário, assunto ou corpo: só ids, códigos e contagens.
- **`arquivos/`** — tirado de `modulos/documentos/arquivos.ts`, sem mudar o
  comportamento de Documentos: leitura do multipart em fluxo com teto de
  arquivo e de pedido, temporário na própria pasta de destino, MIME real
  (`wasmagic`, os mesmos 7 MiB), validação de extensão e MIME por **perfil**
  (Documentos, RH, chat, manutenção: NC53–NC58), nome por perfil, gravação
  atômica (`link` + `unlink`), apagar sem erro, envio com
  `createReadStream`, `Content-Disposition` seguro (RFC 6266, X8 de
  Documentos), `nosniff`, `Content-Security-Policy: default-src 'none';
sandbox` e `no-store`. **Raízes e tokens**:

  | Perfil     | Raiz física                                 | Token no banco                  | Leitura do token                                                         |
  | ---------- | ------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------ |
  | Documentos | `UPLOADS_DIR/documentos/hospital_<unidade>` | só o nome (`^[A-Za-z0-9_.-]+$`) | a pasta da unidade da sessão                                             |
  | RH público | `UPLOADS_DIR/rh/<sub>`                      | `uploads/<sub>/<nome>`          | `UPLOADS_DIR/rh/<resto>`                                                 |
  | RH privado | `STORAGE_DIR/uploads/rh/<sub>`              | `storage/uploads/<sub>/<nome>`  | `STORAGE_DIR/uploads/rh/<resto>`, depois `UPLOADS_DIR/rh/<resto>` (NC54) |
  | Chat       | `UPLOADS_DIR/chat/<sub>`                    | `uploads/chat/<sub>/<nome>`     | `UPLOADS_DIR/<resto depois de "uploads/">`                               |
  | Manutenção | `UPLOADS_DIR/manutencao/<sub>`              | `<sub>/<nome>`                  | `UPLOADS_DIR/manutencao/<token>`                                         |

  Toda leitura recusa `..`, NUL e caminho absoluto, e exige o `realpath`
  dentro da raiz do perfil. O perfil do RH privado nunca enumera nem lê a
  subpasta `complaints/` fora da rota da comissão (etapa 6), e nenhuma
  função desta etapa audita ou loga o nome original do arquivo. Tetos por
  rota, como configuração do perfil: Documentos 50 MiB (pedido 55 MiB), RH
  5 MB, manutenção 5 MB, chat 10 MB.

- **`tarefas/`** — o executor (§3.4), as tarefas do núcleo (`fila-email`,
  `limpeza`) e a leitura do comprovante do backup (§4.2).

### 3.4 Comandos das tarefas

O build da API passa a gerar, além de `dist/index.js`, o **`dist/tarefas.js`**
(segunda entrada do `scripts/build.mjs`, com o mesmo `.env` da API):

```bash
node dist/tarefas.js --listar            # JSON: nome, agenda e origem de cada tarefa
node dist/tarefas.js <nome>              # executa uma tarefa
node dist/tarefas.js limpeza --simular   # só conta (a "Simulação" do PHP)
```

- **Registro**: as tarefas do núcleo (`fila-email`, `limpeza`) e as do
  `jobs` de cada `defineModule` (contrato ampliado: `{ nome, agenda,
executar(contexto) }`, nome `^[a-z][a-z0-9-]{0,39}$`, prefixado pelo slug
  do módulo, por exemplo `documentos-vencimentos`). Nome repetido ou fora do
  padrão: o comando recusa subir. `agenda` é a expressão `OnCalendar` do
  systemd (fuso do servidor, São Paulo), lida pelo `provisionar.sh` na etapa
  11 para escrever um timer por tarefa.
- **Executor único**: antes de tudo, lê `settings` `cron.executor` (sem
  nenhum espaço ASCII, em qualquer posição, e em minúsculas — a mesma regra
  do deploy, `Nucleo.executorNormalizado` e `executor_normalizado` do
  `deploy/vps/lib/comum.sh`; seg1-08); diferente de `node` (inclusive
  ausente) → imprime
  "executor é o PHP (cron.executor); nada a fazer" e sai com 0, sem gravar
  nada. Do lado do PHP, a trava do dia D é o `ACCOUNT LOCK` (plano §8.5).
- **Trava**: numa conexão própria do pool,
  `GET_LOCK('unificar:tarefa:<nome>:<7 primeiros hex do MD5(DATABASE())>', 0)`
  — o `GET_LOCK` vale para o servidor MariaDB inteiro, e o nome leva o banco
  para que duas instalações no mesmo servidor não se bloqueiem (carga1-06; a
  regra do `EmployeeAccess.php` do RH); devolveu 0 → "já há uma execução de <nome> em andamento; esta não faz
  nada." e sai com 0; `RELEASE_LOCK` no fim (e a conexão é devolvida em
  qualquer saída). O "Processar agora" e o "Executar agora" das telas da
  etapa 3 pegam a mesma trava (ocupada → 409 com o mesmo texto).
- **Códigos de saída**: 0 = executou, ou não era a vez (executor, trava); 1
  = falhou (erro não tratado; a linha de log leva só a classe do erro e o
  código do banco, nunca a mensagem com valores); 2 = uso inválido (tarefa
  desconhecida, opção desconhecida); 3 = recusada (a limpeza sem o
  comprovante do backup do dia, §4.2). 1 e 3 deixam a unit em `failed`
  (aparece no `systemctl --failed` e no ping de monitoramento).
- **Tarefas desta etapa**:

  | Tarefa       | O que faz                                                                  | Agenda (proposta)      |
  | ------------ | -------------------------------------------------------------------------- | ---------------------- |
  | `fila-email` | NC31 com limite 300; espera de 60 min entre as tentativas (XN31)           | `*:0/5` (a cada 5 min) |
  | `limpeza`    | NC40–NC45 (com `cleanup.enabled`), exigindo o comprovante do backup do dia | `*-*-* 04:20` (diária) |

### 3.5 Registro de execução

Sem tabela nova (quando esta etapa foi escrita, o esquema não mudava até o fim
do prazo de retorno e o Node não tinha DDL; desde 23/12/2026 não há prazo de
retorno, mas a chave de `settings` funciona e fica): cada execução que passou
pelo executor e pela trava grava
**uma** chave de `settings` e **uma** linha no journal. O PHP ignora a chave;
o checkup do Node (etapa 3) a lê. O `--simular` só imprime a linha, com as
contagens, e não grava a chave: o registro é sempre o da última execução de
verdade, o que o `smoke-test --tarefas`, o checkup e o diagnóstico da fila
leem (achado ver2-carga-02: um "ok" simulado escondia uma fila retida, até
a próxima rodada, ou uma limpeza recusada, até o dia seguinte).

- `settings` `tarefas.<nome>.ultima_execucao` = JSON:

  ```json
  {
    "tarefa": "fila-email",
    "inicio": "2026-12-12 04:20:01",
    "fim": "2026-12-12 04:20:03",
    "duracaoMs": 1834,
    "situacao": "ok",
    "motivo": null,
    "contagens": { "enviados": 3, "falhas": 0, "reagendados": 1, "retidos": 0 },
    "versao": "8c3c5f3"
  }
  ```

  `situacao` ∈ `ok`, `falha`, `recusada`; `motivo` ∈ `null`,
  `sem_backup_do_dia`, `erro`; `contagens` só com números (limpeza:
  `{ "total": N, "porAlvo": { "audit": N, ... }, "pulados": ["doc_history"],
"comErro": ["logs"] }` — nomes de alvo, nunca a mensagem do erro). Datas no
  formato do banco, em -03:00. A `falha` vem do erro que escapa da tarefa
  (sem contagens) ou, desde a revisão 2 da Manutenção parte (b) (carga2-04,
  `porte-manutencao.md` §18.18), da própria tarefa, que terminou o que pôde
  e devolve `{ situacao: 'falha', motivo: 'erro', contagens }` (a
  `manutencao-rotina` com os passos em `comErro`): nos dois casos o comando
  sai com 1 e o `OnFailure=` da unit avisa.

- Journal: `tarefa=<nome> situacao=<...> duracao_ms=<n> <chave>=<n> ...`
  (só nomes fixos e números).
- A limpeza grava também, como o PHP, `cleanup.last_run_at` e
  `cleanup.last_run_count` e a auditoria `cleanup.run` (NC42), para a tela de
  Configurações (etapa 3) e, no desenho anterior, para um retorno ao PHP.
- O Node não grava `cron.last_run_at` nem `cron.sem_isolamento` (são do
  `cron.php`; na contingência R2 o PHP volta sobre o retrato e o `cron.php`
  as grava de novo).

### 3.6 Configuração nova (`config.ts`, `.env.example`, sem segredo)

| Variável                                                                                                                                                                        | Padrão                    | Para quê                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_KEY`                                                                                                                                                                       | (obrigatória para cifrar) | o valor **exato** da `app.key` do `config.php` (NC29); vazio = `app.key` ausente (`sem-chave`), e em produção a fila-email recusa vazio (saída 3, `sem_app_key`; XN22) |
| `STORAGE_DIR`                                                                                                                                                                   | vazio                     | `STORAGE_PATH` do PHP: raiz privada `storage/uploads` (NC59)                                                                                                           |
| `MAIL_ENABLED`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_ENCRYPTION`, `MAIL_USER`, `MAIL_PASS`, `MAIL_FROM`, `MAIL_FROM_NAME`, `MAIL_REPLY_TO`, `MAIL_EHLO`, `MAIL_TIMEOUT`, `MAIL_LOCK` | vazios                    | a camada "arquivo" de NC17 (o bloco `mail` do `config.php`); `MAIL_PASS` só no `webapp.env` do servidor, nunca em modelo                                               |
| `BACKUP_COMPROVANTE`                                                                                                                                                            | vazio                     | arquivo que o backup do dia escreve ao terminar bem (§4.2); vazio = a limpeza não apaga                                                                                |
| `LIMPEZA_EXIGE_BACKUP`                                                                                                                                                          | `1`                       | `0` só em desenvolvimento e testes                                                                                                                                     |
| `BACKUP_DIR`                                                                                                                                                                    | vazio                     | pasta dos pacotes do backup interno (NC45, `tmp/` dentro dela); vazio = alvo `backup_tmp` pulado                                                                       |
| `LIMPEZA_LOGS_DIRS`                                                                                                                                                             | vazio                     | pastas do alvo `logs`, separadas por `:` (XN13); vazio = alvo pulado                                                                                                   |
| `TAREFAS_FILA_LIMITE`                                                                                                                                                           | `300`                     | mensagens por rodada da `fila-email` (1..1000)                                                                                                                         |

Os nomes `MAIL_*` repetem as chaves do `config.php` (decisão do dono, plano
§10 item 13: se ficar só a tela, as variáveis ficam vazias).

### 3.7 Onde mora o código

- `packages/shared/src/nucleo/` — contratos e mensagens (§8).
- `packages/db/src/schema/nucleo.ts` — `mail_queue`, `mail_tests`,
  `password_resets` (§9).
- `apps/api/src/nucleo/` — os serviços de §3.3; `apps/api/src/rotas/notificacoes.ts`
  e `rotas/auditoria.ts`; `apps/api/src/tarefas.ts` (entrada do comando).
- `apps/web/src/componentes/Sino.tsx` (+ `useFeedDeNotificacoes`),
  `apps/web/src/paginas/Notificacoes.tsx`,
  `apps/web/src/paginas/admin/Auditoria.tsx`.

### 3.8 Privilégios do banco planejados (para a etapa 11)

Nenhum privilégio novo entra agora (as rotas ainda não existem): as três
tabelas novas do schema entram em `deploy/vps/mariadb/webapp-privilegios.txt`
com `-`. Quando as rotas e as tarefas existirem: `notifications` ganha
`INSERT(user_id,module,type,title,message,link,created_at)` e
`SELECT(link)` (o tradutor lê o link); `audit_log` ganha
`SELECT(id,user_id,module,action,entity,entity_id,ip_address,created_at)` —
**sem** `details`, que o Node nunca lê — e `DELETE` (limpeza); `mail_queue`
`SELECT, INSERT, UPDATE, DELETE`; `mail_tests` `DELETE` (limpeza) e, na
etapa 3, `SELECT, INSERT, UPDATE`; `password_resets` `DELETE` (e, na etapa
3, o que a recuperação de senha pede); `login_attempts` já tem `DELETE`;
`doc_document_history` `DELETE` (só se o prazo deixar de ser "nunca");
`settings` `INSERT, UPDATE(setting_value)` (registro de execução, marcas da
limpeza). O levantamento definitivo é o único da etapa 11, pelo e2e inteiro.

**Etapa Deploy (12/12/2026):** os privilégios entraram, por coluna, com
diferenças do que está acima (`settings` só pela visão
`unificar_webapp_configuracoes`, `doc_document_history` sem DELETE,
`mail_tests` e `password_resets` só `created_at`) — §14.2.

**Revisão, rodada 1 (22/12/2026, seg1-06):** `audit_log` e `mail_queue`
ficaram **sem DELETE direto** (a limpeza apaga pelas visões
`unificar_webapp_auditoria_vencida` e `unificar_webapp_fila_vencida`, que só
enxergam o que passou do piso do alvo) e o INSERT da auditoria ficou por
coluna, sem `id` e sem `created_at` — §16.

**Revisão, rodada 2 (22/12/2026):** o INSERT de `mail_queue` também ficou
por coluna, sem `id` e sem `created_at` (seg2-02), e
`doc_document_history` ganhou a visão `unificar_webapp_historico_doc_vencido`
(SELECT e DELETE, piso de 365 dias), pela qual a limpeza apaga quando a
tela grava um prazo para o histórico (fid2-02) — §17.

**Correção das correções (23/12/2026, vc-seg-03):** as três visões da
limpeza deixaram o piso fixo: cada uma lê o prazo **gravado** em `settings`
(`cleanup.audit_days`, `cleanup.mail_queue_days`,
`cleanup.doc_history_days`), com o padrão e o piso do `Cleanup::dias` do
PHP, e não enxerga nada com o prazo 0 ("nunca", o padrão do histórico) —
§18.

---

## 4. Decisões desta etapa

### 4.1 Cadência

Seguindo o plano (§4.2 e §10 item 11): a **fila** a cada 5 minutos, com até
300 mensagens por rodada (o PHP mandava até 300 por hora; a reserva por
bilhete e por linha, NC31, já impede duas rodadas de mandar a mesma
mensagem); a **limpeza** uma vez por dia, às 04:20, depois do backup externo
das 02:40 (até 02:55 com o atraso aleatório: sobra 1 h 25 para o backup
terminar, e a limpeza confere o comprovante em vez de confiar no horário,
§4.2). As rotinas dos módulos continuam de hora em hora
quando chegarem (mantêm as deduplicações de 24 h e de 7 dias).

**Espera entre as tentativas** (decisão do dono, 23/12/2026; XN31, §21): a
fila continua a cada 5 min e a 1ª tentativa de uma mensagem sai na primeira
rodada, mas, depois de uma falha que gasta tentativa, a próxima só vem
passados 60 min (`Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos`): as 3
tentativas cobrem cerca de 2 h, como o cron de hora em hora do PHP, e uma
queda curta do servidor de e-mail não vira falha definitiva.

### 4.2 Como a limpeza confere o backup do dia (enquanto a N7 não sai)

O `cron.php` garantia a ordem por estar num processo só (NC48); com um
timer por tarefa, a ordem deixa de ser garantida e um `After=` entre units de
timers diferentes não encadeia nada. Decisão: a tarefa `limpeza` só apaga
diante de um **comprovante** do backup do dia.

- O backup externo (`deploy/vps/backup.sh`, root) passa a escrever, ao
  terminar bem, um arquivo de comprovante (`BACKUP_COMPROVANTE`, por exemplo
  `/var/lib/unificar/backup-ultimo.json`, modo 0644) com a hora de término e o
  id curto do snapshot — nada além disso:
  `{"fim":"2026-12-12 02:58:00","snapshot":"a1b2c3d4"}` (contrato
  `Nucleo.ComprovanteBackup`; mudança do `deploy/vps`, feita na construção
  desta etapa).
- A limpeza lê o comprovante: término **no mesmo dia** (São Paulo) e há
  menos de 24 h → apaga. Ausente, ilegível, de outro dia ou no futuro → roda
  **só a simulação**, grava o registro com `situacao = "recusada"`, `motivo =
"sem_backup_do_dia"` e as contagens simuladas, e sai com 3 (XN12).
- Quando a decisão N7 sair (etapa 3), o comprovante passa a ser o do backup
  oficial (o interno portado, se for o caso), sem mudar a regra.
- `LIMPEZA_EXIGE_BACKUP=0` existe só para desenvolvimento e testes (a API
  recusa subir com `0` em produção, como o `PDF_SEM_SANDBOX`).

### 4.3 Tela de auditoria: quem vê o IP

A tela continua só do administrador global (NC36). Decisão (plano §10, item
do N6): o IP aparece **mascarado** na lista (IPv4 com o último octeto como
`x`, `10.0.0.x`; IPv6 com os 4 primeiros grupos e `::x`; vazio como "—"); o
IP completo de uma linha só aparece por uma ação explícita ("Mostrar IP"),
que é um POST com CSRF e **audita** quem viu (`audit.ip_revelado`). O IP
completo continua no banco, como hoje. Se o dono preferir restringir por
permissão, falta uma chave no catálogo, que hoje vem dos `module.php` (plano
§6 item 20): fica registrado como alternativa.

### 4.4 Paginação da auditoria

Por cursor (`antes=<id>`, 50 por página, `ORDER BY id DESC`), em vez das 300
fixas: anda pela tabela inteira sem `OFFSET` (o índice de `module` já leva o
id) e com teto por página. A primeira página mostra as 50 mais recentes; o
botão "Mais antigos" pede a seguinte (XN11).

### 4.5 SMTP de teste

Nos testes, **nunca** um SMTP real. Um servidor SMTP falso escrito no apoio
dos testes (`apps/api/test/apoio/smtpFalso.ts`, sobre `node:net` e
`node:tls`, sem dependência nova): escuta só em `127.0.0.1`, numa porta
livre, guarda as mensagens em memória e é **roteirizado** por teste —
saudação errada, EHLO recusado, sem STARTTLS, TLS com certificado não
confiável, AUTH ausente, só PLAIN, LOGIN recusado, MAIL/RCPT/DATA recusados,
resposta de várias linhas, silêncio até estourar o tempo, conexão derrubada
depois do 250 do DATA. O certificado de teste é gerado na hora pelo
`openssl` do sistema numa pasta temporária (o PHP o aceita com
`-d openssl.cafile=<ca>`; o Node, com o `ca` passado por parâmetro ao
cliente). O mesmo servidor atende o PHP e o Node nos diferenciais (o mesmo
roteiro, as mesmas respostas). No VPS de testes, o Mailpit em
`127.0.0.1:1025` do plano (§4.1) continua sendo o destino.

### 4.6 Sino e sessão

O feed e a contagem **não renovam** a sessão (XN3): uma aba esquecida num
computador de setor não mantém a sessão viva para sempre (no PHP, o pedido do
sino a cada 5 s atualizava a última atividade). As outras rotas continuam
renovando, como hoje.

### 4.7 Denúncias no sino

A regra do plano ("hora truncada, sem anúncio em tempo real, nunca quem
denunciou") vira três coisas no app: (1) a gravação do Node põe a hora já
truncada no `INSERT` (XN16; desde a revisão 2, só pela tarefa da hora
cheia — abaixo); (2) a
contagem, a lista, o feed e a tela geral só mostram uma notificação do canal
a partir da **hora cheia seguinte** à gravada (gravada 14:00 por uma denúncia
das 14:37 → aparece às 15:00), e o feed nunca a põe em `novas` (sem aviso de
canto) (XN4); (3) nada do denunciante entra em lugar nenhum (o `notificar`
não recebe usuário de origem; nenhuma auditoria; nenhum log). Uma notificação
é "do canal" quando `module = 'rh'` e o link começa por
`index.php?m=rh&page=complaints` — o formato que o PHP grava (NC15) e que o
porte do RH grava igual. Desde 23/12/2026 não há prazo de retorno: se o porte
do RH (etapa 6), ou uma mudança do núcleo, passar a gravar a rota nova nesse
link, o contrato `LinkFormatoAntigo`, o sino, a régua do canal
(`LINK_DO_CANAL`, XN4 `criterioDoCanal`/`DO_CANAL`, `ehNotificacaoDoCanal`) e
os testes do anonimato mudam no mesmo commit, e as notificações já gravadas
continuam reconhecidas pelo formato antigo (plano, §4.3).

**Revisão, rodada 1 (seg1-01 e seg1-02; XN21).** A hora truncada não
bastava. (1) O **id** do banco (o `AUTO_INCREMENT` de `notifications`) punha
a notificação do canal entre as comuns da mesma pessoa, gravadas com o
segundo exato, e a janela caía de uma hora para alguns segundos. Agora um
item do canal sai com um **id opaco**: negativo,
`-(HMAC-SHA256(chave, 'notificacao-do-canal' ‖ usuário ‖ id))` nos 48
primeiros bits, com a chave derivada do `SESSION_SECRET` — só vale para a
própria pessoa; `abrir` e `marcar como lida` o resolvem comparando o HMAC
das linhas do canal visíveis para ela, e o id do banco responde 404. O
`ultimoId` do feed e as `novas` contam só notificações comuns. (2) Linha do
canal com o **segundo exato** (gravada pelo PHP antes de 10/12/2026, ou
cujo `UPDATE` de truncar não pegou) saía com hora e minuto: agora a hora é
truncada **também na leitura**, e a lista é ordenada pela hora mostrada (o
id só desempata), para que a posição não denuncie o minuto. Para limpar as
linhas antigas no banco, sem mudar o esquema, a consulta opcional fica em
§16.6.

**Revisão, rodada 2 (seg2-01; XN29).** O id opaco não bastava: o
`AUTO_INCREMENT` de `notifications` é um só para todas as pessoas, e a linha
do canal deixava um **buraco** na sequência dos ids das notificações comuns
da mesma pessoa (gravadas com o segundo exato). Entre a comum anterior e a
seguinte, o buraco situava a denúncia em segundos — o mesmo que o id do
banco dava antes. Esconder o id na leitura não resolve: a gravação no meio
da hora já denuncia. A decisão desta rodada é **não gravar no meio da
hora**: no Node, `notificar` recusa notificação do canal (o contrato
`NotificacaoNova` a rejeita), e o canal só entra por
`notificarCanalDaHora`, a primitiva da **tarefa da hora cheia**: grava as
notificações de uma hora **já encerrada** (a hora em curso é recusada),
todas com `created_at` = aquela hora cheia, já visíveis. Gravadas depois
que a hora acabou, os ids delas ficam depois de todas as comuns da hora
inteira, e o buraco só diz "nesta hora", o que a hora truncada já diz. Até
o porte do RH (etapa 6), quem grava o canal é o PHP, na hora da denúncia;
essas linhas continuam escondidas até a hora cheia seguinte (XN4) e saem
com o id opaco (XN21). O porte do RH8 grava pelo `notificarCanalDaHora`
(`docs/migracao-total.md`, RH8).

**Correção das correções (vc-seg-02).** O critério "do canal" é um só, o do
SQL (`criterioDoCanal` em `nucleo/notificacoes.ts`), com a colação das
colunas (`utf8mb4_unicode_ci`): sem diferenciar maiúsculas, acentos e
formas largas, e com os espaços do fim ignorados. Antes, o filtro da
contagem (SQL) e o do feed, da tela geral e do `notificar` (JavaScript,
exato) discordavam: uma linha gravada com `m=RH&page=Complaints` ficava
fora da contagem, mas saía no feed e na tela geral com o id do banco, o
segundo exato e o aviso de canto, e o `notificar` a aceitava. Agora a
lista, o feed e a tela geral recebem o `doCanal` calculado pelo banco, e o
`notificar` pergunta ao banco, com o mesmo critério, antes do `INSERT`
(nada é gravado e nenhum `AUTO_INCREMENT` é gasto). O
`ehNotificacaoDoCanal` do pacote compartilhado (o do contrato
`NotificacaoNova`) passou a ignorar maiúsculas ASCII e espaços no fim do
módulo, como primeira barreira; a autoridade para as linhas gravadas é o
SQL.

---

## 5. Divergências deliberadas

| #    | PHP                                                                                                                                                                                                                                                                                                                                              | App novo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Por quê                                                                                                                                                                                                                                                                                                                                                                                            |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XN1  | Abrir redireciona para qualquer link gravado, inclusive `http(s)://` de outro host (PDN8)                                                                                                                                                                                                                                                        | Abrir marca como lida e devolve o destino traduzido (NC64); a tela segue só para rota interna; sem destino, fica na tela geral com o aviso "Esta notificação não tem um endereço no sistema."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Segurança: redirecionamento aberto a partir de dado gravado                                                                                                                                                                                                                                                                                                                                        |
| XN2  | "Marcar todas como lidas" por GET, voltando ao `Referer` (PDN7)                                                                                                                                                                                                                                                                                  | POST com CSRF; a tela continua onde estava                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Segurança: CSRF por link e redirecionamento pelo `Referer`                                                                                                                                                                                                                                                                                                                                         |
| XN3  | O sino a cada 5 s renova a sessão (a última atividade): aba aberta nunca expira por inatividade (PDN9)                                                                                                                                                                                                                                           | Feed e contagem não renovam o prazo de inatividade (8 h); o teto absoluto de 12 h continua                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Segurança: computadores de setor usados por várias pessoas                                                                                                                                                                                                                                                                                                                                         |
| XN4  | Notificação do canal de denúncias contada e anunciada em segundos                                                                                                                                                                                                                                                                                | Entregue (contagem, lista, feed, tela geral) só a partir da hora cheia seguinte à gravada e nunca anunciada (§4.7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | LGPD e anonimato: o segundo do aviso diria a hora da denúncia, que a hora truncada esconde                                                                                                                                                                                                                                                                                                         |
| XN5  | O feed manda ao navegador o link cru gravado                                                                                                                                                                                                                                                                                                     | O feed manda o destino traduzido (ou nenhum); o link cru não sai do servidor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Segurança e técnica: links absolutos antigos e de outro host não chegam à tela; a tradução é feita num lugar só                                                                                                                                                                                                                                                                                    |
| XN6  | "SMTP falhou [código]: <mensagem do servidor>" no log, com o endereço do destinatário (PDN6; corrigido no PHP em `ca279a5`, que passou a gravar só o código)                                                                                                                                                                                     | Log com o id da mensagem na fila e o código; a mensagem completa continua só em `mail_queue.last_error` (que já guarda o destinatário)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | LGPD: log sem e-mail de pessoa                                                                                                                                                                                                                                                                                                                                                                     |
| XN7  | Sem servidor, cai para a função `mail()` do PHP (no VPS falha: `FUNCAO_MAIL`, retida). Com servidor e `fallback_mail = '1'` ("sempre"), **toda** falha do SMTP — inclusive o 550 de um destinatário recusado — cai no `mail()`, que no VPS falha: a linha fica retida como `FUNCAO_MAIL` para sempre, sem gastar tentativa, e o código real some | Sem servidor, `SEM_SERVIDOR` (retida, sem gastar tentativa). `fallback_mail` é lido e ignorado: com servidor, a falha do SMTP fica com o código real e gasta tentativa — o que o PHP faz no padrão `auto`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Impossibilidade técnica: o Node não tem `mail()` nem MTA local (unit com `NoNewPrivileges`). Com `fallback_mail = '1'` o efeito na fila **não** é o mesmo (fid1-01): o app segue o padrão do PHP e deixa o erro visível, em vez de reter tudo atrás de um `FUNCAO_MAIL` que esconde a causa; caso fixado em `diferencial/nucleo-fila.test.ts`                                                      |
| XN8  | Os valores de `mail.layout.*` entram crus no `style=` e no rodapé (só a tela os normaliza ao gravar)                                                                                                                                                                                                                                             | Normalizados de novo na leitura (NC28: cores, números, fonte; nota e extra pelo sanitizador já portado)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Segurança: um valor gravado fora da tela (restauração, SQL) não injeta CSS ou HTML em todo e-mail; para tudo o que a tela de Layout grava, a saída é a mesma. A primária herdada da marca (`brand.primary`, gravada pela tela de Aparência) é normalizada do mesmo jeito: na forma curta (`#c00`) sai expandida (`#cc0000`) — a mesma cor, bytes diferentes (fid1-03, fid2-04, refutados por isso) |
| XN9  | A casca usa a marca da unidade da sessão de quem dispara (o "Processar agora" pela web); na fila do cron, a do portal                                                                                                                                                                                                                            | Sempre a marca do portal (unidade 0): a fila só é processada pela tarefa e pelo botão, que não pertencem a uma unidade                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Técnica: o processamento não é de uma pessoa; no caminho normal (o cron) a saída é a mesma                                                                                                                                                                                                                                                                                                         |
| XN10 | IP completo na tela de auditoria para todo administrador global                                                                                                                                                                                                                                                                                  | IP mascarado na lista; o completo por ação explícita, auditada (§4.3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | LGPD (necessidade) e segurança; decisão do dono pendente (plano §3.5, N6)                                                                                                                                                                                                                                                                                                                          |
| XN11 | As 300 últimas, sem paginação                                                                                                                                                                                                                                                                                                                    | 50 por página, por cursor, até o começo da tabela                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Técnica: teto explícito por pedido e acesso ao histórico inteiro                                                                                                                                                                                                                                                                                                                                   |
| XN12 | A limpeza roda depois do backup, mas roda mesmo sem backup (desligado ou falho)                                                                                                                                                                                                                                                                  | A limpeza só apaga com o comprovante do backup do dia; sem ele, só simula, registra "recusada" e sai com 3 (§4.2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Perda de dado: com um timer por tarefa a ordem não é garantida, e apagar auditoria sem cópia do dia é irreversível                                                                                                                                                                                                                                                                                 |
| XN13 | Alvo `logs` nas pastas do PHP (`storage/logs`, `logs`, `modules/*/logs`), esvaziando o log em uso                                                                                                                                                                                                                                                | As pastas vêm de `LIMPEZA_LOGS_DIRS`; vazio = pulado; o `php_errors.log` é esvaziado, não apagado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Impossibilidade técnica: os logs do Node vão para o journald (retenção do systemd), e a unit não grava em `storage/logs` (`ProtectSystem=strict`)                                                                                                                                                                                                                                                  |
| XN14 | Trava por `flock` em `storage/cron.lock`                                                                                                                                                                                                                                                                                                         | `GET_LOCK('unificar:tarefa:<nome>:<md5 do banco, 7>', 0)` no MariaDB, por tarefa (o nome leva o banco: carga1-06)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Técnica: vale entre processos (tarefa e botão da tela) sem pasta gravável comum; o banco no nome porque o `GET_LOCK` vale para o servidor inteiro                                                                                                                                                                                                                                                  |
| XN15 | Quem roda é quem tem o timer ligado                                                                                                                                                                                                                                                                                                              | `settings` `cron.executor` decide; os comandos do Node só rodam com `node` — lido sem espaço ASCII e em minúsculas, a mesma regra no deploy (seg1-08)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Técnica: executor único na virada e no retorno (plano §8.5)                                                                                                                                                                                                                                                                                                                                        |
| XN16 | Notificação do canal gravada com o segundo exato e truncada por um `UPDATE` em até 1 minuto                                                                                                                                                                                                                                                      | Hora já truncada no próprio `INSERT`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | LGPD: não existe instante em que o segundo exato esteja gravado; o valor final é o mesmo                                                                                                                                                                                                                                                                                                           |
| XN17 | Uma notificação por `INSERT`, sem conferir tamanhos (título acima de 190 derruba o pedido no meio do laço, NC2)                                                                                                                                                                                                                                  | Um `INSERT` de várias linhas numa transação, com título, tipo e link conferidos antes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Técnica: todos ou nenhum; o erro aparece no teste do módulo, não em produção                                                                                                                                                                                                                                                                                                                       |
| XN18 | Cada módulo com o seu `Content-Disposition` (o RH com `inline` e o nome só com `_` no lugar de aspas)                                                                                                                                                                                                                                            | O envio comum usa o nome seguro de Documentos (RFC 6266, X8), `nosniff`, CSP `sandbox` e `no-store`; `inline` ou `attachment` por perfil                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Segurança e técnica (X8 de `porte-documentos.md`): o Node recusa cabeçalho fora do Latin-1                                                                                                                                                                                                                                                                                                         |
| XN19 | Execução registrada na saída do cron e em `cron.last_run_at`                                                                                                                                                                                                                                                                                     | Registro por tarefa em `settings` e no journal, sem dado pessoal (§3.5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Técnica: um timer por tarefa; LGPD (journal só com números)                                                                                                                                                                                                                                                                                                                                        |
| XN20 | Partes da mensagem em `8bit`, sem limite de linha; a casca sozinha já passa de 998 bytes numa linha (PDN11)                                                                                                                                                                                                                                      | Partes em `quoted-printable` (linhas de até 76 caracteres); o cliente de e-mail mostra o mesmo texto                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Técnica: o limite de linha do SMTP (RFC 5321 §4.5.3.1.6); servidor no caminho recusa ou quebra a linha no meio de um endereço ou de uma letra                                                                                                                                                                                                                                                      |
| XN21 | Notificação do canal de denúncias com o id do banco no feed e na tela geral; linha antiga com o segundo exato sai com o segundo (PDN15)                                                                                                                                                                                                          | Item do canal com id opaco (HMAC, negativo, só da pessoa), fora do `ultimoId` e das `novas`; hora truncada também na leitura e a lista ordenada pela hora mostrada (§4.7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | LGPD e anonimato: nem o id nem a posição na lista situam a denúncia abaixo da hora (seg1-01, seg1-02)                                                                                                                                                                                                                                                                                              |
| XN22 | `app.key` ausente → `sem-chave`; presente e vazia (ou `null`) → a chave vazia (`sha256('mail.secret\|')`)                                                                                                                                                                                                                                        | `APP_KEY` vazio = `sem-chave` (ausente); a chave vazia não tem representação. Em produção a fila-email recusa `APP_KEY` vazio (saída 3, `sem_app_key`) e o `provisionar.sh` avisa a `app.key` vazia (fid1-04). A mesma regra vale para as `MAIL_*`: vazio = ausente (§12.2); o único caso que muda é um `config.php` com `'from' => ''`, em que o PHP já recusa todo e-mail (`ENDERECO_INVALIDO`) e o Node usa o padrão (fid2-03, refutado por isso)                                                                                                                                                                                                                                                                                   | Técnica: o ambiente não distingue variável ausente de vazia; recusar evita a fila retida calada com as senhas ilegíveis                                                                                                                                                                                                                                                                            |
| XN23 | O laço de leitura da resposta SMTP não confere o orçamento total nem limita o tamanho (PDN14)                                                                                                                                                                                                                                                    | O orçamento de 3× o tempo limite vale a cada linha; uma resposta passa de no máximo 100 linhas ou 64 KB (e 256 KB no buffer) → `SAUDACAO`/a etapa, com tentativa gasta (carga1-02, carga1-03)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Disponibilidade: um servidor que não termina a resposta não segura a rodada nem esgota a memória da tarefa                                                                                                                                                                                                                                                                                         |
| XN24 | Texto em claro recebido junto com o `220` do STARTTLS é lido depois como resposta do canal cifrado (PDN12)                                                                                                                                                                                                                                       | Sobrou texto depois do `220` → falha `TLS` antes de cifrar (seg1-05)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Segurança: quem está no caminho não escolhe o AUTH nem injeta respostas; a fila não marca "enviada" sem o servidor aceitar                                                                                                                                                                                                                                                                         |
| XN25 | O `redact` oculta a senha, o base64 da senha e o do usuário, mas não o token do `AUTH PLAIN` (PDN13)                                                                                                                                                                                                                                             | Também o token (`base64("\0usuário\0senha")`) e qualquer palavra cujo base64 contenha a senha (seg1-07). Desde a correção das correções, com as credenciais que a conversa usa: a senha e o usuário digitados na tela de teste, sem gravar, e não só os gravados (vc-seg-01)                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Segurança: um servidor que repete o token na recusa não leva a senha para o erro, a transcrição ou o `last_error`                                                                                                                                                                                                                                                                                  |
| XN26 | Quando o PCRE esgota o `pcre.backtrack_limit` numa troca do `htmlParaTexto` (HTML malformado de dezenas de KB, como `<a href="x">t ` repetido 2 000 vezes), o `preg_replace_callback` devolve `null` e o `?? $t` pula a troca inteira: o texto alternativo perde todos os endereços dos links (PDN16)                                            | Varredura linear que aplica a troca como a expressão a define, em qualquer tamanho (o V8 não tem limite de retrocesso: as mesmas expressões no Node levavam de segundos a horas — seg2-03)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Disponibilidade: a rodada não para no meio do `DATA`; reproduzir o limite do PCRE exigiria contar passos de retrocesso. Para HTML abaixo do limite, a saída é a mesma (diferencial com 400 entradas malformadas e unitário com 4 000)                                                                                                                                                              |
| XN27 | Falha de configuração (senha recusada, servidor ou DNS inválido) não para a rodada: cada mensagem do lote é tentada no servidor que recusa — 300 AUTH recusados a cada rodada — e a rodada termina como sucesso                                                                                                                                  | A primeira falha de configuração para a rodada: as outras do lote ficam pendentes com o mesmo código e o mesmo erro, sem gastar tentativa e sem conversar com o servidor; a tarefa registra a situação `retida` (motivo `configuracao_do_email`), escreve o aviso no journal e o `smoke-test --tarefas` reprova (carga2-02)                                                                                                                                                                                                                                                                                                                                                                                                            | Disponibilidade e segurança: o provedor bloqueia a conta por excesso de AUTH recusado; o monitoramento enxerga a fila parada. A mensagem e o código de cada linha são os mesmos do PHP                                                                                                                                                                                                             |
| XN28 | A tentativa só conta no resultado; um processo morto no meio do envio deixa a linha pendente com as mesmas tentativas, e ela volta para sempre                                                                                                                                                                                                   | A tentativa é gasta ao pegar a linha (o resultado grava o mesmo total do PHP; a retida devolve a tentativa). Uma queda (SIGKILL, OOM) no meio da conversa reenvia a mensagem após 60 min (XN31); na 3ª queda com ela em voo, vira falha com o código `INTERROMPIDO`. SIGTERM: termina a mensagem em voo, devolve as reservadas e sai com 0 (motivo `interrompida`) (carga2-01, carga2-05). No retorno ao PHP, o `unificar-executor php` fecha como `INTERROMPIDO` a pendente com 3 tentativas que uma queda do Node deixou reservada, que o PHP (só pega `attempts < 3`) deixaria pendente para sempre (vc-carga-03)                                                                                                                   | Perda e laço: uma mensagem que derruba a tarefa não prende a fila nem a reenvia sem fim; entrega "pelo menos uma vez", como o README e a unit agora dizem                                                                                                                                                                                                                                          |
| XN29 | A notificação do canal é gravada na hora da denúncia (hora truncada), entre as comuns da mesma pessoa                                                                                                                                                                                                                                            | No Node, só a tarefa da hora cheia grava o canal (`notificarCanalDaHora`): de uma hora já encerrada, com `created_at` = a hora cheia, já visível; `notificar` recusa o canal (§4.7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | LGPD e anonimato: gravada no meio da hora, o buraco no `AUTO_INCREMENT` situa a denúncia em segundos entre as comuns (seg2-01)                                                                                                                                                                                                                                                                     |
| XN30 | O prazo de cada alvo da limpeza é o `(int)` do valor gravado: `" 400"`, `"400abc"` e `"1e3"` (só gravados à mão; a tela grava só dígitos) valem 400, 400 e 1 000 dias                                                                                                                                                                            | As visões da limpeza (auditoria, fila e histórico de Documentos) só aceitam o prazo na forma que a tela grava (`^[0-9]{1,5}$`); fora dela não enxergam nada, e o alvo sai com 0 apagadas, sem erro (vc-seg-03)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Segurança do dado: o usuário de banco do Node nunca apaga antes do prazo gravado; um valor estranho para o alvo em vez de ser adivinhado                                                                                                                                                                                                                                                           |
| XN31 | Sem espera entre as tentativas: a mensagem que falhou volta na rodada seguinte (o cron é de hora em hora, então as 3 tentativas cobrem cerca de 2 h), e o "Processar agora" a tenta na hora. A falha limpa `reserved_at` e `reserved_by`                                                                                                         | A rodada é a cada 5 min e a 1ª tentativa sai logo; depois de uma falha que gasta tentativa, a mensagem só volta passados 60 min (`Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos`), contados do `reserved_at` que a falha grava com `reserved_by` nulo (a marca, sem coluna nova). A queda com a mensagem em voo (XN28) espera a partir da reivindicação; a retida não espera. O "Processar agora" pode ignorar a espera (`ignorarEspera`); a linha que ele solta sem tentar volta com a marca (V2-R1). O PHP lê a marca como uma reserva vencida em 10 min e processa a linha (provado, §21.2); desde 23/12/2026 isso não é requisito: o R1 não existe, e no R2 (até a manhã de D+1) o PHP volta sobre o retrato da virada, sem marca | Decisão do dono (23/12/2026, plano §10 item 11): sem espera e com a rodada a cada 5 min, uma queda de 15 min do servidor de e-mail virava falha definitiva; com a espera, as 3 tentativas cobrem cerca de 2 h, como no PHP, e a mensagem nova continua saindo em até 6 min com o servidor recusando a conexão ou respondendo logo (calado, a rodada fica longa e atrasa: §21.4)                    |

Ficam **iguais** de propósito: a regravação de `read_at` ao abrir uma
notificação já lida (NC7); a contagem e as últimas por todos os módulos;
`to_name` fora do cabeçalho `To:` (NC23); o assunto codificado sem dobrar a
linha (NC25); a condição `cancelled` morta na limpeza (NC39); o corte em
500 000 linhas por alvo (NC43).

---

## 6. Defeitos do PHP achados

Reproduzidos no PHP 8.3 (`/usr/bin/php`) sobre o banco `unificar_nuc1_espec`
(`scripts/banco-local.php`), com o config de teste do webapp e scripts de
rascunho. Nenhum foi corrigido no PHP.

> **PDN6 (LGPD) — corrigido no PHP em 22/12/2026.** O PHP gravava no
> `php_errors.log` o endereço de e-mail do destinatário toda vez que o
> servidor SMTP recusava uma mensagem (a resposta do servidor costuma repetir
> o endereço) — a mesma família do F2 corrigido na conferência final de
> Documentos. Ficou em destaque nesta especificação e entrou como correção
> urgente no PHP (plano §2, item 4) no commit `ca279a5`: o log leva só o
> código ("SMTP falhou [DESTINATARIO_RECUSADO].") ou, numa falha inesperada,
> só o tipo do erro; registro em `docs/correcoes-legado.md` e teste em
> `apps/api/test/diferencial/php-mailer-log.test.ts`. O app novo já nascia
> sem isso (XN6), que agora é igual ao PHP no que importa (nenhum endereço no
> log).

| #     | Defeito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Reprodução                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | No porte                                                                                                                                                                                                                                                                   |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PDN1  | **Logo da casca do e-mail com endereço quebrado** (`N/MailTemplate.php:201-203`, `N/Branding.php:307-311`): `Branding::logoUrl()` já devolve `core_url($logo)` e a casca aplica `core_url` de novo; com `app.base_url` configurado (ou na web), o endereço sai dobrado; na linha de comando sem `app.base_url` (o cron), sai relativo — nos dois casos a imagem não abre no cliente de e-mail                                                                                                                                                                                 | `brand.logo = 'uploads/branding/logo-ficticio.png'`; `MailTemplate::wrap` com `app.base_url = https://portal.exemplo.test` → `src="https://portal.exemplo.test/https://portal.exemplo.test/uploads/branding/logo-ficticio.png"`; sem `app.base_url`, pela linha de comando → `src="/uploads/branding/logo-ficticio.png"`                                                                                                                                                                                                                                                                                                                                        | Corrigido no app (defeito puro): `APP_URL` + o caminho gravado, uma vez; o diferencial da casca compara sem logo e testa o logo à parte                                                                                                                                    |
| PDN2  | **A simulação da limpeza não conta os restos de backup** (`N/Cleanup.php:303-316` × `N/Backup.php:283-334`): a simulação conta arquivos soltos de `tmp/`, a execução apaga pastas `backup-*`/`restore-*`; "Simulação — seriam removidos 0" e a execução apaga                                                                                                                                                                                                                                                                                                                 | `backup.path` numa pasta de rascunho com `tmp/backup-20261201-000000-abcd/` e `tmp/restore-ab12/` de 01/11/2026; `Cleanup::run(true)` → `backup_tmp qtd=0`; `Cleanup::run(false)` → `qtd=2`, pastas apagadas                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Corrigido no app: a simulação conta as mesmas pastas que a execução apagaria                                                                                                                                                                                               |
| PDN3  | **O filtro "core" da auditoria não mostra as linhas sem módulo** (`core/controllers/admin.php:1397-1402,1426`): a tabela rotula `module` nulo como "core" (login, logout, troca de senha, 2FA), mas o filtro "core" consulta `module = 'core'`                                                                                                                                                                                                                                                                                                                                | `Audit::log('login', 'users', '1', null, 1)` pela linha de comando → `module` NULL; `SELECT COUNT(*) FROM audit_log WHERE module = 'core' AND action = 'login'` → 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Corrigido no app: "core" = `module = 'core' OR module IS NULL`                                                                                                                                                                                                             |
| PDN4  | **"Retidas" conta mensagens que só aguardam nova tentativa** (`N/MailQueue.php:176-185` × `:211-214`): a falha comum (destinatário recusado) também grava `error_code`, e a estatística conta como retida toda `pending` com `error_code`                                                                                                                                                                                                                                                                                                                                     | servidor SMTP falso recusando o RCPT; `MailQueue::process(10)` → `retried: 1, held: 0`; `MailQueue::stats()` → `held: 1`; a linha fica `pending`, `attempts = 1`, `DESTINATARIO_RECUSADO`                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Corrigido no app: retida = `pending` com `error_code` de falha de configuração (a lista de NC31)                                                                                                                                                                           |
| PDN6  | **Endereço do destinatário no log do PHP** (`N/Mailer.php:111`): "SMTP falhou [código]: <mensagem>", e a mensagem traz a resposta do servidor                                                                                                                                                                                                                                                                                                                                                                                                                                 | servidor SMTP falso que responde ao RCPT `550 5.1.1 <endereço>: Recipient address rejected`; `Mailer::sendDetailed` com `error_log` num arquivo de rascunho → `SMTP falhou [DESTINATARIO_RECUSADO]: O servidor recusou na etapa "destinatário (RCPT TO)": 550 5.1.1 <pessoa.ficticia.rcpt@example.com>: Recipient address rejected`                                                                                                                                                                                                                                                                                                                             | XN6; **corrigido no PHP** em 22/12/2026 (`ca279a5`, correção urgente de LGPD; acima)                                                                                                                                                                                       |
| PDN7  | **"Marcar todas como lidas" por GET volta ao `Referer`** (`core/controllers/auth.php:387-391`): um link em outra página marca tudo como lido (CSRF) e devolve a pessoa à página de origem                                                                                                                                                                                                                                                                                                                                                                                     | leitura do código (`core_redirect($_SERVER['HTTP_REFERER'] ?? 'index.php')`, sem CSRF)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | XN2                                                                                                                                                                                                                                                                        |
| PDN8  | **Abrir uma notificação redireciona para qualquer endereço gravado** (`core/controllers/auth.php:396-401`, `core/helpers.php:50-56`)                                                                                                                                                                                                                                                                                                                                                                                                                                          | leitura do código (link `http(s)://` vai como está para o `Location`); o plano já registrava (§3.5, N5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | XN1                                                                                                                                                                                                                                                                        |
| PDN9  | **A aba aberta mantém a sessão do PHP para sempre** (`N/Session.php:40-45` × `assets/core/app.js:157-181`): o pedido do sino a cada 5 s atualiza `_last_activity`                                                                                                                                                                                                                                                                                                                                                                                                             | leitura do código (o `notifications_feed` passa pelo `Session::start` do bootstrap antes do `session_write_close`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | XN3                                                                                                                                                                                                                                                                        |
| PDN10 | **O `cron.php` sai com 0 sem ter conseguido falar com o banco** (`cron.php:58-67`, `:102-105`, `:239-256` e `:277`, e os `cron` de `manutencao` e `rh`): cada rotina pega a exceção, escreve "ERRO" e segue; os módulos escrevem "ok" depois dos próprios erros; o script termina com "concluído" e código 0. Para o systemd (`unificar-cron.service`) e para quem monitora o código de saída, uma rodada que não fez nada é um sucesso                                                                                                                                       | ensaio local do `deploy/vps` (banco `unificar_nuc1_ensaio`): `ALTER USER 'unificar_ensaio'@'localhost' ACCOUNT LOCK`; `php8.3 cron.php` como o usuário do site → `[core] ERRO na fila de e-mails: SQLSTATE[HY000] [4151] Access denied, this account is locked`, o mesmo na limpeza, `[manutencao] ok`, `[rh] ok`, `concluído em …`, **código 0**; `cron.last_run_at` igual antes e depois                                                                                                                                                                                                                                                                      | Não muda o porte: `dist/tarefas.js` sai com 1 (erro), 2 (configuração) ou 3 (recusada) e a unit fica em `failed` com aviso (§14). Na virada, o timer do PHP é desligado antes do `ACCOUNT LOCK`, e quem confere a trava é o `unificar-executor estado`                     |
| PDN11 | **Linhas acima do limite do SMTP em toda mensagem** (`N/Mailer.php:435-497` × `N/MailTemplate.php`): as partes vão em `Content-Transfer-Encoding: 8bit` sem quebrar linhas, e a casca do `MailTemplate::wrap` é uma linha só; o limite do SMTP é 998 bytes por linha (RFC 5321 §4.5.3.1.6). Um servidor no caminho pode recusar a mensagem ("line too long") ou quebrar a linha a cada 998 bytes — o Postfix insere CRLF + espaço —, o que pode cair no meio de um endereço de link ou de uma letra acentuada (dois bytes em UTF-8)                                           | `MailTemplate::wrap('Aviso fictício', '<p>Olá, conteúdo fictício.</p>')` → 1 linha de **1 319 bytes**; pelo SMTP de teste, toda mensagem que o `MailQueue::process` entrega tem a linha mais longa acima de 998 bytes (conferido em `diferencial/nucleo-fila-ponta-a-ponta.test.ts`)                                                                                                                                                                                                                                                                                                                                                                            | Corrigido no app (XN20): as partes em `quoted-printable`; o diferencial compara a mensagem decodificada. Não é de segurança, LGPD nem perda de dado: não foi corrigido no PHP                                                                                              |
| PDN12 | **STARTTLS: texto em claro vira resposta do canal cifrado** (`N/Mailer.php:230-245` e `:275-296`): o `$read` lê com `fgets` do mesmo stream antes e depois do `stream_socket_enable_crypto`; o que chegou em claro no mesmo pacote do `220` fica no buffer do PHP e é lido depois como se viesse pelo TLS. Quem está entre o VPS e o SMTP, sem quebrar o TLS, escolhe o AUTH, dessincroniza a conversa ou injeta a sequência inteira de respostas — a mensagem sai "enviada" sem o servidor ter aceitado (a senha continua dentro do TLS)                                     | SMTP local de teste em 127.0.0.1 que, ao `STARTTLS`, manda num único write `220 pronto` mais `250 ehlo-injetado`, `250 mail-injetado`, `250 rcpt-injetado`, `354 data-injetado`, `250 fim-injetado` e derruba a conexão ao receber o DATA cifrado: `Mailer::sendDetailed` → `ok: true`, mensagens aceitas pelo servidor: 0; com `220 pronto` + `250 AUTH PLAIN` em claro, o PHP manda `AUTH PLAIN`, que o servidor real não anunciou (`diferencial/nucleo-email.test.ts`, "seg1-05")                                                                                                                                                                            | XN24: o Node recusa (`TLS`) se sobrou texto depois do `220`. Não corrigido no PHP: exige alguém no caminho e o PHP sai na virada; a perda silenciosa de e-mail fica registrada aqui                                                                                        |
| PDN13 | **A senha do SMTP no erro quando o servidor repete o token do `AUTH PLAIN`** (`N/Mailer.php:313` × `MailConfig::redact`): o `redact` troca a senha, o base64 da senha e o do usuário, mas não `base64("\0usuário\0senha")`; decodificado, o token tem a senha em claro, e vai para o resultado do envio, a transcrição e `mail_queue.last_error` (que a tela de estatística da fila mostra), contornando a cifra em repouso                                                                                                                                                   | SMTP local de teste que, pelo canal cifrado, só anuncia `AUTH PLAIN` e responde `535 5.7.8 Authentication failed for <token recebido>`: o erro do PHP termina com o token, e `base64_decode` dele contém a senha fictícia (`diferencial/nucleo-email.test.ts`, "seg1-07"). Também com a senha e o usuário digitados na tela de teste, sem gravar: o `redact` usa só os gravados, e o erro do PHP termina com o token (`AUTH PLAIN`) ou com o base64 da senha digitada (`AUTH LOGIN`), que o `MailTester` grava em `mail_tests.error_message` e `transcript` ("vc-seg-01")                                                                                       | XN25: o Node oculta também o token e qualquer palavra cujo base64 contenha a senha. Não corrigido no PHP: depende de o servidor repetir o token, e só administradores veem; o Node oculta também as credenciais digitadas na tela (vc-seg-01)                              |
| PDN14 | **Leitura da resposta SMTP sem orçamento e sem teto** (`N/Mailer.php:230-245`): o laço `while (($line = fgets($fp, 998)) !== false)` do `$read` não confere o orçamento total (`$sobra()` só é chamado antes do comando) nem limita o tamanho de `$data`. Um servidor que manda linhas de continuação sem fim segura a rodada indefinidamente ou esgota a memória                                                                                                                                                                                                             | PHP 8.4, SMTP local de teste em 127.0.0.1. (1) Com `mail.timeout = 3` (orçamento de 9 s) e um servidor que manda `220-ainda aqui` a cada 2 s, `nucleo.php {"tipo":"processarFila","limite":1}` ainda rodava aos 40 s; só terminou quando o servidor foi derrubado, com `{"sent":0,"failed":0,"retried":1,"held":0}`. (2) Com um servidor que inunda linhas de continuação e `memory_limit=128M`, o PHP sai com 255 em menos de 1 s e a linha fica reservada com 0 tentativas. (3) No cron do VPS (CLI com `memory_limit=-1` e sem `MemoryMax` na `unificar-cron.service`) o processo cresceria sem teto — não medido, para não derrubar a máquina compartilhada | XN23: o Node confere o orçamento a cada linha e limita a resposta (100 linhas, 64 KB). Não corrigido no PHP: só acontece com um servidor SMTP que se comporta mal (o provedor configurado, ou alguém no caminho antes do STARTTLS)                                         |
| PDN15 | **Canal de denúncias: o id do banco no feed e o segundo exato das linhas antigas** (`N/Notifications.php:91-107`, `publicRow`): o feed e a tela geral mandam o `id` (o `AUTO_INCREMENT` de `notifications`) e o `created_at` como gravado. O id põe a notificação do canal entre as comuns da mesma pessoa (gravadas com o segundo exato), e as linhas do canal gravadas antes de 10/12/2026 (ou cujo `UPDATE` de truncar falhou) saem com hora, minuto e segundo                                                                                                             | Notificações comuns da mesma pessoa às 16:28:01 e 16:28:04 e uma do canal entre elas (gravada 16:00:00): ids 5, 6 e 7 — a ordem situa a do canal entre os dois segundos; o feed do PHP pelo harness traz `{"id":8,...}`. Linha do canal gravada com `NOW() - INTERVAL 2 DAY - INTERVAL 1234 SECOND`: `Notifications::feed` devolve `"created_at":"2026-12-20T16:07:30-03:00"`                                                                                                                                                                                                                                                                                   | XN21: o Node manda um id opaco e a hora cheia. Não corrigido no PHP: o PHP em produção já anunciava em tempo real (pior que isto) e sai na virada; a limpeza das linhas antigas pode ser feita no banco (§16.6)                                                            |
| PDN16 | **Texto alternativo sem os endereços dos links com HTML malformado longo** (`core/src/Mailer.php:510-545`, `htmlParaTexto`): as trocas usam `preg_replace`/`preg_replace_callback` com `.*?`; com HTML malformado de dezenas de KB o PCRE esgota o `pcre.backtrack_limit` (1 000 000), a função devolve `null` e o `?? $t` segue com o texto sem a troca — o caso medido: todos os links ficam sem o endereço na parte em texto da mensagem. Não é de segurança nem de perda de dado (a parte em HTML sai inteira)                                                            | PHP 8.3 e 8.4: `Mailer::htmlParaTexto(str_repeat('<a href="x">t ', 2000))` e `str_repeat("<a href='x ", 1000)`: `preg_last_error_msg()` = `Backtrack limit exhausted` e a troca dos links não acontece (sonda de rascunho; o Node, XN26)                                                                                                                                                                                                                                                                                                                                                                                                                        |
| PDN17 | **Texto esmaecido do sino abaixo do contraste mínimo no topo escuro** (`assets/core/app.css:708` × `core/views/layout.php:49,110`): com a marca padrão (primária `#0d5c8f`) o topo é escuro (`data-bs-theme="dark"`), o menu do sino ganha o fundo escuro do Bootstrap (`#212529`), e a regra `.portal-body .text-muted { color: var(--portal-muted) !important }` pinta a data e o tempo relativo de cada notificação de `#6c757d`: contraste de 3,29:1, abaixo dos 4,5:1 da WCAG 2.1 (critério 1.4.3) para quem tem baixa visão. Não é de segurança, LGPD nem perda de dado | Medido no navegador na revisão 2 (web2-05), a mesma conta e as mesmas notificações no PHP e no app, topo escuro: `.dropdown-item.text-muted` com cor `rgb(108,117,125)` sobre `rgb(33,37,41)` → 3,29:1 (16 px) e o `.small` dos itens não lidos → 3,29:1 (14 px); o "marcar todas" dá 6,39:1. Pela fórmula da WCAG: luminância de `#6c757d` = 0,174 e de `#212529` = 0,018, (0,174 + 0,05) / (0,018 + 0,05) = 3,29                                                                                                                                                                                                                                              | Igual ao PHP de propósito: a aparência é a do PHP (§13.2), e o app usa a mesma regra (`apps/web/src/estilos/portal.css:442`). Mudar a cor é decisão de produto: fica para o dono (§19.6) e para a etapa 4 (Aparência), que porta os tokens das cores. Não corrigido no PHP |

(PDN5 foi descartado durante a leitura: a condição `cancelled` na limpeza da
fila é morta, mas não muda resultado — NC39.)

**Etapa Integrar (22/12/2026):** PDN11, achado no ponta a ponta da fila
(§15.2). Corrigido só no app (XN20).

**Revisão, rodada 1 (22/12/2026):** PDN12 a PDN15, achados pelos revisores
e reproduzidos com os testes de §16. Nenhum é urgente no PHP (nenhum de
LGPD em produção que o PHP já não fizesse de forma pior, nenhuma perda de
dado sem alguém no caminho do SMTP); ficam registrados, e o app nasce sem
eles (XN21, XN23, XN24, XN25). Não é defeito do PHP, mas fica aqui pela
comparação: o PHP (CLI, sem limite de memória) entrega a fila de
comunicados com imagem colada; o Node, com o heap de 256 MB da unit,
**não** entregava — lia os corpos do lote inteiro antes do primeiro envio
(carga1-01, corrigido: §16).

**Revisão, rodada 2 (22/12/2026):** PDN16, achado ao medir o seg2-03 (a
lista de defeitos do PHP desta rodada veio vazia). Não é urgente: o texto
alternativo perde os endereços só com HTML malformado longo, e a parte em
HTML sai inteira. Fica registrado; o app nasce sem ele (XN26).

**Conferência final (23/12/2026):** PDN17, a medição da revisão 2 (web2-05)
que a revisão refutou como defeito do porte — o app é igual ao PHP — e
mandou registrar como defeito do PHP. Não é urgente (acessibilidade, sem
segurança, LGPD nem perda de dado); a cor é decisão do dono (§19.6).

**Etapa API (12/12/2026):** nenhum defeito novo. Os diferenciais rodaram o
PHP de verdade contra o Node em cada serviço e só diferiram onde a tabela
acima e §5 já diziam: PDN1 (logo), PDN2 (simulação do `backup_tmp`), PDN3
(filtro "core") e PDN4 ("retidas") estão corrigidos só no app novo e são
comparados como divergência; PDN6 ficou **em destaque**, sem correção no
PHP nesta etapa (o app novo loga só o id da fila e o código, XN6) — e foi
corrigido no PHP em 22/12/2026 (`ca279a5`; quadro acima).

**Etapa Deploy (12/12/2026):** PDN10, achado no ensaio do `ACCOUNT LOCK`
(§14). Não é de segurança, LGPD nem perda de dado (o cron que não conecta
também não grava); não foi corrigido. Pesa no runbook: o
`unificar-cron.service` verde não prova que as rotinas rodaram — até a
virada, o journal dele (as linhas "ERRO") é a conferência.

---

## 7. Testes

Princípios da migração total: o PHP é a especificação executável enquanto
existir; **nenhum** teste novo de interoperação "PHP vivo atendendo junto";
comparar com o mesmo gesto; começar pelo diferencial. PHP 8.4
(`/opt/php84/bin/php`) quando houver, como a produção; o harness é o de
`test/diferencial/php/harness.php` (ou um `núcleo.php` ao lado), com
`UNIFICAR_CONFIG` = `test/apoio/config-teste.php` e `UNIFICAR_DB_NAME`.

### 7.1 Diferenciais contra o PHP

| O que                                | Como                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Fila** (NC30–NC32)                 | O mesmo banco, as mesmas linhas semeadas (pendentes novas, com 1 e 2 tentativas, reservadas há 5 e há 11 min, `failed`, `sent`, testes); a mesma sequência de respostas do SMTP falso (aceita, recusa de RCPT, AUTH recusado, silêncio, conexão caída depois do 250); `MailQueue::process(N)` no PHP e `processarFila(N)` no Node, cada um numa cópia do banco feita do mesmo estado (`CREATE DATABASE ... ; mariadb-dump                                                                                                                                                                                                                                    | mariadb`); comparadas as linhas (`status`, `attempts`, `error_code`, `last_error`, `delivery`, `reserved_by`nulo,`sent_at`preenchido ou não) e o retorno`{sent, failed, retried, held}`; mais a corrida: duas rodadas ao mesmo tempo no Node não mandam a mesma mensagem duas vezes (o SMTP falso conta) |
| **Envio SMTP** (NC20–NC22)           | Cada roteiro do SMTP falso (§4.5) contra `Mailer::sendDetailed` e contra o cliente do Node: mesmo `ok`, `code`, `error` (texto), `path`, as mesmas chaves de `steps` e a mesma transcrição (com os segredos trocados por `••••••`); os comandos que chegam ao servidor são os mesmos, na mesma ordem                                                                                                                                                                                                                                                                                                                                                         |
| **Mensagem MIME** (NC23–NC25)        | A mensagem que chega ao SMTP falso, dos dois lados, comparada byte a byte depois de trocar só `Date`, `Message-ID` e a fronteira (aleatórios); corpus de corpos HTML sorteados com semente fixa (links, listas, tabelas, entidades HTML5, `mailto:`, prévia escondida, linhas começando com ponto, CR/LF soltos, assunto com acento, emoji e 300 caracteres); `htmlParaTexto` comparada função a função                                                                                                                                                                                                                                                      |
| **Cifra** (NC29)                     | Cifrar no PHP e decifrar no Node, e o contrário, com a mesma `app.key`/`APP_KEY`, para textos vazios, ASCII, acentuados, com NUL e de 4 KB; o Node lê `p1:` e o texto sem prefixo como o PHP; chave errada, tag adulterada, base64 inválido e menos de 29 bytes → vazio dos dois lados; "ilegível" igual                                                                                                                                                                                                                                                                                                                                                     |
| **Casca** (NC27, NC28)               | `MailTemplate::wrap` × `casca` com os mesmos `settings` (`mail.layout.*`, `brand.*`, `org_name`), sorteados com semente fixa: cores válidas e inválidas, largura e cantos nos limites, as 8 fontes, assinatura vazia e cheia, nota e extra com HTML, prévia, botão, `accent`, layout desligado, corpo com `<html`; saída byte a byte **sem logo**; o logo à parte (PDN1)                                                                                                                                                                                                                                                                                     |
| **Limpeza** (NC39–NC45)              | Um banco semeado com linhas antes e depois de cada prazo (e exatamente no limite), lidas e não lidas, cada `status` da fila, mais de 2 000 linhas num alvo; prazos variados em `settings` (0, abaixo do piso, texto); `Cleanup::run(false)` numa cópia e a tarefa `limpeza` (com o comprovante) noutra cópia do mesmo estado; comparados os ids que sobraram em cada tabela, o retorno por alvo, `cleanup.last_run_*` e a linha `cleanup.run` da auditoria (ação, entidade, detalhes, módulo, IP vazio, usuário nulo); a simulação comparada com a contagem do PHP (fora `backup_tmp`, PDN2); `logs` e `backup_tmp` sobre pastas de rascunho com datas fixas |
| **Notificações** (NC3–NC10)          | O mesmo banco com notificações de vários módulos, lidas e não lidas, mesmo `created_at` com ids diferentes: contagem, últimas 10 e 200, feed com `since` 0, no meio e acima do maior, e o intervalo do sino para valores de `settings` sorteados, comparados com as funções do PHP; marcar uma, marcar todas e abrir pelo gesto da tela do PHP (`ServidorPhp`, pedido com a sessão) × a rota do Node: as mesmas linhas no banco (`read_at` preenchido nas mesmas linhas)                                                                                                                                                                                     |
| **Gravação dos módulos** (NC1, NC15) | `Notifications::add` × `notificar`: as mesmas colunas; a notificação do canal com a mesma hora truncada que o `Complaint::notifyCommittee` do PHP deixa                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Auditoria** (NC34, NC36, NC37)     | As mesmas linhas semeadas: a tela do PHP (HTML lido pelo `ServidorPhp`) × a rota do Node — mesmas linhas, na mesma ordem, mesma data formatada, mesmo usuário, módulo e entidade; filtro por módulo (com PDN3 registrado como divergência aprovada); IP comparado mascarado                                                                                                                                                                                                                                                                                                                                                                                  |
| **Tradutor** (NC60–NC64)             | A lista dos padrões dos mapas de Documentos e da Intranet e dos links de NC16, gerada com valores sorteados; para cada um, o destino do Node é a rota do app equivalente à tela que o PHP abriria com aquela query (os parâmetros lidos pelo PHP — `id`, filtros — conferidos pelo harness); nenhuma saída começa por `//`, tem esquema ou sai do `BASE_PATH`                                                                                                                                                                                                                                                                                                |
| **Arquivos** (NC53–NC57)             | A validação de cada perfil (extensão, MIME real, tamanho) × as funções do PHP sobre o corpus de MIME de Documentos (`porte-documentos.md` §7.3) mais imagens não decodificáveis e PDFs com nome de imagem; os tokens lidos pelo `Upload::resolvePath` do RH × a leitura do Node, com `..`, links para fora e arquivos só na raiz antiga                                                                                                                                                                                                                                                                                                                      |

### 7.2 Integração (API e tarefas)

- Rotas de §3.1: matriz de acesso (sem sessão, troca de senha pendente,
  pessoa comum, administrador global); notificação de outra pessoa → 404; o
  feed não renova a sessão (o TTL no Redis não muda) e as outras rotas
  renovam; denúncias (XN4) com o relógio injetado; o link cru nunca aparece
  na resposta.
- Tarefas: executor `php` → nada gravado e código 0; trava ocupada (outra
  conexão segura o `GET_LOCK`) → código 0 sem efeito; tarefa desconhecida →
  2; limpeza sem comprovante → 3, só simulação, registro `recusada`;
  comprovante de ontem → 3; falha no meio → 1, registro `falha`, trava
  liberada.
- LGPD: o log do Node e o journal capturados durante a fila (com
  destinatários e assuntos fictícios marcados), a limpeza e o sino não
  contêm endereço de e-mail, assunto, título de notificação nem nome
  (expressões como as do `php-mailer-log.test.ts`).
- Documentos com o serviço de arquivos: os testes de `documentos-rotas`,
  `documentos-correcoes*` e o corpus de MIME passam sem mudança.

### 7.3 E2E (Playwright, build de produção)

- **Sino**: contador e lista no topo de qualquer tela; uma notificação nova
  inserida no banco aparece no sino e num aviso de canto na rodada seguinte;
  a primeira carga não anuncia; "marcar todas como lidas" zera o contador;
  abrir uma notificação de Documentos (link antigo
  `index.php?m=documentos&url=documents%2Fview&id=N`) leva à tela do
  documento; abrir uma de módulo não portado fica na tela geral com o aviso;
  a notificação do canal não aparece antes da hora cheia (relógio do
  navegador e do banco controlados).
- **Tela geral**: as 200 últimas, negrito nas não lidas, selo do módulo,
  vazia com "Nenhuma notificação.".
- **Auditoria**: administrador global vê, pessoa comum recebe 403; filtro
  por módulo (inclusive "core" com as linhas sem módulo); "Mais antigos"
  pagina; IP mascarado; "Mostrar IP" revela e grava `audit.ip_revelado`.
- **Etapa 0**: DOC-01 sem os itens da parte 2; o menu e o Início sem
  módulos do PHP; nenhum link para `index.php` nas telas do app.
- Celular sem rolagem lateral, teclado (sino e avisos), nenhum erro de
  console nem recusa de CSP.

---

## 8. Contratos Zod

`packages/shared/src/nucleo/`, exportados pelo `index.ts` do
`@unificar/shared` como o namespace `Nucleo` (`import { Nucleo } from
'@unificar/shared'`), pelo mesmo motivo de `Documentos`: nomes como
`ListaNotificacoes` já existem lá.

| Arquivo           | Conteúdo                                                                                                                                                                                                                                                                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `comum.ts`        | `DataHoraBanco`, `DataHoraIso` (com o fuso, para o sino), `ParamId`, `IdLongo` (BIGINT)                                                                                                                                                                                                                                                                          |
| `notificacoes.ts` | `LIMITES_NOTIFICACAO`, `LinkFormatoAntigo`, `NotificacaoNova` (entrada do `notificar`), `ehNotificacaoDoCanal` e `entregaDoCanal` (§4.7), `intervalosDoSino` (NC6), `POLLER_DO_SINO` e `esperaDoPoller` (NC13), `ItemNotificacao`, `ConsultaFeed`, `FeedNotificacoes`, `ContagemNaoLidas`, `ListaNotificacoesGeral`, `AberturaNotificacao`, `ParamIdNotificacao` |
| `tradutor.ts`     | `CaminhoInterno` e `DestinoTraduzido` (caminho relativo ao domínio + `exato`)                                                                                                                                                                                                                                                                                    |
| `auditoria.ts`    | `FiltroAuditoria`, `LinhaAuditoria`, `PaginaAuditoria`, `AtividadeRecente`, `ParamIdAuditoria`, `IpRevelado`, `mascararIp`, `MODULOS_FIXOS_AUDITORIA`, `AUDITORIA_POR_PAGINA`, `ACAO_IP_REVELADO`                                                                                                                                                                |
| `email.ts`        | `CODIGOS_ERRO_EMAIL`, `CODIGOS_RETIDA`, `PADROES_CONFIG_EMAIL`, `CRIPTOGRAFIAS_EMAIL`, `EMAIL_DERIVADOS`, `ETAPAS_SMTP`, `ResultadoEnvio`, `StatusFila`, `FILA_EMAIL`, `EstatisticaFila`, `ResultadoProcessamento`, `PADROES_CASCA`, `FONTES_CASCA`, `LIMITES_CASCA`, `CORES_MARCA`, `SEGREDO_EMAIL`                                                             |
| `limpeza.ts`      | `ALVOS_LIMPEZA` (rótulo, padrão, piso, detalhe), `LIMPEZA` (lote, teto, prazo máximo), `prazoDoAlvo`, `prazoParaGravar`, `limpezaLigada`, `ItemLimpeza`, `ResultadoLimpeza`, `ComprovanteBackup` e `comprovanteValeHoje` (§4.2)                                                                                                                                  |
| `tarefas.ts`      | `NomeTarefa`, `TAREFAS_DO_NUCLEO`, `travaDaTarefa`, `chaveExecucao`, `SAIDA_TAREFA`, `SituacaoTarefa`, `MotivoTarefa`, `ContagensTarefa`, `RegistroExecucao` (o JSON de §3.5, sem texto livre)                                                                                                                                                                   |
| `mensagens.ts`    | `MENSAGENS_NUCLEO`: os textos exatos de §2 que chegam à tela ou à fila, e os novos das divergências                                                                                                                                                                                                                                                              |

Testes desta etapa: `packages/shared/test/nucleo.test.ts` (padrões, limites e
recusas dos contratos; as regras puras de prazo e de intervalo com os valores
do PHP — a tabela do teste foi conferida chamando `Notifications::pollSeconds`,
`Cleanup::dias` e `Cleanup::habilitado` com os mesmos valores gravados em
`settings`).

---

## 9. Schema Drizzle

`packages/db/src/schema/nucleo.ts`, escrito à mão a partir do
`information_schema` de um banco recém-criado (`scripts/banco-local.php
unificar_nuc1_espec --recriar`, que aplica `sql/schema.sql`, os módulos e as
migrações):

| Tabela                 | Situação     | Lida/gravada por                                                      |
| ---------------------- | ------------ | --------------------------------------------------------------------- |
| `notifications`        | já declarada | `notificar`, sino, tela geral, limpeza                                |
| `audit_log`            | já declarada | gravação (já portada), tela, limpeza                                  |
| `settings`             | já declarada | configuração do e-mail, casca, intervalos, prazos, executor, registro |
| `login_attempts`       | já declarada | limpeza                                                               |
| `doc_document_history` | já declarada | limpeza (prazo padrão "nunca")                                        |
| `mail_queue`           | **nova**     | fila, limpeza                                                         |
| `mail_tests`           | **nova**     | limpeza (as telas de teste, na etapa 3)                               |
| `password_resets`      | **nova**     | limpeza (a recuperação de senha, na etapa 3)                          |

`packages/db/test/schema-confere.test.ts` passa a conferir as três novas e,
como nas tabelas do piloto e de Documentos, padrões, índices e chaves
estrangeiras de `mail_queue`, `mail_tests`, `password_resets` e
`notifications` (o `ON DELETE CASCADE` de `notifications` e de
`password_resets` é o que leva as linhas junto com o usuário). O `ENUM` de
`mail_queue.status` fica com os três valores do banco (`pending`, `sent`,
`failed`); o de `mail_tests.path` e `result`, com os do banco. Toda tabela
nova do schema tem linha em `deploy/vps/mariadb/webapp-privilegios.txt`
(`-`, §3.8), como exige o `usuario-do-banco.test.ts`.

---

## 10. Dependências

| Pacote     | Versão        | Onde       | Por quê                                                                                                                                                                                                                                          |
| ---------- | ------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `entities` | 9.0.0 (exata) | `apps/api` | decodificar as entidades HTML5 da versão em texto do e-mail como o `html_entity_decode(ENT_QUOTES \| ENT_HTML5)` do PHP (NC24); já estava no lockfile (dependência do `parse5`), publicada em 29/10/2026, licença BSD-2-Clause, sem dependências |

Sem dependência nova para o resto, de propósito: o cliente SMTP é próprio
(`node:net`/`node:tls`) porque os códigos de erro, a ordem dos comandos, o
orçamento de tempo e a transcrição precisam ser os do PHP (NC22) — uma
biblioteca pronta traria outros códigos e outro fluxo; a cifra é do
`node:crypto`; o SMTP de teste é um servidor roteirizado no apoio dos testes
(§4.5), com o certificado gerado pelo `openssl` do sistema; o MIME real
continua no `wasmagic` de Documentos.

---

## 11. Pendências e encaixes para as próximas etapas

- **Decisões do dono**: ~~PDN6 como correção urgente no PHP~~ (feito em
  22/12/2026, `ca279a5`; §6); IP da auditoria (mascarado + revelar auditado, §4.3, ou restringir por
  permissão); configuração de e-mail no arquivo ou só na tela (plano §10
  item 13); ~~a cadência da fila~~ (decidida pelo dono em 23/12/2026: a
  cada 5 min, com 60 min de espera entre as tentativas; XN31, §21).
- **`deploy/vps`** (construção desta etapa e etapa 11): o comprovante do
  backup no `backup.sh` (§4.2); a unit modelo `unificar-tarefa@.service`
  (oneshot, usuário do Node, a caixa da unit da API, `ReadWritePaths` só do
  que a tarefa grava, saída de rede só para o SMTP) e um timer por tarefa a
  partir do `--listar`; o `webapp.env.modelo` com as variáveis de §3.6
  vazias. **Feito na etapa Deploy (§14)**, sem ligar; o que sobra é da
  etapa 11 (§14.4).
- **Etapa 2 (Documentos parte 2)**: a tarefa `documentos-vencimentos` (DOC9)
  sobre o executor, o `notificar` (link no formato antigo, NC16) e a fila;
  os itens do menu de volta, agora internos.
- **Etapa 3**: telas do e-mail, "Processar agora" e "Reenfileirar falhas"
  (NC32, NC33) com a mesma trava; Configurações (intervalos do sino, prazos
  e "Executar agora" da limpeza, NC47); Visão geral com a atividade recente
  (NC37) e o alerta da fila; o backup (N7) e o comprovante oficial; a
  recuperação de senha pela fila.
- **Etapa 6 (RH)**: o perfil de arquivos do RH com as rotas de download por
  tipo (NC55), o canal de denúncias pela tarefa da hora cheia
  (`notificarCanalDaHora`, XN29; o `notificar` recusa o canal) e o anexo
  da comissão fora de toda listagem; as notificações dos módulos sobre o
  `notificar`.
- **Etapa 11**: a rota pública `/index.php` sobre o mesmo tradutor (302
  enquanto vale a contingência R2, até a manhã de D+1, e 301 depois; até
  23/12/2026, 302 durante todo o prazo de retorno), o levantamento único dos
  privilégios (§3.8) e os gabaritos congelados destes diferenciais.

---

## 12. Estado no servidor (etapa API)

A etapa API (12/12/2026) implementou o lado do servidor de todos os serviços
da etapa 1, sem telas: as rotas de §3.1 exatamente como especificadas, os
serviços de §3.3 em `apps/api/src/nucleo/` (`notificacoes.ts`, `tradutor.ts`,
`settings.ts`, `email/`, `arquivos/`, `limpeza.ts`, `tarefas/`), as rotas em
`apps/api/src/rotas/notificacoes.ts` e `rotas/auditoria.ts`, os mapas de
endereços antigos em `modulos/documentos/enderecosAntigos.ts` e
`modulos/intranet/enderecosAntigos.ts`, e o comando `dist/tarefas.js`
(`apps/api/src/tarefas.ts`, segunda entrada do `scripts/build.mjs`). Nada foi
publicado nem mudou em `deploy/vps` (§12.4). Nenhum defeito novo do PHP
(§6).

### 12.1 Requisitos

"Feito" = implementado no servidor e coberto pelos testes indicados; "tela"
= aparência e interação, para a etapa Telas (o servidor já entrega os
dados); "etapa N" = fica para a etapa do plano. Testes (em
`apps/api/test/`): **E** = `diferencial/nucleo-email.test.ts` (endereço,
cifra nos dois sentidos, texto, cabeçalho, casca, configuração e conversa
SMTP contra o `Mailer` do PHP com o SMTP falso); **Fi** =
`diferencial/nucleo-fila.test.ts` (`MailQueue` × `processarFila` em duas
cópias do mesmo banco); **L** = `diferencial/nucleo-limpeza.test.ts`
(`Cleanup::run` × tarefa `limpeza` em duas cópias); **N** =
`diferencial/nucleo-notificacoes.test.ts`; **T** =
`diferencial/nucleo-tradutor.test.ts`; **A** =
`diferencial/nucleo-auditoria.test.ts` (a tela do PHP pelo `ServidorPhp` ×
a rota); **R** = `integracao/nucleo-rotas.test.ts`; **Ta** =
`integracao/nucleo-tarefas.test.ts`; **S** =
`integracao/nucleo-fila-smtp.test.ts`; **Ar** =
`integracao/nucleo-arquivos.test.ts`; **Doc** = os testes de Documentos
(`documentos-rotas`, `documentos-correcoes*`, `documentos-regras`,
`arquivos-eperm`, `pasta-documentos`), que passam sem mudança.

| NC   | No servidor                                                                                                   | Onde                                                        | Testes                                |
| ---- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------- |
| NC1  | feito                                                                                                         | `notificar`                                                 | N (gravação)                          |
| NC2  | feito com XN17 (um `INSERT` de várias linhas numa transação, em lotes de 500; título, tipo e link conferidos) | `notificar`                                                 | N                                     |
| NC3  | feito                                                                                                         | `contarNaoLidas`                                            | N, R                                  |
| NC4  | feito (10 e 200)                                                                                              | `ultimas`                                                   | N, R                                  |
| NC5  | feito com XN5 (o destino traduzido no lugar do link)                                                          | `feed`, `GET /notificacoes/feed`                            | N, R                                  |
| NC6  | feito                                                                                                         | `intervalosDoSino`                                          | N (valores sorteados)                 |
| NC7  | feito (`POST /notificacoes/:id/lida`; de outra pessoa ou inexistente → 404, §12.2)                            | `marcarLida`                                                | N, R                                  |
| NC8  | feito com XN2                                                                                                 | `marcarTodas`, `POST /notificacoes/marcar-todas-lidas`      | N, R                                  |
| NC9  | feito com XN1                                                                                                 | `abrir`, `POST /notificacoes/:id/abrir`                     | N, R                                  |
| NC10 | feito                                                                                                         | `GET /notificacoes/contagem`                                | R                                     |
| NC11 | dados feitos (`GET /notificacoes`); tela feita (§13)                                                          | `rotas/notificacoes.ts`                                     | R                                     |
| NC12 | tela feita (§13)                                                                                              | —                                                           | —                                     |
| NC13 | tela feita (§13); o feed traz os intervalos de NC6 e `semAviso` (XN4)                                         | `feed`                                                      | R                                     |
| NC14 | tela feita (§13)                                                                                              | —                                                           | —                                     |
| NC15 | feito com XN4 e XN16 (revisão 2: só por `notificarCanalDaHora`, XN29)                                         | `notificar`, `visivelAgora`                                 | N (× `Complaint::notifyCommittee`), R |
| NC16 | feito (o link continua gravado no formato antigo; o tradutor o lê na hora de mostrar)                         | `tradutor.ts`                                               | T                                     |
| NC17 | feito (camada arquivo = `MAIL_*`, §12.2)                                                                      | `email/config.ts`                                           | E                                     |
| NC18 | feito                                                                                                         | `email/config.ts`                                           | E                                     |
| NC19 | feito (o `FILTER_VALIDATE_EMAIL` do PHP portado)                                                              | `email/enderecos.ts`                                        | E (endereços sorteados)               |
| NC20 | feito com XN7                                                                                                 | `email/envio.ts`                                            | E                                     |
| NC21 | feito                                                                                                         | `Nucleo.CODIGOS_ERRO_EMAIL`, `email/smtp.ts`                | E, S                                  |
| NC22 | feito (cliente próprio sobre `node:net`/`node:tls`)                                                           | `email/smtp.ts`                                             | E (cada roteiro do SMTP falso)        |
| NC23 | feito                                                                                                         | `email/mensagem.ts`                                         | E (byte a byte)                       |
| NC24 | feito                                                                                                         | `htmlParaTexto`                                             | E                                     |
| NC25 | feito                                                                                                         | `codificarCabecalho`                                        | E                                     |
| NC26 | feito com XN6 (o aviso do envio desligado é o mesmo texto, sem destinatário)                                  | `email/envio.ts`, `email/fila.ts`                           | S, Ta                                 |
| NC27 | feito com XN9 (PDN1 corrigido)                                                                                | `email/casca.ts`                                            | E (byte a byte, logo à parte)         |
| NC28 | feito com XN8                                                                                                 | `normalizarCampoCasca`                                      | E                                     |
| NC29 | feito                                                                                                         | `email/segredo.ts`                                          | E (os dois sentidos)                  |
| NC30 | feito                                                                                                         | `enfileirar`, `enfileirarVarios`, `enfileirarTeste`         | Fi                                    |
| NC31 | feito                                                                                                         | `processarFila`                                             | Fi, S, Ta (corrida)                   |
| NC32 | feito (PDN4 corrigido na estatística)                                                                         | `estatisticaDaFila`, `recentesDaFila`, `reenfileirarFalhas` | Fi                                    |
| NC33 | feito como a tarefa `fila-email` (`TAREFAS_FILA_LIMITE`, padrão 300); "Processar agora" na etapa 3            | `tarefas/filaEmail.ts`                                      | Ta                                    |
| NC34 | já portado (`nucleo/auditoria.ts`); usado pela limpeza e pelo `audit.ip_revelado`                             | —                                                           | A, Ta                                 |
| NC35 | já portado                                                                                                    | —                                                           | —                                     |
| NC36 | dados feitos com XN10, XN11 e PDN3 (`GET /admin/auditoria`, `POST /admin/auditoria/:id/ip`); tela feita (§13) | `rotas/auditoria.ts`                                        | A, R                                  |
| NC37 | dados feitos (`GET /admin/auditoria/recentes`); o cartão na Visão geral feito (§13)                           | `rotas/auditoria.ts`                                        | A, R                                  |
| NC38 | feito (nada das notificações audita; nada desta etapa lê o canal de denúncias)                                | —                                                           | R                                     |
| NC39 | feito                                                                                                         | `nucleo/limpeza.ts`                                         | L                                     |
| NC40 | feito                                                                                                         | `Nucleo.prazoDoAlvo`                                        | L                                     |
| NC41 | feito                                                                                                         | `tarefas/limpeza.ts`                                        | Ta                                    |
| NC42 | feito                                                                                                         | `executarLimpeza`                                           | L, Ta                                 |
| NC43 | feito (lotes de 2 000, teto de 500 000)                                                                       | `executarLimpeza`                                           | L (mais de 2 000 linhas)              |
| NC44 | feito com XN13                                                                                                | `executarLimpeza`                                           | L                                     |
| NC45 | feito (PDN2 corrigido na simulação)                                                                           | `executarLimpeza`                                           | L                                     |
| NC46 | etapa 3 (backup, N7)                                                                                          | —                                                           | —                                     |
| NC47 | etapa 3 (tela); a trava que ela usa já existe (`pegarTrava`)                                                  | —                                                           | —                                     |
| NC48 | feito por tarefa com XN12 (o backup agendado e a sonda de exposição são da etapa 3)                           | `tarefas/`                                                  | Ta                                    |
| NC49 | feito com XN14                                                                                                | `tarefas/executor.ts`                                       | Ta                                    |
| NC50 | feito com XN15 (as tarefas do `jobs` de cada `defineModule`; nenhum módulo declara uma ainda)                 | `tarefas/executor.ts`                                       | Ta                                    |
| NC51 | etapa 11 (um timer por tarefa a partir do `--listar`)                                                         | —                                                           | —                                     |
| NC52 | não portado (sai; plano §8.5)                                                                                 | —                                                           | —                                     |
| NC53 | feito como perfil (as rotas do RH são da etapa 6)                                                             | `arquivos/perfis.ts`                                        | Ar                                    |
| NC54 | feito                                                                                                         | `caminhoDoToken`                                            | Ar                                    |
| NC55 | feito como serviço (`baixarPorTipo`, `permDaRotaDeDownload`); as rotas nascem com o RH (etapa 6)              | `arquivos/download.ts`                                      | Ar (módulo de teste)                  |
| NC56 | feito como perfil                                                                                             | `arquivos/perfis.ts`                                        | Ar                                    |
| NC57 | feito como perfil                                                                                             | `arquivos/perfis.ts`                                        | Ar                                    |
| NC58 | feito, sem mudar o comportamento de Documentos                                                                | `modulos/documentos/arquivos.ts` sobre `nucleo/arquivos/`   | Doc                                   |
| NC59 | feito                                                                                                         | `arquivos/raizes.ts`                                        | Ar                                    |
| NC60 | feito                                                                                                         | `lerConsultaPhp`, `traduzirEnderecoAntigo`                  | T (× `parse_str` e filtros do PHP)    |
| NC61 | feito                                                                                                         | `modulos/documentos/enderecosAntigos.ts`                    | T                                     |
| NC62 | feito                                                                                                         | `modulos/intranet/enderecosAntigos.ts`                      | T                                     |
| NC63 | feito                                                                                                         | `mapaDoNucleo`                                              | T                                     |
| NC64 | feito                                                                                                         | `destinoDoLink`                                             | T (consultas e links sorteados)       |

As divergências XN1–XN19 estão todas no código, cada uma com o comentário
que a cita e coberta pelos testes indicados acima.

### 12.2 Decisões da construção

- **`ADMIN_GLOBAL`** (`'@admin-global'`, em `tipos.ts`) é aceito pela
  negação por padrão como o `QUALQUER_USUARIO`; o contexto autenticado
  recusa com 403 `permissao` e o texto de NC36. Só rotas do núcleo: uma rota
  de módulo que o declare faz o servidor recusar subir.
- **`naoRenovaSessao`** (opção nova do `config` da rota): o feed e a
  contagem leem a sessão com `sessoes.ler(id, { renovar: false })`, sem
  tocar a última atividade (XN3); o teto absoluto continua.
- **XN4 em toda leitura e gravação da pessoa**: contagem, últimas, feed,
  abrir, marcar uma e marcar todas usam o mesmo filtro (`visivelAgora`).
  Antes da hora cheia seguinte, a notificação do canal não é contada, nem
  marcada, nem aberta (404), e nunca entra em `novas`.
- **`/notificacoes/:id/lida`** de outra pessoa ou inexistente → 404 (o PHP
  não fazia nada e devolvia a contagem): igual ao abrir, e a resposta não
  diz se o id existe.
- **Tradutor**: os mapas vêm do `defineModule` (campo `enderecosAntigos`),
  então as funções recebem a lista de módulos —
  `traduzirEnderecoAntigo(query, { basePath, modulos })` e
  `destinoDoLink(link, { appUrl, basePath, modulos })`. Link absoluto só do
  mesmo host do `APP_URL`, sem usuário/senha e com o caminho terminando em
  `index.php`; o fragmento é descartado; todo destino passa pelo
  `Nucleo.DestinoTraduzido` (começa por `<BASE_PATH>/`, sem `//` nem
  esquema).
- **`APP_KEY` vazio** conta como `app.key` ausente: a chave da cifra sai de
  "sem-chave", como o `Config::get('app.key', 'sem-chave')` do PHP. Vale só
  para a `app.key` **ausente** (fid1-04): presente e vazia (ou `null`), o
  PHP cifra com a chave vazia, que nenhum `APP_KEY` reproduz; em produção a
  fila-email recusa `APP_KEY` vazio e o `provisionar.sh` avisa a `app.key`
  vazia (XN22, §16).
- **`MAIL_*` vazio = ausente** (vale `settings`, depois o padrão de
  fábrica). Por isso o "sem criptografia" (o `''` do PHP) é
  `MAIL_ENCRYPTION=nenhuma`.
- **XN8 também na primária herdada da marca**: a cor que a casca toma de
  `brand.*` é normalizada na leitura como as de `mail.layout.*`.
- **SMTP**: o fim da conversa manda o `QUIT` e fecha com `end()`, como o
  PHP (fechar direto descartava o `QUIT`). O `ca` do certificado de teste só
  entra por parâmetro, nunca por configuração. Nos diferenciais, o trecho do
  texto de erro que vem da biblioteca TLS (OpenSSL do PHP × o do Node) é
  comparado pelo começo; o código, as etapas, os comandos e o resto da
  transcrição são iguais.
- **Limpeza recusada** (sem o comprovante do backup do dia): grava o
  registro `recusada` com as contagens da simulação e sai com 3;
  `cleanup.last_run_*` e a auditoria `cleanup.run` só na execução de
  verdade; `--simular` nunca grava marcas. `LIMPEZA_EXIGE_BACKUP=0` é
  recusado com `NODE_ENV=production`.
- **Registro de execução**: conferido pelo `Nucleo.RegistroExecucao` antes
  de gravar; a falha imprime só `tarefa=<nome> erro=<classe>
codigo=<código do banco>` (nunca a mensagem). `UNIFICAR_VERSAO` (opcional)
  vai no campo `versao`.
- **Documentos sobre o serviço de arquivos**: `modulos/documentos/arquivos.ts`
  mantém os mesmos nomes e assinaturas, agora finos sobre `nucleo/arquivos/`
  (perfil `PERFIL_DOCUMENTOS`); os testes de Documentos passam sem mudança.

### 12.3 Testes desta etapa

| Arquivo (`apps/api/test/`)                | Testes | O que cobre                                                                                                                                                                                |
| ----------------------------------------- | -----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `diferencial/nucleo-email.test.ts`        |     37 | endereço, limpeza e ocultação de segredos; cifra PHP→Node e Node→PHP; texto e cabeçalho; casca byte a byte (XN8, PDN1); configuração efetiva; cada roteiro do SMTP falso (§4.5)            |
| `diferencial/nucleo-fila.test.ts`         |      7 | enfileirar; `MailQueue::process` × `processarFila` com as mesmas linhas e o mesmo SMTP falso; estatística (PDN4); reenfileirar                                                             |
| `diferencial/nucleo-limpeza.test.ts`      |      3 | prazos; `Cleanup::run` × tarefa `limpeza` nas duas cópias (os ids que sobram); simulação (PDN2)                                                                                            |
| `diferencial/nucleo-notificacoes.test.ts` |      5 | contagem, últimas, feed e intervalos × PHP; gravação × `Notifications::add` e `Complaint::notifyCommittee` (XN16); canal (XN4)                                                             |
| `diferencial/nucleo-tradutor.test.ts`     |     74 | cada padrão dos mapas; os links de NC16; `parse_str` e filtros × PHP; consultas e links sorteados nunca saem do domínio                                                                    |
| `diferencial/nucleo-auditoria.test.ts`    |      5 | a tela do PHP × a rota: linhas, ordem, data, usuário, módulo, entidade; filtro (PDN3); IP mascarado; atividade recente                                                                     |
| `integracao/nucleo-rotas.test.ts`         |     15 | matriz de acesso das rotas de §3.1; CSRF; 404 de outra pessoa; link cru nunca na resposta; feed sem renovar a sessão; canal; tetos; revelar o IP audita                                    |
| `integracao/nucleo-tarefas.test.ts`       |      9 | executor ausente/php; tarefa desconhecida; registro de tarefas; trava ocupada e duas execuções ao mesmo tempo; comprovante ausente, de ontem, do futuro, ilegível e de hoje; falha no meio |
| `integracao/nucleo-fila-smtp.test.ts`     |      5 | entrega com a casca; 450 até a 3ª tentativa; retida (AUTH) sem gastar tentativa e saindo depois; desabilitada; duas rodadas ao mesmo tempo; log só com id e código                         |
| `integracao/nucleo-arquivos.test.ts`      |     16 | tokens com `..`, NUL, absoluto, esquema, link para fora, outra raiz e `complaints/`; perfis pelo MIME real; download por tipo sem a permissão do tipo; envio do RH, tetos e CSRF           |

LGPD nos testes: só dados fictícios (`@example.com`); o log da fila, a saída
das tarefas e o registro de execução são capturados e conferidos sem
endereço, assunto ou conteúdo. O SMTP é sempre o falso local
(`test/apoio/smtpFalso.ts`, com certificado gerado pelo `openssl` na hora).
O harness PHP é `test/diferencial/php/nucleo.php`; os diferenciais rodam no PHP do sistema (8.3) e passaram também no 8.4 da produção (`PHP_BIN=/opt/php84/bin/php`, 131 testes); as cópias do banco dos
diferenciais de fila e limpeza (`<banco>_fila_php`, `_fila_node`,
`_limp_php`, `_limp_node`) são criadas e apagadas pelo próprio teste.

Ficaram para depois, de propósito: o diferencial de arquivos de §7.1 contra
o `Upload::resolvePath` do RH (as regras estão portadas e testadas em **Ar**;
a comparação com o PHP entra com as rotas do RH, na etapa 6) e o e2e de
§7.3 (feito na etapa Web, §13.3).

### 12.4 O que ficou para a publicação e as etapas seguintes

- **Etapa Deploy (12/12/2026):** os dois itens abaixo foram feitos (§14).
- **`deploy/vps` não mudou nesta etapa.** O `webapp.env.modelo` continua sem
  as variáveis de §3.6 — o `implantacao.test.ts` ainda garante "nenhum SMTP
  no modelo" e muda junto, na etapa de publicação, com a unit
  `unificar-tarefa@.service`, os timers a partir do `--listar` e o
  comprovante no `backup.sh` (§4.2). O `.env.example` do desenvolvimento já
  traz as variáveis novas, vazias.
- **Privilégios** (§3.8): as rotas e as tarefas leem e gravam
  `notifications`, `audit_log`, `settings`, `mail_queue`, `mail_tests`,
  `password_resets`, `login_attempts` e `doc_document_history`; o
  `webapp-privilegios.txt` não mudou (levantamento único na etapa 11).
- **Telas** (etapa Telas): sino, avisos de canto, tela geral e auditoria —
  feitas na etapa Web (§13).
- **Encaixes prontos**: `jobs` no `defineModule` (etapas 2, 6 e 7);
  `pegarTrava`/`soltarTrava`, `processarFila`, `reenfileirarFalhas`,
  `estatisticaDaFila`, `recentesDaFila`, `enfileirarTeste` e
  `executarLimpeza` para as telas de e-mail e limpeza (etapa 3);
  `BACKUP_COMPROVANTE` e `BACKUP_DIR` para o backup N7 (etapa 3); os perfis
  de arquivo e o `baixarPorTipo` para RH, chat e manutenção.

---

## 13. Estado na web (etapa Web)

A etapa Web (12/12/2026) construiu as telas desta etapa sobre as rotas de
§3.1, comparando com o PHP rodando no mesmo banco (`php -S`, mesma conta,
mesmo gesto, a 1280 px e a 390 px): o **sino unificado no Shell** (contador,
lista, "marcar todas como lidas", "ver todas" e os avisos de canto), a
**tela geral de notificações**, o **log de auditoria** e a **Visão geral** da
Administração com a atividade recente. O contador que Documentos tinha no
topo (`SinoDosDocumentos`, D121) saiu: o do topo é o do sino unificado, em
todas as telas.

Código (`apps/web/src/`):

- `notificacoes.ts` — o poller (`useFeedDeNotificacoes`, uma consulta do
  TanStack Query com a chave `['nucleo','notificacoes','feed']`), as
  novidades calculadas no navegador (`novidadesDoFeed`), o tempo relativo,
  a conferência do destino antes de seguir (`rotaDoDestino`) e as ações
  (abrir, marcar todas, atualizar as consultas de notificações).
- `componentes/Sino.tsx` — o sino do topo, os avisos de canto
  (`AvisosDeCanto`) e o gesto de abrir (`useAbrirNotificacao`), usado pelo
  sino, pelos avisos e pela tela geral.
- `paginas/Notificacoes.tsx` — a tela geral (`/notificacoes`).
- `paginas/admin/Auditoria.tsx` — o log (`/admin/auditoria`).
- `paginas/admin/VisaoGeral.tsx` — a Visão geral (`/admin`).
- `menus.ts` — a seção "Administração" do menu (Visão geral; Auditoria só
  para o admin global) e `podeAdministrar` (o `AdminPanel::canAccess`, que
  também mostra o item "Administração" no menu do usuário, como o
  `admin_link` do `core/views/layout.php`).
- `estilos/portal.css` — o recorte de `assets/core/app.css` do sino
  (161-186) e dos avisos de canto (737-773).

### 13.1 Requisitos na tela

"Feito" = na tela e coberto pelo e2e indicado: **Nn** =
`e2e/nucleo-notificacoes.spec.ts`; **Na** = `e2e/nucleo-auditoria.spec.ts`;
**Dl** = `e2e/documentos-listas.spec.ts` (o contador do topo de Documentos,
agora o do sino).

| NC / XN   | Na web                                                                                                                                                                                                                                                                                                                              | E2E    |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| NC5, XN5  | feito: o sino lê o feed (`?desde=` = o maior id já visto); só o destino traduzido chega à tela                                                                                                                                                                                                                                      | Nn     |
| NC6       | feito: os intervalos vêm do feed (`settings`), presos às faixas do PHP; sem resposta ainda, 5 s / 20 s                                                                                                                                                                                                                              | Nn     |
| NC7, XN2  | feito: "marcar todas como lidas" no sino e na tela geral, POST com CSRF; a tela fica onde está e o contador muda na hora. Marcar **uma** só existe abrindo (o PHP também não tem botão para isso; a rota `POST /notificacoes/:id/lida` fica para as telas de módulo)                                                                | Nn, Dl |
| NC9, XN1  | feito no sino, nos avisos e na tela geral: abrir marca como lida pelo servidor e segue só para rota interna (tela pelo roteador; endereço da API, como um download, por navegação no mesmo domínio); sem destino, a tela geral com o aviso "Esta notificação não tem um endereço no sistema."                                       | Nn     |
| NC11      | feito: título, ícone, botão, selo do módulo (ou "portal"), título, data `dd/mm/aaaa hh:mm`, mensagem esmaecida, negrito nas não lidas, "Nenhuma notificação."; sem menu lateral; nenhuma remoção                                                                                                                                    | Nn     |
| NC12      | feito: ícone, `aria-label` ("Notificações" ou "Notificações: N não lidas"), contador escondido em 0 e "99+" acima de 99, menu com cabeçalho, as 10 últimas (selo, título, tempo; não lida em negrito, lida esmaecida), "ver todas"                                                                                                  | Nn, Dl |
| NC13      | feito: um poller só para a aba (os módulos leem o mesmo feed pelo gancho), intervalos do servidor, recuo `min(base·2^falhas, 120 s)`, nunca dois pedidos ao mesmo tempo, voltar à aba busca na hora, abrir o sino busca antes, a primeira resposta (e a primeira depois de trocar de pessoa) não anuncia, até 3 avisos por resposta | Nn     |
| NC14      | feito: caixa `aria-live="polite"`, título (ou "Notificação") e mensagem; com destino, `role="link"`, `tabindex="0"`, Enter abre; some em 8 s (+300 ms de saída)                                                                                                                                                                     | Nn     |
| NC15, XN4 | feito: a do canal não aparece antes da hora cheia seguinte (servidor) e nunca vira aviso de canto (`semAviso`, §13.2), mesmo quando fica visível depois da primeira resposta                                                                                                                                                        | Nn     |
| NC36      | feito: só o admin global (os outros recebem "Acesso restrito aos administradores da plataforma.", sem pedir nada à API); título, filtro que troca na hora, colunas do PHP, `dd/mm/aaaa hh:mm:ss`, "—" sem usuário, selo "core" sem módulo                                                                                           | Na     |
| XN10      | feito: IP mascarado na lista ("—" quando vazio); "Mostrar IP" revela o daquela linha e grava `audit.ip_revelado`                                                                                                                                                                                                                    | Na     |
| XN11      | feito: 50 por página, "Mais antigos" e "Mais recentes" (o cursor fica no endereço: voltar do navegador funciona)                                                                                                                                                                                                                    | Na     |
| PDN3      | feito: o filtro "core" mostra as linhas sem módulo                                                                                                                                                                                                                                                                                  | Na     |
| NC37      | feito: o cartão "Atividade recente" (12 linhas, `dd/mm hh:mm`, selo "core" sem módulo) na Visão geral do admin global; os números do topo e o alerta da fila ficam para a etapa 3 (§13.4)                                                                                                                                           | Na     |
| NC38      | feito: nenhuma tela desta etapa audita, fora "Mostrar IP"                                                                                                                                                                                                                                                                           | Na     |

### 13.2 Decisões da construção (web)

- **`semAviso` no feed** (contrato `Nucleo.FeedNotificacoes` e `feed()` da
  API; testes em `packages/shared/test/nucleo.test.ts` e
  `integracao/nucleo-rotas.test.ts`): os ids, entre os itens, que a tela
  nunca anuncia — os do canal de denúncias. O sino calcula as novidades no
  navegador, como o `app.js` (com a caixa vazia na primeira carga, `desde`
  fica 0 e o servidor não manda `novas`), e o link cru não chega à tela
  (XN5): sem essa lista, uma notificação do canal que fica visível na hora
  cheia viraria aviso de canto. Os diferenciais do feed contra o PHP não
  mudam (comparam itens e `novas`).
- **Item sem destino no sino**: no PHP, item sem link aponta para `#` e não
  faz nada; no app, todo item abre pelo servidor (marca como lida) e, sem
  destino, vai à tela geral com o aviso — a tela não sabe se faltava o link
  ou se o módulo ainda não foi portado, porque o link cru não sai do
  servidor (XN5).
- **Sem "remover" e sem "marcar como lida" por item** no sino e na tela
  geral, como no PHP (NC11). A tela de Documentos continua com os dois
  (D117–D120), e as ações dela refazem toda consulta de notificações (o
  `PortalNotificacoes.atualizar()` do `assets/documentos/app.js`): o
  contador do topo muda junto.
- **Tempo relativo acima de 24 h**: `dd/mm/aaaa` do dia gravado em São Paulo
  (o `app.js` usava o fuso do navegador); a data da tela geral é recortada
  do texto, como as outras telas do app (`formatos.ts`).
- **Avisos de canto**: com o ponteiro em cima ou o foco dentro, o aviso
  espera (só volta a contar os 8 s quando sai); Esc no aviso focado o
  fecha. Acréscimos de acessibilidade (WCAG 2.2.1); a aparência e o resto
  do comportamento são os do PHP. Sair (ou outra pessoa entrar no mesmo
  navegador) limpa os avisos da pessoa anterior.
- **Teclado no sino** (o dropdown do Bootstrap, sem o JavaScript dele):
  Enter/Espaço abre e busca; seta para baixo abre e vai ao primeiro item;
  setas andam pelo menu; Esc fecha e devolve o foco ao sino; clique fora
  fecha.
- **Celular**: como no PHP, o sino fica no menu do topo (hambúrguer), só
  com o ícone; o nome e as não lidas vão no `aria-label`.
- **Sessão**: com 401 o poller para (o shell mostra a faixa "Sua sessão
  terminou") e recomeça quando o `/me` volta ou a aba volta ao foco; o feed
  continua sem renovar a sessão (XN3).
- **Visão geral** (`/admin`): volta ao menu da Administração (a etapa 0 a
  tinha tirado por falta de tela), com o que esta etapa tem — a atividade
  recente (admin global) e os cartões de "Configuração dos módulos"
  (`admin_module_cards`: Documentos, com as abas que a pessoa alcança,
  inclusive a escondida "Usuários do setor", como o `AdminPanel::tabsFor`);
  para quem entra só por um módulo ou pelos layouts, o título
  "Administração" e o texto do PHP. Sem acesso: 403 com o texto do PHP.
- **Auditoria**: o filtro ganhou um rótulo para o leitor de tela (o PHP não
  tinha); tabela vazia diz "Nenhum registro de auditoria."; no celular, cada
  linha vira um cartão (`tabela-empilhada`), sem rolagem lateral.
- **Mudanças em e2e existentes** (a tela mudou, o que o teste prova não):
  `documentos-listas` (o contador do topo é o do sino), `layouts` (o menu da
  Administração com a seção "Administração") e `documentos-interoperacao`
  (que fica até a virada, plano §6 item 10): as não lidas **do módulo** são
  comparadas pela contagem do módulo no app × `notifications/count` do PHP,
  e o sino do topo × `m=auth&a=notifications_count` — os dois lados contam
  todos os módulos.

### 13.3 Testes desta etapa (web)

| Arquivo (`apps/web/e2e/`)     | Testes | O que cobre                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------- | -----: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nucleo-notificacoes.spec.ts` |      7 | `notificar()` (o mesmo serviço dos módulos, link no formato antigo) → contador, lista, aviso de canto na rodada seguinte, nenhum aviso na primeira carga; abrir pelo aviso leva ao documento (`url=documents%2Fview`) e marca como lida; módulo não portado → tela geral com o aviso; marcar todas; tela geral; vazia; canal de denúncias; link da Intranet; teclado; celular; service worker sem `/api` |
| `nucleo-auditoria.spec.ts`    |      3 | admin global: Visão geral com 12 linhas, log com filtro, 50 por página, "Mais antigos"/"Mais recentes", IP mascarado, "Mostrar IP" gravando `audit.ip_revelado`, filtro "core" com as linhas sem módulo; sem a permissão: sem item, 403 na tela e na API (o IP não sai), sem "Administração" para quem não alcança nada; celular                                                                         |

Contas novas no preparo (`e2e/apoio/contas.ts`): a leitora do núcleo (lê
Documentos; entra no setor Enfermagem só durante o
`nucleo-notificacoes.spec.ts`, para as contagens de usuários do setor dos e2e
de Documentos não mudarem), o gestor (entra na Administração pelo
painel de Documentos, sem ser admin global) e uma conta sem notificação;
`e2e/apoio/nucleo.ts` cria as notificações pelo `notificar()` da API e as
linhas de auditoria no formato do `Core\Audit`, tudo marcado e apagado no
fim e no `preparar.ts`. Dados fictícios: e-mails `@example.com`, IPs de
documentação (`192.0.2.0/24`).

Comparação com o PHP (o mesmo banco, a mesma conta admin, `php -S` na porta
8203): o sino, a tela geral, o log e a Visão geral saem com as mesmas classes
e a mesma aparência; as diferenças vistas são as das divergências (IP
mascarado e "Mostrar IP", "Mais antigos", "—" no IP vazio) e o que ainda não
existe no app (os números do topo da Visão geral, os itens do admin global
que não são desta etapa, os módulos não portados no topo e nos cartões).

### 13.4 O que ficou para as etapas seguintes

- **Etapa 3**: os quatro números da Visão geral (Usuários, Ativos, Grupos,
  Contas Moodle) e o alerta da fila de e-mails; a tela de Configurações com
  os intervalos do sino (`notifications.poll_active`/`poll_idle`); os
  outros itens do admin global no menu.
- **Decisão do dono** (§4.3): IP mascarado com revelação auditada (o que
  está feito) ou restrito por permissão.
- **Módulos**: cada porte acrescenta os mapas de endereços antigos dele
  (NC64); as notificações que hoje caem na tela geral com o aviso passam a
  abrir a tela do módulo sem mudar nada no sino.

---

## 14. Estado na publicação (etapa Deploy)

A etapa Deploy (12/12/2026) preparou o `deploy/vps` para os serviços desta
etapa **sem ligar nada em produção**: a produção continua com
`WEBAPP_PUBLICAR=0` até o dia da virada (plano §8.1), as tarefas são
instaladas desligadas (`TAREFAS_NODE=0`) e o `cron.executor` continua `php`.
O runbook está em `deploy/vps/README.md`, seção 20, "Tarefas agendadas do
app novo"; o plano, em `migracao-total.md` §4.2, §8.5, §8.11 e §8.12.

### 14.1 O que foi feito

| Item                                                     | Onde (`deploy/vps/`)                                                                                                                      | Prova                                                                                                                                          |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit modelo das tarefas                                  | `systemd/unificar-tarefa@.service`                                                                                                        | `systemd-analyze verify` e `security` (2.7 OK); `implantacao.test.ts` (a mesma caixa da unit da API, chave por chave)                          |
| Um timer por tarefa do `--listar`, `Persistent=true`     | `systemd/unificar-tarefa@fila-email.timer` (`*:0/5`), `unificar-tarefa@limpeza.timer` (`*-*-* 04:20`)                                     | `implantacao.test.ts` (cada tarefa de `listarTarefas()` tem timer com a agenda dela); `provisionar.sh` e `publicar.sh` avisam tarefa sem timer |
| Saída de rede só para o SMTP                             | `unificar-tarefa@fila-email.service.d/smtp.conf`, `lib/webapp.sh` (`webapp_smtp_rede`)                                                    | testes da função no `implantacao.test.ts`; no ensaio, `IPAddressAllow` do SMTP de teste                                                        |
| Limpeza depois do backup do dia                          | `unificar-tarefa@limpeza.service.d/limpeza.conf` (`After=`), `backup.sh` (comprovante), `systemd/unificar-backup.service`                 | `implantacao.test.ts` (o formato do `printf` é lido por `Nucleo.ComprovanteBackup`); ensaio `backup` e `tarefas`                               |
| Aviso de falha                                           | `systemd/unificar-tarefa-falhou@.service`, `tarefa-falhou.sh` (`MONITOR_TAREFAS_URL`)                                                     | `systemd-analyze verify` (carregado pelo `OnFailure=`)                                                                                         |
| Privilégios do banco por coluna e a visão das tarefas    | `mariadb/webapp-privilegios.txt`, `mariadb/webapp-visoes.sql` (`unificar_webapp_configuracoes`)                                           | `usuario-do-banco.test.ts`: o núcleo inteiro com o usuário restrito; o banco recusa o que ficou de fora                                        |
| `webapp.env.modelo`                                      | seção "Serviços do núcleo": `APP_KEY`, `MAIL_*`, `MAIL_LOCK`, `TAREFAS_FILA_LIMITE`, `DB_CONFIGURACOES_PELA_VISAO`, `BACKUP_COMPROVANTE`… | `implantacao.test.ts` (vazios, a nota de que `APP_KEY` tem de ser a `app.key` do `config.php`)                                                 |
| `APP_KEY` × `app.key`                                    | `lib/webapp.sh` (`webapp_conferir_app_key`), `provisionar.sh`                                                                             | comparadas pelo sha256, sem mostrar; testada no `implantacao.test.ts` e no ensaio                                                              |
| Executor único e `ACCOUNT LOCK` (plano §8.5), preparados | `executor.sh` (`unificar-executor`)                                                                                                       | ensaio `tarefas`; o `provisionar.sh` não religa o `unificar-cron.timer` com o executor `node`                                                  |
| Smoke                                                    | `smoke-test.sh --tarefas`; `--app` com 401 nas rotas novas (notificações e auditoria)                                                     | ensaio                                                                                                                                         |
| Ensaio local                                             | `ensaio/ensaio-local.sh tarefas` (também no `tudo-webapp`)                                                                                | §14.3                                                                                                                                          |

No código do Node, uma mudança só: as gravações em `settings` (o registro das
tarefas e as marcas da limpeza) passam por `tabelaDeConfiguracoes(config)`
(`nucleo/settings.ts`), que devolve a visão com `DB_CONFIGURACOES_PELA_VISAO=1`
(produção) e `settings` sem ela (desenvolvimento e testes, como antes).

### 14.2 Decisões da publicação

- **`settings` pela visão.** O MariaDB não tem GRANT por linha: com UPDATE em
  `settings`, um Node invadido trocaria o `cron.executor`, a configuração do
  SMTP ou a marca do portal. A visão `unificar_webapp_configuracoes`
  (`SQL SECURITY DEFINER`, `WITH CASCADED CHECK OPTION`) só enxerga
  `tarefas.%` e `cleanup.last_run_at`/`cleanup.last_run_count`; o
  `INSERT ... ON DUPLICATE KEY UPDATE` pede UPDATE também em `setting_key`
  (conferido no MariaDB), e o `CHECK OPTION` impede usar isso para mover uma
  linha para fora da visão (`ER_VIEW_CHECK_FAILED`, testado). Mesmo padrão da
  visão de contas (pdf2-04).
- **Diferenças para o planejado em §3.8**, cada uma pelo que o código faz:
  `notifications` com INSERT nas 9 colunas (o INSERT do Drizzle cita todas;
  as sem valor vão como `DEFAULT`); `mail_queue` por coluna, sem UPDATE de
  destinatário, assunto ou corpo e sem ler `to_name`/`ref_type`/`ref_id`;
  `mail_tests` e `password_resets` só `SELECT(created_at)` e DELETE (nada
  mais é lido nesta etapa); `doc_document_history` **sem** DELETE (o prazo do
  PHP é "nunca"; com um prazo gravado à mão o alvo sai com erro de
  privilégio no registro, sem parar os outros); `settings` só pela visão.
  **Correção (revisão 2, fid2-02):** a premissa do "à mão" estava errada — a
  tela de Limpeza do PHP grava `cleanup.doc_history_days` (no mínimo 365
  dias), e com ele o PHP apaga e o Node não apagava. Agora a limpeza apaga
  pela visão `unificar_webapp_historico_doc_vencido` (piso de 365 dias),
  ainda sem DELETE direto (§17). **Correção das correções (vc-seg-03):** o
  piso fixo deixava a visão enxergar o que passou de 365 dias mesmo com o
  prazo "nunca" (o padrão) ou com um prazo maior gravado; as três visões
  leem agora o prazo gravado, com o padrão e o piso do PHP (§18).
- **Rede por endereço resolvido no provisionamento.** `IPAddressAllow` não
  aceita nome. O `provisionar.sh` resolve o servidor da tela (ou o
  `MAIL_HOST` com `MAIL_LOCK=1`) e grava os endereços; `TAREFAS_SMTP_REDE`
  fixa redes de um provedor que muda de endereço, ou `qualquer`. O DNS sai
  pelo resolvedor local (`127.0.0.53`, dentro de `localhost`).
- **Três trancas na ordem backup → limpeza**: o horário (02:40 e 04:20), o
  `After=unificar-backup.service` sem `Requires=` (que dispararia um backup
  a cada limpeza) e o comprovante do dia, que é a que vale.
- **`RestrictNamespaces=yes`** nas tarefas (a API precisa de `user pid net`
  só pelo Chromium) e famílias de endereço sem `AF_NETLINK`; nenhuma
  `ReadWritePaths` (a limpeza ganha as pastas de logs e de restos do backup
  só no modo sem PHP, quando o `webapp.env` as define).
- **Monitoramento à parte** (`MONITOR_TAREFAS_URL`, só `/fail`): a
  verificação do backup espera um ping por dia; misturar avisos de outra
  rotina nela confundiria as duas.
- **Saída 0 para "executor é o PHP" e "trava ocupada"**: não é falha, e um
  timer ligado por engano antes da virada não encheria o `systemctl
--failed`.
- **`ACCOUNT LOCK` preparado, não aplicado**: o `unificar-executor
travar-php` recusa com o PHP-FPM ou o `unificar-cron` no ar e avisa das
  conexões que ficaram abertas (o lock só barra as novas). A alternativa
  opcional de §8.5 (três linhas no `cron.php`) não foi feita: o PHP é só
  leitura nesta etapa, e o lock já basta.

### 14.3 Testes e ensaio desta etapa

- `implantacao.test.ts`: as duas seções novas ("serviços do núcleo no
  webapp.env.modelo" e "tarefas agendadas") — a unit modelo com a mesma
  caixa da API, um timer por tarefa com a agenda do código, os complementos,
  as funções `webapp_smtp_rede`, `webapp_limpeza_escrita` e
  `webapp_conferir_app_key`, o comprovante com o mesmo caminho no
  `provisionar.sh` e no `backup.sh`, e o `provisionar.sh` só ligando os
  timers com `TAREFAS_NODE=1`.
- `usuario-do-banco.test.ts`: o teste "núcleo (etapa 1) com esse usuário"
  roda, com os GRANT da lista num usuário descartável e
  `DB_CONFIGURACOES_PELA_VISAO=1`, o `notificar`, o sino, a tela geral, a
  auditoria (lista, filtro "core", recentes, "Mostrar IP" auditado), a
  `fila-email` pelo executor com um SMTP falso, a `limpeza` apagando o que
  passou do prazo em cada tabela e o registro pela visão; e confere a saída
  das tarefas sem destinatário, assunto ou nome. O teste de recusas cobre
  `details` da auditoria, `settings` direto, chave de fora pela visão,
  reescrever uma mensagem da fila e apagar a linha do tempo.
- Ensaio local (`deploy/vps/ensaio/ensaio-local.sh`, sem systemd no
  contêiner; a caixa da unit imitada): `validar` (as units de produção,
  `systemd-analyze verify` e `security`), `webapp` (build com
  `dist/tarefas.js`, `APP_KEY` conferido), `backup` (o comprovante gravado
  de dentro da caixa da unit do backup) e `tarefas` — executor `php` e
  ausente sem efeito; `unificar-executor node`; a fila entregando a um SMTP
  de teste local que só conta; a trava; a limpeza recusada sem o comprovante
  (saída 3, nada apagado) e feita com ele, apagando uma linha fictícia
  vencida em cada uma das seis tabelas pelo usuário de banco de produção
  (retomada de 22/12/2026); `smoke-test.sh --tarefas` (84 conferências);
  o `ACCOUNT LOCK` recusando o `cron.php` real (PDN10); o retorno ao
  executor `php`.

### 14.4 Pendências

- ~~**Cadência × tentativas da fila (decisão do dono, antes de
  `TAREFAS_NODE=1`).**~~ **Decidido pelo dono em 23/12/2026: espaçar as
  tentativas** — 60 min entre uma tentativa que falhou e a próxima, com a
  marca no `reserved_at` (XN31, §21). O texto de antes: a fila não espera
  entre tentativas (como o PHP), e
  agora roda a cada 5 min: uma falha de conexão gasta uma tentativa por
  rodada, e a mensagem vira `failed` em cerca de 10 min (no PHP, de hora em
  hora, eram cerca de 2 h). Um SMTP fora do ar por 15 min — ou o provedor
  trocando de endereço antes do `provisionar.sh` liberar o novo — deixa
  falhadas as mensagens do período (não se perdem: o "Reenfileirar falhas"
  da etapa 3 as devolve). Caminhos: uma espera mínima entre tentativas na
  fila (mudança no Node, sem coluna nova: o `reserved_at` da última
  tentativa serve), a fila de hora em hora como no PHP, ou aceitar e
  monitorar.
- **Instalar o Node sem publicar** (plano §8.1, T-7): as tarefas só são
  instaladas com `WEBAPP_PUBLICAR=1`; o modo "instalado, não publicado" da
  produção continua a escrever (etapa 11), e com ele as tarefas passam a ser
  instaladas desligadas na produção.
- **Modo sem PHP** (etapa 11): `LIMPEZA_LOGS_DIRS` e `BACKUP_DIR` no
  `webapp.env`, o dono das pastas pelo `permissoes.sh` e as `ReadWritePaths`
  da limpeza (já geradas pelo `webapp_limpeza_escrita`).
- **Sonda de exposição** como timer diário do `smoke-test --raiz` (plano
  §4.2): fica para quando o `cron.php` sair (etapa 11).
- **PDN10** (§6): o `cron.php` com código 0 sem banco; o runbook já conta com
  isso.

---

## 15. Estado final (etapa Integrar)

A etapa Integrar (22/12/2026, retomada depois do reinício do contêiner, a
partir do commit `284c81d` e das quatro mudanças da retomada da etapa
Deploy) juntou o que as etapas anteriores entregaram e conferiu de ponta a
ponta: a rodada limpa, a fila de e-mail entre o PHP e o comando do Node, a
limpeza num banco do ambiente de testes, as notificações gravadas pelo PHP
no sino do app e as medições. Achou um defeito do PHP (PDN11, corrigido só
no app, XN20) e atualizou o estado do PDN6 (corrigido no PHP pelo
`ca279a5`). Nada foi publicado; o PHP legado e o `deploy/vps` não mudaram
nesta etapa.

### 15.1 Rodada limpa

`webapp/node_modules` e os `dist/` apagados; banco `unificar_nuc1_int`
(e2e) e `unificar_nuc1_int_test` (vitest) recriados pelo
`scripts/banco-local.php`; `pnpm install --frozen-lockfile` (571 pacotes,
nenhum novo); `pnpm typecheck`, `pnpm lint`, `pnpm verificar:permkeys` (8
módulos, 248 permissões), `pnpm test` (1 067 passaram, 4 pulados) e `pnpm
e2e` (146 passaram, porta 3203, PHP em 8204) verdes antes de qualquer
mudança desta etapa. A rodada final, com as mudanças, está em §15.8.

### 15.2 Fila de e-mail de ponta a ponta

`apps/api/test/diferencial/nucleo-fila-ponta-a-ponta.test.ts` roda o
**comando de verdade** (`tarefas.ts fila-email`, num processo à parte, com a
configuração lida do ambiente como em produção e `cron.executor = node`)
contra o `MailQueue::process` do PHP, em duas cópias do mesmo banco e com o
mesmo SMTP de teste local:

- **PHP → Node** (o que estiver pendente no dia da virada): mensagens
  enfileiradas pelo `MailQueue::enqueue`, `enqueueMany` (sem vazio e sem
  repetido) e `enqueueTest`, com a senha do SMTP cifrada pelo
  `MailSecret::hide`. Nas duas cópias: as mesmas linhas (status, tentativas,
  código, erro, caminho, reserva, `sent_at`), as mesmas mensagens no servidor
  (a casca byte a byte depois de decodificar as partes — XN20 — trocando só
  Date, Message-ID e a fronteira) e a mesma conversa SMTP, com o `AUTH LOGIN`
  da senha que o Node decifrou. Rodada a rodada, com a espera de 60 min
  passada entre elas (XN31, §21): a falha temporária (451) e a recusa (550)
  gastam uma tentativa a cada rodada feita depois da espera e viram `failed`
  na 3ª; a que volta a ser aceita sai na 2ª; a 4ª rodada não abre conexão
  nenhuma. A rodada logo depois da falha não conversa com o servidor (o PHP
  conversaria): devolve zeros e diz quantas esperam a próxima tentativa.
- **Retida**: AUTH recusado (535) e envio desligado ficam `pending` com o
  código (`AUTENTICACAO`, `DESABILITADO`), sem gastar tentativa, e saem na
  rodada seguinte ao conserto — igual nos dois.
- **Node → PHP** (o retorno): o que o Node enfileira (`enfileirar`,
  `enfileirarVarios`, `enfileirarTeste`) é a linha que o PHP gravaria, coluna
  a coluna e com os mesmos ids, a partir do mesmo estado; com a senha cifrada
  pelo Node, o PHP de retorno processa essas linhas como o comando do Node.
- Em todas: a saída do comando e o registro da execução só com números —
  nenhum endereço, assunto, nome ou senha.

O teste achou o **PDN11**: toda mensagem do PHP tem uma linha acima de 998
bytes (a casca é uma linha só, em `8bit`). Corrigido no app (XN20): as
partes vão em quoted-printable (`codificarQuotedPrintable` em
`nucleo/email/mensagem.ts`); o ponta a ponta confere que nenhuma linha do
Node passa de 998 bytes e que as do PHP passam.

### 15.3 Limpeza num banco do ambiente de testes

`apps/api/test/diferencial/nucleo-limpeza-semeado.test.ts` cria um banco
pelo `scripts/ambiente-testes.php` (os dados fictícios de todos os módulos)
e, por cima, envelhece a auditoria e o histórico semeados e acrescenta
linhas com os ids dos usuários e dos documentos semeados (3 009 de
auditoria, 404 notificações, 306 mensagens na fila, 102 testes de e-mail,
2 502 tentativas de login, 50 redefinições de senha e 207 linhas do
histórico dos documentos, com linhas a 5 minutos de cada prazo), com prazos
abaixo do piso (`10` → 90, `3` → 7, `1` → 7, `100` → 365), com texto
(`15 dias` → 15), negativo (`-5`: não limpar) e o padrão (30). Duas cópias:
o `Cleanup::run` do PHP numa, o comando `limpeza` do Node (com o comprovante
do backup do dia) na outra. Resultado: **os mesmos ids apagados em cada
tabela** e iguais aos que o teste calcula à parte com o prazo efetivo (2 466
de auditoria — dois lotes —, 187 notificações lidas, 167 mensagens, 52
testes de e-mail, 1 917 tentativas, 108 linhas do histórico, nenhuma
redefinição; as não lidas e as pendentes ficam); o mesmo retorno por alvo, o
mesmo `cleanup.last_run_count` e a mesma linha `cleanup.run` na auditoria. A
simulação (`--simular`) conta o mesmo que a do PHP, fora o `backup_tmp`
(PDN2: o Node conta as 2 pastas que apagaria). O alvo `logs` fica de fora
nos dois lados (as pastas de log do PHP são as do repositório).

### 15.4 Notificações gravadas pelo PHP no sino do app

`apps/api/test/diferencial/nucleo-sino-php.test.ts`: as rotinas dos módulos
que ainda são do PHP (`php cron.php --module=documentos`, `rh` e
`manutencao`, com as travas numa pasta do teste) gravam num banco do
ambiente de testes os formatos de verdade
(`index.php?m=documentos&url=documents%2Fview&id=3`,
`index.php?m=rh&page=employees&action=show&id=4#tabVacinas`,
`index.php?m=manutencao&page=stock&action=edit&id=2`); o
`Notifications::add` grava os outros formatos de NC16 (o absoluto do
`core_module_url`, do mesmo host e de outro, `//host`, `javascript:`, URL com
usuário e senha, chat, Intranet, a tela geral, sem endereço) e o
`Complaint::notifyCommittee` a do canal. Pela API do app, como uma pessoa:
o feed, a tela geral e o abrir de cada uma devolvem o mesmo destino; o das
rotinas de Documentos é `/app/documentos/<id>`, o da Intranet e o da tela
geral abrem as telas do app; RH, Manutenção, Meu espaço, Planejamento, chat,
outro host e os maliciosos não têm destino (a tela fica na tela geral com o
aviso); todo destino começa por `/app/`, sem esquema, `//` nem barra
invertida, e o link cru não aparece em resposta nenhuma. A do canal não é
contada, listada nem aberta antes da hora cheia seguinte (XN4).

Na tela, o e2e `nucleo-notificacoes.spec.ts` ("gravadas pelo PHP") grava
pelo `Notifications::add` o link da rotina de Documentos, um do RH e um
absoluto de outro host, abre cada um pelo sino e confere que a página nunca
sai da origem do app (o de Documentos abre o documento; os outros, a tela
geral com o aviso) e que o host de fora não aparece na página.

### 15.5 Medições

No contêiner de desenvolvimento (MariaDB e Redis locais, configuração
padrão), em cópias do banco de testes, com o `dist/tarefas.js` do build e o
SMTP de teste local. Como repetir (no VPS, num banco de teste):

```bash
pnpm --filter @unificar/api build
MEDIR_NUCLEO=1 MEDIR_NUCLEO_SAIDA=/caminho/medicoes.jsonl DB_NAME=<banco de testes> \
  npx vitest run test/integracao/nucleo-medicoes.test.ts   # em apps/api
```

(`apps/api/test/integracao/nucleo-medicoes.test.ts`: fica pulado no `pnpm
test`; cria e apaga as próprias cópias do banco; uma linha JSON por medição,
só com números.)

**Fila — 300 mensagens com a casca** (corpo de ~2 KB, `AUTH LOGIN`):

| SMTP de teste                       | Comando do Node (`fila-email`)                                        | `MailQueue::process(300)` do PHP                                     |
| ----------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------- |
| responde na hora                    | 1,35 s na tarefa (1,8 s com a partida do processo); 300 conexões SMTP | 0,84 s; 300 conexões                                                 |
| 50 ms por mensagem (no fim do DATA) | 17,0 s (17,5 s); 300 conexões                                         | 16,5 s; 300 conexões                                                 |
| pico de memória                     | 155 MiB (VmHWM do processo)                                           | 4 MiB (`memory_get_peak_usage`, só o heap do script: não comparável) |

Uma conexão por mensagem nos dois lados (o Mailer abre e fecha a cada envio;
NC22): o tempo é o do servidor SMTP. A 1 s por mensagem, as 300 da rodada
cabem nos 5 minutos da cadência; com um servidor lento (os 8 s por mensagem
que o comentário do `MailQueue::process` cita), a rodada dura mais que o
intervalo e a seguinte encontra a trava (`GET_LOCK`) e sai com 0 sem fazer
nada, e a reserva de 10 min vale por linha (NC31) — nada sai em dobro. O
pico de memória não cresce com o **número** de mensagens: é o custo de
carregar o código (o `--listar` sozinho chega a 152 MiB, quase tudo das
bibliotecas que o registro dos módulos importa); cabe no
`MemoryHigh=384M`/`MemoryMax=512M` da unit (§14). **Mas crescia com o
tamanho dos corpos** (carga1-01, achado depois desta medição, com corpos de
~2 KB): o lote inteiro era lido antes do primeiro envio, e 300 comunicados
com imagem colada (~1 MB cada) estouravam o heap de 256 MB da unit — e as
mesmas linhas derrubavam a tarefa de novo a cada expiração da reserva.
Desde a revisão (§16), cada corpo é lido só quando a linha é reivindicada, e
o lote padrão de 300 corpos de 1 MB sai com `--max-old-space-size=256`
(`integracao/nucleo-fila-memoria.test.ts`; eram 200 até a correção das
correções, que não pegavam a volta do defeito — vc-carga-01, §18). A etapa 3 (Conta e
Administração) chegou à mesma correção por conta própria (carga1-02 da
revisão dela) e acrescentou um teto de bytes por rodada,
`FILA_EMAIL.bytesPorRodada` (48 MiB), que vale **só para o "Processar
agora"** da tela (que roda dentro do processo da API): passado o teto, a
rodada do botão solta a reserva do resto (`soltarORestoDoLote`, como na
parada e no teto de tempo) (`docs/porte-administracao.md`, XA32;
`integracao/fila-envio-por-linha.test.ts`). A tarefa `fila-email` não tem
esse teto e continua mandando o lote inteiro numa execução — o lote de 300
corpos de 1 MB acima. Na junção da etapa 3 o teto chegou a valer também
para a tarefa, o que cortava esse lote em ~47 mensagens por execução (umas 7
rodadas do timer para um comunicado com imagem para 300 pessoas); a revisão
da junção (rev3-03) o deixou só no botão, para não mudar o ritmo da fila.

**Limpeza — tabelas grandes** (600 000 linhas de auditoria, 550 000
vencidas; 300 000 tentativas de login vencidas; 200 000 notificações
vencidas, 160 000 lidas; 100 000 mensagens vencidas, 90 000 enviadas):

| Medida                  | Comando do Node (`limpeza`)                                                                                                                        | `Cleanup::run(false)` do PHP                         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| apagadas                | 1 050 000: auditoria 500 000 (o teto por alvo; as 50 000 restantes saem na rodada seguinte), notificações 160 000, fila 90 000, tentativas 300 000 | as mesmas                                            |
| `DELETE ... LIMIT 2000` | 250 + 81 + 46 + 151                                                                                                                                | os mesmos                                            |
| tempo                   | 16,4 s na tarefa (17,1 s com a partida)                                                                                                            | 13,9 s e 19,9 s (duas rodadas, com a partida do PHP) |
| pico de memória         | 140 MiB                                                                                                                                            | —                                                    |
| sonda durante a limpeza | 156 amostras de um INSERT na auditoria + uma contagem nas notificações: p50 9,6 ms, p95 13 ms, máximo 19,9 ms                                      | —                                                    |

Os lotes de 2 000 não seguram as tabelas: a sonda que grava e lê a cada
100 ms durante os 16 s nunca passou de 20 ms.

**Feed do sino — 10 000 notificações de uma pessoa** (30% não lidas; mais
50 000 de outra pessoa na tabela), 300 pedidos seguidos pela API (com a
sessão do Redis, sem a rede):

| Medida                  | Node (`GET /notificacoes/feed`)                                                                                                   | `Notifications::feed` do PHP                               |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| tempo por pedido        | p50 15,9 ms, p95 20,5 ms, máximo 26,1 ms                                                                                          | 10,2 ms por chamada (só as consultas, sem HTTP nem sessão) |
| consultas por pedido    | 4 SELECT (as 10 últimas, a contagem, os intervalos do sino e a linha da pessoa em `users`, que todo pedido autenticado lê)        | 3 (as mesmas, sem a de `users`)                            |
| linhas lidas por pedido | 13 000 (`Handler_read_next`: as 10 000 da pessoa pelo índice `idx_notif_user` e as 3 000 não lidas); ordenação só das 10 que saem | as mesmas consultas                                        |

O plano das duas consultas é o do PHP (o índice `(user_id, read_at)` da
tabela legada; as 10 últimas com `filesort`): um índice novo em
`notifications` mudaria a tabela legada, o que o plano então não permitia
(§2), e não entrou. Desde 23/12/2026 (sem prazo de retorno) ele pode entrar
por migração versionada, até antes da virada, porque o PHP tolera um índice
novo; a medição não pede.
**Correção (revisão 2, carga2-03):** a contagem com o filtro do canal (XN4)
tinha deixado de ser só índice (lia a linha de cada não lida, ~10× a do PHP
para quem acumula dezenas de milhares); a frase acima só voltou a valer com
a contagem em duas partes de §17 (o `COUNT` só pelo índice, menos as do
canal ainda escondidas, lidas de trás para a frente pelo mesmo índice).
**Correção das correções (vc-carga-02):** a leitura de trás para a frente
parava na primeira comum com mais de 2 h, supondo `created_at` crescente com
o id; uma comum com data antiga e id maior (importação, restauração) a
parava cedo. As do canal escondidas passaram a ser contadas exatas, numa
consulta só, presa por uma marca de id (§18). Com o sino
a cada 5 s por aba, 100 abas de pessoas com 10 000 notificações cada dão 20
pedidos por segundo, ~0,3 s de trabalho por segundo; na prática as pessoas
têm muito menos notificações (a limpeza apaga as lidas depois de 90 dias).

### 15.6 Estado final de cada NC

Testes: as letras de §12.1 (**N**, **R**, **E**, **S**, **Fi**, **L**,
**Ta**, **T**, **A**, **Ar**, **Doc**) e, desta etapa, **PP** =
`diferencial/nucleo-fila-ponta-a-ponta.test.ts`, **LS** =
`diferencial/nucleo-limpeza-semeado.test.ts`, **SP** =
`diferencial/nucleo-sino-php.test.ts`, **Me** =
`unidade/email-mensagem.test.ts`; **e2e** = `apps/web/e2e/nucleo-*.spec.ts`.
"Feito" = no servidor e, onde há tela, na tela; "etapa N" = fica para a
etapa do plano, com o encaixe pronto.

| NC   | Requisito                              | Estado final                                                                       | Testes                |
| ---- | -------------------------------------- | ---------------------------------------------------------------------------------- | --------------------- |
| NC1  | Tabela única `notifications`           | feito                                                                              | N, SP                 |
| NC2  | Limites                                | feito com XN17                                                                     | N                     |
| NC3  | Contagem de não lidas                  | feito                                                                              | N, R, SP              |
| NC4  | Últimas N                              | feito (10 no sino, 200 na tela geral)                                              | N, R, SP              |
| NC5  | Feed do sino                           | feito com XN5                                                                      | N, R, SP, e2e         |
| NC6  | Intervalos do sino                     | feito (a tela de Configurações que grava os limites: etapa 3)                      | N                     |
| NC7  | Marcar como lida                       | feito                                                                              | N, R, SP              |
| NC8  | Marcar todas como lidas                | feito com XN2                                                                      | N, R, e2e             |
| NC9  | Abrir uma notificação                  | feito com XN1                                                                      | N, R, SP, e2e         |
| NC10 | Contagem em JSON                       | feito                                                                              | R, SP                 |
| NC11 | Tela geral                             | feito (servidor e tela)                                                            | R, e2e                |
| NC12 | Sino no topo                           | feito (tela)                                                                       | e2e                   |
| NC13 | Poller do sino                         | feito (tela; intervalos e `semAviso` no feed)                                      | R, e2e                |
| NC14 | Avisos de canto                        | feito (tela)                                                                       | e2e                   |
| NC15 | Notificações do canal de denúncias     | feito com XN4 e XN16                                                               | N, R, SP, e2e         |
| NC16 | Formatos de link gravados              | feito (gravados no formato antigo; traduzidos na hora de mostrar)                  | T, SP, e2e            |
| NC17 | Configuração efetiva                   | feito                                                                              | E                     |
| NC18 | Derivados                              | feito                                                                              | E                     |
| NC19 | Endereço e higiene                     | feito                                                                              | E                     |
| NC20 | Fluxo do envio                         | feito com XN7                                                                      | E                     |
| NC21 | Códigos de falha                       | feito                                                                              | E, S, PP              |
| NC22 | Conversa SMTP                          | feito                                                                              | E, PP                 |
| NC23 | Mensagem MIME                          | feito com XN20 (PDN11 corrigido)                                                   | E, PP, Me             |
| NC24 | Versão em texto                        | feito                                                                              | E, PP                 |
| NC25 | Cabeçalho codificado                   | feito                                                                              | E, PP                 |
| NC26 | Log                                    | feito com XN6 (o PHP também só grava o código desde `ca279a5`)                     | S, Ta                 |
| NC27 | Casca                                  | feito com XN9 (PDN1 corrigido)                                                     | E, PP                 |
| NC28 | Normalização dos campos da casca       | feito com XN8                                                                      | E                     |
| NC29 | Cifra das senhas guardadas             | feito (PHP→Node e Node→PHP, também pelo comando)                                   | E, PP                 |
| NC30 | Enfileirar                             | feito                                                                              | Fi, PP                |
| NC31 | Processar a fila                       | feito                                                                              | Fi, S, Ta, PP         |
| NC32 | Estatística e manutenção da fila       | feito (PDN4 corrigido); as telas na etapa 3                                        | Fi                    |
| NC33 | Fila na rotina                         | feito como a tarefa `fila-email`; "Processar agora" na etapa 3                     | Ta, PP, §15.5         |
| NC34 | Gravação da auditoria                  | feito (já portado)                                                                 | A, Ta                 |
| NC35 | IP                                     | feito (já portado)                                                                 | Lo, RA                |
| NC36 | Tela de auditoria                      | feito com XN10, XN11 e PDN3 (servidor e tela); decisão do dono sobre o IP pendente | A, R, e2e             |
| NC37 | Atividade recente                      | feito (servidor e tela)                                                            | A, R, e2e             |
| NC38 | O que não audita                       | feito                                                                              | R                     |
| NC39 | Alvos da limpeza                       | feito                                                                              | L, LS                 |
| NC40 | Prazo de cada alvo                     | feito                                                                              | L, LS                 |
| NC41 | Ligada?                                | feito                                                                              | Ta                    |
| NC42 | Execução                               | feito                                                                              | L, LS, Ta             |
| NC43 | Alvos de tabela                        | feito (lotes de 2 000, teto de 500 000)                                            | L, LS, §15.5          |
| NC44 | Alvo `logs`                            | feito com XN13                                                                     | L                     |
| NC45 | Alvo `backup_tmp`                      | feito (PDN2 corrigido)                                                             | L, LS                 |
| NC46 | Retenção dos pacotes de backup         | etapa 3 (backup, N7)                                                               | —                     |
| NC47 | "Executar agora"                       | etapa 3 (tela); a trava que ela usa já existe                                      | —                     |
| NC48 | Ordem do núcleo                        | feito por tarefa com XN12                                                          | Ta, LS                |
| NC49 | Trava                                  | feito com XN14                                                                     | Ta                    |
| NC50 | Módulos                                | feito com XN15 (nenhum módulo declara tarefa ainda)                                | Ta                    |
| NC51 | Agendamento no VPS                     | preparado na publicação (§14): um timer por tarefa, desligado até a virada         | `implantacao.test.ts` |
| NC52 | Gatilho por URL com token              | não portado (sai; plano §8.5)                                                      | —                     |
| NC53 | Envio do RH                            | perfil pronto; as rotas na etapa 6                                                 | Ar                    |
| NC54 | Caminho a partir do token do RH        | feito                                                                              | Ar                    |
| NC55 | Download autenticado por tipo          | serviço pronto; as rotas na etapa 6                                                | Ar                    |
| NC56 | Envio do chat                          | perfil pronto; as rotas no porte do chat                                           | Ar                    |
| NC57 | Envio da manutenção                    | perfil pronto; as rotas na etapa 7                                                 | Ar                    |
| NC58 | Documentos sobre o serviço de arquivos | feito, sem mudar o comportamento de Documentos                                     | Doc                   |
| NC59 | Raízes e tokens                        | feito                                                                              | Ar                    |
| NC60 | Entrada do tradutor                    | feito                                                                              | T                     |
| NC61 | Mapa de Documentos parte 1             | feito                                                                              | T, SP, e2e            |
| NC62 | Mapa da Intranet                       | feito                                                                              | T, SP, e2e            |
| NC63 | Núcleo desta etapa                     | feito                                                                              | T, SP                 |
| NC64 | Saída do tradutor                      | feito                                                                              | T, SP, e2e            |

Resumo dos 64: **56 feitos** (17 deles com divergência deliberada ou
defeito do PHP corrigido no app; em NC6, NC32 e NC33 a tela que falta é da
etapa 3), **4 com o encaixe pronto** para a etapa do módulo (NC53, NC55,
NC56 e NC57: perfis e serviço de arquivos; as rotas nascem com o módulo),
**1 preparado** na publicação e ligado só na virada (NC51), **2 da etapa 3**
(NC46 e NC47) e **1 que sai** (NC52). As divergências XN1–XN20 estão no
código, cada uma com o comentário que a cita. (Conferência final, §19: a
tabela chegou a XN30, e três delas — XN20, XN29 e XN30 — não tinham o
comentário; agora têm, e `unidade/porte-nucleo-divergencias.test.ts`
confere a tabela inteira contra o código. **Lo** =
`integracao/login.test.ts`, o IP da linha `login` da auditoria vindo do
`X-Forwarded-For` do Nginx; **RA** = `integracao/revisao-adversarial.test.ts`,
o cabeçalho só vale vindo do loopback.)

### 15.7 Correções e testes desta etapa

| Achado                                                                              | Correção                                                                                                                                                                                                                                              | Teste de regressão                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PDN11: toda mensagem com linha acima de 998 bytes (a casca em `8bit`, uma linha só) | XN20: `codificarQuotedPrintable` em `apps/api/src/nucleo/email/mensagem.ts`; as duas partes (e a parte única só com HTML) em `quoted-printable`, linhas de até 76 caracteres, `.` no começo de linha como `=2E`                                       | `test/unidade/email-mensagem.test.ts` (14 testes: ida e volta exata, limite de linha, a mensagem inteira; com o `mensagem.ts` anterior, todos falham); o ponta a ponta confere que nenhuma linha do Node passa de 998 bytes e que as do PHP passam |
| Os diferenciais do e-mail comparavam a mensagem crua                                | `normalizarMensagemSmtp` (`test/apoio/nucleo.ts`): desfaz o ponto dobrado, decodifica as partes em quoted-printable e marca `8bit` antes de comparar com o PHP; o tamanho da mensagem na transcrição ("<mensagem de N bytes>") deixa de ser comparado | `diferencial/nucleo-email.test.ts` e `integracao/nucleo-fila-smtp.test.ts` continuam comparando byte a byte o que o cliente de e-mail mostra                                                                                                       |
| PDN6 descrito como aberto na especificação                                          | §5 (XN6), §6, §11 e NC26 com o estado de hoje: corrigido no PHP pelo `ca279a5`                                                                                                                                                                        | `diferencial/php-mailer-log.test.ts` (do `ca279a5`)                                                                                                                                                                                                |
| O e2e "teclado" do sino falhou uma vez na rodada final (a seta foi ao "Ver todas")  | Corrida do próprio teste: a segunda seta saía antes da primeira resposta do feed, e o item ainda não estava no menu (o app faz o certo: anda pelo que existe). O teste agora espera o item na lista antes da seta                                     | Reproduzido com o feed atrasado em 1,5 s (`page.route`): falha igual sem a espera, passa com ela; o atraso não ficou no teste                                                                                                                      |

Testes novos desta etapa (`apps/api/test/`, mais o e2e):

| Arquivo                                         | Testes | O que cobre                                                                                         |
| ----------------------------------------------- | -----: | --------------------------------------------------------------------------------------------------- |
| `diferencial/nucleo-fila-ponta-a-ponta.test.ts` |      3 | §15.2: PHP → Node pelo comando (4 rodadas), retida e desligada, Node → PHP                          |
| `diferencial/nucleo-limpeza-semeado.test.ts`    |      1 | §15.3: o banco do ambiente de testes, simulação e execução, ids, pisos, retorno, marcas e auditoria |
| `diferencial/nucleo-sino-php.test.ts`           |      1 | §15.4: as rotinas do PHP e o `Notifications::add` no feed, na tela geral e no abrir do app          |
| `unidade/email-mensagem.test.ts`                |     14 | PDN11/XN20                                                                                          |
| `integracao/nucleo-medicoes.test.ts`            |      3 | §15.5 (só com `MEDIR_NUCLEO=1`; pulado no `pnpm test`)                                              |
| `apps/web/e2e/nucleo-notificacoes.spec.ts`      |     +1 | "gravadas pelo PHP": o sino abre a rota do app ou a tela geral, nunca fora da origem                |

Os testes novos também criam e apagam as próprias cópias do banco de testes
(`<banco>_pap_php`, `_pap_node`, `_pap_enf_php`, `_pap_enf_node`,
`_limpsem`, `_limpsem_php`, `_limpsem_node`, `_sinophp` e, nas medições,
`_med_*`); as pastas do `cron.php` e do PHP de cada teste ficam numa pasta
temporária do sistema, nunca no `storage/` do repositório.

Apoio: `test/apoio/nucleo.ts` ganhou `rodarComandoDasTarefas` (o comando
das tarefas num processo à parte, pelo tsx ou o `dist/tarefas.js`, com o
tempo e o pico de memória), `normalizarMensagemSmtp`,
`decodificarQuotedPrintable` e `linhaMaisLonga`; `apps/web/e2e/apoio/nucleo.ts`,
`notificarPeloPhp` (o `Notifications::add` pelo harness do núcleo).

### 15.8 Rodada final

Com todas as mudanças desta etapa (22/12/2026):

- `pnpm typecheck` e `pnpm lint` (ESLint e Prettier): sem erro.
- `pnpm test` (`unificar_nuc1_int_test`): shared 75, db 74, documentos 82 e
  API **1 086 passaram, 7 pulados** (93 arquivos; os 4 pulados condicionais
  de antes e as 3 medições, que só rodam com `MEDIR_NUCLEO=1`).
- Os diferenciais do núcleo no PHP 8.4.28 da produção (`PHP_BIN=/opt/php84/bin/php`:
  `nucleo-fila-ponta-a-ponta`, `nucleo-limpeza-semeado`, `nucleo-sino-php`,
  `nucleo-email`, `nucleo-fila` e `nucleo-limpeza`): 52 passaram.
- `pnpm e2e` (`unificar_nuc1_int`, porta 3203, PHP em 8204): **147 passaram**
  (7,4 min). A rodada anterior teve 146 e 1 falha no "teclado" do sino, a
  corrida do teste descrita em §15.7; com a espera, o spec passou inteiro
  (8) e a rodada completa passou.
- `pnpm verificar:permkeys`: em dia (8 módulos, 248 permissões).
- `php tests/caracterizacao/verificar.php` no PHP 8.3.6: "OK: 7 alvo(s)
  idênticos ao golden (346 divergência(s) aprovada(s) em excecoes.json)".

### 15.9 Pendências

- **Decisões do dono** (sem mudança): ~~a cadência da fila × as 3 tentativas
  (§14.4; antes de `TAREFAS_NODE=1`)~~ (decidida em 23/12/2026, §21), o IP da auditoria (§4.3) e a
  configuração do e-mail no arquivo ou só na tela (plano §10, item 13).
- **Memória das tarefas** (§15.5): ~150 MiB de pico por rodada, o custo de
  carregar o código dos módulos para ler o `jobs`. Cabe na unit; se pesar no
  VPS, um registro de tarefas separado das rotas dos módulos.
- **Medir no VPS** com `nucleo-medicoes.test.ts` num banco de teste antes do
  dia da virada (o SMTP real fica de fora: o tempo da fila é o do servidor
  de e-mail).
- O resto segue em §11, §12.4, §13.4 e §14.4.

---

## 16. Revisão, rodada 1

Quatro revisões adversariais (segurança, fidelidade, web, carga e deploy)
confirmaram 23 achados nesta etapa (22/12/2026; 26 relatados, 3
refutados). Todos foram corrigidos no
`webapp/` e, quando era o caso, no `deploy/vps/`. Cada correção tem um teste
de regressão. Para provar que ele pega o defeito, o defeito foi recolocado
no código: o teste falhou (a mensagem real está na última coluna), a
correção voltou e o teste passou. A exceção é o fid1-01, cujo defeito era o
texto da XN7 e não o código. O teste novo fixa a divergência e passa antes
e depois, porque o comportamento não mudou. Nenhuma linha do PHP foi
alterada.

### 16.1 O que mudou, por achado

| Achado            | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Teste de regressão (falha com o defeito de volta)                                                                                                                                                                                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-01 (baixa)   | Itens do canal de denúncias com id opaco (HMAC, negativo, só da pessoa) no feed e na tela geral; `abrir`/`marcar como lida` resolvem o opaco e recusam o id do banco (404); `ultimoId` e `novas` só com as comuns (`nucleo/notificacoes.ts`, `rotas/notificacoes.ts`, `Nucleo.IdNotificacaoDaTela`; §4.7, XN21)                                                                                                                                                                                                          | `integracao/nucleo-rotas.test.ts`, "canal de denúncias: o id do banco não sai…": `expected [537,535,536,538] to not include 536`                                                                                                                                                                                                                                                                     |
| seg1-02 (baixa)   | A hora do canal truncada também na leitura (`HORA_PARA_A_TELA`) e a lista ordenada pela hora mostrada (XN21)                                                                                                                                                                                                                                                                                                                                                                                                             | o mesmo teste: `expected '2026-12-20T16:51:18-03:00' to match /T\d{2}:00:00/`                                                                                                                                                                                                                                                                                                                        |
| seg1-03 (baixa)   | Perfil RH do serviço de arquivos: segmento vazio ou `.` no token é recusado, e a pasta `complaints/` é conferida no caminho **resolvido** (link simbólico dentro da raiz não a alcança) (`nucleo/arquivos/raizes.ts`)                                                                                                                                                                                                                                                                                                    | `integracao/nucleo-arquivos.test.ts`, "nem com segmento '.' ou vazio no token, nem por link simbólico…": o token com `./` abria o arquivo da denúncia; sem a conferência do caminho resolvido, o link `atalho.pdf` também                                                                                                                                                                            |
| seg1-04 (baixa)   | STARTTLS com `mail.host` em IP: o certificado é conferido contra o IP (o `host` vai para o `tls.connect`), como o PHP (`email/smtp.ts`)                                                                                                                                                                                                                                                                                                                                                                                  | `diferencial/nucleo-email.test.ts`, caso "STARTTLS com host em IP e certificado só de nome" (PHP e Node recusam): `expected false to be true`                                                                                                                                                                                                                                                        |
| seg1-05 (média)   | Texto em claro junto com o `220` do STARTTLS → falha `TLS` antes de cifrar (XN24; o PHP o lê, PDN12)                                                                                                                                                                                                                                                                                                                                                                                                                     | `diferencial/nucleo-email.test.ts`, "seg1-05…": `expected 'AUTENTICACAO' to be 'TLS'`                                                                                                                                                                                                                                                                                                                |
| seg1-06 (média)   | `audit_log` sem DELETE direto e com INSERT só nas colunas do `Core\Audit::log` (sem `id` e `created_at`; `registrarAuditoria` em SQL próprio); `mail_queue` sem DELETE direto; a limpeza apaga pelas visões `unificar_webapp_auditoria_vencida` e `unificar_webapp_fila_vencida`, com o piso do alvo, quando `DB_CONFIGURACOES_PELA_VISAO=1`; o texto de `notifications` (lista, teste, README) já não promete imutabilidade (`webapp-visoes.sql`, `webapp-privilegios.txt`, `nucleo/limpeza.ts`, `nucleo/auditoria.ts`) | `integracao/usuario-do-banco.test.ts` (o caso novo "seg1-06: pelas visões da limpeza só se apaga o que passou do piso" e o "DELETE recente" em "fora da lista"): com a lista antiga, `promise resolved … instead of rejecting`; com o `auditoria.ts` antigo, o "Mostrar IP" não audita (`expected +0 to be 1`); com o `limpeza.ts` antigo, `expected [ 2, +0, 1, +0, +0 ] to deeply equal [ +0, … ]` |
| seg1-07 (baixa)   | `ocultarSegredos` oculta também o token do `AUTH PLAIN` e qualquer palavra cujo base64 contenha a senha (XN25; o PHP não, PDN13) (`email/enderecos.ts`)                                                                                                                                                                                                                                                                                                                                                                  | `diferencial/nucleo-email.test.ts`, "seg1-07…": o token aparecia no erro e na transcrição                                                                                                                                                                                                                                                                                                            |
| seg1-08 (baixa)   | Uma regra só para o `cron.executor` no Node (`Nucleo.executorNormalizado`), no `unificar-executor`, no `provisionar.sh` e no smoke (`executor_normalizado`/`ler_executor` em `lib/comum.sh`: sem espaço ASCII, minúsculas, valor lido cru com `--raw`); a consulta que falha não vira "não é node"                                                                                                                                                                                                                       | `integracao/executor-unico.test.ts` (Node × deploy para 11 valores; provisionar com `node<tab>`): `"node\t": expected false to be true`; `integracao/nucleo-tarefas.test.ts`: com o `trim()` antigo, `" No De ": expected [ Array(1) ] to not include 'executor é o PHP…'`                                                                                                                           |
| fid1-01 (baixa)   | XN7 reescrita: com servidor e `fallback_mail = '1'` o PHP do VPS retém tudo como `FUNCAO_MAIL`; o Node grava o código real (o padrão `auto` do PHP). Comportamento do Node sem mudança                                                                                                                                                                                                                                                                                                                                   | `diferencial/nucleo-fila.test.ts`, "XN7 (fid1-01)…" (PHP com `-d sendmail_path=/bin/false`): fixa a divergência; passa antes e depois (o defeito era o texto)                                                                                                                                                                                                                                        |
| fid1-02 (baixa)   | Tradutor: `m` vazio = `m=auth` (a ação vem de `a`), `m=admin` sem `a` = a Visão geral (`nucleo/tradutor.ts`; NC63)                                                                                                                                                                                                                                                                                                                                                                                                       | `diferencial/nucleo-tradutor.test.ts` (casos novos e a tela que o PHP abre para cada endereço, pelo `ServidorPhp`): 12 casos falhavam                                                                                                                                                                                                                                                                |
| fid1-04 (baixa)   | Em produção a fila-email recusa `APP_KEY` vazio (saída 3, `sem_app_key`, com a mensagem `filaSemAppKey`); `webapp_conferir_app_key` distingue a `app.key` presente e vazia (código 4) da ausente (5 com `APP_KEY` vazio; `sem-chave` equivale); comentários do `segredo.ts` e §12.2 corrigidos (XN22)                                                                                                                                                                                                                    | `integracao/nucleo-tarefas.test.ts`: `expected 0 to be 3`; `unidade/implantacao.test.ts`: `'' × '': expected 2 to be 4`; `diferencial/nucleo-email.test.ts`, "app.key presente e vazia, nula ou ausente…" fixa a cifra nos dois lados                                                                                                                                                                |
| web1-01 (crítica) | O sino só pede o `/me` de novo quando o `/me` respondeu depois do 401 do feed — sem laço com a sessão encerrada (`componentes/Sino.tsx`)                                                                                                                                                                                                                                                                                                                                                                                 | `apps/web/e2e/nucleo-revisao1.spec.ts`, "web1-01…": `{"feed":705,"me":704}` pedidos em segundos                                                                                                                                                                                                                                                                                                      |
| web1-02 (média)   | Recuo do poller dobra a cada falha seguida (até o teto), como o PHP; zera no sucesso e na troca de pessoa (`notificacoes.ts`)                                                                                                                                                                                                                                                                                                                                                                                            | "web1-02…": intervalos `[4,4,4]` em vez de `[4,8,16]`                                                                                                                                                                                                                                                                                                                                                |
| web1-03 (média)   | Setas do menu do sino só pelas notificações (`.dropdown-item` habilitados): seta + Enter abre a mais recente, não "Marcar todas"                                                                                                                                                                                                                                                                                                                                                                                         | "web1-03/04…": `toBeFocused` falhava (o foco ia ao "Marcar todas"); `nucleo-notificacoes.spec.ts` ("teclado") ajustado                                                                                                                                                                                                                                                                               |
| web1-04 (baixa)   | Tab para fora do menu do sino o fecha (`focusout` no `<li>`)                                                                                                                                                                                                                                                                                                                                                                                                                                                             | "web1-03/04…": `aria-expanded` continuava `"true"`                                                                                                                                                                                                                                                                                                                                                   |
| web1-05 (baixa)   | O foco fica na tela: "Marcar todas" e item sem endereço com `aria-disabled` em vez de `disabled`; "Mostrar IP" leva o foco ao IP revelado (`paginas/Notificacoes.tsx`, `paginas/admin/Auditoria.tsx`)                                                                                                                                                                                                                                                                                                                    | "web1-05…" (tela geral e auditoria): `toBeFocused` falhava (foco no `<body>`)                                                                                                                                                                                                                                                                                                                        |
| web1-07 (baixa)   | "Mais antigos" leva o título da auditoria para a vista e o foco para ele quando a página nova chega                                                                                                                                                                                                                                                                                                                                                                                                                      | "web1-07…": `toBeFocused` falhava                                                                                                                                                                                                                                                                                                                                                                    |
| carga1-01 (alta)  | O lote da fila lê só `id` e tentativas; o corpo de cada mensagem é lido quando a linha é reivindicada (`email/fila.ts`); §15.5 corrigido                                                                                                                                                                                                                                                                                                                                                                                 | `integracao/nucleo-fila-memoria.test.ts` (200 corpos de ~1 MB, `--max-old-space-size=256`): `FATAL ERROR: Reached heap limit`                                                                                                                                                                                                                                                                        |
| carga1-02 (baixa) | Resposta SMTP com teto (100 linhas, 64 KB; 256 KB no buffer) → código da etapa (`SAUDACAO` na saudação), tentativa gasta (XN23; PDN14)                                                                                                                                                                                                                                                                                                                                                                                   | `integracao/nucleo-fila-smtp.test.ts`, "carga1-02…": `3292ms > 3000` (o heap crescia até o tempo esgotar)                                                                                                                                                                                                                                                                                            |
| carga1-03 (baixa) | O orçamento total de 3× o tempo limite vale a cada linha, também dentro de uma resposta de várias linhas (XN23; PDN14)                                                                                                                                                                                                                                                                                                                                                                                                   | "carga1-03…": `'travou'` (o servidor que pinga `220-` segurava a conversa)                                                                                                                                                                                                                                                                                                                           |
| carga1-05 (baixa) | `TAREFAS_NODE=0` (e `WEBAPP_PUBLICAR=0`) com `cron.executor = node` não desliga os timers do Node (PERIGO); consulta que falha não toca neles; `unificar-executor estado` sai com 1 com o executor node e nenhum timer ligado; `smoke-test --tarefas` confere o frescor (fila 15 min, limpeza 26 h) e roda sem url-base                                                                                                                                                                                                  | `integracao/executor-unico.test.ts` (3 casos): `expected [ …(2) ] to deeply equal []` (timers desligados), estado sem o rc 1, smoke sem o frescor (`expected … to match /FALHA.*tarefa fila-email: última exec…/`)                                                                                                                                                                                   |
| carga1-06 (baixa) | O nome da trava leva o banco: `CONCAT('unificar:tarefa:<nome>', ':', LEFT(MD5(DATABASE()), 7))` (`Nucleo.SQL_NOME_DA_TRAVA`, `tarefas/executor.ts`); ensaio, README e docs com o nome novo (XN14)                                                                                                                                                                                                                                                                                                                        | `integracao/nucleo-tarefas.test.ts`, "carga1-06…": a trava de outra instalação fazia esta sair com "já há uma execução…"                                                                                                                                                                                                                                                                             |
| carga1-07 (baixa) | `etapa_systemd` não religa o `unificar-cron.timer` quando a consulta do `cron.executor` falha (`executor_ajustar_cron_do_php` em `lib/comum.sh`)                                                                                                                                                                                                                                                                                                                                                                         | `integracao/executor-unico.test.ts`, "carga1-07/seg1-08…": com a leitura que "falha aberta", `expected true to be false` (enable com o banco fora)                                                                                                                                                                                                                                                   |

Testes novos: `integracao/executor-unico.test.ts` (5),
`integracao/nucleo-fila-memoria.test.ts` (1, ~50 s) e
`apps/web/e2e/nucleo-revisao1.spec.ts` (6); os outros casos entraram nos
arquivos existentes. Os testes do deploy rodam os scripts de verdade pelo
bash, com o `mariadb` de verdade (um banco descartável `<banco de
teste>_exe`) e um `systemctl` falso no `PATH`; o `executor.sh` ganhou
`UNIFICAR_RUN_SYSTEMD` e `UNIFICAR_SYSTEMD_DIR` só para isso.

### 16.2 Estado final dos NC afetados

| NC   | Estado final                                                                                                                                                                                                          | Testes                                                   |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| NC5  | feito com XN5 e XN21 (item do canal com id opaco e hora cheia, fora do `ultimoId`)                                                                                                                                    | `nucleo-rotas`, `nucleo-notificacoes`, e2e               |
| NC7  | feito (marca a do canal pelo id opaco; o id do banco dá 404)                                                                                                                                                          | `nucleo-rotas`                                           |
| NC9  | feito com XN1 e XN21                                                                                                                                                                                                  | `nucleo-rotas`, e2e                                      |
| NC11 | feito (o foco fica na tela: web1-05)                                                                                                                                                                                  | `nucleo-rotas`, `nucleo-revisao1.spec.ts`                |
| NC12 | feito (setas só pelas notificações, Tab fecha: web1-03/04)                                                                                                                                                            | `nucleo-revisao1.spec.ts`, `nucleo-notificacoes.spec.ts` |
| NC13 | feito (sem laço com a sessão encerrada; recuo dobrando: web1-01/02)                                                                                                                                                   | `nucleo-revisao1.spec.ts`                                |
| NC15 | feito com XN4, XN16 e XN21                                                                                                                                                                                            | `nucleo-rotas`, `nucleo-notificacoes`, e2e               |
| NC20 | feito com XN7 (reescrita: `fallback_mail = '1'`)                                                                                                                                                                      | `nucleo-fila` (diferencial)                              |
| NC21 | feito (resposta grande demais → código da etapa; texto em claro no STARTTLS → `TLS`)                                                                                                                                  | `nucleo-email`, `nucleo-fila-smtp`                       |
| NC22 | feito com XN23, XN24 e XN25; certificado conferido contra o IP, como o PHP (seg1-04)                                                                                                                                  | `nucleo-email`, `nucleo-fila-smtp`, ponta a ponta        |
| NC29 | feito com XN22                                                                                                                                                                                                        | `nucleo-email`, `nucleo-tarefas`, `implantacao`          |
| NC31 | feito (o corpo lido por linha: carga1-01)                                                                                                                                                                             | `nucleo-fila`, `nucleo-fila-memoria`, ponta a ponta      |
| NC33 | feito como a tarefa `fila-email` (recusa `APP_KEY` vazio em produção); "Processar agora" na etapa 3                                                                                                                   | `nucleo-tarefas`                                         |
| NC34 | feito (INSERT só das colunas do `Core\Audit::log`: seg1-06)                                                                                                                                                           | `nucleo-auditoria`, `usuario-do-banco`                   |
| NC36 | feito com XN10, XN11 e PDN3 (foco no IP revelado; "Mais antigos" leva ao título: web1-05/07); decisão do dono sobre o IP pendente                                                                                     | `nucleo-revisao1.spec.ts`, e2e                           |
| NC43 | feito (em produção, auditoria e fila apagadas pelas visões com o piso: seg1-06)                                                                                                                                       | `nucleo-limpeza`, `usuario-do-banco`                     |
| NC49 | feito com XN14 (o banco no nome da trava: carga1-06)                                                                                                                                                                  | `nucleo-tarefas`                                         |
| NC50 | feito com XN15 (a regra única do `cron.executor`: seg1-08)                                                                                                                                                            | `nucleo-tarefas`, `executor-unico`                       |
| NC51 | preparado na publicação; o `provisionar.sh` não religa o cron.php com o banco fora nem com `node<tab>`, não desliga os timers do Node depois da virada, e o `estado` e o smoke acusam "ninguém roda" e registro velho | `implantacao`, `executor-unico`                          |
| NC54 | feito (segmento vazio ou `.` recusado; `complaints/` conferido no caminho resolvido: seg1-03)                                                                                                                         | `nucleo-arquivos`                                        |
| NC59 | feito (idem)                                                                                                                                                                                                          | `nucleo-arquivos`                                        |
| NC63 | feito (m vazio = `m=auth`; `m=admin` = Visão geral: fid1-02)                                                                                                                                                          | `nucleo-tradutor` (com a tela do PHP), `nucleo-sino-php` |

O resumo de §15.6 não muda: 56 feitos, 4 com o encaixe pronto, 1 preparado,
2 da etapa 3 e 1 que sai.

### 16.3 Divergências e defeitos do PHP

- **Divergências** (§5): XN7 reescrita (fid1-01); XN14 e XN15 atualizadas
  (carga1-06, seg1-08); novas XN21 (canal: id opaco e hora cheia), XN22
  (`APP_KEY` vazio × `app.key` vazia), XN23 (leitor SMTP com teto e
  orçamento por linha), XN24 (STARTTLS em claro recusado) e XN25 (token do
  `AUTH PLAIN` oculto). Cada uma tem o comentário no código que a cita.
- **Defeitos do PHP** (§6): PDN12 (STARTTLS em claro), PDN13 (token do
  `AUTH PLAIN` no erro), PDN14 (o `$read` do `Mailer::smtp` sem orçamento e
  sem teto, com as três reproduções) e PDN15 (canal: id e segundo exato).
  Nenhum foi corrigido no PHP. Registrado à parte, porque não é defeito do
  PHP: o PHP entregava a fila de comunicados com imagem colada e o Node não
  (carga1-01, corrigido).

### 16.4 Publicação (`deploy/vps`)

- `mariadb/webapp-visoes.sql`: as visões `unificar_webapp_auditoria_vencida`
  (`created_at < NOW() - INTERVAL 90 DAY`) e `unificar_webapp_fila_vencida`
  (`status IN ('sent','failed')` e mais de 7 dias), `SQL SECURITY DEFINER`,
  sem `CHECK OPTION`: só SELECT e DELETE.
- `mariadb/webapp-privilegios.txt`: `audit_log` com
  `INSERT(user_id,module,action,entity,entity_id,details,ip_address)` e sem
  DELETE; `mail_queue` sem DELETE; as duas visões com `SELECT,DELETE`; o
  texto de `notifications` diz por que o DELETE fica e o que ele permite.
- `lib/comum.sh`: `executor_normalizado`, `ler_executor`,
  `executor_ajustar_cron_do_php` e `executor_desligar_tarefas_do_node`, que o
  `provisionar.sh` (etapas systemd e webapp) e o `executor.sh` usam.
- `executor.sh`: a regra única, o rc 1 com o executor node e nenhum timer
  ligado.
- `smoke-test.sh`: a seção 8 virou a função `conferir_tarefas`, com o
  frescor dos registros, e `--tarefas` sem url-base roda só ela.
- `lib/webapp.sh` e `provisionar.sh`: os códigos 4 e 5 de
  `webapp_conferir_app_key`, com lembrete próprio.
- `ensaio/ensaio-local.sh`: a trava ocupada com o nome novo (no banco do
  ensaio) e as recusas novas do usuário do Node (DELETE na auditoria e na
  fila).
- `README.md` (runbook): a tabela de privilégios do núcleo, o `estado`, o
  `provisionar.sh` com o banco fora, o `TAREFAS_NODE=0` depois da virada, o
  smoke `--tarefas`, o `APP_KEY` × `app.key` e o nome da trava.

### 16.5 Rodada final

Com todas as mudanças desta revisão (22/12/2026), com os bancos recriados
por `scripts/banco-local.php --recriar`:

- `pnpm typecheck`: sem erro (5 projetos). `pnpm lint` (ESLint e
  Prettier): sem erro.
- `pnpm test` (banco de testes da revisão): shared 75, db 74, documentos
  82 e API **1 120 passaram, 7 pulados** (95 arquivos, 1 pulado; os 7 são
  os condicionais de antes e as medições), em 12 min.
- `pnpm e2e` (porta 3280, PHP em 8280): **153 passaram** (12,5 min).
- `pnpm verificar:permkeys`: em dia (8 módulos, 248 permissões).
- `php tests/caracterizacao/verificar.php` no PHP 8.3.6: "OK: 7 alvo(s)
  idênticos ao golden (346 divergência(s) aprovada(s) em excecoes.json)".
- `deploy/vps`: `bash -n` e `shellcheck -x` sem aviso em `provisionar.sh`,
  `executor.sh`, `smoke-test.sh`, `lib/comum.sh`, `lib/webapp.sh` e
  `ensaio/ensaio-local.sh`. Ensaio local, num banco próprio: `subir`;
  `validar` (`nginx -t`, `php-fpm -t`, `systemd-analyze`, `visudo` e o
  `shellcheck` de todos os `.sh`); `webapp` (versão construída, o Node atrás
  do Nginx, `/healthz` 200); `tarefas`: executor `php` não roda; `node`
  entrega pela fila; a trava com o nome novo, ocupada no banco do ensaio,
  faz a segunda execução sair com 0; a limpeza é recusada sem o comprovante
  e, com ele, apaga as 6 linhas vencidas com o usuário de banco de produção,
  sem erro de privilégio (a auditoria e a fila pelas visões); o smoke
  `--tarefas` deu "TUDO CERTO: 84 conferências", com o frescor
  ("fila-email: última execução ok, há 0 min (prazo 15)"); `ACCOUNT LOCK` e
  retorno. Com o usuário do Node do ensaio, à mão: DELETE recente em
  `audit_log` → 1142, DELETE em `mail_queue` → 1142, INSERT com
  `created_at` → 1143. Por fim, `limpar` e o banco do ensaio apagado.

### 16.6 Pendências

- **Linhas antigas do canal com o segundo exato** (seg1-02). O app já não
  as mostra com o segundo. Para tirar o segundo também do banco, sem mudar o
  esquema, há uma correção de dados opcional, a rodar uma vez na produção,
  com backup e por decisão do dono. Esta etapa não a rodou:

  ```sql
  UPDATE notifications
     SET created_at = DATE_FORMAT(created_at, '%Y-%m-%d %H:00:00')
   WHERE module = 'rh'
     AND COALESCE(link, '') LIKE 'index.php?m=rh&page=complaints%'
     AND created_at <> DATE_FORMAT(created_at, '%Y-%m-%d %H:00:00');
  ```

- **Monitoramento**: `sudo unificar-smoke-test --tarefas` (sem url-base)
  reprova tarefa parada e é a conferência a pôr no monitoramento depois da
  virada. Um ping de sucesso por tarefa (sugestão do carga1-05) fica para a
  etapa do monitoramento.
- **Auditoria nos módulos seguintes**: gravar sempre por
  `registrarAuditoria`. Um `db.insert(auditLog)` do Drizzle cita `id` e
  `created_at`, e o usuário do banco de produção o recusa (seg1-06).
- PDN12 a PDN15 ficam sem correção no PHP (§6).

## 17. Revisão, rodada 2

As quatro revisões adversariais repetidas sobre o estado da §16
(segurança, fidelidade, web, carga e deploy) confirmaram 14 achados
(22/12/2026): um de severidade alta (carga2-01) e 13 baixos. Todos foram
corrigidos no `webapp/` e, quando era o caso, no `deploy/vps/`. Cada
correção tem um teste de regressão, e cada teste foi provado do mesmo jeito
da §16: o defeito recolocado no código (ou o arquivo de antes, `git show
HEAD:`), o teste falhando com a mensagem da última coluna, a correção de
volta e o teste passando. Nenhuma linha do PHP foi alterada.

### 17.1 O que mudou, por achado

| Achado            | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Teste (e a falha com o defeito de volta)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg2-01 (baixa)   | O canal de denúncias só entra pela tarefa da hora cheia: `notificar` recusa notificação do canal (o contrato `NotificacaoNova` é estrito e tem a regra; o campo `canalDeDenuncias` saiu) e a gravação nova `notificarCanalDaHora` aceita só uma hora já encerrada (`Nucleo.NotificacoesDoCanalDaHora`, `HoraCheiaBanco`), com `created_at` = a hora cheia e a linha já visível (§4.7, XN29)                                                                                                                                                                                         | `integracao/nucleo-rotas.test.ts` ("seg2-01: o canal só entra pela tarefa da hora cheia…"), `diferencial/nucleo-notificacoes.test.ts` (o canal gravado pela tarefa e o gravado pelo PHP: nada antes da hora cheia seguinte), `packages/shared/test/nucleo.test.ts`. Com a regra tirada do contrato: `promise resolved "4" instead of rejecting`                                                                                                                                                                                                                                                     |
| seg2-02 (baixa)   | `mail_queue` com INSERT só nas colunas do `MailQueue::enqueue` (mais `is_test`), sem `id` e sem `created_at`; `enfileirar` por SQL próprio. A pendente antiga levada a `failed` e apagada pela visão volta, no máximo, como mensagem nova (outro id, a hora de agora) (`webapp-privilegios.txt`, `email/fila.ts`)                                                                                                                                                                                                                                                                   | `integracao/usuario-do-banco.test.ts` ("seg2-02: nem a pendente antiga é trocada…"). Com o GRANT antigo: `promise resolved "[ ResultSetHeader{ …(7) }, undefined ]" instead of rejecting`                                                                                                                                                                                                                                                                                                                                                                                                           |
| seg2-03 (baixa)   | `htmlParaTexto` sem expressões com retrocesso: varreduras lineares (etiquetas, blocos, prévia escondida, links com a busca do `href` presa à etiqueta), com a mesma saída das expressões para todo HTML em que o PCRE não esgota o limite (XN26; o PHP, PDN16) (`email/mensagem.ts`)                                                                                                                                                                                                                                                                                                | `unidade/email-texto-linear.test.ts` (4 000 entradas malformadas iguais às expressões antigas; 9 casos patológicos abaixo de 2 s) e `diferencial/nucleo-email.test.ts` (400 entradas malformadas iguais ao PHP). Com as expressões antigas: `<script>` sem fim 4 247 ms, `<div` sem `>` 36 107 ms, `<td` sem `>` 79 720 ms (teto de 2 000 ms)                                                                                                                                                                                                                                                       |
| fid2-01 (baixa)   | O tradutor normaliza como o PHP: `nomeNormalizadoPhp` (minúsculas ASCII e só `[a-z0-9_-]`) no `m`, no `slug`, no `a` e no `tab` do painel de Documentos; `minusculasPhp` (só A–Z) no `page` da Intranet (`nucleo/tradutor.ts`, `modulos/documentos/enderecosAntigos.ts`, `modulos/intranet/enderecosAntigos.ts`)                                                                                                                                                                                                                                                                    | `diferencial/nucleo-tradutor.test.ts` (casos fixos e "fid2-01: a aba do painel de Documentos é normalizada…", contra a tela do PHP de verdade: `tab=Sectors`, `CATEGORIES`, `sectors%20`, o sinal Kelvin). Com o código antigo: 5 falhas, `expected null to deeply equal { …(2) }`                                                                                                                                                                                                                                                                                                                  |
| fid2-02 (baixa)   | A limpeza apaga o histórico de Documentos vencido pela visão `unificar_webapp_historico_doc_vencido` (piso de 365 dias), quando a tela grava `cleanup.doc_history_days`, como o PHP; `doc_document_history` continua sem DELETE direto (`webapp-visoes.sql`, `webapp-privilegios.txt`, `nucleo/limpeza.ts`; §14.2 corrigida)                                                                                                                                                                                                                                                        | `integracao/usuario-do-banco.test.ts` ("fid2-02: com prazo posto na tela…": prazo 400 dias, o de 500 dias some, os de 380 e 10 ficam, `comErro` vazio; o DELETE recente pela visão afeta 0). Sem a visão no mapa: `expected '46,47,48' to be '47,48'`                                                                                                                                                                                                                                                                                                                                               |
| web2-01 (baixa)   | `atualizarNotificacoes` não cancela nem duplica o feed em voo (`cancelRefetch: false`); quando ele chega, sai UM pedido novo, que já enxerga a ação; o recomeço da sessão também com `cancelRefetch: false` (`notificacoes.ts`, `componentes/Sino.tsx`)                                                                                                                                                                                                                                                                                                                             | `apps/web/e2e/nucleo-revisao2.spec.ts` ("web2-01…": feed atrasado 3 s por `page.route`, "marcar todas" e abrir com o poller em voo, no máximo 1 em voo; e o controle só com o poller). Com o código antigo: `marcar todas — Expected: 1, Received: 2`                                                                                                                                                                                                                                                                                                                                               |
| web2-02 (baixa)   | Seta para cima no sino fechado abre e vai à última notificação; as setas param nas pontas (`Math.max(0, Math.min(i ± 1, n − 1))`), e de fora da lista a seta para baixo vai à primeira e a para cima à última, como o `getNextActiveElement` do Bootstrap 5.3 (`componentes/Sino.tsx`; o teste web1-03 da §16 deixou de fixar a volta)                                                                                                                                                                                                                                              | `nucleo-revisao2.spec.ts` ("web2-02…") e `nucleo-revisao1.spec.ts` (web1-03/04 com as pontas). Com o código antigo: `aria-expanded — Expected: "true", Received: "false"`                                                                                                                                                                                                                                                                                                                                                                                                                           |
| web2-03 (baixa)   | O foco fica na tela: "marcar todas" do sino com `aria-disabled` e a classe `disabled` (o clique é ignorado durante o pedido); abrir uma notificação que não muda de tela (a tela geral, sem endereço) leva o foco ao título dela; Esc num aviso de canto passa o foco ao aviso seguinte (ou ao anterior) e, sem outro, ao sino, antes de tirar o aviso (`componentes/Sino.tsx`)                                                                                                                                                                                                     | `nucleo-revisao2.spec.ts` ("web2-03…", os três gestos). Cada parte provada à parte: com `disabled` de volta, `toBeFocused — Received: inactive` (linha 172); sem o foco no título, idem na linha 199; com o Esc antigo, idem na linha 213                                                                                                                                                                                                                                                                                                                                                           |
| web2-04 (baixa)   | Menu do usuário fecha com Tab para fora (`focusout`, sem puxar o foco) e o estado dos dois dropdowns do topo fica no Shell: abrir um fecha o outro (`componentes/Shell.tsx`; o `Sino` recebe `aberto`/`aoMudar`)                                                                                                                                                                                                                                                                                                                                                                    | `nucleo-revisao2.spec.ts` ("web2-04…": Shift+Tab do menu ao sino, Enter no sino com um só `.dropdown-menu.show`, Tab para fora). Com o código antigo: `aria-expanded — Expected: "false", Received: "true"`                                                                                                                                                                                                                                                                                                                                                                                         |
| carga2-01 (alta)  | (1) A mensagem sai em `Buffer`s: o quoted-printable mede e escreve em bytes (sem uma `string` por byte), o ponto dobrado e a escrita no socket por blocos de 64 KB com `drain` — um comunicado de 16 MB sai com o heap de 256 MB da unit (`email/mensagem.ts`, `email/smtp.ts`). (2) A tentativa é gasta ao pegar a linha: a mensagem que derruba a tarefa volta na rodada seguinte com a tentativa gasta e, na 3ª queda (reserva com mais de 10 min), vira falha `INTERROMPIDO`; as linhas seguintes do lote não ficam presas (`email/fila.ts`, `Nucleo.CODIGOS_ERRO_EMAIL`, XN28) | `integracao/nucleo-fila-memoria.test.ts` ("16 MB + a linha seguinte" com `--max-old-space-size=256` e "queda com a mensagem em voo gasta a tentativa; na 3ª, INTERROMPIDO", três SIGKILL) e `unidade/email-mensagem.test.ts` (quoted-printable em bytes igual ao antigo em 3 000 entradas; 16 MB com o heap a menos de 128 MB). Com o quoted-printable antigo: `FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory` e `expected 440011640 to be less than 134217728`; sem o `attempts + 1` ao pegar: `expected { id: 180, status: 'pending', …(3) } to match object` |
| carga2-02 (baixa) | A primeira falha de configuração para a rodada: as outras do lote ficam pendentes com o mesmo código e erro, sem conversa com o servidor; a tarefa registra `retida` (motivo `configuracao_do_email`) e escreve o aviso `filaRetida`; o `smoke-test --tarefas` reprova `retida` (`email/fila.ts`, `tarefas/filaEmail.ts`, `Nucleo.SituacaoTarefa`, `smoke-test.sh`; XN27)                                                                                                                                                                                                           | `diferencial/nucleo-fila-ponta-a-ponta.test.ts` (a rodada retida: registro `retida`, uma conexão no Node contra oito no PHP, o aviso na saída) e `integracao/executor-unico.test.ts` (o smoke com o registro `retida`). Sem o disjuntor: `expected 'ok' to be 'retida'`; com o smoke antigo: `expected '…8. Rotinas…' to match /FALHA.*tarefa fila-email: última execução RETIDA…/`                                                                                                                                                                                                                 |
| carga2-03 (baixa) | `contarNaoLidas` em duas partes: o `COUNT` só pelo índice `(user_id, read_at)` (e `module`, quando pedido) menos as do canal ainda escondidas, lidas de 50 em 50 de trás para a frente pelo mesmo índice e paradas na primeira comum com mais de 2 h (`nucleo/notificacoes.ts`; §15.5 corrigida)                                                                                                                                                                                                                                                                                    | `integracao/nucleo-rotas.test.ts` ("carga2-03: a contagem do sino só lê o índice…": 3 000 não lidas antigas, `EXPLAIN FORMAT=JSON` com `using_index`, sem `filesort`, até 2 consultas; a contagem certa com o canal e por módulo). Com a contagem antiga: `expected [ { contagem: true, …(2) } ] to deeply equal …` (`using_index` falso)                                                                                                                                                                                                                                                           |
| carga2-04 (baixa) | O comentário do `smtp.conf` (copiado para `/etc`) diz a verdade: com o endereço do SMTP bloqueado, `CONEXAO` gasta tentativa e a mensagem vira `failed` na 3ª rodada (uns 10 min); provisionar logo e reenviar as falhas; a ordem segura para trocar de servidor (`systemd/unificar-tarefa@fila-email.service.d/smtp.conf`)                                                                                                                                                                                                                                                         | `unidade/implantacao.test.ts` ("carga2-04: o smtp.conf diz o que a fila faz…", amarrado a `CODIGOS_RETIDA` sem `CONEXAO`). Com o arquivo antigo: `expected '…' not to match /retida até lá, sem perder mensagem ne…/`                                                                                                                                                                                                                                                                                                                                                                               |
| carga2-05 (baixa) | A tarefa trata SIGTERM: termina a mensagem em voo, não começa outra, devolve as reservadas e sai com 0 (motivo `interrompida`); a limpeza para entre lotes. A unit ganhou `TimeoutStopSec=4min` (mais que 3 × 60 s, o orçamento máximo da conversa) e o comentário deixou de prometer entrega única: as trancas impedem duas rodadas ao mesmo tempo; a entrega é "pelo menos uma vez" (`src/tarefas.ts`, `tarefas/executor.ts`, `email/fila.ts`, `nucleo/limpeza.ts`, `systemd/unificar-tarefa@.service`, README §20)                                                               | `integracao/nucleo-fila-memoria.test.ts` ("SIGTERM no meio da rodada…": 12 mensagens, SIGTERM depois de 3 recebidas, saída 0, enviadas = recebidas, o resto pendente sem reserva e sem tentativa gasta; a rodada seguinte completa as 12 sem repetir) e `unidade/implantacao.test.ts` ("carga2-05…"). Sem o tratador do SIGTERM: `expected null to be +0`; com a unit antiga: `not to match /impedem a dupla entrega mesmo se uma …/`                                                                                                                                                               |

Testes novos: `apps/api/test/unidade/email-texto-linear.test.ts` (com a
referência das expressões antigas em `test/apoio/mensagemDeReferencia.ts`)
e `apps/web/e2e/nucleo-revisao2.spec.ts` (5); os outros casos entraram nos
arquivos existentes. O e2e do canal (`nucleo-notificacoes.spec.ts`) grava a
linha do canal como o PHP grava, porque o `notificar` do app a recusa.

### 17.2 Estado final dos NC afetados

| NC   | Estado final                                                                                                      | Testes                                               |
| ---- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| NC3  | feito (a contagem só pelo índice, menos as do canal escondidas: carga2-03)                                        | `nucleo-rotas`, `nucleo-notificacoes`                |
| NC5  | feito com XN5 e XN21                                                                                              | `nucleo-rotas`, `nucleo-notificacoes`, e2e           |
| NC11 | feito (o foco no título ao abrir sem mudar de tela: web2-03)                                                      | `nucleo-revisao2.spec.ts`                            |
| NC12 | feito (seta para cima abre na última; pontas sem volta; um só dropdown no topo: web2-02, web2-04)                 | `nucleo-revisao2.spec.ts`, `nucleo-revisao1.spec.ts` |
| NC13 | feito (nunca dois feeds em voo, também ao abrir e marcar: web2-01)                                                | `nucleo-revisao2.spec.ts`                            |
| NC15 | feito com XN4, XN16, XN21 e XN29 (no Node, só a tarefa da hora cheia grava o canal)                               | `nucleo-rotas`, `nucleo-notificacoes`, e2e           |
| NC24 | feito com XN26 (varredura linear)                                                                                 | `email-texto-linear`, `nucleo-email`                 |
| NC23 | feito com XN20 (a mensagem em `Buffer`s; 16 MB no heap de 256 MB)                                                 | `email-mensagem`, `nucleo-fila-memoria`              |
| NC22 | feito (a escrita da mensagem por blocos com `drain`, no mesmo orçamento)                                          | `nucleo-fila-smtp`, ponta a ponta                    |
| NC30 | feito (INSERT só nas colunas do `MailQueue::enqueue`: seg2-02)                                                    | `nucleo-fila`, `usuario-do-banco`                    |
| NC31 | feito com XN27 e XN28                                                                                             | `nucleo-fila`, `nucleo-fila-memoria`, ponta a ponta  |
| NC33 | feito como a tarefa `fila-email` (situação `retida`; SIGTERM); "Processar agora" na etapa 3                       | `nucleo-tarefas`, ponta a ponta, `executor-unico`    |
| NC43 | feito (em produção, auditoria, fila e histórico de Documentos apagados pelas visões com o piso: seg1-06, fid2-02) | `nucleo-limpeza`, `usuario-do-banco`                 |
| NC61 | feito (a aba do painel normalizada como o PHP: fid2-01)                                                           | `nucleo-tradutor` (com a tela do PHP)                |
| NC62 | feito (o `page` com as minúsculas do PHP)                                                                         | `nucleo-tradutor`                                    |
| NC63 | feito (`m`, `slug` e `a` normalizados como o PHP)                                                                 | `nucleo-tradutor`                                    |

O resumo de §15.6 não muda: 56 feitos, 4 com o encaixe pronto, 1 preparado,
2 da etapa 3 e 1 que sai.

### 17.3 Divergências e defeitos do PHP

- **Divergências** (§5): novas XN26 (texto alternativo por varredura
  linear), XN27 (falha de configuração para a rodada), XN28 (tentativa gasta
  ao pegar a linha; `INTERROMPIDO`; SIGTERM) e XN29 (o canal só pela tarefa
  da hora cheia). Cada uma tem o comentário no código que a cita.
- **Defeitos do PHP** (§6): a lista desta rodada veio vazia. Fica registrado
  o PDN16 (o texto alternativo sem os endereços dos links quando o PCRE
  esgota o limite de retrocesso), achado ao medir o seg2-03. Não é urgente
  (nem segurança, nem LGPD, nem perda de dado) e não foi corrigido no PHP.

### 17.4 Publicação (`deploy/vps`)

- `mariadb/webapp-visoes.sql`: a visão `unificar_webapp_historico_doc_vencido`
  (`created_at < NOW() - INTERVAL 365 DAY`), `SQL SECURITY DEFINER`, só
  SELECT e DELETE.
- `mariadb/webapp-privilegios.txt`: `mail_queue` com
  `INSERT(to_email,to_name,subject,body_html,module,ref_type,ref_id,is_test)`;
  a visão nova com `SELECT,DELETE`; os comentários de `mail_queue` e de
  `doc_document_history` dizem o que fica e por quê.
- `systemd/unificar-tarefa@.service`: `TimeoutStopSec=4min` e o comentário
  da entrega "pelo menos uma vez".
- `systemd/unificar-tarefa@fila-email.service.d/smtp.conf`: o comentário
  certo sobre o endereço bloqueado.
- `smoke-test.sh`: a situação `retida` reprova, com a dica da Administração
  > E-mail.
- `README.md` (runbook, §20): a tabela de privilégios com a visão nova e o
  INSERT da fila, o "parar no meio" (SIGTERM, `TimeoutStopSec`, "pelo menos
  uma vez", `INTERROMPIDO`), a unit e o smoke com `retida`.

### 17.5 Rodada final

Banco recriado do zero (`scripts/banco-local.php`, 143 tabelas), Redis com
prefixo próprio, API do e2e na porta 3280 e PHP na 8280 (23/12/2026):

- `pnpm typecheck`: sem erro (web, api e pacotes).
- `pnpm lint` (eslint + `prettier --check .`): sem aviso.
- `pnpm test`: shared 77, db 74, documentos 82; API 95 arquivos (1
  pulado), **1 152 testes passaram**, 7 pulados (1 159), em 808 s.
- `pnpm e2e` (build de produção): **158 passaram** (12,4 min), entre eles
  os 5 de `nucleo-revisao2.spec.ts`.
- `pnpm verificar:permkeys`: `catalogo.gerado.ts em dia (8 módulos, 248
permissões)`.
- `php tests/caracterizacao/verificar.php`: `OK: 7 alvo(s) idênticos ao
golden (346 divergência(s) aprovada(s) em excecoes.json)`.
- `deploy/vps`: `bash -n` e `shellcheck -x` sem aviso em `provisionar.sh`,
  `executor.sh`, `smoke-test.sh`, `lib/comum.sh`, `lib/webapp.sh` e
  `ensaio/ensaio-local.sh`. Ensaio local: `subir` e `validar` (nginx -t,
  php-fpm -t, systemd-analyze, visudo, MariaDB, apt, shellcheck) sem erro;
  `webapp` (build de 30 s, Node na caixa da unit, `/app/` pelo Nginx com 200
  no `/healthz`), com os GRANT novos aplicados (a visão
  `unificar_webapp_historico_doc_vencido` e o INSERT da fila por coluna);
  `tarefas` com `TUDO CERTO: 84 conferências` no smoke `--tarefas`, a fila
  entregando no SMTP de teste (`situacao=ok enviados=1`), a limpeza
  recusada sem o comprovante e depois `ok` com ele (`comErro=-`), o `ACCOUNT
LOCK` e o retorno. Por fim, `limpar`.

Dois tropeços da rodada, nenhum dos achados: (1) o banco de nome
`unificar_nuc1_fix2` fez o `medir-documentos.test.ts` recusar a execução
(o script exige um segmento "teste" no nome do banco, v3-trava_deploy-03);
a rodada valeu com `unificar_nuc1_fix2_teste`. (2) O caso "conteúdo que
não bate" de `integracao/nucleo-arquivos.test.ts` lia a pasta antes de o
`finally` da rota de teste apagar o temporário (a resposta sai antes);
falhava de forma estável nesta máquina e passou a esperar o temporário
sumir (`expect.poll`). O código de produção não mudou.

### 17.6 Pendências

- **O porte do RH8** (etapa 6) grava as notificações do canal pela tarefa
  da hora cheia (`notificarCanalDaHora`), nunca na hora da denúncia; o
  plano o cita (`docs/migracao-total.md`, RH8).
- **Reenvio das falhas por `CONEXAO`/`INTERROMPIDO`**: o "reenfileirar
  falhas" da tela da fila é da etapa 3 (§14.4); até lá, pelo PHP.
- As pendências de §16.6 continuam.

## 18. Revisão: correção das correções

A verificação das correções da §17 confirmou sete achados nelas mesmas
(23/12/2026): um de severidade média (vc-carga-01) e seis baixos. Todos
foram corrigidos no `webapp/` e, quando era o caso, no `deploy/vps/`. Cada
correção tem um teste de regressão, provado como nas §16 e §17: o defeito
recolocado (o arquivo de antes, `git show HEAD:`, ou um mutante de uma
linha), o teste falhando com a mensagem da última coluna, a correção de
volta e o teste passando. Nenhuma linha do PHP foi alterada.

### 18.1 O que mudou, por achado

| Achado              | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Teste (e a falha com o defeito de volta)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| vc-carga-01 (média) | O teste da memória da fila passou a usar o lote real: 300 mensagens (o padrão de `TAREFAS_FILA_LIMITE`) de ~1 MB cada, mais de 256 MiB de `body_html` somados, com o heap de 256 MB da unit (`--max-old-space-size=256`); confere que todas saem, que o SMTP de teste recebe as 300 e que o pico do heap fica abaixo da soma dos corpos. Com 200 linhas o teste da §16 passava mesmo com o lote lido inteiro. O código da fila não mudou (já lê o corpo uma mensagem por vez, carga1-01)                                                                                                                                                                                                                                         | `integracao/nucleo-fila-memoria.test.ts` ("o lote real de 300 mensagens de ~1 MB sai inteiro com o heap de 256 MB da unit…"). Com o mutante que lê `body_html` no SELECT do lote (`email/fila.ts`): `FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory` e `expected null to be +0`                                                                                                                                                                                                                                                                                                                                 |
| vc-seg-01 (baixa)   | `enviarEmail` oculta as credenciais que a conversa usa — a senha digitada na tela de teste (`opcoes.senha`) e o usuário trocado (`trocas.user`) —, não as gravadas (`email/envio.ts`; XN25). O SMTP de teste pode repetir, na recusa do `AUTH LOGIN`, a linha recebida (`test/apoio/smtpFalso.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                               | `diferencial/nucleo-email.test.ts` ("vc-seg-01: a senha e o usuário digitados na tela de teste (não gravados) também saem ocultos": `AUTH PLAIN` e `AUTH LOGIN`, a senha só em `opcoes.senha` e outra gravada; nem o token, nem o base64, nem a senha no erro ou na transcrição do Node; o PHP de verdade deixa sair, PDN13). Com os segredos antigos: `PLAIN: expected 'O servidor recusou na etapa "autentic…' to be 'O servidor recusou na etapa "autentic…'` (o token no fim do erro)                                                                                                                                                          |
| vc-fid-01 (baixa)   | Os casos do tradutor ganharam o K Kelvin (U+212A) no meio de um nome válido, que some como no PHP: `tab=se%E2%84%AActors` → setores, `slug=docu%E2%84%AAmentos&tab=categories` → categorias, `m=intranet&page=DOC%E2%84%AAuments` → Documentos da Intranet; e os nomes que um `toLowerCase` faria valer (`sekctors`, `dockuments`) não levam a lugar nenhum. O código não mudou (`minusculasPhp` e `nomeNormalizadoPhp` já eram os do PHP)                                                                                                                                                                                                                                                                                       | `diferencial/nucleo-tradutor.test.ts` (casos fixos e "vc-fid-01: o K (Kelvin) no meio de um nome válido some…", contra a tela do PHP de verdade: "Novo Setor", "Nova Categoria", "Documentos da Intranet", 403/404 nos outros). Com `minusculasPhp` trocada por `toLowerCase`: `4 failed \| 95 passed (99)` (3 casos fixos e o da tela do PHP)                                                                                                                                                                                                                                                                                                     |
| vc-seg-02 (baixa)   | Um critério só para "do canal", o do SQL, com a colação das colunas (`criterioDoCanal`; sem diferenciar maiúsculas, acentos e formas largas; espaços do fim ignorados): a lista, o feed e a tela geral recebem o `doCanal` do banco, e o `notificar` pergunta ao banco antes do `INSERT` e recusa (nada gravado, nenhum `AUTO_INCREMENT` gasto). O `ehNotificacaoDoCanal` compartilhado ignora maiúsculas ASCII e espaços no fim do módulo (`nucleo/notificacoes.ts`, `packages/shared/src/nucleo/notificacoes.ts`; §4.7)                                                                                                                                                                                                        | `integracao/nucleo-rotas.test.ts` ("vc-seg-02: maiúsculas, acentos e formas largas…": seis linhas gravadas como o PHP grava — `RH`, `rh `, `m=RH&page=Complaints`, `cómplaints`, o `ｍ` largo e a forma canônica —, no feed e na tela geral só com id opaco e hora truncada, fora do `ultimoId`, das `novas` e com `semAviso`; `abrir` pelo id do banco dá 404 e pelo opaco 200; `notificar` recusa cada link sem gastar `AUTO_INCREMENT`) e `packages/shared/test/nucleo.test.ts`. Com o código antigo: `Caso fictício A: expected 184886 to be less than 0`; sem a pergunta ao banco no `notificar`: `promise resolved "1" instead of rejecting` |
| vc-carga-02 (baixa) | `contarInvisiveisDoCanal` não para mais na primeira comum com mais de 2 h (supunha `created_at` crescente com o id). Uma consulta só conta exatamente as do canal ainda escondidas, presa por uma **marca de id** guardada por conexão: o maior id da tabela visto numa hora do banco; todo id até ele foi gravado até aquela hora, e uma linha do canal com esse id já aparece na hora cheia seguinte. Só vale marca de pelo menos 2 h antes da referência; se o relógio voltou ou o maior id caiu (restauração), a consulta corre sem limite (e as marcas são descartadas). Sem marca (o processo acabou de subir), a consulta passa por todas as não lidas da pessoa: mais lenta, mas exata (`nucleo/notificacoes.ts`; §15.5) | `integracao/nucleo-rotas.test.ts` ("vc-carga-02: uma comum com data antiga e id maior não faz o sino contar…": 3 000 comuns de 10 dias, linhas do canal de agora, da hora truncada e de 2 dias; 3 001, e com uma comum nova de data 5 dias atrás, 3 002, também pela rota `/notificacoes/contagem`) e o carga2-03 refeito (o `COUNT` só pelo índice; a consulta do canal com a marca em `range`, menos de 50 linhas lidas, e a contagem certa com uma linha do canal "futura"). Com o código antigo: `expected 3004 to be 3002` (e o carga2-03 sem o `range`)                                                                                      |
| vc-seg-03 (baixa)   | As três visões da limpeza leem o prazo **gravado** (`cleanup.audit_days`: padrão 365, piso 90; `cleanup.mail_queue_days`: padrão 60, piso 7, só `sent` e `failed`; `cleanup.doc_history_days`: padrão 0 = "nunca", piso 365), com a regra do `Cleanup::dias` (0 ou menos = nunca; senão, o maior entre o valor e o piso) e só na forma que a tela grava (`^[0-9]{1,5}$`; fora dela, vazias: XN30). Antes, o piso fixo (90, 7 e 365 dias) deixava a visão enxergar o que o prazo gravado ainda guarda — no histórico de Documentos, tudo com mais de 365 dias com o prazo "nunca" (`webapp-visoes.sql`, `webapp-privilegios.txt`, README §20)                                                                                     | `integracao/usuario-do-banco.test.ts` ("vc-seg-03: as visões da limpeza seguem o prazo GRAVADO…": linhas de 10, 200, 366, 380, 420 e 500 dias; sem as chaves, a visão do histórico vazia e o DELETE afeta 0, a da auditoria só de 366 para cima; os valores `0`, `1`, `200`, `365`, `400`, `450` e `3650` iguais a `Nucleo.prazoDoAlvo`; `" 400"`, `400abc`, `1e3`, `-5`, `abc` e vazio, nada). Com as visões antigas: `expected [ 366, 380, 420, 500 ] to deeply equal []`                                                                                                                                                                        |
| vc-carga-03 (baixa) | `unificar-executor php` (o retorno R1) fecha como `INTERROMPIDO`, com o mesmo `last_error` do Node, as pendentes com 3 tentativas que a 3ª queda do Node deixou reservadas, antes de gravar `cron.executor = php`: o PHP só pega `attempts < 3` e as deixaria pendentes para sempre. Com o systemd (os timers já parados), toda reserva; sem ele, só as reservadas há mais de 10 min, como o Node. Na saída, só a contagem (`executor.sh`; XN28; plano §8.12 e README §20)                                                                                                                                                                                                                                                       | `integracao/executor-unico.test.ts` ("vc-carga-03: "unificar-executor php" fecha como INTERROMPIDO…": a reservada há 1 dia e a há 2 min com 3 tentativas, uma com 2, uma nova e uma enviada; com o systemd, as duas de 3 tentativas viram `failed`/`INTERROMPIDO` com `Nucleo.FILA_EMAIL.erroInterrompido` e as outras ficam; sem o systemd, só a de 1 dia). Com o `executor.sh` antigo: `expected … to contain 'fila: 2 mensagem(ns) interrompida(s) …'`                                                                                                                                                                                          |

Nenhum teste novo em arquivo novo: os casos entraram nos arquivos
existentes. O `smtpFalso` ganhou a repetição da linha recebida na recusa do
`AUTH LOGIN`; `usuario-do-banco.test.ts` ganhou o `comPrazos` (grava e
devolve as chaves `cleanup.*`), usado também pelos casos seg1-06 e
seg2-02, que agora gravam o prazo mínimo para enxergar pela visão o que
passou do piso.

### 18.2 Estado final dos NC afetados

| NC   | Estado final                                                                                                        | Testes                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| NC3  | feito (a contagem exata também com uma comum de data antiga e id maior: vc-carga-02)                                | `nucleo-rotas`                          |
| NC5  | feito com XN5 e XN21 (o "do canal" pelo critério do banco: vc-seg-02)                                               | `nucleo-rotas`                          |
| NC15 | feito com XN4, XN16, XN21 e XN29 (um critério só, o do SQL, também no `notificar`: vc-seg-02)                       | `nucleo-rotas`, `nucleo` (shared)       |
| NC19 | feito com XN25 (também as credenciais digitadas na tela de teste: vc-seg-01)                                        | `nucleo-email`                          |
| NC31 | feito com XN27 e XN28 (no retorno ao PHP, o `unificar-executor php` fecha a pendente com 3 tentativas: vc-carga-03) | `nucleo-fila-memoria`, `executor-unico` |
| NC33 | feito como a tarefa `fila-email` (o lote padrão de 300 provado com o heap da unit: vc-carga-01)                     | `nucleo-fila-memoria`                   |
| NC40 | feito com XN30 (as visões seguem o prazo gravado: vc-seg-03)                                                        | `usuario-do-banco`                      |
| NC43 | feito (auditoria, fila e histórico de Documentos apagados pelas visões presas ao prazo gravado: vc-seg-03)          | `nucleo-limpeza`, `usuario-do-banco`    |
| NC61 | feito (o K Kelvin no meio do nome some, como no PHP: vc-fid-01)                                                     | `nucleo-tradutor` (com a tela do PHP)   |
| NC62 | feito (idem no `page` da Intranet: vc-fid-01)                                                                       | `nucleo-tradutor` (com a tela do PHP)   |

O resumo de §15.6 não muda: 56 feitos, 4 com o encaixe pronto, 1 preparado,
2 da etapa 3 e 1 que sai.

### 18.3 Divergências e defeitos do PHP

- **Divergências** (§5): nova XN30 (prazo gravado fora da forma da tela: as
  visões não enxergam nada). XN25 (as credenciais digitadas na tela) e XN28
  (o `unificar-executor php` fecha a pendente com 3 tentativas) foram
  ampliadas; §4.7 diz que o critério do canal é o do banco.
- **Defeitos do PHP** (§6): o PDN13 foi ampliado. O `MailConfig::redact`
  usa só a senha e o usuário **gravados**; na tela de teste de e-mail com a
  senha digitada (antes de gravar), a recusa que repete o token
  (`AUTH PLAIN`) ou o base64 da senha (`AUTH LOGIN`) leva a senha digitada
  ao resultado da tela e a `mail_tests.error_message`/`transcript`.
  Reprodução: o caso "vc-seg-01" do diferencial, com o PHP de verdade. Não
  é urgente (depende de o servidor repetir a credencial na recusa; só
  administradores usam a tela e veem o histórico) e não foi corrigido no
  PHP. O vc-carga-03 não é defeito do PHP: no PHP puro a pendente com 3
  tentativas não existe (ele só conta a tentativa no resultado); ela nasce
  de uma queda do Node (XN28).

### 18.4 Publicação (`deploy/vps`)

- `mariadb/webapp-visoes.sql`: as três visões com o prazo gravado (padrão,
  piso e forma da tela, acima); continuam `SQL SECURITY DEFINER`,
  atualizáveis (o DELETE pela visão funciona) e só com SELECT e DELETE. O
  `provisionar.sh --somente webapp` as reaplica junto com os GRANT
  (`lib/webapp.sh`).
- `mariadb/webapp-privilegios.txt`: os comentários de `audit_log`,
  `mail_queue` e `doc_document_history` dizem que a visão segue o prazo
  gravado.
- `executor.sh`: o `php` fecha as pendentes com 3 tentativas como
  `INTERROMPIDO` antes de gravar `cron.executor = php`, e só escreve a
  contagem.
- `README.md` (runbook, §20): a tabela das visões, o parágrafo do prazo
  gravado e o `php` do `unificar-executor`; o plano (§8.12 de
  `docs/migracao-total.md`) citava o passo no retorno R1, que saiu em
  23/12/2026 (fica só a contingência R2).

### 18.5 Rodada final

Bancos recriados do zero (`scripts/banco-local.php`, 143 tabelas; o do
`pnpm test` com o segmento "teste" no nome, que o `medir-documentos.test.ts`
exige, e outro para o e2e), `dist/` apagados antes do build, Redis com
prefixo próprio, API do e2e na porta 3281 e PHP na 8281 (23/12/2026):

- `pnpm typecheck`: sem erro (web, api e pacotes).
- `pnpm lint` (eslint + `prettier --check .`): sem aviso, depois de corrigir
  dois avisos do próprio diff (`no-unsafe-argument` num `new Map()` sem tipo
  em `nucleo/notificacoes.ts` e `no-unsafe-return` num `Object.fromEntries`
  do `executor-unico.test.ts`) e de formatar os arquivos do diff.
- `pnpm test`: shared 78, db 74, documentos 82; API 95 arquivos (1
  pulado), **1 166 testes passaram**, 4 pulados (1 170), em 641 s. Na
  primeira passada, uma falha fora do diff: `intranet-pdf.test.ts` ("rede
  bloqueada", `csp=true: expected 7 to be 6`: uma conexão TCP a mais na
  porta-isca, sem nenhum pedido HTTP), com a máquina carregada por outras
  rodadas; o arquivo sozinho passou três vezes seguidas e a suíte inteira,
  repetida, passou.
- `pnpm e2e` (build de produção): **158 passaram** (11,1 min).
- `pnpm verificar:permkeys`: `catalogo.gerado.ts em dia (8 módulos, 248
permissões)`.
- `php tests/caracterizacao/verificar.php`: `OK: 7 alvo(s) idênticos ao
golden (346 divergência(s) aprovada(s) em excecoes.json)`.
- `deploy/vps`: `bash -n` e `shellcheck -x` sem aviso em `provisionar.sh`,
  `executor.sh`, `smoke-test.sh`, `lib/comum.sh`, `lib/webapp.sh` e
  `ensaio/ensaio-local.sh`. Ensaio local: `subir` e `validar` sem erro;
  `webapp` (Node na caixa da unit, `/app/` pelo Nginx com 200 no
  `/healthz`), com as visões novas aplicadas junto com os GRANT; `tarefas`
  com `TUDO CERTO: 84 conferências` no smoke `--tarefas`, a fila entregando
  no SMTP de teste (`situacao=ok enviados=1`), a limpeza recusada sem o
  comprovante e depois `ok` com ele (`comErro=-`; as linhas vencidas de
  auditoria e fila do ensaio apagadas pelas visões presas ao prazo
  padrão), o `ACCOUNT LOCK` e o retorno, com `fila: nenhuma mensagem
interrompida pelo Node na 3ª tentativa` e `executor único: o PHP`. Por
  fim, `parar` e `limpar`.

### 18.6 Pendências

- **Prazos da limpeza gravados à mão** (XN30): antes da virada, conferir no
  banco de produção que `cleanup.audit_days`, `cleanup.mail_queue_days` e
  `cleanup.doc_history_days`, quando existem, têm só dígitos (a tela grava
  assim); um valor como `" 400"` faria a limpeza do Node não apagar nada
  naquele alvo. A consulta só lê `settings`:
  `SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE 'cleanup.%_days' AND setting_value NOT REGEXP '^[0-9]{1,5}$'`
  (nenhuma linha = tudo certo).
- **A marca de id é por processo** (vc-carga-02): nas primeiras duas a três
  horas depois de a API subir, a contagem das do canal escondidas passa por todas
  as não lidas da pessoa (exata, mais lenta: cerca de 20 ms para 30 000 não
  lidas na medição desta etapa); depois, só pelas acima da marca.
- As pendências de §17.6 continuam.

## 19. Conferência final

A conferência final da etapa 1 (23/12/2026, sobre o commit `4447b4f`) fez a
crítica de completude — o PHP do núcleo e os NC1–NC64 contra o código e os
testes, e os documentos contra o código —, corrigiu o que faltava, cada
lacuna de código com teste, e repetiu a rodada inteira numa cópia limpa do
repositório. Nenhuma linha do PHP foi alterada.

### 19.1 O que foi conferido

- Cada NC de §2 contra o código (`apps/api/src/nucleo`, as rotas, as telas,
  `deploy/vps`) e contra a coluna "Testes" de §15.6, §16.2, §17.2 e §18.2;
  os detalhes de tela do sino (NC12–NC14) contra `assets/core/app.js` e
  `core/views/layout.php`.
- As divergências de §5 contra os comentários no código; os defeitos do PHP
  de §6; os achados refutados das revisões que pediam ajuste de texto ou
  registro (fid1-03, fid2-03, fid2-04, web2-05).
- As pendências (§11, §14.4, §15.9, §16.6, §17.6, §18.6) contra o plano
  (`migracao-total.md`): o que depende do dono, de uma data ou de uma etapa
  virou item do plano.
- Os documentos (este, `migracao-total.md`, `arquitetura.md`,
  `webapp/README.md`, `deploy/vps/README.md`) e os comentários dos arquivos
  de publicação contra o código de hoje.

### 19.2 O que faltava e o que mudou

| #   | Lacuna                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Correção                                                                                                                                        | Teste (e a falha com a lacuna de volta)                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | NC12, NC13 e NC14 sem teste em três pontos que o PHP tem: o contador "99+" acima de 99, o tempo relativo da lista do sino ("há N min", "há N h" e a data; só o "agora" era conferido) e o aviso de canto que some sozinho depois de 8 s                                                                                                                                                                                                                                                                                                                                                                                                  | O código já fazia; faltava o teste                                                                                                              | `apps/web/e2e/nucleo-completude.spec.ts` (2 testes): 103 não lidas → "99+" e o rótulo "Notificações: 103 não lidas"; 99 → "99"; "há 5 min", "há 2 h" e `dd/mm/aaaa`; o aviso visível aos 5 s e fora da tela antes dos 13 s, sem ninguém tocar nele. Com cada lacuna de volta numa cópia: o contador com `n > 999` dá `Expected: "99+"`, `Received: "103"`; sem o ramo "há N h", `Expected substring: "há 2 h"` com a data no lugar; o aviso com 30 s de duração, `toHaveCount(0)`: `Expected: 0`, `Received: 1` |
| F2  | XN20, XN29 e XN30 sem o comentário no código que §15.6, §16.3, §17.3 e §18.3 prometem; XN28 citado só no `executor.sh`, longe do `fila.ts` que a faz                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Citações em `email/mensagem.ts` (XN20), `email/fila.ts` (XN28), `nucleo/notificacoes.ts` (XN29) e `deploy/vps/mariadb/webapp-visoes.sql` (XN30) | `apps/api/test/unidade/porte-nucleo-divergencias.test.ts` (3 testes: a tabela vai de XN1 ao último sem buraco, cada XN tem citação no código, nenhum código cita XN fora da tabela). Com os arquivos de antes: `expected [ 'XN20', 'XN29', 'XN30' ] to deeply equal []`                                                                                                                                                                                                                                         |
| F3  | NC35 com "—" na coluna de testes, embora coberto                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | §15.6 aponta os testes                                                                                                                          | `integracao/login.test.ts` (o IP da linha `login` da auditoria vem do `X-Forwarded-For` do Nginx) e `integracao/revisao-adversarial.test.ts` (o cabeçalho só vale vindo do loopback), que já existiam                                                                                                                                                                                                                                                                                                           |
| F4  | O comentário da unit `systemd/unificar-tarefa@.service` dava o nome antigo da trava, sem o banco (carga1-06)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Comentário corrigido                                                                                                                            | — (o nome é conferido em `integracao/nucleo-tarefas.test.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| F5  | Documentação desatualizada: o sumário sem §17 e §18; §15.5 com "200 corpos" (o teste usa 300 desde a vc-carga-01); §15.6 com "XN1–XN20"; §16 com "25 achados" (foram 23 confirmados de 26); a XN8 prometia a mesma saída "para tudo o que a tela grava", o que não vale para a primária curta gravada pela Aparência (fid1-03, fid2-04); a XN22 sem o caso do `MAIL_FROM` vazio (fid2-03); `arquitetura.md` §12 dizia que faltavam a unit e os timers (existem desde a etapa Deploy, desligados); o `webapp/README.md` sem os serviços do núcleo na estrutura da API e dizendo que todas as notificações dos e2e nascem do `notificar()` | Texto corrigido em cada lugar                                                                                                                   | `unidade/docs-ancoras.test.ts` (links e âncoras dos documentos)                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| F6  | A medição da revisão 2 refutada como defeito do porte por ser igual ao PHP (web2-05: o texto esmaecido do sino com 3,29:1 no topo escuro), que pedia registro como defeito do PHP                                                                                                                                                                                                                                                                                                                                                                                                                                                        | PDN17 (§6) e a decisão do dono no plano (§10)                                                                                                   | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| F7  | Pendências desta etapa sem lugar no plano: a consulta dos prazos da limpeza antes da virada (XN30, §18.6), a correção opcional das linhas antigas do canal (§16.6), a medição no VPS (§15.9), o smoke `--tarefas` no monitoramento (§16.6), a cadência × tentativas da fila (§14.4), as regras de cada módulo (auditoria só por `registrarAuditoria`, notificação pelo `notificar` com o link antigo, cada divergência citada no código) e a cor do PDN17                                                                                                                                                                                | Notas datadas em `migracao-total.md` §7.1, §8.1, §8.2 e §10                                                                                     | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

Nenhum NC sem código. O resumo de §15.6 não muda: 56 feitos, 4 com o
encaixe pronto, 1 preparado, 2 da etapa 3 e 1 que sai. NC12–NC14 ganham
`nucleo-completude.spec.ts`; NC35, os dois testes de F3.

### 19.3 Rodada final, numa cópia limpa (saída real)

Um `git clone` do repositório em `7459b7a` (o código e os testes desta
conferência; depois dele só mudaram estes dois documentos), com os arquivos
ainda não commitados copiados por cima; `node_modules` e `dist` apagados (0
restantes); bancos recriados do zero (`unificar_nuc1_final_teste` e
`unificar_nuc1_final_e2e`); API do e2e na porta 3290 e PHP na 8290
(23/12/2026, 05:44–06:22):

- `pnpm install --frozen-lockfile`: 571 pacotes, sem mudar o lockfile.
- `pnpm typecheck`: sem erro nos 5 projetos.
- `pnpm lint`: ESLint sem erro; o Prettier acusou só `docs/migracao-total.md`
  e `docs/porte-nucleo.md`, então em edição. Repetido sobre o texto final
  numa segunda cópia limpa (abaixo): sem erro.
- `pnpm verificar:permkeys`: "catalogo.gerado.ts em dia (8 módulos, 248
  permissões)".
- `pnpm test`: shared 78, db 74, documentos 82; API "Test Files 96 passed |
  1 skipped (97)", "Tests 1166 passed | 7 skipped (1173)" (507 s; os 4
  pulados condicionais de sempre e as 3 medições, que só rodam com
  `MEDIR_NUCLEO=1`).
- `pnpm e2e`: "160 passed (9.9m)".
- Diferenciais do núcleo no PHP 8.4 da produção
  (`PHP_BIN=/opt/php84/bin/php`: `diferencial/nucleo-*`, `php-mailer-log` e
  `unidade/email-*`): "Test Files 12 passed (12)", "Tests 204 passed (204)".
- `php tests/caracterizacao/verificar.php` (PHP 8.3): "OK: 7 alvo(s)
  idênticos ao golden (346 divergência(s) aprovada(s) em excecoes.json)" — o
  PHP não mudou de comportamento.
- `php tests/ambiente/testar.php`: "PASSOU: 199 ok, 0 falha(s)".
- `bash -n` e `shellcheck -x` nos 12 scripts `.sh` de `deploy/vps`: sem
  aviso.
- Ensaio local do VPS (`ensaio-local.sh`, banco
  `unificar_nuc1_final_ensaio`): `subir --recriar-banco`, `validar` (Nginx,
  PHP-FPM, `systemd-analyze`, Redis, AppArmor, `shellcheck`), `webapp`,
  `webapp-testar` (e2e pelo Nginx: "148 passed (11.1m)"; smoke: "TUDO CERTO:
  187 conferências"), `tarefas`, `parar` e `limpar`, todos com saída 0. Em
  `tarefas`: com o executor PHP a tarefa sai sem fazer nada; com o Node a
  fila entrega pelo SMTP de teste com o usuário de banco de produção, o
  journal só com ids e contagens; a trava com o banco no nome segura a
  segunda execução; a limpeza é recusada sem o comprovante do backup (saída 3) e, com ele, apaga as 6 linhas vencidas sem erro de privilégio; o
  `smoke-test.sh --tarefas` dá "TUDO CERTO: 84 conferências"; o ACCOUNT LOCK
  barra o `cron.php`; o retorno ao PHP diz "fila: nenhuma mensagem
  interrompida pelo Node na 3ª tentativa" e "executor único: o PHP".

Na retomada, depois de fechar o texto (23/12/2026, 11:07–11:35):

- A prova da F1 (§19.2) na mesma cópia: os dois testes de
  `nucleo-completude.spec.ts` falham com cada lacuna de volta e passam com o
  código de hoje ("2 passed").
- Uma segunda cópia limpa (`git clone` de `9cc74e4` e o texto final por
  cima), com `pnpm install --frozen-lockfile`: `pnpm typecheck` sem erro; ESLint sem
  erro e `prettier --check .` sem aviso; `pnpm verificar:permkeys` em dia;
  `unidade/docs-ancoras` e `unidade/porte-nucleo-divergencias` (38 testes)
  passaram. Os testes por tipo (§20.3) foram contados nela, rodando os
  arquivos da etapa com o relatório JSON do vitest: todos passaram (3
  pulados, as medições).

### 19.4 O que fica, e onde

- **Decisões do dono** (plano §10): o IP da auditoria (mascarado com
  "Mostrar IP" auditado, ou restrito por permissão; §4.3); a configuração
  do e-mail no `webapp.env` ou só na tela (item 13); ~~a cadência da fila ×
  as 3 tentativas (§14.4, item 11)~~ (decidida em 23/12/2026: §21); a
  correção opcional das linhas antigas do
  canal com o segundo exato (§16.6, item 22); a cor do texto esmaecido do
  sino (PDN17).
- **Antes da virada** (plano §8.1 e §8.2): a consulta dos prazos
  `cleanup.*_days` (§18.6); a medição no VPS com `nucleo-medicoes.test.ts`
  (§15.5); o `unificar-smoke-test --tarefas` no monitoramento (§16.6).
- **Etapa 3**: as telas do e-mail, "Processar agora" e "Reenfileirar
  falhas"; Configurações (intervalos do sino, prazos e "Executar agora" da
  limpeza); o backup (N7) e o comprovante oficial; a Visão geral completa.
- **Etapa 6 (RH)**: as rotas de arquivos e o download por tipo (NC53,
  NC55); o canal pela tarefa da hora cheia (`notificarCanalDaHora`, XN29).
- **Etapa 11**: a rota pública `/index.php` sobre o tradutor; o modo
  instalado sem publicar; o modo sem PHP (`LIMPEZA_LOGS_DIRS`,
  `BACKUP_DIR`); o levantamento único dos privilégios; os gabaritos
  congelados destes diferenciais.
- Observações sem ação: a marca de id por processo (§18.6) e a memória das
  tarefas (§15.9).

## 20. Velocidade do porte

Números da etapa 1 inteira (com a etapa 0), para comparar com a parte 1 de
Documentos (`porte-documentos.md` §20) e com o piloto (`piloto-intranet.md`
§13), e para refazer a estimativa do plano (`migracao-total.md` §11). Mesmo
critério dos portes anteriores: linhas totais e "de código" (sem linha em
branco nem linha só de comentário). Contados na conferência final
(23/12/2026).

### 20.1 O que foi portado (PHP)

Arquivos inteiros onde a etapa portou o arquivo; só os trechos usados onde
portou uma parte (os números de linha de §1.1). Contagem com um script de
rascunho que soma as linhas dos arquivos e trechos abaixo:

| Parte                | Arquivos e trechos                                                                                                                                |    Linhas | De código |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------: | --------: |
| Notificações e sino  | `N/Notifications.php`; `auth.php` 334–404 e 776–814; `layout.php` 102–129; `N/Layout.php` 107; `assets/core/app.js` 57–248                        |       449 |       358 |
| E-mail e fila        | `N/Mailer.php`, `N/MailerException.php`, `N/MailConfig.php`, `N/MailSecret.php`, `N/MailQueue.php`                                                |     1 232 |       878 |
| Casca dos e-mails    | `N/MailTemplate.php`                                                                                                                              |       255 |       185 |
| Auditoria            | `N/Audit.php`; `admin.php` 29–52, 74, 241–311 e 1396–1439                                                                                         |       205 |       184 |
| Limpeza              | `N/Cleanup.php`; `N/Backup.php` 44–109, 225–380 e 1950–2010; `admin.php` 1440–1700                                                                |       885 |       660 |
| Cron do núcleo       | `cron.php`, `N/Settings.php`                                                                                                                      |       402 |       275 |
| Arquivos             | `Upload.php` e `DownloadController.php` do RH; `Upload.php` e `config/app.php` 12–37 do chat; `config.php` 27–29, 309–375 e 455–485 da manutenção |       777 |       544 |
| Tradutor e endereços | `core/helpers.php` 15–57; `core/bootstrap.php` 111–118, 263–290 e 359–376; `Complaint.php` 150–213                                                |       161 |       115 |
| **Total**            |                                                                                                                                                   | **4 366** | **3 199** |

Fora da conta: `N/Tokens.php` e `N/Branding.php` (lidos pela casca, mas
portados pela etapa 4), as telas do e-mail, o IMAP e o backup (etapa 3) e
os mapas de Documentos e da Intranet (já portados com cada módulo).

### 20.2 O que foi escrito (TypeScript, testes e publicação)

O diff de `webapp/` e `deploy/vps/` desde `8c3c5f3` (o commit anterior à
etapa 0) até a árvore da conferência final, sem o `pnpm-lock.yaml`: linhas
acrescentadas (arquivos novos inteiros) e removidas.

| Código                                                                                                                                                                               | Linhas (+) | De código (+) | Removidas |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------: | ------------: | --------: |
| API (`apps/api/src`: e-mail 2 073, arquivos 964, notificações 492, tarefas 391, limpeza 350, tradutor 277, rotas 254, Documentos sobre o serviço de arquivos +323 −385, o resto 430) |      5 554 |         3 889 |       474 |
| Telas (`apps/web/src`: sino, tela geral, auditoria, Visão geral, Shell, menus)                                                                                                       |      1 448 |         1 096 |       173 |
| Contratos e mensagens (`packages/shared/src/nucleo`)                                                                                                                                 |      1 079 |           659 |        14 |
| Schema (`packages/db`: `mail_queue`, `mail_tests`, `password_resets`)                                                                                                                |         88 |            66 |         0 |
| **Total do código**                                                                                                                                                                  |  **8 169** |     **5 710** |   **661** |

| Testes                                                                                       |                   Linhas (+) |
| -------------------------------------------------------------------------------------------- | ---------------------------: |
| Diferenciais contra o PHP (9 arquivos novos e os casos em outros 2) e o harness `nucleo.php` |                  4 040 + 211 |
| Integração (7 arquivos novos e os casos novos em `usuario-do-banco` e `acesso`)              |                        3 561 |
| Unidade da API (3 arquivos novos e os casos em `implantacao`) e dos pacotes (`shared`, `db`) |                    681 + 420 |
| Apoio (SMTP de teste, `nucleo.ts`, referência do texto alternativo)                          |                          736 |
| E2E (5 specs `nucleo-*` e os ajustes nos outros) e apoio                                     |                  1 316 + 177 |
| **Total dos testes**                                                                         | **11 142** (9 554 de código) |

Publicação (`deploy/vps`, com o runbook §20 do README): +2 148 linhas
(1 425 de código), −67. Esta especificação: ~2 950 linhas.

**Proporções** (linhas de código): **1,8 linha de TypeScript por linha de
PHP portada** (Documentos parte 1: 1,7; piloto: 2,9); **3,0 de testes**
(Documentos: 1,8; piloto: 3,7); **4,8 no total** (Documentos: 3,5; piloto:
6,6). Os testes pesam mais que em Documentos porque cada serviço do núcleo
foi comparado com o PHP de verdade no mesmo gesto (o SMTP de teste dos dois
lados, a fila e a limpeza em duas cópias do mesmo banco) e porque as quatro
rodadas de revisão deixaram um teste de regressão por achado.

### 20.3 Testes, por tipo

Contados pelo relatório JSON do vitest sobre os arquivos da etapa (os casos
gerados por laço ou por tabela só aparecem na execução) e pelos `test(` dos
specs; nos arquivos que já existiam, só os casos novos:

| Tipo                     | Arquivos e casos                                                                                                                                                                                                                                                                                 |  Testes |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------: |
| Unidade                  | API: `email-mensagem` 17, `email-texto-linear` 13, `porte-nucleo-divergencias` 3 e 15 casos novos em `implantacao` (unit, timers, complementos, `smtp.conf`, executor); `packages/shared` `nucleo.test.ts` 42 (contratos e mensagens); as tabelas do núcleo no `schema-confere`                  |      90 |
| Integração               | `nucleo-rotas` 20, `nucleo-arquivos` 17, `nucleo-tarefas` 12, `nucleo-fila-smtp` 7, `executor-unico` 6, `nucleo-fila-memoria` 4, `nucleo-medicoes` 3 (só com `MEDIR_NUCLEO=1`); 7 casos novos em `usuario-do-banco` e 1 em `acesso`                                                              |      77 |
| Diferencial contra o PHP | `nucleo-tradutor` 99 (a maioria por tabela, um caso por endereço antigo), `nucleo-email` 44, `nucleo-fila` 8, `nucleo-notificacoes` 6, `nucleo-auditoria` 5, `nucleo-fila-ponta-a-ponta` 3, `nucleo-limpeza` 3, `nucleo-limpeza-semeado` 1, `nucleo-sino-php` 1; 1 caso novo em `php-mailer-log` |     171 |
| E2E                      | `nucleo-notificacoes` 8, `nucleo-revisao1` 6, `nucleo-revisao2` 5, `nucleo-auditoria` 3, `nucleo-completude` 2                                                                                                                                                                                   |      24 |
| **Total**                |                                                                                                                                                                                                                                                                                                  | **362** |

Desses, 69 (58 do vitest e 11 dos e2e) trazem no nome o id de um achado das
revisões; os outros achados ganharam caso num teste que já existia. Os
diferenciais rodam no PHP 8.3 do contêiner e no 8.4 da produção
(`PHP_BIN`), com o SMTP de teste dos dois lados.

### 20.4 Tempo

Construção e conferência final pelo relógio dos agentes; revisão pelas datas
dos arquivos de rascunho de cada etapa e pelos commits do orquestrador (UTC;
as revisões rodaram as quatro lentes em paralelo):

| Etapa                                                                          | Quando                           |          Relógio |
| ------------------------------------------------------------------------------ | -------------------------------- | ---------------: |
| Especificar                                                                    | 12/12                            |           0 h 46 |
| Etapa 0 (o que sai da convivência)                                             | 12/12                            |           0 h 26 |
| API                                                                            | 12/12                            |           1 h 11 |
| Telas                                                                          | 12/12                            |           0 h 51 |
| Publicação (interrompida pelo limite semanal de uso, retomada dez dias depois) | 12/12 e 22/12                    | 0 h 59 + ~0 h 36 |
| Integrar                                                                       | 22/12                            |          ~1 h 15 |
| **Construção**                                                                 |                                  |      **~6 h 04** |
| Revisão, rodada 1 (4 lentes) e a verificação dos achados                       | 22/12, 19:04–20:11               |          ~1 h 07 |
| Correção da rodada 1                                                           | 22/12, 20:11–21:35               |          ~1 h 24 |
| Revisão, rodada 2 e a verificação                                              | 22/12, 21:35–23:05               |          ~1 h 30 |
| Correção da rodada 2                                                           | 22/12 23:05 – 23/12 01:14        |          ~2 h 09 |
| Verificação independente das correções                                         | 23/12, 01:14–03:10               |          ~1 h 56 |
| Correção das correções                                                         | 23/12, 03:10–05:12               |          ~2 h 02 |
| Conferência final (esta; interrompida pelo limite semanal de uso)              | 23/12, 05:13–05:55 e 11:07–11:35 | 0 h 42 + ~0 h 28 |
| **Total**                                                                      | 12/12 e 22–23/12                 |     **~17 h 22** |

Construir (com a publicação) levou ~35% do tempo; revisar, verificar e corrigir,
~65% (em Documentos parte 1: ~31% e ~65%; as duas rodadas, a verificação e a
correção das correções, sem a conferência final, ~58%). As revisões confirmaram 44 defeitos (23 na
rodada 1, 14 na rodada 2 e 7 nas próprias correções), um crítico (o sino em
laço com a sessão encerrada, web1-01) e três altos ou médios de memória e de
fila (carga1-01, carga2-01, vc-carga-01); todos corrigidos com teste. A
conferência final achou 3 lacunas de teste, 4 divergências sem citação no
código e 12 pontos de documentação. Os dez dias parados entre 12/12 e 22/12
e as cinco horas paradas da conferência (05:55–11:07), pelo mesmo limite de
uso, não entram na conta.

Ritmo: ~4 370 linhas de PHP em ~6 h de construção ≈ **720 linhas por hora**
só construindo (Documentos parte 1: ~6 060 linhas em ~6 h, ~1 000 por hora,
com o motor do piloto pronto). No **nível 1** do plano (construção, as duas
rodadas com as correções e a conferência final, que aqui faz o papel do
fechamento: ~13,4 h) ≈ **330 linhas por hora** (sem a conferência final,
~12,2 h e ~360); no **nível 2** (tudo: mais a verificação independente e a
correção das correções, ~17,4 h) ≈ **250**. Os relógios dos agentes
contam o tempo de trabalho; a rodada limpa e o ensaio da conferência
correram em segundo plano e terminaram às 06:22, já na interrupção.

### 20.5 O que foi mais caro

1. **O protocolo do e-mail** (13 dos 44 achados): o cliente SMTP próprio
   (STARTTLS com texto em claro, certificado em IP, o token do `AUTH PLAIN`
   no erro, o leitor sem teto nem orçamento), a mensagem em bytes (o
   quoted-printable, o comunicado de 16 MB no heap de 256 MB) e a fila (o
   lote lido inteiro, a mensagem que derruba a tarefa, a falha de
   configuração que não para a rodada, o SIGTERM). O PHP tem quase todos os
   mesmos defeitos (PDN12 a PDN14): a fidelidade não protegia, e só a carga
   e a segurança acharam.
2. **O anonimato do canal de denúncias** (6 achados em quatro rodadas):
   hora truncada não bastou; o id do banco, o buraco no `AUTO_INCREMENT`, o
   critério do canal em dois lugares e a contagem rápida o situavam em
   segundos. A solução final (o canal só pela tarefa da hora cheia, id
   opaco, critério só no SQL) saiu da terceira tentativa.
3. **A publicação e os privilégios** (10 achados): o executor único lido
   igual no Node e no bash, a trava com o banco no nome, as visões da
   limpeza presas ao prazo gravado, o INSERT por coluna, o retorno ao PHP com
   a fila pela metade. Cada privilégio fechado abriu a pergunta seguinte.
4. **O sino como SPA** (10 achados: web1-01 a web2-04): o laço com a
   sessão encerrada, o recuo que não dobrava, o teclado e o foco do dropdown
   do Bootstrap, dois pedidos ao mesmo tempo, dois menus abertos — o que a
   página do PHP tem de graça.

### 20.6 O que a parte 1 de Documentos barateou e o que encareceu

Barateou:

- **A forma de testar**: o harness PHP, o `ServidorPhp`, o e2e com o PHP
  vivo ao lado, os bancos de teste por `scripts/banco-local.php`; a etapa API
  já saiu com o SMTP e a fila comparados com o PHP de verdade.
- **O serviço de arquivos**: o envio em fluxo, o MIME real e o envio com o
  nome seguro de Documentos viraram o serviço do núcleo quase sem código
  novo (os perfis do RH, do chat e da manutenção são configuração).
- **A publicação**: a unit do Node, o Nginx, o `webapp.env`, o ensaio e o
  smoke; a etapa Deploy só acrescentou as tarefas, as visões e o executor.
- **As regras escritas**: ler só as colunas usadas, tetos explícitos,
  comparar com o mesmo gesto, prever o que a SPA precisa — e o método de
  revisão (quatro lentes, verificação independente).

Encareceu:

- **O rigor herdado**: quatro lentes em duas rodadas, mais a verificação
  das correções, custaram ~58% do tempo da etapa (com a conferência final, ~65%: o mesmo
  peso que em Documentos, ~65%), num código mais de infraestrutura que de tela.
- **Os privilégios por coluna** que Documentos inaugurou: cada gravação
  nova do núcleo pediu um GRANT, uma visão ou um SQL próprio (a auditoria e
  a fila sem o INSERT do Drizzle, as três visões da limpeza), e a revisão
  passou a atacar o usuário do banco.
- **Trocar o sino de Documentos** pelo do núcleo e mover os arquivos de
  Documentos para o serviço comum sem mudar o comportamento dele.

### 20.7 Comparação com a estimativa

O plano previa a etapa 1 com ~5 900 linhas (§5) no ritmo do bloco C, 310 a
464 linhas por hora no nível 1 (§11.3). Saíram ~4 370 linhas (as telas do
e-mail, o IMAP e o backup ficaram para a etapa 3) a ~330 linhas por hora no
nível 1 — **a ponta baixa da faixa**: essas 4 370 linhas cabiam entre 9,4 e
14,1 h e levaram ~13,4 h. No nível 2, ~250 linhas por hora contra 235 a 351
previstas: também a ponta baixa. A estimativa do resto foi refeita no plano
(`migracao-total.md` §11, nota de 22/12/2026).

---

## 21. Decisão do dono: espera entre as tentativas da fila

Decidido pelo dono em 23/12/2026 (plano §10, item 11; pendência de §14.4):
**"Espaçar as tentativas."** Antes, a `fila-email` rodava a cada 5 min com 3
tentativas sem espera: uma falha de conexão gastava uma tentativa por rodada
e uma queda de 15 min do servidor de e-mail virava falha definitiva. No PHP,
o cron de hora em hora (`MailQueue::MAX_ATTEMPTS = 3`) fazia as 3
tentativas cobrirem cerca de 2 h. Agora o app cobre cerca de 2 h também,
mantendo a 1ª tentativa rápida. Divergência nova: **XN31** (§5).

### 21.1 O desenho

- **Timer igual** (`*:0/5`, `deploy/vps/systemd/unificar-tarefa@fila-email.timer`)
  e a 1ª tentativa de uma mensagem nova na primeira rodada.
- **Espera mínima entre uma tentativa que falhou e a próxima: 60 min**, num
  ponto só do código: `Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos`, em
  `packages/shared/src/nucleo/email.ts`. O valor efetivo é
  `ESPERA_ENTRE_TENTATIVAS_MIN` = o maior entre ele e a reserva de 10 min
  (`apps/api/src/nucleo/email/fila.ts`): uma linha em envio nunca é tomada
  antes de a reserva vencer. Constante, e não variável de ambiente: o mesmo
  valor vale para a tarefa, o "Processar agora" e a tela da etapa 3; para
  mudar, troca-se a constante e publica-se.
- **Sem coluna nova** (quando decidido, o esquema ficava igual até o fim do
  prazo de retorno; desde 23/12/2026 não há prazo de retorno, e uma coluna
  própria para a próxima tentativa poderia entrar por migração versionada,
  mas a marca funciona, está testada e fica): a falha que gasta tentativa e
  não é a 3ª grava `reserved_at` com o `NOW()` do banco e `reserved_by` nulo
  — a **marca da última tentativa**. Só mais um caminho deixa `reserved_at`
  preenchido com `reserved_by` nulo: a soltura, sem tentar, de uma linha com
  tentativa gasta no lote do botão com `ignorarEspera` (V2-R1, §21.5); o PHP
  nunca o faz. A condição do lote (`condicaoDoLote`, em `fila.ts`):

  | Pendente com menos de 3 tentativas              | Quem a deixa assim                                                                                                              | Entra no lote                                      |
  | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
  | `reserved_at` nulo                              | nova, retida, solta pelo SIGTERM do lote da tarefa, reenfileirada, restaurada; ou o PHP depois de uma falha                     | na próxima rodada                                  |
  | a marca (`reserved_by` nulo, `reserved_at` = T) | a falha da 1ª ou da 2ª tentativa; ou o lote do botão com `ignorarEspera` solto sem tentar a linha (V2-R1)                       | depois de T + 60 min                               |
  | reservada, `attempts` = 0                       | o lote de uma rodada que caiu antes de pegar a linha                                                                            | depois de reserva + 10 min (como antes)            |
  | reservada, `attempts` > 0                       | a queda com a mensagem em voo (XN28: a tentativa já contada); ou o lote de uma rodada que caiu, numa linha que já tinha falhado | depois de reserva + 60 min (nunca menos que antes) |

  A linha com 3 tentativas e reservada (a 3ª queda) vira `failed`
  (`INTERROMPIDO`) na primeira rodada depois de a reserva vencer (10 min),
  sem esperar os 60: não há próxima tentativa a espaçar. A falha da 3ª
  tentativa vira `failed` sem marca, como no PHP.

- **Retida não espera.** A falha de configuração (XN7, XN27) não gasta
  tentativa e grava `reserved_at` nulo, como antes: não há tentativa a
  poupar, e a mensagem precisa sair na rodada seguinte ao conserto da
  configuração (esperar 60 min depois de o administrador arrumar a senha
  seria só atraso). A que já tinha falhado uma vez e fica retida volta a
  esperar só se falhar de novo por outro motivo. Exceção (V2-R1): no lote do
  botão com `ignorarEspera`, as linhas que a regra do lote (XN27) deixa
  retidas sem conversa e que esperavam a próxima tentativa ficam retidas
  **e** com a marca — ninguém as tentou; a que o botão tentou segue a regra
  de cima (no máximo uma por clique, porque a retida para o lote).
- **Os valores de `attempts` são os do PHP**: 1, 2 e 3 a cada falha, o
  envio grava a tentativa + 1, a retida devolve a contada ao reivindicar
  (XN28). A espera só muda **quando** a próxima tentativa acontece.
- **Quem vê a espera** (achado ver1-carga-02): sem isto, numa queda do SMTP
  a rodada devolvia zeros com N pendentes, sem explicação. `esperando` são
  as pendentes que a tarefa deixa de fora **só** por causa da espera — as
  que o "Processar agora" com `ignorarEspera` pegaria e a tarefa não:
  `condicaoEsperando()` = `condicaoDoLote(true) AND NOT condicaoDoLote()`,
  em `fila.ts` (a marca de uma falha, ou a reserva vencida de uma queda
  com tentativa gasta, há menos de 60 min; a linha livre e a em envio por
  outra rodada ficam de fora). `proximaTentativa` é quando a primeira delas
  volta ao lote (`reserved_at` + a espera da linha, no relógio do banco); a
  tarefa a tenta na rodada seguinte, até 6 min depois. Onde aparecem:
  - `estatisticaDaFila()` e o contrato `Nucleo.EstatisticaFila`
    (`packages/shared/src/nucleo/email.ts`): os campos `esperando` e
    `proximaTentativa` (`DataHoraBanco` ou nulo) — a tela da etapa 3 os
    recebe pela `TelaFila.estatistica` sem mudar a rota;
  - a tarefa `fila-email`: a contagem `esperando` na linha do journal
    (`... retidos=0 esperando=5`), na rodada e no `--simular`, e no registro
    da execução, só na rodada (o `--simular` não grava o registro:
    ver2-carga-02); com alguma esperando, a linha
    `Nucleo.MENSAGENS_NUCLEO.filaEsperando` ("fila-email: 5 esperando a
    próxima tentativa (60 min entre as tentativas); a primeira volta à fila
    em 23/12/2026 14:05 (horário do banco) e sai na rodada seguinte") — só
    contagem e hora;
  - o operador: a consulta pronta do `deploy/vps/README.md` ("Mensagens
    esperando a próxima tentativa"), só com contagem e hora.

  O `ResultadoProcessamento` (`{enviados, falhas, reagendados, retidos}`, o
  do PHP) não muda: o registro da rodada guarda os quatro números do PHP
  mais o `esperando`.

- **Os textos do deploy** dizem a espera: o comentário do timer
  (`unificar-tarefa@fila-email.timer`), o da unit (`unificar-tarefa@.service`,
  a queda reenvia 60 min depois), o `smtp.conf` instalado em
  `/etc/systemd/system/unificar-tarefa@fila-email.service.d/` (com o SMTP
  fora da caixa, a 3ª tentativa e o `failed` vêm cerca de 2 h depois da 1ª;
  achado ver1-carga-01, conferido pelo `implantacao.test.ts`) e o
  `deploy/vps/README.md` (rede, parada no meio, executor, consulta).

### 21.2 O PHP, se voltar

> **Desde 23/12/2026** não há retorno R1 (plano, §8.12). Na contingência R2 o
> PHP volta sobre o retrato tirado antes de o Node rodar a fila: não há marca
> nem pendente com 3 tentativas reservada. Esta subseção fica como registro
> do que foi provado (o PHP não trava com a marca), que deixou de ser
> requisito.

O `MailQueue::process` do PHP reserva `WHERE status = 'pending' AND attempts
< 3 AND (reserved_at IS NULL OR reserved_at < NOW() - INTERVAL 10 MINUTE)`:
para ele, a marca é uma reserva que vence em 10 min. Então, no retorno:

- **não trava**: passados 10 min da falha, o PHP pega a linha, reivindica com
  o bilhete dele e, no resultado, limpa as duas colunas (sucesso, falha ou
  retida) — a fila anda como sempre; o PHP só tenta antes do que o Node
  tentaria (na produção, de hora em hora);
- **não manda em dobro**: a marca tem `reserved_by` nulo, e toda gravação
  depois do envio, nos dois lados, confere o bilhete da linha;
- **não perde mensagem**: toda linha termina `sent` ou `failed`, com os
  mesmos `attempts` que o Node daria;
- o `unificar-executor php` (`deploy/vps/executor.sh`,
  `fila_fechar_interrompidas`) só fecha as pendentes com 3 tentativas; a
  marca existe só com 1 ou 2 e não é tocada (`executor-unico.test.ts`);
- a tela de e-mail do PHP não mostra `reserved_at`; a estatística ("retidas")
  conta só `error_code`, que não muda.

Na virada PHP → Node, as pendentes que o PHP deixou com falha não têm marca
(`reserved_at` nulo): o Node as tenta na primeira rodada — a única vez em que
a espera não vale, e o cron de hora em hora do PHP já as tinha espaçado.

### 21.3 Corridas

- **Duas rodadas ao mesmo tempo** (a tarefa e o "Processar agora"): o
  `UPDATE` do lote trava e relê cada linha; quem chega depois vê a reserva
  nova (e, com tentativa gasta, mais 60 min de espera) e não a pega; a
  reivindicação por bilhete continua valendo.
- **O botão que ignora a espera e a tarefa juntos**: com `ignorarEspera`, a
  marca não segura a linha, mas a reserva de outra rodada (`reserved_by`
  preenchido, menos de 10 min) segura — uma linha em envio nunca é pega.
- **PHP e Node na mesma fila**: o PHP lê a marca como reserva de 10 min; o
  Node lê a reserva do PHP sem tentativa gasta como a de sempre (10 min) e,
  com tentativa gasta, espera 60 min a partir dela (o PHP não conta a
  tentativa ao reivindicar: a espera fica maior, nunca menor).
- **Reserva vencida**: tabela de §21.1.
- **Relógio**: a marca é gravada com o `NOW()` do banco e comparada com o
  `NOW()` do banco, como a reserva; o relógio do Node não entra. O fuso da
  sessão é `-03:00` nos dois lados (`packages/db/src/conexao.ts`,
  `core/src/DB.php`).

### 21.4 Quanto tempo uma mensagem leva até a falha definitiva

Com a rodada a cada 5 min (o timer tem até 30 s de atraso aleatório e 30 s
de precisão: até 6 min entre duas rodadas), cada conversa com o servidor
limitada a 3 × `mail.timeout` (45 s com o padrão de 15 s; no máximo 3 min) e
**o servidor recusando a conexão ou respondendo logo** (a queda comum: o
endereço não atende, a rede da unit o bloqueia, o servidor devolve 4xx), a
rodada termina em segundos e a tabela vale. Com o servidor calado, não: ver
logo abaixo.

| Momento                                  | Pior caso, servidor recusando ou respondendo logo                 |
| ---------------------------------------- | ----------------------------------------------------------------- |
| 1ª tentativa                             | até 6 min depois de enfileirada                                   |
| 2ª tentativa                             | entre 60 e 66 min depois da falha da 1ª                           |
| 3ª tentativa (a falha definitiva)        | entre 60 e 66 min depois da falha da 2ª                           |
| **Do enfileiramento à falha definitiva** | **cerca de 2 h 20 min** (6 + 66 + 66 min, mais as três conversas) |

Entre a 1ª e a 3ª tentativa passam no mínimo 2 h. Antes desta decisão eram
cerca de 10 min; no PHP, até ~3 h (1ª tentativa até 1 h depois de
enfileirada, mais 2 h). Uma mensagem que derruba a tarefa três vezes (XN28)
vira `INTERROMPIDO` em até ~2 h 30 min depois da 1ª reivindicação (66 + 66
min, mais os 10 da reserva e a rodada seguinte). Com mais de 300 pendentes
prontas, as que não couberem no lote esperam as rodadas seguintes (as
retentativas têm id menor e vêm antes das novas), como antes.

**Servidor calado** (achado ver2-carga-01): o servidor aceita a conexão e
não manda a saudação, ou responde devagar a cada comando. Cada mensagem gasta
o `mail.timeout` inteiro (até 3 × `mail.timeout`) e a rodada leva até N ×
esse tempo: com 300 pendentes e o padrão de 15 s, 75 min, mais que o
`TimeoutStartSec=55min` da unit (`deploy/vps/systemd/unificar-tarefa@.service`).
O SIGTERM do fim do prazo solta o resto do lote para a rodada seguinte
(carga2-05), e a unit é `oneshot`: o timer não começa outra rodada enquanto
essa dura. Então a k-ésima mensagem do lote só é tentada cerca de 15·k s
depois de a rodada começar (a partir da 25ª, a 1ª tentativa passa dos 6 min);
a 1ª tentativa das últimas pode passar de 1 h; e uma marca que vence durante
uma rodada longa espera ela acabar, de modo que a 2ª e a 3ª tentativas
também atrasam. Medido com a tarefa de verdade e o SMTP de teste calado na
saudação: `mail.timeout` = 3 e 8 mensagens → rodada de 24 s, uma falha
(`TEMPO_ESGOTADO`) a cada 3 s (a sonda da verificação 2 deu 121 s para 40
mensagens e 60 s para 4 mensagens com 15 s). Não é regressão: sem a espera,
toda rodada repetia as 300 e durava os 55 min; com ela, só voltam as que já
esperaram. O que o operador vê: a duração na linha do journal
(`duracao_ms`) e as que esperam (`esperando=N`).

### 21.5 O encaixe do "Processar agora" (etapa 3)

`processarFila(db, config, limite, { ignorarEspera: true })` pega também as
pendentes que esperam a próxima tentativa (o comportamento do PHP no botão);
a tarefa nunca passa a opção. O padrão é **respeitar a espera**: um
administrador que clica três vezes durante uma queda gastaria as 3
tentativas em um minuto — o problema que a decisão resolve. No merge do
branch `migracao/etapa3-conta-admin`:

1. Em `apps/api/src/nucleo/email/fila.ts`, juntar as opções dos dois lados
   (`conferirDestino`, `tetoMs` e `tetoBytes` da etapa 3 — os dois tetos só
   o botão passa; a tarefa não tem nenhum —; `ignorarEspera` daqui), a
   `condicaoDoLote` no `UPDATE` do lote e a marca na falha. **A soltura do
   lote quando o teto da rodada passa chama o `soltarORestoDoLote()` daqui**,
   no lugar do `UPDATE ... SET reserved_by = NULL, reserved_at = NULL` da
   etapa 3 (achado V2-R1). Sem `ignorarEspera`, os dois dão no mesmo: o lote
   da tarefa e o do botão que respeita a espera só têm linhas que já
   passaram dela, e soltas voltam livres. Com `ignorarEspera`, o lote traz
   também as que esperavam, e a reserva do lote apagou a marca delas: o
   `UPDATE` da etapa 3 as deixaria livres, e a tarefa as tentaria na rodada
   seguinte (uns 2 min depois da falha) sem que o botão as tivesse tentado.
   O `soltarORestoDoLote()` grava `reserved_at = IF(attempts > 0, NOW(),
NULL)` quando a rodada é do botão com `ignorarEspera`: a linha com
   tentativa gasta volta com a marca (a espera recomeça na soltura, só fica
   maior) e a nova volta livre. A retida do resto do lote (XN27) faz o mesmo.
2. Em `apps/api/src/rotas/admin/email.ts` (`POST /fila/processar`), o dono
   decide: manter a espera (nada a mudar) ou passar `ignorarEspera: true`. O
   que a opção implica: o botão tenta as que esperam até o teto da rodada
   (60 s; numa queda, cada conversa leva até 3 × `mail.timeout`, então uma
   ou duas por clique); a que ele tentou e falhou ganha marca nova e gasta a
   tentativa; a que ele tentou e ficou retida segue a regra da retida (sem
   espera, sai depois do conserto); as que ele não alcançou continuam
   esperando (com a espera recomeçada) e continuam contadas em
   `esperando`. Um clique nunca adianta a tarefa para as linhas que o botão
   não tentou.
3. Um teste da rota com uma linha marcada: sem a opção, nada sai; com ela,
   sai. Com a opção, várias marcadas e o teto vencido depois da primeira
   (`tetoMs` pequeno ou um servidor que demora): a primeira ganha marca nova,
   as outras continuam com a marca e `estatistica.esperando` não cai; a
   tarefa logo depois não conversa com nenhuma delas (o mesmo que
   `test/integracao/nucleo-fila-espera.test.ts` prova aqui com o `parar`).
   E `porte-administracao.md` (AD75–AD78) dizendo o que o botão faz.
4. **Obrigatório** (achado ver1-carga-02; antes era "opcional"): a aba
   Fila (`FilaDiagnostico.tsx`) mostra `estatistica.esperando` ao lado de
   "Pendentes" e, com alguma esperando, quando a primeira volta
   (`estatistica.proximaTentativa`, no horário do banco); e o resultado do
   "Processar agora" explica os zeros: com `esperando > 0` depois do
   processamento (a tela relê a `TelaFila`), em vez de só "Processado: 0
   enviado(s)…", diz quantas esperam a próxima tentativa e a partir de
   quando — ou que o botão as tenta até o teto, se o dono escolher
   `ignorarEspera`. O
   item "Fila" do diagnóstico (`itensDaFila`) também conta as que esperam.
   Com tudo esperando, a tela mostrava N pendentes por até ~66 min e o botão
   não fazia nada, sem explicação.
5. No merge: `EstatisticaFila` ganhou dois campos obrigatórios; um teste ou
   tela da etapa 3 que monte esse objeto à mão precisa deles (o
   `estatisticaDaFila` real já os devolve); o registro da tarefa ganhou a
   contagem `esperando` (o `RegistroExecucao` aceita qualquer contagem
   numérica, nada a mudar no diagnóstico que o lê).

### 21.6 Testes

- `test/unidade/fila-espera.test.ts` (novo): o valor num lugar só (60, nunca
  menos que a reserva), as 3 tentativas a 2 h e o SQL da condição com os
  parâmetros (só números e o `NOW()` do banco), nos dois modos.
- `test/integracao/nucleo-fila-espera.test.ts` (novo, SMTP de teste):
  falha na 1ª → nenhuma rodada em 0, 5, 30 e 58 min tenta → aos 61 tenta;
  3 falhas espaçadas → `failed` com 1, 2 e 3 e sem marca; a nova sai na
  primeira rodada e a que espera não ocupa vaga do lote; retida sem espera,
  a nova e a que já tinha falhado; a queda (XN28) espera, a 3ª queda vira
  `INTERROMPIDO` aos 10 min; `ignorarEspera` pega a marca e a reserva
  vencida, nunca a linha em envio; a tarefa e o botão juntos, cada mensagem
  uma vez.
- `test/integracao/nucleo-fila-smtp.test.ts`: a temporária até a 3ª, com a
  rodada logo depois sem conversa e a espera passada entre as tentativas.
- `test/integracao/nucleo-fila-memoria.test.ts`: a queda de verdade
  (SIGKILL do comando com a mensagem em voo) — aos 11 min a outra sai e a
  que caiu continua como estava; com a espera passada, a 2ª e a 3ª quedas;
  a 3ª vira `INTERROMPIDO` sem esperar os 60.
- `test/integracao/executor-unico.test.ts`: o `unificar-executor php` não
  toca a marca.
- `test/diferencial/nucleo-fila.test.ts` (PHP de verdade): **a prova da
  XN31** — com marcas de 5, 30 e 61 min e a reserva de uma queda de 11 min,
  o PHP manda as de 30 e 61 e a da queda; o Node, só a de 61; as que os dois
  mandam ficam iguais, com os mesmos `attempts`.
- `test/diferencial/nucleo-fila-ponta-a-ponta.test.ts` (PHP e comando de
  verdade): PHP → Node com a rodada logo depois sem tentar e a espera
  passada nas duas cópias entre as rodadas (as mesmas linhas, mensagens e
  conversas em cada rodada); e **o retorno ao PHP no meio da espera** (o
  antigo R1, que saiu em 23/12/2026; fica como registro) — o
  PHP não pega a marca antes de 10 min, pega depois, e PHP e Node terminam
  com as mesmas linhas (`attempts` 3, 2 e 3; nada preso, nada perdido).
- `packages/shared/test/nucleo.test.ts`: o valor no contrato; os campos
  `esperando` e `proximaTentativa` da `EstatisticaFila` e o texto de
  `filaEsperando` (ver1-carga-02).
- Verificação 1 (ajustes): `test/integracao/nucleo-fila-espera.test.ts`
  conta as que esperam com as oito situações da tabela de §21.1 (3
  esperam; a hora é a da marca de 30 min + 60) e prova que é a regra do
  lote — a tarefa leva as prontas e deixa as 3; o botão com
  `ignorarEspera` leva exatamente essas 3 —, e a tarefa de verdade
  (`executarTarefa`) com o SMTP recusando: a 1ª rodada, a seguinte (zeros
  e a linha da espera), o `--simular` e a rodada depois da espera, no
  registro e na saída, sem endereço nem assunto;
  `test/integracao/usuario-do-banco.test.ts` roda a contagem com o usuário
  do banco de produção (só colunas com `SELECT`), na rodada e no
  `--simular`; `test/unidade/fila-espera.test.ts` amarra o SQL de
  `condicaoEsperando` às duas condições do lote e confere os números da
  documentação (o "até 6 min" da XN31 e de §21.4, o §15.2 e o "antes" do
  plano) contra o timer; `test/unidade/implantacao.test.ts` confere o
  prazo do `smtp.conf` (ver1-carga-01) contra a constante; o diferencial
  de ponta a ponta confere o `esperando` do registro contra as marcas da
  cópia do Node e a linha da espera na rodada logo depois da falha.
- Verificação 2 (ajustes, §21.9): `test/integracao/nucleo-fila-espera.test.ts`
  ganha o lote do botão com `ignorarEspera` solto sem tentar — parado no meio
  (a mesma soltura do teto da etapa 3) e retido pela regra do lote (XN27) —,
  com as que esperavam ainda esperando e a tarefa sem conversar com elas, e
  o controle da tarefa parada no meio (o resto do lote volta livre); o
  `--simular` lido na saída (`contagensDoJournal`), com o registro
  intocado. `test/integracao/nucleo-tarefas.test.ts` prova que o
  `--simular` não troca o registro "retida" da fila nem o "recusada" da
  limpeza por um "ok"; `test/diferencial/nucleo-limpeza-semeado.test.ts` lê
  as contagens da simulação na saída. `test/unidade/fila-espera.test.ts`
  confere a condição do pior caso em §21.4, no plano e no README do VPS (e
  a conta do servidor calado contra a unit, o limite da rodada e o
  `mail.timeout`), e que o §4.2 do plano diz a decisão.

### 21.7 Medição

A reserva do lote (`UPDATE ... ORDER BY id LIMIT 300`, 300 novas e N
pendentes esperando à frente, mediana de 7 execuções, MariaDB 10.11 local):
N = 0, 2 000 e 20 000 → 5,6, 6,3 e 62 ms (a condição antiga: 5,2, 4,8 e
6,9 ms — mas ela pegaria as que esperam). O índice `idx_mq_status (status,
id)` percorre as que esperam e as pula; nada que pese numa rodada de 5 min.
As medições da fila em §15.5 (300 mensagens novas, todas na 1ª tentativa)
não mudam.

A contagem das que esperam (`esperaDaFila`, uma consulta a mais no fim de
cada rodada e na estatística; ver1-carga-02), nas mesmas condições: N = 0,
2 000 e 20 000 → cerca de 2, 3 e 12 ms (13,6, 14,8 e 23,8 ms medidos pelo
cliente `mysql`, menos os 12 ms do próprio cliente).

### 21.8 Verificação 1: ajustes

| Achado                | O que mudou                                                                                                                                                                                                                                                                                                                   | Teste (falha sem o ajuste)                                                                                                                                                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1-R1 (baixa, docs)   | §15.2 diz que entre as rodadas passa a espera e que a rodada logo depois da falha não conversa; a XN31 diz "em até 6 min", como §21.4 e o timer (`OnCalendar=*:0/5`, `RandomizedDelaySec=30`, `AccuracySec=30s`); o plano (§10, item 11) dá o "antes" pelo mesmo critério: até cerca de 18 min, com ~10 min entre a 1ª e a 3ª | `unidade/fila-espera.test.ts` ("os números da documentação batem com o timer e a constante"), que lê o timer e os dois documentos                                                                                                       |
| ver1-carga-01 (baixa) | O comentário do `smtp.conf` instalado no servidor dá o prazo com a espera: a 3ª tentativa, e o `failed`, cerca de 2 h depois da 1ª (antes: "na 3ª rodada, uns 10 minutos depois da troca", o texto do carga2-04, de antes da XN31); a ordem segura de troca e o reenvio depois de provisionar continuam                       | `unidade/implantacao.test.ts` ("ver1-carga-01: o smtp.conf instalado dá o prazo…"), amarrado a `esperaEntreTentativasMinutos` e `maxTentativas`; a regex antiga do texto de 10 min saiu do teste do carga2-04                           |
| ver1-carga-02 (média) | `esperando` e `proximaTentativa` na estatística, no contrato, na saída e no registro da tarefa e no `--simular` (§21.1, "Quem vê a espera"); a consulta pronta no `deploy/vps/README.md`; o item 4 de §21.5 passou a obrigatório para o merge da etapa 3                                                                      | `integracao/nucleo-fila-espera.test.ts` (os dois testes de "quantas esperam a próxima tentativa…"), `integracao/usuario-do-banco.test.ts`, `unidade/fila-espera.test.ts`, `shared/test/nucleo.test.ts` e o diferencial de ponta a ponta |

### 21.9 Verificação 2: ajustes

| Achado                          | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Teste (falha sem o ajuste)                                                                                                                                                                                                                                                                          |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V2-R1 (baixa, encaixe)          | `processarFila` com `ignorarEspera`: a soltura do resto do lote (`soltarORestoDoLote`, a do SIGTERM e a que o teto da etapa 3 passa a usar) e a retida do resto do lote (XN27) gravam `reserved_at = IF(attempts > 0, NOW(), NULL)` — a linha que esperava e não foi tentada volta com a marca. Sem a opção, nada muda (o resto do lote volta livre). §21.5 itens 1 a 3 corrigidos: a frase "as linhas do lote já tinham passado da espera" só vale sem a opção; o que a opção implica | `integracao/nucleo-fila-espera.test.ts` ("V2-R1: o lote do botão com ignorarEspera…"): parado no meio, as não tentadas continuam com a marca e a tarefa não conversa com elas; retida, a tentada fica livre e as outras retidas com a marca; controle sem a opção. Sem o ajuste: `marca` 0 nas duas |
| V2-R2 (baixa, docs)             | `migracao-total.md` §4.2: a fila a cada 5 min está decidida (23/12/2026, §10 item 11), com os 60 min entre as tentativas (XN31), no texto e na tabela das rotinas                                                                                                                                                                                                                                                                                                                      | `unidade/fila-espera.test.ts` ("o plano (§4.2) diz a decisão…"): recusa "se o dono aprovar" e "proposta a cada 5 min" e exige a decisão e a XN31 na linha da fila                                                                                                                                   |
| ver2-carga-01 (baixa, docs)     | §21.4, a XN31, o README do VPS (rede; consulta das que esperam; parágrafo novo "Servidor calado") e o plano (§10 item 11) dizem que o pior caso vale com o servidor recusando ou respondendo logo; com o servidor calado, a rodada leva até N × `mail.timeout`, passa dos 55 min do `TimeoutStartSec` com 300 pendentes e atrasa as tentativas                                                                                                                                         | `unidade/fila-espera.test.ts` ("ver2-carga-01: o pior caso…"): a condição nos quatro textos e a conta (limite 300 × 15 s = 75 min > `TimeoutStartSec`) lida da unit e das constantes                                                                                                                |
| ver2-carga-02 (baixa, operação) | O executor não grava `tarefas.<nome>.ultima_execucao` no `--simular`: só imprime a linha com as contagens (vale para todas as tarefas; a limpeza simulada também escondia um "recusada"). README do VPS: o `--simular` não mexe no que o `smoke-test --tarefas` lê; §3.5 e §21.1 dizem isso                                                                                                                                                                                            | `integracao/nucleo-tarefas.test.ts` ("ver2-carga-02: o --simular não grava o registro…"): fila retida e limpeza recusada, o registro igual depois do `--simular`. Sem o ajuste: `situacao` "ok" nos dois                                                                                            |

### 21.10 Conferência final

Conferido contra a decisão do dono ("Espaçar as tentativas") e o desenho
pedido, item a item, no código, nos testes e nos documentos:

| Pedido                                                                      | Onde está                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Timer de 5 min e a 1ª tentativa logo                                        | `unificar-tarefa@fila-email.timer` igual (`*:0/5`); a nova entra no lote da primeira rodada (§21.1; `nucleo-fila-espera`)                                                                                                                                                                         |
| Espera mínima entre uma falha e a próxima, 60 min, num ponto só, com o nome | `Nucleo.FILA_EMAIL.esperaEntreTentativasMinutos` (`packages/shared/src/nucleo/email.ts`), citado em §21.1, na XN31 e no plano (§10, item 11)                                                                                                                                                      |
| A retida (XN7, XN27): a espera vale? por quê?                               | Não vale: não gastou tentativa e precisa sair logo depois do conserto (§21.1)                                                                                                                                                                                                                     |
| A linha que derruba a tarefa (XN28) respeita a espera                       | Espera a partir da reivindicação; a 3ª queda vira `INTERROMPIDO` com a reserva vencida (§21.1; `nucleo-fila-memoria`, com SIGKILL de verdade)                                                                                                                                                     |
| Sem mudar o esquema; o PHP de retorno processa a mesma fila                 | A marca é o `reserved_at` com `reserved_by` nulo; `sql/` e `packages/db` sem mudança; diferenciais com o PHP de verdade (§21.2, §21.6). Desde 23/12/2026 o PHP de retorno deixou de ser requisito: o R1 não existe, e no R2 (até a manhã de D+1) o PHP volta sobre o retrato da virada, sem marca |
| O encaixe do "Processar agora" e o que a etapa 3 faz no merge               | `ignorarEspera` (a tarefa nunca passa); §21.5, itens 1 a 5                                                                                                                                                                                                                                        |

**O que faltava e o que mudou nesta conferência:**

- **A consulta do operador sem prova.** O `deploy/vps/README.md` ("Mensagens
  esperando a próxima tentativa") traz uma cópia dos números da fila (60, 10
  e as tentativas 1 e 2), porque o operador a roda direto no banco, sem o
  código. Nenhum teste a ligava à constante nem à regra do lote: trocar a
  constante deixaria a consulta contando errado sem nada falhar. Agora:
  `test/unidade/fila-espera.test.ts` confere os números da consulta contra
  `ESPERA_ENTRE_TENTATIVAS_MIN`, `reservaMinutos` e `maxTentativas` (e que
  ela não lê nenhuma coluna da mensagem), e
  `test/integracao/nucleo-fila-espera.test.ts` roda a consulta, como o
  README a publica (`consultaDasQueEsperam`, em `test/apoio/nucleo.ts`), nas
  oito situações de §21.1 e exige o mesmo `esperando` e a mesma hora que o
  `esperaDaFila`. Provado contra mutações do README: a espera trocada de 60
  para 30 derruba os dois testes (`[30, 60, 10]` contra `[60, 60, 10]`; a
  hora diverge), e `attempts BETWEEN 0 AND 2` derruba os dois (4 esperando
  contra 3: entraria o lote morto sem tentativa).
- **`arquitetura.md`** dizia que a fila tem "as mesmas reservas e
  tentativas" do PHP, sem a espera; agora cita a espera e a XN31.
- **O estado final dos NC afetados**, que as rodadas anteriores registravam
  (§16.2, §17.2, §18.2), faltava em §21; está abaixo.

**Estado final dos NC afetados:**

| NC   | Estado final                                                                                                                                                                          | Testes                                                                                         |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| NC31 | feito com XN27, XN28 e XN31 (a espera de 60 min entre as tentativas; a marca no `reserved_at`; `ignorarEspera` para o botão; a soltura do lote do botão devolve a marca: V2-R1)       | `nucleo-fila-espera`, `nucleo-fila-memoria`, `nucleo-fila-smtp`, `nucleo-fila` e ponta a ponta |
| NC32 | feito (PDN4 corrigido); a estatística conta também as que esperam (`esperando`) e quando a primeira volta (`proximaTentativa`): ver1-carga-02                                         | `nucleo-fila-espera`, `nucleo` (shared), `usuario-do-banco`                                    |
| NC33 | feito como a tarefa `fila-email` (a linha e a contagem `esperando` na rodada e no `--simular`; o `--simular` não grava o registro, §3.5: ver2-carga-02); "Processar agora" na etapa 3 | `nucleo-fila-espera`, `nucleo-tarefas`, ponta a ponta, `executor-unico`                        |

O resumo de §15.6 não muda: 56 feitos, 4 com o encaixe pronto, 1 preparado,
2 da etapa 3 e 1 que sai.

**Rodada final, numa cópia limpa (saída real):** `git worktree add --detach`
do HEAD desta conferência, `config/config.php` copiado, `node_modules` e
`dist` novos (`pnpm install --offline`), banco novo. Na cópia, só o prefixo
das chaves do Redis dos testes e do e2e trocado pelo da frente (o resto é o
HEAD).

- `pnpm typecheck`: todos os pacotes "Done", código 0.
- `pnpm lint`: eslint limpo e "All matched files use Prettier code style!",
  código 0.
- `pnpm verificar:permkeys`: "catalogo.gerado.ts em dia (8 módulos, 248
  permissões)".
- `pnpm test` (pela trava de comandos pesados): shared 80 de 80, db 74 de
  74, documentos 82 de 82, api "Test Files 98 passed | 1 skipped (99) /
  Tests 1197 passed | 7 skipped (1204)"; código 0. O arquivo pulado é o
  `nucleo-medicoes` (só com `MEDIR_NUCLEO`).
- `pnpm e2e` (pela mesma trava): "160 passed (11.2m)", código 0.
- Diferenciais do núcleo com `PHP_BIN=/opt/php84/bin/php` (PHP 8.4.28): os
  nove `diferencial/nucleo-*`, mais `integracao/nucleo-fila-espera` e
  `integracao/executor-unico`: "Test Files 11 passed (11) / Tests 190
  passed (190)".
- `php tests/caracterizacao/verificar.php` com o PHP 8.3.6: "OK: 7 alvo(s)
  idênticos ao golden (346 divergência(s) aprovada(s) em excecoes.json)",
  código 0 — o PHP não mudou (nenhum arquivo `.php`, `sql/` nem
  `packages/db` no diff desde `f3e5b65`).
- `shellcheck -x deploy/vps/*.sh` (9 scripts): nada a apontar. Os scripts
  não mudaram nesta decisão; só comentários do timer, da unit e do
  `smtp.conf`, conferidos pelo `implantacao.test.ts`.
