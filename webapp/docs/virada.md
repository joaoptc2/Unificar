# A virada — etapa 11 da migração total (preparação)

Este documento é a especificação e o registro da **etapa 11** do plano da
migração total ([`migracao-total.md`](migracao-total.md), §5, linha 11; os
blocos "Etapa 11: ..." da §5; a §6 com o que sai da convivência; a §7.4 dos
gabaritos congelados; a §8 inteira; e a §10 com as decisões do dono): tudo o
que tem de estar pronto, testado aqui e ensaiado antes do dia D, e o
**runbook** do dia, da contingência R2 e da limpeza de D+1.

Nada desta etapa roda na produção: o que é da produção sai como consulta só
de leitura em `sql/consultas/`, como script que só grava com `--aplicar` (e
por padrão só mostra o que faria) ou como passo deste runbook, que o dono do
sistema (ou a TI, com a ordem dele) executa no dia.

Convenções, como nos portes:

- **V1..** — requisitos desta etapa (o que foi feito, onde e o teste que o
  prova). Os grupos da etapa acrescentam os seus em sequência.
- **DV1..** — decisões desta etapa, todas como **padrão aplicado**: o dono
  pode trocá-las; cada uma diz o que muda se for trocada. As que precisam de
  resposta antes do D estão também na [§10](#10-o-que-o-dono-do-sistema-precisa-decidir-ou-fazer-antes-do-d).

Decisões do dono que mandam aqui: **23/12/2026** — migração total sem prazo
de retorno ao PHP (o R1 foi abolido); a única contingência é o **R2**
(restaurar o retrato e voltar ao PHP) até a manhã de D+1 ("Manter a rede");
"Deixa para o app novo"; e-mail com 60 min entre tentativas (XN31).
**24/12/2026** — "Não precisa se preocupar com o sistema atual, apenas com o
novo": nenhuma correção no PHP de produção (os defeitos do PHP ficam
registrados como PD\* e corrigidos só no app); o PHP continua referência nos
diferenciais e no `verificar.php`. **27/12/2026** ("Aprovo") — lembrete da
agenda como aviso no sino; Assistente e e-mail pessoal atrás de interruptores
(o corte no D é desligar); modelos e preços do Assistente só de configuração.

## Sumário

1. [Escopo e grupos](#1-escopo-e-grupos)
2. [Requisitos](#2-requisitos)
3. [Decisões (padrão aplicado)](#3-decisões-padrão-aplicado)
4. [As migrações do D](#4-as-migrações-do-d)
5. [Os privilégios do Node](#5-os-privilégios-do-node)
6. [Conferências de dados, estrutura e arquivos](#6-conferências-de-dados-estrutura-e-arquivos)
7. [Runbook do dia D](#7-runbook-do-dia-d)
8. [Contingência R2 até a manhã de D+1](#8-contingência-r2-até-a-manhã-de-d1)
9. [Limpeza de D+1](#9-limpeza-de-d1)
10. [O que o dono do sistema precisa decidir ou fazer antes do D](#10-o-que-o-dono-do-sistema-precisa-decidir-ou-fazer-antes-do-d)
11. [Estado](#11-estado)

## 1. Escopo e grupos

A etapa 11 foi dividida em grupos, cada um com os seus itens e os seus
requisitos neste documento:

| Grupo              | O que entrega                                                                                                                                                                                                                                                                                                                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| banco-e-dados      | as migrações do D em `sql/migrations/node/` e o executor das duas pastas; os dois bancos de teste; a origem `migracao-do-d` dos privilégios; os GRANT da Aparência; o levantamento dos privilégios; o `schema-confere` de produção; a medição das migrações do D; a consulta de dados da virada; a conferência dos arquivos referenciados (V1–V12) |
| (grupos seguintes) | o modo "instalado sem publicar" e o modo "sem PHP" do deploy, o Nginx e o PHP-FPM depois da virada, as rotinas sem dupla execução, o e-mail, os endereços antigos, os gabaritos congelados, o ensaio, a contingência R2 e a limpeza (os passos do runbook que ainda dizem "a escrever")                                                            |

## 2. Requisitos

| Id      | Requisito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Onde                                                                                                                                                                                                                                  | Teste                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **V1**  | O executor de migrações do Node lê `sql/migrations/` e depois `sql/migrations/node/` (as migrações do D), grava em `schema_migrations` o nome `node/<arquivo>`, roda as de cima primeiro; `--status`, `--aplicar`, a tela de Atualizações, o aviso do topo e o checkup mostram as duas; `--marcar-todas` (instalação nova) marca só as de cima e deixa as do D para o `--aplicar`; a restauração (`comparar_migracoes`) conta as duas; o `webapp_construir` leva a subpasta para a versão (`cp -a`); o PHP (`migrate.php`, a tela dele) continua sem enxergar a subpasta                                                                                            | `apps/api/src/admin/migracoes.ts`, `apps/api/src/migracoes.ts`, `deploy/vps/lib/comum.sh` (`comparar_migracoes`), `deploy/vps/lib/webapp.sh` (`webapp_construir`)                                                                     | integração `migracoes-do-d` (pasta temporária com uma de cima e uma em `node/`: a de cima primeiro, `node/...` gravado, a segunda vez sem pendência, a tela lê as duas, `--marcar-todas` só as de cima; `php scripts/migrate.php --status` no banco do app sem pendência e sem `node/`); diferencial `admin-calculos` (o PHP e o Node na parte que o PHP enxerga); `implantacao` (restauração conta `node/`) |
| **V2**  | Dois bancos de teste: o **do app** (`DB_NAME`), criado do `sql/` com as migrações do D aplicadas pelo executor do Node, onde rodam o `schema-confere`, a integração e o e2e; e o **dos diferenciais** (`DB_NAME_DIFERENCIAL`, padrão `<DB_NAME>_dif`), sem elas, onde o PHP roda como especificação. `scripts/bancos-de-teste.mjs` recria os dois (recusa nome sem "test"); o vitest da API tem os projetos `app` e `diferencial`; o `e2e/preparar.ts` para se o banco do e2e não tiver as do D                                                                                                                                                                     | `webapp/scripts/bancos-de-teste.mjs`, `apps/api/vitest.config.ts`, `apps/web/e2e/preparar.ts`, `webapp/README.md` ("Banco e Redis dos testes")                                                                                        | suíte da API verde com os dois bancos (projeto `diferencial`: 113 arquivos no banco sem as do D); `schema-confere` "sem as migrações do D, o schema-confere reprova" (a coluna da 002 e os índices da 003 e da 004 aparecem, e nada mais)                                                                                                                                                                    |
| **V3**  | `001_rh_cid_fora_do_historico_e_da_agenda.sql` e `003_meu_solicitacoes_indice_do_formulario.sql` em `sql/migrations/node/`, sem mudar o SQL (só o comentário); o índice `idx_meu_sol_form` no Drizzle (`meuSolicitacoes`) e no `schema-confere`; `webapp/packages/db/migracoes-do-d/` não existe mais                                                                                                                                                                                                                                                                                                                                                               | `sql/migrations/node/`, `packages/db/src/schema/meu.ts`, `apps/api/src/modulos/rh/comum.ts`                                                                                                                                           | integração `migracoes-do-d` (as quatro aplicadas duas vezes numa cópia do banco do app), `rh-revisao1` (o CID some do histórico e da agenda; a frase, os dias e a data ficam), `meu-revisao2-organizacao` (o EXPLAIN de "Meus formulários" usa `idx_meu_sol_form`); `schema-confere` verde                                                                                                                   |
| **V4**  | `002_rh_agenda_ligada_as_ferias.sql` em `sql/migrations/node/` com o que depende dela: `rh_schedules.vacation_id` no Drizzle (com a chave e o índice) e no `schema-confere`; `ferias.ts` cria o bloco com a coluna e acha o bloco pela coluna (ou, nos antigos sem ela, pelo título exato `Ferias: ... [vac:N]`), ao aprovar, editar (mover) e excluir; a anonimização acha o bloco do mesmo jeito; `SELECT(vacation_id),INSERT(vacation_id)` na lista com a origem `migracao-do-d` (nenhum código a altera: sem `UPDATE`); o anonimizador da cópia apaga `rh_schedules` inteira (a coluna vai junto)                                                               | `sql/migrations/node/002_...`, `packages/db/src/schema/rh.ts`, `apps/api/src/modulos/rh/ferias.ts`, `apps/api/src/modulos/rh/anonimizacao.ts`, `deploy/vps/mariadb/webapp-privilegios.txt`, `scripts/anonimizar-copia.php`            | integração `migracoes-do-d` (aprovar, editar e excluir criam, movem e apagam o bloco pela coluna; o título editado na agenda não solta o bloco; um bloco antigo só com `[vac:N]` é reconhecido e o de outras férias com o mesmo fim fica); `rh-parte-b-fechamento` (a migração liga só pelo fim exato e é idempotente); diferenciais `rh-parte-b-fluxos` e `rh-parte-d-fluxos` (DV2); `usuario-do-banco`     |
| **V5**  | Migração do D `004_notificacoes_indice_da_deduplicacao.sql`: o índice `idx_notif_dedup (user_id, module, title, created_at)` que serve às duas conferências de "aviso já dado" — o conselho do RH (`user_id IN`, `module`, `title`, `link`, `created_at`) e a repetição dos avisos da Manutenção (`user_id`, `module`, `type`, `link`, `title`, faixa de `created_at`); no Drizzle e no `schema-confere`; comentários das duas rotinas atualizados                                                                                                                                                                                                                  | `sql/migrations/node/004_...`, `packages/db/src/schema/nucleo.ts`, `apps/api/src/modulos/rh/rotinaParteB.ts`, `apps/api/src/modulos/manutencao/rotina.ts`                                                                             | integração `migracoes-do-d` (60 mil notificações: o EXPLAIN FORMAT=JSON das duas consultas usa `idx_notif_dedup` com `user_id, module, title, created_at`); idempotente                                                                                                                                                                                                                                      |
| **V6**  | Origem nova `migracao-do-d` na `webapp-privilegios.txt` para tabela ou colunas que só nascem nas migrações do D: o `webapp_sql_privilegios` dá a linha se a tabela e todas as colunas já existem e a pula com aviso se não (instalação de T-7; e depois do D um provisionar comum não perde o GRANT no `REVOKE ALL`); a etapa nova `privilegios` do `provisionar.sh` (só pedida por nome: `--somente privilegios`) é o passo pós-migração, que **exige** as linhas do D; origem desconhecida continua recusada; o helper de privilégios e o `usuario-do-banco` entendem a origem (linhas somadas por tabela)                                                        | `deploy/vps/lib/webapp.sh` (`webapp_sql_privilegios`), `deploy/vps/provisionar.sh` (`webapp_banco`, `etapa_privilegios`), `apps/api/test/apoio/privilegios.ts`                                                                        | `implantacao` (antes da coluna: pulada com aviso; `exigir`: erro; depois: o GRANT da coluna; origem inventada recusada; o passo pós-migração no provisionar); `usuario-do-banco` (a linha do D só cita colunas que nascem numa migração de `node/` e não estão no `sql/` do PHP)                                                                                                                             |
| **V7**  | Aparência no usuário do banco do Node: `brand_themes` por coluna (`SELECT(id,name,description,values_json,is_snapshot)`, `INSERT(name,description,values_json,is_snapshot,created_by)`, `UPDATE(applied_at)`, `DELETE`); a visão `unificar_webapp_configuracoes` enxerga `brand.%`; `doc_hospitals` `SELECT(id,name,is_active,deleted_at)`; `TABELAS_FORA_DO_NODE` vazio no checkup (sem "Faltam tabelas")                                                                                                                                                                                                                                                          | `deploy/vps/mariadb/webapp-privilegios.txt`, `deploy/vps/mariadb/webapp-visoes.sql`, `apps/api/src/admin/checkup.ts`                                                                                                                  | `usuario-do-banco` ("Aparência ... com esse usuário": salvar a marca, imagem e retirada, temas — salvar, listar, valores, aplicar, excluir —, unidades e restaurar, todos 200 com o usuário restrito; o checkup procura todas as tabelas do schema); `aparencia-revisao1` (o GRANT por coluna)                                                                                                               |
| **V8**  | Levantamento dos privilégios com um usuário-sonda que começa com a lista: o que o banco recusa e o que é usado (userstat e `general_log` só durante o comando, no banco de teste) e o que fica sem uso; resultado na [§5](#5-os-privilégios-do-node). **Parcial**: a rodada do e2e inteiro está feita (0 recusas); os cortes ficam para depois da rodada com as rotinas (DV9)                                                                                                                                                                                                                                                                                       | `webapp/scripts/levantar-privilegios.mjs`                                                                                                                                                                                             | e2e inteiro com a API na sonda: 0 `command denied` em 599 testes; relatório na §5                                                                                                                                                                                                                                                                                                                            |
| **V9**  | A comparação do `schema-confere` (cada tabela do Drizzle × `information_schema`: colunas, ordem, tipo, nulidade, índices declarados, colação `utf8mb4_unicode_ci` — `utf8mb4_bin` só nas colunas JSON do MariaDB — e, nas tabelas conferidas por inteiro, padrões, índices exatos, chave primária e chaves estrangeiras) é uma função compartilhada, usada pelos testes do vitest e pelo comando de produção `dist/schema-confere.js`; o atalho `sudo unificar-schema-confere` (conta de DDL; saída só com nomes; código 0/1) e o `--estrutura ARQUIVO.sql` (T-7: o dump `--no-data` da produção num banco descartável, com as do D aplicadas, conferido e apagado) | `packages/db/src/conferir.ts`, `apps/api/src/schemaConfere.ts`, `apps/api/scripts/build.mjs`, `deploy/vps/schema-confere.sh`, `deploy/vps/provisionar.sh` (`webapp_operador`), `deploy/vps/lib/webapp.sh` (`webapp_comando_operador`) | `schema-confere*` (os testes passam pela função; a colação de todas as tabelas; `conferirSchema` sem diferença no banco do app e com as do D no banco dos diferenciais); integração `schema-confere-comando` (0 no banco do app; 1 nomeando a coluna alterada de propósito; 1 no banco sem as do D; 3 sem a conta); `implantacao` (o `--estrutura` recusa dump com `USE`/`CREATE DATABASE` ou com dados)     |
| **V10** | Medição das migrações do D: aplica uma a uma, com uma conta descartável que tem exatamente o GRANT da conta de DDL do servidor (nunca root), sobre um banco semeado com o volume das medições (`--semear`: 400 mil pedidos do Meu espaço, 200 mil notificações de 20 gestores, 20 mil registros e 20 mil compromissos do RH com o padrão do CID, 20 mil férias com o bloco antigo) e imprime o tempo de cada uma e o do `schema-confere`; o mesmo script serve ao nível 3 (sem `--semear`, na cópia do `unificar-restaurar-ensaio --manter`)                                                                                                                        | `deploy/vps/medir-migracoes-do-d.sh`                                                                                                                                                                                                  | rodado localmente (nível 1), tempos na [§4](#4-as-migrações-do-d); recusa banco sem "test"/"teste"/"ensaio" e `--semear` fora de banco de teste (conferido à mão; `shellcheck`)                                                                                                                                                                                                                              |
| **V11** | Consulta só de leitura `sql/consultas/virada-dados-producao.sql` (T-7 e T0): só contagens por conferência, tabela e coluna, sem valor — flags fora de 0/1, datas zeradas ou inválidas, texto com dupla codificação, hash fora de `$2y$` (e custo diferente de 12), JSON inválido, caminho de arquivo fora do formato, as chaves de `settings` que o Node usa (`security.session_epoch`, `default_hospital_id`, `mail.*`, `cleanup.%_days` fora de dígitos, marca e tema, `cron.last_run_at`) e contas do e-mail pessoal com segurança "nenhuma"                                                                                                                     | `sql/consultas/virada-dados-producao.sql`                                                                                                                                                                                             | integração `virada-dados-consulta` (rodada pelo cliente `mariadb`: banco limpo → tudo 0, com um nome em caixa alta com "Ã"; cada caso semeado acende só a sua linha; o valor semeado nunca aparece na saída; só `SELECT` e `SET`)                                                                                                                                                                            |
| **V12** | Comando só de leitura `dist/arquivos-conferir.js` (atalho `sudo unificar-arquivos-conferir`, como o dono de `uploads/`, nunca root): cada coluna de caminho de arquivo (Documentos, layouts, marca, avatares, chat, RH com o anexo do canal, Manutenção), lida como o app a lê (`caminhoDoToken`), com existentes e faltando; e os órfãos por pasta de envio (`uploads/chat/attachments` incluída); a saída só tem tabela, coluna, rótulo da pasta e contagens                                                                                                                                                                                                      | `apps/api/src/arquivosConferir.ts`, `deploy/vps/arquivos-conferir.sh`                                                                                                                                                                 | integração `arquivos-conferir` (pastas temporárias: um faltando e um órfão por raiz aparecem; token fora do formato contado à parte e nunca seguido; nenhum nome nem caminho na saída; nada gravado no disco nem no banco; tabela ausente não derruba a conferência)                                                                                                                                         |

## 3. Decisões (padrão aplicado)

| Id      | Decisão (padrão aplicado)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Se o dono escolher outra coisa                                                                                                                                                                                                                 |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **DV1** | As migrações do D gravam em `schema_migrations` com o prefixo `node/` (o nome do arquivo relativo à pasta de cima), e o `--marcar-todas` do Node marca só as de cima: uma instalação nova sai do `sql/schema.sql` (sem as do D) e o `--aplicar` seguinte roda as do D, como no dia D.                                                                                                                                                                                                                                                                           | Gravar sem o prefixo pediria nomes que nunca colidam com os de cima, e o `--marcar-todas` marcando também as do D deixaria uma instalação nova sem elas.                                                                                       |
| **DV2** | Os diferenciais cujo ponto uma migração do D muda (a 002: o bloco de férias ligado pela coluna) são **dois arquivos**, `rh-parte-b-fluxos` e `rh-parte-d-fluxos`; eles rodam no banco do app (o PHP tolera a coluna, DR109) com a coluna como divergência declarada em cada comparação (o app liga, o PHP deixa nula). Os outros 113 arquivos de diferencial rodam no banco sem as do D. Não se reescreveram os dois para "cada lado no seu banco": o que muda é só a coluna, e a interoperação deles (abrir do outro lado) é a da convivência, que acaba no D. | "Cada lado no seu banco, das mesmas sementes" (ou o gabarito congelado da §7.4) para esses dois: o lado do Node com uma segunda conexão no banco do app e as sementes repetidas; a interoperação desses passos sai (só existe na convivência). |
| **DV3** | Um índice só para as duas deduplicações: `(user_id, module, title, created_at)`, com o título no lugar do tipo que a porte-manutencao previa (`user_id, module, type, created_at`): o RH não filtra o tipo, e na Manutenção o título também vai por igualdade (mais seletivo que o tipo). O EXPLAIN das duas usa as quatro partes.                                                                                                                                                                                                                              | Dois índices (o previsto para a Manutenção e um para o RH): mais espaço e mais escrita em cada aviso, sem ganho nas consultas de hoje.                                                                                                         |
| **DV4** | A linha `migracao-do-d` entra sozinha no `provisionar` comum assim que a coluna existe (modo "auto"), e o passo pós-migração (`--somente privilegios`) a exige. Assim um `provisionar --somente webapp` depois do D não tira o GRANT da coluna no `REVOKE ALL`.                                                                                                                                                                                                                                                                                                 | Só com a opção explícita: cada provisionar depois do D teria de lembrar dela, ou a API perderia o acesso à coluna.                                                                                                                             |
| **DV5** | `rh_schedules.vacation_id`: `SELECT` e `INSERT`, sem `UPDATE` (nenhum código altera a coluna; editar as férias apaga e cria o bloco, e a edição pela agenda não mexe nela). O título do bloco continua `Ferias: {nome} [vac:{id}]` (o que a agenda mostra desde o PHP).                                                                                                                                                                                                                                                                                         | Dar `UPDATE(vacation_id)` só quando um código passar a mudá-la (com teste).                                                                                                                                                                    |
| **DV6** | O `schema-confere` no servidor é um comando de produção no `dist/` (a mesma função dos testes), pela conta de DDL; em T-7 roda sobre a estrutura da produção (`--estrutura`, dump `--no-data` num banco descartável, com as do D aplicadas). Não se leva o dump a uma máquina com o vitest (a outra opção da §8.11, passo 10).                                                                                                                                                                                                                                  | Levar o dump para fora: o dump sem dados não tem dado pessoal, mas tem a estrutura inteira, e o tempo do caminho entraria na janela.                                                                                                           |
| **DV7** | A conferência de arquivos roda como o dono de `uploads/` (o usuário do PHP antes do D, o do Node depois do modo "sem PHP"), com a conta de DDL só para ler; nunca como root.                                                                                                                                                                                                                                                                                                                                                                                    | Como root: leria tudo sem depender das permissões, mas o código do Node rodaria com privilégio.                                                                                                                                                |
| **DV8** | Os prazos de guarda gravados pelo Node (DA7) e a visão de contas sem administradores (§10, item 7; DA2) ficam como hoje no levantamento dos privilégios: a visão de configurações continua aceitando `cleanup.audit_days` e `cleanup.doc_history_days` como a tela do PHP, e a de contas continua sem enxergar administradores.                                                                                                                                                                                                                                 | DA7 fechado: a visão só aceita do Node valores que não encurtam a guarda (uma linha a mais na visão e um teste). Visão de contas com administradores: a troca de senha de admin passa a exigir a senha atual e o 2FA na rota.                  |
| **DV9** | O levantamento dos privilégios (V8) não corta nada nesta rodada: o e2e não percorre as rotinas, o primeiro login pelo Moodle, a caixa de e-mail pessoal, o Assistente nem a anonimização, que usam linhas que ele marcou como "sem uso"; cortar por ele quebraria esses fluxos no VPS. Os cortes esperam a rodada com as rotinas e esses fluxos na sonda.                                                                                                                                                                                                       | Cortar já o que o e2e não usa: a API recusaria as rotinas e esses fluxos com "command denied" no VPS.                                                                                                                                          |

## 4. As migrações do D

As que o PHP não tolera ou que só o app aplica, em `sql/migrations/node/`
(o PHP não enxerga a subpasta). Rodam no passo 10 do runbook (T0), pelo
executor do Node com a conta de DDL, **depois** que o PHP para de gravar e
**depois** do retrato (passo 3): se uma falhar no meio ou o `schema-confere`
reprovar, parar e acionar o R2 (DDL no MariaDB não volta atrás sozinho).

| Arquivo                                         | O que faz                                                                                                                         | Origem                                            | Nível 1 (máquina local, volume das medições) | Nível 2 (VPS de testes) | Nível 3 (máquina da produção, volume real) |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | -------------------------------------------- | ----------------------- | ------------------------------------------ |
| `001_rh_cid_fora_do_historico_e_da_agenda.sql`  | tira o CID do histórico (`afastamento`) e da agenda (`Retorno de afastamento`) gravados pelo PHP; a frase, os dias e a data ficam | porte-rh XR29, PDR12                              | 0,24 s (20 mil + 20 mil linhas)              | a medir                 | a medir                                    |
| `002_rh_agenda_ligada_as_ferias.sql`            | `rh_schedules.vacation_id` com índice e chave (`ON DELETE CASCADE`) e o preenchimento pelo fim exato do título `[vac:N]`          | porte-rh DR109, PDR105                            | 0,81 s (20 mil blocos ligados)               | a medir                 | a medir                                    |
| `003_meu_solicitacoes_indice_do_formulario.sql` | índice `idx_meu_sol_form` em `meu_solicitacoes.formulario_id`                                                                     | porte-meu-espaco PDMS30                           | 0,27 s (400 mil pedidos)                     | a medir                 | a medir                                    |
| `004_notificacoes_indice_da_deduplicacao.sql`   | índice `idx_notif_dedup (user_id, module, title, created_at)` das deduplicações do RH e da Manutenção                             | porte-rh §31.3, porte-manutencao §18.17 (V5, DV3) | 0,35 s (200 mil notificações)                | a medir                 | a medir                                    |
| **as quatro**                                   |                                                                                                                                   |                                                   | **1,7 s**                                    | a medir                 | a medir                                    |
| `schema-confere` depois delas                   | `dist/schema-confere.js`, 123 tabelas                                                                                             | V9                                                | **1,4 s** (código 0)                         | a medir                 | a medir                                    |

Nível 1 medido em 28/12/2026 (4 núcleos, 15 GiB, MariaDB 10.11) com
`deploy/vps/medir-migracoes-do-d.sh --banco <banco de teste> --semear --dist
webapp/apps/api/dist`, sobre um banco recém-criado do `sql/`. Os níveis 2 e 3
rodam o mesmo comando (o 3 sem `--semear`, sobre `unificar_restauro_ensaio`
do `unificar-restaurar-ensaio --manter`) e preenchem as colunas. O tempo da
segunda rodada da `rh-rotina` antes e depois do índice da 004, no volume da
porte-rh §31.3, também é do ensaio (nível 2).

Todas são idempotentes: aplicadas duas vezes seguidas sobre o banco que já as
tem não falham nem mudam nada (integração `migracoes-do-d`). O PHP do commit
da virada tolera as quatro (DR109 para a coluna; os índices não mudam
consulta nenhuma), o que importa só para o ensaio, porque o R2 restaura o
retrato de antes delas.

## 5. Os privilégios do Node

**A ferramenta (V8).** `webapp/scripts/levantar-privilegios.mjs` cria um
usuário-sonda no banco de teste com **exatamente** os GRANT da
`webapp-privilegios.txt` (e as visões, com a trava do e-mail da API do
comando), liga o `userstat` e o `general_log` em tabela só enquanto o
comando roda, roda o comando com `E2E_API_DB_USER` (a API do e2e na sonda;
o `preparar.ts` e os testes com o `DB_USER`), conta as recusas do banco à
sonda (`USER_STATISTICS.ACCESS_DENIED`) e confere cada privilégio da lista
contra as instruções da sonda (operação por tabela; coluna como palavra
numa instrução da sonda que cita a tabela naquela operação; o `INSERT ... ON
DUPLICATE KEY UPDATE` conta como `UPDATE`). No fim apaga a sonda, esvazia o
`general_log` e devolve as variáveis ao que eram. O relatório leva só nomes
e contagens.

**Rodada de 28/12/2026 (e2e inteiro, nível 1).**
`node scripts/levantar-privilegios.mjs --relatorio <arquivo> -- pnpm
--filter @unificar/web run e2e`, no banco do app (com as migrações do D):

| Medida                                      | Resultado                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recusas do banco à sonda (`command denied`) | **0**                                                                                                                                                                                                                                                                                                                                                                             |
| e2e                                         | 599 passaram, 2 falharam, 49 não rodaram (os seguintes de um arquivo em série depois da falha). As 2 não são de privilégio: a configuração do servidor de e-mail pela tela (a sonda foi criada com a visão sem as chaves do SMTP, a trava do VPS; a API do e2e local roda com `MAIL_LOCK=0` — a ferramenta ganhou `--trava-email`) e um passo de tela da importação da Enfermagem |
| Instruções da sonda analisadas              | 97 636                                                                                                                                                                                                                                                                                                                                                                            |
| Linhas da lista concedidas                  | 131 de 131                                                                                                                                                                                                                                                                                                                                                                        |
| Privilégios sem uso no e2e                  | 101 (abaixo, por motivo)                                                                                                                                                                                                                                                                                                                                                          |

**Os 101 sem uso no e2e, por motivo** (nenhum foi cortado nesta rodada,
DV9):

- **Rotinas (tarefas agendadas), que o e2e não dispara** — conferidas com
  o usuário restrito pelo `usuario-do-banco.test.ts` (limpeza, fila,
  rotinas dos módulos): as visões `unificar_webapp_auditoria_vencida`,
  `unificar_webapp_fila_vencida`, `unificar_webapp_historico_doc_vencido`
  e `unificar_webapp_fila_anonimizada` (SELECT, DELETE); `mail_queue`
  (UPDATE e as colunas do envio); `mail_tests`; `password_resets` (DELETE);
  as marcas de aviso (`rh_expirations.notified_*`,
  `rh_employee_vaccines.*_notified_at`, `rh_announcements.emailed_at`,
  `rh_surveys.emailed_at`); `chat_messages`, `chat_message_attachments` e
  `chat_presence` (a retenção e a presença); `ia_uso`.
- **Gravações das visões por `INSERT ... ON DUPLICATE KEY UPDATE`** (falso
  "sem uso" desta rodada, corrigido na ferramenta depois dela):
  `unificar_webapp_configuracoes` (SELECT, UPDATE, DELETE).
- **Fluxos que o e2e não percorre** — o primeiro login pelo Moodle
  (`users` INSERT de `auth_source` e `moodle_user_id`; a visão de contas no
  vínculo), a caixa de e-mail pessoal e o Assistente (`meu_email_contas`,
  `ia_uso`, ligados atrás de interruptor), exclusões físicas que o e2e não
  faz (`plan_plan_items`, `plan_board_cards`, `rh_vacations`,
  `rh_recruitment_jobs`, `rh_onboarding_templates`, `meu_formularios`...),
  a anonimização LGPD do RH (os UPDATE e DELETE das tabelas da ficha) e os
  cadastros da Manutenção que só a integração cobre (`man_sectors`,
  `man_equipment_categories`, `man_parts` UPDATE).
- **Colunas lidas só em telas ou relatórios que o e2e não abre** —
  `created_by`, `created_at`, `template_id`, `file_size`, `file_type`,
  `added_at` e afins em tabelas de Documentos, Planejamento, Manutenção e
  RH.

As restrições de segurança da lista continuam como estão e foram conferidas
nesta rodada sem recusa: sem `DELETE` onde a exclusão é lógica; o canal de
denúncias sem `DELETE` e sem `UPDATE` nas mensagens (o `INSERT` das
mensagens com o id sorteado); a ciência dos documentos sem ler o IP; as
visões de contas e de configurações (DV8). As `enf_*` continuam por coluna,
como a etapa 5 as levantou, sem recusa no e2e.

**O que falta para fechar o V8** (para a rodada 2 da etapa): repetir a
rodada com `--trava-email 0` e com as integrações das rotinas e do Moodle
rodando com a sonda (um comando que suba a API na sonda para elas), e só
então cortar da lista o que continuar sem uso, cada corte com o
`usuario-do-banco` e o e2e verdes de novo, ou justificar a linha por
comentário.

## 6. Conferências de dados, estrutura e arquivos

Em T-7 (linha de base) e de novo em T0, antes das migrações do D:

| Conferência                                      | Comando (na produção, como root)                                                                                                        | O que conferir                                                                                                                    |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Valores que o Node pode ler diferente (V11)      | `mariadb <banco> < sql/consultas/virada-dados-producao.sql`                                                                             | tudo 0; o que não for 0 vai para a revisão com a TI antes do D (o id de cada linha se acha com a mesma condição, fora do arquivo) |
| Estrutura da produção com as migrações do D (V9) | `mariadb-dump --no-data --skip-triggers <banco> > /root/estrutura.sql` e `sudo unificar-schema-confere --estrutura /root/estrutura.sql` | código 0; o tempo das migrações do D e o do `schema-confere` sobre a estrutura real (T-7); apagar `/root/estrutura.sql` depois    |
| Arquivos referenciados (V12)                     | `sudo unificar-arquivos-conferir`                                                                                                       | guardar a saída de T-7 (linha de base: o PHP já pode ter órfãos e faltas); depois do passo 13 do T0 os números têm de bater       |

## 7. Runbook do dia D

Os passos de cada fase, com o comando, quem roda, o que conferir e o tempo
medido no ensaio. Os passos que ainda dizem "a escrever" são dos grupos
seguintes da etapa 11 (o deploy sem PHP, o Nginx, as rotinas, o e-mail, os
endereços antigos): até lá, valem os passos da
[`migracao-total.md` §8.11](migracao-total.md#811-runbook-do-dia-d), cuja
numeração este runbook mantém no T0.

### 7.1 T-7

| Passo | O que                                                                                                                                     | Comando                                                        | Quem      | Conferir                                                                        | Tempo (ensaio) |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------- | -------------- |
| T-7.1 | Consultas só de leitura da produção (formulas-planejamento, manutencao-planos-sem-os, rh-vinculos-de-risco, virada-dados, tradutor-links) | `mariadb <banco> < sql/consultas/<arquivo>.sql`                | dono / TI | as revisões de cada uma com quem ela pede (gestores, Manutenção, Administração) | a medir        |
| T-7.2 | Estrutura da produção com as migrações do D                                                                                               | ver a [§6](#6-conferências-de-dados-estrutura-e-arquivos)      | TI        | `unificar-schema-confere --estrutura` sai 0                                     | a medir        |
| T-7.3 | Linha de base dos arquivos referenciados                                                                                                  | `sudo unificar-arquivos-conferir > /root/arquivos-t7.txt`      | TI        | guardar a saída (só contagens)                                                  | a medir        |
| T-7.4 | Node instalado sem publicar (Node, Redis, Chromium, build do commit da virada, units desligadas)                                          | a escrever (modo "instalado sem publicar" do `provisionar.sh`) | TI        | os GRANT da origem `migracao-do-d` pulados com aviso (V6)                       | a medir        |

### 7.2 T-1

| Passo | O que                                                                                                    | Comando                            | Quem | Conferir                        | Tempo (ensaio) |
| ----- | -------------------------------------------------------------------------------------------------------- | ---------------------------------- | ---- | ------------------------------- | -------------- |
| T-1.1 | `migrate.php --status` sem pendência (o PHP não vê as de `node/`)                                        | `php scripts/migrate.php --status` | TI   | nenhuma linha `[ ]`             | segundos       |
| T-1.2 | Valores e arquivos de novo                                                                               | as duas primeiras linhas da §6     | TI   | iguais aos de T-7 ou explicados | a medir        |
| T-1.3 | As demais pré-condições da [§8.1](migracao-total.md#81-pré-condições-conferidas-em-t-7-e-de-novo-em-t-1) | a escrever                         | TI   |                                 |                |

### 7.3 T0 (a janela)

| Passo | O que                                                                                                                      | Comando                                                                                                        | Quem | Conferir                                                                                      | Tempo (ensaio)                   |
| ----- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------- | -------------------------------- |
| 1–9   | Manutenção, cron, retrato, executor, cópias, FPM, permissões, `webapp.env` (§8.11, passos 1 a 9)                           | a escrever                                                                                                     | TI   | §8.11                                                                                         | a medir                          |
| 10a   | Nginx, systemd e sudoers no modo sem PHP                                                                                   | a escrever                                                                                                     | TI   |                                                                                               | a medir                          |
| 10b   | Migrações do D                                                                                                             | `sudo unificar-migrar --status` e `sudo unificar-migrar --aplicar`                                             | TI   | as quatro `node/...: OK`; nenhuma `FALHOU` (se falhar: **parar e acionar o R2**)              | 1,7 s (nível 1); nível 3 a medir |
| 10c   | `schema-confere`                                                                                                           | `sudo unificar-schema-confere`                                                                                 | TI   | código 0 (1 = **parar e acionar o R2**)                                                       | 1,4 s (nível 1); nível 3 a medir |
| 10d   | GRANT do D                                                                                                                 | `sudo ./provisionar.sh --somente privilegios`                                                                  | TI   | sem erro: as linhas `migracao-do-d` dadas (`rh_schedules.vacation_id`)                        | segundos                         |
| 10e   | A unit do Node                                                                                                             | a escrever                                                                                                     | TI   |                                                                                               |                                  |
| 11–12 | `/healthz`, PDF, pasta de documentos; `smoke-test --app --raiz --log-acesso`                                               | a escrever                                                                                                     | TI   |                                                                                               |                                  |
| 13    | Arquivos referenciados igual à linha de base                                                                               | `sudo unificar-arquivos-conferir > /root/arquivos-t0.txt` e `diff /root/arquivos-t7.txt /root/arquivos-t0.txt` | TI   | as mesmas contagens (o que mudou entre T-7 e T0 tem de ser explicado pelo uso daquela semana) | a medir                          |
| 14–24 | Tradutor, rotinas, e-mail, logins, usuários-chave, canal, decisão de seguir ou acionar o R2, aviso, acompanhamento (§8.11) | a escrever                                                                                                     |      |                                                                                               |                                  |

### 7.4 D+1

| Passo | O que                                                            | Comando    | Quem | Conferir | Tempo |
| ----- | ---------------------------------------------------------------- | ---------- | ---- | -------- | ----- |
| D+1.1 | Rotinas da madrugada, backup, `systemctl --failed` vazio         | a escrever | TI   |          |       |
| D+1.2 | Fim da contingência e começo da limpeza ([§9](#9-limpeza-de-d1)) | a escrever | dono |          |       |

## 8. Contingência R2 até a manhã de D+1

Os passos da [`migracao-total.md` §8.12](migracao-total.md#812-contingência)
(a escrever aqui com os comandos e os tempos do ensaio). O que este grupo
deixa pronto para ela: as migrações do D só rodam depois do retrato (passo 3
do T0), então restaurar o retrato desfaz as quatro; o PHP do commit da virada
não enxerga `node/` e, no banco restaurado, não há linha `node/...` em
`schema_migrations`.

## 9. Limpeza de D+1

Os passos da [`migracao-total.md` §8.13](migracao-total.md#813-depois-da-contingência-limpeza)
(a escrever aqui com os comandos). Do que este grupo entregou: a conta
descartável do `unificar-schema-confere --estrutura` e a do
`medir-migracoes-do-d.sh` já se apagam sozinhas; o `/root/estrutura.sql` de
T-7 e as saídas da conferência de arquivos (`/root/arquivos-t7.txt`,
`/root/arquivos-t0.txt`) são apagados aqui.

## 10. O que o dono do sistema precisa decidir ou fazer antes do D

Cada item com o padrão aplicado e o que muda se a resposta for outra.

| Item                                                              | Padrão aplicado                                                                                                                                                     | Se a resposta for outra                                                                                                                                                                                       |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Data e janela do D** (§10, item 2)                              | 60 a 90 min de janela técnica, mais as migrações do D (1,7 s no nível 1; o nível 3 dá o tempo real) e, se o R2 for acionado, o tempo dele (nível 3)                 | outra janela muda só o calendário e a comunicação (§8.10)                                                                                                                                                     |
| **Quem dá a ordem de acionar o R2 e com quais critérios** (§8.12) | critérios: os da proposta da §8.12; quem dá a ordem: **sem proposta** — precisa de um nome antes do D                                                               | sem um nome, a decisão do passo 20 do T0 não tem dono                                                                                                                                                         |
| **Backup oficial**                                                | o `unificar-backup` (restic) do VPS                                                                                                                                 | outro backup muda o passo 3 do T0 (o retrato) e o R2                                                                                                                                                          |
| **Visão de contas** (§10, item 7; DA2)                            | a visão continua sem enxergar administradores; senha e 2FA de administrador pelo `unificar-contas` (DV8)                                                            | com administradores na visão, a rota de troca de senha de admin exige a senha atual e o 2FA (código e teste antes do D)                                                                                       |
| **Cortes de escopo no D**: Assistente e e-mail pessoal            | os dois atrás de interruptor (decisão de 27/12/2026); o padrão no D é **ligados como no ensaio**; cortar é desligar                                                 | Assistente ligado: copiar no D a lista de modelos e preços de `core/src/Assistente.php::modelos()` para a configuração (sem escrever os nomes em arquivo versionado). E-mail pessoal ligado: o item 12 abaixo |
| **§10, item 12** — saída de rede IMAP/SMTP do VPS                 | IMAP e SMTP de qualquer host público, com a saída fechada até `MEU_EMAIL_SAIDA=1` (DMS3)                                                                            | sem saída: o e-mail pessoal fica desligado no D                                                                                                                                                               |
| **§10, item 4** — congelar o PHP                                  | decidido em 24/12/2026 (nenhuma correção no PHP); a exceção "publicar o PHP só para levar uma migração tolerada" não é usada: as quatro migrações do porte vão no D | usar a exceção levaria alguma das quatro antes do D (espelhada no `sql/`), com backup e aprovação caso a caso                                                                                                 |
| **DA7** — prazos de guarda gravados pelo Node                     | como hoje (DV8)                                                                                                                                                     | fechar: a visão de configurações só aceita valores que não encurtam a guarda                                                                                                                                  |
| **DV1 a DV9** desta etapa                                         | os padrões da [§3](#3-decisões-padrão-aplicado)                                                                                                                     | o que cada uma diz                                                                                                                                                                                            |
| As demais da §10 e as DR/DM/DA/DMS/D/PE ainda abertas             | o padrão aplicado de cada uma (nos portes)                                                                                                                          | o que cada uma diz                                                                                                                                                                                            |

O que o dono (ou a TI, com a ordem dele) **faz** antes do D, do que este
grupo deixou: rodar as consultas de T-7 (§7.1), a conferência da estrutura e
a linha de base dos arquivos (§6).

## 11. Estado

- **28/12/2026 — grupo banco-e-dados** (branch `migracao/etapa11-virada`):
  V1 a V7 e V9 a V12 feitos, com testes; nível 1 da medição das migrações do
  D na §4. V8 (o levantamento dos privilégios) parcial: a rodada do e2e
  inteiro com a sonda (0 recusas) na §5; os cortes, depois da rodada com as
  rotinas (DV9).
  - Suíte da API com os dois bancos (projetos `app` e `diferencial`, numa
    rodada inteira): 4 043 testes verdes e 4 falhas, as quatro desta etapa e
    corrigidas (a restauração com as do D na subpasta, a linha
    `migracao-do-d` somada na conferência da §8 do RH e o "retorno" que
    aplicar um tema grava, apagado no teste do usuário do banco), com os três
    arquivos reconferidos depois; os 113 arquivos de diferencial no banco sem
    as do D, 1 690 testes verdes. Os pacotes `shared`, `db`, `documentos` e
    `diagramas`, verdes.
  - Ensaio local (`ensaio-local.sh subir`, `webapp`, `webapp-testar` com os
    e2e da Aparência): no `webapp`, o passo 10 do runbook inteiro — a versão
    traz as 4 em `sql/migrations/node`; antes delas, nenhum GRANT da origem
    `migracao-do-d` (pulado com aviso, sem falhar); `unificar-migrar
--aplicar` com a conta de DDL, as 4 OK; `unificar-schema-confere` 0 em
    1,1 s e 1 nomeando `meu_notas.ensaio_sobra` com a coluna a mais; o passo
    pós-migração deu o GRANT de `rh_schedules.vacation_id`. No
    `webapp-testar`, os 96 e2e da Aparência com o usuário de produção: 73
    passaram, 5 falharam, nenhuma recusa do banco (as falhas da Aparência
    "até a etapa 11" eram os GRANT de `brand_themes`, agora dados). As 5 que
    ficam não são de privilégio: o envio de imagem da marca
    (`uploads/branding` sem gravação pelo Node enquanto a pasta é do PHP — a
    pasta passa ao Node no modo "sem PHP" do `permissoes.sh`, de outro grupo
    desta etapa) e a troca de tema e o contraste nos temas escuros (para o
    grupo do Nginx e das folhas da marca conferir).
