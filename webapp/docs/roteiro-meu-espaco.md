# Roteiro de testes — Meu espaço no app novo

Versão de 26/12/2026, para o app novo (migração total). É o roteiro de
[`docs/roteiro-de-testes/meu.md`](../../docs/roteiro-de-testes/meu.md) reescrito
para as telas do app, **com os mesmos códigos** (MEU-01 a MEU-19), para comparar
caso a caso com o que os testadores já fizeram no portal atual
([plano, §7.3](migracao-total.md#73-roteiro-dos-testadores-no-app-novo-módulo-a-módulo)),
e três casos novos da migração (MEU-20 a MEU-22). A execução no ambiente de
testes ainda não foi registrada: é pendência da etapa Integrar
([`porte-meu-espaco.md`, §12.3](porte-meu-espaco.md#123-catálogo-anonimizador-roteiro)),
e o resultado entra no `porte-meu-espaco.md` quando for feita.

Para qualquer pessoa do hospital. Não é preciso saber programar.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes (o app
  novo fica em `/app`). A senha de teste é `Teste@2026` e só existe no
  ambiente de testes.
- **Dados fictícios:** escreva só textos inventados nos compromissos, tarefas,
  notas, solicitações e no Assistente. Nada de nome de paciente, CPF real,
  telefone ou senha real. **Não configure nenhuma caixa de e-mail de verdade.**
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata, a tela e o horário). Informe o ID do caso ao relatar.
- **◆ Diferente do portal atual:** casos em que o app novo faz diferente de
  propósito (segurança, LGPD ou decisão do dono). O quadro diz como era e como
  é agora.
- **Casos que mudam dados:** faça na ordem do roteiro (o MEU-07 edita o
  compromisso do MEU-03; o MEU-12 lê a solicitação que o formulário gerou);
  para repetir do zero, peça à TI para **zerar o ambiente**.
- **Endereços antigos:** os links das notificações continuam no formato do
  portal atual (`index.php?m=meu&...`); o sino do app leva cada um à tela nova
  (o lembrete da agenda abre a semana do compromisso; a solicitação, o pedido).
- **Códigos novos:** os casos que não existem no roteiro do portal começam em
  **MEU-20**.

### Contas e dados usados neste roteiro

| Login              | O que já tem no Meu espaço                                                                                                                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `teste.rh`         | "Compromisso de teste" amanhã às 09:00; "Fechamento do mês (exemplo)" no último dia do mês (dia inteiro); "Nota de teste" fixada; "Tarefa de teste" com prazo em 3 dias; uma solicitação **enviada** para o Teste Qualidade |
| `teste.qualidade`  | Uma solicitação **recebida** do Teste RH: "Revisar o POP de higienização (exemplo)"                                                                                                                                         |
| `teste.manutencao` | Nada; recebe a solicitação do MEU-11                                                                                                                                                                                        |
| `teste.semacesso`  | Nada; serve para conferir que o Meu espaço existe mesmo sem módulo nenhum                                                                                                                                                   |
| `admin`            | Nada; serve para conferir a privacidade e, no MEU-21, ligar o Assistente                                                                                                                                                    |
| `000.000.001-91`   | Ana (funcionária): o mesmo conjunto do `teste.rh` (compromissos, nota e tarefa); entra com a data de nascimento `15031985` e troca a senha no primeiro acesso                                                               |

A senha das contas `teste.*` e do `admin` é `Teste@2026`.

## Lista dos casos

| ID     | Caso                                                           | Perfil                      | ◆   |
| ------ | -------------------------------------------------------------- | --------------------------- | --- |
| MEU-01 | Abrir o Meu espaço (página Hoje)                               | teste.rh                    |     |
| MEU-02 | Agenda: mês, semana e ano                                      | teste.rh                    |     |
| MEU-03 | Novo compromisso                                               | teste.rh                    |     |
| MEU-04 | Plantão noturno: fim no dia seguinte                           | teste.rh                    |     |
| MEU-05 | Compromisso de dia inteiro e o último dia do mês               | teste.rh                    |     |
| MEU-06 | Navegar os meses a partir de um dia 31 e em fevereiro bissexto | teste.rh                    |     |
| MEU-07 | Editar e excluir compromisso                                   | teste.rh                    |     |
| MEU-08 | Tarefas                                                        | teste.rh                    |     |
| MEU-09 | Notas                                                          | teste.rh                    |     |
| MEU-10 | Solicitação recebida: aceitar, recusar, concluir               | teste.qualidade + teste.rh  |     |
| MEU-11 | Pedir algo a outra pessoa                                      | teste.rh + teste.manutencao |     |
| MEU-12 | Formulários de solicitação                                     | teste.qualidade + teste.rh  | ◆   |
| MEU-13 | Caixa de e-mail pessoal                                        | teste.rh                    |     |
| MEU-14 | Assistente desligado não aparece                               | teste.rh                    |     |
| MEU-15 | As permissões do Meu espaço continuam depois de salvar a ficha | teste.rh + admin            |     |
| MEU-16 | Não deve acontecer: ver o Meu espaço de outra pessoa pela URL  | admin                       |     |
| MEU-17 | Perfil sem módulo tem o próprio Meu espaço                     | teste.semacesso             |     |
| MEU-18 | Funcionário com o próprio Meu espaço                           | Ana                         |     |
| MEU-19 | Meu espaço no celular                                          | teste.rh                    |     |
| MEU-20 | Lembrete da agenda no sino                                     | teste.rh (+ TI)             | ◆   |
| MEU-21 | Assistente ligado pelo administrador: a prévia antes do envio  | admin + teste.rh            | ◆   |
| MEU-22 | Caixa de e-mail apontando para a rede interna                  | teste.rh                    | ◆   |

---

## Uso do dia a dia (`teste.rh`)

### MEU-01 · Abrir o Meu espaço (página Hoje)

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. No Início, clique no cartão **Teste**.

**Resultado esperado:** abre a página **Hoje** com "Bom dia, Teste.", "Boa
tarde, Teste." ou "Boa noite, Teste." (conforme a hora); os quadros **Hoje na
agenda** (link **Semana**), **Próximas tarefas** (link **Todas**, com a
"Tarefa de teste") e **Notas recentes** (com a "Nota de teste"). O menu
lateral **Meu espaço** tem **Hoje**, **Agenda**, **Tarefas**, **Notas**,
**Solicitações**, **Formulários** e **E-mail**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-02 · Agenda: mês, semana e ano

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. No menu, clique em **Agenda**.
2. Clique em **Semana**, depois **Ano**, depois **Mês** e **Hoje**.
3. Use as setas **Anterior** (◀) e **Próximo** (▶) para andar dois meses para
   a frente e voltar.

**Resultado esperado:** a visão **Mês** mostra as colunas Seg a Dom, o
"Compromisso de teste" amanhã às 09:00 (se amanhã for o mês seguinte, ande uma
seta) e o "Fechamento do mês (exemplo)" no último dia do mês. A semana mostra
os mesmos compromissos; o ano mostra os 12 meses, com os dias que têm
compromisso marcados. As setas andam um mês por vez, sem pular nenhum.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-03 · Novo compromisso

**Pré-condição:** logado como `teste.rh`, na **Agenda**.

**Passos**

1. No quadro **Novo compromisso** (ao lado da agenda; no celular, abaixo),
   preencha **Título** `Consulta de teste`, **Dia** depois de amanhã,
   **Início** 08:00, **Fim** 09:00, **Local (opcional)** `Sala 2`, uma **Cor**
   e **Lembrete** "30 min antes".
2. Clique em **Adicionar**.
3. Tente adicionar outro compromisso sem **Título**.

**Resultado esperado:** passo 2, "Compromisso criado." e ele aparece no dia
certo, com 08:00, na cor escolhida; passo 3, o navegador pede o título (ou
aparece "Informe ao menos o título e o dia.").

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-04 · Plantão noturno: fim no dia seguinte

**Pré-condição:** logado como `teste.rh`, na **Agenda**.

**Passos**

1. Em **Novo compromisso**, **Título** `Plantão noturno de teste`, **Dia**
   daqui a 3 dias, **Início** 19:00, **Fim** 07:00. Clique em **Adicionar**.
2. Abra a visão **Semana** desse dia.

**Resultado esperado:** o compromisso é criado (o formulário avisa "Fim antes
do início vira o dia seguinte (plantão noturno).") e aparece marcado com "+1"
("Termina no dia seguinte").

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-05 · Compromisso de dia inteiro e o último dia do mês

**Pré-condição:** logado como `teste.rh`, na **Agenda**.

**Passos**

1. Confira o "Fechamento do mês (exemplo)" no último dia do mês atual.
2. Em **Novo compromisso**, **Título** `Dia inteiro de teste`, **Dia** o
   último dia do mês que vem, ligue **Dia inteiro** e clique em **Adicionar**.
3. Vá para o mês que vem com a seta **Próximo**; depois mais uma vez.

**Resultado esperado:** o compromisso de dia inteiro aparece no último dia do
mês que vem, sem horário. Nenhum compromisso "escorrega" para o dia 1 do mês
seguinte.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-06 · Navegar os meses a partir de um dia 31 e em fevereiro bissexto

**Pré-condição:** logado como `teste.rh`, na **Agenda**.

**Passos**

1. Crie um compromisso `Teste dia 31` no dia **31/01** do ano que vem.
2. Crie um compromisso `Teste 29 de fevereiro` no dia **29/02/2028**.
3. Vá até janeiro do ano que vem e clique no compromisso do dia 31 para
   abri-lo.
4. Clique em **Próximo** (▶) três vezes: fevereiro, março e abril.
5. Navegue até fevereiro de 2028.

**Resultado esperado:** passo 3, o quadro vira **Editar compromisso**; passo 4,
os meses aparecem em sequência (fevereiro, março, abril), sem pular fevereiro e
sem repetir março. Passo 5, fevereiro de 2028 tem 29 dias e o compromisso
aparece no dia 29.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-07 · Editar e excluir compromisso

**Pré-condição:** logado como `teste.rh`, com o compromisso do MEU-03.

**Passos**

1. Na **Agenda**, clique no compromisso "Consulta de teste".
2. Mude o **Título** para `Consulta de teste (alterada)` e clique em
   **Salvar**.
3. Abra de novo, clique em **Excluir** e confirme.

**Resultado esperado:** passo 2, "Compromisso atualizado." e o título novo
aparece; passo 3, "Compromisso excluído." e ele some da agenda.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-08 · Tarefas

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. No menu, clique em **Tarefas**.
2. Em **Nova tarefa**, preencha **O que precisa ser feito** `Conferir escala de
teste`, **Prazo** amanhã, **Prioridade** Alta. Clique em **Adicionar**.
3. Marque a tarefa como feita (botão **Concluir**) e depois reabra
   (**Reabrir**).
4. Edite (lápis **Editar**), clique em **Salvar**; depois exclua (**Excluir**)
   e confirme.
5. Tente adicionar uma tarefa sem o texto.

**Resultado esperado:** passo 2, "Tarefa criada." e ela aparece em **Em
aberto** com a marca de prioridade alta; passo 3, ela vai para **Concluídas
recentemente** e volta; passo 4, "Tarefa atualizada." e "Tarefa excluída.";
passo 5, o navegador pede o texto (ou "A tarefa precisa de um título.").

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-09 · Notas

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. No menu, clique em **Notas**.
2. Em **Nova nota**, **Título (opcional)** `Lembrete de teste`; em
   **Conteúdo**, escreva três linhas, uma embaixo da outra: `Comprar luvas &
máscaras`, `- item um` e `- item dois`; escolha a cor **verde**. Clique em
   **Adicionar**.
3. Use os botões da nota: **Fixar**, **Editar** (e **Salvar** sem mexer),
   **Arquivar**; abra **Arquivadas** e clique em **Excluir**.
4. Volte às notas e tente adicionar uma nota vazia.

**Resultado esperado:** passo 2, "Nota criada." e a nota mostra as três
linhas como foram digitadas (com o "&"); passo 3, a nota sobe para o topo ao
fixar; ao **Editar**, o campo mostra o texto como foi digitado (com "&", não
"&amp;") e salvar dá "Nota salva." com o texto igual; some da lista ao
arquivar (aparece em **Arquivadas**) e "Nota excluída." ao excluir; passo 4,
"A nota está vazia.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Solicitações e formulários (entre duas pessoas)

### MEU-10 · Solicitação recebida: aceitar, recusar, concluir

**Pré-condição:** logado como `teste.qualidade`.

**Passos**

1. Abra o Meu espaço > **Solicitações**. Confira a aba **Recebidas** (com o
   número 1).
2. Clique em "Revisar o POP de higienização (exemplo)".
3. Escreva em **Resposta (opcional)** `Vou revisar até sexta (teste).` e
   clique em **Aceitar (vira tarefa minha)**.
4. Abra **Tarefas**.
5. Como `teste.rh`, abra **Solicitações** > **Enviadas**.

**Resultado esperado:** passo 2 mostra quem pediu (Teste RH (perfil fictício)),
a data, o prazo e o texto, com os botões **Aceitar (vira tarefa minha)**,
**Recusar** e **Concluir**. Passo 3, "Resposta registrada."; passo 4, a
solicitação aparece como tarefa; passo 5, o Teste RH vê a resposta e a
situação **Aceita**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-11 · Pedir algo a outra pessoa

**Pré-condição:** logado como `teste.rh`; depois `teste.manutencao`.

**Passos**

1. Em **Solicitações**, clique em **Pedir algo a alguém**.
2. Em **Buscar pessoa por nome ou setor**, digite `Teste RH` e tecle Enter:
   confira a lista **Para quem**.
3. Busque `manut` e escolha em **Para quem** o "Teste Manutenção (perfil
   fictício)". Preencha **O que você precisa** `Trocar lâmpada da sala de
teste`, **Para quando** daqui a 2 dias e **Prioridade** Normal. Clique em
   **Enviar**.
4. Entre como `teste.manutencao`: confira o sino e o Meu espaço >
   **Solicitações** > **Recebidas**. Abra a solicitação, escreva uma resposta
   e clique em **Recusar**.
5. Como `teste.rh`, abra **Solicitações** > **Enviadas** (com **Mostrar
   encerradas**, se ela sair da lista).

**Resultado esperado:** passo 2, o seu próprio nome não aparece na lista (para
você mesmo, use as tarefas); passo 3, "Solicitação enviada para Teste
Manutenção (perfil fictício)."; passo 4, a solicitação chega (o sino avisa) e,
ao recusar, "Resposta registrada."; passo 5, o Teste RH vê a recusa
(**Recusada**).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-12 · Formulários de solicitação ◆

**Pré-condição:** `teste.qualidade` cria; `teste.rh` preenche.

**Passos**

1. Como `teste.qualidade`, abra **Formulários** e clique em **Novo
   formulário**.
2. **Título** `Pedido de material (teste)`, deixe **Ativo (aceita novos
   pedidos)** marcado. Na primeira pergunta, escreva `Qual material?` e marque
   **Obrigatória**. Em **Tipo da nova pergunta**, escolha **Número**, clique em
   **Adicionar** e escreva `Quantidade`. Clique em **Salvar**.
3. Como `teste.rh`, abra **Formulários** > **Formulários de outras pessoas** e
   clique em **Preencher** no "Pedido de material (teste)". Em **Resumo do
   pedido**, escreva `Pedido de luvas (teste)` e tente enviar sem responder a
   pergunta obrigatória; depois responda e clique em **Enviar para Teste
   Qualidade (perfil fictício)**.
4. Como `teste.qualidade`, abra **Solicitações** > **Recebidas**.

**Resultado esperado:** passo 2, "Formulário salvo."; passo 3, primeiro a
tela marca a pergunta com "Esta pergunta é obrigatória." e põe o cursor nela,
sem enviar, e depois "Enviado para Teste Qualidade (perfil fictício).";
passo 4, o pedido chega como solicitação
**Pendente** com o título do **Resumo do pedido** ("Pedido de luvas
(teste)"), de Teste RH, e com as respostas.

> **◆ Diferente do portal atual** — **Antes:** a pergunta obrigatória sem
> resposta era avisada pelo balão do navegador. **Agora:** o formulário usa o
> mesmo componente das pesquisas do RH, que escreve "Esta pergunta é
> obrigatória." embaixo da pergunta e põe o cursor nela.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-13 · Caixa de e-mail pessoal

**Pré-condição:** logado como `teste.rh`. **Não configure nenhuma caixa de
e-mail de verdade** no ambiente de testes.

**Passos**

1. No menu, clique em **E-mail**.
2. Leia a página, sem salvar nada.

**Resultado esperado:** abre **Minha caixa de e-mail** com **Configuração da
caixa** (Seu endereço de e-mail, Pasta, Servidor de leitura (IMAP), Porta,
Cripto, Servidor de envio (SMTP)) e o aviso de que a senha não fica guardada
("A senha não fica guardada. Você a digita uma vez por sessão e ela some quando
você sai. ...").

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-14 · Assistente desligado não aparece

**Pré-condição:** logado como `teste.rh`. No ambiente de testes o assistente
(IA) está desligado.

**Passos**

1. Confira o menu do Meu espaço.
2. Pela barra de endereço, abra `/app/meu/assistente`.

**Resultado esperado:** **não** aparece o item **Assistente** (ele só aparece
quando o hospital liga o assistente); o endereço mostra "O assistente não está
ligado nesta instalação. ...".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Permissões

### MEU-15 · As permissões do Meu espaço continuam depois de salvar a ficha

**Pré-condição:** dois navegadores: A com `admin`, B com `teste.rh`. É a visão
do usuário do caso ADM-09 do roteiro da Administração
([`roteiro-administracao.md`](roteiro-administracao.md)).

**Passos**

1. No navegador A, abra **Administração** > **Grupos de permissões** >
   **Colaboradores (teste)**, marque no Meu espaço **Ver as próprias tarefas**
   e clique em **Salvar grupo**.
2. Ainda no A, abra a ficha de **Permissões** do "Teste RH (perfil fictício)",
   desmarque no RH **Brindes (troca de pontos)** > **Excluir brindes** e clique
   em **Salvar permissões**.
3. No navegador B, abra o Meu espaço, confira o menu e crie uma nota e uma
   tarefa.
4. Desfaça no navegador A: marque de novo a caixa do RH na ficha e desmarque
   **Ver as próprias tarefas** no grupo.

**Resultado esperado:** passo 2, o aviso lista só a caixa do RH revogada
(nenhuma do Meu espaço); passo 3, todos os itens do menu continuam e a nota e
a tarefa são criadas normalmente.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## O que não deve acontecer e outros perfis

### MEU-16 · Não deve acontecer: ver o Meu espaço de outra pessoa pela URL

**Pré-condição:** logado como `admin` (administrador global). O `teste.rh` tem
a "Nota de teste" e o "Compromisso de teste".

**Passos**

1. Abra o Meu espaço do `admin` > **Notas** e **Agenda**.
2. Peça à TI o número da "Nota de teste" e do "Compromisso de teste" do
   `teste.rh` e abra pela barra de endereço `/app/meu/notas?editar=<número>`
   e `/app/meu/agenda?editar=<número>`.

**Resultado esperado:** o `admin` vê só o próprio Meu espaço (vazio). No passo 2
não aparece nada da "Nota de teste" nem do "Compromisso de teste": abre o
formulário vazio de **Nova nota** e de **Novo compromisso**, como no portal
atual (o número de outra pessoa é tratado como um número que não existe, sem
revelar que é de alguém).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-17 · Perfil sem módulo tem o próprio Meu espaço

**Pré-condição:** logado como `teste.semacesso`.

**Passos**

1. No Início, clique no cartão **Teste**.
2. Crie uma tarefa e uma nota.

**Resultado esperado:** o Meu espaço abre com todos os itens do menu (Hoje,
Agenda, Tarefas, Notas, Solicitações, Formulários, E-mail) e grava a tarefa e
a nota ("Tarefa criada.", "Nota criada.").

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-18 · Funcionário com o próprio Meu espaço

**Pré-condição:** Ana, `000.000.001-91` (no primeiro acesso, a senha é a data
de nascimento `15031985` e o app pede a troca, como no roteiro de acesso).

**Passos**

1. Entre como Ana e clique no cartão **Ana**.
2. Confira **Hoje**, **Agenda**, **Tarefas** e **Notas**.

**Resultado esperado:** o cartão tem o primeiro nome dela ("Ana"); a agenda tem
o "Compromisso de teste" amanhã e o "Fechamento do mês (exemplo)"; há uma "Nota
de teste" e uma "Tarefa de teste". Nada do Meu espaço de outras pessoas
aparece (nem o que o `teste.rh` criou nos casos anteriores).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-19 · Meu espaço no celular

**Pré-condição:** celular com o navegador, logado como `teste.rh`.

**Passos**

1. Abra o Meu espaço e toque no botão do menu (☰) no alto, à esquerda.
2. Abra a **Agenda** nas visões **Mês** e **Semana**.
3. Crie uma tarefa e marque como feita.

**Resultado esperado:** o menu abre e fecha; a agenda cabe na tela sem a página
rolar para o lado; os botões dá para tocar com o dedo; a tarefa é criada e
concluída.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Casos novos da migração

### MEU-20 · Lembrete da agenda no sino ◆

**Pré-condição:** logado como `teste.rh`. No ambiente de testes, a TI deixa a
rotina dos lembretes ligada (a cada 5 minutos) ou a dispara à mão.

**Passos**

1. Na **Agenda**, crie para **hoje** o compromisso `Lembrete de teste (sino)`,
   com **Início** daqui a uns 35 minutos, **Local (opcional)** `Sala 3` e
   **Lembrete** "30 min antes".
2. Espere uns 10 minutos (ou peça à TI para disparar a rotina) e confira o
   sino; depois clique em **ver todas**, embaixo da lista do sino.
3. Clique no aviso.

**Resultado esperado:** passo 2, o sino tem "Lembrete: Lembrete de teste
(sino)" e, em **ver todas**, o aviso traz a hora e o local
("HH:MM · Sala 3"); passo 3, abre a **Semana** do dia, com o compromisso.

> **◆ Diferente do portal atual** — **Antes:** o portal guardava o lembrete
> escolhido, mas nada o disparava: o aviso nunca chegava. **Agora:** a rotina
> do app manda o aviso para o sino na hora marcada (decisão de 23/12, "lembrete
> no sino"); e-mail não.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-21 · Assistente ligado pelo administrador: a prévia antes do envio ◆

**Pré-condição:** dois navegadores: A com `admin`, B com `teste.rh`. Use só a
chave e os modelos **fictícios** abaixo; **não envie** nada ao assistente.

**Passos**

1. No A, abra **Administração** > **Assistente (IA)**. Preencha **Chave da API
   (Anthropic)** `chave-ficticia-teste`; no modelo 1, **Identificador**
   `modelo-teste-a`, **Rótulo** `Modelo de teste A`, **Preço de entrada** 300
   e **Preço de saída** 1500. Clique em **Salvar**.
2. Marque **Assistente ligado**, escolha o **Modelo** e clique em **Salvar**.
3. No B, abra o Meu espaço: confira o menu e clique em **Assistente**. Em **Sua
   anotação**, escreva `Paciente do leito 3 com CPF 000.000.001-91: pedir a
troca do curativo.` e clique em **Revisar o que será enviado**.
4. **Não** clique em **Enviar mesmo assim**. No A, desmarque **Assistente
   ligado** e clique em **Salvar**; no B, recarregue o Meu espaço.

**Resultado esperado:** passo 1, "Configuração do assistente salva." e o campo
da chave volta vazio (a chave fica guardada, nunca é mostrada); passo 3, o item
**Assistente** aparece no menu, a tela mostra o saldo do mês ("Resta US$ ...")
e a revisão mostra **O que será enviado**, com "Parei antes de enviar." por
causa do CPF e do contexto de paciente; passo 4, o item some do menu.

> **◆ Diferente do portal atual** — **Antes:** a anotação ia direto ao
> serviço de IA. **Agora:** o app mostra antes exatamente o que sai, para em
> marcas de dado de paciente e só envia com a confirmação de que não há dado de
> paciente (decisão do dono; o teto mensal é atômico).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MEU-22 · Caixa de e-mail apontando para a rede interna ◆

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. Abra **E-mail**. Em **Servidor de leitura (IMAP)**, escreva `127.0.0.1` e
   clique em **Salvar**.
2. Repita com `10.0.0.5` e com `192.168.0.10`.
3. Recarregue a página.

**Resultado esperado:** passos 1 e 2, "Servidor de e-mail inválido: informe um
endereço público (não é permitido apontar para redes internas)."; passo 3,
nada foi gravado (o campo volta à sugestão `imap.zoho.com`, a mesma de quem
ainda não configurou a caixa).

> **◆ Diferente do portal atual** — o portal também recusa a rede interna,
> mas aceita alguns endereços reservados (os de documentação e o 100.64/10) e
> qualquer porta; o app recusa esses também e só aceita as portas de e-mail
> configuradas (`porte-meu-espaco.md`, XMS8 e XMS23).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |
