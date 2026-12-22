# Correções do legado em PHP: resumo para o dono

**Data:** 10/12/2026. As correções são de 07/12/2026, dia da decisão do
dono, com os ajustes das rodadas de integração, de revisão e de completude de
08/12/2026, a rodada de 09/12/2026 (reenvio da senha padrão, que decide o
L10, e os estouros de mês achados de passagem) e a **versão para testes**
de 09 e 10/12/2026 (capa e impressão, editor, os defeitos achados navegando
com cada perfil de teste, o ambiente de testes e o PHP 8.4). As **correções
urgentes da migração total** são de 12/12/2026 (seção 2,
["Correções urgentes da migração total"](#correções-urgentes-da-migração-total-12122026)).
**Decisão do dono (07/12/2026):** "O login do Moodle pode ficar ligado em
produção. Corrija todos os erros de php."
**Decisão do dono (09/12/2026):** "As senhas vamos reenviar, mantendo a mesma
lógica de cpf e data de nascimento. Corrija os erros achados, quero uma versão
pronta para testes."
**De onde vêm os itens:** [`analise-comportamentos-legado.md`](analise-comportamentos-legado.md),
tabela da seção 2 e decisões da seção 4. Os códigos (D1, V1, C6, F2, PM1,
L6...) levam à explicação de cada item lá.
**Limitação principal:** os testes rodaram no PHP 8.3 e, na versão para
testes, também num PHP 8.4.28 compilado aqui; a produção roda PHP 8.4 e o
gabarito da caracterização continua o do 8.3 (ver a [seção 10](#10-limitações)).

Este documento resume as correções. Os passos detalhados de cada área estão
nos documentos de produção, um por área:

| Área | Documento com os passos de produção |
|---|---|
| Login (L1 a L10) e reenvio da senha padrão | [`correcoes-login-producao.md`](correcoes-login-producao.md) (reenvio: §5) |
| Permissões (PM1, PM4 a PM7) | [`correcoes-permissoes-producao.md`](correcoes-permissoes-producao.md) |
| Datas do RH e da manutenção (D1, D9 a D11) e estouros de mês achados de passagem | [`correcoes-datas-producao.md`](correcoes-datas-producao.md) (estouros: §7) |
| Vacinação do RH (V1, V2, V7 a V10, V13, V14, D2, D6) | [`correcoes-vacinacao-producao.md`](correcoes-vacinacao-producao.md) |
| Enfermagem/CCIH (C1, C4, C6 a C13) | [`correcoes-enfermagem-producao.md`](correcoes-enfermagem-producao.md) |
| Fórmulas dos indicadores e planejamento (F1 a F3, F5 a F11, P3 a P5) | [`correcoes-formulas-planejamento-producao.md`](correcoes-formulas-planejamento-producao.md) |
| Layouts de documentos, Intranet e Aparência | [`correcoes-layouts-producao.md`](correcoes-layouts-producao.md) |
| Versão para testes: o que muda para quem usa, ambiente de testes e roteiro | [`notas-da-versao.md`](notas-da-versao.md), [`ambiente-de-testes.md`](ambiente-de-testes.md) e [`roteiro-de-testes/`](roteiro-de-testes/README.md) |

Nada foi executado na produção. Todas as consultas citadas aqui são
somente leitura; os scripts que gravam só gravam com uma opção explícita
(`--aplicar` ou `COMMIT` digitado).

---

## 1. Resumo

- **Os 52 itens** que a análise mandava corrigir no PHP ("Corrigir já no
  PHP", 23, e "Corrigir no PHP e no TS quando a tela migrar", 29) **estão
  corrigidos no PHP**. A crítica de completude de 08/12/2026 conferiu cada
  um no código e nos testes.
- **No app novo (TypeScript, `webapp/`)** só existem hoje o login, as
  permissões e a Intranet com os layouts. Nessas áreas, a mesma correção
  entrou nos dois lados, com a mesma regra e a mesma mensagem, e os testes
  diferenciais comparam o PHP vivo com o app novo. As outras áreas
  (vacinação, CCIH, manutenção, RH, indicadores, planejamento) ainda não têm
  tela no app novo; quando migrarem, o porte segue o PHP já corrigido.
- **Falhas dos layouts e da Intranet** que a especificação do piloto achou
  no PHP também foram fechadas: CSS e fontes do layout (D3, D4), cabeçalho,
  rodapé e capa sanitizados também na impressão (D5), gravação em transação
  (D8), restauração com layout excluído (D9), o erro do escape de surrogate
  (D18), a barra do editor sobre a primeira linha (D21) e a fonte de nome
  composto perdida ao reabrir (D22), além do filtro do CSS da Aparência.
- **O Moodle continua ligado.** O login legítimo pelo Moodle funciona (conta
  já vinculada, conta nova criada pelo Moodle, conta pré-cadastrada sem
  senha). O que mudou é que ninguém entra mais na conta de outra pessoa por
  ter o mesmo usuário ou e-mail lá (L6).
- **Rodada de 09/12/2026** (decisão do dono do mesmo dia):
  - **L10 decidido:** o resíduo de tempo das contas migradas some com o
    **reenvio em massa da senha padrão** (usuário = CPF, senha = data de
    nascimento `ddmmaaaa`, troca obrigatória no primeiro acesso), pela aba
    "Acessos dos funcionários" ou por `scripts/senhas-reenviar.php` (seção 6,
    passo 1, e [login, §5](correcoes-login-producao.md#5-depois-de-publicar-hashes-de-outro-custo-l10-e-reenvio-da-senha-padrão));
  - **estouros de mês corrigidos** com a regra do D1 (seção 2, "Defeitos
    parecidos"): próxima revisão de documento, gráficos dos painéis da
    manutenção e do RH e período aquisitivo das férias do Meu espaço. A conta
    de meses de calendário mora agora num lugar só, `core/src/Datas.php`.
- **Versão para testes** (09 e 10/12/2026, pedido do dono: "Corrija os erros
  achados, quero uma versão pronta para testes"):
  - **R68 e R31 corrigidos nos dois lados** (PHP e app novo, com a mesma
    saída): a capa com cabeçalho não esconde mais o título, e abrir e salvar
    sem mexer não cria mais versão (inclusive o marcador de cursor do editor,
    defeito que também estava na produção);
  - **papel**: variável do layout dentro de atributo e `image-set()` no estilo
    (D24, D25), link longo e cabeçalho alto na impressão (pdf-04, pdf-05);
  - **barra do editor** com nomes em português e a opção **Padrão** de fonte
    e tamanho;
  - **8 defeitos antigos achados navegando com cada perfil de teste** (seção
    2, "Achados da navegação");
  - **ambiente de testes** com dados fictícios (`scripts/ambiente-testes.php`)
    e, como opção que depende do aceite do dono, a cópia anonimizada
    (`scripts/anonimizar-copia.php`), com o guia
    [`ambiente-de-testes.md`](ambiente-de-testes.md), o
    [roteiro de testes](roteiro-de-testes/README.md) (310 casos) e as
    [notas da versão](notas-da-versao.md);
  - **PHP 8.4** conferido (seção 10): nenhum erro causado pela versão; as
    diferenças de arredondamento e de soma de dias negativos foram corrigidas
    ([correcoes-php84.md](correcoes-php84.md)), e o 8.3 e o 8.4 dão a mesma
    saída em todos os casos de caracterização.
- **Correções urgentes da migração total (12/12/2026):** com o PHP congelado
  até a virada para o app novo, os cinco candidatos a correção urgente do
  levantamento foram corrigidos no PHP, cada um com teste de regressão e
  verificação independente: o QR do 2FA feito na própria página (U1), a
  auditoria do RH só com ids e nomes de campos (U2), a limpeza do RH que
  não apaga mais certificados e advertências (U3), a pesquisa anônima sem
  horário nem número que liguem a resposta à pessoa (U4) e o XSS dos avisos
  de Documentos (U5). Cada um traz consulta somente leitura e, onde há dado
  já gravado a corrigir, script que só grava com `--aplicar`.
- **Duas migrações novas**: `022_rh_vacinas_calendario_sorologia.sql`, só
  para a vacinação, e `023_rh_pesquisas_anonimas_contador.sql` (12/12/2026,
  U4), que só sobe o contador de números das respostas de pesquisa. Nenhuma
  apaga nem reescreve registro de funcionário. A versão para testes não
  criou migração.
- **Golden de caracterização:** 346 casos aprovados em `excecoes.json`, em 7
  alvos (328 desta lista e 18 da soma de dias negativos do PHP 8.4). Só o
  golden de `vacina` foi regenerado (seção 8).
- **O que o dono precisa fazer:** rodar as consultas de antes da publicação,
  ajustar o `config.php` e o `webapp.env`, publicar o código, aplicar a
  migração e fazer as revisões de depois (seções 5 e 6), incluindo o
  reenvio da senha padrão combinado com o RH, e confirmar com a CCIH e o
  SESMT as decisões tomadas por padrão (seção 7). Para a versão para testes:
  mandar a TI montar o ambiente de testes com dados fictícios
  ([guia](ambiente-de-testes.md)), distribuir o
  [roteiro](roteiro-de-testes/README.md) aos setores e decidir se aceita ou
  não os riscos da cópia anonimizada (por padrão, não).

### Números

| Área | Itens corrigidos no PHP | Também no app novo | Casos em `excecoes.json` |
|---|---:|---|---:|
| Datas | 6 (D1, D2, D6, D9, D10, D11) | não há tela | 86 (`manutencao`) |
| Vacinação | 8 (V1, V2, V7, V8, V9, V10, V13, V14) | não há tela | 11 (`vacina`, golden regenerado) |
| Enfermagem/CCIH | 10 (C1, C4, C6 a C13) | não há tela | 168 (55 `enf_alerta`, 113 `enfermagem`) |
| Fórmulas | 10 (F1, F2, F3, F5 a F11) | não há tela | 35 (`formula`) |
| Planejamento | 3 (P3, P4, P5) | não há tela | 3 (`planejamento`) |
| Permissões | 5 (PM1, PM4, PM5, PM6, PM7) | sim | 25 (`perms`) |
| Login | 10 (L1 a L10) | sim | o login não tem golden |
| **Total** | **52** | | **328** |

D2 e D6 são da tabela de datas, mas foram corrigidos junto com a vacinação.
Fora desta tabela, a rodada do PHP 8.4 (10/12/2026) acrescentou 18 casos de
soma de dias negativos (12 em `vacina`, 6 em `enfermagem`), o que dá **346**
em `excecoes.json` ([correcoes-php84.md, item 1](correcoes-php84.md#1-somar-dias-negativos)).

---

## 2. Item a item

"Arquivos" lista os principais. A lista completa está na seção 11.

### Datas

| Código | O que mudou para quem usa | Arquivos |
|---|---|---|
| [D1](analise-comportamentos-legado.md#datas-estouro-mes-manutencao) | Plano de manutenção mensal em 31/01 ia para 03/03 e fevereiro ficava sem OS. Agora vai para o último dia do mês seguinte (28/02), no botão "Executar" e no cron | `modules/manutencao/config.php` |
| [D2](analise-comportamentos-legado.md#datas-estouro-mes-vacina) | Validade de vacina de 29/02/2028 + 12 meses dava 01/03/2029; agora dá 28/02/2029. Só muda para doses novas | `modules/rh/app/models/Vaccine.php` |
| [D6](analise-comportamentos-legado.md#computedates-data-zero) | Dose com data 0000-00-00 não inventa mais validade no "ano zero": a vacina com reforço aparece "Vencida" com o aviso "Data da última dose inválida: corrija o registro." | `Vaccine.php`, `modules/rh/cron/check_vaccines.php` |
| [D9](analise-comportamentos-legado.md#executar-plano-os-orfa) | "Executar" um plano sem data válida criava uma OS a cada clique. Agora não cria OS e pede para editar o plano; a OS e o avanço do plano são gravados juntos, e um clique duplo não duplica | `modules/manutencao/pages/maintenance.php` |
| [D10](analise-comportamentos-legado.md#sanitize-date-ddmm-transborda) | O filtro de datas do RH trocava datas impossíveis em silêncio (31/02 virava 03/03). Agora a data impossível é recusada | `modules/rh/app/helpers/Sanitize.php` e as telas do RH |
| [D11](analise-comportamentos-legado.md#ano-dois-digitos-0027) | Ano digitado com 2 dígitos (o navegador manda 0027) é recusado: no RH, só ano de 4 dígitos a partir de 1900; na manutenção, de 1900 a 2100. Os campos avisam já no navegador | `Sanitize.php`, telas da manutenção e do RH, `ShiftController.php` |

### Vacinação

| Código | O que mudou para quem usa | Arquivos |
|---|---|---|
| [V1](analise-comportamentos-legado.md#hepb-hpv-intervalo-3a-dose) | A 3ª dose de hepatite B e de HPV era cobrada cedo demais. Agora cada vacina pode ter um calendário por dose no catálogo (hepatite B: 0, 30 e 180 dias; HPV: 0, 60 e 180) | `Vaccine.php`, `VaccineController.php`, `vaccines/catalog.php`, migração 022 |
| [V2](analise-comportamentos-legado.md#dose-digitada-como-ultima) | Uma dose registrada como "3ª" sem as anteriores ficava sem data da próxima. Agora a data sai pela contagem das doses, com um aviso para registrar as anteriores | `Vaccine.php` |
| [V7](analise-comportamentos-legado.md#hepb-sem-anti-hbs-e-nao-respondedor) | Hepatite B com 3 doses só fica "Em dia" com o anti-HBs reagente (marca "Sorologia pós-vacinal obrigatória" no catálogo). Sem ele: "sorologia pendente (colher a partir de dd/mm)", num campo próprio | `Vaccine.php`, `_vaccines_tab.php`, `my/_vacinas.php`, `vaccines/index.php` |
| [V8](analise-comportamentos-legado.md#sorologia-vale-para-qualquer-vacina) | Uma sorologia lançada por engano em influenza ou COVID deixava a vacina "Em dia" para sempre. Agora só conta na vacina com "Sorologia associada"; nas outras, a ficha recusa | `Vaccine.php`, `VaccineController.php` |
| [V9](analise-comportamentos-legado.md#sorologia-resultado-padrao-reagente) | Sorologia sem resultado escolhido virava "Reagente (imune)". Agora o resultado é obrigatório: "Informe o resultado da sorologia." | `VaccineController.php`, `_vaccines_tab.php` |
| [V10](analise-comportamentos-legado.md#dose-antes-do-intervalo-minimo-conta) | Dose aplicada mais de 4 dias antes do intervalo mínimo não conta e precisa ser repetida; a ficha marca "não conta" e a data da repetição respeita o mínimo | `Vaccine.php` |
| [V13](analise-comportamentos-legado.md#dt-so-reforco-incompleta) | Novo registro "Esquema anterior completo (sem datas)" (ex.: dT da infância): o reforço registrado depois vale e ganha a validade | `Vaccine.php`, `VaccineController.php`, migração 022 |
| [V14](analise-comportamentos-legado.md#hepb-nao-respondedor-confirmado) | Novo estado "Não respondedor (suscetível)" depois de 2 esquemas com anti-HBs não reagente: para de pedir dose e orienta a conduta em acidente | `Vaccine.php`, telas de vacina |

### Enfermagem/CCIH

| Código | O que mudou para quem usa | Arquivos |
|---|---|---|
| [C1](analise-comportamentos-legado.md#enf-alerta-sinais-sem-questionario) | Vermelhidão, dor ou antibiótico informados sozinhos passam a contar para o alerta | `modules/enfermagem/lib.php` |
| [C4](analise-comportamentos-legado.md#enf-contar-sinais-sem-data) | O relatório conta os relatos de sinais mesmo sem data de contato | `lib.php`, `pages/relatorio.php` |
| [C6](analise-comportamentos-legado.md#enf-sinais-60-90-sem-alerta) | Sinais de infecção relatados no retorno de 60 ou 90 dias viram **AVISAR CCIH** | `lib.php` |
| [C7](analise-comportamentos-legado.md#enf-retorno-60-90-falha-vira-realizado) | O retorno de 60/90 dias só fica "Realizado" quando alguém falou com o paciente; ligação sem resposta vira só uma tentativa | `pages/paciente.php`, `lib.php` |
| [C8](analise-comportamentos-legado.md#enf-tentativa-sucesso-sem-questionario) | O formulário de tentativa não aceita mais "Atendeu" nem "WhatsApp": quem falou com o paciente preenche o questionário | `pages/paciente.php` |
| [C9](analise-comportamentos-legado.md#enf-questionario-em-branco-sem-queixas) | O questionário de 30 dias só é salvo com as 7 respostas (configurável) | `pages/paciente.php`, `lib.php` |
| [C10](analise-comportamentos-legado.md#enf-contato-antes-do-dia-30) | Contato feito antes do 30º dia vale para o alerta, mas não encerra a vigilância: o paciente volta para a fila no marco | `lib.php`, `pages/paciente.php` |
| [C11](analise-comportamentos-legado.md#enf-resultados-terminais) | Novo estado "Encerrado" para óbito, recusa e cadastro duplicado (configurável); óbito vira **AVISAR CCIH** | `lib.php`, `pages/paciente.php`, `pages/relatorio.php` |
| [C12](analise-comportamentos-legado.md#enf-datas-ano-digitado-errado) | Datas de contato, tentativa, retorno e diagnóstico com ano errado, antes da cirurgia ou no futuro são recusadas com mensagem | `pages/paciente.php`, `lib.php` |
| [C13](analise-comportamentos-legado.md#enf-editar-data-strtotime) | Cadastro e importação de cirurgia recusam 30/02, ano 0027 e o formato dd/mm/aaaa; o ano vai de 2000 ao ano que vem | `pages/editar.php`, `pages/importar.php`, `lib.php` |

### Fórmulas dos indicadores

| Código | O que mudou para quem usa | Arquivos |
|---|---|---|
| [F1](analise-comportamentos-legado.md#formula-menos-unario) | `a / -b * 100` passa a dar a conta certa | `modules/documentos/includes/formula.php`, `assets/documentos/formula.js` |
| [F2](analise-comportamentos-legado.md#formula-virgula-decimal) | Número com dois separadores ("1.234,56") dá erro em vez de ser cortado; vírgula colada entre números dentro de função é recusada ao salvar | `formula.php` |
| [F3](analise-comportamentos-legado.md#formula-funcao-sem-parenteses) | Função sem parênteses ("sqrt a") é recusada: "Use parênteses depois de sqrt: sqrt(...)." | `formula.php` |
| [F5](analise-comportamentos-legado.md#formula-sqrt-negativo-nan) | Raiz de negativo e conta que estoura dão uma mensagem clara em vez de "Erro ao salvar dados." | `formula.php`, `controllers/indicators.php` |
| [F6](analise-comportamentos-legado.md#formula-milhar-e-round-com-casas) | "* 1.000" na fórmula valia × 1 e o indicador saía mil vezes menor. Agora é recusado ao salvar: "parece ter separador de milhar" | `formula.php` |
| [F7](analise-comportamentos-legado.md#indicador-valor-com-milhar) | Valor "12.500" digitado ou importado valia 12,5. Agora é recusado com orientação; "1.250,5" vale 1250,5 | `controllers/indicators.php`, telas de lançamento e importação |
| [F8](analise-comportamentos-legado.md#formula-validate-divisao-falsa) | A validação não recusa mais fórmula válida com "Divisão por zero" | `formula.php` |
| [F9](analise-comportamentos-legado.md#formula-mensagem-unicode-vazia) | Caractere especial (−, ×, ², acento, espaço invisível) mostra a mensagem com o caractere e o código, em vez de mensagem em branco | `formula.php`, `formula.js` |
| [F10](analise-comportamentos-legado.md#formula-previa-js-diverge) | A prévia na tela calcula igual ao servidor e mostra por que o servidor vai recusar | `assets/documentos/formula.js`, telas de indicador |
| [F11](analise-comportamentos-legado.md#formula-ordem-dos-tokens) | Fórmula sem sentido ("a b +") é recusada: "Falta um operador entre dois valores." | `formula.php` |

### Planejamento

| Código | O que mudou para quem usa | Arquivos |
|---|---|---|
| [P3](analise-comportamentos-legado.md#plan-acao-em-objetivo-cancelado) | Ação dentro de objetivo cancelado (e a própria ação cancelada) sai da conta do progresso | `modules/planejamento/lib.php` |
| [P4](analise-comportamentos-legado.md#plan-acao-aninhada-dupla-contagem) | Ação dentro de outra ação conta uma vez só | `modules/planejamento/lib.php` |
| [P5](analise-comportamentos-legado.md#plan-acao-em-ramo-concluido) | Ação dentro de objetivo ou meta concluídos vale 100% | `modules/planejamento/lib.php` |

### Permissões

| Código | O que mudou para quem usa | Arquivos |
|---|---|---|
| [PM1](analise-comportamentos-legado.md#perms-ordem-consultas-todos) | Salvar a ficha de permissões revogava em silêncio o e-mail, as tarefas e as notas do "Meu espaço". Agora a ficha muda só o que foi mexido e o aviso diz o que foi concedido e revogado | `core/src/Perms.php`, `core/controllers/admin.php`; app novo: `nucleo/permissoes.ts` |
| [PM4](analise-comportamentos-legado.md#perms-chaves-fora-do-catalogo) | Permissões fora do catálogo ("*", chaves removidas) não contam mais | `Perms.php`; app novo: `permissoes.ts` |
| [PM5](analise-comportamentos-legado.md#perms-slug-outra-caixa) | Módulo gravado em maiúsculas ou com espaço no fim ("RH") passa a valer, inclusive uma negação | `Perms.php`; app novo: `permissoes.ts` |
| [PM6](analise-comportamentos-legado.md#perms-negacao-outra-caixa-todos) | Negação com a chave em maiúsculas passa a valer no "Meu espaço" | `Perms.php`; app novo: `permissoes.ts` |
| [PM7](analise-comportamentos-legado.md#perms-admin-global-da-sessao) | Rebaixar ou promover um administrador vale na próxima tela, sem novo login | `core/src/Auth.php` (o app novo já fazia assim) |

### Login

| Código | O que mudou para quem usa | Arquivos |
|---|---|---|
| [L1](analise-comportamentos-legado.md#login-primeiro-acesso-oraculo) | A conta de primeiro acesso não tem mais mensagem própria: "Credenciais inválidas.", no tempo de uma senha errada | `core/src/Auth.php`; app novo: `nucleo/autenticacao.ts` |
| [L2](analise-comportamentos-legado.md#login-desativado-confirma-senha) | "Usuário desativado" não confirma mais a senha: "Credenciais inválidas." | `Auth.php`; app novo: `autenticacao.ts` |
| [L3](analise-comportamentos-legado.md#login-sucesso-zera-falhas-do-ip) | O login certo apaga só as falhas da própria conta, não as do IP | `core/src/RateLimit.php`, `Auth.php`; app novo: `nucleo/limiteLogin.ts` |
| [L4](analise-comportamentos-legado.md#login-contadores-email-usuario-separados) | Usuário e e-mail da mesma pessoa contam juntos (5 tentativas no total), inclusive as variantes que o Moodle limpa ("jsilva!") e as tentativas simultâneas | `RateLimit.php`, `Auth.php`, `core/src/MoodleAuth.php`; app novo: `limiteLogin.ts`, `autenticacao.ts`, `moodle.ts` |
| [L5](analise-comportamentos-legado.md#login-email-ou-usuario-sem-order-by) | O e-mail de uma pessoa não pode mais ser o usuário de outra (as telas recusam); numa colisão antiga, vale o usuário | `Auth.php`, `admin.php`, `modules/rh/app/helpers/EmployeeAccess.php`; app novo: `autenticacao.ts` |
| [L6](analise-comportamentos-legado.md#login-moodle-vincula-por-usuario-email) | Com o Moodle ligado, quem tinha lá o mesmo usuário ou e-mail entrava na conta de outra pessoa (inclusive a "admin"). Agora o vínculo automático só vale para conta sem senha própria, sem outro vínculo e ativa; e o RH não vincula sozinho a um funcionário uma conta criada pelo Moodle com o CPF dele | `Auth.php`, `MoodleAuth.php`, `EmployeeAccess.php`, `EmployeeController.php`; app novo: `autenticacao.ts`, `moodle.ts` |
| [L7](analise-comportamentos-legado.md#login-troca-senha-sem-limite) | A troca de senha bloqueia depois de 5 palpites errados da senha atual | `core/controllers/auth.php`; app novo: `rotas/conta.ts` |
| [L8](analise-comportamentos-legado.md#login-ip-compartilhado-bloqueia-todos) | 5 erros no IP do hospital não bloqueiam mais todo mundo: o IP tem teto próprio (100, configurável) e pode ser isento | `RateLimit.php`, `config/config.example.php`; app novo: `limiteLogin.ts`, `ipsIsentos.ts`, `config.ts` |
| [L9](analise-comportamentos-legado.md#login-chave-interna-2fa-no-campo-login) | Texto com ":" no login é recusado; digitar "2fa:1" não trava mais o 2º fator de ninguém | `Auth.php`, `admin.php`; app novo: `autenticacao.ts` |
| [L10](analise-comportamentos-legado.md#login-oraculo-tempo-existencia) | Login inexistente e existente respondem no mesmo tempo; o hash antigo é regravado no primeiro login certo. O resíduo (contas migradas que ainda não entraram) sai com o reenvio da senha padrão, decisão do dono (seção 7) | `Auth.php`, `EmployeeAccess.php`, `scripts/senhas-reenviar.php`; app novo: `nucleo/senhas.ts` |

### Layouts, Intranet e Aparência (falhas da especificação do piloto)

Os códigos D3, D4, D5... desta tabela são as divergências do piloto da Intranet
([`webapp/docs/piloto-intranet.md`](../webapp/docs/piloto-intranet.md#4-divergências-deliberadas), §4),
não os itens de datas da análise.

| Item | O que mudou para quem usa | Arquivos |
|---|---|---|
| D3 (CSS do layout) | O CSS adicional do layout entrava cru e podia rodar script em todo documento, inclusive na cópia pública sem login. Agora passa pelo filtro de segurança ao gravar e ao imprimir | `core/src/CssSanitizer.php`, `core/controllers/admin_layouts.php`, `core/src/DocLayout.php` |
| D4 (nomes de fonte) | Nomes de fonte só com letras, números, espaço e hífen, e escapados na impressão | `DocLayout.php`, `admin_layouts.php` |
| D5 (cabeçalho, rodapé e capa) | Sanitizados também na impressão, não só ao gravar o layout | `DocLayout.php` |
| D8 (salvar ao mesmo tempo) | Criar, salvar e restaurar documento numa transação: dois salvamentos simultâneos viram duas versões, sem erro 500 | `modules/intranet/pages/editor.php`, `history.php` |
| D9 (restaurar com layout excluído) | Não dá mais erro 500 nem trava o documento: cai no layout padrão | `history.php` |
| D18 (escape de surrogate) | O filtro da Aparência não dá mais erro 500 com esse escape | `CssSanitizer.php` |
| Fontes no editor | O editor monta o CSS das fontes com o nome limpo, também para layouts antigos | `assets/core/doc-editor.js` |
| D21 (barra do editor) | A barra de ferramentas fica no alto da folha e não cobre mais a primeira linha | `assets/core/doc-editor.css` |
| D22 (fonte de nome composto) | Reabrir um documento em Times New Roman e salvar sem mexer não perde mais a fonte nem cria versão | `assets/core/doc-editor.js` |
| CSS da Aparência | O filtro da Aparência fecha os disfarces de endereço externo (`u\rl(`, `@\import`, `image-set(`) e passa a filtrar também ao servir; a tela avisa quando o CSS gravado é alterado | `CssSanitizer.php`, `core/src/Branding.php`, `core/controllers/admin_appearance.php`; app novo: `packages/documentos/src/sanitizarCss.ts` |
| R68 (capa sob o cabeçalho, 09/12/2026) | Na capa com um layout que tem cabeçalho ou rodapé (o "Padrão A4 (retrato)" tem os dois), o título da capa ficava embaixo do cabeçalho. Agora o conteúdo da capa começa abaixo do cabeçalho, com o mesmo respiro de 4 mm das outras folhas, e termina acima do rodapé — na tela, na impressão e no PDF, na Intranet, no módulo Documentos e na capa do Planejamento. Num layout de capa "degenerado" (menos de 40 mm de folha livre), a capa fica como antes, com o título por baixo do cabeçalho | `core/src/DocLayout.php`; app novo: `packages/documentos/src/renderizar.ts` |
| D24 (variável do layout num atributo, 09/12/2026) | Um link do timbrado montado com `{{titulo}}` (ou um estilo com `{{autor}}`) usava o valor sem conferir: um documento intitulado `javascript:...` rodava script no papel, inclusive na cópia pública sem login (PHP 8.4). Agora o atributo é conferido de novo depois da troca e sai se não passar | `core/src/DocLayout.php`, `core/src/HtmlSanitizer.php` |
| D25 (`image-set()` no estilo, 09/12/2026) | Estilo com `image-set()`, `cross-fade()`, `element()`, `image()`, `src()` ou `data:` buscava imagem de terceiros (ou uma imagem enorme) no navegador de quem lia. Agora o estilo sai inteiro; o editor nunca gera isso | `core/src/HtmlSanitizer.php` |
| pdf-04 (link longo, 09/12/2026) | Link ou palavra muito longa sem espaço alargava a folha impressa e cortava à direita TODAS as linhas. Agora quebra no fim da linha | `core/src/DocLayout.php`; app novo: `packages/documentos/src/conteudoCss.ts`, `renderizar.ts` |
| pdf-05 (cabeçalho alto, 09/12/2026) | Com margem + cabeçalho (ou rodapé) acima de ¼ da página, da 2ª folha em diante o texto saía por cima do cabeçalho (ou por baixo do rodapé). Agora fica entre os dois em todas as folhas, quando sobram ao texto pelo menos 40 mm por folha | `core/src/DocLayout.php`; app novo: `renderizar.ts` |
| R31 (abrir e salvar sem mexer, 09/12/2026) | Abrir um documento e salvar sem mudar nada não cria mais versão por causa da ordem das cores, fontes e tamanhos que o editor escreve — com texto colado do Google Docs (cor e fundo no mesmo trecho) ou formatado pela barra em qualquer ordem (por exemplo, cor no texto todo e depois tamanho na 1ª palavra). Antes, a primeira reabertura (ou toda reabertura, no caso de cor e fundo) gravava uma versão sem ninguém ter mudado nada — na Intranet, na capa, em Documentos e nos Comunicados do RH. O texto aparece igual; o que muda é o histórico, que para de crescer à toa. Documentos gravados antes desta versão podem ganhar uma versão na primeira vez que forem abertos e salvos sem mexer (só uma). Corrigido junto no app novo, com a mesma lógica | `assets/core/doc-editor.js`, `assets/documentos/doc-form.js`, `modules/intranet/pages/editor.php`; app novo: `apps/web/src/componentes/editor/quill.ts`, `EditorDeDocumento.tsx` |
| Formato com o cursor parado (09/12/2026) | Escolher negrito, uma cor ou um tamanho sem selecionar nada (para a próxima letra sair formatada) e salvar logo em seguida gravava junto um marcador invisível do editor; ao reabrir, ele virava um espaço comum (às vezes dois espaços entre as palavras) e salvar sem mexer criava uma versão. Agora o marcador não é gravado e, num documento que já o tenha, some ao abrir, sem deixar espaço (a primeira vez que um documento assim é salvo, grava uma versão, só uma). O defeito existia também na produção. Corrigido junto no app novo | `assets/core/doc-editor.js`; app novo: `quill.ts` |
| Salvar mais rápido na Intranet e em Documentos (09/12/2026) | O cálculo do HTML a gravar (o do R31, acima) era feito duas vezes por editor a cada salvar; agora, uma. Num documento grande (2000 parágrafos formatados), a página fica parada cerca de 1,3 s ao salvar, e não 2,5 s; nos documentos de uso comum, menos de meio segundo | `assets/core/doc-editor.js` |
| D22 na edição (09/12/2026) | Com uma fonte de nome composto (Times New Roman, Courier New, Segoe UI, Trebuchet MS) ou um tamanho como "10.5pt", pintar ou formatar uma palavra não tira mais a fonte do resto do parágrafo. Antes, isso acontecia na hora, no editor, e o documento era gravado sem a fonte naquele trecho | `assets/core/doc-editor.js`; app novo: `quill.ts` |
| Barra do editor (web-09, 09/12/2026) | Os botões e seletores da barra do editor têm nome em português para o leitor de tela ("Fonte do trecho", "Cor do texto", "Alinhamento"...), cada cor é anunciada pelo nome ("Vermelho", "Azul claro"), os níveis de título aparecem como "Título 1…4" (antes "Heading 1…4") e a caixa de link está em português. Os mesmos nomes do app novo | `assets/core/doc-editor.js`, `assets/core/doc-editor.css` |

### Defeitos parecidos, achados e corrigidos nas mesmas rodadas

| Item | O que mudou para quem usa | Arquivos |
|---|---|---|
| Validade do treinamento | 31/08/2027 + 6 meses dava 02/03/2028; agora 29/02/2028 (a mesma regra de D1/D2). O evento "Vencimento" na agenda não dá mais erro 500 | `TrainingController.php`, `ExpirationController.php` |
| RH × Moodle | Conta criada pelo Moodle com o CPF de um funcionário novo não é mais vinculada sozinha a ele quando o RH cria o acesso (entregava a ficha e as vacinas a quem tinha a senha do Moodle) | `EmployeeAccess.php`, `EmployeeController.php` |
| IPs isentos no app novo | `::/0` ou `::ffff:10.9.9.0/24` isentavam todos os IPv4 no app novo (no PHP, não) | `webapp/apps/api/src/nucleo/ipsIsentos.ts` |
| Consultas de produção | A consulta de permissões parava no bloco 2 com erro de collation na MariaDB 10.11 | `sql/consultas/*.sql` (`SET NAMES ... COLLATE utf8mb4_unicode_ci`) |
| Próxima revisão de documento controlado (09/12/2026) | Validade 31/08/2027 + 6 meses dava 02/03/2028; agora 29/02/2028 (a regra do D1). Validade do ano 0 (`0000-00-00`), que a tela aceitava, é recusada: "Data de validade inválida." | `modules/documentos/controllers/documents.php`, `core/src/Datas.php` |
| Painel e Indicadores da manutenção (09/12/2026) | O gráfico "OS por mês" repetia um mês e sumia com outro nos dias 29 a 31; a tabela dos últimos 6 meses dos Indicadores mostrava 7 linhas, a primeira com só parte do mês. Agora os dois partem do dia 1 e mostram os 5 meses anteriores e o atual | `modules/manutencao/pages/dashboard.php`, `indicators.php` |
| Painel do RH, vencimentos por mês (09/12/2026) | O mesmo defeito nos 6 meses seguintes; agora parte do dia 1 e a contagem vai até o fim do 6º mês, como os rótulos | `modules/rh/app/controllers/DashboardController.php`, `models/Expiration.php` |
| Férias pedidas no Meu espaço (09/12/2026) | Gozo começando em 29/02 sem o período aquisitivo informado gravava o início do período em 01/03 do ano anterior; agora 28/02 | `modules/rh/app/controllers/VacationController.php` |

Os quatro últimos são da mesma família do D1/D2, achados de passagem e
corrigidos com a aprovação do dono ("Corrija os erros achados"). A conta de
meses de calendário ficou num lugar só, `core/src/Datas.php`
(`Vaccine::addMonths` e `calcNextDate` passaram a usá-la, sem mudar nenhum
caso do golden). O que já foi gravado com o estouro é listado pelos blocos 5
a 7 de `sql/consultas/datas-producao.sql` e tem correção opcional em lote
(seção 6, passo 3). Detalhes e a varredura do resto do sistema em
[datas, §7](correcoes-datas-producao.md#7-estouros-de-mês-achados-de-passagem-09122026).

### Achados da navegação com usuários de teste (09/12/2026)

Na preparação da versão para testes, o navegador percorreu todas as telas que
cada usuário de teste alcança (portal PHP e app novo), enviando os
formulários. Estes oito defeitos já existiam na produção e foram corrigidos,
com a aprovação do dono ("Corrija os erros achados"):

| Item | O que mudou para quem usa | Arquivos |
|---|---|---|
| Documentos, Dashboard | Os cartões **Indicadores** e **Ações abertas**, o link dos planos de ação e os nomes dos indicadores fora da meta levavam a telas que exigem a permissão de indicadores ou de planos de ação: todo funcionário com o acesso padrão via os cartões e caía em "Acesso negado". Agora, sem a permissão, os números continuam no Dashboard, mas sem link | `modules/documentos/views/dashboard/index.php` |
| RH, clicar em "RH" | Quem tem permissões do RH mas não o Dashboard nem a Minha Área (a CCIH com as vacinas, a enfermagem com escalas e agenda) clicava em "RH" e recebia "Acesso negado". Agora o RH abre na primeira tela do menu lateral que a pessoa pode ver (Funcionários, Escalas, Vacinas...). Pedir o Dashboard pelo endereço, sem a permissão, continua dando "Acesso negado" | `modules/rh/index.php` |
| RH, ficha do funcionário | O botão **Usuário na administração central** aparecia para o RH e levava a "Acesso negado" (a tela de usuários é só do administrador global). Agora só o administrador global vê o botão | `modules/rh/app/views/employees/_access.php` |
| RH, Agenda | A página pedia ao CDN um arquivo de estilo que não existe (`fullcalendar@6.1.11/index.global.min.css`; a versão 6 traz o visual dentro do script): um erro 404 a cada abertura, sem efeito visível. O pedido foi tirado | `modules/rh/app/views/schedules/index.php` |
| RH, Departamentos | Criar um departamento com um nome que já existe (ou renomear outro para ele) estourava a regra de nome único do banco e mostrava "Erro interno". Agora aparece "Já existe um departamento com este nome." e nada é gravado; maiúsculas e minúsculas contam como o mesmo nome, como no banco. Renomear com o nome vazio mostra "Nome é obrigatório." | `modules/rh/app/controllers/DepartmentController.php` |
| Manutenção, Estoque | Excluir uma peça já usada em OS apagava primeiro as movimentações de estoque dela e só depois tentava apagar a peça; como a peça estava ligada a uma OS, essa parte falhava ("Não foi possível concluir a operação. Tente novamente.") e a peça ficava no estoque **sem as entradas e saídas**. Agora a peça usada em OS é recusada antes de qualquer exclusão, com o motivo e a saída ("Esta peça já foi usada em ordens de serviço e não pode ser excluída. Para tirá-la de uso, edite a peça e mude a situação para Inativo."). A peça sem uso sai junto com as movimentações, de uma vez só: se algo falhar no meio, nada é apagado | `modules/manutencao/pages/stock.php` |
| Meu espaço, Notas | Uma nota com uma cor fora da paleta abria sem nenhuma cor marcada, e salvar deixava "Undefined array key" no `php_errors.log` (a nota era salva, sem cor). O aviso não acontece mais. O ambiente de testes passou a semear as notas com uma cor da paleta | `modules/meu/pages/notas.php`, `scripts/ambiente-testes.php` |
| Editor (PHP e app novo), tamanho "8pt" | As listas de fonte e de tamanho da barra não tinham opção padrão: ao abrir, o tamanho mostrava a primeira opção da lista ("8pt") com o texto em 11pt, e depois de escolher um tamanho num trecho o rótulo ficava nele em qualquer lugar do texto. Agora as duas listas começam por **Padrão** (a fonte e o tamanho do documento), marcado onde o trecho não tem formato próprio; escolher **Padrão** tira o formato do trecho. Os dois editores continuam gravando o mesmo HTML. Vale para a Intranet, Documentos, Comunicados do RH e o app novo | `assets/core/doc-editor.js`; app novo: `apps/web/src/componentes/editor/quill.ts` |

Testes: `webapp/apps/api/test/diferencial/php-navegacao.test.ts` (14 casos,
PHP de verdade) e `webapp/apps/web/e2e/barra-do-editor.spec.ts` (os dois
editores no navegador). Os dois falham no código anterior e passam no novo.
No roteiro: DOC-33, RH-08, RH-49, ADM-31, MAN-18, DOC-15 e INT-10.

**Na produção (depois de publicar):** peças que alguém tentou excluir antes
desta versão podem ter ficado sem as movimentações, e não há como
recuperá-las sem backup. Consulta somente leitura para achar as peças usadas
em OS que ficaram sem nenhuma movimentação (pode haver falso positivo: peça
cadastrada sem nenhuma entrada ou saída). Passe a lista à manutenção, que
confere o saldo de cada uma na tela:

```sql
SELECT p.id, p.name, p.quantity
  FROM man_parts p
 WHERE EXISTS (SELECT 1 FROM man_os_parts op WHERE op.part_id = p.id)
   AND NOT EXISTS (SELECT 1 FROM man_stock_movements m WHERE m.part_id = p.id);
```

### Achados do ensaio do roteiro de testes (10/12/2026)

Antes de entregar a versão, os 310 casos do roteiro foram executados no
navegador, no ambiente de testes montado pelo guia, como um testador faria.
Estes defeitos foram achados e corrigidos (o dono pediu "Corrija os erros
achados"). Todos já existiam na produção (`c9c8ac2`), inclusive a capa vazia
de Documentos: o editor da capa já estava lá desde `7e93fee` (09/09/2026) e
gravava o parágrafo vazio `<p><br></p>`, que a impressão não tratava como
vazio. Documentos atuais com capa escolhida e conteúdo vazio podem estar
imprimindo a capa em branco na produção (a versão nova corrige também esses,
ao imprimir):

| Item | O que mudou para quem usa | Arquivos |
|---|---|---|
| **Chat: nenhuma mensagem nova era enviada** | O programa do chat tinha duas funções com o mesmo nome (`parseDate`); a segunda, que devolve um número, substituía a primeira, que devolve uma data. Ao teclar Enter, o envio parava com o erro "d.getFullYear is not a function": o texto sumia do campo e **nada era enviado**. Vem de `2c89a41` e está na produção. Agora a segunda função tem nome próprio e as mensagens saem | `assets/chat/chat.js` |
| Barra do portal | Com muitos módulos (o administrador vê todos), a barra do alto passava da tela de 1366 a 1600 px e o sino e o menu do nome (Administração, Sair) ficavam fora da tela. Agora só a lista de módulos rola | `assets/core/app.css` |
| Administração, permissões de um administrador global | A ficha mostrava tudo marcado (o efetivo do papel). Desmarcar e salvar gravava a retirada, mas a caixa voltava marcada e não havia como desfazer pela tela; a retirada passava a valer se ele deixasse de ser administrador. Agora a ficha mostra e muda as permissões individuais e dos grupos (as que valem sem o papel), e a mensagem continua dizendo que, enquanto ele for administrador global, nada muda | `core/src/Perms.php` (`effectiveIgnoringAdmin`), `core/controllers/admin.php` |
| Aparência, saudação | A ajuda dizia que `{nome}` vira o primeiro nome; o sistema (como na produção) põe o nome completo, e `{primeiro_nome}` põe o primeiro. A ajuda foi corrigida; o que a página inicial mostra não mudou | `core/controllers/admin_appearance.php` |
| RH, busca de funcionário pelo CPF | Buscar o CPF como a tela mostra (com pontos e traço) não achava ninguém, porque o CPF é gravado só com os números. Agora a busca compara só os dígitos (na lista de funcionários e na busca do topo do RH) | `modules/rh/app/controllers/EmployeeController.php`, `SearchController.php` |
| RH, ficha "na aba Vacinas" | O endereço com `#tabVacinas` (o link do painel de vacinas e o "voltar" de um registro) abria a ficha na aba Dados: o script rodava antes de o Bootstrap carregar. Agora abre na aba Vacinas | `modules/rh/app/views/employees/show.php` |
| RH, Agenda | A janela do compromisso mostrava o tipo como gravado ("reuniao"); agora mostra o nome ("Reunião") | `modules/rh/app/views/schedules/index.php` |
| Minha Área e páginas públicas do RH no celular | Com um nome de hospital comprido, o nome no alto não quebrava linha e a página ficava mais larga que o celular (rolava para o lado). Agora o nome quebra (Minha Área, vagas, privacidade e acompanhamento de denúncia; o canal de denúncias continua sem nenhum registro de quem o usa) | `modules/rh/app/views/my/_top.php`, `privacy/index.php`, `public_recruitment/*.php`, `complaints/track.php` |
| Meu espaço, Notas | O campo é de texto simples, mas a nota era mostrada sem as quebras de linha (virava uma linha só), e a cada edição o "&" aparecia como "&amp;" no campo (e "&amp;amp;" ao salvar). A ajuda prometia negrito, listas e links. Agora as linhas aparecem como foram digitadas, o "&" continua "&" e a ajuda diz que é texto simples. A gravação continua passando pelo filtro de HTML (nada muda contra código malicioso) | `modules/meu/pages/notas.php` |
| Documentos, capa com o conteúdo vazio | Escolher uma capa e deixar o **Conteúdo da capa** vazio gravava o parágrafo vazio do editor (`<p><br></p>`), e a capa saía em branco, sem o modelo de capa do layout. Agora vale como vazio, ao gravar e ao imprimir (inclusive documentos gravados assim antes), e salvar sem mexer num documento assim não registra versão nova. A Intranet já tratava assim | `modules/documentos/controllers/documents.php`, `includes/html_sanitizer.php` |
| Documentos, indicador recusado ao salvar | Uma fórmula recusada ao salvar (por exemplo `* 1.000`) devolvia o formulário **em branco**: nome, variáveis, fórmula e meta se perdiam. Agora o formulário volta com o que a pessoa preencheu, para corrigir só a fórmula (também na edição) | `modules/documentos/controllers/indicators.php` |
| Manutenção, painel "Técnicos Ativos" | Contava a situação `active`, que não existe no cadastro (disponível, ocupado, de folga, inativo): dava sempre 0. Agora conta quem não está inativo | `modules/manutencao/pages/dashboard.php` |

Testes: `webapp/apps/api/test/diferencial/php-ensaio-roteiro.test.ts` (PHP de
verdade, 10 casos) e `php-ensaio-navegador.test.ts` (o PHP aberto no
Chromium, 6 casos: chat, barra em 1366/1440/1600 px, aba pelo endereço e
celular). No código anterior, 13 dos 15 casos de correção falham (os outros
dois são de controle: a barra em 1600 px e o `php_errors.log` vazio).
No roteiro: CHAT-02, ADM-13, ADM-16, RH-03, RH-14, RH-33, RH-50, MEU-09,
DOC-16, DOC-20, MAN-01 e MAN-19.

**Na produção:** nenhuma consulta é necessária. As mensagens que as pessoas
tentaram mandar pelo chat antes desta versão não foram gravadas e não há
como recuperá-las.

### Canal de denúncias: o que a revisão de segurança mudou na tela (10/12/2026)

A revisão de segurança desta versão (achado `seguranca-lgpd-06`) mostrou
que a resposta do denunciante pela tela de acompanhamento era gravada com o
segundo exato, e que a sessão de quem acompanhava logado guardava a marca do
acompanhamento. Os dois podiam ser cruzados com o que o sistema grava ao
segundo (auditoria, último acesso, sessão) e dizer quem denunciou. A
correção mudou o que aparece na tela:

| Item | O que mudou para quem usa | Arquivos |
|---|---|---|
| Resposta do denunciante | É gravada com a hora cortada (`HH:00:00`), como a abertura, e aparece **só com a data, sem hora**, na tela da comissão ("Denunciante · dd/mm/aaaa") e no acompanhamento ("Você · dd/mm/aaaa"); a notificação à comissão também fica com a hora cortada. As mensagens da comissão continuam com data e hora | `modules/rh/app/models/Complaint.php`, `modules/rh/app/views/complaints/show.php`, `modules/rh/app/views/complaints/track.php` |
| Ordem da conversa | Passou a seguir a ordem de gravação (o número da mensagem), porque a hora cortada não serve para ordenar | `modules/rh/app/models/Complaint.php` |
| "Aguardando resposta da comissão" | É calculado pelas mensagens do denunciante depois da última mensagem da comissão (e não mais pela hora da resposta), para continuar certo com a hora cortada | `modules/rh/app/models/Complaint.php` |
| Falhas no acompanhamento | O contador de tentativas erradas (que deixa cada nova tentativa mais lenta) saiu da sessão e foi para o cookie `den_falhas` do próprio navegador, que some em 15 minutos; o limite por endereço de internet continua. Uma marca antiga na sessão é apagada | `modules/rh/app/controllers/ComplaintController.php` |

O anonimato por estrutura continua: a mensagem do denunciante é gravada sem
usuário (`user_id` NULL), sem endereço de internet e sem registro na
auditoria. Testes: `tests/ambiente/testar.php` (seção "tela": hora cortada
na resposta e na notificação, nenhuma sessão com marca do acompanhamento,
ordem da conversa e "aguardando resposta"). No roteiro: RH-44 (passos 5 e
6). **Na produção:** nenhuma consulta é necessária; as respostas gravadas
antes desta versão continuam com o segundo exato no banco e passam a
aparecer só com a data.

### E-mail desligado: o log sem o destinatário (11/12/2026)

A conferência final do porte de Documentos (parte 1) achou, no
`php_errors.log` do cron de Documentos, linhas "Mailer desabilitado — e-mail
para <endereço> não enviado (<assunto>)". Com o envio de e-mail desligado,
**toda** mensagem passa por esse ramo do `Core\Mailer::sendDetailed`, e o
log guardava o e-mail de cada funcionário e o título de cada documento
avisado. A linha continua (para saber que algo deixou de sair), sem os dois:
"Mailer desabilitado — e-mail não enviado (Administração > E-mail)."
Arquivo: `core/src/Mailer.php`. Teste:
`webapp/apps/api/test/diferencial/php-mailer-log.test.ts` (falha com a linha
antiga). Detalhes em `webapp/docs/porte-documentos.md`, §21.5 (F2).

Com o mesmo critério, os outros dois registros que levavam o destinatário:
o `sendMail` da Manutenção, quando o `mail()` falha ("sendMail failed to
&lt;endereço&gt;", agora "sendMail: mail() falhou — e-mail não enviado."), e
o `Mailer` do RH com destinatário inválido ("destinatário inválido —
&lt;o que foi digitado&gt;", em geral um e-mail quase certo de alguém; agora
"Mailer: destinatário inválido — e-mail não enviado."). Arquivos:
`modules/manutencao/config.php` e `modules/rh/app/helpers/Mailer.php`; os
dois casos estão no mesmo teste, que falha com as linhas antigas. **Na
produção:** nenhuma consulta é necessária; um `php_errors.log` antigo pode
ter essas linhas, e apagá-lo (ou rodar o rodízio do log) as remove.

E a falha do SMTP (22/12/2026; PDN6 de `webapp/docs/porte-nucleo.md`): o
`Core\Mailer` gravava "SMTP falhou [&lt;código&gt;]: &lt;mensagem&gt;", e a
mensagem traz a resposta do servidor, que costuma repetir o endereço
recusado ("550 5.1.1 &lt;endereço&gt;: Recipient address rejected"). Agora
o log leva só o código ("SMTP falhou [DESTINATARIO_RECUSADO].") ou, numa
falha inesperada, só o tipo do erro; a mensagem completa continua no
resultado (tela de teste do e-mail e `mail_queue.last_error`). Arquivo:
`core/src/Mailer.php`; o caso está no mesmo teste, com o servidor SMTP falso
dos testes, e falha com a linha antiga. **Na produção:** o mesmo do
parágrafo acima para o `php_errors.log` antigo.

### Correções urgentes da migração total (12/12/2026)

Até a virada para o app novo, o PHP só recebe correção urgente de segurança,
LGPD ou perda de dado
([`webapp/docs/migracao-total.md`, §10, item 5](../webapp/docs/migracao-total.md#10-decisões-do-dono)).
Os cinco candidatos que o levantamento da migração achou foram corrigidos no
PHP, cada um com teste de regressão contra o PHP de verdade (falha no código
anterior pelo motivo do item e passa no novo, no 8.3 e no 8.4). Uma
verificação independente conferiu cada um; o que ela achou também foi
corrigido, com teste. Nenhuma correção toca o canal de denúncias nem reduz o
anonimato dele.

#### U1 — QR do 2FA gerado por serviço externo

**O problema.** A tela "Senha e 2FA" mostrava o QR como imagem de
`api.qrserver.com`, com a URI `otpauth://` na URL. Ao abrir a etapa de
configuração, o navegador mandava a esse serviço o segredo do TOTP, o e-mail
da pessoa e o nome do portal, mesmo para quem digitava a chave, porque a
imagem carregava sozinha. A página também carregava o Bootstrap e os ícones
do CDN (`cdn.jsdelivr.net`), sem conferência de integridade, com o segredo na
tela.

**A correção.**

- O QR é desenhado na própria página pela biblioteca qrcode-generator 1.4.4
  (MIT), guardada sem alteração em `assets/core/vendor/qrcode-generator-1.4.4/`
  e servida pela mesma origem, com `assets/core/twofa-qr.js` (sem script
  inline nem `eval`: cabe numa CSP `script-src 'self'`). O PHP não tem CSP, e
  nada precisou ser afrouxado. Sem JavaScript, a tela mostra a chave para
  digitar. O gerador em PHP de `modules/manutencao/lib/qrcode.php`
  (`man_qr_svg`) também serviria, no servidor; não foi usado para não ligar o
  núcleo a um arquivo de módulo durante o congelamento.
- Na tela "Senha e 2FA", o Bootstrap 5.3.2 e os Bootstrap Icons 1.11.3 vêm de
  cópias em `assets/core/vendor/` (os mesmos arquivos do CDN, pela opção
  `vendor_local` do `Core\Layout::render`), e a fonte da web do Google, se
  escolhida na Aparência, não é carregada nela. A página que mostra o segredo
  não pede nada a outro host.
- Cada arquivo de terceiros foi baixado do registro do npm e conferido contra
  o `dist.integrity` publicado; a procedência e o passo a passo para conferir
  de novo estão no `ORIGEM.txt` de cada pasta.
- Um segredo em configuração gerado pela tela antiga, que ficou na sessão (a
  sessão sobrevive à publicação), é descartado: não aparece de novo nem pode
  ser ativado (a chave da sessão passou de `2fa_setup_secret` para
  `2fa_setup_local`). A ativação grava `{"qr":"local"}` na auditoria
  (`2fa.enable`).

**Arquivos:** `core/controllers/auth.php`, `core/src/Layout.php`,
`core/views/layout.php`, `assets/core/twofa-qr.js` e as pastas
`assets/core/vendor/qrcode-generator-1.4.4/`, `bootstrap-5.3.2/` e
`bootstrap-icons-1.11.3/`.

**Teste:** `webapp/apps/api/test/diferencial/php-2fa-qr-local.test.ts`, com o
leitor de QR `test/apoio/lerQr.ts`: a página não cita host nenhum além da
origem e, no navegador, não pede nada a outro host; o QR desenhado decodifica
para a URI do `Core\Totp`, e o código tirado dele ativa o 2FA; o segredo
pendente da tela antiga não volta nem ativa; os arquivos de terceiros, no
repositório e servidos, têm o SHA-256 conferido. As sessões do PHP do teste
ficam numa pasta temporária, apagada no fim.

**Na produção:** todo segredo ativado pela tela antiga passou pelo serviço
externo. `sql/consultas/2fa-qr-externo-producao.sql`, só leitura, conta e
lista por id as contas com 2FA ativo cuja última ativação não tem a marca da
tela nova, administradores primeiro. Não depende de hora nem de fuso e pode
rodar a qualquer tempo depois da publicação. Cada pessoa resolve em "Senha e
2FA": Desativar (com o código atual) e Configurar de novo. Até lá o 2FA
continua valendo; o risco é de quem tiver o segredo e a senha. O e-mail
também foi a esse terceiro: registrar como transferência de dado pessoal a
terceiro, para a avaliação de LGPD. Não há script que grave: forçar a
desativação em massa é decisão do dono.

**O que resta:** as outras telas do PHP continuam carregando o Bootstrap e os
ícones do CDN, sem SRI (nenhuma mostra o segredo do 2FA; servir os arquivos
localmente em todas mexe em todas as telas, fora do congelamento). O app novo
tem de gerar o QR localmente também
([migração total, N1](../webapp/docs/migracao-total.md#n1-login-sessão-e-2fa-com-perfil-troca-e-recuperação-de-senha)).

#### U2 — Auditoria do cadastro de funcionários com dado pessoal

**O problema.** Cadastrar, editar, excluir e anonimizar (LGPD) um funcionário
gravava em `audit_log` a linha inteira, antes e depois: nome, CPF,
nascimento, telefone, e-mail, endereço e observações. Trocar o CPF gravava o
antigo e o novo (`employee_access.rename`). Em volta da ficha, o mesmo com
texto sobre a pessoa: a edição de vencimento (o título do vencimento do
conselho leva o conselho e o número), o cadastro de férias (observações) e o
de pontos (motivo). E a anonimização deixava o conselho e o número no título
do vencimento do conselho e no compromisso da agenda que o espelha. Depois da
anonimização, o dado pessoal continuava no banco.

**A correção.** A auditoria segue o formato que o resto do sistema já usa para
LGPD: só a ação, os ids e os **nomes** dos campos (`{"campos": [...]}`):

- no cadastro, os campos preenchidos; na edição, os que mudaram; na
  anonimização, os que ela apaga; na exclusão, só o id;
- na troca de login, `{"employee_id": N, "campos": ["username"]}`;
- na edição de vencimento, nas férias e nos pontos,
  `{"employee_id": N, "campos": [...]}`.

A anonimização troca o título do vencimento do conselho por "Conselho
Regional" (também na agenda) e tira o número do conselho de qualquer
vencimento ou compromisso da pessoa (`Lgpd::limparConselho`). O que aparece
para quem usa as telas não mudou.

**Arquivos:** `modules/rh/app/helpers/AuditLog.php`, `Lgpd.php` e
`EmployeeAccess.php`; os controladores `EmployeeController.php`,
`ExpirationController.php`, `VacationController.php` e `ScoreController.php`
de `modules/rh/app/controllers/`.

**Teste:** `webapp/apps/api/test/diferencial/php-rh-auditoria.test.ts`, com
PHP de verdade: cadastra, edita, desliga, anonimiza e exclui funcionários
fictícios (um deles com conselho, renovação do vencimento, férias com
observação e pontos com motivo) e confere que nenhum valor pessoal fica na
auditoria inteira (de todos os módulos), nem no vencimento e na agenda.
Também o script e a consulta, com linhas no formato antigo e um funcionário
já anonimizado pela rotina antiga, e o script contra um banco errado.

**Na produção:** as linhas antigas continuam com o dado pessoal. Primeiro,
`sql/consultas/rh-auditoria-producao.sql`, só leitura e sem mostrar o
conteúdo:

- bloco 1: as linhas com dado pessoal, por entidade e ação;
- bloco 2: quantos funcionários já anonimizados ainda aparecem nelas
  (contando a troca de login e as linhas de vencimento, férias e pontos);
- bloco 3: o que sobra no formato antigo, só status (para informação);
- bloco 4: os vencimentos do conselho de quem já foi anonimizado que ainda
  têm o número no título.

Depois do backup, `php scripts/rh-auditoria-reescrever.php`: sem `--aplicar`
mostra só contagens e ids; com `--aplicar` reescreve as linhas (só ids e
nomes de campos) e os títulos, numa transação. Rodar de novo deve dar 0. Com
o banco errado, o script diz o motivo e sai com código 1, sem gravar.

**O que resta:** os backups anteriores guardam as linhas antigas até saírem
do rodízio. Um vencimento ou compromisso digitado à mão com o número do
conselho de quem já foi anonimizado não é achado (a ficha já apagou o
número); só o vencimento automático. O histórico da ficha
(`rh_employee_records`) não é auditoria, e a anonimização já o reescreve.

#### U3 — Limpeza do RH apagava certificados de treinamento e anexos de advertência

**O problema.** A limpeza de hora em hora do RH apagava, 24 h depois do
envio, todo arquivo da pasta de documentos que não fosse documento do
funcionário nem anexo de vencimento. Os **certificados de treinamento** e os
**anexos de advertência** ficam na mesma pasta e eram apagados; o registro
continuava apontando para um arquivo que não existe mais.

**A correção.** A limpeza considera como referência todas as colunas de
arquivo do RH (`Upload::COLUNAS_DE_ARQUIVO`, levantadas no esquema e nas
chamadas de upload), para todas as pastas varridas. Na dúvida, não apaga: se
alguma referência não puder ser lida, nada é apagado na rodada, e a saída do
cron registra; arquivo com nome que o upload do RH não gera fica e só é
contado. O arquivo órfão de verdade, com mais de 24 h, continua sendo
apagado. A rotina não lê nada do canal de denúncias.

**Arquivos:** `modules/rh/cron/cleanup.php`, `modules/rh/app/helpers/Upload.php`.

**Teste:** `webapp/apps/api/test/diferencial/php-rh-limpeza-orfaos.test.ts`:
certificado e advertência (nas duas raízes) sobrevivem, o órfão antigo é
apagado, o recente fica, o nome estranho fica e é registrado, e a falha de
leitura não apaga nada. Também o script e a consulta de produção, e o script
contra um banco errado.

**Na produção:** a perda já aconteceu para quem anexou certificado de
treinamento ou advertência. `sql/consultas/rh-arquivos-producao.sql`, só
leitura, dá o teto pelo banco (registros com mais de 24 h, com datas). No
servidor do portal, `php scripts/rh-arquivos-perdidos.php`, só leitura (não
tem `--aplicar`), conta por tabela e coluna os registros cujo arquivo não
existe mais, pelo mesmo caminho do download; com `--ids`, mostra os ids, sem
nome de pessoa nem de arquivo. Se alguma coluna não puder ser lida (banco
errado), ele avisa e sai com código 1, e o total não vale. Para recuperar,
use um pacote de backup anterior (ele inclui `storage/uploads/`):
`scripts/restore.php --restore=ID --target=<banco de teste> --files --files-dir=<pasta separada>`
extrai os arquivos à parte, para copiar só os que faltam.

**O que resta:** arquivos já apagados só voltam de backup. Arquivos antigos
com nome fora do padrão deixam de ser apagados e ficam só contados. As
pastas de vacinas, de denúncias e de anexos de comunicado continuam sem
limpeza de órfãos, como antes (sem perda de dado).

#### U4 — Pesquisa "anônima" do RH identificável pelo horário

**O problema.** Numa pesquisa anônima, a resposta (sem usuário) e a
participação (com usuário) eram gravadas no mesmo segundo, e os números das
respostas seguiam a ordem de chegada: uma consulta que cruzasse os horários
dizia quem respondeu o quê. A primeira versão da correção (resposta com data
fixa e número aleatório) deixava dois furos, achados na verificação:

- um número aleatório maior que o contador da tabela o empurrava, e a
  resposta identificada seguinte ganhava esse número + 1: o salto na
  sequência das identificadas apontava a linha anônima e a janela de
  segundos em que ela entrou;
- o script de produção escolhia as pesquisas pela marca de hoje ("anônima"),
  e deixava de fora a pesquisa respondida anônima e trocada para identificada
  depois (e mexia nas respostas com usuário de pesquisa hoje anônima).

**A correção.** Nas pesquisas anônimas:

- a resposta é gravada com a data em que a pesquisa foi criada (a mesma para
  todas, sem hora) e com número aleatório até 2^40;
- a participação guarda só o dia;
- o contador de números das respostas fica em 2^41, acima de todo número
  aleatório: a migração 023, o esquema de instalação e uma conferência no
  código antes de gravar qualquer resposta (para o caso de um `TRUNCATE`).
  As identificadas seguem em sequência, sem saltos.

Os resultados da pesquisa não mudam (médias, contagens e textos, estes agora
em ordem aleatória). A Minha Área mostra "Respondida em dd/mm/aaaa", sem
hora, nas anônimas e nas que foram respondidas quando eram anônimas. As
pesquisas identificadas continuam como eram.

**Arquivos:** `modules/rh/app/models/Survey.php`,
`modules/rh/app/controllers/SurveyController.php`,
`modules/rh/app/views/my/index.php`,
`sql/migrations/023_rh_pesquisas_anonimas_contador.sql` e `sql/modules/rh.sql`
(instalação nova).

**Teste:** `webapp/apps/api/test/diferencial/php-rh-pesquisa-anonima.test.ts`:
duas pessoas fictícias respondem em segundos diferentes e, pelo banco, não
dá para ligar resposta a pessoa (nem pelo horário, nem pela ordem dos
números); com o contador baixo, as respostas identificadas antes e depois
das anônimas ficam com números seguidos; a migração 023 põe o contador no
lugar; o script e a consulta pegam a pesquisa trocada para identificada e
não tocam a resposta com usuário. Também resultados, Minha Área, pesquisa
identificada e o script contra um banco errado.

**Na produção:** as respostas já gravadas continuam ligáveis.
`sql/consultas/rh-pesquisas-anonimas-producao.sql`, só leitura, só contagens
e ids de pesquisa:

- bloco 1: respostas sem usuário e participações com horário, quantas o
  cruzamento pelo segundo liga e quantas pesquisas;
- bloco 2: o mesmo por pesquisa, com a marca de hoje;
- bloco 3: respostas com usuário em pesquisa hoje anônima (criada
  identificada e marcada anônima depois: foram dadas identificadas);
- bloco 4: se o contador já está acima da faixa dos números anônimos.

A migração 023 entra na publicação (seção 3). Depois do backup,
`php scripts/rh-pesquisas-anonimas.php`: sem `--aplicar` só conta; com
`--aplicar` sobe o contador, se preciso, e, numa transação, trunca os
horários e embaralha os números das respostas **sem usuário**, de qualquer
pesquisa, sem tocar as respostas com usuário. Os resultados ficam iguais.
Rodar de novo deve dar 0. Com o banco errado, o script diz o motivo e sai com
código 1, sem gravar.

**O que resta:** se o log binário do banco estiver ligado, ele registra a
gravação com hora. Dois backups seguidos, comparados, mostram quais respostas
entraram entre um e outro. Em pesquisa com público muito pequeno, ou pelo
conteúdo de um texto livre, a pessoa ainda pode ser reconhecida. A
participação guarda o dia: o RH sabe quem respondeu em qual dia, mas não o
quê. Com o contador baixo (antes da migração), a primeira resposta faz o
único salto, que marca um momento mas não aponta a linha anônima. O
formulário ainda deixa trocar "anônima" e "identificada" com respostas
registradas: com esta correção a troca não deixa nada ligável, e as
respostas dadas identificadas continuam com o usuário (bloco 3); travar a
troca fica para decisão do dono.

#### U5 — XSS armazenado nos avisos de Documentos

**O problema.** O aviso do módulo saía como HTML, e a troca do indicador de um
plano de ação montava "Plano de ação vinculado a "&lt;nome&gt;"." sem
escapar: quem podia cadastrar indicador punha HTML/JS no nome, e ele rodava
no navegador de quem vinculasse um plano (o PHP não tem CSP). O mesmo padrão
na tela Indicadores: a categoria (texto livre) ia para `data-labels='…'` do
gráfico com `json_encode`, que não escapa o apóstrofo, e ganhava atributos
(`onmouseover`). E, como endurecimento, o código da variável do indicador
saía cru no exemplo da importação CSV e no testador de fórmula da edição
(pela tela só entram letras, números e `_`, mas o que veio do banco não
passa por ela).

**A correção.** `set_flash()` guarda texto e `_doc_flash_html()` escapa na
saída (`htmlspecialchars`, `ENT_QUOTES`, UTF-8). Os avisos que já eram HTML de
propósito (erros com `<br>`, modelo em `<strong>`, erro de schema) passam por
`set_flash_html()`, com os dados já escapados. O `data-labels` sai escapado
entre aspas duplas, o que também conserta o gráfico, que quebrava com uma
categoria comum com apóstrofo. O código da variável sai escapado no exemplo
da importação, e o testador de fórmula monta o campo pelo DOM
(`textContent`, `setAttribute`), não por `innerHTML`. Nomes comuns aparecem
iguais.

**Arquivos:** `modules/documentos/includes/{session,helpers}.php`,
`modules/documentos/controllers/{documents,indicators}.php` e
`modules/documentos/views/indicators/{index,import,form}.php`.

**Teste:** `webapp/apps/api/test/diferencial/php-documentos-xss-avisos.test.ts`:
nome com `<img onerror>` e aspas aparece escapado no aviso e na lista e, no
navegador, nenhum elemento é criado nem o script roda; nome comum com
acentos diz o mesmo de antes; os avisos com `<strong>` e `<br>` continuam
formatados; o `<canvas>` do gráfico só tem os atributos dele; o código de
variável com HTML, gravado direto no banco, sai como texto na importação e
no testador, e o testador continua fazendo a conta com códigos comuns; a
consulta de produção, rodada como o dono roda (cliente no padrão, nome com
acento).

**Na produção:** `sql/consultas/documentos-xss-avisos-producao.sql`, só
leitura, mostra se alguém já gravou HTML/JS no nome ou na categoria de
indicador, inclusive dos excluídos (esperado 0 e 0). Ela faz `SET NAMES
utf8mb4`, para nome e categoria com acento saírem certos. Se houver, depois
da publicação o conteúdo aparece como texto; corrija o nome pela tela e veja
quem cadastrou em `created_by`. A lista pode ter falso positivo (um
apóstrofo legítimo): é para revisar, não para apagar. Sem script que grave.

**O que resta:** um aviso montado pelo código antigo e ainda na sessão de
alguém sai escapado uma vez (mostra `<br>` literal). Efeito único e
inofensivo.

---

## 3. Migração nova e ordem

Duas migrações foram criadas:

| Ordem | Arquivo | O que faz |
|---|---|---|
| 1 (depois da 021) | [`sql/migrations/022_rh_vacinas_calendario_sorologia.sql`](../sql/migrations/022_rh_vacinas_calendario_sorologia.sql) | Acrescenta ao catálogo de vacinas o calendário por dose (`dose_schedule_days`, `dose_min_gap_days`, `dose_min_from_first_days`) e a sorologia obrigatória (`serology_required`); acrescenta o tipo de registro `esquema_previo`. Preenche só a hepatite B e o HPV do catálogo, e só se ainda não configurados. **Não apaga nem reescreve registro de funcionário.** Pode ser repetida sem erro |
| 2 (depois da 022; 12/12/2026) | [`sql/migrations/023_rh_pesquisas_anonimas_contador.sql`](../sql/migrations/023_rh_pesquisas_anonimas_contador.sql) | Sobe o contador de números (`AUTO_INCREMENT`) de `rh_survey_responses` para 2^41, acima da faixa dos números aleatórios das respostas anônimas (U4). Não mexe em linha nenhuma. Pode ser repetida sem erro |

Como aplicar: publicar o código e, logo em seguida, aplicar a migração pelo
executor de sempre (Administração > Atualizações de banco, ou
`php scripts/migrate.php`). O esperado é
`022_rh_vacinas_calendario_sorologia.sql: OK` e
`023_rh_pesquisas_anonimas_contador.sql: OK`; uma segunda execução diz
"Nada pendente". Até a migração entrar, as telas de vacina funcionam, mas
salvar o catálogo ou registrar "Esquema anterior completo" dá erro. **Não**
rodar `sql/modules/rh.sql` num banco existente: é só para instalação nova
(ele já traz as colunas novas). Detalhes: [vacinação, §3](correcoes-vacinacao-producao.md#3-publicar).

As outras áreas não precisam de migração: as correções só mudam código e
configuração.

---

## 4. Configurações novas e padrões

Sem nada configurado, valem os padrões abaixo. Os valores do `config.php`
(PHP) e do `webapp.env` (app novo) têm de ser **iguais**, porque as duas
telas de login contam na mesma tabela.

| Onde | Chave | Padrão | Para que serve |
|---|---|---|---|
| `config.php`, bloco `security` | `login_max_attempts_ip` | `100` | Teto de falhas por IP em 15 min (L8). Alto de propósito na primeira etapa, para medir |
| `config.php`, bloco `security` | `login_ip_exempt` | `[]` | IPs ou redes sem o teto do IP (ex.: o IP fixo de saída do hospital). O limite por conta continua |
| `config.php`, bloco `moodle` | `extended_username_chars` | `false` | Igual ao `extendedusernamechars` do Moodle de produção (L4) |
| `webapp.env` | `LOGIN_MAX_ATTEMPTS_IP` | `100` | O mesmo do `login_max_attempts_ip` |
| `webapp.env` | `LOGIN_IP_EXEMPT` | vazio | O mesmo do `login_ip_exempt` |
| `webapp.env` | `MOODLE_EXTENDED_USERNAME_CHARS` | `0` | O mesmo do `extended_username_chars` |
| tabela `settings` | `enf.questionario_exige_todas` | `1` | Questionário de 30 dias só com as 7 respostas (C9). `0` aceita resposta parcial |
| tabela `settings` | `enf.resultados_encerram` | `faleceu,recusou,duplicado` | Resultados de ligação que encerram a vigilância (C11) |
| catálogo de vacinas (tela) | Dia de cada dose, mínimos desde a anterior e desde a 1ª | hepatite B `0,30,180` / `0,30,60` / `0,30,120`; HPV `0,60,180` / `0,30,90` / `0,30,150` | Calendário por dose (V1, V10). Em branco = vale o prazo único "Próxima dose (dias)" |
| catálogo de vacinas (tela) | Sorologia pós-vacinal obrigatória | marcada só na hepatite B | V7, V14 |
| código (`Vaccine.php`) | `MIN_INTERVAL_GRACE_DAYS` / `SEROLOGY_AFTER_DAYS` | 4 dias / 30 dias | Tolerância antes dos mínimos (V10) e quando colher o anti-HBs (V7) |
| código (`EmployeeAccess.php`, 09/12/2026) | `REENVIO_LIMITE_TELA` | 800 contas | Acima disso, a tela do reenvio da senha padrão manda usar `scripts/senhas-reenviar.php` (cada conta custa um bcrypt de ~0,2 a 0,3 s e o teto do PHP-FPM é 300 s) |
| código (`EmployeeAccess.php`, 09/12/2026) | `REENVIO_PREFIXOS_CUSTO_12` | `$2y$12$`, `$2a$12$`, `$2b$12$` | Senhas que contam como "custo 12" e ficam fora do escopo padrão do reenvio (o bloco 7b de `login-producao.sql` repete a lista) |

A rodada de 09/12/2026 não criou chave nova no `config.php` nem no
`webapp.env`.

Modelos comentados: `config/config.example.php`, `webapp/.env.example` e
`deploy/vps/webapp/webapp.env.modelo`. Detalhes: [login, §3](correcoes-login-producao.md#3-configuração)
e [enfermagem, §4](correcoes-enfermagem-producao.md#4-configuração-decisões-da-ccih).

---

## 5. Na produção, antes de publicar

Tudo abaixo é leitura. Guardar os resultados: eles mostram o tamanho de cada
mudança e são a lista da revisão de depois.

1. **Backup do banco** (o backup diário serve).
2. **Login pelo Moodle** ([login, §2](correcoes-login-producao.md#2-antes-de-publicar)):
   - rodar os blocos 1 a 4 de `sql/consultas/login-producao.sql`;
   - no Moodle, conferir e restringir o **autocadastro por e-mail**,
     conferir **"Permitir caracteres estendidos nos nomes de usuário"**
     (`extendedusernamechars`) e o **limite de bloqueio de conta**
     (`lockoutthreshold`);
   - **revisar os vínculos já gravados** com o Moodle (blocos 3 a 3f), um a
     um, começando pelos administradores; desfazer um vínculo errado só pelo
     modelo comentado no fim do arquivo, com o SELECT de conferência antes;
   - **trocar o nome de usuário da conta "admin"** por um nome não óbvio e
     ligar a verificação em duas etapas nela (bloco 4). Depois da troca, o
     `deploy/vps/conferir-telas.sh` precisa de `--usuario <novo nome>`;
   - para saber o tamanho do reenvio da senha padrão (feito depois de
     publicar): blocos 7a e 7b do mesmo arquivo, só contagens.
3. **Permissões** ([permissões, §2](correcoes-permissoes-producao.md#2-antes-de-publicar)):
   blocos 4 a 7 de `sql/consultas/permissoes-producao.sql` e
   `php scripts/permissoes-revisar.php` (seções 1 e 2). O esperado é tudo
   vazio; confira a lista de administradores (bloco 7).
4. **Datas** ([datas, §2](correcoes-datas-producao.md#2-antes-de-publicar) e
   [§7.4](correcoes-datas-producao.md#74-na-produção)):
   `sql/consultas/datas-producao.sql`, blocos 1 a 4 (planos sem data, OS
   repetidas, datas fora da faixa) e 5 a 7 (próxima revisão de documento e
   período aquisitivo de férias gravados com o estouro de mês; documentos
   controlados com validade do ano 0 ou antes de 1900).
5. **CCIH** ([enfermagem, §2](correcoes-enfermagem-producao.md#2-antes-de-publicar)):
   `sql/consultas/enfermagem-producao.sql`, blocos 1, 2b, 6, 7 e 9. Passar
   para a CCIH quantas ligações vão voltar para a fila.
6. **Vacinação** ([vacinação, §2](correcoes-vacinacao-producao.md#2-antes-de-publicar)):
   blocos 0 a 8 de `sql/consultas/vacinacao-producao.sql`; confirmar com o
   SESMT o anti-HBs obrigatório (bloco 3) e com a CCIH os intervalos
   mínimos e as vacinas com sorologia associada (bloco 1). Se a publicação
   ainda vai demorar, deixar em branco hoje "Próxima dose (dias)" da
   hepatite B e do HPV no catálogo.
7. **Fórmulas e planejamento** ([fórmulas, §2](correcoes-formulas-planejamento-producao.md#2-antes-de-publicar)):
   bloco 1 de `sql/consultas/formulas-planejamento-producao.sql` e
   `php scripts/indicadores-recalcular.php` (seções 1 e 2) para a
   **auditoria de fórmulas**; bloco 4 (valores suspeitos de ponto de milhar);
   bloco 5 e `php scripts/planejamento-recalcular.php` sem `--aplicar`.
   **Atenção:** fórmula com número de dois separadores (`* 1.000.000`) para
   de calcular já no dia da publicação; combine a fórmula nova com o gestor
   antes.
8. **Layouts e Aparência** ([layouts, §2](correcoes-layouts-producao.md#2-antes-de-publicar-para-saber-o-tamanho)):
   blocos 1 a 5 de `sql/consultas/layouts-producao.sql` (sempre com
   `--default-character-set=utf8mb4`) e, se quiser a lista exata antes,
   `scripts/layouts-css-filtrado.php` a partir de uma cópia do commit novo.
9. **Papel (capa, faixa alta, variável em atributo, `image-set()`), opcional,
   da versão para testes:** rodar `sql/consultas/papel-producao.sql` (só
   leitura) para saber quem avisar: bloco 1, os layouts usados como capa que
   têm cabeçalho ou rodapé (com quantos documentos da Intranet e do
   Documentos usam cada um); bloco 2, os layouts com faixa acima de ¼ da
   página; bloco 3, os layouts com variável dentro de atributo no cabeçalho,
   no rodapé ou no modelo de capa, e quantos documentos (e quais ids) têm
   isso na capa própria; bloco 4, os layouts com `image-set()`/`data:` no
   estilo do cabeçalho, do rodapé ou do modelo de capa, e quantos documentos
   (e quais ids) têm isso no conteúdo ou na capa própria. Saem só ids, nomes
   de layout e contagens. Nada muda no banco.
10. **Configuração:** gravar as chaves da seção 4 no `config.php` e no
    `/etc/unificar/webapp.env`, com os mesmos valores. A versão para testes
    não criou chave nova.
11. **Correções urgentes da migração total (12/12/2026)**, para saber o
    tamanho (seção 2, ["Correções urgentes"](#correções-urgentes-da-migração-total-12122026)):
    `sql/consultas/rh-auditoria-producao.sql` (U2),
    `rh-arquivos-producao.sql` (U3), `rh-pesquisas-anonimas-producao.sql`
    (U4) e `documentos-xss-avisos-producao.sql` (U5), todas só leitura, e,
    no servidor do portal, `php scripts/rh-arquivos-perdidos.php` (U3, só
    leitura; `--ids` para recuperar do backup). A de U1,
    `2fa-qr-externo-producao.sql`, roda depois de publicar (seção 6).

---

## 6. Publicar e depois de publicar

**Publicar:** o código (PHP e app novo juntos) e, logo em seguida, as
migrações 022 e 023 (seção 3; o `publicar.sh` do VPS as aplica sozinho). Conferir o bloco 9 de `vacinacao-producao.sql` e
rodar `php scripts/vacinas-revisar.php`, guardando a saída. Não é preciso
derrubar sessões: o papel de administrador é relido a cada tela.

**Depois de publicar** (nada é corrigido sozinho; cada caso é revisto na
própria tela, com quem cuida dele):

1. **Login** ([login, §4 e §5](correcoes-login-producao.md#4-depois-de-publicar-etapa-2-calibrar-o-teto-do-ip)):
   rodar o bloco 5 uma vez por dia por algumas semanas e calibrar o teto do
   IP (etapa 2); acompanhar o bloco 6 (hashes antigos) e os blocos 3h e 3i
   (vínculos de contas do Moodle com usuário de 11 dígitos e recusas do RH);
   fazer o reenvio da senha padrão com o RH, pelo passo a passo de
   [login, §5.2](correcoes-login-producao.md#52-passo-a-passo) (prévia, aviso
   às pessoas, `REENVIAR` na tela ou o script, acompanhamento pelos blocos 7b
   e 7c).
2. **Permissões: revisar as negações do "Meu espaço"** ([permissões, §4](correcoes-permissoes-producao.md#4-depois-de-publicar-revisar-as-negações-do-meu-espaço-decisão-14)):
   blocos 1 a 3 e a seção 3 do `permissoes-revisar.php`; corrigir pessoa por
   pessoa pela ficha de permissões (não por SQL).
3. **Datas** ([datas, §3](correcoes-datas-producao.md#3-depois-de-publicar-revisão-com-cada-setor) e
   [§7.4](correcoes-datas-producao.md#74-na-produção)):
   editar os planos sem data, cancelar OS repetidas e corrigir as datas
   fora da faixa, com a manutenção e o RH. Estouros de mês: corrigir em
   "Editar" os documentos com validade do ano 0 (bloco 7); a correção do que
   já foi gravado com o estouro (blocos 5 e 6) é opcional (1 a 3 dias de
   diferença), um documento por vez em "Editar" ou em lote com
   `sql/consultas/datas-corrigir-revisao-documentos.sql` e
   `datas-corrigir-periodo-ferias.sql`: um arquivo por vez, no cliente
   interativo do MariaDB, com backup antes; cada um só grava com `COMMIT`
   digitado.
4. **CCIH: revisar os registros antigos** ([enfermagem, §3](correcoes-enfermagem-producao.md#3-depois-de-publicar-revisão-com-a-ccih)):
   sinais de 60/90 dias que agora aparecem em vermelho, retornos "realizados"
   sem contato, contatos só com tentativa, questionários incompletos, óbitos
   e duplicados.
5. **Vacinação: revisão e ajustes do catálogo** ([vacinação, §4](correcoes-vacinacao-producao.md#4-depois-de-publicar-revisão-com-rh-sesmt-e-ccih)):
   sorologias "reagente" sem comprovante, sorologia pendente, não
   respondedores, doses antes do intervalo mínimo, dT com esquema anterior,
   datas impossíveis. **Catálogo:** trocar os intervalos para as semanas do
   CDC se a CCIH preferir; preencher "Sorologia associada" onde couber;
   separar a dengue em "Qdenga" (2 doses) e "Butantan-DV" (1 dose); o
   recálculo das validades antigas (D2) é opcional.
6. **Fórmulas: corrigir e recalcular** ([fórmulas, §4](correcoes-formulas-planejamento-producao.md#4-depois-de-publicar)):
   corrigir cada fórmula listada, conferir com
   `php scripts/indicadores-recalcular.php --indicador=ID` e só então gravar
   com `--aplicar` (com backup); os valores digitados com ponto de milhar
   (F7) são corrigidos pela tela de lançamento; o progresso dos planos pode
   ser recalculado de uma vez com `planejamento-recalcular.php --aplicar`.
7. **Layouts** ([layouts, §3](correcoes-layouts-producao.md#3-depois-de-publicar)):
   `php scripts/layouts-css-filtrado.php`; abrir e salvar os layouts
   listados; destravar os documentos travados pelo erro antigo (bloco 3), um
   por vez, pelo modelo comentado; abrir e salvar a Aparência se ela avisar.
8. **Estoque da manutenção (versão para testes):** rodar a consulta das peças
   usadas em OS que ficaram sem movimentações (seção 2, "Achados da
   navegação") e passar a lista à manutenção.
9. **Editor e papel (versão para testes):** nada a rodar. A correção do
   editor é só no JavaScript e no CSS, que o navegador baixa de novo sozinho
   depois da publicação (o `core_asset()` põe a data do arquivo no endereço,
   `?v=<filemtime>`; o Quill do CDN não mudou). As versões a mais que já
   existem no histórico ficam como estão: são cópias do mesmo texto, não
   perdem nada, e apagar histórico não é desejável. Trechos que já perderam a
   fonte de nome composto (D22 na edição) foram gravados assim; a correção não
   os devolve. A capa e a impressão mudam sem tocar nos documentos gravados.
10. **Correções urgentes da migração total (12/12/2026)** (seção 2,
    ["Correções urgentes"](#correções-urgentes-da-migração-total-12122026)),
    cada uma depois do backup:
    - **U1:** `sql/consultas/2fa-qr-externo-producao.sql` lista por id as
      contas com o segredo do 2FA exposto; avisar cada pessoa para
      desativar e configurar de novo em "Senha e 2FA" (administradores
      primeiro);
    - **U2:** `php scripts/rh-auditoria-reescrever.php`, sem `--aplicar`
      para ver, com `--aplicar` para reescrever; rodar de novo dá 0;
    - **U3:** recuperar do backup os arquivos que `rh-arquivos-perdidos.php
      --ids` apontar;
    - **U4:** conferir o bloco 4 da consulta (contador acima da faixa) e
      rodar `php scripts/rh-pesquisas-anonimas.php`, sem e com `--aplicar`;
    - **U5:** corrigir pela tela o que a consulta listar (esperado: nada).

### Marcador de cursor do editor (consulta opcional)

Conteúdo já gravado com o marcador de cursor do Quill não é mexido no banco:
o marcador (um caractere invisível, U+FEFF) não aparece na tela, no papel nem
no PDF, e sai sozinho na próxima vez que alguém abrir e salvar o documento
(com uma versão nova, uma vez). Para saber quantos documentos têm o marcador
(só a contagem; nenhum texto sai na tela), consulta somente leitura:

```sql
-- Quantos documentos guardam o marcador de cursor do Quill (somente leitura).
SELECT 'intra_documents' AS tabela, COUNT(*) AS com_marcador
  FROM intra_documents WHERE content_html LIKE '%ql-cursor%' OR cover_html LIKE '%ql-cursor%'
UNION ALL
SELECT 'doc_documents', COUNT(*)
  FROM doc_documents WHERE content_html LIKE '%ql-cursor%' OR cover_html LIKE '%ql-cursor%'
UNION ALL
SELECT 'rh_announcements', COUNT(*)
  FROM rh_announcements WHERE body_html LIKE '%ql-cursor%';
```

---

## 7. Decisões tomadas por padrão (para confirmar)

Onde a análise mandava levar à CCIH ou ao SESMT, a opção recomendada foi
implementada, configurável quando deu, com o padrão mais conservador. Cada
uma está detalhada no documento da área.

**Com a CCIH** ([enfermagem, §5](correcoes-enfermagem-producao.md#5-decisões-tomadas-por-padrão-confirmar-com-a-ccih)):

- C9: as 7 respostas são obrigatórias (`enf.questionario_exige_todas`).
- C11: óbito, recusa e duplicado encerram a vigilância, também num retorno
  de 60/90 dias (`enf.resultados_encerram`); "número incorreto" não encerra;
  o duplicado conta nos indicadores até ser excluído.
- C10: o marco é a data da cirurgia + 30, 60 ou 90 dias (o "Ligar a partir
  de" da ficha), e não + 29; um segundo questionário substitui o primeiro.
- C12: a data da cirurgia vai até o fim do ano que vem; contato, tentativa,
  retorno e diagnóstico têm de estar entre a cirurgia e hoje.
- C6: sinais de 60/90 dias dão alerta também em cirurgia sem prótese.
- C14 e o prazo de 30 ou 90 dias: não mudaram; a CCIH confere na nota
  técnica vigente da ANVISA.

**Com a CCIH e o SESMT** ([vacinação, §5](correcoes-vacinacao-producao.md#5-decisões-tomadas-por-padrão-para-o-dono-confirmar-com-a-ccih-e-o-sesmt)):

- V10: intervalos mínimos em meses do PNI (hepatite B 30/60/120 dias, HPV
  30/90/150), tolerância de 4 dias; a próxima dose respeita também o mínimo
  desde a 1ª. As semanas do CDC ficam a uma edição do catálogo.
- V7: anti-HBs obrigatório ligado para a hepatite B, colhido a partir de 30
  dias depois da última dose; desligável no catálogo.
- V7, ponto em aberto: **um anti-HBs reagente em qualquer momento continua
  dando "Em dia"**, mesmo feito antes da última dose (comportamento antigo,
  mantido porque é também como se registra a imunidade natural). A
  alternativa é aceitar o reagente só depois do esquema quando há doses.
- V14: "não respondedor" = sorologia não reagente depois de 2 esquemas
  completos.
- V8: a ficha recusa sorologia em vacina sem sorologia associada.
- V13: "Esquema anterior completo" é um registro próprio, um por vacina.
- D2: as validades já gravadas não são recalculadas (o script é opcional).

**Do dono** (área de cada documento):

- Login: `extended_username_chars` desligado, como o padrão do Moodle
  (confirmar no Moodle de produção); o portal não recusa conta do Moodle
  com usuário de 11 dígitos (a proteção ficou no RH, que também recusa
  vincular sozinho conta sem senha do portal); sob tentativas simultâneas, a
  reserva pode bloquear um pouco antes, nunca depois.
- **L10, decidido pelo dono (09/12/2026):** até o primeiro login certo de
  cada pessoa, a conta migrada com hash antigo (custo 10) ainda respondia
  mais rápido. Das opções (a) aceitar, (b) completar o tempo e (c) trocar a
  senha com o RH, o dono escolheu a (c) para todos de uma vez: "As senhas
  vamos reenviar, mantendo a mesma lógica de cpf e data de nascimento."
  Reenvio em massa da senha padrão (usuário = CPF, senha = nascimento
  `ddmmaaaa`, troca obrigatória), pela aba "Acessos dos funcionários" ou
  `scripts/senhas-reenviar.php`, em
  [login, §5](correcoes-login-producao.md#5-depois-de-publicar-hashes-de-outro-custo-l10-e-reenvio-da-senha-padrão).
  Por padrão (para confirmar): o escopo recomendado pega só quem não tem
  bcrypt de custo 12 (`$2a$12$` e `$2b$12$` de outros sistemas contam como
  custo 12 e ficam de fora); administradores globais, desligados, afastados,
  login diferente do CPF e nascimento inválido ficam sempre de fora e são
  tratados à mão. Quem não é administrador global entra como qualquer
  funcionário, mesmo com permissões amplas num módulo (operadores do RH, da
  CCIH...). Se a conta de quem executa está na lista, a sessão dele continua
  e o sistema pede a senha nova dele na hora.
- Datas, estouros de mês (09/12/2026): a validade de documento com ano de 1
  a 1899 (ano digitado com 2 dígitos, família do D11) continua aceita; só o
  ano 0 passou a ser recusado. A correção em lote das férias só mexe no que
  o portal calculou (pelo texto da solicitação); na dúvida, não mexe
  ([datas, §7.5](correcoes-datas-producao.md#75-decisões-tomadas-por-padrão-para-o-dono-confirmar)).
- Datas: a faixa 1900–2100 vale para todas as datas da manutenção; no RH,
  uma data inválida forjada num campo opcional da edição grava vazio, sem
  aviso (a alternativa é recusar com mensagem nos 14 controladores).
- Fórmulas e planejamento: ação cancelada sai da conta (P3); com alguma
  ação no plano, o progresso continua sendo a média só das ações; meta,
  tolerância e referência externa ainda leem "1.000" como 1.
- Permissões: a ficha muda só o que foi mexido; promover vale na hora; o
  código iguala maiúsculas ASCII e espaço no fim, mas **não acento** (uma
  linha acentuada gravada por SQL fica sem efeito; o script de revisão a
  aponta).
- Aparência: o filtro roda ao servir, então um CSS legítimo com barra
  invertida (`.md\:flex`) muda no dia da publicação (bloco 5 da consulta de
  layouts mostra se há).

**Da versão para testes (09 e 10/12/2026)** — a lista numerada (DP-01 a DP-49),
com quem confirma cada uma e em que caso do roteiro ela aparece, está nas
[notas da versão, §7](notas-da-versao.md#7-decisões-tomadas-por-padrão-precisam-do-aval-de-quem-usa)
e no [índice do roteiro](roteiro-de-testes/README.md#decisões-para-confirmar-durante-o-teste):

- **Capa (R68):** o conteúdo da capa começa depois da margem + altura do
  cabeçalho + 4 mm e termina antes do rodapé − 4 mm (a mesma conta das folhas
  do corpo); cabeçalho com altura 0 ocupa a altura do próprio conteúdo. Capa
  sem cabeçalho nem rodapé não muda. O texto que não couber no espaço menor
  fica cortado no pé da capa, como antes no pé da folha. Layout de capa
  degenerado (margens + cabeçalho e rodapé com altura fixa deixando menos de
  40 mm na folha da capa, a mesma conta do corpo): a capa fica como antes, com
  o texto por baixo do cabeçalho — melhor que uma capa sem título.
- **Faixa acima de ¼ (pdf-05):** a correção vale só quando sobram ao corpo
  pelo menos 40 mm por folha; abaixo disso o papel fica como antes (o
  cadastro do app novo avisa). Cabe menos texto por folha nesses layouts.
- **Atributo com variável (D24):** o atributo que não passa no filtro depois
  da troca sai inteiro (o link fica sem destino), como em qualquer outro
  caminho do sanitizador; não há mensagem na tela.
- **Sem CSP no papel do PHP:** não acrescentada nesta versão (o papel tem
  script em linha e a barra usa `onclick`); as duas correções acima fecham os
  caminhos achados.
- **Documento antigo (R31):** pode ganhar uma versão a mais na primeira vez
  que for aberto e salvo sem mexer (uma vez só); as versões repetidas antigas
  ficam no histórico.
- **Achados da navegação:** sem a permissão, os cartões do Dashboard de
  Documentos mostram os números sem link (em vez de sumir); peça usada em OS
  não pode ser excluída (tirar de uso = situação Inativo); nome de
  departamento compara sem maiúsculas e minúsculas, como o banco.
- **Cópia anonimizada da produção:** por padrão, **não** é usada; depende do
  aceite do dono aos riscos de
  [`ambiente-de-testes.md`, §4.6](ambiente-de-testes.md#46-riscos-que-sobram-o-dono-precisa-aceitar)
  (DP-39) e de uma verificação independente do anonimizador redesenhado em
  10/12/2026 e corrigido de novo no fechamento (caminho do trabalho);
  manter a opção B nesta versão ou retirá-la é a DP-44.

---

## 8. Goldens regenerados e por quê

O golden nunca foi editado à mão. Para cada caso que mudou, há uma entrada
em `tests/caracterizacao/excecoes.json` (`aprovado_por: "dono do sistema"`,
`aprovado_em: "2026-12-07"`, referência à âncora do item): **328 casos** —
`enf_alerta` 55, `enfermagem` 113, `formula` 35, `manutencao` 86, `perms` 25,
`planejamento` 3 e `vacina` 11. Em 10/12/2026 entraram mais 18
(`aprovado_em: "2026-12-10"`: `enfermagem` 6 e `vacina` 12), da soma de dias
negativos ([correcoes-php84.md, item 1](correcoes-php84.md#1-somar-dias-negativos)):
**346 ao todo**.

Só um golden foi regenerado, o de **`vacina`**, duas vezes, com a aprovação
do dono para esta rodada:

| Quando | Por quê | Antigo × novo |
|---|---|---|
| 08/12/2026 (vacinação) | O alvo passou a ler as colunas novas do catálogo (migração 022), o que muda a **entrada** de 1.994 casos, e 4 ids passaram a depender de "hoje". Mudança de entrada e de id não cabe em `excecoes.json` (item D12) | 2.291 → 2.573 casos; dos 2.287 ids que continuam, 437 mudaram a saída (D2, D6, V1, V2, V7, V8, V10); 4 ids viraram 24 (um por data); 262 casos novos |
| 08/12/2026 (revisão final) | Três casos **novos** para a próxima dose quando o catálogo tem os mínimos mas não o calendário (V10). Caso novo não cabe em exceção | 2.573 → 2.576; nenhum caso mudou, nenhum sumiu; a saída corrigida dos 3 novos está em `excecoes.json` |

Os outros seis goldens não foram regenerados. A regra para as próximas
correções (decisão 37) está em
[`tests/caracterizacao/README.md`](../tests/caracterizacao/README.md#comportamentos-que-parecem-bug-registrados-não-corrigidos).

---

## 9. O que ficou de fora, e por quê

- **Itens que a análise mandou não mexer no PHP:** "Corrigir só no TS" (D3,
  D4, D5 do `calcNextDate`, D7, D8, V3, V6, C5, P2) entram só no porte;
  "Manter como está" (V5, C2, P1, PM3, PM8) e "Só documentar" (D12, V4, V11,
  V12, C3, C14, F4, PM2) não mudam código. V11 (dengue) se resolve no
  catálogo.
- **Decisão 38** (regra no banco para permissão individual só valer 0 ou 1):
  opcional e não aprovada; não foi feita.
- **Pendentes de decisão:** o anti-HBs reagente antes do fim do esquema (V7),
  a mensagem para data forjada no RH, a validade de documento com ano de 1
  a 1899, as escolhas do reenvio da senha padrão e da versão para testes
  (seção 7) e o uso da cópia anonimizada da produção. O resíduo do L10 foi
  decidido em 09/12/2026 (reenvio da senha padrão, seções 1 e 7). Durante os
  testes, cada setor confirma as suas pelo
  [índice do roteiro](roteiro-de-testes/README.md#decisões-para-confirmar-durante-o-teste).
- **Intranet, defeitos comuns aos dois lados:** o cabeçalho da capa sobre o
  conteúdo dela (R68) e a versão criada ao abrir e salvar sem mexer (R31)
  saíram desta lista: foram **corrigidos nos dois lados ao mesmo tempo em
  09/12/2026**, como a especificação do piloto mandava, com a paridade de
  impressão conferida (seção 2, tabela "Layouts, Intranet e Aparência"). O
  que sobra fica em
  [`webapp/docs/piloto-intranet.md`](../webapp/docs/piloto-intranet.md), §11:
  - **Espaços ao reabrir no editor (nos dois lados):** o espaço no fim ou no
    começo de uma linha e dois espaços seguidos não voltam ao reabrir (o
    Quill os limpa como se fosse um colar); abrir e salvar sem mexer um
    documento assim grava uma versão, uma vez só. Fica para uma próxima
    rodada, nos dois lados juntos (§11, item 27 do piloto).
  - **Documentos antigos e outros navegadores (R31):** um documento gravado
    antes desta versão, formatado pela barra em certas ordens ou salvo logo
    depois de escolher um formato com o cursor parado, grava uma versão na
    primeira vez que é aberto e salvo sem mexer (só uma). A correção foi
    medida no Chromium (o motor do Chrome e do Edge); no Firefox não foi
    testada (§11, item 16 do piloto).
- **Defeitos antigos vistos nos testes, não corrigidos nesta versão:** o
  leitor da Intranet que vê e abre rascunhos (decisão do dono) e o documento
  novo em 8pt num layout sem fonte padrão ("Técnicos Ativos" sempre 0, que
  estava nesta lista, foi corrigido no ensaio do roteiro)
  ([`ambiente-de-testes.md`, §13](ambiente-de-testes.md#13-defeitos-conhecidos-não-são-desta-versão)).
- **Operações na produção:** nenhuma foi executada aqui; viraram consultas
  somente leitura e passos (seções 5 e 6).

---

## 10. Limitações

- **PHP 8.3 × 8.4:** até a rodada de 09/12/2026, tudo rodou só no PHP 8.3
  desta máquina. Na versão para testes, um **PHP 8.4.28** compilado do
  código-fonte oficial (com as extensões que o portal usa) rodou as mesmas
  verificações (`php -l` sem nenhum aviso de recurso descontinuado; 626
  visitas como administrador, lado a lado com o 8.3, sem nenhum erro, aviso
  ou nota causado pelo 8.4; os 15 scripts de linha de comando e o cron sem
  erro), e as diferenças achadas foram corrigidas em 10/12/2026
  ([correcoes-php84.md](correcoes-php84.md)): arredondamento do `round()`,
  percentuais dos painéis, soma de dias negativos, o sanitizador com HTML
  malformado, endereço vazio, parâmetro de rota em lista e o `ob_flush`.
  Hoje o 8.3 e o 8.4 dão a **mesma saída em todos os casos** dos 7 alvos de
  caracterização; no 8.4, o `verificar.php` só acusa o cabeçalho de versão
  do gabarito (gerado no 8.3), diz isso no resumo e sai com código 1, de
  propósito. Regenerar o gabarito no 8.4 é a decisão DP-38 das notas. **Na
  produção (8.4)** isso aparece assim: percentuais exatamente no meio
  arredondam para cima (23 de 40 calibrações, 57,5%, mostrava 57% e passa a
  58%; um plano com 40,5% mostrava 40% e passa a 41%). O 8.4 conferido é o
  compilado aqui; o PHP da hospedagem ou do VPS pode ter outra versão de
  biblioteca, o que o teste de fumaça do `deploy/vps` e o roteiro de testes
  (no mesmo PHP da produção) cobrem. Detalhes:
  [notas da versão, §6.1](notas-da-versao.md#61-php-84-a-versão-da-produção).
- **Dados fictícios:** as verificações usaram bancos locais com dados
  sintéticos e um Moodle falso. O volume real de cada mudança só aparece nas
  consultas da seção 5.
- **Moodle de produção:** a trava de conta e os caracteres aceitos no nome
  de usuário dependem da configuração do Moodle de produção, que não foi
  conferida aqui (seção 5, passo 2).
- **Navegador:** o editor e a impressão foram conferidos no Chromium
  (Chrome/Edge). No Firefox, a faixa alta (pdf-05) depende do
  `box-decoration-break: clone` na célula da tabela, e a forma que o editor
  grava (R31) pode ser outra; nada disso foi testado.
- **Papel, o que ficou como estava:** o cartaz de aniversariantes do RH troca
  as variáveis dele (`{{nome}}`, `{{foto}}`...) depois da sanitização, com
  `strtr`, como o DocLayout fazia (valores escapados, modelo só de quem
  administra o cartaz); a capa do Planejamento usa o `cover_html` do layout
  sem passar pelo sanitizador na saída (a gravação do layout sanitiza).
- **Capa com cabeçalho em fluxo** (sem altura no cadastro) maior que a folha:
  o conteúdo da capa vai para fora dela e a capa fica sem texto (antes, o
  texto aparecia por baixo do cabeçalho). A altura em fluxo só se sabe no
  navegador; o remédio é dar uma altura ao cabeçalho no cadastro do layout.
- **Cadastro de layouts do PHP** não avisa quando as margens e as alturas
  deixam menos de 40 mm para o texto (nem nas folhas do corpo nem na capa);
  só o do app novo avisa (D26), e a conta dele usa o tamanho de página do
  próprio layout — um layout de capa usado num documento de outro tamanho
  pode ficar degenerado sem aviso (a capa fica como antes, sem sumir).
- **Ambiente de testes:** a opção com dados fictícios foi conferida pelo teste
  automático (`tests/ambiente/testar.php`: semeador, telas, navegador e
  anonimizador). O anonimizador da cópia da produção foi reprovado três vezes
  por verificações independentes (o deslocamento das datas de cada pessoa
  sempre se refazia a partir da própria cópia) e foi redesenhado: o histórico
  das pessoas sai inteiro, a ficha ganha datas sorteadas e número interno
  novo, toda coluna de data tem uma classe, e um teste de atacante
  (`tests/ambiente/atacante.php`) tenta todos os caminhos já demonstrados
  sem recuperar nada (contra o script anterior, recupera). Uma quarta
  verificação independente achou o caminho do **trabalho** (a conta do
  técnico, com o número da produção, nos chamados que ele atendeu, com o dia
  e a hora, refazia a escala 12x36 e as férias e o atestado dele; o mesmo
  nas limpezas, no histórico dos documentos e nas conversas diretas). No
  fechamento, a conta de quem fez o trabalho passou a sair de todo registro
  de trabalho (regra `conta_do_trabalho`), o dia do trabalho ficou só com o
  mês (classe `mes`, também no número do chamado), as conversas diretas
  saem e uma coluna de conta nova faz o script recusar; o teste de atacante
  ganhou o caminho (contra o script anterior, acha as 6 ausências fictícias
  pela conta, 6 pelo papel e 2 pelo número do chamado; depois, nenhuma). Ele
  só foi conferido com dados fictícios e ainda espera uma verificação
  independente: até lá, não usar com os testadores
  ([`ambiente-de-testes.md`, §4.1](ambiente-de-testes.md#41-quando-faz-sentido)).

---

## 11. Arquivos alterados

**PHP do legado:** `core/src/Auth.php`, `MoodleAuth.php`, `RateLimit.php`,
`Perms.php`, `CssSanitizer.php`, `DocLayout.php`, `Branding.php`,
`Datas.php` (novo, 09/12/2026);
`core/controllers/auth.php`, `admin.php`, `admin_layouts.php`,
`admin_appearance.php`; `assets/core/doc-editor.js`, `doc-editor.css`;
`assets/documentos/formula.js`; `modules/documentos/includes/formula.php`,
`controllers/indicators.php`, `controllers/documents.php` e as telas de
indicador; `modules/enfermagem/lib.php`,
`pages/paciente.php`, `editar.php`, `importar.php`, `relatorio.php`;
`modules/intranet/pages/editor.php`, `history.php`;
`modules/manutencao/config.php` e as telas `maintenance.php`,
`calibration.php`, `equipment.php`, `service_orders.php`, `cleaning.php`,
`dashboard.php`, `indicators.php`;
`modules/planejamento/lib.php`; `modules/rh/app/models/Vaccine.php`,
`models/Expiration.php`, `helpers/Sanitize.php`, `helpers/EmployeeAccess.php`,
`helpers/ReenvioSenhaRecusado.php` (novo), os controladores
`VaccineController`, `EmployeeController`, `ShiftController`,
`TrainingController`, `ExpirationController`, `EmployeeAccessController`,
`DashboardController`, `VacationController`, `admin_panel.php`, as telas de
vacina, a aba "Acessos dos funcionários" (`views/admin/access.php` e
`access_reenvio.php`, nova) e os campos de data do RH, e
`cron/check_vaccines.php`.

**Banco:** `sql/migrations/022_rh_vacinas_calendario_sorologia.sql`,
`sql/migrations/023_rh_pesquisas_anonimas_contador.sql` (12/12/2026) e
`sql/modules/rh.sql` (instalação nova).

**Versão para testes (09 e 10/12/2026):** `core/src/DocLayout.php`,
`core/src/HtmlSanitizer.php`, `assets/core/doc-editor.js`, `doc-editor.css`,
`assets/documentos/doc-form.js`, `modules/intranet/pages/editor.php`,
`modules/documentos/views/dashboard/index.php`, `modules/rh/index.php`,
`modules/rh/app/views/employees/_access.php`,
`modules/rh/app/views/schedules/index.php`,
`modules/rh/app/controllers/DepartmentController.php`,
`modules/manutencao/pages/stock.php`, `modules/meu/pages/notas.php`;
`sql/consultas/papel-producao.sql`; os scripts do ambiente de testes
`scripts/ambiente-testes.php`, `scripts/_ambiente.php` e
`scripts/anonimizar-copia.php`, com o teste `tests/ambiente/` (`testar.php`,
`atacante.php`, `moodle-falso.php`, `navegador.mjs`, `apoio-conferir.php`); no app novo,
`packages/documentos/src/{renderizar,conteudoCss,sanitizarHtml,layout,variaveis}.ts`,
`packages/shared/src/intranet/{mensagens,layouts}.ts`,
`apps/api/src/nucleo/documentos/carga.ts`,
`apps/api/src/modulos/intranet/{papel,rotas}.ts`, `apps/api/src/rotas/layouts.ts`,
`apps/web/src/componentes/editor/quill.ts`, `EditorDeDocumento.tsx` e os
testes `apps/api/test/diferencial/{documentos-papel,documentos-papel-chromium,documentos-sanitizador,intranet-impressao,intranet-fluxos,php-navegacao}.test.ts`,
`apps/api/test/integracao/{intranet-carga,intranet-rotas}.test.ts`,
`apps/api/test/unidade/carga.test.ts`, `packages/documentos/test/tempo.test.ts`,
`apps/web/e2e/interoperacao-php.spec.ts` e `apps/web/e2e/barra-do-editor.spec.ts`.
Canal de denúncias (revisão de segurança): `modules/rh/app/controllers/ComplaintController.php`,
`models/Complaint.php`, `views/complaints/show.php` e `track.php`. E-mail desligado sem o
destinatário no log (11/12/2026): `core/src/Mailer.php`; os outros dois
registros com o destinatário: `modules/manutencao/config.php` e
`modules/rh/app/helpers/Mailer.php`. O teste dos
links e âncoras de todos os documentos: `apps/api/test/unidade/docs-ancoras.test.ts`.
Documentos novos: [`notas-da-versao.md`](notas-da-versao.md),
[`ambiente-de-testes.md`](ambiente-de-testes.md) e
[`roteiro-de-testes/`](roteiro-de-testes/README.md).

**Correções urgentes da migração total (12/12/2026):** U1:
`core/controllers/auth.php`, `core/src/Layout.php`, `core/views/layout.php`,
`assets/core/twofa-qr.js` e `assets/core/vendor/` (pastas novas
`qrcode-generator-1.4.4/`, `bootstrap-5.3.2/` e `bootstrap-icons-1.11.3/`,
cada uma com `ORIGEM.txt`). U2: `modules/rh/app/helpers/AuditLog.php`,
`Lgpd.php`, `EmployeeAccess.php`, `controllers/EmployeeController.php`,
`ExpirationController.php`, `VacationController.php` e `ScoreController.php`.
U3: `modules/rh/cron/cleanup.php` e `modules/rh/app/helpers/Upload.php`. U4:
`modules/rh/app/models/Survey.php`, `controllers/SurveyController.php`,
`views/my/index.php`, a migração 023 e `sql/modules/rh.sql`. U5:
`modules/documentos/includes/session.php`, `helpers.php`,
`controllers/documents.php`, `indicators.php` e as telas
`views/indicators/index.php`, `import.php` e `form.php`. Testes (no
`webapp/apps/api/test/`): `diferencial/php-2fa-qr-local.test.ts`,
`php-documentos-xss-avisos.test.ts`, `php-rh-auditoria.test.ts`,
`php-rh-limpeza-orfaos.test.ts` e `php-rh-pesquisa-anonima.test.ts`, o leitor
de QR `apoio/lerQr.ts` e, em `apoio/servidorPhp.ts`, a pasta de sessões
própria de cada servidor de teste (opção `sessoesProprias`) e o
`ClientePhp.cookie()`.

**Consultas e scripts de produção:** `sql/consultas/*.sql` (de 09/12/2026,
os blocos 7a a 7c de `login-producao.sql`, os blocos 5 a 7 de
`datas-producao.sql` e os novos `datas-corrigir-revisao-documentos.sql` e
`datas-corrigir-periodo-ferias.sql`, que só gravam com `COMMIT` digitado; de
12/12/2026, os somente leitura `2fa-qr-externo-producao.sql`,
`documentos-xss-avisos-producao.sql`, `rh-auditoria-producao.sql`,
`rh-arquivos-producao.sql` e `rh-pesquisas-anonimas-producao.sql`),
`scripts/indicadores-recalcular.php`, `planejamento-recalcular.php`,
`vacinas-revisar.php`, `permissoes-revisar.php`, `layouts-css-filtrado.php`,
`senhas-reenviar.php` (novo, 09/12/2026; só grava com `--aplicar`) e, de
12/12/2026, `rh-auditoria-reescrever.php` e `rh-pesquisas-anonimas.php` (só
gravam com `--aplicar`) e `rh-arquivos-perdidos.php` (só leitura).

**App novo (`webapp/`):** `apps/api/src/config.ts`,
`nucleo/autenticacao.ts`, `limiteLogin.ts`, `ipsIsentos.ts`, `moodle.ts`,
`senhas.ts`, `permissoes.ts`, `rotas/entrada.ts`, `conta.ts`, `layouts.ts`;
`packages/documentos` (filtro de CSS, layout, papel) e
`packages/shared/src/intranet`; os testes em `apps/api/test` e
`apps/web/e2e`.

**Testes:** `tests/caracterizacao/excecoes.json`, `golden/vacina.json`,
`alvos/vacina.php`; no `webapp/`, os diferenciais contra o PHP vivo
(`login-*.test.ts`, `permissoes.test.ts`, `documentos-*.test.ts`,
`php-correcoes-integracao.test.ts`, `php-revisao-final.test.ts` e
`php-completude.test.ts`, este com as telas que não têm caso no golden: C7,
C8, C9, C12, C13, D9, D10/D11, V8, V9, F6, F7, PM1 e PM7; de 09/12/2026,
`php-senhas-reenvio.test.ts` e `php-meses.test.ts`), o teste
`test/unidade/docs-ancoras.test.ts` (links entre os documentos de correção) e
o e2e de interoperação com o PHP (D21, D22).

**Configuração e documentos:** `config/config.example.php`,
`webapp/.env.example`, `deploy/vps/webapp/webapp.env.modelo`,
`deploy/vps/README.md`, `deploy/vps/nginx/unificar.conf` e
`deploy/vps/provisionar.sh` (a pasta `/etc/unificar/nginx-acesso.d/` da
restrição de rede da TI, obrigatória no VPS de testes e vazia na produção;
conferida pelo `deploy/vps/ensaio/ensaio-local.sh testar`); os documentos de produção de cada área, este
documento, a nota no topo de `analise-comportamentos-legado.md`,
`tests/caracterizacao/README.md`, `webapp/docs/arquitetura.md` e
`webapp/docs/piloto-intranet.md`.
