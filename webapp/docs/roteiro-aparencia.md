# Roteiro de testes — Aparência, marca e portal inicial no app novo

Versão de 23/12/2026, para o app novo (migração total). São os casos da
Aparência de
[`docs/roteiro-de-testes/administracao.md`](../../docs/roteiro-de-testes/administracao.md)
reescritos para as telas do app, **com os mesmos códigos** (ADM-16 e
ADM-17), a parte da marca e do Início de três casos de
[`docs/roteiro-de-testes/acesso.md`](../../docs/roteiro-de-testes/acesso.md)
(ACESSO-01, ACESSO-02 e ACESSO-24, que a etapa da Conta e Administração
reescreve por inteiro) e casos novos (APA-01 a APA-09) para o que o roteiro
do portal não cobria: tema escuro, menu lateral, temas salvos, exportar e
importar, imagens, tela de entrada, formatos do Início e celular
([plano, §7.3](migracao-total.md#73-roteiro-dos-testadores-no-app-novo-módulo-a-módulo)).
Na etapa 11 ele substitui os casos da Aparência do roteiro do portal em
`docs/roteiro-de-testes/`. A execução no ambiente de testes está em
[`porte-aparencia.md`, §15.3](porte-aparencia.md#153-roteiro-dos-testadores-no-ambiente-de-testes).

Para a TI e para quem cuida da identidade visual do hospital. Não é preciso
saber programar.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes (o app
  novo fica em `/app`). A senha de teste é `Teste@2026` e só existe no
  ambiente de testes.
- **Muda a tela de todos:** a Aparência vale para todas as pessoas do
  ambiente. Faça os casos na ordem, cada um desfaz o que mudou no fim; se
  algo ficar diferente, use **Restaurar padrão** (com **manter imagens**
  desmarcado) ou peça à TI para **zerar o ambiente**.
- **Imagens de teste:** use imagens sem nada de pessoa (um quadrado colorido,
  o logotipo fictício do ambiente). Nunca envie foto de paciente ou de
  colega.
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata, a tela e o horário). Informe o ID do caso ao relatar.
- **◆ Diferente do portal atual:** casos em que o app novo faz diferente de
  propósito (segurança, LGPD ou defeito corrigido). O quadro diz como era e
  como é agora.
- **O que vale para todas as telas da Aparência** (◆):
  - a tela mostra e grava a identidade do **portal**, nunca a de uma
    unidade (no portal atual, com mais de uma unidade, "Salvar" gravava o
    nome e as cores da unidade por cima do portal — PDA2);
  - as imagens (logotipo, favicon, fundo) são gravadas **na hora** em que o
    arquivo é escolhido, e o **remover** pede confirmação e vale na hora (no
    portal atual, só no "Salvar aparência");
  - as fontes vêm do próprio portal, nunca do Google (no portal atual, a
    fonte escolhida vinha do Google Fonts, que recebia o endereço de quem
    abria o portal).

### Contas usadas neste roteiro

| Login             | Perfil                        | O que pode na Aparência                              |
| ----------------- | ----------------------------- | ---------------------------------------------------- |
| `admin`           | Administrador global          | Tudo                                                 |
| `teste.qualidade` | Qualidade (gestor de layouts) | Entra na Administração, mas **não** abre a Aparência |
| `teste.rh`        | RH                            | Não abre a Aparência                                 |
| `teste.semacesso` | Sem módulo nenhum             | Só o Início (o aviso de que não tem acesso a módulo) |

A senha de todos é `Teste@2026`.

## A marca na entrada e no Início

### ACESSO-01 · Tela de entrada (a parte da marca)

**Pré-condição:** sem estar logado.

**Passos**

1. Abra o endereço do ambiente de testes com `/app` no fim.
2. Leia a aba do navegador e a tela.

**Resultado esperado:** a aba mostra "Entrar — Hospital Fictício — AMBIENTE
DE TESTES"; o cartão tem o nome "Hospital Fictício — AMBIENTE DE TESTES" no
alto, os campos **CPF, e-mail ou usuário** e **Senha**, o botão **Entrar** e,
embaixo, sempre, o texto "Não consegue entrar? Depois de algumas tentativas
erradas, o acesso fica bloqueado por alguns minutos. Se continuar sem
conseguir, procure o RH.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-02 · Entrar e ver o Início (a parte do Início)

**Pré-condição:** conta `teste.rh`.

**Passos**

1. Entre com `teste.rh` e `Teste@2026`.

**Resultado esperado:** abre o **Início**, com "Olá, Teste 👋" e "Escolha um
módulo para começar."; cada módulo que a pessoa pode usar aparece num
cartão com ícone, nome e descrição; no alto, à direita, o nome "Teste RH
(perfil fictício)". Os cartões são os dos módulos que já estão no app novo
no dia do teste (o Meu espaço e o RH aparecem quando forem publicados).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ACESSO-24 · Perfil sem módulo nenhum (a parte do Início)

**Pré-condição:** conta `teste.semacesso`.

**Passos**

1. Entre com `teste.semacesso`.

**Resultado esperado:** o Início mostra o aviso "Você ainda não tem acesso a
nenhum módulo. Solicite a liberação ao administrador da plataforma." e
nenhum cartão. (Quando o Meu espaço for publicado, o cartão dele aparece,
porque ele é de todos.)

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Administração › Aparência (`admin`)

### ADM-16 · Aparência: mudar e restaurar

**Pré-condição:** logado como `admin`. **Muda a tela de todos**: desfaça no
passo 5.

**Passos**

1. Clique no seu nome no alto, à direita, e em **Administração**; no menu
   lateral, clique em **Aparência**.
2. Em **Cores da marca**, digite outra **Cor primária** (por exemplo
   `#7a1f5c`) e veja a **Pré-visualização** ao lado mudar; clique nos botões
   **claro** e **escuro** dela.
3. Em **Página inicial**, leia a ajuda embaixo do campo **Saudação** e
   escreva `Bom plantão, {primeiro_nome}!`.
4. Clique em **Salvar aparência** e depois em **Ver o portal**.
5. Desfaça: volte à Aparência e clique em **Restaurar padrão** (confirme).

**Resultado esperado:** passo 2, a pré-visualização muda enquanto você
digita, antes de salvar, e o resto do portal continua com a cor de antes;
passo 3, a ajuda diz "{nome} vira o nome completo de quem entrou e
{primeiro_nome}, só o primeiro nome. Em branco usa o padrão ("Olá," e o
primeiro nome)."; passo 4, aparece "Aparência salva.", o topo e os botões
mudam de cor **na hora, sem recarregar**, e o Início diz "Bom plantão,
Administrador!" (com `{nome}` seria "Bom plantão, Administrador de
Testes!"); passo 5, "Identidade visual restaurada para o padrão." e a cor
volta.

> **Decisão para confirmar (DP-42, TI)** — o sistema faz assim: **Saudação da
> página inicial:** `{nome}` continua sendo o nome completo e
> `{primeiro_nome}` o primeiro nome, como na produção. A alternativa é:
> `{nome}` passar a ser o primeiro nome. Além de marcar OK ou Falhou, escreva
> na observação "confirmo" ou "prefiro a alternativa" e por quê.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ADM-17 · Aparência: o filtro de segurança do CSS avisa o que mudou ★

**Pré-condição:** logado como `admin`. Anote antes o que já está escrito no
campo do CSS (no ambiente de testes, em geral, está vazio).

**Passos**

1. Em **Aparência**, desça até **CSS do administrador**.
2. Apague o que houver e cole exatamente:
   `@import url(https://exemplo.invalid/estilo.css); .roteiro-teste { color: red; }`
3. Clique em **Salvar aparência**.
4. Confira o texto que ficou no campo.
5. Apague o campo inteiro e clique em **Salvar aparência**.

**Resultado esperado:** passo 3, a mensagem amarela começa com "Aparência
salva, mas: o filtro de segurança alterou o CSS (remove @import, endereço
externo e script, ...". Passo 4, o `@import` sumiu e a regra
`.roteiro-teste { color: red; }` ficou. Passo 5, "Aparência salva.". Em
nenhum momento aparece erro de sistema.

> **◆ Diferente do portal atual** — **Antes:** o CSS ia para dentro de cada
> página. **Agora:** ele é servido como um arquivo próprio do portal, filtrado
> de novo cada vez que é entregue, sob a política de segurança do navegador
> (decisão a confirmar pelo dono). Para quem testa, o resultado na tela é o
> mesmo.

> **Decisão para confirmar (DP-35, TI)** — o sistema faz assim: **Aparência:**
> o filtro do CSS roda também ao servir, então um CSS legítimo com barra
> invertida (`.md\:flex`) muda no dia da publicação. Diga se o seu setor
> concorda e, se não, o que esperava.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### APA-01 · Tema escuro e o botão de tema no menu do nome

**Pré-condição:** logado como `admin`.

**Passos**

1. Em **Aparência**, cartão **Tema claro e escuro**, escolha em **Modo**
   "Sempre escuro" e clique em **Salvar aparência**.
2. Mude o **Modo** para "Sempre claro", marque **Deixar cada pessoa alternar
   o tema pelo menu do usuário** e salve.
3. Clique no seu nome no alto, à direita, e em **Tema claro/escuro**.
4. Recarregue a página (F5).
5. No mesmo menu, clique em **Mudar para tema claro**. Depois, na
   Aparência, desmarque **Deixar cada pessoa alternar...** e salve.

**Resultado esperado:** passo 1, o portal inteiro fica escuro na hora;
passo 2, volta ao claro; passo 3, só o seu navegador fica escuro e o menu
continua aberto com o item trocado para "Mudar para tema claro"; passo 4,
continua escuro (a escolha fica no navegador); passo 5, volta ao claro e,
sem o alternador, o item some do menu.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### APA-02 · Menu lateral recolhível e a galeria de superfícies

**Pré-condição:** logado como `admin`.

**Passos**

1. Em **Aparência**, cartão **Menu lateral**, escolha em **Comportamento no
   computador** "Aberto, com botão para recolher em ícones" e salve.
2. Clique em **Recolher menu** (embaixo do menu lateral) e recarregue a
   página.
3. Clique em **Expandir menu**. Volte o **Comportamento no computador** para
   "Sempre aberto (padrão)" e salve.
4. Clique em **Galeria de superfícies**.

**Resultado esperado:** passo 2, o menu fica só com os ícones e continua
assim depois de recarregar; passo 3, abre de novo e o botão some; passo 4,
abre a **Galeria de superfícies** com as cores da marca, os estados e os
componentes (botões, alertas, tabela) nas cores do portal.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### APA-03 · Temas salvos: salvar, aplicar, desfazer e excluir

**Pré-condição:** logado como `admin`.

**Passos**

1. Em **Aparência**, cartão **Temas salvos**, clique em **Salvar a aparência
   atual como tema**, dê o nome `Roteiro APA-03` e clique em **Salvar**.
2. No tema pronto **Verde saúde**, clique no ícone do olho (**Ver antes de
   aplicar**, abre outra aba) e feche a aba.
3. Clique em **Aplicar** no **Verde saúde** e confirme.
4. Abra **Desfazer** e clique no primeiro estado guardado; confirme.
5. No tema `Roteiro APA-03`, clique no ícone da lixeira (**Excluir**) e
   confirme.

**Resultado esperado:** passo 1, "Tema salvo. Ele guarda todos os valores de
aparência que estão valendo agora."; passo 2, a outra aba mostra uma página
de amostra verde, sem mudar o portal; passo 3, "Tema aplicado. A aparência
anterior ficou guardada em "Desfazer".", o portal fica verde e o **Verde
saúde** ganha o selo **em uso**; passo 4, volta a cor de antes; passo 5,
"Tema excluído. A aparência em uso não mudou.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### APA-04 · Exportar e importar o tema

**Pré-condição:** logado como `admin`.

**Passos**

1. Em **Aparência**, clique em **Exportar tema** e guarde o arquivo.
2. Mude a **Cor primária** para `#2a6f3b` e salve.
3. Clique em **Importar tema** e escolha o arquivo do passo 1.
4. Clique em **Importar tema** de novo e escolha um arquivo que não seja um
   tema (uma imagem ou um texto qualquer).

**Resultado esperado:** passo 1, baixa um arquivo `tema-...-<data>.json`;
passo 3, "Tema importado. As imagens (logotipo, favicon) continuam as desta
instalação." e a cor volta à de antes do passo 2; passo 4, a mensagem "O
arquivo não é um tema válido (JSON esperado)." e nada muda.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### APA-05 · Logotipo e o SVG com script recusado ◆

**Pré-condição:** logado como `admin`. Uma imagem PNG pequena sem pessoas e
o arquivo `roteiro-svg-com-script.svg` que a TI fornece (um SVG de teste
com um `<script>` dentro).

**Passos**

1. Em **Aparência**, cartão **Identidade**, em **Logotipo**, escolha a
   imagem PNG.
2. Escolha agora o `roteiro-svg-com-script.svg` no mesmo campo.
3. Clique em **remover logotipo** e confirme.

**Resultado esperado:** passo 1, "Logotipo: imagem gravada." e o logotipo
aparece no alto, à esquerda, no lugar do ícone, sem recarregar; passo 2, a
mensagem "Logotipo: SVG inválido ou com conteúdo não permitido." e o
logotipo do passo 1 continua; passo 3, "Logotipo: imagem removida." e o
ícone volta.

> **◆ Diferente do portal atual** — **Antes:** o portal tentava limpar o SVG
> e deixava passar alguns disfarces de script (PDA1). **Agora:** o SVG só é
> aceito se tiver apenas desenho; qualquer script, endereço externo ou
> recurso desconhecido recusa o arquivo inteiro (decisão a confirmar pelo
> dono). Um logotipo SVG comum, exportado do Inkscape, do Illustrator ou do
> Figma, continua passando.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### APA-06 · Tela de entrada lado a lado

**Pré-condição:** logado como `admin` num navegador; um segundo navegador (ou
uma janela anônima) sem estar logado. Uma imagem PNG de paisagem sem
pessoas.

**Passos**

1. Em **Aparência**, cartão **Identidade**, em **Fundo da tela de login**,
   escolha a imagem.
2. Em **Tela de entrada**, escreva em **Mensagem da tela de login**
   `Acesso restrito aos colaboradores (roteiro)`, escolha em **Layout**
   "Imagem de um lado, formulário do outro" e salve.
3. No outro navegador, abra o endereço do app.
4. Desfaça: **Layout** "Cartão centralizado", apague a mensagem, salve e
   remova o fundo (**remover fundo da tela de login**, confirme).

**Resultado esperado:** passo 3, a entrada mostra a imagem de um lado e o
formulário do outro, com a mensagem; no celular, o formulário ocupa a tela
sem rolagem de lado; passo 4, volta ao cartão centralizado.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### APA-07 · Início: lista compacta e mural

**Pré-condição:** logado como `admin`.

**Passos**

1. Em **Aparência**, cartão **Página inicial**, escolha em **Formato dos
   módulos** "Lista compacta (uma linha por módulo)", escreva no **Mural
   (aviso no topo da página inicial)**
   `<p><strong>Campanha de vacinação</strong> até sexta.</p><script>alert(1)</script>`,
   escolha em **Tom do mural** "Atenção (amarelo)" e salve.
2. Clique em **Ver o portal**.
3. Desfaça: volte a "Cartões com descrição", apague o mural e salve.

**Resultado esperado:** passo 2, o Início mostra o mural amarelo com
"**Campanha de vacinação** até sexta." (sem janela de alerta: o script é
removido) e os módulos em lista, uma linha por módulo; passo 3, volta ao
normal.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## O que não deve acontecer

### APA-08 · Não deve acontecer: abrir a Aparência sem ser administrador global

**Pré-condição:** contas `teste.qualidade` e `teste.rh`.

**Passos**

1. Entre com `teste.qualidade`, abra **Administração** (no menu do seu nome)
   e procure **Aparência** no menu lateral.
2. Troque o fim do endereço por `/app/admin/aparencia` e tecle Enter.
3. Repita o passo 2 com `teste.rh`.

**Resultado esperado:** passo 1, a **Aparência** não aparece no menu; passos
2 e 3, a tela diz "Acesso restrito aos administradores da plataforma." e
nenhum campo da Aparência aparece.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Celular

### APA-09 · Aparência e Início no celular

**Pré-condição:** celular com o navegador, logado como `admin`.

**Passos**

1. Abra **Administração** › **Aparência** e role a tela inteira.
2. Abra a **Galeria de superfícies**.
3. Volte ao **Início**.

**Resultado esperado:** nenhuma das três telas precisa de rolagem para os
lados; os campos de cor e as listas dá para usar com o dedo.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |
