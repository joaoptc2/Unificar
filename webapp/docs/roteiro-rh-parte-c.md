# Roteiro de testes — RH (parte c) no app novo

Versão de 25/12/2026, para o app novo (migração total). É o roteiro de
[`docs/roteiro-de-testes/rh.md`](../../docs/roteiro-de-testes/rh.md) reescrito
para as telas do app, **com os mesmos códigos**, para comparar caso a caso com
o que os testadores já fizeram no portal atual
([plano, §7.3](migracao-total.md#73-roteiro-dos-testadores-no-app-novo-módulo-a-módulo)).
Esta é a **parte (c)** do RH: canal de denúncias anônimo, comunicados,
pesquisas, processos seletivos (com as vagas públicas e o banco de talentos),
onboarding e aniversariantes. A parte (a) está em
[`roteiro-rh.md`](roteiro-rh.md); a Minha Área do funcionário (com as abas
Comunicados, Pesquisas e Denúncias desta parte) está no roteiro da parte (d),
[`roteiro-rh-parte-d.md`](roteiro-rh-parte-d.md). A execução no ambiente de testes está em
[`porte-rh-parte-c.md`, §17.4](porte-rh-parte-c.md#174-roteiro-dos-testadores-no-ambiente-de-testes).

Para a equipe do RH, a comissão de ética e a TI. Não é preciso saber programar.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes (o app
  novo fica em `/app`). A senha de teste é `Teste@2026` e só existe no
  ambiente de testes.
- **Dados fictícios:** use só os nomes e os e-mails (`@example.com`) deste
  roteiro. Nas denúncias, escreva só texto inventado: nada de nome de colega,
  fato real ou dado de saúde.
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata, a tela e o horário). Informe o ID do caso ao relatar.
- **◆ Diferente do portal atual:** casos em que o app novo faz diferente de
  propósito (segurança, LGPD ou decisão do dono). O quadro diz como era e como
  é agora.
- **Casos que mudam dados:** faça na ordem do roteiro (o RH-41 lê o
  comunicado do RH-36; o RH-44 abre a denúncia que a comissão lê); para
  repetir do zero, peça à TI para **zerar o ambiente**.
- **Minha Área (parte d, junção de 27/12/2026):** o funcionário chega aos
  comunicados, às pesquisas e ao canal de denúncias também pelas abas
  **Comunicados**, **Pesquisas** e **Denúncias** da Minha Área; o menu do RH
  (**Comunicados**, **Pesquisas**) continua mostrando a ele só o que é do
  portal, e o canal continua em `/app/canal/denuncia`.
- **Endereços antigos:** os links das notificações continuam no formato do
  portal atual (`index.php?m=rh&...`); o sino do app leva cada um à tela nova
  (o comunicado abre na página de leitura; a consulta de denúncia, em
  `/app/canal/acompanhar`, sem levar protocolo nem chave no endereço).
- **Códigos novos:** os casos que não existem no roteiro do portal começam em
  **RH-60**, para não colidir com os novos da parte (b) (RH-54 e RH-55).

### Contas usadas neste roteiro

| Login            | Perfil                         | O que vê na parte (c)                                                                                          |
| ---------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `teste.rh`       | RH                             | Aniversariantes, Processos Seletivos, Banco de Talentos, Comunicados, Pesquisas, Onboarding (não as denúncias) |
| `000.000.002-72` | Funcionário (Bruno)            | Comunicados e Pesquisas do portal; o canal de denúncias                                                        |
| `admin`          | Administrador (faz a comissão) | Tudo, inclusive as **Denúncias** (no ambiente, o único perfil com acesso a elas)                               |
| sem login        | Candidato / denunciante        | As vagas públicas, a candidatura e a consulta da denúncia                                                      |

---

## Perfil RH

### RH-35 · Aniversariantes e cartaz A4

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. No menu do RH, clique em **Aniversariantes**.
2. Em **Mês**, escolha **Dezembro** e clique em **Filtrar**; depois
   **Fevereiro**.
3. Clique em **Exportar A4** (abre em outra aba) e, na aba nova, em
   **Imprimir / Salvar em PDF**.

**Resultado esperado:** em dezembro aparece a Gabriela Demo Alves (31/12, com
a idade que ela completa no ano); em fevereiro, a Carla Exemplo Lima (29/02).
O A4 abre numa folha com os nomes e as datas, pronto para salvar em PDF.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-36 · Comunicados com o editor de texto

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. No menu, clique em **Comunicados** e em **Novo comunicado**.
2. **Título** `Comunicado de teste (roteiro)`; **Tipo** Informativo;
   **Resumo** `Teste do editor`.
3. Em **Corpo do comunicado**, escreva `Texto com cor e fundo`. Selecione o
   texto e, na barra do editor, escolha uma cor de letra (**Cor do texto**) e
   uma cor de fundo (**Cor de fundo**). Depois, com o cursor parado no fim da
   linha, clique em **Negrito** sem digitar nada.
4. Deixe **Publicar agora** e **Exibir na Minha Área (portal)** marcados e
   **Enviar por e-mail ao publicar** desmarcado. Clique em **Salvar
   comunicado**.
5. Clique em **Ler completo**, depois em **Editar** e em **Salvar
   alterações** sem mexer. Repita três vezes.

**Resultado esperado:** passo 4, "Comunicado publicado. N funcionário(s)
notificado(s) no portal." e o comunicado aparece na lista. Passo 5, cada
gravação diz "Comunicado atualizado." e, depois das três, o texto continua com
a mesma cor de letra e de fundo, sem espaço ou caractere a mais no fim da
linha. Na barra do editor, as listas de fonte e de tamanho começam por
**Padrão**.

> **★ Como no portal atual depois da correção** — o editor dos Comunicados é
> o mesmo da Intranet e de Documentos: abrir e salvar sem mexer não muda o
> conteúdo (nos Comunicados não há histórico de versões; o efeito visível é o
> texto continuar igual).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-48 · Não deve acontecer: o RH abre as denúncias

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. Confira o menu do RH.
2. Abra `/app/rh/denuncias` pela barra de endereço.

**Resultado esperado:** passo 1, o menu **não** tem **Denúncias**. Passo 2,
"Você não tem permissão para esta ação. Solicite ao administrador.". As
denúncias ficam fora do perfil do RH de propósito (a denúncia pode ser sobre
o próprio RH); só a comissão de ética (no ambiente, o `admin`) vê.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Perfil funcionário (Bruno)

### RH-41 · Comunicado no portal do funcionário

**Pré-condição:** Bruno logado (`000.000.002-72`); o RH-36 feito.

**Passos**

1. Abra o sino (**Notificações**) e clique na notificação do comunicado do
   RH-36.
2. No menu do RH, clique em **Comunicados**. No "Bem-vindo(a) ao ambiente de
   testes", que aparece com o selo **Não lido**, clique em **Ler completo**.
3. Clique em **Voltar aos comunicados**.

**Resultado esperado:** passo 1, abre a leitura do comunicado do RH-36 (o
endereço termina em `/ler`), com o texto e as cores. Passo 2, o comunicado
abre completo. Passo 3, o selo **Não lido** sumiu dos dois.

> **◆ Diferente do portal atual** — o funcionário lê os comunicados pela
> tela **Comunicados** do menu do RH, que mostra a ele só os do portal, ou
> pela aba **Comunicados** da Minha Área (com o número de não lidos). A
> notificação antiga (`index.php?m=rh&page=my&action=announcement`) leva à
> página de leitura nova.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-44 · Canal de denúncias anônimo

**Pré-condição:** Bruno logado; depois `admin` (o único perfil do ambiente com
acesso às denúncias, como a comissão de ética). Escreva só texto inventado.

**Passos**

1. Como Bruno, abra `/app/canal/denuncia`. Preencha **Categoria**,
   **Assunto** e um **Relato** inventado com pelo menos 20 caracteres. Deixe
   **Quer se identificar? (opcional)** em branco. Tente **Enviar denúncia**
   sem marcar a caixa; depois marque "Li como o canal funciona e vou guardar o
   protocolo e a chave." e envie.
2. Anote o **Protocolo** e a **Chave de acompanhamento** numa folha só de
   testes. Abra o Início, volte à página do canal (botão **Voltar** do
   navegador) e recarregue.
3. Saia do app, abra `/app/canal/acompanhar`, digite o protocolo e a chave e
   clique em **Consultar**.
4. Como `admin`, abra **RH** > **Denúncias** e abra a denúncia.
5. Sem login de novo, na consulta do passo 3, escreva uma resposta inventada
   em **Responder à comissão** e clique em **Enviar**.
6. Como `admin`, abra **RH** > **Denúncias**, confira a linha da denúncia e
   abra a denúncia.

**Resultado esperado:** passo 1, sem a caixa marcada o navegador pede para
marcá-la e nada é enviado; com ela, aparece "Denúncia registrada" com o
protocolo (`DEN-...`) e a chave. Passo 2, o recibo **não** aparece de novo
(ele não fica no endereço, no histórico nem no navegador). Passo 3, a consulta
sem login mostra o assunto, a situação e a conversa (o relato não é repetido
ali). Passo 4, a página **Canal de denúncias** diz que as denúncias são
**anônimas por construção**, e a denúncia mostra "Denunciante anônimo.": nem
nome, nem usuário, nem endereço de internet. Passo 5, "Mensagem enviada à
comissão." e a resposta entra na conversa como **"Você · dd/mm/aaaa"**, só com
a data. Passo 6, a linha tem o balão (parando o mouse: "Mensagem do
denunciante aguardando resposta da comissão"); dentro, a resposta aparece como
**"Denunciante · dd/mm/aaaa"**, sem a hora, e nada mostra quem respondeu.

> **◆ Diferente do portal atual** — a denúncia sai do navegador sem a sessão
> (sem cookie e sem o endereço de origem), então nem o servidor sabe quem
> abriu; antes, o pedido levava a sessão de quem denunciava. O aviso à
> comissão sai na rotina da hora seguinte (com a hora cheia), não no momento
> do envio. A consulta antiga (`index.php?m=rh&page=complaint_track`) leva a
> `/app/canal/acompanhar`.
>
> Se o botão mostrar **"Preparando o envio protegido…"** (a página ficou
> aberta muito tempo, ou a primeira tentativa foi recusada), espere sem fechar
> a página: o envio sai sozinho em até um minuto. A espera sorteada separa o
> pedido feito com o seu login do envio sem login, para que um não denuncie o
> outro pelo horário. Na abertura normal da página ela não acontece.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-47 · Não deve acontecer: funcionário abre telas do RH pelo endereço (parte c)

**Pré-condição:** logado como Bruno.

**Passos**

1. Pela barra de endereço, abra `/app/rh/denuncias`.
2. Repita com `/app/rh/aniversariantes`, `/app/rh/recrutamento`,
   `/app/rh/banco-de-talentos` e `/app/rh/onboarding`.

**Resultado esperado:** todas mostram "Você não tem permissão para esta ação.
Solicite ao administrador.". Nenhuma denúncia, candidato ou funcionário
aparece. (As telas da parte a estão no RH-47 de
[`roteiro-rh.md`](roteiro-rh.md).)

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Casos novos da migração

### RH-60 · Pesquisa anônima: criar, responder e ver os resultados (novo)

**Pré-condição:** `teste.rh`; depois Bruno.

**Passos**

1. Como `teste.rh`, abra **Pesquisas** > **Nova pesquisa**. **Título**
   `Pesquisa de clima (roteiro)`, **Status** Ativa, **Anônima** marcada. Na
   pergunta 1 (avaliação), escreva `Como avalia o ambiente?` e marque
   **Obrigatória**. Acrescente uma pergunta **Sim/Não** `Recomendaria o
hospital?`. Clique em **Criar pesquisa**.
2. Como Bruno, abra **Pesquisas**, clique em **Responder** na pesquisa, tente
   enviar sem responder; depois responda as duas e envie.
3. Volte à pesquisa.
4. Como `teste.rh`, abra os **Resultados** da pesquisa.

**Resultado esperado:** passo 1, "Pesquisa criada com 2 pergunta(s)."; passo 2,
a tela marca a obrigatória ("Esta pergunta é obrigatória.") e, ao enviar,
"Resposta registrada. Obrigado por participar!"; passo 3, "Você já respondeu
esta pesquisa. Obrigado pela participação!"; passo 4, **Participantes** 1 e as
respostas por pergunta, sem o nome de quem respondeu.

> **◆ Diferente do portal atual** — na pesquisa anônima, a resposta é gravada
> sem o usuário e com a data da pesquisa (sem a hora), como na correção U4.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-61 · Vaga pública, candidatura e banco de talentos (novo)

**Pré-condição:** `teste.rh`; uma janela anônima (sem login) para a candidata.

**Passos**

1. Como `teste.rh`, abra **Processos Seletivos** > **Nova Vaga**. **Título da
   Vaga** `Técnico(a) de enfermagem (roteiro)`, **Departamento** Enfermagem;
   clique em **Criar Vaga**.
2. Na janela anônima, abra `/app/publico/rh/vagas`, clique em
   **Candidatar-se** na vaga e preencha **Nome Completo** `Candidata Roteiro
Fictícia`, **E-mail** `candidata.roteiro@example.com`, **Área de Atuação**,
   **Experiência Profissional**, marque a política e clique em **Enviar
   Candidatura** (espere alguns segundos antes de enviar).
3. Anote o código, abra **Acompanhar Candidatura** e consulte.
4. Como `teste.rh`, abra a vaga: no cartão da candidata, use **Mover para** >
   **Triagem** e depois **Reprovar** (confirme).
5. Abra **Banco de Talentos**, busque `Candidata Roteiro` e clique em
   **Exportar**.
6. Na janela anônima, consulte o código de novo, abra **Direito ao
   esquecimento (LGPD)** e clique em **Excluir minha candidatura** (confirme).

**Resultado esperado:** passo 1, "Vaga criada com sucesso." e o quadro com
**Inscritos** e as cinco etapas; passo 2, "Inscrição realizada com sucesso!" e
o código; passo 3, o nome e a vaga; passo 4, "Candidato avaliado com
sucesso."; passo 5, ela aparece no banco e o CSV baixa com o cabeçalho
`Nome;E-mail;Telefone;Área;"Vaga Original";Status;Data`; passo 6, "Sua
candidatura e dados pessoais foram removidos do nosso sistema." e o código
deixa de valer ("Candidatura não encontrada. Verifique o código.").

> **◆ Diferente do portal atual** — as páginas públicas não carregam nada de
> fora do domínio; o currículo fica fora da pasta pública e só sai pelo app,
> para o RH.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-62 · Onboarding: modelo, atribuição e checklist (novo)

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. Abra **Onboarding** > **Novo Template**. **Nome do template** `Admissão
(roteiro)`; item 1 `Entregar crachá`; **Adicionar item**; item 2 `Assinar
contrato`. Clique em **Criar Template**.
2. Volte a **Onboarding** > **Atribuir Checklist**: funcionária Elisa Amostra
   Rocha, template `Admissão (roteiro) (Onboarding)`; clique em **Atribuir**.
3. No painel do Onboarding, abra o checklist da Elisa e marque **Entregar
   crachá**. Recarregue a página.

**Resultado esperado:** passo 1, "Template criado com 2 itens."; passo 2,
"Checklist atribuido com 2 itens."; passo 3, a barra mostra 1 de 2 itens
concluídos, também depois de recarregar. O funcionário desligado (Íris) não
aparece na lista do passo 2.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-63 · A rotina do RH com o canal e os aniversários (novo, só a TI)

**Pré-condição:** acesso ao servidor do ambiente de testes; o RH-44 feito.

**Passos**

1. Dispare a rotina do RH (`systemctl start unificar-tarefa@rh-rotina`, com o
   executor do Node) e leia a saída (`journalctl -u unificar-tarefa@rh-rotina`).

**Resultado esperado:** a saída traz as linhas `canal:` (denúncias, respostas
e notificações da hora encerrada) e `aniversarios:` (aniversariantes do dia e
avisos), só com contagens: nenhum nome, CPF, e-mail, protocolo ou texto de
denúncia. Na hora seguinte ao RH-44, a linha `canal:` conta 1 denúncia e 1
resposta e o `admin` recebe no sino os avisos "Nova denúncia DEN-…" e "Nova
mensagem na denúncia DEN-…", com a hora cheia; o clique no aviso abre a
denúncia em **RH › Denúncias**, com "Denunciante anônimo." e nada de quem
abriu.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |
