# Correções das fórmulas dos indicadores e do progresso do planejamento: o que fazer em produção

Correções aprovadas pelo dono em 07/12/2026 ("Corrija todos os erros de
php."), a partir dos itens F1, F2, F3, F5, F6, F7, F8, F9, F10, F11, P3, P4 e
P5 de
[`analise-comportamentos-legado.md`](analise-comportamentos-legado.md#34-fórmulas-indicadores-do-módulo-de-documentos)
e das decisões 12, 13, 32 e 33 da seção 4 daquele relatório, sempre na opção
da "Nossa recomendação". F4 ficou só documentado; P1 continua como está (é o
`round()` de cada versão do PHP); P2 é corrigido só no app novo.

**Nenhuma migração de banco e nenhuma configuração nova.** As correções só
mudam código:

- `modules/documentos/includes/formula.php` — o avaliador de fórmulas (diff
  combinado do Apêndice A da análise, com a versão corrigida de F9, a
  conferência de NAN/INF a cada passo da conta e F11);
- `modules/documentos/controllers/indicators.php` — a leitura dos valores
  digitados e importados (F7);
- `assets/documentos/formula.js` (novo) e as telas
  `views/indicators/data_form.php`, `form.php` e `import.php` — a prévia do
  lançamento e o testador do cadastro calculam com a mesma regra do servidor
  (F10);
- `modules/planejamento/lib.php` — o progresso do plano (P3, P4 e P5).

As consultas citadas abaixo estão em
[`sql/consultas/formulas-planejamento-producao.sql`](../sql/consultas/formulas-planejamento-producao.sql)
(somente leitura). Os dois scripts, `scripts/indicadores-recalcular.php` e
`scripts/planejamento-recalcular.php`, **só gravam com `--aplicar`**; sem a
opção, mostram o que mudaria e não gravam nada. Os indicadores são números
agregados do hospital: nenhuma consulta ou script mostra dado de paciente ou
de funcionário.

O app novo (TypeScript, `webapp/`) ainda não tem indicadores nem
planejamento: não há o que alinhar agora. A pendência de portar já corrigido
está em `webapp/docs/arquitetura.md`, §12.

## 1. O que muda para quem usa

### Fórmulas (cadastro do indicador)

| Item | Antes | Depois |
|---|---|---|
| [F6](analise-comportamentos-legado.md#formula-milhar-e-round-com-casas) / [F2](analise-comportamentos-legado.md#formula-virgula-decimal) | `(casos / cvc_dia) * 1.000` era aceita e valia × 1 (o indicador saía mil vezes menor e a meta "quanto menor, melhor" aparecia atingida); `round(a / b * 100,2)` virava `round(a/b*100.2)`; `max(1,5)` dava "Argumentos insuficientes"; `1.234,56` valia 1,234 | Ao salvar: "O número '1.000' parece ter separador de milhar; escreva sem separador (ex.: 1000)." e "Vírgula entre números dentro de função é ambígua: use ponto para decimais (1.5) e vírgula seguida de espaço para separar argumentos (max(a, 5)). round() aceita um argumento só." No cálculo, número com dois separadores dá "Número inválido na fórmula: '1.234,56' (não use separador de milhar)." Continuam aceitos `3,14 * a`, `a * 1,5`, `max(a,b)`, `max(a, 5)` e `(a/b)*1000`; os 34 modelos prontos continuam válidos |
| [F1](analise-comportamentos-legado.md#formula-menos-unario) | `a / -b * 100` valia a / -(b × 100) (com a = 5 e b = 20: -0,0025) | -25 |
| [F3](analise-comportamentos-legado.md#formula-funcao-sem-parenteses) | `sqrt a * 100` e `abs 5 + 1` aceitos | "Use parênteses depois de sqrt: sqrt(...)." |
| [F11](analise-comportamentos-legado.md#formula-ordem-dos-tokens) | `a b +` aceito, valendo a + b | "Falta um operador entre dois valores."; argumentos demais: "Argumentos demais para min()." |
| [F8](analise-comportamentos-legado.md#formula-validate-divisao-falsa) | `pacientes_dia / (leitos_dia - leitos_bloqueados) * 100` recusada com "Divisão por zero" (a validação punha 1 em todas as variáveis) | Aceita: a validação olha só a estrutura. Se os números do mês derem divisão por zero, o lançamento é que avisa |
| [F9](analise-comportamentos-legado.md#formula-mensagem-unicode-vazia) | Fórmula com `−`, `×`, `²`, espaço sem quebra ou acento (colada do Word, do PDF ou da própria ajuda) → "Fórmula inválida: " em branco | "Caractere inválido na fórmula: '−'"; para letra acentuada, também "(nomes de variáveis só com letras sem acento, números e _)". A ajuda da tela passou a usar o hífen comum |
| [F5](analise-comportamentos-legado.md#formula-sqrt-negativo-nan) | Raiz de negativo ou conta que estoura: "Erro ao salvar dados." no lançamento, mensagem técnica cortada na importação | "Erro na fórmula: Raiz quadrada de número negativo." ou "Erro na fórmula: Resultado inválido: a conta não dá um número finito." |

### Valores das variáveis (lançamento e importação CSV)

| Item | Antes | Depois |
|---|---|---|
| [F7](analise-comportamentos-legado.md#indicador-valor-com-milhar) | "12.500" valia 12,5 (o indicador saía mil vezes maior ou menor, sem aviso); "1.250,5" dava erro | "1.250", "6.000", "100.000" e "1.250.000" são recusados: "Valor com ponto de milhar para: Doses dispensadas (12.500). Escreva sem o ponto de milhar (ex.: 1250) ou, se for decimal, com vírgula (ex.: 1,25); 1.250,5 também vale." "1.250,5" vale 1250,5. "1250", "1250,5", "1,25", "1.25", "0.125" e "-3,5" continuam como eram |
| | Na importação: "Linha 7: erro na fórmula." | "Linha 7: erro na fórmula (Divisão por zero.)" e "Linha 2: valor com ponto de milhar para 'b' (12.500). …" — as outras linhas continuam sendo importadas |
| | Variável inválida + fórmula: duas mensagens, a segunda "Erro na fórmula: Variável 'b' não definida." | Só a mensagem da variável |
| | "1e400" numa variável: "Erro ao salvar dados." | "Valor numérico obrigatório para: …" |

A tela de importação ganhou a linha "Números sem ponto de milhar: 1250 ou
1250,5 (1.250,5 também vale; 1.250 é recusado, porque pode ser 1250 ou
1,25)." Ao editar um lançamento já gravado, os valores voltam com vírgula
decimal ("1,234"), para não caírem na recusa ao salvar de novo.

### Prévia e testador (F10)

A prévia do lançamento ("Resultado calculado" e o selo da meta) e o
"Testar fórmula" do cadastro passam a usar o mesmo avaliador do servidor
(`assets/documentos/formula.js`). Antes: `a ^ 2` com a = 5 mostrava 7 (o `^`
do JavaScript é outra operação), `a * 3,14` mostrava 14, `round(-2,5)`
mostrava -2, "12.500" era lido como 12,5. Agora a prévia mostra o valor que
vai ser gravado ou, embaixo dele, o motivo de o servidor recusar ("Sem ponto
de milhar: …", "Erro na fórmula: Divisão por zero."); o testador mostra a
mesma mensagem que o "Salvar" vai dar. Conferido em 22.421 expressões (os
casos do golden, o fuzz da análise e um fuzz novo): mesma mensagem e mesmo
valor; só potências podem diferir no último dígito binário (as bibliotecas de
matemática do navegador e do PHP), invisível com as casas decimais da tela.

### Planejamento (progresso do plano)

| Item | Antes | Depois |
|---|---|---|
| [P3](analise-comportamentos-legado.md#plan-acao-em-objetivo-cancelado) | Ação dentro de objetivo (ou meta, ou ação) **cancelado** contava: um objetivo cancelado com ação a 80% e outro ativo com tarefa a 60% davam 80% | O ramo cancelado inteiro sai da conta: 60% |
| [P5](analise-comportamentos-legado.md#plan-acao-em-ramo-concluido) | Dois objetivos marcados como concluídos, com ações a 0% e 20% dentro: o plano mostrava 10% com os dois objetivos verdes | Ação com objetivo, meta ou ação **concluídos** acima vale 100: 100% |
| [P4](analise-comportamentos-legado.md#plan-acao-aninhada-dupla-contagem) | Ação dentro de outra ação contava duas vezes (55% em vez de 70%) | Conta uma vez, pela média da ação de cima |

Quando o plano tem alguma ação, o progresso continua sendo a média só das
ações (ver a seção 6). O progresso gravado só muda quando algum item do plano
é editado — por isso o passo 4.3.

## 2. Antes de publicar

1. **Fórmulas que vão parar de salvar.** Rodar o bloco 1 de
   `sql/consultas/formulas-planejamento-producao.sql` e, para a lista exata
   (com o código de verdade), `php scripts/indicadores-recalcular.php` (seções
   1 e 2). Cada indicador da seção 1 não salva na próxima edição até a
   fórmula ser corrigida: avise o gestor do indicador. Os da seção 2 dão valor
   errado hoje, sem aviso (o caso mais grave é `* 1.000` num indicador de
   infecção "quanto menor, melhor").
   **Atenção — param já no dia da publicação:** os indicadores cuja fórmula
   tem um número com **dois separadores** (`* 1.000.000`, `1.234,56`; coluna
   `dois_separadores` do bloco 1, "dois separadores no número (F2)" na seção
   2 do script) não esperam a próxima edição: a partir da publicação o
   lançamento mensal e a importação desse indicador dão "Erro na fórmula:
   Número inválido na fórmula: '12.000.000' (não use separador de milhar)." e
   não gravam. Corrija essas fórmulas logo depois de publicar (passo 4.1) ou,
   melhor, combine com o gestor a fórmula nova antes.
2. **F7: valores suspeitos de ponto de milhar.** Rodar o bloco 4 da consulta
   (média) ou a seção 4 do script (mediana, erra menos). É heurística: não dá
   para saber com certeza se "1,25" gravado era "1.250" digitado. Separe a
   lista para o passo 4.2.
3. **Planejamento.** Rodar o bloco 5 da consulta e
   `php scripts/planejamento-recalcular.php` (sem `--aplicar`: só calcula, sem
   nenhum UPDATE; roda com um usuário que só tem SELECT e não trava linha
   nenhuma). A lista mostra cada plano cujo progresso vai mudar e cada item
   com filhos (objetivo, meta, ação com tarefas) cujo progresso gravado vai
   mudar, de quanto para quanto. Avise os gestores dos planos que mudam muito
   (um plano em 10% com objetivos concluídos vai para 100%).

## 3. Publicar

Só o código. Não há migração nem configuração. O navegador recebe o
`assets/documentos/formula.js` novo pela marca de versão do endereço (data do
arquivo): não é preciso pedir para ninguém limpar o cache.

## 4. Depois de publicar

### 4.1 Corrigir as fórmulas e recalcular os lançamentos (F1, F2, F3, F6)

Os lançamentos gravados **nunca** são recalculados sozinhos: o valor de cada
mês foi calculado no dia do lançamento. Para cada indicador das seções 1 e 2
do passo 2.1:

1. Corrigir a fórmula na tela de edição do indicador (ex.: `* 1.000` →
   `* 1000`; `round(a / b * 100,2)` → `round(a / b * 100)`; `sqrt a * 100` →
   `sqrt(a) * 100`). O testador mostra o resultado antes de salvar.
2. Conferir: `php scripts/indicadores-recalcular.php --indicador=ID` — a
   seção 3 lista cada lançamento com o valor gravado e o recalculado com a
   fórmula nova e as variáveis guardadas.
3. Backup do banco (o backup diário serve) e
   `php scripts/indicadores-recalcular.php --indicador=ID --aplicar`. O
   script regrava só o valor dos lançamentos que mudam, numa transação, e
   registra cada um na auditoria (`indicator_data_recalculated`, com o valor
   antes e depois). É o mesmo que abrir "Lançar dados" de cada mês e salvar
   de novo, sem mexer nas variáveis nem nas observações. Lançamento com
   variável faltando ou que agora dá erro fica como está e é listado.

Um indicador de `a / -b` (F1) só precisa dos passos 2 e 3: a fórmula não
muda, o resultado sim.

### 4.2 Valores digitados com ponto de milhar (F7)

Aqui o erro está no **valor da variável**, não na fórmula: o script de
recálculo não ajuda. Para cada linha separada no passo 2.2:

1. Confirmar com quem lançou (ou com a planilha de origem) o valor certo.
2. Abrir "Lançar dados" do indicador no mês e digitar o valor certo (sem
   ponto de milhar), ou reimportar o mês pelo CSV corrigido. Ao salvar, o
   valor do indicador é recalculado e a auditoria registra o lançamento
   (`indicator_data_saved`).

**Não corrija por SQL**: a tela recalcula o resultado e deixa registro.

### 4.3 Progresso dos planos (P3, P4, P5)

Duas opções, à escolha do dono:

- deixar como está: cada plano passa ao valor novo na primeira edição de
  qualquer item dele;
- ou recalcular todos de uma vez: backup e
  `php scripts/planejamento-recalcular.php --aplicar`, com o usuário do
  portal (precisa de permissão de escrita). Grava o progresso dos planos e
  dos itens com filhos que mudam e registra na auditoria
  (`plan_progress_recalculated`) cada plano em que algo mudou, com o antes e
  o depois do plano e de cada item. É o mesmo cálculo que a tela faz a cada
  edição. Até 10/12/2026 a lista e a auditoria mostravam só os planos: as
  metas e os objetivos regravados não apareciam.

## 5. Como conferir que entrou

- No cadastro de um indicador, digitar `(a / b) * 1.000` no campo da fórmula:
  o "Testar fórmula" mostra o erro do separador de milhar e o "Salvar" recusa
  com a mesma mensagem. `(a / b) * 1000` salva.
- No "Lançar dados" de um indicador com fórmula, digitar "12.500" numa
  variável: a prévia mostra "—" e "Sem ponto de milhar: …"; o "Salvar"
  recusa. "12.500,5" e "12500" funcionam.
- Num indicador com `a ^ 2`, a prévia de a = 5 mostra 25.
- Num plano de teste com um objetivo concluído e uma ação a 0% dentro, o
  progresso do plano é 100% depois de editar qualquer item.

## 6. O que foi decidido por padrão (para o dono confirmar)

- **Ação cancelada também sai da conta do plano** (P3, ajuste de
  08/12/2026): antes só saía a ação de ramo cancelado (objetivo ou meta
  cancelados acima dela); a própria ação cancelada continuava filtrando as
  demais, e um plano com uma ação cancelada e trabalho real em outro ramo
  ficava em 0%. Agora, sem nenhuma ação contável (todas canceladas), a conta
  desce pelos itens de primeiro nível, como quando o objetivo é que foi
  cancelado (ex.: objetivo ativo com só uma ação cancelada + objetivo ativo
  com tarefa a 60% → 30%; ação cancelada no topo + meta a 60% → 60%).
- **Plano com ação = média só das ações** (decisão 33, segunda parte).
  Mantido como estava: metas e tarefas fora de ação não entram na conta
  quando o plano tem alguma ação. A análise mostra que isso faz um objetivo
  ativo mostrar 71% e o plano 63% no mesmo plano.
- **"1.250.000" também é recusado** (F7), embora com dois pontos não seja
  ambíguo: já era recusado antes, e a mensagem diz como escrever. "1.250.000,5"
  é aceito.
- **"1,250" vale 1,25** (F7): em português a vírgula é o decimal, então não é
  ambíguo; só o ponto seguido de três dígitos é.
- **A meta, a tolerância e a referência externa do indicador** continuam
  lendo "1.000" como 1 (a análise deixou de fora: o valor fica visível na
  tela de cadastro). Fica para a migração da tela.
- **NAN/INF conferidos a cada passo e também no número de entrada** (F5): o
  diff combinado do Apêndice A só conferia o resultado final e a raiz; a
  versão verificada do F5 confere cada passo (senão `1 / (10 ^ 400)` daria 0
  sem aviso). Um valor de variável infinito ("1e400") também vira erro.
- **Espaço especial ou caractere invisível mostra o código** (F9, ajuste de
  08/12/2026): "Caractere inválido na fórmula: ' ' (U+00A0, espaço especial
  ou caractere invisível — apague e digite de novo)." — entre aspas, o
  espaço sem quebra parecia um espaço comum e o BOM parecia vazio. Igual no
  testador (`formula.js`), que também passou a tirar das pontas só o que o
  servidor tira (o `trim()` do PHP): com um espaço sem quebra no fim, antes o
  testador calculava e o Salvar recusava.
- **Dica de nome de variável também na letra acentuada do começo** (F9):
  "índice * 2" mostra "Caractere inválido na fórmula: 'í' (nomes de variáveis
  só com letras sem acento, números e _)." — a versão corrigida do F9 só
  dava a dica quando o acento vinha depois de letras sem acento.
- **A mensagem de F2 mostra o número como foi escrito** ("1.234,56", e não
  "1.234.56" como na ressalva 3 da análise).
- **`a / 0` passa a salvar** (F8): a validação só olha a estrutura; todo
  lançamento desse indicador vai dar "Divisão por zero.". Ninguém escreve essa
  fórmula de propósito; a alternativa seria tratar à parte o divisor
  constante.
- **A prévia mostra o motivo da recusa** (F10): além de calcular igual ao
  servidor, a tela de lançamento mostra embaixo do valor por que o servidor
  vai recusar, e o testador do cadastro mostra primeiro a mensagem da
  validação.
- **Casos novos sugeridos pela análise não entraram no golden** ("1.000",
  "round(x,2)" e "max(1,5)" na validação; os cenários de plano da
  verificação): acrescentá-los obrigaria a regenerar os goldens `formula` e
  `planejamento`, e a regra desta rodada é regenerar só quando a exceção não
  serve. Eles estão cobertos nos scripts de reprodução desta correção e podem
  entrar quando os goldens forem regenerados no PHP 8.4.
