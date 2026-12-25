# Porte do RH — etapa 6 da migração total (especificação)

Este documento é a especificação da **etapa 6** do plano da migração total
([`migracao-total.md`](migracao-total.md), §3.6 e §5): o módulo **RH**
inteiro, em três partes no mesmo branch.

- **Parte (a), esta especificação:** RH1 a RH3 — o módulo (roteador com o
  mapa rota → permissão, menu, abas da Administração), o envio e o download
  de arquivos sobre o serviço de arquivos do núcleo, a limpeza do RH como
  tarefa, o **cadastro do funcionário** com os vencimentos automáticos, o
  **acesso ao portal** (EmployeeAccess) e a aba "Acessos dos funcionários"
  com o reenvio em massa, a **ficha** (abas, impressão, CSV, anonimização,
  exclusão), departamentos e cargos, documentos e EPIs, **atestados**,
  histórico salarial, pontos, elogios, catálogo de treinamentos e as rotas
  sem tela (conclusão de treinamento, advertência, dependente, assinatura).
- **Parte (b), depois:** vencimentos (tela e rotina), agenda, férias,
  escalas, vacinas e o painel.
- **Parte (c), depois:** portal do funcionário, recrutamento e banco de
  talentos, comunicados, pesquisas, brindes, solicitações, onboarding,
  aniversariantes e o canal de denúncias.

As partes (b) e (c) **acrescentam** requisitos a este documento, sem
reescrever os daqui: os requisitos ganham prefixos próprios (**RHB**_n_ e
**RHC**_n_) e as divergências, defeitos e decisões continuam numa faixa por
parte (§12).

Etapas desta frente, como nos portes anteriores: **especificar** (este
documento, os contratos Zod em `packages/shared/src/rh/`, o schema Drizzle e
as dependências), construir (API, telas), integrar, revisar, verificar e
fechar. Nada é publicado em produção antes do dia da virada (o deploy
prepara, não liga).

Convenções (as mesmas de [`porte-manutencao.md`](porte-manutencao.md) e
[`porte-nucleo.md`](porte-nucleo.md)):

- **RHA**_n_ é um **requisito** da parte (a): um comportamento observável do
  PHP atual que o porte reproduz, com a origem em `arquivo:linha`. `R/` quer
  dizer `modules/rh/`, `C/` quer dizer `modules/rh/app/controllers/`, `H/`
  quer dizer `modules/rh/app/helpers/` e `V/` quer dizer
  `modules/rh/app/views/`. As linhas são as do PHP em `67e67fb`
  (23/12/2026).
- **XR**_n_ é uma **divergência deliberada** (§5): segurança, LGPD, defeito
  do PHP corrigido no app ou impossibilidade técnica, cada uma justificada e
  com o teste que a prova. Faixas: (a) XR1–XR99, (b) XR101–XR199, (c)
  XR201–XR299.
- **PDR**_n_ é um **defeito do PHP achado neste porte** (§6), com a
  reprodução. Pela regra da migração total (plano, §2), o defeito é
  corrigido **só no app novo**, com teste e divergência registrada; por
  decisão do dono de 24/12/2026
  ([`migracao-total.md`](migracao-total.md#2-princípios), §2, item 3), o
  PHP não é corrigido, nem o PDR1, que é urgente de segurança: os PDR ficam
  no PHP até a virada. Mesmas faixas (PDR1–PDR99 na parte a).
- **DR**_n_ é uma **decisão tomada por padrão** (§4), registrada como
  "padrão a confirmar pelo dono" e escrita de forma a ser trocada sem refazer
  o resto. Mesmas faixas.
- Textos entre aspas são exatos (acentos, pontuação, travessões). Os textos
  **sem acento** ("Titulo obrigatorio.", "Advertencia registrada.") são assim
  no PHP e ficam iguais.
- "Gesto": o que a pessoa faz na tela. Os diferenciais comparam o mesmo
  gesto nos dois lados, não só o mesmo dado.
- **LGPD**: dados de RH e de saúde são sensíveis. Em log, journal,
  auditoria, registro de rotina e saída de script vão **só ids e contagens**
  — nada de nome, CPF, data de nascimento, e-mail, senha, texto livre ou
  dado clínico.

---

## Sumário

1. [Escopo e fontes lidas](#1-escopo-e-fontes-lidas)
2. [Requisitos](#2-requisitos)
3. [Superfície nova](#3-superfície-nova)
4. [Decisões tomadas por padrão (a confirmar pelo dono)](#4-decisões-tomadas-por-padrão-a-confirmar-pelo-dono)
5. [Divergências deliberadas](#5-divergências-deliberadas)
6. [Defeitos do PHP achados](#6-defeitos-do-php-achados)
7. [Testes](#7-testes)
8. [Colunas que a parte (a) lê e grava, e privilégios do banco](#8-colunas-que-a-parte-a-lê-e-grava-e-privilégios-do-banco)
9. [Contratos Zod](#9-contratos-zod)
10. [Schema Drizzle](#10-schema-drizzle)
11. [Dependências](#11-dependências)
12. [Encaixe das partes (b) e (c)](#12-encaixe-das-partes-b-e-c)
13. [Pendências e riscos](#13-pendências-e-riscos)
14. [Estado no servidor (etapa 6a — API)](#14-estado-no-servidor-etapa-6a--api)
15. [Estado na web (etapa 6a — Web)](#15-estado-na-web-etapa-6a--web)
16. [Estado na publicação (etapa 6a — Deploy)](#16-estado-na-publicação-etapa-6a--deploy)
17. [Estado na integração (etapa 6a — Integrar)](#17-estado-na-integração-etapa-6a--integrar)
18. [Velocidade do porte](#18-velocidade-do-porte)

---

## 1. Escopo e fontes lidas

### 1.1 O que entra (lido linha a linha)

| Arquivo                                     | Linhas | Para quê                                               |
| ------------------------------------------- | -----: | ------------------------------------------------------ |
| `R/index.php`                               |    152 | roteador, mapa rota → permissão, redirecionamentos     |
| `R/module.php`                              |    429 | catálogo (29 recursos, 6 presets), menu, abas, cron    |
| `R/admin_panel.php`                         |     60 | abas da Administração (departamentos, cargos, acessos) |
| `R/config/app.php`                          |     32 | limites de envio, alerta de vencimento, paginação      |
| `C/EmployeeController.php`                  |    849 | lista, cadastro, ficha, edição, acesso, LGPD, CSV      |
| `C/EmployeeAccessController.php`            |    190 | aba de acessos, criar para todos, reenvio em massa     |
| `C/DepartmentController.php`                |    150 | departamentos                                          |
| `C/PositionController.php`                  |    129 | cargos                                                 |
| `C/DocumentController.php`                  |    102 | documentos e EPIs                                      |
| `C/CertificateController.php`               |    152 | atestados                                              |
| `C/SalaryHistoryController.php`             |     23 | histórico salarial                                     |
| `C/ScoreController.php`                     |     77 | pontos                                                 |
| `C/ComplimentController.php`                |     69 | elogios                                                |
| `C/TrainingController.php`                  |     65 | catálogo e conclusão de treinamento                    |
| `C/WarningController.php`                   |     29 | advertência (sem tela)                                 |
| `C/DependentController.php`                 |     28 | dependente (sem tela)                                  |
| `C/SignatureController.php`                 |     28 | assinatura (sem tela)                                  |
| `C/DownloadController.php`                  |    154 | download por tipo                                      |
| `C/ExpirationController.php` (136-172)      |     37 | `syncToSchedule` (usado pelo cadastro)                 |
| `H/EmployeeAccess.php`                      |    688 | acesso ao portal, reenvio, vínculo, presets            |
| `H/Upload.php`                              |    341 | envio, raízes, tokens, colunas de arquivo              |
| `H/Lgpd.php`                                |    184 | anonimização                                           |
| `H/AuditLog.php`                            |     82 | auditoria do RH (U2)                                   |
| `H/FileCache.php`                           |    137 | cache em arquivo                                       |
| `H/Export.php`                              |     37 | CSV                                                    |
| `H/Pagination.php`                          |     77 | paginação                                              |
| `H/Sanitize.php`                            |    176 | coleta e validação dos campos                          |
| `R/cron/cleanup.php`                        |    158 | limpeza                                                |
| modelos usados (`Model`, `Employee`, ...)   |    381 | consultas da ficha                                     |
| telas (`V/employees/*`, `V/admin/access*`…) |  2 258 | campos, rótulos, abas, confirmações                    |

Também lidos: [`migracao-total.md`](migracao-total.md) (§1–§8, §10),
[`porte-nucleo.md`](porte-nucleo.md) (limpeza, cron, tarefas, arquivos),
[`porte-administracao.md`](porte-administracao.md) (contas, fichas de
permissão, privilégios), [`porte-manutencao.md`](porte-manutencao.md)
(modelo deste documento), o roteiro
[`roteiro-de-testes/rh.md`](../../docs/roteiro-de-testes/rh.md) (RH-03 a
RH-13, RH-34, RH-47) e as correções U2, U3, L6 e senhas/meses em
[`correcoes-legado.md`](../../docs/correcoes-legado.md).

### 1.2 Correções urgentes que já estão em produção e não podem ser desfeitas

- **U2**: auditoria do RH só com ids e nomes de campos (`AuditLog::campos`,
  `H/AuditLog.php`). O app grava igual (RHA100).
- **U3**: limpeza de órfãos respeita todas as colunas de arquivo, suspende
  em qualquer falha de leitura, poupa arquivos com menos de 24 h e nomes fora
  do padrão (RHA105).
- **L6**: conta do Moodle ou sem senha do portal não é vinculada pelo CPF
  (RHA70).
- **Senhas/meses**: custo 12 e prefixos `$2y$/$2a$/$2b$`, `nascimentoValido`
  com `somarMeses`, reenvio com trava, transação e "mudou desde a prévia"
  (RHA93–RHA96).

### 1.3 O que já existe no núcleo e é usado (não reinventar)

`defineModule` (menu, rotas públicas, rotas sem rastro, tarefas, endereços
antigos); `PermKey` do catálogo escrito à mão (`permissoes/catalogo.ts`,
bloco `rh`); `registrarAuditoria`; `notificar`; o serviço de arquivos
(`PERFIL_RH`, `destinoDoEnvio`, `caminhoDoToken`, `baixarPorTipo`); as
tarefas (`dist/tarefas.js`, trava `GET_LOCK`); `GravadorDeContas` e
`atualizarConta` com `marcarEpoca` (etapa 3); `gravarFicha` das permissões;
`emailSubstituto` (L5); `@node-rs/bcrypt` custo 12 (`nucleo/senhas.ts`);
`nucleo/datas.ts` (`somarMeses`); Redis do núcleo.

---

## 2. Requisitos

### A. Módulo, acesso, menu e roteador

- **RHA1** — Módulo `rh` com 29 recursos e 6 presets (admin, rh, gestor,
  visualizador, funcionario, comissao), na ordem do manifesto
  (`R/module.php:31-355`). O catálogo do app é o bloco `rh` de
  `permissoes/catalogo.ts`; o teste confere com o `module.php` exportado.
- **RHA2** — Mapa de 34 páginas → permissão mínima, exigida **antes** do
  despacho (`R/index.php:84-137`): 18 com chave (`dashboard.view`,
  `employees.view`, `employee_documents.view`, `certificates.create`, …) e 16
  com `null` (a ação decide). O app repete a porta em cada rota, ação por
  ação (§3.1).
- **RHA3** — `page=logout` vai para o logout do núcleo; login, redefinição,
  dois fatores e perfil vão para o núcleo (`R/index.php:33-41`).
- **RHA4** — Raiz do módulo sem página: quem tem `dashboard.view` vai ao
  painel; senão, ao primeiro item do menu que pode abrir; sem item, segue
  para o painel e o 403 (`R/index.php:42-60`).
- **RHA5** — `page=users` vai para `employees` (`R/index.php:62-64`).
- **RHA6** — GET de `departments`/`positions` vai para a aba da
  Administração, mantendo `action=create|edit` e `id`
  (`R/index.php:65-76`).
- **RHA7** — Página desconhecida volta à raiz; ação desconhecida ou não
  pública cai em `index()`; `complaint_track` força `action=track`
  (`R/index.php:120-150`).
- **RHA8** — Menu filtrado pela permissão: seção "Minha Área" (`my.view`) e
  seção "RH" com os itens na ordem e com os ícones do manifesto
  (`R/module.php:356-394`). Esta parte liga os itens "Funcionários" e
  "Treinamentos"; os demais entram com as partes (b) e (c).
- **RHA9** — Abas da Administração desta parte: Departamentos
  (`departments.view`, `bi-building`), Cargos (`positions.view`,
  `bi-diagram-3`), "Acessos dos funcionários" (`employee_access.view`,
  `bi-person-lock`) (`R/module.php:405-407`). Aba desconhecida: 404 "Aba de
  configuração desconhecida."; ação desconhecida cai na primeira permitida
  (`R/admin_panel.php:35-58`).
- **RHA10** — Cada ação repete a sua permissão (`core_require` no início de
  cada método; tabela em §3.1).
- **RHA11** — Todo POST passa pelo CSRF; o resultado volta como aviso
  (`Session::flash`) na tela seguinte (`V/layout/header.php:16-21`). No app,
  o aviso volta no corpo JSON e é mostrado como texto (XR12).
- **RHA12** — Paginação de 20 por página, parâmetro `p`, janela de ±2
  páginas, "«"/"»" e rodapé "N funcionário(s) encontrado(s)"
  (`H/Pagination.php`, `R/config/app.php`).

### B. Envio e download de arquivos

- **RHA13** — Envio: até 5 MB, extensões `pdf, jpg, jpeg, png, doc, docx,
xls, xlsx`, MIME real conferido (`R/config/app.php`,
  `H/Upload.php:122-240`). No app: `PERFIL_RH` do serviço de arquivos.
- **RHA14** — Nome aleatório `<32 hex>_<unix>.<ext>`; subpastas públicas
  `employees`, `photos`, `announcements`, `rewards` (raiz pública); as demais
  na raiz privada (`H/Upload.php:107-121`).
- **RHA15** — Textos de erro do envio (`H/Upload.php:329-341`), repetidos
  pelo serviço de arquivos do núcleo.
- **RHA16** — Token gravado: `uploads/<sub>/<nome>` (pública) ou
  `storage/uploads/<sub>/<nome>` (privada); a leitura procura nas duas raízes
  (`H/Upload.php:258-296`). O app lê os dois formatos (`caminhoDoToken`),
  recusa `..`, NUL e a pasta `complaints/`.
- **RHA17** — Apagar um arquivo procura nas duas raízes
  (`H/Upload.php:241-257`).
- **RHA18** — Link do arquivo:
  `index.php?m=rh&page=files&action=get&type=&id=`
  (`H/Upload.php:314-328`); a foto usa o endereço público
  (`H/Upload.php:297-313`).
- **RHA19** — Download por tipo com a permissão de cada um
  (`C/DownloadController.php:51-121`): `document`
  (`employee_documents.view`) e `certificate` (`certificates.view`) nesta
  parte; `expiration`, `vaccine` (b) e `announcement`, `resume`, `complaint`
  (c) entram com as suas partes.
- **RHA20** — Erros do download: 400 "Requisição inválida." / "Tipo
  inválido."; 404 "Arquivo não encontrado." / "Arquivo não disponível."
  (`C/DownloadController.php:24-50,147-154`).
- **RHA21** — Auditoria `download` com o tipo e o id
  (`C/DownloadController.php:24-50`).
- **RHA22** — Entrega `inline` com o nome do arquivo
  (`C/DownloadController.php:122-146`).

### C. Funcionários: lista, filtros, exportação e impressão

- **RHA23** — Lista com nome, CPF, cargo, departamento, contrato, situação e
  admissão, em ordem de `full_name` (`C/EmployeeController.php:17-87`,
  `V/employees/index.php`).
- **RHA24** — Busca em nome, CPF e e-mail (`LIKE`); com 3 dígitos ou mais,
  também no CPF sem pontos e traço (`C/EmployeeController.php:17-87`).
  Placeholder "Nome, CPF ou e-mail...".
- **RHA25** — Filtros de situação, departamento e contrato; o select de
  departamentos lista só os ativos (`C/EmployeeController.php:17-87`).
- **RHA26** — Paginação de 20 (RHA12), rodapé com o total.
- **RHA27** — CSV com `employees.export`: colunas Nome, CPF, Nascimento,
  Sexo, Telefone, E-mail, Cargo, Departamento, Admissão, Contrato, Status;
  arquivo `funcionarios_AAAA-MM-DD.csv`, BOM e `;`
  (`C/EmployeeController.php:686-727`, `H/Export.php`). O PHP filtra só pela
  situação (PDR4); o app respeita situação e departamento (XR11).
- **RHA28** — Auditoria `export` em `employees`, sem id
  (`C/EmployeeController.php:723`).
- **RHA29** — O link do CSV na lista leva situação e departamento
  (`V/employees/index.php`).
- **RHA30** — Ficha impressa: título "Ficha Funcional — NOME", seções da
  ficha, rodapé "Documento gerado automaticamente pelo sistema RH em ...",
  marca da instituição; auditoria `print` (`C/EmployeeController.php:634-685`,
  `V/employees/print.php`).

### D. Departamentos (aba da Administração)

- **RHA31** — Lista com a contagem de funcionários ativos; criar com nome
  obrigatório e único: "Nome é obrigatório.", "Já existe um departamento com
  este nome.", "Departamento criado com sucesso."
  (`C/DepartmentController.php:16-68,144-150`).
- **RHA32** — Editar: "Departamento não encontrado.", mesmas validações,
  "Departamento atualizado." (`C/DepartmentController.php:69-116`).
- **RHA33** — Excluir só sem funcionários: "Não é possível excluir: existem
  funcionários vinculados."; senão "Departamento excluído."
  (`C/DepartmentController.php:117-143`). Cargos e treinamentos do
  departamento ficam sem departamento (FK `SET NULL`).
- **RHA34** — Auditoria `create`/`update`/`delete` em `departments`, só com
  o id (`C/DepartmentController.php:63,111,133`).

### E. Cargos (aba da Administração)

- **RHA35** — Lista com o departamento; criar: "Cargo criado com sucesso."
  (`C/PositionController.php:16-65`). O PHP não exige o título (PDR8; XR15).
- **RHA36** — Editar: "Cargo não encontrado.", "Cargo atualizado."; o select
  lista só departamentos ativos (`C/PositionController.php:66-108`) — o
  departamento inativo já gravado se perdia (PDR9; XR1).
- **RHA37** — Excluir só sem funcionários: "Não é possível excluir: existem
  funcionários vinculados." / "Cargo excluído."
  (`C/PositionController.php:109-129`).
- **RHA38** — Auditoria em `job_positions`, só com o id.

### F. Cadastro e edição do funcionário

- **RHA39** — Formulário com os campos e rótulos de `V/employees/form.php`:
  dados pessoais, endereço (UF em lista), vínculo (cargo, departamento,
  admissão, contrato `CLT/PJ/Temporario/Estagio/Terceirizado`, situação e
  datas), conselho regional (`N/A`, `COREN`, `CRM`, `CRF`), ASO e
  observações; foto opcional.
- **RHA40** — Coleta como `getFormData` (`C/EmployeeController.php:742-773`):
  `Sanitize::string` nos textos, CPF só dígitos, datas `AAAA-MM-DD` ou
  `D/M/AAAA` com ano ≥ 1900, e-mail minúsculo (inválido vira vazio),
  telefone filtrado, ids inteiros, conselho vazio vira `N/A`.
- **RHA41** — Validação na ordem do PHP, todas as mensagens juntas
  (`C/EmployeeController.php:775-822`): "Nome completo é obrigatório.", "CPF
  é obrigatório." / "CPF inválido.", "Data de nascimento é obrigatória.",
  "Sexo é obrigatório.", "Data de admissão é obrigatória.", "Data do último
  exame admissional/periódico é obrigatória.", "Data do próximo exame (ASO) é
  obrigatória." / "A data do próximo ASO deve ser posterior ao último
  exame.", "Conselho Regional inválido.", "Número do conselho é
  obrigatório.", "Data de validade do conselho é obrigatória.", "Já existe um
  funcionário com este CPF.".
- **RHA42** — CPF válido pelos dois verificadores, sem 11 dígitos iguais
  (`H/Sanitize.php`, `isValidCpf`).
- **RHA43** — Datas como `Sanitize::date`: vazio e "0" viram nulo; data de
  calendário real (`H/Sanitize.php`).
- **RHA44** — E-mail e telefone como `Sanitize::email`/`::phone`.
- **RHA45** — Conselho fora da lista é recusado; com conselho, número e
  validade são obrigatórios.
- **RHA46** — CPF repetido recusado (exceto o próprio na edição).
- **RHA47** — Foto no cadastro vai para `employees/` (pública); falha de
  envio é **ignorada** em silêncio (PDR5; XR5).
- **RHA48** — Gravação numa transação: `INSERT` do funcionário, registro
  `admissao` "Funcionário cadastrado no sistema" na data de admissão,
  vencimentos automáticos (RHA55) e `EmployeeAccess::ensure` (RHA68)
  (`C/EmployeeController.php:110-200`).
- **RHA49** — Erro na gravação: "Falha ao cadastrar funcionário. Verifique
  os dados e tente novamente." (`C/EmployeeController.php:173`).
- **RHA50** — Depois: auditoria `create` em `employees` com os **nomes** dos
  campos preenchidos (+ `photo`) (U2), cache do painel invalidado, aviso
  "Funcionário cadastrado com sucesso." com o resultado do acesso, e o erro
  do acesso num aviso à parte "Acesso ao portal não criado: ..."; volta à
  ficha (`C/EmployeeController.php:176-199`).
- **RHA51** — CEP preenche o endereço pela ViaCEP direto do navegador
  (`V/employees/form.php:332-380`) (DR1).
- **RHA52** — Edição lista só departamentos e cargos ativos
  (`C/EmployeeController.php:342-367`): o valor inativo gravado se perdia
  (PDR9; XR1).
- **RHA53** — Atualização (`C/EmployeeController.php:372-476`): sem
  transação (PDR6); a foto antiga é apagada antes do `UPDATE` (PDR6); grava
  registro `alteracao` com "Campo: antigo → novo" para nome, CPF, telefone,
  e-mail, contrato, situação, departamento e cargo
  (`C/EmployeeController.php:832-849`, DR7); mudança de situação grava
  registro (`afastado`→`afastamento`, `desligado`→`desligamento`,
  `ativo`→`retorno`, senão `alteracao`) "Status alterado de X para Y".
- **RHA54** — Efeitos da atualização: mudou o departamento →
  `syncDepartment`; `desligado` desativa a conta vinculada (administrador
  não, com aviso); voltar de `desligado` reativa; `syncUsername` troca o
  login que era o CPF antigo; auditoria `update` com os nomes dos campos
  alterados; "Funcionário atualizado com sucesso." com as notas do acesso
  (`C/EmployeeController.php:440-476`, `H/EmployeeAccess.php:556-629`).

### G. Vencimentos automáticos (só gravação)

- **RHA55** — No cadastro: ASO (`aso_periodico`, "ASO Periódico", "Gerado
  automaticamente a partir do cadastro.", alerta 30) e, com conselho e
  validade, "Conselho Regional — <conselho> <número>" (`conselho_regional`);
  cada um ganha a linha na agenda "Vencimento: <título>", cor `#dc3545`,
  tipo `vencimento` (`C/EmployeeController.php:206-252`,
  `C/ExpirationController.php:136-172`).
- **RHA56** — A edição **não** sincroniza os vencimentos automáticos
  (paridade; a tela de vencimentos é da parte b).

### H. Ficha

- **RHA57** — Ficha com o funcionário, o nome do departamento e do cargo;
  inexistente: "Funcionário não encontrado." (`C/EmployeeController.php:257-337`).
- **RHA58** — Abas: Dados, Salário (condicional), Documentos, Treinamentos,
  EPIs, Vencimentos, Atestados, Vacinas (condicional), Pontuação, Elogios,
  Histórico (`V/employees/show.php`). A ficha mostra o CPF inteiro.
- **RHA59** — Documentos separados por `doc_type`: `Treinamento` na aba
  Treinamentos, `EPI` na aba EPIs, os demais em Documentos (DR4).
- **RHA60** — Histórico com o nome de quem registrou, mais recente primeiro.
- **RHA61** — Vencimentos com a situação calculada na tela
  (`V/employees/show.php:368-373`): vencido, próximo (até `alert_days`) ou
  válido. O PHP usa a hora do dia e marca "Vencido" no próprio dia (PDR15;
  DR6).
- **RHA62** — Atestados com CID, médico e CRM visíveis a quem tem
  `employees.view` (PDR12; XR4).
- **RHA63** — Pontuação (lista e total) e elogios.
- **RHA64** — Salário só com `salary_history.view|create|delete`; atual =
  o de vigência mais recente até hoje.
- **RHA65** — Vacinas só com `vaccines.view` (aba da parte b).
- **RHA66** — Ações rápidas e textos de confirmação da ficha
  (`V/employees/show.php`).

### I. Acesso ao portal (EmployeeAccess)

- **RHA67** — Vínculo em `rh_user_profile` (um funcionário por conta, uma
  conta por funcionário); `link` solta o funcionário de outras contas, grava
  com `ON DUPLICATE KEY UPDATE` e aplica o preset `funcionario` somando às
  permissões que a conta já tem (administrador não recebe)
  (`H/EmployeeAccess.php:514-532,640-654`).
- **RHA68** — `ensure`, nesta ordem (`H/EmployeeAccess.php:78-163`): CPF
  inválido → erro; já vinculado → `exists`; conta com login = CPF →
  vinculada a outro funcionário (erro), conta que não prova identidade
  (RHA70) ou vínculo com auditoria `employee_access.link`
  `{employee_id, origem:'cpf'}`; conta com e-mail = CPF → erro; senão cria a
  conta (login = CPF, e-mail real ou substituto, senha padrão com custo 12,
  ativa, troca obrigatória), carimba a troca, vincula e audita
  `employee_access.create {employee_id}`.
- **RHA69** — Senha padrão = nascimento `ddmmaaaa`; sem nascimento, o CPF
  (decisão do dono: mantida). E-mail substituto `<cpf>@sem-email.local`
  (`emailSubstituto`, L5) (`H/EmployeeAccess.php:21-39,676-688`).
- **RHA70** — L6: conta do Moodle ou sem senha do portal não é vinculada;
  auditoria `employee_access.link_refused {employee_id, motivo}`
  (`H/EmployeeAccess.php:104-116,164-178`).
- **RHA71** — Pela ficha: criar acesso (anonimizado: "Funcionário anonimizado
  não pode receber acesso."), redefinir para o padrão ("O funcionário ainda
  não possui acesso ao sistema."), vincular conta existente ("Selecione o
  usuário a vincular.", "O funcionário já possui um usuário vinculado.",
  "Usuário não encontrado.", "Este usuário já está vinculado a outro
  funcionário.", "Usuário NOME (LOGIN) vinculado ao funcionário.")
  (`C/EmployeeController.php:484-572`, `H/EmployeeAccess.php:179-262,533-555`).
  O PHP aceita conta de administrador em vincular e redefinir (PDR1; XR10).
- **RHA72** — Painel do acesso na ficha (`V/employees/_access.php`): login,
  situação, último acesso, perfil; o PHP mostra a senha padrão a quem tem
  `employees.edit` (PDR10; XR6).

### J. Atestados

- **RHA73** — Formulário do atestado (`V/employees/certificate_form.php`):
  emissão, dias, CID, médico, CRM, observações e arquivo; abre só com
  `certificates.create`; funcionário inexistente: "Funcionário não
  encontrado." (`C/CertificateController.php:20-41`).
- **RHA74** — Gravação (`C/CertificateController.php:42-150`): funcionário e
  emissão obrigatórios ("Preencha os campos obrigatórios."); dias com padrão
  1 e mínimo 1; retorno = emissão + dias; arquivo em `certificates/` (falha
  ignorada, PDR5; XR5). Numa transação: `INSERT` do atestado; funcionário
  vira `afastado` com `leave_date` e `return_date`; se não estava afastado,
  registro `afastamento` "Afastado por atestado médico de N dia(s) (CID X).
  Retorno previsto: d/m/Y." (o app não grava o CID, XR4). Erro: "Falha ao
  cadastrar atestado. Verifique os dados e tente novamente.".
- **RHA75** — Linha na agenda "Retorno de afastamento", "Fim previsto do
  atestado médico (N dia(s)) — CID X", tipo `compromisso`, cor `#fd7e14`, na
  data de retorno (só gravação; o app não grava o CID, XR4).
- **RHA76** — Auditoria `create` em `medical_certificates` com
  `{employee_id, issue_date, days, return_date, new_status}` (o app grava os
  ids e os nomes dos campos, XR17); aviso "Atestado cadastrado. Funcionário
  marcado como afastado até d/m/Y.".

### K. Documentos e EPIs

- **RHA77** — Envio (`C/DocumentController.php:21-77`): funcionário, tipo e
  título obrigatórios ("Preencha todos os campos obrigatórios."); tipo
  pré-selecionado por `?type=`; arquivo em `documents/` (privada); erro de
  envio "Erro no upload: X"; "Documento enviado com sucesso."; auditoria
  `create` em `employee_documents`.
- **RHA78** — Exclusão apaga o arquivo; "Documento excluído."; auditoria
  `delete` (`C/DocumentController.php:79-100`).

### L. Histórico salarial

- **RHA79** — Lançar (`salary_history.create`): valor lido como
  `str_replace('.', '')` e `','`→`'.'`; funcionário, valor > 0 e vigência
  obrigatórios ("Preencha todos os campos."); "Historico salarial
  atualizado."; auditoria `create` (`C/SalaryHistoryController.php:5-15`).
- **RHA80** — Excluir (`salary_history.delete`): "Registro removido."
  (`C/SalaryHistoryController.php:16-22`).

### M. Pontos e elogios

- **RHA81** — Pontos (`scores.create`): diferente de zero, |p| ≤ 1000, motivo
  obrigatório ("Preencha funcionário, pontuação (diferente de zero) e
  motivo.", "Valor fora da faixa permitida (-1000 a +1000)."); "Pontos
  lançados com sucesso."; auditoria com os nomes `points`, `reason`; excluir:
  "Lançamento removido." (`C/ScoreController.php:24-75`).
- **RHA82** — Elogio (`compliments.create`): mensagem até 2000 caracteres
  ("Informe o funcionário e a mensagem do elogio.", "Mensagem muito longa
  (máx. 2000 caracteres)."); "Elogio registrado." / "Elogio removido."
  (`C/ComplimentController.php:20-67`).

### N. Treinamentos

- **RHA83** — Tela de treinamentos (`trainings.view`): catálogo ativo e o
  aviso "N treinamento(s) vencem nos proximos 30 dias."
  (`C/TrainingController.php:6-12`, `V/trainings/index.php`).
- **RHA84** — Catálogo (`trainings.create`): título obrigatório ("Titulo
  obrigatorio."), categoria, horas (passo 0,5), validade em meses,
  obrigatório; "Treinamento adicionado ao catalogo."
  (`C/TrainingController.php:13-25`).
- **RHA85** — Vencimento da conclusão = conclusão + validade em meses de
  calendário (`Vaccine::addMonths`, igual a `somarMeses`), e o aviso de
  vencendo usa os mesmos 30 dias (`TrainingRecord::expiringInDays`).
- **RHA86** — Conclusão (rota sem tela, `trainings.create`): funcionário,
  título e data obrigatórios ("Preencha os campos obrigatorios."),
  certificado em `documents/`, linha na agenda "Treinamento: <título>" /
  "Vencimento de treinamento"; "Treinamento registrado."; excluir
  (`trainings.delete`): "Registro removido." (`C/TrainingController.php:27-64`).

### O. Rotas sem tela

- **RHA87** — Advertência (`warnings.create|delete`): tipo padrão `verbal`,
  anexo em `documents/`; "Preencha todos os campos.", "Advertencia
  registrada.", "Advertencia removida." (`C/WarningController.php:5-28`).
- **RHA88** — Dependente (`dependents.create|delete`): "Nome obrigatorio.",
  "Dependente cadastrado.", "Dependente removido."
  (`C/DependentController.php:5-27`).
- **RHA89** — Assinatura (`signatures.create|view`): sha256 do conteúdo, IP
  e navegador (500 caracteres); "Dados insuficientes para assinatura.",
  "Documento assinado digitalmente."; verificação devolve a linha inteira em
  JSON ou `{"error":"Assinatura nao encontrada"}`
  (`C/SignatureController.php:5-27`, `models/DigitalSignature.php`). O PHP
  volta ao `Referer` (PDR2) e expõe IP e navegador (PDR3) (XR16).

### P. Aba "Acessos dos funcionários" e reenvio em massa

- **RHA90** — Visão geral (`employee_access.view`): funcionários ativos e não
  anonimizados, com a conta, em ordem de nome; contagem com e sem acesso
  (`C/EmployeeAccessController.php:13-29`, `H/EmployeeAccess.php:655-669`).
- **RHA91** — Pela aba (`employee_access.manage`): criar acesso de um
  ("Funcionário não encontrado." para anonimizado ou inexistente) e
  redefinir ("O funcionário não possui acesso — crie o acesso primeiro.")
  (`C/EmployeeAccessController.php:31-65`).
- **RHA92** — Criar para todos: contagens "Acessos criados: N. Usuários
  existentes vinculados: N. Falhas: N." e as 5 primeiras mensagens de erro;
  auditoria `employee_access.create_all` só com as contagens
  (`C/EmployeeAccessController.php:67-104`).
- **RHA93** — Prévia do reenvio (`employee_access.view`, escopo padrão ou
  `todos`): "Serão redefinidas", "Ficam de fora" por motivo, contas sem
  vínculo no formato antigo (`C/EmployeeAccessController.php:106-124`,
  `H/EmployeeAccess.php:335-413`).
- **RHA94** — Confirmação (`employee_access.manage`): `REENVIAR` digitado
  (trim + maiúsculas), campo que não é texto vale como inválido; `esperado`
  só dígitos; acima de 800 → mensagem do script; trava
  `GET_LOCK('unificar.reenvio_senha.'+md5(DATABASE()),0)`; contagem igual à
  esperada, senão "mudou desde a prévia"; hashes calculados antes, plano
  refeito `FOR UPDATE` dentro da transação; tudo ou nada
  (`C/EmployeeAccessController.php:126-189`, `H/EmployeeAccess.php:414-468`).
- **RHA95** — Motivos de ficar de fora, nesta ordem: `ja_custo_12`,
  `administrador`, `conta_anonimizada`, `conta_inativa`,
  `funcionario_desligado`, `funcionario_afastado`, `conta_so_moodle`,
  `login_diferente_do_cpf`, `sem_nascimento_valido`, com os textos de
  `H/EmployeeAccess.php:240-250`; nascimento válido entre 14 e 100 anos
  (`somarMeses`).
- **RHA96** — Auditoria `employee_access.reset_bulk`
  `{escopo, redefinidas, fora, origem}` só com contagens; a própria conta na
  lista renova a época da sessão de quem executou; aviso "Senha padrão
  reenviada: N conta(s) redefinida(s). ..." (`C/EmployeeAccessController.php:170-188`).

### Q. Anonimização e exclusão

- **RHA97** — Anonimizar (`employees.delete`): só desligado ("Apenas
  funcionários desligados podem ser anonimizados."), uma vez ("Funcionário já
  foi anonimizado."); erro "Falha ao anonimizar funcionário."
  (`C/EmployeeController.php:573-607`).
- **RHA98** — O que o PHP limpa (`H/Lgpd.php:59-170`): os 15 campos de
  `CAMPOS_ANONIMIZADOS` (nome vira "Funcionário Anonimizado #id", CPF vira
  `00000000` + `id % 1000` em 3 dígitos), conselho e vencimentos de
  conselho, documentos e foto (arquivos apagados), campos do atestado,
  vacinas, pedidos de vacina, registros do histórico; conta não
  administradora desativada e anonimizada; auditorias
  `employee_access.anonymize` e `lgpd_anonymize {campos}`. O PHP deixa o
  nascimento e várias tabelas (PDR11) e o CPF colide (PDR7) (XR9).
- **RHA99** — Excluir (`employees.delete`): apaga a foto e a linha (as
  tabelas da ficha caem em cascata); auditoria `delete` só com o id;
  "Funcionário excluído com sucesso." (`C/EmployeeController.php:609-632`).

### R. Auditoria e cache

- **RHA100** — Auditoria do RH no formato U2: ação, entidade, id e, quando
  houver, `{"campos":[...]}` com nomes de colunas — nunca valores
  (`H/AuditLog.php`). Ações desta parte: `create`, `update`, `delete`,
  `print`, `export`, `download`, `sign`, `employee_access.*`,
  `lgpd_anonymize`.
- **RHA101** — Cache do painel em arquivo (`FileCache::forget('dashboard')`
  no cadastro e na edição; `H/FileCache.php`). No app: chave no Redis com
  prazo (XR18).

### S. Rotina de limpeza do RH

- **RHA102** — Apaga as notificações lidas do módulo `rh` mais velhas que o
  prazo da limpeza do núcleo (`R/cron/cleanup.php:100-120`).
- **RHA103** — Zera as marcas de aviso dos vencimentos que saíram da janela:
  `notified_expired_at` com vencimento futuro e `notified_at` com vencimento
  além de hoje + `alert_days` (30 se nulo) (`R/cron/cleanup.php:122-131`).
- **RHA104** — Apaga os envios do formulário público com mais de 30 dias
  (`rh_public_submissions`, `R/cron/cleanup.php:133-140`).
- **RHA105** — Órfãos (U3, `R/cron/cleanup.php:48-91`): raízes privada e
  pública; pastas `documents`, `certificates`, `resumes`; referenciados = o
  nome final de todas as 11 colunas de arquivo (`H/Upload.php:51-61`);
  qualquer falha de leitura suspende a varredura; poupa arquivos com menos
  de 24 h; nome fora de `^[0-9a-f]{32}_\d+\.[a-z0-9]+$` fica "na dúvida".
- **RHA106** — Apaga o cache expirado (`FileCache::purgeExpired`,
  `R/cron/cleanup.php:148-155`); no app o Redis expira sozinho (XR18).
- **RHA107** — Linhas de saída `[data] [rh] Iniciando limpeza...` e as
  contagens; no cron, a limpeza é o último passo (`R/module.php:418-428`).

### T. Endereços antigos (tradutor)

- **RHA108** — Padrões antigos traduzidos: `m=rh` (raiz),
  `page=employees[&action=show|edit|create|print][&id=]`,
  `page=documents&action=create&employee_id=&type=`,
  `page=certificates&action=create&employee_id=`, `page=trainings`,
  `page=files&action=get&type=&id=`, `page=departments|positions` e
  `m=admin&a=module&slug=rh&tab=departments|positions|access[&action=reenvio]`.
  As rotas só POST (`salary_history`, `scores`, `compliments`,
  `dependents`, `warnings`, `signatures`) não têm endereço a traduzir.

---

## 3. Superfície nova

### 3.1 API autenticada — `{BASE_PATH}/api/rh/...`

Uma linha por rota. A coluna "Porta" é o `config.perm` da rota, que o núcleo
confere antes do handler: uma chave; `a` + `b` (as duas, `{ todas }`: a porta
de rota do `R/index.php` somada à da ação, RHA2 e RHA10); `a` ou `b` (uma
basta). Entre parênteses, o que a ação confere por dentro, como o controlador
do PHP. _Conferência final:_ a tabela é a lista completa das rotas que o
módulo registra, com as portas de cada uma — o
`test/unidade/porte-rh-superficie.test.ts` falha se uma rota, um método ou uma
chave da porta divergir do código (a versão anterior juntava rotas por linha e
não tinha as quatro de leitura que as telas acrescentaram).

| Método e caminho                                | Porta                                                                                             | Requisitos         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------ |
| `GET /funcionarios`                             | `employees.view`                                                                                  | RHA23–RHA26        |
| `GET /funcionarios/exportar.csv`                | `employees.view` + `employees.export`                                                             | RHA27–RHA29, XR36  |
| `GET /funcionarios/opcoes`                      | `employees.create` ou `employees.edit`                                                            | RHA39, RHA52, XR1  |
| `POST /funcionarios` (multipart)                | `employees.view` + `employees.create`                                                             | RHA39–RHA50        |
| `GET /funcionarios/:id`                         | `employees.view` (abas: salário com `salary_history.*`, CID com `certificates.view`)              | RHA57–RHA66, XR4   |
| `GET /funcionarios/:id/registros/:aba`          | `employees.view` (as mesmas portas das abas da ficha)                                             | XR39               |
| `PUT /funcionarios/:id` (multipart)             | `employees.view` + `employees.edit`                                                               | RHA52–RHA54, XR31  |
| `DELETE /funcionarios/:id`                      | `employees.view` + `employees.delete`                                                             | RHA99              |
| `POST /funcionarios/:id/anonimizar`             | `employees.view` + `employees.delete`                                                             | RHA97, RHA98, XR9  |
| `GET /funcionarios/:id/impressao`               | `employees.view` (as mesmas portas das abas da ficha)                                             | RHA30, XR39        |
| `GET /funcionarios/:id/foto`                    | `employees.view`                                                                                  | DR5, XR26          |
| `POST /funcionarios/:id/acesso`                 | `employees.view` + `employees.edit`                                                               | RHA71              |
| `POST /funcionarios/:id/acesso/redefinir`       | `employees.view` + `employees.edit` (as chaves da conta, DR19)                                    | RHA71, XR10        |
| `GET /funcionarios/:id/acesso/contas-livres`    | `employees.view` + `employees.edit` (conta não comum só com `employee_access.manage`, DR19)       | RHA71, XR10        |
| `POST /funcionarios/:id/acesso/vincular`        | `employees.view` + `employees.edit` (conta não comum só com `employee_access.manage`, DR19)       | RHA71, XR10        |
| `GET /cep?cep=`                                 | `employees.create` ou `employees.edit` (e `employees.view` na ação)                               | DR1                |
| `GET /funcionarios/:id/resumo`                  | `employee_documents.create` ou `certificates.create` (o documento pede `employee_documents.view`) | RHA73, RHA77       |
| `POST /funcionarios/:id/documentos` (multipart) | `employee_documents.view` + `employee_documents.create`                                           | RHA77              |
| `DELETE /documentos/:id`                        | `employee_documents.view` + `employee_documents.delete`                                           | RHA78              |
| `POST /funcionarios/:id/atestados` (multipart)  | `certificates.create`                                                                             | RHA73–RHA76        |
| `POST /funcionarios/:id/salarios`               | `salary_history.create`                                                                           | RHA79              |
| `DELETE /salarios/:id`                          | `salary_history.delete`                                                                           | RHA80              |
| `POST /funcionarios/:id/pontos`                 | `scores.create`                                                                                   | RHA81              |
| `DELETE /pontos/:id`                            | `scores.delete`                                                                                   | RHA81              |
| `POST /funcionarios/:id/elogios`                | `compliments.create`                                                                              | RHA82              |
| `DELETE /elogios/:id`                           | `compliments.delete`                                                                              | RHA82              |
| `GET /treinamentos`                             | `trainings.view`                                                                                  | RHA83              |
| `POST /treinamentos/catalogo`                   | `trainings.view` + `trainings.create`                                                             | RHA84              |
| `POST /funcionarios/:id/treinamentos`           | `trainings.view` + `trainings.create`                                                             | RHA85, RHA86       |
| `DELETE /treinamentos/registros/:id`            | `trainings.view` + `trainings.delete`                                                             | RHA86              |
| `POST /funcionarios/:id/advertencias`           | `warnings.create`                                                                                 | RHA87              |
| `DELETE /advertencias/:id`                      | `warnings.delete`                                                                                 | RHA87              |
| `POST /funcionarios/:id/dependentes`            | `dependents.create`                                                                               | RHA88              |
| `DELETE /dependentes/:id`                       | `dependents.delete`                                                                               | RHA88              |
| `POST /assinaturas`                             | `signatures.create`                                                                               | RHA89, XR16        |
| `GET /assinaturas/:id`                          | `signatures.view`                                                                                 | RHA89, XR16        |
| `GET /arquivos/:tipo/:id`                       | `employee_documents.view` ou `certificates.view` (a do tipo, na ação)                             | RHA16, RHA19–RHA22 |
| `GET /config/departamentos`                     | `departments.view`                                                                                | RHA31              |
| `GET /config/departamentos/:id`                 | `departments.view` + `departments.edit`                                                           | RHA32              |
| `POST /config/departamentos`                    | `departments.view` + `departments.create`                                                         | RHA31, RHA34       |
| `PUT /config/departamentos/:id`                 | `departments.view` + `departments.edit`                                                           | RHA32, RHA34       |
| `DELETE /config/departamentos/:id`              | `departments.view` + `departments.delete`                                                         | RHA33, RHA34       |
| `GET /config/cargos`                            | `positions.view`                                                                                  | RHA35              |
| `GET /config/cargos/:id`                        | `positions.view` + `positions.edit`                                                               | RHA36, XR1         |
| `POST /config/cargos`                           | `positions.view` + `positions.create`                                                             | RHA35, RHA38, XR15 |
| `PUT /config/cargos/:id`                        | `positions.view` + `positions.edit`                                                               | RHA36, RHA38, XR1  |
| `DELETE /config/cargos/:id`                     | `positions.view` + `positions.delete`                                                             | RHA37, RHA38       |
| `GET /config/acessos`                           | `employee_access.view`                                                                            | RHA90, XR25        |
| `POST /config/acessos/criar-todos`              | `employee_access.view` + `employee_access.manage`                                                 | RHA92, XR32        |
| `POST /config/acessos/:id`                      | `employee_access.view` + `employee_access.manage`                                                 | RHA91              |
| `POST /config/acessos/:id/redefinir`            | `employee_access.view` + `employee_access.manage`                                                 | RHA91, DR19        |
| `GET /config/acessos/reenvio?escopo=`           | `employee_access.view`                                                                            | RHA93, RHA95, XR35 |
| `POST /config/acessos/reenvio`                  | `employee_access.view` + `employee_access.manage`                                                 | RHA94–RHA96, XR40  |

Toda gravação: CSRF do núcleo, 404 para id inexistente (XR15), 422 com a
lista de mensagens na ordem do PHP (`ErroValidacaoRh`), tetos explícitos
(XR13) e transação onde o PHP grava mais de uma tabela.

### 3.2 Rotas da web — `{BASE_PATH}/...`

`/rh/funcionarios`, `/rh/funcionarios/novo`, `/rh/funcionarios/:id` (abas),
`/rh/funcionarios/:id/editar`, `/rh/funcionarios/:id/impressao`,
`/rh/funcionarios/:id/documentos/novo?tipo=`,
`/rh/funcionarios/:id/atestados/novo`, `/rh/treinamentos`; as abas da
Administração seguem o padrão de abas de módulo da etapa 3:
`.../rh/departamentos`, `.../rh/cargos`, `.../rh/acessos` e
`.../rh/acessos/reenvio`. As rotas sem tela (RHA86–RHA89) ficam sem tela
(DR3).

### 3.3 Comando da tarefa

`node dist/tarefas.js rh-rotina` (trava `unificar:tarefa:rh-rotina:<md5>`,
executor `node` quando `cron.executor = node`). Na parte (a) só o passo
`limpeza` (RHA102–RHA107); o registro da rotina leva só as contagens de
`RelatorioLimpezaRh`. Cadência: **de hora em hora, aos 5 minutos**
(`deploy/vps/systemd/unificar-tarefa@rh-rotina.timer`, `OnCalendar=*-*-*
*:05:00`), a mesma do PHP: o `cron.php` do núcleo chama o `cron` de cada
módulo (`R/module.php:418-428`) a cada execução do `unificar-cron.timer`. A
primeira versão desta especificação dizia "uma vez por dia" — corrigido na
etapa API (DR11).

### 3.4 Configuração nova (sem segredo)

`RH_CEP_URL` (padrão `https://viacep.com.br/ws`), `RH_CEP_TIMEOUT_MS`
(4000), `RH_CEP_POR_MINUTO` (30) — DR1 — e `RH_CSV_MAX_LINHAS` (20000, XR13).
Valores padrão no `config.ts`; o `.env.example` e o
`deploy/vps/webapp/webapp.env.modelo` trazem os **mesmos valores padrão**, e
não vazios: número vazio não passa na validação do `config.ts` e derrubaria
a subida. Nenhum é segredo.

### 3.5 Onde mora o código

`apps/api/src/modulos/rh/` (rotas, consultas, `acessos.ts`,
`anonimizacao.ts`, `limpeza.ts`, `arquivos.ts`, `enderecosAntigos.ts`),
`apps/api/src/rhSenhasReenviar.ts` (o comando do reenvio pela linha de
comando, §16), `apps/web/src/paginas/rh/` (telas do módulo),
`apps/web/src/paginas/admin/rh/` (as abas da Administração),
`packages/shared/src/rh/` (contratos) e `packages/db/src/schema/rh.ts`.
(A primeira versão desta seção apontava `apps/web/src/modulos/rh/`, pasta
que não existe; corrigido na conferência final, §17.12.)

---

## 4. Decisões tomadas por padrão (a confirmar pelo dono)

- **DR1 — CEP pelo servidor do app.** A ficha consulta o CEP por
  `GET /api/rh/cep?cep=` (autenticada; só os 8 dígitos saem; teto por
  pessoa por minuto; cache curto no Redis com prefixo `rh:cep:`; o CEP não
  vai para log). O CEP vai na **consulta** e não no caminho: o log de pedido
  do app grava o caminho sem a consulta (`nucleo/logSeguro.ts`), e com
  `/cep/:cep` o CEP ia parar no log — achado pelo teste de integração na
  etapa API. Alternativas registradas: liberar `connect-src` da ViaCEP
  na CSP (o navegador fala direto, como no PHP) ou tirar a consulta.
  Teste: integração com servidor de CEP falso, conferindo que só o CEP sai e
  que nada vai para o log.
- **DR2 — CID e arquivo do atestado só para `certificates.view`** (XR4).
- **DR3 — Rotas sem tela continuam sem tela** (conclusão de treinamento,
  advertência, dependente, assinatura): são portadas como API, com teste de
  integração; tela só se o dono pedir.
- **DR15 — Preenchimento pelo CEP só no vazio (XR23)** e conselho fora da
  lista marcado inválido (XR24) — padrão a confirmar pelo dono; trocar é um
  `if` em `FormularioFuncionario.tsx` (`preencher`).
- **DR16 — Login da conta na lista de acessos, mascarado quando é o CPF
  (XR25, XR33)** — padrão a confirmar pelo dono. _Correção da revisão 1
  (seg1-06):_ o texto antigo dizia "não o CPF", mas o login que o RH cria
  é o próprio CPF, e a coluna mostrava o CPF inteiro de cada funcionário com
  conta. Agora o login igual ao CPF do funcionário sai mascarado como o CPF
  da lista (`***.***.*NN-NN`, XR7); outro login sai como está. **Oferecido
  ao dono:** mascarar também o login que não é CPF, ou tirar a coluna; é
  uma linha em `rotasConfiguracao.ts` (`login:` da aba).
- **DR17 — Partes (b) e (c) fora das telas da parte (a)**: a aba Vacinas da
  ficha, "Novo Vencimento", a edição de vencimento, o checklist e as abas
  Aniversários e Vacinas da Administração só aparecem quando as partes (b) e
  (c) forem portadas; até lá, as abas do painel sem tela não aparecem e o
  painel sem nenhuma aba com tela dá "não encontrado" (`paineis.tsx`) —
  padrão a confirmar pelo dono.
- **DR18 — Textos do PHP mantidos como estão**, inclusive os sem acento da
  tela de Treinamentos ("Catalogo", "Titulo", "Obrig.") e o botão
  "Anonimizar (LGPD)" só para desligado — padrão a confirmar pelo dono.
- **DR4 — Aba Treinamentos da ficha continua mostrando os documentos de tipo
  `Treinamento`** (paridade), não as conclusões.
- **DR5 — Foto do funcionário servida por rota autenticada** em vez de
  endereço público; o token `uploads/employees/...` continua igual no banco
  (o PHP lê do mesmo jeito na convivência).
- **DR6 — Situação do vencimento na ficha segue a regra da parte (b)**
  (data sem hora: vencido só depois do dia), não o `DateTime` com hora do
  PHP (PDR15).
- **DR7 — Texto do registro `alteracao` mantido em paridade** ("Campo:
  antigo → novo"); é dado da ficha, mostrado só a quem vê a ficha.
- **DR8 — CPF só onde a tela mostra:** inteiro na ficha e no formulário,
  mascarado na lista (`000.***.***-00`), fora do CSV só com
  `employees.export`.
- **DR9 — Reenvio em massa roda no pedido** (bcrypt assíncrono, não cancela
  se a aba fechar), com o tempo do Nginx de 300 s só para essa rota; acima
  de 800 continua o script.
- **DR10 — Anonimização estendida** (XR9): limpa também dependentes, agenda
  do funcionário, pedidos, salário, advertências, assinaturas, elogios,
  pontos (motivo), notas de treinamento e atestados; zera o nascimento.
- **DR11 — Rotina `rh-rotina` de hora em hora** (aos :05), na cadência do
  cron do PHP (§3.3). Na parte (a) só a limpeza roda; as partes (b) e (c)
  decidem se os seus passos (aniversários, vencimentos, vacinas) continuam
  na mesma cadência ou ganham timer próprio.
- **DR12 — Conta de administrador também recusada ao garantir o acesso**
  (`garantirAcesso`, o `EmployeeAccess::ensure`): se a conta com o CPF como
  login for de administrador, o cadastro termina com o aviso de recusa e a
  auditoria `employee_access.link_refused` com `motivo:
conta_administrador` (XR10 estendido ao cadastro, não só ao vincular e
  redefinir).
- **DR13 — Auditoria das operações de conta depois do `COMMIT`.** O cadastro
  e a edição juntam as auditorias de conta (criar, vincular, renomear) e as
  gravam só depois da transação: uma auditoria de conta que foi desfeita não
  fica no registro. O PHP gravava dentro da transação.
- **DR14 — Redefinir a senha pelo RH derruba as sessões da conta** (a
  redefinição individual e o reenvio em massa), como a troca de senha da
  etapa 3. O PHP mantinha a sessão aberta com a senha antiga.
- **DR19 — Vínculo e senha só em "conta comum" (revisão 1, seg1-01)** —
  padrão a confirmar pelo dono. Conta comum: ativa, não administradora, sem
  grupos e sem chaves efetivas além do perfil `funcionario` (as chaves de
  uso pessoal do módulo `todos` não contam; `moodle.default_access` conta).
  O vínculo automático pelo CPF (cadastro e "criar para todos") só liga
  conta comum; a outra fica de fora com aviso ("NÃO foi vinculado"). Pela
  ficha, só quem tem `employee_access.manage` vê e vincula conta que não é
  comum, com confirmação (409 `confirmar` → `confirmar: true`). Redefinir a
  senha (ficha e aba) recusa conta com chave que quem age não tem (403) e
  nunca reativa a conta (`active` fica como está). Uma conta com o perfil
  de outro módulo (a comissão de denúncias da parte c, por exemplo) não é
  comum: o RH não a liga nem lhe redefine a senha.
- **DR20 — Reenvio acima de 800 contas por comando do Node (revisão 1,
  carga1-05)**: `dist/rh-senhas-reenviar.js` (porte do
  `scripts/senhas-reenviar.php`, que não existe depois da virada): sem
  opção mostra a prévia (só ids e contagens), `--aplicar` grava, derruba as
  sessões e audita (origem `script`); `--todos` muda o escopo. Códigos 0/1/2.
  Passo a passo no `deploy/vps/README.md` §20 ("RH no servidor").

## 5. Divergências deliberadas

| XR       | O que muda                                                                                                                                                                                                                                                                                                                                                                                                           | Por quê                                   | Teste que prova                                                                                                                                         |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **XR1**  | Departamento/cargo inativo já gravado continua aceito e aparece "(inativo)"; escolher outro inativo é recusado ("Departamento inativo: ...") — no funcionário e no cargo                                                                                                                                                                                                                                             | decisão do dono (23/12/2026); PDR9        | integração: editar sem mexer mantém; trocar por inativo dá 422                                                                                          |
| **XR2**  | Alerta ao gravar o CID: o histórico e a agenda não levam CID                                                                                                                                                                                                                                                                                                                                                         | LGPD (dado de saúde fora da ficha)        | fluxo: atestado → `rh_employee_records` e `rh_schedules` sem o CID                                                                                      |
| **XR3**  | Avisos não levam a senha                                                                                                                                                                                                                                                                                                                                                                                             | segurança                                 | integração: corpo das respostas sem a data de nascimento                                                                                                |
| **XR4**  | CID, médico, CRM e arquivo do atestado só com `certificates.view`; histórico e agenda sem CID                                                                                                                                                                                                                                                                                                                        | LGPD; DR2                                 | integração: `employees.view` sem os campos; download 403                                                                                                |
| **XR5**  | Falha no envio (foto, atestado, treinamento, advertência) é erro 422 e nada é gravado                                                                                                                                                                                                                                                                                                                                | o PHP ignora e grava sem arquivo (PDR5)   | integração com arquivo inválido: 422 e nenhuma linha nova                                                                                               |
| **XR6**  | A tela e as respostas nunca mostram a senha padrão; dizem a regra (ddmmaaaa)                                                                                                                                                                                                                                                                                                                                         | segurança (PDR10)                         | integração e e2e: nenhuma senha no HTML/JSON                                                                                                            |
| **XR7**  | CPF mascarado na lista                                                                                                                                                                                                                                                                                                                                                                                               | LGPD; DR8                                 | contrato e e2e: lista com `000.***.***-00`                                                                                                              |
| **XR8**  | Busca e filtros limitados (texto da busca até 100)                                                                                                                                                                                                                                                                                                                                                                   | teto explícito                            | integração: 101 caracteres → 422                                                                                                                        |
| **XR9**  | Anonimização com marcador de CPF que não colide (`ANON<id>`, cabe em 14, não é CPF válido) e estendida (DR10), na mesma transação; desde a revisão 2 (seg2-02) também sem o nome e o CPF nos títulos livres de vencimentos, agenda e registros de treinamento, e com a linha travada e reconferida na transação (seg2-01)                                                                                            | PDR7, PDR11, PDR23                        | fluxo: ids 5 e 1005 anonimizados sem erro; atacante não acha resíduo; `rh-revisao2` (seg2-01, seg2-02)                                                  |
| **XR10** | Conta de administrador global não é listada, vinculada nem redefinida pelo RH                                                                                                                                                                                                                                                                                                                                        | **PDR1** (tomada de conta)                | integração: vincular/redefinir admin → 403; visão de contas não vê                                                                                      |
| **XR11** | CSV respeita situação **e** departamento e neutraliza fórmulas (`=`, `+`, `-`, `@`, tab, CR) só nos valores que vêm do banco; o `-` que a exportação põe no cargo e no departamento vazios sai `-`, como no PHP (fid2-01)                                                                                                                                                                                            | PDR4                                      | integração: filtro e célula `=1+1` saem neutras; `rh-revisao2` e diferencial `rh-fluxos` (fid2-01)                                                      |
| **XR12** | Avisos em texto, sem HTML cru (`<code>`, `<br>`)                                                                                                                                                                                                                                                                                                                                                                     | XSS refletido no aviso                    | e2e: nome com `<b>` aparece como texto                                                                                                                  |
| **XR13** | Tetos com mensagem: textos pelas colunas, dias do atestado ≤ 365, validade ≤ 600 meses, CSV ≤ 20 000 linhas                                                                                                                                                                                                                                                                                                          | o PHP dava 500 no modo estrito            | integração: cada teto → 422                                                                                                                             |
| **XR14** | ENUM fora da lista → 422 com mensagem                                                                                                                                                                                                                                                                                                                                                                                | o PHP dava 500                            | integração                                                                                                                                              |
| **XR15** | Id inexistente → 404; título do cargo obrigatório                                                                                                                                                                                                                                                                                                                                                                    | PDR8                                      | integração                                                                                                                                              |
| **XR16** | Assinatura não volta ao `Referer`; a verificação não devolve IP nem navegador                                                                                                                                                                                                                                                                                                                                        | PDR2, PDR3                                | integração                                                                                                                                              |
| **XR17** | Auditoria do atestado só com ids e nomes de campos (sem datas)                                                                                                                                                                                                                                                                                                                                                       | U2/LGPD                                   | fluxo: `audit_log.details` só com `campos`                                                                                                              |
| **XR18** | Cache do painel no Redis com prazo (prefixo `rh:`), não em arquivo                                                                                                                                                                                                                                                                                                                                                   | sem disco compartilhado                   | integração: chave some no prazo; cadastro invalida                                                                                                      |
| **XR19** | Atualização do funcionário numa transação; a foto antiga só é apagada depois do `COMMIT`                                                                                                                                                                                                                                                                                                                             | PDR6 (perda de foto)                      | fluxo com falha forçada: nada muda e a foto antiga existe                                                                                               |
| **XR20** | No registro `alteracao`, departamento e cargo vazios (NULL no banco, 0 no formulário) contam como o mesmo valor                                                                                                                                                                                                                                                                                                      | PDR18                                     | integração: editar sem departamento não grava "Departamento: → 0"                                                                                       |
| **XR21** | Foto do funcionário só `jpg`, `jpeg` e `png` (o PHP aceitava as extensões de imagem do `Upload` geral); desde a revisão 2 (seg2-04) o conteúdo tem de ser JPEG ou PNG de verdade (tipo detectado), do mesmo tipo da extensão e decodificável — no núcleo, `PERFIL_RH` com `soImagens`                                                                                                                                | a foto é mostrada na ficha; **PDR27**     | integração: `.gif` → 422; `.png` aceito e servido pela rota da foto; `rh-revisao2` (seg2-04: PDF como `.png`, PNG como `.jpg` e PDF como `.jpeg` → 422) |
| **XR22** | Tradutor: as páginas do canal de denúncias (`complaints`, `complaint_track`) não têm destino (`null`); as das partes (b) e (c) caem em `/rh` (não exato)                                                                                                                                                                                                                                                             | nada do canal antes da parte (c)          | diferencial do tradutor (`rh-tradutor.test.ts`)                                                                                                         |
| **XR23** | O CEP preenche só o campo vazio ou o que o próprio CEP pôs e ninguém mexeu (rua, bairro, cidade); a UF vem sempre                                                                                                                                                                                                                                                                                                    | **PDR16** (o PHP sobrescrevia o digitado) | e2e `rh-funcionarios` (CEP com resposta simulada)                                                                                                       |
| **XR24** | Conselho gravado fora da lista aparece selecionado e marcado inválido, em vez de "N/A" e de perder o valor ao salvar                                                                                                                                                                                                                                                                                                 | **PDR16** (select de conselho)            | `FormularioFuncionario.tsx` (`conselhoInvalido`)                                                                                                        |
| **XR25** | A coluna "Login (CPF)" da aba de acessos mostra o login da conta e "—" sem conta; o login que é o CPF sai mascarado (XR33)                                                                                                                                                                                                                                                                                           | LGPD (CPF só onde a tela mostra)          | e2e `rh-configuracao` (acessos); `rh-revisao1` (seg1-06)                                                                                                |
| **XR26** | A foto do funcionário vem pela rota autenticada e entra na tela como `data:` (a CSP não deixa `<img>` da API); não há endereço público                                                                                                                                                                                                                                                                               | **PDR17**                                 | e2e `rh-funcionarios` (cadastro com foto)                                                                                                               |
| **XR27** | Erro de validação (422) fica no formulário com o que foi digitado; arquivo acima de 5 MB é recusado antes do envio com "Erro no upload: ..." e o resto do formulário continua                                                                                                                                                                                                                                        | XR5                                       | e2e `rh-ficha` (arquivo grande demais)                                                                                                                  |
| **XR28** | A rotina sai com erro (código 1, `LimpezaRh` `PASTA_SEM_ACESSO` ou `ORFAOS_NAO_APAGADOS`) quando uma pasta de órfãos existe e não se lê ou um órfão não sai; as linhas do banco são tratadas antes                                                                                                                                                                                                                   | **PDR19** (o PHP calava)                  | unidade `rh-limpeza-pastas.test.ts`; ensaio `tarefas` (passos b e c)                                                                                    |
| **XR29** | O CID que o PHP gravou no histórico (`afastamento`) e na agenda (`Retorno de afastamento`) não aparece na ficha nem na impressão de quem não tem `certificates.view`; a migração do D (`webapp/packages/db/migracoes-do-d/001_rh_cid_fora_do_historico_e_da_agenda.sql`) tira o CID dessas linhas                                                                                                                    | LGPD (dado de saúde); PDR12               | `rh-revisao1` (seg1-02, ficha, impressão e migração); fluxo `rh-fluxos` (atestado do PHP lido no app)                                                   |
| **XR30** | A anonimização zera também a conta ligada: telefone, foto (o arquivo é apagado se ninguém mais usa), cargo, setor, segredo do 2FA, senha, Moodle e origem                                                                                                                                                                                                                                                            | LGPD; **PDR20**                           | `rh-revisao1` (seg1-03, inclusive a busca do atacante)                                                                                                  |
| **XR31** | Funcionário anonimizado não volta: editar dá 409, redefinir a senha e vincular dão 409, criar acesso dá 422; a conta continua inativa e sem senha; desde a revisão 2, nenhuma rota que grava na ficha aceita dado novo do anonimizado (409 "Funcionário anonimizado não pode ser editado.") e a tela não mostra o botão; as rotas de conta e a edição travam a linha (`FOR UPDATE`) e reconferem dentro da transação | LGPD; **PDR22**; **PDR24**                | `rh-revisao1` (seg1-04); `rh-revisao2` (seg2-01, seg2-03); e2e `rh-revisao2.spec.ts` (XR31)                                                             |
| **XR32** | "Criar acessos para todos": um de cada vez com `GET_LOCK` (o segundo pedido dá 409), a falha de um não para os outros (vai ao log do servidor só com o id), auditoria por conta depois do `COMMIT`, nome cortado em 150                                                                                                                                                                                              | carga1-02/03; seg1-05                     | `rh-revisao1` (criar-todos)                                                                                                                             |
| **XR33** | Login igual ao CPF mascarado na aba de acessos (DR16)                                                                                                                                                                                                                                                                                                                                                                | LGPD                                      | `rh-revisao1` (seg1-06)                                                                                                                                 |
| **XR34** | A busca da lista é literal: `%`, `_` e `\` são escapados no `LIKE` (o PHP os tomava por curinga)                                                                                                                                                                                                                                                                                                                     | **PDR21**                                 | `rh-revisao1` (fid1-03)                                                                                                                                 |
| **XR35** | A prévia do reenvio não traz o login (o CPF) de ninguém; "a sua conta está na lista" vem do servidor (`propriaConta`)                                                                                                                                                                                                                                                                                                | LGPD                                      | `rh-revisao1` (web1-04)                                                                                                                                 |
| **XR36** | O CSV da lista sai em fluxo, em lotes de 500 por chave, com uma exportação por pessoa (429) e poucas no servidor (`RH_CSV_SIMULTANEOS`, fila `RH_CSV_FILA`, espera `RH_CSV_ESPERA_MS`; 503), as duas com `Retry-After: 5`                                                                                                                                                                                            | carga1-01                                 | `rh-revisao1` (carga1-01) e a medição de §17.6                                                                                                          |
| **XR37** | A rotina `rh-rotina` sai com código 1 (situação `falha`) quando um passo teve erro de banco ou a varredura de órfãos foi suspensa                                                                                                                                                                                                                                                                                    | carga1-04                                 | `nucleo-tarefas`, `rh-rotina` (diferencial)                                                                                                             |
| **XR38** | Nascimento com a data zero (`0000-00-00`, ou dia/mês zero) é "sem nascimento válido": a senha padrão é o CPF só com números, e o aviso da criação, o da redefinição e os textos da tela dizem a regra que valeu; o CSV mostra `00/00/0000` como o PHP                                                                                                                                                                | **PDR28** (o PHP grava `3011-0001`)       | `rh-revisao2` (fid2-03)                                                                                                                                 |
| **XR39** | A ficha traz até 100 registros por aba (`LIMITES_RH.linhasPorAbaFicha`) com o total de cada uma (os selos contam todos) e "Mostrar mais" (`GET /rh/funcionarios/:id/registros/:aba?deslocamento=N`); textos longos cortados em 2 000 caracteres já no SQL, com "…"; a impressão leva até 500 por seção com "Mostrando N de M registros"; o motivo dos pontos tem teto de 2 000 caracteres (422)                      | **PDR26**; carga2-01                      | `rh-revisao2` (carga2-01); e2e `rh-revisao2.spec.ts` (XR39)                                                                                             |
| **XR40** | O reenvio em massa redefine exatamente o conjunto conferido: os bcrypt são calculados antes, fora da transação, para o plano (com o CPF e o nascimento de cada conta); dentro da transação o plano é refeito com as linhas travadas e, se qualquer conta entrou, saiu ou mudou, nada é gravado (409 "A lista de contas mudou…")                                                                                      | **PDR25**; carga2-02                      | `rh-revisao2` (carga2-02: conta que entra, troca e sem mudança; um bcrypt por conta)                                                                    |

(XR2 e XR3 detalham partes de XR4 e XR6 e ficam para referência das telas.)

## 6. Defeitos do PHP achados

> **PDR1 é urgente de segurança no PHP em produção** e vai no topo do
> relatório desta etapa. Por decisão do dono de 24/12/2026
> ([`migracao-total.md`](migracao-total.md#2-princípios), §2, item 3), o
> PHP não é corrigido: o PDR1, como o PDR2 ao PDR28, fica no PHP até a
> virada. O app já fecha o caminho dele: a conta de administrador não é
> listada, vinculada nem redefinida pelo RH (XR10), vincular e redefinir só
> valem para a conta "comum" (DR19) e, em produção, o gravador pela visão
> `unificar_webapp_contas` nem enxerga administradores. O que o PDR1 já
> pode ter feito em produção é achado antes da virada pela consulta somente
> leitura `sql/consultas/rh-vinculos-de-risco-producao.sql` (etapa 11 do
> plano).

- **PDR1 — Tomada de conta de administrador pelo RH (segurança, urgente).**
  `EmployeeAccess::linkExisting` (`H/EmployeeAccess.php:533-553`) não
  confere `is_admin`, e `unlinkedUsers` (`H/EmployeeAccess.php:56-65`) lista
  administradores ativos; `resetPassword` → `gravarSenhaPadrao`
  (`H/EmployeeAccess.php:179-221`) faz
  `UPDATE users SET password_hash=?, force_password_change=1, active=1 WHERE id=?`
  sem filtro de administrador (o reenvio em massa filtra; o individual
  não). Reprodução (lida no código; reproduzir num banco de teste): (1)
  criar um administrador sem 2FA e sem vínculo de funcionário; (2) com uma
  conta que tem `employees.edit`, criar um funcionário com nascimento
  conhecido; (3) na ficha, "Vincular usuário existente" escolhendo o
  administrador (`C/EmployeeController.php:548-572`); (4) "Redefinir senha
  padrão" (`C/EmployeeController.php:520-547`, ou
  `C/EmployeeAccessController.php:47-65` com `employee_access.manage`); (5)
  entrar com o login do administrador e a senha `ddmmaaaa`. Resultado: a
  senha do administrador vira a data escolhida pelo operador do RH (a troca
  obrigatória não protege: quem entra escolhe a nova). O mesmo vale para
  qualquer conta não vinculada. **Reproduzido na etapa API** (24/12/2026,
  PHP 8.3, banco de teste com dados fictícios, chamando o
  `EmployeeAccess` de verdade pela linha de comando): o administrador
  aparece em `unlinkedUsers`, `linkExisting` devolve `ok`, `resetPassword`
  devolve a senha, a senha antiga deixa de valer, a nova é o `ddmmaaaa` do
  nascimento escolhido e a conta continua `is_admin = 1`. No app: XR10 (e a visão
  `unificar_webapp_contas` não enxerga administradores, o que já barra a
  gravação; o teste prova a recusa explícita).
- **PDR2 — Redirecionamento aberto** na assinatura: volta ao `HTTP_REFERER`
  sem conferir (`C/SignatureController.php:5-19`).
- **PDR3 — Verificação de assinatura expõe IP e navegador** de quem assinou
  (`C/SignatureController.php:20-27`).
- **PDR4 — CSV ignora o filtro de departamento** que o link da lista manda
  e não neutraliza fórmulas (`C/EmployeeController.php:686-727`,
  `H/Export.php`). Reprodução: filtrar por um departamento e exportar — vêm
  todos.
- **PDR5 — Falha de envio ignorada** em foto, atestado, conclusão de
  treinamento e advertência: grava sem arquivo e diz sucesso
  (`C/EmployeeController.php:110-200`, `C/CertificateController.php:61-65`,
  `C/TrainingController.php:27-56`, `C/WarningController.php:5-20`).
- **PDR6 — Atualização sem transação e foto antiga apagada antes do
  `UPDATE`** (`C/EmployeeController.php:372-476`): um erro depois apaga a
  foto e deixa o resto pela metade; ENUM inválido e texto acima da coluna dão
  500 no modo estrito.
- **PDR7 — CPF da anonimização colide**: `sprintf('00000000%03d', id %
1000)` repete para os ids 5 e 1005; a segunda anonimização falha na chave
  única (`H/Lgpd.php:59-170`). Reprodução: anonimizar o id 5 e depois o 1005.
- **PDR8 — Cargo sem título é aceito** e editar departamento/cargo
  inexistente responde sucesso (`C/PositionController.php:48-108`,
  `C/DepartmentController.php:90-116`).
- **PDR9 — Valor inativo some na edição**: o select só lista ativos e a
  gravação troca o departamento/cargo inativo por vazio
  (`C/EmployeeController.php:342-367`, `C/PositionController.php:66-88`).
- **PDR10 — Senha padrão na tela**: a ficha mostra a senha inicial a quem
  edita e os avisos a trazem em `<code>` (`V/employees/_access.php:65`,
  `C/EmployeeController.php:504,537`, `C/EmployeeAccessController.php:61`).
- **PDR11 — Anonimização incompleta (LGPD)**: mantém a data de nascimento e
  deixa dependentes, agenda, pedidos, salário, advertências, assinaturas,
  elogios, motivos de pontos, notas de treinamento e campos do atestado
  (`H/Lgpd.php:12-17,59-170`).
- **PDR12 — CID visível a `employees.view`** e copiado no histórico e na
  agenda (`V/employees/show.php`, `C/CertificateController.php:66-133`).
- **PDR13 — Mensagens do banco no `error_log`** do cadastro podem conter
  valores da linha (`C/EmployeeController.php:170-175`).
- **PDR14 — Avisos com HTML cru** (`V/layout/header.php:16-21`): o nome do
  funcionário entra escapado, mas o padrão é frágil.
- **PDR15 — "Vencido" no próprio dia**: a ficha e a impressão comparam com
  `new DateTime()` com hora (`V/employees/show.php:368-373`,
  `V/employees/print.php:189-193`).
- **PDR16 — CEP sobrescreve o que a pessoa digitou** e o select de conselho
  troca um valor desconhecido por `N/A` (`V/employees/form.php:225-227,332-380`).
- **PDR17 — Foto do funcionário pública por endereço** (`H/Upload.php:107-121,297-313`).
- **PDR18 — Alteração fantasma no histórico** (achado na etapa API). O
  `detectChanges` compara o valor do banco com o do formulário como texto:
  para quem não tem departamento (ou cargo), o banco tem `NULL` e o
  formulário manda `0`, e toda edição grava no histórico
  "Departamento: → 0" mesmo sem ninguém mexer no campo
  (`C/EmployeeController.php:832-860`). Reprodução: cadastrar sem
  departamento, editar só o telefone e abrir a aba Histórico — a linha
  `alteracao` lista o departamento. Não é urgente (dado da própria ficha);
  corrigido só no app (XR20).
- **PDR19 — Limpeza de órfãos calada** (achado na etapa Deploy). O
  `rh_cleanup_orphan_files` trata a pasta que não se lê como vazia (o
  `glob` devolve `false`/vazio) e o `@unlink` cala a falha: com o dono ou o
  modo de uma pasta errado, o cron diz "Arquivos órfãos removidos: 0" para
  sempre e os arquivos sem referência (dados de RH: documentos, atestados,
  currículos) ficam no disco sem ninguém saber (`R/cron/cleanup.php:48-91`).
  Não é urgente (nada vaza nem se perde); corrigido só no app (XR28).

- **PDR1 — extensão (revisão 1).** O caminho continua aberto no PHP para
  conta que **não** é administradora: `linkExisting` aceita qualquer id
  (não só os que `unlinkedUsers` lista) e `resetPassword` grava
  `active=1`. Quem tem `employees.edit` liga a conta de um gestor (com
  grupos e permissões) a um funcionário, redefine a senha para a data de
  nascimento do funcionário e entra como o gestor — inclusive numa conta
  desativada. No app: DR19.
- **PDR20 — Anonimização deixa a conta com dados da pessoa (LGPD).** O
  `anonymize` do PHP só troca nome, e-mail e login da conta: telefone,
  foto (`avatar`), `job_title`, `sector`, `two_factor_secret` e
  `password_hash` ficam. A busca por telefone ou cargo reencontra a
  pessoa; a foto continua servida. Corrigido só no app (XR30).
- **PDR21 — Busca da lista com curinga.** `LIKE '%...%'` sem escapar `%` e
  `_`: buscar "%" traz todos; "_" casa qualquer caractere. Não é urgente;
  corrigido só no app (XR34).
- **PDR22 — Anonimizado volta a ter conta ativa (LGPD; lido no código).**
  `EmployeeController::update` com a situação de "desligado" para "ativo"
  chama `setLinkedUserActive`, que reativa a conta da pessoa anonimizada
  (com o login `anon_…`); a edição de um anonimizado não é barrada.
  Corrigido só no app (XR31).

- **PDR23 — Anonimização deixa o nome em títulos livres (LGPD; achado na
  revisão 2).** `Lgpd::anonymizeEmployee` → `limparConselho`
  (`H/Lgpd.php:28-57`) tira dos títulos de `rh_expirations` e
  `rh_schedules` só o **número** do conselho; título digitado com o nome da
  pessoa ("Integração de Fulana de Tal") ou o CPF continua. Mesma família do
  PDR11. Corrigido só no app (XR9 estendida, seg2-02).
- **PDR24 — Ficha do anonimizado continua recebendo dados (LGPD; lido no
  código).** As rotas de gravação da ficha (`CertificateController::store`,
  `DocumentController::store`, `DependentController::store`,
  `ScoreController::store`, `ComplimentController::store`,
  `TrainingController`, `WarningController`, salário) não conferem
  `anonymized_at`: gravam documento, dependente ou atestado novo para a
  pessoa anonimizada, e `CertificateController::store`
  (`C/CertificateController.php:86-98`) ainda muda a situação para
  `afastado`. (A edição já é o PDR22.) Corrigido só no app (XR31, seg2-03 e
  fid2-05).
- **PDR25 — Reenvio em massa redefine conta que ninguém conferiu e calcula
  bcrypt dentro da transação.** `EmployeeAccess` (`H/EmployeeAccess.php:431-453`)
  confere só a **contagem** antes de abrir a transação; dentro dela refaz o
  plano e redefine o que vier, inclusive uma conta que entrou no lugar de
  outra (mesma contagem) depois da prévia; para essa conta e para a que mudou
  de nascimento, o `password_hash` (custo 12, ~0,25 s) roda dentro da
  transação, com as linhas travadas; o hash pré-calculado não leva o CPF (a
  senha de quem não tem nascimento válido sai com o CPF antigo se ele mudou).
  Corrigido só no app (XR40, carga2-02).
- **PDR26 — Motivo dos pontos sem teto e ficha sem limite.**
  `ScoreController::store` (`C/ScoreController.php:24-55`) aceita motivo de
  qualquer tamanho (até o limite da coluna) e a ficha
  (`C/EmployeeController.php:257-310`, `EmployeeScore::listFor`,
  `EmployeeCompliment::listFor` e os `forEmployee` dos modelos) lê todas as
  linhas de cada aba sem `LIMIT`: com centenas de pontos de motivo longo a
  página passa de dezenas de MB. Corrigido só no app (XR39, carga2-01).
- **PDR27 — Foto aceita qualquer tipo permitido no `Upload`.**
  `Upload::handle('photo', 'employees')` (`C/EmployeeController.php:127,398`)
  é chamado sem restringir extensões, e `H/Upload.php:145-158` confere a
  extensão e o tipo detectado separadamente: um PDF com nome `foto.png`
  passa (extensão permitida, tipo `application/pdf` permitido) e vira a foto
  da ficha. Corrigido só no app (XR21, seg2-04).
- **PDR28 — Senha padrão quebrada com a data zero.**
  `EmployeeAccess::defaultPassword` (`H/EmployeeAccess.php:21-25`) usa
  `strtotime`: para `0000-00-00` (que o banco aceita fora do modo estrito)
  ele devolve um número negativo, não `false`, e a senha gravada é
  `3011-0001` (`date('dmY')` de 30/11/-0001) — nem o nascimento nem o CPF; a
  tela diz `ddmmaaaa` e a pessoa não entra. Corrigido só no app (XR38,
  fid2-03).

Os defeitos que são regra de negócio (PDR9, PDR15) seguem a decisão do dono
(XR1, DR6); os demais são corrigidos só no app.

## 7. Testes

### 7.1 Diferenciais contra o PHP (funções)

Pelo `harness.php` dos diferenciais: `Sanitize::date`, `::cpf`,
`::isValidCpf`, `::email`, `::phone`, `::int`, `::string` num lote de
entradas (datas de fronteira, anos < 1900, `D/M/AAAA`, e-mails com
maiúsculas, CPFs fictícios 000.000.0XX-XX), `EmployeeAccess::defaultPassword`,
`nascimentoValido` (29/02, 14 e 100 anos), `motivoForaDoReenvio` e a leitura
do salário (`str_replace`).

### 7.2 Fluxos (efeitos no banco) com o mesmo gesto

O mesmo banco recriado duas vezes (`unificar_rh6a_*`), o mesmo gesto pelo
PHP (`php -S`, porta da etapa) e pelo app; compara as linhas gravadas (sem
ids e horários), a auditoria e o aviso em
`test/diferencial/rh-fluxos.test.ts`. A lista abaixo sai dos casos (`it`)
desse arquivo, um por linha: _correção das correções (fid1-02, §17.11)_ — a
redação da revisão 1 ainda dava o cargo por coberto sem caso nenhum e punha o
salário entre os sem diferencial, que tinha caso desde a etapa Integrar. O
teste `test/unidade/porte-rh-diferenciais.test.ts` amarra as duas tabelas ao
arquivo: caso da tabela que não existe, caso do arquivo que falta na tabela ou
fluxo "sem diferencial" que tem caso falham ali.

| Fluxo com diferencial contra o PHP  | Caso em `rh-fluxos.test.ts`                                                                              | O que se compara                                                                                                                                                          |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| departamento criado                 | `criar: mesma linha, mesma auditoria, mesmo aviso`                                                       | a linha de `rh_departments`, a auditoria e o aviso                                                                                                                        |
| cargo criado e editado              | `criar e editar: mesma linha, mesma auditoria, mesmo aviso`                                              | a linha de `rh_job_positions` (criado com departamento ativo; editado sem departamento e desmarcado), a auditoria e o aviso das duas gravações                            |
| funcionário cadastrado              | `cadastrar: mesmas linhas (funcionário, histórico, vencimentos, conta, auditoria) e o aviso sem a senha` | funcionário, registro `admissao`, vencimentos, agenda, conta, vínculo, permissões, a senha inicial e a auditoria (U2); o aviso menos a senha, que o app não mostra (XR17) |
| interoperação                       | `interoperação: o do PHP abre no app; o do app abre no PHP`                                              | a ficha no app do funcionário cadastrado no PHP e a página no PHP do cadastrado no app                                                                                    |
| salário                             | `salário: mesma linha, mesma auditoria, mesmo aviso`                                                     | a linha de `rh_salary_history` (valor `2.345,67` lido como no PHP), a auditoria e o aviso                                                                                 |
| edição com e-mail de caractere raro | `fid1-01 e edição: e-mail de caractere raro aceito nos dois lados; mesma linha, histórico e auditoria`   | `a&b@…` no cadastro e `o'brien@…` na edição; a mesma linha, o histórico `alteracao` (menos o "Departamento: → 0" do PHP, XR20) e a auditoria                              |
| atestado                            | `atestado: mesmas linhas menos o CID no histórico e na agenda (XR4)`                                     | `rh_medical_certificates`, o status "afastado" com as datas, o histórico e a agenda de retorno, menos o CID (XR4)                                                         |
| atestado do PHP lido no app         | `seg1-02 (XR29): o atestado gravado pelo PHP, lido no app por quem só vê a ficha, sem o CID`             | o histórico e a impressão, sem o CID, para quem só tem `employees.view`                                                                                                   |
| CSV sem cargo nem departamento      | `fid2-01: a linha sem cargo nem departamento sai igual nos dois CSVs (o '-' sem aspa)`                   | a linha do CSV do PHP e a do app                                                                                                                                          |
| busca "0"                           | `fid2-02: a busca "0" traz o mesmo total no PHP e no app, igual ao sem busca`                            | o total da lista no PHP e no app, com e sem `search=0`                                                                                                                    |

Os fluxos que gravam e **não** têm caso em `rh-fluxos` (nenhum diferencial de
fluxo contra o PHP) estão cobertos só por integração (§7.4) e e2e (§7.5):

| Fluxo sem diferencial contra o PHP                    | Onde está coberto                                                                                        |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| departamento editado ou excluído; cargo excluído      | e2e `rh-configuracao` (cadastra, edita, desativa e exclui); integração `rh-rotas` (matriz de permissões) |
| documento e EPI                                       | e2e `rh-ficha`; integração `rh-revisao2`                                                                 |
| pontos e elogio                                       | e2e `rh-ficha`; integração `rh-rotas`, `rh-revisao2`                                                     |
| catálogo e conclusão de treinamento                   | integração `rh-revisao2`                                                                                 |
| advertência, dependente e assinatura (rotas sem tela) | integração `rh-revisao2`                                                                                 |
| exclusão e anonimização do funcionário                | e2e `rh-ficha`; integração `rh-rotas`, `rh-revisao1`, `rh-revisao2` (a anonimização difere do PHP, XR9)  |
| foto                                                  | integração `rh-rotas`, `rh-revisao2`                                                                     |
| acesso ao portal de um funcionário (criar, redefinir) | integração `rh-rotas`, `rh-revisao1`, `rh-revisao2`                                                      |
| criar acessos para todos e reenvio em massa           | integração `rh-rotas`, `rh-revisao1`, `rh-revisao2`, `rh-medicoes`                                       |

Já existem e continuam: `apps/api/test/diferencial/php-rh-limpeza-orfaos.test.ts`,
`php-rh-auditoria.test.ts`.

### 7.3 Rotina numa cópia do banco

`rh-rotina` (passo limpeza) contra `R/cron/cleanup.php` em duas cópias do
banco semeado pelo ambiente de testes, com os mesmos arquivos nas duas
raízes: mesmas notificações apagadas, mesmas marcas zeradas, mesmos envios
públicos apagados, mesmos órfãos removidos e "na dúvida"; falha de leitura
suspende nos dois.

### 7.4 Integração (API)

Matriz de permissões de cada rota (§3.1) com os presets; CSRF; 404/422;
tetos (XR13); XR1, XR4, XR5, XR6, XR10, XR11, XR16, XR19; reenvio (trava,
"mudou", 800, confirmação com array); logs e auditoria sem dado pessoal
(varredura do log do teste por nome, CPF, nascimento e e-mail fictícios).
O download (`GET /rh/arquivos/:tipo/:id`, RHA16 e RHA19–RHA22) tem o seu
arquivo, `rh-download.test.ts` (conferência final, §17.12): os dois formatos
de token, a raiz pública antiga, os 404 sem caminho de disco, as portas de
cada tipo e a auditoria só no sucesso. A tabela da §3.1 e a da §8 são
conferidas contra o código e contra o arquivo de privilégios por
`porte-rh-superficie.test.ts`.

### 7.5 E2E (Playwright, build de produção)

Lista, filtros e CSV; cadastro completo com foto; ficha com cada aba para
`rh`, `gestor` e `visualizador`; edição com valor inativo; atestado;
departamentos e cargos; aba de acessos e reenvio com a confirmação
digitada; impressão; celular e teclado. Feito na etapa Web: §15.

### 7.6 Leitura de um banco gravado pelo PHP

Banco do ambiente de testes gravado pelo PHP aberto pelo app: lista, ficha,
download dos dois formatos de token, foto e impressão. Feito em duas partes:
a lista, a ficha, a foto e a impressão sobre o banco semeado do ambiente de
testes (`rh-rotina-semeado` e o roteiro, §17.2 e §17.3) e no fluxo "atestado
do PHP lido no app" (§7.2); o download dos dois formatos de token — o
`storage/uploads/...` de hoje e o `uploads/...` dos arquivos antigos, na
raiz privada e na pública — em `rh-download.test.ts` (§17.12), com as
linhas gravadas como o PHP grava.

## 8. Colunas que a parte (a) lê e grava, e privilégios do banco

A lista que vale, coluna por coluna, é a de
`deploy/vps/mariadb/webapp-privilegios.txt` (levantada na etapa Deploy pela
captura do SQL do driver, §16, e percorrida pelo `usuario-do-banco.test.ts`
com um usuário que só tem aqueles GRANT). A tabela abaixo é o resumo para o
levantamento único da etapa 11: as operações de cada tabela e, nas que
reescrevem pouco, as colunas do `UPDATE`. _Conferência final:_ a versão
anterior era a da especificação e não tinha acompanhado o código (dava
`DELETE` em vencimentos e agenda e `UPDATE` em documentos, que o código não
faz; não tinha as tabelas das partes (b) e (c) que a anonimização e a limpeza
já tocam; não tinha o `title` dos treinamentos da revisão 2). O
`test/unidade/porte-rh-superficie.test.ts` confere, tabela por tabela, as
operações e as colunas do `UPDATE` daqui contra o arquivo de privilégios.

| Tabela                    | Lê                                                             | Grava                                                                                     | Para quê                                                                        |
| ------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `rh_departments`          | todas                                                          | INSERT; UPDATE(`name`, `description`, `active`); DELETE                                   | departamentos (RHA31–RHA34)                                                     |
| `rh_job_positions`        | todas                                                          | INSERT; UPDATE(`title`, `department_id`, `description`, `active`); DELETE                 | cargos (RHA35–RHA38)                                                            |
| `rh_employees`            | as da tela                                                     | INSERT; UPDATE (as do formulário, `photo`, `anonymized_at`); DELETE                       | cadastro, edição, exclusão e anonimização                                       |
| `rh_user_profile`         | `user_id`, `employee_id`, `department_id`                      | INSERT; UPDATE(`user_id`, `employee_id`, `department_id`)                                 | vínculo conta ↔ funcionário (`ON DUPLICATE KEY UPDATE`; sai pela FK em cascata) |
| `rh_employee_documents`   | as da aba e o arquivo                                          | INSERT; DELETE                                                                            | documentos e EPIs (trocar é apagar e enviar de novo)                            |
| `rh_employee_records`     | as da aba                                                      | INSERT; UPDATE(`description`, `old_value`, `new_value`)                                   | histórico; o UPDATE é o da anonimização                                         |
| `rh_medical_certificates` | as da aba (CID, médico e CRM com `certificates.view`)          | INSERT; UPDATE(`cid`, `doctor_name`, `doctor_crm`, `notes`, `file_path`)                  | atestados; o UPDATE é o da anonimização                                         |
| `rh_expirations`          | as da aba; as marcas `notified_*` (limpeza)                    | INSERT; UPDATE(`title`, `description`, `file_path`, `notified_at`, `notified_expired_at`) | vencimentos automáticos, limpeza das marcas, anonimização                       |
| `rh_schedules`            | `id`, `expiration_id`, `employee_id`, `title`, `description`   | INSERT; UPDATE(`title`, `description`)                                                    | agenda (cadastro, atestado, treinamento); o UPDATE é o da anonimização          |
| `rh_employee_scores`      | as da aba                                                      | INSERT; UPDATE(`reason`, `category`); DELETE                                              | pontos; o UPDATE é o da anonimização                                            |
| `rh_employee_compliments` | as da aba                                                      | INSERT; UPDATE(`message`, `compliment_from`); DELETE                                      | elogios; o UPDATE é o da anonimização                                           |
| `rh_training_catalog`     | as da tela                                                     | INSERT                                                                                    | catálogo de treinamentos                                                        |
| `rh_training_records`     | `id`, `employee_id`, `title`, `expires_at`, `certificate_path` | INSERT; UPDATE(`title`, `notes`, `certificate_path`); DELETE                              | conclusão (sem tela); o UPDATE é o da anonimização (seg2-02)                    |
| `rh_salary_history`       | as da aba                                                      | INSERT; DELETE                                                                            | salário; a anonimização apaga                                                   |
| `rh_digital_signatures`   | as da verificação, sem IP e navegador                          | INSERT; DELETE                                                                            | assinatura (sem tela); IP e navegador só gravados (XR16)                        |
| `rh_employee_dependents`  | `id`, `employee_id`                                            | INSERT; DELETE                                                                            | dependentes (sem tela); a anonimização apaga                                    |
| `rh_warnings`             | `id`, `file_path`, `employee_id`                               | INSERT; DELETE                                                                            | advertências (sem tela); a anonimização apaga                                   |
| `rh_employee_vaccines`    | `file_path`, `employee_id`                                     | UPDATE(`file_path`, `file_original_name`, `batch`, `manufacturer`, `notes`, `reason`)     | parte (b), só a anonimização (DR10) e a referência dos órfãos (U3)              |
| `rh_vaccine_requests`     | `employee_id`, `status`, `closed_at`                           | UPDATE(`message`, `employee_note`, `status`, `closed_at`)                                 | parte (b), só a anonimização (DR10)                                             |
| `rh_requests`             | `employee_id`                                                  | UPDATE(`subject`, `body`, `response`)                                                     | parte (c), só a anonimização (DR10)                                             |
| `rh_public_submissions`   | `submitted_at`                                                 | DELETE                                                                                    | limpeza dos envios públicos com mais de 30 dias (RHA104)                        |
| `rh_candidates`           | `resume_path`                                                  | —                                                                                         | referência dos órfãos (U3)                                                      |
| `rh_announcements`        | `attachment_path`, `image_path`                                | —                                                                                         | referência dos órfãos (U3)                                                      |
| `rh_rewards`              | `image_path`                                                   | —                                                                                         | referência dos órfãos (U3)                                                      |

As tabelas das partes (b) e (c) entram no arquivo como `sql-opcional`
(concedidas só se a tabela existir); as da parte (a), como `drizzle`. O canal
de denúncias (`rh_complaint*`) fica fora da lista inteira. As notificações
lidas do módulo (RHA102) saem pelo privilégio do núcleo em `notifications`.

**Contas e permissões** (somadas ao que a etapa 3 já concedeu): criar conta =
`INSERT users(name, username, email, password_hash, active, auth_source,
moodle_user_id, force_password_change, password_changed_at)` sem `is_admin`
(padrão 0) — já concedido; redefinir, renomear, ativar e anonimizar =
`UPDATE` pela visão `unificar_webapp_contas` (`password_hash`,
`force_password_change`, `password_changed_at`, `moodle_user_id`,
`auth_source`, `name`, `email`, `username`, `phone`, `two_factor_secret`,
`two_factor_enabled`, `active`) — já concedido — **mais `avatar`, `job_title`
e `sector`**, que a revisão 1 acrescentou à visão e ao UPDATE dela para a
anonimização zerar a conta (XR30); a visão não enxerga administradores
(barreira de XR10); preset `funcionario` = `INSERT`/`DELETE` em
`permission_grants` — já concedido. As 17 tabelas da parte (a) saíram do "-"
e de `TABELAS_FORA_DO_NODE` do checkup (`apps/api/src/admin/checkup.ts`, onde
só `brand_themes` continua).

## 9. Contratos Zod

Em `packages/shared/src/rh/`, exportados como o namespace `RH`:

- `catalogo.ts` — `PERMISSOES_RH`, `PRESETS_RH` (do catálogo escrito à
  mão), `ROTAS_RH` (34 páginas, conferido contra `R/index.php`),
  `ABAS_ADMIN_RH`, os ENUMs com rótulos e `LIMITES_RH`.
- `comum.ts` — `stringRh`, `cpfDigitos`, `cpfValido`, `formatarCpf`,
  `mascararCpf`, `dataRh`, `intRh`, os campos `CampoCpf`, `CampoData`,
  `CampoEmail`, `CampoTelefone`, `CampoInteiro`, `enumOuVazio`,
  `ErroValidacaoRh`, `OpcaoRh`, parâmetros de caminho.
- `mensagens.ts` — `MENSAGENS_RH` (textos exatos; os do app marcados).
- `funcionarios.ts` — filtros, lista, entrada do formulário, opções, ficha.
- `acessos.ts` — motivos do reenvio (conferidos contra o PHP), prévia,
  confirmação, respostas sem senha.
- `configuracao.ts` — departamentos e cargos.
- `ficha.ts` — documentos, atestado, salário (`salarioPhp`), pontos,
  elogio, treinamento, advertência, dependente, assinatura.
- `rotina.ts` — passos, relatório da limpeza (só contagens), padrão do nome
  de envio.

Teste: `packages/shared/test/rh.test.ts`.

## 10. Schema Drizzle

`packages/db/src/schema/rh.ts`: as 17 tabelas `rh_*` que a parte (a) lê ou
grava, escritas à mão a partir do `information_schema` de um banco
recém-criado e conferidas por `packages/db/test/schema-confere.test.ts`
(colunas, tipos, nulidade, padrões, índices — inclusive os `fk_rh_*` que o
MariaDB cria — e chaves estrangeiras com as regras). `rh_public_submissions`
e as tabelas das colunas de arquivo das partes (b) e (c) (`rh_candidates`,
`rh_employee_vaccines`, `rh_announcements`, `rh_rewards`) entram no schema
com as suas partes; até lá a limpeza as lê por SQL com a lista fixa de
colunas de `H/Upload.php:51-61`, conferida por teste contra o
`information_schema`.

## 11. Dependências

Nenhuma nova. CSV, bcrypt, Redis, envio e download vêm do núcleo.

## 12. Encaixe das partes (b) e (c)

**Divisão da parte (c) em (c) e (d)** (etapa 6c, 25/12/2026). Para rodar
em paralelo com a (b), a parte (c) ficou só com o que não depende dela: o
canal de denúncias (RH8), comunicados e pesquisas (RH10), recrutamento,
vagas públicas, banco de talentos e política de privacidade (RH11),
onboarding e offboarding (RH12) e aniversariantes (RH13). A especificação
dela está em [`porte-rh-parte-c.md`](porte-rh-parte-c.md) (RHC\*,
XR201–XR299, PDR201–PDR299, DR201–DR299), com o encaixe nos arquivos comuns
na §12 de lá. A nova **parte (d)**, depois da (b) e da (c), fica com a
Minha Área com as abas, as solicitações ao RH, os brindes e o resgate por
pontos, o pedido de férias e o envio do comprovante de vacina (RH9) e com o
dashboard, a busca global e as notificações do RH (RH14). A (d) liga as
abas "Denúncias", "Comunicados" e "Pesquisas" da Minha Área às páginas
próprias que a (c) entrega e lê os números do dashboard e a busca de
candidatos pelas funções dos serviços da (c) (a do canal devolve só a
contagem). Nos itens abaixo, "solicitações" e "resgates" passam a ser da
(d); o resto do que está marcado (c) continua na (c). As faixas da (d)
ficam para a especificação dela.

- **Rotina**: `rh-rotina` ganha os passos das partes antes da limpeza, na
  ordem do cron do PHP: aniversários (c) → vencimentos (b) → vacinas (b) →
  limpeza (a). A rotina de vencimentos da parte (b) grava no registro **só
  ids e contagens**, com teste sobre a saída: o cron do PHP
  (`R/cron/check_expirations.php:101`, `:125` e `:156`) escreve no log as
  linhas `[ALERTA]`, `[VENCIDO]` e `[CONSELHO]` com o nome do funcionário e
  o título do vencimento (ou o conselho regional), e o passo novo troca isso
  pelo id do vencimento e pelas contagens; as notificações que o cron do
  PHP grava com nome de pessoa são questão da parte (b)/(c). Os passos
  entram em `apps/api/src/modulos/rh/tarefas.ts`, antes da chamada a
  `limpezaRh`; as contagens novas vão em `contagens` (números) e o motivo de
  falha em `comErro` (nomes fixos).
- **Anonimização**: a função da parte (a) aceita limpadores registrados por
  parte — vacinas, férias e escalas (b); solicitações, onboarding,
  pesquisas, resgates e candidaturas ligadas (c). O teste de atacante
  completo (nenhum resíduo do funcionário anonimizado em nenhuma tabela) é
  condição da virada.
- **Valor inativo** (decisão do dono, 23/12/2026): na parte (c), vaga,
  comunicado e pesquisa seguem a regra da parte (a) (XR1, PDR9): o departamento
  inativo já gravado continua aceito e aparece marcado "(inativo)";
  escolher um inativo novo é recusado. No PHP os três formulários listam só
  os departamentos ativos — vaga em `C/RecruitmentController.php:154`
  (edição) com o `<select>` de `V/recruitment/form.php:31-34`; comunicado
  em `C/AnnouncementController.php:51` e `V/announcements/form.php:97`;
  pesquisa em `C/SurveyController.php:56` e `V/surveys/form.php:64` —, e a
  gravação toma o campo vazio por "nenhum" (`C/RecruitmentController.php:171-177`,
  `C/AnnouncementController.php:134`, `C/SurveyController.php:132`). Ao
  editar um item cujo departamento foi desativado, o PHP grava `NULL` sem
  aviso: a vaga perde o departamento e o comunicado e a pesquisa passam a
  valer para **todos** os departamentos ("Todos os departamentos"). No app
  o departamento inativo fica gravado e o público continua restrito. Cada
  um dos três ganha, na parte (c), um XR na faixa XR201–XR299 e um teste de
  regressão (editar o item com o departamento desativado e conferir que o
  `department_id` não mudou).
- **Download por tipo**: `expiration` e `vaccine` (b); `announcement`,
  `resume` e `complaint` (c) entram em `TIPOS_DOWNLOAD` com a permissão de
  cada um (RHA19).
- **Abas da Administração**: `birthdays` (c) e `vaccines` (b).
- **Menu**: os itens das partes (b) e (c) na ordem de `R/module.php:373-389`.
- **Denúncias (c)**: nada é implementado aqui. O roteador e as rotas
  públicas **não podem** gravar IP, `user_id` nem auditoria para
  `complaint_*`; a pasta `complaints/` só para a comissão (o serviço de
  arquivos já recusa o token).
- **Contas de outros perfis (DR19)**: a conta com o perfil da comissão de
  denúncias (c), ou de qualquer módulo, não é "conta comum": o RH não a
  vincula pelo CPF nem lhe redefine a senha; só quem gerencia os acessos a
  vincula pela ficha, com confirmação.
- **Faixas**: RHB*/XR101–XR199/PDR101–PDR199/DR101–DR199 para (b) e
  RHC*/XR201–XR299/PDR201–PDR299/DR201–DR299 para (c).

## 13. Pendências e riscos

- **PDR1** é urgente de segurança no PHP em produção (relatório da etapa,
  no topo); por decisão do dono de 24/12/2026 o PHP não é corrigido até a
  virada (§6). Antes da virada, rodar
  `sql/consultas/rh-vinculos-de-risco-producao.sql` (etapa 11 do plano).
- ~~Conferir na etapa API se a limpeza do núcleo já apaga as notificações
  lidas~~ — conferido: o passo RHA102 apaga as do módulo `rh` com o prazo da
  limpeza do núcleo (`cleanup.notifications_days`, desligada = nada) e o
  diferencial da rotina prova a igualdade com o `cleanup.php`.
- O padrão das rotas de abas de módulo na Administração da etapa 3 decide o
  caminho final das telas de §3.2.
- ~~Privilégios das tabelas `rh_*` na etapa Publicar (§8)~~ — feitos na
  etapa Deploy, por coluna (§16).
- **Etapa 11** (modo "sem PHP"): passar as duas raízes de arquivo do RH ao
  Node no `permissoes.sh`; até lá, no VPS de testes, o envio de arquivo do
  RH pelo app falha e o download privado dá 404 (§16); manter as negações do
  Nginx (`/uploads/rh/` fora das imagens públicas, `/storage/`).
- A anonimização estendida (DR10) depende dos limpadores das partes (b) e
  (c) para fechar o teste de atacante.
- **Etapa 11 (revisão 1, seg1-02):** a migração do D
  `webapp/packages/db/migracoes-do-d/001_rh_cid_fora_do_historico_e_da_agenda.sql`
  (XR29) vai para `sql/migrations/node/` (a pasta do plano; esta frente não
  escreve fora de `webapp/` e `deploy/vps/`) e entra na lista fechada do
  `migracao-total.md` (§8.1); idempotente, só as
  linhas `afastamento` e `Retorno de afastamento`. Enquanto o PHP estiver no
  ar, ele continua gravando o CID nessas linhas (a leitura do app já o
  esconde).
- **Para o dono (revisão 1):** DR16 (mascarar também o login que não é CPF,
  ou tirar a coluna), DR19 (o critério de "conta comum") e DR20.
- **Lista completa das decisões a confirmar pelo dono (conferência final).**
  Todas estão em §4, escritas para serem trocadas sem refazer o resto; as
  que mais pesam na operação vêm primeiro:
  - **DR19** — vínculo e redefinição de senha só em "conta comum" (ativa,
    não administradora, sem grupos e sem chaves além do perfil
    `funcionario`); é o que fecha o PDR1 no app.
  - **DR12** — conta de administrador também recusada ao garantir o acesso
    no cadastro.
  - **DR14** — redefinir a senha pelo RH derruba as sessões da conta.
  - **DR16** — login da conta na lista de acessos, mascarado quando é o CPF.
  - **DR20** — reenvio acima de 800 contas pelo comando
    `dist/rh-senhas-reenviar.js`.
  - **DR9** — reenvio em massa roda no próprio pedido.
  - **DR2** e **DR8** — CID e arquivo do atestado só para
    `certificates.view`; CPF inteiro só na ficha e no formulário.
  - **DR10** — anonimização estendida (dependentes, agenda e o resto das
    linhas do funcionário).
  - **DR1** e **DR15** — CEP consultado pelo servidor do app; o
    preenchimento pelo CEP só nos campos vazios.
  - **DR5** — foto servida por rota autenticada.
  - **DR11** e **DR13** — rotina `rh-rotina` de hora em hora; auditoria das
    operações de conta depois do `COMMIT`.
  - **DR3**, **DR4**, **DR6**, **DR7**, **DR17** e **DR18** — rotas sem tela
    continuam sem tela; aba Treinamentos da ficha com os documentos de tipo
    treinamento; situação do vencimento pela regra da parte (b); texto do
    registro `alteracao` e demais textos do PHP mantidos; telas das partes
    (b) e (c) só quando forem portadas.

## 14. Estado no servidor (etapa 6a — API)

Etapa API da parte (a), 24/12/2026. **Todos os requisitos RHA1–RHA108 estão
feitos no servidor**; as telas (§3.2) ficaram para a etapa seguinte (feitas:
§15). A tabela diz onde cada grupo mora e qual teste o prova (todos os
caminhos relativos a `webapp/apps/api/`; os testes rodam no `pnpm test`).

| Requisitos    | Assunto                                                            | Código                                                                       | Teste que prova                                                                                                                                                                              |
| ------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RHA1–RHA12    | módulo, catálogo, roteador (portão por rota), menu                 | `src/modulos/rh/modulo.ts`, `rotas.ts`, `@unificar/shared` `RH.*`            | `integracao/rh-rotas.test.ts` (matriz), `diferencial/rh-tradutor.test.ts` (menu × PHP), `nega-por-padrao`                                                                                    |
| RHA13–RHA22   | envio e download sobre o serviço de arquivos                       | `src/modulos/rh/arquivos.ts`                                                 | `rh-rotas` (foto `.gif` 422, `.png` servida, XR5), `rh-tradutor` (`files` só com tipo conhecido), `rh-download` (conferência final: os dois tokens, as portas por tipo, os 404, a auditoria) |
| RHA23–RHA30   | lista, filtros, CSV, impressão                                     | `src/modulos/rh/funcionarios.ts`, `rotasFuncionarios.ts`                     | `rh-rotas` (lista com CPF mascarado, tetos, matriz)                                                                                                                                          |
| RHA31–RHA38   | departamentos e cargos                                             | `src/modulos/rh/rotasConfiguracao.ts`                                        | `diferencial/rh-fluxos.test.ts` (departamento criado, cargo criado e editado: linha e auditoria × PHP), `rh-rotas` (XR1)                                                                     |
| RHA39–RHA56   | cadastro, edição, vencimentos automáticos                          | `src/modulos/rh/funcionarios.ts`, `rotasFuncionarios.ts`                     | `rh-fluxos` (funcionário, histórico, vencimentos, conta, permissões, auditoria × PHP), `rh-rotas` (XR13, XR14, XR20)                                                                         |
| RHA57–RHA66   | ficha (abas, histórico, impressão)                                 | `src/modulos/rh/rotasFicha.ts`                                               | `rh-fluxos` (o do PHP abre no app e vice-versa), `rh-rotas`                                                                                                                                  |
| RHA67–RHA72   | acesso ao portal (EmployeeAccess)                                  | `src/modulos/rh/acessos.ts`                                                  | `rh-fluxos` (mesma conta, mesma senha inicial), `rh-funcoes` (senha padrão × PHP), `rh-rotas` (DR12, DR14, XR6)                                                                              |
| RHA73–RHA76   | atestados                                                          | `src/modulos/rh/rotasFicha.ts`                                               | `rh-fluxos` (linhas × PHP menos o CID, XR4), `rh-rotas` (CID só com `certificates.view`)                                                                                                     |
| RHA77–RHA89   | documentos, salário, pontos, elogios, treinamentos, rotas sem tela | `src/modulos/rh/rotasFicha.ts`                                               | `rh-fluxos` (salário × PHP), `rh-rotas` (matriz das gravações, 403 antes de gravar)                                                                                                          |
| RHA90–RHA96   | aba de acessos e reenvio em massa                                  | `src/modulos/rh/acessos.ts`, `rotasConfiguracao.ts`                          | `rh-funcoes` (`motivoForaDoReenvio`, `nascimentoValido` × PHP), `rh-rotas` (422/409, sessões)                                                                                                |
| RHA97–RHA99   | anonimização e exclusão                                            | `src/modulos/rh/anonimizacao.ts`                                             | `rh-rotas` (ids 5 e 1005, atacante sobre todas as colunas de texto de `rh_*` e `users`)                                                                                                      |
| RHA100–RHA101 | auditoria (U2) e cache do painel                                   | `rotasFuncionarios.ts` (`detalhesU2`), Redis com prazo (XR18)                | `rh-rotas` (auditoria só com ids e nomes de campos; log sem nome, CPF, e-mail), `php-rh-auditoria`                                                                                           |
| RHA102–RHA107 | rotina `rh-rotina` (limpeza)                                       | `src/modulos/rh/limpeza.ts`, `tarefas.ts`, timer `unificar-tarefa@rh-rotina` | `diferencial/rh-rotina.test.ts` (PHP × Node em cópias do banco e pastas iguais), `php-rh-limpeza-orfaos`, `implantacao`                                                                      |
| RHA108        | endereços antigos (tradutor)                                       | `src/modulos/rh/enderecosAntigos.ts`                                         | `rh-tradutor` (casos, 3 000 endereços sorteados nunca saem do domínio), `nucleo-tradutor`                                                                                                    |

**Testes novos desta etapa** (`test/`): `diferencial/rh-funcoes.test.ts`
(com `diferencial/php/rh.php`), `diferencial/rh-tradutor.test.ts`,
`diferencial/rh-rotina.test.ts`, `diferencial/rh-fluxos.test.ts` e
`integracao/rh-rotas.test.ts`. O diferencial dos fluxos usa o PHP de verdade
(`php -S` na porta da etapa, 8882 nesta rodada) no mesmo banco.

**Testes do núcleo ajustados ao módulo novo** (como na etapa 7a da
Manutenção): o `nucleo-tradutor` e o `nucleo-sino-php` passam a esperar a
ficha do funcionário (`/app/rh/funcionarios/<id>`) ou a entrada do módulo
(`/app/rh`) para os links das rotinas do RH, e o canal de denúncias continua
sem destino; os e2e do sino (`nucleo-notificacoes`, `nucleo-revisao1`,
`nucleo-revisao2`) usam a Enfermagem como exemplo de módulo ainda não
portado; o e2e do shell conta o cartão do RH no Início e no topo. Até a
etapa Web, o cartão do RH, o menu e os links traduzidos abriam a página de
não encontrado do app (resolvido na etapa Web, §15).

**O que a etapa API corrigiu na própria especificação**: a rota do CEP
(consulta, não caminho — DR1), a cadência da rotina (de hora em hora — DR11,
§3.3), os modelos de configuração com valores padrão (§3.4), as decisões
DR12–DR14, as divergências XR20–XR22 e o defeito PDR18.

## 15. Estado na web (etapa 6a — Web)

Etapa Web da parte (a), 24/12/2026. **Todas as telas da parte (a) estão
feitas no app**, no menu conforme as permissões (o item do RH aparece para
quem tem a chave `.view` de cada tela; a Administração › RH só mostra as abas
com tela da parte (a) e só a quem tem a permissão de cada uma). Caminhos
relativos a `webapp/apps/web/`; os e2e rodam no projeto `rh` do Playwright
(`e2e/rh-*.spec.ts`, 17 casos), com as contas `rhCompleto` (preset RH),
`rhGestor` (vê CID, não edita), `rhVisualizador` (só `employees.view`),
`rhAcessos` (só acessos) e uma conta sem o RH, e os dados fictícios de
`e2e/apoio/rh.ts` (CPFs `000.000.0XX-XX`, e-mails `@example.com`).

| Requisitos  | Tela                                                                                     | Código (`src/paginas/...`)                      | E2E que prova                                                                     |
| ----------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------- |
| RHA1–RHA12  | entrada `/rh`, menu, sem permissão (403), abas da Administração                          | `rh/comum.tsx`, `admin/paineis.tsx`, `menus.ts` | `rh-funcionarios` (menu, sem o RH), `rh-configuracao` (gestor sem a configuração) |
| RHA13–RHA22 | foto (`data:`), envio com progresso e cancelamento, download                             | `rh/Foto.tsx`, `rh/Envios.tsx`                  | `rh-funcionarios` (foto), `rh-ficha` (atestado e documento, 5 MB)                 |
| RHA23–RHA30 | lista com filtros no endereço, CPF mascarado, CSV, impressão                             | `rh/Funcionarios.tsx`, `rh/Impressao.tsx`       | `rh-funcionarios` (filtros, voltar, CPF colado, CSV), `rh-ficha` (impressão)      |
| RHA31–RHA38 | departamentos e cargos, inativo marcado e não oferecido                                  | `admin/rh/Configuracao.tsx`                     | `rh-configuracao` (cadastrar, editar, desativar, excluir)                         |
| RHA39–RHA56 | cadastro e edição (máscaras, CEP pelo servidor, conselho, ASO, "(inativo)")              | `rh/FormularioFuncionario.tsx`                  | `rh-funcionarios` (digitar e colar, CEP, XR23, XR1)                               |
| RHA57–RHA66 | ficha com abas (teclado e `#tabX`), histórico                                            | `rh/Ficha.tsx`                                  | `rh-ficha` (teclado, endereço, recarregar)                                        |
| RHA67–RHA72 | painel de acesso ao portal (sem a senha, XR6)                                            | `rh/Acesso.tsx`                                 | `rh-configuracao` (criar, redefinir, entrar com CPF + nascimento)                 |
| RHA73–RHA76 | atestados (CID só com `certificates.view`, XR4)                                          | `rh/Envios.tsx`, `rh/Ficha.tsx`                 | `rh-ficha` (gestor × visualizador, também na impressão)                           |
| RHA77–RHA89 | documentos, EPIs, salário, pontos, elogios, catálogo de treinamentos; rotas sem tela DR3 | `rh/Ficha.tsx`, `rh/Treinamentos.tsx`           | `rh-ficha` (salário, pontos, elogio), `rh-configuracao` (catálogo)                |
| RHA90–RHA96 | aba de acessos e reenvio com a palavra digitada                                          | `admin/rh/Configuracao.tsx`                     | `rh-configuracao` (reenvio, `@exclusivo`)                                         |
| RHA97–RHA99 | anonimizar (só desligado) e excluir, com confirmação                                     | `rh/Ficha.tsx`                                  | `rh-ficha` (confirmações, voltar para a ficha apagada)                            |
| RHA100–108  | sem tela (auditoria, cache, rotina, tradutor)                                            | —                                               | links traduzidos abrem as telas acima                                             |

**Conferido em todas as telas**: carregando, erro com "Tentar de novo" e
vazio; celular a 390 px sem rolagem lateral (o texto só para leitor de tela
num cabeçalho de tabela rolável alargava a página: a tabela rolável passou a
ser o bloco de contenção, `estilos/rh.css`); teclado e leitor de tela
(rótulos, abas ARIA, avisos `aria-live`); nenhum erro de console nem recusa
de CSP (o `vigiar` de todos os e2e); o service worker não guarda `/api` nem
downloads (como no resto do app). O CEP no e2e nunca sai da máquina
(`RH_CEP_URL` aponta para uma porta local fechada; o preenchimento é testado
com a resposta simulada no navegador).

**O que a etapa Web acrescentou à API** (só leitura para a tela, mesmas
permissões): e-mail na lista e nas linhas de acesso (o e-mail substituto vira
`null`); categoria e autor dos pontos, "de" dos elogios e autor do salário;
id, nome, e-mail e "é admin" da conta no acesso; `anonimizadoEm` na ficha;
data de emissão do vencimento; contagem de funcionários por cargo; e a hora
de geração (`geradoEm`) na impressão.

**Comparação com o PHP rodando** (mesmo banco, porta da etapa, capturas a
1280 px com `deviceScaleFactor` 1, lado a lado). Nesta máquina o CDN do
Bootstrap que o PHP usa está fora da rede, então o Playwright serve ao PHP o
Bootstrap e os ícones do `node_modules` (mesmas versões do CDN) — as duas
telas com a folha de estilo inteira. Lista, ficha, edição, novo,
treinamentos, departamentos, cargos, acessos e impressão ficam iguais: mesmos
campos, colunas, ordem, textos e tamanhos; a impressão difere só nas duas
linhas de horário (capturadas em segundos diferentes). Diferenças que
permanecem, todas registradas: CPF mascarado na lista (XR7), senha inicial
descrita e não mostrada (XR6), coluna "Login (CPF)" com "—" (XR25), a aba
Vacinas, "Novo Vencimento", o checklist e os itens de menu das partes (b) e
(c) ausentes (DR17), a barra superior do shell comum do app e a aba aberta
pelo `#tabX` (o PHP não abre).

Acertos que a comparação apontou e que esta etapa corrigiu:

- o título das abas da Administração (Departamentos, Cargos, Acessos): no PHP
  `.page-header h1` vence o `.h5` do Bootstrap pela especificidade — 1,4rem
  nos dois agora (era 1,25rem no app);
- a impressão é uma página solta como o `print.php`: sem o espaço da barra do
  portal no `<body>` (classe `rh-print-corpo`, a barra fica no topo), com a
  altura de linha, o negrito dos títulos, o `<small>` e a margem do `<p>` do
  navegador, não os do reboot do Bootstrap (`estilos/rh.css`); o e2e confere
  o `padding-top` 0 e a barra no topo;
- a linha "Conselho Regional" da impressão segue o `print.php`, que a mostra
  quando `$employee['regional_council']` é verdadeiro no PHP: o cadastro sem
  conselho (`NULL`, de antes do formulário gravar `'N/A'`) não mostra a
  linha, e o `'N/A'` gravado pelo formulário mostra. A API passou a mandar
  `''` (e não `'N/A'`) quando a coluna é `NULL`; a ficha continua escondendo
  os dois, como o `show.php`; o e2e de `rh-ficha` prova os dois casos.

**Defeitos do PHP achados nesta etapa**: nenhum novo além dos de §6 (PDR16
e PDR17 viraram XR23, XR24 e XR26 na tela).

**Junção com o branch principal (25/12/2026)**: o RH entra no menu pela
`sort_order` dos módulos (Documentos, Comunicação, RH, Manutenção), na barra
superior e em "Configuração dos módulos" da Administração; `layouts.spec.ts`
e `shell.spec.ts` conferem as listas inteiras. As três referências do
`aparencia-visual.spec.ts` (galeria clara e escura, tela de Aparência) foram
regravadas no projeto `exclusivos` com o item "RH" nos dois menus: só a
barra superior e o menu lateral mudaram, conferidos na tela; antes, o teste
passava pela tolerância (`maxDiffPixelRatio` 0,003) com o menu sem o RH.

## 16. Estado na publicação (etapa 6a — Deploy)

Etapa Deploy da parte (a), 24/12/2026. **Preparado, não ligado**: o executor
das rotinas continua `php` e o timer da `rh-rotina` é instalado desligado
como os outros (só `TAREFAS_NODE=1` liga). Caminhos relativos à raiz do
repositório; o runbook é o `deploy/vps/README.md`, §20 ("RH no servidor").

**Privilégios do banco** (`deploy/vps/mariadb/webapp-privilegios.txt`). As
17 tabelas `rh_*` da parte (a) e as das partes (b)/(c) que a anonimização e
a limpeza tocam têm linha própria, **por coluna**, com as operações que o
código faz. Método: os testes de integração e o diferencial da rotina foram
rodados com a captura do SQL do driver; cada tabela/coluna/operação
capturada virou GRANT e o percurso foi repetido com um usuário restrito só
com a lista. Origem `drizzle` para as da parte (a); `sql-opcional` para as
das partes (b)/(c) (concedidas só se a tabela existir). Nada do canal de
denúncias (`rh_complaint*` fora da lista inteira). `users` e
`permission_grants` não precisaram de coluna nova (§8, contas e
permissões). O `usuario-do-banco.test.ts` percorre, com o usuário restrito,
todas as rotas do RH (`test/apoio/rh-banco.ts`), a `rh-rotina` e as recusas
esperadas; o `privilegios-webapp` e o `implantacao` conferem a lista.

**Arquivos** (RHA13–RHA22):

| Raiz                               | Pastas                                                                                                              | Dono hoje                                             | Quem grava                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------- |
| privada `<STORAGE_DIR>/uploads/rh` | `documents`, `certificates`, `resumes`, `announcement_files`, `vaccines`, `complaints`                              | usuário do PHP, 0770 (`permissoes.sh`, `RH_PRIVADAS`) | o PHP; o Node a partir da etapa 11 |
| pública `<UPLOADS_DIR>/rh`         | `employees`, `photos`, `announcements`, `rewards` (servidas pelo Nginx, só imagens) e as privadas antigas (negadas) | usuário do PHP                                        | o PHP; o Node a partir da etapa 11 |

- `STORAGE_DIR` entrou no `webapp.env.modelo` e no `provisionar.sh` (que
  lembra a chave num `webapp.env` antigo).
- A unit da API ganhou `ReadWritePaths=-<STORAGE_DIR>/uploads/rh
-<UPLOADS_DIR>/rh` (`@@RH_ESCRITA@@`, `webapp_rh_escrita ... api`).
- Sem grupo dividido com o PHP (plano §4.5): até a etapa 11 o Node não grava
  nas pastas do RH. **No VPS de testes**, com o `/app` publicado: o envio de
  arquivo do RH (documento, atestado, certificado de treinamento, anexo de
  advertência, foto) falha — `gravarArquivoRh` devolve 422 (`erroAoMover`),
  mas o temporário do envio (`lerFormularioEmFluxo`, que cria a pasta e o
  arquivo de passagem na raiz) lança EACCES antes, e a resposta pode ser
  500; o download de arquivo privado dá 404. As telas sem arquivo
  funcionam.

**Rotina** `rh-rotina` (§3.3): timer `unificar-tarefa@rh-rotina.timer`
(`*-*-* *:05:00`, `RandomizedDelaySec=60s`, `Persistent=true`), executor
único e `GET_LOCK` do núcleo. O complemento
`unificar-tarefa@rh-rotina.service.d/rh.conf` dá `After=unificar-backup.service`
e só as três pastas de órfãos (`documents`, `certificates`, `resumes`) nas
duas raízes (`webapp_rh_escrita ... rotina`), nunca `complaints/` nem as
públicas. Falha de pasta (XR28): `PASTA_SEM_ACESSO` (pasta que existe e não
se lê — o caso de hoje, com as pastas do PHP) e `ORFAOS_NAO_APAGADOS`
(EROFS sem o complemento, ou dono errado), depois de tratar as linhas do
banco; a saída só leva contagens (`test/unidade/rh-limpeza-pastas.test.ts`).
O `smoke-test.sh --tarefas` espera o timer da `rh-rotina` e o registro
recente (3 h). Desde a junção com o branch principal (25/12/2026), o
`integracao/executor-unico.test.ts` (caso carga1-05) confere isso com o timer
e o `rh.conf` como o provisionar os escreve: reprova o registro de 4 h atrás
(prazo 180 min) e aprova o de 70 min, como para a `manutencao-rotina`; sem a
tarefa na linha de 180 min do `prazo_da_tarefa`, o teste falha.

**Nginx** (`deploy/vps/nginx/unificar-app.conf`): `location /app/api/rh/`
com 1 MB; 10 MB (`TETO_PEDIDO_RH`) só nas seis rotas multipart, com o 413
em JSON igual a `MENSAGENS_ENVIO_RH.pedidoGrande`; `proxy_read_timeout 300s`
no reenvio em massa (DR9). O `implantacao.test.ts` enumera as rotas do RH
para conferir a regra. O bloco do PHP (`unificar.conf`) já nega
`/uploads/rh/` fora das imagens públicas e `/storage/`; a etapa 11 ("Nginx
sem PHP") tem de manter isso.

**Rede da API**: a consulta de CEP (DR1) sai da API; a unit libera os
endereços do host do `RH_CEP_URL`, resolvidos no provisionamento
(`webapp_cep_rede`), ou as redes de `RH_CEP_REDES`.

**Smoke e ensaio**: `smoke-test.sh --app` confere as telas do RH, 401 sem
sessão (inclusive download e exportação), o 413 acima de 10 MB, 2 MB
chegando ao Node no envio da ficha e 1 MB no resto; a seção 4 nega as pastas
privadas antigas e a raiz privada. O `ensaio-local.sh tarefas` roda a
`rh-rotina` pela unit, com o usuário de banco de produção: executor `php`
não faz nada; `node` com as pastas do PHP trata as linhas e sai com 1; com
as pastas do Node e sem o `rh.conf`, EROFS e sai com 1; com o `rh.conf`,
apaga só os órfãos velhos; o `permissoes.sh` devolve as pastas ao PHP.

**Junção com outras frentes**: a etapa 7b (Manutenção) também acrescenta
`STORAGE_DIR` ao `webapp.env.modelo`/`provisionar.sh` e uma linha
`@@MANUTENCAO_ESCRITA@@` na unit; a junção com esta etapa dá conflito trivial
nessas linhas (manter as duas).

**Pendente para a etapa 11**: as duas raízes do RH para o Node no modo
"sem PHP" do `permissoes.sh`; a varredura da raiz pública legada pode sair
quando ela estiver vazia; manter as negações do Nginx.

## 17. Estado na integração (etapa 6a — Integrar)

### 17.1 Rodada limpa

`node_modules` e `dist` apagados, bancos recriados (`scripts/banco-local.php`),
`pnpm install --frozen-lockfile --offline`, `typecheck`, `lint`, `test`,
`e2e --workers=2` e `verificar:permkeys`, tudo por `pesado.sh`. Na primeira
rodada, um teste falhou: o do CEP (DR1) procurava `99999999` no log inteiro e
achou dentro de um `responseTime` (`24.54908599999999`) — falso alarme, sem
vazamento. Corrigido (XRI1, §17.7). Resultado da rodada final: §17.8.

### 17.2 Rotina no agendador: diferencial no banco do ambiente de testes

`test/diferencial/rh-rotina-semeado.test.ts`: o banco é semeado pelo
`scripts/ambiente-testes.php` e recebe bordas fictícias (notificações lidas e
não lidas de várias idades e módulos, marcas de vencimento, envios públicos
velhos e novos, arquivos referenciados, órfãos, na margem de 24 h, nomes "na
dúvida", `photos/` e `vaccines/`, nas duas raízes), com o e-mail ligado e a
entrega capturada (`sendmail_path` só do teste). Três cópias:

- **PHP × Node:** `cron.php --module=rh` numa cópia e `node dist/tarefas.js
rh-rotina` na outra. A limpeza (`R/cron/cleanup.php`) apaga e zera **as
  mesmas linhas, pelo id** (notificações 2, marcas de vencimento 3, envios
  públicos 2), remove os **mesmos arquivos** (12 órfãos; 6 na dúvida ficam;
  `photos/`, `vaccines/` e `.gitkeep` nunca) e escreve as mesmas linhas de
  contagem. O que só o PHP grava é o das partes (b) e (c), que o Node ainda
  não roda: 14 notificações (vencimentos e vacinas), 8 e-mails "Alerta de
  Vencimento", as marcas `notified_*` dos vencimentos e das doses e os pedidos
  de vacina abertos — o teste confere que são só esses (§12, o que a parte (b)
  tem de igualar). A `mail_queue` não muda em nenhum dos lados (o PHP envia
  direto).
- **Executor trocado no meio:** com `cron.executor = php`, o Node não grava
  nada; o cron do PHP limpa; trocado para `node`, a rotina do Node não acha o
  que apagar (zero em tudo), não manda e-mail e não cria notificação — nada em
  dobro. Com a trava (`GET_LOCK`) presa, sai "em andamento" sem limpar.
- O registro da rotina e a saída têm só contagens: nenhum nome, CPF, e-mail,
  nome de arquivo ou IP.

O agendador continua o da etapa Deploy (`unificar-tarefa@rh-rotina.timer`, aos
:05 de cada hora, §16).

### 17.3 Roteiro dos testadores no ambiente de testes

[`docs/roteiro-rh.md`](roteiro-rh.md): os casos de `docs/roteiro-de-testes/rh.md`
desta parte reescritos para o app, com os mesmos códigos (RH-03 a RH-13, RH-34,
RH-46, RH-47, RH-49) e dois novos da migração (RH-52, o documento da ficha só
abre com login e permissão; RH-53, a rotina disparada à mão). Executado passo a
passo por `apps/web/e2e-ambiente/rh.roteiro.ts` (configuração
`playwright.ambiente.config.ts`), só por HTTP, contra o build na porta da etapa,
no banco do ambiente de testes recém-zerado, com a rotina disparada pelo comando
de verdade (`AMBIENTE_COMANDO_ROTINA`). Resultado: §17.8.

### 17.4 Endereços antigos (tradutor)

Os padrões do RH (RHA108) estão em `enderecosAntigos.ts`, registrado no
`defineModule`, desde a etapa API, e não mudaram: as telas da parte (a) (lista,
ficha, cadastro, edição, impressão, treinamentos, configurações e acessos) vão
para a tela nova; as das partes (b) e (c) caem na entrada do módulo com
`exato: false`; as denúncias não são traduzidas (anonimato estrutural).
Teste: `test/diferencial/rh-tradutor.test.ts`.

> **Junção com o branch principal (25/12/2026).** O `action` dos endereços
> antigos do painel passa pelo `minusculasPhp` do núcleo, como o `strtolower`
> do PHP 8 em `admin_panel.php` (só A–Z): o sinal de Kelvin (U+212A) e o İ
> (U+0130) não viram "k" e "i" e caem no filtro, com os dois casos no
> `rh-tradutor` (com `toLowerCase()` de volta, os dois falham). Os outros
> `toLowerCase()` do RH ficam: o de `acessos.ts` (e-mail livre para a conta)
> e o de `rotasFuncionarios.ts` (e-mail substituto) são o par do
> `mb_strtolower` do PHP (`EmployeeAccess.php:678` e `:36`), que também baixa
> o que não é A–Z; o de `anonimizacao.ts` é a comparação da collation, não
> um `strtolower` do PHP.

### 17.5 Colunas lidas e gravadas

A §8 foi conferida contra o código no fim desta etapa: nada mudou (a etapa só
acrescentou testes, o cálculo dos bcrypt do reenvio dois de cada vez e o tempo
do Nginx da rota "criar acessos para todos"). Os GRANT por coluna de
`deploy/vps/mariadb/webapp-privilegios.txt` continuam os da etapa Deploy.

> **Correção (conferência final, §17.12).** O código e os GRANT não mudaram,
> mas a §8 já estava atrasada em relação aos dois: ainda era a lista do começo
> da especificação, com `DELETE` em tabelas onde o app nunca apaga (o perfil
> do RH, os vencimentos e a agenda), sem as colunas do `UPDATE` de cada tabela
> e sem as tabelas das partes (b) e (c) que a limpeza lê. A §8 foi reescrita
> numa tabela igual ao arquivo de privilégios, e o
> `porte-rh-superficie.test.ts` passou a conferir uma contra o outro.

### 17.6 Medições

`test/integracao/rh-medicoes.test.ts` (só com `MEDIR_RH=1`), numa cópia do banco
de testes: 10 000 funcionários fictícios (40 departamentos, 120 cargos, CPF no
padrão fictício), 800 com conta, um funcionário com 1 000 linhas de histórico e
300 documentos, atestados e treinamentos, 30 000 notificações velhas do RH,
5 000 envios públicos e 3 000 órfãos. App: `inject` no mesmo processo, tempo,
consultas por pedido e pico de memória de um pedido; PHP: `php -S` com os
limites da produção (256 MB, 120 s).

| Medição                       | App (p50 / p95) | Consultas | Pico (heap) | PHP (p50) | PHP pico |
| ----------------------------- | --------------- | --------- | ----------- | --------- | -------- |
| Lista, 1ª página              | 7 / 11 ms       | 5         | 0,6 MB      | 39 ms     | 0,7 MB   |
| Lista, última página (500ª)   | 6 / 10 ms       | 5         | 0,5 MB      | 62 ms     | 0,7 MB   |
| Busca por nome                | 31 / 39 ms      | 5         | 0,5 MB      | 59 ms     | 0,6 MB   |
| Busca por CPF                 | 37 / 46 ms      | 5         | 0,5 MB      | —         | —        |
| Status + departamento         | 4 / 8 ms        | 5         | 0,6 MB      | —         | —        |
| CSV, 10 000 linhas (1,1 MB)   | 70 / 95 ms      | 5         | 18 MB       | 104 ms    | 42 MB    |
| Ficha do funcionário pesado   | 14 / 17 ms      | 11        | 2,4 MB      | 54 ms     | 4,8 MB   |
| Impressão do pesado           | 20 / 23 ms      | 13        | 2,5 MB      | 26 ms     | 2,0 MB   |
| Acessos: visão geral (10 000) | 58 / 80 ms      | 3         | 18 MB       | 153 ms    | 48 MB    |
| Reenvio: prévia (todos)       | 12 / 14 ms      | 4         | 2 MB        | 37 ms     | 1,4 MB   |

- **Reenvio confirmado, 800 contas** (o teto da tela): em série, 188 s
  (235 ms por conta, o bcrypt de custo 12), perto dos 300 s que o Nginx dá a
  essa rota; a lista continuou respondendo no meio (p50 9 ms, máximo 80 ms: o
  bcrypt roda fora do laço de eventos). Corrigido (XRI2): dois de cada vez.
  Depois da correção: 106 s (132 ms por conta), com a lista respondendo no
  meio (p50 10 ms, máximo 57 ms).
- **Criar acessos para todos:** 247 ms por funcionário sem login (91 criados
  em 23 s). Com os 60 s do Nginx, mais de ~240 sem login davam 504 com o
  servidor ainda criando (o PHP, com 120 s de `max_execution_time`, pararia no
  meio por volta de 480). Corrigido (XRI3): 300 s nessa rota, como no reenvio
  (~1 200 funcionários por vez).
- **Rotina** (`dist/tarefas.js rh-rotina`): 30 000 notificações, 5 000 envios e
  3 000 órfãos em 1,0 s, pico de 171 MB do processo (a base do Node com o
  módulo carregado); o cron do PHP, o mesmo volume em 0,2 s.
- As respostas do app são menores que as páginas do PHP (a lista, 6 KB contra
  81 KB; a visão dos acessos, 1,5 MB de JSON contra 13 MB de HTML).

**CSV em fluxo (revisão 1, carga1-01, XR36).** `rh-revisao1.test.ts` com
2 000 funcionários e `RH_CSV_POR_PESSOA=1`, `RH_CSV_SIMULTANEOS=2`,
`RH_CSV_FILA=2`, `RH_CSV_ESPERA_MS=300`: 60 pedidos ao mesmo tempo, de 6
pessoas → 4 exportações completas, 16 recusas por pessoa (429) e 40 por
lotação (503), todas com `Retry-After: 5`, em 182 ms; o pico de memória do
processo subiu 14 MB. O CSV completo das 2 000 linhas sai inteiro.

### 17.7 Achados e correções desta etapa

- **XRI1 — teste do CEP instável.** `rh-rotas.test.ts` procurava os CEPs no log
  inteiro, inclusive nos números do pino (`responseTime`), e falhava de vez em
  quando sem vazamento. Agora tira `time`, `pid` e `responseTime` antes de
  procurar, com dois casos que provam o filtro.
- **XRI2 — reenvio de 800 contas perto do limite do Nginx.** Os bcrypt são
  calculados dois de cada vez (`emParalelo`, `HASHES_SIMULTANEOS = 2`: metade
  do pool de threads, o login dos outros continua sendo atendido). Teste:
  `test/unidade/rh-paralelo.test.ts`; medição antes e depois em §17.6.
- **XRI3 — "criar acessos para todos" com 60 s no Nginx.** Bloco próprio com
  300 s em `deploy/vps/nginx/unificar-app.conf`; teste em
  `implantacao.test.ts` (o bloco, o tempo e a rota que a API registra).
- **Roteiro (§17.3): nenhum defeito do app.** As falhas das primeiras
  execuções eram do próprio roteiro automatizado e foram corrigidas nele: nomes
  das pessoas do ambiente, respostas 4xx esperadas tratadas como erro no
  console, o link de **Permissões** clicado no lugar do de **Editar** (RH-13),
  o endereço da auditoria (`/admin/auditoria`) e a ordem dos casos — o RH-11
  volta a senha do Bruno para a padrão, então o roteiro (e o
  [`roteiro-rh.md`](roteiro-rh.md)) faz o Bruno trocar a senha de novo antes do
  RH-47.

### 17.8 Resultado final e estado dos requisitos

- **Rodada limpa final** (por `pesado.sh`, `node_modules` e `dist` apagados,
  bancos recriados): `install`, `typecheck`, `test` (shared 601, db 191,
  documentos 82, diagramas 12, API 2 329 passaram, 40 pulados — as medições,
  que só rodam com a variável própria, e os que pedem o que esta máquina não
  tem: PHP 8.4, outra variante do DOM, outro usuário do sistema),
  `e2e --workers=2` (336 passaram) e
  `verificar:permkeys` (8 módulos, 248 permissões, 4 painéis) verdes. O
  `lint` acusou só formatação do Prettier em três arquivos desta etapa;
  formatados, `pnpm lint` passou.
- **Roteiro** (§17.3): 17 de 17 casos passaram no banco do ambiente de testes
  recém-zerado, com a rotina disparada pelo comando de verdade; o log da API
  terminou sem nenhuma linha de aviso ou erro.
- O e2e da Aparência que falhou uma vez na primeira rodada (redirecionado para
  `/app/entrar` enquanto as medições rodavam na mesma máquina) passou na rodada
  final; não é do RH.

Estado dos requisitos: RHA1–RHA108 como em §14 (API) e §15 (web) — os da parte
(a) implementados e cobertos pelos testes de §7 e pelo roteiro (§17.3) — com
diferencial contra o PHP só os fluxos que §7.2 lista; os demais por integração
e e2e (a redação anterior dava todos por diferenciais; corrigida na revisão,
§17.9, fid1-02, e de novo na correção das correções, §17.11: a lista da §7.2
agora sai dos casos de `rh-fluxos` — o cargo ganhou caso, o salário passou
para os cobertos — e um teste de unidade a confere); os das
partes (b) e (c) pendentes, com o encaixe da §12. Mudaram nesta etapa só os de
acesso ao portal (RHA68–RHA73: o reenvio calcula os bcrypt dois de cada vez; a
rota "criar acessos para todos" tem 300 s no Nginx). Para a parte (b), o
diferencial de §17.2 já mostra o que o cron do PHP grava e envia (notificações,
e-mails de vencimento, marcas `notified_*`, pedidos de vacina) e que a rotina do
Node terá de igualar, com a entrega pela `mail_queue`.

### 17.9 Revisão, rodada 1

Achados confirmados da revisão adversarial (segurança, fidelidade, web e
carga/publicação), cada um com o teste de regressão que falha com o defeito
e passa com a correção. A prova foi feita reintroduzindo cada defeito: 20 de
20 mutantes do servidor derrubados por `test/integracao/rh-revisao1.test.ts`;
os diferenciais (`rh-funcoes`, `rh-fluxos`), o teste do comentário do Nginx
(`implantacao.test.ts`) e os dois e2e novos falharam com o código anterior e
passaram com a correção (os e2e, num build com o defeito de volta).

| Id                            | O que mudou                                                                                                                                                                                                                                                                                    | Teste                                                                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-01                       | DR19: vínculo pelo CPF e pela ficha só com "conta comum"; conta com permissões ou grupos só por quem tem `employee_access.manage`, com confirmação (a tela pergunta e repete com `confirmar: true`); redefinir a senha recusa conta com chave que quem age não tem (403) e não reativa a conta | `rh-revisao1` (seg1-01 A, A2, A3)                                                                                                      |
| seg1-02                       | XR29: `historicoSemCid` na ficha e na impressão para o CID que o PHP gravou; migração do D `webapp/packages/db/migracoes-do-d/001_…` (vai para `sql/migrations/node/` na etapa 11)                                                                                                             | `rh-revisao1` (seg1-02, ficha/impressão e migração idempotente); `rh-fluxos` (atestado do PHP lido no app)                             |
| seg1-03                       | XR30: anonimização zera telefone, foto (arquivo apagado depois do `COMMIT`, se ninguém mais o usa), cargo, setor, 2FA, senha, Moodle e origem da conta; a visão `webapp_users` ganhou `avatar`, `job_title`, `sector` (privilégios em `deploy/vps/mariadb`)                                    | `rh-revisao1` (seg1-03, inclusive a busca do atacante)                                                                                 |
| seg1-04                       | XR31: anonimizado não é editado (409) nem recebe senha, vínculo ou acesso                                                                                                                                                                                                                      | `rh-revisao1` (seg1-04)                                                                                                                |
| seg1-05, carga1-02, carga1-03 | XR32: criar para todos com `GET_LOCK`, falha por funcionário isolada (log só com o id), auditoria por conta depois do `COMMIT`, nome cortado em 150                                                                                                                                            | `rh-revisao1` (criar-todos: gatilho que derruba uma conta, nome de 176, trava ocupada → 409)                                           |
| seg1-06                       | DR16 corrigida, XR33: login igual ao CPF mascarado; mascarar tudo oferecido ao dono                                                                                                                                                                                                            | `rh-revisao1` (seg1-06)                                                                                                                |
| fid1-01                       | `CampoEmail` usa `emailValidoPhp` (o `FILTER_VALIDATE_EMAIL` do PHP; o app gravava vazio o `a&b@…`); `packages/shared/src/emailPhp.ts`                                                                                                                                                         | `rh-funcoes` (lote de caracteres raros); `rh-fluxos` (cadastro e edição com `a&b@…`/`o'brien@…`)                                       |
| fid1-02                       | §7.2 corrigida: o que tem e o que não tem diferencial; casos de edição e de e-mail acrescentados ao `rh-fluxos`. _A redação ainda errava (o cargo dado como coberto sem caso, o salário dado como sem diferencial): refeita a partir dos casos na correção das correções, §17.11_              | `rh-fluxos`; `unidade/porte-rh-diferenciais` (§17.11)                                                                                  |
| fid1-03                       | XR34 (PDR21): `likeContendo` escapa `\`, `%` e `_`                                                                                                                                                                                                                                             | `rh-revisao1` (fid1-03)                                                                                                                |
| fid1-04                       | Situação e contrato desconhecidos filtram como o PHP (`= ?` com o valor cru: nenhuma linha; CSV só com o cabeçalho)                                                                                                                                                                            | `rh-revisao1` (fid1-04)                                                                                                                |
| web1-01                       | Gravar e sair da tela: o pedido continua, a tela não puxa a pessoa de volta e o resultado vira aviso onde ela está (`useAindaNaTela`, em `FormularioFuncionario`, departamento, cargo e reenvio)                                                                                               | e2e `rh-revisao1.spec.ts`                                                                                                              |
| web1-02                       | Quadro do salário atual na superfície da paleta (`.rh-salario-atual`, era `bg-body-tertiary`: 1,17:1 no escuro)                                                                                                                                                                                | e2e `aparencia-rh.spec.ts` (3 modos)                                                                                                   |
| web1-03                       | `rh.css`: cabeçalho de tabela e rótulos pela camada de contraste, selos e pílula marcada com o texto pela luminância da cor, `text-primary` puxado para o texto do fundo, `.st-proximo` da impressão com texto escuro (era 2,57:1)                                                             | e2e `aparencia-rh.spec.ts` (lista, ficha, impressão, treinamentos, abas da Administração, reenvio; claro, escuro, "seguir o aparelho") |
| web1-04                       | XR35: a prévia do reenvio devolve `{funcionarioId, nome, propriaConta}`                                                                                                                                                                                                                        | `rh-revisao1` (web1-04)                                                                                                                |
| carga1-01                     | XR36: CSV em fluxo com `RH_CSV_POR_PESSOA`, `RH_CSV_SIMULTANEOS`, `RH_CSV_FILA`, `RH_CSV_ESPERA_MS` (no `webapp.env.modelo` e no `.env.example`); medição em §17.6                                                                                                                             | `rh-revisao1` (carga1-01); `implantacao.test.ts` (variáveis no modelo)                                                                 |
| carga1-04                     | XR37: situação `falha` no núcleo das tarefas (código 1); a rotina do RH a usa                                                                                                                                                                                                                  | `nucleo-tarefas`; `rh-rotina` (varredura suspensa → código 1)                                                                          |
| carga1-05                     | DR20: comando `dist/rh-senhas-reenviar.js` e o texto da tela e da recusa apontando para ele                                                                                                                                                                                                    | `rh-revisao1` (carga1-05: opção inválida 2, prévia 0, `--aplicar`, sessões, auditoria sem dado pessoal)                                |
| carga1-06                     | Comentário do Nginx: o reenvio redefine dentro do pedido e não envia nem enfileira e-mail                                                                                                                                                                                                      | `implantacao.test.ts` (carga1-06)                                                                                                      |

**Núcleo tocado:** `nucleo/email/enderecos.ts` (reexporta `emailValidoPhp`),
`nucleo/contas.ts` (colunas da conta zeradas na anonimização),
`nucleo/tarefas/tipos.ts` e `nucleo/tarefas/executor.ts` (situação `falha`).

**Estado final dos requisitos afetados:** RHA24 (busca literal, XR34), RHA25
(filtro desconhecido como o PHP), RHA27–RHA29 (CSV em fluxo com tetos,
XR36), RHA30 e RHA57 (sem o CID antigo, XR29), RHA44 (e-mail como o PHP),
RHA70–RHA72 (DR19), RHA92 (XR32), RHA93 (XR35), RHA97 (XR30, XR31) e
RHA107 (XR37) — implementados e cobertos pelos testes acima. Os demais
continuam como em §17.8.

**Defeitos do PHP registrados nesta rodada:** extensão do PDR1, PDR20,
PDR21 e PDR22 (§6). Nenhum foi corrigido no PHP: por decisão do dono de
24/12/2026 ([`migracao-total.md`](migracao-total.md#2-princípios)), ficam
no PHP até a virada.

### 17.10 Revisão, rodada 2

Achados confirmados da segunda revisão adversarial (17: seg2-01..04,
fid2-01..03, fid2-05, fid2-06, web2-01..05, carga2-01 e carga2-02), cada um
com o teste de regressão que falha com o defeito e passa com a correção. A
prova foi feita reintroduzindo cada defeito: 19 mutantes do servidor
derrubados por `test/integracao/rh-revisao2.test.ts` (5 da corrida de
seg2-01 — edição; acesso, redefinir e vincular; "criar para todos" com a linha
velha; "criar para todos" sem reconferir; anonimização —, 3 de seg2-02, 1 de
seg2-03/fid2-05, 1 de seg2-04, 1 de fid2-01, 1 de fid2-02, 2 de fid2-03, 4 de
carga2-01 — página, corte no SQL, impressão, teto do motivo — e 1 de
carga2-02); os diferenciais novos de `rh-fluxos` (fid2-01 e fid2-02, contra o
PHP de verdade) e o `rh-tradutor` (fid2-06) também falharam com o defeito. Na
web, um build com os oito defeitos de volta derrubou os oito e2e de
`e2e/rh-revisao2.spec.ts`, cada um na asserção do seu achado, e um segundo
build sem o aviso de corte da impressão derrubou o XR39 na impressão. O
`lint` da rodada final achou a aba Atestados sem o "Mostrar mais" (a variável
ficava sem uso); corrigida, e o XR39 passou a cobrir também essa aba — falhou
no build anterior à correção e passa depois.

| Id               | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Teste                                                                                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg2-01          | Corrida com a anonimização: a edição, criar acesso (ficha e configuração), redefinir a senha (ficha e configuração), vincular, "criar para todos" (uma transação por funcionário) e a própria anonimização leem a linha do funcionário com `SELECT … FOR UPDATE` dentro da transação e reconferem ali `anonymized_at` e a situação (`travarFuncionario`, `naTransacaoDoFuncionario`); o `UPDATE` da edição ainda tem `AND anonymized_at IS NULL`                 | `rh-revisao2` (seg2-01: outra conexão segura a linha, a anonimização entra no meio; 409/422/404, nenhuma senha, vínculo ou histórico gravado)                           |
| seg2-02          | XR9/PDR23: a anonimização tira dos títulos livres de `rh_expirations`, `rh_schedules` e `rh_training_records` o nome (inteiro e as partes de duas letras ou mais, fora os conectores, sem diferenciar caixa e acento, inclusive os nomes antigos que o histórico guardou) e o CPF (com e sem pontuação), no lugar fica `[anonimizado]`; o usuário do banco do Node ganhou `UPDATE(title)` em `rh_training_records` (`deploy/vps/mariadb/webapp-privilegios.txt`) | `rh-revisao2` (seg2-02, atacante); `usuario-do-banco` (percurso com SÓ os GRANT de produção, título de treinamento com o nome)                                          |
| seg2-03, fid2-05 | XR31/PDR24: todas as rotas que gravam na ficha (documento e EPI, atestado, salário, pontos, elogio, conclusão de treinamento, advertência, dependente) recusam o anonimizado com 409, na transação com a linha travada (`gravarNaFicha`); o atestado não muda a situação; a ficha não mostra os botões                                                                                                                                                           | `rh-revisao2` (as nove rotas: 409, contagens iguais, situação continua "desligado"); e2e `rh-revisao2.spec.ts` (XR31)                                                   |
| seg2-04          | XR21/PDR27: a foto tem de ser JPEG ou PNG de verdade, com a extensão do mesmo tipo e decodificável; senão 422 "Tipo de arquivo não permitido" — **núcleo** `nucleo/arquivos/perfis.ts` (`PERFIL_RH.validar` com `soImagens`), usado por `OPCOES_FOTO`                                                                                                                                                                                                            | `rh-revisao2` (seg2-04: PDF como `.png`, PNG como `.jpg`, PDF como `.jpeg` → 422; PNG de verdade → 200 e a rota da foto serve)                                          |
| fid2-01          | XR11: no CSV, o `-` que marca cargo e departamento vazios sai `-` (como o PHP); só os valores do banco são neutralizados                                                                                                                                                                                                                                                                                                                                         | `rh-revisao2` (fid2-01, unidade e download); diferencial `rh-fluxos` (linha do CSV do PHP igual à do app)                                                               |
| fid2-02          | RHA24: a busca "0" não filtra (o `if ($search)` do PHP ignora "0")                                                                                                                                                                                                                                                                                                                                                                                               | `rh-revisao2` (fid2-02, com uma linha sem "0" no nome, CPF e e-mail); diferencial `rh-fluxos` (contagem do PHP com e sem `search=0` = a do app)                         |
| fid2-03          | XR38/PDR28: nascimento com data zero vale como "sem nascimento válido": senha = CPF; os avisos (`acessoCriado`, `senhaRedefinida`) e os textos da tela dizem a regra que valeu; o CSV mostra `00/00/0000`                                                                                                                                                                                                                                                        | `rh-revisao2` (fid2-03: unidades e a data zero gravada com `sql_mode` vazio)                                                                                            |
| fid2-06          | Tradutor: o endereço antigo de cadastro do painel vai para `/novo` e o de edição com id para `/:id/editar` (`cadastroDoPainel`)                                                                                                                                                                                                                                                                                                                                  | `rh-tradutor`                                                                                                                                                           |
| web2-01          | Reenvio: a palavra digitada vale para um escopo e uma contagem; trocar de escopo (ou a prévia mudar) esvazia o campo; os links de escopo ficam desativados enquanto o pedido corre                                                                                                                                                                                                                                                                               | e2e `rh-revisao2.spec.ts` (web2-01)                                                                                                                                     |
| web2-02          | Ficha: todos os painéis das abas ficam no documento (os de fora com `hidden`): o `aria-controls` aponta para um painel que existe e o que se digitou numa aba continua lá ao voltar                                                                                                                                                                                                                                                                              | e2e `rh-revisao2.spec.ts` (web2-02)                                                                                                                                     |
| web2-03          | Reenvio e "criar para todos" mostram o trabalho: texto no botão ("Redefinindo N conta(s)…", "Criando N acesso(s)…"), `aria-busy`, campo só leitura e aviso `role="status"` pedindo para não fechar a página                                                                                                                                                                                                                                                      | e2e `rh-revisao2.spec.ts` (os dois web2-03, com a resposta do servidor segurada e simulada)                                                                             |
| web2-04          | "Excluir Funcionário": uma marca (`useRef`) barra o segundo clique antes do próximo desenho; o botão fica desativado e `aria-busy` enquanto o pedido corre. _Depois do DELETE a ficha ainda na tela pedia de novo as contas livres do funcionário apagado (404): o cache sai com a ficha, na correção das correções, §17.11_                                                                                                                                     | e2e `rh-revisao2.spec.ts` (duplo clique → um DELETE; nenhum GET do funcionário apagado depois dele)                                                                     |
| web2-05          | Impressão: células com `overflow-wrap: anywhere` (e-mail ou texto sem espaço quebra dentro da célula). _O parágrafo das Observações ainda passava da folha: a regra foi para a folha inteira na correção das correções, §17.11_                                                                                                                                                                                                                                  | e2e `rh-revisao2.spec.ts` (390 px, e-mail de 70 caracteres, tela e `print`)                                                                                             |
| carga2-01        | XR39/PDR26: ficha em páginas de 100 por aba com totais e "Mostrar mais"; textos cortados em 2 000 no SQL (`LEFT`) com "…"; impressão com até 500 por seção e aviso; teto de 2 000 no motivo dos pontos                                                                                                                                                                                                                                                           | `rh-revisao2` (carga2-01: 250 pontos de 60 000 caracteres e 520 documentos; resposta < 1,5 MB; espião no pool: nada acima de 2 001 caracteres sai do banco); e2e (XR39) |
| carga2-02        | XR40/PDR25: o reenvio grava exatamente o plano conferido; hashes antes da transação (com CPF e nascimento); qualquer diferença dentro dela desfaz tudo com 409 "A lista de contas mudou…"                                                                                                                                                                                                                                                                        | `rh-revisao2` (carga2-02: conta que entra, troca e sem mudança; um bcrypt por conta do plano, nenhum na transação)                                                      |

**Achado na rodada final (privilégio do seg2-02):** o `usuario-do-banco`
(o percurso inteiro do RH com SÓ os GRANT de `webapp-privilegios.txt`)
falhou com 500 na anonimização: a limpeza dos títulos reescreve
`rh_training_records.title`, e a lista só dava `UPDATE(notes,
certificate_path)`. Em produção, anonimizar quem tivesse um treinamento com
parte do nome no título daria erro. A linha ganhou `UPDATE(title, …)` (com
comentário) e o percurso (`test/apoio/rh-banco.ts`) passou a lançar um
treinamento com o nome no título e a conferir que ele sai `[anonimizado]`;
com a linha antiga o teste falha (500), com a nova passa. O `deploy/vps` foi
tocado só nessa linha: o ensaio subiu (`subir`), mas o subcomando `webapp`
não roda a partir desta cópia de trabalho (o usuário `deploy` do ensaio não
atravessa a pasta-mãe, 700) e a permissão dela não foi mudada; no lugar, o
GRANT foi montado pela própria `webapp_sql_privilegios` (`lib/webapp.sh`) e
sai `UPDATE (title, notes, certificate_path)`.

**Isolamento de teste (achado na rodada final):** o
`php-documentos-vencimento-titulo-longo` (U6) falhava quando o banco de teste
já tinha passado pelo e2e do RH: o vencimento semeado pelo e2e (hoje + 20
dias) perdia a marca no `cleanup.php` da primeira rodada e era avisado na
segunda. O teste agora põe os vencimentos da cópia no passado, além de
marcados (falhava com a semente do e2e, passa agora). Não é defeito do app.

**Rodada:** `typecheck` verde; `lint` verde depois de formatar cinco arquivos
(prettier); `test` — na primeira passada, 2 366 passaram e 9 falharam: o
privilégio e o isolamento acima (corrigidos) e os 7 do `medir-documentos`,
que recusa por desenho um banco cujo nome não tem segmento de teste
(`unificar_rh6a_fix2`). A suíte inteira foi repetida, depois das correções,
numa cópia chamada `unificar_rh6a_teste` (feita depois do e2e): 2 374
passaram, inclusive os três arquivos que tinham falhado, e 1 falhou — o
`aparencia-gravacao` contou as linhas de auditoria que o e2e da Aparência
deixou no banco (usuário 1); sem elas, os 31 passam (sujeira do banco de
teste, não do código; na ordem da rodada limpa, `test` antes do `e2e`, não
aparece). `e2e --workers=2`: 349 passaram; `verificar:permkeys` verde;
`php tests/caracterizacao/verificar.php`: os 7 alvos idênticos ao golden
(346 divergências aprovadas em `excecoes.json`).

**Núcleo tocado:** `apps/api/src/nucleo/arquivos/perfis.ts` (`PERFIL_RH`
ganhou a opção `soImagens`: tipo detectado entre as imagens, extensão do mesmo
tipo e imagem decodificável). Os outros módulos não passam a opção e não
mudam.

**Medição (carga2-01):** com 250 pontos de motivo de 60 000 caracteres e 520
documentos na mesma pessoa, cada ficha responde com menos de 1,5 MB e 8 fichas
abertas ao mesmo tempo responderam em 144 ms nesta máquina (antes, cada
resposta trazia os 15 MB dos motivos). Não há trava por processo para a ficha:
o pior caso agora é o teto de 100 linhas por aba vezes 2 000 caracteres.

**Estado final dos requisitos afetados:** RHA6 (endereços antigos de cadastro
e edição, fid2-06), RHA24 (busca "0" como o PHP), RHA27–RHA29 (CSV: marcador
`-` e data zero como o PHP, XR11, XR38), RHA30 (impressão com teto por seção,
aviso e quebra de palavra, XR39, web2-05), RHA47 (foto só imagem de verdade,
XR21), RHA53–RHA54 (edição travada e reconferida, seg2-01), RHA57–RHA64
(ficha em páginas com totais e "Mostrar mais", XR39; painéis das abas,
web2-02), RHA69 (data zero = sem nascimento, XR38), RHA71–RHA73 e
RHA74–RHA88 (nada gravado na ficha do anonimizado, XR31), RHA81 (teto do
motivo), RHA92 (criar para todos reconfere cada funcionário), RHA94 (reenvio
exato, XR40; confirmação por escopo e progresso, web2-01, web2-03), RHA97–RHA98
(anonimização reconferida na transação e títulos livres limpos, XR9) —
implementados e cobertos pelos testes acima. Os demais continuam como em
§17.8 e §17.9.

**Divergências novas:** XR38, XR39 e XR40; XR9, XR11, XR21 e XR31
estendidas (§5).

**Defeitos do PHP registrados nesta rodada:** PDR23–PDR28 (§6). Nenhum é
urgente a ponto de parar a frente (dois são de LGPD — PDR23 e PDR24 — e
dependem de um anonimizado receber dado novo ou ter título livre com o nome);
nenhum foi corrigido no PHP: por decisão do dono de 24/12/2026
([`migracao-total.md`](migracao-total.md#2-princípios)), ficam no PHP até
a virada.

### 17.11 Revisão: correção das correções

Uma verificação independente das correções das rodadas 1 e 2 achou duas que
resolviam pela metade. As duas foram refeitas, cada uma com o teste que falha
com o defeito e passa com a correção; a prova foi feita reintroduzindo o
defeito (e, no web2-05, também um mutante vizinho).

| Id      | O que estava errado                                                                                                                                                                                                                                                                                                                                               | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                               | Teste e prova                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| web2-05 | A correção da revisão 2 pôs `overflow-wrap: anywhere` só em `td` e `th` da impressão. O parágrafo das Observações (`<p class="rh-texto-livre">`, só `white-space: pre-line`) com uma sequência longa sem espaço (URL, hash, código colado) ainda passava da folha, e a 390 px a página inteira rolava para o lado. O e2e só testava e-mail longo dentro de célula | `overflow-wrap: anywhere` em `.rh-impressao .sheet` (herdado por tudo na folha: células, parágrafos, títulos, o nome da instituição); a regra de `td`/`th` saiu (redundante). `rh.css`, `Impressao.tsx` (comentário)                                                                                                                                                                                                      | e2e `rh-revisao2.spec.ts` "web2-05": funcionário com e-mail de 70 e Observações de 181 caracteres sem espaço, 390 × 844, tela e `print`: `scrollWidth` da página ≤ largura visível e nenhum bloco da folha (`td`, `th`, `p`, `h1`, `h2`, `section`, `div`) com conteúdo mais largo que ele. Com a correção antiga (só nas células) falha: página com 1 163 px. Mutante `overflow-wrap: break-word` na folha (não entra na largura mínima das colunas): falha, página com 481 px. Com a correção, passa                                                                                                        |
| fid1-02 | A §7.2 corrigida na revisão 1 ainda errava nos dois sentidos: dava o cargo por coberto por diferencial (não havia caso nenhum de cargo em `rh-fluxos`) e punha o salário entre os sem diferencial (o caso "salário" existe desde a etapa Integrar). A §17.8 remetia a ela                                                                                         | `rh-fluxos` ganhou o caso "cargo: criar e editar" (PHP `positions&action=store`/`update` × `POST`/`PUT /config/cargos`: a linha de `rh_job_positions`, a auditoria e o aviso; editado sem departamento e desmarcado). A §7.2 virou duas tabelas: os fluxos com diferencial, um por caso (`it`) do arquivo, e os sem diferencial com onde estão cobertos. §17.8, §14 (RHA31–RHA38) e a linha do fid1-02 em §17.9 acertadas | `test/unidade/porte-rh-diferenciais.test.ts` lê a §7.2 e o `rh-fluxos`: cada caso da tabela existe, cada caso do arquivo está na tabela e nenhum fluxo "sem diferencial" aparece no título de um caso. Com a §7.2 da revisão 2: falha (sem as tabelas; casos fora da lista). Com o salário passado para "sem diferencial": falha (o caso "salário" fora da tabela e o termo achado). Com a tabela nova e o `rh-fluxos` sem o caso de cargo: falha (caso da tabela inexistente). O caso de cargo, contra o PHP 8.4: 10 de 10 em `rh-fluxos`; com o app gravando `active = 1` na edição (mutante), o caso falha |

**Achado na rodada completa desta correção (web2-04).** Com a máquina cheia
(dois processos do e2e e o resto da rodada), o e2e "web2-04" falhou uma vez:
o console registrou `404` em `GET /app/api/rh/funcionarios/{id}/acesso/contas-livres`
logo depois do DELETE. A causa estava na própria exclusão da ficha
(`Ficha.tsx`): ao receber a resposta, ela tirava do cache as consultas da ficha
(`removeQueries`) e invalidava a lista (`invalidateQueries` de
`['rh', 'funcionarios']`, prefixo também das chaves da ficha) com a ficha e o
painel de acesso ainda montados, e o `setExcluindo(false)` do `finally` fazia
mais um desenho antes de a navegação terminar. Nesse desenho o painel refazia
a consulta das contas livres (já sem cache) de um funcionário que não existia
mais. Sozinho e com o processador livre o teste passava (10 de 10): por isso
escapou da revisão 2.

| O que mudou                                                                                                                                                                                                                                                                                                                                                                                     | Teste e prova                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Depois do DELETE a ficha só marca que o funcionário foi apagado e navega para a lista: nada de estado nem de cache enquanto ela está na tela (o botão fica desligado até sair). Um efeito da ficha, ao desmontar, tira do cache a ficha e as opções do formulário daquele funcionário e marca a lista como velha, que se refaz ao abrir. Se o DELETE falha, a marca e o botão voltam como antes | e2e `rh-revisao2.spec.ts` "web2-04" agora também anota todo `GET` de `/app/api/rh/funcionarios/{id}` (e abaixo) feito depois da resposta do DELETE e exige nenhum, com o processador do navegador 20 vezes mais lento (`Emulation.setCPUThrottlingRate`) até a lista aparecer. Com o código anterior: 5 de 5 falham (`…/acesso/contas-livres`). Com a correção: 10 de 10 passam. O `rh-ficha.spec.ts` (lista sem o apagado; voltar mostra "não encontrado") continua passando |

**Rodada completa (depois das três correções).** `pnpm typecheck` e
`pnpm lint`: sem erro. `pnpm test` num banco recriado: 601 (shared), 191 (db),
82 (documentos), 12 (diagramas) e 2 380 da API passam (162 arquivos; 40 casos e
6 arquivos pulados de propósito, como antes). `pnpm e2e --workers=2` num banco
recriado: 348 passam e 1 falha fora do RH — o DOC-03 de Documentos esperava
"Vencido há 9 dias" e viu "há 10": a semeadura (`e2e/preparar.ts`) calcula
"nove dias atrás" pela data de São Paulo no começo da rodada, e a rodada passou
da meia-noite de São Paulo antes de chegar ao caso. Repetido com o banco
semeado de novo, o arquivo passa inteiro (7 de 7); é do arnês de Documentos
parte 1, fica registrado e não foi mexido aqui. Na rodada anterior desta mesma
correção, sem a correção do web2-04, os 7 casos do projeto `modulo-desligado`
nem rodaram (dependem do `rh`); nesta rodaram e passaram. `verificar:permkeys`:
sem erro. `tests/caracterizacao/verificar.php` (banco próprio): os 7 alvos
idênticos ao golden. O `implantacao.test.ts` precisa de um `TMPDIR` que outro
usuário do sistema consiga atravessar (roda o Node como `daemon`): com um
diretório temporário privado ele falha por permissão, com o padrão passa.

**Estado final dos requisitos afetados:** RHA30 (impressão: nenhum texto sem
espaço passa da folha, web2-05) e RHA31–RHA38 (cargo com diferencial de
criação e edição contra o PHP) — implementados e cobertos pelos testes acima.
A exclusão do funcionário pela ficha (web2-04) não pede mais nada do apagado.
Os demais continuam como em §17.8, §17.9 e §17.10. Nenhuma divergência nova e
nenhum defeito do PHP novo.

### 17.12 Conferência final

A última etapa da parte (a) comparou de novo o PHP do módulo (telas, rotas,
botões, campos, mensagens, permissões, casos de erro, rotina, e-mails,
notificações e exportações) com os requisitos RHA1–RHA108, o código novo, os
testes e os documentos, perguntando "o que está faltando?". A parte (a) não
manda e-mail nem notificação no PHP (os controllers da parte não chamam nem o
envio nem o sino; a rotina só apaga as notificações do módulo, RHA102); o
resto estava coberto. O que faltava, e o que foi feito:

| Lacuna                                                                                                                                                                                                                                                                                                                                                                                    | O que mudou                                                                                                                                                                                                                                                          | Teste e prova                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| O download dos arquivos do RH (`GET /rh/arquivos/:tipo/:id`, RHA16 e RHA19–RHA22) não tinha teste de integração da rota de verdade: os dois formatos de token, a raiz pública antiga, os 404 sem caminho de disco, a porta de cada tipo e a auditoria só no sucesso estavam provados só em partes (serviço de arquivos do núcleo, tradutor). A §7.6 prometia o download dos dois formatos | Nenhuma mudança de código: o teste novo passou de primeira                                                                                                                                                                                                           | `test/integracao/rh-download.test.ts` (6 casos): token `storage/uploads/...` na raiz privada e na pública antiga; token `uploads/...` antigo (servido da pública, 404 se só existir na privada); sem caminho, arquivo sumido, `..` e pasta das denúncias → 404 sem auditoria; id e tipo inválidos → 400; sem sessão 401; quem só vê a ficha 403 nos dois tipos; a porta de um tipo não abre o outro. Mutante (atestado com a porta `employees.view`): 2 casos falham |
| A tabela de rotas da §3.1 estava atrasada: faltavam quatro rotas (`GET /config/departamentos/:id`, `GET /config/cargos/:id`, `GET /funcionarios/:id/resumo` e `GET /funcionarios/:id/registros/:aba`) e várias portas não diziam se as chaves eram "todas" ou "qualquer uma"                                                                                                              | §3.1 reescrita com uma rota por linha (53) e a coluna "Porta" igual ao `config.perm` de cada rota; as conferências feitas dentro da ação ficam entre parênteses                                                                                                      | `test/unidade/porte-rh-superficie.test.ts` monta o módulo, lista as rotas registradas e confere: cada linha é uma rota e cada rota tem a sua linha; cada chave do `config.perm` está na porta, com "+" para "todas" e "ou" para "qualquer uma"; toda chave citada existe no catálogo do RH. Com a §3.1 anterior: 2 de 3 casos falham                                                                                                                                 |
| A §8 (colunas lidas e gravadas) era a do começo da especificação: `DELETE` onde o app nunca apaga, sem as colunas do `UPDATE` e sem as tabelas das partes (b) e (c) que a limpeza lê; a §17.5 dizia que nada tinha mudado                                                                                                                                                                 | §8 reescrita numa tabela igual a `deploy/vps/mariadb/webapp-privilegios.txt` (operações e colunas do `UPDATE` de cada tabela `rh_*`); nota de correção na §17.5                                                                                                      | O mesmo `porte-rh-superficie.test.ts`, dois casos novos: as mesmas tabelas `rh_*` e as mesmas operações nos dois lados; onde a §8 lista as colunas do `UPDATE`, são as do arquivo. Com a §8 anterior: os 2 falham                                                                                                                                                                                                                                                    |
| Documentação: a §3.5 apontava uma pasta da web que não existe (`apps/web/src/modulos/rh/`); a XR29 citava o PDR2 (redirecionamento) no lugar do PDR12 (CID); o sumário parava na §16; a §12 não registrava onde o PHP perde o departamento inativo na vaga, no comunicado e na pesquisa, nem o que o log do cron de vencimentos escreve; a §13 não juntava as decisões a confirmar        | §3.5, XR29, sumário, §7.4, §7.6, §12 (com `arquivo:linha` do PHP) e §13 (lista completa das DR) corrigidos; `arquitetura.md` (RH com telas, testes novos), `README.md` (comando `rh-senhas-reenviar`) e `migracao-total.md` (estado da etapa 6a e a medida em §11.7) | `test/unidade/docs-ancoras.test.ts` (âncoras e caminhos citados) e o `porte-rh-superficie.test.ts`                                                                                                                                                                                                                                                                                                                                                                   |

Nenhum requisito mudou de estado, nenhuma divergência nova e nenhum defeito do
PHP novo.

**Rodada limpa final (25/12/2026, 03:44 → 04:25 UTC).** Numa cópia limpa do
ramo no commit das correções acima (clone novo, `config/config.php` copiado,
sem `node_modules` nem `dist`, bancos de teste recriados), cada passo pesado
pela fila do `pesado.sh`: `pnpm install --frozen-lockfile --offline`,
`pnpm typecheck` e `pnpm lint` passaram; `pnpm test` passou inteiro (db 191,
shared 601, diagramas 12, documentos 82 e API 2 391 — as 2 380 da rodada
anterior mais as 11 dos dois testes novos; 40 ficam pulados, como nas
rodadas anteriores: os 6 arquivos de medição, que só rodam quando se pede
medição, e casos de diferenciais de Documentos e Manutenção que só rodam
quando o PHP 8.4 é indicado); `pnpm e2e --workers=2` passou com 349 de 349 em 18 min (a falha
do DOC-03 perto da meia-noite, fora do RH, não se repetiu);
`pnpm verificar:permkeys` confere o catálogo com os `module.php` (8 módulos,
248 permissões, 4 painéis). Os cinco diferenciais do RH no PHP 8.4 passaram
(63 testes), o `tests/caracterizacao/verificar.php` no PHP 8.3 deu os 7 alvos
idênticos ao golden e o `tests/ambiente/testar.php` deu 199 ok e nenhuma
falha. Esta etapa não mexeu em `deploy/vps/`, então o ensaio, o `bash -n` e o
`shellcheck` não foram refeitos; o que as etapas anteriores mudaram lá
(publicação, integração e as duas revisões: §16, §17.7, §17.9 e §17.10)
continua conferido pelo `implantacao.test.ts`, pelo `usuario-do-banco.test.ts`
e pelo `operador-do-banco.test.ts`, que rodaram no `pnpm test` acima.

Na conferência do `git status --ignored`, nada sensível está fora do
`.gitignore` (segredos, `node_modules`, `dist`, `test-results`, relatório do
Playwright e os envios de teste, que ficam fora da árvore). Faltavam duas
entradas: o `dump.rdb` (o Redis o grava na pasta onde é iniciado) e o
`blob-report/` do Playwright; as duas entraram no `webapp/.gitignore`. O
`.gitignore` da raiz, fora do que esta frente edita, ainda não cobre um
`dump.rdb` na raiz do repositório.

## 18. Velocidade do porte

Números da parte (a) inteira, para comparar com as etapas já medidas
([`porte-administracao.md`](porte-administracao.md#21-velocidade-do-porte),
§21; [`porte-nucleo.md`](porte-nucleo.md), §20; Documentos parte 1 e o
piloto) e conferir a estimativa do plano
([`migracao-total.md`](migracao-total.md), §5 e §11). Mesmo critério dos
portes anteriores: linhas totais e "de código" (sem linha em branco nem linha
só de comentário). Contados no fechamento (25/12/2026) com scripts de
rascunho que não ficam no repositório.

### 18.1 O que foi portado (PHP)

Os arquivos da §1.1, inteiros, e o trecho usado do `ExpirationController`:

| Parte                                         | Arquivos                                                                                                                                                                                                                                                                    |    Linhas | De código |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------: | --------: |
| Roteador, catálogo, abas, configuração e cron | `R/index.php`, `R/module.php`, `R/admin_panel.php`, `R/config/app.php`, `R/cron/cleanup.php`                                                                                                                                                                                |       831 |       — ¹ |
| Controllers                                   | `Employee`, `EmployeeAccess`, `Department`, `Position`, `Document`, `Certificate`, `SalaryHistory`, `Score`, `Compliment`, `Training`, `Warning`, `Dependent`, `Signature` e `Download` (`C/*Controller.php`), mais `C/ExpirationController.php` 136–172 (`syncToSchedule`) |     2 093 |       — ¹ |
| Helpers                                       | `H/EmployeeAccess.php`, `H/Upload.php`, `H/Lgpd.php`, `H/AuditLog.php`, `H/FileCache.php`, `H/Export.php`, `H/Pagination.php`, `H/Sanitize.php`                                                                                                                             |     1 722 |       — ¹ |
| Modelos                                       | `Model`, `Employee`, `EmployeeCompliment`, `EmployeeDependent`, `EmployeeScore`, `SalaryHistory`, `TrainingRecord`, `Warning`, `DigitalSignature` (`R/app/models/`)                                                                                                         |       381 |       — ¹ |
| Telas                                         | `V/employees/*` (7 arquivos, inclusive a aba de vacinas, lida para a DR17), `V/departments/*`, `V/positions/*`, `V/documents/form.php`, `V/trainings/index.php`, `V/admin/access.php` e `V/admin/access_reenvio.php`                                                        |     2 258 |     2 147 |
| **Total**                                     | 52 arquivos                                                                                                                                                                                                                                                                 | **7 274** | **5 805** |

¹ As quatro primeiras linhas juntas: 5 016 linhas, 3 658 de código.

Fora da conta: o SQL das tabelas `rh_*` (lido para o schema Drizzle, §10), o
núcleo do PHP que o app já tinha (sessão, permissões, auditoria, serviço de
arquivos, tarefas) e as telas e rotinas das partes (b) e (c), lidas só para o
encaixe (§12).

### 18.2 O que foi escrito (TypeScript, testes e publicação)

O diff de `webapp/` e `deploy/vps/` desde `67e67fb` (o commit anterior à
etapa) até a árvore do fechamento, sem o `pnpm-lock.yaml`: linhas
acrescentadas (arquivos novos inteiros) e removidas.

| Código                                                                                                                                                                                                                                                                           | Linhas (+) | De código (+) | Removidas |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------: | ------------: | --------: |
| API (`apps/api/src`: rotas dos funcionários 1 366, acessos ao portal 966, rotas da ficha 885, rotas da configuração 573, anonimização 500, consultas dos funcionários 430, limpeza 251, comum 229, comando `rh-senhas-reenviar` 220, arquivos 216, o resto 506, núcleo incluído) |      6 142 |         4 932 |        34 |
| Telas (`apps/web/src`: ficha 1 374, abas da Administração 1 152, formulário 813, folha de estilo 504, envios 427, lista 325, impressão 316, o resto 1 008)                                                                                                                       |      5 919 |         5 346 |         6 |
| Contratos e mensagens (`packages/shared/src`, quase tudo em `rh/`)                                                                                                                                                                                                               |      1 556 |         1 067 |         0 |
| Schema (`packages/db`: `schema/rh.ts` e a migração do D), scripts (`apps/api/scripts`) e `.env.example`                                                                                                                                                                          |        624 |           494 |         1 |
| **Total do código**                                                                                                                                                                                                                                                              | **14 241** |    **11 839** |    **41** |

| Testes                                                                                                                           | Linhas (+) | De código (+) |
| -------------------------------------------------------------------------------------------------------------------------------- | ---------: | ------------: |
| Diferenciais contra o PHP (5 arquivos novos do RH e o harness `diferencial/php/rh.php`; ajustes no tradutor e no sino do núcleo) |      2 230 |         1 859 |
| Integração (5 arquivos novos do RH, `rh-download` incluído, e os casos novos em `usuario-do-banco` e `nucleo-tarefas`)           |      3 508 |         3 100 |
| Unidade da API (`implantacao`, `porte-rh-diferenciais`, `porte-rh-superficie`, `rh-limpeza-pastas`, `rh-paralelo`) e dos pacotes |  819 + 165 |     669 + 145 |
| Apoio da API (`apoio/rh-banco.ts`, o percurso com só os GRANT do arquivo de privilégios)                                         |        508 |           458 |
| E2E (5 specs novos do RH, ajustes nos do núcleo e na configuração do Playwright)                                                 |      1 649 |         1 393 |
| Roteiro dos testadores executado no ambiente de testes (`e2e-ambiente/rh.roteiro.ts`)                                            |        649 |           562 |
| **Total dos testes**                                                                                                             |  **9 528** |     **8 186** |

Publicação (`deploy/vps`): +702 linhas (414 de código), −41. Documentos:
esta especificação (~2 140 linhas) e o roteiro `roteiro-rh.md` (476).

**Proporções** (linhas de código): **2,0 linhas de TypeScript por linha de
PHP portada** (etapa 3: 2,3; etapa 1: 1,8; Documentos parte 1: 1,7; piloto:
2,9); **1,4 de testes** (etapa 3: 2,1; etapa 1: 3,0; Documentos: 1,8; piloto:
3,7); **3,4 no total** (etapa 3: 4,4; etapa 1: 4,8; Documentos: 3,5; piloto:
6,6). Mais de um terço do PHP contado é marcação das telas (2 147 linhas de
código), que do lado do app está nas telas em TSX — por isso o código pesa
como na etapa 3. Os testes pesam menos que nas etapas anteriores porque os
casos do RH são mais largos (um caso do `rh-fluxos` faz o mesmo gesto nos dois
lados e compara várias tabelas; um do `usuario-do-banco` percorre o RH
inteiro com só os GRANT).

### 18.3 Testes, por tipo

Casos escritos (`it(`/`test(` acrescentados); os gerados por laço ou por
tabela (a matriz de permissões do `rh-rotas`, as 53 rotas da §3.1, as linhas
do tradutor) só aparecem na execução:

| Tipo                     | Arquivos                                                                                                                                                                   | Casos escritos |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------: |
| Unidade                  | API: `implantacao` (14), `porte-rh-diferenciais` (4), `porte-rh-superficie` (5), `rh-limpeza-pastas` (8), `rh-paralelo` (3); pacotes: `shared` `rh.test.ts` (11), `db` (1) |             46 |
| Integração               | `rh-rotas` (17), `rh-revisao1` (15), `rh-revisao2` (18), `rh-download` (6), `rh-medicoes` (6, pulados no `pnpm test`), `usuario-do-banco` (2), `nucleo-tarefas` (1)        |             65 |
| Diferencial contra o PHP | `rh-fluxos` (10), `rh-funcoes` (4), `rh-rotina` (4), `rh-rotina-semeado` (2), `rh-tradutor` (4)                                                                            |             24 |
| E2E                      | `rh-funcionarios` (6), `rh-ficha` (6), `rh-configuracao` (5), `rh-revisao1` (2), `rh-revisao2` (8), `aparencia-rh` (1)                                                     |             28 |
| Roteiro executado        | `e2e-ambiente/rh.roteiro.ts` (os casos RH do roteiro reescritos, contra o app no banco do ambiente de testes)                                                              |             18 |
| **Total**                |                                                                                                                                                                            |        **181** |

Os diferenciais rodam no PHP 8.3 do contêiner e no 8.4 da produção
(`PHP_BIN`).

### 18.4 Tempo

Pelas datas dos commits do ramo (UTC; cada etapa vai do commit anterior ao
seu). É relógio de parede: as frentes da migração rodaram em paralelo na
mesma máquina, dividindo as vagas do `pesado.sh` e do `ensaio.sh`, e os
intervalos contam essa espera, que os commits não separam:

| Etapa                                                | De → até (commits)        |      Relógio |
| ---------------------------------------------------- | ------------------------- | -----------: |
| Especificar                                          | 24/12 05:55 → 07:02       |       1 h 07 |
| API                                                  | 24/12 07:02 → 09:34       |       2 h 33 |
| Telas                                                | 24/12 09:34 → 14:21       |       4 h 47 |
| Publicação                                           | 24/12 14:21 → 16:57       |       2 h 36 |
| Integrar                                             | 24/12 16:57 → 18:30       |       1 h 33 |
| **Construção**                                       |                           |  **12 h 35** |
| Revisão, rodada 1 (4 lentes), verificação e correção | 24/12 18:30 → 21:37       |       3 h 07 |
| Revisão, rodada 2, verificação e correção            | 24/12 21:37 → 25/12 00:21 |       2 h 44 |
| Verificação independente e correção das correções    | 25/12 00:21 → 03:17       |       2 h 56 |
| Fechamento (esta conferência)                        | 25/12 03:17 → ~04:36      |      ~1 h 19 |
| **Total**                                            | 24/12 05:55 → ~04:36      | **~22 h 41** |

Construir (com a publicação) levou ~55% do tempo; revisar, verificar e
corrigir, ~39%; o fechamento, ~6%. As revisões confirmaram 37 achados nas duas
rodadas (20 na rodada 1; 17 na rodada 2, contando o privilégio do seg2-02
achado na rodada final), todos corrigidos com teste; a verificação
independente reabriu 2 (web2-05 e fid1-02) e a rodada completa da correção
achou uma corrida no web2-04 (§17.11). O fechamento achou lacunas de teste e
de documento, nenhuma de comportamento (§17.12).

Ritmo: 7 274 linhas de PHP em 12 h 35 de construção ≈ **580 linhas por hora**
só construindo (etapa 3: ~340; etapa 1: ~720; Documentos parte 1: ~1 000). No
**nível 1** do plano (construção, as duas rodadas com as correções e o
fechamento: ~19,8 h) ≈ **370 linhas por hora**; no **nível 2** (mais a
verificação independente e a correção das correções: ~22,7 h) ≈ **320**. Com a
mesma ressalva da etapa 3: sem a espera pelas vagas o número subiria, mas os
commits não a separam.

### 18.5 O que foi mais caro

1. **Os acessos ao portal** (`EmployeeAccess`, 966 linhas na API): é onde
   mora o PDR1 (o RH toma a conta do administrador no PHP) e onde se
   concentrou a maior parte dos achados de segurança das duas rodadas — o
   critério de "conta comum" (DR19), as contas de outros perfis, a corrida
   entre editar e redefinir, o "criar acessos para todos" com a linha velha,
   o reenvio em massa (bcrypt dois de cada vez, a trava, as 800 contas e o
   comando para o resto, DR20).
2. **A anonimização e o CID** (LGPD): o teste de atacante (nenhum resíduo do
   anonimizado), o CID que o PHP copia para o histórico e para a agenda
   (XR29, com a migração do D), os títulos livres com o nome, e o privilégio
   de `rh_training_records.title` achado só pelo percurso com os GRANT de
   verdade.
3. **As telas** (4 h 47 de construção, 5 919 linhas): a ficha com as abas, o
   formulário com máscaras e "(inativo)", as abas da Administração com o
   reenvio e a confirmação digitada, a impressão; 10 achados de web nas duas
   rodadas, mais o web2-05 reaberto (texto sem espaço na impressão) e a
   corrida do web2-04 (a ficha pedindo dados de um funcionário recém-apagado).
4. **A fidelidade provada** (`rh-fluxos` contra o PHP vivo, a §7.2 refeita a
   partir dos casos do arquivo): o fid1-02 foi reaberto porque a tabela dizia
   coberto o que não tinha caso.

### 18.6 O que os portes anteriores barataram

- **O núcleo da etapa 1**: o serviço de arquivos com as duas raízes e os
  tokens (o download do RH é uma tabela de tipos sobre ele), as tarefas com
  trava e registro (a `rh-rotina` é um passo novo, não um executor novo), a
  limpeza das notificações, a auditoria e o tradutor de endereços antigos.
- **A etapa 3**: a visão de contas que não alcança administradores, a troca
  de senha que derruba as sessões, o catálogo de permissões conferido pelo
  `verificar:permkeys` e o arquivo de privilégios por coluna com o
  `usuario-do-banco` — o RH só acrescentou as suas linhas.
- **Os portes de módulo (Documentos, Manutenção, Planejamento)**: o desenho do
  documento (requisitos, divergências, defeitos, decisões), os harnesses
  diferenciais, o padrão de envio com progresso e cancelamento, o CSV em
  fluxo com teto, o roteiro dos testadores executado contra o app e a
  publicação com timer e complemento do serviço — a etapa Deploy levou 2 h 36
  (a da etapa 3, 8 h 00).

### 18.7 Contra a estimativa

A §5 de `migracao-total.md` dá **21 400 linhas** para a etapa 6 inteira (o RH
do bloco B: 19 489 de PHP/JS, 505 de assets e 1 424 de SQL). A parte (a)
portou 7 274 linhas de PHP (34% disso, perto do terço que a divisão em três
partes supunha; sem contar o SQL, que entrou no schema). A §11.3 põe o bloco B
a **190 a 310 linhas por hora** no nível 1: para 7 274 linhas, de 23,5 h a
38,3 h. A parte (a) saiu em ~19,8 h no nível 1 (≈ 370 por hora) e ~22,7 h no
nível 2 (≈ 320): mais rápido que a faixa — o nível 1 saiu abaixo das 23,5 h do
ritmo de cima do bloco B, e o ritmo ficou acima das 310 linhas por hora que a
§11.3 dá como teto do bloco B, na faixa que ela dá ao bloco C (310 a 464). É
relógio de parede com as frentes em paralelo, então o número é teto de horas,
não piso. As partes (b) e (c) têm mais telas e rotinas por linha (vencimentos,
férias, escalas, vacinas, portal, recrutamento) e o canal de denúncias com a
revisão de segurança própria; o ritmo desta parte é o teto razoável para elas,
não a média.
