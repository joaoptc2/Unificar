# Piloto da Intranet — especificação

Este documento é a especificação do porte do módulo **Intranet** (documentos
institucionais no papel timbrado, com versionamento, cópia pública e PDF) e
das peças do núcleo que ele usa: o motor de layouts de documentos
(`Core\DocLayout`), os sanitizadores de HTML e de CSS, o editor compartilhado
(Quill) e o cadastro de layouts da Administração.

O piloto tem dois papéis: entregar a Intranet no app novo e **medir a
velocidade do porte** (§10 e §13). O `DocLayout` também é usado por
Documentos, RH e Planejamento; o porte dele nasce no núcleo da API e é
reutilizável (§3.7).

Etapas do piloto, todas feitas: **especificar** (este documento, os
contratos Zod e as dependências), **implementar a API**, **implementar as
telas**, **integrar** com o PHP vivo, **publicar** no VPS (opcional, atrás de
`WEBAPP_PUBLICAR`), **duas rodadas de revisão adversarial** (segurança,
fidelidade ao PHP, telas, PDF e implantação), cada uma com verificação
independente dos achados e correção com teste de regressão, e o
**fechamento** (crítica de completude, rodada limpa e a velocidade do porte,
§13). Todo o lado servidor desta especificação existe e está coberto por
testes, as telas da Intranet e do cadastro de layouts estão no `apps/web`,
com e2e de cada fluxo, e a convivência com o PHP de verdade no mesmo banco
foi conferida pela tela dos dois lados, na impressão e no PDF (§6.8 e §12; o
estado final de cada requisito está em §2.K; o que falta, em §11).

**Versão para testes (09 e 10/12/2026).** Os dois defeitos comuns aos dois
lados achados na integração foram corrigidos no PHP e no app novo ao mesmo
tempo, com a mesma saída: a capa com cabeçalho (R68, §11 item 13) e a versão
criada ao abrir e salvar sem mexer (R31, §11 item 16). Entraram também no PHP
as correções que acompanham D24 e D25 (§11 item 18), os defeitos de
impressão herdados (pdf-04 e pdf-05, item 19), a barra do editor com os nomes
do app novo (web-09, item 20) e o cache das partes do layout (item 26). O
espaço no fim da linha que o Quill não devolve ao reabrir ficou registrado
como item 27.

Convenções:

- **R**_n_ é um requisito: um comportamento observável do PHP que o porte
  reproduz. Cada um cita a origem como `arquivo:linha` (caminhos a partir da
  raiz do repositório). "Paridade" quer dizer: mesmo resultado, mesmo texto,
  mesmo efeito no banco. As linhas citadas em §2 são as do PHP na data da
  especificação (commit `21e2be9`). As correções do legado de 07 e
  08/12/2026 (commits `2927dac`..`0ca3aeb`, `docs/correcoes-legado.md`)
  deslocaram as linhas de `editor.php`, `history.php`, `admin_layouts.php`,
  `DocLayout.php`, `doc-editor.js` e `doc-editor.css` (que ficaram com 19,
  17, 18, 57, 42 e 4 linhas a mais) e reescreveram o `CssSanitizer.php`:
  nesses arquivos, procure o trecho pelo nome da função ou pelo texto
  citado, ou use `git show 21e2be9:<arquivo>`. As referências escritas depois
  das correções (R87, R88, D24 e as notas "desde 07/12" e "corrigido") já
  são as do PHP atual. O comportamento a comparar é sempre o do PHP atual.
- **D**_n_ é uma divergência deliberada (§4) — só por segurança ou por
  impossibilidade técnica, cada uma justificada.
- Textos entre aspas são exatos (acentos, pontuação, travessões). As
  mensagens estão também em `packages/shared/src/intranet/mensagens.ts`.

---

## 1. Escopo e fontes lidas

| Arquivo                                |    Linhas | Papel                                                        |
| -------------------------------------- | --------: | ------------------------------------------------------------ |
| `modules/intranet/module.php`          |        79 | manifesto: permissões, presets, menu, rota pública           |
| `modules/intranet/index.php`           |        31 | roteador por `page=`                                         |
| `modules/intranet/lib.php`             |       140 | helpers; campos de layout do editor; capa                    |
| `modules/intranet/pages/documents.php` |       152 | lista e exclusão                                             |
| `modules/intranet/pages/editor.php`    |       369 | editor, gravação, versionamento                              |
| `modules/intranet/pages/history.php`   |       113 | histórico e restauração                                      |
| `modules/intranet/pages/layouts.php`   |       326 | só redireciona para a Administração (o resto é inalcançável) |
| `modules/intranet/pages/render.php`    |       153 | visualizar, imprimir, pré-visualizar layout, cópia pública   |
| `core/src/DocLayout.php`               |       774 | motor de layouts e renderização                              |
| `core/src/HtmlSanitizer.php`           |       220 | sanitização do HTML do editor                                |
| `core/src/CssSanitizer.php`            |       140 | filtro de CSS (hoje só na Aparência)                         |
| `assets/core/doc-editor.js`            |       150 | editor compartilhado (Quill 2)                               |
| `assets/core/doc-editor.css`           |        70 | folha do editor                                              |
| `assets/core/preview.js`               |       155 | pré-visualização ao vivo de formulários (ver nota abaixo)    |
| `core/controllers/admin_layouts.php`   |       506 | cadastro de layouts (núcleo, compartilhado)                  |
| `sql/modules/intranet.sql`             |        61 | `intra_documents`, `intra_document_versions`                 |
| `sql/schema.sql` (intra_layouts)       |        40 | tabela `intra_layouts` (233-263) e layout semeado (282-290)  |
| **Total**                              | **3 479** |                                                              |

Lidos também, por serem chamados: `index.php` (raiz), `core/helpers.php`,
`core/src/{Perms,Audit,Layout,Modules,AdminPanel,Tokens,Branding}.php`,
`core/controllers/admin.php`, `assets/intranet/style.css`.

Fora do piloto, registrado para não se perder:

- `assets/core/preview.js` (PortalPreview) **não é usado pela Intranet**: serve
  às telas Aparência, E-mail > Layout e RH > Aniversariantes
  (`core/views/layout.php:242`). Nada a portar agora.
- `assets/intranet/style.css` não tem regras (só comentários): nada a portar.
- Os outros usos do `DocLayout` (Documentos, RH — cartaz de aniversariantes e
  comunicados —, Planejamento) migram com os módulos deles, sobre o mesmo porte.

---

## 2. Requisitos

### A. Módulo, acesso e menu

- **R1** Identidade: slug `intranet`, nome "Intranet", ícone `bi-newspaper`,
  descrição "Documentos institucionais com layout padronizado, versionamento e
  exportação em PDF." (`modules/intranet/module.php:14-17`). Já vem do catálogo
  gerado.
- **R2** Permissões: `documents.{view,create,edit,delete,publish,export}`
  (rótulos Visualizar, Criar, Editar, Excluir, "Publicar / tornar público",
  "Exportar PDF"), `history.{view,restore}` (Visualizar, "Restaurar versão"),
  `layouts.{view,create,edit,delete}` (`module.php:20-48`). Já no catálogo.
- **R3** Presets: `admin` = `*`; `editor` = documents.view/create/edit/export,
  history.view/restore, layouts.view; `leitor` = documents.view/export
  (`module.php:50-57`). Já no catálogo.
- **R4** Menu: seção "Intranet" com "Documentos" (`documents.view`, `bi-files`,
  chave `documents`) e "Novo documento" (`documents.create`,
  `bi-file-earmark-plus`, chave `editor`) — a seção aparece mesmo vazia —;
  seção "Padronização" com "Layouts de documentos" (`layouts.view`,
  `bi-layout-text-window-reverse`, chave `layouts`), que aponta para a
  Administração (`module.php:59-75`). **Já portado** em
  `apps/api/src/modulos/intranet/modulo.ts`, com diferencial.
- **R5** Acesso ao módulo: módulo desativado em Administração > Módulos
  (`modules.active = 0`) → 404 "Módulo não encontrado ou desativado." para
  **todas** as páginas, inclusive a cópia pública (`index.php:51-55`); fora da
  cópia pública, exige login, troca de senha obrigatória feita
  (`index.php:62-67`) e ao menos uma permissão no módulo, senão 403 "Você não
  tem acesso a este módulo. Solicite ao administrador." (`index.php:71-75`).
  _No app novo_: a checagem de `modules.active` entra no registro de rotas do
  módulo (autenticadas e públicas); a de "ao menos uma permissão" fica
  implícita (toda rota exige uma chave do módulo) e a tela usa o texto acima
  quando o `/me` não traz permissão nenhuma na Intranet.
- **R6** Roteador: `page` padrão `documents`, normalizado para minúsculas e
  `[a-z0-9-]`; páginas `documents`, `editor`, `history`, `layouts`, `view`,
  `print`, `preview`, `public`; qualquer outra → 404 "Página não encontrada na
  Intranet." (`modules/intranet/index.php:12-29`).
- **R7** A única página sem login é a cópia pública (`module.php:78`,
  `index.php:58-60`).
- **R8** Ação sem permissão → 403 "Você não tem permissão para esta ação.
  Solicite ao administrador." (`core/src/Perms.php:207-215`). Toda gravação
  exige CSRF (`Csrf::check()` em cada POST).

### B. Lista de documentos (`pages/documents.php`)

- **R9** Exige `documents.view` (`documents.php:11`) — inclusive para excluir
  (R17).
- **R10** Busca: `q` aparado; não vazio → `d.title LIKE '%q%'`, **sem escapar
  `%` e `_`** (curingas valem); a collation `utf8mb4_unicode_ci` ignora
  maiúsculas e acentos (`documents.php:28-35`).
- **R11** Filtro de status: só `draft` e `published` filtram; outro valor é
  ignorado. Select "Todos os status" / "Rascunho" / "Publicado", que envia ao
  mudar; botão de busca com ícone (`documents.php:29,36-39,63-76`).
- **R12** Ordem `updated_at DESC`, **no máximo 300** documentos, **sem
  paginação** (`documents.php:42-53`).
- **R13** Colunas (`documents.php:81-116`):
  - **Título**: link para a visualização; selo "pública" (`bi-globe2`, título
    "Possui cópia pública") quando `is_public = 1`, **mesmo em rascunho**;
  - **Layout**: nome do layout ou "—"; quando há layout, selo
    "`<page_size>` paisagem|retrato";
  - **Status**: selo "publicado" (verde) ou "rascunho" (cinza);
  - **Versão**: selo "v`<current_version>`";
  - **Atualização**: `updated_at` em `d/m/Y H:i` e, abaixo, "por
    `<nome de updated_by>`", senão o de `created_by`, senão "—".
- **R14** Lista vazia (inclusive por filtro): "Nenhum documento. Crie o
  primeiro em "Novo documento"." (`documents.php:88-90`).
- **R15** Cabeçalho "Documentos da Intranet" (`bi-files`) e botão "Novo
  documento" com `documents.create` (`documents.php:56-61`).
- **R16** Ações por linha, nesta ordem (`documents.php:117-144`): copiar link
  público (se `is_public`; copia a URL absoluta e o ícone vira um ✓), "Exportar
  PDF" (`documents.export`, nova aba, página de impressão), "Histórico de
  edições" (`history.view`), "Editar" (`documents.edit`), "Excluir"
  (`documents.delete`, confirmação "Excluir o documento e todo o histórico?").
- **R17** Exclusão: exige `documents.view` **e** `documents.delete` e CSRF;
  documento existente → `DELETE` (as versões vão junto pelo
  `ON DELETE CASCADE`), auditoria `intranet.document_delete` com `{"title": ...}`, aviso de
  sucesso "Documento excluído."; documento inexistente → nada acontece, sem
  mensagem; volta à lista **sem** os filtros (`documents.php:14-25`).

### C. Editor (`pages/editor.php`, `lib.php`, `doc-editor.js`, `doc-editor.css`)

- **R18** Com `id` (de GET, que tem prioridade sobre POST): documento
  inexistente → aviso de erro "Documento não encontrado." e volta à lista; senão
  exige `documents.edit`. Sem `id`: exige `documents.create`. No PHP a
  existência é conferida **antes** da permissão (`editor.php:17-24`) — ver D1.
- **R19** Tela (`editor.php:110-265`): título "Novo documento" / "Editar
  documento" (`bi-file-earmark-richtext`) com selo "v`<N>`" na edição; botões
  "Histórico" (`history.view`), "Visualizar" (`documents.view`, nova aba),
  "Exportar PDF" (`documents.export`, nova aba) — os três só na edição — e
  "Voltar".
- **R20** Sem layout de página ativo: alerta "Nenhum layout de página ativo.
  Cadastre um em Administração › Layouts de documentos." (com link), select
  com a opção "(nenhum layout cadastrado)" e botão de salvar desabilitado
  (`editor.php:135-140,165,262`).
- **R21** Campos (`editor.php:148-252`):
  - "Título \*" (obrigatório no navegador);
  - "Layout de página (papel timbrado)": layouts ativos de uso `page` ou
    `both`, rótulo "`<nome>` — `<page_size>` paisagem|retrato";
  - "Fonte do texto" (só as do layout; ajuda "Somente as fontes permitidas pelo
    layout.") e "Tamanho";
  - "Capa (opcional)": "Sem capa" + layouts ativos de uso `cover` ou `both`;
  - cartão "Conteúdo da capa", visível só com capa escolhida, com a lista de
    variáveis "{{titulo}} {{codigo}} {{setor}} {{autor}} {{data}} {{versao}}
    {{subtitulo}} {{org}} {{logo}}" e "Deixe vazio para usar o modelo de capa
    do layout.";
  - o editor do conteúdo, com a largura da folha do layout;
  - cartão "Publicação" (R33);
  - cartão "Registro da edição": "O que mudou nesta edição? (opcional)",
    `maxlength` 255, exemplo "ex.: revisão do item 3.2", ajuda "Cada
    salvamento com alterações (texto, capa, layout ou fonte) gera uma nova
    versão no histórico.";
  - cartão "Como funciona" (dois parágrafos fixos) e botão "Salvar documento".
- **R22** Valores iniciais (`editor.php:97-107,294-318`): layout
  pré-selecionado = `findOrDefault(layout do documento)` (em novo, o padrão).
  Se esse layout estiver **inativo**, ele não está na lista e o navegador
  seleciona o primeiro layout ativo — salvar troca o layout em silêncio
  (paridade). Fonte/tamanho: os do documento; se não estiverem na lista do
  layout, o padrão do layout se estiver na lista; senão o primeiro item.
- **R23** No navegador (`editor.php:280-366`, `doc-editor.js:86-145`): trocar
  o layout recarrega as listas de fontes e tamanhos mantendo a escolha quando
  possível, ajusta a largura da folha e as margens laterais e aplica fonte e
  tamanho às duas áreas; capa e conteúdo são dois editores com a mesma barra;
  ao enviar, o conteúdo da capa vai vazio quando "Sem capa"; aviso ao sair com
  alterações não salvas (só no editor do conteúdo); sem o Quill, cada editor
  vira uma caixa de texto com o HTML.
- **R24** Barra do editor (`doc-editor.js:61-80`), com títulos em português:
  Fonte, Tamanho, Título (H1–H4), Negrito, Itálico, Sublinhado, Tachado, Cor do
  texto, Cor de fundo, Subscrito, Sobrescrito, Alinhamento, Lista numerada,
  Lista, Diminuir/Aumentar recuo, Citação, Bloco de código, Link, Imagem,
  Limpar formatação. Fontes e tamanhos são classes `ql-font-<slug>` e
  `ql-size-<slug>` com lista branca do layout **da primeira inicialização da
  página** (`registered`, `doc-editor.js:29-39`); o CSS das classes é injetado
  uma vez (`doc-editor.js:41-59`).
- **R25** Folha do editor (`doc-editor.css:51-66`): branca com texto `#111`
  nos dois temas, largura fixa da folha (`--sheet-w`, rola na horizontal em
  vez de encolher), `padding` 12 mm em cima e embaixo e as margens laterais do
  layout, 12pt e `line-height` 1.5 por padrão, links `#0b57d0`, imagens com
  `max-width: 100%`. A moldura (bandeja, barra) segue o tema.
- **R26** Gravação — validação no servidor, nesta ordem (`editor.php:27-42`):
  CSRF; título aparado vazio → "Informe o título do documento."; nenhum layout
  resolvido (R28) → "Nenhum layout de documento ativo — cadastre um em
  Administração > Layouts de documentos.". Com erro, o PHP reexibe o
  formulário com os valores **gravados** (o texto digitado se perde) — ver D11.
- **R27** O conteúdo é sanitizado (§2.G) **antes** de comparar e gravar
  (`editor.php:32`).
- **R28** Campos de layout (`intra_collect_layout_fields`, `lib.php:79-112`):
  - `layout_id`: `(int)`, 0 → nenhum; aceito se existe **e** está ativo — o
    `kind` **não** é conferido —; senão `findOrDefault(null)` (padrão ativo,
    senão o primeiro ativo por id), que pode ser nenhum;
  - `cover_layout_id`: aceito se existe, está ativo e tem `kind` `cover` ou
    `both`; senão nenhum;
  - fonte e tamanho: aparados; aceitos só se estiverem na lista do layout
    resolvido (`fontsOf`/`sizesOf`), senão NULL;
  - `cover_html`: só com capa; sanitizado; gravado se tiver texto
    (`trim(strip_tags(...)) !== ''`) ou `<img`; senão NULL.
- **R29** Publicação (`editor.php:35-37,68`): só com `documents.publish`.
  Status = `published` se o enviado for exatamente `published`, senão `draft`;
  `is_public` = caixa marcada. Sem a permissão: na criação grava `draft` e 0;
  na edição **mantém** o status e o `is_public` atuais.
- **R30** Criação (`editor.php:74-93`): `INSERT` com `current_version = 1`,
  `public_token` = 32 caracteres hexadecimais minúsculos aleatórios
  (`bin2hex(random_bytes(16))`) — gerado sempre, mesmo sem cópia pública —,
  `created_by = updated_by` = usuário. Versão 1 com nota = a digitada, senão
  "Criação do documento" (o `?:` do PHP: a nota "0" também vira "Criação do
  documento"). Auditoria `intranet.document_create` com `{"title": ...}`. Aviso
  "Documento criado (v1)." e volta ao editor do documento novo.
- **R31** Edição — o que conta como alteração (`editor.php:44-50`): título
  (comparação exata, maiúsculas contam), conteúdo sanitizado × conteúdo
  gravado, `layout_id`, `cover_layout_id`, `cover_html`, `font_family`,
  `font_size` (NULL = vazio). **Status e `is_public` não contam.**

  **Desde 09/12/2026 (nos dois editores)**: abrir e salvar sem mexer não cria
  mais versão por causa da ordem das classes e do `style`, tanto em conteúdo
  formatado pela barra (em qualquer ordem de cliques) quanto em conteúdo
  colado, nem por causa do marcador de cursor do Quill. Eram quatro causas,
  corrigidas juntas e com a mesma lógica nos dois lados:

  1. **Ordem dentro do `class` e do `style` ao abrir.** O Quill 2.0.3 aplica
     cada formato lido de um elemento à frente dos que já estavam
     (`applyFormat` em `quill/modules/clipboard.js`) e desenha o Delta nessa
     ordem: `background-color: …; color: …` voltava invertido a cada abertura;
     o mesmo com `ql-font-* ql-size-*` e `ql-align-* ql-indent-*`. O último
     passo da conversão HTML → Delta (`keepSourceOrder` no `doc-editor.js`,
     `ordemDoHtml` no `quill.ts`) recoloca os formatos lidos de cada elemento
     na ordem em que aparecem nele, sem tirar nem pôr nenhum.
  2. **O que a barra grava não é o que a abertura monta.** Pela barra, cada
     clique formata o trecho numa vez e o `style` já está no elemento quando a
     fonte ou o tamanho chega: cor no texto todo e depois tamanho na 1ª palavra
     grava `<span style="color: …" class="ql-size-14pt">`. A abertura desenha
     os formatos do trecho de uma vez e, no Chromium (Chrome, Edge), o `class`
     entra antes do `style`, qualquer que seja a ordem do Delta: o navegador só
     põe na lista de atributos o `style` escrito por CSSOM quando alguém o lê
     (conferido no Chromium 158: `span.style.color = 'red';
span.classList.add('x')` serializa `class="x" style="color: red;"`, e com
     uma leitura do `style` no meio, `style` primeiro).
     Além disso, ao desenhar, o Quill põe o texto dentro do trecho à esquerda
     e herda os formatos dele, então a ordem das classes e das propriedades do
     `style` de um trecho depende do vizinho. Agora o salvar grava **a forma
     da abertura**: o HTML do editor passa pelo mesmo caminho da abertura
     (`clipboard.convert` + `setContents`, com o mesmo passo de conversão) num
     Quill fora da página, e o resultado vai para o formulário (`htmlToSave`,
     usado por `DocEditor.html` e pelo campo do `DocEditor.init`, em
     Intranet, Documentos e Comunicados do RH; `htmlParaGravar` no
     `EditorDeDocumento` do app). Abrir esse resultado monta o mesmo HTML (é
     um ponto fixo). Só vale quando o resultado tem exatamente o mesmo
     conteúdo do editor (o mesmo Delta; a ordem não conta); senão grava-se o
     HTML do editor, como antes (por exemplo, os espaços do item 27 de §11).
     Ao salvar, o PHP faz essa conta **uma vez por editor**: na Intranet e em
     Documentos, o campo do `DocEditor.init` e a página (`editor.php`,
     `doc-form.js`) pedem o HTML no mesmo submit, e o `htmlToSave` guarda o
     último resultado junto com o HTML do editor de que saiu (o mesmo HTML no
     editor, o mesmo resultado, sem nova conta). Até a verificação 2, eram 4
     cópias do Quill por salvar (conteúdo e capa, duas vezes cada); agora 2.
  3. **Fonte e tamanho de nome composto no modelo do editor (o resto da
     D22).** O Parchment tira a chave de cada classe cortando o último pedaço
     depois do hífen (`ClassAttributor.keys`: `ql-font-times-new-roman` →
     `ql-font-times-new`) e esquecia a fonte sempre que montava um trecho a
     partir do elemento — ao abrir (o complemento da D22 cobria só isso) e ao
     dividir um trecho na edição. Times New Roman no parágrafo todo e depois
     cor na 1ª palavra tirava a fonte do resto do parágrafo na hora, nos dois
     editores (e também no código de produção). Agora `ql-font-*` e `ql-size-*`
     dão sempre a chave do formato (`keepCompoundClassKeys` no `doc-editor.js`,
     `chavesCompostas` no `prepararQuill` do `quill.ts`).
  4. **O marcador de cursor do Quill (verificação 2; o defeito também está na
     produção).** Ao escolher um formato com o cursor parado, sem seleção
     (negrito, uma cor, um tamanho), o Quill guarda o formato até a próxima
     letra num `<span class="ql-cursor">` com um U+FEFF dentro (o `Cursor` de
     `quill/blots/cursor.js`). Salvar logo em seguida gravava esse marcador:
     o Delta do editor não o conta, a cópia da forma da abertura contava, e o
     salvar caía no HTML do editor, com o marcador. Na 1ª reabertura, o
     `matchText` do Quill (que troca todo espaço em branco, U+FEFF incluído,
     por um espaço comum) o virava um espaço dentro do trecho formatado, e
     salvar sem mexer criava uma versão com esse espaço (`<p>Alfa Beta<span
style="color: …"> </span> Gama Delta</p>`: dois espaços entre as
     palavras). Agora o salvar tira o marcador e o U+FEFF dele antes da conta
     (`withoutCursorMarker` no `doc-editor.js`, `htmlSemCursor` no
     `quill.ts`), sem mexer no editor (o formato escolhido continua valendo
     para a próxima letra), e a conversão ao abrir e ao colar descarta um
     marcador que já esteja gravado (`isCursorMarker` no `convertMatcher`,
     `marcadorDeCursor` no `complementarFormatos`).

  Conteúdo gravado antes desta versão com o `style` antes do `class` (pela
  barra, nas ordens acima), com formatação escrita só como estilo (de outra
  tela ou de um colar antigo) ou com o marcador de cursor é convertido **uma
  vez** para a forma do editor na primeira abertura, igual nos dois lados (o
  marcador sai, sem deixar espaço no lugar); o primeiro salvar grava essa
  forma numa versão e, dali em diante, sem versão.

- **R32** Com alteração (`editor.php:52-62`): versão = `current_version + 1`,
  gravada com título, layouts, conteúdo, capa, fonte, tamanho, nota (vazia →
  NULL; "0" → NULL) e autor.
- **R33** `UPDATE` sempre, mesmo sem alteração (`editor.php:63-70`): campos,
  status/is_public (R29), `current_version`, `updated_by`. `updated_at` é do
  banco (`ON UPDATE CURRENT_TIMESTAMP`) e **só muda se algum valor mudar**:
  o mesmo usuário salvando sem mudar nada não altera a data (conferido no banco
  local). O código novo nunca grava `updated_at`.
- **R34** Depois de salvar (`editor.php:71-73`): auditoria
  `intranet.document_update` com detalhes
  `{"v": <versão atual após salvar>, "note": "<nota aparada>"}` (a nota pode
  ser vazia) — sempre, com ou sem alteração; aviso "Documento salvo — versão
  v`<N>` registrada." ou "Documento salvo (sem alterações de conteúdo).";
  volta ao editor.
- **R35** Sem transação nem trava (`editor.php:52-93`): dois salvamentos
  simultâneos tentam a mesma versão e o segundo falha na chave única
  `uq_intraver` (erro 500); na criação, uma falha na versão 1 deixa o documento
  sem histórico. Não há controle de edição concorrente: vence o último a gravar
  (o histórico guarda os dois). Ver D8 — **corrigido também no PHP em
  07/12/2026**: criar, salvar e restaurar numa transação, com a linha do
  documento travada (`SELECT ... FOR UPDATE`).
- **R36** Cartão "Publicação" (`editor.php:213-241`): com `documents.publish`,
  select "Status" (Rascunho/Publicado) e chave "Cópia pública (link sem
  login)"; na edição de documento público, campo somente leitura com o link e
  botão de copiar, e a ajuda "A cópia pública só abre quando o status é
  "Publicado".". Sem a permissão: "Status atual: **Publicado|Rascunho**." e
  "Você não tem a permissão "Publicar / tornar público".".
- **R37** O conteúdo e a capa gravados vão para o editor **sem sanitizar**
  (`editor.php:198,205`) — ver D2.
- **R38** Limites: título `VARCHAR(200)`, nota `VARCHAR(255)` (só `maxlength`
  no navegador), conteúdo e capa `MEDIUMTEXT` (16 MB); acima disso o banco
  (modo estrito) recusa e o PHP termina em erro 500
  (`sql/modules/intranet.sql:15,18-19,50`; conferido no banco local) — ver D10.

### D. Versionamento e histórico (`pages/history.php`)

- **R39** Uma versão nasce na criação (v1), em cada salvamento com alteração
  (R31) e em cada restauração (R45). Guarda título, `layout_id`,
  `cover_layout_id`, `content_html`, `cover_html`, `font_family`, `font_size`,
  `note`, `created_by` e `created_at` (do banco). Status e `is_public` não são
  versionados. `intra_document_versions.layout_id`/`cover_layout_id` **não têm
  chave estrangeira** (`intranet.sql:39-56`).
- **R40** O histórico exige `history.view`; documento inexistente → aviso de
  erro "Documento não encontrado." e volta à lista (`history.php:12-19`).
- **R41** Lista de versões em `version DESC` (`history.php:48-56,69-111`):
  - **Versão**: selo "v`<N>`"; a atual em destaque (linha `table-primary`,
    selo azul e "atual");
  - **O que mudou**: título da versão e, abaixo, a nota (ou "—");
  - **Layout / capa / fonte**: nome do layout (ou "Layout padrão"), "capa:
    `<nome>`" quando há, e "`<fonte> <tamanho>`" quando há um dos dois;
  - **Autor** (ou "—") e **Quando** (`d/m/Y H:i`);
  - ação "Visualizar esta versão" (nova aba, `view&v=N`) em todas.
- **R42** Cabeçalho "Histórico — `<título>`" (`bi-clock-history`), botões
  "Editar" (`documents.edit`) e "Voltar" (`history.php:59-67`).
- **R43** "Restaurar" aparece nas versões que **não** são a atual, com
  `history.restore`; confirmação "Restaurar a versão v`<N>`? O conteúdo atual
  será preservado no histórico." (`history.php:96-103`).
- **R44** A restauração exige `history.view` **e** `history.restore` e CSRF;
  **não** exige `documents.edit` (`history.php:12,22-24`).
- **R45** A restauração grava (`history.php:22-46`): versão nova
  `current_version + 1` copiando título, layouts, conteúdo, capa, fonte e
  tamanho da versão restaurada, nota "Restauração da versão v`<N>`", autor =
  usuário; atualiza o documento com esses campos, `current_version` e
  `updated_by` (status e `is_public` intocados); auditoria
  `intranet.document_restore` com `{"restored": N, "new": M}`; aviso "Versão
  v`<N>` restaurada como v`<M>`."; volta ao histórico. Versão inexistente →
  nada, sem mensagem. A versão atual também pode ser restaurada por POST
  direto (o botão só não aparece).
- **R46** Conteúdo restaurado não é sanitizado de novo: copia o que a versão
  guardou (`history.php:33-41`); a saída sanitiza (R51).
- **R47** Restaurar uma versão cujo layout (ou layout de capa) foi excluído:
  o `UPDATE` viola `fk_intrad_layout` e o PHP termina em erro 500 **depois** de
  já ter inserido a versão nova — o documento passa a falhar em todo
  salvamento seguinte (versão repetida). Conferido no banco local. Ver D9 —
  **corrigido também no PHP em 07/12/2026**: o layout ou a capa inexistentes
  viram NULL (o documento cai no layout padrão), dentro da transação.

### E. Visualização, impressão, pré-visualização e cópia pública (`pages/render.php`)

- **R48** `view` exige `documents.view`; `print` exige `documents.export` (e
  não `view`); documento inexistente → 404 "Documento não encontrado."
  (`render.php:84-90`).
- **R49** Versão pedida (`v` > 0 e diferente da atual) exige `history.view`;
  se a versão não existir, mostra a atual **sem aviso**. Da versão vêm título,
  conteúdo, layout (NULL → o do documento), capa, fonte e tamanho
  (`render.php:101-114`).
- **R50** Layout = `findOrDefault(layout)`; nenhum layout no sistema → 500
  "Nenhum layout cadastrado — crie um em Administração > Layouts de
  documentos." (`render.php:116-120`).
- **R51** Conteúdo e capa são sanitizados **na saída** (defesa em
  profundidade) (`render.php:123-125`).
- **R52** Dados do papel (`meta`, `render.php:138-150`): título exibido, autor
  = nome de `updated_by` (senão `created_by`; senão vazio), data = `d/m/Y` de
  `updated_at` **do documento** (também numa versão antiga), versão = a
  exibida.
- **R53** Barra (`render.php:127-136`): "**`<título>`**" + "v`<N>`" + selo
  "versão do histórico" (amarelo) quando a versão não é a atual + "Salvar em
  PDF / Imprimir" (`documents.export`) + "Editar" (`documents.edit` e versão
  atual) + "Voltar" (lista). Fica fixa no topo e some na impressão
  (`DocLayout.php:456-470`).
- **R54** `print` abre a impressão sozinho, 400 ms depois do `load`
  (`render.php:152`, `DocLayout.php:766-768`).
- **R55** Cópia pública (`render.php:46-58`): token filtrado a `[a-f0-9]`
  (outros caracteres são removidos, não recusados); exige `public_token` igual,
  `is_public = 1` e `status = 'published'`; senão **404** com página simples
  (sem menu) "Documento não disponível" / "O link é inválido ou o documento não
  está mais público.". Sem login e sem permissão.
- **R56** A cópia pública mostra o documento **atual** (nunca uma versão),
  com layout `findOrDefault`, capa, fonte, `meta` como R52, barra
  "**`<título>`**" + "Salvar em PDF / Imprimir"; com `&pdf=1` imprime sozinho
  (`render.php:59-81`).
- **R57** O link público é `index.php?m=intranet&page=public&token=<token>`,
  absoluto (`documents.php:120`, `editor.php:228`). O token nunca é
  regenerado: desmarcar "Cópia pública" e marcar de novo reativa o **mesmo**
  link (nenhum `UPDATE` de `public_token` no módulo).
- **R58** Pré-visualização de layout pela Intranet (`page=preview&id=L`,
  `render.php:17-43`): exige `intranet:layouts.view`; layout inexistente → 404
  "Layout não encontrado."; amostra fixa ("Documento de exemplo", texto
  repetido 80 e 120 vezes); capa com o modelo do layout se `cover_html` não
  vazio **e** `kind` `cover` ou `both`; fonte e tamanho padrão do layout;
  `meta` de exemplo (autor = usuário logado, versão 1, subtítulo "Exemplo de
  capa", setor "Setor de exemplo", código "DOC-000"); barra "Pré-visualização
  do layout: `<nome>`" + "Testar impressão/PDF" + "Voltar" (para
  `page=layouts`).
- **R59** `page=layouts` da Intranet só redireciona para Administração >
  Layouts de documentos depois de exigir `intranet:layouts.view`
  (`action=form` → `layout_form[&id]`; `action=preview&id` → `layout_preview`);
  o resto do arquivo é inalcançável (`layouts.php:12-26`) e não é portado.

### F. Renderização no papel timbrado (`DocLayout::renderHtml`)

O porte de `renderHtml` devolve **o mesmo HTML** que o PHP para as mesmas
entradas (o diferencial compara o texto inteiro, §6), com duas extensões que o
PHP não tem: o `nonce` da CSP nos `<style>`/`<script>` e o resolvedor de URL
das imagens do layout (§3.4 e §5).

- **R60** Documento HTML completo: `lang="pt-BR"`, `charset` UTF-8,
  `viewport`, `<title>` escapado (`DocLayout.php:375-380`).
- **R61** Tamanhos de página (`DocLayout.php:39-55`): A4 210×297, A3 297×420,
  A5 148×210, Letter 216×279 ("Carta"), Oficio 216×330 ("Ofício"); tamanho
  desconhecido = A4; paisagem troca largura e altura.
- **R62** `@page { size: <L>mm <A>mm; margin: 0; }` e
  `print-color-adjust: exact` em tudo (`DocLayout.php:388-389`).
- **R63** Margens como espaçadores repetidos em toda página: `thead`
  `.doc-space-top` = margem superior + (altura do cabeçalho + 4 mm, se o
  cabeçalho repete); `tfoot` `.doc-space-bottom` = margem inferior + (altura do
  rodapé + 4 mm, se repete); célula do corpo com `padding` lateral =
  margens direita/esquerda. Respiro único de 4 mm
  (`DocLayout.php:367-372, 395-404`).
  **Desde 09/12/2026 (pdf-05, nos dois lados)**: na impressão, o Chromium só
  repete um `thead`/`tfoot` de até ¼ da altura da página (medido: no A4, 74,25
  mm repete e 74,3 mm não). Quando margem + cabeçalho fixo + 4 mm (ou o mesmo
  no pé) passa de ¼ e ainda sobram ao corpo os 40 mm do `--doc-body-h`, a faixa
  sai do espaçador e vai para o `padding` da célula do corpo, repetido em cada
  folha (`box-decoration-break: clone`) — só no `@media print`; a tela (folha
  contínua e folhas paginadas) continua com o espaçador. Com menos de 40 mm de
  corpo (layout degenerado), o papel fica como antes e o cadastro do app novo
  avisa (D26).
- **R64** Cabeçalho e rodapé (`DocLayout.php:333-336,409-416,424-425`,
  `484-485,512-520`): variáveis substituídas (R78); altura > 0 e HTML não
  vazio →
  **fixos** (absolutos na tela, `position: fixed` na impressão), no topo na
  margem superior / no pé na margem inferior, altura fixa, `overflow: hidden`;
  altura 0 → **em fluxo** dentro do `thead`/`tfoot`.
- **R65** O script da página promove o cabeçalho/rodapé em fluxo ao carregar
  (`DocLayout.php:547-605`): mede; se margem + altura + 4 mm < ¼ da página − 1
  px, vira fixo (repete em toda página; o rodapé vai ao pé também na última) e
  o espaçador recebe a altura real; senão vira bloco do corpo — cabeçalho só
  na primeira página, rodapé só na última — com aviso no console no caso do
  cabeçalho.
- **R66** `--doc-body-h` = max(40, altura − espaços − 2) mm (recalculado pelo
  script); imagens do conteúdo com `max-height` dessa altura,
  `max-width: 100%` e `object-fit: contain` (`DocLayout.php:269,401,601-604`).
- **R67** Fundo de página (`background_path`): na tela, fundo da folha e de
  cada folha paginada, no tamanho exato da página; na impressão, imagem fixa do
  tamanho da página atrás do texto em toda página
  (`DocLayout.php:337,423,450, 478-481,511`).
- **R68** Capa (`DocLayout.php:339-357,427-435,477,503-509`): existe quando
  `cover` é dado e (o HTML da capa não é vazio **ou** o layout de capa tem
  `cover_html`); layout de capa = o escolhido, senão o próprio layout de
  página; HTML vazio → modelo `cover_html` do layout de capa; variáveis com o
  layout de capa; fundo = `cover_background_path`, senão `background_path` do
  layout de capa; folha própria, opaca, com quebra de página depois.
  **Corrigido nos dois lados em 09/12/2026** (antes, o cabeçalho e o conteúdo
  começavam os dois na margem superior e o rodapé e o conteúdo terminavam os
  dois na inferior: o título da capa ficava embaixo do cabeçalho): a folha da
  capa é uma coluna (`display: flex`) com `padding` = as margens do layout de
  capa; o cabeçalho fica no alto e o rodapé no pé, com a altura do layout
  (`header_height`/`footer_height` > 0: caixa dessa altura, `overflow:
hidden`, como os fixos do corpo) ou, com altura 0, a do próprio conteúdo; o
  conteúdo fica ENTRE os dois, com o mesmo respiro de 4 mm das folhas do corpo
  — a conta do `.doc-space-top` (margem + cabeçalho + 4 mm) e do
  `.doc-space-bottom` —, `overflow: hidden`. Sem cabeçalho (ou com o HTML
  vazio) o elemento nem existe e o conteúdo começa na margem, como antes; capa
  sem cabeçalho nem rodapé sai pixel a pixel igual à de antes. **Layout de
  capa degenerado**: quando a folha da capa (a altura da página do
  DOCUMENTO) menos as margens do layout de capa, o cabeçalho e o rodapé com
  altura fixa (+ 4 mm cada) e 2 mm deixa menos de 40 mm — a mesma conta das
  folhas do corpo (`corpoCabe`) —, o conteúdo ENTRE os dois ficaria com
  altura 0 (o título da capa sumia e o rodapé passava da margem inferior);
  nesse caso a capa fica como antes da correção: o conteúdo de margem a
  margem, por baixo do cabeçalho e do rodapé (`$capaCabe` no `DocLayout.php`,
  `capaCabe` no `renderizar.ts`). Cabeçalho ou rodapé em fluxo (altura 0) não
  entra na conta: a altura dele só se sabe no navegador (limitação, §11 item 13).
- **R69** Fonte do conteúdo (`DocLayout.php:359-364,393`): a do documento,
  senão `default_font` do layout → `'<fonte>', Arial, Helvetica, sans-serif`
  (sem fonte: `Arial, Helvetica, sans-serif`); tamanho do documento, senão do
  layout, senão **12pt**, filtrado a `[0-9a-z.]`; `line-height` 1.5.
- **R70** Classes do editor no papel (`fontCss`, `DocLayout.php:178-207,365`):
  `.ql-font-<slug>{font-family:'<fonte>'}` e `.ql-size-<slug>{font-size:<valor>}`
  para as fontes e tamanhos **permitidos do layout de página**.
- **R71** CSS do conteúdo em paridade com o Quill (`contentCss`,
  `DocLayout.php:255-302`): margens zeradas, `pre-wrap` só dentro dos blocos,
  títulos 2em/1.5em/1.17em/1em/.83em/.67em, links `#0b57d0`, citação, `pre`,
  tabelas (`collapse`, `fixed`, 100%, borda 1px `#000`, `padding` 2px 5px),
  listas `li[data-list]` com marcadores por `.ql-ui::before` e contadores
  (bullet •, checked ☑, unchecked ☐, ordered decimal → alfa → romano por
  nível), recuo `ql-indent-1..9` (3em por nível; item de lista +1.5em),
  `ql-align-center|right|justify`. Lista sem `data-list` (conteúdo importado)
  mantém o marcador do navegador.
  **Desde 09/12/2026 (pdf-04, nos dois lados)**: `.doc-content` tem também
  `overflow-wrap: anywhere` (depois do `word-wrap: break-word`, para o
  navegador antigo), e o mesmo vale para o cabeçalho e o rodapé (`.doc-hf`, as
  folhas paginadas) e para os da capa: link ou token longo sem ponto de quebra
  quebra em qualquer ponto em vez de alargar a tabela da moldura e cortar à
  direita todas as linhas. O "anywhere" entra na largura mínima da célula; o
  "break-word" não. No editor (bloco de largura fixa) os dois quebram igual.
- **R72** Paleta de impressão (`Tokens::printPalette`,
  `DocLayout.php:382-386, 391,458`): fonte e cor do texto do `body`, cor da barra e do texto da barra;
  fundo da tela `#e9edf1`, `body` 11pt.
- **R73** Quebras na impressão (`DocLayout.php:486-493`): `p`, `h1`–`h6`,
  `li`, `tr`, `img` sem quebra interna; `h1`–`h4` sem quebra logo depois.
- **R74** Pré-visualização **paginada na tela** (script,
  `DocLayout.php:607-763`): monta folhas separadas com a geometria do papel
  (margens, cabeçalho, rodapé, fundo, respiro), move blocos inteiros, divide
  listas e tabelas por item/linha (repetindo a casca e o `thead`) e `<pre>` por
  linha, continua a numeração das listas, não deixa título órfão no pé, deixa
  sozinho um bloco indivisível maior que a página; falha em silêncio voltando
  à folha contínua; não roda durante a impressão (a impressão usa sempre a
  folha nativa).
- **R75** `custom_css` do layout e `extra_css` entravam **crus** no fim do
  `<style>` — ver D3. **Corrigido no PHP em 07/12/2026**: os dois passam por
  `CssSanitizer::cleanLayout` na renderização (o mesmo texto do
  `sanitizarCssDoLayout`). Ajuste de 08/12/2026 (verificação independente,
  no Chromium, da cópia pública sem login): `image-set()`,
  `-webkit-image-set()`, `src()` e `image()` viram `none` inteiros (nelas o
  endereço vai em string, sem `url()`), e tab ou quebra de linha dentro do
  endereço não esconde mais um `//host` — nos dois lados, com a mesma saída.
- **R76** Valores interpolados no `<style>` sem escape para o contexto CSS:
  nome de fonte com `addslashes` e a fonte da paleta — ver D4. **Corrigido no
  PHP em 07/12/2026**: `DocLayout::cssString` (o mesmo texto do `stringCss`) e
  `<` tirado da fonte e das cores da paleta.
- **R77** `editorConfig` (`DocLayout.php:213-224`): fontes e tamanhos do
  layout (ou os padrões), `defaultFont`/`defaultSize` (vazio se o layout não
  define), largura da folha (mm, com orientação; 210 sem layout), margens
  esquerda e direita (15 sem layout). `fontSlug` ("Times New Roman" →
  `times-new-roman`) e `sizeSlug` ("10.5pt" → `10-5pt`) (`DocLayout.php:178-190`).
- **R78** Variáveis (`placeholders`, `DocLayout.php:155-176`): `{{logo}}`
  (`<img src="<URL do logo>" alt="Logo" style="max-height:14mm">`; vazio sem
  logo), `{{org}}` (nome da organização, `Branding::name`), `{{titulo}}`,
  `{{autor}}`, `{{data}}` (padrão: hoje em `d/m/Y`), `{{versao}}` (padrão
  "1"), `{{codigo}}`, `{{setor}}`, `{{subtitulo}}` e as extras de `meta.extra`;
  valores escapados com `htmlspecialchars(ENT_QUOTES)`; substituição única
  (`strtr`: chave mais longa primeiro, sem reprocessar o que foi substituído);
  variável desconhecida fica como está.
- **R79** Seleção de layouts (`DocLayout.php:73-109`): `find` não confere
  `active`; `findOrDefault(id)` = o pedido, senão o primeiro com
  `is_default = 1 AND active = 1` (consulta sem `ORDER BY`), senão o primeiro ativo por id;
  `active(kind)` = ativos de uso `kind` ou `both`, em `is_default DESC, name`.
- **R80** `fontsOf`/`sizesOf` (`DocLayout.php:111-138`): a coluna é JSON (lista)
  ou, se não for JSON, texto separado por vírgulas; itens vazios descartados;
  lista vazia → os padrões (`FONTES_PADRAO`, `TAMANHOS_FONTE_PADRAO`).

### G. Sanitização

- **R81** `HtmlSanitizer::clean` (`core/src/HtmlSanitizer.php:49-90`): texto
  vazio ou só espaços → ""; filtro rápido por regex (`quickFilter`,
  `HtmlSanitizer.php:93-100`: remove `script|iframe|object|embed|form|style`
  com conteúdo, as aberturas soltas, atributos `on*` e troca `href|src` com
  `javascript:` por `#`); depois o DOM.
- **R82** O DOM do PHP 8.4 (produção) é `Dom\HTMLDocument` — parser HTML5 —
  sobre `'<!DOCTYPE html><html><body>' . $html . '</body></html>'`, devolvendo
  o `innerHTML` do `body`. No PHP 8.3 (só o ambiente local) cai em
  `DOMDocument` (libxml, HTML 4) e o resultado **difere** — ex.: `&nbsp;`
  sai como o caractere U+00A0 e um `<td>` solto é mantido (sonda local). O
  porte segue o PHP 8.4 (§6.1).
- **R83** Elementos (`HtmlSanitizer.php:21-33,103-131`):
  - permitidos: `p` `br` `hr` `strong` `b` `em` `i` `u` `s` `strike` `del`
    `ins` `sub` `sup` `small` `mark` `span` `div` `h1`–`h6` `ul` `ol` `li`
    `blockquote` `pre` `code` `a` `img` `table` `thead` `tbody` `tfoot` `tr`
    `td` `th` `caption` `colgroup` `col` `dl` `dt` `dd` `figure`
    `figcaption` `section` `article` `header` `footer` `address` `cite` `q`
    `abbr` `kbd` `samp` `var` `time`;
  - removidos **com** o conteúdo: `script` `style` `iframe` `frame`
    `frameset` `object` `embed` `applet` `svg` `math` `template` `noscript`
    `meta` `link` `base` `form` `input` `button` `select` `textarea`
    `option` `title` `head` `xml` `video` `audio` `source` `track` `canvas`
    `map` `area` `slot` `portal` e qualquer nome com `:`;
  - os demais são desembrulhados (os filhos ficam); comentários, PI e CDATA
    saem. Percurso em pós-ordem.

- **R84** Atributos (`HtmlSanitizer.php:35-46,133-182`): globais
  `class style title dir lang align valign width height`; `a`: `href target rel name`;
  `img`: `src alt`; `td`: `colspan rowspan`; `th`: `colspan rowspan scope`;
  `ol`: `start type`; `li`: `value data-list`; `col`/`colgroup`: `span`;
  `time`: `datetime`. Qualquer `on*` sai. `class` só `[A-Za-z0-9_- ]`;
  `target` `_blank|_self`, outro valor vira `_blank`; números (`colspan`,
  `rowspan`, `width`, `height`, `start`, `value`, `span`) só `[0-9%.]`;
  demais sem caracteres de controle; valor que fica vazio → atributo removido; `<a target="_blank">`
  recebe `rel="noopener noreferrer"`.
- **R85** URLs (`HtmlSanitizer.php:188-205`): esquema detectado depois de tirar
  controles, espaços e U+FFFD; permitidos `http https mailto tel` e relativas;
  `src` aceita `data:image/(png|jpe?g|gif|webp|bmp|svg+xml);base64,…`; outro
  esquema → atributo removido.
- **R86** `style` (`HtmlSanitizer.php:208-219`): removido inteiro se, sem
  espaços e em minúsculas, contiver `url(`, `expression`, `javascript:`,
  `vbscript:`, `@import`, `behavior`, `binding`, `<`, `>` ou `\`.
- **R87** `CssSanitizer::clean` (`core/src/CssSanitizer.php:61-85`) — o
  filtro do CSS livre da Aparência, servido em todas as páginas (inclusive a
  de login). Desde 08/12/2026 ele usa as mesmas voltas do filtro dos layouts,
  `filtrar()` (`CssSanitizer.php:93-120`), repetidas até o texto parar de
  mudar (até 60 voltas; sem estabilizar → ""): decodifica **todos** os
  escapes (`decodificarEscapes`, `:256-263`: `\hex` e também `\` + qualquer
  caractere, como o navegador lê `u\rl(` e `@\import`) e tira controles;
  remove a regra `@import` inteira e a lista bloqueada (`</style`,
  `<script`, `<!--`, `-->`, `@import`, `expression(`, `javascript:`,
  `vbscript:`, `behavior:`, `-moz-binding`, `data:text/html`); troca
  `image-set()`, `-webkit-image-set()`, `src()` e `image()` inteiros por
  `none` (`neutralizarFuncoesDeEndereco`, `:295-316`: o endereço vai em
  string, sem `url()`); troca `url(...)` por `url('...')` só para caminhos
  internos ou `data:image/…;base64`, senão `none` (`trocarUrls`,
  `:360-415`, e `urlPermitida`, `:136-158`: `//host` é externo, e tab e
  quebras de linha somem antes de decidir, como no leitor de endereços do
  navegador); e lê `url(...)` de novo como o tokenizador do navegador
  (`neutralizarUrls`, `:424-481`: `)` entre aspas não fecha nada, `url(` sem
  fechamento no fim do texto ainda busca o endereço). A única diferença em
  relação ao `cleanLayout` (`:222-232`, que escapa `<` como `\3c ` e mantém
  `>`) está no fim: o `clean` escapa `<`/`>` e, se escapou algo, devolve ""
  (herdado: um combinador `.a > p` esvazia o CSS inteiro). `wouldChange`
  (`:164-167`). Efeito colateral de decodificar todos os escapes: CSS
  legítimo com escape muda de sentido (`.md\:flex` → `.md:flex`,
  `content:"\""` quebra) — o porte faz igual. Até 08/12/2026 o `clean` só
  decodificava `\hex` e só trocava o `url(...)` que a regex reconhecia;
  `@\import`, `u\rl(https://…)`, `image-set("https://…")` passavam. E o PHP
  passou a filtrar também **ao servir** (`Branding::customCss`, com o aviso
  na tela da Aparência quando o texto gravado não passa inteiro pelo filtro);
  antes, o CSS gravado pelo filtro antigo era servido como estava. O porte
  (`sanitizarCss`) é o mesmo filtro; a Aparência ainda não foi migrada.
- **R88** Onde se sanitiza: conteúdo na gravação (R27) e na saída (R51);
  capa idem; cabeçalho, rodapé e modelo de capa do layout na gravação do
  layout (`admin_layouts.php:402-406`) e, desde 08/12/2026, também na saída
  (`DocLayout::renderHtml`, como o app novo sempre fez; D5). Até 07/12/2026 **não**
  eram filtrados o `custom_css` (só `trim`), os nomes de fonte marcados e a
  `default_font` (só `trim`); só as "outras fontes" passavam a letras,
  números, espaço e hífen. **Corrigido nos dois lados em 07/12/2026**: o
  `custom_css` é gravado já filtrado (`CssSanitizer::cleanLayout` /
  `sanitizarCssDoLayout`) e filtrado de novo na saída; todos os nomes de
  fonte (marcadas, outras e padrão) passam a letras, números, espaço e hífen
  (`DocLayout::cleanFontName` / `nomeDeFonteLimpo`). Quando a gravação muda o
  CSS digitado, o aviso é "Layout salvo, mas o filtro de segurança alterou o
  CSS adicional (endereços externos, @import, expression, "<"…)." (no PHP,
  `warning`; no app novo, `cssFiltrado: true` e aviso amarelo). Ver D3–D5.

### H. Cadastro de layouts (`core/controllers/admin_layouts.php`)

- **R89** Acesso (`core/src/AdminPanel.php:99-110`,
  `admin_layouts.php:24-31`): admin global ou `layouts.<ação>` em **qualquer**
  módulo que declare o recurso `layouts` (hoje Intranet e Documentos), mesmo
  com o módulo desativado; senão 403 "Você não tem permissão para gerenciar
  layouts de documentos.". Na Administração, seção "Padronização" > "Layouts
  de documentos" (`core/controllers/admin.php:79-83`).
- **R90** Lista (`admin_layouts.php:33-101`): título "Layouts de documentos",
  texto explicativo, botão "Novo layout" (`create`); ordem
  `active DESC, is_default DESC, name`; colunas **Layout** (nome, selo "padrão", ícone "Possui
  imagem de fundo", ícone "Possui modelo de capa", descrição), **Página**
  (`page_size` + retrato/paisagem + "margens `t/d/i/e` mm"), **Uso** ("Capa e
  páginas" | "Páginas" | "Capa"), **Documentos** (quantos `intra_documents`
  usam o layout nas páginas), **Status** (ativo/inativo); ações
  "Pré-visualizar" (nova aba), "Editar" (`edit`), "Excluir" (`delete`,
  confirmação "Excluir este layout?"); vazia: "Nenhum layout cadastrado.".
- **R91** Formulário (`admin_layouts.php:103-335`): "Novo layout" / "Editar
  layout" (com "Pré-visualizar" na edição); exige `edit` (com id) ou `create`.
  Campos e padrões: Nome \* ("ex.: Timbrado oficial A4"), Descrição, "Uso do
  layout" (Capa e páginas / Somente páginas (corpo) / Somente capa), Logo
  (PNG/JPG/WEBP, 2 MB; miniatura e "remover"), "Layout padrão (pré-selecionado
  em novos documentos)", "Ativo" (marcado em novo), Tamanho (rótulos do
  catálogo), Orientação (Retrato/Paisagem), Margens Sup./Dir./Inf./Esq. (20,
  15, 20, 15; 0–60), fundo das páginas (PNG/JPG, 5 MB), fundo da capa (PNG/JPG,
  5 MB, "Se vazio, a capa usa a imagem de fundo das páginas."), fontes
  permitidas (caixas = padrão ∪ marcadas; em novo, todas marcadas), "Outras
  fontes" (vírgulas), tamanhos (padrão ∪ marcados, em ordem numérica), "Fonte
  padrão do texto" ("(do navegador)"), "Tamanho padrão" (rótulo "(11pt)",
  embora o papel use 12pt sem tamanho — R69; paridade), cabeçalho e rodapé
  (HTML, altura 0–80 mm, "Altura 0 = aparece apenas na primeira página (fluxo
  normal)."), modelo de capa (HTML) e CSS adicional.
- **R92** Gravação — normalização (`admin_layouts.php:365-414`): nome aparado
  vazio → "Informe o nome do layout." (volta à **lista**); `kind` ∈ {both,
  page, cover}, senão `both`; `page_size` do catálogo, senão `A4`;
  `orientation` `landscape`, senão `portrait`; margens `(int)` limitadas a
  0–60 (ausente = padrão, vazia = 0); alturas 0–80; HTMLs sanitizados ("" →
  NULL); `custom_css` aparado e filtrado ("" → NULL; R88); fontes = marcadas
  (filtradas, únicas, vazias fora) + extras filtradas, em JSON
  (`JSON_UNESCAPED_UNICODE`) ou NULL; tamanhos filtrados a `[0-9a-z.]` em
  minúsculas, únicos, em ordem numérica, JSON ou NULL; `default_font`
  filtrada (R88); `default_font_size` filtrado;
  `is_default` e `active` por `!empty`. Nos campos opcionais (descrição,
  HTMLs, CSS, fonte e tamanho padrão) o valor "0" vira NULL (o `?:` do PHP),
  e o `array_filter` descarta "0" das listas de fontes e tamanhos; o nome "0"
  é aceito.
- **R93** Imagens (`admin_layouts.php:337-363,416-433`): ordem logo → fundo →
  fundo da capa, parando no primeiro erro; tipo pelo **conteúdo** (PNG, JPEG e,
  só no logo, WEBP); mensagens "Imagem inválida em "`<campo>`": envie
  PNG/JPG/WEBP." (ou "PNG/JPG"), "Imagem "`<campo>`" excede o tamanho máximo
  de `<N>` MB." e "Falha ao salvar a imagem." — `<campo>` é o nome do campo do
  PHP (`logo`, `background`, `cover_background`); arquivo em
  `uploads/layouts/<campo>_<16 hex>.<ext>`, caminho gravado
  `uploads/layouts/...`; "remover" grava NULL; o arquivo antigo **não** é
  apagado; com erro, aviso e volta ao formulário **sem gravar** (arquivos já
  enviados no mesmo pedido ficam no disco).
- **R94** Padrão único: marcar "Layout padrão" zera `is_default` de todos antes
  de gravar (`admin_layouts.php:435-437`).
- **R95** Depois de gravar (`admin_layouts.php:439-454`): auditoria
  `layout.update` ou `layout.create` com `{"name": ...}`, entidade
  `intra_layouts`, **módulo `admin`**; aviso "Layout salvo."; volta ao
  formulário.
- **R96** Exclusão (`admin_layouts.php:457-479`): exige `delete` e CSRF; em
  uso nas páginas de algum documento (`intra_documents.layout_id` ou
  `doc_documents.layout_id`; tabela ausente é ignorada) → desativa
  (`active = 0, is_default = 0`) e avisa "Layout em uso por documentos — foi desativado em
  vez de excluído."; senão `DELETE` e "Layout excluído." — **também quando o id
  não existia**; auditoria `layout.delete` sem detalhes, módulo `admin`, nos
  dois casos. Uso só como capa ou só em versões **não** impede a exclusão
  (`ON DELETE SET NULL` na capa; versões sem chave estrangeira — R47).
- **R97** Pré-visualização da Administração (`admin_layouts.php:481-506`):
  exige `view`; 404 "Layout não encontrado."; amostra própria (três seções);
  capa com o modelo quando `cover_html` não é vazio (**sem** conferir `kind`,
  diferente de R58); `meta` com subtítulo "Pré-visualização do layout", código
  "DOC-000", setor "Qualidade", autor = usuário logado; sem fonte explícita
  (vale a padrão do layout); barra "Pré-visualização do layout: `<nome>`" +
  "Testar impressão/PDF" + "Voltar" (lista da Administração).
- **R98** Layout semeado na instalação: "Padrão A4 (retrato)", margens
  25/15/20/15, cabeçalho e rodapé com variáveis, alturas 18 e 12, padrão e
  ativo (`sql/schema.sql:282-290`).

### I. Auditoria — exatamente como o `Audit::log` grava

`audit_log(user_id, module, action, entity, entity_id, details, ip_address)`;
`details` = `json_encode(..., JSON_UNESCAPED_UNICODE)` (barra escapada `\/`,
números como números); `entity_id` como texto; IP como o `Audit::ip()`
(`core/src/Audit.php:10-35`). No app novo: `registrarAuditoria` já faz isso.

| R   | Ação                        | Entidade          | entity_id | Detalhes                                 | Módulo     |
| --- | --------------------------- | ----------------- | --------- | ---------------------------------------- | ---------- |
| R30 | `intranet.document_create`  | `intra_documents` | id novo   | `{"title":"<título>"}`                   | `intranet` |
| R34 | `intranet.document_update`  | `intra_documents` | id        | `{"v":<versão>,"note":"<nota aparada>"}` | `intranet` |
| R17 | `intranet.document_delete`  | `intra_documents` | id        | `{"title":"<título gravado>"}`           | `intranet` |
| R45 | `intranet.document_restore` | `intra_documents` | id        | `{"restored":<N>,"new":<M>}`             | `intranet` |
| R95 | `layout.create`             | `intra_layouts`   | id novo   | `{"name":"<nome>"}`                      | `admin`    |
| R95 | `layout.update`             | `intra_layouts`   | id        | `{"name":"<nome>"}`                      | `admin`    |
| R96 | `layout.delete`             | `intra_layouts`   | id pedido | NULL                                     | `admin`    |

Não são auditados (paridade): visualizar, imprimir, a cópia pública, o
histórico. O PDF do servidor (novo) também não é auditado (§5.2).

### J. Mensagens (avisos "flash" e páginas de erro)

| Tipo    | Texto exato                                                                              | Origem                                   |
| ------- | ---------------------------------------------------------------------------------------- | ---------------------------------------- |
| sucesso | Documento excluído.                                                                      | `documents.php:22`                       |
| erro    | Documento não encontrado.                                                                | `editor.php:21`, `history.php:17`        |
| erro    | Informe o título do documento.                                                           | `editor.php:40`                          |
| erro    | Nenhum layout de documento ativo — cadastre um em Administração > Layouts de documentos. | `editor.php:42`                          |
| sucesso | Documento salvo — versão v`<N>` registrada.                                              | `editor.php:72`                          |
| sucesso | Documento salvo (sem alterações de conteúdo).                                            | `editor.php:72`                          |
| sucesso | Documento criado (v1).                                                                   | `editor.php:91`                          |
| sucesso | Versão v`<N>` restaurada como v`<M>`.                                                    | `history.php:43`                         |
| erro    | Informe o nome do layout.                                                                | `admin_layouts.php:373`                  |
| erro    | Imagem inválida em "`<campo>`": envie `<TIPOS>`.                                         | `admin_layouts.php:346`                  |
| erro    | Imagem "`<campo>`" excede o tamanho máximo de `<N>` MB.                                  | `admin_layouts.php:350`                  |
| erro    | Falha ao salvar a imagem.                                                                | `admin_layouts.php:359`                  |
| sucesso | Layout salvo.                                                                            | `admin_layouts.php:453`                  |
| aviso   | Layout em uso por documentos — foi desativado em vez de excluído.                        | `admin_layouts.php:472`                  |
| sucesso | Layout excluído.                                                                         | `admin_layouts.php:475`                  |
| 404     | Página não encontrada na Intranet.                                                       | `modules/intranet/index.php:27`          |
| 404     | Documento não encontrado.                                                                | `render.php:88`                          |
| 404     | Layout não encontrado.                                                                   | `render.php:21`, `admin_layouts.php:486` |
| 404     | Documento não disponível / O link é inválido ou o documento não está mais público.       | `render.php:54-56`                       |
| 404     | Módulo não encontrado ou desativado.                                                     | `index.php:53`                           |
| 403     | Você não tem acesso a este módulo. Solicite ao administrador.                            | `index.php:74`                           |
| 403     | Você não tem permissão para esta ação. Solicite ao administrador.                        | `Perms.php:212`                          |
| 403     | Você não tem permissão para gerenciar layouts de documentos.                             | `admin_layouts.php:28`                   |
| 500     | Nenhum layout cadastrado — crie um em Administração > Layouts de documentos.             | `render.php:118`                         |

Páginas de erro do PHP (`core/src/Layout.php:120-140`): títulos "Acesso
negado" (403), "Página não encontrada" (404), "Erro interno" (500), botão
"Início". No app novo, a API responde `{ erro, mensagem }` com esses textos e
a tela mostra o mesmo título e mensagem.

### K. Estado final de cada requisito (servidor, tela e integração)

Cada requisito com o que o servidor faz, o que a tela faz, o que a etapa
Integrar conferiu contra o PHP vivo e o estado final. Servidor: **feito** =
implementado e coberto por teste; **dados** = o servidor entrega tudo o que
a tela precisa; **tela** = só comportamento de tela. Web: **feito** =
implementado em `apps/web` (e, onde citado, provado no e2e); **—** = nada a
fazer na tela (regra do servidor ou do papel, que a tela só mostra no
iframe). Integração: o que foi conferido com o PHP de verdade no mesmo
banco, pela tela dos dois lados (`int`) ou no Chromium (`imp`); **—** = já
coberto pelos diferenciais de servidor (`fluxos`, `interop`, `papel`...).
Estado final: **feito** = paridade conferida; entre parênteses, a
divergência deliberada de §4 que vale para o requisito.

Testes do servidor (em `apps/api/test/`): `rotas` = `integracao/intranet-rotas`,
`pdf` = `integracao/intranet-pdf`, `fluxos` = `diferencial/intranet-fluxos`
(a mesma operação no PHP vivo e no app novo), `interop` =
`diferencial/intranet-interoperacao`, `papel` / `san` / `css` / `sel` /
`quill` = `diferencial/documentos-{papel,sanitizador,css,selecao,quill-navegador}`,
`contratos` = `diferencial/intranet-contratos`, `menu` =
`diferencial/menu-e-marca`, `perm` = `diferencial/permissoes`, `leves` =
`integracao/consultas-leves` (lista, histórico e layouts só com as colunas
da tela, com o heap curto — etapa de fechamento).

E2E da tela (em `apps/web/e2e/`): `doc` = `intranet-documentos.spec.ts`,
`acesso` = `intranet-permissoes.spec.ts`, `lay` = `layouts.spec.ts`, `cel` =
`intranet-celular-teclado.spec.ts`, `est` = `estados.spec.ts`, `shell` =
`shell.spec.ts`.

Integração (etapa Integrar, §6.8): `int` = `apps/web/e2e/interoperacao-php.spec.ts`
(o PHP vivo e o app novo lado a lado, pela tela, no mesmo banco); `imp` =
`apps/api/test/diferencial/intranet-impressao.test.ts` (o papel e a
impressão dos dois lados e o PDF do servidor, no Chromium).

| R   | Servidor | Prova no servidor                                                                  | Web   | Prova na tela                                                | Integração                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Estado final                                                                                                                                                                     |
| --- | -------- | ---------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | feito    | catálogo gerado, `contratos`                                                       | feito | `shell` (topo e menu)                                        | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R2  | feito    | catálogo, `rotas` (matriz)                                                         | feito | `acesso` (botões por permissão)                              | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R3  | feito    | `perm` (expand dos presets)                                                        | feito | `acesso` (contas com os presets editor e leitor)             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R4  | feito    | `menu`                                                                             | feito | `shell`, `acesso` (itens por permissão)                      | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R5  | feito    | `rotas` (autenticadas e cópia pública; 404 antes da sessão e da permissão, fid-07) | feito | `acesso` (desativado na tela e na cópia pública; sem acesso) | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R6  | dados    | curinga 404 da API; texto na tela                                                  | feito | `shell` (página desconhecida)                                | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R7  | feito    | nega-por-padrão, `rotas` (401)                                                     | feito | `doc` (cópia pública sem sessão)                             | `int` (cópia pública do PHP e do app novo, sem sessão)                                                                                                                                                                                                                                                                                                                                                                                                                                                         | feito                                                                                                                                                                            |
| R8  | feito    | `rotas` (403, CSRF)                                                                | feito | `acesso` (recusa na tela e 403 da API)                       | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R9  | feito    | `rotas` (matriz da exclusão)                                                       | feito | `acesso`                                                     | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R10 | feito    | `rotas` (curingas do LIKE)                                                         | feito | `doc` (busca)                                                | `int` (busca pelo título nas duas listas)                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | feito                                                                                                                                                                            |
| R11 | feito    | `rotas`                                                                            | feito | `doc` (envia ao mudar)                                       | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R12 | feito    | `rotas` (ordem; limite 300 com 301 documentos), `leves`                            | feito | na ordem do servidor                                         | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R13 | dados    | `rotas`                                                                            | feito | `doc` (selos, layout, versão, "por")                         | `int` (a mesma linha nas duas listas)                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | feito                                                                                                                                                                            |
| R14 | tela     | —                                                                                  | feito | `doc`                                                        | `int` (excluído no app novo some da lista do PHP)                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R15 | tela     | —                                                                                  | feito | `doc`, `acesso`                                              | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R16 | dados    | `rotas` (link público absoluto)                                                    | feito | `doc` (ordem e cópia do link), `acesso`                      | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R17 | feito    | `rotas`, `fluxos`                                                                  | feito | `doc` (aviso, volta sem filtros)                             | `int` (excluir no app novo: some do PHP, versões juntas)                                                                                                                                                                                                                                                                                                                                                                                                                                                       | feito                                                                                                                                                                            |
| R18 | feito    | `rotas` (D1)                                                                       | feito | `doc` (404 → lista com aviso), `acesso` (D1)                 | `int` (excluído → aviso no PHP)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | feito (D1)                                                                                                                                                                       |
| R19 | tela     | —                                                                                  | feito | `doc`                                                        | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R20 | dados    | `rotas` (`semLayoutAtivo`)                                                         | feito | `est`                                                        | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R21 | dados    | `sel` (layouts do editor)                                                          | feito | `doc`, `cel` (rótulos), `lay` (layout novo no editor)        | `int` (campos e capa lidos dos dois lados)                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | feito                                                                                                                                                                            |
| R22 | dados    | `layoutAtualId`; a reserva de fonte é tela                                         | feito | `doc` (padrão pré-selecionado); reserva de fonte na tela     | `int` (fonte e tamanho do documento ao reabrir)                                                                                                                                                                                                                                                                                                                                                                                                                                                                | feito                                                                                                                                                                            |
| R23 | tela     | —                                                                                  | feito | `lay` (trocar layout), `cel` (capa; aviso de saída)          | `int` (trocar o layout: mesmas listas, mesma escolha)                                                                                                                                                                                                                                                                                                                                                                                                                                                          | feito                                                                                                                                                                            |
| R24 | tela     | `quill` (formatos que o servidor recebe)                                           | feito | `doc` (barra, fonte pela barra, cor)                         | `int` (a mesma digitação, o colar do Word/Docs e a reabertura com estilo: o mesmo HTML; corrigido na etapa)                                                                                                                                                                                                                                                                                                                                                                                                    | feito (D22: no PHP também, desde 08/12/2026, e no modelo do editor, ao dividir um trecho, desde 09/12/2026; a ordem dos formatos no colar, R31, igual nos dois desde 09/12/2026) |
| R25 | tela     | —                                                                                  | feito | `lay` (largura da folha); D21                                | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito (D21: no PHP também, desde 08/12/2026)                                                                                                                                     |
| R26 | feito    | `rotas`, `fluxos` (D11 é tela)                                                     | feito | `doc` (título obrigatório no navegador); D11                 | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito (D11)                                                                                                                                                                      |
| R27 | feito    | `rotas`, `fluxos`                                                                  | —     | servidor                                                     | `int`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | feito                                                                                                                                                                            |
| R28 | feito    | `sel`                                                                              | —     | servidor (a tela envia os campos)                            | `int` (capa gravada igual)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | feito                                                                                                                                                                            |
| R29 | feito    | `rotas`, `fluxos`                                                                  | feito | `acesso` (sem publicar: mantém o status)                     | `int` (publicar e despublicar de um lado vale no outro)                                                                                                                                                                                                                                                                                                                                                                                                                                                        | feito                                                                                                                                                                            |
| R30 | feito    | `fluxos`                                                                           | feito | `doc`                                                        | `int` (criar nos dois: mesmos campos)                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | feito                                                                                                                                                                            |
| R31 | feito    | `fluxos`                                                                           | feito | `doc` (só o status: sem versão)                              | `int` (abrir e salvar sem mexer no outro lado: sem versão; formatado pela barra em ordens comuns, na Intranet, na capa, em Documentos e nos Comunicados do RH: sem versão já na 1ª reabertura, nos dois lados e no cruzado; cor e fundo, fonte e tamanho, alinhamento e recuo no mesmo elemento, três vezes seguidas: sem versão; formato escolhido com o cursor parado e salvo em seguida: sem o marcador do Quill no banco e sem versão ao reabrir; marcador já gravado: some ao abrir, sem espaço no lugar) | feito (D22 também no PHP, 08/12/2026; ordem dos formatos, forma da abertura no salvar e marcador de cursor, nos dois, 09/12/2026)                                                |
| R32 | feito    | `fluxos`                                                                           | feito | `doc`                                                        | `int` (versões dos dois lados em sequência)                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | feito                                                                                                                                                                            |
| R33 | feito    | `fluxos` (`updated_at`)                                                            | —     | servidor                                                     | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R34 | feito    | `fluxos`                                                                           | feito | `doc` (avisos)                                               | `int` (avisos nas duas telas)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | feito                                                                                                                                                                            |
| R35 | feito    | `rotas` (D8)                                                                       | —     | servidor (D8)                                                | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito (D8)                                                                                                                                                                       |
| R36 | dados    | `rotas`                                                                            | feito | `doc`, `acesso`                                              | `int` (o mesmo token nos dois links)                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | feito                                                                                                                                                                            |
| R37 | feito    | `rotas` (D2)                                                                       | —     | servidor (D2)                                                | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito (D2)                                                                                                                                                                       |
| R38 | feito    | `rotas` (D10)                                                                      | feito | `maxlength` da nota; o resto é servidor (D10)                | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito (D10)                                                                                                                                                                      |
| R39 | feito    | `fluxos`                                                                           | feito | `doc`                                                        | `int`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | feito                                                                                                                                                                            |
| R40 | feito    | `rotas` (D1)                                                                       | feito | o mesmo caminho de R18                                       | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito (D1)                                                                                                                                                                       |
| R41 | dados    | `rotas`, `interop`, `leves`                                                        | feito | `doc`                                                        | `int` (o mesmo histórico nas duas telas)                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | feito                                                                                                                                                                            |
| R42 | tela     | —                                                                                  | feito | `doc`                                                        | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R43 | tela     | —                                                                                  | feito | `doc`                                                        | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R44 | feito    | `rotas` (matriz)                                                                   | feito | `acesso` (editor restaura)                                   | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R45 | feito    | `fluxos`                                                                           | feito | `doc`, `acesso`                                              | `int` (restaurar no PHP e ver no app novo; e o contrário)                                                                                                                                                                                                                                                                                                                                                                                                                                                      | feito                                                                                                                                                                            |
| R46 | feito    | `fluxos`                                                                           | —     | servidor                                                     | `int`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | feito                                                                                                                                                                            |
| R47 | feito    | `rotas` (D9)                                                                       | —     | servidor (D9)                                                | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito (D9)                                                                                                                                                                       |
| R48 | feito    | `rotas`                                                                            | feito | `acesso` (print sem export é recusado)                       | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R49 | feito    | `rotas`, `interop` (`v=1`)                                                         | feito | `doc` (v1), `acesso` (sem history.view)                      | `int` (v1 no papel dos dois lados)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | feito                                                                                                                                                                            |
| R50 | feito    | `rotas` (500 `sem_layout`)                                                         | feito | a tela mostra o 500 com o texto                              | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R51 | feito    | `rotas`, `interop`                                                                 | —     | servidor                                                     | `imp`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | feito                                                                                                                                                                            |
| R52 | feito    | `interop` (papel idêntico)                                                         | —     | servidor (papel)                                             | `int`, `imp` (o mesmo papel)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | feito                                                                                                                                                                            |
| R53 | dados    | `rotas` (`VisualizacaoDocumento`)                                                  | feito | `doc` (barra, selo, Editar, Voltar)                          | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito (D7)                                                                                                                                                                       |
| R54 | tela     | — (D7)                                                                             | feito | `doc` (print() do iframe, 400 ms)                            | `imp` (`page=print` × papel do iframe)                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | feito (D7)                                                                                                                                                                       |
| R55 | feito    | `rotas` (o mesmo 404 em todo caso)                                                 | feito | `doc` (despublicado → indisponível)                          | `int` (despublicado fecha os dois links)                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | feito (D15)                                                                                                                                                                      |
| R56 | feito    | `interop` (cópia pública)                                                          | feito | `doc` (&pdf=1)                                               | `int`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | feito                                                                                                                                                                            |
| R57 | feito    | `rotas`, `interop`                                                                 | feito | `doc` (link copiado)                                         | `int` (mesmo token ao republicar)                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito (D13, D14)                                                                                                                                                                 |
| R58 | feito    | `interop` (prévia da Intranet)                                                     | feito | `lay`                                                        | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R59 | tela     | redirecionamento                                                                   | feito | `lay`                                                        | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R60 | feito    | `papel`, `interop`                                                                 | —     | servidor (papel)                                             | `imp` (HTML)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | feito                                                                                                                                                                            |
| R61 | feito    | `papel`, `pdf` (tamanhos)                                                          | —     | servidor (papel)                                             | `imp` (A4, A5, Carta paisagem, Ofício)                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | feito                                                                                                                                                                            |
| R62 | feito    | `papel`                                                                            | feito | `doc`, `lay` (@page no papel)                                | `imp` (tamanho de página no PDF)                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | feito                                                                                                                                                                            |
| R63 | feito    | `papel`                                                                            | —     | servidor (papel)                                             | `imp` (margens por página)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | feito                                                                                                                                                                            |
| R64 | feito    | `papel`, `pdf` (toda página)                                                       | feito | `doc`, `lay` (cabeçalho no papel)                            | `imp` (fixos em toda página)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | feito                                                                                                                                                                            |
| R65 | feito    | `papel` (script), `pdf` (promover)                                                 | —     | servidor (papel)                                             | `imp` (em fluxo: promovido; alto demais, no corpo)                                                                                                                                                                                                                                                                                                                                                                                                                                                             | feito                                                                                                                                                                            |
| R66 | feito    | `papel`                                                                            | —     | servidor (papel)                                             | `imp` (imagem do conteúdo)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | feito                                                                                                                                                                            |
| R67 | feito    | `papel`, `pdf` (fundo embutido)                                                    | —     | servidor (papel)                                             | `imp` (fundo em toda página)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | feito                                                                                                                                                                            |
| R68 | feito    | `papel`, `pdf` (capa na 1ª folha)                                                  | feito | `cel` (capa na primeira folha)                               | `imp` (capa com modelo, fundo e cabeçalho)                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | feito; corrigido nos dois lados em 09/12/2026 (capa entre o cabeçalho e o rodapé, §11 item 13)                                                                                   |
| R69 | feito    | `papel`                                                                            | —     | servidor (papel)                                             | `imp`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | feito                                                                                                                                                                            |
| R70 | feito    | `papel`                                                                            | feito | `doc` (classe da fonte com regra no papel)                   | `imp`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | feito                                                                                                                                                                            |
| R71 | feito    | `papel`                                                                            | —     | servidor (papel)                                             | `imp` (tabela, listas, citação, código)                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | feito                                                                                                                                                                            |
| R72 | feito    | `papel`                                                                            | —     | servidor (papel)                                             | `imp`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | feito                                                                                                                                                                            |
| R73 | feito    | `papel`                                                                            | —     | servidor (papel)                                             | `imp` (quebras iguais nas 9 páginas)                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | feito                                                                                                                                                                            |
| R74 | feito    | `papel` (script idêntico)                                                          | feito | o script do papel roda no iframe                             | `imp` (folhas na tela, pixel a pixel)                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | feito                                                                                                                                                                            |
| R75 | feito    | `css`, `papel` (D3)                                                                | —     | servidor (papel)                                             | `imp` (CSS adicional)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | feito (D3)                                                                                                                                                                       |
| R76 | feito    | `papel` (D4)                                                                       | —     | servidor (papel)                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito (D4)                                                                                                                                                                       |
| R77 | feito    | `papel`, `sel`                                                                     | —     | servidor (papel)                                             | `int` (fontes do layout no editor)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | feito                                                                                                                                                                            |
| R78 | feito    | `papel`                                                                            | feito | `doc` (título), `lay` (logo)                                 | `imp` (cabeçalho, rodapé e capa)                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | feito                                                                                                                                                                            |
| R79 | feito    | `sel`                                                                              | —     | servidor (papel)                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R80 | feito    | `papel`                                                                            | —     | servidor (papel)                                             | `int` (fontes extras nos dois editores)                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | feito                                                                                                                                                                            |
| R81 | feito    | `san`                                                                              | —     | servidor (papel)                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R82 | feito    | `san`, `quill` (HTML5)                                                             | —     | servidor (papel)                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito; gabarito do PHP 8.4 gerado em 10/12/2026 (§6.1)                                                                                                                           |
| R83 | feito    | `san`, `quill`                                                                     | —     | servidor (papel)                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R84 | feito    | `san`, `quill`                                                                     | —     | servidor (papel)                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R85 | feito    | `san`                                                                              | —     | servidor (papel)                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito; no papel, D6                                                                                                                                                              |
| R86 | feito    | `san`                                                                              | —     | servidor (papel)                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R87 | feito    | `css`                                                                              | —     | servidor (papel)                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R88 | feito    | `css`, `papel` (D3–D5)                                                             | —     | servidor (papel)                                             | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito (D3–D5)                                                                                                                                                                    |
| R89 | feito    | `rotas` (chave de Documentos serve)                                                | feito | `lay` (chave de Documentos)                                  | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R90 | dados    | `rotas` (contagem "Documentos": corrigida na etapa Web), `leves`                   | feito | `lay`                                                        | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R91 | dados    | `rotas` (`LayoutParaEdicao`)                                                       | feito | `lay`                                                        | `int` (formulário lido dos dois lados)                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | feito                                                                                                                                                                            |
| R92 | feito    | `fluxos`                                                                           | feito | `lay` (outras fontes filtradas)                              | `int` (gravado num lado, salvo sem mexer no outro: a mesma linha)                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito (D19, D23)                                                                                                                                                                 |
| R93 | feito    | `rotas`, `fluxos`                                                                  | feito | `lay` (logo, imagem inválida)                                | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito (D20)                                                                                                                                                                      |
| R94 | feito    | `fluxos`                                                                           | —     | servidor                                                     | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R95 | feito    | `fluxos` (módulo `admin`)                                                          | feito | `lay` (aviso, volta ao formulário)                           | `int` (aviso nas duas telas)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | feito                                                                                                                                                                            |
| R96 | feito    | `fluxos`                                                                           | feito | `lay` (em uso e livre)                                       | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R97 | feito    | `interop` (prévia da Administração)                                                | feito | `lay`                                                        | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | feito                                                                                                                                                                            |
| R98 | —        | semeado pela instalação do PHP                                                     | —     | —                                                            | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | — (instalação do PHP)                                                                                                                                                            |

Resumo: no servidor, 76 feitos, 11 com os dados prontos para a tela, 10 só
de tela, 1 sem código (R98, semeado pela instalação do PHP). Na tela,
64 feitos — todos os marcados "dados" ou "tela" no servidor e os
do papel que o e2e confere no iframe; os demais (34) não têm o que fazer na
tela. Na integração, 51 requisitos conferidos de novo contra o PHP vivo
(32 pela tela dos dois lados, 20 no Chromium; R52 nos dois). Estado final:
97 feitos — 20 com uma divergência deliberada de §4 (em R24 e R31, a D22,
que era um defeito do PHP: o app novo não o tinha, e desde 08/12/2026 o PHP
também não) —, R98 sem código.
Nenhum requisito ficou pendente. Uma diferença de paridade achada na
integração foi corrigida (R24: o colar do Word, do Google Docs e de páginas
e a reabertura de conteúdo com estilo perdiam a formatação só no app novo,
por causa da CSP). Dois defeitos comuns aos dois lados, achados na
integração, foram corrigidos nos dois ao mesmo tempo em 09/12/2026: o
cabeçalho da capa cobria o conteúdo dela (R68) e abrir e salvar sem mexer
criava versão por causa da ordem das classes e do `style` que o Quill escreve
(R31; §2.C e §11, item 16).

---

## 3. Superfície nova

### 3.1 API autenticada do módulo — `{BASE_PATH}/api/intranet/...`

Contexto autenticado (sessão → CSRF → troca de senha → permissão antes do
corpo), `config.modulo = 'intranet'`, auditoria com módulo `intranet`. "+"
indica a permissão conferida também no handler (a lista de `config.perm`
basta com uma; o PHP exige duas em alguns casos).

| Método | Caminho                                     | `config.perm`                        | No handler                                                                    | Contrato (`@unificar/shared`)                                   | PHP                                |
| ------ | ------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------- |
| GET    | `/documentos`                               | `documents.view`                     | —                                                                             | `FiltroDocumentos` → `ListaDocumentosResposta`                  | `page=documents`                   |
| DELETE | `/documentos/:id`                           | `documents.delete`                   | + `documents.view` (R17)                                                      | `ParamId` → `ExclusaoDocumentoResposta`                         | `documents` POST `delete`          |
| GET    | `/editor`                                   | `documents.create`                   | —                                                                             | → `DadosEditor` (`documento: null`)                             | `page=editor`                      |
| GET    | `/editor/:id`                               | `documents.edit`                     | 404 se não existe                                                             | `ParamId` → `DadosEditor`                                       | `page=editor&id`                   |
| POST   | `/documentos`                               | `documents.create`                   | `documents.publish` decide status/is_public                                   | `SalvarDocumentoEntrada` → `SalvarDocumentoResposta`            | `editor` POST sem id               |
| PUT    | `/documentos/:id`                           | `documents.edit`                     | idem                                                                          | `ParamId`, `SalvarDocumentoEntrada` → `SalvarDocumentoResposta` | `editor` POST com id               |
| GET    | `/documentos/:id/historico`                 | `history.view`                       | —                                                                             | `ParamId` → `HistoricoResposta`                                 | `page=history`                     |
| POST   | `/documentos/:id/versoes/:versao/restaurar` | `history.restore`                    | + `history.view` (R44)                                                        | `ParamVersao` → `RestauracaoResposta`                           | `history` POST `restore`           |
| GET    | `/documentos/:id/visualizacao`              | `documents.view`, `documents.export` | modo `ver` → `view`; `imprimir` → `export`; + `history.view` se versão antiga | `ConsultaPaginaDocumento` → `VisualizacaoDocumento`             | `page=view` / `page=print` (barra) |
| GET    | `/documentos/:id/pagina`                    | idem                                 | idem                                                                          | `ConsultaPaginaDocumento` → `text/html` (§3.4)                  | `page=view` / `page=print` (papel) |
| GET    | `/documentos/:id/pdf`                       | `documents.export`                   | + `history.view` se versão antiga                                             | `ConsultaPdf` → `application/pdf` (§5)                          | **novo**                           |
| GET    | `/layouts/:id/previa`                       | `layouts.view`                       | —                                                                             | `ParamId` → `text/html`                                         | `page=preview`                     |

Respostas de erro: `ErroApi` com os textos de §2.J — 404 `nao_encontrado`,
403 `permissao`, 422 `validacao` para as regras de negócio (título, layout,
limites), 500 `sem_layout` para R50. A ordem das validações da gravação é a
de R26, com as de D10 depois.

### 3.2 API do núcleo — cadastro de layouts, `{BASE_PATH}/api/layouts/...`

Os layouts são do núcleo (R89): rotas em `apps/api/src/rotas/layouts.ts`, no
contexto autenticado, **fora** do prefixo de módulo (a regra "rota de módulo
só exige chave do próprio módulo" não se aplica a elas). `config.perm` é a
lista `<slug>:layouts.<ação>` de todos os módulos do catálogo que declaram o
recurso `layouts` (calculada do `CATALOGO`; hoje `intranet` e `documentos`) —
o admin global tem todas as chaves. A recusa usa o texto próprio "Você não
tem permissão para gerenciar layouts de documentos." (opção de mensagem no
`config` da rota). Auditoria com módulo `admin` (R95), entidade
`intra_layouts`.

| Método | Caminho               | Ação     | Contrato                                                            | PHP                    |
| ------ | --------------------- | -------- | ------------------------------------------------------------------- | ---------------------- |
| GET    | `/layouts`            | `view`   | → `ListaLayoutsResposta`                                            | `a=layouts`            |
| GET    | `/layouts/:id/resumo` | `view`   | → `ResumoLayout` (nome para a barra da pré-visualização)            | —                      |
| GET    | `/layouts/:id/previa` | `view`   | → `text/html` (amostra R97)                                         | `a=layout_preview`     |
| GET    | `/layouts/:id`        | `edit`   | → `LayoutParaEdicao`                                                | `a=layout_form&id`     |
| POST   | `/layouts`            | `create` | multipart: `SalvarLayoutCampos` + arquivos → `SalvarLayoutResposta` | `a=layout_save` sem id |
| PUT    | `/layouts/:id`        | `edit`   | idem                                                                | `a=layout_save` com id |
| DELETE | `/layouts/:id`        | `delete` | → `ExclusaoLayoutResposta`                                          | `a=layout_delete`      |

Multipart com `@fastify/multipart`: arquivos `logo`, `fundo`, `fundoCapa`
(limites de `IMAGENS_LAYOUT`, tipo conferido pelos bytes iniciais — PNG
`89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, WEBP `RIFF....WEBP`), gravados no
`uploads/layouts/` do PHP (`UPLOADS_DIR`, mesmo nome de arquivo do PHP). O
usuário do serviço do Node precisa de escrita nessa pasta (implantação).

### 3.3 API pública — `{BASE_PATH}/api/publico/intranet/...`

Contexto público (sem sessão, limite por IP, sem `Set-Cookie`). Respeita R5
(módulo desativado → 404).

| Método | Caminho             | Contrato                                        | PHP                   |
| ------ | ------------------- | ----------------------------------------------- | --------------------- |
| GET    | `/documento`        | `ConsultaCopiaPublica` → `CopiaPublicaResposta` | `page=public` (barra) |
| GET    | `/documento/pagina` | `ConsultaCopiaPublica` → `text/html`            | `page=public` (papel) |

O token vai na **query** (D14). O 404 tem os dois textos de R55.

### 3.4 As páginas do papel (`text/html`)

`/documentos/:id/pagina`, `/layouts/:id/previa` (módulo e núcleo) e
`/publico/intranet/documento/pagina` devolvem o HTML do porte de
`renderHtml` **sem** barra (`toolbar` vazio) e sem autoimpressão — a barra e
a impressão automática ficam na tela (D7). Cabeçalhos próprios, que
substituem a CSP global só nessas respostas:

```
Content-Type: text/html; charset=utf-8
Cache-Control: no-store                      (escopo da API)
Content-Security-Policy: default-src 'none'; style-src 'nonce-<N>'; style-src-attr 'unsafe-inline';
  script-src 'nonce-<N>'; img-src data: <LEGACY_URL>/uploads/layouts/ <LEGACY_URL>/uploads/intranet/; font-src 'self' data:;
  base-uri 'none'; form-action 'none'; frame-ancestors 'self'; object-src 'none'
Referrer-Policy: no-referrer                 (o helmet já envia)
X-Robots-Tag: noindex, nofollow              (só na cópia pública — D15)
```

- `<N>` é um nonce aleatório por resposta, posto no `<style>` e no `<script>`
  do porte. Um `</style><script>` que escapasse dos filtros (D3, D4) não
  executa: não tem o nonce.
- `style-src-attr 'unsafe-inline'` é necessário: o Quill grava cores e
  alinhamentos em atributos `style`, e os cabeçalhos dos layouts também. Os
  atributos já passaram pelo `HtmlSanitizer` (sem `url(`, `expression`, `<`,
  `>`, `\`).
- `img-src` deixa o logo e o fundo do layout (`/uploads/layouts/...` e
  `/uploads/intranet/...`, mesma origem em produção) e as imagens embutidas;
  imagem de terceiros não carrega (D6). Até a correção 1 do porte de
  Documentos era `'self' data:`: um `<img>` relativo no conteúdo fazia o
  navegador de quem abre o papel chamar, com o cookie dele, rotas da própria
  origem que auditam (`porte-documentos.md`, X18 e PD21).
- As URLs das imagens do layout seguem `core_url()`: `LEGACY_URL` +
  caminho gravado (`uploads/layouts/...`). No PDF, viram `data:` (§5).

### 3.5 Rotas da web — `{BASE_PATH}/...`

| Rota                                        | Tela                                                         | Exige (pelo `/me`)                |
| ------------------------------------------- | ------------------------------------------------------------ | --------------------------------- |
| `/intranet`                                 | redireciona para `/intranet/documentos`                      | alguma permissão na Intranet      |
| `/intranet/documentos?q=&status=`           | lista (§2.B)                                                 | `documents.view`                  |
| `/intranet/editor`                          | novo documento (§2.C)                                        | `documents.create`                |
| `/intranet/editor/:id`                      | editar documento                                             | `documents.edit`                  |
| `/intranet/documentos/:id/historico`        | histórico (§2.D)                                             | `history.view`                    |
| `/intranet/documentos/:id/ver?v=`           | barra + `<iframe>` do papel (fora do shell, tela cheia)      | `documents.view`                  |
| `/intranet/documentos/:id/imprimir?v=`      | idem e imprime sozinho (R54)                                 | `documents.export`                |
| `/intranet/layouts`                         | redireciona para `/admin/layouts` (R59)                      | `intranet:layouts.view`           |
| `/intranet/layouts/:id/previa`              | pré-visualização pela Intranet (R58)                         | `intranet:layouts.view`           |
| `/admin/layouts`                            | lista de layouts (R90)                                       | `layouts.view` em algum módulo    |
| `/admin/layouts/novo`, `/admin/layouts/:id` | formulário (R91)                                             | `layouts.create` / `layouts.edit` |
| `/admin/layouts/:id/previa`                 | pré-visualização da Administração (R97)                      | `layouts.view` em algum módulo    |
| `/publico/intranet/documento?token=&pdf=1`  | cópia pública: barra + `<iframe>`, **sem** login e sem shell | —                                 |

"Salvar em PDF / Imprimir" chama `iframe.contentWindow.print()`: o navegador
imprime o documento do iframe com o `@page` dele, depois de o script do papel
ter rodado (R65). "Imprimir" automático: 400 ms depois do `load` do iframe.
"Baixar PDF" (novo) baixa `/documentos/:id/pdf?v=`; aparece na barra da
visualização e na linha da lista, com `documents.export`. Avisos de sucesso,
erro e aviso aparecem na tela de destino com os textos de §2.J.

O editor é um componente React sobre o **quill 2.0.3** do npm (a mesma versão
que o PHP carrega do CDN — mesmo HTML gravado), com a barra, as classes de
fonte/tamanho e o aviso de saída de `doc-editor.js` (R23–R25); o CSS do Quill
e o da folha (`doc-editor.css`) entram pelo Vite.

**Como ficou na etapa Web** (rotas em `apps/web/src/main.tsx`):

- As telas de dentro do shell seguem o HTML do PHP classe a classe (mesmos
  títulos, ícones, selos, cartões e textos); a comparação foi feita com
  capturas lado a lado do PHP rodando no mesmo banco (`php -S`). A
  permissão de cada tela vem do `/me` e só esconde: a recusa da tela usa o
  texto do `core_require` e, se alguém chamar a API à mão, o servidor
  responde 403 (os e2e conferem os dois lados).
- A porta da Intranet (`AreaDaIntranet`) faz o que o `index.php` faz antes
  da página: módulo desativado → 404 "Módulo não encontrado ou desativado.";
  sem permissão nenhuma → 403 "Você não tem acesso a este módulo.".
- Os avisos (`Core\Flash`) ficam em memória com a rota de destino: aparecem
  uma vez no topo, fecham pelo botão e somem em 8 s (`assets/core/app.js`);
  voltar ou recarregar não os repete.
- `/admin/*` mostra o menu da Administração (`admin_sidebar`): "Visão
  geral" e, para o admin global, os itens do núcleo apontam para o PHP;
  "Padronização › Layouts de documentos" é a tela nova. A seção
  "Configuração dos módulos" depende de dados que o `/me` não traz e fica
  na Visão geral do PHP (§11).
  **Etapa 0 da migração total (12/12/2026):** o menu da Administração mostra
  só as telas que existem no app (os layouts e, desde Documentos parte 1, o
  painel de Documentos em "Configuração dos módulos"); a Visão geral e os
  itens do admin global voltam quando cada tela for portada
  ([`migracao-total.md`](migracao-total.md), §6, item 2).
- O papel (visualizar, imprimir, pré-visualizar, cópia pública) abre fora
  do shell: a barra `.intra-toolbar` do PHP (mesmas cores da marca e
  medidas) e o documento num `<iframe>`. Ctrl+P na moldura ou dentro do
  papel imprime o papel — sem isso sairia a moldura com o documento
  cortado.
- O editor carrega sob demanda (o Quill só vai para quem edita). Os seletores
  de fonte e tamanho da barra ganham o CSS por uma folha construída
  (`adoptedStyleSheets`), que a CSP permite; um `<style>` injetado, como o
  do PHP, seria barrado. Ao abrir um documento **e ao colar**, um
  complemento da conversão do Quill (`complementarFormatos`) mantém as
  fontes de nome composto (D22) e lê por CSSOM o atributo `style`: a CSP
  impede o `style` no documento do `DOMParser` que o Quill usa, e tudo o que
  vem escrito como estilo sumiria só no app novo — a cor ao reabrir; ao
  colar do Word, do Google Docs ou de uma página, também negrito, itálico,
  sublinhado, tachado, alinhamento, direção e recuo (achado da etapa
  Integrar). O nó passa de novo pelos mesmos passos do Quill
  (`matchAttributor` e a cópia do `matchStyles`) com o estilo legível, e o
  HTML sai igual ao do editor do PHP, byte a byte (§6.8).
- Largura de celular: as listas viram cartões com o rótulo de cada coluna
  (sem rolagem lateral da página); a folha do editor continua com a largura
  do papel e rola dentro da bandeja, como no PHP (R25).
- O service worker não guarda nada de `/api` (NetworkOnly), nem o papel do
  iframe nem o PDF: conferido pelo e2e depois de todos os fluxos. Versão
  nova publicada: o worker novo espera e a tela oferece "Atualizar agora"
  (modo `prompt`, com a pergunta de sempre se houver texto não salvo) —
  nunca recarrega sozinha (web-11). Os mapas de código não saem (pdf-08).
- Sessão (web-01, web-02, web-06, web-07): com a tela montada, a sessão que
  acaba fora da aba (Sair em outra aba, inatividade, teto) ou uma falha
  passageira do `/me` (rede, 502/503 na publicação) mostram uma faixa e
  **não desmontam** a tela — o editor fica com o texto; um 401 em qualquer
  consulta revalida o `/me`; o token CSRF velho é renovado e o pedido
  repetido uma vez (web-05); sem sessão, a entrada leva o destino
  (`/entrar?volta=...`, só caminho interno) e volta a ele depois do login,
  do 2FA e da troca obrigatória de senha, como o `intended_url` do PHP. Sair
  com texto não salvo pergunta ANTES de encerrar a sessão (web-03). Menus:
  Esc e clique fora fecham; o lateral do celular é um diálogo com o foco
  preso nele (web-08).
- Outra pessoa e troca de senha (web-15, web-17; correção da 2ª
  verificação): o `/me` que volta com **outra pessoa** (alguém saiu e
  entrou com outra conta noutra aba) não é adotado pela tela montada — a
  faixa vermelha manda sair da conta dessa pessoa e entrar com a sua, e a
  renovação do CSRF recusa o token de outra pessoa, então o Salvar nunca
  grava em nome dela; com a própria pessoa de volta, "Continuar" e o
  pedido segue. A troca obrigatória de senha marcada durante a edição
  mostra uma faixa com "Trocar a senha em outra aba" em vez de levar para
  `/trocar-senha` e perder o texto. Sair e entrar esquecem a pessoa da
  tela.
- Título e foco (web-18): cada tela põe o título da aba como o PHP
  (`Documentos`, `Novo documento`, `Editar documento`, `Histórico do
documento`, `Layouts de documentos`…, seguidos de " — " e do nome do
  sistema), reaplicado a cada navegação; depois de navegar dentro do
  app o foco vai para o `<h1>` e uma região viva (`aria-live`) anuncia a
  tela nova.
- Impressão pela moldura (web-16, D29): o menu do navegador sobre a
  moldura imprime um aviso para usar "Salvar em PDF / Imprimir" (o
  `@media print` esconde a barra e o `<iframe>`); na tela o aviso não
  aparece.
- Tela que quebra (web-20): o pedaço da tela que não carrega (publicação
  nova no meio da sessão, rede) ou um erro de renderização mostram
  "Não foi possível abrir esta tela" em português com "Recarregar", dentro
  do shell — antes, a página padrão do React Router em inglês
  ("Unexpected Application Error"). Arquivo que não existe em `/assets/`
  (ou com extensão) responde 404 de verdade, e não o `index.html` com 200;
  os mapas de código (`.map`, também com barra no fim) respondem 404 no
  Node e no Nginx (seg-12).

### 3.6 Convivência com o PHP e links antigos

- Enquanto o PHP existir, **os links públicos antigos**
  (`index.php?m=intranet&page=public&token=...[&pdf=1]`) continuam servidos
  pelo PHP, que lê as mesmas linhas. O app novo copia o link novo
  (`{APP_URL}{BASE_PATH}/publico/intranet/documento?token=...`); os dois valem
  para o mesmo documento, e desmarcar "Cópia pública" fecha os dois.
- Na virada, o Nginx redireciona (301) as URLs da Intranet para o app novo e
  os links públicos antigos continuam funcionando para sempre:

  | URL do PHP (`index.php?m=intranet&...`)                    | Destino no app novo                                    |
  | ---------------------------------------------------------- | ------------------------------------------------------ |
  | (sem `page`) ou `page=documents[&q&status]`                | `/app/intranet/documentos[?q&status]`                  |
  | `page=editor[&id=N]`                                       | `/app/intranet/editor[/N]`                             |
  | `page=history&id=N`                                        | `/app/intranet/documentos/N/historico`                 |
  | `page=view&id=N[&v=X]`                                     | `/app/intranet/documentos/N/ver[?v=X]`                 |
  | `page=print&id=N[&v=X]`                                    | `/app/intranet/documentos/N/imprimir[?v=X]`            |
  | `page=preview&id=L`                                        | `/app/intranet/layouts/L/previa`                       |
  | `page=layouts[...]`                                        | `/app/admin/layouts`                                   |
  | `page=public&token=T[&pdf=1]`                              | `/app/publico/intranet/documento?token=T[&pdf=1]`      |
  | `m=admin&a=layouts`/`layout_form[&id]`/`layout_preview&id` | `/app/admin/layouts`, `/novo` ou `/:id`, `/:id/previa` |

  O cadastro de layouts da Administração vira junto: ele é compartilhado com
  Documentos, que continua no PHP lendo a mesma tabela.

> **Migração total (12/12/2026).** Não haverá virada da Intranet sozinha: este
> mapa entra no tradutor único de endereços antigos, aplicado inteiro no dia
> da virada de todos os módulos (o link público antigo continua redirecionado
> para sempre). Até lá, o `/app` fica desligado na produção
> ([`migracao-total.md`](migracao-total.md), §4.7 e §8.7). Desde 23/12/2026
> não há prazo de retorno ao PHP: o tradutor responde 302 só enquanto vale a
> contingência da virada (até a manhã de D+1, prazo confirmado pelo dono em
> 23/12/2026) e 301 depois.

### 3.7 Onde mora o código

O plano era um diretório `apps/api/src/nucleo/docLayout/`. Na implementação o
motor foi dividido em dois lugares, pelo critério "tem efeito colateral ou
não":

- **`packages/documentos` (`@unificar/documentos`)** — o porte de
  `Core\DocLayout`, `Core\HtmlSanitizer` e `Core\CssSanitizer` como **funções
  puras** (texto entra, texto sai; sem banco, sem rede, sem Fastify):
  `php.ts` (as funções do PHP que a semântica exige: `trim`, `strip_tags`,
  `htmlspecialchars`, `addslashes`), `layout.ts` (dimensões, `fontsOf`,
  `sizesOf`, slugs, `fontCss`, `editorConfig`), `sanitizarHtml.ts` (sobre o
  parse5), `sanitizarCss.ts` (o `CssSanitizer` e a variante do layout, D3),
  `variaveis.ts` (`placeholders`/`strtr`), `conteudoCss.ts` (`contentCss`) e
  `renderizar.ts` (`renderHtml`, com o script do papel como texto idêntico e o
  passo "promover" separado para o PDF).
  Por que um pacote: (1) **Documentos, RH e Planejamento** usam o mesmo motor
  quando migrarem, e os `cron` deles (cartaz de aniversariantes, comunicados)
  vão rodar no worker, não na API; (2) a **tela** precisa dos mesmos slugs de
  fonte e tamanho e da mesma configuração do editor que o servidor usa para
  validar — ela importa só `@unificar/documentos/layout`, sem parse5; (3)
  funções puras se testam contra o PHP sem subir servidor. O pacote não
  depende da API; a API depende dele.
- **`apps/api/src/nucleo/documentos/`** — o que tem efeito colateral e é
  igual para todo módulo: `layouts.ts` (`find`/`findOrDefault`/`active` no
  banco), `arquivos.ts` (imagens do layout: gravação no `uploads/layouts` do
  PHP, leitura para `data:` com o caminho conferido), `paleta.ts`
  (`Tokens::printPalette` lendo a marca), `pagina.ts` (ambiente do motor, CSP
  com nonce e envio da página do papel) e `pdf/` (motor com fila e limites,
  conferência das imagens, erros).
- **`apps/api/src/modulos/intranet/`** — `modulo.ts` (menu), `rotas.ts`
  (§3.1), `rotasPublicas.ts` (§3.3), `papel.ts` (leitura para
  visualização/PDF e as amostras das pré-visualizações) e `regras.ts`
  (`intra_collect_layout_fields`, `intra_cover_for`, link público, limites
  de coluna).
- **`apps/api/src/rotas/layouts.ts`** — cadastro de layouts (núcleo, §3.2).
- **Telas** (`apps/web/src/`): `paginas/intranet/` (porta do módulo,
  lista, editor, histórico, visualização/impressão, PDF), `paginas/admin/`
  (lista e formulário de layouts), `paginas/PreviaLayout.tsx` (as duas
  pré-visualizações), `paginas/publico/CopiaPublica.tsx`,
  `componentes/editor/` (o porte do `doc-editor.js` e o Quill),
  `componentes/PaginaDoPapel.tsx` (barra + iframe + impressão),
  `avisos.tsx` (o `Core\Flash`), `menus.ts` (menu da Administração e item
  ativo), `permissoes.ts` e os estilos `estilos/doc-editor.css` (porte do
  `doc-editor.css`) e `estilos/telas.css`. A tela importa de
  `@unificar/documentos/layout` só os slugs e o CSS das classes de fonte.
- Configuração nova (em `config.ts` e `.env.example`, sem valores secretos):
  `UPLOADS_DIR` e as `PDF_*` de §5.4.

---

## 4. Divergências deliberadas

Só por segurança ou impossibilidade técnica. Fechar uma falha só de um lado
não protege quem usa a tela antiga: cada divergência de segurança tem a
correção correspondente no PHP listada em §11. **D3, D4, D8, D9 e D18 foram
corrigidas também no PHP em 07/12/2026** (`CssSanitizer::cleanLayout`,
`DocLayout::cssString`/`cleanFontName`, transação com trava em
`modules/intranet/pages/editor.php` e `history.php`), **e D5, D21 e D22 em
08/12/2026** (`DocLayout::renderHtml` sanitizando cabeçalho, rodapé e modelo
de capa na saída; `top: 0` na barra do `doc-editor.css`; o complemento das
classes `ql-font-*`/`ql-size-*` no `doc-editor.js`), **e D24 e D25 em
09/12/2026** (`DocLayout::fill`, que confere de novo os atributos depois das
variáveis — `HtmlSanitizer::placeholderInTag` e `recheck` —, e
`HtmlSanitizer::style` recusando `image-set()` e afins): nelas o PHP e o app
novo dão hoje a mesma saída, conferida pelo diferencial (§6.2, §6.5) e pelo
e2e de interoperação (§6.8); a coluna "PHP" descreve o comportamento antigo.

| #   | PHP                                                                                                                                                                                                                                                                                                                    | App novo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Motivo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | Editor e histórico dizem "Documento não encontrado." antes de conferir a permissão (R18, R40)                                                                                                                                                                                                                          | A permissão é conferida antes (403), depois a existência (404)                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Segurança: regra da fundação (permissão antes do handler e do corpo); quem não pode editar não descobre quais ids existem                                                                                                                                                                                                                                                                                                                                                                                                            |
| D2  | Conteúdo e capa vão ao editor como estão no banco (R37)                                                                                                                                                                                                                                                                | Saem sanitizados (`DocumentoEmEdicao`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Segurança: linha antiga ou importada sem sanitização vira XSS armazenado na tela do editor; o render.php já sanitiza na saída pelo mesmo motivo                                                                                                                                                                                                                                                                                                                                                                                      |
| D3  | `custom_css` do layout entra cru no `<style>` (R75)                                                                                                                                                                                                                                                                    | Filtrado na renderização com as regras do `CssSanitizer` (url externa — também com tab/quebra de linha no meio do endereço —, `image-set()`/`src()`/`image()` inteiros, `@import`, `expression`, `javascript:`, `behavior`, `-moz-binding`, `</style`, `<!--`), escapando `<` e **mantendo** `>` (combinador de filhos é CSS legítimo e inofensivo depois de escapar `<`). Na gravação, o CSS é gravado já filtrado (resposta `cssFiltrado` e aviso); as linhas antigas são filtradas na saída e o formulário avisa (`cssSeraFiltrado`) | Segurança: quem tem `layouts.edit` (não só o admin global) injeta `</style><script>` em todo documento, inclusive na cópia pública sem login, e CSS com `url()` externa conta cada leitura a terceiros **Corrigido também no PHP em 07/12/2026** (`CssSanitizer::cleanLayout`, na gravação e na renderização).                                                                                                                                                                                                                       |
| D4  | Nomes de fonte (marcadas e padrão) e a fonte da paleta interpolados com `addslashes` (R76)                                                                                                                                                                                                                             | Escapados para string CSS (`<`, `\`, aspas, quebras de linha como escape CSS)                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Segurança: `fonts[]` e `default_font` só passam por `trim` (R88); `a'}</style><script>…` sai cru no papel (sonda local) **Corrigido também no PHP em 07/12/2026** (`DocLayout::cssString` na saída; `cleanFontName` na gravação).                                                                                                                                                                                                                                                                                                    |
| D5  | Cabeçalho, rodapé e modelo de capa do layout sanitizados só na gravação (R88)                                                                                                                                                                                                                                          | Também na renderização                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Segurança: defesa em profundidade, como o conteúdo (R51); linhas gravadas antes do sanitizador ou por outra via. Sem efeito em linhas já limpas (o diferencial confere idempotência) **Corrigido também no PHP em 08/12/2026** (`DocLayout::renderHtml`).                                                                                                                                                                                                                                                                            |
| D6  | Imagem de terceiros (`<img src="https://...">`) carrega no papel e na cópia pública                                                                                                                                                                                                                                    | Não carrega (CSP `img-src` só `data:` e as pastas de imagens dos layouts; no PDF, rede bloqueada). O HTML gravado não muda                                                                                                                                                                                                                                                                                                                                                                                                              | Segurança/LGPD: a requisição a terceiro entrega IP, hora e o fato de alguém ter aberto um documento interno; o editor só insere imagens embutidas (`data:`)                                                                                                                                                                                                                                                                                                                                                                          |
| D7  | Barra de ações dentro do papel, com `onclick` embutido                                                                                                                                                                                                                                                                 | Barra na tela (React) e papel num `<iframe>` com CSP própria                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Impossibilidade técnica: a CSP do app não aceita manipuladores embutidos nem `unsafe-inline`; o visual e as ações são os mesmos                                                                                                                                                                                                                                                                                                                                                                                                      |
| D8  | Criar, salvar e restaurar sem transação nem trava (R35)                                                                                                                                                                                                                                                                | Transação com `SELECT ... FOR UPDATE` no documento                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Integridade: no PHP, uma falha no meio deixa documento sem versão ou versão órfã, e dois salvamentos simultâneos dão erro 500. Sem efeito no caminho normal **Corrigido também no PHP em 07/12/2026** (transação com `SELECT ... FOR UPDATE` em `editor.php` e `history.php`).                                                                                                                                                                                                                                                       |
| D9  | Restaurar versão com layout ou capa excluídos dá erro 500 e deixa versão órfã (R47)                                                                                                                                                                                                                                    | O layout/capa inexistente vira NULL (cai no padrão, como o `ON DELETE SET NULL` faz no documento)                                                                                                                                                                                                                                                                                                                                                                                                                                       | Impossibilidade técnica (a chave estrangeira recusa o valor) + integridade **Corrigido também no PHP em 07/12/2026** (layout/capa inexistente vira NULL na restauração, dentro da transação).                                                                                                                                                                                                                                                                                                                                        |
| D10 | Título > 200, nota > 255, conteúdo ou capa > 16 MB, fonte (> 80) ou tamanho (> 10) da lista do layout maiores que a coluna: erro 500 do banco (R38)                                                                                                                                                                    | Recusa com mensagem (422): `tituloLongo`, `notaLonga`, `conteudoGrande`, `capaGrande`, `fonteLonga`, `tamanhoLongo` (contagem em caracteres Unicode / bytes UTF-8, como o MariaDB). Até a 1ª verificação, a fonte e o tamanho longos eram descartados sem aviso (fid-04)                                                                                                                                                                                                                                                                | Impossibilidade técnica: o valor não cabe na coluna                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| D11 | Com erro de validação, o formulário volta com os valores gravados e o texto digitado se perde (R26); documento excluído por outra pessoa durante a edição: aviso "Documento não encontrado." e volta à lista, sem o texto (`editor.php:81-84`)                                                                         | O texto continua na tela, também no documento excluído durante a edição (o mesmo aviso, nada gravado; o texto pode ser copiado) — `e2e/fechamento.spec.ts`                                                                                                                                                                                                                                                                                                                                                                              | Impossibilidade técnica: numa SPA o estado do formulário é do navegador; reproduzir a perda exigiria apagá-lo de propósito                                                                                                                                                                                                                                                                                                                                                                                                           |
| D12 | Formulários POST (`action=delete`, `action=restore`) e redirecionamento                                                                                                                                                                                                                                                | `DELETE`/`POST`/`PUT` com JSON e `X-CSRF-TOKEN`; a tela navega                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Impossibilidade técnica: o app é API + SPA                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D13 | Link público `index.php?m=intranet&page=public&token=`                                                                                                                                                                                                                                                                 | Link copiado = `/app/publico/intranet/documento?token=`; o antigo continua no PHP e é redirecionado na virada (§3.6)                                                                                                                                                                                                                                                                                                                                                                                                                    | Impossibilidade técnica: as URLs do app novo vivem sob `/app`                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D14 | Token na query do PHP                                                                                                                                                                                                                                                                                                  | Token na query também na API e na tela (não no caminho)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Segurança: o Node e o Nginx registram o caminho, nunca a query                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| D15 | Cópia pública indexável                                                                                                                                                                                                                                                                                                | `X-Robots-Tag: noindex, nofollow` no papel público                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Segurança: o link é para quem o recebe, não para buscadores                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| D16 | `page=Print` (maiúsculas) cai na visualização sem autoimpressão (`render.php:14` lê `page` cru)                                                                                                                                                                                                                        | Não existe equivalente                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Impossibilidade técnica: as rotas novas são outras URLs                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| D17 | Quill pelo CDN jsDelivr (`DocLayout.php:227-238`)                                                                                                                                                                                                                                                                      | Do npm, empacotados (quill 2.0.3, mesma versão)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Segurança: a CSP do app só aceita `'self'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D18 | `CssSanitizer::clean` com escape de "surrogate" (`\d800`…`\dfff`) lança `TypeError` (erro 500 na Aparência)                                                                                                                                                                                                            | O escape vira vazio e o filtro segue                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Impossibilidade técnica: não há o que reproduzir de um erro fatal; o resto da saída é a do PHP (`css`) **Corrigido também no PHP em 07/12/2026** (o escape de surrogate vira vazio, como no porte).                                                                                                                                                                                                                                                                                                                                  |
| D19 | `layout_save` com um `id` que não existe cria um layout novo; o formulário desse id (`a=layout_form&id=999`) abre como "Novo layout" em branco, exigindo `create`                                                                                                                                                      | `PUT /layouts/:id` inexistente → 404 "Layout não encontrado."; a tela `/admin/layouts/999` (exige `edit`) diz "Layout não encontrado." (`e2e/fechamento.spec.ts`)                                                                                                                                                                                                                                                                                                                                                                       | Integridade: no REST, o id do caminho é o recurso; criar é o `POST`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| D20 | Imagens do layout gravadas uma a uma: um erro no fundo deixa o logo já salvo no disco                                                                                                                                                                                                                                  | As três são conferidas antes; só então vão para o disco                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Integridade: arquivo órfão em `uploads/layouts` a cada tentativa com erro                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| D21 | Barra do editor `sticky` com `top` = altura do topo, dentro da bandeja que rola na horizontal: a barra desce 56 px sobre a folha e esconde a primeira linha do texto (`doc-editor.css:31-38`)                                                                                                                          | A barra fica no alto da folha (`top: 0`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Impossibilidade técnica: a bandeja com `overflow-x` é o contêiner do `sticky`, então a barra nunca grudou no topo da janela; o deslocamento só escondia texto **Corrigido também no PHP em 08/12/2026** (`doc-editor.css`).                                                                                                                                                                                                                                                                                                          |
| D22 | Reabrir no editor um documento com fonte de nome composto (Times New Roman, Courier New, Segoe UI, Trebuchet MS) ou tamanho com ponto ("10.5pt") perde a fonte: o Quill 2 tira a chave da classe pelo último hífen (`ql-font-times-new`) e descarta o formato; salvar grava sem ela                                    | Um complemento da conversão do Quill (`complementarFormatos`) lê as classes `ql-font-*`/`ql-size-*` pela lista branca do layout e as mantém                                                                                                                                                                                                                                                                                                                                                                                             | Integridade: abrir e salvar sem mexer apagava a formatação (e, no PHP, criava uma versão nova sem ninguém ter mudado nada) **Corrigido também no PHP em 08/12/2026** (`doc-editor.js`, o mesmo complemento). **E no modelo do editor, nos dois lados, em 09/12/2026**: ao dividir um trecho na edição (por exemplo, Times New Roman no parágrafo e cor na 1ª palavra), o Quill esquecia a fonte do resto do parágrafo; as chaves das classes ql-font-_/ql-size-_ agora são lidas inteiras (keepCompoundClassKeys / chavesCompostas). |
| D23 | Gravação de layout com erro: nome vazio volta à lista; imagem inválida volta ao formulário com os valores gravados                                                                                                                                                                                                     | O formulário fica com o que foi digitado e mostra o aviso no topo                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Impossibilidade técnica, como D11: numa SPA o estado do formulário é do navegador                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| D24 | As variáveis do layout (`{{titulo}}`, `{{autor}}`...) entravam DEPOIS da sanitização, só com `core_e()`: um cabeçalho `<a href="{{titulo}}">` com um documento intitulado `javascript:alert(1)//` saía com `href="javascript:..."` no papel (`DocLayout.php:333`), e `style="{{titulo}}"` montava `url()` de terceiros | Variável dentro de um valor de atributo → o trecho passa de novo pela lista de atributos depois da substituição (`refiltrarAtributos`): o atributo que não passa sai. Variável no texto (o caso comum) sai como sempre                                                                                                                                                                                                                                                                                                                  | **Corrigido também no PHP em 09/12/2026** (`DocLayout::fill` → `HtmlSanitizer::placeholderInTag` + `recheck`, a mesma regra): hoje é paridade, não divergência. Reproduzido antes no Chromium sobre o PHP 8.4 (produção), na cópia pública sem login: o clique no link do cabeçalho abria `alert`; depois, o `<a>` sai sem `href`. No PHP 8.3 local o libxml já codificava as chaves do `href` (`%7B%7B`), mas o `style` com `url()` de terceiros passava                                                                            |
| D25 | `style` com `image-set('data:...')`, `-webkit-image-set()`, `cross-fade()`, `element()`, `image()`, `src()` ou `data:` passava pelo `HtmlSanitizer::style`                                                                                                                                                             | Recusado (o atributo `style` sai): nenhum formato do editor usa isso                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | **Corrigido também no PHP em 09/12/2026** (`HtmlSanitizer::style`, a mesma lista): paridade. O diferencial do sanitizador e da caminhada compara esses valores sem desconto nenhum                                                                                                                                                                                                                                                                                                                                                   |
| D26 | O cadastro aceita margens e alturas de cabeçalho e rodapé que deixam menos de 40 mm de corpo por folha (o mínimo que o papel supõe, `--doc-body-h`)                                                                                                                                                                    | Grava a mesma linha e AVISA, na resposta e no formulário (`avisosDeFaixa`, `MENSAGENS_LAYOUTS.faixaGrandeDemais`)                                                                                                                                                                                                                                                                                                                                                                                                                       | Integridade: recusar só de um lado faria as duas telas aceitarem coisas diferentes na mesma tabela. Desde a correção do pdf-05 nos dois lados (09/12/2026), a faixa acima de ¼ da página não avisa mais — a impressão a leva para o `padding` da célula; só o layout degenerado (corpo < 40 mm) fica como antes e avisa. A mesma conta vale para a capa (R68): a mensagem diz também que, numa capa com esse layout, o texto da capa fica por baixo do cabeçalho. O cadastro do PHP não avisa (nem do corpo nem da capa)             |
| D27 | HTML com marcação densa demais (8 MB de `<p>a</p>`, ~2 milhões de nós): `memory_limit` estoura e só aquele pedido dá erro 500 (o PHP 8.3 com libxml aguenta ~900 mil nós)                                                                                                                                              | A montagem da árvore para em 600 mil nós (elementos, textos, comentários e atributos, contados pelo próprio parser; os atributos de uma tag estimados antes): gravação → 422 `conteudoDenso`/`capaDensa` (layouts: `htmlDenso`); leitura de um documento gravado por fora → 422 `html_pesado`. Antes, o processo inteiro do Node caía (seg-08)                                                                                                                                                                                          | Impossibilidade técnica: no PHP só aquele pedido cai; no Node, o heap é do processo inteiro e a queda levava todos os pedidos em andamento (seg-08). 600 mil nós cabem com folga no heap de 512 MB e passam de qualquer documento legítimo medido                                                                                                                                                                                                                                                                                    |
| D28 | O administrador troca a própria senha em Meu perfil > Segurança                                                                                                                                                                                                                                                        | Em produção (`DB_CONTAS_PELA_VISAO=1`), o app novo não grava senha, e-mail nem vínculo pelo Moodle de conta de administrador (a visão `unificar_webapp_contas` não a enxerga, pdf2-04): a troca de senha responde 403 com `MENSAGENS_SENHA.administrador`, o rehash do login fica para o PHP e o vínculo pelo Moodle é recusado (auditado)                                                                                                                                                                                              | Segurança: com o SQL do Node (um furo na API), trocar a senha ou o vínculo de um administrador entregaria a Administração do PHP; a visão tira as contas de administrador do alcance do usuário do banco do Node (pdf2-04; o resto em §11, item 25)                                                                                                                                                                                                                                                                                  |
| D29 | Arquivo > Imprimir no papel imprime o documento inteiro                                                                                                                                                                                                                                                                | A moldura impressa pelo menu do navegador é um aviso que manda usar o botão "Salvar em PDF / Imprimir" (ou Ctrl+P), que imprime o papel do `<iframe>` com as mesmas folhas do PHP; antes saía o documento cortado na 1ª folha, com o rodapé por cima (web-16, consequência do D7)                                                                                                                                                                                                                                                       | Impossibilidade técnica, consequência do D7: o menu do navegador imprime a moldura, e a moldura não reproduz a paginação do papel; o botão e o Ctrl+P imprimem o papel com as mesmas folhas do PHP                                                                                                                                                                                                                                                                                                                                   |

O `overflow-wrap: anywhere` que era só do PDF do servidor (pdf-04) passou ao
papel em 09/12/2026, nos dois lados (tela, impressão do navegador e PDF): o
`cssExtra` do PDF (`CSS_SO_DO_PDF`) saiu de `modulos/intranet/rotas.ts`.

Paridade recuperada na 2ª correção (não são divergências): módulo
desativado responde 404 antes do login e da permissão, como o `index.php`
(fid-07; a troca obrigatória de senha continua antes, como no PHP desde
3c01bf1); cabeçalho, rodapé e modelo de capa do layout aceitos até o tamanho
da coluna, como o PHP grava (fid-08 — acima disso, a mensagem diz qual campo
passou); título de aba por tela, com os textos do PHP (web-18); PNG e JPEG
degenerados recusados como a libmagic do PHP recusa (fid-10). O D10 vale
também para conteúdo e capa só ASCII (a imagem colada em base64) e para o
título acima de 4 096 caracteres: os contratos Zod ficaram como barreira de
abuso, acima da coluna (fid-09).

Recurso **novo** (não é divergência): o PDF gerado no servidor (§5), com
`documents.export`, ao lado da impressão do navegador, que continua com
paridade — na tela, o botão "Baixar PDF" na barra do papel e na linha da
lista. Também só da tela nova, sem mudar resultado: os estados de
carregamento e de falha ("Carregando…", "Tentar de novo", "Sem conexão"), os
rótulos ligados aos campos, Ctrl+P imprimindo o papel e a lista em cartões
no celular.

---

## 5. PDF gerado no servidor

### 5.1 Decisão do motor

**Chromium headless via `playwright-core` 1.63.0**, com `executablePath`
configurável (`PDF_CHROMIUM_PATH`), dentro do processo da API, numa fila com
concorrência limitada. **Gotenberg** fica documentado como alternativa (§5.6)
e não é implementado no piloto.

Por quê:

1. **Mesmo motor da paridade.** O caminho de paridade é a impressão do
   navegador (Chrome/Edge no hospital). O papel depende de detalhes do Blink:
   `@page` sem margem, `thead`/`tfoot` repetidos por página (e o limite de ¼
   da página para repetir), `position: fixed` em toda folha,
   `break-inside: avoid`. Outro motor (wkhtmltopdf, WeasyPrint, pdfmake)
   paginaria diferente.
2. **O VPS não tem Docker** (`deploy/vps/README.md`, §3 e §19). Gotenberg é
   distribuído como imagem Docker.
3. **Controle do JavaScript.** O papel precisa do passo que o script da
   página faz ao carregar (R65: promover cabeçalho/rodapé em fluxo). Com o
   Playwright, o JavaScript **da página** fica desligado e o mesmo passo roda
   como código confiável do servidor, via `page.evaluate` — que funciona com
   `javaScriptEnabled: false` (sonda local: o script do documento não rodou, a
   medição pelo renderizador sim). O Gotenberg só liga ou desliga o JavaScript
   do documento inteiro.
4. **Já está no monorepo.** O e2e usa Playwright 1.63 e o mesmo build do
   Chromium (1243); o `playwright-core` não baixa navegador na instalação.

Sonda feita na etapa de especificação (rascunho, fora do repositório): documento de 4–5
páginas A4 com imagem embutida e imagem externa — PDF em ~100 ms, `@page`
respeitado (595×842 pt), a imagem externa bloqueada.

### 5.2 Fluxo de `GET /intranet/documentos/:id/pdf?v=N`

1. Permissão (`documents.export`; `history.view` para versão antiga), leitura
   como na visualização (R48–R52).
2. HTML = porte de `renderHtml` com conteúdo e capa sanitizados, **sem**
   barra e sem autoimpressão, imagens do layout como `data:` (lidas de
   `UPLOADS_DIR`, caminho resolvido e conferido dentro de `uploads/layouts` ou
   `uploads/intranet`, tipo pelos bytes, até 5 MB), e uma CSP no `<head>`:

   ```html
   <meta
     http-equiv="Content-Security-Policy"
     content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:"
   />
   ```

3. Só no PDF do servidor, os atributos `style` do papel passam por
   `estilosParaPdf` (`packages/documentos/src/pdf.ts`): saem as propriedades
   caras para o Chromium (`box-shadow`, `filter`, `transform`, `position`,
   `columns`, `zoom`, animações…) e as medidas absurdas (acima de 8 000 px,
   500 em unidades relativas, 1 000 em `%`/`vw`, ou com `calc()`/`var()`).
   A tela e a impressão do navegador continuam com o HTML sanitizado de
   sempre (seg-10/pdf2-02).
4. Conferências baratas antes de abrir o navegador (§5.3): imagens, texto
   fora das imagens e número de elementos.
5. Vaga na fila → contexto novo com a viewport do tamanho da folha →
   `setContent(html, { waitUntil: 'load' })` → `page.evaluate(promover)` (o
   mesmo passo de R65, código do servidor) → `emulateMedia('print')` →
   altura do documento ÷ altura da folha acima de `PDF_PAGINAS_MAX` → 422
   sem imprimir → `page.pdf({ preferCSSPageSize: true, printBackground: true, pageRanges: '1-<PDF_PAGINAS_MAX + 1>' })`
   → contexto fechado.
6. `pdf-lib`: confere o número de páginas e grava os metadados — título do
   documento, `Creator` = nome da organização, `Producer` = "Unificar". Sem
   autor nos metadados (minimização; o rodapé já mostra o que o layout
   mandar).
7. Resposta: `application/pdf`,
   `Content-Disposition: attachment; filename="<título em ASCII>-v<N>.pdf"; filename*=UTF-8''<título>-v<N>.pdf`,
   `no-store`. Não é auditado (paridade com visualizar/imprimir); o log de
   operação registra id, páginas, bytes e tempo, nunca o título.

A cópia pública **não** tem PDF do servidor: seria trabalho pesado de CPU
aberto a qualquer um na internet. Ela mantém "Salvar em PDF / Imprimir" e o
`&pdf=1` (R56).

### 5.3 Proteções

| Ameaça                                                     | Proteção                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Script no documento                                        | Contexto com `javaScriptEnabled: false`; conteúdo já sanitizado; CSP no `<meta>` sem `script-src`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Requisição de rede (`http(s)://`, `ws://`, `file://`, DNS) | Quatro camadas: `page.route('**/*')` aborta tudo que passa pela rede; contexto `offline: true`; CSP `default-src 'none'` (só `data:` em imagens e fontes); Chromium com `--host-resolver-rules="MAP * ~NOTFOUND"` e `--proxy-server` apontando para uma porta fechada. `file://` a partir de `about:blank` já é recusado pelo Chromium e pela CSP. `serviceWorkers: 'block'`, `acceptDownloads: false`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Assets do próprio sistema                                  | Só os do layout, embutidos como `data:` pelo servidor (caminho canônico dentro de `UPLOADS_DIR`, sem `..`, sem link simbólico, tipo PNG/JPEG/WEBP pelos bytes)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Tempo                                                      | Documento alto demais (`<div style="height:3000000mm">`, 37 bytes) não chega a imprimir: a medida absurda sai do `style` (§5.2, passo 3), a altura é medida antes de imprimir e a impressão para na página `PDF_PAGINAS_MAX + 1` (seg-10; antes, segurava uma vaga pelos 20 s do prazo com ~725 MB). `PDF_TEMPO_MAX_MS` (20 s) para `setContent` + `evaluate` + `pdf`; estourou → 503 `pdfDemorou` e o navegador é **aposentado sempre** (também quando o prazo vence antes de haver contexto — o navegador travado); o trabalho abandonado confere o prazo a cada passo e fecha o próprio contexto; o navegador que não fecha em 5 s é morto com SIGKILL pelo PID lido logo depois de abrir (pdf-02)                                                                                                                                                                                                                                                                                                                                |
| Tamanho                                                    | Entrada já limitada (16 MB por campo, D10); **antes de abrir o navegador**, papel com mais de `PDF_HTML_MAX_MB` (1,5) de HTML fora das imagens `data:` → 422 `pdfGrandeDemais` (pdf-01: 3 MB de texto levavam o conjunto a ~875 MB e 15 MB a ~2,7 GB); papel com mais de `PDF_ELEMENTOS_MAX` (25 000) elementos → 422 `pdfGrandeDemais` (pdf2-01: o custo do Chromium é por elemento — 1,5 MB de tabelas pequenas, ~120 mil células, passavam de 2 GB); documento grande ainda não sanitizado tem o texto cru medido **antes** da sanitização (pdf2-03); saída: PDF acima de `PDF_TAMANHO_MAX_MB` (40) ou de `PDF_PAGINAS_MAX` (500) páginas → 422 `pdfGrandeDemais`                                                                                                                                                                                                                                                                                                                                                                 |
| Página cheia de imagens enormes                            | Antes de abrir o navegador, TODA URL `data:` de imagem do papel (conteúdo, capa, layout, CSS adicional) é lida como o navegador a lê — parâmetros no tipo (`;x=y`), escapes `%XX` e espaços no base64 — e tem as dimensões lidas do cabeçalho (`image-size`): uma acima de `PDF_IMAGEM_MAX_MP` (40 megapixels ≈ 160 MB decodificada) ou a soma acima de `PDF_IMAGENS_MAX_MP` (150) → 422 `pdfImagensGrandes`; a que não dá para medir também é recusada (antes: ignorada). `image-set()` e afins não passam no `style` (D25). SVG embutido: até 2 MB cada (seg-02), lido depois de desfeitos os escapes do XML (`&#x64;ata:`), recusado se tiver `<!DOCTYPE>`/`<!ENTITY>`, `foreignObject`, `@import`, `url()` para fora dele ou codificação que não seja UTF-8; as imagens raster que ele embute (`href`/`xlink:href` com `data:`) têm as dimensões lidas e entram na conta de megapixels como as outras (seg-11: um PNG de 400 megapixels dentro de um SVG de 10 × 10 passava pela conferência e levava a árvore da API a ~4,6 GB) |
| Concorrência e memória                                     | Um navegador por processo da API, aberto sob demanda — o próprio `playwright-core` só é carregado no primeiro PDF (~95 MB a menos no processo enquanto ninguém pede PDF, §12); um contexto descartável por PDF; semáforo de `PDF_CONCORRENCIA` (2) vagas; fila FIFO de até `PDF_FILA_MAX` (8) pedidos com espera máxima `PDF_ESPERA_MAX_MS` (10 s) → 503 `pdfOcupado` com `Retry-After: 5`; com vagas e fila tomadas, a rota recusa **antes** de ler o documento; o papel só é montado **depois** de ganhar a vaga (a fila não guarda documentos inteiros, pdf-03); no máximo `PDF_POR_PESSOA` (2) PDFs em andamento por pessoa — o 3º é recusado na hora (seg-04) —, e **gerando** ao mesmo tempo no máximo `PDF_CONCORRENCIA − 1` por pessoa: a fila passa a vez para quem tem vaga livre, então uma pessoa sozinha nunca ocupa as duas vagas (seg-09/pdf2-02); a conferência de saúde (`/healthz/pdf`) tem vaga própria e não entra na fila de ninguém (pdf2-05); a ocupação vai para o log de operação na recusa                 |
| Páginas pesadas (papel, cópia pública, editor)             | Conteúdo e capa sanitizados **uma vez por versão** (cache LRU de `PAPEL_CACHE_MB`, 64 MB, chave documento + versão + `updated_at` + tamanho; pedidos simultâneos da mesma versão esperam a mesma sanitização), lidos do banco só quando a versão não está no cache; a visualização (metadados) nem lê o conteúdo. Documento grande (conteúdo + capa acima de `PAPEL_PESADO_KB`, 1 MB): `PAPEL_PESADOS_SIMULTANEOS` (3) vagas, fila de `PAPEL_PESADOS_FILA` (12) com espera de `PAPEL_PESADOS_ESPERA_MS`, `PAPEL_PESADOS_POR_PESSOA` (2) por pessoa (por IP na cópia pública) → 503 `ocupado` com `Retry-After: 5`; a vaga vale até a resposta sair. A página da cópia pública tem teto de pedidos próprio, `RATE_LIMIT_PAPEL_PUBLICO_PER_MIN` (60 por IP). Antes: 20 pedidos anônimos ao mesmo documento de 8,7 MB esgotavam o heap de 512 MB (seg-03, pdf-03)                                                                                                                                                                       |
| Gerador quebrado publicado como saudável                   | `GET /app/api/healthz/pdf` (só pelo loopback; pelo domínio o Nginx responde 404) abre o Chromium e gera uma página; o `publicar.sh` (7b) volta o link se falhar, e o `smoke-test.sh --app --app-porta` confere (pdf-07)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Vazamento entre pedidos                                    | Contexto novo por PDF (sem cookies, cache ou armazenamento compartilhado); navegador reciclado a cada `PDF_RENDERIZACOES_POR_NAVEGADOR` (100) PDFs, ao cair (`disconnected`) ou ocioso por `PDF_OCIOSO_MS` (5 min)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Fuga do processo do navegador                              | Sandbox do Chromium **ligado** (nunca `--no-sandbox` em produção); processo filho da unit da API, coberto por `MemoryMax`/`TasksMax`/`PrivateTmp`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

### 5.4 Configuração

| Variável                           | Padrão | O que faz                                                                                                                                                    |
| ---------------------------------- | -----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PDF_CHROMIUM_PATH`                |  vazio | caminho do executável; vazio = o do `playwright-core` (`PLAYWRIGHT_BROWSERS_PATH`)                                                                           |
| `PDF_CONCORRENCIA`                 |      2 | PDFs gerados ao mesmo tempo                                                                                                                                  |
| `PDF_FILA_MAX`                     |      8 | pedidos esperando vaga                                                                                                                                       |
| `PDF_ESPERA_MAX_MS`                |  10000 | espera máxima na fila                                                                                                                                        |
| `PDF_TEMPO_MAX_MS`                 |  20000 | tempo máximo de geração                                                                                                                                      |
| `PDF_TAMANHO_MAX_MB`               |     40 | tamanho máximo do PDF                                                                                                                                        |
| `PDF_PAGINAS_MAX`                  |    500 | páginas no máximo                                                                                                                                            |
| `PDF_IMAGEM_MAX_MP`                |     40 | megapixels por imagem                                                                                                                                        |
| `PDF_IMAGENS_MAX_MP`               |    150 | megapixels somados                                                                                                                                           |
| `PDF_RENDERIZACOES_POR_NAVEGADOR`  |    100 | reciclagem do navegador                                                                                                                                      |
| `PDF_OCIOSO_MS`                    | 300000 | fecha o navegador ocioso                                                                                                                                     |
| `UPLOADS_DIR`                      |      — | pasta `uploads/` do PHP (imagens dos layouts)                                                                                                                |
| `PDF_SEM_SANDBOX`                  |      0 | desliga o sandbox do Chromium; **recusado em produção** (só contêiner de teste)                                                                              |
| `PDF_HTML_MAX_MB`                  |    1,5 | HTML do papel fora das imagens: acima, 422 antes de abrir o navegador (pdf-01)                                                                               |
| `PDF_POR_PESSOA`                   |      2 | PDFs em andamento (gerando ou na fila) por pessoa (seg-04); gerando ao mesmo tempo, no máximo `PDF_CONCORRENCIA − 1` (seg-09)                                |
| `PDF_ELEMENTOS_MAX`                |  25000 | elementos do papel: acima, 422 antes de abrir o navegador (pdf2-01)                                                                                          |
| `PDF_PAPEL_MAX_MB`                 |     12 | papel inteiro do PDF, com as imagens embutidas (conteúdo, capa e layout): acima, 422 antes de abrir o navegador (carga2-02, Documentos)                      |
| `PDF_MONTAGEM_MAX_MB`              |     12 | soma dos papéis em montagem para PDF ao mesmo tempo: não cabe, 503 `pdf_ocupado`; nunca menor que `PDF_PAPEL_MAX_MB` (carga2-02; 16 → 12 em v3-carga_pdf-05) |
| `PDF_ENTREGA_MAX_MB`               |     64 | soma dos PDFs prontos ainda saindo pelo socket (cliente lento): no teto, o PDF novo recebe 503 `pdf_ocupado` (carga2-05)                                     |
| `PAPEL_CACHE_MB`                   |     64 | memória do conteúdo já sanitizado, reaproveitado entre pedidos (seg-03), mais um quarto disso para as refiltragens guardadas (D24); contada como o V8 ocupa  |
| `PAPEL_PESADO_KB`                  |   1024 | acima disto (conteúdo + capa + as partes dos layouts; depois, o papel medido com as variáveis) o documento conta como grande (v3-carga_pdf-03)               |
| `PAPEL_MAX_MB`                     |     32 | papel da tela medido antes de montar, com as variáveis do layout trocadas: acima, 422 `papel_grande` (v3-carga_pdf-01)                                       |
| `PAPEL_MONTAGEM_MAX_MB`            |     64 | soma dos papéis grandes da tela em montagem ou à espera de entrega: não cabe, 503; nunca menor que `PAPEL_MAX_MB` (v3-carga_pdf-03)                          |
| `PAPEL_PESADOS_SIMULTANEOS`        |      3 | documentos grandes montados ao mesmo tempo                                                                                                                   |
| `PAPEL_PESADOS_FILA`               |     12 | pedidos de documento grande esperando vaga                                                                                                                   |
| `PAPEL_PESADOS_ESPERA_MS`          |  10000 | espera máxima por vaga                                                                                                                                       |
| `PAPEL_PESADOS_POR_PESSOA`         |      2 | documentos grandes ao mesmo tempo por pessoa (por IP na cópia pública)                                                                                       |
| `RATE_LIMIT_PAPEL_PUBLICO_PER_MIN` |     60 | teto de pedidos da página da cópia pública, por IP e por minuto                                                                                              |

### 5.5 Implantação no VPS (para o `deploy/vps`, na etapa de publicação)

> **Implementado na etapa Publicar** (`deploy/vps/README.md`, seção 20), com
> duas trocas em relação ao que está abaixo: o headless shell não é baixado
> pelo `cli.js install` do playwright-core (que não confere o resumo do arquivo baixado),
> e sim o mesmo zip do Chrome for Testing, do bucket do Google, conferido
> pelo sha256 fixado em `deploy/vps/webapp/versoes.conf` e extraído na
> arrumação que o playwright-core procura; e as bibliotecas vêm de uma lista
> explícita de pacotes do apt (a do playwright-core 1.63 para o Ubuntu
> 24.04), em vez de rodar o `install-deps` de terceiro como root.

- **Chromium**: o _headless shell_ do Playwright 1.63 instalado uma vez em
  `/opt/unificar/pw-browsers` (dono root, leitura para o serviço), com as
  bibliotecas do sistema (`install-deps`, uma vez):

  ```bash
  PLAYWRIGHT_BROWSERS_PATH=/opt/unificar/pw-browsers \
    node node_modules/playwright-core/cli.js install chromium-headless-shell
  ```

  O `chromium` do apt do Ubuntu 24.04 é snap e não serve a um serviço
  systemd.

- **Sandbox no Ubuntu 24.04**: `kernel.apparmor_restrict_unprivileged_userns=1`
  impede o sandbox do Chromium. Solução: perfil AppArmor para o executável do
  headless shell com `userns,` (o mesmo que o Ubuntu faz para o Chrome). Nunca
  desligar o sandbox.
- **Fontes**: as do layout são fontes de sistema do Windows. No servidor:
  `fonts-liberation2` (métricas iguais a Arial, Helvetica, Times New Roman,
  Courier New), `fonts-crosextra-carlito` (Calibri), `fonts-crosextra-caladea`
  (Cambria), `fonts-dejavu-core`, mais `fonts-noto-color-emoji` (emoji) e
  `fonts-wqy-zenhei` (CJK) — sem elas, emoji e ideogramas colados saíam como
  quadradinhos no PDF (pdf2-06; o `provisionar.sh` instala as seis). Georgia, Verdana, Tahoma, Trebuchet MS,
  Segoe UI e Garamond caem em substitutas de métrica diferente: o PDF do
  servidor pode quebrar linhas e páginas de outro jeito que a impressão do
  navegador. Por isso a impressão do navegador continua sendo o caminho de
  paridade; o PDF do servidor é o recurso novo. (Não usar
  `ttf-mscorefonts-installer`: licença.)
- **Memória**: o VPS recomendado tem 8 GB. Medido na etapa Integrar (§12):
  a API sobe com ~120 MB; depois de gerar PDFs, fica em ~240–310 MB, e o
  Chromium soma mais ~150–250 MB (PSS) enquanto está aberto (fecha ocioso
  em 5 min); pico de ~560 MB no total com 12 pedidos simultâneos de 50
  páginas. A unit pode limitar o conjunto (API + Chromium) em 1 GB.

### 5.6 Alternativa: Gotenberg por HTTP

Se um dia houver Docker (ou um host próprio para conversões): Gotenberg 8 em
`127.0.0.1`, `POST /forms/chromium/convert/html` com o mesmo HTML,
`preferCssPageSize=true`, `printBackground=true`, `--api-timeout` e
`--chromium-deny-list` para tudo que não seja `data:`. Limitação: para o
passo R65 o JavaScript do documento precisa ficar ligado; a CSP do `<meta>`
passaria a permitir só o `<script>` com nonce. A interface interna do motor
(`gerarPdf(html, opções) → Buffer`) permite trocar sem mexer nas rotas.

### 5.7 Testes do PDF (feitos)

`apps/api/test/integracao/intranet-pdf.test.ts`, com o Chromium de
`/opt/pw-browsers` (o mesmo do e2e) e o texto por página extraído pelo
`pdftotext` (poppler-utils, requisito dos testes):

- PDF válido (`%PDF-`, `pdf-lib` abre) nos **10 tamanhos** (A4, A3, A5,
  Carta, Ofício × retrato e paisagem), com o tamanho de página do layout
  (±1,5 pt); metadados (título, `Creator`, `Producer` = "Unificar", sem
  autor); `Content-Disposition` com o nome em ASCII e em UTF-8; `no-store`;
  versão antiga exige `history.view`; `documents.view` sozinho não exporta;
- **número de páginas igual ao da impressão do navegador** (o mesmo papel,
  com o JavaScript da página ligado) com cabeçalho/rodapé fixos e em fluxo
  (promovidos pelo servidor), cabeçalho e rodapé em **toda** página, e a
  **capa na primeira folha** (uma página a mais, com o modelo do layout de
  capa);
- rede: um documento com `<img src="http://127.0.0.1:<porta>/isca">` no
  conteúdo, no cabeçalho do layout, no CSS adicional e na capa **não acerta a
  isca** (nem conexão TCP); como controle, o mesmo papel num navegador comum
  acerta. No motor, HTML **cru** (sem sanitizar: `link`, `@import`,
  `@font-face`, `script`, `fetch`, `WebSocket`, `iframe`, `object`, `video`,
  `srcset`) não sai para a rede com e sem a CSP do `<meta>`; `file://` de um
  PNG real não entra no PDF; `<meta http-equiv="refresh">` faz a geração
  **falhar fechada** (503, sem rede);
- imagens do layout embutidas como `data:` (logo e fundo entram; link
  simbólico para fora de `uploads/layouts` não);
- limites: imagem de 20 000 × 20 000 → 422 antes de abrir o navegador;
  tabela de 60 000 linhas com `PDF_TEMPO_MAX_MS=1500` → 503 `pdf_demorou` em
  menos de 5,5 s, e o PDF seguinte sai; fila cheia → 503 `pdf_ocupado` com
  `Retry-After: 5`; espera máxima na fila → 503; 11 pedidos simultâneos → 2
  gerando, 8 na fila, o 11º recusado na hora e os 10 saem; navegador
  reciclado a cada N PDFs e quando ocioso;
- a cópia pública não tem rota de PDF.

Unitários: `test/unidade/arquivos-layout.test.ts` (caminho canônico, `..`,
link simbólico, oculto, falso, acima de 5 MB), `test/unidade/config.test.ts`
(`PDF_SEM_SANDBOX` recusado em produção) e `test/unidade/motor-pdf.test.ts`
(o `playwright-core` não é carregado na partida, só no primeiro PDF, e uma
vez só).

Na etapa Integrar: com a vaga e a fila tomadas, um pedido de PDF de um id
que nem existe dá 503 `pdf_ocupado` em menos de 150 ms (a recusa vem antes
da leitura do documento) e, com a vaga livre, volta a dar 404
(`intranet-pdf`, "fila cheia"); e o PDF do servidor contra a impressão do
PHP vivo (`diferencial/intranet-impressao.test.ts`, §6.8).

---

## 6. Testes diferenciais contra o PHP

Mesma abordagem da fundação: o PHP de verdade é o gabarito
(`apps/api/test/diferencial/php/harness.php`, uma consulta por tipo, saída
JSON), o banco é o de testes, cada arquivo cria e apaga as próprias fixtures.
Tudo o que esta seção planejou está implementado (etapa API). Arquivos, em
`apps/api/test/diferencial/`:

| Arquivo                              | O que compara com o PHP                                                                                                                                                                                     |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `intranet-contratos.test.ts`         | catálogos do `DocLayout`, `(int)` e `!empty()`                                                                                                                                                              |
| `documentos-sanitizador.test.ts`     | `quickFilter`, `url`, `style`, a caminhada sobre a mesma árvore e o fim a fim; corpus + **5 000 casos sorteados** (3 000 livres, 2 000 bem formados) + 1 500 URLs e 1 000 estilos sorteados; propriedades   |
| `documentos-quill-navegador.test.ts` | HTML do **Quill 2.0.3 real** (Deltas de toda a barra + 400 sorteados) × PHP; **no Chromium**, mais de 4 000 saídas do sanitizador num `<template>`: nada fora da lista e reparse estável                    |
| `documentos-css.test.ts`             | `CssSanitizer::clean`/`wouldChange` no corpus + **4 000 casos sorteados**; propriedades do filtro do layout (D3)                                                                                            |
| `documentos-papel.test.ts`           | `dims`, `fontsOf`/`sizesOf`, slugs, `fontCss`, `editorConfig`, `contentCss`, `placeholders`, `strip_tags`, `core_e`, `printPalette`, `Branding::name` e o **`renderHtml` inteiro, byte a byte** numa matriz |
| `documentos-selecao.test.ts`         | `find`/`findOrDefault`/`active`, `intra_collect_layout_fields`, `intra_cover_for`, `intra_layouts_editor_json` sobre o mesmo banco                                                                          |
| `intranet-fluxos.test.ts`            | §6.5: as operações no PHP vivo (`php -S`) e no app novo, linhas, auditoria e avisos                                                                                                                         |
| `intranet-interoperacao.test.ts`     | o papel do PHP (render.php real) × o do app novo para documentos gravados de um lado e lidos do outro                                                                                                       |

Os casos sorteados usam semente fixa (`corpus/gerador.ts`, mulberry32): a
mesma execução gera sempre os mesmos casos, e uma falha aponta o índice.

### 6.1 Oráculo e versão do PHP

Produção roda **PHP 8.4** (`Dom\HTMLDocument`, HTML5); o ambiente local tem
**PHP 8.3** (`DOMDocument`, libxml). O porte do sanitizador usa **parse5**
(HTML5, a mesma árvore que o parser do PHP 8.4) e segue a produção. Então:

- o harness devolve, junto de cada resultado do sanitizador, qual DOM rodou
  (`html5` | `libxml`);
- com `html5` (PHP 8.4): igualdade exata em todo o corpus;
- com `libxml` (8.3): igualdade exata só nos casos marcados `estavel` (HTML
  bem formado, sem NBSP, sem elemento fora de lugar — onde os dois parsers
  concordam); os demais comparam com o **gabarito do 8.4** versionado
  (`test/diferencial/gabaritos/sanitizador.php84.json`, gerado por
  `pnpm gerar:gabarito-sanitizador` com `PHP_BIN` apontando para um PHP 8.4)
  e, sem gabarito, ficam como teste **pulado** explícito (`it.skipIf`, que
  aparece como "skipped" na saída) — nunca passam calados. **O gabarito
  existe desde 10/12/2026**: foi gerado com o PHP 8.4.28 oficial (compilado
  na máquina de testes, em `/opt/php84`) por
  `PHP_BIN=/opt/php84/bin/php pnpm gerar:gabarito-sanitizador`, depois das
  correções do sanitizador no PHP e no porte
  ([docs/correcoes-php84.md, item 4](../../docs/correcoes-php84.md#4-sanitizador-php-84-e-o-porte)).
  Com o PHP 8.3 local, o porte é conferido contra ele em todo o corpus e nos
  sorteados; com um PHP 8.4 no `PHP_BIN`, roda o fim a fim exato e confere
  que o gabarito ainda é o que o PHP dá (com o 8.3, esses testes do 8.4
  aparecem como "skipped"). A **caminhada sobre a mesma árvore**, que
  independe do parser, continua comparada em todos os casos;
- conferido no PHP 8.4: o serializador do PHP 8.4 deixa `<` e `>` crus
  dentro de atributos, e o porte faz o mesmo (as duas formas são seguras).

### 6.2 Funções comparadas

| PHP                                                    | Porte (TS)                                        | Consulta do harness                        | Casos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------ | ------------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HtmlSanitizer::clean`                                 | `sanitizarHtml`                                   | `htmlClean`                                | corpus §6.3 inteiro; propriedades §6.4                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `HtmlSanitizer::quickFilter`                           | `filtroRapido`                                    | `htmlQuickFilter`                          | vetores com `on*`, `javascript:`, tags quebradas, maiúsculas, quebras de linha                                                                                                                                                                                                                                                                                                                                                                                                                |
| `HtmlSanitizer::url` (href e src)                      | `urlPermitida`                                    | `htmlUrl`                                  | esquemas, controles, espaços, U+FFFD, entidades, `data:` válidos e inválidos                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `HtmlSanitizer::style`                                 | `estiloPermitido`                                 | `htmlStyle`                                | cores do Quill, `url(`, `expression`, `\`, `<`, comentários entre letras; desde 09/12/2026, image-set()/-webkit-image-set()/cross-fade()/element()/image()/src() e data: (D25 no PHP), nos casos fixos e nos pedaços sorteados                                                                                                                                                                                                                                                                |
| `CssSanitizer::clean`, `wouldChange`                   | `sanitizarCss`, `cssMudaria`                      | `cssClean`, `cssWouldChange`               | corpus CSS §6.3                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `CssSanitizer::cleanLayout`, `layoutWouldChange` (D3)  | `sanitizarCssDoLayout`, `cssDoLayoutSeraFiltrado` | `cssCleanLayout`, `cssLayoutWouldChange`   | igualdade exata no corpus CSS, nos 4 000 sorteados e em casos que pegaram leituras diferentes entre o JavaScript e o PHP ("İ" antes do `url(`, U+00A0, escapes e `url(` sem fechamento no fim); `image-set()` e tab no endereço                                                                                                                                                                                                                                                               |
| `DocLayout::cleanFontName`, `cssString` (D4)           | `nomeDeFonteLimpo`, `stringCss`                   | `docCleanFontName`, `docCssString`         | nomes com `</style>`, aspas, barra, nulo, controles, acentos, U+00A0 e caracteres de largura zero                                                                                                                                                                                                                                                                                                                                                                                             |
| `DocLayout::pageSizes`, `defaultFonts`, `defaultSizes` | catálogos de `@unificar/shared`                   | `docCatalogos`                             | **já implementado**                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `DocLayout::dims`                                      | `dimensoes`                                       | `docDims`                                  | todos os tamanhos × orientações + tamanho desconhecido + orientação inválida                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `DocLayout::fontsOf`, `sizesOf` (`jsonList`)           | `fontesDo`, `tamanhosDo`                          | `docFontsOf`, `docSizesOf`                 | null, "", JSON lista, JSON com vazios e números, `[]`, CSV com espaços, JSON inválido, objeto JSON                                                                                                                                                                                                                                                                                                                                                                                            |
| `DocLayout::fontSlug`, `sizeSlug`                      | `slugFonte`, `slugTamanho`                        | `docSlug`                                  | acentos, espaços, símbolos, "10.5pt", vazio                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `DocLayout::fontCss`                                   | `cssDeFontes`                                     | `docFontCss`                               | padrões; nomes com aspas, barras, `</style>` e quebra de linha (D4: o mesmo texto nos dois desde a correção do PHP)                                                                                                                                                                                                                                                                                                                                                                           |
| `DocLayout::editorConfig`                              | `configDoEditor`                                  | `docEditorConfig`                          | layout null, cada tamanho/orientação, com `extra` (name, kind)                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `DocLayout::contentCss`                                | `cssDoConteudo`                                   | `docContentCss`                            | texto inteiro                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `DocLayout::placeholders`                              | `substituirVariaveis`                             | `docPlaceholders`                          | todas as chaves, ausentes, `extra`, HTML especial nos valores, `{{{{titulo}}}}`, chave dentro de valor, logo com e sem caminho                                                                                                                                                                                                                                                                                                                                                                |
| `DocLayout::renderHtml` (e `render`)                   | `renderizarPapel`                                 | `docRenderHtml`                            | matriz: layout (fixo, em fluxo, sem cabeçalho, fundo, fundo de capa, CSS adicional sem filtro, fontes restritas) × capa (nenhuma; layout de capa com HTML próprio; HTML vazio → modelo; só HTML; layout sem modelo e HTML vazio → sem capa) × fonte/tamanho (do documento; do layout; nenhum → 12pt) × barra/autoimpressão × meta com data fixa; mais um layout com CSS adicional, `extra_css` e nomes de fonte maliciosos (D3/D4: o mesmo papel). Comparação do texto inteiro, nonce ausente |
| `DocLayout::find`, `findOrDefault`, `active`           | `acharLayout`, `layoutOuPadrao`, `layoutsAtivos`  | `docFind`, `docFindOrDefault`, `docActive` | banco montado pelo teste: inativo pedido (volta mesmo inativo), sem padrão, dois padrões, nenhum ativo, `kind` page/cover/both, ordem por nome                                                                                                                                                                                                                                                                                                                                                |
| `intra_collect_layout_fields`                          | `coletarCamposLayout`                             | `intraCollect`                             | id 0/inexistente/inativo/só capa; capa page/inativa; fonte fora da lista; capa vazia, só espaço, `<p><br></p>`, só imagem, `&nbsp;`                                                                                                                                                                                                                                                                                                                                                           |
| `intra_cover_for`                                      | `capaDo`                                          | `intraCoverFor`                            | com/sem layout de capa, layout excluído, HTML em branco                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `intra_layouts_editor_json`                            | montagem de `LayoutNoEditor`                      | `intraEditorJson`                          | lista vazia, layouts de todos os usos                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `Tokens::printPalette`                                 | `paletaDeImpressao`                               | `printPalette`                             | sem configuração, `print.*` definidos, cores inválidas, primária clara/escura                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `Branding::name`                                       | (já no `carregarMarca`)                           | `brandingName`                             | `name`, `org_name`, `app.name`, nenhum                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `strip_tags` (+ `trim`) da regra da capa               | `semTagsPhp`                                      | `stripTags`                                | saídas do sanitizador, comentários, `<` solto, aspas em atributos                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `htmlspecialchars(ENT_QUOTES)` (`core_e`)              | `escaparHtml`                                     | `coreE`                                    | `& < > " '`, UTF-8 inválido, entidades já escapadas                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| (int) e `!empty()`                                     | `inteiroPhp`, `marcadoPhp`                        | `intPhp`, `emptyPhp`                       | **já implementado**                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

- `HtmlSanitizer::recheck` × `refiltrarAtributos` e `placeholderInTag` ×
  `variavelDentroDeTag` (consultas `htmlRecheck` e `htmlPlaceholderInTag` do
  harness): caso a caso, e o papel inteiro com variável em `style`, `class`,
  `title` e `alt` (cabeçalho, rodapé, modelo de capa e capa do documento) e,
  com o PHP 8.4, em `href`/`src` — a mesma saída nos dois.

Datas: `{{data}}` padrão usa "hoje" — os casos passam `meta.date`, e um caso
congela o relógio dos dois lados. URLs: o teste lê o `BASE_URL` do PHP e usa o
mesmo valor como `LEGACY_URL` do porte.

### 6.3 Corpus

Fixtures em `apps/api/test/diferencial/corpus/` (HTML e CSS sintéticos —
nenhum documento real do hospital, LGPD):

1. **Documentos reais do editor**: HTML produzido pelo **Quill 2.0.3 de
   verdade** num Chromium do Playwright a partir de Deltas com todos os
   formatos da barra (R24): títulos, negrito/itálico/sublinhado/tachado, cor e
   fundo (`style="color: rgb(...)"`), sub/sobrescrito, alinhamentos, listas
   `data-list` ordered/bullet/checked/unchecked com recuo 0–8 e os
   `<span class="ql-ui" contenteditable="false">`, citação, bloco de código,
   link, imagem `data:`, classes `ql-font-*`/`ql-size-*`, espaços múltiplos e
   NBSP. Mais o cabeçalho e o rodapé do layout semeado (R98).
2. **Tabelas**: coladas do Word/Google Docs (com `colgroup`, `thead`,
   `colspan`/`rowspan`, larguras, estilos, `<o:p>` e outras tags com `:`),
   `<td>` fora de tabela, tabela dentro de lista, conteúdo legado com listas
   sem `data-list` e `<font>`.
3. **Imagens `data:`**: png, jpeg, jpg, gif, webp, bmp e svg+xml em base64;
   base64 com quebras de linha e espaços; `DATA:` em maiúsculas;
   `data:image/svg+xml;utf8,...` (sem base64 → removida); `data:text/html`;
   `data:` em `href`; base64 de 8 MB (desempenho).
4. **XSS conhecidos**: a lista da OWASP (`onerror`, `onload`, `<svg>`,
   `javascript:` com entidades decimais/hexadecimais, tabulação e quebra de
   linha no meio, `&colon;`, maiúsculas, nulos), `<iframe srcdoc>`,
   `<object data>`, `<embed>`, `<form action>`, `<input autofocus onfocus>`,
   `<details open ontoggle>`, `<video><source onerror>`, `<base href>`,
   `<meta http-equiv=refresh>`, `<link rel=import>`, `<template><script>`,
   `<xmp>`, `<plaintext>`, `<listing>`, CDATA em conteúdo estrangeiro,
   comentários malformados (`<!--><img onerror>-->`, `<!-- --!><img>`), `<?xml`.
5. **mXSS**: `<noscript><p title="</noscript><img src=x onerror=alert(1)>">`,
   `<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">`,
   `<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>`,
   `<form><math><mtext></form><form><mglyph><style></math><img src onerror=alert(1)>`,
   adoção por tabela (`<table><a>`), `<select><style>`, aninhamento de `<a>`
   e `<p>`, `<image>` → `<img>`.
6. **CSS malicioso**: `url(javascript:...)`, `url("javascript:")`,
   `url(data:text/html,...)`, `expression(...)`, `exp/**/ression`,
   `@import url(...)`, `@import "x"`, `@@importimport`, `@import` aninhado 20
   vezes (não estabiliza → ""), escapes `\40 import`/`\000040`, nulos e
   controles, `</style><script>`, `<!-- -->`, `behavior:url()`,
   `-moz-binding`, `url(//host)`, `url(\\host)`, `url(/uploads/x.png)`,
   `url(data:image/png;base64,...)`, `@font-face{src:url(http://x)}`,
   `content:"</style>"`, e CSS legítimo de layout (`.doc-content > p`,
   `h1 + p`, `@media print`) para documentar o efeito do `>`.

Mais um **fuzz semeado** (PRNG com semente fixa, ~500 combinações de
fragmentos do corpus), comparando PHP e porte caso a caso: pega diferenças de
regex (PCRE × JavaScript) que um corpus escrito à mão não pega.

### 6.4 Propriedades (no porte, sem depender do PHP)

- **idempotência**: `sanitizar(sanitizar(x)) === sanitizar(x)`;
- **estabilidade de reparse (o critério de mXSS)**:
  `serializar(parse(y)) === y` para toda saída `y`, e a árvore reparseada só tem elementos e atributos
  da lista de permitidos;
- **no navegador real**: num Chromium do Playwright, `template.innerHTML = y`
  não cria `script`, `on*`, `javascript:` nem elemento fora da lista, e o
  `innerHTML` volta igual a `y`;
- **CSS**: saída do filtro do layout sem `</style`, `@import`, `url(` externo
  nem `expression(`, por mais voltas que o texto dê.

### 6.5 Fluxos (efeitos no banco)

Para cada cenário — criar (com e sem `documents.publish`), salvar sem
alteração (mesmo usuário e outro usuário: R33), salvar com alteração, mudar só
o status, restaurar, restaurar a versão atual, excluir, gravar layout (com
"0" nos campos, padrão único, imagens inválidas), excluir layout em uso e
livre — o teste executa a operação **no PHP** (servidor embutido `php -S` na
raiz, `UNIFICAR_DB_NAME` do teste, login com usuário de fixture, token CSRF lido
do formulário) e **no app novo** (`inject`), em documentos gêmeos, e compara:
linhas de `intra_documents`, `intra_document_versions` e `intra_layouts`
(menos ids, datas e token), linhas de `audit_log` (ação, entidade, detalhes,
módulo) e o texto do aviso (no PHP, lido da página de destino).

Implementado em `intranet-fluxos.test.ts`, com o cliente de
`test/apoio/servidorPhp.ts` (sobe o `php -S`, faz login, lê o token CSRF da
página e os avisos da página de destino). Passos comparados: criar com e sem
`documents.publish`, salvar sem alteração pela mesma pessoa e por outra
(`updated_at`), salvar com alteração (nota "0"), mudar só o status, salvar
sem a permissão de publicar, restaurar uma versão antiga, a atual e uma
inexistente, restaurar uma versão cujo layout foi excluído (D9: layout NULL
nos dois e o documento continua gravável), título vazio, excluir e excluir
de novo; layouts: gravar com "0" e valores sujos (padrão único), com CSS
adicional e nomes de fonte maliciosos (D3/D4: a mesma linha filtrada e o
mesmo aviso) e com CSS comum (gravado como digitado), imagem inválida,
editar, excluir em uso, livre e inexistente. Em todos, as linhas (menos ids, datas e token), a
auditoria (usuário, módulo, ação, entidade, detalhes byte a byte, IP) e o
texto do aviso são iguais nos dois lados.

### 6.6 E2E (Playwright) — feito na etapa Web

Contra o build de produção servido pela API (CSP, service worker e cookies
como no VPS), com o Chromium do Playwright. O `e2e/preparar.ts` cria direto no
banco as contas de cada perfil e as concessões em `permission_grants`
(`e2e/apoio/contas.ts`): o admin global, o preset **editor** e o **leitor**
da Intranet, uma conta só com `documents.view`, uma com `layouts.*` pela
chave do módulo **Documentos** e uma sem permissão na Intranet. Em todo
teste, um vigia junta os erros de console, as exceções de página e as
recusas de CSP de todas as abas e quadros: recusa de CSP nunca é aceita, e
só os 4xx/5xx que o próprio teste provoca são tolerados.

| Arquivo (`apps/web/e2e/`)          | Fluxos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `intranet-documentos.spec.ts`      | criar pelo Quill (negrito, fonte pela barra, cor, fonte e tamanho do layout, publicado com cópia pública); reabrir e salvar sem mexer (sem versão nova); editar (v2), só o status (sem versão), título obrigatório; lista (busca, filtro, selos, ordem das ações, cópia do link para a área de transferência); histórico (v1 no papel com o selo, restaurar → v3); visualizar (barra, papel, fonte no papel); imprimir (autoimpressão do iframe, botão e Ctrl+P, `@page`); baixar o PDF (é PDF); cópia pública sem sessão, `&pdf=1` e fechada ao despublicar; excluir; nada de `/api` no cache do service worker |
| `intranet-permissoes.spec.ts`      | leitor (lista e papel; sem criar, editar, histórico, versão antiga nem excluir — e a API recusa cada uma); só `documents.view` (sem imprimir nem PDF); editor (sem publicar: mantém o status; restaura; não exclui; criação sempre rascunho); sem acesso ao módulo; módulo desativado na tela e na cópia pública                                                                                                                                                                                                                                                                                                 |
| `layouts.spec.ts`                  | novo layout com logo, cabeçalho, fontes restritas e "outras fontes" filtradas; imagem inválida (texto do PHP, nada gravado); pré-visualizar com o logo, `@page` e "Testar impressão/PDF", pela Administração e pela Intranet; o layout novo no editor (fontes mantidas ao trocar, largura da folha, fora da lista de capas); excluir em uso (desativa) e livre; permissões pela chave de Documentos, só ver (editor) e nenhuma (leitor)                                                                                                                                                                          |
| `intranet-celular-teclado.spec.ts` | documento com capa criado só com o teclado (rótulos, "Pular para o conteúdo", Enter envia), capa na primeira folha do papel; aviso ao sair com alterações não salvas; em 375 px, nenhuma tela rola de lado, a lista vira cartões e o menu lateral abre pelo botão; cópia pública no celular                                                                                                                                                                                                                                                                                                                      |
| `estados.spec.ts`                  | "Carregando…", falha do servidor com "Tentar de novo", sem rede, nenhum layout ativo (R20)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `sessao-e-telas.spec.ts`           | regressões da 1ª verificação: falha passageira do `/me` e sessão encerrada em outra aba sem perder o editor, CSRF renovado, Sair com texto não salvo, 401 nas telas, volta ao endereço pedido, menus com Esc/clique fora e diálogo no celular, nomes acessíveis da barra e caixa de link, linha atual do histórico, layout "0", `v` como o `(int)` do PHP, noindex e nenhum `.map`, versão nova do service worker                                                                                                                                                                                                |
| `shell.spec.ts`                    | login, topo, menu da Intranet, página desconhecida da Intranet (R6), service worker, sair                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Para os testes de layout, uma pasta temporária faz o papel do `uploads/` do
PHP (`UPLOADS_DIR` da API) e o teste responde `/uploads/...` a partir dela —
em produção quem serve é o Nginx. A impressão é interceptada (um contador no
lugar de `window.print` em toda página e quadro); a autoimpressão e o botão
chamam o `print()` do **iframe** do papel, nunca o da moldura.

### 6.7 Divergências de saída do porte

Onde a saída do porte não é byte a byte a do PHP, e por quê. Fora desta
tabela, a igualdade é exata e conferida.

| Onde                                | Diferença                                                                                        | Motivo                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `renderHtml`: cabeçalho/rodapé/capa | Sanitizados de novo                                                                              | D5 — idempotente no HTML já limpo; desde 08/12/2026 o PHP faz o mesmo (saída igual, conferida)   |
| `renderHtml`: `nonce`, `cspMeta`    | Atributo `nonce` nos `<style>`/`<script>`; `<meta>` de CSP no PDF                                | Extensões opcionais; sem elas o texto é o do PHP (conferido: tirando o `nonce`, o resto é igual) |
| `HtmlSanitizer::clean`              | No PHP 8.3 local (libxml), HTML malformado dá outra árvore e o NBSP sai como caractere           | Do parser do PHP 8.3, não do porte: o porte segue o 8.4 da produção (R82, §6.1)                  |
| `HtmlSanitizer::clean`              | `<` e `>` crus dentro de atributos (como o serializador do PHP 8.4); o parse5 8.1.1 os escaparia | Segue o PHP 8.4; as duas formas são seguras. Conferido no PHP 8.4.28 (gabarito, §6.1)            |

### 6.8 Integração com o PHP vivo (etapa Integrar)

As duas telas no **mesmo banco**, como vão conviver até a virada, com a
mesma pessoa logada nos dois lados. O PHP sobe com
`php -S 127.0.0.1:<porta> -t <raiz do repositório>` e `UNIFICAR_DB_NAME`
exportado: o config versionado dos testes (`apps/api/test/apoio/config-teste.php`,
por `UNIFICAR_CONFIG`; até a conferência final dos Documentos era o
`config/config.php` local, que falta num clone novo) lê o banco dessa
variável e, com `app.base_url` nulo, o PHP detecta o `BASE_URL` pelo `Host`
— não é preciso mais nada. No e2e, o `playwright.config.ts` sobe esse PHP ao lado da
API (porta `E2E_PHP_PORT`, padrão 8090); os pedidos do PHP ao CDN
(Bootstrap, ícones, Quill 2.0.3) são respondidos com os arquivos do
`node_modules` e o `/uploads/layouts/` com a pasta de uploads do e2e
(`e2e/apoio/php.ts`): o teste não depende da internet e nada sai da
máquina.

**Pela tela, dos dois lados** — `apps/web/e2e/interoperacao-php.spec.ts`:

| Teste                                        | O que confere                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a mesma digitação nos dois editores          | a mesma sequência de teclas e botões da barra (negrito, fonte e tamanho pela barra, cor, título, lista, alinhamento, capa) no Quill do PHP e no do app novo grava **o mesmo HTML, byte a byte**, e os mesmos campos                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| nascido no PHP                               | aberto no app novo com tudo no lugar (fonte de nome composto, cor, capa); salvar sem mexer **não cria versão**; editado (v2); o histórico igual nas duas telas; de volta no PHP, o editor e o papel com a edição; a linha da lista igual                                                                                                                                                                                                                                                                                                                                                                                                                 |
| nascido no app novo                          | o mesmo no sentido contrário, com fontes de uma palavra: o Quill do PHP também devolve o HTML do app novo sem mudança                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| D22 e D21                                    | a fonte de nome composto continua ao reabrir nos dois editores e salvar sem mexer não cria versão (até 08/12/2026 o PHP descartava `ql-font-times-new-roman` e criava versão sem ela); a barra do editor fica no alto da folha nos dois (`top: 0`)                                                                                                                                                                                                                                                                                                                                                                                                       |
| publicar num lado, abrir no outro            | publicado no app novo → a cópia pública do PHP abre sem sessão, com o mesmo texto da do app novo; despublicado no PHP → as duas fecham; republicado no PHP → o **mesmo** link do app novo volta (R57); rascunho no app novo → as duas fecham                                                                                                                                                                                                                                                                                                                                                                                                             |
| restaurar num lado e ver no outro            | restaurar no PHP (v3) e no app novo (v4): os dois históricos iguais, os dois papéis com o conteúdo certo, as notas de restauração                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| excluir no app novo                          | some da lista do PHP; o editor do PHP avisa "Documento não encontrado."; o link antigo dá 404; as versões vão junto                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| layout gravado de um lado                    | gravado no cadastro do PHP, aberto e salvo sem mexer no app novo: **a mesma linha** de `intra_layouts`; e o contrário; as listas de fontes e tamanhos do layout iguais nos dois editores                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| colar do Word, do Docs e da web              | o HTML que o Word, o Google Docs e uma página mandam ao colar (formatação escrita como estilo: negrito, itálico, sublinhado, tachado, alinhamento, direção, recuo, cores, tabela) dá **o mesmo HTML** nos dois editores; gravado nos dois lados, o mesmo `content_html`; cor e fundo na ordem do colado (desde 09/12/2026)                                                                                                                                                                                                                                                                                                                               |
| reabrir conteúdo com estilo                  | 12 casos gravados pela API (o sanitizador os grava como vieram): o mesmo HTML nos dois editores ao abrir. Os 8 que já estão na forma da abertura (fundo e cor, cor e fundo, fonte e tamanho nas duas ordens, fonte composta com tamanho, fundo e cor, o negrito com fundo transparente do colar antigo do Docs, recuo e centro nas duas ordens) voltam iguais e salvar sem mexer **não cria versão em nenhum dos lados**; os 4 escritos só como estilo ou com o `style` antes do `class` (o que a barra gravava até esta versão) viram a forma do editor na primeira vez (o `class` primeiro), o mesmo HTML nos dois, e dali em diante também sem versão |
| R31: três aberturas seguidas                 | o mesmo trecho gravado nas duas ordens em que os editores antigos o deixavam: aberto e salvo sem mexer três vezes em cada lado, sempre "sem alterações de conteúdo" e só a v1 no histórico                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| R31: colar do Google Docs                    | o colado do Docs dá o mesmo HTML nos dois editores, com cor e fundo na ordem do colado; reaberto e salvo três vezes em cada lado, sem versão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| R31: formatado pela barra em ordens comuns   | cliques de verdade na barra, nos dois editores: cor no texto todo e depois tamanho na 1ª palavra; fundo no texto todo e depois fonte na 1ª palavra; dois trechos com cor e fundo escolhidos em ordens trocadas; fonte na 2ª palavra e depois tamanho na linha toda; e o controle (tamanho e depois cor). Os mesmos cliques dão o mesmo HTML nos dois editores e os dois gravam o mesmo HTML — a forma da abertura, que nos quatro primeiros difere do que está no editor (prova de que o caso exercita o problema); reaberto e salvo no lado em que nasceu, no outro e de novo no primeiro: o editor monta o gravado e nenhum salvar cria versão         |
| R31: a capa formatada pela barra             | o mesmo na capa, nos dois lados                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| R31 no PHP fora da Intranet                  | Documentos (`doc-form.js`) e Comunicados do RH (o campo do `DocEditor.init`), formatados pela barra: reabertos e salvos sem mexer duas vezes, o conteúdo gravado não muda e Documentos não registra versão                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| D22 na edição                                | Times New Roman no parágrafo e cor na 1ª palavra, pela barra, nos dois editores: a fonte continua no resto do parágrafo (no editor e na barra, com o cursor ali), o mesmo HTML nos dois, e reabrir e salvar nos dois lados não cria versão                                                                                                                                                                                                                                                                                                                                                                                                               |
| formato com o cursor parado                  | quatro casos pela barra, sem seleção, nos dois editores: negrito no fim da linha, cor no meio da linha, Times New Roman no texto e tamanho no fim, itálico num parágrafo vazio. O marcador do Quill (`<span class="ql-cursor">` com U+FEFF) está no editor na hora de salvar (prova de que o caso exercita o problema), e os dois lados gravam o mesmo HTML, sem ele; reaberto e salvo no lado em que nasceu, no outro e de novo no primeiro: o editor monta o gravado e nenhum salvar cria versão                                                                                                                                                       |
| cursor parado na capa, em Documentos e no RH | o mesmo (negrito no fim da linha) na capa dos dois lados, em Documentos (sem "Nova versão registrada" ao reabrir e salvar) e nos Comunicados do RH (o corpo gravado não muda)                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| marcador de cursor já gravado                | conteúdo gravado com o marcador antes desta versão (negrito no fim; cor no meio): os dois editores o abrem sem o marcador e sem espaço no lugar (antes: `<strong> </strong>`, e dois espaços entre as palavras no caso da cor); o primeiro salvar grava essa forma numa versão (uma vez só) e, dali em diante, abrir e salvar sem mexer duas vezes em cada lado não cria versão                                                                                                                                                                                                                                                                          |
| uma conta por editor ao salvar (PHP)         | dispara o submit sem enviar e conta as cópias do Quill que ele monta: 2 na Intranet e 2 em Documentos (conteúdo e capa; antes, 4), 1 nos Comunicados do RH; os campos do formulário ficam com o HTML certo; depois de digitar no conteúdo, o salvar seguinte faz a conta de novo só para ele (1 cópia) e grava o texto novo; sem capa, o campo da capa vai vazio                                                                                                                                                                                                                                                                                         |
| web-09 no PHP                                | cada controle da barra do editor do PHP tem o nome acessível em português, igual ao do app novo; a árvore de acessibilidade das duas barras é a mesma; os rótulos dos seletores são o botão do Quill (`role="button"`, `aria-expanded`, `aria-controls`), sem `aria-haspopup`; os itens de cada seletor têm nome, iguais nos dois (Título 1–4 e Normal; Alinhar à esquerda...; as cores pelo nome em português, como "Vermelho" e "Padrão (sem fundo)", não pelo código), e com o seletor aberto o leitor anuncia a cor pelo nome; os níveis de título aparecem como "Título 1…4" e a caixa de link em português                                         |

Todos os testes das linhas desde "reabrir conteúdo com estilo" falham com o
código de antes desta versão (b68c2dd), inclusive o "reabrir conteúdo com
estilo" (o editor antigo inverte fundo e cor: "Error: fundo e cor", esperado
`background-color: …; color: …` e recebido `color: …; background-color: …`;
conferido de novo na verificação 2 e no ajuste seguinte). Os quatro últimos
também falham com o código da 1ª rodada de ajustes desta versão, antes da
verificação 2: o marcador vai para o banco (`<p>Alfa Beta Gama
Delta<strong><span class="ql-cursor">U+FEFF</span></strong></p>`), o gravado
com o marcador abre como `<strong> </strong>` e o salvar monta 4 cópias do
Quill em vez de 2. No b68c2dd, o "uma conta por editor" acusa 0 cópias:
aquele código gravava o HTML do editor como estava, sem conta nenhuma (e com
o R31).

**Impressão** — `apps/api/test/diferencial/intranet-impressao.test.ts`, no
Chromium, para cinco documentos: tabela com células mescladas, listas
aninhadas e de tarefas, citação, bloco de código, imagem embutida, fontes e
tamanhos pela barra, cores; capa com modelo, logo, fundo, cabeçalho e
rodapé; capa com HTML próprio; layout A4 com cabeçalho e rodapé fixos, logo
e fundo; Carta **paisagem** com cabeçalho e rodapé em fluxo (promovidos pelo
script); A5 com CSS adicional; Ofício; cabeçalho e rodapé em fluxo altos
demais (vão para o corpo); um manual de 9 páginas com tabela e lista longas;
a capa com o layout semeado "Padrão A4 (retrato)" (cabeçalho e rodapé,
R68); margem + cabeçalho fixo acima de ¼ do A4 em três folhas (pdf-05); link
sem ponto de quebra no conteúdo e título sem espaço no cabeçalho em fluxo
(pdf-04).

| Comparação                                                                                                                 | Resultado                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| HTML do papel (render.php vivo × API), fora a barra (D7) e o nonce                                                         | igual, byte a byte                                                                                                          |
| Tela: captura da página inteira, `deviceScaleFactor` 1, com as folhas paginadas pelo script (R74)                          | **0 pixel** diferente                                                                                                       |
| Impressão: `page.pdf()` da tela `page=print` do PHP × do papel do app novo (o documento que o `print()` do iframe imprime) | mesmo número de páginas e tamanho; páginas rasterizadas (50 dpi) com 0 pixel diferente                                      |
| PDF do servidor × `page.pdf()` da tela de impressão do PHP                                                                 | mesmo número de páginas, mesmo tamanho, mesmas margens (caixa impressa por página) e 0 pixel diferente; o teste tolera 0,1% |

**Caixas no Chromium** — `apps/api/test/diferencial/documentos-papel-chromium.test.ts`,
o papel do PHP (pelo harness) e o do porte, na tela, na mídia de impressão e
no PDF (`pdftotext -bbox`): a caixa do conteúdo da capa começa depois do
cabeçalho + 4 mm e termina antes do rodapé − 4 mm, e o texto também (layout
semeado, cabeçalho em fluxo de três linhas, só rodapé alto, cabeçalho alto e
rodapé em fluxo); na 2ª e na 3ª folhas, as palavras do corpo ficam abaixo da
caixa do cabeçalho e acima da do rodapé (faixa de 84 mm no alto e no pé); a
moldura não passa da folha e nenhuma palavra passa da margem direita (link
longo no conteúdo e título longo no cabeçalho em fluxo); e, no layout de capa
degenerado (A4 paisagem com margens 40/40, cabeçalho de 70 mm e rodapé de 60
mm; A5 com margens 60/60 e cabeçalho e rodapé de 80 mm), a caixa do conteúdo
da capa tem altura, o título aparece no PDF e o rodapé termina na margem
inferior. Os 8 primeiros casos falham com o código anterior (conferido rodando
o teste sobre o `b68c2dd`); os 2 do layout degenerado, com o código de antes
do ajuste (a capa entre o cabeçalho e o rodapé sem a exceção).

O papel do app novo é carregado com a CSP da API (a resposta de verdade,
nonce incluído): nenhuma recusa de CSP. Com `PARIDADE_SAIDA=<pasta>`, o teste
grava os PDFs e as capturas de cada lado para a comparação a olho.

**Achados da etapa.** Nenhuma diferença entre o PHP e o app novo no papel, na
impressão ou no PDF. Uma diferença de paridade no editor, corrigida, e
quatro achados que não são de paridade:

0. **Colar e reabrir com formatação escrita como estilo (R24), corrigido**:
   comparando o mesmo colar nos dois editores, o app novo perdia negrito,
   itálico, sublinhado, tachado, alinhamento, direção e o recuo da primeira
   linha do que vinha do Word, do Google Docs ou de uma página — o caminho
   mais comum para criar um documento — e, ao reabrir, o alinhamento e o
   negrito escritos como estilo. Causa: a CSP do app (`style-src 'self'`)
   impede que o atributo `style` vire estilo no documento do `DOMParser`
   em que o Quill converte o HTML, e o Quill lê esses formatos de
   `node.style`; a etapa Web tinha coberto só a cor. Correção em
   `apps/web/src/componentes/editor/quill.ts` (`complementarFormatos`): com
   o estilo barrado, o atributo é lido por CSSOM e o nó passa de novo pelo
   `matchAttributor` do Quill e por uma cópia do `matchStyles`. Antes: 10
   de 16 casos de colar e reabrir diferentes do PHP; depois: 0. Regressão:
   os testes "colar do Word, do Docs e da web" e "reabrir conteúdo com
   estilo" acima (falham sem a correção: conferido revertendo o arquivo).

1. **D22 na prática**: o defeito da fonte de nome composto existia no PHP e
   o e2e o mostrava (abrir e salvar sem mexer criava versão sem a fonte).
   **Corrigido no PHP em 08/12/2026** (`doc-editor.js`, o mesmo complemento
   do app novo, na configuração do Quill para valer já no conteúdo inicial);
   o e2e agora exige, nos dois editores, a fonte no lugar e "sem versão".
2. **Cabeçalho da capa sobre o conteúdo (R68, nos dois lados)**: no
   `DocLayout.php:432-434`, `.cover-header` e `.cover-content` começavam os
   dois na margem superior (e o rodapé e o conteúdo terminavam na inferior).
   **Corrigido nos dois lados em 09/12/2026** (§2.F, R68; §11, item 13).
3. **PDF do servidor** (medição, §12): a fila cheia recusava só depois de
   ler e montar o documento inteiro, e o `playwright-core` pesava ~95 MB no
   processo da API desde a partida. Corrigidos, com teste (§5.3, §5.7).
4. **Abrir e salvar sem mexer criava versão por causa da ordem das classes e
   do `style` (R31, nos dois lados) — corrigido nos dois em 09/12/2026.**
   Achado com cor e fundo no mesmo trecho (`background-color: …; color: …`
   voltava invertido a cada abertura); a verificação mostrou mais duas causas:
   o que a barra grava não é o que a abertura monta (o `style` antes do
   `class` quando a cor vem antes da fonte ou do tamanho num pedaço do trecho;
   a ordem que o trecho vizinho impõe) e a fonte de nome composto que o
   modelo do editor esquecia ao dividir um trecho; a verificação 2, o
   marcador de cursor do Quill gravado quando alguém escolhia um formato sem
   seleção e salvava em seguida (defeito que já existia na produção). Correção
   em quatro partes, iguais nos dois editores (§2.C, R31): a ordem do HTML de
   origem na conversão (`keepSourceOrder` / `ordemDoHtml`), a forma da
   abertura no salvar (`htmlToSave` / `htmlParaGravar`), as chaves das
   classes compostas (`keepCompoundClassKeys` / `chavesCompostas`) e o
   marcador de cursor fora do que se grava e do que se abre
   (`withoutCursorMarker` e `isCursorMarker` / `htmlSemCursor` e
   `marcadorDeCursor`). Medição (sonda de edição aleatória no editor do PHP:
   texto de 1 a 3 linhas, de 2 a 8 formatações por `formatText`/`formatLine`
   em trechos e ordens aleatórios, como os cliques na barra; grava-se o que o
   formulário grava e abre-se três vezes seguidas; as mesmas 300 sementes nos
   três códigos):

   | código                       | muda na 1ª abertura | na 2ª | na 3ª | conteúdo diferente ao reabrir |
   | ---------------------------- | ------------------- | ----- | ----- | ----------------------------- |
   | antes desta versão (b68c2dd) | 65                  | 26    | 26    | 21                            |
   | só a ordem na conversão      | 45                  | 0     | 0     | 21                            |
   | depois (as três partes)      | 0                   | 0     | 0     | 0                             |

   Com 1000 sementes, depois: 0, 0, 0 e 0. Pela tela real, com cliques na
   barra (sete fluxos: os quatro do teste, o controle, cor + negrito +
   tamanho e alinhamento + recuo), no PHP, no app e no cruzado: antes, quatro
   deles gravavam a v2 na 1ª reabertura; depois, nenhum. A sonda anterior
   (400 conteúdos desenhados por `setContents`, 205 → 0) só cobria a 1ª
   causa: `setContents` nunca produz os padrões que a edição pela barra
   produz. Pela tela real, formato escolhido com o cursor parado (quatro
   casos, nos dois lados, mais a capa, Documentos e o RH): antes, todos
   gravavam o marcador e criavam a v2 na 1ª reabertura; depois, nenhum.

   **Tempo do salvar.** A forma da abertura custa uma conversão do documento
   inteiro no navegador, a cada salvar. Medido no editor da Intranet com
   parágrafos formatados (negrito, fonte e tamanho, cor e fundo, itálico,
   link; um em cada três centralizado), no mesmo contêiner de testes, antes e
   depois da "uma conta por editor" (verificação 2): no PHP, o tempo do
   submit (o que a página fica parada ao salvar); no app, do clique em
   "Salvar documento" até o pedido sair.

   | parágrafos (HTML) | PHP antes (4 cópias) | PHP depois (2 cópias) | app (1 por editor) |
   | ----------------- | -------------------- | --------------------- | ------------------ |
   | 100 (27 KB)       | 126 ms               | 67 ms                 | 69 ms              |
   | 500 (136 KB)      | 0,64 s               | 0,34 s                | 0,34 s             |
   | 2000 (547 KB)     | 2,55 s               | 1,26 s                | 1,43 s             |

   Até a verificação 2, a Intranet e Documentos do PHP faziam a conta duas
   vezes por editor no mesmo submit (o campo do `DocEditor.init` e a página
   pediam o HTML, cada um montando sua cópia do Quill); agora o `htmlToSave`
   guarda o último resultado junto com o HTML do editor de que saiu e o
   segundo pedido não refaz a conta. Um documento de 2000 parágrafos
   formatados é raro na Intranet; nos de uso comum (até umas centenas de
   parágrafos), o salvar fica abaixo de meio segundo. Regressão: os testes
   da tabela "Pela tela, dos dois lados" (falham com os arquivos anteriores:
   conferido).

---

## 7. Contratos Zod (`packages/shared/src/intranet/`)

Exportados por `@unificar/shared` (`src/index.ts`).

| Arquivo           | Conteúdo                                                                                                                                                                                                                     |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalogo.ts`     | `TAMANHOS_PAGINA`, `TamanhoPagina`, `Orientacao`, `UsoLayout`, rótulos de uso, `FONTES_PADRAO`, `TAMANHOS_FONTE_PADRAO`, `LIMITES_LAYOUT`, `IMAGENS_LAYOUT`, `VARIAVEIS_LAYOUT`                                              |
| `comum.ts`        | `DataHoraBanco`, `IdRegistro`, `ParamId`, `StatusDocumento`, `BYTES_MAX_MEDIUMTEXT`, `inteiroPhp`, `marcadoPhp`                                                                                                              |
| `mensagens.ts`    | `MENSAGENS_INTRANET`, `MENSAGENS_LAYOUTS` (textos de §2.J e os novos)                                                                                                                                                        |
| `documentos.ts`   | `FiltroDocumentos`, `ItemListaDocumentos`, `ListaDocumentosResposta`, `ExclusaoDocumentoResposta`, `ConfigEditor`, `LayoutNoEditor`, `DocumentoEmEdicao`, `DadosEditor`, `SalvarDocumentoEntrada`, `SalvarDocumentoResposta` |
| `historico.ts`    | `VersaoDocumento`, `HistoricoResposta`, `ParamVersao`, `RestauracaoResposta`                                                                                                                                                 |
| `visualizacao.ts` | `VersaoPedida`, `ModoPagina`, `ConsultaPaginaDocumento`, `VisualizacaoDocumento`, `ConsultaPdf`, `ConsultaCopiaPublica`, `CopiaPublicaResposta`                                                                              |
| `layouts.ts`      | `ItemListaLayouts`, `ListaLayoutsResposta`, `ResumoLayout`, `LayoutParaEdicao`, `SalvarLayoutCampos`, `SalvarLayoutResposta`, `ExclusaoLayoutResposta`                                                                       |

Princípios: os limites dos contratos só barram abuso; regras de negócio com
texto do PHP ficam no servidor (o erro de validação do Zod é o genérico
"Dados inválidos na requisição."). Parâmetros que o PHP lê com `(int)` não
recusam lixo: `VersaoPedida` vira 0 (versão atual), `status` desconhecido não
filtra. Os campos do multipart de layouts chegam como texto e a normalização
com a semântica do PHP é do servidor (R92) — ausente ≠ vazio.

Testes: `packages/shared/test/intranet.test.ts` (forma, padrões, leitura dos
parâmetros) e `apps/api/test/diferencial/intranet-contratos.test.ts`
(catálogos e `(int)`/`!empty()` contra o PHP).

---

## 8. Dependências do piloto

Versões exatas, publicadas há mais de duas semanas (hoje: 03/12/2026).

| Pacote               | Versão | Onde | Publicação | Para quê                                                          |
| -------------------- | ------ | ---- | ---------- | ----------------------------------------------------------------- |
| `quill`              | 2.0.3  | web  | 30/11/2024 | editor (a mesma versão que o PHP carrega do CDN)                  |
| `playwright-core`    | 1.63.0 | api  | 04/09/2026 | motor do PDF (o mesmo do e2e, Chromium 1243)                      |
| `pdf-lib`            | 1.17.1 | api  | 06/11/2021 | contagem de páginas e metadados do PDF                            |
| `parse5`             | 8.1.1  | api  | 07/11/2026 | parser HTML5 do porte do `HtmlSanitizer` (paridade com o PHP 8.4) |
| `@fastify/multipart` | 10.1.9 | api  | 16/11/2026 | formulário de layouts com imagens                                 |
| `image-size`         | 2.1.0  | api  | 06/11/2026 | dimensões das imagens antes do PDF (§5.3)                         |

Transitiva presa: `@fastify/busboy` 3.2.6 (16/11/2026), por `overrides` em
`pnpm-workspace.yaml` — a 3.2.7 saiu em 02/12/2026 e corrige uma trava de
contrapressão quando uma parte do multipart é descartada; subir a partir de
16/12/2026. As demais transitivas novas (`parchment`, `quill-delta`,
`eventemitter3`, `lodash-es`, `fast-diff`, `entities`, `pako`, `tslib`,
`@pdf-lib/*`, `lodash.clonedeep`, `lodash.isequal`) são de 2026-10-29 para
trás. O pnpm avisa que `lodash.isequal` está obsoleto (vem do `quill-delta`).

Nenhuma dependência roda script de instalação (`onlyBuiltDependencies`
continua só com o esbuild); o `playwright-core` não baixa navegador.

---

## 9. Schema Drizzle das três tabelas

Conferido contra o banco criado do `sql/` do PHP (MariaDB 10.11):

- `intra_layouts` (28 colunas), `intra_documents` (16) e
  `intra_document_versions` (13): mesmas colunas, tipos, `unsigned`, valores
  de `enum` e nulidade (teste que já existia);
- **novo na etapa de especificação** (`packages/db/test/schema-confere.test.ts`, bloco
  "tabelas do piloto"): mesmos padrões (`DEFAULT`) e `auto_increment`; mesmos
  índices — `uq_intradoc_token`, `idx_intradoc_status`, `fk_intrad_layout`,
  `fk_intrad_cover_layout`, `fk_intrad_cby`, `fk_intrad_uby`,
  `uq_intraver (document_id, version)`, `fk_intrav_usr`, `fk_intral_user` —; mesmas chaves
  estrangeiras com as regras: documento → layout e capa `SET NULL`,
  documento → usuários `SET NULL`, versão → documento `CASCADE`, versão e
  layout → usuário `SET NULL`; e **nenhuma** chave em
  `intra_document_versions.layout_id`/`cover_layout_id` (R47).
  Uma mutação proposital no schema (padrão, índice, `ON DELETE`) faz o teste
  falhar.
- `updated_at ON UPDATE CURRENT_TIMESTAMP` é do banco e não está no Drizzle
  de propósito (R33): o código novo não grava essa coluna.

Conclusão: o schema está completo para o piloto; nenhuma tabela legada muda.

---

## 10. Medição do porte

Registro de cada etapa de construção, como foi tomado na hora. Os números do
piloto inteiro (publicação, as duas revisões e o fechamento incluídos),
recontados no fim, estão em §13 ("Velocidade do porte").

| Etapa       | Entregue                                                                                                                                                                                                                   | Tamanho                                                                                                            |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Especificar | 98 requisitos, 17 divergências, superfície (21 rotas de API, 14 de tela), plano de PDF e de diferenciais, contratos, dependências, conferência do schema                                                                   | 3 479 linhas de PHP/JS/CSS/SQL lidas; ~700 linhas de contratos e testes                                            |
| API         | 21 rotas de API (12 do módulo, 7 do cadastro de layouts, 2 públicas), motor de documentos reutilizável, PDF no servidor, 3 divergências novas (D18–D20)                                                                    | 2 677 linhas de PHP portadas (lado servidor); 4 024 linhas de TS de código e 5 014 de testes (+232 no harness PHP) |
| Web         | 14 rotas de tela (lista, editor, histórico, visualizar/imprimir, cópia pública, layouts e pré-visualizações), editor Quill do npm, 30 e2e, 3 divergências novas (D21–D23)                                                  | ~1 230 linhas de PHP/JS/CSS de tela portadas; ~3 400 linhas de TSX/TS/CSS e ~1 480 de e2e                          |
| Integrar    | PHP vivo no e2e (10 testes de interoperação pela tela), paridade de impressão no Chromium (5 documentos), medição do PDF, 2 correções no motor do PDF e 1 no editor (colar e reabrir com estilo), nenhuma divergência nova | nenhuma linha de PHP nova; ~1 480 linhas de testes, ~350 do script de medição e ~110 de código                     |

Métricas a registrar por etapa: horas de trabalho, linhas de PHP portadas ×
linhas de TS escritas, requisitos cobertos por teste (diferencial,
integração, e2e) sobre o total, divergências novas descobertas na
implementação.

Etapa API, em números:

- **Proporção**: 1,5 linha de TS de código por linha de PHP portada; com os
  testes, 3,4. O peso está nos testes: cada regra do PHP tem o PHP de verdade
  como gabarito.
- **Cobertura**: 87 dos 98 requisitos têm teste no servidor (76 feitos e 11
  com os dados da tela); os 10 só de tela e o semeado da instalação ficam de
  fora. Testes do workspace: 311 passando e 1 pulado de propósito (o fim a
  fim do sanitizador no HTML malformado, que exige um PHP 8.4).
- **Divergências novas**: 3 (D18–D20), todas de integridade ou de erro
  fatal do PHP; nenhuma muda o resultado no caminho normal.
- **Tempo**: duas sessões. A primeira (interrompida pelo limite de uso)
  escreveu o motor, os diferenciais e as rotas; a segunda, cerca de uma hora
  de relógio, fechou o PDF, os fluxos contra o PHP vivo, a interoperação, o
  corpus do Quill real e esta documentação. O tempo da primeira não foi
  medido — registrar o relógio desde o início nas próximas etapas.
- **O que acelerou**: o harness PHP (cada função portada ganha o gabarito em
  minutos) e o cliente do `php -S` (um fluxo comparado nos dois lados custa
  poucas linhas). **O que custou**: o PHP local ser 8.3 (parser diferente da
  produção) e reproduzir o `renderHtml` byte a byte.

Etapa Web, em números:

- **Proporção**: as telas portadas somam ~1 230 linhas de PHP/JS/CSS
  (`documents.php`, `history.php`, `editor.php` com o script,
  `doc-editor.js`, `doc-editor.css`, a lista e o formulário de
  `admin_layouts.php` e as barras do `render.php`); em TypeScript, ~3 400
  linhas de tela (2,8 por linha portada) e ~1 480 de e2e. O papel timbrado
  não foi reescrito na tela: vem pronto do servidor num iframe.
- **Cobertura**: 64 requisitos com algo a fazer na tela, todos feitos e a
  maioria provada no e2e (§2.K); 30 testes e2e em 6 arquivos, com 6 perfis
  de permissão, contra o build de produção.
- **Defeito da etapa API achado pelo e2e**: a coluna "Documentos" da lista
  de layouts (R90) saía sempre 0 — na subconsulta correlata, o Drizzle
  escrevia a coluna de fora sem o nome da tabela (`d.layout_id = id`, isto é,
  o id do próprio documento). Corrigido em `rotas/layouts.ts`, com teste novo
  em `intranet-rotas` que falha sem a correção.
- **Divergências novas**: 3 (D21–D23). Duas são defeitos do PHP achados ao
  comparar as telas lado a lado (a barra do editor escondendo a primeira
  linha; a fonte de nome composto perdida ao reabrir — que, no PHP, criava
  versão nova sem ninguém mudar nada). Achado de compatibilidade sem
  divergência: com a CSP do app, o Quill perdia as cores ao abrir um
  documento (o atributo `style` não vale no documento do `DOMParser`); o
  complemento da conversão as lê por CSSOM.
- **Tempo**: uma sessão, cerca de 55 minutos de relógio (13h02–13h56),
  incluindo as capturas do PHP para comparação, as quatro verificações
  completas e a documentação.
- **O que acelerou**: a API pronta com contratos Zod (a tela importa os
  tipos e os textos do PHP de `@unificar/shared`), as capturas lado a lado
  com o PHP no mesmo banco (os CDNs do PHP servidos do `node_modules` pelo
  próprio Playwright) e o HTML do PHP como gabarito de classes. **O que
  custou**: os detalhes do Quill sob CSP (a folha construída para as fontes,
  as cores e as classes compostas na reabertura) e esperar a remontagem do
  formulário nos e2e.

---

Etapa Integrar, em números:

- **O que se conferiu**: as duas telas no mesmo banco, nos dois sentidos
  (criar, abrir, editar, versionar, restaurar, publicar, despublicar,
  excluir, cadastro de layouts), o papel, a impressão e o PDF do servidor
  contra o PHP vivo; 51 requisitos reconferidos (§2.K).
- **Diferenças achadas entre o PHP e o app novo**: uma, no editor, corrigida
  — o colar do Word, do Google Docs e de páginas (e a reabertura de
  conteúdo com estilo) perdia a formatação só no app novo, por causa da CSP
  (§6.8, achado 0). No resto, nenhuma: o mesmo HTML gravado pelos dois
  Quill, a mesma linha de layout depois de um salvamento cruzado, o mesmo
  papel, 0 pixel diferente na tela e na impressão. Outros achados: a D22
  confirmada na prática (defeito do PHP), dois defeitos comuns aos dois
  lados (o cabeçalho da capa sobre o conteúdo; cor e fundo invertidos a cada
  abertura, §11) e dois ganhos no PDF do servidor (§12).
- **Tempo**: duas sessões. A primeira, cerca de 50 minutos de relógio
  (13h57–14h47): a rodada limpa (instalação, typecheck, lint, test, e2e:
  ~3 minutos de máquina), os testes de interoperação e de impressão, a
  medição e a documentação, mas terminou sem o relatório. A segunda (a
  retomada, 14h48–15h11): a rodada limpa de novo, a comparação do colar nos
  dois editores — onde apareceu a única diferença de paridade —, a
  correção com o e2e de regressão, a medição repetida e a documentação.
- **O que a retomada ensinou**: comparar as telas com o mesmo **gesto** do
  usuário (digitar, colar, reabrir), e não só com o mesmo dado, é o que
  pega a diferença que a CSP introduz no navegador; o colar não estava na
  lista de fluxos de nenhuma etapa e é o caminho mais comum para criar um
  documento.
- **O que acelerou**: o cliente do `php -S` e o harness das etapas
  anteriores; servir o CDN do PHP pelo próprio Playwright; o papel do app
  novo carregado com a resposta de verdade da API (CSP incluída) num
  navegador comum, em vez de reproduzir a moldura. **O que custou**: nada de
  paridade — o trabalho foi montar documentos que exercitassem cada ramo do
  papel e conferir as capturas a olho antes de confiar nos 0 pixels.

## 11. Pendências e riscos

1. ~~**Correções no PHP** para fechar os dois lados de D3, D4, D8 e D9~~ —
   **feito em 07/12/2026**: `custom_css` e `extra_css` filtrados no
   `renderHtml` e o `custom_css` também na gravação (`CssSanitizer::
cleanLayout`, D3); nomes de fonte escapados na saída (`DocLayout::
cssString`) e `fonts[]`/`default_font` filtrados na gravação
   (`cleanFontName`, D4); criar, salvar e restaurar numa transação com a
   linha do documento travada (D8); restauração com layout ou capa excluídos
   caindo no padrão (D9); de quebra, o `TypeError` do escape de surrogate no
   `CssSanitizer::clean` (D18). O diferencial compara agora o filtro do
   layout e os nomes de fonte com o PHP caso a caso, e os fluxos cobrem a
   restauração com layout excluído e a gravação de CSS e fontes maliciosos.
   No mesmo dia, o porte corrigiu dois defeitos do `sanitizarCssDoLayout`
   que o diferencial exato achou: a busca de `url(` com `toLowerCase()` (que
   muda o comprimento de "İ" e deixava passar `url('//terceiro/x?)')` com
   dois "İ" antes) e o `\s` do JavaScript (U+00A0 contava como espaço).
   Em 08/12/2026, depois da verificação independente, os dois lados passaram
   a barrar também `image-set()`/`-webkit-image-set()` (e `src()`/`image()`),
   que buscam um endereço em string, e o tab ou a quebra de linha (literal
   ou `\9`, `\a`, `\d`) no meio do `url()`, que o navegador apaga
   (`url('/\9/host/x')` é `//host/x`): a cópia pública do PHP, sem CSP,
   buscava esses endereços de terceiros no Chromium; o app novo tinha a
   mesma saída, mas a CSP do papel barrava a busca. Para as linhas já
   gravadas em produção: `sql/consultas/layouts-producao.sql`
   (somente leitura), `scripts/layouts-css-filtrado.php` (lista exata dos
   layouts cujo CSS o filtro muda, inclusive o legítimo que vira `none`) e
   `docs/correcoes-layouts-producao.md` — inclusive os
   documentos que o erro antigo do D9 já deixou travados (versão órfã acima
   da atual): a correção impede casos novos, mas não destrava esses, nem no
   PHP nem aqui (os dois calculam a próxima versão como a atual + 1); o
   bloco 3 da consulta os lista e o modelo comentado do fim do arquivo
   destrava um por vez. Em 08/12/2026 o PHP fechou também o D5 (cabeçalho,
   rodapé e modelo de capa do layout sanitizados também na saída do
   `renderHtml`, com o mesmo papel do app novo, conferido em
   `test/diferencial/documentos-papel.test.ts`) e o `doc-editor.js`, que
   montava o CSS das fontes do editor com o nome cru (agora com a regra do
   `cleanFontName`, para as linhas antigas ainda não regravadas).
   Também em 08/12/2026 (rodada de integração), o filtro do CSS livre da
   Aparência (`CssSanitizer::clean` e o porte `sanitizarCss`) passou a usar
   as mesmas voltas do filtro do layout: antes ele deixava passar
   `@\import "https://…"`, `u\rl(https://…)`, `image-set("https://…")`,
   `url('//host/x?)')` e `url(` sem fechamento — lacuna anterior às
   correções, num CSS servido em todas as páginas, inclusive a de login. A
   única diferença que sobra entre os dois filtros é o fim (o da Aparência
   esvazia o texto com `<` ou `>`; o do layout escapa `<` e mantém `>`),
   conferida em `test/diferencial/documentos-css.test.ts`.
2. **PHP 8.4 no ambiente de desenvolvimento e na CI** para o diferencial
   exato do sanitizador no HTML malformado (§6.1). ~~Gerar o gabarito num PHP
   8.4~~ — **feito em 10/12/2026**: `test/diferencial/gabaritos/sanitizador.php84.json`
   foi gerado com o PHP 8.4.28 e, com ele, o PHP 8.3 local confere o porte
   no HTML malformado. Continua pendente ter um PHP 8.4 na CI, para o fim a
   fim exato rodar sempre (hoje ele roda só quando alguém aponta o
   `PHP_BIN` para um 8.4) e para gerar o gabarito de novo quando o
   sanitizador mudar.
3. ~~Serialização de `<`/`>` em atributos~~ — **conferido no PHP 8.4.28**:
   o serializador do PHP deixa os dois crus, como o porte (§6.7).
4. ~~Implantação do Chromium no VPS~~ — **feito na etapa Publicar**
   (`deploy/vps`, README seção 20): o headless shell da revisão 1243
   conferido por sha256, o perfil AppArmor `unificar-chromium`, as fontes de
   §5.5 e a unit com `MemoryMax`/`TasksMax`/`PrivateTmp` e
   `RestrictNamespaces=user pid net`. No ensaio local, com o Node como
   usuário comum e o sandbox LIGADO, o processo de renderização do PDF ficou
   em user/pid/net próprios com seccomp. Na CI, os testes do PDF continuam
   precisando do Chromium do Playwright e do `pdftotext` (`poppler-utils`).
5. ~~Escrita do Node em `uploads/layouts/` do PHP~~ — **feito**: a pasta é
   `unificar:unificar-webapp 0775` com o app ligado (`permissoes.sh`), a única
   em que a unit deixa o Node gravar; o resto de `uploads/` e o `storage/`
   continuam fora do alcance dele (conferido no ensaio).
6. `@fastify/busboy` 3.2.7 a partir de 16/12/2026 (§8).
7. Ponte de sessão com o PHP (arquitetura §8): até lá, quem clica no link de
   "Layouts de documentos" a partir de Documentos (PHP) cai no cadastro do
   PHP, e vice-versa — os dois gravam a mesma tabela com as mesmas regras
   (conferido pelos testes de fluxo).
   **Migração total (12/12/2026):** a ponte não será feita; os dois lados não
   atendem juntos em produção ([`migracao-total.md`](migracao-total.md), §6).
   Na etapa 0 (12/12/2026) saíram do código as menções à ponte, e o menu do
   app deixou de levar ao PHP.
8. Fontes substitutas no servidor (§5.5): o PDF do servidor pode paginar
   diferente da impressão do navegador quando o layout usa fontes sem
   equivalente métrico. O teste de paginação usa as fontes da máquina nos
   dois caminhos.
9. ~~**Correções no PHP achadas na etapa Web**~~ — **feito em 08/12/2026**:
   a barra do editor sobre a primeira linha (D21, `top: 0` no
   `doc-editor.css`) e a fonte de nome composto perdida ao reabrir (D22, o
   complemento das classes `ql-font-*`/`ql-size-*` no `doc-editor.js`, na
   configuração do Quill). Regressão: o teste "D22 e D21 corrigidos nos dois"
   de `apps/web/e2e/interoperacao-php.spec.ts` (falha com os arquivos
   antigos: conferido).
10. Menu da Administração no app novo sem a seção "Configuração dos
    módulos" (`AdminPanel::modulesFor`): o `/me` não traz esses dados. Entra
    quando a Administração migrar (ou com um campo no `/me`).
11. Tamanho do pacote do shell: o catálogo de permissões gerado entra no
    bundle principal por causa de `podeLayouts` (~25 kB); o Vite avisa que o
    chunk passa de 500 kB. Dividir (vendor/rotas) quando o segundo módulo
    migrar.
12. ~~Revisão do piloto~~ — **feita em duas rodadas** (07 a 09/12/2026):
    quatro revisores por rodada (segurança, fidelidade ao PHP, telas, PDF e
    implantação), cada achado reproduzido por uma verificação independente
    antes de ser corrigido com teste de regressão — 31 confirmados e 4
    refutados na 1ª, 21 confirmados e 1 refutado na 2ª (os parágrafos
    "Resolvido na correção..." abaixo). O papel no `<iframe>` (sem `sandbox`,
    porque depende do `print()` e do script do papel) foi atacado nas duas:
    nenhum caminho de execução de script passou pelo sanitizador nem pela CSP
    com nonce do papel. A ponte de sessão continua no item 7.
13. ~~Cabeçalho da capa sobre o conteúdo (R68)~~ — **corrigido nos dois lados
    em 09/12/2026**: o conteúdo da capa começa depois da margem + altura do
    cabeçalho + 4 mm (a conta das folhas do corpo) e termina antes do rodapé
    (`DocLayout.php`, `renderizar.ts` `cssDaCapa`). Reproduzido antes no
    Chromium, nos dois lados, com o layout semeado como capa: título da capa
    em 25–37,7 mm, embaixo do cabeçalho (25–38 mm); depois, cabeçalho em 25–43
    mm (os 18 mm do layout) e título em 47–59,7 mm. Regressão: o diferencial do
    `renderHtml` (16 capas), o teste de caixas no Chromium (tela, impressão e
    PDF) e a paridade de impressão (§6.8) com o layout semeado como capa.
    Documentos gravados não mudam; a impressão de quem usa capa com cabeçalho
    ou rodapé muda (notas da versão). **Layout de capa degenerado** (margens +
    cabeçalho e rodapé com altura fixa deixando menos de 40 mm na folha da
    capa — cabe nos limites do formulário em A4 paisagem, A5 e Carta/Ofício
    paisagem): o conteúdo entre os dois ficava com altura 0 e o título da capa
    sumia; a capa desse layout fica como antes (texto por baixo do cabeçalho).
    Reproduzido no Chromium, nos dois lados, com A4 paisagem, margens 40/40,
    cabeçalho de 70 mm e rodapé de 60 mm: antes do ajuste, caixa do conteúdo
    de altura 0 em 114 mm, nenhum "CAPATITULO" no PDF e o rodapé em 118–178 mm
    (a margem inferior começa em 170 mm); depois, título em 40–52,7 mm (no
    PDF, 42–51 mm) e rodapé em 157,5–170 mm. Regressão: o diferencial do
    `renderHtml` (6 layouts de capa no limite, com e sem modelo) e o teste de
    caixas no Chromium (A4 paisagem e A5, tela, impressão e PDF). Resta:
    cabeçalho EM FLUXO (altura 0) maior que a folha empurra o conteúdo da capa
    para fora dela (a capa fica sem texto) — a altura em fluxo só se sabe no
    navegador; o remédio é dar altura ao cabeçalho no cadastro.
14. **Medições no VPS** (§12): os números foram tomados num contêiner de 4
    vCPU, como root e com `PDF_SEM_SANDBOX=1`; refazer no VPS, com o sandbox
    do Chromium ligado (perfil AppArmor) e as fontes de §5.5, com
    `apps/api/scripts/medir-pdf.mjs` — e conferir lá o que o ensaio não
    imita sem systemd (`MemoryMax`, `IPAddressDeny`, `RestrictNamespaces`
    aplicados de verdade).
15. O e2e agora sobe o PHP (`php -S`) ao lado da API: a CI do e2e precisa do
    PHP 8.3+ com `pdo_mysql`, como os testes diferenciais.
16. ~~**Abrir e salvar sem mexer criava versão por causa da ordem das classes
    e do `style` (R31)**~~ — **feito em 09/12/2026**, nos dois editores
    juntos e com a mesma lógica (§2.C, R31; §6.8, achado 4), inclusive o
    marcador de cursor do Quill (formato escolhido sem seleção e salvar em
    seguida), que também existia na produção. O e2e de interoperação exige
    "sem versão" dos dois lados, inclusive com cliques de verdade na barra.
    Fica de fora: (a) conteúdo gravado **antes** desta versão com o `style`
    antes do `class` (pela barra, cor antes da fonte ou do tamanho num pedaço
    do trecho), com a ordem imposta pelo vizinho ou com o marcador de cursor
    é convertido uma vez para a forma da abertura: a 1ª vez que alguém o abre
    e salva sem mexer, grava uma versão (depois, não); (b) o comportamento foi
    medido só no Chromium (o motor do Chrome e do Edge), o único navegador do
    ambiente de testes. Num navegador que escreva o atributo `style` na hora
    (o Firefox, provavelmente; não conferido), a forma da abertura pode ser
    outra: o salvar grava a forma da abertura do navegador de quem salvou,
    então o documento fica estável no mesmo navegador, mas abrir no Chrome o
    que foi salvo no Firefox (ou o contrário) pode gravar uma versão uma vez.
    Conferir no Firefox quando houver um no ambiente de testes.
17. **O editor sob a CSP do app** vale para os próximos módulos que usam o
    Quill (Documentos, RH, Planejamento): todo formato que o Quill lê de
    `node.style` precisa passar pelo complemento da conversão
    (`complementarFormatos`); o e2e de colar contra o PHP vivo é o que
    pega uma regressão (por exemplo, numa troca de versão do Quill, que
    pode mudar o `matchStyles` copiado). A ordem do HTML de origem
    (`ordemDoHtml`, R31) roda dentro do `complementarFormatos`: quem usar o
    complemento já a recebe. Quem montar outro editor com o Quill deve também
    gravar pelo `htmlParaGravar` (a forma da abertura, já sem o marcador de
    cursor) e chamar o `prepararQuill` (as chaves das classes compostas); o
    marcador de cursor já gravado sai no próprio `complementarFormatos`. Se a
    tela pedir o HTML a gravar mais de uma vez no mesmo salvar, guarde o
    resultado (como o `htmlToSave` do PHP faz): cada pedido é uma conversão
    do documento inteiro. Numa troca de versão do Quill, conferir se o
    `applyFormat` continua pondo o formato novo à frente, se o
    `ClassAttributor.keys` continua cortando pelo último hífen, se o `Cursor`
    continua sendo um `<span class="ql-cursor">` com U+FEFF e se a forma da
    abertura continua um ponto fixo: a sonda de edição aleatória de §6.8,
    achado 4, e os e2e "R31: formatado pela barra em ordens comuns" e
    "formato escolhido com o cursor parado" são o jeito rápido.

18. ~~Correções no PHP que acompanham D24 e D25~~ — **feitas em 09/12/2026**
    (`DocLayout::fill`, `HtmlSanitizer::recheck`/`placeholderInTag`/`style`).
    Reproduzido antes no Chromium sobre o PHP 8.4, na cópia pública sem login:
    `href="javascript:alert(document.domain)//"` no cabeçalho e o `alert` ao
    clicar; `style` com `url()` e `image-set()` buscando a imagem de
    terceiros. Depois: `<a>` sem `href`, `<span>` sem `style`, nenhum pedido a
    terceiros. O diferencial do sanitizador e do papel passou a ter esses
    valores, com a mesma saída nos dois lados. O papel do PHP continua sem CSP
    (não pedido; o papel tem script em linha e a barra usa `onclick`).
19. ~~Defeitos de impressão herdados do PHP~~ — **corrigidos nos dois lados em
    09/12/2026**: (a) `overflow-wrap: anywhere` no conteúdo, no cabeçalho e no
    rodapé (tela, impressão e PDF); (b) faixa acima de ¼ da página no
    `padding` clonado da célula do corpo, na impressão (§2.F, R63). Antes, com
    margem 40 + cabeçalho 40 mm, a 1ª linha do corpo da 2ª e da 3ª folhas saía
    a 0,7 mm do alto da folha (por cima do cabeçalho, 40–80 mm); depois, a
    84,5 mm. Link de 200 caracteres: moldura de 694 mm numa folha de 210 mm e
    nenhuma letra do token na folha; depois, moldura de 210 mm e o token
    inteiro, quebrado. Regressão: os testes de caixas no Chromium (§6.8) e o
    diferencial (8 layouts de faixa). Firefox não foi conferido (o hospital
    usa Chrome/Edge).
20. ~~**Barra do editor no PHP** (web-09)~~ — **feito em 09/12/2026**: o
    `doc-editor.js` monta a barra com os mesmos nomes acessíveis do app novo
    (`aria-label` nos botões e nos seletores: "Fonte do trecho", "Tamanho do
    trecho", "Nível de título"...) e, depois do `new Quill()`, passa o nome
    de cada seletor para o rótulo que o Quill cria e dá nome a cada item
    (`nameControls`, o mesmo `nomearControles` do app novo); a caixa de link
    ganha o nome "Endereço do link" e o exemplo `https://exemplo.org.br`. O
    rótulo de cada seletor continua o botão que o Quill monta (`role="button"`
    com `aria-expanded` e `aria-controls`), sem `aria-haspopup`: as opções
    são botões (`ui/picker.js`), não uma lista nem um menu, e o
    `aria-haspopup="listbox"` que os dois lados punham anunciava uma lista
    que não existe (verificação de 09/12/2026). As cores e os fundos têm nome
    em português (a paleta padrão do Quill: "Preto", "Vermelho", "Laranja
    claro", "Azul muito escuro"...; o item sem valor é "Padrão (preto)" na cor
    do texto e "Padrão (sem fundo)" no fundo), e não o código (`#e60000`). O
    `doc-editor.css` traz os níveis de título em português ("Título 1…4"), a
    caixa de link em português e o foco visível nos controles da barra.
    Vale para todo editor do PHP (Intranet, Documentos e Comunicados do RH) e
    para o app novo. Regressão: o teste "web-09 no PHP" de
    `apps/web/e2e/interoperacao-php.spec.ts`, que compara as duas barras e
    falha com os arquivos antigos. Na rodada de navegação com os usuários de
    teste (09/12/2026), as listas de fonte e de tamanho das duas barras
    ganharam a opção **Padrão** no começo (a fonte e o tamanho do documento,
    marcada onde o trecho não tem formato próprio; antes o tamanho mostrava
    "8pt" com o texto em 11pt), com o mesmo HTML gravado nos dois
    (`apps/web/e2e/barra-do-editor.spec.ts`).
21. **Nginx**: um `limit_req` próprio para `/app/api/publico/intranet/
documento/pagina` (seg-03) precisa de uma zona no contexto `http` (um
    arquivo novo em `conf.d`); hoje o teto é o do Node
    (`RATE_LIMIT_PAPEL_PUBLICO_PER_MIN`, no Redis, com o IP real), com o
    cache e as vagas. A conferência do PDF (`/app/api/healthz/pdf`) e os
    `.map` já são negados no `unificar-app.conf`.
22. **Sanitização fora do laço de eventos**: a primeira leitura de cada
    versão grande ainda sanitiza no laço — medido na 2ª verificação
    (pdf2-03): **1,7 a 4 s** por versão de ~15 MB, e não ~1 s; com as duas
    rotas juntas, a parada chegou a 7 s. E "as seguintes vêm do cache" vale
    só enquanto a versão cabe nele: o LRU de 64 MB não guarda três versões de
    ~30 MB, e alternar versões sanitiza de novo a cada pedido. Corrigido na
    2ª correção: o PDF de documento grande mede o texto cru antes de
    sanitizar e recusa o 422 sem pagar a sanitização; e a montagem da árvore
    para no teto de nós (seg-08, D27), o que limita a ~0,5 s o pior caso de
    marcação densa. Fica pendente o remédio de fundo — um `worker_thread` (ou
    o worker da F1) para a primeira sanitização de versão grande do papel,
    da cópia pública e do editor.
23. **Teto por IP e NAT**: o teto por pessoa vira teto por IP na cópia
    pública; atrás do NAT do hospital, muitas pessoas abrindo ao mesmo tempo
    um documento grande público podem receber 503 com Retry-After (o cache
    torna cada pedido curto). Medir no VPS e ajustar
    `PAPEL_PESADOS_POR_PESSOA`/`PAPEL_PESADOS_SIMULTANEOS` se preciso.

24. **Chromium num cgroup próprio** (seg-02, pdf-01): hoje o Node e o
    Chromium dividem o `MemoryMax` da unit; o `OOMScoreAdjust=100` do Node
    (os renderizadores ficam em 300 ou mais) faz o OOM escolher o
    renderizador, e o `OOMPolicy=continue` impede que essa morte pare a
    unit. Um `MemoryMax` só do Chromium (um `Delegate=yes` e um sub-cgroup
    criado pela API, ou uma unit à parte) isolaria de vez os PDFs alheios.
    Também não feito: cache do PDF por documento + versão + layout (seg-04).
    A frase antiga "o teto por pessoa já impede o monopólio da fila" valia
    só para os lugares da fila, não para as vagas: com `PDF_POR_PESSOA` = 2 =
    `PDF_CONCORRENCIA`, uma pessoa ocupava as duas vagas (seg-09, pdf2-02).
    Desde a 2ª correção, gerando ao mesmo tempo, cada pessoa tem no máximo
    min(`PDF_POR_PESSOA`, `PDF_CONCORRENCIA` − 1) vagas, e a fila passa à
    frente quem ainda pode gerar; o documento lento (altura ou sombra
    absurdas) também deixou de segurar a vaga (seg-10). O cgroup próprio
    continua pendente: com dois PDFs de ~500 MB (o teto de elementos,
    pdf2-01) e o Node, a unit fica perto do `MemoryMax`.
25. **Credenciais de contas comuns ao alcance do SQL do Node** (pdf2-04,
    resto): desde a 2ª correção o Node grava senha, e-mail e vínculo pelo
    Moodle só pela visão `unificar_webapp_contas`, que não enxerga
    administradores — quem tivesse SQL no Node não vira administrador do
    PHP. Mas o Node ainda lê o hash e o segredo do 2FA de qualquer conta
    (o login e o 2FA são verificados nele) e grava a senha de contas
    comuns: o mesmo ataque daria o acesso de uma pessoa comum no PHP (os
    módulos dela). Fechar isso pede tirar a verificação de senha e de 2FA do
    alcance do SQL do Node (um verificador próprio, ou procedimentos SQL
    SECURITY DEFINER com prova assinada por uma chave que o banco do Node
    não lê), o que muda o desenho do login — fica para a F1, com a ponte de
    sessão (arquitetura §8). Também por causa da visão: em produção, a senha
    de um administrador é trocada no PHP (D28).
    **Migração total (12/12/2026):** sem PHP depois da virada, a decisão sobre
    a visão de contas e o verificador separado deixa de esperar a ponte e vai
    para a preparação da virada, com o dono
    ([`migracao-total.md`](migracao-total.md), §10, item 7).

26. ~~HTMLs do layout sanitizados a cada papel, sem cache~~ — **corrigido em
    09/12/2026**: o cabeçalho, o rodapé e o modelo de capa passam pelo mesmo
    cache de sanitizados do conteúdo (`layoutComPartesSanitizadas`, chave
    `layout:<id>:g<geração>:<updated_at>:<campo>:<SHA-256 do texto cru>`),
    invalidado quando o app novo grava ou exclui o layout (troca da geração)
    e quando o PHP grava (o `updated_at` muda, e o resumo pega a gravação
    pelo PHP no MESMO segundo com a parte do mesmo tamanho, que com o tamanho
    na chave deixava o cabeçalho anterior no papel até a chave sair do cache;
    o resumo de 15 MB custa ~35 ms por papel); o papel recebe as partes prontas
    (`partesSanitizadas`) e não sanitiza de novo. Medindo com um cabeçalho de
    14,7 MB, apareceu um segundo custo do mesmo tamanho: a substituição das
    variáveis (`strtrPhp`) copiava o texto caractere a caractere (~1,4 s por
    papel); passou a copiar os trechos sem variável inteiros. Antes: ~3,3 s
    por papel, todos os pedidos; depois: ~2 s no primeiro e ~0,2 s nos
    seguintes. Regressão: `apps/api/test/integracao/intranet-carga.test.ts`
    (a 2ª renderização, a cópia pública e o PDF não sanitizam o layout; a
    gravação pelo app novo e pelo PHP invalida) e
    `packages/documentos/test/tempo.test.ts` (variáveis num cabeçalho de 15 MB
    em menos de 250 ms; o mesmo resultado do algoritmo anterior em 20 mil
    textos); a gravação pelo PHP no mesmo segundo, em
    `apps/api/test/unidade/carga.test.ts` e no `intranet-carga.test.ts`.
    Resta: variável DENTRO de atributo num cabeçalho enorme reconfere o trecho
    a cada uso do cabeçalho (`refiltrarAtributos`): com 15 MB, ~0,6 s por uso
    (medido: 0,57–0,63 s) e ~1,1 s por papel quando o mesmo layout é capa e
    corpo (o cabeçalho entra nas duas) — caso raro, sem cache. Desde a
    [§21.6 de porte-documentos.md](porte-documentos.md#216-medida-em-bytes-e-sondas-ao-vivo),
    esse custo entra na medida do papel e tem teto próprio
    (`REFILTRAGEM_MAX`): acima dele, o papel é recusado como grande (422).
    E desde as sondas ao vivo da mesma seção: a refiltragem fica guardada
    pelo resumo do texto já trocado (`RefiltragensGuardadas`: a 2ª abertura
    do mesmo papel não refaz), o papel nem lê o texto cru da parte quando ela
    já está no cache (a chave leva o `SHA2(coluna, 256)` calculado pelo banco,
    `layoutComPartesDoBanco`, depois do teto por pessoa e da vaga), e o cache
    conta o que o V8 ocupa (1 byte por caractere até U+00FF): um cabeçalho de
    10 MB e dois de 12 MB de imagem embutida cabem juntos nos 64 MB.
27. **Espaços que o Quill não devolve ao reabrir (nos dois editores)**: o
    espaço no fim de uma linha ("abc " e Enter), o espaço no começo dela e
    dois espaços seguidos são gravados como digitados, mas a conversão do
    Quill ao abrir (`matchText` em `quill/modules/clipboard.js`, feita para o
    colar) tira o do fim e o do começo e junta os dois. Abrir e salvar sem
    mexer um documento assim grava **uma** versão (uma vez só; depois fica
    estável) e os dois espaços seguidos viram um. É o mesmo nos dois lados,
    não é o R31 e não foi mexido nesta versão (a forma da abertura no salvar
    não se aplica aqui de propósito: ela tiraria o espaço já ao salvar);
    corrigir exige separar a abertura do colar na conversão, com o
    diferencial do colar acompanhando.

Resolvido na correção da 1ª verificação (09/12/2026; regressões em
`packages/documentos/test/tempo.test.ts` e `motor.test.ts`,
`apps/api/test/unidade/{imagens-pdf,carga,motor-pdf,implantacao}.test.ts`,
`apps/api/test/integracao/{intranet-carga,intranet-rotas,intranet-pdf,teto-de-requisicoes,usuario-do-banco}.test.ts`,
`apps/api/test/diferencial/{intranet-fluxos,intranet-interoperacao,intranet-contratos}.test.ts`
e `apps/web/e2e/sessao-e-telas.spec.ts`): tempo linear no sanitizador e no
`trimPhp` (seg-01); imagens `data:` medidas como o navegador as lê e
`image-set()` fora do `style` (seg-02, D25); cache de sanitizados, vagas e
tetos por pessoa (seg-03, seg-04, pdf-03); variáveis num atributo
reconferidas (seg-06, D24); `X-Robots-Tag` no shell, no manifesto e no JSON
público e `<meta name="robots">` (seg-07); `tamanhoPagina` por
`Object.hasOwn` (fid-01); testes dos ramos sem teste do documento, do papel,
da lista e dos layouts (fid-02, fid-03); fonte/tamanho longos recusados
(fid-04, D10); o layout "0" sem selo nem "capa: 0" (fid-05); o `v` lido como
o `(int)` do PHP (fid-06); a sessão que acaba fora da aba, a falha passageira
do `/me`, o Sair com texto não salvo, a volta ao endereço pedido, o CSRF velho,
o 401 nas telas, os menus, o service worker, a caixa de link, os nomes da
barra e a linha atual do histórico (web-01..web-14); recusa barata do PDF
enorme, `OOMScoreAdjust`/`OOMPolicy` da unit (pdf-01); navegador travado
aposentado e morto (pdf-02); PDF do servidor sem corte à direita (pdf-04, só
no PDF); aviso de faixa acima de ¼ da página (pdf-05, D26); privilégios por
coluna em `users` (pdf-06); conferência do gerador de PDF no publicar e no
smoke (pdf-07); mapas de código "hidden" e não servidos (pdf-08).

Resolvido na correção da 2ª verificação (09/12/2026; regressões em
`packages/documentos/test/{limites,pdf}.test.ts`,
`packages/shared/test/intranet.test.ts`,
`apps/api/test/unidade/{sanitizador-heap,imagens-pdf,motor-pdf,arquivos-layout,implantacao}.test.ts`,
`apps/api/test/integracao/{intranet-rotas,intranet-carga,contextos,usuario-do-banco,fontes-do-vps}.test.ts`,
`apps/api/test/diferencial/intranet-fluxos.test.ts` e
`apps/web/e2e/{revisao-2,intranet-permissoes}.spec.ts`): teto de nós na
montagem da árvore e recusa 422 (seg-08, D27), vaga também para as gravações
grandes, antes de ler o corpo (seg-08), caminhada e serialização sem
recursão (seg-13), unit sem teto de partidas (seg-08); PDF: altura medida
antes de imprimir e `pageRanges`, estilos caros e medidas absurdas fora do
papel do PDF (seg-10, pdf2-02), SVG embutido com o que ele embute (seg-11),
vagas por pessoa (seg-09, pdf2-02), teto de elementos (pdf2-01), recusa do
texto cru antes de sanitizar (pdf2-03), vaga própria da conferência de saúde
e "ocupado" como "tentar de novo" no publicar e no smoke (pdf2-05), fontes de
emoji e CJK no VPS (pdf2-06); `.map` pelo caminho resolvido e no Nginx com ou
sem barra (seg-12); arquivo inexistente sob `/app/assets` → 404 e página de
erro em português (web-20); módulo desativado antes da sessão e da permissão
(fid-07); HTMLs do layout até a coluna, com mensagem e sem campo cortado
(fid-08); D10 para conteúdo e capa só ASCII e título acima de 4 096
(fid-09); PNG e JPEG como a libmagic (fid-10); outra pessoa no mesmo
navegador (web-15), impressão da moldura (web-16), troca de senha marcada
durante a edição (web-17), título por tela e foco (web-18); credenciais de
administrador fora do alcance do Node (pdf2-04, com o resto no item 25).

Resolvido no fechamento (09/12/2026; regressões em
`apps/api/test/integracao/{consultas-leves,intranet-rotas}.test.ts` e
`apps/web/e2e/fechamento.spec.ts`): a crítica de completude comparou cada
tela, botão, campo, mensagem, permissão e caso de erro do PHP atual com o
código novo e os testes. Achados: (1) a lista de documentos, o histórico, os
layouts do editor e a lista de layouts da Administração traziam o conteúdo e
a capa (ou os HTMLs e o CSS do layout, até 16 MB cada) de cada linha, como o
`SELECT d.*`/`v.*`/`l.*` do PHP — lá, o excesso derruba só aquele pedido; no
Node, um histórico com muitas versões grandes ou uma lista de documentos
grandes esgotava o heap e derrubava a API inteira. As consultas passaram a
trazer só as colunas que a tela mostra (`modulos/intranet/consultas.ts`,
`layoutsAtivosDoEditor`, `listaDeLayouts`), com o mesmo filtro, a mesma ordem
e o mesmo limite, e um teste com o heap curto e um controle que estoura;
(2) o limite de 300 da lista (R12) não tinha teste; (3) dois caminhos do PHP
sem teste nem registro — o documento excluído durante a edição (agora em
D11) e o formulário de um layout inexistente (agora em D19); (4) documentação
desatualizada: as linhas de D27–D29 sem a coluna "Motivo", a introdução
("falta a revisão"), as referências `arquivo:linha` anteriores às correções
do legado (nota em "Convenções"), o README e a arquitetura.

Resolvido na versão para testes (09/12/2026; regressões em
`apps/api/test/diferencial/{documentos-papel,documentos-papel-chromium,documentos-sanitizador,intranet-impressao,intranet-fluxos}.test.ts`,
`apps/api/test/integracao/{intranet-carga,intranet-rotas}.test.ts`,
`packages/documentos/test/tempo.test.ts`,
`apps/web/e2e/interoperacao-php.spec.ts` e
`apps/web/e2e/barra-do-editor.spec.ts`): capa entre o cabeçalho e o rodapé
(R68, item 13), abrir e salvar sem mexer sem versão, inclusive o marcador de
cursor (R31, item 16), variáveis do layout em atributo e `image-set()` no PHP
(D24, D25, item 18), link longo e faixa acima de ¼ da página na impressão
(pdf-04, pdf-05, item 19), a barra do editor do PHP com os nomes do app novo
e a opção **Padrão** (web-09, item 20) e as partes do layout no cache de
sanitizados (item 26) — nos dois lados, com a mesma saída (diferencial,
paridade de impressão e e2e de interoperação). Nos ajustes depois das
verificações: capa de layout degenerado como antes (item 13), resumo do texto
na chave do cache das partes do layout (item 26), a consulta de produção
listando também os layouts no bloco 4, os dois testes de "a mesma pessoa,
dois documentos grandes ao mesmo tempo" (leitura e gravação) sem depender do
tempo da máquina, o marcador de cursor fora do que se grava e uma conta por
editor ao salvar (item 16). O que muda para quem usa está em
`docs/notas-da-versao.md`; o ambiente e o roteiro dos testadores, em
`docs/ambiente-de-testes.md` e `docs/roteiro-de-testes/`.

Resolvido na etapa API: a checagem de `modules.active` nas rotas de módulo
(R5) entrou no registro de módulos da fundação e vale para todo módulo
migrado (arquitetura §7). Resolvido na etapa Web: as telas (§3.5), todos os
requisitos marcados "dados" e "tela" em §2.K e o e2e de §6.6.

---

## 12. Medições

PDF gerado no servidor (§5), medido na etapa Integrar com
`apps/api/scripts/medir-pdf.mjs` contra o build de produção da API (`node
apps/api/dist/index.js`), com os limites padrão (`PDF_CONCORRENCIA` 2,
`PDF_FILA_MAX` 8, `PDF_ESPERA_MAX_MS` 10 s). O script entra com uma conta,
cria os documentos de medição no layout padrão (o semeado: A4, cabeçalho e
rodapé fixos), acerta o número de parágrafos até o PDF ter exatamente 1, 10
e 50 páginas (com uma lista e uma tabela a cada 20 parágrafos), mede e apaga
os documentos. Memória lida de `/proc`: RSS do processo da API e PSS somado
da API com os processos do Chromium (o PSS conta uma vez a memória que os
processos do Chromium dividem; somar RSS a contaria em cada um).

Máquina: contêiner com 4 vCPU (Xeon 2,3 GHz) e 16 GB, Chromium headless
shell 1243 (`playwright-core` 1.63.0), como root e com `PDF_SEM_SANDBOX=1`
— no VPS, com o sandbox ligado, os números precisam ser refeitos (§11).

```bash
MEDIR_SENHA=... node apps/api/scripts/medir-pdf.mjs --url http://localhost:3000/app \
  --login admin --pid <pid do node da API> --repeticoes 20 --simultaneos 10
```

**Tempo, um pedido por vez** (20 PDFs por documento, depois de aquecer):

| Páginas | Tamanho do PDF |    p50 |    p95 |    mín–máx |
| ------: | -------------: | -----: | -----: | ---------: |
|       1 |          38 KB |  92 ms | 110 ms |  67–123 ms |
|      10 |          56 KB | 110 ms | 129 ms |  98–129 ms |
|      50 |         136 KB | 258 ms | 299 ms | 216–314 ms |

Entre rodadas, a variação foi de ~10% (outra rodada: 85/93, 102/119 e
224/281 ms). O primeiro PDF depois de a API subir leva ~470 ms (5 páginas):
carrega o `playwright-core` e abre o Chromium; depois o navegador fica
aberto até 5 minutos ocioso ou 100 PDFs.

**Memória**:

| Momento                                              |  API (RSS) | API + Chromium (PSS) |
| ---------------------------------------------------- | ---------: | -------------------: |
| API recém-subida, nenhum PDF                         |     121 MB |               100 MB |
| PDFs um por vez (pico, 50 páginas)                   |     239 MB |               439 MB |
| 10 simultâneos de 50 páginas (pico)                  |     242 MB |               486 MB |
| 12 simultâneos de 50 páginas (pico)                  |     308 MB |               562 MB |
| Depois de ~370 PDFs (4 rodadas, navegador reciclado) | 238–315 MB |           358–436 MB |

A API não cresce de uma rodada para a outra (fica entre 240 e 315 MB): é o
heap do V8 e os buffers dos PDFs, não um vazamento. Antes da correção desta
etapa, a API já subia com 190 MB, porque o `playwright-core` era carregado
na partida mesmo que ninguém pedisse PDF; agora só no primeiro PDF.

**10 pedidos simultâneos** (o mesmo documento, todos ao mesmo tempo):

| Páginas | Respostas | Tempo total | p50 por pedido | Mais lento | `/healthz` no meio (p50 / máx) |
| ------: | --------- | ----------: | -------------: | ---------: | ------------------------------ |
|      10 | 10 × 200  |      728 ms |         475 ms |     720 ms | 5 ms / 23 ms                   |
|      50 | 10 × 200  |      1,42 s |         940 ms |     1,41 s | 3 ms / 100 ms                  |

Dois geram, oito esperam na fila e todos saem — 10 PDFs de 50 páginas em
1,4 s (~7 por segundo; ~14 por segundo com 10 páginas). Durante a rajada a
API continua atendendo os outros pedidos (o `/healthz` a cada 50 ms), com
paradas de até ~100–130 ms nos documentos de 50 páginas: a sanitização e a
montagem do papel e a gravação dos metadados (`pdf-lib`) rodam no event
loop. Se isso pesar quando houver mais uso, o PDF vai para o worker da F1.

**12 simultâneos**: 10 × 200 e 2 × 503 `pdf_ocupado` com `Retry-After: 5`,
recusados em 63 ms (10 páginas) e 196 ms (50 páginas). Numa rajada, os dois
excedentes chegam antes de a fila encher e só são recusados ao pedir a vaga,
depois de montar o papel; com a fila já cheia (sobrecarga contínua), a
recusa agora vem antes de ler o documento (correção desta etapa; o teste
confere menos de 150 ms e o 503 para um id que nem existe).

**Repetição na retomada da etapa** (o mesmo motor; mesma máquina, API
recém-subida, 20 repetições): 1 página 88/104 ms (p50/p95), 10 páginas
98/133 ms, 50 páginas 249/304 ms; partida a frio 546 ms; API de 127 MB
parada a 222 MB no pico sequencial e 465 MB com o Chromium nos 10
simultâneos de 50 páginas (10 × 200 em 1,70 s; `/healthz` máx. 72 ms); com
12 simultâneos, 10 × 200 e 2 × 503 em 78–181 ms. Os números ficam dentro da
variação de ~10% da primeira rodada.

**Calibração da recusa barata (correção da 1ª verificação, mesma
máquina)**: texto corrido a 12pt num `page.pdf` direto do Chromium — 0,5 MB
de HTML → 206 páginas, 262 ms, pico de 249 MB (PSS do Chromium); 1 MB → 412
páginas, 599 ms, 338 MB; 1,5 MB → 618 páginas, 1,0 s, 372 MB. Daí o
`PDF_HTML_MAX_MB` de 1,5: acima disso o documento passa das 500 páginas
de qualquer jeito, e a verificação mediu 875 MB com 3 MB e 2,7 GB com 15 MB
de texto. Os documentos de 1 a 50 páginas desta seção ficam bem abaixo
(50 páginas ≈ 0,15 MB).

Conclusões: o PDF do servidor cabe com folga no VPS de 8 GB (pico de
~0,56 GB com a fila cheia de documentos de 50 páginas) e responde em menos
de 0,3 s (p95) para 50 páginas; os limites padrão absorvem 10 pedidos ao
mesmo tempo sem recusa. A impressão do navegador continua sendo o caminho de
paridade; o PDF do servidor sai igual a ela (§6.8).

---

## 13. Velocidade do porte

Números do piloto inteiro, para estimar o resto da reescrita. Contagem em
09/12/2026, no fechamento, com o script do rascunho da etapa (linhas totais
e "de código" — sem linhas em branco nem só de comentário). Só entra o que é
do piloto; a fundação F0 (login, sessão, permissões, contextos do Fastify)
fica de fora.

### 13.1 O que foi portado (PHP atual)

| Parte                                                                              | Arquivos |    Linhas | De código |
| ---------------------------------------------------------------------------------- | -------: | --------: | --------: |
| Módulo `modules/intranet` (module, index, lib, documents, editor, history, render) |        7 |     1 073 |       904 |
| Núcleo: `DocLayout`, `HtmlSanitizer`, `CssSanitizer`, `admin_layouts.php`          |        4 |     2 057 |     1 555 |
| Editor: `doc-editor.js` e `doc-editor.css`                                         |        2 |       266 |       180 |
| `sql/modules/intranet.sql`                                                         |        1 |        61 |        46 |
| **Total portado**                                                                  |   **14** | **3 457** | **2 685** |
| Fora da conta: `pages/layouts.php` (inalcançável; vira um redirecionamento, R59)   |        1 |       326 |       300 |

O `CssSanitizer.php` tinha 140 linhas na especificação e 482 hoje: as
correções do legado de 07–08/12/2026 o reescreveram (D3, D18 e a
Aparência), e o porte acompanhou. O `intra_layouts` do `sql/schema.sql`
(~40 linhas) e o `preview.js` (não usado pela Intranet) também ficam fora.

### 13.2 O que foi escrito (TypeScript)

| Código                                                                           | Arquivos |    Linhas | De código |
| -------------------------------------------------------------------------------- | -------: | --------: | --------: |
| Motor de documentos (`packages/documentos/src`: papel, sanitizadores, PDF)       |        9 |     2 302 |     1 659 |
| Contratos Zod e mensagens (`packages/shared/src/intranet`)                       |        8 |       817 |       466 |
| Schema Drizzle das três tabelas                                                  |        1 |       128 |       106 |
| API: módulo, núcleo de documentos (arquivos, carga, PDF) e cadastro de layouts   |       15 |     3 463 |     2 690 |
| Telas: lista, editor (Quill), histórico, papel, cópia pública, layouts, estilos  |       19 |     3 247 |     2 806 |
| **Total do piloto**                                                              |   **52** | **9 957** | **7 727** |
| Fundação de tela feita durante o piloto (sessão, avisos, título, erros, estados) |        8 |       614 |       452 |

| Testes                                                    | Arquivos |      Linhas |   De código |
| --------------------------------------------------------- | -------: | ----------: | ----------: |
| Unitários e propriedades do motor e dos contratos         |        5 |         670 |         559 |
| Diferenciais contra o PHP vivo (+ corpus e gerador)       |    9 + 3 | 3 767 + 625 | 3 319 + 537 |
| Integração da API                                         |        5 |       2 681 |       2 329 |
| Unitários da API                                          |        5 |         564 |         471 |
| Apoio dos testes da API (PHP vivo, processos filhos)      |        5 |         375 |         291 |
| E2E (Playwright, contra o build de produção e o PHP vivo) |        9 |       2 631 |       2 167 |
| Apoio do e2e (contas, banco, telas, modo externo)         |        7 |         445 |         299 |
| **Total**                                                 |   **48** |  **11 758** |   **9 972** |

Fora das tabelas: o harness PHP dos diferenciais (+286 linhas no piloto), o
script de medição do PDF (345) e a implantação em `deploy/vps` (980 linhas
em 9 arquivos novos — unit, Nginx, privilégios e visão do banco, Redis,
AppArmor, versões fixadas, `lib/webapp.sh` — e ~1 130 linhas acrescentadas
aos scripts de provisionar, publicar, smoke e ensaio, mais a seção 20 do
README).

**Proporções** (linhas de código): 2,9 linhas de TS por linha de PHP
portada (3,0 com a fundação de tela); 3,7 de testes; 6,6 no total. Só o
servidor (motor, contratos, schema e API: 4 921) já dá 1,8 por linha de PHP
portada — no fim da etapa API eram 1,5 (em linhas totais); a diferença são
as proteções de carga e de PDF das revisões. Nas telas, 3 247 linhas para
~1 230 de PHP/JS/CSS de tela (2,6, em linhas totais).

### 13.3 Testes, por tipo

| Tipo                                        |  Testes | Onde                                                                                                                                        |
| ------------------------------------------- | ------: | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Unitários e propriedades (motor, contratos) |      57 | `packages/documentos/test`, `packages/shared/test/intranet.test.ts`                                                                         |
| Unitários da API                            |      27 | `apps/api/test/unidade` (arquivos, imagens, motor do PDF, carga, heap)                                                                      |
| Integração da API                           |      91 | `apps/api/test/integracao` (rotas, PDF, carga, consultas leves, fontes do VPS)                                                              |
| Diferenciais contra o PHP vivo              |      97 | `apps/api/test/diferencial` (papel, sanitizador, CSS, seleção, Quill, fluxos, interoperação, impressão, contratos)                          |
| Implantação e o usuário do banco do Node    |      23 | `apps/api/test/unidade/implantacao.test.ts`, `integracao/usuario-do-banco.test.ts` (unit, Nginx, grants por coluna, visão, publicar, smoke) |
| E2E                                         |      58 | `apps/web/e2e` (10 de interoperação com o PHP vivo pela tela)                                                                               |
| **Total do piloto**                         | **353** |                                                                                                                                             |

Contados na execução (os laços que geram um teste por rota ou por caso
entram um a um). O workspace inteiro tem 523 testes de Vitest (1 pulado de
propósito: o fim a fim do sanitizador no HTML malformado, que exige PHP 8.4)
e 58 de e2e; os demais são da fundação (login, Moodle, permissões, sessão,
contextos) e das correções do legado.

Cobertura dos requisitos: 97 dos 98 com teste (R98 é semeado pela
instalação do PHP); 51 reconferidos contra o PHP vivo na integração (§2.K).

### 13.4 Tempo

Relógio aproximado, pelas datas dos arquivos de cada etapa no rascunho e
pelos relatórios (as revisões rodaram quatro frentes em paralelo; entre a
1ª verificação e a 1ª correção houve a pausa das correções do legado):

| Etapa                                | Relógio         | Parte |
| ------------------------------------ | --------------- | ----: |
| Especificar (duas tentativas)        | ~4 h 30         |  ~25% |
| API (duas sessões; a 1ª, sem medida) | ~3 h (estimado) |  ~17% |
| Telas                                | 55 min          |   ~5% |
| Integrar com o PHP vivo              | 1 h 15          |   ~7% |
| Publicar no VPS                      | 1 h             |   ~5% |
| 1ª revisão, verificação e correção   | ~3 h 45         |  ~21% |
| 2ª revisão, verificação e correção   | ~3 h            |  ~16% |
| Fechamento                           | ~30 min         |   ~3% |
| **Total**                            | **~18 h**       |       |

Construir (especificar, API, telas, integrar) levou pouco mais da metade;
revisar e corrigir, pouco mais de um terço. As revisões acharam 52 defeitos
reais (31 + 21), todos corrigidos com teste de regressão; o fechamento achou
mais um (as consultas com `SELECT *`).

### 13.5 O que foi mais caro

1. **Carga num processo só** (~15 dos 52 achados, e o do fechamento): o PHP
   isola cada pedido (um `memory_limit` estourado derruba só aquele pedido);
   no Node, o heap e o laço de eventos são de todos. Sanitizar documento
   grande a cada leitura, marcação densa, aninhamento profundo, imagens
   enormes no PDF, documento que segura a vaga do Chromium, `SELECT *` sobre
   colunas de 16 MB: cada um derrubava ou travava a API inteira. Virou cache,
   vagas, tetos por pessoa, teto de nós, consultas leves e limites do PDF —
   código que o PHP não tinha.
2. **O PDF no servidor**, recurso novo: o motor, as quatro camadas contra a
   rede, a fila, o sandbox do Chromium com AppArmor, as medições e a maior
   parte dos achados de carga e de implantação.
3. **Paridade byte a byte**: o sanitizador (parse5 × o DOM HTML5 do PHP 8.4,
   com o PHP 8.3 local usando libxml) e o `renderHtml` inteiro; o harness PHP
   e o PHP vivo como gabarito pagaram o custo, e o diferencial pegou defeitos
   que a leitura não pegaria.
4. **O Quill sob a CSP do app**: cores, fontes de nome composto e o colar do
   Word/Docs perdiam formatação só no app novo (três rodadas até a paridade).
5. **Telas como SPA** (16 achados): sessão encerrada em outra aba, outra
   pessoa no mesmo navegador, CSRF velho, service worker, título e foco por
   tela — o que o PHP, com uma página por pedido, tem de graça.

### 13.6 Estimativa para o resto

O legado tem ~91 mil linhas de PHP/JS/CSS (`modules/` 57 mil, `core/` 25
mil, `assets/` 8 mil); o piloto portou 3,5 mil (≈ 4%), e a F0 já tinha
portado o login e as permissões. No ritmo do piloto (~190 linhas de PHP por
hora de relógio, com revisão), as ~85 mil linhas restantes dariam
**~440 h**. Duas correções puxam em sentidos opostos:

- **Para baixo**: custos de uma vez só que não se repetem — o motor de
  documentos (Documentos, RH e Planejamento usam o mesmo), o PDF no servidor
  e suas proteções, a publicação do Node no VPS, a fundação de tela, o
  harness e o modo de testar contra o PHP vivo. Módulos de CRUD sem editor
  nem papel devem sair a 2–3× a velocidade do piloto.
- **Para cima**: RH (19 mil linhas) e Enfermagem têm dados de saúde e de
  RH (LGPD) e regras com muitos ramos (vacinação, fórmulas, datas); pedem o
  mesmo rigor de revisão, e o PHP deles foi corrigido há pouco (os goldens
  de `tests/caracterizacao` são o gabarito).

Faixa razoável: **250 a 450 h de relógio** de trabalho do mesmo tipo, mantendo
as duas rodadas de revisão por módulo (elas custaram ~37% do tempo e acharam
52 defeitos). Regras que o piloto deixou para baratear os próximos: ler só as
colunas que a tela mostra; todo limite do PHP que "derruba só o pedido" vira
teto explícito no Node; comparar as telas com o mesmo **gesto** da pessoa
(digitar, colar, reabrir), não só com o mesmo dado; e começar cada módulo
pelo diferencial contra o PHP vivo.

**Atualização depois de Documentos, parte 1** (`docs/porte-documentos.md`,
§20): ~6 mil linhas de PHP portadas em ~13 h de relógio até o fechamento
(≈ 460 linhas por hora, 2,4× o ritmo do piloto), em ~17 h 14 com a
verificação independente e a conferência final (≈ 352 por hora, 1,9×) e em
~19 h 36 com as sondas ao vivo (≈ 309 por hora, 1,6×), com 1,7
linha de TS e 1,8 de testes por linha de PHP (aqui: 2,9 e 3,7) — o motor de
documentos, os layouts, o harness contra o PHP vivo e a publicação do Node
vieram prontos, como esta seção previa. As duas rodadas de revisão custaram
~32% do tempo e acharam 37 defeitos (um crítico); a verificação independente
e a conferência final, mais ~21% e 17 defeitos e 14 falhas; as sondas ao
vivo, ~12% e 12 falhas de carga (duas críticas: o processo caía). O maior grupo
foi nas telas — o que a SPA precisa e o PHP tem de graça (cancelar envio,
duas abas, rede que cai, outra pessoa no mesmo navegador). Com isso, a
estimativa para o resto (~76 mil linhas, fora a parte 2 dos Documentos,
~12–15 h) cai para **180 a 300 h de relógio** com duas rodadas por módulo,
ou **240 a 400 h** mantendo também a verificação independente e a
conferência final, ou **270 a 460 h** com as sondas ao vivo nos módulos com
carga.

**Migração total (12/12/2026).** Com a decisão de portar tudo e trocar de uma
vez, a estimativa foi refeita em [`migracao-total.md`](migracao-total.md#11-estimativa),
§11, a partir dos mesmos ritmos (~464, ~352 e ~309 linhas de PHP por hora na
parte 1; ~190 no piloto) e das ~76 a 82 mil linhas que faltam, descontando o
que era só da convivência (18 a 28 h) e somando a etapa da virada (61 a 96 h):
**225 a 350 h** com duas rodadas de revisão, **286 a 437 h** com a
verificação independente e a conferência final, **321 a 486 h** com as sondas
ao vivo em tudo; recomendado **~270 a 420 h**, com o rigor escolhido por tipo
de módulo. Com a decisão de 23/12/2026 (sem prazo de retorno ao PHP), o plano
registra (§11.8) que o que era só do retorno não tem hora separada e só será
medido na etapa 11; as faixas continuam as mesmas, e a conta em vigor é a do
§11 do plano.
