# Correções da rodada do PHP 8.4

A produção roda **PHP 8.4**; o ambiente local de desenvolvimento tem o 8.3.
Uma etapa compilou o PHP 8.4.28 oficial (em `/opt/php84`, só na máquina de
testes) e rodou nele tudo o que roda no 8.3: `php -l`, os testes de
caracterização, a navegação por todas as telas com um vigia de avisos, o
cron, os scripts e os testes do app novo. O que ela achou está abaixo, com a
correção feita nesta versão (10/12/2026).

Em resumo: **nada disso quebrava uma tela**. São diferenças de 1 ponto em
percentuais e arredondamentos nas bordas, uma data que só um uso futuro
pegaria, avisos no log e o sanitizador do editor dando, para HTML malicioso
ou quebrado, um texto diferente no PHP e no app novo. Todas as correções dão
o **mesmo resultado no 8.3 e no 8.4**.

A numeração segue a lista da etapa PHP 8.4. Os itens 6 e 7 daquela lista não
são correções de código: o 6 é uma decisão do dono (o gabarito da
caracterização) e o 7 foi resolvido pela correção do item 5. Os dois estão
em [O que não foi possível conferir](#o-que-não-foi-possível-conferir).

| Item | O que era | Quem via | Correção |
|---|---|---|---|
| [1](#1-somar-dias-negativos) | Somar dias negativos somava no 8.3 | ninguém (nenhum chamador usa) | sinal escrito no texto da data |
| [2](#2-round-no-php-84) | `round()` do 8.4: 40,5% virava 40 | planos e fórmulas, nas bordas | arredondar antes a 9 casas |
| [3](#3-percentuais-dos-painéis) | 23 de 40 aparecia 57% no 8.4 | painéis | multiplicar por 100 antes de dividir |
| [4](#4-sanitizador-php-84-e-o-porte) | PHP 8.4 e app novo limpavam diferente o HTML quebrado | ninguém (o editor não gera) | select/math antes do parser; image→img; escopo de tabela no porte |
| [5](#5-endereco-vazio-no-sanitizador) | `href=""` sobrava de um endereço só de controles | ninguém | endereço vazio sai |
| [8](#8-parametro-de-rota-em-lista) | `?m[]=x` deixava aviso no log; `?page[]=x` dava erro 500 | quem forjasse a URL | lista vale como parâmetro ausente |
| [9](#9-download-sem-aviso-de-buffer) | aviso calado a cada 8 KB do download | ninguém (calado pelo `@`) | sem o `ob_flush()` |

Os testes de regressão estão em
`webapp/apps/api/test/diferencial/php-versao-84.test.ts` (itens 1, 2, 3, 8 e
9) e `webapp/apps/api/test/diferencial/documentos-sanitizador.test.ts`
(itens 4 e 5). Rodam com o PHP local e com `PHP_BIN` apontando um PHP 8.4.

---

## 1. Somar dias negativos

**O que acontecia.** `Vaccine::addDays` (RH, vacinação) e `enf_add_dias`
(Enfermagem/CCIH) montavam o texto `"+{$dias} days"`. Com dias negativos,
virava `"+-1 days"`. O PHP 8.3 lê isso como **+1**; o 8.4 lê como **-1**.
Somar -1 dia a 28/02/2027 dava 01/03/2027 no 8.3 e 27/02/2027 no 8.4.

**Quem via.** Ninguém: todos os chamadores passam 30, 60, 90 ou o prazo do
cadastro (coluna sem sinal). Era uma armadilha para quem usasse um "avisar 7
dias antes" no futuro. É o D8 de
[docs/analise-comportamentos-legado.md](analise-comportamentos-legado.md#adddays-dias-negativos-somam).

**Correção.** O texto vai com o sinal certo: `sprintf('%+d days', $dias)`
gera `"+30 days"` ou `"-1 days"`. Com dias positivos o resultado é o mesmo de
sempre; na produção (8.4) nada muda. A data inválida continua como estava
(D7).

**Golden.** Não foi regenerado. Os 18 casos com dias negativos (12 da
vacinação, 6 da enfermagem) estão em `tests/caracterizacao/excecoes.json`
como `bug_corrigido`, aprovados pelo dono do sistema em 10/12/2026.

## 2. round() no PHP 8.4

**O que acontecia.** O `round()` do PHP 8.4 deixou de "pré-arredondar". Um
número que no papel é 40,5 e que o computador guarda como
40,49999999999999 passou a arredondar para 40 (o 8.3 dava 41). Aconteciam
dois casos no sistema:

- **Planejamento**, progresso do plano e dos itens
  (`modules/planejamento/lib.php`): um plano com 40,5% aparecia como 40% no
  8.4 e 41% no 8.3;
- **Fórmulas dos indicadores** (Documentos, `round()` da fórmula):
  `round(1.005 * 100)` dava 100 no 8.4 e 101 no 8.3.

**Correção.** `round(round($x, 9))`: arredonda primeiro a 9 casas (o que
desfaz o "quase meio" do ponto flutuante) e depois ao inteiro. Dá 41 e 101,
o resultado decimal que a pessoa espera, nas duas versões. Na produção, as
bordas voltam a arredondar para cima, como no 8.3.

**Decisão por padrão.** A outra saída era imitar o 8.4 (40 e 100) e registrar
6 exceções no golden. Ficou a que dá o número que a pessoa calcularia à mão.
Se o dono preferir o contrário, a troca é nas três linhas indicadas no
código.

**Golden.** Nada muda no 8.3 (é o mesmo resultado de antes). No 8.4, o
`verificar.php` só acusa o cabeçalho de versão, nenhum caso.

## 3. Percentuais dos painéis

**O que acontecia.** Os painéis calculavam `round(a / b * 100)`. No 8.4, as
metades exatas perdiam 1 ponto. Saída real:

```
8.3.6   calibração (23 de 40 = 57,5%): atual=58  multiplicando antes=58 | documentos válidos (23 de 80 = 28,75%): atual=28.8  multiplicando antes=28.8
8.4.28  calibração (23 de 40 = 57,5%): atual=57  multiplicando antes=58 | documentos válidos (23 de 80 = 28,75%): atual=28.7  multiplicando antes=28.8
```

Em 2.003.000 pares de números, contra a conta exata: no 8.4, 80 erros sem
casa decimal e 229 com uma casa; multiplicando antes, nenhum erro nas duas
versões.

**Onde.** Assistente de IA (consumo), Manutenção (painel, limpeza, mapa de
calor, inspeções, indicadores), Documentos (painel), RH (pesquisas,
integração) e Planejamento (painel): 20 contas.

**Correção.** Multiplicar por 100 antes de dividir: `round(a * 100 / b)`.
O teste confere no código-fonte que nenhuma conta `round(a / b * 100)`
sobrou em `core/` e `modules/`.

## 4. Sanitizador: PHP 8.4 e o porte

**O que acontecia.** O sanitizador do editor (`Core\HtmlSanitizer`, que
limpa o HTML de Documentos, Intranet, layouts e comunicados) e o porte dele
no app novo (`sanitizarHtml`) devem dar o mesmo texto. Com o PHP 8.4 de
verdade, o teste "fim a fim (PHP 8.4)" falhava: em 253 de 45.094 entradas
sorteadas, os dois davam textos diferentes. Todas eram HTML quebrado ou
malicioso, que o editor nunca gera. Causas:

- `<select>`: o parser do PHP 8.4 (lexbor, `Dom\HTMLDocument`) segue a regra
  nova da especificação HTML (o conteúdo do select é montado como no corpo, e
  um `<input>` fecha o select e reabre a formatação). O parse5 do app novo, e
  navegadores mais antigos, seguem a regra antiga. `<select><s><input>` dava
  `<s></s>` no PHP e nada no app novo;
- `<image>` dentro de tabela: a especificação manda tratar como `<img>`; o
  lexbor descarta a tag (`<table><image src=a>` saía `<table></table>`);
- `<math>`: o lexbor fecha um `<h1>` com um `<mi>` do MathML aberto, o que a
  especificação não faz;
- `<template>` dentro de tabela: aqui quem errava era o parse5 8.1.1, que
  esquecia o template no "escopo de tabela" e abria uma tabela a mais.

**Correção.**

- `select` e `math` saem antes do parser, no filtro rápido, como já saíam
  `script` e `style` (o bloco inteiro e a tag solta), no PHP e no porte. Os
  dois já eram removidos com o conteúdo depois; agora nenhum parser os vê;
- `<image` vira `<img` antes do parser, no PHP e no porte (o que a
  especificação manda fazer);
- no porte, a consulta do escopo de tabela segue a especificação (o template
  limita o escopo).

Depois: **0 diferenças** em 125.188 entradas sorteadas (45.094 do teste e
80.094 com outras sementes), contra o PHP 8.4.28.

**Efeito na produção.** Só para HTML com essas tags, que o editor não gera:
o texto de um `<select>` ou `<math>` sem fechamento agora aparece como texto
(antes sumia junto), e `<image>` dentro de tabela aparece como imagem antes
da tabela.

**Gabarito do 8.4.** `webapp/apps/api/test/diferencial/gabaritos/sanitizador.php84.json`
guarda a saída do PHP 8.4.28 para o corpus e os 3.000 sorteados. Com o PHP
8.3 local, o teste confere o porte contra esse gabarito; com um 8.4, confere
que o gabarito ainda é o que o PHP dá. Se o sanitizador mudar, gere de novo
com um PHP 8.4: `PHP_BIN=/caminho/do/php8.4 DB_NAME=<banco> pnpm gerar:gabarito-sanitizador`
(na pasta `webapp/`).

<a id="5-endereco-vazio-no-sanitizador"></a>

## 5. Endereço vazio no sanitizador

**O que acontecia.** Um `href` ou `src` feito só de caracteres de controle
(por exemplo o caractere DEL) saía como `href=""`: o `trim()` não tira esses
caracteres, e a conferência de "vazio" vinha antes da limpeza. Uma segunda
passada do sanitizador tirava o atributo, ou seja, a saída não era estável.
O mesmo com `" http://x"` depois de tirar um controle da frente. Acontecia
no 8.3 e no 8.4, e no porte também (que segue o PHP).

**Correção.** O endereço sai sem controles e sem espaço nas pontas, e o que
sobra vazio é rejeitado como o vazio de entrada. No PHP e no porte.

<a id="8-parametro-de-rota-em-lista"></a>

## 8. Parâmetro de rota em lista

**O que acontecia.** Uma URL forjada com `?m[]=x` ou `?a[]=x` chega ao PHP
como lista. O portal fazia `(string)` dela: aviso "Array to string
conversion" no `php_errors.log` e uma tela "Módulo não encontrado". Pior em
alguns módulos: `?m=manutencao&page[]=x` e `?m=documentos&url[]=x` davam
**erro 500**. No canal de denúncias, um campo em lista ao abrir a denúncia
dava erro 500 e, ao acompanhar, um aviso: uma linha de log com o horário do
pedido, num canal que não registra nada de quem denuncia. Acontecia no 8.3 e
no 8.4.

**Correção.** No `index.php`, os parâmetros de rota (`m`, `a`, `page`,
`url`, `action`, `tab`) só valem como texto: em lista, contam como ausentes.
No canal de denúncias (abrir, acompanhar e responder), cada campo só vale
como texto; em lista, vale vazio. Nada muda para quem usa as telas.

## 9. Download sem aviso de buffer

**O que acontecia.** No download de arquivos do Documentos, o código fechava
todos os buffers de saída e, a cada 8 KB, chamava `@ob_flush()`. Sem buffer,
o PHP avisava "Failed to flush buffer". O `@` calava o aviso no log, mas
qualquer manipulador de erros o via. Acontecia no 8.3 e no 8.4.

**Correção.** Sem o `ob_flush()` (os buffers já estão fechados); o `flush()`
continua.

---

## O que não foi possível conferir

- **Item 6 da etapa PHP 8.4 — o gabarito da caracterização foi gerado no
  8.3.** No 8.4, o `tests/caracterizacao/verificar.php` sempre acusa o
  cabeçalho `php` (a versão do PHP gravada no gabarito) e sai com código 1,
  mesmo quando nenhum caso muda; o resumo diz isso ("nenhum caso mudou").
  Desde as correções desta rodada, o 8.3 e o 8.4 dão a mesma saída em todos
  os casos. Passar a gerar o gabarito no 8.4 (só o cabeçalho mudaria) é uma
  **decisão do dono, com quem desenvolve**: por padrão, o gabarito continua o
  do 8.3 (DP-38 nas
  [notas da versão, §7](notas-da-versao.md#7-decisões-tomadas-por-padrão-precisam-do-aval-de-quem-usa)
  e no [índice do roteiro](roteiro-de-testes/README.md#decisões-para-confirmar-durante-o-teste)).
- **Item 7 da etapa PHP 8.4 — o teste de ponto fixo do porte passava por
  sorte.** O teste confere que limpar duas vezes dá o mesmo texto que limpar
  uma vez. Ele só passava porque o gerador de entradas raramente criava o
  caso do item 5 (um endereço feito só de caracteres de controle, que saía
  `href=""` na primeira passada e sem o atributo na segunda). A correção do
  item 5 resolveu: a primeira passada já tira o endereço vazio, e o teste
  passa por construção, não por sorte.
- Esta rodada refez no 8.4, depois das correções, o que a etapa PHP 8.4 usou
  para achar os problemas: `php -l` em todo o PHP (nenhum aviso), o
  `verificar.php` (só o cabeçalho de versão diverge), a navegação por todas
  as telas com o vigia de avisos e os testes do app novo (com o PHP 8.4 nos
  testes diferenciais).
- O ensaio do VPS (`deploy/vps/ensaio/ensaio-local.sh`) usa o PHP-FPM 8.3 da
  máquina de testes; o modelo do PHP-FPM foi conferido também com o
  `php-fpm -t` do 8.4.

## Decisões tomadas por padrão

Registradas também nas
[notas da versão, §7](notas-da-versao.md#7-decisões-tomadas-por-padrão-precisam-do-aval-de-quem-usa)
e no [índice do roteiro](roteiro-de-testes/README.md#decisões-para-confirmar-durante-o-teste):

- **DP-38, gabarito no 8.3** (item 6, acima).
- **DP-45, filtro rápido do sanitizador** (item 4): `select` e `math` saem
  antes do parser e `<image` vira `<img`, no PHP e no app novo. Para HTML com
  essas tags (o editor não gera), o texto de um `select` ou `math` sem
  fechamento passa a aparecer como texto, e a `image` dentro de tabela vira
  imagem antes da tabela. Alternativa: aceitar a diferença entre o PHP 8.4 e
  o app novo nesses casos.
- **DP-46, arredondamento das bordas** (item 2): `round(round($x, 9))`. Na
  produção, que roda o 8.4, as bordas como 40,5% voltam a arredondar para
  **cima** (41%), como no 8.3. Alternativa: imitar o 8.4 (40%) e registrar 6
  exceções no gabarito.

## O que fazer na produção

Nada além da publicação de sempre (`deploy/vps/publicar.sh`): não há
migração de banco nem script para rodar por causa destas correções. Depois
de publicar, o efeito visível esperado é só este: percentuais e progressos
nas bordas (como 57,5% e 40,5%) passam a arredondar para cima.
