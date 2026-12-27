# Roteiro de testes — RH (parte d) no app novo

Versão de 26/12/2026, para o app novo (migração total). É o roteiro de
[`docs/roteiro-de-testes/rh.md`](../../docs/roteiro-de-testes/rh.md) reescrito
para as telas do app, **com os mesmos códigos**, para comparar caso a caso com
o que os testadores já fizeram no portal atual
([plano, §7.3](migracao-total.md#73-roteiro-dos-testadores-no-app-novo-módulo-a-módulo)).
Esta é a **parte (d)** do RH: o Dashboard (painel com os gráficos), a busca
global (Ctrl+K), a Minha Área do funcionário (férias, solicitações, brindes e
vacinas pelo portal), as Solicitações ao RH e os Brindes. A parte (a) e a
parte (b) estão em [`roteiro-rh.md`](roteiro-rh.md); a parte (c) (denúncias,
comunicados, pesquisas, recrutamento, onboarding e aniversariantes) tem o seu
roteiro próprio, em [`roteiro-rh-parte-c.md`](roteiro-rh-parte-c.md). A execução no ambiente de testes está em
[`porte-rh-parte-d.md`, §17.3](porte-rh-parte-d.md#173-roteiro-dos-testadores-no-ambiente-de-testes).

Para a equipe do RH, a CCIH e a TI. Não é preciso saber programar.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes (o app
  novo fica em `/app`). A senha de teste é `Teste@2026` e só existe no
  ambiente de testes.
- **Dados fictícios:** use só os nomes, CPFs (padrão `000.000.0XX-XX`) e
  e-mails (`@example.com`) deste roteiro. Nos campos de texto (assunto,
  detalhes, motivo, resposta), escreva só texto inventado; no comprovante de
  vacina, uma imagem **sem dado pessoal** (uma foto de uma folha em branco).
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata, a tela e o horário). Informe o ID do caso ao relatar.
- **◆ Diferente do portal atual:** casos em que o app novo faz diferente de
  propósito (segurança, LGPD ou decisão do dono). O quadro diz como era e como
  é agora.
- **Ordem:** faça os casos na ordem abaixo, num ambiente recém-zerado e
  **antes dos casos de vacinas da parte (b)**: o RH-43 lê a sorologia
  pendente do Fábio, que o RH-16 da parte (b) registra. O RH-30 aprova as
  férias que o RH-38 pede; o RH-71 usa os brindes e os pontos do RH-70. Para
  repetir do zero, peça à TI para **zerar o ambiente**.
- **Com a parte (c) (junção de 27/12/2026):** a Minha Área do funcionário
  mostra as abas **Início**, **Férias**, **Solicitações**, **Comunicados**,
  **Pesquisas**, **Brindes**, **Vacinas** e **Denúncias**, nas posições do
  portal (cada aba com a sua permissão; o funcionário do ambiente tem todas);
  o Dashboard tem o cartão **Vagas Abertas**, o quadro **Aniversariantes** e
  o gráfico **Candidatos por Status**, e o menu, os itens da parte (c)
  (Aniversariantes, Processos Seletivos, Banco de Talentos, Comunicados,
  Pesquisas, Onboarding). Os casos dessas telas estão em
  [`roteiro-rh-parte-c.md`](roteiro-rh-parte-c.md).
- **Endereços antigos:** os links das notificações continuam no formato do
  portal atual (`index.php?m=rh&...`); o sino do app leva cada um à tela nova
  (a solicitação nova abre **Solicitações** filtrada pelas pendentes; a
  resposta abre a Minha Área na aba **Solicitações**; o resgate abre
  **Brindes** filtrado pelos pendentes).
- **Códigos novos:** os casos que não existem no roteiro do portal começam em
  **RH-70**, para não colidir com os novos das partes (b) e (c).

### Contas usadas neste roteiro

| Login              | Perfil                         | O que vê na parte (d)                                                        |
| ------------------ | ------------------------------ | ---------------------------------------------------------------------------- |
| `teste.rh`         | RH                             | Dashboard, Solicitações, Brindes (gestão), a busca global                    |
| `teste.ccih`       | CCIH                           | Funcionários e Vacinas (sem o Dashboard): o cartão RH abre em Funcionários   |
| `teste.enfermagem` | Enfermagem                     | Escalas e Agenda (sem o Dashboard): o cartão RH abre em Escalas              |
| `000.000.002-72`   | Funcionário (Bruno)            | A Minha Área com as abas do portal                                           |
| `000.000.007-87`   | Funcionária (Gabriela)         | A Minha Área (senha inicial `31121991`, com troca obrigatória)               |
| `000.000.006-04`   | Funcionário (Fábio)            | A Minha Área depois do RH-43 (senha inicial `12091983`, com troca)           |
| `admin`            | Administrador, sem funcionário | O Dashboard; na Minha Área, o aviso de quem não está vinculado a funcionário |

---

## Perfil RH: o Dashboard

### RH-01 · Dashboard do RH

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. No Início, clique no cartão **RH**.
2. Confira os quadros da página e o menu lateral.

**Resultado esperado:** abre o **Dashboard** com: o aviso **Vacinas dos
funcionários** ("… com vacina vencida · … vencendo · … com esquema
pendente"), os gráficos **Funcionários por Departamento**, **Tipos de
Contrato (Ativos)** e **Vencimentos nos Próximos 6 Meses**, a tabela
**Vencimentos Próximos** (com o "ASO periódico" do João Protótipo Dias,
"Em …d"), **Hoje** e **Indicadores**. O menu lateral tem, nesta ordem,
Dashboard, Funcionários, Vencimentos, Férias, Escalas, Agenda, Treinamentos,
Aniversariantes, Processos Seletivos, Banco de Talentos, Comunicados,
Pesquisas, Solicitações, Brindes, Onboarding e Vacinas. **Não** aparecem
**Denúncias** nem **Minha Área**.

> **◆ Diferente do portal atual** — o Dashboard tem o botão **Buscar**, que
> abre a mesma janela do Ctrl+K (no portal, só o atalho). Os gráficos têm o
> botão **Ver como tabela** (os mesmos números em texto, para leitor de tela e
> impressão).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-02 · Gráfico de vencimentos dos próximos 6 meses

**Pré-condição:** logado como `teste.rh`. Este caso é ainda mais importante se
for feito num dia **29, 30 ou 31**.

**Passos**

1. Abra o **Dashboard**.
2. No gráfico **Vencimentos nos Próximos 6 Meses**, clique em **Ver como
   tabela** e leia a coluna dos meses.

**Resultado esperado:** 6 meses seguidos, começando no mês atual, sem repetir
nem pular nenhum (ex.: em dezembro, Dez/26, Jan/27, Fev/27, Mar/27, Abr/27,
Mai/27). A "Anuidade do conselho" da Carla (vence em 28/02/2027) conta em
Fev/27, se fevereiro estiver na janela.

> **★ Como no portal atual depois da correção** — o gráfico parte do dia 1
> (correção D9/D11). O painel guarda as contas por 5 minutos: se acabou de
> mudar algo, recarregue depois de 5 minutos.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-49 (parte d) · Cartão RH para quem não tem o painel

**Pré-condição:** contas `teste.enfermagem` e `teste.ccih`.

**Passos**

1. Entre como `teste.enfermagem` e clique no cartão **RH** do Início.
2. Entre como `teste.ccih` e clique no cartão **RH** do Início.

**Resultado esperado:** passo 1, abre **Escalas** (o primeiro item do menu do
RH desse perfil); passo 2, abre **Funcionários**. Em nenhum dos dois aparece
"Acesso negado" nem "Você não tem permissão para esta ação. Solicite ao
administrador.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Perfil funcionário: a Minha Área

### RH-37 · Minha Área do funcionário

**Pré-condição:** Bruno, `000.000.002-72` / `Teste@2026`.

**Passos**

1. Entre como o Bruno e clique no cartão **RH**.
2. Passe pelas abas **Início**, **Férias**, **Solicitações**,
   **Comunicados**, **Pesquisas**, **Brindes**, **Vacinas** e **Denúncias**.
3. Confira o menu lateral.

**Resultado esperado:** o RH abre direto na Minha Área, com o nome "Bruno
Fictício Souza" e as abas acima. O menu lateral mostra **Minha Área** (marcada
como a página atual) e não mostra Funcionários, Vacinas do RH, Dashboard nem
Vencimentos. Em **Vacinas**, a influenza aparece **Em dia** e as outras
vacinas como pendentes.

> **◆ Diferente do portal atual** — a Minha Área fica dentro do app (menu,
> sino e cabeçalho do app), e não numa página à parte.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-25 (parte d) · O pedido de regularização aparece na Minha Área

**Pré-condição:** `teste.rh`; depois o Bruno. Os passos 1 e 2 do RH-25 (ficha
e lista de solicitações de vacina) estão no roteiro da parte (b).

**Passos**

1. Como `teste.rh`, na ficha do **Bruno Fictício Souza**, aba **Vacinas**,
   clique em **Solicitar regularização de tudo** e confirme.
2. Entre como o Bruno e abra a Minha Área, aba **Vacinas**.

**Resultado esperado:** passo 1, "… solicitação(ões) enviada(s)."; passo 2, o
quadro **O RH pediu comprovantes** lista o que regularizar ("regularizar o
esquema" ou "renovar (vencida/vencendo)").

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-38 · Férias começando em 29/02 pedidas pelo portal

**Pré-condição:** Gabriela, `000.000.007-87` / `31121991` (troca obrigatória
no primeiro acesso: troque para uma senha só de testes e anote).

**Passos**

1. Entre como a Gabriela, troque a senha e abra **RH** > aba **Férias**.
2. Em **Minhas férias**, leia a coluna **Aquisitivo** do pedido de 29/02/2028.
3. Em **Solicitar férias**, deixe o período aquisitivo em branco. Em **Início
   das férias**, `29/02/2032`; em **Fim das férias**, `14/03/2032`. Clique em
   **Enviar solicitação ao RH**.
4. Leia a nova linha em **Minhas férias**.

**Resultado esperado:** passo 2, "28/02/2027 – 29/02/2028". Passo 3, **Dias de
gozo** mostra "15 dia(s)" e aparece "Solicitação de férias enviada para
aprovação do RH.". Passo 4, a coluna **Aquisitivo** mostra "28/02/2031 –
29/02/2032" e o status "Solicitada".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-39 · Férias repetidas, no passado ou com mais de 30 dias são recusadas

**Pré-condição:** logado como a Gabriela (RH-38).

**Passos**

1. Peça férias de `29/02/2028` a `14/03/2028` de novo.
2. Peça férias começando ontem.
3. Peça de `01/07/2033` a `31/07/2033` (31 dias).

**Resultado esperado:** passo 1, "Você já possui férias (solicitadas ou
aprovadas) nesse período."; passo 2, o navegador não deixa enviar uma data
passada (o campo marca o erro); passo 3, **Dias de gozo** mostra "31 dia(s)" e
aparece "O período não pode exceder 30 dias.". Nada é gravado nos três.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-30 · Solicitações: aprovar as férias pedidas pelo portal

**Pré-condição:** logado como `teste.rh`; depois do RH-38.

**Passos**

1. No menu do RH, abra **Solicitações**. Na linha das férias da Gabriela
   (29/02/2032), clique no visto verde (**Aprovar (aprova as férias)**).
2. Abra **Férias**.
3. Entre como a Gabriela e abra a Minha Área, aba **Férias**.

**Resultado esperado:** passo 1, "Solicitação aprovada."; passo 2, as férias
aparecem **Aprovada**; passo 3, em **Minhas férias** o status é "Aprovada", com
"por Teste RH (perfil fictício) em dd/mm/aaaa hh:mm".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-40 · Solicitação ao RH pela Minha Área

**Pré-condição:** Bruno logado; depois `teste.rh`.

**Passos**

1. Como Bruno, na aba **Solicitações**, em **Nova solicitação**, abra a lista
   **Tipo**: não há **Férias** (o formulário diz "Férias são solicitadas na
   aba Férias."). Escolha **Declaração**, **Assunto** `Declaração de vínculo
(teste)` e um texto inventado em **Detalhes**. Clique em **Enviar**.
2. Como `teste.rh`, abra o sino e clique no aviso "Nova solicitação:
   Declaração de vínculo (teste)". Na linha do Bruno, clique no visto verde
   (**Aprovar**).
3. Como Bruno, abra o sino e clique no aviso "Solicitação aprovada:
   Declaração de vínculo (teste)".

**Resultado esperado:** passo 1, "Solicitação enviada ao RH." e a solicitação
em **Minhas solicitações** como "Pendente"; passo 2, o aviso abre
**Solicitações** filtrada pelas pendentes e a aprovação diz "Solicitação
aprovada."; passo 3, o aviso abre a Minha Área na aba **Solicitações**, com a
solicitação "Aprovada".

> **◆ Diferente do portal atual** — uma solicitação já aprovada ou rejeitada
> não pode ser respondida de novo ("Esta solicitação já foi respondida."); no
> portal, uma segunda resposta passava por cima da primeira.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-42 · Enviar comprovante de vacina pela Minha Área

**Pré-condição:** Bruno logado; uma imagem **sem dado pessoal** à mão.

**Passos**

1. Na aba **Vacinas**, em **Enviar comprovante de vacina**, escolha **Vacina**
   COVID-19 (vacina atualizada) e **Data da aplicação** amanhã, sem anexo, e
   clique em **Enviar para o RH**.
2. Troque a data para a semana passada, anexe a imagem em **Comprovante (foto
   do cartão ou PDF)** e clique em **Enviar para o RH**.
3. Como `teste.ccih`, abra a ficha do Bruno, aba **Vacinas**, **Histórico de
   COVID-19 (vacina atualizada)** e clique em **Validar**.
4. Como Bruno, volte à aba **Vacinas**.

**Resultado esperado:** passo 1, o navegador não deixa enviar (data no futuro
e anexo obrigatório marcados no formulário); passo 2, "Comprovante enviado. O
RH vai validar o registro." e a COVID-19 mostra "comprovante enviado,
aguardando validação do RH"; passo 3, "Comprovante validado."; passo 4, a
COVID-19 do Bruno fica **Em dia**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-43 · Minha Área mostra "sorologia pendente"

**Pré-condição:** o Fábio não tem acesso. Faça **antes do RH-16** da parte
(b) (que registra a sorologia dele). O passo 1 é do RH.

**Passos**

1. Como `teste.rh`, na ficha do **Fábio Teste Nunes**, quadro **Acesso ao
   sistema**, clique em **Criar acesso padrão**.
2. Entre como o Fábio: `000.000.006-04` / `12091983`. Troque a senha.
3. Abra **RH** > aba **Vacinas** e leia a linha da **Hepatite B**.

**Resultado esperado:** passo 1, "Acesso criado: login 000.000.006-04 …";
passo 3, "3 de 3 dose(s) · última em dd/mm/aaaa · sorologia pendente (a
partir de dd/mm/aaaa)" com o status **Esquema incompleto** (a data é 30 dias
depois da última dose).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-50 · Minha Área no celular

**Pré-condição:** celular com o navegador; Bruno.

**Passos**

1. Entre como o Bruno no celular e abra **RH**.
2. Passe pelas abas da Minha Área.
3. Na aba **Vacinas**, escolha **Vacina** Hepatite A e uma data de 3 dias
   atrás; toque em **Comprovante (foto do cartão ou PDF)** (o celular oferece
   a câmera), fotografe uma folha em branco e toque em **Enviar para o RH**.

**Resultado esperado:** a página não rola para o lado em nenhuma aba; os
formulários dá para preencher com o dedo; o envio pela câmera dá "Comprovante
enviado. O RH vai validar o registro.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Casos novos da migração

### RH-70 · Brinde: o RH cadastra e lança pontos, o funcionário troca, o RH aprova e entrega (novo)

**Pré-condição:** `teste.rh`; depois o Bruno.

**Passos**

1. Como `teste.rh`, em **Brindes**, clique em **Novo brinde** três vezes e
   cadastre: `Caneca do hospital (teste)`, **Custo em pontos** 30, **Estoque**
   2; `Squeeze (teste)`, **Custo em pontos** 10, **Estoque** 1; e
   `Mochila (teste)`, **Custo em pontos** 100, sem estoque.
2. Na ficha do Bruno, aba **Pontuação**, em **Lançar pontos**: **Pontos** 50,
   **Motivo** `Plantão extra (teste)`; clique em **Lançar**.
3. Como Bruno, na Minha Área, aba **Brindes**, leia o **Saldo disponível para
   troca** e clique em **Trocar** na Caneca; confirme.
4. Como `teste.rh`, abra o sino e clique no aviso "Resgate de brinde: Caneca
   do hospital (teste)". Na linha do Bruno, escreva em **Resposta**
   `Retirar no RH (teste)` e clique no visto verde (**Aprovar (lança os
   pontos)**).
5. Como Bruno, recarregue a aba **Brindes**.
6. Como `teste.rh`, em **Status dos resgates** escolha **Aprovada** e clique
   em **Marcar como entregue** na linha do Bruno.
7. Como Bruno, recarregue a aba **Brindes**.

**Resultado esperado:** passo 1, "Brinde cadastrado." três vezes e a Mochila
com estoque "ilimitado" no catálogo; passo 2, "Pontos lançados com
sucesso."; passo 3, saldo 50, a confirmação "Trocar 30 pontos por "Caneca do
hospital (teste)"?", "Resgate solicitado! O RH vai avaliar e você será
avisado." e o saldo "50 acumulados − 30 reservados", com a caneca **Pendente**
em **Meus resgates**; passo 4, o aviso abre **Brindes** filtrado pelos
pendentes e a aprovação diz "Resgate aprovada."; passo 5, a caneca
**Aprovada** com a resposta do RH e o saldo "20 acumulados − 0 reservados";
passo 6, "Resgate entregue."; passo 7, a caneca **Entregue**.

> **◆ Diferente do portal atual** — o resgate reserva os pontos e o estoque
> na hora (em transação): dois resgates ao mesmo tempo não passam do saldo nem
> do estoque, e aprovar sem estoque dá "Brinde sem estoque — não é possível
> aprovar." sem gravar nada. As mensagens seguem o portal ("Resgate
> aprovada.", "Resgate entregue.", "Resgate cancelada.").

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-71 · Brinde sem saldo fica desligado; o último do estoque some quando reservado (novo)

**Pré-condição:** o RH-70 feito (Bruno com 20 pontos livres).

**Passos**

1. Como Bruno, na aba **Brindes**, leia a linha da Mochila.
2. Clique em **Trocar** no Squeeze (o único do estoque) e confirme.
3. Como `teste.rh`, em **Brindes** (pendentes), clique em **Cancelar** na
   linha do Squeeze do Bruno e confirme.
4. Como Bruno, recarregue a aba **Brindes**.

**Resultado esperado:** passo 1, o botão da Mochila está desligado e a linha
diz "Faltam 80 pts"; passo 2, "Resgate solicitado!…", o Squeeze sai do
catálogo (a única unidade ficou reservada) e o saldo fica "20 acumulados − 10
reservados"; passo 3, a confirmação "Cancelar este resgate?" e "Resgate
cancelada."; passo 4, o Squeeze volta ao catálogo e o saldo volta a "20
acumulados − 0 reservados".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-72 · Busca global (Ctrl+K) sem CPF na janela e sem o termo no endereço (novo)

**Pré-condição:** logado como `teste.rh`, no Dashboard.

**Passos**

1. Com a página carregada, aperte **Ctrl+K** (ou clique em **Buscar**).
2. Em **Buscar no RH**, digite `Fictício`.
3. Clique no resultado do Bruno.

**Resultado esperado:** passo 1, abre a janela **Busca global do RH**; passo
2, o Bruno aparece com o cargo e o setor ("Técnico(a) de manutenção ·
Manutenção"), **sem** CPF, e-mail, telefone ou nascimento; passo 3, abre a
ficha dele. Em nenhum momento o termo digitado aparece na barra de endereço.

> **◆ Diferente do portal atual** — no portal, a busca ia no endereço
> (`page=search&action=q&q=…`, que fica no histórico do navegador e nos
> registros do servidor) e a resposta levava o CPF e o e-mail do
> funcionário. Agora o termo vai no corpo do pedido e a resposta só leva o
> que a janela mostra; o CPF continua valendo como busca, mas só os 11
> dígitos exatos. O termo tem de 2 a 100 caracteres.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-73 · Quem não está vinculado a um funcionário vê o aviso na Minha Área, sem laço (novo)

**Pré-condição:** logado como `admin` (sem funcionário vinculado).

**Passos**

1. Clique no cartão **RH**.
2. Abra `/app/rh/minha-area` pela barra de endereço e espere alguns segundos.
3. Clique em **Ir para o Dashboard**.

**Resultado esperado:** passo 1, abre o **Dashboard**; passo 2, a página fica
na Minha Área com o aviso "Seu usuário não está vinculado a um funcionário —
a Minha Área é exclusiva de funcionários." (sem pular para outra página);
passo 3, volta ao **Dashboard**.

> **◆ Diferente do portal atual** — no portal, quem não tinha vínculo era
> levado para outra página com o aviso no alto (o Dashboard, para quem o vê;
> senão, o Início do portal). Agora a Minha Área mostra o aviso e fica nela,
> com o link **Ir para o Dashboard** para quem tem o Dashboard; nenhuma
> combinação de permissões e vínculo leva de uma tela à outra em laço.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |
