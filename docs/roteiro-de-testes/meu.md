# Roteiro de testes — Meu espaço

Versão para testes de 09/12/2026. Para qualquer pessoa do hospital. Não é
preciso saber programar.

O **Meu espaço** é a organização pessoal de cada pessoa no portal: agenda,
tarefas, notas, solicitações entre colegas, formulários e a caixa de e-mail
pessoal. No Início ele aparece com o **primeiro nome** de quem entrou (por
exemplo, "Teste" para os perfis de teste, "Bruno" para o Bruno). Ele é de
todos: ninguém precisa de permissão para ter o seu, e ninguém (nem o
administrador) vê o Meu espaço de outra pessoa.

A **Minha Área** do RH (férias, vacinas, solicitações ao RH, comunicados e
canal de denúncias) é outra tela e está no roteiro do RH (`rh.md`, casos
RH-37 a RH-44).

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes. A senha
  de teste é `Teste@2026` e só existe no ambiente de testes.
- **Dados fictícios:** escreva só textos inventados nos compromissos, tarefas,
  notas e solicitações. Nada de nome de paciente, CPF, telefone ou senha real.
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu.
  Informe o ID do caso ao relatar.
- **★ Mudou nesta versão:** casos que conferem uma correção desta versão.
- Para voltar ao estado inicial, peça à TI para **zerar o ambiente**.

### Contas e dados usados neste roteiro

| Login | O que já tem no Meu espaço |
|---|---|
| `teste.rh` | "Compromisso de teste" amanhã às 09:00; "Fechamento do mês (exemplo)" no último dia do mês (dia inteiro); "Nota de teste" fixada; "Tarefa de teste" com prazo em 3 dias; uma solicitação **enviada** para o Teste Qualidade |
| `teste.qualidade` | Uma solicitação **recebida** do Teste RH: "Revisar o POP de higienização (exemplo)" |
| `teste.enfermagem` | O mesmo conjunto do `teste.rh` (compromissos, nota e tarefa) |
| `teste.semacesso` | Nada; serve para conferir que o Meu espaço existe mesmo sem módulo nenhum |
| `admin` | Nada; serve para conferir a privacidade |

A senha de todos é `Teste@2026`.

## Lista dos casos

| ID | Caso | Perfil | ★ |
|---|---|---|---|
| MEU-01 | Abrir o Meu espaço (página Hoje) | teste.rh | |
| MEU-02 | Agenda: mês, semana e ano | teste.rh | |
| MEU-03 | Novo compromisso | teste.rh | |
| MEU-04 | Plantão noturno: fim no dia seguinte | teste.rh | |
| MEU-05 | Compromisso de dia inteiro e o último dia do mês | teste.rh | |
| MEU-06 | Navegar os meses a partir de um dia 31 e em fevereiro bissexto | teste.rh | |
| MEU-07 | Editar e excluir compromisso | teste.rh | |
| MEU-08 | Tarefas | teste.rh | |
| MEU-09 | Notas | teste.rh | ★ |
| MEU-10 | Solicitação recebida: aceitar, recusar, concluir | teste.qualidade | |
| MEU-11 | Pedir algo a outra pessoa | teste.rh + teste.manutencao | |
| MEU-12 | Formulários de solicitação | teste.qualidade + teste.rh | |
| MEU-13 | Caixa de e-mail pessoal | teste.rh | |
| MEU-14 | Assistente desligado não aparece | teste.rh | |
| MEU-15 | As permissões do Meu espaço continuam depois de a TI salvar a ficha | teste.rh + admin | ★ |
| MEU-16 | Não deve acontecer: ver o Meu espaço de outra pessoa pela URL | admin | |
| MEU-17 | Perfil sem módulo tem o próprio Meu espaço | teste.semacesso | |
| MEU-18 | Funcionário com o próprio Meu espaço | Ana | |
| MEU-19 | Meu espaço no celular | teste.rh | |

---

## Uso do dia a dia (`teste.rh`)

### MEU-01 · Abrir o Meu espaço (página Hoje)

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. No Início, clique no cartão **Teste** ("Sua agenda, suas notas e suas
   tarefas — o que é só seu, num lugar só.").

**Resultado esperado:** abre a página **Hoje** com "Bom dia, Teste.", "Boa
tarde, Teste." ou "Boa noite, Teste." (conforme a hora) e a data por extenso;
os quadros **Hoje na agenda** (link **Semana**), **Próximas tarefas** (link
**Todas**, com a "Tarefa de teste") e **Notas recentes** (com a "Nota de
teste"). O menu lateral **Meu espaço** tem **Hoje**, **Agenda**, **Tarefas**,
**Notas**, **Solicitações**, **Formulários** e **E-mail**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-02 · Agenda: mês, semana e ano

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. No menu, clique em **Agenda**.
2. Clique em **Semana**, depois **Ano**, depois **Mês** e **Hoje**.
3. Use as setas **Anterior** (◀) e **Próximo** (▶) para andar dois meses para
   a frente e voltar.

**Resultado esperado:** a visão **Mês** mostra as colunas Seg a Dom, o
"Compromisso de teste" amanhã às 09:00 e o "Fechamento do mês (exemplo)" no
último dia do mês. A semana e o ano mostram os mesmos compromissos. As setas
andam um mês por vez, sem pular nenhum.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-03 · Novo compromisso

**Pré-condição:** logado como `teste.rh`, na **Agenda**.

**Passos**
1. Em **Novo compromisso**, preencha **Título** `Consulta de teste`, **Dia**
   depois de amanhã, **Início** 08:00, **Fim** 09:00, **Local (opcional)**
   `Sala 2`, uma **Cor** e **Lembrete** "30 min antes".
2. Clique em **Adicionar**.
3. Tente adicionar outro compromisso sem **Título**.

**Resultado esperado:** passo 2, "Compromisso criado." e ele aparece no dia
certo, na cor escolhida; passo 3, o navegador pede o título (ou aparece
"Informe ao menos o título e o dia.").

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-04 · Plantão noturno: fim no dia seguinte

**Pré-condição:** logado como `teste.rh`, na **Agenda**.

**Passos**
1. Em **Novo compromisso**, **Título** `Plantão noturno de teste`, **Dia**
   daqui a 3 dias, **Início** 19:00, **Fim** 07:00. Clique em **Adicionar**.
2. Abra a visão **Semana** desse dia.

**Resultado esperado:** o compromisso é criado (o formulário avisa "Fim antes
do início vira o dia seguinte (plantão noturno).") e aparece marcado com "+1"
("Termina no dia seguinte").

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-05 · Compromisso de dia inteiro e o último dia do mês

**Pré-condição:** logado como `teste.rh`, na **Agenda**.

**Passos**
1. Confira o "Fechamento do mês (exemplo)" no último dia do mês atual (30 ou
   31; 28 ou 29 em fevereiro).
2. Em **Novo compromisso**, **Título** `Dia inteiro de teste`, **Dia** o último
   dia do mês que vem, marque **Dia inteiro** e clique em **Adicionar**.
3. Vá para o mês que vem com a seta **Próximo**.

**Resultado esperado:** o compromisso de dia inteiro aparece no último dia do
mês que vem, sem horário. Nenhum compromisso "escorrega" para o dia 1 do mês
seguinte.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-06 · Navegar os meses a partir de um dia 31 e em fevereiro bissexto

**Pré-condição:** logado como `teste.rh`, na **Agenda**.

**Passos**
1. Crie um compromisso `Teste dia 31` no dia **31/01** do ano que vem.
2. Crie um compromisso `Teste 29 de fevereiro` no dia **29/02/2028**.
3. Vá até janeiro do ano que vem (setas) e clique no compromisso do dia 31
   para abri-lo (a agenda vai para o mês dele).
4. Clique em **Próximo** (▶) três vezes: fevereiro, março e abril.
5. Navegue até fevereiro de 2028.

**Resultado esperado:** passo 4, os meses aparecem em sequência (fevereiro,
março, abril), sem pular fevereiro e sem repetir março. Passo 5, fevereiro de
2028 tem 29 dias e o compromisso aparece no dia 29.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-07 · Editar e excluir compromisso

**Pré-condição:** logado como `teste.rh`, com o compromisso do MEU-03.

**Passos**
1. Na **Agenda**, clique no compromisso "Consulta de teste" (ou no lápis
   **Editar compromisso**).
2. Mude o **Título** para `Consulta de teste (alterada)` e salve.
3. Abra de novo e exclua.

**Resultado esperado:** passo 2, "Compromisso atualizado." e o título novo
aparece; passo 3, "Compromisso excluído." e ele some da agenda.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-08 · Tarefas

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. No menu, clique em **Tarefas**.
2. Em **Nova tarefa**, preencha **O que precisa ser feito** `Conferir
   escala de teste`, **Prazo** amanhã, **Prioridade** Alta. Clique em
   **Adicionar**.
3. Marque a tarefa como feita (botão **Concluir**) e depois reabra (**Reabrir**).
4. Edite (lápis **Editar**) e exclua (**Excluir**).
5. Tente adicionar uma tarefa sem o texto.

**Resultado esperado:** passo 2, "Tarefa criada." e ela aparece em **Em
aberto** com a marca de prioridade alta; passo 3, ela vai para concluídas e
volta; passo 4, "Tarefa atualizada." e "Tarefa excluída."; passo 5, "A tarefa
precisa de um título." (ou o navegador pede o texto).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-09 · Notas ★

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. No menu, clique em **Notas**.
2. Em **Nova nota**, **Título (opcional)** `Lembrete de teste`; em
   **Conteúdo** (texto simples), escreva três linhas, uma embaixo da outra:
   `Comprar luvas & máscaras`, `- item um` e `- item dois`; escolha uma cor.
   Clique em **Adicionar**.
3. Use os botões da nota: **Fixar**, **Editar**, **Arquivar**, e depois
   **Excluir**.
4. Tente adicionar uma nota vazia.

**Resultado esperado:** passo 2, "Nota criada." e a nota mostra as três
linhas como foram digitadas (com o "&"); passo 3, a nota sobe para o topo ao
fixar; ao **Editar**, o campo mostra o texto como foi digitado (com "&", não
"&amp;"), e salvar sem mexer dá "Nota salva." com o texto igual;
some da lista ao arquivar (aparece entre as arquivadas) e "Nota excluída."
ao excluir; passo 4, "A nota está vazia.".

> **★ Mudou nesta versão** — **Antes:** as quebras de linha sumiam (a nota
> virava uma linha só) e, a cada edição, o "&" aparecia como "&amp;" no campo
> (e virava "&amp;amp;" ao salvar). A ajuda prometia negrito, listas e links,
> que o campo de texto simples não tem. **Agora:** as linhas aparecem como
> foram digitadas, o "&" continua "&" e a ajuda diz que é texto simples.
> **Como conferir:** passos 2 e 3.

> **Decisão para confirmar (DP-41, todos)** — o sistema faz assim: **Notas do
> Meu espaço:** continuam texto simples (agora com as quebras de linha); não
> há negrito nem lista com marcadores. A alternativa é: pôr o editor de texto
> (o mesmo da Intranet) nas notas. Além de marcar OK ou Falhou, escreva na
> observação "confirmo" ou "prefiro a alternativa" e por quê (o resultado
> esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Solicitações e formulários (entre duas pessoas)

### MEU-10 · Solicitação recebida: aceitar, recusar, concluir

**Pré-condição:** logado como `teste.qualidade`.

**Passos**
1. Abra o Meu espaço ("Teste") > **Solicitações**. Confira a aba **Recebidas**
   (com o número 1).
2. Clique em "Revisar o POP de higienização (exemplo)".
3. Escreva em **Resposta (opcional)** `Vou revisar até sexta (teste).` e clique
   em **Aceitar (vira tarefa minha)**.
4. Abra **Tarefas**.
5. Como `teste.rh`, abra **Solicitações** > **Enviadas**.

**Resultado esperado:** passo 2 mostra "De Teste RH (perfil fictício) para
Teste Qualidade (perfil fictício)", a data, o prazo e o texto, com os botões
**Aceitar (vira tarefa minha)**, **Recusar** e **Concluir**. Passo 3,
"Resposta registrada."; passo 4, a solicitação aparece como tarefa; passo 5, o
Teste RH vê a resposta e a situação nova.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-11 · Pedir algo a outra pessoa

**Pré-condição:** logado como `teste.rh`; depois `teste.manutencao`.

**Passos**
1. Em **Solicitações**, clique em **Pedir algo a alguém**.
2. Em **Buscar pessoa por nome ou setor**, digite `manut` e escolha em **Para
   quem** "Teste Manutenção (perfil fictício) — Manutenção". Preencha **O que
   você precisa** `Trocar lâmpada da sala de teste`, **Para quando** daqui a 2
   dias e **Prioridade** Normal. Clique em **Enviar**.
3. Tente enviar uma solicitação para você mesmo.
4. Entre como `teste.manutencao`: confira o sino e o Meu espaço >
   **Solicitações** > **Recebidas**. Clique em **Recusar** com uma resposta.

**Resultado esperado:** passo 2, "Solicitação enviada para Teste Manutenção
(perfil fictício)."; passo 3, "Para você mesmo, use as tarefas — é o que elas
são." (ou o seu nome não aparece na lista); passo 4, a solicitação chega (o sino
avisa) e, ao recusar, "Resposta registrada."; o Teste RH vê a recusa em
**Enviadas** (com **Mostrar encerradas**, se ela sair da lista).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-12 · Formulários de solicitação

**Pré-condição:** `teste.qualidade` cria; `teste.rh` preenche.

**Passos**
1. Como `teste.qualidade`, abra **Formulários** e clique em **Novo
   formulário**.
2. **Título** `Pedido de material (teste)`, deixe **Ativo (aceita novos
   pedidos)** marcado. Na pergunta, escreva `Qual material?`, tipo **Texto
   curto**, marque **Obrigatória**. Clique em **Mais uma pergunta**, escreva
   `Quantidade`, tipo **Número**. Clique em **Salvar**.
3. Como `teste.rh`, abra **Formulários** > **Formulários de outras pessoas** e
   clique em **Preencher** no "Pedido de material (teste)". Preencha o campo
   obrigatório **Resumo do pedido** (que todo formulário tem) com `Pedido de
   luvas (teste)` e tente enviar
   sem responder a pergunta obrigatória; depois responda e clique em
   **Enviar para Teste Qualidade (perfil fictício)**.
4. Como `teste.qualidade`, abra **Solicitações** > **Recebidas**.

**Resultado esperado:** passo 2, "Formulário salvo."; passo 3, primeiro "Faltou
responder: ..." (ou o navegador pede a resposta) e depois "Enviado para Teste
Qualidade (perfil fictício)."; passo 4, o pedido chega como solicitação
**Pendente** com o título do **Resumo do pedido** ("Pedido de luvas
(teste)"), de Teste RH, e com as respostas.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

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

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-14 · Assistente desligado não aparece

**Pré-condição:** logado como `teste.rh`. No ambiente de testes o assistente
(IA) está desligado.

**Passos**
1. Confira o menu do Meu espaço.

**Resultado esperado:** **não** aparece o item **Assistente** (ele só aparece
quando o hospital liga o assistente).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Mudou nesta versão

### MEU-15 · As permissões do Meu espaço continuam depois de a TI salvar a ficha ★

**Pré-condição:** dois navegadores: A com `admin`, B com `teste.rh`. É a visão
do usuário do caso ADM-09 do roteiro da Administração; se o ADM-09 já foi
feito, basta conferir o passo 4.

**Passos**
1. No navegador A, abra **Administração** > **Grupos de permissões** >
   **Colaboradores (teste)**, marque no Meu espaço só **Ver as próprias
   tarefas** e clique em **Salvar grupo**.
2. Ainda no A, abra a ficha de **Permissões** do "Teste RH (perfil fictício)",
   desmarque no RH uma caixa qualquer (ex.: **Brindes (troca de pontos)** >
   **Excluir brindes**) e clique em **Salvar permissões**.
3. No navegador B, abra o Meu espaço.
4. Confira o menu: **Hoje**, **Agenda**, **Tarefas**, **Notas**,
   **Solicitações**, **Formulários** e **E-mail**. Crie uma nota e uma tarefa.
5. Desfaça no navegador A: marque de novo a caixa do RH na ficha e desmarque
   **Ver as próprias tarefas** no grupo.

**Resultado esperado:** passo 4, todos os itens continuam e a nota e a tarefa
são criadas normalmente.

> **★ Mudou nesta versão** — **Antes:** quando a TI salvava a ficha de
> permissões de alguém que era de um grupo com alguma caixa do Meu espaço, a
> pessoa perdia em silêncio o e-mail, as tarefas, as notas, os formulários e
> as solicitações do Meu espaço. **Agora:** a ficha só muda o que a TI mexeu.
> **Como conferir:** passo 4.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

**Mudança sem caso pela tela:** salvar uma nota antiga gravada com uma cor
fora da paleta (ela abria sem nenhuma cor marcada) deixava um aviso no log do
servidor; a nota era salva sem cor. O aviso não acontece mais e a tela não
muda. As notas do ambiente de testes já vêm com uma cor da paleta (MEU-09).

---

## O que não deve acontecer e outros perfis

### MEU-16 · Não deve acontecer: ver o Meu espaço de outra pessoa pela URL

**Pré-condição:** logado como `admin` (administrador global). O `teste.rh` tem
a "Nota de teste" e o "Compromisso de teste".

**Passos**
1. Abra o Meu espaço do `admin` ("Administrador") > **Notas** e **Agenda**.
2. Pela barra de endereço, abra `index.php?m=meu&page=notas&editar=1` e
   `index.php?m=meu&page=agenda&editar=1` (os números das primeiras notas e
   compromissos do ambiente, que são do `teste.rh`).

**Resultado esperado:** o `admin` vê só o próprio Meu espaço (vazio). No passo 2
não aparece a "Nota de teste" nem o "Compromisso de teste" do `teste.rh`: o
formulário fica vazio ou a página mostra só os dados do próprio `admin`.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-17 · Perfil sem módulo tem o próprio Meu espaço

**Pré-condição:** logado como `teste.semacesso`.

**Passos**
1. No Início, clique no cartão **Teste**.
2. Crie uma tarefa e uma nota.

**Resultado esperado:** o Meu espaço abre com todos os itens do menu (Hoje,
Agenda, Tarefas, Notas, Solicitações, Formulários, E-mail) e grava a tarefa e
a nota ("Tarefa criada.", "Nota criada.").

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-18 · Funcionário com o próprio Meu espaço

**Pré-condição:** Ana, `000.000.001-91` (troque a senha no primeiro acesso,
como no roteiro de acesso).

**Passos**
1. Entre como Ana e clique no cartão **Ana**.
2. Confira **Hoje**, **Agenda**, **Tarefas** e **Notas**.

**Resultado esperado:** o cartão tem o primeiro nome dela ("Ana"); a agenda tem
o "Compromisso de teste" amanhã e o "Fechamento do mês (exemplo)"; há uma "Nota
de teste" e uma "Tarefa de teste". Nada do Meu espaço de outras pessoas
aparece.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MEU-19 · Meu espaço no celular

**Pré-condição:** celular com o navegador, logado como `teste.rh`.

**Passos**
1. Abra o Meu espaço e toque no botão de três tracinhos (☰) no alto, à
   esquerda, para abrir o menu.
2. Abra a **Agenda** nas visões **Mês** e **Semana**.
3. Crie uma tarefa e marque como feita.

**Resultado esperado:** o menu abre e fecha; a agenda cabe na tela (ou rola para
o lado sem quebrar); os botões dá para tocar com o dedo; a tarefa é criada e
concluída.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |
