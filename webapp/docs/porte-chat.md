# Porte da Comunicação (chat) — etapa 10 da migração total

Este documento especifica o porte do módulo **Comunicação** (`modules/chat`)
para o app novo: canais públicos, privados e diretos, mensagens, threads,
menções, reações, fixados, favoritos, presença, "digitando", busca, anexos e
a configuração na Administração central (CHAT1 e CHAT2 de
[`migracao-total.md`](migracao-total.md), §3.8). Segue os princípios da §2
do plano: mesmo banco, mesmo esquema e mesmos formatos até o fim do prazo de
retorno; o PHP é a especificação nos testes diferenciais; os defeitos do PHP
são corrigidos só no app novo, com teste e registro de divergência, exceto os
que mudam regra de negócio.

> **Sem prazo de retorno (decisão do dono de 23/12/2026; junção, 24/12/2026).**
> Este documento foi escrito com o princípio antigo da §2 do plano. Pela
> decisão, não há prazo para voltar ao PHP: fica só a contingência R2, sobre
> o retrato da virada, até a manhã de D+1 (`migracao-total.md`, §2, item 1, e
> §8.12). O esquema e os formatos do chat só precisam valer para o PHP até a
> virada; depois dela mudam por migração versionada (executor do Node,
> conferida pelo `schema-confere`) quando isso simplificar o porte ou corrigir
> defeito. As menções a "PHP de retorno" e "prazo de retorno" mais abaixo
> ficam com nota datada (§19.9).

Os serviços do núcleo usados aqui são os da etapa 1
([`porte-nucleo.md`](porte-nucleo.md)): `notificar()` para toda
notificação, o serviço de arquivos (perfil `chat`, NC56) para o envio e o
download, as tarefas agendadas (`dist/tarefas.js`, `GET_LOCK`,
`cron.executor`) para a rotina de retenção, a auditoria do contexto
autenticado e o tradutor de endereços antigos. O chat não envia e-mail.

## Sumário

- [1. Escopo e fontes lidas](#1-escopo-e-fontes-lidas)
- [2. Requisitos](#2-requisitos)
- [3. Superfície nova](#3-superfície-nova)
- [4. Decisões do dono que tocam esta etapa](#4-decisões-do-dono-que-tocam-esta-etapa)
- [5. Divergências deliberadas](#5-divergências-deliberadas)
- [6. Defeitos do PHP achados](#6-defeitos-do-php-achados)
- [7. Testes](#7-testes)
- [8. Contratos Zod](#8-contratos-zod)
- [9. Schema Drizzle](#9-schema-drizzle)
- [10. Colunas lidas e gravadas](#10-colunas-lidas-e-gravadas)
- [11. Pendências e encaixes](#11-pendências-e-encaixes)
- [12. Estado no servidor (etapa API)](#12-estado-no-servidor-etapa-api)
- [13. Estado nas telas (etapa web)](#13-estado-nas-telas-etapa-web)
- [14. Estado no deploy (etapa deploy)](#14-estado-no-deploy-etapa-deploy)
- [15. Integração e estado final](#15-integração-e-estado-final)
- [16. Revisão, rodada 1](#16-revisão-rodada-1)
- [17. Revisão, rodada 2](#17-revisão-rodada-2)
- [18. Revisão: correção das correções](#18-revisão-correção-das-correções)
- [19. Fechamento: conferência final](#19-fechamento-conferência-final)

---

## 1. Escopo e fontes lidas

Lido linha a linha:

| Arquivo                                                       | Linhas | O que tem                                                                   |
| ------------------------------------------------------------- | -----: | --------------------------------------------------------------------------- |
| `modules/chat/module.php`                                     |    146 | catálogo de permissões, presets, menu, abas da Administração                |
| `modules/chat/index.php` e `admin_panel.php`                  |    136 | roteador, páginas descontinuadas, painel central                            |
| `modules/chat/config/app.php`                                 |     48 | tetos do envio, intervalos do polling, paginação                            |
| `modules/chat/app/controllers/ApiController.php`              |    838 | envio, polling, edição, exclusão, reações, fixados, thread, pulso, anexos   |
| `modules/chat/app/controllers/ChannelController.php`          |    518 | criar, editar, configurar, arquivar, membros, entrar, sair, conversa direta |
| `modules/chat/app/controllers/ChatController.php`             |    208 | tela principal, abrir canal, entrada automática nos gerais                  |
| `modules/chat/app/controllers/SearchController.php`           |    102 | busca de mensagens, pessoas e canais                                        |
| `modules/chat/app/controllers/AdminController.php`            |    226 | categorias, emojis, janela de exclusão                                      |
| `modules/chat/app/models/{Channel,Message,User,Model}.php`    |    936 | consultas                                                                   |
| `modules/chat/app/helpers/*.php`                              |    691 | saneamento, envio, auditoria, notificação, sessão, CSRF                     |
| `assets/chat/chat.js`                                         |  1 276 | polling, pulso, presença, digitando, desenho do conteúdo                    |
| `sql/modules/chat.sql` e `sql/migrations/005_chat.sql`        |    470 | esquema                                                                     |
| `docs/roteiro-de-testes/chat.md`                              |      — | casos CHAT-01 a CHAT-20 dos testadores                                      |
| `core/src/{Audit,Notifications,Settings}.php` (partes usadas) |      — | o que o módulo chama do núcleo                                              |

Fora do escopo: as tabelas e telas descontinuadas (equipes, tarefas,
reuniões, calendário, processos, enquetes, exportações, painel), que o PHP já
não usa; `chat_bookmarks` e `chat_settings`, que nenhuma tela lê; as telas do
app (etapa seguinte).

---

## 2. Requisitos

Cada requisito tem a origem no PHP. "Gestão do canal" (G) é: ter a
permissão indicada **ou** ser o criador do canal **ou** ter o papel `owner`
ou `admin` no próprio canal (`ChannelController::canManageChannel`). "Gestão
de membros" é a gestão com `channels.edit` mais, em canal que não é público,
ser membro (`canManageMembers`). "Qualquer chave" é qualquer permissão do
módulo (o acesso ao módulo que o `index.php` do portal exige).

### A. Acesso, menu e regra geral

- **CH1** Catálogo de permissões do `module.php` (gerado em
  `@unificar/shared`): `chat.view|create|edit|delete|moderate`,
  `settings.view|edit`, `channels.view|create|edit|delete`, `search.view`,
  `categories.view|create|edit|delete`, `emojis.view|create|delete`; presets
  `admin`, `manager`, `member`. Toda rota declara `perm` (nega por padrão).
- **CH2** Menu (`module.php:96-118`): seção "Comunicação" com "Chat"
  (`chat.view`, `bi-chat-dots`), "Canais" (`channels.view`, `bi-hash`) e
  "Buscar mensagens" (`search.view`, `bi-search`); o núcleo acrescenta
  "Configurações do módulo" a quem alcança alguma aba do painel
  (`categories.view`, `emojis.view` ou `settings.view`).
- **CH3** Regra geral (`ApiController:14-16`): nenhuma ação (ler, enviar,
  editar, excluir, reagir, fixar, baixar anexo) em canal de que a pessoa não
  participa, nem para quem tem `chat.moderate` — com três exceções: excluir
  como moderador em canal **público**, ver os membros de canal público e
  entrar em canal público.
- **CH4** Rotas descontinuadas (`index.php:43-49`): `tasks`, `teams`,
  `meetings`, `calendar`, `processes`, `polls`, `export` voltam ao chat com o
  aviso "Função descontinuada: o módulo Comunicação agora é somente chat.";
  `profile` vai ao perfil do núcleo; `login`/`auth` vão ao chat.

### B. Canais

- **CH5** Lista dos canais da pessoa (`Channel::userChannels`), uma
  consulta: canais não arquivados de que participa, com papel, não lidas
  (raízes não excluídas com id acima de `last_read_message_id`, de outra
  pessoa ou de sistema), data da última mensagem, categoria, favorito e, nas
  conversas diretas, o interlocutor (o menor id entre os outros membros) com
  cargo e presença. Ordem: gerais primeiro, depois categorias com ordem (sem
  categoria no fim), depois a última mensagem mais recente (sem mensagem no
  fim), depois o nome. Antes, a pessoa entra em todo canal geral não
  arquivado (`ensureGeneralMembership`, `INSERT IGNORE`).
- **CH6** Explorar (`channels.view`, `publicChannelsFor`): canais públicos
  não arquivados com categoria, contagem de membros e se a pessoa participa;
  gerais primeiro, depois o nome.
- **CH7** Criar canal (`channels.create`, `store`): nome obrigatório
  ("O nome do canal é obrigatório."), cortado em 200 caracteres; descrição;
  tipo `public` ou `private` (outro valor vira `public`); categoria; slug do
  nome (`Sanitize::slug`, ou `canal`), com `-<time()>` se já existe; o
  criador entra como `owner`; os membros escolhidos entram como `member`
  (sem repetir, sem o criador); auditoria `create`/`channel` com
  `{"old":null,"new":{"name","type"}}`.
- **CH8** Editar (`channels.view` + G com `channels.edit`; nunca conversa
  direta, "Canal não encontrado."): nome (vazio mantém o atual), descrição,
  tópico (500) e categoria; auditoria `update`/`channel` com os valores
  antigos e novos de nome, descrição, tópico e categoria.
- **CH9** Configurações do canal (`channels.view` + G com `channels.edit`;
  nunca conversa direta, "Sem permissão."): somente leitura, retenção em dias
  (vazio ou 0 → nulo), modo lento de 0 a 3 600 s, máximo de fixadas de 1 a
  200, threads ligadas; auditoria `update_channel_settings`; a tela mostra
  "Arquivar" a quem tem G com `channels.delete` e o canal não é geral.
- **CH10** Arquivar (qualquer chave + G com `channels.delete`): o canal geral
  não ("O canal geral não pode ser arquivado."); `is_archived = 1`, mensagem
  de sistema "Este canal foi arquivado por <nome>." e auditoria
  `archive`/`channel`.
- **CH11** Membros. Listar (`chat.view`; canal público ou membro): ativos,
  por nome, com cargo, setor, papel no canal, presença e se a pessoa pode
  gerir. Adicionar (qualquer chave + gestão de membros; nunca em conversa
  direta, "Dados inválidos."): pessoa ativa ("Usuário não encontrado."), que
  ainda não é membro (409 "Usuário já é membro deste canal."); mensagem de
  sistema "<nome> entrou no canal.", notificação `channel` "<quem> adicionou
  você ao canal #<canal>" e auditoria `add_member` com `{"user_id"}`.
  Remover: membro (404 "Usuário não é membro deste canal."), mensagem de
  sistema "<nome> saiu do canal." e auditoria `remove_member`.
- **CH12** Entrar (`channels.view`): só canal público não arquivado ("Canal
  não encontrado ou não é público."); se ainda não é membro, entra com a
  mensagem de sistema "<nome> entrou no canal.". Abrir um canal público pelo
  endereço (`action=channel&id=N`) faz entrar (`ChatController:79-88`).
- **CH13** Sair (`chat.view`): nunca do canal geral ("Não é possível sair do
  canal geral."); sendo membro, sai com a mensagem de sistema "<nome> saiu
  do canal.".
- **CH14** Conversa direta (`chat.view`, `direct`): com outra pessoa ativa
  ("Usuário inválido.", "Usuário não encontrado."); acha a conversa direta
  em que os dois são os únicos membros; senão cria (nome e slug
  `dm-<menor>-<maior>`, com `-<time()>` se o slug existe) com os dois como
  `member`.
- **CH15** Favorito do canal (`chat.view`, membro): alterna e devolve o novo
  estado.
- **CH16** Marcar como lido (`chat.view`, membro): `last_read_message_id`
  passa ao maior id não excluído do canal, sem nunca voltar (`GREATEST`).

### C. Mensagens

- **CH17** Enviar (`chat.create`, `sendMessage`), na ordem do PHP: canal
  existe e não está arquivado (400 "Canal inválido."); membro (403 "Você não
  é membro deste canal."); somente leitura, exceto para quem tem
  `chat.moderate` (403 "Este canal está em modo somente leitura."); modo
  lento, exceto moderador (429 "Modo lento: aguarde Ns para enviar outra
  mensagem.", contado pelo relógio do banco); conteúdo saneado (aparado,
  `\r\n` e `\r` viram `\n`) e cortado em 10 000 caracteres; sem texto e sem
  anexo → 422 "Mensagem vazia."; resposta: pai do mesmo canal e não excluído
  (422 "Mensagem pai inválida."), resposta a uma resposta vai para a raiz,
  threads desligadas → 403 "Threads desativadas neste canal."; o anexo é
  validado antes de gravar; tipo `file` quando só há anexo; `reply_count` do
  pai + 1; o remetente já leu a própria mensagem; menções (CH25);
  notificações (CH26); auditoria `send_message`/`message`.
- **CH18** Polling (`chat.view`, membro, `getMessages`): as raízes novas
  depois de `after_id` (até 200, por id) com autor, presença, anexos e
  reações; a última vira lida; as alterações (edição, exclusão, fixação,
  respostas, reações) das raízes já exibidas, com as reações delas; quem
  está digitando no canal.
- **CH19** Anteriores (`chat.view`, membro, `getOlderMessages`): as 50 raízes
  antes de `before_id`, mais recentes primeiro na consulta e devolvidas em
  ordem; `has_more` quando vieram 50.
- **CH20** Editar (`chat.edit`): só o autor, mensagem não excluída e não de
  sistema (403 "Sem permissão para editar."), ainda membro do canal (403);
  conteúdo não vazio (422 "Dados inválidos."); `is_edited = 1`,
  `edited_at = NOW()`; auditoria `edit_message`.
- **CH21** Excluir (`deleteMessage`): moderador (`chat.moderate`) num canal
  de que participa ou público, ou o autor membro com `chat.delete` (403 "Sem
  permissão para excluir."); janela de exclusão de `settings`
  `chat.delete_window_seconds` (padrão 60; vazio ou não numérico → 60; de 0
  a 86 400; 0 = ninguém exclui), medida pelo relógio do banco
  (`TIMESTAMPDIFF(SECOND, created_at, NOW()) <= janela`); o moderador só
  passa da janela com `chat.moderator_bypass_delete_window = '1'`; fora da
  janela, 403 com `code` `DELETE_WINDOW` e o texto "Só é possível excluir
  mensagens até <1 minuto|5 minutos|2 horas|30 segundos> após o envio." ou
  "A exclusão de mensagens está desabilitada neste portal."; exclusão lógica
  (`deleted_at = NOW()`, `is_pinned = 0`) e `reply_count` do pai − 1, sem
  ficar negativo; auditoria `delete_message`.
- **CH22** Reações (`chat.view`): emoji de verdade (não vazio, até 12
  caracteres, sem `<`, `>`, aspas, espaço ou letra e dígito ASCII) ou
  personalizado `:nome:` (`[a-z0-9_]{1,48}`), senão 422 "Emoji inválido.";
  mensagem não excluída de canal de que participa (404); alterna;
  `reaction_count` recontado e `updated_at = NOW()`; devolve as reações
  agrupadas por emoji (contagem, nomes e ids de quem reagiu).
- **CH23** Fixar (`chat.moderate`, 403 "Sem permissão para fixar mensagens
  (requer moderação do chat)."; membro): alterna; ao fixar, o limite
  `max_pinned` do canal (0 = sem limite) → 422 "Limite de N mensagens
  fixadas atingido neste canal."; `pinned_by`, `pinned_at`; auditoria
  `pin_message`/`unpin_message`; devolve a contagem. A lista de fixadas
  (`chat.view`, membro) vem por `pinned_at` decrescente, com quem fixou.
- **CH24** Thread (`chat.view`, membro): a raiz não excluída (404) e as
  respostas não excluídas em ordem de criação.
- **CH25** Menções (`processMentions`): tokens `@` seguidos de letras,
  números, `_`, `.` e `-`, sem letra ASCII, dígito, `_` ou `@` antes;
  repetidos contam uma vez; ponto final do token ignorado. Coletivas:
  `@canal`, `@channel`, `@todos` → todos os membros ativos; `@here`, `@aqui`
  → os membros online; gravam `chat_mentions` com `user_id` nulo e tipo
  `channel` ou `here`. Individuais: o nome sem espaços ou o login, comparados
  pelo banco (sem diferença de maiúsculas e acentos); só membros do canal;
  gravam `chat_mentions` tipo `user`. Ninguém é avisado duas vezes nem o
  remetente; aviso `mention` com "<quem> mencionou você em #<canal>" (ou
  "mencionou @<grupo> em ..."; "mensagem direta" no lugar do canal), trecho
  de 120 caracteres e link `index.php?m=chat&page=chat&channel_id=N#msg-M`.
- **CH26** Notificações (`notificar()`, módulo `chat`): conversa direta →
  cada outro membro recebe `dm` "<quem> enviou uma mensagem" com o trecho de
  100 caracteres (ou "Enviou um arquivo") e link do canal; resposta em
  thread → o autor da raiz recebe `thread` "<quem> respondeu sua mensagem em #<canal>" com trecho de 100 e link `...#msg-<raiz>`; adicionado ao canal →
  CH11. Links no formato antigo, traduzidos na hora de mostrar.
- **CH27** Conteúdo desenhado pela tela (`chat.js:603-622`): texto puro com
  quebras de linha, citação por "> ", links `http(s)` como link,
  menções destacadas (a da própria pessoa à parte), `:nome:` como a imagem do
  emoji personalizado. O servidor devolve o texto como foi gravado; a tela
  nunca o injeta como HTML.

### D. Anexos

- **CH28** Envio (`Upload::handle`, perfil `chat` do núcleo, NC56): até
  10 MB; MIME real na lista branca (imagens, PDF, Office, zip, texto) com a
  extensão coerente; imagem decodificável; nome `bin2hex(random_bytes(16))`
  com a extensão; pasta `uploads/chat/attachments`, token
  `uploads/chat/attachments/<nome>`; nome original pelo `basename`, até 250
  caracteres. Envio maior que o teto do pedido → 413.
- **CH29** Download (`chat.view`, `downloadAttachment`): anexo de mensagem
  não excluída (404 "Anexo não encontrado."), de canal de que participa
  (403); token dentro de `uploads/chat/` (400 "Anexo inválido."); arquivo
  presente (404 "Arquivo indisponível."); tipo gravado se está na lista
  branca, senão `application/octet-stream`; imagem `inline`, o resto
  `attachment`; `nosniff` e CSP restritiva. A pasta
  `uploads/chat/attachments` continua negada no Nginx: o download só passa
  pela API.

### E. Presença, digitando e pulso

- **CH30** Status (`chat.view`, `userStatus`): `online`, `away`, `dnd` ou
  `offline` (422 "Status inválido."); gravado em `chat_presence` (`status`,
  `last_seen_at`).
- **CH31** "Visto por último" (`User::updateLastSeen`): `last_seen_at`
  gravado no máximo uma vez por minuto por pessoa, em todo pedido do chat.
- **CH32** Pulso (`chat.view`, `heartbeat`): não lidas por canal (as mesmas
  de CH5) e a presença dos interlocutores das conversas diretas.
- **CH33** Digitando (`chat.view`, `typing`): marca por canal e pessoa,
  válida por 5 s; membro (não membro recebe sucesso sem efeito); o polling
  devolve quem está digitando, sem a própria pessoa.
- **CH34** Intervalos (cliente): polling a cada 2 s com a aba visível e 8 s
  em segundo plano; pulso a cada 30 s; status `away` ao esconder a aba (salvo
  "Não perturbe") e `offline` ao sair da página.

### F. Busca

- **CH35** Busca (`search.view`): mensagens não excluídas e não de sistema
  dos canais de que a pessoa participa (inclusive respostas e canais
  arquivados), com `LIKE` escapado, mais recentes primeiro (50 na página, 10
  na busca rápida); pessoas ativas por nome ou e-mail (20, por nome; a busca
  rápida tira a própria pessoa); canais públicos não arquivados cujo nome ou
  descrição contém o texto. Termo cortado em 200 caracteres; a busca rápida
  exige 2.
- **CH36** Pessoas para menção, conversa direta e convite (`chat.view`,
  `searchUsers`): termo até 100 caracteres, até 20 pessoas ativas.
- **CH37** Emojis personalizados do seletor (`chat.view`): nome e endereço da
  imagem, por nome.

### G. Configuração na Administração central (CHAT2)

- **CH38** Categorias. Listar (`categories.view`): por ordem e nome, com os
  canais não diretos e não arquivados. Salvar (`categories.create` ou, com
  id, `categories.edit`): nome obrigatório ("O nome da categoria é
  obrigatório.", 200), ordem ≥ 0, id inexistente → "Categoria não
  encontrada."; os canais escolhidos substituem a seleção anterior (só os
  não diretos); auditoria `create_category`/`update_category` com nome,
  ordem e canais. Excluir (`categories.delete`): os canais ficam sem
  categoria, a categoria sai, auditoria `delete_category`.
- **CH39** Emojis. Listar (`emojis.view`) por nome, com quem criou.
  Adicionar (`emojis.create`): nome sem `:` nem espaço nas pontas, em
  minúsculas, o que não é `[a-z0-9_]` vira `_`, até 50, sem `_` nas pontas
  (vazio → "Informe o nome do emoji (letras minúsculas, números e "_")."),
  repetido → "Já existe um emoji com o nome :<nome>:."; imagem JPEG, PNG,
  GIF ou WebP decodificável em `uploads/chat/emojis`; auditoria
  `create_emoji`. Excluir (`emojis.delete`): apaga o arquivo e a linha,
  auditoria `delete_emoji` com o nome. Emojis migrados do sistema antigo
  moram em `uploads/chat/avatars`.
- **CH40** Mensagens (`settings.view`, `settings.edit`): janela de exclusão
  de 0 a 86 400 s (padrão 60) e a exceção do moderador, em `settings`;
  auditoria `chat_settings_saved` com os dois valores.

### H. Rotinas, LGPD, endereços antigos e virada

- **CH41** Retenção por canal (§10, item 20; decisão D1): o
  `retention_days` que a tela mostra passa a ser cumprido por uma rotina
  diária do agendador do núcleo.
- **CH42** Auditoria sem conteúdo de mensagem (§10, item 20): nem no envio,
  nem na edição, nem na exclusão.
- **CH43** Anexos das mensagens excluídas apagados (§10, item 20).
- **CH44** Imagens externas embutidas não carregam (decisão D3).
- **CH45** Endereços antigos do módulo no tradutor do núcleo, sempre para
  dentro do domínio (§4.7 do plano).
- **CH46** Abas abertas com o `chat.js` antigo no dia da virada são forçadas a
  recarregar.
- **CH47** Tempo real por polling HTTP com os mesmos intervalos, medido sob
  carga com o processo único do Node (decisão D2).
- **CH48** Módulo desativado em Administração > Módulos → 404 em todas as
  rotas (o núcleo, `exigirModuloAtivo`).

---

## 3. Superfície nova

### 3.1 API autenticada — `{BASE_PATH}/api/chat/...`

Todas no contexto autenticado (sessão, CSRF nos métodos que gravam, módulo
ativo), com `config.perm` declarado. "G" e "gestão de membros" como na §2;
"qualquer chave" é a lista de todas as chaves do módulo.

| Método e caminho                        | Permissão                        | Requisito                 |
| --------------------------------------- | -------------------------------- | ------------------------- |
| `GET /canais`                           | `chat.view`                      | CH5                       |
| `GET /canais/explorar`                  | `channels.view`                  | CH6                       |
| `POST /canais`                          | `channels.create`                | CH7                       |
| `GET /canais/formulario`                | `channels.create`                | CH7 (pessoas, categorias) |
| `GET /canais/:id`                       | `chat.view`                      | abrir o canal (CH5, CH18) |
| `GET /canais/:id/edicao`                | `channels.view` + G              | CH8 (dados do formulário) |
| `PUT /canais/:id`                       | `channels.view` + G              | CH8                       |
| `GET /canais/:id/configuracoes`         | `channels.view` + G              | CH9                       |
| `PUT /canais/:id/configuracoes`         | `channels.view` + G              | CH9                       |
| `POST /canais/:id/arquivar`             | qualquer chave + G               | CH10                      |
| `GET /canais/:id/membros`               | `chat.view`                      | CH11                      |
| `POST /canais/:id/membros`              | qualquer chave + gestão          | CH11                      |
| `DELETE /canais/:id/membros/:usuarioId` | qualquer chave + gestão          | CH11                      |
| `POST /canais/:id/entrar`               | `channels.view`                  | CH12                      |
| `POST /canais/:id/sair`                 | `chat.view`                      | CH13                      |
| `POST /canais/:id/favorito`             | `chat.view`                      | CH15                      |
| `POST /canais/:id/lido`                 | `chat.view`                      | CH16                      |
| `POST /diretas`                         | `chat.view`                      | CH14                      |
| `GET /canais/:id/mensagens`             | `chat.view`                      | CH18 (polling)            |
| `GET /canais/:id/mensagens/anteriores`  | `chat.view`                      | CH19                      |
| `POST /canais/:id/mensagens`            | `chat.create`                    | CH17 (JSON, sem anexo)    |
| `POST /canais/:id/mensagens/anexo`      | `chat.create`                    | CH17, CH28 (multipart)    |
| `PUT /mensagens/:id`                    | `chat.edit`                      | CH20                      |
| `DELETE /mensagens/:id`                 | `chat.delete` ou `chat.moderate` | CH21                      |
| `POST /mensagens/:id/reacoes`           | `chat.view`                      | CH22                      |
| `POST /mensagens/:id/fixar`             | `chat.moderate`                  | CH23                      |
| `GET /canais/:id/fixadas`               | `chat.view`                      | CH23                      |
| `GET /mensagens/:id/thread`             | `chat.view`                      | CH24                      |
| `GET /anexos/:id`                       | `chat.view`                      | CH29                      |
| `GET /pulso`                            | `chat.view`                      | CH32                      |
| `GET /status`, `PUT /status`            | `chat.view`                      | CH30                      |
| `POST /canais/:id/digitando`            | `chat.view`                      | CH33                      |
| `GET /busca`                            | `search.view`                    | CH35                      |
| `GET /usuarios`                         | `chat.view`                      | CH36                      |
| `GET /emojis`                           | `chat.view`                      | CH37                      |
| `GET /configuracao/categorias`          | `categories.view`                | CH38                      |
| `POST /configuracao/categorias`         | `categories.create`              | CH38                      |
| `PUT /configuracao/categorias/:id`      | `categories.edit`                | CH38                      |
| `DELETE /configuracao/categorias/:id`   | `categories.delete`              | CH38                      |
| `GET /configuracao/emojis`              | `emojis.view`                    | CH39                      |
| `POST /configuracao/emojis`             | `emojis.create`                  | CH39 (multipart)          |
| `DELETE /configuracao/emojis/:id`       | `emojis.delete`                  | CH39                      |
| `GET /configuracao/mensagens`           | `settings.view`                  | CH40                      |
| `PUT /configuracao/mensagens`           | `settings.edit`                  | CH40                      |

O polling (`GET /canais/:id/mensagens`), o pulso e o "digitando" leem a
sessão sem renovar o prazo de inatividade (`naoRenovaSessao`, como o sino,
XN3): uma aba esquecida aberta no chat não mantém a sessão viva (XC10).

As duas rotas `GET /canais/formulario` e `GET /canais/:id/edicao` entraram na
etapa das telas (§13.2): o formulário do PHP vem pronto do servidor (todas as
pessoas ativas no "Adicionar membros" e as categorias, que a pesquisa de
pessoas e a aba de categorias não davam a quem só cria canal). O
`GET /canais/:id` devolve também `exclusao` (`janelaSegundos` e
`excecaoModerador`), para a tela esconder o botão de excluir na hora certa.

### 3.2 Rotas da web

`/chat` (o primeiro canal da lista), `/chat/canal/:id` (abrir; canal
público de que não participa → a tela chama `POST /canais/:id/entrar`, como
o PHP), `/chat/canais` (explorar), `/chat/canais/novo`,
`/chat/canal/:id/editar`, `/chat/canal/:id/configuracoes`,
`/chat/direta/:usuarioId` (a tela chama `POST /diretas` e abre o canal),
`/chat/busca?q=`, `/admin/chat` com as abas `categorias`, `emojis` e
`mensagens`. O tradutor (§3.5) e o menu apontam para elas. Feitas na etapa
das telas (§13).

### 3.3 Serviços do módulo

`apps/api/src/modulos/chat/`:

- `modulo.ts` — `defineModule` com menu, rotas, `jobs` e
  `enderecosAntigos`.
- `regras.ts` — funções puras portadas do PHP: saneamento
  (`Sanitize::string`, `mb_substr`), slug, validação do emoji da reação,
  extração dos tokens de menção, menções coletivas, normalização do nome do
  emoji, janela em texto, título de notificação cortado.
- `consultas.ts` — as consultas de `Channel`, `Message` e `User`, com só as
  colunas que a tela mostra.
- `canais.ts`, `mensagens.ts` — as gravações (canais, membros, conversa
  direta, envio, edição, exclusão, reações, fixados, menções, notificações),
  cada gravação de várias linhas numa transação.
- `presenca.ts` — presença, status e "digitando" no Redis (§3.4) e
  `chat_presence` no formato do PHP.
- `anexos.ts` — envio e download pelo serviço de arquivos do núcleo
  (perfil `chat`), e a remoção dos arquivos.
- `retencao.ts` — a rotina `chat-retencao` (§3.6).
- `enderecosAntigos.ts` — o mapa do tradutor e o reconhecimento dos pedidos
  do `chat.js` antigo (§3.5).
- `rotas.ts`, `rotasConfiguracao.ts` — as rotas da §3.1.

### 3.4 Redis

Chaves sob o `REDIS_PREFIX` da configuração (nos testes, um prefixo
aleatório por execução):

| Chave                    | Valor                                            | Validade                                 |
| ------------------------ | ------------------------------------------------ | ---------------------------------------- |
| `chat:vivo:<pessoa>`     | `1` — a pessoa tem o chat aberto                 | 90 s, renovada pelo polling e pelo pulso |
| `chat:status:<pessoa>`   | status escolhido (`online`, `away`, `dnd`)       | 30 dias                                  |
| `chat:visto:<pessoa>`    | trava de um minuto do `last_seen_at`             | 60 s (`SET NX`)                          |
| `chat:digitando:<canal>` | conjunto ordenado: pessoa → fim da validade (ms) | 6 s por pessoa; a chave, 10 s            |

Presença efetiva: sem `chat:vivo` → `offline`; com ela, o status escolhido
(padrão `online`). Escolher `offline` apaga `chat:vivo`. Nenhum nome é
guardado no Redis: o nome de quem digita vem do banco na hora. `@here` usa
a presença efetiva.

### 3.5 Endereços antigos e o `chat.js` antigo

Mapa do tradutor (`index.php?m=chat&...` e
`index.php?m=admin&a=module&slug=chat&tab=...`), com `page` e `action` lidos
como o roteador do PHP (aparados, só `[a-zA-Z0-9_-]`, sem trocar caixa):

| Endereço antigo                                             | Destino                             |
| ----------------------------------------------------------- | ----------------------------------- |
| sem `page`, `page=chat` (`channel_id=N`)                    | `/chat` (`/chat/canal/N`)           |
| `page=chat&action=channel&id=N`                             | `/chat/canal/N`                     |
| `page=channels` (`browse`, `index`)                         | `/chat/canais`                      |
| `page=channels&action=create`                               | `/chat/canais/novo`                 |
| `page=channels&action=edit&id=N`                            | `/chat/canal/N/editar`              |
| `page=channels&action=settings&id=N`                        | `/chat/canal/N/configuracoes`       |
| `page=channels&action=direct&user_id=N`                     | `/chat/direta/N`                    |
| `page=search` (`query=X`)                                   | `/chat/busca` (`?q=X`)              |
| `page=admin` (`action=categories\|emojis\|settings`)        | `/admin/chat` (`/admin/chat/<aba>`) |
| `page=login`, `page=auth`, páginas descontinuadas           | `/chat` (não exato)                 |
| `m=admin&a=module&slug=chat&tab=<aba>`                      | `/admin/chat/<aba>`                 |
| `page=api`, `page=search&action=api`, membros (JSON), resto | nenhum (a tela fica onde está)      |

O fragmento `#msg-N` dos links gravados segue até a tela (o canal abre na
mensagem e a destaca): `page=chat&channel_id=N` e `action=channel&id=N`
devolvem o fragmento quando ele é `msg-` e um número; qualquer outro cai
(§15.4, a pendência P1 resolvida no núcleo).

**JS antigo no dia da virada (CH46).** O `chat.js` chama
`index.php?m=chat&page=api&action=...` (e `page=channels` para membros e
convites) com `X-Requested-With: XMLHttpRequest` e, numa resposta 401,
navega para `index.php?m=auth&a=login`. A função
`pedidoDoChatJsAntigo(query, cabecalhos)` reconhece esses pedidos; a rota
pública que atende `/index.php` no dia da virada (etapa 11) responde a eles
401 com `{"success":false,"error":"O chat foi atualizado. A página será recarregada."}`:
a aba antiga sai da tela velha e cai na entrada do app.

### 3.6 Rotina de retenção

`node dist/tarefas.js chat-retencao` (agenda proposta `*-*-* 03:40`,
diária), registrada pelo `jobs` do `defineModule`, com o executor único, a
trava `GET_LOCK('unificar:tarefa:chat-retencao')` e o registro de execução
do núcleo. Em cada canal com `retention_days` > 0 (arquivado ou não), com o
limite `NOW() - INTERVAL retention_days DAY`:

1. apaga as respostas criadas antes do limite (o `reply_count` da raiz
   desconta as que não estavam excluídas);
2. apaga as raízes criadas antes do limite que não têm mais respostas (a
   thread sai inteira quando a última resposta passa do limite: D1);
3. as reações e as menções saem pela chave estrangeira; os anexos (linha e
   arquivo) saem em cada lote, e os arquivos são apagados do disco antes do
   COMMIT do lote — um arquivo que existe e não sai desfaz o lote inteiro
   (carga1-01, §16);
4. apaga as notificações do chat que apontam para o canal e foram criadas
   antes do limite (seg1-01, §16).

Depois, em todo o banco, as mensagens já excluídas (pelo app ou pelo PHP)
perdem os anexos (arquivo e linha) e o texto (D4). Lotes de 500 mensagens
por transação, cada passo andando por cursor na ordem do índice (carga1-02);
SIGTERM ou SIGINT param a rodada no fim do lote em andamento (carga1-01).
`--simular` só conta. Registro e journal só com contagens: `canais`,
`respostas`, `raizes`, `anexos`, `arquivosApagados`, `excluidasLimpas`,
`notificacoes`.

---

## 4. Decisões do dono que tocam esta etapa

Cada uma segue o padrão indicado, é **padrão a confirmar pelo dono** e
está num lugar só do código, para trocar sem reescrever.

- **D1 — Retenção do chat (§10, item 20).** Rotina diária `chat-retencao`
  (§3.6) cumpre o `retention_days` de cada canal. A unidade é a mensagem; a
  raiz de uma thread fica até a última resposta passar do limite (assim
  nenhuma resposta dentro do prazo some com a raiz). Constantes em
  `retencao.ts` (`LOTE`, agenda). A rodada também apaga as notificações do
  chat vencidas do canal (seg1-01, §16), numa passada só por rodada
  (carga2-03, §17). A conversa direta não tem prazo de retenção — como no
  PHP, as configurações recusam `direct` (§17.5).
- **D2 — Tempo real.** Polling HTTP com os intervalos do PHP (2 s visível,
  8 s em segundo plano, pulso de 30 s), medido sob carga com o processo
  único do Node (§12). SSE só se a medição mostrar que não aguenta, como
  proposta ao dono.
- **D3 — Imagens externas embutidas (LGPD).** O PHP embute
  `<img src="https://...">` para todo link que termina em extensão de
  imagem, o que avisa o servidor de fora (com o IP) de cada pessoa que lê.
  No app, todo link externo é só link. Requisito da tela; o servidor nunca
  devolve HTML.
- **D4 — Texto da mensagem excluída.** A exclusão continua lógica
  (`deleted_at`, como o PHP grava; o formato não precisa mudar, mas desde
  23/12/2026 não há PHP de retorno que o exija), e o app apaga na hora o
  anexo (arquivo e linha, §10 item 20) e o texto (`content = ''`). A rotina
  diária faz o mesmo com as excluídas antes da virada. Constante
  `APAGAR_TEXTO_DA_EXCLUIDA` em `mensagens.ts`; com `false`, o texto fica
  como no PHP. Na exclusão e na varredura saem também os avisos do chat que
  carregam o trecho da mensagem, inclusive os que o PHP gravou (`dm` e
  `thread`; seg2-01, §17).
- **D5 — Teto do emoji personalizado.** A imagem é pública e o PHP aceita
  10 MB. Teto proposto: 256 KiB (`BYTES_MAX_EMOJI` em
  `rotasConfiguracao.ts`), só JPEG, PNG, GIF e WebP decodificáveis.
- **D6 — Auditoria sem conteúdo (§10, item 20).** `send_message`,
  `edit_message` e `delete_message` continuam uma linha por ação, com a
  entidade `message` e o id, e sem `details` (o PHP gravava o texto antigo
  e o novo na edição).
- **D7 — E-mail fora das respostas.** O PHP devolve o e-mail de cada membro e
  de cada pessoa da pesquisa, e a tela o mostra quando a pessoa não tem
  cargo. No app vão cargo e setor; o e-mail continua servindo à pesquisa,
  mas não sai do servidor.

---

## 5. Divergências deliberadas

Correções de defeitos do PHP (§6) e mudanças de forma que o app novo faz.
Cada uma tem teste; os diferenciais registram a divergência.

- **XC1 — Menção por nome não avisa a pessoa errada (PDC1).** Os
  candidatos são só os membros do canal; o login exato vence; sem login,
  o nome sem espaços só vale se for de **um** membro — nome de dois membros
  não avisa ninguém. A tela pode mandar, com a mensagem, os ids escolhidos
  no autocompletar (`mencoes`): cada id vale se é membro e se o texto tem o
  token do nome dele. Precedência (fid2-01, §17): para cada token, o id
  escolhido vence primeiro (exatamente um candidato do token entre os ids
  mandados); só sem id escolhido vale o login exato, e depois o nome de um
  membro só. O reenvio de uma mensagem que falhou leva os mesmos ids
  (web2-06).
- **XC2 — Conversa direta nunca duplica (PDC3).** Procura e criação sob
  `GET_LOCK('unificar:chat:direta:<menor>-<maior>:<md5 do banco, 7>')` (o
  banco no nome desde a junção da etapa 6b, `Nucleo.SQL_NOME_DA_TRAVA`), com
  nova procura depois da trava, numa transação.
- **XC3 — Conversa direta não se arquiva nem se deixa (PDC2, PDC4).**
  Arquivar e sair recusam conversa direta (422). Uma direta que já está
  arquivada no banco (o PHP deixava, PDC2) é ignorada: abrir a conversa com
  a pessoa cria outra, e as duas conversam nela (fid2-02, §17).
- **XC4 — Auditoria sem conteúdo (D6).**
- **XC5 — Exclusão apaga o anexo e o texto (D4, PDC5).**
- **XC6 — Sincronização sem janela de 20 s (PDC6).** O polling recebe o
  cursor `desde` (o relógio do banco devolvido no polling anterior) e
  devolve as raízes com `updated_at >= desde`; cursor ausente, mais velho
  que 24 h ou mais de 200 alterações → `recarregar: true` (a tela recarrega
  o canal).
- **XC7 — Título de notificação cortado em 190 caracteres (PDC7).** O
  `notificar()` do núcleo recusa título maior; o chat corta antes (os nomes
  de canal vão até 200). Desde a U6 (correções urgentes de 23/12/2026,
  [`correcoes-legado.md`](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-23122026);
  nota da junção, 24/12/2026), o PHP também corta: todo aviso do chat passa
  por `Notification::create` → `Core\Notifications::add` →
  `Notifications::caber()`, que deixa 189 caracteres e põe "…". O que ainda
  diverge, conferido contra o `caber()` de verdade no `chat-regras.test.ts`
  (PHP 8.3 e 8.4): o app conta unidades UTF-16 (a régua do `notificar()`) e
  o PHP conta pontos de código, então, com emoji ou outro caractere fora do
  BMP, o app corta antes (ou corta um título que no PHP cabe inteiro); e o
  app troca `\r`, `\n` e `\0` por espaço (o `notificar()` recusa quebra de
  linha, e o nome do canal pode ter `\n`), enquanto o PHP grava como veio.
  Com texto só do BMP e sem quebra de linha os dois gravam o mesmo título
  (também no passo "canal de nome longo" do `chat-fluxos.test.ts`). Fica
  assim: a régua é a do núcleo do app; igualar as duas, só se o dono pedir.
- **XC8 — Presença e "digitando" no Redis (PDC9, PDC10, PDC12).** Online é
  ter feito polling ou pulso nos últimos 90 s (sem pulso, offline, mesmo que
  a aba tenha morrido sem avisar); o status escolhido fica guardado (o "Não
  perturbe" sobrevive ao recarregar: a tela lê `GET /status` em vez de
  gravar `online`); "digitando" vale 6 s e a tela o renova a cada 3 s
  enquanto há texto. `chat_presence` continua gravada como no PHP (status ao
  escolher, `last_seen_at` a cada minuto), para o PHP enquanto ele é o
  sistema. Desde 23/12/2026 (sem prazo de retorno), essa gravação pode sair
  depois da virada, passada a contingência R2 (manhã de D+1), se não servir a
  mais nada (§19.9).
- **XC9 — Pulso sem o contador do sino (PDC11).** O sino é do núcleo, com o
  feed dele; o pulso devolve só não lidas e presença.
- **XC10 — Polling, pulso e "digitando" não renovam a sessão** (§3.1).
- **XC11 — Status ao sair da página.** O `sendBeacon` não manda cabeçalho, e
  o CSRF do app é o cabeçalho `X-CSRF-TOKEN`: a tela usa `fetch` com
  `keepalive`.
- **XC12 — Imagens externas como link (D3, PDC15).**
- **XC13 — Sem e-mail nas respostas (D7).**
- **XC14 — Slug sem erro de banco (PDC13).** A base do slug é cortada para
  caber em 200 com o sufixo, e uma colisão (dois canais com o mesmo nome no
  mesmo segundo) sorteia outro sufixo em vez de 500.
- **XC15 — Tetos explícitos.** Descrição do canal acima de 65 535 bytes (o
  `TEXT`) → 422 "A descrição do canal é longa demais."; nome de categoria e
  de canal, tópico e conteúdo cortados como no PHP; anexo acima de 10 MB →
  "Arquivo muito grande (máximo 10 MB)."; pedido acima do teto → 413; corpo
  JSON acima de 1 MiB → 413 do Fastify; no máximo 50 menções resolvidas por
  mensagem (XC38).
- **XC16 — Categoria inexistente vira nula (PDC14)** na criação, na edição e
  no salvar da categoria.
- **XC17 — Membros iniciais só ativos.** O `store` do PHP aceita qualquer id
  (o `INSERT IGNORE` só pula o inexistente); o app só adiciona pessoas
  ativas, como o `addMember`.
- **XC18 — Menção dentro de conversa direta não duplica o aviso.** O PHP
  manda o aviso `mention` e o `dm` à mesma pessoa; o app grava a menção e
  manda só o `dm`.
- **XC19 — Reação em corrida sem 500 (PDC18).** Alternância por
  `DELETE` e, se nada saiu, `INSERT IGNORE`, numa transação.
- **XC20 — Teto do emoji (D5).**
- **XC21 — Transação nas gravações de várias linhas.** Envio (mensagem,
  anexo, `reply_count`, leitura, menções e notificações), criação de canal
  com membros, conversa direta, arquivar (canal e mensagem de sistema),
  adicionar e remover membro, salvar categoria, retenção.
- **XC22 — Conversa direta só por POST (PDC17).** O `GET
...action=direct&user_id=N` do PHP cria o canal sem CSRF; no app o
  endereço antigo leva à tela, que pede confirmação antes do POST (XC41):
  só os links do próprio app abrem a conversa direto.
- **XC23 — Retenção cumprida (D1, PDC8).**
- **XC24 — Download do anexo pelo serviço do núcleo.** Cabeçalhos do núcleo
  (CSP `default-src 'none'; sandbox`, `nosniff`, nome seguro RFC 6266); o
  tipo enviado é o gravado, se está na lista branca do chat.

Divergências da etapa das telas (§13):

- **XC25 — Cursor do polling só com ids do servidor (PDC19).** A mensagem
  enviada entra na lista na hora, mas o cursor `depois` continua o maior id
  que veio do servidor; o polling seguinte traz o que chegou no meio, na
  ordem dos ids.
- **XC26 — Explorar e criar só para quem pode.** O PHP mostra os ícones de
  explorar (bússola) e criar canal na lista lateral a todos e responde
  "Acesso negado" ao clique; o app os mostra só com `channels.view` e
  `channels.create`, como o menu.
- **XC27 — Reagir mesmo com o compositor fechado.** No PHP o seletor de
  emojis mora no compositor: quem não pode enviar (`chat.create` ausente ou
  canal somente leitura) não consegue reagir, embora o servidor deixe
  (`chat.view`). No app o seletor é da tela.
- **XC28 — Resultado da busca abre a raiz da thread.** O PHP leva a
  `#msg-<id da resposta>`, que não existe na lista (as respostas ficam no
  painel); o app leva à raiz (`paiId`), que existe e fica destacada.
- **XC29 — Status "offline" ao sair da tela do chat.** O PHP grava
  `offline` no `pagehide`; o app grava também quando a pessoa sai da tela do
  chat para outra tela do app (sem recarregar), com o mesmo `fetch`
  `keepalive` (XC11).
- **XC30 — Fotos das pessoas como iniciais.** O PHP mostra a foto
  (`users.avatar`) quando existe; o app mostra sempre as iniciais (a foto do
  perfil é da etapa da conta, §13.5).
- **XC31 — Contador de membros na hora.** Convidar alguém pela janela sobe o
  "Membros (n)" do cabeçalho na hora; o PHP só no recarregar.
- **XC32 — Entrar sem passar por erro.** Abrir pelo endereço um canal
  público de que a pessoa não participa: o PHP entra no servidor
  (`action=channel`); o app chama `POST /entrar` antes do `GET` (canal fora
  da lista, depois da primeira leitura dela), sem o 403 do `GET` no console.

Divergências da revisão, rodada 1 (§16):

- **XC33 — Aviso de resposta na thread só a quem participa (PDC20).** O PHP
  avisa o autor da mensagem original mesmo que ele tenha sido removido do
  canal ou tenha saído — com o nome do canal e o começo da resposta. O app
  só avisa se o autor ainda é membro ativo do canal.
- **XC34 — "Sair" de canal privado alheio sem o nome (PDC21).** O `leave`
  do PHP responde "Você saiu do canal #<nome>." a quem nem participava de um
  canal privado; o app responde 404 "Canal não encontrado." a quem não é
  membro de canal privado ou conversa direta (o canal público continua como
  no PHP).
- **XC35 — Link antigo da lista não entra no canal.** Não é divergência do
  PHP, é a volta a ele: `page=chat&channel_id=N` (o formato dos links das
  notificações, da busca e dos favoritos) só abre canal de que a pessoa
  participa; fora dele, o aviso "Canal não encontrado ou você não participa
  dele." e o primeiro canal. O tradutor marca esse formato com `entrar=0`,
  e a tela não chama `/entrar` (antes o app entrava no canal público). O
  `action=channel&id=N` continua entrando (XC32).
- **XC36 — Não lidas pela faixa de id, com teto (carga1-03).** O PHP (e o
  app até aqui) contava as não lidas relendo o canal inteiro a cada lista e
  a cada pulso. O app conta pelo índice `(channel_id, is_pinned, id)` a
  partir da última lida e para em 1 000 (`Chat.TETO_NAO_LIDAS`); a lista
  mostra "999+" a partir daí. A lista não volta mais a cada foco na aba (o
  pulso de 30 s traz as não lidas).
- **XC37 — Thread em páginas (carga1-06).** O PHP devolve a thread inteira
  (uma thread de 2 000 respostas: 605 KB). O app devolve as últimas 100
  (`Chat.RESPOSTAS_POR_PAGINA`) com `temMais`, e o painel tem "Carregar
  respostas anteriores" (`?antes=<id>`).
- **XC38 — Teto de 50 menções por mensagem (PDC23).** O PHP procura cada
  `@token` com uma consulta, sem teto (uma mensagem de 10 000 caracteres faz
  ~1 600 consultas dentro do envio). O app lê só os 50 primeiros tokens
  (`MENCOES_MAX_POR_MENSAGEM`) e resolve todos numa consulta só, antes da
  transação; as linhas de `chat_mentions` vão num INSERT só.
- **XC39 — Notificação do chat sem o trecho da mensagem (seg1-01, PDC22).**
  O PHP grava os 100 primeiros caracteres da mensagem em
  `notifications.message` (conversa direta e resposta na thread), e esse
  texto fica lá depois de a mensagem ser editada, excluída ou vencida. O app
  grava o aviso sem o trecho (`TRECHO_NAS_NOTIFICACOES = false`, padrão a
  confirmar pelo dono, §16.5); ao excluir uma mensagem, os avisos que
  apontam para ela (`#msg-<id>`, menções) saem; a retenção apaga os avisos
  do chat vencidos do canal. Desde a rodada 2 (seg2-01/fid2-03, §17), a
  exclusão e a varredura das excluídas (D4) apagam também os avisos com o
  trecho que o PHP gravou sem apontar para a mensagem: o `dm` da conversa
  direta (link do canal, sem fragmento) e o `thread` da resposta (link da
  raiz), reconhecidos pelo destinatário, pelo link e pela hora da mensagem.
  Desde a correção das correções (vc-seg-01, §18), o reconhecimento é
  amarrado à mensagem: o `thread` só no link da mensagem respondida e para
  o autor dela; nunca o aviso que outra mensagem viva da mesma conversa
  poderia ter gerado (mesmo trecho, ou editada, até 60 s antes dele); e a
  editada só pela hora, até 2 s, um aviso por destinatário. O que sobra
  (§18.2): o aviso de texto igual ao de uma mensagem viva fica enquanto ela
  existir, e o trecho de um pedido do PHP mais lento que 60 s (2 s na
  editada) não é reconhecido.
  A conversa direta não tem retenção (paridade; §17.5). O privilégio do banco em `notifications` não
  tem UPDATE de `message`, por isso o caminho é apagar, não limpar.
- **XC40 — Contraste da barra lateral (PDC24).** O cinza do PHP (#6c757d)
  dá 4,3:1 no fundo da barra lateral; os títulos das seções, o "nada aqui" e
  o placeholder do filtro usam um tom mais forte, tirado dos tokens do
  portal (metade do texto, metade do secundário: #474d53 no tema claro,
  7,9:1; vc-web-01, §18).
- **XC41 — Conversa direta por endereço de fora pede confirmação
  (seg1-05).** `/chat/direta/:id` só faz o POST sozinho vindo de um link do
  app (busca, nova conversa, membros: o estado da navegação, que outra
  origem não consegue pôr); de fora (outro site, favorito, o endereço
  antigo traduzido), a tela mostra "Abrir uma conversa direta com esta
  pessoa?" e o botão "Abrir conversa".

Divergências da revisão, rodada 2 (§17):

- **XC42 — Excluir ou editar mensagem já excluída responde 404 (PDC25).** O
  PHP exclui sem conferir se a mensagem já foi excluída e desconta o
  `reply_count` da raiz a cada pedido: duas exclusões simultâneas da mesma
  resposta descontam duas vezes, e com o contador em 0 o `reply_count - 1`
  da coluna sem sinal dá erro 1690 (500, com a mensagem já marcada). O app
  marca e desconta só a mensagem ainda não excluída (a segunda exclusão
  responde 404 "Mensagem não encontrada."), e o desconto não falha com o
  contador em 0 (seg2-03). A edição de uma mensagem já excluída responde 403
  "Sem permissão para editar." pela leitura, como o PHP; o 404 da edição é
  só da corrida, quando a exclusão é confirmada entre a leitura e a
  gravação — aí nada é gravado (seg2-04; corrigido na §18).
- **XC43 — Criação de canal com teto (seg2-02).** O PHP aceita na criação
  tantos membros quanto o `max_input_vars` (5 000) e não limita quantos
  canais uma pessoa cria. O app aceita até 500 membros iniciais
  (`Chat.MEMBROS_INICIAIS_MAX`; acima, 422 "Selecione no máximo 500 membros
  ao criar o canal; os demais podem ser adicionados depois, pelos membros do
  canal.") e até 20 criações por minuto por pessoa
  (`Chat.CANAIS_POR_MINUTO`; acima, 429 "Muitos canais criados em pouco
  tempo…" com Retry-After de 60 s). Os membros entram numa instrução só.
- **XC44 — Busca com teto de concorrência e de tempo (carga2-02).** O PHP
  não limita buscas. O app atende uma busca por pessoa de cada vez e duas
  por processo (acima, 429 com Retry-After de 2 s: "Sua busca anterior
  ainda está em andamento…" ou "Muitas buscas ao mesmo tempo…") e
  interrompe a consulta que passa de 8 s (422 "A busca demorou demais. Use
  um termo mais específico."). Os três números são configuração
  (`CHAT_BUSCAS_POR_PESSOA`, `CHAT_BUSCAS_SIMULTANEAS`,
  `CHAT_BUSCA_TEMPO_MAX_MS`), com padrão no código.
- **XC45 — Abrir o canal traz a contagem dos membros, não a lista
  (carga2-04).** A página do PHP lê a lista inteira para imprimir o
  número; o `GET /canais/:id` devolve `quantosMembros`, e a lista vem de
  `/canais/:id/membros`, que o painel já pedia.
- **XC46 — Tela do chat: histórico rolável, ações pelo teclado e contraste
  (PDC27, PDC28, PDC29).** O CSS do PHP empurra para cima, fora da área que
  rola, o que passa da altura da lista (as mensagens de cima e o botão
  "Carregar mensagens anteriores" ficam inalcançáveis); esconde as ações das
  mensagens com `display: none`, fora do alcance do Tab numa mensagem só de
  texto; e usa #6c757d em textos secundários sobre fundos claros (4,33 a
  4,48:1). O app encosta a lista embaixo com `margin-top: auto` (rola),
  esconde as ações com `opacity` (o Tab as alcança, e aparecem com o foco) e
  usa nesses textos um tom tirado dos tokens do portal, que acompanha o tema
  (web2-01, web2-04, web2-08; vc-web-01, §18).

## 6. Defeitos do PHP achados

Até a revisão da rodada 1, nenhum deles era urgente de segurança ou de
perda de dado em produção além do que a §10, item 20, já trata (retenção,
anexos de excluídas, auditoria com texto). **O PDC20 (achado na revisão) é
LGPD e está em produção hoje: o aviso de resposta na thread chega a quem foi
removido do canal (ou saiu), com o nome do canal e o começo da resposta.**
Decisão do dono em 24/12/2026 ("Não precisa se preocupar com o sistema
atual, apenas com o novo."): o PHP não é corrigido; o PDC20 fica no PHP até
a virada, como os outros PDC, e o diferencial mantém a divergência XC33
([`migracao-total.md`](migracao-total.md#2-princípios), §2, itens 3 e 4).
Corrigidos só no app (§5), menos o PDC7, que a U6 (correções urgentes de
23/12/2026) corrigiu também no PHP (nota da junção, 24/12/2026, no próprio
PDC7). Reproduções feitas com o PHP 8.4 num banco fictício.

- **PDC1 — Menção a homônimo.** `ApiController:816-823` escolhe uma pessoa
  qualquer entre os homônimos (`LIMIT 1` sem ordem). Se a escolhida não é
  membro do canal, ninguém é avisado. Reprodução: duas pessoas com o mesmo
  nome, só a segunda no canal; `@Nome.Sobrenome` → nenhuma linha em
  `chat_mentions`, nenhuma notificação.
- **PDC2 — Conversa direta arquivada pelo criador.** O `archive`
  (`ChannelController:161-188`) aceita conversa direta, e o criador passa na
  gestão; depois disso as duas pessoas não conseguem mais conversar (a
  procura acha a arquivada e o envio recusa). Reprodução: POST
  `page=channels&action=archive` com o id da conversa direta.
- **PDC3 — Conversa direta duplicada em corrida.** Procura e criação sem
  trava (`ChannelController:399-414`). Reprodução: 15 rodadas de dois
  pedidos simultâneos para o mesmo par → duas conversas em 4 rodadas e
  erro 500 (slug repetido) em outras 4.
- **PDC4 — Sair de conversa direta pelo endereço.** O `leave`
  (`ChannelController:332-358`) aceita conversa direta; a conversa fica com
  um membro só e a próxima procura cria outra.
- **PDC5 — Texto na auditoria e na exclusão.** A edição grava o texto
  antigo e o novo em `audit_log.details` (`ApiController:254`); a exclusão
  mantém o texto e o anexo no disco (`Message:417-426`).
- **PDC6 — Sincronização perde alterações.** `Message::changedSince` olha só
  os últimos 20 s; uma aba que fica mais que isso sem polling (computador
  suspenso, rede caída) não fica sabendo de edições e exclusões.
  Reprodução: editar uma mensagem e fazer o polling seguinte 22 s depois.
- **PDC7 — Título longo derruba o aviso.** Canal com nome de 180
  caracteres: o título "X respondeu sua mensagem em #..." passa de 190, o
  banco em modo estrito recusa a notificação e o envio responde 500 com a
  resposta já gravada; a tela diz que falhou e oferece reenviar, que
  duplica a mensagem. **Corrigido também no PHP pela U6** (correções
  urgentes de 23/12/2026,
  [`correcoes-legado.md`](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-23122026);
  nota da junção, 24/12/2026): a gravação central do núcleo
  (`Core\Notifications::add`, por onde o chat grava todo aviso) corta o
  título em `Notifications::caber()`, e o envio responde 200 com o aviso
  gravado (passo "canal de nome longo" do `chat-fluxos.test.ts`, que falha
  com o `add()` sem o `caber()`). O que ainda diverge entre os dois cortes
  está no XC7.
- **PDC8 — Retenção nunca cumprida.** A tela de configurações do canal
  oferece "retenção em dias" e nada apaga.
- **PDC9 — Presença presa em "online".** O status só muda pelo cliente;
  aba fechada sem o `pagehide` (queda, celular) deixa a pessoa online para
  sempre, e o `@here` a avisa.
- **PDC10 — "Não perturbe" perdido ao recarregar.** O `initPresence` grava
  `online` a cada carga da tela.
- **PDC11 — Pulso troca o contador do sino.** O `heartbeat` devolve as não
  lidas só do chat, e o `chat.js` as escreve no contador do sino do portal.
- **PDC12 — "Digitando" some em 5 s com a pessoa digitando.** O cliente
  manda `typing=1` uma vez e o arquivo vence em 5 s.
- **PDC13 — Slug duplicado ou longo.** Dois canais com o mesmo nome no
  mesmo segundo repetem o slug (500); nome de 200 caracteres com o sufixo
  passa dos 200 do slug (500 em modo estrito).
- **PDC14 — Categoria inexistente gravada.** `category_id` sem chave
  estrangeira aceita qualquer número.
- **PDC15 — Imagens externas embutidas** (`chat.js:610-613`).
- **PDC16 — Roteiro CHAT-14.** O roteiro diz que abrir `channel_id=N` de um
  canal público faz entrar; isso só vale para `action=channel&id=N`.
- **PDC17 — Conversa direta criada por GET** (`direct` aceita GET sem CSRF).
- **PDC18 — Reação em corrida.** Dois cliques simultâneos: o segundo
  `INSERT` bate na chave única e responde 500.
- **PDC19 — Mensagem de outra pessoa perdida pelo cursor do polling**
  (achado na etapa das telas). O `chat.js` avança o `lastMessageId` com o id
  da mensagem que a própria pessoa acabou de enviar (`chat.js:337`, e de
  novo ao desenhá-la, `:562`). Se outra pessoa enviou uma mensagem depois do
  último polling e antes desse envio, o id dela é menor, e o polling seguinte
  (`after_id` = o id da própria mensagem) nunca a traz: ela só aparece ao
  recarregar a página. Reprodução (PHP 8.3, duas sessões A e B no mesmo
  canal): no navegador de A, bloquear nas ferramentas do desenvolvedor os
  pedidos com `action=getMessages`; B envia "um"; A envia "dois"; desbloquear
  — A nunca vê "um" (o banco tem as duas). No app, o cursor só avança com os
  ids que vêm do servidor no polling ou na abertura (XC25; e2e "PDC19" em
  `chat.spec.ts`).
- **PDC20 — Aviso de thread a quem não participa (LGPD; achado na revisão,
  rodada 1).** `ApiController::sendMessage` (`ApiController.php:141-149`)
  avisa o autor da mensagem original sem conferir se ele ainda é membro do
  canal: removido de um canal privado (ou depois de sair), ele continua
  recebendo "Fulano respondeu sua mensagem em #<canal>" com os 100 primeiros
  caracteres da resposta em `notifications.message`. Reprodução (leitura do
  código, confirmada no diferencial do app): A escreve no canal privado, A é
  removida, B responde na thread da mensagem de A → notificação `thread`
  para A. No app: XC33. Não será corrigido no PHP: decisão do dono de
  24/12/2026 (§6, abertura); fica para a virada.
- **PDC21 — "Sair" mostra o nome de canal privado alheio.**
  `ChannelController::leave` (`:332-358`) só confere se o canal existe: a
  quem não participa de um canal privado, responde "Você saiu do canal #<nome>." (o nome vaza; `channel_id` é sequencial). No app: XC34.
- **PDC22 — Trecho da mensagem sobrevive nas notificações.** O trecho
  gravado em `notifications.message` (conversa direta e thread) fica depois
  de a mensagem ser editada ou excluída, e nenhuma rotina do PHP apaga
  notificações do chat (leitura do código: a limpeza do núcleo só apaga as
  lidas antigas). No app: XC39 — e, desde a rodada 2, também os avisos `dm`
  e `thread` com trecho que o PHP gravou (§17).
- **PDC23 — Menções sem teto, uma consulta por token.**
  `ApiController::processMentions` (`:783-830`) faz uma consulta por
  `@token` distinto, sem limite, dentro do envio. No app: XC38.
- **PDC24 — Contraste abaixo de 4,5:1 na barra lateral.** Os títulos das
  seções, o texto de lista vazia e o placeholder do filtro em #6c757d sobre
  #f4f6f9 (`assets/chat/style.css`). No app: XC40.

Achados na revisão, rodada 2 (§17):

- **PDC25 — Exclusão de resposta com o contador da thread em 0, ou duas
  vezes.** `Message::softDelete` (`Message.php:417-426`) grava `deleted_at`
  sem conferir se a mensagem já estava excluída e depois faz
  `UPDATE chat_messages SET reply_count = GREATEST(reply_count - 1, 0)` na
  raiz, sem transação. Com `reply_count` em 0 (coluna `INT UNSIGNED`), o
  `reply_count - 1` dá erro 1690 em qualquer `sql_mode`: a mensagem fica
  marcada como excluída e a pessoa vê 500. Duas exclusões simultâneas da
  mesma resposta descontam duas vezes (o contador fica abaixo do número de
  respostas vivas, e a última passa a dar 500). Reprodução (leitura do
  código, confirmada no MariaDB 10.11): `reply_count = 0` na raiz e excluir
  uma resposta. No app: XC42.
- **PDC26 — Menção pelo nome que é o login de outra pessoa.**
  `ApiController::processMentions` (`:814-818`) procura o token numa
  consulta só, `LOWER(REPLACE(name, " ", "")) = ? OR LOWER(username) = ?`
  com `LIMIT 1` sem ordem (varredura, o menor id): quando o nome escolhido
  no autocompletar (o `chat.js` insere o token pelo nome) é igual ao login
  de outra pessoa, ou há homônimos, o aviso vai a quem tem o menor id, não a
  quem foi escolhido. Complementa o PDC1. No app: XC1 (o id escolhido vence).
- **PDC27 — Histórico inalcançável na tela do chat.**
  `assets/chat/style.css:182` (`.messages-list { flex: 1;
justify-content: flex-end; min-height: 0 }` dentro do contêiner que rola):
  o que passa da altura sobra para cima, fora da área que rola. Das 50
  mensagens carregadas aparecem cerca de 20; o botão "Carregar mensagens
  anteriores" não pode ser clicado e "Ir para a mensagem" não mostra uma
  mensagem da parte cortada. Reprodução (PHP, 1280x720, canal com 120
  mensagens): `scrollHeight` igual a `clientHeight`, o botão em `top`
  negativo. No app: XC46.
- **PDC28 — Ações das mensagens fora do alcance do teclado.**
  `assets/chat/style.css:249-253` (`.message-actions { display: none }`, só
  aparecem com `:hover` ou `:focus-within`): numa mensagem só de texto nada
  recebe foco, e Reagir, Citar, Responder, Fixar, Editar e Excluir ficam
  fora do Tab (40 Shift+Tab a partir do compositor não chegam a nenhuma).
  No app: XC46.
- **PDC29 — Contraste abaixo de 4,5:1 fora da barra lateral.** A hora da
  mensagem fixada (#6c757d sobre o amarelo da fixada, 4,35:1), a ajuda do
  formulário da busca e o texto da página de canais (#6c757d sobre
  #f4f6f9, 4,33:1). No app: XC46.
- **PDC30 — Polling de conversa parada lê o tráfego do resto do sistema.**
  `Message::newMessages` (`Message.php:64-78`): sem dica de índice, quando a
  última mensagem da conversa é mais antiga que o tráfego dos outros canais,
  o MariaDB 10.11 percorre `idx_chat_msg_parent` (ou a chave primária) por
  todas as raízes do sistema com id maior que o cursor — uma conversa de
  1 000 mensagens com 50 000 raízes mais novas noutro canal lê 50 000
  linhas a cada polling. No PHP cada pedido ocupa um processo do FPM; no
  app, o pool de um processo só — corrigido no app (§17, carga2-01), sem
  divergência de resultado. A dica de índice sozinha lia a fila inteira de
  quem volta atrasado a um canal movimentado; desde a §18 (vc-carga-01), o
  polling são dois braços (`is_pinned = 0` e `= 1`) de até 200 em ordem de
  id, unidos.

Mantidos como no PHP por serem regra de negócio (para o dono, se quiser
mudar): qualquer membro pode usar `@todos` num canal de qualquer tamanho; a
janela de exclusão vale também para o moderador (salvo a exceção); as
mensagens de sistema levam o nome de quem entrou, saiu ou arquivou; as
mensagens de sistema contam como não lidas.

---

## 7. Testes

### 7.1 Diferenciais contra o PHP (`apps/api/test/diferencial/chat-*.test.ts`)

- **Regras** (`chat-regras.test.ts`, harness `php/chat.php`): saneamento e
  corte, slug, validação do emoji da reação, tokens de menção, nome do
  emoji, janela em texto, corte do título do aviso (XC7, contra o
  `Notifications::caber()` da U6; junção, 24/12/2026) — com um corpus de casos de borda e um gerador com
  semente fixa, contra as funções de verdade do PHP (`Sanitize`, os métodos
  privados do `ApiController` e do `AdminController` por reflexão).
- **Fluxos** (`chat-fluxos.test.ts`): o PHP de verdade (`php -S` em
  127.0.0.1, numa porta livre ou na de `CHAT_FLUXOS_PORTA_PHP`) numa cópia do banco e o app noutra cópia do mesmo estado
  recebem o mesmo gesto da pessoa, passo a passo (criar canal, entrar, sair,
  membros, enviar, responder, mencionar, editar, excluir na janela e fora
  dela, reagir, fixar, favoritar, marcar lido, conversa direta, categorias,
  janela de exclusão); depois de cada passo as linhas de `chat_*`,
  `notifications` e `audit_log` das duas cópias são comparadas linha a linha
  (os ids coincidem: mesmo estado, mesma ordem), com as divergências da §5
  aplicadas e conferidas.
- **Leituras nos dois sentidos**: o que o app grava aparece nas consultas do
  PHP (lista de canais, não lidas, mensagens, busca) e o que o PHP grava
  aparece nas do app, nas mesmas cópias.
- **Rotina**: o PHP não tem rotina de retenção; o diferencial confere que,
  depois da `chat-retencao`, as leituras do PHP (canal, thread, busca, não
  lidas) continuam coerentes e que nada fora do prazo sobrou.

### 7.2 Integração (`apps/api/test/integracao/chat-*.test.ts`)

- Matriz de permissões de cada rota: sem sessão (401), sem a chave (403),
  com a chave e sem a regra do canal (403/404), com tudo (2xx); CSRF ausente
  ou errado (403) em todo método que grava; módulo desativado (404).
- Tetos: conteúdo cortado em 10 000, descrição grande (422), anexo acima de
  10 MB, pedido acima do teto (413), emoji acima de 256 KiB, termo de busca
  cortado.
- Conversa direta em corrida: 20 pedidos simultâneos → uma conversa.
- Menção a homônimo, menção explícita por id e menção coletiva com presença
  do Redis.
- Presença, status e "digitando" no Redis com validade (prefixo próprio do
  teste, apagado no fim).
- Anexo entregue só a membros; anexo e texto apagados na exclusão.
- LGPD: nenhum texto de mensagem, nome ou e-mail no log do Fastify nem no
  registro e no journal da rotina; auditoria sem `details` nas mensagens.
- Tradutor: todo endereço antigo do módulo vai para `/app/...` e nunca para
  fora do domínio (corpus e sorteio); `pedidoDoChatJsAntigo`.
- Rotina `chat-retencao` pelo comando (`tsx src/tarefas.ts`), com executor
  `node` e com `php`, e com a trava ocupada.

### 7.3 Medição

`test/integracao/chat-medicoes.test.ts` (pulado no `pnpm test`, ligado com
`MEDIR_CHAT=1`): o build da API como processo único, N pessoas fictícias
fazendo polling a 2 s e 8 s, pulso a 30 s e envios; tempos (p50, p95, p99),
erros, CPU e memória do processo. Resultado na §12.

---

## 8. Contratos Zod

`packages/shared/src/chat/` (exportado como o namespace `Chat` de
`@unificar/shared`): `mensagens.ts` (os textos do PHP e os novos),
`contratos.ts` (entradas e respostas das rotas da §3.1). O servidor devolve
camelCase, datas no formato do banco (`AAAA-MM-DD hh:mm:ss`, -03:00) e
nunca HTML.

## 9. Schema Drizzle

`packages/db/src/schema/chat.ts`: `chat_presence`, `chat_channel_categories`,
`chat_channels`, `chat_channel_members`, `chat_messages`,
`chat_message_reactions`, `chat_message_attachments`, `chat_mentions`,
`chat_custom_emojis`, `chat_channel_favorites` — escritas à mão e conferidas
contra o `information_schema` (colunas, tipos, nulidade, padrões, índices e
chaves estrangeiras) por `packages/db/test/schema-confere.test.ts`. Nenhuma
tabela nova: o chat não precisa de tabela só do Node (presença e
"digitando" vão para o Redis).

## 10. Colunas lidas e gravadas

Para o levantamento único de privilégios (etapa 11). Na etapa API as dez
tabelas entraram em `deploy/vps/mariadb/webapp-privilegios.txt` por TABELA,
com só as operações de cada uma, e as duas chaves `chat.*` entraram na
visão `unificar_webapp_configuracoes` (`webapp-visoes.sql`); com esses
GRANT, o fluxo inteiro do chat roda em `usuario-do-banco.test.ts` (§12.4).
**Na etapa deploy o recorte passou a ser por coluna**, levantado pelo
próprio MariaDB (§14.2); a tabela abaixo é o que a API faz, e a §14.2 diz o
que o banco recusa.

| Tabela                     | Lê                                                                                                                                   | Grava                                                                                                                                                                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chat_channels`            | todas menos `metadata` (não há)                                                                                                      | INSERT (`name`, `slug`, `description`, `type`, `created_by`, `is_archived`, `category_id`); UPDATE de `name`, `description`, `topic`, `category_id`, `is_archived`, `is_readonly`, `retention_days`, `slow_mode_seconds`, `max_pinned`, `allow_threads` |
| `chat_channel_members`     | `id`, `channel_id`, `user_id`, `role`, `last_read_message_id`, `joined_at`                                                           | INSERT IGNORE, DELETE, UPDATE `last_read_message_id`                                                                                                                                                                                                    |
| `chat_messages`            | todas menos `reaction_count` e `metadata`                                                                                            | INSERT; UPDATE `content`, `is_edited`, `edited_at`, `is_pinned`, `pinned_by`, `pinned_at`, `reply_count`, `reaction_count`, `updated_at`, `deleted_at`; DELETE (retenção)                                                                               |
| `chat_message_reactions`   | `message_id`, `user_id`, `emoji`, `id`                                                                                               | INSERT IGNORE, DELETE                                                                                                                                                                                                                                   |
| `chat_message_attachments` | todas menos `user_id` e `created_at`                                                                                                 | INSERT, DELETE                                                                                                                                                                                                                                          |
| `chat_mentions`            | `message_id`, `user_id` (exclusão)                                                                                                   | INSERT                                                                                                                                                                                                                                                  |
| `chat_channel_categories`  | `id`, `name`, `order_num`                                                                                                            | INSERT (`name`, `order_num`, `created_by`, `created_at`), UPDATE, DELETE                                                                                                                                                                                |
| `chat_custom_emojis`       | `id`, `name`, `image_path`, `created_by`, `created_at`                                                                               | INSERT, DELETE                                                                                                                                                                                                                                          |
| `chat_channel_favorites`   | `id`, `channel_id`, `user_id`                                                                                                        | INSERT IGNORE, DELETE                                                                                                                                                                                                                                   |
| `chat_presence`            | — (a presença lida vem do Redis, XC8)                                                                                                | INSERT ... ON DUPLICATE KEY UPDATE `status`, `last_seen_at`                                                                                                                                                                                             |
| `users`                    | `id`, `name`, `username` (só na comparação da menção), `email` (só no filtro da pesquisa), `avatar`, `job_title`, `sector`, `active` | —                                                                                                                                                                                                                                                       |
| `notifications`            | `id`, `module`, `link`, `created_at` (só para achar as do chat a apagar, §16)                                                        | INSERT pelo `notificar()`; DELETE por `id` (avisos da mensagem excluída; os vencidos na retenção)                                                                                                                                                       |
| `audit_log`                | —                                                                                                                                    | INSERT pela auditoria do contexto                                                                                                                                                                                                                       |
| `settings`                 | `chat.delete_window_seconds`, `chat.moderator_bypass_delete_window`, `cron.executor`                                                 | as duas chaves `chat.*` (pela visão de configurações em produção); o registro da rotina                                                                                                                                                                 |

## 11. Pendências e encaixes

- **P1 — Fragmento dos links (núcleo). Resolvida na integração (§15.4).**
  O `destinoDoLink` (`apps/api/src/nucleo/tradutor.ts`) descartava o
  `#msg-N`: um link de menção abria o canal sem ir à mensagem (o caso CHAT-08
  do roteiro). Agora o mapa de cada módulo pode devolver um fragmento, que o
  núcleo só acrescenta se for seguro.
- **P2 — Etapa 11 (virada):** a rota pública de `/index.php` usa o
  `pedidoDoChatJsAntigo` (§3.5) e precisa levar `index.php?m=auth&a=login`
  à entrada do app (o tradutor do núcleo não mapeia `m=auth&a=login`);
  ligar o timer `unificar-tarefa@chat-retencao` (`TAREFAS_NODE=1`);
  `uploads/chat/attachments` e `uploads/chat/emojis` no `ReadWritePaths` da
  unit da API e no modo "sem PHP" do `permissoes.sh` (§14.5). Feitos na
  etapa deploy (§14): o `location /app/api/chat/` do Nginx (11m no anexo,
  1m no resto), o recorte por coluna dos GRANT e o complemento da unit da
  retenção com o `ReadWritePaths` só de `uploads/chat/attachments`.
- **P3 — Telas:** feito na etapa das telas (§13): o `semTelas` saiu do
  `modulo.ts` e os requisitos da tela (CH27, CH34, D3, XC8, XC11) estão nas
  telas e no e2e. Os casos do roteiro dos testadores reescritos para o app
  ficam para a integração (§13.5).

---

## 12. Estado no servidor (etapa API)

Etapa API concluída em 22/12/2026. O módulo foi registrado em
`apps/api/src/modulos/index.ts` com `semTelas: true` (núcleo, §12.2): as
rotas da API, a rotina e os privilégios valiam, mas "Comunicação" ficava fora
do topo, do menu e do Início, e o tradutor não levava os endereços antigos do
chat a telas que ainda não existiam. A etapa das telas tirou a marca (§13);
o campo `semTelas` continua no núcleo para um próximo módulo.

### 12.1 Requisitos

"Servidor" = feito e testado na API; "tela" = o servidor entrega o que a
tela precisa e a regra é da etapa das telas.

| Requisito  | Estado                          | Onde e como foi conferido                                                                                                                                                                                 |
| ---------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CH1        | servidor                        | `config.perm` em toda rota; matriz de acesso (401, 403, CSRF) de cada rota em `chat-rotas.test.ts`                                                                                                        |
| CH2        | servidor                        | `menuDoChat` (`modulo.ts`); fora do `/me` até as telas (`semTelas`, §12.2)                                                                                                                                |
| CH3        | servidor                        | `membroOu403`, `ehMembro` nas gravações; testes de não membro (envio, reação, anexo, thread, favorito)                                                                                                    |
| CH4        | servidor                        | tradutor: descontinuadas, `login`, `auth` → `/chat`; `profile` → `/perfil` (junção, §19.9; `chat-enderecos.test.ts`, `nucleo-tradutor.test.ts`)                                                           |
| CH5        | servidor                        | `canaisDaPessoa`; diferencial de leitura contra `Channel::userChannels` nas duas cópias                                                                                                                   |
| CH6        | servidor                        | `canaisPublicos`; diferencial contra `publicChannelsFor`                                                                                                                                                  |
| CH7        | servidor                        | `criarCanal`; diferencial (gesto `store`) e integração (slug, membros, auditoria)                                                                                                                         |
| CH8, CH9   | servidor                        | `editarCanal`, `configurarCanal`; diferencial (`update`, `updateSettings`)                                                                                                                                |
| CH10       | servidor                        | `arquivarCanal`; diferencial (`archive`); geral e direta recusados                                                                                                                                        |
| CH11       | servidor                        | `adicionarMembro`, `removerMembro`, `podeGerirMembros`; diferencial e integração (privado exige ser membro)                                                                                               |
| CH12       | servidor + tela                 | `POST /canais/:id/entrar`; abrir canal público sem participar → 403 `podeEntrar: true` (a tela chama a entrada)                                                                                           |
| CH13       | servidor                        | `sairDoCanal`; diferencial (`leave`)                                                                                                                                                                      |
| CH14       | servidor                        | `abrirDireta`; diferencial (`direct` por POST); corrida em `chat-rotas.test.ts`                                                                                                                           |
| CH15, CH16 | servidor                        | diferencial (`toggleFavorite`, `markChannelRead`)                                                                                                                                                         |
| CH17       | servidor                        | `conferirCanalDoEnvio`, `conferirConteudo`, `gravarMensagem`; diferencial (envio, thread, resposta da resposta, só anexo) e integração (somente leitura, modo lento, threads desligadas, corte de 10 000) |
| CH18, CH19 | servidor                        | `GET /canais/:id/mensagens` (com `desde`, XC6) e `/anteriores`; integração                                                                                                                                |
| CH20       | servidor                        | `editarMensagem`; diferencial (`editMessage`, com D6)                                                                                                                                                     |
| CH21       | servidor                        | `excluirMensagem`; diferencial (`deleteMessage`, com D4 e XC5) e integração (janela, moderador, exceção, janela 0)                                                                                        |
| CH22       | servidor                        | `emojiDaReacaoValido` (diferencial de regras com as regex do próprio PHP), `alternarReacao` (diferencial `toggleReaction`)                                                                                |
| CH23       | servidor                        | `alternarFixada`, `mensagensFixadas`; diferencial (`pinMessage`) e leitura de fixadas                                                                                                                     |
| CH24       | servidor                        | `respostasDaThread`; diferencial de leitura contra `threadReplies`                                                                                                                                        |
| CH25       | servidor                        | `tokensDeMencao` (diferencial de regras) e `processarMencoes` (diferencial e integração: homônimo, `@todos`, `@aqui`)                                                                                     |
| CH26       | servidor                        | avisos `dm`, `thread`, `mention`, `channel` pelo `notificar()`; diferencial linha a linha de `notifications`                                                                                              |
| CH27       | tela                            | o servidor devolve o texto como gravado e nunca HTML                                                                                                                                                      |
| CH28       | servidor                        | `POST /canais/:id/mensagens/anexo` (perfil `chat`); diferencial (só anexo) e integração (tipo, extensão, tetos)                                                                                           |
| CH29       | servidor                        | `GET /anexos/:id`; integração (membro, não membro, excluída)                                                                                                                                              |
| CH30, CH31 | servidor                        | `PresencaChat.escolher` e `tocar`; diferencial (`userStatus`, `chat_presence`)                                                                                                                            |
| CH32       | servidor                        | `GET /pulso`; integração                                                                                                                                                                                  |
| CH33       | servidor                        | `POST /canais/:id/digitando` e o polling; integração                                                                                                                                                      |
| CH34       | tela                            | `INTERVALOS_CHAT` nos contratos                                                                                                                                                                           |
| CH35, CH36 | servidor                        | `GET /busca`, `GET /usuarios`; diferencial de leitura contra `Message::search` e `User::search`                                                                                                           |
| CH37       | servidor                        | `GET /emojis`                                                                                                                                                                                             |
| CH38       | servidor                        | `rotasConfiguracao.ts`; diferencial (`saveCategory`, `deleteCategory`)                                                                                                                                    |
| CH39       | servidor                        | emojis com `nomeDoEmoji` (diferencial de regras) e teto D5 (integração)                                                                                                                                   |
| CH40       | servidor                        | diferencial (`saveSettings`)                                                                                                                                                                              |
| CH41, CH43 | servidor                        | `chat-retencao` (`retencao.ts`); diferencial (o PHP lê coerente depois da rotina) e comando (`chat-tarefas.test.ts`)                                                                                      |
| CH42       | servidor                        | auditoria sem `details` nas mensagens (diferencial e integração)                                                                                                                                          |
| CH44       | tela                            | —                                                                                                                                                                                                         |
| CH45       | servidor                        | `enderecosAntigosDoChat`; corpus e sorteio (`chat-enderecos.test.ts`); o tradutor só o consulta sem o `semTelas`                                                                                          |
| CH46       | servidor (a rota é da etapa 11) | `pedidoDoChatJsAntigo` e `respostaAoJsAntigo`                                                                                                                                                             |
| CH47       | servidor                        | medição (§12.3)                                                                                                                                                                                           |
| CH48       | servidor                        | módulo desativado → 404 (integração)                                                                                                                                                                      |

### 12.2 Decisões da construção

- **Transação com o aviso dentro.** O envio grava mensagem, `reply_count`,
  anexo, leitura, menções e avisos numa transação só (o `notificar()` recebe
  a transação); um impasse do InnoDB (dois cliques na mesma reação, duas
  respostas na mesma thread) repete a transação inteira até 5 vezes
  (`comRetentativa`).
- **Conversa direta na conexão da trava.** A procura e a criação depois do
  `GET_LOCK` rodam na mesma conexão da trava: com a trava numa conexão e as
  consultas em outras, vinte pedidos simultâneos esgotavam o pool de dez e
  esperavam o tempo da trava (achado do teste de corrida).
- **Abrir canal não entra sozinho.** O `GET /canais/:id` de um canal público
  de que a pessoa não participa responde 403 com `podeEntrar`; a entrada é o
  `POST /entrar` (GET sem efeito colateral). A tela faz os dois, e o
  diferencial confere o mesmo resultado do `action=channel` do PHP.
- **Mesmo gesto nos diferenciais.** Ações do PHP que redirecionam para a
  página do chat (criar, entrar, conversa direta, editar, sair, arquivar)
  abrem a lista e o canal no PHP; o lado do app faz o mesmo que a tela fará
  depois da ação (`GET /canais` e `GET /canais/:id`), e só assim as leituras,
  a entrada nos gerais e a presença batem.
- **O `\s` e o `\w` do PHP.** O PHP liga o PCRE2_UCP com o `/u`: o `\s` da
  validação do emoji é o `\h`+`\v` do Unicode (com U+0085 e U+180E, sem
  U+FEFF) e o `\w` da menção é `[\p{L}\p{N}_]` no PCRE2 10.42 (o PHP 8.3
  local) e `[\p{L}\p{N}\p{Mn}\p{Pc}]` no 10.43 ou mais novo (o PHP 8.4 da
  produção). O diferencial de regras achou as duas diferenças (NBSP aceito
  no emoji; menção depois de letra acentuada) e o porte usa as classes do
  PHP 8.4 (fid1-01, §16): o diferencial lê o `PCRE_VERSION` do PHP que roda
  e, no 10.42, tira da comparação só as entradas com marca combinante ou
  pontuação conectora logo antes do `@`.
- **Fragmento dos links.** O link gravado continua
  `...channel_id=N#msg-M` (formato antigo); o tradutor do núcleo descartava
  o fragmento (P1, resolvida na integração, §15.4).
- **Timer da retenção.** `deploy/vps/systemd/unificar-tarefa@chat-retencao.timer`
  (instalado desligado, como os do núcleo; o `implantacao.test.ts` exige um
  timer por tarefa). O complemento com o `ReadWritePaths` de
  `uploads/chat/attachments` fica para a etapa 11 (P2).
- **Módulo sem telas (núcleo).** Registrar o módulo punha "Comunicação" no
  topo e no Início com links para telas inexistentes (o e2e `shell.spec.ts`
  confere a regra do §6, item 2, da migração total). O `defineModule` ganhou
  o campo opcional `semTelas`: o `/me` pula o módulo (as chaves continuam em
  `permissoes`) e o `traduzirEnderecoAntigo` devolve nada para ele.
  Conferido em `chat-rotas.test.ts` e `chat-enderecos.test.ts`; o mapa do
  chat é testado como ficará com as telas.
- **Privilégios do banco.** Registrar o módulo pôs as dez tabelas no schema
  Drizzle, e o `usuario-do-banco.test.ts` exige cada uma na lista de
  privilégios do Node: entraram por tabela, com só as operações do código
  (nenhum DELETE em canais; menções só INSERT), e as duas chaves da aba
  "Mensagens" na visão de configurações, que as recusaria (CHECK OPTION)
  com `DB_CONFIGURACOES_PELA_VISAO=1`.

### 12.3 Medição do polling (D2)

`test/integracao/chat-medicoes.test.ts`, build da API como processo único
(`dist/index.js`), pessoas fictícias em canais de 30 com 200 mensagens cada,
70% com a aba visível (polling a 2 s) e 30% em segundo plano (8 s), pulso a
30 s, "digitando" e envio em 2% dos ciclos visíveis, 60 s de carga, na
máquina de desenvolvimento (4 CPUs divididas com outras frentes, carga 3 a 4
durante a medição; as consultas do MariaDB são o contador global):

| Pessoas | Pedidos/s | Erros | CPU da API | RSS máx. | Polling p50 / p95 / p99 | Consultas do banco/s |
| ------: | --------: | ----: | ---------: | -------: | ----------------------- | -------------------: |
|     300 |       113 |     0 |        37% |  279 MiB | 20,5 / 88 / 494 ms      |                1 202 |
|     600 |       222 |     0 |        61% |  321 MiB | 24,1 / 192 / 1 333 ms   |                2 351 |

O processo único aguenta o polling com os intervalos do PHP: com 300
pessoas usa um terço de um núcleo e responde 95% dos pedidos em menos de
90 ms; com 600, dois terços, sem erro. O p99 alto vem das pausas de coleta e
da máquina dividida. **Polling mantido; nenhuma proposta de SSE.** Se o
número de pessoas com o chat aberto ao mesmo tempo passar de ~600, refazer a
medição no VPS de testes antes de pensar em SSE.

### 12.4 Testes desta etapa

- `test/diferencial/chat-regras.test.ts` (6 testes, corpus + 300 sorteados):
  saneamento, corte, slug, janela, emoji, menção, nome do emoji.
- `test/diferencial/chat-fluxos.test.ts` (21 testes): 31 gestos no PHP
  (127.0.0.1:9102) e no app, comparados linha a linha a cada passo; leituras
  nos dois sentidos (9 consultas, 4 pessoas, 2 cópias); rotina de retenção.
- `test/integracao/chat-rotas.test.ts` (74 testes): matriz de acesso de 43
  rotas, regras de canal, mensagens, menções, presença, anexos, busca,
  configuração, tetos e LGPD no log.
- `test/integracao/chat-tarefas.test.ts` (3 testes) e
  `test/unidade/chat-enderecos.test.ts` (35 testes).
- `packages/db/test/schema-confere.test.ts`: as dez tabelas do chat.
- `test/integracao/usuario-do-banco.test.ts`: o chat inteiro (canais,
  membros, mensagens, thread, menção, reação, fixar, anexo, exclusão,
  conversa direta, presença, busca, emojis, categorias, a janela de exclusão
  pela visão e a rotina de retenção) com SÓ os GRANT da lista.

### 12.5 Pendências desta etapa

- P1 (núcleo, não bloqueia; resolvida na integração, §15.4) e P2, P3 da §11.
- Os casos do roteiro dos testadores (`docs/roteiro-de-testes/chat.md`)
  reescritos para o app ficam para a etapa das telas; o PDC16 já está
  registrado.

---

## 13. Estado nas telas (etapa web)

Etapa das telas concluída em 23/12/2026. As telas moram em
`apps/web/src/paginas/chat/` (o chat, os canais, a conversa direta e a
busca) e `apps/web/src/paginas/admin/chat/` (a configuração na
Administração central); o visual é o `assets/chat/style.css` portado para
`apps/web/src/estilos/chat.css`, com o escopo `.chat-mod`. O conteúdo das
mensagens é desenhado como nós do React (`conteudo.tsx`): nada do texto vira
HTML. O `semTelas` saiu do `modulo.ts`: "Comunicação" está no topo, no
Início, no menu lateral e na Administração ("Configuração dos módulos"), e o
tradutor leva os endereços antigos do chat às telas.

### 13.1 Requisitos

"Web" = feito na tela e conferido no e2e (`apps/web/e2e/chat.spec.ts`, salvo
indicação); "servidor" = sem parte de tela além do que a etapa API entregou.

| Requisito        | Estado              | Onde e como foi conferido                                                                                                                                                  |
| ---------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CH1              | web                 | `useChat().pode` por chave; ação sem a chave não aparece e a API recusa (e2e "permissões": leitor, consulta, sem chave)                                                    |
| CH2              | web                 | menu lateral, topo, Início e Administração pelo `/me` (`chat-rotas.test.ts` "/me com as telas do chat"; e2e: o leitor só vê "Chat"; `shell.spec.ts`, `layouts.spec.ts`)    |
| CH3              | web                 | não membro não baixa anexo (e2e "anexos"); o leitor não envia (e2e "permissões")                                                                                           |
| CH4              | servidor            | o tradutor; endereço desconhecido dentro de `/chat` → "Página não encontrada no módulo Comunicação."                                                                       |
| CH5              | web                 | lista lateral: Favoritos, Canais (sem categoria e por categoria), Mensagens diretas, não lidas, filtro (e2e "reagir…", "configuração do módulo", "conversa direta")        |
| CH6              | web                 | `/chat/canais` com "Entrar" (e2e "canais")                                                                                                                                 |
| CH7              | web                 | `/chat/canais/novo`, privado com membro (e2e "canais")                                                                                                                     |
| CH8, CH9         | web                 | editar (tópico no cabeçalho, tipo travado) e configurações (somente leitura vale para quem não modera) (e2e "canais")                                                      |
| CH10             | web                 | "Arquivar" nas configurações, com confirmação (e2e "canais", a moderadora)                                                                                                 |
| CH11             | web                 | painel Membros (remover com confirmação) e janela "Convidar para o canal" (e2e "canais")                                                                                   |
| CH12             | web                 | abrir pelo endereço um canal público faz entrar (XC32; e2e "reagir…", a moderadora) e "Entrar" no Explorar (e2e "canais")                                                  |
| CH13             | web                 | "Sair do canal" no menu, com confirmação; o geral mostra "Canal geral: todos participam." (e2e "canais")                                                                   |
| CH14             | web                 | janela "Nova mensagem direta" e `/chat/direta/:usuarioId` sem duplicar (e2e "conversa direta")                                                                             |
| CH15             | web                 | estrela do cabeçalho; fica depois de recarregar (e2e "reagir…")                                                                                                            |
| CH16             | web                 | `POST /lido` ao abrir o canal, como o `markCurrentChannelRead` do `chat.js`; a lista zera o contador                                                                       |
| CH17             | web                 | compositor: Enter envia, Shift+Enter quebra linha, colar, anexo, aviso de somente leitura ou sem permissão, falha com "Reenviar" (e2e "conversa…", "canais", "permissões") |
| CH18             | web                 | polling com `depois` e `desde`, `recarregar` recarrega o canal (e2e "conversa…", "PDC19")                                                                                  |
| CH19             | web (e2e na §17)    | "Carregar mensagens anteriores" mantendo a posição da rolagem; precisa de mais de 50 raízes (§13.5) — só passou a funcionar na rodada 2 (web2-01)                          |
| CH20             | web                 | edição no lugar (Enter salva, Esc cancela), "(editada)" para todos (e2e "mensagem própria")                                                                                |
| CH21             | web                 | excluir com confirmação; o botão some quando a janela acaba (`exclusao` do `GET /canais/:id`) e a API recusa (e2e "mensagem própria")                                      |
| CH22             | web                 | seletor de emojis, contagem, quem reagiu, `aria-pressed` (e2e "reagir…")                                                                                                   |
| CH23             | web                 | "Fixar" só com `chat.moderate`, painel de fixadas, "Ir para a mensagem" destaca (e2e "reagir…")                                                                            |
| CH24             | web                 | painel Thread, resposta, "1 resposta" para todos (e2e "reagir…")                                                                                                           |
| CH25             | web                 | autocompletar (↑ ↓ Tab Enter Esc, `@canal`, `@here`), ids escolhidos (XC1), destaque da própria menção (e2e "conversa…")                                                   |
| CH26             | web                 | avisos no sino do núcleo, com o link para o canal: menção, thread, conversa direta, convite (e2e)                                                                          |
| CH27             | web                 | `conteudo.tsx`: linhas, "> ", links, menções, `:nome:`; HTML colado aparece como texto (e2e "conversa…", "reagir…", "configuração do módulo")                              |
| CH28             | web                 | clipe, arrastar e soltar, prévia com remover, só arquivo ou com texto (e2e "anexos")                                                                                       |
| CH29             | web                 | prévia da imagem pela API sob a CSP, cartão com o tamanho, download; quem não participa recebe recusa (e2e "anexos")                                                       |
| CH30, XC8        | web                 | seletor de status; "Não perturbe" fica depois de recarregar (`GET /status`) (e2e "status…")                                                                                |
| CH31             | servidor            | —                                                                                                                                                                          |
| CH32             | web (sem e2e)       | pulso a cada 30 s atualiza não lidas e presença na lista (canal desconhecido → relê a lista)                                                                               |
| CH33             | web                 | "digitando" renovado a cada 3 s com texto, parado 3 s depois (e2e "conversa…")                                                                                             |
| CH34             | web                 | `INTERVALOS_CHAT` (2 s visível, 8 s em segundo plano, 30 s de pulso), espera dobrada em falha seguida, para no 401                                                         |
| CH35             | web                 | `/chat/busca`: campo com foco, termo destacado, abre a mensagem destacada, voltar, nada encontrado (e2e "busca")                                                           |
| CH36, CH37       | web                 | pesquisa de pessoas (menção, direta, convite) e emojis personalizados no seletor (e2e)                                                                                     |
| CH38, CH39, CH40 | web                 | abas Categorias, Emojis (teto de 256 KB) e Mensagens; a consulta vê sem criar nem salvar (e2e "configuração do módulo", "permissões")                                      |
| CH41, CH42, CH43 | servidor            | —                                                                                                                                                                          |
| CH44, D3, XC12   | web                 | link externo é só link, com `noopener` (e2e "conversa…")                                                                                                                   |
| CH45             | servidor            | o tradutor vale agora que o `semTelas` saiu (`chat-enderecos.test.ts`)                                                                                                     |
| CH46             | servidor (etapa 11) | —                                                                                                                                                                          |
| CH47             | servidor            | medição (§12.3)                                                                                                                                                            |
| CH48             | web (sem e2e)       | `AreaDoChat`: "Módulo não encontrado ou desativado." (a API responde 404, integração)                                                                                      |
| XC11             | web                 | `enviarAoSair` (`api.ts`): `fetch` com `keepalive` e o cabeçalho CSRF no `pagehide` e ao sair da tela                                                                      |
| Celular, teclado | web                 | 390 px sem rolagem lateral, gaveta da lista (foco no "Fechar lista", Esc fecha), Esc no seletor, no menu e no painel, foco de volta ao botão (e2e "celular…", "status…")   |
| Console, CSP, SW | web                 | todo teste do `chat.spec.ts` vigia erros de console e recusas de CSP; o cache do service worker não guarda `/app/api` nem anexo (e2e "status…")                            |

### 13.2 Decisões da construção

- **Decisões do dono (§4) — padrão a confirmar pelo dono.** D2: polling com
  os intervalos do PHP, num lugar só (`INTERVALOS_CHAT` em
  `packages/shared/src/chat/contratos.ts`); SSE não foi proposto (§12.3).
  D3: link externo nunca vira imagem (`conteudo.tsx`, o único lugar que
  desenha o texto). D1 (retenção) é do servidor (§3.6).
- **Mensagem na hora.** A mensagem enviada entra na lista como pendente e
  vira a do servidor quando a resposta chega; falha fica com "Reenviar"; se
  o envio com anexo falha, o texto volta à caixa. O cursor do polling só
  anda com ids do servidor (XC25).
- **Abrir depois da primeira leitura da lista (XC32).** A tela espera a
  primeira leitura da lista nesta tela antes de abrir o canal: um canal fora
  dela é de quem ainda não participa (entra antes do `GET`), e a lista do
  cache pode não ter o canal ou a conversa que acabou de ser criada.
- **Duas rotas e um campo na API.** `GET /canais/formulario` e
  `GET /canais/:id/edicao` (§3.1) e o `exclusao` do `GET /canais/:id`, com
  testes em `chat-rotas.test.ts`.
- **CSP (núcleo).** O `img-src` ganhou as três origens de imagem do chat
  (`fontesDeImagemDoChat`, `anexos.ts`): `uploads/chat/emojis/` e
  `uploads/chat/avatars/` do PHP (públicos, servidos pelo Nginx) e a prévia
  dos anexos pela API (`/app/api/chat/anexos/`); nenhum `'self'` inteiro
  (`documentos-correcoes.test.ts`). _Junção com o principal (24/12/2026,
  §19.9): as duas pastas e o endereço dos emojis saem da base dos uploads
  (`UPLOADS_URL`, XA4 da etapa 4), não mais do `LEGACY_URL` direto._
- **Foco.** Ao abrir um canal o foco vai para a caixa de mensagem, como no
  PHP, menos em telas de toque (o teclado virtual cobriria a conversa); a
  busca abre com o foco no campo (o `autofocus` do PHP). Depois de uma
  navegação dentro do app, o Shell leva o foco ao título da tela (web-18).
- **Administração.** "Configuração dos módulos" (menu da Administração e
  cartões da Visão geral) vem de `paineisDosModulos` (`menus.ts`), na ordem
  dos módulos do `/me`; o painel do chat mostra só as abas que a pessoa
  alcança.
- **e2e da auditoria.** O `nucleo-auditoria.spec.ts` semeava linhas do
  módulo "chat" por ser um módulo sem tela que auditasse; com as telas, o
  e2e do chat grava auditoria e, rodando ao lado, mudaria a contagem. Passou
  a usar "planejamento" (`MODULO_AUDITORIA_E2E`, `apoio/nucleo.ts`); na
  junção com o principal, onde o Planejamento já audita, passou a "meu"
  (§19.9).
- **e2e com dois processos.** O arquivo novo mudou a ordem em que os
  arquivos caem nos dois processos do `--workers=2`, e apareceram choques
  que já existiam: o teste do módulo desativado da Intranet ao lado da
  interoperação (404), o "nenhum layout ativo" ao lado dos layouts, o cron do
  PHP de Documentos ao lado das notificações de Documentos e qualquer
  gravação de auditoria ao lado da atividade recente. Os arquivos que mudam
  o estado de todo o sistema ou leem o que todos gravam passaram ao projeto
  `estado-global` do `playwright.config.ts`, que roda depois dos outros, um
  de cada vez (`--no-deps` para rodar só um deles). Na junção com o
  principal ficam as faixas de lá (§19.9): o `estado-global` saiu. O teste da janela de
  exclusão espera 1,5 s depois de o botão sumir antes de pedir a exclusão à
  API: o servidor conta segundos inteiros.

### 13.3 Comparação com o PHP

O PHP (127.0.0.1:9103) e o app no mesmo banco fictício
(`scripts/ambiente-testes.php`), lado a lado no Chromium do Playwright, com
a mesma pessoa: o chat a 1280 px e a 390 px, o Explorar a 1280 e a 390, o
formulário de novo canal e a busca. Mesma disposição (lista à esquerda,
cabeçalho do canal, mensagens agrupadas por dia e por autor, compositor
embaixo, gaveta no celular), mesmos rótulos e mensagens. Diferenças vistas e
registradas: iniciais no lugar da foto (XC30), ícones de explorar e criar só
para quem pode (XC26) e o foco do campo da busca (corrigido no app). Nenhuma
rolagem lateral nas duas a 390 px; nenhum erro de console no app.

Conferência repetida na retomada da etapa (banco do `ambiente-testes.php`,
`teste.rh` no chat, no Explorar, no novo canal e na busca, e `admin` nas três
abas da configuração, a 1280 e a 390 px): mesma disposição e mesmos textos;
a lista de membros do novo canal sem o e-mail é a D7. O `<title>` de quatro
telas ainda diferia do PHP e foi alinhado: o Explorar passou a "Canais" (o
`pageTitle` do `ChannelController::browse`) e as abas da configuração ganharam
o "Administração — " que o painel central do PHP põe (como as de
Documentos).

### 13.4 Testes desta etapa

- `apps/web/e2e/chat.spec.ts` (12 testes, contas em `apoio/contas.ts`,
  limpeza e ajudas em `apoio/chat.ts`): conversa entre duas pessoas
  (digitando, Enter e Shift+Enter, colar, HTML literal, link sem imagem,
  menção e sino, reabrir); PDC19; editar e excluir com a janela; reagir,
  citar, thread, fixar e favoritar; anexos (CSP, tamanho, download só de
  quem participa); canais (explorar, entrar, sair, criar, editar, somente
  leitura, membros, convidar, arquivar); conversa direta; busca; permissões
  (leitor, consulta, sem chave, API); configuração do módulo (categorias,
  emoji com teto, prazo); celular a 390 px; status, teclado e service worker.
- `apps/api/test/integracao/chat-rotas.test.ts`: as duas rotas novas na
  matriz e num teste próprio, o `exclusao` e o `/me` com as telas.
- `apps/api/test/unidade/chat-enderecos.test.ts`: o tradutor sem o
  `semTelas`. `apps/api/test/integracao/documentos-correcoes.test.ts`: o
  `img-src` com as origens do chat.
- `apps/web/e2e/shell.spec.ts` e `layouts.spec.ts`: "Comunicação" no topo,
  no Início e na Administração.

### 13.5 Pendências desta etapa

- **Roteiro dos testadores** (`docs/roteiro-de-testes/chat.md`) reescrito
  para o app: na integração da etapa.
- **Foto das pessoas (XC30):** quando a etapa da conta definir como o app
  serve a foto do perfil (caminho e CSP), trocar as iniciais pela foto nos
  três lugares (`Mensagem.tsx`, `Paineis.tsx`, `ListaDeCanais.tsx`).
- **Sem e2e dedicado:** "Carregar mensagens anteriores" (CH19, precisa de
  mais de 50 raízes), o pulso de 30 s (CH32) e o módulo desativado (CH48);
  cobertos pela integração da API. (Rodada 2: o CH19 ganhou e2e, que
  mostrou que a lista não rolava e o botão era inalcançável — web2-01, §17.)
- **P1 (núcleo) continuava:** o link de menção do sino abria o canal sem
  destacar a mensagem (o tradutor descartava o `#msg-N`); a busca do app
  leva ao `#msg-N` e destaca. Resolvida na integração (§15.4).
- **e2e da auditoria:** quando todos os módulos tiverem telas que auditem,
  trocar o `MODULO_AUDITORIA_E2E` por um módulo só de teste.
- **web-12 de Documentos intermitente (fora desta etapa):** o
  `documentos-correcoes2.spec.ts` "web-12" falha em cerca de metade das
  rodadas, inclusive sozinho e com o service worker bloqueado: o
  `Formulario.tsx` de Documentos leva o foco ao estado do envio num
  `requestAnimationFrame` que pode rodar antes de o React desenhar o elemento
  (o `ref` ainda vazio). Não é do chat; fica com a frente que cuida das telas
  de Documentos.
- P2 (etapa 11) da §11.

---

## 14. Estado no deploy (etapa deploy)

Etapa deploy concluída em 23/12/2026. **Preparado, não ligado:** o
`cron.executor` continua `php`, o timer da retenção só é ativado com
`TAREFAS_NODE=1` e o chat que as pessoas usam continua sendo o do PHP. O
runbook é o `deploy/vps/README.md` §20 (Nginx, banco, tarefas agendadas,
diagnóstico, ensaio).

### 14.1 A retenção não deixa arquivo para trás

Achado desta etapa, no código do módulo (não no PHP): o `apagarSemErro`
engolia qualquer erro do `unlink`. Na caixa da unit (`ProtectSystem=strict`)
sem o `ReadWritePaths` da pasta, ou com a pasta ainda do usuário do PHP, o
`unlink` falha com `EROFS` ou `EACCES` — e a rotina apagava as linhas e
deixava os arquivos no disco, sem nada que os achasse depois (anexos de
mensagens que passaram do prazo continuariam guardados: o oposto do §10,
item 20). Agora (`retencao.ts`, `anexos.ts`):

- antes de qualquer mudança no banco, `pastaDosAnexos` confere que
  `UPLOADS_DIR/chat/attachments` é pasta e aceita apagar (`W_OK | X_OK`).
  Sem `UPLOADS_DIR`: `FalhaDaRetencao('SEM_PASTA')`. Sem gravação: a linha
  `tarefa=chat-retencao pasta_dos_anexos=sem_gravacao codigo=<errno>` e
  `FalhaDaRetencao('PASTA_SEM_GRAVACAO')`. Pasta ausente (nenhum anexo
  gravado ainda) segue; `--simular` não confere (só conta);
- `apagarArquivos` devolve `{ apagados, falhas }` (o que já não existia não
  conta como falha); com falha, as contagens no journal e
  `FalhaDaRetencao('ANEXOS_NAO_APAGADOS')`. **Desde a revisão (carga1-01,
  §16) os arquivos de cada lote são apagados antes do COMMIT do lote**: um
  arquivo que não sai desfaz o lote (as linhas voltam), e nada fica no disco
  sem linha; os lotes anteriores ficam (linhas e arquivos apagados juntos).
  SIGTERM/SIGINT (o `systemctl stop`, o `TimeoutStartSec`) param no fim do
  lote em andamento com `FalhaDaRetencao('INTERROMPIDA')`;
- o executor do núcleo escreve só o nome e o código
  (`tarefa=chat-retencao erro=RetencaoChat codigo=<código>`), sai com 1 (a
  unit fica em `failed` e o `OnFailure=` avisa) e o registro fica `falha`;
- o registro ganha `arquivosApagados` (os arquivos que saíram do disco).

Testes: `chat-tarefas.test.ts` (pasta sem gravação e `UPLOADS_DIR` vazio:
sai com erro antes de apagar qualquer linha; com a pasta certa, apaga) e o
passo 5 do `tarefas` do ensaio (§14.6), que prova os dois errnos de verdade
na imitação da caixa.

### 14.2 Privilégios por coluna, levantados pelo MariaDB

O mesmo método dos Documentos: o SQL que o módulo manda de verdade,
repetido com `PREPARE` por um usuário que só tem a lista (o MariaDB confere
os privilégios ao preparar, sem executar), e cada coluna tirada uma a uma.

- **Captura** (um `--require` que registra as sentenças `chat_` do `mysql2`,
  com o usuário e a origem): `chat-rotas.test.ts` (736), as do usuário
  restrito no `usuario-do-banco.test.ts` (196), `chat-tarefas.test.ts` (41)
  e o e2e do chat inteiro com a API ligada no usuário restrito
  (`E2E_API_DB_USER`, 1 135; os 12 testes do `chat.spec.ts` passaram assim).
- **Repetição:** 127 sentenças distintas; com só a lista, **12 recusas, todas
  do código de teste** (preparo e limpeza de fixture e conferências diretas
  no banco: `DELETE` em `chat_channels` e `chat_presence`, `INSERT` com
  `is_general` ou `created_at`, `SELECT` de `reaction_count`, de
  `chat_mentions` e de `status` por `user_id`, e o `details` da auditoria).
- **Mínimo:** as 85 sentenças do app (as do usuário restrito e as de origem
  no módulo) passam com a lista inteira, e **cada coluna e cada DELETE da
  lista faz falta a pelo menos uma**. O primeiro recorte tinha
  `SELECT(user_id)` em `chat_presence` (sobrava: saiu) e não tinha
  `SELECT(status, last_seen_at)`, que o `INSERT ... ON DUPLICATE KEY UPDATE
status = VALUES(status)` / `last_seen_at = NOW()` pede (regra do MariaDB:
  o UPDATE lê as colunas que reescreve).
- **Estático:** os 85 textos SQL do código do módulo (com os fragmentos
  dinâmicos trocados por valores) também preparam sem recusa — cobre os
  caminhos que os testes não percorrem.

O que fica de fora (o banco recusa):

| Tabela                                             | Fora                                                                                                                |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `chat_channels`                                    | DELETE (canal só arquiva); trocar `slug`, `type`, `created_by`, `is_general` ou as datas; INSERT dos padrões        |
| `chat_channel_members`                             | UPDATE de papel ou canal (só `last_read_message_id`); `notifications`                                               |
| `chat_messages`                                    | trocar `channel_id`, `user_id`, `parent_id`, `type` ou `created_at`; ler ou gravar `metadata`; ler `reaction_count` |
| `chat_message_reactions`, `chat_channel_favorites` | UPDATE; `created_at` na leitura                                                                                     |
| `chat_message_attachments`                         | UPDATE (repontar o arquivo de um anexo); ler `user_id` e `created_at`                                               |
| `chat_mentions`                                    | ler `type` ou `team_id`; UPDATE; DELETE (o `ON DELETE CASCADE` não pede privilégio)                                 |
| `chat_channel_categories`                          | `is_collapsed`; ler `created_by`, `created_at`                                                                      |
| `chat_custom_emojis`                               | UPDATE                                                                                                              |
| `chat_presence`                                    | `status_text`, `status_emoji`, `timezone`; ler `user_id`; DELETE                                                    |
| tabelas do PHP fora do schema (`chat_polls`, ...)  | tudo                                                                                                                |

O `usuario-do-banco.test.ts` ganhou o teste da forma da lista (por coluna;
sem DELETE onde não há exclusão física; sem reescrever autor, canal ou
data; exatamente as dez tabelas) e, no fluxo do chat, as recusas
(`ER_COLUMNACCESS_DENIED_ERROR` e `ER_TABLEACCESS_DENIED_ERROR`).

### 14.3 Nginx: limites de corpo do chat

`location /app/api/chat/` dentro do `/app/` (prefixo comum, para as
negações de oculto e de `.map` continuarem valendo): **11 MB** só no
`POST /app/api/chat/canais/<id>/mensagens/anexo` (o `PERFIL_CHAT.tetos.pedido`
da API: 10 MB de arquivo mais o multipart) e **1 MB** no resto, inclusive o
envio de emoji (`PERFIL_EMOJI` cabe em 1 MB). Acima de 11 MB, o
`@unificar_chat_grande` responde o mesmo 413 em JSON que o Node daria
(`Chat.MENSAGENS_CHAT.envioGrande`), com HSTS e `no-store`.
`/uploads/chat/attachments` continua negado (`location ^~ /uploads/chat/`
do `unificar.conf`, sem exceção para `attachments`). O
`implantacao.test.ts` confere tudo isso contra as rotas registradas da API
(nenhuma rota de envio nova fora da regra, nenhuma rota do chat acima de
1 MB, o texto do 413 igual dos dois lados), e o `smoke-test.sh --app`
confere de fora (`/app/chat` com o shell; 401 em JSON sem sessão nas rotas
da API; 413 acima de 11 MB no anexo; 2 MB no anexo chegam ao Node; 2 MB no
resto, 413; `/uploads/chat/attachments/` negado).

### 14.4 A tarefa agendada e a caixa

- `unificar-tarefa@chat-retencao.timer`: 03:40 (+ até 5 min),
  `Persistent=true` — depois do backup (02:40 + até 15 min), antes da
  limpeza (04:20). Instalado e **desligado** (só `TAREFAS_NODE=1` ativa).
- `unificar-tarefa@chat-retencao.service.d/anexos.conf` (renderizado pelo
  `provisionar.sh` com `webapp_chat_escrita`, do `UPLOADS_DIR` do
  `webapp.env`, caminho conferido): `After=unificar-backup.service` (só
  ordena) e `ReadWritePaths=-<UPLOADS_DIR>/chat/attachments` — **só** a pasta
  dos anexos, nem os emojis nem os avatares. A unit modelo continua sem
  `ReadWritePaths`.
- O `smoke-test.sh --tarefas` confere o complemento (só a pasta dos anexos)
  e a unit modelo sem gravação; o `implantacao.test.ts` confere o modelo do
  complemento e o `webapp_chat_escrita` (caminho com barra no fim, vazio,
  relativo, `..`, `/`).

### 14.5 Pastas do chat até a etapa 11

Sem grupo compartilhado com o PHP (plano §4.5): `uploads/chat/attachments`
(0750) e `uploads/chat/emojis` continuam do usuário do PHP, e o Node não lê
nem grava nelas (o ensaio confere esse isolamento). A unit da API não ganhou
`uploads/chat/*` no `ReadWritePaths` nesta etapa (plano §6, item 15: "No D").
Consequências até o modo "sem PHP" do `permissoes.sh` (etapa 11):

- no VPS de testes, enviar ou baixar anexo e enviar emoji pelo `/app/chat`
  falham (sem gravação); o texto, as reações, os canais e a configuração
  funcionam;
- a retenção, se ligada antes, sai com 1 todo dia sem apagar nada (§14.1);
- contra o ensaio (`E2E_URL`), o `chat.spec.ts` pula os dois testes que
  gravam em `uploads/chat/` (anexos e emoji), e o do service worker manda a
  mensagem sem anexo; o teste da configuração foi dividido para as
  categorias e o prazo de exclusão continuarem rodando lá.

Na etapa 11: dono das duas pastas passa ao usuário do Node (modo "sem PHP"),
a unit da API ganha as duas no `ReadWritePaths`, o isolamento do ensaio
troca de lado e os desvios por `EXTERNO` do `chat.spec.ts` saem.

### 14.6 Ensaio local

Roteiro pelo `locks/ensaio.sh`: `subir --recriar-banco`, `validar`,
`webapp`, `smoke-test.sh --app` (com as conferências do chat), o
`chat.spec.ts` contra o ensaio (Nginx, Node na caixa, usuário de banco de
produção), `tarefas`, `parar`, `limpar`. O passo 5 do `tarefas`
(`tarefas_chat`) prova, com mensagens e arquivos fictícios (um canal com
prazo de 7 dias, uma mensagem vencida com anexo, uma recente, uma excluída
com texto e anexo, e um arquivo de controle em `uploads/chat/emojis`):

| Passo                                                 | Resultado esperado                                                                                                                                                                     |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| complemento                                           | `ReadWritePaths=-<raiz>/uploads/chat/attachments` e nenhuma outra pasta                                                                                                                |
| a. executor `php`                                     | sai com 0, "executor é o PHP", nada apagado                                                                                                                                            |
| b. executor `node`, pasta do PHP (0750)               | sai com 1, `codigo=EACCES`, `erro=RetencaoChat codigo=PASTA_SEM_GRAVACAO`, nada apagado, registro `falha`                                                                              |
| c. pasta do Node (sem PHP imitado), sem o complemento | sai com 1, `codigo=EROFS`, nada apagado                                                                                                                                                |
| d. com os dois                                        | vencida e os 2 anexos (linha e arquivo) apagados, texto da excluída limpo, recente e controle intactos; registro `ok` com `arquivosApagados: 2`; journal sem texto nem nome de arquivo |
| e. `permissoes.sh`                                    | a pasta volta ao PHP (`unificar:unificar 0750`)                                                                                                                                        |

### 14.7 Decisões do dono nesta etapa (padrão a confirmar pelo dono)

- **D1 — Retenção (§10, item 20):** rotina diária às 03:40, depois do backup
  da noite (um prazo curto demais posto por engano num canal é recuperável
  pelo backup da mesma noite); apaga os anexos (linha e arquivo) das
  mensagens vencidas e das excluídas, e o texto das excluídas; auditoria,
  registro e journal só com ids e contagens, nada do conteúdo. Trocar a
  hora: `AGENDA_RETENCAO` (`retencao.ts`) e o `OnCalendar` do timer (o
  `implantacao.test.ts` exige os dois iguais).
- **D2 — Polling 2 s / 8 s / 30 s:** mantido (medido, §12.3). Nada no Nginx
  para conexões longas (sem SSE nem WebSocket); o polling passa pelos
  limites comuns de `/app/` e pelo 1 MB do chat.
- **D3 — Imagem externa só como link:** a CSP do app continua sem origem
  externa em `img-src`; nada a configurar no Nginx.

### 14.8 Testes desta etapa

- `test/integracao/usuario-do-banco.test.ts`: a forma da lista do chat e as
  recusas por coluna e por tabela no fluxo do chat.
- `test/integracao/chat-tarefas.test.ts`: a retenção sai com erro antes de
  apagar qualquer linha sem pasta gravável ou sem `UPLOADS_DIR`; conta
  `arquivosApagados`.
- `test/unidade/implantacao.test.ts`: o complemento da retenção, o
  `webapp_chat_escrita` e o Nginx × API do chat (11 MB, 1 MB, rotas de
  envio, texto do 413, negação de `/uploads/chat/`).
- `deploy/vps/smoke-test.sh --app` e `--tarefas`; o `tarefas_chat` do
  ensaio (§14.6); o `chat.spec.ts` contra o ensaio.

### 14.9 Pendências desta etapa

- **Etapa 11 (virada):** §14.5 (dono das pastas, `ReadWritePaths` da unit
  da API, os desvios por `EXTERNO` do e2e); ligar o timer (`TAREFAS_NODE=1`) só depois
  do modo "sem PHP"; P2 da §11 (rota pública do `index.php`).
- **Arquivo que não sai depois das linhas** (`ANEXOS_NAO_APAGADOS`):
  resolvido na revisão (carga1-01, §16): o lote só confirma depois de
  apagar os arquivos; o que não sai desfaz o lote e fica com a linha. Os
  arquivos órfãos de antes (de rodadas anteriores à correção, ou do PHP)
  continuam sem comando que os liste; proposta mantida: incluir
  `uploads/chat/attachments` numa conferência de órfãos na etapa 11.
- P1 (núcleo): resolvida na integração (§15.4).

---

## 15. Integração e estado final

Etapa Integrar concluída em 23/12/2026, no banco `unificar_chat10_int` (e
cópias com esse prefixo), com a API do ambiente em 4103. Tudo o que esta
etapa mudou tem teste de regressão; o que ela só achou e não mudou está em
§15.8.

### 15.1 Rodada limpa

Pelo `pesado.sh` da máquina, do zero: `node_modules` e `dist` apagados em
todo o `webapp/`, banco recriado, `pnpm install --frozen-lockfile
--offline`, `pnpm typecheck`, `pnpm test`, `pnpm e2e --workers=2`,
`pnpm verificar:permkeys` e `pnpm lint`.

| Passo                                                         | Resultado                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| limpeza                                                       | nenhum `node_modules` e nenhum `dist` sobraram em `webapp/`                                                                                                                                                                                                                 |
| `banco-local.php unificar_chat10_int --recriar`               | código 0                                                                                                                                                                                                                                                                    |
| `pnpm install --frozen-lockfile --offline`                    | código 0                                                                                                                                                                                                                                                                    |
| `pnpm typecheck`                                              | código 0 (35 s)                                                                                                                                                                                                                                                             |
| `pnpm test` (banco `unificar_chat10_int`)                     | shared 75, db 114 e documentos 82 passaram; api 1 239 passaram, 10 pulados e 7 falharam, todos em `medir-documentos.test.ts`, que recusa banco sem um segmento de teste no nome ("não parece de teste"), sem relação com o chat — como na etapa 5                           |
| `pnpm test` (banco `unificar_chat10_test`)                    | os 7 do `medir-documentos.test.ts` passaram; api 1 245 passaram, 10 pulados e 1 falhou: `intranet-pdf.test.ts` "rede bloqueada" (uma isca de rede contada na rodada seguinte; tinha passado na primeira rodada e passou 3 vezes seguidas sozinho)                           |
| `pnpm test` (banco `unificar_chat10_test`, de novo)           | **tudo verde**: shared 75, db 114, documentos 82 e api 1 246 passaram (10 pulados, as medições que só rodam quando pedidas), código 0                                                                                                                                       |
| `pnpm e2e --workers=2` (`E2E_PORT=4103`, `E2E_PHP_PORT=9104`) | 159 passaram e 1 falhou: o web-12 de Documentos (o foco no estado do envio), instável e de outra frente; repetido sozinho 3 vezes (`--repeat-each=3`), passou nas 3. Os 13 testes do chat (`chat.spec.ts`) passaram, inclusive o do sino que chega à mensagem pelo `#msg-N` |
| `pnpm verificar:permkeys`                                     | código 0                                                                                                                                                                                                                                                                    |
| `pnpm lint`                                                   | código 0                                                                                                                                                                                                                                                                    |

### 15.2 Rotina de retenção contra o cron do PHP (banco semeado)

`test/diferencial/chat-retencao-semeado.test.ts`: o banco semeado pelo
`scripts/ambiente-testes.php` (os canais e mensagens fictícios dos
testadores) em duas cópias, com bordas acrescentadas sobre o semeado: canal
com prazo de 30 dias (raízes vencidas com e sem resposta recente, respostas
antigas, excluída com anexo, reação, menção, favorito, vencida e não vencida
a cinco minutos do prazo, uma raiz com 1 200 respostas e outra com 600
respostas antigas, para passar dos lotes de 500), canal arquivado com prazo
de 7 dias, canal sem prazo com excluídas e conversa direta com prazo 0. O
esperado é calculado à parte, em SQL.

- **Lado PHP:** o `php cron.php` inteiro (núcleo, documentos, RH,
  manutenção), com uma configuração temporária e um `sendmail` que só
  captura. Nada do chat muda (o PHP não tem rotina do chat, PDC8), nenhuma
  linha nova em `notifications`, `mail_queue` ou `audit_log` do módulo chat,
  e os arquivos ficam.
- **Lado Node:** `node dist/tarefas.js chat-retencao` com `cron.executor =
node`. Saem exatamente as linhas esperadas (ids apagados e alterados,
  `reply_count` descontado das raízes que ficam), o `CHECKSUM TABLE` de
  todas as outras tabelas é o mesmo, `settings` só ganha o registro da
  rotina, os arquivos dos anexos saem, o registro tem só contagens e a saída
  não tem texto de mensagem nem nome de arquivo.
- **Troca de executor no meio:** com `cron.executor = php` o comando do Node
  não faz nada; o cron do PHP roda; o Node passa a cumprir; uma segunda
  rodada não acha mais nada; com a trava ocupada por outra execução, sai sem
  tocar em nada; voltando ao PHP, nada muda. Nenhuma notificação e nenhum
  e-mail em dobro (o chat não manda nenhum dos dois).
- **Mutação conferida:** trocar a condição das excluídas na rotina faz o
  teste falhar.

4 testes, 31 s. A rotina está no agendador da etapa deploy
(`unificar-tarefa@chat-retencao.timer`, 03:40, §14.4), desligado até a
etapa 11.

### 15.3 Roteiro dos testadores no ambiente de testes

[`roteiro-chat.md`](roteiro-chat.md): os casos CHAT-01 a CHAT-20 de
`docs/roteiro-de-testes/chat.md` reescritos para as telas do app, com os
mesmos códigos, e dois casos novos (CHAT-21, a exclusão leva o anexo; CHAT-22,
imagem de fora vira link). `apps/web/e2e-ambiente/chat.roteiro.ts` executa o
roteiro passo a passo, só por HTTP (o mesmo arquivo serve para o VPS de
testes), com as contas do ambiente (`teste.enfermagem`, `teste.ccih`,
`teste.rh`, `teste.qualidade`, `admin`, `teste.semacesso`, a Ana no primeiro
acesso e o Bruno), pela `playwright.ambiente.config.ts`:

```sh
pnpm --filter @unificar/web build && pnpm --filter @unificar/api build
php scripts/ambiente-testes.php --banco=<banco> --recriar
# a API com o banco do ambiente, por exemplo na porta 4103
cd apps/web && AMBIENTE_URL=http://127.0.0.1:4103 npx playwright test -c playwright.ambiente.config.ts e2e-ambiente/chat.roteiro.ts
```

Resultado, contra o build na porta 4103 e o banco do ambiente recém-zerado:
**20 testes (os 22 casos; CHAT-04 com CHAT-21 e CHAT-20 com CHAT-22) em
3,2 min, todos passaram**, com o log da API (`LOG_LEVEL=warn`) vazio. O
CHAT-08 falhava antes da correção do núcleo (§15.4): o sino abria o canal sem
ir à mensagem.

### 15.4 Endereços antigos: o fragmento `#msg-N` (núcleo)

Era a pendência P1 (§11) e bloqueava o CHAT-08 do roteiro ("clicar na
notificação leva à mensagem"): o link gravado pelo PHP é
`index.php?m=chat&page=chat&channel_id=N#msg-ID`, e o `destinoDoLink` do
núcleo descartava o fragmento. Correção no **núcleo**
(`apps/api/src/nucleo/tradutor.ts`), porque bloqueava a etapa:

- o mapa de endereços de cada módulo recebe o fragmento e pode devolvê-lo em
  `fragmento`; o núcleo só o acrescenta ao caminho se ele for
  `^[A-Za-z0-9_-]{1,64}$` (nada de `/`, `?`, `#`, `%` ou espaço);
- o mapa do chat (`enderecosAntigos.ts`) devolve o fragmento só em
  `page=chat&channel_id=N` e em `action=channel&id=N`, e só se for `msg-` e
  um número de 1 a 10 dígitos sem zero à esquerda;
- a tela já destacava a mensagem do `#msg-N` (`TelaDoChat.tsx`); o sino
  (`rotaDoDestino`) passa o caminho inteiro ao roteador.

Testes: `test/unidade/chat-enderecos.test.ts` (tabela de casos: `#msg-120`
fica; vazio, `#msg-0`, longo demais, `#topo`, codificado, duplo e
`//atacante` caem; espaço ou barra invertida invalidam o endereço; nos
outros módulos o fragmento cai) e um teste do núcleo (um mapa que devolva
fragmento inseguro ou com 65 caracteres não o leva ao caminho); no e2e
(`chat.spec.ts`), o clique no aviso de menção do sino chega a
`/app/chat/canal/<id>#msg-<n>` com a mensagem destacada; e o CHAT-08 do
roteiro.

### 15.5 Colunas lidas e gravadas

A tabela da §10 foi conferida contra o código desta etapa (as consultas de
`consultas.ts`, `mensagens.ts`, `canais.ts`, `retencao.ts` e
`rotasConfiguracao.ts`). A revisão da rodada 1 achou quatro erros nela
(fid1-04: faltava `id` de `chat_channel_members`; `chat_presence` não é
lida; `chat_messages` não lê `reaction_count`; os anexos não leem `user_id`
nem `created_at`), corrigidos na §10, que também ganhou as leituras e o
DELETE de `notifications` da §16. A correção do polling (§15.7) só
acrescenta um limite por `id` numa consulta que já lia `chat_messages`; a do
tradutor não toca no banco. O recorte por coluna dos GRANT é o da §14.2.

### 15.6 Medições

`test/integracao/chat-medicoes-volume.test.ts` (pulado no `pnpm test`; liga
com `MEDIR_CHAT_VOLUME=1`; `MEDIR_CHAT_VOLUME_DETALHE=1` acrescenta as três
consultas mais demoradas de cada medida). Volume de hospital, fictício:
**100 000 mensagens** — 60 000 raízes num canal só, com uma thread de 2 000
respostas, reações (1 em 7), menções (1 em 50), anexos (1 em 60) e fixadas —
e a pessoa medida em **300 canais com 40 000 não lidas**; as mensagens dos
outros canais vêm antes das do canal grande, como na vida real (os ids
crescem com o tempo). Pedidos pelo `inject` da API montada no processo
(sessão, CSRF e permissões de verdade), consultas contadas nas conexões do
mysql2, pico de memória de um pedido sozinho. Máquina compartilhada com
outras frentes (4 núcleos, carga média 7 a 9 durante a medida): os tempos
são um teto.

| Operação (volume)                                              | p50      | p95      | Consultas por pedido | Pico de heap | Resposta |
| -------------------------------------------------------------- | -------- | -------- | -------------------: | -----------: | -------: |
| Lista de conversas (300 canais com não lidas)                  | 158,7 ms | 261,6 ms |                    6 |       0,9 MB |  90,5 KB |
| Abrir o canal grande (60 mil mensagens)                        | 32,6 ms  | 44,2 ms  |                   15 |       1,1 MB |  16,8 KB |
| Polling sem novidade, como a tela faz (com `aPartirDe`, §15.7) | 6,1 ms   | 11,8 ms  |                    9 |       0,5 MB |   0,1 KB |
| Polling sem novidade, sem `aPartirDe` (cliente antigo; o PHP)  | 115,6 ms | 163,9 ms |                    9 |       0,6 MB |   0,1 KB |
| Mensagens anteriores (página do meio do canal)                 | 71,5 ms  | 93,8 ms  |                    8 |       0,9 MB |  16,1 KB |
| Thread com 2 000 respostas                                     | 106 ms   | 128,1 ms |                   11 |       4,8 MB | 604,7 KB |
| Mensagens fixadas do canal grande                              | 6,3 ms   | 15,8 ms  |                    6 |       0,5 MB |   6,6 KB |
| Busca de mensagens (100 mil, termo raro)                       | 205,6 ms | 334,3 ms |                    7 |       0,6 MB |   9,7 KB |
| Busca rápida (100 mil, termo comum)                            | 285,9 ms | 332,1 ms |                    7 |       0,5 MB |  14,5 KB |
| Pulso de 30 s (300 canais, 40 mil não lidas)                   | 146,7 ms | 290,5 ms |                    6 |       0,5 MB |   3,3 KB |
| Envio de mensagem no canal grande                              | 19,3 ms  | 39,4 ms  |                   15 |       0,7 MB |   0,3 KB |

O pico de memória residente por pedido ficou em 0 a 0,1 MB (abaixo da
resolução), salvo a thread de 2 000 respostas (até 4,1 MB numa das rodadas).
As consultas por pedido incluem as da sessão (a linha da pessoa em `users`,
o módulo ativo) e não crescem com o volume.

**Rotina de retenção** (o comando compilado `dist/tarefas.js` em processo à
parte, como o timer o roda): **120 000 mensagens vencidas e 3 000 anexos no
disco em 54,9 s, pico de memória residente 146,8 MiB**, tudo apagado (linhas
e arquivos), saída `tarefa=chat-retencao situacao=ok ... raizes=120000
anexos=3000 arquivosApagados=3000` (só contagens). Em produção a primeira
noite com prazo ligado é a mais pesada; as seguintes só pegam um dia de
mensagens.

**Onde vai o tempo** (o modo detalhado): a lista de conversas e o pulso
gastam quase tudo nas contagens de não lidas (uma subconsulta por canal); a
busca, no `LIKE '%termo%'` sobre as mensagens dos canais da pessoa; a página
do meio, no índice `(channel_id, created_at)` percorrido do fim até o `id`
pedido. São as consultas do PHP (mesmo plano no MariaDB), sem índice novo:
mudar índice de tabela legada não entrava antes do fim do prazo de retorno
(plano, §2, princípio antigo). Desde 23/12/2026 o índice `(channel_id, id)`
entra por migração versionada, conferida pelo `schema-confere`, quando a
medição pedir, sem esperar prazo (o PHP convive com um índice a mais; §19.9).
O polling do D2 (2 s com a aba à vista) é o pedido mais
frequente do módulo e ficou em 6 ms.

### 15.7 Correções feitas nesta etapa

| Correção                                                                                                                                                                                                                                                                                                                                                                                                                                             | Regressão                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Núcleo — o fragmento `#msg-N` dos links antigos** (§15.4).                                                                                                                                                                                                                                                                                                                                                                                         | `chat-enderecos.test.ts` (tabela de casos e o teste do núcleo), `chat.spec.ts` (sino → mensagem destacada), CHAT-08 do roteiro                                                                           |
| **Polling lia o canal inteiro a cada 2 s.** As alterações desde o cursor (XC6) eram procuradas em todas as raízes do canal (`updated_at` não tem índice; o `Message::changedSince` do PHP faz o mesmo): 115,6 ms por polling com 60 mil mensagens. A tela agora manda `aPartirDe` (a menor mensagem exibida) e a consulta fica entre `aPartirDe` e `depois`, pela chave primária: 6,1 ms. Sem o parâmetro (cliente antigo), a consulta é a de antes. | `chat-rotas.test.ts` ("XC6 com aPartirDe": a alteração antes da janela não volta, a de dentro volta; 0, negativo e texto dão 400); o plano pela chave primária e o teto de consultas no teste de medição |
| **Testes do chat que disputavam a trava da rotina.** O `GET_LOCK('unificar:tarefa:chat-retencao')` vale para o servidor MariaDB inteiro (não por banco): o `chat-tarefas.test.ts` e o diferencial semeado, rodando juntos, se atrapalhavam. Os dois seguram antes uma trava só de teste (`segurarRetencaoDoTeste`, `test/apoio/chat.ts`).                                                                                                            | os dois arquivos juntos no `pnpm test`                                                                                                                                                                   |

### 15.8 Achados que não mudaram aqui

- **Núcleo (só relatar, não bloqueia):** o nome da trava das tarefas
  (`unificar:tarefa:<nome>`) não leva o banco. Duas instalações no mesmo
  servidor MariaDB (ou testes de frentes diferentes em bancos diferentes) se
  bloqueiam uma à outra: a segunda sai como "trava ocupada" sem fazer nada.
  Em produção há uma instalação por servidor; nos testes, é uma explicação
  possível para falhas intermitentes de tarefas quando várias frentes rodam
  ao mesmo tempo. Proposta para o núcleo: `unificar:tarefa:<banco>:<nome>`
  (o PHP não usa essa trava, então não há o que manter igual). Feito no
  núcleo do principal (o nome leva o MD5 do banco); a chat-retencao, que
  pega a trava pelo núcleo, segue junto (§19.9).
- **Não lidas, busca e página do meio** (§15.6): planos do PHP, aceitáveis no
  volume medido; um índice `(channel_id, id)` em `chat_messages` resolveria
  as contagens de não lidas e a página do meio. Mudava tabela legada e ficava
  para depois do prazo de retorno; desde 23/12/2026 (sem prazo de retorno)
  entra por migração versionada, conferida pelo `schema-confere`, quando a
  medição pedir, sem esperar (o PHP tolera o índice; §19.9). (As não lidas já
  não releem o canal desde a revisão, §16: usam o índice
  `idx_chat_msg_pinned`, que no InnoDB carrega o `id`.)

### 15.9 Defeitos do PHP achados nesta etapa

Nenhum novo. O diferencial da rotina confirmou o PDC8 (o PHP nunca cumpre a
retenção) e o roteiro confirmou PDC5 e D3 no portal atual (CHAT-21 e
CHAT-22).

### 15.10 Decisões do dono (padrão a confirmar pelo dono)

- **D1 — Retenção diária** às 03:40, depois do backup (§14.7), apagando
  anexos (linha e arquivo) das vencidas e das excluídas e o texto das
  excluídas. Medida: 120 000 mensagens em 55 s (§15.6).
- **D2 — Polling 2 s / 8 s / 30 s**, medido: o polling da tela em 6 ms com
  60 mil mensagens no canal (§15.6) e sob carga na §12.3; sem SSE.
- **D3 — Imagem externa vira link** (CHAT-22 do roteiro).

### 15.11 Estado final de cada requisito

"Feito" = servidor e tela prontos, com os testes indicados (os das §12.1,
§13.1 e §14.8 continuam valendo); "roteiro" = caso do
[`roteiro-chat.md`](roteiro-chat.md) executado no ambiente de testes (§15.3).
Nenhum requisito ficou pendente nesta etapa; o que depende da virada está na
última coluna.

| Requisito  | Estado                                  | Conferido nesta etapa                                                     |
| ---------- | --------------------------------------- | ------------------------------------------------------------------------- |
| CH1        | feito                                   | CHAT-18 (sem a chave: Acesso negado; a API dá 403)                        |
| CH2        | feito                                   | CHAT-01 (menu Chat, Canais, Buscar mensagens; cartão no Início)           |
| CH3        | feito                                   | CHAT-14 (canal privado alheio: não aparece; pelo endereço, recusado)      |
| CH4        | feito                                   | tradutor (`chat-enderecos.test.ts`)                                       |
| CH5        | feito                                   | CHAT-01, CHAT-19; medição da lista (§15.6)                                |
| CH6        | feito                                   | CHAT-12, CHAT-19                                                          |
| CH7        | feito                                   | CHAT-13                                                                   |
| CH8, CH9   | feito                                   | e2e da etapa web                                                          |
| CH10       | feito                                   | e2e da etapa web                                                          |
| CH11       | feito                                   | CHAT-13 (membro adicionado na criação)                                    |
| CH12       | feito                                   | CHAT-12                                                                   |
| CH13       | feito                                   | e2e da etapa web                                                          |
| CH14       | feito                                   | CHAT-10                                                                   |
| CH15       | feito                                   | CHAT-16                                                                   |
| CH16       | feito                                   | CHAT-01, CHAT-02 (não lidas)                                              |
| CH17       | feito                                   | CHAT-02, CHAT-09, CHAT-10; medição do envio                               |
| CH18, CH19 | feito                                   | CHAT-02, CHAT-04 (sem recarregar); polling e anteriores medidos (§15.6/7) |
| CH20       | feito                                   | CHAT-03                                                                   |
| CH21       | feito                                   | CHAT-04, CHAT-05                                                          |
| CH22       | feito                                   | CHAT-06                                                                   |
| CH23       | feito                                   | CHAT-17                                                                   |
| CH24       | feito                                   | CHAT-07; thread de 2 000 respostas medida                                 |
| CH25       | feito                                   | CHAT-08                                                                   |
| CH26       | feito                                   | CHAT-07, CHAT-08, CHAT-09, CHAT-10 (sino)                                 |
| CH27       | feito                                   | CHAT-07 (citação), CHAT-22                                                |
| CH28       | feito                                   | CHAT-11, CHAT-20                                                          |
| CH29       | feito                                   | CHAT-11, CHAT-21                                                          |
| CH30, CH31 | feito                                   | CHAT-16                                                                   |
| CH32       | feito                                   | CHAT-16; pulso medido                                                     |
| CH33       | feito                                   | e2e da etapa web                                                          |
| CH34       | feito                                   | D2 (§15.10)                                                               |
| CH35       | feito                                   | CHAT-15; busca medida                                                     |
| CH36       | feito                                   | CHAT-10 (pesquisa de pessoa)                                              |
| CH37       | feito                                   | e2e da etapa web                                                          |
| CH38–CH40  | feito                                   | e2e da etapa web (Administração → chat)                                   |
| CH41, CH43 | feito; o timer liga na etapa 11         | diferencial semeado (§15.2); rotina medida                                |
| CH42       | feito                                   | diferencial semeado (nenhuma auditoria com texto)                         |
| CH44       | feito                                   | CHAT-22                                                                   |
| CH45       | feito                                   | tradutor com o fragmento (§15.4)                                          |
| CH46       | feito no servidor; a rota é da etapa 11 | `pedidoDoChatJsAntigo` (etapa API)                                        |
| CH47       | feito                                   | §15.6                                                                     |
| CH48       | feito                                   | integração (módulo desativado → 404)                                      |

---

## 16. Revisão, rodada 1

As quatro revisões (segurança, fidelidade, telas, carga e deploy) e as
verificações confirmaram os achados abaixo; todos foram corrigidos nesta
rodada, cada um com um teste de regressão que falha com o defeito de volta
(o defeito foi reposto, o teste rodado e a reposição desfeita; §16.3). O
`deploy/vps/` não mudou.

### 16.1 O que mudou, por achado

| Id                  | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Teste                                                                                                                                                             |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-02             | O aviso `thread` só vai ao autor da mensagem original se ele ainda é membro ativo do canal (`gravarMensagem`, `mensagens.ts`). XC33, PDC20.                                                                                                                                                                                                                                                                                                                                                              | `chat-revisao1.test.ts` "seg1-02" (removido e quem saiu não recebem; membro recebe)                                                                               |
| seg1-01             | Avisos do chat sem o trecho (`TRECHO_NAS_NOTIFICACOES = false`); excluir a mensagem apaga os avisos que apontam para ela (`apagarAvisosDaMensagem`); a retenção apaga os avisos do chat vencidos do canal (`apagarNotificacoes`, link exato ou `#…`, por id). XC39, PDC22.                                                                                                                                                                                                                               | `chat-revisao1.test.ts` "seg1-01" (sem trecho; exclusão; retenção só das antigas do canal, não do vizinho de id parecido); `chat-rotas` XC1; `chat-fluxos`        |
| seg1-03 / carga1-04 | No máximo 50 tokens de menção (`MENCOES_MAX_POR_MENSAGEM`), resolvidos numa consulta só (UNION ALL) antes da transação; `chat_mentions` num INSERT só. XC38, PDC23.                                                                                                                                                                                                                                                                                                                                      | `chat-revisao1.test.ts` "seg1-03" (60 tokens → 50 menções; 1 600 tokens → menos de 60 consultas no envio)                                                         |
| seg1-04             | `sairDoCanal`: canal privado ou conversa direta de que a pessoa não participa → 404 "Canal não encontrado." XC34, PDC21.                                                                                                                                                                                                                                                                                                                                                                                 | `chat-revisao1.test.ts` "seg1-04" (a resposta não traz o nome)                                                                                                    |
| seg1-05             | `AbrirDireta` só faz o POST sozinho com o estado de navegação dos links do app (`ESTADO_DIRETA_INTERNA`); de fora, confirmação. XC41.                                                                                                                                                                                                                                                                                                                                                                    | `chat-revisao1.spec.ts` "seg1-05" (nenhum POST e nenhuma conversa até confirmar); `chat.spec.ts` (o endereço antigo confirma)                                     |
| fid1-01             | O `(?<!…)` da menção com o `\w` do PCRE2 10.43+ (`\p{Mn}`, `\p{Pc}`), o do PHP 8.4. O diferencial lê o `PCRE_VERSION`; no 10.42 tira da comparação só as entradas que dependem da versão.                                                                                                                                                                                                                                                                                                                | `chat-regras.test.ts` (diferencial no 8.3 e no 8.4, e o teste "o \w do PCRE2 10.43+")                                                                             |
| fid1-02             | O tradutor leva `page=chat&channel_id=N` a `/chat/canal/N?entrar=0`; com `entrar=0`, a tela não chama `/entrar` nem entra no 403: aviso e `/chat`. `action=channel&id=N` continua entrando. XC35.                                                                                                                                                                                                                                                                                                        | `chat-enderecos.test.ts`; `chat-revisao1.spec.ts` "fid1-02"; `chat.spec.ts` (sino → `?entrar=0#msg-N`)                                                            |
| fid1-03             | O `action` sem diferença de caixa (o nome do método no PHP) e a ação que o controller não tem vira `index`, como o roteador (`index.php:84-87`); o `page` e a aba do admin continuam com a caixa exata.                                                                                                                                                                                                                                                                                                  | `chat-enderecos.test.ts` (CHANNEL, Browse, EDIT, Settings, Direct, MEMBERS, API, ação desconhecida, `__construct`)                                                |
| fid1-04             | A tabela da §10 corrigida (`cm.id`, `chat_presence`, `reaction_count`, anexos) e o "continua exata" da §15.5.                                                                                                                                                                                                                                                                                                                                                                                            | revisão do texto contra as consultas                                                                                                                              |
| web1-01 (núcleo)    | O sino só tenta o feed de novo quando o `/me` volta (`dataUpdatedAt`), não a cada erro novo; o `ao401` não pede o `/me` com ele já em erro ou a caminho (`cancelRefetch: false`). Juntos, os dois giravam sem parar depois de sair em outra aba.                                                                                                                                                                                                                                                         | `chat-revisao1.spec.ts` "web1-01" (Início e chat: no máximo 12 pedidos em 10 s)                                                                                   |
| web1-02             | `pode` memoizado (`AreaDoChat`); o efeito que abre o canal lê `pode`, navegar e `atualizarCanal` por ref (depende só de canal, lista pronta e versão).                                                                                                                                                                                                                                                                                                                                                   | `chat-revisao1.spec.ts` "web1-02" (o shell redesenha: um GET, o rascunho fica)                                                                                    |
| web1-03             | O Esc do painel só fecha com o foco dentro de `#chatPanel` e se ninguém tratou a tecla; as menções do compositor e a caixa de edição chamam `preventDefault`; a gaveta também respeita.                                                                                                                                                                                                                                                                                                                  | `chat-revisao1.spec.ts` "web1-03"                                                                                                                                 |
| web1-04             | O anúncio da região viva esvazia e volta no quadro seguinte (o mesmo texto é anunciado de novo); esvazia ao trocar de canal.                                                                                                                                                                                                                                                                                                                                                                             | `chat-revisao1.spec.ts` "web1-04" (duas mensagens da mesma pessoa, dois anúncios)                                                                                 |
| web1-05             | Ao fechar a gaveta do celular, o foco volta ao botão que a abriu.                                                                                                                                                                                                                                                                                                                                                                                                                                        | `chat-revisao1.spec.ts` "web1-05 e web1-06"                                                                                                                       |
| web1-06             | O campo do compositor com `role="combobox"` (o `aria-expanded`/`aria-activedescendant` das menções só valem nele).                                                                                                                                                                                                                                                                                                                                                                                       | `chat-revisao1.spec.ts` "web1-05 e web1-06"                                                                                                                       |
| web1-07             | `--chat-text-muted-forte: #5c636a` nos títulos das seções, no "nada aqui" e no placeholder do filtro. XC40, PDC24.                                                                                                                                                                                                                                                                                                                                                                                       | `chat-revisao1.spec.ts` "web1-07" (razão de contraste ≥ 4,5 calculada das cores da tela)                                                                          |
| carga1-01           | Os arquivos de cada lote são apagados antes do COMMIT; um arquivo que não sai desfaz o lote (`ANEXOS_NAO_APAGADOS` com a contagem no journal). `dist/tarefas.js` trata SIGTERM/SIGINT (a primeira para no fim do lote, `INTERROMPIDA`; a segunda sai na hora); o executor do núcleo passa o `AbortSignal` (`ContextoTarefa.sinal`).                                                                                                                                                                      | `chat-revisao1.test.ts` "carga1-01" (falha no 2º lote: o 1º fica sem arquivo, o 2º volta com arquivo; sinal depois do 1º lote; executor com sinal)                |
| carga1-02           | Cada passo da retenção anda por cursor na ordem do índice (`(created_at, id)` com `FORCE INDEX (idx_chat_msg_channel)`; as excluídas por `(deleted_at, id)`). E, achado pelo mesmo teste: os `parent_id IN (…)` sob `LOCK IN SHARE MODE` iam em pedaços de 500 — acima do `eq_range_index_dive_limit` (200) o otimizador estima pela estatística de `parent_id` (quase tudo NULL) e varria o índice inteiro, travando cada linha lida. Agora em pedaços de 100, com `FORCE INDEX (idx_chat_msg_parent)`. | `chat-revisao1.test.ts` "carga1-02" (2 000 raízes entremeadas com 10 000 de outro canal, `ANALYZE TABLE`: `Handler_read_next` < 3 por raiz)                       |
| carga1-03           | Não lidas pela faixa de id a partir da última lida, pelo índice `idx_chat_msg_pinned`, com teto de 1 000 (`contarNaoLidas`, blocos de 200 canais); a lista mostra "999+"; a lista não volta a cada foco na aba. XC36. Medição D2 refeita (§16.4).                                                                                                                                                                                                                                                        | `chat-revisao1.test.ts` "carga1-03" (quem leu tudo lê menos de 100 linhas; quem nunca leu para no teto, no pulso e na lista); `chat-revisao1.spec.ts` "carga1-03" |
| carga1-05           | As raízes escolhidas são travadas (`FOR UPDATE`) e relidas na transação do lote: a que ganhou resposta de agora fica; as respostas que restem saem contadas e com os anexos, não caladas pela chave estrangeira.                                                                                                                                                                                                                                                                                         | `chat-revisao1.test.ts` "carga1-05" (resposta gravada com a rotina presa na trava: a raiz e o anexo ficam)                                                        |
| carga1-06           | `GET /mensagens/:id/thread` devolve as últimas 100 respostas com `temMais` e aceita `?antes=<id>`; o painel carrega as anteriores. XC37.                                                                                                                                                                                                                                                                                                                                                                 | `chat-revisao1.test.ts` "carga1-06" (250 respostas em 3 páginas; `antes=abc` → 400); `chat-revisao1.spec.ts` "carga1-06"                                          |

### 16.2 Estado final dos requisitos afetados

| Requisito                    | Estado depois da rodada                                                                                                                |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| CH4 (endereços antigos)      | feito; `action` sem caixa e ação desconhecida → index (fid1-03); a lista não entra no canal (fid1-02, XC35)                            |
| CH12 (abrir/entrar)          | feito; `action=channel` entra, `channel_id` não (XC35)                                                                                 |
| CH14 (conversa direta)       | feito; de fora do app, com confirmação (XC41)                                                                                          |
| CH16, CH32 (não lidas)       | feito; contagem pela faixa de id com teto 1 000 e "999+" (XC36); medição na §16.4                                                      |
| CH24 (thread)                | feito; em páginas de 100 (XC37)                                                                                                        |
| CH25, CH26 (menções, avisos) | feito; teto de 50 menções numa consulta (XC38); aviso de thread só a membro (XC33); avisos sem trecho e apagados com a mensagem (XC39) |
| CH33 (a11y da tela)          | feito; Esc, região viva, foco da gaveta, combobox e contraste (web1-03..07)                                                            |
| CH41, CH43 (retenção)        | feito; arquivos por lote antes do COMMIT, SIGTERM, cursor, sem corrida com resposta nova, avisos vencidos apagados                     |
| CH45 (fragmento)             | feito; os links da lista vão com `?entrar=0#msg-N`                                                                                     |
| Sair do canal (CH13)         | feito; 404 sem o nome para canal privado alheio (XC34)                                                                                 |

Os demais requisitos ficam como na §15.11.

### 16.3 Prova dos testes (o defeito de volta faz o teste falhar)

- carga1-02: sem o cursor (o `ORDER BY m.id` sem `FORCE INDEX` de antes) →
  38 996 `Handler_read_next` (limite 6 000); com o `IN` de 500 → 48 996;
  corrigido → passa.
- fid1-01: o lookbehind antigo `(?<![\p{L}\p{N}_@])` → o teste só do Node
  falha no 8.3 e no 8.4, e o diferencial falha no 8.4.
- fid1-02/fid1-03: sem `toLowerCase`, sem a troca por `index` e sem
  `entrar=0` → 15 falhas em `chat-enderecos.test.ts`.
- As telas, de uma vez: com `apps/web/src` de volta ao commit anterior (a
  API com as correções) e a web reconstruída, os 10 testes de `chat-revisao1.spec.ts` falham, cada um
  na asserção do seu achado (web1-01: 1 619 pedidos em 10 s, para um teto
  de 12; web1-07: `.section-title` em `rgb(108, 117, 125)` sobre
  `rgb(248, 250, 252)`, abaixo de 4,5:1; seg1-05: nenhum botão "Abrir
  conversa"; fid1-02: a tela entra no canal; carga1-03: sem "999+";
  carga1-06: a thread sem página); com as correções de volta, os 10 passam.
- O servidor, de uma vez: com `apps/api/src` do commit anterior, os 14
  testes de `chat-revisao1.test.ts` falham, cada um na sua asserção (seg1-04:
  200 em vez de 404; seg1-03: a menção do 51º token gravada e 1 600
  consultas no envio; carga1-03: 3 013 linhas lidas por quem leu tudo;
  carga1-05: a raiz e a resposta somem; carga1-06: sem página); com o código
  desta rodada, passam.

### 16.4 Medição do polling com um canal geral grande (D2, carga1-03)

`test/integracao/chat-medicoes.test.ts` com `MEDIR_CHAT_GERAL=200000`: um
canal geral com 200 mil mensagens, do qual as 300 pessoas participam e que
todas já leram até o fim (o caso comum da produção), mais os canais de 30
como na §12.3; 60 s de carga, build da API como processo único, na máquina
de desenvolvimento dividida com outras frentes (carga de 5 a 10 durante as
medições). "Antes" é a API do commit anterior (o mesmo teste, a mesma
cópia do banco); "depois", a desta rodada, medida duas vezes:

| API         | Carga da máquina | Pedidos/s | Erros | CPU da API | Polling p50 / p95 / p99   | Pulso p50 / p95 / p99     | Envio p50 / p95   |
| ----------- | ---------------: | --------: | ----: | ---------: | ------------------------- | ------------------------- | ----------------- |
| antes       |           7 a 10 |        37 |     0 |        13% | 4 029 / 9 972 / 10 635 ms | 4 078 / 8 338 / 10 435 ms | 5 376 / 10 492 ms |
| depois (1ª) |                6 |        98 |     0 |        30% | 39 / 2 659 / 5 932 ms     | 24 / 2 282 / 4 460 ms     | 36 / 582 ms       |
| depois (2ª) |                5 |       111 |     0 |        31% | 21 / 233 / 1 758 ms       | 9 / 88 / 237 ms           | 21 / 69 ms        |

Antes, o pulso e a lista de cada pessoa contavam as não lidas do geral
relendo as 200 mil mensagens: o banco ficava ocupado com isso e todos os
pedidos esperavam (37 pedidos por segundo, quando deviam ser ~110; a CPU da
API parada em 13%). Depois, quem leu tudo não relê nada, e os tempos voltam
aos da §12.3 — a cauda da primeira medição de "depois" acompanha a carga da
máquina (as outras frentes rodando e2e no mesmo MariaDB), não o geral.
**Polling mantido (D2); SSE não é proposto.** O índice `(channel_id, id)`
em `chat_messages` deixaria a contagem de quem tem muitas não lidas mais
barata (hoje ela para no teto de 1 000 pelo `idx_chat_msg_pinned`): fica
como proposta ao dono (§16.5), sem migração nesta rodada. Como na §12.3,
refazer a medição no VPS de testes antes da virada.

### 16.5 Decisões do dono (padrão a confirmar pelo dono)

- **D1 — Retenção (§10, item 20):** como na §15.10, e agora também as
  notificações do chat vencidas de cada canal com prazo; nada do conteúdo na
  auditoria, no registro nem no journal (só ids e contagens).
- **D2 — Polling 2 s / 8 s / 30 s:** mantido pela medição da §16.4; SSE não
  é proposto.
- **D3 — Imagem externa como link:** sem mudança.
- **Trecho da mensagem nas notificações (seg1-01):** padrão sem trecho
  (`TRECHO_NAS_NOTIFICACOES` em `mensagens.ts`; com `true` o trecho de 100
  caracteres volta, como no PHP). Em qualquer dos dois, os avisos saem com a
  mensagem excluída (desde a rodada 2, também os `dm` e `thread` com trecho
  gravados pelo PHP, §17) e com a retenção do canal; a conversa direta não
  tem retenção (§17.5).
- **Índice `(channel_id, id)` em `chat_messages`:** era proposta para depois
  do prazo de retorno (§15.8); desde 23/12/2026, migração versionada quando a
  medição pedir (§19.9). As não lidas já não dependem dele.

### 16.6 Defeitos do PHP achados nesta rodada

PDC20 (LGPD, em produção — destaque da §6), PDC21, PDC22, PDC23 e PDC24, na
§6. O PDC17 (conversa direta por GET sem CSRF) já estava registrado.

### 16.7 O que mudou fora do módulo

- **Executor de rotinas** (`nucleo/tarefas/executor.ts`, `tipos.ts`,
  `src/tarefas.ts`): `ContextoTarefa.sinal` (um `AbortSignal`) e o
  tratamento de SIGTERM/SIGINT no `dist/tarefas.js`. Uma rotina que não lê o
  sinal continua como antes; a de retenção do chat para no fim do lote.
- **Sino e `ao401`** (`componentes/Sino.tsx`, `main.tsx`): o laço do web1-01
  aparecia em qualquer tela com o sino, não só no chat. O sino tenta o feed
  de novo quando o `/me` volta; o `ao401` não reabre o `/me` que já falhou ou
  já está a caminho.
- **Playwright** (`playwright.config.ts`): `E2E_REDIS_PREFIX` dá o começo do
  prefixo do Redis do e2e (cada execução continua com um sufixo aleatório),
  para que cada frente na mesma máquina apague no fim só as chaves dela. O
  `chat-revisao1.spec.ts` roda no projeto `estado-global` (depois dos
  outros, um de cada vez): usa as contas do `chat.spec.ts` e, como ele, apaga
  no fim os canais "e2e-" e as mensagens dessas contas — em paralelo, um
  apagava o que o outro estava usando.
- **Contratos** (`packages/shared/src/chat/contratos.ts`):
  `RESPOSTAS_POR_PAGINA`, `TETO_NAO_LIDAS`, `ThreadConsulta`/`ThreadResposta`
  com `temMais`.

## 17. Revisão, rodada 2

As quatro revisões da rodada 2 (segurança, fidelidade, telas, carga e
deploy) e as verificações confirmaram os achados abaixo (o fid2-03 é o mesmo
defeito do seg2-01). Todos foram corrigidos nesta rodada, cada um com um
teste de regressão que falha com o defeito de volta (o defeito foi reposto,
o teste rodado e a reposição desfeita; §17.3). No `deploy/vps/` mudou só a
lista de privilégios: a exclusão passou a ler quem foi mencionado
(`SELECT(message_id, user_id)` em `chat_mentions`, carga2-03); os tetos
novos da busca têm padrão no código e, se for preciso, entram no
`webapp.env` (§17.7).

### 17.1 O que mudou, por achado

Testes do servidor em `apps/api/test/integracao/chat-revisao2.test.ts`; das
telas, em `apps/web/e2e/chat-revisao2.spec.ts`.

| Id                | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Teste                                                                                                                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg2-01 / fid2-03 | A exclusão (`excluirMensagem`) e a varredura das excluídas (`limparExcluidas`, D4) apagam, além do link exato `#msg-<id>`, os avisos com trecho que o PHP grava noutro link: o `dm` da conversa direta (link do canal, sem fragmento, aos outros membros) e o `thread` da resposta (link `#msg-<raiz>`, aos autores da raiz e das respostas). Só os com `message` não nulo e criados na janela da mensagem: até 60 s depois e com o trecho igual aos 100 primeiros caracteres; na editada, até 10 s, pela hora (`mensagensDosAvisos`, `apagarAvisosDasMensagens`). Comentário de `TRECHO_NAS_NOTIFICACOES`, D1, D4, XC39, PDC22 e §16.5 corrigidos. | "seg2-01 / fid2-03": excluir no app apaga o `dm`, o `thread` e a menção gravados como o PHP grava, e eles somem do sino; os do canal vizinho e da outra direta ficam; mensagem editada; varredura das que o PHP excluiu |
| seg2-03           | A exclusão só vale para a mensagem ainda não excluída (`AND deleted_at IS NULL`; senão 404 dentro da transação, sem desconto, anexo ou aviso); o desconto da raiz com `GREATEST(CAST(reply_count AS SIGNED) - 1, 0)`, como a retenção, para que um `reply_count` em 0 vindo do PHP não derrube a exclusão. XC42, PDC25.                                                                                                                                                                                                                                                                                                                             | "seg2-03": `reply_count` já em 0 → a última resposta sai; 10 rodadas de duas exclusões simultâneas → `[200, 404]` e o contador desconta uma vez                                                                         |
| seg2-04           | A edição grava só se a mensagem não foi excluída (`AND deleted_at IS NULL`; senão 404 "Mensagem não encontrada."). XC42. Na §18: editar a já excluída responde 403 pela leitura (como o PHP), e o teste da corrida passou a reproduzi-la sempre.                                                                                                                                                                                                                                                                                                                                                                                                    | "seg2-04": 30 pares de exclusão e edição simultâneas, nenhuma excluída com texto; editar a excluída → 403 (corrigido na §18)                                                                                            |
| seg2-02           | Até 500 membros iniciais na criação de canal (`Chat.MEMBROS_INICIAIS_MAX`, 422 com o texto); os membros entram numa instrução só (`INSERT IGNORE … SELECT … FROM users WHERE active = 1 AND id IN (…)`); até 20 criações por minuto por pessoa (`Chat.CANAIS_POR_MINUTO`, janela deslizante no processo, `JanelaDeFrequencia` em `comum.ts`; 429 com Retry-After 60). O contrato continua aceitando até 5 000 ids (a barreira de abuso), e a recusa com texto é do serviço. XC43.                                                                                                                                                                   | "seg2-02": 501 ids → 422 sem canal; 500 ids → menos de 30 consultas na criação e os 500 membros; a 21ª criação no minuto → 429                                                                                          |
| fid2-01           | `processarMencoes`: o id escolhido no autocompletar vence primeiro (exatamente um candidato do token entre os ids mandados); depois o login exato; depois o nome de um membro só. XC1 (a precedência no texto), PDC26.                                                                                                                                                                                                                                                                                                                                                                                                                              | "fid2-01": o nome de B igual ao login de A, e homônimos com logins x e x2 — o aviso vai a quem foi escolhido; sem id, o login continua vencendo                                                                         |
| fid2-02           | `acharDireta` e `SQL_ACHAR_DIRETA` só acham a direta não arquivada: com uma arquivada pelo PHP (PDC2), abrir a conversa cria outra (o slug cai no sufixo de tempo, como já acontecia com o slug ocupado). XC3.                                                                                                                                                                                                                                                                                                                                                                                                                                      | "fid2-02": as duas pessoas conversam na direta nova                                                                                                                                                                     |
| carga2-01         | `mensagensNovas` (o polling) com `FORCE INDEX (idx_chat_msg_pinned)` e `m.is_pinned IN (0, 1)`, o artifício de `contarNaoLidas`: lê só a faixa do canal a partir do cursor, com os mesmos ids. PDC30. Medição D2 refeita (§17.4). Trocado na §18 (vc-carga-01) por dois braços unidos.                                                                                                                                                                                                                                                                                                                                                              | "carga2-01": 1 000 mensagens antigas e 50 000 raízes mais novas noutro canal, `ANALYZE TABLE` — menos de 100 leituras de índice por polling                                                                             |
| carga2-02         | Busca com tetos: uma por pessoa de cada vez e duas por processo (`CHAT_BUSCAS_POR_PESSOA`, `CHAT_BUSCAS_SIMULTANEAS`; 429 com Retry-After 2) e tempo máximo de 8 s, cortado pelo MariaDB (`SET STATEMENT max_statement_time = … FOR SELECT`, `CHAT_BUSCA_TEMPO_MAX_MS`; 422 "Use um termo mais específico."). As vagas voltam no `finally`. XC44.                                                                                                                                                                                                                                                                                                   | "carga2-02": a segunda busca da mesma pessoa → 429 com Retry-After 2; processo cheio → `[200, 200, 429]`; com tempo máximo de 1 ms e 60 000 mensagens → 422, e a busca seguinte não recebe 429                          |
| carga2-03         | A exclusão procura os avisos pelo destinatário (`user_id IN (…)`: autor, mencionados, membros da direta, autores da thread — o índice `idx_notif_user`; só a menção coletiva ainda lê sem esse filtro); a retenção lê os avisos do chat uma vez por rodada (por id, lotes de 2 000, o canal tirado do link), não uma vez por canal com prazo. Os mencionados vêm de `chat_mentions`: o usuário do banco do Node ganhou `SELECT(message_id, user_id)` nela (`deploy/vps/mariadb/webapp-privilegios.txt`; o tipo continua sem leitura e nada é reescrito nem apagado).                                                                                | "carga2-03": com 20 000 avisos de outro módulo, a exclusão lê menos de 2 000 linhas; a retenção com 6 canais com prazo lê menos de 40 000 a mais e apaga o aviso vencido                                                |
| carga2-04         | `GET /canais/:id` devolve `quantosMembros` (COUNT dos ativos) em vez da lista; a lista fica com `/canais/:id/membros`, que o painel já pedia (`AbrirCanalResposta`, `estado.ts`). XC45.                                                                                                                                                                                                                                                                                                                                                                                                                                                             | "carga2-04"; `chat-rotas.test.ts` (abrir canal)                                                                                                                                                                         |
| web2-01           | `.messages-list` sem `justify-content: flex-end` e `min-height: 0`; o primeiro filho com `margin-top: auto` encosta as mensagens embaixo, e o que passa da altura fica dentro da área que rola. XC46, PDC27.                                                                                                                                                                                                                                                                                                                                                                                                                                        | "web2-01": 120 raízes — a área rola, "Ir para a mensagem" leva a fixada para a tela, o botão "Carregar mensagens anteriores" aparece no topo, e depois de carregar a posição de leitura fica                            |
| web2-02           | Cada anúncio da região viva é um nó novo (`<p key={n}>`): o mesmo texto de novo é anunciado sem depender da ordem entre o quadro de animação e a renderização.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | "web2-02": seis mensagens seguidas da mesma pessoa, cada uma num polling, seis anúncios                                                                                                                                 |
| web2-03           | A tela do chat é montada de novo quando a pessoa muda (`key={me.usuario.id}`): nada da conversa, do rascunho ou do canal da pessoa anterior fica na tela.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | "web2-03": outra pessoa entra em outra aba; a conversa direta anterior some da tela                                                                                                                                     |
| web2-04           | As ações das mensagens escondidas com `opacity: 0` e `pointer-events: none`, não `display: none`: ficam na ordem do Tab e aparecem com o foco dentro da mensagem. XC46, PDC28.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | "web2-04": do compositor, Shift+Tab chega ao "Editar" de uma mensagem só de texto; Enter, texto, Enter salva                                                                                                            |
| web2-05           | O `recarregar` do polling abre o canal de novo sem passar pela carga (`recargaSilenciosa`): o compositor não é desmontado e o foco não muda.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | "web2-05": polling com o `desde` velho → `recarregar: true`, o canal é reaberto e o rascunho fica                                                                                                                       |
| web2-06           | O reenvio leva as menções escolhidas (`reenvio.mencoes`, `estado.ts`); quando o envio com anexo falha e o texto volta à caixa, as escolhas voltam com ele (`Compositor.tsx`). XC1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | "web2-06": homônimos, o primeiro envio responde 503; o corpo do reenvio é igual ao do primeiro e a menção fica gravada para quem foi escolhido                                                                          |
| web2-07           | Ao fechar o painel (botão ou Esc), o foco volta a quem o abriu (o botão do cabeçalho ou a ação da mensagem; se ele saiu da tela, a conversa); ao salvar ou cancelar a edição, ao "Editar" da mensagem.                                                                                                                                                                                                                                                                                                                                                                                                                                              | "web2-07": Fixadas pelo teclado, fechar pelo botão e com Esc; editar e cancelar com Esc, editar e salvar com Enter                                                                                                      |
| web2-08           | `--chat-text-muted-forte` (#5c636a; tirado dos tokens desde a §18, vc-web-01) nos textos secundários do chat: `.text-muted` e `.form-text` dentro de `.chat-mod`, a hora da fixada e do cartão das fixadas e o `btn-outline-secondary` ("Voltar ao chat"). XC46, PDC29.                                                                                                                                                                                                                                                                                                                                                                             | "web2-08": razão ≥ 4,5:1 calculada das cores da tela — hora da fixada, hora no cartão das fixadas, ajuda da Busca, "Voltar ao chat" da Busca e do Explorar, texto do Explorar                                           |
| web2-09           | Com a gaveta aberta, na largura em que ela cobre a conversa, `#chatMain` fica `inert` e o Tab dá a volta dentro da gaveta (`ListaDeCanais.tsx`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | "web2-09": 390 px, 25 Tabs sem foco atrás da gaveta; fechada, a conversa volta à ordem do Tab                                                                                                                           |

### 17.2 Estado final dos requisitos afetados

| Requisito                    | Estado depois da rodada                                                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| CH7 (criar canal)            | feito; até 500 membros iniciais numa instrução só, até 20 criações por minuto por pessoa (XC43)                                     |
| CH11 / CH12 (abrir o canal)  | feito; a abertura traz `quantosMembros`, e a lista vem de `/membros` (XC45)                                                         |
| CH14 (conversa direta)       | feito; uma direta arquivada pelo PHP não prende o par (XC3)                                                                         |
| CH18 (polling)               | feito; a conversa parada lê só a faixa dela (carga2-01; medição na §17.4); o `recarregar` não apaga o rascunho (web2-05)            |
| CH19 (anteriores)            | feito, agora com e2e: a lista rola e o botão é alcançável (web2-01, XC46) — antes nunca funcionou na tela, nem no PHP (PDC27)       |
| CH20, CH21 (editar, excluir) | feito; exclusão de excluída → 404, edição de excluída → 403 (§18), desconto da thread uma vez e sem erro com o contador em 0 (XC42) |
| CH25, CH26 (menções, avisos) | feito; o id escolhido vence (XC1, também no reenvio); os avisos com trecho do PHP saem com a mensagem e com a varredura (XC39)      |
| CH35 (busca)                 | feito; uma por pessoa, duas por processo, 8 s no máximo (XC44)                                                                      |
| CH41, CH43 (retenção)        | feito; avisos do chat numa passada só por rodada; a conversa direta continua sem prazo (paridade, §17.5)                            |
| Tela (acessibilidade, §13)   | feito; região viva confiável, troca de pessoa, ações pelo teclado, foco devolvido, contraste fora da barra lateral, gaveta inerte   |

Os demais requisitos ficam como na §16.2 e na §15.11.

### 17.3 Prova dos testes (o defeito de volta faz o teste falhar)

Cada defeito foi reposto sozinho no código desta rodada (o trecho de antes),
o teste do achado rodado e a reposição desfeita (os roteiros de reposição
ficaram fora do repositório). Servidor, `chat-revisao2.test.ts` com `-t` do
achado:

- seg2-01/fid2-03 (sem os avisos `dm`/`thread` na exclusão e sem a chamada
  na varredura): 3 testes falham; seg2-03 (UPDATE sem `deleted_at IS NULL`,
  sem o 404 e com o `GREATEST(reply_count - 1, 0)` de antes): 2; seg2-04: 1
  (numa rodada; o teste dependia da ordem dos pedidos e não pegava o defeito
  sempre — refeito na §18).
- seg2-02: sem o teto de 500 → 1 falha; com o laço de antes (uma consulta
  por id) → 1; sem o teto de frequência → 1.
- fid2-01 (a ordem de antes: login, nome, id) → 1; fid2-02 (sem
  `is_archived = 0`) → 1; carga2-01 (sem `FORCE INDEX`) → 1 (as leituras
  passam de 50 000).
- carga2-02: sem os tetos → 2; sem o tempo máximo → 1. carga2-03: a
  exclusão lendo pelo link → 1; a retenção uma vez por canal → 1.
  carga2-04: a lista de volta na resposta (e no contrato) → 1.

Telas, `chat-revisao2.spec.ts` com `-g` do achado, a web reconstruída com o
defeito de volta (a API desta rodada):

- web2-01 (o CSS de antes da lista): `scrollHeight` 536 = `clientHeight`
  536 — a área não rola.
- web2-02 (o anúncio esvaziado e de volta num quadro de animação), com
  `--repeat-each=3`: 2 das 3 rodadas perderam um anúncio (`1` em vez de `2`
  na segunda mensagem) — o defeito é intermitente, como o achado descreve.
- web2-03 (sem a `key`): a mensagem da conversa anterior continua na tela.
- web2-04 (`display: none`): o Tab não chega ao "Editar".
- web2-05 (sem a recarga silenciosa): o compositor volta vazio.
- web2-06 (reenvio com `[]`): o corpo do reenvio sem a menção.
- web2-07 (sem devolver o foco, no painel e na edição, um de cada vez): o
  botão não fica com o foco nos dois casos.
- web2-08 (sem as regras novas): a hora da fixada em `rgb(108, 117, 125)`
  sobre `rgb(255, 246, 220)`, 4,35:1.
- web2-09 (sem `inert` e sem prender o Tab): 11 focos atrás da gaveta em 25
  Tabs.

Com o código desta rodada, os 19 testes do servidor e os 9 das telas
passam (mais o da rodada final, abaixo); o `web2-02` passou também com
`--repeat-each=5`.

A rodada inteira (`pnpm test`) pegou o que os testes do achado não pegavam:
com só os privilégios da lista, a exclusão de uma mensagem dava 500 — a
leitura de `chat_mentions` da carga2-03 não estava concedida
(`usuario-do-banco.test.ts`, "Comunicação (chat) com esse usuário", e a
forma da lista, "Comunicação: só por coluna"). O privilégio entrou na lista
e o fluxo do usuário restrito ganhou a exclusão da mensagem com menção (o
aviso do mencionado sai). Com a lista de antes, os dois testes falham
(`DELETE /mensagens/…` → 500 e a forma da lista); com a nova, os 16 do
arquivo passam. O ensaio do `deploy/vps/` (`tarefas`, a retenção com o
usuário de banco de produção) roda a mesma leitura na varredura das
excluídas.

O `pnpm e2e` inteiro pegou outra coisa: o `web2-03` passava sozinho e
falhava depois do projeto `chromium` (a barra continuava com o nome da Ana
por 40 s). O status escolhido fica 30 dias no Redis (`chat:status:<id>`,
§3.4) e o teste do "Não perturbe" do `chat.spec.ts` deixa a Ana em `dnd` —
o `limparChat` só apaga o banco. Com `dnd`, voltar à aba não grava o status
(CH34), então o 403 do token velho, que leva o `/me` a ser revisto, não
acontece; a troca de pessoa só aparece quando o `/me` é revisto ao voltar à
aba com ele velho (60 s, `useMe`) ou na primeira gravação, que é recusada e
mostra a faixa (web-15) — o mesmo das outras telas do app, e nada é gravado
em nome da pessoa nova. O app não muda; o teste passa a pôr a Ana em
`online` antes de abrir a conversa. Prova: com a Ana em `dnd` no início do
teste, ele falha como na rodada inteira; com `online`, passa — também
depois do `chat.spec.ts`, na rodada inteira.

Na mesma rodada, o `web1-03` (`chat-revisao1.spec.ts`) falhou uma vez: a
lista de menções aberta logo depois de clicar em "Membros" não aparecia.
Repetido 18 vezes, falhou 3; com o registro do foco e da lista, ela abria
e sumia 10 a 20 ms depois, sem tecla nem saída da caixa. Era o `onBlur` do
compositor: a saída da caixa ao clicar no botão marca o fechar da lista para
150 ms depois, e a pessoa (o teste) volta à caixa e digita `@Bia` antes
disso — o fechar da saída anterior leva a lista nova. O fechar agora só
vale se o foco não voltou à caixa (`Compositor.tsx`). Teste "rodada final:
a lista de menções aberta logo depois de voltar à caixa não some…"
(`chat-revisao2.spec.ts`), com o relógio da página parado: sai da caixa com
Tab, volta, digita, vence os 150 ms e a lista continua; sair de verdade
ainda fecha. Com o `onBlur` de antes, 3 de 3 rodadas falham na lista depois
dos 150 ms; com o novo, 3 de 3 passam, e o `web1-03` passa 12 de 12.

### 17.4 Medição do polling com uma conversa grande e parada (D2, carga2-01)

`test/integracao/chat-medicoes.test.ts` com `MEDIR_CHAT_PESSOAS=360`,
`MEDIR_CHAT_GERAL=200000` e, nova, `MEDIR_CHAT_PARADA=100000`: uma conversa
de 100 mil mensagens, as mais antigas do banco, com o geral de 200 mil e os
12 canais de 30 pessoas gravados depois (o caso do achado: a última mensagem
da conversa é mais velha que o tráfego do resto do sistema). Parte das 360
pessoas está com a conversa parada aberta — 10 com a aba visível (polling de
2 s) ou 30 com a aba escondida (8 s) — e o polling delas parte da última
mensagem, como a tela depois de abrir o canal. 60 s de carga, build da API
como processo único, na máquina de desenvolvimento dividida com outras
frentes (carga de 5 a 9). "Antes" é a API desta rodada com o polling sem a
dica de índice (a consulta de antes); "depois", a desta rodada:

| API    | Na conversa parada | Pedidos/s | Erros | CPU da API | Polling da parada p50 / p95 / p99 | Polling dos outros p50 / p95 / p99 | Pulso p50 / p95 | Envio p50 / p95 |
| ------ | ------------------ | --------: | ----: | ---------: | --------------------------------- | ---------------------------------- | --------------- | --------------- |
| antes  | 10, aba visível    |       130 |     0 |        42% | 775 / 1 553 / 2 598 ms            | 28 / 285 / 2 653 ms                | 16 / 380 ms     | 30 / 307 ms     |
| depois | 10, aba visível    |       133 |     0 |        46% | 16 / 193 / 1 637 ms               | 22 / 304 / 1 889 ms                | 13 / 136 ms     | 18 / 95 ms      |
| antes  | 30, aba escondida  |       110 |     0 |        38% | 1 872 / 3 200 / 3 718 ms          | 127 / 1 378 / 1 763 ms             | 94 / 900 ms     | 61 / 860 ms     |
| depois | 30, aba escondida  |       125 |     0 |        44% | 24 / 570 / 1 131 ms               | 33 / 252 / 1 324 ms                | 16 / 118 ms     | 30 / 273 ms     |

Antes, cada polling da conversa parada percorria as raízes de todo o resto
do sistema gravadas depois da última mensagem dela (a mediana passou de
1,8 s com 30 pessoas, e o pool de 10 conexões ficava ocupado com isso: a
mediana do polling de todos os outros subiu de 33 para 127 ms e a vazão caiu
de 125 para 110 pedidos por segundo). Depois, o polling da parada custa o
mesmo que o de um canal pequeno. As caudas (p99 acima de 1 s nas duas
colunas) acompanham a carga da máquina, como na §16.4. **Polling mantido
(D2); SSE não é proposto.** Como na §12.3, refazer a medição no VPS de
testes antes da virada.

### 17.5 Decisões do dono (padrão a confirmar pelo dono)

- **D1 — Retenção (§10, item 20):** rotina diária `chat-retencao`; os
  anexos das excluídas apagados; nada do conteúdo da mensagem na auditoria
  nem na edição (D6), no registro ou no journal (só ids e contagens). Nesta
  rodada: os avisos com trecho que o PHP gravou saem com a mensagem excluída
  e na varredura (seg2-01). **A conversa direta não tem prazo de retenção**
  — paridade com o PHP, cujas configurações recusam `direct`; o texto de uma
  direta só sai pela exclusão. Proposta ao dono, se quiser regra para a
  direta: um prazo único para todas as diretas, numa configuração do módulo
  (não por conversa), cumprido pela mesma rotina.
- **D2 — Polling 2 s / 8 s / 30 s:** mantido pela medição da §17.4; SSE não
  é proposto.
- **D3 — Imagem externa como link (LGPD):** sem mudança.
- **Tetos novos:** 500 membros iniciais e 20 canais por minuto por pessoa
  (constantes do contrato: trocam no código); busca: uma por pessoa, duas
  por processo, 8 s (padrão no código, ajustáveis no `webapp.env` por
  `CHAT_BUSCAS_POR_PESSOA`, `CHAT_BUSCAS_SIMULTANEAS` e
  `CHAT_BUSCA_TEMPO_MAX_MS`).

### 17.6 Defeitos do PHP achados nesta rodada

PDC25 a PDC30, na §6. O trecho dos avisos que sobrevive à exclusão (seg2-01)
é o PDC22, e a direta arquivada (fid2-02) é o PDC2, já registrados. Nenhum
deles é urgente de segurança ou de perda de dado em produção: o PDC25 dá
500 e deixa a thread com o contador errado, o PDC26 avisa a pessoa errada
numa menção a homônimo (já era o PDC1), e os demais são de tela e de carga.

### 17.7 O que mudou fora do módulo

- **Configuração da API** (`apps/api/src/config.ts`, `.env.example`):
  `CHAT_BUSCAS_SIMULTANEAS` (padrão 2), `CHAT_BUSCAS_POR_PESSOA` (padrão 1)
  e `CHAT_BUSCA_TEMPO_MAX_MS` (padrão 8 000). O `webapp.env` só precisa
  delas para mudar o padrão.
- **Privilégios do banco** (`deploy/vps/mariadb/webapp-privilegios.txt`,
  `deploy/vps/README.md`): `chat_mentions` passa de só INSERT a
  `SELECT(message_id, user_id),INSERT(message_id, user_id, type, created_at)`
  — a exclusão e a varredura das excluídas acham os mencionados para apagar
  o aviso deles pelo índice de `notifications` (carga2-03). Na produção, o
  `provisionar.sh` reaplica a lista (§14.2); o PHP não é afetado.
- **Teste do núcleo** (`test/integracao/nucleo-arquivos.test.ts`): a rota de
  teste do envio apaga o temporário antes de responder a recusa. O `finally`
  rodava depois do `send()`, e o teste que conta a pasta logo após o 400
  pegava o `.envio-*.part` ainda lá — falhou uma vez na rodada inteira e
  uma em três rodadas do arquivo sozinho; depois, oito de oito. Só o teste
  muda (núcleo).
- **Contratos** (`packages/shared/src/chat/contratos.ts`, `mensagens.ts`):
  `MEMBROS_INICIAIS_MAX`, `CANAIS_POR_MINUTO`, `quantosMembros` em
  `AbrirCanalResposta` no lugar de `membros`, e os textos das recusas novas.
- **Teto de concorrência** (`nucleo/documentos/carga.ts`, `PorChave`): o
  mesmo dos Documentos, sem mudança, agora usado também pela busca do chat.
- **Medição** (`test/integracao/chat-medicoes.test.ts`):
  `MEDIR_CHAT_PARADA`, `MEDIR_CHAT_PARADA_PESSOAS` e
  `MEDIR_CHAT_PARADA_ESCONDIDA` (a conversa grande e parada da §17.4).
- **Playwright** (`playwright.config.ts`): o `chat-revisao2.spec.ts` roda
  no projeto `estado-global`, como o `chat-revisao1.spec.ts`.

### 17.8 Rodada final

Com o código e os testes desta rodada, na máquina de desenvolvimento
dividida com outras frentes (os comandos pesados na fila de duas vagas):

| Comando                                                         | Resultado                                                                                       |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm typecheck`, `pnpm lint`                                   | sem erro                                                                                        |
| `pnpm test` (banco `unificar_chat10_fix2_test`)                 | **tudo verde**: shared 75, db 114, documentos 82 e api 1 296 passaram (10 pulados: as medições) |
| `pnpm e2e --workers=2` (`E2E_PORT=4130`, `E2E_PHP_PORT=9130`)   | **180 passaram**, sem repetição, inclusive os 10 do `chat-revisao2.spec.ts`                     |
| `pnpm verificar:permkeys`                                       | catálogo em dia (8 módulos, 248 permissões)                                                     |
| `php tests/caracterizacao/verificar.php --banco=…_carac`        | 7 alvos idênticos ao golden (346 divergências aprovadas em `excecoes.json`)                     |
| `bash -n` e `shellcheck -x` nos 12 scripts de `deploy/vps/`     | sem aviso                                                                                       |
| Ensaio local do `deploy/vps/` (subir, validar, webapp, tarefas) | todos com código 0, depois parar e limpar; feito com a lista de privilégios desta rodada        |

## 18. Revisão: correção das correções

A verificação das correções da rodada 2 confirmou quatro problemas nelas:
o teste do seg2-04 não pegava o defeito de volta (e o relatório dizia 404
onde o app responde 403), a exclusão apagava avisos de mensagens vivas
(vc-seg-01), o polling de quem volta atrasado a um canal movimentado lia a
fila inteira (vc-carga-01) e o tom forte dos textos secundários era uma cor
fixa que não acompanha o tema (vc-web-01). Os quatro foram corrigidos, cada
um com um teste que falha com o defeito de volta (§18.3). Nada mudou no
`deploy/vps/`, nos contratos, na configuração nem no PHP.

### 18.1 O que mudou, por achado

Testes do servidor em `apps/api/test/integracao/chat-revisao2.test.ts`; das
telas, em `apps/web/e2e/chat-revisao2.spec.ts`.

| Id          | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Teste                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg2-04     | O código não muda: `editarMensagem` já grava com `AND deleted_at IS NULL` (404 se a exclusão chegou antes). O teste é que não pegava o defeito de volta: nos 30 pares simultâneos, a ordem entre o DELETE e o PUT dependia do tempo, e quase sempre a edição lia a mensagem já excluída (403) ou gravava antes da exclusão (200, e a exclusão limpava o texto). Correção do relatório: editar a mensagem já excluída responde 403 "Sem permissão para editar." pela leitura, como o `editMessage` do PHP; o 404 é só da corrida. XC42, §17.1 e §17.2 corrigidos.                                                                                                                                                                                     | "seg2-04": a exclusão gravada como o `excluirMensagem` grava, numa transação ainda não confirmada; a edição lê a mensagem viva e o UPDATE dela espera a trava da linha (o teste espera vê-lo em `information_schema.PROCESSLIST`); confirmada a exclusão, a edição responde 404 e a linha fica com `content = ''` e `is_edited = 0` — três rodadas. Os 30 pares agora com a edição de 0 a 3 ms depois; a já excluída → 403          |
| vc-seg-01   | `avisosComTrechoDa` (`mensagens.ts`) acha os avisos com trecho que o PHP gravou para a mensagem, usado pela exclusão e pela varredura das excluídas (`apagarAvisosDasMensagens`): no `thread`, só o link da mensagem respondida (a raiz ou uma resposta da mesma thread) e para o autor dela, não qualquer `canal#msg-`; fora da editada, o trecho igual e até 60 s depois da mensagem (`ATRASO_MAX_DO_AVISO_S`); na editada, só a hora, até 2 s (`JANELA_DA_EDITADA_S`; na rodada 2, 10 s), e só o primeiro aviso de cada destinatário; e nunca o aviso que outra mensagem viva da mesma conversa (a direta; a mesma thread) poderia ter gerado — criada até 60 s antes dele, com o mesmo trecho ou editada (o trecho dela não se sabe mais). XC39. | "vc-seg-01" (4 testes, avisos gravados como o PHP grava, com a hora de cada mensagem): duas diretas iguais com 1 s de diferença (a primeira sai sem o aviso da segunda; depois a segunda leva o dela); duas iguais no mesmo segundo (nada sai enquanto uma vive; excluída a outra, saem os dois); a editada seguida de outra mensagem (sai o aviso do texto antigo, fica o da outra); duas threads do mesmo canal com o mesmo texto |
| vc-carga-01 | `mensagensNovas` (`consultas.ts`): dois braços, `is_pinned = 0` e `is_pinned = 1`, cada um pelo `idx_chat_msg_pinned` (canal, fixada, id) com `ORDER BY id LIMIT 200`, unidos por `UNION ALL` e com `ORDER BY id LIMIT 200` por fora (`NOVAS_POR_POLLING`). A dica de índice com `is_pinned IN (0, 1)` da rodada 2 lia todas as mensagens do canal depois do cursor e ordenava em arquivo. PDC30.                                                                                                                                                                                                                                                                                                                                                    | "vc-carga-01": 50 000 mensagens depois do cursor no mesmo canal, três fixadas entre as 200 primeiras — o polling devolve as 200 primeiras em ordem, com as três fixadas, e lê menos de 1 000 entradas de índice (medido: 407; antes, 50 001). O "carga2-01" (conversa parada) continua com 1 leitura                                                                                                                                |
| vc-web-01   | `--chat-text-muted-forte` (`chat.css`) sai dos tokens do portal: `color-mix(in srgb, var(--portal-text) 50%, var(--portal-muted))`, com os valores do Bootstrap de reserva. No tema claro dá #474d53 (8,6:1 no branco; 7,9:1 no #f4f6f9 e no amarelo da fixada). O `!important` ficou só no `.chat-mod .text-muted` (a regra do portal, `.portal-body .text-muted`, também usa; o valor agora vem dos tokens); o `.chat-mod .form-text` ficou sem. XC40, XC46.                                                                                                                                                                                                                                                                                       | "vc-web-01": os tokens que o tema escuro da etapa 4 troca (`--portal-body-bg` #0f172a, `--portal-surface` #272e3f, `--portal-surface-2` #3a4050, `--portal-text` #e5e7eb, `--portal-muted` #9aa4b2, `--portal-warning-soft`, `--bs-body-bg` e afins) postos no `<html>` como a marca os põe; confere que a página ficou escura e mede sete textos e o placeholder do filtro, todos com 4,5:1 ou mais                                |

### 18.2 O que sobra do vc-seg-01 (XC39)

O aviso não guarda o id da mensagem; o app só pode reconhecê-lo pela
conversa, pelo texto e pela hora. As regras acima preferem deixar um trecho
a apagar o aviso de uma mensagem que continua no canal (o defeito). Ficam:

- **Mesmo texto, mensagem viva.** Duas mensagens iguais na mesma conversa a
  menos de 60 s: excluir uma não leva o aviso que a outra poderia ter
  gerado, enquanto ela existir — o texto do aviso está no canal. Excluída a
  outra, a exclusão dela leva os avisos que restaram.
- **Editada.** O trecho é o texto de antes da edição. Vale só a hora: o
  aviso criado mais de 2 s depois da mensagem (um pedido do PHP lento entre
  gravar a mensagem e o aviso) não é reconhecido, e o trecho antigo fica;
  também fica quando outra mensagem viva da conversa, editada ou de mesmo
  texto, foi criada até 60 s antes do aviso.
- **Pedido lento.** Fora da editada, o aviso criado mais de 60 s depois da
  mensagem não é reconhecido.

Os dois números são constantes do código (`ATRASO_MAX_DO_AVISO_S`,
`JANELA_DA_EDITADA_S`; padrão a confirmar pelo dono, §18.5). O app não grava
trecho (`TRECHO_NAS_NOTIFICACOES = false`): o que sobra vem só de avisos
gravados pelo PHP, até a virada.

### 18.3 Prova dos testes (o defeito de volta faz o teste falhar)

Cada defeito foi reposto sozinho no código desta etapa, o teste do achado
rodado e a reposição desfeita (os roteiros ficaram fora do repositório).
Servidor, `chat-revisao2.test.ts` com `-t` do achado:

- seg2-04 (o UPDATE da edição sem `AND deleted_at IS NULL`): o teste da
  trava falha na primeira rodada — a edição responde 200 e grava o texto na
  mensagem excluída (`expected 200 to be 404`) —, e os 30 pares com a
  edição de 0 a 3 ms depois acham 10 excluídas com texto. Com o código, as
  três rodadas dão 404 e nenhum par deixa texto (o arquivo passou três
  vezes seguidas).
- vc-seg-01 (a busca dos avisos da rodada 2): os 4 testes falham — por
  exemplo, excluir a primeira de duas diretas iguais leva o aviso da
  segunda (`[]` em vez do aviso dela).
- vc-carga-01 (a consulta da rodada 2): 50 001 leituras (o teto é 1 000).

Telas, `chat-revisao2.spec.ts` com `-g` do achado, a web reconstruída com o
`chat.css` da rodada 2 (o #5c636a fixo): o vc-web-01 falha na primeira
medida, o título da seção da barra em `rgb(92, 99, 106)` sobre
`rgb(58, 64, 80)`, 1,70:1. Com o `chat.css` novo, no tema escuro simulado:

| Texto                                                                      | Fundo                                                | Antes (#5c636a) | Depois |
| -------------------------------------------------------------------------- | ---------------------------------------------------- | --------------: | -----: |
| título da seção da barra; hora no cartão das fixadas                       | #3a4050                                              |            1,70 |   5,99 |
| hora da fixada                                                             | amarelo da fixada sobre o escuro (`rgb(78, 72, 53)`) |            1,50 |   5,28 |
| ajuda da Busca, "Voltar ao chat" da Busca e do Explorar, texto do Explorar | #0f172a                                              |            2,93 |  10,33 |

(o "antes" fora do título foi calculado das mesmas cores; o teste para na
primeira falha). No tema claro, o `web1-07` e o `web2-08` continuam
passando com o tom novo.

Os auxiliares de contraste dos e2e do chat passaram para
`e2e/apoio/contraste.ts`: o navegador devolve a cor do `color-mix` como
`color(srgb r g b)` (canais de 0 a 1), que os auxiliares de antes, só de
`rgb()`, liam errado.

### 18.4 Estado final dos requisitos afetados

| Requisito                 | Estado depois da correção                                                                                                  |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| CH18 (polling)            | feito; dois braços de até 200 — a conversa parada lê 1 entrada, a fila atrasada de um canal movimentado ~400 (vc-carga-01) |
| CH20 (editar)             | feito; a já excluída → 403 pela leitura, como o PHP; na corrida com a exclusão, 404 e nada gravado (seg2-04)               |
| CH21, CH25, CH26 (avisos) | feito; os avisos com trecho do PHP saem com a mensagem sem levar o de outra que continua no canal (vc-seg-01, XC39)        |
| Tela (contraste, §13)     | feito; o tom forte vem dos tokens do portal — tema claro e escuro simulado com 4,5:1 ou mais (vc-web-01)                   |

Os demais requisitos ficam como na §17.2.

### 18.5 Decisões do dono e pendências (padrão a confirmar pelo dono)

- **Janelas do reconhecimento dos avisos com trecho:** 60 s depois da
  mensagem e 2 s na editada (constantes do código). Uma janela maior
  reconhece pedidos do PHP mais lentos e cruza com mais mensagens vivas (que
  então seguram o aviso); menor, o contrário.
- **Pendência da integração com a etapa 4:** o tema escuro ainda não existe
  neste ramo; o vc-web-01 injeta os tokens dele. Na integração, rodar o
  mesmo teste com o tema escuro de verdade (escolhido como a pessoa escolhe)
  e conferir no escuro as demais telas do chat.
- D1 a D3 sem mudança (§17.5).

### 18.6 Defeitos do PHP achados

Nenhum novo. O trecho que sobrevive nos avisos é o PDC22.

### 18.7 O que mudou fora do módulo

- **Auxiliar dos e2e** (`apps/web/e2e/apoio/contraste.ts`, novo): razão de
  contraste do WCAG, leitura de `rgb()`, `rgba()` e `color(srgb …)`, e o
  fundo composto dos ancestrais; usado pelo `chat-revisao1.spec.ts` e pelo
  `chat-revisao2.spec.ts`.

### 18.8 Rodada final

Com o código e os testes desta correção, na máquina de desenvolvimento
dividida com outras frentes (os comandos pesados na fila de duas vagas). O
`deploy/vps/` não mudou; o ensaio não foi refeito.

| Comando                                                       | Resultado                                                                                       |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm typecheck`, `pnpm lint`                                 | sem erro                                                                                        |
| `pnpm test` (banco `unificar_chat10_fix3_test`)               | **tudo verde**: shared 75, db 114, documentos 82 e api 1 302 passaram (10 pulados: as medições) |
| `pnpm e2e --workers=2` (`E2E_PORT=4131`, `E2E_PHP_PORT=9131`) | **181 passaram**, sem repetição, inclusive os 11 do `chat-revisao2.spec.ts`                     |
| `pnpm verificar:permkeys`                                     | catálogo em dia (8 módulos, 248 permissões)                                                     |
| `php tests/caracterizacao/verificar.php --banco=…_carac`      | 7 alvos idênticos ao golden (346 divergências aprovadas em `excecoes.json`)                     |

## 19. Fechamento: conferência final

Conferência final da etapa 10 em 24/12/2026: a crítica de completude (o
PHP do módulo, CH1–CH48, o código, os testes e os documentos, item a item),
as lacunas corrigidas com teste, a rodada limpa numa cópia limpa do branch e
a velocidade do porte. Nenhum defeito novo do PHP; nada do PHP mudou.

### 19.1 Crítica de completude

Comparados, tela a tela e rota a rota: os cinco controllers do PHP
(`Chat`, `Channel`, `Api`, `Search`, `Admin`), os modelos, as telas, o
`chat.js`, o roteador (`index.php`, páginas descontinuadas), o
`module.php` (permissões, menu, abas), as notificações (`dm`, `thread`,
`mention`, `channel`), a auditoria, os anexos e os emojis — o chat não manda
e-mail, não exporta nada e não tem rotina no cron do PHP. Contra eles, os
requisitos CH1–CH48, as divergências XC1–XC46, as rotas da §3.1, as telas
da §13 e os testes das §12 a §18. Também os quatro itens que o plano pede no
fechamento de cada etapa (`migracao-total.md`, §5): os padrões de endereço
antigo no tradutor (§3.5, §15.4, `chat-enderecos.test.ts`), o roteiro dos
testadores reescrito ([`roteiro-chat.md`](roteiro-chat.md), §15.3), a lista
de colunas (§10, §14.2) e a rotina no agendador com diferencial contra o
cron do PHP (§15.2).

O que faltava (todos corrigidos, §19.2):

1. **CH31 sem teste de verdade.** O `last_seen_at` de `chat_presence` (que o
   PHP lê até a virada) gravado no máximo uma vez por minuto por pessoa: o
   diferencial comparava só o `status`, e nenhum teste conferia a trava de um
   minuto (`chat:visto:<pessoa>`).
2. **Emojis migrados em `avatars/` (CHAT2) sem teste.** O plano diz que os
   emojis do sistema antigo moram em `uploads/chat/avatars` e os novos em
   `uploads/chat/emojis`; o código trata as duas pastas (endereço público e
   exclusão do arquivo), mas só a de `emojis/` era testada, e nada conferia
   que um caminho fora delas não vira endereço nem é apagado.
3. **Roteiro dos testadores sem a diferença do aviso.** Desde a revisão
   (XC39), o aviso no sino não traz o texto da mensagem; o roteiro, escrito
   na integração, não marcava isso, e a execução automática dele não
   conferia.
4. **Porta fixa no diferencial dos fluxos.** O `chat-fluxos.test.ts` subia o
   PHP sempre na 9102 — o único teste da suíte com porta fixa. Depois do
   merge, duas rodadas do `pnpm test` na mesma máquina (frentes diferentes)
   se chocariam nela.
5. **Documentos desatualizados.** O sumário do `porte-chat.md` parava na §16
   e o título ainda dizia "especificação"; a `arquitetura.md` falava em
   XC1–XC24, PDC1–PDC18, privilégios "por tabela" e "servidor em 22/12"; o
   README não citava as specs das revisões nem as variáveis das medições
   novas; o item 20 da §10 do plano não apontava o padrão adotado.
6. **Roteiro automático parado desde a revisão 1.** Achado ao executar o
   roteiro inteiro na rodada limpa (§19.3): o CHAT-08 esperava o link do
   sino sem o `?entrar=0` que o tradutor passou a pôr no fid1-02 (§16.1,
   XC35). O `chat.spec.ts` foi ajustado naquela rodada; o
   `e2e-ambiente/chat.roteiro.ts`, que não entra no `pnpm e2e`, não — e
   nenhuma rodada depois da integração o executou. O app estava certo; o
   teste é que parava no CHAT-08 e deixava os 12 seguintes sem rodar.

Conferido e sem mudança: as 43 rotas da §3.1 e a matriz de acesso; os textos
das recusas contra o PHP (diferenciais); o tradutor (todos os padrões da
§3.5, com o fragmento `#msg-N`); a lista de colunas da §10 contra o código
(revista na rodada 1, fid1-04); a lista de privilégios por coluna (§14.2,
com o `SELECT` de `chat_mentions` da rodada 2); a rotina e o diferencial
contra o cron; as decisões D1–D7 marcadas como padrão a confirmar; o
`deploy/vps/README.md` §20. Um destino só fica de fora do tradutor nesta
etapa: `index.php?m=chat&page=profile` (o PHP manda ao perfil do núcleo, que
é tela da etapa 3) — o mapa devolve nada até a integração com a etapa 3
(§19.8; na junção, vai a `/app/perfil`, §19.9).

### 19.2 Correções

| Lacuna         | O que mudou                                                                                                                                                                                                                | Teste e prova (o defeito de volta faz o teste falhar)                                                                                                                                                                                                             |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 (CH31)       | Só o teste: o código já usava a trava.                                                                                                                                                                                     | `chat-rotas.test.ts` "CH31: chat_presence.last_seen_at gravado no máximo uma vez por minuto": o primeiro pedido grava; dentro do minuto, polling e pulso não regravam; vencida a trava, regrava. Sem o `NX` da trava, falha (`2026-… ` em vez de `2020-01-01 …`). |
| 2 (CHAT2)      | Só o teste.                                                                                                                                                                                                                | `chat-rotas.test.ts` "CHAT2: emojis migrados em avatars/…": o de `avatars/` tem endereço e sai com o arquivo; o de caminho de anexo fica sem endereço e o arquivo fica. Sem `avatars` na exclusão, falha; com `attachments` aceito no endereço, falha.            |
| 3 (roteiro)    | `roteiro-chat.md`: CHAT-09 marcado com ◆ e o quadro "antes/agora" do aviso sem o texto; `e2e-ambiente/chat.roteiro.ts` confere que o aviso do sino não traz o texto da mensagem direta.                                    | O roteiro inteiro executado de novo contra o app no banco do ambiente de testes (§19.3).                                                                                                                                                                          |
| 4 (porta fixa) | `chat-fluxos.test.ts`: porta livre, como os outros diferenciais; `CHAT_FLUXOS_PORTA_PHP` fixa uma (a rodada final usou 9140).                                                                                              | O diferencial passou com porta livre e com a porta fixa (§19.3).                                                                                                                                                                                                  |
| 5 (documentos) | Sumário e título do `porte-chat.md`; §7.1; parágrafo do chat e pendências em `arquitetura.md`; README (specs das revisões no `estado-global`, `MEDIR_CHAT_GERAL` e `MEDIR_CHAT_PARADA`); `migracao-total.md` §10, item 20. | `docs-ancoras.test.ts` e o `prettier --check`.                                                                                                                                                                                                                    |
| 6 (roteiro)    | `e2e-ambiente/chat.roteiro.ts`: o CHAT-08 espera `/chat/canal/N?entrar=0#msg-M`, como o `chat.spec.ts`. O app não mudou.                                                                                                   | Antes da correção, na cópia limpa: 7 passaram, o CHAT-08 falhou e 12 não rodaram. Depois: os 20 passaram (§19.3).                                                                                                                                                 |

### 19.3 Rodada limpa final

Numa cópia limpa do branch (`git clone` do worktree, `config/config.php`
copiado, sem `node_modules` nem `dist`, bancos recriados,
`pnpm install --frozen-lockfile --offline`), na máquina de desenvolvimento
dividida com outras frentes (os comandos pesados na fila de duas vagas), em
24/12/2026. O `deploy/vps/` não mudou nesta conferência; o ensaio não foi
refeito.

| Comando                                                                                                 | Resultado                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`, `pnpm lint`                                                                           | sem erro                                                                                                                                             |
| `pnpm test` (banco `unificar_chat10_final_test`, `CHAT_FLUXOS_PORTA_PHP=9140`)                          | **tudo verde**: shared 75, db 114, documentos 82 e api 1 304 passaram (10 pulados: as medições), em 9 min                                            |
| `pnpm e2e --workers=2` (`E2E_PORT=4140`, `E2E_PHP_PORT=9140`)                                           | **181 passaram**, sem repetição, em 7,5 min — inclusive os 13 do `chat.spec.ts`, os 10 do `chat-revisao1.spec.ts` e os 11 do `chat-revisao2.spec.ts` |
| `pnpm verificar:permkeys`                                                                               | catálogo em dia (8 módulos, 248 permissões)                                                                                                          |
| Diferenciais do módulo no PHP 8.4 (`PHP_BIN=/opt/php84/bin/php`)                                        | **32 passaram**: `chat-fluxos` 21, `chat-regras` 7, `chat-retencao-semeado` 4                                                                        |
| `php tests/caracterizacao/verificar.php --banco=…_carac` (PHP 8.3)                                      | 7 alvos idênticos ao golden (346 divergências aprovadas em `excecoes.json`)                                                                          |
| `php tests/ambiente/testar.php` (PHP 8.3)                                                               | 199 ok, 0 falha                                                                                                                                      |
| Roteiro dos testadores (`e2e-ambiente/chat.roteiro.ts`) contra o build da cópia, no banco recém-semeado | **20 testes (os 22 casos) passaram** em 1,9 min, depois da lacuna 6 (§19.2); o log da API (`LOG_LEVEL=warn`) ficou vazio                             |

Os bancos, as chaves do Redis, os uploads de teste e a cópia foram apagados
no fim.

### 19.4 Estado final

Todos os requisitos CH1–CH48 estão feitos no servidor e nas telas, com os
testes das §12 a §18 e os desta seção; o estado de cada um está na §15.11,
com as mudanças das revisões nas §16.2, §17.2 e §18.4. Ficam para a virada
(etapa 11), sem nada a portar: a rota pública do `index.php` que responde ao
`chat.js` antigo (CH46, a função já existe e tem teste), o timer da retenção
ligado (CH41/CH43, instalado desligado) e as pastas `uploads/chat/` com o
dono do Node (§14.5).

O app novo já faz, no módulo: canais públicos, privados e diretos (a
conversa direta nunca duplica), mensagens com edição e exclusão na janela,
threads em páginas, menções individuais e coletivas (o aviso vai a quem foi
escolhido), reações, fixadas, favoritos, presença e "digitando" no Redis,
busca com tetos, anexos só para quem participa, a configuração na
Administração central (categorias, emojis, janela de exclusão), a retenção
diária e a exclusão que apaga texto, anexo e avisos — tudo com os mesmos
textos e as mesmas regras do PHP, salvo as divergências da §5.

### 19.5 Decisões do dono (padrão a confirmar pelo dono)

Todas seguem o padrão indicado e estão num lugar só do código, para trocar
sem reescrever:

- **D1 — Retenção (§10, item 20):** rotina diária `chat-retencao` às 03:40,
  depois do backup; apaga as mensagens vencidas de cada canal com prazo (a
  thread sai inteira quando a última resposta vence), os anexos (linha e
  arquivo), o texto das excluídas e os avisos do chat vencidos; nada do
  conteúdo na auditoria, no registro ou no journal. A **conversa direta não
  tem prazo** (como no PHP); proposta, se o dono quiser: um prazo único para
  todas as diretas (§17.5).
- **D2 — Tempo real:** polling HTTP com os intervalos do PHP (2 s / 8 s /
  pulso de 30 s), medido três vezes sob carga com o processo único (§12.3,
  §16.4, §17.4). **SSE não é proposto.** Refazer a medição no VPS de testes
  antes da virada.
- **D3 — Imagem externa:** nunca carregada, só link (LGPD).
- **D4 — Texto da excluída apagado na hora** (a exclusão continua lógica,
  como o PHP grava).
- **D5 — Emoji personalizado até 256 KiB** (o PHP aceita 10 MB).
- **D6 — Auditoria sem conteúdo** (envio, edição e exclusão só com o id).
- **D7 — E-mail fora das respostas** (membros e pesquisa de pessoas).
- **Avisos sem o trecho da mensagem** (`TRECHO_NAS_NOTIFICACOES = false`);
  os avisos com trecho que o PHP gravou saem com a mensagem, reconhecidos
  por janelas de 60 s e de 2 s na editada (§18.2).
- **Tetos novos:** 50 menções por mensagem, 500 membros iniciais, 20 canais
  criados por minuto por pessoa, não lidas contadas até 1 000 ("999+"),
  threads em páginas de 100, busca com uma por pessoa, duas por processo e
  8 s no máximo.
- **Índice `(channel_id, id)` em `chat_messages`:** entra por migração
  versionada, conferida pelo `schema-confere`, quando a medição pedir, sem
  esperar prazo (decisão de 23/12/2026; o PHP tolera o índice; §19.9). Até
  então era proposta para depois do prazo de retorno.
- **Regras de negócio mantidas como no PHP** (§6, fim): qualquer membro usa
  `@todos`; a janela de exclusão vale também para o moderador (salvo a
  exceção configurável); as mensagens de sistema levam o nome de quem entrou,
  saiu ou arquivou e contam como não lidas.

### 19.6 Defeitos do PHP achados

Trinta (PDC1–PDC30, §6), todos corrigidos no app, com teste e
divergência registrada; o PDC7 foi corrigido também no PHP pela U6
(correções urgentes de 23/12/2026; nota da junção, 24/12/2026), e o que
sobra de diferença entre os dois cortes do título está no XC7. **Urgente (LGPD, em produção hoje): PDC20** — o
aviso de resposta na thread chega a quem foi removido de um canal privado
(ou saiu dele), com o nome do canal e o começo da resposta; por decisão do
dono de 24/12/2026, o PHP não é corrigido e o PDC20 fica para a virada (o
app já corrige, XC33). Os outros
tocam LGPD já coberta pelo item 20 (PDC5, PDC8, PDC22: texto na auditoria e
nas notificações, anexo que fica, retenção nunca cumprida), segurança de
baixo impacto (PDC17: conversa direta criada por GET; PDC21: "sair" mostra
o nome de canal privado alheio), avisos à pessoa errada (PDC1, PDC26), perda
de mensagens na tela (PDC6, PDC19), erros 500 (PDC3, PDC7 — este, no PHP,
só até a U6 —, PDC13, PDC18, PDC25), carga (PDC23, PDC30) e acessibilidade (PDC24, PDC27–PDC29). Nenhum
novo nesta conferência.

### 19.7 Velocidade do porte

Números da etapa 10 inteira, para comparar com os portes anteriores
([`porte-documentos.md`](porte-documentos.md#20-velocidade-do-porte), §20;
[`piloto-intranet.md`](piloto-intranet.md#13-velocidade-do-porte), §13) e
conferir a estimativa do plano
([`migracao-total.md`](migracao-total.md#11-estimativa), §5 e §11). Mesmo
critério dos outros: linhas totais e "de código" (sem linha em branco nem
linha só de comentário), contadas nesta conferência por um script de
rascunho sobre o diff de `webapp/` e `deploy/` desde `9ec2aea` (arquivos
novos inteiros; nos alterados, as linhas acrescentadas; sem o
`pnpm-lock.yaml`).

#### 19.7.1 O que foi portado (PHP)

| Parte                                                                                                                   | Arquivos |    Linhas | De código |
| ----------------------------------------------------------------------------------------------------------------------- | -------: | --------: | --------: |
| Controladores (`AdminController`, `ApiController`, `ChannelController`, `ChatController`, `SearchController`)           |        5 |     1 892 |     1 415 |
| Modelos (`Channel`, `Message`, `Model`, `User`)                                                                         |        4 |       936 |       778 |
| Helpers (`AuditLog`, `Auth`, `Autoloader`, `Csrf`, `Database`, `Notification`, `Sanitize`, `Session`, `Upload`, `View`) |       10 |       691 |       507 |
| Entrada (`module.php`, `index.php`, `admin_panel.php`, `config/app.php`)                                                |        4 |       330 |       225 |
| Telas (`views/`: `admin/` 3, `channels/` 3, `chat/` 2, `search/` 1)                                                     |        9 |     1 149 |     1 039 |
| JS e CSS (`assets/chat/chat.js`, `style.css`)                                                                           |        2 |     1 731 |     1 414 |
| SQL (`sql/modules/chat.sql`, `sql/migrations/005_chat.sql`)                                                             |        2 |       467 |       325 |
| **Total portado**                                                                                                       |   **36** | **7 196** | **5 703** |

Fora da conta: o núcleo da etapa 1 que o chat usa sem portar de novo
(notificações, tradutor, auditoria, tarefas, arquivos) e o roteiro antigo
dos testadores (`docs/roteiro-de-testes/chat.md`, reescrito).

#### 19.7.2 O que foi escrito (TypeScript, testes e publicação)

| Código                                                                                                                                                                                  | Arquivos |     Linhas |  De código |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------: | ---------: | ---------: |
| API do módulo (`modulos/chat/`: rotas e rotas da configuração, consultas, mensagens, canais, anexos, presença, regras, retenção, endereços antigos, módulo e comum)                     |       12 |      4 769 |      3 733 |
| Telas (`paginas/chat/`, 13 arquivos; `paginas/admin/chat/`, 2; `estilos/chat.css`)                                                                                                      |       16 |      6 427 |      5 819 |
| Contratos (`packages/shared/src/chat/`)                                                                                                                                                 |        3 |        589 |        420 |
| Schema Drizzle das tabelas `chat_*`                                                                                                                                                     |        1 |        244 |        202 |
| **Total dos arquivos novos**                                                                                                                                                            |   **32** | **12 029** | **10 174** |
| Acréscimos em arquivos que já existiam: núcleo da API (8 arquivos, +81), telas comuns (`main.tsx`, `menus.ts`, `Shell.tsx`, `Sino.tsx`, `api.ts`, `VisaoGeral.tsx`: +185), outros (+18) |       17 |       +284 |            |

| Testes                                                                                                                                                                                  |    Linhas | De código |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------: | --------: |
| Diferenciais contra o PHP (`chat-fluxos`, `chat-regras`, `chat-retencao-semeado` e o harness `diferencial/php/chat.php`)                                                                |     2 130 |     1 809 |
| Integração (`chat-rotas`, `chat-revisao1`, `chat-revisao2`, `chat-tarefas`, as duas medições; os acréscimos em `usuario-do-banco`, `nucleo-arquivos` e `documentos-correcoes`)          |     3 991 |     3 624 |
| Unidade e apoio (`chat-enderecos`, `apoio/chat.ts`; os acréscimos em `implantacao`, `schema-confere` e `servidorPhp`)                                                                   |       526 |       470 |
| E2E (`chat.spec.ts`, `chat-revisao1.spec.ts`, `chat-revisao2.spec.ts`, `apoio/chat.ts`, `apoio/contraste.ts`, a config do ambiente; os acréscimos no apoio, no `preparar` e em 4 specs) |     2 184 |     1 816 |
| Roteiro no ambiente (`e2e-ambiente/chat.roteiro.ts`)                                                                                                                                    |       524 |       466 |
| **Total dos testes**                                                                                                                                                                    | **9 355** | **8 185** |

Publicação: 2 arquivos novos em `deploy/vps` (o timer e o complemento da
retenção, 48 linhas) e +385 linhas em 8 que já existiam (privilégios por
coluna, visões, Nginx, `lib/webapp.sh`, `provisionar.sh`, `smoke-test.sh`,
`ensaio-local.sh`, README §20). Documentos: esta especificação (~2 800
linhas no fechamento) e o roteiro dos testadores (~570).

**Proporções** (linhas de código, arquivos novos, como em Documentos parte 1;
os acréscimos somam ~3% ao código e ~8% aos testes): **1,8 linha de
TypeScript por linha de PHP portada** (Documentos parte 1: 1,7; piloto:
2,9); **1,3 de testes** (Documentos parte 1: 1,8; piloto: 3,7); **3,1 no
total** (Documentos parte 1: 3,5; piloto: 6,6). O servidor (contratos,
schema e API: 4 355 de código) dá **1,3** por linha de PHP do servidor
(3 250: controladores, modelos, helpers, entrada e SQL) — perto da
tradução linha a linha. A tela é que pesa: 5 819 linhas para as 2 453 das
views, do `chat.js` e do CSS (**2,4**), porque o `chat.js` remonta a lista
inteira a cada polling e o app mantém o estado (cursor, thread aberta,
rascunho, lidas, foco, leitor de tela) entre os pedidos.

#### 19.7.3 Testes, por tipo

Os casos da área, contados na rodada limpa (§19.3):

| Tipo                                  |  Testes | Onde                                                                                                                                      |
| ------------------------------------- | ------: | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Unidade                               |      52 | `chat-enderecos` (o tradutor dos endereços antigos); mais os casos do chat em `implantacao` e `schema-confere`, que não se contam à parte |
| Integração da API                     |     124 | `chat-rotas` 81, `chat-revisao2` 25, `chat-revisao1` 14, `chat-tarefas` 4; mais 3 medições que só rodam com `MEDIR_CHAT*`                 |
| Diferenciais contra o PHP (8.3 e 8.4) |      32 | `chat-fluxos` 21, `chat-regras` 7, `chat-retencao-semeado` 4                                                                              |
| E2E (Playwright, build de produção)   |      34 | `chat.spec.ts` 13, `chat-revisao2.spec.ts` 11, `chat-revisao1.spec.ts` 10                                                                 |
| **Total**                             | **242** |                                                                                                                                           |
| Roteiro (fora da suíte)               |      20 | `e2e-ambiente/chat.roteiro.ts`: os 22 casos de [`roteiro-chat.md`](roteiro-chat.md) (CHAT-04 com CHAT-21 e CHAT-20 com CHAT-22)           |

Na rodada limpa o workspace inteiro teve 1 575 casos de Vitest verdes (10
pulados) e 181 de e2e. Por linha de PHP: piloto, 353 testes para 3 457
linhas; Documentos parte 1, 273 para 6 065; chat, 242 para 7 196 — menos por
linha porque cada diferencial de fluxo percorre a mesma conversa nos dois
lados (PHP e app) com várias conferências por caso.

#### 19.7.4 Tempo

Relógio pelas datas dos commits do branch (`git log --format='%ci %s'
9ec2aea..HEAD`) e pela criação do branch (22/12, 19:33, no reflog). As
revisões rodaram as quatro lentes em paralelo, na mesma máquina (duas vagas
para comando pesado) que as revisões e correções de outras frentes; as
janelas incluem essa espera e dois reinícios da máquina (nas telas e no
deploy), que não deu para separar.

| Etapa                                                            | Quando (UTC)              |      Relógio |
| ---------------------------------------------------------------- | ------------------------- | -----------: |
| Especificar e API (a especificação foi escrita junto com a API)  | 22/12, 19:33–22:30        |       2 h 57 |
| Telas                                                            | 22/12 22:30 – 23/12 03:34 |       5 h 04 |
| Deploy                                                           | 23/12, 03:34–12:06        |       8 h 32 |
| Integrar                                                         | 23/12, 12:06–14:46        |       2 h 40 |
| **Construção**                                                   |                           |  **19 h 13** |
| Revisão, rodada 1 (4 lentes), verificação dos achados e correção | 23/12, 14:46–19:05        |       4 h 19 |
| Revisão, rodada 2, verificação e correção                        | 23/12, 19:05–23:58        |       4 h 53 |
| Verificação independente das correções e correção das correções  | 23/12 23:58 – 24/12 02:27 |       2 h 29 |
| Conferência final (esta)                                         | 24/12, 02:27–~03:45       |      ~1 h 18 |
| **Total**                                                        | 22–24/12                  | **~32 h 12** |

Construir levou ~60% do tempo; revisar, verificar e corrigir, ~36%; a
conferência final, ~4% (Documentos parte 1, com a publicação: ~31%, ~65% e
~6%). As revisões
confirmaram 40 defeitos (21 na rodada 1, 19 na rodada 2, contando uma vez os
achados repetidos entre lentes) e a verificação
independente achou 4 correções incompletas (seg2-04, vc-seg-01, vc-carga-01,
vc-web-01); todos corrigidos com teste. A conferência final achou 2
requisitos sem teste, o roteiro automático parado, uma porta fixa e pontos
de documentação — nenhum defeito de código (§19.1).

**Ritmo:** ~7 200 linhas de PHP em ~19 h 13 de construção ≈ **375 linhas por
hora** só construindo (Documentos parte 1, com a publicação: ~1 000). No **nível 1** do plano
(construção, as duas rodadas com as correções e a conferência final: ~29 h 43) ≈ **240 linhas por hora**; no **nível 2** (tudo, com a verificação
independente e a correção das correções: ~32 h 12) ≈ **225** (Documentos
parte 1: ~464 e ~352; piloto: ~190).

**Contra a estimativa** (`migracao-total.md` §5: 7 200 linhas; §11.3,
bloco A a 400–464 linhas por hora): 15,5 a 18 h no nível 1 e 20,5 a 23,8 h
no nível 2 (× 1,32). Saiu ~29,7 h no nível 1 e ~32,2 h no nível 2: **acima
da faixa**, ~65% além da ponta de cima no nível 1 e ~35% no nível 2. A
construção sozinha (19,2 h) já passou a faixa do nível 1: o deploy levou
8,5 h de relógio (com um reinício) e as telas, 5 h. O chat andou no ritmo do
**bloco B** (190 a 310 linhas por hora: 23 a 38 h no nível 1), não no do
bloco A. Para o que falta com tempo real ou com avisos gravados pelo PHP, a
ponta de baixo do bloco A (400) é otimista.

#### 19.7.5 O que foi mais caro

1. **Avisos que o PHP grava sem o id da mensagem** (XC39; seg2-01/fid2-03,
   vc-seg-01; §18.2): para a exclusão levar junto os avisos da mensagem (o
   trecho do texto está neles), o app precisou reconhecê-los pela conversa,
   pelo trecho e pela hora, sem apagar o aviso de outra mensagem viva. Três
   rodadas até fechar, cada uma com testes que gravam os avisos como o PHP
   grava.
2. **Polling e busca sob carga** (carga1-01 a carga1-06, carga2-01 a
   carga2-04, vc-carga-01; PDC23, PDC30): o polling de quem volta atrasado
   a um canal movimentado, as menções resolvidas numa consulta só, os tetos
   e o tempo máximo da busca, o `UNION ALL` pelos dois braços do índice —
   medidos com 50 000 mensagens.
3. **O deploy** (8 h 32 de relógio): privilégios por coluna das dez tabelas
   `chat_*` conferidos pelo próprio MariaDB, o timer da retenção instalado
   desligado, as pastas de anexo e de emoji na caixa da unit, o Nginx e o
   smoke-test — tudo ensaiado.
4. **As telas** (o `chat.js` de 1 276 linhas virou 5 819 de código): três
   ritmos de polling, threads em páginas, "digitando", menções com lista,
   anexos, fixadas, favoritos, leitor de tela (PDC24, PDC27 a PDC29) e o
   contraste no tema escuro simulado (vc-web-01).
5. **Corridas** (seg2-04: edição contra exclusão; a conversa direta que não
   duplica; a presença gravada no máximo uma vez por minuto): cada uma com
   um teste que força a ordem dos pedidos.

#### 19.7.6 O que os portes anteriores barataram

- **O núcleo da etapa 1:** o chat grava os avisos pelo serviço de
  notificações e o sino já os mostrava (só faltou o fragmento `#msg-N` no
  tradutor, §15.4); os padrões de endereço antigo entraram no mapa do
  módulo sem mexer no motor; a auditoria; o executor de tarefas com trava e
  registro, que fez da retenção uma tarefa como as outras, com o
  diferencial contra o cron no molde da limpeza do núcleo; o serviço de
  arquivos para anexos e emojis.
- **Documentos parte 1:** o teto de concorrência por chave (`PorChave`),
  reusado sem mudança pela busca; o envio com arquivo temporário e tetos; o
  `ServidorPhp` e o modelo dos diferenciais de fluxo; o teste
  `usuario-do-banco` que confere os privilégios pelo próprio MariaDB.
- **A infraestrutura de testes:** as contas e o `preparar` do e2e, o
  projeto `estado-global`, o semeador do ambiente de testes (que já tinha o
  chat) e o roteiro antigo dos testadores, reescrito em vez de criado.
- **O deploy das etapas anteriores:** a unit `unificar-tarefa@`, os timers
  desligados até a virada, o `smoke-test.sh` e o ensaio local, que o chat
  só estendeu.

### 19.8 Para o merge com o branch principal

Arquivos compartilhados que esta etapa alterou (o resto é do módulo):

- **Núcleo (API):** `nucleo/modulos.ts` (campo `semTelas`, sem uso agora),
  `nucleo/tradutor.ts` (fragmento seguro dos links antigos, §15.4),
  `nucleo/tarefas/executor.ts`, `tipos.ts` e `src/tarefas.ts`
  (`ContextoTarefa.sinal`, SIGTERM/SIGINT, §16.7), `servidor.ts` (CSP
  `img-src` com as origens do chat), `config.ts` e `.env.example`
  (`CHAT_BUSCAS_*`, `CHAT_BUSCA_TEMPO_MAX_MS`), `modulos/index.ts` (registro).
- **Web:** `main.tsx` (rotas e `ao401`), `menus.ts`, `componentes/Shell.tsx`,
  `componentes/Sino.tsx` (o sino para quando a sessão cai), `api.ts`
  (`enviarAoSair`), `paginas/admin/VisaoGeral.tsx`, `tsconfig.json`;
  `playwright.config.ts` (projeto `estado-global`, `E2E_REDIS_PREFIX`) e a
  config nova `playwright.ambiente.config.ts`.
- **Contratos e schema:** `packages/shared/src/index.ts` (namespace `Chat`),
  `packages/db/src/schema/index.ts` e `schema-confere.test.ts`. O catálogo de
  permissões não mudou (as chaves do chat já vinham do `module.php`).
- **Privilégios e deploy:** `deploy/vps/mariadb/webapp-privilegios.txt` (as
  dez tabelas `chat_*` por coluna), `webapp-visoes.sql` (as duas chaves
  `chat.*`), `nginx/unificar-app.conf`, `lib/webapp.sh`, `provisionar.sh`,
  `smoke-test.sh`, `ensaio/ensaio-local.sh`, o timer e o complemento da
  retenção e o `deploy/vps/README.md` §20.
- **Testes de outros módulos:** `usuario-do-banco.test.ts`,
  `implantacao.test.ts`, `documentos-correcoes.test.ts` (CSP),
  `nucleo-arquivos.test.ts` (só o teste), e2e `shell.spec.ts`,
  `layouts.spec.ts`, `nucleo-auditoria.spec.ts` (módulo da auditoria do e2e
  passou a "planejamento") e `apoio/contas.ts`, `apoio/nucleo.ts`,
  `preparar.ts`.
- **Documentos:** `arquitetura.md`, `README.md`, `migracao-total.md` (§10,
  item 20, e a linha do ritmo na §11.2).

Na integração com outras etapas: o tema escuro de verdade (etapa 4) — rodar
o `vc-web-01` com ele (§18.5); `page=profile` no tradutor do chat apontando
para a tela de perfil da etapa 3 (§19.1); quando todos os módulos tiverem
telas que auditem, trocar o `MODULO_AUDITORIA_E2E` (§13.5); a trava das
tarefas por banco (`unificar:tarefa:<banco>:<nome>`, achado do núcleo só
relatado, §15.8).

Na junção com o principal (24/12/2026, §19.9): o tema escuro de verdade e o
`page=profile` foram feitos, a trava por banco veio pronta do núcleo, e o
`MODULO_AUDITORIA_E2E` mudou de novo (para "meu"), porque o Planejamento já
audita no principal.

### 19.9 Junção com o branch principal (24/12/2026)

O merge em `integra/10` acertou o que a §19.8 listava:

- **Decisão sem prazo de retorno** (23/12/2026): notas datadas no começo
  do documento, no D4, no XC8, nas §15.6, §15.8 e §16.5 e na §19.5. O
  esquema e os formatos do chat valem para o PHP até a virada; depois, mudam
  por migração versionada. O índice `(channel_id, id)` de `chat_messages`
  entra assim quando a medição pedir (conferido pelo `schema-confere`; o PHP
  convive com um índice a mais); a gravação de `chat_presence` (só para o
  PHP) pode sair depois da contingência R2 (manhã de D+1) se não servir a
  mais nada; a exclusão lógica (`deleted_at`) continua, sem obrigação. O
  passo 6 do `chat-retencao-semeado.test.ts` (o retorno R1: o cron do PHP
  sobre o que o Node deixou) saiu; a troca do executor segue provada pelos
  passos 1 a 5, e a conferência de que o arquivo do anexo vencido sumiu
  passou para o passo 3. Procurados no documento e nos testes da etapa:
  "prazo de retorno", "retorno ao PHP", "PHP de retorno" e "R1"; o que sobra
  são as notas datadas que contam a decisão.
- **Sinal de parada das tarefas** (§16.7): os dois lados o tinham
  acrescentado. Fica o `ContextoTarefa.parar`, obrigatório, do principal
  (carga2-05 do núcleo); a `chat-retencao` lê `ctx.parar` entre os lotes; o
  comando das tarefas continua parando no SIGINT (Ctrl+C) além do SIGTERM,
  com a mensagem `tarefaInterrompida(nome, 'SIGINT')`.
- **Trava por banco** (§15.8): o nome da trava do núcleo no principal leva
  o MD5 do banco; a `chat-retencao` pega a trava pelo núcleo e segue o mesmo
  nome. O `segurarRetencaoDoTeste` (`test/apoio/chat.ts`) continua: os dois
  arquivos que rodam a tarefa usam o mesmo banco de teste.
- **Tradutor**: um `FRAGMENTO_SEGURO` só, que aceita o token da redefinição
  de senha (XA2, etapa 3) e o `msg-N` do chat (§15.4) e descarta o resto.
  `index.php?m=chat&page=profile` vai a `/app/perfil` (exato), a tela de
  perfil da etapa 3, como o PHP (`modules/chat/index.php:39-41` manda a
  `m=auth&a=profile`): caso no `chat-enderecos.test.ts` e, contra o PHP de
  verdade, no `nucleo-tradutor.test.ts` (o 302 para o perfil do núcleo e o
  mesmo destino nos dois endereços).
- **Base dos uploads** (XA4 da etapa 4, `nucleo/uploads.ts`): o endereço
  dos emojis (`urlDoEmoji`) e as duas pastas do chat no `img-src` da CSP do
  app inteiro (`fontesDeImagemDoChat`) eram montados do `LEGACY_URL` direto.
  Com `UPLOADS_URL=/uploads` (o `webapp.env` da virada), a CSP continuava
  listando o endereço do PHP e os emojis apontavam para ele — o
  `aparencia.test.ts` ("logos da base dos uploads") falhou no `pnpm test`
  da junção. Passaram a `baseDosUploads`/`baseAbsolutaDosUploads`, como os
  logos e as imagens dos layouts: com `UPLOADS_URL` vazio, o mesmo
  `<LEGACY_URL>/uploads` de antes. Teste: `chat-emojis-uploads.test.ts`
  (falha sem a correção).
- **Configuração na Administração**: os painéis vêm do `/me` (etapa 3,
  `paineisNaTela`); o chat entrou em `TELAS_DOS_PAINEIS`
  (`paginas/admin/paineis.tsx`) com as abas categorias, emojis e mensagens,
  e o `PainelChat` continua com a moldura própria. O item de menu próprio do
  branch (`paineisDosModulos`, `abasDoPainelDoChat`) saiu.
- **Contraste com o tema escuro de verdade** (etapa 4): as telas do chat
  entraram nos laços do `aparencia-juncao.spec.ts` (claro, escuro e
  automático com o aparelho escuro): a lista de canais com não lidas, o
  canal com mensagens (uma fixada, uma excluída e uma thread), os painéis da
  thread, das fixadas e dos membros, explorar, novo canal, editar,
  configurações, a confirmação e a conversa direta, a busca com resultado e
  as três abas da configuração. No escuro, três peças ficavam abaixo de
  4,5:1: os itens da lista (4,36:1) — a regra do link comum do conteúdo do
  portal (web2-03 da etapa 4) tem especificidade maior que a do chat e os
  pintava com a cor de link —, o item aberto (3,08:1: a primária escura,
  que no escuro é clareada, sobre o fundo suave) e o "1 resposta" da thread
  (3,62:1: a primária pura sobre a mensagem). No `chat.css`, os itens voltam
  às cores do chat por uma regra dentro de `.portal-main`, o item aberto
  usa a metade da primária escura com a metade do texto do tema (4,7:1) e o
  link da thread 70% da primária com o texto (5,2:1), como a camada de
  contraste do portal; no claro, os mesmos tons escurecem. Sem a correção,
  o laço do escuro falha nessas três peças. O vc-web-01 (tema simulado,
  `chat-revisao2.spec.ts`) continua, como prova de que os tons saem dos
  tokens.
- **e2e da auditoria**: o `MODULO_AUDITORIA_E2E` do branch ("planejamento")
  já tem telas que auditam no principal: as linhas que os e2e do
  Planejamento deixam entravam no filtro e no "Mais antigos" do
  `nucleo-auditoria.spec.ts`. Passou a "meu" (Meu espaço, etapa 8, sem tela
  no app); quando a etapa 8 tiver telas, trocar de novo (ou por um módulo só
  de teste).
- **Playwright**: ficam as faixas do principal (`chromium`, `manutencao`,
  `chromium-sozinho`, `modulo-desligado`, `exclusivos-marcados` e
  `exclusivos` como "teardown" do projeto vazio `base`) e o `E2E_REDIS_PREFIX`
  dele. O projeto `estado-global` do branch saiu: o `chat.spec.ts` e os dois
  de revisão rodam na faixa `chromium`, que tem um worker (um de cada vez,
  nunca um ao lado do outro: usam as mesmas contas e apagam os canais
  "e2e-" no fim); nenhum deles conta o que é de todos.
- **Deploy**: as dez tabelas `chat_*` por coluna ao lado das da parte 2 de
  Documentos, Manutenção, Planejamento, Aparência e Enfermagem
  (`webapp-privilegios.txt`; nenhuma tabela do chat em
  `TABELAS_FORA_DO_NODE`); as chaves `chat.*` na limpeza da visão das
  configurações; a seção 8 do `smoke-test.sh` passa a ser a
  `conferir_tarefas` do principal, com a `chat-retencao` nas esperadas, o
  prazo de 26 h (o timer diário) e a conferência do complemento
  `ReadWritePaths`, coberta pelo caso carga1-05 do `executor-unico.test.ts`;
  o `ensaio-local.sh` roda a 4b da Manutenção e a retenção do chat; o
  `deploy/vps/README.md` §20 tem as duas listas.
- **Ordem do menu**: o chat entra pela `sort_order` dos módulos (Documentos
  10, Comunicação 20, Manutenção 40): `layouts.spec.ts` e `shell.spec.ts`
  com as listas dos dois lados. As três referências do
  `aparencia-visual.spec.ts` (galeria clara e escura, tela de Aparência)
  foram regravadas no projeto `exclusivos`: o menu ganhou "Comunicação" no
  topo e na lateral (a galeria escura passava de 0,3% de pixels diferentes);
  conferidas na tela, o resto é o que o principal já desenhava.
- **Início vazio** (AP28 da Aparência): a conta `semAcesso` do e2e tem
  `chat.view` desde o piloto e, com as telas da Comunicação, passou a ver o
  chat no Início; o caso "sem nenhum módulo" do `aparencia.spec.ts` usa a
  conta nova `semModulo` (sem concessão nenhuma). Os outros arquivos que
  usam a `semAcesso` olham só os próprios módulos.
- **Correções urgentes U6 a U8** (23/12/2026; ajuste da revisão da
  junção): a U6 corta o título das notificações na gravação central do PHP
  (`Notifications::caber()`), por onde o chat grava todo aviso. O PDC7
  deixou de ser defeito vivo do PHP (o envio com nome de canal longo
  responde 200 e grava o aviso), e o XC7 registra só o que ainda diverge
  entre os dois cortes: caractere fora do BMP e `\r`, `\n` ou `\0` no
  título. Testes, no PHP 8.3 e no 8.4: o `chat-regras.test.ts` compara o
  `tituloDoAviso` com o `caber()` de verdade (iguais em texto do BMP sem
  quebra de linha; as diferenças, caso a caso), e o `chat-fluxos.test.ts`
  ganhou o passo "canal de nome longo", que falha com o `add()` sem o
  `caber()`. A U7 e a U8 não tocam o chat.

### 19.10 Junção da etapa 6b: o cursor depois da escolha (rev6b-01)

O "conversa entre duas pessoas" do `chat.spec.ts` caiu de vez em quando na
rodada da junção da etapa 6b (no e2e do ensaio e em 2 de 3 rodadas
isoladas): a mensagem chegava como "oi @Ana.Conversa o bem?tud". O defeito
era do app, não do teste. Ao escolher a menção, inserir um emoji ou citar,
o `Compositor.tsx` devolvia o cursor num `requestAnimationFrame`: o que se
digitasse antes desse quadro ia para o fim do texto, e o quadro puxava o
cursor de volta para depois da menção, de modo que o resto entrava no meio.
Acontecia com o Playwright e acontece com uma pessoa num aparelho lento, em
que o quadro demora mais que o intervalo entre as teclas, quando escolhe a
menção pelo teclado e continua digitando.

- **Correção:** o cursor é posto no commit do React (`useLayoutEffect`,
  `cursorPendente`), antes de qualquer tecla seguinte. O quadro seguinte só
  devolve o foco à caixa quando outro elemento o levou (o seletor de emoji o
  devolve ao botão que o abriu, ao fechar), sem mexer no cursor. A primeira
  saída da junção (o teste esperar um quadro antes de digitar) foi desfeita.
- **Teste:** o "conversa entre duas pessoas" prende os quadros da página
  (`segurarQuadros` e `soltarQuadros`) da escolha até o meio da digitação e
  confere o texto da caixa. Com o cursor num quadro, a caixa fica com
  "oi @Ana.Conversa o bem?tud" e o teste falha (provado no build de antes da
  correção). O teste do emoji personalizado confere que a caixa retoma o
  foco depois da escolha.
