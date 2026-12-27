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
19. [Parte (b): escopo, fontes e encaixe no documento](#19-parte-b-escopo-fontes-e-encaixe-no-documento)
20. [Requisitos da parte (b)](#20-requisitos-da-parte-b)
21. [Superfície nova da parte (b)](#21-superfície-nova-da-parte-b)
22. [Decisões da parte (b) (padrão a confirmar pelo dono)](#22-decisões-da-parte-b-padrão-a-confirmar-pelo-dono)
23. [Divergências deliberadas da parte (b)](#23-divergências-deliberadas-da-parte-b)
24. [Defeitos do PHP achados na parte (b)](#24-defeitos-do-php-achados-na-parte-b)
25. [Testes da parte (b)](#25-testes-da-parte-b)
26. [Colunas que a parte (b) lê e grava, e privilégios do banco](#26-colunas-que-a-parte-b-lê-e-grava-e-privilégios-do-banco)
27. [Contratos Zod, schema Drizzle e dependências da parte (b)](#27-contratos-zod-schema-drizzle-e-dependências-da-parte-b)
28. [Encaixe e pendências da parte (b)](#28-encaixe-e-pendências-da-parte-b)
29. [Estado no servidor (etapa 6b — API)](#29-estado-no-servidor-etapa-6b--api)
30. [Estado na web (etapa 6b — Web)](#30-estado-na-web-etapa-6b--web)
31. [Estado na publicação (etapa 6b — Deploy)](#31-estado-na-publicação-etapa-6b--deploy)
32. [Estado na integração (etapa 6b — Integrar)](#32-estado-na-integração-etapa-6b--integrar)
33. [Revisão, rodada 1 (parte b)](#33-revisão-rodada-1-parte-b)
34. [Revisão: correção das correções (parte b)](#34-revisão-correção-das-correções-parte-b)
35. [Conferência final (parte b)](#35-conferência-final-parte-b)
36. [Velocidade do porte (parte b)](#36-velocidade-do-porte-parte-b)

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

**Parte (b) (etapa 6b, API; detalhe na §21.1).** As rotas de vencimentos,
agenda, férias, escalas e vacinação, registradas pelo mesmo módulo (o
`porte-rh-superficie.test.ts` confere estas linhas junto com as de cima).
Onde o `R/index.php` tem porta na página (`expirations`, `schedules` e
`shifts`, RHB2), a porta da rota soma a da página à da ação, como na parte
(a); a coluna "Porta" da §21.1 dava só a da ação. A
rota de arquivos acima passa a servir também `expiration` e `vaccine`
(§21.1): como o `vaccine` aceita o próprio funcionário (RHB5), a porta da
rota vira "qualquer usuário autenticado" e a decisão fica inteira no tipo.

| Método e caminho                                 | Porta                                                                                                                                                                           | Requisitos                 |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `GET /vencimentos`                               | `expirations.view`                                                                                                                                                              | RHB7–RHB11, DR101, XR129   |
| `GET /vencimentos/opcoes`                        | `expirations.create` ou `expirations.edit` (e `expirations.view` na ação)                                                                                                       | RHB12, RHB15, XR107        |
| `GET /vencimentos/exportar`                      | `expirations.view` + `expirations.export`                                                                                                                                       | RHB18, XR128               |
| `GET /vencimentos/:id`                           | `expirations.view` + `expirations.edit`                                                                                                                                         | RHB15                      |
| `POST /vencimentos` (multipart)                  | `expirations.view` + `expirations.create`                                                                                                                                       | RHB13, RHB14, XR113, XR127 |
| `PUT /vencimentos/:id` (multipart)               | `expirations.view` + `expirations.edit`                                                                                                                                         | RHB16, XR114, XR127        |
| `DELETE /vencimentos/:id`                        | `expirations.view` + `expirations.delete`                                                                                                                                       | RHB17, XR117               |
| `GET /agenda/eventos`                            | `schedules.view`                                                                                                                                                                | RHB29, DR131               |
| `GET /agenda/opcoes`                             | `schedules.create` ou `schedules.edit` (e `schedules.view` na ação)                                                                                                             | RHB30, XR107               |
| `GET /agenda/:id`                                | `schedules.view` + `schedules.edit`                                                                                                                                             | RHB31                      |
| `POST /agenda`                                   | `schedules.view` + `schedules.create`                                                                                                                                           | RHB30, XR127               |
| `PUT /agenda/:id`                                | `schedules.view` + `schedules.edit`                                                                                                                                             | RHB31, XR114, XR127        |
| `DELETE /agenda/:id`                             | `schedules.view` + `schedules.delete`                                                                                                                                           | RHB32, XR116               |
| `GET /ferias`                                    | `vacations.view`                                                                                                                                                                | RHB34                      |
| `GET /ferias/opcoes`                             | `vacations.create` ou `vacations.edit`                                                                                                                                          | RHB35, XR107               |
| `GET /ferias/:id`                                | `vacations.edit`                                                                                                                                                                | RHB35                      |
| `POST /ferias`                                   | `vacations.create`                                                                                                                                                              | RHB36, RHB37, RHB40        |
| `PUT /ferias/:id`                                | `vacations.edit`                                                                                                                                                                | RHB38, XR108               |
| `POST /ferias/:id/decisao`                       | `vacations.edit`                                                                                                                                                                | RHB39, XR110, XR125        |
| `DELETE /ferias/:id`                             | `vacations.delete`                                                                                                                                                              | RHB41, XR109               |
| `GET /escalas`                                   | `shifts.view`                                                                                                                                                                   | RHB44                      |
| `GET /escalas/modelos`                           | `shifts.view`                                                                                                                                                                   | RHB51, DR111               |
| `GET /escalas/mensal`                            | `shifts.view`                                                                                                                                                                   | RHB50, XR120, XR126        |
| `POST /escalas`                                  | `shifts.view` + `shifts.create`                                                                                                                                                 | RHB45, XR112               |
| `DELETE /escalas/:id`                            | `shifts.view` + `shifts.delete`                                                                                                                                                 | RHB46                      |
| `POST /escalas/:id/troca`                        | `shifts.view` (na ação: dono da escala, ou `shifts.edit`)                                                                                                                       | RHB47, XR111               |
| `POST /escalas/:id/troca/aprovar`                | `shifts.view` + `shifts.edit`                                                                                                                                                   | RHB48, XR111               |
| `GET /vacinas`                                   | `vaccines.view`                                                                                                                                                                 | RHB53, DR125, XR126        |
| `GET /vacinas/solicitacoes`                      | `vaccines.view`                                                                                                                                                                 | RHB54                      |
| `GET /funcionarios/:id/vacinas`                  | `employees.view` + `vaccines.view`                                                                                                                                              | RHB64                      |
| `POST /vacinas/registros` (multipart)            | `vaccines.edit`                                                                                                                                                                 | RHB56, XR115               |
| `POST /vacinas/registros/:id/validacao`          | `vaccines.edit`                                                                                                                                                                 | RHB57, XR122, XR131        |
| `DELETE /vacinas/registros/:id`                  | `vaccines.delete`                                                                                                                                                               | RHB58                      |
| `POST /vacinas/solicitacoes`                     | `vaccines.edit`                                                                                                                                                                 | RHB59, XR123               |
| `POST /vacinas/solicitacoes/lote`                | `vaccines.edit`                                                                                                                                                                 | RHB60, XR124               |
| `POST /vacinas/solicitacoes/:id/cancelar`        | `vaccines.edit`                                                                                                                                                                 | RHB61                      |
| `GET /config/vacinas`                            | `vaccines.config`                                                                                                                                                               | RHB63                      |
| `POST /config/vacinas`                           | `vaccines.config`                                                                                                                                                               | RHB63                      |
| `PUT /config/vacinas/:id`                        | `vaccines.config`                                                                                                                                                               | RHB63, XR118               |
| `POST /config/vacinas/:id/alternar`              | `vaccines.config`                                                                                                                                                               | RHB63                      |
| `DELETE /config/vacinas/:id`                     | `vaccines.config`                                                                                                                                                               | RHB63, DR127               |
| `GET /arquivos/:tipo/:id` (a mesma rota de cima) | qualquer usuário autenticado desde a parte b (a do tipo, na ação: `employee_documents.view`, `certificates.view`, `expirations.view`, `vaccines.view` ou o próprio funcionário) | RHB4, RHB5                 |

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
| `rh_requests`             | `employee_id`                                                  | UPDATE(`subject`, `body`, `response`)                                                     | parte (d), só a anonimização (DR10)                                             |
| `rh_public_submissions`   | `submitted_at`                                                 | DELETE                                                                                    | limpeza dos envios públicos com mais de 30 dias (RHA104)                        |
| `rh_candidates`           | `resume_path`                                                  | —                                                                                         | referência dos órfãos (U3)                                                      |
| `rh_announcements`        | `attachment_path`, `image_path`                                | —                                                                                         | referência dos órfãos (U3)                                                      |
| `rh_rewards`              | `image_path`                                                   | —                                                                                         | referência dos órfãos (U3)                                                      |

As tabelas da parte (a) entram no arquivo como `drizzle`. As das partes (b)
e (c) entraram primeiro como `sql-opcional` (concedidas só se a tabela
existir) e passaram a `drizzle`, cada uma no seu bloco, quando a parte foi
portada (§26 e [`porte-rh-parte-c.md`](porte-rh-parte-c.md) §8). As da
parte (d) (`rh_requests`, `rh_rewards` e `rh_reward_redemptions`) também
passaram a `drizzle`, com os privilégios por coluna, na etapa da parte (d)
([`porte-rh-parte-d.md`](porte-rh-parte-d.md) §8 e §14); nenhuma tabela do
RH segue `sql-opcional`. O canal de denúncias (`rh_complaints` e
`rh_complaint_messages`) ficou fora da lista inteira até a etapa Deploy da
parte (c); desde então está nela, por coluna, num bloco próprio (só o que a
comissão e as rotas sem rastro usam; `porte-rh-parte-c.md` §8 e §16). As
notificações lidas do módulo (RHA102) saem pelo privilégio do núcleo em
`notifications`.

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

### 8.1 Parte (b) (etapa 6b, API)

A API da parte (b) completou as linhas das tabelas que ela lê e grava
(§26). Para as tabelas que aparecem também na tabela de cima, **a linha que
vale é a daqui** (o `porte-rh-superficie.test.ts` lê as duas tabelas em
ordem e fica com a última linha de cada tabela). As cinco tabelas novas
(`rh_expiration_history`, `rh_vacations`, `rh_shift_templates`,
`rh_shifts`, `rh_vaccines`) saíram do "-" e de `TABELAS_FORA_DO_NODE`.

| Tabela                  | Lê                                                                      | Grava                                                                                                                                                                                                                                                                                           | Para quê                                                                                                           |
| ----------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `rh_expirations`        | todas                                                                   | INSERT; UPDATE(`employee_id`, `type`, `title`, `description`, `issue_date`, `expiry_date`, `alert_days`, `file_path`, `notified_at`, `notified_expired_at`); DELETE                                                                                                                             | tela de vencimentos (RHB7–RHB19), rotina de avisos (marcas reservadas, XR104), limpeza, anonimização               |
| `rh_expiration_history` | todas                                                                   | INSERT                                                                                                                                                                                                                                                                                          | renovação (RHB16); a exclusão vem pelo CASCADE                                                                     |
| `rh_schedules`          | todas                                                                   | INSERT; UPDATE(`employee_id`, `title`, `description`, `event_date`, `event_time`, `end_time`, `event_type`, `color`); DELETE                                                                                                                                                                    | agenda (RHB28–RHB33), evento do vencimento, bloco de férias (DR109), anonimização                                  |
| `rh_vacations`          | todas                                                                   | INSERT; UPDATE(`employee_id`, `period_start`, `period_end`, `start_date`, `end_date`, `days`, `sold_days`, `installment`, `status`, `approved_by`, `approved_at`, `notes`); DELETE                                                                                                              | férias (RHB34–RHB43), pedido do funcionário (serviço), anonimização                                                |
| `rh_shift_templates`    | todas                                                                   | —                                                                                                                                                                                                                                                                                               | modelos de turno, só leitura (DR111)                                                                               |
| `rh_shifts`             | todas                                                                   | INSERT; UPDATE(`employee_id`, `status`, `swap_with_id`, `notes`); DELETE                                                                                                                                                                                                                        | escalas e troca (RHB44–RHB51), anonimização                                                                        |
| `rh_vaccines`           | todas                                                                   | INSERT; UPDATE(`name`, `category`, `target`, `doses_total`, `schedule`, `next_dose_days`, `dose_schedule_days`, `dose_min_gap_days`, `dose_min_from_first_days`, `booster_months`, `validity_rule`, `serology`, `serology_required`, `applies_to_all`, `notes`, `active`, `sort_order`); DELETE | catálogo (RHB63)                                                                                                   |
| `rh_employee_vaccines`  | todas                                                                   | INSERT; UPDATE(`applied_at`, `dose_number`, `valid_until`, `verified`, `verified_by`, `alert_notified_at`, `expired_notified_at`, `file_path`, `file_original_name`, `batch`, `manufacturer`, `notes`, `reason`); DELETE                                                                        | registros (RHB56–RHB58), envio do funcionário (serviço), rotina (RHB65), anonimização                              |
| `rh_vaccine_requests`   | todas                                                                   | INSERT; UPDATE(`status`, `employee_vaccine_id`, `employee_note`, `responded_at`, `closed_by`, `closed_at`, `notified_at`, `message`)                                                                                                                                                            | solicitações (RHB59–RHB61), renovação automática (RHB65), anonimização                                             |
| `rh_requests`           | `id`, `employee_id`, `vacation_id`, `status`, `requested_by`, `subject` | INSERT; UPDATE(`subject`, `body`, `response`, `status`, `responded_by`, `responded_at`)                                                                                                                                                                                                         | pedido de férias (serviço) e decisão (RHB42, RHB43); anonimização; `drizzle` por coluna desde a etapa 6d (parte d) |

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
  limpeza (a), com o passo `canal` (c) antes de todos (o aviso da comissão
  pela hora cheia encerrada, que o PHP grava no próprio pedido e por isso
  não tem par no cron; `porte-rh-parte-c.md` §3.6, XR203). Estado depois das
  junções das etapas 6b e 6c: canal → aniversarios (c, em
  `tarefasParteC.ts`) → vencimentos → vacinas (b) → limpeza (a), em
  `tarefas.ts`; o executor PHP não roda `canal` nem `aniversarios` (o cron
  do PHP avisa os aniversariantes pelo `check_birthdays.php`). A rotina de vencimentos da parte (b) grava no registro **só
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
- **Parte (d)**: `docs/porte-rh-parte-d.md` (RHD*/XR301–XR399/PDR301–PDR399/DR301–DR399).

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
sem destino (depois: o vencimento e a aba Vacinas na etapa 6b, os
aniversariantes e a tela da comissão na 6c, XR225; na junção da 6c a página
"não portada" do `nucleo-tradutor` passou das pesquisas às solicitações, da
parte d); os e2e do sino (`nucleo-notificacoes`, `nucleo-revisao1`,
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
das partes (b)/(c) (concedidas só se a tabela existir) até cada parte ser
portada, quando passaram a `drizzle` (as da parte d — `rh_requests`,
`rh_rewards` e `rh_reward_redemptions` — na etapa 6d, por coluna). Nada do canal de denúncias na etapa 6a
(`rh_complaint*` fora da lista inteira); a etapa Deploy da parte (c) o pôs
na lista, por coluna e num bloco próprio (`porte-rh-parte-c.md` §8). `users` e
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
públicas (desde a revisão 1 da parte c, seg1-04, também a `complaints/` da
raiz privada, para o passo `canal`; nunca a da pública legada). Falha de pasta (XR28): `PASTA_SEM_ACESSO` (pasta que existe e não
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

---

## 19. Parte (b): escopo, fontes e encaixe no documento

A parte (b) **acrescenta** ao porte do RH os itens RH4 a RH7 do plano
([`migracao-total.md`](migracao-total.md), §3.6): **vencimentos** (tela,
histórico de renovação, sincronia com a agenda, CSV e a rotina
`check_expirations`), a **agenda** do RH, **férias** (cadastro do RH,
aprovação, bloco na agenda e o serviço do pedido do funcionário), **escalas**
(semana por setor, troca, escala mensal e impressão, modelos) e
**vacinação** (catálogo, motor de situação, registros, comprovantes,
solicitações e a rotina `check_vaccines`). O painel (dashboard) e as telas do
funcionário (pedido de férias, troca pedida por ele, envio de comprovante pela
Minha Área) são da parte (c); a parte (b) entrega os **serviços** e os
registra no encaixe (§28).

O estado final da parte (a) (§1 a §18) fica como está. Os mapas que testes
conferem contra o código — a tabela da §3.1 (rotas × permissões,
`unidade/porte-rh-superficie.test.ts`), a da §7.2 (fluxos com diferencial,
`unidade/porte-rh-diferenciais.test.ts`) e a da §8 (colunas ×
`deploy/vps/mariadb/webapp-privilegios.txt`) — **não** ganham linhas agora:
as linhas da parte (b) ficam nas §21, §25 e §26 e entram naquelas tabelas na
construção, junto com as rotas, os testes e os privilégios que elas
descrevem (senão os testes de coerência acusariam rotas que ainda não
existem).

Convenções: as da parte (a) (topo deste documento). **RHB**_n_ é requisito da
parte (b); faixas **XR101–XR199**, **PDR101–PDR199** e **DR101–DR199**. As
linhas do PHP são as do commit `31df80d` (25/12/2026); `R/`, `C/`, `M/`
(`modules/rh/app/models/`), `H/` e `V/` como na parte (a), e `cron/` quer
dizer `modules/rh/cron/`.

### 19.1 O que foi lido linha a linha

- `C/ExpirationController.php` (335), `M/Expiration.php`,
  `V/expirations/index.php` (120), `V/expirations/form.php` (124),
  `cron/check_expirations.php` (163), `H/Mailer.php` (envio e casca do
  e-mail de vencimento).
- `C/ScheduleController.php` (201), `V/schedules/index.php` (107),
  `V/schedules/form.php` (85).
- `C/VacationController.php` (213), `M/Vacation.php`,
  `V/vacations/index.php` (58), `V/vacations/form.php` (52); o trecho de
  férias de `C/RequestController.php` (respond) e da Minha Área
  (`V/my/index.php`, seção Férias, só para o serviço).
- `C/ShiftController.php` (306), `M/Shift.php`, `M/ShiftTemplate.php`,
  `V/shifts/index.php` (91), `V/shifts/monthly.php` (141),
  `V/shifts/monthly_print.php` (108).
- `C/VaccineController.php` (473), `M/Vaccine.php` (670),
  `M/VaccineRequest.php`, `cron/check_vaccines.php` (70),
  `V/vaccines/index.php` (57), `V/vaccines/requests.php` (34),
  `V/vaccines/catalog.php` (67), `V/employees/_vaccines_tab.php`,
  `V/my/_vacinas.php` (só para o serviço da parte c).
- `R/index.php` (mapa do roteador), `R/module.php` (permissões, presets,
  menu 373-389, abas da Administração 405-409, ordem do cron 418-428),
  `R/admin_panel.php` (aba `vaccines`), `C/DownloadController.php` (tipos
  `expiration` e `vaccine`), `sql/modules/rh.sql` (DDL das tabelas da parte
  b e o catálogo semeado), os goldens `tests/caracterizacao/golden/vacina.json`
  e `excecoes.json` e o roteiro `docs/roteiro-de-testes/rh.md` (RH-14 a RH-33,
  RH-43, RH-45, RH-46, RH-51).
- Correções já em produção que não podem ser desfeitas: U2 (auditoria do RH
  com ids e nomes de campos — vencimentos e férias), U3 (limpeza de órfãos
  considera `rh_expirations.file_path` e `rh_employee_vaccines.file_path`),
  U6 (rotina de vencimentos grava pelo núcleo, título cortado em 189 + "…"),
  D1/D9/D10/D11 (datas e meses), V1, V2, V7–V10, V13, V14, D2 e D6
  (vacinação) — todas em [`correcoes-legado.md`](../../docs/correcoes-legado.md).

### 19.2 O que se reaproveita (não reinventar)

| Peça                                     | Onde está                                                                                              | Uso na parte (b)                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Rotina do RH                             | `apps/api/src/modulos/rh/tarefas.ts` (`rh-rotina`, GET_LOCK, registro com contagens)                   | passos `vencimentos` e `vacinas`, antes de `limpeza`                                   |
| Aviso com e-mail                         | `apps/api/src/modulos/manutencao/avisos.ts` (`gestoresDoAviso`, `caberNoAviso`, `notificarUmComEmail`) | avisos da rotina e das solicitações de vacina; levar para o núcleo ou importar (DR133) |
| Fila de e-mail                           | núcleo (`enfileirar`, respeita `mail.enabled`)                                                         | e-mail de vencimento (XR102) e de vacina (como o PHP)                                  |
| Serviço de arquivos e raiz privada do RH | parte (a) (`arquivos.ts`, `GET /arquivos/:tipo/:id`)                                                   | anexo do vencimento (`documents/`) e comprovante (`vaccines/`)                         |
| Datas                                    | `somarMeses`, D1/D9/D10/D11, fuso de São Paulo                                                         | período aquisitivo, validade das vacinas, semana e mês das escalas                     |
| Calendário do mês                        | `apps/web/src/paginas/manutencao/Calendario.tsx`                                                       | agenda do RH (DR112)                                                                   |
| Gráfico                                  | `Grafico` (chart.js empacotado)                                                                        | só o painel, que é da parte (c)                                                        |
| Tradutor                                 | núcleo + `apps/api/src/modulos/rh/enderecosAntigos.ts`                                                 | endereços antigos da parte (b) (RHB67)                                                 |
| Anonimização por parte                   | `apps/api/src/modulos/rh/anonimizacao.ts`                                                              | limpadores de vacinas, férias, escalas e agenda (§28)                                  |
| Valor inativo                            | `OpcaoRh.inativo` (decisão de 23/12/2026, XR1)                                                         | funcionário e setor nos formulários da parte (b) (XR107)                               |
| Contraste da Aparência                   | `apps/web/e2e/apoio/contraste.ts`                                                                      | e2e das telas novas                                                                    |

---

## 20. Requisitos da parte (b)

### U. Módulo: menu, roteador, aba e downloads

- **RHB1** — Menu do RH, na ordem de `R/module.php:373-389`: depois de
  "Funcionários" vêm **Vencimentos** (`expirations.view`, `bi-clock-history`,
  :375), **Férias** (`vacations.view`, `bi-sun`, :376), **Escalas**
  (`shifts.view`, `bi-calendar2-week`, :377) e **Agenda** (`schedules.view`,
  `bi-calendar3`, :378), antes de "Treinamentos"; **Vacinas**
  (`vaccines.view`, `bi-shield-plus`, :388) vem depois de "Onboarding" e antes
  de "Denúncias". Cada item só aparece com a sua permissão.
- **RHB2** — Roteador (`R/index.php`, `ROTAS_RH`): `expirations` exige
  `expirations.view`, `schedules` exige `schedules.view`, `shifts` exige
  `shifts.view`; `vacations` e `vaccines` não têm porta (cada ação chama
  `core_require` com a sua chave). A ação desconhecida cai na lista.
- **RHB3** — Aba **"Vacinas (catálogo)"** da Administração (`bi-shield-plus`,
  `vaccines.config`; `R/module.php:409`), ações `catalog`, `catalog_save`,
  `catalog_toggle`, `catalog_delete` (`R/admin_panel.php:40`); a ação
  `index` vira `catalog` (:52-53); aba desconhecida dá 404 "Aba de
  configuração desconhecida." (como na parte a).
- **RHB4** — Download tipo `expiration`: exige `expirations.view`; o nome do
  arquivo baixado é o título do vencimento (`C/DownloadController.php:70-77`).
  O arquivo mora em `documents/` (a mesma pasta dos documentos; U3).
- **RHB5** — Download tipo `vaccine`: quem tem `vaccines.view` **ou** o
  próprio funcionário (usuário vinculado pelo `EmployeeAccess::employeeIdOf`)
  (`C/DownloadController.php:99-108`); raiz privada `vaccines/`.
- **RHB6** — Permissões e presets da parte (b) (`R/module.php`, 'permissions'
  e 'presets'; já em `PERMISSOES_RH`/`PRESETS_RH`): `expirations`
  view/create/edit/delete/export; `schedules` view/create/edit/delete;
  `vacations` view/create/edit ("Editar / aprovar")/delete; `shifts`
  view/create/edit/delete; `vaccines` view/edit/delete/config. Preset
  `gestor`: `expirations.view`, `schedules.view/create/edit`,
  `vacations.view/edit`, `shifts.view/create/edit`, `vaccines.view`; preset
  `rh`: todas.

### V. Vencimentos (RH4)

- **RHB7** — Lista "Vencimentos e Obrigações" (`V/expirations/index.php:2`),
  botões **Exportar** (só com `expirations.export`, :6) e **Novo Vencimento**
  (só com `expirations.create`, :11).
- **RHB8** — Filtros (`C/ExpirationController.php:18-49`): **Buscar**
  (placeholder "Funcionário ou título...", `LIKE %texto%` no nome do
  funcionário **ou** no título), **Tipo** (igualdade; opções e rótulos de
  `V/expirations/index.php:30-37`) e **Status**: `vencido` =
  `expiry_date < hoje`; `proximo` = `hoje ≤ expiry_date ≤ hoje + alert_days`;
  `valido` = `expiry_date > hoje + alert_days` (rótulos "Válido", "Próximo do
  Vencimento", "Vencido", :44-46). "Hoje" é a data de São Paulo (D10). No
  app a busca é literal: `%` e `_` não são curingas (XR129, que estende o
  XR34 da parte a; no PHP, buscar `%` lista tudo).
- **RHB9** — Ordem `expiry_date ASC`, 20 por página, parâmetro `p`
  (`C/ExpirationController.php:56-63`); rodapé "N vencimento(s)"
  (`V/expirations/index.php:116`).
- **RHB10** — Colunas (`V/expirations/index.php:60-112`): Funcionário (link
  para a ficha), Tipo (`ucfirst` com `_` → espaço), Título, Vencimento
  (dd/mm/aaaa), Status (selo) e ações: baixar o anexo (só se houver), editar
  (`expirations.edit`) e excluir (`expirations.delete`, confirmação "Excluir
  este vencimento?"). Sem linhas: "Nenhum vencimento encontrado." (:73).
- **RHB11** — Selo de situação na lista: no PHP, pelo `DateTime` com hora
  (:76-82) — "Vencido" se a diferença é negativa, "Vence em {N}d" se
  `N ≤ alert_days`, senão "Válido". O app calcula pela regra DR6/DR101 (data
  sem hora; XR101), com os mesmos textos.
- **RHB12** — Formulário novo (`C/ExpirationController.php:75-88`,
  `V/expirations/form.php`): título "Novo Vencimento"/"Editar Vencimento"
  (:7); campos Funcionário\*, Tipo\* (rótulos :42-49), Título\*, Descrição,
  Data de Emissão, Data de Vencimento\*, Dias para Alerta (mínimo 1, padrão 30) e Arquivo (`.pdf,.jpg,.jpeg,.png`). No novo, o select traz só
  funcionários `ativo` em ordem de nome (:80), com `?employee_id=` vindo
  marcado (é o link da ficha).
- **RHB13** — Gravar novo (`C/ExpirationController.php:90-128`): sem
  funcionário, título ou vencimento, "Preencha todos os campos
  obrigatórios."; o anexo vai por `Upload::handle('file', 'documents')` e a
  falha é ignorada no PHP (PDR117; XR113 no app); emissão depois do
  vencimento é gravada no PHP (PDR125) e recusada no app, também na edição
  quando uma das datas muda ("A data de emissão não pode ser depois do
  vencimento.", XR127; o gravado assim pelo PHP continua editável sem mexer
  nas datas, XR133); `INSERT` com `created_by`;
  sincroniza a agenda (RHB14); auditoria `create`/`expirations`/id (:124);
  "Vencimento cadastrado com sucesso.".
- **RHB14** — Sincronia com a agenda (`syncToSchedule`,
  `C/ExpirationController.php:136-172`): título "Vencimento: " + título, cor
  `#dc3545`, `event_type` `vencimento`, data = vencimento, descrição = a do
  vencimento; atualiza o evento que tem o `expiration_id` ou cria um com
  `created_by`; `expiration_id` 0 (treinamento da parte a) cria sem
  `expiration_id`.
- **RHB15** — Editar (`C/ExpirationController.php:174-206`): inexistente,
  "Vencimento não encontrado."; o select traz **todos** os funcionários
  (:190); o cartão "Histórico de Renovações" (`V/expirations/form.php:100-122`)
  lista `rh_expiration_history` com o nome de quem renovou, em
  `created_at DESC` (data e hora, "antiga → nova", "por <nome>").
- **RHB16** — Atualizar (`C/ExpirationController.php:208-266`): inexistente,
  "Vencimento não encontrado."; se o vencimento mudou, grava no histórico
  (`notes` 'Renovação', `renewed_by`); anexo novo substitui e apaga o antigo;
  `UPDATE` de funcionário, tipo, título, descrição, emissão, vencimento,
  alerta e arquivo; sincroniza a agenda; auditoria
  `AuditLog::campos('update', 'expirations', id, campos alterados (+
file_path), {employee_id})` (U2); "Vencimento atualizado com sucesso.". As
  marcas `notified_*` **não** são zeradas aqui: a limpeza da parte (a) zera
  as dos renovados (RHA103; DR103).
- **RHB17** — Excluir (`C/ExpirationController.php:268-289`): apaga o anexo,
  o evento da agenda com o `expiration_id` e a linha; auditoria `delete`;
  "Vencimento excluído."; inexistente volta à lista em silêncio (XR117 no
  app).
- **RHB18** — CSV (`C/ExpirationController.php:291-321`, `expirations.export`):
  **todas** as linhas, sem os filtros da tela (DR102), em `expiry_date ASC`;
  cabeçalho Funcionário, Tipo, Título, Emissão, Vencimento, Status; tipo com
  `_` → espaço; datas dd/mm/aaaa; status "Vencido"/"Próximo"/"Válido" pelo
  `DateTime` com hora (XR101); arquivo `vencimentos_AAAA-MM-DD.csv` com o
  formato do `Export::csv` da parte (a). No app, a célula que começa com `-`,
  `=`, `@` ou `+` sai com um apóstrofo na frente (XR128, que estende o XR11
  da parte a); fora isso, byte a byte o CSV do PHP (§25.2).
- **RHB19** — Dias para alerta: `max(1, (int))`, padrão 30
  (`C/ExpirationController.php:323-334`).

### W. Rotina de vencimentos (`check_expirations`)

- **RHB20** — Próximos (`cron/check_expirations.php:29-39`): funcionário
  `ativo`, `hoje ≤ expiry_date ≤ hoje + alert_days` e `notified_at IS NULL`.
- **RHB21** — Vencidos (:43-53): funcionário `ativo`, `expiry_date < hoje` e
  `notified_expired_at IS NULL`.
- **RHB22** — Destinatários (:56-66): `Perms::usersWith('rh',
'expirations.edit')` (inclui os administradores globais), com id, e-mail e
  nome.
- **RHB23** — Aviso de próximo (:77-101): título "Vencimento próximo:
  {título}", mensagem "{funcionário} — {título} vence em {N} dia(s)
  ({AAAA-MM-DD})." , link para editar o vencimento, tipo `warning`; para cada
  destinatário, e-mail `Mailer::sendExpiryAlert` (assunto "Alerta de
  Vencimento — {título}", casca "Alerta de Vencimento" com a tabela
  Funcionário/Item/Vencimento dd/mm/aaaa e o rodapé "Este é um e-mail
  automático do módulo RH — {app}."; `H/Mailer.php:26-40`) e depois a
  notificação; marca `notified_at = NOW()` **uma vez** por vencimento.
- **RHB24** — Aviso de vencido (:103-125): título "VENCIDO: {título}",
  mensagem "{funcionário} — {título} VENCEU em dd/mm/aaaa.", tipo `danger`,
  item do e-mail "{título} (VENCIDO)"; marca `notified_expired_at`.
- **RHB25** — Conselho regional (:127-157): funcionários `ativo` com
  `council_expiry` entre hoje e hoje + 30; título fixo "Conselho Regional
  próximo do vencimento", mensagem "{nome} — {conselho} {número} vence em {N}
  dia(s).", link para a ficha; sem e-mail e sem marca; o PHP pula o
  destinatário que já tem notificação do módulo `rh` com **o mesmo título** e
  `DATE(created_at) = hoje` (PDR103; DR104 e XR103 no app).
- **RHB26** — Título da notificação cortado pelo núcleo do PHP (U6: 189
  caracteres + "…"; mensagem e link ajustados à coluna); o assunto do e-mail
  não é cortado. O app usa `caberNoAviso` (mesmo corte).
- **RHB27** — Saída e ordem: o cron ecoa início, contagens e uma linha por
  aviso com nome e título (:23, :41, :55, :101, :125, :156, :159); erro
  vira "[ERRO] mensagem" (:162). Ordem do cron: aniversários (c) →
  vencimentos (b) → vacinas (b) → limpeza (a) (`R/module.php:424-427`). No
  app: passos `vencimentos` e `vacinas` da `rh-rotina`, antes de `limpeza`,
  com registro **só de ids e contagens** (decisão de 23/12/2026, item 2;
  XR105).

### X. Agenda do RH

- **RHB28** — Tela "Agenda" (`V/schedules/index.php`): botão "Novo
  Compromisso" só com `schedules.create` (:6); calendário (FullCalendar 6.1.11
  de CDN no PHP, :48; visões mês/semana/dia/lista, :56-74); clicar num dia
  abre o novo com a data, se `schedules.create` (:75); clicar num evento abre
  a janela (título no alto, :23) com Data, Funcionário, Tipo (rótulo),
  Descrição e o link Editar se `schedules.edit` (:80-104). No app: DR112 e
  XR106.
- **RHB29** — Eventos (`C/ScheduleController.php:33-73`): `event_date` entre
  início e fim, junta o nome do funcionário, título "{título} — {nome}" quando
  há funcionário, dia inteiro quando não há hora, cor e descrição; ordem
  `event_date, event_time`.
- **RHB30** — Novo/gravar (`C/ScheduleController.php:76-121`,
  `V/schedules/form.php`): título "Novo Compromisso"/"Editar Compromisso"
  (:7); campos Título\*, Tipo (Compromisso, Vencimento, Reunião,
  Treinamento, Outro), Funcionário ("Geral (sem funcionário)" + `ativo` em
  ordem de nome), Cor, Data\*, Hora Início, Hora Fim, Descrição; `?date=`
  preenche a data; sem título ou data, "Preencha os campos obrigatórios.";
  auditoria `create`/`schedules`; "Compromisso cadastrado com sucesso.". O
  PHP grava fim antes do início (PDR126); o app, com as duas horas
  preenchidas, só aceita fim igual ou antes do início com a caixa "Termina no
  dia seguinte" marcada (o compromisso passa da meia-noite; DR140), e recusa
  sem ela ("O horário de fim não é depois do início. Se o compromisso termina
  no dia seguinte, marque "Termina no dia seguinte"; senão, corrija o
  horário.", XR127 revista pela XR133), no cadastro e na edição quando as
  horas mudam; a agenda mostra "23:00 – 00:30 (dia seguinte)".
- **RHB31** — Editar/atualizar (:123-171): inexistente, "Compromisso não
  encontrado."; o `UPDATE` grava sem validar (PDR115; XR114 no app);
  auditoria `update`; "Compromisso atualizado.".
- **RHB32** — Excluir (:174-186): "Compromisso excluído."; auditoria
  `delete`; o PHP não tem botão (XR116 no app).
- **RHB33** — A agenda nunca mostra CID nem texto clínico: os eventos de
  afastamento são os da parte (a) sem CID (XR2, XR4, XR29); o app não
  acrescenta dado de saúde a título ou descrição.

### Y. Férias (RH5)

- **RHB34** — Lista "Férias" (`C/VacationController.php:7-26`,
  `V/vacations/index.php`; `vacations.view`): filtro de status, junta
  funcionário e departamento, `start_date DESC`, 20 por página; colunas
  Funcionario, Departamento ("-" sem setor), Inicio, Fim, Dias, Status (rótulo
  de `Vacation::STATUS_LABELS`, `M/Vacation.php:8-15`; selo verde para
  aprovada/em_gozo/concluida, vermelho rejeitada, amarelo solicitada, cinza
  planejada, :38); botão **Nova** com `vacations.create` (:5); o filtro de
  status ("Todos os status" + os seis valores com `ucfirst` do código cru —
  "Em_gozo", "Concluida" —, :15-16) e "Filtrar"; editar, aprovar e rejeitar
  aparecem juntos e **só** com `vacations.edit` em `planejada`/`solicitada`
  (:40-46), rejeitar com confirmação "Rejeitar estas ferias?" (:45); não há
  botão de excluir (a rota existe, RHB41); sem linhas, "Nenhum registro."
  (:30). Editar ou decidir férias inexistentes: "Férias não encontradas."
  (`C/VacationController.php:65`, :95).
- **RHB35** — Formulário (`V/vacations/form.php`; título "Novas Férias" /
  "Editar Férias", :3): Funcionario\*, Parcela (1-3), Abono pecuniario
  (0-10), Inicio e Fim do gozo\*, Per. aquisitivo início e fim, Status
  (planejada…concluida), Observacoes; o select de funcionários traz só os
  `ativo` no novo e na edição (`C/VacationController.php:31`, :66; PDR110 e
  XR107).
- **RHB36** — Gravar novo (`C/VacationController.php:38-59`): sem
  funcionário, início ou fim, "Preencha funcionário, data de início e fim.";
  sobreposição com férias do funcionário que não estejam `rejeitada` ou
  `concluida` (`M/Vacation.php:28-41`), "Já existem férias no período para
  este funcionário."; `INSERT`; bloco na agenda (RHB40); auditoria
  `AuditLog::campos('create', 'vacations', id, campos preenchidos,
{employee_id})` (U2); "Férias cadastradas.".
- **RHB37** — Coleta (`C/VacationController.php:184-199`): dias =
  `|fim − início| + 1` (mínimo 1; PDR107); período aquisitivo vazio vira
  início/fim do gozo; abono inteiro sem teto no servidor; parcela entre 1 e 3;
  status vazio vira `planejada` (sem conferir a lista; PDR106).
- **RHB38** — Atualizar (`C/VacationController.php:73-84`): grava sem
  conferir existência, sobreposição nem status (PDR106; XR108 no app), refaz
  o bloco, auditoria `update` sem detalhes, "Férias atualizadas.".
- **RHB39** — Aprovar/rejeitar (`C/VacationController.php:86-100`,
  `M/Vacation.php:43-80`): `aprovar` → `aprovada`, qualquer outro valor →
  `rejeitada`; grava `status`, `approved_by`, `approved_at`; as solicitações
  `pendente`/`em_analise` ligadas (`rh_requests.vacation_id`) recebem o mesmo
  status, a resposta e quem respondeu; avisa quem pediu (ou o usuário
  vinculado): título "Férias aprovada"/"Férias rejeitada", mensagem "Sua
  solicitação de férias (dd/mm/aaaa a dd/mm/aaaa) foi {status}.[ resposta]",
  link para a Minha Área (`#ferias`), tipo `success`/`warning`; o bloco da
  agenda só é refeito na aprovação (PDR108; XR110); auditoria `approve` com
  `{status}`; aviso "Férias aprovada." ou "Férias rejeitada.".
- **RHB40** — Bloco na agenda (`C/VacationController.php:201-213`): sem início
  ou fim, nada; apaga `title LIKE "Ferias: % [vac:{id}]"` e cria "Ferias:
  {nome} [vac:{id}]" (nome vazio vira "Funcionario") na data de início, sem
  hora nem descrição, `compromisso`, cor `#6610f2`, `created_by`. Evento de
  um dia só (DR118).
- **RHB41** — Excluir (`C/VacationController.php:102-112`,
  `vacations.delete`): apaga da agenda `title LIKE 'Ferias:%{id}%' AND
event_type = 'compromisso'` (PDR105: leva blocos de **outras** férias),
  apaga a linha, auditoria `delete`, "Férias excluídas.". O PHP não tem botão
  que chame a rota (nenhuma view a usa). No app, só o bloco dessa férias
  (XR109, DR109) e um botão "Excluir" no formulário de edição para quem tem
  `vacations.delete` (DR134, XR119).
- **RHB42** — Serviço do pedido do funcionário (tela da parte c;
  `C/VacationController.php:120-182`): exige o vínculo ("Seu usuário não está
  vinculado a um funcionário."); mensagens, na ordem: "Informe as datas de
  início e fim das férias.", "A data final deve ser posterior à inicial.", "As
  férias não podem começar em data passada.", "O período não pode exceder 30
  dias.", "Dias de gozo + dias vendidos não podem exceder 30.", "Você já
  possui férias (solicitadas ou aprovadas) nesse período."; período aquisitivo
  padrão `somarMeses(início, −12)` a início (D1: 29/02 → 28/02 do ano
  anterior); transação com a `rh_vacations` (`solicitada`) e a `rh_requests`
  (assunto "Férias: dd/mm/aaaa a dd/mm/aaaa (N dias)"); falha, "Não foi
  possível registrar a solicitação. Tente novamente."; auditoria `request`
  com `{request_id}`; aviso aos responsáveis (serviço da parte c,
  `EmployeeRequest::notifyResponders`); "Solicitação de férias enviada para
  aprovação do RH.". A parte (b) porta o serviço; a (c) só põe a tela.
- **RHB43** — Decisão pela tela Solicitações (`C/RequestController.php:54-56`,
  parte c): chama a mesma decisão (RHB39) mas não refaz o bloco da agenda
  (PDR109). No app, a decisão é um serviço só que sempre sincroniza a agenda
  (XR110); a (c) chama esse serviço.

### Z. Escalas (RH6)

- **RHB44** — Semana por setor (`C/ShiftController.php:7-29`,
  `V/shifts/index.php`): título "Escalas de Plantao" (:2) e o link "Escala
  mensal (lista de presença)" (:3-5); "Departamento" ("Selecione o
  departamento" + os setores **ativos**, que envia ao trocar, :11-17) é
  obrigatório para listar — sem ele, "Selecione um departamento acima para
  ver as escalas." (:90); `week` começa na **data pedida** (`Sanitize::date`,
  sem normalizar para a segunda-feira) e, sem ela, na segunda-feira desta
  semana (`strtotime('monday this week')`, semana ISO); vai até + 6 dias,
  mostrada "dd/mm - dd/mm/aaaa" com setas de −7 e +7 dias (:20-23); colunas
  Funcionario, Data, Horario ("HH:MM - HH:MM"), Template (selo na cor do
  modelo, "-" sem modelo), Tipo (`ucfirst`), Status (`ucfirst` com `_` →
  espaço; selo verde realizado, vermelho falta, amarelo troca_pendente) e
  remover (:66-82); sem linhas, "Nenhuma escala na semana selecionada."
  (:69); ordem `shift_date, start_time` (`M/Shift.php:7-19`).
- **RHB45** — Adicionar (`shifts.create`; quadro "Adicionar escala", :31-59):
  Funcionario ("Selecione" + os `ativo` do setor, :17, :37-40), Data (padrão:
  o início da semana mostrada, :42), Inicio e Fim (padrão 07:00 e 19:00,
  :43-44), Template ("Nenhum" + modelos ativos por nome, :46-50), Tipo
  (Regular, Extra, Sobreaviso, Cobertura, :55); o setor vai oculto (:34). A
  gravação lê `notes` (`C/ShiftController.php:54`), mas o formulário não tem
  o campo. Sem os obrigatórios, "Preencha todos os campos obrigatorios."
  (:42); conflito (`M/Shift.php:35-43`: mesmo funcionário e dia,
  `start_time < fim` e `end_time > início`, fora `falta` e `trocado`),
  "Conflito: funcionario ja tem escala neste horario." (:46) — nos dois erros
  volta para o setor sem a semana; auditoria `create`; "Escala cadastrada.";
  volta para o setor com `week` = a data da escala (a semana mostrada passa a
  começar nela, RHB44). Início igual ao fim é gravado como plantão de 24 h
  (o catálogo semeado tem o modelo "Plantonista 24h"); o app também aceita
  e conta o conflito sobre as 24 h, no dia e no início do dia seguinte
  (XR112; revisão 1, fid1-02).
- **RHB46** — Remover (`shifts.delete`; :61-72): "Escala removida.";
  auditoria `delete`; inexistente também diz sucesso (PDR115; XR117).
- **RHB47** — Pedir troca (:74-86): só login + a porta `shifts.view`; recebe
  `shift_id` e `swap_employee_id`; "Escala nao encontrada."; grava `status`
  `troca_pendente` e `swap_with_id` = **id do funcionário** (a coluna guarda
  um funcionário, não uma escala); auditoria `swap_request`; "Solicitacao de
  troca enviada para aprovacao."; não há tela que chame (PDR111; XR111).
- **RHB48** — Aprovar troca (`shifts.edit`; :88-102): só em
  `troca_pendente`, senão "Troca invalida."; `employee_id = swap_with_id`,
  `status` `trocado`, `swap_with_id` nulo; auditoria `swap_approved`; "Troca
  aprovada." (PDR112; XR111).
- **RHB49** — `events` (JSON, :104-131) não é chamado por nenhuma tela; não
  é portado (DR111).
- **RHB50** — Escala mensal e impressão (:133-297, `V/shifts/monthly.php`,
  `V/shifts/monthly_print.php`): `mes` em `^\d{4}-\d{2}\z` com ano ≥ 1900 e
  mês 1-12, senão o mês corrente (D11); "Setor" com "Todos os setores" (0) e
  os ativos — o setor é **opcional**: sem ele entram todos os funcionários
  (:184); funcionários `ativo` ou `afastado` não anonimizados, por nome, com o
  selo "afastado" e o nome do setor embaixo (:93-94); setas mês anterior /
  "Este mês" / próximo mês (:22-26); uma coluna por dia com o número e a
  inicial do dia da semana (S T Q Q S S D, fim de semana sombreado, :75-82);
  célula **P** (plantão de qualquer situação, na cor do modelo, com
  "{modelo ou Plantão} HH:MM–HH:MM" no `title`; com dois no dia vale o
  "primeiro" que a consulta devolver, sem `ORDER BY`, :196-208 — PDR120),
  **F** (férias `aprovada`/`em_gozo`/`concluida`, datas com `COALESCE` para o
  período aquisitivo) ou **A** (afastado entre `leave_date` — ou o dia 1 do
  mês, se vazio — e `return_date` — ou o fim do mês, se vazio; :240-262), na
  prioridade P > F > A; os plantões entram sem filtro de setor (a cobertura em
  outro setor aparece na linha da pessoa, :190-195); três colunas finais com
  os totais P, F e A (F e A vazios quando zero, :111-113); legenda P Plantão ·
  F Férias · A Afastado · · Folga (:59-64); rótulo "setembro de 2026"
  (`mesPorExtenso`, :299) e "· {setor}" ou "· todos os setores" (:19);
  impressão (`monthly_print`, sem o layout do portal) com o nome da marca,
  "Escala de plantão · {mês} · {setor ou Todos os setores}", título da página
  "Escala de plantão — {mês}[ — {setor}]", "Emitido em dd/mm/aaaa HH:MM" e a
  impressão automática ao carregar; sem funcionários, "Nenhum funcionário
  ativo neste setor para {mês}." (monthly :67, print :61). Botões "Ver" e
  "Imprimir" (nova aba, :49-53) para quem vê. No app, sem setor a escala
  entra nas vagas das leituras pesadas (XR126) e a folha impressa mantém os
  fundos sem "Gráficos de fundo" (XR130).
- **RHB51** — Modelos (`rh_shift_templates`; `M/ShiftTemplate.php:7`): nome,
  horas de trabalho e de descanso, cor e ativo; só leitura (lista do select);
  o PHP não tem tela (cadastro por SQL; DR111).
- **RHB52** — Situações (`agendado`, `confirmado`, `realizado`, `falta`,
  `troca_pendente`, `trocado`) e tipos (`regular`, `extra`, `sobreaviso`,
  `cobertura`) do `sql/modules/rh.sql`, com os selos de
  `V/shifts/index.php:77`.

### AA. Vacinação (RH7)

- **RHB53** — Painel "Vacinas dos funcionários" (`C/VaccineController.php:22-60`,
  `V/vaccines/index.php`; `vaccines.view`): botões "Solicitações" com o selo
  "N p/ validar" (solicitações `enviada`, :8-9), "Catálogo" (só com
  `vaccines.config`, :10) e "Solicitar renovações" (`vaccines.edit`, com a
  confirmação "Enviar solicitação de renovação a TODOS os funcionários com
  vacinas vencidas ou vencendo?", :11-15); seis cartões com os totais por
  situação (Vencida, Vencendo, Esquema incompleto, Pendente, Em dia, Não
  respondedor), cada um link para o filtro (:20-25); filtros Status ("Todos"
  - os sete rótulos), Vacina ("Qualquer" + o catálogo ativo) e Departamento
    ("Todos" + os setores ativos) (:27-36); funcionários `ativo`, por nome
    (link para a ficha na aba Vacinas, setor embaixo); uma coluna por vacina
    ativa com `applies_to_all = 1` (nome cortado em 14 caracteres com "…",
    nome inteiro no `title`, :3, :42) e a coluna "Outras" (quantas vacinas
    `applies_to_all = 0` fora de `nao_aplica`, ou "—"); a célula mostra o
    símbolo da situação (✓ em dia, ! vencendo, ✗ vencida, n/n incompleta, —
    pendente, n/a, NR) com o rótulo e " · válida até dd/mm/aaaa" no `title` e o
    selo "validar" quando há comprovante não verificado (:50); o filtro por
    vacina mantém a linha se a vacina tem a situação pedida; sem vacina, se o
    funcionário tem alguma vacina na situação (:41-46); os totais contam todos
    os funcionários antes do filtro; legenda (:57); sem linhas, "Nenhum
    funcionário com esses filtros." (:55).
- **RHB54** — Solicitações (`C/VaccineController.php:62-73`,
  `M/VaccineRequest.php:116-130`, `V/vaccines/requests.php`): título
  "Solicitações de vacina", voltar "Painel de vacinas"; filtro Status
  ("Todas" + os rótulos); até 300 linhas, ordem `FIELD(status, enviada,
aberta, concluida, cancelada), created_at DESC`; colunas Funcionário (link,
  setor embaixo), Vacina, Tipo ("Renovação" ou "Regularização", com
  "automática" quando sem `requested_by`), Prazo (dd/mm/aaaa ou "—"), Status
  ("Aguardando o funcionário", "Comprovante enviado — validar", "Concluída",
  "Cancelada"), "Aberta em" (dd/mm/aaaa HH:MM) e cancelar (`vaccines.edit`, só
  `aberta`/`enviada`, confirmação "Cancelar esta solicitação?"); sem linhas,
  "Nenhuma solicitação." (:33).
- **RHB55** — Motor de situação (`M/Vaccine.php:143-400` e auxiliares
  :401-655; constantes :35-66): `computeDates`, `evaluate` (só registros
  verificados; dispensa → `nao_aplica`; sorologia reagente → `em_dia`; V10
  intervalo mínimo com folga de 4 dias; segunda série; `nao_respondedor`;
  sem doses → `pendente` ou `nao_aplica`; `incompleta` pelo próximo prazo;
  sorologia 30 dias depois; esquema prévio; validade com janela de 60 dias ou
  180 nos reforços ≥ 60 meses), `evaluateEmployee` (ativos e inativos com
  registros), `addDays`, `addMonths` (= `somarMeses`), listas de dias.
  Paridade **total** com o golden `vacina.json` (2 576 casos, seis datas de
  referência) e com as 11 saídas V10 do `excecoes.json` antes do D; V3 (4
  casos: última dose sem data → `pendente` com a nota "Última dose sem data:
  confira o comprovante.") e V6 (1 caso: reforço negativo → `max(0, …)`)
  existem só no app, num arquivo de divergências do lado TS (como o da
  Enfermagem). V1, V2, V7–V10, V13, V14, D2 e D6 ficam.
- **RHB56** — Registrar (`C/VaccineController.php:75-165`; `vaccines.edit`):
  tipos dose, dispensa, sorologia, esquema prévio; mensagens "Vacina ou
  funcionário inválido.", "Informe a data.", "Informe o resultado da
  sorologia.", a da sorologia sem associação no catálogo (:105) e a do
  esquema prévio repetido (:113); número da dose = registros + 1 (0 a 20);
  datas pelo catálogo (`computeDates`) ou validade informada; tetos
  `dose_label` 40, `batch` 60, `manufacturer` 80, `reason` 200 (padrão
  "Dispensa"/rótulo), `notes` 2000; comprovante recusado, "Comprovante
  recusado: {erro}" (:132); `verified = 1`; fecha as solicitações resolvidas
  (:341-357); auditoria `create`/`employee_vaccines` (XR115: sem o `kind`);
  "Registro de vacina salvo.".
- **RHB57** — Validar/recusar comprovante (:167-197): inexistente, "Registro
  não encontrado."; recusar apaga arquivo e registro, devolve as solicitações
  para `aberta` (sem `employee_vaccine_id`), auditoria `reject`, "Comprovante
  recusado; a solicitação voltou a aguardar o funcionário."; validar recalcula
  aplicação, dose e validade, grava `verified = 1` e `verified_by`, auditoria
  `verify`, "Comprovante validado.". O PHP recusa (apaga) qualquer registro,
  validado ou lançado pelo RH, só com `vaccines.edit` (PDR123), e a
  solicitação não volta para `aberta` porque o `UPDATE` vem depois do
  `DELETE` e a FK já zerou o `employee_vaccine_id` (PDR130). No app, recusar
  só vale para comprovante pendente (`verified = 0`; validado → 409 "Só
  comprovante pendente pode ser recusado.", XR122) e a solicitação volta
  antes de apagar o registro (XR131).
- **RHB58** — Excluir registro (`vaccines.delete`; :199-215): apaga o arquivo e
  a linha, auditoria `delete`, "Registro excluído.".
- **RHB59** — Pedir comprovante (:217-234; `M/VaccineRequest.php:49-99`):
  "Vacina ou funcionário inválido."; mensagem até 2000; prazo opcional;
  `INSERT` e aviso ao funcionário: título "Vacina pendente: {vacina}" ou
  "Renovação de vacina: {vacina}", mensagem "O RH solicita o comprovante de
  vacinação[ até dd/mm/aaaa].[ mensagem]", link Minha Área (aba vacinas),
  tipo `warning`; e-mail pela **fila** (`MailQueue::enqueue`) se o e-mail for
  real: assunto "[RH] " + título, corpo "Olá, {nome}." + mensagem + "Envie o
  comprovante pela Minha Área (aba Vacinas) do portal."; marca `notified_at`;
  auditoria `request`; "Solicitação enviada ao funcionário.". A conferência
  da solicitação aberta e o `INSERT` não têm trava no PHP (PDR124); no app
  ficam numa transação com trava por funcionário, e o aviso e o e-mail saem
  depois do `COMMIT`, só para a solicitação nova (XR123); a reconferência,
  depois da trava, é uma leitura que trava (`FOR UPDATE`), também quando a
  chamada vem de dentro da transação da rotina (XR132).
- **RHB60** — Pedir a todos (:236-258): para o funcionário dado ou todos os
  `ativo`; alvo = `vencida`/`vencendo` (ou também `pendente`/`incompleta` com
  "incluir pendentes"); pula quem já tem solicitação aberta; tipo `renovacao`
  ou `pendente`; auditoria `request_all` com `{count, employee_id}`; "N
  solicitação(ões) enviada(s).". No app, uma execução por vez no banco (409
  "Já há um pedido a todos em andamento. Aguarde e confira as
  solicitações.") e N conta só as solicitações novas (XR124).
- **RHB61** — Cancelar (:260-270): só `aberta`/`enviada` passam a `cancelada`
  com quem e quando; auditoria `cancel`; "Solicitação cancelada.".
- **RHB62** — Serviço do envio pelo funcionário (tela da parte c; :275-320):
  data futura ou vacina ausente, "Informe a vacina e a data de aplicação (não
  pode ser futura)."; sem arquivo, "Anexe o comprovante (foto do
  cartão/carteira ou PDF)."; registro não verificado
  (`submitted_by_employee = 1`); solicitação aberta → `enviada`; aviso ao RH
  "Comprovante de vacina para validar: {vacina}" / "{nome} enviou o
  comprovante."; "Comprovante enviado. O RH vai validar o registro.".
- **RHB63** — Catálogo (`vaccines.config`; :359-470, `V/vaccines/catalog.php`):
  lista por `sort_order, name`; formulário "Editar vacina"/"Adicionar outra
  vacina" (:28); nome obrigatório (até 120, "Informe o nome da vacina."),
  categoria (padrão `recomendada`; rótulos de `M/Vaccine.php:52-56`), listas
  de dias validadas ("{rótulo}: use dias separados por vírgula, um por dose
  (ex.: 0,30,180)."), doses 1 a 10, chave ASCII de até 36 + sufixo; "Vacina
  atualizada." / "Vacina adicionada ao catálogo." / "Não foi possível
  adicionar a vacina (nome já existente?)."; alternar ativo sem aviso;
  excluir com registros ou solicitações, "Esta vacina tem registros ou
  solicitações de funcionários — inative em vez de excluir.", senão "Vacina
  removida do catálogo."; auditorias `create`/`update`/`toggle`/`delete`.
- **RHB64** — Aba Vacinas da ficha (`V/employees/_vaccines_tab.php`;
  `C/EmployeeController.php:321-322`; `employees.view` + `vaccines.view`: a
  aba só existe dentro da ficha, que exige `employees.view`, e só aparece com
  `vaccines.view`; revisão 1, seg1-01): situação por vacina,
  histórico recolhível, selo "validar" no comprovante enviado pelo
  funcionário (:74), botões de pedir (um e todos, :12-13, :80) e a lista
  "Solicitações" (:120).
- **RHB65** — Rotina de vacinas (`cron/check_vaccines.php:20-69`): todos os
  funcionários `ativo` (com o usuário vinculado, se houver: `LEFT JOIN
rh_user_profile`), o catálogo ativo e os registros de todos de uma vez;
  para cada vacina `vencendo`/`vencida` com última dose, pula se a marca da
  dose (`alert_notified_at` para vencendo, `expired_notified_at` para vencida)
  já existe; título "Vacina vencendo: "/"Vacina vencida: " + vacina; mensagem
  ao RH "{nome} — {vacina} vence em dd/mm/aaaa." / "… venceu em dd/mm/aaaa."
  (sem validade: "{nome} — {vacina}: " + a nota ou "confira o registro da
  última dose."), para cada usuário com `vaccines.edit` (link ficha
  `#tabVacinas`, tipo `info` vencendo / `warning` vencida); ao funcionário
  vinculado: "Sua vacina {vacina} vence em dd/mm/aaaa. Envie o comprovante da
  renovação pela Minha Área." (ou "venceu em", ou "precisa ser conferida pelo
  RH"), link Minha Área aba vacinas, `warning`; marca a dose; abre a
  renovação automática (`renovacao`, sem `requested_by`, mensagem
  "Renovação automática por vencimento.", prazo = validade) se não houver
  solicitação aberta — e essa abertura avisa o funcionário de novo e enfileira
  o e-mail como RHB59; saída "Avisos gerados: N. Solicitações de renovação
  abertas: M." (N conta só os avisos ao RH); erro: "ERRO em check_vaccines:
  {mensagem}" e `error_log`. Executa a cada hora, depois de vencimentos
  (RHB27).

### AB. Auditoria, anonimização e endereços antigos

- **RHB66** — Auditoria da parte (b): `expirations`
  create/update(campos)/delete, `schedules` create/update/delete,
  `vacations` create(campos)/update/approve/delete/request, `shifts`
  create/delete/swap_request/swap_approved, `employee_vaccines`
  create/verify/reject/delete, `vaccine_requests`
  request/request_all/cancel, `vaccines` create/update/toggle/delete. No app:
  só ids e nomes de campos (U2; XR115), sem texto livre, sem CID, sem o tipo
  do registro de vacina.
- **RHB67** — Endereços antigos (tradutor): `?m=rh&page=expirations`
  [`&action=create|edit&id=N|export`], `page=schedules`
  [`&action=create&date=…|edit&id=N`], `page=vacations`
  [`&action=create|edit&id=N`], `page=shifts`
  [`&department=N&week=AAAA-MM-DD`], `page=shifts&action=monthly`
  [`&mes=AAAA-MM&department=N`] e `monthly_print`, `page=vaccines`
  [`&action=requests&status=…`], `page=employees&action=show&id=N#tabVacinas`
  e a aba `vaccines` da Administração; destinos na §21.3.

---

## 21. Superfície nova da parte (b)

### 21.1 API autenticada — `{BASE_PATH}/api/rh/...`

Todas exigem sessão e CSRF nas gravações (como a parte a). Esta tabela é o
desenho da especificação; desde a construção (§29) a tabela que vale é a da
§3.1, conferida contra as rotas registradas pelo
`unidade/porte-rh-superficie.test.ts`.

| Método e caminho                          | Porta                                            | Requisitos                                                 |
| ----------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------- |
| `GET /vencimentos`                        | `expirations.view`                               | RHB7–RHB11 (filtros `busca`, `tipo`, `status`, `p`), XR129 |
| `GET /vencimentos/opcoes`                 | `expirations.create` ou `expirations.edit`       | RHB12, RHB15, XR107                                        |
| `GET /vencimentos/exportar`               | `expirations.export`                             | RHB18, XR128                                               |
| `GET /vencimentos/:id`                    | `expirations.edit`                               | RHB15 (com o histórico)                                    |
| `POST /vencimentos`                       | `expirations.create`                             | RHB13, RHB14 (multipart), XR127                            |
| `PUT /vencimentos/:id`                    | `expirations.edit`                               | RHB16 (multipart), XR127                                   |
| `DELETE /vencimentos/:id`                 | `expirations.delete`                             | RHB17                                                      |
| `GET /agenda/eventos`                     | `schedules.view`                                 | RHB29 (`inicio`, `fim`)                                    |
| `GET /agenda/opcoes`                      | `schedules.create` ou `schedules.edit`           | RHB30, XR107                                               |
| `GET /agenda/:id`                         | `schedules.edit`                                 | RHB31                                                      |
| `POST /agenda`                            | `schedules.create`                               | RHB30, XR127                                               |
| `PUT /agenda/:id`                         | `schedules.edit`                                 | RHB31, XR114, XR127                                        |
| `DELETE /agenda/:id`                      | `schedules.delete`                               | RHB32, XR116                                               |
| `GET /ferias`                             | `vacations.view`                                 | RHB34                                                      |
| `GET /ferias/opcoes`                      | `vacations.create` ou `vacations.edit`           | RHB35, XR107                                               |
| `GET /ferias/:id`                         | `vacations.edit`                                 | RHB35                                                      |
| `POST /ferias`                            | `vacations.create`                               | RHB36, RHB37, RHB40                                        |
| `PUT /ferias/:id`                         | `vacations.edit`                                 | RHB38, XR108                                               |
| `POST /ferias/:id/decisao`                | `vacations.edit`                                 | RHB39, XR110, XR125                                        |
| `DELETE /ferias/:id`                      | `vacations.delete`                               | RHB41, XR109                                               |
| `GET /escalas`                            | `shifts.view`                                    | RHB44 (`departamento`, `semana`)                           |
| `GET /escalas/modelos`                    | `shifts.view`                                    | RHB51                                                      |
| `POST /escalas`                           | `shifts.create`                                  | RHB45, XR112                                               |
| `DELETE /escalas/:id`                     | `shifts.delete`                                  | RHB46                                                      |
| `POST /escalas/:id/troca`                 | `shifts.view` + dono da escala, ou `shifts.edit` | RHB47, XR111                                               |
| `POST /escalas/:id/troca/aprovar`         | `shifts.edit`                                    | RHB48, XR111                                               |
| `GET /escalas/mensal`                     | `shifts.view`                                    | RHB50 (`mes`, `departamento`), XR126                       |
| `GET /vacinas`                            | `vaccines.view`                                  | RHB53, XR126                                               |
| `GET /vacinas/solicitacoes`               | `vaccines.view`                                  | RHB54                                                      |
| `GET /funcionarios/:id/vacinas`           | `employees.view` + `vaccines.view`               | RHB64                                                      |
| `POST /vacinas/registros`                 | `vaccines.edit`                                  | RHB56 (multipart)                                          |
| `POST /vacinas/registros/:id/validacao`   | `vaccines.edit`                                  | RHB57, XR122, XR131                                        |
| `DELETE /vacinas/registros/:id`           | `vaccines.delete`                                | RHB58                                                      |
| `POST /vacinas/solicitacoes`              | `vaccines.edit`                                  | RHB59, XR123                                               |
| `POST /vacinas/solicitacoes/lote`         | `vaccines.edit`                                  | RHB60, XR124                                               |
| `POST /vacinas/solicitacoes/:id/cancelar` | `vaccines.edit`                                  | RHB61                                                      |
| `GET /config/vacinas`                     | `vaccines.config`                                | RHB63                                                      |
| `POST /config/vacinas`                    | `vaccines.config`                                | RHB63                                                      |
| `PUT /config/vacinas/:id`                 | `vaccines.config`                                | RHB63, XR118                                               |
| `POST /config/vacinas/:id/alternar`       | `vaccines.config`                                | RHB63                                                      |
| `DELETE /config/vacinas/:id`              | `vaccines.config`                                | RHB63                                                      |

A rota de arquivos da parte (a) (`GET /arquivos/:tipo/:id`) passa a servir
`expiration` (`expirations.view`, RHB4) e `vaccine` (`vaccines.view` ou o
próprio funcionário, RHB5): a porta da rota deixa de ser só
`employee_documents.view ou certificates.view` e vira a lista das chaves dos
tipos, com a decisão final por tipo dentro da rota (como no PHP).

Serviços sem rota nesta parte (a tela é da parte c, que registra a rota da
Minha Área): `pedirFerias` (RHB42), `pedirTrocaDeEscala` pelo funcionário
(RHB47), `enviarComprovanteDeVacina` (RHB62), `decidirFerias` chamado pela
tela Solicitações (RHB43).

### 21.2 Rotas da web — `{BASE_PATH}/...`

| Rota                                                               | Tela                                                                         |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `/rh/vencimentos`, `/rh/vencimentos/novo`, `/rh/vencimentos/:id`   | lista, novo (com `?funcionario=`), editar com histórico                      |
| `/rh/agenda`, `/rh/agenda/novo`, `/rh/agenda/:id`                  | calendário do mês (`?mes=AAAA-MM`) e a lista do mês; novo (`?data=`); editar |
| `/rh/ferias`, `/rh/ferias/nova`, `/rh/ferias/:id`                  | lista (`?status=`), nova, editar                                             |
| `/rh/escalas`, `/rh/escalas/mensal`, `/rh/escalas/mensal/imprimir` | semana por setor; escala mensal; impressão                                   |
| `/rh/vacinas`, `/rh/vacinas/solicitacoes`                          | painel; solicitações                                                         |
| aba `vaccines` da Administração do RH                              | catálogo (mesma tela das abas da parte a)                                    |
| aba Vacinas de `/rh/funcionarios/:id`                              | situação, histórico, pedir, validar                                          |

### 21.3 Endereços antigos → destino

A coluna "Antigo" é a consulta de `index.php?m=rh&…`; colchetes marcam o que é
opcional. O teste é o `diferencial/rh-tradutor.test.ts`.

| Antigo (`index.php?m=rh&…`)                                                     | Novo                                                                     |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `page=expirations` (com filtros e `p`)                                          | `/rh/vencimentos` com os mesmos filtros                                  |
| `page=expirations&action=create[&employee_id=N]`                                | `/rh/vencimentos/novo[?funcionario=N]`                                   |
| `page=expirations&action=edit&id=N` (link dos avisos)                           | `/rh/vencimentos/N`                                                      |
| `page=expirations&action=export`                                                | `/rh/vencimentos` (o CSV é um botão; não se baixa por link antigo)       |
| `page=schedules`, `…&action=create&date=D`, `…&action=edit&id=N`                | `/rh/agenda`, `/rh/agenda/novo?data=D`, `/rh/agenda/N`                   |
| `page=vacations[&status=S]`, `…&action=create`, `…&action=edit&id=N`            | `/rh/ferias[?status=S]`, `/rh/ferias/nova`, `/rh/ferias/N`               |
| `page=shifts[&department=N&week=D]`                                             | `/rh/escalas?departamento=N&semana=D`                                    |
| `page=shifts&action=monthly[&mes=M&department=N]`                               | `/rh/escalas/mensal?mes=M&departamento=N`                                |
| `page=shifts&action=monthly_print[…]`                                           | `/rh/escalas/mensal/imprimir?…`                                          |
| `page=vaccines`, `…&action=requests&status=S`                                   | `/rh/vacinas`, `/rh/vacinas/solicitacoes?status=S`                       |
| `page=vaccines&action=catalog[&id=N]` (rota GET do roteador, conferência final) | a aba `vaccines` da Administração do RH (`/admin/rh/vacinas[?editar=N]`) |
| `page=employees&action=show&id=N#tabVacinas` (link dos avisos)                  | `/rh/funcionarios/N` na aba Vacinas                                      |
| `page=admin…&tab=vaccines`                                                      | a aba `vaccines` da Administração do RH                                  |

### 21.4 Comando da tarefa

Nenhum comando novo: `dist/tarefas.js rh-rotina` ganha os passos
`vencimentos` e `vacinas`, nesta ordem, antes de `limpeza` (o de
`aniversarios` é da parte c). Mesma trava e mesmo timer (`*-*-* *:05:00`). A
saída (o journal) leva, por passo, as contagens e uma linha com os ids; o
registro da tarefa guarda só os números, porque o esquema do núcleo não
aceita texto (§29.2) (RHB27, XR105):
`vencimentos` — `{proximos, vencidos, conselhos, notificacoes, emails,
ignoradosPorMarca, comErro}` e os ids dos vencimentos marcados; `vacinas` —
`{avaliados, avisos, renovacoesAbertas, ignoradosPorMarca, comErro}` e os ids
das doses marcadas. Passo com erro marca a rodada como `falha` (sai com
código 1), como a limpeza.

### 21.5 Divergências deliberadas da parte (b) — resumo

Cada uma com o teste que a prova (detalhe na §23):

| XR    | Em uma linha                                                                                          | Teste que prova                                                         |
| ----- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| XR101 | situação do vencimento pela data, sem hora (lista e CSV iguais)                                       | unidade da situação + integração da lista e do CSV com relógio fixo     |
| XR102 | e-mail de vencimento pela fila, um por aviso novo                                                     | rotina: linhas da fila × avisos; `mail.enabled` desligado não enfileira |
| XR103 | aviso do conselho por funcionário × conselho × janela                                                 | rotina com dois funcionários no mesmo dia                               |
| XR104 | reserva atômica da marca antes de avisar                                                              | duas rotinas ao mesmo tempo, avisos sem repetição                       |
| XR105 | registro e saída da rotina só com ids e contagens                                                     | rotina com nomes de marcador: nada deles no registro nem na saída       |
| XR106 | agenda sem FullCalendar (grade do mês e lista)                                                        | e2e da agenda sob a CSP do app                                          |
| XR107 | valor inativo nos formulários da parte (b)                                                            | integração: gravado inativo aceito, novo inativo recusado               |
| XR108 | férias validadas no cadastro e na edição                                                              | integração dos 422 e 404                                                |
| XR109 | excluir férias apaga só o bloco dela                                                                  | fluxo: blocos de outras férias continuam                                |
| XR110 | decisão de férias sempre sincroniza a agenda                                                          | fluxo: rejeitar tira o bloco; aprovar pela Solicitações cria            |
| XR111 | troca de escala só da própria escala ou com `shifts.edit`                                             | integração: 403 para escala alheia; aprovar confere conflito            |
| XR112 | conflito considera plantão que vira o dia; horários e tipo validados                                  | unidade do conflito + integração                                        |
| XR113 | falha do anexo do vencimento é erro                                                                   | integração (anexo recusado → 422, nada gravado)                         |
| XR114 | editar vencimento/compromisso valida e dá 404                                                         | integração                                                              |
| XR115 | auditoria sem o tipo do registro de vacina e sem texto livre                                          | integração lendo `audit_log`                                            |
| XR116 | botão Excluir no compromisso                                                                          | e2e                                                                     |
| XR117 | excluir inexistente dá 404                                                                            | integração                                                              |
| XR118 | salvar vacina inexistente do catálogo dá 404                                                          | integração                                                              |
| XR119 | botão Excluir nas férias                                                                              | e2e + integração (blocos de outras férias ficam)                        |
| XR120 | escala mensal com plantão do dia determinístico                                                       | unidade com dois plantões no mesmo dia                                  |
| XR122 | recusar só comprovante pendente                                                                       | `rh-parte-b-revisao1` (seg1-02)                                         |
| XR123 | pedido de comprovante atômico por funcionário (completada pela XR132)                                 | `rh-parte-b-revisao1` (seg1-03)                                         |
| XR124 | "Pedir a todos" uma execução por vez, contando só as novas                                            | `rh-parte-b-revisao1` (carga1-01); `implantacao.test.ts` (Nginx)        |
| XR125 | resposta da decisão de férias com teto em bytes; aviso cortado                                        | `rh-parte-b-revisao1` (seg1-04)                                         |
| XR126 | painel de vacinas e escala mensal sem setor em vagas                                                  | `rh-parte-b-revisao1` (carga1-02)                                       |
| XR127 | emissão ≤ vencimento; fim do compromisso depois do início (revista pela XR133)                        | `rh-parte-b-revisao1` (web1-07); e2e `aparencia-rh-parte-b`             |
| XR128 | CSV dos vencimentos com as fórmulas neutralizadas                                                     | `rh-parte-b-fluxos` (fid1-03)                                           |
| XR129 | busca da lista de vencimentos literal                                                                 | `rh-parte-b-fluxos` (fid1-04)                                           |
| XR130 | folha da escala mensal impressa com os fundos                                                         | e2e `aparencia-rh-parte-b` (PDF sem gráficos de fundo)                  |
| XR131 | recusar comprovante reabre a solicitação                                                              | `rh-parte-b-revisao1` (seg1-02)                                         |
| XR132 | reconferência da solicitação de vacina com leitura que trava, também dentro da rotina                 | `rh-parte-b-correcoes` (seg1-03)                                        |
| XR133 | compromisso que passa da meia-noite com "Termina no dia seguinte"; registro antigo invertido editável | `rh-parte-b-correcoes` (web1-07); e2e `rh-parte-b-correcoes`            |
| XR134 | validar comprovante recusado ou excluído no meio responde 404, sem auditar                            | `rh-parte-b-fechamento` (conferência final)                             |

---

## 22. Decisões da parte (b) (padrão a confirmar pelo dono)

Cada uma escrita para ser trocada sem refazer o resto.

| DR    | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Por quê / como trocar                                                                                                                                                                            |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DR101 | Situação do vencimento (lista, CSV, ficha) pela regra DR6: data de São Paulo sem hora; `vencido` só depois do dia; "Vence em {N}d" com N = dias de calendário até a data (hoje = 0, amanhã = 1).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | O PHP mistura hora e data (PDR101, PDR102). Uma função só (`situacaoDoVencimento`) usada pelas três telas.                                                                                       |
| DR102 | CSV exporta tudo, sem os filtros da tela, como o PHP; teto de linhas (padrão XR13 da parte a).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Para exportar com os filtros, basta passar os filtros da lista à consulta do CSV.                                                                                                                |
| DR103 | Editar o vencimento não zera `notified_at`/`notified_expired_at`; a limpeza (RHA103) zera as marcas dos renovados, como no PHP.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Paridade; zerar na edição seria outra divergência.                                                                                                                                               |
| DR104 | Aviso do conselho: **um por destinatário × funcionário × janela**, a janela sendo os 30 dias antes da validade do conselho (`council_expiry − 30` até `council_expiry`): o aviso sai se o destinatário ainda não tem notificação do módulo `rh` com esse título e esse link criada desde o início da janela; não sai se o funcionário já tem vencimento `conselho_regional` com a mesma data **que já avisou** (`notified_at` preenchido) **ou que avisa nesta janela** (`alert_days ≥ 30`, `RH.DIAS_AVISO_CONSELHO`): aí o aviso genérico RHB23 cobre, com o link para o vencimento — é o "avisado em dobro" do cadastro, RHA55, mais a rotina; com `alert_days` menor e ainda sem aviso, o aviso do conselho sai, com o link do vencimento (revisão 1, fid1-01: a cobertura só pela data deixava o funcionário sem aviso do conselho até o vencimento avisar, `alert_days` dias antes); o título fica o do PHP; o link vai para o vencimento `conselho_regional` do funcionário quando existe, senão para a ficha. Sem coluna nova: a própria `notifications` deduplica. Renovar o conselho para outra data abre outra janela (outro aviso). A limpeza das notificações lidas (RHA102) pode apagar a marca dentro da janela e repetir o aviso uma vez (registrado; o PHP repetia todo dia depois do primeiro).                                                                                         | Atende o padrão do dono (um aviso por funcionário × conselho × janela, link para o vencimento) e corrige o PDR103. Para voltar ao PHP, a chave de deduplicação vira (destinatário, título, dia). |
| DR105 | Título igual para todos os avisos de conselho (como o PHP); a mensagem diferencia o funcionário.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | O título não entra mais na deduplicação (DR104).                                                                                                                                                 |
| DR106 | E-mail de vencimento pela fila do núcleo, um por destinatário e aviso novo, depois de gravar o aviso e a marca, na mesma transação; respeita `mail.enabled`; assunto e corpo do PHP (RHB23/RHB24); destinatário sem e-mail válido só recebe o aviso.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | XR102. Para desligar o e-mail, basta não enfileirar.                                                                                                                                             |
| DR107 | Reserva da marca por linha: `UPDATE … SET notified_at = NOW() WHERE id = ? AND notified_at IS NULL` (idem `notified_expired_at` e as marcas das doses); só quem afetou 1 linha avisa e enfileira, na mesma transação. As marcas já gravadas pelo PHP (na virada) são respeitadas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | XR104.                                                                                                                                                                                           |
| DR108 | Registro da rotina com contagens e ids (§21.4); nada de nome, título, e-mail ou vacina.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Decisão de 23/12/2026, item 2; XR105.                                                                                                                                                            |
| DR109 | Ligação férias ↔ agenda: até o D, pelo título exato terminado em ` [vac:{id}]` (com os colchetes, escapando `%`/`_` e comparando o fim do título) — o formato do PHP, que continua lendo e gravando. A coluna `rh_schedules.vacation_id` (INT UNSIGNED NULL, FK para `rh_vacations` com ON DELETE CASCADE, índice) entra por migração do D, escrita no fechamento (§35) em `webapp/packages/db/migracoes-do-d/002_rh_agenda_ligada_as_ferias.sql` (ao lado da 001 da parte a; idempotente, provada pelo `rh-parte-b-fechamento`) e levada pela etapa 11 para `sql/migrations/node/`, com o preenchimento a partir do título exato; depois do D o app usa a coluna e ainda reconhece o título antigo nas linhas que o preenchimento não ligou. **Conferido:** o PHP de produção toleraria a coluna (todos os `INSERT INTO rh_schedules` têm lista de colunas — `C/ScheduleController.php:107`, `C/ExpirationController.php:163`, `C/CertificateController.php:116`, `C/VacationController.php:209`; os `SELECT *`/`s.*` de `C/ScheduleController.php:41` e `:128` só ganhariam um campo a mais), mas ir antes do D pede a exceção do plano (§2, itens 1 e 4: publicar o PHP só para levar a migração, aprovada pelo dono, espelhada em `sql/schema.sql`/`sql/modules/rh.sql`) e escrever fora de `webapp/`, o que esta frente não faz. O schema Drizzle segue o banco recém-criado (sem a coluna) até lá. | Padrão a confirmar pelo dono. Para levar antes do D: o dono aprova a exceção do §2 item 4 e a etapa 11 espelha a migração no `sql/`.                                                             |
| DR110 | Troca de escala sem tela no RH (como o PHP); o funcionário pede pela Minha Área (parte c). Pedir: a escala tem de ser do funcionário vinculado ao usuário (ou quem pede tem `shifts.edit`), estar `agendado`/`confirmado`, e o colega tem de ser `ativo`, outro funcionário. Aprovar: `shifts.edit`, colega ainda válido e sem conflito no horário. Sem "recusar" (o PHP não tem).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | XR111; PDR111, PDR112.                                                                                                                                                                           |
| DR111 | Modelos de escala: paridade (sem tela; cadastro por SQL); `events` (JSON sem uso) não é portado.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Uma tela de modelos é acréscimo; fica para pedido do dono.                                                                                                                                       |
| DR112 | Agenda: a grade mensal da Manutenção (`Calendario.tsx`) vira componente comum e é usada pelo RH, com a lista do mês embaixo e a janela do evento; sem FullCalendar e sem dependência nova.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | O FullCalendar vinha de CDN, que a CSP do app bloqueia; empacotar uma versão exata é a alternativa se o dono quiser as visões semana/dia (XR106).                                                |
| DR113 | Quem tem `schedules.view` vê o nome do funcionário no evento (como o PHP: o próprio título "Ferias: {nome}" já o traz).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Para esconder, o filtro fica no serializador dos eventos (troca o nome por "Funcionário" e o título do bloco de férias).                                                                         |
| DR114 | Valor inativo (decisão de 23/12/2026, item 1) em: funcionário das férias, do vencimento, do compromisso e da escala; setor da escala. O valor já gravado continua aceito e aparece "(inativo)"; escolher um novo inativo é recusado.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | XR107.                                                                                                                                                                                           |
| DR115 | Escala: o funcionário tem de ser `ativo` e do setor da semana; o setor tem de existir (inativo só se já for o da escala).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | O PHP lista só os ativos do setor, mas não confere no servidor.                                                                                                                                  |
| DR116 | Férias no RH: fim ≥ início ("A data final deve ser posterior à inicial."), status da lista, abono 0–10 (o formulário já limita) e parcela 1–3; a edição tem as mesmas regras, a sobreposição sem contar a própria férias e 404.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | XR108; PDR106, PDR107.                                                                                                                                                                           |
| DR117 | Rejeitar férias apaga o bloco dela na agenda; aprovar por qualquer tela (Férias ou Solicitações) refaz o bloco.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | XR110; PDR108, PDR109.                                                                                                                                                                           |
| DR118 | O bloco de férias continua um evento de um dia, na data de início (como o PHP).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Para cobrir o período, o bloco ganharia `end_date`… que a tabela não tem; seria outra decisão.                                                                                                   |
| DR119 | Motor de vacinas portado no servidor (`apps/api/src/modulos/rh/vacinas/`), puro (sem banco), com o golden e as exceções como testes; a web recebe a situação pronta.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | O motor é grande e é a regra de saúde; uma cópia só.                                                                                                                                             |
| DR120 | Textos dos avisos e e-mails de vacina e de férias iguais aos do PHP: dizem só o necessário para agir (nome do funcionário para o RH, nome da vacina, datas); nada de CID, motivo de dispensa ou resultado de sorologia.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | O PHP já é assim; registrar impede acréscimo.                                                                                                                                                    |
| DR121 | Custo da rotina de vacinas: uma leitura do catálogo e uma dos registros de todos os ativos (como o PHP), avaliação em memória; medir funcionários × vacinas na integração e pôr teto de tempo/memória no registro.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Paridade do algoritmo; o teto evita que a rotina horária se acumule.                                                                                                                             |
| DR122 | Auditoria do registro de vacina sem o tipo (dispensa/sorologia) nos detalhes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | XR115; PDR119.                                                                                                                                                                                   |
| DR123 | Catálogo de vacinas: paridade (chave gerada igual, mesmas mensagens e tetos).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | —                                                                                                                                                                                                |
| DR124 | Vencimento: o anexo recusado (tipo/tamanho) é erro 422 com a mensagem do serviço de arquivos; nada é gravado.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | XR113 (padrão XR5 da parte a).                                                                                                                                                                   |
| DR125 | O painel do RH (dashboard: próximos vencimentos, vencidos, por tipo e por mês; contagem de vacinas em alerta) é da parte (c) (plano §5); a parte (b) deixa as consultas como funções de serviço (`resumoDeVencimentos`, `contagemDeVacinasEmAlerta`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Encaixe (§28).                                                                                                                                                                                   |
| DR126 | Compromisso: botão "Excluir" no formulário de edição, para quem tem `schedules.delete`, com confirmação.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | XR116. O PHP tem a rota e não tem o botão.                                                                                                                                                       |
| DR127 | Escala mensal: impressão pelo navegador (CSS de impressão, folha deitada), sem PDF no servidor.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Paridade com o `window.print()` do PHP.                                                                                                                                                          |
| DR128 | A decisão de férias e o pedido do funcionário são serviços da parte (b) (`decidirFerias`, `pedirFerias`); o aviso aos responsáveis da solicitação (`avisarResponsaveis`, `EmployeeRequest::notifyResponders`) é da parte (c) — se a (b) for construída antes, ela o escreve num arquivo que a (c) assume.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Encaixe (§28).                                                                                                                                                                                   |
| DR129 | `rh_requests` (solicitações) é declarada no Drizzle pela parte (c); a parte (b) lê e grava as colunas da decisão de férias por ela.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Evita duas declarações da mesma tabela.                                                                                                                                                          |
| DR130 | Vencimentos: o select do novo traz os ativos (como o PHP); o da edição traz os ativos e o funcionário atual, se inativo, marcado "(inativo)" (o PHP traz todos, inclusive desligados e anonimizados).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | DR114; XR107.                                                                                                                                                                                    |
| DR131 | Agenda: "Hoje" e os limites do mês em São Paulo; eventos sem hora são do dia inteiro; o feed limita o intervalo a 62 dias e a 2 000 eventos (teto explícito).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | D10; padrão XR13.                                                                                                                                                                                |
| DR132 | Escalas: a semana começa na data pedida (`semana`), como o PHP (que não normaliza: depois de adicionar, mostra a semana a partir da data da escala); sem `semana`, a segunda-feira desta semana em São Paulo (semana ISO); setas de −7 e +7 dias.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Paridade (RHB44). Para normalizar para a segunda-feira, basta trocar a função que lê `semana`.                                                                                                   |
| DR133 | `caberNoAviso`/`notificarUmComEmail` da Manutenção vão para o núcleo (`nucleo/avisos.ts`) na construção, e Manutenção e RH importam de lá.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Uma cópia só; se a Manutenção não puder mudar, o RH importa do módulo dela.                                                                                                                      |
| DR134 | Férias: botão "Excluir" no formulário de edição, para quem tem `vacations.delete`, com a confirmação "Excluir estas férias?"; exclui a linha e só o bloco dela na agenda (DR109).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | XR119. O PHP tem a rota e não tem o botão; sem ele a correção do PDR105 não teria gesto.                                                                                                         |
| DR135 | Escala mensal: com mais de um plantão do funcionário no dia, a célula mostra o de menor `start_time` (desempate pelo `id`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | XR120; PDR120. O PHP pega o "primeiro" que o banco devolver.                                                                                                                                     |

---

## 23. Divergências deliberadas da parte (b)

| XR    | Divergência                                                                                                                                                                                                                                                                                                                                                | Justificativa                                                                                                                                                                                                                                                              | Teste que prova                                                                                                                                                                                                    |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| XR101 | Situação do vencimento pela data sem hora (DR101): lista "Vence em {N}d" com N de calendário e CSV "Vencido" só depois do dia.                                                                                                                                                                                                                             | PDR101 e PDR102: a lista e o CSV discordam no mesmo dia.                                                                                                                                                                                                                   | Unidade da função com as bordas (ontem, hoje, amanhã, hoje + alerta, + alerta + 1) e integração da lista e do CSV com relógio fixo.                                                                                |
| XR102 | E-mail de vencimento pela fila (DR106), não síncrono.                                                                                                                                                                                                                                                                                                      | O PHP manda antes de gravar a marca e repete se a rotina cai (PDR104); a fila respeita `mail.enabled` e o executor único.                                                                                                                                                  | Rotina num banco com 2 destinatários e 3 vencimentos: linhas da fila = destinatários × avisos novos; segunda rodada não enfileira; `mail.enabled` desligado não enfileira.                                         |
| XR103 | Aviso de conselho deduplicado por funcionário (DR104).                                                                                                                                                                                                                                                                                                     | PDR103.                                                                                                                                                                                                                                                                    | Rotina com dois funcionários com conselho vencendo no mesmo dia: os dois avisam; a segunda rodada não repete; com vencimento `conselho_regional` igual, só o genérico.                                             |
| XR104 | Reserva atômica da marca (DR107).                                                                                                                                                                                                                                                                                                                          | Duas rodadas (ou PHP e Node na convivência) não podem avisar duas vezes.                                                                                                                                                                                                   | Duas `rh-rotina` em paralelo sobre o mesmo banco (sem a trava): cada vencimento avisa uma vez.                                                                                                                     |
| XR105 | Registro e saída só com ids e contagens.                                                                                                                                                                                                                                                                                                                   | LGPD; decisão de 23/12/2026, item 2; o PHP ecoa nomes no journal (U6: fica no PHP).                                                                                                                                                                                        | Rotina com nomes e títulos marcadores: nenhum aparece no registro da tarefa, no stdout nem no log.                                                                                                                 |
| XR106 | Agenda sem FullCalendar (DR112).                                                                                                                                                                                                                                                                                                                           | CSP do app bloqueia a CDN; sem dependência nova.                                                                                                                                                                                                                           | E2E: a grade do mês carrega sob a CSP, o clique no evento abre a janela com os campos do PHP, o clique no dia abre o novo.                                                                                         |
| XR107 | Valor inativo (DR114, DR130).                                                                                                                                                                                                                                                                                                                              | Decisão de 23/12/2026, item 1; o PHP troca o funcionário ou dá 500 (PDR110).                                                                                                                                                                                               | Integração por formulário: editar com o inativo gravado passa; trocar para outro inativo dá 422.                                                                                                                   |
| XR108 | Férias validadas (DR116).                                                                                                                                                                                                                                                                                                                                  | PDR106, PDR107.                                                                                                                                                                                                                                                            | Integração: fim antes do início, status fora da lista, abono 11, sobreposição na edição e id inexistente.                                                                                                          |
| XR109 | Excluir férias apaga só o bloco dela (DR109).                                                                                                                                                                                                                                                                                                              | PDR105: perda de dados na agenda.                                                                                                                                                                                                                                          | Fluxo: férias 1, 10, 21 e um compromisso "Ferias: …" manual; excluir a 1 deixa os outros três.                                                                                                                     |
| XR110 | Decisão sincroniza a agenda (DR117).                                                                                                                                                                                                                                                                                                                       | PDR108, PDR109.                                                                                                                                                                                                                                                            | Fluxo: rejeitar tira o bloco; aprovar pela decisão da Solicitações cria.                                                                                                                                           |
| XR111 | Troca de escala com dono e conferência (DR110).                                                                                                                                                                                                                                                                                                            | PDR111, PDR112.                                                                                                                                                                                                                                                            | Integração: usuário com `shifts.view` pede troca de escala de outro → 403; colega inativo → 422; aprovar com conflito → 409; `swap_with_id` 0 → 422.                                                               |
| XR112 | Conflito com plantão que vira o dia e com o de 24 h (início = fim, aceito como no PHP); horário e tipo validados.                                                                                                                                                                                                                                          | PDR113, PDR114.                                                                                                                                                                                                                                                            | Unidade do conflito (19:00–07:00 × 06:00–12:00 do dia seguinte; dois noturnos no mesmo dia) e integração dos 422.                                                                                                  |
| XR113 | Anexo recusado do vencimento é erro (DR124).                                                                                                                                                                                                                                                                                                               | PDR117.                                                                                                                                                                                                                                                                    | Integração: anexo `.exe` → 422 e nenhuma linha.                                                                                                                                                                    |
| XR114 | Editar vencimento e compromisso valida obrigatórios e dá 404.                                                                                                                                                                                                                                                                                              | PDR115, PDR116.                                                                                                                                                                                                                                                            | Integração.                                                                                                                                                                                                        |
| XR115 | Auditoria sem o tipo do registro de vacina e sem texto livre (DR122).                                                                                                                                                                                                                                                                                      | PDR119; LGPD.                                                                                                                                                                                                                                                              | Integração lendo `audit_log` depois de registrar dispensa e sorologia.                                                                                                                                             |
| XR116 | Botão Excluir no compromisso (DR126).                                                                                                                                                                                                                                                                                                                      | A rota existe no PHP; faltava o botão.                                                                                                                                                                                                                                     | E2E.                                                                                                                                                                                                               |
| XR117 | Excluir escala, compromisso ou solicitação inexistente dá 404.                                                                                                                                                                                                                                                                                             | PDR115.                                                                                                                                                                                                                                                                    | Integração.                                                                                                                                                                                                        |
| XR118 | Salvar vacina inexistente do catálogo dá 404.                                                                                                                                                                                                                                                                                                              | PDR118.                                                                                                                                                                                                                                                                    | Integração.                                                                                                                                                                                                        |
| XR119 | Botão "Excluir" nas férias (DR134).                                                                                                                                                                                                                                                                                                                        | A rota existe no PHP; sem botão, ninguém exclui e a correção do PDR105 não tem gesto.                                                                                                                                                                                      | E2E: excluir férias pelo formulário; integração: o bloco das outras férias continua.                                                                                                                               |
| XR120 | Escala mensal escolhe o plantão do dia de forma determinística (DR135).                                                                                                                                                                                                                                                                                    | PDR120.                                                                                                                                                                                                                                                                    | Diferencial da escala mensal com um plantão por dia (paridade) e unidade com dois plantões no mesmo dia (menor início).                                                                                            |
| XR122 | Recusar (`reject`) só comprovante pendente (`verified = 0`); validado ou lançado pelo RH → 409, nada apagado (sai só pela exclusão, com `vaccines.delete`).                                                                                                                                                                                                | PDR123 (alta): o PHP apaga qualquer registro só com `vaccines.edit`.                                                                                                                                                                                                       | `rh-parte-b-revisao1` (seg1-02: validado → 409, linha intacta, nada auditado como `reject`).                                                                                                                       |
| XR123 | Pedido de comprovante numa transação com `SELECT … FOR UPDATE` na linha do funcionário; aviso e e-mail depois do `COMMIT`, só da solicitação nova. Completada pela XR132 (§34).                                                                                                                                                                            | PDR124.                                                                                                                                                                                                                                                                    | `rh-parte-b-revisao1` (seg1-03: 12 pedidos simultâneos → 1 solicitação, 1 aviso, 1 e-mail).                                                                                                                        |
| XR124 | "Pedir a todos" com `GET_LOCK` por banco (409 com outra execução); cada funcionário pelo pedido atômico (XR123); o total anunciado conta só as novas; Nginx com 300 s na rota.                                                                                                                                                                             | Com 9 000 ativos, ~90 s: o Nginx cortava aos 60 s com "tente de novo" e duas execuções juntas duplicavam pedidos, avisos e e-mails.                                                                                                                                        | `rh-parte-b-revisao1` (carga1-01); `implantacao.test.ts` (DR9).                                                                                                                                                    |
| XR125 | Resposta da decisão de férias até 65 535 bytes (422 com o campo); a mensagem do aviso cortada como o PHP (65 532 bytes + "…").                                                                                                                                                                                                                             | PDR129: no PHP, resposta acima do `TEXT` dá 500 depois de gravar as férias.                                                                                                                                                                                                | `rh-parte-b-revisao1` (seg1-04).                                                                                                                                                                                   |
| XR126 | Painel de vacinas e escala mensal sem setor nas vagas das leituras pesadas (4, fila de 16, 20 s; lotado, 503 com `Retry-After`).                                                                                                                                                                                                                           | Regra do §8 da migração: no PHP o `memory_limit` derruba o pedido (PDR122); no Node, o processo de todos os módulos.                                                                                                                                                       | `rh-parte-b-revisao1` (carga1-02).                                                                                                                                                                                 |
| XR127 | Vencimento com emissão ≤ vencimento; compromisso com as duas horas tem fim depois do início; no servidor (422) e no formulário. Revista pela XR133 (§34).                                                                                                                                                                                                  | PDR125, PDR126.                                                                                                                                                                                                                                                            | `rh-parte-b-revisao1` (web1-07); e2e `aparencia-rh-parte-b`.                                                                                                                                                       |
| XR128 | CSV dos vencimentos neutraliza a célula que começa com `-`, `=`, `@` ou `+` (apóstrofo), como o XR11 da parte a.                                                                                                                                                                                                                                           | Injeção de fórmula na planilha de quem abre o CSV.                                                                                                                                                                                                                         | `rh-parte-b-fluxos` (fid1-03: byte a byte igual ao PHP, menos o apóstrofo).                                                                                                                                        |
| XR129 | Busca da lista de vencimentos literal (`%`, `_` e `\` escapados), como o XR34 da parte a.                                                                                                                                                                                                                                                                  | PDR21 da parte a (o mesmo `LIKE` sem escape).                                                                                                                                                                                                                              | `rh-parte-b-fluxos` (fid1-04).                                                                                                                                                                                     |
| XR130 | Folha impressa da escala mensal com `print-color-adjust: exact`.                                                                                                                                                                                                                                                                                           | PDR127.                                                                                                                                                                                                                                                                    | e2e `aparencia-rh-parte-b` (PDF com `printBackground: false` mantém o azul do P).                                                                                                                                  |
| XR131 | Recusar comprovante devolve a solicitação para `aberta` antes de apagar o registro.                                                                                                                                                                                                                                                                        | PDR130.                                                                                                                                                                                                                                                                    | `rh-parte-b-revisao1` (seg1-02, comprovante pendente).                                                                                                                                                             |
| XR132 | A reconferência do pedido de comprovante, depois da trava do funcionário, é uma leitura que trava (`SELECT … FOR UPDATE` em `rh_vaccine_requests`), que lê a última versão gravada também quando `abrirSolicitacao` vira savepoint da transação da rotina; o pedido sozinho e a transação da rotina rodam em READ COMMITTED (`ISOLAMENTO_DA_SOLICITACAO`). | A XR123 reconferia com leitura comum: na transação REPEATABLE READ da rotina, que já tinha lido "nenhuma aberta", a reconferência lia a foto antiga e gravava um segundo pedido aberto (com aviso e e-mail) em cima do que outra conexão gravara durante a espera; PDR124. | `rh-parte-b-correcoes` (seg1-03: savepoint depois de leitura comum com outra conexão gravando no meio; rotina × outra conexão; rotina × "Pedir comprovante"; isolamento e `FOR UPDATE` nas consultas).             |
| XR133 | Compromisso com as duas horas e fim igual ou antes do início: aceito com a caixa "Termina no dia seguinte" (não gravada; a agenda mostra "(dia seguinte)" e o formulário a traz marcada ao reabrir), recusado sem ela; na edição, a ordem das horas só é conferida quando elas mudam, e a das datas do vencimento só quando uma das datas muda.            | A XR127 recusava o compromisso legítimo que passa da meia-noite (23:00 às 00:30), que o PHP grava, e travava a edição de qualquer campo do registro antigo gravado pelo PHP com a ordem invertida (compromisso e vencimento); PDR126, PDR125, PDR131; DR140.               | `rh-parte-b-correcoes` (web1-07: 23:00–00:30 sem e com a caixa; renomear registro invertido; trocar as horas confere de novo; vencimento invertido renomeado); e2e `rh-parte-b-correcoes` (mesmo gesto da pessoa). |
| XR134 | Validar comprovante confere as linhas afetadas pelo `UPDATE`: se o registro foi recusado ou excluído entre a leitura e a gravação, responde 404 ("Registro de vacina não encontrado."), sem auditar `verify` nem fechar solicitação.                                                                                                                       | O PHP (`verify_record`, `C/VaccineController.php:167-196`) grava o `UPDATE` sem conferir e responde "Comprovante validado." e audita `verify` sobre a linha que já não existe; PDR132.                                                                                     | `rh-parte-b-fechamento` (outra conexão segura a linha com `FOR UPDATE`, o pedido espera no `UPDATE`, a linha é apagada: 404 e nenhuma auditoria; validar duas vezes continua 200/200).                             |

---

## 24. Defeitos do PHP achados na parte (b)

Pela decisão do dono de 24/12/2026, nenhum é corrigido no PHP: ficam no PHP
até a virada e são corrigidos só no app (a XR citada). Gravidade: **alta**
(perda de dados ou acesso indevido), **média** (dado errado ou erro 500),
**baixa** (texto ou detalhe).

| PDR    | Gravidade | Defeito                                                                                                                                                                                                                                                                                                                                                                                                                                              | Como reproduzir                                                                                                                                                                                                                                                                                                                                                                                                              | No app                                      |
| ------ | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| PDR101 | baixa     | Lista de vencimentos conta "Vence em Nd" pelo `DateTime` com hora: vence hoje e vence amanhã mostram os dois "Vence em 0d" (`V/expirations/index.php:76-82`).                                                                                                                                                                                                                                                                                        | Vencimento para amanhã; abrir a lista às 10h.                                                                                                                                                                                                                                                                                                                                                                                | XR101                                       |
| PDR102 | baixa     | CSV diz "Vencido" no próprio dia do vencimento (00:00 < agora), enquanto a lista diz "Vence em 0d" (`C/ExpirationController.php:303-306`).                                                                                                                                                                                                                                                                                                           | Vencimento para hoje; exportar.                                                                                                                                                                                                                                                                                                                                                                                              | XR101                                       |
| PDR103 | média     | Aviso de conselho com título igual para todos e deduplicação por título e dia: só o primeiro funcionário do dia é avisado; os outros ficam para os dias seguintes, um por dia (`cron/check_expirations.php:144-153`).                                                                                                                                                                                                                                | Dois funcionários com conselho vencendo em 10 dias; rodar o cron.                                                                                                                                                                                                                                                                                                                                                            | XR103                                       |
| PDR104 | média     | O e-mail sai antes da notificação e da marca; se algo falhar no meio, o e-mail se repete a cada hora (U6 tirou a causa conhecida, o estouro do título; a ordem continua) (`cron/check_expirations.php:85-99`).                                                                                                                                                                                                                                       | Forçar erro na gravação da notificação de um vencimento (ex.: destinatário apagado entre a leitura e o aviso) e rodar duas vezes.                                                                                                                                                                                                                                                                                            | XR102                                       |
| PDR105 | **alta**  | Excluir férias apaga da agenda os blocos de **outras** férias e compromissos manuais: `title LIKE 'Ferias:%{id}%'` sem os colchetes (a férias 1 leva os blocos `[vac:10]`, `[vac:21]`… e qualquer "Ferias: …1…") (`C/VacationController.php:107`).                                                                                                                                                                                                   | Férias 1, 10 e 21 com bloco; excluir a 1; os blocos da 10 e da 21 somem.                                                                                                                                                                                                                                                                                                                                                     | XR109                                       |
| PDR106 | média     | Editar férias grava sem conferir existência, sobreposição nem status: status fora da lista dá 500 (modo estrito); funcionário 0 dá 500 (FK) (`C/VacationController.php:73-84`).                                                                                                                                                                                                                                                                      | POST de update com `status=x` ou `employee_id=0`.                                                                                                                                                                                                                                                                                                                                                                            | XR108                                       |
| PDR107 | baixa     | Cadastro de férias aceita fim antes do início (dias = `                                                                                                                                                                                                                                                                                                                                                                                              | fim − início                                                                                                                                                                                                                                                                                                                                                                                                                 | + 1`) (`C/VacationController.php:186-188`). | Início 10/03, fim 01/03. | XR108 |
| PDR108 | média     | Rejeitar férias deixa na agenda o bloco criado no cadastro (`C/VacationController.php:96`).                                                                                                                                                                                                                                                                                                                                                          | Cadastrar planejada (cria o bloco), rejeitar: o bloco fica.                                                                                                                                                                                                                                                                                                                                                                  | XR110                                       |
| PDR109 | média     | Aprovar férias pela tela Solicitações não cria o bloco na agenda (`C/RequestController.php:54-56`).                                                                                                                                                                                                                                                                                                                                                  | Pedido do portal; aprovar em Solicitações; a agenda não mostra.                                                                                                                                                                                                                                                                                                                                                              | XR110                                       |
| PDR110 | média     | O select de funcionários das férias só traz ativos também na edição: editar férias de afastado/desligado manda outro funcionário ou 0 (500 pela FK) (`C/VacationController.php:66`).                                                                                                                                                                                                                                                                 | Funcionário com férias passa a afastado; editar e salvar.                                                                                                                                                                                                                                                                                                                                                                    | XR107                                       |
| PDR111 | **alta**  | Pedir troca de escala só exige login e a porta `shifts.view`: qualquer perfil que vê escalas (gestor, visualizador, enfermagem) põe qualquer escala de qualquer setor em `troca_pendente` para qualquer funcionário; aprovada por quem tem `shifts.edit`, a escala passa ao outro (`C/ShiftController.php:74-86`).                                                                                                                                   | Como `teste.enfermagem`, POST `page=shifts&action=swap` com o `shift_id` de outro setor e um `swap_employee_id` qualquer.                                                                                                                                                                                                                                                                                                    | XR111                                       |
| PDR112 | média     | Aprovar troca com `swap_with_id` 0 dá 500 (FK) e não confere conflito do novo funcionário (`C/ShiftController.php:96-98`).                                                                                                                                                                                                                                                                                                                           | Troca pedida sem colega; aprovar.                                                                                                                                                                                                                                                                                                                                                                                            | XR111                                       |
| PDR113 | média     | Conflito de escala ignora o plantão que vira o dia (fim < início): dois plantões 19:00–07:00 no mesmo dia passam (`M/Shift.php:35-43`).                                                                                                                                                                                                                                                                                                              | Duas escalas noturnas iguais para o mesmo funcionário e dia.                                                                                                                                                                                                                                                                                                                                                                 | XR112                                       |
| PDR114 | média     | Escala gravada sem validar horários e tipo: tipo fora da lista dá 500; horário fora do formato vai para o banco (`C/ShiftController.php:31-59`). Início igual ao fim **não** é defeito: é o plantão de 24 h do modelo "Plantonista 24h" (revisão 1, fid1-02).                                                                                                                                                                                        | POST com `type=x` ou `start_time=25:99`.                                                                                                                                                                                                                                                                                                                                                                                     | XR112                                       |
| PDR115 | baixa     | Remover escala ou excluir compromisso inexistente diz sucesso; editar compromisso grava sem validar título/data e sem conferir existência (`C/ShiftController.php:61-72`, `C/ScheduleController.php:149-186`).                                                                                                                                                                                                                                       | POST com id inexistente.                                                                                                                                                                                                                                                                                                                                                                                                     | XR114, XR117                                |
| PDR116 | média     | Editar vencimento não confere os obrigatórios: data apagada vira NULL e dá 500 (NOT NULL); título vazio é gravado (`C/ExpirationController.php:208-266`).                                                                                                                                                                                                                                                                                            | Editar e apagar o título ou a data.                                                                                                                                                                                                                                                                                                                                                                                          | XR114                                       |
| PDR117 | baixa     | Falha no envio do anexo do vencimento é ignorada: grava sem arquivo e diz sucesso (`C/ExpirationController.php:105-108`).                                                                                                                                                                                                                                                                                                                            | Anexo com extensão recusada.                                                                                                                                                                                                                                                                                                                                                                                                 | XR113                                       |
| PDR118 | baixa     | Salvar vacina do catálogo com id inexistente diz "Vacina atualizada." sem gravar (`C/VaccineController.php:411-420`).                                                                                                                                                                                                                                                                                                                                | POST `catalog_save` com `id=9999`.                                                                                                                                                                                                                                                                                                                                                                                           | XR118                                       |
| PDR119 | média     | A auditoria do registro de vacina grava o tipo (`dispensa`, `sorologia`) nos detalhes — informação de saúde em `audit_log` (`C/VaccineController.php:159`).                                                                                                                                                                                                                                                                                          | Registrar uma dispensa e ler o `audit_log`.                                                                                                                                                                                                                                                                                                                                                                                  | XR115                                       |
| PDR120 | baixa     | Escala mensal com dois plantões do mesmo funcionário no dia mostra o "primeiro" que o banco devolver: a consulta não tem `ORDER BY` (`C/ShiftController.php:196-208`), e a cor e o horário da célula podem mudar entre duas aberturas.                                                                                                                                                                                                               | Duas escalas no mesmo dia (07:00–13:00 e 13:00–19:00) com modelos de cores diferentes; abrir a escala mensal.                                                                                                                                                                                                                                                                                                                | XR120                                       |
| PDR123 | **alta**  | "Recusar" comprovante (`VaccineController::verify_record`, `C/VaccineController.php:167-182`) apaga **qualquer** registro de vacina — dose ou dispensa já validada ou lançada pelo RH, com o arquivo — só com `vaccines.edit`, contornando o `vaccines.delete` que a exclusão (`delete_record`) exige; a auditoria grava `reject`.                                                                                                                   | Usuário de teste com `vaccines.view` e `vaccines.edit`, sem `vaccines.delete`: na ficha de um funcionário fictício com uma dose validada pelo RH, pegar o id do registro e o token CSRF da página e enviar `POST index.php?m=rh&page=vaccines&action=verify_record` com `id=<id>&reject=1&_csrf=<token>`: o registro e o arquivo somem e o `audit_log` mostra `reject`; o mesmo usuário em `delete_record` recebe a negação. | XR122                                       |
| PDR124 | baixa     | Corrida em `VaccineRequest::request` (`M/VaccineRequest.php:49-61`): `self::open()` confere e o `INSERT` vem depois, sem trava nem chave única; dois pedidos juntos (duplo envio de "Pedir comprovante", duas abas, ou o `check_vaccines` junto de um pedido manual) abrem duas solicitações, com dois avisos e duas linhas em `mail_queue`.                                                                                                         | Dois `POST index.php?m=rh&page=vaccines&action=request` simultâneos (mesmo funcionário e vacina, mesma sessão, em paralelo): duas solicitações abertas em `rh_vaccine_requests` e duas linhas em `mail_queue`.                                                                                                                                                                                                               | XR123, XR132                                |
| PDR125 | baixa     | Vencimento grava data de emissão depois do vencimento, no cadastro e na edição (`C/ExpirationController.php:90-128`, `:208-266`).                                                                                                                                                                                                                                                                                                                    | Cadastrar com emissão 01/05/2027 e vencimento 01/01/2027: "Vencimento cadastrado com sucesso.".                                                                                                                                                                                                                                                                                                                              | XR127                                       |
| PDR126 | baixa     | Compromisso grava hora de fim igual ou antes da de início (`C/ScheduleController.php:76-171`).                                                                                                                                                                                                                                                                                                                                                       | Novo compromisso com Hora Início 15:00 e Hora Fim 09:00: gravado.                                                                                                                                                                                                                                                                                                                                                            | XR127                                       |
| PDR127 | baixa     | Folha impressa da escala mensal sem `print-color-adjust` (`V/shifts/monthly_print.php:22-31`): com "Gráficos de fundo" desligado no diálogo de impressão (o padrão do Chrome), somem o azul do P, o amarelo do F, o cinza do A e o sombreado do fim de semana, e o P branco sai cinza-claro sobre branco (2,3:1).                                                                                                                                    | Imprimir a escala mensal no Chrome com "Gráficos de fundo" desmarcado.                                                                                                                                                                                                                                                                                                                                                       | XR130                                       |
| PDR128 | baixa     | Botão "Imprimir" da escala mensal com `btn-outline-dark` (`V/shifts/monthly.php:50`): no tema escuro do portal fica com 1,14:1 contra o fundo.                                                                                                                                                                                                                                                                                                       | Abrir a escala mensal com o tema escuro.                                                                                                                                                                                                                                                                                                                                                                                     | web1-02 (§33)                               |
| PDR129 | média     | Decidir férias com resposta acima de 65 535 bytes (`M/Vacation.php:43-80`): o `UPDATE rh_vacations` grava o status e o `UPDATE rh_requests` estoura o `TEXT` (modo estrito): 500, e as férias ficam decididas com a solicitação ligada ainda `pendente`, sem aviso.                                                                                                                                                                                  | Férias com solicitação ligada (`rh_requests.vacation_id`); aprovar com resposta de 70 000 caracteres ASCII: erro 500; `rh_vacations.status` = `aprovada` e a solicitação continua `pendente`.                                                                                                                                                                                                                                | XR125                                       |
| PDR130 | média     | Recusar comprovante não devolve a solicitação para `aberta` (`C/VaccineController.php:176-178`): o `DELETE` do registro vem antes e a FK `fk_rh_vr_ev` (`ON DELETE SET NULL`) já zerou o `employee_vaccine_id`, então o `UPDATE … WHERE employee_vaccine_id = ?` não acha nada e a solicitação fica `enviada` sem comprovante, apesar da mensagem "a solicitação voltou a aguardar o funcionário".                                                   | Funcionário envia comprovante (solicitação `enviada`); o RH recusa: a solicitação continua `enviada`, com `employee_vaccine_id` nulo.                                                                                                                                                                                                                                                                                        | XR131                                       |
| PDR131 | baixa     | A agenda do PHP (FullCalendar 6.1.11 por CDN, `V/schedules/index.php:48`; feed em `C/ScheduleController.php:51-60`) monta o fim do evento com a data do início (`event_date` + `end_time`); com o fim igual ou antes do início (o compromisso que passa da meia-noite, que o PHP grava, PDR126), o FullCalendar descarta o fim (`parseSingle`: `endMarker <= startMarker` vira `null`) e mostra o evento só com a hora de início e a duração padrão. | Novo compromisso com Hora Início 23:00 e Hora Fim 00:30: gravado; na agenda do PHP aparece só "23:00" (a semana/dia desenha uma hora, até 00:00), sem o fim do dia seguinte.                                                                                                                                                                                                                                                 | XR133                                       |
| PDR132 | baixa     | Validar comprovante não confere se o registro ainda existe (`C/VaccineController.php:167-196`): o `UPDATE rh_employee_vaccines … WHERE id = ?` roda sobre a linha lida antes; se o registro foi recusado (apagado) por outra pessoa no meio, o `UPDATE` não acha nada e ainda assim o PHP audita `verify` e mostra "Comprovante validado.".                                                                                                          | Duas abas no mesmo comprovante pendente: em uma, "Recusar"; na outra, já aberta, "Validar": "Comprovante validado." e uma linha `verify` em `audit_log` para um registro que não existe mais.                                                                                                                                                                                                                                | XR134                                       |

Os três de gravidade alta (PDR105, PDR111 e PDR123, este achado na primeira
revisão) ficam no PHP até a virada pela decisão de 24/12/2026: o PHP não é
corrigido, o defeito continua nele até a virada, e o app já corrige cada um
(XR109, XR111 e XR122, com teste). Não há nada para o orquestrador ou o dono
decidir sobre corrigir o PHP; a receita de reprodução e a gravidade ficam
acima para quem usar o PHP até lá. O PDR132 foi achado na conferência final
(§35).

---

## 25. Testes da parte (b)

Os nomes dos arquivos novos ficam para a construção; aqui vai o que cada um
prova. Os diferenciais rodam com o PHP de verdade (8.3 e 8.4) no mesmo banco.

### 25.1 Diferenciais de funções (PHP × TS, em lote)

Onde cada item está provado (revisão 1, fid1-05: os marcados com
`rh-parte-b-motores` não existiam e foram escritos;
`test/diferencial/rh-parte-b-motores.test.ts`, com o harness
`php/rh-parte-b.php`):

- Motor de vacinas: `computeDates`, `evaluate`, `evaluateEmployee`,
  `addDays`, `normalizeDayList` contra o golden `vacina.json` (2 576 casos) e
  as saídas V10 do `excecoes.json`; V3 e V6 contra o arquivo de divergências
  do lado TS (`rh-vacinas-golden`); mais um lote sorteado (catálogo e
  registros) comparado com o `Vaccine::evaluate` vivo: 300 casos em cada um
  de três relógios fixos com libfaketime — 29/02/2028 10:00, 31/12/2027 23:30
  e 01/01/2028 00:30 (`rh-parte-b-motores`).
- `Vacation::overlapping`: 400 casos sorteados (`rh-parte-b-motores`). A
  coleta das férias (dias, período padrão, parcela) fica coberta pelos fluxos
  da §25.2 (cadastro e aprovação nos dois lados), sem lote sorteado.
- `Shift::hasConflict`: 400 casos sorteados no mesmo dia, sem virar a
  meia-noite — onde o PHP está certo (`rh-parte-b-motores`); os noturnos e o
  de 24 h são XR112 e ficam na unidade e na integração.
- Escala mensal: `ShiftController::buildMonthly` × `escalaMensal` — pessoas,
  células P/F/A (cor, horário, modelo, situação), prioridade e totais — em
  fevereiro de 2027 e de 2028, abril e janeiro, com afastados e férias
  sorteadas nas bordas (`rh-parte-b-motores`). O `mesPorExtenso` fica na
  integração.
- Filtro de situação do SQL da lista de vencimentos (`vencido`, `proximo`,
  `valido`), que é paridade.
- Chave gerada do catálogo (`translit` ASCII, 36 + sufixo) e as listas de
  dias (`dayList`).
- Corte do título dos avisos (U6) com títulos de 150 a 400 caracteres e
  multibyte.

### 25.2 Fluxos (efeitos no banco) com o mesmo gesto

| Fluxo                                                        | Compara                                                                                                            | Divergências esperadas |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| Vencimento: criar, editar com renovação, excluir             | `rh_expirations`, `rh_expiration_history`, evento da agenda, `audit_log`                                           | XR113, XR114           |
| Vencimento: CSV                                              | bytes (`rh-parte-b-fluxos`, "fid1-03"): iguais, menos o apóstrofo das células que começam com `-`, `=`, `@` ou `+` | XR101, XR128           |
| Vencimento: busca da lista                                   | total do rodapé do PHP × `paginacao.total` do app (`rh-parte-b-fluxos`, "fid1-04")                                 | XR129                  |
| Compromisso: criar, editar, excluir                          | `rh_schedules`, `audit_log`                                                                                        | XR114, XR117           |
| Férias: criar, editar, aprovar, rejeitar, excluir            | `rh_vacations`, `rh_requests`, blocos, notificação                                                                 | XR108, XR109, XR110    |
| Escala: criar, remover, pedir e aprovar troca                | `rh_shifts`, `audit_log`                                                                                           | XR111, XR112, XR117    |
| Vacinas: registrar (quatro tipos), validar, recusar, excluir | `rh_employee_vaccines`, `rh_vaccine_requests`, arquivos                                                            | XR115                  |
| Vacinas: pedir, pedir a todos, cancelar                      | `rh_vaccine_requests`, notificações, `mail_queue`                                                                  | —                      |
| Catálogo: salvar, alternar, excluir                          | `rh_vaccines`                                                                                                      | XR118                  |

### 25.3 Rotinas numa cópia do banco

- Banco do ambiente de testes (`scripts/ambiente-testes.php`) copiado duas
  vezes, relógio fixo (incluindo 29/02 e virada de mês): o cron do PHP
  (`check_expirations` e `check_vaccines`) numa cópia, `rh-rotina` na outra.
  Compara destinatários, títulos, mensagens, links e tipos das notificações;
  assuntos e corpos dos e-mails (os do PHP capturados pelo SMTP de teste, os
  do app lidos da `mail_queue`); marcas; solicitações de renovação abertas.
  Divergências esperadas: XR102, XR103, XR104, XR105.
- Virada: com as marcas gravadas pelo PHP (`notified_*`,
  `alert_notified_at`, `expired_notified_at`) e solicitações abertas, a
  primeira rodada do app não avisa nada repetido.
- Duas rodadas seguidas: a segunda não grava nada novo.
- Corrida (XR104) e saída sem nomes (XR105).
- Custo (DR121): 2 000 funcionários × 14 vacinas, tempo e memória do passo.
- **Relógio fixo (29/02 e virada de mês): sem prova** — promessa rebaixada
  na revisão 1 (fid1-05). O diferencial semeado (`rh-rotina-semeado`) roda no
  relógio real. Fixar só o relógio do PHP (libfaketime) não fixa o do MariaDB
  — o `NOW()` grava as marcas e o `created_at` das notificações, que a
  deduplicação do conselho lê — nem o do Node, que calcula a janela do
  conselho; a comparação misturaria relógios. As bordas de data ficam
  cobertas por partes: o motor de vacinas nos três relógios fixos e a escala
  mensal em meses de 28 a 31 dias (§25.1), a situação do vencimento nas
  bordas (XR101) e a rotina do app com o `hoje` do contexto
  (`rh-parte-b-revisao1`, fid1-01).

### 25.4 Integração (API)

Matriz de permissões de cada rota da §21.1 (com e sem a chave, com a chave
de outro recurso), CSRF, 404/409/422 de cada gravação, valor inativo
(XR107), portas do download `expiration` e `vaccine` (inclusive o próprio
funcionário e outro funcionário), tetos (busca, CSV, feed da agenda),
anexos recusados, auditoria sem dado sensível, logs sem nome/CPF/e-mail.
Correção das correções (§34): `rh-parte-b-correcoes.test.ts` (a solicitação
de vacina disputada pela rotina e por outra conexão, com `abrirSolicitacao`
dentro de uma transação que já leu; o compromisso que passa da meia-noite e
os registros antigos com a ordem invertida).

### 25.5 E2E (Playwright, build de produção)

Vencimentos (lista, filtros, novo pela ficha, editar com histórico, excluir,
CSV), Agenda (grade, evento, novo pelo dia, editar, excluir), Férias
(lista, nova, aprovar, rejeitar, excluir), Escalas (semana, adicionar com
modelo, conflito, mensal, impressão, ano de 2 dígitos recusado), Vacinas
(painel e filtros, ficha, pedir, validar/recusar, solicitações, catálogo),
menu por perfil (RH-45: Enfermagem vê só Escalas e Agenda, sem "Adicionar
escala" e sem "Novo Compromisso"), celular, teclado e a camada de contraste
da Aparência em todas as telas novas. Casos do roteiro: RH-14 a RH-33, RH-43,
RH-45, RH-46, RH-51. Revisão 1: `aparencia-rh-parte-b.spec.ts` (semana e
escala mensal nos temas claro, escuro e "seguir o aparelho" com o aparelho
escuro; a folha impressa num PDF sem gráficos de fundo; a legenda lida pelo
leitor de tela; a ordem das datas e das horas recusada no formulário).
Correção das correções (§34): `rh-parte-b-correcoes.spec.ts` (23:00 às 00:30
com e sem "Termina no dia seguinte", a agenda com "(dia seguinte)" e a caixa
marcada ao reabrir; o compromisso e o vencimento gravados pelo PHP com a
ordem invertida renomeados sem mexer nas horas e nas datas).

### 25.6 Anonimização

O teste de atacante da anonimização cobre as tabelas da parte (b) (§28):
nada do funcionário anonimizado sobra em `rh_vacations.notes`,
`rh_shifts.notes`, `rh_schedules` (título e descrição), `rh_employee_vaccines`
(lote, fabricante, observações, motivo, arquivo) e
`rh_vaccine_requests` (mensagem, observação do funcionário).

---

## 26. Colunas que a parte (b) lê e grava, e privilégios do banco

Entra na §8 (e em `deploy/vps/mariadb/webapp-privilegios.txt`) na
construção. "Lê" = SELECT.

| Tabela                                              | Lê                                                                            | Grava                                                                                                                                                                                                                    |
| --------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `rh_expirations`                                    | todas                                                                         | INSERT; UPDATE(`employee_id`, `type`, `title`, `description`, `issue_date`, `expiry_date`, `alert_days`, `file_path`, `notified_at`, `notified_expired_at`); DELETE                                                      |
| `rh_expiration_history`                             | todas                                                                         | INSERT (a exclusão vem pelo CASCADE)                                                                                                                                                                                     |
| `rh_schedules`                                      | todas                                                                         | INSERT; UPDATE(`employee_id`, `title`, `description`, `event_date`, `event_time`, `end_time`, `event_type`, `color`); DELETE                                                                                             |
| `rh_vacations`                                      | todas                                                                         | INSERT; UPDATE(`employee_id`, `period_start`, `period_end`, `start_date`, `end_date`, `days`, `sold_days`, `installment`, `status`, `approved_by`, `approved_at`, `notes`); DELETE                                       |
| `rh_requests`                                       | `id`, `employee_id`, `vacation_id`, `status`, `requested_by`, `subject`       | INSERT (pedido de férias); UPDATE(`status`, `response`, `responded_by`, `responded_at`)                                                                                                                                  |
| `rh_shift_templates`                                | todas                                                                         | —                                                                                                                                                                                                                        |
| `rh_shifts`                                         | todas                                                                         | INSERT; UPDATE(`employee_id`, `status`, `swap_with_id`, `notes`); DELETE                                                                                                                                                 |
| `rh_vaccines`                                       | todas                                                                         | INSERT; UPDATE(todas as do catálogo e `active`); DELETE                                                                                                                                                                  |
| `rh_employee_vaccines`                              | todas                                                                         | INSERT; UPDATE(`applied_at`, `dose_number`, `valid_until`, `verified`, `verified_by`, `alert_notified_at`, `expired_notified_at`, `file_path`, `file_original_name`, `batch`, `manufacturer`, `notes`, `reason`); DELETE |
| `rh_vaccine_requests`                               | todas                                                                         | INSERT; UPDATE(`status`, `employee_vaccine_id`, `employee_note`, `responded_at`, `closed_by`, `closed_at`, `notified_at`, `message`)                                                                                     |
| `rh_employees`, `rh_departments`, `rh_user_profile` | as da parte (a)                                                               | —                                                                                                                                                                                                                        |
| `notifications`                                     | `user_id`, `module`, `title`, `link`, `created_at` (deduplicação do conselho) | INSERT (pelo núcleo)                                                                                                                                                                                                     |
| `mail_queue`                                        | —                                                                             | INSERT (pelo núcleo)                                                                                                                                                                                                     |
| `audit_log`                                         | —                                                                             | INSERT (pelo núcleo)                                                                                                                                                                                                     |

As colunas de UPDATE de anonimização (`notes`, `file_path`,
`file_original_name`, `batch`, `manufacturer`, `reason`, `message`,
`employee_note`, `title`, `description`) já estão na §8 e no arquivo de
privilégios para `rh_employee_vaccines`, `rh_vaccine_requests`,
`rh_expirations` e `rh_schedules`; a parte (b) completa a lista. As cinco
tabelas que só a parte (b) usa (`rh_expiration_history`, `rh_vacations`,
`rh_shift_templates`, `rh_shifts`, `rh_vaccines`) ficam no arquivo com "-"
até a etapa da API (§27.2), e o `porte-rh-superficie.test.ts` confere que
cada uma tem a sua linha aqui.

---

## 27. Contratos Zod, schema Drizzle e dependências da parte (b)

### 27.1 Contratos (`packages/shared/src/rh/`, namespace `RH`)

| Arquivo              | Conteúdo                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vencimentos.ts`     | tipos e rótulos, tipo na lista e no CSV, situação e selo (DR101, `situacaoDoVencimento`, `diasEntre`), cabeçalho e nome do CSV, filtro, item, entrada (dias de alerta como o PHP: ausente 30, vazio 1, teto do app), histórico de renovação, edição, opções, evento da agenda, `DIAS_AVISO_CONSELHO`, relatório do passo `vencimentos` (só contagens e ids), `LIMITES_PARTE_B`                                              |
| `agenda.ts`          | tipos de evento e rótulos, cor padrão, `HORA_VALIDA`, intervalo do feed (teto de 62 dias, DR131), evento, resposta (com `cortado`), entrada e edição do compromisso, opções                                                                                                                                                                                                                                                 |
| `ferias.ts`          | status e rótulos (e o rótulo cru do filtro), conjuntos de status (formulário, decidíveis, fora da sobreposição, na escala), abono e parcelas, dias de gozo, bloco na agenda (título, leitura do título antigo e `LIKE` só do próprio bloco, DR109/XR109), filtro, item, entrada do RH, coleta (dias, período padrão), edição, decisão, entrada do pedido do funcionário (serviço da parte c)                                |
| `escalas.ts`         | tipos, situações e rótulos, situações fora do conflito e que aceitam troca, horário padrão, iniciais dos dias, mês por extenso, mês da escala mensal (D11), intervalo e conflito com a virada do dia (XR112), filtro da semana, item, modelo, resposta, entrada, pedido de troca, filtro e célula P/F/A da escala mensal                                                                                                    |
| `vacinas.ts`         | categorias, situações e rótulos, cartões e símbolos do painel, nome curto da coluna, tipos de registro, resultados da sorologia, tipos e status das solicitações (ordem e "em aberto"), constantes do motor, lista de dias (`normalizarListaDeDias`, `listaDeDias`), avaliação, painel, solicitações, entradas (registro, validação, pedido, pedir a todos, catálogo, envio pelo funcionário), relatório do passo `vacinas` |
| `mensagensParteB.ts` | os textos exatos do PHP da parte (b) (`MENSAGENS_RH_B`: telas, erros, títulos e corpos dos avisos e e-mails), `ROTULO_ESQUEMA_PREVIO`, `ROTULOS_LISTAS_DE_DIAS` e `CHAVES_SO_DO_APP_PARTE_B` (os textos que só o app tem, um por divergência)                                                                                                                                                                               |

Testes em `packages/shared/test/rh-parte-b.test.ts`: os rótulos batem com
as constantes do PHP (`Vaccine::CATEGORIES`, `Vaccine::STATUS_LABELS`,
`VaccineRequest::STATUS_LABELS`, `Vacation::STATUS_LABELS`,
`PRIOR_SCHEME_LABEL`, lidas do fonte) e os ENUM com o `sql/modules/rh.sql`;
todo texto de `MENSAGENS_RH_B` que não é só do app está no fonte do PHP (os
montados por partes condicionais, pelos pedaços literais) e os só do app
não estão; nenhum aviso ou e-mail leva CID, dispensa ou sorologia (DR120);
a situação do vencimento segue a DR101 nas bordas; os dias de alerta, a
parcela, o abono, a decisão e o registro de vacina normalizam como o PHP;
o bloco de férias é achado pelo título exato e o `LIKE` novo não pega o
bloco de outras férias (XR109); o conflito de escala vê o plantão que vira
o dia (XR112); e a lista de dias do catálogo é comparada com
`Vaccine::normalizeDayList` rodando no PHP.

### 27.2 Schema Drizzle

`packages/db/src/schema/rh-parte-b.ts`, escrito à mão a partir do
`information_schema` de um banco recém-criado (`scripts/banco-local.php`) e
conferido pelo `test/schema-confere.test.ts` (colunas, tipos e nulidade; e,
como as tabelas da parte b entram na lista de padrões, índices e chaves
estrangeiras com as regras): `rh_expiration_history`, `rh_vacations`,
`rh_shift_templates`, `rh_shifts`, `rh_vaccines`, `rh_employee_vaccines`,
`rh_vaccine_requests`. `rh_expirations` e `rh_schedules` já estão em
`rh.ts` (parte a). `rh_requests` é da parte (c) (DR129). A coluna
`rh_schedules.vacation_id` entra só com a migração do D (DR109;
`packages/db/migracoes-do-d/002_rh_agenda_ligada_as_ferias.sql`).

As flags que o motor de vacinas compara com `(int) coluna === 1` (ou
`=== 0`) — `serology_required`, `applies_to_all` e `active` do catálogo,
`verified` e `submitted_by_employee` do registro — e o `active` dos modelos
de turno usam `flagNumerica` (o número gravado, como na Enfermagem): um 2
gravado à mão não vira "sim". `swap_with_id`, `verified_by` e `closed_by`
não têm chave estrangeira, como no banco.

Privilégios do usuário do Node (`deploy/vps/mariadb/webapp-privilegios.txt`,
exigido pelo `usuario-do-banco.test.ts`): as cinco tabelas novas entram com
"-" (nenhum privilégio até a etapa da API da parte b, que troca o "-" pelas
colunas do §26) e ficam em `TABELAS_FORA_DO_NODE` do checkup;
`rh_employee_vaccines` e `rh_vaccine_requests`, que a anonimização estendida
e a referência dos órfãos da parte (a) já liam e gravavam por SQL à mão
("sql-opcional"), passam a "drizzle" com os mesmos privilégios — o
provisionar passa a exigir as duas tabelas, como as outras `rh_*` do
schema. Com isso, a frase da §8 sobre as partes (b) e (c) entrarem como
`sql-opcional` passa a valer só para as da parte (c) (desde a etapa 6c, só
para as da parte d; desde a etapa 6d, para nenhuma: `rh_requests`,
`rh_rewards` e `rh_reward_redemptions` são `drizzle`, por coluna). A conferência da §8
contra o arquivo (`test/unidade/porte-rh-superficie.test.ts`) deixa de fora
as tabelas com "-" (a parte a não as lê nem grava) e exige que sejam
exatamente as `rh_*` de `TABELAS_FORA_DO_NODE`, cada uma com a sua linha na
§26.

### 27.3 Dependências

Nenhuma nova. A agenda usa o calendário da Manutenção (DR112); o
FullCalendar não entra. O gráfico (chart.js) já está empacotado e só o
painel, da parte (c), o usa.

---

## 28. Encaixe e pendências da parte (b)

### 28.1 Encaixe

- **Rotina:** `PASSOS_ROTINA_RH` já tem a ordem; a parte (b) implementa
  `vencimentos` e `vacinas` em `tarefas.ts` (onde está o comentário "Passos
  das partes (b) e (c) entram aqui, antes da limpeza"); a (c) põe
  `aniversarios` antes deles.
- **Anonimização:** limpadores da parte (b) registrados no anonimizador da
  parte (a): férias (`notes` → nulo), escalas (`notes` → nulo), agenda
  (título e descrição dos eventos do funcionário: os blocos "Ferias: {nome}
  [vac:N]" viram "Ferias: Funcionário anonimizado [vac:N]", os demais perdem
  a descrição), vacinas (lote, fabricante, observações, motivo, nome original
  e arquivo do comprovante, que é apagado), solicitações de vacina (mensagem e
  observação do funcionário → nulo). O atacante da anonimização passa a
  cobrir essas tabelas (§25.6). As colunas novas (nenhuma nesta parte, salvo
  a `vacation_id` do D) entram na classificação do anonimizador da cópia
  (`scripts/anonimizar-copia.php`, fora do webapp: lista da etapa 11).
- **Downloads:** `TIPOS_DOWNLOAD_PARTE_B` = `expiration`, `vaccine`; a porta
  da rota de arquivos passa a listar as chaves desses tipos (§21.1).
- **Administração:** aba `vaccines` (RHB3) no mesmo mapa `ABAS_ADMIN_RH`.
- **Menu:** os cinco itens da parte (b) nas posições de RHB1; a (c) põe os
  seus nas posições dela (Dashboard antes de Funcionários etc.).
- **Valor inativo:** `OpcaoRh.inativo` nos selects de funcionário e setor
  (DR114).
- **Parte (c):** telas da Minha Área (pedido de férias, troca pedida pelo
  funcionário, envio de comprovante e a aba Vacinas do portal) chamam os
  serviços `pedirFerias`, `pedirTrocaDeEscala`, `enviarComprovanteDeVacina`;
  a tela Solicitações chama `decidirFerias` (XR110) — o teto da resposta
  (65 535 bytes, XR125) está na rota de férias da parte (b), não no serviço:
  a rota da (c) aplica o mesmo `tetoTexto('Resposta', …)` antes de chamar (o
  serviço só corta a mensagem do aviso); o painel usa
  `resumoDeVencimentos` e `contagemDeVacinasEmAlerta` (DR125); `rh_requests`
  no Drizzle e `avisarResponsaveis` são da (c) (DR128, DR129).
- **Etapa 11 (lista do D):** migração `rh_schedules.vacation_id` com
  preenchimento (DR109) — já escrita em
  `packages/db/migracoes-do-d/002_rh_agenda_ligada_as_ferias.sql` (§35); a
  etapa 11 a move para `sql/migrations/node/`, espelha em
  `sql/schema.sql`/`sql/modules/rh.sql` e leva junto o código do app que usa
  a coluna (ligar e apagar o bloco por ela, ainda reconhecendo o título
  antigo), a coluna no Drizzle com o `schema-confere`, o `UPDATE` da coluna
  em `deploy/vps/webapp-privilegios.txt` e a classificação da coluna no
  anonimizador da cópia; Nginx/permissões da raiz `vaccines/` se ainda não
  estiver no deploy da parte (a).

### 28.2 Pendências e riscos

- O motor de vacinas é a maior peça (≈ 670 linhas de regra de saúde): a
  paridade com o golden é condição para portar a tela; sem ela, o painel e a
  rotina não entram.
- A rotina de vacinas roda a cada hora sobre todos os ativos (DR121): medir
  cedo.
- PDR105 e PDR111 (gravidade alta) ficam no PHP até a virada (decisão de
  24/12/2026: o PHP não é corrigido; o app já corrige, XR109 e XR111); quem
  usa o PHP até lá convive com eles.
- O e-mail de vencimento passa a sair pela fila (XR102): depende do
  executor da fila estar ligado na virada (§8.5 do plano).
- A agenda perde as visões semana/dia (XR106); se o dono pedir, DR112 traz a
  alternativa (empacotar o FullCalendar com versão exata).

---

## 29. Estado no servidor (etapa 6b — API)

Etapa API da parte (b), 25/12/2026. **Todos os requisitos RHB1–RHB67 estão
feitos no servidor**; as telas (§21.2) ficam para a etapa Web, e os gestos
que só existem em tela da parte (c) (pedido de férias e de troca pelo
funcionário, envio do comprovante de vacina) saem como serviços prontos
(§29.3). A tabela diz onde cada grupo mora e qual teste o prova (caminhos
relativos a `webapp/apps/api/`; todos os testes rodam no `pnpm test`).

| Requisitos  | Assunto                                                        | Código                                                                           | Teste que prova                                                                                                                                                                                                                                  |
| ----------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| RHB1–RHB6   | menu, portas das páginas, aba do catálogo, downloads, chaves   | `src/modulos/rh/modulo.ts`, `rotas.ts`, `arquivos.ts`, `@unificar/shared` `RH.*` | `diferencial/rh-tradutor.test.ts` (menu × PHP com as chaves da parte b), `integracao/rh-parte-b.test.ts` (matriz das 42 rotas, inclusive "só a chave da ação, sem a da página" = 403; downloads `expiration` e `vaccine`), `porte-rh-superficie` |
| RHB7–RHB19  | vencimentos (lista, filtros, CSV, gravar, agenda sincronizada) | `src/modulos/rh/vencimentos.ts`                                                  | `diferencial/rh-parte-b-fluxos.test.ts` (criar e editar: linha, histórico, evento da agenda e auditoria × PHP), `rh-parte-b` (XR107 valor inativo, XR113, XR117, CSV, 404/422)                                                                   |
| RHB20–RHB27 | rotina de vencimentos e conselho                               | `src/modulos/rh/rotinaParteB.ts` (`passoVencimentos`), `tarefas.ts`              | `diferencial/rh-rotina.test.ts` e `rh-rotina-semeado.test.ts` (destinatários, títulos, mensagens, links, e-mails — destinatário, assunto e corpo — e marcas × cron do PHP), `rh-parte-b` (XR104 corrida, XR105, XR102)                           |
| RHB28–RHB33 | agenda                                                         | `src/modulos/rh/agenda.ts`                                                       | `rh-parte-b-fluxos` (compromisso criado, editado e excluído × PHP), `rh-parte-b` (XR114, feed sem CID)                                                                                                                                           |
| RHB34–RHB43 | férias (gravar, decidir, bloco na agenda, excluir)             | `src/modulos/rh/ferias.ts`                                                       | `rh-parte-b-fluxos` (criar, aprovar com o bloco, excluir só o próprio bloco × PHP), `rh-parte-b` (XR108–XR110, XR119)                                                                                                                            |
| RHB44–RHB52 | escalas (semana, mensal, troca, modelos)                       | `src/modulos/rh/escalas.ts`                                                      | `rh-parte-b-fluxos` (adicionar, pedir e aprovar troca, remover × PHP), `rh-parte-b` (XR111 dono ou aprovador, XR112 virada do dia, DR135)                                                                                                        |
| RHB53–RHB64 | vacinação (motor, painel, registros, solicitações, catálogo)   | `src/modulos/rh/vacinas/motor.ts`, `vacinas/servico.ts`, `vacinas/rotas.ts`      | `diferencial/rh-vacinas-golden.test.ts` (golden inteiro e as 11 saídas V10; V3 e V6 só no app, em `rh-vacinas-divergencias.ts`), `rh-parte-b-fluxos` (registro, validação, pedido, cancelamento × PHP), `rh-parte-b` (XR115, XR118, comprovante) |
| RHB65       | rotina de vacinas                                              | `src/modulos/rh/rotinaParteB.ts` (`passoVacinas`)                                | `rh-rotina-semeado` (avisos e `rh_vaccine_requests` × `check_vaccines.php`), `rh-parte-b` (renovação aberta uma vez, segunda rodada sem nada)                                                                                                    |
| RHB66       | auditoria e anonimização                                       | cada arquivo acima (`ctx.auditar`); `src/modulos/rh/anonimizacao.ts`             | `rh-parte-b-fluxos` (cada linha de `audit_log` × PHP, no formato `{"new":{…}}` do `AuditLog::log`), `rh-parte-b` (atacante da anonimização sobre as tabelas da parte b, §25.6)                                                                   |
| RHB67       | endereços antigos (tradutor)                                   | `src/modulos/rh/enderecosAntigos.ts`                                             | `rh-tradutor` (casos da parte b, a aba Vacinas da ficha por fragmento, o catálogo na Administração; os 3 000 endereços sorteados continuam dentro do domínio)                                                                                    |

Privilégios por coluna (§26 e §8.1): feitos no
`deploy/vps/mariadb/webapp-privilegios.txt`; o `usuario-do-banco.test.ts`
roda o percurso inteiro da parte (b) e a rotina com o usuário restrito e
confere as negações novas (`UPDATE rh_vacations.created_by`,
`UPDATE rh_vaccines.key`, `DELETE rh_expiration_history`).

### 29.1 Testes desta etapa

**Novos** (`test/`): `diferencial/rh-vacinas-golden.test.ts` (com
`diferencial/rh-vacinas-divergencias.ts`), `diferencial/rh-parte-b-fluxos.test.ts`
(PHP vivo × app no mesmo banco: cada gravação, linha a linha, nos dois
sentidos — o que um grava o outro lê), `integracao/rh-parte-b.test.ts`
(matriz de permissões de cada rota, CSRF, tetos, 404/409/422, valor inativo,
downloads, rotina com duas rodadas simultâneas, saída só com ids e
contagens, e-mail desligado, renovação automática, anonimização, logs sem
nome, CPF nem e-mail) e o apoio `apoio/rh-parte-b-banco.ts` (o percurso das
rotas usado pela integração e pelo usuário restrito do banco).

**Ajustados à parte (b)**: `rh-rotina.test.ts` (o lado PHP roda
`check_expirations`, `check_vaccines` e `cleanup`; as marcas comparadas com
a exceção do XR121), `rh-rotina-semeado.test.ts` (a rotina inteira × os três
cron: notificações, conselho com as regras do XR103, solicitações de vacina,
e-mails do `mail()` do PHP decodificados × `mail_queue` do app, marcas,
linhas de ids da saída e contagens; a segunda rodada do app não grava nada),
`rh-tradutor.test.ts`, `usuario-do-banco.test.ts`,
`porte-rh-superficie.test.ts` (a §3.1 com a tabela da parte b) e
`rh-limpeza-pastas.test.ts` (o registro com as contagens novas, todas
numéricas). Os testes do núcleo que usavam as férias como "página ainda não
portada" passam a usar as pesquisas (§29.5).

**Fora do RH**: `apps/web/e2e/enfermagem-fluxos.spec.ts` (ENF-02) passa a
esperar a lista limpa depois do "Limpar" antes de escolher o mês, como o
bloco de cima do mesmo teste já fazia: na rodada completa com dois workers,
a escolha do mês se perdia quando a tela se refazia com a navegação (falhou
nas duas primeiras rodadas completas desta etapa e passava sozinho). A espera
diminuiu a falha, mas não a tirou: na rodada final o mês voltou a "—" depois
de escolhido. A causa provável está na tela, não no teste —
`apps/web/src/paginas/enfermagem/Pacientes.tsx` refaz os campos a partir da
URL quando a origem da lista muda (`origemMostrada !== origem`), e uma
segunda troca de origem depois do "Limpar" apaga a escolha feita no meio.
Fica como pendência da frente da Enfermagem (§29.5); esta etapa não mexe na
tela.

### 29.2 O que esta etapa acertou na especificação

- **Portas das páginas (RHB2) na rota da ação.** O PHP confere a porta da
  página antes da ação; a §21.1 listava só a chave da ação. As rotas de
  vencimentos, agenda e escalas exigem as duas (`{ todas: [X.view, ação] }`)
  e as opções dos formulários conferem `X.view` dentro da rota. A §3.1 marca
  as portas com "+". Férias e vacinas não têm porta, como no PHP.
- **Download** (`/arquivos/:tipo/:id`): desde a parte (b) a rota aceita
  qualquer usuário autenticado e a regra fica no tipo, porque o comprovante
  de vacina é baixado também pelo próprio funcionário (RHB5); a §3.1 diz isso
  na linha da rota.
- **Auditoria no formato do PHP.** `AuditLog::log(ação, tabela, id, antigo,
novo)` grava `{"old":…,"new":…}`; o app grava `{ new: {…} }` onde o PHP passa
  o dado novo (pedido e aprovação de férias, registro de vacina sem o `kind`
  — XR115 —, pedido a todos). O diferencial dos fluxos confere a linha.
- **Resposta da decisão de férias.** `rh_requests.response` só entra no
  `UPDATE` quando há texto: usar a coluna numa expressão (`COALESCE`) pediria
  `SELECT` nela, e o privilégio da §26 não dá (a resposta é texto do RH ao
  funcionário).
- **Saída da rotina.** As linhas da saída levam só contagens e uma linha de
  ids por passo (`[rh] vencimentos marcados (ids): …`, `[rh] doses marcadas
(ids): …`); o registro da tarefa guarda só números (o esquema do núcleo não
  aceita texto), como pede a decisão de 23/12/2026, item 2.
- **`caberNoAviso`** vem do módulo da Manutenção (o caminho alternativo do
  DR133): mover a função para o núcleo mexe em arquivo de outra frente e fica
  para a integração das etapas.
- **V3 e V6** ficam em `test/diferencial/rh-vacinas-divergencias.ts`: o
  `tests/caracterizacao/excecoes.json` está fora do `webapp/` e não é tocado
  por esta frente. Fechado na conferência final (§35): ficam aí de vez nesta
  etapa — o arquivo guarda a saída do PHP e a do app para cada caso e roda
  junto do golden; o registro no `excecoes.json` vai com a etapa 11, quando os
  diferenciais forem congelados em gabaritos (`migracao-total.md` §7.4).

### 29.3 Encaixe com a parte (c)

Serviços prontos, sem rota nesta etapa, para as telas do portal do
funcionário (parte c): `pedirFerias` (cria a linha em `rh_vacations` e o
pedido em `rh_requests`, avisa os responsáveis) e `decidirFerias`
(`ferias.ts`; a decisão pela tela Solicitações usa o mesmo serviço),
`pedirTrocaDeEscala` (`escalas.ts`; dono do plantão, XR111),
`enviarComprovanteDeVacina` (`vacinas/servico.ts`; grava o registro não
verificado, passa a solicitação a `enviada` e avisa o RH), `resumoDeVencimentos`
(`vencimentos.ts`) e `contagemDeVacinasEmAlerta` (`vacinas/servico.ts`)
para os painéis. A ordem do `rh-rotina` está no código:
vencimentos → vacinas → limpeza, com o lugar dos aniversários (parte c)
marcado antes deles em `tarefas.ts`.

### 29.4 Decisões, divergências e defeitos novos

Decisões novas (padrão a confirmar pelo dono):

| DR    | Decisão                                                                                                                                                                                                                                                                                                     | Por quê                                                                                     |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| DR136 | A deduplicação do aviso de conselho (DR104) conta também o aviso que o PHP gravou com o link da ficha (`page=employees&action=show&id=N`) desde 30 dias antes do vencimento do conselho: quem recebeu o aviso do PHP antes da virada não recebe outro do app.                                               | Respeitar as marcas gravadas antes da virada; um aviso por funcionário × conselho × janela. |
| DR137 | Na anonimização, o bloco de férias vira "Ferias: [anonimizado] [vac:N]" — o mesmo marcador dos outros títulos livres (PDR23) — e perde a descrição; o fim " [vac:N]" fica (DR109).                                                                                                                          | Um marcador só no banco; a ligação do bloco com as férias continua exata.                   |
| DR138 | O e-mail da solicitação de vacina — a pedida pelo RH e a renovação automática aberta pela rotina — vai para a fila como no PHP (`VaccineRequest::notifyEmployee` enfileira sempre; quem envia é a fila); o de vencimento só é enfileirado com `mail.enabled` ligado (XR102/DR106), um por notificação nova. | Paridade onde o PHP já usa a fila; a regra do dono onde o PHP mandava direto.               |

Divergência nova:

| XR    | O que muda                                                                                                                                                                                                                                                                                     | Teste                                              |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| XR121 | A limpeza da mesma rodada (`cleanup`, depois dos vencimentos) não zera o `notified_at` que o passo de vencimentos acabou de gravar num item já renovado: o app passa à limpeza a lista dos ids marcados na rodada e a reabertura do aviso pula esses ids (a contagem continua igual à do PHP). | `rh-rotina` (marca do item 0), `rh-rotina-semeado` |

Defeito do PHP achado nesta etapa (registrado; o app corrige, decisão de
24/12/2026):

| PDR    | Gravidade | Defeito                                                                                                                                                                                                                                                                                                                                                                                                                         | Como reproduzir                                                                                                                                 | No app |
| ------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| PDR121 | baixa     | No `cron.php --module=rh`, um vencimento já vencido e avisado (`notified_expired_at`) que é renovado para uma data dentro da janela de alerta recebe o aviso de "Vencimento próximo" (`check_expirations` grava o `notified_at`) e, na mesma rodada, o `cleanup` reconhece o item como renovado e zera as duas marcas: na rodada seguinte o aviso de próximo sai de novo (dois avisos, e dois e-mails, para a mesma renovação). | Vencimento vencido e já avisado; mudar a data para daqui a 10 dias (janela de 30); rodar o cron do RH duas vezes e contar os avisos de próximo. | XR121  |

### 29.5 Pendências desta etapa

- **Custo da rotina de vacinas (DR121):** medido nesta etapa no banco da
  etapa, com 2 000 funcionários fictícios ativos e 11 200 registros (14
  vacinas no catálogo), pelo comando compilado
  (`dist/tarefas.js rh-rotina`): simulação 421 ms; primeira rodada real
  (1 988 avisos e 1 988 renovações abertas, cada uma na sua transação)
  3,2 s; rodada seguinte (tudo já avisado) 133 ms. O tempo do
  passo fica no registro (`vacinasMs`); o pico de memória e o volume da
  produção entram nas medições da etapa Integrar (`rh-medicoes.test.ts`).
- **Telas** (§21.2) e o roteiro dos testadores: etapa Web. Até lá, os itens
  novos do menu e os links traduzidos da parte (b) (`/app/rh/vencimentos`,
  `/app/rh/ferias`, `/app/rh/funcionarios/N#vacinas`…) abrem a página de não
  encontrado do app, como na parte (a) entre as etapas API e Web. Os testes
  do núcleo que usavam as férias como "página ainda não portada" passam a
  usar as pesquisas (parte c): `nucleo-tradutor`, `nucleo-rotas` e
  `nucleo-sino-php` (que também confere o vencimento e a aba Vacinas); o
  e2e `nucleo-notificacoes.spec.ts` espera a ficha com `#vacinas` para o
  link `#tabVacinas` gravado pelo PHP.
- **Publicação:** o timer `unificar-tarefa@rh-rotina` já existe (parte a);
  os privilégios novos estão no arquivo; o smoke da parte (b) e o ensaio são
  da etapa Deploy.
- **Exceções V3/V6:** ficam no arquivo de divergências do webapp; o
  registro no `excecoes.json` vai com a etapa 11 (§29.2, §35).
- **E2e instáveis fora do RH.** Na rodada completa final desta etapa
  (`pnpm e2e`, dois workers) falharam quatro testes que não tocam o RH e
  passaram de novo sozinhos com o mesmo código: ENF-02
  (`enfermagem-fluxos.spec.ts`, causa na tela, §29.1), dois de
  `chat.spec.ts` (a mensagem e o emoji personalizado passaram dos 5 s de
  espera com outro arquivo rodando ao lado) e "identidade por unidade" de
  `aparencia.spec.ts` (o apoio `entrar` clicou em Entrar com o campo de
  usuário ainda vazio, "Informe usuário e senha."). Os testes que não rodaram
  por dependência (os projetos depois de `chromium` e o resto do arquivo
  serial da Aparência) passaram na repetição. Ficam para as frentes donas de
  cada arquivo.

## 30. Estado na web (etapa 6b — Web)

Etapa Web da parte (b), 25/12/2026. **Todos os requisitos RHB1–RHB67 com
tela estão feitos na web** (os que só têm servidor — rotina, tradutor,
anonimização — já estavam no §29). As telas seguem os `.php` (mesmos textos,
cartões, colunas, selos e ordem; comparadas lado a lado com o PHP no mesmo
banco, 1280 e 390 px) e o e2e `apps/web/e2e/rh-parte-b.spec.ts` faz os
gestos da pessoa com perfis diferentes. Caminhos relativos a
`webapp/apps/web/`.

| Requisitos  | Tela                                                                    | Código                                                                                                   | E2E (`e2e/rh-parte-b.spec.ts`)                                                                                   |
| ----------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| RHB1–RHB6   | menu por permissão, rotas, aba `vaccines`, downloads                    | `src/main.tsx`, `src/paginas/admin/paineis.tsx` (aba `vacinas`), `paginas/rh/comum.tsx` (`urlDoArquivo`) | "menu" (RH completo × RH-45 só escalas e agenda × recusa pelo endereço)                                          |
| RHB7–RHB19  | vencimentos: lista, filtros, CSV, novo (da ficha), editar, histórico    | `src/paginas/rh/Vencimentos.tsx`; ficha: "Novo Vencimento" e o lápis da aba (`Ficha.tsx`)                | "vencimentos" (arquivo, texto colado, filtrar, voltar/avançar, renovar e reabrir, CSV, excluir) e o gestor só vê |
| RHB28–RHB33 | agenda: grade do mês, janela do compromisso, novo pelo dia, editar      | `src/paginas/rh/Agenda.tsx`, `src/componentes/GradeDoMes.tsx` (DR112)                                    | "agenda" (abrir pelo teclado, Esc, novo pelo número do dia, editar e excluir)                                    |
| RHB34–RHB43 | férias: lista, filtro, aprovar/rejeitar, novas, editar, excluir         | `src/paginas/rh/Ferias.tsx`                                                                              | "férias" (o gestor decide e filtra, sem "Nova"; o RH cadastra)                                                   |
| RHB44–RHB52 | escalas: semana por setor, adicionar com modelo, remover, mensal, folha | `src/paginas/rh/Escalas.tsx` (a folha fora do shell, `/rh/escalas/mensal/imprimir`)                      | "escalas" (setor, conflito no formulário, modelo, remover, mensal, impressão)                                    |
| RHB53–RHB64 | vacinação: painel, solicitações, aba da ficha, catálogo                 | `src/paginas/rh/Vacinas.tsx`, `src/paginas/admin/rh/CatalogoVacinas.tsx`, `Ficha.tsx` (aba Vacinas)      | "vacinas" (filtro e voltar, `#vacinas`, validar, registrar com comprovante, pedir, cancelar), gestor, "catálogo" |
| —           | celular, teclado, CSP, console                                          | `src/estilos/rh.css` (parte b), `src/estilos/telas.css` (grade comum)                                    | "celular (390 px)" em todas as telas; `vigiar` em todos os testes                                                |

Contas e dados do e2e: `e2e/apoio/contas.ts` ganhou `rhEscalas`
(`shifts.view` + `schedules.view`, o RH-45); `e2e/apoio/rh.ts` semeia férias
(solicitada, planejada e aprovada), uma escala de hoje com o modelo "12x36
Dia", um compromisso geral de hoje e, na vacinação, a 1ª dose de Hepatite B
validada, a 2ª enviada pelo funcionário e uma solicitação automática em
aberto (os modelos de turno e o catálogo são os do `sql/modules/rh.sql`).

Nota da junção da etapa 6c (26/12/2026): com as telas da parte (c) somadas
às desta parte, o pacote principal da web passou de novo dos 2 MiB que o
service worker aceita guardar (2 105 450 bytes; o build falhava, como na
etapa Web da parte c). Vencimentos, Agenda, Férias e Escalas foram para um
pedaço sob demanda (`src/paginas/rh/telasParteB.ts`, ~54 KiB, carregado por
`parteBSobDemanda.tsx` com o "Carregando" no lugar, como o `telasParteC.ts`
da parte c) e o principal ficou em 2 052 340 bytes (~1,96 MiB). As Vacinas
ficam no principal: a aba Vacinas da ficha e o catálogo da Administração usam
o mesmo módulo. A parte (d) precisa conferir essa folga ao somar as telas
dela.

### 30.1 O que a etapa Web acrescentou à API

Só leitura, com a mesma permissão (`vaccines.view`): `GET
/rh/funcionarios/:id/vacinas` passou a mandar, em cada avaliação, o que a
`_vaccines_tab.php` lê do motor e do catálogo — esquema em texto, meses do
reforço, sorologia associada, a sorologia que contou, "sorologia pendente"
mesmo sem data, as doses que não contam (V10) e a última dose aplicada
(`RH.AvaliacaoVacinaDaFicha`, `paraFicha` em `vacinas/rotas.ts`). O catálogo
ganhou o tipo da resposta (`RH.CatalogoVacinasResposta`).

### 30.2 Divergências da web (padrão a confirmar pelo dono)

- Agenda (DR112): a grade do mês é a da Manutenção (`GradeDoMes`), com até
  três compromissos por dia, "+N mais" e a lista do mês embaixo; sem as
  vistas de semana e dia do FullCalendar (XR106). A janela do compromisso
  mostra a data como dd/mm/aaaa e a hora sem os segundos. Depois de gravar
  ou excluir, volta ao mês do compromisso (o PHP voltava ao mês atual).
- Escalas: remover mantém a semana aberta (o PHP voltava ao setor sem a
  semana); o conflito (409) fica no quadro "Adicionar escala" com o que foi
  escolhido. Sem tela de troca de plantão (DR110) nem de modelos de turno
  (DR111). A cor do modelo e a do P da escala mensal levam o texto branco ou
  o escuro do portal (`#212529`) — o que tiver mais contraste com a cor,
  medido contra as duas cores que de fato são pintadas (o PHP usava sempre
  branco; revisão 1, web1-01: a conta comparava com o preto puro e punha
  `#212529` sobre o azul `#0d6efd` do modelo padrão, 3,43:1); a "Folga" da
  legenda usa o cinza do Bootstrap (o `#adb5bd` sobre `#f1f3f5` dava 1,9:1).
  Revisão 1: as iniciais dos dias da semana usam a cor do texto (web1-03); o
  "Imprimir" é `btn-outline-secondary`, que acompanha o tema (web1-02; o
  `btn-outline-dark` do PHP dava 1,14:1 no escuro, PDR128); as letras da
  legenda são lidas pelo leitor de tela (web1-05, como no PHP); a folha
  impressa mantém os fundos (XR130).
- Vencimentos: o lápis da aba Vencimentos da ficha só aparece com
  `expirations.edit` (o PHP mostrava a todos e recusava ao salvar); no
  anonimizado não aparece nenhum botão que grave (XR31).
- Férias: o status atual que não está no formulário continua na lista de
  escolha (não some ao editar).
- Vacinas: a aba da ficha abre por `#tabVacinas` e pelo `#vacinas` do
  tradutor, sem reescrever o endereço; o selo da aba conta vencida, vencendo,
  pendente e incompleta (vermelho com alguma). A recusa do catálogo (nome
  vazio, lista de dias inválida, nome repetido) fica no formulário com o que
  foi digitado; `?editar=` de vacina inexistente avisa "Vacina não
  encontrada." (XR118).
- Depois de excluir num formulário (compromisso, férias), a tela não pede de
  novo o registro excluído (`foraDoFormulario` em `comum.tsx`): achado do
  e2e, era um 404 no console.

### 30.3 Testes e verificações desta etapa

- `e2e/rh-parte-b.spec.ts`: 10 testes, e o projeto `rh` inteiro (36 testes,
  com os da parte a) passa com dois workers. O e2e da Manutenção continua
  passando com a grade extraída para `GradeDoMes` (mesmo DOM e classes).
- Comparação com o PHP (mesmo banco, PHP 8.3 no `php -S`): painel e
  solicitações de vacina, aba Vacinas da ficha, vencimentos, férias, escalas
  (semana, mensal e folha), agenda e catálogo, em 1280 e 390 px. Diferenças
  só as da §30.2 e o menu lateral (o do app só mostra o que já tem tela).

- Rodada completa (`pnpm e2e`, dois workers) no fim desta etapa: 484
  passaram, um falhou e 41 não rodaram por dependência. O que falhou é o
  web-15 de `revisao-2.spec.ts` (Intranet: o botão "Salvar documento" não
  fica disponível em 30 s): falhou na mesma posição em duas rodadas
  completas, e passou sozinho, ao lado das `rh-*.spec.ts` e depois de
  `planejamento.spec.ts` num só worker; não toca o RH e fica para a frente
  da Intranet. Os 41 projetos seguintes rodaram à parte e passaram, menos
  um caso da Aparência que caiu no apoio `entrar` ("Informe usuário e
  senha.", a instabilidade do §29.5): o apoio passou a conferir o campo de
  usuário antes de enviar e a tentar de novo (`e2e/apoio/telas.ts`), e o
  `aparencia.spec.ts` inteiro passou (12 testes).

### 30.4 Pendências

- Parte (c): o pedido de férias e de troca pelo funcionário e o envio do
  comprovante de vacina (Minha Área) usam os serviços prontos (§29.3); a
  aprovação da troca pelo RH entra junto (a API já tem
  `POST /rh/escalas/:id/troca/aprovar`).
- Roteiro dos testadores da parte (b) e medições com volume: etapa Integrar.
- O web-15 da Intranet na rodada completa (§30.3).

## 31. Estado na publicação (etapa 6b — Deploy)

Etapa Deploy da parte (b), 25/12/2026. **Preparado, não ligado**, como na
§16: executor `php`, timer da `rh-rotina` só com `TAREFAS_NODE=1`. O
runbook é o `deploy/vps/README.md`, §20 ("RH no servidor (etapa 6b)").

### 31.1 Privilégios do banco

As nove tabelas da parte (b) têm linha própria em
`deploy/vps/mariadb/webapp-privilegios.txt`, agora **por coluna também no
SELECT** (a §26 dizia "todas"). Método, o mesmo da §16: os testes de
integração, diferenciais e de unidade do RH (partes a e b) e o
`usuario-do-banco.test.ts` rodaram com a captura do SQL no driver (18 245
consultas); cada tabela/coluna/operação vista virou GRANT. Ficam fora só as
colunas que nada lê: `created_at`/`updated_at` de `rh_expirations`,
`rh_schedules`, `rh_vacations`, `rh_shifts`, `rh_vaccines` e
`rh_employee_vaccines`, o `updated_at` de `rh_vaccine_requests`, o
`created_at` de `rh_shift_templates`, o `rh_expirations.renewed` e o
`rh_vaccines.sources` (nenhuma tela do PHP lê ou grava essas duas). O
`created_at` de `rh_expiration_history` (histórico de renovação) e de
`rh_vaccine_requests` (lista de solicitações) é lido e fica. INSERT, UPDATE
e DELETE seguem a §26; `rh_shift_templates` é só leitura e
`rh_vaccine_requests` nunca é apagada. Sem visão nova
(`webapp-visoes.sql` não muda). O `rh_requests` (era da parte c; com a
divisão da §12, é da parte d) passou a `drizzle`, por coluna, na etapa 6d
([`porte-rh-parte-d.md`](porte-rh-parte-d.md) §8).

Para o SELECT por coluna funcionar, a vacinação deixou de usar `SELECT *`
(`src/modulos/rh/vacinas/servico.ts`: catálogo, uma vacina e os registros
de vários funcionários): com privilégio por coluna o MariaDB recusa o `*`
inteiro, e uma coluna nova na tabela quebraria a tela. As listas
(`COLUNAS_VACINA`, `COLUNAS_REGISTRO`) são as do Drizzle menos as de fora.

O `usuario-do-banco.test.ts` (caso "RH (parte b, §26)") passou a exigir
toda operação por coluna (só o DELETE é da tabela), nenhum `updated_at` no
SELECT, o `rh_shift_templates` exatamente com as seis colunas, sem `sources`
nem `renewed`, e o `created_at` só onde é lido; o mesmo arquivo roda as
rotas das partes (a) e (b) e a `rh-rotina` com o usuário restrito.

### 31.2 Arquivos e Nginx

- O documento do vencimento vai para `documents/` e o comprovante de vacina
  para `vaccines/`, na raiz privada que a §16 já prepara (`RH_PRIVADAS` do
  `permissoes.sh`; `ReadWritePaths` da raiz inteira na unit da API). Nada
  muda no `permissoes.sh` nem na unit; até a etapa 11 esses envios falham no
  VPS de testes como os da parte (a).
- `deploy/vps/nginx/unificar-app.conf`: a regra dos 10 MB passou a pegar
  também `POST /app/api/rh/vencimentos`, `PUT /app/api/rh/vencimentos/<id>`
  e `POST /app/api/rh/vacinas/registros` (nove rotas multipart ao todo).
  Antes um comprovante de 2 MB parava no 1 MB do Nginx com 413 em HTML. O
  `implantacao.test.ts` agora acha as rotas multipart no código do módulo
  (os `app.post`/`app.put` que leem o formulário) e confere que a regra
  pega exatamente essas; a lista das subpastas privadas inclui `vaccines`.
- Agenda: a grade de mês é o `GradeDoMes` do próprio app (o mesmo do
  calendário da Manutenção). Nenhuma biblioteca de calendário, nenhum CDN,
  nenhum host novo na CSP; nenhuma dependência nova nesta etapa.

### 31.3 Rotina, unit e timer

A `rh-rotina` roda `vencimentos` → `vacinas` → `limpeza` (§3.3, §21.4).
Os passos da parte (b) só gravam no banco (notificações, marcas, fila de
e-mail do núcleo, pedidos de renovação): o `rh.conf` não ganhou pasta. As
marcas são reservadas na transação (XR104), o que vale para duas rodadas ao
mesmo tempo e para as marcas que o PHP gravou antes da virada. Registro e
saída só com contagens e ids (decisão de 23/12, item 2). O timer e o
`rh.conf` só mudaram nos comentários.

**Medição** (banco de 5 000 funcionários, 46 667 registros de vacina, 5 000
vencimentos, 1 000 conselhos vencendo, 5 gestores; Node com
`--max-old-space-size=256`, como na unit):

| Rodada                | Tempo | Pico de memória | Efeito                                                                                 |
| --------------------- | ----- | --------------- | -------------------------------------------------------------------------------------- |
| primeira (avisa tudo) | 53 s  | 174 MiB         | 76 002 notificações, 30 000 e-mails na fila, 6 667 pedidos de renovação, 11 667 marcas |
| segunda (nada novo)   | 79 s  | 172 MiB         | nada repetido                                                                          |

Na segunda rodada o tempo vai quase todo para a deduplicação do aviso de
conselho (§22): a consulta em `notifications` por `module`, `title`, `link`
e `created_at` não tem índice que sirva (só `idx_notif_user`), e varre a
tabela uma vez por conselho. Cabe com folga no `TimeoutStartSec=55min`, no
`MemoryMax=512M` e na hora do timer; um hospital real tem bem menos
conselhos na janela. **Tetos mantidos.** Um índice em `notifications` para
essa conferência entra na lista das migrações da etapa 11.

### 31.4 Smoke e ensaio

- `smoke-test.sh --app`: as telas da parte (b) (vencimentos, agenda,
  férias, escalas e a mensal, vacinas, solicitações e o catálogo da
  Administração); 401 em JSON com `no-store` nas rotas da API delas,
  inclusive a exportação dos vencimentos e os downloads (`expiration`,
  `vaccine`); o 413 em JSON acima de 10 MB nas três rotas multipart novas;
  2 MB chegando ao Node nelas; o 413 em JSON com 2 MB nas rotas JSON
  (férias, escalas, agenda, catálogo).
- `ensaio-local.sh tarefas` (função `tarefas_rh_b`): com dados fictícios, a
  `rh-rotina` pela unit e com o usuário de banco de produção — executor
  `php`: nada avisado nem marcado; `node`: um aviso de cada (vencimento
  próximo, vencido, conselho, vacina), as três marcas, os e-mails dos
  vencimentos na fila e o pedido de renovação, as contagens dos dois
  passos no journal, a saída 1 do `PASTA_SEM_ACESSO` depois deles, journal
  sem nome, conselho, vacina nem e-mail; a segunda rodada não repete; duas
  rodadas ao mesmo tempo dão um aviso só; de volta ao `php`, o vencimento
  sem marca não é avisado, e a marca gravada pelo PHP vale para o Node.
- `ensaio-local.sh webapp-testar` aceita `ENSAIO_E2E_ARGS` (por exemplo
  `--project=rh`) para rodar só parte do e2e contra o ensaio.
- O registro da `rh-rotina` com as pastas ainda do PHP: a limpeza de
  órfãos lança `FalhaDaLimpezaRh` (`PASTA_SEM_ACESSO`) depois dos passos, e
  o núcleo grava o registro de quem lança como `"situacao":"falha"`,
  `"motivo":"erro"` e `"contagens":{}`. As contagens dos vencimentos e das
  vacinas ficam no journal (`[rh] vencimentos: …`, `[rh] vacinas: …`), não
  no `unificar-tarefa situação`. Na etapa 11, com as pastas do Node, a
  rotina termina e o registro volta a ter as contagens. O ensaio confere as
  contagens no journal e o registro como falha.
- No `ensaio-local.sh tarefas`, a parte (b) (`tarefas_rh_b`, bloco 5b)
  roda antes da parte (a) (`tarefas_rh`, bloco 5c): ela usa as pastas do RH
  ainda do PHP e deixa o registro em falha, e a (a) termina com a rotina
  inteira `ok` (pastas do Node, etapa 11 imitada), que é o registro que o
  `smoke-test.sh --tarefas` confere em seguida.
- Resultado no ensaio local (25/12/2026). Primeira passada (`subir`,
  `validar`, `webapp`, `webapp-testar` com `--project=rh`, `tarefas`): no
  `webapp-testar`, o bloco da parte (b) do `smoke --app` passou inteiro; o
  e2e deu 111 passados e 11 falhos, todos conhecidos: 4 envios de arquivo
  do RH (atestado e foto da parte a, arquivo do vencimento e comprovante da
  vacina da parte b), que gravam nas pastas do PHP até a etapa 11 (§16), e
  7 da Aparência (`/app/api/aparencia/temas` dá 500 no ensaio), que já
  falhavam no ensaio da integração da etapa 6a. Última passada (`subir`,
  `validar`, `webapp`, `tarefas`, `parar`, `limpar`): tudo com código 0, os
  cenários a–e das duas partes conferidos e o `smoke-test.sh --tarefas` com
  as 102 conferências passando, inclusive a última execução da `rh-rotina`.

### 31.5 Pendências

- Etapa 11: o índice em `notifications` (§31.3); o `vacation_id` da agenda
  (§28.2) entra com GRANT por coluna junto com o código; as raízes do RH ao
  Node (§16).
- A junção com a parte (c) (etapa 6c, em paralelo) toca as mesmas linhas
  do `webapp-privilegios.txt` (cabeçalho), do `unificar-app.conf` (regra do
  RH), do timer da `rh-rotina` e do README: conflito trivial, manter os dois
  lados.

## 32. Estado na integração (etapa 6b — Integrar)

Etapa Integrar da parte (b), 25/12/2026. Nenhum defeito de comportamento
do app foi achado: as falhas das primeiras execuções do roteiro eram do
próprio roteiro automatizado (§32.3), e as medições (§32.6) não mostraram
consulta repetida por linha, pedido sem teto nem rotina que avise em dobro.
Uma ineficiência da escala mensal de um setor foi corrigida (XRI101, §32.7),
com teste de regressão; fora ela, o código do app não mudou. A etapa
acrescentou o roteiro da parte (b), o teste de medições e esta seção. Um
defeito novo do PHP ficou registrado (PDR122, §32.7).

### 32.1 Rodada limpa

`node_modules` e `dist` apagados, bancos de teste e do e2e recriados
(`scripts/banco-local.php --recriar`), `pnpm install --frozen-lockfile
--offline`, `typecheck`, `lint`, `test`, `e2e --workers=2` e
`verificar:permkeys`, tudo por `pesado.sh`. Passaram `install`, `typecheck`,
`lint`, `test` (shared 671, db 307, documentos 82, diagramas 12; API 3 300
passaram e 68 pulados — as medições, que só rodam com a variável própria, e
os que pedem o que esta máquina não tem, como na §17.8) e `verificar:permkeys`
(8 módulos, 248 permissões, 4 painéis). No `e2e`, 483 passaram, 2 falharam e
41 não rodaram: as duas falhas foram da Enfermagem (ENF-27 e web1-02, "Já há
uma importação em andamento"), por disputa da trava da importação com o e2e
de outra frente no mesmo servidor MariaDB (§32.7), e os 41 são as faixas que
o Playwright não começa depois de uma falha (`playwright.config.ts`).

O `e2e` foi repetido inteiro, por `pesado.sh`, depois que o da outra frente
terminou: 484 passaram e 1 falhou — o diagrama do Planejamento
(`planejamento.spec.ts:439`: depois do Ctrl+Z, a tela ainda mostrava
"Alterações não salvas" em vez de "Salvo (v2)"), que tinha passado na
primeira rodada e passou de novo com o arquivo rodando sozinho (10 de 10);
não é do RH. Os testes da Enfermagem passaram. As faixas que não rodaram nas
duas vezes rodaram em seguida, cada uma à parte (`--no-deps`):
`chromium-sozinho` 34 de 34 e `exclusivos-marcados` 7 de 7 (a
`modulo-desligado` não tem teste hoje). Assim, todo teste do e2e passou em
ao menos uma execução, e nenhum teste do RH falhou em nenhuma delas.

### 32.2 Rotina no agendador: diferencial no banco do ambiente de testes

`test/diferencial/rh-rotina-semeado.test.ts` (o mesmo da §17.2, estendido
na etapa API com a parte b): o banco é semeado pelo
`scripts/ambiente-testes.php`, recebe as bordas fictícias da parte (b)
(vencimentos na janela, vencidos, já avisados, conselho com e sem o
vencimento `conselho_regional` da mesma data, doses vencendo e vencidas,
pedidos de vacina em aberto) e o e-mail ligado, com a entrega do PHP
capturada por um `sendmail_path` só do teste. Duas cópias:

- **PHP × Node:** `cron.php --module=rh` numa e `node dist/tarefas.js
rh-rotina` na outra. As linhas mudadas, inseridas e apagadas batem pelo id
  em todas as tabelas `rh_*`, em `notifications` (destinatário, tipo,
  título, mensagem, link) e nas marcas `notified_*`, `alert_notified_at` e
  `expired_notified_at`; os e-mails batem em destinatário, assunto e corpo —
  os do PHP decodificados da caixa do sendmail de teste (base64 ou
  quoted-printable), os do Node lidos da `mail_queue` (a entrega pela fila é
  a decisão de 23/12, XR102).
- **Executor trocado no meio:** com `cron.executor = php`, o Node não grava
  nada; o cron do PHP avisa e marca; trocado para `node`, a rotina do Node
  acha tudo marcado e não avisa, não enfileira e não abre pedido de novo —
  nada em dobro. O caminho de volta (Node e depois PHP) não tem teste: a
  contingência R2 restaura o retrato da virada (decisão de 23/12).
- Saída e registro só com ids e contagens (decisão de 23/12, item 2).

Rodado nesta etapa contra o banco de testes da etapa: 2 de 2 passaram
(12,6 s). O agendador continua o da etapa Deploy
(`unificar-tarefa@rh-rotina.timer`, §31.3).

### 32.3 Roteiro dos testadores no ambiente de testes

[`docs/roteiro-rh.md`](roteiro-rh.md#parte-b-vacinas-vencimentos-férias-escalas-e-agenda):
os casos da parte (b) de `docs/roteiro-de-testes/rh.md` reescritos para o
app, com os mesmos códigos (RH-14 a RH-33, RH-45, RH-51, RH-54, RH-55 e os
passos da parte b de RH-46 e RH-47) e um caso novo da migração (RH-56: a
notificação gravada pela rotina, com o endereço antigo, abre o vencimento
no app). Executado passo a passo por
`apps/web/e2e-ambiente/rh-parte-b.roteiro.ts` (configuração
`playwright.ambiente.config.ts`), só por HTTP, contra o build na porta da
etapa, no banco do ambiente de testes recém-zerado
(`scripts/ambiente-testes.php --recriar`), com a rotina disparada pelo
comando de verdade (`AMBIENTE_COMANDO_ROTINA`, a mesma variável da §17.3).
Os casos que dependem de telas da parte (c) (Minha Área, solicitações do
funcionário) ficam listados no fim do roteiro.

Resultado: **27 de 27 casos da parte (b) passaram**, e, na mesma execução,
os 17 da parte (a) (`rh.roteiro.ts`): 44 de 44. O log da API terminou sem
aviso nem erro.

O que mudou no roteiro em relação ao texto do PHP (anotado com ◆ no
[`roteiro-rh.md`](roteiro-rh.md)):

- A lista de vacinas não tem o botão "Limpar" (o filtro volta em "Todos").
- RH-21 usa o Hugo e RH-27 o Bruno: o painel de vacinas só conta
  funcionários **ativos**, como o PHP, e o Hugo está afastado no ambiente.
- RH-54 (o bloco de férias some com a exclusão, XR109) não aprova antes de
  editar: as férias aprovadas não têm Editar na lista, no PHP e no app; o
  cadastro já cria o bloco na agenda.
- RH-55 usa um intervalo de 60 dias no feed da agenda (o teto é 62, DR131).

Falhas das primeiras execuções, todas do roteiro automatizado (nenhuma do
app): a contagem das solicitações antes de a lista carregar (RH-25),
seletores que casavam mais de um elemento ("Mês" e "Novo Compromisso",
RH-32 e RH-33), a navegação de semanas comparando só o rótulo do intervalo
(RH-31) e o formulário de dose atrás do botão "Registrar dose…" (RH-46).
O RH-08 da parte (a) esperava o texto do painel de acesso de antes da
revisão 2 da etapa 6a; o roteiro e o [`roteiro-rh.md`](roteiro-rh.md)
passaram a ter o texto atual.

### 32.4 Endereços antigos (tradutor)

Os padrões da parte (b) (RHB67, §21.3) estão em `enderecosAntigos.ts` desde a
etapa API e não mudaram: lista de vencimentos com filtros, criação com
funcionário, edição (o link dos avisos), agenda, férias, escalas (semana,
mensal e impressão), vacinas e solicitações, a aba Vacinas da ficha pelo
fragmento `#tabVacinas` e o catálogo na Administração. Testes:
`test/diferencial/rh-tradutor.test.ts` (casos da parte b e os 3 000
endereços sorteados dentro do domínio) e, ponta a ponta, o RH-56 do roteiro:
a notificação que a rotina gravou com
`index.php?m=rh&page=expirations&action=edit&id=N` abre, pelo sino, o
formulário do vencimento N no app.

### 32.5 Colunas lidas e gravadas

A §26 (especificação) e a §31.1 (o que a etapa Deploy levou para o
`deploy/vps/mariadb/webapp-privilegios.txt`, por coluna também no SELECT)
foram conferidas contra o código no fim desta etapa: nada mudou. A única
mudança de código (XRI101) acrescenta à consulta de `rh_shifts` e à de
`rh_vacations` da escala mensal um filtro por `employee_id`, coluna que as
duas já liam. A prova continua nos testes que rodaram na rodada
limpa (§32.1): o `usuario-do-banco.test.ts` percorre as rotas das partes
(a) e (b) e a `rh-rotina` com o usuário restrito (caso "RH (parte b,
§26)"), e o `porte-rh-superficie.test.ts` confere a §8 e as tabelas sem
privilégio contra o arquivo.

### 32.6 Medições

`test/integracao/rh-medicoes-parte-b.test.ts` (só com `MEDIR_RH=1`), numa
cópia do banco de testes, com dados fictícios: 10 000 funcionários em 40
setores (9 000 ativos, 200 com conselho vencendo), 20 000 vencimentos (o
teto do CSV; 3 274 vencidos), 75 120 registros de vacina e 3 030
solicitações, 77 500 plantões no mês corrente, 6 000 compromissos em ±30 dias
e 10 000 férias; quatro administradores recebem os avisos, com o e-mail
ligado. App: `inject` no mesmo processo, tempo, consultas por pedido, pico
de memória (heap) de um pedido e tamanho da resposta; PHP: `php -S` com os
limites da produção (256 MB, 120 s), tempo e pico do próprio pedido.

| Medição                                     | App (p50 / p95) | Consultas | Pico (heap) | Resposta | PHP (p50) | PHP pico | PHP resposta |
| ------------------------------------------- | --------------- | --------- | ----------- | -------- | --------- | -------- | ------------ |
| Vencimentos, 1ª página                      | 14 / 23 ms      | 4         | 0,4 MB      | 4 KB     | 14 ms     | 0,6 MB   | 61 KB        |
| Vencimentos, última página (1 000ª)         | 46 / 67 ms      | 4         | 0,4 MB      | 4 KB     | 48 ms     | 0,6 MB   | 61 KB        |
| Vencimentos, busca por nome                 | 67 / 139 ms     | 4         | 0,4 MB      | 0,5 KB   | —         | —        | —            |
| Vencimentos, só vencidos                    | 8 / 9 ms        | 4         | 0,4 MB      | 4 KB     | —         | —        | —            |
| CSV dos vencimentos, 20 000 linhas          | 98 / 99 ms      | 4         | 18 MB       | 1,7 MB   | 147 ms    | 49 MB    | 1,7 MB       |
| Painel de vacinas, todos (9 000 linhas)     | 556 / 648 ms    | 16        | 54 MB       | 7,0 MB   | 1 391 ms  | 247 MB   | 10,6 MB      |
| Painel de vacinas, só vencidas              | 528 / 609 ms    | 16        | 40 MB       | 2,1 MB   | —         | —        | —            |
| Painel de vacinas, um setor (250 linhas)    | 21 / 26 ms      | 8         | 4,6 MB      | 199 KB   | 42 ms     | 8,0 MB   | 325 KB       |
| Solicitações de vacina (teto de 300)        | 13 / 18 ms      | 3         | 0,9 MB      | 72 KB    | 15 ms     | 1,6 MB   | 340 KB       |
| Aba Vacinas da ficha (120 registros)        | 96 / 101 ms     | 8         | 1,7 MB      | 53 KB    | —         | —        | —            |
| Semana da escala, um setor (1 000 plantões) | 12 / 27 ms      | 6         | 2,4 MB      | 212 KB   | 16 ms     | 4,0 MB   | 906 KB       |
| Escala mensal, todos (9 500 linhas)         | 339 / 420 ms    | 6         | 62 MB       | 10,1 MB  | 599 ms    | 101 MB   | 17,6 MB      |
| Escala mensal, um setor (250 linhas)        | 29 / 33 ms      | 6         | 9,7 MB      | 487 KB   | 127 ms    | 64 MB    | 637 KB       |
| Feed da agenda, 60 dias (2 000 de 6 000)    | 19 / 22 ms      | 3         | 5,6 MB      | 429 KB   | 30 ms     | 13 MB    | 1,7 MB       |
| Férias, 1ª página                           | 18 / 19 ms      | 4         | 0,4 MB      | 3 KB     | 13 ms     | 0,6 MB   | 42 KB        |
| Férias, última página                       | 32 / 35 ms      | 4         | 0,4 MB      | 3 KB     | —         | —        | —            |
| Férias, só aprovadas                        | 8 / 10 ms       | 4         | 0,4 MB      | 3 KB     | —         | —        | —            |

- **Rotina** (`dist/tarefas.js rh-rotina`, com o `--max-old-space-size=256`
  da unit), primeira rodada: 18,9 s e pico de 183 MB do processo, com 45 345
  notificações, 18 965 e-mails na fila, 4 793 pedidos de renovação abertos,
  3 793 marcas de vencimento e 5 176 marcas de dose; segunda rodada (nada
  novo): 5,4 s e 178 MB, sem nenhuma notificação, e-mail, pedido ou marca a
  mais. O cron do PHP na cópia igual: 399 s na primeira rodada (manda cada
  e-mail na hora, um `sendmail` por destinatário) e pico de 144 MB; 8,6 s e
  137 MB na segunda. Cabe com folga no `TimeoutStartSec=55min` e no
  `MemoryMax=512M` da unit (§31.3); a deduplicação do conselho sem índice
  (§31.3) custou pouco aqui (200 conselhos, metade cobertos pelo vencimento
  da mesma data).
- **Consultas por pedido** não crescem com o volume em nenhuma tela: o
  painel de vacinas lê os registros dos ativos em lotes de 1 000 ids (as 16
  consultas são 9 lotes, o catálogo duas vezes, os funcionários, os setores e
  o contador de "para validar"), sem consulta por funcionário.
- **Painel de vacinas e escala mensal sem setor** são as telas mais pesadas,
  como no PHP: as duas trazem todos os funcionários. O app usa 4 a 5 vezes
  menos memória por pedido que o PHP (54 MB contra 247 MB no painel) e
  responde em metade do tempo; o PHP fica a 9 MB do `memory_limit` com 9 000
  ativos (PDR122). Mas no PHP o `memory_limit` derruba só o pedido, e no
  Node um processo atende todos os módulos: esgotar o heap de 512 MB derruba
  todos. A revisão 1 (carga1-02) mediu a queda do processo a partir de cerca
  de 25 painéis completos ao mesmo tempo com 9 000 ativos, e 100 simultâneos
  sem queda com 3 000 (o porte real). Por isso, e pela regra do §8 da
  migração (o limite que no PHP derruba só o pedido vira teto explícito), as
  duas leituras entram desde a revisão 1 nas vagas das leituras pesadas
  (XR126: 4 ao mesmo tempo, fila de 16, espera de 20 s; lotado, 503 com
  `Retry-After`).
- **Escala mensal de um setor** (XRI101): antes da correção, 120 / 144 ms e
  36 MB de heap por pedido para 250 linhas, porque a consulta lia os 77 500
  plantões do mês (e todas as férias do mês) e descartava os de fora da
  grade — o mesmo que o PHP faz (64 MB). Com o filtro pelas pessoas da
  grade: 29 / 33 ms e 9,7 MB, com a mesma resposta (487 KB).
- As respostas do app são menores que as páginas do PHP (o painel de
  vacinas, 7,0 MB de JSON contra 10,6 MB de HTML; a escala mensal, 10,1 MB
  contra 17,6 MB; o feed da agenda, 429 KB com o teto de 2 000 eventos contra
  1,7 MB sem teto).

### 32.7 Achados e correções desta etapa

- **XRI101 — escala mensal de um setor lia os plantões do mês inteiro.**
  `escalaMensal` (`apps/api/src/modulos/rh/escalas.ts`) carregava todos os
  plantões e todas as férias do mês, de todos os setores, e só depois
  montava as linhas do setor pedido (36 MB por pedido no banco das medições,
  §32.6). Agora, com setor, as duas consultas leem só as pessoas da grade
  (`employee_id IN (...)`; setor vazio não consulta); a cobertura em outro
  setor continua na linha da pessoa (RHB50), porque o filtro é pela pessoa e
  não pelo setor do plantão. Teste: `rh-parte-b.test.ts`, caso "mensal de um
  setor" — as linhas do setor são iguais às mesmas linhas da grade inteira,
  com cobertura em outro setor, dois plantões no dia (vale o de menor
  início, DR135), plantão em dia de férias (P vence F), afastamento a partir do dia
  15 e setor sem ninguém. Filtrar pelo setor do plantão (o erro que o teste
  vigia) faz o caso falhar.
- **Roteiro (§32.3): nenhum defeito do app.** As falhas do roteiro
  automatizado foram corrigidas nele; o RH-08 da parte (a) e o texto do
  [`roteiro-rh.md`](roteiro-rh.md) ganharam o texto atual do painel de
  acesso.
- **Teste de medições:** a primeira execução filtrou o painel, a semana e a
  mensal por um setor que só tinha afastados (o primeiro dos 40, onde caem
  os funcionários de número múltiplo de 20), e a segunda, um setor sem
  plantão; o teste passou a medir um setor só de ativos e com plantões e a
  conferir que o painel e a semana filtrados vêm cheios.
- **Rodada limpa (§32.1): duas falhas do e2e fora do RH, por disputa entre
  frentes.** O ENF-27 (`enfermagem-fluxos.spec.ts`) e o web1-02
  (`enfermagem-revisao1.spec.ts`) receberam "Já há uma importação em
  andamento": a trava da importação da Enfermagem
  (`GET_LOCK('unificar:enfermagem:importacao')`, XE8) vale para o servidor
  MariaDB inteiro, e o e2e de outra frente, com outro banco no mesmo
  servidor, importava na mesma hora. Não é defeito do RH nem desta etapa (o
  código da Enfermagem não mudou): o `enfermagem-fluxos.spec.ts` sozinho
  passou, e o e2e repetido sem a outra frente rodando está na §32.1. A trava
  e as outras do mesmo tipo ficam na §32.9 (desde a junção da etapa 6b, com
  o banco no nome).

Defeito do PHP achado nesta etapa (registrado; decisão de 24/12/2026):

| PDR    | Gravidade | Defeito                                                                                                                                                                                                                                    | Como reproduzir                                                                                                                                                                            | No app                                                    |
| ------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| PDR122 | baixa     | O painel de vacinas (`index.php?m=rh&page=vaccines`, sem filtro) monta na memória a avaliação de todos os ativos e todos os registros antes de desenhar a página: com 9 000 ativos e ~8 registros cada, o pedido chega a 247 MB de 256 MB. | Banco do `rh-medicoes-parte-b.test.ts` (`MEDIR_RH=1`); abrir o painel sem filtro no `php -S` com `memory_limit=256M` e ler o pico do pedido. Com mais ativos, a página morre sem resposta. | 54 MB por pedido no mesmo banco; registros lidos em lotes |

### 32.8 Resultado final e estado dos requisitos

- **Rodada limpa** (§32.1): `install`, `typecheck`, `lint`, `test` e
  `verificar:permkeys` verdes na primeira rodada. No `e2e`, as falhas foram
  todas fora do RH: na primeira rodada, duas da Enfermagem, por disputa da
  trava da importação com outra frente (§32.7); repetido inteiro sem a outra
  frente, a Enfermagem passou e falhou só o diagrama do Planejamento, que
  passou sozinho; os 41 testes das faixas que as falhas impediram passaram
  rodando à parte. Nenhum teste do RH falhou.
- **Rotina no agendador** (§32.2): o diferencial no banco semeado pelo
  `scripts/ambiente-testes.php` passou (2 de 2): as mesmas linhas pelo id, as
  mesmas notificações e os mesmos e-mails que o cron do PHP, e nada em dobro
  com o executor trocado no meio.
- **Roteiro** (§32.3): 44 de 44 casos passaram (27 da parte b e os 17 da parte
  a) no banco do ambiente de testes recém-zerado, contra o build, com a rotina
  disparada pelo comando de verdade.
- **Medições** (§32.6): no banco de 10 000 funcionários, nenhuma tela faz
  consulta por linha; as listas paginadas, o CSV, as solicitações e o feed da
  agenda têm teto (o painel de vacinas e a escala mensal sem setor trazem
  todos, como no PHP, e desde a revisão 1 rodam nas vagas das leituras
  pesadas, XR126). O app usou menos memória que o PHP em todas as
  telas comparadas e foi mais rápido nas pesadas (CSV, painel, escalas,
  agenda); nas listas paginadas, os tempos ficaram próximos (14 contra 14 ms
  nos vencimentos, 18 contra 13 ms nas férias). A rotina do Node levou 18,9 s
  na primeira rodada sobre o banco cheio, contra 399 s do cron do PHP, e 5,4 s
  na segunda (nada a avisar), contra 8,6 s.
- **Correção** (§32.7): só a XRI101 (escala mensal de um setor), com teste de
  regressão que falha com o filtro errado.

Estado dos requisitos: RHB1–RHB67 implementados como em §29 (servidor), §30
(web) e §31 (publicação), cobertos pelos testes de §29.1 e §30.3, pelo roteiro
(§32.3), pelo diferencial da rotina (§32.2) e pelas medições (§32.6). Nesta
etapa mudou só o RHB50 (escala mensal): com setor, as consultas leem só as
pessoas da grade, com o mesmo resultado (XRI101). Os demais não mudaram. Os
gestos da parte (b) que só existem em tela da parte (c) continuam como
serviços prontos (§29.3), e os defeitos do PHP desta parte são os da §24 mais
o PDR122 (§32.7), registrados sem correção no PHP (decisão de 24/12/2026).

### 32.9 Pendências

- Etapa 11 (sem mudança): o índice em `notifications` para a deduplicação
  do conselho (§31.3), o `vacation_id` da agenda (§28.2) e as raízes do RH
  ao Node (§16).
- Carga (§32.6): o painel de vacinas e a escala mensal sem setor trazem
  todos os funcionários, como no PHP; desde a revisão 1 rodam nas vagas das
  leituras pesadas (XR126), que impedem a queda do processo mas não encurtam
  cada pedido. Se o porte real crescer para perto de 10 000 ativos, cabe
  paginar as duas telas.
- Casos do roteiro que dependem da parte (c) (Minha Área, pedidos do
  funcionário): listados no fim do [`roteiro-rh.md`](roteiro-rh.md), para a
  etapa 6c.
- Travas do servidor MariaDB sem o nome do banco (achado da rodada limpa,
  §32.7): a importação da Enfermagem (`unificar:enfermagem:importacao`), as
  migrações (`unificar:migracoes`), o teste de e-mail
  (`unificar:email-teste`), a Aparência (`unificar:aparencia`) e a conversa
  direta do chat (`unificar:chat:direta:<a>-<b>`) travam todos os bancos do
  mesmo servidor, ao contrário das tarefas (`unificar:tarefa:<nome>:<banco>`,
  `nucleo/tarefas/executor.ts`) e das travas do RH (`MD5(DATABASE())` no
  nome). Só pesa com mais de um banco do Unificar no mesmo servidor (as
  frentes de teste desta máquina; na produção, um banco de testes ao lado do
  de produção). Nenhuma é do RH: cabe ao módulo de cada uma pôr o banco no
  nome, como o executor de tarefas faz. O PHP não usa nenhuma delas (a única
  trava comum aos dois, a do reenvio de senhas do RH, já leva o banco).
  **Feito na junção da etapa 6b:** as cinco passaram ao nome do núcleo,
  `CONCAT(<base>, ':', LEFT(MD5(DATABASE()), 7))` (`Nucleo.SQL_NOME_DA_TRAVA`,
  o mesmo das tarefas), com a base exportada por cada módulo
  (`TRAVA_MIGRACOES`, `TRAVA_EMAIL_TESTE`, `TRAVA_APARENCIA`,
  `TRAVA_IMPORTACAO`, `travaDaDireta`). Testes:
  `test/integracao/travas-com-o-banco.test.ts` (para cada base, o mesmo
  banco continua exclusivo e outro banco no mesmo servidor não bloqueia; a
  Aparência, a conversa direta e o "Testar entrega" pela função de verdade),
  os casos novos de outro banco nas migrações (`administracao-comandos`) e na
  importação da Enfermagem (`enfermagem-rotas`), e a guarda estática
  `test/unidade/travas-com-o-banco.test.ts` (nenhum `GET_LOCK` do `src/` com
  o nome em literal ou só o parâmetro). Com o nome antigo de volta (mutante),
  os casos do mesmo banco e a guarda falham. Durante a junção, uma conexão
  parada de outra frente segurava a trava antiga da importação da
  Enfermagem havia mais de cinco minutos: com o nome antigo, a importação
  deste banco respondia 409 de imediato; com o novo, passou.

## 33. Revisão, rodada 1 (parte b)

Achados confirmados da revisão adversarial da parte (b) — segurança,
fidelidade, web e carga/publicação: 19 (seg1-01..04, fid1-01..06, web1-01..05,
web1-07, carga1-01 e carga1-02) —, cada um com o teste de regressão que falha
com o defeito e passa com a correção. A prova foi feita reintroduzindo cada
defeito (com cópias dos arquivos, sem tocar no histórico): 14 dos 15 casos de
`test/integracao/rh-parte-b-revisao1.test.ts` falharam com o código anterior
(o que passa nos dois lados é a guarda do comportamento que não mudou); os
dois casos novos do `rh-parte-b-fluxos` falharam com a neutralização do CSV e
o escape da busca tirados, e o normalizador antigo da auditoria falhou num
banco recém-criado; o `rh-rotina-semeado` falhou com a regra antiga do
conselho; o `implantacao.test.ts` falhou antes do bloco novo do Nginx; os
cinco testes do e2e `aparencia-rh-parte-b.spec.ts` falharam num build com os
arquivos da web anteriores (o da folha impressa também só com o `rh.css`
anterior). Os diferenciais novos do `rh-parte-b-motores` (fid1-05) passaram
de primeira: provam paridade, não corrigem defeito.

### 33.1 O que mudou, por achado

| Id        | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Teste                                                                                                                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-01   | A porta de `GET /funcionarios/:id/vacinas` passa a `{ todas: ['rh:employees.view', 'rh:vaccines.view'] }`, a da ficha do PHP (`EmployeeController::show`): quem tem só `vaccines.view` não lê sorologia, motivo da dispensa nem observações (o painel de vacinas continua com `vaccines.view`). §3.1, §21.1 e RHB64 corrigidos.                                                                                                                                                                                                                                                      | `rh-parte-b-revisao1` (seg1-01: só `vaccines.view` → 403; as duas → 200); matriz do `rh-parte-b.test.ts`; `porte-rh-superficie` (a §3.1 contra as rotas)                                                                                 |
| seg1-02   | XR122: recusar só comprovante pendente (`verified = 0`); validado ou lançado pelo RH → 409 "Só comprovante pendente pode ser recusado.", nada apagado (sai só pela exclusão, com `vaccines.delete`). Na mesma correção, XR131: a recusa devolve a solicitação para `aberta` antes de apagar o registro. PDR123 (alta) e PDR130 registrados.                                                                                                                                                                                                                                          | `rh-parte-b-revisao1` (seg1-02: validado → 409, linha intacta, nada auditado como `reject`; pendente → recusa apaga e a solicitação volta a `aberta`)                                                                                    |
| seg1-03   | XR123: `abrirSolicitacao` numa transação com `SELECT … FROM rh_employees WHERE id = ? FOR UPDATE`, confere de novo a solicitação aberta, insere e só avisa e enfileira o e-mail depois do `COMMIT`, quando ela é nova (a renovação da rotina e o "Pedir a todos" passam pelo mesmo caminho). PDR124 registrado.                                                                                                                                                                                                                                                                      | `rh-parte-b-revisao1` (seg1-03: 12 pedidos HTTP simultâneos em duas sessões → 1 solicitação, 1 aviso, 1 e-mail; 4 chamadas paralelas ao serviço → só uma nova)                                                                           |
| seg1-04   | XR125: a resposta da decisão de férias tem teto de 65 535 bytes (422 com o campo `response`; nada muda); a mensagem do aviso é cortada como no PHP (`caberNoAviso`: 65 532 bytes + "…", U6) em vez de o `notificar()` recusar e a decisão virar 500. PDR129 registrado.                                                                                                                                                                                                                                                                                                              | `rh-parte-b-revisao1` (seg1-04: acima do teto → 422 e as férias continuam solicitadas, também com a solicitação ligada; dentro do teto com a mensagem longa → aprova e corta o aviso)                                                    |
| fid1-01   | DR104 corrigida: o conselho só é coberto pelo vencimento `conselho_regional` da mesma data quando esse já avisou (`notified_at`) ou avisa nesta janela (`alert_days ≥ 30`); senão o aviso do conselho sai, com o link do vencimento.                                                                                                                                                                                                                                                                                                                                                 | `rh-parte-b-revisao1` (fid1-01, `alert_days` 10 e 30); `rh-rotina-semeado` (no banco semeado, um funcionário com `alert_days` 10 recebe do app o aviso do conselho, com o link do vencimento; outro com 30 fica coberto pelo vencimento) |
| fid1-02   | Escala com início = fim aceita como plantão de 24 h (o PHP grava e o catálogo semeado tem "Plantonista 24h"); recusa só horário inválido, com "Informe início e fim válidos (HH:MM)."; o conflito conta as 24 h. PDR114 e XR112 revistos.                                                                                                                                                                                                                                                                                                                                            | `rh-parte-b-revisao1` (fid1-02: 07:00–07:00 grava, conflita com plantão do mesmo dia e com o início do dia seguinte, encosta às 07:00 sem conflito)                                                                                      |
| fid1-03   | XR128 (estende o XR11 à parte b): o CSV dos vencimentos neutraliza a célula que começa com `-`, `=`, `@` ou `+` com um apóstrofo; o resto sai byte a byte igual ao do PHP. §25.2 e RHB18 corrigidos.                                                                                                                                                                                                                                                                                                                                                                                 | `rh-parte-b-fluxos` ("fid1-03": CSV do PHP × CSV do app no mesmo banco)                                                                                                                                                                  |
| fid1-04   | XR129 (estende o XR34 à RHB8): a busca da lista de vencimentos é literal; no PHP, `%` casa tudo. RHB8 corrigido.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `rh-parte-b-fluxos` ("fid1-04": total do rodapé do PHP × `paginacao.total` do app, com `''`, um título e `%`)                                                                                                                            |
| fid1-05   | Os diferenciais prometidos na §25.1 escritos: `test/diferencial/rh-parte-b-motores.test.ts` com o harness `php/rh-parte-b.php` — 300 casos sorteados × `Vaccine::evaluate` vivo em três relógios fixos (libfaketime: 29/02/2028 10:00, 31/12/2027 23:30, 01/01/2028 00:30), 400 de `Vacation::overlapping`, 400 de `Shift::hasConflict` no mesmo dia e `ShiftController::buildMonthly` × `escalaMensal` em fevereiro de 2027 e de 2028, abril e janeiro. A rotina com relógio fixo em 29/02 e na virada do mês fica **sem prova** e a promessa foi rebaixada na §25.3, com o motivo. | `rh-parte-b-motores` (9 testes)                                                                                                                                                                                                          |
| fid1-06   | O normalizador da auditoria do `rh-parte-b-fluxos` troca os ids por chave do JSON (`employee_id`, `vaccine_id`) e o alvo só na coluna `entity_id`, sem trocar números soltos no texto; as sequências de `rh_employees`, `rh_expirations` e `rh_employee_vaccines` são alinhadas no início, de modo que a colisão de ids que derrubava o teste num banco novo acontece sempre e fica coberta.                                                                                                                                                                                         | `rh-parte-b-fluxos` num banco recém-criado (antes: 2 falhas; depois: 7 de 7)                                                                                                                                                             |
| web1-01   | `textoSobre` (`Escalas.tsx`) compara o contraste da cor com o branco e com o `#212529` que de fato é pintado e fica com o maior (a conta comparava com o preto puro e punha `#212529` sobre o azul `#0d6efd` do modelo padrão: 3,43:1). §30.2 corrigida.                                                                                                                                                                                                                                                                                                                             | e2e `aparencia-rh-parte-b.spec.ts` (selo do modelo e célula P ≥ 4,5:1 nos três temas)                                                                                                                                                    |
| web1-02   | "Imprimir" da escala mensal com `btn-outline-secondary`, que acompanha o tema (o `btn-outline-dark` dava 1,14:1 no escuro). PDR128 registrado.                                                                                                                                                                                                                                                                                                                                                                                                                                       | e2e `aparencia-rh-parte-b.spec.ts` (classe e medição nos temas escuro e "seguir o aparelho")                                                                                                                                             |
| web1-03   | `.esc-dow` com a cor do texto da célula (`inherit`), sem o cinza próprio (4,33:1 no claro; 3,81 e 2,18:1 no escuro).                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | e2e `aparencia-rh-parte-b.spec.ts` (nenhum texto abaixo de 4,5:1 na semana e na mensal, nos três temas)                                                                                                                                  |
| web1-04   | XR130: `print-color-adjust: exact` (e o `-webkit-`) em `.rh-escala-impressa`: sem "Gráficos de fundo", o azul do P, o amarelo do F, o cinza do A e o sombreado do fim de semana continuam. PDR127 registrado.                                                                                                                                                                                                                                                                                                                                                                        | e2e `aparencia-rh-parte-b.spec.ts` (estilo calculado na folha e na célula P; PDF com `printBackground: false` com o fundo azul pintado)                                                                                                  |
| web1-05   | Legenda da escala mensal sem `aria-hidden` nas letras (fica só no "·" da Folga): o leitor lê "P Plantão", "F Férias", "A Afastado", como no PHP.                                                                                                                                                                                                                                                                                                                                                                                                                                     | e2e `aparencia-rh-parte-b.spec.ts` (árvore de acessibilidade da legenda)                                                                                                                                                                 |
| web1-07   | XR127: emissão ≤ vencimento (`ordemDoVencimentoValida`) e, com as duas horas, fim depois do início (`ordemDoCompromissoValida`), no servidor (422 no cadastro e na edição) e no formulário (aviso no topo, com foco, sem ir ao servidor). PDR125 e PDR126 registrados.                                                                                                                                                                                                                                                                                                               | `rh-parte-b-revisao1` (web1-07); e2e `aparencia-rh-parte-b.spec.ts` (aviso com foco, nenhum POST/PUT sai)                                                                                                                                |
| carga1-01 | XR124: "Pedir a todos" com `GET_LOCK(CONCAT('unificar.rh_vacinas_lote.', MD5(DATABASE())), 0)` (409 "Já há um pedido a todos em andamento. Aguarde e confira as solicitações." com outra execução), cada funcionário pelo pedido atômico (XR123) e o total anunciado contando só as solicitações novas; Nginx: `location = /app/api/rh/vacinas/solicitacoes/lote` com `proxy_read_timeout 300s` (o precedente do criar-todos, §17.6), em `deploy/vps/nginx/unificar-app.conf`.                                                                                                       | `rh-parte-b-revisao1` (carga1-01: trava tomada → 409 e nada criado; duas execuções juntas → nenhum par em dobro e o total anunciado é o criado); `implantacao.test.ts` (DR9: o bloco do Nginx e a rota registrada como POST)             |
| carga1-02 | XR126: painel de vacinas e escala mensal sem setor nas vagas das leituras pesadas (`apps/api/src/modulos/rh/leiturasPesadas.ts`: 4 ao mesmo tempo, fila de 16, espera de 20 s; lotado, 503 com `Retry-After: 10` e "Muitas consultas pesadas ao mesmo tempo. Tente de novo em instantes."); a escala mensal de um setor não passa pelas vagas. §32.6, §32.8 e §32.9 corrigidos com os números medidos pela revisão, sem o argumento de paridade com o PHP.                                                                                                                           | `rh-parte-b-revisao1` (carga1-02: vagas e fila ocupadas → 503 com `Retry-After`; com setor, a mensal responde sem esperar)                                                                                                               |

**Núcleo tocado:** nenhum arquivo do núcleo mudou; as vagas usam o
`Vagas`/`Lotado` de `nucleo/documentos/carga.ts` (o mesmo limitador do CSV dos
funcionários) e o corte do aviso usa o `caberNoAviso` já usado pela rotina
(DR133).

### 33.2 Decisão nova (padrão a confirmar pelo dono)

| DR    | Decisão                                                                                                                                                                                                                                                                                                          | Por quê                                                                                                                                                                                                                                              |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DR139 | Vagas das leituras pesadas do RH (XR126): 4 ao mesmo tempo no processo, fila de 16, espera de até 20 s; lotado, 503 com `Retry-After: 10`; sem vaga por pessoa (duas abas da mesma pessoa só esperam a vez), como as leituras pesadas da Manutenção. Valem para o painel de vacinas e a escala mensal sem setor. | Quatro painéis completos com 9 000 ativos usam ~220 MB de heap (54 MB cada, §32.6), abaixo dos 512 MB do processo; a fila absorve o pico de uma manhã sem derrubar os outros módulos. Para mudar, trocar as três constantes de `leiturasPesadas.ts`. |

### 33.3 Divergências e defeitos do PHP registrados nesta rodada

Divergências novas: XR122 a XR131 (§21.5 e §23). Revistas: XR112 (o plantão
de 24 h é aceito, como no PHP) e a DR104 (cobertura do conselho).

Defeitos do PHP novos: PDR123 a PDR130 (§24), com gravidade e receita de
reprodução. Revisto: PDR114 (início igual ao fim não é defeito). O PDR123 é de
gravidade **alta** (recusar comprovante apaga qualquer registro de vacina só
com `vaccines.edit`); o PDR124 (corrida no pedido de comprovante) é baixo.
Nenhum foi corrigido no PHP: pela decisão do dono de 24/12/2026, ficam no PHP
até a virada, e o app corrige cada um (a XR citada na §24).

### 33.4 Estado final dos requisitos afetados

- **RHB8** (busca da lista de vencimentos): literal no app (XR129), coberta
  pelo diferencial do total.
- **RHB13, RHB16** (gravar e atualizar vencimento) e **RHB30, RHB31**
  (compromisso): a ordem das datas e das horas é conferida no servidor e no
  formulário (XR127).
- **RHB18** (CSV dos vencimentos): byte a byte o do PHP, menos o apóstrofo
  das fórmulas (XR128).
- **RHB23/RHB26 com a DR104** (aviso do conselho): coberto pelo vencimento só
  quando esse avisa (fid1-01).
- **RHB39** (decisão de férias): teto da resposta e aviso cortado (XR125).
- **RHB45** (adicionar escala): plantão de 24 h aceito (fid1-02, XR112).
- **RHB50** (escala mensal): contraste do P e das iniciais, botão "Imprimir"
  e legenda (web1-01, 02, 03, 05), folha impressa com os fundos (XR130) e,
  sem setor, nas vagas (XR126).
- **RHB53** (painel de vacinas): nas vagas (XR126).
- **RHB57** (validar/recusar comprovante): só pendente (XR122) e a
  solicitação volta de fato (XR131).
- **RHB59** (pedir comprovante): atômico (XR123).
- **RHB60** (pedir a todos): uma execução por vez, total só das novas, Nginx
  com 300 s (XR124).
- **RHB64** (aba Vacinas da ficha): `employees.view` + `vaccines.view`
  (seg1-01).

Os demais requisitos da parte (b) continuam como na §32.8. A §25 (testes)
foi corrigida para dizer onde cada promessa está provada; a única promessa
sem prova é a da rotina com relógio fixo (§25.3).

### 33.5 Encaixe com a parte (c)

- A tela Solicitações da parte (c) chama `decidirFerias`: o teto da resposta
  (XR125) está na rota de férias da parte (b), não no serviço; a rota da (c)
  aplica o mesmo `tetoTexto('Resposta', …)` antes de chamar (§28.1).
- O envio de comprovante pelo funcionário (Minha Área, parte c) grava
  `verified = 0`: é esse registro que a recusa do RH (XR122) aceita.
- O pedido do funcionário que reabre uma solicitação de vacina, se a (c)
  criar um, passa pelo `abrirSolicitacao` (XR123), para não duplicar com a
  rotina e com o "Pedir a todos".

### 33.6 Verificações da rodada (26/12/2026)

- `pnpm typecheck` e `pnpm lint`: limpos. `pnpm verificar:permkeys`:
  catálogo igual ao dos `module.php` (8 módulos, 248 permissões, 4 painéis).
- `pnpm test`: API com 216 arquivos e 3 326 testes passando (68 pulados,
  os de sempre); `shared` 671, `db` 307, `documentos` 82, `diagramas` 12. O
  `medir-documentos` recusa banco cujo nome não tenha um segmento de teste
  (`teste`, `e2e`…): a rodada usa um banco `…_teste`.
- `pnpm e2e --workers=2`: 531 passando, inclusive o
  `aparencia-rh-parte-b` novo (projeto `exclusivos`).
- `php tests/caracterizacao/verificar.php`: os 7 alvos idênticos ao golden.
- `deploy/vps`: `bash -n` e `shellcheck -x` limpos nos 15 scripts. Ensaio
  local (`subir`, `validar`, `webapp`, `webapp-testar` com
  `--project=rh --project=exclusivos rh-parte-b`, `tarefas`, `parar`,
  `limpar`): o `location` do "Pedir a todos" está no Nginx do ensaio com
  `proxy_read_timeout 300s` e um POST sem sessão chega ao Node (401 em
  JSON); `smoke-test.sh --app` com 354 conferências e
  `smoke-test.sh --tarefas` com 102, todas passando; no e2e, 13 passando e
  2 falhas já conhecidas do §31.4 (o arquivo do vencimento e o comprovante
  da vacina gravam nas pastas do RH, que são do PHP até a etapa 11).

---

## 34. Revisão: correção das correções (parte b)

Uma verificação independente das correções da §33 achou duas que resolviam
pela metade: seg1-03 (a solicitação de vacina ainda duplicava quando o
pedido disputava com a rotina) e web1-07 (a regra da ordem das horas recusava
o compromisso legítimo que passa da meia-noite e travava a edição dos
registros antigos). As duas foram corrigidas com teste que falha com o
código da §33 e passa com o de agora. A prova foi feita reintroduzindo o
código anterior (cópias dos arquivos, sem tocar no histórico):

- seg1-03: com o `vacinas/servico.ts` e o `rotinaParteB.ts` da §33, os quatro
  casos seg1-03 de `test/integracao/rh-parte-b-correcoes.test.ts` falham. O
  da transação de fora devolve `{ nova: true }` em vez da solicitação
  existente; rotina × outra conexão dá 2 solicitações abertas, 1 aviso e
  1 e-mail; rotina × "Pedir comprovante" dá 2 abertas, 2 avisos e 2 e-mails,
  que é a sonda S3 da verificação; o das consultas falha porque não há
  isolamento nem `FOR UPDATE`. Tirando só o `FOR UPDATE` da reconferência
  (com o READ COMMITTED mantido), falham o da transação de fora e o das
  consultas.
- web1-07: com `apps/api/src/modulos/rh/agenda.ts`, `vencimentos.ts`,
  `packages/shared/src/rh/agenda.ts` e `mensagensParteB.ts` da §33, os três
  casos web1-07 do mesmo arquivo falham (422 em vez de 200). Num build com
  esses arquivos e os da web (`Agenda.tsx`, `Vencimentos.tsx`) da §33, os
  dois testes do e2e `rh-parte-b-correcoes.spec.ts` falham: a caixa "Termina
  no dia seguinte" não aparece, e o "Compromisso atualizado." também não,
  porque o PUT não sai.

### 34.1 O que mudou, por achado

| Id      | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Teste                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| seg1-03 | `solicitacaoEmAberto(…, { travar: true })` faz a leitura com `FOR UPDATE`. É essa a reconferência do `abrirSolicitacao` depois do `SELECT … FROM rh_employees … FOR UPDATE`. No InnoDB, a leitura que trava lê a última versão gravada, e não a foto da transação. Por isso a chamada que vira savepoint da transação da rotina enxerga o pedido que outra conexão gravou durante a espera e devolve esse pedido, sem aviso nem e-mail. A transação do pedido sozinho e a da rotina (`passoVacinas`) passam a rodar em READ COMMITTED (`ISOLAMENTO_DA_SOLICITACAO`). Assim, a leitura comum da rotina ("já há aberta?") vê o que já foi gravado, e as leituras que travam não travam os vãos do índice `idx_rh_vr_emp`. Os comentários do `servico.ts`, do lote e da rotina foram corrigidos. XR132; o PDR124 passa a apontar para XR123 e XR132.                                                                                                                          | `rh-parte-b-correcoes` (seg1-03), em quatro casos. (1) `abrirSolicitacao` dentro de um `db.transaction` que já fez uma leitura comum, com outra conexão gravando a solicitação enquanto ele espera a trava: devolve a existente, fica 1 aberta e não sai aviso nem e-mail. (2) `passoVacinas` de verdade × outra conexão que grava durante a espera: 1 aberta, nenhum aviso de pedido nem e-mail para a funcionária, e a dose marcada. (3) Rotina × "Pedir comprovante" (POST) na fila da mesma trava: 1 solicitação, 1 aviso e 1 e-mail. (4) Nas consultas, `SET TRANSACTION ISOLATION LEVEL READ COMMITTED` antes do `BEGIN`, no pedido sozinho e na rotina, e a reconferência com `FOR UPDATE`. Os testes seg1-03 do `rh-parte-b-revisao1` (pedidos HTTP simultâneos) continuam.                                                                                                                                                                                                  |
| web1-07 | No `shared`: `terminaNoDiaSeguinte` (com as duas horas, fim igual ou antes do início), `ordemDoCompromissoValida(inicio, fim, diaSeguinte)` e `horasDoCompromissoMudaram`. O campo `dia_seguinte` (a caixa "Termina no dia seguinte", que não é gravada) entra no `CompromissoEntrada`. No servidor, o fim igual ou antes do início só passa com a caixa marcada; no PUT, a ordem só é conferida quando as horas mudam em relação ao gravado (comparadas como HH:MM, também quando chegam como HH:MM:SS). No vencimento, a ordem emissão ≤ vencimento só é conferida no cadastro e quando a edição muda uma das datas. No formulário, a caixa aparece quando o fim é igual ou antes do início e já vem marcada ao reabrir um compromisso gravado assim; o aviso orienta a marcar a caixa ou a corrigir o horário. A lista da agenda mostra "23:00 – 00:30 (dia seguinte)". O formulário do vencimento só confere a ordem quando uma das datas muda. XR133, DR140 e PDR131. | `rh-parte-b-correcoes` (web1-07): POST de 23:00 a 00:30 sem a caixa dá 422 com a orientação; com a caixa, 200, e o feed devolve o início e o fim; 09:00–15:00 sem a caixa, 200; 15:00–09:00 sem a caixa, 422. PUT do registro gravado como o PHP grava (15:00/09:00) mudando só o título, com as horas em HH:MM e em HH:MM:SS: 200. Trocar uma das horas mantendo a ordem invertida, sem a caixa: 422, e nada muda; com a caixa: 200. Vencimento gravado com a emissão depois: renomear dá 200; mexer numa das datas mantendo a inversão dá 422. E2e `rh-parte-b-correcoes.spec.ts`, com o mesmo gesto da pessoa: digitar 23:00 e 00:30 mostra o aviso com foco e nenhum POST sai; marcar a caixa e gravar mostra "(dia seguinte)" na lista e a caixa marcada ao reabrir; no compromisso e no vencimento antigos, mudar só o título e gravar faz os PUTs saírem e responderem 200. O `aparencia-rh-parte-b.spec.ts` (15:00→09:00 recusado no formulário) foi ajustado ao texto novo. |

**Núcleo tocado:** nenhum arquivo do núcleo mudou.

### 34.2 Decisão nova (padrão a confirmar pelo dono)

| DR    | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Por quê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DR140 | Compromisso da agenda com as duas horas e o fim igual ou antes do início é lido como "termina no dia seguinte". Com as horas iguais, são 24 h, como a escala de 24 h (fid1-02). Para gravar assim, a pessoa marca a caixa "Termina no dia seguinte", que não é gravada porque a ordem das horas já diz isso; sem ela, o formulário e o servidor recusam com a orientação. A agenda mostra "(dia seguinte)" depois do fim. O registro antigo com a ordem invertida (o PHP grava qualquer ordem) é lido do mesmo modo e continua editável sem mexer nas horas. | Pega o "15:00 – 09:00" digitado por engano, que era o objetivo da XR127, sem recusar o plantão ou o compromisso noturno legítimo, que o PHP grava e o app mostrava. Não muda o esquema: nada de coluna nova nem de data de fim. Alternativa: recusar sempre e orientar a dividir em dois compromissos. Para trocar, fazer `ordemDoCompromissoValida` (`packages/shared/src/rh/agenda.ts`) ignorar `diaSeguinte`, tirar a caixa do formulário (`Agenda.tsx`) e trocar a mensagem `agendaFimAntesDoInicio`. |

### 34.3 Divergências e defeitos do PHP registrados nesta rodada

Divergências novas: XR132 e XR133 (§21.5 e §23). Revistas: a XR123
(completada pela XR132) e a XR127 (revista pela XR133).

Defeito do PHP novo: PDR131 (baixo; §24). A agenda do PHP descarta o fim do
compromisso que passa da meia-noite e o mostra só com a hora de início. Não
é corrigido no PHP: pela decisão do dono de 24/12/2026, fica no PHP até a
virada, e o app corrige (XR133).

### 34.4 Estado final dos requisitos afetados

- **RHB13, RHB16** (gravar e atualizar vencimento): a ordem das datas é
  conferida no cadastro e, na edição, quando uma delas muda (XR127, XR133).
- **RHB30, RHB31** (compromisso): o que passa da meia-noite é gravado com a
  caixa; a edição que não mexe nas horas não confere a ordem (XR133, DR140).
- **RHB59, RHB60, RHB65** (pedir comprovante, pedir a todos, rotina de
  vacinas): uma solicitação aberta por funcionário e vacina também quando o
  pedido disputa com a rotina (XR132).

Os demais requisitos da parte (b) continuam como na §32.8 e na §33.4.

### 34.5 Encaixe com a parte (c)

- Quem chamar `abrirSolicitacao` dentro de uma transação própria (por
  exemplo, o pedido do funcionário na Minha Área, se ele reabrir uma
  solicitação) pode chamar depois de leituras: a reconferência trava e lê a
  última versão. A transação de fora deve usar `ISOLAMENTO_DA_SOLICITACAO`
  para não travar os vãos do índice.
- O envio do comprovante pela Minha Área (`enviarComprovanteDeVacina`) só
  atualiza a solicitação aberta que encontra; não cria outra, então não
  duplica.

### 34.6 Verificações da rodada (26/12/2026)

- Banco da rodada recriado (`scripts/banco-local.php … --recriar`).
  `pnpm typecheck` e `pnpm lint`: limpos. `pnpm verificar:permkeys`:
  catálogo igual ao dos `module.php` (8 módulos, 248 permissões, 4 painéis).
- `pnpm test`: `shared` 671, `db` 307, `documentos` 82, `diagramas` 12. API:
  217 arquivos rodados e 3 332 testes passando, 68 pulados (os de sempre),
  e 1 falha no `implantacao.test.ts` ("os comandos do operador rodam o Node
  sem privilégio…"). A falha vem do ambiente da rodada, não do código: a
  rodada apontou a pasta temporária para uma pasta fechada a outros
  usuários, e o teste roda o comando como o usuário `daemon`, que não abre o
  script ali (`/bin/sh: 0: cannot open …`). Com a pasta temporária do
  sistema, o arquivo passa inteiro (96 de 96). Com isso, a API fica em
  3 333 testes passando: os 3 326 da §33.6 e os 7 novos do
  `rh-parte-b-correcoes`.
- `pnpm e2e --workers=2`: 533 testes (os 531 da §33.6 e os 2 novos). 488
  passaram, inclusive os 2 do `rh-parte-b-correcoes.spec.ts` (projeto `rh`)
  e os 5 do `aparencia-rh-parte-b` (projeto `exclusivos`, 134 de 134). Houve
  4 falhas na faixa `chromium`, todas fora do RH: 3 no chat e 1 na
  Enfermagem (ENF-02). Por causa delas, os 41 testes dos projetos que vêm
  depois da faixa não rodaram (`chromium-sozinho`, `modulo-desligado` e
  `exclusivos-marcados`). Rodados depois com `--no-deps`, passaram os 41. O
  `enfermagem-fluxos.spec.ts` inteiro, rodado de novo, passou (10 de 10). O
  ENF-02 e, numa repetição, o ENF-29 falham de vez em quando.
- As falhas do chat não vêm desta correção. Os dois testes do `chat.spec.ts`
  ("conversa entre duas pessoas…" e "configuração do módulo: emoji
  personalizado…") falharam nas três vezes em que rodaram. Uma delas foi num
  build com os nove arquivos de código desta correção de volta ao estado da
  §33 (2 falhas, 22 passando). Os sintomas: na conversa, o texto digitado
  depois de escolher a menção no autocompletar vai para antes dele ("oi
  @Ana.Conversa bem?tudo"); no emoji personalizado, a imagem não carrega em
  5 s. O web2-06 do `chat-revisao2.spec.ts` falhou em duas das três vezes.
  Ficam registradas para a frente do chat; o diff desta correção não toca o
  chat. (A causa da conversa foi achada na junção da etapa 6b: o cursor da
  menção era posto num `requestAnimationFrame` do `Compositor.tsx`; corrigido
  no app, [porte-chat.md §19.10](porte-chat.md#1910-junção-da-etapa-6b-o-cursor-depois-da-escolha-rev6b-01).)
- `php tests/caracterizacao/verificar.php`: os 7 alvos idênticos ao golden
  (346 divergências aprovadas em `excecoes.json`).
- `deploy/vps`: não mudou nesta correção. Por isso não houve ensaio.

## 35. Conferência final (parte b)

A última etapa da parte (b) comparou de novo o PHP do módulo (telas, rotas
GET e POST do roteador, botões, campos, mensagens, permissões, casos de erro,
as duas rotinas, e-mails, notificações e exportações) com os requisitos
RHB1–RHB67, o código novo, os testes e os documentos, perguntando "o que está
faltando?". Os itens de fechamento da §5 do plano estavam feitos: o tradutor
dos endereços antigos (§21.3, `diferencial/rh-tradutor.test.ts`), o roteiro
dos testadores reescrito e executado contra o app (`roteiro-rh.md` e
`e2e-ambiente/rh-parte-b.roteiro.ts`), a lista de colunas lidas e gravadas
igual ao arquivo de privilégios (§8 e §26, conferida pelo
`unidade/porte-rh-superficie.test.ts`) e as duas rotinas com diferencial
contra o cron do PHP (`rh-rotina` e `rh-rotina-semeado`). Os achados das
revisões continuam fechados (§33, §34). O que faltava, e o que foi feito:

| Lacuna                                                                                                                                                                                                                                                                                                                                                                                                                                       | O que mudou                                                                                                                                                                                                                                                                                                                                                                                      | Teste e prova                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A migração do D de `rh_schedules.vacation_id` (DR109) dizia-se "escrita na construção", mas o arquivo não existia em `packages/db/migracoes-do-d/`                                                                                                                                                                                                                                                                                           | `002_rh_agenda_ligada_as_ferias.sql`: a coluna (INT UNSIGNED NULL), o índice e a FK para `rh_vacations` com ON DELETE CASCADE, e o preenchimento só pelo título exato do PHP (`Ferias: … [vac:N]` no fim, N de férias que existem); idempotente (`IF NOT EXISTS` e `WHERE vacation_id IS NULL`). O código do app continua pelo título até o D (DR109); o que a etapa 11 leva junto está na §28.1 | `integracao/rh-parte-b-fechamento.test.ts` roda os comandos numa cópia do banco: liga só os títulos exatos (o id 71 não é confundido com o 7, nem a reunião com `[vac:7]` no meio, nem o bloco de férias que não existe), roda duas vezes sem mudar nada, cria um índice e a FK com CASCADE, o `INSERT` com lista de colunas do PHP continua gravando (coluna nula), o apagamento pelo título do app só tira o bloco certo e apagar as férias apaga o bloco ligado |
| O roteador do PHP tem a rota GET `page=vaccines&action=catalog[&id=N]` (`C/VaccineController.php:359-369`), que o tradutor não conhecia: o endereço antigo caía na página de não encontrado                                                                                                                                                                                                                                                  | `enderecosAntigos.ts` leva o endereço para a aba `vaccines` da Administração do RH (`/admin/rh/vacinas[?editar=N]`), o mesmo destino de `page=admin&tab=vaccines`; linha nova na §21.3                                                                                                                                                                                                           | `diferencial/rh-tradutor.test.ts` (3 linhas novas: sem id, com id, id 0). Com o `enderecosAntigos.ts` anterior: as 3 falham                                                                                                                                                                                                                                                                                                                                        |
| Validar um comprovante que foi recusado (apagado) por outra pessoa entre a leitura e o `UPDATE` respondia "Comprovante validado." e auditava `verify` sobre a linha que já não existia — o mesmo que o PHP faz (PDR132)                                                                                                                                                                                                                      | A rota de validação confere as linhas afetadas pelo `UPDATE`: nenhuma, responde 404 "Registro de vacina não encontrado.", sem auditar e sem fechar solicitação (XR134)                                                                                                                                                                                                                           | `integracao/rh-parte-b-fechamento.test.ts`: outra conexão segura a linha com `FOR UPDATE`, o pedido de validação fica esperando no `UPDATE` (conferido no `PROCESSLIST`), a linha é apagada e a trava solta: 404 e nenhuma linha em `audit_log`; validar o mesmo registro duas vezes continua 200 e 200. Sem a conferência: o caso falha com 200 "Comprovante validado."                                                                                           |
| Documentação: a tabela da §21.3 estava quebrada (barras verticais dentro do código partiam as colunas das linhas da agenda e das férias); a §21.4 dizia que o registro da tarefa leva a lista de ids (só o journal leva; o registro guarda números, §29.2); a §21.1 parecia a tabela que vale; o sumário parava na §28; a nota dos defeitos de gravidade alta tinha virado uma lista numerada; o destino de V3/V6 estava "para o fechamento" | §21.1, §21.3, §21.4, §24, §28.1, §29.2, §29.6, DR109 e sumário corrigidos; V3/V6 fechados (ficam no arquivo de divergências do webapp; o `excecoes.json`, fora do `webapp/`, vai com a etapa 11); `arquitetura.md` e `migracao-total.md` (§5, §11.2, §11.7) atualizados                                                                                                                          | `unidade/docs-ancoras.test.ts` (âncoras e caminhos) e `unidade/porte-rh-superficie.test.ts`                                                                                                                                                                                                                                                                                                                                                                        |

Notas que ficam como estão (não mudam o que a pessoa vê de errado, ou são
convenção já decidida):

- "Pedir a todos" usa uma trava só no banco: um segundo pedido em lote do
  mesmo funcionário, com outro lote em andamento, recebe "Já há um pedido a
  todos em andamento." mesmo quando o outro lote também era de um
  funcionário só. A mensagem é verdadeira quanto ao efeito (esperar e
  conferir as solicitações) e o caso é raro.
- Os tetos de texto dizem "até 65 535 caracteres" e contam bytes, como os da
  parte (a) (`tetoTexto`): um texto com acentos chega ao teto antes. É a
  mesma convenção do módulo inteiro.
- As vagas das leituras pesadas (XR126, DR139) são soltas quando a leitura
  termina, antes de o Fastify serializar e enviar o JSON: por um instante,
  uma quinta leitura pode começar enquanto a resposta da anterior ainda está
  sendo escrita. O teto continua valendo para a parte cara (as consultas e a
  avaliação na memória), e é o mesmo desenho das leituras pesadas da
  Manutenção (`comVagaDeLeituraPesada`); não foi medido à parte.

Nenhum requisito mudou de estado. Divergência nova: XR134; defeito do PHP
novo: PDR132 (baixa).

**Rodada limpa final (26/12/2026, 03:19 → 04:13 UTC).** Numa cópia limpa do
ramo no commit das correções acima (clone novo, `config/config.php` copiado,
sem `node_modules` nem `dist`, bancos de teste recriados pelo
`scripts/banco-local.php`), cada passo pesado pela fila do `pesado.sh`:
`pnpm install --frozen-lockfile --offline`, `pnpm typecheck` e `pnpm lint`
passaram; `pnpm test` passou inteiro (db 307, shared 671, diagramas 12,
documentos 82 e API 3 339 em 218 arquivos; 68 casos em 12 arquivos ficam
pulados, como nas rodadas anteriores: as medições, que só rodam quando se
pede medição, e diferenciais de outros módulos que só rodam com o PHP 8.4
indicado). `pnpm e2e --workers=2`: 490 passaram, 2 falharam fora do RH e 41
não rodaram por dependência; repetidos, os 41 passaram (`chromium-sozinho`
34, `exclusivos-marcados` 7), o web2-06 do `chat-revisao2.spec.ts` passou
sozinho e o caso "conversa entre duas pessoas" do `chat.spec.ts` falhou de
novo sozinho (a mensagem "tudo bem?" não aparece na tela da segunda pessoa
em 5 s). O ramo não mexe no chat (telas, API e apoio do e2e do chat são os da
base); fica para a frente da Comunicação (a causa, o cursor da menção num
`requestAnimationFrame` do `Compositor.tsx`, foi corrigida no app na junção
da etapa 6b: porte-chat.md §19.10). Todos os e2e do RH passaram
(projeto `rh`, 38, e os do RH nos exclusivos). A máquina reiniciou às 04:17,
depois do e2e e antes de os passos seguintes terem registro; por isso eles
foram rodados de novo na mesma cópia (04:20 → 04:25), com o banco de teste
recriado: `pnpm install --frozen-lockfile --offline` ("Already up to date"),
`pnpm typecheck` e `pnpm lint` passaram de novo; `pnpm verificar:permkeys`
confere o catálogo com os `module.php` (8 módulos, 248 permissões, 4
painéis); os onze diferenciais do RH no PHP 8.4 (`PHP_BIN=/opt/php84/bin/php`:
os oito do porte — `rh-fluxos`, `rh-funcoes`, `rh-parte-b-fluxos`,
`rh-parte-b-motores`, `rh-rotina`, `rh-rotina-semeado`, `rh-tradutor`,
`rh-vacinas-golden` — e os três das correções U2, U3 e U4) passaram, 133
testes em 11 arquivos; o `tests/caracterizacao/verificar.php` no PHP 8.3 deu
os 7 alvos idênticos ao golden (346 divergências aprovadas em
`excecoes.json`) e o `tests/ambiente/testar.php` deu 199 ok e nenhuma falha.
O PHP não mudou no ramo (o diff desde `31df80d` fora de `webapp/` e
`deploy/vps/` é vazio). Esta etapa não mexeu
em `deploy/vps/`, então o ensaio, o `bash -n` e o `shellcheck` não foram
refeitos; o que as etapas anteriores mudaram lá continua conferido pelo
`implantacao.test.ts` e pelo `usuario-do-banco.test.ts`, que rodaram no
`pnpm test` acima.

Antes do e2e, a pasta temporária do e2e da porta 3920, deixada por uma
rodada anterior com o atalho `assets` apontando para uma cópia já apagada,
fez o Playwright parar ao montar a raiz pública do PHP: o
`e2e/apoio/uploads.ts` pergunta `existsSync`, que segue o atalho e diz que
ele não existe, e o `symlinkSync` falha com EEXIST. Apagada a pasta, a
rodada correu. O apoio é comum às frentes; trocar o `existsSync` por
`lstatSync` fica registrado para quem mexer nele. (Feito na junção da etapa
6b: o `montarRaizPublica` olha o próprio atalho com `lstatSync`, apaga o
atalho quebrado e o recria; com um atalho quebrado na pasta, a versão
anterior parava com EEXIST e a nova monta a raiz, também numa segunda
chamada.)

Na conferência do `git status --ignored`, nada sensível está fora do
`.gitignore`: só o `config/config.php` local, os logs do PHP, `dist`,
`node_modules` e um `__pycache__` de script de teste, todos ignorados;
nenhum `dump.rdb`, `test-results`, relatório do Playwright nem envio de
teste na árvore.

## 36. Velocidade do porte (parte b)

Números da parte (b), no mesmo critério da parte (a) (§18): linhas totais e
"de código" (sem linha em branco nem linha só de comentário), contadas no
fechamento (26/12/2026) com scripts de rascunho que não ficam no repositório,
para comparar com a parte (a) e com a estimativa do plano
([`migracao-total.md`](migracao-total.md), §5 e §11).

### 36.1 O que foi portado (PHP)

Os arquivos da §19 (RH4 a RH7), inteiros, menos o que a parte (a) já tinha
contado:

| Parte       | Arquivos                                                                                                                                       |    Linhas | De código |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------: | --------: |
| Controllers | `Expiration` (sem as linhas 136–172, `syncToSchedule`, contadas na parte a), `Schedule`, `Vacation`, `Shift` e `Vaccine` (`C/*Controller.php`) |     1 491 |     1 232 |
| Modelos     | `Expiration`, `Vacation`, `Shift`, `ShiftTemplate`, `Vaccine` e `VaccineRequest` (`R/app/models/`)                                             |     1 017 |       729 |
| Rotinas     | `R/cron/check_expirations.php` e `R/cron/check_vaccines.php`                                                                                   |       233 |       160 |
| Telas       | `V/expirations/*` (2), `V/schedules/*` (2), `V/vacations/*` (2), `V/shifts/*` (3) e `V/vaccines/*` (3)                                         |     1 044 |     1 002 |
| **Total**   | 25 arquivos                                                                                                                                    | **3 785** | **3 123** |

Fora da conta: a aba de vacinas da ficha (`V/employees/_vaccines_tab.php`,
contada na parte a), o SQL das tabelas (lido para o schema Drizzle), o
roteador, o catálogo e a Administração do módulo (parte a) e as telas do
funcionário e o painel (parte c), lidos só para o encaixe (§28).

### 36.2 O que foi escrito (TypeScript, testes e publicação)

O diff de `webapp/` e `deploy/vps/` desde `31df80d` (o commit anterior à
etapa) até a árvore do fechamento, sem o `pnpm-lock.yaml`:

| Código                                                                                                                                                                                                                | Linhas (+) | De código (+) | Removidas |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------: | ------------: | --------: |
| API (`apps/api/src`: rotas das vacinas 809, motor de vacinas 623, férias 519, escalas 515, vencimentos 466, rotina 460, serviço das vacinas 434, encaixe 267, agenda 254, tradutor 157, o resto 256, núcleo intocado) |      4 760 |         3 920 |        27 |
| Telas (`apps/web/src`: vacinas 1 292, escalas 821, vencimentos 613, agenda 613, catálogo de vacinas 557, férias 479, folha de estilo 295, comum 149, a grade do mês tirada da Manutenção 103, o resto 163)            |      5 085 |         4 699 |        96 |
| Contratos e mensagens (`packages/shared/src/rh`)                                                                                                                                                                      |      1 753 |         1 197 |         2 |
| Schema (`packages/db`: tabelas da parte b) e a migração do D 002                                                                                                                                                      |        343 |           243 |         0 |
| **Total do código**                                                                                                                                                                                                   | **11 941** |    **10 059** |   **125** |

| Testes                                                                                                                                                          | Linhas (+) | De código (+) |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------: | ------------: |
| Diferenciais contra o PHP (fluxos, motores, golden das vacinas e o arquivo V3/V6, tradutor; casos novos na `rh-rotina` e na `rh-rotina-semeado`)                |      1 892 |         1 611 |
| Integração (`rh-parte-b`, `rh-parte-b-revisao1`, `rh-parte-b-correcoes`, `rh-parte-b-fechamento`, `rh-medicoes-parte-b` e os casos novos do `usuario-do-banco`) |      3 059 |         2 639 |
| Unidade da API (`implantacao`, `porte-rh-superficie`) e dos pacotes (`shared`, `db`)                                                                            |  127 + 440 |     106 + 375 |
| Apoio da API (`apoio/rh-parte-b-banco.ts`)                                                                                                                      |        380 |           339 |
| E2E (3 specs novos do RH e ajustes nos do núcleo e da Enfermagem)                                                                                               |        929 |           765 |
| Roteiro dos testadores executado no ambiente de testes (`e2e-ambiente/rh-parte-b.roteiro.ts`)                                                                   |        981 |           856 |
| **Total dos testes**                                                                                                                                            |  **7 808** |     **6 691** |

Publicação (`deploy/vps`): +384 linhas (251 de código), −41. Documentos:
esta especificação (§19 a §36, ~2 400 linhas) e o roteiro `roteiro-rh.md`
(+575).

**Proporções** (linhas de código): **3,2 linhas de TypeScript por linha de
PHP portada** (parte a: 2,0); **2,1 de testes** (parte a: 1,4); **5,4 no
total** (parte a: 3,4). O PHP da parte (b) é denso e se apoia em peças de
fora: a agenda é o FullCalendar por CDN e as telas usam o Bootstrap do
portal, então a grade do mês, a semana das escalas, a escala mensal com a
impressão e o painel de vacinas com os filtros são telas inteiras no app; o
motor de vacinas e as duas rotinas levaram as travas e as reconferências
(XR123, XR132) que o PHP não tem. Os testes pesam mais que na parte (a)
porque o motor tem golden, fuzz e casos de borda próprios e as corridas têm
testes de duas conexões.

### 36.3 Testes, por tipo

Casos escritos (`it(`/`test(` acrescentados); os gerados por tabela (as
linhas do tradutor e do golden) só aparecem na execução:

| Tipo                     | Arquivos                                                                                                                                                                          | Casos escritos |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------: |
| Unidade                  | API: `implantacao` (3), `porte-rh-superficie` (1); pacotes: `shared` `rh-parte-b.test.ts` (20), `db` (1)                                                                          |             25 |
| Integração               | `rh-parte-b` (19), `rh-parte-b-revisao1` (15), `rh-parte-b-correcoes` (7), `rh-parte-b-fechamento` (3), `rh-medicoes-parte-b` (5, pulados no `pnpm test`), `usuario-do-banco` (2) |             51 |
| Diferencial contra o PHP | `rh-parte-b-fluxos` (7), `rh-parte-b-motores` (4), `rh-vacinas-golden` (3), `rh-tradutor` (3, mais as linhas da tabela)                                                           |             17 |
| E2E                      | `rh-parte-b` (10), `aparencia-rh-parte-b` (4), `rh-parte-b-correcoes` (2)                                                                                                         |             16 |
| Roteiro executado        | `e2e-ambiente/rh-parte-b.roteiro.ts` (os casos RH da parte b do roteiro, contra o app no banco do ambiente de testes)                                                             |             28 |
| **Total**                |                                                                                                                                                                                   |        **137** |

Os diferenciais rodam no PHP 8.3 do contêiner e no 8.4 da produção
(`PHP_BIN`).

### 36.4 Tempo

Pelas datas dos commits do ramo (UTC), com a mesma ressalva da §18.4: é
relógio de parede, com as frentes da migração em paralelo dividindo as
vagas do `pesado.sh` e do `ensaio.sh`:

| Etapa                                                | De → até (commits)        |      Relógio |
| ---------------------------------------------------- | ------------------------- | -----------: |
| Especificar                                          | 25/12 07:23 → 08:47       |       1 h 24 |
| API (com uma retomada)                               | 25/12 08:47 → 14:11       |       5 h 24 |
| Telas                                                | 25/12 14:11 → 16:42       |       2 h 31 |
| Publicação                                           | 25/12 16:42 → 18:38       |       1 h 56 |
| Integrar                                             | 25/12 18:38 → 21:58       |       3 h 20 |
| **Construção**                                       |                           |  **14 h 35** |
| Revisão, rodada 1 (4 lentes), verificação e correção | 25/12 21:58 → 26/12 00:51 |       2 h 53 |
| Verificação independente e correção das correções    | 26/12 00:51 → 02:57       |       2 h 06 |
| Fechamento (esta conferência)                        | 26/12 02:57 → ~04:45      |      ~1 h 48 |
| **Total**                                            | 25/12 07:23 → ~04:45      | **~21 h 22** |

O fechamento inclui o reinício da máquina no meio da rodada limpa (os
passos sem registro foram refeitos, ~10 min).

A parte (b) teve **uma** rodada de revisão (a parte a teve duas). Ela
confirmou 19 achados, todos corrigidos com teste; a verificação independente
reabriu 2 (seg1-03 e web1-07, §34) e o fechamento achou uma migração do D que
faltava, uma rota antiga sem tradução e uma corrida na validação de
comprovante (XR134), além das lacunas de documento (§35).

Ritmo: 3 785 linhas de PHP em 14 h 35 de construção ≈ **260 linhas por
hora** só construindo (parte a: ~580). Com a revisão, a correção e o
fechamento (~19,3 h, o equivalente ao nível 1 com uma rodada só) ≈ **200
linhas por hora**; com a verificação independente e a correção das correções
(~21,4 h) ≈ **180** (parte a: 370 e 320).

### 36.5 O que foi mais caro

1. **O motor de vacinas** (623 linhas na API, ≈ 670 de regra de saúde no
   PHP): paridade com o golden de 2 576 casos, as 11 saídas do V10, o fuzz do
   `rh-parte-b-motores` e o V3/V6 registrados à parte — condição para portar
   o painel e a rotina.
2. **As duas rotinas e as corridas**: a de vencimentos e a de vacinas com
   diferencial contra o cron no banco semeado (executor trocado), a reserva
   da marca antes do aviso, a solicitação que não duplica (XR123) e a
   reconferência que trava, que a verificação independente reabriu e custou
   a correção das correções (XR132).
3. **A API**, com uma retomada no meio (5 h 24, a etapa mais longa).
4. **As telas de calendário**: a agenda (com o compromisso que passa da
   meia-noite, reaberto na verificação, XR133), a semana das escalas, a
   escala mensal com a folha impressa e o painel de vacinas, mais as rodadas
   do e2e completo (~20 min cada) para fechar cada etapa.

### 36.6 O que os portes anteriores barataram

- **O núcleo (etapa 1)**: avisos no sino, fila de e-mail, tarefas com trava e
  registro (a parte b são dois passos novos na `rh-rotina`, não um executor
  novo), serviço de arquivos (comprovantes) e o tradutor de endereços antigos.
- **A parte (a) do RH**: a ficha com as abas, os tipos de download, a
  anonimização com os limpadores (o bloco de férias entrou como mais um
  título livre, DR137), o arquivo de privilégios por coluna com o
  `usuario-do-banco`, o `tetoTexto` e as conferências de linhas afetadas.
- **A Manutenção (etapa 7)**: o calendário, de onde saiu a grade do mês
  compartilhada, e o `caberNoAviso`; **a Aparência**: os temas e o e2e de
  contraste por tema, que o `aparencia-rh-parte-b` seguiu para a semana e a
  escala mensal.
- **Os portes de módulo** em geral: o desenho do documento, os harnesses
  diferenciais, o roteiro dos testadores executado contra o app e a
  publicação com timer e complemento do serviço — a etapa Deploy levou
  1 h 56.

### 36.7 Contra a estimativa

A §5 de `migracao-total.md` dá **21 400 linhas** para a etapa 6 inteira. A
parte (b) portou 3 785 linhas de PHP (18% disso; 93% das 4 054 que o
inventário da §3.6 dá a RH4–RH7, contadas lá por outro critério). Somadas as
partes (a) e (b), 11 059 linhas (52% da etapa). A §11.3 põe o bloco B a **190
a 310 linhas por hora** no nível 1: para 3 785 linhas, de 12,2 h a 19,9 h. A
parte (b) saiu em ~19,3 h com uma rodada de revisão (≈ 200 por hora), dentro
da faixa do bloco B, na ponta de baixo, e em ~21,4 h com a verificação
independente e a correção das correções (≈ 180). Mais lenta que a parte (a)
por linha de PHP: as linhas desta parte são regra densa (motor de saúde, duas
rotinas com corrida) e telas que no PHP eram bibliotecas de CDN. Para a parte
(c), com o canal de denúncias e a revisão de segurança própria, a ponta de
baixo da faixa (190 linhas por hora) é a conta prudente, não a da parte (a).
