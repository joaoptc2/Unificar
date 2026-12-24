# Roteiro de testes — Comunicação (chat) no app novo

Versão de 24/12/2026, para o app novo (migração total). É o roteiro de
[`docs/roteiro-de-testes/chat.md`](../../docs/roteiro-de-testes/chat.md)
reescrito para as telas do app, **com os mesmos códigos** (CHAT-01 a
CHAT-20), para comparar caso a caso com o que os testadores já fizeram no
portal atual
([plano, §7.3](migracao-total.md#73-roteiro-dos-testadores-no-app-novo-módulo-a-módulo)),
e com dois casos novos da migração (CHAT-21 e CHAT-22). Na etapa 11 ele
substitui o roteiro do portal em `docs/roteiro-de-testes/`. A execução no
ambiente de testes está em
[`porte-chat.md`, §15.3](porte-chat.md#153-roteiro-dos-testadores-no-ambiente-de-testes).

Para qualquer pessoa do hospital. Não é preciso saber programar.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes (o app
  novo fica em `/app`). A senha de teste é `Teste@2026` e só existe no
  ambiente de testes.
- **Só texto inventado:** escreva apenas mensagens de teste. Nada de nome de
  paciente, CPF, telefone, foto de pessoa ou documento real, nem nos anexos.
  Para anexar, use uma imagem sem dado pessoal (por exemplo, a foto de uma
  folha em branco).
- **Dois navegadores:** vários casos precisam de duas pessoas conversando.
  Use dois computadores, dois navegadores diferentes ou uma janela anônima.
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata, a tela e o horário). Informe o ID do caso ao relatar.
- **◆ Diferente do portal atual:** casos em que o app novo faz diferente de
  propósito (segurança, LGPD ou defeito corrigido). O quadro diz como era e
  como é agora.
- **Casos que mudam dados:** faça na ordem do roteiro (o CHAT-03 edita a
  mensagem do CHAT-02, o CHAT-14 procura o canal do CHAT-13, o CHAT-15
  procura a mensagem do CHAT-13); para repetir do zero, peça à TI para
  **zerar o ambiente**.
- **O chat se atualiza sozinho:** mensagens novas, edições, exclusões,
  reações e respostas aparecem em poucos segundos sem recarregar (a cada
  2 s com a aba à vista, a cada 8 s com ela escondida; o status e as não
  lidas, a cada 30 s).
- **Endereços antigos:** os links das notificações e os endereços salvos do
  portal atual (`index.php?m=chat&...`) continuam no formato antigo. Depois
  da troca, o próprio sistema leva cada um à tela nova; até lá, eles abrem
  o portal atual.

### Contas, canais e mensagens do ambiente

| Canal                               | Quem participa                                                                              | Mensagem já gravada                                                                                                                                     |
| ----------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Geral** (público)                 | todos os perfis de teste e os funcionários Ana, Bruno, Carla e Gabriela; o `admin` é o dono | "Bem-vindos ao ambiente de testes! Aqui tudo é fictício." (admin) e "Lembrete: a campanha de vacinação (fictícia) começa na semana que vem." (Teste RH) |
| **Plantão da enfermagem** (público) | `teste.enfermagem`, `teste.ccih`, Ana e Carla                                               | "Passagem de plantão de teste: sem intercorrências."                                                                                                    |
| **Manutenção** (público)            | `teste.manutencao`, Bruno e `teste.qualidade`                                               | "O gerador passa pelo teste mensal no dia 31 (exemplo)."                                                                                                |
| Mensagem direta                     | `teste.rh` e `teste.qualidade`                                                              | "Oi! Pode revisar o POP de higienização das mãos? (mensagem fictícia)"                                                                                  |

O `teste.semacesso` **não** tem o chat. A senha de todos é `Teste@2026`. A
Ana (`000.000.001-91`) entra pela primeira vez com a data de nascimento
(`15031985`) e troca a senha (o caso ACESSO-07 do roteiro de acesso); o
Bruno é `000.000.002-72`.

## Lista dos casos

| ID      | Caso                                                       | Perfil                        |
| ------- | ---------------------------------------------------------- | ----------------------------- |
| CHAT-01 | Abrir o chat                                               | teste.enfermagem              |
| CHAT-02 | Enviar mensagem num canal ★                                | teste.enfermagem + teste.ccih |
| CHAT-03 | Editar a própria mensagem                                  | teste.enfermagem              |
| CHAT-04 | Excluir a própria mensagem dentro do prazo                 | teste.enfermagem + teste.ccih |
| CHAT-05 | Depois do prazo, a mensagem não pode ser excluída          | teste.enfermagem              |
| CHAT-06 | Reagir com emoji                                           | teste.ccih                    |
| CHAT-07 | Responder em thread e citar                                | teste.ccih + teste.enfermagem |
| CHAT-08 | Mencionar uma pessoa                                       | teste.rh + teste.qualidade    |
| CHAT-09 | Mensagem direta ◆                                          | teste.rh + teste.qualidade    |
| CHAT-10 | Nova mensagem direta com outra pessoa                      | teste.enfermagem + Ana        |
| CHAT-11 | Anexar arquivo                                             | teste.enfermagem + teste.ccih |
| CHAT-12 | Explorar canais e entrar num canal público                 | teste.enfermagem              |
| CHAT-13 | Criar canal privado                                        | teste.rh + teste.qualidade    |
| CHAT-14 | Não deve acontecer: ver canal privado de que não participa | teste.enfermagem              |
| CHAT-15 | Buscar mensagens                                           | teste.enfermagem              |
| CHAT-16 | Status e favoritos                                         | teste.enfermagem + teste.ccih |
| CHAT-17 | Mensagens fixadas (moderação)                              | admin + teste.rh              |
| CHAT-18 | Não deve acontecer: perfil sem chat abre o módulo          | teste.semacesso               |
| CHAT-19 | Funcionário no chat                                        | Bruno                         |
| CHAT-20 | Chat no celular                                            | teste.enfermagem + teste.ccih |
| CHAT-21 | A mensagem excluída leva o anexo junto ◆ (novo)            | teste.enfermagem + teste.ccih |
| CHAT-22 | Endereço de imagem de fora vira só link ◆ (novo)           | teste.enfermagem + teste.ccih |

---

## Uso do dia a dia

### CHAT-01 · Abrir o chat

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**

1. No Início, clique no cartão **Comunicação**.
2. Confira a lista de conversas à esquerda e o canal aberto.
3. Em **Filtrar conversas**, digite `plant`; depois apague.
4. Clique em **Geral**.

**Resultado esperado:** o menu lateral tem **Chat**, **Canais** e **Buscar
mensagens**. A lista de conversas tem **Geral** e **Plantão da enfermagem**
(com o número de não lidas); o filtro deixa só o Plantão e, apagado, volta a
lista inteira. O **Geral** mostra "Canal geral para toda a equipe" e as duas
mensagens semeadas, e o campo de escrever diz "Mensagem para #Geral".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-02 · Enviar mensagem num canal ★

**Pré-condição:** navegador A com `teste.enfermagem`, navegador B com
`teste.ccih`, os dois no **Plantão da enfermagem**.

**Passos**

1. No A, escreva `Teste de mensagem do plantão` e tecle Enter (ou clique em
   **Enviar (Enter)**).
2. Olhe o navegador B sem recarregar a página.
3. No B, responda `Recebido (teste)`.

**Resultado esperado:** a mensagem aparece na hora no A, com o nome e o
horário; em poucos segundos aparece também no B, sem recarregar; a resposta
do B aparece no A. Se o B estiver em outro canal, o **Plantão da
enfermagem** mostra o número de não lidas.

> **★ Como no portal desta versão de testes** — o envio voltou a funcionar no
> portal atual (o defeito da produção, em que nenhuma mensagem saía) e o app
> novo envia do mesmo jeito: canais, conversas diretas, respostas e anexos.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-03 · Editar a própria mensagem

**Pré-condição:** logado como `teste.enfermagem`, com a mensagem do CHAT-02.

**Passos**

1. Passe o mouse sobre a sua mensagem e clique em **Editar**.
2. No campo **Editar mensagem**, mude o texto para
   `Teste de mensagem do plantão, corrigida` e tecle Enter.
3. Passe o mouse sobre a mensagem `Recebido (teste)`, do Teste CCIH.

**Resultado esperado:** o texto muda e a mensagem ganha a marca
"(editada)". Na mensagem da outra pessoa não aparecem **Editar** nem
**Excluir**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-04 · Excluir a própria mensagem dentro do prazo

**Pré-condição:** navegador A com `teste.enfermagem`, B com `teste.ccih`,
os dois no **Plantão da enfermagem**. O prazo padrão para excluir é de 1
minuto depois do envio. (Este caso e o CHAT-21 usam a mesma mensagem.)

**Passos**

1. No A, clique em **Anexar arquivo**, escolha a imagem sem dado pessoal,
   escreva `Mensagem para excluir (teste)` e envie.
2. No B, confira que a mensagem e a imagem chegaram.
3. No A, logo em seguida (antes de 1 minuto), passe o mouse sobre ela,
   clique em **Excluir** e confirme.

**Resultado esperado:** a mensagem some no A na hora e no B em poucos
segundos, sem recarregar.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-05 · Depois do prazo, a mensagem não pode ser excluída

**Pré-condição:** logado como `teste.enfermagem`, no **Plantão da
enfermagem**.

**Passos**

1. Envie `Mensagem antiga (teste)` e passe o mouse sobre ela.
2. Espere mais de 1 minuto e passe o mouse de novo.

**Resultado esperado:** no passo 1 o botão **Excluir** aparece; no passo 2
não aparece mais. Se a página ainda mostrar o botão (por exemplo, com o
relógio do computador atrasado) e você clicar, o sistema recusa: "Só é
possível excluir mensagens até 1 minuto após o envio.".

O prazo vale também para quem modera, como no portal atual, salvo se o
administrador ligar a exceção do moderador na configuração do chat
(Administração).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-06 · Reagir com emoji

**Pré-condição:** logado como `teste.ccih`, no **Plantão da enfermagem**.

**Passos**

1. Passe o mouse sobre a mensagem "Passagem de plantão de teste: sem
   intercorrências." e clique em **Reagir**.
2. Na janela **Reagir com emoji**, escolha 👍.
3. Clique de novo no 👍 que apareceu embaixo da mensagem.

**Resultado esperado:** o 👍 aparece embaixo da mensagem com o número 1;
parando o mouse em cima (ou com o leitor de tela), aparece quem reagiu
("Teste CCIH/SESMT (perfil fictício)"). Ao clicar de novo, a reação sai.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-07 · Responder em thread e citar

**Pré-condição:** navegador A com `teste.ccih`, B com `teste.enfermagem`, no
**Plantão da enfermagem**.

**Passos**

1. No A, passe o mouse sobre a mensagem "Passagem de plantão de teste..." e
   clique em **Responder em thread**. No painel **Thread**, em **Responder na
   thread**, escreva `Resposta na thread (teste)` e tecle Enter. Feche o
   painel (Esc).
2. No B, confira a mensagem original e o sino.
3. No A, passe o mouse sobre `Recebido (teste)` e clique em **Citar**;
   escreva `Citando (teste)` depois do trecho citado e envie.

**Resultado esperado:** a thread abre ao lado e a resposta fica nela; a
mensagem original mostra "1 resposta" também no B; o B recebe no sino
"Teste CCIH/SESMT (perfil fictício) respondeu sua mensagem em #Plantão da
enfermagem". O campo de escrever recebe
`> Teste CCIH/SESMT (perfil fictício): Recebido (teste)` e a mensagem
enviada mostra o trecho citado destacado.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-08 · Mencionar uma pessoa

**Pré-condição:** navegador A com `teste.rh`, B com `teste.qualidade`.

**Passos**

1. No A, no **Geral**, envie `@teste.qualidade pode conferir? (teste)`
   (ao digitar `@teste.q`, a lista de pessoas sugere o Teste Qualidade; Esc
   fecha a lista).
2. No B, em qualquer tela do app, abra o sino.
3. Clique na notificação.

**Resultado esperado:** o B recebe no sino "Teste RH (perfil fictício)
mencionou você em #Geral"; o clique abre o **Geral** já na mensagem, que
fica destacada por alguns segundos.

Como no portal atual, o link da notificação aponta para a mensagem (o
endereço termina em `#msg-` e o número da mensagem); no app ela também fica
destacada.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-09 · Mensagem direta ◆

**Pré-condição:** navegador A com `teste.rh`, B com `teste.qualidade`.

**Passos**

1. No A, abra a conversa com o **Teste Qualidade** na lista de conversas.
2. Envie `Resposta direta (teste)`.
3. No B, abra o sino e clique em "Teste RH (perfil fictício) enviou uma
   mensagem".

**Resultado esperado:** a conversa tem a mensagem semeada "Oi! Pode revisar
o POP de higienização das mãos? (mensagem fictícia)"; o campo de escrever
diz "Mensagem para Teste Qualidade (perfil fictício)". O aviso no sino do B
não traz o texto da mensagem. O clique no sino do B abre a conversa com a
mensagem nova.

> **◆ Diferente do portal atual** — **Antes:** o aviso no sino mostrava o
> começo da mensagem (conversa direta e resposta em thread), e esse texto
> ficava guardado nos avisos mesmo depois de a mensagem ser editada,
> excluída ou passar do prazo do canal. **Agora:** o aviso diz só quem
> enviou e onde; o texto fica na conversa (LGPD).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-10 · Nova mensagem direta com outra pessoa

**Pré-condição:** navegador A com `teste.enfermagem`; no navegador B, a Ana
ainda não entrou nenhuma vez.

**Passos**

1. No A, clique em **Nova mensagem direta** (na lista de conversas).
2. Em **Buscar pessoa por nome ou e-mail**, digite `Ana` e escolha "Ana
   Teste da Silva".
3. Envie `Olá, Ana (teste)`.
4. No B, entre como `000.000.001-91` com a senha `15031985`; o sistema pede
   a troca de senha: preencha **Nova senha** e **Confirme a nova senha** (uma
   senha de teste, por exemplo `Teste@2026-ana`) e clique em **Salvar nova
   senha**.
5. Ainda no B, abra **Comunicação** e a conversa com o Teste Enfermagem.

**Resultado esperado:** abre uma conversa direta nova com "Ana Teste da
Silva" no título; a Ana tem a notificação no sino ao entrar e vê a conversa
na lista dela, com a mensagem.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-11 · Anexar arquivo

**Pré-condição:** logado como `teste.enfermagem`. Uma imagem **sem dado
pessoal**.

**Passos**

1. No **Plantão da enfermagem**, clique em **Anexar arquivo** e escolha a
   imagem. Tecle Enter (pode enviar só o anexo, sem texto).
2. Clique na imagem.
3. Entre como `teste.ccih` e abra o mesmo anexo.

**Resultado esperado:** a mensagem mostra a imagem com o nome do arquivo;
ela abre para quem participa do canal (o Teste Enfermagem e o Teste CCIH).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-12 · Explorar canais e entrar num canal público

**Pré-condição:** logado como `teste.enfermagem` (não participa do canal
**Manutenção**).

**Passos**

1. No menu, clique em **Canais**.
2. Na página **Explorar canais**, confira os canais.
3. No cartão **Manutenção**, clique em **Entrar**.

**Resultado esperado:** a página mostra "Canais públicos da organização. ..."
com **Geral** e **Plantão da enfermagem** (botão **Abrir**) e **Manutenção**
(botão **Entrar**). Depois de entrar, o canal **Manutenção** abre, com a
mensagem "O gerador passa pelo teste mensal no dia 31 (exemplo).", e passa a
aparecer na lista de conversas.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-13 · Criar canal privado

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. Em **Canais**, clique em **Novo canal**.
2. **Nome do canal** `teste-privado-rh`, **Tipo** Privado, uma **Descrição**,
   e em **Adicionar membros** escolha "Teste Qualidade (perfil fictício)
   (Analista da qualidade)". Clique em **Criar canal**.
3. Envie `Mensagem privada de teste`.
4. Entre como `teste.qualidade` e abra **Comunicação**.

**Resultado esperado:** aparece "Canal criado com sucesso." e o canal abre;
ele está na lista do Teste RH (adicionado automaticamente) e do Teste
Qualidade, com a mensagem.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-15 · Buscar mensagens

**Pré-condição:** logado como `teste.enfermagem`, depois do CHAT-13.

**Passos**

1. No menu, clique em **Buscar mensagens**.
2. Em **Buscar mensagens, pessoas ou canais**, digite `plantão` e tecle
   Enter.
3. Busque `privada`.

**Resultado esperado:** a página avisa "A busca de mensagens considera apenas
os canais e conversas de que você participa."; o passo 2 traz mensagens do
**Plantão da enfermagem**; o passo 3 diz "Nenhum resultado para "privada"."
(a mensagem do canal privado do RH não aparece).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-16 · Status e favoritos

**Pré-condição:** navegador A com `teste.enfermagem`, B com `teste.ccih`, os
dois no **Plantão da enfermagem**.

**Passos**

1. No A, em **Meu status**, escolha **Não perturbe**.
2. No B, clique em **Membros** no alto do canal e confira o Teste
   Enfermagem.
3. No A, clique na estrela **Favorito** no alto do canal.
4. No A, volte **Meu status** para **Disponível**.

**Resultado esperado:** o B vê o Teste Enfermagem como "Não perturbe" (em
até 30 segundos, sem recarregar). O canal favorito passa para a seção de
favoritos, no topo da lista do A.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-17 · Mensagens fixadas (moderação)

**Pré-condição:** logado como `admin` (tem a permissão de moderar), no
**Geral**.

**Passos**

1. Passe o mouse sobre a mensagem "Lembrete: a campanha de vacinação
   (fictícia) começa na semana que vem." e clique em **Fixar**.
2. Clique em **Mensagens fixadas (1)** no alto do canal.
3. Entre como `teste.rh`, abra o **Geral** e passe o mouse sobre a mesma
   mensagem.
4. Como `admin`, feche o painel (Esc), passe o mouse sobre a mensagem e
   clique em **Desafixar**.

**Resultado esperado:** a mensagem aparece no painel de fixadas. O
`teste.rh` (membro comum) não tem **Fixar** nem **Desafixar**. Depois do
passo 4, o botão volta a ser só **Mensagens fixadas** (sem número).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-19 · Funcionário no chat

**Pré-condição:** Bruno, `000.000.002-72`.

**Passos**

1. Entre como Bruno e abra **Comunicação** pelo Início.
2. No menu, clique em **Canais**.

**Resultado esperado:** o Bruno vê **Geral** e **Manutenção** (de que
participa) e não vê **Plantão da enfermagem** na lista de conversas; em
**Canais** o Plantão aparece com o botão **Entrar** (é público).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## O que não deve acontecer

### CHAT-14 · Não deve acontecer: ver canal privado de que não participa

**Pré-condição:** o canal privado do CHAT-13 existe. Logado como
`teste.enfermagem`.

**Passos**

1. Confira a lista de conversas e a página **Explorar canais**.
2. Peça a quem fez o CHAT-13 o número do canal (aparece no endereço da
   página, `/app/chat/canal/<número>`) e abra esse endereço.

**Resultado esperado:** o canal "teste-privado-rh" não aparece em lugar
nenhum para o Teste Enfermagem; o endereço direto mostra "Canal não
encontrado ou você não participa dele." e volta para o chat, sem nenhuma
mensagem do canal privado. (Canal **público** é diferente: abrir o endereço
de um canal público oferece entrar nele, como no CHAT-12.)

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-18 · Não deve acontecer: perfil sem chat abre o módulo

**Pré-condição:** logado como `teste.semacesso`.

**Passos**

1. Confira o Início: não há o cartão **Comunicação**.
2. Abra `/app/chat` pela barra de endereço.

**Resultado esperado:** **Acesso negado** com "Você não tem acesso a este
módulo. Solicite ao administrador.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-21 · A mensagem excluída leva o anexo junto ◆ (novo)

**Pré-condição:** o CHAT-04 feito; navegador B com `teste.ccih`. Antes de o
A excluir a mensagem do CHAT-04, copie no B o endereço da imagem (botão
direito na imagem → "Copiar endereço da imagem").

**Passos**

1. Depois da exclusão do CHAT-04, cole o endereço copiado numa aba nova do
   B.

**Resultado esperado:** a imagem não abre mais (página de "não encontrado").

> **◆ Diferente do portal atual** — **Antes:** a mensagem excluída sumia da
> tela, mas o texto continuava gravado e o anexo continuava no servidor, e
> quem tinha o endereço ainda abria a imagem. **Agora:** ao excluir, o texto
> é apagado e o anexo é apagado do servidor.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Celular

### CHAT-20 · Chat no celular

**Pré-condição:** celular com o navegador, logado como `teste.enfermagem`;
um computador com `teste.ccih` no **Plantão da enfermagem**.

**Passos**

1. No celular, abra **Comunicação**.
2. Toque em **Abrir lista de conversas** e escolha o **Plantão da
   enfermagem**.
3. Toque em **Anexar arquivo**, escolha a foto de uma folha em branco,
   escreva `Do celular (teste)` e envie.

**Resultado esperado:** a lista de conversas abre e fecha; o campo de
escrever fica visível acima do teclado e a página não rola para os lados; a
mensagem e a foto aparecem no computador do Teste CCIH.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### CHAT-22 · Endereço de imagem de fora vira só link ◆ (novo)

**Pré-condição:** como no CHAT-20.

**Passos**

1. No celular (ou no computador), envie
   `Do celular (teste) https://example.com/foto.png`.
2. No computador do Teste CCIH, confira a mensagem.

**Resultado esperado:** o endereço aparece como link clicável, e nenhuma
imagem de fora é carregada na conversa.

> **◆ Diferente do portal atual** — **Antes:** um endereço terminado em
> `.png`, `.jpg` etc. virava a própria imagem dentro da conversa, carregada
> de um site de fora (o site ficava sabendo quem leu a mensagem e quando).
> **Agora:** vira só um link; quem quiser abre. Só os anexos enviados pelo
> próprio chat aparecem como imagem (padrão a confirmar pelo dono, D3).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |
