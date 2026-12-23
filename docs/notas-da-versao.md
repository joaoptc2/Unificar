# Notas da versão para testes (09 e 10/12/2026)

**Atualizadas em 10/12/2026** (fechamento da versão).
**Acréscimo de 23/12/2026:** três correções urgentes no PHP de produção
(U6 a U8), autorizadas pelo dono durante a migração total: o aviso de
vencimento de Documentos (seção 2.7) e do RH (seção 2.3), os avisos da
rotina e a edição na Manutenção (seção 2.11) e o SVG da Aparência (seção
2.2), com os ajustes da verificação do mesmo dia; o que a TI faz está nas seções 3.3 a 3.5 e o
detalhe técnico em
[`correcoes-legado.md`](correcoes-legado.md#correções-urgentes-da-migração-total-23122026).
**Para quem:** os testadores do hospital (o que muda na tela, seção 2), a TI
(o que fazer antes, durante e depois de publicar, seções 3 a 8) e o dono (as
decisões a confirmar, seção 7).

**Desde quando:** a produção roda o código do commit `c9c8ac2` (o último
antes da reescrita começar). O histórico confere: entre `c9c8ac2` e o início
das correções (`2927dac`) nenhum arquivo PHP do portal mudou; só entraram a
pasta `deploy/vps`, os testes de caracterização e o app novo em `webapp/`.
Esta versão são os commits `c9c8ac2..HEAD` (seção 9).

**Pedidos do dono que esta versão atende:**

- 07/12/2026: "O login do Moodle pode ficar ligado em produção. Corrija
  todos os erros de php."
- 09/12/2026: "As senhas vamos reenviar, mantendo a mesma lógica de cpf e
  data de nascimento. Corrija os erros achados, quero uma versão pronta para
  testes."

> **Atenção, dono do sistema: o chat da produção atual provavelmente não envia
> mensagens.** O ensaio do roteiro achou no programa do chat um erro que vem
> de antes da produção (`2c89a41`): ao teclar Enter, o texto some do campo e
> **nada é enviado**. Está corrigido nesta versão (seção 2.13). Vale
> perguntar às equipes se o chat parou de funcionar e, até a publicação,
> avisar que mensagens não estão chegando.

**Onde estão os detalhes:** o resumo técnico das correções está em
[`correcoes-legado.md`](correcoes-legado.md); os passos de produção de cada
área, nos `correcoes-*-producao.md`; o ambiente de testes, em
[`ambiente-de-testes.md`](ambiente-de-testes.md); o roteiro dos testadores,
em [`roteiro-de-testes/`](roteiro-de-testes/README.md).

---

## 1. Resumo

- **52 comportamentos antigos que pareciam defeito foram corrigidos no
  PHP** (login, permissões, datas, vacinação, CCIH, fórmulas e planejamento),
  mais as falhas dos layouts e da Intranet achadas no piloto e os estouros de
  mês ("31/08 + 6 meses" caindo em março).
- **Editor e impressão de documentos:** abrir e salvar sem mexer não cria
  mais versão à toa (R31); a capa com cabeçalho não esconde mais o título
  (R68); link longo e cabeçalho alto não estragam mais a impressão.
- **Oito defeitos antigos achados percorrendo as telas com cada perfil de
  teste** (cartões e menus que levavam a "Acesso negado", exclusão de peça
  que apagava o histórico, nome de departamento repetido, a lista de tamanho
  do editor mostrando "8pt") também foram corrigidos
  ([`correcoes-legado.md`](correcoes-legado.md#achados-da-navegação-com-usuários-de-teste-09122026)).
- **Doze defeitos achados no ensaio do roteiro** (os 310 casos executados no
  navegador, como um testador faria) foram corrigidos, entre eles **o chat que
  não enviava mensagens** (também na produção), a barra do alto que escondia o
  menu do nome, a busca de funcionário pelo CPF com pontos e o formulário de
  indicador que voltava em branco (seção 2.15). Os erros do roteiro achados no
  ensaio (rótulos, passos e resultados esperados) foram corrigidos nos
  próprios arquivos do roteiro.
- **Reenvio da senha padrão** (CPF + data de nascimento, troca obrigatória
  no 1º acesso): pronto para ser feito depois da publicação, com o RH
  (seção 4).
- **Login pelo Moodle continua ligado**, sem a falha que deixava alguém
  entrar na conta de outra pessoa (seção 5).
- **Ambiente de testes** com dados fictícios, um usuário por perfil e os
  casos de cada correção já semeados, e um **roteiro de testes** com 310
  casos em 10 arquivos.
- **Uma migração nova** (022, só para a vacinação), nenhuma chave nova
  obrigatória além das de login já documentadas.
- **PHP 8.4** (a versão da produção) foi conferido nesta rodada: nenhum erro
  causado pela versão, e as diferenças de arredondamento achadas foram
  corrigidas; na produção, percentuais exatamente no meio (57,5%, 40,5%)
  passam a arredondar para cima (seção 6.1).

---

## 2. O que muda para quem usa, por módulo

Os códigos entre parênteses (L4, V7, R31...) levam à explicação técnica em
[`correcoes-legado.md`](correcoes-legado.md#2-item-a-item). O roteiro marca
com ★ os casos que conferem cada mudança.

### 2.1 Entrada no portal e senha

- A mensagem de erro é sempre "Credenciais inválidas.", também para conta
  desativada e para conta de primeiro acesso: a tela não confirma mais se o
  login existe ou se a senha estava certa (L1, L2, L10).
- Usuário e e-mail da mesma pessoa contam juntos: 5 tentativas erradas no
  total, depois 15 minutos de espera (L4). A conta com a senha padrão
  (primeiro acesso) continua travando depois de 3 erros, como antes.
- Os erros de uma pessoa não bloqueiam mais o hospital inteiro, que sai para
  a internet por um IP só (L3, L8).
- A troca da própria senha bloqueia depois de 5 palpites errados da senha
  atual (L7).
- Texto com dois-pontos no login é recusado, e ninguém consegue mais travar
  a verificação em duas etapas de outra pessoa (L9).
- O e-mail de uma pessoa não pode mais ser o usuário de outra (L5).

### 2.2 Administração (TI)

- **Permissões:** salvar a ficha de permissões não revoga mais, em
  silêncio, o e-mail, as tarefas e as notas do Meu espaço; a ficha muda só o
  que foi mexido e o aviso diz o que foi concedido e revogado (PM1).
  Promover ou rebaixar um administrador vale na próxima tela, sem novo login
  (PM7). Permissões gravadas fora do catálogo ou com maiúsculas passam a ser
  tratadas do jeito certo (PM4 a PM6).
- **Usuários:** usuário com dois-pontos ou igual ao e-mail de outra conta é
  recusado (L5, L9).
- **Aparência:** o filtro de segurança do CSS fecha disfarces de endereço
  externo e avisa quando o CSS gravado é alterado.
- **Aparência, SVG (23/12/2026, U8):** SVG enviado como logo, favicon ou
  fundo do login passa a ser lido e regravado limpo; o que tiver script,
  evento, referência externa, DTD ou estilo com regra `@` (`@media`,
  `@font-face`, `@import`) é recusado com a mensagem de sempre ("SVG
  inválido ou com conteúdo não permitido."), agora seguida desses motivos.
  Logos exportados do Illustrator e do Inkscape deixam de perder as cores,
  inclusive os salvos com "Preservar recursos de edição" e os com o estilo
  em CDATA, e um `<switch>` por idioma continua mostrando o texto do idioma
  certo. Também é recusado o SVG que disfarça um endereço externo (escape de
  CSS, `image-set()`), o que tem mais de 256 atributos num elemento, mais de
  64 declarações `xmlns`, mais de 128 KB de CSS, outra codificação que não
  UTF-8 (mesmo escondida atrás de BOM) ou que passaria de 2 MB depois de
  limpo. Um SVG aberto direto numa aba não roda mais nada (o servidor manda
  uma regra de segurança só para os `.svg` da Aparência).
- **Layouts de documentos:** o CSS adicional e os nomes de fonte passam pelo
  filtro de segurança ao gravar e ao imprimir (D3, D4); cabeçalho, rodapé e
  capa são filtrados também na impressão (D5).
- **Atualizações de banco:** a migração 022 aparece para aplicar (seção 3.1).

### 2.3 RH

- **Datas:** data impossível (31/02) é recusada em vez de virar outra data
  em silêncio; ano com 2 dígitos ou antes de 1900 é recusado, e os campos
  avisam já no navegador (D10, D11).
- **Acessos dos funcionários** (seu nome no alto > Administração > cartão RH):
  novo botão "Reenviar a senha padrão (CPF + nascimento)", com prévia, confirmação digitando `REENVIAR` e lista de quem
  fica de fora (seção 4).
- **RH × Moodle:** uma conta criada pelo Moodle com o CPF de um funcionário
  não é mais ligada sozinha a ele quando o RH cria o acesso (L6).
- **Férias:** gozo começando em 29/02 pedido pelo Meu espaço grava o período
  aquisitivo começando em 28/02, e não em 01/03.
- **Painel do RH:** o gráfico de vencimentos dos próximos 6 meses não repete
  nem pula mês nos dias 29 a 31.
- **Treinamentos e agenda:** 31/08 + 6 meses dá 28 ou 29/02 (antes, 02/03); o
  evento "Vencimento" na agenda não dá mais erro. **Sem tela nesta versão:**
  nenhum formulário registra a conclusão de um treinamento (a correção vale
  para a rotina que grava, que hoje não tem botão); o RH-34 diz isso.
- **Escala mensal:** o mês só aceita ano de 4 dígitos a partir de 1900.
- **Comunicados:** o editor de texto ganhou as mesmas correções da seção 2.8.
- **Menu e cartão RH:** quem tem permissões do RH mas não o Dashboard nem a
  Minha Área (a CCIH com as vacinas, a enfermagem com escalas e agenda) clicava
  em "RH" e caía em "Acesso negado". Agora o RH abre na primeira tela do menu
  que a pessoa pode ver (Escalas, Funcionários, Vacinas...). Pedir o Dashboard
  pelo endereço, sem a permissão, continua dando "Acesso negado".
- **Ficha do funcionário:** o botão "Usuário na administração central" só
  aparece para o administrador global (antes aparecia para o RH e levava a
  "Acesso negado").
- **Departamentos:** criar ou renomear para um nome que já existe mostra "Já
  existe um departamento com este nome." em vez de "Erro interno";
  maiúsculas e minúsculas contam como o mesmo nome. Renomear deixando o nome
  vazio mostra "Nome é obrigatório.".
- **Agenda do RH:** a página não pede mais um arquivo inexistente ao CDN (era
  um erro escondido a cada abertura, sem efeito visível).
- **Canal de denúncias (anonimato reforçado):** a resposta que o denunciante
  manda pela tela de acompanhamento passa a aparecer **só com a data, sem a
  hora**, para a comissão ("Denunciante · dd/mm/aaaa") e para ele mesmo
  ("Você · dd/mm/aaaa"), como já acontecia com a abertura: o horário exato
  podia ser cruzado com outros registros do sistema e dizer quem respondeu.
  As mensagens da comissão continuam com data e hora. A conversa segue a
  ordem em que as mensagens foram enviadas, e o selo "aguardando resposta da
  comissão" na lista continua certo. Quem erra o protocolo ou a chave ainda
  espera cada vez mais, mas a contagem fica num cookie do próprio navegador
  (some em 15 minutos), não mais na sessão de quem está logado. Nada muda no
  anonimato por estrutura: a mensagem do denunciante continua sem usuário,
  sem endereço de internet e sem registro na auditoria (RH-44).
- **Aviso de vencimento (23/12/2026, U6):** um vencimento (exame, ASO,
  certificação) com título muito longo (mais de uns 170 caracteres) fazia a
  rotina do RH parar: os vencimentos seguintes ficavam sem aviso e quem
  cuida dos vencimentos recebia o mesmo e-mail de alerta de hora em hora.
  Agora o título é encurtado com "…" no aviso do sino, todos são avisados e
  o e-mail sai uma vez só.

### 2.4 Vacinação (RH, CCIH e SESMT)

- A 3ª dose de hepatite B e de HPV segue o calendário por dose do catálogo
  (hepatite B: 0, 30 e 180 dias; HPV: 0, 60 e 180) (V1).
- Dose registrada como "3ª" sem as anteriores ganha a data da próxima, com um
  aviso para registrar as anteriores (V2).
- **Hepatite B com 3 doses só fica "Em dia" com o anti-HBs reagente.** Sem
  ele, aparece "sorologia pendente (colher a partir de dd/mm)" (V7).
- Sorologia só conta na vacina com "Sorologia associada"; nas outras, a ficha
  recusa (V8). O resultado da sorologia passou a ser obrigatório (V9).
- Dose aplicada mais de 4 dias antes do intervalo mínimo não conta e precisa
  ser repetida (V10).
- Novo registro "Esquema anterior completo (sem datas)", para a dT da
  infância (V13), e novo estado "Não respondedor (suscetível)" depois de 2
  esquemas com anti-HBs não reagente (V14).
- Validade de dose de 29/02/2028 + 12 meses dá 28/02/2029 (D2); dose com data
  inválida mostra "Data da última dose inválida: corrija o registro." (D6).

### 2.5 Meu espaço

- As permissões do Meu espaço não somem mais quando a TI salva a ficha de
  permissões (PM1, do lado de quem usa).
- Notas: salvar uma nota antiga com cor fora da paleta não deixa mais aviso
  no log do servidor (sem efeito na tela).

### 2.6 Enfermagem / CCIH (Busca Fonada)

- Vermelhidão, dor ou antibiótico informados sozinhos contam para o alerta
  (C1); sinais relatados no retorno de 60 ou 90 dias viram **AVISAR CCIH**
  (C6).
- O retorno de 60/90 dias só fica "Realizado" quando alguém falou com o
  paciente (C7); a tentativa não aceita mais "Atendeu" nem "WhatsApp" (C8).
- O questionário de 30 dias só é salvo com as 7 respostas (C9, configurável).
- Contato antes do 30º dia vale para o alerta, mas não encerra a vigilância
  (C10).
- Novo estado "Encerrado" para óbito, recusa e cadastro duplicado; óbito vira
  **AVISAR CCIH** (C11).
- Datas com ano errado, antes da cirurgia ou no futuro são recusadas (C12,
  C13); o relatório conta os relatos de sinais mesmo sem data de contato (C4).

### 2.7 Documentos (qualidade)

- **Próxima revisão:** validade 31/08 + 6 meses dá 28 ou 29/02 (antes,
  02/03); validade do ano 0 é recusada ("Data de validade inválida.").
- **Fórmulas dos indicadores:** contas com sinal negativo corretas (F1);
  número com dois separadores, função sem parênteses, "* 1.000" (separador de
  milhar) e fórmula sem sentido são recusados com mensagem clara (F2, F3, F6,
  F11); raiz de negativo e caractere especial ganham mensagem clara (F5, F9);
  a prévia calcula igual ao servidor (F10); "Divisão por zero" falso some
  (F8).
- **Lançamento e importação:** "12.500" não vale mais 12,5: é recusado com
  orientação; "1.250,5" vale 1250,5 (F7).
- **Dashboard:** para quem não tem a permissão de indicadores ou de planos de
  ação (todo funcionário com o acesso padrão), os cartões **Indicadores** e
  **Ações abertas** e os nomes dos indicadores fora da meta continuam
  mostrando os números, mas sem link (antes levavam a "Acesso negado").
- O editor e a impressão ganharam as correções das seções 2.8 e 2.9.
- **Aviso de vencimento (23/12/2026, U6):** um documento controlado com
  título muito longo (mais de uns 160 caracteres) fazia a rotina de
  vencimento parar, e os documentos seguintes ficavam sem aviso e sem
  e-mail. Agora o título é encurtado com "…" no aviso e todos são avisados;
  a mensagem do aviso continua com o título inteiro. Uma falha num documento
  não impede mais os outros e fica registrada (só com números de
  identificação). Nenhuma tela que avisa pelo sino dá mais erro por título
  longo (por exemplo, nome de canal grande no chat): o título é encurtado
  com "…".

### 2.8 Editor de documentos (Intranet, Documentos e Comunicados do RH)

- **Abrir um documento e salvar sem mudar nada não cria mais uma "versão
  nova" no histórico** (R31). Acontecia com texto colado do Google Docs e com
  texto formatado pela barra em certas ordens (por exemplo, cor no texto todo
  e depois tamanho só na primeira palavra).
- Escolher negrito, uma cor ou um tamanho **sem selecionar nada** e salvar
  logo em seguida não deixa mais um espaço a mais no texto nem cria versão na
  próxima abertura (o defeito existia na produção).
- Com Times New Roman, Courier New, Segoe UI ou Trebuchet MS, pintar ou
  formatar uma palavra não tira mais a fonte do resto do parágrafo (D22); e
  reabrir um documento nessas fontes não perde mais a fonte.
- A barra do editor fica no alto da folha e não cobre mais a primeira linha
  (D21).
- As listas de fonte e de tamanho da barra começam por **Padrão** (a fonte e
  o tamanho do documento), marcada onde o trecho não tem formato próprio;
  antes o tamanho mostrava "8pt" com o texto em 11pt. Escolher "Padrão" tira
  o formato do trecho.
- Cada botão, lista e cor da barra tem nome em português para o leitor de
  tela; os títulos aparecem como "Título 1" a "Título 4" (antes "Heading
  1..4") e a caixa de link está em português.
- Para gravar sempre o mesmo HTML que a abertura monta, o salvar faz agora
  uma conta a mais no navegador. Nos documentos de uso comum (até algumas
  centenas de parágrafos) isso fica abaixo de meio segundo; num documento
  muito grande (2.000 parágrafos formatados), a página fica parada cerca de
  1,3 s ao salvar.

### 2.9 Impressão e PDF (Intranet, Documentos e Planejamento)

- **Capa com cabeçalho ou rodapé** (R68): o título da capa ficava embaixo do
  cabeçalho. Agora o texto da capa começa logo abaixo do cabeçalho e termina
  acima do rodapé. Na prática o texto da capa desce um pouco (no layout
  "Padrão A4 (retrato)", 22 mm) e uma capa muito cheia pode perder as últimas
  linhas no pé. Capas sem cabeçalho nem rodapé não mudam. O plano impresso
  "Com capa" do Planejamento segue a mesma regra. Nada muda nos documentos
  gravados: só a impressão. Exceção: num layout de capa com margens,
  cabeçalho e rodapé tão altos que quase não sobra folha (menos de 4 cm), a
  capa fica como antes.
- **Link ou palavra longa** (endereço do SEI, código sem espaço): quebra no
  fim da linha. Antes alargava a folha e cortava o fim de todas as linhas.
- **Layout com margem + cabeçalho (ou rodapé) muito altos** (mais de ¼ da
  página): da 2ª folha em diante o texto não fica mais por baixo do
  cabeçalho. Cabe menos texto por folha e o documento pode ganhar folhas.
- **Segurança:** um link ou estilo do papel timbrado montado com uma
  variável (`{{titulo}}`, `{{autor}}`...) não aceita mais valores perigosos
  (o link fica sem destino); estilos com `image-set()` ou `data:` em texto
  colado de fora são removidos (D24, D25). Quem usa o editor normalmente não
  percebe diferença.

### 2.10 Intranet

- Tudo das seções 2.8 e 2.9.
- Dois salvamentos ao mesmo tempo (duas abas) viram duas versões, sem erro
  (D8).
- Restaurar uma versão cujo layout foi excluído não dá mais erro nem trava o
  documento: cai no layout padrão (D9).

### 2.11 Manutenção

- **Planos:** plano mensal em 31/01 vai para 28/02 (antes, 03/03, e fevereiro
  ficava sem OS), no botão **Gerar OS** (o ícone verde ▶ na linha do plano) e
  no cron (D1). "Gerar OS" num plano sem data válida não cria mais uma OS a
  cada clique (D9).
- **Datas:** ano fora de 1900 a 2100 é recusado (D11).
- **Painel e Indicadores:** o gráfico "OS por mês" e a tabela dos últimos 6
  meses não repetem nem pulam mês nos dias 29 a 31.
- **Estoque:** excluir uma peça já usada em OS apagava as entradas e saídas
  dela e depois falhava ("Não foi possível concluir a operação."). Agora a
  exclusão é recusada antes, com o motivo: "Esta peça já foi usada em ordens
  de serviço e não pode ser excluída. Para tirá-la de uso, edite a peça e
  mude a situação para Inativo." A peça sem uso sai junto com as
  movimentações, de uma vez (se algo falhar no meio, nada é apagado). Na
  produção, uma peça que alguém tentou excluir antes desta versão pode ter
  ficado sem as entradas e saídas, sem como recuperar sem backup: a TI acha
  essas peças com uma consulta somente leitura (seção 3.3).
- **Editar sem perder vínculo (23/12/2026, U7):** salvar uma OS apagava o
  equipamento que não estava ativo (em manutenção, quebrado, inativo) e o
  responsável que perdeu a permissão ou foi desligado; salvar um local QR ou
  um checklist de limpeza apagava o setor inativo. Agora o valor atual
  aparece na lista, marcado ("não está ativo", "não pode mais receber OS",
  "inativo"), e continua gravado. Escolher "Nenhum" de propósito continua
  limpando. As OS que já perderam o equipamento: seção 3.3.
- **Avisos da rotina com nome longo (23/12/2026, U6):** um plano preventivo,
  equipamento ou peça com nome muito longo (mais de uns 170 caracteres) não
  gerava o aviso no sino nem o e-mail ("Preventiva gerada", "Calibração…",
  "Estoque baixo"). Agora o título do aviso é encurtado com "…" e o aviso e
  o e-mail saem; a próxima rodada da rotina avisa a calibração e o estoque
  que ficaram sem aviso. Dois equipamentos de nome longo que só diferem no
  fim (o "leito 01" e o "leito 02") recebem cada um o seu aviso de
  calibração: o link desse aviso abre a lista de calibração já filtrada no
  equipamento. Não mudou: equipamentos com o mesmo nome curto e na mesma
  situação de calibração continuam com um aviso só por dia, como antes.

### 2.12 Planejamento

- Ação dentro de objetivo cancelado (e a própria ação cancelada) sai da conta
  do progresso (P3); ação dentro de outra ação conta uma vez só (P4); ação
  dentro de objetivo ou meta concluídos vale 100% (P5).
- A capa do plano impresso segue a regra da capa da seção 2.9.

### 2.13 Comunicação (chat)

- **As mensagens voltam a ser enviadas.** O programa do chat tinha duas
  funções com o mesmo nome; a segunda substituía a primeira e todo envio
  parava num erro ("d.getFullYear is not a function"): o texto sumia do campo
  e nada chegava a ninguém. O erro vem de `2c89a41`, anterior à produção
  (`c9c8ac2`), então **o chat da produção atual está sem enviar mensagens
  novas**. As mensagens tentadas não foram gravadas e não há como
  recuperá-las (CHAT-02 ★).
- O resto do roteiro do chat confere o uso do dia a dia e as permissões.

### 2.14 App novo (piloto da Intranet, em /app)

O app novo é **opcional** e só aparece se a TI o publicar (no ambiente de
testes, só se o piloto for testado). Ele mostra a mesma Intranet, no mesmo
banco: um documento criado num lado abre no outro. Desta versão:

- as mesmas correções do editor (R31) e da capa (R68) do portal, com a mesma
  saída nos dois lados;
- o aviso do cadastro de layouts sobre margens e cabeçalhos altos só aparece
  quando sobra menos de 4 cm para o texto em cada folha;
- documentos com imagens grandes embutidas no cabeçalho do layout abrem mais
  rápido a partir da segunda visualização.

### 2.15 Achados do ensaio do roteiro (10/12/2026)

Os 310 casos do roteiro foram executados no navegador, no ambiente de testes
montado pelo guia. Além do chat (2.13), estes defeitos foram corrigidos; todos
já existiam na produção, **inclusive a capa vazia de Documentos** (detalhe
técnico em
[`correcoes-legado.md`](correcoes-legado.md#achados-do-ensaio-do-roteiro-de-testes-10122026)).
Por isso, documentos atuais com uma capa escolhida e o **Conteúdo da capa**
vazio podem estar imprimindo a capa em branco, sem o título: vale avisar a
Qualidade. Depois da publicação eles passam a imprimir o modelo de capa do
layout, sem precisar editar:

- **Barra do alto do portal:** com muitos módulos (o administrador vê todos),
  o sino e o menu do nome (Administração, Sair) ficavam fora da tela em telas
  de até cerca de 1600 px (notebook comum, ou monitor maior com o Windows em
  125%). Agora só a lista de módulos rola (ADM-01 ★).
- **Administração, permissões de um administrador global:** a ficha mostrava
  tudo marcado; desmarcar e salvar gravava a retirada, mas a caixa voltava
  marcada e não dava para desfazer. Agora a ficha mostra as permissões que
  valem sem o papel de administrador (ADM-13 ★).
- **Aparência:** a ajuda da saudação dizia que `{nome}` vira o primeiro nome;
  o sistema põe o nome completo (como na produção), e `{primeiro_nome}` põe
  só o primeiro. A ajuda foi corrigida; a tela inicial não muda (ADM-16).
- **RH:** a busca de funcionário pelo CPF com pontos e traço passa a achar
  (RH-03 ★); o link para a ficha "na aba Vacinas" abre mesmo na aba Vacinas
  (RH-14 ★); a janela do compromisso da Agenda mostra "Reunião" em vez de
  "reuniao" (RH-33); a Minha Área e as páginas públicas (vagas, privacidade,
  acompanhamento de denúncia) não rolam mais para o lado no celular quando o
  nome do hospital é comprido (RH-50 ★).
- **Meu espaço, Notas:** as quebras de linha aparecem como foram digitadas, e
  o "&" não vira mais "&amp;" ao editar; a ajuda diz que o campo é de texto
  simples (MEU-09 ★).
- **Documentos:** a capa com o **Conteúdo da capa** vazio usa o modelo de capa
  do layout (antes saía em branco, sem o título), inclusive em documentos
  gravados antes; e um indicador com a fórmula recusada ao salvar volta com o
  que foi preenchido (antes voltava em branco) (DOC-16 ★, DOC-20 ★).
- **Manutenção:** o painel mostra os **Técnicos Ativos** de verdade (antes,
  sempre 0) (MAN-01 ★, MAN-19 ★).

Testes de regressão: `webapp/apps/api/test/diferencial/php-ensaio-roteiro.test.ts`
e `php-ensaio-navegador.test.ts` (falham no código anterior e passam no novo).

---

## 3. O que muda para a TI

### 3.1 Migração nova

Só uma: [`sql/migrations/022_rh_vacinas_calendario_sorologia.sql`](../sql/migrations/022_rh_vacinas_calendario_sorologia.sql),
depois da 021. Acrescenta ao catálogo de vacinas o calendário por dose e a
sorologia obrigatória e o tipo de registro `esquema_previo`; preenche só a
hepatite B e o HPV do catálogo, se ainda não configurados. **Não apaga nem
reescreve registro de funcionário** e pode ser repetida. Aplicar logo depois
de publicar o código (Administração > Atualizações de banco, ou
`php scripts/migrate.php`). Detalhes em
[`correcoes-legado.md`, §3](correcoes-legado.md#3-migração-nova-e-ordem) e
[vacinação, §3](correcoes-vacinacao-producao.md#3-publicar).

### 3.2 Configurações novas

Nenhuma é obrigatória (sem nada configurado valem os padrões). As do login
precisam ter **o mesmo valor** no `config.php` (PHP) e no `webapp.env` (app
novo), porque as duas telas contam na mesma tabela:

| Onde | Chave | Padrão | Para que serve |
|---|---|---|---|
| `config.php` (`security`) / `webapp.env` | `login_max_attempts_ip` / `LOGIN_MAX_ATTEMPTS_IP` | `100` | Teto de falhas por IP em 15 min (L8); alto de propósito no começo, para medir |
| `config.php` (`security`) / `webapp.env` | `login_ip_exempt` / `LOGIN_IP_EXEMPT` | vazio | IPs isentos do teto do IP (o limite por conta continua) |
| `config.php` (`moodle`) / `webapp.env` | `extended_username_chars` / `MOODLE_EXTENDED_USERNAME_CHARS` | desligado | Igual ao `extendedusernamechars` do Moodle de produção (L4) |
| tabela `settings` | `enf.questionario_exige_todas` | `1` | Questionário de 30 dias só com as 7 respostas (C9) |
| tabela `settings` | `enf.resultados_encerram` | `faleceu,recusou,duplicado` | Resultados que encerram a vigilância (C11) |
| catálogo de vacinas (tela) | calendário por dose e "Sorologia pós-vacinal obrigatória" | hepatite B e HPV preenchidos pela 022 | V1, V7, V10, V14 |

A lista completa, com os valores fixos do código, está em
[`correcoes-legado.md`, §4](correcoes-legado.md#4-configurações-novas-e-padrões).
O ambiente de testes não cria configuração nova: usa as chaves que já existem
(`mail.enabled` no banco, `moodle.*` no config).

### 3.3 Scripts e consultas novos

Todos os scripts que gravam **só gravam com `--aplicar`**; as consultas SQL são
somente leitura, menos os três arquivos de correção em lote (os dois de datas
e o da validade das vacinas), que só gravam com `COMMIT` digitado, dentro da
transação que eles mesmos abrem (colada sozinha, sem o `START TRANSACTION`, a
correção muda 0 registros). Rode **um arquivo de correção por vez**.

| Arquivo | Para que serve |
|---|---|
| `scripts/senhas-reenviar.php` | Reenvio da senha padrão em massa (seção 4); obrigatório acima de 800 contas |
| `scripts/permissoes-revisar.php` | Revisão das permissões antes e depois de publicar |
| `scripts/vacinas-revisar.php` | Revisão da vacinação depois da migração 022 |
| `scripts/indicadores-recalcular.php`, `scripts/planejamento-recalcular.php` | Auditoria das fórmulas e recálculo dos lançamentos e do progresso |
| `scripts/layouts-css-filtrado.php` | Lista exata dos layouts cujo CSS o filtro novo muda |
| `scripts/ambiente-testes.php` | Banco de testes com dados fictícios ([guia, §3](ambiente-de-testes.md#3-opção-a-dados-fictícios-padrão)) |
| `scripts/anonimizar-copia.php` | Cópia anonimizada da produção para testes ([guia, §4](ambiente-de-testes.md#4-opção-b-cópia-anonimizada-da-produção)): estrutura real, sem o histórico das pessoas; recusa o banco do portal e banco sem a marca de cópia. **Não usar com os testadores até nova verificação independente** (DP-44) |
| `sql/consultas/*-producao.sql` | Consultas somente leitura por área (login, permissões, datas, CCIH, vacinação, fórmulas, layouts e, desta versão, `papel-producao.sql`) |
| `sql/consultas/datas-corrigir-revisao-documentos.sql`, `datas-corrigir-periodo-ferias.sql`, `vacinacao-corrigir-validade-d2.sql` | Correção opcional, em lote, do que foi gravado com o estouro de mês: próxima revisão de documentos, início do período aquisitivo das férias e validade das vacinas (só com `COMMIT` digitado, um arquivo por vez, backup antes; [vacinação, §2](correcoes-vacinacao-producao.md)) |
| Consulta das peças usadas em OS que ficaram sem movimentações (no texto de [`correcoes-legado.md`](correcoes-legado.md#achados-da-navegação-com-usuários-de-teste-09122026)) | Somente leitura, depois de publicar: lista id, nome e quantidade das peças que podem ter perdido as entradas e saídas numa exclusão que falhou antes desta versão (pode trazer peça cadastrada sem nenhuma movimentação) |
| Consulta do marcador de cursor do editor (no texto de [`correcoes-legado.md`](correcoes-legado.md#marcador-de-cursor-do-editor-consulta-opcional)) | Somente leitura e opcional: quantos documentos da Intranet, de Documentos e dos Comunicados guardam o marcador invisível do editor (só a contagem) |
| `sql/consultas/documentos-titulo-longo-producao.sql` (23/12/2026, U6) | Somente leitura: os documentos cujo aviso de vencimento estourava o título e quantos ficaram sem aviso (só ids, setor, tamanhos e datas), no bloco 4 os equipamentos, peças e planos da Manutenção cujo aviso da rotina estoura (só tipo, id e tamanhos) e, no bloco 5, os vencimentos do RH ainda sem aviso (só id, tamanho do título e validade). Nada a consertar: a próxima rodada do cron avisa |
| `scripts/manutencao-vinculos-perdidos.php` e `sql/consultas/manutencao-vinculos-perdidos-producao.sql` (23/12/2026, U7) | Depois de publicar: lista, só com ids e números de OS, as OS que perderam o equipamento ou o responsável e os locais e checklists que perderam o setor; com `--publicado-em` (a hora em que a versão corrigida entrou no ar) e `--aplicar`, religa só a OS de plano preventivo com evidência inequívoca do equipamento (uma marca de plano só na descrição, editada antes da publicação); o resto é para conferir à mão |
| `scripts/aparencia-svg-conferir.php` e `sql/consultas/aparencia-svg-producao.sql` (23/12/2026, U8) | Os `.svg` já gravados na Aparência: sem opção, diz se cada um fica igual, mudaria ou seria recusado pela limpeza nova (só nome do arquivo, tamanho e chaves); com `--aplicar`, guarda os originais em `storage/aparencia-svg-u8/`, reescreve ou retira, e limpa as chaves do retirado |

### 3.4 Antes de publicar

Tudo é leitura. O passo a passo, com os blocos de cada consulta, está em
[`correcoes-legado.md`, §5](correcoes-legado.md#5-na-produção-antes-de-publicar):

1. backup do banco;
2. login e Moodle ([login, §2](correcoes-login-producao.md#2-antes-de-publicar)),
   inclusive trocar o nome de usuário da conta "admin" e ligar a verificação
   em duas etapas nela; blocos 7a e 7b para saber o tamanho do reenvio;
3. permissões ([permissões, §2](correcoes-permissoes-producao.md#2-antes-de-publicar));
4. datas e estouros de mês ([datas, §2](correcoes-datas-producao.md#2-antes-de-publicar)
   e [§7.4](correcoes-datas-producao.md#74-na-produção));
5. CCIH ([enfermagem, §2](correcoes-enfermagem-producao.md#2-antes-de-publicar));
6. vacinação ([vacinação, §2](correcoes-vacinacao-producao.md#2-antes-de-publicar));
7. fórmulas e planejamento ([fórmulas, §2](correcoes-formulas-planejamento-producao.md#2-antes-de-publicar));
   **atenção:** fórmula com número de dois separadores para de calcular no
   dia da publicação;
8. layouts e Aparência ([layouts, §2](correcoes-layouts-producao.md#2-antes-de-publicar-para-saber-o-tamanho));
9. papel (capa, faixa alta, variável em atributo, `image-set()`), opcional:
   `sql/consultas/papel-producao.sql`, para saber quem avisar
   ([`correcoes-legado.md`, §5](correcoes-legado.md#5-na-produção-antes-de-publicar));
10. configuração: as chaves da seção 3.2, com os mesmos valores nos dois
    arquivos;
11. correções urgentes de 23/12/2026, para saber o tamanho (todas só
    leitura): `documentos-titulo-longo-producao.sql` (U6),
    `manutencao-vinculos-perdidos-producao.sql` (U7),
    `aparencia-svg-producao.sql` (U8; o
    `php scripts/aparencia-svg-conferir.php` precisa do código novo e roda
    depois de publicar, seção 3.5)
    ([`correcoes-legado.md`, §5, item 12](correcoes-legado.md#5-na-produção-antes-de-publicar)).

### 3.5 Publicar e depois de publicar

**Publicar** o código (PHP e app novo juntos, se o app estiver publicado) e,
logo em seguida, a migração 022. O editor muda só no JavaScript e no CSS: o
navegador baixa a versão nova sozinho (o endereço do arquivo leva a data
dele). Não é preciso derrubar sessões.

**Na hospedagem atual** (Apache, sem o `publicar.sh` do VPS), **não envie**
as pastas novas `tests/`, `webapp/` e `deploy/` nem o `install.php` (depois
da instalação, ele não deve ficar no servidor): é o que o
`deploy/vps/publicar.filtro` deixa de fora no VPS. Desta versão em diante, o
`.htaccess` também nega `tests/`, `webapp/` e `deploy/` (403), como já negava
`core/`, `docs/` e `scripts/`; o envio "da pasta inteira, por cima", como
antes, deixava públicos os gabaritos dos testes, o código do app novo e os
modelos de configuração do VPS (sem segredo nem dado pessoal, mas sem motivo
para ficarem expostos).

**Depois** (nada é corrigido sozinho; cada caso é revisto na própria tela,
com quem cuida dele), como em
[`correcoes-legado.md`, §6](correcoes-legado.md#6-publicar-e-depois-de-publicar):
calibrar o teto do IP e fazer o reenvio da senha padrão com o RH (seção 4);
revisar as negações do Meu espaço; corrigir planos sem data, OS repetidas e
datas fora da faixa; revisar os registros antigos da CCIH e da vacinação;
corrigir e recalcular as fórmulas; abrir e salvar os layouts listados;
rodar a consulta das peças sem movimentações e passar a lista à manutenção
(seção 3.3).

**Correções urgentes de 23/12/2026**, cada passo que grava depois do backup
([`correcoes-legado.md`, §6, item 11](correcoes-legado.md#6-publicar-e-depois-de-publicar)):

1. **U8, servidor web:** na hospedagem, enviar também o
   `uploads/branding/.htaccess` novo e conferir com
   `curl -sI https://<portal>/uploads/branding/<um .svg>` que saem os
   cabeçalhos `Content-Security-Policy` (com `sandbox`) e
   `X-Content-Type-Options: nosniff` (sem eles, pedir à hospedagem o
   `mod_headers`); no VPS, `provisionar.sh --somente nginx` e o
   `unificar-smoke-test --raiz`;
2. **U8, SVGs já gravados:** `php scripts/aparencia-svg-conferir.php`, depois
   com `--aplicar`, depois de novo sem opção (tudo "igual"); rodar com esta
   versão mesmo que já tenha rodado com uma versão anterior da U8 (rodado
   sobre o código de antes, ele não altera nada e diz o arquivo que falta);
3. **U7:** anotar a data e a hora em que a versão corrigida entrou no ar;
   `php scripts/manutencao-vinculos-perdidos.php --publicado-em='AAAA-MM-DD HH:MM:SS'`,
   depois a mesma linha com `--aplicar` (sem a data, recusa: uma OS editada
   depois da publicação, com "Nenhum" escolhido de propósito na tela
   corrigida, não é religada), depois de novo ("Nada a religar
   automaticamente."); passar à manutenção a lista para conferir à mão;
4. **U6:** nada a rodar; depois da próxima rodada do cron, conferir que a
   saída não tem `[documentos] ERRO` nem, na parte do RH, "Data too long",
   que o log do PHP não tem mais "Data too long" da rotina da Manutenção e
   que o bloco 5 da consulta da U6 (vencimentos do RH sem aviso) vem vazio.

### 3.6 VPS como código e ambiente de testes

- **`deploy/vps/`** ([README](../deploy/vps/README.md)): o portal PHP atual
  num VPS Ubuntu 24.04 (Nginx, PHP-FPM 8.4, MariaDB, cron e backup pelo
  systemd, backup cifrado para fora com restic), com publicação, teste de
  fumaça e ensaio local. É opcional: se a produção continuar na hospedagem
  atual, nada disso é usado. O app novo (/app) só é publicado com
  `WEBAPP_PUBLICAR=1` ([README, §20](../deploy/vps/README.md#20-app-novo-app-publicação-opcional-do-node)).
- **Restrição de rede da TI no Nginx (10/12/2026):** o site do portal inclui
  os arquivos `*.conf` de `/etc/unificar/nginx-acesso.d/` (allow/deny por IP
  ou senha básica), uma pasta que o `provisionar.sh` cria e **nunca regrava**.
  Na produção ela fica vazia e nada muda. No VPS de testes é obrigatória
  ([guia, §5, item 6](ambiente-de-testes.md#5-publicar-num-vps-de-testes)):
  lá a senha de todas as contas, até a do `admin`, é conhecida. Antes, a
  única forma era editar o arquivo do site, que o provisionamento regrava a
  partir do modelo, e a restrição sumia sem aviso. O ensaio local confere
  (`ensaio-local.sh testar`, "Restrição de rede da TI").
- **Ambiente de testes:** guia completo em
  [`ambiente-de-testes.md`](ambiente-de-testes.md): dados fictícios (padrão),
  cópia anonimizada (opção), publicação num VPS de testes, usuários, zerar e
  como juntar os relatos.

---

## 4. Reenvio da senha padrão

**O que é:** cada conta de funcionário recebe de novo a senha padrão
(usuário = CPF só com dígitos, senha = data de nascimento `ddmmaaaa`, troca
obrigatória no primeiro acesso), gravada no formato atual. É a decisão do dono
de 09/12/2026 para o L10 (contas migradas de sistemas antigos respondiam mais
rápido a uma senha errada, o que deixava descobrir quais contas existem).

**Quando:** **depois** de publicar esta versão na produção, num dia combinado
com o RH, de preferência fora do horário de troca de turno, e com as pessoas
avisadas no mesmo dia. Entre o reenvio e o primeiro acesso de cada pessoa, a
senha dela é a data de nascimento: quanto menor esse intervalo, melhor.

**Como** (passo a passo completo em
[login, §5.2](correcoes-login-producao.md#52-passo-a-passo)):

0. **antes do dia do reenvio, a TI tira o IP do hospital do teto de falhas
   por IP**, nos dois lados: `'login_ip_exempt' => ['<IP fixo de saída do
   hospital>']` dentro de `'security'` no `config.php` (no VPS,
   `/srv/unificar/portal-config/config.php`) e, com o app novo publicado,
   `LOGIN_IP_EXEMPT=<o mesmo IP>` em `/etc/unificar/webapp.env` seguido de
   `sudo systemctl restart unificar-webapp`. Sem IP fixo, sobe o teto só
   nesse período (`login_max_attempts_ip` / `LOGIN_MAX_ATTEMPTS_IP` = 1000).
   Sem isso, umas 20 pessoas que digitam a data com barras deixam o hospital
   inteiro com "Muitas tentativas" por 15 minutos, até com a senha certa.
   Depois que a maioria trocou a senha (ou em uma semana), volta ao normal.
   De preferência, reenviar por setor ou por turno;
1. backup do banco;
2. rodar sem gravar: `php scripts/senhas-reenviar.php` e os blocos 7a e 7b de
   `sql/consultas/login-producao.sql` (só contagens e ids, sem nome, CPF ou
   data);
3. combinar com o RH como avisar as pessoas (pessoalmente ou por canal
   individual, nunca em lista ou mural com CPF);
4. aplicar pela tela (Administração > RH > Acessos dos funcionários >
   "Reenviar a senha padrão (CPF + nascimento)": prévia, conferir os números,
   digitar `REENVIAR`) ou pelo script com `--aplicar` (obrigatório acima de
   800 contas);
5. acompanhar pelos blocos 7c e 7b quem ainda não trocou;
6. tratar à mão quem ficou de fora.

**Quem fica de fora** ([login, §5.1](correcoes-login-producao.md#51-o-que-o-reenvio-faz-e-quem-fica-de-fora)):
administradores globais (cada um troca a própria senha), contas desativadas
ou anonimizadas, funcionários desligados e afastados, contas só do Moodle,
login diferente do CPF e quem não tem data de nascimento válida. No escopo
padrão, também quem já tem a senha no formato atual (custo 12). As escolhas
por padrão estão na seção 7 (DP-18 a DP-21).

**No ambiente de testes**, o RH confere a tela (roteiro do RH, casos RH-10 a
RH-12) com os funcionários fictícios; depois disso, as contas fictícias voltam
ao estado inicial ao zerar o ambiente.

---

## 5. Login do Moodle ligado

- Na produção, o login pelo Moodle **continua ligado**, como o dono decidiu.
  O login legítimo funciona como antes: conta já vinculada, conta nova
  criada pelo Moodle e conta pré-cadastrada sem senha do portal.
- O que mudou (L6): ninguém entra mais na conta de outra pessoa (inclusive a
  "admin") por ter o mesmo usuário ou e-mail no Moodle. O vínculo automático
  só vale para conta sem senha própria, sem outro vínculo e ativa; e o RH não
  liga sozinho a um funcionário uma conta criada pelo Moodle com o CPF dele.
- As variações do usuário que o Moodle limpa ("jsilva!") contam na mesma
  trava (L4).
- **Antes de publicar**, conferir no Moodle de produção o autocadastro por
  e-mail, "Permitir caracteres estendidos nos nomes de usuário" e o limite de
  bloqueio de conta, e revisar os vínculos já gravados
  ([login, §2](correcoes-login-producao.md#2-antes-de-publicar)).
- **No ambiente de testes**, o Moodle fica desligado, ou aponta para o Moodle
  de homologação, **nunca para o da produção**
  ([guia, §6](ambiente-de-testes.md#6-moodle-no-ambiente-de-testes)).

---

## 6. Limitações e riscos conhecidos

### 6.1 PHP 8.4 (a versão da produção)

Até a rodada anterior, tudo tinha sido testado só no PHP 8.3. Em
09/12/2026, um **PHP 8.4.28** (compilado do código-fonte oficial, com as
extensões que o portal usa) rodou as mesmas verificações, e em 10/12/2026 as
diferenças achadas foram corrigidas
([docs/correcoes-php84.md](correcoes-php84.md), item a item). Estado atual:

- **Sintaxe e avisos de versão:** todos os arquivos PHP passam no `php -l`
  do 8.4, sem nenhum aviso de recurso descontinuado.
- **Navegação:** 626 visitas como administrador em cada versão (8.4 e 8.3
  lado a lado), cobrindo os 8 módulos e a Administração, com listas,
  formulários gravados, impressões e exportações: o mesmo resultado e
  **nenhum erro, aviso ou nota causado pelo 8.4**. Os dois avisos menores
  que apareciam nas duas versões (endereço forjado com uma lista, `?m[]=...`,
  e o `ob_flush` do download do Documentos) foram corrigidos
  ([itens 8 e 9](correcoes-php84.md#8-parametro-de-rota-em-lista)).
- **Cron e scripts de linha de comando** (15): terminam sem erro nas duas
  versões.
- **App novo contra o PHP 8.4:** os testes diferenciais e de tela passam,
  inclusive o do sanitizador com HTML sorteado, que antes diferia em HTML
  malformado que o editor não produz
  ([item 4](correcoes-php84.md#4-sanitizador-php-84-e-o-porte)).
- **Testes de caracterização** (`verificar.php`): o 8.3 e o 8.4 dão a
  **mesma saída em todos os casos dos 7 alvos**. Os 24 casos que diferiam em
  09/12/2026 (6 de arredondamento e 18 de soma de dias negativos) deixaram de
  diferir com as correções. Os 18 de dias negativos entraram em
  `excecoes.json` (346 casos aprovados ao todo). No 8.4, o `verificar.php`
  só acusa o cabeçalho de versão do gabarito (gerado no 8.3); o resumo diz
  "DIVERGIU SÓ NA VERSÃO DO PHP: nenhum caso mudou" e o código de saída
  continua 1, de propósito (README da caracterização, "Versão do PHP"). Não
  é regressão. **Fica para decidir** só regenerar o gabarito no 8.4 (DP-38).
- **O que a produção (8.4) passa a mostrar diferente por causa disso:**
  percentuais e progressos exatamente no meio arredondam **para cima**, como
  a conta à mão. No painel da Manutenção, 23 calibrações em dia de 40
  (57,5%) aparecia **57%** e passa a **58%**; um plano com 40,5% de
  progresso aparecia **40%** e passa a **41%**; na fórmula de indicador,
  `round(1,005 × 100)` dava 100 e passa a 101. É 1 ponto, só nesses casos de
  borda (painéis da Manutenção, Documentos, RH e Planejamento, consumo do
  assistente de IA, progresso dos planos e fórmulas). Valor já gravado não
  muda sozinho: o progresso de um plano muda quando o plano é mexido de novo
  e o resultado de um indicador, quando o dado do mês é lançado de novo (ou
  pelos scripts de recálculo da seção 3.3)
  ([item 3](correcoes-php84.md#3-percentuais-dos-painéis) e
  [item 2](correcoes-php84.md#2-round-no-php-84)).
- **Risco que sobra:** o 8.4 conferido é o 8.4.28 compilado aqui. O PHP da
  hospedagem (ou o do PPA, no VPS) pode ter outra versão de biblioteca; o
  teste de fumaça do `deploy/vps` e o roteiro de testes no ambiente de testes
  (que deve rodar no mesmo PHP da produção) cobrem essa diferença.

### 6.2 Piloto da Intranet no app novo

- O app novo é opcional e cobre só a Intranet e o cadastro de layouts; o
  resto continua no portal PHP.
- Passou por duas rodadas de revisão adversarial, com cada achado
  reproduzido e corrigido com teste; a paridade com o PHP (tela, impressão e
  PDF) foi conferida no Chromium.
- O que ainda está pendente está em
  [`webapp/docs/piloto-intranet.md`, §11](../webapp/docs/piloto-intranet.md#11-pendências-e-riscos).
  Os pontos que importam para quem testa: as medições do PDF foram feitas num
  contêiner, não no VPS (item 14); muitos acessos ao mesmo tempo a um
  documento público grande atrás do NAT do hospital podem receber "tente de
  novo" (item 23); o link "Layouts de documentos" de um lado abre o cadastro
  do mesmo lado (item 7, os dois gravam a mesma tabela).

### 6.3 Editor e impressão: o que ainda acontece

Já conhecido, não precisa relatar:

- Um documento criado **antes desta versão** pode ganhar uma versão a mais
  na primeira vez que for aberto e salvo sem mexer. Depois disso, não
  acontece de novo com aquele documento.
- Se a linha terminar com um espaço antes do Enter, ou tiver dois espaços
  seguidos, abrir e salvar sem mexer grava uma versão a mais na primeira vez
  (o espaço extra some). Acontece nos dois editores; fica para uma próxima
  rodada.
- As versões repetidas criadas antes desta versão continuam no histórico.
- Num documento muito grande (milhares de parágrafos), salvar pode levar um
  pouco mais de um segundo.
- Capa com cabeçalho **sem altura definida** no cadastro que, sozinho, ocupe a
  folha inteira deixa a capa sem texto: dê uma altura ao cabeçalho no
  cadastro do layout.
- O cadastro de layouts do portal PHP não avisa quando margens e cabeçalhos
  deixam menos de 4 cm para o texto; só o do app novo avisa.
- Dois pontos técnicos ficaram como estavam (detalhe em
  [`correcoes-legado.md`, §10](correcoes-legado.md#10-limitações)): o cartaz
  de aniversariantes do RH troca as variáveis do modelo depois do filtro de
  segurança, e a capa do Planejamento usa o modelo de capa do layout sem
  filtrar de novo na saída (o layout é filtrado ao gravar).

### 6.4 O que não foi testado

- **Firefox:** o editor e a impressão foram conferidos no Chrome/Edge
  (Chromium). Abrir no Chrome um documento salvo no Firefox (ou o contrário)
  pode criar uma versão a mais, uma vez; a faixa alta da impressão não foi
  conferida no Firefox. **Ao relatar uma versão a mais, diga o navegador**.
- **Leitor de tela de verdade:** os nomes da barra do editor foram
  conferidos pela árvore de acessibilidade do navegador, não com um leitor de
  tela.
- **Dados reais e volume real:** tudo rodou com dados fictícios. O tamanho
  real de cada mudança só aparece nas consultas de antes da publicação
  (seção 3.4).
- **Moodle de produção:** só com um Moodle falso. A trava de conta e os
  caracteres aceitos dependem da configuração do Moodle de produção.
- **E-mail de verdade:** desligado em todos os testes.
- **O VPS de verdade:** o `deploy/vps` foi ensaiado localmente; os limites do
  systemd e as medições do PDF precisam ser conferidos lá.
- **A cópia anonimizada com o banco da produção:** o anonimizador foi
  reprovado por três verificações independentes, cada vez por um caminho
  diferente (a última, na revisão de segurança desta versão: a agenda do RH,
  as turmas, o calendário, a criação da conta, os números internos iguais
  aos da produção e o rastro dos atestados devolviam as datas verdadeiras de
  vacinas, afastamentos e férias). Em 10/12/2026 ele foi **redesenhado**: o
  histórico de cada pessoa sai inteiro, a ficha ganha datas sorteadas de
  novo e número interno novo, e toda coluna de data tem uma classe. O teste
  automático faz o papel do atacante com um histórico fictício de três anos
  e não recupera nada pelos caminhos conhecidos (contra o script anterior,
  recupera). Uma **quarta verificação independente**, no mesmo dia, ainda
  refez as férias e o atestado de um técnico pelos chamados que ele atendeu
  (a conta tem o número da produção e a especialidade fica; os chamados
  ficavam com a conta, o dia e a hora), e o mesmo valia para as limpezas, o
  histórico dos documentos e as conversas diretas do chat. No fechamento
  desta versão, a pessoa saiu do trabalho: a conta de quem fez o trabalho
  vira vazia em todo registro de trabalho, o dia do trabalho fica só com o
  mês (também no número do chamado) e as conversas diretas saem; o teste de
  atacante ganhou esse caminho (antes da correção acha as 6 ausências
  fictícias; depois, nenhuma). **Essa correção ainda não teve verificação
  independente** e só foi conferida com dados fictícios. Até lá, **não use a
  cópia anonimizada com os testadores** (DP-44,
  [guia, §4.1](ambiente-de-testes.md#41-quando-faz-sentido)).

  A cópia anonimizada **não está aprovada**: fica marcada "não usar com os
  testadores" pelo motivo acima.

### 6.5 Defeitos conhecidos que não são desta versão

O leitor da Intranet vê os rascunhos; layout sem fonte padrão faz documento
novo nascer em 8pt. ("Técnicos Ativos" sempre 0, que estava aqui, foi
corrigido no ensaio do roteiro, seção 2.15.)
Detalhes em [`ambiente-de-testes.md`, §13](ambiente-de-testes.md#13-defeitos-conhecidos-não-são-desta-versão).

---

## 7. Decisões tomadas por padrão (precisam do aval de quem usa)

Onde havia mais de um caminho razoável, foi implementado o mais conservador,
configurável quando deu. Cada decisão tem um código (DP-nn), quem deve
confirmar e onde está o detalhe. Os testadores conferem na tela e respondem
"confirmo" ou "prefiro a alternativa" (o
[índice do roteiro](roteiro-de-testes/README.md#decisões-para-confirmar-durante-o-teste)
diz em que caso cada uma aparece).

**CCIH e SESMT (vacinação)** — detalhe em
[vacinação, §5](correcoes-vacinacao-producao.md#5-decisões-tomadas-por-padrão-para-o-dono-confirmar-com-a-ccih-e-o-sesmt)

| Código | O sistema faz assim | Alternativa |
|---|---|---|
| DP-01 | **V7:** um anti-HBs reagente **em qualquer momento** deixa a hepatite B "Em dia", mesmo feito antes da última dose (como antes; é também como se registra a imunidade natural) | Aceitar o reagente só depois do fim do esquema, quando há doses |
| DP-02 | **V7:** anti-HBs obrigatório na hepatite B, colhido a partir de 30 dias depois da última dose | Desligar no catálogo |
| DP-03 | **V10:** intervalos mínimos em meses do PNI (hepatite B 30/60/120 dias, HPV 30/90/150), com tolerância de 4 dias; a próxima dose respeita também o mínimo desde a 1ª | As semanas do CDC (uma edição do catálogo) |
| DP-04 | **V14:** "não respondedor" = anti-HBs não reagente depois de 2 esquemas completos | Outro critério |
| DP-05 | **V8:** a ficha recusa sorologia em vacina sem "Sorologia associada" | Aceitar e só não contar |
| DP-06 | **V13:** "Esquema anterior completo" é um registro próprio, um por vacina | — |
| DP-07 | **D2:** as validades já gravadas não são recalculadas (o recálculo é opcional) | Recalcular todas |

**CCIH (Busca Fonada)** — detalhe em
[enfermagem, §5](correcoes-enfermagem-producao.md#5-decisões-tomadas-por-padrão-confirmar-com-a-ccih)

| Código | O sistema faz assim | Alternativa |
|---|---|---|
| DP-08 | **C9:** as 7 respostas do questionário de 30 dias são obrigatórias | `enf.questionario_exige_todas = 0` aceita resposta parcial |
| DP-09 | **C11:** óbito, recusa e duplicado encerram a vigilância, também num retorno de 60/90 dias; "número incorreto" não encerra; o duplicado conta nos indicadores até ser excluído | Mudar a lista em `enf.resultados_encerram` |
| DP-10 | **C10:** o marco é a data da cirurgia + 30, 60 ou 90 dias (e não + 29); um segundo questionário substitui o primeiro | — |
| DP-11 | **C12:** a data da cirurgia vai até o fim do ano que vem; contato, tentativa, retorno e diagnóstico ficam entre a cirurgia e hoje | — |
| DP-12 | **C6:** sinais no retorno de 60/90 dias dão alerta também em cirurgia sem prótese | Só com prótese |
| DP-13 | **C14 e o prazo de 30 ou 90 dias:** não mudaram | Conferir na nota técnica vigente da ANVISA |

**RH** — detalhe em [datas, §4](correcoes-datas-producao.md#4-decisões-tomadas-por-padrão-para-o-dono-confirmar),
[datas, §7.5](correcoes-datas-producao.md#75-decisões-tomadas-por-padrão-para-o-dono-confirmar)
e [login, §5.1](correcoes-login-producao.md#51-o-que-o-reenvio-faz-e-quem-fica-de-fora)

| Código | O sistema faz assim | Alternativa |
|---|---|---|
| DP-14 | **Data forjada no RH:** uma data inválida enviada sem passar pelo navegador, num campo **opcional** da edição, é gravada vazia, sem aviso (no uso normal, o navegador bloqueia antes) | Recusar com mensagem (mexe em 14 telas) |
| DP-15 | **Correção em lote das férias:** só mexe no período que o portal calculou (pelo texto da solicitação); na dúvida, não mexe | — |
| DP-16 | **Departamentos:** maiúsculas e minúsculas contam como o mesmo nome ("Enfermagem" e "ENFERMAGEM" não podem coexistir), como o banco já exigia | — |
| DP-17 | **Reenvio, quem executa:** se a conta de quem executa está na lista, a sessão dele continua e o sistema pede a senha nova dele na hora | — |
| DP-18 | **Reenvio, escopo padrão:** só entra quem não tem a senha no formato atual (custo 12) | Usar "todas as contas" (reenvio geral) |
| DP-19 | **Reenvio, senhas `$2a$12$` e `$2b$12$`** (contas migradas de outros sistemas, mesmo algoritmo e custo): contam como custo 12 e **ficam fora** do escopo padrão (entram só com "todas as contas") | Incluí-las no escopo padrão |
| DP-20 | **Reenvio, permissões amplas:** quem não é administrador global entra como qualquer funcionário, mesmo com permissões amplas num módulo (operadores do RH, da CCIH...): até trocar, a senha dele também é a data de nascimento | Tirá-los do reenvio e tratar à mão |
| DP-21 | **Reenvio, sempre de fora:** administradores globais, desligados, afastados, login diferente do CPF e nascimento inválido; tratados à mão | — |

**Manutenção**

| Código | O sistema faz assim | Alternativa |
|---|---|---|
| DP-22 | **D11:** a faixa de 1900 a 2100 vale para todas as datas da manutenção | Faixas por campo |
| DP-23 | **Estoque:** peça já usada em OS não pode ser excluída; para tirá-la de uso, mudar a situação para Inativo | — |

**Qualidade / Documentos e Planejamento** — detalhe em
[fórmulas, §6](correcoes-formulas-planejamento-producao.md#6-o-que-foi-decidido-por-padrão-para-o-dono-confirmar)

| Código | O sistema faz assim | Alternativa |
|---|---|---|
| DP-24 | **Validade de documento com ano de 1 a 1899** (ano digitado com 2 dígitos) continua aceita; só o ano 0 passou a ser recusado | Recusar como no RH (só ano de 4 dígitos a partir de 1900) |
| DP-25 | **Fórmulas:** meta, tolerância e referência externa ainda leem "1.000" como 1 | Recusar também nesses campos |
| DP-26 | **P3:** ação cancelada sai da conta do progresso; com alguma ação no plano, o progresso continua sendo a média só das ações | — |
| DP-27 | **Capa (R68):** o texto da capa fica entre o cabeçalho e o rodapé (+ 4 mm, como as outras folhas); o que não couber fica cortado no pé; num layout de capa "degenerado" (menos de 4 cm de folha livre), a capa fica como antes, com o texto por baixo do cabeçalho | — |
| DP-28 | **Faixa acima de ¼ da página:** a correção vale só quando sobram ao texto pelo menos 4 cm por folha; abaixo disso, o papel fica como antes | — |
| DP-29 | **Documento antigo (R31):** pode ganhar uma versão a mais na primeira vez que for aberto e salvo sem mexer (uma vez só); as versões repetidas antigas ficam no histórico | Limpar o histórico (não recomendado) |
| DP-30 | **Dashboard de Documentos:** sem a permissão, os cartões Indicadores e Ações abertas mostram os números sem link | Esconder os cartões |
| DP-31 | **Intranet, leitor:** quem só lê vê e abre os rascunhos (comportamento de sempre, não desta versão) | Mostrar ao leitor só os publicados (decisão do dono) |

**TI**

| Código | O sistema faz assim | Alternativa |
|---|---|---|
| DP-32 | **Login:** `extended_username_chars` desligado, como o padrão do Moodle (confirmar no Moodle de produção); o portal não recusa conta do Moodle com usuário de 11 dígitos (a proteção ficou no RH); sob tentativas simultâneas, a trava pode bloquear um pouco antes, nunca depois | — |
| DP-33 | **L8:** teto de 100 falhas por IP em 15 min no começo, para medir; calibrar depois com o bloco 5 | Outro valor desde o início |
| DP-34 | **Permissões:** a ficha muda só o que foi mexido; promover vale na hora; o código iguala maiúsculas e espaço no fim, mas **não acento** (uma linha acentuada gravada por SQL fica sem efeito; o script de revisão a aponta) | — |
| DP-35 | **Aparência:** o filtro do CSS roda também ao servir, então um CSS legítimo com barra invertida (`.md\:flex`) muda no dia da publicação | — |
| DP-36 | **Atributo com variável (D24):** o atributo do papel timbrado que não passa no filtro depois da troca sai inteiro (o link fica sem destino), sem mensagem na tela | Mostrar aviso |
| DP-37 | **Sem CSP no papel do PHP:** não acrescentada nesta versão (o papel tem script próprio); as correções D24 e D25 fecham os caminhos achados | Acrescentar CSP numa próxima rodada |
| DP-38 | **Gabarito da caracterização:** continua o gerado no PHP 8.3. Desde 10/12/2026 o 8.3 e o 8.4 dão a mesma saída em todos os casos; no 8.4 o `verificar.php` só acusa o cabeçalho de versão e diz isso no resumo, saindo com código 1 (seção 6.1) | Regenerar no PHP 8.4 (só o cabeçalho muda) |

| DP-45 | **Filtro rápido do sanitizador do editor (PHP 8.4):** `select` e `math` saem antes do parser e `<image` vira `<img`, no PHP e no app novo; para HTML com essas tags (o editor não gera), o texto de um `select` ou `math` sem fechamento passa a aparecer como texto e a `image` dentro de tabela vira imagem antes da tabela ([PHP 8.4, item 4](correcoes-php84.md#4-sanitizador-php-84-e-o-porte)) | Aceitar a diferença entre o PHP 8.4 e o app novo nesses casos |
| DP-46 | **Arredondamento das bordas (PHP 8.4):** `round(round($x, 9))`; na produção, que roda o 8.4, as bordas como 40,5% e 57,5% voltam a arredondar **para cima** (41%, 58%), como no 8.3 e na conta à mão ([PHP 8.4, item 2](correcoes-php84.md#2-round-no-php-84)) | Imitar o 8.4 (40%) e registrar 6 exceções no gabarito |

DP-36, DP-37, DP-38, DP-45 e DP-46 são técnicas: quem confirma é o **dono,
com quem desenvolve**; a TI do hospital só toma conhecimento (o
[índice do roteiro](roteiro-de-testes/README.md#decisões-para-confirmar-durante-o-teste)
as explica em linguagem simples). Foi a correção da revisão (10/12/2026) que
passou DP-36, DP-37 e DP-38 da TI para o dono, com quem desenvolve: são
escolhas de código que a TI do hospital não tem como avaliar.

**Ambiente de testes (da correção da revisão e do fechamento, 10/12/2026)**

| Código | O sistema faz assim | Alternativa |
|---|---|---|
| DP-47 | **CPFs da cópia anonimizada:** saem do número interno novo a partir de 000.000.1XX (100 + o número), fora do padrão 000.000.0XX dos dados fictícios semeados, que só tem 99 números ([guia, §4.3](ambiente-de-testes.md#43-passo-a-passo)). Não afeta os testes: a opção B está marcada "não usar" (DP-44) | Outro padrão de CPF fictício (por exemplo, 999.XXX.XXX-XX) |
| DP-48 | **Restrição de rede obrigatória no VPS de testes:** como todas as contas (até o `admin`) usam a senha conhecida `Teste@2026`, o portal de testes só abre de dentro da rede do hospital (por IP) ou com uma senha básica na frente, num arquivo de `/etc/unificar/nginx-acesso.d/` que o provisionamento nunca regrava ([guia, §5, item 6](ambiente-de-testes.md#5-publicar-num-vps-de-testes)) | Sortear senhas diferentes por conta no VPS de testes (os roteiros e os testadores precisariam de uma lista de senhas) |
| DP-49 | **Imagens públicas de `/uploads` fora da restrição:** emojis, avatares e fotos públicas continuam abertos a quem souber o endereço exato, também no VPS de testes (no banco fictício não são de ninguém), como na produção | Pôr essas imagens também atrás da restrição (no VPS de testes, mexe no modelo do Nginx) |

**Do dono**

| Código | Decisão | Situação |
|---|---|---|
| DP-39 | **Cópia anonimizada da produção** para testes: aceitar ou não os riscos que sobram ([guia, §4.6](ambiente-de-testes.md#46-riscos-que-sobram-o-dono-precisa-aceitar)): o papel de cada conta, o mês de cada trabalho, as datas planejadas calculadas de uma execução e o texto livre institucional ficam; a cópia continua sendo tratada como dado pessoal | Por padrão, **não**: o ambiente usa só dados fictícios. Mesmo com o aceite, só depois da verificação independente do redesenho (DP-44) |
| DP-44 | **Opção B nesta versão:** o anonimizador foi reprovado três vezes e redesenhado em 10/12/2026 (o histórico das pessoas sai inteiro); uma quarta verificação refez as ausências de quem trabalha pelos chamados e limpezas, e o script foi corrigido de novo no fechamento (a conta sai de todo registro de trabalho e o dia do trabalho fica só com o mês; [guia, §4.1](ambiente-de-testes.md#41-quando-faz-sentido)); a correção passou no teste automático de atacante, mas não teve verificação independente | Por padrão, a opção B fica no código e no guia marcada **"não usar com os testadores até nova verificação independente"**; a opção A é a recomendada. Alternativa: retirar a opção B desta versão (o script e a §4 do guia saem) |

**Do ensaio do roteiro (10/12/2026)**

| Código | O sistema faz assim | Alternativa |
|---|---|---|
| DP-40 | **Planejamento:** uma ação que teve subitens fica com o progresso da média deles; se os subitens forem excluídos, ela não volta ao número que tinha antes (como na produção). Quem quiser o número antigo edita a ação (PLAN-07) | A ação "lembrar" o próprio progresso e voltar a ele quando não tiver mais subitens (exige guardar os dois números) |
| DP-41 | **Notas do Meu espaço:** continuam texto simples (agora com as quebras de linha); não há negrito nem lista com marcadores (MEU-09) | Pôr o editor de texto (o mesmo da Intranet) nas notas |
| DP-42 | **Saudação da página inicial:** `{nome}` continua sendo o nome completo e `{primeiro_nome}` o primeiro nome, como na produção; só a ajuda mudou (ADM-16) | `{nome}` passar a ser o primeiro nome (muda a tela de quem já usa `{nome}`) |
| DP-43 | **Permissões de um administrador global:** a ficha mostra e muda as permissões que valem sem o papel (para um administrador sem grupo nem permissão individual, as caixas vêm desmarcadas, menos as do Meu espaço, que todo usuário tem) (ADM-13) | Esconder a matriz enquanto ele for administrador |

Fora da lista: o resíduo do L10 já foi decidido pelo dono em 09/12/2026
(reenvio da senha padrão, seção 4).

---

## 8. Como voltar atrás

**Antes de publicar:** backup do banco e dos arquivos. No VPS, o próprio
`unificar-publicar` faz o backup do banco com o código ainda velho; o backup
diário também serve
([`deploy/vps/README.md`, §13](../deploy/vps/README.md#13-backup-e-restauração)).
Na hospedagem atual, Administração > Backup, ou `php scripts/backup.php`.

**Voltar o código:** no VPS, `unificar-publicar --ref <commit publicado
antes>` (README §11; o histórico fica em `unificar-publicacoes.log`, e um
commit sem `deploy/vps`, como o `c9c8ac2`, usa o filtro já instalado). Na
hospedagem, publicar de novo os arquivos do commit anterior (sem `tests/`,
`webapp/`, `deploy/` e `install.php`, seção 3.5). O app novo se desliga com `WEBAPP_PUBLICAR=0` e
`provisionar.sh --somente webapp` (README §20).

**O que fica no banco depois de voltar o código** (o código antigo convive
com isso, sem erro):

| O quê | Efeito com o código antigo |
|---|---|
| Migração 022 (colunas novas no catálogo de vacinas e o tipo `esquema_previo`) | Não precisa ser desfeita: o código antigo não lê as colunas novas. Os registros "Esquema anterior completo" gravados depois da publicação são ignorados (a vacina volta a "incompleta") e o histórico antigo os mostraria como "Dispensa": se for voltar, confira e exclua esses registros antes ([vacinação, §6](correcoes-vacinacao-producao.md#6-como-desfazer)) |
| Senhas regravadas no formato atual (L10) e **senhas do reenvio** | Continuam valendo: o código antigo lê o formato atual. O reenvio **não tem volta** pelo código: quem não trocou ainda entra com a data de nascimento. Só a restauração do backup desfaz, e ela desfaz também tudo o que foi gravado depois |
| Datas, documentos e versões gravados depois da publicação | Continuam válidos para o código antigo |
| Correções em lote aplicadas com `COMMIT` (estouros de mês) e com `--aplicar` (fórmulas, planejamento e, de 23/12/2026, os vínculos da Manutenção e os SVG da Aparência) | Não têm volta automática: a volta é o backup tirado antes (os SVG originais ficam também em `storage/aparencia-svg-u8/`) |
| Chaves novas do `config.php` e do `webapp.env` | Ignoradas pelo código antigo |
| Permissões salvas pela ficha nova | São salvamentos normais; com o código antigo, a ficha volta a revogar o Meu espaço em silêncio (PM1) |
| Documentos e comunicados salvos pelo editor novo | Abrem normalmente no editor antigo (é o mesmo HTML do Quill); com o código antigo, abrir e salvar sem mexer volta a criar versão (R31) |
| Estoque da manutenção | Nada fica no banco, mas com o código antigo excluir uma peça já usada em OS volta a apagar as movimentações dela antes de falhar: evite excluir peças enquanto o código antigo estiver no ar |

**Restaurar o banco** (só se a volta do código não bastar): Administração >
Backup ou `scripts/restore.php` (com `--inspect` antes); no VPS, o restic
([README, §13](../deploy/vps/README.md#13-backup-e-restauração)). Cada área
tem a sua seção "Como desfazer" nos `correcoes-*-producao.md`.

---

## 9. De onde vem cada mudança (commits)

| Commits | O quê | Muda para quem usa? |
|---|---|---|
| `57182ee`..`d71dfe3` | F0 da reescrita: `deploy/vps`, testes de caracterização, fundação do app novo | Não |
| `493968a`..`21e2be9`, `db51d06`..`aa98530` | Piloto da Intranet no app novo, duas rodadas de revisão e fechamento | Só se o app novo for publicado |
| `1d269ab` | Análise dos comportamentos do legado | Não (documento) |
| `2927dac`..`0ca3aeb` | Correções no PHP (os 52 itens e os layouts) | Sim |
| `b68c2dd` | Reenvio da senha padrão e estouros de mês | Sim |
| `76f042a` em diante | Versão para testes: capa e impressão (R68, pdf-04, pdf-05, D24, D25), editor (R31, cursor parado, D22, barra), ambiente de testes, roteiro e as correções da navegação por perfil | Sim |
| `28efef8`, `8ead304` e seguintes | Ensaio do roteiro: barra do portal, chat que não enviava mensagens e os demais achados da seção 2.15; roteiro corrigido | Sim |
| `c120b18`..`06dfb12` | Anonimizador redesenhado, revisão de segurança, de produção e dos testadores e as correções delas (semeador, canal de denúncias, reenvio, restrição de rede do VPS de testes, roteiro revisado) | Sim (canal de denúncias, seção 2.3) |
| fechamento (depois de `06dfb12`) | A pessoa sai do trabalho na cópia anonimizada (4ª verificação), documentos do canal de denúncias, decisões DP-45 a DP-49, teste dos links de todos os documentos | Não (só o ambiente de testes e os documentos) |
| correções urgentes de 23/12/2026 (branch `urgente/u6-u8`) | U6 (avisos de vencimento de Documentos, da Manutenção e do RH), U7 (edição na Manutenção), U8 (SVG da Aparência) | Sim (seções 2.2, 2.3, 2.7 e 2.11) |
