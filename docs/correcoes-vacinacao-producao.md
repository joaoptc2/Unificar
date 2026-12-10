# Correções da vacinação do RH: o que fazer em produção

Correções aprovadas pelo dono em 07/12/2026 ("Corrija todos os erros de
php."), a partir dos itens V1, V2, V7, V8, V9, V10, V13, V14, D2 e D6 de
[`analise-comportamentos-legado.md`](analise-comportamentos-legado.md#32-vacinação)
e das decisões 8 a 11, 19 e 22 a 26 da seção 4 daquele relatório, sempre na
opção da "Nossa recomendação". Onde a recomendação era "levar à CCIH/SESMT"
(intervalos mínimos, anti-HBs obrigatório, não respondedor), a opção
recomendada foi implementada **configurável no catálogo**, com o padrão da
seção 5 abaixo, para o dono confirmar com a CCIH e o SESMT/PCMSO.

Não mudam o PHP: V3 e V6 (só no porte em TypeScript), V4, V11 e V12 (só
documentados; V11 se resolve por configuração, passo 4.8) e V5 (mantido).

O app novo (TypeScript) ainda não porta a vacinação: quando a tela migrar, o
porte segue o **golden de `vacina` regenerado** em 08/12/2026
([`tests/caracterizacao/README.md`](../tests/caracterizacao/README.md), seção
"Vacinação") mais as 11 saídas de `excecoes.json` do V10 (8 do ajuste da
integração e 3 da revisão final, mesma data), com V3 e V6 registrados em
`excecoes.json` nessa hora.

**O que muda no código:**

- `modules/rh/app/models/Vaccine.php` (o motor de status, usado pela ficha,
  pelo painel, pela Minha Área e pelo cron);
- `modules/rh/app/controllers/VaccineController.php` (registro de dose,
  sorologia, dispensa e esquema anterior; validação de comprovante; catálogo);
- as telas `employees/_vaccines_tab.php` (ficha), `my/_vacinas.php` (Minha
  Área), `vaccines/index.php` (painel) e `vaccines/catalog.php` (catálogo);
- `modules/rh/cron/check_vaccines.php` (mensagem do aviso quando a data da
  última dose é inválida).

**Migração de banco: `sql/migrations/022_rh_vacinas_calendario_sorologia.sql`.**
Acrescenta ao catálogo (`rh_vaccines`) as colunas do calendário por dose
(`dose_schedule_days`, `dose_min_gap_days`, `dose_min_from_first_days`) e a
sorologia obrigatória (`serology_required`), e o tipo de registro
`esquema_previo` em `rh_employee_vaccines.kind`. Preenche só a hepatite B e o
HPV do seed, e só se ainda não configurados. **Não apaga nem reescreve
registro de funcionário.** Pode ser repetida sem erro.

**Consultas e scripts, todos somente leitura, exceto o opcional do D2:**

- [`sql/consultas/vacinacao-producao.sql`](../sql/consultas/vacinacao-producao.sql)
  — blocos 0 a 8 antes de publicar, bloco 9 depois da migração. O arquivo
  pode ser rodado inteiro (`mariadb <banco> < sql/consultas/vacinacao-producao.sql`)
  antes e depois: antes da migração, os blocos 9 e 9c só mostram o aviso
  "rode o bloco 9 depois da migração 022" (até 10/12/2026 o arquivo parava ali
  com erro);
- [`scripts/vacinas-revisar.php`](../scripts/vacinas-revisar.php) — depois de
  publicar: avalia todos os funcionários ativos com o motor novo e lista os
  ids a revisar (`php scripts/vacinas-revisar.php`);
- [`sql/consultas/vacinacao-corrigir-validade-d2.sql`](../sql/consultas/vacinacao-corrigir-validade-d2.sql)
  — **opcional**: recalcula as validades antigas com o estouro de mês, numa
  transação que só grava com `COMMIT` digitado. Como os arquivos de correção
  das datas, a UPDATE só grava dentro dessa transação (colada sozinha, muda 0
  registros), não muda o "Atualizado em" e o arquivo avisa: um arquivo de
  correção por vez.

Todos devolvem só ids de funcionário e de registro, chaves de vacina e datas
(sem nome, CPF, contato ou resultado de exame por pessoa). Abra a ficha pelo
id.

## 1. O que muda para quem usa

| Item | Antes | Depois |
|---|---|---|
| [V1](analise-comportamentos-legado.md#hepb-hpv-intervalo-3a-dose) | Hepatite B: a 3ª dose era cobrada 30 dias depois da 2ª (HPV: 60 dias), antes do intervalo mínimo; quem seguia a data tomava uma dose que não vale | **Calendário por dose** no catálogo: dia recomendado de cada dose desde a 1ª e os mínimos desde a anterior e desde a 1ª. A próxima dose vence no dia recomendado, nunca antes dos mínimos. Hepatite B: 0, 30 e 180 dias (D1 12/11/2026 e D2 11/01/2027 → 3ª em **11/05/2027**, antes 10/02/2027). HPV: 0, 60 e 180 dias. Vazio = continua valendo "Próxima dose (dias)" |
| [V2](analise-comportamentos-legado.md#dose-digitada-como-ultima) | Uma dose única registrada como "3ª dose" (ou o buraco deixado por um comprovante recusado) ficava "incompleta 1/3" **sem** data da próxima | A próxima dose sai pela **contagem** das doses comprovadas, com a nota "Dose registrada como 3ª sem as anteriores: registre as doses anteriores do comprovante (só doses comprovadas contam)." O número gravado no histórico não muda |
| [V7](analise-comportamentos-legado.md#hepb-sem-anti-hbs-e-nao-respondedor) | Hepatite B "em dia" com as 3 doses, sem anti-HBs; com anti-HBs não reagente, **uma** dose extra voltava a "em dia 4/3" | Com "Sorologia pós-vacinal obrigatória" marcada no catálogo (padrão da hepatite B), o esquema completo só fica "em dia" com a sorologia **reagente**. Sem ela: "Esquema incompleto" com **"sorologia pendente (colher a partir de dd/mm)"** — 30 dias após a última dose —, num campo próprio, nunca em "próxima dose". Não reagente depois do esquema: "refazer o esquema (3 doses) e repetir a sorologia ao final", e o 2º esquema segue o calendário da vacina |
| [V14](analise-comportamentos-legado.md#hepb-nao-respondedor-confirmado) | 6 doses e 2 anti-HBs não reagentes ficavam "incompleta 6/3" pedindo dose para sempre; a saída do RH era a dispensa, que mostra "Não se aplica" e esconde que a pessoa é suscetível | Estado novo **"Não respondedor (suscetível)"** (selo "NR" no painel): sorologia não reagente depois de 2 esquemas completos. Não pede mais dose, fecha as solicitações abertas, e a ficha diz "Suscetível — não aplicar mais doses; em acidente com material biológico, seguir a conduta pós-exposição." |
| [V8](analise-comportamentos-legado.md#sorologia-vale-para-qualquer-vacina) | Uma "sorologia reagente" lançada por engano em influenza, COVID-19 ou dT deixava a vacina "em dia" para sempre | A sorologia só conta na vacina com **"Sorologia associada"** preenchida no catálogo (no seed: hepatite B, varicela e hepatite A). Nas outras, a ficha **recusa** gravar sorologia ("Esta vacina não tem sorologia associada no catálogo...") e as já gravadas aparecem com "Sorologia registrada não conta" |
| [V9](analise-comportamentos-legado.md#sorologia-resultado-padrao-reagente) | O campo "Resultado" da sorologia vinha marcado "Reagente (imune)", e qualquer outro valor era gravado como reagente | O campo vem em "— escolha —" e é obrigatório; sem resultado escolhido, "Informe o resultado da sorologia." e nada é gravado |
| [V10](analise-comportamentos-legado.md#dose-antes-do-intervalo-minimo-conta) | Uma dose aplicada antes do intervalo mínimo contava para completar o esquema | A dose aplicada **mais de 4 dias** antes de um mínimo não conta: a ficha mostra "N dose(s) aplicada(s) antes do intervalo mínimo não conta(m) e precisa(m) ser repetida(s)", o histórico marca a dose ("não conta: antes do intervalo mínimo") e a repetição respeita o mínimo desde ela — tanto a data da próxima dose quanto a conferência da própria repetição (uma repetição feita antes do mínimo desde a dose inválida também não conta; ajuste de 08/12/2026). Vale também quando o catálogo tem os mínimos mas não o "Dia de cada dose": a próxima dose do prazo único ("Próxima dose (dias)") nunca cai antes do mínimo desde a anterior (inclusive a inválida) nem do mínimo desde a 1ª — até a revisão de 08/12/2026, nesse caminho a data vinha só do prazo único, a dose aplicada nela não contava e a data não mudava (o esquema ficava preso). O 2º esquema da hepatite B (aberto pela sorologia não reagente) passa pela mesma conferência, com as posições contadas desde o início dele: 3 doses em poucos dias não levam mais a "não respondedor". A coluna "Última" da ficha mostra a dose aplicada mais recente, com o selo "não conta" quando for o caso. Só vale onde o catálogo tem os mínimos (hepatite B e HPV no seed) |
| [V13](analise-comportamentos-legado.md#dt-so-reforco-incompleta) | dT: quem tinha o esquema da infância e registrava só o reforço ficava "incompleta 1/3", com dose pedida em 60 dias | Tipo novo de registro **"Esquema anterior completo (sem datas)"** (sem data, com a comprovação no campo de motivo): conta como esquema completo, e a dose registrada depois dele é reforço e ganha a validade do catálogo (dT: 10 anos). Sem nenhuma dose registrada, numa vacina com reforço, fica "pendente" pedindo a data do último reforço |
| [D2](analise-comportamentos-legado.md#datas-estouro-mes-vacina) | Dose de 29/02/2028 com reforço de 12 meses valia até 01/03/2029; reforço de 6 meses em 31/08 dava 02/03 | Mês de calendário preso ao último dia: 29/02/2028 + 12 meses = **28/02/2029**; 31/08/2027 + 6 meses = 29/02/2028. Só a validade de doses novas (ou validadas de novo) muda; as já gravadas ficam como estão (passo 4.9) |
| [D6](analise-comportamentos-legado.md#computedates-data-zero) | Dose com data 0000-00-00 (SQL manual, restauração) gerava validade no "ano zero" (0000-11-30) | Nenhuma validade é inventada: a vacina com reforço aparece "Vencida" com a nota "Data da última dose inválida: corrija o registro." (também no aviso do cron) |

**O que muda assim que publicar e aplicar a migração:**

- hepatite B com 3 doses e sem anti-HBs reagente passa de "Em dia" para
  "Esquema incompleto — sorologia pendente" (bloco 3 das consultas). É o
  efeito de maior volume e tem custo (exame);
- HPV e hepatite B com a 3ª dose aplicada cedo demais passam a "incompleta
  2/3", pedindo a repetição;
- sorologias gravadas em vacinas sem sorologia associada deixam de contar
  (bloco 1);
- nenhum aviso automático novo: o cron continua avisando só "vencida" e
  "vencendo".

## 2. Antes de publicar

1. **SESMT/PCMSO — anti-HBs obrigatório (decisão 22).** Rodar o bloco 3
   (quantos funcionários passam a "sorologia pendente") e confirmar. Se a
   decisão for não exigir, depois de publicar basta desmarcar "Sorologia
   pós-vacinal obrigatória" na linha da hepatite B do catálogo
   (Administração > Vacinas); o estado "não respondedor" depende dessa marca.
2. **CCIH — intervalos mínimos (decisão 10).** O padrão é o de meses do
   PNI/MS (seção 5). Para seguir as semanas do CDC, depois de publicar, trocar
   no catálogo: hepatite B "Mínimo desde a anterior" `0,28,56` e "Mínimo desde
   a 1ª" `0,28,112`; HPV `0,28,84` e `0,28,150`.
3. **CCIH — sorologia associada (V8).** Rodar o bloco 1. Se alguma vacina
   listada **deve** aceitar sorologia (ex.: IgG de sarampo/rubéola na
   tríplice viral), preencher "Sorologia associada" no catálogo antes de
   publicar; senão aquelas sorologias deixam de contar.
4. **Se a publicação ainda vai demorar (decisão 8):** hoje mesmo, no catálogo,
   deixar em branco "Próxima dose (dias)" da hepatite B e do HPV. A data
   errada da 3ª dose some (perde-se também a data da 2ª até a publicação). A
   migração 022 preenche o calendário dessas duas vacinas com o campo em
   branco ou com o valor do seed.
5. Rodar também os blocos 0, 2 e 4 a 8 e guardar o resultado para a revisão
   do passo 4.
6. Backup do banco (o backup diário do Unificar serve).

## 3. Publicar

1. Publicar o código.
2. Aplicar a migração **logo em seguida, pelo executor de sempre**:
   Administração > Atualizações, ou `php scripts/migrate.php`. Até ela entrar,
   a ficha e o painel funcionam (o motor trata as colunas ausentes como
   vazias), mas salvar o catálogo de vacinas ou registrar "Esquema anterior
   completo" dá erro, porque as colunas e o tipo novo ainda não existem.
   Um formulário do catálogo aberto **antes** da publicação (sem os campos
   novos) pode ser salvo depois dela sem apagar o calendário nem a sorologia
   obrigatória: esses campos só mudam quando o formulário novo os envia
   (ajuste de 08/12/2026; antes gravava listas vazias e "não obrigatória"
   por cima do que a migração preencheu). Esperado:
   `022_rh_vacinas_calendario_sorologia.sql: OK (9 statements)`; uma segunda
   execução diz "Nada pendente". **Não** rodar `sql/modules/rh.sql` no banco
   existente: ele é só para instalação nova, e antes da 022 os `UPDATE` do
   fim dele falham com "coluna desconhecida".
3. Conferir o bloco 9 (catálogo com o calendário e a sorologia obrigatória;
   o tipo `esquema_previo` existe).
4. Rodar `php scripts/vacinas-revisar.php` e guardar a saída: números por
   vacina e situação, e as listas de ids do passo 4.

## 4. Depois de publicar (revisão com RH, SESMT e CCIH)

Nada é corrigido automaticamente; cada registro é revisto na ficha
(RH > Funcionários > aba Vacinas), conferindo com o comprovante:

1. **V9 — sorologias "reagente" sem comprovante (bloco 2).** Conferir no
   laudo. Se o anti-HBs for não reagente, excluir o registro e lançar de novo
   com o resultado certo (a tela não edita o resultado).
2. **V7 — sorologia pendente (lista 2 do script).** Agendar o anti-HBs a
   partir da data mostrada. A sorologia é lançada pelo RH na ficha (tipo
   "Sorologia (exame)"); o portal do funcionário só envia comprovante de dose.
3. **V14 — não respondedores (lista 3) e dispensas de hepatite B (bloco
   4b).** Confirmar com o SESMT. Se uma dispensa foi o jeito de tirar da
   cobrança um não respondedor, excluí-la deixa o estado "Não respondedor
   (suscetível)" visível.
4. **V10 — doses antes do intervalo mínimo (lista 4).** Conferir as datas no
   cartão (um erro de digitação faz uma dose parecer cedo demais). Se as
   datas estão certas, a dose precisa ser repetida na data mostrada.
5. **V13 — dT com esquema incompleto (bloco 5).** Para quem comprova o
   esquema da infância, registrar "Esquema anterior completo (sem datas)" na
   ficha, com a comprovação (ex.: "cartão de vacina da infância").
6. **D6 — datas impossíveis (bloco 6 e lista 6).** Excluir e lançar de novo
   com a data do comprovante. A lista 6 do script confere a própria data de
   aplicação de cada dose, com ou sem validade gravada (o código antigo
   gravava `0000-00-00` com validade `0000-11-30`; até 08/12/2026 o script só
   achava as de validade vazia, e o bloco 6 do SQL as achava).
7. **V2 — dose numerada sem as anteriores (lista 5).** Registrar as doses
   anteriores que o comprovante mostrar.
8. **V11 — dengue (bloco 8), só configuração.** No catálogo: renomear a
   linha atual para "Dengue (Qdenga)" (2 doses, próxima em 90 dias) e criar
   "Dengue (Butantan-DV)" com 1 dose, sem reforço, "Vale para todos"
   desmarcado. As doses da Butantan-DV já registradas na linha antiga
   (fabricante/lote no bloco 8) passam para a vacina nova excluindo e lançando
   de novo na ficha; se o RH preferir mover pelo banco, um registro por vez,
   depois de conferir:
   `UPDATE rh_employee_vaccines SET vaccine_id = <ID_BUTANTAN_DV> WHERE id = <REGISTRO> AND vaccine_id = <ID_DENGUE_ATUAL> AND kind = 'dose';`
9. **D2 — validades antigas com o estouro de mês (bloco 7).** Opcional
   (decisão 19: diferença de 1 a 3 dias a mais, sem risco). Se quiser
   recalcular: `sql/consultas/vacinacao-corrigir-validade-d2.sql`, no cliente
   interativo, conferindo o bloco A e digitando `COMMIT` ao final do bloco B.
10. **V12 — influenza.** Só documentado: a regra de campanha do texto do
    catálogo não existe no código (a validade é de 12 meses a partir da
    dose). Se a CCIH quiser, ajustar o texto da "Regra de validade".

## 5. Decisões tomadas por padrão (para o dono confirmar com a CCIH e o SESMT)

- **Intervalos mínimos em meses do PNI/MS, 1 mês = 30 dias** (decisão 10):
  hepatite B 30 dias entre a 1ª e a 2ª, 60 entre a 2ª e a 3ª e 120 desde a 1ª;
  HPV 30, 90 e 150. Motivos: é o texto do esquema que o próprio catálogo já
  mostra ("mínimo 30 dias entre 1ª e 2ª; 3ª ≥ 2 meses após a 2ª e ≥ 4 meses
  após a 1ª"), é o que trazem os materiais do PNI reproduzidos pelas
  secretarias municipais (SMS Porto Alegre, capacitação em hepatite B: 1, 2 e
  4 meses; Prefeitura de São Paulo, calendário do adulto: 3ª dose 2 meses após
  a 2ª e ao menos 4 meses após a 1ª), e é o lado mais exigente (um intervalo
  maior faz mais doses precoces serem repetidas). A data de alerta quase não
  muda, porque é dominada pelos 6 meses após a 1ª dose. As semanas do CDC
  (28/56/112; HPV 28/84/150) ficam a uma edição de catálogo (passo 2.2).
- **Dia recomendado:** hepatite B 0, 30 e 180 dias (0-1-6 meses); HPV 0, 60
  e 180 (0, 2 e 6 meses, dentro do "0, 1–2 e 6 meses" do catálogo).
- **Tolerância de 4 dias** antes dos mínimos (CDC/ACIP, decisão 24), fixa no
  código (`Vaccine::MIN_INTERVAL_GRACE_DAYS`). São conferidas as doses do
  esquema inicial e as do 2º esquema da hepatite B (posições contadas desde
  o início dele); reforços não. A repetição de uma dose inválida conta o
  mínimo desde a dose inválida (CDC: "repeat… after the minimum interval
  from the invalid dose").
- **Anti-HBs reagente em qualquer momento dá "Em dia"** (comportamento antigo,
  mantido): inclusive com o esquema incompleto ou com o exame feito antes da
  última dose (ex.: 1ª e 2ª doses, anti-HBs reagente, 3ª dose → "Em dia").
  A decisão 22 fala em exigir o anti-HBs **depois** do esquema; a alternativa
  é, quando há doses e o esquema está incompleto (ou o exame é anterior à
  última dose), não aceitar o reagente e cobrar a sorologia depois da última
  dose. **Confirmar com o SESMT** — não foi mudado porque o reagente também
  é como se registra quem já é imune sem dose nenhuma (imunidade natural).
- **Anti-HBs obrigatório ligado para a hepatite B** (decisão 22, opção
  recomendada), desligável no catálogo. A sorologia é pedida a partir de 30
  dias após a última dose (`Vaccine::SEROLOGY_AFTER_DAYS`; janela de 30 a 60
  dias do guia do CSEB/USP). Vale também para quem tem o "esquema anterior
  completo" de hepatite B. Só vale em vacina **sem** reforço e com "Sorologia
  associada" preenchida.
- **Não respondedor:** sorologia não reagente depois da última dose, com 2
  esquemas completos (6 doses, ou o esquema anterior e mais 3). Depois do 1º
  esquema não reagente, o alvo passa a 2 esquemas; uma nova sorologia não
  reagente no meio do 2º (ex.: depois de 1 dose extra) não manda refazer
  tudo, segue o 2º esquema. O estado não gera pendência no painel nem aviso
  do cron.
- **V8 também na entrada:** além de não contar, a ficha recusa gravar
  sorologia em vacina sem "Sorologia associada" (para o engano de clique não
  ficar escondido).
- **V13 como registro próprio** (decisão 26, opção recomendada), disponível
  para qualquer vacina do catálogo; a dose registrada depois dele recebe o
  rótulo "Reforço" quando o RH não digita outro. Um por vacina (o segundo é
  recusado) e sem validade própria (o campo "Validade" é ignorado nesse tipo;
  ajuste de 08/12/2026).
- **V2 só no cálculo** (decisão 25): a numeração automática continua contando
  todas as doses registradas; numerar só pelas validadas fica para depois.
- **D2:** as validades já gravadas não são recalculadas pela publicação; o
  recálculo é o script opcional do passo 4.9.
- **D6:** só a vacina **com** reforço muda (fica "vencida" com a nota); sem
  reforço, a data não entra em conta nenhuma e nada muda.
- **Catálogo:** uma lista do calendário deixada em branco é gravada como `''`
  (não `NULL`), para que uma nova execução da migração não preencha de novo o
  que a CCIH esvaziou de propósito.

## 6. Como desfazer

Reverter os arquivos de código listados no início. A migração não precisa
ser desfeita: o código antigo não lê as colunas novas. Os registros
"Esquema anterior completo" gravados depois da publicação são ignorados pelo
motor antigo (a vacina volta a "incompleta"), e o histórico da ficha antiga os
mostraria com o rótulo "Dispensa"; se for desfazer, conferir e excluir esses
registros antes (`SELECT id, employee_id FROM rh_employee_vaccines WHERE kind = 'esquema_previo'`).

## 7. O que foi conferido aqui (cópia local, dados fictícios)

- **Motor** (`Vaccine::evaluate`/`computeDates` com o relógio em 31/01/2027,
  antes e depois, com o catálogo real do seed): cada item reproduzido antes e
  com o comportamento novo depois, mais os caminhos legítimos (2ª dose de
  hepatite B em 30 dias, tríplice viral pelo prazo único, anti-HBs reagente →
  em dia, dose 56 dias após a 2ª e 117 após a 1ª → conta pela tolerância,
  influenza de 31/01 → 31/01).
- **Telas** (servidor PHP + curl, antes e depois): sorologia sem resultado
  (antes gravava "reagente"; agora recusa), sorologia na influenza (antes
  deixava "em dia"; agora recusa), esquema anterior + reforço de dT (antes
  "Informe a data"; agora "Em dia, válida até 10/03/2030"), hepatite B 3ª dose
  (antes 10/02/2027; agora 11/05/2027), esquema completo sem anti-HBs (antes
  "Em dia"; agora "sorologia pendente"), 6 doses e 2 não reagentes (antes
  "incompleta 6/3"; agora "Não respondedor", "NR" no painel), HPV 0-60-120
  dias (antes "Em dia"; agora "incompleta 2/3" com a dose marcada), validade
  de 29/02/2024 gravada como 28/02/2025, catálogo com lista inválida
  (recusado) e em branco (gravado como ''), Minha Área, envio pelo portal e
  validação pelo RH, e o aviso do cron para a dose de 0000-00-00. Nenhum erro
  de PHP no servidor.
- **Migração 022** pelo executor real num banco no estado anterior: aplicou
  (9 comandos), a 2ª execução não tinha nada pendente, a reaplicação forçada
  foi tolerada (coluna já existe), os registros de funcionário ficaram
  idênticos (mesmo hash) e um ajuste da CCIH já feito no HPV e na sorologia
  obrigatória não foi sobrescrito.
- **Golden:** `verificar.php` dos 7 alvos saiu "OK: 7 alvo(s) idênticos ao
  golden (279 divergência(s) aprovada(s) em excecoes.json)" — o golden de
  `vacina` regenerado e os outros 6 inalterados, com as exceções das outras
  áreas.
- **Consultas, script de revisão e correção do D2** rodados num banco com
  casos fictícios plantados (cada bloco achou o seu caso; a correção do D2
  rodada com `<` não gravou nada e, com `COMMIT`, corrigiu só o registro do
  estouro).
