# Correções das datas do RH e da manutenção: o que fazer em produção

Correções aprovadas pelo dono em 07/12/2026 ("Corrija todos os erros de
php."), a partir dos itens D1, D9, D10 e D11 de
[`analise-comportamentos-legado.md`](analise-comportamentos-legado.md#31-datas)
e das decisões 7, 19 e 21 da seção 4 daquele relatório, sempre na opção da
"Nossa recomendação". O item D12 ficou só documentado (em
[`tests/caracterizacao/README.md`](../tests/caracterizacao/README.md#divergência-aprovada-pelo-dono),
decisão 37). D2 e D6 (validade de vacina) são da área de vacinação; D3, D4,
D5, D7 e D8 só mudam no porte em TypeScript e não mexem no PHP.

Os **estouros de mês achados de passagem** (próxima revisão de documento,
gráficos de "últimos/próximos meses" dos painéis da manutenção e do RH e
período aquisitivo de férias), corrigidos em 09/12/2026 com a mesma regra do
D1, estão na [seção 7](#7-estouros-de-mês-achados-de-passagem-09122026).

O app novo (TypeScript) ainda não porta a manutenção nem as telas do RH:
quando elas migrarem, o porte segue as mesmas regras (mesmas faixas de ano,
mesmas mensagens) e as saídas de
[`tests/caracterizacao/excecoes.json`](../tests/caracterizacao/excecoes.json)
para os 86 casos do `calcNextDate`.

**Nenhuma migração de banco e nenhuma configuração.** As correções só mudam
código:

- `modules/manutencao/config.php` (cálculo da próxima data e o validador de
  datas da manutenção);
- as telas da manutenção `maintenance.php` (planos), `calibration.php`,
  `equipment.php`, `service_orders.php` e `cleaning.php` (filtro);
- `modules/rh/app/helpers/Sanitize.php` (o filtro de datas de todo o RH), o
  `ShiftController.php` (mês da escala mensal) e 15 telas do RH (só os
  atributos `min`/`max` dos campos de data).

As consultas citadas abaixo estão em
[`sql/consultas/datas-producao.sql`](../sql/consultas/datas-producao.sql) e são
todas somente leitura; elas devolvem só ids e datas (abra o registro pelo id).
O canal de denúncias só é contado, nunca listado.

## 1. O que muda para quem usa

| Item | Antes | Depois |
|---|---|---|
| [D1](analise-comportamentos-legado.md#datas-estouro-mes-manutencao) | Plano mensal em 31/01 passava para **03/03** (fevereiro ficava sem OS) e daí para 03/04, 03/05...; 31/03 dava 01/05 (pulava abril); trimestral em 30/11 dava 01/03; anual em 29/02/2028 dava 01/03/2029 | Mês de calendário: se o dia não existe no mês de destino, fica o **último dia** do mês (31/01 → 28/02; 31/03 → 30/04; 30/11 trimestral → 29/02/2028; 29/02/2028 anual → 28/02/2029). Vale para o botão "Executar" e para o cron diário. **Efeito aceito:** depois de fevereiro, um plano "fim de mês" fica no dia 28 (não existe coluna para guardar o dia original); quem quiser o dia 30/31 de volta edita a data do plano |
| [D9](analise-comportamentos-legado.md#executar-plano-os-orfa) | "Executar" um plano sem próxima data (vazia ou 0000-00-00, vindas da migração do legado ou de SQL manual) criava a OS e não avançava o plano: cada clique, mais uma OS; com data vazia ainda dava erro 500 depois de criar a OS. Dois cliques simultâneos criavam duas OS | A data é conferida **antes**: sem data válida (inclusive ano fora de 1900..2100), nenhuma OS é criada e aparece "Este plano está sem uma próxima data válida. Edite o plano, informe a data e execute de novo." A OS e o avanço do plano são gravados **juntos** (transação): se um falhar, nenhum fica. Um segundo clique simultâneo recebe "Este plano acabou de ser executado ou alterado por outra pessoa. Confira as OS e a próxima data antes de executar de novo." e não cria OS |
| [D11](analise-comportamentos-legado.md#ano-dois-digitos-0027) (manutenção) | O Chrome manda 0027-01-31 quando a pessoa digita o ano com 2 dígitos (31/01/27), e o servidor gravava: o cron via a data no passado e gerava a OS no mesmo dia. Uma data forjada como 2027-02-30 dava erro 500 ao editar o plano | Próxima data do plano, data e próxima data da calibração, aquisição e instalação do equipamento e data agendada da OS: só **AAAA-MM-DD de calendário real com ano de 1900 a 2100**; fora disso, mensagem ("... inválida. Confira o dia e o ano (4 dígitos, de 1900 a 2100).") e nada é gravado. Os campos têm `min`/`max`, então o navegador já avisa na hora. No filtro da lista de limpeza, data inválida vale como campo em branco |
| [D10](analise-comportamentos-legado.md#sanitize-date-ddmm-transborda) / [D11](analise-comportamentos-legado.md#ano-dois-digitos-0027) (RH) | O filtro de datas do RH trocava datas impossíveis em silêncio: 31/02/2027 virava 03/03/2027, 00/00/0000 dava erro 500, 99/99/2027 virava 2035, 1/2/27 e 0027-01-31 eram gravados como ano 27 (na vacina, a dose ia para o começo da lista e a validade para 0028, "vencida") | Todo o RH (funcionário, dependentes, vacinas, férias, vencimentos, atestados, escala, agenda, comunicados, pesquisas, advertências, treinamentos, histórico salarial, denúncias) só aceita **dia de calendário real com ano de 4 dígitos a partir de 1900**, em AAAA-MM-DD ou dd/mm/aaaa. Os 31 campos de data e o mês da escala mensal têm `min`/`max` (o navegador avisa "o valor deve ser 01/01/1900 ou posterior"). Uma data inválida enviada sem passar pelo navegador é tratada como data não informada: nos campos obrigatórios aparece a mensagem de campo obrigatório; nos opcionais, a data fica em branco — como já acontecia com 2027-02-30 |
| Validade do treinamento (RH, 08/12/2026, defeito parecido com D1/D2) | A validade do treinamento era a data de conclusão + N meses pelo `strtotime`: 31/08/2027 + 6 meses dava 02/03/2028. E o evento "Vencimento" que o registro cria na agenda do RH dava erro 500 depois de o treinamento já ter sido gravado (a agenda exigia um vencimento cadastrado) | Mês de calendário preso ao último dia (a mesma conta da vacina): 31/08/2027 + 6 meses = 29/02/2028. O evento da agenda é criado sem vínculo com vencimento, sem erro. Só os treinamentos registrados depois da publicação mudam |

**O que muda assim que publicar:**

- planos mensais (ou trimestrais, semestrais, anuais) com a próxima data no
  dia 29, 30 ou 31 passam a ir para o fim do mês seguinte na próxima execução
  (bloco 2 das consultas);
- planos sem data válida param de gerar OS pelo botão até serem editados
  (bloco 1);
- registros com ano 00AA (ou abaixo de 1900) já gravados continuam como
  estão, mas não podem ser salvos de novo pela tela sem corrigir a data
  (blocos 3 e 4): o navegador recusa enviar o formulário até a data ser
  corrigida.

## 2. Antes de publicar

Rodar `sql/consultas/datas-producao.sql` (ou os blocos abaixo) e passar o
resultado para a manutenção e para o RH:

1. **Planos sem próxima data válida** (bloco 1) e **OS repetidas** que o
   botão possa ter criado para eles (bloco 1b).
2. **Outras datas da manutenção fora de 1900..2100** (bloco 3): calibrações,
   equipamentos e OS agendadas.
3. **Datas do RH abaixo de 1900** (bloco 4: contagem por coluna; 4b: ids dos
   funcionários; 4c: doses de vacina). É a consulta da
   [seção 7.1 da análise](analise-comportamentos-legado.md#71-consultas-para-rodar-em-produção-somente-leitura),
   estendida a todas as colunas de data do RH e da manutenção.

## 3. Depois de publicar (revisão com cada setor)

Nada é corrigido automaticamente; cada registro é revisto na própria tela,
conferindo com o papel (ordem de serviço, carteira de vacina, contrato):

1. **Manutenção, planos do bloco 1** — editar cada plano e informar a próxima
   data combinada com o setor; depois "Executar" volta a funcionar.
2. **Manutenção, OS repetidas do bloco 1b** — conferir com o setor e cancelar
   as repetidas pela tela da OS.
3. **Manutenção, planos dos blocos 2 e 2b** — informativo: conferir com o
   setor se a data combinada é "fim de mês" (fica no dia 28 depois de
   fevereiro) ou um dia fixo; os do dia 1 a 3 que já foram executados podem
   ter sido empurrados pelo estouro antigo (31/01 → 03/03 → 03/04...). Editar
   a data quando for o caso.
4. **Manutenção, bloco 3** — corrigir a data em cada calibração, equipamento
   ou OS.
5. **RH, blocos 4, 4b e 4c** — corrigir a data na ficha (funcionário, aba
   Vacinas, férias...). Na vacina, corrigir a data de aplicação faz a dose
   voltar à posição certa; a validade calculada é assunto da área de
   vacinação (D2/D6). O canal de denúncias só aparece na contagem: se houver
   alguma, a data "quando ocorreu" é opcional e não precisa de ação.

## 4. Decisões tomadas por padrão (para o dono confirmar)

- A mesma faixa de 1900 a 2100 da próxima data do plano (decisão 7) foi
  aplicada às outras datas digitadas da manutenção: calibração, aquisição e
  instalação do equipamento, data agendada da OS e o filtro da limpeza.
- No RH, o limite superior é o do ano de 4 dígitos (`max="9999-12-31"`); o
  limite mínimo continua o mais restritivo quando o campo já tinha um (férias
  pedidas no Meu espaço: a partir de hoje) e o máximo "hoje" das datas de
  aplicação de vacina e de ocorrência da denúncia foi mantido.
- No RH, uma data inválida que chegue sem passar pelo navegador fica como
  "não informada" (mensagem de obrigatório, ou campo em branco nos opcionais),
  sem mensagem própria: é o comportamento que o filtro do RH já tinha para
  2027-02-30. Uma mensagem específica por campo exigiria mexer nos 14
  controladores. **Efeito a confirmar:** na edição, um campo opcional já
  preenchido (ex.: data de desligamento) que receba uma data inválida
  forjada (`0027-01-31` por fora do navegador) é gravado como vazio, sem
  aviso — antes gravava `0027-01-31`. No uso normal o navegador bloqueia
  (min/max); quem forja o envio também poderia mandar o campo vazio. Se o
  dono preferir, a alternativa é recusar com mensagem quando o campo veio
  preenchido e o filtro o rejeitou (nos 14 controladores).
- O "Executar" recusa também quando a **próxima** data calculada sai da faixa
  (plano de 31/12/2100: a próxima seria 30/06/2101): mensagem "A próxima
  manutenção cairia em 30/06/2101, depois de 31/12/2100, o limite das datas
  do sistema. Edite o plano antes de executar." e nenhuma OS (ajuste de
  08/12/2026; antes gravava 2101 e o plano ficava preso).
- As validações por expressão regular desta área usam `\z` no fim (não `$`):
  `$` aceitava um "\n" no fim — `mes=2027-02%0A` na escala mensal caía em
  01/1970 e o filtro da limpeza levava o "\n" para a consulta (ajuste de
  08/12/2026). O `Sanitize::date` do RH devolve a data remontada
  (`sprintf`), então um "\n" no fim não passa para o banco.
- O "Executar" também recusa plano com data fora de 1900..2100 (não só vazia
  ou 0000-00-00), e trava contra dois cliques simultâneos (a mesma regra do
  cron: o plano só avança se a data ainda for a que foi lida).
- O cron diário não mudou além da conta do D1 (ele já conferia a posse do
  plano antes de criar a OS).

## 5. Como desfazer

Reverter os arquivos listados no início (não há migração nem dado
convertido). As datas gravadas depois da publicação continuam válidas para o
código antigo.

## 6. O que foi conferido aqui (cópia local, dados fictícios)

- `calcNextDate`: os 86 casos do golden de `manutencao` que mudam são
  exatamente os previstos pela análise, com os mesmos valores, e cada saída
  nova é igual ao `DATE_ADD(..., INTERVAL n MONTH)` do MariaDB; as outras 954
  saídas não mudaram (inclusive as entradas vazias/relativas, que mantêm o id).
  `verificar.php` dos 7 alvos: "OK: 7 alvo(s) idênticos ao golden (279
  divergência(s) aprovada(s) em excecoes.json)" — os 86 novos mais os 193 já
  registrados por outras áreas; também no modo de extração por tokenizer.
- Pelas telas (servidor PHP + navegador simulado com curl), antes e depois:
  criar plano com 0027-01-31 (antes gravava; agora recusa), editar com
  2027-02-30 (antes erro 500; agora mensagem), executar plano de 31/01 duas
  vezes (antes 03/03 e 03/04; agora 28/02 e 28/03), executar plano com data
  vazia ou 0000-00-00 duas vezes (antes 2 OS cada; agora nenhuma e a
  mensagem), editar e executar de novo (cria 1 OS), calibração/equipamento/OS
  com ano 0026/0027 ou 2027-02-30 (antes gravava ou dava erro genérico; agora
  mensagem), caminhos legítimos (gravam igual), RH com vigência salarial
  0027-01-31 e 31/02/2027 (antes gravava 0027-01-31 e 2027-03-03; agora
  recusa) e 01/02/2027 (continua 2027-02-01), escala mensal com mês 0027-01 e
  2027-13 (agora mês atual), e os `min`/`max` nos campos.
- Transação do "Executar": com falha simulada ao avançar o plano depois de
  criar a OS, antes ficava a OS órfã; agora nada fica. Com um segundo clique
  simultâneo (outra sessão avançando o plano), antes ficavam 2 OS e a data
  sobrescrita; agora 1 OS e a mensagem.

## 7. Estouros de mês achados de passagem (09/12/2026)

Aprovação do dono em 09/12/2026: "Corrija os erros achados, quero uma versão
pronta para testes." São defeitos da mesma família do
[D1](analise-comportamentos-legado.md#datas-estouro-mes-manutencao) e do
[D2](analise-comportamentos-legado.md#datas-estouro-mes-vacina), achados de
passagem (estavam em [`correcoes-legado.md`](correcoes-legado.md), seção 9,
como "não corrigidos"). A regra é a aprovada no D1: somar meses de
**calendário** e, se o dia não existe no mês de destino, ficar no **último
dia** do mês (a conta do `DATE_ADD(..., INTERVAL n MONTH)` do MariaDB); uma
série de meses ("últimos 6 meses") parte sempre do **dia 1** do mês atual.

**Nenhuma migração de banco e nenhuma configuração.** Só código, mais dois
blocos de consulta (só leitura) em
[`sql/consultas/datas-producao.sql`](../sql/consultas/datas-producao.sql) e
dois arquivos de correção opcional, cada um com a sua transação:
[`datas-corrigir-revisao-documentos.sql`](../sql/consultas/datas-corrigir-revisao-documentos.sql)
e [`datas-corrigir-periodo-ferias.sql`](../sql/consultas/datas-corrigir-periodo-ferias.sql)
(ajuste de 09/12/2026, seção 7.8).

### 7.1 O que muda para quem usa

| Onde | Antes | Depois |
|---|---|---|
| Documentos controlados: **próxima revisão** ao cadastrar ou editar (validade + "revisar a cada N meses") | `strtotime("+N months")`: 31/08/2027 + 6 meses gravava **02/03/2028**; 31/08/2026 + 6, 03/03/2027; 31/05/2027 + 1, 01/07/2027; 29/02/2028 + 12, 01/03/2029 | Último dia do mês: **29/02/2028**; 28/02/2027; 30/06/2027; 28/02/2029. Sem estouro (ex.: 15/01/2027 + 12 = 15/01/2028) nada muda. "Registrar revisão" e "Aprovar" já somavam no banco (`DATE_ADD`), sem estouro, e não mudaram |
| Documentos controlados: **validade do ano 0** (`0000-00-00`, que a tela não deveria aceitar; ajuste 2, seção 7.9) | Aceita ("Documento cadastrado com sucesso!"), com a próxima revisão no ano 0 (`0000-00-00` + 6 meses gravava `0000-05-30`) | Recusada: "Data de validade inválida." Toda validade aceita tem próxima revisão. O ano digitado com 2 dígitos (`0027`) continua aceito (seção 7.5) |
| Painel da manutenção: gráfico **"OS por mês (últimos 6 meses)"** | Meses contados como "hoje − N meses": em **31/03/2027** saía Oct/26, Dec/26, Dec/26, Jan/27, Mar/27, Mar/27 (novembro e fevereiro sumiam e dois meses apareciam repetidos, com a mesma contagem); em 29 e 30/03 fevereiro sumia e março repetia | Sempre os 5 meses anteriores e o atual (Oct/26 a Mar/27), e a consulta conta do dia 1 do mês mais antigo ao fim do mês atual |
| Manutenção > Indicadores: tabela **"OS por Mês (Últimos 6 Meses)"** | `NOW() − 6 meses`: até **7 linhas**, a primeira com só parte do mês (em 31/03 às 10h, só as OS abertas a partir de 30/09 às 10h) | As mesmas 6 do painel, meses inteiros |
| Painel do RH: gráfico **"Vencimentos"** dos próximos 6 meses | Meses contados como "hoje + N meses": em **31/01/2027** só 4 meses (Jan, Mar, Mai, Jul — fevereiro, abril e junho sumiam); em 29 e 30/01, 5 (fevereiro sumia). A consulta ia de hoje até hoje + 6 meses (o meio do 7º mês, que não aparecia) | O mês atual e os 5 seguintes (Jan a Jun), contando os vencimentos de hoje até o último dia do 6º mês |
| Férias pedidas no **Meu espaço** sem o período aquisitivo | Início do período = gozo − 1 ano pelo `strtotime`: gozo em **29/02/2028** gravava **01/03/2027** | **28/02/2027**. Outras datas não mudam (31/12/2027 → 31/12/2026, como antes). O cadastro de férias pelo RH não fazia essa conta e não mudou |
| **Reenvio em massa da senha padrão** (Administração > Acessos dos funcionários e `scripts/senhas-reenviar.php`, [login, §5](correcoes-login-producao.md)): a data de nascimento só vale como senha entre 100 e 14 anos antes de hoje | Limites pelo `DateTime::modify("-14 years")`: em **29/02/2028** o limite de 14 anos era **01/03/2014**, e quem nasceu em 01/03/2014 (13 anos) entrava no reenvio por um dia; o de 100 anos, em 29/02/2000, dava 01/03/1900 | **28/02/2014** (e 28/02/1900): a mesma conta do bloco 7b de `login-producao.sql` (`CURDATE() - INTERVAL 14 YEAR`). Nos outros dias nada muda |

O painel do RH guarda as métricas por 5 minutos (cache por dia): logo depois
de publicar, o gráfico de vencimentos pode levar até 5 minutos para mostrar
os 6 meses.

### 7.2 Arquivos

- `core/src/Datas.php` (novo): `Core\Datas::somarMeses()` (meses de
  calendário presos ao último dia), `meses()` (série de meses a partir do
  dia 1) e `faixa()` (as datas de início e fim da série, para a consulta
  bater com os rótulos). É a conta única: `Vaccine::addMonths` (D2, também
  usado na validade do treinamento) e o `calcNextDate` da manutenção (D1)
  passaram a chamar `somarMeses()`, com a saída idêntica (golden).
- `modules/documentos/controllers/documents.php` (próxima revisão; a
  validade passa por `_documents_validade_normalizada`, que recusa o ano 0).
- `modules/manutencao/pages/dashboard.php` e `indicators.php` (meses e
  faixa da consulta); `modules/manutencao/config.php` (`calcNextDate`
  delegando).
- `modules/rh/app/controllers/DashboardController.php` e
  `modules/rh/app/models/Expiration.php` (`upcomingByMonth($de, $ate)`: a
  faixa vem do painel; o painel é o único chamador).
- `modules/rh/app/controllers/VacationController.php` (período aquisitivo);
  `modules/rh/app/models/Vaccine.php` (`addMonths` delegando).
- `sql/consultas/datas-producao.sql`: blocos 5, 6 e 7 (só leitura).
- `sql/consultas/datas-corrigir-revisao-documentos.sql` e
  `sql/consultas/datas-corrigir-periodo-ferias.sql` (novos, ajuste de
  09/12/2026): a correção opcional em lote, cada uma no seu arquivo, no
  padrão de `vacinacao-corrigir-validade-d2.sql` (até então eram os
  "modelos 5b e 6b", comentados dentro de `datas-producao.sql`).
- `modules/rh/app/helpers/EmployeeAccess.php` (`nascimentoValido`, da frente
  de senhas: limites de 14 e 100 anos por `Core\Datas::somarMeses`);
  `sql/consultas/login-producao.sql` (só o comentário do bloco 7b).
- `webapp/apps/api/test/diferencial/php-meses.test.ts` (teste nas telas
  reais, com o relógio do PHP em 29, 30 e 31; as consultas e os arquivos de
  correção com o `mariadb` de verdade; `nascimentoValido` em 29/02).

### 7.3 Varredura: o que mais soma meses ou anos, e por que é seguro

Foram conferidos todos os `strtotime`/`DateTime::modify`/`DateInterval`/
`mktime`/`date_add` com meses ou anos em `modules/`, `core/`, `cron.php` e
`scripts/`, e os JS de `assets/` (e os `<script>` das telas) atrás de
`setMonth`, `getMonth() + N`, `new Date(a, m + N, d)`:

| Ponto | Por que não estoura |
|---|---|
| `modules/meu/pages/agenda.php` (navegação mês/ano, linhas 156–161 e 310) | Parte de `AAAA-01-01` ou de `AAAA-MM-01` |
| `modules/rh/app/controllers/ShiftController.php` (mês anterior/seguinte da escala, 279–280) | `$primeiro` é sempre o dia 1 |
| `modules/planejamento/pages/plans.php` (meses do Gantt, 418) | O cursor é sempre `AAAA-MM-01` |
| `modules/manutencao/pages/calendar.php` (29, 40–46) | `mktime` com dia 1; mês ± 1 com a virada de ano feita à mão |
| `modules/manutencao/config.php`, ramo antigo do `calcNextDate` | Só para entradas que não são `AAAA-MM-DD` (vazia, relativa...), que não chegam em produção; mantido de propósito (D3/D4/D5, golden) |
| `modules/documentos/models/document.php` (`document_mark_reviewed`, 355) e outras somas `INTERVAL n MONTH` no SQL | O `DATE_ADD` do MariaDB já fica no último dia do mês (o teste confere) |
| Somas em dias ou semanas (`+N days`, `INTERVAL n DAY`, `diff()->days`) em todo o sistema | Dias não estouram mês |
| `core/src/Backup.php` (retenção por mês, 1903; hora marcada, 1966) | Agrupa por `Y-m` e usa `mktime` só com hora; não soma mês |
| Enfermagem e relatórios (`date('Y') + 1` como ano máximo) | Só o ano, sem dia/mês |
| `assets/chat/chat.js` (391, 397), `assets/core/app.js` (118), `modules/rh/app/views/my/index.php` (444) | Só montam/formatam a data (`mês − 1` ao ler, `getMonth() + 1` ao escrever) ou contam dias; nenhuma soma de meses |
| `TrainingController` (validade do treinamento) | Já usava `Vaccine::addMonths` (corrigido em 08/12/2026) |
| `modules/rh/app/helpers/EmployeeAccess.php`, `nascimentoValido` (código novo da frente de senhas, que correu em paralelo) | **Estourava** (`modify("-14 years")` e `"-100 years"`: em 29/02/2028 o limite de 14 anos dava 01/03/2014). Corrigido no ajuste de 09/12/2026 com `Core\Datas::somarMeses(hoje, -168)` e `(hoje, -1200)`; teste em 29/02 no `php-meses.test.ts` |

### 7.4 Na produção

1. **Antes ou depois de publicar (somente leitura):** rodar os blocos **5**
   (documentos com a próxima revisão gravada com o estouro), **6** (férias
   com o período aquisitivo gravado com o estouro) e **7** (documentos
   controlados com a validade antes de 1900 ou `0000-00-00`) de
   `sql/consultas/datas-producao.sql`. Devolvem só ids e datas. O bloco 6
   lista só as férias cujo início do período o **portal calculou** (a pessoa
   deixou os dois campos do período em branco ou informou só o fim), lendo o
   texto da solicitação que o portal grava junto; o início digitado pela
   pessoa fica fora, mesmo quando é 01/03 (seção 7.9).
2. **Opcional — corrigir o que já foi gravado.** A diferença é de 1 a 3 dias
   **a mais** na próxima revisão e de 1 dia no período aquisitivo sugerido;
   não há risco em deixar como está. Para corrigir:
   - documentos, um a um: abrir o documento em "Editar" e salvar sem mudar
     nada — o formulário recalcula a próxima revisão (a auditoria do portal
     registra a edição; o histórico do documento, não, porque só lista campos
     do formulário que mudaram); ou, em lote,
     `sql/consultas/datas-corrigir-revisao-documentos.sql`;
   - férias: `sql/consultas/datas-corrigir-periodo-ferias.sql` (ou editar as
     férias na tela do RH e informar o período aquisitivo). Se o RH já mudou
     o fim do período depois do pedido, a férias fica fora do arquivo (na
     dúvida, não mexe): confira na tela do RH.

   Cada arquivo roda **inteiro**, no cliente interativo do MariaDB, a partir
   da pasta do Unificar (não use `mariadb banco < arquivo`, que fecha a
   conexão e desfaz tudo):

   ```
   mariadb <banco>
   source sql/consultas/datas-corrigir-revisao-documentos.sql
   ```

   (ou cole o arquivo inteiro, como está — não é preciso tirar nem
   descomentar nada). Ele mostra a lista (bloco A, a mesma do bloco 5 ou 6),
   abre uma transação, corrige e mostra quantos mudou (bloco B) e confere de
   novo (bloco C, tem de dar 0). Confira e digite `COMMIT;` para gravar ou
   `ROLLBACK;` para desfazer; fechar o cliente sem `COMMIT` desfaz tudo.
   **Um arquivo por vez**: termine um com `COMMIT` ou `ROLLBACK` antes de
   rodar o outro — o `START TRANSACTION` do segundo grava o que o primeiro
   deixou aberto. Trava: a UPDATE só muda linhas com a transação aberta
   (`@@in_transaction = 1`); se o `START TRANSACTION` não rodar (cópia pela
   metade, linha quebrada), ela muda 0 linhas (`transacao_aberta` = 0 na
   saída) em vez de gravar na hora. A correção em lote não aparece no
   histórico nem na auditoria e **não muda o "Atualizado em"** dos documentos
   e das férias corrigidos (a UPDATE repete o valor de `updated_at`; sem isso,
   o MariaDB gravaria a hora da correção, e no fuso da sessão do cliente,
   em geral 3 h à frente do horário do Unificar). Antes: backup.
3. **Documentos com validade do ano 0** (bloco 7, `recusada_pela_tela` = 1):
   a tela passa a recusar essa validade. Abrir cada um em "Editar" e informar
   a validade certa (o campo de data vem vazio, porque não mostra o ano 0);
   até lá eles continuam aparecendo como vencidos. Os de ano 1 a 1899 (ano
   digitado com 2 dígitos) continuam aceitos: ver a decisão na seção 7.5.
4. **Painéis:** nada a fazer; os gráficos se corrigem sozinhos.

### 7.5 Decisões tomadas por padrão (para o dono confirmar)

- **Tabela dos Indicadores da manutenção** passou a mostrar os mesmos 6 meses
  do painel. Não estava na lista, mas o título dizia "Últimos 6 Meses" e a
  tabela trazia 7 linhas, a primeira com parte do mês.
- A faixa das consultas dos dois painéis é calculada no PHP (no fuso do
  app), não pelo `CURDATE()`/`NOW()` do banco, para rótulos e contagens
  usarem o mesmo "hoje" (o banco pode estar em outro fuso).
- No gráfico do RH, o mês atual continua contando só os vencimentos **de hoje
  em diante** (os que já venceram no mês ficam no contador de vencidos), como
  antes.
- Documentos: a validade é normalizada pelo mesmo `strtotime` que a
  validação já aceitava (ex.: `2027-8-31` continua tendo próxima revisão). A
  validação da validade em si continua como estava (aceita `2027-02-30`, que
  o banco recusa com "Erro ao salvar documento."): é da família do D11, fora
  desta frente. **Exceção (ajuste 2, seção 7.9):** a validade do ano 0
  (`0000-00-00`, `0000-05-10`) passou a ser recusada ("Data de validade
  inválida."). O `strtotime` dela dá um número negativo, que a validação
  aceitava; antes a próxima revisão saía no ano 0 (`0000-05-30`) e o
  documento entrava em "revisão vencida", e com a regra nova de meses ela
  sairia vazia (o documento sumiria dessa contagem). A regra é "a validade
  aceita tem de ter próxima revisão": ano a partir de 1, a mesma de
  `Core\Datas`.
- **Para o dono decidir: ano abaixo de 1900 na validade dos documentos.** O
  ano digitado com 2 dígitos (o navegador manda `0027-08-31`, o mesmo caso
  do [D11](analise-comportamentos-legado.md#ano-dois-digitos-0027)) continua
  aceito nos documentos: o documento aparece como vencido e a próxima
  revisão sai em `0028`. No RH e na manutenção o D11 já recusa ano abaixo de
  1900, mas a pergunta aprovada (análise, pergunta 7) não incluía os
  documentos. Se o dono quiser a mesma regra aqui, é trocar o "ano a partir
  de 1" de `_documents_validade_normalizada` por "a partir de 1900" e pôr
  `min="1900-01-01"` no campo. O bloco 7 de `datas-producao.sql` mostra
  quantos documentos da produção têm validade assim.
- **Férias: quem diz se o portal calculou o início do período é o texto da
  solicitação** (ajuste 2, seção 7.9). O bloco 6 e o arquivo de correção
  leem a 3ª linha do texto que o portal grava em `rh_requests` junto com as
  férias (sem a linha "Período aquisitivo" = os dois em branco;
  "Período aquisitivo: - a <fim>" = só o fim informado), que nenhuma tela
  edita depois. Assim entram as férias em que a pessoa informou só o fim
  (antes ficavam fora) e saem as em que ela digitou o início, mesmo 01/03
  (antes entravam e eram "corrigidas"). Também ficam fora as férias cujo fim
  do período o RH mudou depois e as que não têm a solicitação do portal (a
  tela do RH não faz essa conta).
- Um ajudante comum no núcleo (`Core\Datas`) em vez de chamar
  `Vaccine::addMonths` nos outros módulos (a classe é do RH e não é
  carregada nos documentos nem na manutenção). Os dois ajudantes que já
  existiam passaram a delegar a ele; os 7 alvos do golden ficaram idênticos.
- Os dados já gravados não são corrigidos automaticamente: só os arquivos
  opcionais de correção, com `COMMIT` digitado.
- **Documento revisado no banco no mesmo dia do estouro** (ajuste de
  09/12/2026): se a revisão foi registrada 1 a 3 dias depois da validade, a
  conta do banco (`DATE_ADD(data da revisão, N meses)`) pode cair no mesmo dia
  do estouro do formulário. O bloco 5 e a correção deixam esse documento
  **fora** (`last_reviewed_at` preenchido e a próxima revisão igual à conta a
  partir dele): a data dele está certa. No caso raro de um documento revisado
  e **depois** editado no formulário antigo cair exatamente no mesmo dia, ele
  também fica fora (as duas contas dão o mesmo dia; na dúvida, não mexe — a
  diferença é de 1 a 3 dias e o "Editar e salvar" corrige um a um). A lista
  mostra `revisado_em`.
- `nascimentoValido` com um "hoje" que não é data de calendário (só os testes
  passam "hoje"; a tela e o script usam a data do servidor) responde `false`:
  ninguém entra no reenvio. Antes o `DateTime` aceitava e "corrigia" a data.

### 7.6 Como desfazer

Reverter os arquivos da seção 7.2 (não há migração). As datas gravadas
depois da publicação continuam válidas para o código antigo. Os arquivos de
correção, se aplicados com `COMMIT`, não têm volta automática: a volta é o
backup tirado antes.

### 7.7 O que foi conferido aqui (cópia local, dados fictícios)

- `php-meses.test.ts` (10 testes, PHP de verdade com o relógio parado pela
  libfaketime, como no harness de caracterização): passa com o código novo;
  contra uma cópia do código antigo, 9 falham com os valores da tabela 7.1
  (o 10º confere a conta do `DATE_ADD` do banco e passa nos dois). Depois do
  ajuste: 15 testes (seção 7.8); depois do ajuste 2: 16 (seção 7.9).
- Reprodução pelas telas, com o relógio em 29, 30 e 31/03/2027 (manutenção)
  e 29, 30 e 31/01/2027 (RH), antes e depois.
- `Core\Datas::somarMeses` igual ao `DATE_ADD` do MariaDB e à conta antiga do
  `Vaccine::addMonths` em 4.020 combinações (dias 1, 15 e 26 a 31 de
  2027–2029, de −24 a +120 meses), e `null` para data inválida.
- `verificar.php` dos 7 alvos: "OK: 7 alvo(s) idênticos ao golden"; a
  manutenção também no modo de extração por tokenizer (só o cabeçalho do
  modo difere, igual ao código antigo).
- Blocos 5 e 6 contra documentos e férias **gravados pelas telas do código
  antigo**: listam exatamente os estourados (5 documentos e 1 férias), não os
  certos, os revisados pelo banco nem as férias com período informado. Os
  modelos 5b e 6b: com `ROLLBACK` e sem `COMMIT` nada muda; com `COMMIT`
  corrigem só esses e os blocos voltam vazios. O arquivo inteiro rodado com
  `mariadb banco < arquivo` não grava nada. (A verificação seguinte achou os
  dois furos corrigidos na seção 7.8.)

### 7.8 Ajuste de 09/12/2026 (depois da verificação)

- **Modelos 5b/6b viraram arquivos próprios.** A instrução antiga mandava
  copiar as linhas do modelo "sem o `-- ` do começo"; a linha de título
  também começava com `-- ` e tinha um `;` no texto. Tirando o `-- ` dela
  também, o cliente partia o título em dois comandos inválidos (dois
  `ERROR 1064`), o segundo engolia o `START TRANSACTION`, a UPDATE gravava na
  hora e o `ROLLBACK` não desfazia nada (reproduzido: depois do `ROLLBACK`,
  os documentos estourados ficaram com 29/02/2028 e as férias com
  28/02/2027). Agora `datas-producao.sql` só lê, e cada correção é um
  arquivo para rodar inteiro (`source`), sem descomentar nada, com a trava
  `@@in_transaction = 1` na UPDATE: mesmo colado sem os `-- ` de todas as
  linhas (o pior caso), ela muda 0 linhas e o `ROLLBACK` deixa tudo como
  estava.
- **"Os revisados pelo banco ficam fora" passou a ser verdade.** O filtro
  reconhecia o estouro só pelo valor da data, e um documento revisado 1 a 3
  dias depois da validade (próxima revisão certa, pela conta do banco) caía
  no mesmo valor: aparecia no bloco 5 e o modelo adiantava a revisão dele.
  O bloco 5 e o arquivo de correção agora deixam fora quem tem
  `last_reviewed_at` e a próxima revisão igual a `DATE_ADD(DATE(last_reviewed_at),
  N meses)`, e mostram `revisado_em`.
- **`nascimentoValido`** (seção 7.3): em 29/02/2028, quem nasceu em
  01/03/2014 entrava no reenvio de senha; agora não (o script, com o relógio
  em 29/02/2028, passou de "Serão redefinidas: 1" para
  "sem_nascimento_valido: 1", como o bloco 7b no mesmo dia).
- **Teste sem sobra:** o `php-meses.test.ts` apagava o cache do painel do RH
  antes de cada dia, mas não no fim, e deixava 3 arquivos em
  `storage/cache/rh` com o nome do funcionário fictício. Agora apaga os
  arquivos (e a pasta, se foi ele que a criou) e falha se sobrar algum
  arquivo com o prefixo do teste.
- `php-meses.test.ts` com 15 testes: os 10 de antes, mais 4 das consultas e
  arquivos de correção com o `mariadb` de verdade (bloco 5 sem o revisado no
  banco; arquivo inteiro com `mariadb < arquivo`, colado com `ROLLBACK`,
  colado sem os `-- ` e com `COMMIT`) e 1 do `nascimentoValido` em 29/02.
  Contra o código de antes do ajuste, os 5 novos falham.

### 7.9 Ajuste 2 de 09/12/2026 (depois da verificação 2)

Reproduzido com documentos e férias gravados **pelas telas do código antigo**
(cópia do commit `0ca3aeb`, dados fictícios), antes e depois:

- **O `COMMIT` dos arquivos de correção mudava o "Atualizado em".**
  `doc_documents.updated_at` e `rh_vacations.updated_at` são
  `ON UPDATE current_timestamp()`: os documentos e férias corrigidos
  ganhavam a hora da correção, e no fuso da sessão do cliente `mariadb`
  (aqui UTC): um documento salvo às 23:52 de 08/12 (horário do Unificar)
  passou a mostrar "Atualizado em" 09/12 02:53 na página dele. Agora as duas
  UPDATEs repetem o valor (`d.updated_at = d.updated_at`,
  `v.updated_at = v.updated_at`) e a data fica como estava (conferido no
  MariaDB 10.11); o texto dos arquivos e a seção 7.4 dizem isso.
- **Férias: o filtro "fim do período = início do gozo" errava nos dois
  sentidos.** Ficava fora quem informou **só o fim** do período no portal
  (o código antigo calculava o início do mesmo jeito: gozo 29/02/2032, fim
  10/01/2032 gravava início 01/03/2031) e entrava quem **digitou o início**
  01/03 (com o fim em branco, ou com o fim igual ao início do gozo), que o
  arquivo "corrigia" para 28/02. Agora o bloco 6 e o arquivo de correção
  leem o texto que o portal grava na solicitação (seção 7.5): com os dados
  da tela antiga, listam e corrigem só os dois em que o portal calculou o
  início; os três de início digitado ficam como estavam. As férias sem
  solicitação do portal e as de fim mudado depois pelo RH também ficam fora.
- **Validade `0000-00-00` nos documentos.** A validação aceitava (o
  `strtotime` dela é um número negativo). Com a tela antiga, a próxima
  revisão saía `0000-05-30` (documento em "revisão vencida"); com a regra de
  meses de calendário ela sairia vazia (o documento sumiria dessa contagem).
  Agora a tela recusa a validade do ano 0 com "Data de validade inválida.",
  ao cadastrar e ao editar (seções 7.1 e 7.5). O bloco 7 de
  `datas-producao.sql` (novo, só leitura) lista os documentos controlados da
  produção com validade antes de 1900 ou `0000-00-00`, para corrigir os do
  ano 0 em "Editar" e para o dono decidir o caso do ano de 2 dígitos.
- `php-meses.test.ts` com 16 testes: 1 novo (validade do ano 0 recusada no
  cadastro e na edição; o ano 1 ainda tem próxima revisão) e 4 ampliados
  (o portal grava exatamente o texto que o bloco 6 lê, inclusive com só o fim
  do período; os blocos 6 e 7 e o arquivo de férias com as férias de cada
  jeito de preencher, com a solicitação do portal; o `COMMIT` sem mudar o
  "Atualizado em"). Contra o código de antes do ajuste, 4 falham (a validade
  do ano 0 é aceita; o bloco 6 e o arquivo de férias listam `F, I, K, L` em
  vez de `F, H`; depois do `COMMIT` as férias de início digitado mudaram e a
  de só o fim não). Desfazendo **uma** correção por vez no código novo, cada
  uma é pega pelo seu teste: sem o `updated_at = updated_at`, falha só o do
  `COMMIT` (o "Atualizado em" vira a hora da correção); com o filtro antigo
  das férias, falham os 3 dos blocos e do arquivo; com a validação antiga,
  só o da validade do ano 0.
- Conferido também: o bloco 6 e o arquivo de férias listam e corrigem as
  mesmas férias com o cliente `mariadb` em `latin1` (o padrão do cliente
  aqui), `utf8mb3` e `utf8mb4` (a coluna do texto é `utf8mb4_unicode_ci`).
  A conta com o estouro ("-1 year") e o texto da solicitação entraram juntos
  no código (commit `7e93fee`, 09/2026) e o texto não mudou desde então:
  toda férias com o estouro gravada pelo portal tem a solicitação nesse
  formato. Os 7 alvos do golden não mudaram (nenhum cobre documentos ou
  férias).
