# Testes de caracterização (golden master)

Esta pasta **congela o comportamento atual** das regras puras do PHP legado em
arquivos JSON (`golden/*.json`), para que o porte em TypeScript seja comparado
**resultado por resultado** com o que o sistema faz hoje.

Um golden não diz o que é *certo*: diz o que o legado *faz*. Quando o porte
divergir, a pergunta é "o PHP faz isso mesmo?", e a resposta está aqui. Se o
que o PHP faz é um bug, ele continua no golden — a correção é uma decisão do
dono, registrada em `excecoes.json` (ver [Divergência aprovada](#divergência-aprovada-pelo-dono)),
e nunca uma edição do golden à mão.

Nada aqui altera o legado: os alvos só **chamam** as funções do PHP, carregando
os próprios arquivos do legado (`require` do arquivo, autoloader do módulo,
`Core\Perms`) — nenhuma função é copiada para cá.

## Como rodar

```sh
# gerar (grava golden/<alvo>.json; recria o banco unificar_carac do zero)
php tests/caracterizacao/gerar.php
php tests/caracterizacao/gerar.php --alvo=perms,vacina

# verificar (CI): regenera num diretório temporário e compara com o versionado
php tests/caracterizacao/verificar.php            # sai 0 = idêntico; 1 = divergiu
php tests/caracterizacao/verificar.php --alvo=formula --manter --max-linhas=50
```

Opções do `gerar.php`: `--alvo=a,b` (nomes dos arquivos de `alvos/`, sem
`.php`), `--saida=DIR`, `--banco=NOME` (padrão `unificar_carac` ou a variável
`CARAC_BANCO`), `--sem-recriar` (não recria o banco antes — só para ensaio; o
golden oficial sai sempre de banco recém-criado). O `verificar.php` aceita
`--banco=NOME` também: duas verificações em paralelo precisam de bancos
diferentes.

Requisitos (os mesmos na máquina de quem desenvolve e na CI):

- PHP CLI com `pdo_mysql`, `mbstring` e `tokenizer`, **na versão maior.menor
  registrada no campo `php` dos goldens** (ver [Versão do PHP](#versão-do-php));
- MariaDB/MySQL acessível. Sem `DB_HOST`, o PDO usa o socket local (root sem
  senha no MariaDB de desenvolvimento); senão, `DB_HOST`/`DB_PORT`/`DB_USER`/
  `DB_PASS`, as mesmas variáveis do `scripts/banco-local.php`;
- libfaketime (`apt install faketime`); se o `.so` estiver fora dos lugares
  de sempre, aponte com `CARAC_LIBFAKETIME=/caminho/libfaketime.so.1`.

O banco de trabalho é recriado a cada execução com
`scripts/banco-local.php unificar_carac --recriar` (schema + módulos + admin
semeado), e cada subprocesso recebe `UNIFICAR_DB_NAME=unificar_carac`. Leva
cerca de 18 s para gerar tudo e 20 s para verificar (o `perms` sozinho leva
uns 14 s: são 695 casos com escrita no banco, nas seis datas).

## Como funciona (e por que assim)

- **Um subprocesso por (alvo, data de referência).** O `config.php` da
  manutenção declara funções globais e constantes, o `Perms` guarda cache
  estático e o relógio da libfaketime é fixado na partida do processo. Rodar
  dois alvos no mesmo processo faria um contaminar o outro, e o golden
  registraria a contaminação como comportamento. (`lib/executar_alvo.php`)
- **Relógio congelado** em seis datas de referência (horário de Brasília):

  | data | por quê |
  |---|---|
  | 2027-01-31 10:00 | fim de mês de 31 dias (o "+1 mês" estoura para março) |
  | 2027-02-28 10:00 | último dia de fevereiro em ano comum |
  | 2027-04-30 10:00 | fim de mês de 30 dias |
  | 2027-12-31 23:30 | véspera da virada; em UTC já é 01/01 — denuncia conta no fuso errado |
  | 2028-01-01 00:30 | logo depois da virada |
  | 2028-02-29 10:00 | dia bissexto |

  No PHP, a libfaketime (`LD_PRELOAD`, epoch fixo em segundos, relógio parado)
  congela `time()`, `date()`, `strtotime('today')`, `new DateTime()`. No banco,
  `SET timestamp` na conexão congela `NOW()`/`CURDATE()`. O executor confere as
  duas coisas **antes** de rodar e de novo **depois** do último caso, e
  descarta o resultado se o relógio andou no meio.
- **Ambiente do filho limpo.** O gerador tira do ambiente herdado toda
  variável com `FAKE` no nome (`FAKETIME_SHARED`, `FAKETIME_STOP_AFTER_*`,
  `DONT_FAKE_MONOTONIC`...) e a libfaketime de um `LD_PRELOAD` de fora.
  Motivo, reproduzido na revisão: com `FAKETIME_STOP_AFTER_NUMCALLS=2000`
  herdado do shell, o relógio do filho voltava à data real no meio do alvo
  `vacina` — os primeiros casos saíam na data congelada e os últimos na data
  de hoje, sem erro nenhum. Hoje a variável não chega ao filho, e, se o
  relógio andar por qualquer outro motivo, a conferência do fim acusa.
- **Banco em transação desfeita no fim**: as fixtures de uma data não vazam
  para a próxima, e a ordem dos alvos não importa.
- **Configuração própria** (`config.carac.php`, apontada por `UNIFICAR_CONFIG`):
  fuso `America/Sao_Paulo`, debug desligado. O `config/config.php` da máquina
  não entra — cada um tem o seu, e o golden não pode depender dele.
- **Junção das datas**: um caso cujo resultado é igual nas seis datas vira UM
  caso, sem `hoje`. Um caso que muda com a data vira um caso por data, com
  `hoje` e o sufixo `@AAAA-MM-DD` no id. O próprio golden mostra, assim, quais
  regras dependem do relógio — e prova que as outras não dependem.
- **Determinístico**: chaves de objeto em ordem crescente (strcmp), JSON
  indentado com 2 espaços (um nó que cabe na largura vai numa linha só, para o
  diff apontar o caso que mudou), floats com `serialize_precision=-1` (a menor
  representação que volta ao mesmo double — a mesma do `Number.prototype.toString`
  do JavaScript).

Conferências de determinismo feitas na revisão, todas com `verificar.php`
saindo 0 contra o mesmo golden: duas execuções seguidas; o processo pai com a
data real deslocada (`faketime -f '-200d'` e `faketime -f '+425d'`); `TZ=UTC`,
`TZ=America/Manaus`, `TZ=Asia/Tokyo` e `TZ=Pacific/Kiritimati` (UTC+14) com
`LC_ALL=C.UTF-8`; e com `FAKETIME_STOP_AFTER_NUMCALLS=50 DONT_FAKE_MONOTONIC=1`
exportados no shell.

Uma dependência que sobra, e é do mundo, não do harness: as datas de
referência são futuras, e o deslocamento de `America/Sao_Paulo` nelas vem do
tzdata da máquina (o PHP do Ubuntu usa o do sistema). Se o Brasil voltar a ter
horário de verão e o tzdata for atualizado, `datas_referencia` passa a sair
com `-02:00` em dezembro–fevereiro e o verificador acusa no cabeçalho. Aí não é
regressão do legado: é regra de fuso nova, que muda a produção também —
regenere e explique no PR.

## O que cada golden cobre

| golden | casos (com `hoje`) | o quê |
|---|---|---|
| `vacina.json` | 2.576 (1.878) | `Vaccine::evaluate` com as 14 vacinas **do seed real** (`sql/modules/rh.sql`, lido do banco: o INSERT da migração 021 e os UPDATE da 022 — calendário por dose da hepatite B e do HPV e anti-HBs obrigatório) × ~50 cenários: sem registro, dispensa, sorologia reagente/não reagente (e antes/depois da última dose, depois de dose extra), doses parciais, esquema completo, dose extra, fora de ordem, registros não verificados, validade informada e calculada nas bordas da janela de alerta (60/180 dias), doses antes do intervalo mínimo, data 0000-00-00, esquema anterior completo sem datas, dois esquemas com sorologia não reagente, vacina inativada, `applies_to_all`. Mais 30 **regras e registros degenerados** (`evaluate/degenerada/*`) para os ramos que o seed não alcança (inclusive calendário por dose fora do formato e sorologia obrigatória sem sorologia associada ou com reforço). `Vaccine::computeDates` (reforço de 1 a 120 meses e próxima dose de 30 a 180 dias × datas difíceis, cada vacina do seed dose 0..n+1, regras degeneradas). `Vaccine::addDays`. **Regenerado em 08/12/2026** com as correções de vacinação aprovadas, e de novo na revisão final do mesmo dia só para receber 3 casos novos (ver "Vacinação" em [Comportamentos que parecem bug](#comportamentos-que-parecem-bug-registrados-não-corrigidos)). |
| `enf_alerta.json` | 17.514 (0) | `enf_alerta` **exaustivo**: produto cartesiano dos 8 campos que a função lê, nos valores que o banco aceita, com NULL — 3×3×3×3×4×3×3×6 = **17.496 combinações** —, mais 14 casos fora do domínio do banco (texto `'1'`, `2`, `true`, maiúsculas, `'0000-00-00'`) e 4 de chaves ausentes. Distribuição das combinações: 15.274 vermelho, 1.608 amarelo, 560 verde, 54 vazio. |
| `enfermagem.json` | 387 (306) | `enf_add_dias`, `enf_status`, `enf_derivar` (em memória e sobre a fixture), `enf_contar` (sobre a fixture e, em `enf_contar/memoria/*`, com linhas em memória para os contadores que a fixture não alcança) e `enf_indicadores` (13 meses — de 2026-11 a 2028-02, mais os inválidos 2027-00 e 2027-13 e um sem cirurgias — × as datas em que o resultado muda) sobre a fixture `enf_base` (cirurgias e tentativas fictícias gravadas no banco). |
| `formula.json` | 197 (0) | `formula_evaluate`: literais (vírgula e ponto decimal, notação científica, hex, muito grande), precedência e associatividade, parênteses, unários, funções (`abs`, `min`, `max`, `round`, `sqrt`, com e sem parênteses), variáveis (ausentes, de tipos variados, maiúsculas), divisão por zero, entradas inválidas e maliciosas (`;`, aspas, `$`, byte nulo, unicode). Mais `formula_validate` e `formula_extract_variables`. |
| `manutencao.json` | 1.040 (468) | `calcNextDate`: as 7 frequências do ENUM + 6 fora do mapa × 50 datas (fins de mês, bissextos, horário de verão antigo, com hora/fuso, formatos aceitos e recusados pelo `DateTime`, datas relativas). Só as datas vazias/relativas dependem de `hoje`. |
| `planejamento.json` | 27 (0) | `plan_recalc_progress` com planos gravados no banco: pesos por prioridade, concluído = 100, cancelado não conta, árvores (objetivo → meta → ação → tarefa), ação dentro de ação (inclusive concluída), ação sob objetivo cancelado, pai em outro plano, arredondamento (meio exato, dízimas, bordas de ponto flutuante), `progress` > 100, plano inexistente. A saída traz o retorno e o que ficou gravado no plano e em cada item. |
| `perms.json` | 695 (0) | `Core\Perms`: catálogo (`allKeys`, `catalog` com rótulos) e curingas (`expand`, 22 padrões); **matriz módulo × preset** — os **29 presets** dos 8 `module.php`, cada um aplicado como a tela de grupos aplica (`expand` → `setGroupGrants`) e como o `migrate_role_grants.php` aplica (`expand` → `setUserGrants`), com o efetivo nos 8 módulos (58 casos); **chave a chave** — cada uma das **248 chaves** sozinha por concessão de grupo, concessão individual e negação individual (248 casos); `effective` de 21 usuários-cenário × 11 slugs (grupos, concessão individual, **negação individual sobre grupo**, `allowed=0` de grupo, administrador global ativo e inativo, módulo `todos`, chaves fora do catálogo, slug em outra caixa); sequências no mesmo request; administrador lido da sessão; `usersWith`, `can`, `hasAny`, `inheritedFor`, `grantsOf`, `groupIdsOf`, `isGlobalAdmin`, `setUserGrants`, `setGroupGrants`. |

Total: 22.433 casos.

### Sobre o `calcNextDate` e o `config.php` da manutenção

`modules/manutencao/config.php` declara funções globais (`redirect`, `url`,
`paginate`...) e puxa as bibliotecas do módulo. Ele é incluído **inteiro**,
num subprocesso só dele, que é o que o legado faz; se a inclusão falhar, a
função é **extraída do arquivo em tempo de execução** com o tokenizer
(`lib/extrair_funcao.php`, `token_get_all`) — nunca copiada à mão, que
deixaria de acompanhar o legado na primeira edição. O modo usado vai para
`meta.carregamento`. `CARAC_MANUTENCAO_MODO=tokenizer` força a extração;
conferido que os dois modos dão o mesmo golden (só `meta.carregamento` muda).

## Cobertura de ramos

Conferida na revisão lendo cada função: todo `if`/`elseif`/`match`/`switch`/
retorno antecipado/exceção tem pelo menos um caso que passa por ele. Os ids
abaixo são prefixos (o `@data` fica de fora).

- **`enf_alerta`** — exaustivo de verdade: a função só lê os 8 campos do
  produto, e `contato_data` só por `empty()`, então NULL / `''` / data cobrem
  todas as classes. Ramos: sem questionário → `''`; sinal forte (pus, ferida,
  reinternação/reoperação) → vermelho; 2+ leves → vermelho; 1 leve →
  amarelo; nenhum → verde. Coerções em `fora_do_dominio/*` e `chaves_ausentes/*`.
- **`calcNextDate`** — frequência no mapa (as 7) e fora dele (`(vazia)`,
  `on_demand`, `MONTHLY`, `mensal`, `yearly`, `espaco_antes`); `new DateTime`
  que lança (`barra_dia_mes`, `texto`, `mes_13`, `dia_32`); data relativa
  (`(vazia)`, `now`, `today`, `tomorrow`...), a única que depende de `hoje`.
- **`Vaccine::evaluate`** — filtro de registros: não verificado
  (`so_dose_nao_verificada`, `*_nao_verificada`), `verified` como texto,
  sem a chave (`registros_sem_campo_verified`), `kind` desconhecido
  (`degenerada/kind_desconhecido`); dispensa → `nao_aplica`; sorologia
  reagente → `em_dia`; não reagente sem dose / depois / no mesmo dia da última
  dose → `incompleta` com `next_due` (com e sem data; `next_dose_days` 0 ou
  NULL vira 30: `degenerada/proxima_dose_*_sorologia_nao_reagente`); não
  reagente antes da última dose (`sorologia_nao_reagente_antes_da_ultima_dose`)
  ou sem data com doses (`degenerada/sorologia_nao_reagente_sem_data_com_doses`)
  segue adiante; sem doses → `pendente`/`nao_aplica` (`applies_to_all`,
  `inativa_sem_registros`, `como_se_valesse_para_todos_sem_registros`,
  `degenerada/applies_to_all_texto*`); incompleta sem reforço
  (`faltando_uma_dose`, `uma_dose_numero_nulo`, `uma_dose_numero_zero`) e com
  reforço (`dt_dtpa/faltando_uma_dose`); reforço negativo, que pula os dois
  "incompleta" (`degenerada/reforco_negativo_*`); validade informada, vazia,
  calculada e sem data (`validade_informada_*`, `validade_vazia_como_texto`,
  `ultima_dose_ha_*`, `ultima_dose_sem_data`); janela de 60 e de 180 dias;
  `vencida`/`vencendo`/`em_dia` nas bordas. Depois das correções de
  vacinação (golden regenerado em 08/12/2026): sorologia ignorada na vacina
  sem sorologia associada (`influenza/sorologia_*`,
  `degenerada/sorologia_reagente_sem_sorologia_associada`); calendário por
  dose (`hepatite_b/faltando_uma_dose`, `hpv/faltando_uma_dose`, fora do
  formato ou mais curto que o esquema: `degenerada/calendario_por_dose_*`);
  próxima dose pela contagem com a nota (`uma_dose_digitada_como_ultima_do_esquema`);
  dose antes do intervalo mínimo (`doses_de_10_em_10_dias`,
  `hpv/esquema_completo_ha_10_dias`, dose sem data e reforço além do esquema:
  `degenerada/calendario_por_dose_com_dose_sem_data`,
  `degenerada/intervalo_minimo_reforco_alem_do_esquema`); sorologia
  obrigatória pendente (`hepatite_b/esquema_completo_ha_10_dias`,
  `degenerada/sorologia_obrigatoria_*` — sem sorologia associada ou com
  reforço ela não vale); 2º esquema (`sorologia_nao_reagente_apos_esquema_e_dose_extra`,
  `sorologia_nao_reagente_apos_dose_extra`); não respondedor
  (`hepatite_b/dois_esquemas_e_duas_sorologias_nao_reagentes`); esquema
  anterior completo (`esquema_anterior_*`, com e sem reforço); data
  0000-00-00 (`ultima_dose_em_0000_00_00`, `degenerada/sorologia_nao_reagente_data_zero`).
- **`Vaccine::computeDates` / `addDays`** — data inválida (no `computeDates`,
  tudo que não é AAAA-MM-DD de calendário → `[null, null]`; o `addDays` ficou
  como era); dose intermediária com e sem `next_dose_days`; dose final com e
  sem reforço (meses de calendário presos ao fim do mês); regras degeneradas.
- **Enfermagem** — `enf_add_dias` (válida/inválida); `enf_status` (contato,
  sucesso d30 inclusive como texto, ≥3 falhas, 1–2 falhas, fase ausente = d30,
  d60/d90 ignoradas, `ligar`/`aguardando` na borda dos 30 dias);
  `enf_derivar` (tentativas passadas e nulas → consulta ao banco; retornos
  60/90 `realizado`/`vencido`/`aguardando`/`na` nas bordas 59–61 e 89–91);
  `enf_contar` (todos os contadores — reinternação, `c90_sinais`, sinais sem
  data de contato, classificação fora da lista e prótese `aguardando` em
  `enf_contar/memoria/*`); `enf_indicadores` (mês com e sem cirurgias, 0 e 13).
- **Fórmula** — tokenizador (espaço, número, função, variável presente e
  ausente, operador, caractere inválido); shunting-yard (vírgula com e sem `(`
  na pilha, unário `-`/`+`, desempilhamento por precedência maior e igual com
  associatividade à esquerda, **função no topo tirada por um operador**:
  `funcao/sem_parenteses_com_operador`, `funcao/sem_parenteses_negativo`,
  parênteses desbalanceados dos dois lados, função depois de `)`); avaliador
  (pilha curta, divisão por zero, aridade, as 5 funções, sobra na pilha).
- **`plan_recalc_progress`** — cancelado, concluído, folha, contêiner com e
  sem filhos válidos; pool de ações × itens de primeiro nível; ação sob
  objetivo cancelado; ação dentro de ação concluída; o laço que "garante" os
  contêineres fora do pool; limite 0..100 só no plano; regravação só quando
  muda (`conteiner_ja_correto`). Dois ramos são **inalcançáveis** e por isso
  não têm caso: o peso padrão `?? 2` (prioridade é ENUM NOT NULL) e o filtro de
  status do laço final (contêiner concluído/cancelado nunca entra em `$eff`).
- **`Core\Perms`** — `effective` (cache, admin do banco e da sessão, módulo
  `todos` com negação, `loadAllFor` com e sem grupos, `allowed` 1/0/2,
  usuário inexistente); `loadAllFor` uma vez por request (`sequencia/*`);
  `can`; `hasAny`; `usersWith` (admins ativos, diretos, grupos, filtro final);
  `grantsOf`; `setGroupGrants` (descarta inválidas e repetidas);
  `setUserGrants` (linha de base do `todos`, herança de grupo, os quatro
  cruzamentos quer × herda); `inheritedFor`; `groupIdsOf`; `isGlobalAdmin`
  (sessão × banco × inexistente); `catalog`/`allKeys`/`expand`. **Chaves**:
  248 nos 8 `module.php` (chat 19, documentos 33, enfermagem 6, intranet 12,
  manutencao 52, meu 15, planejamento 20, rh 91 — contadas em
  `meta.chaves_por_modulo`); todas aparecem em algum dos 29 presets (cada
  módulo tem um preset de administrador com `*`; `meta.chaves_fora_de_qualquer_preset`
  é vazio) e cada uma tem o seu caso `chave/<módulo>/<chave>`. Fica de fora
  `Perms::require`, que encerra o processo com 403 (teste de ponta a ponta).

## Formato do golden (o que o porte consome)

```jsonc
{
  "alvo": "vacina",
  "descricao": "...",
  "formato": 1,
  "php": "8.3",            // versão maior.menor do PHP que gerou
  "datas_referencia": ["2027-01-31T10:00:00-03:00", ...],
  "resumo": {"casos": 2291, "casos_com_hoje": 1680},
  "meta": { ... },        // opcional: constantes, domínios, catálogo
  "fixtures": { ... },    // opcional: linhas gravadas no banco antes dos casos
  "casos": [
    {"id": "evaluate/hepatite_b/sem_registros", "entrada": {...}, "saida": {...}},
    {"id": "evaluate/influenza/ultima_dose_ha_12_meses@2027-01-31",
     "hoje": "2027-01-31T10:00:00-03:00", "entrada": {...}, "saida": {...}}
  ]
}
```

- `id` é único no arquivo; os casos estão em ordem crescente de id (strcmp).
  O prefixo antes da primeira `/` é a função.
- `hoje` (opcional): o instante em que o relógio estava congelado, com o
  deslocamento de Brasília. Caso sem `hoje` dá o mesmo resultado nas seis
  datas — o porte roda em **qualquer uma delas** (nunca com o relógio real:
  "mesmo resultado nas seis datas" não quer dizer "em qualquer data").
- `entrada`: os argumentos, já em JSON — é exatamente o que foi passado à
  função. Nos alvos com banco, a entrada diz quais linhas da `fixtures` (ou do
  próprio caso, no planejamento e na matriz de permissões) estão gravadas.
- `saida` é sempre um objeto com **uma** destas chaves:
  - `retorno`: o valor devolvido;
  - `excecao`: `{"classe", "mensagem"}` — a exceção lançada (caminhos da
    máquina viram `<raiz>`);

  e, quando houve, `avisos` (warnings/notices emitidos pelo PHP, sem
  depreciações), `saida_padrao` (o que a função imprimiu; hoje nenhum caso
  imprime) e `estado_depois` (o que ficou gravado no banco: `perms` e
  `planejamento`).
- Valores que o JSON não representa: `{"$nao_finito": "NAN"|"INF"|"-INF"}`
  (só na fórmula) e `{"$bytes_base64": "..."}` (texto que não é UTF-8 válido).
- No `vacina.json`, quando o `evaluate` devolve o próprio catálogo/registros
  idênticos à entrada, eles aparecem como `"=entrada.vacina"` e
  `"=entrada.registros"` (o gerador confere a identidade estrita; se diferirem,
  o valor real vai para o golden).
- Conjuntos sem ordem no contrato (o efetivo de permissões, `inheritedFor`,
  os ids do `usersWith` e do `groupIdsOf`, que não têm ORDER BY) vão como
  listas em ordem crescente — strcmp para texto (ordem de bytes, **não**
  `localeCompare`), numérica para ids. Listas que têm ordem (o `expand`, os
  registros, o catálogo) ficam na ordem em que o PHP devolveu.

### Como o porte em TypeScript compara

1. Para cada caso: grave as `fixtures` (e o que o caso pedir), congele o
   relógio em `hoje` (ou numa das datas de referência, se não houver), chame a
   função portada com a `entrada`, troque `NaN`/`Infinity` do resultado pelo
   marcador `$nao_finito`, desfaça os marcadores `=entrada.*` do golden e
   compare depois de aplicar `excecoes.json`.
2. **Igualdade**: objetos sem ordem de chaves; listas com ordem; números por
   valor (`25` ≡ `25.0`, `-0` ≡ `0`). **`[]` vazio ≡ `{}` vazio**: o PHP tem um
   tipo só para lista e mapa, e o mapa vazio sai como `[]` (ex.: `grantsOf` de
   quem não tem concessão, `itens_progress` de plano vazio, a entrada de
   `chaves_ausentes/vazio`).
3. **Inteiro × float**: no golden, `25.0` é float do PHP e `25` é inteiro
   (`JSON_PRESERVE_ZERO_FRACTION`). O `JSON.parse` comum perde essa marca; no
   Node 22 o terceiro argumento do reviver traz o texto original
   (`(chave, valor, { source }) => ...`), para quem precisar conferir o tipo
   — por exemplo, se a API nova tiver de devolver `25.0` onde o PHP devolvia.
4. **`excecao`**: o TypeScript não terá as classes do PHP. Classes que aparecem
   hoje e como comparar:

   | classe | onde | comparar |
   |---|---|---|
   | `InvalidArgumentException` | fórmula (79 casos no golden; 93 com as saídas de `excecoes.json`) | classe equivalente **e** mensagem — ela chega à tela |
   | `DateMalformedStringException` | `calcNextDate` (52 casos) | só "recusou a entrada" (a mensagem é do PHP e muda entre versões) |
   | `TypeError` | `enf_indicadores` com mês 13 | só "recusou a entrada" |
5. **`avisos`**: o porte não emite warnings; ignore-os na comparação. Eles estão
   no golden para mostrar onde o legado recebeu algo que não esperava.
6. **`round()`** do PHP **não** é `Math.round` (meio para longe do zero:
   `round(-2.5) = -3`; e o pré-arredondamento do PHP 8.3 leva
   40.49999999999999 a 41) — o porte precisa de uma função de arredondamento
   compatível, e os casos `formula/evaluate/funcao/round_*` e
   `planejamento/.../borda_flutuante_*` existem para provar isso.

Um comparador mínimo (conferido com Node 22 contra os três maiores goldens):

```ts
/** Igualdade do golden: [] ≡ {} vazios, número por valor, objeto sem ordem de chaves, lista com ordem. */
export function igual(a: unknown, b: unknown): boolean {
  const vazio = (x: unknown) => x !== null && typeof x === 'object' && Object.keys(x as object).length === 0;
  if (vazio(a) && vazio(b)) return true;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => igual(x, b[i]));
  }
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length
      && ka.every((k) => Object.hasOwn(b, k) && igual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return a === b;
}

/** Desfaz os marcadores do vacina.json e tira os avisos antes de comparar. */
export function saidaComparavel(caso: { entrada: Record<string, unknown>; saida: Record<string, unknown> }) {
  const { avisos: _ignorado, ...saida } = caso.saida;
  const r = saida.retorno as Record<string, unknown> | undefined;
  if (r && typeof r === 'object' && !Array.isArray(r)) {
    saida.retorno = {
      ...r,
      ...(r.vaccine === '=entrada.vacina' ? { vaccine: caso.entrada.vacina } : {}),
      ...(r.records === '=entrada.registros' ? { records: caso.entrada.registros } : {}),
    };
  }
  return saida;
}
```

## Divergência aprovada pelo dono

O golden **nunca** é editado à mão. O verificador acusa até diferença só de
bytes ("o golden não foi gravado pelo gerar.php").

Quando o dono aprova uma mudança de comportamento (um bug corrigido no porte,
no legado ou nos dois), registre o caso em `excecoes.json`:

```json
{
  "alvo": "manutencao",
  "id": "calcNextDate/monthly/2027-01-31",
  "tipo": "bug_corrigido",
  "motivo": "31/01 + 1 mês deve cair em 28/02, não em 03/03",
  "aprovado_por": "nome de quem aprovou",
  "aprovado_em": "2027-01-15",
  "referencia": "chamado ou PR",
  "saida_esperada": {"retorno": "2027-02-28"}
}
```

- `tipo`: `bug_corrigido` ou `mudanca_de_regra`; `aprovado_em` no formato
  AAAA-MM-DD. Sem `motivo`, `aprovado_por` e `aprovado_em`, com outro `tipo`,
  com data inválida ou com o mesmo caso duas vezes, o verificador recusa o
  arquivo e sai com erro.
- Para aquele id, a saída aceita passa a ser a do golden **ou** a
  `saida_esperada` — qualquer terceira saída continua sendo divergência.
  Assim, enquanto o legado ainda roda o comportamento antigo, o
  `verificar.php` segue passando, e o comparador do porte cobra a saída nova.
- A `saida_esperada` é comparada sem ordem de chaves, mas **com tipo**: escreva
  os números como o golden escreve (`62` inteiro, `62.0` float).
- Sem `saida_esperada`, a exceção só documenta (o verificador continua
  exigindo o golden); o comparador do porte deve então tratar o caso como
  "não comparar" e listá-lo no relatório.
- Exceção cujo id sumiu do golden é acusada como "exceção órfã".

Quando **regenerar** o golden (`gerar.php` e versionar o resultado no mesmo
PR): só quando muda o **teste** — alvo novo, caso novo, fixture nova — ou a
versão do PHP de referência. Nunca para "fazer passar" uma mudança do legado:
essa é exatamente a mudança que o golden existe para pegar. Se a mudança no
legado foi intencional e aprovada, ela vai para `excecoes.json`.

**A exceção só cobre um caso com o mesmo id, a mesma entrada e o mesmo
`hoje`** (item [D12](../../docs/analise-comportamentos-legado.md#verificar-nao-aprova-troca-de-id)).
Uma correção no legado que faça um caso deixar de depender do relógio (ou
passar a depender) troca o id do caso (o sufixo `@AAAA-MM-DD`), e o
`verificar.php` acusa "sumiu" e "novo" — que nenhuma entrada de
`excecoes.json` aprova. Por isso:

1. escreva a correção de modo a **preservar a dependência de `hoje`** dos
   casos existentes. Exemplo: a correção do estouro de mês do `calcNextDate`
   (D1) só muda a conta para datas `AAAA-MM-DD` de calendário e deixa as
   entradas vazias/relativas como estavam, e os 86 casos que mudam entram em
   `excecoes.json`;
2. quando não der (a correção muda a própria entrada do teste ou o id do
   caso), o dono aprova a **regeneração daquele alvo no mesmo PR**, e o PR
   registra o motivo e o resumo do golden antigo × novo (quantos casos
   mudaram, sumiram e apareceram, e por quê).

## Versão do PHP

Cada golden registra no campo `php` a versão maior.menor que o gerou. Rodar o
`verificar.php` em outra versão acusa `~ cabeçalho php: golden="8.3"
agora="8.4"` — de propósito: um golden do 8.3 não pode passar calado por
referência do 8.4. Ao trocar de versão:

1. rode `verificar.php --manter` na versão nova e leia as divergências de
   **caso** (as de cabeçalho `php` são esperadas);
2. se só o cabeçalho mudou, regenere e versione. Nesse caso o resumo do
   `verificar.php` diz "DIVERGIU SÓ NA VERSÃO DO PHP: nenhum caso mudou" (e
   não "é regressão"), mas o código de saída continua 1, pela regra acima;
3. se algum caso mudou, é mudança de comportamento do PHP: registre no PR
   quais casos e por quê, regenere na versão de produção e versione junto.

Estado em 10/12/2026: com as correções de
[docs/correcoes-php84.md](../../docs/correcoes-php84.md), o PHP 8.4.28 dá a
mesma saída que o 8.3 em todos os casos dos 7 alvos (só o cabeçalho `php`
difere). Os goldens continuam os do 8.3; regenerá-los no 8.4 é a decisão
DP-38 das [notas da versão](../../docs/notas-da-versao.md#61-php-84-a-versão-da-produção).

## Comportamentos que parecem bug (registrados, não corrigidos)

Análise de cada item (alcance em produção, severidade, recomendação e correção proposta): [docs/analise-comportamentos-legado.md](../../docs/analise-comportamentos-legado.md).

> **Corrigidos no PHP em 07 e 08/12/2026** (decisão do dono de 07/12/2026:
> "Corrija todos os erros de php."): todos os itens que a análise mandava
> corrigir no PHP. O resumo para o dono — item a item, o que mudou, a
> migração, as configurações, o que fazer na produção e o que ficou de
> fora — está em [docs/correcoes-legado.md](../../docs/correcoes-legado.md).
> Abaixo, cada item corrigido está riscado ou marcado **(corrigido, …)**, e o
> que continua igual no PHP está marcado **Mantido** ou **Só documentado**
> (o título da seção ficou o mesmo porque outros documentos apontam para
> ele). O golden não foi editado: as saídas novas estão em `excecoes.json`
> (346 casos em 7 alvos: 328 de 07/12/2026 e 18 de 10/12/2026, da soma de
> dias negativos do
> [PHP 8.4](../../docs/correcoes-php84.md#1-somar-dias-negativos)), e só o de
> `vacina` foi regenerado (ver "Vacinação").
>
> **Regra para corrigir um destes comportamentos (decisão 37 da análise,
> item [D12](../../docs/analise-comportamentos-legado.md#verificar-nao-aprova-troca-de-id)):**
> a correção deve **preservar a dependência de `hoje`** de cada caso — um
> caso que dependia do relógio continua dependendo, e um que não dependia
> continua não dependendo —, porque só assim o id, a entrada e o `hoje`
> ficam iguais e a saída nova cabe em `excecoes.json`. Quando não der (a
> correção muda a entrada do teste ou o id do caso), a regeneração daquele
> alvo é aprovada pelo dono **no mesmo PR**, com o motivo e o resumo do
> golden antigo × novo (quantos casos mudaram, sumiram e apareceram). Ver
> [Divergência aprovada pelo dono](#divergência-aprovada-pelo-dono).

O golden registra o que o legado faz. Estes pontos merecem decisão do dono
antes ou durante o porte — cada um tem casos no golden que o porte vai
reproduzir até alguém aprovar a mudança.

**Datas**

> **Manutenção: corrigido no PHP em 07/12/2026** (aprovação do dono, decisões
> 7, 19 e 21; passos de produção em
> [docs/correcoes-datas-producao.md](../../docs/correcoes-datas-producao.md)):
> o estouro de mês do `calcNextDate` (D1) muda **86 casos** de `manutencao`,
> todos com o mesmo id, a mesma entrada e o mesmo `hoje`, e todos para o
> último dia do mês de destino (a conta do `DATE_ADD` do MariaDB) —
> registrados em `excecoes.json` com a saída nova; o golden não foi
> regenerado. As entradas fora de `AAAA-MM-DD` (vazia, relativa, dd/mm, com
> hora, `2027-02-30`, `0000-00-00`) seguem a conta antiga **no PHP** e não
> mudaram (D3, D4 e D5: o porte as recusa). O "Executar" do plano (D9) e as
> datas digitadas do RH e da manutenção (D10, D11: calendário real, ano com 4
> dígitos — RH a partir de 1900, manutenção de 1900 a 2100 — e `min`/`max` nos
> campos) são de tela e não mudam caso nenhum. O porte segue as saídas de
> `excecoes.json` nesses ids. A validade de vacina (D2, D6) é da área de
> vacinação.

- **Estouro de mês** no `strtotime("+N months")`/`DateTime::modify`:
  31/01 + 1 mês = **03/03** (02/03 em ano bissexto); 30/01 + 1 mês = 02/03;
  31/08 + 6 meses = 02/03; 30/11 + 3 meses = 01/03; 29/02/2028 + 12 meses =
  01/03/2029. Afetava ~~a validade de vacina~~ **(corrigido na vacinação,
  D2: `computeDates/reforco_*` e `evaluate/*/ultima_dose_em_29_02_*` ficam no
  último dia do mês — 29/02/2028 + 12 meses = 28/02/2029; os casos
  `ultima_dose_em_31_01_2027` não eram afetados)** e ~~a próxima manutenção~~
  **(corrigido na manutenção, D1)**: `calcNextDate/monthly/2027-01-31` passa
  a 2027-02-28, `quarterly/2027-11-30` a 2028-02-29, `annual/2028-02-29` a
  2029-02-28; depois de fevereiro, um plano "fim de mês" fica no dia 28.
- `calcNextDate` com data **vazia** parte de hoje (`calcNextDate/*/(vazia)@...`);
  com `01/02/2027` lê no formato americano (2 de janeiro); com `31/01/2027`
  lança `DateMalformedStringException`; `2027-02-30` é aceito (vira 02/03 antes
  da soma: mensal = 02/04).
- ~~Data `0000-00-00` é aceita pelo `computeDates`~~ **(corrigido na
  vacinação, D6)**: o `strtotime` devolvia um timestamp negativo, que é
  "verdadeiro" (reforço de 1 mês = `-0001-12-30`, de 12 meses = `0000-11-30`).
  Agora `0000-00-00`, `2027-02-30` e data com hora dão `[null, null]`
  (`computeDates/*/0000-00-00`), e o `evaluate` mostra a vacina com reforço
  como "vencida" com a nota "Data da última dose inválida: corrija o
  registro." (`ultima_dose_em_0000_00_00`).
- `enf_add_dias`/`Vaccine::addDays` com data inválida devolvem a própria
  entrada / `null`, sem avisar. **Mantido no PHP** (D7 e D8 são "corrigir só
  no TS"): os chamadores do motor de vacina passam a usar uma conta própria
  que devolve `null` para data inválida.

**Vacinação**

> **Corrigidos no PHP em 07/12/2026** (aprovação do dono, decisões 8 a 11,
> 19 e 22 a 26; passos de produção em
> [docs/correcoes-vacinacao-producao.md](../../docs/correcoes-vacinacao-producao.md)):
> V1, V2, V7, V8, V9, V10, V13, V14, D2 e D6. **O golden de `vacina` foi
> regenerado em 08/12/2026, com a aprovação do dono nesta rodada**, porque
> `excecoes.json` não cobre o que mudou (item D12): o alvo passou a ler as
> colunas novas do catálogo (`dose_schedule_days`, `dose_min_gap_days`,
> `dose_min_from_first_days`, `serology`, `serology_required`, da migração
> 022), o que muda a **entrada** de 1.994 casos, e 4 ids passaram a depender
> de "hoje". Resumo do golden antigo (2.291 casos, 1.680 com `hoje`) × novo
> (2.573, 1.878):
>
> - dos 2.287 ids que continuam, **437 mudaram a saída** (dos outros 1.850,
>   1.610 só ganharam as colunas novas na linha do catálogo e 240 são
>   idênticos): 53 de `computeDates` (D2: 23 por
>   estouro de mês, todos para o último dia do mês; D6: 30 de data inválida
>   — `0000-00-00`, `2027-02-30` e com hora — que passam a `[null, null]`) e
>   384 de `evaluate`: hepatite B com esquema completo sem anti-HBs passa a
>   `incompleta` com `serology_due` (V7: 70 casos), a 3ª dose de hepatite B e
>   de HPV pelo calendário (V1: `faltando_uma_dose@2027-01-31` passa de
>   2027-02-10 a 2027-05-11 e de 2027-03-12 a 2027-05-11), dose digitada como
>   a última com `next_due` e a nota (V2: 54 casos, 9 vacinas × 6 datas), a
>   3ª dose de HPV dos esquemas espaçados de 60 dias não conta (V10: esquema
>   0-60-120 dias fica `incompleta 2/3`), sorologia em vacina sem sorologia
>   associada deixa de contar (V8: `influenza/sorologia_reagente` passa de
>   `em_dia` a `pendente`, `dt_dtpa/sorologia_nao_reagente_apos_esquema` de
>   `incompleta` a `em_dia`) e as validades de 29/02 (D2). Nenhum `addDays`
>   mudou (D7/D8 ficam para o porte);
> - **4 ids sumiram e viraram 24** (um por data): `evaluate/{influenza,covid19}/sorologia_nao_reagente_apos_esquema`
>   e `.../sorologia_nao_reagente_mesmo_dia_da_ultima_dose` — sem a sorologia
>   (V8), o status passa a ser o da validade, que depende de "hoje";
> - **262 casos novos** de cenários acrescentados ao alvo para os ramos novos
>   (`doses_de_10_em_10_dias`, `esquema_anterior_*`, `dois_esquemas_e_duas_sorologias_nao_reagentes`,
>   `sorologia_nao_reagente_apos_*dose_extra`, `ultima_dose_em_0000_00_00` e
>   10 regras degeneradas).
>
> A lista caso a caso sai da comparação do golden anterior (no histórico do
> git) com o novo. O porte segue o golden novo.
>
> **Ajuste de 08/12/2026 (integração), sem regenerar:** a repetição de uma
> dose inválida passa a contar o intervalo mínimo desde a dose inválida
> (CDC), e o 2º esquema da hepatite B passa pela mesma conferência (V10).
> Mudam **8 casos** de `vacina`, todos do HPV com esquema espaçado de 60
> dias e uma dose a mais (`dose_extra_alem_do_esquema` nas 6 datas,
> `sorologia_nao_reagente_apos_dose_extra` e
> `sorologia_nao_reagente_apos_esquema_e_dose_extra`): a 4ª dose, 60 dias
> depois da 3ª inválida (mínimo 90), também não conta — `em_dia` passa a
> `incompleta 2/3` com `next_due`. Registrados em `excecoes.json` como
> `bug_corrigido`; o porte segue essas saídas nesses ids.
>
> **Revisão final de 08/12/2026, golden regenerado de novo (rodada aprovada)**
> só para receber **3 casos novos**, porque caso novo não cabe em exceção: a
> próxima dose quando o catálogo tem os intervalos mínimos mas não o "dia de
> cada dose" (V10: a data do prazo único passa a respeitar o mínimo desde a
> dose anterior, inclusive a que não conta, e desde a 1ª). Gerado com o
> mesmo código que gerou o golden anterior mais o alvo novo: 2.573 → 2.576
> casos, **nenhum** mudou, nenhum sumiu; novos
> `evaluate/degenerada/intervalo_minimo_sem_calendario_dose_invalida`,
> `…_repeticao_na_data_antiga` e `minimo_desde_a_primeira_sem_calendario`.
> A saída corrigida desses 3 está em `excecoes.json` (`bug_corrigido`), o
> que soma **11 exceções** de `vacina`.

- ~~**Hepatite B — intervalo da 3ª dose**~~ **(corrigido, V1)**: o seed tinha
  `next_dose_days = 30` para todas as doses intermediárias, e a 3ª dose era
  cobrada 30 dias depois da 2ª. Agora cada vacina pode ter um **calendário
  por dose** no catálogo (dia recomendado desde a 1ª e mínimos desde a
  anterior e desde a 1ª); a hepatite B vem com 0, 30 e 180 dias (mínimos
  30/60 e 30/120) e o HPV com 0, 60 e 180 (mínimos 30/90 e 30/150).
- ~~Dose digitada com o **número da última dose** sem as anteriores~~
  **(corrigido, V2)**: a próxima dose sai pela contagem, com a nota "Dose
  registrada como Nª sem as anteriores...".
- **Última dose sem data** com reforço previsto (`dt_dtpa/ultima_dose_sem_data`):
  a validade não é calculada e o status fica `em_dia` para sempre. **Mantido
  no PHP** (V3, "corrigir só no TS": inalcançável pelas telas).
- Registro sem o campo `verified`: o laço de status trata como verificado,
  mas a contagem de `unverified` lê sem `??` e emite warning
  (`registros_sem_campo_verified`). **Só documentado** (V4).
- Sorologia: `' reagente'` (com espaço) não é reconhecida
  (`sorologia_reagente_com_espaco` → `pendente`). **Mantido** (V5).
- Regra com `booster_months` negativo e esquema incompleto sai **`em_dia`**
  (`degenerada/reforco_negativo_esquema_incompleto`): os dois ramos de
  "incompleta" só olham reforço 0 ou positivo. Hoje é inalcançável (a coluna é
  UNSIGNED), mas o porte não deve depender só do banco para isso. **Mantido
  no PHP** (V6, "corrigir só no TS").
- Novos estados e campos do `evaluate` que o porte precisa ler: status
  `nao_respondedor` (V14), `serology_due` (sorologia pendente, V7; nunca vai
  em `next_due`), `invalid_doses` (V10), `prior_scheme` (registro
  `esquema_previo`, V13) e `note` acumulando mais de uma regra.

**Enfermagem (alerta da CCIH)**

> **Corrigidos no PHP em 07/12/2026** (aprovação do dono; passos de produção
> em [docs/correcoes-enfermagem-producao.md](../../docs/correcoes-enfermagem-producao.md)):
> C1/C4, C6, C10 e C11 mudam 168 casos do golden — 55 de `enf_alerta` e 113
> de `enfermagem` —, todos registrados em `excecoes.json` com a saída nova;
> o golden não foi regenerado. C7, C8, C9, C12 e C13 são de tela e não mudam
> caso nenhum. O porte segue as saídas de `excecoes.json`, não as do golden,
> nesses ids.

- ~~O "questionário não preenchido" só olha `contato_data`, `febre`,
  `secrecao`, `retorno_medico` e `ferida_abriu`~~ **(corrigido, C1)**:
  **vermelhidão, dor e antibiótico informados sozinhos eram ignorados** (38
  das 17.496 combinações devolviam alerta vazio, inclusive vermelhidão + dor,
  `combinacao/N-N-1-1-N-N-N-N`). Agora "questionário preenchido" = data de
  contato **ou qualquer** das 7 respostas gravada (`enf_questionario_preenchido`),
  no alerta e nos relatos do relatório.
- `contato_data = '0'` conta como sem contato (`empty('0')`), e
  `'0000-00-00'` conta como contato feito (mantido, C2; a tela agora recusa
  essa data).
- `secrecao = 'PUS'` ou `retorno_medico = 'REINTERNACAO'` (maiúsculas) não
  contam como sinal forte — só em memória: a coluna ENUM do banco devolve
  sempre minúsculas e a importação não traz esses campos (C3, só documentar).
- ~~No relatório (`enf_contar`), sinais gravados **sem data de contato** entram
  no alerta mas não nos relatos~~ **(corrigido, C4)** —
  `enf_contar/memoria/sinais_sem_data_de_contato` agora conta os 7 relatos.
- Sinais relatados nos retornos de 60/90 dias passam a dar alerta vermelho
  (C6), com ou sem prótese marcada: `enf_contar/memoria/retorno_90_com_sinais`,
  `sinais_60_90_sem_protese_nao_contam` (o nome do caso ficou histórico: agora
  contam) e `protese_texto_e_sinais_texto`.
- Contato ou tentativa **antes** do marco de 30 dias (o "Ligar a partir de",
  data + 30) não encerra a vigilância (C10): `enf_status/contato_registrado`
  passa de `realizado` a `ligar`. O mesmo vale para os retornos de 60/90
  (marco data + 60 / + 90), que também só ficam `realizado` com resultado de
  sucesso (C7).
- Estado novo `encerrado` (C11): tentativa com resultado "faleceu", "recusou"
  ou "duplicado" (lista configurável em `settings`, chave
  `enf.resultados_encerram`) encerra a vigilância — `enf_derivar/fixture/cirurgia_17`
  sai de `nao_localizado` — e `enf_contar` ganha a chave `encerrado`; óbito
  relatado em qualquer ligação dá alerta vermelho.
- **Contagem da janela (C14, só documentar):** "Ligar a partir de", "Vigiar
  até" e os retornos são `data da cirurgia + N` (a cirurgia é o dia 0), e as
  correções acima usam os mesmos marcos. O NHSN conta a cirurgia como dia 1
  (data + N − 1). Até a CCIH decidir pela nota técnica vigente, o porte mantém
  `data + N`; o prazo de 30 ou 90 dias continua decidido pela prótese.
- `enf_indicadores` com mês 13 lança `TypeError` (o `strtotime` devolve false
  e o `lib.php` tem `strict_types`); com mês 0 monta o período invertido
  `2027-00-01` a `2026-12-31` e conta zero cirurgias no mês, sem erro.
  **Mantido no PHP** (C5, "corrigir só no TS"; os 6 casos `2027-00@*` só
  ganharam a contagem `encerrado` do C11, em `excecoes.json`).

**Fórmulas (documentos/indicadores)**

> **Corrigidos no PHP em 07/12/2026** (aprovação do dono, decisões 12, 13 e
> 32; passos de produção em
> [docs/correcoes-formulas-planejamento-producao.md](../../docs/correcoes-formulas-planejamento-producao.md)):
> F1, F2, F3, F5, F6, F8, F9 e F11 mudam **35 casos** de `formula` (25 do
> diff combinado da análise, 9 de F11, só de mensagem, e `byte_nulo`, do
> ajuste de 08/12/2026 que põe o código — U+0000, U+00A0 — na mensagem do
> caractere invisível; `espaco_sem_quebra` teve a saída atualizada), todos com a mesma
> entrada, registrados em `excecoes.json` com a saída nova; o golden não foi
> regenerado. F6, F7 e F10 não mudam caso nenhum (F6 só recusa ao salvar,
> com casos de `formula_validate` que o golden não tem; F7 é do controlador;
> F10 é o JavaScript das telas). O porte segue as saídas de `excecoes.json`
> nesses ids — e a prévia das telas já segue: `assets/documentos/formula.js`
> é o mesmo avaliador em JavaScript.

- ~~Menos unário depois de operador engole o produto seguinte~~
  **(corrigido, F1)**: o menos unário vale mais que `*` e `/` e menos que
  `^` — `2 ^ -2 * 3` = 0,75 e `1 / -2 * 4` = -2 (`unario/*_vezes`);
  `-2 ^ 2` continua -4.
- ~~Vírgula decimal ambígua com separador de argumentos~~ **(corrigido, F2 e
  F6)**: número com dois separadores dá erro com o número como foi escrito
  (`literal/virgula_e_ponto`: "Número inválido na fórmula: '1.234,56' (não
  use separador de milhar)."; também `virgula_milhar`, `dois_pontos`,
  `ponto_duplo`). Na **validação** (tela de salvar), "1.000", "1,000",
  "10.000" e vírgula colada entre dígitos dentro de função (`max(1,5)`,
  `round(x*100,2)`) são recusados; no cálculo de uma fórmula já gravada,
  `max(1,5, 2,5)` continua 2,5 e `3,14` continua 3,14.
- ~~Função **sem parênteses** é aceita~~ **(corrigido, F3)**: "Use
  parênteses depois de abs: abs(...)." (`funcao/sem_parenteses*`,
  `variavel/nome_de_funcao_como_variavel`).
- Variável com texto: `"1,5"` vale 1 (literal `3,14` vale 3,14), `"abc"` e
  `""` valem 0, sem erro (**mantido, F4**: os dois chamadores só passam
  número). ~~Nome acentuado (`número`) é lido como `n`~~ **(corrigido, F9)**:
  "Caractere inválido na fórmula: 'ú' (nomes de variáveis só com letras sem
  acento, números e _)." (`variavel/acentuada`), e −, ×, ² e o espaço sem
  quebra aparecem inteiros na mensagem (`invalida/*_unicode`,
  `espaco_sem_quebra`), que antes saía em branco na tela.
- ~~`sqrt(-1)` devolve NAN em vez de erro~~ **(corrigido, F5)**: "Raiz
  quadrada de número negativo." e, para conta que estoura ou dá NAN (conferida
  a cada passo e no número de entrada), "Resultado inválido: a conta não dá
  um número finito." (`funcao/sqrt_negativo`, `literal/muito_grande`,
  `zero/*`). Só no lançamento: a validação olha a estrutura (F8 —
  `validate/divisao_por_zero_com_1` passa a aceitar "a / (b - 1)").
- **Ordem dos valores (F11)**: dois valores sem operador entre eles dão "Falta
  um operador entre dois valores." e argumentos demais, "Argumentos demais
  para min()." (antes: "Expressão inválida.", ou aceito — `a b +` valia a + b).

**Planejamento**

> **Corrigidos no PHP em 07/12/2026** (aprovação do dono, decisão 33; passos
> de produção em
> [docs/correcoes-formulas-planejamento-producao.md](../../docs/correcoes-formulas-planejamento-producao.md)):
> P3, P4 e P5 mudam **3 casos** de `planejamento` (só o `plano_progress`),
> registrados em `excecoes.json`; o golden não foi regenerado. Quando o plano
> tem alguma ação, o progresso continua sendo a média só das ações (decidido
> por padrão; ver o documento).

- Arredondamento do PHP 8.3 com pré-arredondamento: média de
  40,49999999999999 vira **41** (`borda_flutuante_40_49999`; mantido, P1).
  No PHP 8.4 da produção virava 40 até 10/12/2026; desde então o código
  arredonda antes a 9 casas e dá 41 nas duas versões
  ([correcoes-php84.md, item 2](../../docs/correcoes-php84.md#2-round-no-php-84));
  o progresso gravado nos contêineres não é
  limitado a 0..100 (`progress_acima_de_100` grava 228 no item; P2, corrigir
  só no porte).
- ~~Ação dentro de objetivo **cancelado** continua contando no progresso do
  plano~~ **(corrigido, P3)**: o ramo cancelado inteiro sai da conta
  (`acao_dentro_de_objetivo_cancelado`: 25% → 0%; sem nenhuma ação contável —
  ação de ramo cancelado **ou a própria ação cancelada**, desde 08/12/2026 —
  a conta desce pelos itens de primeiro nível; nenhum caso do golden muda
  com esse ajuste).
- **Ação dentro de ação conta uma vez (P4)** e **ramo concluído vale 100
  (P5)**: `acao_dentro_de_acao` 55% → 70%, `acao_dentro_de_acao_concluida`
  83% → 100%.

**Permissões**

> **Corrigidos no PHP em 07/12/2026** (aprovação do dono; passos de produção
> em [docs/correcoes-permissoes-producao.md](../../docs/correcoes-permissoes-producao.md)):
> PM1, PM4, PM5, PM6 e PM7 mudam 25 casos de `perms`, todos registrados em
> `excecoes.json` com a saída nova; o golden não foi regenerado. O porte
> (`webapp/apps/api/src/nucleo/permissoes.ts`) segue as mesmas regras e as
> saídas de `excecoes.json` nesses ids.

- ~~**Resultado depende da ordem das consultas** no mesmo request~~
  **(corrigido, PM1)**: quem tem concessão gravada no módulo `meu`
  (`todos` => true) recebia só as chaves gravadas se outro módulo fosse
  consultado antes (o `loadAllFor` enchia o cache de `meu`). Agora
  `loadAllFor` não guarda módulo `todos`, e `sequencia/documentos_antes_de_meu`,
  `meu_antes_de_documentos` e `rh_antes_de_meu` devolvem as 15 chaves. A ficha
  de permissões (Administração > Usuários) também passou a gravar só o que o
  administrador mudou na tela e a avisar o que foi revogado (fora do golden:
  é tela).
- `usersWith('meu', ...)` ignora o `todos`: lista só administradores e quem
  tem concessão explícita, embora todo mundo tenha a permissão
  (`usersWith/meu/email.enviar`). **Mantido (PM2, só documentar):** nenhum
  chamador consulta o Meu espaço.
- `allowed = 2` numa linha individual funciona como **negação**
  (`effective/9017_allowed_dois/documentos`). **Mantido (PM3).**
- ~~O efetivo devolve chaves fora do catálogo como estão no banco~~
  **(corrigido, PM4)**: `*`, `documents.*`, `documents.fly` e o módulo
  `inexistente` do 9016 não contam mais — nem no `effective`, nem no `can`,
  nem no `usersWith`, nem no `inheritedFor` (que passou a ler como o
  `effective`, porque o `setUserGrants` decide por ele quando gravar uma
  negação).
- ~~Slug gravado em outra caixa (`RH`): o cache do PHP diferencia~~
  **(corrigido, PM5)**: `module_slug` e `perm_key` são lidos quase como o
  banco os compara (`Perms::norm`: minúsculas ASCII, espaços do fim fora;
  espaço no começo conta, como no índice único; acento e caixa fora do ASCII,
  que a collation iguala, o PHP não iguala — a linha fica fora do catálogo). O efetivo de `rh` do 9016 passa a ter
  `employees.view` e o de `RH` fica vazio; uma **negação** gravada assim
  passa a negar.
- ~~Para o usuário **logado**, o administrador global vem da **sessão**~~
  **(corrigido, PM7)**: vem da linha de `users` relida a cada requisição
  (`Auth::isGlobalAdmin` usa `Auth::user()`) — rebaixar e promover valem na
  hora (`sessao/*`, `isGlobalAdmin/logado_*`). O `effective` de quem não está
  logado continua sem olhar `users.active` (só o `usersWith` olha; PM8,
  mantido).
- ~~Negação individual vinda de outra caixa (`Agenda.View`) não tem efeito no
  módulo `todos`~~ **(corrigido, PM6)**: a causa era a caixa da **chave** (com
  o módulo `MEU` a negação já valia); `effective/9014_meu_negacao_outra_caixa/meu`
  perde `agenda.view`.

## Pendências

- **PHP 8.4**: o golden foi gerado com PHP 8.3 (o ambiente local); a
  produção roda 8.4. Em 09/12/2026 um PHP 8.4.28 compilado do código-fonte
  oficial (em `/opt/php84`, só na máquina de testes) rodou o `verificar.php`:
  24 casos diferiam (arredondamento do `round()` e soma de dias negativos).
  As correções de 10/12/2026
  ([docs/correcoes-php84.md](../../docs/correcoes-php84.md)) igualaram as duas
  versões: no 8.4 só o cabeçalho `php` difere, e o resumo diz isso (seção
  [Versão do PHP](#versão-do-php)). Falta só decidir se os goldens passam a
  ser gerados no 8.4 (DP-38). Mensagens de `DateMalformedStringException`
  podem variar entre versões.
- Os goldens cobrem as regras puras e as funções de permissão; telas,
  controladores e consultas de listagem ficam para testes de ponta a ponta.
