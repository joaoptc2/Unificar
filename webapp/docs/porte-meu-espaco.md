# Porte do Meu espaço e do Assistente — etapa 8 da migração total (especificação)

Este documento é a especificação da **etapa 8** do plano da migração total
([`migracao-total.md`](migracao-total.md), §3.2, §3.6 e §5): o módulo **Meu
espaço** inteiro (MEU1 Hoje, agenda, notas e tarefas; MEU2 solicitações e
formulários; MEU3 caixa de e-mail pessoal; MEU4 Assistente) e o **N9**
(Assistente no núcleo: `core/src/Assistente.php` e a tela de administração
"Assistente (IA)").

Convenções, como nos portes anteriores:

- **MS1..MS140** — requisitos (comportamento observável do PHP, com
  arquivo:linha); o identificador `MEU1..MEU4` fica reservado para os itens
  do plano.
- **XMS1..** — divergências deliberadas (cada uma com o motivo e o teste que
  a prova).
- **PDMS1..** — defeitos do PHP achados nesta leitura (gravidade e
  reprodução). Pela decisão de 24/12, **nenhum deles é corrigido no PHP de
  produção**: ficam no PHP até a virada; o app já nasce sem eles (a
  divergência correspondente está na tabela do §5).
- **DMS1..** — decisões desta etapa. DMS1, DMS2 e DMS6 foram **aprovadas
  pelo dono em 27/12/2026**. DMS3, DMS4, DMS8 e DMS11 seguem como padrão a
  confirmar pelo dono: o dono pode trocá-las sem refazer o porte, e cada
  uma diz o que muda se for trocada.

Etapas desta frente: **especificar** (este documento, os contratos e o
schema), API, Web, Deploy e Integrar, como nas etapas 2 a 10.

**Regra que manda no desenho do Assistente.** Nenhum identificador de modelo
de IA aparece em arquivo versionado (código, testes, documentação, SQL,
commits). A lista de modelos e preços vem da configuração (DMS6); os testes
usam nomes fictícios (`modelo-teste-a`, `modelo-teste-b`); o diferencial lê a
lista do PHP em tempo de execução (§7.1) sem gravá-la em arquivo nem em
saída versionada; o roteiro da virada cita só o arquivo e a função de onde
copiar (§12.4).

## Sumário

1. [Escopo, fontes e o que já mudou no PHP](#1-escopo-fontes-e-o-que-já-mudou-no-php)
2. [Requisitos](#2-requisitos)
3. [Superfície nova](#3-superfície-nova)
4. [Decisões](#4-decisões)
5. [Divergências deliberadas](#5-divergências-deliberadas)
6. [Defeitos do PHP achados](#6-defeitos-do-php-achados)
7. [Plano de testes](#7-plano-de-testes)
8. [Colunas lidas e gravadas, privilégios](#8-colunas-lidas-e-gravadas-privilégios)
9. [Contratos](#9-contratos)
10. [Schema](#10-schema)
11. [Dependências](#11-dependências)
12. [Encaixe e pendências](#12-encaixe-e-pendências)
13. [Estado na etapa API (servidor), 26/12/2026](#13-estado-na-etapa-api-servidor-26122026)
14. [Estado na etapa Web (telas), 26/12/2026](#14-estado-na-etapa-web-telas-26122026)
15. [Estado na etapa Deploy (servidor), 26/12/2026](#15-estado-na-etapa-deploy-servidor-26122026)
16. [Revisão, rodada 1 (27/12/2026)](#16-revisão-rodada-1-27122026)
17. [Revisão, rodada 2 (27/12/2026)](#17-revisão-rodada-2-27122026)
18. [Revisão: correção das correções (27/12/2026)](#18-revisão-correção-das-correções-27122026)
19. [Conferência final (27/12/2026)](#19-conferência-final-27122026)
20. [Velocidade do porte](#20-velocidade-do-porte)

## 1. Escopo, fontes e o que já mudou no PHP

### 1.1 Arquivos lidos (todas as linhas)

| Arquivo                                  | Linhas | O que tem                                                               |
| ---------------------------------------- | -----: | ----------------------------------------------------------------------- |
| `modules/meu/module.php`                 |    137 | nome, ícone, nome por pessoa, `todos`, permissões, menu                 |
| `modules/meu/index.php`                  |     32 | roteador por `page`                                                     |
| `modules/meu/lib.php`                    |    508 | consultas, escopo, prazo, data por extenso, formulários, e-mail         |
| `modules/meu/pages/hoje.php`             |    159 | tela Hoje                                                               |
| `modules/meu/pages/agenda.php`           |    473 | agenda (mês, semana, ano) e formulário do compromisso                   |
| `modules/meu/pages/notas.php`            |    190 | notas                                                                   |
| `modules/meu/pages/tarefas.php`          |    217 | tarefas                                                                 |
| `modules/meu/pages/solicitacoes.php`     |    339 | pedidos entre colegas                                                   |
| `modules/meu/pages/formularios.php`      |    294 | construtor e listas de formulários                                      |
| `modules/meu/pages/formulario.php`       |    181 | preencher o formulário de outra pessoa                                  |
| `modules/meu/pages/email.php`            |    433 | caixa de e-mail pessoal                                                 |
| `modules/meu/pages/assistente.php`       |    251 | Assistente                                                              |
| `core/src/Assistente.php`                |    364 | chave, modelo, teto, custo, marcas sensíveis, chamada, registro, resumo |
| `core/controllers/admin_assistente.php`  |    219 | tela "Assistente (IA)" da administração                                 |
| `core/src/ImapCliente.php`               |    402 | cliente IMAP próprio (TLS, STARTTLS, LOGIN, SELECT, FETCH, STORE)       |
| `core/src/Mime.php`                      |    347 | leitor MIME (cabeçalhos, partes, charset, anexos)                       |
| `sql/modules/meu.sql`, migrações 015–018 |      — | tabelas `meu_*` e `ia_uso` (conferidas no information_schema; §10)      |

Também: `core/controllers/admin.php` (ações `assistente`, `assistente_save`,
`assistente_test` e o item do menu), `scripts/anonimizar-copia.php` (linhas
292–475, 585 e 1282), `docs/roteiro-de-testes/meu.md` (MEU-01..MEU-19) e
`docs/correcoes-legado.md`.

### 1.2 Correções já em produção que tocam o módulo

- **Notas** (`docs/correcoes-legado.md`): a cor fora da paleta não dá mais
  "Undefined array key" (`notas.php:33-36`); as quebras de linha aparecem
  (pre-wrap) e o "&" não vira `&amp;` na edição (`notas.php:102`, `146`). O
  app nasce com as duas.
- **U6** (corte do aviso no núcleo, `Notifications::caber`): título em 189
  pontos de código + "…", mensagem em 65 532 bytes + "…", link longo vira
  nulo. O Meu espaço chama o aviso em quatro pontos (MS16) e o app usa o
  mesmo corte (`caberNoAviso` do núcleo) antes do `notificar()`.
- **D1, D9, D10 e D11** são da Manutenção e do RH: **não tocam
  `modules/meu`** (conferido com `grep` em `modules/meu`).
- **Decisão 14** ("revisar as negações do Meu espaço",
  `correcoes-permissoes-producao.md` §4): o módulo é `todos` (MS2); as
  negações por chave continuam valendo e o app usa o mesmo cálculo do
  núcleo (`permissoes.ts`), já conferido no diferencial de permissões.

## 2. Requisitos

### 2.1 Módulo, menu, escopo, Hoje e encaixe (MS1–MS19)

- **MS1** — Módulo "Meu espaço", ícone `bi-person-workspace`; o nome que a
  pessoa vê é o **primeiro nome** dela (`trim(explode(' ', trim(name))[0])`,
  vazio → "Meu espaço") (`module.php:29-39`). No app: `NOME_POR_PESSOA.meu`
  do núcleo (já existe).
- **MS2** — `'todos' => true`: todo usuário ativo tem o módulo sem ficha; as
  permissões são as do catálogo (agenda, notas, tarefas `view`/`manage`;
  solicitações `view`/`enviar`/`responder`; e-mail `view`/`manage`/`enviar`;
  assistente `usar`; formulários `view`/`manage`), todas concedidas por
  padrão e negáveis por chave (`module.php`; catálogo
  `packages/shared/src/permissoes/catalogo.ts`, já com o `meu`).
- **MS3** — **Escopo pessoal.** Toda leitura e escrita de agenda, notas e
  tarefas filtra `user_id = ?` no WHERE (`lib.php:38-91`; `meu_registro` e
  `meu_excluir` com lista branca de tabelas). Solicitações: só quem é **uma
  das pontas** (remetente ou destinatário) carrega ou age
  (`lib.php:159-193`). Formulários: só o dono edita (`lib.php:254-279`);
  outra pessoa só vê os ativos de donos ativos (`formularios.php:96-102`,
  `formulario.php:24-35`). **Nenhum administrador vê a organização de outra
  pessoa** — não há tela nem consulta para isso. No app: teste com dois
  usuários em **toda** rota (§7.3).
- **MS4** — "Hoje", "agora", o prazo e o "mês corrente" seguem o relógio de
  São Paulo (o PHP usa `date()` no fuso do servidor: `lib.php:25-31`,
  `hoje.php:26-31`, `Assistente.php:122-131`). No app: `nucleo/datas.ts`.
- **MS5** — Menu na ordem do `module.php`: Hoje (sempre), Agenda
  (`agenda.view`), Tarefas (`tarefas.view`), Notas (`notas.view`),
  Solicitações (`solicitacoes.view`), Formulários (`formularios.view`),
  E-mail (`email.view`), Assistente (`assistente.usar` **e** Assistente
  ligado), com os ícones do PHP. Contrato: `Meu.ITENS_MENU_MEU`.
- **MS6** — Roteador por `page` (não `p`), saneado com `[^a-z0-9\-]`,
  padrão `hoje`; páginas hoje, agenda, tarefas, notas, solicitacoes,
  formularios, formulario, email, assistente; outra → 404 "Página não
  encontrada no Meu espaço." (`index.php`).
- **MS7** — Coleta de campos com a semântica do PHP: `trim()` do PHP (só
  espaço, `\t\n\r\0\x0B`), e o `?:` trata `''` e `'0'` como vazios (título de
  nota "0" vira nulo, observação "0" vira nula). Contrato: `vazioPhp`,
  `CampoAparado`, `cortarOuNulo`.
- **MS8** — Permissões por ação: GET da tela exige o `view` do assunto;
  gravar exige o `view` **e** a ação — o `core_require` do `view` no topo
  de cada página vale também para o POST (revisão 1, fid1-01) — e a ação é
  o `manage` (agenda `agenda.php:17`, notas `notas.php:20`,
  tarefas, formulários `formularios.php:23`, conta de e-mail
  `email.php:32`); pedir exige `solicitacoes.enviar`
  (`solicitacoes.php:32`, e também para enviar formulário,
  `formulario.php:42`); responder exige `solicitacoes.responder`
  (`solicitacoes.php:80`); cancelar exige `solicitacoes.enviar`
  (`solicitacoes.php:119`); responder e-mail exige `email.enviar`
  (`email.php:115`); Assistente exige `assistente.usar`
  (`assistente.php:17`).
- **MS9** — Todo POST confere o CSRF (`Csrf::check`). No app: a proteção do
  núcleo (cabeçalho do token e origem), e cada ação devolve o aviso que o
  PHP mostraria (`MensagemResposta`).
- **MS10** — Hoje: "Bom dia" (< 12 h), "Boa tarde" (< 18 h) ou "Boa noite",
  vírgula e o primeiro nome (`hoje.php:28-35`); data por extenso com a
  primeira letra maiúscula ("Quarta-feira, 16 de setembro de 2026",
  `meu_data_extenso`, `lib.php:114-121`); alertas "N pessoa(s) estão
  esperando sua resposta." (pedidos recebidos pendentes,
  `hoje.php:40-45`) e "N tarefa(s) com prazo vencido." (`hoje.php:50-55`,
  XMS16).
- **MS11** — Cartão "Hoje na agenda" (`agenda.view`): compromissos que tocam
  o dia (`meu_eventos`), "Dia inteiro" ou "HH:MM–HH:MM · local", selo
  "agora" no que está em curso (`hoje.php:60-90`, XMS16), "Nenhum
  compromisso hoje.", link para a semana.
- **MS12** — Cartão "Próximas tarefas" (`tarefas.view`): 8 abertas na ordem
  de `meu_tarefas_abertas` (`lib.php:49-58`: sem prazo por último, prazo,
  prioridade alta/normal/baixa, ordem, id), ícone na alta, dia/mês colorido
  por estado do prazo, "Nada pendente.", link "Todas".
- **MS13** — Cartão "Notas recentes" (`notas.view`), só se houver: 4 não
  arquivadas (fixadas primeiro, `meu_notas`), trecho de 90 caracteres do
  texto sem tags (`hoje.php:146`), "Sem título", marca de fixada.
- **MS14** — **Tradutor de endereços antigos** `index.php?m=meu&page=…`
  (§3.4): toda página conhecida tem destino no app, com os parâmetros que a
  tela usa (`vista`, `ref`, `semana`, `dia`, `editar`, `arquivadas`, `aba`,
  `todas`, `ver`, `nova`, `novo`, `q`, `id`, `config`, `funcao`); os links que o PHP
  grava nos avisos (`page=solicitacoes&ver=N` e `&aba=enviadas&ver=N`)
  abrem o pedido no app. Nenhum destino fora do domínio.
- **MS15** — Tradutor da administração: `m=admin&a=assistente` →
  `/admin/assistente`; `assistente_save` e `assistente_test` são só POST e
  continuam sem destino (`admin.php`).
- **MS16** — Avisos pelo `notificar()` do núcleo, com o corte U6 antes:
  nova solicitação ao destinatário ("Nova solicitação de NOME", mensagem =
  título cortado em 160, `solicitacoes.php:62-64`), resposta ao remetente
  ("Solicitação Aceita: título cortado em 120", mensagem = resposta ou nula,
  `solicitacoes.php:110-113`), formulário preenchido ao dono ("Formulário
  preenchido por NOME", mensagem = título do formulário cortado em 160,
  `formulario.php:81-83`), todos com `tipo` 'solicitacao', `modulo` 'meu' e
  link no formato antigo; mais o lembrete da agenda (MS33).
- **MS17** — Auditoria: `meu.solicitacao.responder` (situação e id do
  remetente, `solicitacoes.php:108-109`), `meu.solicitacao.cancelar` (id do
  destinatário, `solicitacoes.php:121-122`), `meu.email.abrir` e
  `meu.email.responder` (`email.php:98-99`, `152-153`; só ids no app,
  XMS2), `ia.envio_com_marca` (função e marcas, `assistente.php:126-127`),
  `ia.chave` e `ia.config` (`admin_assistente.php:32-49`). O resto do módulo
  não audita: o dado é só da pessoa.
- **MS18** — O anonimizador (`scripts/anonimizar-copia.php`) já cobre o
  módulo: apaga `ia_uso`, `meu_email_contas`, `meu_eventos`, `meu_notas`,
  `meu_tarefas`, `meu_solicitacoes` e `meu_formulario_respostas`; mantém
  título e perguntas dos formulários e embaralha a descrição (linhas 292,
  313, 468–475); força `ia.ativo = '0'` (linha 1282) e só mantém das chaves
  do Assistente `ia.modelo` e `ia.teto_centavos` (linha 585). Conferido; as
  chaves novas do app (§3.5) não são pessoais (§12.3). O atacante
  (`tests/ambiente/atacante.php`) não precisa de caminho novo: as tabelas
  pessoais do módulo são apagadas inteiras (não sobra linha para cruzar por
  id ou por data) e dos formulários ficam só título, perguntas e o dono
  (`meu_formularios.user_id`, papel de acesso, linha 292); a classificação
  obrigatória de toda coluna de texto e de conta (`tests/ambiente/testar.php`,
  linhas 1037, 1190 e 1784–1790) recusa uma coluna `meu_*` nova até ela ser
  classificada.
- **MS19** — Vínculo com pessoa inativa (decisão de 23/12): pedir a uma
  pessoa inativa é recusado ("Escolha uma pessoa ativa para receber a
  solicitação.", `meu_usuario_valido`, `lib.php:229-236`); formulário de
  dono inativo dá 404 (`formulario.php:31-35`) e some da lista dos outros
  (`formularios.php:101`); pedidos já gravados com uma ponta inativa
  continuam visíveis e respondíveis. No app a contraparte inativa aparece
  com "(inativo)" (XMS1).

### 2.2 Agenda (MS20–MS35)

- **MS20** — Tela exige `agenda.view` (`agenda.php:12`); criar, editar e
  excluir exigem `agenda.manage` (`agenda.php:17`); avisos "Compromisso
  criado.", "Compromisso atualizado.", "Compromisso excluído."
  (`agenda.php:53-71`).
- **MS21** — Vistas mês (padrão), semana e ano; `?semana=` antigo sem
  `vista` abre a semana; vista desconhecida vira mês (`agenda.php:81-89`).
- **MS22** — Referência `ref` (dia); semana começa na segunda
  (`agenda.php:108-111`); ano começa em 1º/jan (`:112-116`); mês em 1º do mês
  (`:126`); botões anterior/próximo andam uma unidade da vista
  (`:192-194`).
- **MS23** — Consulta por **interseção** (o compromisso começa até o fim do
  período e termina depois do início dele: `inicio<=fim_do_periodo` e
  `fim>=inicio_do_periodo`), ordem `dia_inteiro DESC, inicio`
  (`lib.php:38-46`): o plantão que vira a noite aparece nos dois dias. A
  lista (agenda e Hoje) não lê a descrição, que não mostra; o formulário de
  edição lê o compromisso pelo id (revisão 1, carga1-05 estendido; XMS32).
- **MS24** — Distribuição por dia: cada compromisso entra em todos os dias
  que toca (`agenda.php:132-140`).
- **MS25** — Rótulo do período: semana "d/m/Y a d/m/Y", ano "AAAA", mês
  "Mês de AAAA".
- **MS26** — Total do período "N compromisso(s)" (`agenda.php:171-197`): no
  mês, conta só os que tocam o mês real (a grade mostra dias dos meses
  vizinhos, que não contam).
- **MS27** — Semana: um bloco por dia, "Livre" sem compromissos
  (`agenda.php:206-221`), hora de início ou "Dia inteiro", local.
- **MS28** — Mês: grade de semanas, até 3 compromissos por dia e "+N mais"
  (link para a semana do dia) (`agenda.php:254-300`).
- **MS29** — Ano: 12 mini-calendários com o dia marcado quando há
  compromisso, link para a semana (`agenda.php:310-340`).
- **MS30** — Formulário: Título (200), Dia, Dia inteiro, Início, Fim (ajuda
  "Fim antes do início vira o dia seguinte (plantão noturno)."), Local
  (opcional, 200), Cor (padrão `#0d5c8f`), Lembrete (Sem lembrete, 10 min
  antes, 30 min antes, 1 hora antes, 1 dia antes), Observação; o dia padrão
  é o dia clicado ou a referência (`agenda.php:360-440`).
- **MS31** — Normalização (`agenda.php:23-50`): título obrigatório e dia
  válido ("Informe ao menos o título e o dia."); horas vazias → 08:00 e
  09:00; dia inteiro → 00:00:00 a 23:59:59; fora do dia inteiro, fim ≤
  início → fim no dia seguinte; cor por `Tokens::color` (inválida → sem cor);
  local cortado em 200 e vazio → nulo; observação vazia → nula. Contrato:
  `Meu.normalizarEvento` (XMS3 para as formas que o `strtotime` aceitava).
- **MS32** — Lembrete: só 0, 10, 30, 60 ou 1440 minutos (outro → 0);
  `lembrete_min` nulo quando 0; `lembrete_em = início − minutos`
  (`agenda.php:45-47`), contado como o PHP conta: um **instante** no fuso
  de São Paulo (`date(strtotime(início) − minutos × 60)`), e o fim do
  plantão por `strtotime(fim . ' +1 day')` — nos dias de troca do horário
  de verão (datas antigas, ou se ele voltar) a hora sai igual à do PHP
  (revisão 1, fid1-02; `Meu.lembreteEmComoPhp`, `Meu.diaSeguinteComoPhp`).
- **MS33** — **O lembrete dispara** (novo; o PHP grava e nunca lê,
  PDMS7): a tarefa `meu-lembretes` manda um aviso no sino ao dono quando
  `lembrete_em` chega (DMS1, XMS15). Título "Lembrete: TÍTULO" (corte U6),
  mensagem "HH:MM" ou "Dia inteiro" e o local, link
  `index.php?m=meu&page=agenda&vista=semana&ref=AAAA-MM-DD`, tipo
  'lembrete'. Um aviso por compromisso e horário de lembrete, nunca
  repetido.
- **MS34** — Editar e excluir só compromisso do próprio dono
  (`meu_registro`/`meu_excluir`); o PHP ignora em silêncio um id de outra
  pessoa; o app responde 404 "Compromisso não encontrado." (o mesmo para
  inexistente, sem revelar que existe).
- **MS35** — Depois de gravar, a tela volta à mesma vista e referência
  (`agenda.php:73-77`); no app a vista e a referência ficam no endereço.

### 2.3 Notas (MS36–MS45)

- **MS36** — Tela exige `notas.view` (`notas.php:12`); gravar exige
  `notas.manage` (`notas.php:20`).
- **MS37** — Conteúdo cortado em 200 000 caracteres **antes** do
  sanitizador de HTML do núcleo (`notas.php:30`); título cortado em 200,
  "0"/vazio → nulo. O conteúdo é MEDIUMTEXT (16 MiB): nota de 70 KB grava
  como no PHP; só acima do MEDIUMTEXT o app recusa (revisão 1, carga1-07 —
  antes o app usava o teto do TEXT e recusava a nota que o PHP grava). No app: `sanitizarHtml` de `packages/documentos` (o
  porte do HtmlSanitizer, já com diferencial).
- **MS38** — Título vazio e texto sem tags vazio → "A nota está vazia."
  (`notas.php:31-34`).
- **MS39** — Cor só da paleta `''`, `#fff8c5`, `#dcffe4`, `#dbeafe`,
  `#fae8ff`, `#ffe4e6`; fora dela → sem cor (`notas.php:12`, `35-36`).
- **MS40** — Lista: fixadas primeiro, depois as mexidas mais recentemente
  (`ORDER BY fixada DESC, updated_at DESC`, `lib.php:62-71`); o banco
  atualiza `updated_at` em toda gravação (ON UPDATE). Em páginas por
  orçamento de bytes, com o id no fim da ordem e "Ver mais" (revisão 1,
  carga1-05 estendido; XMS32).
- **MS41** — Fixar e arquivar alternam (`1 - fixada`, `1 - arquivada`) sem
  aviso (`notas.php:54-57`).
- **MS42** — Vista das arquivadas com o contador "Arquivadas (N)"
  (`notas.php:66-81`); arquivar e restaurar voltam à vista de onde vieram.
- **MS43** — Excluir com confirmação "Excluir esta nota? Não é reversível.";
  "Nota excluída." (`notas.php:58-61`).
- **MS44** — Exibição: o HTML sanitizado com quebras preservadas; a edição
  mostra o texto (correção já em produção, §1.2).
- **MS45** — Rodapé com `updated_at` em d/m/Y H:i; vazios "Nenhuma nota
  ainda." e "Nenhuma nota arquivada."; avisos "Nota criada." e "Nota salva."
  (`notas.php:41-53`).

### 2.4 Tarefas (MS46–MS53)

- **MS46** — Tela exige `tarefas.view`; gravar exige `tarefas.manage`.
- **MS47** — Criar/editar (`tarefas.php:21-48`): título obrigatório ("A
  tarefa precisa de um título."), prazo inválido → sem prazo, prioridade
  baixa/normal/alta (outra → normal), detalhe vazio → nulo; "Tarefa
  criada." e "Tarefa atualizada.".
- **MS48** — Estado do prazo (`meu_prazo_estado`, `lib.php:95-105`): sem
  prazo, vencida (< hoje), hoje, próxima (até hoje + 3 dias), futura; selos
  "Vencida", "Hoje", "Em breve · d/m", senão d/m/Y.
- **MS49** — Situação aberta, fazendo ou concluída; concluir grava
  `concluida_em` = agora; reabrir limpa (`tarefas.php:49-55`).
- **MS50** — Listas: abertas na ordem do MS12 (o PHP, sem limite; o app, em
  páginas por orçamento de bytes com "Ver mais" e o total no "N em aberto",
  revisão 1, carga1-05 estendido; XMS32); concluídas, as 20 últimas por
  `concluida_em DESC` (`tarefas.php:62-68`).
- **MS51** — Excluir só a própria; "Tarefa excluída." (`tarefas.php:56-59`).
- **MS52** — "N em aberto"; vazio "Nada pendente. Aproveite."; botão
  "Reabrir" nas concluídas.
- **MS53** — A tarefa nascida de um pedido aceito guarda `origem =
'solicitacao'` e `origem_id`; concluir a tarefa **não** mexe no pedido
  (como no PHP).

### 2.5 Solicitações (MS54–MS70)

- **MS54** — Tela exige `solicitacoes.view` (`solicitacoes.php:20`).
- **MS55** — Abas "recebidas" (padrão) e "enviadas"; por padrão só as
  abertas (pendente ou aceita); "Mostrar encerradas"/"Só as abertas"
  (`solicitacoes.php:128-133`, `lib.php:174-193`).
- **MS56** — Ordem: pendente, aceita, concluída, recusada, cancelada; sem
  prazo por último; prazo; mais novas primeiro (`lib.php:188-190`). No app
  a lista vem em páginas de 200 ("Ver mais"), sem a mensagem e a resposta
  (só o detalhe as traz), com o id por último na ordem para a página ser
  estável (revisão 1, carga1-05; XMS28).
- **MS57** — A lista mostra o nome da outra ponta; selo de pendentes
  recebidas (`meu_solicitacoes_pendentes`, `lib.php:195-205`).
- **MS58** — Pedido novo (com `solicitacoes.enviar`): busca de pessoas ativas
  sem a própria, por nome, usuário ou setor (LIKE escapado), ordem por nome,
  20 (`meu_pessoas`, `lib.php:211-227`); sem busca, as 20 primeiras por
  nome.
- **MS59** — Enviar (`solicitacoes.php:31-67`): pessoa ativa, não você
  mesmo, título obrigatório (nessa ordem, com os textos do PHP); prazo
  inválido → sem prazo; prioridade fora da lista → normal; mensagem vazia →
  nula; aviso ao destinatário (MS16); "Solicitação enviada para NOME.";
  volta às enviadas.
- **MS60** — Aceitar cria **uma** tarefa para quem aceitou (se o pedido
  ainda não tem): título, detalhe "Solicitação de NOME" + "\n\n" + mensagem
  (quando há), prazo e prioridade do pedido, origem 'solicitacao'
  (`solicitacoes.php:89-99`).
- **MS61** — Responder (só o destinatário): situação aceita, recusada ou
  concluída; resposta vazia → nula; `respondida_em` = agora; `tarefa_id` do
  MS60 (`solicitacoes.php:100-105`). No app a tarefa e o pedido gravam numa
  **transação** (MEU2; XMS5).
- **MS62** — Situação inválida no POST volta ao pedido sem gravar
  (`solicitacoes.php:81-85`). Transições aceitas no app: pendente →
  aceita/recusada/concluída; aceita → concluída (XMS5).
- **MS63** — Auditoria e aviso ao remetente da resposta (MS16, MS17);
  "Resposta registrada.".
- **MS64** — Cancelar: só o remetente, só pendente, com
  `solicitacoes.enviar`; auditoria; "Solicitação cancelada."
  (`solicitacoes.php:118-125`).
- **MS65** — Detalhe só para quem é ponta (`meu_solicitacao`,
  `lib.php:159-172`); senão "Solicitação não encontrada." (404 no app).
- **MS66** — Pedido nascido de formulário mostra as respostas (rótulo do
  campo e resposta, na ordem dos campos) e o título do formulário.
- **MS67** — Botões: destinatário com pedido pendente vê "Aceitar (vira
  tarefa minha)" e "Recusar"; pendente ou aceita, "Concluir"; remetente com
  pedido pendente vê "Cancelar".
- **MS68** — Vazios "Ninguém pediu nada a você." e "Você não pediu nada a
  ninguém.".
- **MS69** — Links dos avisos no formato antigo (MS14, MS16).
- **MS70** — Contador de pendentes recebidas no Hoje (MS10) e no selo da
  aba.

### 2.6 Formulários (MS71–MS84)

- **MS71** — Listas exigem `formularios.view`; criar, editar e excluir
  exigem `formularios.manage`; enviar o formulário de outra pessoa exige
  `solicitacoes.enviar` (`formularios.php:17-23`, `formulario.php:18`,
  `42`).
- **MS72** — "Meus formulários": ordem ativos primeiro e título; número de
  pedidos (usos); selo "inativo" (`formularios.php:88-92`, `254`).
- **MS73** — "Formulários de outras pessoas": ativos, de donos ativos, sem os
  meus, ordem nome do dono e título, 50 (`formularios.php:96-102`); vazio
  "Ninguém publicou formulários ainda.".
- **MS74** — Construtor: linhas com Pergunta (500), Tipo (Texto curto, Texto
  longo, Escolha única, Múltipla escolha, Sim / Não, Número, Data, Nota de 1
  a 5), Obrigatória, Dica (255) e opções (uma por linha); "Mais uma
  pergunta" (`formularios.php:150-200`). A tela reutiliza o componente de
  perguntas do RH (RHC52), generalizado (DMS9).
- **MS75** — Normalização das perguntas (`meu_campos_do_post`,
  `lib.php:287-322`): linha sem rótulo ignorada; tipo desconhecido → texto
  curto; opções aparadas, vazias fora, cortadas em 200, repetidas mantidas;
  escolha sem opção vira texto curto; rótulo em 500; dica em 255 (vazia ou
  "0" → nula); ordem 0, 1, 2…; opções gravadas como JSON com "/" escapado.
  Contrato: `Meu.normalizarCampos` (diferencial no §7.1).
- **MS76** — Salvar (`formularios.php:28-71`): título obrigatório ("O
  formulário precisa de um título."); editar só o próprio ("Formulário não
  encontrado."); `ativo` desmarcado = inativo; cabeçalho e perguntas numa
  transação; "Formulário salvo.".
- **MS77** — **Perguntas travadas** quando o formulário já gerou pedido
  (`meu_formulario_congelado`, `lib.php:281-284`; aviso e campos só leitura
  na tela, `formularios.php:116-193`): título, descrição e ativo continuam
  editáveis. No app a contagem é refeita **dentro** da transação, com a
  linha do formulário travada (XMS6).
- **MS78** — Excluir: travado → "Este formulário já gerou N
  solicitação(ões). Desative-o em vez de excluir — excluir levaria junto as
  respostas."; senão exclui (as perguntas vão junto por CASCADE)
  (`formularios.php:73-85`). `meu_solicitacoes.formulario_id` não tem chave
  estrangeira: a trava é da aplicação.
- **MS79** — Abrir o formulário de outra pessoa (`formulario.php:24-39`):
  inativo → 404 "Formulário não encontrado ou desativado."; dono inativo →
  404 "A pessoa dona deste formulário não está mais ativa."; o próprio →
  aviso "Este formulário é seu — para editá-lo, use a tela de formulários."
  e vai para a edição.
- **MS80** — Campos por tipo (`formulario.php:110-170`): texto longo
  (textarea), escolha (lista "Selecione"), múltipla (caixas), sim/não
  (rádios), nota (lista 1–5), número, data, texto curto (5 000); "Resumo do
  pedido", "Observação (opcional)", botão "Enviar para NOME".
- **MS81** — Conferência de cada resposta (`meu_valida_resposta`,
  `lib.php:328-372`): nota e número pelo `(int)` do PHP, nota presa em 1..5;
  múltipla = as marcadas que existem, na ordem e com repetição, unidas por
  " · "; escolha por igualdade exata; sim/não → [1, "Sim"] ou [0, "Não"];
  data → AAAA-MM-DD (XMS3); texto aparado e cortado em 5 000. Contrato:
  `Meu.conferirRespostaMeu`.
- **MS82** — Obrigatórias sem resposta: "Faltou responder: a; b; c; d; e e
  mais N." (cinco primeiras) e nada é gravado (`formulario.php:56-60`).
- **MS83** — Envio numa transação (`formulario.php:62-79`): pedido ao dono
  (título = resumo ou o título do formulário, cortado em 200; mensagem vazia
  → nula; `formulario_id`) e as respostas não vazias.
- **MS84** — Aviso ao dono (MS16); "Enviado para NOME."; vai ao pedido nas
  enviadas.

### 2.7 Caixa de e-mail pessoal (MS85–MS110)

- **MS85** — Tela exige `email.view` (`email.php:20`); configurar exige
  `email.manage`; responder exige `email.enviar`. No app, atrás do
  interruptor `meu.email.ativo` (DMS2), que nasce ligado.
- **MS86** — Configurar (`email.php:31-71`): e-mail completo
  (`FILTER_VALIDATE_EMAIL`, "Informe o endereço de e-mail completo.");
  host IMAP vazio → `imap.zoho.com`, SMTP vazio → `smtp.zoho.com`;
  segurança IMAP ssl/starttls (outra → ssl); porta `(int)` ou 993/143
  conforme a segurança, presa em 1..65535; segurança SMTP ssl/tls (outra →
  ssl); porta SMTP `(int)` presa em 1..65535 (vazia vira 1, PDMS16; no app
  a porta 1 está fora da lista de portas, então a vazia é **recusada ao
  salvar** e nada é gravado — XMS8, revisão 2 fid2-05); caixa
  vazia → INBOX; campos em 190; grava (upsert) com `ativo = 1`; "Caixa
  configurada. Agora informe a senha de aplicativo para abrir.". Contrato:
  `Meu.normalizarConta`.
- **MS87** — **SSRF**: os dois hosts têm de resolver só para endereços
  públicos — um único IP interno, reservado, loopback ou link-local reprova;
  nome que não resolve reprova; IP literal confere o próprio IP
  (`meu_email_host_publico`, `lib.php:419-460`); no app também as faixas
  especiais do IPv6 (XMS27); "Servidor de e-mail
  inválido: informe um endereço público (não é permitido apontar para redes
  internas).". No app: `conferidorDeDestino` do núcleo
  (`nucleo/email/redeSegura.ts`), ao salvar **e** ao conectar.
- **MS88** — **TLS obrigatório**: a gravação nunca grava 'nenhuma'
  (`email.php:47-52`). No app, uma linha antiga com 'nenhuma' não conecta e
  pede reconfiguração (XMS8, PDMS2).
- **MS89** — Portas: o PHP aceita qualquer uma; no app, só as portas da
  lista de saída configurada (DMS3, XMS8).
- **MS90** — Abrir a caixa (`email.php:74-106`): recusa a senha se a
  requisição chegou por http (salvo endereço local; no app só a própria
  máquina — localhost, 127.0.0.1, [::1] —, XMS38): "A senha não foi
  aceita: esta requisição chegou por http, e a senha trafegaria em texto
  claro. Acesse o portal por https."; senha vazia → "Informe a senha de
  aplicativo."; conecta, autentica e seleciona a caixa; grava `ultimo_ok`;
  "Caixa aberta. A senha vale até você sair do sistema."; falha → tranca e
  "Não consegui abrir a caixa: MOTIVO". No app, teto de falhas — só a
  credencial recusada pelo servidor conta: 5 em 15 min da pessoa naquela
  conta, 15 da pessoa em todas, e 20 na conta somando todo mundo, que só
  barram quem nunca abriu aquela conta; acima, 429 sem conectar; o sucesso
  zera os da pessoa — e a falha auditada só com o id e `ok=false` (revisão
  2, seg2-01; revisão 3, verif-seg-01; XMS33).
- **MS91** — **A senha nunca vai ao banco**: vive na sessão
  (`lib.php:376-405`), sai no "Trancar" ("Senha esquecida nesta sessão.",
  `email.php:108-111`) e no fim da sessão. No app: cifrada no Redis com
  chave que não está no Redis (DMS4, XMS14); nunca em log, auditoria ou
  mensagem de erro.
- **MS92** — Conexão: no app, no **IP já conferido**, com o nome no SNI e na
  conferência do certificado (rede segura do núcleo); o PHP conecta pelo
  nome e resolve de novo (PDMS3).
- **MS93** — IMAP (`ImapCliente.php:52-102`): saudação `* OK`; `ssl` direto
  ou `STARTTLS` antes de tudo; `LOGIN` com usuário e senha entre aspas
  (escapados `\` e `"`, sem CR/LF); verificação de certificado ligada; o
  registro de diagnóstico omite as credenciais.
- **MS94** — `SELECT` da caixa configurada; o total vem de `EXISTS`
  (`ImapCliente.php:104-113`).
- **MS95** — Lista das 25 mais recentes (`listar`, `ImapCliente.php:139-173`;
  `email.php:181`): UID, lida, De, Assunto ("(sem assunto)"), data sem o dia
  da semana; mais novas primeiro; não lidas em negrito; data em d/m H:i.
- **MS96** — Ler (`mensagem`, `ImapCliente.php:175-219`): `UID FETCH
BODY.PEEK[]`, corte em 2 MiB com aviso "truncada", marca `\Seen` depois.
  No app a busca é parcial (`BODY.PEEK[]<0.2097152>`), sem o recuo que
  dessincroniza a conexão (PDMS12; XMS24).
- **MS97** — MIME (`Mime.php`): separa cabeçalho e corpo (`\r\n\r\n` ou
  `\n\n`); cabeçalhos com continuação, primeiro vence, chaves minúsculas;
  `=?…?=` decodificado; endereços; partes até 8 níveis, fronteira com a
  caixa original; anexo = `attachment` ou com nome e não `text/*`; corpo
  base64/quoted-printable; charset convertido para UTF-8 (UTF-8 válido é
  mantido; desconhecido não derruba); caracteres de controle limpos; texto
  do HTML quando não há parte de texto. Contrato de saída:
  `Meu.MensagemLida`.
- **MS98** — HTML exibido **sanitizado** (`email.php:381`,
  `HtmlSanitizer::clean`); no app, além disso, imagens remotas bloqueadas
  com aviso (XMS7) — só fica imagem `data:image/…`; qualquer outra forma
  (com barra invertida, sem as barras, com tab ou quebra no meio) é
  bloqueada, e o aviso aparece também quando o filtro tira `url(…)`,
  `background`, `poster` ou `srcset` — e o `style` fica só com as
  propriedades de uma lista de permitidas (cor, fundo sem imagem, fonte,
  texto, margem e recuo não negativos, borda, tamanho, tabela, lista; os
  comentários CSS saem antes de separar as declarações) e o atributo
  `class` sai; a caixa da tela contém até um `position: fixed`, é um papel
  claro fixo em qualquer tema e deixa a tabela de largura fixa rolar para o
  lado (revisão 1, seg1-02, seg1-03, web1-07; revisão 2, seg2-05, web2-02,
  web2-03; XMS26). HTML acima de 20 000 nós estimados ou 512 KiB não é
  sanitizado: vem o texto, com aviso (revisão 2, carga2-04; XMS37).
- **MS99** — Sem HTML, o texto com quebras; mensagem cortada mostra o aviso.
- **MS100** — Anexos **só listados** (nome, tamanho) com "baixe pelo
  webmail"; nunca baixados nem guardados. Teto do app: 50 listados, nome em 255.
- **MS101** — Erro com "recusad" na mensagem tranca a caixa
  (`email.php:190-194`); a mensagem de erro aparece sem a senha.
- **MS102** — `ultimo_ok` gravado a cada abertura bem-sucedida.
- **MS103** — Responder (`email.php:114-166`): caixa trancada → "A caixa está
  trancada."; destinatário e-mail válido e corpo não vazio → senão "Confira
  o destinatário e escreva a resposta."; host SMTP público → senão
  "Servidor SMTP inválido: reconfigure a caixa com um endereço público.".
- **MS104** — Assunto "Re: " uma vez (tira um prefixo re/res/rv/enc/fw/fwd,
  corta em 180) e a citação "\n\nEm d/m/Y às H:i, NOME escreveu:\n> …" com
  até 40 linhas e "[...]" (`lib.php:488-508`). Contratos:
  `Meu.assuntoDeResposta`, `Meu.citarMensagem`.
- **MS105** — Envio pelo **SMTP da própria pessoa** (host, porta,
  segurança, usuário e senha da sessão), corpo HTML com o texto escapado e
  quebras (`nl2br(core_e(corpo))`), remetente com o nome do usuário
  (`email.php:136-150`); "Resposta enviada para X.". No app, pelo cliente
  SMTP do núcleo (`nucleo/email/smtp.ts`), no IP conferido.
- **MS106** — Falha: "Não consegui enviar: MOTIVO" com a senha trocada por
  "(senha omitida)" (`email.php:157-165`).
- **MS107** — Auditoria de abrir e responder: no app só ids e o resultado
  (XMS2).
- **MS108** — Textos da tela: instruções da senha de aplicativo do Zoho com
  link, aviso de página por http, "Nenhuma mensagem." (`email.php:225-343`).
- **MS109** — Tetos do cliente IMAP: 20 s por operação
  (`meu_email_conectar`), prazo renovado por comando, literais `{n}` lidos
  por tamanho com teto, resposta com mais de 20 000 linhas recusada
  (`ImapCliente.php:227-275`). No app, além disso (revisão 1, seg1-01,
  carga1-02, carga1-03, carga1-04; XMS24): orçamento de **bytes** por
  resposta contado na chegada (1 MiB por comando, 4 MiB na lista com 128 KiB
  de cabeçalhos guardados, 3 MiB na leitura), literal acima do orçamento
  recusado antes de ler, prazo total de 60 s por conversa, STARTTLS com o
  mesmo prazo, e no máximo 2 conversas por pessoa e 16 no processo (429
  "A caixa de e-mail já está sendo consultada; tente de novo em
  instantes.").
- **MS110** — No app, cliente IMAP e leitor MIME próprios, portados do PHP
  (DMS5).

### 2.8 Assistente — tela da pessoa (MS111–MS125)

- **MS111** — Exige `assistente.usar`; desligado → 404 "O assistente não
  está ligado nesta instalação. Um administrador pode ligá-lo em
  Administração › Assistente." (`assistente.php:17-23`). Ligado =
  `ia.ativo = '1'` e chave legível (`Assistente.php:71-95`); no app também
  exige a lista de modelos (DMS6).
- **MS112** — O item do menu só aparece com o Assistente ligado (MS5); o
  menu consulta a configuração.
- **MS113** — Três funções, com rótulo, ajuda e instrução de sistema do PHP
  (`assistente.php:32-58`): organizar ("Transformar anotação em tarefas",
  texto livre), resumir ("Resumir minhas solicitações abertas", dados do
  portal), responder ("Rascunhar uma resposta", texto livre + intenção);
  função desconhecida → organizar. Contrato: `Meu.DEFINICOES_FUNCOES`.
- **MS114** — Resumir monta uma linha por pedido **recebido e aberto**:
  "- TÍTULO (pedido por um colega, prioridade P, prazo d/m/Y, situação S)";
  **o nome de quem pediu não vai** (`assistente.php:72-90`).
- **MS115** — Responder com intenção: "MENSAGEM RECEBIDA:\n…\n\nO QUE
  RESPONDER:\n…" (`assistente.php:99-103`).
- **MS116** — Vazio: "Escreva ou cole o texto." ou "Não há nada para
  resumir: você não tem solicitações abertas." (`assistente.php:105-110`).
- **MS117** — Marcas sensíveis (`Assistente.php:164-188`): CPF pontuado ou 11
  dígitos isolados; 15 dígitos (Cartão Nacional de Saúde); palavras
  prontuário, paciente, leito, CID-10, diagnóstico, internação (sem
  diferenciar maiúsculas, com acento). Contrato: `Meu.marcasSensiveis`
  (diferencial no §7.1).
- **MS118** — Com marca e sem "Confirmo que não há dado de paciente neste
  texto", **para antes de enviar** e mostra os avisos; confirmado, segue e
  audita `ia.envio_com_marca` com a função e as marcas, sem o texto
  (`assistente.php:118-128`).
- **MS119** — O texto mostrado antes de sair é **exatamente** o que sai
  (XMS9), já cortado em 24 000 caracteres com aviso (XMS10).
- **MS120** — Chamada: instrução de sistema da função, o texto como mensagem
  do usuário, `max_tokens` 1 500 (faixa 256..8 000), tempo total 60 s, uma
  tentativa (`Assistente.php:241-275`). No app pelo SDK oficial (DMS7).
- **MS121** — Erros com os textos do PHP (`Assistente.php:216-232`,
  `277-328`): desligado, sem texto, teto atingido, sem rede, resposta não
  JSON, 401, 402, 404, 413, 429, ≥ 500, outros com a mensagem da API.
  Contrato: `Meu.ERROS_ASSISTENTE`, `Meu.explicarErroHttp`.
- **MS122** — Resposta = os blocos de texto concatenados e aparados; vazia
  com `stop_reason` 'refusal' → "O modelo recusou responder a este pedido.",
  senão "A resposta veio vazia." (`Assistente.php:290-301`).
- **MS123** — "Resta US$ X no mês" quando há teto (`assistente.php:142-149`).
- **MS124** — Textos da tela: "A resposta aparece aqui.", "Confira antes de
  usar…", o aviso de que o texto sai do hospital.
- **MS125** — **Nada do texto enviado nem da resposta** vai a `ia_uso`, à
  auditoria ou ao log (o PHP só registra contagens; no Node também: N9).

### 2.9 Assistente — custo, teto e registro (MS126–MS132)

- **MS126** — Modelos e preços (centavos de dólar por milhão de tokens de
  entrada e de saída) vêm da configuração no app (DMS6); o modelo gravado
  fora da lista vira o primeiro da lista (XMS12; no PHP, um padrão fixo,
  `Assistente.php:107-111`).
- **MS127** — Custo em milésimos de centavo = round((entrada × preço de
  entrada + saída × preço de saída) / 1000), meio para longe do zero
  (`Assistente.php:147-152`); falha **depois** de sair custa a estimativa
  ceil(caracteres/4) tokens de entrada (`Assistente.php:204-213`). No app
  (revisão 2, seg2-02; XMS40): resposta 200 sem texto com o `usage` custa o
  uso real; falha sem saber se houve cobrança (tempo esgotado, conexão
  caída, corpo 200 ilegível) fica com a reserva do custo máximo; recusa da
  API com status continua com a estimativa do PHP.
- **MS128** — Teto mensal em centavos (`ia.teto_centavos`, padrão 2 000,
  0 = sem teto); gasto do mês = soma de `milicentavos` desde o dia 1º às
  00:00 **sem filtrar `ok`**; saldo = teto − floor(gasto/1000), nunca
  negativo (`Assistente.php:114-145`); saldo ≤ 0 recusa antes de sair.
- **MS129** — No app, conferir o teto e reservar o custo são **atômicos**
  (trava com `Nucleo.SQL_NOME_DA_TRAVA` e linha de reserva antes de sair;
  DMS8, XMS13); teste de corrida (§7.3). A reserva é o custo **máximo** da
  chamada — entrada pelos bytes UTF-8 do sistema e do texto mais 64 tokens
  de envelope (um token nunca cobre menos de um byte), saída pelo
  `max_tokens` — e a chamada só sai se o saldo exato do mês (teto × 1000 −
  gasto) cobrir a reserva (revisão 1, carga1-06; XMS29).
- **MS130** — `ia_uso`: user_id, função (40), modelo (60), tokens de entrada e
  de saída, milicentavos, caracteres enviados, ok, erro (255), ms
  (`Assistente.php:331-345`). No app o erro guarda só a categoria fixa
  (XMS11).
- **MS131** — Resumo do mês: chamadas, centavos (floor), tokens (entrada +
  saída), falhas (`ok = 0`) (`Assistente.php:348-363`).
- **MS132** — Chave da API cifrada com a chave do app no formato do
  `MailSecret` (v1, AES-256-GCM), ilegível = desligado e avisado
  (`Assistente.php:76-104`). No app: `nucleo/email/segredo.ts` (mesmo
  formato; a chave gravada pelo PHP é lida com a mesma `APP_KEY`).

### 2.10 Administração "Assistente (IA)" (MS133–MS140)

- **MS133** — Tela só do administrador global, no menu entre "E-mail" e
  "Auditoria", ícone `bi-stars` (`admin.php`; AD26 do porte da
  administração).
- **MS134** — Salvar (`admin_assistente.php:20-52`): chave em branco mantém
  a guardada; "remover" apaga e desliga; auditoria `ia.chave` com os textos
  "Chave da API do assistente atualizada"/"… removida"; modelo fora da lista
  vira o padrão; teto preso em 0..1 000 000; ligar sem chave → aviso "O
  assistente não foi ligado: falta a chave da API." e fica desligado;
  auditoria `ia.config` (ativo, modelo); "Configuração do assistente
  salva.".
- **MS135** — "Testar a conexão" manda o texto de teste pedindo 100 tokens —
  que a faixa do `perguntar` (256..8 000) sobe para **256**, no PHP e no
  app — e mostra
  "Funcionou. A API respondeu: "…160 caracteres…" (N tokens de entrada, M de
  saída, X ms)." ou o erro (`admin_assistente.php:55-75`); o teste entra em
  `ia_uso` (função 'teste') e no teto.
- **MS136** — Tela: os quatro avisos, a chave em campo de senha (nunca
  mostrada; marcador de "guardada"), aviso de `APP_KEY` de exemplo, o
  modelo com rótulo e o preço "US$ x / US$ y por milhão (entrada/saída)",
  o teto com "US$ X por mês." ou "Sem teto — desaconselhado.".
- **MS137** — "Uso deste mês": barra com cor ≥ 90 % perigo, ≥ 70 % alerta,
  chamadas, gasto estimado, tokens, falhas.
- **MS138** — No app a tela também edita a lista de modelos e preços
  (DMS6); sem lista, a tela avisa que o Assistente está indisponível.
- **MS139** — Desligado por padrão: sem `ia.ativo = '1'` não há chamada
  (DMS2).
- **MS140** — Endpoint fixo da API do fornecedor em produção; servidor falso
  local só nos testes, injetado pelo código do teste (DMS7).

## 3. Superfície nova

### 3.1 Rotas da API (`/app/api`)

Do módulo (`defineModule` com `slug: 'meu'`; todas autenticadas, com o
escopo do MS3 e as permissões do MS8):

| Método e rota                                       | O que faz                                              | Requisitos  |
| --------------------------------------------------- | ------------------------------------------------------ | ----------- |
| `GET /meu/hoje`                                     | saudação, data, alertas, agenda do dia, tarefas, notas | MS10–MS13   |
| `GET /meu/agenda?vista&ref&semana`                  | período, rótulo, total e compromissos                  | MS21–MS29   |
| `GET /meu/agenda/eventos/:id`                       | um compromisso, para editar (etapa API)                | MS31, MS34  |
| `POST /meu/agenda/eventos`                          | criar                                                  | MS30–MS32   |
| `PUT /meu/agenda/eventos/:id`                       | editar                                                 | MS31, MS34  |
| `DELETE /meu/agenda/eventos/:id`                    | excluir                                                | MS34        |
| `GET /meu/notas?arquivadas`                         | lista e contador de arquivadas                         | MS40, MS42  |
| `GET /meu/notas/:id`                                | uma nota, para editar (etapa API)                      | MS37–MS39   |
| `POST /meu/notas`, `PUT /meu/notas/:id`             | criar, editar                                          | MS37–MS39   |
| `POST /meu/notas/:id/fixar`, `/arquivar`            | alternar                                               | MS41        |
| `DELETE /meu/notas/:id`                             | excluir                                                | MS43        |
| `GET /meu/tarefas`                                  | abertas e 20 concluídas                                | MS50        |
| `GET /meu/tarefas/:id`                              | uma tarefa, para editar (etapa API)                    | MS47        |
| `POST /meu/tarefas`, `PUT /meu/tarefas/:id`         | criar, editar                                          | MS47        |
| `PUT /meu/tarefas/:id/situacao`                     | aberta, fazendo, concluída                             | MS49        |
| `DELETE /meu/tarefas/:id`                           | excluir                                                | MS51        |
| `GET /meu/solicitacoes?aba&todas`                   | lista e pendentes                                      | MS55–MS57   |
| `GET /meu/solicitacoes/:id`                         | detalhe com respostas do formulário                    | MS65, MS66  |
| `GET /meu/pessoas?q`                                | busca de pessoas para pedir                            | MS58        |
| `POST /meu/solicitacoes`                            | pedir                                                  | MS59        |
| `POST /meu/solicitacoes/:id/resposta`               | aceitar, recusar, concluir                             | MS60–MS63   |
| `POST /meu/solicitacoes/:id/cancelar`               | cancelar                                               | MS64        |
| `GET /meu/formularios`                              | meus e de outras pessoas                               | MS72, MS73  |
| `GET /meu/formularios/:id`                          | o meu, para editar (usos, perguntas)                   | MS76, MS77  |
| `POST /meu/formularios`, `PUT /meu/formularios/:id` | salvar                                                 | MS75–MS77   |
| `DELETE /meu/formularios/:id`                       | excluir                                                | MS78        |
| `GET /meu/formularios/:id/responder`                | o de outra pessoa, para preencher                      | MS79, MS80  |
| `POST /meu/formularios/:id/envios`                  | enviar                                                 | MS81–MS84   |
| `GET /meu/email`                                    | configuração (sem senha), aberta?, conexão segura?     | MS85, MS90  |
| `PUT /meu/email/conta`                              | configurar                                             | MS86–MS89   |
| `POST /meu/email/abrir`, `/trancar`                 | senha na sessão; esquecer                              | MS90, MS91  |
| `GET /meu/email/mensagens`                          | 25 mais recentes                                       | MS95        |
| `GET /meu/email/mensagens/:uid`                     | ler (marca lida)                                       | MS96–MS101  |
| `POST /meu/email/mensagens/:uid/resposta`           | responder pelo SMTP da pessoa                          | MS103–MS107 |
| `GET /meu/assistente`                               | funções, ligado, saldo                                 | MS111–MS113 |
| `POST /meu/assistente/previa`                       | texto exato, marcas, assinatura                        | MS114–MS119 |
| `POST /meu/assistente/envio`                        | chamada com a prévia assinada                          | MS118–MS125 |

Da administração (registradas com as outras em `contextos/autenticado.ts`,
só administrador global):

| Método e rota                  | O que faz                               | Requisitos   |
| ------------------------------ | --------------------------------------- | ------------ |
| `GET /admin/assistente`        | configuração (sem a chave) e uso do mês | MS133–MS138  |
| `PUT /admin/assistente`        | salvar                                  | MS134, MS138 |
| `POST /admin/assistente/teste` | testar a conexão                        | MS135        |

Respostas (etapa API): as de gravação devolvem o registro gravado
(`NotaResposta` no fixar e no arquivar, `TarefaResposta` na situação) ou
`{ id }` na criação; as recusas, `{ erro, mensagem }` com o texto do PHP —
404 para registro de outra pessoa ou inexistente (XMS17), 409 para
transição inválida, formulário congelado, formulário da própria pessoa
(`formulario_seu`, o "Este formulário é seu…" que o PHP mostra ao
redirecionar), prévia vencida (`previa_vencida`) e teto do Assistente
(`teto`), 422 para validação (inclusive "confirmar as marcas"), 502 para os
erros da API de IA (o texto do MS121). Contratos em
`packages/shared/src/meu/*.ts` (`AssistenteTela`, `PreviaResposta`,
`EnvioResposta`, `ConfiguracaoAssistenteResposta`,
`GravacaoAssistenteResposta`, `TesteAssistenteResposta`).

Corpo sigiloso: `POST /meu/email/abrir` (senha), `PUT /admin/assistente`
(chave) e as duas rotas de envio do Assistente (texto) nunca entram em log
— nem o corpo nem o erro serializado (`serializarErro` do núcleo; teste no
§7.5). Respostas de toda rota do Meu espaço com `Cache-Control: no-store`
(DMS11).

### 3.2 Rotas da web

`/meu` (Hoje), `/meu/agenda`, `/meu/tarefas`, `/meu/notas`,
`/meu/solicitacoes`, `/meu/formularios`, `/meu/formularios/:id/responder`,
`/meu/email`, `/meu/assistente` e `/admin/assistente`. As telas ficam em
pedaços carregados sob demanda (DMS12).

### 3.3 Tarefa do agendador

| Comando                              | Cadência                          | Saída (só números)                       |
| ------------------------------------ | --------------------------------- | ---------------------------------------- |
| `node dist/tarefas.js meu-lembretes` | a cada 5 min (`OnCalendar=*:0/5`) | `meu-lembretes: avisos=N compromissos=M` |

Executor único (§8.5 do plano), trava por tarefa, registro
`tarefas.meu-lembretes.ultima_execucao`, marca d'água `meu.lembretes.ate`
gravada na mesma transação dos avisos (DMS1). Saída, journal e registro só
com contagens — nunca título, local ou nome (decisão de 23/12, teste no
§7.2).

### 3.4 Tradutor de endereços antigos

| Endereço antigo (`index.php?…`)                           | Destino no app                      |
| --------------------------------------------------------- | ----------------------------------- |
| `m=meu` ou `m=meu&page=hoje`                              | `/meu`                              |
| `m=meu&page=agenda[&vista][&ref][&semana][&dia][&editar]` | `/meu/agenda?…` (mesmos parâmetros) |
| `m=meu&page=tarefas[&editar]`                             | `/meu/tarefas?…`                    |
| `m=meu&page=notas[&arquivadas][&editar]`                  | `/meu/notas?…`                      |
| `m=meu&page=solicitacoes[&aba][&todas][&ver][&nova][&q]`  | `/meu/solicitacoes?…`               |
| `m=meu&page=formularios[&editar][&novo]`                  | `/meu/formularios?…`                |
| `m=meu&page=formulario&id=N`                              | `/meu/formularios/N/responder`      |
| `m=meu&page=email[&config][&ver]`                         | `/meu/email?…`                      |
| `m=meu&page=assistente[&funcao]`                          | `/meu/assistente?…`                 |
| `m=admin&a=assistente`                                    | `/admin/assistente`                 |
| `m=admin&a=assistente_save` / `assistente_test`           | sem destino (só POST)               |
| `m=meu&page=<outra>`                                      | sem destino (o PHP dá 404; DMS13)   |

Os parâmetros são copiados só quando batem o formato (números, datas
AAAA-MM-DD, valores da lista); o resto é descartado. Teste no
`nucleo-tradutor` (§7.3).

### 3.5 Configuração nova

| Chave (settings) ou variável                            | O que é                                                     | Padrão                            |
| ------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------- |
| `ia.ativo`, `ia.chave`, `ia.modelo`, `ia.teto_centavos` | as do PHP, mesmo formato                                    | desligado; teto 2 000             |
| `ia.modelos` (settings)                                 | lista JSON `[{id, rotulo, entrada, saida}]` editada na tela | ausente (Assistente indisponível) |
| `IA_MODELOS` (ambiente)                                 | a mesma lista, usada se `ia.modelos` estiver ausente        | ausente                           |
| `meu.email.ativo` (settings)                            | interruptor da caixa pessoal                                | '1' (como no PHP)                 |
| `MEU_EMAIL_PORTAS_IMAP`, `MEU_EMAIL_PORTAS_SMTP`        | portas de saída permitidas                                  | 993,143 e 465,587                 |
| `meu.lembretes.ate` (settings)                          | marca d'água da tarefa de lembretes                         | criada na primeira rodada         |

### 3.6 Onde mora o código (para as etapas seguintes)

- API do módulo: `apps/api/src/modulos/meu/` (índice com `defineModule`,
  rotas por assunto, `enderecosAntigos.ts`, `lembretes.ts` da tarefa,
  `email/imap.ts` e `email/mime.ts` portados, a tela do Assistente da
  pessoa sobre o serviço do núcleo).
- Serviço do Assistente (N9): `apps/api/src/nucleo/assistente/`
  (configuração e chave cifrada, lista de modelos da configuração, cliente
  do SDK, custo, reserva atômica do teto e registro em `ia_uso`).
- Administração: serviço em `apps/api/src/admin/assistente.ts` e rotas em
  `apps/api/src/rotas/admin/assistente.ts`, no padrão das outras telas do
  admin (`admin/email` com `rotas/admin/email.ts`).
- Núcleo (mudanças delimitadas, com teste próprio): o menu do módulo passa a
  poder consultar a configuração (gancho opcional assíncrono no
  `defineModule`, chamado por `modulosDoUsuario`) para o item do
  Assistente; o `ArmazemSessoes` ganha um campo extra cifrado por sessão
  (guardar, ler, apagar; escrito só com sessão viva) para a senha da caixa.
- Web: `apps/web/src/paginas/meu/` e `paginas/admin/assistente/` em pedaços
  próprios; `menus.ts` com "Assistente (IA)" entre "E-mail" e "Auditoria" e
  `/admin/assistente` → chave `assistente`; o componente de perguntas
  generalizado (DMS9).

## 4. Decisões

Escolhas **aprovadas pelo dono em 27/12/2026** (DMS1, DMS2 e DMS6, na
resposta "Aprovo" às três escolhas do Meu espaço; `migracao-total.md` §10,
itens 5 e 21), padrões **a confirmar pelo dono** (DMS3, DMS4, DMS8 e
DMS11) e decisões técnicas desta etapa.

- **DMS1 — Lembrete da agenda (aprovado pelo dono em 27/12/2026).** Vira
  aviso no sino pela tarefa `meu-lembretes` do agendador (executor único, timer
  próprio a cada 5 minutos, trava, fuso de São Paulo). A rodada pega os
  compromissos com `lembrete_em` em (marca d'água, agora] — com a janela
  limitada às últimas 24 h depois de uma parada — manda um aviso por
  compromisso e grava a nova marca d'água **na mesma transação** dos avisos:
  sem disparo repetido, nem depois de uma queda no meio. Lembrete cujo
  horário já tinha passado quando o compromisso foi salvo **dispara** na
  rodada seguinte se ainda estiver depois da marca d'água (a rodada
  anterior, até 5 minutos atrás), e não dispara se for anterior a ela
  (revisão 1, fid1-03; teste em `meu-lembretes`). Sem coluna nova no banco. **Troca:** "tirar o campo da tela" =
  não instalar o timer e esconder o campo Lembrete (o dado gravado fica).
- **DMS2 — Cortes (aprovado pelo dono em 27/12/2026).** O Assistente e a
  caixa de e-mail pessoal são portados inteiros, cada um atrás de um interruptor:
  o Assistente nasce **desligado** (`ia.ativo`), o e-mail nasce **como no
  PHP** (ligado, com as permissões; `meu.email.ativo = '1'`). **Troca:**
  desligar o interruptor esconde o item do menu e responde 404 nas rotas.
- **DMS3 — Saída de rede do e-mail (padrão a confirmar pelo dono).** Aceitar
  IMAP/SMTP de qualquer host **público**, com a trava de SSRF ao salvar e ao
  conectar, conectando no IP conferido. As portas aceitas são as da lista
  configurada (padrão 993 e 143 para IMAP, 465 e 587 para SMTP), as mesmas
  que o Deploy abre na regra de saída do firewall do VPS; com o interruptor
  do e-mail desligado, o Deploy fecha essa saída. **Troca:** lista de hosts
  fixa (ex.: só o provedor da instituição) = uma variável a mais e o mesmo
  conferidor.
- **DMS4 — Senha da caixa (padrão a confirmar pelo dono).** Nunca no banco.
  Fica num campo próprio do hash da sessão no Redis (`sess:<h>`), cifrada
  com AES-256-GCM e chave derivada (HKDF) da `APP_KEY` com o id **cru** da
  sessão como sal (que só existe no cookie) e o id do usuário na
  informação — quem lê o Redis não lê a senha. Escrita só se a sessão
  existir; apagada no "Trancar", no logout e na expiração (vai junto com a
  sessão); nunca em log, auditoria ou mensagem de erro.
- **DMS5 — Cliente IMAP e leitor MIME próprios.** Porte do `ImapCliente` e
  do `Mime` em vez de biblioteca: a superfície é pequena (conectar com TLS
  ou STARTTLS, LOGIN, SELECT, FETCH de cabeçalhos, FETCH parcial do corpo,
  STORE `\Seen`, LOGOUT), cada byte tem teto, cada comando tem prazo, a
  conexão vai ao IP conferido com o nome no SNI, não há registro nem proxy
  embutidos, e o porte permite o diferencial contra o `Mime::mensagem` do
  PHP com o mesmo corpus. As bibliotecas maduras olhadas (cliente IMAP e
  leitor MIME populares do ecossistema Node) trazem árvores grandes de
  dependências (registro, envio, conversões) e saídas diferentes das do
  PHP — que teriam de ser normalizadas de volta. O envio usa o cliente SMTP
  do núcleo (`nucleo/email/smtp.ts`), já com a rede segura. O app já tem um
  cliente IMAP mínimo no teste de recebimento da administração
  (`apps/api/src/admin/email/caixa.ts`: conexão com `node:tls` no IP
  conferido pelo `conferidorDeDestino`, nome no SNI, `decodificarCabecalho`
  dos `=?…?=`, `ocultarSegredos` nas mensagens de erro): o porte reaproveita
  essas peças em vez de reescrevê-las; se a etapa API levar a parte comum
  para o núcleo (`nucleo/email/`), o teste da tela do admin continua verde
  sem mudança de comportamento.
- **DMS6 — Modelos e preços (aprovado pelo dono em 27/12/2026).** Vêm da
  configuração, nunca do repositório: `ia.modelos` no banco, editada na tela
  de administração, e `IA_MODELOS` no ambiente do servidor como reserva. Sem
  lista, o Assistente fica indisponível (menu sem o item, rotas 404) e a
  tela da administração avisa. O modelo gravado fora da lista vira o
  primeiro dela. O custo segue a conta do PHP (MS127), e o diferencial lê a
  lista do PHP em tempo de execução (§7.1). Na virada, a lista é copiada de
  `core/src/Assistente.php`, função `modelos()` (§12.4).
- **DMS7 — Cliente da API.** SDK oficial TypeScript do fornecedor
  (`@anthropic-ai/sdk`, versão exata, §11; desenho conferido com o guia de
  TypeScript do skill da API do fornecedor, que a etapa API carrega de novo
  antes de escrever o cliente). O
  construtor recebe tudo explícito, para nada vir do ambiente do processo:
  `apiKey` (a chave decifrada só na hora da chamada; com uma credencial
  passada em código o SDK não lê `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`
  nem perfil), `baseURL` fixo da API (constante no código; passado, o SDK
  não lê `ANTHROPIC_BASE_URL`), `timeout: 60_000` (milissegundos no SDK
  TypeScript; o PHP tem 60 s no total), `maxRetries: 0` (uma tentativa,
  como o PHP; o padrão do SDK é 2), `logLevel: 'off'` (o SDK leria
  `ANTHROPIC_LOG` e, em `debug`, registraria pedido e resposta) e
  `openTelemetry: { traces: false, propagation: false }` (sem spans nem
  cabeçalho de rastreio). O SDK ainda lê `ANTHROPIC_CUSTOM_HEADERS`: o
  `webapp.env` não define nenhuma variável `ANTHROPIC_*` (conferido no teste
  de implantação na etapa Deploy). A requisição repete a do PHP: instrução de
  sistema, uma mensagem do usuário, `max_tokens` da função; sem amostragem
  (a versão da API que o SDK manda recusa), sem `thinking` (omitido: cada
  modelo usa o próprio padrão, como no PHP), sem `effort` e sem fallbacks no
  servidor — a resposta tem de vir do modelo configurado, cujo preço entra
  na conta do custo (MS127), e o PHP não manda nada disso. O raciocínio que
  o modelo fizer conta dentro do `max_tokens` e nos tokens de saída
  cobrados; a etapa API mede, com o servidor falso e a lista fictícia, o
  caso `stop_reason` 'max_tokens' sem texto (cai em "A resposta veio
  vazia.", como no PHP). Versão da API e cabeçalho da chave: XMS18. Erros
  tipados do SDK mapeados para os textos do MS121, do mais específico ao
  mais geral (`APIConnectionTimeoutError` e `APIConnectionError` antes do
  genérico; 401, 402, 404, 413, 429 e ≥ 500 pelo `status` do `APIError`).
  Nos testes, um servidor falso local é passado ao construtor pelo próprio
  teste (nunca por variável de ambiente lida em produção).
- **DMS8 — Teto atômico (padrão a confirmar pelo dono).** Antes de sair:
  trava curta (`GET_LOCK` com `Nucleo.SQL_NOME_DA_TRAVA`), confere o saldo
  e grava uma linha de reserva em `ia_uso` com o custo **máximo** da
  chamada (entrada estimada pelo texto + `max_tokens` de saída, `ok = 0`,
  erro "Em andamento"), solta a trava e chama; na volta, a linha recebe o
  custo real e o resultado. Sem conseguir a trava em 5 s, recusa com o
  texto do teto. Uma queda no meio deixa a reserva (conservador). Teste de
  corrida com chamadas simultâneas.
- **DMS9 — Componente de perguntas.** A tela do construtor e do
  preenchimento reutiliza `componentes/perguntas/Perguntas.tsx` do RH,
  generalizado por propriedade com o conjunto de tipos e os rótulos (o Meu
  espaço tem "Texto longo" e não tem "Escala"); a regra de normalização e
  de conferência é a do Meu espaço (contratos do §9), porque difere da das
  pesquisas do RH em quatro pontos (opções repetidas, escolha sem opção vira
  texto, nota presa em 1..5, múltipla unida por " · ").
- **DMS10 — Auditoria só com ids.** As ações auditadas (MS17) gravam ids,
  situação, nomes das marcas e "ok"; nunca endereço de e-mail, host, título,
  texto ou nome.
- **DMS11 — Nada pessoal no navegador (padrão a confirmar pelo dono).**
  Respostas do Meu espaço com `no-store`; o service worker não as guarda; nada
  do módulo no `localStorage` (nem rascunho de nota ou de texto do
  Assistente).
- **DMS12 — Telas sob demanda.** As telas do Meu espaço e a da
  administração do Assistente ficam em pedaços carregados sob demanda; o
  pacote principal (perto de 2 052 384 bytes, teto 2 097 152) ganha só as
  rotas e o menu. O relatório da etapa Web mostra o antes e o depois.
- **DMS13 — Página antiga desconhecida** (`m=meu&page=<outra>`) não tem
  destino no tradutor (o PHP dava 404).

## 5. Divergências deliberadas

| Id    | O que muda                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Motivo                                                                         | Teste que prova                                                                                                                                                                                                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XMS1  | Contraparte inativa aparece com "(inativo)"; pedir a inativo e formulário de dono inativo continuam recusados                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | decisão de 23/12                                                               | integração `meu-solicitacoes` (inativo gravado aceito, novo recusado)                                                                                                                                                                                                                                |
| XMS2  | Auditoria de abrir/responder e-mail sem endereço, host ou destinatário (só ids e ok)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | LGPD (PDMS1)                                                                   | integração `meu-email` lê `audit_log` e procura o endereço                                                                                                                                                                                                                                           |
| XMS3  | Dia e prazo só AAAA-MM-DD de calendário real; hora só HH:MM; data da resposta idem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | defeito corrigido (PDMS13) e impossibilidade técnica (o `strtotime`)           | `shared/test/meu.test.ts` e diferencial do evento (datas válidas iguais)                                                                                                                                                                                                                             |
| XMS4  | Texto acima de 65 535 bytes (menos o conteúdo da nota, que é MEDIUMTEXT, MS37), resposta de formulário acima do TEXT (também a de múltipla escolha, revisão 1 seg1-05: antes 500), número fora do INT e construtor acima de 200 perguntas → 422 com aviso                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | defeito corrigido (PDMS14: erro do banco)                                      | integração (422 e nada gravado; `meu-organizacao`: seg1-05 e carga1-07)                                                                                                                                                                                                                              |
| XMS5  | Resposta só nas transições válidas; tarefa e pedido gravados numa transação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | integridade (PDMS4, PDMS5; MEU2)                                               | integração com POST forjado e corrida de dois "aceitar"                                                                                                                                                                                                                                              |
| XMS6  | Trava das perguntas conferida dentro da transação com a linha do formulário travada                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | perda de dado (PDMS6)                                                          | integração de corrida: salvar perguntas × enviar formulário                                                                                                                                                                                                                                          |
| XMS7  | HTML do e-mail sem imagens remotas (aviso "imagens bloqueadas")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | privacidade (PDMS8)                                                            | integração com mensagem de corpus e e2e (nenhuma requisição externa)                                                                                                                                                                                                                                 |
| XMS8  | 'nenhuma' não conecta; conexão no IP conferido; só portas da lista (a porta SMTP vazia, que vira 1 na normalização, é recusada ao salvar)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | segurança (PDMS2, PDMS3, PDMS16; DMS3)                                         | integração com resolvedor falso (troca de DNS) e servidor IMAP falso; a porta SMTP vazia: integração `meu-revisao2-email` (fid2-05)                                                                                                                                                                  |
| XMS9  | Prévia assinada: sai exatamente o texto mostrado (o PHP recalculava o resumo e não mostrava a intenção)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | transparência (PDMS10; MEU4)                                                   | integração: pedido muda entre prévia e envio, o enviado é o da prévia                                                                                                                                                                                                                                |
| XMS10 | Corte de 24 000 caracteres antes da prévia, com aviso                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | transparência (PDMS10)                                                         | integração com 24 001 caracteres                                                                                                                                                                                                                                                                     |
| XMS11 | `ia_uso.erro` só com a categoria fixa (sem a mensagem da API); nada do texto no log do Node                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | N9, LGPD (PDMS11)                                                              | integração com servidor falso devolvendo 400 com texto; captura do log                                                                                                                                                                                                                               |
| XMS12 | Lista de modelos e preços da configuração; fora da lista → primeiro da lista; sem lista → indisponível                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | regra do projeto (nenhum identificador versionado)                             | integração com lista fictícia; varredura do repositório no Integrar                                                                                                                                                                                                                                  |
| XMS13 | Teto mensal reservado antes de sair (atômico)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | defeito corrigido (PDMS9)                                                      | corrida: 20 chamadas simultâneas com saldo para 3                                                                                                                                                                                                                                                    |
| XMS14 | Senha da caixa cifrada na sessão do Redis, morre com a sessão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | segurança (DMS4)                                                               | integração: lê o hash da sessão e não acha a senha; logout apaga                                                                                                                                                                                                                                     |
| XMS15 | Lembrete da agenda dispara (aviso no sino)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | defeito corrigido (PDMS7; DMS1)                                                | integração da tarefa `meu-lembretes` (§7.2)                                                                                                                                                                                                                                                          |
| XMS16 | Hoje: "agora" compara data e hora completas; "tarefas com prazo vencido" conta todas as abertas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | defeito corrigido (PDMS15)                                                     | integração `meu-hoje` com plantão e 9 vencidas                                                                                                                                                                                                                                                       |
| XMS17 | Editar/excluir id de outra pessoa ou inexistente → 404 (o PHP ignorava em silêncio)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | API precisa de resposta                                                        | matriz de dois usuários (§7.3)                                                                                                                                                                                                                                                                       |
| XMS18 | Chamada à API de IA com o `anthropic-version` e o cabeçalho da chave do SDK (`Authorization: Bearer`), não os do PHP (`2023-06-01`, `x-api-key`); corpo igual                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | impossibilidade técnica (o SDK oficial fixa os dois; DMS7)                     | integração: o servidor falso confere método, caminho, cabeçalhos e corpo                                                                                                                                                                                                                             |
| XMS19 | O link do aviso (pedido, resposta, formulário, lembrete) é gravado relativo, `index.php?m=meu&…`, sem o host                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | o tradutor do sino lê o relativo; o host do PHP não existe no app (NC16)       | diferencial `meu-fluxos` (o link do PHP sem o host é igual ao do app)                                                                                                                                                                                                                                |
| XMS20 | Quebra de linha e NUL no título do aviso viram espaço                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | o título do aviso é uma linha (o sino corta e mostra numa linha)               | integração `meu-organizacao` (título com quebra)                                                                                                                                                                                                                                                     |
| XMS21 | Cabeçalho de e-mail com bytes de 8 bits crus (UTF-8 sem `=?…?=`, RFC 6532) é lido como UTF-8; o PHP descarta esses bytes ("Vírgula" vira "Vrgula")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | defeito corrigido (PDMS19)                                                     | diferencial `meu-funcoes` (corpus MIME, mensagem 3)                                                                                                                                                                                                                                                  |
| XMS22 | Construtor e preenchimento dos formulários com o visual do componente das pesquisas do RH (cartões numerados, interruptor de obrigatória, escolha em lista de opções, Sim/Não em botões, nota em estrelas); a obrigatória sem resposta é avisada na própria pergunta ("Esta pergunta é obrigatória.", com o foco nela), não pelo balão do navegador do PHP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | DMS9 (reaproveitar, não reescrever)                                            | e2e `meu-pedidos` (montar com cinco tipos, preencher, receber)                                                                                                                                                                                                                                       |
| XMS23 | Host do e-mail em CGNAT (100.64.0.0/10), nas faixas de documentação (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24) e de teste de rede (198.18.0.0/15) é recusado; o PHP grava                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | segurança (DMS3; a lista do núcleo)                                            | diferencial `meu-fluxos` (o PHP grava, o app recusa)                                                                                                                                                                                                                                                 |
| XMS24 | IMAP com orçamento de bytes por resposta (1 MiB; 4 MiB na lista; 3 MiB na leitura), literal acima do orçamento recusado antes de ler, prazo total de 60 s, STARTTLS com prazo, 2 conversas por pessoa e 16 no processo (429); a leitura é parcial, sem o recuo do PHP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | disponibilidade (PDMS12; revisão 1 seg1-01, carga1-02/03/04)                   | unidade `meu-imap-tetos` (servidor hostil num processo filho com 256 MB)                                                                                                                                                                                                                             |
| XMS25 | `htmlParaTexto` e o separador de endereço do leitor MIME em tempo linear, com a mesma saída das expressões do PHP; onde o PCRE do PHP desiste e devolve o HTML sem converter, o app converte                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | disponibilidade (PDMS22; revisão 1 carga1-01)                                  | unidade `meu-mime-linear` (2 MiB hostis abaixo de 200 ms; equivalência sorteada com as expressões antigas)                                                                                                                                                                                           |
| XMS26 | HTML do e-mail só com os estilos de uma lista de permitidas (sem `position`, `z-index`, deslocamentos, `inset`, `transform` nem margem negativa; comentários CSS fora antes de comparar) e sem `class` (revisão 2, seg2-05); imagem só `data:image/…` (outras formas bloqueadas); "imagens bloqueadas" também quando o filtro tira `url(…)`, `background`, `poster`, `srcset`; a caixa da tela contém um `position: fixed`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | segurança (PDMS20; revisão 1 seg1-02, seg1-03, web1-07)                        | unidade `meu-email-html-rede` e e2e `meu-revisao1`                                                                                                                                                                                                                                                   |
| XMS27 | Faixas especiais do IPv6 recusadas na trava de SSRF (::/96, ::ffff:0:0:0/96, 64:ff9b::/96, 64:ff9b:1::/48, 100::/64, 2001::/32, 2001:db8::/32, 2002::/16, 3fff::/20, fe80::/10, fec0::/10, ff00::/8; fc00::/7 interna) e na lista de redes internas do systemd                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | segurança (PDMS21; revisão 1 seg1-04, núcleo)                                  | unidade `meu-email-html-rede` (cada faixa, a exceção e a lista do deploy)                                                                                                                                                                                                                            |
| XMS28 | Lista de solicitações em páginas de 200 ("Ver mais"), sem a mensagem e a resposta; empate da ordem pelo id                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | disponibilidade (PDMS23; revisão 1 carga1-05)                                  | integração `meu-organizacao` (3 500 pedidos de 60 KB: página abaixo de 1 MB)                                                                                                                                                                                                                         |
| XMS29 | Reserva do teto pelo custo máximo (bytes UTF-8 do sistema e do texto + `max_tokens`); recusa quando o saldo exato não cobre a reserva (o PHP recusa só com saldo ≤ 0)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | defeito corrigido (PDMS9; revisão 1 carga1-06)                                 | integração `meu-assistente` (20 simultâneas em CJK com uso alto: gasto ≤ saldo)                                                                                                                                                                                                                      |
| XMS30 | A estimativa da falha depois de sair e os caracteres enviados contam o texto já cortado em 24 000                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | defeito corrigido (PDMS17)                                                     | integração `meu-assistente` (24 001 caracteres: `chars_enviados` = 24 000)                                                                                                                                                                                                                           |
| XMS31 | A tela da caixa oferece só as seguranças que a gravação aceita (IMAP: SSL/TLS e STARTTLS; SMTP: SSL e TLS), sem "Nenhuma"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | defeito corrigido (PDMS18)                                                     | a lista de opções da tela (`Email.tsx`); a gravação recusa o resto (`Meu.normalizarConta`, diferencial da conta)                                                                                                                                                                                     |
| XMS32 | Notas e tarefas abertas em páginas por orçamento de bytes (até 100 notas ou 200 tarefas e 4 MiB de texto por página; o primeiro item vai sempre) com "Ver mais"; o "N em aberto" conta todas; a agenda e o Hoje sem a descrição do compromisso (o formulário lê pelo id)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | disponibilidade (PDMS25; revisão 1 carga1-05 estendido)                        | integração `meu-organizacao` (300 notas de 200 000 caracteres, 300 tarefas e 300 compromissos de 60 KB: cada resposta abaixo do teto); e2e `meu-revisao1` ("Ver mais")                                                                                                                               |
| XMS33 | Abrir a caixa: só a credencial recusada pelo servidor (NO/BAD ao LOGIN) conta; erro de conexão, TLS ou porta não. Tetos em 15 min (só o HMAC da conta no Redis): 5 da pessoa naquela conta; 15 da pessoa em todas as contas (regravar a configuração não zera); 20 na conta somando todo mundo, que só barram quem nunca abriu aquela conta pelo portal nos últimos 90 dias (o dono abre). Acima, 429 com Retry-After sem conectar; o sucesso zera os da pessoa; a falha vai à auditoria só com o id e `ok=false`                                                                                                                                                                                                                                                                                                                                                                                                                                | segurança (PDMS26; revisão 2 seg2-01; revisão 3 verif-seg-01)                  | integração `meu-revisao2-email` (5 LOGIN, depois recusas sem LOGIN; as 5 falhas de outra pessoa não barram a dona; 20 falhas de quatro pessoas barram só quem nunca abriu; 15 em três contas param a pessoa; porta fechada não conta; usuário errado conta e o corrigido abre; auditoria das falhas) |
| XMS34 | Pedido cuja mensagem não cabe no detalhe da tarefa do aceite ("Solicitação de NOME" + mensagem, TEXT) é recusado ao pedir (422); ao aceitar, o detalhe é cortado no TEXT (o pedido antigo, gravado pelo PHP, passa a poder ser aceito)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | defeito corrigido (PDMS27; revisão 2 fid2-02)                                  | integração `meu-revisao2-organizacao` (65 520 bytes → 422; no limite → aceita; pedido antigo de 64 KiB → aceito, detalhe ≤ 65 535 bytes)                                                                                                                                                             |
| XMS35 | "Responder" da caixa pessoal com no máximo 1 envio por pessoa e 8 no processo (429); a mensagem é montada só depois da vaga                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | disponibilidade (revisão 2 carga2-01; o PHP tinha um worker por envio)         | integração `meu-revisao2-email` (20 simultâneos contra um SMTP calado: 1 conversa, 19 × 429); unidade `meu-revisao2`                                                                                                                                                                                 |
| XMS36 | Agenda e Hoje com no máximo 2 000 compromissos por resposta (`cortado` e o aviso; o total do período contado à parte), piso de `inicio` (dois dias antes do período) e no máximo 20 000 compromissos por pessoa ao criar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | disponibilidade (PDMS25; revisão 2 carga2-02)                                  | integração `meu-revisao2-organizacao` (5 000 compromissos: 12 vistas ano simultâneas abaixo de 2 MB cada; o plantão na semana seguinte; o 20 001º recusado)                                                                                                                                          |
| XMS37 | HTML de e-mail acima de 20 000 nós estimados ou 512 KiB não é sanitizado: a tela mostra o texto e avisa ("grande demais para mostrar formatada"); a sanitização e o filtro do app andam numa árvore só                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | disponibilidade (revisão 2 carga2-04; no PHP o custo prendia só aquele worker) | unidade `meu-revisao2` (2 MiB densos não cabem; no teto, < 200 ms); integração `meu-revisao2-email` (duas leituras simultâneas sem pausa do laço acima de 600 ms; antes 2,1 s)                                                                                                                       |
| XMS38 | A senha da caixa por http só na própria máquina (localhost, 127.0.0.1, [::1]); o `baseUrlIsLocal` do PHP aceita também 127.*, *.local, *.test e *.localhost                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | segurança (um `.local` do mDNS é outra máquina da rede; revisão 2 fid2-04)     | unidade `meu-revisao2` (`requisicaoSegura`)                                                                                                                                                                                                                                                          |
| XMS39 | Data do cabeçalho do e-mail: o instante vai a São Paulo pelo tzdata (horário de verão histórico) e os fusos seguem o timelib: o primeiro vale (numérico, ou da tabela de abreviações, com parênteses ou sem — "(UTC)" é fuso, não comentário; fora da tabela, vazia), o segundo é ignorado e o terceiro deixa vazia; minutos de um dígito como o PHP. Ficam vazias, onde o strtotime ainda lê: a hora sem minutos com AM/PM ("3 PM"); o dia da semana com espaço antes da vírgula ("Wed , 16 Dec": o preg do PHP não o tira e o strtotime empurra a data para aquele dia, o defeito que o próprio `Mime.php` descreve); o nome de um fuso do banco de dados no lugar da abreviação ("Japan", "(Zulu)", "NZ"; ligações antigas do tzdata, que o PHP só lê se o banco de fusos dele as tiver: o timezonedb embutido do 8.4 tem, o tzdata do sistema do Ubuntu 24.04 sem o `tzdata-legacy` não, e o teste tira a expectativa do próprio PHP, §19.4) | fidelidade (revisão 2 fid2-03; revisão 3 fid2-03; fora as três, igual ao PHP)  | diferencial `meu-revisao2` (corpus da revisão, ~90 bordas, ~100 fusos entre parênteses, segundos e terceiros, os minutos de um dígito, as 150 abreviações, as trocas de horário de 1985 a 2019 e 4 000 datas sorteadas; as três que ficam vazias, conferidas uma a uma)                              |
| XMS40 | Assistente: resposta 200 sem texto (recusa, só raciocínio) conta o uso real devolvido; falha sem saber se houve cobrança (tempo, conexão, corpo ilegível) fica com a reserva do custo máximo; o PHP grava a estimativa ceil(caracteres/4) nas duas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | defeito corrigido (PDMS28; revisão 2 seg2-02)                                  | integração `meu-assistente` (60 recusas em CJK com uso alto: gasto gravado = real ≤ saldo; sem `usage` e servidor fora do ar: a reserva)                                                                                                                                                             |
| XMS41 | Telas: o corpo do e-mail num papel claro fixo; a tabela de largura fixa rola em vez de espremer; a semana inteira da agenda do mês no celular (como o PHP); a prévia do Assistente na superfície da paleta; pílula marcada e mensagem aberta com texto preto ou branco pela luminância; rótulos distintos de porta e criptografia; o construtor pergunta antes de sair; o foco nunca cai no `<body>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | acessibilidade e tema escuro (PDMS29; revisão 2 web2-01 a web2-14)             | e2e `meu-revisao2`                                                                                                                                                                                                                                                                                   |
| XMS42 | Abrir a caixa: o motivo da falha vai à tela com a senha trocada por "(senha omitida)", como no responder (MS106); o PHP só troca no responder (`email.php:101`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | defeito corrigido (PDMS24; observação da revisão 1; junção R8-03)              | integração `meu-email` (o IMAP falso devolve a senha no NO do LOGIN: a resposta traz "(senha omitida)"; nem ela nem o log têm a senha)                                                                                                                                                               |
| XMS43 | Índice `idx_meu_sol_form` em `meu_solicitacoes.formulario_id` pela migração do dia D `003_meu_solicitacoes_indice_do_formulario.sql` (§12.4): só com ela a contagem dos pedidos de cada formulário deixa de varrer a tabela; até o D, o app conta como o PHP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | desempenho (PDMS30; revisão 2 carga2-03; junção R8-03)                         | integração `meu-revisao2-organizacao` (200 000 pedidos: sem o índice o plano varre a tabela; a 003 aplicada duas vezes, o plano usa o índice e "Meus formulários" responde em menos de 500 ms)                                                                                                       |

## 6. Defeitos do PHP achados

**Ficam no PHP até a virada** (decisão de 24/12); o app já nasce sem eles,
cada um com a divergência da §5 (o XMS que cita o PDMS). O **PDMS16** não
reaparece no dado: a porta SMTP vazia vira 1 na normalização, como no PHP,
mas a porta 1 está fora da lista de portas da saída, e a gravação é
**recusada** (422 "Porta de servidor de e-mail não permitida nesta
instalação.", nada gravado; XMS8). Antes da revisão 2 este texto dizia que
o app gravava 1 e recusava só a conexão (fid2-05). O **PDMS24** é
observação, sem reprodução no PHP; o app troca a senha também na falha de
abrir a caixa (XMS42, com o teste). O **PDMS30** é a exceção a "o app já
nasce sem eles": só some do app com a migração do dia D
`003_meu_solicitacoes_indice_do_formulario.sql` (§12.4, XMS43); até lá a
contagem dos pedidos de cada formulário varre a tabela, como no PHP (junção
da etapa 8, R8-03). Os três primeiros — LGPD,
segurança e perda de dado — vão destacados no topo do relatório desta
etapa. Os PDMS20–PDMS25 vieram da revisão 1 (§16); os PDMS26–PDMS30, da
revisão 2 (§17).

| Id     | Gravidade                           | Defeito e onde                                                                                                                                                                                                                                                                                                                                                                                 | Reprodução                                                                                                          |
| ------ | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| PDMS1  | alta (LGPD)                         | Auditoria grava o e-mail da caixa e o host (`email.php:98-99`) e remetente/destinatário da resposta (`:152-153`)                                                                                                                                                                                                                                                                               | abrir a caixa e responder; `SELECT details FROM audit_log WHERE action LIKE 'meu.email.%'`                          |
| PDMS2  | alta (segurança)                    | Linha antiga com `seguranca='nenhuma'` faz LOGIN em texto claro (`ImapCliente.php:56`, `tcp://` sem STARTTLS); idem `smtp_seg='nenhuma'`                                                                                                                                                                                                                                                       | `UPDATE meu_email_contas SET seguranca='nenhuma'`; abrir a caixa contra um IMAP de teste sem TLS e capturar o LOGIN |
| PDMS3  | média (segurança)                   | A trava de SSRF confere o nome e a conexão resolve de novo (`lib.php:419-480`, `ImapCliente.php:65`): DNS que muda entre as duas passa                                                                                                                                                                                                                                                         | resolvedor de teste que responde IP público e depois 127.0.0.1                                                      |
| PDMS4  | média (integridade)                 | Responder não confere a situação: POST forjado reabre recusada, cancelada ou concluída (`solicitacoes.php:79-114`)                                                                                                                                                                                                                                                                             | cancelar um pedido; o destinatário manda `op=responder&situacao=aceita` com o token da tela                         |
| PDMS5  | baixa                               | Aceitar cria a tarefa e atualiza o pedido fora de transação (`solicitacoes.php:91-105`): falha no meio deixa tarefa órfã ou dois "aceitar" criam duas                                                                                                                                                                                                                                          | dois POST de "aceitar" simultâneos                                                                                  |
| PDMS6  | média (perda de dado)               | Trava das perguntas lida antes da transação (`formularios.php:36-66`): pedido enviado nesse intervalo perde as respostas (DELETE dos campos em CASCADE)                                                                                                                                                                                                                                        | salvar perguntas e enviar o formulário ao mesmo tempo (atraso artificial entre a leitura e o DELETE)                |
| PDMS7  | média (funcional)                   | Lembrete da agenda gravado e nunca lido (`agenda.php:45-47`; nenhuma rotina usa `lembrete_em`)                                                                                                                                                                                                                                                                                                 | criar compromisso com lembrete; nada chega                                                                          |
| PDMS8  | média (privacidade)                 | Imagens remotas do e-mail carregam no navegador (`email.php:381`; o sanitizador mantém `img src` externo)                                                                                                                                                                                                                                                                                      | mensagem com `<img src="https://…">` aberta na tela                                                                 |
| PDMS9  | baixa                               | Teto do Assistente confere antes e registra depois (`Assistente.php:228-231`, `306-310`): chamadas simultâneas passam do teto                                                                                                                                                                                                                                                                  | teto quase no fim e várias chamadas ao mesmo tempo                                                                  |
| PDMS10 | baixa (transparência)               | O texto mostrado não é o que sai: o resumo é recalculado no envio, a intenção do "responder" não aparece e o corte em 24 000 é silencioso (`assistente.php:94-133`, `184`; `Assistente.php:243`)                                                                                                                                                                                               | marca sensível no resumo, novo pedido chega, confirmar                                                              |
| PDMS11 | baixa                               | `ia_uso.erro` guarda a mensagem devolvida pela API (`Assistente.php:327`, `340`)                                                                                                                                                                                                                                                                                                               | chave inválida com mensagem da API; `SELECT erro FROM ia_uso`                                                       |
| PDMS12 | baixa (disponibilidade)             | Mensagem com literal acima do limite: o recuo manda outro comando no mesmo socket com os bytes pendentes (`ImapCliente.php:179-187`, `248`)                                                                                                                                                                                                                                                    | servidor IMAP de teste com literal grande                                                                           |
| PDMS13 | baixa                               | Hora da agenda concatenada sem conferir (`agenda.php:27-35`): "25:99" ou texto vira erro do banco ou data inválida                                                                                                                                                                                                                                                                             | POST com `hora_inicio=abc`                                                                                          |
| PDMS14 | baixa                               | TEXT acima de 64 KiB (observação, mensagem, detalhe, resposta) e número fora do INT na resposta do formulário dão erro do banco                                                                                                                                                                                                                                                                | POST com 70 000 bytes; resposta numérica "99999999999"                                                              |
| PDMS15 | baixa                               | Hoje: "agora" compara só a hora (plantão que passa da meia-noite nunca fica "agora"); "tarefas vencidas" conta só entre as 8 carregadas (`hoje.php:20`, `50-53`, `72-74`)                                                                                                                                                                                                                      | plantão 19:00–07:00 às 20:00; 9 tarefas vencidas mostram 8                                                          |
| PDMS16 | baixa                               | Porta SMTP vazia grava 1 (`email.php:63`)                                                                                                                                                                                                                                                                                                                                                      | salvar com a porta SMTP em branco                                                                                   |
| PDMS17 | baixa                               | Estimativa da falha usa o texto antes do corte de 24 000 (`Assistente.php:204-213`)                                                                                                                                                                                                                                                                                                            | texto de 100 000 caracteres com chave recusada; `chars_enviados` e custo acima do enviado                           |
| PDMS18 | baixa (tela)                        | A tela oferece "Nenhuma" na segurança IMAP e SMTP (`email.php:256`, `272`), mas a gravação troca por ssl em silêncio                                                                                                                                                                                                                                                                           | escolher "Nenhuma" e salvar                                                                                         |
| PDMS19 | baixa (tela)                        | O `iconv_mime_decode` do `Mime::decodeCabecalho` (`Mime.php:96`) descarta os bytes de 8 bits crus de um cabeçalho (nome do remetente ou assunto em UTF-8 sem `=?…?=`, comum hoje): "Vírgula" vira "Vrgula"                                                                                                                                                                                     | mensagem com `From: "Nome, Com Vírgula" <x@example.com>` (bytes UTF-8 crus); a lista mostra "Vrgula"                |
| PDMS20 | média (segurança)                   | O `HtmlSanitizer` deixa passar `position: fixed`, `z-index` e `inset` no `style`, e a página não tem CSP: o HTML de um e-mail cobre a tela inteira com um conteúdo falso (um "entre de novo" por cima do portal) (`email.php:381`)                                                                                                                                                             | mensagem com `<div style="position:fixed;inset:0;z-index:99999;background:#fff">…</div>`; abrir na caixa            |
| PDMS21 | média (segurança)                   | A trava de SSRF do PHP (8.4, `filter_var` com `FILTER_FLAG_NO_PRIV_RANGE \| FILTER_FLAG_NO_RES_RANGE`) aceita endereços IPv6 especiais: `::7f00:1` (IPv4 compatível), `2002::` (6to4), `fec0::` (site-local) e `64:ff9b:1::` (tradução local); recusa `::127.0.0.1` (`lib.php:419-460`)                                                                                                        | servidor IMAP com o IP literal `::7f00:1` ou um AAAA nessas faixas; salvar                                          |
| PDMS22 | média (disponibilidade)             | As expressões do `Mime` (`Mime.php:116` e `:338`) retrocedem em tempo quadrático: 560 KB de HTML hostil prendem um worker por 14 s; quando o PCRE desiste (limite de retrocesso), o `?? $html` devolve o HTML sem converter                                                                                                                                                                    | mensagem com 560 KB de `<style` sem fechar (ou `From` com milhares de `<`); abrir na caixa                          |
| PDMS23 | baixa (disponibilidade)             | `meu_solicitacoes` faz `SELECT s.*` sem `LIMIT` (`lib.php:174-191`): a lista traz todos os pedidos, com a mensagem e a resposta (TEXT); 3 500 pedidos de 60 KB dão uns 200 MB por página                                                                                                                                                                                                       | 3 500 pedidos com mensagem de 60 KB para a mesma pessoa; abrir Solicitações com "Mostrar encerradas"                |
| PDMS24 | baixa (observação, não reproduzido) | Abrir a caixa monta "Não consegui abrir a caixa: " com o `getMessage()` da exceção sem trocar a senha por "(senha omitida)", como o responder faz (`email.php:101`; `:157-165`): se uma exceção trouxer a senha no texto, ela vai à tela                                                                                                                                                       | não reproduzido: nenhuma exceção do `ImapCliente` lida traz a senha; fica como observação                           |
| PDMS25 | baixa (disponibilidade)             | `meu_notas`, `meu_tarefas_abertas` e `meu_eventos` (`lib.php:38-71`) trazem todas as linhas com o texto inteiro (nota MEDIUMTEXT de até 200 000 caracteres; detalhe e descrição TEXT), sem `LIMIT`: o `memory_limit` derruba o pedido de quem tem centenas de notas grandes                                                                                                                    | 300 notas de 200 000 caracteres da mesma pessoa; abrir Notas                                                        |
| PDMS26 | baixa (segurança)                   | Abrir a caixa não conta tentativas: cada senha vira um LOGIN no IMAP da conta gravada, sem espera nem teto, e a falha não vai à auditoria (`email.php:74-106`; `Audit::log` só no sucesso): o servidor repete tentativas contra a conta de terceiros a partir do IP do portal, e um bloqueio do provedor derruba a caixa de todos                                                              | configurar a conta de outra pessoa e mandar 200 senhas: 200 LOGIN, nenhuma linha de auditoria                       |
| PDMS27 | baixa                               | Aceitar um pedido cuja mensagem está perto de 64 KiB falha no banco: o detalhe da tarefa ("Solicitação de NOME\n\n" + mensagem, `solicitacoes.php:92-98`) passa do TEXT de `meu_tarefas.detalhe` (SQLSTATE 22001), e o pedido fica pendente para sempre                                                                                                                                        | pedido com mensagem de 65 520 bytes; o destinatário aceita                                                          |
| PDMS28 | baixa (custo)                       | Resposta 200 sem texto (recusa do classificador, raciocínio até o `max_tokens`) vira falha e grava a estimativa ceil(caracteres/4) no teto em vez do uso cobrado (`Assistente.php:200-213`, `296-301`): com texto CJK o gasto real passa de 2,5 vezes o teto do mês                                                                                                                            | teto pequeno, 60 envios em CJK que voltam com recusa e uso alto                                                     |
| PDMS29 | baixa (tela)                        | No tema escuro: a prévia do Assistente usa `bg-body-tertiary` (`assistente.php:200`) e a paleta (`Branding.php:662`) não define `--bs-tertiary-bg-rgb` — texto claro sobre fundo claro (1,17:1); o corpo do e-mail (`email.php:381`) herda as cores do tema sob o HTML do remetente (1,17:1 e 1,24:1); os campos "Porta" e "Cripto" do IMAP e do SMTP têm o mesmo nome acessível (`email.php`) | tema escuro, abrir o Assistente (Resumir) e uma mensagem com `color:#222` e célula branca                           |
| PDMS30 | baixa (desempenho)                  | `meu_solicitacoes` não tem índice em `formulario_id`: "Meus formulários" e abrir, salvar ou excluir um formulário contam os pedidos varrendo a tabela inteira (`formularios.php:89`, `lib.php:269`) — 1,9 s com 400 mil pedidos                                                                                                                                                                | 400 mil pedidos; abrir Formulários                                                                                  |

## 7. Plano de testes

### 7.1 Diferenciais contra o PHP (mesmas entradas, mesmo banco)

- **Funções** (PHP por `php -r` com o arquivo do PHP carregado; o app pelos
  contratos): `meu_campos_do_post`, `meu_valida_resposta`,
  `meu_prazo_estado`, `meu_data_extenso`, `meu_email_assunto_resposta`,
  `meu_email_citar`, `Tokens::color`, `Assistente::marcasSensiveis`
  (corpus fixo + gerador aleatório com acentos, dígitos e separadores) e o
  custo: a lista de modelos do PHP é lida em tempo de execução
  (`Assistente::modelos()` por `php -r`), mantida só em memória, e o custo
  de cada entrada é comparado com `custoMilicentavos` para pares de tokens
  (0, 1, 499, 500, 1 500, 10⁶). Nada da lista vai a arquivo, saída de teste
  ou instantâneo.
- **MIME e IMAP:** corpus sintético de mensagens (multipart aninhado,
  base64, quoted-printable, charsets latin1/utf-8/desconhecido, anexos,
  `=?…?=`) passado ao `Mime::mensagem` do PHP e ao porte; o cliente IMAP de
  cada lado contra o mesmo servidor IMAP falso (transcrição comparada,
  credenciais fictícias).
- **Fluxos (o mesmo gesto no PHP na porta 94xx e no app, no mesmo banco,
  linhas comparadas):** agenda criar/editar/excluir (com plantão, dia
  inteiro, último dia do mês, fevereiro bissexto); notas criar/editar/fixar/
  arquivar/excluir; tarefas; solicitação enviar/aceitar/recusar/concluir/
  cancelar (tarefa criada igual); formulário salvar (perguntas iguais, JSON
  das opções igual), excluir, enviar (respostas iguais); conta de e-mail
  salvar (linha igual).
- **Leituras:** listas (período da agenda, notas, tarefas, solicitações com
  os filtros, formulários) comparadas por id e ordem com as funções do
  `lib.php` no mesmo banco; resumo do mês e saldo do Assistente lidos das
  mesmas linhas de `ia_uso`.

### 7.2 Rotina

`meu-lembretes` não tem par no PHP: teste de integração numa cópia do banco —
janela (marca d'água, agora], fuso de São Paulo (relógio fixo), sem
repetição em duas rodadas seguidas, sem repetição depois de queda entre o
aviso e a marca (transação), limite de 24 h depois de parada, trava (duas
rodadas simultâneas, um só aviso), executor único (`cron.executor = 'php'`
→ não roda), saída e journal só com números (§7.5).

### 7.3 Integração

- **Matriz de dois usuários em toda rota** (§3.1): A cria, B tenta ler,
  editar, excluir, responder, cancelar, abrir o formulário inativo — sempre
  404 sem vazar existência; o administrador global também não vê nada de A.
- **Permissões por ação** (negação por chave de cada permissão do catálogo)
  e CSRF.
- **Solicitações:** transições (XMS5), corrida de dois "aceitar" (uma
  tarefa), contraparte inativa (XMS1), avisos com o corte U6 (título de 500
  caracteres).
- **Formulários:** corrida salvar × enviar (XMS6), tetos (XMS4), dono
  inativo.
- **E-mail:** servidores IMAP e SMTP falsos com TLS de autoridade de teste;
  SSRF (127.0.0.1, 10.0.0.1, 169.254.169.254, `::1`, nome que resolve para
  interno, troca de DNS entre conferir e conectar); porta fora da lista;
  'nenhuma' antiga; senha nunca no banco, no log, na auditoria nem no erro
  (varredura); senha cifrada no hash da sessão e apagada no logout; http
  recusado; mensagem grande (corte de 2 MiB sem dessincronizar).
- **Assistente:** servidor falso local (HTTP) passado ao cliente; prévia
  assinada (texto alterado → recusa "previaVencida"); corte de 24 000;
  marcas e confirmação com auditoria só de nomes; erros 401/402/404/413/
  429/500/529/conexão/tempo esgotado com os textos do PHP; resposta vazia e
  recusa; `ia_uso` sem texto; **corrida do teto** (20 simultâneas, saldo
  para 3 → no máximo 3 saem); menu com e sem Assistente ligado (consulta a
  configuração); sem lista de modelos → indisponível.
- **Tradutor** (`nucleo-tradutor`): cada linha do §3.4 com destino e
  parâmetros; nenhum destino fora do domínio.

### 7.4 E2E (Playwright, `--workers=2`)

Telas com dois perfis (pessoa comum e pessoa com negações), o fluxo do
pedido entre dois usuários (enviar, sino, aceitar, tarefa), formulário
entre dois usuários, agenda nas três vistas, notas com HTML colado, caixa
de e-mail com servidores falsos, Assistente com servidor falso, tela
"Assistente (IA)" na posição do menu, celular, teclado, CSP e service
worker (nada de `/app/api/meu` no cache). Os testes que hoje usam 'meu' como
"módulo não portado" passam a usar um módulo fictício só de teste (§12.2).

### 7.5 LGPD

Captura do log do Node, do journal da tarefa e de `audit_log` em cada teste
de integração do módulo: nenhum título, texto, local, nome, e-mail, senha
ou trecho de mensagem; só ids e contagens. CPF só no padrão 000.000.0XX-XX;
e-mails só `@example.com`.

## 8. Colunas lidas e gravadas, privilégios

| Tabela                       | Lê                                                  | Grava                                                                                                                                    | Exclui |
| ---------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `meu_eventos`                | todas                                               | user_id (só no INSERT), titulo, descricao, local, inicio, fim, dia_inteiro, cor, lembrete_min, lembrete_em                               | sim    |
| `meu_notas`                  | todas                                               | user_id (INSERT), titulo, conteudo, cor, fixada, arquivada                                                                               | sim    |
| `meu_tarefas`                | todas                                               | user_id, origem, origem_id (INSERT), titulo, detalhe, prazo, prioridade, situacao, concluida_em                                          | sim    |
| `meu_solicitacoes`           | todas                                               | remetente_id, destinatario_id, formulario_id, titulo, mensagem, prioridade, prazo (INSERT); situacao, resposta, respondida_em, tarefa_id | não    |
| `meu_formularios`            | todas                                               | user_id (INSERT), titulo, descricao, ativo                                                                                               | sim    |
| `meu_formulario_campos`      | todas                                               | formulario_id, rotulo, tipo, opcoes, obrigatorio, ajuda, ordem (INSERT)                                                                  | sim    |
| `meu_formulario_respostas`   | todas                                               | solicitacao_id, campo_id, nota, resposta (INSERT)                                                                                        | não    |
| `meu_email_contas`           | todas                                               | user_id, host, porta, seguranca, usuario, caixa, smtp_host, smtp_porta, smtp_seg, ativo (upsert); ultimo_ok                              | não    |
| `ia_uso`                     | created_at, milicentavos, tokens_in, tokens_out, ok | user_id, funcao, modelo, tokens_in, tokens_out, milicentavos, chars_enviados, ok, erro, ms (INSERT e UPDATE da reserva)                  | não    |
| `users`                      | id, name, username, sector, job_title, active       | —                                                                                                                                        | —      |
| `settings`                   | `ia.*`, `meu.email.ativo`, `meu.lembretes.ate`      | `ia.ativo`, `ia.chave`, `ia.modelo`, `ia.teto_centavos`, `ia.modelos`, `meu.lembretes.ate`                                               | —      |
| `notifications`, `audit_log` | pelo núcleo                                         | pelo `notificar()` e pelo `registrarAuditoria()`                                                                                         | —      |

Os privilégios por coluna estão em `deploy/vps/mariadb/webapp-privilegios.txt`
desde a etapa Deploy, que também pôs estas tabelas no objeto `schema` (§10,
§15). O
usuário do Node não tem DELETE em `meu_solicitacoes`, nas respostas, em
`ia_uso` nem em `meu_email_contas` (o PHP nunca apaga essas linhas; as
respostas vão junto por CASCADE com a solicitação, que o app também não
apaga).

## 9. Contratos

`packages/shared/src/meu/` (namespace `Meu` no `@unificar/shared`):

| Arquivo           | Conteúdo                                                                                                                                       |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `comum.ts`        | menu (MS5), páginas antigas, limites, prioridades, `vazioPhp`, campos, estado do prazo, data por extenso, saudação, primeiro nome, "(inativo)" |
| `mensagens.ts`    | textos do PHP (`MENSAGENS_MEU`, `ERROS_ASSISTENTE`) e os novos do app (`NOVAS_MENSAGENS_MEU`)                                                  |
| `agenda.ts`       | vistas, lembretes, `EventoEntrada`, `normalizarEvento`, respostas                                                                              |
| `notas.ts`        | paleta, `NotaEntrada`, `prepararNota`, respostas                                                                                               |
| `tarefas.ts`      | situações, `TarefaEntrada`, `normalizarTarefa`, respostas                                                                                      |
| `solicitacoes.ts` | situações e selos, ordem, transições, `normalizarSolicitacao`, respostas                                                                       |
| `formularios.ts`  | tipos e rótulos, `normalizarCampos`, `conferirRespostaMeu`, `mensagemFaltouResponder`, respostas                                               |
| `email.ts`        | seguranças, limites, portas padrão, `normalizarConta`, `assuntoDeResposta`, `citarMensagem`, respostas (sem senha)                             |
| `assistente.ts`   | funções e instruções, marcas sensíveis, custo, saldo, modelos de configuração, erros, prévia e envio, configuração                             |

Funções puras testadas em `packages/shared/test/meu.test.ts`; os casos de
borda conferidos à mão contra o PHP nesta etapa (mesmas saídas) viram
diferencial na etapa API (§7.1).

## 10. Schema

`packages/db/src/schema/meu.ts`, escrito a partir do information_schema de
um banco recém-criado e conferido por
`packages/db/test/schema-confere-meu.test.ts` (colunas, tipos, nulidade,
padrões, auto_increment, índices — inclusive `fk_meu_sol_tarefa` e
`fk_meu_resp_campo` —, chaves estrangeiras com as regras): 9 tabelas
(`meu_eventos`, `meu_notas`, `meu_tarefas`, `meu_solicitacoes`,
`meu_formularios`, `meu_formulario_campos`, `meu_formulario_respostas`,
`meu_email_contas`, `ia_uso`). Exportado à parte em `src/index.ts`, **fora**
do objeto `schema`, até a etapa Deploy conceder os privilégios; desde ela
(§15) as nove tabelas estão no objeto `schema` (`schema/index.ts`) e o
`usuario-do-banco.test.ts` confere cada coluna citada. As flags usam `flagNumerica` (o número gravado), porque o PHP
filtra e ordena por elas no SQL. Nenhuma coluna nova: o lembrete usa marca
d'água em `settings` (DMS1).

## 11. Dependências

| Pacote              | Versão (exata) | Publicada  | Licença    | Onde       | Por quê                                                            |
| ------------------- | -------------- | ---------- | ---------- | ---------- | ------------------------------------------------------------------ |
| `@anthropic-ai/sdk` | 1.20.0         | 10/12/2026 | Apache-2.0 | `apps/api` | SDK oficial TypeScript do fornecedor da API que o PHP chama (DMS7) |

Dependências trazidas: `@opentelemetry/api` 1.10.0 (Apache-2.0, 20/10/2026),
`json-schema-to-ts` 3.1.1 (MIT), `ts-algebra` 2.0.0 (MIT),
`standardwebhooks` 1.3.0 (MIT, 17/11/2026), `@stablelib/base64` 1.0.1 (MIT),
`fast-sha256` 1.3.0 (Unlicense) — todas publicadas há mais de duas semanas.
O `@opentelemetry/api` entra como par opcional do `drizzle-orm` e do
`vitest` no lockfile (uma instância só). Nenhuma biblioteca de IMAP ou MIME
(DMS5).

## 12. Encaixe e pendências

### 12.1 Mudanças delimitadas no núcleo (etapa API)

Cada uma entre os comentários `Meu espaço e Assistente (etapa 8): início`
e `…: fim`:

- Menu (`nucleo/modulos.ts`, `rotas/conta.ts`): gancho opcional
  `filtroDoMenu` no `defineModule` e `config` no contexto do menu; o `/me`
  passa a configuração. O do Meu espaço (`filtroDoMenuDoMeu`) esconde
  "Assistente" sem o Assistente ligado e "E-mail" com o interruptor
  desligado (MS5, MS112). Teste: `meu-assistente` ("o menu consulta a
  configuração"), com o módulo sem telas e com uma cópia com telas.
- Sessão (`nucleo/sessao.ts`): campos extras do hash `sess:<h>`
  (`gravarExtra` só com a sessão viva, `lerExtra`, `apagarExtra`), para a
  senha cifrada da caixa (DMS4). Teste: `meu-email` (a senha não aparece no
  Redis em claro; trancar e logout a apagam).
- Configuração (`config.ts`): `MEU_EMAIL_PORTAS_IMAP`,
  `MEU_EMAIL_PORTAS_SMTP` (DMS3) e `IA_MODELOS` (DMS6).
- Dependências (`tipos.ts`): `ia?` — o destino da API de IA, que só o código
  dos testes preenche (MS140); em produção vale o endpoint fixo.
- Administração (`contextos/autenticado.ts`): as rotas
  `/admin/assistente` (MS133–MS138).
- Tradutor (`nucleo/tradutor.ts`): `m=admin&a=assistente` →
  `/admin/assistente` quando o Meu espaço tiver telas (até lá, sem destino).
- Registro dos módulos (`modulos/index.ts`): o `meu`, com `semTelas`.
- Visão de configurações (`deploy/vps/mariadb/webapp-visoes.sql`):
  `meu.lembretes.ate` e as chaves `ia.*` que a administração grava.
- Tarefas: `meu-lembretes` no registro (`dist/tarefas.js`), com o timer
  `deploy/vps/systemd/unificar-tarefa@meu-lembretes.timer` e o prazo do
  `smoke-test.sh`.

### 12.2 Testes que hoje usam 'meu' como "não portado"

Passam a um módulo fictício só de teste (por exemplo `teste-nao-portado`),
sem perder o que testam:

- `apps/web/e2e/apoio/nucleo.ts` (`MODULO_AUDITORIA_E2E`, a auditoria de um
  módulo sem tela);
- `e2e/nucleo-notificacoes.spec.ts`, `e2e/nucleo-revisao1.spec.ts` e
  `e2e/nucleo-revisao2.spec.ts` (avisos com `m=meu&page=escala`, a página
  "não portada" do sino; `escala` continua sem destino pelo DMS13, mas o
  módulo passa a ter tela);
- `e2e/shell.spec.ts` (`/app/meu` como "módulo do catálogo ainda não
  portado" → "Página não encontrada"; passa a abrir o Hoje, e o caso de não
  encontrado vai para o módulo fictício);
- `apps/api/test/integracao/acesso.test.ts` (o `/me` que espera só
  `['intranet']` nos módulos e o "Meu espaço de teste" do nome por pessoa:
  passam a usar o módulo real);
- `apps/api/test/diferencial/nucleo-sino-php.test.ts` (o aviso "Nova
  solicitação (fictícia)" com `m=meu&page=solicitacoes&ver=5` espera destino
  nulo: passa a esperar o pedido no app, MS14);
- o caso `['m=admin&a=assistente', null]` de
  `apps/api/test/diferencial/nucleo-tradutor.test.ts` (passa a ter destino,
  MS15).

Conferidos e sem mudança: `apps/api/test/integracao/nucleo-rotas.test.ts`
(o "não portado" de lá é `m=enfermagem&page=escala`, página que não existe),
`apps/api/test/diferencial/nucleo-notificacoes.test.ts` (o destino esperado
é calculado pelo próprio tradutor) e os diferenciais de permissões que usam
o catálogo do `meu` (o catálogo não muda).

### 12.3 Catálogo, anonimizador, roteiro

- Catálogo: o `meu` já está em `catalogo.ts` e no `pnpm conferir:catalogo`;
  nenhuma permissão nova.
- Anonimizador: cobre o módulo (MS18). As chaves novas `ia.modelos` (lista
  de modelos e preços), `meu.email.ativo` e `meu.lembretes.ate` não são
  pessoais. **Conferido no fechamento (§19.1):** a lista das chaves mantidas
  (`scripts/anonimizar-copia.php`, linha 585) guarda só `ia.modelo` e
  `ia.teto_centavos`; `ia.chave`, `ia.modelos`, `meu.email.ativo` e
  `meu.lembretes.ate` saem, e a linha 1282 grava `ia.ativo = 0`. A cópia
  anonimizada nasce com o Assistente desligado e indisponível (sem chave e
  sem lista: DMS6), a caixa de e-mail ligada (a chave ausente vale o padrão
  do PHP) e a rotina dos lembretes olhando só os últimos 5 minutos na
  primeira rodada. Nada a mudar no anonimizador.
- Roteiro: `docs/roteiro-de-testes/meu.md` (MEU-01..MEU-19) reescrito para o
  app em `docs/roteiro-meu-espaco.md`, com os casos novos MEU-20 (lembrete no
  sino), MEU-21 (prévia do Assistente) e MEU-22 (caixa na rede interna), e
  executado inteiro no ambiente de testes no fechamento
  (`e2e-ambiente/meu.roteiro.ts`, §19.2).

### 12.4 Para a virada (etapa 11)

- Copiar a lista de modelos e preços de `core/src/Assistente.php`, função
  `modelos()`, para `ia.modelos` (com o modelo padrão do PHP primeiro) —
  sem ela o Assistente fica indisponível (DMS6).
- A chave da API gravada pelo PHP é lida com a mesma `APP_KEY` (MS132).
- Linhas de `meu_email_contas` com 'nenhuma' pedem reconfiguração (XMS8);
  contar antes da virada (`SELECT COUNT(*) … WHERE seguranca='nenhuma' OR
smtp_seg='nenhuma'`).
- Saída de rede e timer preparados na etapa Deploy (§15): ligar
  `MEU_EMAIL_SAIDA=1` (e `IA_REDES`, se o Assistente for ligado) e rodar
  `provisionar.sh --somente webapp`; o timer `meu-lembretes` entra com
  `TAREFAS_NODE=1`.
- A senha da caixa não migra (vivia na sessão PHP): cada pessoa abre a
  caixa de novo.
- No dia D, levar
  `webapp/packages/db/migracoes-do-d/003_meu_solicitacoes_indice_do_formulario.sql`
  (PDMS30: o índice `idx_meu_sol_form` em `meu_solicitacoes.formulario_id`;
  idempotente) para `sql/migrations/node/`, na lista fechada das migrações do
  D (`migracao-total.md` §8.1 e o bloco "Etapa 11: Meu espaço e Assistente"),
  com o índice no schema Drizzle (`meuSolicitacoes`) e no `schema-confere`, e
  o tempo medido no ensaio sobre o volume real (nível 3). Até lá ela fica
  onde está (revisão 3, carga2-03).

## 13. Estado na etapa API (servidor), 26/12/2026

A etapa API entregou o **servidor** de todos os requisitos (MS1–MS140); as
telas são da etapa Web (o módulo seguia com `semTelas`: fora do topo, do
menu e do Início, e o tradutor sem destino para os endereços antigos — os
testes que usavam `meu` como "não portado" valeram até a etapa Web, que tirou
a marca e trocou esses testes, §12.2 e §14).
Cada MS abaixo está feito no servidor (rota, serviço, rotina ou encaixe),
com o teste que o prova.

| Requisitos  | Onde mora (`apps/api/src/…`)                                                                                                                            | Testes                                                                                                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MS1–MS9     | `modulos/meu/modulo.ts` (menu do MS5 com `filtroDoMenu`, `semTelas`), `modulos/meu/comum.ts` (escopo, recusas), `modulos/meu/rotas.ts` (`no-store`)     | `meu-organizacao` (matriz de permissões, dois usuários, CSRF, `no-store`), `meu-assistente` (menu)                                                                                            |
| MS10–MS13   | `modulos/meu/organizacao.ts` (`hoje`, XMS16)                                                                                                            | `meu-organizacao` (relógio fixo, plantão "agora", 9 vencidas)                                                                                                                                 |
| MS14–MS16   | `modulos/meu/enderecosAntigos.ts`, bloco do `nucleo/tradutor.ts`                                                                                        | `meu-enderecos` (cada linha do §3.4, com e sem telas, sorteio que nunca sai do domínio)                                                                                                       |
| MS17–MS19   | auditoria só com ids nas rotas; o anonimizador já cobria (MS18)                                                                                         | `meu-organizacao`, `meu-email`, `meu-assistente` (`audit_log` sem texto)                                                                                                                      |
| MS20–MS35   | `organizacao.ts` (agenda), `lembretes.ts` (tarefa `meu-lembretes`, DMS1)                                                                                | `meu-organizacao`, `meu-lembretes` (janela, sem repetição, 24 h, saída só com números), `meu-fluxos` (gravações × PHP)                                                                        |
| MS36–MS53   | `organizacao.ts` (notas e tarefas)                                                                                                                      | `meu-organizacao`, `meu-fluxos`                                                                                                                                                               |
| MS54–MS70   | `modulos/meu/solicitacoes.ts`                                                                                                                           | `meu-organizacao` (transições, corrida de 6 "aceitar", inativo), `meu-fluxos` (enviar, aceitar com a tarefa, concluir, recusar, cancelar × PHP)                                               |
| MS71–MS84   | `modulos/meu/formularios.ts`                                                                                                                            | `meu-organizacao` (congelado, corrida salvar × enviar), `meu-funcoes` (construtor e respostas × PHP), `meu-fluxos` (salvar, enviar, excluir × PHP)                                            |
| MS85–MS110  | `modulos/meu/email/` (`rede.ts`, `imap.ts`, `mime.ts`, `senhaNaSessao.ts`, `servico.ts`), `modulos/meu/rotasEmail.ts`                                   | `meu-email` (IMAP e SMTP falsos com TLS, SSRF e troca de DNS, senha), `meu-funcoes` (MIME × `Mime::mensagem`)                                                                                 |
| MS111–MS125 | `modulos/meu/assistente.ts` (prévia assinada), `modulos/meu/rotasAssistente.ts`, `nucleo/assistente/perguntar.ts`, `nucleo/assistente/cliente.ts` (SDK) | `meu-assistente` (servidor falso: método, caminho, cabeçalhos, corpo; erros; marcas; prévia; 24 001 caracteres; log sem texto), `meu-funcoes` (marcas × PHP)                                  |
| MS126–MS132 | `nucleo/assistente/uso.ts` (custo, teto atômico, registro), `nucleo/assistente/configuracao.ts`                                                         | `meu-assistente` (corrida: 20 simultâneas com saldo para 3 → 3 saem), `meu-funcoes` (custo com a lista do PHP lida em execução; chave nos dois sentidos), `meu-fluxos` (resumo e saldo × PHP) |
| MS133–MS140 | `admin/assistente.ts`, `rotas/admin/assistente.ts`                                                                                                      | `meu-assistente` (só o admin global, chave cifrada e nunca devolvida, teto preso, modelo fora da lista, teste da conexão com 256 tokens)                                                      |

Os testes ficam em `apps/api/test/integracao/meu-*.test.ts`,
`apps/api/test/diferencial/meu-*.test.ts` (com o harness
`test/diferencial/php/meu.php`) e `apps/api/test/unidade/meu-enderecos.test.ts`;
os servidores falsos em `test/apoio/imapFalso.ts` e `test/apoio/iaFalsa.ts`.
O diferencial dos fluxos roda o PHP em `php -S` na porta 9402
(`MEU_FLUXOS_PORTA_PHP` troca) sobre uma cópia do banco e o app sobre outra.

**Decisões tomadas na etapa API** (a marca diz o estado: DMS1, DMS2 e DMS6
**aprovadas pelo dono em 27/12/2026**; DMS3, DMS4, DMS8 e DMS11 seguem como
padrão a confirmar):

- **(aprovado pelo dono em 27/12/2026)** Lembrete da agenda: aviso no sino pela
  tarefa `meu-lembretes` (DMS1), executor único, timer a cada 5 minutos,
  marca d'água `meu.lembretes.ate` na mesma transação dos avisos, saída e
  registro só com contagens, fuso de São Paulo.
- **(aprovado pelo dono em 27/12/2026)** Assistente e caixa de e-mail portados
  inteiros atrás de interruptores (DMS2): Assistente nasce desligado; e-mail
  como no PHP (`meu.email.ativo` ausente = ligado).
- **(DMS3: padrão a confirmar pelo dono)** Saída de rede do e-mail: qualquer host
  público, com a trava de SSRF ao salvar e ao conectar (todos os IPs
  resolvidos públicos), conexão no IP conferido com o nome no SNI, portas da
  lista configurada.
- **(DMS4: padrão a confirmar pelo dono)** Senha da caixa só na sessão do Redis,
  cifrada com chave derivada da `APP_KEY` (o id cru da sessão como sal);
  apagada no "Trancar", no logout e na expiração; nunca em log, auditoria ou
  erro.
- **(aprovado pelo dono em 27/12/2026)** Modelos e preços do Assistente só da
  configuração (`ia.modelos`, gravada pela tela da administração, ou
  `IA_MODELOS` no ambiente do servidor); sem lista, indisponível, com aviso
  na administração (`origemModelos: 'nenhuma'`) (DMS6).
- **(padrão a confirmar pelo dono)** Teto mensal atômico (DMS8): trava
  `unificar:ia-teto:<banco>` por 5 s numa conexão própria, linha de reserva
  com o custo máximo antes de sair, custo real (ou a estimativa do PHP) na
  volta; sem a trava, recusa com o texto do teto.
- **(padrão a confirmar pelo dono)** Nada pessoal no navegador (DMS11):
  `no-store` em toda resposta do módulo.
- O destino da API de IA é a constante `ENDPOINT_DA_API` do
  `nucleo/assistente/cliente.ts`; os testes o trocam por
  `Dependencias.ia` (o servidor falso), nunca por variável de ambiente.
- O cliente do SDK não usa modelo de reserva no servidor, raciocínio
  configurado nem esforço: a resposta tem de vir do modelo configurado,
  cujo preço entra no custo, e o PHP não manda nada disso (DMS7). O corpo
  200 que não é JSON (o SDK devolve o texto cru) vira "não é JSON (HTTP
  200)", como o `json_decode` do PHP.
- A prévia assinada vale 15 minutos (`VALIDADE_PREVIA_S`); a assinatura leva
  a pessoa, a função, o resumo SHA-256 do texto e a validade (HMAC com chave
  HKDF da `APP_KEY`): a prévia de uma pessoa não serve a outra.
- Recusas do envio do Assistente: 409 `teto`, 409 `previa_vencida`, 422
  `confirmar_marcas`, 502 `assistente` (o texto do MS121); `ia_uso` grava
  toda recusa (custo 0 antes de sair), como o `$falhar` do PHP.
- `ia_uso.erro` guarda o texto do PHP **sem** a parte variável da API
  (XMS11): "A API recusou a chamada (HTTP 400)." em vez de "…: <mensagem>";
  a tela ainda mostra a mensagem, como o PHP. A reserva em andamento grava
  "Em andamento".
- A administração grava também a lista de modelos (`modelos`, opcional no
  PUT), auditada só com a quantidade (`ia.modelos`).
- Privilégios do usuário do Node nas tabelas `meu_*` e `ia_uso` ficam para a
  etapa Deploy (o schema `meu.ts` continua fora do objeto `schema`, §10); a
  visão de configurações já enxerga as chaves novas.

**Pendências para as próximas etapas:**

- Web: as telas (§3.2), tirar o `semTelas`, o caso
  `['m=admin&a=assistente', null]` do `nucleo-tradutor` e os demais testes
  do §12.2.
- Deploy: privilégios por coluna das tabelas do §8 e de `ia_uso`; regra de
  saída do firewall para as portas do DMS3 e para o endpoint da API de IA;
  o timer `meu-lembretes` no provisionamento. **Feito na etapa Deploy
  (§15).**
- Integrar: o diferencial da conta de e-mail salva nos dois lados (o PHP
  confere o host com o DNS de verdade, que o ambiente de testes não tem; a
  integração `meu-email` cobre a gravação do app com o resolvedor falso) e o
  roteiro MEU-01..MEU-19.

## 14. Estado na etapa Web (telas), 26/12/2026

A etapa Web entregou as **telas** de todos os requisitos com tela, comparadas
com o PHP rodando no mesmo banco (capturas lado a lado em 1280 px e 390 px):
mesma estrutura, textos, classes e fluxo; o módulo saiu do `semTelas` (topo,
menu e Início com o primeiro nome, MS1) e o tradutor leva os endereços
antigos às telas (MS14, MS15). Cada linha abaixo está **feita na web**.

| Requisitos  | Tela (`apps/web/src/…`)                                                                                                        | E2E (`apps/web/e2e/…`)                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| MS1–MS9     | `paginas/meu/rotas.tsx` (rotas sob demanda), `paginas/meu/comum.tsx` (porta do módulo, 403/404), `menus.ts` (ativo por página) | `meu-espaco` (topo, Início, menu na ordem do module.php, página desconhecida, permissões por negação)     |
| MS10–MS13   | `paginas/meu/Hoje.tsx`                                                                                                         | `meu-espaco` (avisos, cartões, cor da nota, "Ver" pelo teclado, voltar)                                   |
| MS14–MS16   | o tradutor (servidor) e o sino do núcleo                                                                                       | `meu-pedidos` (o aviso da solicitação no sino de quem recebe)                                             |
| MS17–MS19   | nada pessoal no navegador (`no-store`, nada no `localStorage`); "(inativo)" vindo do servidor                                  | `meu-espaco` (localStorage), `meu-pedidos` (contraparte inativa: gravado aceito, novo recusado)           |
| MS20–MS35   | `paginas/meu/Agenda.tsx` (mês, semana, ano, o "+" do dia, formulário, excluir com confirmação)                                 | `meu-espaco` (criar pelo "+", plantão que passa da meia-noite, três vistas, reabrir, excluir)             |
| MS36–MS45   | `paginas/meu/Notas.tsx` (cor da paleta, fixar, arquivar, restaurar; o corpo com quebras e sanitizado)                          | `meu-espaco` (colar com Ctrl+V, "&" sem `&amp;` ao reabrir, fixar, arquivar, restaurar, excluir)          |
| MS46–MS53   | `paginas/meu/Tarefas.tsx`                                                                                                      | `meu-espaco` (Enter cria, selo de prazo, concluir, reabrir, editar, excluir)                              |
| MS54–MS70   | `paginas/meu/Solicitacoes.tsx` (abas, busca de pessoa, detalhe com responder e cancelar)                                       | `meu-pedidos` (duas pessoas: enviar, sino, aceitar → tarefa, "Aceita" do outro lado)                      |
| MS71–MS84   | `paginas/meu/Formularios.tsx` sobre `componentes/perguntas/Perguntas.tsx` generalizado (DMS9)                                  | `meu-pedidos` (cinco tipos, obrigatória, preencher, respostas no pedido, congelado, o próprio formulário) |
| MS85–MS110  | `paginas/meu/Email.tsx` (configuração, abrir com a senha, caixa, mensagem, responder, trancar)                                 | `meu-assistente` (endereço interno recusado pelo servidor; abrir, ler e responder com a caixa simulada)   |
| MS111–MS132 | `paginas/meu/Assistente.tsx` (funções, prévia, marcas, confirmação, saldo, resposta)                                           | `meu-assistente` (menu segue a configuração, prévia de verdade, marcas, confirmação, resposta, resumir)   |
| MS133–MS140 | `paginas/admin/assistente/Assistente.tsx`, item "Assistente (IA)" entre "E-mail" e "Auditoria" (AD26/AD27)                     | `meu-assistente` (posição no menu, só o admin global, chave nunca devolvida, modelos, teste da conexão)   |

Telas comuns a 390 px sem rolagem de lado, sem erro de console nem recusa de
CSP (o fundo da nota e a cor do compromisso pela prop `style` do React, que
a CSP aceita), e o service worker nunca guarda `/api` (`meu-espaco`,
"celular").

**Pacote principal (DMS12).** As telas do Meu espaço, a porta do módulo e a
folha `estilos/meu.css` ficam no pedaço `telas` (≈ 74 KB) e a da
administração num pedaço à parte (≈ 12 KB). O `index-*.js` foi de
**2 058 872 bytes** (antes, com o mesmo build) para **2 062 254 bytes**
(depois): 3 382 bytes a mais (as rotas, o menu e a generalização do
componente de perguntas), 34 898 bytes abaixo do teto de 2 097 152 do
pré-cache — espaço para a parte (d) do RH.

**Testes do §12.2 trocados.** `MODULO_AUDITORIA_E2E` e os avisos "sem
destino" do sino passaram ao módulo fictício `teste_nao_portado`
(`e2e/apoio/nucleo.ts`, `MODULO_FICTICIO_E2E`; na auditoria, o onchange do
filtro usa `admin` e o fictício entra pelo endereço); `shell.spec.ts` abre o
Hoje em `/app/meu` e o "não encontrado" vai ao fictício; `acesso.test.ts`
usa o módulo real (nome por pessoa e menu); `nucleo-sino-php` espera o pedido
no app; `nucleo-tradutor` espera `/app/admin/assistente`;
`meu-enderecos` e `meu-assistente` (menu) usam o módulo registrado, e a
marca `semTelas` do núcleo segue provada numa cópia marcada. A conta
`semModulo` do e2e (o Início vazio, AP28) ganhou a negação de todas as chaves
do Meu espaço (o módulo é de todos).

**Decisões da etapa Web:**

- O nome do módulo no menu lateral é o do módulo ("Meu espaço"), não o da
  pessoa: o `/me` leva `nomeNoMenu` quando o nome é por pessoa, como o
  `$manifest['name']` do `core/views/layout.php:171-178` (o topo e o Início
  continuam com o primeiro nome).
- O Hoje recebe a cor de cada nota (`cor` em `HojeNota`), que o PHP usava no
  fundo do cartão (`hoje.php:138`); o fundo vale para qualquer cor `#rrggbb`
  gravada, também as de fora da paleta que linhas antigas têm.
- A camada de contraste dos links do app não pinta o número do dia, o "+",
  os compromissos, o "+N mais" nem o cartão da nota (no PHP ficam na cor do
  texto): `estilos/meu.css` com a especificidade para valer.
- No e2e, a chamada à API de IA e a leitura da caixa de e-mail são
  respondidas no navegador (`page.route`): o destino da API de IA é fixo no
  servidor e o IMAP de teste é local, que a trava de SSRF recusa — os
  servidores falsos ficam nos testes de integração.

**Pendências para as próximas etapas:**

- Deploy: as do §13 (privilégios das tabelas do §8 e de `ia_uso`, firewall,
  timer `meu-lembretes`). **Feito na etapa Deploy (§15).**
- Integrar: as do §13 (diferencial da conta de e-mail, roteiro MEU-01..19
  reescrito para o app).
- Fora do módulo: o e2e `chat-revisao2.spec.ts` (web2-06, o "Reenviar" com
  homônimos) falha igual no commit da etapa API, antes destas telas (rodado
  numa cópia daquele commit): a menção escolhida não é gravada. Fica para a
  frente da Comunicação.

## 15. Estado na etapa Deploy (servidor), 26/12/2026

Preparado sem ligar nada na produção: o executor continua "php", os timers
só entram com `TAREFAS_NODE=1` (§8.5 do `deploy/vps/README.md`) e a saída de
rede nova nasce **fechada**. As mudanças nos arquivos comuns estão em blocos
delimitados "Meu espaço e Assistente: início/fim".

**Banco.** Os privilégios por coluna das nove tabelas do §8 estão em
`deploy/vps/mariadb/webapp-privilegios.txt` (origem `drizzle`): nenhuma
coluna de autoria no UPDATE (`user_id`, `remetente_id`, `destinatario_id`,
`formulario_id`), sem DELETE em `meu_solicitacoes`,
`meu_formulario_respostas`, `ia_uso` e `meu_email_contas`, respostas só
INSERT, e o UPDATE de `ia_uso` só no resultado da reserva (DMS8). O upsert
da conta de e-mail (`INSERT … ON DUPLICATE KEY UPDATE`) pede UPDATE em
todas as colunas do INSERT e SELECT nas que a cláusula lê (`ativo` entrou
por isso). As chaves `ia.*` e `meu.lembretes.ate` vão pela visão
`unificar_webapp_configuracoes`; o interruptor `meu.email.ativo` o Node só
lê. As nove tabelas saíram do export à parte e entraram no objeto `schema`
(§10): `schema-confere.test.ts` e `schema-confere-meu.test.ts` conferem, e o
`usuario-do-banco.test.ts` cobre cada coluna citada. O novo
`usuario-do-banco-meu.test.ts` (12 casos) roda o Meu espaço inteiro, a
administração do Assistente e a tarefa `meu-lembretes` com **só** esses
GRANT, prova as recusas do banco (troca de dono ou autor; DELETE dos
pedidos, das respostas, da conta de e-mail e do uso) e confere que a visão
não deixa gravar `meu.email.ativo`. O comentário
de `TABELAS_FORA_DO_NODE` do checkup diz que nenhuma tabela do módulo fica
de fora.

**Lembretes (DMS1).** `unificar-tarefa@meu-lembretes.timer` a cada 5
minutos, sem complemento (a unit modelo: sem gravação em disco e sem rede de
fora); o `executor-unico.test.ts` confere o timer e o prazo de 15 minutos do
`smoke-test.sh --tarefas`. O ensaio local (`ensaio-local.sh tarefas`, passo
5d) roda a unit na caixa imitada com o usuário de banco de produção: com o
executor php ela sai com 0 sem aviso e sem mexer na marca d'água; com o
node grava um aviso só para a pessoa ativa (a desativada não recebe), conta
os compromissos da janela, adianta a marca e grava o registro; de novo em
seguida, nada repete; o journal e o registro só com contagens.

**Saída de rede (DMS2, DMS3, DMS6).** Em `deploy/vps/lib/webapp.sh` (seção
"Rede" da unit da API, `webapp_rede_da_api`):

| Situação                                                               | A unit da API                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Como vem (`MEU_EMAIL_SAIDA` ausente ou 0; `ia.ativo` diferente de '1') | `IPAddressDeny=any` de sempre; nada para a API de IA; a tabela nftables não existe                                                                                                                                                                    |
| `MEU_EMAIL_SAIDA=1` e `meu.email.ativo` diferente de '0'               | nega só as redes internas e reservadas (IPv4 e IPv6) e carrega, antes da API subir, `nftables/unificar-saida-webapp.nft` preenchido: para o UID do app novo, fora os endereços já liberados um a um, só TCP nas portas `MEU_EMAIL_PORTAS_IMAP`/`SMTP` |
| `meu.email.ativo = '0'` (à mão no banco¹)                              | fecha de novo no próximo `provisionar.sh --somente webapp`; a tabela é apagada só **depois** de a API reiniciar (nenhuma janela aberta)                                                                                                               |
| `ia.ativo = '1'`                                                       | `IPAddressAllow=` de `IA_REDES` (redes fixadas pela TI) ou do host da API resolvido no provisionamento (o mesmo host do `ENDPOINT_DA_API` do cliente; o teste confere)                                                                                |
| Moodle ligado                                                          | saída aberta, como antes (nada disso se aplica)                                                                                                                                                                                                       |

¹ Nenhuma tela grava `meu.email.ativo` (nem a do PHP, que não tem a chave,
nem a do app; a visão `unificar_webapp_configuracoes` a exclui de
propósito): desligar é, como root, `INSERT INTO settings (setting_key,
setting_value) VALUES ('meu.email.ativo','0') ON DUPLICATE KEY UPDATE
setting_value='0'` e depois `provisionar.sh --somente webapp`, como o
`deploy/vps/README.md` documenta (revisão 2, carga2-06; antes este texto
dizia "pela tela").

`MEU_EMAIL_SAIDA` e `IA_REDES` ficam comentados no `webapp.env.modelo` (só o
provisionar os lê; nenhuma credencial em arquivo versionado). Testes:
`implantacao-meu.test.ts` (22 casos: rede fechada, aberta, Assistente,
Moodle, portas, regra nftables preenchida e conferida com `nft -c`, ordem no
provisionar, aplicar e apagar, Nginx, service worker, rotas do smoke com o
método de cada sonda) e o
ensaio (passo 5e: a rede renderizada nos três casos, a regra conferida com
`nft -c` — nunca carregada no ensaio: o firewall da máquina é de todos — e
a unit com essa rede no `systemd-analyze verify`).

**Nginx.** `location /app/api/meu/` com `client_max_body_size 1m`, e a
configuração do Assistente na administração (`location =
/app/api/admin/assistente`, GET/PUT) também com 1 MB — sem ela o corpo
grande passaria pelos 72 MB do bloco de fora e só o Node recusaria (o
ensaio pegou: 401 em vez de 413); o envio do Assistente e o "Testar a
conexão" da administração com
`proxy_read_timeout 75s` (o cliente espera até 60 s); a busca de pessoas
(`/app/api/meu/pessoas?q=`) com `error_log /dev/null` — o access log já não
grava a query (`log_format unificar_sem_args`), mas o error log do Nginx
gravaria a linha do pedido com o trecho de nome. O service worker não
guarda nada de `/api/` (NetworkOnly; conferido no teste de implantação), e
as telas não usam armazenamento do navegador (DMS11).

**Smoke e runbook.** `smoke-test.sh --app`: as telas do Meu espaço e a da
administração do Assistente respondem a casca; as rotas da API pedem login
(401 JSON, `no-store`); corpos de 2 MB nas rotas de escrita dão 413. README
§20, seção "Meu espaço e Assistente no servidor (etapa 8)": banco,
lembretes, a tabela da saída de rede, como ligar e desligar, Nginx, service
worker e smoke.

**Decisões do dono, como o Deploy as aplica.** Aprovadas pelo dono em
27/12/2026: DMS1 (lembrete pelo sino, timer de 5 minutos), DMS2
(interruptores: o Assistente nasce desligado também na rede; o e-mail
continua ligado na tela, como no PHP) e DMS6 (modelos e preços pela
configuração; nenhum identificador de modelo nos arquivos do servidor).
Seguem como padrão a confirmar pelo dono: DMS3 (IMAP/SMTP para qualquer
host público, só nas portas da lista, redes internas negadas como segunda
camada da trava de SSRF), DMS4 (nenhuma coluna de senha; a senha fica na
sessão cifrada do Redis) e DMS8 (teto atômico; o UPDATE de `ia_uso`
limitado à reserva).
Decisão nova desta etapa, parte da DMS3 e **padrão a confirmar pelo dono**: a saída da caixa
pessoal exige também `MEU_EMAIL_SAIDA=1` no `webapp.env` — sem ela a rede
fica fechada mesmo com o interruptor da tela ligado (a caixa responde que
não conseguiu conectar). **Troca:** abrir junto com o interruptor da tela =
apagar a variável e deixar só `meu.email.ativo` decidir.

**Pendências.**

- Virada (etapa 11): ligar `MEU_EMAIL_SAIDA=1` quando a caixa pessoal
  passar ao Node; preencher `IA_REDES` se o Assistente for ligado (o host
  da API fica atrás de CDN e troca de endereço; sem `IA_REDES`, os
  endereços resolvidos no provisionamento envelhecem e o Assistente passa a
  responder "indisponível" até o provisionar rodar de novo); o timer
  `meu-lembretes` entra com os outros (`TAREFAS_NODE=1`).
- Mudar o interruptor do e-mail ou do Assistente pela tela só muda a rede
  no próximo `provisionar.sh --somente webapp` (até lá vale a camada da
  API: interruptor desligado = rotas 404; rede fechada com interruptor
  ligado = a conexão falha, sem abrir nada).
- A saída de verdade (a regra carregada e uma conexão IMAP para fora) não é
  exercitada no ensaio: o ensaio não tem systemd como PID 1 nem rede
  pública, e o nftables da máquina é compartilhado. Fica para o VPS de
  testes.
- Integrar: as do §13 (diferencial da conta de e-mail, roteiro
  MEU-01..19 reescrito para o app).

## 16. Revisão, rodada 1 (27/12/2026)

Correção dos achados confirmados da revisão (segurança, carga, fidelidade
ao PHP e telas). Cada um tem um teste que falhava antes e passa depois: o
defeito foi reintroduzido para ver o teste pegar, e desfeito. A exceção é o
fid1-03, que é de texto (o código já fazia o certo): o teste fixa o
comportamento que o texto novo descreve.

### 16.1 O que mudou, achado a achado

| Achado                        | O que mudou                                                                                                                                                                                                                                                                                                                                                   | Teste                                                                                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-01, carga1-02, carga1-03 | Cliente IMAP com orçamento de bytes por resposta contado na chegada (o socket cai ao passar), literal lido em fluxo com o que se guarda limitado, literal acima do orçamento recusado antes de ler, pedaços sem `Buffer.concat` repetido, prazo total de 60 s; no máximo 2 conversas por pessoa e 16 no processo (429)                                        | unidade `meu-imap-tetos`: servidor hostil (700 literais de 1 MiB, 2 × 20 000 linhas, lista de 30 × 512 KiB) contra um processo filho com 256 MB de heap; limites por pessoa e no processo |
| carga1-04                     | STARTTLS com prazo: o aperto de mão que não termina derruba os dois sockets com "Tempo esgotado na criptografia (STARTTLS) com o servidor de e-mail."                                                                                                                                                                                                         | unidade `meu-imap-tetos` (servidor calado depois do "OK Begin TLS")                                                                                                                       |
| carga1-01                     | `htmlParaTexto` (script/style e `<li>`) e o separador de endereço trocados por varreduras lineares, com a mesma saída das expressões                                                                                                                                                                                                                          | unidade `meu-mime-linear`: 2 MiB hostis em menos de 200 ms; 4 000 HTML e 6 000 endereços sorteados iguais às expressões antigas                                                           |
| seg1-02                       | O servidor tira `position`, `z-index`, `top`/`right`/`bottom`/`left`, `inset*`, `transform*`, `translate`, `rotate` e `scale` do `style`; a caixa da tela (`.meu-email-corpo`) é o bloco que contém um `position: fixed` (`contain: layout paint`, `isolation`, `overflow`)                                                                                   | unidade `meu-email-html-rede` (estilos de sobreposição); e2e `meu-revisao1` (o fixed fica dentro da caixa e o "Responder" recebe o clique)                                                |
| seg1-03, web1-07              | Imagem só `data:image/…` (tab, CR e LF tirados de qualquer lugar e controles das pontas, como o navegador faz); `src`, `srcset`, `poster`, `href` e `xlink:href` de fora removem o elemento; `style` com `url(` sai; "imagens bloqueadas" também quando o filtro tira `url(…)`, `image-set(`, `background`, `poster`, `srcset`, `@import`, `lowsrc`, `dynsrc` | unidade `meu-email-html-rede` (variantes com barra invertida e sem barras; o aviso em cada sinal)                                                                                         |
| seg1-04 (núcleo)              | `nucleo/email/redeSegura.ts`: as faixas especiais do IPv6 (XMS27); `deploy/vps/lib/webapp.sh`: a mesma lista em `WEBAPP_REDES_INTERNAS` (o ::1 dentro de ::/96 continua liberado pelo localhost do systemd)                                                                                                                                                   | unidade `meu-email-html-rede` (cada faixa com e sem a exceção; a lista do deploy contém todas as do núcleo)                                                                               |
| seg1-05                       | Resposta de múltipla escolha acima do TEXT → 422 "texto longo demais", nada gravado (antes: 500 do banco)                                                                                                                                                                                                                                                     | integração `meu-organizacao` (20 000 marcadas → 422; 10 000 → 200)                                                                                                                        |
| fid1-01                       | Toda rota de escrita exige o `view` do assunto **e** a ação (`{ todas: [view, ação] }`), como o `core_require` do topo de cada página do PHP                                                                                                                                                                                                                  | integração `meu-organizacao` (ações concedidas e views negadas: 22 rotas de escrita → 403 e nada gravado)                                                                                 |
| fid1-02                       | `lembrete_em` e o fim do plantão contados como o PHP: instante no fuso de São Paulo (hora que não existe usa o deslocamento de antes do salto; hora repetida fica com a primeira)                                                                                                                                                                             | diferencial `meu-funcoes` (mais de 15 000 casos contra o PHP: todos os dias de fevereiro, março, outubro e novembro de 1985 a 2019 e 3 000 datas sorteadas de 1900 a 2100)                |
| fid1-03                       | Texto do DMS1 corrigido: lembrete que já tinha passado ao salvar dispara se ainda estiver depois da marca d'água                                                                                                                                                                                                                                              | integração `meu-lembretes` (10:21 dispara, 10:19 não)                                                                                                                                     |
| fid1-04                       | Documentos: XMS23 fechado na §5; XMS das PDMS12, PDMS17 e PDMS18 (XMS24, XMS30, XMS31) e a frase da §6 sobre o PDMS16; `dia` e `novo` no MS14 e na §3.4; as contagens em `arquitetura.md` e `migracao-total.md`                                                                                                                                               | —                                                                                                                                                                                         |
| carga1-05                     | A lista de solicitações não traz a mensagem nem a resposta, vem de 200 em 200 com `pagina` e `temMais` ("Ver mais" na tela); o resumo do Assistente lê página a página só até passar do corte de 24 000                                                                                                                                                       | integração `meu-organizacao` (3 500 pedidos de 60 KB: cada página abaixo de 1 MB, as 18 páginas cobrem todos sem repetir; antes, 220 MB)                                                  |
| carga1-05 (estendido)         | Como a correção sugerida pedia: notas (MEDIUMTEXT desde o carga1-07) e tarefas abertas em páginas por orçamento de bytes (100 notas ou 200 tarefas, 4 MiB de texto; o primeiro item sempre; `inicio` e `proximo`), "Ver mais" nas duas telas e o total de abertas no topo; agenda e Hoje sem a descrição                                                      | integração `meu-organizacao` (300 notas de 200 000 caracteres: 60 MB numa resposta antes; 300 tarefas e 300 compromissos de 60 KB: 19 e 18 MB antes); e2e `meu-revisao1` ("Ver mais")     |
| carga1-06                     | Reserva do teto pelo custo máximo (bytes UTF-8 + `max_tokens`) e recusa quando o saldo exato não cobre a reserva                                                                                                                                                                                                                                              | integração `meu-assistente` (20 simultâneas em CJK com o uso alto devolvido pelo servidor falso: 2 saem, gasto ≤ saldo; antes, as 20 saíam)                                               |
| carga1-07                     | Conteúdo da nota com o teto do MEDIUMTEXT (antes, o do TEXT)                                                                                                                                                                                                                                                                                                  | integração `meu-organizacao` (nota de 70 KB grava; a de 100 KB gravada pelo PHP aceita a troca de cor)                                                                                    |
| web1-01                       | "Resumir": depois do envio e da prévia vencida (409) a tela pede outra prévia (antes ficava em "Montando o texto…")                                                                                                                                                                                                                                           | e2e `meu-revisao1`                                                                                                                                                                        |
| web1-02                       | Administração › Assistente: depois do "Salvar" (e da lista de modelos recusada) a página volta ao topo, onde está o aviso                                                                                                                                                                                                                                     | e2e `meu-revisao1` (390 px: o aviso na tela)                                                                                                                                              |
| web1-03                       | "Testar a conexão" trava e mostra "Testando a conexão…" enquanto a chamada não volta                                                                                                                                                                                                                                                                          | e2e `meu-revisao1` (um pedido só, botão travado)                                                                                                                                          |
| web1-04                       | Solicitações: o detalhe rola até a vista e o foco vai para o título (`tabIndex=-1`); o "Fechar o pedido" devolve o foco ao pedido da lista                                                                                                                                                                                                                    | e2e `meu-revisao1` (390 px, 25 pedidos)                                                                                                                                                   |
| web1-05                       | E-mail: o resultado do "Responder" fica junto do formulário (`role=status`/`alert`) e o corpo enviado sai do campo                                                                                                                                                                                                                                            | e2e `meu-revisao1` (390 px)                                                                                                                                                               |
| web1-06                       | Tarefas: depois do "Concluir" o foco vai para o "Concluir" da seguinte (ou da anterior, ou o título da lista) e a região viva anuncia "Tarefa concluída: …"                                                                                                                                                                                                   | e2e `meu-revisao1`                                                                                                                                                                        |
| web1-08                       | Nota colorida: `--bs-body-color-rgb` e `--bs-emphasis-color(-rgb)` escuros no cartão (o título usa `.text-body`)                                                                                                                                                                                                                                              | e2e `meu-revisao1` (exclusivo: claro, escuro e automático com aparelho escuro, acima de 4,5:1)                                                                                            |
| web1-09                       | Visão do ano: o dia com compromisso com fundo suave da primária, contorno na primária e o número na cor do texto (sobre a primária cheia, a primária clareada do escuro fica onde nem o branco, 3,75:1, nem o escuro da paleta, 3,9:1, passam)                                                                                                                | e2e `meu-revisao1` (os mesmos três temas)                                                                                                                                                 |

### 16.2 Estado final dos requisitos afetados

- **MS8** — gravar exige o `view` e a ação (paridade com o PHP).
- **MS14** e **§3.4** — com `dia` (agenda) e `novo` (formulários).
- **MS32** — `lembrete_em` e o fim do plantão iguais aos do PHP também nos
  dias de troca do horário de verão.
- **MS37**, **XMS4**, **PDMS14** — o conteúdo da nota é MEDIUMTEXT e grava
  como no PHP; o teto do TEXT vale para o resto (e para a múltipla escolha).
- **MS56** — ordem do PHP, em páginas de 200, com o id no fim (XMS28).
- **MS23**, **MS40**, **MS50** — agenda e Hoje sem a descrição; notas e
  tarefas abertas em páginas por orçamento de bytes (XMS32).
- **MS87** — com as faixas especiais do IPv6 (XMS27).
- **MS96**, **MS109** — orçamentos de bytes, prazo total, STARTTLS com
  prazo e limite de conversas (XMS24).
- **MS97** — o leitor MIME em tempo linear (XMS25).
- **MS98** — filtro de estilo e de imagem (XMS26).
- **MS129** — reserva pelo custo máximo, recusa quando não cabe (XMS29).
- **DMS1** — o texto do lembrete atrasado corrigido.

### 16.3 Divergências e defeitos novos

- Divergências: **XMS23** (fechada na §5; já tinha teste), **XMS24** a
  **XMS32**.
- Defeitos do PHP: **PDMS20** (sobreposição no HTML do e-mail), **PDMS21**
  (IPv6 especial na trava de SSRF), **PDMS22** (retrocesso quadrático do
  `Mime`), **PDMS23** (lista de solicitações sem `LIMIT`), **PDMS25**
  (notas, tarefas e compromissos sem `LIMIT`, com o texto) e **PDMS24**
  (observação: o erro de abrir a caixa sem a troca da senha). Ficam no PHP
  até a virada, por decisão do dono de 24/12/2026; o app já nasce sem eles —
  com uma correção da revisão 2 (carga2-02): nesta rodada a agenda e o Hoje
  só perderam a descrição e continuavam sem teto de compromissos; o teto
  por resposta e por pessoa veio na §17 (XMS36).

### 16.4 Outros ajustes da rodada

- `roteiro-meu-espaco.md` apontava a execução dos testadores para uma
  seção deste documento que a etapa Integrar não chegou a escrever (o
  `docs-ancoras` acusava a âncora quebrada desde o commit de base da
  revisão). O link passa a citar a pendência (§12.3); o registro da
  execução no ambiente de testes continua pendente da etapa Integrar.
- O `medir-documentos.test.ts` (Documentos) recusa, por desenho, banco cujo
  nome não tenha um segmento de teste (`teste`, `test`, `e2e`...): a rodada
  completa desta revisão usou um banco `unificar_meu8_…_teste`.
- O e2e da agenda (`meu-espaco.spec.ts`) contava o plantão duas vezes na
  semana de hoje e falhava aos domingos: a semana vai de segunda a domingo
  (`strtotime('monday this week')`, como o PHP), e o dia seguinte de um
  domingo já é a semana que vem. O teste passa a conferir uma vez em cada
  semana quando hoje é domingo (a tela estava certa).
- As referências do teste visual da Aparência (`aparencia-visual`: galeria
  clara e escura e a tela de Aparência) regravadas num banco recriado, com o
  que esta etapa acrescentou ao shell: o Meu espaço no topo (com o nome da
  pessoa) e "Assistente (IA)" no menu da Administração. Só o topo e o menu
  lateral mudaram (conferido imagem a imagem). A tolerância de 0,3% escondia
  as duas diferenças num banco limpo; num banco já usado pela integração (a
  ordem dos módulos mexida) a soma passava dela. Por isso a rodada completa
  recria o banco do e2e antes do e2e.
- O e2e sobe a API com `RH_CANAL_BILHETES_POR_CONTA=200`: a cota de bilhetes
  do canal de denúncias (12 por conta na hora cheia) contava a execução
  inteira, e o terceiro tema do contraste do canal (`aparencia-rh-parte-c`)
  ficava sem bilhete quando os testes do canal tinham rodado na mesma hora
  (falha intermitente, de relógio, sem relação com o Meu espaço). A cota
  continua testada na integração (`rh-parte-c-revisao1`/`revisao2`).
- Rodadas completas da revisão: na primeira, duas falhas de tempo em
  testes de outros módulos, que este porte não toca, passaram ao rodar de
  novo (`rh-revisao1`, carga1-01/XR36: os seis CSV simultâneos às vezes
  terminam antes de encher as vagas e a fila, e nenhum recebe o 503
  esperado; `enfermagem-revisao1`, web1-02: a importação grava antes de o
  teste ver "Gravando a importação…"; a falha da faixa `chromium` impede as
  faixas seguintes, que passaram depois com `--no-deps`). Ficam relatadas
  para as frentes donas desses testes. A rodada final, depois da extensão
  do carga1-05, passou inteira (test, e2e com 605 testes, caracterização).

## 17. Revisão, rodada 2 (27/12/2026)

Correção dos achados confirmados da segunda revisão (segurança, fidelidade
ao PHP, telas, carga e implantação). Cada um tem um teste que falhava antes
e passa depois: o defeito foi reintroduzido (o código antigo de volta, ou o
teto desligado) para ver o teste pegar, e desfeito. As exceções são os três
achados de texto — fid2-04 (o código já recusava; corrigidos o comentário e
o MS90), fid2-05 (o código já recusava; corrigidos a §6 e o MS86) e
carga2-06 (o README e a §15 citavam uma tela que não existe) —: os testes
fixam o comportamento que o texto novo descreve (o do carga2-06 confere o
próprio texto e falha com o README antigo).

### 17.1 O que mudou, achado a achado

| Achado    | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Teste                                                                                                                                                                                                                       |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg2-01   | `email/tentativas.ts`: no máximo 5 falhas em 15 min por pessoa **e** por conta (usuário + servidor; na chave do Redis só o HMAC, com chave derivada da `APP_KEY`), conferidas antes de conectar → 429 com Retry-After e "Muitas tentativas…", sem LOGIN; o sucesso zera as duas; a falha de conexão ou de LOGIN vai à auditoria como `meu.email.abrir` `{ok:false}` (só o id, XMS2)                                                                                  | integração `meu-revisao2-email` (5 LOGIN e 30 recusas sem LOGIN; a senha certa também barrada na janela; a mesma conta barrada para outra pessoa, outra conta não; auditoria só com `ok`; o Redis sem a conta em claro)     |
| seg2-02   | `cliente.ts` devolve o `usage` também na resposta 200 sem texto (recusa, só raciocínio); `perguntar.ts` fecha a linha com o custo real nesse caso, mantém a reserva do custo máximo quando não se sabe se houve cobrança (tempo esgotado, conexão caída, corpo 200 ilegível) e usa a estimativa do PHP só na recusa da API com status                                                                                                                                | integração `meu-assistente` (60 envios com recusa em CJK e uso alto: gravado = real ≤ saldo; antes 2,65× o teto; sem `usage`, corpo ilegível e servidor fora do ar: a reserva; 502 com HTML: a estimativa)                  |
| seg2-05   | `estiloPermitidoNoEmail`: lista de **permitidas** (cor, fundo sem imagem, fonte, texto, margem e recuo não negativos, borda, tamanho, tabela, lista), comentários CSS trocados por espaço antes de separar, nome comparado em minúsculas sem espaços; o atributo `class` sai do HTML da mensagem                                                                                                                                                                     | unidade `meu-revisao2` (`position/**/:fixed`, `top/* x */: 0`, `pos/**/ition`, comentário sem fechar, margem e recuo negativos, `class="position-fixed … z-3"`)                                                             |
| fid2-01   | `Meu.dataDaCaixa`: `d/m H:i` e `d/m/Y H:i` por fatias do `AAAA-MM-DD HH:MM:SS` que a API entrega (o `Date.parse` lia como hora local do aparelho); os mocks do e2e passam a usar o formato real da API                                                                                                                                                                                                                                                               | e2e `meu-revisao2` (contexto em `America/Manaus`: `16/12 15:30` e `16/12/2026 15:30`)                                                                                                                                       |
| fid2-02   | Pedir recusa (422) a mensagem que não cabe no detalhe da tarefa do aceite; aceitar corta o detalhe no TEXT, sem partir caractere (o pedido antigo, gravado pelo PHP com 64 KiB, passa a poder ser aceito)                                                                                                                                                                                                                                                            | integração `meu-revisao2-organizacao` (65 520 bytes → 422; no limite exato → aceita; pedido antigo em "ã" → aceito, detalhe ≤ 65 535 bytes, sem U+FFFD)                                                                     |
| fid2-03   | `dataDoCabecalho`: o instante vai a São Paulo pelo tzdata (`instanteEmSaoPaulo`/`dataHoraEmSaoPaulo`), não por UTC−3 fixo; aceitos "Dec 16 2026", ISO com ou sem "T" e fração, AM/PM, deslocamento com ou sem ":" e "GMT", a tabela de abreviações do PHP (em segundos: as horas locais antigas têm segundos), um segundo deslocamento ignorado e o comentário de uma palavra, como o strtotime                                                                      | diferencial `meu-revisao2` (contra o `Core\Mime::mensagem` do PHP: corpus da revisão, ~90 bordas, as 150 abreviações e as letras militares, as trocas de horário de 1985 a 2019 e 2 000 datas sorteadas)                    |
| fid2-04   | Mantida a recusa mais estrita (só a própria máquina por http); o comentário de `requisicaoSegura`, o MS90 e a XMS38 dizem o que o código faz                                                                                                                                                                                                                                                                                                                         | unidade `meu-revisao2` (`portal.local`, `unificar.test`, `127.0.0.2`, `x.localhost` recusados; localhost aceito)                                                                                                            |
| fid2-05   | A §6 e o MS86 dizem o que o código faz: a porta SMTP vazia é recusada ao salvar e nada é gravado                                                                                                                                                                                                                                                                                                                                                                     | integração `meu-revisao2-email` (porta vazia → 422, nenhuma linha)                                                                                                                                                          |
| fid2-06   | O `\s` das expressões portadas do `Mime` (o `<br>` do `htmlParaTexto`, o separador de endereço e o `parametro`) virou a classe do PCRE sem `/u`; a equivalência passa a ser conferida contra o PHP, não contra as expressões JavaScript antigas                                                                                                                                                                                                                      | diferencial `meu-revisao2` (U+00A0, U+3000 e outros dentro do `<br>`; 300 combinações sorteadas)                                                                                                                            |
| fid2-07   | `assuntoDaLista` com o `?:` do PHP ('0' → "(sem assunto)"); `Meu.bytesComoPhp` com o separador de milhar e o TB do `HealthCheck::bytes`                                                                                                                                                                                                                                                                                                                              | diferencial `meu-revisao2` (assuntos; 3 000 tamanhos contra o PHP); integração `meu-revisao2-email` (a lista); e2e `meu-revisao2` (`1.000 B`)                                                                               |
| carga2-01 | O "Responder" atrás de vagas próprias (1 envio por pessoa, 8 no processo; 429 "Já há uma resposta sendo enviada…"); a mensagem só é montada dentro da vaga                                                                                                                                                                                                                                                                                                           | integração `meu-revisao2-email` (20 simultâneos contra um SMTP calado: 1 conversa, 19 × 429; antes, 600 chegavam e o RSS passava de 1,6 GB); unidade `meu-revisao2` (o teto do processo)                                    |
| carga2-02 | Agenda e Hoje com no máximo 2 000 compromissos por resposta (`cortado` e o aviso "período cheio"; o total contado à parte), piso de `inicio` (dois dias antes do período) e no máximo 20 000 compromissos por pessoa ao criar                                                                                                                                                                                                                                        | integração `meu-revisao2-organizacao` (5 000 compromissos: 12 vistas ano simultâneas abaixo de 2 MB cada, antes os 5 000 inteiros — 57 MB com 100 mil; mês e Hoje inteiros; o plantão na semana; o 20 001º recusado)        |
| carga2-03 | `packages/db/migracoes-do-d/003_meu_solicitacoes_indice_do_formulario.sql` (idempotente): `idx_meu_sol_form`. Fica na lista das migrações do D (a etapa 11 a leva para `sql/migrations/node/` com o índice no schema Drizzle e no schema-confere): o PHP o toleraria, mas ir antes pediria escrever fora do `webapp/`; antes da virada o app não atende ninguém                                                                                                      | integração `meu-revisao2-organizacao` (num banco à parte, para o dos testes continuar igual ao do PHP: sem o índice, EXPLAIN de 200 mil linhas; com a migração, duas vezes, o índice e "Meus formulários" abaixo de 500 ms) |
| carga2-04 | Teto para mostrar o HTML formatado (20 000 nós estimados, 512 KiB; acima, o texto e o aviso, `htmlGrandeDemais`); o sanitizador e o filtro do app numa árvore só (sem serializar e analisar de novo), com pilha em vez de recursão                                                                                                                                                                                                                                   | unidade `meu-revisao2` (2 MiB densos não cabem; no teto, < 200 ms); integração `meu-revisao2-email` (duas leituras simultâneas: maior pausa do laço < 600 ms, antes 2,1 s)                                                  |
| carga2-05 | `unificar-app.conf`: `location /app/api/meu/email/` com `proxy_read_timeout 75s` (o IMAP tem 60 s no total; o envio, 3 × 20 s)                                                                                                                                                                                                                                                                                                                                       | unidade `implantacao-meu` (75 s ≥ os prazos + 10 s); ensaio local (`nginx -t` da configuração renderizada)                                                                                                                  |
| carga2-06 | `deploy/vps/README.md` e a §15: nenhuma tela grava `meu.email.ativo`; o comando de desligar (INSERT como root + `provisionar.sh --somente webapp`) documentado                                                                                                                                                                                                                                                                                                       | unidade `implantacao-meu` (o comando no README, nenhuma tela citada, nenhuma rota que grave a chave)                                                                                                                        |
| web2-01   | `meu.css`: `.meu-modulo .bg-body-tertiary` na superfície da paleta com o texto do fundo (o padrão do RH, web1-02). A causa é do núcleo da aparência (a paleta não define `--bs-tertiary-bg-rgb`, nem no PHP) e atinge também `admin/email/Recebimento.tsx`, `admin/aparencia/Temas.tsx` e `admin/rh/Aniversariantes.tsx`: **relatado**, não corrigido aqui (não bloqueia esta etapa, e o `cssDaMarca` é conferido byte a byte com o PHP no diferencial da Aparência) | e2e `meu-revisao2` (exclusivo: a prévia acima de 4,5:1 nos três temas; antes 1,17:1)                                                                                                                                        |
| web2-02   | `.meu-email-corpo`: papel claro fixo (`#fff`, `#212529`, `color-scheme: light`), com borda e respiro; links em `#0a58ca`                                                                                                                                                                                                                                                                                                                                             | e2e `meu-revisao2` (exclusivo: `color:#222` e célula branca acima de 4,5:1; antes 1,17:1 e 1,24:1)                                                                                                                          |
| web2-03   | Sem `max-width` nas tabelas e sem `overflow-wrap: anywhere` dentro delas; a imagem em célula sem `max-width`; a caixa rola para o lado                                                                                                                                                                                                                                                                                                                               | e2e `meu-revisao2` (390 e 1 280 px: a coluna de texto do boletim com mais de 330 px e numa linha só; a estreita com mais de 50 px; antes 74/296 e 16 px)                                                                    |
| web2-04   | Sem o `min-width: 560px` da `.agenda-mes` (como o PHP)                                                                                                                                                                                                                                                                                                                                                                                                               | e2e `meu-revisao2` (390 px: Seg a Dom inteiros na tela, sem rolagem)                                                                                                                                                        |
| web2-05   | Notas e construtor de formulários: ao abrir pela edição, o cartão rola até a vista e o foco vai para o título                                                                                                                                                                                                                                                                                                                                                        | e2e `meu-revisao2` (390 px, 30 notas e 25 formulários: o último "Editar")                                                                                                                                                   |
| web2-06   | `useGravar`: na recusa, a página volta ao topo, onde está o aviso (como as telas da Administração)                                                                                                                                                                                                                                                                                                                                                                   | e2e `meu-revisao2` (agenda a 390 px com título só de espaços; construtor com 6 perguntas a 1 280 px)                                                                                                                        |
| web2-07   | Assistente: o botão não é desabilitado (aria-disabled, aria-busy; o envio é ignorado enquanto ocupado); depois do "Revisar" o foco vai para a prévia, depois do envio para o título "Resposta"                                                                                                                                                                                                                                                                       | e2e `meu-revisao2` (Tab + Enter com a prévia atrasada 500 ms)                                                                                                                                                               |
| web2-08   | Agenda com `placeholderData: keepPreviousData`: a tela e o link com o foco ficam enquanto o período novo carrega; o rótulo na região viva que já existe                                                                                                                                                                                                                                                                                                              | e2e `meu-revisao2` ("Próximo" e "Semana" pelo teclado; com a resposta atrasada 800 ms, o h1 e a navegação na tela)                                                                                                          |
| web2-09   | Arquivar e Restaurar nota (foco no mesmo botão da vizinha, ou no título da tela, e anúncio), Reabrir tarefa (foco no "Concluir" dela e anúncio), Aceitar/Recusar/Concluir pedido (sem `disabled`; foco no título do pedido)                                                                                                                                                                                                                                          | e2e `meu-revisao2`                                                                                                                                                                                                          |
| web2-10   | O construtor usa `useAvisoAoSair` (novo `componentes/avisoAoSair.ts`, o mesmo padrão do RH, num lugar comum; `liberar()` antes de navegar depois de salvar ou excluir). O RH continua com o seu (`rh/parteC.tsx`) para não mexer na frente (d); pode passar a importar daqui na junção                                                                                                                                                                               | e2e `meu-revisao2` (o menu "Notas" pergunta com perguntas digitadas; depois de salvar, não)                                                                                                                                 |
| web2-12   | `meu.css`, dentro de `@supports`: a pílula marcada e a mensagem aberta na lista com texto preto ou branco pela luminância da primária (a regra oklch do RH e do Planejamento)                                                                                                                                                                                                                                                                                        | e2e `meu-revisao2` (exclusivo: `medirContraste('main')` sem nada abaixo do mínimo nos três temas; antes 3,92:1 e 3,75:1)                                                                                                    |
| web2-13   | As opções do "Modelo" vêm das linhas em edição (identificador e rótulo, sem repetir); o escolhido que sai da lista fica marcado "(fora da lista)", com aviso                                                                                                                                                                                                                                                                                                         | e2e `meu-revisao2`                                                                                                                                                                                                          |
| web2-14   | "Porta do IMAP", "Cripto do IMAP", "Porta do SMTP" e "Cripto do SMTP" para o leitor de tela (o complemento em `visually-hidden`)                                                                                                                                                                                                                                                                                                                                     | e2e `meu-revisao2` (`getByLabel` exato: um campo para cada nome; nenhum só "Porta")                                                                                                                                         |

### 17.2 Estado final dos requisitos afetados

- **MS23**, **MS26** — interseção com o piso de `inicio` e no máximo 2 000
  compromissos por resposta; o total do período contado à parte quando a
  lista vem cortada (XMS36).
- **MS59**, **MS60** — a mensagem que não cabe no detalhe da tarefa é
  recusada ao pedir; o aceite corta o detalhe no TEXT (XMS34).
- **MS86** — porta SMTP vazia recusada ao salvar (XMS8).
- **MS90** — http só na própria máquina (XMS38); teto de falhas e auditoria
  da falha (XMS33).
- **MS95**, **MS96** — assunto '0' como o PHP; data do cabeçalho pelo
  tzdata e pelos formatos do strtotime (XMS39).
- **MS97** — o `\s` do PCRE sem `/u` (XMS25).
- **MS98** — estilos por lista de permitidas e sem `class`; papel claro e
  tabela que rola; teto de exibição (XMS26, XMS37).
- **MS100** — tamanho do anexo com o separador de milhar.
- **MS105** — o "Responder" com teto de envios (XMS35).
- **MS127**, **MS129** — o uso real na resposta 200 sem texto; a reserva
  quando não se sabe se houve cobrança (XMS40).
- **DMS2** — o corte "só desligar" da caixa pessoal tem o comando
  documentado (não há tela para `meu.email.ativo`).
- **DMS12** — as telas continuam no pedaço `telas` sob demanda (84 KB); o
  `index-*.js` foi de 2 063 056 bytes (o build da revisão 1) para
  2 063 712 (656 bytes a mais: os textos novos e as duas funções de
  formatação do `Meu` no pacote comum), 33 440 bytes abaixo do teto de
  2 097 152 do pré-cache.

### 17.3 Divergências e defeitos novos

- Divergências: **XMS33** a **XMS41** (§5); **XMS26** reescrita (lista de
  permitidas).
- Defeitos do PHP: **PDMS26** (abrir a caixa sem teto de tentativas e sem
  auditoria da falha), **PDMS27** (aceitar pedido perto de 64 KiB dá erro do
  banco), **PDMS28** (resposta 200 sem texto grava a estimativa, não o uso),
  **PDMS29** (tema escuro: prévia do Assistente e corpo do e-mail ilegíveis;
  rótulos repetidos) e **PDMS30** (sem índice em `formulario_id`). Ficam no
  PHP até a virada, por decisão do dono de 24/12/2026; o app já nasce sem
  eles. Nenhum é urgente de segurança, LGPD ou perda de dado no PHP.
- Correções de produção (§1.2): nenhuma das desta rodada toca U6, D1, D9,
  D10 ou D11 (o fuso de São Paulo pelo tzdata da data do e-mail segue a
  mesma regra das contas de data do D9/D10).

### 17.4 Outros ajustes da rodada

- Os mocks da caixa no e2e (`meu-assistente`, `meu-revisao1`) passam a usar
  a data no formato da API e o campo novo `htmlGrandeDemais`.
- O teste antigo de abrir a caixa (`meu-email`) passa a esperar a linha
  `{ok:false}` da senha errada antes da `{ok:true}`.
- O diferencial `meu-fluxos` lê `eventosDoPeriodo(...).eventos` (a função
  devolve também `cortado`); a ordem ganhou o id como desempate, o mesmo do
  índice que o PHP percorre.
- Testes novos: `test/unidade/meu-revisao2.test.ts`,
  `test/diferencial/meu-revisao2.test.ts` (com as consultas novas do
  harness `php/meu.php`: `mime_data`, `html_texto`, `assunto_lista`,
  `bytes`), `test/integracao/meu-revisao2-email.test.ts`,
  `test/integracao/meu-revisao2-organizacao.test.ts` e
  `e2e/meu-revisao2.spec.ts`; casos novos em `meu-assistente` e
  `implantacao-meu`.
- Chaves novas no Redis do app (com o prefixo da instalação):
  `meu:email:falhas:p:<id da pessoa>` e `meu:email:falhas:c:<HMAC da conta>`,
  contadores com prazo de 15 min (nada além do número; a conta só como
  HMAC com chave derivada da `APP_KEY`).
- As telas novas continuam fora do pacote principal; o gancho
  `componentes/avisoAoSair.ts` só é importado pelo construtor (pedaço
  `telas`).
- Rodada completa da revisão 2: typecheck e lint limpos; `pnpm test` com
  3 840 testes da API passando e 7 falhas só no `medir-documentos` (o
  script de medição recusa um banco cujo nome não tem segmento de teste, e
  o desta rodada era `unificar_meu8_fix2`; no `unificar_meu8_fix2_teste`
  os 7 passam); e2e com 618 testes; `verificar:permkeys` igual;
  caracterização com os 7 alvos idênticos ao golden. Ensaio local do VPS:
  `nginx -t` da configuração com o app novo ligado e desligado, e a
  location `/app/api/meu/email/` no Nginx do ensaio servindo o Node.

## 18. Revisão: correção das correções (27/12/2026)

Uma verificação independente das rodadas 1 e 2 achou sete itens: correções
que não resolviam (o teto de falhas da caixa trancava o dono; o fuso entre
parênteses), resolviam pela metade (o título do detalhe do pedido atrás do
topo fixo; o índice do D fora das listas da virada), um teste que não pegava
a volta do defeito (o aceite do pedido no limite do TEXT) e documentos-mãe
desatualizados. Cada um tem agora um teste que falhava antes e passa depois:
o defeito foi reintroduzido (o código ou o texto antigo de volta) para ver o
teste pegar, e desfeito. Nos três achados de texto (carga2-03, fid1-04,
fid2-05), o teste confere os próprios documentos contra o porte, e falha com
o texto antigo.

### 18.1 O que mudou, achado a achado

| Achado       | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Teste                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Antes (o defeito de volta)                                                                                                                             |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| verif-seg-01 | `email/tentativas.ts`: só conta a credencial recusada pelo servidor (o cliente IMAP distingue `CredencialRecusada`, o NO/BAD na etiqueta do LOGIN, da conversa que cai; o `abrir()` só chama `falhou` com ela). Três contadores em 15 min: 5 da pessoa naquela conta (`pc`), 15 da pessoa em todas (`p`) e 20 na conta somando todo mundo (`c`), que só barram quem nunca abriu aquela conta pelo portal (a marca `abriu`, de 90 dias, gravada a cada abertura). Regravar a configuração não zera nada (senão regravar viraria o jeito de tentar sem fim); corrigir o usuário ou o servidor já é outra conta. O sucesso zera os da pessoa | integração `meu-revisao2-email` (a dona abre com a senha certa depois das 5 falhas da colega; 20 falhas de quatro pessoas barram só quem nunca abriu, sem LOGIN, e a dona abre e erra sem ser barrada; 15 falhas em três contas param a pessoa, mesmo regravando; porta fechada 7 vezes não conta e a corrigida abre; usuário errado conta e o corrigido abre); unidade `meu-revisao3` (NO e BAD → `CredencialRecusada`; conexão caída no LOGIN → `ErroImap` comum, com o texto do PHP) | o `tentativas.ts` da revisão 2: 6 testes falham (a dona recebe 429 com a senha certa); contar qualquer erro: o da porta falha (429 depois de corrigir) |
| fid2-03      | `dataDoCabecalho`: os fusos como o timelib — o primeiro vale (numérico, ou a regra `tz`: até 6 letras com um parêntese logo antes e um logo depois, ou sem; fora da tabela, vazia), o segundo é reconhecido e ignorado, o terceiro deixa vazia; espaço, tab, vírgula e ponto entre eles; o "GMT" do deslocamento só em maiúsculas ("gmt+0100" é o fuso gmt mais um segundo fuso ignorado); minutos e segundos de um dígito (com AM/PM, dois). A XMS39 diz o que fica vazio de fato                                                                                                                                                        | diferencial `meu-revisao2` (os três da revisão — "(UTC)", "(CET)", "(BRT)" —, ~100 fusos entre parênteses, segundos e terceiros, os minutos de um dígito, 4 000 datas sorteadas com os formatos novos, e as três exceções da XMS39 conferidas contra o PHP). Sonda própria, fora do repositório: 6 000 datas sorteadas em quatro sementes, 100% iguais ao PHP 8.4 fora o dia da semana com espaço antes da vírgula (antes: 3 472 de 6 000)                                              | o `mime.ts` da revisão 2: 4 testes falham ("(UTC)" com a hora de São Paulo; "(BRT)" com data; minuto de um dígito vazio)                               |
| web1-04      | `Solicitacoes.tsx` rola o cartão do detalhe, que para abaixo do topo fixo (`.meu-rolar-ate` em `meu.css`: `scroll-margin-top` com a altura da barra mais 1rem, a regra do `.doc-ancora`), e põe o foco no título; a mesma classe no cartão da nota e do formulário em edição                                                                                                                                                                                                                                                                                                                                                              | e2e `meu-revisao3` (360, 390 e 1 280 px com 14 pedidos: o `elementFromPoint` no meio do título é o próprio título e o topo dele fica abaixo do fundo da `.fixed-top`, esperando a rolagem suave assentar; o cabeçalho da nota e do formulário também)                                                                                                                                                                                                                                   | o build antigo: os 4 falham (`topo 0`, coberto por `container-fluid` e `collapse navbar-collapse`)                                                     |
| fid2-02      | Só o teste: o pedido antigo passa a ter `'é' × 32 760` (65 520 bytes; com o prefixo de 26, 65 546, acima do TEXT) e o teste confere o corte — no máximo 65 535 bytes, mais que 65 533, o texto exato esperado e mais curto que o inteiro                                                                                                                                                                                                                                                                                                                                                                                                  | integração `meu-revisao2-organizacao`                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `M.detalheDaTarefa` sem o corte no aceite: 500 e o teste falha (antes da troca, os 100 testes do Meu espaço passavam)                                  |
| carga2-03    | `migracao-total.md` §8.1 lista 001, 002 e 003 (o 002 do RH também faltava) e ganhou o bloco "Etapa 11: Meu espaço e Assistente" (o passo da 003 com o Drizzle, o `schema-confere` e o tempo do ensaio); a §12.4 deste documento tem o passo; o cabeçalho do SQL cita o PDMS30                                                                                                                                                                                                                                                                                                                                                             | unidade `meu-revisao3` (cada migração do D do Meu espaço está nas três listas; cada PDMS citado no cabeçalho é a linha que fala de `formulario_id`)                                                                                                                                                                                                                                                                                                                                     | os documentos antigos: falha (a §8.1 sem a 003); só o cabeçalho antigo: falha (PDMS28 é o do Assistente)                                               |
| fid1-04      | `arquitetura.md` e `migracao-total.md`: XMS1–XMS41 e PDMS1–PDMS30                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | unidade `meu-revisao3` (o maior XMS e o maior PDMS das tabelas deste documento são os que os documentos-mãe citam: a próxima rodada que acrescentar e não atualizar falha)                                                                                                                                                                                                                                                                                                              | os documentos antigos: `'32'` ≠ `'41'`                                                                                                                 |
| fid2-05      | `migracao-total.md`: o PDMS16 vira recusa ao salvar, sem nada gravado (a porta 1 fora da lista de portas, XMS8)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | unidade `meu-revisao3` (o trecho do PDMS16 não diz "grava igual" e diz "recusa ao salvar"; a §6 deste documento diz o mesmo)                                                                                                                                                                                                                                                                                                                                                            | o texto antigo: falha ("grava igual")                                                                                                                  |

### 18.2 Estado final dos requisitos afetados

- **MS90** — teto de falhas só pela credencial recusada, por pessoa na
  conta, por pessoa e por conta só para quem nunca abriu (XMS33 reescrita).
- **MS96** — data do cabeçalho com os fusos do timelib e os minutos de um
  dígito; as três exceções da XMS39, reescrita.
- **MS59**, **MS60** — sem mudança de código; o teste do aceite cortado
  agora pega a volta do defeito.
- **DMS12** — as telas continuam no pedaço `telas` sob demanda; o
  `index-*.js` foi de 2 063 712 bytes (revisão 2) para 2 063 804 (92 bytes a
  mais: os três limites novos de `LIMITES_EMAIL`, no pacote comum), 33 348
  bytes abaixo do teto de 2 097 152 do pré-cache. A classe nova vai no
  `meu.css` do pedaço das telas.

### 18.3 Divergências e defeitos novos

- Divergências: **XMS33** e **XMS39** reescritas; nenhuma nova.
- Defeitos do PHP: nenhum novo. O dia da semana com espaço antes da vírgula
  ("Wed , 16 Dec") é o defeito que o próprio `Mime.php` descreve (o
  strtotime obedece ao dia da semana e empurra a data) e só tira quando a
  vírgula vem colada; o app deixa a data vazia (XMS39).
- Correções de produção (§1.2): nenhuma desta rodada toca U6, D1, D9, D10 ou
  D11.

### 18.4 Outros ajustes da rodada

- Chaves no Redis do app (com o prefixo da instalação), todas com prazo:
  `meu:email:falhas:pc:<id da pessoa>:<HMAC da conta>`,
  `meu:email:falhas:p:<id da pessoa>`, `meu:email:falhas:c:<HMAC da conta>`
  (15 min, só o número) e `meu:email:abriu:<id da pessoa>:<HMAC da conta>`
  (90 dias, o valor `1`). A conta só como HMAC com chave derivada da
  `APP_KEY`; nada disso vai a log.
- Limites novos em `Meu.LIMITES_EMAIL`: `falhasAoAbrirCaixaPorPessoa` (15),
  `falhasNaContaParaQuemNuncaAbriu` (20) e `diasLembrarCaixaAberta` (90).
- Testes novos: `test/unidade/meu-revisao3.test.ts` e
  `e2e/meu-revisao3.spec.ts`; casos novos em `meu-revisao2-email`,
  `meu-revisao2-organizacao` e no diferencial `meu-revisao2`.
- Rodada completa desta revisão: typecheck e lint limpos; `pnpm test` com os
  pacotes inteiros (db 462, shared 709, diagramas 12, documentos 82) e a API
  com 3 850 testes passando e 8 falhas: as 7 de sempre do `medir-documentos`
  (o script recusa um banco sem segmento de teste no nome; no
  `unificar_meu8_fix3_teste` os 7 passam) e uma do núcleo,
  `nucleo-limpeza-semeado`, que oscila sozinha (uma rodada passa, outra não,
  sem nada desta etapa no caminho), provavelmente porque as duas linhas de
  `mail_tests` gravadas exatamente no prazo de 30 dias são comparadas ao
  segundo, e o lado do PHP conta 50 ou 52 conforme roda no mesmo segundo da
  semeadura ou no seguinte. Relatada, não corrigida aqui (é do núcleo e não
  bloqueia esta etapa). E2e com 622 testes; `verificar:permkeys` igual (8
  módulos, 248 permissões); caracterização com os 7 alvos idênticos ao golden.
  O `deploy/vps` não mudou nesta revisão (sem ensaio).

## 19. Conferência final (27/12/2026)

### 19.1 O que foi conferido

O PHP lido na §1.1 (cada tela, ação de POST, parâmetro de GET, mensagem,
permissão, aviso, rotina) contra os requisitos MS1–MS140, o código, os
testes e os documentos, com os itens de fechamento da §5 do plano
([`migracao-total.md`](migracao-total.md), §5):

- **tradutor**: todos os parâmetros de GET das páginas do PHP (`dia`,
  `editar`, `ref`, `semana`, `vista`, `funcao`, `config`, `ver`, `id`,
  `novo`, `arquivadas`, `aba`, `nova`, `q`, `todas`) estão na tabela da
  §3.4, com teste (`meu-enderecos` e a linha `m=admin&a=assistente` do
  `nucleo-tradutor`), e as telas leem cada um (o `semana` antigo vira a
  vista da semana, como no `agenda.php:84`);
- **roteiro dos testadores**: `docs/roteiro-meu-espaco.md` (MEU-01 a MEU-22)
  executado inteiro no ambiente de testes (§19.2);
- **colunas lidas e gravadas**: a §8 confere com o schema
  (`schema-confere-meu`) e com o arquivo de privilégios
  (`usuario-do-banco-meu`, que percorre o módulo só com os GRANT);
- **rotina com diferencial**: a tarefa `meu-lembretes` contra o cron do PHP
  no banco semeado, com o executor trocado no meio
  (`meu-lembretes-semeado`), e a saída só com contagens.

Também conferidos, sem lacuna: o valor inativo da contraparte de um pedido
(decisão de 23/12/2026, MS19, e2e `meu-pedidos`); o anonimizador (§12.3:
nada a mudar); as correções de produção da §1.2 (nenhuma além da U6 e das
notas toca `modules/meu`); os testes que usavam `meu` como módulo "não
portado" (§12.2, todos trocados pelo módulo fictício na etapa Web); a
varredura do ramo (nenhum identificador de modelo de IA, caminho de
rascunho, segredo, CPF fora do padrão fictício nem e-mail fora de
`@example.com` nos arquivos; o único nome de modelo é o do rodapé dos
commits).

### 19.2 Lacunas achadas e corrigidas

Uma de publicação, achada pelo ensaio desta conferência; nenhuma de
comportamento do app. O resto: o roteiro, que nunca tinha rodado inteiro (a
etapa Integrar parou no MEU-04, §16.4), uma medição que faltava e pontos de
documentação.

- **Nginx: a tela da caixa de e-mail não abria atrás do Nginx.** A revisão 2
  (carga2-05) pôs `location /app/api/meu/email/` com 75 s; um prefixo
  terminado em "/" com `proxy_pass` faz o Nginx responder **301** ao caminho
  sem a barra, e `GET /app/api/meu/email` (a configuração da caixa, que a
  tela lê ao abrir) passou a ir para `/app/api/meu/email/`, que não é rota.
  O smoke do ensaio pegou ("/app/api/meu/email sem sessão → HTTP 301", 1 de
  383); o ensaio da revisão 2 só tinha rodado o `webapp`, sem o smoke. Agora
  há `location = /app/api/meu/email` com o mesmo destino, corpo e prazo
  (`deploy/vps/nginx/unificar-app.conf`; nota no `deploy/vps/README.md`).
  Teste novo em `implantacao-meu`: toda location de prefixo com a barra no
  bloco do Meu espaço cujo caminho sem a barra é uma rota do módulo tem a sua
  location exata, com o mesmo prazo; sem a correção, falha. O ensaio final
  (§19.4) passou com o smoke inteiro.

- **Roteiro executado.** Rodado contra o build de produção num banco do
  ambiente de testes recém-semeado, com a rotina dos lembretes disparada pelo
  comando (`AMBIENTE_COMANDO_LEMBRETES`): os 22 casos passaram, duas vezes
  seguidas. Para chegar lá, o roteiro (não a tela) teve correções:
  - MEU-04: a semana mostra um bloco por dia, sem as pílulas da grade do
    mês; o "+1" do plantão é procurado no bloco do dia;
  - MEU-08, MEU-11, MEU-14 e MEU-18: o teste lia a tela antes de ela chegar
    (o `isVisible` com prazo não espera, a lista do menu vem com o `/me`, o
    formulário da busca de pessoa renasce com o termo do endereço); agora
    espera o que a testadora veria;
  - MEU-12: a obrigatória sem resposta é avisada na própria pergunta (o
    componente das pesquisas do RH, DMS9), não pelo balão do navegador do
    PHP; o caso e o documento do roteiro dizem isso, e a XMS22 também;
  - MEU-16: o documento prometia "Nota não encontrada." na tela, mas o app
    abre o formulário vazio do "novo", como o PHP (`meu_registro` → null);
    o caso voltou ao texto do roteiro do portal, sem a marca ◆;
  - MEU-18: o cartão "Ana" casava com a descrição de outro módulo
    ("canais"); o caso procura o nome exato do cartão;
  - MEU-19: no celular, o menu do módulo abre como gaveta (um diálogo);
  - MEU-20: o menu do sino mostra só o título, como para todo módulo; a hora
    e o local estão em "ver todas" (o caso e o documento passaram a
    conferir lá);
  - MEU-22: o campo do servidor volta à sugestão `imap.zoho.com` de quem
    ainda não configurou a caixa (a do PHP), não vazio.
- **Medição.** A etapa Integrar deixou a medição pendente; ela está em
  `test/integracao/meu-medicoes.test.ts` (só com `MEDIR_MEU=1`), §19.3.
- **Documentos.** Este documento (o sumário parava na §18; a §12.3 ainda
  dizia que a etapa Integrar ia conferir o anonimizador e reescrever o
  roteiro); `arquitetura.md` (o parágrafo da etapa ainda dizia "o módulo
  segue com `semTelas`"); `README.md` (a lista dos e2e do Meu espaço sem os
  três das revisões e sem a seção do roteiro, da rotina e da medição);
  `migracao-total.md` (nenhuma nota da etapa na §3.6, nos itens 5, 12 e 21
  da §10 nem na §11; agora há as três notas e a medida da etapa, §11.7).

### 19.3 Medições

Numa cópia do banco de testes, no app novo (`fastify.inject` no mesmo
processo), uma pessoa no teto: 20 000 compromissos num ano, 2 000 notas de
2 KB, 5 000 tarefas (3 000 abertas), 11 000 pedidos recebidos (1 000 deles
envios de formulário) e 2 000 enviados com mensagem de 1 KB, 50 formulários
com os 8 tipos de pergunta; e, para a rotina, 2 000 outras contas (300
desativadas) com 5 000 lembretes na janela. Tempo de 20 pedidos (10 na vista
do ano) depois de dois de aquecimento:

| Tela ou gesto                               | p50 | p95 | Consultas | Resposta |
| ------------------------------------------- | --: | --: | --------: | -------: |
| Hoje                                        |  10 |  12 |         8 |    13 KB |
| Agenda, mês                                 |  13 |  15 |         4 |   354 KB |
| Agenda, semana                              |   4 |   6 |         4 |    78 KB |
| Agenda, ano (cortada em 2 000, XMS36)       |  50 |  53 |         5 |   408 KB |
| Notas (primeira página por orçamento)       |   5 |   9 |         6 |   220 KB |
| Tarefas abertas (primeira página)           |  11 |  14 |         7 |   158 KB |
| Solicitações recebidas (abertas)            |  16 |  19 |         5 |    83 KB |
| Solicitações recebidas, todas               |  26 |  30 |         5 |    83 KB |
| Solicitações recebidas, página 50           |  29 |  34 |         5 |    84 KB |
| Solicitações enviadas                       |   6 |   9 |         5 |    81 KB |
| Meus formulários (contagem sem o índice)    |  72 |  76 |         5 |     7 KB |
| Editar um formulário                        |   4 |   4 |         6 |     1 KB |
| Preencher o formulário de outra pessoa      |   2 |   3 |         5 |     1 KB |
| Buscar pessoa                               |   3 |   4 |         4 |     1 KB |
| Criar compromisso no teto (422, sem gravar) |  24 |   — |         4 |        — |
| Criar nota / tarefa                         |  24 |   — |         4 |        — |
| Pedir algo a alguém (com o aviso)           |  23 |   — |        11 |        — |
| Enviar um formulário (8 respostas)          |  28 |   — |        18 |        — |

(Tempos em ms; os gestos que gravam, um pedido só.) Nenhum pedido passou de
1,1 MB de memória do processo nem de 12 MB de heap. O que pesa é a contagem
dos pedidos por formulário em "Meus formulários" (72 ms com 11 000 pedidos),
que varre `meu_solicitacoes` até o índice da migração do D (PDMS30, §12.4).
A rotina `meu-lembretes`, pelo comando compilado: 5 000 compromissos na
janela, 4 100 avisos gravados (os 900 das contas desativadas ficam de fora)
numa transação só, em 2,0 s, com pico de 179 MB do processo do comando; a
rodada seguinte, 0 avisos. Como a janela é de no máximo 24 h e a tarefa roda
a cada 5 minutos, o volume normal de uma rodada é de poucos avisos.

### 19.4 Rodada limpa final

Num clone do ramo (`git clone` do worktree, `config.php` copiado,
`node_modules` e `dist` apagados, banco recriado,
`pnpm install --frozen-lockfile --offline`), com os comandos pesados pela
vaga da máquina, no commit `8ec10a2`:

| Passo                                                       | Resultado                                                                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `pnpm typecheck` e `pnpm lint`                              | limpos                                                                                                             |
| `pnpm verificar:permkeys`                                   | catálogo igual ao dos `module.php` (8 módulos, 248 permissões, 4 painéis)                                          |
| `pnpm test`                                                 | pacotes: db 462, shared 709, diagramas 12, documentos 82; API: 3 857 passaram, 78 pulados, **2 falharam** (abaixo) |
| `pnpm e2e --workers=2` (banco recriado)                     | **622 passaram** (31,5 min), nenhuma falha                                                                         |
| diferenciais do módulo no PHP 8.4 (`meu-*`, tradutor, sino) | 6 arquivos, 232 casos, todos passaram                                                                              |
| `tests/caracterizacao/verificar.php` (PHP 8.3)              | "OK: 7 alvo(s) idênticos ao golden (346 divergência(s) aprovada(s))"                                               |
| `tests/ambiente/testar.php`                                 | "PASSOU: 199 ok, 0 falha(s)"                                                                                       |
| `deploy/vps`: `bash -n` e `shellcheck -x`                   | 15 de 15 sem erro; `shellcheck` limpo em `ensaio-local.sh`, `lib/webapp.sh`, `provisionar.sh` e `smoke-test.sh`    |

As duas falhas do `pnpm test`, nenhuma de comportamento do app:

- **`docs-ancoras`**: o commit da conferência (`bc44565`) já citava a
  âncora da §20, que só entrou no fechamento; o commit do fechamento a traz.
- **`meu-revisao2`, XMS39**: o caso fixava o que o PHP 8.4 devolve para os
  nomes do banco de fusos ("Japan", "Zulu", "NZ"), e o `pnpm test` roda no
  PHP 8.3 do contêiner, que usa o tzdata do sistema; no Ubuntu 24.04 essas
  ligações antigas ficaram no pacote `tzdata-legacy`, e o 8.3 devolve vazio
  (o 8.4 traz o próprio banco de fusos). Os diferenciais no 8.4 da mesma
  rodada passaram. Agora o caso pergunta ao mesmo PHP se ele conhece o fuso
  (`timezone_open`) e só então espera a data; o app continua obrigado a
  deixar as sete vazias (`14cd1d8`; a XMS39 diz isso). O caso entrou na
  correção das correções (§18), conferido contra o 8.4.

Também no fechamento, antes da rodada: o ensaio da conferência pegou uma vez,
no e2e do Meu espaço atrás do Nginx, o Enter no "Ver" do aviso das tarefas
sem efeito (a tela ficou no Hoje). O teste fazia `focus()` e
`keyboard.press()` separados, num localizador amplo (o último link com "Ver"
no nome); não se reproduziu em 7 repetições locais, inclusive na ordem do
ensaio. Agora o mesmo gesto vai numa ação só (`locator.press('Enter')`), no
link exato do aviso (`8ec10a2`); a tela não mudou.

Depois das duas correções, no mesmo clone atualizado para o commit que traz
a §20 (`37eb7c5`), banco recriado: `pnpm typecheck` e `pnpm lint` limpos;
`pnpm test` **sem falha** (db 462, shared 709, diagramas 12, documentos 82;
API: 3 859 passaram, 78 pulados, em 24 min); os diferenciais do módulo no
PHP 8.4 de novo, 232 casos, todos passaram. O e2e não foi repetido: entre as
duas passadas só mudaram um teste diferencial e documentos.

Ensaio local do VPS pela vaga do ensaio, com um roteiro que copia o commit
do ramo (`37eb7c5`) e termina com `parar` e `limpar`: **rc=0**. `validar`
(`nginx -t` com o app novo ligado e desligado, `systemd-analyze verify`,
`shellcheck` sem avisos); `webapp-testar`: o e2e do Meu espaço atrás do
Nginx, **35 passaram**, e o smoke "TUDO CERTO: 383 conferências", com
`/app/api/meu/email` sem sessão → 401 (o 301 da §19.2 não voltou) e os
413 com 2 MB; `tarefas`: 5d com o executor node "avisos=1 compromissos=2"
e, em seguida, "avisos=0", o journal e o registro só com contagens; 5e com
a saída de rede fechada como vem, `MEU_EMAIL_SAIDA=1` negando só as redes
internas e a regra `nftables` aceita pelo `nft -c`; o smoke das tarefas
"TUDO CERTO: 104 conferências" ("meu-lembretes: última execução ok").
No ensaio anterior desta conferência (antes do `8ec10a2`), o mesmo roteiro
teve rc=1 só pelo caso do Hoje descrito acima.

## 20. Velocidade do porte

Números da etapa 8 inteira, no mesmo critério dos portes anteriores
([`porte-rh-parte-c.md`](porte-rh-parte-c.md#22-velocidade-do-porte), §22;
[`porte-enfermagem.md`](porte-enfermagem.md#20-velocidade-do-porte), §20):
linhas totais e "de código" (sem linha em branco nem linha só de
comentário), contadas no fechamento (27/12/2026) com scripts de rascunho que
não ficam no repositório, para conferir a estimativa do plano
([`migracao-total.md`](migracao-total.md), §5 e §11).

### 20.1 O que foi portado (PHP)

Os arquivos da §1.1, inteiros:

| Parte           | Arquivos                                                                                                                                                                 |    Linhas | De código |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------: | --------: |
| Páginas         | `modules/meu/pages/`: `hoje`, `agenda`, `notas`, `tarefas`, `solicitacoes`, `formularios`, `formulario`, `email`, `assistente`                                           |     2 537 |     2 220 |
| Módulo          | `modules/meu/`: `module.php`, `index.php`, `lib.php`                                                                                                                     |       677 |       449 |
| Núcleo          | `core/src/Assistente.php`, `core/controllers/admin_assistente.php` (a tela da administração está no próprio controller), `core/src/ImapCliente.php`, `core/src/Mime.php` |     1 332 |       917 |
| SQL das tabelas | `sql/modules/meu.sql` (lido para o schema Drizzle)                                                                                                                       |       197 |       124 |
| **Total**       | 17 arquivos                                                                                                                                                              | **4 743** | **3 710** |

Fora da conta: o núcleo usado sem mudança (sessão, permissões, `notificar()`
com a U6, auditoria, tarefas com o executor único, a rede segura do SMTP, o
tradutor), o componente de perguntas do RH (RHC52, reaproveitado) e
`core/controllers/admin.php` (só as três ações e o item do menu, lidos para
o encaixe).

### 20.2 O que foi escrito (TypeScript, testes e publicação)

O diff de `webapp/` e `deploy/` desde `f106b89` (o commit de onde o ramo
saiu) até o commit da correção do Nginx (`35c7e3a`; depois dele, o
fechamento só trocou 7 linhas de um e2e, `8ec10a2`, §19.4, e documentos):
arquivos novos inteiros e, nos alterados, as linhas acrescentadas; sem o
`pnpm-lock.yaml` e sem documento.

| Código                                                                                                                                                                                                                                                                                | Arquivos | Linhas (+) | De código (+) | Removidas |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------: | ---------: | ------------: | --------: |
| API (`apps/api/src`): caixa de e-mail pessoal 2 042 (`email/servico`, `mime`, `imap`, `tentativas`, `rede`, `senhaNaSessao`, `rotasEmail`), organização, solicitações, formulários, lembrete e tradutor 2 172, Assistente com o núcleo e a administração 1 042, encaixe no núcleo 173 |  25 + 10 |      5 429 |         4 264 |        22 |
| Telas (`apps/web/src`): as oito do Meu espaço com o comum e as rotas 3 848, Administração › Assistente (IA) 480, `meu.css` 300, componente de perguntas generalizado e aviso ao sair 141, encaixe (menu, rotas, `Shell`) 43                                                           |   14 + 4 |      4 812 |         4 351 |        35 |
| Contratos e mensagens (`packages/shared/src/meu`)                                                                                                                                                                                                                                     |   11 + 2 |      2 168 |         1 548 |         0 |
| Schema e a migração do D (`packages/db`: `schema/meu.ts`, `migracoes-do-d/003_…`)                                                                                                                                                                                                     |    2 + 1 |        309 |           220 |         0 |
| **Total do código**                                                                                                                                                                                                                                                                   |  52 + 17 | **12 718** |    **10 383** |    **57** |

| Testes                                                                                                                                                                                                   |  Linhas (+) | De código (+) |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------: | ------------: |
| Diferenciais contra o PHP (`meu-fluxos`, `meu-funcoes`, `meu-revisao2`, `meu-lembretes-semeado`, o harness `diferencial/php/meu.php` e as linhas novas de `nucleo-tradutor` e `nucleo-sino-php`)         |       2 166 |         1 902 |
| Integração (`meu-assistente`, `meu-organizacao`, `meu-email`, `meu-lembretes`, `meu-revisao2-email`, `-organizacao`, `meu-medicoes`, `usuario-do-banco-meu` e os ajustes de `acesso` e `executor-unico`) |       4 060 |         3 643 |
| Unidade da API (`implantacao-meu`, `meu-enderecos`, `meu-imap-tetos`, `meu-email-html-rede`, `meu-mime-linear`, `meu-revisao2`, `meu-revisao3`) e dos pacotes (`shared`, `db`)                           | 1 406 + 494 |   1 176 + 444 |
| Apoio da API (servidores falsos de IA e de IMAP, o IMAP hostil num processo filho)                                                                                                                       |         422 |           343 |
| E2E (seis specs `meu-*`, o apoio `apoio/meu.ts` e os ajustes de `contas`, `preparar`, `shell`, `nucleo-*`, `layouts` e outros para o módulo fictício)                                                    |       2 027 |         1 702 |
| Roteiro dos testadores executado no ambiente de testes (`e2e-ambiente/meu.roteiro.ts`)                                                                                                                   |         888 |           771 |
| **Total dos testes**                                                                                                                                                                                     |  **11 463** |     **9 981** |

Publicação (`deploy/vps`, sem o README): +625 linhas (346 de código), −6:
o ensaio com a tarefa e a rede (+163), o `lib/webapp.sh` com as portas do
e-mail, a regra de saída e a rede da IA (+182), o Nginx (+71), a regra
`nftables` (+61), os privilégios por coluna (+38), o smoke, o timer, o
modelo do ambiente e o provisionamento. Documentos: esta especificação
(~2 060 linhas no fechamento), o roteiro `roteiro-meu-espaco.md` (598), o
`deploy/vps/README.md` (+110) e as notas em `README.md`, `arquitetura.md` e
`migracao-total.md`.

**Proporções** (linhas de código): **2,8 linhas de TypeScript por linha de
PHP portada** (RH parte c: 2,9; Enfermagem: 3,3); **2,7 de testes** (RH
parte c: 1,9; Enfermagem: 4,1); **5,5 no total** (RH parte c: 4,8;
Enfermagem: 7,5). O que pesa do lado do app é o que o PHP não tinha: a caixa
de e-mail que aguenta um servidor hostil (orçamento de bytes, prazos,
vagas, tentativas, varreduras lineares no MIME, HTML sem posição nem imagem
de fora), o teto atômico e a prévia assinada do Assistente, e as telas com
foco, contraste nos três temas e celular. Os testes da caixa e do
Assistente (integração, unidade e servidores falsos, ~3 800 linhas) são
um terço dos testes.

### 20.3 Testes, por tipo

Casos escritos (`it(`/`test(` acrescentados); um laço que gera um caso por
linha (as larguras do celular, os temas, as datas sorteadas) conta como um
caso só:

| Tipo                     | Arquivos                                                                                                                                                                                                                               | Casos escritos |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------: |
| Unidade                  | API: `implantacao-meu` (25), `meu-imap-tetos` (7), `meu-email-html-rede` (7), `meu-revisao2` (6), `meu-mime-linear` (6), `meu-revisao3` (5), `meu-enderecos` (5); pacotes: `shared` (21), `db` (7)                                     |             89 |
| Integração               | `meu-assistente` (34), `meu-organizacao` (26), `usuario-do-banco-meu` (12), `meu-email` (11), `meu-revisao2-email` (11), `meu-revisao2-organizacao` (6), `meu-lembretes` (5), `meu-medicoes` (4, pulados no `pnpm test`), `acesso` (1) |            110 |
| Diferencial contra o PHP | `meu-fluxos` (11), `meu-funcoes` (10), `meu-revisao2` (10), `meu-lembretes-semeado` (3); dentro deles, mais de 15 000 datas de lembrete, 18 628 da agenda e ~5 000 de cabeçalho de e-mail comparadas com o PHP                         |             34 |
| E2E                      | `meu-revisao2` (12), `meu-revisao1` (8), `meu-espaco` (6), `meu-pedidos` (3), `meu-assistente` (3), `meu-revisao3` (2)                                                                                                                 |             34 |
| Roteiro executado        | `e2e-ambiente/meu.roteiro.ts` (MEU-01 a MEU-22, contra o app no banco do ambiente de testes)                                                                                                                                           |             22 |
| **Total**                |                                                                                                                                                                                                                                        |        **289** |

Os diferenciais rodam no PHP 8.3 do contêiner e no 8.4 da produção
(`PHP_BIN`).

### 20.4 Tempo

Pelas datas dos commits do ramo (UTC; cada etapa vai do commit anterior ao
seu, e a primeira, da criação do ramo, às 13:16 de 26/12, no reflog). É
relógio de parede, com as frentes da migração em paralelo dividindo as vagas
do `pesado.sh` (uma só desde a madrugada de 27/12) e do `ensaio.sh`:

| Etapa                                                          | De → até                  |     Relógio |
| -------------------------------------------------------------- | ------------------------- | ----------: |
| Especificar                                                    | 26/12 13:16 → 14:49       |      1 h 33 |
| API                                                            | 26/12 14:49 → 17:11       |      2 h 22 |
| Telas                                                          | 26/12 17:11 → 20:09       |      2 h 58 |
| Publicação                                                     | 26/12 20:09 → 23:16       |      3 h 07 |
| Integrar (parou sem terminar; o resto ficou para o fechamento) | 26/12 23:16 → 27/12 00:31 |      1 h 15 |
| **Construção**                                                 |                           | **11 h 15** |
| Revisão, rodada 1 (4 lentes), verificação e correção           | 27/12 00:31 → 06:59       |      6 h 28 |
| Revisão, rodada 2, verificação e correção                      | 27/12 06:59 → 10:14       |      3 h 15 |
| Verificação independente e correção das correções              | 27/12 10:14 → 13:53       |      3 h 39 |
| Fechamento (esta conferência)                                  | 27/12 13:53 → 27/12 17:25 |      3 h 32 |
| **Total**                                                      | 26/12 13:16 → 27/12 17:25 | **28 h 09** |

O fechamento conta também a primeira tentativa, interrompida por um
reinício do contêiner no meio da rodada limpa (às 15:12) e retomada em
seguida. Construir (com a publicação) levou 40% do tempo; revisar, verificar e
corrigir, 47%; o fechamento, 13%. As revisões confirmaram 54
achados (25 na rodada 1, um deles crítico — o retrocesso quadrático do MIME
— e quatro altos, três no IMAP da caixa e um na lista de solicitações sem
limite; 29 na rodada 2, dois altos),
todos corrigidos com teste; a verificação independente reabriu 7 (o teto de
tentativas da caixa que trancava a dona, a data do e-mail, um teste que não
pegava a volta do defeito, o título atrás da barra fixa e três de
documento) e o fechamento achou uma falha de publicação (o 301 do Nginx,
§19.2), o roteiro que nunca tinha rodado inteiro, a medição que faltava e dois
testes que dependiam do ambiente (§19.4).

Ritmo: 4 743 linhas de PHP em 11 h 15 de construção ≈ **420 linhas por
hora** só construindo (RH parte c: ~430). No **nível 1** do plano
(construção, as duas rodadas com as correções e o fechamento: 24 h 30) ≈
**195 linhas por hora**; no **nível 2** (mais a verificação independente
e a correção das correções: 28 h 09) ≈ **170** (RH parte c: 250 e 230).

### 20.5 O que foi mais caro

1. **A caixa de e-mail pessoal.** Um cliente IMAP e um leitor MIME próprios
   (DMS5), a conexão no IP conferido com o nome no TLS, a senha só na
   sessão e cifrada: tudo isso já estava no desenho, mas a revisão 1 achou
   no MIME um retrocesso quadrático que travava a API inteira com um e-mail
   (carga1-01, crítico) e, no IMAP, três jeitos de um servidor hostil levar
   o processo ao limite de memória (seg1-01, carga1-02, carga1-03); a
   revisão 2, o "Responder" sem teto de conversas (carga2-01), o HTML denso
   que prendia o laço de eventos (carga2-04) e os tetos de tentativa
   (seg2-01), que a verificação reabriu porque trancavam a dona da conta.
   Cada correção pediu um servidor falso ou hostil próprio (processo filho
   com heap pequeno, IMAP calado no STARTTLS, SMTP calado) e a comparação
   com o PHP do que não mudou (as datas, o `htmlParaTexto`).
2. **O Assistente sem nome de modelo no repositório.** A lista de modelos e
   preços só da configuração (DMS6) mudou a tela da administração, os
   testes (modelos fictícios) e o diferencial do custo (a lista do PHP lida
   em execução); o teto atômico sob `GET_LOCK` com reserva pelo custo máximo
   (carga1-06) e o uso real numa resposta sem texto (seg2-02) foram os
   achados.
3. **As telas.** Oito telas e a da administração, revisadas duas vezes na
   lente de telas: 9 achados na rodada 1 e 13 na rodada 2 (foco que caía no
   `<body>`, contraste nos temas escuro e automático, celular a 390 px,
   detalhe aberto fora da tela), cada um com e2e.
4. **A publicação.** Saída de rede fechada por padrão (`nftables`, as redes
   internas negadas na unit), privilégios por coluna das 9 tabelas, a
   tarefa com timer e o smoke das rotas novas; e o 301 do Nginx que só o
   smoke completo do ensaio mostrou.

### 20.6 O que os portes anteriores barataram

- **O núcleo (etapa 1)**: `notificar()` com o corte U6 (os quatro avisos do
  módulo e o lembrete), tarefas agendadas com o executor único e a trava
  com o banco no nome (`meu-lembretes` é uma declaração de tarefa e um
  timer), a rede segura do SMTP (a trava de SSRF da caixa reaproveita a
  mesma conferência de IPs, que a revisão 1 estendeu às faixas especiais do
  IPv6 para todo o app), a sessão no Redis (campos extras para a senha), a
  auditoria e o tradutor.
- **A parte (c) do RH**: o componente de perguntas das pesquisas (RHC52),
  generalizado por propriedades em vez de reescrito, serviu ao construtor e
  ao preenchimento dos formulários com os 8 tipos; o padrão do aviso ao
  sair.
- **A Administração (etapa 3)**: o menu do admin global com a posição já
  reservada para "Assistente (IA)" (AD26/AD27), a ficha de permissões que
  já entendia o módulo `todos` com negações, e a visão de configurações.
- **A Aparência (etapa 4)**: os três temas e o e2e de contraste por tema,
  que as revisões usaram para achar e provar os problemas de contraste.
- **Os portes de módulo** em geral: o desenho deste documento, o harness
  diferencial com o `ServidorPhp`, o diferencial de rotina num banco
  semeado, o roteiro executado contra o app, as medições e o ensaio com
  timer e smoke.

### 20.7 Contra a estimativa

A §5 do plano dá **4 200 linhas** à etapa 8; o porte contou 4 743 (113%: o
SQL das tabelas, 197, e o cliente IMAP com o leitor MIME, 749, que a §11.1
punha no bloco C, junto do e-mail do núcleo). Pelos blocos da §11.1 e as
faixas da §11.3 no nível 1 — o Meu espaço sem caixa nem Assistente no bloco
A (2 754 linhas a 400–464 por hora), a caixa e a tela do Assistente no
bloco B (863 a 190–310), o Assistente do núcleo e o IMAP com o MIME no bloco
C (1 332 a 310–464) —, a etapa daria **~11,6 a 15,7 h**; mediu
**24 h 30** no nível 1, 1,6 a 2,1 vezes a faixa. O ritmo da etapa inteira
(195 por hora) ficou na ponta de baixo do bloco B, embora a §11.1 pusesse
quase tudo no bloco A: o que custou não foram as telas de organização
pessoal, que andaram no ritmo esperado, mas a caixa de e-mail (rede externa
e servidor hostil) e o Assistente (dinheiro e dado sensível), que se
comportaram como o bloco B, com os achados de carga do nível 3. O que isso
muda na conta: módulo pequeno com rede externa ou dado sensível deve ser
contado no bloco B; a recomendação da nota da etapa 1 (~275 a 405 h para o
resto) fica como está. Nota em [`migracao-total.md`](migracao-total.md),
§11.7.
