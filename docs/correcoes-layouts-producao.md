# Correções dos layouts de documentos e da Intranet: o que fazer em produção

Correções aprovadas pelo dono em 07/12/2026 ("Corrija todos os erros de
php."), para as falhas de segurança e de integridade que a especificação do
piloto da Intranet achou no PHP: divergências D3, D4, D8 e D9 de
[`webapp/docs/piloto-intranet.md`](../webapp/docs/piloto-intranet.md#4-divergências-deliberadas)
(achados R35, R47, R75, R76 e R88) e, em 08/12/2026, D5, D21 e D22 e o CSS
das fontes no editor. O PHP passou a fazer o mesmo que o app
novo (TypeScript) já fazia, com as mesmas regras e as mesmas mensagens; os
testes diferenciais do `webapp/` comparam os dois caso a caso.

Nenhuma migração de banco: as correções só mudam código. As consultas
citadas abaixo estão em
[`sql/consultas/layouts-producao.sql`](../sql/consultas/layouts-producao.sql)
e são todas somente leitura; o único modelo de correção de dado (destravar
documento) está comentado no fim do arquivo. Rodar sempre com
`--default-character-set=utf8mb4`:

```sh
mariadb --default-character-set=utf8mb4 <banco> < sql/consultas/layouts-producao.sql
```

(o arquivo também começa com `SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci`;
sem isso o cliente padrão do MariaDB conecta em latin1 e os textos acentuados
saem trocados, e sem a colação a conexão fica em `utf8mb4_general_ci` na
MariaDB 10.x, o que derruba comparações com as colunas em
`utf8mb4_unicode_ci`). A lista
exata dos layouts cujo CSS o filtro muda vem de um script de linha de
comando, também só de leitura, que usa o filtro novo — por isso só roda com
o código novo (logo depois de publicar, §3; para rodar antes, ver §2):

```sh
php scripts/layouts-css-filtrado.php            # só as linhas que mudam
php scripts/layouts-css-filtrado.php --completo # o CSS inteiro, antes e depois
```

## 1. O que muda para quem usa

| Item | Antes | Depois |
|---|---|---|
| D3 — CSS adicional do layout | Entrava cru no `<style>` do papel: quem tinha `layouts.edit` (não só o administrador geral) gravava `</style><script>…` e o script rodava em todo documento com aquele layout, inclusive na **cópia pública sem login**; `url()` externa, `@import` e `image-set("https://…")` faziam cada leitura chamar um endereço de terceiros | O CSS passa pelo filtro de segurança (`CssSanitizer::cleanLayout`, as regras do filtro da Aparência, com `<` escapado e `>` mantido) **ao gravar e ao imprimir**: layouts antigos com CSS malicioso também não injetam nada. Endereço externo vira `none`, inclusive nas formas que o navegador busca sem parecer externas: `image-set()`/`-webkit-image-set()` (endereço em string, sem `url()`; a função inteira vira `none`, mesmo com endereço interno) e tab ou quebra de linha no meio do `url()` (`url('/<tab>/host/x')` ou `url('/\9/host/x')`, que o navegador lê como `//host/x`). Ao salvar, se o filtro mudou o texto, o aviso é amarelo: "Layout salvo, mas o filtro de segurança alterou o CSS adicional (endereços externos, @import, expression, "<"…)."; ao abrir um layout antigo cujo CSS o filtro mudaria: "O CSS adicional tem trechos que não são aplicados por segurança (endereços externos, @import, expression…)." O mesmo filtro vale para o CSS extra do cartaz de aniversariantes do RH e do Planejamento |
| D4 — nomes de fonte | As fontes marcadas e a fonte padrão do layout só passavam por `trim()` e saíam no papel com `addslashes`: `a'}</style><script>…` virava script | Ao gravar, todo nome de fonte (marcadas, "outras fontes" e padrão) fica só com letras, números, espaço e hífen (a regra que já valia para as "outras fontes"); ao imprimir, o nome é escapado como string CSS (`DocLayout::cssString`), o que protege também as linhas antigas |
| D8 — salvar ao mesmo tempo | Dois salvamentos simultâneos do mesmo documento: o segundo dava erro 500; uma falha no meio da criação deixava documento sem versão | Criar, salvar e restaurar numa transação, com a linha do documento travada: duas gravações simultâneas viram duas versões em sequência |
| CSS livre da Aparência (08/12/2026) | O filtro da Aparência (`CssSanitizer::clean`) deixava passar formas que o navegador busca em terceiros: `@\import "https://…"`, `u\rl(https://…)`, `image-set("https://…" 1x)`, `url('//host/x?)')` e `url(` sem fechamento. Esse CSS é servido em todas as páginas, inclusive a de login (só o administrador geral edita a Aparência) | As mesmas voltas do filtro dos layouts: todos os escapes decodificados, `image-set()`/`src()`/`image()` viram `none` e o `url(...)` é lido como o navegador lê. O filtro roda ao gravar **e ao servir** (`Branding::customCss`, desde a revisão de 08/12/2026; antes só ao gravar, e o CSS antigo continuava indo a terceiros até alguém salvar a Aparência), então o efeito vale no dia da publicação. Ao abrir a Aparência com um CSS gravado que o filtro muda, a tela avisa em amarelo: "O CSS gravado abaixo não passa inteiro pelo filtro de segurança atual: as páginas já recebem a versão filtrada…"; ao salvar, o aviso diz que o filtro alterou o CSS. Igual no porte (`sanitizarCss`), conferido no diferencial |
| D5 — cabeçalho, rodapé e capa do layout (08/12/2026) | Sanitizados só na gravação do layout: uma linha gravada antes do sanitizador, por SQL ou por outra tela, levava `<script>`, `onerror` ou `<iframe>` ao papel e à cópia pública | Sanitizados também ao imprimir (`DocLayout::renderHtml`), como o app novo: o mesmo papel nos dois. Sem efeito numa linha já limpa |
| Fontes no editor (08/12/2026) | O editor (`doc-editor.js`) montava o CSS das fontes com o nome gravado cru: um nome antigo como `x}body{background:url(//terceiro)}` acrescentava regras ao editor | O nome passa pela mesma regra do `cleanFontName` (letras, números, espaço e hífen) |
| D21 — barra do editor (08/12/2026) | A barra de ferramentas descia 56 px por cima da folha e escondia a primeira linha do texto | Fica no alto da folha, como no app novo |
| D22 — fonte de nome composto (08/12/2026) | Reabrir um documento em Times New Roman, Courier New, Segoe UI, Trebuchet MS (ou tamanho "10.5pt") perdia a fonte; salvar sem mexer criava uma versão nova sem ela | A fonte continua; salvar sem mexer não cria versão (o mesmo complemento do app novo) |
| D9 — restaurar versão com layout excluído | Erro 500 **depois** de gravar a versão nova: o documento ficava com uma versão "órfã" e **todo salvamento seguinte dava erro 500** (documento travado) | O layout (ou a capa) que não existe mais vira "nenhum" e o documento cai no layout padrão, como já acontece quando se exclui um layout em uso; aviso normal "Versão vN restaurada como vM." |

**Efeito no uso:** quem usa CSS adicional comum não nota diferença no papel.
Na Aparência e nos layouts, o filtro desfaz **todo** escape com barra
invertida (é assim que se disfarça `u\rl(` e `@\import`). CSS legítimo
escrito com escape muda de sentido: o seletor `.md\:flex` vira `.md:flex`
(deixa de casar) e `content:"\""` vira `content:"""` (a declaração cai). É
raro num portal (nenhuma classe do portal tem `:`), mas, na Aparência, vale
já no dia da publicação, porque o CSS é filtrado ao servir; o bloco 5 da
consulta mostra se o CSS gravado tem barra invertida.
O aviso amarelo também aparece quando o filtro só normaliza o texto sem mudar
o efeito — `url(/x.png)` vira `url('/x.png')`, `content: "\201C"` vira o
próprio caractere, `<` dentro de `content` vira `\3c ` — basta conferir o
papel uma vez. Um nome de fonte com outro caractere (ponto, vírgula,
apóstrofo) perde esse caractere ao salvar o layout.

**CSS legítimo que deixa de aparecer.** As regras de `url()` são as da
Aparência: passa caminho que começa com `/`, `./`, `../`, `uploads/` ou
`assets/`, arquivo sem pasta (`url(fundo.png)`) e imagem embutida em
**base64** (`data:image/png|jpeg|gif|webp|svg+xml;base64,…`). Duas formas
legítimas viram `none`, e como o filtro roda também na impressão, o layout
já gravado muda de aparência no dia da publicação:

- imagem SVG embutida **sem** base64: `url("data:image/svg+xml,%3Csvg…")` ou
  `;utf8,` — trocar pela mesma imagem em base64 ou por um arquivo em
  `uploads/`;
- caminho relativo com subpasta fora de `uploads/` e `assets/`:
  `url(img/fundo.png)` — trocar por `/img/fundo.png` (se for da própria
  instalação) ou mover o arquivo para `uploads/`;
- e qualquer `image-set()`, que sai inteiro (impresso não precisa de mais de
  uma resolução): usar um `url()` só.

O bloco 1 da consulta não acha esses casos (não são suspeitos); o
`php scripts/layouts-css-filtrado.php` acha, porque usa o próprio filtro.

## 2. Antes de publicar (para saber o tamanho)

Rodar os blocos 1 a 5 de `sql/consultas/layouts-producao.sql` (com
`--default-character-set=utf8mb4`, ver acima) e guardar o resultado.

O `scripts/layouts-css-filtrado.php` usa o filtro novo
(`CssSanitizer::cleanLayout`), que o código em produção ainda não tem: da
instalação de produção, ele só roda **depois** de publicar (§3, passo 1).
Para ter a lista antes, rodá-lo de uma cópia do commit que vai ser
publicado, apontando para a configuração de produção (o script só lê):

```sh
git -C /srv/unificar/repo fetch
git -C /srv/unificar/repo worktree add /tmp/unificar-novo <commit>
sudo -u unificar env UNIFICAR_CONFIG=/srv/unificar/portal-config/config.php \
    php /tmp/unificar-novo/scripts/layouts-css-filtrado.php
git -C /srv/unificar/repo worktree remove /tmp/unificar-novo
```

(a cópia fica numa pasta própria, com o próprio `index.php`, e o
`scripts/_cli.php` aceita rodá-la; conferido em 08/12/2026 com uma cópia
`git archive` e `UNIFICAR_CONFIG`.)

1. **CSS suspeito** (bloco 1): layouts com `<`, `@import`, `url()` externa,
   `expression`/`javascript:`/`behavior`/`-moz-binding` ou barra invertida.
   As colunas `tem_style`, `tem_import`, `url_externa` e `tem_script_css`
   são sinal forte de tentativa de injeção: anotar quem alterou o layout
   (Administração > Auditoria, ação `layout.update`/`layout.create`, e a
   coluna `updated_at`). `url_externa` marca também `image-set()` e tab ou
   quebra de linha dentro de `url()` (literal ou `\9`, `\a`, `\d`). Barra
   invertida sozinha pode ser CSS legítimo; o `\3c ` que o próprio filtro
   grava no lugar de `<` não conta, então um layout salvo pelo formulário
   depois da publicação sai da lista.
2. **Fontes suspeitas** (blocos 2a a 2d): nomes de fonte com caracteres fora
   de letras, números, espaço e hífen.
3. **Documentos travados** (bloco 3): documentos com versão acima da atual,
   deixados pelo erro antigo da restauração. **A publicação não os
   destrava** (ver §3).
4. **Gravação interrompida** (bloco 4a): deve vir vazio.
5. **CSS da Aparência** (bloco 5): vazio ou `barra = 0` e `endereco = 0`,
   nada a fazer. Com `endereco = 1` ou `barra = 1`, anotar para o passo 5 da
   §3 (o CSS gravado pode ter endereço externo, disfarçado ou não, ou escape
   legítimo que o filtro novo desfaz).

## 3. Depois de publicar

1. **Layouts que mudam de aparência** (`php scripts/layouts-css-filtrado.php`,
   da instalação, se não foi rodado antes pela cópia da §2): a lista exata
   dos layouts em que o filtro muda alguma coisa, com a linha gravada e como
   ela sai no papel. "algo deixa de ser aplicado" é o caso a olhar (inclui
   os legítimos da §1); "só normalização" não muda o papel.
2. **Layouts dos blocos 1 e 2 e da lista do script:** abrir cada um em Administração >
   Padronização > Layouts de documentos, conferir o CSS e as fontes e **salvar** — a
   gravação filtra e o aviso amarelo mostra que algo mudou. Até ser salvo, o
   layout já não injeta nada (o filtro roda também na impressão), mas a linha
   gravada continua com o texto antigo. Se o bloco 1 mostrou injeção de
   verdade, tratar como incidente: quem tem `layouts.edit` pode ter usado
   isso para rodar script na sessão de quem abriu um documento.
3. **Documentos travados (bloco 3):** cada linha precisa ser destravada à
   mão, um documento por vez, com o modelo comentado no fim do arquivo:
   - fazer backup do banco;
   - conferir `igual_a_restaurada = 1` (a versão órfã é cópia exata da
     versão que se tentou restaurar: apagá-la não perde conteúdo, e o
     documento continua exatamente como todos o veem hoje);
   - rodar o modelo com o id do documento (ele mostra a versão que será
     apagada antes do `DELETE`), conferir e só então `COMMIT`;
   - se `igual_a_restaurada` vier 0 ou vazio, **não apagar**: guardar a
     linha (`SELECT *`) e decidir caso a caso.
   Depois disso, o documento volta a salvar normalmente (no PHP e no app
   novo, que calculam a próxima versão do mesmo jeito).
4. **Bloco 3b** é informativo: versões que apontam para layouts excluídos.
   Restaurar uma delas agora funciona e cai no layout padrão.
5. **Aparência** (se o bloco 5 da §2 listou o CSS, ou se a tela avisar):
   abrir Administração > Aparência. Com o aviso amarelo "O CSS gravado abaixo
   não passa inteiro pelo filtro de segurança atual", as páginas já recebem a
   versão filtrada; conferir o texto do campo (seletor ou `content` com
   barra invertida precisa ser reescrito sem escape) e **salvar**, para que o
   texto gravado passe a ser o filtrado e o aviso suma.

## 4. Como foi conferido

- PHP vivo (`php -S`, dois servidores para os pedidos simultâneos) com o
  código de antes e o de depois, em bancos locais com dados sintéticos:
  - antes: layout gravado pelo formulário com `</style><script>` no CSS e
    nos nomes de fonte → script presente na pré-visualização, no documento e
    na **cópia pública sem login**, mais `url()` externa e `@import`;
    restaurar versão com layout excluído → erro 500, versão órfã e todo
    salvamento seguinte com erro 500; dois salvamentos simultâneos → um erro
    500;
  - depois: o mesmo layout é gravado já filtrado, com o aviso amarelo; nada
    injetado nas três telas, inclusive para um layout malicioso gravado
    direto no banco (linha antiga); a restauração cai no layout padrão e o
    documento continua salvando; os dois salvamentos simultâneos viram v2 e
    v3;
  - caminho legítimo: um layout com CSS comum (combinador `>`, `@media`,
    `@font-face` local, `url()` interna) e fontes do catálogo, com acento e
    com hífen renderiza o mesmo papel, byte a byte, antes e depois (54
    combinações, inclusive com o CSS extra do Planejamento e do cartaz do
    RH); a única diferença é a normalização de `url(data:…)` para
    `url('data:…')`, sem efeito no papel.
- Documento travado pelo código antigo: o código novo sozinho continua com
  erro 500 ao salvar (por isso o passo 3 da §3); depois do modelo comentado,
  salva normalmente.
- Ajuste depois da verificação independente (08/12/2026): o verificador
  mostrou, no Chromium, a cópia pública sem login buscando cinco endereços
  de terceiros com o filtro de então (`image-set("https://…")`,
  `-webkit-image-set('//…')`, tab literal e `\9` dentro de `url()`, em
  `background`, `cursor` e `@font-face`). Corrigido: com o mesmo layout,
  gravado pelo código anterior (linha antiga) ou de novo pelo formulário, a
  cópia pública aberta no Chromium não pede nada fora do portal
  (`externos: []`). O bloco 3 da consulta dava `igual_a_restaurada` NULL
  com o comando documentado (cliente em latin1): agora dá 1 nos três
  documentos travados pelo código antigo, com ou sem o `SET NAMES`.
- Revisão final (08/12/2026), Aparência: com o CSS gravado como o filtro
  antigo deixava (`u\rl(https://…)`, `image-set("https://…" 1x)`), o
  `brand_css` servido (inclusive para a tela de login) saía igual ao gravado
  no código de antes; no de agora sai `body{background:none}
  .b{background:none}`, e a tela da Aparência mostra o aviso amarelo ao abrir
  (`webapp/apps/api/test/diferencial/php-revisao-final.test.ts`). O bloco 5
  da consulta foi conferido com um CSS disfarçado (`barra = 1`) e com um
  comum (`0/0`).
- `webapp/`: os diferenciais comparam `CssSanitizer::cleanLayout` com
  `sanitizarCssDoLayout` (corpus e 4 000 casos sorteados), `cleanFontName`
  e `cssString` com o porte, o papel inteiro com CSS e fontes maliciosos, e
  os fluxos de gravação de layout e de restauração com layout excluído no
  PHP vivo e no app novo (a mesma linha gravada, o mesmo aviso).
