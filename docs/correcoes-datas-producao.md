# Correções das datas do RH e da manutenção: o que fazer em produção

Correções aprovadas pelo dono em 07/12/2026 ("Corrija todos os erros de
php."), a partir dos itens D1, D9, D10 e D11 de
[`analise-comportamentos-legado.md`](analise-comportamentos-legado.md#31-datas)
e das decisões 7, 19 e 21 da seção 4 daquele relatório, sempre na opção da
"Nossa recomendação". O item D12 ficou só documentado (em
[`tests/caracterizacao/README.md`](../tests/caracterizacao/README.md#divergência-aprovada-pelo-dono),
decisão 37). D2 e D6 (validade de vacina) são da área de vacinação; D3, D4,
D5, D7 e D8 só mudam no porte em TypeScript e não mexem no PHP.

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
