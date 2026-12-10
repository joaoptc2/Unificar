# Roteiro de testes — RH

Versão para testes de 09/12/2026. Para o RH, a CCIH/SESMT, a enfermagem e
quem testa a "Minha Área" do funcionário. Não é preciso saber programar.

Este roteiro cobre o módulo **RH**: painel, funcionários, acesso ao portal
(criar, redefinir e **reenviar a senha padrão**), vacinas, vencimentos,
férias, solicitações, escalas, agenda, treinamentos, aniversariantes,
comunicados, a **Minha Área** do funcionário (férias, solicitações, vacinas e
canal de denúncias) e o que cada perfil não deve ver. O login com CPF e data
de nascimento está em `acesso.md`; o "Meu espaço" (agenda pessoal, notas e
tarefas) em `meu.md`.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes. A senha
  de teste é `Teste@2026` e só existe no ambiente de testes.
- **Dados fictícios:** todos os funcionários, CPFs, datas de nascimento,
  pacientes e vacinas são inventados (CPFs 000.000.0XX-XX). **Não digite dado
  real de ninguém**, nem nas observações. Para cadastrar alguém novo, use os
  dados fictícios indicados no caso.
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata, a tela e o horário). Informe o ID do caso ao relatar.
- **★ Mudou nesta versão:** casos que conferem uma correção desta versão. O
  quadro diz como era antes, como deve ser agora e como conferir.
- **Datas que dependem do dia:** várias datas do ambiente (vacinas, escalas,
  vencimentos) são calculadas a partir do dia em que a TI criou o ambiente. O
  roteiro diz como achar a data certa na tela (por exemplo, "30 dias depois da
  3ª dose").
- **Casos que mudam dados:** muitos casos gravam registros (vacinas, férias,
  senhas). Faça na ordem do roteiro. Para repetir do zero, peça à TI para
  **zerar o ambiente**.
- **Impressão:** onde o caso pede "Imprimir", use **Salvar como PDF** no
  diálogo do navegador; não precisa gastar papel.

### Contas e funcionários usados neste roteiro

| Login | Perfil | O que vê no RH |
|---|---|---|
| `teste.rh` | RH | RH completo e, na Administração, a configuração do RH |
| `teste.ccih` | CCIH/SESMT | Funcionários (consulta), Vacinas (registrar, validar, catálogo) e atestados |
| `teste.enfermagem` | Enfermagem | Escalas e Agenda (só consulta) |
| `admin` | Administrador global | Tudo, inclusive **Denúncias** |
| `000.000.002-72` | Bruno (funcionário, conta já ativa, senha `Teste@2026`) | Só a Minha Área |
| `000.000.007-87` | Gabriela (funcionária, senha `31121991`, troca obrigatória) | Só a Minha Área |

| Funcionário (fictício) | CPF | Nascimento | Situação no ambiente |
|---|---|---|---|
| Ana Teste da Silva | 000.000.001-91 | 15/03/1985 | Enfermagem; acesso com troca pendente; comprovante de influenza aguardando validação; férias aprovadas daqui a ~1 mês |
| Bruno Fictício Souza | 000.000.002-72 | 10/07/1990 | Manutenção; conta já ativa |
| Carla Exemplo Lima | 000.000.003-53 | 29/02/1992 | Enfermagem; vacinas em dia; troca pendente |
| Diego Modelo Costa | 000.000.004-34 | 30/11/1988 | RH; sem acesso; influenza e dT vencidas; certificado vencido |
| Elisa Amostra Rocha | 000.000.005-15 | 20/05/1995 | Enfermagem; sem acesso; hepatite B com 2 doses |
| Fábio Teste Nunes | 000.000.006-04 | 12/09/1983 | CCIH/SESMT; sem acesso; hepatite B com 3 doses e sem anti-HBs |
| Gabriela Demo Alves | 000.000.007-87 | 31/12/1991 | Qualidade; troca pendente; férias pedidas começando em 29/02/2028 |
| Hugo Ficção Martins | 000.000.008-68 | 04/04/1979 | Enfermagem; **afastado**; troca pendente |
| Íris Simulada Barros | 000.000.009-49 | 08/08/1993 | TI; **desligada**; conta desativada |
| João Protótipo Dias | 000.000.010-82 | 25/01/1987 | Enfermagem; sem acesso; vacinas em dia; férias gozadas em 29/02/2024 |

## Lista dos casos

| ID | Caso | Perfil | ★ |
|---|---|---|---|
| RH-01 | Dashboard do RH | teste.rh | |
| RH-02 | Gráfico de vencimentos dos próximos 6 meses | teste.rh | ★ |
| RH-03 | Funcionários: busca e filtros | teste.rh | ★ |
| RH-04 | Ficha funcional e impressão | teste.rh | |
| RH-05 | Cadastrar funcionário (o acesso é criado junto) | teste.rh | |
| RH-06 | Datas do RH: ano com 2 dígitos e antes de 1900 | teste.rh | ★ |
| RH-07 | Editar funcionário | teste.rh | |
| RH-08 | Criar acesso padrão pela ficha | teste.rh | ★ |
| RH-09 | Aba Acessos dos funcionários | teste.rh | |
| RH-10 | Reenviar a senha padrão: prévia | teste.rh | ★ |
| RH-11 | Reenviar a senha padrão: confirmar | teste.rh | ★ |
| RH-12 | Reenviar a senha padrão: a lista mudou desde a prévia | teste.rh | ★ |
| RH-13 | Conta criada pelo Moodle com o CPF não é vinculada sozinha | admin + teste.rh | ★ |
| RH-14 | Painel de vacinas e filtros | teste.rh ou teste.ccih | ★ |
| RH-43 | Minha Área mostra "sorologia pendente" | teste.rh (passo 1) + Fábio; faça antes do RH-15 | ★ |
| RH-15 | Hepatite B com 3 doses sem anti-HBs: sorologia pendente | teste.ccih | ★ |
| RH-16 | Anti-HBs não reagente e depois reagente | teste.ccih | ★ |
| RH-17 | Sorologia sem resultado escolhido | teste.ccih | ★ |
| RH-18 | Sorologia em vacina sem sorologia associada | teste.ccih | ★ |
| RH-19 | Data da 3ª dose da hepatite B pelo calendário | teste.ccih | ★ |
| RH-20 | Dose aplicada antes do intervalo mínimo não conta | teste.ccih | ★ |
| RH-21 | Dose registrada como 3ª sem as anteriores | teste.ccih | ★ |
| RH-22 | dT: esquema anterior completo e reforço | teste.ccih | ★ |
| RH-23 | Validade de dose aplicada em 29/02 | teste.ccih | ★ |
| RH-24 | Validar comprovante enviado pelo funcionário | teste.ccih | |
| RH-25 | Solicitar regularização ao funcionário | teste.rh | |
| RH-26 | Catálogo de vacinas: calendário por dose e sorologia obrigatória | teste.ccih | ★ |
| RH-27 | Não respondedor da hepatite B (opcional, longo) | teste.ccih | ★ |
| RH-28 | Vencimentos e evento na agenda | teste.rh | |
| RH-29 | Férias: lista e o período aquisitivo de 29/02 | teste.rh | ★ |
| RH-30 | Solicitações: aprovar as férias pedidas pelo portal | teste.rh | |
| RH-31 | Escalas de plantão | teste.rh | |
| RH-32 | Escala mensal e impressão | teste.rh | ★ |
| RH-33 | Agenda do RH | teste.rh | |
| RH-34 | Treinamentos (catálogo) | teste.rh | |
| RH-35 | Aniversariantes e cartaz A4 | teste.rh | |
| RH-36 | Comunicados com o editor de texto | teste.rh | ★ |
| RH-37 | Minha Área do funcionário | Bruno | |
| RH-38 | Férias começando em 29/02 pedidas pelo portal | Gabriela | ★ |
| RH-39 | Férias repetidas ou no passado são recusadas | Gabriela | |
| RH-40 | Solicitação ao RH pela Minha Área | Bruno + teste.rh | |
| RH-41 | Comunicado na Minha Área | Bruno | |
| RH-42 | Enviar comprovante de vacina pela Minha Área | Bruno + teste.ccih | |
| RH-44 | Canal de denúncias anônimo | Bruno + admin | |
| RH-45 | Enfermagem: escalas e agenda só para consulta | teste.enfermagem | |
| RH-46 | CCIH: funcionários só para consulta, vacinas para registrar | teste.ccih | |
| RH-47 | Não deve acontecer: funcionário abre telas do RH pela URL | Bruno | |
| RH-48 | Não deve acontecer: o RH abre as denúncias | teste.rh | |
| RH-49 | Cartão RH para quem não tem o painel | teste.enfermagem, teste.ccih | ★ |
| RH-50 | Minha Área no celular | Bruno | ★ |
| RH-51 | Decisão: anti-HBs reagente antes do fim do esquema | teste.ccih | |

---

## Perfil RH (`teste.rh`): painel e funcionários

### RH-01 · Dashboard do RH

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. No Início, clique no cartão **RH**.
2. Confira os quadros da página.

**Resultado esperado:** abre o **Dashboard** com: o aviso **Vacinas dos
funcionários** ("... com vacina vencida · ... vencendo · ... com esquema
pendente"), os gráficos **Funcionários por Departamento**, **Tipos de Contrato
(Ativos)** e **Vencimentos nos Próximos 6 Meses**, a tabela **Vencimentos
Próximos** (com o "ASO periódico" do João Protótipo Dias vencendo em uns 20
dias), **Hoje**, **Aniversariantes — <mês atual>** e **Indicadores**. O menu
lateral tem Dashboard, Funcionários, Vencimentos, Férias, Escalas, Agenda,
Treinamentos, Aniversariantes, Processos Seletivos, Banco de Talentos,
Comunicados, Pesquisas, Solicitações, Brindes, Onboarding, Vacinas e
**Configurações do módulo**. **Não** aparece **Denúncias** (é da comissão de
ética).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-02 · Gráfico de vencimentos dos próximos 6 meses ★

**Pré-condição:** logado como `teste.rh`. Este caso é ainda mais importante se
for feito num dia **29, 30 ou 31**.

**Passos**
1. Abra o **Dashboard**.
2. No gráfico **Vencimentos nos Próximos 6 Meses**, leia os nomes dos meses
   embaixo das barras.

**Resultado esperado:** 6 meses seguidos, começando no mês atual, sem repetir
nem pular nenhum (ex.: em dezembro, Dez, Jan, Fev, Mar, Abr, Mai). O
certificado da Carla ("Anuidade do conselho", vence em 28/02/2027) aparece no
mês de fevereiro, se fevereiro estiver na janela.

> **★ Mudou nesta versão** — **Antes:** os meses eram contados como "hoje + N
> meses"; num dia 31, alguns meses sumiam (em 31/01 o gráfico mostrava só
> janeiro, março, maio e julho) e a contagem ia até o meio do 7º mês. **Agora:**
> o gráfico parte sempre do dia 1 e mostra o mês atual e os 5 seguintes,
> contando até o último dia do 6º mês. **Como conferir:** passo 2 (o painel
> guarda as contas por 5 minutos: se acabou de mudar algo, espere 5 minutos).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-03 · Funcionários: busca e filtros ★

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. No menu, clique em **Funcionários**.
2. Em **Buscar**, digite `Fábio` e clique em **Filtrar**. Clique em
   **Limpar**.
3. Em **Buscar**, digite `000.000.006` e filtre.
4. Em **Status**, escolha **Afastado** e filtre; depois **Desligado**.
5. Em **Departamento**, escolha **Enfermagem** e filtre.

**Resultado esperado:** a lista mostra 10 funcionários com as colunas
Funcionário, CPF, Departamento, Cargo, Admissão, Status e Ações. Passos 2 e 3:
só o Fábio Teste Nunes. Passo 4: Afastado traz o Hugo Ficção Martins;
Desligado traz a Íris Simulada Barros. Passo 5: Ana, Carla, Elisa, Hugo e
João.

> **★ Mudou nesta versão** — **Antes:** buscar o CPF como ele aparece na tela
> (com pontos e traço, `000.000.006-...`) não achava ninguém, porque o CPF é
> gravado só com os números. **Agora:** acha com ou sem pontos e traço (a
> busca do topo do RH também). **Como conferir:** passo 3.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-04 · Ficha funcional e impressão

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. Em **Funcionários**, clique em **Fábio Teste Nunes**.
2. Passe pelas abas **Dados**, **Salário**, **Documentos**, **Treinamentos**,
   **EPIs**, **Vencimentos**, **Atestados**, **Vacinas**, **Pontuação**,
   **Elogios** e **Histórico**.
3. Clique em **Imprimir / PDF** e, na página que abrir, em **Imprimir / Salvar
   como PDF**. Salve como PDF.

**Resultado esperado:** a **Ficha Funcional** mostra nome, cargo, a situação
**Ativo**, as **Ações Rápidas** e o quadro **Acesso ao sistema** com "Sem
acesso" e o botão **Criar acesso padrão**. Todas as abas abrem. O PDF tem o
nome do hospital fictício, "Ficha Funcional — emitida em ...", **Dados
Pessoais** e **Dados Contratuais**, sem cortar texto na margem.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-05 · Cadastrar funcionário (o acesso é criado junto)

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

**Resultado esperado:** passo 2, a mensagem "CPF inválido." e nada é gravado.
Passo 3, abre a ficha com "Funcionário cadastrado com sucesso. Acesso ao portal
criado — login: 000.000.011-63 / senha inicial: 15051990 (data de nascimento,
troca obrigatória no primeiro acesso).". Passo 4, abre a troca obrigatória de
senha.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-06 · Datas do RH: ano com 2 dígitos e antes de 1900 ★

**Pré-condição:** logado como `teste.rh`, em Chrome ou Edge (a mensagem varia
um pouco conforme o navegador).

**Passos**
1. Abra a ficha da **Laura Teste Roteiro** (do RH-05) e clique em **Editar**.
2. Em **Data de Admissão**, digite o dia e o mês e, no ano, só `27` (o
   navegador entende ano 0027). Tente salvar.
3. Em **Data de Nascimento**, digite `01/01/1899` e tente salvar.
4. Corrija as duas datas para valores certos e salve.

**Resultado esperado:** nos passos 2 e 3 o navegador não deixa enviar e avisa
que o valor deve ser **01/01/1900 ou posterior**. Nada é gravado com ano 27 ou
1899. O passo 4 salva com "Funcionário atualizado com sucesso.".

> **★ Mudou nesta versão** — **Antes:** o RH trocava datas impossíveis em
> silêncio (31/02/2027 virava 03/03/2027) e gravava o ano de 2 dígitos como ano
> 27 (na vacina, a dose ia para o começo da lista e a validade para 0028,
> "vencida"). **Agora:** todo o RH (funcionário, dependentes, vacinas, férias,
> vencimentos, atestados, escala, agenda, comunicados, pesquisas, treinamentos)
> só aceita dia de calendário real com ano de 4 dígitos a partir de 1900, e os
> campos avisam já no navegador. **Como conferir:** passos 2 e 3; repita no
> campo **Data** do registro de vacina e em **Data** do **Novo Compromisso**
> da agenda, se quiser.

> **Decisão para confirmar (DP-14, RH e TI)** — o sistema faz assim: **Data
> forjada no RH:** uma data inválida enviada sem passar pelo navegador, num
> campo **opcional** da edição, é gravada vazia, sem aviso (no uso normal, o
> navegador bloqueia antes). A alternativa é: recusar com mensagem (mexe em 14
> telas). Além de marcar OK ou Falhou, escreva na observação "confirmo" ou
> "prefiro a alternativa" e por quê (o resultado esperado acima continua
> valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-07 · Editar funcionário

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. Abra a ficha do **João Protótipo Dias** e clique em **Editar**.
2. Mude o **Telefone** para `(00) 90000-0110` e clique para salvar.

**Resultado esperado:** "Funcionário atualizado com sucesso." e o telefone novo
na aba **Dados**. A aba **Histórico** registra a mudança.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Perfil RH: acesso ao portal e senha padrão

### RH-08 · Criar acesso padrão pela ficha ★

**Pré-condição:** logado como `teste.rh`. O João (000.000.010-82, nascido em
25/01/1987) não tem acesso.

**Passos**
1. Abra a ficha do **João Protótipo Dias**.
2. No quadro **Acesso ao sistema**, leia o texto e clique em **Criar acesso
   padrão**.
3. Em outro navegador, entre com `000.000.010-82` e `25011987`.

**Resultado esperado:** antes do clique, o quadro diz "Login 000.000.010-82
(CPF) · senha inicial 25011987 (nascimento), com troca obrigatória no primeiro
acesso.". Depois, "Acesso criado — login: 000.000.010-82 / senha inicial:
25011987 (data de nascimento, troca obrigatória no primeiro acesso)." e o
quadro passa a mostrar **Senha** "Troca obrigatória no próximo login", **Perfil**
"Funcionário (portal)" e o botão **Redefinir senha padrão**. O botão **Usuário
na administração central** **não** aparece para o RH (é só do administrador
global). O passo 3 abre a troca obrigatória.

> **★ Mudou nesta versão** — defeito antigo, achado durante a preparação desta
> versão de testes. **Antes:** o quadro mostrava ao RH o botão **Usuário na
> administração central**, que levava a "Acesso negado" (a tela de usuários é
> só do administrador global). **Agora:** só o administrador global vê o
> botão. **Como conferir:** passo 2, depois do clique.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-09 · Aba Acessos dos funcionários

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. Clique no seu nome no alto, à direita, em **Administração**, no cartão
   **RH** e na aba **Acessos dos funcionários**.
2. Leia a coluna **Situação** de cada funcionário.
3. Na linha da **Elisa Amostra Rocha**, clique em **Criar acesso**.

**Resultado esperado:** a tabela mostra Funcionário, Departamento, Login
(CPF), Situação, Último acesso e Ações. Situações: "Senha padrão (troca
pendente)" para quem ainda não trocou, "Ativo" para o Bruno, "Sem acesso" para
quem não tem conta. O botão **Criar acessos padrão para todos sem login (N)**
mostra quantos estão sem acesso. A Íris (desligada) não aparece. O passo 3
mostra "Acesso criado: login 000.000.005-15 / senha inicial 20051995 (troca
obrigatória no primeiro acesso)." e a situação da Elisa muda.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-10 · Reenviar a senha padrão: prévia ★

**Pré-condição:** logado como `teste.rh`, na aba **Acessos dos funcionários**.

**Passos**
1. Clique em **Reenviar a senha padrão (CPF + nascimento)**.
2. Leia o aviso amarelo e a tabela **Ficam de fora, por motivo**.
3. Clique em **Todas as contas de funcionários ativos**.
4. Na tabela, clique em **ver nomes** de cada motivo.

**Resultado esperado**
- Passo 2: o aviso explica que cada conta redefinida entra com o CPF e a data
  de nascimento, com troca obrigatória, que as sessões abertas caem e que
  "Depois de 3 senhas erradas, a conta com troca pendente fica bloqueada por
  alguns minutos.". No escopo **Senha no formato antigo ou sem senha
  (recomendado)**, o ambiente de testes mostra "Nenhuma conta para redefinir
  neste escopo." e "Senha já gravada com custo 12, o do formato atual (entram
  só com "todas as contas")" (é o esperado: todas as senhas do ambiente já
  estão no formato novo).
- Passo 3: aparece "Neste escopo, quem já trocou a senha também volta para a
  data de nascimento. ...", os motivos **Contas desativadas** (Íris) e
  **Funcionário afastado (redefinir na ficha quando voltar)** (Hugo), e o
  campo "Para redefinir a senha de N conta(s), digite REENVIAR:".
- Em nenhum lugar da prévia aparece CPF ou data de nascimento.

> **★ Mudou nesta versão** — tela nova, decidida pelo dono ("As senhas vamos
> reenviar, mantendo a mesma lógica de cpf e data de nascimento"). Ela
> redefine de uma vez a senha padrão (usuário = CPF, senha = nascimento
> ddmmaaaa, troca obrigatória) das contas de funcionários, deixando sempre de
> fora administradores globais, contas desativadas, desligados, afastados,
> contas só do Moodle, login diferente do CPF e quem está sem data de
> nascimento válida. **Como conferir:** passos 2 a 4.

> **Decisão para confirmar (DP-18, RH e TI)** — o sistema faz assim:
> **Reenvio, escopo padrão:** só entra quem não tem a senha no formato atual
> (custo 12). A alternativa é: usar "todas as contas" (reenvio geral). Além de
> marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

> **Decisão para confirmar (DP-21, RH)** — o sistema faz assim: **Reenvio,
> sempre de fora:** administradores globais, desligados, afastados, login
> diferente do CPF e nascimento inválido; tratados à mão. Não há uma
> alternativa pronta: diga se o seu setor concorda e, se não, o que esperava.
> Além de marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-11 · Reenviar a senha padrão: confirmar ★

**Pré-condição:** logado como `teste.rh`, na prévia **Todas as contas de
funcionários ativos** (RH-10). **Este caso volta para a data de nascimento a
senha de todas as contas ativas de funcionários** (Ana, Bruno, Carla,
Gabriela e quem foi criado nos casos anteriores). Combine com os outros
testadores: quem estiver logado com essas contas cai.

**Passos**
1. No campo de confirmação, digite `SIM` e clique em **Reenviar a senha
   padrão**.
2. Abra de novo a prévia de todas as contas, digite `REENVIAR` e clique em
   **Reenviar a senha padrão**.
3. Em outro navegador, entre com o Bruno: `000.000.002-72` e `10071990`.
4. Entre com a Íris (`000.000.009-49` / `08081993`) e com o Hugo
   (`000.000.008-68`) usando a senha que ele tinha antes.

**Resultado esperado**
- Passo 1: "Confirmação incorreta: digite REENVIAR para confirmar. Nenhuma
  senha foi alterada.".
- Passo 2: volta para a aba de acessos com "Senha padrão reenviada: N conta(s)
  redefinida(s). Cada pessoa entra com o CPF e a data de nascimento (ddmmaaaa)
  e troca a senha no primeiro acesso; as sessões abertas dessas contas foram
  encerradas. Ficaram de fora: 2 (veja os motivos em "Reenviar a senha
  padrão")." e as situações viram "Senha padrão (troca pendente)".
- Passo 3: abre a troca obrigatória.
- Passo 4: a Íris continua "Credenciais inválidas." e o Hugo continua com a
  senha de antes (ficou de fora por estar afastado).
- Na **Auditoria** (só o `admin` vê), aparecem `employee_access.reset` por
  conta e um `employee_access.reset_bulk`.

> **★ Mudou nesta versão** — tela nova (ver RH-10). Tudo é gravado de uma vez:
> ou todas as contas, ou nenhuma. **Como conferir:** passos 1 a 4.

> **Decisão para confirmar (DP-21, RH)** — o sistema faz assim: **Reenvio,
> sempre de fora:** administradores globais, desligados, afastados, login
> diferente do CPF e nascimento inválido; tratados à mão. Não há uma
> alternativa pronta: diga se o seu setor concorda e, se não, o que esperava.
> Além de marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-12 · Reenviar a senha padrão: a lista mudou desde a prévia ★

**Pré-condição:** logado como `teste.rh`. Não use o Diego (ele é usado no
RH-13) nem o Fábio (RH-43).

**Passos**
1. Abra a prévia **Todas as contas de funcionários ativos** e deixe a aba
   aberta.
2. Em **outra aba**, cadastre um funcionário novo fictício (como no RH-05):
   **Nome Completo** `Mário Teste Roteiro`, **CPF** `000.000.012-44`, **Data
   de Nascimento** `10/10/1990`, os outros campos obrigatórios com datas de
   hoje. O acesso dele é criado junto, e a contagem da prévia muda.
3. Volte à primeira aba, digite `REENVIAR` e confirme.

**Resultado esperado:** "A lista de contas mudou desde que a prévia foi aberta.
Confira as contagens de novo antes de confirmar. Nenhuma senha foi alterada.".
Nenhuma senha muda.

> **★ Mudou nesta versão** — proteção da tela nova: o número que a pessoa viu
> na prévia tem de ser o mesmo na hora de gravar. **Como conferir:** passo 3.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-13 · Conta criada pelo Moodle com o CPF não é vinculada sozinha ★

**Pré-condição:** dois perfis: `admin` e `teste.rh`. O Diego (000.000.004-34)
não tem acesso. A conta `aluno.moodle` existe e é do tipo "criada pelo
Moodle" (sem senha do portal).

**Passos**
1. Como `admin`, em **Administração** > **Usuários**, clique no lápis da conta
   "Aluno Moodle (conta fictícia)". Troque **Usuário \*** para `00000000434`
   (o CPF do Diego só com números) e clique em **Salvar**. (Simula alguém que
   criou no Moodle uma conta com o CPF de um funcionário.)
2. Como `teste.rh`, abra a ficha do **Diego Modelo Costa** e clique em
   **Criar acesso padrão**.
3. Confira o quadro **Acesso ao sistema** do Diego.
4. (Desfazer) Como `admin`, volte o **Usuário \*** da conta para
   `aluno.moodle`.

**Resultado esperado:** o passo 2 mostra, em vermelho, "Já existe um usuário
com o CPF 000.000.004-34, criado pelo login do Moodle, e ele NÃO foi vinculado
ao funcionário: qualquer pessoa pode ter criado essa conta. Confira com o
funcionário se a conta é dele (nome e e-mail em Administração > Usuários) e,
se for, vincule pela ficha do funcionário ("Vincular usuário existente")."; o
passo 3 continua "Sem acesso".

> **★ Mudou nesta versão** — **Antes:** a conta criada pelo Moodle com o CPF
> era vinculada ao funcionário sozinha ("Já existia um usuário com o CPF … —
> vinculado ao funcionário (senha mantida)"), e quem tinha a senha do Moodle
> passava a ver a Minha Área, as vacinas e as solicitações do funcionário.
> **Agora:** o RH recusa e orienta conferir com o funcionário. **Como
> conferir:** passo 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Vacinas (`teste.ccih` ou `teste.rh`)

Os casos abaixo usam a aba **Vacinas** da ficha do funcionário. Para registrar:
na aba **Vacinas**, clique em **Registrar dose / dispensa / sorologia /
esquema anterior**, preencha **Vacina**, **Tipo**, **Data** e o resto, e clique
em **Salvar**. A tabela da aba tem as colunas **Vacina**, **Doses**, **Última**,
**Validade / próxima** e **Status**.

### RH-14 · Painel de vacinas e filtros ★

**Pré-condição:** logado como `teste.ccih` (ou `teste.rh`).

**Passos**
1. No menu do RH, clique em **Vacinas**.
2. Confira os quadros de contagem.
3. Em **Status**, escolha **Esquema incompleto** e clique em **Filtrar**.
4. Clique em **Limpar** (o Diego não está no filtro do passo 3: ele está com
   vacina **Vencida**) e clique no nome **Diego Modelo Costa**.

**Resultado esperado:** a página **Vacinas dos funcionários** mostra os botões
**Solicitações**, **Catálogo** e **Solicitar renovações**, os quadros
**Vencida**, **Vencendo**, **Esquema incompleto**, **Pendente**, **Em dia** e
**Não respondedor (suscetível)**, e a tabela por funcionário com ✓, ✗, n/a ou
a contagem de doses (ex.: 2/3). A Ana aparece com "validar" na influenza. O
filtro do passo 3 traz Elisa e Fábio. O passo 4 abre a ficha do Diego na aba
**Vacinas**, com a influenza e a dT **Vencida**.

> **★ Mudou nesta versão** — **Antes:** o link para a ficha "na aba Vacinas"
> (daqui e do botão de voltar depois de registrar uma dose) abria a ficha na
> aba **Dados**. **Agora:** abre direto na aba **Vacinas**. **Como conferir:**
> passo 4.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-43 · Minha Área mostra "sorologia pendente" ★

**Pré-condição:** o Fábio não tem acesso. Este caso fica aqui, **antes do
RH-15 e do RH-16**, fora da ordem dos números, de propósito: o RH-16 registra
a sorologia do Fábio, e depois dele a Minha Área já mostra "Em dia". O
**passo 1 é do RH** (`teste.rh`: a CCIH não tem a permissão de criar acesso);
os passos 2 e 3 podem ser feitos por quem estiver com as vacinas. Se o RH-16
já foi feito, peça à TI para zerar o ambiente antes de repetir.

**Passos**
1. Como `teste.rh`, crie o acesso do **Fábio Teste Nunes** (ficha > **Criar
   acesso padrão**).
2. Entre como o Fábio: `000.000.006-04` / `12091983`. Troque a senha.
3. Abra **RH** > aba **Vacinas** e leia a linha da **Hepatite B**.

**Resultado esperado:** "3 de 3 dose(s) · última em dd/mm/aaaa · sorologia
pendente (a partir de dd/mm/aaaa)" com o status **Esquema incompleto** (a data
é 30 dias depois da última dose).

> **★ Mudou nesta versão** — o mesmo do RH-15, visto pelo funcionário: antes a
> Minha Área dizia "Em dia". **Como conferir:** passo 3.

> **Decisão para confirmar (DP-02, CCIH/SESMT)** — o sistema faz assim:
> anti-HBs obrigatório na hepatite B, colhido a partir de 30 dias depois da
> última dose. A alternativa é: desligar no catálogo. Além de marcar OK ou
> Falhou, escreva na observação "confirmo" ou "prefiro a alternativa" e por
> quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-15 · Hepatite B com 3 doses sem anti-HBs: sorologia pendente ★

**Pré-condição:** logado como `teste.ccih`. Fábio Teste Nunes: 3 doses de
hepatite B, a última há uns 15 dias, sem sorologia.

**Passos**
1. Abra a ficha do **Fábio Teste Nunes**, aba **Vacinas**.
2. Leia a linha **Hepatite B**.

**Resultado esperado:** **Doses** 3 / 3; **Status** **Esquema incompleto**;
**Validade / próxima**: "sorologia pendente (colher a partir de dd/mm/aaaa)",
com a data **30 dias depois da 3ª dose** (a 3ª dose aparece na coluna
**Última**). Embaixo do nome da vacina: "Esquema completo: falta a sorologia
pós-vacinal — Anti-HBs quantitativo 30–60 dias após a 3ª dose (até 6 meses).".

> **★ Mudou nesta versão** — **Antes:** com as 3 doses a hepatite B ficava "Em
> dia" mesmo sem o exame de anti-HBs. **Agora:** com "Sorologia pós-vacinal
> obrigatória" marcada no catálogo (padrão da hepatite B), o esquema só fica em
> dia com a sorologia reagente; sem ela, aparece "sorologia pendente", num
> campo próprio (nunca como "próxima dose"). **Como conferir:** passo 2.

> **Decisão para confirmar (DP-02, CCIH/SESMT)** — o sistema faz assim:
> anti-HBs obrigatório na hepatite B, colhido a partir de 30 dias depois da
> última dose. A alternativa é: desligar no catálogo. Além de marcar OK ou
> Falhou, escreva na observação "confirmo" ou "prefiro a alternativa" e por
> quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-16 · Anti-HBs não reagente e depois reagente ★

**Pré-condição:** logado como `teste.ccih`, na ficha do Fábio (RH-15).

**Passos**
1. Registre: **Vacina** Hepatite B; **Tipo** Sorologia (exame); **Data** hoje;
   **Resultado** Não reagente. **Salvar**.
2. Leia a linha **Hepatite B**.
3. Registre outra sorologia de Hepatite B, com **Resultado** Reagente
   (imune), data de hoje. **Salvar**.

**Resultado esperado:** passo 1, "Registro de vacina salvo."; passo 2,
"Sorologia não reagente: refazer o esquema (3 doses) e repetir a sorologia ao
final." e uma **próxima dose** com data; status **Esquema incompleto**. Passo 3,
a linha passa a **Em dia** com "Sorologia dd/mm/aaaa: reagente (imune)".

> **★ Mudou nesta versão** — **Antes:** com anti-HBs não reagente, **uma** dose
> extra já deixava a vacina "em dia 4/3". **Agora:** pede o 2º esquema
> completo e a sorologia no fim. **Como conferir:** passo 2.

> **Decisão para confirmar (DP-01, CCIH/SESMT)** — o sistema faz assim: um
> anti-HBs reagente **em qualquer momento** deixa a hepatite B "Em dia", mesmo
> feito antes da última dose (como antes; é também como se registra a
> imunidade natural). A alternativa é: aceitar o reagente só depois do fim do
> esquema, quando há doses. Além de marcar OK ou Falhou, escreva na observação
> "confirmo" ou "prefiro a alternativa" e por quê (o resultado esperado acima
> continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-17 · Sorologia sem resultado escolhido ★

**Pré-condição:** logado como `teste.ccih`, em qualquer ficha (ex.: Elisa).

**Passos**
1. Clique em **Registrar dose / dispensa / sorologia / esquema anterior**.
2. **Vacina** Hepatite B; **Tipo** Sorologia (exame); **Data** hoje; deixe
   **Resultado** em "— escolha —". **Salvar**.

**Resultado esperado:** o navegador pede para escolher o resultado ou aparece
"Informe o resultado da sorologia."; nada é gravado.

> **★ Mudou nesta versão** — **Antes:** o campo **Resultado** vinha marcado
> "Reagente (imune)" e qualquer outro valor era gravado como reagente.
> **Agora:** vem em "— escolha —" e é obrigatório. **Como conferir:** passo 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-18 · Sorologia em vacina sem sorologia associada ★

**Pré-condição:** logado como `teste.ccih`, na ficha da **Ana Teste da Silva**.

**Passos**
1. Registre: **Vacina** Influenza (gripe); **Tipo** Sorologia (exame);
   **Data** uma data do mês passado; **Resultado** Reagente (imune).
   **Salvar**.

**Resultado esperado:** "Esta vacina não tem sorologia associada no catálogo:
a sorologia não muda a situação dela. Registre como dose, ou peça a quem cuida
do catálogo para preencher "Sorologia associada"."; nada é gravado.

> **★ Mudou nesta versão** — **Antes:** uma sorologia lançada por engano em
> influenza, COVID-19 ou dT deixava a vacina "em dia" para sempre. **Agora:** a
> ficha recusa; sorologia só vale onde o catálogo tem "Sorologia associada"
> (hepatite B, varicela e hepatite A). **Como conferir:** a mensagem acima.

> **Decisão para confirmar (DP-05, CCIH/SESMT)** — o sistema faz assim: a
> ficha recusa sorologia em vacina sem "Sorologia associada". A alternativa é:
> aceitar e só não contar. Além de marcar OK ou Falhou, escreva na observação
> "confirmo" ou "prefiro a alternativa" e por quê (o resultado esperado acima
> continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-19 · Data da 3ª dose da hepatite B pelo calendário ★

**Pré-condição:** logado como `teste.ccih`. Elisa Amostra Rocha: 1ª dose há
uns 70 dias e 2ª há uns 40 dias.

**Passos**
1. Abra a ficha da **Elisa Amostra Rocha**, aba **Vacinas**.
2. Leia **Validade / próxima** na linha **Hepatite B** e compare com as datas
   da 1ª e da 2ª dose (no histórico, embaixo da linha).

**Resultado esperado:** **Doses** 2 / 3, **Esquema incompleto**, "próxima dose:
dd/mm/aaaa" com a data **180 dias depois da 1ª dose** (uns 3 meses e meio à
frente). Não pode ser 30 dias depois da 2ª dose (que já teria passado).

> **★ Mudou nesta versão** — **Antes:** a 3ª dose de hepatite B era cobrada 30
> dias depois da 2ª (HPV: 60 dias), antes do intervalo mínimo; quem seguia a
> data tomava uma dose que não vale. **Agora:** o catálogo tem o calendário por
> dose (hepatite B: 0, 30 e 180 dias; HPV: 0, 60 e 180). **Como conferir:**
> passo 2.

> **Decisão para confirmar (DP-03, CCIH/SESMT)** — o sistema faz assim:
> intervalos mínimos em meses do PNI (hepatite B 30/60/120 dias, HPV
> 30/90/150), com tolerância de 4 dias; a próxima dose respeita também o
> mínimo desde a 1ª. A alternativa é: as semanas do CDC (uma edição do
> catálogo). Além de marcar OK ou Falhou, escreva na observação "confirmo" ou
> "prefiro a alternativa" e por quê (o resultado esperado acima continua
> valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-20 · Dose aplicada antes do intervalo mínimo não conta ★

**Pré-condição:** logado como `teste.ccih`, na ficha da Elisa (RH-19).

**Passos**
1. Registre: **Vacina** Hepatite B; **Tipo** Dose aplicada; **Data** hoje;
   deixe **Dose nº** em "auto". **Salvar**.
2. Leia a linha **Hepatite B** e o histórico.

**Resultado esperado:** continua **2 / 3** e **Esquema incompleto**; embaixo do
nome da vacina: "1 dose(s) aplicada(s) antes do intervalo mínimo não conta(m)
e precisa(m) ser repetida(s)."; a coluna **Última** mostra a data de hoje com o
selo "não conta"; no histórico, a 3ª dose aparece com "não conta: antes do
intervalo mínimo". A **próxima dose** continua no dia certo (180 dias depois
da 1ª).

> **★ Mudou nesta versão** — **Antes:** uma dose aplicada antes do intervalo
> mínimo contava para completar o esquema. **Agora:** dose aplicada mais de 4
> dias antes de um mínimo não conta e a ficha manda repetir. **Como conferir:**
> passo 2.

> **Decisão para confirmar (DP-03, CCIH/SESMT)** — o sistema faz assim:
> intervalos mínimos em meses do PNI (hepatite B 30/60/120 dias, HPV
> 30/90/150), com tolerância de 4 dias; a próxima dose respeita também o
> mínimo desde a 1ª. A alternativa é: as semanas do CDC (uma edição do
> catálogo). Além de marcar OK ou Falhou, escreva na observação "confirmo" ou
> "prefiro a alternativa" e por quê (o resultado esperado acima continua
> valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-21 · Dose registrada como 3ª sem as anteriores ★

**Pré-condição:** logado como `teste.ccih`, na ficha do **Bruno Fictício
Souza** (sem nenhuma dose de hepatite B).

**Passos**
1. Registre: **Vacina** Hepatite B; **Tipo** Dose aplicada; **Data** uma data
   de 6 meses atrás; **Dose nº** `3`. **Salvar**.
2. Leia a linha **Hepatite B**.

**Resultado esperado:** **Doses** 1 / 3, **Esquema incompleto**, uma "próxima
dose" com data, e a nota "Dose registrada como 3ª sem as anteriores: registre
as doses anteriores do comprovante (só doses comprovadas contam).".

> **★ Mudou nesta versão** — **Antes:** a dose registrada como "3ª" sem as
> anteriores deixava a vacina "incompleta 1/3" **sem** data da próxima dose.
> **Agora:** a próxima dose sai pela contagem das doses comprovadas, com a
> nota. **Como conferir:** passo 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-22 · dT: esquema anterior completo e reforço ★

**Pré-condição:** logado como `teste.ccih`. Diego: dT com "Esquema anterior
completo (sem datas)" e um reforço de uns 11 anos atrás.

**Passos**
1. Abra a ficha do **Diego Modelo Costa**, aba **Vacinas**, linha **Difteria e
   tétano (dT / dTpa)**.
2. Registre: **Vacina** Difteria e tétano (dT / dTpa); **Tipo** Dose
   aplicada; **Data** hoje. **Salvar**.
3. Tente registrar de novo: **Tipo** Esquema anterior completo (sem datas),
   com um texto em **Motivo da dispensa**. **Salvar**.

**Resultado esperado:** passo 1, "esquema anterior + 1 dose(s)", "válida até"
uns 10 anos depois do reforço antigo (já passou) e **Vencida**. Passo 2, a
linha vira **Em dia** ("esquema anterior + 2 dose(s)"), "válida até" 10 anos a
partir de hoje, e o histórico chama a dose nova de "Reforço". Passo 3, "Esta
vacina já tem o registro "Esquema anterior completo (sem datas)". Para trocar,
exclua o registro antigo.".

> **★ Mudou nesta versão** — **Antes:** quem tinha o esquema da infância e
> registrava só o reforço ficava "incompleta 1/3", com dose pedida em 60 dias.
> **Agora:** existe o tipo "Esquema anterior completo (sem datas)", que conta
> como esquema completo, e a dose registrada depois é reforço com a validade do
> catálogo (dT: 10 anos). **Como conferir:** passos 1 e 2.

> **Decisão para confirmar (DP-06, CCIH/SESMT)** — o sistema faz assim:
> "Esquema anterior completo" é um registro próprio, um por vacina. Não há uma
> alternativa pronta: diga se o seu setor concorda e, se não, o que esperava.
> Além de marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-23 · Validade de dose aplicada em 29/02 ★

**Pré-condição:** logado como `teste.ccih`, na ficha do **Hugo Ficção
Martins**.

**Passos**
1. Registre: **Vacina** Influenza (gripe); **Tipo** Dose aplicada; **Data**
   `29/02/2024`. **Salvar**.
2. Leia a linha **Influenza (gripe)** e o histórico.

**Resultado esperado:** "válida até **28/02/2025**" (a dose é antiga, então o
status é **Vencida**). Não pode aparecer 01/03/2025.

> **★ Mudou nesta versão** — **Antes:** 29/02 + 12 meses dava 01/03 do ano
> seguinte (e 31/08 + 6 meses dava 02/03). **Agora:** o mês é contado no
> calendário e fica no último dia quando o dia não existe: 28/02. Vale para
> doses registradas ou validadas a partir desta versão. **Como conferir:**
> passo 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-24 · Validar comprovante enviado pelo funcionário

**Pré-condição:** logado como `teste.ccih`. A Ana enviou pelo portal um
comprovante de influenza, ainda não validado.

**Passos**
1. No painel **Vacinas**, confira o selo "validar" na linha da Ana.
2. Abra a ficha da **Ana Teste da Silva**, aba **Vacinas**. No histórico da
   influenza, clique no botão verde de visto (**Validar**).
3. Leia a linha da influenza.

**Resultado esperado:** antes de validar, a influenza aparece **Pendente**
com "validar". Depois, "Comprovante validado." e a influenza passa a **Em
dia**, com validade de 1 ano. (O botão vermelho **Recusar comprovante** apaga o
registro e volta a pedir ao funcionário; não use neste caso.)

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-25 · Solicitar regularização ao funcionário

**Pré-condição:** logado como `teste.rh`. Use um funcionário com acesso ao
portal e vacina pendente (ex.: Bruno).

**Passos**
1. Na ficha do **Bruno Fictício Souza**, aba **Vacinas**, clique em
   **Solicitar regularização de tudo**.
2. No painel **Vacinas**, clique em **Solicitações**.
3. Entre como o Bruno e abra a Minha Área, aba **Vacinas**.

**Resultado esperado:** passo 1, "... solicitação(ões) enviada(s)."; passo 2,
a lista **Solicitações de vacina** mostra as do Bruno com status "Aguardando o
funcionário"; passo 3, a Minha Área lista o que regularizar ("regularizar o
esquema" ou "renovar (vencida/vencendo)").

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-26 · Catálogo de vacinas: calendário por dose e sorologia obrigatória ★

**Pré-condição:** logado como `teste.ccih`. **Não mude valores** do catálogo
neste caso: só abra e salve sem mexer.

**Passos**
1. No painel **Vacinas**, clique em **Catálogo** (ou **Administração** > **RH**
   > **Vacinas (catálogo)**).
2. Na linha **Hepatite B**, leia a coluna **Esquema**.
3. Clique no lápis (**Editar**) da Hepatite B e confira os campos **Dia de
   cada dose, desde a 1ª**, **Mínimo desde a anterior**, **Mínimo desde a
   1ª**, **Sorologia associada** e **Sorologia pós-vacinal obrigatória (vacina
   sem reforço)...**.
4. Clique em **Salvar** sem mudar nada.

**Resultado esperado:** passo 2, "calendário (dias desde a 1ª): 0,30,180 ·
mínimo desde a anterior: 0,30,60 · mínimo desde a 1ª: 0,30,120" e a sorologia
obrigatória. Passo 3, os campos com esses valores, **Sorologia associada**
preenchida (Anti-HBs) e a caixa da sorologia obrigatória marcada. Passo 4,
"Vacina atualizada." e os valores continuam os mesmos. A linha **HPV
(nonavalente)** tem "0,60,180 · ... 0,30,90 · ... 0,30,150".

> **★ Mudou nesta versão** — campos novos do catálogo (migração 022): o
> calendário por dose, os mínimos e a sorologia obrigatória. São eles que
> fazem os casos RH-15 a RH-20 funcionarem; a CCIH e o SESMT podem mudar os
> valores depois (por exemplo, para as semanas do CDC). **Como conferir:**
> passos 2 a 4.

> **Decisão para confirmar (DP-02, CCIH/SESMT)** — o sistema faz assim:
> anti-HBs obrigatório na hepatite B, colhido a partir de 30 dias depois da
> última dose. A alternativa é: desligar no catálogo. Além de marcar OK ou
> Falhou, escreva na observação "confirmo" ou "prefiro a alternativa" e por
> quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-27 · Não respondedor da hepatite B (opcional, longo) ★

**Pré-condição:** logado como `teste.ccih`, na ficha da **Laura Teste Roteiro**
(do RH-05), sem nenhum registro de hepatite B.

**Passos** — registre, um por vez, na Hepatite B:
1. Dose aplicada em `01/01/2025`, depois `01/02/2025`, depois `01/07/2025`.
2. Sorologia (exame) em `01/09/2025`, **Resultado** Não reagente.
3. Dose aplicada em `01/10/2025`, depois `01/11/2025`, depois `01/04/2026`.
4. Sorologia (exame) em `01/06/2026`, **Resultado** Não reagente.
5. Leia a linha **Hepatite B**.

**Resultado esperado:** status **Não respondedor (suscetível)**, sem pedir
nova dose, com a nota "Não respondedor: sorologia não reagente depois de 2
esquemas completos. Suscetível — não aplicar mais doses; em acidente com
material biológico, seguir a conduta pós-exposição.". No painel **Vacinas**, o
quadro **Não respondedor (suscetível)** passa a contar 1.

> **★ Mudou nesta versão** — **Antes:** 6 doses e 2 anti-HBs não reagentes
> ficavam "incompleta 6/3", pedindo dose para sempre; a saída era a dispensa,
> que mostra "Não se aplica" e esconde que a pessoa é suscetível. **Agora:**
> estado próprio, que para de pedir dose e orienta a conduta. **Como
> conferir:** passo 5.

> **Decisão para confirmar (DP-04, CCIH/SESMT)** — o sistema faz assim: "não
> respondedor" = anti-HBs não reagente depois de 2 esquemas completos. A
> alternativa é: outro critério. Além de marcar OK ou Falhou, escreva na
> observação "confirmo" ou "prefiro a alternativa" e por quê (o resultado
> esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

### RH-51 · Decisão: anti-HBs reagente antes do fim do esquema

**Pré-condição:** logado como `teste.ccih`, na ficha da **Elisa Amostra
Rocha**, **depois** do RH-19 e do RH-20 (hepatite B com 2 doses que contam,
**Esquema incompleto**).

**Passos**
1. Registre: **Vacina** Hepatite B; **Tipo** Sorologia (exame); **Data** hoje;
   **Resultado** Reagente (imune). **Salvar**.
2. Leia a linha **Hepatite B**.

**Resultado esperado:** passo 1, "Registro de vacina salvo."; passo 2, a linha
passa a **Em dia** com "Sorologia dd/mm/aaaa: reagente (imune)", mesmo com o
esquema de 3 doses incompleto.

> **Decisão para confirmar (DP-01, CCIH/SESMT)** — não mudou nesta versão: um
> anti-HBs reagente **em qualquer momento** deixa a hepatite B "Em dia", mesmo
> feito antes da última dose (é também como se registra a imunidade natural).
> A alternativa é aceitar o reagente só depois do fim do esquema, quando há
> doses registradas. Na observação, escreva "confirmo" ou "prefiro a
> alternativa" e por quê.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Perfil RH: rotinas (vencimentos, férias, escalas, agenda, treinamentos, comunicados)

### RH-28 · Vencimentos e evento na agenda

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. No menu, clique em **Vencimentos**.
2. Confira a lista e o filtro **Status** (Válido, Próximo do Vencimento,
   Vencido).
3. Clique em **Novo Vencimento**. Escolha o funcionário **João Protótipo
   Dias**, o tipo **Treinamento**, um título `Reciclagem de teste`, e uma data
   de vencimento daqui a 10 dias. Salve.
4. Abra **Agenda**.

**Resultado esperado:** a página **Vencimentos e Obrigações** lista o
"Certificado de brigada" do Diego **Vencido**, o "ASO periódico" do João
"Vence em ..." e a "Anuidade do conselho" da Carla **Válido** (vence em
28/02/2027). O passo 3 grava o vencimento novo. O passo 4 mostra o evento
"Vencimento: Reciclagem de teste" na data, sem erro.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-29 · Férias: lista e o período aquisitivo de 29/02 ★

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. No menu, clique em **Férias**.
2. Confira as férias da **Gabriela Demo Alves** (29/02/2028 a 14/03/2028,
   **Solicitada**), da **Ana** (**Aprovada**) e do **João** (29/02/2024 a
   29/03/2024, **Concluída**).
3. No menu, clique em **Solicitações** e leia a linha de férias da Gabriela.

**Resultado esperado:** no passo 3 aparece "Gozo: 29/02/2028 a 14/03/2028 (15
dias) · aquisitivo **28/02/2027** – 29/02/2028 · férias: Solicitada".

> **★ Mudou nesta versão** — **Antes:** férias pedidas pelo portal começando
> em 29/02, sem o período aquisitivo informado, gravavam o início do período em
> **01/03** do ano anterior. **Agora:** 28/02. **Como conferir:** passo 3; o
> pedido novo é testado no RH-38.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-30 · Solicitações: aprovar as férias pedidas pelo portal

**Pré-condição:** logado como `teste.rh`. Faça depois do RH-38 (o pedido novo
da Gabriela) ou use o pedido de 29/02/2028.

**Passos**
1. Em **Solicitações**, na linha das férias da Gabriela, clique no visto verde
   (**Aprovar (aprova as férias)**).
2. Abra **Férias**.
3. Entre como a Gabriela e abra a Minha Área, aba **Férias**.

**Resultado esperado:** passo 1, "Solicitação aprovada."; passo 2, as férias
aparecem **Aprovada**; passo 3, em **Minhas férias** o status é "Aprovada", com
"por Teste RH (perfil fictício) em ...".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-31 · Escalas de plantão

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. No menu, clique em **Escalas**.
2. Em **Departamento**, escolha **Enfermagem**.
3. A página mostra **uma semana por vez**. Use as setas (‹ e ›) ao lado das
   datas da semana para ir até a última semana do mês e confira os plantões,
   inclusive nos dias 29, 30 e 31 (quando existirem).
4. Em **Adicionar escala**, escolha o funcionário **João Protótipo Dias**, uma
   data livre deste mês, **Inicio** 07:00, **Fim** 19:00 e o **Template**
   "12x36 Dia". Salve.

**Resultado esperado:** a página **Escalas de Plantao** lista Ana, Carla, Elisa
e João em 12x36 Dia e 12x36 Noite, com os dias passados como **Realizado** e os
futuros como **Agendado**; há plantões nos últimos dias do mês. O plantão novo
aparece na lista.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-32 · Escala mensal e impressão ★

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. Em **Escalas**, clique em **Escala mensal (lista de presença)**, com
   **Setor** Enfermagem.
2. Confira as colunas dos dias do mês (até o 30 ou 31, conforme o mês).
3. No campo **Mês**, escolha o mês que vem e clique em **Ver**. Volte com
   **Este mês**.
4. No campo **Mês**, tente digitar um ano com 2 dígitos (ex.: `27`) e clique
   em **Ver**.
5. Clique em **Imprimir** e salve como PDF.

**Resultado esperado:** a **Escala mensal** mostra uma coluna por dia com a
letra do dia da semana e as colunas finais **P** e **F**. O mês que vem também
tem plantões. No passo 4 o navegador não aceita o ano com 2 dígitos. O PDF sai
com todos os dias do mês na largura da folha.

> **★ Mudou nesta versão** — **Antes:** um mês forjado (ou com ano de 2
> dígitos) caía em 01/1970 ou num ano 0027. **Agora:** o mês só aceita ano de
> 4 dígitos a partir de 1900, e o campo avisa no navegador. **Como conferir:**
> passo 4.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-33 · Agenda do RH

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. No menu, clique em **Agenda**.
2. Clique num evento (ex.: "Reunião de equipe da enfermagem" ou "Integração de
   novos colaboradores", no último dia do mês).
3. Clique em **Novo Compromisso**, preencha **Título** `Reunião de teste`,
   **Tipo**, **Data** amanhã, **Hora Início** 14:00 e **Hora Fim** 15:00 e
   clique em **Cadastrar**.

**Resultado esperado:** o calendário mostra os eventos semeados (treinamento
NR-32, reunião, vencimento do ASO do João, integração no último dia do mês).
O passo 2 abre uma janela com o **título do evento** no alto e Data,
Funcionário, Tipo (por exemplo "Reunião") e Descrição. O passo 3 grava e o
evento aparece amanhã.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-34 · Treinamentos (catálogo)

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. No menu, clique em **Treinamentos**.
2. Em **Adicionar ao catalogo**, preencha **Titulo** `Treinamento de teste`,
   **Categoria** `Teste`, **Horas** `2`, **Validade (meses)** `6` e clique no
   botão de mais (+).

**Resultado esperado:** o **Catalogo de Treinamentos** lista "Higienização das
mãos" (12 meses) e "NR-32 — Segurança em serviços de saúde" (6 meses) e passa
a ter o treinamento novo, com "Treinamento adicionado ao catalogo.".

Observação para quem testa: a correção da validade do treinamento (31/08 + 6
meses = 28 ou 29/02) não tem como ser vista nesta versão, porque nenhuma tela
registra a conclusão de um treinamento do catálogo nem lista as conclusões; as
conclusões do NR-32 do ambiente existem só no banco.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-35 · Aniversariantes e cartaz A4

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. No menu, clique em **Aniversariantes**.
2. Em **Mês**, escolha **Dezembro** e clique em **Filtrar**; depois
   **Fevereiro**.
3. Clique em **Exportar A4 (imprimir/PDF)** e salve como PDF.

**Resultado esperado:** em dezembro aparece a Gabriela Demo Alves (31/12); em
fevereiro, a Carla Exemplo Lima (29/02). O A4 sai numa folha, com os nomes e as
datas.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-36 · Comunicados com o editor de texto ★

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. No menu, clique em **Comunicados** e em **Novo comunicado**.
2. **Título** `Comunicado de teste`; **Tipo** Informativo; **Resumo** `Teste do
   editor`.
3. Em **Corpo do comunicado**, escreva `Texto com cor e fundo`. Selecione o
   texto e, na barra do editor, escolha uma cor de letra e uma cor de fundo
   (marca-texto). Depois, com o cursor parado no fim da linha, clique em
   **negrito** sem digitar nada.
4. Deixe **Publicar agora** marcado e **Enviar por e-mail ao publicar**
   desmarcado. Clique em **Salvar comunicado**.
5. Abra o comunicado (**Ler completo**), clique em **Editar** e em **Salvar
   alterações** sem mexer (na edição o botão se chama **Salvar alterações**).
   Repita três vezes.

**Resultado esperado:** o comunicado aparece na lista e na Minha Área dos
funcionários. Depois das três reaberturas, o texto continua com a mesma cor de
letra e de fundo, sem espaço ou caractere a mais no fim da linha. Na barra do
editor, as listas de fonte e de tamanho começam por **Padrão**, que fica
marcado onde o texto não tem fonte ou tamanho próprio (antes o tamanho
mostrava "8pt").

> **★ Mudou nesta versão** — o editor de texto dos Comunicados é o mesmo da
> Intranet e de Documentos. **Antes:** a cada abertura ele reescrevia a ordem
> da cor e do fundo (e um marcador invisível do cursor podia ser gravado e
> virar espaço na reabertura). **Agora:** abrir e salvar sem mexer não muda o
> conteúdo. Nos Comunicados não há histórico de versões; o efeito visível é o
> texto continuar igual. **Como conferir:** passo 5.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Perfil funcionário: Minha Área

### RH-37 · Minha Área do funcionário

**Pré-condição:** Bruno, `000.000.002-72` / `Teste@2026` (se o RH-11 já foi
feito, a senha dele é `10071990` e ele troca no primeiro acesso).

**Passos**
1. Entre como o Bruno e clique no cartão **RH**.
2. Passe pelas abas **Início**, **Férias**, **Solicitações**, **Comunicados**,
   **Pesquisas**, **Brindes**, **Vacinas** e **Denúncias**.

**Resultado esperado:** o RH abre direto na Minha Área, com o nome "Bruno
Fictício Souza" e as abas acima. O menu lateral não mostra Funcionários,
Vacinas do RH etc. Em **Vacinas**, a influenza aparece **Em dia** e as outras
como pendentes.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-38 · Férias começando em 29/02 pedidas pelo portal ★

**Pré-condição:** Gabriela, `000.000.007-87` / `31121991` (troca obrigatória
no primeiro acesso: troque para uma senha só de testes e anote).

**Passos**
1. Entre como a Gabriela, troque a senha e abra **RH** > aba **Férias**.
2. Em **Minhas férias**, leia a coluna **Aquisitivo** do pedido de 29/02/2028.
3. Em **Solicitar férias**, deixe **Período aquisitivo — início** e **Período
   aquisitivo — fim** em branco. Em **Início das férias**, `29/02/2032`; em
   **Fim das férias**, `14/03/2032`. Clique em **Enviar solicitação ao RH**.
4. Leia a nova linha em **Minhas férias**.

**Resultado esperado:** passo 2, "28/02/2027 – 29/02/2028". Passo 3, "Solicitação
de férias enviada para aprovação do RH."; **Dias de gozo** mostra 15. Passo 4,
a coluna **Aquisitivo** mostra **28/02/2031** – 29/02/2032 e o status
"Solicitada".

> **★ Mudou nesta versão** — **Antes:** sem o período aquisitivo informado, o
> início era o gozo menos 1 ano pelo calendário errado: gozo em 29/02 gravava
> **01/03** do ano anterior. **Agora:** 28/02. **Como conferir:** passo 4.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-39 · Férias repetidas ou no passado são recusadas

**Pré-condição:** logado como Gabriela (RH-38).

**Passos**
1. Peça férias de `29/02/2028` a `14/03/2028` de novo.
2. Peça férias começando ontem.
3. Peça 31 dias seguidos.

**Resultado esperado:** passo 1, "Você já possui férias (solicitadas ou
aprovadas) nesse período."; passo 2, o navegador não deixa escolher data
passada (ou "As férias não podem começar em data passada."); passo 3, "O
período não pode exceder 30 dias.".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-40 · Solicitação ao RH pela Minha Área

**Pré-condição:** Bruno logado; depois `teste.rh`.

**Passos**
1. Como Bruno, na aba **Solicitações**, em **Nova solicitação**, escolha
   **Tipo** Declaração, **Assunto** `Declaração de vínculo (teste)` e um texto
   em **Detalhes**. Clique em **Enviar**.
2. Como `teste.rh`, abra **Solicitações** e responda a do Bruno (visto verde
   **Aprovar**).
3. Como Bruno, volte à aba **Solicitações**.

**Resultado esperado:** passo 1, "Solicitação enviada ao RH." e a solicitação
em **Minhas solicitações**; passo 2, "Solicitação aprovada."; passo 3, a
solicitação aparece aprovada. O sino do Bruno pode avisar da resposta.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-41 · Comunicado na Minha Área

**Pré-condição:** Bruno logado.

**Passos**
1. Na aba **Comunicados** (com o número de não lidos), clique em **Ler** no
   "Bem-vindo(a) ao ambiente de testes".
2. Volte à Minha Área.

**Resultado esperado:** o comunicado abre completo; ao voltar, o número de não
lidos diminui. O comunicado do RH-36, se feito, também aparece.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-42 · Enviar comprovante de vacina pela Minha Área

**Pré-condição:** Bruno logado. Tenha à mão uma imagem qualquer **sem dado
pessoal** (por exemplo, uma foto de uma folha em branco).

**Passos**
1. Na aba **Vacinas**, em **Enviar comprovante de vacina**, escolha **Vacina**
   COVID-19 (vacina atualizada), **Data da aplicação** uma data da semana
   passada e anexe a imagem em **Comprovante (foto do cartão ou PDF)**.
   Clique em **Enviar para o RH**.
2. Tente enviar outro sem anexo, e outro com data de amanhã.
3. Como `teste.ccih`, abra a ficha do Bruno e valide o comprovante (RH-24).

**Resultado esperado:** passo 1, "Comprovante enviado. O RH vai validar o
registro." e a vacina mostra "comprovante enviado, aguardando validação do
RH". Passo 2, "Anexe o comprovante (foto do cartão/carteira ou PDF)." e "Informe
a vacina e a data de aplicação (não pode ser futura)." (ou o navegador já
impede a data futura). Passo 3, a COVID-19 do Bruno fica **Em dia**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-44 · Canal de denúncias anônimo

**Pré-condição:** Bruno logado; depois `admin` (o único perfil do ambiente com
acesso às denúncias, como a comissão de ética). Escreva só texto inventado.

**Passos**
1. Como Bruno, na aba **Denúncias**, preencha **Categoria**, **Assunto** e um
   **Relato** inventado com pelo menos 20 caracteres. Deixe **Quer se
   identificar? (opcional)** em branco. Marque "Li como o canal funciona e vou
   guardar o protocolo e a chave." e clique em **Enviar denúncia**.
2. Anote o **Protocolo** e a **Chave de acompanhamento** numa folha só de
   testes.
3. Saia do portal e abra o endereço do ambiente terminando em
   `index.php?m=rh&page=complaint_track`. Digite o protocolo e a chave e
   clique em **Consultar**.
4. Como `admin`, abra **RH** > **Denúncias** e abra a denúncia.
5. Saia do portal de novo, volte à consulta do passo 3 (protocolo e chave),
   escreva uma resposta inventada no campo "Acrescentar informações ou
   responder à comissão" e clique em **Enviar**.
6. Como `admin`, abra **RH** > **Denúncias**, confira a linha da denúncia e
   abra a denúncia.

**Resultado esperado:** passo 1, a página mostra o protocolo (DEN-...) e a
chave; passo 3, a consulta sem login mostra o protocolo, a situação ("Nova"),
a categoria, o assunto e a conversa (o texto do relato não é repetido ali);
passo 4,
a página **Canal de denúncias** diz que as denúncias são anônimas por
construção, e a denúncia **não mostra** quem abriu (nem nome, nem usuário, nem
endereço de internet). Enviar sem marcar a caixa dá "Confirme que leu como o
canal funciona antes de enviar.". Passo 5, aparece "Mensagem enviada à
comissão." e a resposta entra na conversa como **"Você · dd/mm/aaaa"**, só
com a data, **sem a hora**. Passo 6, na lista, a denúncia tem o selo vermelho
com um balão (parando o mouse em cima: "Mensagem do denunciante aguardando
resposta da comissão"); dentro dela, a resposta aparece como **"Denunciante ·
dd/mm/aaaa"**, também sem a hora (as mensagens da comissão continuam com data
e hora), e nada mostra quem respondeu. A hora é cortada de propósito: o
horário exato poderia ser cruzado com outros registros e dizer quem
denunciou.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Outros perfis e o que não deve acontecer

### RH-45 · Enfermagem: escalas e agenda só para consulta

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**
1. Abra o RH pelo menu lateral (itens **Escalas** e **Agenda**).
2. Em **Escalas**, escolha **Enfermagem** e abra **Escala mensal (lista de
   presença)**.
3. Abra **Agenda**.

**Resultado esperado:** o menu do RH mostra só **Escalas** e **Agenda**. A
escala aparece, mas sem o quadro **Adicionar escala**; a escala mensal tem
**Imprimir**. A agenda mostra os eventos, sem o botão **Novo Compromisso**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-46 · CCIH: funcionários só para consulta, vacinas para registrar

**Pré-condição:** logado como `teste.ccih`.

**Passos**
1. Abra **Funcionários** pelo menu do RH.
2. Abra a ficha do Fábio.
3. Tente `index.php?m=rh&page=employees&action=create` pela barra de
   endereço.

**Resultado esperado:** o menu do RH mostra **Funcionários**, **Vacinas** e
**Configurações do módulo**. A lista não tem **Novo Funcionário** nem **Exportar CSV**; a ficha não tem
**Editar**, mas tem **Registrar dose / dispensa / sorologia / esquema
anterior**. O passo 3 mostra **Acesso negado**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-47 · Não deve acontecer: funcionário abre telas do RH pela URL

**Pré-condição:** logado como Bruno.

**Passos**
1. Pela barra de endereço, abra `index.php?m=rh&page=employees`.
2. Repita com `index.php?m=rh&page=vaccines`, `index.php?m=rh&page=dashboard`
   e `index.php?m=rh&page=complaints`.
3. Abra `index.php?m=rh&page=employees&action=show&id=1` (a ficha da Ana).

**Resultado esperado:** todas mostram **Acesso negado** ("Você não tem
permissão para esta ação. Solicite ao administrador."). Nenhum dado de outro
funcionário aparece.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-48 · Não deve acontecer: o RH abre as denúncias

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. Abra `index.php?m=rh&page=complaints` pela barra de endereço.

**Resultado esperado:** **Acesso negado**. As denúncias ficam fora do perfil do
RH de propósito (a denúncia pode ser sobre o próprio RH); só a comissão de
ética (no ambiente, o `admin`) vê.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-49 · Cartão RH para quem não tem o painel ★

**Pré-condição:** contas `teste.enfermagem` e `teste.ccih`.

**Passos**
1. Entre como `teste.enfermagem` e clique no cartão **RH** do Início.
2. Entre como `teste.ccih` e clique no cartão **RH** do Início.

**Resultado esperado:** passo 1, abre **Escalas de Plantao** (o primeiro item do
menu do RH desse perfil); passo 2, abre **Funcionários**. Em nenhum dos dois
aparece "Acesso negado".

> **★ Mudou nesta versão** — defeito antigo, achado durante a preparação desta
> versão de testes. **Antes:** o RH abria sempre pelo Dashboard; quem não tinha
> o Dashboard nem a Minha Área (a CCIH com as vacinas, a enfermagem com escalas
> e agenda) clicava no cartão RH e recebia "Acesso negado" ("Você não tem
> permissão para esta ação. Solicite ao administrador."), com o menu do RH ao
> lado. **Agora:** o RH abre na primeira tela do menu que a pessoa pode usar.
> **Como conferir:** passos 1 e 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### RH-50 · Minha Área no celular ★

**Pré-condição:** celular com o navegador; Bruno.

**Passos**
1. Entre como o Bruno no celular e abra **RH**.
2. Passe pelas abas da Minha Área.
3. Na aba **Vacinas**, toque em **Comprovante (foto do cartão ou PDF)**: o
   celular oferece a câmera. Fotografe uma folha em branco e envie.

**Resultado esperado:** a página não rola para o lado (o nome do hospital no
alto quebra em duas linhas se precisar); as abas cabem na tela (ou rolam para
o lado dentro da faixa delas); os formulários dá para preencher com o dedo; o
envio pela câmera funciona com a mesma mensagem do RH-42.

> **★ Mudou nesta versão** — **Antes:** com um nome de hospital comprido, o
> nome no alto não quebrava linha e a página inteira ficava mais larga que o
> celular (rolava para o lado). **Agora:** o nome quebra e a página cabe na
> tela (vale também para as páginas públicas de vagas, privacidade e
> acompanhamento de denúncia). **Como conferir:** passo 1.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Mudanças desta versão sem caso pela tela

Para o testador saber que existem, mas não tem como conferir pela tela:

- **Validade do treinamento** (31/08 + 6 meses = 28 ou 29/02) e o evento
  "Vencimento" na agenda sem erro: nenhuma tela registra conclusão de
  treinamento do catálogo nesta versão (ver RH-34).
- **Dose com data 0000-00-00** (só aparece em dado gravado à mão no banco):
  a vacina com reforço passa a "Vencida" com "Data da última dose inválida:
  corrija o registro.".
- **Data inválida forjada** (enviada sem passar pelo navegador): o RH trata
  como data não informada. No uso normal o navegador bloqueia antes (RH-06).
- **Agenda do RH:** a página pedia ao CDN um arquivo de estilo que não existe
  (um erro escondido a cada abertura, sem efeito na tela). O pedido foi
  tirado; a agenda continua igual (RH-33).
- **Departamentos com nome repetido:** o caso está no roteiro da
  Administração (ADM-31), porque os departamentos ficam em Administração > RH.
