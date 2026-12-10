# Roteiro de testes — Comunicação (chat)

Versão para testes de 09/12/2026. Para qualquer pessoa do hospital. Não é
preciso saber programar.

O módulo **Comunicação** é o chat interno do portal: canais (públicos e
privados), mensagens diretas entre duas pessoas, respostas em conversa
(thread), reações, menções, anexos, busca e status. Nesta versão o chat
voltou a **enviar mensagens** (CHAT-02 ★: nenhuma mensagem nova saía, um
defeito que está também na produção atual); o resto do roteiro confere que o
uso do dia a dia continua funcionando e que ninguém vê conversa de que não
participa.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes. A senha
  de teste é `Teste@2026` e só existe no ambiente de testes.
- **Só texto inventado:** escreva apenas mensagens de teste. Nada de nome de
  paciente, CPF, telefone, foto de pessoa ou documento real, nem nos anexos.
  Para anexar, use uma imagem sem dado pessoal (por exemplo, a foto de uma
  folha em branco).
- **Dois navegadores:** vários casos precisam de duas pessoas conversando. Use
  dois computadores, ou dois navegadores diferentes (por exemplo, Chrome e
  Firefox), ou uma janela anônima.
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu.
  Informe o ID do caso ao relatar.
- Para voltar ao estado inicial, peça à TI para **zerar o ambiente**.

### Contas, canais e mensagens do ambiente

| Canal | Quem participa | Mensagem já gravada |
|---|---|---|
| **Geral** (público) | todos os perfis de teste e os funcionários Ana, Bruno, Carla e Gabriela; o `admin` é o dono | "Bem-vindos ao ambiente de testes! Aqui tudo é fictício." (admin) e "Lembrete: a campanha de vacinação (fictícia) começa na semana que vem." (Teste RH) |
| **Plantão da enfermagem** (público) | `teste.enfermagem`, `teste.ccih`, Ana e Carla | "Passagem de plantão de teste: sem intercorrências." |
| **Manutenção** (público) | `teste.manutencao`, Bruno e `teste.qualidade` | "O gerador passa pelo teste mensal no dia 31 (exemplo)." |
| Mensagem direta | `teste.rh` e `teste.qualidade` | "Oi! Pode revisar o POP de higienização das mãos? (mensagem fictícia)" |

O `teste.semacesso` **não** tem o chat. A senha de todos é `Teste@2026`.

## Lista dos casos

| ID | Caso | Perfil |
|---|---|---|
| CHAT-01 | Abrir o chat | teste.enfermagem |
| CHAT-02 | Enviar mensagem num canal ★ | teste.enfermagem + teste.ccih |
| CHAT-03 | Editar a própria mensagem | teste.enfermagem |
| CHAT-04 | Excluir a própria mensagem dentro do prazo | teste.enfermagem |
| CHAT-05 | Depois do prazo, a mensagem não pode ser excluída | teste.enfermagem |
| CHAT-06 | Reagir com emoji | teste.ccih |
| CHAT-07 | Responder em thread e citar | teste.ccih + teste.enfermagem |
| CHAT-08 | Mencionar uma pessoa | teste.rh + teste.qualidade |
| CHAT-09 | Mensagem direta | teste.rh + teste.qualidade |
| CHAT-10 | Nova mensagem direta com outra pessoa | teste.enfermagem + Ana |
| CHAT-11 | Anexar arquivo | teste.enfermagem |
| CHAT-12 | Explorar canais e entrar num canal público | teste.enfermagem |
| CHAT-13 | Criar canal privado | teste.rh |
| CHAT-14 | Não deve acontecer: ver canal privado de que não participa | teste.enfermagem |
| CHAT-15 | Buscar mensagens | teste.enfermagem |
| CHAT-16 | Status e favoritos | teste.enfermagem |
| CHAT-17 | Mensagens fixadas (moderação) | admin |
| CHAT-18 | Não deve acontecer: perfil sem chat abre o módulo | teste.semacesso |
| CHAT-19 | Funcionário no chat | Bruno |
| CHAT-20 | Chat no celular | teste.enfermagem |

---

## Uso do dia a dia

### CHAT-01 · Abrir o chat

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**
1. No Início, clique no cartão **Comunicação**.
2. Confira a lista de conversas à esquerda e o canal aberto.

**Resultado esperado:** o menu lateral tem **Chat**, **Canais** e **Buscar
mensagens**. A lista de conversas tem **Geral** (com o número de não lidas) e
**Plantão da enfermagem**; o campo **Filtrar conversas** filtra a lista. O
canal **Geral** mostra "Canal geral para toda a equipe" e as duas mensagens
semeadas (o "Bem-vindo ao #Geral" só aparece num canal ainda sem mensagens),
e o campo de escrever diz "Mensagem para #Geral".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-02 · Enviar mensagem num canal ★

**Pré-condição:** navegador A com `teste.enfermagem`, navegador B com
`teste.ccih`, os dois no canal **Plantão da enfermagem**.

**Passos**
1. No A, escreva `Teste de mensagem do plantão` e tecle Enter (ou clique no
   botão **Enviar (Enter)**).
2. Olhe o navegador B sem recarregar a página.
3. No B, responda `Recebido (teste)`.

**Resultado esperado:** a mensagem aparece na hora no A, com o nome e o
horário; em poucos segundos aparece também no B, sem recarregar; a resposta do
B aparece no A. Se o B estiver em outro canal, o **Plantão da enfermagem**
mostra o número de não lidas.

> **★ Mudou nesta versão** — **Antes:** nenhuma mensagem nova saía: ao teclar
> Enter, o texto sumia do campo e nada era enviado (um erro no programa do
> chat, que está também na produção atual). **Agora:** a mensagem é enviada e
> aparece para os dois. **Como conferir:** passo 1 (vale para todo envio do
> chat: canais, conversas diretas, respostas e anexos).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-03 · Editar a própria mensagem

**Pré-condição:** logado como `teste.enfermagem`, com a mensagem do CHAT-02.

**Passos**
1. Passe o mouse sobre a sua mensagem e clique em **Editar**.
2. Mude o texto para `Teste de mensagem do plantão, corrigida` e confirme.
3. Passe o mouse sobre uma mensagem de **outra** pessoa.

**Resultado esperado:** o texto muda e a mensagem ganha a marca "(editada)". Nas
mensagens de outras pessoas não aparecem **Editar** nem **Excluir**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-04 · Excluir a própria mensagem dentro do prazo

**Pré-condição:** logado como `teste.enfermagem`. O prazo padrão para excluir
é de 1 minuto depois do envio.

**Passos**
1. Envie `Mensagem para excluir (teste)`.
2. Logo em seguida (antes de 1 minuto), passe o mouse sobre ela, clique em
   **Excluir** e confirme.

**Resultado esperado:** a mensagem some para todos os participantes.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-05 · Depois do prazo, a mensagem não pode ser excluída

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**
1. Envie `Mensagem antiga (teste)`.
2. Espere mais de 1 minuto e passe o mouse sobre ela.

**Resultado esperado:** o botão **Excluir** não aparece mais (ele some sozinho
quando o prazo acaba). Se a página ainda mostrar o botão e você clicar, o
sistema recusa: "Só é possível excluir mensagens até 1 minuto após o envio.".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-06 · Reagir com emoji

**Pré-condição:** logado como `teste.ccih`, no **Plantão da enfermagem**.

**Passos**
1. Passe o mouse sobre a mensagem "Passagem de plantão de teste: sem
   intercorrências." e clique em **Reagir**.
2. Escolha 👍. Depois clique de novo no 👍 da mensagem.

**Resultado esperado:** o 👍 aparece embaixo da mensagem com o número 1; parando
o mouse em cima, aparece quem reagiu. Ao clicar de novo, a reação sai.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-07 · Responder em thread e citar

**Pré-condição:** navegador A com `teste.ccih`, B com `teste.enfermagem`, no
**Plantão da enfermagem**.

**Passos**
1. No A, passe o mouse sobre a mensagem do Teste Enfermagem e clique em
   **Responder em thread**. Escreva `Resposta na thread (teste)` e envie.
2. No B, confira a mensagem original e o sino.
3. No A, passe o mouse sobre outra mensagem e clique em **Citar**; envie
   `Citando (teste)`.

**Resultado esperado:** a thread abre ao lado (painel **Thread**) e a resposta
fica nela; a mensagem original mostra "1 resposta"; o Teste Enfermagem recebe
no sino "Teste CCIH/SESMT (perfil fictício) respondeu sua mensagem em
#Plantão da enfermagem". A citação aparece com o trecho citado.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-08 · Mencionar uma pessoa

**Pré-condição:** navegador A com `teste.rh`, B com `teste.qualidade`, os dois
no **Geral**.

**Passos**
1. No A, envie `@teste.qualidade pode conferir? (teste)`.
2. No B, confira o sino.

**Resultado esperado:** o B recebe no sino "Teste RH (perfil fictício)
mencionou você em #Geral" (ou "mencionou @teste.qualidade em #Geral"); clicar
na notificação leva à mensagem.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-09 · Mensagem direta

**Pré-condição:** navegador A com `teste.rh`, B com `teste.qualidade`.

**Passos**
1. No A, abra a conversa direta com o Teste Qualidade na lista de conversas.
2. Envie `Resposta direta (teste)`.
3. No B, confira o sino e a lista de conversas.

**Resultado esperado:** a conversa tem a mensagem semeada "Oi! Pode revisar o
POP de higienização das mãos? (mensagem fictícia)"; o campo de escrever diz
"Mensagem para Teste Qualidade (perfil fictício)". O B recebe no sino "Teste RH
(perfil fictício) enviou uma mensagem" e vê a conversa com a mensagem nova.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-10 · Nova mensagem direta com outra pessoa

**Pré-condição:** navegador A com `teste.enfermagem`; B com a Ana
(`000.000.001-91`, depois da troca obrigatória de senha).

**Passos**
1. No A, clique em **Nova mensagem direta** (na lista de conversas).
2. Em **Buscar pessoa por nome ou e-mail...**, digite `Ana` e escolha "Ana
   Teste da Silva".
3. Envie `Olá, Ana (teste)`.
4. No B, abra **Comunicação**.

**Resultado esperado:** abre uma conversa direta nova; a Ana vê a conversa na
lista dela, com a mensagem, e recebe a notificação.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-11 · Anexar arquivo

**Pré-condição:** logado como `teste.enfermagem`. Uma imagem **sem dado
pessoal** (por exemplo, a foto de uma folha em branco).

**Passos**
1. No **Plantão da enfermagem**, clique em **Anexar arquivo** e escolha a
   imagem. Envie.
2. Clique no anexo.
3. Entre como `teste.ccih` e abra o mesmo anexo.

**Resultado esperado:** a mensagem mostra o anexo com o nome do arquivo; o
anexo abre ou é baixado para quem participa do canal.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-12 · Explorar canais e entrar num canal público

**Pré-condição:** logado como `teste.enfermagem` (não participa do canal
**Manutenção**).

**Passos**
1. No menu, clique em **Canais**.
2. Na página **Explorar canais**, confira os canais.
3. No canal **Manutenção**, clique em **Entrar**.

**Resultado esperado:** a página mostra "Canais públicos da organização. ..."
com **Geral** e **Plantão da enfermagem** (botão **Abrir**) e **Manutenção**
(botão **Entrar**). Depois de entrar, a **Manutenção** aparece na lista de
conversas, com a mensagem "O gerador passa pelo teste mensal no dia 31
(exemplo).".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-13 · Criar canal privado

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. Em **Canais**, clique em **Novo canal**.
2. **Nome do canal** `teste-privado-rh`, **Tipo** Privado, uma **Descrição**,
   e em **Adicionar membros** escolha "Teste Qualidade (perfil fictício)".
   Clique em **Criar canal**.
3. Envie uma mensagem `Mensagem privada de teste`.
4. Entre como `teste.qualidade` e abra **Comunicação**.

**Resultado esperado:** o canal é criado e aparece na lista do Teste RH (que é
adicionado automaticamente) e do Teste Qualidade, com a mensagem.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-15 · Buscar mensagens

**Pré-condição:** logado como `teste.enfermagem`, depois do CHAT-13.

**Passos**
1. No menu, clique em **Buscar mensagens**.
2. Em **Buscar mensagens, pessoas ou canais...**, digite `plantão` e clique
   em **Buscar**.
3. Busque `privada`.

**Resultado esperado:** a página avisa "A busca de mensagens considera apenas
os canais e conversas de que você participa."; o passo 2 traz a mensagem do
**Plantão da enfermagem**; o passo 3 **não** traz a mensagem do canal privado
do RH.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-16 · Status e favoritos

**Pré-condição:** navegador A com `teste.enfermagem`, B com `teste.ccih`.

**Passos**
1. No A, no seletor de status (**Meu status**), escolha **Não perturbe**.
2. No B, confira como o Teste Enfermagem aparece (na lista de membros do
   **Plantão da enfermagem**, botão **Membros**).
3. No A, marque o **Plantão da enfermagem** como **Favorito** (estrela).

**Resultado esperado:** o status muda para "Não perturbe" e o B vê o status
novo; o canal favorito passa para o topo da lista do A. Volte o status para
**Disponível** no fim.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-17 · Mensagens fixadas (moderação)

**Pré-condição:** logado como `admin` (tem a permissão de moderar), no
**Geral**.

**Passos**
1. Passe o mouse sobre a mensagem "Lembrete: a campanha de vacinação
   (fictícia) começa na semana que vem." e clique em **Fixar**.
2. Clique em **Mensagens fixadas** no alto do canal.
3. Entre como `teste.rh` e confira se ele tem a opção **Fixar**.
4. Como `admin`, clique em **Desafixar**.

**Resultado esperado:** a mensagem aparece em **Mensagens fixadas**. O
`teste.rh` (membro comum) não tem a opção de fixar. Depois do passo 4, a lista
de fixadas fica vazia.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-19 · Funcionário no chat

**Pré-condição:** Bruno, `000.000.002-72`.

**Passos**
1. Entre como Bruno e abra **Comunicação**.

**Resultado esperado:** o Bruno vê **Geral** e **Manutenção** (de que
participa) e não vê **Plantão da enfermagem** na lista de conversas (só em
**Canais**, com o botão **Entrar**, porque é público).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## O que não deve acontecer

### CHAT-14 · Não deve acontecer: ver canal privado de que não participa

**Pré-condição:** o canal privado do CHAT-13 existe. Logado como
`teste.enfermagem`.

**Passos**
1. Confira a lista de conversas e a página **Explorar canais**.
2. Peça a quem fez o CHAT-13 o número do canal (aparece no endereço da página,
   `channel_id=...`) e abra `index.php?m=chat&page=chat&channel_id=<número>`.

**Resultado esperado:** o canal "teste-privado-rh" não aparece em lugar nenhum
para o Teste Enfermagem; o endereço direto mostra "Canal não encontrado ou
você não participa dele." e abre o canal **Geral**, sem nenhuma mensagem do
canal privado. (Canal **público** é diferente: abrir o
endereço de um canal público faz a pessoa entrar nele, como no CHAT-12.)

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### CHAT-18 · Não deve acontecer: perfil sem chat abre o módulo

**Pré-condição:** logado como `teste.semacesso`.

**Passos**
1. Confira o Início: não há o cartão **Comunicação**.
2. Abra `index.php?m=chat` pela barra de endereço.

**Resultado esperado:** **Acesso negado** com "Você não tem acesso a este
módulo. Solicite ao administrador.".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Celular

### CHAT-20 · Chat no celular

**Pré-condição:** celular com o navegador, logado como `teste.enfermagem`.

**Passos**
1. Abra **Comunicação**.
2. Toque no botão de abrir a lista de conversas (**Abrir lista de
   conversas**) e escolha o **Plantão da enfermagem**.
3. Envie uma mensagem com o teclado do celular e uma foto de uma folha em
   branco pelo **Anexar arquivo**.

**Resultado esperado:** a lista de conversas abre e fecha; o campo de escrever
fica visível acima do teclado; a mensagem e a foto são enviadas e aparecem no
computador de outro participante.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |
