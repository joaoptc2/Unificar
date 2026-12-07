# Piloto da Intranet — especificação

Este documento é a especificação do porte do módulo **Intranet** (documentos
institucionais no papel timbrado, com versionamento, cópia pública e PDF) e
das peças do núcleo que ele usa: o motor de layouts de documentos
(`Core\DocLayout`), os sanitizadores de HTML e de CSS, o editor compartilhado
(Quill) e o cadastro de layouts da Administração.

O piloto tem dois papéis: entregar a Intranet no app novo e **medir a
velocidade do porte** (§10). O `DocLayout` também é usado por Documentos, RH
e Planejamento; o porte dele nasce no núcleo da API e é reutilizável (§3.7).

Etapas do piloto: **especificar** (este documento, os contratos Zod e as
dependências), implementar a API, implementar as telas, revisar. Nesta etapa
não há rota nem tela.

Convenções:

- **R**_n_ é um requisito: um comportamento observável do PHP que o porte
  reproduz. Cada um cita a origem como `arquivo:linha` (caminhos a partir da
  raiz do repositório). "Paridade" quer dizer: mesmo resultado, mesmo texto,
  mesmo efeito no banco.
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
  (o histórico guarda os dois). Ver D8.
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
  salvamento seguinte (versão repetida). Conferido no banco local. Ver D9.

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
  layout de capa; cabeçalho e rodapé do layout de capa posicionados nas margens
  dele; conteúdo absoluto entre as margens, `overflow: hidden`; folha própria,
  opaca, com quebra de página depois.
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
- **R75** `custom_css` do layout e `extra_css` entram **crus** no fim do
  `<style>` (`DocLayout.php:495-496`) — ver D3.
- **R76** Valores interpolados no `<style>` sem escape para o contexto CSS:
  nome de fonte com `addslashes` (`DocLayout.php:201,361`) e a fonte da paleta
  (`DocLayout.php:391`) — ver D4.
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
- **R87** `CssSanitizer::clean` (`core/src/CssSanitizer.php:44-98`) — hoje só
  na Aparência: normaliza escapes `\hex`, remove controles, repete até
  estabilizar (até 60 voltas) removendo a regra `@import` inteira, a lista
  bloqueada (`</style`, `<script`, `<!--`, `-->`, `@import`,
  `expression(`, `javascript:`, `vbscript:`, `behavior:`, `-moz-binding`,
  `data:text/html`) e trocando `url(...)` por `url('...')` só para caminhos internos ou `data:image/…;base64`, senão
  `none` (`urlPermitida`, `CssSanitizer.php:109-130`: `//host` é externo);
  escapa `<`/`>` como `\3c `/`\3e `; sem estabilizar → "". `wouldChange`
  (`CssSanitizer.php:136-139`).
- **R88** Onde se sanitiza hoje: conteúdo na gravação (R27) e na saída (R51);
  capa idem; cabeçalho, rodapé e modelo de capa do layout **só** na gravação
  do layout (`admin_layouts.php:402-406`). **Não** são filtrados: `custom_css`
  (só `trim`, `admin_layouts.php:407`), os nomes de fonte marcados (só `trim`,
  `:379`), `default_font` (só `trim`, `:410`). As "outras fontes" são
  filtradas a letras, números, espaço e hífen (`:380-385`). Ver D3–D5.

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
  NULL); `custom_css` aparado ("" → NULL); fontes = marcadas (aparadas, únicas,
  vazias fora) + extras filtradas, em JSON (`JSON_UNESCAPED_UNICODE`) ou NULL;
  tamanhos filtrados a `[0-9a-z.]` em minúsculas, únicos, em ordem numérica,
  JSON ou NULL; `default_font` aparada; `default_font_size` filtrado;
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
  script-src 'nonce-<N>'; img-src 'self' data: [origem do LEGACY_URL, se outra]; font-src 'self' data:;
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
- `img-src 'self' data:` deixa o logo e o fundo do layout (`/uploads/...`,
  mesma origem em produção) e as imagens embutidas; imagem de terceiros não
  carrega (D6).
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

### 3.7 Onde mora o código (planejado)

- `apps/api/src/nucleo/docLayout/` — porte reutilizável do `Core\DocLayout`:
  `selecao.ts` (find, findOrDefault, active), `fontes.ts` (fontsOf, sizesOf,
  fontSlug, sizeSlug, fontCss, editorConfig), `sanitizarHtml.ts`
  (HtmlSanitizer sobre parse5), `sanitizarCss.ts` (CssSanitizer e a variante
  do layout, D3), `marcadores.ts` (placeholders), `conteudoCss.ts`
  (contentCss), `renderizar.ts` (renderHtml; o script do papel como texto
  idêntico ao do PHP), `paleta.ts` (Tokens::printPalette), `arquivos.ts`
  (imagens do layout: gravação, leitura e `data:`), `pdf/` (motor, fila,
  limites de imagem). Quem migrar Documentos, RH e Planejamento usa este
  diretório.
- `apps/api/src/modulos/intranet/` — rotas do módulo, `camposLayout.ts`
  (`intra_collect_layout_fields`), `capa.ts` (`intra_cover_for`), consultas.
- `apps/api/src/rotas/layouts.ts` — cadastro de layouts (núcleo).
- `apps/web/src/paginas/intranet/`, `apps/web/src/paginas/admin/layouts/`,
  `apps/web/src/componentes/editor/` (Quill) e
  `apps/web/src/componentes/PaginaDoPapel.tsx` (barra + iframe).
- Configuração nova (em `config.ts` e `.env.example`, sem valores secretos):
  `UPLOADS_DIR`, `PDF_CHROMIUM_PATH`, `PDF_CONCORRENCIA`, `PDF_FILA_MAX`,
  `PDF_ESPERA_MAX_MS`, `PDF_TEMPO_MAX_MS`, `PDF_TAMANHO_MAX_MB`,
  `PDF_PAGINAS_MAX`, `PDF_IMAGEM_MAX_MP`, `PDF_IMAGENS_MAX_MP`,
  `PDF_RENDERIZACOES_POR_NAVEGADOR`, `PDF_OCIOSO_MS` (§5.4).

---

## 4. Divergências deliberadas

Só por segurança ou impossibilidade técnica. Fechar uma falha só de um lado
não protege quem usa a tela antiga: cada divergência de segurança tem a
correção correspondente no PHP listada em §11.

| #   | PHP                                                                                                 | App novo                                                                                                                                                                                                                                                                                                                                                              | Motivo                                                                                                                                                                                                 |
| --- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | Editor e histórico dizem "Documento não encontrado." antes de conferir a permissão (R18, R40)       | A permissão é conferida antes (403), depois a existência (404)                                                                                                                                                                                                                                                                                                        | Segurança: regra da fundação (permissão antes do handler e do corpo); quem não pode editar não descobre quais ids existem                                                                              |
| D2  | Conteúdo e capa vão ao editor como estão no banco (R37)                                             | Saem sanitizados (`DocumentoEmEdicao`)                                                                                                                                                                                                                                                                                                                                | Segurança: linha antiga ou importada sem sanitização vira XSS armazenado na tela do editor; o render.php já sanitiza na saída pelo mesmo motivo                                                        |
| D3  | `custom_css` do layout entra cru no `<style>` (R75)                                                 | Filtrado na renderização com as regras do `CssSanitizer` (url externa, `@import`, `expression`, `javascript:`, `behavior`, `-moz-binding`, `</style`, `<!--`), escapando `<` e **mantendo** `>` (combinador de filhos é CSS legítimo e inofensivo depois de escapar `<`). O texto gravado não muda; o formulário avisa quando o CSS será filtrado (`cssSeraFiltrado`) | Segurança: quem tem `layouts.edit` (não só o admin global) injeta `</style><script>` em todo documento, inclusive na cópia pública sem login, e CSS com `url()` externa conta cada leitura a terceiros |
| D4  | Nomes de fonte (marcadas e padrão) e a fonte da paleta interpolados com `addslashes` (R76)          | Escapados para string CSS (`<`, `\`, aspas, quebras de linha como escape CSS)                                                                                                                                                                                                                                                                                         | Segurança: `fonts[]` e `default_font` só passam por `trim` (R88); `a'}</style><script>…` sai cru no papel (sonda local)                                                                                |
| D5  | Cabeçalho, rodapé e modelo de capa do layout sanitizados só na gravação (R88)                       | Também na renderização                                                                                                                                                                                                                                                                                                                                                | Segurança: defesa em profundidade, como o conteúdo (R51); linhas gravadas antes do sanitizador ou por outra via. Sem efeito em linhas já limpas (o diferencial confere idempotência)                   |
| D6  | Imagem de terceiros (`<img src="https://...">`) carrega no papel e na cópia pública                 | Não carrega (CSP `img-src 'self' data:`; no PDF, rede bloqueada). O HTML gravado não muda                                                                                                                                                                                                                                                                             | Segurança/LGPD: a requisição a terceiro entrega IP, hora e o fato de alguém ter aberto um documento interno; o editor só insere imagens embutidas (`data:`)                                            |
| D7  | Barra de ações dentro do papel, com `onclick` embutido                                              | Barra na tela (React) e papel num `<iframe>` com CSP própria                                                                                                                                                                                                                                                                                                          | Impossibilidade técnica: a CSP do app não aceita manipuladores embutidos nem `unsafe-inline`; o visual e as ações são os mesmos                                                                        |
| D8  | Criar, salvar e restaurar sem transação nem trava (R35)                                             | Transação com `SELECT ... FOR UPDATE` no documento                                                                                                                                                                                                                                                                                                                    | Integridade: no PHP, uma falha no meio deixa documento sem versão ou versão órfã, e dois salvamentos simultâneos dão erro 500. Sem efeito no caminho normal                                            |
| D9  | Restaurar versão com layout ou capa excluídos dá erro 500 e deixa versão órfã (R47)                 | O layout/capa inexistente vira NULL (cai no padrão, como o `ON DELETE SET NULL` faz no documento)                                                                                                                                                                                                                                                                     | Impossibilidade técnica (a chave estrangeira recusa o valor) + integridade                                                                                                                             |
| D10 | Título > 200, nota > 255, conteúdo ou capa > 16 MB: erro 500 do banco (R38)                         | Recusa com mensagem (422): `tituloLongo`, `notaLonga`, `conteudoGrande`, `capaGrande` (contagem em caracteres Unicode / bytes UTF-8, como o MariaDB)                                                                                                                                                                                                                  | Impossibilidade técnica: o valor não cabe na coluna                                                                                                                                                    |
| D11 | Com erro de validação, o formulário volta com os valores gravados e o texto digitado se perde (R26) | O texto continua na tela                                                                                                                                                                                                                                                                                                                                              | Impossibilidade técnica: numa SPA o estado do formulário é do navegador; reproduzir a perda exigiria apagá-lo de propósito                                                                             |
| D12 | Formulários POST (`action=delete`, `action=restore`) e redirecionamento                             | `DELETE`/`POST`/`PUT` com JSON e `X-CSRF-TOKEN`; a tela navega                                                                                                                                                                                                                                                                                                        | Impossibilidade técnica: o app é API + SPA                                                                                                                                                             |
| D13 | Link público `index.php?m=intranet&page=public&token=`                                              | Link copiado = `/app/publico/intranet/documento?token=`; o antigo continua no PHP e é redirecionado na virada (§3.6)                                                                                                                                                                                                                                                  | Impossibilidade técnica: as URLs do app novo vivem sob `/app`                                                                                                                                          |
| D14 | Token na query do PHP                                                                               | Token na query também na API e na tela (não no caminho)                                                                                                                                                                                                                                                                                                               | Segurança: o Node e o Nginx registram o caminho, nunca a query                                                                                                                                         |
| D15 | Cópia pública indexável                                                                             | `X-Robots-Tag: noindex, nofollow` no papel público                                                                                                                                                                                                                                                                                                                    | Segurança: o link é para quem o recebe, não para buscadores                                                                                                                                            |
| D16 | `page=Print` (maiúsculas) cai na visualização sem autoimpressão (`render.php:14` lê `page` cru)     | Não existe equivalente                                                                                                                                                                                                                                                                                                                                                | Impossibilidade técnica: as rotas novas são outras URLs                                                                                                                                                |
| D17 | Quill pelo CDN jsDelivr (`DocLayout.php:227-238`)                                                   | Do npm, empacotados (quill 2.0.3, mesma versão)                                                                                                                                                                                                                                                                                                                       | Segurança: a CSP do app só aceita `'self'`                                                                                                                                                             |

Recurso **novo** (não é divergência): o PDF gerado no servidor (§5), com
`documents.export`, ao lado da impressão do navegador, que continua com
paridade.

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

Sonda feita nesta etapa (rascunho, fora do repositório): documento de 4–5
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

3. Conferência de imagens (§5.3) antes de abrir o navegador.
4. Vaga na fila → contexto novo → `setContent(html, { waitUntil: 'load' })` →
   `page.evaluate(promover)` (o mesmo passo de R65, código do servidor) →
   `page.pdf({ preferCSSPageSize: true, printBackground: true })` → contexto
   fechado.
5. `pdf-lib`: confere o número de páginas e grava os metadados — título do
   documento, `Creator` = nome da organização, `Producer` = "Unificar". Sem
   autor nos metadados (minimização; o rodapé já mostra o que o layout
   mandar).
6. Resposta: `application/pdf`,
   `Content-Disposition: attachment; filename="<título em ASCII>-v<N>.pdf"; filename*=UTF-8''<título>-v<N>.pdf`,
   `no-store`. Não é auditado (paridade com visualizar/imprimir); o log de
   operação registra id, páginas, bytes e tempo, nunca o título.

A cópia pública **não** tem PDF do servidor: seria trabalho pesado de CPU
aberto a qualquer um na internet. Ela mantém "Salvar em PDF / Imprimir" e o
`&pdf=1` (R56).

### 5.3 Proteções

| Ameaça                                                     | Proteção                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Script no documento                                        | Contexto com `javaScriptEnabled: false`; conteúdo já sanitizado; CSP no `<meta>` sem `script-src`                                                                                                                                                                                                                                                                                                      |
| Requisição de rede (`http(s)://`, `ws://`, `file://`, DNS) | Quatro camadas: `page.route('**/*')` aborta tudo que passa pela rede; contexto `offline: true`; CSP `default-src 'none'` (só `data:` em imagens e fontes); Chromium com `--host-resolver-rules="MAP * ~NOTFOUND"` e `--proxy-server` apontando para uma porta fechada. `file://` a partir de `about:blank` já é recusado pelo Chromium e pela CSP. `serviceWorkers: 'block'`, `acceptDownloads: false` |
| Assets do próprio sistema                                  | Só os do layout, embutidos como `data:` pelo servidor (caminho canônico dentro de `UPLOADS_DIR`, sem `..`, sem link simbólico, tipo PNG/JPEG/WEBP pelos bytes)                                                                                                                                                                                                                                         |
| Tempo                                                      | `PDF_TEMPO_MAX_MS` (20 s) para `setContent` + `evaluate` + `pdf`; estourou → contexto destruído, 503 `pdfDemorou`; navegador que não responde é morto e reaberto                                                                                                                                                                                                                                       |
| Tamanho                                                    | Entrada já limitada (16 MB por campo, D10); saída: PDF acima de `PDF_TAMANHO_MAX_MB` (40) ou de `PDF_PAGINAS_MAX` (500) páginas → 422 `pdfGrandeDemais`                                                                                                                                                                                                                                                |
| Página cheia de imagens enormes                            | Antes de abrir o navegador, as imagens `data:` do conteúdo, da capa e do layout têm as dimensões lidas do cabeçalho (`image-size`): uma acima de `PDF_IMAGEM_MAX_MP` (40 megapixels ≈ 160 MB decodificada) ou a soma acima de `PDF_IMAGENS_MAX_MP` (150) → 422 `pdfImagensGrandes`. SVG embutido: até 2 MB cada (é rasterizado no tamanho exibido)                                                     |
| Concorrência e memória                                     | Um navegador por processo da API, aberto sob demanda; um contexto descartável por PDF; semáforo de `PDF_CONCORRENCIA` (2) vagas; fila FIFO de até `PDF_FILA_MAX` (8) pedidos com espera máxima `PDF_ESPERA_MAX_MS` (10 s) → 503 `pdfOcupado` com `Retry-After: 5`                                                                                                                                      |
| Vazamento entre pedidos                                    | Contexto novo por PDF (sem cookies, cache ou armazenamento compartilhado); navegador reciclado a cada `PDF_RENDERIZACOES_POR_NAVEGADOR` (100) PDFs, ao cair (`disconnected`) ou ocioso por `PDF_OCIOSO_MS` (5 min)                                                                                                                                                                                     |
| Fuga do processo do navegador                              | Sandbox do Chromium **ligado** (nunca `--no-sandbox` em produção); processo filho da unit da API, coberto por `MemoryMax`/`TasksMax`/`PrivateTmp`                                                                                                                                                                                                                                                      |

### 5.4 Configuração (planejada)

| Variável                          | Padrão | O que faz                                                                          |
| --------------------------------- | -----: | ---------------------------------------------------------------------------------- |
| `PDF_CHROMIUM_PATH`               |  vazio | caminho do executável; vazio = o do `playwright-core` (`PLAYWRIGHT_BROWSERS_PATH`) |
| `PDF_CONCORRENCIA`                |      2 | PDFs gerados ao mesmo tempo                                                        |
| `PDF_FILA_MAX`                    |      8 | pedidos esperando vaga                                                             |
| `PDF_ESPERA_MAX_MS`               |  10000 | espera máxima na fila                                                              |
| `PDF_TEMPO_MAX_MS`                |  20000 | tempo máximo de geração                                                            |
| `PDF_TAMANHO_MAX_MB`              |     40 | tamanho máximo do PDF                                                              |
| `PDF_PAGINAS_MAX`                 |    500 | páginas no máximo                                                                  |
| `PDF_IMAGEM_MAX_MP`               |     40 | megapixels por imagem                                                              |
| `PDF_IMAGENS_MAX_MP`              |    150 | megapixels somados                                                                 |
| `PDF_RENDERIZACOES_POR_NAVEGADOR` |    100 | reciclagem do navegador                                                            |
| `PDF_OCIOSO_MS`                   | 300000 | fecha o navegador ocioso                                                           |
| `UPLOADS_DIR`                     |      — | pasta `uploads/` do PHP (imagens dos layouts)                                      |

### 5.5 Implantação no VPS (para o `deploy/vps`, na etapa de publicação)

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
  (Cambria), `fonts-dejavu-core`. Georgia, Verdana, Tahoma, Trebuchet MS,
  Segoe UI e Garamond caem em substitutas de métrica diferente: o PDF do
  servidor pode quebrar linhas e páginas de outro jeito que a impressão do
  navegador. Por isso a impressão do navegador continua sendo o caminho de
  paridade; o PDF do servidor é o recurso novo. (Não usar
  `ttf-mscorefonts-installer`: licença.)
- **Memória**: o VPS recomendado tem 8 GB; com 2 PDFs simultâneos o pico
  esperado é de ~0,5–1,2 GB.

### 5.6 Alternativa: Gotenberg por HTTP

Se um dia houver Docker (ou um host próprio para conversões): Gotenberg 8 em
`127.0.0.1`, `POST /forms/chromium/convert/html` com o mesmo HTML,
`preferCssPageSize=true`, `printBackground=true`, `--api-timeout` e
`--chromium-deny-list` para tudo que não seja `data:`. Limitação: para o
passo R65 o JavaScript do documento precisa ficar ligado; a CSP do `<meta>`
passaria a permitir só o `<script>` com nonce. A interface interna do motor
(`gerarPdf(html, opções) → Buffer`) permite trocar sem mexer nas rotas.

### 5.7 Testes do PDF

- unitário/integração (Chromium de `/opt/pw-browsers`): PDF com o tamanho de
  página do layout (A4, A3, A5, Carta, Ofício; retrato e paisagem), número de
  páginas igual ao da impressão do navegador para o corpus sem fontes
  substitutas, cabeçalho/rodapé repetidos (texto extraído por página), capa
  na primeira folha;
- negativos: imagem externa, `file:///etc/passwd` em `<img>` e em `url()`,
  `ws://` → nenhuma requisição sai (contador da rota = 0 além das bloqueadas;
  o log do navegador não mostra conexão); imagem de 20 000 × 20 000 → 422;
  documento lento (tabela gigante) → 503 no tempo; 10 pedidos simultâneos →
  2 gerando, 8 na fila, o 11º → 503.

---

## 6. Plano dos testes diferenciais contra o PHP

Mesma abordagem da fundação: o PHP de verdade é o gabarito
(`apps/api/test/diferencial/php/harness.php`, uma consulta por tipo, saída
JSON), o banco é o de testes, cada arquivo cria e apaga as próprias fixtures.
Já existe nesta etapa: `intranet-contratos.test.ts` (catálogos do DocLayout,
`(int)` e `!empty()` do PHP).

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
  e, sem gabarito, viram `it.todo` explícito — nunca passam calados;
- ponto a conferir no gabarito: o parse5 8.1.1 escapa `<` e `>` dentro de
  atributos (regra recente da especificação HTML); se o PHP 8.4 não escapar,
  o serializador do porte se ajusta ao PHP (as duas formas são seguras).

### 6.2 Funções comparadas

| PHP                                                    | Porte (TS)                                       | Consulta do harness                        | Casos                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------ | ------------------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HtmlSanitizer::clean`                                 | `sanitizarHtml`                                  | `htmlClean`                                | corpus §6.3 inteiro; propriedades §6.4                                                                                                                                                                                                                                                                                                                                                      |
| `HtmlSanitizer::quickFilter`                           | `filtroRapido`                                   | `htmlQuickFilter`                          | vetores com `on*`, `javascript:`, tags quebradas, maiúsculas, quebras de linha                                                                                                                                                                                                                                                                                                              |
| `HtmlSanitizer::url` (href e src)                      | `urlPermitida`                                   | `htmlUrl`                                  | esquemas, controles, espaços, U+FFFD, entidades, `data:` válidos e inválidos                                                                                                                                                                                                                                                                                                                |
| `HtmlSanitizer::style`                                 | `estiloPermitido`                                | `htmlStyle`                                | cores do Quill, `url(`, `expression`, `\`, `<`, comentários entre letras                                                                                                                                                                                                                                                                                                                    |
| `CssSanitizer::clean`, `wouldChange`                   | `sanitizarCss`, `cssMudaria`                     | `cssClean`, `cssWouldChange`               | corpus CSS §6.3                                                                                                                                                                                                                                                                                                                                                                             |
| — (variante do layout, D3)                             | `sanitizarCssDoLayout`                           | `cssClean`                                 | igual ao PHP exceto `>` preservado (a diferença é afirmada caso a caso)                                                                                                                                                                                                                                                                                                                     |
| `DocLayout::pageSizes`, `defaultFonts`, `defaultSizes` | catálogos de `@unificar/shared`                  | `docCatalogos`                             | **já implementado**                                                                                                                                                                                                                                                                                                                                                                         |
| `DocLayout::dims`                                      | `dimensoes`                                      | `docDims`                                  | todos os tamanhos × orientações + tamanho desconhecido + orientação inválida                                                                                                                                                                                                                                                                                                                |
| `DocLayout::fontsOf`, `sizesOf` (`jsonList`)           | `fontesDo`, `tamanhosDo`                         | `docFontsOf`, `docSizesOf`                 | null, "", JSON lista, JSON com vazios e números, `[]`, CSV com espaços, JSON inválido, objeto JSON                                                                                                                                                                                                                                                                                          |
| `DocLayout::fontSlug`, `sizeSlug`                      | `slugFonte`, `slugTamanho`                       | `docSlug`                                  | acentos, espaços, símbolos, "10.5pt", vazio                                                                                                                                                                                                                                                                                                                                                 |
| `DocLayout::fontCss`                                   | `cssDeFontes`                                    | `docFontCss`                               | padrões; nomes com aspas e barras (D4 afirmado à parte)                                                                                                                                                                                                                                                                                                                                     |
| `DocLayout::editorConfig`                              | `configDoEditor`                                 | `docEditorConfig`                          | layout null, cada tamanho/orientação, com `extra` (name, kind)                                                                                                                                                                                                                                                                                                                              |
| `DocLayout::contentCss`                                | `cssDoConteudo`                                  | `docContentCss`                            | texto inteiro                                                                                                                                                                                                                                                                                                                                                                               |
| `DocLayout::placeholders`                              | `substituirVariaveis`                            | `docPlaceholders`                          | todas as chaves, ausentes, `extra`, HTML especial nos valores, `{{{{titulo}}}}`, chave dentro de valor, logo com e sem caminho                                                                                                                                                                                                                                                              |
| `DocLayout::renderHtml` (e `render`)                   | `renderizarPapel`                                | `docRenderHtml`                            | matriz: layout (fixo, em fluxo, sem cabeçalho, fundo, fundo de capa, CSS adicional sem filtro, fontes restritas) × capa (nenhuma; layout de capa com HTML próprio; HTML vazio → modelo; só HTML; layout sem modelo e HTML vazio → sem capa) × fonte/tamanho (do documento; do layout; nenhum → 12pt) × barra/autoimpressão × meta com data fixa. Comparação do texto inteiro, nonce ausente |
| `DocLayout::find`, `findOrDefault`, `active`           | `acharLayout`, `layoutOuPadrao`, `layoutsAtivos` | `docFind`, `docFindOrDefault`, `docActive` | banco montado pelo teste: inativo pedido (volta mesmo inativo), sem padrão, dois padrões, nenhum ativo, `kind` page/cover/both, ordem por nome                                                                                                                                                                                                                                              |
| `intra_collect_layout_fields`                          | `coletarCamposLayout`                            | `intraCollect`                             | id 0/inexistente/inativo/só capa; capa page/inativa; fonte fora da lista; capa vazia, só espaço, `<p><br></p>`, só imagem, `&nbsp;`                                                                                                                                                                                                                                                         |
| `intra_cover_for`                                      | `capaDo`                                         | `intraCoverFor`                            | com/sem layout de capa, layout excluído, HTML em branco                                                                                                                                                                                                                                                                                                                                     |
| `intra_layouts_editor_json`                            | montagem de `LayoutNoEditor`                     | `intraEditorJson`                          | lista vazia, layouts de todos os usos                                                                                                                                                                                                                                                                                                                                                       |
| `Tokens::printPalette`                                 | `paletaDeImpressao`                              | `printPalette`                             | sem configuração, `print.*` definidos, cores inválidas, primária clara/escura                                                                                                                                                                                                                                                                                                               |
| `Branding::name`                                       | (já no `carregarMarca`)                          | `brandingName`                             | `name`, `org_name`, `app.name`, nenhum                                                                                                                                                                                                                                                                                                                                                      |
| `strip_tags` (+ `trim`) da regra da capa               | `semTagsPhp`                                     | `stripTags`                                | saídas do sanitizador, comentários, `<` solto, aspas em atributos                                                                                                                                                                                                                                                                                                                           |
| `htmlspecialchars(ENT_QUOTES)` (`core_e`)              | `escaparHtml`                                    | `coreE`                                    | `& < > " '`, UTF-8 inválido, entidades já escapadas                                                                                                                                                                                                                                                                                                                                         |
| (int) e `!empty()`                                     | `inteiroPhp`, `marcadoPhp`                       | `intPhp`, `emptyPhp`                       | **já implementado**                                                                                                                                                                                                                                                                                                                                                                         |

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

### 6.6 E2E (Playwright)

Lista → novo documento (Quill) → salvar → editar → histórico → restaurar →
visualizar (papel no iframe, sem recusa de CSP no console) → imprimir
(`print` interceptado) → baixar PDF (páginas e tamanho conferidos) → cópia
pública sem login (e 404 depois de despublicar) → cadastro de layout com
logo → pré-visualização.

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
- **novo nesta etapa** (`packages/db/test/schema-confere.test.ts`, bloco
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

Registro para comparar com as próximas etapas e os próximos módulos.

| Etapa       | Entregue                                                                                                                                                 | Tamanho                                                                 |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Especificar | 98 requisitos, 17 divergências, superfície (21 rotas de API, 14 de tela), plano de PDF e de diferenciais, contratos, dependências, conferência do schema | 3 479 linhas de PHP/JS/CSS/SQL lidas; ~700 linhas de contratos e testes |

Métricas a registrar por etapa: horas de trabalho, linhas de PHP portadas ×
linhas de TS escritas, requisitos cobertos por teste (diferencial,
integração, e2e) sobre o total, divergências novas descobertas na
implementação.

---

## 11. Pendências e riscos

1. **Correções no PHP** (fora desta etapa, que não altera o legado), para
   fechar os dois lados: `custom_css` filtrado no `renderHtml` (D3), nomes de
   fonte escapados e `fonts[]`/`default_font` filtrados na gravação (D4),
   transação na gravação e na restauração (D8), restauração com layout
   excluído (D9). Sem elas, a tela antiga continua com o XSS armazenado via
   layout — inclusive na cópia pública.
2. **PHP 8.4 no ambiente de desenvolvimento e na CI** para o diferencial
   exato do sanitizador (§6.1); até lá, gabarito gerado num PHP 8.4 (o VPS
   roda 8.4).
3. Serialização de `<`/`>` em atributos: parse5 8.1.1 × PHP 8.4 (§6.1).
4. Implantação do Chromium no VPS: headless shell, perfil AppArmor, fontes,
   limites da unit (§5.5) — junto do `deploy/vps` na publicação do piloto.
5. Escrita do Node em `uploads/layouts/` do PHP (grupo compartilhado).
6. `@fastify/busboy` 3.2.7 a partir de 16/12/2026 (§8).
7. Checagem de `modules.active` nas rotas de módulo (R5): é da fundação e vale
   para todos os módulos migrados.
8. Ponte de sessão com o PHP (arquitetura §8): até lá, quem clica no link de
   "Layouts de documentos" a partir de Documentos (PHP) cai no cadastro do
   PHP, e vice-versa — os dois gravam a mesma tabela com as mesmas regras.
9. Fontes substitutas no servidor (§5.5): o PDF do servidor pode paginar
   diferente da impressão do navegador quando o layout usa fontes sem
   equivalente métrico.
