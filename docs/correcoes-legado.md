# Correções do legado em PHP: resumo para o dono

**Data:** 09/12/2026. As correções são de 07/12/2026, dia da decisão do
dono, com os ajustes das rodadas de integração, de revisão e de completude de
08/12/2026 e a rodada de 09/12/2026 (reenvio da senha padrão, que decide o
L10, e os estouros de mês achados de passagem).
**Decisão do dono (07/12/2026):** "O login do Moodle pode ficar ligado em
produção. Corrija todos os erros de php."
**Decisão do dono (09/12/2026):** "As senhas vamos reenviar, mantendo a mesma
lógica de cpf e data de nascimento. Corrija os erros achados, quero uma versão
pronta para testes."
**De onde vêm os itens:** [`analise-comportamentos-legado.md`](analise-comportamentos-legado.md),
tabela da seção 2 e decisões da seção 4. Os códigos (D1, V1, C6, F2, PM1,
L6...) levam à explicação de cada item lá.
**Limitação principal:** tudo foi testado em PHP 8.3, mas a produção roda
PHP 8.4 (ver a [seção 10](#10-limitações)).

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
- **Uma migração nova**, `022_rh_vacinas_calendario_sorologia.sql`, só para a
  vacinação. Ela não apaga nem reescreve registro de funcionário.
- **Golden de caracterização:** 328 casos aprovados em `excecoes.json`, em 7
  alvos. Só o golden de `vacina` foi regenerado (seção 8).
- **O que o dono precisa fazer:** rodar as consultas de antes da publicação,
  ajustar o `config.php` e o `webapp.env`, publicar o código, aplicar a
  migração e fazer as revisões de depois (seções 5 e 6), incluindo o
  reenvio da senha padrão combinado com o RH, e confirmar com a CCIH e o
  SESMT as decisões tomadas por padrão (seção 7).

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

---

## 3. Migração nova e ordem

Só uma migração foi criada:

| Ordem | Arquivo | O que faz |
|---|---|---|
| 1 (depois da 021) | [`sql/migrations/022_rh_vacinas_calendario_sorologia.sql`](../sql/migrations/022_rh_vacinas_calendario_sorologia.sql) | Acrescenta ao catálogo de vacinas o calendário por dose (`dose_schedule_days`, `dose_min_gap_days`, `dose_min_from_first_days`) e a sorologia obrigatória (`serology_required`); acrescenta o tipo de registro `esquema_previo`. Preenche só a hepatite B e o HPV do catálogo, e só se ainda não configurados. **Não apaga nem reescreve registro de funcionário.** Pode ser repetida sem erro |

Como aplicar: publicar o código e, logo em seguida, aplicar a migração pelo
executor de sempre (Administração > Atualizações de banco, ou
`php scripts/migrate.php`). O esperado é
`022_rh_vacinas_calendario_sorologia.sql: OK`; uma segunda execução diz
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
9. **Configuração:** gravar as chaves da seção 4 no `config.php` e no
   `/etc/unificar/webapp.env`, com os mesmos valores.

---

## 6. Publicar e depois de publicar

**Publicar:** o código (PHP e app novo juntos) e, logo em seguida, a
migração 022 (seção 3). Conferir o bloco 9 de `vacinacao-producao.sql` e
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

---

## 8. Goldens regenerados e por quê

O golden nunca foi editado à mão. Para cada caso que mudou, há uma entrada
em `tests/caracterizacao/excecoes.json` (`aprovado_por: "dono do sistema"`,
`aprovado_em: "2026-12-07"`, referência à âncora do item): **328 casos** —
`enf_alerta` 55, `enfermagem` 113, `formula` 35, `manutencao` 86, `perms` 25,
`planejamento` 3 e `vacina` 11.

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
  a mensagem para data forjada no RH e a validade de documento com ano de 1
  a 1899 (seção 7). O resíduo do L10 foi decidido em 09/12/2026 (reenvio da
  senha padrão, seções 1 e 7).
- **Intranet, defeitos comuns aos dois lados:** o cabeçalho da capa sobre o
  conteúdo dela (R68) e a ordem de cor e fundo invertida a cada abertura
  do editor (R31). A especificação do piloto manda corrigir no PHP e no app
  novo **ao mesmo tempo**, com a paridade de impressão conferida nos dois;
  corrigir só o PHP faria o mesmo documento imprimir diferente conforme a
  tela. Ficam para o piloto ([`webapp/docs/piloto-intranet.md`](../webapp/docs/piloto-intranet.md), §11).
- **Operações na produção:** nenhuma foi executada aqui; viraram consultas
  somente leitura e passos (seções 5 e 6).

---

## 10. Limitações

- **PHP 8.3 × 8.4:** todos os testes rodaram no PHP 8.3 desta máquina; a
  produção roda PHP 8.4, que não está disponível aqui. Os pontos mais
  prováveis de diferença são o arredondamento (`round()`, item P1) e as
  mensagens de data do PHP. Antes de confiar no golden em produção, rodar
  `php tests/caracterizacao/verificar.php --manter` num PHP 8.4 e seguir a
  seção "Versão do PHP" do README de caracterização.
- **Dados fictícios:** as verificações usaram bancos locais com dados
  sintéticos e um Moodle falso. O volume real de cada mudança só aparece nas
  consultas da seção 5.
- **Moodle de produção:** a trava de conta e os caracteres aceitos no nome
  de usuário dependem da configuração do Moodle de produção, que não foi
  conferida aqui (seção 5, passo 2).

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

**Banco:** `sql/migrations/022_rh_vacinas_calendario_sorologia.sql` e
`sql/modules/rh.sql` (instalação nova).

**Consultas e scripts de produção:** `sql/consultas/*.sql` (10 arquivos;
de 09/12/2026, os blocos 7a a 7c de `login-producao.sql`, os blocos 5 a 7 de
`datas-producao.sql` e os novos `datas-corrigir-revisao-documentos.sql` e
`datas-corrigir-periodo-ferias.sql`, que só gravam com `COMMIT` digitado),
`scripts/indicadores-recalcular.php`, `planejamento-recalcular.php`,
`vacinas-revisar.php`, `permissoes-revisar.php`, `layouts-css-filtrado.php` e
`senhas-reenviar.php` (novo, 09/12/2026; só grava com `--aplicar`).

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
`deploy/vps/README.md`; os documentos de produção de cada área, este
documento, a nota no topo de `analise-comportamentos-legado.md`,
`tests/caracterizacao/README.md`, `webapp/docs/arquitetura.md` e
`webapp/docs/piloto-intranet.md`.
