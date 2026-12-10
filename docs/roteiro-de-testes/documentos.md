# Roteiro de testes — Documentos (qualidade)

Versão para testes de 09/12/2026. Para a Qualidade, a CCIH, a enfermagem e
quem dá ciência de documentos. Não é preciso saber programar.

O módulo **Documentos** guarda os documentos do hospital: os **controlados**
(com validade, revisão periódica, aprovação e ciência, como POPs, protocolos e
alvarás) e os **não controlados** (só arquivados). Um documento pode ser um
arquivo enviado ou **escrito no sistema**, no editor, com o papel timbrado
(layout) do hospital. O módulo também tem os **Indicadores** da qualidade
(com fórmula e meta) e os **Planos de Ação**.

O cadastro de **Layouts de documentos** (papel timbrado, cabeçalho, rodapé,
capa) é compartilhado com a Intranet e está neste roteiro (DOC-30 e DOC-31).
O editor de texto é o mesmo da Intranet: os casos do editor estão aqui e no
roteiro da Intranet (`intranet.md`).

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes. A senha
  de teste é `Teste@2026` e só existe no ambiente de testes.
- **Dados fictícios:** escreva só textos inventados nos documentos,
  indicadores e planos. Nada de nome de paciente, CPF, telefone ou senha real.
  Para enviar arquivo, use um PDF sem dado pessoal (por exemplo, um PDF em
  branco).
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata e a tela). Informe o ID do caso ao relatar.
- **★ Mudou nesta versão:** casos que conferem uma correção desta versão. O
  quadro "Mudou nesta versão" diz o que acontecia antes, o que acontece agora
  e como conferir.
- **Datas:** os documentos de exemplo são criados no dia em que a TI monta o
  ambiente. Onde o roteiro fala em "ano que vem", conte a partir desse dia.
  Os exemplos com ano usam um ambiente montado em dezembro de 2026.
- **Navegador:** use o Chrome ou o Edge. Ao relatar qualquer "versão nova"
  inesperada no histórico, diga o navegador usado para salvar e para abrir.
- Para voltar ao estado inicial, peça à TI para **zerar o ambiente**.

### Contas e dados usados neste roteiro

| Login | Perfil | O que vê em Documentos |
|---|---|---|
| `teste.qualidade` | Qualidade (Gestor + layouts) | Tudo: todos os setores, documentos, aprovação, indicadores, planos de ação, setores, categorias e o cadastro de layouts |
| `teste.enfermagem` | Enfermagem | Lê e dá ciência nos documentos dos setores Enfermagem e Geral |
| `teste.rh` | RH | Lê os documentos do setor Geral |
| `000.000.002-72` (Bruno, senha `Teste@2026`) | Funcionário com o acesso padrão | Dashboard e leitura dos documentos do setor dele |
| `000.000.001-91` (Ana, senha `15031985`) | Funcionária no primeiro acesso | Troca a senha e depois lê os documentos da Enfermagem |
| `teste.semacesso` | Sem acesso | Nada (para conferir o "sem permissão") |

**Documentos já cadastrados** (todos escritos no editor, layout "Padrão A4
(retrato)", fonte Arial 11pt):

| Documento | Setor | Situação |
|---|---|---|
| POP — Higienização das mãos (exemplo), `POP-ENF-001` | Enfermagem | Aprovado; validade **31/08 do ano que vem**, revisão a cada **6 meses** |
| Protocolo — Prevenção de quedas (exemplo), `PRT-ENF-002` | Enfermagem | **Em revisão** (aguardando aprovação) |
| Alvará sanitário (exemplo fictício), `ALV-001` | Qualidade | Aprovado, **vence em 20 dias** |
| Plano de contingência de energia (exemplo), `PLN-MAN-001` | Manutenção | **Vencido** há 9 dias |
| Comunicado — Horário da cantina (exemplo) | Geral | Não controlado |

Não há indicadores cadastrados: o DOC-20 cria um a partir de um modelo pronto.

## Lista dos casos

| ID | Caso | Perfil | ★ |
|---|---|---|---|
| DOC-01 | Abrir o módulo (Dashboard) | teste.qualidade | |
| DOC-02 | Setor em foco | teste.qualidade | |
| DOC-03 | Lista de documentos controlados: filtros e busca | teste.qualidade | |
| DOC-04 | Ver um documento | teste.qualidade | |
| DOC-05 | Próxima revisão ao editar a validade (dias 31) | teste.qualidade | ★ |
| DOC-06 | Documento novo escrito no sistema, validade 29/02 | teste.qualidade | ★ |
| DOC-07 | Documento não controlado com arquivo | teste.qualidade | |
| DOC-08 | Aprovar, enviar para revisão e devolver | teste.qualidade | |
| DOC-09 | Revisão pendente e "Marcar como revisado" | teste.qualidade | |
| DOC-10 | Validade com ano de 2 dígitos (comportamento conhecido) | teste.qualidade | |
| DOC-11 | Abrir e salvar sem mexer não cria versão | teste.qualidade | ★ |
| DOC-12 | Formatação pela barra em qualquer ordem | teste.qualidade | ★ |
| DOC-13 | Negrito com o cursor parado | teste.qualidade | ★ |
| DOC-14 | Fonte de nome composto (Times New Roman) | teste.qualidade | ★ |
| DOC-15 | Barra do editor: "Padrão", nomes em português, primeira linha visível | teste.qualidade | ★ |
| DOC-16 | Impressão com capa num layout com cabeçalho | teste.qualidade | ★ |
| DOC-17 | Link longo na impressão | teste.qualidade | ★ |
| DOC-18 | Imprimir e versões anteriores | teste.qualidade | |
| DOC-19 | Remover documento | teste.qualidade | |
| DOC-20 | Indicador a partir de modelo; "1.000" na fórmula é recusado | teste.qualidade | ★ |
| DOC-21 | Fórmulas sem sentido recusadas com mensagem clara | teste.qualidade | ★ |
| DOC-22 | "Testar fórmula" calcula igual ao servidor | teste.qualidade | ★ |
| DOC-23 | Lançar dados do mês | teste.qualidade | |
| DOC-24 | Valor com ponto de milhar no lançamento | teste.qualidade | ★ |
| DOC-25 | Divisão por zero e sinal negativo no lançamento | teste.qualidade | ★ |
| DOC-26 | Importar lançamentos por CSV | teste.qualidade | ★ |
| DOC-27 | Planos de ação | teste.qualidade | |
| DOC-28 | Configurações do módulo: setores e categorias | teste.qualidade | |
| DOC-29 | Usuários de um setor | teste.qualidade | |
| DOC-30 | Layouts: cadastrar, pré-visualizar, CSS e fontes filtrados | teste.qualidade | ★ |
| DOC-31 | Layouts: excluir layout em uso | teste.qualidade | |
| DOC-32 | Enfermagem: ler e dar ciência | teste.enfermagem | |
| DOC-33 | Funcionário: Dashboard sem cartões que levam a "Acesso negado" | Bruno | ★ |
| DOC-34 | Funcionária no primeiro acesso dá ciência | Ana | |
| DOC-35 | Não deve acontecer: criar, editar ou ver indicadores sem permissão | teste.enfermagem | |
| DOC-36 | Não deve acontecer: abrir documento de outro setor pela URL | teste.rh | |
| DOC-37 | Não deve acontecer: abrir Documentos sem acesso ao módulo | teste.semacesso | |
| DOC-38 | Documentos no celular | teste.enfermagem | |

---

## Uso do dia a dia — Qualidade (`teste.qualidade`)

### DOC-01 · Abrir o módulo (Dashboard)

**Pré-condição:** logado como `teste.qualidade`.

**Passos**
1. No Início, clique no cartão **Documentos**.
2. Confira o menu lateral.

**Resultado esperado:** abre o **Dashboard** com "Bem-vindo, Teste Qualidade
(perfil fictício). Todos os setores" e os cartões **4 Controlados**, **1 Não
controlados**, **1 Vencidos**, **1 Vencendo**, **0 Indicadores** e **0 Ações
abertas**. O quadro **Documentos vencidos** mostra o "Plano de contingência de
energia (exemplo)"; o quadro **Documentos vencendo (próximos 30 dias)** mostra
o "Alvará sanitário (exemplo fictício)" com "Vence em 20 dias". Mais abaixo há
a seção **Conformidade**. O menu tem **Dashboard**, **Documentos
controlados**, **Documentos não controlados**, **Indicadores**, **Planos de
Ação**, **Padronização** > **Layouts de documentos** e **Configurações do
módulo**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-02 · Setor em foco

**Pré-condição:** logado como `teste.qualidade`, no **Dashboard**.

**Passos**
1. No alto, em **Setor em foco:**, escolha **Enfermagem (ENF)** (não há botão
   "Aplicar": escolher na lista já aplica).
2. Abra **Documentos controlados**.
3. Volte o **Setor em foco:** para **Todos os setores**.

**Resultado esperado:** passo 1, os cartões passam a contar só a Enfermagem
(2 controlados) e o subtítulo diz "Enfermagem". Passo 2, a lista mostra só o
POP e o Protocolo. Passo 3, voltam os 4 controlados.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-03 · Lista de documentos controlados: filtros e busca

**Pré-condição:** logado como `teste.qualidade`, em **Documentos
controlados**, com **Todos os setores**.

**Passos**
1. Confira as colunas e a **Situação** de cada documento.
2. Em **Validade**, escolha **Vencidos** e clique em **Filtrar**; depois
   **Vencendo**; depois **Todos**.
3. Em **Status**, escolha **Em revisão** e clique em **Filtrar**.
4. Volte o **Status** para o vazio e, em **Buscar**, digite `POP-ENF` e
   clique em **Filtrar**.
5. Clique em **CSV**.

**Resultado esperado:** passo 1, colunas **Documento**, **Categoria**,
**Setor**, **Validade**, **Status**, **Situação** e **Ações** (ícones **Ver**,
**Editar** e **Imprimir / PDF**); situações "Vencido há 9 dias", "Vence em 20
dias" e "Válido (N dias)". Passo 2, só o Plano de contingência; depois só o
Alvará; depois os 4. Passo 3, só o Protocolo. Passo 4, só o POP. Passo 5, o
navegador baixa uma planilha com a lista (sem dado pessoal).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-04 · Ver um documento

**Pré-condição:** logado como `teste.qualidade`.

**Passos**
1. Em **Documentos controlados**, clique em "POP — Higienização das mãos
   (exemplo)".
2. Confira os selos, o quadro **Informações** e a **Pré-visualização**.

**Resultado esperado:** o título mostra `POP-ENF-001` e os selos
**Controlado**, **Aprovado**, **Válido (N dias)**, **Interno** e **Escrito no
sistema**. Em **Informações**: **Validade** 31/08 do ano que vem "(aviso 30
dias antes)", **Próxima revisão** no fim de fevereiro do ano seguinte "(a cada
6 meses)" — 29/02/2028 num ambiente montado em 2026 —, **Layout / fonte**
"Padrão A4 (retrato) · Arial 11pt". Aparecem os quadros **Ciência do
documento** (ciclo 1, 1 leitura de Carla Exemplo Lima), **Histórico de
modificações**, **Histórico de versões** (v1) e, à direita, **Documento**
(**Visualizar** e **Imprimir / PDF**) e **Ações** (**Editar** e **Remover**).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-05 · Próxima revisão ao editar a validade (dias 31) ★

**Pré-condição:** logado como `teste.qualidade`, no POP (DOC-04).

**Passos**
1. Clique em **Editar**.
2. Em **Validade**, digite **31/05** do ano que vem; em **Revisão a cada**,
   `1` meses. Clique em **Atualizar**.
3. Confira a **Próxima revisão** na página do documento.
4. Clique em **Editar** de novo. **Validade** **31/08** do ano que vem,
   **Revisão a cada** `6` meses. Clique em **Atualizar**.
5. Confira a **Próxima revisão**.

**Resultado esperado:** passo 2, "Documento atualizado com sucesso! Nova
versão registrada." (mudar a validade guarda a versão anterior). Passo 3,
próxima revisão **30/06** do ano que vem (junho só tem 30 dias). Passo 5,
próxima revisão no **último dia de fevereiro** do ano seguinte: **29/02/2028**
num ambiente de 2026 (28/02 quando o ano não é bissexto). Nunca 01/07, 02/03
ou 03/03.

> **★ Mudou nesta versão** — **Antes:** a próxima revisão somava os meses
> "transbordando" o mês: 31/05 + 1 mês dava 01/07 e 31/08/2027 + 6 meses dava
> 02/03/2028. **Agora:** se o dia não existe no mês da revisão, fica o último
> dia do mês (30/06, 29/02). **Como conferir:** passos 3 e 5.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-06 · Documento novo escrito no sistema, validade 29/02 ★

**Pré-condição:** logado como `teste.qualidade`, em **Documentos
controlados**.

**Passos**
1. Clique em **Novo documento** (a aba **Controlado** fica marcada).
2. Preencha **Código** `POP-QUA-900`, **Título** `POP de teste do roteiro`,
   **Categoria** "POPs", **Setor** "Qualidade (QUA)", **Validade**
   **29/02/2028**, **Revisão a cada** `12` meses.
3. Em **Conteúdo do documento**, clique em **Escrever no sistema**. Confira
   **Layout de página (papel timbrado)**, **Fonte do texto** e **Tamanho**.
4. Em **Texto do documento**, escreva duas linhas inventadas.
5. Em **Status inicial**, deixe **Aprovado (publicar direto)** e clique em
   **Cadastrar**.
6. Na página do documento, confira as **Informações**.

**Resultado esperado:** passo 3, layout "Padrão A4 (retrato) — A4 retrato",
fonte **Arial** e tamanho **11pt** já escolhidos. Passo 5, "Documento
cadastrado com sucesso!". Passo 6, **Validade** 29/02/2028 e **Próxima
revisão** **28/02/2029** "(a cada 12 meses)"; selo **Aprovado**; **Layout /
fonte** "Padrão A4 (retrato) · Arial 11pt"; versão v1.

> **★ Mudou nesta versão** — **Antes:** 29/02/2028 + 12 meses dava 01/03/2029.
> **Agora:** 28/02/2029 (fevereiro de 2029 não tem dia 29). **Como
> conferir:** passo 6.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-07 · Documento não controlado com arquivo

**Pré-condição:** logado como `teste.qualidade`; um PDF sem dado pessoal no
computador.

**Passos**
1. Abra **Documentos não controlados** e clique em **Novo documento** (ou, no
   formulário, na aba **Não controlado**).
2. **Título** `Arquivo de teste do roteiro`, **Categoria** "Outros", **Setor**
   "Geral (GERAL)".
3. Em **Conteúdo do documento**, deixe **Enviar arquivo** e escolha o PDF em
   **Arquivo**. Clique em **Cadastrar**.
4. Abra o documento.

**Resultado esperado:** passo 3, "Documento cadastrado com sucesso!". O
formulário não pede validade. Passo 4, o documento aparece em **Documentos não
controlados** com o selo **Arquivo enviado**, o quadro **Arquivo** com o
download, e em **Ações** a frase "Documento não controlado: sem fluxo de
aprovação, revisão ou ciência."

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-08 · Aprovar, enviar para revisão e devolver

**Pré-condição:** logado como `teste.qualidade`.

**Passos**
1. Abra "Protocolo — Prevenção de quedas (exemplo)" (selo **Em revisão**). Em
   **Ações**, clique em **Aprovar**.
2. Crie um documento controlado escrito no sistema (como no DOC-06, título
   `Rascunho de teste`, validade daqui a um ano) com **Status inicial**
   **Rascunho**.
3. No documento criado, clique em **Enviar para revisão**.
4. Clique em **Devolver para rascunho**.

**Resultado esperado:** passo 1, "Documento aprovado." e o selo vira
**Aprovado**, com "Aprovado por Teste Qualidade (perfil fictício) em ...".
Passo 3, "Documento enviado para revisão." e o selo **Em revisão**, com os
botões **Aprovar** e **Devolver para rascunho**. Passo 4, "Documento devolvido
para rascunho." e o selo **Rascunho**, com o botão **Enviar para revisão**.
Cada passo aparece no **Histórico de modificações**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-09 · Revisão pendente e "Marcar como revisado"

**Pré-condição:** logado como `teste.qualidade`.

**Passos**
1. Crie um documento controlado (escrito no sistema, título `Revisão de
   teste`) com **Validade** = a data de hoje **6 meses atrás** (por exemplo,
   se hoje é 09/12/2026, use 09/06/2026) e **Revisão a cada** `6` meses.
2. Abra o documento.
3. Em **Ações**, clique em **Marcar como revisado**.
4. Em **Documentos controlados**, filtre **Validade** = **Revisão pendente**.

**Resultado esperado:** passo 2, a próxima revisão é hoje e aparece o selo
**Revisão pendente** (e **Vencido**, porque a validade passou). Passo 3,
"Revisão registrada. Próxima em 6 meses." e o selo **Revisão pendente** some;
a próxima revisão passa a ser daqui a 6 meses. Passo 4, o documento não
aparece mais.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-10 · Validade com ano de 2 dígitos (comportamento conhecido)

**Pré-condição:** logado como `teste.qualidade`, no formulário de um
documento controlado novo.

**Passos**
1. No campo **Validade**, digite o dia e o mês e, no ano, só `27` (sem
   completar com 2027). Preencha o resto e clique em **Cadastrar**.

**Resultado esperado (conhecido, não é desta versão):** o Chrome completa o
ano como **0027** e o documento é aceito, aparecendo como **Vencido**. No RH e
na Manutenção esse ano já é recusado; em Documentos ele continua aceito, e
isso é uma decisão que a Qualidade confirma (DP-24, quadro abaixo): marque OK
se aconteceu o que está descrito aqui e responda a decisão na observação.
Depois, edite o documento e corrija o ano (ou remova-o, DOC-19).

> **Decisão para confirmar (DP-24, Qualidade)** — o sistema faz assim:
> **Validade de documento com ano de 1 a 1899** (ano digitado com 2 dígitos)
> continua aceita; só o ano 0 passou a ser recusado. A alternativa é: recusar
> como no RH (só ano de 4 dígitos a partir de 1900). Além de marcar OK ou
> Falhou, escreva na observação "confirmo" ou "prefiro a alternativa" e por
> quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-11 · Abrir e salvar sem mexer não cria versão ★

**Pré-condição:** logado como `teste.qualidade`.

**Passos**
1. Abra o "Alvará sanitário (exemplo fictício)" e anote quantas versões há em
   **Histórico de versões**.
2. Clique em **Editar** e, sem mudar nada, clique em **Atualizar**.
3. Repita o passo 2 mais uma vez.

**Resultado esperado:** nos passos 2 e 3, "Documento atualizado com sucesso!"
**sem** "Nova versão registrada." O histórico de versões continua igual.

> **★ Mudou nesta versão** — **Antes:** ao reabrir no editor um texto com cor
> e fundo no mesmo trecho (comum no que vem colado do Google Docs) ou
> formatado em certas ordens, o editor reescrevia a formatação em outra ordem
> e salvar sem mexer gravava uma versão nova, toda vez. **Agora:** salvar sem
> mexer não cria versão. **Como conferir:** passos 2 e 3. Um documento gravado
> antes desta versão pode ganhar **uma** versão na primeira vez (só uma); os
> documentos do ambiente de testes já estão gravados do jeito novo.

> **Decisão para confirmar (DP-29, Qualidade)** — o sistema faz assim:
> **Documento antigo (R31):** pode ganhar uma versão a mais na primeira vez
> que for aberto e salvo sem mexer (uma vez só); as versões repetidas antigas
> ficam no histórico. A alternativa é: limpar o histórico (não recomendado).
> Além de marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-12 · Formatação pela barra em qualquer ordem ★

**Pré-condição:** logado como `teste.qualidade`.

**Passos**
1. Crie um documento escrito no sistema (título `Ordem de formatação`). No
   **Texto do documento**, escreva uma frase de 5 palavras.
2. Selecione a frase inteira e escolha uma cor em **Cor do texto** (passe o
   mouse sobre a barra para ver os nomes). Depois selecione só a primeira
   palavra e escolha outro tamanho em **Tamanho do trecho**. Clique em
   **Cadastrar**.
3. Clique em **Editar** e, sem mexer, em **Atualizar**.
4. Repita: selecione uma palavra no meio, escolha uma **Cor de fundo** e
   depois uma **Cor do texto**; **Atualizar**. Depois **Editar** e
   **Atualizar** sem mexer.

**Resultado esperado:** o texto aparece igual depois de cada reabertura. No
passo 3 e na segunda parte do passo 4, "Documento atualizado com sucesso!"
sem "Nova versão registrada." Só a primeira parte do passo 4 (que mudou o
texto) cria versão.

> **★ Mudou nesta versão** — **Antes:** a primeira reabertura de um texto
> formatado assim gravava uma versão sem ninguém ter mudado nada. **Agora:**
> não grava. **Como conferir:** passos 3 e 4.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-13 · Negrito com o cursor parado ★

**Pré-condição:** logado como `teste.qualidade`, editando o documento do
DOC-12 (ou outro criado por você).

**Passos**
1. Clique no fim da última linha do texto (sem selecionar nada) e clique em
   **Negrito**. Não digite nada.
2. Clique em **Atualizar**.
3. Clique em **Editar** e, sem mexer, em **Atualizar**.
4. Confira o fim da linha na pré-visualização.

**Resultado esperado:** passo 3, "Documento atualizado com sucesso!" sem
"Nova versão registrada." Passo 4, a linha não ganhou espaço a mais no fim
nem dois espaços entre palavras.

> **★ Mudou nesta versão** — **Antes:** escolher um formato sem selecionar
> nada e salvar gravava um marcador invisível do editor; ao reabrir, ele
> virava um espaço e salvar sem mexer criava uma versão. O defeito existia
> também na produção. **Agora:** o marcador não é gravado. **Como conferir:**
> passos 3 e 4.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-14 · Fonte de nome composto (Times New Roman) ★

**Pré-condição:** logado como `teste.qualidade`, editando um documento seu
escrito no sistema.

**Passos**
1. Selecione um parágrafo inteiro e escolha **Times New Roman** em **Fonte do
   trecho**.
2. Selecione só a primeira palavra desse parágrafo e escolha uma **Cor do
   texto**.
3. Clique em **Atualizar**. Depois **Editar** e **Atualizar** sem mexer.

**Resultado esperado:** passo 2, o resto do parágrafo continua em Times New
Roman. Passo 3, a fonte continua depois de reabrir e o segundo **Atualizar**
diz só "Documento atualizado com sucesso!".

> **★ Mudou nesta versão** — **Antes:** com Times New Roman, Courier New,
> Segoe UI ou Trebuchet MS, pintar uma palavra tirava a fonte do resto do
> parágrafo, e reabrir o documento perdia a fonte. **Agora:** a fonte fica.
> **Como conferir:** passos 2 e 3.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-15 · Barra do editor: "Padrão", nomes em português, primeira linha visível ★

**Pré-condição:** logado como `teste.qualidade`, editando o POP.

**Passos**
1. Clique no meio do texto. Confira o que aparece nas listas **Fonte do
   trecho** e **Tamanho do trecho**.
2. Abra a lista de tamanhos e confira a primeira opção.
3. Passe o mouse sobre os botões e as listas da barra e abra a lista de
   títulos e a de cores.
4. Clique no botão **Link**.
5. Role o texto até o começo: a barra não pode cobrir a primeira linha.
6. Clique em **Cancelar** (não salve).

**Resultado esperado:** passo 1, as duas listas mostram **Padrão** (o texto
não tem fonte nem tamanho próprios: vale o Arial 11pt do documento), e não
"8pt". Passo 2, a primeira opção é **Padrão**. Passo 3, os nomes aparecem em
português ("Negrito", "Itálico", "Cor do texto", "Cor de fundo",
"Alinhamento", "Lista numerada"...); os níveis de título aparecem como
"Título 1" a "Título 4" (não "Heading"); as cores têm nome. Passo 4, a caixa
do link está em português. Passo 5, a primeira linha do texto fica visível
abaixo da barra.

> **★ Mudou nesta versão** — **Antes:** o tamanho mostrava "8pt" com o texto
> em 11pt (e, depois de escolher um tamanho, ficava nele em qualquer trecho);
> a barra tinha nomes em inglês ou nenhum nome para o leitor de tela; e
> descia por cima da primeira linha. **Agora:** listas começam por
> **Padrão**, nomes em português, barra no alto da folha. **Como conferir:**
> passos 1 a 5.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-16 · Impressão com capa num layout com cabeçalho ★

**Pré-condição:** logado como `teste.qualidade`.

**Passos**
1. Edite o documento do DOC-06 (ou outro seu escrito no sistema). Em **Capa
   (opcional)**, escolha "Capa institucional com cabeçalho (teste)" e deixe o
   **Conteúdo da capa** vazio. Clique em **Atualizar**.
2. Na página do documento, clique em **Imprimir / PDF**.
3. Na prévia de impressão do navegador, olhe a primeira folha (a capa).
4. Repita com a capa "Padrão A4 (retrato)", primeiro com o **Conteúdo da
   capa** vazio e depois escrevendo `Capa de teste` nele.

**Resultado esperado:** a capa tem o cabeçalho no alto (nome do hospital,
título e a linha azul) e o rodapé no pé. Com o **Conteúdo da capa** vazio, a
capa usa o modelo de capa do layout (o título do documento, grande, no meio
da folha). O título da capa começa **abaixo** da linha do cabeçalho, sem
nenhuma letra por baixo dela, e o texto da capa termina **acima** do rodapé.
As folhas seguintes saem como sempre. No passo 4, o "Padrão A4 (retrato)"
não tem modelo de capa: com o conteúdo vazio, o documento sai sem capa (como
na Intranet); com `Capa de teste`, a capa sai com o cabeçalho, o texto entre
os dois e o rodapé.

> **★ Mudou nesta versão** — **Antes:** com o **Conteúdo da capa** vazio, o
> editor gravava um parágrafo vazio e a capa saía em branco, sem o modelo de
> capa do layout (sem o título); e numa capa com um layout que tem cabeçalho
> ou rodapé (o "Padrão A4 (retrato)" tem os dois), o título da capa ficava
> embaixo do cabeçalho. **Agora:** o texto da capa começa logo abaixo
> do cabeçalho e termina acima do rodapé; por isso desce um pouco e uma capa
> muito cheia pode perder as últimas linhas no pé. **Como conferir:** passos
> 3 e 4. Vale também para a Intranet e para o plano impresso "Com capa" do
> Planejamento.

> **Decisão para confirmar (DP-27, Qualidade)** — o sistema faz assim: **Capa
> (R68):** o texto da capa fica entre o cabeçalho e o rodapé (+ 4 mm, como as
> outras folhas); o que não couber fica cortado no pé; num layout de capa
> "degenerado" (menos de 4 cm de folha livre), a capa fica como antes, com o
> texto por baixo do cabeçalho. Não há uma alternativa pronta: diga se o seu
> setor concorda e, se não, o que esperava. Além de marcar OK ou Falhou,
> escreva na observação "confirmo" ou "prefiro a alternativa" e por quê (o
> resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-17 · Link longo na impressão ★

**Pré-condição:** logado como `teste.qualidade`, editando um documento seu.

**Passos**
1. Cole no texto um endereço longo inventado, sem espaços, por exemplo
   `https://exemplo.invalid/processo/0000000000000000000000000000000000000000000000000000000000000000000000`.
2. **Atualizar** e **Imprimir / PDF**.

**Resultado esperado:** o endereço quebra no fim da linha. As outras linhas
da folha saem inteiras, sem corte à direita.

> **★ Mudou nesta versão** — **Antes:** um link ou palavra longa sem espaço
> alargava a folha impressa e cortava o fim de todas as linhas. **Agora:**
> quebra no fim da linha. **Como conferir:** passo 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-18 · Imprimir e versões anteriores

**Pré-condição:** logado como `teste.qualidade`, no POP depois do DOC-05 (ele
tem 3 versões).

**Passos**
1. No quadro **Documento**, clique em **Visualizar**.
2. Na barra do alto, clique em **Imprimir / Salvar em PDF** e salve um PDF.
3. Clique em **Voltar**. Em **Histórico de versões**, clique no ícone
   **Visualizar / imprimir esta versão** da v1.

**Resultado esperado:** passo 1, o documento aparece no papel timbrado
(cabeçalho com o nome do hospital e o título, rodapé com a versão e a data),
em Arial 11pt. Passo 2, o PDF sai igual à tela, sem os botões. Passo 3, abre
a versão 1, com a validade antiga.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-19 · Remover documento

**Pré-condição:** logado como `teste.qualidade`, no "Rascunho de teste" do
DOC-08.

**Passos**
1. Em **Ações**, clique em **Remover** e confirme ("Remover este
   documento?").

**Resultado esperado:** "Documento removido com sucesso." e o documento sai
da lista.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-20 · Indicador a partir de modelo; "1.000" na fórmula é recusado ★

**Pré-condição:** logado como `teste.qualidade`, em **Indicadores** (lista
vazia).

**Passos**
1. Clique em **Criar a partir de modelo**. Em **Categoria**, escolha
   **Controle de Infecção** e clique em **Filtrar**.
2. No cartão "Densidade de Incidência de IPCS-CVC", clique em **Usar este
   template**.
3. Confira as **Variáveis** e a **Expressão** em **Fórmula de cálculo**.
4. Troque a expressão para `(casos_ipcs / cvc_dia) * 1.000`. Em **Testar
   fórmula**, preencha `3` e `850`.
5. Clique em **Criar**.
6. Volte a expressão para `(casos_ipcs / cvc_dia) * 1000`, confira o
   **Testar fórmula** e, em **Meta**, a **Direção** "Quanto MENOR, melhor (≤
   meta)" (meta 3). Clique em **Criar**.

**Resultado esperado:** passo 3, variáveis `casos_ipcs` e `cvc_dia` e
expressão `(casos_ipcs / cvc_dia) * 1000`. Passo 4, o testador mostra, em
vermelho, "Erro: O número '1.000' parece ter separador de milhar; escreva sem
separador (ex.: 1000)." Passo 5, o indicador **não** é criado e aparece
"Fórmula inválida: O número '1.000' parece ter separador de milhar; escreva
sem separador (ex.: 1000)." Passo 6, o testador mostra "Resultado: 3.5294" e
aparece "Indicador criado com sucesso!".

> **★ Mudou nesta versão** — **Antes:** `* 1.000` era aceito e valia × 1: o
> indicador saía mil vezes menor e a meta "quanto menor, melhor" parecia
> atingida. **Agora:** é recusado ao salvar, com a mesma mensagem no testador.
> **Como conferir:** passos 4 e 5.

> **Decisão para confirmar (DP-25, Qualidade)** — o sistema faz assim:
> **Fórmulas:** meta, tolerância e referência externa ainda leem "1.000" como
> 1. A alternativa é: recusar também nesses campos. Além de marcar OK ou
> Falhou, escreva na observação "confirmo" ou "prefiro a alternativa" e por
> quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-21 · Fórmulas sem sentido recusadas com mensagem clara ★

**Pré-condição:** logado como `teste.qualidade`, em **Indicadores** >
**Novo indicador**. **Nome** `Teste de fórmula`; em **Variáveis**, deixe as
duas linhas com os códigos `a` e `b` (clique em **Adicionar** se precisar).

**Passos** — para cada expressão da tabela, digite-a em **Expressão**, leia o
**Testar fórmula** e clique em **Criar**:

| Expressão | O que deve aparecer (no testador "Erro: ..." e ao criar "Fórmula inválida: ...") |
|---|---|
| `sqrt a` | Use parênteses depois de sqrt: sqrt(...). |
| `a b +` | Falta um operador entre dois valores. |
| `round(a / b * 100,2)` | Vírgula entre números dentro de função é ambígua: use ponto para decimais (1.5) e vírgula seguida de espaço para separar argumentos (max(a, 5)). round() aceita um argumento só. |
| `a × 100` (o × copiado de um texto) | Caractere inválido na fórmula: '×' |
| `índice * 2` | Caractere inválido na fórmula: 'í' (nomes de variáveis só com letras sem acento, números e _). |
| `max(a, 5)` | Nada: é aceita |

**Resultado esperado:** em todas as linhas menos a última, o indicador não é
criado e a mensagem é a da tabela, igual no testador e ao criar. A última é
aceita ("Indicador criado com sucesso!"); depois remova esse indicador
(**Remover Indicador**, na página dele).

> **★ Mudou nesta versão** — **Antes:** `sqrt a` e `a b +` eram aceitas e
> davam conta errada; `round(..., 2)` virava outra conta; um caractere colado
> do Word ou do PDF dava "Fórmula inválida:" com a mensagem em branco.
> **Agora:** cada uma é recusada com a explicação. **Como conferir:** a
> tabela.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-22 · "Testar fórmula" calcula igual ao servidor ★

**Pré-condição:** logado como `teste.qualidade`, em **Novo indicador**, com
as variáveis `a` e `b`.

**Passos**
1. **Expressão** `a ^ 2`; no testador, `a` = 5 e `b` = 1.
2. **Expressão** `a / -b * 100`; no testador, `a` = 5 e `b` = 20.
3. Clique em **Cancelar**.

**Resultado esperado:** passo 1, "Resultado: 25.0000" (antes a prévia
mostrava 7). Passo 2, "Resultado: -25.0000".

> **★ Mudou nesta versão** — **Antes:** a prévia na tela calculava diferente
> do servidor (`a ^ 2` com a = 5 dava 7) e `a / -b * 100` valia -0,0025 em vez
> de -25. **Agora:** a prévia e o servidor fazem a mesma conta, e a conta com
> o sinal de menos está certa. **Como conferir:** passos 1 e 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-23 · Lançar dados do mês

**Pré-condição:** logado como `teste.qualidade`; o indicador IPCS do DOC-20
criado.

**Passos**
1. Em **Indicadores**, clique no ícone **Lançar dados** do indicador.
2. Em **Data de referência**, escolha o dia 1 deste mês. Em **Medidas
   coletadas**, digite `2` em **Casos de IPCS-CVC** e `850` em **CVC-dia**.
   Confira o quadro **Resultado calculado**.
3. Clique em **Salvar lançamento**.
4. Abra o indicador (ícone **Ver / análise**).

**Resultado esperado:** passo 2, a prévia mostra cerca de 2,35 e o selo da
meta (meta 3, "quanto menor, melhor": na meta). Passo 3, "Dados lançados com
sucesso!". Passo 4, o lançamento aparece em **Histórico** e no gráfico
**Evolução**; o painel **Indicadores** conta 1 **Na meta**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-24 · Valor com ponto de milhar no lançamento ★

**Pré-condição:** logado como `teste.qualidade`, em **Lançar Dados** do
indicador IPCS.

**Passos**
1. Digite `3` em **Casos de IPCS-CVC** e `12.500` em **CVC-dia**. Confira o
   **Resultado calculado**.
2. Clique em **Salvar lançamento**.
3. Troque **CVC-dia** para `1.250,5` e salve.
4. Troque para `12500` e salve.

**Resultado esperado:** passo 1, a prévia mostra "—" e, embaixo, "Sem ponto
de milhar: 1250 (ou 1,25 se for decimal; 1.250,5 também vale)." Passo 2, nada
é gravado e aparece "Valor com ponto de milhar para: CVC-dia (12.500). Escreva
sem o ponto de milhar (ex.: 1250) ou, se for decimal, com vírgula (ex.: 1,25);
1.250,5 também vale." Passos 3 e 4, "Dados lançados com sucesso!" (1.250,5 vale 1250,5); como os
dois usam a mesma **Data de referência**, o do passo 4 substitui o do passo 3
(fica um lançamento só nessa data).

> **★ Mudou nesta versão** — **Antes:** "12.500" valia 12,5 e o indicador saía
> mil vezes maior, sem aviso. **Agora:** é recusado com a orientação.
> **Como conferir:** passos 1 e 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-25 · Divisão por zero e sinal negativo no lançamento ★

**Pré-condição:** logado como `teste.qualidade`, em **Lançar Dados** do
indicador IPCS.

**Passos**
1. Digite `3` em **Casos de IPCS-CVC** e `0` em **CVC-dia** e clique em
   **Salvar lançamento**.

**Resultado esperado:** nada é gravado e aparece "Erro na fórmula: Divisão
por zero." (a prévia mostra o mesmo motivo antes de salvar).

> **★ Mudou nesta versão** — **Antes:** contas impossíveis (divisão por zero,
> raiz de número negativo, número grande demais) davam "Erro ao salvar
> dados." sem dizer o motivo. **Agora:** a mensagem diz o motivo. **Como
> conferir:** passo 1.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-26 · Importar lançamentos por CSV ★

**Pré-condição:** logado como `teste.qualidade`; o indicador IPCS criado. No
computador, um arquivo de texto `ipcs.csv` (salve no Bloco de Notas com a
codificação UTF-8) com estas 3 linhas:

```
data;casos_ipcs;cvc_dia;observacoes
01/10/2026;1;900;teste
01/11/2026;2;12.500;teste
```

**Passos**
1. Abra o indicador (**Ver / análise**) e anote o número dele no endereço da
   página (`id=...`). A tela de importação não tem botão: na barra de
   endereço, troque `indicators%2Fview` por `indicators%2Fimport` (mantendo o
   `id=...`) e tecle Enter.
2. Confira o quadro **Formato esperado**.
3. Em **Arquivo CSV**, escolha o arquivo e clique em **Importar**.

**Resultado esperado:** passo 1, abre **Importar Dados**. Passo 2, o quadro
traz a linha "Números sem ponto de milhar: 1250 ou 1250,5 (1.250,5 também
vale; 1.250 é recusado, porque pode ser 1250 ou 1,25)." Passo 3, aviso
amarelo "1 lançamentos importados de 2 linhas. 1 erros:" e, embaixo, "Linha
3: valor com ponto de milhar para 'cvc_dia' (12.500). Escreva sem o ponto de
milhar (ex.: 1250) ou, se for decimal, com vírgula (ex.: 1,25); 1.250,5 também
vale." (a linha 1 é o cabeçalho). A linha de outubro é importada e aparece no
**Histórico** do indicador.

> **★ Mudou nesta versão** — **Antes:** na importação, "12.500" valia 12,5 e um
> erro de conta dizia só "Linha 7: erro na fórmula.". **Agora:** a linha com
> ponto de milhar é recusada com o motivo e as outras entram. **Como
> conferir:** passo 3. (A falta de um botão para chegar à importação vem de
> antes desta versão.)

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-27 · Planos de ação

**Pré-condição:** logado como `teste.qualidade`; o indicador IPCS criado.

**Passos**
1. Abra **Planos de Ação** e clique em **Nova Ação**.
2. **Indicador** "Densidade de Incidência de IPCS-CVC", **Título da ação** `Reforçar
   a higiene das mãos (teste)`, **Tipo** "Corretiva", **Prazo** daqui a 15
   dias, **Responsável** `Qualidade (fictício)`. Clique em **Registrar**.
3. Volte ao **Dashboard**.

**Resultado esperado:** passo 2, a ação aparece na lista do plano de ação, em
aberto. Passo 3, o cartão **Ações abertas** passa a contar 1.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-28 · Configurações do módulo: setores e categorias

**Pré-condição:** logado como `teste.qualidade`.

**Passos**
1. No menu, clique em **Configurações do módulo**.
2. Confira a aba **Setores** ("Setores da unidade").
3. Abra a aba **Categorias** e clique em **Nova categoria**. **Nome**
   `Categoria de teste`; clique em **Salvar**.

**Resultado esperado:** passo 2, a tabela traz CCIH, Enfermagem, Geral
("Setor padrão"), Manutenção e Qualidade, com as colunas **Documentos**,
**Indicadores**, **Usuários** e **Status**, e o botão **Novo setor**. Passo 3,
a categoria aparece na lista e passa a ser oferecida no formulário de
documento.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-29 · Usuários de um setor

**Pré-condição:** logado como `teste.qualidade`, em **Configurações do
módulo** > **Setores**.

**Passos**
1. Na linha **Enfermagem**, clique no número da coluna **Usuários** ("Ver e
   editar os usuários deste setor").

**Resultado esperado:** abre a tela **Usuários do setor** com **todos** os
usuários, cada um com uma caixa de marcar; vêm marcados só os que participam
do setor Enfermagem (os perfis de teste da enfermagem e da CCIH e os
funcionários fictícios da enfermagem), e o alto diz quantos estão marcados
(por exemplo "5 de 16 usuário(s)"). Marcar ou desmarcar e salvar muda quem
participa do setor.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-30 · Layouts: cadastrar, pré-visualizar, CSS e fontes filtrados ★

**Pré-condição:** logado como `teste.qualidade`.

**Passos**
1. No menu, em **Padronização**, clique em **Layouts de documentos**.
2. Clique no ícone **Pré-visualizar** do "Padrão A4 (retrato)" e, na página
   que abre, em **Testar impressão/PDF**.
3. Volte e clique em **Novo layout**. **Nome** `Layout de teste do roteiro`,
   **Uso do layout** "Capa e páginas".
4. Em **Outras fontes**, digite `Minha.Fonte, Outra;Fonte`.
5. Em **CSS adicional (opcional)**, cole as duas linhas:
   ```
   @import url("https://exemplo.invalid/x.css");
   .doc-content h1 { color: #0d5c8f; }
   ```
6. Clique em **Salvar layout**.
7. Confira, no formulário que volta, o **CSS adicional** e a lista de fontes.

**Resultado esperado:** passo 1, a lista mostra "Padrão A4 (retrato)"
(**padrão**, ativo) e "Capa institucional com cabeçalho (teste)". Passo 2, a
pré-visualização mostra páginas de exemplo no papel timbrado (sem capa: o
"Padrão A4 (retrato)" não tem modelo de capa; a "Capa institucional com
cabeçalho (teste)" é que mostra uma capa); o botão abre a impressão. Passo 6, aviso amarelo "Layout salvo, mas o filtro de
segurança alterou o CSS adicional (endereços externos, @import, expression,
"<"…)." Passo 7, a linha do `@import` sumiu e ficou só a do `h1`; as fontes
novas aparecem como **MinhaFonte** e **OutraFonte** (sem o ponto e o
ponto e vírgula).

> **★ Mudou nesta versão** — **Antes:** o CSS adicional do layout entrava sem
> filtro no papel (podia buscar arquivos de fora em toda leitura, inclusive
> na cópia pública sem login) e o nome de fonte aceitava qualquer caractere.
> **Agora:** o CSS passa pelo filtro de segurança ao gravar e ao imprimir, e o
> nome de fonte fica só com letras, números, espaço e hífen. **Como
> conferir:** passos 6 e 7.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-31 · Layouts: excluir layout em uso

**Pré-condição:** logado como `teste.qualidade`, em **Layouts de documentos**.

**Passos**
1. Edite um documento seu (DOC-06) e escolha o "Layout de teste do roteiro"
   em **Layout de página (papel timbrado)**; **Atualizar**.
2. Volte aos layouts e clique no ícone **Excluir** do "Layout de teste do
   roteiro"; confirme ("Excluir este layout?").
3. Volte o documento para o "Padrão A4 (retrato)" e exclua o layout de novo.

**Resultado esperado:** passo 2, "Layout em uso por documentos — foi
desativado em vez de excluído." e o layout aparece **inativo** (a coluna
**Documentos** da lista de layouts conta só os documentos da Intranet; por
isso pode mostrar 0 mesmo com o layout em uso aqui). Passo 3,
"Layout excluído." e ele some da lista.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Outros perfis

### DOC-32 · Enfermagem: ler e dar ciência

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**
1. Abra **Documentos** > **Documentos controlados**.
2. Abra o POP e clique em **Confirmar que li este documento**.
3. Confira o quadro **Ciência do documento**.

**Resultado esperado:** passo 1, só aparecem os documentos da Enfermagem (o
POP e o Protocolo); não há botão **Novo documento** nem ícone **Editar**.
Passo 2, "Ciência registrada.". Passo 3, o perfil "Teste Enfermagem" aparece
na lista de leituras do ciclo, com a data e a versão; o botão some.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-33 · Funcionário: Dashboard sem cartões que levam a "Acesso negado" ★

**Pré-condição:** logado como Bruno (`000.000.002-72`, senha `Teste@2026`).

**Passos**
1. Abra **Documentos**.
2. Clique nos cartões **Indicadores** e **Ações abertas**.
3. Clique no cartão **Vencidos**.

**Resultado esperado:** passo 1, o menu tem só **Dashboard**, **Documentos
controlados** e **Documentos não controlados**. Passo 2, os dois cartões
mostram o número, mas não são clicáveis (nada acontece). Passo 3, abre a
lista filtrada.

> **★ Mudou nesta versão** — **Antes:** os cartões **Indicadores** e **Ações
> abertas** (e os nomes dos indicadores fora da meta) eram links para telas
> que o funcionário não pode abrir, e o clique dava "Acesso negado". **Agora:**
> sem a permissão, os números aparecem sem link. **Como conferir:** passo 2.

> **Decisão para confirmar (DP-30, Qualidade)** — o sistema faz assim:
> **Dashboard de Documentos:** sem a permissão, os cartões Indicadores e Ações
> abertas mostram os números sem link. A alternativa é: esconder os cartões.
> Além de marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-34 · Funcionária no primeiro acesso dá ciência

**Pré-condição:** nenhuma sessão aberta. Conta da Ana (`000.000.001-91`,
senha de primeiro acesso `15031985`). Se a senha dela já foi trocada no
roteiro de Acesso, use a senha nova anotada lá e pule o passo 2 (ou peça ao
RH para redefinir a senha padrão dela em **Acessos dos funcionários**).

**Passos**
1. Entre com `000.000.001-91` e a senha `15031985`.
2. Faça a troca obrigatória de senha (como no roteiro de Acesso, ACESSO-09),
   com uma senha inventada; anote-a numa folha só de testes.
3. Abra **Documentos** > **Documentos controlados**, abra o POP e clique em
   **Confirmar que li este documento**.

**Resultado esperado:** passo 2, nenhuma tela abre antes da troca. Passo 3,
Ana vê os documentos da Enfermagem e a ciência é registrada ("Ciência
registrada."), com o nome dela na lista.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-35 · Não deve acontecer: criar, editar ou ver indicadores sem permissão

**Pré-condição:** logado como `teste.enfermagem`, com o POP aberto.

**Passos**
1. Na barra de endereço, troque `documents%2Fview` por `documents%2Fedit`
   (mantendo o `id=...`) e tecle Enter.
2. Troque o fim do endereço por `&url=documents%2Fcreate` (sem `id`) e tecle
   Enter.
3. Troque por `&url=indicators` e tecle Enter.

**Resultado esperado:** nos três, página **Acesso negado** com "Você não tem
permissão para esta ação. Solicite ao administrador." Nada é aberto nem
gravado.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-36 · Não deve acontecer: abrir documento de outro setor pela URL

**Pré-condição:** um testador com `teste.qualidade` abre o POP e passa o
endereço da página (termina em `documents%2Fview&id=...`). Logado como
`teste.rh` em outro navegador.

**Passos**
1. Como `teste.rh`, cole o endereço do POP e tecle Enter.

**Resultado esperado:** o POP não abre: volta para **Documentos controlados**
com "Documento não encontrado." (o RH só vê o setor Geral).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-37 · Não deve acontecer: abrir Documentos sem acesso ao módulo

**Pré-condição:** logado como `teste.semacesso`.

**Passos**
1. No Início, confira os cartões.
2. Na barra de endereço, digite o endereço do portal seguido de
   `index.php?m=documentos` e tecle Enter.
3. Tente também `index.php?m=admin&a=layouts`.

**Resultado esperado:** passo 1, não há cartão **Documentos**. Passo 2,
**Acesso negado** com "Você não tem acesso a este módulo. Solicite ao
administrador." Passo 3, **Acesso negado** com "Você não tem permissão para
gerenciar layouts de documentos."

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### DOC-38 · Documentos no celular

**Pré-condição:** celular com o navegador, logado como `teste.enfermagem`.

**Passos**
1. Abra **Documentos**; toque no botão de três tracinhos (☰) para abrir o
   menu.
2. Abra **Documentos controlados** e o POP.
3. Toque em **Confirmar que li este documento** (se ainda não deu ciência) e
   em **Imprimir / PDF**.

**Resultado esperado:** o menu abre e fecha; a lista e a página do documento
cabem na tela (a tabela pode rolar para o lado sem quebrar); os botões dá
para tocar com o dedo; a impressão abre o documento no papel timbrado.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |
