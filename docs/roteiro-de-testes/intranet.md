# Roteiro de testes — Intranet

Versão para testes de 09/12/2026. Para quem escreve e lê os documentos
institucionais (comunicação, qualidade, TI, recepção). Não é preciso saber
programar.

A **Intranet** guarda os documentos institucionais (manuais, comunicados,
normas) escritos no editor, no papel timbrado do hospital (layout), com
**histórico de versões**, **exportação em PDF** e, quando publicado, um
**link público** que abre sem login.

A Intranet existe em duas telas que leem os **mesmos documentos**:

- a **Intranet do portal** (a de sempre, casos INT-01 a INT-28);
- a **Intranet do app novo** (endereço terminado em `/app`, casos INTNOVA-01 a
  INTNOVA-12). **Só teste o app novo se a TI avisou que ele foi publicado no
  ambiente de testes.**

O cadastro de **Layouts de documentos** (papel timbrado) é compartilhado com
o módulo Documentos e está no roteiro de Documentos (`documentos.md`, DOC-30 e
DOC-31). Os casos do editor de texto valem para as duas telas.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes (e o do
  app novo, se publicado). A senha de teste é `Teste@2026` e só existe no
  ambiente de testes.
- **Dados fictícios:** escreva só textos inventados. Nada de nome de
  paciente, CPF, telefone ou senha real. O link público abre sem login para
  qualquer pessoa: nunca publique nele algo que não seria afixado no mural.
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata e a tela). Informe o ID do caso ao relatar.
- **★ Mudou nesta versão:** casos que conferem uma correção desta versão.
- **Navegador:** use o Chrome ou o Edge. Ao relatar uma "versão nova"
  inesperada no histórico, diga o navegador usado para salvar e para abrir.
- **Dois navegadores (ou uma janela anônima):** alguns casos pedem duas
  sessões ao mesmo tempo.
- Para voltar ao estado inicial, peça à TI para **zerar o ambiente**.

### Contas e dados usados neste roteiro

| Login | Perfil | O que pode na Intranet |
|---|---|---|
| `teste.intranet.editor` | Editor | Cria, edita e exporta documentos; vê o histórico e restaura versões; vê (sem editar) os layouts. **Não publica, não torna público e não exclui** |
| `teste.intranet.leitor` | Leitor | Lê e exporta. Não abre o editor nem o histórico |
| `admin` | Administrador global | Tudo, inclusive **publicar**, **cópia pública** e **excluir** |
| `teste.qualidade` | Qualidade | Usado só para excluir um layout no INT-15 |
| `teste.semacesso` | Sem acesso | Nada (para conferir o "sem permissão") |

**Documentos já cadastrados** (layout "Padrão A4 (retrato)", fonte Arial
11pt):

| Documento | Situação | Para que serve |
|---|---|---|
| Manual de boas-vindas (capa com cabeçalho) | publicado, v2 | Capa com o layout "Capa institucional com cabeçalho (teste)": o cabeçalho não pode cobrir o título da capa. Tem duas versões para comparar e restaurar |
| Cor e fundo no mesmo trecho (teste) | rascunho, v1 | Trecho com cor de texto e cor de fundo: abrir e salvar sem mexer não pode criar versão |
| Comunicado — Horário de visitas (exemplo) | publicado, **pública**, v1 | Cópia pública (link sem login) |

**Comportamento conhecido (não é desta versão, não relate como defeito):**
quem tem só "ler" (o leitor) vê e abre também os **rascunhos** na lista. Se o
leitor deve ou não ver rascunhos é uma decisão para confirmar (DP-31): no
INT-23, a Qualidade responde "confirmo" ou "prefiro a alternativa", mesmo
sendo um comportamento conhecido.

## Lista dos casos

| ID | Caso | Perfil | ★ |
|---|---|---|---|
| INT-01 | Abrir a Intranet (lista de documentos) | teste.intranet.editor | |
| INT-02 | Buscar e filtrar | teste.intranet.editor | |
| INT-03 | Visualizar um documento | teste.intranet.editor | |
| INT-04 | Capa com cabeçalho: o título fica abaixo do cabeçalho | teste.intranet.editor | ★ |
| INT-05 | Novo documento | teste.intranet.editor | |
| INT-06 | Abrir e salvar sem mexer não cria versão | teste.intranet.editor | ★ |
| INT-07 | Formatação pela barra em qualquer ordem | teste.intranet.editor | ★ |
| INT-08 | Negrito com o cursor parado | teste.intranet.editor | ★ |
| INT-09 | Fonte de nome composto (Times New Roman) | teste.intranet.editor | ★ |
| INT-10 | Barra do editor: "Padrão", nomes em português, primeira linha visível | teste.intranet.editor | ★ |
| INT-11 | Colar texto de fora | teste.intranet.editor | ★ |
| INT-12 | Editar e registrar a versão | teste.intranet.editor | |
| INT-13 | Histórico: ver e restaurar versão | teste.intranet.editor | |
| INT-14 | Salvar o mesmo documento em duas abas | teste.intranet.editor | ★ |
| INT-15 | Restaurar versão cujo layout foi excluído | teste.intranet.editor + teste.qualidade | ★ |
| INT-16 | Capa com conteúdo próprio e variáveis | teste.intranet.editor | |
| INT-17 | Exportar PDF e imprimir | teste.intranet.editor | ★ |
| INT-18 | Editor sem permissão de publicar | teste.intranet.editor | |
| INT-19 | Layouts: o editor só pré-visualiza | teste.intranet.editor | |
| INT-20 | Publicar e criar a cópia pública | admin | |
| INT-21 | Cópia pública aberta sem login | qualquer pessoa | |
| INT-22 | Excluir documento | admin | |
| INT-23 | Leitor: ler e exportar | teste.intranet.leitor | |
| INT-24 | Não deve acontecer: leitor abre editor, histórico ou versão antiga pela URL | teste.intranet.leitor | |
| INT-25 | Não deve acontecer: abrir a Intranet sem acesso ao módulo | teste.semacesso | |
| INT-26 | Não deve acontecer: cópia pública de documento não público | qualquer pessoa | |
| INT-27 | Intranet no celular | teste.intranet.editor | |
| INT-28 | Layout com cabeçalho alto: o texto não passa por baixo do cabeçalho | teste.qualidade + teste.intranet.editor | ★ |
| INTNOVA-01 | App novo: entrar e achar a Intranet | teste.intranet.editor | |
| INTNOVA-02 | App novo: a lista é a mesma do portal | teste.intranet.editor | |
| INTNOVA-03 | App novo: criar, abrir no portal e voltar | teste.intranet.editor | ★ |
| INTNOVA-04 | App novo: abrir e salvar sem mexer | teste.intranet.editor | ★ |
| INTNOVA-05 | App novo: capa com cabeçalho na tela e no PDF | teste.intranet.editor | ★ |
| INTNOVA-06 | App novo: Baixar PDF e imprimir | teste.intranet.editor | |
| INTNOVA-07 | App novo: histórico e restaurar | teste.intranet.editor | |
| INTNOVA-08 | App novo: link público novo e antigo | admin | |
| INTNOVA-09 | App novo: leitor | teste.intranet.leitor | |
| INTNOVA-10 | App novo: aviso de layout com cabeçalho alto | teste.qualidade | ★ |
| INTNOVA-11 | App novo: troca obrigatória de senha antes da Intranet | funcionária | |
| INTNOVA-12 | App novo no celular | teste.intranet.editor | |

---

## Intranet do portal — editor (`teste.intranet.editor`)

### INT-01 · Abrir a Intranet (lista de documentos)

**Pré-condição:** logado como `teste.intranet.editor`.

**Passos**
1. No Início, clique no cartão **Intranet**.
2. Confira o menu lateral e a lista.

**Resultado esperado:** abre **Documentos da Intranet** com o botão **Novo
documento**. O menu tem **Documentos**, **Novo documento** e, em
**Padronização**, **Layouts de documentos**. A lista tem as colunas
**Título**, **Layout**, **Status**, **Versão** e **Atualização**, com os 3
documentos: o Manual (**publicado**, v2), "Cor e fundo..." (**rascunho**, v1) e
o Comunicado (**publicado**, v1, selo **pública**). Em cada linha, os ícones
**Exportar PDF**, **Histórico de edições** e **Editar** (no Comunicado,
também **Copiar link público**). Não há ícone de excluir.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-02 · Buscar e filtrar

**Pré-condição:** logado como `teste.intranet.editor`, na lista.

**Passos**
1. Em **Buscar por título**, digite `manual` e clique na lupa.
2. Apague a busca e escolha **Rascunho** em **Todos os status**.
3. Escolha **Publicado**.

**Resultado esperado:** passo 1, só o Manual. Passo 2, só "Cor e fundo no
mesmo trecho (teste)". Passo 3, o Manual e o Comunicado.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-03 · Visualizar um documento

**Pré-condição:** logado como `teste.intranet.editor`, na lista.

**Passos**
1. Clique no título "Comunicado — Horário de visitas (exemplo)".

**Resultado esperado:** abre o documento no papel timbrado: cabeçalho com o
nome do hospital ("Hospital Fictício — AMBIENTE DE TESTES") e o título, com
a linha azul embaixo; rodapé com o título, a versão (v1), a data e o autor; o
texto em Arial 11pt. A barra do alto tem o título, "v1", **Salvar em PDF /
Imprimir**, **Editar** e **Voltar**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-04 · Capa com cabeçalho: o título fica abaixo do cabeçalho ★

**Pré-condição:** logado como `teste.intranet.editor`, na lista.

**Passos**
1. Clique em "Manual de boas-vindas (capa com cabeçalho)".
2. Olhe a primeira folha (a capa).
3. Clique em **Salvar em PDF / Imprimir** e olhe a capa na prévia de
   impressão (pode cancelar a impressão).

**Resultado esperado:** na tela e na impressão, a capa tem no alto o
cabeçalho (nome do hospital — título, com a linha azul) e no pé o rodapé
("Documento fictício — v2 — data"). O título grande da capa ("Manual de
boas-vindas (capa com cabeçalho)"), o nome do hospital e "Versão 2 — data"
ficam **abaixo** da linha do cabeçalho, sem nenhuma letra coberta, e acima do
rodapé. A segunda folha começa com o texto do manual.

> **★ Mudou nesta versão** — **Antes:** na capa de um layout com cabeçalho ou
> rodapé, o cabeçalho e o título da capa começavam no mesmo lugar: o título
> ficava embaixo do cabeçalho. **Agora:** o texto da capa começa logo abaixo
> do cabeçalho e termina acima do rodapé (por isso desce um pouco; uma capa
> muito cheia pode perder as últimas linhas no pé). **Como conferir:** passos
> 2 e 3. Exceção conhecida: um layout de capa com margens, cabeçalho e rodapé
> tão altos que sobra menos de 4 cm de folha fica como antes.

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

### INT-05 · Novo documento

**Pré-condição:** logado como `teste.intranet.editor`.

**Passos**
1. Clique em **Novo documento**.
2. Confira **Layout de página (papel timbrado)**, **Fonte do texto**,
   **Tamanho** e **Capa (opcional)**.
3. Sem título, clique em **Salvar documento**.
4. Em **Título \***, digite `Documento de teste do roteiro`; escreva duas
   linhas inventadas no editor; em **O que mudou nesta edição? (opcional)**,
   `primeira versão`. Clique em **Salvar documento**.

**Resultado esperado:** passo 2, layout "Padrão A4 (retrato) — A4 retrato",
fonte **Arial**, tamanho **11pt**, capa **Sem capa**; o editor já mostra o
texto em Arial 11pt. Passo 3, o navegador pede o título. Passo 4, "Documento
criado (v1)." e a tela vira **Editar documento** com o selo **v1**. O
documento aparece na lista como **rascunho**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-06 · Abrir e salvar sem mexer não cria versão ★

**Pré-condição:** logado como `teste.intranet.editor`.

**Passos**
1. Na lista, clique no ícone **Editar** de "Cor e fundo no mesmo trecho
   (teste)". Confira o trecho amarelo com letras vermelhas.
2. Sem mexer em nada, clique em **Salvar documento**.
3. Repita os passos 1 e 2 mais duas vezes.
4. Abra o **Histórico** do documento.
5. Faça o mesmo com o "Manual de boas-vindas (capa com cabeçalho)".

**Resultado esperado:** passos 2 e 3, sempre "Documento salvo (sem
alterações de conteúdo)." e o selo continua **v1**. Passo 4, o histórico tem
só a v1. Passo 5, o Manual continua em v2. O trecho continua amarelo com
letras vermelhas.

> **★ Mudou nesta versão** — **Antes:** a cada abertura do editor, a ordem da
> cor e do fundo era trocada e salvar sem mexer gravava uma versão nova (o
> histórico crescia à toa, toda vez). **Agora:** salvar sem mexer não cria
> versão. **Como conferir:** passos 2 a 4. Um documento criado antes desta
> versão pode ganhar **uma** versão na primeira vez (só uma).

> **Decisão para confirmar (DP-29, Qualidade)** — o sistema faz assim:
> **Documento antigo (R31):** pode ganhar uma versão a mais na primeira vez
> que for aberto e salvo sem mexer (uma vez só); as versões repetidas antigas
> ficam no histórico. A alternativa é: limpar o histórico (não recomendado).
> Além de marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-07 · Formatação pela barra em qualquer ordem ★

**Pré-condição:** logado como `teste.intranet.editor`, no editor do
"Documento de teste do roteiro" (INT-05).

**Passos**
1. Escreva uma frase de 5 palavras. Selecione a frase inteira e escolha uma
   cor em **Cor do texto** (passe o mouse na barra para ver os nomes).
2. Selecione só a primeira palavra e escolha outro tamanho em **Tamanho do
   trecho**. Clique em **Salvar documento**.
3. Sem mexer, clique em **Salvar documento** de novo (a página recarregou com
   o documento reaberto).
4. Abra o **Histórico**.

**Resultado esperado:** passo 2, "Documento salvo — versão v2 registrada."
Passo 3, "Documento salvo (sem alterações de conteúdo)." Passo 4, a última
versão é a v2; não surgiu v3.

> **★ Mudou nesta versão** — **Antes:** formatar pela barra em certas ordens
> (cor no texto todo e depois tamanho numa palavra) fazia a primeira
> reabertura gravar uma versão sem ninguém ter mudado nada. **Agora:** não
> grava. **Como conferir:** passos 3 e 4.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-08 · Negrito com o cursor parado ★

**Pré-condição:** logado como `teste.intranet.editor`, no editor do seu
documento.

**Passos**
1. Clique no fim da última linha (sem selecionar nada) e clique em
   **Negrito**. Não digite nada.
2. Clique em **Salvar documento**.
3. Sem mexer, clique em **Salvar documento** de novo.
4. Confira o fim da linha.

**Resultado esperado:** passo 3, "Documento salvo (sem alterações de
conteúdo)." Passo 4, a linha não ganhou espaço a mais nem dois espaços entre
as palavras.

> **★ Mudou nesta versão** — **Antes:** escolher negrito, uma cor ou um
> tamanho sem selecionar nada e salvar gravava um marcador invisível do
> editor; ao reabrir, ele virava um espaço e salvar sem mexer criava uma
> versão. O defeito existia também na produção. **Agora:** o marcador não é
> gravado. **Como conferir:** passos 3 e 4.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-09 · Fonte de nome composto (Times New Roman) ★

**Pré-condição:** logado como `teste.intranet.editor`, no editor do seu
documento.

**Passos**
1. Selecione um parágrafo inteiro e escolha **Times New Roman** em **Fonte do
   trecho**.
2. Selecione só a primeira palavra do parágrafo e escolha uma **Cor do
   texto**.
3. Clique em **Salvar documento**; depois, sem mexer, **Salvar documento** de
   novo.

**Resultado esperado:** passo 2, o resto do parágrafo continua em Times New
Roman. Passo 3, a fonte continua depois de reabrir e o segundo salvar diz
"Documento salvo (sem alterações de conteúdo)."

> **★ Mudou nesta versão** — **Antes:** com Times New Roman, Courier New,
> Segoe UI ou Trebuchet MS, pintar uma palavra tirava a fonte do resto do
> parágrafo, e reabrir o documento perdia a fonte e criava uma versão sem ela.
> **Agora:** a fonte fica. **Como conferir:** passos 2 e 3.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-10 · Barra do editor: "Padrão", nomes em português, primeira linha visível ★

**Pré-condição:** logado como `teste.intranet.editor`, no editor do Manual.

**Passos**
1. Clique no meio do texto e confira as listas **Fonte do trecho** e
   **Tamanho do trecho**.
2. Abra a lista de tamanhos: qual é a primeira opção?
3. Passe o mouse sobre os botões da barra; abra a lista de títulos e a de
   cores.
4. Clique no botão **Link** e confira a caixa.
5. Role até o começo do texto.
6. Saia com **Voltar** sem salvar.

**Resultado esperado:** passo 1, as duas listas mostram **Padrão** (vale o
Arial 11pt do documento), e não "8pt". Passo 2, **Padrão**. Passo 3, nomes em
português ("Negrito", "Itálico", "Sublinhado", "Cor do texto", "Cor de fundo",
"Alinhamento", "Lista numerada", "Limpar formatação"...); títulos "Título 1" a
"Título 4" (não "Heading"); cada cor com nome ("Vermelho", "Azul
claro"...). Passo 4, a caixa do link em português. Passo 5, a barra fica no
alto da folha e a primeira linha do texto aparece inteira.

> **★ Mudou nesta versão** — **Antes:** o tamanho mostrava "8pt" com o texto
> em 11pt; os títulos apareciam como "Heading 1…4"; o leitor de tela não
> tinha nome para os botões e as cores; a barra descia por cima da primeira
> linha. **Agora:** listas começam por **Padrão** (escolher **Padrão** tira o
> formato do trecho), nomes em português, barra no alto. **Como conferir:**
> passos 1 a 5.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-11 · Colar texto de fora ★

**Pré-condição:** logado como `teste.intranet.editor`; um texto inventado com
cores, negrito e uma lista num documento do Google Docs ou do Word.

**Passos**
1. Copie o trecho e cole no editor do seu documento. **Salvar documento**.
2. Sem mexer, **Salvar documento** de novo.
3. Abra o documento em **Visualizar**.

**Resultado esperado:** passo 1, o trecho fica com as cores, o negrito e a
lista. Passo 2, "Documento salvo (sem alterações de conteúdo)." Passo 3, o
papel mostra o trecho igual ao editor.

> **★ Mudou nesta versão** — **Antes:** texto colado do Google Docs (com cor e
> fundo no mesmo trecho) criava versão nova a cada vez que o documento era
> aberto e salvo. **Agora:** não cria. **Como conferir:** passo 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-12 · Editar e registrar a versão

**Pré-condição:** logado como `teste.intranet.editor`, no seu documento.

**Passos**
1. Mude uma palavra do texto. Em **O que mudou nesta edição? (opcional)**,
   digite `troca de palavra`. Clique em **Salvar documento**.
2. Troque o **Tamanho** (no alto, ao lado da fonte) para **12pt** e salve.

**Resultado esperado:** passo 1, "Documento salvo — versão vN registrada."
com o número seguinte. Passo 2, outra versão (trocar a fonte ou o tamanho do
documento também é uma alteração). O selo do título acompanha a versão.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-13 · Histórico: ver e restaurar versão

**Pré-condição:** logado como `teste.intranet.editor`.

**Passos**
1. Na lista, clique no ícone **Histórico de edições** do Manual.
2. Na linha da v1, clique no ícone **Visualizar esta versão**.
3. Feche a aba e, na v1, clique em **Restaurar**; confirme ("Restaurar a
   versão v1? O conteúdo atual será preservado no histórico.").

**Resultado esperado:** passo 1, **Histórico — Manual de boas-vindas (capa com
cabeçalho)** com as colunas **Versão**, **O que mudou**, **Layout / capa /
fonte**, **Autor** e **Quando**; a v2 marcada como **atual**, com "Revisão de
exemplo"; a v1 com "Criação do documento". Passo 2, abre a v1 (texto "Texto
fictício da primeira versão.") com a etiqueta amarela **versão do
histórico**. Passo 3, "Versão v1 restaurada como v3." e a v3 vira a atual, com
"Restauração da versão v1"; a v2 continua no histórico.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-14 · Salvar o mesmo documento em duas abas ★

**Pré-condição:** logado como `teste.intranet.editor`, com o seu documento
aberto no editor em **duas abas** do mesmo navegador.

**Passos**
1. Na aba A, mude uma palavra. Na aba B, mude outra palavra.
2. Clique em **Salvar documento** na aba A e, logo em seguida, na aba B.
3. Abra o **Histórico**.

**Resultado esperado:** as duas abas mostram "Documento salvo — versão vN
registrada." (uma com N, a outra com N+1). Nenhuma tela de erro. O histórico
tem as duas versões, em sequência; o documento fica com o texto da aba que
salvou por último.

> **★ Mudou nesta versão** — **Antes:** dois salvamentos ao mesmo tempo davam
> erro na segunda gravação. **Agora:** viram duas versões em sequência.
> **Como conferir:** passos 2 e 3.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-15 · Restaurar versão cujo layout foi excluído ★

**Pré-condição:** dois navegadores: A com `teste.qualidade`, B com
`teste.intranet.editor`.

**Passos**
1. Em A: **Documentos** > **Layouts de documentos** > **Novo layout**.
   **Nome** `Layout temporário (teste)`, **Uso do layout** "Capa e páginas";
   **Salvar layout**.
2. Em B: **Novo documento**, título `Restaurar sem layout`, **Layout de
   página** "Layout temporário (teste)", um texto qualquer; **Salvar
   documento** (v1).
3. Em B: troque o **Layout de página** para "Padrão A4 (retrato)", mude o
   texto e salve (v2).
4. Em A: na lista de layouts, clique em **Excluir** do "Layout temporário
   (teste)" e confirme.
5. Em B: abra o **Histórico** e **Restaure** a v1.
6. Em B: abra o documento no editor, mude uma palavra e salve.

**Resultado esperado:** passo 4, "Layout excluído." (ninguém mais o usa).
Passo 5, "Versão v1 restaurada como v3.", sem tela de erro; o histórico
mostra "Layout padrão" na v3. Passo 6, salva normalmente ("Documento salvo —
versão v4 registrada."), no layout "Padrão A4 (retrato)".

> **★ Mudou nesta versão** — **Antes:** restaurar uma versão cujo layout já
> tinha sido excluído dava erro depois de gravar a versão, e **todo**
> salvamento seguinte daquele documento dava erro (o documento ficava
> travado). **Agora:** a versão volta no layout padrão e o documento continua
> salvando. **Como conferir:** passos 5 e 6.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-16 · Capa com conteúdo próprio e variáveis

**Pré-condição:** logado como `teste.intranet.editor`, no seu documento.

**Passos**
1. Em **Capa (opcional)**, escolha "Capa institucional com cabeçalho (teste)".
   Aparece o quadro **Conteúdo da capa**.
2. No editor da capa, escreva `{{titulo}}` numa linha e `Setor de teste`
   noutra. **Salvar documento**.
3. Clique em **Visualizar**.
4. Volte, apague o conteúdo da capa e salve; visualize de novo.
5. Escolha **Sem capa** e salve.

**Resultado esperado:** passo 3, a capa mostra o título do documento no lugar
de `{{titulo}}` e "Setor de teste", abaixo do cabeçalho. Passo 4, com a capa
vazia, aparece o modelo de capa do layout (título grande, hospital, versão e
data). Passo 5, o documento fica sem capa. Cada passo que muda a capa cria
uma versão.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-17 · Exportar PDF e imprimir ★

**Pré-condição:** logado como `teste.intranet.editor`.

**Passos**
1. Na lista, clique no ícone **Exportar PDF** do Manual.
2. Na janela de impressão, escolha "Salvar como PDF" e salve.
3. No seu documento, cole um endereço longo inventado, sem espaços
   (`https://exemplo.invalid/processo/000000000000000000000000000000000000000000000000000000000000`),
   salve e exporte o PDF.

**Resultado esperado:** passo 1, abre o documento e a janela de impressão já
aparece. Passo 2, o PDF tem a capa (com o título abaixo do cabeçalho) e as
folhas com cabeçalho e rodapé, sem os botões da tela. Passo 3, o endereço
quebra no fim da linha e as outras linhas saem inteiras.

> **★ Mudou nesta versão** — **Antes:** um link ou palavra longa sem espaço
> alargava a folha impressa e cortava à direita todas as linhas. **Agora:**
> quebra no fim da linha. **Como conferir:** passo 3.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-18 · Editor sem permissão de publicar

**Pré-condição:** logado como `teste.intranet.editor`, no seu documento.

**Passos**
1. Confira o quadro **Publicação**, à direita.

**Resultado esperado:** o quadro diz "Status atual: **Rascunho**." e "Você não
tem a permissão "Publicar / tornar público"." Não há lista de status nem a
chave de cópia pública. (Publicar é feito pelo `admin`, INT-20.)

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-19 · Layouts: o editor só pré-visualiza

**Pré-condição:** logado como `teste.intranet.editor`.

**Passos**
1. No menu, em **Padronização**, clique em **Layouts de documentos**.
2. Clique no ícone **Pré-visualizar** do "Capa institucional com cabeçalho
   (teste)".
3. Na barra de endereço, troque `a=layouts` por `a=layout_form&id=1` e tecle
   Enter.

**Resultado esperado:** passo 1, a lista aparece só com o ícone
**Pré-visualizar** (sem **Novo layout**, **Editar** ou **Excluir**). Passo 2,
a pré-visualização mostra a capa de exemplo com o título abaixo do
cabeçalho. Passo 3, **Acesso negado** com "Você não tem permissão para
gerenciar layouts de documentos."

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Intranet do portal — administrador (`admin`)

### INT-20 · Publicar e criar a cópia pública

**Pré-condição:** logado como `admin`, na Intranet.

**Passos**
1. Abra no editor o "Documento de teste do roteiro" (INT-05).
2. No quadro **Publicação**, escolha **Status** "Publicado", ligue **Cópia
   pública (link sem login)** e clique em **Salvar documento**.
3. Confira o quadro **Publicação** de novo.

**Resultado esperado:** passo 2, o aviso de salvo (sem versão nova, se só a
publicação mudou: "Documento salvo (sem alterações de conteúdo)."). Passo 3,
aparece o link público com o botão de copiar e a frase "A cópia pública só
abre quando o status é "Publicado"." Na lista, o documento fica **publicado**
com o selo **pública** e o ícone **Copiar link público**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-21 · Cópia pública aberta sem login

**Pré-condição:** o link público do Comunicado copiado (ícone **Copiar link
público** na lista, com qualquer perfil). Uma janela anônima, sem login.

**Passos**
1. Cole o link na janela anônima e tecle Enter.
2. Clique em **Salvar em PDF / Imprimir**.

**Resultado esperado:** passo 1, o Comunicado abre no papel timbrado sem
pedir login, com a barra mostrando só o título e **Salvar em PDF /
Imprimir**. Passo 2, abre a impressão.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-22 · Excluir documento

**Pré-condição:** logado como `admin`, na lista.

**Passos**
1. Clique no ícone **Excluir** do "Restaurar sem layout" (INT-15) e confirme
   ("Excluir o documento e todo o histórico?").

**Resultado esperado:** "Documento excluído." e ele some da lista, com todo o
histórico.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Intranet do portal — leitor e "não deve acontecer"

### INT-23 · Leitor: ler e exportar

**Pré-condição:** logado como `teste.intranet.leitor`.

**Passos**
1. Abra a **Intranet**.
2. Abra o Manual e clique em **Salvar em PDF / Imprimir**.

**Resultado esperado:** passo 1, o menu tem só **Documentos**; não há botão
**Novo documento**; nas linhas, só o ícone **Exportar PDF** (e **Copiar link
público** no Comunicado). Os rascunhos também aparecem (comportamento
conhecido). Passo 2, a barra do documento tem **Salvar em PDF / Imprimir** e
**Voltar**, sem **Editar**; a impressão abre.

> **Decisão para confirmar (DP-31, Qualidade e dono)** — o sistema faz assim:
> **Intranet, leitor:** quem só lê vê e abre os rascunhos (comportamento de
> sempre, não desta versão). A alternativa é: mostrar ao leitor só os
> publicados (decisão do dono). Além de marcar OK ou Falhou, escreva na
> observação "confirmo" ou "prefiro a alternativa" e por quê (o resultado
> esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-24 · Não deve acontecer: leitor abre editor, histórico ou versão antiga pela URL

**Pré-condição:** logado como `teste.intranet.leitor`, com o Manual aberto
(o endereço termina em `page=view&id=...`).

**Passos**
1. Na barra de endereço, troque `page=view` por `page=editor` e tecle Enter.
2. Troque por `page=history` e tecle Enter.
3. Volte para `page=view` e acrescente `&v=1` no fim; tecle Enter.

**Resultado esperado:** nos três, **Acesso negado** ("Você não tem permissão
para esta ação. Solicite ao administrador."). Nada é aberto.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-25 · Não deve acontecer: abrir a Intranet sem acesso ao módulo

**Pré-condição:** logado como `teste.semacesso`.

**Passos**
1. Confira os cartões do Início.
2. Na barra de endereço, digite o endereço do portal seguido de
   `index.php?m=intranet` e tecle Enter.

**Resultado esperado:** passo 1, não há cartão **Intranet**. Passo 2, **Acesso
negado** com "Você não tem acesso a este módulo. Solicite ao administrador."

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-26 · Não deve acontecer: cópia pública de documento não público

**Pré-condição:** o link público do "Documento de teste do roteiro" (INT-20).
Logado como `admin` num navegador; uma janela anônima no outro.

**Passos**
1. Como `admin`, desligue **Cópia pública (link sem login)** do documento e
   salve.
2. Na janela anônima, abra o link.
3. Como `admin`, ligue a cópia pública de novo, mas deixe o **Status** em
   "Rascunho"; salve. Abra o link na janela anônima.

**Resultado esperado:** passos 2 e 3, página **Documento não disponível** com
"O link é inválido ou o documento não está mais público." O texto do
documento não aparece.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-27 · Intranet no celular

**Pré-condição:** celular com o navegador, logado como
`teste.intranet.editor`.

**Passos**
1. Abra a **Intranet**; toque no botão de três tracinhos (☰) para abrir o
   menu.
2. Abra o Manual para ler.
3. Abra o seu documento no editor, mude uma palavra e salve.

**Resultado esperado:** o menu abre e fecha; a lista cabe na tela (pode rolar
para o lado sem quebrar); o documento dá para ler (com zoom, se preciso); o
editor aceita digitar e o salvar mostra o aviso de versão registrada.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INT-28 · Layout com cabeçalho alto: o texto não passa por baixo do cabeçalho ★

**Pré-condição:** dois navegadores: A com `teste.qualidade`, B com
`teste.intranet.editor`.

**Passos**
1. Em A: **Documentos** > **Layouts de documentos** > **Novo layout**.
   **Nome** `Cabeçalho alto (teste)`, **Uso do layout** "Capa e páginas",
   margens 25/15/20/15; no **Cabeçalho**, um texto qualquer e **Repetir em
   toda página: altura** `60` mm; rodapé vazio. **Salvar layout**.
2. Em B: **Novo documento**, título `Texto longo (teste)`, **Layout de
   página** "Cabeçalho alto (teste)"; cole um texto inventado longo o bastante
   para ocupar umas 3 folhas. **Salvar documento**.
3. Clique em **Exportar PDF** e olhe a 2ª e a 3ª folhas na prévia.
4. Em A, depois do teste, exclua o layout (ele fica **inativo** se o documento
   ainda o usar: troque antes o layout do documento).

**Resultado esperado:** em todas as folhas, o cabeçalho fica no alto e o
texto começa **abaixo** dele; nenhuma linha passa por baixo do cabeçalho da 2ª
folha em diante. Cabe menos texto por folha.

> **★ Mudou nesta versão** — **Antes:** quando a margem de cima mais o
> cabeçalho passavam de ¼ da página (cerca de 7,4 cm no A4), da 2ª folha em
> diante o texto subia por cima do cabeçalho na impressão. **Agora:** o texto
> fica entre o cabeçalho e o rodapé em todas as folhas. **Como conferir:**
> passo 3. (Conferido no Chrome e no Edge; no Firefox não foi testado.)

> **Decisão para confirmar (DP-28, Qualidade)** — o sistema faz assim: **Faixa
> acima de ¼ da página:** a correção vale só quando sobram ao texto pelo menos
> 4 cm por folha; abaixo disso, o papel fica como antes. Não há uma
> alternativa pronta: diga se o seu setor concorda e, se não, o que esperava.
> Além de marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Intranet do app novo (`/app`) — só se a TI publicou

O app novo é a mesma Intranet com tela nova. As contas e senhas são as
mesmas. Ele **não tem link no portal antigo**: abra o endereço que a TI
informar (o do portal com `/app` no fim). O que se faz numa tela aparece na
outra, porque as duas leem os mesmos documentos.

### INTNOVA-01 · App novo: entrar e achar a Intranet

**Pré-condição:** nenhuma sessão aberta no app novo.

**Passos**
1. Abra o endereço do app novo.
2. Em **CPF, e-mail ou usuário**, digite `teste.intranet.editor`; em
   **Senha**, `Teste@2026`; clique em **Entrar**.
3. Clique no cartão da **Intranet**.

**Resultado esperado:** passo 2, abre o início com "Olá, Teste" e "Escolha um
módulo para começar." Passo 3, abre **Documentos da Intranet**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INTNOVA-02 · App novo: a lista é a mesma do portal

**Pré-condição:** logado no app novo como `teste.intranet.editor`.

**Passos**
1. Compare a lista com a do portal (INT-01): documentos, status, versões e
   ícones.
2. Use **Buscar por título** e o filtro de status.

**Resultado esperado:** os mesmos documentos, com os mesmos status e versões
(inclusive os que você criou no portal). Os ícones são os mesmos, mais o
**Baixar PDF**. A busca e o filtro funcionam como no portal.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INTNOVA-03 · App novo: criar, abrir no portal e voltar ★

**Pré-condição:** logado como `teste.intranet.editor` no app novo e no portal
(duas abas).

**Passos**
1. No app novo, clique em **Novo documento**, título `Feito no app novo`,
   escreva uma frase, pinte uma palavra com **Cor do texto** e outra com **Cor
   de fundo**; **Salvar documento**.
2. No portal, abra esse documento no editor e, sem mexer, **Salvar
   documento**.
3. No portal, mude uma palavra e salve.
4. No app novo, abra o documento no editor e, sem mexer, salve.

**Resultado esperado:** passo 1, "Documento criado (v1).". Passo 2,
"Documento salvo (sem alterações de conteúdo)." e as cores iguais. Passo 3,
"Documento salvo — versão v2 registrada.". Passo 4, o app novo mostra a
palavra mudada e diz "Documento salvo (sem alterações de conteúdo)."

> **★ Mudou nesta versão** — **Antes:** um documento salvo numa tela e aberto
> na outra podia ganhar uma versão "fantasma" (a ordem da cor e do fundo era
> reescrita). **Agora:** as duas telas gravam igual e nenhuma cria versão sem
> mudança. **Como conferir:** passos 2 e 4.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INTNOVA-04 · App novo: abrir e salvar sem mexer ★

**Pré-condição:** logado no app novo como `teste.intranet.editor`.

**Passos**
1. Abra no editor "Cor e fundo no mesmo trecho (teste)" e salve sem mexer,
   três vezes.
2. Repita no app novo os passos do INT-07, INT-08 e INT-10 (formatação em
   ordem, negrito com o cursor parado e a lista **Padrão** da barra).

**Resultado esperado:** passo 1, sempre "Documento salvo (sem alterações de
conteúdo)." e o histórico sem versão nova. Passo 2, os mesmos resultados
desses casos.

> **★ Mudou nesta versão** — a mesma correção do INT-06 a INT-10, também no app
> novo. **Como conferir:** passos 1 e 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INTNOVA-05 · App novo: capa com cabeçalho na tela e no PDF ★

**Pré-condição:** logado no app novo como `teste.intranet.editor`.

**Passos**
1. Na lista, clique no Manual para ver.
2. Clique em **Baixar PDF** e abra o arquivo.

**Resultado esperado:** passo 1, a capa com o título abaixo da linha do
cabeçalho e acima do rodapé, igual ao portal (INT-04). Passo 2, o PDF
baixado ("Gerando PDF…" enquanto prepara) tem a mesma capa, com o título fora
do cabeçalho.

> **★ Mudou nesta versão** — a mesma correção do INT-04, também no app novo e
> no PDF gerado pelo servidor. **Como conferir:** passos 1 e 2.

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

### INTNOVA-06 · App novo: Baixar PDF e imprimir

**Pré-condição:** logado no app novo como `teste.intranet.editor`, vendo um
documento.

**Passos**
1. Clique em **Salvar em PDF / Imprimir** (ou Ctrl+P).
2. Feche a janela de impressão e use o menu do navegador (**⋮** > **Imprimir**).
3. Na lista, clique no ícone **Baixar PDF** de outro documento.

**Resultado esperado:** passo 1, a impressão sai com o documento inteiro.
Passo 2, a prévia mostra só um aviso: "Pelo menu do navegador sai só esta
moldura: o documento ficaria cortado na primeira folha." (use o botão). Passo
3, o navegador baixa o PDF.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INTNOVA-07 · App novo: histórico e restaurar

**Pré-condição:** logado no app novo como `teste.intranet.editor`.

**Passos**
1. Abra o histórico do "Feito no app novo" (INTNOVA-03).
2. Clique em **Visualizar esta versão** na v1 e depois em **Restaurar** na v1.

**Resultado esperado:** passo 1, as mesmas colunas do portal (**Versão**, **O
que mudou**, **Layout / capa / fonte**, **Autor**, **Quando**). Passo 2, a v1
abre com **versão do histórico**; restaurar cria a versão seguinte com
"Restauração da versão v1", que aparece também no histórico do portal.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INTNOVA-08 · App novo: link público novo e antigo

**Pré-condição:** logado no app novo como `admin`; uma janela anônima.

**Passos**
1. Na lista do app novo, clique em **Copiar link público** do Comunicado e
   abra o link na janela anônima.
2. Abra também o link público antigo do mesmo documento (copiado no portal,
   INT-21).

**Resultado esperado:** passo 1, o link termina em
`/app/publico/intranet/documento?token=...` e abre o Comunicado sem login.
Passo 2, o link antigo continua abrindo o mesmo documento.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INTNOVA-09 · App novo: leitor

**Pré-condição:** logado no app novo como `teste.intranet.leitor`.

**Passos**
1. Abra a Intranet e um documento.
2. Na barra de endereço, troque o fim por `/app/intranet/editor` e tecle
   Enter.

**Resultado esperado:** passo 1, sem **Novo documento**, sem **Editar** e sem
histórico. Passo 2, página de erro com "Você não tem permissão para esta
ação. Solicite ao administrador."

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INTNOVA-10 · App novo: aviso de layout com cabeçalho alto ★

**Pré-condição:** logado no app novo como `teste.qualidade`.

**Passos**
1. Na barra de endereço, abra `/app/admin/layouts` e clique em **Novo
   layout**.
2. **Nome** `Layout alto (teste)`; em **Margens (mm)**, superior e inferior
   60; no cabeçalho e no rodapé, um texto qualquer e **Repetir em toda
   página: altura** 80 mm. Clique em **Salvar layout**.
3. Depois, exclua esse layout.

**Resultado esperado:** passo 2, o layout é salvo com um aviso amarelo que
começa por "As margens e as alturas do cabeçalho e do rodapé deixam só ... mm
para o texto em cada folha (o mínimo é 40 mm)" e termina com "Diminua as
margens ou as alturas do cabeçalho e do rodapé." Passo 3, "Layout excluído.".

> **★ Mudou nesta versão** — **Antes:** com margem e cabeçalho muito altos, da
> 2ª folha em diante o texto saía por cima do cabeçalho, sem aviso. **Agora:**
> o papel corrige isso quando sobra espaço e, quando não sobra (menos de 4 cm
> por folha), o cadastro do app novo avisa. O cadastro do portal antigo não
> avisa. **Como conferir:** passo 2.

> **Decisão para confirmar (DP-28, Qualidade)** — o sistema faz assim: **Faixa
> acima de ¼ da página:** a correção vale só quando sobram ao texto pelo menos
> 4 cm por folha; abaixo disso, o papel fica como antes. Não há uma
> alternativa pronta: diga se o seu setor concorda e, se não, o que esperava.
> Além de marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INTNOVA-11 · App novo: troca obrigatória de senha antes da Intranet

**Pré-condição:** nenhuma sessão aberta. Um funcionário que ainda não trocou
a senha (por exemplo Gabriela, `000.000.007-87` / `31121991`, ou Hugo,
`000.000.008-68` / `04041979`). Se todos já trocaram em outros roteiros, peça
ao RH para redefinir a senha padrão de um deles em **Acessos dos
funcionários** (volta a ser a data de nascimento, com troca obrigatória).

**Passos**
1. No app novo, entre com o CPF e a data de nascimento.
2. Tente abrir `/app/intranet/documentos` pela barra de endereço antes de
   trocar a senha.

**Resultado esperado:** passo 1, o app manda para a troca de senha. Passo 2,
continua na troca de senha: nada abre antes de trocar (o mesmo do ACESSO-33,
no roteiro de Acesso).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### INTNOVA-12 · App novo no celular

**Pré-condição:** celular, logado no app novo como `teste.intranet.editor`.

**Passos**
1. Abra a Intranet e a lista de documentos.
2. Abra um documento e o editor do seu documento; salve sem mexer.

**Resultado esperado:** a lista aparece em cartões, um por documento, sem
rolar para o lado; os botões dá para tocar; o editor salva com "Documento
salvo (sem alterações de conteúdo)."

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |
