# Roteiro de testes — RH (parte a) no app novo

Versão de 24/12/2026, para o app novo (migração total). É o roteiro de
[`docs/roteiro-de-testes/rh.md`](../../docs/roteiro-de-testes/rh.md) reescrito
para as telas do app, **com os mesmos códigos**, para comparar caso a caso com
o que os testadores já fizeram no portal atual
([plano, §7.3](migracao-total.md#73-roteiro-dos-testadores-no-app-novo-módulo-a-módulo)).
Esta é a **parte (a)** do RH: funcionários (lista, cadastro, ficha com as abas,
impressão), treinamentos (catálogo), acesso dos funcionários ao portal
(criar, redefinir, reenviar a senha padrão) e as configurações do módulo
(departamentos, cargos, acessos). Vacinas, escalas, agenda, férias,
vencimentos, comunicados, pesquisas, recrutamento, Minha Área, denúncias e o
painel entram com as partes (b) e (c), no mesmo arquivo. A execução no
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
| `teste.ccih`       | CCIH / SESMT        | Funcionários, só para consulta (as Vacinas entram com a parte b)                      |
| `teste.enfermagem` | Enfermagem          | Nada da parte (a) (escalas e agenda entram com a parte b)                             |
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
(CPF) · senha inicial: data de nascimento (ddmmaaaa), com troca obrigatória
no primeiro acesso.". Depois, "Acesso criado: login 000.000.010-82; a senha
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

## Casos do roteiro do portal que ficam para as partes (b) e (c)

RH-01, RH-02 (painel), RH-14 a RH-33 (vacinas, escalas, agenda, férias,
vencimentos, solicitações, comunicados), RH-35 a RH-45 (recrutamento,
pesquisas, Minha Área, aniversariantes), RH-48 (denúncias), RH-50 e RH-51, e
o passo da enfermagem do RH-49.
