# Porte do RH, parte (c) — etapa 6c da migração total (especificação)

Este documento é a especificação da **parte (c)** do porte do RH (etapa 6 do
plano da migração total, [`migracao-total.md`](migracao-total.md), §3.6 e
§5). Ele segue as convenções de [`porte-rh.md`](porte-rh.md) (a base do
porte do RH, com as partes a e b) e fica num arquivo próprio porque a parte
(b) escreve no `porte-rh.md` ao mesmo tempo: as duas frentes são juntadas ao
principal separadamente.

O que entra nesta parte (os itens do plano, §3.6):

- **RH8 — canal de denúncias anônimo** inteiro: abertura por funcionário
  logado sem gravar quem abriu, protocolo e chave mostrados uma vez,
  acompanhamento público sem login, apuração pela comissão, mensagens nos
  dois sentidos, anexo, notificações da comissão pela tarefa da hora cheia e
  a revisão de segurança própria do canal;
- **RH10 — comunicados** (HTML sanitizado, capa, anexo, público por setor,
  leitura registrada, notificação e e-mail pela fila) **e pesquisas** (8
  tipos de pergunta, anônimas ou identificadas, resposta única,
  estatísticas, com a correção U4);
- **RH11 — recrutamento** (vagas, etapas, kanban), **vagas públicas** com a
  candidatura, o acompanhamento e a exclusão pelo token, **banco de
  talentos** com CSV e a **política de privacidade**;
- **RH12 — onboarding e offboarding** (modelos de checklist, atribuição,
  marcar itens, progresso);
- **RH13 — aniversariantes** (lista do mês, cartaz A4 no papel timbrado nos
  modos visual e avançado, a aba da Administração e a rotina diária).

**Divisão da antiga parte (c) em (c) e (d).** O `porte-rh.md` previa uma
parte (c) com o portal do funcionário, as solicitações, os brindes e o
painel. Para rodar em paralelo com a parte (b) (vencimentos, férias,
escalas, agenda, vacinação), a parte (c) ficou só com o que **não depende**
da (b); a **parte (d)**, depois da (b) juntada, fica com o RH9 (a Minha Área
com as abas, as solicitações ao RH, os brindes e o resgate por pontos, o
pedido de férias e o envio do comprovante de vacina) e o RH14 (dashboard,
busca global e notificações do RH). Esta parte entrega as **páginas
próprias** do funcionário (abrir e acompanhar denúncia, ler comunicado,
responder pesquisa) para a (d) só ligar nas abas (§12).

Etapas desta frente, como nos portes anteriores: **especificar** (este
documento, os contratos Zod em `packages/shared/src/rh/`, o schema Drizzle
em `packages/db/src/schema/rh-parte-c.ts` e as dependências), construir
(API, telas), integrar, revisar, verificar e fechar. Nada é publicado em
produção antes do dia da virada (o deploy prepara, não liga).

Convenções (as de [`porte-rh.md`](porte-rh.md), com as faixas desta parte):

- **RHC**_n_ é um **requisito** da parte (c): um comportamento observável
  do PHP atual que o porte reproduz, com a origem em `arquivo:linha`. `R/`
  quer dizer `modules/rh/`, `C/` quer dizer `modules/rh/app/controllers/`,
  `M/` quer dizer `modules/rh/app/models/`, `H/` quer dizer
  `modules/rh/app/helpers/` e `V/` quer dizer `modules/rh/app/views/`. As
  linhas são as do PHP em `31df80d` (25/12/2026).
- **XR**_n_ (XR201–XR299) é uma **divergência deliberada** (§5): segurança,
  LGPD, defeito do PHP corrigido no app, decisão do dono ou impossibilidade
  técnica, cada uma justificada e com o teste que a prova.
- **PDR**_n_ (PDR201–PDR299) é um **defeito do PHP achado neste porte**
  (§6), com a descrição, as linhas do PHP e, onde foram escritas, a
  gravidade e a receita de reprodução. Por decisão do dono de
  24/12/2026 ([`migracao-total.md`](migracao-total.md#2-princípios), §2,
  itens 3 e 4), o PHP de produção não é corrigido, nem quando o defeito é
  urgente: o PDR fica no PHP até a virada e é corrigido **só no app**, com
  teste e divergência registrada — exceto os que mudam regra de negócio, que
  mantêm o comportamento do PHP e ficam para o dono.
- **DR**_n_ (DR201–DR299) é uma **decisão tomada por padrão** (§4),
  registrada como "padrão a confirmar pelo dono" e escrita para ser trocada
  sem refazer o resto.
- Textos entre aspas são exatos (acentos, pontuação, travessões). Os textos
  **sem acento** do PHP ("Template nao encontrado.", "Nome e obrigatorio.")
  ficam iguais (DR18 da parte a).
- "Gesto": o que a pessoa faz na tela. Os diferenciais comparam o mesmo
  gesto nos dois lados, não só o mesmo dado.
- **LGPD**: dados de RH são sensíveis. Em log, journal, auditoria, registro
  de rotina e saída de script vão **só ids e contagens**. O **canal de
  denúncias** tem anonimato estrutural: nada pode ler, auditar, logar ou
  anunciar em tempo real algo dele que identifique quem denunciou.

---

## Sumário

1. [Escopo e fontes lidas](#1-escopo-e-fontes-lidas)
2. [Requisitos](#2-requisitos)
3. [Superfície nova](#3-superfície-nova)
4. [Decisões tomadas por padrão (a confirmar pelo dono)](#4-decisões-tomadas-por-padrão-a-confirmar-pelo-dono)
5. [Divergências deliberadas](#5-divergências-deliberadas)
6. [Defeitos do PHP achados](#6-defeitos-do-php-achados)
7. [Testes](#7-testes)
8. [Colunas que a parte (c) lê e grava, e privilégios do banco](#8-colunas-que-a-parte-c-lê-e-grava-e-privilégios-do-banco)
9. [Contratos Zod](#9-contratos-zod)
10. [Schema Drizzle](#10-schema-drizzle)
11. [Dependências](#11-dependências)
12. [Encaixe com as partes (a), (b) e (d)](#12-encaixe-com-as-partes-a-b-e-d)
13. [Pendências e riscos](#13-pendências-e-riscos)
14. [Estado na etapa API (servidor), 25/12/2026](#14-estado-na-etapa-api-servidor-25122026)
15. [Estado na etapa Web (telas), 25/12/2026](#15-estado-na-etapa-web-telas-25122026)
16. [Estado na etapa Deploy, 25/12/2026](#16-estado-na-etapa-deploy-25122026)
17. [Estado na etapa Integrar, 25/12/2026](#17-estado-na-etapa-integrar-25122026)
18. [Revisão, rodada 1 (correções), 25/12/2026](#18-revisão-rodada-1-correções-25122026)
19. [Revisão, rodada 2 (correções), 26/12/2026](#19-revisão-rodada-2-correções-26122026)
20. [Revisão: correção das correções, 26/12/2026](#20-revisão-correção-das-correções-26122026)
21. [Conferência final, 26/12/2026](#21-conferência-final-26122026)
22. [Velocidade do porte](#22-velocidade-do-porte)

---

## 1. Escopo e fontes lidas

### 1.1 O que entra (lido linha a linha)

| Arquivo                                                                                                                                                                                                                                                                                                  | Linhas | Para quê                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -----: | --------------------------------------------------------------- |
| `R/index.php`                                                                                                                                                                                                                                                                                            |    152 | mapa rota → permissão desta parte, `complaint_track`            |
| `R/module.php`                                                                                                                                                                                                                                                                                           |    429 | catálogo, presets (`comissao`), menu, aba `birthdays`, cron     |
| `R/admin_panel.php`                                                                                                                                                                                                                                                                                      |     60 | aba "Aniversariantes (A4)" e as ações permitidas                |
| `C/ComplaintController.php`                                                                                                                                                                                                                                                                              |    295 | canal de denúncias (comissão, abertura, recibo, acompanhamento) |
| `M/Complaint.php`                                                                                                                                                                                                                                                                                        |    215 | protocolo, chave, lista, mensagens, avisos à comissão           |
| `C/AnnouncementController.php`                                                                                                                                                                                                                                                                           |    190 | comunicados                                                     |
| `M/Announcement.php`                                                                                                                                                                                                                                                                                     |    199 | listas, visibilidade, leitura, público, despacho, e-mail        |
| `C/SurveyController.php`                                                                                                                                                                                                                                                                                 |    314 | pesquisas, resultados, resposta                                 |
| `M/Survey.php`                                                                                                                                                                                                                                                                                           |    360 | perguntas, U4, participação, estatísticas, despacho, e-mail     |
| `C/MyController.php` (ações `announcement`, `survey`)                                                                                                                                                                                                                                                    |    129 | leitura e resposta no portal, vínculo com funcionário           |
| `C/RecruitmentController.php`                                                                                                                                                                                                                                                                            |    288 | vagas, etapas, kanban, mover e avaliar candidato                |
| `C/PublicRecruitmentController.php`                                                                                                                                                                                                                                                                      |    216 | vagas públicas, candidatura, acompanhamento                     |
| `C/TalentPoolController.php`                                                                                                                                                                                                                                                                             |    129 | banco de talentos, CSV                                          |
| `C/PrivacyController.php`                                                                                                                                                                                                                                                                                |     56 | política de privacidade, exclusão pelo token                    |
| `M/Candidate.php`                                                                                                                                                                                                                                                                                        |     22 | modelo do candidato                                             |
| `H/RateLimit.php`                                                                                                                                                                                                                                                                                        |     87 | IP do cliente, envios públicos, candidatura repetida            |
| `H/Lgpd.php` (`deleteCandidate`)                                                                                                                                                                                                                                                                         |     15 | exclusão do candidato                                           |
| `C/OnboardingController.php`                                                                                                                                                                                                                                                                             |    168 | modelos, atribuição, progresso                                  |
| `M/OnboardingTemplate.php`                                                                                                                                                                                                                                                                               |     29 | modelo com itens e atribuições                                  |
| `C/BirthdayController.php`                                                                                                                                                                                                                                                                               |    172 | lista, cartaz, configuração                                     |
| `H/BirthdayPoster.php`                                                                                                                                                                                                                                                                                   |    497 | configuração, modos visual e avançado, cartaz                   |
| `R/cron/check_birthdays.php`                                                                                                                                                                                                                                                                             |     75 | aviso diário de aniversariantes                                 |
| `C/DownloadController.php` (tipos desta parte)                                                                                                                                                                                                                                                           |     40 | `announcement`, `resume`, `complaint`                           |
| `H/AuditLog.php`                                                                                                                                                                                                                                                                                         |     82 | formato da auditoria do RH                                      |
| telas (`V/complaints/*`, `V/announcements/*`, `V/surveys/*`, `V/recruitment/*`, `V/public_recruitment/*`, `V/talent_pool/*`, `V/privacy/*`, `V/onboarding/*`, `V/birthdays/*`, `V/admin/birthdays.php`, `V/my/_denuncias.php`, `V/my/complaint_receipt.php`, `V/my/announcement.php`, `V/my/survey.php`) |  2 990 | campos, rótulos, confirmações, textos                           |
| `sql/modules/rh.sql` (tabelas desta parte) e as migrações 006, 021 e 023                                                                                                                                                                                                                                 |      — | esquema, `AUTO_INCREMENT` de 2^41                               |

Também lidos: [`porte-rh.md`](porte-rh.md) inteiro (as convenções, a parte
(a) e a §12 do encaixe), [`migracao-total.md`](migracao-total.md) (§2,
§3.6 com RH8 a RH13, §4.2 com a tabela das rotinas, §5, §6, §7, §8.5, §10
com o item 22 e os itens do RH), [`porte-nucleo.md`](porte-nucleo.md) (o
contexto sem rastro, `notificar` e `notificarCanalDaHora` em §3.3 e §4.7,
XN4, XN16, XN21 e XN29, a fila de e-mail, as tarefas, o tradutor, as
datas), [`porte-administracao.md`](porte-administracao.md) (presets,
perfis e a DR19 da parte a), [`piloto-intranet.md`](piloto-intranet.md) §13 e
[`porte-documentos.md`](porte-documentos.md) §20 (sanitizador de HTML,
editor e as regras do porte), [`porte-aparencia.md`](porte-aparencia.md) (o
filtro de CSS e a camada de contraste), o código da parte (a) em
`webapp/apps/api/src/modulos/rh/` e `webapp/apps/web/src/paginas/rh/`,
`webapp/apps/api/src/contextos/semRastro.ts`, o `deploy/vps` (o
`location ^~ /app/api/sem-rastro` de `nginx/unificar-app.conf` e as sondas do
`ensaio/ensaio-local.sh` e do `smoke-test.sh`), o roteiro
[`roteiro-de-testes/rh.md`](../../docs/roteiro-de-testes/rh.md) (RH-35,
RH-36, RH-41, RH-44, RH-47 e RH-48) e as correções U2, U3, U4, U6, D10, D11 e
as do canal de denúncias (`seguranca-lgpd-06`) em
[`correcoes-legado.md`](../../docs/correcoes-legado.md).

### 1.2 Correções já em produção que o porte não pode desfazer

- **U2**: auditoria do RH só com ids e nomes de campos (`H/AuditLog.php`);
  nesta parte nenhuma auditoria leva texto digitado (RHC85).
- **U3**: a limpeza de órfãos da parte (a) já lê `rh_candidates.resume_path`
  e as duas colunas de arquivo de `rh_announcements` (RHA105); esta parte
  não muda a regra, só passa a gravar nessas colunas.
- **U4**: pesquisa anônima sem horário nem número que liguem resposta e
  pessoa (`M/Survey.php:117-187`, migração 023); o porte já nasce com ela
  (RHC50, DR207).
- **U6**: título da notificação cortado em 189 caracteres mais "…"
  (`Notifications::caber`); no app, os avisos desta parte passam pelo mesmo
  corte antes do `notificar` (RHC32, RHC44, RHC82).
- **D10 e D11**: datas impossíveis e ano de 2 dígitos recusados no RH
  (`Sanitize::date`); no app, `RH.dataRh` da parte (a).
- **Canal de denúncias (`seguranca-lgpd-06`, 10/12/2026)**: resposta do
  denunciante com hora truncada e mostrada só com a data; ordem da conversa
  pelo id; "aguardando resposta" pelas mensagens depois da última da
  comissão; contador de falhas fora da sessão (RHC21–RHC23).
- **lgpd-06 no anonimizador da cópia** (`scripts/anonimizar-copia.php`): as
  denúncias da cópia de testes; esta parte não muda o script (§12).

### 1.3 O que já existe e é usado (não reinventar)

Do núcleo: o **contexto sem rastro** (`contextos/semRastro.ts`, registro
`rotasSemRastro`, `location ^~ /app/api/sem-rastro` sem log);
**`notificarCanalDaHora`** (a única gravação do canal no sino; o `notificar`
comum recusa o canal: `porte-nucleo.md` §4.7 e XN29); **`notificar`** (um
`INSERT` de várias linhas numa transação) e a **fila de e-mail**
(`enfileirar`/`enfileirarVarios`; a entrega respeita `mail.enabled`); o
**serviço de arquivos** com o perfil do RH (`PERFIL_RH`, `caminhoDoToken`,
que já recusa `complaints/`), `registrarAuditoria`, as **tarefas** (`dist/tarefas.js`,
`GET_LOCK`, `cron.executor`), o **tradutor** de endereços antigos,
`minusculasPhp`, `somarMeses`, o Redis. Da parte (a): a `rh-rotina`
(`modulos/rh/tarefas.ts`), a anonimização com limpadores (`LIMPADORES`,
`Limpador`, `PessoaAnonimizada`), `TIPOS_DOWNLOAD_RH`, o CSV em fluxo com
neutralização de fórmulas (XR11, XR36 da parte a), `RH.dataRh`,
`RH.stringRh`, `RH.cpfValido`, a foto pela rota autenticada (DR5). De
Documentos e da Intranet: `sanitizarHtml` e `sanitizarCssDoLayout`
(`@unificar/documentos`), `renderizarPapel` (o papel timbrado),
`EditorDeDocumento` e `PaginaDoPapel` (web). Da Aparência: os tokens da
marca e a camada de contraste dos e2e (`e2e/apoio/contraste.ts`). De
Documentos parte 2: o `Grafico` (chart.js empacotado, `coresDoTema`). Da
Manutenção: o corte da U6 (`caberNoAviso`, `modulos/manutencao/avisos.ts`).

---

## 2. Requisitos

### A. Módulo, menu, roteador, abas, downloads e endereços antigos

- **RHC1** — Páginas do roteador desta parte e a porta de cada uma, exigida
  antes do despacho (`R/index.php:84-119`): `birthdays`
  (`birthdays.view`), `recruitment` (`recruitment.view`), `talent_pool`
  (`talent_pool.view`), `onboarding` (`onboarding.view`), `announcements`
  (`announcements.view`), `surveys` (`surveys.view`), `public_recruitment` e
  `privacy` (`null`, públicas), `complaints` (`null`: a ação decide) e
  `complaint_track` (`null`, pública, com a ação forçada para `track`,
  `R/index.php:129-132`); e as ações `announcement` e `survey` da página
  `my` (`my.view`, `R/index.php:102`). Ação desconhecida ou não pública cai
  em `index()` (`R/index.php:139-147`). No app, cada rota repete a porta da
  página somada à da ação (§3).
- **RHC2** — Rotas sem login (`R/module.php:413-415`): `public_recruitment`,
  `privacy` e `complaint_track`. No app, as duas primeiras vão para
  `rotasPublicas` (contexto público) e a terceira para `rotasSemRastro`
  (contexto sem rastro).
- **RHC3** — Menu (`R/module.php:372-392`), seção "RH", itens desta parte
  nas posições do manifesto: "Aniversariantes" (`birthdays.view`,
  `bi-gift`), "Processos Seletivos" (`recruitment.view`, `bi-briefcase`),
  "Banco de Talentos" (`talent_pool.view`, `bi-star`), "Comunicados"
  (`announcements.view`, `bi-megaphone`), "Pesquisas" (`surveys.view`,
  `bi-clipboard-data`), "Onboarding" (`onboarding.view`, `bi-list-check`) e
  "Denúncias" (`complaints.view`, `bi-shield-exclamation`). Os itens da (b)
  (Vencimentos, Férias, Escalas, Agenda, Vacinas) e da (d) (Minha Área,
  Dashboard, Solicitações, Brindes) entram nas suas posições com as suas
  partes.
- **RHC4** — "Configurações do módulo" (o link que o núcleo do PHP põe no
  fim do menu, `core/src/Layout.php:57-72`) passa a valer também para quem
  tem `birthdays.configure`.
- **RHC5** — Aba da Administração "Aniversariantes (A4)"
  (`birthdays.configure`, `bi-gift`; `R/module.php:408`): ações `configure`
  (a padrão, também quando a ação é `index`), `save_config`, `preview`,
  `to_advanced` e `reset_visual`; ação fora da lista cai em `configure`
  (`R/admin_panel.php:39,49-51,55-57`).
- **RHC6** — Download por tipo (`C/DownloadController.php:77-115`):
  `announcement` (`announcements.view` e, para quem não gerencia
  comunicados, a mesma regra da leitura, `M/Announcement.php:80-84`, senão
  403 "Sem permissão."), `resume` (`recruitment.view` **ou**
  `talent_pool.view`, senão 403; o nome do arquivo entregue é o nome do
  candidato) e `complaint` (`complaints.view`). Auditoria `download` com o
  tipo e o id (`C/DownloadController.php:44`); os erros são os da RHA20.
- **RHC7** — Ficha do funcionário: botão "Checklist de
  admissão/desligamento" para quem tem `onboarding.view`, que leva ao
  progresso do funcionário (`V/employees/show.php:81-84`).
- **RHC8** — Endereços antigos desta parte que o tradutor converte (lidos
  como o roteador lê: `page` e `action` só aparados, ids por
  `Sanitize::int`):
  - `page=birthdays[&month=&year=&department=]` e
    `page=birthdays&action=print&month=&year=[&department=][&pdf=1]`;
    `m=admin&a=module&slug=rh&tab=birthdays[&action=...]`;
  - `page=recruitment[&status=]`, `&action=create`, `&action=show&id=`,
    `&action=edit&id=`;
  - `page=talent_pool[&search=&area=&p=]`, `&action=show&id=`,
    `&action=export`;
  - `page=public_recruitment`, `&action=apply&job_id=`, `&action=track`
    (com ou sem `token`), `page=privacy`;
  - `page=onboarding`, `&action=show&id=`, `&action=create_template`,
    `&action=assign`, `&action=progress&employee_id=`;
  - `page=announcements`, `&action=create`, `&action=edit&id=`,
    `&action=read&id=`; `page=my&action=announcement&id=`;
  - `page=surveys`, `&action=create`, `&action=edit&id=`, `&action=show&id=`;
    `page=my&action=survey&id=`;
  - `page=complaints`, `&action=show&id=`; `page=complaint_track` (com ou
    sem `protocol` e `key`); `page=my&tab=denuncias`;
  - `page=files&action=get&type=announcement|resume|complaint&id=`.
    Os links que o PHP grava nas notificações desta parte são desses formatos
    (`index.php?m=rh&page=complaints&action=show&id=N`,
    `index.php?m=rh&page=my&action=announcement&id=N`,
    `index.php?m=rh&page=my&action=survey&id=N`,
    `index.php?m=rh&page=birthdays&month=M`). Destinos em §3.5; o
    `complaint_track` nunca leva protocolo nem chave (XR205), e o `track` do
    recrutamento nunca leva o token (XR216).

### B. Canal de denúncias anônimo (RH8)

- **RHC9** — Catálogo (`M/Complaint.php:15-41`): categorias, na ordem,
  `assedio_moral` "Assédio moral", `assedio_sexual` "Assédio sexual",
  `discriminacao` "Discriminação", `fraude` "Fraude / desvio / corrupção",
  `seguranca` "Segurança do paciente / do trabalho", `conduta` "Conduta
  antiética / conflito de interesses", `outro` "Outro"; situações `nova`
  "Nova", `em_apuracao` "Em apuração", `concluida` "Concluída", `arquivada`
  "Arquivada"; selos `em_apuracao` `bg-info text-dark`, `concluida`
  `bg-success`, `arquivada` `bg-secondary`, os demais `bg-warning
text-dark`.
- **RHC10** — Abertura: portas `my.view` + `complaints.create` + CSRF
  (`C/ComplaintController.php:130`). **Não** exige vínculo com funcionário
  (ao contrário da Minha Área): qualquer conta com as duas chaves abre.
- **RHC11** — Campos e validação, nesta ordem (`C/ComplaintController.php:132-143`,
  `V/my/_denuncias.php:11-27`): categoria fora da lista vale `outro`;
  assunto aparado e cortado em 200, obrigatório; relato aparado e cortado em
  20 000, com pelo menos 20 caracteres — senão "Descreva o ocorrido (assunto
  e um relato com pelo menos 20 caracteres)."; depois o consentimento,
  obrigatório — senão "Confirme que leu como o canal funciona antes de
  enviar."; envolvidos (300), local (200) e contato (200) aparados e
  cortados; data do ocorrido pelo `Sanitize::date` (no campo, de 1900 até
  hoje); campo enviado em lista (`campo[]=`) vale vazio
  (`C/ComplaintController.php:28-32`). Rótulos e textos de
  `V/my/_denuncias.php` ("Abrir denúncia anônima", "Como funciona:...",
  "Categoria", "Quando ocorreu", "Assunto", "Relato", "Local / setor",
  "Pessoas envolvidas", "Anexo (opcional)", "O nome do arquivo é descartado;
  só o conteúdo é guardado.", "Quer se identificar? (opcional)", "Li como o
  canal funciona e vou guardar o protocolo e a chave.", "Enviar denúncia").
- **RHC12** — Anexo opcional (`C/ComplaintController.php:144-166`): o envio
  do RH (5 MB, as extensões e o tipo real do perfil do RH) na pasta
  `complaints/` da raiz privada; erro "Anexo recusado: <erro>" (o texto de
  erro do envio, RHA15). O nome guardado é `anexo.<ext>` (extensão em
  minúsculas; sem extensão, `anexo`); o arquivo é renomeado para 40
  hexadecimais aleatórios mais a extensão, e o `mtime` vai para a hora
  truncada.
- **RHC13** — Gravação (`M/Complaint.php:47-81`): chave de 32
  hexadecimais (16 bytes aleatórios); protocolo `DEN-<ano>-<6 caracteres>`
  no alfabeto `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`, conferido contra os
  existentes até 5 tentativas; `INSERT` com `key_hash = sha256(chave)`,
  `status = 'nova'`, opcionais vazios como `NULL` e `created_at` = a hora
  truncada; em seguida `updated_at = created_at`.
- **RHC14** — Nada de quem abre (`C/ComplaintController.php:13-14,123-127`;
  `M/Complaint.php:5-9`): a linha não tem `user_id`, `employee_id` nem IP; a
  abertura não audita, não envia e-mail e não guarda nada na sessão além do
  recibo (que o app não guarda: XR201).
- **RHC15** — Aviso à comissão (`M/Complaint.php:172-190,208-214`): uma
  notificação para cada conta com `complaints.view` (o
  `Perms::usersWith` inclui os administradores globais): título "Nova
  denúncia <protocolo>", mensagem "Categoria: <rótulo>. Abra para apurar.",
  link `index.php?m=rh&page=complaints&action=show&id=<id>`, tipo `warning`,
  módulo `rh`, com a hora truncada. No app, só pela tarefa da hora cheia
  (XR203).
- **RHC16** — Recibo (`C/ComplaintController.php:181-207`,
  `V/my/complaint_receipt.php`): protocolo e chave mostrados uma vez, com
  "Denúncia registrada", "Sua denúncia foi registrada **sem
  identificação**. Guarde os dados abaixo: eles são a **única** forma de
  acompanhar a apuração e de responder à comissão — o sistema não consegue
  recuperá-los depois.", os campos "Protocolo" e "Chave de acompanhamento"
  (somente leitura, selecionam ao clicar), "Copiar" (texto "Protocolo: ...
  / Chave: ...", aviso "Copiado."), "Imprimir", "Página de acompanhamento",
  "Voltar à Minha Área". Sem recibo, volta ao formulário. O PHP passa o
  recibo pela sessão (PDR201); o app o devolve na resposta do POST (XR201).
- **RHC17** — Lista da comissão (`C/ComplaintController.php:34-46`,
  `M/Complaint.php:104-125`, `V/complaints/index.php`): `complaints.view`;
  filtros "Status" e "Categoria" por valor exato ("Todos"/"Todas"); colunas
  Protocolo (com o selo vermelho de balão quando há mensagem do denunciante
  aguardando — título "Mensagem do denunciante aguardando resposta da
  comissão" — e o clipe "Com anexo"), Categoria, Assunto (com "N
  mensagem(ns)"), Status, Responsável ("—" sem), "Aberta em" (só a data);
  linha em negrito quando `nova`; ordem `nova`, `em_apuracao`, `concluida`,
  `arquivada` e, dentro, a abertura mais nova primeiro; no máximo 300
  linhas; aviso "As denúncias são anônimas por construção: o sistema não
  guarda quem abriu (nem usuário, nem IP)..."; link "Página pública de
  acompanhamento"; vazio "Nenhuma denúncia.". "Aguardando" = mensagens do
  denunciante com id maior que a última da comissão e com `created_at` a
  partir da hora truncada de `COALESCE(responded_at, created_at)`
  (`M/Complaint.php:113-116`).
- **RHC18** — Apuração (`C/ComplaintController.php:48-70`,
  `V/complaints/show.php`): `complaints.view`; inexistente → "Denúncia não
  encontrada." e volta à lista; título "Denúncia <protocolo>" com o selo;
  relato com Categoria, "Aberta em" (data), "Ocorreu em", "Local",
  "Envolvidos", "Identificação voluntária:" ou "Denunciante anônimo.",
  assunto e corpo (quebras preservadas), "Baixar anexo"; conversa pelo
  protocolo na ordem do id (comissão: nome da conta e data e hora;
  denunciante: "Denunciante" e só a data; vazio "Nenhuma mensagem. Use este
  espaço para pedir detalhes ao denunciante — ele lê ao consultar o
  protocolo."); formulário de mensagem só com `complaints.respond` e
  denúncia não encerrada; cartão "Apuração" com Status, "Responsável atual:"
  (o nome de `handled_by`), "Notas internas (só a comissão vê)" (10 000),
  "Conclusão ao denunciante (visível pelo protocolo)" (5 000), "Salvar
  apuração"; sem `complaints.respond`, os campos desabilitados e "Você pode
  ver, mas não apurar (permissão complaints.respond)."; "Encerrada em <data
  e hora>." quando `closed_at`.
- **RHC19** — Salvar apuração (`C/ComplaintController.php:72-99`):
  `complaints.respond` + CSRF; inexistente → "Denúncia não encontrada.";
  situação fora da lista mantém a atual; notas aparadas e cortadas em 10 000
  (vazio → `NULL`); conclusão aparada e cortada em 5 000 (vazio → `NULL`);
  `handled_by` = quem salvou; `responded_at` = agora quando a conclusão nova
  difere da gravada (senão fica) — é a intenção do código, mas o PHP quase
  nunca a grava (PDR230: o `CASE` compara com a conclusão já trocada); o
  app grava a hora cheia quando a conclusão gravada muda (XR241); `closed_at` = agora se a situação é
  `concluida` ou `arquivada`, senão `NULL`; auditoria `update` em
  `complaints` com `{"old":{"status":...},"new":{"status":...}}` (só a
  comissão, nada do denunciante); "Denúncia atualizada: <Situação>.".
- **RHC20** — Mensagem da comissão (`C/ComplaintController.php:101-121`,
  `M/Complaint.php:154-169`): `complaints.respond` + CSRF; texto aparado e
  cortado em 5 000; vazio ou denúncia inexistente → "Escreva a mensagem.";
  encerrada → "Denúncia encerrada: reabra (status "em apuração") para
  conversar com o denunciante."; grava com o `user_id` de quem escreve;
  `responded_at` = agora; denúncia `nova` passa a `em_apuracao` e
  `handled_by` ganha quem escreveu se estava vazio; "Mensagem enviada. O
  denunciante a verá ao consultar o protocolo.". No app, a hora da
  mensagem é a hora cheia (XR206).
- **RHC21** — Acompanhamento sem login (`C/ComplaintController.php:236-294`,
  `M/Complaint.php:87-101`, `V/complaints/track.php`): protocolo aparado e
  em maiúsculas no formato `DEN-\d{4}-[A-Z0-9]{6}`, chave aparada e em
  minúsculas com 32 hexadecimais, comparação do hash em tempo constante;
  achou → protocolo, situação, "Aberta em <data> · <categoria>", assunto (o
  relato não é repetido), "Conclusão da comissão:" ou "Ainda sem conclusão.
  Volte a consultar mais tarde." (só `nova`/`em_apuracao`), mensagens
  ("Comissão · <data e hora>" / "Você · <data>"; "Nenhuma mensagem."),
  formulário de resposta (não encerrada), "Consultar outro protocolo"; não
  achou → o formulário ("Acompanhar denúncia", "Informe o protocolo e a
  chave recebidos ao abrir a denúncia. Esta consulta não exige login e não
  registra quem consultou.", "Consultar"); página `noindex, nofollow`.
- **RHC22** — Falhas do acompanhamento (`C/ComplaintController.php:215-271`):
  só a falha espera `min(3 s, 0,4 s × (1 + min(falhas, 6)))`; as falhas do
  navegador vão no cookie `den_falhas` (15 min) e as do IP em
  `login_attempts` como `denuncia@<ip>` (contadas nos últimos 15 min); acima
  de 15 falhas do navegador ou 30 do IP só a mensagem muda — "Muitas
  tentativas. Aguarde alguns minutos e tente de novo." em vez de "Protocolo
  ou chave não conferem." —, e o acerto nunca é negado (num hospital todo
  mundo sai pelo mesmo IP); acerto com falhas zera o cookie. No app, sem
  cookie e sem IP em claro (XR204).
- **RHC23** — Resposta do denunciante (`C/ComplaintController.php:273-283`,
  `M/Complaint.php:154-161,196-206`): POST com o texto e o CSRF; aparado e
  cortado em 5 000; com texto e denúncia não encerrada → grava (autor
  `denunciante`, sem `user_id`, hora truncada), avisa a comissão ("Nova
  mensagem na denúncia <protocolo>", "O denunciante respondeu.", o mesmo
  link, tipo `info`, hora truncada) e mostra "Mensagem enviada à comissão.";
  com texto e encerrada → "Esta denúncia já foi encerrada; não aceita novas
  mensagens."; sem texto, nada.
- **RHC24** — Portal: a aba "Denúncias" da Minha Área tem o formulário de
  abertura e a consulta ("Acompanhar uma denúncia", que abre a página
  pública em outra aba; `V/my/_denuncias.php`). Nesta parte: páginas
  próprias com os mesmos textos (DR213); a aba é da (d).
- **RHC25** — Comissão (`R/module.php:344-349`): o preset `comissao`
  (`complaints.view`, `complaints.respond`) fica **fora** do preset `rh` de
  propósito (a denúncia pode ser sobre o RH); quem só tem o perfil do RH
  recebe 403 em `complaints` (roteiro RH-48). A conta com o perfil da
  comissão não é "conta comum" para a DR19 da parte (a): o RH não a vincula
  pelo CPF nem lhe redefine a senha.

### C. Comunicados (RH10)

- **RHC26** — Tipos (`M/Announcement.php:13`): `informativo` "Informativo",
  `urgente` "Urgente", `celebracao` "Celebração"; selos `urgente`
  `bg-danger`, `celebracao` `bg-success`, os demais `bg-info text-dark`.
- **RHC27** — Lista (`C/AnnouncementController.php:18-33`,
  `M/Announcement.php:21-49`, `V/announcements/index.php`):
  `announcements.view`; quem gerencia (`announcements.create` ou
  `announcements.edit`) vê tudo, rascunhos e expirados, de todos os
  departamentos; quem não gerencia e tem `my.view` vai aos comunicados do
  portal; os demais (sem `my.view`) veem só o publicado (`published_at` ≤
  agora), vigente (`expires_at` vazio ou ≥ hoje), marcado para o portal e do
  seu departamento (`EmployeeAccess::departmentOf`) ou geral. Ordem: fixos
  primeiro, depois `COALESCE(published_at, created_at)` decrescente; sem
  paginação. Cartão: capa, "Rascunho", "Expirado", "Fixo", o tipo, "Não
  lido", título, autor · "criado em <data e hora>" ou a data de publicação ·
  "Todos" ou o departamento · "válido até <data>"; para quem gerencia, "N
  leitura(s)", "Portal", "E-mail" (com ✓ e o título "E-mails enfileirados em
  ..." / "E-mail será enviado ao publicar") e o clipe do anexo; o resumo ou
  os 300 primeiros caracteres do texto com "…"; "Ler completo", editar
  (`edit`), "Publicar" (rascunho e `create`), excluir (`delete`, "Excluir
  este comunicado?"); vazio "Nenhum comunicado publicado.". "Novo
  comunicado" com `create`.
- **RHC28** — Formulário (`C/AnnouncementController.php:35-62`,
  `V/announcements/form.php`): "Novo Comunicado"/"Editar Comunicado";
  "Título" (obrigatório, 200), "Tipo", "Resumo" (300, "Uma frase curta
  exibida na lista, na notificação e no e-mail"), "Corpo do comunicado"
  (editor de texto rico; sem o editor, um texto simples com "O editor de
  texto rico não pôde ser carregado — o comunicado será salvo como texto
  simples."), "Imagem de capa (JPG/PNG, até 5 MB)" com "Remover imagem
  atual", "Anexo (PDF, imagem, Word ou Excel, até 5 MB)" com "Remover anexo
  atual", "Departamento-alvo" (os ativos e "Todos os departamentos"),
  "Validade (exibir até)", "Fixar no topo", "Exibir na Minha Área (portal)"
  (marcado no novo), "Enviar por e-mail ao publicar" (travado depois do
  envio, com "E-mails enfileirados em <data e hora>."; antes, "Somente
  funcionários ativos do público-alvo com e-mail real."), publicação
  ("Publicar agora", marcado no novo, "Desmarque para salvar como
  rascunho."; publicado: "Publicado em ..." e "Voltar para rascunho
  (despublicar)"); "Salvar comunicado"/"Salvar alterações", "Cancelar".
  Editar inexistente → "Comunicado não encontrado.".
- **RHC29** — Validação e gravação (`C/AnnouncementController.php:115-162`):
  título aparado e cortado em 200; o HTML do editor passa pelo sanitizador
  dos documentos (`DocLayout::sanitizeHtml`); o texto puro é derivado dele
  (fim de `p`, `div`, `li`, `h1`–`h6` e `br` viram quebra, tags tiradas,
  entidades decodificadas, aparado); com o HTML vazio e o texto simples
  preenchido, vale o texto simples e o HTML vira o texto escapado com
  `<br>`; sem título ou sem texto → "Título e corpo do comunicado são
  obrigatórios."; tipo fora da lista → `informativo`; `published_at`: no
  novo com "Publicar agora", agora; no existente fica, e "despublicar" o
  zera; resumo cortado em 300 (vazio → `NULL`); departamento 0 → `NULL`;
  validade pelo `Sanitize::date`; fixar e portal como marcas; `send_email`
  fica o gravado depois do envio; capa só `jpg`, `jpeg` e `png`, na pasta
  pública `announcements/` (erro "Imagem: <erro>"), trocar apaga a antiga e
  remover zera; anexo na pasta privada `announcement_files/` com o nome
  original cortado em 255 (erro "Anexo: <erro>"); `created_by` no novo.
- **RHC30** — Auditoria só com o id: `create`, `update`, `publish` e
  `delete` em `announcements` (`C/AnnouncementController.php:71,84,97,186`).
- **RHC31** — Ao salvar (criar, editar ou publicar) um comunicado publicado
  com `published_at` ≤ agora, o despacho (`C/AnnouncementController.php:103-112`,
  `M/Announcement.php:126-160`): (1) se marcado para o portal e ainda sem
  `notified_at`, uma notificação para cada pessoa do público com conta
  vinculada — título "Comunicado: <título>" (corte da U6), mensagem o resumo
  ou os 160 primeiros caracteres do texto, link
  `index.php?m=rh&page=my&action=announcement&id=<id>`, tipo `warning` se
  urgente, senão `info`, módulo `rh` —, e grava `notified_at`; (2) se
  `send_email` e ainda sem `emailed_at`, enfileira o e-mail para cada pessoa
  do público com e-mail real (assunto "[Comunicado] <título>", módulo `rh`,
  `ref_type` `announcement`, `ref_id` o id) e grava `emailed_at` mesmo sem
  destinatário. Mensagens: "Comunicado publicado." / "Comunicado salvo como
  rascunho." (criar), "Comunicado atualizado." (editar), seguidas de " N
  funcionário(s) notificado(s) no portal." e " N e-mail(s)
  enfileirado(s)." quando houver. Edições depois não reenviam nada.
- **RHC32** — Público-alvo (`M/Announcement.php:96-117`): funcionários
  ativos e não anonimizados do departamento-alvo (ou todos), com a conta
  vinculada por `rh_user_profile`; e-mail real = o do funcionário se válido
  e não for o substituto `@sem-email.local`, senão o da conta ativa, em
  minúsculas; sem e-mail real, só a notificação. O PHP notifica também a
  conta inativa (PDR210; XR214).
- **RHC33** — Publicar rascunho (`C/AnnouncementController.php:89-101`):
  `announcements.create` + CSRF; inexistente → "Comunicado não
  encontrado."; só se ainda não publicado: `published_at` = agora,
  auditoria `publish`, despacho e "Comunicado publicado."; volta à lista.
- **RHC34** — Leitura no módulo (`C/AnnouncementController.php:164-175`,
  `V/announcements/show.php`): `announcements.view`; pode ler (regra de
  `M/Announcement.php:80-84`): quem gerencia lê tudo; os demais, só o
  marcado para o portal, publicado, vigente e do seu departamento ou geral —
  senão "Comunicado indisponível." (volta ao portal para quem tem `my.view`
  e não gerencia; senão à lista); registra a leitura (uma vez por conta,
  `INSERT IGNORE`); mostra capa, "Rascunho", "Fixo", o tipo, título, resumo,
  "Publicado em ..." ou "Criado em ...", "válido até", o corpo (o HTML
  gravado, já sanitizado, ou o texto com quebras) e o anexo (o nome ou
  "Anexo"); "Editar" com `edit`, "Voltar".
- **RHC35** — Leitura no portal (`C/MyController.php:61-74,97-118`,
  `V/my/announcement.php`): `my.view` + `announcements.view`; exige vínculo
  com funcionário — sem vínculo, quem tem `dashboard.view` vai ao painel com
  "Seu usuário não está vinculado a um funcionário — a Minha Área é
  exclusiva de funcionários." e os demais à entrada com "Seu usuário ainda
  não está vinculado a um funcionário. Procure o RH."; funcionário
  inexistente → "Registro de funcionário não encontrado."; o comunicado tem
  de estar no portal e visível para o departamento do funcionário, senão
  "Comunicado indisponível."; registra a leitura; "Voltar aos comunicados".
- **RHC36** — Excluir (`C/AnnouncementController.php:177-189`):
  `announcements.delete` + CSRF; apaga capa e anexo, a linha (as leituras
  saem em cascata) e audita; "Comunicado excluído." (também para id
  inexistente: PDR211).
- **RHC37** — E-mail (`M/Announcement.php:163-198`): só o corpo, dentro da
  casca do portal: o rótulo do tipo em maiúsculas na cor do tipo (urgente =
  cor de perigo da marca, celebração = cor de sucesso, senão a primária do
  e-mail), a capa pelo endereço público do arquivo, o resumo em itálico, o
  corpo (HTML gravado ou texto), "📎 Anexo disponível no portal: <nome>";
  `accent` = a cor do tipo, `preheader` = 140 caracteres do resumo ou do
  texto sem tags, botão "Abrir no portal do funcionário" com o endereço
  absoluto da leitura no portal. No app, sem a capa (XR230).

### D. Pesquisas (RH10)

- **RHC38** — Tipos (`M/Survey.php:24-35`): de pesquisa `clima` "Clima",
  `enps` "eNPS", `pulse` "Pulse", `custom` "Personalizada"; de pergunta
  `rating` "Avaliação (1–5 estrelas)", `scale` "Escala numérica", `yes_no`
  "Sim / Não", `choice` "Escolha única", `multiple` "Múltipla escolha",
  `text` "Texto livre", `number` "Número", `date` "Data"; formato da
  resposta por tipo (`M/Survey.php:6-14`): `rating` e `scale` em `rating`;
  `yes_no` em `rating` 1/0 e `answer` `sim`/`nao`; `choice` em `answer` (o
  texto da opção); `multiple` em `answer` como JSON sem escapar Unicode;
  `text` em `answer`; `number` em `rating` (arredondado) e `answer` (o valor
  com ponto); `date` em `answer` (`AAAA-MM-DD`).
- **RHC39** — Lista (`C/SurveyController.php:18-38`, `M/Survey.php:89-99`,
  `V/surveys/index.php`): `surveys.view`; gerencia = `surveys.create`,
  `surveys.edit` ou `surveys.delete`; quem não gerencia e tem `my.view` vai
  às pesquisas do portal; os demais veem a lista sem rascunhos. Ordem
  `ativa`, `rascunho`, `encerrada` e, dentro, a criação mais nova primeiro;
  sem paginação. Cartão: situação com a primeira letra maiúscula, tipo,
  "Anônima", "Portal", e-mail (com ✓ depois do envio), título, "Todos" ou o
  departamento, "N pergunta(s)", "N resposta(s)" (participações), o período;
  "Resultados" (gerencia) ou "Aberta para respostas"/"Encerrada"; responder
  pelo portal (aberta e `my.view`), editar (`edit`), excluir (`delete`,
  "Excluir a pesquisa e todas as respostas?"); vazio "Nenhuma pesquisa
  criada."; "Nova pesquisa" com `create`.
- **RHC40** — Formulário (`C/SurveyController.php:40-61`,
  `V/surveys/form.php`): "Nova Pesquisa"/"Editar Pesquisa"; "Título"
  (obrigatório, 200), "Descrição / instruções", "Tipo", "Status"
  ("Rascunho", "Ativa (publicar)", "Encerrada"), "Início", "Fim",
  "Departamento-alvo" (os ativos e "Todos os departamentos"), "Anônima
  (respostas sem identificação)" (marcada no novo), "Exibir na Minha Área
  (portal)" (marcada no novo), "Enviar por e-mail ao ativar" (travado depois
  do envio); construtor de perguntas: texto (1 000), tipo, "Texto de apoio
  (opcional)" (255), "Obrigatória", opções ("Uma opção por linha (mínimo
  2)"), escala (mínimo, máximo, rótulos de 60), mover para cima/baixo,
  remover ("Remover esta pergunta?"), contador; o novo começa com uma
  pergunta de avaliação; escolha com menos de 2 opções é barrada no
  navegador ("Perguntas de escolha precisam de ao menos 2 opções (uma por
  linha)."); com respostas, as perguntas ficam somente leitura ("Esta
  pesquisa já possui respostas: as perguntas estão congeladas para
  preservar os resultados."). Editar inexistente → "Pesquisa não
  encontrada.".
- **RHC41** — Normalização (`C/SurveyController.php:121-174`): tipo fora da
  lista → `clima`; situação fora → `rascunho`; título cortado em 200;
  descrição vazia → `NULL`; departamento 0 → `NULL`; datas pelo
  `Sanitize::date`; `send_email` fica o gravado depois do envio; pergunta
  sem texto é ignorada; tipo de pergunta fora → `rating`; escolha: opções
  aparadas, sem repetidas, cortadas em 200, e com menos de 2 a pergunta é
  descartada; escala: máximo ≤ mínimo vira 0..10 e amplitude acima de 100
  vira mínimo + 100; rótulos em 60; apoio em 255. Sem título → "Título
  obrigatório."; sem pergunta válida → "Adicione ao menos uma pergunta.".
- **RHC42** — Gravar as perguntas (`M/Survey.php:58-86`): troca o conjunto:
  a que veio com id da mesma pesquisa é atualizada, as outras são
  inseridas, as que sumiram são apagadas; `sort_order` 1..n; `options` em
  JSON (`{"options":[...]}` na escolha, `{"min","max","min_label","max_label"}`
  na escala) ou `NULL`.
- **RHC43** — Criar e editar (`C/SurveyController.php:63-108`): criar →
  "Pesquisa criada com N pergunta(s)."; editar → "Pesquisa atualizada." e,
  com participação, as perguntas não mudam e o aviso ganha " As perguntas
  não foram alteradas porque já existem respostas."; auditoria `create` e
  `update` em `surveys` só com o id.
- **RHC44** — Ao salvar com situação `ativa`, o despacho
  (`M/Survey.php:304-359`), com o mesmo público dos comunicados (RHC32): (1)
  se marcada para o portal e ainda sem `notified_at`, notificação "Nova
  pesquisa: <título>" (corte da U6), "Sua opinião é importante — responda
  pelo portal.", link `index.php?m=rh&page=my&action=survey&id=<id>`, tipo
  `info`, e grava `notified_at`; (2) se `send_email` e ainda sem
  `emailed_at`, e-mail "[Pesquisa] <título>" (`ref_type` `survey`) com a
  descrição, "Disponível até <data>." e, na anônima, "🔒 Esta pesquisa é
  **anônima**: suas respostas não são vinculadas ao seu nome."; botão
  "Responder agora"; cor de destaque da marca; grava `emailed_at`. O aviso
  ganha as contagens como no comunicado.
- **RHC45** — Encerrar (`C/SurveyController.php:111-118`): `surveys.edit` +
  CSRF; situação `encerrada`; auditoria `close`; "Pesquisa encerrada." e
  vai aos resultados (o PHP não confere a existência: PDR211).
- **RHC46** — Excluir (`C/SurveyController.php:306-313`): `surveys.delete` +
  CSRF; perguntas, respostas e participações saem em cascata; auditoria
  `delete`; "Pesquisa excluída.".
- **RHC47** — Aberta e público (`M/Survey.php:102-115`): aberta = situação
  `ativa` e hoje entre `starts_at` e `ends_at` (os vazios não limitam);
  público = sem departamento ou o departamento da pessoa.
- **RHC48** — Resultados (`C/SurveyController.php:176-193`,
  `M/Survey.php:215-295`, `V/surveys/show.php`): `surveys.create` ou
  `surveys.edit` (nunca o funcionário); inexistente → "Pesquisa não
  encontrada."; selos (situação, tipo, "Anônima"/"Identificada",
  departamento ou "Todos os departamentos", período) e a descrição; cartões
  "Participantes", "Público-alvo (com acesso)" (funcionários ativos, não
  anonimizados, com conta ativa vinculada), "Taxa de participação"
  (`min(100, round(participantes × 100 / público))`, verde ≥ 60, amarelo
  ≥ 30, vermelho abaixo, "—" sem público) e "Perguntas"; por pergunta, na
  ordem, com o tipo e "N resposta(s)" ("Sem respostas." sem nenhuma):
  avaliação e escala — média com 2 casas, barra (posição da média na
  escala; verde ≥ 70 %, amarelo ≥ 40 %) e a distribuição de cada valor com
  contagem e %; número — média, mínimo e máximo; sim/não, escolha e
  múltipla — contagem por opção, as opções gravadas que já não existem
  entram no fim, % sobre a soma (na múltipla, sobre as respostas da
  pergunta, com a nota "Percentual sobre o total de respondentes (cada um
  pode marcar várias opções)."); data — lista das datas (dd/mm/aaaa);
  texto — lista dos textos (na anônima, em ordem aleatória, pelo id).
  "Encerrar" ("Encerrar a pesquisa? Não será mais possível responder.") com
  `edit` e pesquisa ativa; o cartão "Responder" na própria tela para quem
  gerencia (aberta, ainda não respondeu e do público ou com
  `surveys.create`: "Você já respondeu esta pesquisa.", "Esta pesquisa não é
  destinada ao seu departamento.", "A pesquisa não está aberta para
  respostas.").
- **RHC49** — Responder (`C/SurveyController.php:196-256,262-304`):
  `surveys.view` + CSRF; inexistente ou fechada → "Pesquisa
  indisponível."; fora do público e sem `surveys.create` → "Esta pesquisa
  não é destinada ao seu departamento."; já participou → "Você já respondeu
  esta pesquisa."; cada resposta conferida pelo tipo: avaliação 1..5;
  escala inteiro entre os limites da pergunta (só número); sim/não `sim` ou
  `nao`; escolha uma das opções (texto exato); múltipla as opções marcadas
  que existem (sem repetir; nenhuma = em branco); número com vírgula ou
  ponto (o valor com ponto em `answer`, arredondado em `rating`); data pelo
  `Sanitize::date`; texto pelo `Sanitize::string` cortado em 4 000;
  obrigatória em branco ou inválida → erro, opcional em branco → nada
  gravado; com erro → "Responda corretamente: <até 60 caracteres de cada
  pergunta, separadas por '; '>"; grava tudo numa transação; erro do banco
  → "Não foi possível registrar a resposta. Tente novamente."; sucesso →
  "Resposta registrada. Obrigado por participar!"; volta ao portal (com
  `my.view`) ou à lista.
- **RHC50** — Anônima sem horário nem número (U4; `M/Survey.php:117-187`,
  `C/SurveyController.php:226-247`): na pesquisa anônima, cada resposta é
  gravada sem `user_id`, com `created_at` = o dia em que a pesquisa foi
  criada às 00:00:00 e com `id` aleatório entre 1 e 2^40 (até 5 sorteios
  na chave repetida); a participação, com `completed_at` = hoje às
  00:00:00; na identificada, a resposta com o `user_id` e a hora do banco e
  a participação com a hora; o contador de ids da tabela fica em 2^41
  (migração 023), conferido antes de gravar qualquer resposta, fora da
  transação. Teste que prova que não dá para ligar resposta e pessoa pelo
  horário, pela ordem nem pelo contador (§7).
- **RHC51** — Responder no portal (`C/MyController.php:77-94`,
  `V/my/survey.php`, `V/surveys/_answer_form.php`): `my.view` +
  `surveys.view`; vínculo com funcionário como na RHC35; a pesquisa tem de
  estar no portal e no público do departamento do funcionário, senão
  "Pesquisa indisponível."; mostra o tipo, "Anônima" ou "Identificada",
  título, descrição, "Disponível até <data>"; depois "Você já respondeu esta
  pesquisa. Obrigado pela participação!", "Esta pesquisa não está aberta
  para respostas no momento.", "Esta pesquisa ainda não possui perguntas."
  ou o formulário: cada pergunta numerada com "*" na obrigatória, o texto
  de apoio, os controles por tipo (cinco estrelas; botões de min a max com
  os rótulos; "Sim"/"Não"; rádios; caixas com "Marque todas as opções que se
  aplicam."; número; data de 1900 em diante; texto de 4 000), a conferência
  das obrigatórias no navegador ("Esta pergunta é obrigatória.") e o rodapé
  ("Pesquisa anônima: suas respostas não são vinculadas ao seu nome —
  apenas registramos que você participou." ou "Pesquisa identificada: suas
  respostas ficam associadas ao seu usuário."); "Enviar respostas";
  "Voltar às pesquisas".
- **RHC52** — O componente de perguntas (os 8 tipos: os controles da
  resposta, a conferência e as estatísticas) é **reutilizável**: o Meu
  espaço (etapa 8, MEU2) o usa (plano, RH10). No app: contratos em
  `packages/shared/src/rh/perguntas.ts` (sem nada do RH no nome dos tipos) e
  o componente da web em `apps/web/src/componentes/perguntas/`.

### E. Processos seletivos (RH11)

- **RHC53** — Lista de vagas (`C/RecruitmentController.php:14-37`,
  `V/recruitment/index.php`): `recruitment.view`; filtro "Abertas"
  (`aberta`), "Fechadas" (`fechada`), "Todas"; a mais nova primeiro; cartão
  com título (link ao processo), situação com a primeira letra maiúscula,
  departamento ou "Sem departamento", a descrição (duas linhas), "N
  candidato(s)" (todos os candidatos da vaga), a data de criação, "Ver
  Processo"; "Nova Vaga" com `recruitment.create`; vazio "Nenhuma vaga
  encontrada.".
- **RHC54** — Nova vaga (`C/RecruitmentController.php:39-88`,
  `V/recruitment/form.php`): `recruitment.create`; "Título da Vaga"
  (obrigatório), "Departamento" (os ativos, "Selecione"), "Descrição",
  "Requisitos" ("Status" só na edição); sem título → "Título é
  obrigatório."; situação `aberta`; cria as etapas "Triagem", "Entrevista
  RH", "Teste Prático", "Entrevista Final" e "Contratação" com a ordem 1 a
  5; auditoria `create` em `recruitment_jobs`; "Vaga criada com sucesso." e
  vai ao processo.
- **RHC55** — Processo (kanban) (`C/RecruitmentController.php:90-137`,
  `V/recruitment/show.php`): `recruitment.view`; inexistente → "Vaga não
  encontrada."; detalhes (departamento ou "-", descrição); só na vaga
  aberta, o link público da candidatura com "Copiar" e o botão de abrir;
  coluna "Inscritos" (candidatos sem etapa) e uma por etapa (na ordem), com
  a contagem; cartão com nome, e-mail e "Currículo" (download); só nas
  colunas de etapa e com `recruitment.edit`, "Aprovar" e reprovar ("Reprovar
  candidato?"); com `recruitment.edit`, a dica "Arraste os cartões entre as
  colunas para atualizar a etapa do candidato." e o arrastar entre colunas,
  que move o candidato (RHC57); soltar em "Inscritos" não é aceito (o
  cartão volta); em erro, o aviso e o cartão volta; "Editar" (`edit`),
  "Excluir vaga" (`delete`, "Excluir esta vaga? Esta ação é irreversível e
  remove também o Kanban e as candidaturas vinculadas não
  desassociadas."), "Voltar".
- **RHC56** — Editar vaga (`C/RecruitmentController.php:139-186`):
  `recruitment.edit`; inexistente → "Vaga não encontrada." (na tela);
  grava título, descrição, requisitos, departamento (0 → `NULL`) e situação
  ("Aberta"/"Fechada"); auditoria `update`; "Vaga atualizada." e vai ao
  processo.
- **RHC57** — Mover candidato (`C/RecruitmentController.php:195-246`):
  `recruitment.edit` + CSRF; a etapa e o candidato têm de ser da vaga, senão
  "Vaga, candidato ou etapa inválidos."; candidato vai para a etapa com
  situação `em_andamento`; grava o progresso (`pendente`, a nota "Movido via
  Kanban" que a tela manda, quem avaliou, agora); auditoria `update` em
  `candidates`; "Candidato movido com sucesso."; pelo arrastar, a resposta é
  `{"ok","message"}` (400 no erro).
- **RHC58** — Avaliar (`C/RecruitmentController.php:251-274`):
  `recruitment.edit` + CSRF; situação `aprovado` ou `reprovado`; a nota
  ("Aprovado na etapa <etapa>"/"Reprovado na etapa <etapa>") entra no fim de
  `notes` como quebra de linha + "dd/mm/aaaa: <nota>"; reprovado vai para o
  banco de talentos (`in_talent_pool = 1`); auditoria `evaluate`;
  "Candidato avaliado com sucesso.".
- **RHC59** — Excluir vaga (`C/RecruitmentController.php:276-287`):
  `recruitment.delete` + CSRF; etapas e progressos saem em cascata e os
  candidatos ficam sem vaga (`SET NULL`); auditoria `delete`; "Vaga
  excluída.".

### F. Vagas públicas, candidatura, acompanhamento e exclusão (RH11)

- **RHC60** — Vagas abertas, sem login (`C/PublicRecruitmentController.php:18-29`,
  `V/public_recruitment/index.php`): "Vagas Disponíveis"; cartão com
  título, departamento ou "Geral", descrição e requisitos ("Requisitos:"),
  "Candidatar-se"; vazio "Nenhuma vaga disponível no momento."; no alto,
  "Acompanhar Candidatura". O título e a marca da página são fixos no PHP
  ("RH Hospital — Trabalhe Conosco"); no app, o nome da instituição (como a
  política, RHC70).
- **RHC61** — Formulário (`C/PublicRecruitmentController.php:34-56`,
  `V/public_recruitment/apply.php`): só vaga aberta, senão "Vaga não
  encontrada ou já encerrada." na lista; mostra título, departamento e
  descrição; "Nome Completo"_, "E-mail"_, "Telefone", "CPF", "Área de
  Atuação" ("Ex: Enfermagem"), "Experiência Profissional", "Currículo"
  ("Formatos: PDF, DOC, DOCX. Máximo: 5MB."), o aceite "Li e concordo com a
  Política de Privacidade e autorizo o tratamento dos meus dados pessoais
  para fins de processo seletivo, nos termos da Lei Geral de Proteção de
  Dados (LGPD)." (com o link à política), "Enviar Candidatura", "Ver outras
  vagas"; a isca `website` escondida e o carimbo `form_ts` com a hora do
  formulário.
- **RHC62** — Envio, na ordem (`C/PublicRecruitmentController.php:61-174`):
  só POST (senão volta às vagas); CSRF; isca preenchida → "Inscrição
  recebida." sem gravar nada; carimbo ausente ou com menos de 3 s → "Por
  favor, preencha o formulário com calma e tente novamente."; 3 envios por
  hora por IP (`public_apply_max_per_hour`, `R/config/app.php`) → "Limite de
  envios excedido. Tente novamente mais tarde."; sem o aceite → "É
  necessário aceitar a Política de Privacidade (LGPD) para se inscrever.";
  sem nome ou com e-mail inválido → "Nome e e-mail válidos são
  obrigatórios."; CPF preenchido e inválido → "CPF inválido."; nome acima
  de 200 ou experiência acima de 5 000 caracteres → "Dados enviados são
  muito extensos."; mesma vaga e mesmo e-mail → "Você já se candidatou a
  esta vaga com este e-mail."; vaga não aberta → "Vaga não encontrada ou já
  encerrada."; currículo pelo envio do RH na pasta privada `resumes/` →
  "Erro no envio do currículo: <erro>"; grava o candidato (token de 64
  hexadecimais, situação `inscrito`, `lgpd_consent_at` = agora,
  `lgpd_consent_ip` = o IP) e a linha de controle de envio
  (`rh_public_submissions`: IP, vaga, e-mail cortado em 200); "Inscrição
  realizada com sucesso! Seu código de acompanhamento: <12 primeiros
  caracteres do token>" (PDR214; XR216). Os campos pelo `Sanitize` (nome,
  área e experiência como texto; e-mail; telefone; CPF só dígitos).
- **RHC63** — IP do cliente (`H/RateLimit.php:16-39`): o `REMOTE_ADDR`; só
  com proxy confiável (`security.trust_proxy`), o salto mais à direita dos
  cabeçalhos. No app: o `req.ip` do contexto público, que, atrás do Nginx
  novo (`proxy_set_header X-Forwarded-For $remote_addr` e
  `trustProxy: 'loopback'`), é o endereço que chegou ao Nginx (§13).
- **RHC64** — Acompanhar (`C/PublicRecruitmentController.php:179-215`,
  `V/public_recruitment/track.php`): o token de 64 hexadecimais, igualdade
  exata; achou → nome, "Vaga: <título>", "Status:" (selos: `inscrito`
  `bg-info`, `em_andamento` `bg-primary`, `aprovado` `bg-success`,
  `reprovado` `bg-danger`, os demais `bg-secondary`; o texto com a primeira
  letra maiúscula e `_` como espaço), "— Etapa: <etapa atual>", "Progresso"
  (data dd/mm/aaaa, etapa e situação, na ordem de gravação) e "Direito ao
  esquecimento (LGPD)" com a exclusão; não achou → "Candidatura não
  encontrada. Verifique o código."; links às vagas e à política. O PHP
  recebe o token pela URL (PDR215; XR216).
- **RHC65** — Excluir pelo token (`C/PrivacyController.php:23-55`,
  `H/Lgpd.php:171-183`): só POST; CSRF; token fora do formato → "Token
  inválido."; acha o candidato pela igualdade; apaga o currículo e a linha
  (o progresso sai em cascata) e audita `lgpd_delete_candidate` em
  `candidates` com o id; "Sua candidatura e dados pessoais foram removidos
  do nosso sistema." ou "Não foi possível localizar a candidatura."; volta
  ao acompanhamento. O PHP deixa as linhas de controle de envio (PDR216;
  XR217).

### G. Banco de talentos (RH11)

- **RHC66** — Lista (`C/TalentPoolController.php:14-62`,
  `V/talent_pool/index.php`): `talent_pool.view`; só `in_talent_pool = 1`;
  "Buscar" ("Nome, e-mail ou área...") em nome, e-mail e área; "Área" (as
  áreas distintas do banco, em ordem); 20 por página (parâmetro `p`); o mais
  novo primeiro; colunas Nome, E-mail, Telefone, Área, Vaga Original,
  Currículo (download), Ações (ver; remover com `talent_pool.delete`,
  "Remover do banco de talentos?"); "N candidato(s)" e a paginação; vazio
  "Nenhum candidato no banco de talentos."; "Exportar" com
  `talent_pool.export`.
- **RHC67** — Ficha (`C/TalentPoolController.php:64-89`,
  `V/talent_pool/show.php`): fora do banco ou inexistente → "Candidato não
  encontrado no banco de talentos."; "Dados do Candidato" (nome, e-mail,
  telefone, CPF, área, vaga original, situação, "Data de Inscrição"),
  "Experiência" ("Nenhuma experiência informada."), "Baixar Currículo",
  "Notas".
- **RHC68** — Remover (`C/TalentPoolController.php:91-103`):
  `talent_pool.delete` + CSRF; `in_talent_pool = 0` (o candidato fica);
  auditoria `update` em `candidates`; "Candidato removido do banco de
  talentos.".
- **RHC69** — CSV (`C/TalentPoolController.php:105-128`, `H/Export.php`):
  `talent_pool.export`; todo o banco em ordem de nome; colunas Nome, E-mail,
  Telefone, Área (`?? '-'`: "-" só quando NULL; a vazia, que o formulário
  público grava, sai vazia), Vaga Original ("-" sem vaga), Status (primeira letra
  maiúscula, `_` como espaço), Data (dd/mm/aaaa); arquivo
  `banco_talentos_AAAA-MM-DD.csv`, BOM e `;`. O PHP não neutraliza fórmulas
  (PDR217; XR218).

### H. Política de privacidade (RH11)

- **RHC70** — Página pública (`C/PrivacyController.php:8-17`,
  `V/privacy/index.php`): título "Política de Privacidade — <instituição>";
  as oito seções com o texto do PHP (dados coletados, finalidade, base
  legal, compartilhamento, retenção, direitos, segurança, encarregado); o
  contato é o `mail.from` (sem ele, o PHP mostra um endereço fixo de
  exemplo, `V/privacy/index.php:73,84`; DR215); "Última atualização: <hoje>"
  (PDR219; XR226); "Voltar" às vagas; o link para o acompanhamento da
  candidatura.

### I. Onboarding e offboarding (RH12)

- **RHC71** — Painel (`C/OnboardingController.php:7-32`,
  `V/onboarding/index.php`): `onboarding.view`; "Checklists em andamento":
  uma linha por funcionário e tipo (onboarding/offboarding) com o total de
  itens, os feitos e a última baixa, os não concluídos primeiro, depois
  tipo e nome; selo com a situação do funcionário quando não é `ativo`;
  barra "feitos/total" (com `aria-label` "N de M itens concluídos"); "Abrir"
  (progresso); "N em aberto de M"; vazio "Nenhum checklist atribuído
  ainda." (com "Atribuir a um funcionário." para quem gerencia); depois
  "Templates" (tipo, nome, "Ativo"/"Inativo", "Ver itens"; vazio "Nenhum
  template criado ainda."); "Novo Template" e "Atribuir Checklist" com
  `onboarding.manage_templates`.
- **RHC72** — Modelo (`C/OnboardingController.php:34-43`,
  `M/OnboardingTemplate.php:7-24`, `V/onboarding/show.php`):
  `onboarding.view`; inexistente → "Template nao encontrado."; o tipo e os
  itens numerados (título, descrição, papel responsável com a primeira
  letra maiúscula; vazio "Nenhum item neste template."); "Excluir" com
  `manage_templates` e a confirmação que diz quantos checklists já
  atribuídos serão apagados (contagem de funcionários distintos).
- **RHC73** — Novo modelo (`C/OnboardingController.php:45-76`,
  `V/onboarding/template_form.php`): `onboarding.manage_templates`; "Nome do
  template"* ("Ex: Admissao Enfermagem"), "Tipo" (Onboarding/Offboarding),
  "Departamento (opcional)" (os ativos, "Todos"); itens com título
  (obrigatório no navegador), descrição e papel ("Qualquer", "RH", "Gestor",
  "Admin"), "Adicionar item", remover; sem nome → "Nome e obrigatorio.";
  item sem título é ignorado; `sort_order` 1..n; ativo; auditoria `create` em
  `onboarding_templates`; "Template criado com N itens." e vai ao modelo.
  Não há edição de modelo (decisão de produto do PHP; DR211).
- **RHC74** — Atribuir (`C/OnboardingController.php:78-111`,
  `V/onboarding/assign.php`): `manage_templates`; "Funcionario"* (o PHP
  lista todos, desligados e anonimizados também: PDR221; XR221) e
  "Template"* (os ativos, "nome (Tipo)"); sem os dois → "Selecione
  funcionario e template."; modelo inexistente → "Template nao
  encontrado."; cria uma linha de progresso para cada item do modelo que o
  funcionário ainda não tem (chave única funcionário × item); auditoria
  `assign` em `onboarding_progress` com o id do funcionário e
  `{"new":{"template_id","items"}}`; "Checklist atribuido com N itens." e
  vai ao progresso.
- **RHC75** — Progresso (`C/OnboardingController.php:113-139`,
  `V/onboarding/progress.php`): `onboarding.view`; inexistente →
  "Funcionario nao encontrado."; "Checklist: <nome>"; barra "feitos/total
  (%)"; tabela (marcar, item com a descrição, modelo com a cor do tipo,
  "Responsavel" — o papel ou "Qualquer" —, "Concluido por", "Data"), por
  tipo e ordem do item; sem itens, "Nenhum checklist atribuído a <nome>."
  com "Atribuir checklist"; "Voltar" à ficha do funcionário.
- **RHC76** — Marcar item (`C/OnboardingController.php:141-156`):
  `onboarding.edit` + CSRF; inverte `completed`; marcado grava quem e quando
  (`completed_by`, `completed_at`), desmarcado zera os dois; auditoria
  `toggle` em `onboarding_progress` com o id do progresso; volta ao
  progresso.
- **RHC77** — Excluir modelo (`C/OnboardingController.php:158-167`):
  `manage_templates` + CSRF; itens e progressos saem em cascata; auditoria
  `delete`; "Template excluido.".

### J. Aniversariantes (RH13)

- **RHC78** — Lista do mês (`C/BirthdayController.php:24-42`,
  `H/BirthdayPoster.php:340-359`, `V/birthdays/index.php`):
  `birthdays.view`; "Mês" (1 a 12; inválido → o atual), "Ano (idade /
  cartaz)" (2000 a 2100 no campo; vazio → o atual), "Departamento" (os
  ativos, "Todos"); os funcionários **ativos e não anonimizados** com
  nascimento no mês, por dia e nome; cartão com "Hoje!" (dia e mês de hoje),
  a foto (ou o ícone), nome, departamento, "dd/mm — N anos" (N = ano
  escolhido − ano do nascimento); "Aniversariantes de <Mês>" com a
  contagem; vazio "Nenhum aniversariante neste mês."; "Exportar A4
  (imprimir/PDF)" com `birthdays.export` (leva mês, ano e departamento) e
  "Layout do A4" com `birthdays.configure`.
- **RHC79** — Cartaz (`C/BirthdayController.php:44-56`,
  `H/BirthdayPoster.php:365-475`): `birthdays.export`; auditoria `export` em
  `birthdays` com `{"new":{"month","year"}}`; o papel timbrado do layout
  escolhido (ou o padrão, ou um mínimo A4 retrato com margens 20/15/20/15);
  o título com os marcadores `{{mes}}`, `{{ano}}`, `{{org}}`, `{{total}}`
  (texto, escapado antes de trocar); a introdução (HTML) com os mesmos
  marcadores; o corpo pelo modelo: o bloco `{{#cada}}…{{/cada}}` repetido
  por aniversariante com `{{nome}}`, `{{dia}}` (dois dígitos), `{{data}}`
  (dd/mm), `{{departamento}}`, `{{cargo}}`, `{{foto}}` (a imagem, só com a
  foto ligada e existente) e `{{idade}}`, e `{{lista}}` trocado por uma
  tabela (colunas Dia, foto, Nome, Cargo, Departamento, Idade, conforme as
  opções do modo visual; no avançado, todas menos a idade); sem
  aniversariantes, "Nenhum aniversariante neste mês."; a barra "Imprimir /
  Salvar em PDF" e "Voltar"; os metadados do papel (título, autor = quem
  imprime, data de hoje, versão 1, setor "Recursos Humanos", subtítulo
  "Aniversariantes de <Mês>/<ano>"); com `pdf=1`, imprime sozinho; o CSS
  extra passa pelo filtro de CSS do papel (`CssSanitizer::cleanLayout`,
  `core/src/DocLayout.php:470-475`).
- **RHC80** — Configuração (`C/BirthdayController.php:61-171`,
  `H/BirthdayPoster.php:86-125,254-288`, `V/admin/birthdays.php`):
  `birthdays.configure`; as chaves `rh.birthdays.*` de `settings` (`mode`,
  `layout_id`, `title`, `intro_html`, `item_html`, `css`, `show_photo`,
  `order`, `model`, `columns`, `accent`, `card_bg`, `text_color`, `border`,
  `title_size`, `font_size`, `photo_shape`, `photo_size`, `show_day`,
  `show_date`, `show_position`, `show_department`, `show_age`,
  `show_emoji`) com os padrões (`H/BirthdayPoster.php:64-84,93-120`) e as
  faixas (colunas 1–4, título 8–48 pt, nome 6–24 pt, foto 8–60 mm), as cores
  `#rrggbb` (validadas como na marca; o destaque vazio herda a cor da
  impressão e da marca), modelo (`cartoes`, `lista`, `tabela`, `faixas`) e
  formato da foto (`circulo`, `arredondado`, `quadrado`) conferidos;
  **salvar** grava tudo, com o título sem tags e o HTML da introdução e do
  corpo pelo sanitizador dos documentos e o CSS sem `</style`, `<script`,
  `expression(`, `@import` e `javascript:` — "Layout do cartaz de
  aniversariantes salvo.", auditoria `configure`; **pré-visualizar** (POST,
  sem gravar) monta o cartaz do mês escolhido com os valores do formulário
  (HTML sanitizado; no modo visual, corpo e CSS gerados); **gerar avançado**
  grava o corpo e o CSS gerados e passa ao modo avançado — "HTML e CSS
  gerados a partir do visual. Agora o cartaz usa o modo avançado.",
  auditoria `configure` com `{"new":{"mode":"avancado"}}`; **restaurar
  visual** grava os padrões visuais e o modo visual, sem tocar no HTML e no
  CSS avançados — "Opções visuais restauradas." (sem auditoria, como o
  PHP). Rótulos de `V/admin/birthdays.php` ("Papel timbrado", "Título",
  "Texto de introdução", "Template HTML do corpo", "CSS", "Ordenação",
  "Incluir a foto do funcionário", "Mostrar em cada aniversariante",
  "Colunas", "Fundo do cartão", "Borda no cartão", "Tamanho do título",
  "Tamanho do nome", "Formato da foto", "Tamanho", "Salvar layout", a
  pré-visualização que recarrega ao mexer e "Abrir cartaz do mês
  (configuração salva)").
- **RHC81** — Modo visual (`H/BirthdayPoster.php:161-252`): corpo e CSS
  gerados das opções, por modelo (cartões em grade com a largura pelas
  colunas; lista com foto; faixas com a borda na cor de destaque; tabela),
  com dia ou data, emoji, foto, cargo, departamento e idade **desligáveis**
  (idade desligada e foto ligada por padrão); no modo visual, o corpo e o
  CSS gravados são ignorados (`H/BirthdayPoster.php:133-141`).

### K. Rotina de aniversários (RH13)

- **RHC82** — Aviso diário (`R/cron/check_birthdays.php`), o **primeiro**
  passo do cron do RH (`R/module.php:424-427`), que roda a cada execução do
  `cron.php` (de hora em hora, aos :05): os funcionários ativos com
  nascimento no dia e no mês de hoje; havendo algum, para cada conta com
  `birthdays.view` (inclui os administradores globais) que ainda não tem,
  hoje, uma notificação do RH com o título "Aniversariante(s) do dia!", uma
  notificação com esse título, a mensagem "Hoje fazem aniversário: <nomes
  separados por vírgula>.", o link `index.php?m=rh&page=birthdays&month=<M>`,
  tipo `info`, módulo `rh`. Em ano não bissexto, quem nasceu em 29/02 não é
  avisado (PDR223; regra de negócio, fica para o dono: DR212). A saída do
  PHP leva nomes e departamentos (`R/cron/check_birthdays.php:239`) e a
  mensagem do erro (`:246`); a do app, só ids e contagens (XR222). No app, o
  passo `aniversarios` da `rh-rotina`, num bloco próprio no começo.

### L. Anonimização (limpadores desta parte)

- **RHC83** — A anonimização da parte (a) (`anonimizarFuncionario`, DR10 e
  XR9) ganha os limpadores das tabelas desta parte (DR205): as respostas
  **identificadas** de pesquisa da conta vinculada, o progresso de
  onboarding do funcionário, as candidaturas ligadas ao funcionário pelo CPF
  ou pelo e-mail e as leituras de comunicado da conta; desde a revisão 2
  (seg2-04), também os avisos de aniversário com o nome da pessoa e a fila de
  e-mail endereçada a ela. O PHP não limpa nenhuma delas (`H/Lgpd.php`). O teste do atacante da parte (a) passa a
  procurar o nome, o CPF e o e-mail fictícios também nas tabelas desta
  parte.
- **RHC84** — As **denúncias não entram** na anonimização: não há vínculo
  nenhum entre denúncia e pessoa (`rh_complaints` e as mensagens do
  denunciante não têm `user_id`, `employee_id` nem IP; as mensagens da
  comissão têm o `user_id` de quem apurou, que é registro de trabalho). O
  que o denunciante escreveu de si mesmo (a identificação voluntária, o
  relato) fica, porque não há como achar — conferido e registrado (§12).

### M. Auditoria

- **RHC85** — Ações desta parte, todas no formato do RH (ação, entidade,
  id e, quando o PHP grava, `{"old":...,"new":...}` só com códigos — nunca
  texto digitado): `announcements` (`create`, `update`, `publish`,
  `delete`), `surveys` (`create`, `update`, `close`, `delete`),
  `recruitment_jobs` (`create`, `update`, `delete`), `candidates`
  (`update`, `evaluate`, `lgpd_delete_candidate`), `onboarding_templates`
  (`create`, `delete`), `onboarding_progress` (`assign`, `toggle`),
  `birthdays` (`export`, `configure`), `complaints` (`update`, só a
  comissão) e `download` (tipos `announcement`, `resume`, `complaint`).
  **Sem** auditoria: nenhuma ação do denunciante, o envio da candidatura
  pública, a resposta de pesquisa, a leitura de comunicado e a mensagem da
  comissão (`C/ComplaintController.php:101-121` não audita).

---

## 3. Superfície nova

Como na parte (a) (§3.1 de `porte-rh.md`): a coluna "Porta" é o
`config.perm` da rota, conferido pelo núcleo antes do handler — uma chave;
`a` + `b` (as duas, `{ todas }`: a porta da página no `R/index.php` somada à
da ação); `a` ou `b` (uma basta). Entre parênteses, o que a ação confere por
dentro. Toda gravação: CSRF do contexto (no público e no sem rastro, a
origem: `conferirOrigem`), 404 para id inexistente (XR215), 422 com a lista
de mensagens na ordem do PHP (`ErroValidacaoRh`), tetos explícitos (XR223) e
transação onde o PHP grava mais de uma tabela.

### 3.1 API autenticada — `{BASE_PATH}/api/rh/...`

| Método e caminho                                           | Porta                                                                                                                     | Requisitos          |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `GET /denuncias?situacao=&categoria=`                      | `complaints.view`                                                                                                         | RHC17, XR209        |
| `GET /denuncias/:id`                                       | `complaints.view`                                                                                                         | RHC18, XR206        |
| `PUT /denuncias/:id/apuracao`                              | `complaints.respond`                                                                                                      | RHC19               |
| `POST /denuncias/:id/mensagens`                            | `complaints.respond`                                                                                                      | RHC20, XR206        |
| `POST /denuncias/bilhete`                                  | `my.view` + `complaints.create` (rota sem log; Nginx sem log)                                                             | RHC10, DR201, XR202 |
| `GET /comunicados`                                         | `announcements.view` (quem gerencia vê tudo)                                                                              | RHC27, XR223        |
| `GET /comunicados/opcoes?id=`                              | `announcements.create` ou `announcements.edit`                                                                            | RHC28, XR210        |
| `POST /comunicados` (multipart)                            | `announcements.view` + `announcements.create`                                                                             | RHC28–RHC31         |
| `GET /comunicados/:id`                                     | `announcements.view` (pode ler; registra a leitura)                                                                       | RHC34               |
| `GET /comunicados/:id/edicao`                              | `announcements.view` + `announcements.edit`                                                                               | RHC28, XR210        |
| `PUT /comunicados/:id` (multipart)                         | `announcements.view` + `announcements.edit`                                                                               | RHC29–RHC31, XR213  |
| `POST /comunicados/:id/publicar`                           | `announcements.view` + `announcements.create`                                                                             | RHC33               |
| `DELETE /comunicados/:id`                                  | `announcements.view` + `announcements.delete`                                                                             | RHC36, XR215        |
| `GET /comunicados/:id/capa`                                | `announcements.view` (pode ler)                                                                                           | RHC34, XR230        |
| `GET /comunicados/:id/portal`                              | `my.view` + `announcements.view` (vínculo; no portal e visível; registra)                                                 | RHC35               |
| `GET /pesquisas`                                           | `surveys.view`                                                                                                            | RHC39, XR223        |
| `GET /pesquisas/opcoes?id=`                                | `surveys.create` ou `surveys.edit`                                                                                        | RHC40, XR211        |
| `POST /pesquisas`                                          | `surveys.view` + `surveys.create`                                                                                         | RHC40–RHC44         |
| `GET /pesquisas/:id/edicao`                                | `surveys.view` + `surveys.edit`                                                                                           | RHC40, XR211        |
| `PUT /pesquisas/:id`                                       | `surveys.view` + `surveys.edit`                                                                                           | RHC41–RHC44, DR206  |
| `POST /pesquisas/:id/encerrar`                             | `surveys.view` + `surveys.edit`                                                                                           | RHC45, XR215        |
| `DELETE /pesquisas/:id`                                    | `surveys.view` + `surveys.delete`                                                                                         | RHC46, XR215        |
| `GET /pesquisas/:id/resultados`                            | `surveys.view` + (`surveys.create` ou `surveys.edit`)                                                                     | RHC48, XR223        |
| `GET /pesquisas/:id/portal`                                | `my.view` + `surveys.view` (vínculo; no portal e no público)                                                              | RHC51               |
| `POST /pesquisas/:id/respostas`                            | `surveys.view` (aberta, público ou `surveys.create`, uma vez)                                                             | RHC49, RHC50, XR224 |
| `GET /recrutamento/vagas?situacao=`                        | `recruitment.view`                                                                                                        | RHC53               |
| `GET /recrutamento/vagas/opcoes?id=`                       | `recruitment.create` ou `recruitment.edit`                                                                                | RHC54, RHC56, XR212 |
| `POST /recrutamento/vagas`                                 | `recruitment.view` + `recruitment.create`                                                                                 | RHC54               |
| `GET /recrutamento/vagas/:id`                              | `recruitment.view`                                                                                                        | RHC55, XR223        |
| `PUT /recrutamento/vagas/:id`                              | `recruitment.view` + `recruitment.edit`                                                                                   | RHC56, XR212, XR215 |
| `DELETE /recrutamento/vagas/:id`                           | `recruitment.view` + `recruitment.delete`                                                                                 | RHC59, XR215        |
| `POST /recrutamento/vagas/:id/mover`                       | `recruitment.view` + `recruitment.edit`                                                                                   | RHC57               |
| `POST /recrutamento/vagas/:id/avaliar`                     | `recruitment.view` + `recruitment.edit`                                                                                   | RHC58, XR215        |
| `GET /banco-de-talentos?busca=&area=&pagina=`              | `talent_pool.view`                                                                                                        | RHC66, XR219        |
| `GET /banco-de-talentos/exportar.csv`                      | `talent_pool.view` + `talent_pool.export`                                                                                 | RHC69, XR218        |
| `GET /banco-de-talentos/:id`                               | `talent_pool.view`                                                                                                        | RHC67               |
| `DELETE /banco-de-talentos/:id`                            | `talent_pool.view` + `talent_pool.delete`                                                                                 | RHC68, XR215        |
| `GET /onboarding`                                          | `onboarding.view`                                                                                                         | RHC71               |
| `GET /onboarding/modelos/:id`                              | `onboarding.view`                                                                                                         | RHC72               |
| `GET /onboarding/opcoes`                                   | `onboarding.view` + `onboarding.manage_templates`                                                                         | RHC73, RHC74, XR221 |
| `POST /onboarding/modelos`                                 | `onboarding.view` + `onboarding.manage_templates`                                                                         | RHC73               |
| `DELETE /onboarding/modelos/:id`                           | `onboarding.view` + `onboarding.manage_templates`                                                                         | RHC77, XR215        |
| `POST /onboarding/atribuicoes`                             | `onboarding.view` + `onboarding.manage_templates`                                                                         | RHC74, XR221        |
| `GET /onboarding/funcionarios/:id`                         | `onboarding.view`                                                                                                         | RHC75               |
| `POST /onboarding/progresso/:id/alternar`                  | `onboarding.view` + `onboarding.edit`                                                                                     | RHC76               |
| `GET /aniversariantes?mes=&ano=&departamento=`             | `birthdays.view`                                                                                                          | RHC78               |
| `GET /aniversariantes/:id/foto`                            | `birthdays.view` (só de aniversariante ativo e não anonimizado)                                                           | RHC78, XR229        |
| `GET /aniversariantes/cartaz?mes=&ano=&departamento=&pdf=` | `birthdays.view` + `birthdays.export`                                                                                     | RHC79, XR229        |
| `GET /config/aniversariantes`                              | `birthdays.configure`                                                                                                     | RHC5, RHC80         |
| `PUT /config/aniversariantes`                              | `birthdays.configure`                                                                                                     | RHC80               |
| `POST /config/aniversariantes/previa`                      | `birthdays.configure`                                                                                                     | RHC80               |
| `GET /config/aniversariantes/previa/:codigo`               | `birthdays.configure` (só quem pediu a prévia; o código vale 10 min)                                                      | RHC80               |
| `POST /config/aniversariantes/avancado`                    | `birthdays.configure`                                                                                                     | RHC80               |
| `POST /config/aniversariantes/restaurar-visual`            | `birthdays.configure`                                                                                                     | RHC80               |
| `GET /arquivos/:tipo/:id` (tipos novos)                    | a da parte (a) mais `announcements.view`, `recruitment.view`, `talent_pool.view` e `complaints.view` (a do tipo, na ação) | RHC6                |

### 3.2 API pública — `{BASE_PATH}/api/publico/rh/...` (`rotasPublicas`)

| Método e caminho                 | Requisitos          |
| -------------------------------- | ------------------- |
| `GET /vagas`                     | RHC60               |
| `GET /vagas/:id`                 | RHC61               |
| `POST /candidaturas` (multipart) | RHC62, RHC63, XR216 |
| `POST /candidaturas/consulta`    | RHC64, XR216        |
| `POST /candidaturas/exclusao`    | RHC65, XR217        |
| `GET /privacidade`               | RHC70, DR215, XR226 |

Sem sessão; com o teto de pedidos por IP do contexto público (contadores no
Redis, como as outras rotas públicas), além do limite de envios da RHC62
(as linhas de `rh_public_submissions`). O token da candidatura vai sempre no
corpo, nunca na URL (XR216).

### 3.3 API sem rastro — `{BASE_PATH}/api/sem-rastro/rh/...` (`rotasSemRastro`)

| Método e caminho                             | Requisitos                              |
| -------------------------------------------- | --------------------------------------- |
| `POST /denuncias` (multipart, com o bilhete) | RHC11–RHC14, RHC16, DR201, XR201, XR207 |
| `POST /denuncias/consulta`                   | RHC21, RHC22, XR204, XR205              |
| `POST /denuncias/resposta`                   | RHC23, XR205                            |

O contexto já apaga cookie, IP, cadeia de proxies, user-agent e referer,
tira `Set-Cookie`, não loga e responde 404 próprio (`contextos/semRastro.ts`).
Respostas com `Cache-Control: no-store`. A consulta e a resposta levam
protocolo e chave no corpo. A consulta e a resposta recebem, do Nginx, um
cabeçalho com o endereço de origem para o contador de falhas (as duas
conferem protocolo e chave), que o Node transforma em HMAC na hora e
descarta (DR203; decidido na etapa API, §14).

### 3.4 Rotas da web — `{BASE_PATH}/...`

- Módulo: `/rh/aniversariantes`, `/rh/aniversariantes/cartaz` (página do
  papel, imprimível), `/rh/recrutamento`, `/rh/recrutamento/nova`,
  `/rh/recrutamento/:id` (kanban), `/rh/recrutamento/:id/editar`,
  `/rh/banco-de-talentos`, `/rh/banco-de-talentos/:id`, `/rh/comunicados`,
  `/rh/comunicados/novo`, `/rh/comunicados/:id`, `/rh/comunicados/:id/editar`,
  `/rh/pesquisas`, `/rh/pesquisas/nova`, `/rh/pesquisas/:id` (resultados),
  `/rh/pesquisas/:id/editar`, `/rh/onboarding`, `/rh/onboarding/modelos/novo`,
  `/rh/onboarding/modelos/:id`, `/rh/onboarding/atribuir`,
  `/rh/onboarding/funcionarios/:id`, `/rh/denuncias`, `/rh/denuncias/:id`.
- Páginas do funcionário (DR213): `/rh/comunicados/:id/ler` (leitura no
  portal) e `/rh/pesquisas/:id/responder`.
- Canal (XR208): `/canal/denuncia` (abrir; exige login, pede o bilhete) e
  `/canal/acompanhar` (sem login), servidas sem log, sem cookie e sem teto
  por IP.
- Públicas: `/publico/rh/vagas`, `/publico/rh/vagas/:id`,
  `/publico/rh/vagas/acompanhar`, `/publico/rh/privacidade`.
- Administração: `.../admin/rh/aniversariantes` (a aba, no padrão das abas
  de módulo da etapa 3).

### 3.5 Endereços antigos → destinos (tradutor)

| Endereço antigo (RHC8)                                                                                                  | Destino                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `page=birthdays[&month&year&department]`                                                                                | `/rh/aniversariantes?mes&ano&departamento`                                                                                                      |
| `page=birthdays&action=print[...]`                                                                                      | `/rh/aniversariantes/cartaz?mes&ano&departamento[&pdf]` (o `pdf` com o `naoVazioPhp`, revisão 2, fid2-06)                                       |
| `m=admin&a=module&slug=rh&tab=birthdays[&action=...]`                                                                   | `/admin/rh/aniversariantes`                                                                                                                     |
| `page=recruitment[&status]` / `&action=create`                                                                          | `/rh/recrutamento?situacao` / `/rh/recrutamento/nova`                                                                                           |
| `page=recruitment&action=show\|edit&id=`                                                                                | `/rh/recrutamento/:id` / `/rh/recrutamento/:id/editar`                                                                                          |
| `page=talent_pool[&search&area&p]` / `&action=show&id=`                                                                 | `/rh/banco-de-talentos?busca&area&pagina` / `/rh/banco-de-talentos/:id`                                                                         |
| `page=talent_pool&action=export`                                                                                        | `/rh/banco-de-talentos` (não exato: exportar é um gesto)                                                                                        |
| `page=public_recruitment` / `&action=apply&job_id=`                                                                     | `/publico/rh/vagas` / `/publico/rh/vagas/:id`                                                                                                   |
| `page=public_recruitment&action=track[&token=]`                                                                         | `/publico/rh/vagas/acompanhar` (o token é descartado)                                                                                           |
| `page=privacy`                                                                                                          | `/publico/rh/privacidade`                                                                                                                       |
| `page=onboarding` / `&action=show&id=` / `&action=create_template` / `&action=assign` / `&action=progress&employee_id=` | `/rh/onboarding` / `/rh/onboarding/modelos/:id` / `/rh/onboarding/modelos/novo` / `/rh/onboarding/atribuir` / `/rh/onboarding/funcionarios/:id` |
| `page=announcements` / `&action=create` / `&action=edit&id=` / `&action=read&id=`                                       | `/rh/comunicados` / `/rh/comunicados/novo` / `/rh/comunicados/:id/editar` / `/rh/comunicados/:id`                                               |
| `page=my&action=announcement&id=`                                                                                       | `/rh/comunicados/:id/ler`                                                                                                                       |
| `page=surveys` / `&action=create` / `&action=edit&id=` / `&action=show&id=`                                             | `/rh/pesquisas` / `/rh/pesquisas/nova` / `/rh/pesquisas/:id/editar` / `/rh/pesquisas/:id`                                                       |
| `page=my&action=survey&id=`                                                                                             | `/rh/pesquisas/:id/responder`                                                                                                                   |
| `page=complaints` / `&action=show&id=`                                                                                  | `/rh/denuncias` / `/rh/denuncias/:id`                                                                                                           |
| `page=complaint_track[&protocol&key]`                                                                                   | `/canal/acompanhar` (protocolo e chave descartados)                                                                                             |
| `page=my&tab=denuncias`                                                                                                 | `/rh/minha-area#denuncias` (exato; a aba da parte d, desde a junção da etapa 6d)                                                                |
| `page=files&action=get&type=announcement\|resume\|complaint&id=`                                                        | a rota de download do app                                                                                                                       |

A `XR22` da parte (a) (o canal sem destino até a parte c) é substituída
pela XR225 desta parte. As páginas da (b) e da (d) continuam caindo na
entrada do módulo com `exato: false`.

### 3.6 Comandos da tarefa

`node dist/tarefas.js rh-rotina` (a mesma da parte a; trava, executor e
cadência de hora em hora aos :05 sem mudança, DR11). Esta parte acrescenta
**dois passos no começo**, num bloco próprio, antes dos da (b) e da
limpeza: `canal` (DR219: as notificações da comissão da hora encerrada,
por `notificarCanalDaHora`) e `aniversarios` (RHC82, DR212). A ordem final,
com a (b): `canal` → `aniversarios` → `vencimentos` (b) → `vacinas` (b) →
`limpeza` (a). O registro e a saída levam só contagens
(`canalDenuncias`, `canalRespostas`, `canalNotificacoes`,
`aniversariantes`, `avisosAniversario`) e o motivo de falha em `comErro`
com nomes fixos (`canal`, `aniversarios`).

### 3.7 Configuração nova (sem segredo)

`RH_CANAL_ADMIN_GLOBAL` (`le`, padrão = paridade; `nao` = o administrador
global só lê denúncias com a chave dada: DR204), `RH_CANAL_BILHETE_MINUTOS`
(15, DR201), `RH_CANAL_BILHETES_POR_HORA` (500, teto global de bilhetes vivos,
DR201), `RH_CANAL_FALHAS_LIMITE` (30, DR203) e `RH_POLITICA_ATUALIZADA_EM`
(a data da versão do texto da política, `AAAA-MM-DD`, DR215). Valores padrão
no `config.ts`; o `.env.example` e o `webapp.env.modelo` trazem os mesmos
valores, não vazios.

### 3.8 Publicação (o que a etapa Deploy muda)

- Nginx: `location = /app/api/rh/denuncias/bilhete` sem `access_log` e com
  `error_log /dev/null`; o `location ^~ /app/api/sem-rastro` ganha, só para
  `POST /app/api/sem-rastro/rh/denuncias`, `client_max_body_size 6m`
  (o resto do canal continua em 1m) e o 413 continua fora do error log
  (XR207); só para `.../rh/denuncias/consulta`, um cabeçalho próprio com
  `$remote_addr` (DR203); um `location ^~ /app/canal/` sem `access_log`, com
  `error_log /dev/null`, sem `Cookie`, `Referer` e `User-Agent` repassados,
  servido pelo Node sem log (XR208).
- Node: o shell das telas do canal (`/canal/*`) servido por uma rota sem
  log, sem o teto por IP do contexto estático e sem cookie; as telas do canal
  no pacote principal (sem `import()` próprio); o service worker com a API
  em `NetworkOnly` (já é) e o recibo só no estado da tela (XR201, XR208).
- Privilégios por coluna das tabelas desta parte (§8) e a revisão de
  segurança própria do canal (§7.7).

### 3.9 Onde mora o código

`apps/api/src/modulos/rh/` em arquivos próprios desta parte: `canal.ts`,
`rotasCanal.ts`, `rotasCanalSemRastro.ts`, `comunicados.ts`,
`rotasComunicados.ts`, `pesquisas.ts`, `rotasPesquisas.ts`,
`recrutamento.ts`, `rotasRecrutamento.ts`, `rotasPublicasRh.ts`,
`onboarding.ts`, `rotasOnboarding.ts`, `aniversariantes.ts`,
`rotasAniversariantes.ts`, `tarefasParteC.ts` (os passos `canal` e
`aniversarios`), `anonimizacaoParteC.ts` (os limpadores) e
`enderecosAntigosParteC.ts`; `apps/web/src/paginas/rh/` em pastas próprias
(`canal/`, `comunicados/`, `pesquisas/`, `recrutamento/`, `onboarding/`,
`aniversariantes/`), `apps/web/src/paginas/publico/rh/`,
`apps/web/src/paginas/admin/rh/Aniversariantes.tsx` e
`apps/web/src/componentes/perguntas/` (RHC52); contratos em
`packages/shared/src/rh/` (§9) e o schema em
`packages/db/src/schema/rh-parte-c.ts` (§10). Os arquivos comuns do RH
(registro das rotas, menu, `tarefas.ts`, `LIMPADORES`, `TIPOS_DOWNLOAD_RH`,
`enderecosAntigos.ts`) só ganham uma linha ou um bloco delimitado que chama
o arquivo desta parte (§12).

---

## 4. Decisões tomadas por padrão (a confirmar pelo dono)

Todas escritas para serem trocadas sem refazer o resto; cada uma diz onde
trocar.

- **DR201 — Abrir denúncia sem gravar quem abriu: bilhete de uso único.**
  Padrão a confirmar pelo dono. Desenho:
  1. A tela `/canal/denuncia` (servida sem log, XR208) pede
     `POST /api/rh/denuncias/bilhete` no **contexto autenticado** (portas
     `my.view` + `complaints.create`, CSRF). A rota é declarada com
     `logLevel: 'silent'`, não audita, não tem teto por pessoa (um contador
     por conta seria um registro "esta pessoa pediu bilhete às 14:23") e o
     Nginx a atende num `location =` sem `access_log` e com `error_log
/dev/null`.
  2. O bilhete são 32 bytes aleatórios (base64url). O Redis guarda
     **`rh:canal:bilhete:<sha256 do bilhete>` = `1`**, com prazo de
     `RH_CANAL_BILHETE_MINUTOS` (15): nada da pessoa, da sessão ou do
     pedido. Um teto **global** (`rh:canal:bilhetes:<hora cheia>`,
     `INCR` com prazo de 2 h, até `RH_CANAL_BILHETES_POR_HORA`) contém a
     inundação sem ligar ninguém; acima dele, 429 "O canal está recebendo muitos envios
     agora. Tente de novo em alguns minutos." (o texto do contrato, `canalOcupado`).
  3. O bilhete vai só no corpo da resposta (`no-store`) e no estado da tela
     (nunca em URL, `localStorage`, `sessionStorage` ou cache).
  4. O envio da denúncia vai ao **contexto sem rastro**
     (`POST /api/sem-rastro/rh/denuncias`, multipart com o bilhete): o
     `GETDEL` da chave gasta o bilhete numa operação só; ausente ou vencido
     → 403 "Não foi possível confirmar o envio. Volte à página do canal e tente de novo." (o texto do contrato, `bilheteInvalido`) (nada
     gravado); presente → as validações da RHC11 e a gravação. O bilhete
     não é devolvido em caso de erro de validação: a tela pede outro (a
     validação da tela evita o caso comum).
     Ataques testados (§7.4 e §7.7): **reuso** (o segundo envio com o mesmo
     bilhete dá 403 e não grava); **ligação por horário** (a denúncia guarda a
     hora cheia; o bilhete não tem hora gravada além do prazo da chave, que
     some no gasto; o teto global conta por hora, sem ids); **ligação pela
     chave do Redis** (a chave é o sha256 do bilhete; a sessão da pessoa não
     muda por causa do bilhete além do que muda em qualquer pedido; a varredura
     `SCAN rh:*` durante e depois do fluxo não acha o id, o login, o IP nem o
     token de sessão); **ligação por log** (log do Node com nível de depuração
     ligado no teste e o access log e o error log do Nginx no ensaio: nenhum
     pedido do bilhete, da tela nem do envio aparece). Alternativas
     registradas: bilhete assinado sem estado (HMAC com prazo, com o Redis só
     para marcar o gasto) ou embutido na resposta de uma leitura que todo
     funcionário faz (indistinguível no tráfego, mas acopla a parte d). Trocar
     é mexer em `canal.ts` (`emitirBilhete`, `gastarBilhete`).
     _Revisão, rodada 1 (seg1-01, seg1-02):_ o bilhete deixou de ficar no Redis: é assinado (HMAC com chave em memória) e traz o balde de 15 min; o gasto vai para `rh:canal:gastos:<balde>` com vencimento absoluto; a rota não renova a sessão; há cota por conta e hora em memória e reserva no teto global; a tela pede o bilhete ao abrir o formulário (§18.1).
     _Revisão, rodada 2 (seg2-01):_ o gasto do bilhete saiu do Redis e fica na memória do processo (o `SADD` zerava o `OBJECT IDLETIME` da chave no segundo do envio); o Redis do deploy desliga `OBJECT` e `MONITOR`; com o bilhete pedido na hora, a tela espera de 15 a 45 s sorteados antes de enviar (§19.1).
- **DR202 — Recibo só na resposta do POST.** Padrão a confirmar pelo dono.
  Protocolo e chave saem uma vez, no corpo da resposta 201 do envio
  (`no-store`), e a tela os mostra com o aviso para anotar (os textos da
  RHC16); nunca na sessão, na URL, no `localStorage`/`sessionStorage`, no
  histórico ou no cache do service worker; ao sair da tela (`pagehide`), o
  estado é apagado. Se a resposta se perder (rede), a denúncia existe sem
  recibo: a tela diz "Não foi possível confirmar o envio. Se a denúncia foi
  registrada, ela será apurada; sem o recibo, você não poderá acompanhá-la."
  (o PHP perde o recibo do mesmo jeito se o redirecionamento falhar).
- **DR203 — Falhas do acompanhamento contadas por uma chave derivada do
  IP.** Padrão a confirmar pelo dono (plano §10, item 22). O Nginx entrega o
  `$remote_addr` só à rota de consulta, num cabeçalho próprio; o Node calcula
  `HMAC-SHA256(sal, endereço)` (16 bytes em hexadecimal) e descarta o
  endereço; o **sal é aleatório e gira** a cada 15 minutos (gerado no
  primeiro uso do período e guardado **só na memória do processo**, desde a
  revisão 2, seg2-03 — antes ficava no Redis ao lado do contador, e quem
  lesse os dois na janela refazia o HMAC por força bruta; quando ele some,
  ninguém refaz o HMAC de um endereço suspeito); o contador `rh:canal:falhas:<hmac>` tem prazo de 15 min; nada no
  banco, nada no log, nenhum cookie. Regras da RHC22 com o contador do
  endereço no lugar dos dois do PHP: espera de `min(3 s, 0,4 s × (1 +
min(falhas, 6)))` só na falha; acima de `RH_CANAL_FALHAS_LIMITE` (30) a
  mensagem vira "Muitas tentativas. Aguarde alguns minutos e tente de novo.";
  o acerto nunca é negado e não grava nada. Alternativa registrada: não
  contar (só a espera fixa de 0,4 s na falha). Trocar é mexer em `canal.ts`
  (`contarFalha`) e no `location` da consulta.
- **DR204 — Administrador global e as denúncias.** Padrão a confirmar pelo
  dono (plano §10, item 22): **paridade** — o administrador global tem todas
  as chaves e lê as denúncias, como no PHP. A exceção já fica desenhada:
  `RH_CANAL_ADMIN_GLOBAL=nao` faz as rotas do canal da comissão, o
  download do anexo, o item do menu e o aviso da hora cheia exigirem a
  chave `complaints.*` **dada** (preset `comissao` ou ficha), sem o curinga
  do administrador. Nenhum outro perfil ganha leitura. Trocar é a
  configuração; o código fica em `canal.ts` (`podeVerCanal`).
- **DR205 — O que a anonimização limpa nesta parte.** Padrão a confirmar
  pelo dono. Na mesma transação da anonimização da parte (a): (1)
  respostas **identificadas** de pesquisa da conta vinculada:
  `user_id` → `NULL` e o texto das respostas de pergunta `text` →
  `[anonimizado]` (números, escolhas e datas ficam: são a estatística); as
  participações ficam (dizem só que a conta, já anonimizada, participou);
  (2) progresso de onboarding do funcionário: `notes` → `NULL` (as linhas
  ficam: são o registro do desligamento); (3) candidaturas ligadas ao
  funcionário — mesmo CPF (só dígitos) ou mesmo e-mail (sem caixa) —
  apagadas como a exclusão pelo token (currículo apagado depois do `COMMIT`,
  progresso em cascata) com as linhas de controle de envio daquele e-mail
  (XR217); (4) leituras de comunicado da conta: apagadas; (5) desde a
  revisão 2 (seg2-04, §19.2), os avisos de aniversário com o nome da pessoa
  em `notifications` (apagados) e as mensagens da fila de e-mail endereçadas
  a ela (marcadas `failed`/`ANONIMIZADO` e apagadas pela visão
  `unificar_webapp_fila_anonimizada`). As denúncias não entram (RHC84).
  Trocar é a lista em `anonimizacaoParteC.ts`.
- **DR206 — Trocar "anônima" ↔ "identificada" com respostas: paridade.**
  Fica para o dono (plano §10, U4: "decidir se trava a troca"). O app
  aceita a troca como o PHP e grava cada resposta pelo que a pesquisa é na
  hora da resposta (anônima pelo desenho da U4). **Oferecido:** travar o
  campo quando houver participação (422 "A pesquisa já tem respostas: não
  dá para trocar entre anônima e identificada."); é um `if` em
  `pesquisas.ts` (`conferirTrocaDeAnonimato`) e um `disabled` na tela.
- **DR207 — Pesquisa anônima: o desenho da U4, na mesma tabela.** Padrão a
  confirmar pelo dono. O app mantém o número aleatório até 2^40 abaixo do
  contador de 2^41 (não cria tabela separada): é o formato que o PHP já
  gravou desde a U4, os resultados e o limpador leem uma tabela só, e a
  tabela separada exigiria migrar as respostas anônimas existentes sem como
  separar as que foram dadas identificadas e marcadas anônimas depois
  (bloco 3 da consulta da U4). Efeito nos dados já gravados pelo PHP:
  nenhum. O usuário do banco do Node **não tem `ALTER`** (por isso o
  `garantirContador` do PHP não é portado): antes de gravar qualquer
  resposta, o app lê o `AUTO_INCREMENT` de `rh_survey_responses`; abaixo de
  2^40 + 1, recusa com 503 "As respostas desta pesquisa estão
  temporariamente indisponíveis." e registra o código `CONTADOR_PESQUISAS`
  (só o código) — a migração 023, que o `migracoes.js` aplica, sobe o
  contador. Trocar é `pesquisas.ts` (`gravarResposta`).
- **DR208 — Comunicado para o hospital inteiro: no pedido, em lote.**
  Padrão a confirmar pelo dono. O despacho roda no próprio pedido: as
  notificações num `notificar` só (o `INSERT` de várias linhas em lotes,
  numa transação) e os e-mails pela fila (`enfileirarVarios`, que a entrega
  segura quando `mail.enabled` está desligado). A etapa API mede com 5 000
  funcionários (o tempo do pedido, as linhas, a memória) e registra; se
  passar de 10 s, o despacho vira uma tarefa (a marca `notified_at`/
  `emailed_at` gravada antes e o envio pela fila, como hoje) sem mudar a
  tela. Trocar é `comunicados.ts` (`despachar`).
  _Revisão, rodada 1 (carga1-02):_ a marca vai na mesma transação das notificações e da fila; uma falha não derruba o salvamento e vira aviso (§18.2, XR238).
  _Revisão, rodada 2 (carga2-01, carga2-02):_ a marca do e-mail é tomada sozinha e a fila entra depois, em lotes de 200 fora de transação (a linha do comunicado não fica presa); uma falha devolve a marca e o próximo salvamento manda só a quem faltou; o corpo vai sem imagens embutidas e com teto de 24 KiB (§19.4, XR243, XR244).
- **DR209 — Mensagens da comissão também com a hora cheia.** Padrão a
  confirmar pelo dono (XR206). A conversa precisa da ordem (o id), e a
  mensagem do denunciante entre duas da comissão com hora exata ficava
  situada nesse intervalo (PDR204). No app, toda mensagem do canal é gravada
  com a hora cheia, e a da comissão aparece com a data e "por volta das
  <HH> h". Trocar é `canal.ts` (`gravarMensagem`). _Revisão, rodada 2
  (seg2-02):_ o id da mensagem também deixou de ser relógio (sorteado por
  denúncia, XR240) e as rotas da comissão saíram do log do Node e do Nginx
  (§19.1).
- **DR210 — Código de acompanhamento da candidatura: o token inteiro,
  mostrado uma vez.** Padrão a confirmar pelo dono (XR216).
- **DR211 — Onboarding sem edição de modelo** (paridade com a decisão de
  produto do PHP). Oferecido: uma tela de edição (nome, tipo, departamento,
  itens), com o cuidado de não apagar itens que já têm progresso.
- **DR212 — Rotina de aniversários.** Padrão a confirmar pelo dono. Passo
  `aniversarios` da `rh-rotina`, de hora em hora como o cron do PHP; um
  aviso por conta por dia (conferido pelo título e pelo dia, como o PHP);
  29/02 em ano não bissexto sem aviso, como o PHP (regra de negócio:
  oferecido avisar em 28/02); saída e registro só com ids e contagens
  (decisão do dono de 23/12/2026, item 2); a mensagem da notificação
  continua com os nomes (é o conteúdo do aviso, visto só por quem tem
  `birthdays.view`).
- **DR213 — Páginas próprias do funcionário.** Padrão a confirmar pelo
  dono. Ler comunicado, responder pesquisa, abrir e acompanhar denúncia são
  páginas próprias (§3.4); a (d) liga as abas a elas. Até a (d), quem não
  gerencia comunicados ou pesquisas e tem `my.view` vê, em `/rh/comunicados`
  e `/rh/pesquisas`, a lista do portal (as mesmas consultas `forPortal`),
  em vez de ser levado à Minha Área (`C/AnnouncementController.php:24-26`,
  `C/SurveyController.php:23-25`).
- **DR214 — E-mail do comunicado sem a capa** (XR230). Depois da virada,
  `uploads/rh/` não é servido pelo Nginx (§13 de `porte-rh.md`): o endereço
  público da capa no e-mail quebraria. Oferecido: a capa como imagem
  embutida no e-mail (exige anexo `cid:` na fila do núcleo).
- **DR215 — Política de privacidade.** Padrão a confirmar pelo dono. Data
  de "Última atualização" fixa (`RH_POLITICA_ATUALIZADA_EM`, a data da
  versão do texto) em vez de hoje (XR226); o contato é o `mail.from`; sem
  ele, "o setor de Recursos Humanos" (sem o endereço fixo de exemplo do PHP).
  O texto promete guardar currículos por até 12 meses, o que nenhuma rotina
  aplica (PDR219): o padrão mantém o texto do PHP; a troca (uma rotina de
  retenção ou outro texto) é decisão do dono.
- **DR216 — CSV do banco de talentos audita a exportação.** Padrão a
  confirmar pelo dono: auditoria `export` em `candidates`, sem id (como o
  CSV de funcionários, RHA28) — o arquivo leva nome, e-mail e telefone de
  todo o banco (XR218).
- **DR217 — Departamento inativo em vaga, comunicado e pesquisa** — não é
  padrão: é a decisão do dono de 23/12/2026 (item 1 de
  `decisoes-etapa6.md`; §12 de `porte-rh.md`, "Valor inativo"): XR210,
  XR211 e XR212.
- **DR218 — Backup com as denúncias.** O backup do banco leva as denúncias
  em claro (relato, contato voluntário, notas internas, mensagens). Padrão
  a confirmar pelo dono, a registrar no `deploy/vps/README.md` na etapa
  Deploy: arquivo do backup com permissão `0600` do dono do backup; cópia
  fora do VPS sempre cifrada (com chave guardada fora do VPS); retenção
  curta das cópias; a restauração de ensaio usada por testadores passa pelo
  `scripts/anonimizar-copia.php`, que já trata as denúncias (lgpd-06); quem
  restaura um backup de produção fora do servidor assume a guarda das
  denúncias. Nada disso muda o esquema.
  _Revisão, rodada 1 (seg1-04):_ a área de espera dos anexos (`complaints/.espera/`) fica fora do `restic` (`backup.sh`, `--exclude`).
- **DR219 — Tarefa da hora cheia do canal.** Padrão a confirmar pelo dono.
  Passo `canal` da `rh-rotina` (aos :05): lê as denúncias e as mensagens do
  denunciante com `created_at` igual a cada hora cheia já encerrada desde a
  última tratada (o marcador `rh:canal:ultima-hora` no Redis, só uma hora,
  sem nada da denúncia; ausente, só a última hora encerrada) e grava, por
  `notificarCanalDaHora` com `hora` = aquela hora cheia, as notificações
  das RHC15 e RHC23 para as contas com `complaints.view` (DR204); antes de
  gravar, confere se já há notificação do canal com o mesmo título e a mesma
  hora (repetir o passo não duplica); o marcador avança depois de gravar.
  Nada no worker, no Redis ou no log liga a denúncia ao minuto. Trocar é
  `tarefasParteC.ts`.
  _Revisão, rodada 1 (carga1-03, carga1-07, fid1-05):_ o marcador é `tarefas.rh-rotina.canal_ate_hora` em `settings` e o passo trata todas as horas encerradas desde ele (sem janela de 72 h); um aviso por denúncia por hora (§18.1).
- **DR220 — Recrutamento público fora do contexto sem rastro.** A
  candidatura não é anônima (o candidato se identifica e aceita a política
  com IP gravado): fica no contexto público, com o teto por IP e o log
  comum (sem o corpo e sem o token: `nucleo/logSeguro.ts`).
- **DR221 — Os arquivos do app abertos pelas telas do canal ficam no log**
  (etapa Deploy, 25/12/2026). Padrão a confirmar pelo dono, com prazo: a
  etapa 11 (virada do canal para o app). As duas telas de quem denuncia
  (`/app/canal/denuncia` e `/app/canal/acompanhar`) e o pedido do bilhete
  saem do access log e do error log do Nginx (blocos próprios no
  `unificar-app.conf`) e do log do Node (`logLevel: 'silent'`). Os arquivos
  que a tela carrega não saem: `/app/assets/...`, as folhas da marca
  (`marca.css`, `marca-sessao.css`, `tema-inicial.js`), o manifesto e o
  `sw.js` seguem pelo bloco comum do Nginx (access log com IP e hora, sem
  Referer: o formato `unificar_sem_args` não o grava) e pelas rotas comuns
  do contexto estático do Node (o "incoming request" com IP e caminho). Os
  nomes não dizem qual tela foi aberta: as duas telas estão no pacote
  principal (`rotasParteC.tsx` as importa sem `lazy`, XR208), então não há
  pedaço do build que só o canal pede. O que fica é a **lacuna**: numa
  abertura completa da tela (aba nova, recarregar), aparecem as linhas dos
  arquivos e nenhuma linha de página nem de API depois — as outras telas
  deixam a página e as chamadas à API. Cruzada com a hora cheia da
  denúncia, essa lacuna estreita a lista de quem pode ter denunciado. Com o
  service worker instalado, só as folhas da marca (que revalidam) e o
  `sw.js` aparecem; navegando dentro do app (sem recarregar), nada. É o
  mesmo risco que o `unificar.conf` do PHP já fechou ("ESTÁTICOS": CSS, JS
  e imagem sem access log, porque a lacuna ao lado dos estáticos aponta
  para o canal). Proposta para a etapa 11, antes de o canal ir para o app:
  servir os arquivos do app sem log nos dois lados — um bloco de estáticos
  sem `access_log` (e com `error_log /dev/null`, porque a linha de um 502
  traz o Referer) dentro do `^~ /app/`, e as rotas de arquivo do
  `contextos/estatico.ts` em `logLevel: 'silent'`. Não entrou nesta etapa
  porque muda o log de todo o app (não só do canal), o canal do app ainda
  não está no ar (o PHP atende o canal até a virada) e a parte do Node é
  código do núcleo; fica nas pendências (§16).

---

## 5. Divergências deliberadas

| XR        | O que muda                                                                                                                                                                                                                                                                                                         | Por quê                                                                                                   | Teste que prova                                                                                                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **XR201** | O recibo (protocolo e chave) sai uma vez na resposta do POST de abertura; nunca na sessão, na URL, no armazenamento do navegador ou no cache do service worker                                                                                                                                                     | **PDR201** (o recibo na sessão ao lado do `user_id`); DR202                                               | integração `rh-canal`: a resposta traz os dois, nenhuma chave de sessão nem do Redis os contém; e2e `rh-canal`: depois de sair da tela, voltar não mostra o recibo, e o `localStorage`/`sessionStorage`/caches não têm o protocolo |
| **XR202** | A abertura vai ao contexto sem rastro com um bilhete de uso único emitido no contexto autenticado, sem vínculo gravado                                                                                                                                                                                             | anonimato estrutural; DR201                                                                               | integração `rh-canal` (reuso dá 403; varredura do Redis e do log); §7.7                                                                                                                                                            |
| **XR203** | As notificações da comissão (abertura e resposta) são gravadas só pela tarefa da hora cheia, por `notificarCanalDaHora`                                                                                                                                                                                            | núcleo XN29 (o buraco no `AUTO_INCREMENT` situava a denúncia em segundos); DR219                          | integração `rh-canal-rotina`: nada é gravado no pedido; a tarefa grava com `created_at` = a hora cheia; repetir não duplica                                                                                                        |
| **XR204** | Falhas do acompanhamento contadas no Redis por HMAC do endereço com sal que gira; sem cookie, sem IP em claro, nada em `login_attempts`                                                                                                                                                                            | **PDR202** (IP em claro por até 2 dias); DR203                                                            | integração `rh-canal`: depois de falhas, `login_attempts` sem linha nova, nenhuma chave do Redis com o endereço, a mensagem muda acima do limite e o acerto passa                                                                  |
| **XR205** | Acompanhamento e resposta só por POST, com protocolo e chave no corpo; o tradutor descarta `protocol` e `key` da URL antiga                                                                                                                                                                                        | **PDR203** (o PHP aceita os dois na URL)                                                                  | integração (GET com a consulta → 404 do contexto); tradutor `rh-tradutor-parte-c.test.ts`                                                                                                                                          |
| **XR206** | Toda mensagem do canal é gravada com a hora cheia (também a da comissão), mostrada com a data e "por volta das HH h"                                                                                                                                                                                               | **PDR204**; DR209                                                                                         | integração `rh-canal`: `created_at` das mensagens da comissão em `HH:00:00`; ordem pelo id                                                                                                                                         |
| **XR207** | O corpo da abertura aceita até 6 MB (anexo de 5 MB + campos) só nessa rota; o resto do canal fica em 1 MB; o 413 continua fora do error log                                                                                                                                                                        | o limite de 1 MB do `location` sem rastro barrava o anexo (plano RH8)                                     | ensaio: anexo de 5 MB aceito; 7 MB → 413 sem linha no error log; corpo de 2 MB na consulta → 413                                                                                                                                   |
| **XR208** | As telas do canal (`/app/canal/...`) ficam num `location` próprio sem `access_log` e com `error_log /dev/null`, servidas pelo Node sem log, sem o teto por IP do contexto estático (que guarda o IP no Redis) e sem cookie; o código delas vai no pacote principal; o service worker não guarda respostas do canal | o `/app/` comum grava IP, caminho e hora, e o contexto estático loga o caminho e conta por IP (plano RH8) | ensaio: abrir as telas e enviar não deixa linha nos logs do Nginx e do Node nem chave do Redis com o IP; build: nenhum pedaço de código só do canal                                                                                |
| **XR209** | Paridade com o PHP (o administrador global lê as denúncias) com a exceção configurável `RH_CANAL_ADMIN_GLOBAL=nao`                                                                                                                                                                                                 | plano §10, item 22; DR204                                                                                 | integração `rh-canal`: com `nao`, o administrador sem a chave dada recebe 403 nas rotas da comissão e não entra no aviso                                                                                                           |
| **XR210** | Comunicado: o departamento inativo já gravado continua aceito na edição e aparece "(inativo)"; escolher um inativo novo é recusado ("Departamento inativo: escolha outro."); o público continua restrito                                                                                                           | **decisão do dono de 23/12/2026** (item 1; §12 de `porte-rh.md`); **PDR208**                              | integração `rh-inativos-parte-c`: editar o comunicado com o departamento desativado mantém o `department_id` e a lista de quem não é do departamento não o mostra; trocar por outro inativo → 422                                  |
| **XR211** | Pesquisa: a mesma regra (o inativo gravado fica, o público continua restrito, um inativo novo é recusado)                                                                                                                                                                                                          | **decisão do dono de 23/12/2026** (item 1); **PDR208**                                                    | integração `rh-inativos-parte-c`: editar a pesquisa com o departamento desativado mantém o `department_id` e o portal de quem não é do departamento não a mostra                                                                   |
| **XR212** | Vaga: o departamento inativo gravado continua aceito na edição e aparece "(inativo)"; um inativo novo é recusado                                                                                                                                                                                                   | **decisão do dono de 23/12/2026** (item 1); **PDR209**                                                    | integração `rh-inativos-parte-c`: editar a vaga com o departamento desativado mantém o `department_id`                                                                                                                             |
| **XR213** | Capa e anexo do comunicado antigos só são apagados depois do `COMMIT`; falha no envio de um deles não apaga nem grava nada                                                                                                                                                                                         | **PDR207** (capa perdida)                                                                                 | integração `rh-comunicados`: nova capa válida + anexo inválido → 422, a capa antiga existe e o banco não mudou                                                                                                                     |
| **XR214** | A notificação do comunicado e da pesquisa vai só a conta ativa                                                                                                                                                                                                                                                     | **PDR210**                                                                                                | integração `rh-comunicados`: funcionário com conta inativa não recebe; a contagem do aviso não o conta                                                                                                                             |
| **XR215** | Id inexistente → 404 (editar, excluir, encerrar, publicar, mover, avaliar); ENUM fora da lista → 422; título da vaga obrigatório também na edição; o candidato tem de ser da vaga para ser avaliado                                                                                                                | **PDR211**, **PDR212**, **PDR213**                                                                        | integração `rh-rotas-parte-c`                                                                                                                                                                                                      |
| **XR216** | Candidatura: o token inteiro (64 hexadecimais) é mostrado uma vez na resposta do envio, com o aviso para guardar; acompanhamento e exclusão por POST, com o token no corpo; endereço antigo com `token` traduzido sem ele                                                                                          | **PDR214** (o código mostrado não servia), **PDR215** (token na URL); DR210                               | integração `rh-recrutamento-publico`; e2e `rh-recrutamento` (candidatar, acompanhar com o código mostrado, excluir)                                                                                                                |
| **XR217** | Excluir pelo token apaga também as linhas de controle de envio do mesmo e-mail (e da mesma vaga) em `rh_public_submissions`                                                                                                                                                                                        | **PDR216** (LGPD: IP e e-mail ficavam até 30 dias)                                                        | integração `rh-recrutamento-publico`: depois da exclusão, nenhuma linha com o e-mail                                                                                                                                               |
| **XR218** | CSV do banco de talentos neutraliza fórmulas (`=`, `+`, `-`, `@`, tab, CR) nos valores do banco, sai em fluxo com teto e audita a exportação (DR216)                                                                                                                                                               | **PDR217** (campos de formulário público)                                                                 | integração `rh-banco-de-talentos`: nome `=1+1` sai neutro; auditoria `export`                                                                                                                                                      |
| **XR219** | Busca do banco de talentos literal (`%`, `_` e `\` escapados)                                                                                                                                                                                                                                                      | **PDR218**                                                                                                | integração `rh-banco-de-talentos`                                                                                                                                                                                                  |
| **XR220** | Páginas públicas, kanban e telas sem CDN (Bootstrap, ícones e o arrastar do pacote do app); o kanban também move pelo teclado                                                                                                                                                                                      | **PDR220** (o IP do candidato ia para terceiros); plano RH11                                              | e2e `rh-recrutamento`: nenhum pedido fora do domínio; mover com o teclado                                                                                                                                                          |
| **XR221** | A atribuição de checklist lista só funcionários não desligados e não anonimizados e recusa os outros (422)                                                                                                                                                                                                         | **PDR221**                                                                                                | integração `rh-onboarding`                                                                                                                                                                                                         |
| **XR222** | A rotina de aniversários escreve só ids e contagens (nenhum nome, departamento ou mensagem de erro do banco)                                                                                                                                                                                                       | **PDR224**; decisão do dono de 23/12/2026 (item 2)                                                        | unidade `rh-rotina-aniversarios.test.ts` (confere a saída e o registro)                                                                                                                                                            |
| **XR223** | Tetos: lista de comunicados para quem gerencia (500 mais novos), de pesquisas (500), kanban (500 candidatos por coluna), resultados agregados no SQL e textos livres até 2 000 por pergunta com "Mostrar mais", textos pelas colunas                                                                               | **PDR226**; regra do porte (porte-documentos §20)                                                         | integração `rh-tetos-parte-c`                                                                                                                                                                                                      |
| **XR224** | Resposta de número fora do inteiro da coluna entra em "Responda corretamente: ..." (422), sem erro genérico                                                                                                                                                                                                        | **PDR227**                                                                                                | integração `rh-pesquisas`                                                                                                                                                                                                          |
| **XR225** | Tradutor: as páginas desta parte ganham destino; `complaints` e `complaint_track` deixam de cair na entrada (substitui a XR22 da parte a)                                                                                                                                                                          | encaixe                                                                                                   | `rh-tradutor-parte-c.test.ts`                                                                                                                                                                                                      |
| **XR226** | Política: "Última atualização" é a data fixa da versão do texto; sem o endereço fixo de exemplo                                                                                                                                                                                                                    | **PDR219**; DR215                                                                                         | e2e `rh-recrutamento` (página da política)                                                                                                                                                                                         |
| **XR227** | Anonimização estendida às tabelas desta parte (DR205)                                                                                                                                                                                                                                                              | LGPD                                                                                                      | integração `rh-anonimizacao-parte-c` (o atacante não acha o nome, o CPF nem o e-mail fictícios)                                                                                                                                    |
| **XR228** | O acompanhamento da candidatura e a exclusão aceitam só o token inteiro, sem a busca por prefixo (o PHP já trocou o `LIKE` por igualdade)                                                                                                                                                                          | segurança (o prefixo de 12 caracteres seria adivinhável com o teto por IP)                                | integração `rh-recrutamento-publico`                                                                                                                                                                                               |
| **XR229** | Foto do aniversariante pela rota autenticada; no cartaz, embutida como `data:`                                                                                                                                                                                                                                     | DR5 e PDR17 da parte (a) (foto pública)                                                                   | integração `rh-aniversariantes`; e2e (cartaz com foto sob a CSP)                                                                                                                                                                   |
| **XR230** | E-mail do comunicado sem a capa                                                                                                                                                                                                                                                                                    | DR214                                                                                                     | integração `rh-comunicados` (corpo do e-mail sem `<img>` da capa)                                                                                                                                                                  |
| **XR246** | O rascunho na lista de comunicados fica com a cor de sempre, uma faixa cinza à esquerda (a do não lido é azul) e o selo "Rascunho", sem a opacidade do PHP (junção da etapa 6d)                                                                                                                                    | PDR234 (`opacity-75` deixa o selo e o texto abaixo de 4,5:1)                                              | e2e `aparencia-juncao` (RH parte c, com um rascunho na lista, nos três temas)                                                                                                                                                      |

---

## 6. Defeitos do PHP achados

Pela decisão do dono de 24/12/2026, **o PHP não é corrigido**: cada defeito
abaixo fica no PHP até a virada (sem data de retorno ao PHP, decisão de
23/12/2026, [`migracao-total.md`](migracao-total.md) §2.1) e o app já o
corrige, com a divergência deliberada (XR) e o teste de regressão da §5;
"Corrigido só no app (XRnnn)" quer dizer isso. Os que mudam regra de negócio
ficam como estão nos dois lados e vão para o dono (§4), e o app mantém de
propósito o comportamento do PDR206 (RHC22). Cada item traz a descrição e as
linhas do PHP, que valem para o PHP em produção até a virada. A receita de
reprodução está escrita em PDR201 a PDR205, PDR207, PDR208, PDR214 e PDR228 a
PDR234, e a gravidade em PDR201 a PDR207, PDR214, PDR228 e PDR230 a PDR234.
Nenhum dos achados é urgente de segurança no sentido do PDR1 da parte (a).
Os de **gravidade média** vão em destaque
([`migracao-total.md`](migracao-total.md) §2, item 3): **PDR201**, **PDR202**
e **PDR204** (anonimato e LGPD do canal), **PDR214** (código de
acompanhamento da candidatura), **PDR228** (oráculo de duplicidade na
candidatura) e **PDR233** (corpo do comunicado copiado por destinatário).

- **PDR201 — Recibo da denúncia guardado na sessão (anonimato, gravidade
  média).** `C/ComplaintController.php:181-183` grava protocolo e chave em
  `$_SESSION['_complaint_receipt']`, na sessão que guarda o `user_id`, até a
  tela do recibo ler. Se o redirecionamento não é seguido (aba fechada no
  meio, rede), o par fica na sessão por até 8 h ao lado do `user_id`; uma
  cópia dos arquivos de sessão liga a pessoa ao protocolo. Reprodução: com
  um funcionário fictício, abrir uma denúncia por `curl` sem seguir o
  `Location` e ler o arquivo de sessão (`session.save_path`): o protocolo e
  a chave estão lá. Corrigido só no app (XR201).
- **PDR202 — IP em claro nas falhas do acompanhamento (LGPD, gravidade
  média).** `C/ComplaintController.php:253-266` grava cada falha como
  `denuncia@<ip>` em `login_attempts`, que a limpeza do núcleo só apaga em
  2 dias; quem errou a chave (o denunciante, muitas vezes) deixa o endereço
  e a hora. Reprodução: errar a chave na página pública e consultar
  `login_attempts` pelo identificador. Corrigido só no app (XR204).
- **PDR203 — Acompanhamento aceita protocolo e chave na URL (gravidade
  baixa).** `C/ComplaintController.php:238-239` lê `$_REQUEST`: um link ou
  favorito `...&page=complaint_track&protocol=...&key=...` abre a denúncia e
  leva os dois para o histórico do navegador e para qualquer registro que
  grave a URL. Reprodução: abrir a página com os dois na consulta (GET).
  Corrigido só no app (XR205).
- **PDR204 — A ordem das mensagens situa a resposta do denunciante
  (anonimato, gravidade média).** `M/Complaint.php:137-146,154-169`: a
  conversa é ordenada pelo id, as mensagens da comissão têm a hora exata e
  a do denunciante fica entre elas — a janela da resposta é o intervalo
  entre as duas mensagens da comissão, muitas vezes de minutos. Reprodução:
  a comissão escreve às 14:05, o denunciante responde, a comissão escreve
  às 14:12; a tela da comissão mostra a resposta entre as duas. Corrigido só
  no app (XR206, DR209).
- **PDR205 — Acompanhamento logado toca a sessão (anonimato, gravidade
  baixa).** A consulta da aba "Denúncias" (`V/my/_denuncias.php:36-40`)
  envia o cookie de sessão e o token CSRF da sessão de quem está logado; o
  pedido atualiza a `_last_activity` da sessão (`core/src/Session.php:40-60`)
  no instante da consulta. Reprodução: logado, consultar pela aba e ler o
  arquivo de sessão. No app, o contexto sem rastro apaga o cookie (XR208).
- **PDR206 — "Bloqueio" do acompanhamento não bloqueia (gravidade baixa).**
  Acima dos limites, a tentativa errada continua sendo testada; só a
  mensagem muda (`C/ComplaintController.php:261-267`). Com chave de 128
  bits é inofensivo e protege quem acerta atrás do NAT: o app mantém o
  comportamento (RHC22); registrado para a revisão de segurança.
- **PDR207 — Capa do comunicado apagada antes de gravar (perda de arquivo,
  gravidade baixa).** `C/AnnouncementController.php:144-160`: a capa nova
  apaga a antiga na hora; se o anexo falha depois, o formulário volta com
  erro, nada é gravado e o banco aponta para uma capa que não existe mais;
  "Remover" também apaga antes do `UPDATE`. Reprodução: editar um comunicado
  com capa, trocar a capa e mandar um anexo `.exe`. Corrigido só no app
  (XR213).
- **PDR208 — Comunicado e pesquisa abrem para todos ao perder o
  departamento inativo (regra de negócio, decisão do dono de 23/12/2026).**
  O formulário só lista departamentos ativos e a gravação toma o vazio por
  "todos" (`C/AnnouncementController.php:51,134`, `V/announcements/form.php:97`;
  `C/SurveyController.php:56,132`, `V/surveys/form.php:64`). Reprodução:
  comunicado para um departamento, desativar o departamento, editar o
  comunicado sem mexer no campo: passa a valer para todos. A decisão do dono
  manda o app não repetir (XR210, XR211).
- **PDR209 — Vaga perde o departamento inativo (mesma decisão).**
  `C/RecruitmentController.php:154,177`, `V/recruitment/form.php:86-93`.
  Corrigido no app (XR212).
- **PDR210 — Notificação para conta inativa.** `M/Announcement.php:96-117`:
  o `user_id` vem do vínculo sem conferir a conta ativa (só o e-mail confere);
  a conta desativada recebe a notificação e entra na contagem do aviso.
  Corrigido só no app (XR214).
- **PDR211 — Sucesso para id inexistente.** Excluir comunicado
  (`C/AnnouncementController.php:177-189`), excluir pesquisa
  (`C/SurveyController.php:306-313`, também audita), encerrar pesquisa
  (`:111-118`, audita `close` e diz "Pesquisa encerrada."), excluir vaga
  (`C/RecruitmentController.php:276-287`), remover do banco de talentos e
  excluir modelo de onboarding respondem sucesso para um id que não existe.
  Corrigido só no app (XR215).
- **PDR212 — ENUM e título sem validação.** A situação da vaga
  (`C/RecruitmentController.php:62,178`), a do candidato na avaliação
  (`:257`) e o tipo do modelo de onboarding (`C/OnboardingController.php:60`)
  vão ao banco sem conferir (500 no modo estrito com um valor forjado); a
  edição da vaga aceita título vazio (`C/RecruitmentController.php:174`).
  Corrigido só no app (XR215).
- **PDR213 — Avaliação sem conferir a vaga.** `C/RecruitmentController.php:256-268`
  avalia qualquer candidato pelo id, de qualquer vaga, e volta à vaga do
  formulário. Corrigido só no app (XR215).
- **PDR214 — Código de acompanhamento da candidatura inútil (LGPD,
  gravidade média).** O aviso do envio mostra só os 12 primeiros caracteres
  do token (`C/PublicRecruitmentController.php:171`), e o acompanhamento e a
  exclusão exigem os 64 (`:190`, `C/PrivacyController.php:39`): o candidato
  nunca acompanha nem exclui a candidatura pela página (o direito de
  exclusão fica só pelo pedido ao RH). Reprodução: candidatar-se com dados
  fictícios e colar o código mostrado em "Acompanhar Candidatura" →
  "Candidatura não encontrada. Verifique o código.". Corrigido só no app
  (XR216).
- **PDR215 — Token da candidatura na URL.** O acompanhamento é por GET
  (`?token=`, `C/PublicRecruitmentController.php:179` e `V/public_recruitment/track.php:32-34,92`) e o erro da exclusão
  devolve o token na URL (`C/PrivacyController.php:41`): vai para o
  histórico, para os logs que gravam a URL e para o `Referer`. Corrigido só
  no app (XR216).
- **PDR216 — Excluir pelo token deixa o IP e o e-mail (LGPD).**
  `H/Lgpd.php:171-183` apaga o candidato e o currículo, mas não as linhas de
  `rh_public_submissions` (IP, vaga, e-mail), que ficam até a limpeza de 30
  dias. Corrigido só no app (XR217).
- **PDR217 — CSV do banco de talentos sem neutralizar fórmulas.**
  `C/TalentPoolController.php:105-128` e `H/Export.php` (o mesmo do PDR4 da
  parte a), com campos que vêm do formulário público: um nome `=HYPERLINK(...)`
  vira fórmula no Excel de quem exporta. Corrigido só no app (XR218).
- **PDR218 — Busca do banco de talentos com curinga.**
  `C/TalentPoolController.php:25-30` (o PDR21 da parte a). Corrigido só no
  app (XR219).
- **PDR219 — Política de privacidade imprecisa (LGPD).** "Última
  atualização" é sempre o dia de hoje (`V/privacy/index.php:28`); e o texto
  promete guardar currículos por até 12 meses depois do processo
  (`V/privacy/index.php:55`), mas nenhuma rotina apaga currículo ou
  candidato. A data é corrigida no app (XR226); a retenção é regra de
  negócio e fica para o dono (DR215).
- **PDR220 — CDN nas páginas públicas e no kanban.** Bootstrap, ícones
  (`V/public_recruitment/*.php`, `V/privacy/index.php`,
  `V/complaints/track.php`) e o SortableJS do kanban
  (`V/recruitment/show.php:159`) vêm do `cdn.jsdelivr.net`: o candidato e o
  denunciante na página pública entregam o IP a terceiros. Corrigido no app
  (XR220).
- **PDR221 — Atribuição de checklist lista desligados e anonimizados.**
  `C/OnboardingController.php:81`. Corrigido só no app (XR221).
- **PDR222 — Marcar item de checklist não confere o funcionário.**
  `C/OnboardingController.php:141-156` usa o `employee_id` do formulário só
  para voltar; o `progress_id` de outro funcionário é marcado. Mesma porta
  (`onboarding.edit`), sem efeito além do redirecionamento errado; no app, o
  progresso é pelo id e a volta é a do funcionário do progresso.
- **PDR223 — Aniversário em 29/02 sem aviso em ano não bissexto (regra de
  negócio).** `R/cron/check_birthdays.php:205-211` compara dia e mês de
  hoje. Fica como está; para o dono (DR212).
- **PDR224 — Rotina de aniversários com nomes no journal (LGPD).**
  `R/cron/check_birthdays.php:239` escreve nome e departamento de cada
  aniversariante, e `:246` a mensagem do erro do banco. Decisão do dono de
  23/12/2026 (item 2): o app escreve só ids e contagens (XR222).
- **PDR225 — Troca "anônima" ↔ "identificada" com respostas (regra de
  negócio).** `C/SurveyController.php:131` e `V/surveys/form.php` deixam
  trocar; quem abriu o formulário "anônimo" e envia depois da troca é
  gravado com o usuário. Fica para o dono (plano §10; DR206).
- **PDR226 — Listas e resultados sem teto.** Comunicados para quem gerencia
  (`M/Announcement.php:21-49`), pesquisas (`M/Survey.php:89-99`), o kanban
  (`C/RecruitmentController.php:116-130`) e os resultados (`M/Survey.php:239-295`,
  que lê todas as respostas para a memória) não têm `LIMIT`. Corrigido no
  app com tetos (XR223).
- **PDR227 — Resposta numérica grande dá erro genérico.**
  `C/SurveyController.php:290-294` arredonda para inteiro do PHP e grava em
  `rating INT`: acima do inteiro da coluna, o banco recusa e a pessoa vê "Não
  foi possível registrar a resposta. Tente novamente.". Corrigido só no app
  (XR224).

- **PDR228 — Oráculo de duplicidade antes de validar a vaga (segurança, média, LGPD; não urgente).**
  `C/PublicRecruitmentController.php:130-134` (`candidateAlreadyApplied`)
  responde "já se candidatou" antes de conferir se a vaga está aberta
  (`:136-143`) e antes do envio do currículo (`:148`, `Upload::handle`).
  Reprodução: numa vaga encerrada, um e-mail que já se candidatou recebe a
  mensagem de duplicidade; outro e-mail recebe "Vaga não encontrada ou já
  encerrada." — revela quem se candidatou. Fica no PHP até a virada pela
  decisão de 24/12/2026; no app, XR234.
- **PDR229 — Corrida no limite por IP e na duplicidade da candidatura.**
  O limite (`:93`, `recentPublicSubmissions`) e a duplicidade (`:130`) são
  lidos antes do `INSERT`, e o registro do envio (`:169`,
  `recordPublicSubmission`) só vem depois: pedidos simultâneos passam todos.
  Reprodução: 12 envios simultâneos do mesmo IP passam do teto; o mesmo
  e-mail de vários IPs gera candidaturas repetidas. Fica no PHP até a virada
  pela decisão de 24/12/2026; no app, XR235.
- **PDR230 — A apuração quase nunca grava `responded_at` (gravidade baixa).**
  `C/ComplaintController.php:87-93`: o `UPDATE` escreve `response = ?` antes
  de `responded_at = CASE WHEN ? <> COALESCE(response, '') THEN NOW() ELSE
responded_at END`. O MariaDB avalia o `SET` da esquerda para a direita
  (sem `SIMULTANEOUS_ASSIGNMENT` no `sql_mode`), e o `CASE` compara a
  conclusão postada com a coluna **já trocada**: o resultado é sempre igual
  e cai no `ELSE`. A data só é gravada quando a conclusão postada é "0"
  (`'0' ?: null` grava NULL, e "0" difere de ""). Reprodução: numa denúncia
  sem mensagem da comissão, salve a apuração com uma conclusão; o
  `responded_at` continua NULL e o selo "aguardando" da lista (RHC17)
  continua. O diferencial `rh-parte-c-revisao2.test.ts` ("fid2-02") faz o
  gesto nos dois lados. Fica no PHP até a virada pela decisão de
  24/12/2026; corrigido no app (XR241).
- **PDR231 — "Encerrar" quase invisível no tema escuro (acessibilidade,
  gravidade baixa).**
  `V/surveys/show.php:27` usa `btn btn-outline-dark btn-sm`: no escuro, o
  texto e a borda `#212529` ficam sobre o fundo `rgb(15,23,42)`, a 1,16:1, e
  a camada de contraste da Aparência não cobre `btn-outline-dark`.
  Reprodução: tema escuro, resultados de uma pesquisa ativa com
  `surveys.edit`. Fica no PHP até a virada pela decisão de 24/12/2026;
  corrigido no app (web2-02, §19.5).
- **PDR232 — Balão da comissão sólido na apuração (acessibilidade,
  gravidade baixa).**
  `V/complaints/show.php:41` marca as mensagens da comissão com
  `bg-primary bg-opacity-10`, e o portal carrega `assets/core/app.css:494`
  (`.bg-primary { background-color: var(--portal-primary) !important; color:
var(--portal-on-primary); }`), que anula o `--bs-bg-opacity` do
  Bootstrap: o balão sai com a primária sólida, e o cabeçalho
  `small text-muted` (autor e data) fica ilegível (no app, com a mesma
  cascata, 1,1:1 no claro). Só por leitura do código e pela medição no app;
  o PHP não foi renderizado nesta rodada. O `complaints/track.php` (avulso,
  sem o `app.css`) não tem o problema. Reprodução: abra uma denúncia com
  mensagem da comissão na tela da comissão do PHP. Fica no PHP até a
  virada pela decisão de 24/12/2026; corrigido no app (web2-01, §19.5).
- **PDR233 — O corpo do comunicado copiado inteiro por destinatário (carga,
  gravidade média).**
  `M/Announcement.php:155` (e `M/Survey.php:328`, na pesquisa) chama
  `MailQueue::enqueueMany` (`core/src/MailQueue.php:45-68`), que grava um
  registro por destinatário com o HTML inteiro, imagens embutidas
  (`data:`) incluídas. O corpo vai até 2 MB, então um comunicado com
  imagem colada para 5 500 pessoas põe cerca de 5,5 GB na fila e no backup.
  Reprodução: publicar com e-mail um comunicado com uma imagem colada de
  1 MB e somar `LENGTH(body_html)` das linhas da fila daquele
  `ref_id`. Fica no PHP até a virada pela decisão de 24/12/2026; corrigido
  no app (XR244).
- **PDR234 — O rascunho esmaecido na lista de comunicados (acessibilidade,
  gravidade baixa).** Achado na junção da etapa 6d.
  `V/announcements/index.php:19` põe `opacity-75` no cartão inteiro do
  rascunho (sem `published_at`): o selo "Rascunho" (`badge bg-secondary`,
  `:30`), o título e o texto ficam misturados com o fundo. No app, com a
  mesma classe e a camada de contraste da Aparência, o selo ficou em
  2,98:1 no tema claro. Reprodução: com `announcements.create`, salvar um
  comunicado como rascunho e abrir `index.php?m=rh&page=announcements`; medir
  o contraste do selo "Rascunho" sobre o fundo do cartão. Fica no PHP até a
  virada pela decisão de 24/12/2026; corrigido no app (XR246: faixa à
  esquerda e o selo legível, o mesmo padrão do brinde inativo da parte d,
  XR327).

---

## 7. Testes

Pela regra do plano ([`migracao-total.md`](migracao-total.md#2-princípios),
§2, o PHP como especificação), cada área **começa pelo diferencial contra o
PHP** e compara o mesmo gesto. Banco de teste próprio da
etapa (com um segmento `teste` no nome), PHP pelo `ServidorPhp` com a configuração de teste
(`UNIFICAR_CONFIG`), dados fictícios (CPF `000.000.0XX-XX`, e-mails
`@example.com`), SMTP só o falso (`test/apoio/smtpFalso.ts`).

### 7.1 Diferenciais contra o PHP (funções), pelo `harness.php`

- `Complaint::findByCredentials` (formatos de protocolo e chave, caixa,
  espaços) contra o `procurarPorCredenciais` do app; o alfabeto e o formato
  do protocolo.
- O texto puro do comunicado derivado do HTML (`C/AnnouncementController.php:118-120`).
- `SurveyController::validateAnswer` (os 8 tipos, obrigatória e opcional,
  números com vírgula, datas de fronteira, múltipla com opção inexistente)
  e `questionsFromPost` (opções repetidas, escala invertida e amplitude
  acima de 100).
- `Survey::stats` num lote de respostas sintéticas (média com 2 casas,
  distribuição, opções que sumiram, múltipla em JSON).
- `BirthdayPoster::settings`/`save` (faixas e cores), `buildItemHtml` e
  `buildCss` para cada modelo e combinação de opções, e o `expandItems` (o
  corpo do cartaz, com e sem `{{lista}}`, com a idade e a foto desligadas).
- `RateLimit::clientIp` (com e sem proxy confiável) contra o `req.ip` atrás
  do Nginx novo.

_Revisão, rodada 1 (fid1-06):_ o harness cobre hoje o corpo do comunicado, o cartaz e as opções em JSON; os demais itens desta lista estão nas pendências (§17.10, §18.4).

### 7.2 Fluxos (efeitos no banco) com o mesmo gesto

O mesmo banco recriado duas vezes, o mesmo gesto pelo PHP (`php -S`, porta
da etapa) e pelo app; compara as linhas gravadas (sem ids e horários), a
auditoria e o aviso, em `test/diferencial/rh-fluxos-parte-c.test.ts`:

| Fluxo                                     | O que se compara                                                                                                                                                                                                                                                             |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| abrir denúncia                            | a linha de `rh_complaints` (menos protocolo, chave e hash), `created_at` e `updated_at` na hora cheia, nenhuma auditoria, nenhuma linha com usuário ou IP; o nome do anexo `anexo.<ext>` e o arquivo renomeado com o `mtime` truncado                                        |
| apuração e mensagem da comissão           | `status`, `handled_by`, `responded_at`/`closed_at` (presença), a auditoria `update` com a situação; a mensagem (menos a hora, XR206)                                                                                                                                         |
| resposta do denunciante                   | a mensagem sem `user_id`, hora cheia; nenhuma auditoria                                                                                                                                                                                                                      |
| criar e publicar comunicado               | a linha (HTML sanitizado, texto puro, `published_at` presente), as notificações (destinatários, título com o corte da U6, link), a fila (destinatários, assunto, `ref_*`), `notified_at`/`emailed_at`, a auditoria, o aviso — menos o que difere de propósito (XR214, XR230) |
| editar comunicado com departamento ativo  | a linha e a auditoria                                                                                                                                                                                                                                                        |
| criar pesquisa com os 8 tipos             | as perguntas (`options` em JSON igual, `sort_order`)                                                                                                                                                                                                                         |
| responder pesquisa identificada e anônima | as respostas (`rating`/`answer`), a participação; na anônima, `created_at` = dia da criação, `id` abaixo de 2^40, participação às 00:00:00                                                                                                                                   |
| resultados                                | as estatísticas da tela nos dois lados                                                                                                                                                                                                                                       |
| criar vaga, mover e avaliar candidato     | a vaga, as 5 etapas, o progresso, as notas, `in_talent_pool`, a auditoria                                                                                                                                                                                                    |
| candidatura pública                       | o candidato (menos o token), `lgpd_consent_*`, a linha de controle; as recusas na mesma ordem (isca, carimbo, limite por IP, aceite, nome e e-mail, CPF, tamanho, repetida, vaga fechada)                                                                                    |
| banco de talentos: CSV                    | a linha do CSV de um candidato comum (BOM, `;`, "-" vazios)                                                                                                                                                                                                                  |
| modelo de onboarding, atribuir, marcar    | o modelo e os itens, o progresso, a auditoria                                                                                                                                                                                                                                |
| aniversariantes e cartaz                  | a lista do mês (ids, idade) e o HTML do corpo do cartaz normalizado, nos dois modos                                                                                                                                                                                          |
| configuração do cartaz                    | as chaves `rh.birthdays.*` gravadas por salvar, gerar avançado e restaurar visual                                                                                                                                                                                            |

Os fluxos que **divergem de propósito** (XR) entram no mesmo arquivo com a
diferença esperada declarada, como na parte (a).

### 7.3 Rotina numa cópia do banco

`rh-rotina` (passo `aniversarios`) contra o `R/cron/check_birthdays.php` em
duas cópias do banco semeado pelo `scripts/ambiente-testes.php`, com o
relógio fixo num dia com aniversariantes (e em 28/02 de ano não bissexto com
alguém de 29/02): as mesmas notificações (destinatários, título, mensagem,
link), uma vez por dia (rodar duas vezes não duplica nos dois), e a saída do
app só com ids e contagens (XR222). O passo `canal` não tem par no PHP (o
PHP grava no pedido): teste próprio de integração (XR203).

### 7.4 Integração (API)

Matriz de permissões de cada rota (§3) com os presets (`rh`, `gestor`,
`visualizador`, `funcionario`, `comissao`, sem permissão, administrador
global com as duas posições de `RH_CANAL_ADMIN_GLOBAL`); CSRF e origem;
404/409/422; tetos; os XR um a um; e, para o canal:

- **bilhete**: emissão silenciosa (o log do Node com nível de depuração não
  tem a rota), reuso → 403, vencido → 403, sem bilhete → 403, teto global
  → 429; varredura `SCAN` do Redis durante e depois (sem id, login, IP,
  token de sessão);
- **recibo**: só na resposta; nenhuma chave de sessão nem do Redis com o
  protocolo ou a chave;
- **acompanhamento**: GET → 404; falhas contadas sem IP em claro;
  `login_attempts` sem linha; acerto depois do limite passa;
- **horas**: `created_at`, `updated_at` e as mensagens na hora cheia;
- **anexo**: só a comissão baixa; o serviço de arquivos recusa o token
  `complaints/` em qualquer outro tipo;
- **pesquisa anônima (U4)**: duas pessoas fictícias respondem em segundos
  diferentes, com respostas identificadas antes e depois; pelo banco não dá
  para ligar resposta e pessoa pelo horário, pela ordem dos ids nem pelo
  contador (as identificadas seguem em sequência; nenhuma anônima é vizinha
  de uma identificada); com o contador abaixo de 2^40, a resposta é
  recusada (DR207);
- **logs e auditoria**: varredura do log do teste e de `audit_log` pelos
  nomes, CPFs, e-mails e textos fictícios (nenhum).

### 7.5 E2E (Playwright, build de produção)

Canal (abrir com e sem anexo, recibo, sair e voltar sem recibo, acompanhar
sem login, responder, a comissão apura e responde, o RH recebe 403);
comunicados com o editor (o RH-36 do roteiro: abrir e salvar três vezes sem
mudar o conteúdo), leitura no portal e contagem de leituras; pesquisa com os
8 tipos (criar, responder pelo portal, resultados com o `Grafico`);
recrutamento (vaga, link público, candidatura com currículo, kanban por mouse
e por teclado, avaliar, banco de talentos, CSV, acompanhar e excluir pelo
token); onboarding (modelo, atribuir, marcar); aniversariantes (lista, cartaz
nos dois modos, configuração com pré-visualização); celular e teclado; a
camada de contraste da Aparência (`e2e/apoio/contraste.ts`) nas telas novas;
nenhum pedido fora do domínio nas páginas públicas (XR220).

### 7.6 Leitura de um banco gravado pelo PHP

Banco do ambiente de testes gravado pelo PHP aberto pelo app: denúncias
(inclusive mensagens antigas com o segundo exato, mostradas só com a data e
"por volta das HH h"), comunicados com o HTML gravado pelo PHP, pesquisas
anônimas gravadas antes e depois da U4, vagas, candidatos, modelos de
onboarding e a configuração do cartaz.

### 7.7 Revisão de segurança própria do canal (pedido do plano, antes da virada)

No ensaio local do VPS (`deploy/vps/ensaio/ensaio-local.sh`, pela trava
`ensaio.sh`), contra as rotas novas: (1) **access log** do Nginx sem linha da
tela do canal, do bilhete, da abertura, da consulta e da resposta; (2)
**error log** com o 413 (anexo acima de 6 MB e corpo grande na consulta) e o
502 (Node parado) provocados, sem linha nenhuma; (3) **logs do Node**
(journal da unit) sem as rotas do canal, nem com o nível de depuração; (4)
**chaves do Redis** durante e depois do fluxo (só o hash do bilhete, o sal e
o contador por HMAC, todos com prazo); (5) **`AUTO_INCREMENT`** de
`notifications`, `rh_complaints` e `rh_complaint_messages` antes e depois:
nenhuma notificação gravada no pedido; a tarefa da hora cheia grava depois
que a hora acabou; (6) **horários** de todas as linhas do canal na hora
cheia, e o `mtime` do anexo; (7) o **backup** contém as denúncias (DR218): a
receita de proteção conferida no ensaio (permissão do arquivo). O
resultado vai para a seção de estado desta parte.

---

## 8. Colunas que a parte (c) lê e grava, e privilégios do banco

Pela regra do porte, cada consulta lê **só as colunas que a tela mostra**.
A lista que valerá é a de `deploy/vps/mariadb/webapp-privilegios.txt`,
levantada na etapa Deploy pela captura do SQL do driver e percorrida pelo
`usuario-do-banco.test.ts`. Resumo para essa etapa:

| Tabela                                              | Lê                                                                                                                                                               | Grava                                                                                                                                                                                                                                                                                                 | Para quê            |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `rh_complaints`                                     | as da lista, da apuração e da consulta (`key_hash` só na consulta)                                                                                               | INSERT (com `created_at` e `updated_at` na hora cheia; sem `handled_by`, `responded_at`, `closed_at`, `response`, `internal_notes`); UPDATE(`status`, `internal_notes`, `response`, `handled_by`, `responded_at`, `closed_at`, `updated_at`) (o `updated_at` na hora cheia, revisão 1, seg1-03)       | canal (RHC13–RHC23) |
| `rh_complaint_messages`                             | todas                                                                                                                                                            | INSERT (`id` sorteado, `complaint_id`, `author`, `user_id`, `body`, `created_at`)                                                                                                                                                                                                                     | conversa            |
| `rh_announcements`                                  | as da lista, da leitura e do formulário; `notified_at`, `emailed_at`                                                                                             | INSERT; UPDATE (as do formulário, `image_path`, `attachment_path`, `attachment_name`, `published_at`, `notified_at`, `emailed_at`); DELETE                                                                                                                                                            | comunicados         |
| `rh_announcement_reads`                             | `announcement_id`, `user_id` (contagem e "lido")                                                                                                                 | INSERT IGNORE; DELETE (anonimização)                                                                                                                                                                                                                                                                  | leitura             |
| `rh_surveys`                                        | as da lista, do formulário e do portal                                                                                                                           | INSERT; UPDATE (as do formulário, `status`, `notified_at`, `emailed_at`); DELETE                                                                                                                                                                                                                      | pesquisas           |
| `rh_survey_questions`                               | todas                                                                                                                                                            | INSERT; UPDATE(`question`, `type`, `options`, `required`, `help_text`, `sort_order`); DELETE                                                                                                                                                                                                          | perguntas           |
| `rh_survey_responses`                               | `question_id`, `rating`, `answer` (resultados); `user_id` só na anonimização                                                                                     | INSERT (com `id` explícito na anônima); UPDATE(`id`, `user_id`, `answer`, `created_at`) (anonimização: id sorteado e o dia da pesquisa, revisão 1, seg1-06)                                                                                                                                           | respostas           |
| `rh_survey_participations`                          | `survey_id`, `user_id`, `completed_at`                                                                                                                           | INSERT; UPDATE(`completed_at`) (anonimização: só o dia, revisão 1, seg1-06)                                                                                                                                                                                                                           | participação        |
| `rh_recruitment_jobs`                               | as da lista, do processo e do formulário                                                                                                                         | INSERT; UPDATE(`title`, `description`, `requirements`, `department_id`, `status`); DELETE                                                                                                                                                                                                             | vagas               |
| `rh_recruitment_steps`                              | `id`, `job_id`, `name`, `step_order`                                                                                                                             | INSERT                                                                                                                                                                                                                                                                                                | etapas              |
| `rh_candidates`                                     | as do kanban, do banco de talentos, do CSV e do acompanhamento (`cpf` só na ficha do banco de talentos e na anonimização; `access_token` só por igualdade)       | INSERT; UPDATE(`current_step_id`, `status`, `notes`, `in_talent_pool`); DELETE                                                                                                                                                                                                                        | candidaturas        |
| `rh_candidate_progress`                             | as do acompanhamento                                                                                                                                             | INSERT                                                                                                                                                                                                                                                                                                | progresso           |
| `rh_public_submissions`                             | `ip_address`, `submitted_at` (limite); `email`, `job_id` (exclusão)                                                                                              | INSERT; DELETE (exclusão pelo token e a limpeza da parte a)                                                                                                                                                                                                                                           | controle de envio   |
| `rh_onboarding_templates`                           | todas                                                                                                                                                            | INSERT; DELETE                                                                                                                                                                                                                                                                                        | modelos             |
| `rh_onboarding_template_items`                      | todas                                                                                                                                                            | INSERT                                                                                                                                                                                                                                                                                                | itens               |
| `rh_onboarding_progress`                            | todas                                                                                                                                                            | INSERT; UPDATE(`completed`, `completed_by`, `completed_at`, `notes`)                                                                                                                                                                                                                                  | progresso           |
| `rh_employees`                                      | `id`, `full_name`, `birth_date`, `photo`, `department_id`, `job_position_id`, `status`, `anonymized_at`, `email`, `cpf` (público, aniversariantes, anonimização) | —                                                                                                                                                                                                                                                                                                     | leitura             |
| `rh_user_profile`                                   | `user_id`, `employee_id`                                                                                                                                         | —                                                                                                                                                                                                                                                                                                     | vínculo             |
| `rh_departments`, `rh_job_positions`                | `id`, `name`/`title`, `active`                                                                                                                                   | —                                                                                                                                                                                                                                                                                                     | opções e nomes      |
| `settings`                                          | as chaves `rh.birthdays.*`                                                                                                                                       | INSERT/UPDATE das chaves `rh.birthdays.*`                                                                                                                                                                                                                                                             | cartaz              |
| `notifications`, `mail_queue`, `audit_log`, `users` | pelo núcleo; a anonimização lê os avisos de aniversário e a fila da pessoa                                                                                       | pelo núcleo (`notificar`, `notificarCanalDaHora`, `enfileirar`, `registrarAuditoria`); a anonimização apaga os avisos de aniversário com o nome da pessoa e tira da fila as mensagens endereçadas a ela (UPDATE de estado e DELETE pela visão `unificar_webapp_fila_anonimizada`; revisão 2, seg2-04) | avisos              |

As tabelas desta parte entraram no arquivo de privilégios como `sql-opcional`
(concedidas só se existirem), como as da (b), e passaram a `drizzle` na
etapa Deploy, quando entraram no objeto `schema` (§16); as linhas de
`rh_public_submissions`, `rh_candidates` e `rh_announcements` que a limpeza
da parte (a) já usa são estendidas, não duplicadas. O canal de denúncias
(`rh_complaint*`), que a §8 de `porte-rh.md` deixava fora da lista até a
revisão de segurança desta parte (§7.7), entrou na etapa Deploy num bloco
próprio e comentado, só com as colunas acima (o `key_hash` é comparado no
código, nunca devolvido; nenhum `DELETE`; nenhum `UPDATE` da abertura nem
das mensagens). Nenhuma tabela desta parte precisa de `ALTER` nem de `DROP`
(DR207).

---

## 9. Contratos Zod

Em `packages/shared/src/rh/`, arquivos próprios desta parte, exportados pelo
namespace `RH` (uma linha de `export *` por arquivo no `index.ts`, num bloco
delimitado):

- `parteC.ts` — catálogos desta parte: páginas do roteador
  (`PAGINAS_PARTE_C`), a aba `birthdays` (`ABA_ADMIN_ANIVERSARIANTES`), os
  tipos de download (`TIPOS_DOWNLOAD_PARTE_C`), os passos da rotina
  (`PASSOS_ROTINA_PARTE_C`), os ENUMs com rótulos (categorias e situações da
  denúncia, tipos de comunicado, tipos de pesquisa, situações da pesquisa,
  da vaga, do candidato e do progresso, tipos do onboarding, papéis) e
  `LIMITES_RH_PARTE_C` (os do PHP e os tetos do app).
- `mensagensParteC.ts` — `MENSAGENS_RH_PARTE_C` (textos exatos; os do app
  marcados).
- `canal.ts` — bilhete, abertura (campos e normalização da RHC11), recibo,
  consulta, resposta, lista e filtro da comissão, apuração, mensagem;
  `PROTOCOLO_DENUNCIA` e `CHAVE_DENUNCIA` (expressões do PHP).
- `comunicados.ts` — lista, item, formulário (multipart), opções (com o
  departamento inativo marcado), leitura.
- `perguntas.ts` — os 8 tipos de pergunta, o formato das opções, a pergunta
  do construtor, a normalização (`normalizarPerguntas`, a RHC41), a
  conferência da resposta (`conferirResposta`, a RHC49) e as estatísticas
  (`EstatisticaDaPergunta`) — reutilizável pelo Meu espaço (RHC52), sem nada
  do RH nos nomes.
- `pesquisas.ts` — lista, formulário, opções, portal, resultados, resposta.
- `recrutamento.ts` — vaga, etapas, kanban, mover, avaliar, banco de
  talentos (lista, filtros, ficha), candidatura pública (campos e as recusas
  na ordem), acompanhamento e exclusão pelo token, política.
- `onboarding.ts` — modelo com itens, atribuição, progresso.
- `aniversariantes.ts` — lista, filtros, configuração do cartaz
  (`ConfiguracaoCartaz` com as faixas e os padrões do PHP,
  `PADROES_VISUAIS_CARTAZ`, `MODELOS_CARTAZ`, `FORMAS_FOTO`,
  `CHAVES_SETTINGS_CARTAZ`), relatório do passo da rotina (só contagens).

Teste: `packages/shared/test/rh-parte-c.test.ts`.

---

## 10. Schema Drizzle

`packages/db/src/schema/rh-parte-c.ts`: as 16 tabelas desta parte, escritas
à mão a partir do `information_schema` de um banco recém-criado
(`sql/modules/rh.sql`) — `rh_complaints`, `rh_complaint_messages`,
`rh_announcements`, `rh_announcement_reads`, `rh_surveys`,
`rh_survey_questions`, `rh_survey_responses`, `rh_survey_participations`,
`rh_recruitment_jobs`, `rh_recruitment_steps`, `rh_candidates`,
`rh_candidate_progress`, `rh_public_submissions`, `rh_onboarding_templates`,
`rh_onboarding_template_items`, `rh_onboarding_progress` — e a lista
`TABELAS_RH_PARTE_C`.

O arquivo é exportado por `packages/db/src/index.ts` (uma linha) e fica
**fora do objeto `schema`** até a etapa Deploy desta parte: o checkup
(`tabelasEsperadas`), a lista de privilégios do usuário do Node
(`usuario-do-banco.test.ts`) e o teste comum do schema percorrem `schema`, e
as tabelas desta parte ainda não têm privilégios (o canal fica fora da lista
até a revisão de segurança, §8). Na etapa Deploy, a linha passa para o
`schema/index.ts`, junto com as linhas de `webapp-privilegios.txt`.

Conferência, em `packages/db/test/schema-confere-rh-parte-c.test.ts`: as
colunas, os tipos e a nulidade, os padrões e o `auto_increment`, os índices
(inclusive os `fk_*` que o MariaDB cria), as chaves estrangeiras com as regras
de cada tabela e o `AUTO_INCREMENT` de `rh_survey_responses` acima de 2^40
(U4, DR207). O `ON UPDATE CURRENT_TIMESTAMP` de `updated_at` fica de fora (o
código novo grava `updated_at` só na abertura da denúncia, RHC13). O
`rh.sql` já cria dois modelos de checklist com 15 itens
(`rh_onboarding_templates` e `rh_onboarding_template_items`).

---

## 11. Dependências

Nenhuma nova. Envio e download, CSV, sanitizador, filtro de CSS, papel
timbrado, editor, gráfico, Redis, fila de e-mail e notificações vêm do
núcleo, de Documentos e das partes já portadas. O arrastar do kanban é feito
com a API de arrastar do navegador e com o teclado (sem o SortableJS da CDN,
XR220).

---

## 12. Encaixe com as partes (a), (b) e (d)

A parte (c) roda em paralelo com a (b) e é juntada ao principal em
separado. Para não brigar nos arquivos comuns, cada toque num arquivo
comum é **uma linha ou um bloco delimitado** (`// parte (c): início` …
`// parte (c): fim`, ou o mesmo em comentário de JSX; no CSS, um bloco
comentado) que chama um
arquivo próprio desta parte. A tabela abaixo é a lista **como ficou** no
fim da construção (conferida na §21). A especificação previa também tocar
`apps/api/src/modulos/rh/arquivos.ts`, `packages/shared/src/rh/catalogo.ts`
e `packages/shared/src/rh/rotina.ts`; a construção evitou os três com
arquivos próprios (`arquivosParteC.ts`, `RH.MENU_PARTE_C` em
`packages/shared/src/rh/parteC.ts` e `tarefasParteC.ts`), e
`PASSOS_ROTINA_RH` continua o da parte (a).

| Arquivo comum                                                                | O que a parte (c) acrescenta                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/modulos/rh/rotas.ts`                                           | o registro de `rotasDaParteC` (`rotasParteC.ts` registra os arquivos de rotas desta parte)                                                                                                                                                                                                                                                            |
| `apps/api/src/modulos/rh/modulo.ts`                                          | os itens do menu (RHC3, de `RH.MENU_PARTE_C`), `birthdays.configure` na seção Configuração (RHC4), `rotasPublicas` e `rotasSemRastro`                                                                                                                                                                                                                 |
| `apps/api/src/modulos/rh/tarefas.ts`                                         | `passosDaParteC(ctx)` antes da limpeza (`canal` e `aniversarios`, de `tarefasParteC.ts`), os erros e as contagens desses passos                                                                                                                                                                                                                       |
| `apps/api/src/modulos/rh/anonimizacao.ts`                                    | o laço de `LIMPADORES_PARTE_C` depois de `LIMPADORES` (DR205) e os campos `email`, `nomes`, `mesNascimento` e `filaPelaVisao` de `PessoaAnonimizada`                                                                                                                                                                                                  |
| `apps/api/src/modulos/rh/rotasFicha.ts`                                      | `announcement`, `resume` e `complaint` no download por tipo, de `tiposDeDownloadParteC` (`arquivosParteC.ts`; RHC6)                                                                                                                                                                                                                                   |
| `apps/api/src/modulos/rh/enderecosAntigos.ts`                                | três chamadas a `enderecosAntigosParteC.ts`: a aba `birthdays`, as páginas desta parte (§3.5, XR225) e os três tipos de download                                                                                                                                                                                                                      |
| `apps/api/src/config.ts`                                                     | as sete variáveis `RH_*` da §3.7                                                                                                                                                                                                                                                                                                                      |
| `apps/api/src/contextos/estatico.ts`                                         | a rota `/canal/*` sem log nem limite por IP (XR208)                                                                                                                                                                                                                                                                                                   |
| `packages/shared/src/rh/index.ts`                                            | os `export *` dos contratos desta parte (§9)                                                                                                                                                                                                                                                                                                          |
| `packages/db/src/schema/index.ts`                                            | a linha de `rh-parte-c` (§10)                                                                                                                                                                                                                                                                                                                         |
| `apps/web/src/main.tsx`                                                      | `ROTAS_FORA_DO_SHELL_PARTE_C`, `ROTAS_RH_PARTE_C` e `ROTAS_ADMIN_RH_PARTE_C` (`paginas/rh/rotasParteC.tsx`)                                                                                                                                                                                                                                           |
| `apps/web/src/menus.ts`                                                      | o `page` de cada tela desta parte (o item marcado no menu)                                                                                                                                                                                                                                                                                            |
| `apps/web/src/paginas/admin/paineis.tsx`                                     | a aba `birthdays` → `aniversariantes` da Administração do RH                                                                                                                                                                                                                                                                                          |
| `apps/web/src/paginas/rh/Ficha.tsx`                                          | o botão do checklist de admissão/desligamento (RHC7)                                                                                                                                                                                                                                                                                                  |
| `apps/web/src/estilos/telas.css`                                             | a cor do texto da barra do cartaz no tema escuro (revisão 2, web2-03)                                                                                                                                                                                                                                                                                 |
| `apps/web/e2e/preparar.ts`                                                   | `prepararRhParteC(pool)` depois da parte (a)                                                                                                                                                                                                                                                                                                          |
| testes comuns                                                                | `nucleo-tradutor`, `rh-rotina`, `rh-rotina-semeado`, `rh-tradutor`, `contextos`, `executor-unico`, `nucleo-rotas`, `usuario-do-banco`, `implantacao`, `porte-rh-superficie`, `rh-limpeza-pastas` e `schema-confere` (as linhas desta parte)                                                                                                           |
| `deploy/vps/` (§16)                                                          | `mariadb/webapp-privilegios.txt`, `mariadb/webapp-visoes.sql`, `nginx/unificar-app.conf`, `nginx/unificar.conf`, `redis/unificar.conf`, `lib/webapp.sh`, `backup.sh`, `restaurar.sh`, `smoke-test.sh`, `publicar.filtro`, `ensaio/ensaio-local.sh`, `systemd/unificar-tarefa@rh-rotina.service.d/rh.conf`, `webapp/webapp.env.modelo` e o `README.md` |
| `.env.example`, `docs/arquitetura.md`, `README.md`, `docs/porte-rh.md` (§12) | as linhas desta parte                                                                                                                                                                                                                                                                                                                                 |

**Com a parte (a).** Reusa sem mudar: o serviço de arquivos (perfil do
RH, a recusa do token `complaints/` fora do tipo `complaint`), a
anonimização (assinatura do `Limpador`, `TEXTO_ANONIMIZADO`), a rotina
`rh-rotina` (trava e cadência), o valor inativo (XR1, PDR9) e o DR19 (a
conta da comissão não é "conta comum"). A `XR22` (canal sem destino) é
substituída pela XR225.

**Com a parte (b).** Nenhuma tabela em comum. A ordem dos passos da rotina
é a do cron do PHP: `canal` → `aniversarios` (c) → `vencimentos` → `vacinas`
(b) → `limpeza` (a). As duas partes acrescentam itens ao menu, às abas da
Administração (`birthdays` aqui, `vaccines` lá) e aos tipos de download, cada
uma no seu bloco. Quem juntar por último resolve só a ordem dos blocos.

**Com a parte (d).** A (d) entra depois da (b) e desta. O que ela encontra
pronto aqui:

- **Minha Área (RH9)**: as abas "Denúncias", "Comunicados" e "Pesquisas"
  ligam às páginas próprias desta parte (DR213): `/canal/denuncia` (abrir) e
  `/canal/acompanhar`; `/rh/comunicados/:id/ler`; `/rh/pesquisas/:id/responder`.
  As listas das abas vêm do código desta parte: `GET /api/rh/comunicados`
  (para `my.view` sem gestão, a lista `tipo: 'portal'`), `GET /api/rh/pesquisas`
  (`{portal: […]}`), `GET /api/rh/comunicados/:id/portal` e
  `GET /api/rh/pesquisas/:id/portal`; na junção da etapa 6d a Minha Área as
  monta no servidor com as mesmas consultas
  ([`porte-rh-parte-d.md`](porte-rh-parte-d.md) §12.2). A aba "Denúncias" é só
  texto e links: **não** lê nada de `rh_complaints` nem guarda protocolo
  (XR201).
- **Dashboard (RH14)**: os números desta parte que o painel do PHP mostra
  (`C/DashboardController.php:50-83`: aniversariantes do mês, vagas
  abertas, candidatos por situação e, para `complaints.view`, denúncias em
  aberto por `M/Complaint.php:127-130`) vêm de funções exportadas pelos
  serviços desta parte (`aniversariantes.ts`, `recrutamento.ts`, `canal.ts`
  — a do canal devolve **só a contagem**), não de consultas novas da (d).
- **Busca global (RH14)**: a busca de candidatos
  (`C/SearchController.php:106-115`) usa a consulta de `recrutamento.ts`.
- **Lista de comunicados (junção da etapa 6d)**: a revisão da junção mediu o
  cartão do rascunho esmaecido (`opacity-75`, como o PHP) em 2,98:1 no
  tema claro. A tela passou ao padrão do brinde inativo da (d): sem
  opacidade, com uma faixa à esquerda e o selo "Rascunho" (XR246, PDR234),
  e o `aparencia-juncao` (RH parte c) mede a lista com um rascunho nos três
  temas.
- **Meu espaço (etapa 8)**: o componente de perguntas (RHC52).

---

## 13. Pendências e riscos

- **Bilhete do canal** (revisão 1, seg1-01/seg1-02): nada por bilhete no Redis, sessão não renovada pela rota, cota por conta em memória e bilhete pedido ao abrir o formulário (DR201, §18.1). Risco que fica: a troca do bilhete recusado (403) acontece junto do envio.
- **IP real atrás de CDN ou proxy** (DR203, DR220): o limite por IP do
  recrutamento e o HMAC das falhas da consulta usam o `$remote_addr` do
  Nginx. Se o VPS ficar atrás de uma CDN, os dois passam a contar o IP da
  CDN; conferir na etapa Deploy e registrar no `deploy/vps/README.md`.
- **Pesquisa anônima com público pequeno**: com poucas respostas, o
  resultado agregado já identifica (o PHP mostra a qualquer `surveys.view`,
  sem mínimo). O app mantém a paridade; um mínimo de respostas para mostrar
  o resultado é decisão do dono.
- **Comunicado para o hospital inteiro**: a notificação e a fila de e-mail
  de um comunicado para todos rodam no pedido, em lote (DR208). Medir na
  etapa Integrar com milhares de contas; se passar do tempo do pedido, ir
  para a tarefa (decisão a registrar com a medição). _Medido na etapa
  Integrar (§17.8): 6 002 notificações e 8 991 e-mails em ~3 s; fica no
  pedido._
- **Riscos residuais do canal** (com a XR201–XR209 e a revisão §7.7): (1) o
  binlog e o log lento do MariaDB, se ligados, guardam o INSERT com a hora
  do servidor — conferir na etapa Deploy que o log geral e o lento estão
  desligados e que o binlog, se houver, não sai do servidor; (2) quem tem
  acesso de administrador ao servidor pode ligar log a qualquer momento:
  fora do alcance do app; (3) a quantidade de bilhetes emitidos por hora é
  contada sem quem pediu e some com o prazo (no Redis na especificação; na
  memória do processo desde a revisão 1, §18.1 e §21); (4) o backup leva as
  denúncias em claro (DR218).
- **U4 e o contador**: o app não tem `ALTER` (§8). Num banco em que a
  migração 023 não rodou, a resposta anônima é recusada com 503 (DR207) até
  a migração do PHP ser aplicada; o `checkup` passa a mostrar o aviso.
- **Política de privacidade**: o texto promete 12 meses de guarda dos
  currículos sem rotina que aplique (PDR219, DR215).
- **Kanban sem SortableJS**: o arrastar próprio precisa do teste de teclado
  e de celular (e2e), sem dependência nova (§11).
- **Antes da virada**: o PHP segue atendendo o canal, os comunicados, as
  pesquisas, o recrutamento e o cron de aniversários; os PDR desta parte
  ficam no PHP até a virada (decisão do dono de 24/12/2026) e os de
  anonimato de gravidade média (PDR201, PDR202 e PDR204) estão no topo do
  relatório da etapa.
- **Para o dono**: as decisões DR201–DR220 (§4), na ordem de peso: DR201
  (bilhete), DR204 (administrador global e o canal), DR207 (U4 na mesma
  tabela), DR205 (anonimização), DR219 (tarefa da hora cheia), DR218
  (backup), DR203 (falhas por HMAC), DR213 (páginas próprias), DR212
  (aniversários de hora em hora com marca do dia), DR215 (política), DR216
  (auditoria do CSV) e as demais.

---

## 14. Estado na etapa API (servidor), 25/12/2026

A etapa API entregou o **servidor** de todos os requisitos desta parte; as
telas são da etapa Web. Cada RHC abaixo está feito no servidor (rota,
serviço, rotina ou encaixe), com o teste que o prova.

| Requisitos  | Onde mora                                                                                                                                                                                                                                                                          | Testes                                                                                                                                           |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| RHC1–RHC8   | `modulo.ts` (menu nas posições do manifesto, "Configurações do módulo" também com `birthdays.configure`, `rotasPublicas`, `rotasSemRastro`), `rotasParteC.ts`, `arquivosParteC.ts` (tipos `announcement`, `resume`, `complaint` no download por tipo), `enderecosAntigosParteC.ts` | `rh-tradutor.test.ts` (menu × module.php com os itens da parte c), `porte-rh-superficie.test.ts` (§3.1 × rotas), `rh-parte-c.test.ts` (tradutor) |
| RHC9–RHC25  | `canal.ts`, `rotasCanal.ts` (comissão e bilhete), `rotasCanalSemRastro.ts` (abertura, consulta, resposta), `tarefasParteC.ts` (passo `canal`)                                                                                                                                      | `rh-parte-c-canal.test.ts`                                                                                                                       |
| RHC26–RHC37 | `comunicados.ts`, `rotasComunicados.ts`                                                                                                                                                                                                                                            | `rh-parte-c.test.ts`, `rh-parte-c-funcoes.test.ts` (derivação do texto × PHP)                                                                    |
| RHC38–RHC52 | `pesquisas.ts`, `rotasPesquisas.ts`; a conferência e a normalização das perguntas continuam em `packages/shared/src/rh/perguntas.ts` (reutilizáveis)                                                                                                                               | `rh-parte-c.test.ts` (U4, XR211, XR224), `rh-parte-c-funcoes.test.ts` (JSON das opções × PHP)                                                    |
| RHC53–RHC70 | `recrutamento.ts`, `rotasRecrutamento.ts`, `rotasPublicasRh.ts`                                                                                                                                                                                                                    | `rh-parte-c.test.ts`                                                                                                                             |
| RHC71–RHC77 | `onboarding.ts`, `rotasOnboarding.ts`                                                                                                                                                                                                                                              | `rh-parte-c.test.ts`                                                                                                                             |
| RHC78–RHC81 | `aniversariantes.ts`, `rotasAniversariantes.ts`                                                                                                                                                                                                                                    | `rh-parte-c.test.ts`, `rh-parte-c-funcoes.test.ts` (modo visual, filtro de CSS e expansão × PHP)                                                 |
| RHC82       | `aniversariantes.ts` (`passoAniversarios`), `tarefasParteC.ts`, bloco delimitado no começo da `rh-rotina`                                                                                                                                                                          | `rh-parte-c-aniversarios.test.ts` (cron do PHP × passo do Node em cópias do banco), `rh-parte-c-canal.test.ts`, `rh-rotina.test.ts`              |
| RHC83–RHC84 | `anonimizacaoParteC.ts` (bloco delimitado em `anonimizacao.ts`; a pessoa ganhou o e-mail)                                                                                                                                                                                          | `rh-parte-c.test.ts` (atacante), `usuario-do-banco.test.ts` (anonimização com os privilégios da lista)                                           |
| RHC85       | as rotas acima (auditoria só com id e os `{"old","new"}` de códigos)                                                                                                                                                                                                               | `rh-parte-c.test.ts`, `rh-parte-c-canal.test.ts`                                                                                                 |

**Decisões tomadas na etapa API** (padrão a confirmar pelo dono, onde se
aplica):

- Os textos de DR201 são os do contrato (`bilheteInvalido`, `canalOcupado`),
  já corrigidos no §4.
- O cabeçalho do Nginx com o endereço de origem vale para a **consulta e a
  resposta** (as duas conferem protocolo e chave e contam falhas); §3.3
  corrigido. A etapa Deploy põe o cabeçalho nas duas rotas.
- O passo `canal` **não guarda marcador no Redis** (o contexto das tarefas não
  tem Redis): cada execução olha as últimas 72 horas cheias encerradas e
  confere as notificações já gravadas (título, link e `created_at` = a
  hora) — repetir não duplica. Sem os privilégios de `rh_complaint*` (que
  entram na etapa Deploy, §8), o passo conta `canalSemAcesso` e não derruba a
  rotina.
- As chaves `rh.birthdays.*` são gravadas pela visão
  `unificar_webapp_configuracoes` (o usuário do Node só lê `settings`
  direto); a visão passou a enxergar `rh.birthdays.%`
  (`deploy/vps/mariadb/webapp-visoes.sql`).
- `webapp-privilegios.txt` ganhou as linhas das tabelas desta parte (fora o
  canal), com as colunas do §8; as de `rh_public_submissions`,
  `rh_candidates` e `rh_announcements` foram estendidas.
- Comunicado: a lista de quem gerencia traz os 500 mais novos; o formulário
  aceita até 14 MB (capa 5 + anexo 5 + corpo 2 MB) só nessa rota; a capa é
  servida por `GET /comunicados/:id/capa` (a pasta pública do RH deixa de ser
  servida depois da virada); o link do e-mail usa a raiz antiga
  (`index.php?m=rh&page=my&action=announcement&id=`), que o tradutor leva à
  leitura no portal.
- Pesquisas: o contador da U4 é lido em `information_schema` antes de gravar;
  abaixo de 2^40 + 1 → 503 com o código `CONTADOR_PESQUISAS` no log (só o
  código). A participação repetida numa corrida vira 409 "Você já respondeu
  esta pesquisa.".
- Candidatura: o limite por IP é `RH_CANDIDATURAS_POR_HORA` (3, o
  `public_apply_max_per_hour` do PHP), nova chave do `config.ts`, do
  `.env.example` e do `webapp.env.modelo`. A extensão do currículo segue o
  envio do RH (paridade; o "PDF, DOC, DOCX" é o texto da tela).
- Onboarding: o progresso que não existe dá 404 "Item do checklist nao
  encontrado." (XR215, texto do app sem acento como os do PHP).
- O sanitizador de HTML do porte segue o parser do PHP 8.4 da produção (R82
  do piloto): o diferencial da derivação do texto do comunicado roda contra o
  8.4 (`/opt/php84`) e, no 8.3, só com HTML bem formado.

**Medição (DR208):** despacho de um comunicado para 5 000 funcionários com
conta ativa e e-mail real — 1,5 s no pedido (5 000 notificações num
`notificar` só, em lotes, e 5 000 e-mails na fila), +47 MB de memória. Abaixo
dos 10 s: o despacho fica no pedido.

**Pendências para as próximas etapas:** as telas (Web); o Nginx do canal, do
bilhete e das telas do canal (§3.8), as linhas de `rh_complaint*` em
`webapp-privilegios.txt` e a revisão §7.7 (Deploy); os diferenciais de fluxo
contra o PHP vivo (os gestos de gravar comunicado, pesquisa e vaga nos dois
lados, linha a linha) e o e2e (Integrar/Web).

## 15. Estado na etapa Web (telas), 25/12/2026

A etapa Web entregou **todas as telas** desta parte, com o desenho e o fluxo
do PHP (views lidas e comparadas com o PHP rodando no mesmo banco), no menu do
RH por permissão (RHC3). Cada grupo de requisitos abaixo está feito na web,
com o e2e que o prova (Playwright, build de produção, contas com permissões
diferentes criadas no preparo do e2e).

| Requisitos  | Telas (`apps/web/src/...`)                                                                                                                                                                                                                                                                                                | E2E (`apps/web/e2e/...`)                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| RHC1–RHC8   | `paginas/rh/rotasParteC.tsx` (rotas do shell, de fora do shell e da Administração), `paginas/rh/telasParteC.ts` (o pedaço carregado sob demanda), `menus.ts` (item ativo, bloco delimitado), `paginas/rh/Ficha.tsx` (botão "Checklist de admissão/desligamento", RHC7), `paginas/admin/paineis.tsx` (aba Aniversariantes) | `rh-parte-c-onboarding.spec.ts` (menu por perfil, item marcado, 403), os demais             |
| RHC9–RHC25  | `paginas/rh/canal/Canal.tsx` (abrir, recibo, acompanhar), `canal/semRastro.ts` (cliente sem cookie, sem CSRF, sem referer, sem cache), `canal/Comissao.tsx` (lista e apuração)                                                                                                                                            | `rh-parte-c-canal.spec.ts`                                                                  |
| RHC26–RHC37 | `paginas/rh/comunicados/Comunicados.tsx` (lista, leitura, leitura no portal), `comunicados/FormularioComunicado.tsx` (editor Quill, capa, anexo), `componentes/HtmlSanitizado.tsx`                                                                                                                                        | `rh-parte-c-comunicados.spec.ts` (testes 1–3, 8)                                            |
| RHC38–RHC52 | `paginas/rh/pesquisas/Pesquisas.tsx` (lista, responder, resultados com o `Grafico`), `pesquisas/FormularioPesquisa.tsx`, `componentes/perguntas/Perguntas.tsx` (construtor e formulário de resposta reutilizáveis)                                                                                                        | `rh-parte-c-comunicados.spec.ts` (testes 4–8)                                               |
| RHC53–RHC70 | `paginas/rh/recrutamento/Recrutamento.tsx` (vagas, formulário, kanban com arrastar e "Mover para"), `recrutamento/BancoDeTalentos.tsx`, `paginas/publico/rh/Recrutamento.tsx` (vagas públicas, candidatura, acompanhar e excluir, política de privacidade)                                                                | `rh-parte-c-recrutamento.spec.ts`                                                           |
| RHC71–RHC77 | `paginas/rh/onboarding/Onboarding.tsx` (painel, modelo, atribuir, checklist do funcionário)                                                                                                                                                                                                                               | `rh-parte-c-onboarding.spec.ts`                                                             |
| RHC78–RHC81 | `paginas/rh/aniversariantes/Aniversariantes.tsx` (lista do mês e cartaz A4 no papel), `paginas/admin/rh/Aniversariantes.tsx` (aba Visual e Avançado, prévia por código)                                                                                                                                                   | `rh-parte-c-onboarding.spec.ts`                                                             |
| RHC82–RHC85 | sem tela (rotina, anonimização, auditoria e catálogo são do servidor, §14)                                                                                                                                                                                                                                                | o canal e os comunicados conferem no banco que nada identifica quem denunciou ou leu (§7.7) |

**O que os e2e fazem, com o gesto da pessoa** (27 testes, todos passando):

- **Canal** (6): a funcionária abre a denúncia digitando, anexa um PDF e
  recebe protocolo e chave; nada fica na URL, no `localStorage`, no
  `sessionStorage` nem no cache; os pedidos sem rastro saem sem cookie, sem
  `x-csrf-token` e sem referer; voltar e recarregar mostra o formulário sem o
  recibo; no banco, o anexo vira `anexo.pdf`, a hora é cortada no minuto zero
  e nenhuma auditoria de leitura é gravada. Sem login, a chave errada recusa;
  o protocolo em minúsculas e a chave com espaços valem. A comissão baixa o
  anexo, responde e apura; quem só tem `complaints.view` vê e não apura; o RH
  sem a permissão recebe 403. Celular, teclado e contraste.
- **Comunicados e pesquisas** (8): o comunicado escrito no editor (digitando,
  Enter, Ctrl+B) é publicado para um setor; salvar três vezes sem mudar nada
  não mexe no corpo (RH-36); a funcionária do setor abre pelo sino e a leitura
  conta; a de outro setor recebe "Comunicado indisponível.". A pesquisa
  anônima com os 8 tipos é criada no construtor, respondida (as obrigatórias
  conferidas antes de enviar) e os resultados mostram as estatísticas. XR210 e
  XR211: o item gravado com setor desativado aparece "(inativo)" e o
  `department_id` não muda.
- **Recrutamento** (7): a vaga nasce com as 5 etapas; a candidata abre o link
  público sem entrar, anexa o currículo, espera os 3 s do formulário, copia o
  código e cola no acompanhamento; a mesma pessoa de novo na vaga é recusada;
  o RH arrasta o cartão com o mouse, move pelo teclado ("Mover para"),
  aprova, cancela e confirma a reprovação; o reprovado vai para o banco de
  talentos e o CSV sai com o apóstrofo antes da fórmula (XR218); a candidata
  exclui a candidatura pelo código e ele deixa de valer; nenhuma página
  pública pede nada fora do domínio (XR220); XR212 na vaga do setor
  desativado; 403 de quem não tem `recruitment.view`.
- **Onboarding, aniversariantes e menu** (6): template digitado, atribuição
  (o desligado não aparece, XR221), item marcado com o mouse e outro com a
  barra de espaço, o progresso fica ao recarregar; a ficha leva ao checklist;
  a lista do mês mostra a aniversariante com a idade; o cartaz abre em outra
  aba; na aba da Administração a prévia acompanha o título digitado, o layout
  é salvo, vira o modo avançado e volta ao visual; o menu mostra a cada perfil
  só o que ele alcança e marca o item da tela aberta.
- Todas as telas: sem rolagem horizontal a 390 px, sem erro de console, sem
  recusa de CSP e sem contraste abaixo do mínimo da Aparência
  (`e2e/apoio/contraste.ts`).

**Decisões e correções da etapa Web:**

- **Pedaço sob demanda.** Com as telas desta parte o pacote principal passava
  dos 2 MiB que o service worker aceita guardar (o build falhava). As telas
  internas foram para um pedaço carregado sob demanda (`telasParteC.ts`,
  ~146 KiB); as do canal (abrir e acompanhar) continuam no pacote principal,
  para abrirem sem pedir nada além do necessário (XR208). O principal ficou
  em ~1,89 MiB. Na junção da etapa 6c, somado à parte (b), voltou a passar
  (2 105 450 bytes); as telas de vencimentos, agenda, férias e escalas da
  parte (b) foram para o pedaço `telasParteB.ts` e o principal ficou em
  ~1,96 MiB (porte-rh.md §30).
- **Service worker.** Guarda só o casco (HTML, JS, CSS, ícones e fontes); a
  API é `NetworkOnly` e a navegação para `/api/` não cai no casco, então
  nada do canal, dos downloads ou dos currículos é guardado.
- **Apuração da comissão.** Depois de a comissão responder, a situação passa
  a "Em apuração" no servidor; o formulário de apuração não acompanhava (o PHP
  recarrega a página). O formulário agora é remontado quando a situação, o
  responsável ou o encerramento mudam (`Comissao.tsx`).
- **Opções das perguntas.** A coluna `rh_survey_questions.options` é JSON no
  MariaDB e o driver a entrega já decodificada; a leitura fazia `JSON.parse`
  num objeto e perdia as opções (as perguntas de escolha apareciam sem
  alternativas). `opcoesLidas` (`apps/api/src/modulos/rh/pesquisas.ts`) aceita
  texto ou objeto; o teste de integração novo ("as opções da escolha voltam
  na leitura") falha sem a correção.
- **Item ativo do menu.** `menus.ts` (bloco delimitado da parte c) marca o
  item de cada tela como o `page` do PHP; a leitura do comunicado e a resposta
  da pesquisa pelo portal eram `page=my`: não marcam item do RH.
- **Preparo do e2e** (`e2e/apoio/rhParteC.ts`, chamado em bloco delimitado do
  `e2e/preparar.ts`): contas da funcionária, de outro setor, da comissão, de
  quem só lê o canal e de quem só tem o portal; departamentos (um desativado),
  funcionários fictícios (a aniversariante do dia, o desligado) e os itens
  gravados com o setor desativado; apaga os restos de execuções anteriores e
  o layout do cartaz (`rh.birthdays.*`).
- **Comparação com o PHP.** As telas foram fotografadas lado a lado com o PHP
  no mesmo banco (1280 px, escala 1): comunicados, pesquisas, processos
  seletivos, banco de talentos, onboarding, aniversariantes, vagas públicas e
  acompanhamento da denúncia. O desenho é o mesmo; as diferenças são as já
  previstas (o nome da instituição no lugar de "RH Hospital" nas páginas
  públicas, §2.F; as cores da Aparência no lugar do azul fixo do Bootstrap) e os itens das partes (a)/(b) que
  ainda não estão no menu do app. O PHP pede Bootstrap e ícones a um CDN que
  a máquina de testes não alcança: na captura, esses arquivos vieram das
  cópias locais dos mesmos pacotes.

**Defeitos do PHP achados nesta etapa:** nenhum novo (os do §6 continuam).

**Pendências:**

- **Shell (comum a todos os módulos):** nas telas internas (`/nova`,
  `/:id/editar`, `/atribuir`...) o item do menu fica com a classe `active`, mas
  o `NavLink` com `end` não põe `aria-current="page"` quando o caminho não é o
  do link. Vale para todos os módulos com telas internas; fica para quem
  cuida do `Shell.tsx`.
- **Deploy (§3.8, §8, §7.7):** feito na etapa Deploy (§16): o Nginx das telas
  do canal, das rotas sem rastro e do bilhete; as linhas de `rh_complaint*` em
  `webapp-privilegios.txt`; a revisão de segurança própria do canal no ensaio.
- **Integrar:** os diferenciais de fluxo contra o PHP vivo (gravar
  comunicado, pesquisa e vaga nos dois lados, linha a linha). _Feito na etapa
  Integrar (§17.3)._

---

## 16. Estado na etapa Deploy, 25/12/2026

A etapa Deploy preparou o VPS para a parte (c) **sem ligar nada em
produção**: o executor continua `php`, o timer da `rh-rotina` só liga com
`TAREFAS_NODE=1` (como os outros) e o `/app` só existe onde a seção 20 do
`deploy/vps/README.md` foi seguida (subseção "RH parte (c) no servidor").

| Área           | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Prova                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Banco          | As 16 tabelas da parte (c) no objeto `schema` do Drizzle (`packages/db/src/schema/index.ts`, bloco delimitado) e em `webapp-privilegios.txt` **por coluna**, com origem `drizzle` (antes `sql-opcional`), ao lado das da parte (a). O canal: `rh_complaints` com SELECT das colunas lidas, INSERT só das colunas da abertura e UPDATE só de `status`, `internal_notes`, `response`, `handled_by`, `responded_at` e `closed_at`, **sem DELETE** (RHC84); `rh_complaint_messages` só SELECT e INSERT. As chaves `rh.birthdays.*` passam pela visão `unificar_webapp_configuracoes` (já na etapa API).                 | `usuario-do-banco.test.ts` (estático: toda coluna que o código lê ou grava está na lista; dinâmico: a parte (c) inteira com um usuário só com as linhas do arquivo, e as recusas), `implantacao.test.ts`, `schema-confere*.test.ts`, `porte-rh-superficie.test.ts` (a §8 deste doc, com o canal, × o arquivo); no ensaio, o isolamento recusa apagar denúncia ou mensagem e reescrever relato ou mensagem |
| Nginx          | `unificar-app.conf`, blocos "parte (c)": comunicados até 14 MB; `/app/api/publico/rh/` em 1 MB e a candidatura em 10 MB; a abertura sem rastro até 6 MB com o 413 em JSON da tela (`@unificar_canal_grande`, sem log); a consulta e a resposta com o endereço da conexão num cabeçalho só do canal (`X-Unificar-Canal-Origem`, DR220) e sem os demais cabeçalhos que identificam; o bilhete (`location =`) e as telas (`location ^~ /app/canal/`, só GET/HEAD) fora do `^~ /app/`, sem access log, com `error_log /dev/null` e sem cookie, Referer, navegador nem endereço. Nenhuma CSP do Nginx e nenhum host novo | `implantacao.test.ts` (tetos e textos do 413 amarrados ao código, blocos fora do `/app/`, sem log, sem cabeçalhos do cliente); smoke e ensaio (abaixo)                                                                                                                                                                                                                                                    |
| Node           | `contextos/estatico.ts` (bloco delimitado): `/canal/*` servido por uma rota própria com `logLevel: 'silent'` (o `index.html` com `no-store`; 404 fora de `^[a-z-]{1,40}$`)                                                                                                                                                                                                                                                                                                                                                                                                                                          | `contextos.test.ts` (as duas telas com o shell, `no-store`, sem cookie e sem linha de log no nível `trace`; arquivo, subpasta, maiúscula ou vazio → 404 sem o shell); ensaio: "o log do Node não tem pedido do canal"                                                                                                                                                                                     |
| Service worker | sem mudança no `vite.config.ts` (a API, o sem rastro incluso, é `NetworkOnly`; as telas saem do shell do precache)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `implantacao.test.ts` (config e `dist/sw.js` sem `/canal/` nem sem rastro) e o e2e novo `rh-parte-c-canal-sw.spec.ts` (com o service worker no controle, abrir as duas telas e consultar não acrescenta chave ao cache; nenhuma chave com `/canal/` ou `/api/`)                                                                                                                                           |
| Restauração    | `restaurar.sh` apagava também os bilhetes ainda não gastos (`rh:canal:bilhete:*`); desde a revisão 1 o bilhete não mora no Redis e o reinício do app troca a chave, e o script não apaga mais nada do canal (§18.1, §21)                                                                                                                                                                                                                                                                                                                                                                                            | `implantacao.test.ts`                                                                                                                                                                                                                                                                                                                                                                                     |
| Rotina         | sem mudança de unit nem de timer: a `rh-rotina` (de hora em hora aos 5 minutos, `TimeoutStartSec` de 55 minutos, `GET_LOCK` do núcleo) roda `canal` e `aniversarios` no começo (§3.6). No ensaio, a rodada inteira levou 84–146 ms; os dois passos leem as horas encerradas desde o marcador (consultas por índice: `created_at` das denúncias e `user_id IN (...)` com intervalo em `notifications`, revisão 1) e gravam um aviso por denúncia: cabem na hora e na trava                                                                                                                                           | ensaio, `tarefas` (abaixo); `smoke-test.sh --tarefas` exige o timer da `rh-rotina`; `prazo_da_tarefa`/`esperadas_t` mantidos                                                                                                                                                                                                                                                                              |
| Raiz privada   | nada: `complaints/`, `announcement_files/` e `resumes/` já estavam no `permissoes.sh` (`RH_PRIVADAS`) e nas `ReadWritePaths` da unit; as pastas são do PHP até a etapa 11                                                                                                                                                                                                                                                                                                                                                                                                                                           | ensaio: complemento da unit só com as pastas de órfãos (nem `complaints/` nem as públicas)                                                                                                                                                                                                                                                                                                                |
| Ensaio e smoke | `ensaio-local.sh`: sondas do canal (`testar_canal_rh_parte_c`), passos da parte (c) da `rh-rotina`, recusas do isolamento, `ENSAIO_E2E_ARGS` (repetir só uma parte do e2e) e o `limpar` apaga as chaves do Redis do prefixo da rodada; `smoke-test.sh --app`: o canal fora do access log e os 413 dos três tetos novos; `publicar.filtro`: `/.git` sem a barra (num `git worktree` o `.git` é um arquivo e ia para o portal)                                                                                                                                                                                        | `bash -n`, `shellcheck -x`, ensaio                                                                                                                                                                                                                                                                                                                                                                        |

**Revisão de segurança do canal (§7.7), item por item:**

1. **Access log**: no ensaio, nenhuma linha do bilhete, das telas, da
   abertura, da consulta nem da resposta; e o access log do `webapp-testar`
   inteiro (o canal aberto pelo navegador no e2e e o smoke) sem nenhum
   caminho do canal. O controle (`/app/api/healthz` com o Node fora, com outro
   navegador) aparece.
2. **Error log**: 413 provocados (abertura com 7 MB → 413 com
   `{"erro":"grande",...}`; consulta e resposta com 2 MB → 413) e 502 (Node
   derrubado: bilhete, tela por GET e consulta → 502): nenhuma linha do canal
   no `error_log`; o 502 do controle está lá (o log certo está sendo lido).
3. **Log do Node**: no nível `info` do ensaio, nenhuma linha das rotas do
   canal (só 3 linhas no log da rodada das sondas, nenhuma do canal); no
   teste de integração, o mesmo com o log no nível `trace` (as rotas do canal
   são silenciosas pela rota, não pelo nível).
4. **Redis**, 5. **`AUTO_INCREMENT`** e 6. **horas cheias e `mtime`**: nos
   testes de integração (`rh-parte-c-canal.test.ts`: "§7.7: nada do canal no
   Redis nem no log" e o anexo com o `mtime` na hora cheia); no ensaio, a
   denúncia fictícia aberta na hora cheia anterior foi avisada à comissão pela
   `rh-rotina` (4 avisos, um por membro) e as rodadas seguintes não repetiram.
5. **Backup** (DR218): a receita de proteção do arquivo de backup segue a do
   `deploy/vps/README.md` (seção 15).

**Ensaio** (`ensaio.sh` com roteiro próprio, banco `unificar_rh6c_dep`):

- Rodada inteira (`subir --recriar-banco`, `validar`, `webapp`,
  `webapp-testar`, `tarefas`, `parar`, `limpar`): `validar` sem erro (`nginx
-t` com e sem `/app/`, `php-fpm -t`, `systemd-analyze verify`, exposição
  3.2/2.7, shellcheck sem avisos); smoke `--app` com 327 conferências
  passando; e2e 381 passaram, 11 falharam, 50 pulados, 101 não rodaram (as
  faixas depois da falha). As 11 falhas: 4 envios de arquivo do RH (ficha,
  funcionários, anexo da denúncia, currículo) — as raízes do RH são do PHP
  até a etapa 11 e o Node recebe `EACCES` de propósito (porte-rh.md §16); 7
  da Aparência (os exclusivos) — os privilégios de `brand_themes` e as chaves
  da Aparência na visão entram com a Aparência do app, na etapa 11
  (`webapp-privilegios.txt`, "Aparência"). Nenhuma é desta etapa.
- Segunda rodada (só o e2e da parte c, `ENSAIO_E2E_ARGS="rh-parte-c"`),
  depois de corrigir três sondas do próprio ensaio (o controle saía com o
  navegador marcado do canal; a tela era pedida com POST, que o bloco recusa
  com 403; a denúncia fictícia era gravada na hora do servidor e não no fuso
  da sessão, -03:00): todas as sondas do canal passaram; candidaturas 1–3 →
  201 e a 4ª → 429 com `X-Forwarded-For` forjado, os envios gravados com o
  endereço da conexão; `rh-rotina` com o executor `php` sem canal nem
  aniversários; com o `node`, `canal: 1 denúncia(s), 0 resposta(s), 4
notificação(ões)` e `aniversarios: 1 aniversariante(s), 5 aviso(s)` antes
  da limpeza (mesmo com ela falhando), sem `canalSemAcesso`; journal e
  registro só com contagens. O e2e novo do service worker falhou ali porque
  abria a tela da abertura sem entrar (a abertura pede o bilhete da sessão):
  corrigido (entra como a funcionária) e conferido no `pnpm e2e`.
- Terceira e quarta rodadas (a rodada inteira, com o e2e filtrado por
  `ENSAIO_E2E_ARGS`: `--no-deps --project=rh` e os specs
  `rh-parte-c-canal-sw`, `rh-parte-c-comunicados` e `rh-parte-c-onboarding`):
  `validar` sem erro; os 15 testes passaram atrás do Nginx (o do service
  worker incluso); smoke `--app` com 327 conferências; todas as sondas do canal e do teto por IP passaram;
  `tarefas` igual à segunda rodada (smoke `--tarefas` com 102 conferências,
  `ACCOUNT LOCK` e retorno ao PHP); `limpar` apagou as 34 chaves do Redis do
  prefixo da rodada. Na terceira, o roteiro saiu com 1 só porque a conferência
  do sandbox do Chromium do PDF não achou documento da Intranet (o e2e
  filtrado não cria um): a conferência passa a ser pulada, com aviso, quando
  `ENSAIO_E2E_ARGS` está definido e não há documento (a rodada com o e2e
  inteiro continua conferindo). Na quarta, o roteiro saiu com 0.
- **Observação do ambiente**: a pasta temporária da sessão volta a `0700` a
  cada comando, e o usuário `deploy` do ensaio não a atravessa; em vez de
  mexer nessa permissão, o roteiro roda uma cópia do worktree numa pasta
  temporária atravessável, apagada no fim.

**Decisões desta etapa:**

- **DR221** (§4): os arquivos do app que as telas do canal carregam continuam
  no access log e no log do Node; a lacuna fica registrada para a etapa 11
  (estáticos sem log no Nginx e no Node antes da virada do canal).
- O bilhete e as telas ficam em `location` próprios, ao lado do `^~ /app/` e
  não dentro dele: o bloco comum (com access log e os cabeçalhos do cliente
  repassados) não é herdado, e cada um declara o próprio `access_log off`,
  `error_log /dev/null` e os cabeçalhos apagados.
- A tela do canal é servida pelo Node numa rota própria silenciosa (sem o
  "incoming request" do contexto estático e sem o limite por IP dele, que
  guardaria o endereço no Redis), com os mesmos cabeçalhos do Node que as
  outras telas recebem.

**Pendências:**

- **Etapa 11** (antes da virada do canal): DR221 (estáticos sem log); as
  raízes do RH passam ao Node (envio de anexo, capa e currículo pelo app);
  os privilégios da Aparência (o e2e da Aparência no ensaio).
- **Integrar**: os diferenciais de fluxo contra o PHP vivo (§15). _Feito na
  etapa Integrar (§17.3)._
- **Junção com a parte (b)**: a §8 de `porte-rh.md` ainda diz que o canal
  (`rh_complaint*`) fica fora da lista de privilégios; vale a §8 deste doc
  (esta frente só mexe na §12 de `porte-rh.md`). Ajustar a frase na junção.

## 17. Estado na etapa Integrar, 25/12/2026

A etapa Integrar juntou as quatro etapas da parte (c) e conferiu o conjunto
contra o PHP de verdade, no banco do ambiente de testes e com volume. Nada foi
ligado em produção: o executor continua `php` e o PHP segue atendendo o canal,
os comunicados, as pesquisas, o recrutamento e o cron de aniversários até a
virada (§13).

### 17.1 Rodada limpa

`node_modules` e `dist` apagados, banco de testes recriado
(`scripts/banco-local.php`), `pnpm install --frozen-lockfile --offline`,
`typecheck`, `lint`, `test`, `e2e --workers=2` e `verificar:permkeys`, tudo por
`pesado.sh`, duas vezes:

- **Primeira rodada:** `typecheck` e `lint` acusaram tipos e regras de lint nos
  dois testes novos desta etapa (`rh-fluxos-parte-c.test.ts` e o roteiro); a
  suíte teve uma falha no diferencial de fluxos (§17.7, "Rodada limpa"); o
  `e2e` teve uma falha, `web1-02` de `enfermagem-revisao1.spec.ts` (o aviso
  "Gravando a importação…" não apareceu em 5 s com a tabela travada), e os 41
  casos dos projetos que dependem do `chromium` não rodaram. O caso da
  Enfermagem passa sozinho (8/8 do arquivo) e de novo na segunda rodada; nada
  desta etapa toca a Enfermagem. (Nota da junção da etapa 6c: a causa — a
  trava da importação presa por outra conexão do banco — foi resolvida na
  junção da etapa 6b, commit 473e20f; ver §21.3. O registro fica.)
- **Segunda rodada, depois das correções:** tudo verde. Resultado: §17.9.

### 17.2 Rotina no agendador: diferencial no banco do ambiente de testes

`test/diferencial/rh-parte-c-rotina-semeado.test.ts`: o banco é semeado pelo
`scripts/ambiente-testes.php` e recebe por cima o que só os passos `canal` e
`aniversarios` enxergam — aniversariantes do dia (ativos, um desligado, um
afastado), uma conta da comissão (e uma desativada), denúncias e respostas do
denunciante em horas cheias diferentes (a hora corrente e uma fora da janela de
72 horas) e uma mensagem da comissão. Três cópias do mesmo banco:

- **PHP × Node.** Na cópia do PHP, o que o portal atual faz: o aviso à comissão
  gravado no pedido de abertura e de resposta (`Complaint::notifyCommittee` e
  `::notifyReply`, com a hora cheia do pedido) e o `php cron.php --module=rh`
  de verdade (o `mail()` num sendmail de teste). Na do Node, a `rh-rotina` pelo
  comando compilado, com o executor do Node. Os avisos de aniversariantes saem
  iguais (destinatários, título, mensagem, link e dia) e os da comissão também,
  na **mesma hora cheia** da denúncia ou da resposta — menos o da denúncia da
  hora corrente, que o Node só grava quando a hora acaba (XR203). Nada mais
  muda nas tabelas desta parte nem na fila de e-mail (nenhum dos dois passos
  manda e-mail); a saída e o registro do Node só com contagens. (Junção da
  etapa 6c: a mesma tarefa roda também os passos da parte (b), e o de
  vencimentos enfileira os alertas que o PHP manda pelo `mail()` (XR102). O
  diferencial deixa esses alertas fora do retrato da fila e os confere à parte,
  com os mesmos assuntos dos dois lados.)
- **Executor trocado no meio** (§8.5 do plano): com `cron.executor = php`, a
  tarefa não faz nada e o portal atual avisa (no pedido e no cron); trocado
  para `node`, a tarefa não repete nenhum aviso e não põe nada na fila. Foi
  aqui que apareceu a XRI201 (§17.7): a denúncia cujo pedido atravessa a hora
  cheia era avisada de novo.

O agendador continua o da etapa Deploy (`unificar-tarefa@rh-rotina.timer`, aos
:05 de cada hora, §16), com `canal` e `aniversarios` no começo da rodada.

### 17.3 Fluxos contra o PHP vivo

`test/diferencial/rh-fluxos-parte-c.test.ts` (19 casos): o PHP de verdade
(`php -S` na porta da etapa) e o app (`inject`), com as mesmas pessoas e as
mesmas entradas, no mesmo banco; depois de cada gesto se comparam as linhas
gravadas (menos ids e horários de gravação), a auditoria e o aviso:

- **canal** (4): abrir (a linha sem protocolo nem chave, as horas na hora
  cheia, nenhuma auditoria; o PHP avisa no pedido e o app não, XR203), a
  resposta do denunciante sem login, a mensagem da comissão (menos a hora,
  XR206) e a apuração (a linha, a auditoria `update` de/para e o aviso);
- **comunicados** (2): criar já publicado (a linha, as notificações, a fila de
  e-mail, a auditoria e o aviso) e editar (sem notificar de novo);
- **pesquisas** (4): criar com os 8 tipos (as perguntas, com `options` em JSON
  igual e a ordem), responder identificada, responder anônima (U4: sem conta,
  na data da pesquisa às 00:00, id aleatório abaixo de 2^40) e os resultados
  das linhas gravadas pelo PHP iguais aos das gravadas pelo app;
- **recrutamento** (5): vaga com as 5 etapas, candidatura pública (o
  candidato, o aceite LGPD e a linha de controle por IP), mover, avaliar
  reprovado com nota e a linha do candidato no CSV do banco de talentos;
- **onboarding** (2): modelo com itens; atribuir e marcar;
- **aniversariantes** (2): a auditoria do cartaz e a da passagem ao modo
  avançado.

Das linhas da §7.2, ficaram **sem caso de fluxo** (cobertas por outro teste):
o anexo da denúncia e as recusas da candidatura pública
(`integracao/rh-parte-c-canal.test.ts` e `integracao/rh-parte-c.test.ts`), a
lista do mês e o corpo do cartaz (`diferencial/rh-parte-c-funcoes.test.ts`,
contra o `BirthdayPoster`, e `diferencial/rh-parte-c-aniversarios.test.ts`) e
as chaves `rh.birthdays.*` de salvar e restaurar o visual
(`integracao/rh-parte-c.test.ts`). Os fluxos acharam a XRI202 e a XRI203
(§17.7).

### 17.4 Roteiro dos testadores no ambiente de testes

[`docs/roteiro-rh-parte-c.md`](roteiro-rh-parte-c.md): os casos de
`docs/roteiro-de-testes/rh.md` desta parte reescritos para o app, com os mesmos
códigos (RH-35, RH-36, RH-41, RH-44, RH-48 e a parte das denúncias do RH-47) e
quatro novos da migração (RH-60, pesquisa anônima; RH-61, vaga pública,
candidatura e banco de talentos; RH-62, onboarding; RH-63, a rotina com o canal
e os aniversários). Executado passo a passo por
`apps/web/e2e-ambiente/rh-parte-c.roteiro.ts` (configuração
`playwright.ambiente.config.ts`), só por HTTP, contra o build na porta da
etapa, no banco do ambiente de testes recém-zerado, com a rotina disparada pelo
comando de verdade (`AMBIENTE_COMANDO_ROTINA`).

- **Resultado:** 10 de 10 casos passaram (42 s); o log da API terminou sem
  nenhuma linha de aviso ou erro e sem nome, CPF, e-mail ou texto de denúncia.
- **A "hora seguinte" do RH-63.** O aviso da comissão só sai quando a hora da
  denúncia acaba (XR203). Com `AMBIENTE_ROTINA_HORA_SEGUINTE=1`, o roteiro
  roda o comando depois da virada e confere a contagem (`canal: 1
denúncia(s), 1 resposta(s), …`) e o aviso no sino do `admin`, que abre a
  apuração com "Denunciante anônimo." e nada de quem abriu. No ensaio local, a
  virada foi simulada recuando uma hora as horas cheias da denúncia e da
  resposta no banco do ambiente (no fuso da sessão do app, -03:00); no VPS de
  testes, a TI espera a hora seguinte.
- **XRI204** (§17.7) apareceu no RH-36: a barra do editor dos comunicados sem
  estilo quando era a primeira tela com editor aberta.

### 17.5 Endereços antigos (tradutor)

Os padrões da §3.5 (`enderecosAntigosParteC.ts`, chamado pelo
`enderecosAntigos.ts` do RH num bloco delimitado) ganharam um teste próprio,
`test/unidade/rh-tradutor-parte-c.test.ts` (101 casos): cada linha da tabela da
§3.5 (aniversariantes, cartaz, aba da Administração, recrutamento, banco de
talentos com busca, área e página, páginas públicas, onboarding, comunicados,
pesquisas, denúncias e downloads); os links das notificações e os `Location`
pelo `destinoDoLink` (inclusive o endereço absoluto do mesmo servidor e a
recusa de outro servidor); todo destino bate com uma rota de
`apps/web/src/paginas/rh/rotasParteC.tsx`; e 300 combinações sorteadas de
protocolo, chave e token que nunca aparecem no destino (o acompanhamento da
denúncia e o da candidatura caem na tela de entrada com `exato: false`).

### 17.6 Colunas lidas e gravadas

A §8 foi conferida contra o código no fim desta etapa: as correções desta etapa
não mudaram coluna lida ou gravada (a XRI202 grava `''` em vez de `NULL` na
mesma coluna; a XRI201 e a XRI203 só mudam a consulta e os detalhes da
auditoria). Os GRANT por coluna de `deploy/vps/mariadb/webapp-privilegios.txt`
continuam os da etapa Deploy; o `usuario-do-banco.test.ts` roda a parte (c)
inteira com um usuário que só tem as linhas do arquivo, e o
`porte-rh-superficie.test.ts` confere a §8 contra o arquivo.

### 17.7 Achados e correções desta etapa

Nenhum defeito novo do PHP (nenhum PDR) e nada urgente de segurança, LGPD ou
perda de dados.

- **XRI201 — aviso da comissão repetido na troca do executor.** O PHP grava a
  denúncia e o aviso cada um com a hora cheia do seu instante; o pedido que
  atravessa a hora deixa a denúncia na hora H e o aviso em H+1. O passo
  `canal` procurava o aviso já gravado só na hora da denúncia e avisava de
  novo depois da troca. Agora vale o aviso gravado até a hora cheia seguinte
  inclusive (`canal.ts`). Teste: o executor trocado de
  `rh-parte-c-rotina-semeado.test.ts` (com o pedido que atravessa a hora),
  que falhava com a consulta anterior.
- **XRI202 — descrição vazia do item de onboarding gravada `NULL`.** O PHP
  grava `''` (`OnboardingController.php:71`, `trim` sem `?: null`); o app
  gravava `NULL`. Corrigido em `rotasOnboarding.ts`. Teste: "modelo com itens"
  de `rh-fluxos-parte-c.test.ts`.
- **XRI203 — `"old": null` nos detalhes da auditoria.** O `AuditLog::log` do
  RH só grava `"old"` quando há dados antigos; com `null`, os detalhes são só
  `{"new":…}`. O app gravava `{"old":null,"new":…}` na atribuição do
  onboarding, no cartaz e na passagem ao modo avançado
  (`rotasOnboarding.ts`, `rotasAniversariantes.ts`). Testes: "atribuir e
  marcar" e os dois de "aniversariantes" de `rh-fluxos-parte-c.test.ts`
  (falham com o código anterior).
- **XRI204 — barra do editor dos comunicados sem estilo.** O formulário dos
  comunicados não importava as folhas do editor (`quill.snow.css` e
  `doc-editor.css`, nessa ordem, como o de Documentos); quando os comunicados
  eram a primeira tela com editor aberta, as listas de fonte e de tamanho saíam
  sem "Padrão" e abertas. Corrigido em `FormularioComunicado.tsx`. Teste: o
  primeiro caso de `e2e/rh-parte-c-comunicados.spec.ts` (as listas mostram
  "Padrão", as opções ficam fechadas e o botão da cor do texto aparece), que
  falhava antes.
- **Roteiro (§17.4): nenhum outro defeito do app.** As falhas das primeiras
  execuções eram do roteiro automatizado: o balão da resposta procurado pela
  palavra "Denunciante" (que o próprio texto da resposta tinha), a
  configuração do comando da rotina (faltavam `APP_URL` e um
  `SESSION_SECRET` de 32 caracteres) e a hora cheia calculada no fuso do
  servidor do banco e não no da sessão do app.
- **Rodada limpa (§17.1): uma falha do próprio diferencial de fluxos.** Na
  suíte inteira, "criar com os 8 tipos" achou duas notificações para a mesma
  pesquisa: a consulta pegava qualquer link `page=my…id=N`, e o comunicado de
  mesmo id também casava. Rodando o arquivo de novo, "abrir" do canal achou um
  aviso de denúncia que ninguém deu: outros arquivos deixam no banco de teste
  notificações com links de id fixo (o tradutor usa `…&id=5`), e o id gerado
  coincidiu. Agora a consulta das pesquisas casa só `page=my&action=survey&id=N`
  e as três consultas de notificação de `rh-fluxos-parte-c.test.ts` olham só o
  que veio depois do início do arquivo. Prova: com 140 notificações de ids
  fixos plantadas antes, o arquivo passa; sem o filtro, quatro casos falham.
  Nenhum defeito do app.

### 17.8 Medições

`test/integracao/rh-parte-c-medicoes.test.ts` (só com `MEDIR_RH_PARTE_C=1`),
numa cópia do banco de testes: 9 988 funcionários fictícios (40 departamentos;
9 000 ativos), 6 000 contas, 3 000 comunicados e 60 000 leituras, uma pesquisa
identificada e uma anônima com os 8 tipos de pergunta e 5 000 participantes
cada (40 000 respostas por pesquisa), uma vaga com as 5 etapas e 3 000
candidatos, 10 000 candidatos no banco de talentos, um modelo de onboarding com
20 itens atribuído a 2 000 funcionários (40 000 linhas de progresso) e 2 000
denúncias com 5 100 mensagens. App: `inject` no mesmo processo; 20 pedidos por
medição (5 no CSV e no cartaz), consultas por pedido e o pico de memória de um
pedido (acima do que o processo já usava).

| Medição                                      | p50 / p95 (ms) | Consultas | Pico heap / RSS (MB) | Resposta |
| -------------------------------------------- | -------------- | --------- | -------------------- | -------- |
| Comunicados, lista da gerência               | 30 / 37        | 4         | 2,5 / 0,5            | 187 KB   |
| Comunicados, portal de um funcionário        | 6 / 8          | 7         | 0,7 / 0              | 14 KB    |
| Pesquisas, lista                             | 4 / 5          | 3         | 0,4 / 0              | 1 KB     |
| Pesquisa, resultados (40 000 respostas)      | 226 / 275      | 11        | 2,9 / 0              | 83 KB    |
| Pesquisa anônima, resultados                 | 211 / 251      | 11        | 2,9 / 0,6            | 83 KB    |
| Processo seletivo (kanban, 3 000 candidatos) | 48 / 65        | 5         | 3,7 / 1,0            | 338 KB   |
| Banco de talentos, 1ª página                 | 20 / 28        | 5         | 0,4 / 0              | 3 KB     |
| Banco de talentos, última página (500ª)      | 22 / 28        | 5         | 0,4 / 0              | 3 KB     |
| Banco de talentos, busca + área              | 31 / 53        | 5         | 0,5 / 0              | 3 KB     |
| Banco de talentos, CSV (10 000 linhas)       | 329 / 352      | 25        | 14,6 / 2,4           | 1,1 MB   |
| Onboarding, painel (2 000 funcionários)      | 80 / 92        | 4         | 2,8 / 0,8            | 272 KB   |
| Onboarding, checklist de um funcionário      | 8 / 10         | 4         | 0,4 / 0              | 4 KB     |
| Aniversariantes do mês                       | 8 / 18         | 4         | 1,4 / 0              | 86 KB    |
| Cartaz A4 do mês                             | 18 / 21        | 13        | 5,2 / 1,8            | 191 KB   |
| Denúncias, lista da comissão                 | 7 / 10         | 3         | 0,9 / 0              | 59 KB    |
| Denúncia, apuração                           | 2 / 5          | 4         | 0,4 / 0              | 1 KB     |

- **Despacho de um comunicado para todos** (portal e e-mail, sem
  departamento): 6 002 notificações e 8 991 e-mails enfileirados em 3,0–3,3 s
  dentro do pedido (três rodadas), 9 020 consultas e pico de 17–35 MB de heap.
  As notificações vão em lotes de 500 (13 consultas); a fila de e-mail é uma
  inserção por destinatário (o `enfileirarVarios` do núcleo, como o
  `MailQueue::enqueue` do PHP), cerca de 0,35 ms por e-mail com o
  `innodb_flush_log_at_trx_commit = 1`. Cabe com folga nos 60 s do Nginx; num
  disco mais lento que o desta máquina, o tempo cresce com o de cada
  confirmação no banco. A decisão da §13 (o despacho fica no pedido) se
  mantém; passar a fila a lotes é do núcleo, para todos os módulos.
  _Revisão, rodada 2 (carga2-01, carga2-02):_ esta medição foi feita com
  corpos pequenos e com a fila dentro da transação da marca. Agora a fila
  entra em lotes de 200 linhas fora de transação (`despachoDeEmails.ts`), e
  cada linha leva o corpo sem imagens embutidas, com teto de 24 KiB: um
  comunicado de ~2 MB para 2 000 pessoas responde em menos de 20 s (teste
  `rh-parte-c-revisao2-carga.test.ts`), e a leitura do comunicado não
  espera o despacho (§19.4).
- **Resposta a uma pesquisa anônima** com 5 000 participações: 40 ms e 18
  consultas (o id sorteado abaixo de 2^40, sem colisão).
- **Rotina** (`dist/tarefas.js rh-rotina`, executor do Node) com 300 denúncias
  abertas e 300 respostas do denunciante na hora encerrada e 24 aniversariantes
  do dia: 1,9–2,6 s, pico de 171–173 MB do processo (a base do Node com o
  módulo carregado, como na parte (a), porte-rh.md §17.6); `canal: 300
denúncia(s), 300 resposta(s), 2400 notificação(ões)` (um aviso por membro da
  comissão) e `aniversarios: 24 aniversariante(s), 5 aviso(s)`.
- **Consultas por pedido** constantes em todas as telas (nenhuma consulta por
  linha); o CSV lê em blocos de 500.

### 17.9 Resultado final e estado dos requisitos

Rodada limpa final (§17.1, segunda rodada, 25/12/2026): `node_modules` e
`dist` apagados, bancos de teste e do e2e recriados,
`pnpm install --frozen-lockfile --offline` sem erro, `pnpm typecheck` e
`pnpm lint` (ESLint e Prettier) limpos, `pnpm test` com 218 arquivos e 3 387
casos passando na API (12 arquivos e 69 casos pulados: os que só rodam quando
pedidos, como as medições), 378 no `db`, 668 no `shared`, 82 em `documentos`
e 12 em `diagramas`; `pnpm e2e --workers=2` com 544 casos passando (26,4 min) e
`verificar:permkeys` igual (8 módulos, 248 permissões, 4 painéis).

Estado dos requisitos (RHC1–RHC85): todos **implementados** no servidor (§14)
e nas telas (§15), publicados sem ligar (§16) e conferidos nesta etapa:

| Requisitos  | Estado final                                                                                                                                                               |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RHC1–RHC8   | feito; endereços antigos com teste próprio (§17.5); roteiro RH-47 (as telas do RH recusadas ao funcionário)                                                                |
| RHC9–RHC25  | feito; fluxos do canal contra o PHP (§17.3); aviso da comissão na mesma hora cheia do PHP e sem repetir na troca do executor (XRI201, §17.2); roteiro RH-44, RH-48 e RH-63 |
| RHC26–RHC37 | feito; fluxos de comunicados (§17.3); barra do editor corrigida (XRI204); roteiro RH-36 e RH-41; despacho para 9 000 medido (§17.8)                                        |
| RHC38–RHC52 | feito; fluxos de pesquisas, U4 inclusa (§17.3); resultados com 40 000 respostas em ~0,2 s (§17.8); roteiro RH-60                                                           |
| RHC53–RHC70 | feito; fluxos de vaga, candidatura, kanban e CSV (§17.3); roteiro RH-61                                                                                                    |
| RHC71–RHC77 | feito; descrição vazia do item como no PHP (XRI202) e auditoria da atribuição sem `"old"` (XRI203); roteiro RH-62                                                          |
| RHC78–RHC81 | feito; auditoria do cartaz e do modo avançado sem `"old"` (XRI203); roteiro RH-35                                                                                          |
| RHC82       | feito; diferencial contra o cron do PHP no banco do ambiente de testes (§17.2) e roteiro RH-63                                                                             |
| RHC83–RHC85 | feito; sem mudança nesta etapa na anonimização; a auditoria no formato do `AuditLog::log` do RH (XRI203)                                                                   |

### 17.10 Pendências

- **Etapa 11** (antes da virada do canal): as de §16 (DR221, as raízes do RH
  com o Node, os privilégios da Aparência).
- **Núcleo**: a fila de e-mail em lotes, se o despacho de comunicados para o
  hospital inteiro passar a pesar (§17.8).
- **Parte (d)**: a Minha Área do funcionário (o canal pelo portal e a leitura
  de comunicados e pesquisas, hoje pelo menu do RH e por `/app/canal/denuncia`).
- **Junção com a parte (b)**: a frase da §8 de `porte-rh.md` sobre o canal
  (§16).
- **Diferenciais de função ainda sem harness** (fid1-06, §18.4):
  `Complaint::findByCredentials`, `SurveyController::validateAnswer` e
  `questionsFromPost`, `Survey::stats` em lote com `'0'`,
  `BirthdayPoster::settings`/`save` e `RateLimit::clientIp`.

## 18. Revisão, rodada 1 (correções), 25/12/2026

As 29 constatações confirmadas pela verificação da revisão 1 foram corrigidas
no app e no `deploy/vps/`; cada uma tem teste de regressão que falhou com o
defeito reintroduzido e passa com a correção (os mutantes do servidor e da
publicação rodaram um a um, com o arquivo restaurado depois; as telas, com o
build de antes e o de depois). Arquivos de teste novos:
`apps/api/test/integracao/rh-parte-c-revisao1.test.ts` (servidor),
`apps/web/e2e/rh-parte-c-revisao1.spec.ts` e
`apps/web/e2e/aparencia-rh-parte-c.spec.ts` (telas).

### 18.1 Canal de denúncias

- **seg1-01** (alta) — O bilhete não fica mais no Redis: é assinado (HMAC
  com chave sorteada na subida, em memória) e traz só o balde de 15 min da
  emissão; o gasto vai para um conjunto por balde (`rh:canal:gastos:<balde>`)
  com vencimento **absoluto** alinhado ao fim da validade (`EXPIREAT`),
  nunca um prazo contado do pedido. A rota do bilhete não renova a sessão
  (`config.naoRenovaSessao`): a atividade da sessão não marca o instante do
  pedido. DR201 e §13 corrigidos (abaixo). Teste: revisao1 "seg1-01"
  (nenhuma chave por bilhete, `PEXPIRETIME` múltiplo de 15 min, sessão com
  a mesma atividade); mutantes: rota sem `naoRenovaSessao`, `EXPIRE` relativo,
  bilhete gravado com `SET EX`.
- **seg1-02 / carga1-05** (alta) — Uma conta não esgota mais o teto global:
  cota por conta e por hora (`RH_CANAL_BILHETES_POR_CONTA`, padrão 12) num
  contador em memória do processo, com a conta reduzida a um HMAC com sal
  que troca a cada hora (nada gravado, nada que sobreviva à hora); o teto
  global (`RH_CANAL_BILHETES_POR_HORA`, padrão 500) só conta a partir do
  segundo bilhete de cada conta (o primeiro bilhete de cada pessoa tem
  reserva). A tela pede o bilhete **ao abrir o formulário** e o renova antes
  de vencer (no máximo a cada 10 min), não no envio; um 403 troca o bilhete
  uma vez só. Testes: revisao1 "seg1-02" (cota da conta e reserva do
  global) e e2e `rh-parte-c-revisao1.spec.ts` (bilhete pedido antes do
  envio, um só, primeiro campo do multipart; 403 trocado uma vez). Prova: com
  a tela de antes, o e2e para esperando o bilhete na abertura.
- **seg1-03** (média) — `responded_at`, `closed_at` e `updated_at` da
  denúncia gravados na hora cheia (o `updated_at` sai do `ON UPDATE` com
  valor explícito). **Achado próprio**: a apuração nunca gravava
  `responded_at` (o MariaDB avalia o `SET` da esquerda para a direita e o
  `CASE` lia a conclusão já trocada — o texto desta revisão dizia "o status";
  corrigido na revisão 2, fid2-02, que também registra a divergência, XR241,
  e o defeito do PHP, PDR230); o `CASE` foi para o começo. Teste:
  revisao1 "seg1-03" (a mensagem da comissão conferida sozinha desde a
  correção das correções, §20); diferencial `rh-fluxos-parte-c.test.ts`
  (as datas do app terminam em `:00:00`, XR206).
- **seg1-04** (média) — O anexo é gravado numa área de espera
  (`storage/uploads/rh/complaints/.espera/`) e só a tarefa da hora o recria
  na pasta final (cópia nova, sem o `ctime`/`birthtime` do envio); o
  download procura também na espera. O backup (`restic`) exclui a espera
  (DR218). Testes: `rh-parte-c-canal.test.ts` (o anexo fica na espera até a
  tarefa) e `implantacao.test.ts` (exclusão no `backup.sh`, escrita da
  rotina em `complaints`).
- **seg1-07** (baixa) — A abertura lê o multipart em fluxo e confere o
  bilhete antes de tocar no arquivo (bilhete ruim = 403 sem nada no disco);
  o Nginx tem `limit_req` para a abertura (zona em memória, 10/min por IP,
  rajada 20, recusa 429 em JSON, sem log: o bloco do canal tem
  `error_log /dev/null`). O comentário do topo de `rotasCanalSemRastro.ts`
  foi corrigido. Testes: revisao1 "seg1-07" (pasta sem mudança),
  `implantacao.test.ts` (zona e `limit_req`) e o ensaio do VPS
  (`webapp-testar`: 30 aberturas seguidas, 429 em JSON, nada nos logs).
- **fid1-05** (baixa) — A tarefa da hora manda **um aviso por denúncia por
  hora** (XR231: o PHP mandava um por resposta) e o `canalRespostas` passou a
  contar as mensagens do denunciante (contava as denúncias). Teste: revisao1
  "fid1-05".
- **carga1-03 / carga1-07** (baixa) — O passo `canal` usa o marcador real
  `tarefas.rh-rotina.canal_ate_hora` (em `settings`) e trata todas as horas
  encerradas desde ele (sem a janela fixa de 72 h que perdia avisos);
  repetir não duplica nem recontagem. DR219 corrigido. Teste: revisao1
  "carga1-03/07"; diferenciais `rh-rotina-semeado` e `rh-parte-c-rotina-semeado`.
- **carga1-04** (baixa) — A deduplicação do canal e dos aniversários consulta
  `notifications` por `user_id IN (...)` e por intervalo de `created_at`
  (índice `idx_notif_user`), sem `DATE(created_at)`. §16 e o README
  corrigidos. Teste: revisao1 "carga1-04" (`EXPLAIN`).

### 18.2 Recrutamento, comunicados, pesquisas, onboarding, cartaz

- **seg1-05** (baixa) — A duplicidade (409) só é conferida depois de validar a
  vaga aberta e o currículo, e conta no teto por IP (XR234; PDR228). Teste:
  revisao1 "seg1-05" (vaga encerrada: 404 para os dois e-mails).
- **carga1-01** (baixa) — Limite por IP e duplicidade serializados numa fila
  por processo (XR235; PDR229). Teste: revisao1 "carga1-01" (12 pedidos
  simultâneos: 2 aceitos e 10 recusados; o mesmo e-mail de 6 IPs: 1 aceito).
- **seg1-06** (baixa) — A anonimização da resposta sorteia um id abaixo do
  contador, grava `created_at` no dia de criação da pesquisa às 00:00:00 e
  trunca `completed_at` da participação ao dia (XR236). Teste: revisao1
  "seg1-06" (a junção do atacante não acha nada). Risco que fica: numa
  pesquisa com uma só conta anonimizada, a identificação por eliminação.
- **fid1-01** (média) — As estatísticas contam o texto `"0"` (só o vazio fica
  de fora; a data `"0"` continua fora). Teste: revisao1 "fid1-01".
- **fid1-02 / fid1-03 / fid1-04** (baixa) — O nome `"0"` do modelo de
  onboarding, o título `"0"` do item, da vaga (criar e editar) e o nome
  `"0"` da candidatura deixam de ser tratados como vazios. Testes: revisao1
  "fid1-02", "fid1-03", "fid1-04".
- **carga1-02** (média) — O despacho do comunicado e da pesquisa marca
  `notified_at`/`emailed_at` na mesma transação das notificações e da fila;
  se falhar, o salvamento continua valendo e a resposta traz o aviso "O
  envio dos avisos não terminou e será refeito ao salvar de novo." (XR238,
  DR208). Teste: revisao1 "carga1-02" (gatilho que derruba o `INSERT`).
- **carga1-06** (média) — A prévia do cartaz é uma por pessoa (a nova
  substitui a anterior), com teto de 256 KiB, prazo de 5 min e o `visual`
  limitado a 64 chaves e 16 KB (XR237). Teste: revisao1 "carga1-06".

### 18.3 Telas

- **web1-01** (média) — A faixa do canal usa a cor que o `.bg-dark` do
  portal dá (texto da superfície sobre o texto do tema), não o branco fixo
  do `navbar-dark`. Teste: e2e `aparencia-rh-parte-c.spec.ts` (escuro e
  "seguir o aparelho" com o aparelho escuro, 1280 e 390 px). Antes: 1,24:1.
  _Junção da etapa 6c (revisão da junção, rev6c-01):_ o mesmo teste mede
  também o recibo que a tela mostra depois do envio, nos três modos (claro,
  escuro e automático com o aparelho escuro). O cabeçalho "Denúncia
  registrada" tinha o `.text-success` no mesmo elemento que o `bg-white`, e
  a camada escura do portal (`portal.css`) pula quem tem classe `bg-*`: o
  verde puro ficava a 3,44:1 sobre a superfície do cartão, no escuro e no
  automático. O verde foi para um `<span>` dentro do cabeçalho.
- **web1-02** (média) — Nas públicas: o corpo da página não leva mais o
  `.bg-light` do Bootstrap (no escuro, o `--bs-light` é o fundo do tema
  clareado 22%, e os links soltos na página ficavam sobre esse cinza médio;
  o fundo agora é o do tema, nas públicas e no canal); o título e o
  "Acompanhar Candidatura" da faixa são pretos ou brancos conforme a
  luminância da primária de verdade (cor relativa do CSS, como os selos; o
  `--portal-on-primary` é calculado para a primária da paleta clara e ficava
  a 3,92:1 sobre a primária clareada do escuro); os links do conteúdo
  ("Ver outras vagas", "Ver vagas disponíveis", "Política de Privacidade",
  "acompanhamento da candidatura") seguem a camada de contraste da
  Aparência, com mais peso do texto dentro das caixas `.bg-light` (o
  consentimento); o "Copiar" do link público da vaga (`.rh-link-publico`)
  puxa a primária para o texto (45%). Mesmo teste. Antes: 3,55, 2,77, 3,2,
  3,01 e 4,2:1; na primeira tentativa da correção, sem tirar o `.bg-light`
  do corpo, ainda 3,77, 4,36, 3,92 e 4,2:1 (o teste pegou).
- **web1-03** (média) — Os formulários de comunicado e de pesquisa perguntam
  antes de sair com algo digitado (Voltar e menu pelo bloqueio da
  navegação, recarregar/fechar pelo `beforeunload`, Sair e faixa de sessão
  pelo `registrarAlteracoes`) e não perguntam depois de salvar
  (`useAvisoAoSair` em `parteC.tsx`). Teste: e2e `rh-parte-c-revisao1.spec.ts`.
- **web1-04** (baixa) — As estrelas ficam de 1 a 5 na ordem do DOM, num
  grupo "Nota de 1 a 5"; o destaque vem da classe `.acesa`. Teste: mesmo
  e2e (a seta para a direita sobe a nota).
- **web1-05** (média) — O "Mover para" do kanban põe o foco no cartão na
  coluna nova e anuncia "Candidato movido para <etapa>" numa região viva.
  Teste: `rh-parte-c-recrutamento.spec.ts` (o teste do kanban).

### 18.4 Diferenciais e documento

- **fid1-06** (baixa) — Dos diferenciais da §7.1, o harness
  (`apps/api/test/diferencial/php/rh-parte-c.php`) cobre o corpo do
  comunicado, o cartaz (`buildItemHtml`, `buildCss`, `expandItems`) e as
  opções em JSON. Os demais (`Complaint::findByCredentials`,
  `SurveyController::validateAnswer`/`questionsFromPost`, `Survey::stats` em
  lote com `'0'`, `BirthdayPoster::settings`/`save` e `RateLimit::clientIp`)
  saíram da §7.1 e foram para as pendências (§17.10): a paridade deles está
  coberta hoje pelos fluxos contra o PHP (§17.3) e pela integração, não por
  diferencial de função.
- **fid1-07** (baixa) — Citações corrigidas: RHC65 (`PrivacyController.php:23-55`),
  RHC70 (`:8-17`), PDR214 (`:39`), PDR215 (`:41`,
  `PublicRecruitmentController.php:179` e `track.php:32-34,92`).
- **§8 (colunas e privilégios)** — A tabela acompanha o
  `webapp-privilegios.txt`: o UPDATE de `rh_complaints` ganhou `updated_at`
  (seg1-03), o de `rh_survey_responses` ganhou `id` e `created_at`, e
  `rh_survey_participations` ganhou UPDATE(`completed_at`) (seg1-06). Teste:
  `porte-rh-superficie.test.ts` (a §8 × o arquivo de privilégios).

### 18.5 Divergências novas (XR231–XR239)

| Id    | O PHP                                              | O app                                                                       |
| ----- | -------------------------------------------------- | --------------------------------------------------------------------------- |
| XR231 | um aviso à comissão por resposta do denunciante    | um aviso por denúncia por hora cheia                                        |
| XR232 | sem teto de bilhete                                | cota por conta e hora em memória (HMAC com sal da hora) e teto global       |
| XR233 | anexo gravado direto na pasta final                | anexo na espera, recriado pela tarefa da hora                               |
| XR234 | duplicidade conferida antes da vaga e do currículo | duplicidade depois das validações, contada no teto por IP                   |
| XR235 | limite e duplicidade sem serialização              | fila por processo para o limite e a duplicidade                             |
| XR236 | resposta anonimizada mantém id e hora              | id sorteado abaixo do contador, `created_at` e `completed_at` truncados     |
| XR237 | (sem prévia)                                       | prévia do cartaz uma por pessoa, 256 KiB, 5 min                             |
| XR238 | marca do despacho antes do envio                   | marca na mesma transação; falha vira aviso e o próximo salvar refaz         |
| XR239 | corpo das públicas e do canal com `bg-light`       | fundo do tema (`--portal-body-bg`); no claro, `#f4f6f9` em vez de `#f8f9fa` |

### 18.6 Estado final dos requisitos afetados

RHC9–RHC25 (canal), RHC38–RHC52 (pesquisas), RHC53–RHC70 (recrutamento),
RHC71–RHC77 (onboarding), RHC26–RHC37 (comunicados) e RHC78–RHC82 (cartaz e
rotina): **feitos**, com as correções acima e os testes citados. Fica para a
etapa 11 (sem mudança): o Node do VPS ainda não escreve em `complaints/`
até a troca das raízes (DR221); até lá o passo do canal registra
`canalAnexosSemAcesso` e o anexo continua na espera (o download o acha lá).

## 19. Revisão, rodada 2 (correções), 26/12/2026

As 21 constatações confirmadas pela verificação da revisão 2 foram corrigidas
no app e no `deploy/vps/`. Cada uma tem teste de regressão que falhou com o
defeito reintroduzido e passa com a correção: os mutantes do servidor, um a
um, com o arquivo restaurado depois; os das telas, num lote só (as oito
correções da web desfeitas juntas, build de produção do mutante, os testes
novos rodados e cada um falhando pelo motivo dele), com o build refeito
depois. Arquivos de teste novos:

- `apps/api/test/integracao/rh-parte-c-revisao2-canal.test.ts` (canal);
- `apps/api/test/integracao/rh-parte-c-revisao2.test.ts` (anonimização);
- `apps/api/test/integracao/rh-parte-c-revisao2-carga.test.ts` (carga, numa
  cópia do banco de testes);
- `apps/api/test/diferencial/rh-parte-c-revisao2.test.ts` (contra o PHP);
- `apps/web/e2e/rh-parte-c-revisao2.spec.ts` e
  `apps/web/e2e/aparencia-rh-parte-c-revisao2.spec.ts` (telas).

### 19.1 Canal de denúncias

- **seg2-01** (média) — O envio sem rastro não toca mais o Redis. Os
  bilhetes gastos ficam num conjunto por balde **na memória do processo**
  (`GastosDosBilhetes` em `canal.ts`), descartado quando o balde sai da
  validade. Antes, o `SADD` do envio em `rh:canal:gastos:<balde>` zerava o
  `OBJECT IDLETIME` da chave, e quem lia o Redis tirava dali o segundo
  exato da denúncia (e, pelo `SCARD`, quantas houve no balde). A chave que
  assina os bilhetes já era da memória, então reiniciar invalida os não
  gastos de qualquer jeito. Mais duas camadas:
  - o Redis do deploy desliga `OBJECT` e `MONITOR` (`rename-command`), e o
    ensaio confere;
  - na tela, quando o bilhete é pedido na hora (primeira abertura, bilhete
    vencido ou recusado), o envio espera um intervalo sorteado de 15 a 45 s
    (`ESPERA_DESCOLADA_MS`) com "Preparando o envio protegido…", para que o
    pedido autenticado e o POST sem rastro não saiam no mesmo segundo.

  Testes:
  - revisao2-canal "seg2-01": nenhuma chave nasce nem tem o `IDLETIME`
    zerado no segundo do envio; o mesmo bilhete não vale duas vezes; o balde
    vencido é descartado;
  - `implantacao.test.ts`: `rename-command` no `unificar.conf`;
  - e2e revisao2 "seg2-01", com o relógio da página controlado: nada sai
    antes de 10 s, a denúncia sai depois de 50 s, um POST só;
  - e2e revisao1 "seg1-02": o 403 trocado uma vez, ajustado para a espera.

  Mutantes: o `SADD` de volta (2 falhas: `IDLETIME` e "só falhas") e a
  espera de 0 a 1 ms (o e2e não acha o "Preparando").

- **seg2-02** (baixa) — Dois relógios prendiam a resposta do denunciante
  entre duas mensagens da comissão.
  - O id: as mensagens não usam mais o `AUTO_INCREMENT` global. O id é um
    passeio sorteado **por denúncia** (`proximoIdDaMensagem`): a primeira
    mensagem ganha um número sorteado em [2^30, 2^30 + 2^29) e cada
    seguinte, o maior id da própria denúncia mais um passo sorteado de 1 a
    2^16. A colisão com outra denúncia é sorteada de novo, até 8 vezes. A
    ordem dentro da conversa continua a do PHP, que ordena por id (XR240).
  - O log: as rotas da comissão (lista, denúncia, apuração, mensagem)
    ficaram em `logLevel: 'silent'` no Node e fora do access log e do error
    log no Nginx (`location /app/api/rh/denuncias`, com o 502/504 num
    `@unificar_comissao_fora` também sem log), como o deploy do PHP faz com
    as telas da comissão. A auditoria da apuração continua.
  - O privilégio: o INSERT de `rh_complaint_messages` ganhou a coluna `id`.

  Testes: revisao2-canal "seg2-02" (mensagens intercaladas de duas
  denúncias: o id cresce em cada conversa e não segue a ordem global; o
  passeio; as rotas da comissão não escrevem nada no log) e
  `implantacao.test.ts` (o `location` sem log). No ensaio do VPS, o
  `testar_canal_rh_parte_c` pede a lista e uma mensagem sem sessão válida
  (401/403) e com o Node parado (503) e confere que nenhum dos pedidos
  chegou ao access log nem ao error log. Mutantes: o `AUTO_INCREMENT` de
  volta e o `logLevel` tirado da rota da mensagem, uma falha cada.

- **seg2-03** (baixa) — O sal do HMAC do endereço saiu do Redis e fica na
  memória do processo (`SaisDoPeriodo`), descartado no período seguinte. O
  Redis do canal só tem o contador `rh:canal:falhas:<hmac>`, e o HMAC
  ninguém refaz sem o sal. Reiniciar zera os contadores, mas a janela já é
  de 15 min. DR203 corrigido. Teste: revisao2-canal "seg2-03": depois de
  uma consulta errada, a única chave do canal é o contador, com um número.
  Mutante: o sal de volta ao Redis (1 falha).
- **fid2-02** (média) — A RHC19 atribuía ao PHP um `responded_at` que ele
  não grava. No `ComplaintController::update`, o `SET` atribui
  `response = ?` antes do `CASE`; o MariaDB avalia da esquerda para a
  direita, e o `CASE` compara a conclusão postada com a já trocada
  (PDR230). O app mantém a correção da rodada 1, agora registrada como
  divergência (XR241):
  - `responded_at` = a hora cheia quando a conclusão **gravada** muda;
  - a comparação é binária (`BINARY`), então só a caixa diferente também
    conta;
  - o "0" vira NULL antes de comparar (fid2-03).

  A §18.1 (seg1-03) dizia "o CASE lia o status já trocado": o que ele lê é
  a **conclusão** já trocada (corrigido abaixo). O efeito visível é o selo
  "aguardando" da lista da comissão (RHC17), que no app some quando só a
  conclusão é salva e no PHP continua. Testes:
  - diferencial revisao2 "fid2-02": a mesma apuração nos dois lados, sem
    mensagem anterior; no PHP o `responded_at` fica NULL, no app a hora
    cheia;
  - revisao2-canal "fid2-02": mudar só a caixa também grava.

  Mutante: sem `BINARY` (1 falha). O diferencial `rh-fluxos-parte-c`
  continua conferindo só o caso em que a mensagem da comissão (RHC20) já
  tinha preenchido a data dos dois lados.

- **fid2-03 (apuração)** (baixa) — Notas internas e conclusão "0" viram
  NULL, como o `?: null` do PHP (`textoOuNulo`). O "0" deixa de contar como
  conclusão nova. Testes: revisao2-canal "fid2-03" e diferencial revisao2
  ("0" nas notas e na conclusão: NULL nos dois lados; o PHP ainda grava
  `responded_at` pelo mesmo `CASE`, o app não). Mutante: o "0" gravado
  (1 falha).

### 19.2 Anonimização

- **seg2-04** (média) — A anonimização do funcionário passou a limpar mais
  duas tabelas, na mesma transação (`anonimizacaoParteC.ts`):
  - **notifications**: os avisos de aniversário com o nome da pessoa
    ("Hoje fazem aniversário: ...") são apagados. A comparação ignora caixa
    e acento e aceita o aviso cortado com "…" (`avisoTrazONome`). Avisos de
    outro assunto não são tocados;
  - **mail_queue**: as mensagens endereçadas ao e-mail do funcionário ou da
    conta vinculada saem da fila. O usuário do banco do Node não tem
    DELETE direto em `mail_queue` (garantia do núcleo), então a mensagem
    passa a `failed` com `error_code = 'ANONIMIZADO'` (o UPDATE de estado
    que ele já tinha) e é apagada pela visão nova
    `unificar_webapp_fila_anonimizada`, que só enxerga as marcadas assim.
    Nos testes, sem as visões, apaga pela tabela. Uma mensagem que já
    estivesse saindo pelo SMTP ainda pode chegar.

  O PHP não limpa nenhuma das duas (`H/Lgpd.php`). DR205 e RHC83 ampliados
  (abaixo); §8 com a visão. Testes:
  - revisao2 "seg2-04": `avisoTrazONome` (lista inteira, caixa e acento,
    aviso cortado, outro assunto) e o atacante, que não acha nome nem
    endereço em `notifications` nem em `mail_queue`;
  - `usuario-do-banco.test.ts` (a anonimização da parte c com o usuário do
    arquivo de privilégios, pela visão).

  Mutantes: o limpador tirado (o atacante acha 6 linhas) e o alvo fixo
  `mail_queue` (a anonimização dá 500: DELETE negado).

### 19.3 Fidelidade

- **fid2-01** (média) — As estatísticas de escolha e múltipla agrupam pelo
  **byte** (`GROUP BY CAST(r.answer AS BINARY)`), como a chave de array do
  `Survey::stats`. Antes, a collation `utf8mb4_unicode_ci` fundia "Avó" e
  "Avô", "Manha" e "Manhã" e o espaço no fim. A opção renomeada e os
  "outros" saem na ordem do PHP (XR242). Teste: diferencial revisao2
  "fid2-01" (o mesmo conjunto de respostas contado nos dois lados).
  Mutante: o agrupamento sem o `CAST` (as contagens se fundem).
- **fid2-03 (resumo e apoio)** (baixa) — O resumo do comunicado "0" e o
  texto de apoio da pergunta "0" viram NULL, como o `?: null` do PHP
  (`rotasComunicados.ts` e `packages/shared/src/rh/perguntas.ts`). Testes:
  diferencial revisao2 "fid2-03" (o mesmo formulário postado nos dois
  lados). Mutantes: o "0" gravado em cada um (1 falha cada).
- **fid2-04** (baixa) — CSV do banco de talentos (RHC69): a Área vazia sai
  vazia, e só a NULL sai "-"; a Vaga Original sem vaga sai "-". O "-" é um
  marcador do app e não passa mais pela neutralização de fórmulas, que
  continua valendo para os valores do banco (XR218). Teste: diferencial
  revisao2 "fid2-04". Mutante: o `''` de volta a "-" (a linha difere).
- **fid2-05** (baixa) — A idade da lista de aniversariantes é
  `ano − ano do nascimento`, sem o `Math.max(0, …)`: num ano anterior ao
  nascimento sai negativa, como no PHP e no cartaz do app (RHC78). Teste:
  diferencial revisao2 "fid2-05". Mutante: o `Math.max` de volta (0 em vez
  de −5).
- **fid2-06** (baixa) — O tradutor leva o `pdf` do cartaz
  (`page=birthdays&action=print...&pdf=1` → `.../cartaz?...&pdf=1`) com o
  `naoVazioPhp`, como os da Intranet, de Documentos e do Planejamento. A
  tela já imprimia sozinha com `pdf=1`. Teste: `rh-tradutor-parte-c.test.ts`
  (casos `pdf=1` e `pdf=sim`). Mutante: o tradutor sem o `pdf` (os dois
  casos falham).

### 19.4 Carga

- **carga2-01** (alta) — O despacho dos e-mails do comunicado e da pesquisa
  foi para um módulo próprio, `despachoDeEmails.ts`:
  - a marca `emailed_at` é tomada sozinha, num `UPDATE ... WHERE emailed_at
IS NULL` confirmado na hora; de dois pedidos ao mesmo tempo, só um
    despacha;
  - as linhas da fila entram **depois**, fora de transação, em INSERTs de
    200 linhas (`EMAILS_POR_INSERT`). A linha do comunicado não fica mais
    presa: antes, a leitura de quem abria o comunicado (o INSERT em
    `rh_announcement_reads`, que confere a chave estrangeira) esperava o
    despacho inteiro, e cada leitor preso tomava uma conexão do pool;
  - uma falha no meio devolve a marca (`emailed_at = NULL`), e o próximo
    salvamento manda só a quem ainda não está na fila daquele item (pelo
    `ref_type`/`ref_id`), sem repetir. Se o processo morre no meio, a marca
    fica e o resto não sai (XR243; DR208).

  Testes: revisao2-carga "carga2-01":
  - durante 300 e-mails atrasados de propósito por um gatilho, a leitura do
    comunicado e um pedido sem relação terminam em menos de 1 s;
  - com uma falha no segundo lote, a marca volta, e salvar de novo manda só
    a quem faltou.

  Mutante: a transação única de volta. A leitura levou 2,5 s, e a marca não
  voltou.

- **carga2-02** (alta) — O corpo do e-mail é montado uma vez, sem as
  imagens embutidas (`<img src="data:...">`), com teto de 24 KiB
  (`LIMITES_RH_PARTE_C.bytesCorpoEmail`). Acima do teto vai só o aviso "O
  texto completo deste comunicado está no portal do funcionário." (na
  pesquisa, "A descrição completa desta pesquisa está no portal do
  funcionário."), com o botão da casca. O portal continua mostrando o
  corpo inteiro (XR244; o PHP copia o corpo inteiro em cada linha,
  PDR233). Testes: revisao2-carga "carga2-02":
  - a imagem sai e o texto fica; acima do teto, o aviso;
  - publicar um comunicado de ~2 MB para 2 000 pessoas responde 201 em
    menos de 20 s, com 2 000 linhas na fila, nenhuma com imagem e todas
    abaixo do teto.

  Mutantes: sem tirar a imagem e sem o teto. Os dois testes falham, e o
  pedido levou 3,7 s com linhas de 59 KB.

- **carga2-03** (alta) — A lista de comunicados não lê mais `body` nem
  `body_html`: as colunas da lista (`COLUNAS_LISTA`) trazem só
  `LEFT(body, 301)` para o trecho do PHP (300 caracteres e "…"). A leitura
  e o formulário continuam lendo o corpo de um comunicado. Teste:
  revisao2-carga "carga2-03": com 200 comunicados de ~1 MB, 10 listas ao
  mesmo tempo usam menos de 150 MB a mais de memória, e o trecho é o do
  PHP. Prova: com o mesmo teto de memória do teste (1 536 MB), o mutante
  derruba o processo por falta de memória, e a correção passa.
- **carga2-04** (alta) — O cartaz mede as fotos antes de lê-las
  (`conferirFotosDoCartaz`). O tamanho embutido de cada foto (base64, 4/3
  do arquivo mais a etiqueta, vezes as vezes que o modelo usa `{{foto}}`)
  sai do `stat` do arquivo, e acima do teto do papel o cartaz é recusado
  com o 422 de sempre ("papelGrandeDemais") sem ler nenhuma foto. A foto
  só é lida se o modelo a usa (XR229 continua). Teste: revisao2-carga
  "carga2-04": 750 aniversariantes com foto de 5 MB dão 422 em menos de
  5 s, com menos de 100 MB a mais. Prova: com o mesmo teto (1 024 MB), o
  mutante morre por falta de memória.

### 19.5 Telas

- **web2-01** (média) — O balão das mensagens da comissão (acompanhamento e
  apuração) usa a classe própria `.rh-balao-da-comissao`
  (`rh-parte-c.css`): 10% da primária sobre o fundo do tema (`color-mix`,
  com `rgba` de reserva) e o texto do tema. Antes, o `.bg-primary` do
  portal (com `!important`) anulava o `bg-opacity-10` do Bootstrap e o
  balão saía sólido: cabeçalho a 1,1:1 no claro, 1,85:1 no escuro, corpo a
  3,92:1 no escuro. O PHP tem o mesmo defeito na tela da comissão
  (PDR232).
- **web2-02** (baixa) — "Encerrar" dos resultados da pesquisa:
  `btn-outline-secondary`, que a camada de contraste da Aparência cobre.
  O `btn-outline-dark` do PHP ficava a 1,16:1 no escuro (PDR231).
- **web2-03** (baixa) — Barra do papel A4 (`.intra-toolbar`, do núcleo, a
  mesma da Intranet, de Documentos e do Planejamento): título, links e
  botões em preto ou branco conforme a luminância da primária de verdade
  (cor relativa do CSS, num bloco `@supports` próprio em `telas.css`).
  Antes, no escuro, o título ficava a 3,92:1 e "Imprimir / Salvar em PDF" e
  "Voltar" a 2,99:1; no claro a barra continua branca.

  Teste de web2-01/02/03: e2e `aparencia-rh-parte-c-revisao2.spec.ts`
  (claro e escuro), que mede o contraste de cada texto em quatro telas:
  - o acompanhamento consultado com uma mensagem da comissão;
  - a apuração;
  - os resultados da pesquisa;
  - a barra do cartaz.

  Mutante (as três desfeitas): 2 textos abaixo de 4,5:1 no claro e 8 no
  escuro, com os números acima.

- **web2-04** (média) — Quem sai do formulário do comunicado no meio de um
  envio lento cancela o envio. `useEnvioComProgresso` (`parteC.tsx`)
  aborta o pedido ao desmontar a tela. O formulário só marca limpo, avisa
  e volta à lista com a tela aberta (`viva`). Antes, o aviso "Há
  alterações não salvas" deixava sair, o comunicado era gravado e
  publicado mesmo assim, e a pessoa era trazida de volta à lista uns 14 s
  depois. Teste: e2e revisao2 "web2-04": anexo de 1 MB a 60 KiB/s; sair
  pelo menu e aceitar o aviso; o pedido é abortado em até 8 s; depois de
  18 s a tela continua onde a pessoa foi, e nada foi gravado. Mutante: sem
  o `abort` e sem o `viva`, nenhum pedido é abortado.
- **web2-05** (baixa) — Os três envios com arquivo mostram o progresso e o
  "Cancelar envio" (`BarraDeEnvioC`):
  - o comunicado (capa e anexo) e a candidatura (currículo) mostram a
    porcentagem, pelo `XMLHttpRequest` do `api.formulario`;
  - a denúncia com anexo mostra a barra animada, sem porcentagem. O canal
    continua enviando por `fetch` com `credentials: 'omit'`, porque o
    `XMLHttpRequest` manda o cookie da sessão em pedido da mesma origem, e
    o envio sem rastro não pode levá-lo (XR245); o `fetch` não informa o
    progresso da subida.

  Cancelar mostra "Envio cancelado." e mais um aviso: na denúncia, que se a
  barra já tinha chegado ao fim a denúncia pode ter sido registrada; no
  comunicado, que se a barra já tinha chegado ao fim é preciso conferir a
  lista antes de enviar de novo. O formulário fica preenchido. Testes: e2e
  revisao2 "web2-05", três casos (barra visível, porcentagem acima de zero
  ou sem `aria-valuenow`, cancelar, a mensagem, nada no banco). Mutante: a
  barra que não aparece; os três falham.

  Os testes mantêm a rede lenta do DevTools até o fim. Com o Chromium, se
  a rede volta ao normal logo depois de um `abort`, o pedido cancelado
  termina de subir e o servidor o grava. É um artefato da simulação: com a
  rede lenta mantida, nada é gravado nem 22 s depois.

- **web2-06** (baixa) — Os grupos de opções da pesquisa (estrelas, escala,
  sim/não) levam o nome da pergunta (`aria-labelledby` para o `legend`);
  as estrelas continuam com "Nota de 1 a 5" (num texto só para leitor de
  tela, junto do nome). Teste: e2e revisao2 "web2-06" (cada
  `radiogroup` achado pelo texto da pergunta). Mutante: sem o
  `aria-labelledby`, nenhum grupo é achado.
- **web2-07** (baixa) — A chave da denúncia (32 caracteres) e o código da
  candidatura (64) aparecem inteiros a 390 px: o campo de leitura virou um
  `textarea` só leitura com `.rh-codigo-recibo` (monoespaçada, quebra em
  qualquer ponto, altura do conteúdo). "Copiar" e a seleção ao tocar
  continuam. Teste: e2e revisao2 "web2-07": a 390 px, a largura e a altura
  do conteúdo cabem no campo, nos dois recibos. Mutante: o `input` de
  volta, com conteúdo de 384 px num campo de 300.

### 19.6 Divergências novas (XR240–XR245)

| Id    | O PHP                                                         | O app                                                                                 |
| ----- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| XR240 | id das mensagens do canal pelo `AUTO_INCREMENT` global        | id sorteado por denúncia (passeio crescente dentro da conversa)                       |
| XR241 | `responded_at` da apuração quase nunca gravado (PDR230)       | a hora cheia quando a conclusão gravada muda (comparação binária)                     |
| XR242 | estatísticas de escolha pela string exata (chave de array)    | a mesma contagem, agrupada pelos bytes no banco                                       |
| XR243 | e-mails do despacho um a um, a marca antes                    | marca tomada sozinha, fila em lotes fora de transação; falha devolve a marca          |
| XR244 | o corpo inteiro (com imagens embutidas) em cada linha da fila | corpo sem imagens embutidas, com teto de 24 KiB; acima, o aviso de que está no portal |
| XR245 | envio de página inteira (o navegador mostra o progresso)      | barra e "Cancelar envio"; no canal, sem porcentagem (o `fetch` não manda cookie)      |

### 19.7 Defeitos do PHP achados nesta rodada

PDR230 a PDR233, na §6: o `responded_at` da apuração, o "Encerrar" no tema
escuro, o balão da comissão e o corpo do comunicado copiado inteiro por
destinatário. A lente de segurança não achou defeito novo do PHP.

### 19.8 Estado final dos requisitos afetados

- **Feitos**, com as correções acima e os testes citados:
  - RHC9–RHC25 (canal: bilhete, envio, apuração, mensagens, consulta);
  - RHC26–RHC37 (comunicados: despacho, lista, formulário);
  - RHC38–RHC52 (pesquisas: estatísticas, apoio, grupos de opções);
  - RHC53–RHC70 (recrutamento: CSV do banco de talentos, recibo,
    progresso);
  - RHC78–RHC82 (aniversariantes: idade, cartaz, tradutor);
  - RHC83 (anonimização: avisos e fila).
- O RHC19 continua divergente do PHP de propósito (XR241).
- **Fica para a etapa 11**, como na rodada 1: DR221 (o Node do VPS ainda
  não escreve em `complaints/` e os arquivos do app ainda entram no log).
- **Risco que fica (seg2-04)**: uma mensagem da fila que já estava saindo
  pelo SMTP no instante da anonimização ainda pode chegar.

## 20. Revisão: correção das correções, 26/12/2026

A verificação independente das correções das rodadas 1 e 2 achou um item:
uma correção que funciona, mas cujo teste não pega a volta do defeito. Foi
corrigido com teste novo, provado com o defeito reintroduzido (mutantes em
`canal.ts`, um a um, com o arquivo restaurado depois).

- **seg1-03** (média) — O teste da correção só olhava o caminho da apuração:
  o caso "seg1-03: a apuração concluída…" posta uma mensagem da comissão e
  depois salva uma apuração concluída, e o `UPDATE` de `salvarApuracao`
  regrava `responded_at` e `updated_at` com a hora cheia, apagando o que a
  mensagem tinha gravado. As duas escritas da mensagem —
  `gravarMensagem` (`responded_at` e `updated_at`) e `mensagemDaComissao`
  (`status` `em_apuracao` e `updated_at`, só na denúncia `nova`) — não eram
  observadas sozinhas: com `NOW()` no lugar da hora cheia em qualquer uma
  delas, os 70 testes dos cinco arquivos do canal continuavam verdes, e a
  resposta da comissão voltava a gravar o segundo exato (contra a XR206: as
  datas do canal só com a hora cheia). O código já estava certo; faltava o
  teste.

  Teste novo: revisao1 "seg1-03: a mensagem da comissão, sozinha, grava
  responded_at e updated_at na hora cheia (denúncia nova e já em apuração)",
  antes do caso da apuração e sem nenhuma apuração no meio:

  1. na denúncia `nova`, com `updated_at` recuado para uma hora cheia de duas
     horas antes, a mensagem da comissão deixa `status = 'em_apuracao'`, o
     responsável, e `responded_at` e `updated_at` iguais à hora cheia
     corrente do banco (terminando em `:00:00`);
  2. já em apuração, com `responded_at` e `updated_at` recuados do mesmo
     jeito, uma segunda mensagem os traz de volta à hora cheia corrente (só
     `gravarMensagem` escreve: o `UPDATE` de `mensagemDaComissao` exige
     `nova`).

  O recuo garante que o que se lê depois veio da escrita da mensagem (e
  pega também a escrita que some ou que deixa o `ON UPDATE` do banco gravar
  o segundo exato). O caso espera o primeiro segundo da hora passar pelo
  relógio do banco (`foraDoPrimeiroSegundo`), porque ali `NOW()` já termina
  em `:00:00` e um mutante passaria por acaso.

  Prova, cada mutante falhando no caso novo (filtro `seg1-03` do revisao1):

  | Mutante | Em `canal.ts`                                                          | Falha em |
  | ------- | ---------------------------------------------------------------------- | -------- |
  | A       | `gravarMensagem`: `responded_at = NOW(), updated_at = NOW()`           | passo 1  |
  | A1      | `gravarMensagem`: só `responded_at = NOW()`                            | passo 1  |
  | A2      | `gravarMensagem`: só `updated_at = NOW()`                              | passo 2  |
  | A3      | `gravarMensagem`: sem `updated_at` (o `ON UPDATE` grava o segundo)     | passo 2  |
  | B       | `mensagemDaComissao`: `updated_at = NOW()`                             | passo 1  |
  | B1      | `mensagemDaComissao`: sem `updated_at` (o `ON UPDATE` grava o segundo) | passo 1  |

  Com os mutantes A e B, os cinco arquivos do canal (`rh-parte-c-revisao1`,
  `rh-parte-c-revisao2-canal`, `rh-parte-c-canal`, `rh-parte-c-revisao2` e
  `rh-parte-c`) dão "1 failed | 70 passed (71)"; com o código restaurado,
  "71 passed (71)".

Nenhuma divergência, decisão ou defeito do PHP novo nesta revisão; os
requisitos afetados (RHC19, RHC20) continuam como na §19.8.

Rodada completa (pela trava de comandos pesados, banco de teste recriado
antes do `test` e do `e2e`): `typecheck`, `lint` e `verificar:permkeys`
sem erro; `test` com 223 arquivos e 3436 testes passando na API (12
arquivos e 69 testes pulados, como antes); `e2e` com 518 passando e 1
falha, o `enfermagem-revisao1` "web1-02" (a importação termina antes de a
tela mostrar "Gravando a importação…" com a máquina carregada; o mesmo da
rodada 2), que passa sozinho (8 de 8); a falha impediu 41 testes das
faixas seguintes, rodados depois em separado: `chromium-sozinho` 34 de 34,
`exclusivos-marcados` 7 de 7, `modulo-desligado` sem teste fora dos
exclusivos; `verificar.php` com os 7 alvos idênticos ao golden. O deploy
não mudou (sem ensaio).

---

## 21. Conferência final, 26/12/2026

### 21.1 O que foi conferido

O PHP lido na §1.1 contra os requisitos RHC1–RHC85, o código, os testes e
os documentos, com os itens de fechamento da §5 do plano
([`migracao-total.md`](migracao-total.md), §5):

- **tradutor**: os endereços antigos da parte (c) (§3.5, XR225) com teste
  (`rh-tradutor-parte-c.test.ts` e as linhas novas do diferencial
  `rh-tradutor`), §17.5;
- **roteiro dos testadores**: os casos RH-35, RH-36, RH-41, RH-44, RH-47,
  RH-48 e RH-60 a RH-63 reescritos (`docs/roteiro-rh-parte-c.md`) e
  executados no ambiente de testes (`e2e-ambiente/rh-parte-c.roteiro.ts`),
  §17.4;
- **colunas lidas e gravadas**: a §8, conferida contra o schema
  (`schema-confere-rh-parte-c.test.ts`) e contra o arquivo de privilégios
  (`usuario-do-banco.test.ts`, que percorre a parte inteira só com os
  GRANT), §17.6;
- **rotinas com diferencial**: os passos `canal` e `aniversarios` da
  `rh-rotina` contra o `check_birthdays.php` e os avisos do canal do PHP no
  banco semeado do ambiente de testes, com o executor trocado
  (`rh-parte-c-rotina-semeado.test.ts`), §17.2.

Também conferidos, sem lacuna: o valor inativo do departamento em vaga,
comunicado e pesquisa (XR210–XR212, decisão do dono de 23/12/2026), na API
e no e2e; a saída e o registro da rotina de aniversários só com contagens
(PDR224); o encaixe com a parte (d) (§12); a receita do backup com as
denúncias (DR218) no `deploy/vps/README.md`.

### 21.2 Lacunas achadas e corrigidas

Nenhuma de comportamento: duas de teste e seis de documento.

- **RHC25 e DR19 sem teste próprio.** A conta da comissão (preset
  `comissao`) não é "conta comum" para o RH: nem o vínculo pelo CPF nem a
  redefinição da senha podem alcançá-la. O código já recusava (a conta tem
  chaves além do preset `funcionario`), mas nenhum teste montava essa conta.
  Teste novo `rh-parte-c-fechamento.test.ts`: (1) as chaves da comissão não
  estão no preset do RH, e o RH não abre `GET /api/rh/denuncias` (403); (2)
  o vínculo pelo CPF de uma conta com as permissões da comissão é recusado
  com 422 e a mensagem da DR19, sem perfil gravado, com a senha e a conta
  intactas e a auditoria `employee_access.link_refused` com o motivo
  `conta_com_permissoes`; (3) com a conta já vinculada, a redefinição da
  senha pelo RH dá 403 e não troca a senha. Prova: com `contaComum`
  ignorando as chaves além do preset (mutante em `acessos.ts`), o caso (2)
  falha; com o arquivo restaurado, os três passam.
- **§3.2 e §3.3 sem amarra.** A tabela da API autenticada (§3.1) já era
  conferida contra as rotas registradas (`porte-rh-superficie.test.ts`); as
  da API pública e da sem rastro não. Teste novo
  `porte-rh-parte-c-superficie.test.ts`: cada linha das duas tabelas é uma
  rota registrada e cada rota registrada tem a sua linha; todas declaram
  `public: true`; as do canal só aceitam POST (XR205, XR216).
- **`deploy/vps/README.md` reformatado inteiro.** A etapa Deploy passou o
  formatador no arquivo todo (505 linhas acrescentadas e 306 tiradas, quase
  tudo tabela realinhada e linha quebrada de outro jeito), o que escondia as
  mudanças de conteúdo e brigaria na junção com as outras frentes, que
  também mexem nele. O arquivo voltou à formatação do principal, só com o
  que a parte (c) muda (a seção "RH parte (c) no servidor", as linhas novas
  das tabelas de conferências e de tarefas, o limite do Nginx, o bilhete fora
  do Redis e o `ENSAIO_E2E_ARGS`): 197 linhas acrescentadas e 8 trocadas.
  Na mesma passada, a frase da rotina que ainda dizia "olha as últimas 72"
  passou ao marcador da revisão 1.
- **Este documento**: o sumário parava na §16; a tabela da §12 era o plano
  da especificação (tocar `arquivos.ts`, o `catalogo.ts` e o `rotina.ts` do
  shared, que a construção evitou) e não tinha o que a construção tocou
  (`rotasFicha.ts`, `config.ts`, `contextos/estatico.ts`, `paineis.tsx`,
  `telas.css` e outros) — a §12 agora lista o que ficou; a §16 dizia que o
  `restaurar.sh` apaga os bilhetes do Redis e a §13 que a contagem dos
  bilhetes fica no Redis, o que a revisão 1 tirou. As seções de estado de
  cada etapa (§14 a §17) ficam como registro do desenho daquela etapa; o
  estado final está nas revisões (§18 a §20) e nesta seção.
- **`docs/arquitetura.md`**: o parágrafo da parte (c) descrevia o bilhete no
  Redis com prazo e os privilégios do canal como pendentes; agora descreve o
  desenho final (bilhete assinado com chave em memória, gastos em memória,
  espera sorteada na tela, rotas da comissão sem log, privilégios no
  arquivo).
- **`webapp/README.md`**: a lista dos e2e da parte (c) não tinha o
  `rh-parte-c-canal-sw`, os das revisões e os de contraste (que rodam no
  projeto `exclusivos`), e não havia a seção do roteiro, da rotina e da
  medição da parte (c), como a da parte (a).
- **`docs/migracao-total.md`**: nada da etapa 6c; agora há os defeitos do
  PHP (§2, item 3), a nota da etapa em §3.6 (depois do RH13), os passos da
  etapa 11 (§5) e a medida da etapa (§11.7).
- **`docs/roteiro-rh-parte-c.md`**: o RH-44 não dizia o que o testador vê
  quando a tela precisa da espera sorteada ("Preparando o envio
  protegido…", até um minuto); agora diz, e explica que na abertura normal
  ela não acontece.

### 21.3 Rodada limpa final

Numa cópia limpa do ramo (clone do worktree no commit das lacunas da §21.2,
sem `node_modules` nem `dist`, bancos recriados), pela trava de comandos
pesados:

- `pnpm install --frozen-lockfile --offline`, `typecheck`, `lint` e
  `verificar:permkeys` sem erro (o catálogo do TypeScript igual ao dos
  `module.php`: 8 módulos, 248 permissões, 4 painéis).
- `test`: os pacotes com 378, 12, 668 e 82 testes passando; na API, 222
  arquivos passaram e 3 falharam (14 testes, todos da importação da
  Enfermagem, com 409 "Já há uma importação em andamento"). A trava dessa
  importação é um `GET_LOCK` de nome fixo, que vale para o servidor MariaDB
  inteiro, e durante a rodada uma conexão do e2e de outra frente da migração,
  no mesmo servidor, segurava a trava. Com ela livre, os 3 arquivos
  (`usuario-do-banco`, `enfermagem-rotas` e `enfermagem-fluxos`) passaram
  (114 testes). Total da API: 225 arquivos e 3 442 testes passando (12
  arquivos e 69 testes pulados, como antes). _Junção da etapa 6c
  (26/12/2026):_ a causa já estava resolvida no ramo principal desde a
  junção da etapa 6b (commit 473e20f): a trava da importação da Enfermagem,
  como as das migrações, do "Testar entrega", da Aparência e da conversa
  direta do chat, passou ao nome do núcleo (`Nucleo.SQL_NOME_DA_TRAVA`, com o
  banco no nome), e a rodada de outra frente no mesmo servidor não a segura
  mais; os testes `travas-com-o-banco` (integração e guarda estática)
  conferem. O registro acima fica como aconteceu neste ramo.
- `e2e` (`--workers=2`): 514 passaram, 5 falharam e 41 não rodaram (as
  faixas depois da falha). Duas falhas eram a mesma trava (ENF-27 e o
  `enfermagem-revisao1` "web1-02"), uma era o ENF-02 com a máquina carregada
  (a URL conferida antes de o filtro terminar) e duas eram do chat. Repetidos
  em separado: os specs inteiros da Enfermagem (`enfermagem-fluxos` e
  `enfermagem-revisao1`) passaram, e as faixas que não rodaram também
  (`chromium-sozinho`, `modulo-desligado` e `exclusivos-marcados`: 41 de 41).
  O chat falha de forma intermitente também sozinho ("conversa entre duas
  pessoas": 1 de 3 passou; "emoji personalizado" passou sozinho): ao
  escolher a menção ou o emoji, o compositor do chat põe o cursor no lugar
  num `requestAnimationFrame`, e o teste digita antes desse quadro, então as
  letras saem fora de ordem ("oi @Ana.Conversa o bem?tud"). Não é da parte
  (c): `Compositor.tsx` e `chat.spec.ts` são da etapa 10 e não mudaram neste
  ramo (são iguais em todos os ramos da migração). Fica registrado para quem
  cuida do chat: a correção cabe no compositor (pôr o cursor no mesmo passo
  em que o texto muda) ou no teste (esperar o cursor antes de digitar).
  _Junção da etapa 6c:_ corrigido no ramo principal na junção da etapa 6b
  (commit 19f0c7d: o compositor põe o cursor num `useLayoutEffect` com
  `cursorPendente`, e o `chat.spec.ts` segura e solta os quadros com
  `segurarQuadros`/`soltarQuadros`); a junção manteve essas versões.
- Diferenciais da parte (c) e do RH no PHP 8.4 (`rh-parte-c-funcoes`,
  `rh-parte-c-aniversarios`, `rh-fluxos-parte-c`, `rh-parte-c-revisao2`,
  `rh-parte-c-rotina-semeado`, `rh-tradutor`, `rh-rotina`,
  `rh-rotina-semeado` e `nucleo-tradutor`): 9 arquivos, 282 testes passando.
- `tests/caracterizacao/verificar.php` (PHP 8.3): os 7 alvos idênticos ao
  golden (346 divergências aprovadas em `excecoes.json`).
  `tests/ambiente/testar.php`: 199 conferências, nenhuma falha.
- `deploy/vps`: `bash -n` e `shellcheck -x` sem aviso nos scripts que a
  parte (c) mudou (`backup.sh`, `ensaio/ensaio-local.sh`, `lib/webapp.sh`,
  `restaurar.sh` e `smoke-test.sh`).
- Ensaio (`ensaio.sh` com roteiro próprio, banco `unificar_rh6c_final_ens`,
  rodado de uma cópia do worktree numa pasta temporária atravessável, apagada
  no fim, como na §16): `subir --recriar-banco`, `validar` (sem erro),
  `webapp` (a versão construída na caixa do `deploy` e o `/healthz` 200 pelo
  Nginx), `webapp-testar` com o e2e filtrado da §16 (`--no-deps`,
  `--project=rh` e os specs `rh-parte-c-canal-sw`, `rh-parte-c-comunicados` e
  `rh-parte-c-onboarding`: 15 passaram atrás do Nginx), smoke `--app` com 327
  conferências, as recusas do isolamento (apagar denúncia ou mensagem,
  reescrever relato ou mensagem), todas as sondas do canal (nenhuma linha no
  access log, no error log nem no log do Node; 413, 422 e 429 em JSON) e do
  teto por IP (candidaturas 1 a 3 com 201 e a 4ª com 429, com
  `X-Forwarded-For` forjado); `tarefas` com a `rh-rotina` sem o canal nem os
  aniversários no executor `php` e, no `node`, 1 denúncia, 0 resposta e 4
  notificações no passo `canal` e 1 aniversariante e 5 avisos no passo
  `aniversarios`, sem repetir na rodada seguinte, e o smoke `--tarefas` com
  102 conferências; `parar` e `limpar` (34 chaves do Redis do prefixo da
  rodada apagadas). Todos os passos saíram com 0.

Nenhuma falha da rodada é da parte (c).

## 22. Velocidade do porte

Números da parte (c), no mesmo critério das partes (a) e (b)
([`porte-rh.md`](porte-rh.md#18-velocidade-do-porte), §18): linhas totais e
"de código" (sem linha em branco nem linha só de comentário), contadas no
fechamento (26/12/2026) com scripts de rascunho que não ficam no
repositório, para conferir a estimativa do plano
([`migracao-total.md`](migracao-total.md), §5 e §11).

### 22.1 O que foi portado (PHP)

Os arquivos da §1.1, inteiros, menos o que a parte (a) já tinha contado (o
roteador, o catálogo e a Administração do módulo, `AuditLog`, `Lgpd` e o
`DownloadController`, lidos aqui só para o encaixe):

| Parte       | Arquivos                                                                                                                                                                                                                                                                                                |    Linhas | De código |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------: | --------: |
| Controllers | `Complaint`, `ComplaintAdmin`, `Announcement`, `Survey`, `Recruitment`, `PublicRecruitment`, `TalentPool`, `Onboarding` e `Birthday` (`C/*Controller.php`), mais `C/MyController.php` 61–119 (a área do funcionário que abre o canal, os comunicados e as pesquisas)                                    |     1 887 |     1 495 |
| Modelos     | `Complaint`, `Announcement`, `Survey`, `Candidate` e `OnboardingTemplate` (`R/app/models/`)                                                                                                                                                                                                             |       825 |       625 |
| Helpers     | `H/BirthdayPoster.php` e `H/RateLimit.php`                                                                                                                                                                                                                                                              |       584 |       429 |
| Rotina      | `R/cron/check_birthdays.php`                                                                                                                                                                                                                                                                            |        75 |        45 |
| Telas       | `V/complaints/*`, `V/announcements/*`, `V/surveys/*`, `V/recruitment/*`, `V/public_recruitment/*`, `V/talent_pool/*`, `V/privacy/*`, `V/onboarding/*` e `V/birthdays/*`, mais `V/admin/birthdays.php`, `V/my/_denuncias.php`, `V/my/complaint_receipt.php`, `V/my/announcement.php` e `V/my/survey.php` |     2 702 |     2 541 |
| **Total**   | 48 arquivos                                                                                                                                                                                                                                                                                             | **6 073** | **5 135** |

Fora da conta: o SQL das tabelas (lido para o schema Drizzle), os avisos do
canal gravados pelo núcleo do PHP (portados na etapa 1) e as telas da Minha
Área e o painel, que ficaram para a parte (d) (§12).

### 22.2 O que foi escrito (TypeScript, testes e publicação)

O diff de `webapp/` e `deploy/vps/` desde `31df80d` (o commit anterior à
etapa) até a árvore do fechamento, sem o `pnpm-lock.yaml` e sem documento:

| Código                                                                                                                                                                                                                                                                                      | Linhas (+) | De código (+) | Removidas |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------: | ------------: | --------: |
| API (`apps/api/src`: canal 1 490, pesquisas 1 070, comunicados com o despacho 1 009, recrutamento com as rotas públicas 973, aniversariantes 885, onboarding 357, arquivos 287, anonimização 256, tradutor 149, o resto 409: encaixe no módulo, tarefas, configuração e o estático sem log) |      6 885 |         5 543 |         5 |
| Telas (`apps/web/src`: recrutamento com as páginas públicas e o banco de talentos 1 878, canal com a comissão 1 482, aniversariantes com o cartaz 944, pesquisas 894, o componente de perguntas 878, comunicados 833, onboarding 754, folhas de estilo 299, encaixe e comum 531)            |      8 493 |         7 805 |         1 |
| Contratos e mensagens (`packages/shared/src/rh`)                                                                                                                                                                                                                                            |      1 795 |         1 408 |         0 |
| Schema (`packages/db`: as tabelas da parte c)                                                                                                                                                                                                                                               |        472 |           391 |         0 |
| **Total do código**                                                                                                                                                                                                                                                                         | **17 645** |    **15 147** |     **6** |

| Testes                                                                                                                                                                                  | Linhas (+) | De código (+) |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------: | ------------: |
| Diferenciais contra o PHP (fluxos, funções, aniversários, rotina no banco semeado, revisão 2, o arquivo PHP de apoio e as linhas novas do tradutor e das rotinas)                       |      2 503 |         2 131 |
| Integração (`rh-parte-c`, `-canal`, `-revisao1`, `-revisao2`, `-revisao2-canal`, `-revisao2-carga`, `-fechamento`, `-medicoes` e os casos novos do `usuario-do-banco` e do `contextos`) |      4 065 |         3 583 |
| Unidade da API (`rh-tradutor-parte-c`, `implantacao`, `porte-rh-parte-c-superficie`, `porte-rh-superficie`, `rh-limpeza-pastas`) e dos pacotes (`shared`, `db`)                         |  583 + 489 |     479 + 426 |
| Apoio da API (`apoio/rh-banco-parte-c.ts`)                                                                                                                                              |        418 |           363 |
| E2E (9 specs novos e o apoio `apoio/rhParteC.ts`)                                                                                                                                       |      2 533 |         2 126 |
| Roteiro dos testadores executado no ambiente de testes (`e2e-ambiente/rh-parte-c.roteiro.ts`)                                                                                           |        626 |           531 |
| **Total dos testes**                                                                                                                                                                    | **11 217** |     **9 639** |

Publicação (`deploy/vps`, sem o README): +604 linhas (375 de código), −30;
o Nginx do canal e das páginas públicas (+229) e o ensaio com as sondas do
canal (+224) são quase tudo. Documentos: esta especificação (~3 400 linhas),
o roteiro `roteiro-rh-parte-c.md` (+347), o `deploy/vps/README.md` (+197) e
as notas em `porte-rh.md`, `arquitetura.md`, `migracao-total.md` e no
`README.md`.

**Proporções** (linhas de código): **2,9 linhas de TypeScript por linha de
PHP portada** (parte a: 2,0; parte b: 3,2); **1,9 de testes** (a: 1,4; b:
2,1); **4,8 no total** (a: 3,4; b: 5,4). Metade do PHP da parte (c) são telas
(2 541 linhas de código de HTML com PHP no meio), que no app saem mais curtas
por linha; o que pesa do lado do app é o canal (anonimato que o PHP não tem:
bilhete assinado, envio sem rastro, hora cheia, ids sorteados, comissão sem
log) e o componente de perguntas, que serve às pesquisas e vai servir à
parte (d). Os testes do canal (cinco arquivos de integração, ~1 850 linhas)
são um terço da integração.

### 22.3 Testes, por tipo

Casos escritos (`it(`/`test(` acrescentados); os gerados por tabela (as
linhas do tradutor e das rotinas) só aparecem na execução:

| Tipo                     | Arquivos                                                                                                                                                                                                                                 | Casos escritos |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------: |
| Unidade                  | API: `implantacao` (11), `rh-tradutor-parte-c` (5), `porte-rh-parte-c-superficie` (3); pacotes: `shared` `rh-parte-c.test.ts` (17), `db` `schema-confere-rh-parte-c` (8)                                                                 |             44 |
| Integração               | `rh-parte-c` (27), `-revisao1` (17), `-revisao2-canal` (9), `-canal` (7), `-medicoes` (6, pulados no `pnpm test`), `-revisao2-carga` (6), `-fechamento` (3), `-revisao2` (2), `usuario-do-banco` (3), `contextos` (2)                    |             82 |
| Diferencial contra o PHP | `rh-fluxos-parte-c` (19), `rh-parte-c-funcoes` (7), `rh-parte-c-revisao2` (7), `rh-parte-c-rotina-semeado` (2), `rh-parte-c-aniversarios` (1); mais as linhas novas de `rh-tradutor`, `rh-rotina` e `rh-rotina-semeado`                  |             36 |
| E2E                      | `rh-parte-c-comunicados` (8), `-recrutamento` (7), `-revisao2` (7), `-canal` (6), `-onboarding` (6), `-revisao1` (5), `-canal-sw` (1), `aparencia-rh-parte-c` (1) e `aparencia-rh-parte-c-revisao2` (1, cada um percorre todos os temas) |             42 |
| Roteiro executado        | `e2e-ambiente/rh-parte-c.roteiro.ts` (os casos RH-35, RH-36, RH-41, RH-44, RH-47, RH-48 e RH-60 a RH-63, contra o app no banco do ambiente de testes)                                                                                    |             11 |
| **Total**                |                                                                                                                                                                                                                                          |        **215** |

Os diferenciais rodam no PHP 8.3 do contêiner e no 8.4 da produção
(`PHP_BIN`).

### 22.4 Tempo

Pelas datas dos commits do ramo (UTC; cada etapa vai do commit anterior ao
seu), com a mesma ressalva da parte (a): é relógio de parede, com as frentes
da migração em paralelo dividindo as vagas do `pesado.sh` e do `ensaio.sh`
(a parte b andou ao mesmo tempo, do mesmo commit de partida):

| Etapa                                                | De → até (commits)        |      Relógio |
| ---------------------------------------------------- | ------------------------- | -----------: |
| Especificar                                          | 25/12 07:23 → 08:58       |       1 h 35 |
| API                                                  | 25/12 08:58 → 11:59       |       3 h 01 |
| Telas                                                | 25/12 11:59 → 14:56       |       2 h 57 |
| Publicação                                           | 25/12 14:56 → 18:24       |       3 h 28 |
| Integrar                                             | 25/12 18:24 → 21:23       |       2 h 59 |
| **Construção**                                       |                           |  **14 h 00** |
| Revisão, rodada 1 (4 lentes), verificação e correção | 25/12 21:23 → 26/12 01:09 |       3 h 46 |
| Revisão, rodada 2, verificação e correção            | 26/12 01:09 → 05:53       |       4 h 44 |
| Verificação independente e correção das correções    | 26/12 05:53 → 08:02       |       2 h 09 |
| Fechamento (esta conferência)                        | 26/12 08:02 → ~10:00      |      ~1 h 58 |
| **Total**                                            | 25/12 07:23 → ~10:00      | **~26 h 37** |

Construir (com a publicação) levou ~53% do tempo; revisar, verificar e
corrigir, ~40%; o fechamento, ~7%. As revisões confirmaram 50 achados nas
duas rodadas (29 na rodada 1, 21 na rodada 2; as de gravidade alta quase
todas no canal), todos corrigidos com teste; a verificação independente
reabriu 1 (seg1-03, um teste que não pegava a volta do defeito, §20) e o
fechamento só achou lacunas de teste e de documento (§21.2).

Ritmo: 6 073 linhas de PHP em 14 h 00 de construção ≈ **430 linhas por
hora** só construindo (parte a: ~580; parte b: ~260). No **nível 1** do
plano (construção, as duas rodadas com as correções e o fechamento: ~24,5 h)
≈ **250 linhas por hora**; no **nível 2** (mais a verificação independente e
a correção das correções: ~26,6 h) ≈ **230** (parte a: 370 e 320).

### 22.5 O que foi mais caro

1. **O canal de denúncias.** O PHP grava o recibo na sessão, o IP em claro e
   a ordem das mensagens pelo id (PDR201, PDR202, PDR204); o app tinha de
   ser anônimo de verdade (DR201 a DR205): bilhete assinado com chave em
   memória, envio sem rastro, datas na hora cheia, ids das mensagens
   sorteados, HMAC do IP com sal em memória, rotas da comissão e a página do
   canal fora do log, avisos só pela rotina. As duas rodadas de revisão
   acharam ali o que sobrava (o bilhete no Redis, o `OBJECT IDLETIME`, a
   ordem dos ids das mensagens) e a verificação independente, um teste que
   não pegava a volta da hora exata; cada correção pediu teste das duas
   pontas (o que o atacante vê e o que a comissão precisa).
2. **A publicação** (3 h 28, a etapa mais longa da construção): o Nginx do
   canal sem log e com limite próprio, as páginas públicas de vagas com o
   envio de currículo, o `rename-command` do Redis e o ensaio com sondas do
   canal contra o Nginx de verdade.
3. **A revisão 2** (4 h 44): a lente de segurança voltou ao canal com as
   correções da rodada 1 e achou o que só aparece lendo o Redis e o
   MariaDB por fora.
4. **Os diferenciais de fluxo** (`rh-fluxos-parte-c`, ~1 060 linhas): o
   mesmo caso gravado pelo PHP e pelo app no mesmo banco para comunicados,
   pesquisas (anônimas e não), recrutamento e onboarding, com o normalizador
   das datas que o canal grava na hora cheia.

### 22.6 O que os portes anteriores barataram

- **O núcleo (etapa 1)**: avisos no sino, fila de e-mail (o despacho dos
  comunicados e das pesquisas é a fila, com o corpo sem as imagens
  embutidas e com teto, XR244, contra o PDR233),
  tarefas com trava e registro (a parte c são dois passos novos na
  `rh-rotina`, `canal` e `aniversarios`), serviço de arquivos (anexos,
  currículos, capas, o `.espera` do canal) e o tradutor de endereços
  antigos.
- **A parte (a) do RH**: a ficha (a aba de onboarding entrou como mais uma),
  a anonimização com os limpadores, o arquivo de privilégios por coluna com
  o `usuario-do-banco` e a regra da conta comum (DR19), que a conta da
  comissão já respeitava.
- **A Manutenção (etapa 7)**: as páginas públicas com limite de taxa e o
  envio de arquivo de quem não tem conta, de onde saíram as vagas públicas;
  **a Aparência**: os temas e o e2e de contraste por tema, que os dois specs
  `aparencia-rh-parte-c` seguem; **o piloto e Documentos**: o sanitizador
  de HTML (`sanitizarHtml`) dos comunicados.
- **Os portes de módulo** em geral: o desenho do documento, os harnesses
  diferenciais, o roteiro dos testadores executado contra o app e a
  publicação com timer e complemento do serviço.

### 22.7 Contra a estimativa

A §5 do plano dá 21 400 linhas à etapa 6 inteira; a parte (c) portou 6 073
(28%), e as três partes juntas, 17 132 (80%; o resto é a parte d: a Minha
Área, o painel e as solicitações, mais o SQL, que entrou no schema). Pelo
bloco B da §11.3 (190 a 310 linhas por hora no nível 1), a parte (c) daria
20 a 32 h; mediu ~24,5 h, no meio da faixa, abaixo da parte (a) (370) e perto
do que a nota da etapa 6a chamou de conta prudente para as partes com o
canal (310), menos o custo próprio do anonimato. Nota em
[`migracao-total.md`](migracao-total.md), §11.7.
