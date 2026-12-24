# Roteiro de testes — Manutenção (partes a e b) no app novo

Versão de 24/12/2026, para o app novo (migração total). É o roteiro de
[`docs/roteiro-de-testes/manutencao.md`](../../docs/roteiro-de-testes/manutencao.md)
reescrito para as telas do app, **com os mesmos códigos**, para comparar caso a
caso com o que os testadores já fizeram no portal atual
([plano, §7.3](migracao-total.md#73-roteiro-dos-testadores-no-app-novo-módulo-a-módulo)).
A **parte (a)** da Manutenção cobre equipamentos, código de identificação,
etiquetas, ordens de serviço, QR Codes, notificações, configurações e as
páginas públicas; a **parte (b)** (24/12/2026) acrescenta os casos do Painel,
das preventivas, da calibração, do estoque, dos técnicos, do calendário, da
limpeza, das inspeções, dos indicadores, do mapa de calor e da ANVISA (MAN-01
a MAN-03, MAN-11 a MAN-21 e o caso novo MAN-31). Na etapa 11 ele substitui o
roteiro do portal em `docs/roteiro-de-testes/`. A execução no ambiente de
testes está em [`porte-manutencao.md`, §16.3](porte-manutencao.md#163-roteiro-dos-testadores-no-ambiente-de-testes)
(parte a) e [§18.16.3](porte-manutencao.md#18163-roteiro-dos-testadores-no-ambiente-de-testes)
(as duas partes juntas).

Para a equipe da manutenção (técnicos e gestão) e a engenharia clínica. Não é
preciso saber programar.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes (o app
  novo fica em `/app`). A senha de teste é `Teste@2026` e só existe no
  ambiente de testes.
- **Dados fictícios:** escreva só textos inventados nas OS e nos locais. Nada
  de nome de paciente, CPF, telefone ou senha real. Não envie foto de pessoa
  nem de documento (a foto da OS só abre com login, mas continua proibido
  fotografar pacientes).
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata, a tela e o horário). Informe o ID do caso ao relatar.
- **◆ Diferente do portal atual:** casos em que o app novo faz diferente de
  propósito (segurança, LGPD ou defeito corrigido). O quadro diz como era e
  como é agora.
- **Casos que mudam dados:** faça na ordem do roteiro (o MAN-05 edita o
  equipamento do MAN-04, o MAN-08 muda a OS do MAN-07, o MAN-29 abre o aviso
  que o MAN-28 gerou); para repetir do zero, peça à TI para **zerar o
  ambiente**.
- **O que vale para todas as telas do módulo** (◆):
  - **nenhuma tela grava nada só por ser aberta.** No portal atual, abrir a
    lista de equipamentos dava o código a quem não tinha e abrir Notificações
    gravava os avisos de "Estoque Baixo" e "Manutenção Atrasada"; no app o
    código vem da rotina automática (de hora em hora) ou do botão **Gerar
    códigos agora**, e os avisos aparecem num quadro **Atenção**, sem virar
    notificação;
  - os filtros das listas ficam no endereço da página: **Voltar** do
    navegador desfaz o último filtro;
  - quando o sistema recusa um formulário, o que foi digitado **continua** na
    janela.
- **Endereços antigos:** os QR das etiquetas já coladas, os links dos locais,
  os links anônimos e os links das notificações continuam no formato do
  portal atual (`index.php?m=manutencao&...`). Depois da troca, o próprio
  sistema leva cada um à tela nova; até lá, eles abrem o portal atual.

### Contas usadas neste roteiro

| Login              | Perfil                               | O que vê na Manutenção                                                                                     |
| ------------------ | ------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `teste.manutencao` | Gestor da manutenção                 | O menu inteiro do módulo (do Dashboard às Notificações) e Configurações do módulo (só a aba de categorias) |
| `admin`            | Administrador                        | Tudo, inclusive a aba **Setores** das Configurações do módulo                                              |
| `teste.qualidade`  | Qualidade                            | Não tem acesso à Manutenção (para o "não deve acontecer")                                                  |
| `000.000.002-72`   | Bruno, funcionário com acesso padrão | Não tem acesso ao módulo (o acesso é dado pela TI)                                                         |

A senha de todos é `Teste@2026`.

### Dados do ambiente (fictícios)

Os mesmos do portal atual:

| O quê                            | Detalhe                                                                                                                                                                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Equipamentos                     | MON-01 (monitor, UTI), BIN-07 (bomba de infusão, UTI, crítica), AC-CC1 (ar-condicionado, Centro Cirúrgico), GER-01 (gerador, Casa de máquinas, crítico), MON-12 (monitor, enfermaria). **Nascem sem código de identificação** (◆, veja o MAN-06) |
| Ordens de serviço                | "Chamado de teste N (aberto em dd/mm)", abertas nos dias 1, 15, 29, 30 e 31 dos últimos 6 meses; as do mês atual estão abertas ou em andamento, as antigas concluídas ou canceladas                                                              |
| Peças                            | FLT-01 Filtro de ar G4 (12; mínimo 5), FUS-10 Fusível 10A (3; mínimo 10 — **estoque baixo**), CAB-ECG Cabo de ECG 5 vias (4; mínimo 2)                                                                                                           |
| Locais com QR                    | nenhum (o MAN-24 cria um)                                                                                                                                                                                                                        |
| Planos de preventiva             | "Teste mensal do gerador (dia 31)" (GER-01, mensal, próxima data 31/01 do ano que vem), "Limpeza de filtros (fim do mês)" (AC-CC1, mensal, no último dia do mês que vem) e "Preventiva trimestral do monitor" (MON-01, trimestral, 30/11/2027)   |
| Técnicos                         | 2, ativos (perfis fictícios)                                                                                                                                                                                                                     |
| Calibrações, limpeza e inspeções | nenhuma (o MAN-16 cadastra uma calibração)                                                                                                                                                                                                       |

## Lista dos casos

| ID     | Caso                                                                  | Perfil                             | ◆   |
| ------ | --------------------------------------------------------------------- | ---------------------------------- | --- |
| MAN-01 | Abrir o módulo (Painel)                                               | teste.manutencao                   |     |
| MAN-02 | Gráfico "OS por mês (últimos 6 meses)"                                | teste.manutencao                   | ◆   |
| MAN-03 | Indicadores: "OS por Mês (Últimos 6 Meses)"                           | teste.manutencao                   |     |
| MAN-04 | Equipamentos: lista, filtros e cadastro                               | teste.manutencao                   |     |
| MAN-05 | Datas do equipamento com ano errado                                   | teste.manutencao                   |     |
| MAN-30 | A rotina automática dá o código a quem não tem                        | TI + teste.manutencao              | ◆   |
| MAN-06 | Etiquetas e busca por código                                          | teste.manutencao                   | ◆   |
| MAN-07 | Ordens de serviço: lista, filtros e nova OS                           | teste.manutencao                   |     |
| MAN-08 | Mudar o status de uma OS                                              | teste.manutencao                   |     |
| MAN-09 | Editar OS, usar peça e estoque insuficiente                           | teste.manutencao                   |     |
| MAN-10 | Data prevista da OS com ano errado                                    | teste.manutencao                   |     |
| MAN-11 | Plano mensal no dia 31: "Gerar OS" vai para o fim de fevereiro        | teste.manutencao                   |     |
| MAN-12 | Plano de fim de mês: "Gerar OS" vai para o último dia do mês seguinte | teste.manutencao                   |     |
| MAN-13 | Plano trimestral em 30/11/2027 vai para 29/02/2028                    | teste.manutencao                   |     |
| MAN-14 | Novo plano, editar e histórico                                        | teste.manutencao                   |     |
| MAN-15 | Próxima data do plano com ano errado                                  | teste.manutencao                   |     |
| MAN-16 | Calibração                                                            | teste.manutencao                   |     |
| MAN-17 | Estoque: nova peça e movimentação                                     | teste.manutencao                   |     |
| MAN-18 | Estoque: excluir peça já usada em OS                                  | teste.manutencao                   |     |
| MAN-19 | Técnicos                                                              | teste.manutencao                   |     |
| MAN-20 | Calendário                                                            | teste.manutencao                   |     |
| MAN-21 | Limpeza e inspeções                                                   | teste.manutencao                   |     |
| MAN-31 | A rotina automática gera a preventiva vencida e avisa o atraso        | TI + teste.manutencao              | ◆   |
| MAN-22 | Link anônimo da OS                                                    | teste.manutencao + qualquer pessoa |     |
| MAN-23 | Exportar e imprimir a lista de OS                                     | teste.manutencao                   |     |
| MAN-24 | Mapa de Calor, ANVISA, QR Codes e Notificações                        | teste.manutencao                   | ◆   |
| MAN-28 | O QR do local no celular, sem login                                   | qualquer pessoa                    |     |
| MAN-29 | Endereços antigos: o aviso gravado e a etiqueta lida                  | teste.manutencao                   |     |
| MAN-25 | Configurações do módulo                                               | teste.manutencao, admin            | ◆   |
| MAN-26 | Não deve acontecer: abrir a Manutenção sem acesso                     | teste.qualidade, Bruno             |     |
| MAN-27 | Manutenção no celular                                                 | teste.manutencao                   |     |

MAN-28 a MAN-31 são casos novos da migração total (endereços antigos, páginas
públicas e a rotina disparada à mão). MAN-01 a MAN-03, MAN-11 a MAN-21 e
MAN-31 são da parte (b). A ordem da lista é a ordem de execução: o MAN-03
compara com os números anotados no MAN-02, o MAN-08 confere o Dashboard, o
MAN-09 confere o Estoque, o MAN-18 usa a peça do MAN-09 e a lâmpada do MAN-17,
o MAN-20 procura as datas do MAN-11 e do MAN-16 e o MAN-31 usa o plano do
MAN-14.

---

## Uso do dia a dia (`teste.manutencao`)

### MAN-01 · Abrir o módulo (Painel)

**Pré-condição:** logado como `teste.manutencao`.

**Passos**

1. No Início, clique no cartão **Manutenção**.
2. Confira o menu do módulo e o painel.

**Resultado esperado:** abre o **Dashboard** com os cartões **Equipamentos**
(5), **OS Abertas**, **OS Atrasadas**, **Estoque Baixo** (1, o fusível),
**MTTR 90d** e **Conformidade Calib.**; os gráficos **OS por mês (últimos 6
meses)** e **OS por status** (cada um com o botão **Ver como tabela**); a
tabela **Últimas Ordens de Serviço** (com **Ver todas**) e o **Resumo**
(**Equipamentos Ativos** 5, **OS Concluídas**, **Técnicos Ativos** 2, **Peças
em Estoque** 3). O menu tem **Dashboard**, **Equipamentos**, **Ordens de
Serviço**, **Calendário**, **Estoque**, **Manutenção**, **Calibração**,
**Limpeza**, **Inspeções**, **Técnicos**, **Indicadores**, **Mapa de Calor**,
**ANVISA**, **Buscar por código**, **QR Codes**, **Notificações** e
**Configurações do módulo**. O **Técnicos Ativos** conta quem não está inativo
(a correção ★ do portal continua).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-02 · Gráfico "OS por mês (últimos 6 meses)" ◆

**Pré-condição:** logado como `teste.manutencao`, no **Dashboard**.

**Passos**

1. Leia os meses embaixo do gráfico **OS por mês (últimos 6 meses)**.
2. Clique em **Ver como tabela** e anote a quantidade de cada mês (ou passe o
   mouse em cada barra).
3. Se o teste for feito num dia **29, 30 ou 31**, repare com atenção no mês
   seguinte a um mês curto (fevereiro, abril, junho, setembro ou novembro).

**Resultado esperado:** aparecem exatamente **6 meses seguidos**, terminando no
mês atual, cada um **uma vez só**, abreviados em português (num ambiente de
dezembro de 2026, "jul/26, ago/26, set/26, out/26, nov/26, dez/26"; na tabela
podem aparecer em maiúsculas). Nenhum mês repetido e nenhum mês faltando, em
qualquer dia do mês; cada mês tem pelo menos uma OS no ambiente. As quantidades
batem com a tabela do MAN-03.

> **◆ Diferente do portal atual** — **Antes:** os nomes dos meses vinham
> abreviados em inglês ("Jul/26, Aug/26, ..."). **Agora:** em português, os
> mesmos meses e as mesmas contagens. A correção ★ dos 6 meses seguidos
> continua valendo.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-03 · Indicadores: "OS por Mês (Últimos 6 Meses)"

**Pré-condição:** logado como `teste.manutencao`; o MAN-02 feito (com as
quantidades anotadas).

**Passos**

1. No menu, clique em **Indicadores**.
2. Confira os quadros e a tabela **OS por Mês (Últimos 6 Meses)**.

**Resultado esperado:** a página **Indicadores e KPIs** traz **OS por
Status**, **OS por Tipo**, **Equipamentos por Criticidade** e a tabela **OS
por Mês (Últimos 6 Meses)** com **6 linhas** no formato ano-mês (por exemplo
2026-07 a 2026-12), cada uma com o mês inteiro, e as mesmas quantidades do
gráfico do painel (MAN-02). A correção ★ do portal (até 7 linhas, a primeira
com só uma parte do mês) continua valendo.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-04 · Equipamentos: lista, filtros e cadastro

**Pré-condição:** logado como `teste.manutencao`.

**Passos**

1. No Início, clique no cartão **Manutenção** e, no menu do módulo, em
   **Equipamentos**.
2. Filtre por **Setor** "UTI" e clique em **Buscar**; depois escolha
   **Criticidade** "Crítica" e **Buscar**.
3. Clique em **Limpar filtros** e em **Novo Equipamento**. Na janela, preencha
   **Nome** `Desfibrilador de teste`, **Fabricante** e **Modelo** inventados,
   **Data Aquisição** 31/01/2026, **Instalação** 28/02/2026; escolha setor
   "UTI", categoria e criticidade "Alta" e clique em **Adicionar**.

**Resultado esperado:** passo 2, só os equipamentos da UTI; depois só os
críticos (a bomba de infusão). Passo 3, "Equipamento adicionado! Código de
identificação: ..." (12 dígitos em grupos de 4, por exemplo `1084 7569 6697`)
e a página do equipamento abre com as datas como digitadas (31/01/2026 e
28/02/2026).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-05 · Datas do equipamento com ano errado

**Pré-condição:** logado como `teste.manutencao`.

**Passos**

1. Em **Equipamentos**, clique no ícone **Editar** do "Desfibrilador de
   teste" (MAN-04).
2. Em **Data Aquisição**, digite o dia e o mês e, no ano, só `27`. Clique em
   **Salvar**.
3. Volte a data certa; em **Data de Instalação**, tente 31/12/2101 e
   **Salvar**.
4. Volte às datas certas e salve.

**Resultado esperado:** passos 2 e 3, nada é gravado: o navegador avisa que a
data deve ser 01/01/1900 ou posterior (ou 31/12/2100 ou anterior). Se de algum
jeito a data chegar ao sistema, ele responde "Data de aquisição ou de
instalação inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100)." Passo
4, "Equipamento atualizado!" e a página do equipamento.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-30 · A rotina automática dá o código a quem não tem ◆

**Pré-condição:** a TI dispara a rotina da Manutenção à mão (no servidor de
testes, `systemctl start unificar-tarefa@manutencao-rotina`, com o executor
do app novo ligado). Logado como `teste.manutencao`.

**Passos**

1. Antes da rotina, abra **Equipamentos**: aparece o aviso "Ainda faltam N
   equipamento(s) sem código de identificação".
2. Peça à TI para disparar a rotina e recarregue a página.

**Resultado esperado:** passo 2, o aviso some e cada equipamento tem o código
de 12 dígitos na coluna **Identificação**. O registro da rotina (que a TI vê)
traz só quantidades ("Códigos de identificação atribuídos: 5."), nunca nomes.

> **◆ Diferente do portal atual** — **Antes:** o código era dado quando
> alguém abria a lista de equipamentos ou o histórico. **Agora:** nenhuma tela
> grava só por ser aberta; o código vem da rotina (de hora em hora, até 5.000
> por vez) ou do botão **Gerar códigos agora** da lista (até 200 por clique),
> e o histórico de um equipamento sem código mostra o botão **Gerar código**.
> Se a TI não puder disparar a rotina, pule este caso: o MAN-06 usa o botão.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-06 · Etiquetas e busca por código ◆

**Pré-condição:** logado como `teste.manutencao`.

**Passos**

1. Em **Equipamentos**, se aparecer "Ainda faltam N equipamento(s) sem código
   de identificação", clique em **Gerar códigos agora**.
2. Marque "Monitor multiparamétrico leito 1" e "Bomba de infusão 07" e clique
   em **Etiquetas dos selecionados**. Abra a impressão (pode cancelar).
3. Abra o histórico do monitor (ícone **Histórico**) e copie o código de 12
   dígitos do cartão **Identificação**.
4. No menu, clique em **Buscar por código**, cole em **Código de
   identificação (12 dígitos)** e clique em **Buscar**.

**Resultado esperado:** passo 1, "Códigos de identificação atribuídos: N." e o
aviso some. Passo 2, abre a página com o título (na aba) "Etiquetas de
equipamento (2)", o texto "2 etiqueta(s)", as opções de tamanho, uma etiqueta
por equipamento (com QR code) e o botão **Imprimir**. Passo 4, abre o
monitor. Equipamento sem código aparece com **—** na coluna Identificação e
fica de fora das etiquetas.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-07 · Ordens de serviço: lista, filtros e nova OS

**Pré-condição:** logado como `teste.manutencao`.

**Passos**

1. Abra **Ordens de Serviço**. Filtre o **Status** "Concluída" e
   **Buscar**; depois o **Tipo** "Preventiva" e **Buscar**.
2. Clique em **Limpar filtros**; em **Buscar**, digite `aberto em 31` e
   tecle Enter.
3. Limpe os filtros e clique em **Nova OS**. **Título** `Troca de lâmpada
(teste)`, **Prioridade** "Média", **Equipamento (opcional)** "Nenhum",
   **Responsável** "Teste Manutenção (perfil fictício)", **Data Prevista**
   daqui a 3 dias, uma **Descrição** inventada. Clique em **Criar OS**.

**Resultado esperado:** passo 1, a lista filtra (colunas **OS**, **Título**,
**Tipo**, **Prioridade**, **Status**, **Responsável**, **Data**, **Ações**).
Passo 2, só os chamados abertos num dia 31. Passo 3, "OS OS-... criada com
sucesso!" e a OS aparece no alto da lista como **Aberta**. Clicar duas vezes
seguidas em **Criar OS** grava uma só.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-08 · Mudar o status de uma OS

**Pré-condição:** logado como `teste.manutencao`, em **Ordens de Serviço**.

**Passos**

1. Anote o **OS Concluídas** do **Resumo** do **Dashboard**.
2. Em **Ordens de Serviço**, na OS do MAN-07, escolha o status "Em Andamento"
   na própria lista e clique em **Aplicar**, que aparece ao lado.
3. Escolha "Concluída" e clique em **Aplicar**.
4. Recarregue a página.
5. Abra o **Dashboard**.

**Resultado esperado:** passos 2 e 3, "Status atualizado!" na própria linha, a
cada troca (escolher no seletor não grava: o **Aplicar** grava, e só aparece
quando o status escolhido é diferente do gravado). Passo 4, a OS continua
**Concluída**. Passo 5, o **OS Concluídas** do Resumo tem 1 a mais que o
anotado no passo 1.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-09 · Editar OS, usar peça e estoque insuficiente

**Pré-condição:** logado como `teste.manutencao`.

**Passos**

1. Em **Ordens de Serviço**, filtre o **Status** "Em Andamento" e clique no
   ícone **Abrir a OS** de um chamado do mês atual.
2. Preencha **Solução** (texto inventado), **Horas de Trabalho** `2` e clique
   em **Salvar Alterações**. Volte para a OS (botão Voltar do navegador).
3. Em **Peças Utilizadas**, escolha "FLT-01 - Filtro de ar G4 (est: 12)",
   **Quantidade** `2` e clique em **Adicionar Peça**.
4. Escolha "FUS-10 - Fusível 10A (est: 3)", **Quantidade** `5`, **Adicionar
   Peça**.
5. Abra de novo a lista **Peça**.
6. Abra **Estoque**.

**Resultado esperado:** passo 2, "OS atualizada!" e, ao voltar, a solução e as
horas continuam lá. Passo 3, "Peça adicionada." (no próprio quadro **Peças
Utilizadas**) e a peça aparece na OS. Passo 4, "Estoque insuficiente para esta
peça." (no mesmo quadro) e nada muda. Passo 5, o filtro aparece como "FLT-01 -
Filtro de ar G4 (est: 10)". Passo 6, o "Filtro de ar G4" está com **Qtd.** 10.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-10 · Data prevista da OS com ano errado

**Pré-condição:** logado como `teste.manutencao`, em **Nova OS**.

**Passos**

1. Preencha o **Título** e, em **Data Prevista**, digite o dia e o mês com o
   ano só `27`. Clique em **Criar OS**.

**Resultado esperado:** nada é gravado: o navegador avisa que a data deve ser
01/01/1900 ou posterior. Se de algum jeito a data chegar ao sistema, ele
responde "Data agendada inválida. Confira o dia e o ano (4 dígitos, de 1900 a
2100)."

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-11 · Plano mensal no dia 31: "Gerar OS" vai para o fim de fevereiro

**Pré-condição:** logado como `teste.manutencao`; ninguém gerou OS deste plano
ainda.

**Passos**

1. No menu, clique em **Manutenção** (página **Manutenção Preventiva**).
2. Na linha "Teste mensal do gerador (dia 31)", confira a **Próxima Data**
   (31/01 do ano que vem).
3. Clique no botão verde **Gerar OS** da linha (o leitor de tela lê "Gerar OS
   do plano ...") e confirme ("Gerar OS preventiva para ...?").
4. Confira a **Próxima Data** e a **Última Execução**.
5. Abra **Ordens de Serviço**.

**Resultado esperado:** passo 3, "OS OS-... criada! Próxima manutenção:
AAAA-02-28" (a data aparece em ano-mês-dia; 29 se o ano for bissexto). Passo
4, **Próxima Data** **28/02** do ano que vem (ou 29/02 em ano bissexto) e
**Última Execução** com a data de hoje. Passo 5, há uma OS nova "Manutenção:
Teste mensal do gerador (dia 31)". A correção ★ do portal (31/01 + 1 mês ia
para 03/03) continua valendo, também na rotina automática.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-12 · Plano de fim de mês: "Gerar OS" vai para o último dia do mês seguinte

**Pré-condição:** logado como `teste.manutencao`, em **Manutenção
Preventiva**.

**Passos**

1. Confira a **Próxima Data** de "Limpeza de filtros (fim do mês)" (o último
   dia do mês que vem).
2. Clique em **Gerar OS** e confirme.

**Resultado esperado:** a próxima data passa para o **último dia do mês
seguinte** (por exemplo, de 31/01 para 28/02, de 28/02 para 28/03, de 30/04
para 30/05) — nunca o dia 1, 2 ou 3 de outro mês.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-13 · Plano trimestral em 30/11/2027 vai para 29/02/2028

**Pré-condição:** logado como `teste.manutencao`, em **Manutenção
Preventiva**; "Preventiva trimestral do monitor" com **Próxima Data**
30/11/2027.

**Passos**

1. Clique em **Gerar OS** desse plano e confirme.

**Resultado esperado:** "OS OS-... criada! Próxima manutenção: 2028-02-29" e a
**Próxima Data** **29/02/2028**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-14 · Novo plano, editar e histórico

**Pré-condição:** logado como `teste.manutencao`, em **Manutenção
Preventiva**.

**Passos**

1. Clique em **Novo Plano**. Na janela, **Título** `Inspeção da bomba
(teste)`, **Equipamento** "BIN-07 - Bomba de infusão 07", **Frequência**
   "Semanal", **Próxima Data** daqui a 7 dias. Clique em **Criar Plano**.
2. Clique no ícone **Editar** do plano, troque a **Frequência** para
   "Quinzenal" e clique em **Salvar**.
3. Clique no ícone **Histórico** do "Teste mensal do gerador (dia 31)".

**Resultado esperado:** passo 1, "Plano de manutenção criado!" e o plano na
lista com a frequência "Semanal". Passo 2, "Plano atualizado!" e "Quinzenal".
Passo 3, abre uma janela com as OS desse plano (com a OS gerada no MAN-11, se
ele já foi feito); **Esc** fecha a janela.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-15 · Próxima data do plano com ano errado

**Pré-condição:** logado como `teste.manutencao`, editando o plano do MAN-14.

**Passos**

1. Na **Próxima Data**, digite o dia e o mês com o ano só `27`. Tente salvar.
2. Tente uma data depois de 2100.
3. Clique em **Cancelar** e recarregue a página.

**Resultado esperado:** nada é gravado: o navegador avisa o limite de data e a
janela continua aberta; se de algum jeito a data chegar ao sistema, ele mostra
"Próxima data inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100)."
Passo 3, o plano continua com a data de antes. (A decisão DP-22 do roteiro do
portal vale igual.)

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-16 · Calibração

**Pré-condição:** logado como `teste.manutencao`.

**Passos**

1. Abra **Calibração** (página **Calibração de Equipamentos**) e clique em
   **Nova calibração**.
2. Escolha o equipamento "Monitor multiparamétrico leito 1 (MON-01)", **Data
   da calibração** 31/08/2026, **Próxima calibração** com o ano só `27`,
   **Órgão/Empresa** e **Responsável técnico** inventados e o **Resultado**
   "Conforme". Clique em **Salvar**.
3. Corrija a **Próxima calibração** para 28/02/2027 e clique em **Salvar**.
4. Em **Situação**, escolha "Vencidas" e clique em **Filtrar**. Depois use o
   **Voltar** do navegador.

**Resultado esperado:** passo 2, nada é gravado: o navegador avisa o limite e
a janela continua aberta (se a data chegar ao sistema: "Data da calibração ou
próxima calibração inválida. Confira o dia e o ano (4 dígitos, de 1900 a
2100)."). Passo 3, "Calibração registrada!" e a calibração aparece na lista
com a **Próxima** 28/02/2027. Passo 4, a calibração some (não está vencida) e,
com o **Voltar**, a lista sem filtro volta.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-17 · Estoque: nova peça e movimentação

**Pré-condição:** logado como `teste.manutencao`.

**Passos**

1. Abra **Estoque**. Em **Nível**, escolha "Estoque Baixo" e clique em
   **Buscar**; depois volte para "Todos" e **Buscar**.
2. Clique em **Nova Peça**. **Nome** `Lâmpada de teste`, **Código** `LAM-01`,
   **Quantidade Inicial** `10`, **Qtd. Mínima** `2`, **Unidade** `un`. Clique
   em **Adicionar Peça**.
3. Clique no ícone **Editar** da lâmpada. Em **Lançar Movimentação**, **Tipo**
   "Saída", **Quantidade** `3`, **Motivo (opcional)** `teste`; clique em
   **Lançar**.

**Resultado esperado:** passo 1, só o FUS-10 aparece como estoque baixo; com
"Todos", as três peças. Passo 2, "Peça adicionada ao estoque!". Passo 3,
"Movimentação registrada!" e a quantidade atual passa a 7.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-18 · Estoque: excluir peça já usada em OS

**Pré-condição:** logado como `teste.manutencao`; o MAN-09 feito (o filtro
FLT-01 foi usado numa OS) e a lâmpada do MAN-17 cadastrada.

**Passos**

1. Em **Estoque**, na linha do "Filtro de ar G4", clique no botão vermelho da
   lixeira e confirme ("Tem certeza que deseja excluir esta peça?").
2. Abra a peça (ícone **Editar**) e confira a movimentação. Clique em
   **Voltar**.
3. Exclua a "Lâmpada de teste" (que não foi usada em OS) do mesmo jeito.

**Resultado esperado:** passo 1, a peça **não** é excluída e aparece "Esta
peça já foi usada em ordens de serviço e não pode ser excluída. Para tirá-la
de uso, edite a peça e mude a situação para Inativo." Passo 2, as entradas e
saídas da peça continuam lá (a do MAN-09 inclusive). Passo 3, "Peça removida
do estoque." e a lâmpada some. (A decisão DP-23 do roteiro do portal vale
igual.)

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-19 · Técnicos

**Pré-condição:** logado como `teste.manutencao`.

**Passos**

1. Abra **Técnicos** (página **Equipe Técnica**).
2. Clique em **Novo Técnico**. **Nome** `Técnico Fictício de Teste`,
   **Especialidade** `Refrigeração`, **Telefone** `(00) 90000-0000`, **Email**
   `tecnico.ficticio@example.com`; clique em **Adicionar**.
3. Abra o **Dashboard**.

**Resultado esperado:** passo 1, os 2 técnicos cadastrados, com a situação.
Passo 2, "Técnico adicionado!" e o técnico aparece na lista. Passo 3, o
**Resumo** mostra **Técnicos Ativos 3**.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-20 · Calendário

**Pré-condição:** logado como `teste.manutencao`; o MAN-11 e o MAN-16 feitos.

**Passos**

1. Abra **Calendário**.
2. Use a seta **Próximo mês** até fevereiro do ano que vem; clique em
   **Hoje**.
3. Em fevereiro, confira a lista **Eventos de** embaixo do calendário.

**Resultado esperado:** o título mostra "Calendário — <mês> <ano>", as colunas
vão de **Seg** a **Dom** e o dia de hoje está destacado. O calendário mostra as
**próximas datas dos planos de preventiva** (em azul) e as **próximas
calibrações** (em laranja). As setas andam um mês por vez, sem pular nem
repetir mês; fevereiro mostra 28 dias (29 em ano bissexto); **Hoje** volta ao
mês atual. Passo 3, "Teste mensal do gerador (dia 31) - Gerador principal" (a
data do MAN-11) e, em fevereiro de 2027, a calibração do monitor do MAN-16.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-21 · Limpeza e inspeções

**Pré-condição:** logado como `teste.manutencao`.

**Passos**

1. Abra **Limpeza** (**Execuções de limpeza**) e confira **Checklists** e
   **Registrar**.
2. Use o filtro **De** / **Até** com os últimos 30 dias e clique em
   **Buscar**.
3. No endereço da página, troque as datas do filtro por uma data que não
   existe (por exemplo `de=2026-02-31&ate=abc`) e abra.
4. Abra **Inspeções** e confira **Rotas** e **Nova inspeção**.

**Resultado esperado:** as páginas abrem sem erro (**Checklists de Limpeza**,
**Registrar execução de limpeza**, **Inspeções**). Passo 2, "Nenhuma execução
no período." (o ambiente não tem execuções) e as datas ficam no endereço.
Passo 3, a página abre normalmente e o campo **De** fica em branco (a data
inválida vale como campo vazio, sem erro).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-31 · A rotina automática gera a preventiva vencida e avisa o atraso ◆

**Pré-condição:** a TI dispara a rotina da Manutenção à mão (como no MAN-30).
Logado como `teste.manutencao`; o MAN-14 feito.

**Passos**

1. Em **Manutenção**, edite o plano "Inspeção da bomba (teste)" e ponha a
   **Próxima Data** de ontem. Clique em **Salvar**.
2. Peça à TI para disparar a rotina e recarregue a página.
3. Abra **Notificações**.
4. Clique em "Preventiva gerada: Inspeção da bomba (teste)".
5. Peça à TI para disparar a rotina de novo e abra **Notificações**.

**Resultado esperado:** passo 1, "Plano atualizado!" e a **Próxima Data** com
"(Atrasada)". Passo 2, a **Próxima Data** passa para daqui a 14 dias
(quinzenal, contando de hoje). Passo 3, uma notificação "Preventiva gerada:
Inspeção da bomba (teste)" e um aviso "Manutenção "Inspeção da bomba (teste)"
do equipamento "Bomba de infusão 07" está atrasada.". Passo 4, abre a OS
"[Preventiva] Inspeção da bomba (teste)". Passo 5, nenhum aviso repetido. O
registro da rotina (que a TI vê) traz só quantidades, nunca nomes.

> **◆ Diferente do portal atual** — **Antes:** o aviso "Manutenção Atrasada"
> era gravado quando alguém abria **Notificações**, e só para quem abria.
> **Agora:** quem grava é a rotina, um por plano atrasado por dia, para quem
> pode editar a manutenção (com e-mail, se o e-mail estiver ligado); abrir a
> tela não grava nada (decisão padrão, a confirmar pelo dono). A próxima data
> segue as duas regras do portal: pela rotina, conta a partir de hoje; pelo
> botão **Gerar OS** (MAN-11 a MAN-13), a partir da data do plano.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-22 · Link anônimo da OS

**Pré-condição:** logado como `teste.manutencao`, numa OS concluída; uma
janela anônima.

**Passos**

1. No quadro **Link Anônimo**, clique em **Gerar Link Anônimo**.
2. Copie o código depois de `token=` e abra, na janela anônima,
   `<endereço do ambiente>/app/publico/manutencao/os?token=<código>`.

**Resultado esperado:** passo 1, "Link anônimo gerado! Token: ..." e o link
aparece no quadro, no formato do portal atual
(`.../index.php?m=manutencao&page=anonymous-os&token=...`; depois da troca ele
leva à página nova). Passo 2, abre a OS (número, descrição e situação) sem
pedir login.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-23 · Exportar e imprimir a lista de OS

**Pré-condição:** logado como `teste.manutencao`.

**Passos**

1. Em **Ordens de Serviço**, clique em **CSV**.
2. Clique em **Imprimir**.

**Resultado esperado:** passo 1, o navegador baixa
`ordens_servico_<data>_<hora>.csv` com as OS (inclusive a do MAN-07). Passo
2, abre numa aba nova a lista pronta para impressão (sem menus), com as OS.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-24 · Mapa de Calor, ANVISA, QR Codes e Notificações ◆

**Pré-condição:** logado como `teste.manutencao`.

**Passos**

1. No menu, clique em **QR Codes** e em **Novo local**. **Nome do local**
   `Recepção (teste)`, **Setor** "UTI", **Criar**.
2. Confira o link do local na lista e clique em **Copiar**.
3. No menu, clique em **Notificações**. Recarregue a página.
4. No menu, clique em **Mapa de Calor** e em **Últimos 90 dias**.
5. No menu, clique em **ANVISA**.

**Resultado esperado:** passo 1, "Local criado! Token: ..." e o local na
lista. Passo 2, o link está no formato do portal atual
(`.../index.php?m=manutencao&page=qr-scan&token=...`), o mesmo que já está
impresso nos QR das paredes. Passo 3, o quadro **Atenção** mostra "Estoque
Baixo: Peça "Fusível 10A" com estoque baixo: 3/10." e, mesmo depois de
recarregar, a lista continua em "Nenhuma notificação." (se a TI já disparou a
rotina no MAN-30, aparecem os avisos dela, como "Estoque baixo: Fusível 10A",
mas nenhum "Estoque Baixo" gravado por abrir a tela). Passo 4, **Mapa de Calor
por Setor** com a UTI na tabela; o período fica no endereço. Passo 5,
**Relatório ANVISA** com as seções **Calibrações Vencidas** e **Manutenções
Preventivas Atrasadas**.

> **◆ Diferente do portal atual** — **Antes:** abrir Notificações gravava uma
> notificação de "Estoque Baixo" (e de "Manutenção Atrasada") a cada dia.
> **Agora:** o aviso aparece no quadro **Atenção**, sem gravar nada (decisão
> padrão, a confirmar pelo dono).

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-28 · O QR do local no celular, sem login

**Pré-condição:** um celular **sem** estar logado; o código do local criado no
MAN-24 (o que vem depois de `token=`).

**Passos**

1. Abra `<endereço do ambiente>/app/publico/manutencao/local?token=<código>`
   (é o que o QR da parede abre depois da troca).
2. Toque em **Limpeza**.
3. Toque em **Nova solicitação** e depois em **Manutenção**. Em **O que está
   acontecendo?** escreva `Tomada solta na recepção (teste)`, um detalhe
   inventado e toque em **Enviar chamado**.

**Resultado esperado:** passo 1, a página do local "Recepção (teste)", sem
pedir login e sem rolar de lado. Passo 2, "Registrado!" e "Solicitacao de
limpeza registrada (OS ...) para o local ...". Passo 3, "Chamado ... aberto com
sucesso para o local ...".

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-29 · Endereços antigos: o aviso gravado e a etiqueta lida

**Pré-condição:** o MAN-28 feito; logado como `teste.manutencao`.

**Passos**

1. Abra **Notificações** e clique em "Solicitacao de limpeza".
2. Numa janela anônima (sem login), abra
   `<endereço do ambiente>/app/manutencao/equipamentos/buscar?codigo=<código do monitor do MAN-06>`
   (é o que o QR da etiqueta abre depois da troca) e entre como
   `teste.manutencao`.

**Resultado esperado:** passo 1, o aviso (gravado com o link no formato do
portal atual) abre a OS da limpeza do MAN-28. Passo 2, o app pede o login e,
depois dele, abre o histórico do monitor.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-25 · Configurações do módulo ◆

**Pré-condição:** logado como `teste.manutencao` (e, depois, como `admin`).

**Passos**

1. No menu, clique em **Configurações do módulo**.
2. Confira as abas.
3. Como `admin`, abra a mesma página e a aba **Setores**.

**Resultado esperado:** passo 2, o Gestor vê só a aba **Categorias de
equipamentos**, com Monitor multiparamétrico, Bomba de infusão,
Ar-condicionado e Gerador. Passo 3, a aba **Setores** lista UTI, Centro
Cirúrgico, Enfermaria 2º andar e Casa de máquinas.

> **◆ Diferente do portal atual** — as abas ficam na Administração do app
> (`/app/admin/manutencao`), com o botão **Abrir o módulo** de volta.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

---

## Não deve acontecer e celular

### MAN-26 · Não deve acontecer: abrir a Manutenção sem acesso

**Pré-condição:** logado como `teste.qualidade` (e, depois, como Bruno,
`000.000.002-72` / `Teste@2026`).

**Passos**

1. Confira os cartões do Início.
2. Na barra de endereço, digite `<endereço do ambiente>/app/manutencao` e
   tecle Enter.

**Resultado esperado:** passo 1, não há cartão **Manutenção**. Passo 2, "Você
não tem acesso a este módulo. Solicite ao administrador." e nenhuma lista.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |

### MAN-27 · Manutenção no celular

**Pré-condição:** celular com o navegador, logado como `teste.manutencao`.

**Passos**

1. Abra o **Dashboard**.
2. Abra **Equipamentos** e toque em **Menu do módulo** para abrir o menu.
3. Abra **Ordens de Serviço**, crie uma OS e mude o status dela na lista
   (escolha e toque em **Aplicar**).
4. Abra **Buscar por código** e busque o monitor.

**Resultado esperado:** o Dashboard abre sem rolar de lado; o menu abre e
fecha; nenhuma tela rola de lado; as listas viram cartões; a OS é criada e o
status muda ("Status atualizado!" no próprio cartão); a busca por código abre
o equipamento.

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |
