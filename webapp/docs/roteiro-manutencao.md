# Roteiro de testes — Manutenção (parte a) no app novo

Versão de 23/12/2026, para o app novo (migração total). É o roteiro de
[`docs/roteiro-de-testes/manutencao.md`](../../docs/roteiro-de-testes/manutencao.md)
reescrito para as telas do app, **com os mesmos códigos**, para comparar caso a
caso com o que os testadores já fizeram no portal atual
([plano, §7.3](migracao-total.md#73-roteiro-dos-testadores-no-app-novo-módulo-a-módulo)).
Esta é a **parte (a)** da Manutenção: equipamentos, código de identificação,
etiquetas, ordens de serviço, QR Codes, notificações, configurações e as
páginas públicas. Os casos do Painel, das preventivas, da calibração, do
estoque, dos técnicos, do calendário, da limpeza, das inspeções, dos
indicadores, do mapa de calor e da ANVISA (MAN-01 a MAN-03 e MAN-11 a MAN-21)
entram com a parte (b), no mesmo arquivo. Na etapa 11 ele substitui o roteiro
do portal em `docs/roteiro-de-testes/`. A execução no ambiente de testes está
em [`porte-manutencao.md`, §16.3](porte-manutencao.md#163-roteiro-dos-testadores-no-ambiente-de-testes).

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

| Login              | Perfil                               | O que vê na Manutenção (parte a)                                                                                              |
| ------------------ | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `teste.manutencao` | Gestor da manutenção                 | Equipamentos, Ordens de Serviço, Buscar por código, QR Codes, Notificações e Configurações do módulo (só a aba de categorias) |
| `admin`            | Administrador                        | Tudo, inclusive a aba **Setores** das Configurações do módulo                                                                 |
| `teste.qualidade`  | Qualidade                            | Não tem acesso à Manutenção (para o "não deve acontecer")                                                                     |
| `000.000.002-72`   | Bruno, funcionário com acesso padrão | Não tem acesso ao módulo (o acesso é dado pela TI)                                                                            |

A senha de todos é `Teste@2026`.

### Dados do ambiente (fictícios)

Os mesmos do portal atual:

| O quê             | Detalhe                                                                                                                                                                                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Equipamentos      | MON-01 (monitor, UTI), BIN-07 (bomba de infusão, UTI, crítica), AC-CC1 (ar-condicionado, Centro Cirúrgico), GER-01 (gerador, Casa de máquinas, crítico), MON-12 (monitor, enfermaria). **Nascem sem código de identificação** (◆, veja o MAN-06) |
| Ordens de serviço | "Chamado de teste N (aberto em dd/mm)", abertas nos dias 1, 15, 29, 30 e 31 dos últimos 6 meses; as do mês atual estão abertas ou em andamento, as antigas concluídas ou canceladas                                                              |
| Peças             | FLT-01 Filtro de ar G4 (12; mínimo 5), FUS-10 Fusível 10A (3; mínimo 10 — **estoque baixo**), CAB-ECG Cabo de ECG 5 vias (4; mínimo 2)                                                                                                           |
| Locais com QR     | nenhum (o MAN-24 cria um)                                                                                                                                                                                                                        |

## Lista dos casos

| ID     | Caso                                                 | Perfil                             | ◆   |
| ------ | ---------------------------------------------------- | ---------------------------------- | --- |
| MAN-04 | Equipamentos: lista, filtros e cadastro              | teste.manutencao                   |     |
| MAN-05 | Datas do equipamento com ano errado                  | teste.manutencao                   |     |
| MAN-30 | A rotina automática dá o código a quem não tem       | TI + teste.manutencao              | ◆   |
| MAN-06 | Etiquetas e busca por código                         | teste.manutencao                   | ◆   |
| MAN-07 | Ordens de serviço: lista, filtros e nova OS          | teste.manutencao                   |     |
| MAN-08 | Mudar o status de uma OS                             | teste.manutencao                   |     |
| MAN-09 | Editar OS, usar peça e estoque insuficiente          | teste.manutencao                   |     |
| MAN-10 | Data prevista da OS com ano errado                   | teste.manutencao                   |     |
| MAN-22 | Link anônimo da OS                                   | teste.manutencao + qualquer pessoa |     |
| MAN-23 | Exportar e imprimir a lista de OS                    | teste.manutencao                   |     |
| MAN-24 | QR Codes e Notificações                              | teste.manutencao                   | ◆   |
| MAN-28 | O QR do local no celular, sem login                  | qualquer pessoa                    |     |
| MAN-29 | Endereços antigos: o aviso gravado e a etiqueta lida | teste.manutencao                   |     |
| MAN-25 | Configurações do módulo                              | teste.manutencao, admin            | ◆   |
| MAN-26 | Não deve acontecer: abrir a Manutenção sem acesso    | teste.qualidade, Bruno             |     |
| MAN-27 | Manutenção no celular                                | teste.manutencao                   |     |

MAN-28 a MAN-30 são casos novos da migração total (endereços antigos, páginas
públicas e a rotina disparada à mão). MAN-01 a MAN-03 e MAN-11 a MAN-21 ficam
para a parte (b).

---

## Uso do dia a dia (`teste.manutencao`)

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

1. Na OS do MAN-07, troque o status na própria lista para "Em Andamento".
2. Troque para "Concluída".
3. Recarregue a página.

**Resultado esperado:** passos 1 e 2, "Status atualizado!" a cada troca. Passo
3, a OS continua **Concluída**. (A conferência no **Dashboard** do roteiro do
portal entra com a parte b.)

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

**Resultado esperado:** passo 2, "OS atualizada!" e, ao voltar, a solução e as
horas continuam lá. Passo 3, "Peça adicionada." e a peça aparece na OS. Passo
4, "Estoque insuficiente para esta peça." e nada muda. Passo 5, o filtro
aparece como "FLT-01 - Filtro de ar G4 (est: 10)". (A tela **Estoque** é da
parte b.)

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

### MAN-24 · QR Codes e Notificações ◆

**Pré-condição:** logado como `teste.manutencao`. (O **Mapa de Calor** e a
**ANVISA** do roteiro do portal entram com a parte b.)

**Passos**

1. No menu, clique em **QR Codes** e em **Novo local**. **Nome do local**
   `Recepção (teste)`, **Setor** "UTI", **Criar**.
2. Confira o link do local na lista e clique em **Copiar**.
3. No menu, clique em **Notificações**. Recarregue a página.

**Resultado esperado:** passo 1, "Local criado! Token: ..." e o local na
lista. Passo 2, o link está no formato do portal atual
(`.../index.php?m=manutencao&page=qr-scan&token=...`), o mesmo que já está
impresso nos QR das paredes. Passo 3, o quadro **Atenção** mostra "Estoque
Baixo: Peça "Fusível 10A" com estoque baixo: 3/10." e, mesmo depois de
recarregar, a lista continua em "Nenhuma notificação.".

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

1. Abra **Equipamentos** e toque em **Menu do módulo** para abrir o menu.
2. Abra **Ordens de Serviço**, crie uma OS e mude o status dela na lista.
3. Abra **Buscar por código** e busque o monitor.

**Resultado esperado:** o menu abre e fecha; nenhuma tela rola de lado; as
listas viram cartões; a OS é criada e o status muda ("Status atualizado!"); a
busca por código abre o equipamento. (O **Dashboard** do roteiro do portal é
da parte b.)

| OK  | Falhou | Observação |
| :-: | :----: | ---------- |
|  ☐  |   ☐    |            |
