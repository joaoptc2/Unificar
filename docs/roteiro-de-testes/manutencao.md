# Roteiro de testes — Manutenção

Versão para testes de 09/12/2026. Para a equipe da manutenção (técnicos e
gestão) e a engenharia clínica. Não é preciso saber programar.

O módulo **Manutenção** controla os **equipamentos**, as **ordens de serviço
(OS)**, os **planos de manutenção preventiva**, as **calibrações**, o
**estoque de peças**, os **técnicos**, a **limpeza** e as **inspeções**, com
painel, calendário e indicadores.

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes. A senha
  de teste é `Teste@2026` e só existe no ambiente de testes.
- **Dados fictícios:** escreva só textos inventados nas OS, planos e peças.
  Nada de nome de paciente, CPF, telefone ou senha real. Não envie foto de
  pessoa nem de documento.
- **Como anotar:** marque **OK** se aconteceu o que está em "Resultado
  esperado"; **Falhou** se não, e escreva em "Observação" o que apareceu (a
  mensagem exata e a tela). Informe o ID do caso ao relatar.
- **★ Mudou nesta versão:** casos que conferem uma correção desta versão.
- **Datas:** os chamados de exemplo são criados no dia em que a TI monta o
  ambiente, nos dias 1, 15, 29, 30 e 31 dos últimos 6 meses. Onde o roteiro
  fala em "ano que vem", conte a partir desse dia. Os exemplos com ano usam um
  ambiente montado em dezembro de 2026.
- **Cuidado com o que vale para todos:** "Gerar OS" num plano muda a próxima
  data dele para todos os testadores. Combine quem testa os planos (MAN-11 a
  MAN-13) ou peça à TI para zerar o ambiente antes.
- Para voltar ao estado inicial, peça à TI para **zerar o ambiente**.

### Contas e dados usados neste roteiro

| Login | Perfil | O que vê na Manutenção |
|---|---|---|
| `teste.manutencao` | Gestor da manutenção | Tudo: painel, equipamentos, OS, preventivas, calibração, estoque, técnicos, limpeza, inspeções, indicadores, configuração |
| `teste.qualidade` | Qualidade | Não tem acesso à Manutenção (para o "não deve acontecer") |
| `000.000.002-72` (Bruno, senha `Teste@2026`) | Funcionário da manutenção com o acesso padrão | Não tem acesso ao módulo (o acesso é dado pela TI) |

**Dados já cadastrados**

| O quê | Detalhe |
|---|---|
| Equipamentos | MON-01 (monitor, UTI), BIN-07 (bomba de infusão, UTI, crítica), AC-CC1 (ar-condicionado, Centro Cirúrgico), GER-01 (gerador, Casa de máquinas, crítico), MON-12 (monitor, enfermaria) |
| Planos de preventiva | "Teste mensal do gerador (dia 31)" — mensal, próxima data **31/01 do ano que vem**; "Limpeza de filtros (fim do mês)" — mensal, próxima data no **último dia do mês que vem**; "Preventiva trimestral do monitor" — trimestral, próxima data **30/11/2027** |
| Ordens de serviço | "Chamado de teste N (aberto em dd/mm)", abertas nos dias 1, 15, 29, 30 e 31 dos últimos 6 meses (quando o dia existe); as do mês atual estão abertas ou em andamento, as antigas concluídas ou canceladas |
| Peças | FLT-01 Filtro de ar G4 (12; mínimo 5), FUS-10 Fusível 10A (3; mínimo 10 — **estoque baixo**), CAB-ECG Cabo de ECG 5 vias (4; mínimo 2) |
| Técnicos | Teste Manutenção (perfil fictício) e Bruno Fictício Souza, ambos "disponível" |

**Corrigido nesta versão:** no Painel, o **Resumo** mostrava **Técnicos
Ativos 0** mesmo com técnicos cadastrados (o painel contava uma situação que
não existe no cadastro). Agora conta quem está disponível, ocupado ou de
folga; só o inativo fica de fora (MAN-01 e MAN-19).

## Lista dos casos

| ID | Caso | Perfil | ★ |
|---|---|---|---|
| MAN-01 | Abrir o módulo (Painel) | teste.manutencao | ★ |
| MAN-02 | Gráfico "OS por mês (últimos 6 meses)" | teste.manutencao | ★ |
| MAN-03 | Indicadores: "OS por Mês (Últimos 6 Meses)" | teste.manutencao | ★ |
| MAN-04 | Equipamentos: lista, filtros e cadastro | teste.manutencao | |
| MAN-05 | Datas do equipamento com ano errado | teste.manutencao | ★ |
| MAN-06 | Etiquetas e busca por código | teste.manutencao | |
| MAN-07 | Ordens de serviço: lista, filtros e nova OS | teste.manutencao | |
| MAN-08 | Mudar o status de uma OS | teste.manutencao | |
| MAN-09 | Editar OS, usar peça e estoque insuficiente | teste.manutencao | |
| MAN-10 | Data prevista da OS com ano errado | teste.manutencao | ★ |
| MAN-11 | Plano mensal no dia 31: "Gerar OS" vai para o fim de fevereiro | teste.manutencao | ★ |
| MAN-12 | Plano de fim de mês: "Gerar OS" vai para o último dia do mês seguinte | teste.manutencao | ★ |
| MAN-13 | Plano trimestral em 30/11/2027 vai para 29/02/2028 | teste.manutencao | ★ |
| MAN-14 | Novo plano, editar e histórico | teste.manutencao | |
| MAN-15 | Próxima data do plano com ano errado | teste.manutencao | ★ |
| MAN-16 | Calibração | teste.manutencao | ★ |
| MAN-17 | Estoque: nova peça e movimentação | teste.manutencao | |
| MAN-18 | Estoque: excluir peça já usada em OS | teste.manutencao | ★ |
| MAN-19 | Técnicos | teste.manutencao | ★ |
| MAN-20 | Calendário | teste.manutencao | |
| MAN-21 | Limpeza e inspeções | teste.manutencao | |
| MAN-22 | Link anônimo da OS | teste.manutencao + qualquer pessoa | |
| MAN-23 | Exportar e imprimir listas | teste.manutencao | |
| MAN-24 | Mapa de Calor, ANVISA, QR Codes e Notificações | teste.manutencao | |
| MAN-25 | Configurações do módulo | teste.manutencao | |
| MAN-26 | Não deve acontecer: abrir a Manutenção sem acesso | teste.qualidade, Bruno | |
| MAN-27 | Manutenção no celular | teste.manutencao | |

---

## Uso do dia a dia (`teste.manutencao`)

### MAN-01 · Abrir o módulo (Painel) ★

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. No Início, clique no cartão **Manutenção**.
2. Confira o menu lateral e o painel.

**Resultado esperado:** abre o **Dashboard** com os cartões **Equipamentos**
(5), **OS Abertas**, **OS Atrasadas** e **Estoque Baixo** (1, o fusível); os
gráficos **OS por mês (últimos 6 meses)** e **OS por status**; a tabela
**Últimas Ordens de Serviço** (com **Ver todas**) e o **Resumo**
(**Equipamentos Ativos** 5, **OS Concluídas**, **Técnicos Ativos** 2,
**Peças em Estoque** 3). O menu tem **Dashboard**,
**Equipamentos**, **Ordens de Serviço**, **Calendário**, **Estoque**,
**Manutenção**, **Calibração**, **Limpeza**, **Inspeções**, **Técnicos**,
**Indicadores**, **Mapa de Calor**, **ANVISA**, **Buscar por código**, **QR
Codes**, **Notificações** e **Configurações do módulo**.

> **★ Mudou nesta versão** — **Antes:** o **Resumo** mostrava **Técnicos
> Ativos 0** mesmo com técnicos cadastrados. **Agora:** conta os técnicos que
> não estão inativos (aqui, 2). **Como conferir:** o Resumo.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-02 · Gráfico "OS por mês (últimos 6 meses)" ★

**Pré-condição:** logado como `teste.manutencao`, no **Dashboard**.

**Passos**
1. Leia os meses embaixo do gráfico **OS por mês (últimos 6 meses)**.
2. Passe o mouse em cada barra e anote a quantidade de cada mês.
3. Se o teste for feito num dia **29, 30 ou 31**, repare com atenção no
   mês seguinte a um mês curto (fevereiro, abril, junho, setembro ou
   novembro).

**Resultado esperado:** aparecem exatamente **6 meses seguidos**, terminando
no mês atual, cada um **uma vez só** (os nomes vêm abreviados em inglês: num
ambiente de dezembro de 2026, "Jul/26, Aug/26, Sep/26, Oct/26, Nov/26,
Dec/26"). Nenhum mês repetido e nenhum mês faltando, em qualquer dia do mês.
As quantidades batem com a tabela do MAN-03.

> **★ Mudou nesta versão** — **Antes:** os meses eram contados como "hoje
> menos N meses": nos dias 29, 30 e 31 um mês aparecia duas vezes (com a mesma
> contagem) e outro sumia (em 31/03, novembro e fevereiro sumiam). **Agora:**
> o gráfico parte sempre do dia 1 e mostra os 5 meses anteriores e o atual.
> **Como conferir:** passos 1 a 3.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-03 · Indicadores: "OS por Mês (Últimos 6 Meses)" ★

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. No menu, clique em **Indicadores**.
2. Confira os quadros e a tabela **OS por Mês (Últimos 6 Meses)**.

**Resultado esperado:** a página **Indicadores e KPIs** traz **OS por
Status**, **OS por Tipo**, **Equipamentos por Criticidade** e a tabela **OS
por Mês (Últimos 6 Meses)** com **6 linhas** (no formato ano-mês, por exemplo
2026-07 a 2026-12), cada uma com o mês inteiro, e as mesmas quantidades do
gráfico do painel (MAN-02).

> **★ Mudou nesta versão** — **Antes:** a tabela mostrava até 7 linhas, a
> primeira com só uma parte do mês. **Agora:** as mesmas 6 do painel, meses
> inteiros. **Como conferir:** passo 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-04 · Equipamentos: lista, filtros e cadastro

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. Abra **Equipamentos**. Filtre por **Setor** "UTI" e depois por
   **Criticidade** "Crítica".
2. Limpe os filtros e clique em **Novo Equipamento**. Preencha **Nome**
   `Desfibrilador de teste`, **Fabricante** e **Modelo** inventados, **Data
   Aquisição** 31/01/2026, **Instalação** 28/02/2026. Escolha setor,
   categoria e criticidade e salve.
3. Abra o equipamento criado.

**Resultado esperado:** passo 1, só os equipamentos da UTI; depois só os
críticos. Passo 2, "Equipamento adicionado! Código de identificação: ..."
(um número de 12 dígitos, mostrado em grupos de 4, por exemplo
`1084 7569 6697`). Passo 3, as datas aparecem como digitadas
(31/01/2026 e 28/02/2026).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-05 · Datas do equipamento com ano errado ★

**Pré-condição:** logado como `teste.manutencao`, editando o "Desfibrilador
de teste" (MAN-04).

**Passos**
1. Em **Data Aquisição**, digite o dia e o mês e, no ano, só `27` (sem
   completar). Tente salvar.
2. Em **Instalação**, tente um ano depois de 2100 (por exemplo 31/12/2101).
   Tente salvar.
3. Volte às datas certas e salve.

**Resultado esperado:** passos 1 e 2, nada é gravado: o navegador avisa que o
valor deve ser 01/01/1900 ou posterior (ou 31/12/2100 ou anterior), ou o
sistema mostra "Data de aquisição ou de instalação inválida. Confira o dia e
o ano (4 dígitos, de 1900 a 2100)." Passo 3, "Equipamento atualizado!".

> **★ Mudou nesta versão** — **Antes:** o Chrome mandava o ano de 2 dígitos
> como 0027 e o sistema gravava, sem aviso; uma data impossível dava erro na
> tela. **Agora:** as datas da manutenção só aceitam dia de calendário real e
> ano de 4 dígitos entre 1900 e 2100, com aviso já no navegador. **Como
> conferir:** passos 1 e 2.

> **Decisão para confirmar (DP-22, Manutenção)** — o sistema faz assim: a
> faixa de 1900 a 2100 vale para todas as datas da manutenção. A alternativa
> é: faixas por campo. Além de marcar OK ou Falhou, escreva na observação
> "confirmo" ou "prefiro a alternativa" e por quê (o resultado esperado acima
> continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-06 · Etiquetas e busca por código

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. Em **Equipamentos**, marque dois equipamentos na lista e clique em
   **Etiquetas dos selecionados**. Abra a impressão (pode cancelar).
2. Copie o código de identificação de um equipamento (12 dígitos, aparece na
   página dele).
3. No menu, clique em **Buscar por código**, cole em **Código de
   identificação (12 dígitos)** e clique em **Buscar**.

**Resultado esperado:** passo 1, abre a página com o título (na aba do
navegador) "Etiquetas de equipamento (2)", o texto "2 etiqueta(s)", as opções
de tamanho, uma etiqueta por equipamento (com QR code) e o botão
**Imprimir**. Passo
3, abre o equipamento certo.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-07 · Ordens de serviço: lista, filtros e nova OS

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. Abra **Ordens de Serviço**. Filtre o **Status** "Concluída" e depois o
   **Tipo** "Preventiva".
2. Em **Buscar**, digite `aberto em 31` e filtre.
3. Limpe os filtros e clique em **Nova OS**. **Título** `Troca de lâmpada
   (teste)`, **Prioridade** "Média", **Equipamento (opcional)** "Nenhum",
   **Responsável** "Teste Manutenção (perfil fictício)", **Data Prevista**
   daqui a 3 dias, uma **Descrição** inventada. Salve.

**Resultado esperado:** passo 1, a lista filtra (colunas **OS**, **Título**,
**Tipo**, **Prioridade**, **Status**, **Responsável**, **Data**, **Ações**).
Passo 2, só os chamados abertos num dia 31. Passo 3, "OS OS-... criada com
sucesso!" e a OS aparece no alto da lista como **Aberta**.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-08 · Mudar o status de uma OS

**Pré-condição:** logado como `teste.manutencao`, em **Ordens de Serviço**.

**Passos**
1. Na OS do MAN-07, troque o status na própria lista para "Em Andamento".
2. Troque para "Concluída".
3. Volte ao **Dashboard**.

**Resultado esperado:** passos 1 e 2, "Status atualizado!" a cada troca.
Passo 3, **OS Concluídas** aumentou 1 e **OS Abertas** voltou ao número de
antes.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-09 · Editar OS, usar peça e estoque insuficiente

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. Em **Ordens de Serviço**, clique no ícone **Editar** de um chamado
   **Em Andamento** do mês atual.
2. Preencha **Solução** (texto inventado), **Horas de Trabalho** `2` e
   clique em **Salvar Alterações**.
3. Em **Peças Utilizadas**, escolha "FLT-01 - Filtro de ar G4 (est: 12)",
   **Quantidade** `2` e clique em **Adicionar Peça**.
4. Escolha "FUS-10 - Fusível 10A (est: 3)", **Quantidade** `5`, **Adicionar
   Peça**.
5. Abra **Estoque**.

**Resultado esperado:** passo 2, "OS atualizada!". Passo 3, "Peça
adicionada." e a peça aparece na OS. Passo 4, "Estoque insuficiente para
esta peça." e nada muda. Passo 5, o filtro FLT-01 está com 10.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-10 · Data prevista da OS com ano errado ★

**Pré-condição:** logado como `teste.manutencao`, em **Nova OS**.

**Passos**
1. Preencha o **Título** e, em **Data Prevista**, digite o dia e o mês com o
   ano só `27`. Tente salvar.

**Resultado esperado:** nada é gravado: o navegador avisa que a data deve ser
01/01/1900 ou posterior, ou o sistema mostra "Data agendada inválida. Confira
o dia e o ano (4 dígitos, de 1900 a 2100)."

> **★ Mudou nesta versão** — **Antes:** a OS era gravada para o ano 27, sem
> aviso. **Agora:** é recusada. **Como conferir:** passo 1.

> **Decisão para confirmar (DP-22, Manutenção)** — o sistema faz assim: a
> faixa de 1900 a 2100 vale para todas as datas da manutenção. A alternativa
> é: faixas por campo. Além de marcar OK ou Falhou, escreva na observação
> "confirmo" ou "prefiro a alternativa" e por quê (o resultado esperado acima
> continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-11 · Plano mensal no dia 31: "Gerar OS" vai para o fim de fevereiro ★

**Pré-condição:** logado como `teste.manutencao`; ninguém gerou OS deste plano
ainda.

**Passos**
1. No menu, clique em **Manutenção** (página **Manutenção Preventiva**).
2. Na linha "Teste mensal do gerador (dia 31)", confira a **Próxima Data**
   (31/01 do ano que vem).
3. Clique no botão verde **Gerar OS** (passe o mouse para ver o nome) e
   confirme ("Gerar OS preventiva para ...?").
4. Confira a **Próxima Data** e a **Última Execução**.
5. Abra **Ordens de Serviço**.

**Resultado esperado:** passo 3, "OS OS-... criada! Próxima manutenção:
AAAA-02-28" (a data aparece em ano-mês-dia; 29 se o ano for bissexto). Passo
4, **Próxima Data** **28/02** do ano que vem (ou 29/02 em ano bissexto) e
**Última Execução** com a data e a hora de agora. Passo 5, há uma OS nova
"Manutenção: Teste mensal do gerador (dia 31)".

> **★ Mudou nesta versão** — **Antes:** 31/01 + 1 mês ia para 03/03 (02/03 em
> ano bissexto): fevereiro ficava sem preventiva e o plano seguia 03/04,
> 03/05... **Agora:** se o dia não existe no mês seguinte, fica o último dia
> dele (28/02). Depois de fevereiro, o plano fica no dia 28 (quem quiser
> voltar para o dia 31 edita a data). **Como conferir:** passos 3 e 4. Vale
> também para a rotina automática que gera as preventivas.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-12 · Plano de fim de mês: "Gerar OS" vai para o último dia do mês seguinte ★

**Pré-condição:** logado como `teste.manutencao`, em **Manutenção
Preventiva**.

**Passos**
1. Confira a **Próxima Data** de "Limpeza de filtros (fim do mês)" (o último
   dia do mês que vem).
2. Clique em **Gerar OS** e confirme.

**Resultado esperado:** a próxima data passa para o **último dia do mês
seguinte** (por exemplo, de 31/01 para 28/02, de 28/02 para 28/03, de 30/04
para 30/05) — nunca o dia 1, 2 ou 3 de outro mês.

> **★ Mudou nesta versão** — mesma correção do MAN-11. **Como conferir:**
> passo 2.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-13 · Plano trimestral em 30/11/2027 vai para 29/02/2028 ★

**Pré-condição:** logado como `teste.manutencao`, em **Manutenção
Preventiva**; "Preventiva trimestral do monitor" com **Próxima Data**
30/11/2027.

**Passos**
1. Clique em **Gerar OS** desse plano e confirme.

**Resultado esperado:** "OS OS-... criada! Próxima manutenção: 2028-02-29" e a
**Próxima Data** **29/02/2028**.

> **★ Mudou nesta versão** — **Antes:** 30/11/2027 + 3 meses dava 01/03/2028.
> **Agora:** 29/02/2028 (2028 é bissexto). **Como conferir:** passo 1.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-14 · Novo plano, editar e histórico

**Pré-condição:** logado como `teste.manutencao`, em **Manutenção
Preventiva**.

**Passos**
1. Clique em **Novo Plano**. **Título** `Inspeção da bomba (teste)`,
   **Equipamento** "BIN-07 - Bomba de infusão 07", **Frequência** "Semanal",
   próxima data daqui a 7 dias. Salve.
2. Clique no ícone **Editar** do plano, troque a frequência para "Quinzenal"
   e salve.
3. Clique no ícone **Histórico** do "Teste mensal do gerador (dia 31)".

**Resultado esperado:** passo 1, "Plano de manutenção criado!". Passo 2,
"Plano atualizado!". Passo 3, abre a lista das OS desse equipamento (com a OS
gerada no MAN-11, se ele já foi feito).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-15 · Próxima data do plano com ano errado ★

**Pré-condição:** logado como `teste.manutencao`, editando o plano do MAN-14.

**Passos**
1. Na próxima data, digite o dia e o mês com o ano só `27`. Tente salvar.
2. Tente uma data depois de 2100.

**Resultado esperado:** nada é gravado: o navegador avisa o limite de data,
ou o sistema mostra "Próxima data inválida. Confira o dia e o ano (4 dígitos,
de 1900 a 2100)." O plano fica com a data de antes.

> **★ Mudou nesta versão** — **Antes:** o ano 0027 era gravado; a rotina
> automática via a data no passado e gerava a OS no mesmo dia. **Agora:** é
> recusado. **Como conferir:** passos 1 e 2.

> **Decisão para confirmar (DP-22, Manutenção)** — o sistema faz assim: a
> faixa de 1900 a 2100 vale para todas as datas da manutenção. A alternativa
> é: faixas por campo. Além de marcar OK ou Falhou, escreva na observação
> "confirmo" ou "prefiro a alternativa" e por quê (o resultado esperado acima
> continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-16 · Calibração ★

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. Abra **Calibração** e clique em **Nova calibração**.
2. Escolha o equipamento "MON-01", **Data da calibração** 31/08/2026,
   **Próxima calibração** 28/02/2027, **Órgão/Empresa** e **Responsável
   técnico** inventados, um **Resultado**. Clique em **Salvar**.
3. Repita com a **Próxima calibração** com o ano só `27` e tente salvar.
4. Use o filtro **Situação**.

**Resultado esperado:** passo 2, "Calibração registrada!" e a calibração
aparece na lista. Passo 3, nada é gravado: o navegador avisa o limite, ou o
sistema mostra "Data da calibração ou próxima calibração inválida. Confira o
dia e o ano (4 dígitos, de 1900 a 2100)." Passo 4, a lista filtra.

> **★ Mudou nesta versão** — **Antes:** a calibração aceitava o ano de 2
> dígitos. **Agora:** só ano de 1900 a 2100. **Como conferir:** passo 3.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-17 · Estoque: nova peça e movimentação

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. Abra **Estoque**. Em **Nível**, escolha "Estoque Baixo"; depois volte
   para "Todos".
2. Clique em **Nova Peça**. **Nome** `Lâmpada de teste`, **Código**
   `LAM-01`, **Quantidade Inicial** `10`, **Qtd. Mínima** `2`, **Unidade**
   `un`. Clique em **Adicionar Peça**.
3. Clique no ícone **Editar** da lâmpada. Em **Lançar Movimentação**, **Tipo**
   "Saída", **Quantidade** `3`, **Motivo (opcional)** `teste`; clique em
   **Lançar**.

**Resultado esperado:** passo 1, o FUS-10 aparece como estoque baixo. Passo
2, "Peça adicionada ao estoque!". Passo 3, "Movimentação registrada!" e a
quantidade atual passa a 7.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-18 · Estoque: excluir peça já usada em OS ★

**Pré-condição:** logado como `teste.manutencao`; o MAN-09 feito (o filtro
FLT-01 foi usado numa OS) e a lâmpada do MAN-17 cadastrada.

**Passos**
1. Em **Estoque**, na linha do "Filtro de ar G4", clique no botão vermelho da
   lixeira e confirme ("Tem certeza que deseja excluir esta peça?").
2. Abra a peça (ícone **Editar**) e confira a movimentação.
3. Exclua a "Lâmpada de teste" (que não foi usada em OS) do mesmo jeito.

**Resultado esperado:** passo 1, a peça **não** é excluída e aparece "Esta
peça já foi usada em ordens de serviço e não pode ser excluída. Para tirá-la
de uso, edite a peça e mude a situação para Inativo." Passo 2, as entradas e
saídas da peça continuam lá. Passo 3, "Peça removida do estoque." e a
lâmpada some.

> **★ Mudou nesta versão** — **Antes:** excluir uma peça usada em OS apagava
> as entradas e saídas dela e depois falhava ("Não foi possível concluir a
> operação. Tente novamente."): a peça ficava, mas sem o histórico. O defeito
> existia também na produção. **Agora:** a exclusão é recusada antes, com o
> motivo e a saída. **Como conferir:** passos 1 e 2.

> **Decisão para confirmar (DP-23, Manutenção)** — o sistema faz assim:
> **Estoque:** peça já usada em OS não pode ser excluída; para tirá-la de uso,
> mudar a situação para Inativo. Não há uma alternativa pronta: diga se o seu
> setor concorda e, se não, o que esperava. Além de marcar OK ou Falhou,
> escreva na observação "confirmo" ou "prefiro a alternativa" e por quê (o
> resultado esperado acima continua valendo).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-19 · Técnicos ★

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. Abra **Técnicos** (página **Equipe Técnica**).
2. Clique em **Novo Técnico**. **Nome** `Técnico Fictício de Teste`,
   **Especialidade** `Refrigeração`, **Telefone** `(00) 90000-0000`, **Email**
   `tecnico@teste.invalid`; clique em **Adicionar**.

**Resultado esperado:** passo 1, os 2 técnicos cadastrados, com a situação.
Passo 2, o técnico aparece na lista, e o **Resumo** do painel passa a mostrar
**Técnicos Ativos 3** (antes desta versão, ficava sempre em 0).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-20 · Calendário

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. Abra **Calendário**.
2. Use as setas para ir até o mês que vem e depois até janeiro e fevereiro do
   ano que vem; clique em **Hoje**.
3. Se já fez o MAN-16, vá até o mês da próxima calibração cadastrada.

**Resultado esperado:** o título mostra "Calendário — <mês> <ano>" e as
colunas vão de **Seg** a **Dom**. O calendário mostra as **próximas datas dos
planos de preventiva** (em azul) e as **próximas calibrações** (em laranja):
"Limpeza de filtros (fim do mês)" no último dia do mês que vem (se o MAN-12
já foi feito, no último dia do mês seguinte, porque a execução adianta a
próxima data); "Teste mensal do gerador (dia 31)" em 31/01 do ano que vem (ou
em 28/02, se o MAN-11 já foi feito). As setas andam um mês por vez, sem pular nem repetir mês; fevereiro
mostra 28 dias (29 em ano bissexto). Passo 3, a calibração aparece no dia
certo.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-21 · Limpeza e inspeções

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. Abra **Limpeza** (**Execuções de limpeza**) e confira **Checklists** e
   **Registrar**.
2. Use o filtro **De** / **Até** com um período qualquer.
3. Abra **Inspeções** e confira **Rotas** e **Nova inspeção**.

**Resultado esperado:** as páginas abrem sem erro (sem execuções de exemplo,
a lista fica vazia). O filtro de datas funciona; uma data inválida no filtro
vale como campo em branco (não dá erro).

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-22 · Link anônimo da OS

**Pré-condição:** logado como `teste.manutencao`, editando uma OS; uma janela
anônima.

**Passos**
1. No quadro **Link Anônimo**, clique em **Gerar Link Anônimo**.
2. Copie o link que aparece e abra-o na janela anônima.

**Resultado esperado:** passo 1, "Link anônimo gerado! Token: ..." e o link
aparece no quadro. Passo 2, abre a OS (número, descrição e situação) sem
pedir login.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-23 · Exportar e imprimir listas

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. Em **Ordens de Serviço**, clique em **Imprimir**.
2. Volte e clique em **CSV**.

**Resultado esperado:** passo 1, abre a lista pronta para impressão (sem
menus), com as OS. Passo 2, o navegador baixa a planilha das OS.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-24 · Mapa de Calor, ANVISA, QR Codes e Notificações

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. Abra, uma de cada vez, **Mapa de Calor**, **ANVISA**, **QR Codes** e
   **Notificações**.

**Resultado esperado:** todas abrem sem erro. O **Mapa de Calor** mostra uma
linha por **setor** (Setor, OS, QR e Total), não por equipamento; o relatório
**ANVISA** mostra os equipamentos e as OS de exemplo.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-25 · Configurações do módulo

**Pré-condição:** logado como `teste.manutencao`.

**Passos**
1. No menu, clique em **Configurações do módulo**.
2. Confira as abas.

**Resultado esperado:** o perfil Gestor da manutenção vê só a aba
**Categorias de equipamentos** (a aba **Setores** é de quem tem as permissões
de setores, como o administrador), que lista Monitor multiparamétrico, Bomba
de infusão, Ar-condicionado e Gerador. Como `admin`, a aba **Setores** lista
UTI, Centro Cirúrgico, Enfermaria 2º andar e Casa de máquinas.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

---

## Não deve acontecer e celular

### MAN-26 · Não deve acontecer: abrir a Manutenção sem acesso

**Pré-condição:** logado como `teste.qualidade` (e, depois, como Bruno,
`000.000.002-72` / `Teste@2026`).

**Passos**
1. Confira os cartões do Início.
2. Na barra de endereço, digite o endereço do portal seguido de
   `index.php?m=manutencao&page=maintenance` e tecle Enter.

**Resultado esperado:** passo 1, não há cartão **Manutenção**. Passo 2,
**Acesso negado** com "Você não tem acesso a este módulo. Solicite ao
administrador." Nenhum plano é mostrado.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |

### MAN-27 · Manutenção no celular

**Pré-condição:** celular com o navegador, logado como `teste.manutencao`.

**Passos**
1. Abra o **Dashboard** e toque no botão de três tracinhos (☰) para abrir o
   menu.
2. Abra **Ordens de Serviço**, crie uma OS e mude o status dela na lista.
3. Abra **Buscar por código** e busque um equipamento.

**Resultado esperado:** o menu abre e fecha; os cartões e gráficos cabem na
tela; a lista de OS rola para o lado sem quebrar; a OS é criada e o status
muda ("Status atualizado!"); a busca por código abre o equipamento.

| OK | Falhou | Observação |
|:-:|:-:|---|
| ☐ | ☐ | |
