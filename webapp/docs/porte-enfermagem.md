# Porte da Enfermagem/CCIH — etapa 5 da migração total (especificação)

Este documento é a especificação da **etapa 5** do plano da migração total
([`migracao-total.md`](migracao-total.md), §3.6 item ENF, §5): a **Busca
Fonada da CCIH**, a vigilância pós-alta de infecção de sítio cirúrgico (ISC)
que substituiu a planilha `BUSCA_FONADA_CCIH`. Uma linha por cirurgia,
vigilância de 30 dias (90 com prótese), tentativas de ligação, questionário
dos 30 dias, retornos de 60 e 90 dias, classificação pela CCIH, status e
alerta calculados na hora, indicadores mensais, importação por CSV, listas de
procedimentos e médicos, painel, relatório e roteiro da ligação.

Etapas desta frente, como nos portes anteriores: **especificar** (este
documento, os contratos Zod em `packages/shared/src/enfermagem/`, o schema
Drizzle das tabelas `enf_*` e as dependências), construir (API, telas),
integrar, revisar, verificar e fechar. Nada é publicado em produção antes do
dia da virada (o deploy prepara, não liga).

É a primeira etapa com **dado de saúde** no app novo (paciente, celular,
procedimento, sintomas, classificação de infecção). Ela treina o padrão LGPD
que o RH vai seguir (plano, §5): auditoria só com ids, nada de dado clínico em
log, auditoria, URL, registro ou mensagem de erro.

Convenções (as mesmas de [`porte-nucleo.md`](porte-nucleo.md) e
[`porte-documentos.md`](porte-documentos.md)):

- **EF**_n_ é um **requisito**: um comportamento observável do PHP atual que
  o porte reproduz, com a origem em `arquivo:linha`. `E/` quer dizer
  `modules/enfermagem/`; os outros caminhos partem da raiz do repositório. As
  linhas são as do PHP em `9ec2aea` (22/12/2026), o mesmo PHP da produção:
  as correções C1, C4 e C6–C13 já estão nele.
- **XE**_n_ é uma **divergência deliberada** (§5): segurança, LGPD, defeito do
  PHP corrigido só no app ou impossibilidade técnica, cada uma justificada e
  com o teste que a prova.
- **PE**_n_ é um **padrão a confirmar pelo dono** (§4): a escolha que o porte
  faz enquanto o dono não decide, feita para ser fácil de trocar (uma
  constante ou uma chave, num lugar só).
- **PDE**_n_ é um **defeito do PHP achado neste porte** (§6), com a
  reprodução. Pela regra da migração total (plano, §2, itens 3 e 4), o
  defeito é corrigido **só no app novo**, com teste e divergência registrada;
  os que mudam regra de negócio mantêm o comportamento do PHP e ficam para o
  dono.
- Textos entre aspas são exatos (acentos, pontuação, travessões). `AAAA+1`
  quer dizer "o ano que vem" (`enf_ano_maximo()`), calculado na hora.
- "Gesto": o que a pessoa faz na tela. Os diferenciais comparam o mesmo gesto
  nos dois lados, não só o mesmo dado.

---

## Sumário

1. [Escopo e fontes lidas](#1-escopo-e-fontes-lidas)
2. [Requisitos](#2-requisitos)
3. [Superfície nova](#3-superfície-nova)
4. [Padrões a confirmar pelo dono](#4-padrões-a-confirmar-pelo-dono)
5. [Divergências deliberadas](#5-divergências-deliberadas)
6. [Defeitos do PHP achados](#6-defeitos-do-php-achados)
7. [Testes](#7-testes)
8. [Colunas que o módulo lê e grava](#8-colunas-que-o-módulo-lê-e-grava)
9. [Contratos Zod](#9-contratos-zod)
10. [Schema Drizzle](#10-schema-drizzle)
11. [Dependências](#11-dependências)
12. [Pendências e encaixes para as próximas etapas](#12-pendências-e-encaixes-para-as-próximas-etapas)
13. [Estado no servidor (etapa API)](#13-estado-no-servidor-etapa-api)
14. [Estado na web (etapa Web)](#14-estado-na-web-etapa-web)
15. [Integração (etapa Integrar)](#15-integração-etapa-integrar)
16. [Revisão, rodada 1](#16-revisão-rodada-1)
17. [Revisão, rodada 2](#17-revisão-rodada-2)
18. [Revisão: correção das correções](#18-revisão-correção-das-correções)
19. [Conferência final](#19-conferência-final)
20. [Velocidade do porte](#20-velocidade-do-porte)

---

## 1. Escopo e fontes lidas

### 1.1 O que entra (lido linha a linha)

| Arquivo                                                                                                                                                                                                                  | Linhas | O que é                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -----: | ---------------------------------------------------------------------------------------- |
| `E/module.php`                                                                                                                                                                                                           |     91 | manifesto: catálogo de micropermissões, presets, menu                                    |
| `E/index.php`                                                                                                                                                                                                            |     33 | roteador das páginas                                                                     |
| `E/lib.php`                                                                                                                                                                                                              |    665 | vocabulários, datas e prazos, status, alerta, derivação, indicadores                     |
| `E/pages/painel.php`                                                                                                                                                                                                     |    144 | painel: cartões, fila de ligações, alertas, retornos vencidos                            |
| `E/pages/pacientes.php`                                                                                                                                                                                                  |    197 | lista com busca, filtros e paginação                                                     |
| `E/pages/paciente.php`                                                                                                                                                                                                   |    558 | ficha: tentativas, questionário, retornos 60/90, avaliação da CCIH, exclusão             |
| `E/pages/editar.php`                                                                                                                                                                                                     |    168 | cadastro e edição da cirurgia                                                            |
| `E/pages/importar.php`                                                                                                                                                                                                   |    206 | importação por CSV e modelo                                                              |
| `E/pages/relatorio.php`                                                                                                                                                                                                  |    156 | relatório de indicadores (mês e acumulado)                                               |
| `E/pages/roteiro.php`                                                                                                                                                                                                    |     84 | roteiro da ligação (texto fixo)                                                          |
| `E/pages/config.php`                                                                                                                                                                                                     |    141 | listas de procedimentos e médicos                                                        |
| **Total do módulo**                                                                                                                                                                                                      |  2 443 | (o módulo não tem assets próprios: o único JS é o do `editar.php`, embutido)             |
| `sql/modules/enfermagem.sql` (= `sql/migrations/020_enfermagem.sql`)                                                                                                                                                     |    161 | as 4 tabelas `enf_*` e a semente dos 20 procedimentos (os dois arquivos têm o mesmo SQL) |
| `tests/caracterizacao/alvos/enf_alerta.php`, `alvos/enfermagem.php`                                                                                                                                                      |    454 | o harness dos dois alvos e a fixture `enf_base`                                          |
| `tests/caracterizacao/golden/enf_alerta.json`, `golden/enfermagem.json`                                                                                                                                                  |      — | 17.514 + 387 casos (PHP 8.3)                                                             |
| `tests/caracterizacao/excecoes.json` (alvos `enf_alerta` e `enfermagem`)                                                                                                                                                 |      — | 55 + 119 divergências aprovadas (C1/C4, C6, C10, C11 e D8)                               |
| `docs/correcoes-legado.md` (Enfermagem/CCIH)                                                                                                                                                                             |      — | C1, C4, C6–C13                                                                           |
| `docs/analise-comportamentos-legado.md` §3.3 (C1–C14) e §3.1 (D3–D5, D7, D8)                                                                                                                                             |      — | os comportamentos que parecem bug, com as recomendações para o porte                     |
| `docs/correcoes-enfermagem-producao.md`, `sql/consultas/enfermagem-producao.sql`                                                                                                                                         |      — | o que o dono roda na produção (somente leitura)                                          |
| `docs/roteiro-de-testes/enfermagem.md`                                                                                                                                                                                   |    856 | ENF-01 a ENF-32                                                                          |
| Do núcleo: `index.php` (raiz) :51–90, `core/helpers.php` :23–122, `core/src/Perms.php` :269–277, `core/src/Csrf.php` :40–56, `core/src/Settings.php` :12–23, `core/src/Layout.php` :50–72, `assets/core/app.js` :324–325 |      — | entrada do módulo, permissão, CSRF, `settings`, menu e `data-confirm`                    |

### 1.2 O que o módulo **não** tem (conferido por busca em todo o repositório)

- **Notificações:** nenhuma chamada a `Notifications::create`/`notify` no
  módulo; nenhum link `m=enfermagem` em `notifications.link`. O `notificar()`
  do núcleo não é usado nesta etapa (EF86).
- **E-mail:** nenhum.
- **Rotinas:** o manifesto não declara `cron`; nenhum arquivo em `cron/`. O
  catálogo gerado diz `temCron: false`. Nenhuma tarefa no agendador.
- **Arquivos guardados:** a importação lê o CSV enviado e o descarta; nada vai
  para `uploads/` nem `storage/`. O serviço de arquivos do núcleo não é usado
  (só a leitura do multipart, com teto).
- **Auditoria:** nenhuma ação audita (plano, §3.6, risco). O app passa a
  auditar só com ids (XE1).
- **Exportação de dados:** não há CSV nem PDF das cirurgias. O `ccih.export`
  só mostra o botão "Imprimir" do relatório (EF77).
- **Painel na Administração central:** o manifesto não tem `admin`; o menu não
  ganha "Configurações do módulo" (`core/src/Layout.php:59-71`).
- **Fora do módulo**, só leem ou gravam `enf_*`: o semeador do ambiente de
  testes (`scripts/ambiente-testes.php:960-1000`), o anonimizador
  (`scripts/anonimizar-copia.php:404-407`, que apaga cirurgias e tentativas,
  troca os nomes dos médicos e mantém o catálogo de procedimentos, e mantém
  as duas chaves `enf.*` de `settings`), os testes do ambiente e a
  caracterização. Nenhum outro módulo lê as tabelas.

### 1.3 Base e estado do app

Branch `migracao/etapa5-enfermagem`, criado de `9ec2aea` (fechamento das
etapas 0 e 1). Já existe no app: o catálogo gerado com `enfermagem:ccih.*`
(`packages/shared/src/permissoes/catalogo.gerado.ts`), o `defineModule`, o
tradutor de endereços antigos, a auditoria (`registrarAuditoria`), a leitura
de `settings` (`nucleo/settings.ts`), as datas de São Paulo
(`nucleo/datas.ts`), o validador de e-mail igual ao `FILTER_VALIDATE_EMAIL`
(`nucleo/email/enderecos.ts`) e o log sem query string nem dado pessoal
(`nucleo/logSeguro.ts`). Esta etapa usa esses serviços; não reinventa nenhum.

---

## 2. Requisitos

### A. Acesso, menu e roteamento

- **EF1 — Entrada no módulo.** Só entra quem tem ao menos uma micropermissão
  `ccih.*` no módulo (`index.php:78-90`, `Perms::hasAny`); senão, 403 com
  "Você não tem acesso a este módulo. Solicite ao administrador.". Módulo
  desativado em Administração > Módulos (`modules.active = 0`) responde 404
  "Módulo não encontrado ou desativado." antes (`index.php:51-55`). Nada é
  `'todos' => true` (`E/module.php:12-14`): é dado de saúde. O administrador
  global tem todas as chaves.
- **EF2 — Catálogo e presets.** Seis ações em `ccih` — `view` "Ver a
  vigilância, o painel e o relatório", `manage` "Cadastrar cirurgias e
  registrar ligações/questionário", `classify` "Avaliação da CCIH
  (classificação ANVISA e notificação)", `import` "Importar cirurgias de
  planilha", `export` "Exportar / imprimir o relatório de indicadores",
  `config` "Gerenciar as listas (procedimentos e médicos)"
  (`E/module.php:30-42`) — e quatro presets: `admin` (`*`), `ccih`
  (`ccih.*`), `operador` (`view`, `manage`, `export`), `visualizador`
  (`view`, `export`) (`E/module.php:47-67`). Já estão no catálogo gerado.
- **EF3 — Menu lateral.** Uma seção "Busca Fonada da CCIH"
  (`E/module.php:72-90`): com `ccih.view`, "Painel" (`bi-speedometer2`,
  chave `painel`), "Pacientes" (`bi-telephone`, `pacientes`), "Relatório"
  (`bi-clipboard-data`, `relatorio`), "Roteiro" (`bi-card-checklist`,
  `roteiro`); com `ccih.import`, "Importar" (`bi-upload`, `importar`); com
  `ccih.config`, "Listas" (`bi-list-ul`, `config`). Nessa ordem. A seção sai
  mesmo vazia (quem só tem `export` vê o título sem itens).
- **EF4 — Roteador.** `page` em minúsculas, só `[a-z0-9-]`, ausente =
  `painel` (`E/index.php:14`); oito páginas (`painel`, `pacientes`,
  `paciente`, `editar`, `roteiro`, `relatorio`, `importar`, `config`,
  `E/index.php:16-25`); outra → 404 "Página não encontrada na Enfermagem."
  (`E/index.php:27-31`).
- **EF5 — Permissão por tela e ação** (recusa: 403 "Você não tem permissão
  para esta ação. Solicite ao administrador.", `core/src/Perms.php:269-277`):

  | Tela ou ação                                               | Exige           | Origem                                                                                   |
  | ---------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------- |
  | Painel, Pacientes, ficha (ver), Relatório, Roteiro         | `ccih.view`     | `painel.php:9`, `pacientes.php:9`, `paciente.php:11`, `relatorio.php:8`, `roteiro.php:8` |
  | Cadastro e edição (abrir **e** gravar)                     | `ccih.manage`   | `editar.php:11`                                                                          |
  | Tentativa, questionário, retornos 60/90, exclusão          | `ccih.manage`   | `paciente.php:76,111,184,243`                                                            |
  | Avaliação da CCIH                                          | `ccih.classify` | `paciente.php:227`                                                                       |
  | Importar (inclusive baixar o modelo)                       | `ccih.import`   | `importar.php:11`                                                                        |
  | Listas                                                     | `ccih.config`   | `config.php:11`                                                                          |
  | Botão "Imprimir" do relatório (o relatório em si é `view`) | `ccih.export`   | `relatorio.php:19,83-85`                                                                 |

  Na ficha, a ordem do PHP é: `ccih.view` → cirurgia existe (404) → CSRF →
  permissão da operação (`paciente.php:11-24`). Os botões e formulários que a
  pessoa não pode usar ficam escondidos ou desabilitados (EF38–EF45).

- **EF6 — CSRF.** Todo POST confere o token (`Csrf::check`); falha → 419
  "Sessão expirada ou token inválido. Volte e tente novamente."; corpo maior
  que o `post_max_size` → 413 (`core/src/Csrf.php:40-56`). No app, o contexto
  autenticado já faz a conferência com a mensagem dele.

### B. Vocabulários e regras (`E/lib.php`)

- **EF7 — Resultados de contato** (`lib.php:27-46`), na ordem, com o rótulo e
  se conta como "falou com o paciente": `atendeu` "ATENDEU" (sim), `whatsapp`
  "RESPONDEU POR WHATSAPP/E-MAIL" (sim), `nao_atendeu` "NÃO ATENDEU",
  `caixa` "CAIXA POSTAL", `incorreto` "NÚMERO INCORRETO", `desligou`
  "PACIENTE DESLIGOU", `recusou` "PACIENTE RECUSOU", `duplicado` "PACIENTE
  DUPLICADO", `faleceu` "PACIENTE FALECEU" (não). Chave desconhecida = não
  falou.
- **EF8 — Resultados que encerram a vigilância** (`lib.php:61-97`). Chave
  `settings` `enf.resultados_encerram`, padrão `faleceu,recusou,duplicado`
  (ausente **ou NULL** → padrão, pelo `??` do `Settings::get`,
  `core/src/Settings.php:22`; texto vazio → nenhum resultado encerra). Lida
  separando por vírgula, `strtolower(trim())` em cada item, sem vazios e sem
  repetidos. Valem só as chaves de EF7 que não são de sucesso; as outras são
  "ignoradas" e o relatório avisa (EF77). Rótulo da linha do relatório:
  "Encerrado (" + nomes juntados por " / " + ")", com os nomes `faleceu`,
  `recusou`, `duplicado`, `não atendeu`, `caixa postal`, `número incorreto`,
  `desligou`; lista vazia → "Encerrado (nenhum resultado encerra)".
- **EF9 — Questionário exige as 7 respostas** (`lib.php:108-112`). Chave
  `enf.questionario_exige_todas`, padrão `1`; `mb_strtolower(trim())` igual a
  `0`, `nao`, `não`, `false` ou `off` desliga; qualquer outro valor mantém a
  exigência.
- **EF10 — Opções e selos** (exatos, na ordem):
  - secreção `nao` "NÃO", `clara` "SIM — CLARA/AMARELADA", `pus` "SIM — COM
    PUS (grossa, esverdeada, cheiro ruim)" (`lib.php:114-121`);
  - voltou ao médico `nao` "NÃO", `rotina` "SIM — CONSULTA DE ROTINA",
    `extra` "SIM — CONSULTA EXTRA POR QUEIXA", `reinternacao` "SIM —
    REINTERNAÇÃO", `reoperacao` "SIM — REOPERAÇÃO" (`lib.php:123-132`);
  - classificação `sem_infeccao` "SEM INFECÇÃO", `em_investigacao` "EM
    INVESTIGAÇÃO", `isc_superficial` "ISC INCISIONAL SUPERFICIAL",
    `isc_profunda` "ISC INCISIONAL PROFUNDA", `isc_orgao` "ISC
    ÓRGÃO/CAVIDADE", `outra` "OUTRA COMPLICAÇÃO (NÃO INFECCIOSA)"
    (`lib.php:134-144`); contam como ISC as três `isc_*`
    (`lib.php:147-150`);
  - notificado `sim` "SIM", `nao` "NÃO", `na` "NÃO SE APLICA"
    (`lib.php:152-155`);
  - status `aguardando` "Aguardando 30 dias" (azul), `ligar` "Ligar"
    (amarelo), `em_andamento` "Em andamento" (ciano), `realizado` "Contato
    realizado" (verde), `nao_localizado` "Não localizado" (cinza),
    `encerrado` "Encerrado" (escuro) (`lib.php:158-168`);
  - alerta `vermelho` "AVISAR CCIH" (vermelho), `amarelo` "Observar"
    (amarelo), `verde` "Sem queixas" (verde), vazio "—" (claro com borda)
    (`lib.php:171-179`);
  - meses em minúsculas, de "janeiro" a "dezembro"; as telas mostram com a
    primeira letra maiúscula (`lib.php:661-665`).
- **EF11 — Prazo de vigilância.** 90 dias com prótese, 30 sem
  (`lib.php:184-187`); gravado em `prazo_dias` no cadastro, na edição e na
  importação. O prazo **gravado** decide o "Vigiar até"; a **prótese** decide
  os retornos de 60/90 (fixture `cirurgia_17` e `cirurgia_18` do golden).
- **EF12 — Soma de dias** (`lib.php:198-202`): `data + N dias` com o sinal
  certo (D8 já corrigido no PHP). Com data inválida o PHP devolve a própria
  entrada ("abc" + 30 = "abc") e normaliza dia inexistente ("2027-02-30" +
  0 = "2027-03-02"); o app recusa (XE10).
- **EF13 — Validação única das datas digitadas** (`lib.php:205-238`): só
  `AAAA-MM-DD` (após `trim`), de calendário real (`checkdate`), com ano de
  2000 até `AAAA+1`. Vale para a data da cirurgia (cadastro e importação), o
  contato de 30 dias, as tentativas, os retornos e a data do diagnóstico.
- **EF14 — "Antes do marco"** (`lib.php:246-251`): compara só datas de
  calendário reais; data vazia, zerada ou ilegível nunca é "antes" (o
  registro continua valendo, C2).
- **EF15 — Encerrada e óbito** (`lib.php:258-277`): a cirurgia está
  encerrada quando algum resultado de EF8 aparece em qualquer tentativa (de
  qualquer fase) ou em `contato60_resultado`/`contato90_resultado`. Óbito
  relatado = `faleceu` em qualquer desses lugares.
- **EF16 — Derivação** (`lib.php:288-334`), calculada na hora, nunca gravada:
  - `_protese` = `(int) protese === 1`;
  - "Ligar a partir de" = data + 30; "Vigiar até" = data + `(int)
prazo_dias`; retornos = data + 60 e data + 90 (C14: a cirurgia é o dia 0);
  - status (EF17) e alerta (EF19); **óbito relatado → alerta vermelho**,
    sempre (mesmo que `faleceu` não encerre);
  - retornos 60/90 (só com prótese; sem prótese = `na`): `realizado` quando
    há data e o resultado é de sucesso **ou nulo** (registro antigo) e a data
    não é antes do marco; senão `encerrado` se a cirurgia está encerrada
    (EF15); senão `vencido` se hoje ≥ marco; senão `aguardando`;
  - "hoje" = a data de São Paulo (`date('Y-m-d')` com o fuso do
    `config.php`). As tentativas vêm em bloco, ordenadas por `data, id`
    (`lib.php:626-642`); sem bloco, a função consulta o banco.
- **EF17 — Status do contato de 30 dias** (`lib.php:353-376`), nesta ordem:
  `realizado` se há `contato_data` não antes do marco (data + 30); ou se há
  tentativa de sucesso (`(int) sucesso === 1`) da fase `d30` (fase ausente =
  `d30`) não antes do marco; `encerrado` se EF15; `nao_localizado` com 3 ou
  mais tentativas `d30` não antes do marco (todas sem sucesso);
  `em_andamento` com 1 ou 2; `ligar` se hoje ≥ marco; senão `aguardando`.
  Contato e tentativas antes do marco não fecham a vigilância (C10).
- **EF18 — Questionário preenchido** (`lib.php:384-395`): há `contato_data`
  (pelo `empty()` do PHP: `''` e `'0'` não contam; `'0000-00-00'` conta, C2)
  ou qualquer das sete respostas não nula. O alerta e os relatos do
  relatório usam a mesma regra (C1, C4).
- **EF19 — Alerta** (`lib.php:417-450`), triagem e não diagnóstico:
  vermelho se `(int) contato60_sinais === 1` ou `(int) contato90_sinais ===
1` (com ou sem questionário, com ou sem prótese, C6); vazio se o
  questionário não foi preenchido (EF18); sinais **fortes** — secreção `pus`,
  `(int) ferida_abriu === 1`, retorno `reinternacao`/`reoperacao`; sinais
  **leves** — `(int) febre/vermelhidao/dor/antibiotico === 1`, secreção
  `clara`, retorno `extra`; vermelho com 1 forte ou 2 leves; amarelo com 1
  leve; senão verde. As coerções do PHP valem (golden `fora_do_dominio/*`):
  `'1'` e `true` contam como 1, `2` não; `'PUS'` em maiúsculas não é pus;
  `''` em secreção ou retorno conta como resposta gravada.
- **EF20 — Celular** (`lib.php:493-496`): só os dígitos; até 20 caracteres
  (`editar.php:33`, `importar.php:108`); vazio grava NULL.
- **EF21 — Sugestões de médicos** (`lib.php:478-490`): os nomes ativos de
  `enf_medicos` (por `ordem, nome`) mais os nomes distintos já usados em
  `enf_cirurgias.medico` que não estão na lista (comparação exata, com
  caixa), sem vazios, em ordem natural sem caixa (`SORT_NATURAL |
SORT_FLAG_CASE`).
- **EF22 — Procedimentos** (`lib.php:467-475`): ativos (ou todos, nas Listas)
  por `ordem, nome`.
- **EF23 — Indicadores** (`lib.php:508-617`): o mês (1º ao último dia, pela
  **data da cirurgia**, regra ANVISA) e o acumulado (todas as cirurgias), cada
  um com os contadores: cirurgias, com/sem prótese, `sem_info_protese` (sempre
  0), os seis status, total de tentativas (todas as fases), os dez relatos
  (só de questionário preenchido, EF18), os três alertas, retornos 60/90
  (realizado, vencido, com sinais — só cirurgias com prótese), as seis
  classificações (outra classificação não conta), ISC total, ISC com
  prótese, notificados (`notificado = 'sim'`, com ou sem ISC), ISC não
  notificadas; e os percentuais `pct_vigilancia` = realizados ÷ cirurgias,
  `taxa_isc` = ISC ÷ cirurgias, `taxa_isc_protese` = ISC com prótese ÷ com
  prótese (0 quando o divisor é 0).
- **EF24 — Formatos de tela**: percentual com 1 casa, vírgula decimal, ponto
  de milhar e "%" (`lib.php:645-648`); data dd/mm/aaaa, vazia para nula e
  `0000-00-00` (`lib.php:651-658`). O `number_format` do PHP 8.3 dá o decimal
  certo nas metades exatas (23 de 80 = "28,8%"); o do 8.4 da produção perde a
  metade ("28,7%"): o app fica com o valor certo (XE21, PDE16).

### C. Painel (`E/pages/painel.php`)

- **EF25 — Contagens** (`painel.php:11-27`): todas as cirurgias com as
  tentativas em bloco; contagem por status; listas "ligar" (status
  `ligar`), "em andamento", "vermelhos" (alerta vermelho) e "retornos
  vencidos" (com prótese e `_r60` ou `_r90` vencido). O app limita à janela
  de vigilância (XE2).
- **EF26 — Cartões** (`painel.php:33-40, 53-65`), cada um com ícone, cor,
  número e link para a lista filtrada: "Ligar (30 dias)"
  (`bi-telephone-outbound`, amarelo, `status=ligar`), "Em andamento"
  (`bi-telephone`, ciano, `status=em_andamento`), "Aguardando 30 dias"
  (`bi-hourglass-split`, azul, `status=aguardando`), "Avisar CCIH"
  (`bi-exclamation-octagon`, vermelho, `alerta=vermelho`), "Retornos
  vencidos" (`bi-shield-exclamation`, escuro, `protese=1` — PDE6), "Não
  localizados" (`bi-question-circle`, cinza, `status=nao_localizado`).
- **EF27 — Cabeçalho** (`painel.php:43-51`): "Painel — Busca Fonada"; botão
  "Roteiro"; "Nova cirurgia" só com `ccih.manage`.
- **EF28 — Ligações do dia** (`painel.php:68-97`): "ligar" + "em andamento",
  ordenadas por "Ligar a partir de" (texto crescente; empate na ordem do
  banco, por id), as 30 primeiras; cada item com o nome do paciente (link
  para a ficha), "Operada em dd/mm/aaaa · procedimento", botão de ligar
  (`tel:`) quando há celular e o selo do status. O número no cabeçalho do
  cartão conta **só** os "ligar". Vazia: "Nenhuma ligação pendente. Tudo em
  dia."; mais de 30: "Ver todas" (para `status=ligar`, PDE6).
- **EF29 — Avisar CCIH** (`painel.php:101-118`): o total e os 10 primeiros
  (ordem do banco), com o nome (link) e a data do contato; vazio "Nenhum
  alerta vermelho.".
- **EF30 — Retornos 60/90 vencidos** (`painel.php:120-140`): o total e os 10
  primeiros, com o nome (link) e os selos "60d"/"90d"; vazio "Nenhum retorno
  de prótese vencido.".

### D. Lista de pacientes (`E/pages/pacientes.php`)

- **EF31 — Filtros no banco** (`pacientes.php:12-43`): busca `q` (aparada)
  em `paciente`, `medico` **ou** `celular`, com `LIKE '%…%'` e `\`, `%`, `_`
  escapados; prótese só `1` ou `0`; procedimento e médico por igualdade;
  mês 1–12 com ano ≥ 2000 → `data_cirurgia` entre o 1º e o último dia do mês
  (mês ou ano fora disso: sem filtro de mês); ordem `data_cirurgia DESC, id
DESC`. Pela collation `utf8mb4_unicode_ci`, igualdade e `LIKE` não
  distinguem caixa nem acento (EF84).
- **EF32 — Filtros calculados** (`pacientes.php:46-53`): status e alerta
  comparados com o derivado (EF16); valor desconhecido devolve lista vazia;
  não há filtro "sem alerta".
- **EF33 — Paginação** (`pacientes.php:21, 55-58, 66-73, 189-195`): 25 por
  página; página `(int)` menor que 1 vira 1, maior que o total vira a última;
  "Anterior · p / N · Próxima" (desabilitados nas pontas), só com mais de uma
  página; os links mantêm os filtros não vazios.
- **EF34 — Cabeçalho** (`pacientes.php:76-81`): "Pacientes (N)", com N = total
  depois dos filtros; "Nova cirurgia" só com `ccih.manage`.
- **EF35 — Formulário de filtros** (`pacientes.php:83-153`): "Buscar"
  (placeholder "Nome, médico ou celular"); "Status" ("Todos" + os seis);
  "Alerta" ("Todos", "Avisar CCIH", "Observar", "Sem queixas"); "Prótese"
  ("Todas", "Com prótese", "Sem prótese"); "Mês da cirurgia" (mês + ano,
  placeholder o ano atual, de 2000 a `AAAA+1`); "Procedimento" ("Todos" + os
  **ativos**); "Médico" ("Todos" + as sugestões de EF21); "Filtrar" e
  "Limpar".
- **EF36 — Tabela** (`pacientes.php:155-187`): "Paciente" (link para a ficha;
  ícone de prótese com o título "Prótese — 90 dias"; no celular, a data e o
  médico embaixo), "Cirurgia" (data e médico; telas médias), "Procedimento"
  (telas grandes), "Status" e "Alerta" (selos de EF10); a linha inteira abre
  a ficha. Vazia: "Nenhuma cirurgia encontrada com esses filtros.".

### E. Ficha da cirurgia (`E/pages/paciente.php`, leitura)

- **EF37 — Carga** (`paciente.php:13-18`): `id` pelo `(int)` do PHP; ausente,
  zero, negativo ou inexistente → 404 "Cirurgia não encontrada.".
- **EF38 — Cabeçalho** (`paciente.php:277-287`): voltar para Pacientes; o
  nome do paciente como título da página; "Editar" só com `ccih.manage`. O
  `<title>` do PHP é o nome do paciente (`paciente.php:558`; XE5).
- **EF39 — Identificação** (`paciente.php:291-311`): selos do status, do
  alerta e "Prótese · 90 dias" (quando há prótese, mesmo com outro prazo
  gravado); "Cirurgia", "Procedimento", "Médico", "Celular" (link `tel:` ou
  "—"), "E-mail" (ou "—"), "Ligar a partir de", "Vigiar até".
- **EF40 — Tentativas** (`paciente.php:314-339`): quantidade; a lista (por
  `data, id`) com a data, a fase em maiúsculas (D30, D60, D90), o ícone de
  sucesso, o rótulo do resultado (ou a chave crua, se desconhecida) e a
  observação; vazia "Nenhuma ligação registrada ainda.".
- **EF41 — Formulário da tentativa** (`paciente.php:341-368`): só com
  `ccih.manage` **e** status diferente de `realizado`; fase `d30` fixa; data
  (padrão hoje, limites de EF46); resultado só entre os **sem** sucesso;
  observação de até 500 caracteres ("Observação (opcional)"); "Registrar
  tentativa"; ajuda "Não conseguiu falar? Registre a tentativa. Se falou, use
  o questionário ao lado.".
- **EF42 — Questionário de 30 dias** (`paciente.php:375-449`): selo
  "Contato antecipado em dd/mm/aaaa — ligar de novo a partir de dd/mm/aaaa"
  (contato antes do marco) ou "Contato em dd/mm/aaaa"; "Data do contato"
  (padrão: hoje se o contato foi antecipado, senão a data gravada ou hoje);
  "Como falou" ("Atendeu (telefone)", "WhatsApp / e-mail"); as sete
  perguntas — "1. Febre ≥ 37,8 °C", "2. Vermelhidão/calor/inchaço", "3. Dor
  piorando", "4. Secreção (líquido)", "5. Ferida abriu", "6. Usou
  antibiótico", "7. Voltou ao médico" — com "—"/"Sim"/"Não" ou as opções de
  EF10, obrigatórias quando EF9 exige; "Observações (nas palavras do
  paciente)"; sem `ccih.manage`, tudo desabilitado e sem botão; com ele,
  "Salvar questionário" e "O alerta é calculado automaticamente a partir das
  respostas.".
- **EF43 — Retornos de 60 e 90 dias** (`paciente.php:451-499`): só com
  prótese; um cartão por retorno com o selo ("Realizado", "Vencido —
  ligar", "Encerrado" ou "Aguardando"), "Ligar a partir de dd/mm/aaaa", "Data
  do contato" (a gravada se realizado, senão hoje), "Resultado" (os nove de
  EF7; o gravado se realizado, senão "ATENDEU"), "Sinais de infecção
  relatados?" (o gravado se realizado, senão "—") e "Salvar retorno de N
  dias" (só com `ccih.manage`).
- **EF44 — Avaliação da CCIH** (`paciente.php:502-544`): sem
  `ccih.classify`, a nota "Preenchida apenas pela enfermeira ou médico da
  CCIH." e os campos desabilitados; "Classificação (ANVISA)", "Data do
  diagnóstico", "Notificado?", "Responsável na CCIH" (até 160); "Salvar
  avaliação".
- **EF45 — Excluir** (`paciente.php:546-554`): só com `ccih.manage`; o
  `data-confirm` do PHP pede uma confirmação do navegador: "Excluir esta
  cirurgia e todo o histórico de ligações? Não dá para desfazer." (XE4).
- **EF46 — Limites dos campos de data** (`paciente.php:262-267`): mínimo = a
  data da cirurgia (se válida, EF13; senão 2000-01-01), máximo = hoje. Numa
  cirurgia futura o mínimo passa do máximo e o navegador recusa.

### F. Ações da ficha (`E/pages/paciente.php`, gravação)

- **EF47 — Leitura dos campos** (`paciente.php:27-34`): Sim/Não só `'1'` e
  `'0'` (outro → NULL); listas só com os valores conhecidos (outro → NULL).
- **EF48 — Datas do formulário** (`paciente.php:45-68`), com os rótulos "da
  tentativa", "do contato", "do retorno", "do diagnóstico":
  - vazia → hoje (no diagnóstico, NULL); com hoje antes da data da cirurgia:
    "A cirurgia está marcada para dd/mm/aaaa: ainda não há ligação a
    registrar. Se a data da cirurgia estiver errada, corrija em Editar.";
  - fora de EF13: "Data {rótulo} inválida ({digitado}). Confira o dia, o mês
    e o ano com 4 dígitos (de 2000 a AAAA+1).";
  - depois de hoje ou antes da cirurgia (se a data da cirurgia for válida):
    "Data {rótulo} fora do período ({digitado}): precisa estar entre a data
    da cirurgia (dd/mm/aaaa) e hoje. Se a data da cirurgia estiver errada,
    corrija em Editar.".

  Em todos os casos nada é gravado e a ficha volta com a mensagem de erro.

- **EF49 — Registrar tentativa** (`paciente.php:75-108`): fase `d30`, `d60`
  ou `d90` (outra → `d30`; a tela só manda `d30`); resultado obrigatório entre
  os de EF7 ("Escolha o resultado da tentativa."); resultado de sucesso
  recusado — `d30`: "Conseguiu falar com o paciente? Preencha o questionário
  de 30 dias ao lado."; `d60`/`d90`: "Conseguiu falar com o paciente?
  Registre pelo formulário do retorno de 60 dias." (ou 90) (C8); data por
  EF48; grava a linha com `sucesso = 0`, a observação aparada (até 500, vazia
  → NULL) e `created_by`. Mensagem: óbito → aviso (amarelo) de EF55;
  resultado que encerra → "Tentativa registrada. A vigilância deste paciente
  foi encerrada (RÓTULO): não é preciso ligar de novo."; senão "Tentativa
  registrada.".
- **EF50 — Salvar o questionário** (`paciente.php:110-181`):
  - "Como falou" `atendeu`/`whatsapp` (outro → `atendeu`); data por EF48;
  - as sete respostas por EF47; com EF9 ligado e alguma nula: "Responda as 7
    perguntas do questionário antes de salvar. Se a ligação caiu, registre
    uma tentativa (PACIENTE DESLIGOU)." (C9);
  - questionário com data **antes do marco** numa cirurgia cujo contato de 30
    dias já está `realizado`: recusa "O contato de 30 dias já foi realizado em
    dd/mm/aaaa. Um questionário com data antes do 30º dia (dd/mm/aaaa) não
    substitui esse contato; para corrigir as respostas, use a data do contato
    realizado." (o " em dd/mm/aaaa" some se não houver data válida do
    contato realizado; a data vem do `contato_data` ou da primeira tentativa
    `d30` de sucesso não antes do marco) (C10);
  - grava data, "como falou", as sete respostas (NULL onde não respondeu) e
    as observações (aparadas, até 5000, vazias → NULL) — sobrescreve o
    questionário anterior;
  - garante **uma** tentativa `d30` de sucesso do mesmo lado do marco (antes
    ou a partir dele), com a data e o resultado do questionário, sem
    observação; não duplica se já houver;
  - mensagem: antecipado → "Questionário registrado ANTES do 30º dia: o
    alerta já vale, mas a vigilância de 30 dias continua — ligue de novo a
    partir de dd/mm/aaaa."; senão "Questionário de 30 dias registrado. Confira
    o alerta.".
- **EF51 — Salvar retorno de 60/90 dias** (`paciente.php:183-224`):
  - cirurgia sem prótese: "Cirurgia sem prótese: não há retorno de N dias (a
    vigilância é de 30 dias). Se a cirurgia tem prótese, corrija em Editar.";
  - resultado entre os de EF7 (outro → `atendeu`); data por EF48;
  - só quando **falou** (resultado de sucesso) grava `contatoN_data`,
    `contatoN_resultado` e `contatoN_sinais` (Sim/Não ou NULL) (C7); em
    todos os casos grava uma tentativa da fase `dN` com o `sucesso` certo;
  - mensagem: sem sucesso → óbito, o aviso de EF55, senão "Tentativa
    registrada; o retorno de N dias continua pendente."; com sucesso antes
    do marco → "Retorno de N dias registrado ANTES do Nº dia: continua
    pendente — ligue de novo a partir de dd/mm/aaaa."; senão "Retorno de N
    dias registrado.".
- **EF52 — Salvar a avaliação da CCIH** (`paciente.php:226-240`):
  classificação (EF10 ou NULL), data do diagnóstico (EF48, vazia → NULL),
  notificado (EF10 ou NULL), responsável (aparado, até 160, vazio → NULL);
  sobrescreve as quatro colunas; "Avaliação da CCIH salva.".
- **EF53 — Excluir a cirurgia** (`paciente.php:242-247`): apaga a linha; o
  `ON DELETE CASCADE` leva as tentativas (`sql/modules/enfermagem.sql:133`);
  "Cirurgia excluída." e volta para Pacientes.
- **EF54 — Operação desconhecida** (`paciente.php:249`): volta para a ficha
  sem mensagem e sem gravar.
- **EF55 — Aviso de óbito** (`paciente.php:72-73`): "Tentativa registrada:
  PACIENTE FALECEU. AVISAR CCIH no mesmo dia." + " A vigilância deste
  paciente foi encerrada." quando `faleceu` está em EF8.

### G. Cadastro e edição (`E/pages/editar.php`)

- **EF56 — Acesso** (`editar.php:11-18`): `ccih.manage` para abrir e para
  gravar; `id` > 0 inexistente → 404 "Cirurgia não encontrada.".
- **EF57 — Campos** (`editar.php:29-37`): data (EF13); médico, paciente,
  e-mail e procedimento aparados e cortados em 160, 200, 190 e 200
  caracteres; celular por EF20; prótese = caixa marcada; prazo por EF11.
- **EF58 — Validação** (`editar.php:39-55`), nesta ordem, juntadas por um
  espaço numa só mensagem de erro: "Informe a data da cirurgia." (vazia) ou
  "Data da cirurgia inválida ({digitado}): confira o dia, o mês e o ano com 4
  dígitos (de 2000 a AAAA+1)."; "Informe o nome do paciente."; "Informe o
  médico."; "Escolha o procedimento."; "E-mail inválido." (preenchido e
  recusado pelo `FILTER_VALIDATE_EMAIL`). Com erro, nada é gravado e o
  formulário volta (o PHP perde o que foi digitado).
- **EF59 — Gravação** (`editar.php:57-72, 77`): edição atualiza data, médico,
  paciente, celular, e-mail, procedimento, prótese e prazo ("Cirurgia
  atualizada."); cadastro insere com `created_by` ("Cirurgia cadastrada.
  Registre as ligações quando chegar o prazo."); celular e e-mail vazios →
  NULL; depois, a ficha.
- **EF60 — Médico vira sugestão** (`editar.php:74-76`): `INSERT IGNORE` do
  nome em `enf_medicos` (um nome já cadastrado com outra caixa ou acento não
  entra, pela chave única; um inativo continua inativo).
- **EF61 — Formulário** (`editar.php:84-153`): título "Nova cirurgia" ou
  "Editar cirurgia"; "Voltar"; "Data da cirurgia \*" (de 2000-01-01 a
  `AAAA+1`-12-31), "Paciente \*", "Médico \*" (com as sugestões de EF21),
  "Celular (com DDD)" (placeholder com um número fictício), "E-mail",
  "Procedimento \*" ("— escolha —" + os **ativos**), a chave "Colocou
  prótese/implante?" com "— com prótese, a vigilância passa a ser de 90 dias
  (regra ANVISA), com ligações extras aos 60 e 90 dias."; "Cadastrar" ou
  "Salvar"; "Cancelar" (para a ficha ou para a lista).
- **EF62 — Prótese sugerida pelo procedimento** (`editar.php:155-166`):
  escolher um procedimento com prótese padrão **marca** a chave; nunca
  desmarca; quem manda no envio é a chave.
- **EF63 — Procedimento é texto livre no servidor** (`editar.php:35`): o
  servidor não confere a lista (a tela só oferece os ativos; a importação
  também aceita qualquer nome, EF70).

### H. Importação por CSV (`E/pages/importar.php`)

- **EF64 — Modelo** (`importar.php:14-25`): `text/csv; charset=utf-8`,
  anexo `modelo_busca_fonada.csv`, BOM UTF-8, separador vírgula, aspas só
  quando preciso; cabeçalho `DATA DA CIRURGIA, MEDICO, PACIENTE, CELULAR,
E-MAIL, PROCEDIMENTO, COLOCOU PROTESE` e duas linhas de exemplo com nomes,
  telefones e e-mail fictícios (XE15).
- **EF65 — Envio** (`importar.php:55-63`): sem arquivo ou com erro de envio →
  "Selecione um arquivo CSV válido."; acima de 5 MB (5 × 1024 × 1024 bytes)
  → "Arquivo inválido ou grande demais (máx. 5 MB)."; o PHP não confere
  extensão nem tipo.
- **EF66 — Leitura** (`importar.php:65-81`): texto que não é UTF-8 válido é
  lido como Windows-1252; tira o BOM; quebra em linhas (`\r\n`, `\r`, `\n`);
  separador = `;` se houver mais `;` que `,` no cabeçalho, senão `,`;
  cabeçalhos normalizados (minúsculas, sem acento, só letras;
  `importar.php:28-33`, PDE1); cabeçalho repetido: vale o último.
- **EF67 — Colunas e valores** (`importar.php:82-111`): data `datadacirurgia`
  | `datacirurgia` | `data`; paciente `paciente` | `nome`; `medico`;
  `procedimento`; celular `celular` | `telefone`; `email`; prótese
  `colocouprotese` | `protese` (PDE2). Valores aparados; paciente, médico,
  procedimento e e-mail cortados em 200, 160, 200 e 190; celular por EF20;
  prótese "sim", "s", "1", "true" ou "x" (sem caixa) = sim, qualquer outro =
  não. O e-mail da planilha **não** é validado.
- **EF68 — Datas da planilha** (`importar.php:36-48, 102-104`): `aaaa-mm-dd`
  (o resto da célula é ignorado) ou `d/m/aa(aa)` / `d-m-aa(aa)`, com ano de 2
  dígitos + 2000; `checkdate`; depois EF13 (ano de 2000 a `AAAA+1`).
- **EF69 — Linhas puladas** (`importar.php:95-127`): linha em branco é
  ignorada sem contar; data preenchida e inválida → pulada com "Linha N: data
  da cirurgia inválida ({digitado}) — use dd/mm/aaaa, com ano de 2000 a
  AAAA+1."; faltando data, paciente, médico ou procedimento → pulada com
  "Linha N: faltam dados obrigatórios (data/paciente/médico/procedimento).";
  no máximo 15 mensagens; N é o número da linha no arquivo (o cabeçalho é a
  linha 1).
- **EF70 — Prótese pelo procedimento** (`importar.php:128-133`): procedimento
  igual (maiúsculas, `mb_strtoupper`) a um da lista **com prótese padrão**,
  ativo ou não, força prótese; o prazo segue EF11. Procedimento fora da lista
  entra como está.
- **EF71 — Repetidas** (`importar.php:135-140`): mesma data, paciente e
  procedimento já no banco (inclusive linha anterior do mesmo arquivo) →
  pulada, sem mensagem. A comparação segue a collation (EF84).
- **EF72 — Gravação** (`importar.php:142-148`): insere como o cadastro
  (EF59, `created_by`, celular e e-mail vazios → NULL) e o médico vira
  sugestão (EF60). Linha a linha, sem transação (PDE4).
- **EF73 — Resultado** (`importar.php:151-167`): aviso "Importação concluída:
  X cadastrada(s), Y pulada(s)." (verde se X > 0, senão erro) e o quadro "X
  cirurgia(s) importada(s), Y pulada(s) (duplicadas ou incompletas)." com as
  mensagens de EF69.
- **EF74 — Tela** (`importar.php:156-204`): "Importar cirurgias"; "Enviar
  arquivo CSV" com "Arquivo (.csv, até 5 MB)" (`accept=".csv,text/csv"`),
  "Importar" e "Baixar modelo"; "Como preparar" com a lista das colunas e a
  nota "Cadastros iguais (mesma pessoa, data e procedimento) são ignorados,
  então dá para reenviar sem duplicar. O prazo de vigilância e as datas de
  ligar são calculados sozinhos.".

### I. Relatório (`E/pages/relatorio.php`)

- **EF75 — Mês e ano** (`relatorio.php:10-13`): `(int)` dos parâmetros,
  padrão o mês e o ano atuais; mês fora de 1–12 vira o atual; ano fora de
  2000 a `AAAA+1` vira o atual. A função de indicadores com mês 13 lança
  `TypeError` e com mês 0 monta o período invertido (C5; só a tela a chama).
- **EF76 — Linhas** (`relatorio.php:22-77`), exatas, em sete seções, com o
  valor do mês e o acumulado: "1. CIRURGIAS" (cadastradas, "Com prótese /
  implante", "Sem prótese"); "2. CONTATO DE 30 DIAS" ("Contato realizado
  (falou com o paciente)", "Em andamento (tentando)", "Pendente — já pode
  ligar", "Aguardando os 30 dias", "Não localizado após 3 tentativas", o
  rótulo de EF8, "% de vigilância pós-alta realizada (indicador ANVISA)");
  "3. TENTATIVAS DE LIGAÇÃO" ("Total de ligações feitas"); "4. RELATOS DOS
  PACIENTES (sobre questionários respondidos)" (Febre, "Vermelhidão / calor
  / inchaço", "Dor piorando", "Secreção COM PUS", "Secreção
  clara/amarelada", "Ferida abriu", "Usou antibiótico após a alta",
  "Consulta extra por queixa", "Reinternação", "Reoperação"); "5. ALERTAS"
  ("Avisar CCIH (suspeita de infecção)", "Observar", "Sem queixas"); "6.
  RETORNOS 60 / 90 DIAS (só prótese)" (realizado, "vencido e sem contato",
  "sinais de infecção relatados", para 60 e 90); "7. CLASSIFICAÇÃO FINAL DA
  CCIH (ANVISA)" (as seis, "TOTAL DE ISC CONFIRMADAS" em destaque, "Taxa de
  ISC (%) = ISC ÷ cirurgias", "Taxa de ISC em cirurgias com prótese (%)",
  "Casos notificados", "ISC confirmadas ainda NÃO notificadas" em
  destaque).
- **EF77 — Tela** (`relatorio.php:79-154`): "Relatório de indicadores";
  "Imprimir" (impressão do navegador) só com `ccih.export`; o formulário
  (mês, ano de 2000 a `AAAA+1`, "Atualizar") e o botão somem na impressão;
  com itens ignorados em EF8, o aviso "A configuração
  `enf.resultados_encerram` tem itens que não valem e foram ignorados:
  **a, b**. Valem só as chaves do sistema de resultados sem sucesso
  (nao_atendeu, caixa, incorreto, desligou, recusou, duplicado, faleceu)."
  (fora da impressão); cabeçalho "Mês de AAAA · período dd/mm/aaaa a
  dd/mm/aaaa (pela data da cirurgia)"; a tabela "Indicador / Mês /
  Acumulado"; o rodapé "Tudo calculado automaticamente a partir das
  cirurgias cadastradas. A infecção é contada no mês da cirurgia (regra
  ANVISA); "vigilância pós-alta realizada" = contatos de 30 dias concluídos
  ÷ cirurgias do período.".

### J. Roteiro (`E/pages/roteiro.php`)

- **EF78 — Textos fixos** (`roteiro.php:10-82`): "Roteiro da ligação", o
  botão "Painel", a introdução, "Apresentação" (fala e duas notas), as oito
  perguntas (título e texto), "Encerramento" (fala e a nota da prótese), "O
  que fazer depois da ligação" (vermelho, amarelo, verde) e o quadro das
  palavras que indicam infecção com o aviso "Dados de saúde são sigilosos
  (LGPD): não compartilhe fora da CCIH.". As duas listas do PHP (perguntas e
  avisos) vão exatas para o catálogo (`PERGUNTAS_ROTEIRO`,
  `AVISOS_ROTEIRO`); o resto do texto fica na própria tela. Sem banco.

### K. Listas (`E/pages/config.php`)

- **EF79 — Adicionar procedimento** (`config.php:19-34`): nome aparado (até
  200); vazio → nada acontece, sem mensagem; prótese = caixa; prazo 90/30;
  `ordem` = maior + 1; nome já existente (pela chave única, sem caixa nem
  acento) → atualiza prótese e prazo e reativa, mantendo o nome e a ordem
  antigos; "Procedimento salvo.".
- **EF80 — Ativar/inativar e remover procedimento** (`config.php:35-39`):
  alterna `ativo` (sem mensagem); remover apaga a linha de verdade
  ("Procedimento removido.", mesmo para id inexistente). As cirurgias guardam
  o nome como texto e não mudam.
- **EF81 — Médicos** (`config.php:40-51`): adicionar = `INSERT IGNORE` (até 160) + reativar pelo nome ("Médico salvo."; vazio → nada); alternar (sem
  mensagem); remover ("Médico removido.").
- **EF82 — Tela** (`config.php:56-138`): "Listas"; a nota "As opções que
  aparecem nos menus do cadastro. Procedimentos com prótese entram com 90
  dias de vigilância (ANVISA)."; "Procedimentos" (todos, por `ordem, nome`;
  selos "90d" e "inativo"; "Novo procedimento", "Prótese (90d)",
  "Adicionar"; botões de alternar e remover, este com "Remover "nome"?");
  "Médicos" (todos; "Novo médico", "Adicionar"; vazio: "Nenhum médico
  cadastrado. Os nomes digitados no cadastro de cirurgias também viram
  sugestões.").

### L. Banco e formatos

- **EF83 — Formato gravado**: datas `AAAA-MM-DD`; flags 0/1; `secrecao`,
  `retorno_medico`, `classificacao`, `notificado` e `fase` com os valores de
  EF10; resultados com as chaves de EF7; `created_by` = quem gravou;
  `updated_at` pelo `ON UPDATE CURRENT_TIMESTAMP` do banco (o app não grava
  essa coluna). Os textos opcionais vazios gravam NULL.
- **EF84 — Collation `utf8mb4_unicode_ci`** nas quatro tabelas: filtros de
  procedimento e médico, a busca, a conferência de repetidas e os nomes
  únicos das listas não distinguem caixa nem acento.

### M. Endereços antigos

- **EF85 — Padrões `index.php?m=enfermagem&…`** (o `page` lido como em EF4):

  | Endereço antigo                                                         | Tela do app (XE3)                                                                     |
  | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
  | `m=enfermagem`, `page=painel`                                           | `/enfermagem`                                                                         |
  | `page=pacientes` (com `status`, `alerta`, `protese`, `mes`, `ano`, `p`) | `/enfermagem/pacientes` com esses filtros; **`q`, `proc` e `medico` são descartados** |
  | `page=paciente&id=N`                                                    | `/enfermagem/cirurgias/N` (sem id válido: sem destino)                                |
  | `page=editar`                                                           | `/enfermagem/cirurgias/nova`                                                          |
  | `page=editar&id=N`                                                      | `/enfermagem/cirurgias/N/editar`                                                      |
  | `page=relatorio` (com `mes`, `ano`)                                     | `/enfermagem/relatorio` com `mes` e `ano`                                             |
  | `page=roteiro`                                                          | `/enfermagem/roteiro`                                                                 |
  | `page=importar` (com ou sem `modelo=1`)                                 | `/enfermagem/importar`                                                                |
  | `page=config`                                                           | `/enfermagem/listas`                                                                  |
  | outro `page`; `m=admin&a=module&slug=enfermagem`                        | sem destino (o módulo não tem painel na Administração)                                |

### N. O que não existe

- **EF86** — Nenhuma notificação, e-mail, rotina agendada, arquivo guardado,
  exportação de dados ou auditoria no PHP (§1.2). A etapa não registra
  tarefa no agendador nem chama o `notificar()`.

---

## 3. Superfície nova

### 3.1 API autenticada — `{BASE_PATH}/api/enfermagem/...`

Contexto autenticado (sessão → troca de senha → 401 → CSRF → permissão antes
do corpo) e `exigirModuloAtivo('enfermagem')` (EF1). Contratos no namespace
`Enfermagem` de `@unificar/shared` (§9). **Toda resposta leva
`Cache-Control: no-store`** (XE6). Nenhuma rota recebe dado de paciente na
URL (XE3): o que tem nome, celular, procedimento ou médico vai no corpo.

| Método | Caminho                              | `config.perm`                 | Contrato                                                         | PHP                                    |
| ------ | ------------------------------------ | ----------------------------- | ---------------------------------------------------------------- | -------------------------------------- |
| GET    | `/painel`                            | `ccih.view`                   | → `PainelResposta`                                               | `page=painel`                          |
| POST   | `/cirurgias/consulta`                | `ccih.view`                   | `FiltroCirurgias` → `ListaCirurgiasResposta`                     | `page=pacientes` (GET com filtros)     |
| GET    | `/opcoes`                            | `ccih.view` ou `ccih.manage`  | → `OpcoesResposta` (procedimentos ativos e sugestões de médicos) | `enf_procedimentos()`, `enf_medicos()` |
| GET    | `/cirurgias/:id`                     | `ccih.view`                   | `ParamIdCirurgia` → `FichaResposta`                              | `page=paciente&id=N`                   |
| POST   | `/cirurgias`                         | `ccih.manage`                 | `CirurgiaEntrada` → `CirurgiaGravadaResposta`                    | `page=editar` (POST)                   |
| PUT    | `/cirurgias/:id`                     | `ccih.manage`                 | `CirurgiaEntrada` → `CirurgiaGravadaResposta`                    | `page=editar&id=N` (POST)              |
| DELETE | `/cirurgias/:id`                     | `ccih.view` e `ccih.manage`   | `ExclusaoEntrada` → `MensagemResposta`                           | `op=excluir`                           |
| POST   | `/cirurgias/:id/tentativas`          | `ccih.view` e `ccih.manage`   | `TentativaEntrada` → `MensagemResposta`                          | `op=tentativa`                         |
| PUT    | `/cirurgias/:id/questionario`        | `ccih.view` e `ccih.manage`   | `QuestionarioEntrada` → `MensagemResposta`                       | `op=questionario`                      |
| PUT    | `/cirurgias/:id/retornos/:dias`      | `ccih.view` e `ccih.manage`   | `ParamRetorno` + `RetornoEntrada` → `MensagemResposta`           | `op=c60`, `op=c90`                     |
| PUT    | `/cirurgias/:id/avaliacao`           | `ccih.view` e `ccih.classify` | `AvaliacaoEntrada` → `MensagemResposta`                          | `op=ccih`                              |
| GET    | `/relatorio?mes=&ano=`               | `ccih.view`                   | `ConsultaRelatorio` → `RelatorioResposta`                        | `page=relatorio`                       |
| GET    | `/importacao/modelo`                 | `ccih.import`                 | → `text/csv` (EF64, XE15)                                        | `page=importar&modelo=1`               |
| POST   | `/importacao`                        | `ccih.import`                 | multipart (`arquivo`) → `ResultadoImportacao`                    | `page=importar` (POST)                 |
| GET    | `/listas`                            | `ccih.config`                 | → `ListasResposta`                                               | `page=config`                          |
| POST   | `/listas/procedimentos`              | `ccih.config`                 | `ProcedimentoEntrada` → `AcaoListaResposta`                      | `op=proc_add`                          |
| POST   | `/listas/procedimentos/:id/alternar` | `ccih.config`                 | `ParamIdLista` → `AcaoListaResposta`                             | `op=proc_toggle`                       |
| DELETE | `/listas/procedimentos/:id`          | `ccih.config`                 | `ParamIdLista` → `AcaoListaResposta`                             | `op=proc_del`                          |
| POST   | `/listas/medicos`                    | `ccih.config`                 | `MedicoEntrada` → `AcaoListaResposta`                            | `op=med_add`                           |
| POST   | `/listas/medicos/:id/alternar`       | `ccih.config`                 | `ParamIdLista` → `AcaoListaResposta`                             | `op=med_toggle`                        |
| DELETE | `/listas/medicos/:id`                | `ccih.config`                 | `ParamIdLista` → `AcaoListaResposta`                             | `op=med_del`                           |

As cinco ações da ficha pedem `ccih.view` **e** a chave da ação, como
`paciente.php:11` (`core_require('ccih.view')` antes de tudo; revisão 1,
seg1-02); o cadastro e a edição pedem só `ccih.manage` (`editar.php`).

Respostas de erro: `ErroApi` (404 `nao_encontrado` "Cirurgia não
encontrada."; 403 `permissao` com o texto de EF5; 422 `validacao` com
`erros: string[]` e `mensagem` = as mensagens juntadas como o PHP as junta;
409 `ocupado` para a importação em andamento, XE8; 413 para o arquivo acima
do teto). O roteiro (EF78) é texto do catálogo, sem rota.

O que a SPA precisa e o PHP tem de graça, previsto aqui:

- **Duas abas e envio duplo:** cada botão de gravação fica desabilitado
  enquanto o pedido está em andamento (o duplo clique do PHP gravava duas
  tentativas); depois de gravar, a ficha é relida inteira (status, alerta e
  tentativas mudam juntos). Não há trava otimista: a última gravação vence,
  como no PHP (duas pessoas no mesmo questionário).
- **Rede que cai:** a gravação que falhou mostra o erro e não é repetida
  sozinha (nada de POST repetido); o que estava digitado continua na tela.
- **Outra pessoa no mesmo navegador:** as consultas do módulo são limpas no
  logout (o padrão do app) e os filtros com texto (busca, procedimento,
  médico) vivem só na memória da tela (PE4); nada em `localStorage` ou
  `sessionStorage`; o service worker não guarda resposta de
  `/api/enfermagem` (XE6).
- **Cancelar a importação:** o envio pode ser cancelado enquanto o arquivo
  sobe; como a gravação é numa transação só (XE8), um envio cortado não
  deixa metade gravada. Quando a subida chega a 100%, o servidor já está
  gravando (tudo ou nada) e cortar a conexão não desfaz nada: "Cancelar
  envio" sai da tela e fica "Gravando a importação… não feche a página." até
  o resultado (revisão 1, web1-02).

### 3.2 Rotas da web — `{BASE_PATH}/enfermagem/...`

| Rota                               | Tela                                                                                              | Exige (pelo `/me`) |
| ---------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------ |
| `/enfermagem`                      | Painel (EF25–EF30), com a nota da janela (XE2)                                                    | `ccih.view`        |
| `/enfermagem/pacientes`            | Lista (EF31–EF36); na URL só `status`, `alerta`, `protese`, `retorno`, `mes`, `ano`, `todas`, `p` | `ccih.view`        |
| `/enfermagem/cirurgias/nova`       | Cadastro (EF56–EF62)                                                                              | `ccih.manage`      |
| `/enfermagem/cirurgias/:id`        | Ficha (EF37–EF55), título "Ficha da cirurgia" (XE5)                                               | `ccih.view`        |
| `/enfermagem/cirurgias/:id/editar` | Edição                                                                                            | `ccih.manage`      |
| `/enfermagem/relatorio?mes=&ano=`  | Relatório (EF75–EF77), com folha de impressão                                                     | `ccih.view`        |
| `/enfermagem/roteiro`              | Roteiro (EF78)                                                                                    | `ccih.view`        |
| `/enfermagem/importar`             | Importação (EF64–EF74)                                                                            | `ccih.import`      |
| `/enfermagem/listas`               | Listas (EF79–EF82)                                                                                | `ccih.config`      |

Menu do `defineModule`: o de EF3, com as rotas acima. O e2e do menu confere
com o closure do PHP (diferencial de menu, como Documentos).

### 3.3 Tarefas, notificações e e-mails

Nenhum (EF86). O módulo não declara `jobs` nem chama o `notificar()`.

### 3.4 Funções internas (`apps/api/src/modulos/enfermagem/`)

- **`regras.ts`** (puras, sem banco; todas recebem `hoje` explícito, nunca o
  relógio): `somarDias(data, dias)` (AAAA-MM-DD real ou `null`, XE10),
  `dataValida(texto, hoje)` (EF13), `antesDe`, `resultadosQueEncerram` e
  `ignorados` (EF8), `exigeTodas` (EF9), `encerrada`, `obitoRelatado`
  (EF15), `statusDe` (EF17), `questionarioPreenchido` (EF18), `alertaDe`
  (EF19, com as coerções `intPhp`/`vazioPhp`), `derivar` (EF16),
  `contar` (EF23) e `rotuloEncerrado`. São elas que o golden compara (§7.1).
- **`consultas.ts`**: as leituras com **só as colunas de cada tela** (XE7) —
  painel e lista sem `observacoes`, `email` nem as colunas da avaliação; o
  relatório sem nome, celular, e-mail, médico, procedimento nem observações,
  em lotes de 1 000 por id; as tentativas em bloco só com `cirurgia_id`,
  `fase`, `data`, `resultado`, `sucesso` (a ficha também lê `id` e
  `observacao`).
- **`importacao.ts`**: leitura do CSV com a semântica de EF66–EF71 e as
  correções de XE9; teto de bytes e de linhas; transação e trava (XE8).
- **`enderecosAntigos.ts`**: o mapa de EF85 para o tradutor do núcleo.
- **`auditoria.ts`**: os nomes das ações e a montagem dos detalhes só com ids
  e nomes de campos (XE1).

### 3.5 Tetos (o que no PHP "derruba só o pedido")

| Teto                                                                    | Valor (constante em `catalogo.ts`)                                                                                                                                                                                                                                                                                                                                                    | No PHP                                                                                  |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Janela do painel e da lista padrão                                      | 180 dias (`JANELA_VIGILANCIA_DIAS`, PE1)                                                                                                                                                                                                                                                                                                                                              | carrega tudo, a cada abertura                                                           |
| Cirurgias derivadas por consulta da lista                               | 20 000 (`TETO_CIRURGIAS_POR_CONSULTA`, PE7)                                                                                                                                                                                                                                                                                                                                           | sem teto (memória e tempo do pedido)                                                    |
| Arquivo da importação                                                   | 5 MiB (`TETO_BYTES_IMPORTACAO`); o pedido acima de 6 MiB (`TETO_PEDIDO_IMPORTACAO`) é recusado pelo Node antes de ler o corpo. O Nginx preparado ainda não tem bloco próprio para `/app/api/enfermagem` (herda os 72 MB de `/app/`): o `client_max_body_size` de 6 MiB na rota fica para a etapa 11 (§12; revisão 1, carga1-08)                                                       | 5 MiB (`filesize`), `post_max_size` do servidor                                         |
| Leitura do CSV                                                          | tempo linear no tamanho do arquivo, parando no primeiro registro acima do teto de linhas (revisão 1, seg1-01); a leitura cede o laço de eventos a cada ~4 ms de trabalho seguido (`lerPlanilha` assíncrona; revisão 2, carga2-02): nenhum trecho síncrono passa de 300 ms no pior arquivo de 5 MiB                                                                                    | linha a linha (`preg_split` + `str_getcsv`); o `max_execution_time` derruba só o pedido |
| Linhas de dados por importação                                          | 10 000 (`TETO_LINHAS_IMPORTACAO`, PE6)                                                                                                                                                                                                                                                                                                                                                | sem teto (o `max_execution_time` corta no meio)                                         |
| Importações ao mesmo tempo                                              | 1 por processo e 1 no banco (`GET_LOCK('unificar:enfermagem:importacao:<md5 do banco, 7>', 0)`; o banco no nome desde a junção da etapa 6b), as duas tomadas antes de ler o corpo: quem chega com outra em andamento recebe 409 com `connection: close` sem que o multipart seja lido; o arquivo aceito vai para um buffer do tamanho do teto, alocado uma vez (revisão 2, carga2-01) | sem trava                                                                               |
| Sugestões de médicos da importação                                      | gravadas depois do COMMIT (`sugerirMedicos`; revisão 2, carga2-04): a transação única não prende o médico novo até o fim                                                                                                                                                                                                                                                              | cada `INSERT` por si, sem transação                                                     |
| Relatório (acumulado)                                                   | lotes de 1 000 cirurgias, colunas mínimas                                                                                                                                                                                                                                                                                                                                             | `SELECT *` de todas                                                                     |
| Cálculos ao mesmo tempo (painel, lista com filtro calculado, relatório) | 2 por processo, 30 na fila, 30 s de espera (`CALCULOS_SIMULTANEOS`, `CALCULOS_NA_FILA`, `CALCULOS_ESPERA_MS`, XE20, etapa Integrar); antes deles, 1 por pessoa e 2 esperando a vez dela (`CALCULOS_POR_PESSOA_NA_FILA`); quem fecha a conexão na espera sai sem calcular (revisão 1, carga1-03)                                                                                       | um processo do PHP-FPM por pedido, cada um com o seu `memory_limit`                     |
| Painel                                                                  | a janela percorrida em lotes de 1 000 cirurgias por id, guardando só contadores e os primeiros itens de cada lista (revisão 1, carga1-07)                                                                                                                                                                                                                                             | todas as cirurgias e tentativas na memória do pedido                                    |
| Tentativas na ficha                                                     | as 200 mais recentes (`TENTATIVAS_NA_FICHA`) e o total (revisão 1, carga1-02, XE22); status e alerta com um agregado das tentativas, uma linha por cirurgia, também no painel, na lista e no relatório (revisão 2, carga2-03; o agrupamento da revisão 1 tinha uma linha por combinação distinta); as três consultas da ficha em sequência, numa conexão                              | todas (o `memory_limit` derruba só o pedido)                                            |
| Nomes nas opções e nas Listas                                           | 2 000 por lista (`TETO_NOMES_POR_RESPOSTA`), cortados no banco, com o aviso do corte, e uma leitura por vez para todos os pedidos (revisão 2, seg2-01, XE23)                                                                                                                                                                                                                          | todos, a cada abertura (o `memory_limit` derruba só o pedido)                           |
| Textos recebidos                                                        | barreira no contrato; o servidor corta como o PHP (EF57, EF49, EF50, EF52)                                                                                                                                                                                                                                                                                                            | `mb_substr` no tamanho da coluna                                                        |

### 3.6 Onde mora o código

- `packages/shared/src/enfermagem/` — contratos, catálogo e mensagens (§9).
- `packages/db/src/schema/enfermagem.ts` — `enf_procedimentos`,
  `enf_medicos`, `enf_cirurgias`, `enf_tentativas` (§10).
- `apps/api/src/modulos/enfermagem/` — `modulo.ts` (o `defineModule`),
  `rotas.ts`, `regras.ts`, `consultas.ts`, `importacao.ts`,
  `enderecosAntigos.ts`, `auditoria.ts`.
- `apps/web/src/paginas/enfermagem/` — as telas de §3.2.

---

## 4. Padrões a confirmar pelo dono

Nenhuma decisão da §10 do plano é específica desta etapa. Os padrões abaixo
são escolhas do porte, cada uma num lugar só para trocar.

| #   | Padrão adotado                                                                                                                                                                                                                                    | Onde trocar                                  | Alternativas                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------ |
| PE1 | **Janela de vigilância de 180 dias** no painel e na lista padrão: só cirurgias com data a partir de hoje − 180 dias (sem limite para o futuro). A lista tem "Todas as datas" e o filtro de mês para ver as antigas; o painel diz qual é a janela. | `JANELA_VIGILANCIA_DIAS`                     | 120 ou 365 dias; sem janela (como o PHP)                           |
| PE2 | **Auditoria só das ações** (gravar, excluir, importar, listas), com ids e nomes de campos. Abrir a ficha, o painel, a lista ou o relatório não audita, como no PHP.                                                                               | `AUDITAR_LEITURA_DA_FICHA = false`           | auditar a abertura da ficha (`enf.cirurgia_ver`, só o id)          |
| PE3 | **Exclusão com segunda confirmação**: o diálogo diz quantas ligações serão apagadas e pede para digitar EXCLUIR; a API recusa sem `confirmacao: 'EXCLUIR'`.                                                                                       | `CONFIRMACAO_EXCLUSAO`                       | só o diálogo, sem digitar; exclusão só pela CCIH (`ccih.classify`) |
| PE4 | **Busca, procedimento e médico só na memória da tela**: não vão para a URL nem para o armazenamento do navegador; recarregar ou sair do módulo limpa.                                                                                             | `apps/web/src/paginas/enfermagem/filtros.ts` | `sessionStorage` da aba (some ao fechar a aba)                     |
| PE5 | **Título da ficha sem o nome do paciente**: "Ficha da cirurgia" na aba e no histórico do navegador (o nome continua no cabeçalho da tela).                                                                                                        | `TITULO_FICHA`                               | o nome, como o PHP                                                 |
| PE6 | **Importação tudo ou nada, até 10 000 linhas, uma por vez**: qualquer erro de banco desfaz a importação inteira; acima do teto, recusa antes de gravar.                                                                                           | `TETO_LINHAS_IMPORTACAO`                     | gravar o que der, como o PHP                                       |
| PE7 | **Teto de 20 000 cirurgias por consulta** com filtro de status, alerta ou retorno: acima, a lista pede para escolher a janela ou o mês.                                                                                                           | `TETO_CIRURGIAS_POR_CONSULTA`                | outro número                                                       |
| PE8 | **Data da cirurgia ilegível** (só por SQL manual: `0000-00-00`): datas derivadas vazias, status "Ligar", retornos "vencido", e a ficha avisa "Data da cirurgia inválida — corrija em Editar." (D7).                                               | `regras.ts` (`derivar`)                      | —                                                                  |
| PE9 | **C14 sem mudança**: "Ligar a partir de", "Vigiar até" e os retornos continuam `data + N` (a cirurgia é o dia 0); o prazo continua decidido pela prótese.                                                                                         | `regras.ts` (`derivar`)                      | `data + N − 1` (dia 1 = cirurgia, NHSN), depois da decisão da CCIH |

---

## 5. Divergências deliberadas

Cada uma tem teste que a prova (§7); no diferencial, a divergência é
asserida dos dois lados (o PHP faz X, o app faz Y).

| #    | O quê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Por quê                                                                                                                                                                                                                                                                                 | Teste                                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| XE1  | **Auditoria só com ids.** Ações (módulo `enfermagem`, entidade = tabela): `enf.cirurgia_criar`, `enf.cirurgia_editar` (detalhes: os nomes dos campos que mudaram, sem valores), `enf.cirurgia_excluir` (detalhes: quantas tentativas saíram), `enf.tentativa_registrar` (entidade `enf_tentativas`; detalhes: `cirurgia_id` e `fase`), `enf.questionario_salvar`, `enf.retorno_registrar` (detalhes: `fase`), `enf.avaliacao_salvar`, `enf.importacao` (detalhes: contagens), `enf.procedimento_salvar`/`_alternar`/`_remover`, `enf.medico_salvar`/`_alternar`/`_remover` (só o id). Nunca nome, celular, e-mail, procedimento, médico, resultado da ligação, resposta, classificação ou data clínica. | PHP sem auditoria (plano, risco); LGPD (dado de saúde)                                                                                                                                                                                                                                  | integração: cada ação grava uma linha; nenhum `details` contém os textos semeados (nome, celular, procedimento, resultado)              |
| XE2  | **Janela de vigilância** (PE1) no painel e na lista padrão; os cartões e a lista usam a mesma janela, então o número do cartão é o da lista.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | o PHP carrega todas as cirurgias e tentativas a cada abertura (plano, risco)                                                                                                                                                                                                            | integração e diferencial: cirurgia fora da janela some do painel e volta com "Todas as datas"; contagens iguais ao PHP dentro da janela |
| XE3  | **Busca por nome fora da URL**: a lista é um POST com o filtro no corpo; a URL da tela leva só filtros sem texto livre; o tradutor descarta `q`, `proc` e `medico` dos endereços antigos.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | o Nginx e o Node não podem gravar a query string; histórico do navegador (plano, risco)                                                                                                                                                                                                 | e2e: depois de buscar, `page.url()` não tem o termo e o pedido é POST; unidade do tradutor                                              |
| XE4  | **Exclusão com segunda confirmação** (PE3).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | o `confirm()` do PHP apaga cirurgia e histórico num clique (plano, risco)                                                                                                                                                                                                               | integração: DELETE sem `confirmacao` → 422 e nada apagado; e2e do diálogo                                                               |
| XE5  | **Título "Ficha da cirurgia"** (PE5), sem o nome do paciente.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | o `<title>` do PHP põe o nome no histórico e na aba de computador compartilhado (PDE9)                                                                                                                                                                                                  | e2e: `document.title` sem o nome                                                                                                        |
| XE6  | **Nada guardado no navegador**: `Cache-Control: no-store` em toda resposta do módulo; o service worker não guarda `/api/enfermagem`; filtros de texto só em memória; consultas limpas no logout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | dado de saúde em computador compartilhado                                                                                                                                                                                                                                               | integração (cabeçalho); e2e (Cache Storage sem o módulo; logout e outra conta não veem a busca anterior)                                |
| XE7  | **Só as colunas de cada tela** (§3.4); lista sem filtro calculado paginada no banco; com filtro calculado, teto de PE7; relatório em lotes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | regra dos portes (§20 de Documentos): o `SELECT *` de todas as linhas derruba o processo                                                                                                                                                                                                | integração: consulta acima do teto → 422 com a mensagem; medição na etapa Integrar                                                      |
| XE8  | **Importação tudo ou nada, com teto de linhas e uma por vez** (PE6). A vaga do processo e a trava do banco são tomadas antes de ler o corpo (revisão 2, carga2-01), e as sugestões de médicos são gravadas depois do COMMIT (carga2-04): o cadastro com o mesmo médico novo não espera a importação.                                                                                                                                                                                                                                                                                                                                                                                                    | PDE4: o PHP grava metade e para sem relatório quando o tempo ou o banco falha                                                                                                                                                                                                           | integração: falha forçada no meio → nada gravado; 10 001 linhas → 422; duas ao mesmo tempo → 409; carga "carga2-01"; R "carga2-04"      |
| XE9  | **Leitura do CSV corrigida**: cabeçalho normalizado com Unicode ("MÉDICO" vale `medico`, "COLOCOU PRÓTESE" vale `colocouprotese`); o apelido "COLOCOU PROTESE (SIM OU NAO)" vale; campo entre aspas com quebra de linha não parte a linha (RFC 4180, e N continua sendo a linha onde o registro começa).                                                                                                                                                                                                                                                                                                                                                                                                | PDE1, PDE2, PDE3                                                                                                                                                                                                                                                                        | diferencial: os mesmos arquivos nos dois lados; esses três casos asseridos como divergência                                             |
| XE10 | **Datas só AAAA-MM-DD de calendário** (D3–D5, D7 no porte): `somarDias` recusa data inválida (`null`); data da cirurgia ilegível segue PE8. D8 (sinal) já está no PHP e no `excecoes.json`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | D7: devolver a entrada deixaria a cirurgia "aguardando" para sempre                                                                                                                                                                                                                     | golden: as 17 divergências só do app (§7.1)                                                                                             |
| XE11 | **C5**: a função de indicadores recusa mês fora de 1–12; a rota corrige como a tela (EF75), sem 422.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | "corrigir só no TS" (análise, C5)                                                                                                                                                                                                                                                       | golden: `enf_indicadores/2027-13` (os dois recusam) e os 6 `2027-00@*` (divergência só do app)                                          |
| XE12 | **Texto "0" grava "0"** (observação, observações, responsável, celular), em vez de NULL.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | PDE5 (perda silenciosa)                                                                                                                                                                                                                                                                 | diferencial: o mesmo gesto com "0" asserido como divergência                                                                            |
| XE13 | **Cartão "Retornos vencidos" e "Ver todas" com filtros que batem**: a lista ganha `retorno=vencido` e `status=fila` (ligar + em andamento).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | PDE6 (o número do cartão não é o da lista)                                                                                                                                                                                                                                              | integração: contagem do cartão = total da lista filtrada                                                                                |
| XE14 | **Ano do filtro de mês fora de 2000–9999 ignora o filtro** (o PHP ignora só abaixo de 2000).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | PDE7                                                                                                                                                                                                                                                                                    | integração e diferencial (ano 99999)                                                                                                    |
| XE15 | **Modelo CSV com e-mail no domínio reservado `example.com`**; o resto do arquivo é igual byte a byte.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | o modelo do PHP usa um domínio comum, registrável (`exemplo.com`)                                                                                                                                                                                                                       | diferencial: bytes iguais fora do e-mail                                                                                                |
| XE16 | **Mensagens só na resposta**: as mensagens de validação (que repetem a data digitada ou a data da cirurgia) vão no 422 para quem pediu e nunca no log; o log do Node leva só rota, método e código (o `logSeguro` já tira a query e o corpo).                                                                                                                                                                                                                                                                                                                                                                                                                                                           | LGPD                                                                                                                                                                                                                                                                                    | integração: log capturado sem os textos semeados                                                                                        |
| XE17 | **Tentativa `d60`/`d90` em cirurgia sem prótese** é recusada com a mensagem do retorno (EF51).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | PDE13 (o PHP aceita pela tentativa o que recusa pelo retorno)                                                                                                                                                                                                                           | diferencial: POST forjado nos dois lados                                                                                                |
| XE18 | **Ordem 403/404 na ficha**: a permissão da ação é conferida antes de procurar a cirurgia (o contexto confere antes do corpo); no PHP, cirurgia inexistente dá 404 mesmo sem a permissão da ação. Antes dela, como no PHP, as ações da ficha conferem `ccih.view` (revisão 1, seg1-02): sem ela, 403 também para id inexistente, dos dois lados.                                                                                                                                                                                                                                                                                                                                                         | padrão do app (negar antes de ler)                                                                                                                                                                                                                                                      | integração                                                                                                                              |
| XE19 | **Formulário com erro mantém o digitado** (o PHP redireciona e perde, EF58).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | SPA; nenhum dado muda                                                                                                                                                                                                                                                                   | e2e                                                                                                                                     |
| XE20 | **Vagas dos cálculos** (etapa Integrar, §15.6): o painel, a lista com filtro calculado e o relatório rodam no máximo 2 por processo do Node; os outros esperam na fila (até 30 pedidos, 30 s cada) e, sem vaga, recebem 503 "Há muitas consultas da Busca Fonada em andamento. Tente de novo em alguns segundos." com `Retry-After: 5`. O resto do módulo não espera. Antes da fila do processo, cada pessoa tem 1 cálculo por vez e até 2 esperando a vez dela; quem fecha a conexão na espera sai sem calcular (revisão 1, carga1-03).                                                                                                                                                                | o Node é um processo só, com 512 MB de heap para todos os módulos; sem teto, 10 painéis e 10 relatórios juntos passaram dos 512 MB de heap (602 MB na medição) e o RSS subiu 433 MB; com 2 vagas, 204 MB, no mesmo tempo total (no PHP, cada pedido é um processo com o próprio limite) | integração (`enfermagem-rotas.test.ts`, "XE20"); medição (§15.6)                                                                        |
| XE21 | **Percentual nas metades exatas com o decimal certo** (23 de 80 = 28,75% → "28,8%"): `percentualBr` arredonda como o `number_format` do PHP 8.3; o PHP 8.4 da produção mostra "28,7%" (PDE16). Vale para os três percentuais do relatório (vigilância realizada, taxa de ISC, taxa de ISC com prótese).                                                                                                                                                                                                                                                                                                                                                                                                 | o valor do app é o decimal certo, a mesma escolha de `docs/correcoes-php84.md` §3 para os painéis; nas metades exatas, o indicador ANVISA de um mês muda 0,1 ponto na virada (revisão 1, fid1-01)                                                                                       | diferencial: "XE21 (fid1-01)", asserido conforme a versão do `PHP_BIN`                                                                  |
| XE22 | **Ficha com as 200 ligações mais recentes** (`TENTATIVAS_NA_FICHA`) e o total ("Mostrando as 200 ligações mais recentes de N."); status, alerta e a contagem do diálogo da exclusão continuam com todas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | o PHP lista todas: com centenas de milhares de tentativas numa cirurgia, a página estoura o `memory_limit` e derruba só o pedido; no Node, seis aberturas ao mesmo tempo derrubavam o processo de todos os módulos (revisão 1, carga1-02)                                               | integração "carga1-02"; e2e "carga1-02"                                                                                                 |
| XE23 | **Opções e Listas com até 2 000 nomes por lista** (`TETO_NOMES_POR_RESPOSTA`): `/opcoes` manda até 2 000 procedimentos ativos e 2 000 sugestões de médicos, `/listas` os primeiros 2 000 de cada lista (ordem, nome) e os totais, cortados no banco e lidos uma vez para todos os pedidos que chegam juntos. Com os médicos cortados, o filtro de médico da lista vira campo de texto com sugestões (a comparação continua a do menu), o cadastro avisa que as sugestões mostram os primeiros 2 000 (o nome é livre) e as Listas dizem quantos há e quantos aparecem.                                                                                                                                   | o PHP lista todos a cada abertura; a importação aceita médico novo a cada linha (EF22), e com 100 000 nomes longos 32 aberturas do cadastro derrubavam por falta de memória o processo do Node, de todos os módulos (no PHP, só o pedido) (revisão 2, seg2-01)                          | integração "seg2-01" (`enfermagem-carga.test.ts`)                                                                                       |

---

## 6. Defeitos do PHP achados

Nenhum é urgente de segurança, perda de dado em produção ou LGPD grave; dois
tocam a LGPD de leve (PDE9 e a busca na URL, já conhecida do plano) e ficam
para o orquestrador decidir.

- **PDE1 — Cabeçalho do CSV com maiúscula acentuada não é reconhecido.**
  `importar.php:28-33` usa `strtolower` (só ASCII no PHP 8) antes do mapa de
  acentos minúsculos. Reprodução (8.3 e 8.4): "MÉDICO" → `mdico`, "COLOCOU
  PRÓTESE" → `colocouprtese`. Uma planilha com "MÉDICO" no cabeçalho tem
  todas as linhas puladas por "faltam dados obrigatórios"; com "COLOCOU
  PRÓTESE", a prótese só vem do procedimento. **Corrigido no app** (XE9).
- **PDE2 — Apelidos mortos.** `colocouprotesesimou nao` (com espaço) e
  `e-mail` (com hífen) nunca casam: a normalização tira espaços e hífens
  (`importar.php:109-110`). "COLOCOU PROTESE (SIM OU NAO)" vira
  `colocouprotesesimounao`. **Corrigido no app** (XE9).
- **PDE3 — CSV lido por linha física.** `preg_split` antes do `str_getcsv`
  (`importar.php:71, 97`): um campo entre aspas com quebra de linha parte o
  registro em dois (o primeiro sem colunas, o segundo deslocado).
  **Corrigido no app** (XE9).
- **PDE4 — Importação sem transação nem teto.** Cada linha faz SELECT,
  INSERT e INSERT IGNORE (`importar.php:95-149`); um arquivo de 5 MB tem
  dezenas de milhares de linhas, e o `max_execution_time` (ou um erro de
  banco) corta no meio: metade gravada, nenhum relatório, e reenviar pula as
  já gravadas sem dizer quais. **Corrigido no app** (XE8).
- **PDE5 — Texto "0" vira NULL.** `mb_substr(...) ?: null` (`paciente.php:98,
157, 234`; `editar.php:61, 68`; `importar.php:145`): uma observação "0", um
  responsável "0" ou um celular "0" somem. **Corrigido no app** (XE12).
- **PDE6 — Cartão e lista não batem.** "Retornos vencidos" leva a
  `protese=1` (todas as cirurgias com prótese, `painel.php:38`); "Ver todas"
  da fila leva a `status=ligar`, mas a fila inclui "em andamento"
  (`painel.php:75, 94`); o número do cabeçalho da fila conta só os "ligar"
  (`painel.php:73`). **Corrigido no app** (XE13); o número do cabeçalho
  passa a ser o da fila.
- **PDE7 — Ano acima de 9999 no filtro de mês.** `strtotime('99999-01-01')`
  devolve 2009-01-01: o período sai `99999-01-01` a `2009-01-31` e a lista
  vem vazia (`pacientes.php:34-38`; só pela URL, o campo limita o ano).
  **Corrigido no app** (XE14).
- **PDE8 — Retorno de 60/90 antecipado sobrescreve um já realizado.** O
  questionário recusa uma data antes do marco quando o contato já foi feito
  (`paciente.php:128-151`, C10), mas o retorno de 60/90 não
  (`paciente.php:202-207`): um retorno registrado com data anterior ao marco
  troca a data e o resultado do retorno realizado, que volta a "vencido" (a
  tentativa antiga fica no histórico). Reprodução: prótese há 95 dias,
  retorno de 60 com "ATENDEU" no dia 62, depois outro com "ATENDEU" no dia
  40 → o selo passa de "Realizado" a "Vencido — ligar". **Muda regra
  (estender a guarda do C10 aos retornos): o app mantém o PHP e fica para o
  dono** (a análise já registrava a lacuna no C10, "Fica de fora").
- **PDE9 — Nome do paciente no título da página.** `paciente.php:558`: o
  nome vai para a aba e para o histórico do navegador (computador
  compartilhado do posto de enfermagem). **LGPD leve, no PHP em produção;
  não corrigido no PHP** (o orquestrador decide); corrigido no app (XE5).
- **PDE10 — Sugestões de médico repetidas por caixa.** `lib.php:478-490`
  junta os nomes com comparação exata, mas o banco compara sem caixa:
  "Dr. Fulano" (de uma cirurgia) e "DR. FULANO" (da lista) aparecem os dois
  nas sugestões e no filtro, e qualquer um deles filtra os dois. Cosmético;
  **o app mantém** (paridade da lista de sugestões).
- **PDE11 — "Avisar CCIH" para sempre.** O alerta vermelho não sai depois da
  avaliação da CCIH (`painel.php:25`): um caso já classificado continua no
  painel. **Regra: o app mantém** (com a janela de PE1, a lista para de
  crescer); para o dono decidir se a classificação tira o caso do painel.
- **PDE12 — Sem "não localizado" nos retornos de 60/90.** Depois de várias
  ligações sem resposta, o retorno fica "Vencido — ligar" para sempre
  (registrado na análise, C7, "Furos"). **Regra: o app mantém.**
- **PDE13 — Tentativa de 60/90 dias aceita em cirurgia sem prótese.**
  `paciente.php:77` aceita a fase `d60`/`d90` de um POST forjado sem
  conferir a prótese, que o formulário do retorno recusa
  (`paciente.php:189-192`). **Corrigido no app** (XE17).
- **PDE14 — Importação de arquivo vazio (ou com a primeira linha em branco)
  responde 500.** Achado na etapa API. `importar.php:73-80`: com o arquivo
  vazio, `$linhas[0]` é `''` e o `str_getcsv('')` devolve `[null]`; o
  `$norm(null)` sob `declare(strict_types=1)` lança `TypeError` e a pessoa vê
  a página de erro do servidor, sem mensagem. Reprodução (8.3): logado com
  `ccih.import`, enviar em "Importar cirurgias" um `.csv` de 0 byte, ou um
  que comece com uma linha em branco seguida de dados → HTTP 500, nada
  gravado. Sem perda de dado nem LGPD. **Corrigido no app** (a leitura trata
  o cabeçalho vazio como sem colunas: "Importação concluída: 0
  cadastrada(s), …", aviso de erro, nada gravado); asserido dos dois lados no
  diferencial (`enfermagem-fluxos.test.ts`, "PDE14").
- **PDE15 — A lista de pacientes para de abrir com uns 30 mil cirurgias.**
  Achado na medição da etapa Integrar (§15.6). `pacientes.php` (e o painel)
  lê todas as cirurgias e todas as tentativas a cada abertura e deriva o
  status de cada uma na memória do pedido, mesmo para mostrar 25 linhas.
  Com os limites da produção (`memory_limit = 256M`,
  `deploy/vps/php-fpm/unificar.conf`), o pico do pedido foi 223 MB com
  25 000 cirurgias e 100 000 tentativas; com 30 000 e 120 000, "Pacientes"
  (primeira e última página, sem filtro) responde **HTTP 500** ("Allowed
  memory size … exhausted", pico de 252 MB). O painel chega a 208 MB e o
  relatório a 172 MB com 30 000. Reprodução: `enfermagem-medicoes.test.ts`
  com `MEDIR_ENF_CIRURGIAS=30000 MEDIR_ENF_TENTATIVAS=120000` (§15.6). Sem
  perda de dado nem LGPD: a página não abre, nada é gravado. Quanto falta
  na produção: `SELECT COUNT(*) FROM enf_cirurgias` (somente leitura).
  **Corrigido no app** desde a etapa API: a lista sem filtro calculado
  pagina no banco (XE7), a janela de vigilância limita painel e lista
  padrão (XE2), o teto de PE7 recusa antes de ler e as vagas de XE20 limitam
  os cálculos ao mesmo tempo. O PHP fica como está (fora de `webapp/` é
  leitura nesta etapa); se a base da produção estiver perto disso, a saída
  rápida no PHP é o `memory_limit` do pool, para o dono decidir.
- **PDE16 — O percentual do relatório perde a metade exata no PHP 8.4.**
  Achado na revisão 1 (fid1-01). `enf_pct` (`lib.php:645-648`) faz
  `number_format($v * 100, 1, ',', '.')` sobre a fração já dividida
  (`lib.php:612-614`); o `number_format` do 8.3 pré-arredonda em 15
  algarismos e dá o decimal certo, o do 8.4 (o da produção) não: 23 de 80
  (28,75%) aparece "28,7%", 41 de 80 "51,2%", 29 de 400 "7,2%". Reprodução
  (8.4): 80 cirurgias num mês, 23 com o contato dos 30 dias e ISC; o
  "Relatório" do mês mostra "% de vigilância pós-alta realizada (indicador
  ANVISA)" e "Taxa de ISC (%)" com 28,7%; no 8.3, 28,8%. Numa varredura das
  frações n/d com d ≤ 400, 23 diferem no 8.4 e nenhuma no 8.3. Sem perda de
  dado nem LGPD: um décimo a menos no indicador mostrado. **Corrigido no
  app** (XE21; o diferencial "XE21 (fid1-01)" assere a diferença conforme a
  versão). A correção do lado do PHP (`number_format(round($v * 100, 9), 1,
',', '.')`, como nos painéis de `docs/correcoes-php84.md` §3) fica para o
  orquestrador decidir.
- **Já conhecido do plano (§3.6, riscos), lembrado aqui:** a busca por nome
  vai na URL (`pacientes.php:83-89`, formulário GET): no VPS o Nginx grava o
  access log sem a query string (`deploy/vps/nginx/unificar.conf:89`), mas o
  termo fica no histórico do navegador; e nenhuma ação audita. Os dois saem
  no app (XE3, XE1).
- **C14 em aberto** (registrado, não é defeito ainda): a contagem do dia 1
  fica `data + N` até a CCIH decidir (PE9).
- **Revisão, rodada 2:** nenhum defeito novo do PHP. Os dois achados de
  fidelidade (fid2-01, fid2-02) eram do app, que agora faz o que o PHP faz
  (§17). Fica uma nota para a etapa do núcleo, sem relação com o PHP: o
  tradutor de endereços antigos do núcleo baixa `a`, `m` e `slug` com
  `toLowerCase()`, o mesmo padrão de fid2-02 (§17.4).

---

## 7. Testes

### 7.1 Goldens da caracterização (obrigatórios antes do D)

Um teste do Vitest (`apps/api/test/diferencial/enfermagem-golden.test.ts`)
lê `tests/caracterizacao/golden/enf_alerta.json` e `golden/enfermagem.json`,
aplica `tests/caracterizacao/excecoes.json` e compara caso a caso com as
funções de `regras.ts`, com o comparador do README da caracterização
(`[]` ≡ `{}`, número por valor, `avisos` ignorados, exceção = "recusou a
entrada"):

- **`enf_alerta`**: os 17.514 casos (17.496 combinações + 14 fora do domínio
  - 4 de chaves ausentes), com as 55 saídas de `excecoes.json` (C1). Nenhum
    depende de hoje.
- **`enfermagem`**: os 387 casos. A fixture `enf_base` é gravada num banco de
  teste (`unificar_enf5_*`, numa transação desfeita no fim de cada data), e
  `hoje` vem do caso (ou de uma das seis datas de referência) como parâmetro
  das funções — sem relógio falso. As 119 saídas de `excecoes.json` (C4, C6,
  C10, C11, D8) valem.
- **Adaptação** entre o golden (a linha do PHP com `_ligar_a_partir`,
  `_status`...) e o app: data derivada `null` ↔ `''`; as chaves de
  `ContagemIndicadores` são as do PHP (§9), sem tradução.
- **Divergências só do app** (17, em
  `apps/api/test/diferencial/enfermagem-divergencias.ts`, cada uma com o
  motivo e o XE): `enf_add_dias/{30,60,90,0,-1}/abc` e
  `enf_add_dias/{30,60,90,0,-1}/2027-02-30` (10, XE10: o app devolve
  "sem data"); `enf_status/data_texto` ("aguardando" → "ligar", XE10/PE8); os
  6 `enf_indicadores/2027-00@*` (XE11). Ficam no `webapp/` porque o porte não
  edita `tests/` (fora de `webapp/`); levá-las ao `excecoes.json` como
  `mudanca_de_regra` sem `saida_esperada` é passo do fechamento, com o aval
  do orquestrador.
- **Casos novos** que o golden não tem e o porte acrescenta como teste de
  unidade: retorno de 60 com "NÃO ATENDEU" (C7), óbito só no retorno de 90,
  `enf.resultados_encerram` vazio, com item ignorado e com `nao_atendeu`;
  data da cirurgia `0000-00-00` (PE8).

### 7.2 Diferenciais contra o PHP vivo

Como em Documentos: o `ServidorPhp` (porta da etapa em `ENF_PHP_PORTA`, ou uma livre) e o `ClientePhp`
logam no PHP com as mesmas contas; cada caso faz o **mesmo gesto** nos dois
lados, sobre linhas iguais criadas nos dois (ou numa cópia do mesmo banco), e
compara as linhas gravadas (`enf_cirurgias`, `enf_tentativas`,
`enf_procedimentos`, `enf_medicos`, menos ids e carimbos de hora) e a
mensagem (o `Flash` do PHP × o `mensagem` da API). As datas são relativas a
hoje, nos dois lados no mesmo dia. Sem interoperação (nenhum teste "um lado
grava, o outro abre"; plano, §6 item 10).

1. **Contratos e cadastro**: válidos; datas `0026-12-01`, `20261-12-01`,
   `2027-02-30`, `01/02/2027`, vazia, ano `AAAA+2`; campos vazios em todas as
   combinações (mensagens juntadas na mesma ordem); e-mail inválido; nome de
   201 caracteres (cortado); celular com máscara; prótese marcada e não;
   médico novo e o mesmo com outra caixa (EF60).
2. **Ficha**: tentativa com cada resultado (sucesso recusado nas três fases,
   XE17 para `d60`/`d90` sem prótese), observação de 501 caracteres e "0"
   (XE12); questionário completo, parcial com EF9 ligado e desligado,
   antecipado, antecipado com contato realizado, data futura, cirurgia
   futura com data vazia; retornos sem prótese, com sucesso, sem sucesso,
   óbito, antecipado (e PDE8 asserido igual nos dois); avaliação; exclusão
   (cascata). Depois de cada gesto, a ficha dos dois lados mostra o mesmo
   status, alerta, selos dos retornos e tentativas.
3. **Lista**: os mesmos filtros (busca com `%`, `_` e acento, prótese,
   procedimento, médico, mês, status, alerta, página além do fim) → os mesmos
   ids na mesma ordem e o mesmo total, com "Todas as datas" no app (o PHP não
   tem janela); e o caso da janela (XE2) asserido.
4. **Painel**: banco com cirurgias só dentro da janela → os mesmos números e
   as mesmas listas (ordem da fila, 30 primeiros, 10 vermelhos, 10 retornos);
   uma cirurgia fora da janela asserida como XE2; os links dos cartões
   (XE13).
5. **Relatório**: vários meses e o acumulado, com `enf.resultados_encerram`
   ausente, vazio, com item inválido e com `faleceu` fora; os números, os
   percentuais formatados, o rótulo de EF8 e o aviso dos ignorados iguais
   (tabela do PHP lida do HTML); mês e ano inválidos na URL (EF75).
6. **Importação**: os mesmos arquivos — vírgula e ponto e vírgula, BOM,
   Windows-1252, datas nos formatos aceitos e recusados, linhas em branco,
   16 erros (só 15 mensagens), repetidas (no banco e no próprio arquivo, com
   outra caixa), procedimento com prótese padrão, prótese "x"/"S"/"yes" →
   mesmas linhas, contagens e mensagens; os casos de XE9 asseridos como
   divergência.
7. **Modelo**: bytes iguais fora do e-mail (XE15).
8. **Listas**: adicionar (inclusive nome repetido com outra caixa e vazio),
   alternar, remover (inclusive id inexistente), nos dois lados.
9. **Menu**: o closure do PHP × o `defineModule`, para cada preset (o padrão
   do diferencial de menu).

### 7.3 Integração (API, sem PHP)

- Matriz de permissões por rota (sem acesso ao módulo, só `view`,
  operador, CCIH, só `import`, só `config`, só `export`, admin global, módulo
  desativado), CSRF, 404 e a ordem de XE18.
- `Cache-Control: no-store` em todas as respostas (XE6).
- Auditoria (XE1): uma linha por ação, com a ação, a entidade, o id e só os
  detalhes previstos; nenhum `details` com os textos semeados.
- Log (XE16): o log capturado de cada rota não tem nome, celular, e-mail,
  procedimento, médico, resultado, nem a busca do POST.
- Tetos (§3.5): lista acima de PE7 → 422; arquivo de 5 MiB + 1 → 413; 10 001
  linhas → 422 sem gravar; duas importações → 409; falha de banco forçada no
  meio → nada gravado (XE8).
- Exclusão sem confirmação → 422; com confirmação → cirurgia e tentativas
  apagadas, auditoria com a contagem.
- Tradutor (EF85): cada padrão antigo vai ao destino certo; `q`, `proc` e
  `medico` nunca aparecem no destino; nenhum destino sai do domínio.

### 7.4 E2E (Playwright, build de produção, `--workers=2`)

Os casos ENF-01 a ENF-32 de `docs/roteiro-de-testes/enfermagem.md`
reescritos para o app (mesmos códigos), com contas do e2e (operador, CCIH,
visualizador, sem acesso) e pacientes fictícios semeados por um apoio
(`e2e/apoio/enfermagem.ts`, datas relativas como o `scripts/ambiente-testes.php`),
apagados no fim. Mais: busca fora da URL (XE3); título sem nome (XE5);
segunda confirmação (XE4); duplo clique em "Registrar tentativa" grava uma
só; rede cortada numa gravação (nada duplicado, o digitado fica); logout e
outra conta no mesmo navegador sem a busca anterior; Cache Storage sem
`/api/enfermagem`; impressão do relatório (só com `export`); celular (o
ENF-32, discador por `tel:` sem completar a ligação). As revisões
acrescentaram `enfermagem-revisao1.spec.ts` (§16.3) e
`enfermagem-revisao2.spec.ts` (§17.3).

### 7.5 O que fica para as etapas seguintes

- Na etapa Integrar (feito, §15): rodar o ENF-01..ENF-32 do app no banco do
  `scripts/ambiente-testes.php` (§15.3); medir painel, lista e relatório com
  25 mil cirurgias e 100 mil tentativas (fictícias) contra o PHP (§15.6).
- No fechamento: os casos do roteiro reescritos em
  `docs/roteiro-de-testes/enfermagem.md` (plano, §7.3); os padrões de EF85 no
  tradutor (já nesta etapa) e na lista do §7.5 do plano; as colunas de §8 no
  levantamento único de privilégios (etapa 11).

---

## 8. Colunas que o módulo lê e grava

Para o levantamento único de privilégios da etapa 11 (plano, §6 item 24).
Nenhuma tabela nova; nenhuma alteração de tabela legada. Desde a revisão 1
(carga1-04/05), as quatro tabelas `enf_*` têm em
`deploy/vps/mariadb/webapp-privilegios.txt` os privilégios por coluna desta
tabela (antes, `-`), levantados pelo próprio MariaDB:
`usuario-do-banco.test.ts` roda todos os gestos do módulo com o usuário
restrito e confere que reescrever quem gravou e apagar tentativa por fora da
cascata são recusados; o e2e com o usuário de produção (`E2E_API_DB_USER`, o
`webapp-testar` do ensaio local) passa na Enfermagem. Duas exigências do
MariaDB entram na lista: o INSERT do Drizzle cita todas as colunas da tabela
(com DEFAULT nas que não recebem valor), então o INSERT vai em todas; e o
`INSERT … ON DUPLICATE KEY UPDATE` dos procedimentos exige UPDATE em todas as
colunas do INSERT, inclusive `nome`, e SELECT nas que o UPDATE lê por
`VALUES()` (`prazo_padrao`, que nenhuma tela mostra).

| Tabela              | Lê                                                                                                                                                                                                                                                                                                                                                                                                     | Grava                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enf_cirurgias`     | todas as colunas menos `created_by`, `created_at` e `updated_at` (a ficha); painel e lista: `id`, `data_cirurgia`, `paciente`, `medico`, `procedimento`, `celular`, `protese`, `prazo_dias`, `contato_data`, as sete respostas e `contato60_*`/`contato90_*`; relatório: sem `paciente`, `medico`, `celular`, `email`, `procedimento`, `observacoes`, `responsavel_ccih`; sugestões: `DISTINCT medico` | `INSERT` em todas as colunas (o Drizzle as cita; recebem valor `data_cirurgia`, `medico`, `paciente`, `celular`, `email`, `procedimento`, `protese`, `prazo_dias`, `created_by`); `UPDATE` das que a tela grava (as do cadastro menos `created_by`, `contato_data`, `contato_resultado`, as sete respostas, `observacoes`, `contato60_*`, `contato90_*`, `classificacao`, `data_diagnostico`, `notificado`, `responsavel_ccih`), nunca `id` nem quem/quando gravou; `DELETE` |
| `enf_tentativas`    | `id`, `cirurgia_id`, `fase`, `data`, `resultado`, `sucesso`, `observacao`                                                                                                                                                                                                                                                                                                                              | `INSERT` em todas as colunas (recebem valor `cirurgia_id`, `fase`, `data`, `resultado`, `sucesso`, `observacao`, `created_by`); nem `UPDATE` nem `DELETE`: a exclusão é pela cascata da cirurgia (o MariaDB não confere privilégio na tabela filha)                                                                                                                                                                                                                          |
| `enf_procedimentos` | `id`, `nome`, `protese_padrao`, `ativo`, `ordem`; `prazo_padrao` só para o `VALUES()` do upsert                                                                                                                                                                                                                                                                                                        | `INSERT(nome, protese_padrao, prazo_padrao, ordem)` com `ON DUPLICATE KEY UPDATE` de `protese_padrao`, `prazo_padrao`, `ativo` (o MariaDB exige `UPDATE(nome, protese_padrao, prazo_padrao, ordem, ativo)`); `UPDATE(ativo)`; `DELETE`                                                                                                                                                                                                                                       |
| `enf_medicos`       | `id`, `nome`, `ativo`, `ordem`                                                                                                                                                                                                                                                                                                                                                                         | `INSERT(nome)` (IGNORE); `UPDATE(ativo)`; `DELETE`                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `settings`          | `setting_value` de `enf.resultados_encerram` e `enf.questionario_exige_todas` (leitura direta, como hoje)                                                                                                                                                                                                                                                                                              | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `audit_log`         | —                                                                                                                                                                                                                                                                                                                                                                                                      | o `INSERT` que o núcleo já tem                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `modules`           | `active` (o `exigirModuloAtivo` do núcleo)                                                                                                                                                                                                                                                                                                                                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

`users` só pela chave estrangeira de `created_by` (o app não lê nome de
quem gravou: a tela do PHP não mostra).

---

## 9. Contratos Zod

Em `packages/shared/src/enfermagem/`, exportados como o namespace
`Enfermagem` de `@unificar/shared`:

- **`catalogo.ts`** — os vocabulários de EF7 e EF10 (com rótulos e cores), os
  rótulos de EF8, as chaves e os padrões de EF8 e EF9, os prazos (EF11), os
  limites de ano (EF13), os tamanhos das colunas (o que o servidor corta), os
  tetos e os padrões de §3.5 e §4, os textos do roteiro (EF78) e as linhas
  do modelo CSV (EF64, XE15).
- **`comum.ts`** — `DataIso`, `IdCirurgia` (BIGINT), `ParamIdCirurgia`,
  `ParamIdLista`, `ParamRetorno` (60 ou 90), os enums
  (`ResultadoContato`, `FaseTentativa`, `Secrecao`, `RetornoMedico`,
  `Classificacao`, `Notificado`, `StatusVigilancia`, `Alerta`,
  `EstadoRetorno`), `MensagemResposta` e `ErroValidacaoEnfermagem`.
- **`mensagens.ts`** — os textos exatos do PHP (EF48–EF59, EF65, EF69,
  EF73, EF79–EF81) e os novos (marcados "novo").
- **`painel.ts`**, **`lista.ts`**, **`ficha.ts`**, **`formularios.ts`**,
  **`relatorio.ts`**, **`importacao.ts`**, **`listas.ts`** — os contratos de
  §3.1.

Critérios: os campos de formulário são **texto** com teto de abuso, como no
PHP (o servidor lê Sim/Não, listas, datas e cortes com a mesma semântica e
as mesmas mensagens, EF47–EF58); o filtro da lista aceita texto (valor
desconhecido → lista vazia, EF32); as respostas trazem os dados como o banco
os guarda (datas `AAAA-MM-DD`, flags 0/1/NULL) e o derivado calculado; as
chaves de `ContagemIndicadores` são as do PHP (`a_vermelho`, `c60_ok`,
`pct_vigilancia`...), para o golden comparar sem tradução.

---

## 10. Schema Drizzle

`packages/db/src/schema/enfermagem.ts`, escrito à mão a partir do
`information_schema` de um banco recém-criado (`scripts/banco-local.php
unificar_enf5_espec --recriar`, 22/12/2026) e conferido pelo
`packages/db/test/schema-confere.test.ts`: colunas, tipos, nulidade,
padrões, `auto_increment`, índices (inclusive os que o MariaDB cria para as
chaves estrangeiras, `fk_enf_cir_user` e `fk_enf_tent_user`) e as chaves
estrangeiras com as regras (`created_by` → `users.id` `ON DELETE SET NULL`;
`enf_tentativas.cirurgia_id` → `enf_cirurgias.id` `ON DELETE CASCADE`, que
usa o índice `idx_enf_tent_cir`).

- As colunas `TINYINT(1)` do módulo usam um tipo novo, **`flagNumerica`**
  (`schema/flag.ts`): o `dataType` é `boolean` (o que o teste compara com
  `tinyint(1)`), mas o valor lido é o número. O PHP compara essas colunas com
  `(int) … === 1` (EF16, EF17, EF19): um 2 gravado por SQL não é "sim"; o
  `flagPhp` do núcleo (qualquer diferente de 0 é verdadeiro) daria outro
  status e outro alerta.
- O `ON UPDATE CURRENT_TIMESTAMP` de `enf_cirurgias.updated_at` fica de fora
  de propósito, como nas outras tabelas: o app nunca grava essa coluna.
- As datas são `date(..., { mode: 'string' })` e os carimbos `datetime(...,
{ mode: 'string' })`, como o banco os devolve com `dateStrings`.

---

## 11. Dependências

Nenhuma dependência nova. A leitura do CSV (com aspas multilinha, XE9) é
código do módulo; a conversão de Windows-1252 usa o `TextDecoder` do Node (ICU
completo do Node 22), que dá o mesmo texto do `mb_convert_encoding` do PHP,
inclusive nos bytes que o Windows-1252 não define (`0x81` vira U+0081 nos
dois; conferido no 8.3 e no 8.4); a conferência UTF-8 é o `TextDecoder` com
`fatal: true`, como o `mb_check_encoding`. O multipart usa o
`@fastify/multipart` que a API já tem; o e-mail, o `emailValidoPhp` do
núcleo.

---

## 12. Pendências e encaixes para as próximas etapas

- **Para o dono:** os padrões de §4 (PE1–PE9); PDE8, PDE11 e PDE12 (regras);
  C14 (contagem do dia 1, com a CCIH e a nota técnica vigente); se o PHP em
  produção deve receber a correção de PDE9 (título) antes do D.
- **Para o orquestrador:** levar as 17 divergências só do app ao
  `tests/caracterizacao/excecoes.json` (fora de `webapp/`), se quiser o
  registro no mesmo lugar dos outros módulos.
- **Etapa API:** feita (22/12/2026); o estado de cada requisito está em
  §13.
- **Etapa Web:** feita (22/12/2026); o estado de cada tela está em §14.
- **Etapa Integrar:** feita (23/12/2026); rodada limpa, roteiro no ambiente
  de testes, medições, XE20, PDE15 e o estado final de cada requisito em §15.
- **Etapa 11:** as colunas de §8 já estão em `webapp-privilegios.txt` desde a
  revisão 1 (carga1-04/05), conferidas pelo MariaDB; no levantamento único
  elas só são reconferidas com o resto. Falta o `client_max_body_size` de 6
  MiB só em `/app/api/enfermagem/importacao` (o resto do módulo, 1 MiB): até
  lá a rota herda os 72 MB de `/app/` e quem recusa acima de 6 MiB é o Node
  (§3.5, carga1-08).
- **Anonimizador:** nenhuma tabela nova; as tabelas `enf_*` e as chaves
  `enf.*` já estão classificadas em `scripts/anonimizar-copia.php`.

---

## 13. Estado no servidor (etapa API)

A etapa API (22/12/2026) implementou todo o lado do servidor em
`apps/api/src/modulos/enfermagem/` (§3.6), com as 21 rotas de §3.1 como
especificadas, o módulo registrado em `apps/api/src/modulos/index.ts` e os
testes de §7.1 a §7.3. Nenhuma tela foi feita (o cartão "Enfermagem" já
aparece no Início e no topo para quem tem alguma chave `ccih.*`; as telas de
§3.2 são da etapa Web). Nenhuma tarefa agendada, notificação, e-mail ou
arquivo guardado (EF86): o módulo não declara `jobs`, não chama o
`notificar()` nem o serviço de arquivos, e a importação lê o envio na
memória. Um defeito novo do PHP apareceu (PDE14, §6). No núcleo, só um
teste instável apareceu e foi corrigido nesta etapa:
`integracao/nucleo-arquivos.test.ts` ("conteúdo que não bate") olhava a
pasta logo depois da resposta, mas o temporário sai no `finally` da rota,
que pode rodar depois de a resposta chegar ao `inject`; com o módulo a mais
o atraso apareceu (1 falha em 3 rodadas). O teste agora espera o estado
final; o código do núcleo não mudou.

### 13.1 Requisitos

"Feito" = implementado no servidor e coberto pelos testes indicados; "tela"
= só aparência e interação, para a etapa Web (o servidor já entrega os
dados). Testes: **G** = `apps/api/test/diferencial/enfermagem-golden.test.ts`
(os goldens `enf_alerta` e `enfermagem` com `excecoes.json`, as 17
divergências só do app e os casos novos de §7.1, inclusive a fixture
`enf_base` gravada no banco numa transação desfeita); **F** =
`apps/api/test/diferencial/enfermagem-fluxos.test.ts` (o mesmo gesto no PHP
vivo e no app, sobre linhas gêmeas, comparando as linhas gravadas e a
mensagem; harness `diferencial/php/enfermagem.php` para menu, configuração,
sugestões e percentual); **R** =
`apps/api/test/integracao/enfermagem-rotas.test.ts` (inject: matriz de
permissões, CSRF, tetos, auditoria, log, tradutor).

| EF   | No servidor                                                                                                                                                                       | Onde                                                                     | Testes                                |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------- |
| EF1  | feito: módulo desativado → 404 antes da sessão; sem a chave da rota → 403 com o texto de EF5 (a página "sem acesso ao módulo" é da tela, pelo `/me`)                              | contexto autenticado, registro do módulo                                 | R                                     |
| EF2  | feito (já no catálogo gerado)                                                                                                                                                     | `catalogo.gerado.ts`                                                     | verificar:permkeys, F (menu)          |
| EF3  | feito                                                                                                                                                                             | `modulo.ts` (`menuDaEnfermagem`)                                         | F (menu × closure), R                 |
| EF4  | rotas de §3.1; o 404 de página é da tela                                                                                                                                          | `rotas.ts`                                                               | R                                     |
| EF5  | feito                                                                                                                                                                             | `config.perm` de cada rota                                               | R (8 perfis × 21 rotas)               |
| EF6  | feito (403 `csrf` do contexto; 413 do multipart)                                                                                                                                  | contexto autenticado                                                     | R                                     |
| EF7  | feito                                                                                                                                                                             | `regras.ts` (`resultadoDeSucesso`, `rotuloDoResultado`)                  | G                                     |
| EF8  | feito                                                                                                                                                                             | `lerResultadosQueEncerram`, `rotuloEncerrado`, `lerConfigRegras`         | G, F (configuração), R                |
| EF9  | feito                                                                                                                                                                             | `lerExigeTodas`                                                          | G, F                                  |
| EF10 | feito (valores do catálogo; leitura de EF47)                                                                                                                                      | `packages/shared/src/enfermagem/catalogo.ts`, `rotas.ts`                 | F, R                                  |
| EF11 | feito                                                                                                                                                                             | `prazoDias`                                                              | G, F                                  |
| EF12 | feito (XE10)                                                                                                                                                                      | `somarDias`                                                              | G (com 10 divergências)               |
| EF13 | feito                                                                                                                                                                             | `dataValida`                                                             | G, F, R                               |
| EF14 | feito                                                                                                                                                                             | `antesDe`                                                                | G                                     |
| EF15 | feito                                                                                                                                                                             | `encerrada`, `obitoRelatado`                                             | G                                     |
| EF16 | feito (PE8)                                                                                                                                                                       | `derivar`; tentativas em bloco por `data, id` (`tentativasEmBloco`)      | G, F                                  |
| EF17 | feito                                                                                                                                                                             | `statusDe`                                                               | G                                     |
| EF18 | feito                                                                                                                                                                             | `questionarioPreenchido`                                                 | G                                     |
| EF19 | feito (coerções `intPhp`/`vazioPhp`)                                                                                                                                              | `alertaDe`                                                               | G (17.514 casos)                      |
| EF20 | feito (XE12)                                                                                                                                                                      | `soDigitosDoCelular`                                                     | F, R                                  |
| EF21 | feito                                                                                                                                                                             | `sugestoesDeMedicos`, `comparacaoNaturalSemCaixa`                        | F (opções × `enf_medicos()`), R       |
| EF22 | feito                                                                                                                                                                             | `consultas.ts` (`procedimentos`)                                         | F, R                                  |
| EF23 | feito                                                                                                                                                                             | `contar`, `relatorio.ts` (`indicadores`, uma passada em lotes)           | G, F (relatório)                      |
| EF24 | percentual pronto em `percentualBr` (o `enf_pct` do PHP 8.3; o 8.4 da produção difere nas metades exatas, XE21), em `packages/shared`; datas dd/mm/aaaa são da tela               | `packages/shared/src/enfermagem/comum.ts`                                | F (percentual, XE21 nas duas versões) |
| EF25 | feito (XE2)                                                                                                                                                                       | `GET /painel`, `cirurgiasDoPainel`                                       | F (painel), R                         |
| EF26 | dados feitos (contagens; os links levam a filtros que batem, XE13); ícones e cores são da tela                                                                                    | `GET /painel`                                                            | F, R                                  |
| EF27 | tela (a permissão vem do `/me`)                                                                                                                                                   | —                                                                        | —                                     |
| EF28 | feito (30 primeiros; total = ligar + em andamento, XE13); empate em "Ligar a partir de": os "ligar" antes dos "em andamento", cada grupo por id (o `usort` estável do PHP 8)      | `GET /painel`                                                            | F, R                                  |
| EF29 | feito                                                                                                                                                                             | `GET /painel`                                                            | F                                     |
| EF30 | feito                                                                                                                                                                             | `GET /painel`                                                            | F                                     |
| EF31 | feito (XE3, XE14)                                                                                                                                                                 | `POST /cirurgias/consulta`, `consultas.ts` (`padraoDeBusca`)             | F (20 filtros), R                     |
| EF32 | feito (+ `status=fila` e `retorno=vencido`, XE13; teto PE7)                                                                                                                       | `POST /cirurgias/consulta`                                               | F, R                                  |
| EF33 | feito (25 por página; fora da faixa vira a ponta)                                                                                                                                 | `POST /cirurgias/consulta`                                               | F, R                                  |
| EF34 | dados feitos (o total); tela                                                                                                                                                      | `POST /cirurgias/consulta`                                               | F                                     |
| EF35 | dados feitos (`GET /opcoes`: procedimentos ativos e sugestões); o formulário é da tela                                                                                            | `GET /opcoes`                                                            | F, R                                  |
| EF36 | dados feitos (status, alerta, prótese de cada item); tela                                                                                                                         | `POST /cirurgias/consulta`                                               | R                                     |
| EF37 | feito: id que não é inteiro positivo, ou inexistente → 404 "Cirurgia não encontrada." (a API não aceita "12abc" como o `(int)` do PHP; os endereços antigos passam pelo tradutor) | `idDe`, `fichaDaCirurgia`                                                | R                                     |
| EF38 | tela (XE5: `TITULO_FICHA` no catálogo)                                                                                                                                            | —                                                                        | —                                     |
| EF39 | dados feitos                                                                                                                                                                      | `GET /cirurgias/:id`                                                     | R                                     |
| EF40 | dados feitos (tentativas por `data, id`; o rótulo ou a chave crua é da tela)                                                                                                      | `tentativasDaFicha`                                                      | R, F                                  |
| EF41 | dados feitos (padrões e limites); tela                                                                                                                                            | `GET /cirurgias/:id` (`formularios`)                                     | R                                     |
| EF42 | dados feitos (data padrão do contato, `exigeTodas`, contato antecipado)                                                                                                           | `GET /cirurgias/:id`                                                     | R                                     |
| EF43 | dados feitos (padrões de cada retorno)                                                                                                                                            | `GET /cirurgias/:id` (`padraoDoRetorno`)                                 | R                                     |
| EF44 | tela (a permissão `ccih.classify` vem do `/me`)                                                                                                                                   | —                                                                        | —                                     |
| EF45 | tela (o diálogo); a exclusão no servidor é XE4                                                                                                                                    | —                                                                        | —                                     |
| EF46 | feito (`dataMinima`, `dataMaxima` na ficha)                                                                                                                                       | `GET /cirurgias/:id`                                                     | R                                     |
| EF47 | feito                                                                                                                                                                             | `rotas.ts` (`simNao`, listas do catálogo)                                | F, R                                  |
| EF48 | feito                                                                                                                                                                             | `dataDoFormulario`                                                       | F, R                                  |
| EF49 | feito (XE17, XE12)                                                                                                                                                                | `POST /cirurgias/:id/tentativas`                                         | F, R                                  |
| EF50 | feito                                                                                                                                                                             | `PUT /cirurgias/:id/questionario`                                        | F, R                                  |
| EF51 | feito (PDE8 mantido, igual nos dois)                                                                                                                                              | `PUT /cirurgias/:id/retornos/:dias`                                      | F, R                                  |
| EF52 | feito (XE12)                                                                                                                                                                      | `PUT /cirurgias/:id/avaliacao`                                           | F, R                                  |
| EF53 | feito (XE4; o `ON DELETE CASCADE` leva as tentativas)                                                                                                                             | `DELETE /cirurgias/:id`                                                  | F, R                                  |
| EF54 | sem equivalente: cada operação é uma rota; outra → 404 do Fastify                                                                                                                 | —                                                                        | —                                     |
| EF55 | feito                                                                                                                                                                             | `POST /cirurgias/:id/tentativas`, retornos                               | F, R                                  |
| EF56 | feito                                                                                                                                                                             | `POST /cirurgias`, `PUT /cirurgias/:id`                                  | R                                     |
| EF57 | feito                                                                                                                                                                             | `rotas.ts` (`cortar`, `soDigitosDoCelular`)                              | F, R                                  |
| EF58 | feito (422 com `erros` e `mensagem` juntadas por um espaço; XE19 é da tela)                                                                                                       | `POST /cirurgias`, `PUT /cirurgias/:id`                                  | F, R                                  |
| EF59 | feito                                                                                                                                                                             | idem                                                                     | F, R                                  |
| EF60 | feito                                                                                                                                                                             | `INSERT IGNORE` em `enf_medicos`                                         | F (outra caixa e inativo), R          |
| EF61 | dados feitos (`GET /opcoes`); tela                                                                                                                                                | `GET /opcoes`                                                            | R                                     |
| EF62 | dados feitos (prótese padrão de cada procedimento em `GET /opcoes`); tela                                                                                                         | `GET /opcoes`                                                            | R                                     |
| EF63 | feito                                                                                                                                                                             | `POST /cirurgias`                                                        | R                                     |
| EF64 | feito (XE15)                                                                                                                                                                      | `GET /importacao/modelo` (`linhaCsv`)                                    | F (byte a byte), R                    |
| EF65 | feito (5 MiB + 1 → 413; sem arquivo → 422)                                                                                                                                        | `POST /importacao`                                                       | R                                     |
| EF66 | feito (XE9; PDE14 corrigido)                                                                                                                                                      | `importacao.ts` (`textoDoArquivo`, `lerRegistro`, `normalizarCabecalho`) | F, R                                  |
| EF67 | feito (XE9; o "0" da planilha fica no celular e no e-mail, XE12)                                                                                                                  | `lerPlanilha`                                                            | F, R                                  |
| EF68 | feito                                                                                                                                                                             | `dataDaPlanilha`                                                         | F                                     |
| EF69 | feito                                                                                                                                                                             | `lerPlanilha`                                                            | F (16 erros, 15 mensagens), R         |
| EF70 | feito                                                                                                                                                                             | `gravarLinhas`                                                           | F                                     |
| EF71 | feito (pela collation do banco, linha a linha dentro da transação)                                                                                                                | `gravarLinhas`                                                           | F, R                                  |
| EF72 | feito (XE8: transação única, `GET_LOCK`, teto de linhas)                                                                                                                          | `POST /importacao`, `gravarLinhas`                                       | F, R                                  |
| EF73 | feito (`inseridos`, `pulados`, `erros`, `mensagem`, `tipo`)                                                                                                                       | `POST /importacao`                                                       | F, R                                  |
| EF74 | tela                                                                                                                                                                              | —                                                                        | —                                     |
| EF75 | feito (XE11)                                                                                                                                                                      | `GET /relatorio`, `periodoDoMes`, `MesInvalido`                          | F, R                                  |
| EF76 | dados feitos (as contagens do mês e do acumulado); as linhas e os rótulos são da tela                                                                                             | `GET /relatorio`                                                         | F (tabela do PHP lida do HTML)        |
| EF77 | dados feitos (período, rótulo de EF8, itens ignorados); "Imprimir" pela permissão do `/me`; tela                                                                                  | `GET /relatorio`                                                         | F, R                                  |
| EF78 | tela (os textos já estão no catálogo)                                                                                                                                             | —                                                                        | —                                     |
| EF79 | feito                                                                                                                                                                             | `POST /listas/procedimentos`                                             | F, R                                  |
| EF80 | feito                                                                                                                                                                             | `POST …/alternar`, `DELETE /listas/procedimentos/:id`                    | F, R                                  |
| EF81 | feito                                                                                                                                                                             | `/listas/medicos…`                                                       | F, R                                  |
| EF82 | dados feitos (`GET /listas`); tela                                                                                                                                                | `GET /listas`                                                            | R                                     |
| EF83 | feito                                                                                                                                                                             | gravações                                                                | F (linhas comparadas)                 |
| EF84 | feito (as comparações ficam no banco)                                                                                                                                             | `consultas.ts`, `gravarLinhas`                                           | F, R                                  |
| EF85 | feito (status e alerta só com valores conhecidos; `mes`, `ano`, `p` pelo `(int)`)                                                                                                 | `enderecosAntigos.ts`                                                    | R (tradutor)                          |
| EF86 | feito: sem `jobs`, sem `notificar()`, sem arquivos; a auditoria é nova (XE1)                                                                                                      | `modulo.ts`, `auditoria.ts`                                              | R (auditoria)                         |

### 13.2 Divergências e padrões no servidor

- **XE1** (auditoria): `auditoria.ts`, uma linha por ação, só ids, contagens
  e nomes de campos (na edição, os nomes das colunas que mudaram). O teste
  "nada de dado de paciente" de R passa um fluxo completo com textos
  marcados e confere `audit_log` e o log capturado.
- **XE2, XE13, XE14, XE3, XE7**: no `POST /cirurgias/consulta` e no
  `GET /painel` (a busca só no corpo; colunas mínimas por tela; o relatório
  sem nome, celular, e-mail, médico, procedimento ou observação).
- **XE4**: `confirmacao: 'EXCLUIR'` (`CONFIRMACAO_EXCLUSAO`), aparada; sem
  ela, 422 e nada apagado.
- **XE6**: `Cache-Control: no-store` em toda resposta (conferido na matriz).
- **XE8**: `GET_LOCK('unificar:enfermagem:importacao:<md5 do banco, 7>', 0)`
  (o banco no nome desde a junção da etapa 6b, `Nucleo.SQL_NOME_DA_TRAVA`; 409
  com outra em andamento), uma transação; falha no meio → 500 `importacao_desfeita`, nada
  gravado, e o log leva só a contagem (R força a falha com um gatilho
  temporário no banco de teste).
- **XE9, XE10, XE11, XE12, XE15, XE16, XE17, XE18**: asseridos dos dois
  lados em F (ou em G, para XE10 e XE11) e em R. O XE12 vale também para o
  celular e o e-mail da planilha (o PHP grava NULL para "0").
- **PE1–PE7** nas constantes de `packages/shared/src/enfermagem/catalogo.ts`
  (PE2: com `AUDITAR_LEITURA_DA_FICHA = true`, abrir a ficha grava
  `enf.cirurgia_ver` só com o id; desligado por padrão). PE4 e PE5 são da
  tela. PE8 e PE9 em `regras.ts` (`derivar`). Todos continuam **padrões a
  confirmar pelo dono**.

### 13.3 Como rodar

Com MariaDB e Redis locais e um banco de teste do app
(`php scripts/banco-local.php <banco> --recriar`):

```sh
cd webapp/apps/api
export DB_NAME=<banco> UNIFICAR_DB_NAME=<banco>
npx vitest run test/diferencial/enfermagem-golden.test.ts   # G
npx vitest run test/integracao/enfermagem-rotas.test.ts     # R
ENF_PHP_PORTA=<porta> npx vitest run test/diferencial/enfermagem-fluxos.test.ts   # F (PHP vivo)
```

Sem `ENF_PHP_PORTA`, o diferencial sobe o PHP numa porta livre. Os três
entram no `pnpm test`. Os pacientes, médicos e procedimentos dos testes
levam prefixos próprios (`ENF5RT_`, `ENF5DF_`) e são apagados no começo e
no fim de cada arquivo.

### 13.4 O que fica

- **Etapa Web:** feita (§14): as telas de §3.2, PE4, PE5, XE5, XE19 e o
  diálogo de XE4.
- **Etapa 11 / publicação:** o `client_max_body_size` de 6 MiB só na rota
  da importação (§12); os privilégios das quatro tabelas `enf_*` já estão na
  lista desde a revisão 1 (§8).
- **Orquestrador:** PDE14 no PHP em produção (não urgente: só a página de
  erro); levar as 17 divergências de G ao `excecoes.json` (§12).

---

## 14. Estado na web (etapa Web)

A etapa Web (22/12/2026) fez todas as telas de §3.2 em
`apps/web/src/paginas/enfermagem/`, com a mesma aparência e o mesmo fluxo das
páginas de `E/pages/` (as mesmas classes do Bootstrap, os mesmos textos, a
mesma ordem dos campos e dos cartões). As rotas ficam em `main.tsx` sob
`/enfermagem`, carregadas sob demanda (um pedaço próprio do build); o menu é o
do `/me` (EF3), com o item ativo por rota em `menus.ts`. Toda tela tem os
estados de carregando, erro (a página de erro do app, com a mensagem do
servidor) e vazio; funciona com
teclado e leitor de tela (rótulos, `aria-label` dos cartões e dos ícones,
diálogo com foco preso e Esc) e no celular de 390 px sem rolagem lateral.
Nada do módulo é guardado no navegador (XE6). A comparação com o PHP rodando
no mesmo banco está em §14.4; o e2e, em §14.5.

### 14.1 Onde mora

| Arquivo (`apps/web/src/`)                   | O quê                                                                                                                                                                                         |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `paginas/enfermagem/Area.tsx`               | Portão do módulo (EF1: desativado → 404 "módulo desativado", sem nenhuma chave → 403 "sem acesso ao módulo", fora do `/me` → 404); ao sair do módulo, esquece os filtros e as consultas (XE6) |
| `paginas/enfermagem/comum.tsx`              | Chave das consultas, `Exige` (403 da tela pela chave, EF5), o 404 do módulo (EF4), selos de status e alerta, `avisarERolar` (o Flash do PHP, com a rolagem ao topo), `useTravaDeEnvio`        |
| `paginas/enfermagem/filtros.ts`             | PE4: busca, procedimento e médico só na memória da tela, por usuário                                                                                                                          |
| `paginas/enfermagem/Painel.tsx`             | Painel (EF25–EF30)                                                                                                                                                                            |
| `paginas/enfermagem/Pacientes.tsx`          | Lista (EF31–EF36)                                                                                                                                                                             |
| `paginas/enfermagem/Ficha.tsx`              | Ficha (EF37–EF55): identificação, tentativas, questionário, retornos, avaliação, exclusão                                                                                                     |
| `paginas/enfermagem/FormularioCirurgia.tsx` | Cadastro e edição (EF56–EF62)                                                                                                                                                                 |
| `paginas/enfermagem/Relatorio.tsx`          | Relatório (EF75–EF77) e a folha de impressão                                                                                                                                                  |
| `paginas/enfermagem/Roteiro.tsx`            | Roteiro da ligação (EF78)                                                                                                                                                                     |
| `paginas/enfermagem/Importar.tsx`           | Importação (EF64–EF74)                                                                                                                                                                        |
| `paginas/enfermagem/Listas.tsx`             | Listas de procedimentos e médicos (EF79–EF82)                                                                                                                                                 |
| `main.tsx`, `menus.ts`                      | Rotas da área e item ativo do menu                                                                                                                                                            |
| `api.ts`                                    | `api.excluir` aceita corpo (o `confirmacao` de XE4)                                                                                                                                           |
| `estilos/telas.css`                         | Classes `.enf-*` e a folha de impressão do relatório (sem topo, menu, avisos e formulário)                                                                                                    |

Fora da web, só `packages/shared/src/enfermagem/mensagens.ts` ganhou textos
(marcados "novo"): a nota da janela na lista, os rótulos dos filtros que só
os cartões põem na lista ("Ligar ou em andamento", "Retorno de 60/90 dias
vencido") e a contagem do diálogo de exclusão ("Saem juntas N ligações
registradas.").

### 14.2 Requisitos

Os requisitos que §13.1 deixou como "tela", e os de dados que a tela mostra.
"Feito" = na tela e coberto pelo e2e indicado (arquivos
`apps/web/e2e/enfermagem-*.spec.ts`: **Fl** = fluxos, **Rt** = roteiro,
**Pm** = permissões; o código ENF-xx é o do roteiro dos testadores, no nome
do teste). Os outros EF são do servidor e continuam como em §13.1.

| EF        | Na web                                                                                                                                    | E2E                                         |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| EF1       | feito (as duas páginas do `index.php` da raiz pelo `/me`)                                                                                 | Pm ENF-31                                   |
| EF3       | feito: o menu do `/me`, com a seção vazia para quem só tem `ccih.export`                                                                  | Pm (menu de cada perfil)                    |
| EF4       | feito: rotas de §3.2; página desconhecida → "Página não encontrada na Enfermagem."; ficha inexistente → "Cirurgia não encontrada." (EF37) | Pm (menu), Rt (EF37)                        |
| EF5       | feito: telas recusadas pela chave (403 da tela), botões escondidos ou desabilitados; a API recusa a ação escondida                        | Pm (visualizador, só ver), Rt ENF-30        |
| EF10      | feito: datas dd/mm/aaaa, mês por extenso com maiúscula                                                                                    | Fl, Rt                                      |
| EF24      | feito: percentual pelo `percentualBr`                                                                                                     | Fl ENF-25                                   |
| EF25      | feito, com a nota da janela (XE2)                                                                                                         | Fl ENF-01                                   |
| EF26      | feito: os 6 cartões com ícone e cor do PHP; cada um leva à lista com o filtro que bate (XE13)                                             | Fl ENF-01, Rt ENF-08                        |
| EF27      | feito: "Nova cirurgia" só com `ccih.manage`                                                                                               | Pm (visualizador)                           |
| EF28      | feito: os 30 primeiros, o selo com o total, "Ver todas" → `status=fila`, o botão de ligar por `tel:`                                      | Fl ENF-01, Pm ENF-32                        |
| EF29–EF30 | feito                                                                                                                                     | Fl ENF-01, Rt ENF-12, ENF-15                |
| EF31–EF34 | feito: os filtros sem texto na URL, a busca no corpo do POST (XE3), 25 por página com "Anterior · p / N · Próxima", o total no título     | Fl ENF-02, Pm (teclado)                     |
| EF35      | feito: procedimentos ativos num `select` e médicos num `select`, como o PHP (com mais de 2 000 nomes, campo de texto com sugestões, XE23) | Fl ENF-02                                   |
| EF36      | feito: status, alerta e prótese (ícone com texto para o leitor de tela); a linha inteira abre a ficha, o nome é o link                    | Fl ENF-02                                   |
| EF38      | feito: título da aba "Ficha da cirurgia" (XE5)                                                                                            | Fl ENF-01                                   |
| EF39–EF43 | feito                                                                                                                                     | Fl ENF-03, ENF-07, ENF-10; Rt ENF-08–ENF-22 |
| EF44      | feito: avaliação desabilitada sem `ccih.classify`, com a nota do PHP                                                                      | Pm ENF-24                                   |
| EF45      | feito: diálogo "Excluir cirurgia" (XE4)                                                                                                   | Fl ENF-29                                   |
| EF46      | feito: `min`/`max` em todas as datas da ficha e do cadastro                                                                               | Rt ENF-05, ENF-17, ENF-18                   |
| EF56–EF62 | feito: prótese sugerida pelo procedimento (marca, nunca desmarca), sugestões de médico, o digitado fica no erro (XE19)                    | Fl ENF-04/ENF-06, Rt ENF-05                 |
| EF64–EF74 | feito: modelo pela API, envio com progresso e "Cancelar envio", resultado com as linhas puladas                                           | Fl ENF-27                                   |
| EF75–EF77 | feito: mês e ano na URL (fora da faixa → o mês atual), as 7 seções, "Imprimir" só com `ccih.export`, folha de impressão                   | Fl ENF-25, Pm (só ver)                      |
| EF78      | feito                                                                                                                                     | Rt ENF-26                                   |
| EF79–EF82 | feito, com a confirmação do PHP (`confirm`) para remover                                                                                  | Fl ENF-28                                   |

### 14.3 Divergências e padrões na tela

- **XE2 / PE1**: a nota da janela no painel e na lista padrão
  (`data-teste="nota-janela"`) e o atalho "Todas as datas" (`todas=1`) na
  lista. O número do cartão é o da lista, na mesma janela.
- **XE3 / PE4**: busca, procedimento e médico vão no corpo do POST e ficam
  na memória da tela (`filtros.ts`): voltar da ficha mantém; recarregar, sair
  do módulo ou trocar de conta limpa. Nada no `localStorage`, no
  `sessionStorage`, na URL ou no histórico.
- **XE4 / PE3**: o diálogo diz quantas ligações saem junto e só habilita
  "Excluir cirurgia" com EXCLUIR digitado (aparado); Esc fecha e devolve o
  foco ao botão.
- **XE5 / PE5**: "Ficha da cirurgia" na aba e no histórico; o nome só no
  cabeçalho da tela.
- **XE6**: as consultas do módulo saem do cache do TanStack ao sair da área e
  no logout; o service worker não guarda `/api` nem o modelo CSV (baixado pela
  API, sem cache).
- **XE13**: os cartões "Retornos vencidos" e "Ver todas" usam `retorno=vencido`
  e `status=fila`; a lista mostra o filtro como um selo que se fecha.
- **XE19**: o cadastro, a edição e os formulários da ficha mantêm o digitado
  quando o servidor recusa (o PHP redireciona e perde; conferido com o mesmo
  gesto nos dois, §14.4).
- **Envio único** (§7.4): toda gravação passa por uma trava síncrona
  (`useTravaDeEnvio`): o duplo clique grava uma vez; com a rede cortada, o
  erro aparece, nada é repetido sozinho e o digitado fica.
- **PE8**: a ficha com a data da cirurgia ilegível mostra "Data da cirurgia
  inválida — corrija em Editar.".
- **Algo por salvar** (revisão 2, web2-01): o cadastro e a edição contam
  como "algo por salvar" desde a primeira mudança num campo, como a ficha, e
  as Listas enquanto há um nome digitado e não adicionado. Quando outra
  pessoa entra no mesmo navegador, a faixa aparece e o digitado fica;
  "Sair" e "Ir para a tela de entrada" perguntam antes, com o texto da tela
  ("Há alterações não salvas nesta tela. Sair mesmo assim?"); os editores
  de documento continuam com o texto deles.
- **Busca e troca de pessoa** (revisão 2, web2-02): quem entra no mesmo
  navegador encontra o campo de busca vazio, e nenhuma consulta leva o nome
  digitado pela pessoa anterior (a lista remonta por pessoa, os filtros de
  texto são esquecidos na troca e a consulta confere de quem é o texto). A
  lista deixou de se reler sozinha quando a aba volta ao foco: relê quando
  a conferência da sessão (`/me`) confirma quem está ali.
- **Nome inteiro no celular** (revisão 2, web2-03): o nome do paciente no
  título da ficha e nas filas do painel quebra a linha em vez de ser cortado
  com reticências, como no PHP, que mostra o nome inteiro; a 390 px a tela
  continua sem rolagem lateral.
- **Teclado e leitor de tela nos filtros** (revisão 2, web2-04): filtrar
  (Enter na busca, "Filtrar"), tirar um filtro pelo X do selo e "Atualizar"
  no relatório não remontam o formulário — o foco fica no controle usado
  (no X, que some, vai para "Todas as datas") e o resultado é anunciado numa
  região `role="status"` ("N pacientes encontrados", "Relatório de <mês> de
  <ano>"); o relatório mostra o anterior enquanto o novo chega.
- **Ficha que não se atualizou** (revisão 2, web2-05): depois de gravar, a
  tela confere se a ficha foi relida; se não foi, um aviso fixo ("Gravado,
  mas não foi possível atualizar a ficha.") com "Recarregar", e os
  formulários da ficha desabilitados até a ficha ser relida — ninguém
  registra de novo a ligação que já foi gravada.
- **XE23** (revisão 2, seg2-01): com mais de 2 000 médicos, o filtro de
  médico da lista vira campo de texto com sugestões, o cadastro avisa que as
  sugestões estão cortadas e as Listas dizem quantos há e quantos aparecem.
- **Textos novos** (padrão a confirmar pelo dono, como os de §4): a nota da
  janela, "Todas as datas", "Ligar ou em andamento", "Retorno de 60/90 dias
  vencido", "Saem juntas N ligações registradas." e o "Sem alerta" só para o
  leitor de tela (o PHP mostra "—"). Da revisão 2: "Há alterações não salvas
  nesta tela. Sair mesmo assim?"; "Gravado, mas não foi possível atualizar a
  ficha.", o detalhe e "Ainda não foi possível atualizar; tente de novo em
  alguns segundos."; os anúncios "N pacientes encontrados" e "Relatório de
  <mês> de <ano>"; e os avisos de XE23 ("As sugestões mostram os primeiros
  2.000 nomes; digite o nome completo se ele não aparecer.", "Digite o nome
  do médico (vazio: todos).", "Há N médicos na lista; aparecem os primeiros
  2.000 (por ordem e nome).").

### 14.4 Comparação com o PHP

O PHP (`php -S`, com o config de teste) e o app no mesmo banco, a mesma conta
(todas as chaves `ccih.*`), o Chromium do e2e a 1280 × 800 e a 390 × 844
(`deviceScaleFactor` 1), lado a lado: painel, lista, ficha sem e com prótese,
edição, relatório, roteiro, importação e listas.

- **Iguais**: estrutura, textos, ordem, cores dos selos e dos cartões, os
  quadros da ficha, a tabela do relatório. Dois ajustes saíram da comparação:
  os rótulos da identificação da ficha sem negrito e o espaço entre os
  quadros de retorno, como no PHP.
- **Diferenças deliberadas**: a nota da janela e "Todas as datas" (XE2), o
  selo da fila com o total (XE13) e, a 390 px, os botões Filtrar/Limpar que
  quebram a linha (no PHP a lista rola de lado).
- **Diferença que fica** (§14.6): os ícones `.text-warning` e `.text-info`
  do PHP usam as cores de estado do tema (`--portal-warning-text` e
  `--portal-info-text`, em `assets/core/app.css`), que o `portal.css` do app
  ainda não tem; o tom do ícone muda um pouco.
- **Mesmo gesto** nos dois (sonda com o Playwright): registrar uma tentativa
  ("Tentativa registrada." nos dois), salvar o questionário antes do 30º dia
  (a mesma mensagem com a data do marco e os mesmos selos) e cadastrar com o
  nome só de espaços (a mesma mensagem; o PHP perde o médico digitado, o app
  mantém, XE19).
- **Rolagem lateral**: nenhuma tela do app rola de lado a 1280 nem a 390 px
  (`scrollWidth` = `clientWidth`).

### 14.5 E2E

Três arquivos em `apps/web/e2e/`, no build de produção, com as contas de
`apoio/contas.ts` (CCIH com todas as chaves, operador, visualizador, só ver,
só importar, só listas, só exportar; sem nenhuma chave, a conta comum) e as
cirurgias fictícias de `apoio/enfermagem.ts` (prefixo "ENF5E2E ", celulares
com DDD 00, datas relativas a hoje), recriadas pelo `preparar.ts` a cada
execução. Cada teste mexe só nas suas cirurgias, então os arquivos rodam em
paralelo (`--workers=2`).

| Roteiro                 | Teste                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| ENF-01, ENF-02          | Fl: painel (cartões = lista, XE13, XE2, XE5); lista (XE3, voltar, recarregar, paginação) |
| ENF-03, ENF-07          | Fl: tentativa com duplo clique e rede cortada                                            |
| ENF-04, ENF-06          | Fl: cadastro e edição (XE19)                                                             |
| ENF-05                  | Rt: datas impossíveis no cadastro                                                        |
| ENF-08, ENF-09          | Rt: três tentativas; a tentativa sem "Atendeu"/"WhatsApp"                                |
| ENF-10, ENF-23          | Fl: questionário, retorno de 60 dias e avaliação da CCIH                                 |
| ENF-11 a ENF-22         | Rt: um teste por caso (ENF-20 e ENF-21 juntos)                                           |
| ENF-24                  | Pm: operador sem a avaliação                                                             |
| ENF-25, ENF-27 a ENF-29 | Fl: relatório e impressão; importação; listas; exclusão (XE4)                            |
| ENF-26, ENF-30          | Rt: roteiro; operador sem Importar e Listas pela URL e pela API                          |
| ENF-31, ENF-32          | Pm: sem acesso e módulo desativado; celular de 390 px                                    |
| —                       | Pm: menu de cada perfil (EF3), visualizador, XE6 (outra conta, Cache Storage), teclado   |

Como rodar (com MariaDB e Redis locais e um banco de teste do app):

```sh
cd webapp
pnpm build
cd apps/web
export DB_NAME=<banco> UNIFICAR_DB_NAME=<banco>
npx playwright test --trace off e2e/enfermagem-fluxos.spec.ts \
  e2e/enfermagem-roteiro.spec.ts e2e/enfermagem-permissoes.spec.ts
```

Os três entram no `pnpm e2e`, com `enfermagem-revisao1.spec.ts` (8
testes, §16.3) e `enfermagem-revisao2.spec.ts` (9 testes, §17.3), das
revisões.

### 14.6 O que fica

- **Etapa 4 (Aparência)**: as cores de estado do tema (`--portal-warning-text`,
  `--portal-info-text`) no `portal.css` do app, para os ícones
  `.text-warning` e `.text-info` ficarem no tom do PHP (§14.4).
- **Para o dono (padrão a confirmar)**: quem tem `ccih.manage` sem
  `ccih.view` abre a edição no PHP (`E/pages/editar.php` só pede `manage`),
  mas não no app (a edição lê a ficha, que pede `view`). Perfil raro; o app
  fica com a regra mais estreita até o dono decidir. As ações da ficha, ao
  contrário, pediam no app só a chave da ação e ficavam mais largas que o
  PHP; desde a revisão 1 (seg1-02) pedem `ccih.view` também, como o PHP.
- **Igual ao PHP, registrado**: quem só tem `ccih.import` vê o cartão
  "Enfermagem" no Início e cai no 403 do Painel (que pede `ccih.view`).
- **Etapa Integrar**: feita (§15): o ENF-01..ENF-32 no banco do
  `scripts/ambiente-testes.php` (§15.3) e as medições (§15.6).
- **Etapa 11 / publicação** e **orquestrador**: como em §13.4.

---

## 15. Integração (etapa Integrar)

A etapa Integrar (23/12/2026) juntou servidor e telas e conferiu o módulo
inteiro de ponta a ponta: a rodada limpa (§15.1), as rotinas (§15.2, não se
aplica), o roteiro dos testadores reescrito e executado no banco do ambiente
de testes (§15.3), os endereços antigos e as colunas (§15.4 e §15.5) e a
medição com volume realista contra o PHP (§15.6). Quatro achados, todos
corrigidos ou registrados com teste (§15.7): um defeito da tela (o cartão do
painel abria a lista ainda filtrada pela busca guardada), uma divergência
nova por medição (XE20, vagas dos cálculos), um defeito do servidor visto no
log da API durante o roteiro (cada recusa das gravações da ficha deixava um
erro no log) e um defeito do PHP (PDE15, a lista para de abrir com uns 30 mil
cirurgias). Nada mudou no núcleo. Para a rodada passar com `--workers=2`,
testes e2e de outros módulos (Documentos, Intranet e interoperação) que
dependiam de ordem ou de tempo foram endurecidos (§15.7, item 5), e o foco no
estado do envio do formulário dos Documentos, que se perdia com a máquina
carregada, foi corrigido (§15.7, item 6).

### 15.1 Rodada limpa

Do zero, como nos outros portes: apagar `node_modules` e `dist`, recriar os
bancos de teste e de e2e, `pnpm install --frozen-lockfile --offline`,
`typecheck`, `lint`, `verificar:permkeys`, `test` e `e2e --workers=2` (build
de produção).

| Rodada                                           | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primeira (antes das correções)                   | install, typecheck, lint e permkeys ("8 módulos, 248 permissões") verdes; test verde (API: 95 arquivos, 1 151 testes, 7 pulados); e2e: 164 passaram, 4 falharam e 12 não rodaram — nenhum da Enfermagem: `documentos-correcoes` (seg-01 e web-01), `documentos-listas` ("notificações do módulo") e `interoperacao-php` ("colar"; os 12 seguintes são do mesmo `describe.serial`). Todos dependiam da ordem ou do tempo com dois workers (§15.7, item 5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Segunda (correções dos testes e2e de Documentos) | install, typecheck, lint e permkeys verdes; test verde (API: 95 arquivos e 2 pulados, 1 155 testes e 16 pulados — a medição de §15.6 entra pulada); e2e: 168 passaram, 1 falhou e 12 não rodaram — o "colar" de `interoperacao-php` (e os 12 do mesmo `describe.serial`): no outro worker, o teste "módulo desativado" da Intranet desligava o módulo no banco (§15.7, item 5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Final (com as correções desta etapa)             | install, typecheck, lint e permkeys verdes; test verde (API: 95 arquivos e 2 pulados, 1 157 testes e 15 pulados); e2e: 178 passaram, 1 falhou e 2 não rodaram — o web-12 de `documentos-correcoes2` (o foco no estado do envio do arquivo, um teste de tempo dos Documentos que passou nas rodadas anteriores; os 2 que não rodaram são os do projeto `modulo-desligado`, que só roda se todos os outros passam). A repetição do e2e completo, no mesmo código: a 1ª repetição falhou de novo só no web-12 (178 passaram), que foi diagnosticado e corrigido (§15.7, item 6); a 2ª repetição, já com a correção, teve 173 passaram, 2 falharam e 6 não rodaram — o web-12 passou; falharam o "formato escolhido com o cursor parado" de `interoperacao-php` (o aviso "Documento criado (v1)." não veio em 5 s, com a máquina carregada; 4 dos que não rodaram são do mesmo `describe.serial`) e o "admin global" de `nucleo-auditoria` (a primeira linha da atividade recente era uma auditoria da Intranet gravada pelo outro worker, e não o login do teste). Os dois passaram nas duas execuções anteriores e de novo sozinhos (2 e 3 testes), e os 2 do projeto `modulo-desligado`, rodados sozinhos (`--project=modulo-desligado --no-deps`), passaram. Nenhuma execução completa com `--workers=2` saiu inteira verde (as falhas são de tempo ou de ordem entre workers em testes de outros módulos, §15.9); os 34 da Enfermagem passaram em todas |

### 15.2 Rotinas do módulo

**Não se aplica.** O módulo do PHP não tem cron, tarefa agendada,
notificação nem e-mail (EF86; nada em `cron/`, nenhum `notificar()` em
`modules/enfermagem/`), e o porte não declara `jobs` (§13). Não há
diferencial de rotina a fazer.

### 15.3 Roteiro dos testadores no ambiente de testes

Os 32 casos de `docs/roteiro-de-testes/enfermagem.md` foram reescritos para o
app em [`roteiro-enfermagem.md`](roteiro-enfermagem.md), com os mesmos
códigos (ENF-01 a ENF-32), as mesmas contas e os mesmos pacientes fictícios
do `scripts/ambiente-testes.php`, os caminhos e rótulos do app e uma nota
"Diferente do portal atual" onde o app diverge de propósito (busca fora da
URL, janela de 180 dias, título "Ficha da cirurgia", digitado que fica,
"EXCLUIR" digitado, importação tudo ou nada). Ele substitui o roteiro do PHP
no fechamento (etapa 11; fora de `webapp/` é leitura nesta etapa).

Cada caso virou um teste no navegador, passo a passo e na ordem do roteiro
(o ENF-08 depende do ENF-07, o ENF-25 conta os encerrados do ENF-15 e do
ENF-16): `apps/web/e2e-ambiente/enfermagem.roteiro.ts`, com a configuração
própria `apps/web/playwright.ambiente.config.ts` (fora do `pnpm e2e`). Só
HTTP, nenhuma leitura direta do banco, para servir também no VPS de testes;
onde o roteiro diz "se de algum jeito a data chegar ao sistema", o caso
confere a barreira do navegador e depois envia pela API com a sessão da
página. Como rodar: `README.md`, "Roteiro dos testadores contra o ambiente de
testes".

Execução: banco recém-semeado pelo `scripts/ambiente-testes.php`, a API do
build de produção servindo o app, Chromium do e2e. O log da API (nível
`warn` para cima) também é conferido: o da primeira execução mostrou o item 3
de §15.7.

| Execução                                           | Resultado                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primeira                                           | 31 de 32. **ENF-02, passo 5**: depois de buscar um nome na lista e voltar ao painel, o cartão "Avisar CCIH" abria a lista com o filtro do cartão **e** a busca guardada (PE4 guarda a busca na memória da tela), e a lista vinha vazia, com um número diferente do cartão (XE13). Defeito da tela, corrigido (§15.7, item 1) |
| Depois da correção                                 | 32 de 32 (1,3 min)                                                                                                                                                                                                                                                                                                           |
| Final (código final, com XE20 e o item 3 de §15.7) | 32 de 32 (1,6 min), no build da rodada final; o log da API sem nenhuma linha de nível `warn` ou acima (o da primeira execução tinha 8 erros, os do item 3 de §15.7)                                                                                                                                                          |

### 15.4 Endereços antigos no tradutor

Feito na etapa API (EF85): `apps/api/src/modulos/enfermagem/enderecosAntigos.ts`
leva cada padrão de `index.php?m=enfermagem&page=…` (painel, pacientes com
os filtros sem texto, paciente, editar, roteiro, relatório com mês e ano,
importar, config) à tela do app; `q`, `proc` e `medico` nunca chegam ao
destino (XE3) e nada sai do domínio. Testes:
`enfermagem-rotas.test.ts`, "tradutor dos endereços antigos da Enfermagem"
(cada padrão e os descartes). Nada mudou nesta etapa.

### 15.5 Colunas lidas e gravadas

A tabela de §8 foi conferida contra as consultas finais
(`consultas.ts`: `colunasDerivacao`, `colunasPainel`, `colunasLista`,
`colunasRelatorio`, `colunasFicha`; as gravações de `rotas.ts` e
`importacao.ts`); XE20 não lê nem grava coluna nova. **Corrigido na revisão
1 (carga1-05):** a tabela listava as colunas que recebem valor, e traduzida
em GRANT ela dava 500 no cadastro, na tentativa, na importação e no
procedimento — o INSERT do Drizzle cita todas as colunas e o upsert do
procedimento exige UPDATE em `nome` e SELECT em `prazo_padrao`. Agora §8 diz
o que o MariaDB exige, e os GRANT de `webapp-privilegios.txt` são conferidos
por todos os gestos do módulo em `usuario-do-banco.test.ts`.

### 15.6 Medições

`apps/api/test/integracao/enfermagem-medicoes.test.ts` (só com
`MEDIR_ENFERMAGEM=1`; como rodar: `README.md`, "Medição da Enfermagem"). Numa
cópia do banco de testes, 25 000 cirurgias (6 334 delas na janela de
vigilância) e 100 000 tentativas, espalhadas por dois anos: um paciente
fictício por cirurgia, 40 médicos, 20 procedimentos, uma em cada quatro com
prótese, o questionário em 70% das que já passaram do marco, retornos e
avaliação da CCIH em parte delas e quatro ligações sem sucesso por cirurgia,
em média. O mesmo gesto no app (inject, no mesmo processo) e no PHP vivo (`php
-S` com `memory_limit = 256M` e `max_execution_time = 120`, os da produção em
`deploy/vps/php-fpm/unificar.conf`). Do app: tempo, consultas ao banco por
pedido (contadas nas conexões do mysql2 do processo; o `/auth/me` sozinho faz
7 consultas, que estão dentro de cada número), o pico de heap de UM pedido
acima do que estava vivo (depois de uma coleta) e o tamanho da resposta. Do
PHP: o tempo e o pico de memória do pedido (`memory_get_peak_usage`, por um
`auto_prepend_file` só da medição). A máquina de teste é compartilhada com
outras frentes; os tempos variam de uma rodada para outra (as três rodadas
desta etapa ficaram dentro de ±30%), as consultas e a memória não.

| Gesto                                        | App: p50 / p95 (ms) | Consultas por pedido | Pico de heap de 1 pedido (MB) | Resposta (KB) | PHP: p50 / p95 (ms) | PHP: pico de memória do pedido (MB) | Nota                                                              |
| -------------------------------------------- | ------------------- | -------------------- | ----------------------------- | ------------- | ------------------- | ----------------------------------- | ----------------------------------------------------------------- |
| Painel                                       | 306 / 398           | 13                   | 30                            | 5,9           | 1.475 / 1.595       | 173                                 | app: janela de 180 dias (XE2); PHP: todas                         |
| Lista padrão                                 | 13 / 31             | 8                    | 1,4                           | 4,6           | —                   | —                                   | app: janela; o padrão do PHP é "todas" (linha seguinte)           |
| Lista, todas as datas, página 1              | 29 / 52             | 8                    | 1,4                           | 4,6           | 1.451 / 2.157       | 223                                 | PHP: padrão da tela                                               |
| Lista, todas as datas, última página (1.000) | 72 / 123            | 8                    | 1,4                           | 4,5           | 1.224 / 1.296       | 223                                 |                                                                   |
| Lista, alerta vermelho (janela)              | 310 / 451           | 14                   | 30                            | 4,8           | —                   | —                                   | filtro calculado                                                  |
| Lista, "Ligar ou em andamento" (janela)      | 316 / 534           | 14                   | 30                            | 4,5           | —                   | —                                   | filtro calculado (XE13)                                           |
| Lista, alerta vermelho, todas as datas       | 7 / 8               | 6                    | 0,5                           | 0,3           | 1.201 / 1.432       | 143                                 | app: 422 do teto de PE7 sem ler as linhas; PHP: lê e deriva todas |
| Lista, status "ligar", todas as datas        | —                   | —                    | —                             | —             | 1.066 / 1.148       | 142                                 | só PHP (o app recusa pelo teto)                                   |
| Lista, alerta vermelho, um mês               | 54 / 82             | 9                    | 12                            | 4,8           | 104 / 135           | 6,6                                 |                                                                   |
| Lista, busca por nome, todas as datas        | 80 / 114            | 8                    | 1                             | 2,1           | 66 / 78             | 0,6                                 |                                                                   |
| Ficha (a cirurgia com mais tentativas)       | 7 / 20              | 7                    | 0,7                           | 1,5           | 9 / 15              | 0,5                                 |                                                                   |
| Relatório (mês e acumulado)                  | 1.133 / 1.380       | 56                   | 52                            | 1,5           | 1.179 / 1.249       | 144                                 | percorre as 25 000 em lotes de 1 000                              |

**Leitura.** O app responde a lista e a ficha em dezenas de milissegundos
porque pagina no banco (XE7) e lê só as colunas da tela; o PHP lê todas as
cirurgias e tentativas a cada abertura de painel ou lista e passa de 1 s,
com 140 a 223 MB de memória por pedido (do `memory_limit` de 256 MB). Os
cálculos (painel, lista com filtro calculado, relatório) custam no app de 30
a 52 MB de heap por pedido e de 13 a 56 consultas; o relatório faz 2
consultas por lote de 1 000 cirurgias (as cirurgias e as tentativas do lote)
e fica no tempo do PHP, com um terço da memória. A busca por nome em todas
as datas fica parecida nos dois (o `LIKE` com curinga no começo varre a
tabela).

**Ao mesmo tempo (10 painéis e 10 relatórios, só no app).** O `php -S` de
teste tem 4 processos e trava a sessão por pedido, então não compara com o
PHP-FPM da produção. No app, todos dividem os 512 MB de heap de um processo
só; a medição lê o pico do heap, o pico do que está vivo (coleta completa a
cada 100 ms, numa segunda rajada igual) e quanto o RSS do processo subiu:

| Vagas dos cálculos             | Tempo total (ms) | Consultas | Pico do heap (MB) | Pico do vivo (MB) | RSS a mais (MB) |
| ------------------------------ | ---------------- | --------- | ----------------- | ----------------- | --------------- |
| Sem vagas (como antes de XE20) | 9.973            | 697       | 602               | 136               | 433             |
| 4 vagas                        | 10.004           | 690       | 339               | 45                | 1               |
| 2 vagas (o padrão)             | 9.980            | 690       | 204               | 23                | 2               |

Sem teto, cada pedido segura as suas cirurgias enquanto espera o banco: o
heap passou dos 512 MB do processo da produção (602 MB, num processo sem
limite) e o RSS subiu 433 MB. Com 2 vagas, o heap ficou em 204 MB, o vivo em
23 MB, o RSS quase não mexeu, e o tempo total foi o mesmo (o cálculo usa a
CPU do mesmo processo: rodar mais junto não termina antes). Daí XE20, com 2
vagas, 30 na fila e 30 s de espera (§3.5, §5).

**Importação de 10 000 linhas** (o teto de PE6, 880 KB): o app gravou as 10
000 em 10,4 s, numa transação, com 20 041 consultas (a conferência de repetida
e o `INSERT` de cada linha, como o PHP) e 25 MB de heap; o PHP, em 13,6 s e 3
MB. Os dois gravaram as 10 000; o app segura a trava da importação (XE8) e
mais ninguém importa nesse tempo.

**PHP com 30 000 cirurgias e 120 000 tentativas** (a mesma medição com
`MEDIR_ENF_CIRURGIAS=30000 MEDIR_ENF_TENTATIVAS=120000`): "Pacientes"
(primeira e última página) responde **HTTP 500** nos dois casos: o pedido
chega a 252 MB e estoura o `memory_limit` de 256 MB (PDE15, §6); o painel
chega a 208 MB (1,7 s) e o relatório a 172 MB (1,6 s). No app, com o mesmo
volume, a lista continua em 27 ms (página 1) e 62 ms (última), o painel em 254
ms com 34 MB de heap por pedido e o relatório em 1,2 s com 60 MB.

### 15.7 Achados e correções

1. **Cartão do painel com a busca guardada (tela, ENF-02 passo 5).** O
   cartão e o "Ver todas" do painel agora levam um estado de navegação
   (`SEM_BUSCA`, `paginas/enfermagem/filtros.ts`) que faz a lista começar
   sem a busca, o procedimento e o médico guardados (e os esquece); voltar
   da ficha para a lista continua mantendo a busca (PE4). Regressão:
   `e2e/enfermagem-fluxos.spec.ts`, "ENF-02 passo 5 (achado da etapa
   Integrar)": buscar um nome, voltar ao painel, abrir "Avisar CCIH" — a
   URL tem só `alerta=vermelho`, o campo Buscar vem vazio e o total da lista
   é o número do cartão (XE13); depois, filtrar, abrir a ficha e voltar
   mantém a busca.
2. **XE20, vagas dos cálculos (servidor, medição).**
   `modulos/enfermagem/vagas.ts` (as `Vagas` dos Documentos, carga-01), usado
   pelo painel, pela lista com filtro calculado e pelo relatório; o resto do
   módulo não espera. Sem vaga: 503 com "Há muitas consultas da Busca Fonada
   em andamento. Tente de novo em alguns segundos." e `Retry-After: 5`, log só
   com as contagens das vagas. Regressão: `enfermagem-rotas.test.ts`, "XE20"
   (os três cálculos esperam na fila e saem quando a vaga solta, a lista sem
   filtro calculado não espera; fila cheia e espera demais dão 503 com a
   mensagem e o `no-store`; a vaga volta quando o cálculo termina, quando
   falha e no 422 do teto de PE7) e a medição acima (sem vagas × com vagas).
3. **Recusas das gravações da ficha com erro no log (servidor, log da API
   no roteiro).** O log da API do roteiro (§15.3) tinha um
   `TypeError: Cannot use 'in' operator…` com "Promise errored, but
   reply.sent = true was set" a cada recusa de tentativa, questionário,
   retorno, avaliação ou exclusão (404 e 422). A resposta ia certa (os testes
   passavam), mas a rota seguia: `naFicha` devolvia o `reply` de dentro de uma
   função `async`, e o Reply do Fastify é "thenable" — o `await` espera a
   resposta terminar e dá `undefined`, e o `'tentativa' in r` estourava. Agora
   `naFicha` responde a recusa e devolve um marcador (`RESPONDIDA`), e a rota
   só devolve o `reply`. O log não levava dado de paciente (só a mensagem e a
   pilha), mas cada recusa virava um erro falso no log da produção.
   Regressão: `enfermagem-rotas.test.ts`, "recusas das gravações da ficha (404
   e 422) não deixam erro no log" (as cinco gravações, com id inválido,
   inexistente e recusa de validação; falha com o código anterior, com uma
   linha de erro por recusa). Nenhum outro módulo usa o mesmo padrão
   (conferido por busca em `apps/api/src`).
4. **PDE15 (PHP).** Registrado em §6, com a reprodução; o app já não tem o
   problema.
5. **Testes e2e de outros módulos que dependiam de ordem ou de tempo**
   (só testes, nenhum código de módulo): `documentos-correcoes.spec.ts`
   seg-01 (a auditoria procurada agora é só a do documento do teste, não a
   última do banco, que outro worker podia ter gravado) e web-01 (em vez de
   contar arquivos na pasta compartilhada de uploads, confere que todo
   arquivo novo está ligado a um documento ou versão: nenhum órfão);
   `documentos-listas.spec.ts` e `documentos-interoperacao.spec.ts`, as
   notificações do módulo e da rotina, que contavam as não lidas uns dos
   outros, agora se alternam por uma trava do banco (`comTrava`, em
   `e2e/apoio/banco.ts`, `GET_LOCK` com o nome do banco do e2e) e a rotina
   apaga as notificações que gerou. O "colar" de `interoperacao-php.spec.ts`
   falhava porque, no outro worker, o teste "módulo desativado" de
   `intranet-permissoes.spec.ts` desligava a Intranet no banco
   (`modules.active = 0`) e o editor do PHP abria "Módulo não encontrado ou
   desativado."; os dois testes que desligam um módulo inteiro (Intranet e
   Documentos) agora levam a marca `@modulo-desligado` e rodam num projeto
   próprio do Playwright, que só começa depois de todos os outros
   (`playwright.config.ts`, `dependencies`). O ENF-31 da Enfermagem já
   simulava o módulo desligado só na aba, sem mexer no banco.
6. **Foco no estado do envio dos Documentos (web-12, rodada final).** O
   web-12 de `documentos-correcoes2.spec.ts` falhou na rodada final e na
   repetição do e2e (passava nas rodadas anteriores, com a máquina menos
   carregada): `paginas/documentos/Formulario.tsx` pedia o foco no estado do
   envio num `requestAnimationFrame` depois de um `await` (a leitura de um
   byte do arquivo, web-11); fora do evento do envio, o React desenhava o
   estado depois do quadro, o foco era pedido antes de o `<div>` existir e
   ficava no `<body>` (o botão fica desabilitado) — o leitor de tela não
   anunciava o envio. Agora `flushSync` põe o estado na tela e o foco vai
   em seguida. É código dos Documentos: a correção é a mesma, com o mesmo
   texto, que a frente da etapa 3 já tinha no worktree dela (§15.9).
   Regressão: o próprio web-12 (falhou nas duas execuções antes da
   correção).

### 15.8 Estado final de cada requisito

Depois da revisão 1, o estado dos requisitos que ela tocou está em §16.5;
depois da revisão 2, em §17.5.

"Feito" = no servidor e na tela, coberto pelos testes indicados (siglas de
§13.1 e §14.2: **G**, **F**, **R** do servidor; **Fl**, **Rt**, **Pm** do
e2e; **Amb** = o roteiro no ambiente de testes, §15.3; **Med** = a medição,
§15.6). O detalhe de cada EF está em §13.1 (servidor) e §14.2 (tela).

| Requisitos                             | Estado final                                                                                                                                                    | Testes                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| A. Acesso, menu e roteamento (EF1–EF6) | feito                                                                                                                                                           | R, F (menu), Pm, Amb (ENF-30, ENF-31)       |
| B. Vocabulários e regras (EF7–EF24)    | feito; a janela de vigilância (XE2) e os filtros que batem (XE13) também                                                                                        | G, F, R, Fl, Amb (ENF-08 a ENF-23)          |
| C. Painel (EF25–EF30)                  | feito; o cartão abre a lista sem a busca guardada (§15.7, item 1); numa vaga (XE20)                                                                             | R, Fl (ENF-01, ENF-02 passo 5), Amb, Med    |
| D. Lista de pacientes (EF31–EF36)      | feito; busca fora da URL (XE3); filtro calculado numa vaga (XE20) e com o teto de PE7                                                                           | R, Fl, Pm, Amb (ENF-02), Med                |
| E. Ficha, leitura (EF37–EF46)          | feito; título sem o nome (XE5)                                                                                                                                  | G, R, Fl, Rt, Amb, Med                      |
| F. Ações da ficha (EF47–EF55)          | feito; "0" grava "0" (XE12); 60/90 sem prótese recusado (XE17); exclusão com "EXCLUIR" (XE4); recusas sem erro no log (§15.7, item 3)                           | F, R, Fl, Rt, Amb (ENF-07 a ENF-24, ENF-29) |
| G. Cadastro e edição (EF56–EF63)       | feito; o digitado fica no erro (XE19)                                                                                                                           | F, R, Fl, Rt, Amb (ENF-04 a ENF-06)         |
| H. Importação por CSV (EF64–EF74)      | feito; tudo ou nada, uma por vez, com teto (XE8); leitura corrigida (XE9); arquivo vazio sem 500 (PDE14)                                                        | F, R, Fl, Amb (ENF-27), Med                 |
| I. Relatório (EF75–EF77)               | feito; em lotes, numa vaga (XE20)                                                                                                                               | G, R, Fl, Amb (ENF-25), Med                 |
| J. Roteiro (EF78)                      | feito                                                                                                                                                           | Rt, Amb (ENF-26)                            |
| K. Listas (EF79–EF82)                  | feito                                                                                                                                                           | F, R, Fl, Amb (ENF-28)                      |
| L. Banco e formatos (EF83–EF84)        | feito                                                                                                                                                           | F, R                                        |
| M. Endereços antigos (EF85)            | feito (§15.4)                                                                                                                                                   | R                                           |
| N. O que não existe (EF86)             | conferido: sem rotina, notificação, e-mail nem arquivo guardado (§15.2)                                                                                         | R                                           |
| Divergências XE1–XE23                  | todas no app, cada uma com o teste de §5 (XE21 e XE22 da revisão 1, §16; XE23 da revisão 2, §17)                                                                | §5                                          |
| Padrões PE1–PE9                        | no app como especificados; continuam para o dono confirmar (§4)                                                                                                 | §4                                          |
| Defeitos do PHP PDE1–PDE16             | os corrigidos só no app (PDE1–PDE7, PDE9, PDE13–PDE16) estão corrigidos e testados; os que o app mantém (PDE8, PDE10–PDE12) ficam como no PHP, para o dono (§6) | §6                                          |

### 15.9 O que fica

- **Para o dono**: os padrões de §4 (PE1–PE9); PDE8, PDE11 e PDE12 (regras);
  C14; os números de XE20 (2 vagas, 30 na fila, 30 s; por pessoa, 1 e 2 na
  fila), de XE22 (200 ligações na ficha) e de XE23 (2 000 nomes por
  lista); se o PHP da produção
  precisa de mais `memory_limit` antes do D por causa de PDE15 (depende de
  quantas cirurgias a base tem).
- **Etapa 11**: o roteiro de [`roteiro-enfermagem.md`](roteiro-enfermagem.md)
  no lugar de `docs/roteiro-de-testes/enfermagem.md`; o
  `client_max_body_size` da importação (§12). As colunas de §8 já estão nos
  privilégios desde a revisão 1 (§16).
- **Orquestrador**: como em §12. Os testes e2e de outros módulos que ainda
  dependem de tempo ou de ordem com `--workers=2` (§15.1, rodada final):
  `nucleo-auditoria` "admin global" (espera o próprio login na primeira
  linha da atividade recente, que o outro worker pode ter passado) e o
  "formato escolhido com o cursor parado" de `interoperacao-php` (5 s para
  o aviso com a máquina carregada); não mexi, por serem do núcleo e da
  interoperação. E o `Formulario.tsx` dos Documentos (§15.7,
  item 6): a correção do foco é a mesma, com o mesmo texto, que a frente da
  etapa 3 tem no worktree dela (ainda sem commit quando esta etapa fechou),
  para o merge não conflitar; se ela mudar até o merge, fica valendo a dela.

---

## 16. Revisão, rodada 1

A 1ª revisão leu a etapa por quatro lentes (segurança, fidelidade ao PHP,
telas e carga/publicação) e a verificação independente confirmou 18 achados;
seg1-01 e carga1-01 são o mesmo defeito, tratado uma vez. Todos foram
corrigidos no app novo (fid1-01, carga1-05 e carga1-08 também na
documentação), cada um com um teste que falha sem a correção — provado
reintroduzindo o defeito numa cópia do worktree, rodando o teste e desfazendo
(§16.3). Os revisores não relataram defeito do PHP; o que apareceu na
correção (PDE16, o percentual do PHP 8.4) está em §6 e **não** foi corrigido
no PHP.

### 16.1 O que mudou, por achado

| Achado              | O que foi feito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Teste que cobre                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-01 / carga1-01 | `lerPlanilha` (`importacao.ts`) lê o CSV em tempo linear. Decidir se um campo entre aspas atravessa a quebra de linha (XE9) não relê mais o resto do arquivo a cada registro: `terminaComAspaAberta` percorre a linha uma vez e "em que linha fecha o campo aberto que entra na linha j" é calculado uma vez e guardado (um campo aberto que entra numa linha continua do mesmo jeito venha de onde vier); o campo é montado por fatias (`indexOf`), sem `+=` por caractere. A rota pega a trava da importação (`GET_LOCK`, XE8) **antes** de ler, e a leitura para no primeiro registro acima do teto de 10 000 (PE6): quem chega com outra importação em andamento recebe o 409 sem ler nada, e o arquivo acima do teto é recusado sem ser lido inteiro. A semântica não mudou (a leitura nova foi comparada com a antiga em 20 000 arquivos aleatórios de aspas, delimitadores e quebras, e os diferenciais de importação contra o PHP continuam iguais). Medido na máquina compartilhada carregada: 5 MiB de linhas `x",,"` em 524 ms (antes, a projeção da curva quadrática passava de horas), 5 MiB num registro só com quebras em 843 ms, 10 000 linhas de 500 bytes em 77 ms **Corrigido na revisão 2 (§17):** a trava vinha depois de o corpo inteiro ir para a memória — só a leitura da planilha esperava por ela (carga2-01) —, e o campo entre aspas ainda somava `+=` a cada par de aspas dobradas, numa leitura síncrona (carga2-02). | `unidade/enfermagem-leitura.test.ts` ("seg1-01 / carga1-01": 20 000 linhas `x",,"` e `a"b,"c` em menos de 1 s com o resultado de linha única; quatro vezes as linhas custa bem menos que dezesseis vezes o tempo; com teto, para em 10 001 registros; a quebra entre aspas continua valendo; `terminaComAspaAberta` diz o mesmo que `lerRegistro`); `integracao/enfermagem-rotas.test.ts` ("seg1-01": 10 000 linhas com aspa solta — o laço de eventos do processo nunca fica mais de 1 s sem atender (`monitorEventLoopDelay`), o `/me` de outra sessão responde em menos de 1 s durante a importação e ela termina em menos de 5 s; 40 000 linhas → 422 "mais de 10.000 linhas" em menos de 5 s) |
| seg1-02             | As cinco ações da ficha (tentativa, questionário, retornos, avaliação e exclusão) pedem `ccih.view` além da chave da ação, antes de procurar a cirurgia (`semVer` em `naFicha`), com o 403 de EF5 — como `paciente.php:11`. Quem só tem `ccih.manage` (ou só `ccih.classify`) recebe 403 também com id inexistente, como no PHP (403 antes do 404). O cadastro e a edição continuam só com `ccih.manage` (`editar.php`). Tabela de §3.1 e XE18 corrigidas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `integracao/enfermagem-rotas.test.ts` (perfis "só manage" e "só classify" na matriz de permissões; "seg1-02": oito gestos com 403 e a mensagem de EF5, a linha da cirurgia intacta, nenhuma tentativa; com `ccih.view` junto, grava; a edição com só `ccih.manage` responde 200); `diferencial/enfermagem-fluxos.test.ts` ("seg1-02": o mesmo gesto nos dois lados, 403 × 403, com a cirurgia existente e com id inexistente, as duas linhas intactas)                                                                                                                                                                                                                                             |
| fid1-01             | O app mantém o decimal certo (23 de 80 = "28,8%"), a escolha de `docs/correcoes-php84.md` §3 para os painéis; a diferença com o PHP 8.4 da produção nas metades exatas virou XE21 e o defeito do 8.4, PDE16. EF24, a linha EF24 de §13.1 e o comentário de `percentualBr` corrigidos (o 8.4 não pré-arredonda)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `diferencial/enfermagem-fluxos.test.ts` ("XE21 (fid1-01)": o harness `pct` com 23/80, 41/80, 29/400 e 0,45, e o relatório de ponta a ponta com 23 de 80 cirurgias com vigilância e ISC num mês, asseridos conforme a versão do `PHP_BIN`: no 8.4, PHP "28,7%" × app "28,8%"; no 8.3, iguais). Rodado com o 8.3 e com o 8.4                                                                                                                                                                                                                                                                                                                                                                         |
| fid1-02             | `textoDoArquivo` tira o BOM (EF BB BF) **antes** de decidir a codificação, e `normalizarCabecalho` descarta o "ï»¿" no começo do primeiro cabeçalho (arquivo salvo em UTF-8 depois de aberto como Latin-1), como o `$norm` do PHP. Agora é igual ao PHP, não divergência                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `unidade/enfermagem-leitura.test.ts` ("fid1-02": cabeçalho reconhecido e "JOSÉ" decodificado; o "ï»¿" sai só do começo; BOM com UTF-8 válido não muda nada); `diferencial/enfermagem-fluxos.test.ts` ("fid1-02": o mesmo arquivo nos dois lados, a mesma linha gravada)                                                                                                                                                                                                                                                                                                                                                                                                                            |
| web1-01             | A ficha é lida quando abre e depois de cada gravação, nunca sozinha (sem `refetchOnWindowFocus`/`refetchOnReconnect`, `staleTime: Infinity`, como Documentos e Intranet); a página de erro só aparece quando não há ficha na tela. O que foi digitado nos formulários da ficha conta como "algo por salvar" para a faixa de sessão (`registrarAlteracoes`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | e2e `enfermagem-revisao1.spec.ts` ("web1-01": sair em outra aba e voltar à aba — a ficha e o questionário digitado ficam, a faixa de sessão aparece, nenhuma releitura; entrar de novo e "Continuar" mantém o texto. 502 na ficha ao voltar para a aba e a rede que cai e volta: nenhuma releitura, o digitado fica)                                                                                                                                                                                                                                                                                                                                                                               |
| web1-03             | Na edição, as opções e a ficha não são relidas sozinhas (foco, rede); "Carregando" só até a leitura de quando a tela abre (`isFetchedAfterMount`), e a página de erro só sem dados                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | e2e "web1-03" (rede cai e volta e 502 nas opções ao voltar para a aba: o nome e o celular digitados ficam, nenhuma releitura, nenhum "Erro 502")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| web1-02             | Quando a subida chega a 100%, "Cancelar envio" sai da tela e fica "Gravando a importação… não feche a página." até o resultado (o servidor grava tudo ou nada e não observa a conexão: cancelar ali só esconderia um resultado gravado). §3.1 ("Cancelar a importação") atualizado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | e2e "web1-02" (o arquivo sobe inteiro e o servidor fica parado na gravação — a lista de procedimentos travada por outra conexão, `LOCK TABLES`: o texto aparece, o botão não; destravada, o resultado chega com as 3 cirurgias. Parar o pedido no Playwright não serve: o corpo não sobe e o progresso fica em 0)                                                                                                                                                                                                                                                                                                                                                                                  |
| web1-04             | O X do selo "Retorno de 60/90 dias vencido" tira o filtro na hora (URL, consulta e contagem); o filtro deixou de ser estado do formulário                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | e2e "web1-04" (depois do X, a URL sem `retorno=`, o selo some e o título muda de contagem)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| web1-05             | O campo do EXCLUIR tem `autocapitalize="characters"`, `autocorrect="off"` e `spellcheck=false`; com "Excluir" (só a caixa difere), o campo fica inválido e diz "Digite EXCLUIR em letras maiúsculas." (`aria-describedby`). A regra continua exata (PE3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | e2e "web1-05" (os três atributos; "Excluir" deixa o botão desabilitado e mostra a dica; "EXCLUIR" habilita e a dica some)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| web1-06             | O botão de ativar/inativar das listas perdeu o `aria-pressed` (fica o rótulo de ação, "Inativar"/"Ativar")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | e2e "web1-06" (nenhum botão com `aria-pressed`; a árvore de acessibilidade sem "[pressed]")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| carga1-02           | A ficha devolve as 200 tentativas mais recentes (`TENTATIVAS_NA_FICHA`) e o total (`totalTentativas`); a tela mostra "Mostrando as 200 ligações mais recentes de N." e o diálogo da exclusão conta todas. Status e alerta continuam calculados com todas: as tentativas das regras vêm agrupadas no banco por fase, data, resultado (pelos bytes, `CAST(resultado AS BINARY)`: nem a caixa nem um espaço no fim se confundem, como na comparação estrita do PHP — o agrupamento pela colação `utf8mb4_bin`, PAD SPACE, juntava "faleceu " com "faleceu" e o óbito podia sumir; achado ao conferir a correção) e sucesso, cada grupo no máximo 3 vezes, com o total à parte para o `tent_total` — as regras só perguntam se há um resultado, se houve sucesso e se são 3 ou mais na fase d30 depois do marco, então o derivado é o mesmo. O agrupamento vale também para painel, lista e relatório (a memória fica presa ao número de grupos, não ao de linhas). XE22 **Corrigido na revisão 2 (§17):** com tentativas distintas o número de grupos acompanha o de linhas (207 mil distintas levavam a ficha a ~5,5 s); as regras passaram a um agregado de uma linha por cirurgia (carga2-03).                                                                                                                                                                                                                                                       | `integracao/enfermagem-rotas.test.ts` ("carga1-02": 5 000 tentativas com observação de 400 caracteres — resposta abaixo de 200 KB, as 200 mais recentes em ordem, o total e o derivado igual ao da lista inteira; "o agrupamento das tentativas não junta textos que o PHP distingue": "faleceu ", "Faleceu" e "faleceu" no mesmo dia continuam três grupos e o alerta vermelho do óbito fica); `diferencial/enfermagem-golden.test.ts` (o derivado das tentativas agrupadas é o da lista inteira em todos os casos e datas do golden; `enf_contar` com o total); e2e "carga1-02" (250 ligações: 200 na lista, "250" no selo e no diálogo)                                                         |
| carga1-03           | Antes da fila do processo (2 vagas, 30 na fila), cada pessoa tem 1 cálculo por vez e até 2 esperando a vez dela (`VagasPorPessoa`, `CALCULOS_POR_PESSOA_NA_FILA`); acima disso, 503 na hora. Quem fecha a conexão enquanto espera sai sem calcular (a resposta do Node é observada), e o cálculo não roda se a conexão fechou no instante em que a vaga chegou. A posição na fila do processo só é devolvida quando a vez chega (as `Vagas` dos Documentos não tiram ninguém do meio da fila) — até lá a vez da pessoa também fica presa, então abrir e fechar pedidos não enche a fila de todos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `integracao/enfermagem-rotas.test.ts` ("carga1-03": 40 cálculos de uma pessoa — 1 roda, 2 esperam, 37 recusados — e outra pessoa pega a outra vaga na hora; quem fecha a conexão na espera sai sem calcular e as vagas voltam; pelo HTTP, o 4º cálculo da mesma sessão recebe 503 e outra sessão abre o painel normalmente)                                                                                                                                                                                                                                                                                                                                                                        |
| carga1-04           | As quatro tabelas `enf_*` ganharam em `webapp-privilegios.txt` os privilégios por coluna (antes, `-`), levantados pelo próprio MariaDB, e o comentário da lista foi corrigido. Assim o e2e com o usuário de produção (o `webapp-testar` do ensaio local, `E2E_API_DB_USER`) não fica vermelho na Enfermagem depois do merge                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `integracao/usuario-do-banco.test.ts` ("Enfermagem (carga1-04/05)": só por coluna, sem ler quem gravou, tentativas só acrescentadas; com esse usuário, todos os gestos do módulo — listas, cadastro, ficha, edição, tentativa, questionário, retornos, avaliação, painel, lista, relatório, modelo, importação, exclusão — respondem, e reescrever `created_by` ou apagar tentativa por fora da cascata é recusado); o ensaio local (§16.6)                                                                                                                                                                                                                                                        |
| carga1-05           | §8 e §15.5 corrigidos: o INSERT do Drizzle cita todas as colunas de `enf_cirurgias` e `enf_tentativas` (INSERT em todas); o upsert dos procedimentos exige UPDATE em todas as colunas do INSERT, inclusive `nome`, e — achado nesta correção — SELECT em `prazo_padrao`, que o UPDATE lê por `VALUES()` (sem ele, salvar procedimento dava 500 mesmo com o UPDATE em `nome`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | os mesmos de carga1-04 (a lista confere INSERT = todas as colunas, UPDATE ⊇ INSERT e SELECT das colunas do `VALUES()` no procedimento)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| carga1-06           | `sugestoesDeMedicos` junta por `Set` (linear) e codifica cada nome uma vez antes de ordenar; a saída é a mesma                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `unidade/enfermagem-leitura.test.ts` ("carga1-06": a mesma lista do algoritmo antigo com caixa, vazios, repetidos, números e acentos; 40 000 + 40 000 nomes em menos de 1,5 s — medido: ~110 ms agora, ~30 s com o `includes`; com 10 000 + 10 000 o antigo levava ~0,4 s e passaria)                                                                                                                                                                                                                                                                                                                                                                                                              |
| carga1-07           | O painel percorre a janela em lotes de 1 000 por id (`percorrerJanelaDoPainel`), guardando só os contadores e os primeiros itens de cada lista; a fila é aparada a cada 4 vezes o tamanho mostrado, com a mesma ordem estável do PHP ("Ligar a partir de"; no empate, "ligar" antes de "em andamento", cada grupo por id)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `integracao/enfermagem-rotas.test.ts` ("carga1-07": 2 500 cirurgias na janela — nenhuma consulta do pedido traz mais de 1 000 linhas, e os números e as listas são os da conta com a janela inteira na memória)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| carga1-08           | §3.5 e os dois comentários de `rotas.ts` dizem o que vale hoje: o Node recusa acima de 6 MiB pelo `Content-Length`; o Nginx preparado herda os 72 MB de `/app/` e o bloco de 6 MiB fica para a etapa 11 (§12)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `unidade/implantacao.test.ts` ("Nginx × importação da Enfermagem (carga1-08)": sem bloco próprio no Nginx, o teto do Node é menor que o herdado; o documento e os comentários não falam de um "6 MiB na rota" que não existe)                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

### 16.2 Decisões

- **seg1-02, no módulo:** a conferência de `ccih.view` fica em `naFicha`; o
  `config.perm` em lista continua "qualquer uma". Uma forma de declarar
  "todas as chaves" no núcleo fica para quando outro módulo precisar.
- **carga1-02, os números:** 200 ligações na ficha (uma ficha real tem
  dezenas) e grupos de até 3 repetições; recusar tentativa nova acima de um
  teto mudaria regra de negócio e não foi feito. A ficha não entra nas vagas
  de XE20: com o teto, ela lê no máximo 200 linhas e os grupos. (Revisão
  2: os grupos não tinham teto com tentativas distintas; o agregado de
  carga2-03 lê uma linha por cirurgia, §17.)
- **carga1-03, os números:** 1 cálculo por pessoa e 2 na fila dela, no
  catálogo (`CALCULOS_POR_PESSOA_NA_FILA`); para o dono confirmar com os de
  XE20.
- **web1-02, a gravação fica:** cancelar só enquanto o arquivo sobe; depois
  dos 100%, desfazer a transação quando o socket fecha trocaria "o que
  chegou é gravado" (o PHP também grava o que recebeu) por uma corrida com o
  COMMIT. A tela diz que está gravando.
- **web1-05:** a comparação continua exata (PE3); a dica e os atributos não
  mudam a regra.
- **fid1-01:** o valor do app fica (o decimal certo); corrigir o PHP 8.4 fica
  para o orquestrador (PDE16).
- **carga1-04:** os privilégios foram concedidos já (a primeira saída do
  achado), em vez de pular os specs da Enfermagem no modo externo.

### 16.3 Prova: os testes falham com o defeito

Cada defeito foi reintroduzido numa cópia do worktree (o mesmo código, com
só aquele trecho voltado ao que era), o teste que o cobre rodou nela e a
cópia foi desfeita. Resultado (saída real do vitest e do Playwright):

| Achado              | O que voltou na cópia                                                                                                             | Teste e falha                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-01 / carga1-01 | a leitura de antes (`lerRegistro(…, true) ?? lerRegistro(…, false)` em cada linha)                                                | unidade: 2 falhas — `x",,"`: "expected 33212 to be less than 1000" (20 000 linhas levaram 33 s); 40 000 linhas custaram 134 s contra o teto de 10× as 10 000. Integração: o laço de eventos ficou 6 283 ms sem atender ("expected 6283 to be less than 1000")                                                                                                                                                                                                                                                                                                                                   |
| seg1-02             | sem a conferência de `ccih.view` (`semVer`)                                                                                       | integração: "soManage POST /cirurgias/3/tentativas: expected 200 to be 403"; diferencial: "somanage tentativa: expected [403, 200] to deeply equal [403, 403]"                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| fid1-01             | o percentual como o `number_format` do 8.4 (sem pré-arredondar)                                                                   | diferencial "XE21", com o 8.4 e com o 8.3: "expected ['28,7%', '51,2%', '7,2%', '45,0%'] to deeply equal ['28,8%', '51,3%', '7,3%', '45,0%']" e, no relatório, "expected ['28,7%', '28,7%'] to deeply equal ['28,8%', '28,8%']". (Antes desta correção, o caso de borda não existia: o diferencial passava com o 8.4.)                                                                                                                                                                                                                                                                          |
| fid1-02             | o BOM tirado só depois de decodificar, e sem descartar o "ï»¿" do cabeçalho                                                       | unidade: "expected 'idatadacirurgia' to be 'datadacirurgia'" e o cabeçalho não reconhecido; diferencial com o 8.4: "expected { linhas: [] } to deeply equal { linhas: [ {…} ] }" (o app não gravou a linha que o PHP gravou)                                                                                                                                                                                                                                                                                                                                                                    |
| carga1-02           | a ficha com todas as tentativas (`tentativasDaFicha` sem limite); o grupo pela colação `utf8mb4_bin`                              | integração: "expected 2481126 to be less than 200000" (2,4 MB de resposta com 5 000 tentativas); "o agrupamento…": "expected ['Faleceu', 'faleceu ', 'faleceu '] to deeply equal ['Faleceu', 'faleceu', 'faleceu ']" (o grupo PAD SPACE juntava "faleceu" com "faleceu ")                                                                                                                                                                                                                                                                                                                       |
| carga1-03           | sem a fila por pessoa e sem a desistência                                                                                         | integração: 3 falhas — "expected 2 to be 1" (a mesma pessoa pegou as duas vagas), "expected { recusa: 'lotado' } to deeply equal { recusa: 'desistiu' }" e, pelo HTTP, "expected 200 to be 503" no 4º cálculo da mesma sessão                                                                                                                                                                                                                                                                                                                                                                   |
| carga1-04           | as quatro tabelas `enf_*` com `-` em `webapp-privilegios.txt`                                                                     | `usuario-do-banco.test.ts`: 2 falhas — "enf_cirurgias: a rota lê: expected undefined to be defined" e, com o usuário de produção, "POST /listas/procedimentos: … expected 500 to be 200"                                                                                                                                                                                                                                                                                                                                                                                                        |
| carga1-05           | a tabela antiga de §8 (INSERT sem `id`, UPDATE do procedimento sem `nome`)                                                        | `usuario-do-banco.test.ts`: 2 falhas — a lista de colunas do INSERT com uma a menos e "POST /listas/procedimentos: … expected 500 to be 200"                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| carga1-06           | o `includes` por nome e a ordenação que codifica a cada comparação                                                                | unidade: "expected 6051 to be less than 1500" (40 000 + 40 000 nomes; o teste de antes, com 10 000 + 10 000 e teto de 1 s, passava com o defeito — 0,4 s — e foi trocado)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| carga1-07           | o painel com a janela inteira numa consulta só                                                                                    | integração: "expected 2504 to be less than or equal to 1000" (uma consulta trouxe as 2 504 cirurgias)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| carga1-08           | o comentário "o Nginx usa 6 MiB" de volta em `rotas.ts`                                                                           | `implantacao.test.ts`: "expected '/** * Rotas autenticadas…' not to match /o Nginx usa 6 MiB…/"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| web1-01 … web1-06   | as cinco telas da Enfermagem como em HEAD (`Ficha`, `FormularioCirurgia`, `Importar`, `Listas`, `Pacientes`), com a API corrigida | e2e `enfermagem-revisao1.spec.ts`: 8 de 8 falham, cada um pelo motivo do achado — web1-01 (sessão): a ficha foi relida ao voltar para a aba ("Expected: 0, Received: 1"); web1-01 (502): duas releituras com 502; web1-03: o campo "Paciente" sumiu (o formulário foi trocado); web1-02: "Gravando a importação…" não aparece; web1-04: depois do X a URL continua "?retorno=vencido"; web1-05: `autocapitalize` vazio em vez de "characters"; web1-06: `aria-pressed="true"`; carga1-02: "Mostrando as 200 ligações mais recentes de 250." não aparece. Com as telas corrigidas, 8 de 8 passam |

Ao conferir as provas apareceram três testes que não pegavam o defeito e
foram trocados: carga1-06 (o tamanho), fid1-01 (a primeira tentativa de
reintroduzir o 8.4 multiplicava por 1 000, e 23/80 × 1 000 dá 287,5 exato
em ponto flutuante; com `(v * 100).toFixed(1)`, que usa o decimal exato do
double como o 8.4, o teste falha) e seg1-01 na integração (o `/me` podia
cair antes ou depois do trecho travado; agora o laço de eventos é medido
por fora). E dois testes do e2e falhavam com a correção, por causa do
próprio teste: o web1-02 parava o pedido no Playwright (com o pedido
parado o corpo não sobe e o progresso não passa de 0; agora a gravação é
que fica parada, com a tabela de procedimentos travada por outra conexão)
e o web1-01 com 502 não aceitava o erro de console da conferência de sessão
que cai no instante sem rede. Na rodada completa (§16.6), o web1-01 da
sessão falhou uma vez esperando o "Continuar": com a máquina carregada, a
conferência da sessão já tinha visto a entrada nova e tirado a faixa
sozinha, com o texto na tela. O teste passou a aceitar os dois caminhos (a
faixa sai sozinha ou pelo "Continuar") e continua exigindo o texto
digitado e, ao voltar para a aba, nenhuma releitura da ficha.

### 16.4 Divergências e defeitos novos

- **XE21** (fid1-01): o percentual nas metades exatas com o decimal certo; o
  PHP 8.4 da produção perde 0,1 ponto (§5).
- **XE22** (carga1-02): a ficha com as 200 ligações mais recentes e o total
  (§5).
- **XE18** e **XE20** ganharam a conferência de `ccih.view` nas ações da
  ficha (seg1-02, agora igual ao PHP) e a fila por pessoa com a desistência
  (carga1-03).
- **PDE16** (PHP): o `number_format` do 8.4 no `enf_pct` (§6). Não corrigido
  no PHP.
- fid1-02 deixou de ser diferença: o BOM com o resto em Windows-1252 dá o
  mesmo resultado nos dois lados.

### 16.5 Estado final dos requisitos afetados

| Requisitos                                      | Estado final                                                                                                                                                            | Testes                                           |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| EF5 e F. Ações da ficha (EF47–EF55)             | feito; `ccih.view` e a chave da ação, como o PHP (seg1-02); recusas sem erro no log (§15.7)                                                                             | R (matriz e "seg1-02"), F ("seg1-02")            |
| EF24 (formatos)                                 | feito; o percentual do 8.3, o decimal certo; no 8.4 difere nas metades exatas (XE21, PDE16)                                                                             | F ("XE21")                                       |
| C. Painel (EF25–EF30)                           | feito; em lotes de 1 000 (carga1-07), numa vaga com fila por pessoa (XE20)                                                                                              | R ("carga1-07", "XE20", "carga1-03")             |
| D. Lista (EF31–EF36) e I. Relatório (EF75–EF77) | feito; tentativas agrupadas no banco (carga1-02); cálculos com fila por pessoa (carga1-03); relatório com XE21                                                          | R, G, F ("XE21")                                 |
| E. Ficha, leitura (EF37–EF46)                   | feito; 200 ligações e o total (XE22); a tela não some nem perde o digitado quando a releitura falharia (web1-01)                                                        | R ("carga1-02"), G, e2e ("carga1-02", "web1-01") |
| G. Cadastro e edição (EF56–EF63)                | feito; a edição não perde o digitado com a rede ou a aba (web1-03)                                                                                                      | e2e ("web1-03")                                  |
| H. Importação (EF64–EF74)                       | feito; leitura linear, trava antes de ler, teto sem ler o arquivo inteiro (seg1-01); BOM com Windows-1252 igual ao PHP (fid1-02); "Gravando…" depois dos 100% (web1-02) | U, R ("seg1-01"), F ("fid1-02"), e2e ("web1-02") |
| D (XE13)                                        | feito; o X do selo tira o filtro na hora (web1-04)                                                                                                                      | e2e ("web1-04")                                  |
| K. Listas (EF79–EF82)                           | feito; botão sem `aria-pressed` (web1-06); sugestões de médicos lineares (carga1-06)                                                                                    | U ("carga1-06"), e2e ("web1-06")                 |
| L. Banco (EF83–EF84) e §8                       | feito; GRANT por coluna na lista, conferidos pelo MariaDB (carga1-04/05)                                                                                                | `usuario-do-banco.test.ts`, ensaio local         |
| Exclusão (XE4/PE3)                              | feito; o campo do EXCLUIR sem autocorreção e com a dica da caixa (web1-05); o diálogo conta todas as ligações                                                           | e2e ("web1-05", "carga1-02")                     |

(**U** = `unidade/enfermagem-leitura.test.ts`; as outras siglas como em §15.8.
O estado de C, D, E, F, G, H, I, K e M mudou na revisão 2: §17.5.)

### 16.6 Rodada completa e ensaio local

No worktree com todas as correções, cada comando pesado por `pesado.sh`
(a trava de vagas da máquina compartilhada). Saída real:

| Comando                                                  | Resultado                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                                         | código 0                                                                                                                                                                                                                                                                                                                                                                               |
| `pnpm lint`                                              | código 0 ("All matched files use Prettier code style!")                                                                                                                                                                                                                                                                                                                                |
| `pnpm verificar:permkeys`                                | código 0 ("catalogo.gerado.ts em dia (8 módulos, 248 permissões)")                                                                                                                                                                                                                                                                                                                     |
| `pnpm test`                                              | shared 88, db 90 e documentos 82 passaram; api: 1 183 passaram e 15 pulados (as medições da Enfermagem e do núcleo, que só rodam quando pedidas), código 0. Na primeira vez, 7 falharam, todos em `medir-documentos.test.ts`, que recusa banco cujo nome não tem um segmento de teste ("não parece de teste") — sem relação com a Enfermagem; repetido num banco com o segmento `test` |
| `pnpm e2e --workers=2`                                   | 186 passaram; 1 falha do núcleo, sem relação com a Enfermagem (abaixo)                                                                                                                                                                                                                                                                                                                 |
| `php tests/caracterizacao/verificar.php --banco=…_carac` | "OK: 7 alvo(s) idênticos ao golden (346 divergência(s) aprovada(s) em excecoes.json)"                                                                                                                                                                                                                                                                                                  |
| `bash -n` nos 12 scripts de `deploy/vps`                 | código 0                                                                                                                                                                                                                                                                                                                                                                               |
| `shellcheck -x` nos mesmos                               | código 0, sem aviso                                                                                                                                                                                                                                                                                                                                                                    |

**O e2e completo rodou duas vezes.** Na primeira, 186 passaram, 1 falhou e
2 não rodaram (os do projeto `modulo-desligado`, que só começa quando o
`chromium` passa inteiro): a falha era o web1-01 da sessão, que esperava o
"Continuar" quando a faixa já tinha saído sozinha (§16.3; corrigido no
teste). Na segunda, com o teste corrigido, os 8 de
`enfermagem-revisao1.spec.ts` e todos os outros da Enfermagem passaram: 186
passaram, 1 falhou e os mesmos 2 não rodaram. A falha foi em
`nucleo-auditoria.spec.ts`: a "atividade recente" esperava o login do admin
na primeira linha e achou um `intranet.document_update` gravado no mesmo
instante pelo outro worker — corrida do teste do núcleo com dois workers,
sem relação com a Enfermagem (o arquivo e o núcleo não mudaram nesta
correção, e ele passou na primeira rodada). Repetidos à parte, no mesmo
build: `nucleo-auditoria.spec.ts` com `enfermagem-revisao1.spec.ts`, 11 de
11; os 2 do `modulo-desligado`, 2 de 2.

Os testes da correção também rodaram um por um: `unidade/enfermagem-leitura`
10/10, `implantacao` 48/48, `enfermagem-rotas` 44/44, `usuario-do-banco`
16/16, `enfermagem-golden` 6/6 e `diferencial/enfermagem-fluxos` 31/31 com o
PHP 8.4 e 31/31 com o 8.3.

**Ensaio local do VPS** (`deploy/vps/ensaio/ensaio-local.sh`, por
`ensaio.sh`): `subir --recriar-banco`, `validar`, `webapp`,
`webapp-testar`, `parar` e `limpar`, todos com código 0. O `webapp-testar`
rodou o e2e inteiro pelo Nginx do ensaio, com o usuário de banco de
produção (os GRANT de `webapp-privilegios.txt`, carga1-04/05): 174
passaram e 15 foram pulados (os que o modo externo não roda, entre eles
três de `enfermagem-revisao1.spec.ts`); os 39 da Enfermagem que rodam
nesse modo passaram com esse usuário. O ensaio rodou de uma cópia do
worktree em `/srv`, porque o usuário `deploy` não atravessa a pasta de
rascunho da máquina de trabalho (a primeira tentativa, direto do
worktree, parou nisso antes de subir o Node); a cópia foi apagada depois.

## 17. Revisão, rodada 2

A 2ª revisão leu a etapa pelas mesmas quatro lentes e a verificação
independente confirmou 12 achados: seg2-01, fid2-01, fid2-02, web2-01 a
web2-05 e carga2-01 a carga2-04. Todos foram corrigidos no app, cada um com
um teste que falha sem a correção — provado voltando o defeito no worktree,
rodando o teste e desfazendo (§17.3). Os revisores não relataram defeito do
PHP e nenhum apareceu na correção (§6); fica uma nota para a etapa do núcleo
(§17.4). O `deploy/vps` não mudou.

### 17.1 O que mudou, por achado

| Achado    | O que foi feito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Teste                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg2-01   | `/opcoes` e `/listas` mandam no máximo `TETO_NOMES_POR_RESPOSTA` (2 000, no catálogo) de cada lista, cortados no banco (`procedimentos(db, …, limite)`, `medicos(db, limite)` e `nomesDeMedicos(db, teto)`, este com `DISTINCT … LIMIT` nos nomes usados nas cirurgias), com `procedimentosCortados` e `medicosCortados` nas opções e `totais` nas Listas. As duas rotas passam por `umaLeituraPorVez` (`vagas.ts`): quem pede durante uma leitura espera a seguinte, que serve a todos os que chegaram nesse meio-tempo — cada pedido recebe dados lidos depois da sua chegada (a tela que acabou de gravar vê a gravação) e 32 aberturas juntas fazem no máximo duas leituras; as consultas de cada leitura vão em sequência, numa conexão. Na tela, com os médicos cortados, o filtro de médico da lista vira campo de texto com as sugestões que vieram, o cadastro avisa que as sugestões mostram os primeiros 2 000 (o nome continua livre, como no PHP) e as Listas dizem quantos há e quantos aparecem (XE23) | integração `enfermagem-carga.test.ts` ("seg2-01": 100 000 médicos de ~150 caracteres na lista e outros 100 000 nas cirurgias; 32 `/opcoes` e 32 `/listas` juntos — todos 200, no máximo 2 000 nomes com o aviso do corte e o total, maior resposta abaixo de 1 MiB, menos de 150 MB a mais no processo, o laço de eventos nunca parado 1 s e no máximo 4 leituras de `enf_medicos`)                                                                                                                      |
| fid2-01   | `dataPadrao` (`rotas.ts`): o padrão dos campos de data do formulário (contato do questionário, retornos de 60 e 90 dias) só é a data gravada quando ela é de calendário (`dataDeCalendario`, agora exportada de `regras.ts`); a zerada (`0000-00-00`) ou ilegível vira hoje — o que o mesmo clique em "Salvar" grava no PHP (o navegador descarta o `value="0000-00-00"`, o campo vai vazio e o `$dataPost` de `paciente.php:46-68` grava hoje). Na tela, `dataDoCampo` (`Ficha.tsx`) também confere a data de calendário, e o questionário e o retorno começam com `dataDoCampo(…) \|\| dataMaxima`                                                                                                                                                                                                                                                                                                                                                                                                                  | integração `enfermagem-rotas.test.ts` ("fid2-01": contato, 60 e 90 dias zerados — o padrão é hoje e "Salvar" sem tocar no campo grava hoje); e2e `enfermagem-revisao2.spec.ts` ("fid2-01": questionário e retorno de 60 dias com a data zerada no banco abrem com hoje e gravam)                                                                                                                                                                                                                         |
| fid2-02   | `enderecosAntigosDaEnfermagem` baixa o `page` com `minusculasAscii` (de `regras.ts`) em vez de `toLowerCase()`: "İ" (U+0130) não vira "i", como no `strtolower` do PHP 8, e o endereço fica sem destino (404), como no PHP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | integração `enfermagem-rotas.test.ts` ("fid2-02": `page` com "İ" → nenhum destino)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| web2-01   | `FormularioCirurgia.tsx` registra "algo por salvar" desde a primeira mudança num campo (`onChangeCapture` no formulário; zerado ao gravar, antes de navegar), e as Listas enquanto há um nome digitado e não adicionado. `sessao.ts` ganhou o texto por tela (`registrarAlteracoes(sujo, aviso)`, `avisoDeSaida()`): o cadastro, a edição, a ficha e as Listas usam "Há alterações não salvas nesta tela. Sair mesmo assim?"; os editores de documento continuam com o texto deles. "Sair" (`Shell.tsx`) e "Ir para a tela de entrada" (`AvisoDeSessao.tsx`) perguntam com o texto da tela que tem algo por salvar. Na junção com o branch principal (24/12/2026) o texto por tela passou a usar a API do principal: `registrarAlteracoes(sujo, AVISO_ALTERACOES_DA_TELA)` e `avisoDeAlteracoes()`, em `sessao.ts`; `avisoDeSaida()` não existe mais, e o comportamento é o mesmo                                                                                                                                     | e2e "web2-01" (4 testes: cadastro e edição com outra pessoa entrando em outra aba — a faixa aparece e o digitado fica; "Ir para a tela de entrada" pergunta e "Cancelar" mantém o cadastro; "Sair" pergunta no cadastro, na ficha e nas Listas, com o texto da tela)                                                                                                                                                                                                                                     |
| web2-02   | Na troca de pessoa (`definirAoTrocarDePessoa`, `main.tsx`) os filtros de texto da lista são esquecidos antes de as consultas recomeçarem; a lista remonta por pessoa (`key` = id de quem está no `/me`); a consulta se recusa a sair com texto de outra pessoa (`filtrosValemPara`) e é cancelada pelo `AbortSignal` (o `api.post` passou a aceitar o sinal, então a repetição do POST pela renovação do CSRF não leva o texto antigo). A lista não se relê mais no foco da aba (`refetchOnWindowFocus: false`): relê quando o `/me` é conferido de novo, já com a pessoa certa                                                                                                                                                                                                                                                                                                                                                                                                                                       | e2e "web2-02" (lista filtrada por um nome; outra pessoa entra no mesmo navegador: o campo fica vazio e nenhum POST da consulta leva o nome)                                                                                                                                                                                                                                                                                                                                                              |
| web2-03   | O título da ficha e os links das filas do painel (ligações do dia, alertas vermelhos, retornos) trocaram `text-truncate` por `portal-quebra`: o nome comprido quebra a linha e aparece inteiro, sem rolagem lateral                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | e2e "web2-03" (390 px: título da ficha sem corte e dentro da tela, nenhum link da fila cortado, sem rolagem lateral)                                                                                                                                                                                                                                                                                                                                                                                     |
| web2-04   | Os formulários da lista (`FormularioDeFiltros`) e do relatório não remontam mais a cada aplicar (sem `key`; os campos acompanham a URL quando ela muda) e o foco fica no controle usado — no X do selo e no "Todas as datas" da nota, que somem, vai para a caixa "Todas as datas". Regiões `role="status"` anunciam "N pacientes encontrados" ("1 paciente encontrado", "Nenhum paciente encontrado") e "Relatório de <mês> de <ano>"; o relatório mostra o anterior enquanto o novo chega (`keepPreviousData`, `aria-busy`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | e2e "web2-04" (Enter na busca, "Filtrar", X do selo e "Atualizar" do relatório pelo teclado: o foco no controle e o anúncio)                                                                                                                                                                                                                                                                                                                                                                             |
| web2-05   | `useGravar` (`Ficha.tsx`) espera a releitura da ficha depois de gravar e confere se ela veio (estado `success` com `dataUpdatedAt` novo). Se não veio, a ficha mostra um aviso fixo (`role="alert"`, "Gravado, mas não foi possível atualizar a ficha.", com o detalhe) e "Recarregar", e os formulários da ficha ficam num `<fieldset disabled>` até a releitura dar certo; se ela falhar de novo, "Ainda não foi possível atualizar; tente de novo em alguns segundos."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | e2e "web2-05" (GET da ficha em 502 depois do POST da tentativa e do PUT da avaliação: aviso, "Registrar" desabilitado, uma só tentativa no banco; "Recarregar" com a rede de volta tira o aviso e mostra a ligação)                                                                                                                                                                                                                                                                                      |
| carga2-01 | A importação decide antes de ler o corpo: primeiro a vaga do processo (uma importação por processo), depois a trava do banco (`GET_LOCK`, XE8); ocupado, 409 com `connection: close` sem que o multipart seja lido. O arquivo aceito vai para um buffer do tamanho do teto, alocado uma vez (`lerArquivo`), em vez de pedaços + `concat`. O comentário de `rotas.ts`, que dizia "trava antes de ler", foi corrigido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | integração `enfermagem-carga.test.ts` ("carga2-01": 40 envios de 5 MiB ao mesmo tempo com a trava ocupada — todos 409 com `connection: close` e menos de 40 MB de buffers no pico; com uma importação em andamento no processo, as outras recebem 409 sem ler o corpo e a primeira termina; a importação normal continua)                                                                                                                                                                                |
| carga2-02 | `lerPlanilha` passou a ser assíncrona e cede o laço de eventos (`setImmediate`) a cada ~4 ms de trabalho seguido (`Relogio`, `FATIA_MS`); as linhas são recortadas uma a uma (`Linhas`, sem o `split` que criava milhões de textos de uma vez), cada linha é percorrida uma vez (os campos e "terminou com aspa aberta?" juntos), só os campos até a última coluna da planilha são montados, e o campo entre aspas sai por corridas de aspas, em pedaços de 256 KiB com `split`/`join` nativos — sem `+=` por par de aspas dobradas. A semântica é a mesma: comparada com a leitura de antes em 4 400 arquivos aleatórios (aspas, delimitadores, quebras) e 8 campos gigantes de borda, nenhuma diferença. **Corrigido na correção das correções (§18):** cada campo além dos guardados olhava adiante pela linha inteira — uma linha de vírgulas com uma aspa no fim era quadrática                                                                                                                                  | unidade `enfermagem-leitura.test.ts` ("carga2-02": nenhum trecho síncrono passa de 300 ms nos piores arquivos de 5 MiB; o resultado é o de uma leitura sem interrupção); integração `enfermagem-carga.test.ts` ("carga2-02": durante 10 envios seguidos de 5 MiB de aspas, o `/auth/me` de outra sessão com p95 abaixo de 250 ms e o laço nunca parado 300 ms; §17.2)                                                                                                                                    |
| carga2-03 | As regras leem um agregado por cirurgia (`tentativasEmBloco`, `tentativasParaRegras`): o banco devolve, numa linha por cirurgia, quantas tentativas d30 há depois do marco, a data do primeiro sucesso entre elas, um resultado que encerra (bytes iguais a um da configuração) e se alguém relatou óbito, e a lista que as regras precisam é refeita disso (`tentativasDoAgregado`). A cirurgia com data de tentativa fora do calendário, ou cuja data do marco o banco some diferente do app, volta ao caminho exato de antes (`tentativasAgrupadas`). A ficha faz as três consultas em sequência (uma conexão do pool, não três). Vale para ficha, painel, lista e relatório                                                                                                                                                                                                                                                                                                                                       | integração `enfermagem-carga.test.ts` ("carga2-03": ficha de uma cirurgia com 200 000 tentativas distintas em menos de 1 s e com menos de 20 MB a mais; equivalência — 160 cirurgias aleatórias, com datas zeradas, mês ou dia 0, caixa e espaço no resultado, em 4 configurações e 3 dias: status, alerta, retornos, total e a data do C10 iguais aos da lista inteira, mais de 100 delas pelo agregado); `diferencial/enfermagem-golden.test.ts` (o derivado é o da lista inteira nos casos do golden) |
| carga2-04 | As sugestões de médicos da importação (`sugerirMedicos`, `INSERT IGNORE` em blocos) são gravadas depois do COMMIT; se falharem, as cirurgias ficam e o nome continua sugerido pelas próprias cirurgias (EF22), e o log leva só a contagem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | integração `enfermagem-rotas.test.ts` ("carga2-04": com a importação parada antes do COMMIT, o cadastro com o mesmo médico novo responde)                                                                                                                                                                                                                                                                                                                                                                |

### 17.2 Decisões

- **seg2-01, teto em vez de busca no servidor:** a outra saída do achado (o
  datalist buscar por prefixo no servidor) mudaria as telas e criaria uma
  rota; com o teto, as telas ficam como estão até 2 000 nomes por lista
  (uma base real tem dezenas). `/opcoes` e `/listas` não entram nas vagas
  de XE20: com o teto cada leitura tem tamanho limitado, e a leitura única
  faz N aberturas custarem no máximo duas. Os procedimentos só entram pelas
  Listas (`ccih.config`; a importação não cria procedimento), então o corte
  deles é improvável; se acontecer, o menu mostra os 2 000 primeiros e o
  selecionado.
- **fid2-01:** o servidor manda hoje como padrão (a tela abre com o que o
  PHP grava) e a tela também se protege (`dataDoCampo`).
- **web2-01, o texto por tela:** "nesta tela" nas telas do módulo; os
  editores de documento ficam com o deles. O "Atualizar agora" da nova
  versão do app usa a mesma conferência (`haAlteracoesNaoSalvas`), então
  também pergunta no cadastro, na edição e nas Listas; não tem e2e próprio
  (depende da troca do service worker).
- **web2-02, sem releitura no foco:** a lista relê depois que o `/me` é
  conferido (o que já acontece quando a aba volta), e não junto com ele —
  assim não há o instante em que a consulta sai com o texto da pessoa
  anterior. Efeito colateral: a releitura da lista no foco chega depois da
  do `/me`.
- **carga2-01, uma por processo:** o achado sugeria "1 em andamento + no
  máximo 1 por pessoa"; com uma por processo e a trava do banco, no máximo
  um corpo por processo fica na memória (mais o teto de 6 MiB do
  `Content-Length`), e quem chega recebe 409 na hora, como XE8 já fazia.
- **carga2-02, sem `worker_thread` e sem intervalo por pessoa:** ceder a vez
  a cada ~4 ms mantém o mesmo código e a mesma semântica; um worker
  copiaria os 5 MiB para dentro e o resultado para fora e traria um pool a
  administrar. Com uma importação por processo, quem reenvia em laço tem no
  máximo uma rodando, e o teste com 10 envios seguidos mostra as outras
  sessões atendidas. **Desvio no limite do teste:** o achado pedia p95 do
  `/auth/me` abaixo de 100 ms; o teste usa 250 ms (e 300 ms de trecho
  parado) porque a máquina de trabalho, compartilhada (4 núcleos, carga de
  10 a 17 durante as medições), dá de 80 a 190 ms de p95 com a importação
  rodando — sem importação, uns 20 ms; com a leitura antiga, 819 ms de p95
  e 752 ms parado. Os 100 ms ficam para conferir numa máquina sem outras
  cargas (o VPS de testes).
- **carga2-03, agregado com o caminho exato de reserva:** o agregado cobre
  as datas que o app grava; as datas legadas estranhas voltam ao caminho de
  antes, que é exato. Nenhum índice novo (as tabelas legadas não mudam).
- **carga2-04:** a sugestão fora da transação pode faltar se o processo
  cair entre o COMMIT e o INSERT; o nome continua sugerido pelas cirurgias
  (EF22), então a tela não perde nada.

### 17.3 Prova: os testes falham com o defeito

Cada defeito voltou no worktree (só aquele trecho, no estado de antes), o
teste rodou e o trecho foi desfeito. Saída real do vitest e do Playwright:

| Achado                            | O que voltou                                                                | Teste e falha                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg2-01                           | `/opcoes` e `/listas` de antes (sem teto, sem leitura única)                | integração: "expected 200003 to be less than or equal to 2000"; resumo da medição: 4 562 MB a mais, 3 836 ms parado, maior resposta 30 079 KiB, 64 leituras (o teste levou 131 s). Depois: 67 MB, 117 ms, 368 KiB, 4 leituras, em 3,7 s                                                                                                                                                                                                                                                                                                                       |
| fid2-01                           | `contatoData` e os retornos com a data gravada mesmo zerada                 | integração: "expected '0000-00-00' to be '2026-12-23'"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| fid2-02                           | o `page` com `toLowerCase()`                                                | integração: "expected { caminho: '/app/enfermagem/cirurgias/5', exato: true } to be null"                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| carga2-01                         | o corpo lido antes da vaga e da trava                                       | integração: "pico de Buffers: 212 MB: expected 211.5 to be less than 40" (40 envios de 5 MiB, todos 409)                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| carga2-02                         | a leitura síncrona de antes                                                 | unidade: "só aspas: expected 1240.215606 to be less than 300" (maior trecho síncrono); integração: 18 pedidos do `/auth/me` com p95 de 819 ms (12 ms sem importação) e 752 ms parado                                                                                                                                                                                                                                                                                                                                                                          |
| carga2-03                         | o agrupamento de antes (uma linha por combinação distinta)                  | integração: "expected 3134.48 to be less than 1000" (ficha com 200 000 tentativas distintas); a equivalência acusa "expected 0 to be greater than 100" (nenhuma cirurgia pelo agregado)                                                                                                                                                                                                                                                                                                                                                                       |
| carga2-04                         | as sugestões de médicos dentro da transação                                 | integração: "o cadastro com o mesmo médico novo esperou a importação: expected null not to be null" (3 s sem resposta com a importação parada antes do COMMIT)                                                                                                                                                                                                                                                                                                                                                                                                |
| web2-01 … web2-05, fid2-01 (tela) | as telas como em HEAD (`28e1738`) e o `dataPadrao` como `gravada \|\| hoje` | e2e `enfermagem-revisao2.spec.ts`: 9 de 9 falham, cada um pelo motivo do achado — fid2-01: "Data do contato" vazia (o campo vinha com `0000-00-00`); web2-01 (cadastro e edição): a faixa `outra-pessoa` não aparece (o formulário remontou); web2-01 (sessão encerrada e "Sair"): nenhum diálogo (saiu sem perguntar); web2-02: o campo continua com o nome depois da troca; web2-03: título cortado (`scrollWidth` maior que `clientWidth`); web2-04: o foco no `BODY` e nenhuma região `role="status"`; web2-05: o aviso `ficha-desatualizada` não aparece |

Depois de desfeito, os mesmos testes passam (os do servidor um por um, o
e2e 9 de 9 no build de produção). Ao conferir as provas, três testes do e2e
foram ajustados por causa do próprio teste: web2-02 e web2-05 falhavam com a
correção porque o service worker respondia o GET e o `page.route` não o via
(os dois agora bloqueiam o service worker, `serviceWorkers: 'block'`); e o
web2-04 conferia a região viva antes do foco, então falhava no "antes" pelo
motivo errado (agora o foco vem primeiro).

### 17.4 Divergências e defeitos novos

- **XE23** (seg2-01): opções e Listas com até 2 000 nomes por lista, o
  aviso do corte e uma leitura por vez (§5).
- **XE8** ganhou a vaga e a trava antes de ler o corpo (carga2-01) e as
  sugestões de médicos depois do COMMIT (carga2-04); **XE22**, o status e o
  alerta pelo agregado (carga2-03).
- fid2-01 e fid2-02 deixaram de ser diferença: o app faz o que o PHP faz.
- **PHP:** nenhum defeito novo (§6).
- **Nota para a etapa do núcleo:** `apps/api/src/nucleo/tradutor.ts` baixa
  `a`, `m` e `slug` com `toLowerCase()` (linhas 147, 154, 208 e 214), o
  mesmo padrão de fid2-02; o roteador do PHP baixa só ASCII. Não mexi (é do
  núcleo); a correção é a mesma, um `minusculasAscii` no núcleo.

### 17.5 Estado final dos requisitos afetados

| Requisitos                                   | Estado final                                                                                                                                                                   | Testes                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| B. Opções e sugestões de médicos (EF21–EF22) | feito; até 2 000 nomes por lista com o aviso do corte, uma leitura por vez (XE23)                                                                                              | carga ("seg2-01")                                    |
| C. Painel (EF25–EF30)                        | feito; regras pelo agregado (carga2-03); o nome inteiro nas filas (web2-03)                                                                                                    | carga ("carga2-03"), e2e ("web2-03")                 |
| D. Lista (EF31–EF36)                         | feito; regras pelo agregado (carga2-03); a busca não passa para outra pessoa (web2-02); foco e anúncio ao filtrar (web2-04); filtro de médico em texto acima do teto (XE23)    | carga, e2e ("web2-02", "web2-04")                    |
| E. Ficha, leitura (EF37–EF46)                | feito; 200 ligações e o total, status e alerta pelo agregado, numa conexão (XE22, carga2-03); o nome inteiro no título (web2-03)                                               | carga ("carga2-03"), G, e2e ("web2-03")              |
| F. Ações da ficha (EF47–EF55)                | feito; a data zerada vira hoje no padrão do questionário e dos retornos, como o PHP grava (fid2-01); aviso fixo e formulários desabilitados quando a releitura falha (web2-05) | R ("fid2-01"), e2e ("fid2-01", "web2-05")            |
| G. Cadastro e edição (EF56–EF63)             | feito; conta como algo por salvar (web2-01); aviso das sugestões cortadas (XE23)                                                                                               | e2e ("web2-01")                                      |
| H. Importação (EF64–EF74)                    | feito; vaga e trava antes do corpo, buffer único (carga2-01); leitura que cede a vez, mesma semântica (carga2-02); sugestões depois do COMMIT (carga2-04)                      | U, carga ("carga2-01", "carga2-02"), R ("carga2-04") |
| I. Relatório (EF75–EF77)                     | feito; regras pelo agregado (carga2-03); "Atualizar" sem perder o foco, com anúncio e o anterior na tela (web2-04)                                                             | carga, e2e ("web2-04")                               |
| K. Listas (EF79–EF82)                        | feito; até 2 000 por lista com o total (XE23); o nome digitado conta como algo por salvar (web2-01)                                                                            | carga ("seg2-01"), e2e ("web2-01")                   |
| M. Endereços antigos (EF85)                  | feito; `page` em minúsculas só ASCII (fid2-02)                                                                                                                                 | R ("fid2-02")                                        |

(**carga** = `integracao/enfermagem-carga.test.ts`; **U** =
`unidade/enfermagem-leitura.test.ts`; as outras siglas como em §15.8.)

### 17.6 Rodada completa

No worktree com todas as correções, cada comando pesado por `pesado.sh`.
Saída real:

| Comando                                                  | Resultado                                                                                                                                                                                           |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                                         | código 0                                                                                                                                                                                            |
| `pnpm lint`                                              | código 0 ("All matched files use Prettier code style!")                                                                                                                                             |
| `pnpm verificar:permkeys`                                | código 0 ("catalogo.gerado.ts em dia (8 módulos, 248 permissões).")                                                                                                                                 |
| `pnpm test`                                              | shared 88, db 90 e documentos 82 passaram; api: 97 arquivos, 1 195 testes passaram e 15 pulados (as medições, que só rodam quando pedidas); código 0                                                |
| `pnpm e2e --workers=2`                                   | build de produção e 198 passaram, nenhum falhou nem foi pulado (51 da Enfermagem: fluxos 10, permissões 7, roteiro 17, `enfermagem-revisao1.spec.ts` 8 e `enfermagem-revisao2.spec.ts` 9); código 0 |
| `php tests/caracterizacao/verificar.php --banco=…_carac` | "OK: 7 alvo(s) idênticos ao golden (346 divergência(s) aprovada(s) em excecoes.json)."                                                                                                              |

O `deploy/vps` não mudou nesta correção, então não houve `bash -n`,
`shellcheck` nem ensaio local.

**O `pnpm test` rodou duas vezes.** Na primeira, 1 194 passaram e 1 falhou:
o "tetos" de `enfermagem-rotas.test.ts` esperava 409 com a trava da
importação segura por outra conexão e recebeu 200. A trava (`GET_LOCK`) é
do servidor MariaDB inteiro, não do banco, e na máquina compartilhada outra
instalação de teste do módulo estava com ela no instante em que o teste a
pediu sem esperar (`GET_LOCK(…, 0)` sem conferir a resposta); quando ela a
soltou, a importação do teste a pegou. Rodado sozinho, o arquivo passou
(47/47). Os dois testes que seguram a trava (`enfermagem-rotas` e
`enfermagem-carga`) agora esperam por ela até 60 s e conferem que a pegaram;
na segunda rodada, tudo passou. Em produção há uma instalação por servidor
de banco; se um dia houver duas no mesmo MariaDB, as importações delas
esperam uma pela outra (409), como já acontece entre processos (XE8).

Os testes da correção também rodaram um por um, antes da rodada:
`unidade/enfermagem-leitura`, `integracao/enfermagem-rotas` e
`integracao/enfermagem-carga` juntos, 66/66; `unidade/docs-ancoras`, 37/37;
e o e2e `enfermagem-revisao2.spec.ts` sozinho no build de produção, 9/9.

## 18. Revisão: correção das correções

A verificação independente das correções da rodada 2 (§17) achou uma
regressão da própria correção de carga2-02, de severidade alta: a leitura
reescrita do CSV ficou quadrática numa linha de delimitadores com uma aspa
no fim. Foi corrigida no app, com testes que falham com o defeito — provado
voltando o trecho de `c43ffa0` no worktree, rodando os testes e desfazendo
(§18.3). Nenhum defeito do PHP apareceu (§6); o `deploy/vps` não mudou.

### 18.1 O que mudou, por achado

| Achado                             | O que foi feito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Testes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| carga2-02 (correção das correções) | Em `importacao.ts`, `camposDaLinha` fazia, para cada campo além dos guardados (e para todos, em `terminaComAspaAberta`, que guarda zero), um `indexOf('"')` desde a posição do campo: com uma aspa só no fim da linha, cada um percorria a linha inteira — O(campos × comprimento), ~9 min num arquivo de 5 MiB —, e o relógio contava ~2 caracteres por campo, então só era olhado a cada ~4 000 campos (trechos de ~1,2 s sem ceder a vez). Agora, sem campo a guardar, `proximoCampoEntreAspas` pula de uma vez até o próximo campo entre aspas: uma procura pela aspa, uma volta só pelos espaços antes dela (sem passar do começo do campo) para saber se ela abre um campo, e, se for texto no meio de um campo sem aspas, uma procura pelo delimitador seguinte — cada caractere é visto no máximo duas vezes. `camposDaLinha` (e, por ela, `terminaComAspaAberta`) e `lerRegistro` (depois do último campo guardado; sem campo entre aspas adiante, o registro acaba na linha) usam o pulo. O relógio passou a contar o trabalho real: os caracteres que cada procura percorre e um custo fixo por campo (`TRABALHO_POR_CAMPO`, 16). A semântica é a mesma: comparada com as leituras de `c43ffa0` e de `28e1738` em 1 305 000 casos aleatórios (`lerRegistro` guardando 0, 1, 2, 3, 5 e todos os campos, `terminaComAspaAberta` e `lerPlanilha` inteira, com aspas soltas, dobradas, depois de espaços, delimitadores e quebras), nenhuma diferença | unidade `enfermagem-leitura.test.ts`: os casos de vírgulas (e de ponto e vírgula, e de espaços) com uma aspa no fim, com e sem coluna conhecida, entraram na lista dos piores de 5 MiB; "correção das correções, carga2-02": 4× o tamanho custa bem menos que 16×, 5 MiB em menos de 1 s no total e sem trecho de 300 ms, e pular os campos não guardados dá os mesmos campos, o mesmo fim de registro e a mesma "aspa aberta" que a leitura completa (3 000 casos de um gerador fixo); integração `enfermagem-carga.test.ts` ("correção das correções": envios de 5 MiB de vírgulas com uma aspa no fim, com e sem coluna conhecida, por pelo menos 4 s — cada um responde em menos de 5 s, o `/auth/me` de outra sessão segue respondendo e o laço nunca para 300 ms); diferencial `enfermagem-fluxos.test.ts` ("correção das correções (carga2-02)": campos além das colunas com aspas soltas, aspas depois de espaços e uma linha de 5 000 delimitadores com aspa no fim, o mesmo resultado do PHP 8.4 e do 8.3) |

### 18.2 Medições

Na máquina compartilhada (4 núcleos, carga de 20 a 28 durante as medições
por causa das outras frentes), a função pura `lerPlanilha` com
`DATA,PACIENTE,MEDICO,PROCEDIMENTO`, N vírgulas e uma aspa:

| N                 | `c43ffa0` (total)                                         | agora (total / maior trecho sem ceder) | sem coluna conhecida, agora |
| ----------------- | --------------------------------------------------------- | -------------------------------------- | --------------------------- |
| 100 000           | 244 ms                                                    | 65 ms / 65 ms (primeira, sem JIT)      | 9 ms                        |
| 500 000           | 3 482 ms                                                  | 20 ms / 20 ms                          | 3 ms                        |
| 2 000 000         | 33 739 ms (medido pela verificação)                       | 40 ms / 19 ms                          | 32 ms                       |
| 5 242 800 (5 MiB) | 541 321 ms, trechos de 1 159 ms (medido pela verificação) | 78 ms / 13 ms                          | 68 ms / 16 ms               |

Uma bateria de 21 formas de arquivo (as do achado, ponto e vírgula, espaços
ou tabulações antes da aspa, aspas no meio de campos sem aspas, campos de
aspas vazias, corridas de aspas, aspas depois de espaços, registros de duas
linhas com vírgulas, cabeçalho de vírgulas com aspa, cabeçalho com a coluna
DATA repetida e as dos piores de §17) em 1, 4 e 5 MiB: todas lineares (4 MiB
custam até ~4× o de 1 MiB) e nenhum trecho sem ceder passou de 151 ms (o
cabeçalho de 5 MiB de vírgulas com aspa, que monta todos os campos). As mais
demoradas no total — registros de duas linhas repetidos (3,6 s) e uma aspa
aberta em cada linha (3,1 s) — são as leituras de antes, também lineares e
cedendo a vez.

Pelo HTTP (o teste de integração novo, três rodadas): 15 a 22 envios de
5 MiB, o mais lento em 286 a 452 ms; o `/auth/me` de outra sessão com p95 de
141 a 182 ms (sem importação, na mesma hora, 43 a 117 ms) e o laço parado
no máximo 43 a 63 ms. Em `c43ffa0`, pela verificação: 2 MB levavam 39 s, o
`/me` de outra sessão tinha p50 de 576 ms e máximo de 2 041 ms, e a
importação de outra pessoa recebia 409.

### 18.3 Prova: os testes falham com o defeito

A leitura de `c43ffa0` voltou no worktree (o arquivo `importacao.ts`
inteiro), cada teste rodou e o arquivo foi desfeito. Saída real do vitest:

| Teste                                                                     | Com o defeito                                                                                                                                        |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| unidade "4× o tamanho custa bem menos que 16×"                            | "471 ms → 6949 ms: expected 6948.755330999999 to be less than 3767.456808000001" (26 s)                                                              |
| unidade "5 MiB: menos de 1 s no total e nenhum trecho síncrono de 300 ms" | "TestTimeoutError: Test timed out in 60000ms."                                                                                                       |
| integração "correção das correções: envios de 5 MiB de vírgulas…"         | "Error: a importação de 5 MiB de vírgulas não respondeu em 15 s" (e o `afterAll` estoura o prazo, porque o processo continua lendo o primeiro envio) |

O teste "pular os campos que não são guardados não muda nada" não pega o
defeito de `c43ffa0` (lá a semântica estava certa; ele guarda a semântica
do pulo novo): com dois mutantes do pulo, falha — "toda aspa abre um campo"
dá "expected 2 to be 1" e "a volta pelos espaços não para no começo do
campo" dá "expected 1 to be 2". O diferencial novo passa nos dois PHP (7 de 7
em "importação × importar.php", no 8.4 e no 8.3). Depois de desfeito, os
testes passam (unidade 15/15; integração "carga2-02" 2/2).

### 18.4 Decisões

- **Pular até o próximo campo entre aspas, em vez de guardar a posição da
  próxima aspa** (a outra sugestão do achado): as duas são lineares, mas
  guardando a posição a leitura ainda daria uma volta por campo — 5 milhões
  de voltas numa linha de 5 milhões de vírgulas.
- **p95 do `/auth/me` contra a mesma hora:** os dois testes de integração de
  carga2-02 exigem o p95 abaixo de 250 ms ou de 5× o p95 sem importação
  medido logo antes, o que for maior. Com a carga das outras frentes (20 a
  28), o `/me` sem importação já leva de 45 a 117 ms, e o teste de §17
  falhou duas vezes nesta correção (257 e 292 ms, com 49 e 55 ms sem
  importação), sem defeito nenhum. Os defeitos que eles pegam continuam
  pegos: em §17.3 o p95 era 819 ms com 12 ms sem importação; aqui o envio
  nem responde em 15 s. O teto do trecho parado (300 ms) não mudou.
- **Sem teto novo:** o arquivo continua limitado a 5 MiB (XE8) e a leitura
  agora é linear em todas as formas medidas; nenhuma trava ou limite de
  tempo a mais.

### 18.5 Estado final dos requisitos afetados

| Requisitos                | Estado final                                                                                                                                                                            | Testes                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| H. Importação (EF64–EF74) | feito; leitura linear também numa linha de delimitadores com aspa no fim, cedendo a vez pelo trabalho real (carga2-02, correção das correções); a semântica e o resultado do PHP iguais | U, carga ("correção das correções"), diferencial ("correção das correções (carga2-02)") |

### 18.6 Rodada completa

No worktree com a correção, cada comando pesado por `pesado.sh`. Saída
real:

| Comando                                                  | Resultado                                                                                                                                                                                                              |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                                         | código 0                                                                                                                                                                                                               |
| `pnpm lint`                                              | código 0 ("All matched files use Prettier code style!")                                                                                                                                                                |
| `pnpm verificar:permkeys`                                | código 0 ("catalogo.gerado.ts em dia (8 módulos, 248 permissões).")                                                                                                                                                    |
| `pnpm test`                                              | shared 88, db 90 e documentos 82 passaram; api: 97 arquivos, 1 203 testes passaram e 12 pulados (os 11 das medições, que só rodam quando pedidas, e 1 condicionado ao ambiente); código 0 (segunda rodada, ver abaixo) |
| `pnpm e2e --workers=2`                                   | build de produção e 198 passaram, nenhum falhou nem foi pulado (51 da Enfermagem: fluxos 10, permissões 7, roteiro 17, `enfermagem-revisao1.spec.ts` 8 e `enfermagem-revisao2.spec.ts` 9); código 0                    |
| `php tests/caracterizacao/verificar.php --banco=…_carac` | "OK: 7 alvo(s) idênticos ao golden (346 divergência(s) aprovada(s) em excecoes.json)."                                                                                                                                 |

O `deploy/vps` não mudou nesta correção, então não houve `bash -n`,
`shellcheck` nem ensaio local.

**O `pnpm test` rodou duas vezes.** Na primeira, a api teve 1 196
passando e 7 falhando, todos em `integracao/medir-documentos.test.ts`: o
script de medição do módulo Documentos se recusa a rodar num banco cujo
nome não tenha um segmento de teste (`teste`, `ensaio`, `medicao`, `e2e`…),
e o banco desta rodada não tinha. É a trava de segurança do script, não um
defeito, e nada da Enfermagem passa por ali. A segunda rodada, num banco de
nome `…_teste` criado do zero pelo `banco-local.php`, é a da tabela: tudo
passou.

Os testes da correção também rodaram um por um, antes da rodada:
`unidade/enfermagem-leitura`, 15/15; o teste novo de
`integracao/enfermagem-carga` três vezes (16, 22 e 15 envios; o mais lento
em 335, 286 e 452 ms; p95 do `/auth/me` de outra sessão 174, 141 e 182 ms
com base 117, 43 e 111 ms; maior trecho parado 43, 62 e 63 ms) e os dois
de carga2-02 juntos, 2/2; o diferencial "importação × importar.php", 7/7
no PHP 8.4 e no PHP 8.3; e `unidade/docs-ancoras`, 37/37.

---

## 19. Conferência final

Etapa de fechamento (23/12/2026), depois da correção das correções (§18):
a pergunta "o que está faltando?" feita item a item contra o PHP do módulo,
a especificação (EF1–EF86), o código novo, os testes e os documentos; o que
faltava corrigido com teste; e a rodada limpa numa cópia limpa do branch.

### 19.1 Crítica de completude

O que foi conferido, e como:

- **PHP × telas e textos.** Todos os textos de tela dos 8 arquivos de
  `E/pages/` e de `E/lib.php` (rótulos, mensagens, títulos, opções,
  placeholders, estados vazios), extraídos por um script de rascunho e
  procurados no código novo (`apps/web/src/paginas/enfermagem/`,
  `packages/shared/src/enfermagem/`, `apps/api/src/modulos/enfermagem/`):
  nenhum texto visível do PHP ficou sem equivalente.
- **Cada EF × teste.** As tabelas de §13.1 (servidor), §14.2 (tela), §15.8,
  §16.5, §17.5 e §18.5 dão um teste para cada EF; os que ficaram "tela" no
  servidor (EF27, EF38, EF44, EF45, EF74, EF78) têm o e2e de §14.2; EF54 não
  tem equivalente (cada operação é uma rota). Os testes citados para cada XE
  (§5) e PDE (§6) existem com o nome indicado (conferido por busca nos
  arquivos de teste).
- **Fechamento da etapa (plano, §5):** o tradutor (EF85) tinha só o teste do
  mapa (`enfermagem-rotas.test.ts`), sem abrir os destinos no navegador
  (plano, §7.5: "um e2e abre cada destino") — **faltava** (19.2, item 1). O
  roteiro dos testadores (ENF-01 a ENF-32) foi executado no ambiente na
  etapa Integrar, mas as revisões 1 e 2 mudaram as telas depois (o diálogo
  do EXCLUIR, o formulário que não remonta, o "algo por salvar", o filtro de
  médico com o teto) e ele **não tinha rodado de novo** contra o código
  final (19.3). As colunas lidas e gravadas estão em §8 e nos GRANT
  (conferidos pelo `usuario-do-banco.test.ts`); o módulo não tem rotinas
  (EF86, conferido de novo por busca: nenhum `jobs`, `notificar()`, e-mail ou
  serviço de arquivos).
- **Achados das revisões que podiam ter voltado:** os testes de cada achado
  (seg1-01 a carga2-04 e a correção das correções) seguem no código e rodam
  na suíte; a rodada limpa (19.4) os executa.
- **Documentação desatualizada achada:** o Sumário deste documento parava em
  §16; §14.2 dizia que o filtro de médico da lista é um `datalist` (é um
  `select`, como no PHP; vira campo de texto com sugestões só acima de
  2 000 nomes, XE23); `arquitetura.md` ainda dizia "servidor pronto … as
  telas são a etapa seguinte" e listava só três arquivos de teste da
  Enfermagem; o `README.md` não citava os e2e das revisões; e
  `migracao-total.md` não registrava o fechamento da etapa (os outros portes
  deixam uma nota datada no item do módulo).
- **Nenhum defeito novo do PHP** e nenhuma divergência nova sem registro.

### 19.2 Correções

| #   | O que faltava                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | O que foi feito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Teste                                                                                                                                                                                                                                                            |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Nenhum teste abria no navegador os destinos dos endereços antigos do módulo (EF85; plano, §7.5)                                                                                                                                                                                                                                                                                                                                                                                              | e2e novo `apps/web/e2e/enfermagem-fechamento.spec.ts`: 12 endereços `index.php?m=enfermagem&page=…` (painel, `PAINEL` em maiúsculas, a lista com status e com a busca, o procedimento e o médico que devem cair, a lista com alerta e prótese, a lista com mês, ano e página, a ficha, a edição, o cadastro, o relatório com mês e ano, o roteiro, a importação e as listas), metade relativa e metade absoluta, gravados como notificação (já lida) e abertos pelo sino do núcleo; mais dois sem destino (`page=xpto` e o painel da Administração). Cada destino abre com o título da tela, sem "não encontrada" nem "sem permissão", com os filtros nos campos e sem `q`, `proc` ou `medico` na URL; nenhum erro de console. | o próprio e2e; prova com o defeito: com o tradutor levando `p` a `pagina`, falha em "expected … p=2$ / received … pagina=2"; com `config` levando a `/enfermagem/config`, falha em "expected /listas$ / received …/enfermagem/config" (os dois desfeitos depois) |
| 2   | Documentos desatualizados (19.1)                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Sumário (§17 a §20), §14.2 (EF35), `arquitetura.md` (o estado do módulo e os arquivos de teste), `README.md` (os e2e da Enfermagem) e a nota "Etapa 5" no item ENF de `migracao-total.md` §3.6                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `docs-ancoras`                                                                                                                                                                                                                                                   |
| 3   | Achado da rodada limpa (19.4): com `--workers=2`, o `web-09` (`documentos-correcoes2.spec.ts`) grava a Rita (RH) no setor Enfermagem do Documentos enquanto o `web-04` (`documentos-correcoes.spec.ts`), no outro worker, espera o contador do setor em 2 — falhou com "Expected: \"2\" / Received: \"3\"". A corrida já existia antes da etapa (os dois testes são da parte 1 do Documentos); apareceu agora porque os arquivos da Enfermagem mudaram a divisão dos testes entre os workers | Os testes que mudam quem está no setor Enfermagem ou dependem disso — DOC-28 (as contagens), DOC-29 (inclui a Rita), `web-04` (o contador), `web-09` (grava a Rita) e DOC-36 (a Rita fora do setor) — seguram a mesma trava (`comTrava`, o `GET_LOCK` que a etapa já usa nas notificações; constante `TRAVA_SETOR_ENFERMAGEM` em `e2e/apoio/documentos.ts`) e ganham 120 s de tempo de teste para esperar a vez. O `nucleo-notificacoes.spec.ts` também põe uma conta no setor, mas durante o arquivo inteiro e longe destes na ordem; fica como está                                                                                                                                                                          | uma sonda de rascunho segura a trava e põe a Rita no setor, como o `web-09` no meio do caminho: com os arquivos de antes, o `web-04` falha igual à rodada limpa ("Expected: \"2\" / Received: \"3\""); com a trava, espera a sonda soltar (30,9 s) e passa       |
| 4   | Achado da mesma conferência, numa rodada inteira no worktree: o e2e do núcleo `nucleo-auditoria.spec.ts` ("admin global: Visão geral com a atividade recente…") exigia que a primeira linha da atividade recente fosse o login que acabou de acontecer; com `--workers=2`, o outro worker audita ao mesmo tempo e a primeira linha foi "intranet.document_update". Também anterior à etapa                                                                                                   | O teste confere que o login do Administrador está entre as 12 linhas (com a data no formato curto), em vez de exigir a primeira; o resto do teste não mudou. O código do núcleo não mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | uma sonda de rascunho grava uma linha de auditoria a cada 50 ms: com o teste de antes, falha ("Expected: \"login\" / Received: \"e2e.sonda_outro_worker\""); com o de agora, passa                                                                               |

### 19.3 Roteiro dos testadores contra o código final

O `e2e-ambiente/enfermagem.roteiro.ts` (os 32 casos de
[`roteiro-enfermagem.md`](roteiro-enfermagem.md), §15.3) rodou de novo, no
worktree, contra o build do código da correção das correções (`e00da5e`),
com um banco recém-semeado pelo `scripts/ambiente-testes.php` e a API do
build na porta da etapa: **32 de 32 em 1,5 min**, e o log da API sem
nenhuma linha de nível `warn` ou acima. Nenhum caso do roteiro precisou
mudar com as telas das revisões. A execução na cópia limpa está em 19.4.

### 19.4 Rodada limpa numa cópia limpa

Num clone novo do branch (`git clone` do worktree, `config/config.php`
copiado, sem `node_modules` nem `dist`, bancos recriados pelo
`scripts/banco-local.php`), cada comando pesado por `pesado.sh`. Primeiro em
`d485422` (as correções de 19.2, itens 1 e 2); a rodada achou a corrida do
item 3, a correção foi commitada (`14c4f15`, itens 3 e 4) e o clone foi
atualizado para ela e rodou de novo o que essa correção toca (só arquivos de
e2e). Saída real:

| Comando (na cópia limpa)                                                                                            | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile --offline`                                                                          | código 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `pnpm typecheck`                                                                                                    | código 0 (em `d485422` e de novo em `14c4f15`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `pnpm lint`                                                                                                         | código 0, "All matched files use Prettier code style!" (em `d485422` e de novo em `14c4f15`)                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `pnpm verificar:permkeys`                                                                                           | código 0 ("catalogo.gerado.ts em dia (8 módulos, 248 permissões).")                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `pnpm test`                                                                                                         | shared 88, db 90 e documentos 82 passaram; api: 97 arquivos e 1 200 testes passaram, 2 arquivos e 15 testes pulados (as medições, que só rodam quando pedidas, e os condicionados ao ambiente); código 0                                                                                                                                                                                                                                                                                                                                  |
| `pnpm e2e --workers=2` em `d485422`                                                                                 | build de produção; 196 passaram, 1 falhou (o `web-04` do Documentos, 19.2 item 3) e 2 não rodaram (os seguintes do mesmo arquivo); os 52 da Enfermagem passaram                                                                                                                                                                                                                                                                                                                                                                           |
| `pnpm e2e --workers=2` em `14c4f15`                                                                                 | build de produção; 199 passaram, nenhum falhou nem foi pulado (os 52 da Enfermagem: roteiro 17, fluxos 10, `enfermagem-revisao2.spec.ts` 9, `enfermagem-revisao1.spec.ts` 8, permissões 7 e `enfermagem-fechamento.spec.ts` 1); código 0, em 6,7 min                                                                                                                                                                                                                                                                                      |
| diferenciais do módulo no PHP 8.4 (`PHP_BIN=/opt/php84/bin/php`)                                                    | `enfermagem-golden` 6/6 (os 17 514 casos de `enf_alerta` e os 387 de `enfermagem` dentro deles) e `enfermagem-fluxos` 32/32                                                                                                                                                                                                                                                                                                                                                                                                               |
| `php tests/caracterizacao/verificar.php` (PHP 8.3)                                                                  | "OK: 7 alvo(s) idênticos ao golden (346 divergência(s) aprovada(s) em excecoes.json)."                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `php tests/ambiente/testar.php`                                                                                     | "PASSOU", 199 ok e 0 falhas, código 0 (a primeira execução, ao mesmo tempo que a reinstalação do `node_modules` da cópia, falhou só no passo do navegador por não achar o `@playwright/test`; repetida depois da instalação, passou inteira)                                                                                                                                                                                                                                                                                              |
| `bash -n` e `shellcheck -x` nos 12 scripts de `deploy/vps`                                                          | código 0, nenhum aviso                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| roteiro dos testadores (`e2e-ambiente/enfermagem.roteiro.ts`) contra o build da cópia                               | banco recém-semeado pelo `scripts/ambiente-testes.php`, a API do build da cópia na porta da etapa: 32 de 32 em 1,2 min, e o log da API sem nenhuma linha de nível `warn` ou acima                                                                                                                                                                                                                                                                                                                                                         |
| ensaio local do VPS (`ensaio.sh`: `subir --recriar-banco`, `validar`, `webapp`, `webapp-testar`, `parar`, `limpar`) | código 0 em todos os passos; no `webapp-testar`, o e2e contra o Nginx do ensaio (na frente do Node e do PHP-FPM) teve 179 passando e 20 pulados de propósito no modo externo (os que saem e entram com outras contas ou gravam direto no banco; 44 dos 52 da Enfermagem rodaram), em 13,6 min; os GRANTs `enf_*` de `webapp-privilegios.txt` aplicados; o smoke-test `--app`, o sandbox do Chromium do PDF e as conferências do Nginx (uploads com 403, `X-Forwarded-For` forjado, canal sem rastro) passaram, sem nenhuma linha de falha |

Antes da cópia limpa, no worktree, uma rodada inteira do e2e com a correção
do item 3 (o filtro de arquivos do Playwright não vale para o projeto do
qual o `modulo-desligado` depende, e o e2e inteiro rodou) teve 196 passando
e 1 falhando: o `nucleo-auditoria` do item 4, corrigido em seguida.

### 19.5 O que fica

- **Para o dono** (sem mudança desde §15.9): os padrões PE1–PE9; PDE8, PDE11
  e PDE12; C14; os números de XE20, XE22 e XE23; e o `memory_limit` do PHP
  da produção (PDE15), se a base passar de umas 25 mil cirurgias.
- **No PHP em produção, fora do app**: PDE9 e PDE16 (§6), para o
  orquestrador decidir; nenhum é de segurança, LGPD ou perda de dado.
- **Etapa 11**: o `client_max_body_size` de 6 MiB só na rota da importação
  e o [`roteiro-enfermagem.md`](roteiro-enfermagem.md) no lugar de
  `docs/roteiro-de-testes/enfermagem.md`.
- **Merge com o branch principal** (arquivos fora do módulo que esta etapa
  mudou): o registro de módulos (`apps/api/src/modulos/index.ts`); na web, as
  rotas (`main.tsx`), o menu (`menus.ts`), `api.ts`, `sessao.ts`,
  `Shell.tsx`, `AvisoDeSessao.tsx`, `telas.css`, `tsconfig.json` e o
  `Formulario.tsx` dos Documentos (§15.7, a mesma correção da etapa 3); o
  índice de `packages/shared` e de `packages/db` e o `flag.ts`; os GRANT das
  `enf_*` em `deploy/vps/mariadb/webapp-privilegios.txt`; nos testes, o
  apoio do PHP (`php.ts`, `servidorPhp.ts`), `nucleo-arquivos.test.ts`,
  `usuario-do-banco.test.ts`, `implantacao.test.ts` e `schema-confere`; no
  e2e, `apoio/banco.ts` (o `comTrava`, igual ao da etapa 9), `apoio/contas.ts`,
  `apoio/documentos.ts`, `preparar.ts`, `playwright.config.ts` (o projeto
  `modulo-desligado`), `playwright.ambiente.config.ts` (o mesmo arquivo nas
  outras etapas), os specs `documentos-*`, `intranet-permissoes`, `shell` e
  `nucleo-auditoria`; e os documentos `README.md`, `arquitetura.md` e
  `migracao-total.md`. O catálogo de permissões não mudou (as chaves
  `enfermagem:ccih.*` já existiam) e o código do núcleo também não.
- **Testes de outros módulos que ainda dependem de tempo com
  `--workers=2`**: o "formato escolhido com o cursor parado" de
  `interoperacao-php` (§15.9). O `nucleo-auditoria` de §15.9 foi corrigido
  em 19.2, item 4.

---

## 20. Velocidade do porte

Números da etapa 5 inteira, para comparar com os portes anteriores
([`porte-documentos.md`](porte-documentos.md#20-velocidade-do-porte), §20;
[`piloto-intranet.md`](piloto-intranet.md#13-velocidade-do-porte), §13; o
núcleo, `porte-nucleo.md` §20, e o Planejamento, `porte-planejamento.md`
§21, nos branches deles) e para conferir a estimativa do plano
([`migracao-total.md`](migracao-total.md#11-estimativa), §5 e §11). Mesmo
critério: linhas totais e "de código" (sem linha em branco nem linha só de
comentário). Contados na conferência final (23/12/2026) por um script de
rascunho sobre o diff de `webapp/` e `deploy/` desde `9ec2aea` (o commit de
onde o branch saiu): arquivos novos inteiros e, nos alterados, as linhas
acrescentadas; sem o `pnpm-lock.yaml` (que não mudou).

### 20.1 O que foi portado (PHP)

| Parte                                                                                                           | Arquivos |    Linhas | De código |
| --------------------------------------------------------------------------------------------------------------- | -------: | --------: | --------: |
| Páginas (`E/pages/`: `painel`, `pacientes`, `paciente`, `editar`, `relatorio`, `roteiro`, `importar`, `config`) |        8 |     1 654 |     1 448 |
| Biblioteca e entrada (`E/lib.php`, `E/module.php`, `E/index.php`)                                               |        3 |       789 |       491 |
| SQL das tabelas (`sql/modules/enfermagem.sql`)                                                                  |        1 |       161 |        93 |
| **Total portado**                                                                                               |   **12** | **2 604** | **2 032** |

Fora da conta: o núcleo usado sem mudança (sessão, permissões, auditoria,
tradutor, `settings`, notificações) e os goldens `enf_alerta.json` e
`enfermagem.json` (da caracterização).

### 20.2 O que foi escrito (TypeScript, testes e publicação)

| Código                                                                                                                                                                                           |    Arquivos |    Linhas | De código |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------: | --------: | --------: |
| API (`apps/api/src/modulos/enfermagem/`: `regras`, `consultas`, `rotas`, `importacao`, `vagas`, `relatorio`, `auditoria`, `enderecosAntigos`, `modulo`; alterado: o registro de módulos)         |       9 + 1 |     3 738 |     2 747 |
| Telas (`apps/web/src/paginas/enfermagem/`, 12 arquivos; alterados: rotas, menu, `api.ts`, `sessao.ts`, `Shell`, `AvisoDeSessao`, `telas.css`, o `Formulario` dos Documentos e o `tsconfig.json`) |      12 + 9 |     3 569 |     3 094 |
| Contratos Zod, catálogo e mensagens (`packages/shared/src/enfermagem/`; alterado: o índice)                                                                                                      |      11 + 1 |     1 257 |       840 |
| Schema Drizzle das tabelas `enf_*` (alterados: o índice e o `flag.ts`)                                                                                                                           |       1 + 2 |       165 |       117 |
| **Total do código**                                                                                                                                                                              | **33 + 13** | **8 729** | **6 798** |

| Testes                                                                                                                                                                                                                                                                                                        |    Linhas | De código |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------: | --------: |
| Diferenciais contra o PHP (`enfermagem-golden`, `enfermagem-fluxos`, as divergências só do app e o harness `diferencial/php/enfermagem.php`)                                                                                                                                                                  |     1 956 |     1 700 |
| Integração (`enfermagem-rotas`, `enfermagem-carga`, `enfermagem-medicoes` e os casos novos em `usuario-do-banco`; o ajuste em `nucleo-arquivos`)                                                                                                                                                              |     3 189 |     2 760 |
| Unidade da API (`enfermagem-leitura` e os casos novos em `implantacao`)                                                                                                                                                                                                                                       |       360 |       273 |
| Apoio da API (`apoio/enfermagem.ts`; `php.ts` e `servidorPhp.ts` alterados)                                                                                                                                                                                                                                   |        84 |        63 |
| Unidade dos pacotes (`shared/test/enfermagem.test.ts` e as `enf_*` no `schema-confere`)                                                                                                                                                                                                                       |       156 |       129 |
| E2E (6 specs `enfermagem-*`, o apoio e as contas, a trava `comTrava`, o projeto `modulo-desligado`) e os ajustes de outras specs para `--workers=2` (`documentos-*`, `intranet-permissoes`, `shell`, `nucleo-auditoria`; ~245 linhas são só a reindentação dos testes que passaram a segurar a trava em 19.2) |     3 142 |     2 655 |
| Roteiro dos testadores no ambiente (`e2e-ambiente/enfermagem.roteiro.ts` e `playwright.ambiente.config.ts`)                                                                                                                                                                                                   |       899 |       777 |
| **Total dos testes**                                                                                                                                                                                                                                                                                          | **9 786** | **8 357** |

Publicação: `deploy/vps/mariadb/webapp-privilegios.txt`, +18 linhas (os
GRANT por coluna das tabelas `enf_*`). Documentos: esta especificação
(2757 linhas no fechamento), o roteiro dos testadores (719) e as notas em
`README.md` (+65), `arquitetura.md` (+38) e `migracao-total.md` (+16).

**Proporções** (linhas de código): **3,3 linhas de TypeScript por linha de
PHP portada** (Planejamento: 2,6; Documentos parte 1: 1,7; núcleo: 1,8;
piloto: 2,9); **4,1 de testes** (Planejamento: 1,1; Documentos: 1,8;
núcleo: 3,0; piloto: 3,7); **7,5 no total** (Planejamento: 3,7;
Documentos: 3,5; núcleo: 4,8; piloto: 6,6). O código pesa mais que nos
outros portes porque o módulo é pequeno e quase tudo nele é regra ou tela:
o PHP de 2 032 linhas vira um servidor que também protege o processo único
do Node (as vagas de XE20, a leitura linear do CSV, os tetos de XE22/XE23)
e telas com estado (o algo por salvar, a sessão que cai no meio da ficha,
o diálogo do EXCLUIR). Os testes pesam como no piloto: dado de saúde, regras
com muitos ramos e três rodadas de correção da importação.

### 20.3 Testes, por tipo

Os casos do módulo, contados na rodada limpa (um laço que gera um caso por
linha do gabarito conta como um caso só, como o Vitest e o Playwright
contam):

| Tipo                                |  Testes | Onde                                                                                                                                                                                    |
| ----------------------------------- | ------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unidade                             |      31 | `packages/shared/test/enfermagem.test.ts` 13; `unidade/enfermagem-leitura` 15; `implantacao` 2 (os da etapa); as `enf_*` no `schema-confere` 1                                          |
| Integração da API                   |      57 | `enfermagem-rotas` 47, `enfermagem-carga` 8 e os 2 da etapa em `usuario-do-banco`; mais 8 medições que só rodam com `MEDIR_ENFERMAGEM=1`                                                |
| Diferenciais contra o PHP (8.3/8.4) |      38 | `enfermagem-fluxos` 32 e `enfermagem-golden` 6 (dentro destes, os 17 514 casos de `enf_alerta` e os 387 de `enfermagem`, um a um, mais a fixture `enf_base` gravada num banco de teste) |
| E2E (Playwright, build de produção) |      52 | `enfermagem-roteiro` 17, `enfermagem-fluxos` 10, `enfermagem-revisao2` 9, `enfermagem-revisao1` 8, `enfermagem-permissoes` 7, `enfermagem-fechamento` 1                                 |
| **Total**                           | **178** |                                                                                                                                                                                         |
| Roteiro (fora da suíte)             |      32 | `e2e-ambiente/enfermagem.roteiro.ts`, ENF-01 a ENF-32 no ambiente de testes (§15.3, 19.3 e 19.4)                                                                                        |

Na rodada limpa, o workspace inteiro teve 1 460 casos de Vitest verdes (15
pulados) e 199 de e2e. O piloto teve 353 testes para 3 457 linhas de PHP;
Documentos parte 1, 273 para 6 065; o núcleo, 362 para 4 366; o
Planejamento, 334 para 8 531; a Enfermagem, 178 para 2 604 — menos casos
por linha que o piloto, mas cada caso do golden e dos diferenciais compara
muitos dados (o `enfermagem-golden` sozinho confere 17 901 entradas do
PHP).

### 20.4 Tempo

Relógio pelas datas dos commits do branch (`git log --format='%ci %s'
9ec2aea..HEAD`) e pela criação do branch (22/12, 19:27, no reflog). As
etapas rodaram na mesma máquina (4 CPUs, duas vagas para comando pesado)
que as das outras frentes (Planejamento, Manutenção, Aparência, Chat,
Administração e Documentos parte 2, ao mesmo tempo); as janelas abaixo
incluem a espera pelas vagas, que não deu para separar, e um reinício da
máquina durante o Integrar.

| Etapa                                                            | Quando (UTC)              |      Relógio |
| ---------------------------------------------------------------- | ------------------------- | -----------: |
| Especificar                                                      | 22/12, 19:27–20:26        |       0 h 59 |
| API                                                              | 22/12, 20:26–22:15        |       1 h 49 |
| Telas                                                            | 22/12, 22:15–23:48        |       1 h 33 |
| Integrar (com um reinício da máquina)                            | 22/12 23:48 – 23/12 03:39 |       3 h 51 |
| **Construção**                                                   |                           |   **8 h 12** |
| Revisão, rodada 1 (4 lentes), verificação dos achados e correção | 23/12, 03:39–13:24        |       9 h 45 |
| Revisão, rodada 2, verificação e correção                        | 23/12, 13:24–17:16        |       3 h 52 |
| Verificação independente das correções e correção das correções  | 23/12, 17:16–20:33        |       3 h 17 |
| Conferência final (esta; retomada depois de uma interrupção)     | 23/12, 20:33–22:36        |       2 h 03 |
| **Total**                                                        | 22–23/12                  | **~27 h 09** |

Construir levou ~30% do tempo; revisar, verificar e corrigir,
~62%; a conferência final, ~8% (Planejamento: ~41%, ~54% e ~5%;
Documentos parte 1: ~26%, ~65% e ~6%). As revisões confirmaram 31 achados
(18 na rodada 1, dois deles o mesmo defeito; 12 na rodada 2; 1 na
verificação independente), todos corrigidos com teste; a conferência final
achou 1 teste que faltava (o e2e dos endereços antigos), 2 corridas entre
workers em e2e de outros módulos e 5 pontos de documentação (19.2).

**Ritmo:** ~2 600 linhas de PHP em 8 h 12 de construção ≈ **320 linhas por
hora** só construindo (Planejamento: ~860; núcleo: ~720; Documentos parte 1:
~1 000). No **nível 1** do plano (construção, as duas rodadas com as
correções e a conferência final: ~23 h 52) ≈ **109 linhas por hora**; no
**nível 2** (tudo, com a verificação independente e a correção das
correções: ~27 h 09) ≈ **96** (Planejamento: ~350; Documentos parte 1:
~352; núcleo: ~250).

**Contra a estimativa** (`migracao-total.md` §5: a etapa 5 é "pequena, sem
arquivo nem rotina"; §11.1: 2 743 linhas com o SQL; §11.3, bloco B a 190–310
linhas por hora): 8,8 a 14,4 h no nível 1 e 11,7 a 19,1 h no nível 2
(× 1,32). Saiu ~23 h 52 no nível 1 e ~27 h 09 no nível 2 — **acima das
duas faixas**, 1,7 vezes a ponta de cima do nível 1 e 1,4 vezes a do
nível 2. O ritmo do nível 2 (~96) ficou abaixo até da ponta de baixo do
bloco B (190): para um módulo pequeno, o custo fixo de
cada etapa (subir ambientes, bancos e o PHP vivo, as quatro lentes de
revisão, a rodada completa de cada correção) pesa mais que as linhas; e a
estimativa não previa um módulo pequeno com três rodadas de correção de
carga.

### 20.5 O que foi mais caro

1. **A importação do CSV num processo só** (seg1-01/carga1-01, carga2-02 e a
   correção das correções): no PHP, uma leitura quadrática derruba só o
   pedido; no Node, parava todo mundo. Foram três rodadas até a leitura
   linear com o relógio contando o trabalho real (§18), mais as vagas de
   XE20 para o painel, a lista, o relatório e a importação. Sozinha, é a
   maior parte da rodada 1 e toda a correção das correções.
2. **A rodada 1** (9 h 45, 18 achados nas quatro lentes): a janela que mais
   pesa e a que mais inclui espera da máquina; trouxe os privilégios por
   coluna das `enf_*`, o teto da ficha (XE22), a ficha que não perde o
   digitado e o percentual do PHP 8.4 (PDE16).
3. **Fidelidade nos detalhes** (fid1-01, fid1-02, fid2-01, fid2-02): o
   percentual que o PHP 8.4 arredonda diferente do 8.3 (PDE16), o BOM do CSV
   antes de decidir a codificação, o padrão dos campos de data do formulário
   e o `strtolower` do endereço antigo, cada um conferido nos dois PHP pelo
   diferencial.
4. **Telas com estado** (web1-01 a web1-06, web2-01 a web2-05, seg2-01): a
   ficha que não se relê sozinha e não perde o digitado, o "Cancelar envio"
   depois dos 100% da importação, o "algo por salvar", o campo do EXCLUIR, o
   filtro de médico com milhares de nomes (XE23).

### 20.6 O que os portes anteriores baratearam

- **Os serviços do núcleo prontos** (etapa 1): auditoria só com ids, o
  tradutor de endereços antigos (aqui só o mapa do módulo,
  `enderecosAntigos.ts`, 78 linhas), `settings`, o log sem dado sensível e
  as datas; nada disso foi escrito de novo.
- **A infraestrutura de teste**: o harness diferencial e o `ServidorPhp`
  (o PHP vivo nos dois lados, 8.3 e 8.4), o `defineModule` com o
  `verificar:permkeys`, os goldens da caracterização (a regra de alerta e de
  status já tinha 17 901 casos prontos) e o e2e contra o build de produção.
- **O roteiro e o ambiente de testes**: o `ambiente-testes.php` já semeava a
  Enfermagem; o roteiro ENF-01 a ENF-32 virou um spec do
  `e2e-ambiente` sem montar dados à mão.
- **As lições de carga do Documentos e do núcleo** (o processo único do
  Node): as vagas e o "ceder a vez" já tinham forma; o que custou foi achar
  onde a Enfermagem precisava deles.
