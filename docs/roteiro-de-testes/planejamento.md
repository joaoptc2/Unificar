# Roteiro de testes — Planejamento

Versão para testes de 09/12/2026. Para a gestão, a qualidade e quem acompanha
planos de ação. Não é preciso saber programar.

O módulo **Planejamento** tem os **planos de trabalho** (objetivos → metas →
ações → tarefas, com tabela 5W2H e Gantt), os **quadros** (kanban), os
**fluxogramas e diagramas** e os **modelos** prontos. O **progresso geral**
de um plano é calculado a partir das ações dele.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes. A senha
  de teste é `Teste@2026` e só existe no ambiente de testes.
- **Dados fictícios:** escreva só textos inventados. Nada de nome de paciente,
  CPF, telefone ou senha real. Nos diagramas e organogramas, não use nomes de
  pessoas reais.
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata e a tela). Informe o ID do caso ao relatar.
- **★ Mudou nesta versão:** casos que conferem uma correção desta versão.
- **Uma pessoa por vez no plano de exemplo:** os casos PLAN-04 a PLAN-08 mexem
  no mesmo plano e os números esperados dependem da ordem. Faça-os em
  sequência, sem outra pessoa mexendo no plano ao mesmo tempo (ou peça à TI
  para zerar o ambiente antes).
- **Atualizar a tela:** se a barra **Progresso geral** não mudar logo depois
  de salvar um item, aperte F5 para recarregar a página.
- Para voltar ao estado inicial, peça à TI para **zerar o ambiente**.

### Contas e dados usados neste roteiro

| Login | Perfil | O que vê no Planejamento |
|---|---|---|
| `teste.planejamento` | Gestor | Tudo: planos, quadros, diagramas e modelos |
| `teste.qualidade` | Qualidade | Não tem acesso ao Planejamento (para o "não deve acontecer") |
| `teste.semacesso` | Sem acesso | Nada |

**Dados já cadastrados**

| O quê | Detalhe |
|---|---|
| Plano | "Plano de ação — Acreditação (exemplo)", ativo, setor Qualidade. Um objetivo "Obter a acreditação (exemplo)" (em andamento) com três ações: "Revisar os POPs da enfermagem" (concluído, 100%), "Treinar as equipes na NR-32" (em andamento, 50%) e "Auditoria interna de teste" (pendente, 0%, prazo 28/02 do ano que vem). O progresso gravado começa em **30%** (valor antigo, de propósito): ele é recalculado na primeira edição de um item |
| Quadro | "Melhorias da TI (exemplo)", kanban com as colunas A fazer, Em andamento e Concluído e três cartões |
| Diagrama | "Fluxo de abertura de chamado (exemplo)", um fluxograma |

## Lista dos casos

| ID | Caso | Perfil | ★ |
|---|---|---|---|
| PLAN-01 | Abrir o módulo (Painel de planejamento) | teste.planejamento | |
| PLAN-02 | Abrir o plano de exemplo | teste.planejamento | |
| PLAN-03 | Árvore, tabela 5W2H e Gantt | teste.planejamento | |
| PLAN-04 | O progresso é recalculado ao editar um item | teste.planejamento | |
| PLAN-05 | Objetivo concluído: as ações dentro dele valem 100% | teste.planejamento | ★ |
| PLAN-06 | Objetivo cancelado sai da conta | teste.planejamento | ★ |
| PLAN-07 | Ação dentro de outra ação conta uma vez só | teste.planejamento | ★ |
| PLAN-08 | Adicionar, mover, concluir e excluir itens | teste.planejamento | |
| PLAN-09 | Ação atrasada | teste.planejamento | |
| PLAN-10 | Novo plano em branco e a partir de modelo | teste.planejamento | |
| PLAN-11 | Imprimir o plano "Com capa" | teste.planejamento | ★ |
| PLAN-12 | Concluir, arquivar e desarquivar o plano | teste.planejamento | |
| PLAN-13 | Quadro kanban: cartões e colunas | teste.planejamento | |
| PLAN-14 | Novo quadro ligado ao plano | teste.planejamento | |
| PLAN-15 | Fluxograma: editar, salvar e versões | teste.planejamento | |
| PLAN-16 | Modelos | teste.planejamento | |
| PLAN-17 | Não deve acontecer: abrir o Planejamento sem acesso | teste.qualidade, teste.semacesso | |
| PLAN-18 | Planejamento no celular | teste.planejamento | |

---

## Uso do dia a dia (`teste.planejamento`)

### PLAN-01 · Abrir o módulo (Painel de planejamento)

**Pré-condição:** logado como `teste.planejamento`.

**Passos**
1. No Início, clique no cartão **Planejamento**.
2. Confira o menu e o painel.

**Resultado esperado:** abre o **Painel de planejamento** com os botões
**Novo plano**, **Novo quadro** e **Novo diagrama**; os cartões **1 Planos
ativos**, **0 Ações atrasadas**, **1 Quadros ativos** e **1 Diagramas**; as
próximas ações ("Treinar as equipes na NR-32", "Auditoria interna de teste")
e os cartões do quadro com prazo. O menu tem **Painel**, **Planos de
trabalho**, **Quadros**, **Fluxogramas e diagramas** e **Modelos**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-02 · Abrir o plano de exemplo

**Pré-condição:** logado como `teste.planejamento`.

**Passos**
1. Clique em **Planos de trabalho** e depois em "Plano de ação — Acreditação
   (exemplo)".

**Resultado esperado:** a lista mostra o plano com os ícones **Imprimir /
PDF**, **Editar** e **Excluir**. A página do plano tem os selos **Plano de
trabalho** e **Ativo**; os botões **Imprimir / PDF**, **Quadro deste
plano**, **Diagrama deste plano**, **Editar dados**, **Arquivar**, **Voltar**
e **Marcar plano como concluído**; a barra **Progresso geral** em **30%**; e
as abas **Árvore de itens**, **Tabela 5W2H** e **Gantt**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-03 · Árvore, tabela 5W2H e Gantt

**Pré-condição:** logado como `teste.planejamento`, no plano de exemplo.

**Passos**
1. Na **Árvore de itens**, clique em **Recolher** e depois em **Expandir**.
2. Abra a aba **Tabela 5W2H**.
3. Abra a aba **Gantt** e passe o mouse nas barras.

**Resultado esperado:** passo 1, o objetivo recolhe e mostra de novo as três
ações, cada uma com a barra de progresso e a porcentagem. Passo 2, colunas
**O quê**, **Por quê**, **Onde**, **Quando**, **Quem**, **Como**, **Quanto**,
**Prior.**, **Status** e **Progresso**, com o objetivo e as três ações
("Concluído", "Em andamento", "Pendente"). Passo 3, **Cronograma (barras por
mês)** com uma barra por ação (o período e a porcentagem ao passar o mouse) e
a linha **Hoje**; os meses aparecem em sequência, sem pular nem repetir.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-04 · O progresso é recalculado ao editar um item

**Pré-condição:** logado como `teste.planejamento`, no plano de exemplo, com o
**Progresso geral** em 30%.

**Passos**
1. Na árvore, clique no ícone **Editar** (lápis) da ação "Treinar as equipes
   na NR-32".
2. Sem mudar nada, clique em **Salvar**.

**Resultado esperado:** o **Progresso geral** passa de 30% para **50%** (a
média das três ações: 100, 50 e 0).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-05 · Objetivo concluído: as ações dentro dele valem 100% ★

**Pré-condição:** PLAN-04 feito (**Progresso geral** em 50%).

**Passos**
1. Clique em **Editar** no objetivo "Obter a acreditação (exemplo)". Em
   **Status**, escolha **Concluído** e clique em **Salvar**.
2. Confira o **Progresso geral**.
3. Edite o objetivo de novo, volte o **Status** para **Em andamento** e salve.

**Resultado esperado:** passo 2, **100%**. Passo 3, volta para **50%**.

> **★ Mudou nesta versão** — **Antes:** um objetivo (ou meta) marcado como
> concluído, com ações a 0% ou 50% dentro, deixava o plano parado nesses
> números (aqui, 50% com o objetivo verde). **Agora:** ação dentro de objetivo,
> meta ou ação concluídos vale 100%. **Como conferir:** passo 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-06 · Objetivo cancelado sai da conta ★

**Pré-condição:** PLAN-05 feito (**Progresso geral** em 50%).

**Passos**
1. Clique em **Novo objetivo**. No campo **Título do novo item (o quê)**,
   digite `Objetivo cancelado (teste)` e clique em **Adicionar**.
2. No objetivo novo, clique no botão **+** ("Adicionar meta"); no formulário
   que abre, troque o tipo para **Ação**, título `Ação a 80% (teste)`, e
   clique em **Adicionar**.
3. Edite a ação nova: **Status** "Em andamento", **Progresso** 80% (arraste a
   barra); **Salvar**. Confira o **Progresso geral**.
4. Edite o "Objetivo cancelado (teste)": **Status** **Cancelado**; **Salvar**.
   Confira o **Progresso geral**.

**Resultado esperado:** passo 3, **58%** (a média das quatro ações: 100, 50, 0
e 80). Passo 4, volta para **50%**: a ação do objetivo cancelado não conta
mais.

> **★ Mudou nesta versão** — **Antes:** ação dentro de um objetivo (ou meta,
> ou ação) cancelado continuava contando: o plano ficava em 58% no passo 4.
> **Agora:** o ramo cancelado inteiro sai da conta (e também a própria ação
> cancelada). **Como conferir:** passo 4. Deixe o objetivo cancelado no
> plano para o PLAN-07.

> **Decisão para confirmar (DP-26, Qualidade/gestão)** — o sistema faz assim:
> ação cancelada sai da conta do progresso; com alguma ação no plano, o
> progresso continua sendo a média só das ações. Não há uma alternativa
> pronta: diga se o seu setor concorda e, se não, o que esperava. Além de
> marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-07 · Ação dentro de outra ação conta uma vez só ★

**Pré-condição:** PLAN-06 feito (**Progresso geral** em 50%, com o objetivo
cancelado no plano).

**Passos**
1. Na ação "Treinar as equipes na NR-32" (50%), clique no botão **+**
   ("Adicionar tarefa"); troque o tipo para **Ação**, título `Subação
   (teste)`, e clique em **Adicionar**.
2. Edite a subação: **Status** **Concluído**, **Progresso** 100%; **Salvar**.
3. Confira o **Progresso geral**.
4. Exclua a subação (ícone **Excluir**) e confira de novo.
5. Edite a ação "Treinar as equipes na NR-32", ponha o **Progresso** em 50% e
   salve. Confira de novo.

**Resultado esperado:** passo 3, **67%**: a ação "Treinar as equipes" passa a
valer a média do que está dentro dela (100%) e a subação não conta de novo
por fora — (100 + 100 + 0) ÷ 3. Passo 4, continua em **67%**: enquanto
tinha a subação, a ação "Treinar as equipes" passou a valer a média do que
estava dentro dela (100%) e ficou com esse número; tirar a subação não traz
de volta o 50% que ela tinha antes. Passo 5, volta para **50%**.

> **★ Mudou nesta versão** — **Antes:** a ação de dentro contava duas vezes
> (na média da ação de cima e por conta própria): o passo 3 dava 76% (75% sem
> o objetivo cancelado do PLAN-06). **Agora:** conta uma vez, pela média da
> ação de cima. **Como conferir:** passo 3.

> **Decisão para confirmar (DP-40, gestão/qualidade)** — o sistema faz assim:
> **Planejamento:** uma ação que teve subitens fica com o progresso da média
> deles; se os subitens forem excluídos, ela não volta ao número que tinha
> antes (como na produção). Quem quiser o número antigo edita a ação. A
> alternativa é: a ação "lembrar" o próprio progresso e voltar a ele quando
> não tiver mais subitens (exige guardar os dois números). Além de marcar OK
> ou Falhou, escreva na observação "confirmo" ou "prefiro a alternativa" e por
> quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-08 · Adicionar, mover, concluir e excluir itens

**Pré-condição:** logado como `teste.planejamento`, no plano de exemplo.

**Passos**
1. No objetivo "Obter a acreditação (exemplo)", clique em **+** ("Adicionar
   meta"), título `Meta de teste`, **Adicionar**.
2. Na meta, **+** ("Adicionar ação"), título `Ação de teste`, **Adicionar**.
3. Edite a ação: preencha **Por quê (justificativa)**, **Onde**, **Como
   (passos)**, **Quanto custa (R$)** `150`, **Quem (usuário)** "Teste
   Planejamento (perfil fictício)" e **Prazo** daqui a 10 dias; **Salvar**.
   Aperte F5 e abra a aba **Tabela 5W2H** (a tabela e o Gantt são montados ao
   abrir a página: só mostram o que mudou depois de recarregar).
4. Use **Mover para cima** e **Mover para baixo** na ação.
5. Marque a caixa **Marcar concluído** da ação.
6. Exclua a "Meta de teste" (ícone **Excluir**) e confirme.

**Resultado esperado:** passos 1 e 2, os itens aparecem na árvore, um dentro
do outro. Passo 3, os dados aparecem na **Tabela 5W2H** (Quanto: R$ 150) e a
ação ganha a etiqueta do prazo e de quem faz. Passo 4, a ordem muda. Passo
5, a ação fica concluída (100%, verde). Passo 6, a meta e a ação somem. O
**Progresso geral** acompanha cada mudança.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-09 · Ação atrasada

**Pré-condição:** logado como `teste.planejamento`, no plano de exemplo.

**Passos**
1. Edite a ação "Auditoria interna de teste" (pendente) e troque o **Prazo**
   para ontem; **Salvar**.
2. Volte ao **Painel**.
3. Volte o prazo para 28/02 do ano que vem.

**Resultado esperado:** passo 1, o prazo da ação aparece em vermelho. Passo
2, o cartão **Ações atrasadas** mostra 1. Passo 3, deixa de estar atrasada.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-10 · Novo plano em branco e a partir de modelo

**Pré-condição:** logado como `teste.planejamento`.

**Passos**
1. Clique em **Novo plano**. **Título \*** `Plano de teste do roteiro`,
   **Tipo** "Ciclo PDCA", **Status** "Ativo", **Início** 31/01 do ano que vem
   e **Término previsto** 30/01 do ano que vem. Deixe o modelo **Em branco** e
   clique em **Criar plano**.
2. Preencha de novo (o formulário volta em branco), agora com **Término
   previsto** 31/07 do ano que vem, e clique em **Criar plano**.
3. Em **Modelos**, na seção **Modelos de plano de trabalho**, clique em
   **Usar modelo** no primeiro modelo e crie o plano.

**Resultado esperado:** passo 1, "A data de término deve ser posterior ao
início." e nada é criado. Passo 2, "Plano criado. Adicione os objetivos, metas
e ações." Passo 3, "Plano criado a partir do modelo "..."" e o plano já vem
com os itens do modelo.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-11 · Imprimir o plano "Com capa" ★

**Pré-condição:** logado como `teste.planejamento`, no plano de exemplo.

**Passos**
1. Clique em **Imprimir / PDF**.
2. Na barra do alto, clique em **Com capa**.
3. Clique em **Salvar em PDF / Imprimir** e olhe a capa na prévia (pode
   cancelar).
4. Clique em **Sem capa**.

**Resultado esperado:** passo 1, o plano sai no papel timbrado (cabeçalho com
o nome do hospital e a linha azul, rodapé), com os itens e o progresso.
Passos 2 e 3, aparece uma capa antes: o título do plano começa **abaixo** da
linha do cabeçalho, sem nada coberto, e acima do rodapé. Passo 4, a capa
some.

> **★ Mudou nesta versão** — **Antes:** a capa usa o layout da página
> ("Padrão A4 (retrato)", que tem cabeçalho e rodapé) e o texto da capa podia
> ficar embaixo do cabeçalho. **Agora:** o texto da capa começa logo abaixo do
> cabeçalho e termina acima do rodapé (a mesma correção da Intranet e de
> Documentos). **Como conferir:** passo 3.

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

### PLAN-12 · Concluir, arquivar e desarquivar o plano

**Pré-condição:** logado como `teste.planejamento`, no "Plano de teste do
roteiro" (PLAN-10).

**Passos**
1. Clique em **Marcar plano como concluído**.
2. Clique em **Arquivar**.
3. Tente **Editar dados**.
4. Clique em **Desarquivar**.

**Resultado esperado:** passo 1, "Status alterado para "Concluído"." Passo 2,
"Plano arquivado." Passo 3, "Plano arquivado: desarquive para editar." Passo
4, "Plano desarquivado (status: Ativo)."

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-13 · Quadro kanban: cartões e colunas

**Pré-condição:** logado como `teste.planejamento`.

**Passos**
1. Abra **Quadros** e o "Melhorias da TI (exemplo)".
2. Clique em **Novo cartão**: **Título \*** `Cartão de teste`, **Coluna** "A
   fazer", **Prioridade**, **Prazo** 31/01 do ano que vem, a etiqueta
   **melhoria** e um item em **Checklist**; **Salvar**.
3. Arraste o cartão para "Em andamento" e depois para "Concluído".
4. Abra o cartão, escreva um comentário e clique em **Comentar**.
5. Clique em **Nova coluna**, **Nome \*** `Aguardando`; salve. Mova a coluna
   com **Mover para a esquerda**.

**Resultado esperado:** passo 2, o cartão aparece em "A fazer" com o prazo e
a etiqueta. Passo 3, o cartão muda de coluna e fica marcado como concluído
na última. Passo 4, o comentário aparece no cartão. Passo 5, a coluna nova
aparece e muda de lugar.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-14 · Novo quadro ligado ao plano

**Pré-condição:** logado como `teste.planejamento`, no plano de exemplo.

**Passos**
1. Clique em **Quadro deste plano** e crie o quadro (dê um nome inventado).
2. Num cartão novo, em **Ação do plano vinculada**, escolha "Treinar as
   equipes na NR-32" e salve.

**Resultado esperado:** o quadro é criado ligado ao plano e o cartão mostra a
ação vinculada.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-15 · Fluxograma: editar, salvar e versões

**Pré-condição:** logado como `teste.planejamento`.

**Passos**
1. Abra **Fluxogramas e diagramas** e clique em "Fluxo de abertura de chamado
   (exemplo)".
2. Arraste uma forma **Processo** da paleta para o desenho e dê dois cliques
   nela para escrever `Etapa de teste`. Para ligá-la a outra forma, passe o
   mouse sobre ela e arraste a partir de um dos pontos azuis até a outra
   forma (é a dica embaixo da paleta; o "Conector" da paleta é uma forma
   redonda, não a ligação).
3. Clique em **Salvar**.
4. Clique em **Versões**.
5. Volte e use **PNG** e **Imprimir**.

**Resultado esperado:** passo 2, a forma aparece com o texto e a ligação.
Passo 3, aparece "Salvo". Passo 4, a lista tem a versão nova acima da de
"Criação". Passo 5, o navegador baixa a imagem e abre a impressão do
diagrama.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-16 · Modelos

**Pré-condição:** logado como `teste.planejamento`.

**Passos**
1. Abra **Modelos** e use os filtros **Plano**, **Quadro** e **Diagrama**.
2. Num modelo de quadro, clique no ícone **Duplicar** (duas folhas).
3. Volte a **Modelos** e clique em **Ver desativados**; confira se aparece
   algum.

**Resultado esperado:** passo 1, cada filtro mostra só os modelos daquele
tipo, com **Usar modelo**. Passo 2, abre a edição da cópia com "Modelo
duplicado. Ajuste o nome e o conteúdo da cópia." (o nome termina em
"(cópia)") e a cópia aparece na lista de modelos. Passo 3, a
lista dos desativados abre (pode estar vazia).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Não deve acontecer e celular

### PLAN-17 · Não deve acontecer: abrir o Planejamento sem acesso

**Pré-condição:** logado como `teste.qualidade` (e, depois, como
`teste.semacesso`).

**Passos**
1. Confira os cartões do Início.
2. Na barra de endereço, digite o endereço do portal seguido de
   `index.php?m=planejamento&page=plans` e tecle Enter.

**Resultado esperado:** passo 1, não há cartão **Planejamento**. Passo 2,
**Acesso negado** com "Você não tem acesso a este módulo. Solicite ao
administrador."

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### PLAN-18 · Planejamento no celular

**Pré-condição:** celular com o navegador, logado como `teste.planejamento`.

**Passos**
1. Abra o **Painel** e toque no botão de três tracinhos (☰) para abrir o
   menu.
2. Abra o plano de exemplo, a **Tabela 5W2H** e o **Gantt**.
3. Abra o quadro e um cartão.

**Resultado esperado:** o menu abre e fecha; a árvore, a tabela e o Gantt dá
para ler (rolando para o lado, sem quebrar a página); o cartão abre e fecha.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |
