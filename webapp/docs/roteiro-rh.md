# Roteiro de testes — RH (partes a e b) no app novo

Versão de 24/12/2026, para o app novo (migração total). É o roteiro de
[`docs/roteiro-de-testes/rh.md`](../../docs/roteiro-de-testes/rh.md) reescrito
para as telas do app, **com os mesmos códigos**, para comparar caso a caso com
o que os testadores já fizeram no portal atual
([plano, §7.3](migracao-total.md#73-roteiro-dos-testadores-no-app-novo-módulo-a-módulo)).
Esta é a **parte (a)** do RH: funcionários (lista, cadastro, ficha com as abas,
impressão), treinamentos (catálogo), acesso dos funcionários ao portal
(criar, redefinir, reenviar a senha padrão) e as configurações do módulo
(departamentos, cargos, acessos). A **parte (b)** (vacinas, vencimentos,
férias, escalas e agenda) está na
[seção própria](#parte-b-vacinas-vencimentos-férias-escalas-e-agenda), no fim.
Comunicados, pesquisas, recrutamento, denúncias, onboarding e aniversariantes
são da parte (c), com roteiro próprio em
[`roteiro-rh-parte-c.md`](roteiro-rh-parte-c.md); a Minha Área, as
solicitações e o painel ficaram para a parte (d) (a divisão está em
[`porte-rh.md`, §12](porte-rh.md#12-encaixe-das-partes-b-e-c)). A execução no
ambiente de testes está em
[`porte-rh.md`, §17.3](porte-rh.md#173-roteiro-dos-testadores-no-ambiente-de-testes).

Para a equipe do RH, a CCIH e a TI. Não é preciso saber programar.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes (o app
  novo fica em `/app`). A senha de teste é `Teste@2026` e só existe no
  ambiente de testes.
- **Dados fictícios:** use só os nomes, CPFs (padrão `000.000.0XX-XX`) e
  e-mails (`@example.com`) deste roteiro. Nada de dado real de funcionário,
  atestado ou documento.
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata, a tela e o horário). Informe o ID do caso ao relatar.
- **◆ Diferente do portal atual:** casos em que o app novo faz diferente de
  propósito (segurança, LGPD ou decisão do dono). O quadro diz como era e como
  é agora.
- **Casos que mudam dados:** faça na ordem do roteiro (o RH-06 edita a Laura
  do RH-05, o RH-11 redefine as senhas criadas no RH-08 e no RH-09, o RH-12
  cadastra o Mário); para repetir do zero, peça à TI para **zerar o
  ambiente**.
- **O que vale para todas as telas do módulo** (◆):
  - **a senha inicial nunca aparece na tela.** No portal atual, o cadastro e
    o "Criar acesso padrão" mostravam a data de nascimento como senha; no app,
    a mensagem diz só a regra ("a senha inicial é a data de nascimento
    (ddmmaaaa)");
  - o **CPF sai mascarado na lista** de funcionários (`000.***.***-00`); na
    ficha e no formulário ele continua inteiro;
  - o **CID** e o médico do atestado só aparecem para quem tem a permissão de
    ver atestados, também na impressão;
  - quando o sistema recusa um formulário, o que foi digitado **continua** na
    tela; uma falha no envio do arquivo vira mensagem de erro (antes o
    cadastro seguia sem o arquivo);
  - os filtros da lista ficam no endereço da página: **Voltar** do navegador
    desfaz o último filtro.
- **Endereços antigos:** os links das notificações e os favoritos continuam
  no formato do portal atual (`index.php?m=rh&...`). Depois da troca, o
  próprio sistema leva cada um à tela nova; até lá, eles abrem o portal atual.

### Contas usadas neste roteiro

| Login              | Perfil              | O que vê no RH (parte a)                                                              |
| ------------------ | ------------------- | ------------------------------------------------------------------------------------- |
| `teste.rh`         | RH                  | Funcionários, Treinamentos e Configurações do módulo (departamentos, cargos, acessos) |
| `teste.ccih`       | CCIH / SESMT        | Funcionários, só para consulta; Vacinas (parte b)                                     |
| `teste.enfermagem` | Enfermagem          | Nada da parte (a); Escalas e Agenda só para consulta (parte b)                        |
| `000.000.002-72`   | Funcionário (Bruno) | Nada do RH administrativo                                                             |
| `admin`            | Administrador       | Tudo, inclusive a Administração › Usuários e a Auditoria                              |

---

## Perfil RH: funcionários

### RH-03 · Funcionários: busca e filtros

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. No Início, clique no cartão **RH**; no menu do RH, clique em **Funcionários**.
2. Em **Buscar**, digite `Fábio` e clique em **Filtrar**. Clique em **Limpar**.
3. Em **Buscar**, digite `000.000.006` e filtre.
4. Em **Status**, escolha **Afastado** e filtre; depois **Desligado**.
5. Em **Departamento**, escolha **Enfermagem** e filtre.
6. (Celular) Abra a lista no celular.

**Resultado esperado:** "10 funcionário(s) encontrado(s)", com as colunas
Funcionário, CPF, Departamento, Cargo, Admissão, Status e Ações. Passos 2 e
3: só o Fábio Teste Nunes. Passo 4: Afastado traz o Hugo Ficção Martins;
Desligado traz a Íris Simulada Barros. Passo 5: Ana, Carla, Elisa, Hugo e
João. Passo 6: a lista cabe na largura, sem rolar de lado.

> **◆ Diferente do portal atual** — **Antes:** a coluna CPF mostrava o
> número inteiro. **Agora:** só os três primeiros e os dois últimos dígitos
> (`000.***.***-` e o final); a busca continua aceitando o CPF com ou sem
> pontos e traço.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-04 · Ficha funcional e impressão

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. Em **Funcionários**, clique em **Fábio Teste Nunes** (o olho de "Ver").
2. Passe pelas abas **Dados**, **Salário**, **Documentos**, **Treinamentos**,
   **EPIs**, **Vencimentos**, **Atestados**, **Pontuação**, **Elogios** e
   **Histórico**.
3. Clique em **Imprimir / PDF** e, na aba que abrir, em **Imprimir / Salvar
   como PDF**. Salve como PDF.

**Resultado esperado:** a **Ficha Funcional** mostra nome, cargo, a situação
**Ativo**, as **Ações Rápidas** e o quadro **Acesso ao sistema** com "Sem
acesso" e o botão **Criar acesso padrão**. Todas as abas abrem (a aba
**Vacinas** entra com a parte b). A folha de impressão tem "Ficha Funcional —
emitida em ...", **Dados Pessoais** e **Dados Contratuais**, sem cortar texto
na margem. No celular, a ficha cabe na largura.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-05 · Cadastrar funcionário (o acesso é criado junto) ◆

**Pré-condição:** logado como `teste.rh`. Use **só** estes dados fictícios.

**Passos**

1. Em **Funcionários**, clique em **Novo Funcionário**.
2. Em **CPF**, digite `000.000.011-00` (CPF inválido de propósito) e preencha
   o resto como no passo 3. Clique em **Cadastrar**.
3. Corrija o **CPF** para `000.000.011-63`. Preencha: **Nome Completo**
   `Laura Teste Roteiro`; **Data de Nascimento** `15/05/1990`; **Sexo**
   Feminino; **Departamento** Enfermagem; **Cargo** Técnico(a) de
   enfermagem; **Data de Admissão** a data de hoje; **Status** Ativo; **Último
   exame realizado** a data de hoje; **Próximo exame** daqui a um ano. Clique
   em **Cadastrar**.
4. Saia e entre com `000.000.011-63` e a senha `15051990`.

**Resultado esperado:** passo 2, a mensagem "CPF inválido.", nada é gravado e
o que foi digitado continua no formulário. Passo 3, abre a ficha com
"Funcionário cadastrado com sucesso." e "Acesso criado: login 000.000.011-63;
a senha inicial é a data de nascimento (ddmmaaaa), com troca obrigatória no
primeiro acesso.". Passo 4, abre a troca obrigatória de senha (**Alterar
senha**).

> **◆ Diferente do portal atual** — **Antes:** a mensagem mostrava a senha
> ("senha inicial: 15051990"). **Agora:** só a regra; a senha nunca aparece na
> tela (decisão do dono).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-06 · Datas do RH: ano com 2 dígitos e antes de 1900

**Pré-condição:** logado como `teste.rh`, em Chrome ou Edge.

**Passos**

1. Abra a ficha da **Laura Teste Roteiro** (do RH-05) e clique em **Editar**.
2. Em **Data de Admissão**, digite o dia e o mês e, no ano, só `27`. Clique
   em **Atualizar**.
3. Em **Data de Nascimento**, digite `01/01/1899` e clique em **Atualizar**.
4. Corrija as duas datas para valores certos e clique em **Atualizar**.

**Resultado esperado:** nos passos 2 e 3 o navegador não deixa enviar e avisa
que o valor deve ser **01/01/1900 ou posterior**. Nada é gravado com ano 27 ou 1899. O passo 4 salva com "Funcionário atualizado com sucesso.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-07 · Editar funcionário

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. Abra a ficha do **João Protótipo Dias** e clique em **Editar**.
2. Mude o **Telefone** para `(00) 90000-0110` e clique em **Atualizar**.

**Resultado esperado:** "Funcionário atualizado com sucesso." e o telefone novo
na aba **Dados**. A aba **Histórico** registra a mudança (o nome do campo
alterado, sem o valor antigo nem o novo).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Perfil RH: acesso ao portal e senha padrão

### RH-08 · Criar acesso padrão pela ficha ◆

**Pré-condição:** logado como `teste.rh`. O João (000.000.010-82, nascido em
25/01/1987) não tem acesso.

**Passos**

1. Abra a ficha do **João Protótipo Dias**.
2. No quadro **Acesso ao sistema**, leia o texto e clique em **Criar acesso
   padrão**.
3. Em outro navegador, entre com `000.000.010-82` e `25011987`.

**Resultado esperado:** antes do clique, o quadro diz "Login 000.000.010-82
(CPF) · senha inicial: data de nascimento (ddmmaaaa; sem data válida, o CPF
só com números), com troca obrigatória no primeiro acesso.". Depois, "Acesso criado: login 000.000.010-82; a senha
inicial é a data de nascimento (ddmmaaaa), com troca obrigatória no primeiro
acesso." e o quadro passa a mostrar **Senha** "Troca obrigatória no próximo
login", **Perfil** "Funcionário (portal)" e o botão **Redefinir senha
padrão**. O botão **Usuário na administração central** **não** aparece para
o RH. O passo 3 abre a troca obrigatória.

> **◆ Diferente do portal atual** — **Antes:** o quadro e a mensagem mostravam
> a data de nascimento como senha. **Agora:** só a regra.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-09 · Aba Acessos dos funcionários

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. No menu do RH, clique em **Configurações do módulo** e na aba **Acessos
   dos funcionários**.
2. Leia a coluna **Situação** de cada funcionário.
3. Na linha da **Elisa Amostra Rocha**, clique em **Criar acesso**.

**Resultado esperado:** a tabela mostra Funcionário, Departamento, Login
(CPF), Situação, Último acesso e Ações. Situações: "Senha padrão (troca
pendente)" para quem ainda não trocou (o João, do RH-08), "Ativo" para o
Bruno, "Sem acesso" para quem não tem conta. O botão **Criar acessos padrão
para todos sem login (N)** mostra quantos estão sem acesso. A Íris (desligada)
não aparece. O passo 3 mostra "Acesso criado: login 000.000.005-15; a senha
inicial é a data de nascimento (ddmmaaaa), com troca obrigatória no primeiro
acesso." e a situação da Elisa muda para "Senha padrão (troca pendente)".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-10 · Reenviar a senha padrão: prévia

**Pré-condição:** logado como `teste.rh`, na aba **Acessos dos funcionários**.

**Passos**

1. Clique em **Reenviar a senha padrão (CPF + nascimento)**.
2. Leia o aviso amarelo e a tabela **Ficam de fora, por motivo**.
3. Clique em **Todas as contas de funcionários ativos**.
4. Na tabela, clique em **ver nomes** de cada motivo.

**Resultado esperado:** como no portal atual (RH-10 do roteiro de lá): o aviso
explica a troca obrigatória, a queda das sessões e o bloqueio depois de 3
senhas erradas; no escopo **Senha no formato antigo ou sem senha
(recomendado)**, "Nenhuma conta para redefinir neste escopo." e o motivo
"Senha já gravada com custo 12, o do formato atual (entram só com "todas as
contas")"; em **todas as contas**, o aviso "Neste escopo, quem já trocou a
senha também volta para a data de nascimento. ...", os motivos **Contas
desativadas** (Íris) e **Funcionário afastado (redefinir na ficha quando
voltar)** (Hugo) e o campo "Para redefinir a senha de N conta(s), digite
REENVIAR:". Em nenhum lugar da prévia aparece CPF ou data de nascimento.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-11 · Reenviar a senha padrão: confirmar

**Pré-condição:** logado como `teste.rh`, na prévia **Todas as contas de
funcionários ativos** (RH-10). **Este caso volta para a data de nascimento a
senha de todas as contas ativas de funcionários.** Combine com os outros
testadores.

**Passos**

1. No campo de confirmação, digite `SIM` e clique em **Reenviar a senha
   padrão**.
2. Digite `REENVIAR` e clique em **Reenviar a senha padrão**.
3. Em outro navegador, entre com o Bruno: `000.000.002-72` e `10071990`. Na
   troca obrigatória, defina de novo `Teste@2026` (os casos RH-47 e
   seguintes entram com ela).
4. Entre com a Íris (`000.000.009-49` / `08081993`) e com o Hugo
   (`000.000.008-68`) usando a senha que ele tinha antes.

**Resultado esperado:** passo 1, "Confirmação incorreta: digite REENVIAR para
confirmar. Nenhuma senha foi alterada.". Passo 2, volta para a aba de acessos
com "Senha padrão reenviada: N conta(s) redefinida(s). ... Ficaram de fora: 2
(veja os motivos em "Reenviar a senha padrão")." e as situações viram "Senha
padrão (troca pendente)". Passo 3, abre a troca obrigatória e, depois de
salvar a nova senha, o Início. Passo 4, a Íris
continua "Credenciais inválidas." e o Hugo entra com a senha de antes (no ambiente, a dele já era a padrão, com troca pendente). Na
**Auditoria** (só o `admin`), aparecem `employee_access.reset` por conta e um
`employee_access.reset_bulk`.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-12 · Reenviar a senha padrão: a lista mudou desde a prévia

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. Abra a prévia **Todas as contas de funcionários ativos** e deixe a aba
   aberta.
2. Em **outra aba**, cadastre um funcionário novo fictício (como no RH-05):
   **Nome Completo** `Mário Teste Roteiro`, **CPF** `000.000.012-44`, **Data
   de Nascimento** `10/10/1990`, os outros campos obrigatórios com datas de
   hoje.
3. Volte à primeira aba, digite `REENVIAR` e confirme.

**Resultado esperado:** "A lista de contas mudou desde que a prévia foi aberta.
Confira as contagens de novo antes de confirmar. Nenhuma senha foi alterada.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-13 · Conta criada pelo Moodle com o CPF não é vinculada sozinha

**Pré-condição:** dois perfis: `admin` e `teste.rh`. O Diego (000.000.004-34)
não tem acesso.

**Passos**

1. Como `admin`, em **Administração** › **Usuários**, busque "Aluno Moodle",
   clique no lápis (**Editar**) da conta "Aluno Moodle (conta fictícia)",
   troque **Usuário \*** para `00000000434` e clique em **Salvar**.
2. Como `teste.rh`, abra a ficha do **Diego Modelo Costa** e clique em
   **Criar acesso padrão**.
3. Confira o quadro **Acesso ao sistema** do Diego.
4. (Desfazer) Como `admin`, volte o **Usuário \*** da conta para
   `aluno.moodle`.

**Resultado esperado:** o passo 2 mostra, em vermelho, "Já existe um usuário
com o CPF 000.000.004-34, criado pelo login do Moodle, e ele NÃO foi vinculado
ao funcionário: ..."; o passo 3 continua "Sem acesso".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Treinamentos

### RH-34 · Treinamentos (catálogo)

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. No menu do RH, clique em **Treinamentos**.
2. Em **Adicionar ao catalogo**, preencha **Titulo** `Treinamento de teste`,
   **Categoria** `Teste`, **Horas** `2`, **Validade (meses)** `6` e clique no
   botão **Adicionar** (+).

**Resultado esperado:** o **Catalogo de Treinamentos** lista "Higienização das
mãos" (12 meses) e "NR-32 — Segurança em serviços de saúde" (6 meses) e passa
a ter o treinamento novo, com "Treinamento adicionado ao catalogo.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Outros perfis e o que não deve acontecer

### RH-46 · CCIH: funcionários só para consulta

**Pré-condição:** logado como `teste.ccih`.

**Passos**

1. Abra o RH pelo cartão do Início.
2. Abra a ficha do Fábio.
3. Abra `/app/rh/funcionarios/novo` pela barra de endereço.

**Resultado esperado:** o menu do RH mostra **Funcionários** (as **Vacinas** e a
aba de vacinas das **Configurações do módulo** entram com a parte b). A lista
não tem **Novo Funcionário** nem **Exportar CSV**; a ficha não tem
**Editar** nem botões no quadro **Acesso ao sistema**. O passo 3 mostra "Você
não tem permissão para esta ação. Solicite ao administrador.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-47 · Não deve acontecer: funcionário abre telas do RH pelo endereço

**Pré-condição:** logado como Bruno.

**Passos**

1. Pela barra de endereço, abra `/app/rh/funcionarios`.
2. Repita com `/app/rh/treinamentos`, `/app/rh/funcionarios/1` (a ficha da
   Ana) e `/app/admin/rh/acessos`.

**Resultado esperado:** todas mostram que ele não tem permissão. Nenhum dado
de outro funcionário aparece.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-49 · Cartão RH para quem não tem o painel

**Pré-condição:** conta `teste.ccih`.

**Passos**

1. Entre como `teste.ccih` e clique no cartão **RH** do Início.

**Resultado esperado:** abre **Funcionários** (o primeiro item do menu do RH
desse perfil), sem "Acesso negado". O passo da enfermagem (abrir **Escalas de
Plantao**) entra com a parte b.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-52 · Documento enviado pela ficha só abre com login e permissão (novo)

**Pré-condição:** logado como `teste.rh`; um arquivo PDF fictício.

**Passos**

1. Na ficha do Fábio, clique em **Enviar Documento**, escolha um tipo,
   escreva o título `Documento de teste (roteiro)`, anexe o PDF e clique em
   **Enviar Documento**.
2. Na aba **Documentos**, abra o documento.
3. Copie o endereço do documento e abra-o numa janela anônima (sem login) e
   logado como `teste.enfermagem`.

**Resultado esperado:** passo 2, o PDF abre. Passo 3, sem login o sistema pede
para entrar (o arquivo não é entregue); como enfermagem, "sem permissão".

> **◆ Diferente do portal atual** — os arquivos do RH (documentos, atestados,
> currículos) ficam fora da pasta pública e só saem pelo app, para quem pode
> ver a ficha.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### RH-53 · A rotina do RH disparada à mão (novo, só a TI)

**Pré-condição:** acesso ao servidor do ambiente de testes.

**Passos**

1. Dispare a rotina do RH (`systemctl start unificar-tarefa@rh-rotina`, com o
   executor do Node) e leia a saída (`journalctl -u unificar-tarefa@rh-rotina`).

**Resultado esperado:** a saída traz só contagens (notificações apagadas,
marcas de vencimento zeradas, envios públicos apagados, arquivos órfãos
removidos e na dúvida); nenhum nome, CPF, e-mail ou nome de arquivo.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Parte (b): vacinas, vencimentos, férias, escalas e agenda

Versão de 25/12/2026. Os casos da parte (b) do roteiro do portal, com os
mesmos códigos, mais os casos novos RH-54 a RH-56. A execução no ambiente de
testes está em
[`porte-rh.md`, §32.3](porte-rh.md#323-roteiro-dos-testadores-no-ambiente-de-testes).
Os textos das mensagens e das linhas da ficha são os mesmos do portal atual
(já com as correções da vacinação); os quadros ◆ dizem só onde o app faz
diferente do portal.

- **Ordem:** faça os casos na ordem abaixo, num ambiente recém-zerado. O RH-16
  registra a sorologia do Fábio, o RH-20 a dose da Elisa que o RH-51 usa, o
  RH-28 cadastra o vencimento que o RH-56 avisa.
- **A ficha na aba Vacinas:** **Funcionários** › nome › aba **Vacinas**. O
  formulário de registro abre no botão **Registrar dose / dispensa / sorologia
  / esquema anterior**; cada vacina tem o botão **Histórico de** _vacina_.
- **Minha Área e Solicitações do RH** são da parte (d) (eram da parte c antes
  da divisão): o RH-29, o RH-30, o
  RH-42 e o RH-43 ficam com a tela das férias e a ficha, como dito em cada
  caso.

### Vacinas (perfil CCIH ou RH)

#### RH-14 · Painel de vacinas e filtros

**Pré-condição:** logado como `teste.ccih` (ou `teste.rh`).

**Passos**

1. No menu do RH, clique em **Vacinas**.
2. Confira os quadros de contagem.
3. Em **Status**, escolha **Esquema incompleto** e clique em **Filtrar**.
4. Volte o **Status** para **Todos**, clique em **Filtrar** e clique no nome
   **Diego Modelo Costa**.

**Resultado esperado:** a página **Vacinas dos funcionários** mostra
**Solicitações**, **Catálogo** e **Solicitar renovações**, os quadros
**Vencida**, **Vencendo**, **Esquema incompleto**, **Pendente**, **Em dia** e
**Não respondedor (suscetível)** e a tabela por funcionário; a Ana aparece
com "validar". O passo 3 traz Elisa e Fábio (o Diego não: está **Vencida**).
O passo 4 abre a ficha do Diego na aba **Vacinas**, com a influenza e a dT
**Vencida**.

> **◆ Diferente do roteiro do portal** — o roteiro do portal pede um botão
> **Limpar** que nem o portal nem o app têm; volta-se ao **Todos** do filtro.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-15 · Hepatite B com 3 doses sem anti-HBs: sorologia pendente

**Pré-condição:** `teste.ccih`. Fábio Teste Nunes: 3 doses de hepatite B, a
última há uns 15 dias, sem sorologia.

**Passos:** abra a ficha do **Fábio Teste Nunes**, aba **Vacinas**, e leia a
linha **Hepatite B**.

**Resultado esperado:** **3 / 3**, **Esquema incompleto**, "sorologia pendente
(colher a partir de dd/mm/aaaa)" com a data 30 dias depois da 3ª dose, e a
nota "Esquema completo: falta a sorologia pós-vacinal — Anti-HBs quantitativo
30–60 dias após a 3ª dose (até 6 meses).".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-16 · Anti-HBs não reagente e depois reagente

**Pré-condição:** `teste.ccih`, na ficha do Fábio (RH-15).

**Passos**

1. Registre: **Vacina** Hepatite B; **Tipo** Sorologia (exame); **Data** hoje;
   **Resultado** Não reagente. **Salvar**.
2. Leia a linha **Hepatite B**.
3. Registre outra sorologia de Hepatite B, **Resultado** Reagente (imune),
   data de hoje.

**Resultado esperado:** passo 1, "Registro de vacina salvo."; passo 2,
"Sorologia não reagente: refazer o esquema (3 doses) e repetir a sorologia ao
final.", uma próxima dose com data e **Esquema incompleto**; passo 3, **Em dia**
com "Sorologia dd/mm/aaaa: reagente (imune)".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-17 · Sorologia sem resultado escolhido

**Pré-condição:** `teste.ccih`, na ficha da Elisa.

**Passos:** registre **Vacina** Hepatite B, **Tipo** Sorologia (exame),
**Data** hoje, deixando **Resultado** em "— escolha —". **Salvar**.

**Resultado esperado:** o navegador pede o resultado (ou aparece "Informe o
resultado da sorologia."); depois de recarregar a página, o histórico da
hepatite B continua com os mesmos registros.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-18 · Sorologia em vacina sem sorologia associada

**Pré-condição:** `teste.ccih`, na ficha da **Ana Teste da Silva**.

**Passos:** registre **Vacina** Influenza (gripe), **Tipo** Sorologia
(exame), **Data** do mês passado, **Resultado** Reagente (imune).

**Resultado esperado:** "Esta vacina não tem sorologia associada no catálogo:
a sorologia não muda a situação dela. Registre como dose, ou peça a quem cuida
do catálogo para preencher "Sorologia associada"."; nada é gravado.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-19 · Data da 3ª dose da hepatite B pelo calendário

**Pré-condição:** `teste.ccih`. Elisa: 1ª dose há uns 70 dias e 2ª há uns 40.

**Passos:** abra a ficha da **Elisa Amostra Rocha**, aba **Vacinas**, e leia a
linha **Hepatite B**.

**Resultado esperado:** **2 / 3**, **Esquema incompleto**, "próxima dose:
dd/mm/aaaa" 180 dias depois da 1ª dose (não 30 dias depois da 2ª).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-20 · Dose aplicada antes do intervalo mínimo não conta

**Pré-condição:** `teste.ccih`, na ficha da Elisa (RH-19).

**Passos:** registre **Vacina** Hepatite B, **Tipo** Dose aplicada, **Data**
hoje, **Dose nº** vazio (automático); leia a linha e o histórico.

**Resultado esperado:** continua **2 / 3** e **Esquema incompleto**; a nota "1
dose(s) aplicada(s) antes do intervalo mínimo não conta(m) e precisa(m) ser
repetida(s)."; no histórico, a dose de hoje com "não conta: antes do
intervalo mínimo"; a próxima dose continua 180 dias depois da 1ª.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-21 · Dose registrada como 3ª sem as anteriores

**Pré-condição:** `teste.ccih`, na ficha do **Bruno Fictício Souza** (sem
hepatite B).

**Passos:** registre **Vacina** Hepatite B, **Tipo** Dose aplicada, **Data** de
6 meses atrás, **Dose nº** `3`; leia a linha.

**Resultado esperado:** **1 / 3**, **Esquema incompleto**, uma "próxima dose"
com data e a nota "Dose registrada como 3ª sem as anteriores: registre as
doses anteriores do comprovante (só doses comprovadas contam).".

> **No roteiro automático** (`e2e-ambiente/rh-parte-b.roteiro.ts`) este caso
> usa o Hugo, que também não tem hepatite B: o Bruno fica para o RH-27, que
> roda ali antes do RH-05 da parte (a).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-22 · dT: esquema anterior completo e reforço

**Pré-condição:** `teste.ccih`. Diego: dT com "Esquema anterior completo (sem
datas)" e um reforço de uns 11 anos atrás.

**Passos**

1. Na ficha do **Diego Modelo Costa**, aba **Vacinas**, leia a linha
   **Difteria e tétano (dT / dTpa)**.
2. Registre uma dose dessa vacina com a data de hoje.
3. Tente registrar de novo **Tipo** Esquema anterior completo (sem datas),
   com um texto em **Comprovação**.

**Resultado esperado:** passo 1, "esquema anterior + 1 dose(s)" e **Vencida**;
passo 2, **Em dia** ("esquema anterior + 2 dose(s)"), "válida até" 10 anos a
partir de hoje e a dose nova chamada de "Reforço" no histórico; passo 3, "Esta
vacina já tem o registro "Esquema anterior completo (sem datas)". Para trocar,
exclua o registro antigo.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-23 · Validade de dose aplicada em 29/02

**Pré-condição:** `teste.ccih`, na ficha do **Hugo Ficção Martins**.

**Passos:** registre **Vacina** Influenza (gripe), **Tipo** Dose aplicada,
**Data** `29/02/2024`.

**Resultado esperado:** "válida até 28/02/2025" e **Vencida**; nunca
01/03/2025.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-24 · Validar comprovante enviado pelo funcionário

**Pré-condição:** `teste.ccih`. A Ana enviou um comprovante de influenza, não
validado (semeado).

**Passos:** confira o "validar" da Ana no painel; na ficha dela, aba
**Vacinas**, abra o **Histórico de Influenza (gripe)** e clique em **Validar**.

**Resultado esperado:** antes, **Pendente** com "validar"; depois, "Comprovante
validado." e **Em dia**, válida por 1 ano a partir da data do comprovante.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-25 · Solicitar regularização ao funcionário

**Pré-condição:** `teste.rh`.

**Passos**

1. Na ficha do **Bruno Fictício Souza**, aba **Vacinas**, clique em
   **Solicitar regularização de tudo** e confirme.
2. No painel **Vacinas**, clique em **Solicitações**.

**Resultado esperado:** passo 1, "… solicitação(ões) enviada(s)."; passo 2, a
lista **Solicitações de vacina** mostra as do Bruno com status "Aguardando o
funcionário". (O passo da Minha Área do Bruno é da parte d.)

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-26 · Catálogo de vacinas: calendário por dose e sorologia obrigatória

**Pré-condição:** `teste.ccih`. **Não mude valores** do catálogo.

**Passos:** no painel **Vacinas**, clique em **Catálogo**; leia a linha
**Hepatite B**; clique em **Editar Hepatite B**, confira os campos e clique em
**Salvar** sem mudar nada.

**Resultado esperado:** "calendário (dias desde a 1ª): 0,30,180 · mínimo desde
a anterior: 0,30,60 · mínimo desde a 1ª: 0,30,120"; no formulário, os mesmos
valores, **Sorologia associada** preenchida e a sorologia obrigatória marcada;
ao salvar, "Vacina atualizada." com os mesmos valores. A linha **HPV
(nonavalente)** tem 0,60,180 · 0,30,90 · 0,30,150.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-27 · Não respondedor da hepatite B (opcional, longo)

**Pré-condição:** `teste.ccih`, na ficha da **Laura Teste Roteiro** (do RH-05),
sem hepatite B.

**Passos** — na Hepatite B, um por vez: doses em `01/01/2025`, `01/02/2025` e
`01/07/2025`; sorologia em `01/09/2025` Não reagente; doses em `01/10/2025`,
`01/11/2025` e `01/04/2026`; sorologia em `01/06/2026` Não reagente. Leia a
linha e depois o painel **Vacinas**.

**Resultado esperado:** **Não respondedor (suscetível)**, sem pedir dose, com
a nota "Não respondedor: sorologia não reagente depois de 2 esquemas
completos. Suscetível — não aplicar mais doses; em acidente com material
biológico, seguir a conduta pós-exposição."; no painel, o quadro **Não
respondedor (suscetível)** conta 1.

> **O painel só conta funcionários ativos** (como o portal): feito com um
> afastado, a linha da ficha muda mas o quadro não. No roteiro automático o
> caso usa o Bruno (ativo, sem hepatite B depois que o RH-21 passou para o
> Hugo).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-51 · Decisão: anti-HBs reagente antes do fim do esquema

**Pré-condição:** `teste.ccih`, na ficha da Elisa, depois do RH-19 e do RH-20.

**Passos:** registre uma sorologia de Hepatite B com data de hoje,
**Resultado** Reagente (imune); leia a linha.

**Resultado esperado:** "Registro de vacina salvo." e **Em dia** com
"Sorologia dd/mm/aaaa: reagente (imune)", com o esquema de 3 doses incompleto
(DP-01: escreva "confirmo" ou "prefiro a alternativa" na observação).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### Vencimentos, férias, escalas e agenda (perfil RH)

#### RH-28 · Vencimentos e evento na agenda

**Pré-condição:** `teste.rh`.

**Passos**

1. No menu, clique em **Vencimentos**; confira a lista e o filtro **Status**
   (Válido, Próximo do Vencimento, Vencido). Filtre por **Vencido**.
2. Clique em **Novo Vencimento**: **Funcionário** João Protótipo Dias,
   **Tipo** Treinamento, **Título** `Reciclagem de teste`, **Data de
   Vencimento** daqui a 10 dias. **Cadastrar**.
3. Abra **Agenda** (o mês do vencimento).

**Resultado esperado:** a página **Vencimentos e Obrigações** lista o
"Certificado de brigada" do Diego **Vencido**, o "ASO periódico" do João "Vence
em …" e a "Anuidade do conselho" da Carla (28/02/2027); o filtro **Vencido**
deixa só o certificado. O passo 2 mostra "Vencimento cadastrado com
sucesso."; o passo 3, "Vencimento: Reciclagem de teste" na data.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-29 · Férias: lista e o período aquisitivo de 29/02

**Pré-condição:** `teste.rh`.

**Passos**

1. No menu, clique em **Férias**; confira Gabriela (29/02/2028 a 14/03/2028,
   **Solicitada**), Ana (**Aprovada**) e João (29/02/2024 a 29/03/2024,
   **Concluída**).
2. Clique em **Editar as férias de Gabriela Demo Alves**.

**Resultado esperado:** passo 2, **Per. aquisitivo inicio** 28/02/2027 e
**Per. aquisitivo fim** 29/02/2028.

> **◆ Diferente do roteiro do portal** — o portal mostra o período aquisitivo
> na tela **Solicitações**, que no app chega com a parte (d); até lá, ele é
> conferido no formulário das férias.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-30 · Aprovar as férias pedidas pelo portal

**Pré-condição:** `teste.rh`.

**Passos:** em **Férias**, clique em **Aprovar as férias de Gabriela Demo
Alves**; abra a **Agenda** em fevereiro de 2028.

**Resultado esperado:** "Férias aprovada.", a linha passa a **Aprovada** e a
agenda mostra "Ferias: Gabriela Demo Alves" em 29/02/2028.

> **◆ Diferente do roteiro do portal** — no portal a aprovação é feita em
> **Solicitações** (parte d); a lista de **Férias** aprova as mesmas férias e
> grava o mesmo bloco na agenda.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-31 · Escalas de plantão

**Pré-condição:** `teste.rh`.

**Passos**

1. No menu, clique em **Escalas** e escolha **Departamento** Enfermagem.
2. Com **Próxima semana**, vá até a semana do último dia do mês.
3. Em **Adicionar escala**: **Funcionario** João Protótipo Dias, uma **Data**
   livre, **Inicio** 07:00, **Fim** 19:00, **Template** "12x36 Dia".
   **Adicionar escala**.

**Resultado esperado:** a semana lista Ana, Carla, Elisa e João em 12x36 Dia e
Noite, com plantões no último dia do mês; o plantão novo grava ("Escala
cadastrada."). Se a data cair num plantão do João, a tela recusa com
"Conflito: funcionario ja tem escala neste horario."; escolha outra.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-32 · Escala mensal e impressão

**Pré-condição:** `teste.rh`.

**Passos**

1. Em **Escalas** (Enfermagem), clique em **Escala mensal (lista de
   presença)**.
2. Em **Mês**, escolha o mês que vem e clique em **Ver**; volte com **Este
   mês**.
3. Em **Mês**, tente digitar um ano com 2 dígitos (`27`).
4. Clique em **Imprimir** e salve como PDF.

**Resultado esperado:** uma coluna por dia (até o 30 ou 31) e as colunas **P**
e **F**; o mês que vem também tem plantões; o campo não aceita o ano com 2
dígitos; o PDF sai com a escala.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-33 · Agenda do RH

**Pré-condição:** `teste.rh`.

**Passos**

1. No menu, clique em **Agenda** e clique no evento "Integração de novos
   colaboradores".
2. Feche a janela (Esc) e clique em **Novo Compromisso**:
   **Título** `Reunião de teste`, um **Tipo**, **Data** amanhã, **Hora
   Início** 14:00, **Hora Fim** 15:00. **Cadastrar**.
3. No celular, abra Agenda, Vencimentos, Férias e Vacinas.

**Resultado esperado:** a janela traz o título e a descrição do evento;
"Compromisso cadastrado com sucesso." e a reunião aparece amanhã. No celular,
as telas cabem na largura, sem rolagem lateral.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### Outros perfis e casos novos da parte (b)

#### RH-45 · Enfermagem: escalas e agenda só para consulta

**Pré-condição:** `teste.enfermagem`.

**Passos:** abra o RH pelo menu; em **Escalas**, escolha Enfermagem e abra a
**Escala mensal**; abra **Agenda**; tente `/app/rh/vacinas`,
`/app/rh/ferias`, `/app/rh/vencimentos/novo` e `/app/rh/agenda/novo` pela
barra de endereço.

**Resultado esperado:** o menu mostra só **Escalas** e **Agenda**; a escala
aparece sem **Adicionar escala** e a mensal tem **Imprimir**; a agenda não tem
**Novo Compromisso** (nem os dias do calendário abrem o formulário); os
endereços mostram "Você não tem permissão para esta ação. Solicite ao
administrador.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-46 (parte b) · CCIH: vacinas para registrar, sem as outras telas

**Pré-condição:** `teste.ccih`.

**Passos:** abra o RH; abra a ficha do Fábio, aba **Vacinas**; tente
`/app/rh/vencimentos`, `/app/rh/ferias`, `/app/rh/escalas` e
`/app/rh/agenda`.

**Resultado esperado:** o menu do RH mostra **Funcionários**, **Vacinas** e
**Configurações do módulo** (sem Vencimentos, Férias, Escalas e Agenda); a
ficha tem **Registrar dose / dispensa / sorologia / esquema anterior**; os
endereços mostram a mensagem de sem permissão.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-47 (parte b) · Não deve acontecer: funcionário abre as telas da parte b

**Pré-condição:** logado como Bruno (`000.000.002-72`).

**Passos:** pela barra de endereço, abra `/app/rh/vacinas`,
`/app/rh/vacinas/solicitacoes`, `/app/rh/vencimentos`, `/app/rh/ferias`,
`/app/rh/escalas`, `/app/rh/escalas/mensal`, `/app/rh/agenda` e
`/app/admin/rh/vacinas`.

**Resultado esperado:** todas mostram **Acesso negado** ou a mensagem de sem
permissão, sem tabela e sem nome de outro funcionário.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-54 · Excluir férias tira da agenda só o bloco daquelas férias (novo) ◆

**Pré-condição:** `teste.rh`.

**Passos**

1. Em **Férias** › **Nova**, cadastre férias do João de 05/05/2031 a
   14/05/2031 e da Carla de 12/05/2031 a 21/05/2031.
2. Abra a **Agenda** em maio de 2031.
3. Em **Férias**, clique em **Editar as férias de João Protótipo Dias** (as de
   05/05/2031), **Excluir** e confirme. Volte à agenda.

**Resultado esperado:** passo 2, um bloco "Ferias: João Protótipo Dias" e um
"Ferias: Carla Exemplo Lima"; passo 3, só o do João some.

> **◆ Diferente do portal atual** — o portal apaga da agenda os blocos de
> férias cujo título contém o número das férias excluídas em qualquer posição
> (excluir as férias 1 apagava também os blocos das férias 10, 11, 21…). O
> app apaga só o bloco marcado com aquelas férias (XR109).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-55 · A agenda mostra o retorno do afastamento sem o CID (novo) ◆

**Pré-condição:** `teste.rh` e depois `teste.enfermagem`.

**Passos**

1. Como `teste.rh`, na ficha do Hugo, **Novo Atestado** com data de hoje, 3
   dias de afastamento e **CID** `J11`.
2. Como `teste.rh` e como `teste.enfermagem`, abra a **Agenda** do mês do
   retorno e abra o evento "Retorno de afastamento".

**Resultado esperado:** o evento aparece no dia do retorno, com o nome do
funcionário, e a janela não mostra o CID nem a palavra CID.

> **◆ Diferente do portal atual** — dado de saúde (LGPD): a agenda é vista
> por quem não pode ver atestados; o app nunca leva o CID para ela.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

#### RH-56 · A rotina avisa o vencimento do RH-28 e o aviso abre a tela nova (novo, só a TI) ◆

**Pré-condição:** acesso ao servidor do ambiente de testes; depois do RH-28.

**Passos**

1. Dispare a rotina do RH (`systemctl start unificar-tarefa@rh-rotina`, com o
   executor do Node) e leia a saída.
2. Como `teste.rh`, abra **Notificações** e clique em "Vencimento próximo:
   Reciclagem de teste".

**Resultado esperado:** a saída traz as linhas `[rh] vencimentos` e `[rh]
vacinas` só com contagens e ids (nenhum nome, CPF, e-mail ou título); o aviso
abre o vencimento na tela nova (**Editar Vencimento**, título "Reciclagem de
teste").

> **◆ Diferente do portal atual** — o aviso continua gravado com o endereço
> antigo (`index.php?m=rh&page=expirations&action=edit&id=…`), que o portal
> ainda lê na convivência; o app o traduz ao mostrar.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Casos do roteiro do portal que estão nas partes (c) e (d)

RH-01, RH-02 (painel), RH-35 a RH-44 (recrutamento, pesquisas, Minha Área,
aniversariantes, comunicados), RH-48 (denúncias), RH-50, o passo da
enfermagem do RH-49 e os passos da Minha Área do RH-25 e do RH-30.

Os da parte (c) — RH-35, RH-36, RH-41, RH-44, RH-48, a parte do funcionário
do RH-47 e os casos novos RH-60 a RH-63 — estão em
[`roteiro-rh-parte-c.md`](roteiro-rh-parte-c.md); os que dependem da Minha
Área, das solicitações ou do painel — RH-01, RH-02, RH-25, RH-30, RH-37 a
RH-40, RH-42, RH-43, RH-49, RH-50 e os casos novos RH-70 a RH-73 — estão em
[`roteiro-rh-parte-d.md`](roteiro-rh-parte-d.md).
