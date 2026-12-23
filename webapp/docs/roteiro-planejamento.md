# Roteiro de testes — Planejamento (app novo)

Os casos de [`docs/roteiro-de-testes/planejamento.md`](../../docs/roteiro-de-testes/planejamento.md)
reescritos para o app novo, **com os mesmos códigos** (PLAN-01 a PLAN-18),
as mesmas contas e os mesmos dados fictícios do `scripts/ambiente-testes.php`
(plano de migração total, §5 e §7.3). Substitui o roteiro do PHP no
fechamento (etapa 11). Onde o app difere de propósito do portal atual, o caso
traz a nota **Diferente do portal atual**.

Cada caso também roda sozinho, no navegador, passo a passo:
`apps/web/e2e-ambiente/planejamento.roteiro.ts` (configuração
`apps/web/playwright.ambiente.config.ts`, fora do `pnpm e2e`; como rodar:
[`README.md`](../README.md), "Roteiro dos testadores contra o ambiente de
testes"). Resultado da etapa Integrar em
[`porte-planejamento.md`](porte-planejamento.md#163-roteiro-dos-testadores-no-ambiente-de-testes).

## Antes de começar

- **Endereço e senha:** a TI informa o endereço do ambiente de testes (o app
  fica em `/app`). A senha de teste é `Teste@2026` e só existe no ambiente.
- **Dados fictícios:** só textos inventados; nada de nome de paciente, CPF,
  telefone ou senha real.
- **Uma pessoa por vez no plano de exemplo:** PLAN-04 a PLAN-08 mexem no mesmo
  plano e os números dependem da ordem; PLAN-12 usa o plano do PLAN-10.
- **Atualizar a tela:** a barra **Progresso geral** muda logo depois de
  salvar um item; se a tabela 5W2H ou o Gantt não mostrarem a mudança,
  recarregue a página.
- Para voltar ao estado inicial, peça à TI para **zerar o ambiente**.

| Login                | Perfil     | O que vê no Planejamento                     |
| -------------------- | ---------- | -------------------------------------------- |
| `teste.planejamento` | Gestor     | Tudo: planos, quadros, diagramas e modelos   |
| `teste.qualidade`    | Qualidade  | Não tem acesso (para o "não deve acontecer") |
| `teste.semacesso`    | Sem acesso | Nada                                         |

Dados já cadastrados: o plano "Plano de ação — Acreditação (exemplo)" (ativo,
setor Qualidade, objetivo "Obter a acreditação (exemplo)" com as ações
"Revisar os POPs da enfermagem" 100%, "Treinar as equipes na NR-32" 50% e
"Auditoria interna de teste" 0%, e o progresso gravado de **30%**, velho de
propósito); o quadro "Melhorias da TI (exemplo)" (A fazer, Em andamento,
Concluído; três cartões); o fluxograma "Fluxo de abertura de chamado
(exemplo)".

## Casos

| ID      | Caso                                                | Resultado esperado no app                                                                                                                                                                                                                                                                                                                                                                                        |
| ------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PLAN-01 | Abrir o módulo                                      | No Início, o cartão **Planejamento** abre o **Painel de planejamento** com **Novo plano**, **Novo quadro** e **Novo diagrama**; os números **1 Planos ativos**, **0 Ações atrasadas**, **1 Quadros ativos**, **1 Diagramas**; as próximas ações ("Treinar as equipes na NR-32", "Auditoria interna de teste"). Menu: **Painel**, **Planos de trabalho**, **Quadros**, **Fluxogramas e diagramas**, **Modelos**   |
| PLAN-02 | Abrir o plano de exemplo                            | A lista mostra o plano com **Imprimir**, **Editar** e **Excluir**. A página tem os selos **Plano de trabalho** e **Ativo**; **Imprimir / PDF**, **Quadro deste plano**, **Diagrama deste plano**, **Editar dados**, **Arquivar**, **Voltar** e **Marcar plano como concluído**; **Progresso geral** em **30%**; abas **Árvore de itens**, **Tabela 5W2H** e **Gantt** (que também mudam com as setas do teclado) |
| PLAN-03 | Árvore, tabela 5W2H e Gantt                         | **Recolher** esconde as ações e **Expandir** as mostra de novo; a tabela tem **O quê**, **Por quê**, **Onde**, **Quando**, **Quem**, **Como**, **Quanto**, **Prior.**, **Status** e **Progresso**; o Gantt mostra o **Cronograma** com uma barra por ação e a linha **Hoje**                                                                                                                                     |
| PLAN-04 | O progresso é recalculado ao editar um item         | **Editar** "Treinar as equipes na NR-32" e **Salvar** sem mudar nada: **Progresso geral** de 30% para **50%**                                                                                                                                                                                                                                                                                                    |
| PLAN-05 | Objetivo concluído: as ações dentro valem 100% ★    | Objetivo com **Status** "Concluído": **100%**; de volta a "Em andamento": **50%**                                                                                                                                                                                                                                                                                                                                |
| PLAN-06 | Objetivo cancelado sai da conta ★                   | **Novo objetivo** "Objetivo cancelado (teste)"; no **+** dele, **Tipo do novo item** "Ação", "Ação a 80% (teste)"; editar a ação: "Em andamento", **Progresso** 80 → **58%**; objetivo "Cancelado" → **50%**. Decisão DP-26 continua para confirmar (como no portal atual)                                                                                                                                       |
| PLAN-07 | Ação dentro de outra ação conta uma vez só ★        | **+** em "Treinar as equipes na NR-32", tipo "Ação", "Subação (teste)"; editar: "Concluído", 100 → **67%**; excluir a subação → continua **67%** (DP-40); progresso da ação em 50 → **50%**                                                                                                                                                                                                                      |
| PLAN-08 | Adicionar, mover, concluir e excluir itens          | Meta e ação novas aparecem uma dentro da outra; os dados 5W2H aparecem na **Tabela 5W2H** (Quanto: R$ 150); **Mover para cima/baixo** troca a ordem; **Marcar concluído** deixa a ação a 100%; excluir a meta (com a confirmação) tira a meta e a ação                                                                                                                                                           |
| PLAN-09 | Ação atrasada                                       | Prazo de "Auditoria interna de teste" para ontem: o prazo em vermelho e **Ações atrasadas** = 1 no Painel; de volta a 28/02 do ano que vem: 0                                                                                                                                                                                                                                                                    |
| PLAN-10 | Novo plano em branco e a partir de modelo           | Término antes do início: "A data de término deve ser posterior ao início." e nada criado (o formulário fica preenchido); com 31/07: "Plano criado. Adicione os objetivos, metas e ações."; **Modelos** → **Usar modelo**, digitar um título (o campo começa vazio, como no portal atual) → "Plano criado a partir do modelo "..."." com os itens do modelo                                                       |
| PLAN-11 | Imprimir o plano "Com capa" ★                       | **Imprimir / PDF** abre o papel timbrado numa aba nova; **Com capa** põe a capa (o título abaixo do cabeçalho, acima do rodapé); **Sem capa** a tira; **Baixar PDF** gera o PDF no servidor. Decisão DP-27 continua para confirmar                                                                                                                                                                               |
| PLAN-12 | Concluir, arquivar e desarquivar                    | No "Plano de teste do roteiro": "Status alterado para "Concluído"."; "Plano arquivado."; editar: "Plano arquivado: desarquive para editar."; "Plano desarquivado (status: Ativo)."                                                                                                                                                                                                                               |
| PLAN-13 | Quadro kanban: cartões e colunas                    | **Novo cartão na coluna A fazer** com prazo, etiqueta e checklist; arrastar para "Em andamento" e "Concluído" (ou, com o cartão em foco, as setas do teclado); comentar; **Nova coluna** "Aguardando" e **Mover para a esquerda**                                                                                                                                                                                |
| PLAN-14 | Novo quadro ligado ao plano                         | **Quadro deste plano** abre o formulário com o plano já escolhido; o cartão com **Ação do plano vinculada** "Treinar as equipes na NR-32" mostra a ação ao reabrir                                                                                                                                                                                                                                               |
| PLAN-15 | Fluxograma: editar, salvar e versões                | Arrastar **Processo** da paleta (ou Enter no item da paleta), dois cliques para escrever "Etapa de teste" (**Ctrl+Enter** confirma), ligar pelos pontos azuis (ou pelo painel **Sem o mouse**); **Salvar** → "Diagrama salvo (versão N)."; **Versões** com a nova acima de "Criação"; **PNG** baixa a imagem e **Imprimir** abre a impressão (sem janela nova com script, que a segurança do app bloqueia)       |
| PLAN-16 | Modelos                                             | Filtros **Plano**, **Quadro** e **Diagrama** com **Usar modelo**; **Duplicar** abre a cópia com "Modelo duplicado. Ajuste o nome e o conteúdo da cópia." (nome com "(cópia)"); **Ver desativados** abre a lista (pode estar vazia)                                                                                                                                                                               |
| PLAN-17 | Não deve acontecer: abrir o Planejamento sem acesso | `teste.qualidade` e `teste.semacesso`: sem cartão **Planejamento** no Início; o endereço `/app/planejamento/planos` (ou o antigo `index.php?m=planejamento&page=plans`, que leva a ele) mostra "Você não tem acesso a este módulo. Solicite ao administrador."                                                                                                                                                   |
| PLAN-18 | Planejamento no celular                             | O menu (☰) abre e fecha; árvore, tabela e Gantt rolam dentro da área deles, sem rolagem de lado na página; o cartão do quadro abre e fecha                                                                                                                                                                                                                                                                      |
