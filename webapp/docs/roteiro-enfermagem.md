# Roteiro de testes — Enfermagem (Busca Fonada da CCIH) no app novo

Versão de 23/12/2026, para o app novo (migração total). É o roteiro de
[`docs/roteiro-de-testes/enfermagem.md`](../../docs/roteiro-de-testes/enfermagem.md)
reescrito para as telas do app, **com os mesmos códigos** (ENF-01 a ENF-32),
para comparar caso a caso com o que os testadores já fizeram no portal atual
([plano, §7.3](migracao-total.md#73-roteiro-dos-testadores-no-app-novo-módulo-a-módulo)).
Na etapa 11 ele substitui o roteiro do portal em `docs/roteiro-de-testes/`.
A execução no ambiente de testes está em
[`porte-enfermagem.md`, §15.3](porte-enfermagem.md#153-roteiro-dos-testadores-no-ambiente-de-testes).

Para a enfermagem que faz as ligações e para a CCIH. Não é preciso saber
programar.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes (o app
  novo fica em `/app`). A senha de teste é `Teste@2026` e só existe no
  ambiente de testes.
- **Pacientes fictícios:** todos os pacientes ("Paciente Fictício 01" a "07"),
  médicos e telefones são inventados. **Nunca digite o nome, o telefone ou
  qualquer dado de um paciente de verdade**, nem nas observações. Para
  cadastrar, use nomes como "Paciente Fictício 90".
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata, a tela e o horário). Informe o ID do caso ao relatar.
- **◆ Diferente do portal atual:** casos em que o app novo faz diferente de
  propósito (segurança, LGPD ou defeito corrigido). O quadro diz como era e
  como é agora.
- **Datas:** as cirurgias do ambiente têm datas contadas a partir do dia em
  que a TI criou o ambiente ("há 10 dias", "há 65 dias"). As datas aceitas vão
  do ano 2000 ao ano que vem.
- **Casos que mudam dados:** faça na ordem do roteiro; para repetir do zero,
  peça à TI para **zerar o ambiente**.
- **O que vale para todas as telas do módulo** (◆):
  - a busca por nome, procedimento e médico **não aparece no endereço** da
    página nem no histórico do navegador; ela vale enquanto a tela está
    aberta (voltar da ficha mantém, recarregar a página limpa);
  - o painel e a lista mostram as cirurgias dos **últimos 180 dias** (a nota
    "a partir de dd/mm/aaaa" diz o começo); o botão **Todas as datas** e o
    filtro de mês mostram as mais antigas;
  - a aba do navegador mostra **"Ficha da cirurgia"**, nunca o nome do
    paciente;
  - quando o sistema recusa um formulário, o que foi digitado **continua** na
    tela (no portal atual, a página recarregava e perdia o digitado).

### Contas usadas neste roteiro

| Login              | Perfil         | O que pode na Busca Fonada                                                                                                                                                       |
| ------------------ | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `teste.enfermagem` | Operador       | Ver painel, pacientes, relatório e roteiro; cadastrar cirurgias; registrar ligações e questionários; imprimir o relatório. **Não** classifica, não importa e não mexe nas listas |
| `teste.ccih`       | CCIH           | Tudo do operador e mais: **Avaliação da CCIH**, **Importar** e **Listas**                                                                                                        |
| `teste.rh`         | Sem Enfermagem | Não deve abrir o módulo                                                                                                                                                          |

A senha de todos é `Teste@2026`.

### Pacientes do ambiente (fictícios)

Os mesmos do portal atual:

| Paciente             | Cirurgia   | Prótese | Situação inicial                                                                          |
| -------------------- | ---------- | ------- | ----------------------------------------------------------------------------------------- |
| Paciente Fictício 01 | há 10 dias | não     | **Aguardando 30 dias**, sem contato                                                       |
| Paciente Fictício 02 | há 35 dias | não     | Contato feito há 4 dias, tudo "não": **Sem queixas**                                      |
| Paciente Fictício 03 | há 33 dias | não     | Contato com febre, vermelhidão, dor e secreção clara: **AVISAR CCIH**                     |
| Paciente Fictício 04 | há 65 dias | **sim** | Contato de 30 dias sem queixas; no **retorno de 60 dias** relatou sinais: **AVISAR CCIH** |
| Paciente Fictício 05 | há 45 dias | não     | Febre, pus, antibiótico; já classificado pela CCIH: **AVISAR CCIH**                       |
| Paciente Fictício 06 | há 31 dias | não     | Uma tentativa "não atendeu": **Em andamento**                                             |
| Paciente Fictício 07 | há 95 dias | **sim** | Contatos de 30, 60 e 90 dias feitos, sem infecção: **Sem queixas**                        |

Atenção: alguns procedimentos do ambiente têm "PRÓTESE" no nome mas estão
cadastrados **sem** prótese (Paciente 02 e 06). Isso é do dado fictício, não
do sistema; o que vale é a chave **Colocou prótese/implante?** da cirurgia.

## Perfil operador (`teste.enfermagem`): uso do dia a dia

### ENF-01 · Painel da Busca Fonada

**Pré-condição:** logado como `teste.enfermagem`, ambiente recém-zerado.

**Passos**

1. No Início, clique no cartão **Enfermagem**.

**Resultado esperado:** abre **Painel — Busca Fonada** com o botão **Nova
cirurgia**, a nota dos últimos 180 dias e os quadros **Ligar (30 dias)** 0,
**Em andamento** 1, **Aguardando 30 dias** 1, **Avisar CCIH** 3, **Retornos
vencidos** 0 e **Não localizados** 0. Embaixo: **Ligações do dia (30 dias)**
(Paciente Fictício 06, Em andamento, com o botão de ligar), **Avisar CCIH**
(Pacientes 03, 04 e 05) e **Retornos 60/90 vencidos**. O menu lateral **Busca
Fonada da CCIH** tem **Painel**, **Pacientes**, **Relatório** e **Roteiro**
(sem Importar e Listas).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-02 · Lista de pacientes e filtros

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**

1. No menu, clique em **Pacientes**.
2. Em **Alerta**, escolha **Avisar CCIH** e clique em **Filtrar**.
3. Clique em **Limpar**. Em **Prótese**, escolha **Com prótese** e filtre.
4. Clique em **Limpar**. Em **Buscar**, digite `Fictício 06` e filtre.
5. No painel, clique no quadro **Avisar CCIH**.

**Resultado esperado:** a página **Pacientes (7)** tem as colunas Paciente,
Cirurgia, Procedimento, Status e Alerta. Passo 2: Pacientes 03, 04 e 05.
Passo 3: Pacientes 04 e 07. Passo 4: só o Paciente 06, e o endereço da página
**não** mostra o que foi digitado. Passo 5: a mesma lista do passo 2, com o
campo **Buscar** vazio (o quadro do painel não leva a busca do passo 4).

> **◆ Diferente do portal atual** — **Antes:** a busca ia no endereço
> (`...&q=Fictício 06`) e ficava no histórico do navegador e nos registros do
> servidor. **Agora:** fica só na tela. **Como conferir:** passo 4.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-03 · Ficha do paciente

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**

1. Em **Pacientes**, clique no **Paciente Fictício 06**.
2. Confira a ficha.

**Resultado esperado:** a ficha mostra o nome, **Editar**, o status **Em
andamento**, o telefone (um link para ligar), a data da cirurgia e **Ligar a
partir de** (cirurgia + 30 dias), o quadro **Tentativas** (1, com a fase D30)
com o formulário de tentativa ("Não conseguiu falar? Registre a tentativa. Se
falou, use o questionário ao lado."), o **Questionário de 30 dias** com as 7
perguntas e a **Avaliação da CCIH** (só leitura para o operador). O botão
**Excluir cirurgia** aparece no fim. A aba do navegador diz **Ficha da
cirurgia** (◆: no portal atual, o nome do paciente).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-04 · Cadastrar cirurgia

**Pré-condição:** logado como `teste.enfermagem`. Use só dados fictícios.

**Passos**

1. No painel, clique em **Nova cirurgia**.
2. Preencha **Data da cirurgia \*** hoje, **Paciente \*** `Paciente Fictício
90`, **Médico \*** um dos fictícios, **Celular (com DDD)** `00900000090`,
   **Procedimento \*** "RECONSTRUÇÃO MAMÁRIA" e ligue **Colocou
   prótese/implante?**. Clique em **Cadastrar**.
3. Tente cadastrar outra sem **Paciente** e sem **Procedimento**.

**Resultado esperado:** passo 2, "Cirurgia cadastrada. Registre as ligações
quando chegar o prazo." e abre a ficha nova, com o selo **Prótese · 90 dias**
e os quadros **Retorno de 60 dias** e **Retorno de 90 dias**. Passo 3, o
navegador pede os campos (ou aparecem "Informe o nome do paciente." e
"Escolha o procedimento.", e o que já foi digitado continua no formulário).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-05 · Datas impossíveis no cadastro da cirurgia

**Pré-condição:** logado como `teste.enfermagem`, em **Nova cirurgia**.

**Passos**

1. Em **Data da cirurgia \***, digite dia e mês e, no ano, só `26`.
2. Tente uma data **depois do ano que vem** (ex.: 01/01/2030).
3. Tente uma data antes de 2000 (ex.: 01/01/1999).

**Resultado esperado:** em todos, o navegador não deixa cadastrar (avisa que o
valor deve estar entre 01/01/2000 e o fim do ano que vem). Se de algum jeito a
data chegar ao sistema, a mensagem é "Data da cirurgia inválida (...): confira
o dia, o mês e o ano com 4 dígitos (de 2000 a <ano que vem>)." e nada é
gravado. Decisão a confirmar: DP-11, como no roteiro do portal.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-06 · Editar cirurgia

**Pré-condição:** logado como `teste.enfermagem`, com a cirurgia do ENF-04.

**Passos**

1. Na ficha do Paciente Fictício 90, clique em **Editar**.
2. Mude o **Celular** para `00900000091` e clique em **Salvar**.

**Resultado esperado:** "Cirurgia atualizada." e o telefone novo na ficha.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-07 · Registrar tentativa sem sucesso

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 06** (1 tentativa).

**Passos**

1. No formulário de tentativa, deixe **Data** em hoje, escolha **Resultado**
   "CAIXA POSTAL", escreva em **Observação (opcional)** `Teste de tentativa` e
   clique em **Registrar tentativa** (pode clicar duas vezes seguidas: grava
   uma só).

**Resultado esperado:** "Tentativa registrada."; **Tentativas** passa a 2 e o
status continua **Em andamento**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-08 · Três tentativas sem sucesso: não localizado

**Pré-condição:** logado como `teste.enfermagem`, na ficha do Paciente
Fictício 06 (2 tentativas depois do ENF-07).

**Passos**

1. Registre mais uma tentativa "NÃO ATENDEU".
2. Volte ao **Painel**.

**Resultado esperado:** a ficha passa a **Não localizado**; no painel, **Não
localizados** passa a 1 e **Em andamento** a 0.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-09 · Tentativa não aceita "Atendeu" nem "WhatsApp"

**Pré-condição:** logado como `teste.enfermagem`, numa ficha com o formulário
de tentativa (ex.: Paciente Fictício 90).

**Passos**

1. Abra a lista **Resultado** do formulário de tentativa.

**Resultado esperado:** a lista só tem NÃO ATENDEU, CAIXA POSTAL, NÚMERO
INCORRETO, PACIENTE DESLIGOU, PACIENTE RECUSOU, PACIENTE DUPLICADO e PACIENTE
FALECEU. Se alguém forçar o envio, aparece "Conseguiu falar com o paciente?
Preencha o questionário de 30 dias ao lado.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-10 · Questionário de 30 dias completo

**Pré-condição:** logado como `teste.enfermagem`. Cadastre `Paciente Fictício
91`, cirurgia 40 dias atrás, sem prótese.

**Passos**

1. Na ficha, no **Questionário de 30 dias**, deixe **Data do contato** em
   hoje, **Como falou** "Atendeu (telefone)" e responda as 7 perguntas com
   "Não" (secreção "NÃO", voltou ao médico "NÃO").
2. Clique em **Salvar questionário**.

**Resultado esperado:** "Questionário de 30 dias registrado. Confira o
alerta."; status **Contato realizado**, alerta **Sem queixas**, e o selo
"Contato em <data>".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-11 · Questionário com pergunta sem resposta

**Pré-condição:** logado como `teste.enfermagem`, na ficha do Paciente
Fictício 01.

**Passos**

1. Responda só a pergunta **1. Febre ≥ 37,8 °C** e deixe as outras em "—".
2. Clique em **Salvar questionário**.

**Resultado esperado:** o navegador pede as respostas que faltam, ou aparece
"Responda as 7 perguntas do questionário antes de salvar. Se a ligação caiu,
registre uma tentativa (PACIENTE DESLIGOU)."; nada é gravado. Decisão a
confirmar: DP-08.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-12 · Sinais no questionário viram AVISAR CCIH

**Pré-condição:** logado como `teste.enfermagem`. Cadastre `Paciente Fictício
92`, cirurgia 35 dias atrás, sem prótese.

**Passos**

1. Preencha o questionário com **2. Vermelhidão/calor/inchaço** "Sim" e todas
   as outras "Não". Salve e veja o alerta.
2. Mude **3. Dor piorando** para "Sim" e salve de novo.
3. Volte ao painel.

**Resultado esperado:** passo 1, **Observar**; passo 2, **AVISAR CCIH**;
passo 3, o paciente está no quadro **Avisar CCIH**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-13 · Questionário antes do 30º dia não encerra a vigilância

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 01** (cirurgia há 10 dias).

**Passos**

1. Preencha o questionário completo (as 7 respostas "Não"), com **Data do
   contato** hoje. Salve.
2. Leia a mensagem, o status e os selos.

**Resultado esperado:** "Questionário registrado ANTES do 30º dia: o alerta já
vale, mas a vigilância de 30 dias continua — ligue de novo a partir de
dd/mm/aaaa." (a mesma data de **Ligar a partir de**). A ficha continua
**Aguardando 30 dias** e mostra "Contato antecipado em <hoje> — ligar de novo
a partir de <data>". Decisão a confirmar: DP-10.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-14 · Questionário antes do 30º dia depois de o contato já ter sido feito

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 02**.

**Passos**

1. Preencha o questionário com **Data do contato** 10 dias depois da
   cirurgia (antes do "Ligar a partir de") e salve.

**Resultado esperado:** "O contato de 30 dias já foi realizado em dd/mm/aaaa.
Um questionário com data antes do 30º dia (dd/mm/aaaa) não substitui esse
contato; para corrigir as respostas, use a data do contato realizado."; as
respostas gravadas continuam (recarregue a página para ver).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-15 · Óbito relatado na ligação

**Pré-condição:** logado como `teste.enfermagem`, na ficha do Paciente
Fictício 01, depois do ENF-13.

**Passos**

1. Registre uma tentativa com **Resultado** "PACIENTE FALECEU".
2. Leia a mensagem e a ficha; volte ao painel.

**Resultado esperado:** mensagem amarela "Tentativa registrada: PACIENTE
FALECEU. AVISAR CCIH no mesmo dia. A vigilância deste paciente foi
encerrada."; status **Encerrado** e alerta **AVISAR CCIH**; o paciente sai da
fila de ligação e aparece em **Avisar CCIH** no painel. Decisão a confirmar:
DP-09.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-16 · Paciente recusou ou cadastro duplicado

**Pré-condição:** logado como `teste.enfermagem`. Cadastre `Paciente Fictício
93`, cirurgia 31 dias atrás, sem prótese.

**Passos**

1. Registre uma tentativa com **Resultado** "PACIENTE RECUSOU".

**Resultado esperado:** "Tentativa registrada. A vigilância deste paciente foi
encerrada (PACIENTE RECUSOU): não é preciso ligar de novo."; status
**Encerrado** (sem AVISAR CCIH). Com "PACIENTE DUPLICADO" o efeito é o mesmo;
"NÚMERO INCORRETO" **não** encerra. Decisão a confirmar: DP-09.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-17 · Data da ligação fora do período

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 02** (contato feito: sem o formulário de tentativa; use **Data do
contato** do questionário).

**Passos**

1. Em **Data do contato**, tente uma data **antes** da cirurgia e salve.
2. Tente uma data **depois de hoje**.
3. Tente o ano com 2 dígitos.

**Resultado esperado:** o navegador não deixa salvar (as datas vão da cirurgia
até hoje). Se a data chegar ao sistema: "Data do contato fora do período
(...): precisa estar entre a data da cirurgia (dd/mm/aaaa) e hoje. Se a data
da cirurgia estiver errada, corrija em Editar." ou "Data do contato inválida
(...). Confira o dia, o mês e o ano com 4 dígitos (de 2000 a <ano que vem>)."
(na tentativa, "Data da tentativa"); nada é gravado. Decisão a confirmar:
DP-11.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-18 · Ligação para cirurgia marcada no futuro

**Pré-condição:** logado como `teste.enfermagem`. Cadastre `Paciente Fictício
94` com **Data da cirurgia** daqui a 10 dias.

**Passos**

1. Na ficha nova, registre uma tentativa "NÃO ATENDEU" sem mexer na **Data**.

**Resultado esperado:** nada é gravado: o navegador não deixa enviar, ou
aparece "A cirurgia está marcada para dd/mm/aaaa: ainda não há ligação a
registrar. Se a data da cirurgia estiver errada, corrija em Editar.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Perfil operador: retornos de 60 e 90 dias (cirurgia com prótese)

### ENF-19 · Sinais no retorno de 60 dias viram AVISAR CCIH

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 04**.

**Passos**

1. Confira o alerta e o quadro **Retorno de 60 dias**.
2. Abra o **Relatório**, seção **6. RETORNOS 60 / 90 DIAS (só prótese)**.

**Resultado esperado:** alerta **AVISAR CCIH**; **Retorno de 60 dias**
**Realizado**, com **Sinais de infecção relatados?** = Sim. No relatório, "60
dias — sinais de infecção relatados" conta 1 no **Acumulado**. Decisão a
confirmar: DP-12.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-20 · Retorno de 60/90 dias sem conseguir falar

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 04** (retorno de 90 dias **Aguardando**).

**Passos**

1. No quadro **Retorno de 90 dias**, escolha **Resultado** "NÃO ATENDEU" e
   clique em **Salvar retorno de 90 dias**.

**Resultado esperado:** "Tentativa registrada; o retorno de 90 dias continua
pendente."; o retorno não fica **Realizado** e as tentativas aumentam.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-21 · Retorno de 90 dias registrado antes do 90º dia

**Pré-condição:** logado como `teste.enfermagem`, na ficha do **Paciente
Fictício 04** (cirurgia há 65 dias).

**Passos**

1. No **Retorno de 90 dias**, escolha **Resultado** "ATENDEU", **Sinais de
   infecção relatados?** "Não", e salve.

**Resultado esperado:** "Retorno de 90 dias registrado ANTES do 90º dia:
continua pendente — ligue de novo a partir de dd/mm/aaaa." (cirurgia + 90
dias, o mesmo "Ligar a partir de" do quadro).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-22 · Cirurgia sem prótese não tem retornos

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**

1. Abra a ficha do **Paciente Fictício 02** (sem prótese).
2. Abra a ficha do **Paciente Fictício 07** (com prótese).

**Resultado esperado:** a do 02 **não** tem os quadros de retorno; a do 07 tem
os dois, **Realizado**. Um envio forçado no 02 é recusado com "Cirurgia sem
prótese: não há retorno de 60 dias (a vigilância é de 30 dias). Se a cirurgia
tem prótese, corrija em Editar.".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Perfil CCIH (`teste.ccih`)

### ENF-23 · Avaliação da CCIH

**Pré-condição:** logado como `teste.ccih`, na ficha do **Paciente Fictício
03**.

**Passos**

1. Em **Avaliação da CCIH**, escolha **Classificação (ANVISA)** "EM
   INVESTIGAÇÃO", **Data do diagnóstico** hoje, **Notificado?** "NÃO SE
   APLICA" e **Responsável na CCIH** `Teste CCIH (fictício)`.
2. Clique em **Salvar avaliação**.
3. Abra o **Relatório**, seção **7. CLASSIFICAÇÃO FINAL DA CCIH (ANVISA)**.

**Resultado esperado:** "Avaliação da CCIH salva."; os campos ficam gravados
(recarregue para ver); no relatório, "Em investigação" conta 1 a mais no
**Acumulado**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-27 · Importar cirurgias de planilha

**Pré-condição:** logado como `teste.ccih`. Um programa de planilha. Use só
dados fictícios.

**Passos**

1. No menu, clique em **Importar** e em **Baixar modelo**.
2. No modelo, preencha 3 linhas com pacientes fictícios: a 1ª com data de
   cirurgia de 15 dias atrás (dd/mm/aaaa); a 2ª com `30/02/2026`; a 3ª com
   `01/12/2062`. Salve como CSV.
3. Em **Arquivo (.csv, até 5 MB)**, escolha o arquivo e clique em
   **Importar**.
4. Importe o mesmo arquivo de novo.

**Resultado esperado:** passo 3, "Importação concluída: 1 cadastrada(s), 2
pulada(s)." e a lista com "Linha 3: data da cirurgia inválida (30/02/2026) —
use dd/mm/aaaa, com ano de 2000 a <ano que vem>." e o mesmo para a linha 4.
Passo 4, nada novo é cadastrado ("0 cadastrada(s), 3 pulada(s)").

> **◆ Diferente do portal atual** — a importação é **tudo ou nada**: se
> alguma coisa der errado no meio (queda do banco, por exemplo), nenhuma
> linha fica gravada, e uma segunda importação ao mesmo tempo espera a
> primeira terminar; acima de 10 000 linhas o arquivo é recusado antes de
> gravar. Um CSV vazio dava "erro 500" no portal; no app, "Importação
> concluída: 0 cadastrada(s), ..." e nada é gravado.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-28 · Listas de procedimentos e médicos

**Pré-condição:** logado como `teste.ccih`.

**Passos**

1. No menu, clique em **Listas**.
2. Em **Novo procedimento**, digite `PROCEDIMENTO DE TESTE`, ligue **Prótese
   (90d)** e clique em **Adicionar**.
3. Em **Novo médico**, digite `Dr. Médico Fictício Z` e adicione.
4. Abra **Nova cirurgia** e confira as listas **Procedimento** e **Médico**.

**Resultado esperado:** a página **Listas** mostra os procedimentos (os com
prótese marcados "90d") e os médicos; os novos aparecem no cadastro.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Relatório, roteiro e exclusão

### ENF-24 · Operador não preenche a avaliação da CCIH

**Pré-condição:** logado como `teste.enfermagem`, numa ficha qualquer.

**Passos**

1. Role até **Avaliação da CCIH**.

**Resultado esperado:** "Preenchida apenas pela enfermeira ou médico da
CCIH.", os campos cinza (sem edição) e **sem** o botão **Salvar avaliação**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-25 · Relatório de indicadores e impressão

**Pré-condição:** logado como `teste.enfermagem`, depois dos casos ENF-07 a
ENF-16.

**Passos**

1. No menu, clique em **Relatório**.
2. Escolha **Mês** e **Ano** do mês passado e clique em **Atualizar**.
3. Confira as seções 1 a 7, em especial **Encerrado (faleceu / recusou /
   duplicado)**.
4. Clique em **Imprimir** e salve como PDF.

**Resultado esperado:** **Relatório de indicadores** com o período ("... pela
data da cirurgia"), as colunas **Mês** e **Acumulado** e as seções **1.
CIRURGIAS** a **7. CLASSIFICAÇÃO FINAL DA CCIH (ANVISA)**. **Encerrado** conta
os pacientes dos casos ENF-15 e ENF-16 no **Acumulado**. O PDF sai sem o menu
e com a tabela inteira.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-26 · Roteiro da ligação

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**

1. No menu, clique em **Roteiro**.

**Resultado esperado:** **Roteiro da ligação** com **Apresentação**,
**Perguntas (faça TODAS, na ordem)**, **Encerramento**, **O que fazer depois da
ligação** (AVISAR CCIH, OBSERVAR, SEM QUEIXAS) e as palavras que indicam
possível infecção.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-29 · Excluir cirurgia (cadastro repetido)

**Pré-condição:** logado como `teste.enfermagem`, na ficha do Paciente
Fictício 93.

**Passos**

1. Clique em **Excluir cirurgia**.
2. Na janela que abre, digite `EXCLUIR` e clique em **Excluir cirurgia**.

**Resultado esperado:** a janela diz "Excluir esta cirurgia e todo o histórico
de ligações? Não dá para desfazer." e quantas ligações saem junto; o botão só
habilita com `EXCLUIR` digitado. Depois: "Cirurgia excluída." e ela some da
lista e do relatório.

> **◆ Diferente do portal atual** — **Antes:** um só "OK" no aviso do
> navegador apagava a cirurgia e todas as ligações. **Agora:** é preciso
> digitar `EXCLUIR` (padrão a confirmar pelo dono, PE3).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## O que não deve acontecer

### ENF-30 · Não deve acontecer: operador abre Importar e Listas pela URL

**Pré-condição:** logado como `teste.enfermagem`.

**Passos**

1. Pela barra de endereço, abra `/app/enfermagem/importar`.
2. Abra `/app/enfermagem/listas`.

**Resultado esperado:** as duas mostram **Acesso negado**; nada da importação
nem das listas aparece. (Depois da troca, os endereços antigos
`index.php?m=enfermagem&page=importar` e `...&page=config` levam a essas
mesmas telas.)

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### ENF-31 · Não deve acontecer: perfil sem Enfermagem abre o módulo

**Pré-condição:** logado como `teste.rh`.

**Passos**

1. Confira o Início: não há o cartão **Enfermagem**.
2. Pela barra de endereço, abra `/app/enfermagem/pacientes` e
   `/app/enfermagem/cirurgias/3`.

**Resultado esperado:** "Você não tem acesso a este módulo. Solicite ao
administrador."; nenhum nome de paciente aparece.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

## Celular

### ENF-32 · Busca Fonada no celular (ligar pelo telefone)

**Pré-condição:** celular com o navegador, logado como `teste.enfermagem`.
**Não complete a ligação**: os telefones são fictícios.

**Passos**

1. Abra **Enfermagem**, toque em **Menu do módulo** e em **Pacientes**; abra
   uma ficha.
2. Toque no número de telefone.
3. Preencha o questionário de um paciente de teste no celular e salve.

**Resultado esperado:** o menu do módulo abre pelo botão; a lista e a ficha
cabem na tela sem rolar de lado; tocar no número abre o discador com o número
(cancele sem ligar); o questionário dá para preencher e salvar com o dedo.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |
