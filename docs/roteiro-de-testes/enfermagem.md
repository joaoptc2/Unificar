# Roteiro de testes — Enfermagem (Busca Fonada da CCIH)

Versão para testes de 09/12/2026. Para a enfermagem que faz as ligações e para
a CCIH. Não é preciso saber programar.

Este roteiro cobre o módulo **Enfermagem**: a **Busca Fonada** (vigilância
pós-alta de infecção de sítio cirúrgico): painel, lista de pacientes,
cadastro de cirurgia, tentativas de ligação, questionário de 30 dias,
retornos de 60 e 90 dias (cirurgia com prótese), avaliação da CCIH,
relatório e impressão, roteiro da ligação, importação e listas. As escalas e
a agenda que a enfermagem consulta no RH estão no roteiro do RH (`rh.md`,
RH-45).

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes. A senha
  de teste é `Teste@2026` e só existe no ambiente de testes.
- **Pacientes fictícios:** todos os pacientes ("Paciente Fictício 01" a "07"),
  médicos e telefones são inventados. **Nunca digite o nome, o telefone ou
  qualquer dado de um paciente de verdade**, nem nas observações. Para
  cadastrar, use nomes como "Paciente Fictício 90".
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata, a tela e o horário). Informe o ID do caso ao relatar.
- **★ Mudou nesta versão:** casos que conferem uma correção desta versão. O
  quadro diz como era antes, como deve ser agora e como conferir.
- **Datas:** as cirurgias do ambiente têm datas contadas a partir do dia em
  que a TI criou o ambiente ("há 10 dias", "há 65 dias"). O roteiro diz como
  achar a data na ficha. As datas aceitas vão do ano 2000 ao ano que vem.
- **Casos que mudam dados:** os casos gravam ligações e questionários nas
  fichas fictícias. Faça na ordem do roteiro; para repetir do zero, peça à TI
  para **zerar o ambiente**.

### Contas usadas neste roteiro

| Login | Perfil | O que pode na Busca Fonada |
|---|---|---|
| `teste.enfermagem` | Operador | Ver painel, pacientes, relatório e roteiro; cadastrar cirurgias; registrar ligações e questionários; imprimir o relatório. **Não** classifica (avaliação da CCIH), não importa planilha e não mexe nas listas |
| `teste.ccih` | CCIH | Tudo do operador e mais: **Avaliação da CCIH**, **Importar** e **Listas** |
| `teste.rh` | Sem Enfermagem | Não deve abrir o módulo |

A senha de todos é `Teste@2026`.

### Pacientes do ambiente (fictícios)

| Paciente | Cirurgia | Prótese | Situação inicial |
|---|---|---|---|
| Paciente Fictício 01 | há 10 dias | não | **Aguardando 30 dias**, sem contato |
| Paciente Fictício 02 | há 35 dias | não | Contato feito há 4 dias, tudo "não": **Sem queixas** |
| Paciente Fictício 03 | há 33 dias | não | Contato com febre, vermelhidão, dor e secreção clara: **AVISAR CCIH** |
| Paciente Fictício 04 | há 65 dias | **sim** | Contato de 30 dias sem queixas; no **retorno de 60 dias** relatou sinais: **AVISAR CCIH** |
| Paciente Fictício 05 | há 45 dias | não | Febre, pus, antibiótico; já classificado pela CCIH (ISC superficial, notificado): **AVISAR CCIH** |
| Paciente Fictício 06 | há 31 dias | não | Uma tentativa "não atendeu": **Em andamento** |
| Paciente Fictício 07 | há 95 dias | **sim** | Contatos de 30, 60 e 90 dias feitos, sem infecção: **Sem queixas** |

Atenção: alguns procedimentos do ambiente têm "PRÓTESE" no nome mas estão
cadastrados **sem** prótese (Paciente 02 e 06). Isso é do dado fictício, não
do sistema; o que vale é o campo **Colocou prótese/implante?** da cirurgia.

## Lista dos casos

| ID | Caso | Perfil | ★ |
|---|---|---|---|
| ENF-01 | Painel da Busca Fonada | teste.enfermagem | |
| ENF-02 | Lista de pacientes e filtros | teste.enfermagem | |
| ENF-03 | Ficha do paciente | teste.enfermagem | |
| ENF-04 | Cadastrar cirurgia | teste.enfermagem | |
| ENF-05 | Datas impossíveis no cadastro da cirurgia | teste.enfermagem | ★ |
| ENF-06 | Editar cirurgia | teste.enfermagem | |
| ENF-07 | Registrar tentativa sem sucesso | teste.enfermagem | |
| ENF-08 | Três tentativas sem sucesso: não localizado | teste.enfermagem | |
| ENF-09 | Tentativa não aceita "Atendeu" nem "WhatsApp" | teste.enfermagem | ★ |
| ENF-10 | Questionário de 30 dias completo | teste.enfermagem | |
| ENF-11 | Questionário com pergunta sem resposta | teste.enfermagem | ★ |
| ENF-12 | Sinais no questionário viram AVISAR CCIH | teste.enfermagem | ★ |
| ENF-13 | Questionário antes do 30º dia não encerra a vigilância | teste.enfermagem | ★ |
| ENF-14 | Questionário antes do 30º dia depois de o contato já ter sido feito | teste.enfermagem | ★ |
| ENF-15 | Óbito relatado na ligação | teste.enfermagem | ★ |
| ENF-16 | Paciente recusou ou cadastro duplicado | teste.enfermagem | ★ |
| ENF-17 | Data da ligação fora do período | teste.enfermagem | ★ |
| ENF-18 | Ligação para cirurgia marcada no futuro | teste.enfermagem | ★ |
| ENF-19 | Sinais no retorno de 60 dias viram AVISAR CCIH | teste.enfermagem | ★ |
| ENF-20 | Retorno de 60/90 dias sem conseguir falar | teste.enfermagem | ★ |
| ENF-21 | Retorno de 90 dias registrado antes do 90º dia | teste.enfermagem | |
| ENF-22 | Cirurgia sem prótese não tem retornos | teste.enfermagem | ★ |
| ENF-23 | Avaliação da CCIH | teste.ccih | |
| ENF-24 | Operador não preenche a avaliação da CCIH | teste.enfermagem | |
| ENF-25 | Relatório de indicadores e impressão | teste.enfermagem | ★ |
| ENF-26 | Roteiro da ligação | teste.enfermagem | |
| ENF-27 | Importar cirurgias de planilha | teste.ccih | ★ |
| ENF-28 | Listas de procedimentos e médicos | teste.ccih | |
| ENF-29 | Excluir cirurgia (cadastro repetido) | teste.enfermagem | |
| ENF-30 | Não deve acontecer: operador abre Importar e Listas pela URL | teste.enfermagem | |
| ENF-31 | Não deve acontecer: perfil sem Enfermagem abre o módulo | teste.rh | |
| ENF-32 | Busca Fonada no celular (ligar pelo telefone) | teste.enfermagem | |

---

## Perfil operador (`teste.enfermagem`): uso do dia a dia

### ENF-01 · Painel da Busca Fonada

**Pré-condição:** logado como `teste.enfermagem`, ambiente recém-zerado.

**Passos**
1. No Início, clique no cartão **Enfermagem**.

**Resultado esperado:** abre **Painel — Busca Fonada** com o botão **Nova
cirurgia** e os quadros **Ligar (30 dias)** 0, **Em andamento** 1, **Aguardando
30 dias** 1, **Avisar CCIH** 3, **Retornos vencidos** 0 e **Não localizados** 0.
Embaixo: **Ligações do dia (30 dias)** (Paciente Fictício 06, Em andamento),
**Avisar CCIH** (Pacientes 03, 04 e 05) e **Retornos 60/90 vencidos**. O menu
lateral **Busca Fonada da CCIH** tem **Painel**, **Pacientes**, **Relatório** e
**Roteiro** (sem Importar e Listas).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-02 · Lista de pacientes e filtros

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**
1. No menu, clique em **Pacientes**.
2. Em **Alerta**, escolha **Avisar CCIH** e clique em **Filtrar**.
3. Clique em **Limpar**. Em **Prótese**, escolha **Com prótese** e filtre.
4. Em **Buscar**, digite `Fictício 06` e filtre.
5. No painel, clique no quadro **Avisar CCIH**.

**Resultado esperado:** a página **Pacientes (7)** tem as colunas Paciente,
Cirurgia, Procedimento, Status e Alerta. Passo 2: Pacientes 03, 04 e 05. Passo
3: Pacientes 04 e 07. Passo 4: só o Paciente 06. Passo 5: a mesma lista do
passo 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-03 · Ficha do paciente

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**
1. Em **Pacientes**, clique no **Paciente Fictício 06**.
2. Confira a ficha.

**Resultado esperado:** a ficha mostra o nome, **Editar**, o status **Em
andamento**, o telefone (que é um link para ligar), a data da cirurgia e
**Ligar a partir de** (cirurgia + 30 dias), o quadro **Tentativas** (1, com a
fase D30) com o formulário de tentativa ("Não conseguiu falar? Registre a
tentativa. Se falou, use o questionário ao lado."), o **Questionário de 30
dias** com as 7 perguntas e a **Avaliação da CCIH** (só leitura para o
operador). O botão **Excluir cirurgia** aparece no fim.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-04 · Cadastrar cirurgia

**Pré-condição:** logado como `teste.enfermagem`. Use só dados fictícios.

**Passos**
1. No painel, clique em **Nova cirurgia**.
2. Preencha **Data da cirurgia \*** hoje, **Paciente \*** `Paciente Fictício
   90`, **Médico \*** um dos fictícios, **Celular (com DDD)** `00900000090`,
   **Procedimento \*** "RECONSTRUÇÃO MAMÁRIA" e marque **Colocou
   prótese/implante?**. Clique em **Cadastrar**.
3. Tente cadastrar outra sem **Paciente** e sem **Procedimento**.

**Resultado esperado:** passo 2, "Cirurgia cadastrada. Registre as ligações
quando chegar o prazo." e abre a ficha nova, com prótese e vigilância de 90
dias (aparecem os quadros **Retorno de 60 dias** e **Retorno de 90 dias**).
Passo 3, o navegador pede os campos (ou aparecem "Informe o nome do paciente."
e "Escolha o procedimento.").

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-05 · Datas impossíveis no cadastro da cirurgia ★

**Pré-condição:** logado como `teste.enfermagem`, em **Nova cirurgia**.

**Passos**
1. Em **Data da cirurgia \***, digite dia e mês e, no ano, só `26`.
2. Tente uma data **depois do ano que vem** (ex.: 01/01/2030).
3. Tente uma data antes de 2000 (ex.: 01/01/1999).

**Resultado esperado:** em todos, o navegador não deixa cadastrar (avisa que o
valor deve estar entre 01/01/2000 e o fim do ano que vem). Se de algum jeito a
data chegar ao sistema, a mensagem é "Data da cirurgia inválida (...): confira
o dia, o mês e o ano com 4 dígitos (de 2000 a <ano que vem>)." e nada é
gravado.

> **★ Mudou nesta versão** — **Antes:** "0026-12-07" era gravado como está,
> "20226-12-07" virava 2006, "30/02" virava 02/03, "01/02/2027" virava 2 de
> janeiro, e a importação aceitava "01/12/2062" (a cirurgia ficava
> "aguardando" por décadas). **Agora:** uma regra só para todas as datas da
> Busca Fonada: dia de calendário real, ano de 2000 ao ano que vem. **Como
> conferir:** passos 1 a 3.

> **Decisão para confirmar (DP-11, CCIH)** — o sistema faz assim: a data da
> cirurgia vai até o fim do ano que vem; contato, tentativa, retorno e
> diagnóstico ficam entre a cirurgia e hoje. Não há uma alternativa pronta:
> diga se o seu setor concorda e, se não, o que esperava. Além de marcar OK ou
> Falhou, escreva na observação "confirmo" ou "prefiro a alternativa" e por
> quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-06 · Editar cirurgia

**Pré-condição:** logado como `teste.enfermagem`, com a cirurgia do ENF-04.

**Passos**
1. Na ficha do Paciente Fictício 90, clique em **Editar**.
2. Mude o **Celular** para `00900000091` e salve.

**Resultado esperado:** "Cirurgia atualizada." e o telefone novo na ficha.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-07 · Registrar tentativa sem sucesso

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 06** (1 tentativa).

**Passos**
1. No formulário de tentativa, deixe **Data** em hoje, escolha **Resultado**
   "CAIXA POSTAL", escreva em **Observação (opcional)** `Teste de tentativa` e
   clique em **Registrar tentativa**.

**Resultado esperado:** "Tentativa registrada."; **Tentativas** passa a 2 e o
status continua **Em andamento**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-08 · Três tentativas sem sucesso: não localizado

**Pré-condição:** logado como `teste.enfermagem`, na ficha do Paciente
Fictício 06 (2 tentativas depois do ENF-07).

**Passos**
1. Registre mais uma tentativa "NÃO ATENDEU".
2. Volte ao **Painel**.

**Resultado esperado:** a ficha passa a **Não localizado** (3 tentativas sem
sucesso); no painel, **Não localizados** passa a 1 e **Em andamento** a 0.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-09 · Tentativa não aceita "Atendeu" nem "WhatsApp" ★

**Pré-condição:** logado como `teste.enfermagem`, numa ficha com o formulário
de tentativa (ex.: Paciente Fictício 90).

**Passos**
1. Abra a lista **Resultado** do formulário de tentativa.

**Resultado esperado:** a lista só tem resultados sem sucesso: NÃO ATENDEU,
CAIXA POSTAL, NÚMERO INCORRETO, PACIENTE DESLIGOU, PACIENTE RECUSOU, PACIENTE
DUPLICADO e PACIENTE FALECEU. Não tem "ATENDEU" nem "WhatsApp".

> **★ Mudou nesta versão** — **Antes:** a tentativa aceitava "ATENDEU" ou
> "WhatsApp" e fechava o contato de 30 dias sem nenhuma resposta (o paciente
> saía da fila e nunca recebia alerta). **Agora:** quem falou com o paciente
> preenche o questionário; se alguém forçar o envio, aparece "Conseguiu falar
> com o paciente? Preencha o questionário de 30 dias ao lado.". **Como
> conferir:** passo 1.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-10 · Questionário de 30 dias completo

**Pré-condição:** logado como `teste.enfermagem`. Use uma cirurgia com mais de
30 dias e sem contato. Se o ambiente não tiver (o Paciente 06 já ficou não
localizado), cadastre uma: **Data da cirurgia** 40 dias atrás, `Paciente
Fictício 91`, sem prótese.

**Passos**
1. Na ficha, no **Questionário de 30 dias**, deixe **Data do contato** em
   hoje, **Como falou** "Atendeu (telefone)" e responda as 7 perguntas com
   "Não" (secreção "NÃO", voltou ao médico "NÃO").
2. Clique em **Salvar questionário**.

**Resultado esperado:** "Questionário de 30 dias registrado. Confira o
alerta."; status **Contato realizado**, alerta **Sem queixas**, e o selo
"Contato em <data>".

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-11 · Questionário com pergunta sem resposta ★

**Pré-condição:** logado como `teste.enfermagem`, numa ficha sem contato (ex.:
Paciente Fictício 01).

**Passos**
1. No questionário, responda só a pergunta **1. Febre ≥ 37,8 °C** e deixe as
   outras em "—".
2. Clique em **Salvar questionário**.

**Resultado esperado:** o navegador pede as respostas que faltam, ou aparece
"Responda as 7 perguntas do questionário antes de salvar. Se a ligação caiu,
registre uma tentativa (PACIENTE DESLIGOU)."; nada é gravado.

> **★ Mudou nesta versão** — **Antes:** o questionário salvo com perguntas em
> "—" virava "Sem queixas" sem ninguém ter perguntado. **Agora:** as 7 são
> obrigatórias (regra que a CCIH pode mudar). **Como conferir:** passo 2.

> **Decisão para confirmar (DP-08, CCIH)** — o sistema faz assim: as 7
> respostas do questionário de 30 dias são obrigatórias. A alternativa é:
> `enf.questionario_exige_todas = 0` aceita resposta parcial. Além de marcar
> OK ou Falhou, escreva na observação "confirmo" ou "prefiro a alternativa" e
> por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-12 · Sinais no questionário viram AVISAR CCIH ★

**Pré-condição:** logado como `teste.enfermagem`. Uma cirurgia com mais de 30
dias e sem contato (cadastre `Paciente Fictício 92`, cirurgia 35 dias atrás,
sem prótese).

**Passos**
1. Preencha o questionário com **2. Vermelhidão/calor/inchaço** "Sim" e todas
   as outras "Não". Salve e veja o alerta da ficha.
2. Edite o questionário e marque também **3. Dor piorando** "Sim". Salve.
3. Volte ao painel.

**Resultado esperado:** passo 1, o alerta fica **Observar** (amarelo): um
sinal leve sozinho é "observar", pela regra do roteiro da ligação (AVISAR CCIH
pede um sinal forte, como pus, ferida aberta, reinternação ou reoperação, ou
dois sinais leves). Passo 2, o alerta passa a **AVISAR CCIH**. Passo 3, o
paciente está no quadro **Avisar CCIH** do painel.

> **★ Mudou nesta versão** — **Antes:** vermelhidão, dor ou antibiótico
> informados sozinhos não contavam para o alerta (ele olhava só 4 das 7
> respostas): a ficha ficava sem alerta. **Agora:** contam. **Como
> conferir:** passos 1 e 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-13 · Questionário antes do 30º dia não encerra a vigilância ★

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 01** (cirurgia há 10 dias).

**Passos**
1. Preencha o questionário completo (as 7 respostas "Não"), com **Data do
   contato** hoje. Salve.
2. Leia a mensagem, o status e os selos da ficha.

**Resultado esperado:** "Questionário registrado ANTES do 30º dia: o alerta já
vale, mas a vigilância de 30 dias continua — ligue de novo a partir de
dd/mm/aaaa." (a data é a cirurgia + 30 dias, a mesma de **Ligar a partir
de**). A ficha continua **Aguardando 30 dias** e mostra o selo "Contato
antecipado em <hoje> — ligar de novo a partir de <data>".

> **★ Mudou nesta versão** — **Antes:** um questionário no 10º dia (ou um
> retorno de 60 dias no 35º) encerrava a vigilância. **Agora:** é aceito e o
> alerta já vale, mas o paciente volta para a fila no marco. **Como
> conferir:** passo 2.

> **Decisão para confirmar (DP-10, CCIH)** — o sistema faz assim: o marco é a
> data da cirurgia + 30, 60 ou 90 dias (e não + 29); um segundo questionário
> substitui o primeiro. Não há uma alternativa pronta: diga se o seu setor
> concorda e, se não, o que esperava. Além de marcar OK ou Falhou, escreva na
> observação "confirmo" ou "prefiro a alternativa" e por quê (o resultado
> esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-14 · Questionário antes do 30º dia depois de o contato já ter sido feito ★

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 02** (cirurgia há 35 dias, contato feito há 4 dias).

**Passos**
1. Preencha o questionário completo com **Data do contato** igual a um dia
   **antes** do "Ligar a partir de" da ficha (ex.: 10 dias depois da
   cirurgia). Salve.

**Resultado esperado:** "O contato de 30 dias já foi realizado em dd/mm/aaaa.
Um questionário com data antes do 30º dia (dd/mm/aaaa) não substitui esse
contato; para corrigir as respostas, use a data do contato realizado."; as
respostas antigas continuam.

> **★ Mudou nesta versão** — proteção nova: o questionário antecipado não
> apaga as respostas de um contato de 30 dias já feito. **Como conferir:**
> passo 1.

> **Decisão para confirmar (DP-10, CCIH)** — o sistema faz assim: o marco é a
> data da cirurgia + 30, 60 ou 90 dias (e não + 29); um segundo questionário
> substitui o primeiro. Não há uma alternativa pronta: diga se o seu setor
> concorda e, se não, o que esperava. Além de marcar OK ou Falhou, escreva na
> observação "confirmo" ou "prefiro a alternativa" e por quê (o resultado
> esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-15 · Óbito relatado na ligação ★

**Pré-condição:** logado como `teste.enfermagem`, numa ficha em vigilância
(ex.: Paciente Fictício 01, depois do ENF-13).

**Passos**
1. Registre uma tentativa com **Resultado** "PACIENTE FALECEU".
2. Leia a mensagem e a ficha; volte ao painel.

**Resultado esperado:** mensagem amarela "Tentativa registrada: PACIENTE
FALECEU. AVISAR CCIH no mesmo dia. A vigilância deste paciente foi encerrada.";
status **Encerrado** e alerta **AVISAR CCIH**; o paciente sai da fila de
ligação e aparece em **Avisar CCIH** no painel.

> **★ Mudou nesta versão** — **Antes:** "PACIENTE FALECEU" era uma tentativa
> comum (o paciente continuava "Em andamento" e, com 3, virava "Não
> localizado"). **Agora:** encerra a vigilância (regra que a CCIH pode
> mudar), vira AVISAR CCIH e a tela avisa na hora. **Como conferir:** passo 2.

> **Decisão para confirmar (DP-09, CCIH)** — o sistema faz assim: óbito,
> recusa e duplicado encerram a vigilância, também num retorno de 60/90 dias;
> "número incorreto" não encerra; o duplicado conta nos indicadores até ser
> excluído. A alternativa é: mudar a lista em `enf.resultados_encerram`. Além
> de marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-16 · Paciente recusou ou cadastro duplicado ★

**Pré-condição:** logado como `teste.enfermagem`. Cadastre `Paciente Fictício
93` com cirurgia 31 dias atrás, sem prótese.

**Passos**
1. Registre uma tentativa com **Resultado** "PACIENTE RECUSOU".

**Resultado esperado:** "Tentativa registrada. A vigilância deste paciente foi
encerrada (...): não é preciso ligar de novo."; status **Encerrado** (sem
alerta vermelho). Com "PACIENTE DUPLICADO" o efeito é o mesmo; "NÚMERO
INCORRETO" **não** encerra.

> **★ Mudou nesta versão** — **Antes:** recusa e duplicado eram tentativas
> comuns. **Agora:** encerram a vigilância (o duplicado continua contando nos
> indicadores até ser excluído; veja ENF-29). **Como conferir:** passo 1.

> **Decisão para confirmar (DP-09, CCIH)** — o sistema faz assim: óbito,
> recusa e duplicado encerram a vigilância, também num retorno de 60/90 dias;
> "número incorreto" não encerra; o duplicado conta nos indicadores até ser
> excluído. A alternativa é: mudar a lista em `enf.resultados_encerram`. Além
> de marcar OK ou Falhou, escreva na observação "confirmo" ou "prefiro a
> alternativa" e por quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-17 · Data da ligação fora do período ★

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 02**. O contato dele já foi feito, então a ficha não tem o
formulário de tentativa: use o campo **Data do contato** do questionário de
30 dias (a mesma regra vale para a data da tentativa, nas fichas sem
contato, como a do Paciente Fictício 01).

**Passos**
1. Em **Data do contato**, tente uma data **antes** da data da cirurgia.
2. Tente uma data **depois de hoje**.
3. Tente o ano com 2 dígitos.

**Resultado esperado:** o navegador não deixa registrar (as datas permitidas vão
da cirurgia até hoje). Se a data chegar ao sistema, as mensagens são "Data da
tentativa fora do período (...): precisa estar entre a data da cirurgia
(dd/mm/aaaa) e hoje. Se a data da cirurgia estiver errada, corrija em Editar."
ou "Data da tentativa inválida (...). Confira o dia, o mês e o ano com 4
dígitos (de 2000 a <ano que vem>)." (no campo **Data do contato**, a mesma
mensagem com "Data do contato" no lugar de "Data da tentativa"); nada é
gravado.

> **★ Mudou nesta versão** — **Antes:** contato, tentativa, retorno e
> diagnóstico com ano errado, antes da cirurgia ou no futuro eram gravados (no
> contato, fechavam a vigilância sem ninguém ter ligado). **Agora:** recusados
> com mensagem, e o navegador já limita as datas. **Como conferir:** passos 1
> a 3; vale também para **Data do contato**, retornos e **Data do
> diagnóstico**.

> **Decisão para confirmar (DP-11, CCIH)** — o sistema faz assim: a data da
> cirurgia vai até o fim do ano que vem; contato, tentativa, retorno e
> diagnóstico ficam entre a cirurgia e hoje. Não há uma alternativa pronta:
> diga se o seu setor concorda e, se não, o que esperava. Além de marcar OK ou
> Falhou, escreva na observação "confirmo" ou "prefiro a alternativa" e por
> quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-18 · Ligação para cirurgia marcada no futuro ★

**Pré-condição:** logado como `teste.enfermagem`. Cadastre `Paciente Fictício
94` com **Data da cirurgia** daqui a 10 dias.

**Passos**
1. Na ficha nova, deixe **Data** em branco (ou como vier) e registre uma
   tentativa "NÃO ATENDEU".

**Resultado esperado:** nada é gravado. Ou o navegador não deixa enviar (a data
mínima do campo é a da cirurgia, que ainda não chegou), ou aparece "A cirurgia
está marcada para dd/mm/aaaa: ainda não há ligação a registrar. Se a data da
cirurgia estiver errada, corrija em Editar.".

> **★ Mudou nesta versão** — ajuste da regra das datas (ENF-17): sem data,
> vale hoje, e uma cirurgia que ainda não aconteceu não recebe ligação. **Como
> conferir:** passo 1.

> **Decisão para confirmar (DP-11, CCIH)** — o sistema faz assim: a data da
> cirurgia vai até o fim do ano que vem; contato, tentativa, retorno e
> diagnóstico ficam entre a cirurgia e hoje. Não há uma alternativa pronta:
> diga se o seu setor concorda e, se não, o que esperava. Além de marcar OK ou
> Falhou, escreva na observação "confirmo" ou "prefiro a alternativa" e por
> quê (o resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Perfil operador: retornos de 60 e 90 dias (cirurgia com prótese)

### ENF-19 · Sinais no retorno de 60 dias viram AVISAR CCIH ★

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 04** (prótese; retorno de 60 dias feito há 3 dias com sinais).

**Passos**
1. Abra a ficha e confira o alerta e o quadro **Retorno de 60 dias**.
2. Abra o **Relatório** e confira a seção **6. RETORNOS 60 / 90 DIAS (só
   prótese)**.

**Resultado esperado:** o alerta é **AVISAR CCIH**; o **Retorno de 60 dias**
está **Realizado**, com **Sinais de infecção relatados?** = Sim. No relatório,
"60 dias — sinais de infecção relatados" conta 1 (no acumulado).

> **★ Mudou nesta versão** — **Antes:** "Sinais de infecção relatados? = Sim"
> no retorno de 60 ou 90 dias não mudava nada: a ficha seguia "Sem queixas" e
> o paciente não aparecia em "Avisar CCIH". **Agora:** vira AVISAR CCIH (com ou
> sem o questionário de 30 dias, com ou sem prótese marcada). **Como
> conferir:** passo 1.

> **Decisão para confirmar (DP-12, CCIH)** — o sistema faz assim: sinais no
> retorno de 60/90 dias dão alerta também em cirurgia sem prótese. A
> alternativa é: só com prótese. Além de marcar OK ou Falhou, escreva na
> observação "confirmo" ou "prefiro a alternativa" e por quê (o resultado
> esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-20 · Retorno de 60/90 dias sem conseguir falar ★

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 04** (retorno de 90 dias ainda **Aguardando**).

**Passos**
1. No quadro **Retorno de 90 dias**, escolha **Resultado** "NÃO ATENDEU" e
   clique em **Salvar retorno de 90 dias**.
2. Confira o quadro.

**Resultado esperado:** "Tentativa registrada; o retorno de 90 dias continua
pendente."; o **Retorno de 90 dias** não fica **Realizado** (continua
pendente) e as tentativas aumentam.

> **★ Mudou nesta versão** — **Antes:** o retorno salvo com "NÃO ATENDEU" ficava
> **Realizado** (e os sinais em branco viravam "Não"). **Agora:** ligação sem
> sucesso é só uma tentativa; o retorno só fica realizado com ATENDEU ou
> WhatsApp/e-mail. **Como conferir:** passo 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-21 · Retorno de 90 dias registrado antes do 90º dia

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 04** (cirurgia há 65 dias).

**Passos**
1. No **Retorno de 90 dias**, escolha **Resultado** "ATENDEU",
   **Sinais de infecção relatados?** "Não", e salve.

**Resultado esperado:** "Retorno de 90 dias registrado ANTES do 90º dia:
continua pendente — ligue de novo a partir de dd/mm/aaaa." (a data é a
cirurgia + 90 dias, igual ao "Ligar a partir de" do quadro).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-22 · Cirurgia sem prótese não tem retornos ★

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**
1. Abra a ficha do **Paciente Fictício 02** (sem prótese).
2. Abra a ficha do **Paciente Fictício 07** (com prótese).

**Resultado esperado:** a ficha do Paciente 02 **não** tem os quadros de
retorno de 60 e 90 dias (a vigilância é de 30 dias); a do Paciente 07 tem os
dois, **Realizado**.

> **★ Mudou nesta versão** — **Antes:** a ficha escondia os quadros, mas um
> envio montado à mão gravava o retorno numa cirurgia sem prótese e dizia que
> ele "continua pendente". **Agora:** o sistema recusa: "Cirurgia sem
> prótese: não há retorno de 60 dias (a vigilância é de 30 dias). Se a cirurgia
> tem prótese, corrija em Editar.". **Como conferir:** passo 1 (o quadro não
> aparece).

> **Decisão para confirmar (DP-12, CCIH)** — o sistema faz assim: sinais no
> retorno de 60/90 dias dão alerta também em cirurgia sem prótese. A
> alternativa é: só com prótese. Além de marcar OK ou Falhou, escreva na
> observação "confirmo" ou "prefiro a alternativa" e por quê (o resultado
> esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Perfil CCIH (`teste.ccih`)

### ENF-23 · Avaliação da CCIH

**Pré-condição:** logado como `teste.ccih`, na ficha do **Paciente Fictício
03** (AVISAR CCIH, sem classificação).

**Passos**
1. No quadro **Avaliação da CCIH**, escolha **Classificação (ANVISA)** "EM
   INVESTIGAÇÃO", **Data do diagnóstico** hoje, **Notificado?** "NÃO SE
   APLICA" e **Responsável na CCIH** `Teste CCIH (fictício)`.
2. Clique em **Salvar avaliação**.
3. Abra o **Relatório**, seção **7. CLASSIFICAÇÃO FINAL DA CCIH (ANVISA)**.

**Resultado esperado:** "Avaliação da CCIH salva."; os campos ficam gravados; no
relatório, "Em investigação" passa a contar 1 (no acumulado).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-27 · Importar cirurgias de planilha ★

**Pré-condição:** logado como `teste.ccih`. Um programa de planilha
(LibreOffice ou Excel). Use só dados fictícios.

**Passos**
1. No menu, clique em **Importar** e em **Baixar modelo**.
2. No modelo, preencha 3 linhas com pacientes fictícios: a 1ª com data de
   cirurgia de 15 dias atrás no formato dd/mm/aaaa; a 2ª com a data
   `30/02/2026`; a 3ª com `01/12/2062`. Salve como CSV.
3. Em **Arquivo (.csv, até 5 MB)**, escolha o arquivo e clique em **Importar**.
4. Importe o mesmo arquivo de novo.

**Resultado esperado:** passo 3, "Importação concluída: 1 cadastrada(s), 2
pulada(s)." e a lista de erros com "Linha 3: data da cirurgia inválida
(30/02/2026) — use dd/mm/aaaa, com ano de 2000 a <ano que vem>." e o mesmo para
a linha 4 (2062). Passo 4, nada novo é cadastrado (o cadastro igual é pulado).

> **★ Mudou nesta versão** — **Antes:** a importação aceitava datas como
> "01/12/2062" (dígitos trocados) e a cirurgia ficava "aguardando" por décadas;
> 30/02 virava 02/03. **Agora:** a mesma regra das datas do cadastro. **Como
> conferir:** passo 3.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-28 · Listas de procedimentos e médicos

**Pré-condição:** logado como `teste.ccih`.

**Passos**
1. No menu, clique em **Listas**.
2. Em **Novo procedimento**, digite `PROCEDIMENTO DE TESTE`, marque **Prótese
   (90d)** e clique em **Adicionar**.
3. Em **Novo médico**, digite `Dr. Médico Fictício Z` e adicione.
4. Abra **Nova cirurgia** e confira as listas **Procedimento** e **Médico**.

**Resultado esperado:** a página **Listas** mostra os procedimentos (os com
prótese marcados "90d") e os médicos; os novos aparecem nas listas do cadastro.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Relatório, roteiro e exclusão

### ENF-24 · Operador não preenche a avaliação da CCIH

**Pré-condição:** logado como `teste.enfermagem`, numa ficha qualquer.

**Passos**
1. Role até **Avaliação da CCIH**.

**Resultado esperado:** o quadro mostra "Preenchida apenas pela enfermeira ou
médico da CCIH.", os campos aparecem cinza (sem edição) e **não** há o botão
**Salvar avaliação**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-25 · Relatório de indicadores e impressão ★

**Pré-condição:** logado como `teste.enfermagem`. Faça depois dos casos de
ligação (ENF-07 a ENF-16).

**Passos**
1. No menu, clique em **Relatório**.
2. Escolha **Mês** e **Ano** de um mês com cirurgias (ex.: o mês passado) e
   clique em **Atualizar**.
3. Confira as seções 1 a 7, em especial a linha **Encerrado (faleceu / recusou
   / duplicado)**.
4. Clique em **Imprimir** e salve como PDF.

**Resultado esperado:** o **Relatório de indicadores** mostra o período ("...
pela data da cirurgia"), as colunas **Mês** e **Acumulado**, e as seções
**1. CIRURGIAS** a **7. CLASSIFICAÇÃO FINAL DA CCIH (ANVISA)**. A linha
**Encerrado (faleceu / recusou / duplicado)** conta os pacientes encerrados nos
casos ENF-15 e ENF-16. O PDF sai sem o menu e com a tabela inteira.

> **★ Mudou nesta versão** — o relatório ganhou a linha "Encerrado (...)", com
> os resultados que encerram a vigilância; os relatos de sinais passaram a
> contar também os questionários com respostas, e os retornos de 60/90 só
> contam como realizados quando alguém falou com o paciente. **Como
> conferir:** passo 3.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-26 · Roteiro da ligação

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**
1. No menu, clique em **Roteiro**.

**Resultado esperado:** a página **Roteiro da ligação** mostra **Apresentação**,
**Perguntas (faça TODAS, na ordem)**, **Encerramento**, **O que fazer depois da
ligação** (AVISAR CCIH (vermelho), OBSERVAR (amarelo), SEM QUEIXAS (verde)) e
as palavras que indicam possível infecção.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-29 · Excluir cirurgia (cadastro repetido)

**Pré-condição:** logado como `teste.enfermagem`. Use uma cirurgia criada nos
casos anteriores (ex.: Paciente Fictício 93).

**Passos**
1. Na ficha, clique em **Excluir cirurgia** e confirme ("Excluir esta cirurgia
   e todo o histórico de ligações? Não dá para desfazer.").

**Resultado esperado:** "Cirurgia excluída." e ela some da lista de pacientes
e do relatório.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## O que não deve acontecer

### ENF-30 · Não deve acontecer: operador abre Importar e Listas pela URL

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**
1. Pela barra de endereço, abra `index.php?m=enfermagem&page=importar`.
2. Abra `index.php?m=enfermagem&page=config`.

**Resultado esperado:** as duas mostram **Acesso negado**; nada da importação
nem das listas aparece.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### ENF-31 · Não deve acontecer: perfil sem Enfermagem abre o módulo

**Pré-condição:** logado como `teste.rh`.

**Passos**
1. Confira o Início: não há o cartão **Enfermagem**.
2. Pela barra de endereço, abra `index.php?m=enfermagem&page=pacientes` e
   `index.php?m=enfermagem&page=paciente&id=3`.

**Resultado esperado:** **Acesso negado** com "Você não tem acesso a este
módulo. Solicite ao administrador."; nenhum nome de paciente aparece.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Celular

### ENF-32 · Busca Fonada no celular (ligar pelo telefone)

**Pré-condição:** celular com o navegador, logado como `teste.enfermagem`. **Não
complete a ligação**: os telefones são fictícios (00 9000-0XXX).

**Passos**
1. Abra **Enfermagem** > **Pacientes** e uma ficha.
2. Toque no número de telefone.
3. Preencha o questionário de um paciente de teste no celular e salve.

**Resultado esperado:** o menu abre pelo botão de três tracinhos (☰); a lista e
a ficha cabem na tela; tocar no número abre o discador do celular com o número
(cancele sem ligar); o questionário dá para preencher e salvar com o dedo.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |
