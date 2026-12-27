# Porte do RH — parte (d): Minha Área, solicitações, brindes, painel, busca e notificações

Especificação da parte (d) do porte do módulo RH (itens RH9 e RH14 de
`docs/migracao-total.md`). Segue as convenções de `docs/porte-rh.md`
(prefixos de arquivo, RHA/XR/PDR/DR, colunas por tabela) e a estrutura de
`docs/porte-rh-parte-c.md`. Faixas desta parte: requisitos **RHD1..RHD58**,
divergências **XR301–XR399**, defeitos do PHP **PDR301–PDR399** e decisões
**DR301–DR399**.

Prefixos de arquivo: `R/` = `modules/rh/`, `C/` = `modules/rh/app/controllers/`,
`M/` = `modules/rh/app/models/`, `H/` = `modules/rh/app/helpers/`,
`V/` = `modules/rh/app/views/`, `A/` = `assets/rh/`.

Decisão do dono de 24/12/2026: o PHP não é corrigido. Cada defeito do PHP
fica registrado aqui (PDR301..), com gravidade e receita de reprodução,
corrigido no app e mantido no PHP até a virada.

## Sumário

1. Escopo e fontes lidas
2. Requisitos (RHD1..RHD58)
3. Superfície nova
4. Decisões (DR301..)
5. Divergências deliberadas (XR301..)
6. Defeitos do PHP (PDR301..)
7. Plano de testes
8. Colunas lidas e gravadas
9. Contratos Zod
10. Schema Drizzle
11. Dependências
12. Encaixe com as partes (a), (b) e (c)
13. Pendências
14. Estado no servidor (etapa 6d — API)
15. Estado na web (etapa 6d — web)
16. Estado na implantação (etapa 6d — deploy)
17. Estado na integração (etapa 6d — Integrar)
18. Revisão, rodada 1
19. Revisão: correção das correções
20. Conferência final
21. Velocidade do porte

## 1. Escopo e fontes lidas

### 1.1 O que entra (lido linha a linha)

- **RH9 — Minha Área**: `C/MyController.php` (129 linhas), `V/my/index.php`
  (455), `V/my/_top.php`, `V/my/_bottom.php`, `V/my/_vacinas.php` (a aba de
  denúncias, `V/my/_denuncias.php`, é da parte c). Saldo de pontos de
  `M/EmployeeScore.php` (`totalFor`, `listFor`) e elogios de
  `M/EmployeeCompliment.php` (`listFor`), ambos da parte (a).
- **RH9 — Solicitações ao RH**: `C/RequestController.php` (99),
  `M/EmployeeRequest.php`, `V/requests/index.php`; tabela `rh_requests`.
  O aviso aos responsáveis (`EmployeeRequest::notifyResponders`, DR128) e a
  declaração de `rh_requests` no Drizzle (DR129) ficam aqui (DR301).
- **RH9 — Brindes**: `C/RewardController.php` (220), `M/Reward.php`,
  `M/RewardRedemption.php`, `V/rewards/index.php`, `V/rewards/form.php`;
  tabelas `rh_rewards` e `rh_reward_redemptions`; imagens na subpasta
  pública `rewards/` (`H/Upload.php:297-302`, servidas pelo Nginx).
- **RH14 — Painel**: `C/DashboardController.php` (148),
  `V/dashboard/index.php` (357), as consultas de `M/Employee.php`,
  `M/Expiration.php`, `M/Vaccine.php` (`alertCounts`),
  `M/VaccineRequest.php` (`pendingValidationCount`).
- **RH14 — Busca global**: `C/SearchController.php` (137),
  `A/global-search.js`, o modal em `V/layout/footer.php`.
- **RH14 — Notificações**: `C/NotificationController.php` (83).
- **Encaixe**: `R/index.php` (mapa de páginas, `:49`), `R/module.php`
  (permissões, perfis, menu `:356-394`), `C/DownloadController.php` (tipos de
  download; não há `reward`), `C/VacationController.php:120-182` e
  `C/VaccineController.php:275-320` (serviços da parte b chamados pela
  Minha Área).
- Documentos: `docs/porte-rh.md` (§3, §8, §12, §19-§34), `docs/porte-rh-parte-c.md`
  (§3, §12), `docs/migracao-total.md` (§2, §3.2, §3.6), `docs/roteiro-de-testes/rh.md`
  (RH-01, RH-02, RH-30, RH-37 a RH-42, RH-50), `sql/modules/rh.sql`.

### 1.2 Fora do escopo (depende da parte c)

As abas Comunicados, Pesquisas e Denúncias da Minha Área, os números da
parte (c) no painel (vagas abertas, candidatos por status, aniversariantes do
mês, denúncias em aberto, o cartão "Pendências" da aba Início) e o grupo
"Candidatos" da busca. Cada um entra num registro (abas, blocos, grupos)
com o contrato do §12 de `porte-rh-parte-c.md`; o §12 deste documento diz o
que a junção acrescenta e os testes dela.

### 1.3 Correções que já estão em produção e não podem ser desfeitas

- **U2**: auditoria só com ids e nomes de campos — a auditoria das
  solicitações e dos brindes grava só o id (e, no resgate, `reward_id` e
  pontos; na resposta, o status antigo e o novo), como o PHP.
- **U3**: a limpeza de órfãos conhece `rh_rewards.image_path`
  (`COLUNAS_DE_ARQUIVO_RH`, `packages/shared/src/rh/rotina.ts`); a imagem do
  brinde nunca é apagada como órfã.
- **U6**: título do aviso cortado em 189 caracteres + "…" (`caberNoAviso`):
  "Nova solicitação: {assunto}", "Solicitação {status}: {assunto}",
  "Resgate de brinde: {nome}", "Brinde {situação}: {nome}".
- **D1, D9, D10, D11**: datas do pedido de férias e dos campos de data (já
  no serviço `pedirFerias` da parte b; a tela da Minha Área usa `min` = hoje e
  os mesmos tetos de ano).

### 1.4 O que já existe e é usado (não reinventar)

- Núcleo: `notificar()` (`apps/api/src/nucleo/notificacoes.ts`), sino, feed
  e tela geral de notificações (`/notificacoes`), `caberNoAviso`, tradutor de
  endereços antigos, serviço de arquivos (subpastas públicas do RH:
  `SUBPASTAS_PUBLICAS_RH` inclui `rewards`), Redis com o `keyPrefix` da
  instalação, `Grafico` (chart.js empacotado) e `coresDoTema` na web.
- Parte (a): `funcionarioDoUsuario`, `usuarioDoFuncionario`, foto por rota
  autenticada e `data:` (XR26), `esquecerPainel`/`chavePainel`/
  `SEGUNDOS_CACHE_PAINEL` (`apps/api/src/modulos/rh/comum.ts`), limpador de
  `rh_requests` na anonimização, `rh_employee_scores` e
  `rh_employee_compliments` no Drizzle.
- Parte (b): `pedirFerias` (RHB42), `decidirFerias` (RHB43),
  `enviarComprovanteDeVacina` (RHB62), `resumoDeVencimentos`,
  `contagemDeVacinasEmAlerta`, `usuariosComChaveRh`, `tetoTexto`.

## 2. Requisitos

### A. Módulo, acesso, menu, entrada e endereços antigos

- **RHD1** — Permissões (`R/module.php`): `dashboard.view`; `my.view`;
  `requests.view`, `requests.create` ("Criar (portal)"), `requests.respond`;
  `rewards.view`, `rewards.create`, `rewards.edit`, `rewards.delete`,
  `rewards.respond`; `scores.*` é da parte (a). O catálogo de chaves já as
  tem (`packages/shared/src/permissoes/catalogo.ts`).
- **RHD2** — Portas das páginas (`R/index.php`, mapa de rotas): `dashboard`
  → `dashboard.view`; `my` → `my.view`; `rewards` → `rewards.view`;
  `requests`, `search` e `notifications` sem porta de página (cada ação
  confere a sua). Página desconhecida volta a `index.php?m=rh`.
- **RHD3** — Entrada sem página (`R/index.php:49`): sem `dashboard.view`, vai
  ao primeiro item do menu; com ela, abre o Dashboard.
- **RHD4** — Perfis (`R/module.php:340`): o perfil `funcionario` tem
  `my.view`, `requests.view`, `requests.create`, `announcements.view`,
  `surveys.view`, `rewards.view`, `complaints.create`; o primeiro item do
  menu dele é "Minha Área" (roteiro RH-37: "o RH abre direto na Minha Área").
  `rh` tem `dashboard.view`, `requests.*`, `rewards.*`, `scores.*`; `gestor`
  tem `dashboard.view`, `requests.view`, `rewards.view`; `visualizador` tem
  `dashboard.view`.
- **RHD5** — Menu (`R/module.php:356-394`): seção "Minha Área" (com
  `my.view`) antes da seção do RH, com o item "Minha Área" (`bi-person-badge`);
  na seção do RH, "Dashboard" (`bi-speedometer2`, `dashboard.view`) é o
  primeiro; "Solicitações" (`bi-envelope-paper`, `requests.view`) logo depois
  de "Pesquisas" e "Brindes" (`bi-bag-heart`, `rewards.view`) logo depois de
  "Solicitações" e antes de "Onboarding" (`:373`, `:384-387`).
- **RHD6** — Endereços que o PHP grava ou oferece e que continuam a chegar
  (notificações antigas, favoritos): `page=my` (com `tab=` ou `#aba`),
  `page=requests` (com `status`, `type`), `page=rewards` (com `status`;
  `action=create`; `action=edit&id=`), `page=dashboard`, `page=search`
  (`action=q&q=`), `page=notifications` (`action=read&id=`,
  `action=mark_all_read`, `action=count_unread`). Links gravados pelo PHP nas
  notificações: `page=my#solicitacoes`, `page=my#brindes`, `page=my#ferias`,
  `page=my&tab=vacinas`, `page=requests&status=pendente`,
  `page=rewards&status=pendente`.

### B. Minha Área

- **RHD7** — Acesso (`C/MyController.php:22-25`, `:97-118`): exige `my.view` e
  o vínculo do usuário com um funcionário (`rh_user_profile.employee_id`).
  Sem vínculo e com `dashboard.view`: "Seu usuário não está vinculado a um
  funcionário — a Minha Área é exclusiva de funcionários." e vai ao
  Dashboard; sem vínculo e sem `dashboard.view`: "Seu usuário ainda não está
  vinculado a um funcionário. Procure o RH." e vai ao portal
  (`index.php`). Funcionário vinculado mas inexistente: "Registro de
  funcionário não encontrado." e portal.
- **RHD8** — Moldura própria (`V/my/_top.php`, `_bottom.php`): barra com o
  nome do hospital, sino (`m=auth&a=notifications`) com o número de não
  lidas, "Painel RH" (com `dashboard.view`), link da plataforma e "Sair";
  herói com a foto (`Upload::publicUrl`), o nome, "cargo · departamento" e
  "Admissão: dd/mm/aaaa"; mensagens de sucesso e erro no topo; rodapé
  "Precisa alterar sua senha? Acesse Senha e Segurança."; Bootstrap por CDN e
  `data-confirm`.
- **RHD9** — Abas, na ordem (`V/my/index.php:28-45`): Início (`bi-house`),
  Férias (`bi-sun`), Solicitações (`bi-envelope-paper`, selo com as
  `pendente` + `em_analise`), Comunicados (`bi-megaphone`, com
  `announcements.view`, selo de não lidos — c), Pesquisas
  (`bi-clipboard-data`, com `surveys.view` — c), Brindes (`bi-bag-heart`, com
  `rewards.view`), Vacinas (`bi-shield-plus`, selo = vencidas + vencendo +
  pedidos `aberta`), Denúncias (`bi-shield-exclamation`, com
  `complaints.create` — c).
- **RHD10** — Aba inicial: `tab` da consulta com só `[a-z]`
  (`C/MyController.php:56`), aceita se for uma de
  `inicio|ferias|solicitacoes|comunicados|pesquisas|brindes|vacinas|denuncias`;
  o `#aba` do endereço vale também; trocar de aba reescreve o hash
  (`replaceState`), sem recarregar.
- **RHD11** — Início, cartões (`V/my/index.php:48-90`): "Meus pontos" (total
  com sinal; "acumulados · N reservados em resgates"), "Elogios recebidos"
  (quantidade) e "Pendências" (comunicados não lidos + pesquisas abertas —
  c: "N comunicado(s) não lido(s) · N pesquisa(s) aberta(s)").
- **RHD12** — Início, listas (`V/my/index.php:92-146`): "Histórico de pontos"
  (Data, Pontos com sinal, Categoria, Motivo; vazio "Você ainda não tem
  pontos lançados."), elogios ("de **X** · data"; vazio "Nenhum elogio
  registrado ainda — continue o bom trabalho!") e "Minhas próximas
  pendências" (só se houver): vencimentos do funcionário de hoje a +60 dias
  (`C/MyController.php:33-37`), com selo "Vencido" (vermelho), "Em Nd"
  (amarelo até 7 dias, cinza depois) e "dd/mm/aaaa".
- **RHD13** — Saldo (`C/MyController.php:30-31`, `:43-45`): total =
  `SUM(points)` de `rh_employee_scores` do funcionário (0 sem linhas);
  reservado = `SUM(points_spent)` dos resgates `pendente`; disponível =
  total − reservado.
- **RHD14** — Aba Férias, lista (`V/my/index.php:149-180`): "Minhas férias"
  (Período de gozo, Dias, Vendidos, Aquisitivo, Status com o selo da parte b;
  "por X em dd/mm HH:MM" quando aprovada ou rejeitada; vazio "Nenhum período
  de férias registrado.").
- **RHD15** — Aba Férias, pedido (`V/my/index.php:182-207`): "Solicitar
  férias" com início e fim do aquisitivo, início (mínimo hoje) e fim do gozo,
  contador de dias calculado na tela (acima de 30, inválido), dias vendidos
  0-10, observação até 1000, botão "Enviar solicitação ao RH" e o texto de
  ajuda; grava pelo serviço `pedirFerias` (RHB42, mensagens de lá).
- **RHD16** — Aba Solicitações, lista (`V/my/index.php:210-245`):
  `EmployeeRequest::forEmployee` (mais recentes primeiro, sem limite), selo do
  tipo, assunto, data, selo do status (aprovada verde, rejeitada vermelho,
  em análise azul, senão amarelo), a linha das férias ligadas ("dd/mm a dd/mm
  (N dias) · férias: Status") e a resposta ("Resposta do RH (Nome): …");
  vazio "Nenhuma solicitação enviada.".
- **RHD17** — Aba Solicitações, formulário (`V/my/index.php:247-268`; só com
  `requests.create`): "Nova solicitação"; tipo sem "Férias" com a ajuda
  "Férias são solicitadas na aba Férias."; assunto obrigatório (até 200);
  texto (até 4000); botão "Enviar".
- **RHD18** — Aba Brindes (`V/my/index.php:337-411`): "Saldo disponível para
  troca" (disponível; "X acumulados − Y reservados"); "Meus resgates"
  (Brinde e resposta, Pontos, Status com selo, Data; vazio "Você ainda não
  resgatou nenhum brinde."); "Catálogo de brindes" (imagem ou marcador,
  nome, descrição cortada em 120, "N pts", "N disponível(is)" quando há
  estoque, botão "Trocar" com a confirmação 'Trocar N pontos por "Nome"?' ou
  desligado "Faltam N pts"; vazio "Nenhum brinde disponível no momento.").
- **RHD19** — Aba Vacinas (`V/my/_vacinas.php`): situação das vacinas do
  funcionário (`Vaccine::evaluateEmployee`), "O RH pediu comprovantes" com os
  pedidos abertos e o envio do comprovante pelo serviço
  `enviarComprovanteDeVacina` (RHB62; porta `my.view`,
  `C/VaccineController.php:275-277`).
- **RHD20** — Abas Comunicados, Pesquisas e Denúncias: da parte (c); aqui
  só o lugar no registro (DR302) e o contrato da junção (§12).
- **RHD21** — Tela no celular (roteiro RH-50): sem rolagem horizontal; as
  abas cabem ou rolam.

### C. Solicitações ao RH

- **RHD22** — Tipos e status (`M/EmployeeRequest.php`): `declaracao`
  "Declaração", `alteracao_cadastral` "Alteração cadastral", `treinamento`
  "Treinamento", `ferias` "Férias", `outro` "Outro"; `pendente` "Pendente",
  `em_analise` "Em análise", `aprovada` "Aprovada", `rejeitada` "Rejeitada".
- **RHD23** — Lista (`C/RequestController.php:14-41`; `requests.view`): filtros
  `status` e `type`; sem `requests.respond`, só as do próprio funcionário
  (sem vínculo, nenhuma); funcionário, departamento, quem respondeu e as
  férias ligadas; ordem pendente, em análise, aprovada, rejeitada e, dentro,
  mais recentes primeiro; até 200 linhas.
- **RHD24** — Tela (`V/requests/index.php`): título "Solicitações"; com
  `my.view`, o link "Minhas solicitações (portal)"; filtros Status ("Todos" e
  os rótulos) e Tipo; colunas Funcionário (com departamento), Tipo,
  Assunto/detalhes (férias: "Gozo: … (N dias, N vendidos) · aquisitivo … ·
  férias: Status"; o texto num `details`; a resposta "— responder"), Status
  (com a data da resposta), Data, Ações; vazio "Nenhuma solicitação.".
- **RHD25** — Formulário de resposta na lista (`V/requests/index.php`): só com
  `requests.respond` e status `pendente` ou `em_analise`; campo "Resposta
  (opcional)" até 2000; botões aprovar, rejeitar (confirmação "Rejeitar esta
  solicitação?") e "em análise" (só quando `pendente`).
- **RHD26** — Criar (`C/RequestController.php:80-97`; `requests.create`):
  sem vínculo, "Seu usuário não está vinculado a um funcionário." e volta à
  Minha Área; tipo inválido ou `ferias` vira `outro`; assunto cortado em 200
  e vazio dá "Informe o assunto da solicitação."; texto cortado em 4000 (vazio
  = NULL); grava `pendente` com `requested_by` = usuário; auditoria `create`
  `requests` id; aviso aos responsáveis; "Solicitação enviada ao RH." e volta
  a `#solicitacoes`.
- **RHD27** — Aviso aos responsáveis (`M/EmployeeRequest.php`,
  `notifyResponders`): para cada usuário com `requests.respond` no RH, título
  "Nova solicitação: {assunto}", mensagem "{nome} abriu uma solicitação.",
  link `index.php?m=rh&page=requests&status=pendente`, tipo `info`, módulo
  `rh`. Sem e-mail. O mesmo serviço avisa o pedido de férias (RHB42, DR128).
- **RHD28** — Responder (`C/RequestController.php:43-77`; `requests.respond`):
  resposta cortada em 2000; status fora de aprovada/rejeitada/em_analise
  vira `em_analise`; inexistente, "Solicitação não encontrada.". Com férias
  ligadas e status diferente de `em_analise`: decide as férias
  (`Vacation::decide`, que avisa o funcionário) e grava a solicitação; senão,
  grava status, resposta (vazia = NULL), quem e quando, e avisa o solicitante
  (`requested_by` ou o usuário vinculado): "Solicitação {status em
  minúsculas}: {assunto}", mensagem = resposta ou "O RH respondeu à sua
  solicitação.", link `index.php?m=rh&page=my#solicitacoes`, tipo `success`
  (aprovada), `warning` (rejeitada) ou `info`. Auditoria `respond`
  `requests` id com `{status}`; "Solicitação {status em minúsculas}.".

### D. Brindes

- **RHD29** — Tela de gestão (`C/RewardController.php:20-34`; `rewards.view`):
  sem `rewards.respond`, `rewards.create` nem `rewards.edit`, vai à Minha
  Área (`#brindes`); filtro de status dos resgates; resgates
  (`RewardRedemption::listAll`: funcionário, brinde, quem respondeu; ordem
  pendente, aprovada, entregue, rejeitada, cancelada e mais recentes; até 300);
  catálogo completo (`Reward::listAll`: resgatados = aprovada + entregue,
  pendentes; ordem ativo, custo, nome).
- **RHD30** — Textos da tela (`V/rewards/index.php`): "Brindes", "Ver como
  funcionário", "Novo brinde", "Resgates" com "N pendente(s)", filtro "Todos
  os status", colunas Funcionário, Brinde, Pontos, Status, Solicitado em,
  Observação/resposta, Ações; confirmações "Rejeitar este resgate?" e
  "Cancelar este resgate?"; vazio "Nenhum resgate." ou "Nenhum resgate com
  este status."; "Catálogo de brindes" com imagem, Brinde, Custo, Estoque
  ("ilimitado", "esgotado"), Resgatados, Pendentes, Situação (Ativo/Inativo),
  Ações; confirmação "Excluir este brinde? (se houver resgates, ele será apenas
  desativado)"; vazio "Nenhum brinde cadastrado.".
- **RHD31** — Formulário (`C/RewardController.php:36-116`,
  `V/rewards/form.php`): "Novo Brinde"/"Editar Brinde" (`rewards.create`/
  `rewards.edit`; inexistente, "Brinde não encontrado."); Nome* (até 150),
  Custo em pontos* (mínimo 1), Descrição, Estoque (vazio = ilimitado; "Deixe
  vazio para estoque ilimitado."; negativo vira 0), Imagem (JPG/PNG, até 5 MB)
  com "Remover imagem atual", "Ativo (visível no catálogo do portal)",
  Cancelar e Salvar/Cadastrar. Nome vazio ou custo ≤ 0: "Informe o nome e o
  custo em pontos (maior que zero)."; erro da imagem: "Imagem: {erro}";
  imagem nova apaga a antiga; "Brinde cadastrado."/"Brinde atualizado.";
  auditoria `create`/`update` `rewards` id.
- **RHD32** — Excluir (`C/RewardController.php:74-93`; `rewards.delete`): com
  resgates, só desativa ("O brinde possui resgates e foi apenas
  desativado.", aviso); sem, apaga a imagem e a linha ("Brinde excluído.");
  auditoria `delete` nos dois casos; id inexistente não faz nada.
- **RHD33** — Catálogo do portal (`M/Reward.php`, `catalog`): só ativos;
  estoque disponível = `GREATEST(0, stock − pendentes)`; some quem tem
  estoque e nenhum disponível; ordem custo, nome; estoque NULL = ilimitado.
- **RHD34** — Resgatar (`C/RewardController.php:118-155`; `rewards.view`):
  sem vínculo, "Seu usuário não está vinculado a um funcionário."; brinde
  inexistente ou inativo, "Brinde indisponível."; disponível ≤ 0, "Brinde
  esgotado: as unidades restantes já estão reservadas por resgates
  pendentes." (com estoque > 0) ou "Brinde esgotado."; saldo menor que o
  custo, "Saldo insuficiente: você tem {disponível} ponto(s) disponíveis e o
  brinde custa {custo}."; grava `pendente` com `points_spent` = custo;
  auditoria `redeem` `reward_redemptions` id com `{reward_id, points}`; avisa
  os usuários com `rewards.respond`: "Resgate de brinde: {nome}", "{Nome}
  solicitou o brinde "{nome}" por {custo} pontos.", link
  `index.php?m=rh&page=rewards&status=pendente`, `info`; "Resgate solicitado!
  O RH vai avaliar e você será avisado. ({custo} pontos reservados)".
- **RHD35** — Responder o resgate (`C/RewardController.php:157-218`;
  `rewards.respond`): resposta cortada em 1000 (vazia = NULL); inexistente,
  "Resgate não encontrado."; transições pendente → aprovar/rejeitar/cancelar
  e aprovada → entregar/rejeitar/cancelar, senão "Ação inválida para o status
  atual."; numa transação: aprovar confere o estoque ("Brinde sem estoque —
  não é possível aprovar."), lança `−points_spent` em `rh_employee_scores`
  (categoria `brinde`, motivo "Resgate: {nome}") e baixa 1 do estoque
  (quando não é ilimitado); rejeitar/cancelar um aprovado apaga o ponto e
  devolve 1 ao estoque; grava status, resposta, `score_id`, quem e quando;
  falha: "Não foi possível concluir a operação. Tente novamente."; auditoria
  `respond` com o status antigo e o novo; avisa o funcionário: "Brinde
  {aprovado|entregue|recusado|cancelado}: {nome}", mensagem = resposta ou
  "Seu resgate foi {…}.", link `index.php?m=rh&page=my#brindes`, `success`
  (aprovada, entregue) ou `warning`; "Resgate {status}.".
- **RHD36** — Rótulos e selos (`M/RewardRedemption.php:14-20`): Pendente
  (`bg-warning text-dark`), Aprovada (`bg-primary`), Entregue (`bg-success`),
  Rejeitada (`bg-danger`), Cancelada (`bg-secondary`).
- **RHD37** — Imagem do brinde: na subpasta pública `rewards/`, endereço
  `uploads/rh/rewards/…` servido pelo Nginx (`H/Upload.php:297-302`); não há
  tipo `reward` em `C/DownloadController.php`.

### E. Painel (Dashboard)

- **RHD38** — Acesso e cache (`C/DashboardController.php:18-30`):
  `dashboard.view`; bloco global em cache de arquivo por 5 minutos com a
  chave do dia (`dashboard.global.{AAAA-MM-DD}`).
- **RHD39** — Bloco global (`:30-75`): funcionários por status (ativo,
  afastado, desligado, total); compromissos de hoje (`rh_schedules`, com o
  nome do funcionário); ativos por departamento (só os com alguém); ativos
  por tipo de contrato; vencimentos por mês nos próximos 6 meses
  (`Core\Datas::meses`, começando no dia 1 — roteiro RH-02); os 10 próximos
  vencimentos em 30 dias (ativos, por data, com o nome); vencidos (ativos,
  antes de hoje); admissões nos últimos 30 dias; contagens de vacinas
  (`Vaccine::alertCounts`); da parte (c): candidatos por status,
  aniversariantes do mês (até 10) e vagas abertas. `expByType` é calculado e
  nunca exibido.
- **RHD40** — Por usuário, fora do cache (`:76-86`): notificações não lidas do
  módulo RH; denúncias em aberto (com `complaints.view` — c); comprovantes de
  vacina para validar (pedidos `enviada`, com `vaccines.view`).
- **RHD41** — Gráficos (`:96-140`): "Funcionários por Departamento"
  (rosca), "Tipos de Contrato (Ativos)" (barras horizontais), "Vencimentos
  nos Próximos 6 Meses" (linha, cor de perigo, rótulos "Jan/26") e
  "Candidatos por Status" (pizza — c); chart.js por CDN com o aviso
  "Gráficos indisponíveis (biblioteca não carregada).".
- **RHD42** — Tela (`V/dashboard/index.php`): "Dashboard" com data e hora;
  cartões Ativos, Afastados, Vencidos e Vagas Abertas (c); cartão "Vacinas
  dos funcionários" só com `vaccines.view` ("N com vacina vencida · N
  vencendo · N com esquema pendente · N comprovante(s) para validar", link
  às vacinas); cartão "Denúncias em aberto" (c); "Vencimentos Próximos"
  (Funcionário com link, Item, Vencimento, Status "Vencido"/"Em Nd", até 7
  dias destacado; vazio "Nenhum vencimento próximo."; "Ver todos"); "Hoje"
  (hora ou "--:--", título, funcionário; vazio "Nenhum compromisso hoje.";
  "Ver Agenda"); "Aniversariantes — {Mês}" (c); "Indicadores" (Total de
  funcionários, Admissões (30 dias), Notificações pendentes, Vagas abertas —
  c); cores do tema do portal.
- **RHD43** — Invalidação do cache do painel: o PHP esquece a chave do dia
  ao gravar funcionário (parte a) e em `C/VaccineController.php:161`, `:194` e
  `:210`.

### F. Busca global

- **RHD44** — Atalho (`V/layout/footer.php`, `A/global-search.js`): Ctrl+K
  abre o modal em todas as páginas do RH; campo "Buscar funcionário,
  vencimento, candidato, compromisso..."; menos de 2 caracteres, "Digite ao
  menos 2 caracteres para buscar."; "Buscando...", "Nenhum resultado
  encontrado.", "Erro ao buscar."; setas e Enter navegam; o termo destacado
  com `<mark>`; rodapé com os atalhos.
- **RHD45** — Consulta (`C/SearchController.php:23-128`): só login; `GET q`;
  menos de 2 caracteres, `{groups: []}`; `LIKE` com `%` e `_` escapados; até 5
  por grupo. Grupos, cada um com a sua permissão: "Funcionários"
  (`bi-people`, `employees.view`; por nome, CPF, e-mail ou dígitos do CPF;
  subtítulo "CPF · e-mail"); "Vencimentos" (`bi-clock-history`,
  `expirations.view`; "funcionário · vence em dd/mm/aaaa"); "Agenda"
  (`bi-calendar3`, `schedules.view`; título ou descrição; "data hora ·
  funcionário"); "Candidatos" (`bi-person-badge`, `recruitment.view` ou
  `talent_pool.view` — c). Resposta `{groups:[{label, icon, items:[{title,
subtitle, url}]}], query}`.

### G. Notificações

- **RHD46** — `C/NotificationController.php`: `index` leva à tela do núcleo
  (`m=auth&a=notifications`); `read` marca como lida e segue o link (ou a tela
  do núcleo); `mark_all_read` marca todas; `count_unread` devolve
  `{count}` das não lidas do módulo RH; `create` e `notifyAdmins` são
  ajudantes de gravação (`Core\Notifications::add`).

### H. Dados pessoais, anonimização e arquivos

- **RHD47** — Anonimização: `rh_requests` (assunto `[anonimizado]`, texto e
  resposta NULL; limpador da parte a) e `rh_reward_redemptions` (observação
  e resposta NULL; limpador novo desta parte, DR316); `rh_employee_scores`
  (motivo `[anonimizado]`, já na parte a) alcança os pontos de resgate.
- **RHD48** — `rh_rewards.image_path` é referência de arquivo para a limpeza
  de órfãos (U3).

### I. Encaixe

- **RHD49** — A entrada do RH (`/rh`) e a Minha Área nunca entram em laço de
  redirecionamento, em nenhuma combinação de `dashboard.view`, `my.view`,
  vínculo e itens de menu (DR304, DR305).
- **RHD50** — O tradutor leva cada endereço do RHD6 ao destino do app (§3.3).
- **RHD51** — O menu do app tem os itens do RHD5 na ordem do PHP.
- **RHD52** — O registro de abas da Minha Área aceita as abas da parte (c)
  sem mudar as da parte (d) (DR302).
- **RHD53** — O registro de blocos do painel aceita os blocos da parte (c)
  sem mudar os da parte (d) (DR303).
- **RHD54** — O registro de grupos da busca aceita o grupo "Candidatos" da
  parte (c) (DR309).
- **RHD55** — Rotinas e scripts desta parte (não há tarefa agendada) e os
  testes imprimem só ids e contagens (decisão de 23/12, item 2).
- **RHD56** — Nenhum formulário desta parte escolhe departamento, cargo ou
  funcionário (decisão de 23/12, item 1: registrada como não aplicável; o
  filtro da lista de solicitações é por status e tipo).
- **RHD57** — `rh_requests`, `rh_rewards` e `rh_reward_redemptions` no
  Drizzle, conferidas pelo `schema-confere` (DR301).
- **RHD58** — Privilégios por coluna do usuário do banco do app para as
  colunas do §8 (feito na etapa de implantação; a lista fica aqui).

## 3. Superfície nova

### 3.1 Rotas da API — `{BASE_PATH}/api/rh/...`

Todas autenticadas; as de gravação com o CSRF do núcleo. `perm` é a chave da
rota (a porta da página do RHD2 já está somada). Nas ações dos brindes, a
porta da página do PHP (`'rewards' => ['RewardController', 'rewards.view']`,
`modules/rh/index.php:113`, conferida antes do controller) vai junto da
chave da ação, as duas obrigatórias (`{ todas: [...] }`; revisão 1, seg1-01).

| Rota                                   | Permissão                                                                                                                                                                                                                 | Requisitos          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `GET /minha-area`                      | `my.view`                                                                                                                                                                                                                 | RHD7-RHD20, DR302   |
| `GET /minha-area/foto`                 | `my.view` (a própria foto; 404 sem foto)                                                                                                                                                                                  | RHD8, DR312         |
| `POST /minha-area/ferias`              | `my.view` (serviço `pedirFerias`)                                                                                                                                                                                         | RHD15, RHB42        |
| `POST /minha-area/vacinas/comprovante` | `my.view` (multipart; serviço `enviarComprovanteDeVacina`)                                                                                                                                                                | RHD19, RHB62        |
| `GET /solicitacoes`                    | `requests.view` (sem `requests.respond`, só as próprias)                                                                                                                                                                  | RHD23, RHD24        |
| `POST /solicitacoes`                   | `requests.create`                                                                                                                                                                                                         | RHD26, RHD27        |
| `POST /solicitacoes/:id/resposta`      | `requests.respond`                                                                                                                                                                                                        | RHD28, XR304        |
| `GET /brindes`                         | `rewards.view` (e, na ação, uma de `rewards.respond`, `rewards.create` ou `rewards.edit`; sem elas, 403)                                                                                                                  | RHD29, RHD30        |
| `GET /brindes/:id`                     | `rewards.view` + `rewards.edit`                                                                                                                                                                                           | RHD31               |
| `POST /brindes`                        | `rewards.view` + `rewards.create` (multipart)                                                                                                                                                                             | RHD31               |
| `PUT /brindes/:id`                     | `rewards.view` + `rewards.edit` (multipart)                                                                                                                                                                               | RHD31               |
| `DELETE /brindes/:id`                  | `rewards.view` + `rewards.delete`                                                                                                                                                                                         | RHD32, XR317        |
| `GET /brindes/:id/imagem`              | `rewards.view`                                                                                                                                                                                                            | RHD37, DR311        |
| `POST /brindes/:id/resgate`            | `rewards.view`                                                                                                                                                                                                            | RHD34, DR306        |
| `POST /brindes/resgates/:id/resposta`  | `rewards.view` + `rewards.respond`                                                                                                                                                                                        | RHD35, DR307        |
| `GET /painel`                          | `dashboard.view`                                                                                                                                                                                                          | RHD38-RHD43, DR303  |
| `POST /busca`                          | `employees.view` ou `expirations.view` ou `schedules.view` ou `recruitment.view` ou `talent_pool.view` (cada grupo com a sua; as duas últimas, do grupo "Candidatos" da parte c, desde a junção; sem nenhuma, 403, XR322) | RHD44, RHD45, DR309 |

Não há rota de notificações do RH (DR310). Não há tarefa agendada nem
comando novo.

### 3.2 Rotas da web — `{BASE_PATH}/...`

| Rota                     | Tela                                                                 |
| ------------------------ | -------------------------------------------------------------------- |
| `/rh` (entrada)          | decide o destino pela regra do DR304                                 |
| `/rh/minha-area`         | Minha Área; aba pelo hash (`#ferias`, `#solicitacoes`, …) ou `?aba=` |
| `/rh/solicitacoes`       | lista e resposta das solicitações (`?status=&tipo=`)                 |
| `/rh/brindes`            | gestão dos brindes e resgates (`?status=`)                           |
| `/rh/brindes/novo`       | formulário de brinde                                                 |
| `/rh/brindes/:id/editar` | formulário de brinde                                                 |
| `/rh/painel`             | painel (Dashboard)                                                   |

A busca global é um modal nas páginas do RH (Ctrl+K), sem rota própria.
Todas feitas na etapa Web (§15).

### 3.3 Tradutor de endereços antigos

| Endereço antigo (`index.php?m=rh&…`)                    | Destino no app                                        |
| ------------------------------------------------------- | ----------------------------------------------------- |
| `page=my` (com `tab=x` válido)                          | `/rh/minha-area#x` (sem `tab`, `/rh/minha-area`)      |
| `page=my&tab=denuncias`                                 | o destino que a parte (c) definiu (`/canal/denuncia`) |
| `page=my&action=announcement&id=` / `action=survey&id=` | os da parte (c)                                       |
| `page=requests` (com `status`, `type` válidos)          | `/rh/solicitacoes?status=&tipo=`                      |
| `page=rewards` (com `status` válido)                    | `/rh/brindes?status=`                                 |
| `page=rewards&action=create`                            | `/rh/brindes/novo`                                    |
| `page=rewards&action=edit&id=N`                         | `/rh/brindes/N/editar`                                |
| `page=dashboard`                                        | `/rh/painel`                                          |
| `page=search` (qualquer ação)                           | entrada do RH; o termo `q` é descartado (XE3)         |
| `page=notifications` (qualquer ação)                    | `/notificacoes` do núcleo (sem marcar nada, XR314)    |

O fragmento (`#solicitacoes`) não chega ao servidor: a tela da Minha Área lê
o hash; o tradutor converte o `tab=` da consulta.

### 3.4 Registros (abas, blocos, grupos)

- **Abas da Minha Área** (`ABAS_MINHA_AREA`, `packages/shared/src/rh/minhaArea.ts`):
  lista canônica das 8 abas na ordem do RHD9, cada uma com `id`, `rotulo`,
  `icone`, `perm` (ou nenhuma) e `parte`. No servidor, um mapa
  `id → carregar(db, contexto)`; na web, `id → componente`. A parte (d)
  registra `inicio`, `ferias`, `solicitacoes`, `brindes`, `vacinas`; a (c)
  registra `comunicados`, `pesquisas`, `denuncias` na junção. A rota só
  devolve as abas registradas e permitidas, na ordem canônica.
- **Blocos do painel** (`BLOCOS_PAINEL_RH`, `packages/shared/src/rh/painel.ts`):
  `id`, `perm`, `cache` (`comum`, `proprio` ou `usuario`) e `parte`. Ver DR303
  e DR308.
- **Grupos da busca** (`GRUPOS_BUSCA_RH`, `packages/shared/src/rh/busca.ts`):
  `id`, `rotulo`, `icone`, `perms` (qualquer uma) e `parte`.

## 4. Decisões

| DR    | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Por quê / teste                                                                                                                     |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| DR301 | Com o RH dividido em (c) e (d), onde DR128 e DR129 dizem "parte (c)" leia-se "parte (d)": `rh_requests` é declarada no Drizzle aqui (`rh-parte-d.ts`) e o aviso aos responsáveis (`avisarResponsaveis`) é escrito aqui, num arquivo da parte (d) (`modulos/rh/solicitacoes.ts`), e passado ao `pedirFerias` da parte (b). A parte (c) não declara `rh_requests` (conferido no ramo dela).                                                                                                                                                                                   | Uma só declaração; `schema-confere` cobre a tabela.                                                                                 |
| DR302 | Minha Área como registro de abas: lista canônica no contrato (ordem do PHP), carregadores por aba no servidor e componentes na web. `GET /minha-area` devolve o cabeçalho, a lista das abas visíveis com selos e os dados de cada aba registrada (uma ida ao servidor, como o PHP).                                                                                                                                                                                                                                                                                         | A parte (c) entra sem tocar nas abas da (d). Teste: registro com uma aba falsa da (c) aparece na posição canônica.                  |
| DR303 | Painel como registro de blocos `{id, perm, cache, parte, carregar}`; a rota monta o painel com os blocos registrados que o usuário pode ver. Os blocos da (c) (vagas abertas, candidatos por status, aniversariantes, denúncias em aberto, o 4.º cartão e o indicador "Vagas abertas") ficam declarados na lista com `parte: 'c'` e entram na junção.                                                                                                                                                                                                                       | Teste: com um bloco falso da (c), a ordem e as permissões valem.                                                                    |
| DR304 | Entrada `/rh` (padrão a confirmar pelo dono): com `dashboard.view`, `/rh/painel`; sem ela e com `my.view`, `/rh/minha-area`; sem as duas, o primeiro item do menu do RH (como `R/index.php:49` e a entrada da parte a); sem nenhum item, a página do núcleo (`/`). Uma função pura (`destinoDaEntradaRh`) decide; trocar "primeiro item" por "sempre o núcleo" é uma linha.                                                                                                                                                                                                 | Teste de tabela com as 8 combinações (painel, Minha Área, outro item, nada) e vínculo sim/não: nenhum laço.                         |
| DR305 | Sem vínculo (padrão a confirmar pelo dono): a Minha Área mostra o aviso e para — "Seu usuário ainda não está vinculado a um funcionário. Procure o RH." ou, com `dashboard.view`, "Seu usuário não está vinculado a um funcionário — a Minha Área é exclusiva de funcionários." com o link ao painel. A rota responde 200 com `vinculo: {ok: false, …}`; nenhuma ação redireciona. Vínculo com funcionário apagado: "Registro de funcionário não encontrado.", mesmo formato.                                                                                               | Sem laço possível (XR307). Teste das combinações.                                                                                   |
| DR306 | Resgate numa transação (padrão a confirmar pelo dono): `SELECT … FROM rh_employees WHERE id = ? FOR UPDATE` (serializa os resgates do funcionário) e `SELECT … FROM rh_rewards WHERE id = ? FOR UPDATE` (serializa o estoque do brinde), nessa ordem; dentro, recalcula o saldo (pontos − reservados) e o disponível do brinde (estoque − pendentes) e só então grava. Recusas com as mensagens do RHD34 (409 para esgotado e saldo; 404 para indisponível).                                                                                                                | XR301, PDR301. Teste de corrida com N pedidos simultâneos.                                                                          |
| DR307 | Resposta ao resgate numa transação: trava a linha do resgate (`FOR UPDATE`) e a do brinde, confere a transição com o status travado (409 "Ação inválida para o status atual." se mudou), e na aprovação baixa o estoque com `stock = stock − 1 WHERE stock > 0` conferindo as linhas afetadas (0 = 409 "Brinde sem estoque — não é possível aprovar.", nada gravado).                                                                                                                                                                                                       | XR302, XR303, PDR302-PDR304.                                                                                                        |
| DR308 | Cache do painel no Redis por bloco, 300 s, sob o `keyPrefix` da instalação (que separa bancos que dividem o Redis): bloco `comum` na chave existente `rh:painel:global:{dia}` (`chavePainel`); bloco `proprio` com chave própria (`rh:painel:vacinas:{dia}`), lido só por quem tem a permissão do bloco; bloco `usuario` (não lidas) nunca em cache. Invalidação por tempo e, como o PHP, `esquecerPainel` (que passa a apagar as duas chaves) nos pontos do RHD43 — inclusive as três gravações de vacina da parte (b), que hoje não chamam. Padrão a confirmar pelo dono. | O valor só tem o que a tela mostra (nome do funcionário nas listas de vencimento e de hoje; nenhum CPF, e-mail, nascimento). Teste. |
| DR309 | Busca (padrão a confirmar pelo dono): `POST /busca` com `{termo}` no corpo (fora da URL e do log de acesso, como o XE3 da Enfermagem); termo de 2 a 100 caracteres (422 acima); até 5 por grupo. Itens só com `titulo`, `subtitulo` e `url`; funcionário com subtítulo "cargo · departamento" (não há coluna de matrícula em `rh_employees`); nunca CPF, e-mail, telefone ou nascimento no JSON. Critérios: nome (`LIKE` literal); CPF só com os 11 dígitos exatos; e-mail não é critério.                                                                                  | XR309, XR310, PDR307. Teste do JSON sem CPF/e-mail e do log sem o termo.                                                            |
| DR310 | Notificações: nenhuma rota do RH. O sino e a tela geral do núcleo já listam as do usuário (todas as do módulo, com `modulo = 'rh'`), marcam como lida e seguem o link; o contador do núcleo cobre o `count_unread`. Os ajudantes `create`/`notifyAdmins` viram chamadas a `notificar()`.                                                                                                                                                                                                                                                                                    | XR314.                                                                                                                              |
| DR311 | Imagem do brinde gravada na subpasta pública `rewards/` com o token do PHP (`uploads/rewards/<nome>`), para o PHP continuar a mostrá-la pelo Nginx na convivência; no app, servida por `GET /brindes/:id/imagem` e mostrada como `data:` (a CSP não deixa `<img>` da API, como XR26). JPEG ou PNG de verdade (tipo detectado, decodificável), até 5 MB, como XR21.                                                                                                                                                                                                          | XR315.                                                                                                                              |
| DR312 | Foto do cabeçalho da Minha Área por `GET /minha-area/foto` (a do funcionário vinculado), sem exigir `employees.view`.                                                                                                                                                                                                                                                                                                                                                                                                                                                       | O portal mostra a própria foto.                                                                                                     |
| DR313 | Avisos pelo `notificar()` do núcleo, títulos cortados por `caberNoAviso` (U6) e os mesmos links do PHP (`index.php?m=rh&…`), que o tradutor leva ao app durante a convivência. Sem e-mail (o PHP não manda; nada passa pela fila).                                                                                                                                                                                                                                                                                                                                          | Teste do título com assunto de 200 caracteres.                                                                                      |
| DR314 | Saldo de pontos lido de `rh_employee_scores` e de `rh_reward_redemptions` em cada resposta (sem cache); o ponto negativo da aprovação é gravado na mesma transação da resposta.                                                                                                                                                                                                                                                                                                                                                                                             | Paridade com `EmployeeScore::totalFor` e `reservedFor`.                                                                             |
| DR315 | Gráficos pelo `Grafico` da web (chart.js empacotado, cores do tema); nada por CDN.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | XR316.                                                                                                                              |
| DR316 | Limpador novo na anonimização (`modulos/rh/anonimizacaoParteD.ts`, somado à lista `LIMPADORES` num bloco delimitado): `UPDATE rh_reward_redemptions SET notes = NULL, response = NULL WHERE employee_id = ?` (com `existeTabela`). O de `rh_requests` já existe. O teste de atacante passa a cobrir as duas tabelas.                                                                                                                                                                                                                                                        | RHD47.                                                                                                                              |
| DR317 | Textos novos do app (não existem no PHP): "Esta solicitação já foi respondida." (409), "Informe um termo de 2 a 100 caracteres." (busca), "O texto passa do limite de {N} caracteres." (tetos, com o campo).                                                                                                                                                                                                                                                                                                                                                                | XR304, XR306, XR310.                                                                                                                |
| DR318 | A Minha Área roda dentro do shell do app (menu, sino e tema do núcleo), não numa moldura própria; o "Painel RH" vira o item do menu; a mensagem de senha do rodapé vira o link à página de segurança da conta.                                                                                                                                                                                                                                                                                                                                                              | XR308.                                                                                                                              |
| DR319 | A decisão de 23/12 (item 1, inativos) não se aplica: nenhum formulário desta parte escolhe departamento, cargo ou funcionário. O painel conta por departamento como o PHP (só os com alguém ativo).                                                                                                                                                                                                                                                                                                                                                                         | RHD56.                                                                                                                              |

## 5. Divergências deliberadas

| XR    | Divergência                                                                                                                                                                                                                                                                                                                                                         | Justificativa                                                                                                                                                                        | Teste que prova                                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| XR301 | Resgate com trava (DR306): saldo disponível e estoque disponível nunca ficam negativos; nenhum resgate além do possível.                                                                                                                                                                                                                                            | PDR301.                                                                                                                                                                              | `rh-parte-d-corrida` (N = 10 pedidos simultâneos; mesma conta e contas diferentes)                               |
| XR302 | Aprovar sem estoque dá 409 com "Brinde sem estoque — não é possível aprovar." e nada é gravado; a baixa confere as linhas afetadas.                                                                                                                                                                                                                                 | PDR303, PDR304.                                                                                                                                                                      | `rh-parte-d-corrida` (duas aprovações de resgates diferentes, estoque 1)                                         |
| XR303 | Duas respostas ao mesmo resgate: só a primeira vale; a segunda dá 409.                                                                                                                                                                                                                                                                                              | PDR302.                                                                                                                                                                              | `rh-parte-d-corrida` (duas aprovações simultâneas do mesmo resgate)                                              |
| XR304 | Solicitação `aprovada` ou `rejeitada` não é respondida de novo (409 "Esta solicitação já foi respondida."); `em_analise` só vai a aprovada ou rejeitada.                                                                                                                                                                                                            | PDR305.                                                                                                                                                                              | `rh-parte-d-integracao` (responder duas vezes; com férias ligadas)                                               |
| XR305 | Tipo de solicitação, status da resposta e ação do resgate fora da lista dão 422, em vez de virar `outro`/`em_analise`.                                                                                                                                                                                                                                              | A tela nunca manda outro valor; o PHP mudava o pedido sem avisar.                                                                                                                    | `rh-parte-d-integracao`                                                                                          |
| XR306 | Tetos com 422 e o campo, em vez de corte silencioso: assunto 200, texto 4000, resposta da solicitação 2000, resposta do resgate 1000, nome do brinde 150 (caracteres).                                                                                                                                                                                              | PDR306.                                                                                                                                                                              | `rh-parte-d-integracao` (no teto passa; um acima, 422 e nada gravado)                                            |
| XR307 | Sem vínculo, a Minha Área mostra o aviso e não redireciona (DR305).                                                                                                                                                                                                                                                                                                 | Decisão do dono; elimina laço.                                                                                                                                                       | `rh-parte-d-integracao` (matriz) e e2e                                                                           |
| XR308 | Minha Área no shell do app (DR318); mensagens escapadas pelo React.                                                                                                                                                                                                                                                                                                 | PDR308.                                                                                                                                                                              | e2e (mensagem com `<b>` aparece como texto)                                                                      |
| XR309 | Busca por POST, sem CPF, e-mail, telefone ou nascimento no JSON; CPF só como critério exato de 11 dígitos; e-mail não é critério (DR309).                                                                                                                                                                                                                           | PDR307 (dado pessoal no JSON e no log de acesso).                                                                                                                                    | `rh-parte-d-integracao` (JSON sem as chaves e sem os valores; log sem o termo)                                   |
| XR310 | Termo da busca de 2 a 100 caracteres; acima, 422.                                                                                                                                                                                                                                                                                                                   | O PHP não tem teto.                                                                                                                                                                  | `rh-parte-d-integracao`                                                                                          |
| XR311 | Painel calcula as contagens de vacinas só para quem tem `vaccines.view` (bloco `proprio`, cache próprio) e não calcula `expByType`.                                                                                                                                                                                                                                 | PDR310.                                                                                                                                                                              | `rh-parte-d-integracao` (sem a chave, o bloco não vem nem é calculado)                                           |
| XR312 | Selos "Vencido"/"Em Nd" por dias de calendário em São Paulo (regra do DR101), não por `DateTime` com horas.                                                                                                                                                                                                                                                         | PDR309.                                                                                                                                                                              | `rh-parte-d.test.ts` (função pura) e diferencial com a borda                                                     |
| XR313 | Links do painel ao funcionário, aos vencimentos e à agenda só aparecem para quem tem a permissão do destino.                                                                                                                                                                                                                                                        | O PHP mostrava links que davam "sem permissão".                                                                                                                                      | e2e (perfil visualizador)                                                                                        |
| XR314 | `page=notifications&action=read&id=` vai à tela geral do núcleo sem marcar nem seguir o link (um GET do tradutor não muda estado); a marcação é a do sino/feed.                                                                                                                                                                                                     | O núcleo cobre a tela (DR310).                                                                                                                                                       | `rh-tradutor`                                                                                                    |
| XR315 | Imagem do brinde só JPEG/PNG de verdade e servida por rota autenticada (DR311).                                                                                                                                                                                                                                                                                     | Como XR21/XR26 da parte (a).                                                                                                                                                         | `rh-parte-d-integracao` (PNG com extensão `.jpg` falso recusado; GIF recusado)                                   |
| XR316 | chart.js empacotado, sem CDN.                                                                                                                                                                                                                                                                                                                                       | `docs/migracao-total.md` §3.2 (RH14: "Chart.js empacotar").                                                                                                                          | e2e com a CSP do app                                                                                             |
| XR317 | Excluir brinde inexistente dá 404 (o PHP não fazia nada e não avisava).                                                                                                                                                                                                                                                                                             | Erro visível.                                                                                                                                                                        | `rh-parte-d-integracao`                                                                                          |
| XR318 | O resgate não recebe `notes` (o formulário do portal não tem o campo; o PHP aceitava até 500 de um POST forjado).                                                                                                                                                                                                                                                   | Nada a gravar que a tela não mostra.                                                                                                                                                 | `rh-parte-d-integracao` (campo extra recusado pelo contrato)                                                     |
| XR319 | `GET /minha-area/foto` responde com `Cache-Control: no-store` (o do escopo da API). A imagem do brinde (`GET /brindes/:id/imagem`, catálogo, sem dado de pessoa) responde com `private, no-cache`, `ETag` e `Last-Modified`, e devolve 304 sem corpo quando o navegador já tem a mesma (revisão 1, carga1-02); o PHP serve o arquivo estático com o cache do Nginx. | Imagem de pessoa fora de cache compartilhado; a do brinde não pesa a cada abertura da Minha Área.                                                                                    | `rh-parte-d` (validadores, 304, foto e lista com `no-store`)                                                     |
| XR320 | Comprovante de vacina enviado pela Minha Área por quem não tem vínculo: 422 com "Seu usuário não está vinculado a um funcionário." e o arquivo enviado é descartado.                                                                                                                                                                                                | O PHP voltava à Minha Área sem mensagem.                                                                                                                                             | `rh-parte-d` (Minha Área sem vínculo: 422, mensagem e pasta sem arquivo novo)                                    |
| XR321 | Custo acima de 4 294 967 295 (`points_cost INT UNSIGNED`) ou estoque acima de 2 147 483 647 (`stock INT`): 422 e nada gravado.                                                                                                                                                                                                                                      | O PHP não confere o teto da coluna; o valor chega ao banco como veio.                                                                                                                | `rh-parte-d` (formulário do brinde)                                                                              |
| XR322 | Busca sem nenhuma chave de grupo (`employees.view`, `expirations.view`, `schedules.view`; na junção, `recruitment.view` e `talent_pool.view`): 403.                                                                                                                                                                                                                 | O PHP respondia grupos vazios a qualquer pessoa logada; no app a rota exige uma das chaves (negado por padrão).                                                                      | `rh-parte-d` (busca: sem chave, 403)                                                                             |
| XR323 | No grupo Agenda, a descrição conta como critério sem o trecho do CID que o PHP grava no retorno do atestado (" — CID …"); o título continua critério inteiro.                                                                                                                                                                                                       | PDR313; a agenda do app não mostra o CID (XR29 da parte a).                                                                                                                          | `rh-parte-d` (buscar pelo código do CID não acha o compromisso)                                                  |
| XR324 | Nas listas do painel, os empates têm ordem fixa: próximos vencimentos pela data e depois pelo id; compromissos de hoje pela hora e depois pelo id; setores e tipos de contrato pelo total e depois pelo nome.                                                                                                                                                       | O PHP ordena só pela data, pela hora ou pelo total e deixa a ordem dos empates ao banco, que pode variar de uma consulta para outra (no limite de 10 vencimentos, até quais entram). | `rh-parte-d-fluxos` (painel: mesma ordem principal e mesmos itens empatados)                                     |
| XR325 | O Dashboard tem o botão "Buscar", que abre a mesma janela do Ctrl+K.                                                                                                                                                                                                                                                                                                | O PHP só abre a busca pelo atalho do teclado; no celular e para quem não usa teclado a busca ficava inalcançável.                                                                    | `e2e/rh-parte-d.spec.ts` ("busca: o botão Buscar do Dashboard abre a janela")                                    |
| XR326 | Na Minha Área, o item "Minha Área" do menu lateral vem marcado como a página atual (`aria-current`).                                                                                                                                                                                                                                                                | A Minha Área fica no shell do app (XR308, DR318); no PHP ela abre no layout do portal, sem menu.                                                                                     | `e2e/rh-parte-d.spec.ts` (item marcado na Minha Área)                                                            |
| XR327 | No catálogo de brindes, o brinde inativo fica com a cor de sempre, uma faixa à esquerda da linha e o selo "Inativo" (revisão 1, web1-06).                                                                                                                                                                                                                           | PDR316 (`opacity-50` do PHP deixa o texto abaixo de 4,5:1).                                                                                                                          | `aparencia-rh-parte-d` (catálogo com um brinde inativo, nos três temas)                                          |
| XR328 | Com as vagas das leituras pesadas lotadas, o painel abre com todos os blocos e só o cartão "Vacinas dos funcionários" diz que a contagem está indisponível agora, com "Tentar de novo" (sem link para a tela de vacinas, que usa a mesma leitura); o "indisponível" não vai ao cache (correção das correções, carga1-vc-01).                                        | DR323; no PHP o cálculo não tem vaga nem teto e o painel inteiro espera por ele.                                                                                                     | `rh-parte-d` ("carga1-vc-01"), `rh-parte-d-painel-cache` ("carga1-vc-01"), `rh-parte-d.spec.ts` ("carga1-vc-01") |
| XR329 | Busca global, grupo "Candidatos": o destino de cada item é a tela que a pessoa consegue abrir — a ficha do banco de talentos (com `talent_pool.view` e o candidato no banco), senão o processo seletivo da vaga (com `recruitment.view`), senão a lista a que a chave dá acesso.                                                                                    | O PHP levava sempre à ficha do banco de talentos, que dava "sem permissão" ou "não encontrado" para quem só tem `recruitment.view` ou para o candidato fora do banco.                | `rh-parte-d-fluxos.test.ts` (busca: candidatos)                                                                  |

## 6. Defeitos do PHP

Decisão de 24/12/2026: ficam no PHP até a virada; corrigidos no app.

| PDR    | Gravidade | Defeito                                                                                                                                                                                                                                                                                                                                                                                       | Reprodução                                                                                                                                                                                                                                                                                                      | Correção no app                                                                                                               |
| ------ | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| PDR301 | alta      | Resgate sem transação nem trava (`C/RewardController.php:118-155`): o saldo e o estoque disponível são lidos e conferidos antes do `INSERT`, sem trava; pedidos simultâneos passam todos.                                                                                                                                                                                                     | Funcionário com 100 pontos; brinde de 100 pontos com estoque 1; disparar 5 POSTs `rewards&action=redeem` ao mesmo tempo com a mesma sessão: ficam 2 ou mais resgates `pendente`; a Minha Área mostra saldo disponível negativo e o estoque reservado passa do estoque.                                          | XR301                                                                                                                         |
| PDR302 | média     | Resposta ao resgate sem trava (`:157-205`): o status é lido fora da transação; duas aprovações do mesmo resgate (duas abas, clique duplo) passam a transição.                                                                                                                                                                                                                                 | Resgate `pendente`; enviar duas vezes ao mesmo tempo `rewards&action=respond` com `decision=aprovar`: dois pontos negativos em `rh_employee_scores` e o estoque baixa duas vezes; o resgate guarda só um `score_id`.                                                                                            | XR303                                                                                                                         |
| PDR303 | média     | Baixa do estoque sem conferir linhas afetadas (`:176-188`): o estoque é conferido sem trava; duas aprovações de resgates diferentes com estoque 1 passam, o segundo `UPDATE … WHERE stock > 0` não baixa nada e o ponto é lançado assim mesmo.                                                                                                                                                | Brinde com estoque 1 e dois resgates `pendente` (de funcionários diferentes, criados antes da corrida do PDR301); aprovar os dois ao mesmo tempo: os dois ficam `aprovada`, estoque 0, dois pontos lançados.                                                                                                    | XR302                                                                                                                         |
| PDR304 | baixa     | A mensagem "Brinde sem estoque — não é possível aprovar." nunca aparece: a exceção cai no `catch` que mostra "Não foi possível concluir a operação. Tente novamente." (`:180`, `:199-203`).                                                                                                                                                                                                   | Brinde com estoque 0 e um resgate `pendente` antigo; aprovar: aparece a mensagem genérica.                                                                                                                                                                                                                      | XR302                                                                                                                         |
| PDR305 | média     | Resposta à solicitação não confere o status atual (`C/RequestController.php:43-60`): uma solicitação já aprovada pode ser respondida de novo; com férias ligadas, `Vacation::decide` decide as férias outra vez (aprovada → rejeitada apaga o bloco da agenda) e o funcionário recebe avisos contraditórios.                                                                                  | Solicitação de férias aprovada; enviar `requests&action=respond` com `status=rejeitada` e o mesmo `id` (POST forjado ou aba antiga): férias e solicitação passam a `rejeitada`, o bloco some da agenda.                                                                                                         | XR304                                                                                                                         |
| PDR306 | baixa     | Cortes silenciosos (`mb_substr`): assunto 200, texto 4000, resposta 2000 (`C/RequestController.php:48`, `:88`, `:92`), resposta do resgate 1000, nome do brinde 150, observação 500 (`C/RewardController.php:97`, `:142`, `:162`).                                                                                                                                                            | Mandar uma resposta de 2500 caracteres: grava 2000 sem avisar.                                                                                                                                                                                                                                                  | XR306                                                                                                                         |
| PDR307 | média     | Busca global (`C/SearchController.php:35-58`) devolve CPF formatado e e-mail de cada funcionário no JSON e recebe o termo por GET (`q` na URL: nome ou CPF digitado vai ao log de acesso do servidor); aceita fragmento de 3 dígitos do CPF como critério.                                                                                                                                    | Com `employees.view`, abrir `index.php?m=rh&page=search&action=q&q=Mar`: o JSON traz `subtitle` com CPF e e-mail; o log de acesso do Nginx guarda `q=Mar`.                                                                                                                                                      | XR309                                                                                                                         |
| PDR308 | baixa     | Mensagens da Minha Área impressas sem escape em `V/my/_top.php` (`<?= $flashSuccess ?>`, `<?= $flashError ?>`); hoje nenhuma leva texto do usuário, mas qualquer mensagem futura com dado digitado vira XSS.                                                                                                                                                                                  | Ler `V/my/_top.php`; pôr em sessão uma mensagem com `<b>x</b>`: aparece em negrito.                                                                                                                                                                                                                             | XR308                                                                                                                         |
| PDR309 | baixa     | Selo de prazo com `DateTime` com horas (`V/my/index.php:130`, `V/dashboard/index.php`): vencimento amanhã visto depois da meia-noite mostra "Em 0d"; como o PDR101.                                                                                                                                                                                                                           | Vencimento em D+1; abrir a Minha Área às 10h de D: "Em 0d".                                                                                                                                                                                                                                                     | XR312                                                                                                                         |
| PDR310 | baixa     | Painel calcula `Vaccine::alertCounts` (pesado) para todo usuário com `dashboard.view`, mesmo sem `vaccines.view`, e `expByType`, que não é exibido (`C/DashboardController.php:30-75`).                                                                                                                                                                                                       | Medir o tempo do painel sem cache com e sem vacinas cadastradas, usuário sem `vaccines.view`.                                                                                                                                                                                                                   | XR311                                                                                                                         |
| PDR311 | baixa     | Excluir brinde com resgates grava auditoria `delete` embora só desative (`C/RewardController.php:84-90`).                                                                                                                                                                                                                                                                                     | Brinde com um resgate; excluir: auditoria `delete`, linha continua (inativa).                                                                                                                                                                                                                                   | auditoria `update` com `{active: 0}` no app (DR320)                                                                           |
| PDR312 | baixa     | Imagem antiga do brinde apagada antes do `UPDATE` (`C/RewardController.php:106-112`): se a gravação falhar, o brinde aponta para um arquivo que não existe (como o PDR6).                                                                                                                                                                                                                     | Forçar erro no `UPDATE` (coluna travada) depois de enviar imagem nova: a antiga some e o registro a mantém.                                                                                                                                                                                                     | apagar só depois do `COMMIT` (como XR19)                                                                                      |
| PDR313 | média     | A busca global acha compromissos da agenda pelo CID (`C/SearchController.php:86`, `s.description LIKE ?`): o retorno do atestado grava " — CID …" na descrição (`C/CertificateController.php:123`), e quem tem `schedules.view` lista, pelo código, as pessoas com um diagnóstico (dado de saúde; agrava o PDR12 da parte a).                                                                 | Registrar um atestado fictício com CID Z99.9 (Atestados); com `schedules.view`, abrir `index.php?m=rh&page=search&action=q&q=Z99`: o grupo Agenda traz "Retorno de afastamento" com o nome do funcionário.                                                                                                      |
| PDR314 | média     | A anonimização do PHP (`H/Lgpd.php`, `anonymizeEmployee`) não toca `notifications` nem `rh_reward_redemptions`: ficam o nome da pessoa nos avisos aos responsáveis ("{nome} abriu uma solicitação.", "{nome} solicitou o brinde …"), o assunto e a resposta nos avisos da conta vinculada e a observação e a resposta dos resgates (LGPD: dado de RH depois do pedido de anonimização).       | Funcionário fictício com conta: abrir uma solicitação e resgatar um brinde pelo portal; anonimizar o funcionário (Funcionários → Anonimizar); `SELECT message FROM notifications WHERE module = 'rh' AND message LIKE '%<nome>%'` devolve as duas linhas, e `rh_reward_redemptions.notes`/`response` continuam. |
| PDR315 | baixa     | O ícone do cartão "Ativos" do Dashboard some (`V/dashboard/index.php:13`, `stat-icon bg-primary bg-opacity-10 text-primary`): o `.bg-primary` de `assets/core/app.css:494` tem `!important` e vence o `bg-opacity-10`, e o quadrado sai na cor cheia da primária, a mesma do ícone (contraste 1:1). Os outros cartões (warning, danger, success) não têm a regra com `!important` e aparecem. | Abrir `index.php?m=rh&page=dashboard` com `dashboard.view`: o primeiro cartão mostra um quadrado azul liso no lugar do ícone de pessoas.                                                                                                                                                                        | no app, o contorno `.bg-primary-bg-opacity-10` de `estilos/telas.css` (o mesmo de Documentos > Indicador; revisão 1, web1-07) |
| PDR316 | baixa     | Brinde inativo no catálogo com a linha inteira em `opacity-50` (`V/rewards/index.php:81`): o texto, o selo de pontos e o selo "Inativo" ficam abaixo de 4,5:1 (no app, com 0,6, o nome ficou em 4:1 e os selos em 2,91:1 e 2,29:1).                                                                                                                                                           | Desativar um brinde e abrir `index.php?m=rh&page=rewards`: a linha sai apagada; medir o contraste do nome sobre o fundo.                                                                                                                                                                                        | XR327                                                                                                                         |

| DR    | Decisão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Por quê                                                                                                                                                                                                                                                                                                         |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DR320 | Excluir brinde com resgates grava auditoria `update` `rewards` id com `{active: 0}` (U2: só nome de campo e valor da flag); sem resgates, `delete`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | PDR311.                                                                                                                                                                                                                                                                                                         |
| DR321 | Na edição do brinde, a imagem antiga só é apagada depois do `COMMIT`; falha na gravação apaga a imagem nova.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | PDR312; padrão do XR19.                                                                                                                                                                                                                                                                                         |
| DR322 | Na anonimização, saem (DELETE) os avisos do RH que a pessoa gerou, achados pela identidade e não pelo nome atual (revisão 1, seg1-02 a seg1-04), com todo critério dos avisos aos responsáveis preso à pessoa (correção das correções, seg1-04): os de "Nova solicitação" pelo título com o assunto gravado de cada solicitação dela, a mensagem "{nome} abriu uma solicitação." com um dos nomes que ela teve (o atual e os do histórico "Nome: A → B" da ficha, comparados byte a byte) e o horário perto do `created_at` da solicitação; os de resgate pelo começo "{nome} solicitou o brinde" com um desses nomes, os pontos e o horário do resgate (o nome do brinde não entra: pode ter mudado desde o aviso e, sozinho, acharia o resgate de outra pessoa); os que apontam para a ficha dela (`page=employees&action=show&id=N`, com `#…`, como o do comprovante de vacina) e para os vencimentos dela; e os da conta vinculada com os links da Minha Área. A limpeza da parte (d) roda antes das outras (com o assunto, os resgates e o histórico ainda no lugar). Outra pessoa com o mesmo assunto ou o mesmo brinde na mesma janela (de outro nome, ou do mesmo nome com outra grafia) não perde aviso, nem o homônimo com outro assunto, outros pontos ou fora da janela; fica de fora só o homônimo exato (mesmos bytes no nome) com o mesmo assunto ou os mesmos pontos na mesma janela de 11 minutos, cujo aviso tem o mesmo texto e nada que diga de quem é. O usuário do banco do app só apaga notificações (UPDATE só em `read_at`). | PDR314; mesmo caminho dos avisos de aniversário da parte (c).                                                                                                                                                                                                                                                   |
| DR323 | O bloco das vacinas do painel (a contagem de alertas, pesada) entra nas vagas das leituras pesadas do RH (DR139: 4 ao mesmo tempo, fila de 16, espera de 20 s). Sem vaga, só esse bloco vem `null` ("indisponível agora"), sem ir ao cache, e `GET /painel` responde 200 com os outros blocos; a tela mostra o cartão "Vacinas dos funcionários" com a contagem indisponível e "Tentar de novo" (correção das correções, carga1-vc-01; na revisão 1, o painel inteiro respondia 503). Uma gravação que esquece o painel não abre um segundo cálculo da mesma chave enquanto o anterior roda: quem chega espera o cálculo velho terminar e abre um só, novo (revisão 1, carga1-01).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Antes, cada gravação intercalada com um painel frio abria mais um cálculo de vacinas, fora das vagas: N gravações, N cálculos ao mesmo tempo. Com o 503 do painel inteiro, quem tinha `vaccines.view` perdia também os cartões, os gráficos, os vencimentos e a agenda enquanto o `GET /vacinas` estava lotado. |

## 7. Plano de testes

### 7.1 Funções puras (`packages/shared/test/rh-parte-d.test.ts`)

- Rótulos de tipo/status da solicitação, status e selos do resgate, iguais
  às constantes do PHP (lidas do fonte).
- Textos do PHP presentes no fonte (mensagens do §2).
- `proximoStatusDoResgate` com todas as combinações de status × ação.
- `saldoDisponivel`, `rotuloMesCurto` ("Jan/26"), `seloDePrazo` na borda do
  dia (XR312).
- `destinoDaEntradaRh` com a tabela do DR304.
- `ItemBusca` recusa `cpf`, `email`, `telefone`, `nascimento` (objeto estrito).
- Ordem canônica das abas e dos blocos, e a separação por parte.

### 7.2 Diferenciais contra o PHP (`apps/api/test/diferencial/rh-parte-d-fluxos.test.ts`, harness `diferencial/php/rh-parte-d.php`)

No mesmo banco, PHP em 127.0.0.1:93xx e app, dados fictícios:

- Minha Área: saldo, reservado, disponível, histórico, elogios, próximas
  pendências (60 dias), férias, solicitações, catálogo (estoque disponível,
  esconder esgotado), resgates, selos das abas.
- Solicitações: lista com e sem `requests.respond`, filtros, ordem, limite 200;
  criar (gravação igual, aviso igual); responder (sem férias e com férias
  ligadas, os dois caminhos), avisos com título e link iguais.
- Brindes: criar, editar (imagem nova, remover imagem), excluir (com e sem
  resgates), resgatar (cada recusa do RHD34), responder (cada transição;
  estoque e pontos depois), lista de gestão.
- Painel: cada número do bloco global e por usuário, a faixa de 6 meses que
  começa no dia 1, rótulos dos gráficos; vencidos e lista de próximos.
- Busca: mesmos itens (título e url) e ordem para nome e para CPF completo;
  divergências esperadas listadas (subtítulo, critérios de CPF parcial e
  e-mail).

### 7.3 Integração (`apps/api/test/integracao/rh-parte-d.test.ts`)

- Matriz de permissões de cada rota do §3.1 (401, 403, 200) e CSRF.
- Entrada e vínculo: as combinações do DR304/DR305 sem laço; sem vínculo, 200
  com o aviso e nenhuma gravação possível pelas ações da Minha Área.
- Tetos (XR306, XR310), valores inválidos (XR305), 409 do XR304, 404 do XR317,
  campo extra do XR318.
- Avisos: destinatários (`requests.respond`, `rewards.respond`, solicitante ou
  vínculo), títulos cortados (U6), links; nenhum e-mail na fila.
- Cache do painel: dois usuários com permissões diferentes nunca recebem o
  bloco do outro; o bloco de vacinas não é calculado sem `vaccines.view`;
  `esquecerPainel` apaga as duas chaves; não lidas nunca vêm do cache;
  chaves só com o prefixo do teste; o valor não contém CPF, e-mail nem
  nascimento dos funcionários semeados.
- Busca: JSON sem CPF/e-mail (chaves e valores); o termo não aparece no log
  do servidor; grupos por permissão; sem nenhuma, 403 (XR322).
- Imagens: tipos aceitos e recusados, `Cache-Control`, a imagem antiga
  apagada só depois do `COMMIT`.
- Anonimização: o teste de atacante semeia solicitações e resgates com
  marcas fictícias e confere que nenhuma marca sobra em `rh_requests` nem em
  `rh_reward_redemptions` depois de anonimizar.
- Logs: nenhuma linha de log da parte (d) com nome, assunto, texto, resposta
  ou CPF (captura do logger no teste).

### 7.4 Corrida (`apps/api/test/integracao/rh-parte-d-corrida.test.ts`)

- N = 10 resgates simultâneos do mesmo funcionário (saldo para 1): exatamente
  1 grava; disponível ≥ 0.
- N = 10 funcionários, brinde com estoque 3: exatamente 3 gravam.
- Duas aprovações simultâneas do mesmo resgate: 1 vale, 1 dá 409; um só ponto.
- Duas aprovações de resgates diferentes com estoque 1: 1 vale, 1 dá 409;
  estoque 0, um ponto.
- Duas respostas simultâneas à mesma solicitação: 1 vale, 1 dá 409.

### 7.5 Tradutor (`apps/api/test/diferencial/rh-tradutor.test.ts`, casos novos, e `diferencial/rh-parte-d-tradutor.test.ts`)

Cada linha do §3.3, inclusive valores inválidos de `tab`, `status`, `type`,
`id` e a garantia de que `q` nunca chega ao destino. O que foi feito em cada
item do §7 está no §14.1.

### 7.6 e2e (`apps/web/e2e/rh-parte-d.spec.ts`)

- Perfil funcionário: entra em `/rh` e cai na Minha Área; pede férias, envia
  solicitação, troca brinde, vê o saldo mudar; abas pelo hash; celular sem
  rolagem horizontal (RH-50).
- Perfil RH: painel com gráficos (CSP do app), responde solicitação (RH-30,
  RH-40), aprova/entrega/cancela resgate, cadastra brinde com imagem.
- Perfil gestor/visualizador: painel sem links proibidos (XR313), lista de
  solicitações só das próprias.
- Usuário sem vínculo: aviso, sem laço; com `dashboard.view`, o link ao painel.
- Busca Ctrl+K: teclado, destaque, nenhum CPF na tela, o termo fora da URL.
- Contraste nos temas claro e escuro dos selos e cartões.

Feito na etapa Web: 11 casos em `e2e/rh-parte-d.spec.ts` e o contraste em
`e2e/aparencia-rh-parte-d.spec.ts` (claro, escuro e automático); o que cada
caso prova está no §15.2.

### 7.7 Roteiro de testes

Feito na etapa de integração: [`roteiro-rh-parte-d.md`](roteiro-rh-parte-d.md),
com RH-01, RH-02, RH-25 (o passo da Minha Área), RH-30, RH-37 a RH-40, RH-42,
RH-43, RH-49 (o cartão de quem não tem o painel), RH-50 e os casos novos da
migração RH-70 a RH-73, executado no ambiente de testes (§17.3).

## 8. Colunas lidas e gravadas

| Tabela                    | Lê                                                                                                                                                                                  | Grava                                                                                                                                                                                                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rh_requests`             | `id, employee_id, type, vacation_id, subject, body, requested_by, status, response, responded_by, responded_at, created_at`                                                         | INSERT (`employee_id, type, vacation_id, subject, body, requested_by, status`); UPDATE(`subject`, `body`, `response`, `status`, `responded_by`, `responded_at`) — a resposta e a decisão (status, resposta, quem, quando) e a anonimização (assunto, texto, resposta) |
| `rh_rewards`              | `id, name, description, points_cost, stock, image_path, active`                                                                                                                     | INSERT (`name, description, points_cost, stock, active, image_path, created_by`); UPDATE(`name`, `description`, `points_cost`, `stock`, `active`, `image_path`) — a edição, a baixa e a devolução do estoque, a desativação; DELETE (sem resgates)                    |
| `rh_reward_redemptions`   | `id, reward_id, employee_id, points_spent, status, notes, response, score_id, responded_by, responded_at, created_at`                                                               | INSERT (`reward_id, employee_id, points_spent, status`); UPDATE(`status`, `notes`, `response`, `score_id`, `responded_by`, `responded_at`) — a resposta e a anonimização (`notes`, `response`)                                                                        |
| `rh_employee_scores`      | `id, employee_id, points, category, reason, created_at` (`SUM(points)` e o histórico)                                                                                               | INSERT `employee_id, points, reason, category, created_by`; DELETE (devolução)                                                                                                                                                                                        |
| `rh_employee_compliments` | as colunas que `EmployeeCompliment::listFor` mostra (de quem, texto, data)                                                                                                          | —                                                                                                                                                                                                                                                                     |
| `rh_employees`            | `id, full_name, cpf` (só o critério exato da busca), `job_position_id, department_id, admission_date, contract_type, status, photo, birth_date` (bloco de aniversariantes, parte c) | — (só `SELECT … FOR UPDATE` do `id` no resgate)                                                                                                                                                                                                                       |
| `rh_departments`          | `id, name`                                                                                                                                                                          | —                                                                                                                                                                                                                                                                     |
| `rh_job_positions`        | `id, title`                                                                                                                                                                         | —                                                                                                                                                                                                                                                                     |
| `rh_user_profile`         | `user_id, employee_id`                                                                                                                                                              | —                                                                                                                                                                                                                                                                     |
| `rh_vacations`            | as da parte (b) (lista da Minha Área e linha das férias na solicitação)                                                                                                             | pelo serviço da parte (b)                                                                                                                                                                                                                                             |
| `rh_expirations`          | `id, employee_id, title, expiry_date, status` (próximas pendências, painel, busca)                                                                                                  | —                                                                                                                                                                                                                                                                     |
| `rh_schedules`            | `id, employee_id, title, description, event_date, event_time` (hoje, busca)                                                                                                         | —                                                                                                                                                                                                                                                                     |
| `rh_vaccine_requests`     | `status` (contagem `enviada`) e as da aba Vacinas (parte b)                                                                                                                         | pelo serviço da parte (b)                                                                                                                                                                                                                                             |
| `notifications`           | `user_id, module, read_at` (contagem do painel); na anonimização (DR322), `module, link, title, message, created_at, user_id` como critério                                         | pelo `notificar()` do núcleo; DELETE na anonimização (os avisos presos à pessoa: §18, §19)                                                                                                                                                                            |
| `rh_employee_records`     | `employee_id, record_type, description` (os nomes antigos da pessoa, só na anonimização: §19)                                                                                       | —                                                                                                                                                                                                                                                                     |
| `users`                   | `id, name` (quem respondeu)                                                                                                                                                         | —                                                                                                                                                                                                                                                                     |

Os privilégios por coluna (`deploy/vps/mariadb/webapp-privilegios.txt`): as
linhas de `rh_requests` e `rh_rewards` passam de `sql-opcional` a `drizzle`
(DR301) com as colunas que as partes (a) e (b) já usam; a de
`rh_reward_redemptions` entra já com as colunas desta tabela (o teste da
parte a exige privilégios por coluna para toda tabela `rh_` do schema). As
colunas novas de `rh_requests` e `rh_rewards` (SELECT de tipo, texto,
resposta e datas; INSERT/UPDATE/DELETE do catálogo) entram com a construção.

## 9. Contratos Zod

Em `packages/shared/src/rh/` (namespace `RH`), exportados por `index.ts` num
bloco delimitado `// parte (d): início … fim`:

- `entrada.ts` — `destinoDaEntradaRh` (DR304), num arquivo sem esquemas
  desde a junção: a web a usa no pacote principal, e o `minhaArea.ts` fica
  no pedaço das telas (§15.4).
- `minhaArea.ts` — `ABAS_MINHA_AREA`, `IDS_ABAS_MINHA_AREA`,
  `ABAS_MINHA_AREA_PARTE_D`, `abaInicialValida`, `saldoDisponivel`,
  `seloDePrazo`, `VinculoMinhaArea`, `CabecalhoMinhaArea`, `LinhaPonto`,
  `LinhaElogio`, `LinhaPendencia`.
- `solicitacoes.ts` — `TIPOS_SOLICITACAO`, `ROTULOS_TIPO_SOLICITACAO`,
  `TIPOS_SOLICITACAO_DO_FORMULARIO`, `STATUS_SOLICITACAO`,
  `ROTULOS_STATUS_SOLICITACAO`, `classeDoStatusSolicitacao`,
  `NovaSolicitacaoEntrada`, `RespostaSolicitacaoEntrada`,
  `FiltroSolicitacoes`, `LinhaSolicitacao`, `TETOS_SOLICITACAO`.
- `brindes.ts` — `STATUS_RESGATE`, `ROTULOS_STATUS_RESGATE`,
  `SELOS_STATUS_RESGATE`, `ACOES_RESGATE`, `TRANSICOES_RESGATE`,
  `proximoStatusDoResgate`, `SITUACAO_DO_AVISO_DE_RESGATE`, `BrindeEntrada`,
  `RespostaResgateEntrada`, `ResgateEntrada`, `FiltroResgates`,
  `LinhaCatalogo`, `LinhaResgate`, `TETOS_BRINDES`.
- `painel.ts` — `BLOCOS_PAINEL_RH`, `CACHES_PAINEL`, `rotuloMesCurto`,
  `ResumoPorStatus`, `LinhaProximoVencimento`, `LinhaCompromissoHoje`.
- `busca.ts` — `GRUPOS_BUSCA_RH`, `BuscaEntrada`, `ItemBusca` (estrito),
  `GrupoBusca`, `BuscaResposta`, `LIMITES_BUSCA_RH`.
- `mensagensParteD.ts` — os textos do §2 e do DR317.

## 10. Schema Drizzle

`packages/db/src/schema/rh-parte-d.ts` (exportado por `schema/index.ts`):
`rhRequests`, `rhRewards`, `rhRewardRedemptions`, com os ENUM
(`TIPOS_SOLICITACAO_RH`, `STATUS_SOLICITACAO_RH`, `STATUS_RESGATE_RH`),
padrões, índices (inclusive os que o MariaDB cria para as chaves
estrangeiras: `fk_rh_req_responder`, `fk_rh_rewards_creator`,
`fk_rh_redeem_reward`, `fk_rh_redeem_score`, `fk_rh_redeem_responder`) e
chaves estrangeiras com as regras de `sql/modules/rh.sql`. `requested_by` não
tem chave estrangeira. O `ON UPDATE` de `updated_at` fica de fora (o banco
grava). Conferido por `packages/db/test/schema-confere.test.ts` contra o
`information_schema` de um banco recém-criado.

## 11. Dependências

Nenhuma nova. chart.js já está empacotado na web (`Grafico`); o Redis e o
serviço de arquivos já existem.

## 12. Encaixe com as partes (a), (b) e (c)

### 12.1 Com (a) e (b) (neste ramo)

- `EntradaDoRh` (web, parte a) usa `destinoDaEntradaRh` (DR304): feito na
  etapa Web (§15), com o `SEM_TELA_NA_WEB` retirado.
- `esquecerPainel` apaga também `rh:painel:vacinas:{dia}`; as três gravações
  de vacina da parte (b) (`C/VaccineController.php:161`, `:194`, `:210`) já
  chamavam `esquecerPainel` (`vacinas/rotas.ts`), e a ficha e os funcionários
  da parte (a) também; com a chave nova no `esquecerPainel`, todas apagam os
  dois blocos (etapa API, §14).
- `pedirFerias` recebe `avisarResponsaveis` do arquivo da parte (d) (DR301).
- A rota `POST /solicitacoes/:id/resposta` chama `decidirFerias` (dentro da
  transação que trava a solicitação) depois de `tetoTexto('Resposta', …)`.
- `LIMPADORES` ganha o limpador de `rh_reward_redemptions` (DR316).
- Menu, catálogo de rotas (`ROTAS_RH`) e tradutor ganharam as linhas desta
  parte na construção (§14, §15, §17.4). As rotas e as colunas desta parte
  ficam no §3.1 e no §8 deste documento, não no `porte-rh.md` (que só ganhou
  a linha do §12): o `porte-rh-superficie.test.ts` lê as duas tabelas dos
  dois documentos e as confere contra `webapp-privilegios.txt`.

### 12.2 O que a junção com a parte (c) acrescenta

Contrato do §12 de `porte-rh-parte-c.md`, com a observação de que o código
da (c) expõe as listas do portal em `GET /comunicados` (para `my.view` sem
gestão, `tipo: 'portal'`) e `GET /pesquisas` (`{portal: […]}`), mais
`GET /comunicados/:id/portal` e `GET /pesquisas/:id/portal` — não em
`/comunicados/portal` e `/pesquisas/portal`, como o documento da (c) diz; a
junção usa o que o código tiver. Na etapa API desta parte, o código da
(c) expõe, para os blocos do painel, `vagasAbertas(db)` (`recrutamento.ts`,
a lista inteira: a contagem é o tamanho), `aniversariantesDoMes(db, mês,
departamento)` (`aniversariantes.ts`) e `contarDenunciasEmAberto(db)`
(`canal.ts`); não há função exportada para "candidatos por status" — a
junção a escreve em `recrutamento.ts` ou faz a contagem no bloco.

| Item da (c)                                           | Onde entra                                                    | O que a junção acrescenta                                                                                      | Teste da junção                                         |
| ----------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Aba Comunicados                                       | registro de abas (`comunicados`, `announcements.view`)        | carregador (lista do portal, não lidos para o selo) e componente com "Ler" → `/rh/comunicados/:id/ler`         | aba na 4.ª posição; selo = não lidos; sem a chave, some |
| Aba Pesquisas                                         | registro de abas (`pesquisas`, `surveys.view`)                | carregador (abertas, respondidas com data sem hora nas anônimas) e "Responder" → `/rh/pesquisas/:id/responder` | aba na 5.ª posição; anônima sem hora                    |
| Aba Denúncias                                         | registro de abas (`denuncias`, `complaints.create`)           | componente só com texto e links a `/canal/denuncia` e `/canal/acompanhar` (XR201 da c)                         | nenhuma chamada autenticada ao canal a partir da aba    |
| Cartão "Pendências" (Início)                          | bloco da aba Início                                           | soma de comunicados não lidos e pesquisas abertas                                                              | número igual ao do PHP                                  |
| Vagas abertas (cartão e indicador)                    | bloco `vagas_abertas` (`comum`)                               | contagem da função exportada por `recrutamento.ts`                                                             | número igual ao do PHP; vai no cache comum              |
| Candidatos por status (gráfico)                       | bloco `candidatos_por_status` (`comum`)                       | contagem por status (`recrutamento.ts`)                                                                        | rótulos `ucfirst` com `_` → espaço                      |
| Aniversariantes do mês                                | bloco `aniversariantes` (`comum`)                             | lista até 10 (`aniversariantes.ts`), "Hoje!"                                                                   | sem ano de nascimento no valor do cache                 |
| Denúncias em aberto                                   | bloco `denuncias_abertas` (`usuario`, `complaints.view`)      | contagem (`canal.ts`), nunca em cache                                                                          | sem a chave, não calcula; sem rastro de quem viu        |
| Grupo "Candidatos" da busca                           | registro de grupos (`recruitment.view` ou `talent_pool.view`) | consulta de `recrutamento.ts` (nome; subtítulo vaga · status), sem e-mail no JSON nem como critério            | JSON estrito; mesma ordem do PHP (mais recentes)        |
| `page=my&tab=denuncias`, `action=announcement/survey` | tradutor                                                      | os destinos da (c)                                                                                             | casos do `rh-tradutor`                                  |

Os toques da junção em arquivos compartilhados seguem o padrão da (c): só em
blocos delimitados `// parte (c): início … fim`.

**Feito na junção da etapa 6d (27/12/2026, ajustes da revisão).** Cada linha
da tabela acima está no código e testada:

- abas: `minhaAreaParteC.ts` (API; os carregadores lêem o departamento do
  funcionário, como `MyController`, uma vez por pedido) e `abasParteC.tsx`
  (web, no pedaço `telasParteD`); Comunicados na 4.ª posição, Pesquisas na
  5.ª, Denúncias por último, cada uma só com a sua chave; o selo de
  Comunicados é o número de não lidos e o de Pesquisas o de não respondidas;
  a anônima mostra só o dia (U4). A aba Denúncias é texto e dois links de
  navegação de verdade às páginas do canal: nenhuma chamada autenticada ao
  canal sai dela;
- cartão "Pendências": sempre presente, como no PHP (parcela 0 sem a chave);
- painel: `painelParteC.ts` registra `vagas_abertas`, `candidatos_por_status`
  e `aniversariantes` (cache comum; o valor leva nome, dia e setor, nunca o
  ano) e `denuncias_abertas` (por usuário, só com `complaints.view`, nunca
  em cache, sem rastro de quem viu). Como no PHP, gravar vaga, candidato ou
  denúncia não apaga o cache do painel (`FileCache::forget` só nas gravações
  de funcionário, atestado e vacina): vagas e candidatos podem levar até
  300 s para aparecer. Na web, os blocos entram nas listas do `Painel.tsx`
  em blocos "parte (c)"; "Denúncias em aberto" só com mais de zero, e então
  as vacinas passam a `col-md-8`; o "Ver Todos" dos aniversariantes só com
  `birthdays.view` (XR313);
- busca: grupo "Candidatos" (`buscaParteC.ts`, `candidatosDaBusca` em
  `recrutamento.ts`): só pelo nome, os mais recentes primeiro, até 5; o
  subtítulo "vaga · Status"; e-mail fora do JSON e do critério (XR309); o
  destino segue a XR329;
- tradutor: `page=my&tab=denuncias` → `/rh/minha-area#denuncias` (exato);
  `action=announcement|survey&id=N` → as leituras do portal da (c); sem id
  válido, a aba para onde o PHP mandava (`#comunicados`, `#pesquisas`).
- testes: `rh-parte-d-fluxos.test.ts` compara com o PHP os blocos da (c) no
  painel (`Complaint::openCount`, `Employee::birthdaysInMonth`,
  `Candidate::countByStatus`, as vagas abertas), a lista de comunicados e
  pesquisas do portal, o cartão "Pendências" e o selo, e o grupo
  "Candidatos" (ordem, títulos, subtítulos, sem e-mail; o e-mail o PHP acha
  e o app não); `rh-parte-d.test.ts` (blocos por permissão e `links`;
  `denuncias_abertas` só com `complaints.view`, fresco a cada pedido, sem
  chave própria nem lugar no valor comum do Redis e sem auditoria nem log
  de quem viu, com um espião em `contarDenunciasEmAberto` que prova que,
  sem a chave, a contagem nem roda; `aniversariantes` com quem nasceu no
  mês, e o valor do cache com nome, dia e setor, sem o ano nem a data);
  `rh-parte-d-tradutor.test.ts` e `rh-tradutor-parte-c.test.ts` (destinos);
  no e2e (`rh-parte-d.spec.ts`), o caso "Minha Área com a parte (c)" vigia
  os pedidos da página ao abrir a aba Denúncias, pelo clique e num
  carregamento novo de `#denuncias`, e falha se algum for a `/api/canal/…`,
  a `/api/sem-rastro/…` ou a `/api/rh/denuncias…`; e o caso da entrada
  `/rh` sem Dashboard nem Minha Área cai no 1.º item do menu, que é da (c)
  (conta `rhSoParteC`, com Aniversariantes e Comunicados: Aniversariantes;
  a conta `leitor` da (c), só com `complaints.view`: Denúncias), sem laço;
  o caso "busca: o grupo Candidatos…" acha uma candidata pelo nome, confere
  o subtítulo "vaga · Em andamento", o e-mail fora do JSON da resposta,
  nada pelo e-mail inteiro e o Enter que leva à ficha do banco de talentos
  (XR329); no `aparencia-rh-parte-d.spec.ts`, as abas da (c) com itens, o
  cartão "Pendências", o alerta "Denúncias em aberto" (conta
  `rhPainelComissao`) e o grupo Candidatos com o item ativo nele, nos três
  temas (§15.5).
- pacote da web: o código da junção ficou nos pedaços sob demanda
  (`telasParteD`); o pacote principal está medido na §15.4.

## 13. Pendências

Estado no fechamento da etapa (§20). As pendências de cada etapa ficam nas
suas seções (§14.4, §15.6, §16.4, §17.9); o que continua aberto é isto:

- Confirmar com o dono os padrões DR304, DR305, DR306, DR308 e DR309
  (marcados "padrão a confirmar pelo dono"; cada um é uma função ou uma
  constante). O DR323 (o bloco de vacinas nas vagas das leituras pesadas)
  não muda nenhum deles.
- **Junção com a parte (c)**: feita (§12.2), com o `publicar.filtro` em
  `/.git` (§16.4).
- **Etapa 11**: `rewards/` e `vaccines/` passam ao Node no modo "sem PHP" do
  `permissoes.sh` (§16.4).
- Cancelar um resgate aprovado continua fora do e2e (provado na integração
  da API, §15.6).
- Feitos: privilégios por coluna (§14), smoke-test e README do `deploy/vps`
  (§16), roteiro RH-xx reescrito e executado (§17.3, de novo no fechamento,
  §20.3), colunas do §8 conferidas de novo no fechamento (§20.2).

## 14. Estado no servidor (etapa 6d — API)

Etapa API da parte (d), 26/12/2026. **Todos os requisitos RHD1–RHD58 estão
feitos no servidor**; o que é só de tela fica para a etapa Web: a moldura e o
layout da Minha Área no shell (RHD8, RHD21; DR318), os gráficos e o modal
Ctrl+K (RHD41, RHD44) e o desenho dos textos (RHD24, RHD30, RHD42) — a API
entrega os dados, as mensagens do PHP e os links já filtrados por permissão.
As abas, os blocos e o grupo da parte (c) (RHD20, RHD52–RHD54) têm o lugar
no registro e entram na junção (§12.2). A tabela diz onde cada grupo mora e
qual teste o prova (caminhos relativos a `webapp/apps/api/`; todos rodam no
`pnpm test`).

| Requisitos  | Assunto                                              | Código (`src/modulos/rh/`)                                                                   | Teste que prova                                                                                                                                                                                                                                                                                                                              |
| ----------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RHD1–RHD6   | chaves, portas, entrada, perfis, menu, endereços     | `modulo.ts`, `rotasParteD.ts`, `enderecosAntigosParteD.ts`; `RH.destinoDaEntradaRh` (shared) | `integracao/rh-parte-d.test.ts` (matriz das 19 rotas, e `GET /brindes` só com `rewards.view` = 403; CSRF), `diferencial/rh-tradutor.test.ts` (menu × PHP com as chaves da parte d), `diferencial/rh-parte-d-tradutor.test.ts` (cada endereço do RHD6; 4 000 sorteados dentro do domínio)                                                     |
| RHD7–RHD21  | Minha Área (vínculo, cabeçalho, abas, saldo, listas) | `minhaArea.ts`                                                                               | `rh-parte-d` (sem vínculo: 200, aviso e nenhuma aba; abas na ordem; cabeçalho sem CPF, e-mail nem nascimento; saldo; pendências de 60 dias; férias pedidas; XR320), `diferencial/rh-parte-d-fluxos.test.ts` (`GET /minha-area` × `MyController::index`, nas duas contas)                                                                     |
| RHD22–RHD28 | solicitações                                         | `solicitacoes.ts`                                                                            | `rh-parte-d-fluxos` (criar e responder × PHP: linha, auditoria e avisos; férias pedidas no portal e decididas em Solicitações, XR110; lista com os filtros × `RequestController::index`), `rh-parte-d` (tetos, XR304, XR305), `integracao/rh-parte-d-corrida.test.ts`                                                                        |
| RHD29–RHD37 | brindes                                              | `brindes.ts`                                                                                 | `rh-parte-d-fluxos` (cadastro, edição, exclusão com e sem resgates, resgate, aprovação e cancelamento × PHP; saldo e estoque × o harness), `rh-parte-d` (imagem, XR315, XR317–XR319, XR321, DR320, DR321), `rh-parte-d-corrida` (7 cenários)                                                                                                 |
| RHD38–RHD43 | painel                                               | `painel.ts`; `comum.ts` (`chaveDoBlocoDoPainel`, `esquecerPainel`)                           | `rh-parte-d-fluxos` (cada bloco × as funções do modelo do PHP; empates, XR324), `rh-parte-d` (blocos por chave, XR311, cache e invalidação, valor do cache sem CPF, e-mail nem nascimento)                                                                                                                                                   |
| RHD44–RHD45 | busca                                                | `busca.ts`                                                                                   | `rh-parte-d-fluxos` (mesmos grupos, títulos e destinos × `SearchController`; XR309), `rh-parte-d` (XR309, XR310, XR322, XR323; log sem o termo)                                                                                                                                                                                              |
| RHD46       | notificações                                         | sem rota (DR310); avisos pelo `notificar()`                                                  | `rh-parte-d-tradutor` (XR314), `rh-parte-d` (títulos cortados em 190 com "…", nada na `mail_queue`)                                                                                                                                                                                                                                          |
| RHD47–RHD48 | anonimização e arquivos                              | `anonimizacaoParteD.ts` (DR316, DR322), `arquivos.ts`                                        | `rh-parte-d` (atacante: nenhuma marca em `rh_requests`, `rh_reward_redemptions` nem `notifications`)                                                                                                                                                                                                                                         |
| RHD49–RHD58 | encaixe                                              | —                                                                                            | RHD49: `packages/shared/test/rh-parte-d.test.ts` (tabela do DR304) e `rh-parte-d` (sem vínculo, sem redirecionar); RHD50: `rh-parte-d-tradutor`; RHD51: `rh-tradutor`; RHD52–RHD54: registros nos contratos; RHD55: `rh-parte-d` (logs); RHD56: não se aplica (DR319); RHD57: `schema-confere`; RHD58: `integracao/usuario-do-banco.test.ts` |

Privilégios por coluna (§8): `deploy/vps/mariadb/webapp-privilegios.txt` dá
às três tabelas as colunas da API (lista e resposta das solicitações;
cadastro, edição, baixa e devolução do estoque e exclusão dos brindes;
resgate, resposta e anonimização dos resgates). O `usuario-do-banco.test.ts`
roda o percurso inteiro desta parte com o usuário restrito
(`apoio/rh-parte-d-banco.ts`: Minha Área com o pedido de férias,
solicitações com a decisão das férias, brindes com imagem, resgate com
trava, aprovação, cancelamento, as duas exclusões, painel e busca) e confere
as negações (`DELETE rh_reward_redemptions`, `UPDATE rh_requests.employee_id`).
A regra de 10 MB do Nginx (`deploy/vps/nginx/unificar-app.conf`) ganhou
`POST /brindes`, `PUT /brindes/<id>` e `POST /minha-area/vacinas/comprovante`
(a varredura do `implantacao.test.ts` reprovava sem elas).

### 14.1 Testes desta etapa

**Novos** (`test/`):

- `integracao/rh-parte-d.test.ts` — matriz de permissões de cada rota,
  CSRF, tetos (XR306, XR321), 404/409/422, campo extra (XR318), Minha Área
  com e sem vínculo (XR307, XR320), solicitações e brindes de ponta a ponta,
  imagens (XR315, XR319), painel (blocos por chave, XR311, cache e
  `esquecerPainel`), busca (XR309, XR310, XR322, XR323 — o oráculo do CID),
  atacante da anonimização (DR316, DR322) e logs sem nome, CPF, e-mail,
  assunto ou termo;
- `integracao/rh-parte-d-corrida.test.ts` — N = 10 pedidos simultâneos:
  10 resgates do mesmo funcionário com saldo para 3 (3 gravam, 7 dão 409);
  10 funcionários e estoque 3 (3 gravam); aprovar 3 com 7 resgatando ao
  mesmo tempo; aprovação dupla do mesmo resgate (1 vale); estoque baixado à
  mão com dois pendentes (1 aprova, 1 dá "Brinde sem estoque"); ações
  misturadas no mesmo resgate; três respostas à mesma solicitação (1 vale,
  um aviso). Depois de cada cenário: saldo ≥ 0, estoque ≥ 0, estoque −
  pendentes ≥ 0 e `score_id` coerente com o status. Com a trava tirada
  (`lerFuncionario`/`lerBrinde` sem `FOR UPDATE`), 6 dos 7 reprovam;
- `diferencial/rh-parte-d-fluxos.test.ts` com o harness
  `diferencial/php/rh-parte-d.php` — PHP vivo × app no mesmo banco: cada
  gravação comparada linha a linha (solicitações, brindes, resgates,
  pontos, estoque, `audit_log`, `notifications`) e as leituras nos dois
  sentidos (Minha Área, lista de solicitações, gestão de brindes, painel,
  busca). As divergências entram como asserções explícitas: XR305 (tipo
  fora da lista), XR110 (o app cria o bloco de férias na agenda; o PHP, pela
  tela Solicitações, não), DR320 (auditoria `update` em vez de `delete`) e
  XR309 (CPF parcial e e-mail);
- `diferencial/rh-parte-d-tradutor.test.ts` — cada endereço antigo da parte
  (d), os links gravados nos avisos, o termo da busca nunca na URL e 4 000
  entradas sorteadas sempre dentro do domínio;
- `apoio/rh-parte-d-banco.ts` — o percurso das rotas usado pelo
  `usuario-do-banco.test.ts`.

**Ajustados à parte (d)**: `diferencial/rh-tradutor.test.ts` (o Dashboard
ganhou tela; menu com os itens da parte d), `unidade/porte-rh-superficie.test.ts`
(a §3.1), `integracao/usuario-do-banco.test.ts` (a lista de privilégios e o
percurso com o usuário restrito) e `unidade/implantacao.test.ts` (a regra de
10 MB do Nginx cobre `POST /brindes`, `PUT /brindes/<id>` e
`POST /minha-area/vacinas/comprovante`; a imagem do brinde vai para
`rewards/`, subpasta pública do RH que o `permissoes.sh` já cria).

O diferencial não envia imagem de brinde pelo PHP: o `Upload` do PHP grava
os arquivos públicos do RH dentro do repositório (`uploads/rh/…`); a imagem
fica provada só no app (`rh-parte-d`). Os casos que dependem do dia (próximas
pendências, painel) só comparam quando o `CURDATE()` do banco é o dia de São
Paulo.

**Rodada completa** (pela trava de comandos pesados, banco de teste recriado
antes do `test` e do `e2e`): `typecheck` e `lint` sem erro; `test` com 222
arquivos e 3440 testes passando na API (12 arquivos e 68 testes pulados, como
antes) — o único vermelho da rodada, o "comandos do operador" do
`implantacao.test.ts`, veio do `TMPDIR` apontado para uma pasta que o usuário
`daemon` do teste não atravessa ("Permission denied" no `node` de mentira);
sem o `TMPDIR`, o arquivo passa inteiro (96 de 96). `e2e` com 491 passando e
1 falha, o `enfermagem-revisao1` "web1-02", a mesma das rodadas da parte (c):
a trava `GET_LOCK('unificar:enfermagem:importacao')` estava presa numa
conexão ociosa da API do próprio e2e (no `information_schema.PROCESSLIST`, a
dona da trava era uma conexão do banco do e2e em `Sleep` havia mais de 10
minutos), e a importação do teste recebeu 409 "Já há uma importação em
andamento". O teste anterior que importa é o ENF-27 (`enfermagem-fluxos`),
que cancela um envio no meio. Sozinho, o arquivo passa (8 de 8); os 41 testes
das faixas seguintes, que a falha impediu, rodaram depois em separado:
`chromium-sozinho` 34 de 34, `exclusivos-marcados` 7 de 7, `modulo-desligado`
sem teste fora dos exclusivos. Nada desta etapa toca a Enfermagem.

> **Nota da junção com o branch principal (etapa 6d).** O nome da trava
> acima é o da época: a parte (d) partiu de antes da junção da 6b. Desde
> essa junção (`473e20f`), a importação da Enfermagem trava com o banco no
> nome, `CONCAT('unificar:enfermagem:importacao', ':', LEFT(MD5(DATABASE()), 7))`
> (`Nucleo.SQL_NOME_DA_TRAVA`, o mesmo das tarefas; ver
> [`porte-rh.md`](porte-rh.md#329-pendências) §32.9), e os testes
> `travas-com-o-banco` (unidade e integração) acusam qualquer `GET_LOCK` sem
> o banco. Com isso, a importação de uma frente não barra mais a de outra no
> mesmo servidor, e o `enfermagem-carga` entre frentes acabou. O caso
> registrado aqui tinha a dona da trava no próprio banco do e2e, e esse o
> nome novo não evita, porque a trava continua exclusiva dentro do mesmo
> banco. Se voltar, ver quem a segura (`SELECT IS_USED_LOCK(...)` com o nome
> completo e a conexão dona no `information_schema.PROCESSLIST`) antes de
> concluir.

### 14.2 O que esta etapa acertou na especificação

- A §7 apontava arquivos de teste que não existem; os títulos agora levam
  os caminhos reais.
- A §7.3 dizia "sem nenhuma chave, grupos vazios" para a busca; o app
  responde 403 (XR322), como toda rota sem a chave.
- XR319: o cabeçalho é o `no-store` do escopo da API (não
  "`private, no-store`").
- §12.1: as gravações de vacina da parte (b) já chamavam `esquecerPainel`;
  só a chave nova do bloco de vacinas entrou.
- §12.2: as funções que a (c) expõe para o painel (nomes e assinaturas).
- Privilégios (§8 e RHD58): feitos nesta etapa, não na de implantação.
- Nginx: as três rotas da parte (d) que leem arquivo entraram na regra de
  10 MB do `location` do RH (`deploy/vps/nginx/unificar-app.conf`); sem
  isso, a imagem do brinde e o comprovante parariam no 413 de 1 MB antes de
  chegar ao Node.

### 14.3 Decisões, divergências e defeitos novos

DR322 (§6, tabela das decisões); XR320–XR324 (§5); PDR313 e PDR314 (§6). O
PDR314 é de LGPD no PHP em produção: depois da anonimização, o nome da
pessoa continua nos avisos do RH (e a observação e a resposta dos resgates
continuam); o app apaga esses avisos e limpa os resgates na mesma
transação.

### 14.4 Pendências desta etapa

- Telas (etapa Web): **feito** (§15) — a Minha Área com as abas,
  Solicitações, Brindes, Painel com os gráficos e a busca Ctrl+K; a
  `EntradaDoRh` com `destinoDaEntradaRh` e sem o `SEM_TELA_NA_WEB`.
- Junção com a parte (c) (§12.2): abas Comunicados, Pesquisas e Denúncias,
  blocos de vagas, candidatos, aniversariantes e denúncias, grupo
  "Candidatos" da busca, e o carregador do cartão "Pendências".
- Implantação: o smoke-test e o README do `deploy/vps` com as rotas novas:
  **feito** (§16).
- Confirmar com o dono os padrões DR304, DR305, DR306, DR308 e DR309.

## 15. Estado na web (etapa 6d — web)

Etapa Web da parte (d), 26/12/2026. **As telas de todos os requisitos com
tela (RHD7–RHD46) estão no app**, no shell, nas rotas do §3.2, com os itens
do menu do servidor (RHD5, RHD51) marcados como página atual; a
`EntradaDoRh` decide pelo `RH.destinoDaEntradaRh` (DR304) e o conjunto
`SEM_TELA_NA_WEB` saiu (§14.4). As abas, os blocos e o grupo da parte (c)
entraram na web na junção (§12.2, §15.4). Caminhos relativos a
`webapp/apps/web/`.

### 15.1 Telas e arquivos

| Tela                                                                    | Rota                                         | Arquivo (`src/paginas/rh/`)                          | Requisitos  |
| ----------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------- | ----------- |
| Minha Área: herói, abas Início, Férias, Solicitações, Brindes e Vacinas | `/rh/minha-area` (aba pelo `#hash`/`?aba=`)  | `minhaArea/MinhaArea.tsx`, `minhaArea/abas.tsx`      | RHD7–RHD21  |
| Solicitações: filtros por status e tipo, resposta na linha              | `/rh/solicitacoes`                           | `solicitacoes/Solicitacoes.tsx`                      | RHD22–RHD28 |
| Brindes: resgates, catálogo, "Ver como funcionário"                     | `/rh/brindes`                                | `brindes/Brindes.tsx`                                | RHD29–RHD37 |
| Formulário do brinde (imagem atual, ativo)                              | `/rh/brindes/novo`, `/rh/brindes/:id/editar` | `brindes/Brindes.tsx` (`FormularioBrinde`)           | RHD31       |
| Dashboard: cartões, vacinas, gráficos, vencimentos, agenda, indicadores | `/rh/painel`                                 | `painel/Painel.tsx`                                  | RHD38–RHD43 |
| Busca global: Ctrl+K em todas as páginas do RH e o botão "Buscar"       | janela, sem rota                             | `busca/AtalhoDaBusca.tsx`, `busca/JanelaDeBusca.tsx` | RHD44–RHD45 |
| Notificações: o sino e a tela geral do núcleo, sem tela própria         | —                                            | — (DR310)                                            | RHD46       |

Comum: `comumParteD.tsx` (chaves das consultas, a imagem da API como
`data:`, o selo de prazo pelo `RH.seloDePrazo`, as chaves da busca),
`rotasParteD.tsx` (`ROTAS_RH_PARTE_D`, dentro de `/rh`), `telasParteD.ts` e
`src/estilos/rh-parte-d.css` (as classes das views do PHP — `.my-tabs`,
`.score-box`, `.reward-img`, `.stat-card` — dentro de `.rh-modulo`). Toques
em arquivos de outras partes: `src/main.tsx` (as rotas), `comum.tsx`
(`EntradaDoRh` e o atalho montado na área do RH) e `src/menus.ts`
(`chaveAtiva`, num bloco `parte (d)`).

- **Estados.** Cada tela mostra `Carregando` enquanto busca,
  `FalhaAoCarregar` com a mensagem da API quando falha e os textos de vazio
  do PHP ("Nenhuma solicitação enviada.", "Você ainda não resgatou nenhum
  brinde.", "Nenhum brinde disponível no momento." …); sem a chave, a página
  de "Você não tem permissão para esta ação. Solicite ao administrador.".
- **Pedaço próprio do build.** As telas entram por `lazy()` num pedaço
  (`telasParteD-*.js`), e a janela da busca noutro (`JanelaDeBusca-*.js`):
  o pacote principal está no teto de 2 MiB do precache do service worker
  (2 071 566 bytes no último build; "precache 18 entries (3214.45 KiB)").
  O service worker continua com `NetworkOnly` para tudo o que é `/api`; a
  imagem do brinde e a foto da Minha Área vêm de rotas da API (a foto com
  `Cache-Control: no-store`; a imagem do brinde, desde a revisão 1, com
  `private, no-cache` e validadores, XR319) e viram `data:` na tela, porque
  a CSP não deixa o `<img>` apontar para a API.
- **Gráficos.** `componentes/Grafico` (chart.js empacotado, XR316) com as
  cores do tema (as variáveis `--portal-*`), sob a CSP do app.
- **Menu.** `chaveAtiva` marca o item do 'page' de cada controller do PHP:
  Dashboard em `/rh/painel`, Solicitações, Brindes (também no formulário,
  `'page' => 'rewards'`) e Minha Área (XR326).
- **Celular (390 px).** Nenhuma tela rola na horizontal: as abas da Minha
  Área quebram em linhas, as tabelas ficam em `.table-responsive` e os
  gráficos encolhem com a coluna.
- **Teclado e leitor de tela.** As abas são `tablist`/`tab` com setas,
  Home e End e o `#hash` reescrito por `replaceState` (RHD10); a busca é um
  `dialog` com combobox (setas, Enter, Esc devolve o foco); cada botão de
  ação tem nome com o alvo ("Editar o brinde …", "Excluir o brinde …").
- **Contraste.** No tema escuro, o texto da aba ativa da Minha Área (a
  primária clareada com o `--portal-on-primary`) ficava em 3,92:1; a cor do
  texto passou a sair da luminância do fundo (`oklch(from
var(--portal-primary) …)`, como a camada de contraste do `portal.css`),
  com o `--portal-on-primary` onde o navegador não tem cor relativa.

### 15.2 Requisitos na web

| Requisitos  | Estado na web                                                                                                                                                                                                                                                  | e2e que prova (`e2e/rh-parte-d.spec.ts`, salvo indicação)                                                                                                 |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RHD1–RHD4   | feito: as telas pedem a chave do PHP (`SemPermissao` e a API, que também recusa); a entrada `/rh` pelo `destinoDaEntradaRh`: funcionária na Minha Área, RH no Dashboard, sem item nenhum o início do app (`/`), sem laço                                       | "entrada /rh …"; "permissões: …"; `rh-funcionarios.spec.ts` (`/app/rh` → `/painel`); o `/` na tabela do DR304 (`packages/shared/test/rh-parte-d.test.ts`) |
| RHD5–RHD6   | feito: o menu é o do servidor; o item da tela atual vem marcado; os endereços antigos chegam pelo tradutor com `?aba=`                                                                                                                                         | "Minha Área: abas … voltar e reabrir" (`?aba=`); asserções do item marcado em cada tela                                                                   |
| RHD7–RHD8   | feito: sem vínculo, o aviso do PHP sem redirecionar (XR307); herói com foto, nome, "cargo · departamento", admissão; "Painel RH" só com `dashboard.view`; rodapé da senha leva à tela de segurança do app; o sino é o do shell                                 | "entrada /rh …" (sem vínculo, sem botão "Painel RH", rodapé)                                                                                              |
| RHD9–RHD10  | feito: abas na ordem do PHP com selos; aba inicial pelo `#hash` ou `?aba=`; trocar de aba reescreve o hash; voltar e reabrir                                                                                                                                   | "Minha Área: abas pelo teclado e pelo #hash, voltar e reabrir"                                                                                            |
| RHD11–RHD13 | feito: cartões "Meus pontos" (com sinal e o reservado), "Elogios recebidos"; histórico, elogios, próximas pendências com o selo "Vencido"/"Em Nd"; o cartão "Pendências" só aparece quando a API manda `pendenciasDoPortal` (junção)                           | "Minha Área: trocar pontos …" (saldo e reservado)                                                                                                         |
| RHD14–RHD15 | feito: "Minhas férias" e o pedido com o contador de dias na tela                                                                                                                                                                                               | "Minha Área: pedir férias na aba e enviar comprovante …"                                                                                                  |
| RHD16–RHD17 | feito: lista com tipo, status, férias ligadas e "Resposta do RH (Nome): …"; formulário sem "Férias" com a ajuda do PHP                                                                                                                                         | "Minha Área: nova solicitação digitada e colada; o RH aprova e ela vê a resposta"                                                                         |
| RHD18       | feito: saldo para troca, "Meus resgates", catálogo com imagem ou marcador, "Trocar" com a confirmação do PHP ou "Faltam N pts"                                                                                                                                 | "Minha Área: trocar pontos por brinde …" (botão desligado, inativo fora do catálogo, confirmação)                                                         |
| RHD19       | feito: situação das vacinas e o envio do comprovante (arquivo falso recusado, imagem aceita)                                                                                                                                                                   | "Minha Área: pedir férias na aba e enviar comprovante …"                                                                                                  |
| RHD20       | lugar no registro `ABAS_DA_WEB` (§15.4); as abas entram na junção                                                                                                                                                                                              | —                                                                                                                                                         |
| RHD21       | feito                                                                                                                                                                                                                                                          | "celular (390 px) …"                                                                                                                                      |
| RHD22–RHD25 | feito: filtros por status e tipo no endereço; resposta na linha só com `requests.respond`; sem a chave, a lista traz só as do próprio funcionário (`C/RequestController.php`) — o gestor sem vínculo vê a lista vazia e nada para responder                    | "Minha Área: nova solicitação …" (RH responde pela tela); "permissões: gestor vê solicitações sem responder …"                                            |
| RHD26–RHD28 | feito (criar pela Minha Área; responder pela lista; avisos pela API)                                                                                                                                                                                           | os mesmos                                                                                                                                                 |
| RHD29–RHD32 | feito: gestão com resgates e catálogo; formulário com imagem (falsa recusada), ativo e a imagem atual; excluir com resgates só desativa (aviso do PHP), sem resgates exclui; sem a chave da gestão, `/rh/brindes` leva à aba Brindes da Minha Área, como o PHP | "Brindes: cadastrar com imagem, recusar imagem falsa, editar e excluir com resgates (desativa)"; "permissões: …" (funcionária)                            |
| RHD33–RHD36 | feito: catálogo só com ativos; resgatar; aprovar e entregar pela gestão com os selos do PHP; a resposta da entrega (vazia) troca a da aprovação, como o `RewardRedemption::respond` do PHP                                                                     | "Minha Área: trocar pontos por brinde, saldo reservado e o RH aprova e entrega"                                                                           |
| RHD37       | feito pela rota autenticada (DR311, XR315); nada de `/api` no cache do service worker                                                                                                                                                                          | "Brindes: cadastrar com imagem …" (`data:` e o cache conferido depois de recarregar sob o service worker)                                                 |
| RHD38–RHD43 | feito: cartões, vacinas só com `vaccines.view`, três gráficos sob a CSP, próximos vencimentos com selo, compromissos de hoje, indicadores; links só com a chave do destino (XR313)                                                                             | "Dashboard: cartões, gráficos sob a CSP e links só para quem tem a chave do destino"                                                                      |
| RHD44–RHD45 | feito: Ctrl+K e o botão "Buscar" (XR325); termo só no corpo do POST; destaque com `<mark>` como texto; setas, Enter e Esc; nenhum CPF na janela; sem chave da busca, o atalho não faz nada                                                                     | "busca global: Ctrl+K, setas e Enter …"; "busca: o botão Buscar do Dashboard …"                                                                           |
| RHD46       | feito pelo sino do núcleo; o link dos avisos (`/rh/minha-area#…`) abre a aba certa                                                                                                                                                                             | "Minha Área: abas … voltar e reabrir" (reabrir pelo `#hash`)                                                                                              |
| RHD47–RHD48 | servidor (§14)                                                                                                                                                                                                                                                 | —                                                                                                                                                         |
| RHD49       | feito na web: nenhuma combinação entra em laço; sem item, `/`                                                                                                                                                                                                  | "entrada /rh …"                                                                                                                                           |
| RHD50–RHD51 | feito                                                                                                                                                                                                                                                          | "Minha Área: abas …" (`?aba=`); item marcado                                                                                                              |
| RHD52–RHD54 | lugar nos registros da web (§15.4)                                                                                                                                                                                                                             | —                                                                                                                                                         |
| RHD55–RHD58 | servidor (§14); o e2e só imprime ids e contagens                                                                                                                                                                                                               | —                                                                                                                                                         |

Contraste nos temas claro, escuro e automático (escuro do sistema), nas
sete páginas: `e2e/aparencia-rh-parte-d.spec.ts` (faixa `exclusivos`, mede
cada par texto/fundo do `<main>` contra 4,5:1, ou 3:1 no texto grande).

### 15.3 Comparação com o PHP

As dez telas (Minha Área nas cinco abas e sem vínculo, Solicitações,
Brindes, formulário do brinde, Dashboard) foram fotografadas lado a lado com
o PHP rodando no mesmo banco, a 1280 e a 390 px (`deviceScaleFactor` 1), por
um spec temporário que não ficou no repositório. Textos, ordem, selos e
números batem; as diferenças que sobraram são deliberadas:

- a Minha Área do PHP abre no layout do portal (sem menu lateral, com as
  abas e o cartão da parte c); no app ela fica no shell (XR308, XR326);
- os gráficos do PHP vêm do CDN, bloqueado no ambiente de testes
  ("Gráficos indisponíveis"); no app o chart.js é empacotado (XR316);
- "Em 19d" no PHP e "Em 20d" no app para o mesmo vencimento: o PHP conta
  com horas (PDR309), o app por dias de calendário (XR312);
- a primeira comparação mostrou contagens diferentes no Dashboard (o app
  com o painel guardado no Redis de uma rodada anterior, o PHP com o seu
  cache de arquivo de 5 minutos): a preparação do e2e passou a apagar as
  chaves `rh:painel:*` do prefixo do e2e (`esquecerPainelDoRh`, em
  `e2e/apoio/rhParteD.ts`), porque o SQL da preparação não passa pelo
  `esquecerPainel` (RHD43).

Acertos que a comparação trouxe: o coração do cartão "Elogios recebidos"
com o tamanho do PHP (`font-size: 1.8rem`) e o item do menu marcado nas
telas da parte (d).

### 15.4 O que a junção com a parte (c) acrescenta na web

Feito na junção (§12.2); o que era previsão aqui passou a ser assim:

- `ABAS_DA_WEB` (`minhaArea/abas.tsx`): as abas `comunicados`, `pesquisas`
  e `denuncias` entram no registro (bloco `parte (c)`), com as telas em
  `minhaArea/abasParteC.tsx`; a lista e a ordem vêm da API (`r.abas`), e a
  web só mostra as abas que tem no registro.
- Cartão "Pendências" da aba Início: a API manda `pendenciasDoPortal`
  sempre (comunicados não lidos e pesquisas sem resposta, como o portal do
  PHP).
- `painel/Painel.tsx`: o cartão "Vagas Abertas", o alerta "Denúncias em
  aberto" (só com alguma em aberto), o indicador "Vagas abertas" e as seções
  "Aniversariantes" e "Candidatos por Status" nos lugares marcados
  `parte (c)`.
- Busca: `CHAVES_DA_BUSCA` (agora em `busca/AtalhoDaBusca.tsx`) sai de
  `RH.GRUPOS_BUSCA_RH`, com o grupo "Candidatos" (`recruitment.view`,
  `talent_pool.view`) num bloco `parte (c)`.
- Pacote: tudo isso fica no pedaço `telasParteD-*.js` (carregado por
  `lazy()`). Nos ajustes da revisão o pacote principal ainda crescia com o
  que a (d) deixava nele: `index-*.js` com 2 067 335 bytes contra 2 052 384
  no branch principal (teto do precache 2 097 152; sobravam 29 817 bytes,
  1,42 %). A causa: os esquemas do zod criados no topo de cada arquivo do
  `packages/shared` contam como efeito ao carregar, então o barril do `RH`
  punha os contratos de todas as telas no pacote principal; e um módulo
  importado por ele fica inteiro nele, com o que importa (o
  `AtalhoDaBusca.tsx` importava o `comumParteD.tsx`, que traz os textos e os
  contratos das telas da d; o `EntradaDoRh` usava `destinoDaEntradaRh`, que
  morava no `minhaArea.ts` com os esquemas da Minha Área, dos brindes e das
  solicitações). Na junção: o `vite.config.ts` marca os módulos do
  `packages/shared` como sem efeito ao carregar (só no build da web; o da
  API não muda), `destinoDaEntradaRh` foi para `entrada.ts` (sem esquemas)
  e `CHAVES_DA_BUSCA` para o próprio `AtalhoDaBusca.tsx`. Medido no build da
  junção (27/12/2026): `index-*.js` com **2 041 011 bytes** (11 373 abaixo do
  principal; sobram 56 141 bytes do teto, 2,68 %), "precache 24 entries
  (3440.21 KiB)", o `index-*.js` no `sw.js`; os contratos da d e os da
  agenda, das escalas, das férias, da ficha e da rotina saíram do pacote
  principal para os pedaços que os usam (dois pedaços novos no precache:
  `comumParteD-*.js`, com os textos e contratos que as telas da d e a janela
  da busca dividem, e `ferias-*.js`). Conta para a junção da etapa 8: ela
  parte do principal (2 052 384); o que ela acrescentar ao pacote principal
  conta sobre os 2 041 011 daqui, com 56 141 bytes de folga.

### 15.5 Testes desta etapa

- `e2e/rh-parte-d.spec.ts` (faixa `rh`), com as contas
  `rhFuncionaria` (perfil funcionário com vínculo) e `rhSemVinculo` (perfil
  funcionário mais `dashboard.view`, sem vínculo) em `e2e/apoio/contas.ts`,
  além das da parte (a) e, desde a junção, a `rhSoParteC` (só
  `birthdays.view` e `announcements.view`, para a entrada `/rh`) e a
  `rhPainelComissao` (preset "RH" mais `complaints.view`, para o alerta de
  denúncias do Dashboard no `aparencia-rh-parte-d`); os dados
  fictícios (brindes, pontos, solicitações, vínculo) em
  `e2e/apoio/rhParteD.ts`, chamado pelo `e2e/preparar.ts`. Os gestos são os
  da pessoa: digitar, colar (duas linhas chegam inteiras ao banco), enviar
  arquivo (falso recusado, imagem aceita), confirmar, voltar pelo navegador e
  reabrir pelo endereço; nenhum erro de console nem recusa da CSP (os 422 de
  propósito são permitidos um a um).
- `e2e/aparencia-rh-parte-d.spec.ts` (faixa `exclusivos`, 3 casos: claro,
  escuro e automático). Desde a revisão da junção com a parte (c), cada
  medida prova que o que importa entrou nela (não só o estado vazio) e cada
  tela confere a paleta aplicada (`--portal-esquema`: `escuro` nos modos
  escuro e automático, `claro` no claro), como o `aparencia-juncao`. A
  paleta é esperada por condição antes da medida (`esperarPaleta`: a tela é
  recarregada até a folha da marca trazer a paleta do modo): no
  `webapp-testar` do ensaio, a API guarda a marca por `MARCA_CACHE_MS` (2 s
  no `webapp.env` da produção; 0 no e2e local), e a primeira tela aberta logo
  depois do `theme_mode` gravado no banco vinha com a paleta do caso anterior
  (rodada completa da junção, parte 2: o caso escuro falhou no ensaio com
  "esperado escuro, recebido claro"; com a marca guardada por 5 s numa API de
  fora, o spec antigo falha sempre e o novo passa nos três modos). Os
  dados de cada caso são gravados para o setor da funcionária do portal e
  apagados no fim: um comunicado não lido e fixo ("Novo", "Fixo", "Ler") e
  um lido com anexo; uma pesquisa aberta identificada ("Aguardando
  resposta", "Responder") e uma anônima já respondida ("Respondida em", só
  o dia); o cartão "Pendências" do Início; uma candidata com "Exemplo" no
  nome, numa vaga aberta, que a busca Ctrl+K põe no grupo Candidatos, e as
  setas levam o item ativo até ela (a medida só do item ativo confere o
  nome, o destaque e o "vaga · status" com o fundo de ativo); e uma
  denúncia nova, para o Dashboard da conta `rhPainelComissao` (o preset
  "RH", que deixa as denúncias de fora de propósito, mais
  `complaints.view`), com o alerta "Denúncias em aberto" e as vacinas em
  `col-md-8`.
  **Por que as telas da (d) ficam neste spec e não no `aparencia-juncao`:**
  o `aparencia-juncao` mede as telas que chegaram ao principal antes do
  tema da marca, ou na junção de cada frente, com dados gravados por ele;
  a (d) já nasceu com este spec, nos três modos, e os estados que ele monta
  (a busca aberta com o item ativo levado pelas setas, o brinde inativo, as
  abas com itens da funcionária vinculada, o Dashboard de quem tem
  `complaints.view`) dependem das contas e dos dados da (d)
  (`apoio/rhParteD.ts`). A medida (`apoio/contraste.ts`), os três modos e
  a prova da paleta são os mesmos do `aparencia-juncao`; levar as telas
  para lá duplicaria a abertura desses estados sem ganhar cobertura (o
  mesmo motivo que deixou as páginas sem shell da (c) nos specs próprios).
  O `aparencia-juncao` diz isso no cabeçalho.
- `e2e/rh-funcionarios.spec.ts`: `/app/rh` com `dashboard.view` vai ao
  `/app/rh/painel` (antes, à lista de funcionários).
- Na junção com a parte (c) (§12.2): o caso "Minha Área com a parte (c)"
  (as oito abas na ordem do portal com o preset "funcionario"; o comunicado
  não lido com "Novo" e "Ler" que leva à leitura do portal e tira o "Novo";
  a pesquisa aguardando resposta com "Responder"; a aba Denúncias com os dois
  links do canal; `#denuncias` reabre a aba), o End do teclado indo à aba
  Denúncias, e o Dashboard com os blocos da (c) (vagas, aniversariantes com
  "Ver Todos", candidatos por status; sem `complaints.view`, nada de
  "Denúncias em aberto"). O `aparencia-rh-parte-d` mede também as três abas
  da (c) nos três temas. O `rh-parte-c-revisao1` passou a apagar o rascunho
  que grava: deixado no banco, ele entrava na lista de comunicados que o
  `aparencia-juncao` (RH parte c) mede no tema claro, com o cartão esmaecido
  do rascunho (2,98:1 no selo "Rascunho"). Apagar o rascunho escondia o
  caso; a revisão da junção corrigiu a tela: o cartão do rascunho perdeu a
  opacidade do PHP e ganhou a faixa à esquerda e o selo legível (XR246 e
  PDR234 da parte c, o padrão da XR327), e o `aparencia-juncao` grava um
  rascunho e mede a lista e a leitura dele nos três temas (com o
  `opacity-75` de volta, o caso falha). O `rh-parte-c-revisao1` continua
  apagando o seu, por higiene.
- Rodada da junção (27/12/2026), com os ajustes da revisão: typecheck e
  lint sem erro; `pnpm test` com os diferenciais no PHP 8.4 (3 722 casos da
  API; os 9 que falharam no banco já usado pelo e2e, com os dados do
  `preparar.ts`, passaram no banco recriado pelo `banco-local.php`);
  `pnpm e2e` inteiro, 604 casos, todos passaram (a faixa `rh` tem 94; os de
  contraste da parte d e da junção, nos três temas, entre eles). Ensaio
  pelo `ensaio.sh` (cópia do worktree, banco próprio apagado no fim):
  `subir`, `validar`, `webapp` e `tarefas` saíram com 0; no
  `webapp-testar`, 439 passaram e 15 falharam, todos os esperados até a
  etapa 11: os 7 da Aparência (`brand_themes`), os 6 envios de arquivo do
  RH das partes a, b e c, e os 2 envios desta parte (o comprovante de vacina
  da Minha Área e a imagem do brinde, os dois com 500 por `EACCES` nas
  raízes do RH, §16.3). O roteiro dos testadores
  (`e2e-ambiente/rh-parte-d.roteiro.ts`, com as oito abas no RH-37 e no
  RH-50, que agora volta à aba Vacinas depois de passar pela Denúncias), no
  banco do ambiente de testes recém-zerado contra o build da junção: 16 de
  16 casos; o log da API terminou vazio.
- Rodada completa da junção, parte 2 (27/12/2026, e2e e ensaio sobre
  `8dd6a4d`): `pnpm e2e` inteiro, 606 casos, 605 passaram; o que falhou é da
  parte (c) e já falhava no principal (`f106b89`): o
  `aparencia-rh-parte-c` no modo automático recebe "O canal está recebendo
  muitos envios agora" ao pedir o bilhete, porque a conta `func` da (c) pede
  mais de 12 bilhetes na mesma hora cheia (UTC) somando os specs do canal
  (`RH_CANAL_BILHETES_POR_CONTA`, 12; a cota fica na memória da API, que o
  e2e sobe uma vez). Só aparece quando o e2e inteiro cabe numa hora cheia;
  rodando só os specs que abrem o canal com essa conta, falha igual nos dois
  lados (165 casos no principal, 168 aqui, um falho em cada). Corrigido na
  segunda revisão da junção (abaixo). Pacote: `index-*.js` com 2 041 011 bytes no
  `sw.js` (teto 2 097 152; principal 2 052 384). Roteiro dos testadores da
  parte (d): 16 de 16, log da API vazio. Ensaio pelo `ensaio.sh` (clone do
  HEAD em `/var/tmp`, 0755, apagado no fim): `subir`, `validar`, `webapp` e
  `tarefas` com 0, `smoke --app` com 392 conferências e `smoke --tarefas`
  com 102; no `webapp-testar`, 437 passaram e 16 falharam: os 8 envios de
  arquivo do RH (os 6 das partes a, b e c e os 2 desta parte, todos com 500
  por `EACCES` nas raízes do RH, §16.3) e 8 da Aparência. Destes, o
  `aparencia-rh-parte-d` escuro era a corrida da paleta (corrigida acima);
  os outros 7 são os da Aparência até a etapa 11, mas o `seg1-01` do
  `aparencia-revisao1` e a galeria escura do `aparencia-visual` falharam no
  lugar do `web1-01` e da tela de Aparência (os mesmos arquivos, em série:
  depois de uma falha os seguintes não rodam), pela mesma guarda de 2 s da
  marca (gravam `brand.*` no banco e abrem a página em seguida); numa
  segunda passada do ensaio só com esses arquivos, os dois passaram e
  falharam o `web1-01` e a tela de Aparência, como antes.
- Segunda revisão da junção (27/12/2026):
  - rev6dr-01, a cota do canal no e2e: falha determinística, então
    corrigida, e não só registrada. O env da API no `playwright.config.ts`
    sobe `RH_CANAL_BILHETES_POR_CONTA` para 200, ao lado dos
    `RATE_LIMIT_*` do e2e. O `ensaio-local.sh` faz o mesmo no `webapp.env`
    do ensaio, que o `webapp-testar` usa (`deploy/vps/README.md`, "Tetos
    novos"). A recusa por cota continua provada na integração da API
    (`rh-parte-c-revisao1`, com a cota em 3, e `rh-parte-c-revisao2-canal`).
    Prova com os specs que abrem o canal com a conta `func`
    (`rh-parte-c-canal`, `rh-parte-c-revisao1` e `-revisao2`,
    `rh-parte-c-canal-sw`, `aparencia-rh-parte-c`), mais o
    `aparencia-rh-parte-d`, todos na mesma hora cheia (UTC). O Playwright
    soma a faixa dos exclusivos inteira. Antes, em `8dd6a4d` (08:15–08:28):
    167 passaram e 1 falhou, o `aparencia-rh-parte-c` no modo automático,
    com 429. Depois, com a cota em 200 (10:12–10:26): as três voltas do
    `aparencia-rh-parte-c` passaram. Só falhou o `aparencia-rh-parte-d`
    escuro, pelo defeito de contraste do rev6dr-02 (abaixo). Com as duas
    correções e o build novo (10:30–10:44), 168 de 168, os exclusivos
    inteiros inclusos (`aparencia-juncao` e as referências do
    `aparencia-visual`).
  - rev6dr-02, as abas Férias e Vacinas no contraste: o
    `aparencia-rh-parte-d` mede também as duas abas nos três temas. O
    medirContraste pula o que está oculto, e uma aba não aberta nunca
    entrava na conta. As abas são medidas com dados na ficha da conta do
    portal, apagados no fim de cada volta: férias aprovada e rejeitada com
    "por … em", e uma solicitada; a Hepatite B com o esquema incompleto e
    um comprovante esperando validação; as vacinas pendentes; e o cartão "O
    RH pediu comprovantes", com um pedido aberto (prazo e mensagem) e um
    enviado. Cada prova exige a peça na medida, para que um estado vazio não
    passe por medido. A medida achou um defeito real: no tema escuro, o
    cabeçalho "O RH pediu comprovantes" (com `bg-white` e
    `text-warning-emphasis`) ficava a 1,7:1, porque a regra do
    `.text-warning-emphasis` da camada de contraste pulava todo elemento com
    `bg-*`, e o `.bg-white` é uma superfície, não um selo claro. A regra do
    `portal.css` passou a valer também com `.bg-white`, e a do
    `.text-secondary-emphasis` vai junto. A medida sem pedido de comprovante,
    feita na revisão, não tinha o cartão. Depois da correção, as três
    voltas passaram (na mesma rodada do rev6dr-01). O `index-*.js` continua
    com 2 041 011 bytes (teto 2 097 152), e a folha `index-*.css` tem
    424 303.
  - rev6dr-03, os e-mails do caso dos candidatos no `rh-parte-d-fluxos`
    passaram de `exemplo.test` para `@example.com`, com o mesmo prefixo da
    limpeza. A asserção agora é que nenhum `@example.com` sai no JSON da
    busca. Resultado: 16 de 16.

### 15.6 Pendências desta etapa

- Cancelar um resgate aprovado não é percorrido no e2e (a regra e a
  devolução do ponto e do estoque estão provadas na integração da API,
  `rh-parte-d-fluxos` e `rh-parte-d-corrida`).
- ~~Junção com a parte (c)~~ feita (§12.2, §15.4).
- Roteiro RH-xx reescrito para o app na etapa de integração (§7.7).

## 16. Estado na implantação (etapa 6d — deploy)

Etapa Deploy da parte (d), 26/12/2026. O VPS ficou preparado para a parte
(d) **sem ligar nada em produção**: o executor continua `php`, nenhum timer
novo (a parte d não tem rotina) e o `/app` só existe onde a seção 20 do
`deploy/vps/README.md` foi seguida (subseção "RH no servidor (etapa 6d)").
O que já tinha vindo das etapas API e Web (privilégios por coluna, a regra
dos 10 MB do Nginx, `rewards/` pública só com imagem, a API `NetworkOnly`)
foi conferido e ganhou testes que amarram o servidor ao código; o que faltava
era o smoke-test, as recusas do ensaio, o README e o e2e do service worker.

| Área           | Estado                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Prova                                                                                                                                                                                                                                                    |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Banco          | Sem mudança nesta etapa: `rh_requests`, `rh_rewards` e `rh_reward_redemptions` já estavam em `webapp-privilegios.txt` **por coluna** com a origem `drizzle` (etapa API, §14). Sem `DELETE` de solicitação nem de resgate; sem `UPDATE` do funcionário, do brinde, do custo do resgate nem do autor do brinde. `rh_employee_scores` usa o `INSERT`/`DELETE` que a parte (a) já dava. Nenhuma visão nova; `TABELAS_FORA_DO_NODE` continua só com `brand_themes`        | `usuario-do-banco.test.ts` e `privilegios-webapp.test.ts` (etapa API); `implantacao-rh-parte-d.test.ts` (as três linhas `drizzle`, procuradas pelo checkup, e cada recusa do ensaio de fato fora da lista); ensaio (abaixo)                              |
| Nginx          | Sem mudança: a regra dos 10 MB do RH já tinha `brindes(/[0-9]+)?` e `minha-area/vacinas/comprovante` (etapa API); o resto da parte (d) é JSON, no 1 MB. A busca vai no corpo de um POST (DR309) e o formato `unificar_sem_args` não grava query string: o `?q=` da busca antiga do PHP e o `?aba=` da Minha Área também ficam fora do log                                                                                                                            | `implantacao-rh-parte-d.test.ts` (as três rotas com arquivo casam com a regra e mais nenhuma; a busca só POST e sem querystring no schema; o formato sem `$request_uri`/`$args`/`$query_string`/`$request`, e todo `access_log` com ele ou `off`); smoke |
| Arquivos       | Sem mudança: `rewards/` (`SUBPASTA_BRINDES`) em `RH_PUBLICAS` do `permissoes.sh` e servida pelo `unificar.conf` só com png, jpg, gif e webp. O tipo e o tamanho da imagem são conferidos pela API (`OPCOES_IMAGEM` sobre o `PERFIL_RH`: extensão jpg, jpeg ou png, o MIME real casado com ela e a imagem decodificável; arquivo até 5 MB, pedido até 10 MB); até a etapa 11 a raiz do RH é do PHP e o envio pelo `/app` falha por desenho, como nas partes (a) e (b) | `implantacao-rh-parte-d.test.ts`; smoke com `--raiz` (SVG, HTML, PDF, texto e PHP em `rewards/` negados; imagem servida); integração da API (etapa API)                                                                                                  |
| Service worker | Sem mudança no `vite.config.ts`: só o shell e os estáticos no precache; a API `NetworkOnly` e `no-store`                                                                                                                                                                                                                                                                                                                                                             | e2e novo `rh-parte-d-sw.spec.ts`; smoke (o `/app/sw.js` publicado); `implantacao-rh-parte-d.test.ts` (a regra no `vite.config.ts`)                                                                                                                       |
| Rotina         | Nenhuma: a parte (d) não tem cron no PHP; o painel fica no Redis (`rh:painel:*`, 300 s, DR308). `esperadas_t` e `prazo_da_tarefa` do smoke-test mantidos                                                                                                                                                                                                                                                                                                             | `implantacao-rh-parte-d.test.ts` (as tarefas que o código declara = `esperadas_t`); ensaio, `tarefas`                                                                                                                                                    |
| Smoke-test     | `--app`: as sete telas da parte (d) com o shell (nenhuma página nova sem login); 401 em JSON `no-store` nos sete GETs da API; a busca por POST sem ecoar o termo e o GET sem termo na URL; 413 acima de 10 MB nas três rotas com arquivo, 2 MB chegando ao Node nelas, 413 com 2 MB nas seis rotas JSON; o `/app/sw.js`. `--log-acesso`: o termo da busca fora do log (POST, Minha Área e a busca antiga do PHP). `--raiz`: `rewards/`                               | `bash -n`, `shellcheck -x`; `implantacao-rh-parte-d.test.ts` (toda rota e toda tela da parte d no smoke, tiradas do código); ensaio                                                                                                                      |
| Ensaio         | `conferir_webapp_isolamento`: o usuário de produção não apaga solicitação nem resgate, não troca o funcionário de uma solicitação ou de um resgate, nem o brinde ou o custo de um resgate, nem o autor de um brinde                                                                                                                                                                                                                                                  | ensaio (abaixo)                                                                                                                                                                                                                                          |
| README         | Seção 20: subseção "RH no servidor (etapa 6d)" (banco, arquivos, Nginx, service worker, rotina, smoke, pendências); a tabela do `webapp-testar` e o diagnóstico do envio de arquivo do RH com a parte (d); como repetir só o e2e da parte (d) no ensaio (`ENSAIO_E2E_ARGS`)                                                                                                                                                                                          | —                                                                                                                                                                                                                                                        |

### 16.1 Testes desta etapa

- `apps/api/test/unidade/implantacao-rh-parte-d.test.ts` (13 casos): as
  rotas da parte (d) tiradas do próprio módulo (o `onRoute` do Fastify) e as
  telas tiradas de `rotasParteD.tsx`, cada uma conferida no trecho da parte
  (d) do smoke-test; a regra dos 10 MB pega exatamente as três rotas com
  arquivo; a busca é só POST e sem querystring; o formato do access log e
  cada `access_log`; `rewards/` no Nginx e no `permissoes.sh`; as três
  tabelas `drizzle` no arquivo e no checkup; cada recusa do ensaio fora da
  lista; as tarefas iguais ao `esperadas_t`; a API `NetworkOnly` no
  `vite.config.ts`. Uma rota nova sem smoke, uma tela nova sem shell
  conferido, um access log com query string ou uma recusa do ensaio que o
  arquivo de privilégios passe a permitir fazem o teste falhar.
- `apps/web/e2e/rh-parte-d-sw.spec.ts` (faixa `rh`): como a funcionária com
  vínculo, com o service worker no controle, abre as cinco abas da Minha
  Área, recarrega e reabre pelo `#hash`; o Cache Storage não ganha chave,
  nenhuma chave tem `/api/`, nenhum corpo guardado tem o nome, o CPF (com e
  sem pontuação), o e-mail, o motivo dos pontos nem o elogio; a Minha Área
  veio da API nas duas aberturas e toda resposta da API do RH é `no-store`.
- `pnpm e2e` inteiro (dois trabalhadores): 548 passaram. Numa rodada
  anterior, com a máquina carregada, o `enfermagem-revisao1.spec.ts`
  (web1-02, que trava `enf_procedimentos` e espera o aviso "Gravando a
  importação…" em 5 s) falhou uma vez e deixou 41 testes dependentes sem
  rodar; isolado passou três vezes seguidas e passou na rodada inteira
  seguinte. Não toca nada desta parte.

### 16.2 Ensaio

Por `ensaio.sh` com roteiro próprio (banco `unificar_rh6d_dep`, apagado no
fim; o roteiro roda uma cópia do worktree numa pasta temporária
atravessável, como na parte c): `subir --recriar-banco`, `validar`,
`webapp`, `webapp-testar` com `ENSAIO_E2E_ARGS="--no-deps --project=rh
rh-parte-d --grep-invert=imagem|comprovante"`, `tarefas`, `parar` e `limpar`,
e no fim as chaves do Redis do prefixo da rodada apagadas.

- Terceira rodada (a que vale): o roteiro saiu com 0. `validar` sem erro
  (`nginx -t` com e sem `/app/`, `php-fpm -t`, `systemd-analyze verify` das
  units de produção, exposição 3.2/2.7, shellcheck sem avisos); os 10 testes
  passaram atrás do Nginx (os 9 da parte d sem envio de arquivo e o do
  service worker); smoke `--app` com `--raiz` e `--log-acesso`: 389
  conferências, as da parte (d) todas (telas, 401, busca por POST e GET 404
  sem eco, 413 de 10 MB e de 2 MB, `sw.js`, o termo fora do access log,
  `rewards/` só com imagem); as 7 recusas novas do usuário de produção;
  `tarefas` com 102 conferências (com o executor `php` a `rh-rotina` e as
  outras saem com "executor é o PHP" sem gravar nada; com o `node` rodam
  pelas units, e voltam a não fazer nada no retorno); Redis: 27 chaves do
  prefixo da rodada apagadas, nenhuma sobrou.
- Primeira rodada: o e2e do service worker falhou só na conferência das
  respostas da API (contava as respostas na página; com o service worker no
  controle o pedido à rede é dele e o Chromium o reporta no contexto):
  corrigido para ouvir o contexto e conferido local e no ensaio. A segunda
  rodada saiu com 1 só porque a conferência do sandbox do Chromium do PDF não
  achou documento da Intranet (o e2e filtrado não cria um): a mesma correção
  da parte (c) (pular, com aviso, quando `ENSAIO_E2E_ARGS` está definido e
  não há documento) entrou aqui, idêntica.

### 16.3 Decisões desta etapa

- Nada mudou no Nginx, no `permissoes.sh`, na unit nem no `vite.config.ts`:
  o que a parte (d) pede já estava lá (as etapas API e Web o fizeram). A
  etapa ficou nos testes que amarram o servidor ao código, no smoke-test, nas
  recusas do ensaio e no README.
- O GET de `/app/api/rh/busca` é conferido no smoke como 401 ou 404, sem
  ecoar o termo: a rota não existe (só POST) e o Fastify responde 404 antes
  da sessão; o que importa é o termo não voltar nem ir ao log.
- O e2e do ensaio repete só a parte (d) sem os envios de arquivo
  (`--grep-invert=imagem|comprovante`): as raízes do RH são do PHP até a
  etapa 11, e o Node recebe `EACCES` de propósito.

### 16.4 Pendências desta etapa

- **Etapa 11**: `rewards/` e `vaccines/` passam ao Node no modo "sem PHP"
  do `permissoes.sh` (o envio da imagem do brinde e do comprovante pelo
  `/app`); a negação de tudo o que não é imagem em `/uploads/rh/` continua
  no Nginx sem o PHP.
- **Junção com a parte (c)** (feita): o `publicar.filtro` da parte (c) troca
  `/.git/` por `/.git` (num `git worktree` o `.git` é um arquivo); no ramo
  principal, desde a junção, o filtro já tem `/.git`.
- Confirmar com o dono os padrões DR304, DR305, DR306, DR308 e DR309 (§13).

## 17. Estado na integração (etapa 6d — Integrar)

Etapa Integrar da parte (d), 26/12/2026. Um defeito de carga do app foi
achado nas medições e corrigido com teste de regressão (XRI301, §17.7): com
o cache do painel vazio, cada pedido que chegava junto recalculava o bloco de
vacinas (todos os ativos × todos os registros, na memória), e 40 painéis
frios ao mesmo tempo esgotaram o heap de 512 MB da unit. Fora ele, o código
do app não mudou: as falhas das primeiras execuções do roteiro eram do
próprio roteiro automatizado (§17.3), e as outras medições (§17.6) não
mostraram consulta repetida por linha nem lista sem teto que não fosse a do
PHP. A etapa acrescentou o roteiro da parte (d)
([`roteiro-rh-parte-d.md`](roteiro-rh-parte-d.md) e
`apps/web/e2e-ambiente/rh-parte-d.roteiro.ts`), o teste de medições, o
teste de regressão do painel e esta seção. Nenhum defeito novo do PHP.

### 17.1 Rodada limpa

`node_modules` e `dist` apagados, o banco de testes (`unificar_rh6d_teste`) e
o do e2e (`unificar_rh6d_int`) recriados (`scripts/banco-local.php
--recriar`), `pnpm install --frozen-lockfile --offline`, `typecheck`, `lint`,
`test`, `e2e --workers=2` e `verificar:permkeys`, tudo por `pesado.sh`.
Passaram `install`, `typecheck`, `lint`, `test` (shared 688, db 319,
documentos 82, diagramas 12; API 3 458 passaram e 74 pulados — os testes de
medição, que só rodam com a variável própria, entre eles os 6 desta etapa, e
os que pedem o que esta máquina não tem, como nas etapas anteriores) e
`verificar:permkeys` (8 módulos, 248 permissões, 4 painéis).

No `e2e`, 506 passaram, 1 falhou e 41 não rodaram. A falha foi o diagrama do
Planejamento (`planejamento.spec.ts:439`: depois do Ctrl+Z, a tela mostrava
"Alterações não salvas" em vez de "Salvo (v2)"), a mesma da §32.1 de
[`porte-rh.md`](porte-rh.md); repetido sozinho, passou 5 de 5. Os 41 são as
faixas que o Playwright não começa depois de uma falha
(`playwright.config.ts`); rodaram em seguida, à parte (`--no-deps`,
`chromium-sozinho`, `modulo-desligado` e `exclusivos-marcados`): 41 de 41.
Assim, todo teste do e2e passou em ao menos uma execução, e nenhum teste do
RH falhou.

### 17.2 Rotinas: nenhuma própria; a `rh-rotina` no banco do ambiente de testes

A parte (d) não tem rotina: nenhuma das telas do PHP desta parte (`my`,
`requests`, `rewards`, `dashboard`, `search`, `notifications`) tem cron, e o
cron do RH (`R/module.php`, `'cron'`) só roda aniversários, vencimentos,
vacinas e a limpeza, que não leem nem gravam `rh_requests`, `rh_rewards`,
`rh_reward_redemptions` nem `rh_employee_scores`. O único ponto de contato é
o passo 5 da limpeza do PHP (`FileCache::purgeExpired`), que apaga o cache
vencido do painel em arquivo; no app o painel fica no Redis com validade de
300 s (DR308) e expira sozinho, como já estava na parte (a) (RHA106). Nada a
agendar: o agendador continua com a `unificar-tarefa@rh-rotina.timer` das
partes (a) e (b), sem mudança (§16, "Rotina").

Conferido também que a limpeza de órfãos não toca a pasta da parte (d): a do
PHP varre só `documents/`, `certificates/` e `resumes/`
(`RH_PASTAS_LIMPAS`, `R/cron/cleanup.php`), e a do app as mesmas três
(`PASTAS_DE_ORFAOS`, `packages/shared/src/rh/rotina.ts`); a imagem do brinde
(`rh_rewards.image_path`, na pasta pública `rewards/`) entra nas referências
(`COLUNAS_DE_ARQUIVO_RH`), mas a pasta não é varrida, nos dois.

Mesmo sem rotina própria, o diferencial da `rh-rotina` foi rodado de novo
neste ramo, com o código da parte (d) (a anonimização e o painel mudaram
arquivos comuns): `test/diferencial/rh-rotina-semeado.test.ts` (o da §17.2 e
da §32.2 de [`porte-rh.md`](porte-rh.md)), no banco semeado pelo
`scripts/ambiente-testes.php`, em duas cópias — PHP × Node com as mesmas
linhas pelo id, as mesmas notificações e as mesmas mensagens da
`mail_queue`, e o executor trocado no meio sem nada em dobro. **2 de 2
passaram (15,5 s).**

### 17.3 Roteiro dos testadores no ambiente de testes

[`roteiro-rh-parte-d.md`](roteiro-rh-parte-d.md): os casos de
`docs/roteiro-de-testes/rh.md` que são da Minha Área, das solicitações, dos
brindes e do painel, reescritos para o app com os mesmos códigos — RH-01,
RH-02, RH-25 (o passo da Minha Área), RH-30, RH-37 a RH-40, RH-42, RH-43,
RH-49 (o cartão de quem não tem o painel) e RH-50 — e quatro casos novos da
migração: RH-70 (o ciclo do brinde: cadastrar, lançar pontos, trocar,
aprovar e entregar), RH-71 (brinde sem saldo desligado; o último do estoque
some do catálogo quando reservado), RH-72 (a busca Ctrl+K sem CPF na janela e
sem o termo no endereço) e RH-73 (quem não tem vínculo vê o aviso na Minha
Área, sem laço). Os casos que mudam de propósito estão marcados com ◆.

Executado passo a passo por `apps/web/e2e-ambiente/rh-parte-d.roteiro.ts`
(configuração `playwright.ambiente.config.ts`, só por HTTP, sem ler o banco),
contra o build na porta da etapa, no banco do ambiente de testes recém-zerado
(`php scripts/ambiente-testes.php <banco> --recriar`):

    AMBIENTE_URL=http://127.0.0.1:<porta> \
      npx playwright test -c playwright.ambiente.config.ts rh-parte-d

Resultado: **16 de 16 casos passaram** (55 s). O log da API terminou vazio
(nível `warn`).

Falhas das primeiras execuções, todas do roteiro automatizado (nenhuma do
app): a aba dos pontos na ficha chama-se "Pontuação", não "Pontos"; o aviso
do resgate é "Resgate aprovada." e "Resgate cancelada." (o texto do PHP,
mantido); e o Ctrl+K do RH-72 era apertado antes de a tela do Dashboard
terminar de carregar (o atalho é registrado pela tela). O texto do RH-73
foi corrigido no roteiro: o PHP sem vínculo não entra em laço — leva ao
Dashboard (quem tem `dashboard.view`) ou ao início com o aviso; o app mostra
o aviso na própria Minha Área (XR307).

### 17.4 Endereços antigos (tradutor)

Os padrões da parte (d) (§3.3) estão em
`apps/api/src/modulos/rh/enderecosAntigosParteD.ts` desde a etapa API e não
mudaram: Minha Área com `tab=` (inclusive as abas da parte c), solicitações
com `status` e `type`, brindes com `status`, criação e edição, o Dashboard,
a busca (o termo `q` descartado) e as notificações (à tela geral do núcleo,
sem marcar nada). Testes: `test/diferencial/rh-parte-d-tradutor.test.ts` e
os casos da parte (d) em `test/diferencial/rh-tradutor.test.ts`, que rodaram
na rodada limpa (§17.1); e, ponta a ponta, o RH-40 do roteiro: os avisos
que o app grava com os endereços antigos do PHP
(`index.php?m=rh&page=requests&status=pendente` para o RH,
`index.php?m=rh&page=my#solicitacoes` para o funcionário) abrem, pelo sino,
a lista das pendentes e a aba Solicitações da Minha Área.

### 17.5 Colunas lidas e gravadas

A §8 foi conferida contra o código no fim desta etapa e contra
`deploy/vps/mariadb/webapp-privilegios.txt` (as linhas `drizzle` de
`rh_requests`, `rh_rewards` e `rh_reward_redemptions`): nada mudou. A
correção XRI301 não toca consulta nenhuma (só o cache do painel no processo).
A prova continua nos testes que rodaram na rodada limpa: o
`usuario-do-banco.test.ts` percorre as rotas da parte (d) com o usuário
restrito do banco, o `privilegios-webapp.test.ts` confere cada coluna do
Drizzle contra o arquivo e o `implantacao-rh-parte-d.test.ts` (§16.1) amarra
as três linhas ao checkup e às recusas do ensaio.

### 17.6 Medições

`test/integracao/rh-medicoes-parte-d.test.ts` (só com `MEDIR_RH=1`), numa
cópia do banco de testes apagada no fim, com dados fictícios: 10 000
funcionários em 40 setores e 120 cargos (90% ativos), 20 000 vencimentos,
66 060 registros de vacina, 6 000 compromissos em ±30 dias (294 hoje), 50 500
solicitações ao RH (15 125 pendentes), 201 brindes, 30 300 resgates, 102 000
lançamentos de pontos, 20 500 elogios e 3 000 notificações não lidas do RH.
Um funcionário "pesado", vinculado a quem mede, tem 2 010 lançamentos, 502
elogios, 505 solicitações, 303 resgates, 100 férias e 60 registros de vacina.
App: `inject` no mesmo processo, tempo, consultas por pedido, pico de heap de
um pedido e tamanho da resposta; PHP: `php -S` com os limites da produção
(256 MB, 120 s), tempo e pico do próprio pedido.

    MEDIR_RH=1 MEDIR_RH_SAIDA=<arquivo> DB_NAME=<banco de testes> \
      [RH_PHP_PORTA=<porta>] [MEDIR_RH_PAINEIS_JUNTOS=40] \
      npx vitest run test/integracao/rh-medicoes-parte-d.test.ts

| Medição                                     | App (p50 / p95) | Consultas | Pico (heap) | Resposta | PHP (p50) | PHP pico | PHP resposta |
| ------------------------------------------- | --------------- | --------- | ----------- | -------- | --------- | -------- | ------------ |
| Painel frio (sem cache; 11 blocos)          | 606 / 683 ms    | 24        | 42 MB       | 30 KB    | 1 180 ms  | 117 MB   | 214 KB       |
| Painel quente (do cache)                    | 4,5 / 7 ms      | 4         | 0,6 MB      | 30 KB    | 10 ms     | 1,3 MB   | 214 KB       |
| Minha Área do pesado (5 abas, ~3 600 itens) | 48 / 69 ms      | 16        | 6,6 MB      | 462 KB   | 148 ms    | 3,4 MB   | 2,4 MB       |
| Solicitações, todas (teto de 200 de 50 500) | 128 / 154 ms    | 3         | 1,2 MB      | 63 KB    | 141 ms    | 1,5 MB   | 346 KB       |
| Solicitações, pendentes                     | 83 / 109 ms     | 3         | 1,2 MB      | 63 KB    | 104 ms    | 1,5 MB   | 346 KB       |
| Solicitações, férias                        | 67 / 122 ms     | 3         | 1,2 MB      | 62 KB    | —         | —        | —            |
| Brindes, gestão (teto de 300 resgates; 201) | 146 / 237 ms    | 4         | 1,5 MB      | 104 KB   | 187 ms    | 2,7 MB   | 939 KB       |
| Brindes, pendentes                          | 80 / 149 ms     | 4         | 1,5 MB      | 104 KB   | —         | —        | —            |
| Busca por nome (3 achados)                  | 76 / 89 ms      | 5         | 0,5 MB      | 0,5 KB   | 79 ms     | 0,5 MB   | 0,6 KB       |
| Busca por CPF exato (1 achado)              | 71 / 80 ms      | 5         | 0,5 MB      | 0,2 KB   | 95 ms     | 0,5 MB   | 0,2 KB       |
| Busca que casa com todos (15, 5 por grupo)  | 6 / 7 ms        | 5         | 0,5 MB      | 1,9 KB   | 4 ms      | 0,5 MB   | 2,3 KB       |
| Busca que não casa com nenhum               | 55 / 79 ms      | 5         | 0,5 MB      | 0 KB     | 68 ms     | 0,5 MB   | 0 KB         |
| Resgate, 30 seguidos do pesado              | 11 / 18 ms      | 21        | —           | —        | —         | —        | —            |

A tabela traz a última das seis execuções, já com o `--max-old-space-size=512`
da unit (`NODE_OPTIONS`). Os tempos variaram entre as execuções (máquina
compartilhada com outras frentes): o painel frio do app de 520 a 730 ms e o do
PHP de 940 a 1 210 ms; a Minha Área do app de 41 a 54 ms e a do PHP de 77 a
171 ms; as listas e a busca, 20% a 30% para cima ou para baixo.

- **Painel frio com pedidos ao mesmo tempo** (XRI301, §17.7), sob o
  `--max-old-space-size=512` da unit (`NODE_OPTIONS` no teste):

  | Pedidos juntos, cache vazio | Antes da correção                                          | Depois                                                        |
  | --------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------- |
  | 20                          | 10,2 s, 486 consultas, heap +387 MB (sem teto: +555 MB)    | 0,9 s, 106 consultas, heap +45 MB                             |
  | 40                          | o processo caiu: "JavaScript heap out of memory" (SIGABRT) | 0,7 s, 186 consultas, heap +44 MB (127 MB no pico, de 512 MB) |

  Cada painel frio custa 24 consultas e cerca de 42 MB de heap, quase tudo
  no bloco de vacinas (a avaliação de todos os ativos com todos os
  registros, como o `Vaccine::alertCounts` do PHP, PDR310). Antes, cada
  pedido que chegava com o cache vazio fazia esse cálculo de novo; agora o
  primeiro calcula e os outros esperam o mesmo resultado. No PHP cada pedido
  é um processo do FPM com o seu `memory_limit` (117 MB por painel frio, a
  139 MB do limite): os pedidos juntos ocupam processos do pool, mas não
  derrubam os outros pedidos.

- **Minha Área sem teto** (como o PHP, decisão desta etapa): as listas da
  Minha Área (histórico de pontos, elogios, férias, solicitações e resgates
  do funcionário) vêm inteiras, como no PHP. Com 2 000 lançamentos e 500 de
  cada lista no mesmo funcionário — muito acima do porte real — a resposta
  teve 462 KB e o pedido 6,6 MB de heap, em cerca de 50 ms; o PHP montou
  2,4 MB de HTML. Cresce em linha com o histórico de uma pessoa só; não pede teto.
- **Consultas por pedido** são fixas em todas as telas, com milhares de
  linhas: 3 nas solicitações, 4 nos brindes (os resgates por brinde em
  subconsultas da mesma consulta), 5 na busca, 16 na Minha Área, 24 no
  painel frio e 21 no resgate (a transação com as travas do funcionário e do
  brinde, DR306) — nenhuma consulta por linha.
- **Rajada de resgates**: 50 pessoas diferentes trocando o mesmo brinde de
  estoque 20 ao mesmo tempo — 282 ms no total, 20 aceitos e 30 recusados com
  409, 20 resgates pendentes no brinde e nenhum saldo negativo nos 10 000
  funcionários (XR301), com 13,8 MB de heap.
- As listas de solicitações e de brindes têm o teto do PHP (200 e 300) e
  respondem no mesmo tempo que ele; as respostas do app com lista são de 5 a
  9 vezes menores que as páginas do PHP (o painel, 30 KB contra 214 KB; a
  Minha Área, 462 KB contra 2,4 MB).

### 17.7 Achados e correções desta etapa

- **XRI301 — painel frio recalculado por pedido.** `doCache`
  (`apps/api/src/modulos/rh/painel.ts`) lia o Redis e, sem valor, calculava
  e gravava; os pedidos que chegavam juntos com o cache vazio (de manhã, ou
  logo depois de uma gravação que esquece o painel) calculavam cada um o
  bloco de vacinas inteiro. Com 10 000 funcionários, 20 painéis frios ao
  mesmo tempo levaram 10,2 s e 486 consultas, e 40 derrubaram o processo
  (§17.6) — e no Node um processo atende todos os módulos. Agora o cálculo
  em andamento fica num mapa do processo, por chave do cache
  (`calculosDoPainel`, `apps/api/src/modulos/rh/comum.ts`, no bloco da
  parte d): quem chega enquanto ele corre espera o mesmo resultado. Uma
  gravação no meio (`esquecerPainel`) avança uma geração e solta os cálculos
  em andamento: o cálculo velho não grava o cache nem é servido a quem chega
  depois, e o próximo pedido calcula de novo (o mesmo que o PHP, que apaga o
  arquivo do cache na gravação). Com Redis fora, cada processo continua
  calculando, como antes. Teste: `test/integracao/rh-parte-d-painel-cache.test.ts`
  (3 casos) — 10 pedidos frios juntos calculam o bloco de vacinas uma vez só
  e recebem o mesmo valor; o mesmo para o valor comum; e uma gravação no
  meio do cálculo faz o pedido seguinte calcular de novo, com o valor novo
  no cache e não o velho. Com o código anterior os três falham ("expected
  10 to be 1" nos dois primeiros; o valor velho no cache no terceiro).
- **Roteiro (§17.3): nenhum defeito do app.** As falhas do roteiro
  automatizado foram corrigidas nele, e o texto do RH-73 no
  [`roteiro-rh-parte-d.md`](roteiro-rh-parte-d.md) passou a descrever o que
  o PHP faz de fato.
- **Teste de medições:** a primeira execução semeou resgates pendentes
  maiores que os pontos de parte dos funcionários (246 saldos negativos de
  saída, um artefato do semeio, não do resgate); o semeio passou a usar
  resgates de 1 a 5 pontos e a rajada passou a conferir os saldos de todos.

Nenhum defeito novo do PHP: o painel frio do PHP também recalcula por pedido
(o `FileCache` não segura os pedidos que chegam juntos), mas cada pedido é um
processo com o seu `memory_limit`, e o custo do bloco de vacinas para todo
usuário já está no PDR310.

### 17.8 Resultado final e estado dos requisitos

- **Rodada limpa** (§17.1): `install`, `typecheck`, `lint`, `test` e
  `verificar:permkeys` verdes. No `e2e`, uma falha fora do RH (o diagrama do
  Planejamento, que passou sozinho) e as 41 faixas que ela impediu passaram
  rodando à parte. Nenhum teste do RH falhou.
- **Rotinas** (§17.2): a parte (d) não tem; o diferencial da `rh-rotina` no
  banco semeado pelo `scripts/ambiente-testes.php` passou (2 de 2), com as
  mesmas linhas, notificações e mensagens da fila que o cron do PHP e nada em
  dobro com o executor trocado no meio.
- **Roteiro** (§17.3): 16 de 16 casos no banco do ambiente de testes
  recém-zerado, contra o build.
- **Medições** (§17.6): com 10 000 funcionários, nenhuma tela faz consulta
  por linha; as listas de solicitações e de brindes têm o teto do PHP; a
  Minha Área vem inteira, como no PHP, e continua pequena com um histórico
  muito acima do real. O app foi mais rápido no painel frio (cerca de metade
  do tempo) e na Minha Área (um terço), e ficou próximo nas listas e na
  busca; usou menos memória no painel, nas solicitações e nos brindes, e mais
  na Minha Área (6,6 contra 3,4 MB, porque monta as cinco abas num JSON só),
  com respostas de 5 a 9 vezes menores.
- **Correção** (§17.7): a XRI301, com teste de regressão que falha no código
  anterior; 40 painéis frios ao mesmo tempo, que derrubavam o processo sob o
  teto de 512 MB, passaram a levar 0,7 s com 44 MB de heap.

Estado dos requisitos: **RHD1–RHD58 implementados** como em §14 (servidor),
§15 (web) e §16 (publicação), cobertos pelos testes de §14.1, §15.5 e §16.1,
pelo roteiro (§17.3) e pelas medições (§17.6). Nesta etapa mudaram só o
RHD38 e o RHD43 (o cache do painel e a sua invalidação, DR308): um cálculo
por chave no processo com o cache vazio, e o cálculo que uma gravação tornou
velho não vai ao cache nem é servido depois dela (XRI301); o valor, a
validade de 300 s e as gravações que esquecem o painel são os mesmos. Os
demais não mudaram. Os defeitos do PHP desta parte são os da §6
(PDR301–PDR314), registrados sem correção no PHP (decisão de 24/12/2026).

### 17.9 Pendências

- **Junção com a parte (c)** (§12.2, §15.4), feita: as abas Comunicados,
  Pesquisas e Denúncias da Minha Área, os blocos da (c) no painel e o grupo
  de candidatos da busca; o fim do [`roteiro-rh.md`](roteiro-rh.md) ("Casos
  do roteiro do portal que estão nas partes (c) e (d)") aponta para o
  [`roteiro-rh-parte-d.md`](roteiro-rh-parte-d.md), e o roteiro da parte (d)
  tem o link para o da parte (c), com as abas novas no RH-37 e no RH-50 do
  `e2e-ambiente/rh-parte-d.roteiro.ts`.
- Confirmar com o dono os padrões DR304, DR305, DR306, DR308 e DR309 (§13);
  o DR308 (cache de 300 s) continua igual com a XRI301.
- **Etapa 11**: `rewards/` passa ao Node no modo "sem PHP" (§16.4).

## 18. Revisão, rodada 1

Os achados confirmados pela verificação da rodada 1 (segurança, carga e
web), cada um com um teste de regressão que falhou no código anterior (o
defeito foi reposto para conferir e a correção voltou) e passa depois.
Mexeu no **núcleo**: `apps/api/src/nucleo/cacheDaApi.ts` (novo) e o gancho
`semCacheNaApi` de `apps/api/src/servidor.ts`, para uma rota da API poder
declarar o seu `Cache-Control` (o padrão continua `no-store`), e o menu
lateral de `apps/web/src/componentes/Shell.tsx` (item ativo com
`aria-current` também nas subtelas, achado na rodada final). E no apoio
dos e2e: `apps/web/e2e/apoio/contraste.ts` passou a compor a opacidade dos
ancestrais (vale para todos os specs de aparência).

### 18.1 Achados, correções e testes

| Id        | O que mudou                                                                                                                                                                                                                                                                                                                                                           | Teste (falhou antes, passa depois)                                                                                                                                                                                               |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-01   | `brindes.ts`: `GET /brindes/:id`, `POST /brindes`, `PUT /brindes/:id`, `DELETE /brindes/:id` e `POST /brindes/resgates/:id/resposta` exigem `rewards.view` e a chave da ação juntas (a porta da página do PHP, §3.1).                                                                                                                                                 | `rh-parte-d.test.ts`: a matriz de rotas com `['rewards.view', <ação>]`, "seg1-01: as ações dos brindes exigem a porta rewards.view" e "seg1-01: rewards.view negado na conta, com rewards.respond pelo grupo" (403 nas cinco).   |
| seg1-02   | `anonimizacaoParteD.ts`: saem os avisos que apontam para a ficha da pessoa (com ou sem `#…`, como o "{nome} enviou o comprovante." com `#tabVacinas`) e para os vencimentos dela (DR322).                                                                                                                                                                             | `rh-parte-d.test.ts`, "seg1-02": comprovante enviado pela Minha Área; depois de anonimizar, nenhum aviso com o nome nem com o link da ficha.                                                                                     |
| seg1-03   | Os avisos de "Nova solicitação" e de resgate são achados pelo assunto gravado, pelo nome do brinde ou por um dos nomes que a pessoa já teve (histórico da ficha), pelos pontos e pelo horário; a limpeza da parte (d) roda antes das outras em `anonimizacao.ts` (DR322).                                                                                             | `rh-parte-d.test.ts`, "seg1-03": a pessoa trocou de nome e o brinde também, depois dos avisos; anonimizar apaga os avisos com o nome antigo e o assunto.                                                                         |
| seg1-04   | Saiu o DELETE pelo nome atual: um homônimo não perde aviso (DR322).                                                                                                                                                                                                                                                                                                   | `rh-parte-d.test.ts`, "seg1-04": dois funcionários com o mesmo nome; anonimizar um deixa os avisos do outro.                                                                                                                     |
| carga1-01 | `painel.ts`: o bloco das vacinas entra nas vagas das leituras pesadas (DR139); lotado, 503 com `Retry-After: 10`. `comum.ts`/`painel.ts`: esquecer o painel só muda a geração; quem chega com um cálculo velho rodando espera ele acabar e abre um só, novo (DR323).                                                                                                  | `rh-parte-d-painel-cache.test.ts` (gravações intercaladas nunca abrem dois cálculos; o bloco das vacinas recusa sem calcular com as vagas cheias; um cálculo novo depois do velho) e `rh-parte-d.test.ts` (503 e `Retry-After`). |
| carga1-02 | Núcleo: `cacheProprioNaApi`; `brindes.ts`: a imagem do brinde sai com `private, no-cache`, `ETag` (tamanho e data do arquivo) e `Last-Modified`, e responde 304 sem corpo a `If-None-Match` (também `W/` e `*`) ou `If-Modified-Since` (XR319). A foto da Minha Área e o resto da API continuam `no-store`.                                                           | `rh-parte-d.test.ts`, "a imagem sai com validadores (carga1-02)"; `rh-parte-d-sw.spec.ts` confere o cabeçalho da imagem e o `no-store` do resto.                                                                                 |
| web1-01   | `JanelaDeBusca.tsx`: a janela vai num portal no `<body>` (dentro de um `.rh-modulo`), a raiz do app fica `inert` enquanto ela está aberta, o Tab só conta o que tem `tabIndex >= 0` (os resultados andam pelas setas), o foco que escapar volta ao campo e o Esc fecha de onde estiver o foco.                                                                        | `rh-parte-d.spec.ts`, "busca global": com resultados na tela, Tab e Shift+Tab ficam no campo, `#raiz` inerte e a janela fora dele; o Esc fecha e devolve o foco.                                                                 |
| web1-02   | `MinhaArea.tsx`: a aba já aberta continua montada (escondida), um painel por aba, como os painéis do PHP; o texto digitado não se perde ao olhar outra aba.                                                                                                                                                                                                           | `rh-parte-d.spec.ts`, "Minha Área: o que foi digitado num formulário continua lá depois de olhar outra aba".                                                                                                                     |
| web1-03   | `Solicitacoes.tsx`: o 409 (outra aba ou outra pessoa já respondeu) vai para um aviso acima da lista, com a mensagem, o nome e o texto digitado, até ser fechado (a linha sai da lista na recarga).                                                                                                                                                                    | `rh-parte-d.spec.ts`, "Solicitações: a resposta recusada porque outra aba já respondeu…".                                                                                                                                        |
| web1-04   | `rh-parte-d.css`: o item ativo da busca usa a cor pela luminância da primária (a mesma regra `@supports` da aba ativa da Minha Área) e o subtítulo dele perdeu a opacidade de 0,85.                                                                                                                                                                                   | `aparencia-rh-parte-d.spec.ts`: a busca aberta, com resultados e o item ativo, medida nos três temas (antes: 3,92:1 e 3,21:1 no escuro).                                                                                         |
| web1-05   | `JanelaDeBusca.tsx`: uma região `role="status"` sempre montada diz "Digite ao menos 2 caracteres para buscar.", "Buscando…", "N resultados" (só para o leitor de tela) ou "Nenhum resultado encontrado.".                                                                                                                                                             | `rh-parte-d.spec.ts`, "busca global": o status antes de digitar e "N resultados" com a lista na tela.                                                                                                                            |
| web1-06   | `rh-parte-d.css`: o brinde inativo sem opacidade, com uma faixa à esquerda e o selo (XR327, PDR316). `e2e/apoio/contraste.ts`: a medida compõe a opacidade dos ancestrais (antes passava um texto a 4:1).                                                                                                                                                             | `aparencia-rh-parte-d.spec.ts` (catálogo com um brinde inativo): com a regra antiga e a medida nova, falha (4:1, 2,91:1, 2,29:1); com a regra antiga e a medida antiga, passava.                                                 |
| web1-07   | `Painel.tsx`: o ícone do cartão "Ativos" usa o contorno `.bg-primary-bg-opacity-10` de `estilos/telas.css` (PDR315).                                                                                                                                                                                                                                                  | `rh-parte-d.spec.ts`, "Dashboard": contraste do ícone sobre o fundo ≥ 3:1 (antes 1:1).                                                                                                                                           |
| rodada-01 | Núcleo, `Shell.tsx`: com a chave do item ativo (o `active` do PHP), o item do menu lateral leva `aria-current="page"` também numa subtela (o formulário e a edição do brinde); antes só a cor de ativo ia, porque o `NavLink` só põe `aria-current` quando o caminho bate por inteiro. Achado na rodada final: o e2e passava por conferir a tela antes de ela trocar. | `rh-parte-d.spec.ts`, "Brindes: cadastrar…": espera o título "Novo Brinde" e confere o item atual (e de novo na edição); com o `Shell.tsx` anterior, falha ("element(s) not found").                                             |
| rodada-02 | `e2e/apoio/rhParteD.ts`: a funcionária do e2e passou ao CPF 000.000.041-89; o 000.000.010-82 caía na faixa que o `rh-revisao1` (carga1-01) semeia aos milhares, e o `pnpm test` depois do e2e no mesmo banco parava em chave duplicada.                                                                                                                               | `rh-revisao1.test.ts` no banco deixado pelo e2e: antes, `Duplicate entry` no CPF; depois, 15 de 15.                                                                                                                              |

### 18.2 Estado final dos requisitos afetados

- **RHD7–RHD21 (Minha Área)**: implementados; as abas já abertas ficam
  montadas, como os painéis do PHP (web1-02).
- **RHD22–RHD28 (Solicitações)**: implementados; a recusa 409 fica num aviso
  com o texto digitado (web1-03).
- **RHD29–RHD37 (Brindes)**: implementados; as ações com a porta
  `rewards.view` (seg1-01), a imagem com validadores (XR319), o inativo sem
  opacidade (XR327); o formulário e a edição marcam "Brindes" no menu, com
  `aria-current` (rodada-01).
- **RHD38–RHD43 (Painel)**: implementados; o bloco das vacinas nas vagas
  (lotado: 503 nesta rodada, revisto na §19 — só o bloco vem indisponível)
  e um cálculo por chave também com gravações intercaladas (DR323); o ícone
  do cartão "Ativos" visível (PDR315).
- **RHD44–RHD45 (Busca)**: implementados; foco preso na janela, Esc de
  qualquer lugar, região de status, contraste do item ativo (web1-01,
  web1-04, web1-05).
- **RHD47 (anonimização)**: implementado com o DR322 revisto (avisos pela
  identidade, nenhum homônimo atingido).
- Os demais requisitos não mudaram.

### 18.3 Decisões e divergências desta rodada

DR322 reescrito e DR323 novo (§4); XR319 revisto e XR327 novo (§5). A
mudança no núcleo (`cacheDaApi.ts`) não muda nenhuma outra rota: só quem
chama `cacheProprioNaApi` sai do `no-store`. A do `Shell.tsx` vale para todo
módulo cujo item ativo vem da chave (`chaveAtiva`: Manutenção, Enfermagem,
Documentos, Administração, RH): nas subtelas o item ganha o `aria-current`
que já tinha a cor; onde o caminho bate por inteiro nada muda.

### 18.4 Defeitos do PHP achados

Os revisores não relataram defeito novo do PHP. Nesta rodada ficaram
registrados, sem correção no PHP (decisão de 24/12/2026), o PDR315 (ícone
do cartão "Ativos" invisível) e o PDR316 (brinde inativo com texto abaixo
de 4,5:1), ambos de gravidade baixa; nenhum é urgente de segurança, LGPD ou
perda de dado.

### 18.5 Verificações

Rodada final, tudo por `pesado.sh`, com o banco de testes recriado
(`scripts/banco-local.php --recriar`) antes do `test` e de novo antes do
`e2e` (o nome do banco tem o segmento `teste`, que o `medir-documentos`
exige): `typecheck` 0, `lint` 0, `verificar:permkeys` 0 (8 módulos, 248
permissões, 4 painéis), `build` 0; `test` 0 (shared 688, db 319, documentos
82, diagramas 12; API: 224 arquivos passaram e 13 pulados, 3 466 testes
passaram e 74 pulados — os de medição e os que pedem o que esta máquina não
tem, como na §17.1); `e2e --workers=2` 0 (550 passaram, nenhum falhou nem
deixou de rodar); `php tests/caracterizacao/verificar.php` 0 (7 alvos
idênticos ao golden, 346 divergências aprovadas em `excecoes.json`).
`deploy/vps` não mudou nesta rodada.

A primeira rodada, num banco já usado por execuções anteriores do e2e, teve
falhas que vieram do banco e não do código: o `medir-documentos` recusa um
nome de banco sem o segmento de teste; `admin-calculos`,
`aparencia-gravacao` e `enfermagem-fluxos` partem de um banco limpo
(contagens e checksums); todos passaram no banco recriado. As duas que eram
do código viraram a rodada-01 e a rodada-02 (§18.1), e o teste da
superfície (`porte-rh-superficie.test.ts`) pediu " + " na coluna da porta
das rotas que exigem as duas chaves (§3.1).

## 19. Revisão: correção das correções

Uma verificação independente das correções da rodada 1 achou uma que ficou
larga demais (seg1-04) e uma regressão (carga1-vc-01). Cada correção tem um
teste que falhou no código da rodada 1 e passa depois; para os testes da
API, cada parte da correção foi reposta, uma de cada vez, e o teste voltou a
falhar (mutantes abaixo). Não mexeu no núcleo.

### 19.1 Achados, correções e testes

| Id           | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Teste (falhou antes, passa depois)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-04      | `anonimizacaoParteD.ts`: os critérios dos avisos aos responsáveis ficaram presos à pessoa (DR322). "Nova solicitação": além do título com o assunto, do link e da janela, a mensagem tem de ser `{nome} abriu uma solicitação.` com um dos nomes da pessoa (o atual e os do histórico, como está e sem os espaços das pontas), comparada com `BINARY` (a collation `utf8mb4_unicode_ci` igualaria "Fictício" e "Ficticio"). Resgate: saiu o critério que olhava só o nome atual do brinde (de qualquer pessoa); ficam o começo `{nome} solicitou o brinde "` com um dos nomes, o fim `" por N pontos.` e a janela, também com `BINARY`.                                                                                                                    | `rh-parte-d.test.ts`, "seg1-04 (correção das correções)": X, Y (outro nome) e Z (o nome de X com acento) abrem a mesma solicitação e resgatam o mesmo brinde pelos mesmos pontos, segundos um depois do outro; anonimizar X zera os avisos de X e deixa os de Y e Z (4 de solicitação e 6 de resgate cada) e as linhas deles nas listas. No código da rodada 1: os avisos de Y iam de 4/6 a 0/0. Mutantes: a mensagem de volta ao `LIKE '%abriu uma solicitação.'` (solicitação de Y 4 → 0); o critério só do brinde de volta (resgate de Y 6 → 0); sem o `BINARY` (os de Z 4/6 → 0/0).                                                                                                                                                                                                                    |
| carga1-vc-01 | `painel.ts`: `montarPainel` trata `LeituraPesadaRhLotada` no bloco (`ouIndisponivel`): o bloco com chave própria que não conseguiu vaga vem `null`, fora do cache (a recusa sobe antes do `redis.set` do `doCache`, e quem esperava o mesmo cálculo recebe `null` também); o `GET /painel` não responde mais 503. Outro erro do bloco segue como antes. `shared/rh/painel.ts`: `vacinas` passa a aceitar `null` ("indisponível agora"; ausente continua "sem a chave"). `Painel.tsx`: com `null`, o cartão "Vacinas dos funcionários" diz "Contagem indisponível agora: muitas consultas pesadas ao mesmo tempo." (`role="status"`), mantém os comprovantes para validar e oferece "Tentar de novo" (recarrega o painel), sem link para a tela de vacinas. | `rh-parte-d.test.ts`, "carga1-vc-01": vagas e fila ocupadas → 200, `vacinas: null`, os demais blocos inteiros, nada em `rh:painel:vacinas:{dia}`, sem `vaccines.view` o bloco não aparece; com vaga de novo, a contagem volta e vai ao cache (antes: 503). `rh-parte-d-painel-cache.test.ts`, "carga1-vc-01": 5 painéis frios ao mesmo tempo sem vaga recebem `vacinas: null` e os outros blocos, nada no cache, e o próximo com vaga calcula uma vez e guarda (antes: a recusa subia); outro erro não vira "indisponível". `rh-parte-d.spec.ts`, "carga1-vc-01": com a resposta do painel trazendo `vacinas: null`, a tela mostra os cartões, os vencimentos e o cartão indisponível, e "Tentar de novo" traz a contagem (com o `Painel.tsx` da rodada 1, o cartão não aparecia: "element(s) not found"). |

### 19.2 Estado final dos requisitos afetados

- **RHD38–RHD43 (Painel)**: implementados; sem vaga das leituras pesadas,
  só o bloco das vacinas fica indisponível e o painel abre (DR323, XR328).
- **RHD47 (anonimização)**: implementado com o DR322 revisto (todo critério
  preso à pessoa; outra pessoa com o mesmo assunto ou o mesmo brinde na
  janela, de outro nome ou do mesmo nome com outra grafia, não perde aviso;
  o homônimo exato na mesma janela é o caso que fica de fora, no DR322).
- Os demais requisitos não mudaram.

### 19.3 Decisões e divergências desta rodada

DR322 e DR323 revistos (§4); XR328 novo (§5). O que fica de fora do DR322
(o homônimo exato com o mesmo assunto ou os mesmos pontos na mesma janela)
está registrado no próprio DR322 e no comentário de `anonimizacaoParteD.ts`.

### 19.4 Defeitos do PHP achados

Nenhum novo nesta rodada.

### 19.5 Verificações

Rodada final, tudo por `pesado.sh`, num banco de testes com o segmento
`teste` (o `medir-documentos` exige), recriado (`scripts/banco-local.php
--recriar`) antes do `test` e antes de cada `e2e`: `typecheck` 0, `lint` 0,
`verificar:permkeys` 0 (8 módulos, 248 permissões, 4 painéis), `build` 0;
`php tests/caracterizacao/verificar.php` 0 (7 alvos idênticos ao golden, 346
divergências aprovadas em `excecoes.json`). `deploy/vps` não mudou.

- `test`: shared 688, db 319, documentos 82 e diagramas 12 passaram; na
  API, 223 arquivos passaram e 13 foram pulados, 3 468 testes passaram, 74
  foram pulados (os de medição e os que pedem o que esta máquina não tem,
  como na §17.1) e 1 falhou: `admin-calculos.test.ts`, "as últimas
  migrações desmarcadas". A soma de `permission_grants` sai diferente entre
  o `migrate.php` e o `migracoes` quando os dois lados rodam a
  `021_rh_denuncias_vacinas.sql` em segundos diferentes: ela insere
  permissões sem `granted_at`, que fica com o `DEFAULT current_timestamp()`,
  e o teste só tira da soma as colunas `ON UPDATE`. Rodado sozinho duas
  vezes, falhou numa e passou na outra; não depende do banco (a §18.5 pôs a
  falha na conta do banco usado; é o relógio) nem do código desta rodada.
  Fica registrado aqui; a correção (tirar `granted_at` da soma, ou rodar os
  dois lados no mesmo segundo) é do teste da etapa 3.
- `e2e --workers=2`, duas vezes: 509 passaram, 1 falhou e 41 não rodaram
  (os projetos `chromium-sozinho`, `modulo-desligado` e
  `exclusivos-marcados` dependem do `chromium`, onde estava a falha). Os 41
  rodados à parte (`--no-deps --workers=1`, na ordem da fila): 41 passaram.
  As falhas, uma em cada rodada, são de testes de outros módulos e passaram
  na outra rodada: `enfermagem-revisao1.spec.ts` (web1-02; esperou o estado
  "Gravando a importação…", que passou antes; passou também sozinho) e
  `chat.spec.ts` ("conversa entre duas pessoas"; a mensagem saiu como "oi
  @Ana.Conversa udo bem?t": a primeira letra digitada logo depois de
  escolher a menção caiu no fim do texto, o cursor reposto pela escolha
  corre com a digitação; falhou também sozinho, numa máquina com outras
  frentes rodando ao mesmo tempo). Os 17 testes do `rh-parte-d.spec.ts`,
  inclusive o novo do carga1-vc-01, passaram nas duas rodadas.

## 20. Conferência final

A última etapa comparou de novo o PHP da parte (d) (as telas da Minha Área,
das solicitações, dos brindes e do painel, a janela da busca, as rotas GET e
POST do roteador, os botões, campos, mensagens, permissões e casos de erro,
os avisos gravados e o feed de notificações) com os requisitos RHD1–RHD58, o
código novo, os testes e os documentos, perguntando "o que está faltando?".
Os itens de fechamento da §5 do plano estavam feitos: o tradutor dos
endereços antigos (§17.4: `page=my`, `requests`, `rewards`, `dashboard`,
`search` e `notifications`, provados pelo `diferencial/rh-parte-d-tradutor`
e pelas linhas novas do `rh-tradutor`), o roteiro dos testadores reescrito e
executado contra o app (§17.3, de novo abaixo), a lista de colunas lidas e
gravadas igual ao arquivo de privilégios (§8, conferida pelo
`unidade/porte-rh-superficie.test.ts`) e as rotinas (a parte d não tem
rotina própria; a `rh-rotina` tem o diferencial no banco do ambiente de
testes, §17.2). Cada requisito RHD1–RHD58 está nas tabelas de estado
(§14, §15.2, §17.8, §18.2, §19.2) com o seu teste, e cada arquivo de teste
citado na §7 existe. Os achados das revisões continuam fechados (§18, §19).

A crítica não achou falta de código nem de teste; o que faltava eram
documentos. A rodada limpa achou depois um teste quebrado, o roteiro dos
testadores (a última linha):

| Lacuna                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | O que mudou                                                                                                                                                                                                                                           | Prova                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| A §8 não dizia o que a anonimização lê e apaga: o critério dos avisos aos responsáveis (DR322, revisto na §19) e os nomes antigos da pessoa em `rh_employee_records`. A §17.5 conferiu a lista antes das revisões (§18, §19), que mudaram o que a anonimização lê e apaga                                                                                                                                                                                                       | Linha de `notifications` com as colunas lidas na anonimização e o DELETE dos avisos presos à pessoa; linha nova de `rh_employee_records` (só leitura, só na anonimização). A §17.5 fica como registro da integração                                   | `unidade/porte-rh-superficie.test.ts` (as tabelas da §8 contra `webapp-privilegios.txt`)                                      |
| A §12.1 dizia que as rotas e colunas desta parte iriam para a §3.1 e a §8 do `porte-rh.md`; elas ficaram neste documento                                                                                                                                                                                                                                                                                                                                                        | §12.1 corrigida: o menu, o `ROTAS_RH` e o tradutor ganharam as linhas na construção; as rotas e colunas desta parte estão na §3.1 e na §8 deste documento, e o `porte-rh.md` só ganhou a linha da §12                                                 | `porte-rh-superficie.test.ts` lê os dois documentos                                                                           |
| A §13 (Pendências) ainda listava o que as etapas fizeram                                                                                                                                                                                                                                                                                                                                                                                                                        | Reescrita com o que continua aberto no fim da etapa                                                                                                                                                                                                   | —                                                                                                                             |
| `arquitetura.md` dizia que toda resposta da API sai com `no-store`, sem a exceção da imagem do brinde (XR319), e não dizia como o cache do painel evita a conta em dobro                                                                                                                                                                                                                                                                                                        | A regra ganhou a exceção (`cacheProprioNaApi`, `nucleo/cacheDaApi.ts`: `private, no-cache` com `ETag` e `Last-Modified`, 304) e a frase do painel (uma conta por chave no processo; o bloco das vacinas nas vagas das leituras pesadas, DR323, XR328) | `unidade/docs-ancoras.test.ts`                                                                                                |
| O README do webapp não citava o `rh-parte-d-sw.spec.ts` nem os comandos do roteiro e da medição desta parte                                                                                                                                                                                                                                                                                                                                                                     | O parágrafo do e2e cita o spec do service worker; seção nova "RH (parte d): roteiro e medição" com os dois comandos                                                                                                                                   | `docs-ancoras.test.ts`                                                                                                        |
| `migracao-total.md` não tinha os defeitos do PHP desta parte na §2, a nota da etapa na §3.6, o que a etapa 11 leva na §5 nem as medidas na §11                                                                                                                                                                                                                                                                                                                                  | §2 item 3 (PDR301–PDR316, com o PDR301 e os de LGPD e saúde em produção em destaque), nota "Etapa 6d" na §3.6, "Etapa 11: RH parte (d)" na §5, linhas na §11.2 e nota "Etapa 6d medida" na §11.7                                                      | `docs-ancoras.test.ts`                                                                                                        |
| O README do `deploy/vps` dizia que toda a `/app/api/` sai com `no-store` pelo service worker, sem a exceção da imagem do brinde                                                                                                                                                                                                                                                                                                                                                 | O parágrafo do service worker cita a única exceção (`private, no-cache` com validadores, 304, XR319)                                                                                                                                                  | o smoke-test do ensaio abaixo confere a imagem e o `sw.js`                                                                    |
| O sumário parava na §19                                                                                                                                                                                                                                                                                                                                                                                                                                                         | §20 e §21                                                                                                                                                                                                                                             | `docs-ancoras.test.ts`                                                                                                        |
| O roteiro dos testadores (`e2e-ambiente/rh-parte-d.roteiro.ts`) estava quebrado desde a revisão 1: a web1-02 deixou montadas, escondidas, as abas já visitadas da Minha Área, e o roteiro procurava em `#painel-minha-area` inteiro. No RH-25, a seção "O RH pediu comprovantes" casou com o painel da aba e com o cartão (o modo estrito do Playwright recusa dois) e os 11 casos seguintes não rodaram. O roteiro não roda no `pnpm e2e`, e as revisões não o rodaram de novo | `abaDaMinhaArea` devolve só o painel que a aba controla (`aria-controls`), e o RH-42 procura em `#painel-vacinas`; o README do webapp diz para rodar o roteiro de novo depois de mexer nas telas desta parte                                          | o próprio roteiro, no build da cópia limpa: antes da correção, 4 passaram, o RH-25 falhou e 11 não rodaram; com ela, 16 de 16 |

Nenhum requisito mudou de estado (a correção do roteiro é só do teste; a
tela continua como a revisão 1 a deixou). Nenhuma divergência nova e nenhum defeito
novo do PHP (os da parte d continuam PDR301 a PDR316, §6).

**Rodada limpa final (26/12/2026, 22:25 → 23:25 UTC).** Numa cópia limpa do
ramo no commit das correções acima (`31daff3`; clone novo,
`config/config.php` copiado, sem `node_modules` nem `dist`, os bancos de
teste recriados pelo `scripts/banco-local.php --recriar`), cada passo pesado
pela fila do `pesado.sh`: `pnpm install --frozen-lockfile --offline`,
`pnpm typecheck` e `pnpm lint` passaram; `pnpm test` (22:29 → 22:49): shared 688, db 319, documentos 82 e diagramas 12 passaram; na API, 223 arquivos passaram e 13 foram pulados, 3 468 testes passaram, 74 foram pulados (as medições, que só rodam quando se pede medição, e os que pedem o que esta máquina não tem, como na §17.1) e 1 falhou: o mesmo `admin-calculos.test.ts`, "as últimas migrações desmarcadas", da §19.5 (a soma de `permission_grants` depende do segundo em que cada lado roda a migração); rodado sozinho em seguida, passou (11 de 11); `pnpm e2e --workers=2` (22:51 → 23:15): 508 passaram, 2 falharam e 41 não rodaram (os projetos `chromium-sozinho` e `exclusivos-marcados`, que dependem do `chromium`); as duas falhas são as conhecidas fora do RH (`enfermagem-revisao1.spec.ts:152`, o web1-02 da Enfermagem, e `planejamento.spec.ts:439`, o diagrama) e passaram rodadas de novo com `--no-deps --workers=1` (2 de 2), assim como os 41 que não tinham rodado (41 de 41, 4,1 min); os 18 e2e desta parte (14 do `rh-parte-d.spec.ts`, 1 do `rh-parte-d-sw.spec.ts` e 3 do `aparencia-rh-parte-d.spec.ts`) passaram na primeira;
`pnpm verificar:permkeys` confere o catálogo com os `module.php` (8 módulos, 248 permissões, 4 painéis); os treze diferenciais do RH no PHP 8.4
(`PHP_BIN=/opt/php84/bin/php`: os oito das partes a e b, os dois desta parte
— `rh-parte-d-fluxos` e `rh-parte-d-tradutor` — e os três das correções U2,
U3 e U4) passaram, 176 testes em 13 arquivos (44 s); o `tests/caracterizacao/verificar.php` no PHP 8.3 deu os 7
alvos idênticos ao golden (346 divergências aprovadas em `excecoes.json`) e
o `tests/ambiente/testar.php` deu 199 ok e nenhuma falha. O PHP não mudou no ramo (o diff desde
`c1c0f40` fora de `webapp/` e `deploy/vps/` é vazio).

A etapa mexeu em `deploy/vps/` (§16), então: `bash -n` em todos os scripts
e `shellcheck -x` sem aviso; o ensaio pelo `ensaio.sh` (22:30 → 22:36), com
um roteiro que sobe o ensaio com o banco recriado e termina com `parar` e
`limpar`, passou inteiro: `validar` (nginx -t, php-fpm -t, systemd-analyze,
visudo, AppArmor, MariaDB e o `shellcheck` do próprio ensaio), `webapp`
(build e publicação, 246 s), `webapp-testar` (os 13 e2e da parte d contra o
Nginx do ensaio, com o service worker no controle, e o `smoke-test.sh
--app`: 389 conferências, entre elas as imagens dos brindes, os 403 de
`/uploads/rh/rewards/` para o que não é imagem, os 413 das rotas desta parte
e o termo da busca fora do access log), `tarefas` (o `smoke-test.sh
--tarefas`: 102 conferências, o executor trocado e a volta ao PHP), `parar`
e `limpar` (as chaves do Redis da rodada e o banco apagados).

**Roteiro dos testadores, de novo.** No banco do ambiente de testes
recém-zerado (`php scripts/ambiente-testes.php <banco> --recriar`), contra o
build da cópia limpa, com o roteiro corrigido (a última linha da tabela acima):
16 de 16 passaram (56 s), e o log da API ficou vazio no nível `warn`.
Antes da correção, no mesmo build, 4 passaram, o RH-25 falhou e 11 não rodaram.

Na conferência do `git status --ignored`, nada sensível está fora do
`.gitignore`: só o `config/config.php` local, os logs locais do PHP
(`modules/documentos/logs/app_errors.log`, `storage/logs/php_errors.log`),
o `scripts/__pycache__/` de um teste (apagado na limpeza) e os `node_modules` e `dist`; nenhum
`dump.rdb`, `.env`, `test-results` ou relatório do Playwright, e nenhum
arquivo fora do Git.

## 21. Velocidade do porte

Números da parte (d), no mesmo critério das partes (a) e (b)
([`porte-rh.md`](porte-rh.md), §18 e §36): linhas totais e "de código" (sem
linha em branco nem linha só de comentário), contadas no fechamento
(26/12/2026) com um script de rascunho que não fica no repositório, para
comparar com as outras partes e com a estimativa do plano
([`migracao-total.md`](migracao-total.md), §5 e §11).

### 21.1 O que foi portado (PHP)

Os arquivos da §1 (RH9 sem o que é da parte c, e RH14), inteiros, menos o
que a parte (c) leva:

| Parte       | Arquivos                                                                                                                                                                                                                                                                                          |    Linhas | De código |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------: | --------: |
| Controllers | `My` (129), `Request` (99), `Reward` (220), `Dashboard` (148), `Search` (137) e `Notification` (83) (`C/*Controller.php`)                                                                                                                                                                         |       816 |       651 |
| Modelos     | `M/EmployeeRequest.php` (56), `M/Reward.php` (51) e `M/RewardRedemption.php` (61)                                                                                                                                                                                                                 |       168 |       134 |
| Telas       | `V/my/index.php` sem as abas Comunicados e Pesquisas (linhas 271–334, parte c), `V/my/_top.php`, `V/my/_bottom.php`, `V/my/_vacinas.php`, `V/requests/index.php`, `V/rewards/index.php`, `V/rewards/form.php`, `V/dashboard/index.php` e a janela da busca em `V/layout/footer.php` (linhas 8–38) |     1 177 |     1 093 |
| Script      | `A/global-search.js`                                                                                                                                                                                                                                                                              |       121 |       106 |
| **Total**   | 19 arquivos                                                                                                                                                                                                                                                                                       | **2 282** | **1 984** |

Fora da conta: a aba de denúncias da Minha Área e os blocos da parte (c) no
painel (contados na parte c), o SQL das tabelas (lido para o schema
Drizzle), o roteador e o catálogo (parte a) e o núcleo que o app já tinha
(sino, tradutor, arquivos, tarefas), lidos só para o encaixe (§12). O
inventário da §3.6 de `migracao-total.md` dá 1 478 linhas ao RH9 e 725
(mais 121 do script) ao RH14, 2 324 no total, contadas lá com as abas da
parte (c) e sem a janela da busca; a conta acima é 98% disso.

### 21.2 O que foi escrito (TypeScript, testes e publicação)

O diff de `webapp/` e `deploy/vps/` desde `c1c0f40` (o commit anterior à
etapa) até a árvore do fechamento, sem o `pnpm-lock.yaml`:

| Código                                                                                                                                                                                                                                                                       | Linhas (+) | De código (+) | Removidas |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------: | ------------: | --------: |
| API (`apps/api/src`: brindes 678, Minha Área 485, painel 350, solicitações 302, anonimização 194, busca 164, tradutor 113, encaixe 132 — `parteD`, `rotasParteD`, `modulo`, `comum`, `rotas`, `anonimizacao` —, núcleo 26: `cacheDaApi.ts` novo e o gancho no `servidor.ts`) |      2 479 |         1 934 |        26 |
| Telas (`apps/web/src`: abas da Minha Área 953, brindes 639, painel 604, solicitações 365, janela da busca 302, folha de estilo 252, Minha Área 216, comum 118, rotas e menu 79, o atalho da busca 49, o resto 28 — `Shell.tsx` incluído)                                     |      3 605 |         3 234 |           |
| Contratos e mensagens (`packages/shared/src/rh`)                                                                                                                                                                                                                             |        911 |           697 |           |
| Schema (`packages/db`: as tabelas da parte d)                                                                                                                                                                                                                                |        123 |            94 |           |
| **Total do código**                                                                                                                                                                                                                                                          |  **7 118** |     **5 959** |    **26** |

| Testes                                                                                                                                                                           | Linhas (+) | De código (+) |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------: | ------------: |
| Diferenciais contra o PHP (`rh-parte-d-fluxos` 767, o harness `php/rh-parte-d.php` 223, `rh-parte-d-tradutor` 124, linhas novas no `rh-tradutor` 15)                             |      1 129 |           974 |
| Integração (`rh-parte-d` 1 384, `rh-parte-d-corrida` 325, `rh-parte-d-painel-cache` 230 e os casos novos do `usuario-do-banco` 89)                                               |      2 028 |         1 802 |
| Medições (`rh-medicoes-parte-d`, pulado no `pnpm test`)                                                                                                                          |        651 |           560 |
| Unidade da API (`implantacao-rh-parte-d` 230, `porte-rh-superficie` 29, `implantacao` 12) e dos pacotes (`shared` `rh-parte-d.test.ts` 248, `db` 9)                              |        528 |           435 |
| Apoio da API (`apoio/rh-parte-d-banco.ts`)                                                                                                                                       |        208 |           168 |
| E2E (`rh-parte-d.spec.ts` 669, apoio `rhParteD.ts` 138, `rh-parte-d-sw.spec.ts` 106, `aparencia-rh-parte-d.spec.ts` 105 e ajustes no apoio comum: contraste, contas, preparação) |      1 083 |           858 |
| Roteiro dos testadores executado no ambiente de testes (`e2e-ambiente/rh-parte-d.roteiro.ts`)                                                                                    |        707 |           594 |
| **Total dos testes**                                                                                                                                                             |  **6 334** |     **5 391** |

Publicação (`deploy/vps`): +138 linhas (90 de código), −7 (smoke-test 104,
`ensaio-local.sh` 17, privilégios 11, Nginx 6). Documentos: esta
especificação (~1 980 linhas), o roteiro `roteiro-rh-parte-d.md` (463) e os
acréscimos no README do `deploy/vps` (92), em `arquitetura.md`, no README do
webapp, em `porte-rh.md` e em `migracao-total.md`.

**Proporções** (linhas de código): **3,0 linhas de TypeScript por linha de
PHP portada** (parte a: 2,0; parte b: 3,2); **2,7 de testes** (a: 1,4; b:
2,1); **5,7 no total** (a: 3,4; b: 5,4). O PHP da parte (d) é fino: as telas
são HTML com Bootstrap e Chart.js por CDN, a Minha Área é uma página só com
abas que o servidor monta inteira, e o resgate e o painel são poucas
consultas sem trava e sem cache próprio. No app, cada aba da Minha Área é
uma tela com a sua leitura, o painel tem os gráficos empacotados, o cache
por bloco com uma conta só por chave (§17.7, DR323) e o bloco que fica
indisponível sem derrubar o resto (§19), o resgate tem a trava e a
reconferência do saldo e do estoque (DR306, DR307), e a busca tem a janela
acessível com o atalho. Os testes pesam quase tanto quanto o código: a
corrida do resgate, a anonimização com os avisos presos à pessoa (DR322) e o
cache do painel têm testes de várias conexões, e o e2e cobre o service
worker no controle (§16).

### 21.3 Testes, por tipo

Casos escritos (`it(`/`test(` acrescentados); os gerados por tabela (as
linhas do tradutor) só aparecem na execução:

| Tipo                     | Arquivos                                                                                                                                              | Casos escritos |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------: |
| Unidade                  | API: `implantacao-rh-parte-d` (13); pacotes: `shared` `rh-parte-d.test.ts` (17)                                                                       |             30 |
| Integração               | `rh-parte-d` (35), `rh-parte-d-corrida` (7), `rh-parte-d-painel-cache` (7), `usuario-do-banco` (2), `rh-medicoes-parte-d` (6, pulados no `pnpm test`) |             57 |
| Diferencial contra o PHP | `rh-parte-d-fluxos` (15), `rh-parte-d-tradutor` (4, mais as linhas da tabela do `rh-tradutor`)                                                        |             19 |
| E2E                      | `rh-parte-d` (14 escritos, 17 na execução), `rh-parte-d-sw` (1), `aparencia-rh-parte-d` (1)                                                           |             16 |
| Roteiro executado        | `e2e-ambiente/rh-parte-d.roteiro.ts` (os casos RH da parte d do roteiro, contra o app no banco do ambiente de testes)                                 |             16 |
| **Total**                |                                                                                                                                                       |        **138** |

Os diferenciais rodam no PHP 8.3 do contêiner e no 8.4 da produção
(`PHP_BIN`).

### 21.4 Tempo

Pelas datas dos commits do ramo (UTC), com a mesma ressalva das partes (a) e
(b): é relógio de parede, com as frentes da migração em paralelo dividindo
as vagas do `pesado.sh` e do `ensaio.sh`:

| Etapa                                                | De → até (commits)  |     Relógio |
| ---------------------------------------------------- | ------------------- | ----------: |
| Especificar                                          | 26/12 04:32 → 06:16 |      1 h 44 |
| API                                                  | 26/12 06:16 → 09:34 |      3 h 18 |
| Telas                                                | 26/12 09:34 → 12:14 |      2 h 40 |
| Publicação                                           | 26/12 12:14 → 13:58 |      1 h 44 |
| Integrar                                             | 26/12 13:58 → 16:07 |      2 h 09 |
| **Construção**                                       |                     | **11 h 35** |
| Revisão, rodada 1 (4 lentes), verificação e correção | 26/12 16:07 → 19:08 |      3 h 01 |
| Verificação independente e correção das correções    | 26/12 19:08 → 22:05 |      2 h 57 |
| Fechamento (esta conferência)                        | 26/12 22:05 → 23:35 |      1 h 30 |
| **Total**                                            | 26/12 04:32 → 23:35 | **19 h 03** |

A parte (d) teve **uma** rodada de revisão, como a parte (b). Ela confirmou
13 achados (4 de segurança, 2 de carga, 7 da web) e a rodada final achou
mais 2 (o item ativo do menu nas subtelas e o apoio do e2e), todos
corrigidos com teste (§18); a verificação independente reabriu 1 (seg1-04,
os avisos presos à pessoa) e achou 1 regressão da própria correção
(carga1-vc-01, o painel inteiro em 503 sem vaga para o bloco das vacinas),
§19. O fechamento achou lacunas de documento e o roteiro dos testadores
quebrado desde a revisão 1, corrigido no próprio roteiro (§20).

Ritmo: 2 282 linhas de PHP em 11 h 35 de construção ≈ **197 linhas por
hora** só construindo (parte a: ~580; parte b: ~260). Com a revisão, a
correção e o fechamento (16 h 06, o equivalente ao nível 1 com uma rodada
só) ≈ **140 linhas por hora**; com a verificação independente e a
correção das correções (19 h 03) ≈ **120** (parte a: 370 e 320; parte b: 200
e 180).

### 21.5 O que foi mais caro

1. **O resgate de brindes**: o PHP debita os pontos e o estoque sem trava
   (PDR301); no app, a trava com a reconferência do saldo e do estoque, o
   último item que some do catálogo quando reservado e o cancelamento que
   devolve os dois (DR306, DR307), com testes de corrida de duas conexões
   (`rh-parte-d-corrida`).
2. **O painel**: os blocos com os gráficos empacotados, o cache por bloco
   com a chave por pessoa e por dia, a conta que não pode rodar duas vezes
   por chave (achado na integração, §17.7), o bloco das vacinas nas vagas das
   leituras pesadas e a regressão desse bloco, que a verificação
   independente achou e custou a correção das correções (DR323, XR328).
3. **A anonimização dos avisos** (DR322): os avisos aos responsáveis levam o
   nome da pessoa no texto, sem id; a regra que os acha sem apagar os de
   outra pessoa foi reaberta duas vezes (rodada 1 e verificação), até ficar
   presa ao nome atual e aos do histórico, com `BINARY`.
4. **A Minha Área**: cinco abas que no PHP são uma página só, cada uma com a
   sua leitura e o aviso de quem não tem vínculo (XR307), mais o e2e com o
   service worker no controle (§16).
5. **A busca sem CPF** (PDR307): a janela acessível com o atalho, o termo
   fora do endereço e os grupos por permissão.

### 21.6 O que os portes anteriores barataram

- **O núcleo (etapa 1)**: o `notificar()` e o sino (as notificações do RH
  são o feed do núcleo filtrado), o tradutor de endereços antigos, o serviço
  de arquivos (as imagens dos brindes) e as tarefas com trava (a parte d não
  tem rotina própria: §17.2). O único acréscimo ao núcleo foi o
  `cacheDaApi.ts`, para a imagem do brinde ter o seu `Cache-Control` (XR319).
- **As partes (a) e (b) do RH**: o `pedirFerias`/`decidirFerias` e o
  comprovante de vacina, que a Minha Área chama em vez de repetir; o
  `esquecerPainel`; os limpadores da anonimização (a parte d são mais
  limpadores, `LIMPADORES_PARTE_D`); o arquivo de privilégios por coluna com
  o `usuario-do-banco` e o `porte-rh-superficie`; as vagas das leituras
  pesadas.
- **Documentos parte 2**: o componente `Grafico` com o Chart.js empacotado,
  usado pelos gráficos do painel.
- **A Aparência**: o e2e de contraste por tema, que o `aparencia-rh-parte-d`
  seguiu.
- **Os portes de módulo** em geral: o desenho do documento, os harnesses
  diferenciais, o roteiro dos testadores executado contra o app e a
  publicação — a etapa Deploy levou 1 h 44 sem rotina nova, só privilégios,
  a raiz pública das imagens, o service worker e o smoke.

### 21.7 Contra a estimativa

A §5 de `migracao-total.md` dá **21 400 linhas** para a etapa 6 inteira, em
três partes; a Minha Área e o painel estavam na parte (c), e viraram a parte
(d) quando a (c) foi dividida. A parte (d) portou 2 282 linhas de PHP (11%
disso; 98% das 2 324 que o inventário da §3.6 dá a RH9 e RH14). Com as
partes (a) e (b), 13 341 linhas (62% da etapa); com a parte (c), que
portou 6 073 linhas ([`porte-rh-parte-c.md`](porte-rh-parte-c.md), §22.1),
as quatro partes somam 19 414 (91% da etapa). A §11.3 põe o
bloco B a **190 a 310 linhas por hora** no nível 1: para 2 282 linhas, de
7,4 h a 12,0 h. A construção sozinha (11 h 35, ≈ 197 por hora) ficou dentro
da faixa, na ponta de baixo; com a revisão, a correção e o fechamento
(16 h 06, ≈ 140 por hora) a parte (d) ficou abaixo dela, e com a verificação
independente (19 h 03, ≈ 120) mais ainda. O que explica: o custo fixo de
cada parte (especificar, publicar com ensaio, integrar com roteiro e
medições, as rodadas do e2e completo de ~25 min, a revisão com quatro
lentes e o fechamento em cópia limpa) não diminui com o tamanho do PHP, e o
PHP desta parte é fino (3,0 linhas de TypeScript por linha de PHP, como na
parte b) e concentra os pontos de corrida e de LGPD (resgate, avisos com
nome, busca com CPF). Para o resto do plano: dividir um módulo em partes
pequenas custa caro por linha; uma parte abaixo de ~3 000 linhas de PHP
deve contar com ~15 a 20 h de relógio, não com o ritmo do bloco B.
