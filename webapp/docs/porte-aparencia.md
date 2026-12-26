# Porte da Aparência, da marca e do portal inicial — etapa 4 da migração total (especificação)

Este documento é a especificação da **etapa 4** do plano da migração total
([`migracao-total.md`](migracao-total.md), §3.5 N8 e N15, §5): a tela inteira
de Administração › Aparência com a gravação, a identidade em `settings`
`brand.*` virando variáveis CSS (paletas clara e escura, contraste WCAG,
tema claro, escuro ou automático), logos, favicon, fundo e mensagem da
entrada, fonte, cantos, densidade, menu lateral, página inicial
configurável, CSS livre do administrador, temas salvos com retorno aos 5
últimos, exportar e importar tema, identidade por unidade e manifesto do PWA;
os **Tokens** que a casca do e-mail, o papel, o cartaz do RH e a etiqueta da
manutenção herdam (um módulo TypeScript único, usado no servidor e na tela);
a galeria de superfícies; e o portal inicial com as opções da marca e o
cartão do Moodle.

Etapas desta frente, como nos portes anteriores: **especificar** (este
documento, os contratos Zod em `packages/shared/src/aparencia/`, o schema
Drizzle e as dependências), construir (API, telas), revisar, verificar e
fechar. Nada é publicado em produção antes do dia da virada (o deploy
prepara, não liga). O aviso de migração pendente do topo é da etapa 3 e não
entra aqui.

Convenções (as mesmas de [`porte-nucleo.md`](porte-nucleo.md)):

- **AP**_n_ é um **requisito**: um comportamento observável do PHP atual que
  o porte reproduz, com a origem em `arquivo:linha`. Caminhos a partir da
  raiz do repositório; `N/` quer dizer `core/src/`, `CA/` quer dizer
  `core/controllers/admin_appearance.php`, `V/` quer dizer `core/views/` e
  `A/` quer dizer `assets/core/`. As linhas são as do PHP em `HEAD`
  (commit `9ec2aea`, 22/12/2026).
- **XA**_n_ é uma **divergência deliberada** (§5): só por segurança, LGPD,
  defeito do PHP corrigido ou impossibilidade técnica, cada uma justificada e
  com o teste que a prova.
- **PDA**_n_ é um **defeito do PHP achado neste porte** (§6), com a
  reprodução. Pela regra da migração total (plano, §2, itens 3 e 4), o
  defeito é corrigido **só no app novo**; o PHP só recebe o que for urgente
  de segurança, LGPD ou perda de dado — e quem decide é o dono.
- **"Padrão a confirmar pelo dono"** (§4): decisão que a etapa toma por
  padrão, isolada num ponto só do código para ser fácil de trocar.
- Textos entre aspas são exatos (acentos, pontuação, travessões).
- "Gesto": o que a pessoa faz na tela. Os diferenciais comparam o mesmo
  gesto nos dois lados, não só o mesmo dado.

---

## Sumário

1. [Escopo e fontes lidas](#1-escopo-e-fontes-lidas)
2. [Requisitos](#2-requisitos)
3. [Superfície nova](#3-superfície-nova)
4. [Decisões do dono que tocam esta etapa](#4-decisões-do-dono-que-tocam-esta-etapa)
5. [Divergências deliberadas](#5-divergências-deliberadas)
6. [Defeitos do PHP achados](#6-defeitos-do-php-achados)
7. [Testes](#7-testes)
8. [Contratos Zod](#8-contratos-zod)
9. [Schema Drizzle](#9-schema-drizzle)
10. [Colunas lidas e gravadas](#10-colunas-lidas-e-gravadas)
11. [Dependências](#11-dependências)
12. [Pendências e encaixes](#12-pendências-e-encaixes)
13. [Estado da etapa API (servidor)](#13-estado-da-etapa-api-servidor)
14. [Estado da etapa Telas (web)](#14-estado-da-etapa-telas-web)
15. [Integração (etapa Integrar)](#15-integração-etapa-integrar)
16. [Revisão, rodada 1](#16-revisão-rodada-1)
17. [Revisão, rodada 2](#17-revisão-rodada-2)
18. [Revisão: correção das correções](#18-revisão-correção-das-correções)
19. [Conferência final](#19-conferência-final)
20. [Velocidade do porte](#20-velocidade-do-porte)

---

## 1. Escopo e fontes lidas

### 1.1 O que entra (lido linha a linha)

| Arquivo                                                        | Linhas | Papel                                                                                                  |
| -------------------------------------------------------------- | -----: | ------------------------------------------------------------------------------------------------------ |
| `core/controllers/admin_appearance.php`                        |  1 081 | tela, gravação, imagens, importar/exportar, prévia, temas, unidade                                     |
| `N/Branding.php`                                               |  1 151 | chaves e padrões, catálogos, unidade, nome, logos, paleta clara e escura, CSS, manifesto, normalização |
| `N/Tokens.php`                                                 |    349 | normalização, matemática de cor, contraste WCAG, herança, paleta de impressão                          |
| `N/Themes.php`                                                 |    248 | temas nomeados: semear, salvar, aplicar com retorno, poda, excluir, renomear                           |
| `N/Layout.php`                                                 |    144 | `render`, `renderBare`, `renderError` (o que a marca alcança)                                          |
| `N/CssSanitizer.php`                                           |    482 | filtro do CSS livre (`clean`, `wouldChange`); já portado em `packages/documentos/src/sanitizarCss.ts`  |
| `V/layout.php`                                                 |    255 | `<head>` com a marca, topo com logo, alternador de tema, menu lateral recolhível                       |
| `V/bare.php`                                                   |     94 | entrada (login, 2FA, recuperação, erros sem sessão) com a marca                                        |
| `V/appearance_preview.php`                                     |    197 | página de amostra da pré-visualização                                                                  |
| `V/surfaces.php`                                               |    178 | galeria de superfícies                                                                                 |
| `A/contrast.js`                                                |    120 | selo de contraste ao lado dos seletores de cor                                                         |
| `A/preview.js`                                                 |    155 | pré-visualização ao vivo (Aparência, E-mail › Layout, RH › Aniversariantes)                            |
| `A/app.js` (1–55, 248–321)                                     |   ~130 | `PortalTheme` (cores para gráficos), alternador de tema, menu recolhível                               |
| `A/app.css`                                                    |    774 | variáveis padrão, Bootstrap seguindo a marca, modos do menu, entrada, página inicial, impressão        |
| `core/controllers/auth.php` (29–61, 147–151, 414–451, 476–575) |   ~170 | `brand_css`, `manifest`, entrada e o portal inicial                                                    |
| `core/controllers/admin.php` (29–110, 451–471, 1526–1530)      |    ~90 | acesso (admin global), menu da Administração, roteamento das ações                                     |
| `index.php` (40–62)                                            |     23 | ações liberadas antes da troca obrigatória de senha (`brand_css`, `manifest`)                          |
| `scripts/test_contraste.php`                                   |    117 | paridade da conta de contraste `Tokens` × `contrast.js`                                                |
| `scripts/test_visual.mjs` e `scripts/visual-ref/` (3 PNG)      |    214 | teste visual da galeria (claro, escuro) e da tela de Aparência                                         |
| `sql/schema.sql` (75–91) e `sql/migrations/014_temas.sql`      |    ~45 | `brand_themes`                                                                                         |

Lidos também, por chamarem os Tokens ou a marca: `N/MailTemplate.php`
(98–152, 183–203), `N/DocLayout.php` (174, 488),
`modules/rh/app/helpers/BirthdayPoster.php` (146–195, 319–370),
`modules/rh/app/models/Announcement.php` (165–172),
`modules/rh/app/models/Survey.php` (337–341),
`modules/manutencao/pages/equipment_label.php` (66–74),
`modules/meu/pages/agenda.php` (42), `N/Https.php` (112),
`core/controllers/admin_mail.php` (802), `N/Auth.php` (329–330, o
`hospital_id` da sessão), `N/Audit.php` (10–35), `N/Settings.php` (12–56),
`N/HtmlSanitizer.php` (192–199, `quickFilter`), `core/bootstrap.php`
(123–130, o autoloader), `deploy/vps/nginx/unificar.conf` (309–413, como o
Nginx serve `uploads/branding`), `scripts/anonimizar-copia.php` (283, 327) e,
no app novo, `nucleo/marca.ts`, `nucleo/documentos/paleta.ts`,
`nucleo/email/casca.ts`, `contextos/estatico.ts` (manifesto),
`rotas/publicas.ts` (`GET /marca`), `servidor.ts` (CSP), `nucleo/tradutor.ts`,
`web/src/marca.ts`, `Shell.tsx`, `Inicio.tsx`, `Entrar.tsx`,
`web/src/estilos/portal.css`, `web/src/menus.ts` e o
`packages/documentos/src/sanitizarCss.ts`.

### 1.2 O que já está portado

| O quê                                                                                              | Onde                                               | O que muda nesta etapa                                                                                       |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Leitura de parte das chaves `brand.*`, nome, nome curto, sobreposição por unidade (sem as imagens) | `nucleo/marca.ts` (`lerValoresMarca`)              | todas as 44 chaves; a unidade com as 7 chaves (logos e favicon incluídos)                                    |
| Paleta clara, topo, cor sólida do topo, conta de cor                                               | `nucleo/marca.ts` (`paletaClara`, `corDeTexto`, …) | a conta vai para o módulo único (§3.3); entra a paleta escura e o CSS completo (AP13, AP14)                  |
| Paleta de impressão                                                                                | `nucleo/documentos/paleta.ts` (cópia da conta)     | passa a usar o módulo único                                                                                  |
| Casca do e-mail com a marca                                                                        | `nucleo/email/casca.ts`                            | passa a usar o módulo único (sem mudar a saída: o diferencial da casca continua igual)                       |
| `GET /marca` (público) e `/me` com `marca`                                                         | `rotas/publicas.ts`, `rotas/conta.ts`              | ganham logo, entrada, página inicial e modo do tema (contratos em §8)                                        |
| Manifesto `{BASE}/manifest.webmanifest`                                                            | `contextos/estatico.ts`                            | ícone do favicon/logo enviado, quando houver (XA17)                                                          |
| Shell (topo, menu lateral, menu do usuário) e Início no formato "cartões"                          | `Shell.tsx`, `Inicio.tsx`                          | logo no topo, alternador de tema, menu recolhível/ícones, os três formatos, colunas, saudação, mural, Moodle |
| Variáveis aplicadas por CSSOM (`style.setProperty` no `<html>`)                                    | `web/src/marca.ts`                                 | trocadas por folhas servidas pelo app (XA5): o valor inline venceria a regra do tema escuro                  |
| Filtro do CSS livre (`sanitizarCss`, `cssMudaria`)                                                 | `packages/documentos/src/sanitizarCss.ts`          | usado como está, no servidor (gravar e servir) e na prévia                                                   |
| Parte do `app.css` (topo, menu, conteúdo, cartões)                                                 | `web/src/estilos/portal.css`                       | entra o resto (§3.6)                                                                                         |

### 1.3 O que fica para outras etapas (deixar o encaixe)

- **Aviso de migração pendente** no topo (`V/layout.php:215-224`): etapa 3.
- **E-mail › Layout** (a tela da casca, `admin_mail.php`) e o selo de
  contraste dela (`admin_mail.php:802`): etapa 3. Ela usa o módulo único
  (§3.3) e o componente de pré-visualização desta etapa (§3.2).
- **Cartaz de aniversário** (RH13) e **comunicados/pesquisas** (RH10): etapa 6. **Etiqueta de equipamento** (MAN2): etapa 7. **Agenda do Meu espaço**
  (MEU1): etapa 8. Todos importam o módulo único; esta etapa entrega a
  herança `birthday`/`label` → `print` → marca (AP10) e a paleta de impressão
  (AP11) com testes.
- **Tradutor**: a rota pública `/index.php` é da etapa 11; esta etapa
  acrescenta os padrões do núcleo da aparência (§3.9).
- **Nginx e `deploy/vps`** (o cabeçalho de segurança dos SVG em
  `uploads/branding`, a visão de `settings`, os GRANT de `brand_themes` e a
  CSP depois da virada): ajustes descritos em §3.7 e §3.8, feitos na etapa
  Publicar desta frente e aplicados de uma vez na etapa 11.

---

## 2. Requisitos

### A. Chaves, leitura e catálogos

- **AP1** Chaves `brand.<chave>` em `settings` (`N/Branding.php:26-80`), 44
  ao todo, com os padrões: `name` "", `short_name` "", `logo` "",
  `logo_light` "", `favicon` "", `login_bg` "", `login_message` "",
  `primary` "#0d5c8f", `accent` "#0f9d8f", `topbar_style` "gradient",
  `topbar_bg` "", `sidebar_bg` "#ffffff", `sidebar_text` "#495057",
  `body_bg` "#f4f6f9", `font` "system", `radius` "8", `density` "normal",
  `sidebar_width` "248", `topbar_height` "56", `font_size` "16", `shadow`
  "suave", `sidebar_mode` "fixo", `success` "#198754", `warning` "#ffc107",
  `danger` "#dc3545", `info` "#0dcaf0", `theme_mode` "claro",
  `theme_toggle` "0", `dark_body_bg` "#0f172a", `dark_sidebar_bg`
  "#111827", `dark_primary` "", `home_greeting` "1", `home_title` "",
  `home_subtitle` "", `home_layout` "cartoes", `home_columns` "4",
  `home_show_desc` "1", `home_show_icons` "1", `home_message` "",
  `home_message_tone` "info", `login_layout` "centralizado",
  `login_card_width` "420", `login_footer` "", `custom_css` "". A ordem é a
  da lista (ela dá a ordem do arquivo exportado, AP58). Valor gravado nulo ou
  vazio = o padrão (`N/Branding.php:252-258`). Gravar "vazio" grava `NULL`
  na linha, que continua existindo (`N/Settings.php:25-35`; AP40).
  Chaves soltas a mais: `brand.preset` (tema pronto aplicado, AP56),
  `brand.theme_id` (tema salvo em uso, AP52), `brand.unit.<id>.<chave>`
  (AP3) e `org_name` (AP2).
- **AP2** Nome da organização (`N/Branding.php:287-299`): `brand.name` →
  `settings.org_name` aparado → `app.name` aparado → "Portal Corporativo".
  Nome curto (`:302-305`): `short_name` ou o nome. Ao gravar `name` não
  vazio, `org_name` recebe o mesmo valor (`:869-875`). (Já portado em
  `carregarMarca`, com `APP_NAME` no lugar de `app.name`.)
- **AP3** Sobreposição por unidade (`N/Branding.php:188-269`): as chaves
  `name`, `short_name`, `logo`, `logo_light`, `favicon`, `primary` e `accent`
  de `brand.unit.<unidade>.<chave>` (não nulas e não vazias) vencem as do
  portal, **só** quando há mais de uma unidade ativa em `doc_hospitals`
  (`deleted_at IS NULL AND is_active = 1`; tabela ausente = uma unidade só).
  A unidade é a da sessão, e a sessão sempre recebe
  `settings.default_hospital_id` (padrão "1") no login (`N/Auth.php:329`):
  na prática, a sobreposição da unidade padrão vale para todo mundo que
  entrou, e a tela de entrada (sem sessão) mostra o portal. Ver PDA2 e PDA9.
- **AP4** Catálogos com os rótulos exatos da tela (`N/Branding.php:83-160`):
  fontes (`system` "Padrão do sistema", `inter` "Inter / Segoe", `roboto`
  "Roboto", `opensans` "Open Sans", `lato` "Lato", `nunito` "Nunito"
  — pilha `'Nunito Sans', Nunito, …` —, `georgia` "Georgia (serifada)", cada
  uma com a pilha CSS); densidades (`compact` "Compacta" 0.85, `normal`
  "Normal" 1, `comfortable` "Confortável" 1.15); sombras (`nenhuma` "Sem
  sombra", `suave` "Suave", `destacada` "Destacada", com os três valores
  `card`/`topbar`/`hover`); menu lateral (`fixo` "Sempre aberto (padrão)",
  `recolhivel` "Aberto, com botão para recolher em ícones", `icones` "Só
  ícones, abre ao passar o mouse"); modo (`claro` "Sempre claro", `escuro`
  "Sempre escuro", `auto` "Seguir o aparelho de cada pessoa"); página
  inicial (`cartoes` "Cartões com descrição", `lista` "Lista compacta (uma
  linha por módulo)", `mosaico` "Mosaico de ícones grandes"); colunas (`2`,
  `3`, `4`, `6` "N por linha"); tons do mural (`info` "Informação (azul
  claro)", `primary` "Cor da marca", `success` "Positivo (verde)", `warning`
  "Atenção (amarelo)", `neutro` "Neutro (cinza)"); entrada (`centralizado`
  "Cartão centralizado", `lado_a_lado` "Imagem de um lado, formulário do
  outro"); estados (`success` "Sucesso / conforme", `warning` "Alerta /
  atenção", `danger` "Erro / vencido", `info` "Informação"); topo
  (`gradient` "Degradê da cor primária", `solid` "Cor sólida", `dark`
  "Escura (grafite)", `light` "Clara (branca)").
- **AP5** Temas prontos (`N/Branding.php:163-174`): `padrao` "Azul
  institucional", `saude` "Verde saúde", `teal` "Teal moderno", `indigo`
  "Índigo", `bordo` "Bordô", `grafite` "Grafite (escuro)", `contrast` "Alto
  contraste", cada um com `primary`, `accent`, `topbar_style`, `sidebar_bg`,
  `sidebar_text` e `body_bg` (os valores do código). Servem só para semear
  os temas salvos (AP49).

### B. Tokens: a conta (módulo TS único)

- **AP6** Normalização (`N/Tokens.php:61-121`): `isColor` = `#abc` ou
  `#aabbcc` depois de aparar; `color(v, reserva)` = minúsculas com 6 dígitos,
  inválida → a reserva (nunca o texto original); `int(v, min, max, padrão)`
  = texto vazio → padrão, `(int)` igual a 0 sem ser numérico → padrão, senão
  preso à faixa; `choice` = só valores da lista (aparado); `flag` = "1" para
  `1/true/on/sim` (sem diferenciar maiúsculas), senão "0"; `text(v, max)` =
  sem etiquetas, CR/LF/TAB viram espaço, aparado, até `max` caracteres.
- **AP7** Matemática de cor (`N/Tokens.php:127-209`): `rgb` com reserva
  `0d5c8f` para texto inválido; `rgbTriplet` "r, g, b"; `shade(hex, f)` =
  cada canal anda `|f|` até 255 (f > 0) ou 0 (f ≤ 0), `round()` do PHP (meio
  para longe do zero); `mix(a, b, p)` com `p` preso a [0, 1]; luminância e
  razão de contraste da WCAG 2.1; `contrastColor` = "#1f2937" ou "#ffffff",
  escolhida pela **razão** contra cada uma (o empate fica com o branco);
  `isDark` = `contrastColor` é branco.
- **AP8** Clarear até o contraste: a paleta usa o `Branding::lightenFor`
  (`N/Branding.php:689-703`: passos **cumulativos** de 8% — para cima sobre
  fundo escuro, para baixo sobre claro —, até 22 voltas, devolve a cor que
  atingiu o alvo ou a última tentada). Existe um segundo `Tokens::lightenFor`
  (`N/Tokens.php:216-230`: passos de `i·5%` a partir da original, 20 voltas,
  cai em "#ffffff"/"#1f2937") que **nenhum código chama**; ele não é portado
  (registrado aqui para ninguém "unificar" os dois e mudar as cores).
- **AP9** Relatório de contraste (`N/Tokens.php:247-270`), o mesmo do selo
  na tela (`A/contrast.js:50-62`): frente inválida → "#000000", fundo
  inválido → "#ffffff"; `ratio` com 2 casas; `texto` com 1 casa e vírgula +
  ":1" (ex.: "4,5:1"); `aa` ≥ 4,5, `aa_large` ≥ 3, `aaa` ≥ 7; `nivel` "ok"
  (AA), "aviso" (só texto grande) ou "erro"; `resumo` "AAA", "AA", "AA só em
  texto grande" ou "não legível". O selo (`A/contrast.js:64-116`): classe
  `text-bg-success`/`warning`/`danger`, ícone `bi-check-lg`/
  `bi-exclamation-triangle`/`bi-x-lg`, texto "<texto> · <resumo>", `title`
  com as três frases do arquivo; os pares vêm de `data-contraste="a|b"` (nome
  de campo ou cor com `#`); campo vazio apaga o selo; atualiza em `input` e
  `change`. A paridade servidor × tela é o `scripts/test_contraste.php` (18
  pares escolhidos e 200 sorteados com semente 20260915, tolerância 0,011 na
  razão e igualdade de `nivel`, `resumo` e `texto`).
- **AP10** Herança (`N/Tokens.php:39-44, 285-321`): `resolve(escopo, chave,
próprio)` devolve o próprio aparado se não vazio; senão sobe: `mail` e
  `print` vão **direto** à marca (as chaves `mail.*` e `print.*` de
  `settings` não são lidas por essa subida); `birthday` e `label` leem
  `print.<chave>` antes da marca; teto de 5 voltas. A marca (`brand`):
  `primary`, `accent`, `body_bg` e `radius` como gravados (sem normalizar),
  `text` "#212529", `surface` "#ffffff", `font` a pilha da fonte; outra
  chave, `Branding::get`.
- **AP11** Paleta de impressão (`N/Tokens.php:331-348`): `primary` e `text`
  do `override` (normalizados) ou herdados de `print` (sem normalizar: a
  reserva entra como está gravada), `surface` do `override` ou "#ffffff",
  `on_primary` = `contrastColor(primary)`, `muted` = `mix(text, surface,
.45)`, `border` = `mix(text, surface, .85)`, `font` do `override` ou
  herdada. Já portada em `paleta.ts` (por cópia); passa a sair do módulo
  único.
- **AP12** Quem herda os Tokens: a casca do e-mail (`N/MailTemplate.php:98-152,
183`: `int`, `color`, `resolve('mail', …)`, `contrastColor`; NC27/NC28 do
  núcleo), o papel (`N/DocLayout.php:488`), o cartaz de aniversário
  (`BirthdayPoster.php:146-195, 319-320`: `color`, `resolve('birthday',
'primary', accent)`, `contrastColor`), os comunicados (`Announcement.php:170-172`:
  `color(danger)`, `color(success)`, `resolve('mail', 'primary')`), as
  pesquisas (`Survey.php:340-341`: `color(accent, '#6610f2')`,
  `mix(resolve('mail', 'text'), '#ffffff', .45)`), a etiqueta
  (`equipment_label.php:66-74`: `printPalette` e o logo), a agenda do Meu
  espaço (`agenda.php:42`), o HSTS (`N/Https.php:112`) e o selo da casca
  (`admin_mail.php:802`). Todos passam a importar o **módulo único** (§3.3):
  esta etapa troca os usos já portados (`marca.ts`, `paleta.ts`, `casca.ts`)
  e entrega a herança e a paleta de impressão prontas para as etapas 6, 7 e 8.

### C. Paleta, variáveis CSS e tema

- **AP13** Paleta (`N/Branding.php:519-672`). **Clara** (já portada,
  `paletaClara`, conferida pelo diferencial `menu-e-marca`). **Escura**, com
  as mesmas chaves: fundo `dark_body_bg`; menu `dark_sidebar_bg`; primária =
  `dark_primary` se válida, senão `lightenFor(primary, fundo)`; destaque =
  `lightenFor(accent, fundo)`; texto do menu "#cbd5e1"; superfície =
  `shade(fundo, .10)`; texto pela escuridão do fundo ("#e5e7eb" ou
  "#212529"); apoio "#9aa4b2"; borda "rgba(255,255,255,.14)";
  `primary-dark` `shade(+.18)`, `primary-light` `shade(-.25)`,
  `primary-soft` "rgba(r, g, b,.16)"; `surface-2` `shade(fundo, .18)`;
  estados = `lightenFor(cor, fundo, 4.0)`, `-soft` "rgba(…,.18)", `-text` =
  `lightenFor(cor, fundo, 4.5)`; `--bs-light` `shade(fundo, .22)`;
  `--bs-dark` "#e5e7eb"; links `shade(+.10)`/`shade(+.30)`;
  `--bs-secondary-bg` `shade(fundo, .14)`, `--bs-tertiary-bg`
  `shade(fundo, .10)`; topo no escuro: estilo `light` vira `dark` e a base
  escurece `shade(-.10)`; o ícone do botão de menu (`--bs-navbar-toggler-icon-bg`)
  com o traço na cor do texto do topo. Números presos às faixas: cantos
  0..24, menu 180..360, topo 44..88, letra 13..20, cartão da entrada
  340..620 (`(int)` do PHP).
- **AP14** Bloco de variáveis (`N/Branding.php:480-507`): `:root{…}` com a
  paleta escura se o modo é `escuro`, senão a clara; modo `auto` acrescenta
  `@media (prefers-color-scheme: dark){ :root:not([data-portal-theme="claro"]){ escura } }`;
  com o alternador ligado **ou** modo `auto`, acrescenta
  `:root[data-portal-theme="escuro"]{ escura }` e
  `:root[data-portal-theme="claro"]{ clara }`, nessa ordem (a escolha da
  pessoa vence o aparelho, que vence o padrão); fundo da entrada enviado →
  `body.portal-bare{background-image:linear-gradient(rgba(0,0,0,.45),rgba(0,0,0,.45)),url('<fundo>');background-size:cover;background-position:center;}`.
  Cada variável numa linha `    --nome: valor;`. O diferencial compara este
  texto byte a byte (§7.1), com a URL do fundo à parte (XA2).
- **AP15** Topo (`N/Branding.php:409-463, 799-811`): `topbarIsDark` (light
  → falso, dark → verdadeiro, senão a escuridão de `topbar_bg` ou da
  primária, como gravadas), fundo, texto e cor sólida (theme-color) — já
  portados para o claro; o escuro conforme AP13.
- **AP16** Fonte (`N/Branding.php:368-402`): a pilha de cada chave vai para
  `--portal-font`; para `inter`, `roboto`, `opensans`, `lato` e `nunito` o
  PHP põe no `<head>` o CSS do Google Fonts (pesos `Inter 400;500;600;700`,
  `Roboto 400;500;700`, `Open Sans 400;600;700`, `Lato 400;700`, `Nunito
Sans 400;600;700`, `display=swap`), com `preconnect` para
  `fonts.googleapis.com` e `fonts.gstatic.com`; sem rede vale a reserva da
  pilha. No app: **fontes empacotadas** (XA1).
- **AP17** `<head>` (`N/Branding.php:347-362, 789-796`; `V/layout.php:22-41`):
  título "<tela> — <nome>"; favicon enviado → `<link rel="icon">` com o tipo
  pela extensão (`svg` → `image/svg+xml`, `ico` → `image/x-icon`, `jpg`/`jpeg`
  → `image/jpeg`, outro → `image/png`) e `<link rel="apple-touch-icon">`;
  `theme-color` = a cor sólida do topo; `mobile-web-app-capable`,
  `apple-mobile-web-app-capable`, `apple-mobile-web-app-title` = nome curto;
  `<link rel="manifest">`. (No app: o `index.html` e a troca pelo shell,
  XA5.)
- **AP18** Manifesto (`N/Branding.php:819-848`; `auth.php:56-61`): público,
  `application/manifest+json`, `Cache-Control: public, max-age=3600`, JSON
  com `name`, `short_name`, `start_url` e `scope` (o `index.php`), `display`
  "standalone", `background_color` = `body_bg` gravado (ou o padrão),
  `theme_color`, `lang` "pt-BR", `dir` "ltr" e, com favicon ou logo
  enviado, `icons` = um ícone com o tipo pela extensão, `sizes` "any" (SVG)
  ou "512x512", `purpose` "any". (Já portado com os ícones fixos do app,
  XA17.)
- **AP19** Antes da primeira pintura (`N/Branding.php:767-786`): com o
  alternador ligado, modo `auto` ou menu `recolhivel`, um trecho lê
  `localStorage` — `portalTema` ("escuro"/"claro") vira
  `data-portal-theme` no `<html>`; `portalMenu` "recolhido" vira
  `data-portal-sidebar="recolhido"` —, dentro de `try/catch`. As chaves do
  `localStorage` ficam as mesmas no app (mesma origem: a escolha feita no PHP
  continua valendo depois da virada).
- **AP20** Alternador do tema (`V/layout.php:15, 144-151`; `A/app.js:262-292`):
  com o alternador ligado ou modo `auto`, o menu do usuário ganha "Tema
  claro/escuro" (ícone `bi-circle-half`); o rótulo vira "Mudar para tema
  claro" (atributo `escuro`), "Mudar para tema escuro" (`claro`) ou fica
  "Tema claro/escuro" (sem atributo); o clique escolhe o oposto do atual (sem
  atributo, o oposto do `prefers-color-scheme`), grava em `localStorage` e
  avisa os gráficos (evento `portal:tema`). Vale só neste navegador.
- **AP21** Menu lateral (`V/layout.php:14, 18, 181-187`; `A/app.js:294-321`;
  `A/app.css:250-308`): modo diferente de `fixo` vira
  `data-portal-sidebar-mode` no `<html>`; `recolhivel` mostra o botão
  "recolher" (`aria-label` "Recolher menu"/"Expandir menu", chevrons
  esquerda/direita), grava `portalMenu` ("aberto"/"recolhido") e manda um
  `resize` 200 ms depois (gráficos); `icones` mostra só os ícones e abre ao
  passar o mouse ou ao receber o foco; a largura recolhida é
  `--portal-sidebar-w-min` (64px); no celular o menu continua deslizando.
- **AP22** Logo no topo (`V/layout.php:11, 57-65`; `N/Branding.php:307-327`):
  topo escuro → `logo_light` (ou, sem ele, o `logo`); topo claro → `logo`;
  com logo: `<img class="portal-brand-logo" alt="<nome>">` e o nome em
  `visually-hidden`; sem logo: ícone `bi-grid-3x3-gap-fill` e o nome curto.
  `data-bs-theme` do topo = `dark`/`light` por `topbarIsDark`.
- **AP23** Cores para gráficos (`A/app.js:15-55`, `PortalTheme`): `primary`,
  `accent`, os quatro estados, `text`, `muted`, `surface`, `border`/`grid`
  lidos das variáveis computadas; paleta categórica `[primary, accent,
success, warning, danger, info, primary-light, muted]`; padrões do Chart.js
  (cor do texto, da grade e a fonte do corpo); releitura no evento
  `portal:tema`.
- **AP24** O CSS do portal segue a marca (`A/app.css`): variáveis de reserva
  em `:root` (9-52), Bootstrap reapontado para a marca e os estados
  (458-710: botões, selos, alertas, tabelas, progresso, superfícies no
  escuro), modos do menu (250-308), entrada (317-391), formatos da página
  inicial (426-456), impressão sempre clara (710-735). O que falta no
  `portal.css` está em §3.6.

### D. Entrada

- **AP25** Entrada com a marca (`V/bare.php`, `N/Layout.php:118-121`; vale
  para entrada, 2FA, "esqueci a senha", redefinição e erros sem sessão):
  título "<tela> — <nome>"; logo (`logoUrl`) com `alt` = nome, ou o ícone
  `bi-grid-3x3-gap-fill`; nome; mensagem (`login_message`); layout
  `lado_a_lado` só com fundo enviado (senão centralizado), com a imagem na
  coluna visual (nome e mensagem sobre ela) e o formulário na coluna do
  painel; rodapé (`login_footer`) dentro do cartão (lado a lado) ou abaixo
  dele com largura `min(var(--portal-login-card-w), 94vw)` (centralizado);
  sem fundo, o degradê da marca (`A/app.css:318-321`). A tela de entrada
  usa a marca do portal, sem unidade (AP3).

### E. Página inicial

- **AP26** Saudação (`auth.php:482-488, 538-543`): com `home_greeting` "1",
  `<h1>` = `home_title` com `{nome}` → nome completo (como gravado) e
  `{primeiro_nome}` → o primeiro pedaço do nome aparado partido por **um**
  espaço; vazio → "Olá, <primeiro> 👋"; linha de apoio = `home_subtitle` ou
  "Escolha um módulo para começar.".
- **AP27** Mural (`auth.php:499-503, 545-550`): `home_message` não vazio
  depois de aparar → `<div class="alert <tom> portal-home-mural">` com o HTML
  gravado (já filtrado na gravação); tons `info` → `alert-info`, `primary` →
  `alert-primary`, `success`, `warning`, `neutro` → `alert-secondary`,
  desconhecido → `alert-info`. (No app, filtrado de novo ao ler, XA13.)
- **AP28** Sem módulos (`auth.php:552-556`): "Você ainda não tem acesso a
  nenhum módulo. Solicite a liberação ao administrador da plataforma." (Já
  portado.)
- **AP29** Formatos (`auth.php:490-535, 558-564`): linha `row g-3
portal-home portal-home-<formato>`; coluna `col-12` na lista, senão
  `col-12 col-sm-6 col-lg-<12/colunas>`; cartão `card portal-module-card`
  com ícone (`module-icon`, se `home_show_icons`), nome e descrição (se
  `home_show_desc` e não vazia); `lista`: uma linha com ícone, nome,
  descrição truncada e `bi-chevron-right`; `mosaico`: ícone grande e nome
  centralizados, sem descrição.
- **AP30** Cartão do Moodle (`auth.php:565-571`): com o Moodle ligado, um
  item a mais no mesmo formato, para `moodle.url`, ícone `bi-mortarboard`,
  nome `moodle.link_label` (padrão "Moodle"), descrição "Plataforma de
  ensino a distância.", com `target="_blank" rel="noopener"` e o ícone
  `bi-box-arrow-up-right`.
- **AP31** A página é "Início", sem menu lateral (`auth.php:574`); os
  módulos são os de `Modules::forUser` (já no `/me`: só os do app, na ordem
  da tabela `modules`).

### F. A tela de Aparência

- **AP32** Acesso (`admin.php:36-50`; `CA:78, 204, 944, 972, 1002, 1018,
1031, 1047, 1068`): toda ação é só do **administrador global**; quem não é
  recebe a recusa do `requireGlobalAdmin`. Menu da Administração:
  "Aparência", ícone `bi-palette`, entre "Configurações" e "Atualizações de
  banco" (`admin.php:69`). Título "Aparência" (`<h1>` com `bi-palette`).
- **AP33** Topo da tela (`CA:238-253`): "Restaurar padrão" com a caixa
  "manter imagens" (marcada) e a confirmação "Restaurar a identidade visual
  padrão?"; o parágrafo "As escolhas abaixo valem para todo o sistema — …".
- **AP34** Identidade (`CA:464-484`): "Nome da organização" (valor =
  `brand.name` ou, vazio, o nome resolvido — AP2), ajuda "Aparece no título
  das páginas, nos e-mails e nos documentos."; "Nome curto (topo)"
  (placeholder "opcional"); "Mensagem da tela de login" (placeholder
  "opcional — ex.: Acesso restrito aos colaboradores"); `maxlength` 120, 120
  e 300.
- **AP35** Imagens (`CA:25-73, 486-507`): "Cada imagem pode ter até <X,X MB>
  (limite deste servidor)." (o menor entre 2 MB, `upload_max_filesize` e
  `post_max_size`, com uma casa e vírgula); quatro campos com rótulo, ajuda e
  `accept` exatos (logo e logo para fundo escuro: PNG, JPEG, GIF, WEBP, SVG;
  favicon: PNG, SVG, ICO; fundo: PNG, JPEG, WEBP); imagem gravada → miniatura
  (até 48×150 px) e a caixa "remover".
- **AP36** Cores da marca (`CA:216-235, 511-532`): cada cor = seletor +
  campo de texto (`pattern` de 3 ou 6 dígitos, `maxlength` 7; vazio aparece
  como "#ffffff"; os dois andam juntos, `CA:839-846`); selos de contraste nos
  pares `primary|body_bg`, `#212529|body_bg`, `sidebar_text|sidebar_bg` (nos
  dois campos do menu), estados `<estado>|body_bg`, `#e9ecef|dark_body_bg`;
  "Estilo do topo" (AP4); "Cor do topo (opcional)" (vazia aparece como a
  primária, ajuda "Vazio = usa a primária."; no app aparece VAZIA, com a
  primária no lugar do texto e no seletor, e o "Salvar" a manda vazia —
  XA36, revisão 2); os avisos de contraste do
  servidor (`CA:903-935`): pares menu (texto × fundo) e primária × fundo da
  área de trabalho, gravados e não vazios; razão < 3 → "<rótulo> quase some
  no fundo escolhido (contraste X.X:1; o mínimo legível é 4,5:1)."; < 4,5 →
  "<rótulo> está no limite da legibilidade (contraste X.X:1)." (a razão com
  **ponto**, `%.1f`); sem aviso, a caixa "O sistema calcula sozinho os tons
  de foco e a cor do texto sobre cada fundo, …".
- **AP37** Os outros cartões, com rótulos, ajudas e faixas exatos: "Cores de
  estado" (`CA:534-546`); "Tema claro e escuro" (`CA:548-579`: modo,
  "Deixar cada pessoa alternar o tema pelo menu do usuário", fundo e menu do
  escuro, "Cor primária no escuro" — vazia aparece como a primária, ajuda
  "Vazio = o sistema clareia a primária só o quanto for preciso."; no app
  aparece vazia, com a primária clareada no lugar do texto — XA36); "Tipografia
  e formas" (`CA:581-633`: fonte, densidade, sombras, letra 13..20 passo 1,
  cantos 0..24 passo 1, largura do menu 180..360 passo 4, altura do topo
  44..88 passo 2, o número ao lado de cada controle, `CA:849-854`); "Menu
  lateral" (`CA:635-648`); "Página inicial" (`CA:650-727`: formato, colunas,
  as três chaves com o campo oculto "0" antes, saudação com `{nome}` e
  `{primeiro_nome}`, linha de apoio, mural "Até 4 KB.", tom); "Tela de
  entrada" (`CA:729-754`: layout, largura do cartão 340..620 passo 10,
  rodapé); "CSS do administrador" (`CA:756-779`: selo "avançado", o texto de
  ajuda, o aviso de AP47, "Até 16 KB. …"); e a barra (`CA:781-795`): "Salvar
  aparência", "Exportar tema", "Importar tema" (arquivo `.json` enviado ao
  escolher), "Galeria de superfícies", "Ver o portal".
- **AP38** Pré-visualização (`CA:798-891`; `A/preview.js`;
  `V/appearance_preview.php`): a página de amostra em 1280×1000 reduzida a
  56% num quadro de 560 px de altura; "claro"/"escuro" e "atualizar";
  atualiza 350 ms depois de parar de digitar (150 ms em `change`); leva todos
  os campos menos `op`, `theme_file`, botões, arquivos e caixas desmarcadas;
  os valores passam por `normalizeAll` (AP42); esquema escuro → modo
  `escuro`, modo `auto` → `claro`; a amostra tem topo, menu com selo,
  quatro números, tabela, formulário, os quatro alertas, abas, barra de
  progresso e um gráfico com a paleta (AP23); o CSS livre filtrado entra
  depois dos ajustes da amostra; nada é gravado. A amostra usa o nome curto
  **salvo** e não o do formulário (PDA11).

### G. Gravação

- **AP39** Salvar (`CA:76-160`): na ordem — remoções marcadas, envios (cada
  falha vira "<rótulo>: <erro>"), `antes`, gravação, `depois`; auditoria
  `branding.save` com `{"alterados":[…],"valores":{chave:{"de","para"}}}` ou
  o texto "Identidade visual salva sem alterações"; avisos do CSS: enviado
  com mais de 16 384 caracteres → "o CSS tem X,X KB e o limite é 16 KB — só
  os primeiros 16 KB foram gravados." (caracteres/1024); senão, gravado vazio
  → "o CSS foi recusado inteiro pelo filtro de segurança (texto construído
  para escapar do filtro, como @import aninhado)."; senão, alterado pelo
  filtro → "o filtro de segurança alterou o CSS (remove @import, endereço
  externo e script, e desfaz escapes com barra invertida, como \: ou \" — um
  seletor ou um texto escrito assim pode ter mudado de sentido). Confira o
  texto gravado abaixo."; com avisos, "Aparência salva, mas: <avisos>"
  (aviso amarelo); sem, "Aparência salva." (verde). Volta à tela.
- **AP40** Validação campo a campo (`N/Branding.php:859-877, 895-942`), a
  única fronteira: só chaves conhecidas presentes no pedido; cores vazias →
  "" (= `NULL`, padrão), válidas → **minúsculas sem expandir** "#abc",
  inválidas → o valor atual (ou o padrão); listas fora do catálogo → o atual;
  `theme_toggle`, `home_greeting`, `home_show_desc`, `home_show_icons` → "1"
  só para "1", senão "0" (a tela manda um campo oculto "0" antes da caixa);
  `radius` 0..24, `sidebar_width` 180..360, `topbar_height` 44..88 (`(int)`,
  texto inválido = 0 e vai ao mínimo); `font_size` 13..20 e
  `login_card_width` 340..620 com 0 → 16 e 420; `name`, `short_name`,
  `home_title` até 120; `login_message` 300; `login_footer` 400;
  `home_subtitle` 200; `home_message` cortado em 4 000 e filtrado pelo
  `HtmlSanitizer::clean` (o mesmo dos comunicados); `custom_css` cortado
  (AP41) e filtrado pelo `CssSanitizer::clean`; caminhos de imagem nunca
  vêm do formulário (ficam como estão); outra chave, até 500. Tudo aparado
  antes. O "atual" vem de `Branding::all()`, **com** a sobreposição da
  unidade da sessão (PDA2).
- **AP41** Corte do CSS (`N/Branding.php:880-888`): até 16 384 caracteres; se
  passar, corta e recua até o último `}` dentro do corte (sem `}`, fica o
  corte).
- **AP42** Prévia (`N/Branding.php:951-965`): conjunto inteiro a partir dos
  padrões, cada chave presente normalizada contra o **padrão** (não contra o
  gravado); resultado vazio → o padrão; as imagens vêm do gravado.

### H. Imagens

- **AP43** Envio (`N/Branding.php:1000-1067`): campo desconhecido → "Campo de
  imagem desconhecido."; sem arquivo → nada; acima do limite do PHP ou do
  formulário → "Imagem maior que o limite de envio (<limite>)."; envio
  interrompido → "O envio foi interrompido; tente novamente."; outra falha →
  "Falha no envio da imagem."; acima de 2 MB → "Imagem maior que 2 MB.";
  tipo pelo **MIME real** (`mime_content_type`): PNG, JPEG, GIF, WEBP, SVG e,
  só no favicon, ICO (`image/x-icon` e `image/vnd.microsoft.icon`); outro →
  "Formato não aceito: envie PNG, JPG, GIF, WEBP ou SVG." (favicon:
  "…SVG/ICO."); SVG passa pela limpeza (AP45), recusado → "SVG inválido ou
  com conteúdo não permitido."; pasta `uploads/branding` (criada com 0755;
  falha → "Não foi possível criar a pasta de imagens."); nome
  `<campo>_<12 hex>.<ext>`; falha ao gravar → "Não foi possível gravar a
  imagem."; depois de gravar, apaga a imagem anterior e grava
  `brand.<campo>` = `uploads/branding/<nome>`. O fundo da entrada aceita
  qualquer um dos tipos acima no servidor (o `accept` da tela é só dica).
- **AP44** Remover (`N/Branding.php:1070-1078`): apaga o arquivo só se o
  caminho gravado começa com `uploads/branding/`; grava `NULL`.
- **AP45** Limpeza do SVG no PHP (`N/Branding.php:1081-1092`, até a U8 de
  23/12/2026): exige `<svg`; `HtmlSanitizer::quickFilter` e expressões
  regulares que tiram `script`, `foreignObject`, `iframe`, `use`, `image`, `a`
  (com fechamento) e os `on*` e `href`/`xlink:href` entre aspas. Era
  contornável (PDA1); hoje o PHP limpa por lista de permissões em
  `core/src/SvgSanitizer.php` (§6, "PDA1 depois da U8"). No app, lista de
  permissões (XA3).

### I. CSS livre do administrador

- **AP46** Servido como arquivo (`N/Branding.php:720-760`; `auth.php:39-53`;
  `index.php:47`): filtrado de novo **ao servir** (`clean` do gravado, com
  cache por pedido); versão = os 10 primeiros hexadecimais do SHA-256 do
  servido (vazio → sem `<link>`); `<link rel="stylesheet">` para
  `index.php?m=auth&a=brand_css&v=<versão>` em todas as páginas, inclusive a
  entrada; a rota é pública e liberada antes da troca obrigatória de senha,
  responde `text/css; charset=utf-8`, `nosniff`, e `Cache-Control: public,
max-age=604800` só quando a versão pedida é a atual (senão `no-store`); o
  corpo começa por "/* Administração > Aparência — CSS do administrador */".
- **AP47** Aviso ao abrir a tela (`N/Branding.php:734-737`; `CA:766-772`):
  quando o gravado aparado difere do servido, "O CSS gravado abaixo não passa
  inteiro pelo filtro de segurança atual: …".

### J. Temas salvos

- **AP48** Tabela ausente (`N/Themes.php:32-43`): sem `brand_themes`, a lista
  some e salvar devolve 0 ("Não foi possível salvar o tema.").
- **AP49** Semear ao abrir a tela (`N/Themes.php:223-247`; `CA:257`): com a
  tabela vazia, insere (`INSERT IGNORE`) os 7 temas prontos (AP5) com o
  nome = rótulo, a descrição "Tema pronto do sistema (<chave>)" e
  `values_json` = padrões + valores do tema, `is_snapshot` 0, sem autor.
- **AP50** Lista (`N/Themes.php:46-57`; `CA:255-381`): "Temas salvos" com a
  frase "Aplicar troca a aparência inteira — …"; os próprios (`is_snapshot`
  0, por `id` decrescente) em cartões com três bolinhas (`primary`,
  `accent`, `body_bg` do tema por `Tokens::color`, reserva "#cccccc"), nome
  (truncado, `title` com o nome), selo "em uso" (`brand.theme_id`, e o
  cartão destacado), descrição, "Aplicar" (desabilitado se em uso; confirma
  "Aplicar o tema '<nome>'? A aparência atual será guardada para desfazer."),
  ver (prévia em outra aba, `title` "Ver antes de aplicar"), excluir
  (confirma "Excluir o tema '<nome>'? A aparência em uso não muda."); sem
  próprios, "Nenhum tema salvo ainda."; com retornos, "Desfazer — N
  estado(s) guardado(s) automaticamente" abre a lista deles (bolinhas e
  nome; confirma "Voltar para esta aparência?") com "Cada vez que um tema é
  aplicado, a aparência anterior é guardada aqui. Ficam os N mais
  recentes.".
- **AP51** Salvar a aparência atual como tema (`N/Themes.php:84-118`;
  `CA:286-308, 1000-1013`): nome (obrigatório na tela, `maxlength` 80; vazio
  no servidor → "Tema dd/mm/aaaa hh:mm"), aparado e cortado em 80; nome
  repetido → "<nome até 74> (n)" a partir de 2, até 50 tentativas;
  descrição aparada até 255 ou `NULL`; `values_json` = `Branding::all()` em
  JSON sem escapar barras nem acentos; `created_by` = quem salvou; flash
  "Tema salvo. Ele guarda todos os valores de aparência que estão valendo
  agora." ou "Não foi possível salvar o tema.".
- **AP52** Aplicar (`N/Themes.php:143-184`; `CA:1016-1026`): tema inexistente
  → "Tema não encontrado."; valores vazios (JSON inválido ou sem chave
  conhecida) → "O tema está vazio ou corrompido."; antes de trocar, salva o
  estado atual como **retorno** ("Antes de \"<nome até 40>\" — dd/mm hh:mm",
  ou "Antes de o tema anterior — …" quando o nome aplicado já começa por
  "Antes de "; descrição "Gerado automaticamente para permitir desfazer.";
  `is_snapshot` 1) e **poda** os retornos além dos 5 mais recentes; grava o
  conjunto **completo** pela validação de AP40 (chave ausente no tema = o
  padrão; imagens não mudam, porque a validação mantém o atual);
  `applied_at` = agora; `brand.theme_id` = o id; auditoria
  `appearance.theme_apply` com `{"tema":"<nome>"}`, módulo `admin`; flash
  "Tema aplicado. A aparência anterior ficou guardada em \"Desfazer\".".
- **AP53** Excluir (`N/Themes.php:186-196`; `CA:1029-1038`): apaga a linha
  (inclusive um retorno); auditoria `appearance.theme_delete`, módulo
  `admin`, só se apagou; flash "Tema excluído. A aparência em uso não mudou."
  ou "Tema não encontrado.". `brand.theme_id` pode continuar apontando para
  o excluído (nenhum cartão fica "em uso").
- **AP54** Prévia de um tema (`CA:1045-1063`): a amostra (AP38) com os
  valores do tema normalizados (AP42), `auto` → `claro`, `X-Frame-Options:
SAMEORIGIN`; tema inexistente devia dar 404 "Tema não encontrado." (dá
  500, PDA3).
- **AP55** Renomear (`N/Themes.php:198-210`) existe no código mas **nenhuma
  tela ou rota** o chama: não é portado.

### K. Tema pronto e restaurar

- **AP56** `op=preset` (`N/Branding.php:968-978`; `CA:82-91`): aplica as cores
  de um tema pronto e grava `brand.preset`; auditoria `branding.preset`;
  flash "Tema aplicado. Ajuste o que quiser e salve." ou "Tema
  desconhecido.". A tela atual **não oferece** esse gesto (os prontos viraram
  temas salvos, AP49): não é portado (XA15).
- **AP57** Restaurar (`N/Branding.php:981-994`; `CA:93-98`): grava `NULL` em
  todas as 44 chaves e em `brand.preset`; sem "manter imagens", apaga os
  arquivos (AP44) antes; auditoria `branding.reset` com o texto "Identidade
  visual restaurada"; flash "Identidade visual restaurada para o padrão.".
  `brand.theme_id` não muda.

### L. Exportar e importar

- **AP58** Exportar (`CA:942-960`): JSON com `_formato`
  "tema-plataforma-unificada/1", `_gerado_em` (`date('c')`, -03:00) e as 40
  chaves sem as imagens, na ordem de AP1, com os valores em uso
  (`Branding::all()`); `Content-Disposition: attachment;
filename="tema-<nome em minúsculas, não alfanumérico → '-'>-<aaaa-mm-dd>.json"`;
  JSON identado com 4 espaços, sem escapar barras nem acentos.
- **AP59** Importar (`CA:100-103, 170-199`): sem arquivo ou com erro →
  "Nenhum arquivo de tema recebido."; acima de 256 KB → "Arquivo de tema
  inválido."; não é objeto JSON → "O arquivo não é um tema válido (JSON
  esperado)."; toda chave conhecida menos as imagens é gravada pela
  validação de AP40 — ausente ou não escalar = o padrão (o resultado não
  depende do que havia antes); auditoria `branding.import` "Tema importado
  de arquivo"; flash "Tema importado. As imagens (logotipo, favicon)
  continuam as desta instalação.". Não confere `_formato`.

### M. Identidade por unidade

- **AP60** Cartão "Identidade por unidade" (`CA:383-456`), só com mais de uma
  unidade ativa: acordeão com as unidades ativas por nome; selo "N
  personalização(ões)" ou "herda tudo do portal"; formulário com "Nome
  exibido" (120), "Cor primária" e "Cor de destaque" (vazias permitidas,
  `pattern`), com o valor do portal como placeholder; o texto "Em branco =
  usa o valor do portal (mostrado como sugestão no campo)." e a frase "O
  logotipo por unidade é enviado pela tela de cada unidade." — essa tela não
  existe (PDA8).
- **AP61** Gravar a unidade (`N/Branding.php:229-244`; `CA:1066-1081`):
  unidade ≤ 0 → "Unidade inválida."; cada chave das 7 presente no pedido é
  validada (AP40) contra a sobreposição atual e gravada (vazio → `NULL`,
  "herda do portal"); a unidade não é conferida contra `doc_hospitals`
  (PDA7); auditoria `appearance.unit_save` (entidade `doc_hospitals`, id da
  unidade, módulo `admin`); flash "Identidade da unidade salva. O que ficou
  em branco herda do portal.".

### N. Galeria de superfícies

- **AP62** Galeria (`V/surfaces.php`; `admin.php:1526-1530`): só o admin
  global, menu ativo "Aparência", título "Galeria de superfícies", botão
  "Voltar à Aparência"; "Cores em uso e legibilidade" (primária, destaque e
  os quatro estados como gravados, reserva "#cccccc", com o relatório de
  "texto sobre ela" e "ela sobre o fundo" contra `body_bg`); botões cheios e
  contornados, selos (incluindo `light` e `dark`), quatro alertas;
  formulário e tabela com linhas `table-warning`/`table-danger`; "Contrato
  do CSS livre" com as 8 classes estáveis (`.portal-topbar`,
  `.portal-sidebar`, `.portal-sidebar-nav`, `.portal-main`,
  `.portal-content`, `.portal-module-card`, `.portal-avisos`,
  `.portal-bare-card`) e as variáveis recomendadas.
- **AP63** Teste visual (`scripts/test_visual.mjs`): fotografa a galeria no
  claro e no escuro (atributo `data-portal-theme`) e a Aparência no claro,
  em 1400×1000, animações paradas, e compara pixel a pixel com
  `scripts/visual-ref/` (tolerância 8 por canal e 0,3% dos pixels). Muda de
  casa para o e2e do app (§7.4); a cena escura do PHP só escurece com o
  alternador ligado ou modo `auto` (PDA10).

### O. Permissões, auditoria, LGPD e endereços

- **AP64** Permissões por ação: todas as ações da Aparência, dos temas, da
  unidade, a prévia, a exportação e a galeria exigem o admin global
  (`admin.php:36-50` e cada função de `CA`); o CSS livre e o manifesto são
  públicos e passam mesmo com a troca de senha pendente (`index.php:47`); a
  página inicial exige sessão (`auth.php:148-151`).
- **AP65** Auditoria (`N/Audit.php:10-35`; `details` em JSON com
  `JSON_UNESCAPED_UNICODE`, barras escapadas): `branding.save`
  (`settings`, sem id, AP39), `branding.reset`, `branding.import`,
  `branding.preset` (todas **sem módulo**, PDA5), `appearance.theme_apply`
  (`brand_themes`, id, `{"tema":…}`, `admin`), `appearance.theme_delete`
  (`brand_themes`, id, `admin`), `appearance.unit_save` (`doc_hospitals`,
  id, `admin`). Salvar tema e remover/enviar imagem não auditam (o `save`
  que segue registra o caminho novo no de/para). Uma mudança grande de CSS
  perde a auditoria (PDA4).
- **AP66** Sem rotina, notificação nem e-mail nesta área. Nada pessoal no
  log: a tela não mostra o autor dos temas (`Themes::all` lê `users.name`
  sem usar, `N/Themes.php:51-52`; o app não lê, regra de ler só o que a
  tela mostra).
- **AP67** Endereços antigos do módulo (para o tradutor, §3.9):
  `index.php` e `?m=auth&a=portal` (início); `?m=admin&a=appearance`;
  `?m=admin&a=surfaces`; `?m=admin&a=theme_preview&id=<n>`;
  `?m=admin&a=appearance_export`; `?m=auth&a=brand_css&v=<versão>` e
  `?m=auth&a=manifest` (pedidos de recurso, não telas). As ações por POST
  (`appearance_save`, `appearance_preview`, `theme_save`, `theme_apply`,
  `theme_delete`, `appearance_unit_save`) não têm destino.

---

## 3. Superfície nova

### 3.1 API — `{BASE_PATH}/api/...`

Todas no contexto **autenticado** com `perm: ADMIN_GLOBAL` e `modulo:
'admin'` (auditoria com o módulo `admin`, XA7), salvo onde indicado. Corpos
e respostas pelos contratos de §8 (`Aparencia.*`).

| Método | Rota                           | Acesso       | Entrada → saída                                                                                                           | PHP                                          |
| ------ | ------------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| GET    | `/aparencia`                   | admin global | → `TelaAparencia` (valores do portal sem unidade, imagens, catálogos, avisos de contraste, aviso do CSS, limite de envio) | `appearance` (`CA:202-894`)                  |
| PUT    | `/aparencia`                   | admin global | `GravarAparencia` (JSON) → `ResultadoGravacao` (avisos)                                                                   | `appearance_save` op=save (`CA:124-160`)     |
| POST   | `/aparencia/imagens/:campo`    | admin global | multipart (1 arquivo, teto 2 MB) → `ResultadoImagem`                                                                      | `appearance_save` (envio, `CA:112-122`)      |
| DELETE | `/aparencia/imagens/:campo`    | admin global | → `ResultadoImagem`                                                                                                       | `appearance_save` (`remove_*`, `CA:105-110`) |
| POST   | `/aparencia/restaurar`         | admin global | `RestaurarAparencia` → `Ok`                                                                                               | op=reset (`CA:93-98`)                        |
| GET    | `/aparencia/exportar`          | admin global | → arquivo JSON (AP58)                                                                                                     | `appearance_export`                          |
| POST   | `/aparencia/importar`          | admin global | multipart (1 arquivo, teto 256 KB) → `Ok`                                                                                 | op=import (`CA:170-199`)                     |
| GET    | `/aparencia/temas`             | admin global | → `ListaTemas` (semeia a tabela vazia, AP49)                                                                              | `CA:257-381`                                 |
| POST   | `/aparencia/temas`             | admin global | `NovoTema` → `TemaCriado`                                                                                                 | `theme_save`                                 |
| POST   | `/aparencia/temas/:id/aplicar` | admin global | → `TemaAplicado` (id do retorno)                                                                                          | `theme_apply`                                |
| DELETE | `/aparencia/temas/:id`         | admin global | → `Ok`; inexistente → 404 "Tema não encontrado."                                                                          | `theme_delete`                               |
| GET    | `/aparencia/temas/:id/valores` | admin global | → `ValoresTema` normalizados (a prévia do tema); 404                                                                      | `theme_preview` (XA11)                       |
| GET    | `/aparencia/unidades`          | admin global | → `ListaUnidades` (vazia com uma unidade só)                                                                              | `CA:383-456`                                 |
| PUT    | `/aparencia/unidades/:id`      | admin global | `GravarUnidade` → `Ok`; unidade inexistente → 404 (XA12)                                                                  | `appearance_unit_save`                       |
| GET    | `/aparencia/galeria`           | admin global | → `Galeria` (cores e relatórios de contraste)                                                                             | `surfaces`                                   |

Fora do `/api` (contexto **estático**, sem o `no-store` da API, como o
manifesto; XA2, XA5):

| Método | Rota                              | Acesso                 | Resposta                                                                                                                                      | PHP                                  |
| ------ | --------------------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| GET    | `{BASE}/marca.css`                | público                | `text/css`: o bloco de AP14 (portal, sem unidade) + o `@font-face` da fonte escolhida (XA1); `no-cache` e ETag (XA30)                         | `Branding::cssVariables` no `<head>` |
| GET    | `{BASE}/marca-sessao.css`         | público (lê a sessão)  | o mesmo com a sobreposição da unidade da sessão (AP3); sem sessão, igual ao `marca.css`; `private, no-cache` e ETag (XA30)                    | idem, com a sessão                   |
| GET    | `{BASE}/css-livre.css?v=<versão>` | público                | o CSS livre filtrado ao servir (AP46), com o cabeçalho de comentário; cache longo só com a versão atual; sem versão, `no-cache` e ETag (XA30) | `brand_css`                          |
| GET    | `{BASE}/tema-inicial.js`          | público (arquivo fixo) | o trecho de AP19 como arquivo do build; `no-cache` e ETag                                                                                     | `Branding::bootScript`               |
| GET    | `{BASE}/manifest.webmanifest`     | público                | já existe; ícone enviado quando houver (XA17); `no-cache` e ETag (XA30)                                                                       | `manifest`                           |

E o que muda nas rotas que já existem: `GET {BASE}/api/publico/marca` e o
`/me` passam a trazer `MarcaDaTela` (§8): nome, nome curto, logos, favicon,
`topoEscuro`, cor do tema, modo e alternador, menu lateral, entrada
(mensagem, rodapé, layout, fundo) e, no `/me`, a página inicial (saudação,
mural já filtrado, formato, colunas, ícones, descrição) e a **versão** das
folhas (para o `<link>` trocar quando a marca muda). As variáveis deixam de
viajar no JSON (XA5).

Tetos explícitos (o PHP derruba só o pedido): corpo do `PUT /aparencia` até
64 KB; CSS livre até 16 384 caracteres **e** 65 535 bytes depois do corte (o
`TEXT` de `settings`); mural até 4 000 caracteres antes do filtro e 65 535
bytes depois; imagem até 2 MB; arquivo de tema até 256 KB; nome do tema 80,
descrição 255; no máximo 200 temas listados (a tabela não tem teto no PHP).

### 3.2 Rotas da web — `{BASE_PATH}/...`

| Rota                                 | Tela                                                                                        | Quem         |
| ------------------------------------ | ------------------------------------------------------------------------------------------- | ------------ |
| `/`                                  | Início com as opções da marca e o cartão do Moodle (AP26–AP31)                              | com sessão   |
| `/entrar`                            | entrada com logo, mensagem, rodapé, layout e fundo (AP25)                                   | sem sessão   |
| `/admin/aparencia`                   | a tela inteira (AP32–AP47, AP50–AP53, AP56–AP61) com a pré-visualização                     | admin global |
| `/admin/aparencia/amostra`           | a página de amostra (AP38), aberta no `<iframe>` da tela e na prévia de tema; fora do shell | admin global |
| `/admin/aparencia/temas/:id/amostra` | a amostra com os valores de um tema (AP54), em outra aba                                    | admin global |
| `/admin/aparencia/galeria`           | a galeria (AP62)                                                                            | admin global |

O menu da Administração (`web/src/menus.ts`) ganha "Aparência"
(`bi-palette`, chave `appearance`) na seção "Administração", só para o admin
global, na posição do PHP (a galeria marca o mesmo item). O componente de
pré-visualização (iframe + espera + coleta dos campos, o `PortalPreview`)
é genérico: a etapa 3 (E-mail › Layout) e a 6 (Aniversariantes) o usam.

### 3.3 O módulo TS único (Tokens) e os serviços

`packages/shared/src/aparencia/tokens.ts`, funções puras usadas pela API
(marca, casca, papel, cartaz, etiqueta) e pela tela (selo de contraste,
pré-visualização, galeria). Nomes:

| Função                                                                                              | PHP                                                                                                                                 |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `ehCor`, `cor`, `inteiro`, `escolha`, `marcador`, `textoSimples`                                    | `Tokens::isColor`, `color`, `int`, `choice`, `flag`, `text`                                                                         |
| `rgb`, `trinca`, `sombrear`, `misturar`, `luminancia`, `razaoDeContraste`, `corDeTexto`, `ehEscura` | `Tokens::rgb` … `isDark`                                                                                                            |
| `clarearAteContraste`                                                                               | `Branding::lightenFor` (AP8)                                                                                                        |
| `relatorioDeContraste`                                                                              | `Tokens::contrastReport` e `contrast.js` (AP9)                                                                                      |
| `resolverToken(escopo, chave, próprio, ler)`                                                        | `Tokens::resolve` (`ler` = leitor de `settings` injetado)                                                                           |
| `tokenDaMarca(chave, valores)`                                                                      | `Tokens::brand`                                                                                                                     |
| `paletaDeImpressao(valores, override, ler)`                                                         | `Tokens::printPalette`                                                                                                              |
| `paleta(valores, escuro)` e `cssDaMarca(valores, fundoUrl)`                                         | `Branding::palette` e `cssVariables` (AP13, AP14)                                                                                   |
| `fundoDoTopo`, `textoDoTopo`, `topoEscuro`, `corSolidaDoTopo`                                       | `Branding::topbar*` (AP15)                                                                                                          |
| `normalizarCampo`, `normalizarTudo`                                                                 | `Branding::normalizeField`, `normalizeAll` (AP40, AP42), sem os dois campos de HTML/CSS, que a API filtra com `packages/documentos` |

Serviços da API (`apps/api/src/nucleo/aparencia/`): `marca.ts` (leitura de
`settings` com e sem unidade — substitui o `nucleo/marca.ts`), `gravacao.ts`
(salvar, restaurar, importar, auditoria com de/para), `imagens.ts` (envio
pelo serviço de arquivos do núcleo com o perfil `branding`, MIME real,
limpeza do SVG, nome `<campo>_<12 hex>.<ext>`), `svg.ts` (XA3), `temas.ts`
(semear, salvar, aplicar com retorno e poda numa transação, excluir),
`unidades.ts`, `folhas.ts` (`marca.css`, `marca-sessao.css`,
`css-livre.css`, com a versão), e as rotas em `apps/api/src/rotas/aparencia.ts`.

### 3.4 Comandos das tarefas

Nenhum: a área não tem rotina no cron do PHP.

### 3.5 Configuração nova (`config.ts`, `.env.example`, sem segredo)

| Variável      | Padrão      | Para quê                                                                                                                                                                                                                                             |
| ------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UPLOADS_URL` | vazio       | onde o Nginx serve `uploads/` (logos, fundo, layouts, intranet), relativo à origem do app ou absoluto; substitui o `LEGACY_URL` nas imagens e na CSP (XA4). Vazio = `<LEGACY_URL>/uploads` (o mesmo de antes); no `webapp.env` da virada, `/uploads` |
| `UPLOADS_DIR` | (já existe) | a pasta física; as imagens da marca vão para `<UPLOADS_DIR>/branding`                                                                                                                                                                                |

### 3.6 Onde mora o código e o CSS que falta

- Contratos: `packages/shared/src/aparencia/` (§8); o módulo único:
  `packages/shared/src/aparencia/tokens.ts` (construção).
- API: `apps/api/src/nucleo/aparencia/`, `apps/api/src/rotas/aparencia.ts`,
  `contextos/estatico.ts` (as folhas).
- Web: `apps/web/src/paginas/admin/aparencia/` (tela, cartões, temas,
  unidade, galeria, amostra), `apps/web/src/componentes/PreVisualizacao.tsx`,
  `componentes/SeloDeContraste.tsx`, `apps/web/src/tema.ts` (alternador,
  menu recolhível, `PortalTheme`), `apps/web/public/tema-inicial.js`,
  `apps/web/public/fontes/` (copiadas das dependências no build, XA1).
- CSS que falta no `portal.css` (de `A/app.css`): as cores de estado e os
  componentes do Bootstrap reapontados (458-710), os modos do menu
  (250-308), a entrada em duas colunas e o rodapé (339-391), os formatos da
  página inicial e o mural (426-456), a impressão sempre clara (710-735) e
  as superfícies no escuro (705-709).

### 3.7 CSP, fontes e imagens

- `img-src`: troca `LEGACY_URL` por `UPLOADS_URL` (as pastas `layouts` e
  `intranet` continuam) e acrescenta `uploads/branding/` (logo, logo claro,
  favicon, fundo). Depois da virada a CSP **não lista o endereço do PHP**:
  as imagens saem do Nginx do próprio domínio pelo `UPLOADS_URL`. Pronto e
  testado nesta etapa (o `implantacao.test.ts` confere a CSP montada com
  `UPLOADS_URL`), aplicado no `webapp.env` da virada (etapa 11).
- `font-src 'self'` já basta: as fontes saem de `{BASE}/fontes/`.
- `style-src 'self'`: as folhas da marca e do CSS livre são arquivos do
  próprio app; a prévia aplica o CSS do formulário por folha construída
  (XA6).
- Nginx (etapa Publicar desta frente, aplicado na 11): no bloco só para os
  `.svg` de `uploads/branding/` em `deploy/vps/nginx/unificar.conf`
  (`location ~* ^/uploads/branding/([^/.][^/]*/)*[^/.][^/]*\.svg$`, o mesmo
  que a U8 usa), os SVG saem com
  `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`
  (repetindo os demais `add_header`, que o Nginx não herda), para que um SVG
  gravado pelo PHP antes da U8 de 23/12/2026 (PDA1) não rode script se for
  aberto direto.

### 3.8 Privilégios do banco planejados (para a etapa 11)

| Tabela / visão                  | Privilégio                                                                                                                                           | Por quê                                                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `settings`                      | `SELECT` (já existe)                                                                                                                                 | leitura da marca                                        |
| `unificar_webapp_configuracoes` | a visão passa a enxergar também `brand.%` e `org_name` (o `INSERT … ON DUPLICATE KEY UPDATE` de sempre)                                              | gravar a marca, a unidade, `brand.theme_id`, `org_name` |
| `brand_themes`                  | `SELECT(id,name,description,values_json,is_snapshot)`, `INSERT(name,description,values_json,is_snapshot,created_by)`, `UPDATE(applied_at)`, `DELETE` | lista, salvar, retorno, aplicar, poda e excluir         |
| `doc_hospitals`                 | `SELECT(id,name,is_active,deleted_at)` (hoje só `is_active,deleted_at`)                                                                              | lista das unidades no cartão                            |
| `audit_log`                     | `INSERT` (já existe)                                                                                                                                 | auditoria                                               |

Até lá, `brand_themes` entra em `webapp-privilegios.txt` com `-` (o
`usuario-do-banco.test.ts` exige toda tabela do schema listada).

`applied_at` só é **escrito** (no `SET` do `UPDATE` de aplicar): nenhuma
consulta do app o lê, então o `SELECT` por coluna não o inclui. O `INSERT`
cita só as cinco colunas do PHP (o `id`, o `created_at` e o `applied_at`
ficam com o padrão da tabela). As duas coisas são conferidas com um
usuário do banco que tem exatamente este GRANT (revisão 1, carga1-03 e
fid1-11; §16).

### 3.9 Endereços antigos (tradutor)

Acrescentados ao mapa do núcleo (`nucleo/tradutor.ts`, `mapaDoNucleo`):

| Endereço antigo                              | Destino no app                                                                                                                     | Exato |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `?m=auth&a=portal`                           | `{BASE}/`                                                                                                                          | sim   |
| `?m=admin&a=appearance`                      | `{BASE}/admin/aparencia`                                                                                                           | sim   |
| `?m=admin&a=surfaces`                        | `{BASE}/admin/aparencia/galeria`                                                                                                   | sim   |
| `?m=admin&a=theme_preview&id=<n>`            | `{BASE}/admin/aparencia/temas/<n>/amostra` (id inválido → sem destino)                                                             | sim   |
| `?m=admin&a=appearance_export`               | `{BASE}/admin/aparencia` (o download é um gesto)                                                                                   | não   |
| `?m=auth&a=brand_css…`, `?m=auth&a=manifest` | sem destino de tela; a rota pública da etapa 11 responde pelo recurso novo (`{BASE}/css-livre.css`, `{BASE}/manifest.webmanifest`) | —     |

---

## 4. Decisões do dono que tocam esta etapa

Padrões tomados por esta etapa, cada um num ponto só do código e marcado
como **padrão a confirmar pelo dono** (fácil de trocar: o lugar da troca
está em cada item):

1. **Fontes empacotadas, nunca Google Fonts nem outro CDN** (XA1) —
   _padrão a confirmar pelo dono_. O PHP
   entregava o IP e o horário de cada pessoa ao Google em toda página com
   uma das cinco fontes da web: divergência de LGPD. As fontes vêm das
   dependências `@fontsource/*` (§11), copiadas para `{BASE}/fontes/` no
   build; a folha da marca declara só a fonte escolhida. Trocar: a lista
   `FONTES_EMPACOTADAS` em `aparencia/catalogos.ts`. **No servidor (etapa
   API):** o `@font-face` sai de `fontesDaFolha` (`nucleo/aparencia/folhas.ts`)
   apontando para `{BASE}/fontes/<pacote>-<subconjunto>-<peso>-normal.woff2`;
   os arquivos chegam com a etapa Telas (até lá vale a pilha de reserva).
   **Na tela (etapa Telas):** os cinco pacotes instalados (§11); o plugin
   `fontesEmpacotadas` do `apps/web/vite.config.ts` copia os 30 `woff2` para
   `{BASE}/fontes/` (a lista vem de `arquivosDasFontes`, em
   `packages/shared/src/aparencia/fontes.ts`), fora do pré-cache do service
   worker; o e2e confere que nenhum pedido sai do domínio.
2. **CSS livre do administrador servido como arquivo, sob a CSP, filtrado
   pelo `sanitizarCss.ts`** (XA2), ao gravar e ao servir, como o PHP —
   _padrão a confirmar pelo dono_. Trocar: a rota da folha da marca (§3.1).
   **No servidor:** `GET {BASE}/css-livre.css` (`contextos/estatico.ts`, com
   `cssLivre`/`corpoDoCssLivre` de `nucleo/aparencia/folhas.ts`).
3. **Upload de SVG só depois de limpo por lista de permissões** (XA3) —
   _padrão a confirmar pelo dono_:
   elementos e atributos de desenho conhecidos, nenhum script, nenhum
   evento, nenhuma referência externa, nenhum DOCTYPE, entidade, prefixo de
   espaço de nomes ou instrução de processamento; o arquivo gravado é
   **reescrito** a partir do que foi lido (nunca o original). O que não
   passar é recusado com a mensagem do PHP. Se a revisão achar um furo que
   não dê para fechar, o padrão vira **recusar SVG** (uma constante,
   `SVG_ACEITO` em `aparencia/catalogos.ts`) e o dono decide. **No
   servidor:** `limparSvg` (`nucleo/aparencia/svg.ts`); o DOCTYPE público do
   SVG 1.1 **sem** subconjunto interno (o que o Illustrator exporta) é aceito
   e descartado, qualquer outro DOCTYPE recusa; elementos e atributos com
   prefixo de outro espaço de nomes (metadados do Inkscape) são descartados,
   não recusados. Recusa com "SVG inválido ou com conteúdo não permitido.";
   nada fica no disco.
4. **A CSP do Node deixa de listar o endereço do PHP para imagens depois da
   virada** (XA4, §3.7) — _padrão a confirmar pelo dono_: `UPLOADS_URL` no
   lugar do `LEGACY_URL`, pronto e documentado; até a virada, vazio = o
   endereço do PHP, como hoje. Trocar: a variável no `webapp.env`. **No
   servidor:** `UPLOADS_URL` em `config.ts` e no
   `deploy/vps/webapp/webapp.env.modelo` (vazio), `nucleo/uploads.ts`, a CSP
   em `servidor.ts` e a do papel em `nucleo/documentos/pagina.ts`.

Duas questões de regra de negócio ficam para o dono, com o comportamento do
PHP mantido: a sobreposição por unidade só alcança a unidade padrão (PDA9) e
o logo por unidade não tem tela (PDA8).

---

## 5. Divergências deliberadas

| #    | PHP                                                                                                                                                                                                                             | App                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Por quê                                                                                                                                                                              | Teste que prova                                                                                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XA1  | Fonte da web pelo Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`)                                                                                                                                                    | Fontes empacotadas em `{BASE}/fontes/`, `@font-face` só da escolhida, mesmos pesos (padrão a confirmar)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | LGPD: o PHP entregava o IP dos usuários a terceiro                                                                                                                                   | e2e: nenhum pedido fora do domínio com cada fonte; a fonte carrega                                                                                                                                |
| XA2  | CSS livre em `index.php?m=auth&a=brand_css`, relativo à raiz                                                                                                                                                                    | `{BASE}/css-livre.css`, mesmo filtro e mesma regra de cache; `url(uploads/…)` reescrito para `url(<UPLOADS_URL>/…)` ao servir; imagens só das pastas da CSP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Técnica: o arquivo sai de outro caminho; a CSP não tem `'self'` em `img-src`                                                                                                         | integração: cabeçalhos, versão, reescrita; e2e: a regra aplica                                                                                                                                    |
| XA3  | SVG limpo por expressões regulares (contornável, PDA1), até a U8 de 23/12/2026; hoje `core/src/SvgSanitizer.php` por lista de permissões (§6, "PDA1 depois da U8")                                                              | Lista de permissões sobre um leitor XML próprio, arquivo reescrito; recusa o resto (padrão a confirmar); o reescrito também tem o teto de 2 MB — escapar aspas e quebras pode crescer o arquivo até 6 vezes, e acima do teto o envio é recusado com "Imagem maior que 2 MB." (revisão 2, carga2-02)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Segurança: XSS armazenado ao abrir o SVG                                                                                                                                             | unidade: corpus de ataques (prefixo, entidade, CDATA, `use`, `style`); integração `aparencia-revisao2.test.ts` (carga2-02)                                                                        |
| XA4  | CSP do PHP inexistente; a do Node lista o `LEGACY_URL`                                                                                                                                                                          | `img-src` com `UPLOADS_URL` (`layouts`, `intranet`, `branding`), sem o endereço do PHP depois da virada                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Segurança e virada: sem PHP, nada aponta para ele                                                                                                                                    | `implantacao.test.ts`: a CSP montada                                                                                                                                                              |
| XA5  | Variáveis num `<style>` no `<head>` e o trecho de tema embutido                                                                                                                                                                 | Folhas `{BASE}/marca.css` (portal) e `marca-sessao.css` (com a unidade) e `{BASE}/tema-inicial.js`; nada inline, nada por `style.setProperty` no `<html>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | CSP sem `'unsafe-inline'`; o valor inline venceria a regra do tema escuro                                                                                                            | diferencial do texto (AP14); e2e: primeira pintura escura sem piscar                                                                                                                              |
| XA6  | Prévia renderizada pelo servidor (POST com CSRF)                                                                                                                                                                                | Calculada na tela com o mesmo módulo (`paleta`, `cssDaMarca`, `normalizarTudo`) e o CSS livre filtrado pelo `sanitizarCss`, aplicados por folha construída (`adoptedStyleSheets`); gráfico pelo componente de gráficos do app ou barras em SVG com a mesma paleta                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Técnica: CSP sem estilo inline; sem ida ao servidor a cada tecla; sem Chart.js de CDN                                                                                                | diferencial do módulo × PHP; e2e: a amostra muda ao digitar                                                                                                                                       |
| XA7  | `branding.save/reset/import/preset` auditados sem módulo (PDA5)                                                                                                                                                                 | Módulo `admin`, como as outras ações da tela                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Defeito puro: a auditoria filtrada por módulo não mostra                                                                                                                             | integração: `audit_log.module`                                                                                                                                                                    |
| XA8  | Mudança grande de CSS ou mural perde a auditoria em silêncio (PDA4)                                                                                                                                                             | O de/para dos campos longos (`custom_css`, `home_message`) é cortado com a marca "…(cortado)" para o JSON caber no `TEXT`; a lista de alterados vai inteira                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Defeito puro: perda silenciosa                                                                                                                                                       | integração: CSS de 48 KB de/para                                                                                                                                                                  |
| XA9  | A tela e as gravações leem a marca com a unidade da sessão; salvar copia a unidade sobre o portal (PDA2)                                                                                                                        | A tela, salvar, exportar e os temas leem o **portal** (unidade 0); a unidade só aparece no shell e no seu cartão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Defeito puro: perda de dado da identidade do portal                                                                                                                                  | integração: duas unidades, sobreposição na padrão                                                                                                                                                 |
| XA10 | Prévia de tema inexistente → 500 (PDA3)                                                                                                                                                                                         | 404 "Tema não encontrado."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Defeito puro                                                                                                                                                                         | integração                                                                                                                                                                                        |
| XA11 | `theme_preview` é uma página do servidor                                                                                                                                                                                        | `GET /aparencia/temas/:id/valores` + a amostra da web                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Técnica (XA6)                                                                                                                                                                        | e2e: prévia do tema em outra aba                                                                                                                                                                  |
| XA12 | Unidade inexistente aceita (grava chaves órfãs, PDA7)                                                                                                                                                                           | 404 "Unidade inválida." para unidade que não está ativa                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Defeito puro                                                                                                                                                                         | integração                                                                                                                                                                                        |
| XA13 | Mural filtrado só ao gravar                                                                                                                                                                                                     | Filtrado ao gravar e de novo ao ler (`sanitizarHtml`), como o CSS; ao ler, os links do formato antigo trocados pelo destino no app no atributo `href` da árvore já filtrada, com `<` e `>` escapados nos atributos (`sanitizarHtmlTrocandoLinks`; revisão 2, seg2-01: a troca por expressão regular sobre o HTML pronto fechava o atributo em que o link estava escrito como texto), e o link relativo (`./index.php`, `../`, `?m=…`) resolvido como no `/index.php` do PHP (web2-05)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Segurança: defesa contra HTML gravado por outro caminho                                                                                                                              | integração: HTML com script gravado direto no banco; integração e e2e `aparencia-revisao2` (seg2-01, web2-05)                                                                                     |
| XA14 | Sem teto no corpo; `TEXT` de `settings` como limite implícito                                                                                                                                                                   | Tetos de §3.1                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Regra dos portes: teto explícito                                                                                                                                                     | integração                                                                                                                                                                                        |
| XA15 | `op=preset` (sem gesto na tela) e `Themes::rename` (sem rota)                                                                                                                                                                   | Não portados                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Sem gesto, sem superfície                                                                                                                                                            | —                                                                                                                                                                                                 |
| XA16 | Teste visual em `scripts/test_visual.mjs`, cena escura sem efeito com o alternador desligado (PDA10)                                                                                                                            | e2e do app com referências novas; a cena escura liga o modo `escuro` no banco do teste                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Técnica e defeito do teste                                                                                                                                                           | o próprio e2e                                                                                                                                                                                     |
| XA17 | Manifesto sem ícone quando não há favicon nem logo                                                                                                                                                                              | Favicon ou logo enviado, senão os ícones do app (192, 512, maskable); `start_url`/`scope` = `{BASE}/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Técnica: o PWA precisa de ícone para instalar                                                                                                                                        | integração                                                                                                                                                                                        |
| XA18 | A amostra mostra o nome curto e as imagens salvos, e decide o `data-bs-theme` do topo por uma regra própria (PDA11)                                                                                                             | A amostra usa o nome do formulário e a mesma `topoEscuro` do shell                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Defeito puro                                                                                                                                                                         | unidade da amostra                                                                                                                                                                                |
| XA19 | O texto "O logotipo por unidade é enviado pela tela de cada unidade." (tela inexistente, PDA8)                                                                                                                                  | A frase sai; as 7 chaves continuam lidas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Defeito puro (texto falso)                                                                                                                                                           | e2e do cartão                                                                                                                                                                                     |
| XA20 | Enviar e remover imagem fazem parte do "Salvar"; o de/para do `branding.save` lê o "antes" depois do envio e registra "sem alterações"                                                                                          | Envio (`POST /aparencia/imagens/:campo`) e remoção (`DELETE`) são pedidos próprios, cada um auditado como `branding.save` (módulo `admin`) com o de/para da imagem; a anterior sai do disco só depois do commit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Técnica (a tela grava a imagem na hora) e defeito puro (auditoria que não diz o que mudou)                                                                                           | diferencial: envio e remoção                                                                                                                                                                      |
| XA21 | `org_name` recebe o nome que estava no cache do `Branding` antes da gravação (PDA12)                                                                                                                                            | `org_name` recebe o nome gravado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Defeito puro                                                                                                                                                                         | diferencial: salvar                                                                                                                                                                               |
| XA22 | `.portal-avisos` é a caixa dos avisos de canto                                                                                                                                                                                  | Avisos de canto em `.portal-avisos-canto`; `.portal-avisos` é a caixa dos avisos de tela do app (piloto)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Técnica: o nome já estava em uso (pendência do dono, §14.4)                                                                                                                          | —                                                                                                                                                                                                 |
| XA23 | Rótulo do menu recolhido ou de ícones some com `display: none` (PDA13)                                                                                                                                                          | O rótulo some só da vista; o link mantém o nome acessível                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Defeito puro (acessibilidade)                                                                                                                                                        | e2e do menu lateral                                                                                                                                                                               |
| XA24 | Início sem saudação fica sem título                                                                                                                                                                                             | `h1` "Início" só para o leitor de tela                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Acessibilidade (WCAG 2.4.6)                                                                                                                                                          | e2e do Início                                                                                                                                                                                     |
| XA25 | Com logotipo, o link do topo leva o nome no `alt` e no texto escondido (PDA14)                                                                                                                                                  | O `alt` do logotipo fica vazio e o nome vem só do texto escondido: o leitor diz o nome uma vez                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Defeito puro (acessibilidade)                                                                                                                                                        | e2e das imagens                                                                                                                                                                                   |
| XA26 | Sem teto no corpo: o CSS é cortado em 16 384 caracteres e o mural em 4 000, e o resto é gravado                                                                                                                                 | Teto de 1 MB no `PUT /aparencia` (`corpoGravacaoBytes`): até ele, corta e grava como o PHP (com o aviso do corte); acima, 413 "O formulário passa do limite de envio (1,0 MB): reduza o CSS ou o mural e salve de novo; nada foi gravado."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Técnica: um teto precisa existir; o de 64 KB recusava o formulário inteiro a partir de ~60 KB colados (fid1-01)                                                                      | `aparencia-revisao1.test.ts` (fid1-01)                                                                                                                                                            |
| XA27 | Cor fora do formato no pedido: o `normalizeField` mantém a anterior em silêncio                                                                                                                                                 | Mantém a anterior e avisa "&lt;rótulo&gt;: cor inválida, mantida a anterior." dentro de "Aparência salva, mas: …"; a tela marca o campo (`is-invalid`, `aria-invalid`, mensagem ligada), põe o foco nele e não envia                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Defeito puro: o que se digitou se perdia sem aviso (web1-01)                                                                                                                         | `aparencia-revisao1.test.ts` e e2e `aparencia-revisao1.spec.ts` (web1-01); diferencial de gravação                                                                                                |
| XA28 | Mural com `<img>` de outro endereço: o navegador de cada visitante busca a imagem lá (PDA17)                                                                                                                                    | A CSP (`img-src` só com as pastas do portal) não carrega a imagem, e a gravação avisa "o mural tem imagem de outro endereço, que não aparece no portal (por segurança e pela LGPD, só aparecem imagens enviadas ao próprio portal)."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Segurança e LGPD: o IP e o horário de quem abre o Início iam para terceiros (seg1-03)                                                                                                | `aparencia-revisao1.test.ts` (seg1-03)                                                                                                                                                            |
| XA29 | Campos de senha nativos: o atributo `value` não acompanha a digitação, e o CSS livre não tem como lê-la                                                                                                                         | Login, senha e código da entrada e da troca de senha sem controle do React (o atributo `value` nunca recebe o que se digita; o login desde a revisão 2, seg2-02) e, no CSS livre servido e na amostra, o seletor de atributo sobre `value` neutralizado (`semSeletorDeValor`: a regra continua, sem casar com nada), com as quebras de linha do navegador (CR, FF e CRLF viram LF antes da leitura e no texto servido: um CR fechava a string para o navegador e não para a leitura, e o `[value]` seguinte passava — seg2-02); o aviso "filtrado ao servir" compara só o filtro do PHP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Segurança: com campo controlado, `input[value$="a"]{background:url(…)}` vazava a senha tecla a tecla (seg1-01); com o CR, o CPF digitado no login ia para o log de pedidos (seg2-02) | e2e `aparencia-revisao1.spec.ts` (seg1-01), `shared/test/aparencia-revisao1.test.ts`, `aparencia-revisao1.test.ts`; e2e, integração e `shared/test/aparencia-revisao2.test.ts` (seg2-02)          |
| XA30 | Variáveis num `<style>` de cada página; manifesto com `Cache-Control: public, max-age=3600`                                                                                                                                     | ETag e 304 nas folhas, no manifesto e no trecho do tema (`marca.css`, manifesto e `tema-inicial.js` com `no-cache`; `marca-sessao.css` com `private, no-cache`; `css-livre.css` sem versão `no-cache`, da versão atual `public, max-age=604800`, de versão velha `no-store`); marca guardada na memória por `MARCA_CACHE_MS` (2 s; a gravação pela tela renova na hora) e teto por IP `RATE_LIMIT_ESTATICO_PER_MIN` (3 000/min)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Carga: as folhas vêm em toda página, e cada uma ia ao banco e baixava tudo de novo (carga1-02, carga1-06); o manifesto muda com a marca (fid1-06, só registro)                       | `aparencia-revisao1.test.ts` (carga1-02, carga1-06), `aparencia.test.ts`                                                                                                                          |
| XA31 | O 52º tema com o mesmo nome: o laço para em "(51)", o `INSERT` bate na chave única e a tela dá erro interno (PDA18)                                                                                                             | 422 "Não foi possível salvar o tema."                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Defeito puro (fid1-09)                                                                                                                                                               | `aparencia-revisao1.test.ts` (fid1-09)                                                                                                                                                            |
| XA32 | Cartão do Moodle com `rel="noopener"` e o nome só do texto visível (AP30)                                                                                                                                                       | `rel="noopener noreferrer"` e "(abre em outra aba)" escondido no nome acessível, nos três formatos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Privacidade (o Moodle não recebe o endereço de origem) e acessibilidade (WCAG 3.2.5); a revisão pediu o teste (fid1-10)                                                              | e2e `aparencia-revisao1.spec.ts` (fid1-10)                                                                                                                                                        |
| XA33 | Acessibilidade e contraste do shell e da Aparência (PDA19–PDA25); sair da tela com alterações perde tudo sem aviso                                                                                                              | Contraste ≥ 4,5:1 nos três temas na galeria (web1-03) e nas telas reais medidas na revisão 2 (web2-03: a entrada, as listas e a configuração de Documentos, o formulário com o botão marcado e a Aparência — selos de situação, selo claro do Bootstrap, botão contornado marcado, cabeçalho de tabela, link-botão); o texto dos alertas pela paleta (web2-01: o do tema só no escuro, o calculado contra o fundo suave no claro) e, desde a correção das correções (§18), a camada inteira pela paleta — texto secundário, código, botões contornados e link-botão misturam com o texto que contrasta com a superfície em que estão, e o título do menu com o texto que contrasta com o fundo do menu; os selos de contraste quebram dentro da coluna (web2-04); nome longo cortado com reticências e o botão do menu na tela (web1-04); "Importar tema" pelo teclado, com anel de foco (web1-05); o primeiro clique do alternador troca o tema, decidido pelo modo da paleta aplicada (web1-07, §18: também com tema claro e fundo escuro); logotipo da entrada com `alt=""` (web1-08); cabeçalhos de cartão como títulos (web1-09); campo da cor com os 7 caracteres à vista (web1-10); confirmação ao sair com alterações (web1-02) | Defeito puro (WCAG 1.3.1, 1.4.3, 1.4.10, 2.1.1, 2.4.7; perda do que não foi salvo)                                                                                                   | e2e `aparencia-revisao1.spec.ts`, um teste por id; e2e `aparencia-revisao2.spec.ts` (web2-01, web2-03, web2-04); e2e `aparencia-revisao3.spec.ts` (web2-01 e web1-07)                             |
| XA34 | SVG limpo por expressões regulares (PDA1), servido pelo Nginx sem CSP, até a U8 de 23/12/2026; hoje lista de permissões e o mesmo bloco do Nginx (§6, "PDA1 depois da U8")                                                      | Além de XA3: funções de CSS só de uma lista (cores, `url(#id)`, transformações, filtros), barra invertida recusada (fecha `\75rl(`), `image-set` e o resto recusados, CSS do SVG acima de 128 KB recusado, e o que o filtro teria de tirar recusa o arquivo; a conferência das funções lê o valor numa passada só (revisão 2, carga2-01: era quadrática — 100 KB de letras num atributo paravam o processo por 8 s); no Nginx, os SVG de `uploads/branding/` saem com `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` (vale também para os SVG que o PHP gravou)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Segurança (seg1-02: referência externa passava pelo filtro) e carga (carga1-01: um `<style>` de 2 MB levava ~21 s de CPU); carga (carga2-01)                                         | `unidade/aparencia-svg.test.ts`, `smoke-test.sh` (seção 5) no ensaio                                                                                                                              |
| XA35 | O CSS livre aceita `@font-face` com `unicode-range` (o `CssSanitizer::clean` só tira `@import`), servido também na entrada (PDA26)                                                                                              | `@font-face` sai do CSS livre servido e da amostra (`semFontFace`, `cssLivreParaServir`), inteira e em qualquer grafia; o gravado continua o do PHP (padrão a confirmar pelo dono, com §4 item 2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Segurança e LGPD: uma face por caractere aplicada ao login revelava os dígitos do CPF digitado no log de pedidos (seg2-03); as fontes da marca já vêm empacotadas (XA1)              | e2e e integração `aparencia-revisao2` (seg2-03), `shared/test/aparencia-revisao2.test.ts`                                                                                                         |
| XA36 | "Cor do topo" e "Cor primária no escuro" vazias aparecem com a primária e o "Salvar" a grava (PDA27): o escuro deixa de clarear a primária (links a 3,14:1, aba ativa a 2,5:1) e o topo deixa de acompanhar a troca da primária | A cor de `topbar_bg` ou `dark_primary` igual à primária vale como vazia (`corPropria`): na leitura (a paleta escura clareia, inclusive nos bancos já salvos pelo PHP), na tela (os campos aparecem vazios, com a cor efetiva no lugar do texto e no seletor) e na gravação (igual à primária do mesmo envio grava NULL)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Acessibilidade e uso: o contraste de 4,5:1 do escuro só valia com as chaves vazias (fid2-01, web2-02)                                                                                | e2e (gesto real: escolher "Sempre escuro" pela tela, salvar, medir; trocar só a primária), integração, diferencial `aparencia-tokens.test.ts` ("XA36") e `shared/test/aparencia-revisao2.test.ts` |

---

## 6. Defeitos do PHP achados

| #     | Defeito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Reprodução                                                                                                                                                                                                                                                                                                                                    | Destino                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PDA1  | **XSS armazenado por SVG** (`N/Branding.php:1081-1092`): a limpeza por expressões regulares não reconhece elemento com prefixo de espaço de nomes (`<s:script>` com `xmlns:s` = SVG) nem entidade de DTD que expande para `<script>`; o arquivo vai para `uploads/branding/*.svg`, que o Nginx serve como `image/svg+xml` sem CSP. Aberto direto (nova aba, link), o script roda na origem do portal, com a sessão de quem abriu. Exige o admin global para enviar                                                                                                                                                                                                                                                                                                                                                                                                                                                | `sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg"><s:script>document.title="XSS"</s:script></svg>')` devolve o texto intacto; servido e aberto no Chromium, o título vira "XSS". O mesmo com `<!DOCTYPE svg [<!ENTITY e "&#60;script …&#62;…">]><svg>&e;</svg>`. Em `<img>` (topo, favicon) não roda | **Corrigido no PHP em 23/12/2026** pela U8 ([correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-23122026)): `core/src/SvgSanitizer.php` (lista de permissões em DOM), `uploads/branding/.htaccess` e o bloco do Nginx desta etapa. No app: XA3 e o cabeçalho do Nginx (§3.7). O que ainda difere: nota abaixo da tabela                                                                                                                                   |
| PDA2  | **Salvar a Aparência copia a unidade padrão sobre o portal** (`CA:205, 127`; `N/Branding.php:246-269, 861-866`): com mais de uma unidade ativa e sobreposição na unidade padrão, a tela mostra o nome e as cores da unidade como se fossem do portal, e "Salvar" grava esses valores em `brand.*`; o de/para da auditoria compara `all()` com `all()` e registra "sem alterações". Exportar e salvar tema (inclusive o retorno automático) também levam a unidade                                                                                                                                                                                                                                                                                                                                                                                                                                                 | duas unidades ativas, `brand.name` "Portal Fictício", `brand.unit.1.name` "Unidade Norte", `brand.unit.1.primary` "#9d174d", sessão com `hospital_id` 1: `Branding::all()` mostra "Unidade Norte"/#9d174d e `Branding::save(...)` com esses valores deixa `brand.name` = "Unidade Norte" e `brand.primary` = "#9d174d"                        | Perda de dado de configuração (não clínica), só em instalação com várias unidades e sobreposição: **para o dono decidir se corrige no PHP**. No app: XA9                                                                                                                                                                                                                                                                                                                                       |
| PDA3  | **Prévia de tema inexistente dá erro interno** (`CA:1051`): `Layout::renderError` sem `use Core\Layout` no arquivo; o autoloader só carrega `Core\*`, e a classe global `Layout` não existe                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `GET index.php?m=admin&a=theme_preview&id=999` como admin global → 500 "Erro interno"                                                                                                                                                                                                                                                         | XA10                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| PDA4  | **Auditoria perdida em mudança grande de CSS** (`CA:135-137`; `N/Audit.php:18-34`): o de/para do `branding.save` leva o CSS antigo e o novo inteiros; com acentos ou símbolos o JSON passa dos 65 535 bytes do `audit_log.details` (`TEXT`), o `INSERT` falha no modo estrito e o `catch` só manda para o `error_log`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | salvar um CSS de 16 000 "€" e depois outro de 16 000 "™" (48 KB cada): as duas gravações acontecem e nenhuma linha `branding.save` nova aparece                                                                                                                                                                                               | XA8                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| PDA5  | **`branding.*` auditado sem módulo** (`CA:85, 95, 135, 197`): em `m=admin` não há `MODULE_SLUG`, e essas chamadas não passam o módulo (as de tema e unidade passam `admin`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | salvar a Aparência → `audit_log.module` `NULL`                                                                                                                                                                                                                                                                                                | XA7                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| PDA6  | **Aviso errado para CSS só de espaços** (`CA:139-151`): enviado " " (não vazio) e gravado vazio → "o CSS foi recusado inteiro pelo filtro de segurança (…)"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | leitura do código                                                                                                                                                                                                                                                                                                                             | No app, o aviso considera o enviado aparado                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| PDA7  | **Unidade inexistente aceita** (`CA:1071-1077`): qualquer inteiro positivo grava `brand.unit.<n>.*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `POST appearance_unit_save` com `unidade=999` → `brand.unit.999.name` gravado, auditoria `appearance.unit_save` 999                                                                                                                                                                                                                           | XA12                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| PDA8  | **Texto promete uma tela que não existe** (`CA:443-446`): "O logotipo por unidade é enviado pela tela de cada unidade." — nenhuma tela grava `brand.unit.<n>.logo`, `logo_light`, `favicon` ou `short_name`, que o `Branding` lê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | busca por `saveUnit`/`brand.unit` no repositório: só o cartão da Aparência (nome, primária, destaque)                                                                                                                                                                                                                                         | XA19; oferecer o logo por unidade é regra de negócio: **para o dono**                                                                                                                                                                                                                                                                                                                                                                                                                          |
| PDA9  | **A identidade por unidade só alcança a unidade padrão** (`N/Auth.php:329`): a sessão sempre recebe `default_hospital_id`; nada troca a unidade da sessão, então as outras unidades configuradas nunca aparecem para ninguém                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | busca por `$_SESSION['hospital_id'] =`: só o login                                                                                                                                                                                                                                                                                            | Regra de negócio: **comportamento do PHP mantido, para o dono**                                                                                                                                                                                                                                                                                                                                                                                                                                |
| PDA10 | **A cena escura do teste visual não escurece** (`scripts/test_visual.mjs:176`): o atributo `data-portal-theme="escuro"` só tem regra com o alternador ligado ou modo `auto` (AP14); num banco com os padrões, a "referência escura" é a clara                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | leitura do código e de AP14                                                                                                                                                                                                                                                                                                                   | XA16                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| PDA11 | **A amostra não mostra o que vai ser salvo** (`V/appearance_preview.php:50-52`): o nome curto e as imagens são os salvos (não os do formulário), e o `data-bs-theme` do topo ignora `topbar_style` `light`/`dark` (decide pela primária ou pelo fundo escuro), diferente do topo real (AP15)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | leitura do código                                                                                                                                                                                                                                                                                                                             | XA18                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| PDA12 | **`org_name` fica um passo atrás do nome** (`N/Branding.php:869-875`): `Branding::save()` copia `self::get('name')` para `org_name` antes do `self::forget()`, então lê o nome do cache de **antes** da gravação                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | banco sem `org_name`; salvar a Aparência com o nome "Hospital Fictício Central" → `org_name` continua ausente; salvar de novo → `org_name` = "Hospital Fictício Central"; trocar o nome para outro → `org_name` fica com o anterior (reproduzido pelo `aparencia-gravacao.test.ts`, primeiro e segundo gestos)                                | Dado de configuração (não clínico, não pessoal), corrige-se sozinho no salvar seguinte: não é urgente. No app: XA21                                                                                                                                                                                                                                                                                                                                                                            |
| PDA13 | **Menu recolhido sem nome para o leitor de tela** (`A/app.css:269-275`; `V/layout.php:199`): no modo "só ícones" e no recolhido, o rótulo do item leva `display: none` e o ícone é decorativo, então o link fica sem nome acessível (o leitor anuncia só "link"). Reprodução: `brand.sidebar_mode` = `icones`, abrir a Administração e pedir a árvore de acessibilidade do menu lateral (ou navegar com o NVDA/Orca)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| PDA14 | **Nome do portal repetido no link do topo** (`V/layout.php:57-60`): com logotipo enviado, o `<img>` tem `alt` com o nome e, ao lado, um `<span class="visually-hidden">` com o mesmo nome, então o leitor de tela anuncia o nome duas vezes no link do topo (o que leva ao Início). Reprodução: enviar um logotipo na Aparência e pedir o nome acessível de `.navbar-brand` (sai "Nome Nome")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Acessibilidade, sem perda de dado nem risco: não é urgente. No app: XA25                                                                                                                                                                                                                                                                      |
| PDA15 | **Um combinador `>` esvazia o CSS do administrador inteiro** (`N/CssSanitizer.php:71-81`, comentado no próprio PHP como comportamento herdado): o `clean` escapa `<` e `>` e, se escapou algo, devolve vazio; uma regra comum como `.portal-module-card > .card-body { … }` apaga todo o CSS livre, e a tela avisa "o CSS foi recusado inteiro pelo filtro de segurança (texto construído para escapar do filtro, como @import aninhado)" — mensagem enganosa para quem só usou um seletor de filho                                                                                                                                                                                                                                                                                                                                                                                                               | `php -r 'require "core/src/CssSanitizer.php"; var_dump(Core\CssSanitizer::clean(".a > h3 { color: red; }"));'` devolve `string(0) ""` (com `.a h3` devolve o texto); na tela, salvar esse CSS mostra o aviso e grava vazio. Visto na medição desta etapa: o CSS de 16 KB com `>` era descartado inteiro                                       | **Para o dono** (não urgente: perde-se o estilo, nada perigoso). O app faz igual (o `sanitizarCss` é o porte fiel, e a decisão 2 de §4 fixa esse filtro). Sugestão: com o CSS servido como arquivo (XA2), usar a regra do `cleanLayout` (escapa `<`, mantém `>`) em `folhas.ts`, `gravacao.ts` e na amostra; a troca muda o que é gravado e, sem prazo de retorno ao PHP (decisão do dono de 23/12/2026), pode entrar no app como correção de defeito, sem depender do PHP                     |
| PDA16 | **A tela da Aparência lista todos os temas, sem teto** (`N/Themes.php:46-57`, `CA:258`): com 5 000 temas salvos, cada abertura da tela gera 13,7 MB de HTML, leva 275 ms e usa 48,8 MB de memória, e todo gesto da tela (salvar, aplicar, excluir, importar) volta para ela                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | §15.6: `aparencia-medicoes.test.ts` com 5 000 temas, `GET index.php?m=admin&a=appearance` no `php -S` com o `memory_limit` da produção                                                                                                                                                                                                        | Não urgente (a produção tem poucos temas; com dezenas de milhares chegaria ao `memory_limit`). No app: teto de 200 próprios e 200 retornos na lista (§3.1), 30 KB e 13 ms com os mesmos 5 000                                                                                                                                                                                                                                                                                                  |
| PDA17 | **O mural leva o visitante a terceiros** (`auth.php:545-548`; `N/Branding.php:932`): o `HtmlSanitizer` deixa `<img src="https://…">` de qualquer endereço, e o PHP não tem CSP; cada abertura do Início faz o navegador de cada pessoa buscar a imagem lá, entregando o IP, o horário e o navegador de quem abriu (rastreio por pixel). Exige o admin global para gravar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Gravar o mural `<p>Aviso</p><img src="https://rastreio.example/pixel.png" alt="">` e abrir o Início: o pedido sai para o outro endereço a cada visita                                                                                                                                                                                         | **LGPD no PHP em produção: para o dono** (topo do relatório): conferir o mural gravado em produção (`SELECT setting_value FROM settings WHERE setting_key = 'brand.home_message'`, procurar `<img` com `http`). No app: XA28. Não corrigido no PHP                                                                                                                                                                                                                                             |
| PDA18 | **O 52º tema com o mesmo nome dá erro interno** (`N/Themes.php:91-99`; `uk_brand_theme_nome`): o laço do nome repetido para em "(51)" sem achar nome livre, e o `INSERT` bate na chave única                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Salvar 52 temas com o mesmo nome: os 51 primeiros gravam ("nome", "nome (2)" … "nome (51)"); o 52º responde 500                                                                                                                                                                                                                               | Não urgente (exige 52 temas iguais). No app: XA31                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| PDA19 | **Contraste abaixo da WCAG** (galeria de superfícies e telas que usam as mesmas classes): no tema escuro, `text-dark` sobre `bg-warning` fica em 1,32:1; no claro, `text-muted` fica em 4,33:1 (o mínimo é 4,5:1, WCAG 1.4.3); nas telas reais, com o mesmo banco (revisão 2, web2-03), falham no PHP o botão Entrar (3,92:1 no escuro), os selos `badge-valido`/`badge-ativo` (3,94:1) e `badge-vencido` (4,1:1), o cabeçalho das tabelas de Documentos no claro (4,33:1), "Novo documento" (3,92:1), `bg-warning text-dark` (1,32:1) e `bg-primary` (3,92:1); o selo `bg-primary-subtle text-primary` (`uncontrolled.php:106`, `sector_users.php:17`) fica claro no escuro com a primária clareada por cima                                                                                                                                                                                                     | Abrir a galeria (`index.php?m=admin&a=surfaces`) nos temas claro e escuro e medir o contraste das peças; no PHP 8.4, banco só com `brand.theme_mode`, abrir a entrada, `index.php?m=documentos&url=documents`, `tab=sectors` e `tab=categories` nos três modos                                                                                | Acessibilidade, não urgente. No app: XA33 (web1-03, web2-03)                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| PDA20 | **Nome longo empurra o botão do menu para fora da tela** (`V/layout.php:57-68`): no celular, o `.navbar-brand` não encolhe, e o `navbar-toggler` sai da vista; sem ele, não há como abrir o menu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Gravar um nome de 120 caracteres e abrir o portal com 360 px de largura                                                                                                                                                                                                                                                                       | Acessibilidade e uso no celular, não urgente. No app: XA33 (web1-04)                                                                                                                                                                                                                                                                                                                                                                                                                           |
| PDA21 | **O primeiro clique do alternador de tema não faz nada** (`A/app.js:279-291`): com o modo "sempre escuro" e o alternador ligado, num aparelho claro, a página está escura mas o `data-portal-theme` não está no `<html>`; o clique lê o aparelho (claro), grava "escuro" e nada muda. O mesmo com o modo "sempre claro" num aparelho escuro: a página está clara, o clique lê o aparelho (escuro) e grava "claro"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Modo escuro com alternador, navegador em claro (ou modo claro, navegador em escuro): clicar uma vez no alternador                                                                                                                                                                                                                             | Não urgente. No app: XA33 (web1-07; desde a correção das correções, pelo modo da paleta aplicada, §18)                                                                                                                                                                                                                                                                                                                                                                                         |
| PDA22 | **A tela da Aparência não tem títulos de seção** (`CA:275, 391, 465` e os outros cartões): os cabeçalhos dos cartões são `<div class="card-header">`; quem navega por títulos com leitor de tela só acha o título da página                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Listar os títulos da tela com o leitor de tela (ou `h2, h3` no navegador)                                                                                                                                                                                                                                                                     | Acessibilidade (WCAG 1.3.1), não urgente. No app: XA33 (web1-09)                                                                                                                                                                                                                                                                                                                                                                                                                               |
| PDA23 | **O campo da cor corta o último dígito** (`CA:219-231`): em telas de 1200 px a 1400 px, a coluna `col-xl-3` com o seletor e o texto num `input-group-sm` deixa a caixa de texto mais estreita que "#rrggbb"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Abrir a Aparência com 1200 px e olhar a caixa da cor primária                                                                                                                                                                                                                                                                                 | Não urgente. No app: XA33 (web1-10)                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| PDA24 | **"Importar tema" não se alcança pelo teclado** (`CA:785-789`): o `<input type="file">` tem `hidden`, e o `<label>` que parece botão não recebe foco                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Na Aparência, ir com Tab de "Exportar tema" adiante: o foco pula o "Importar tema"                                                                                                                                                                                                                                                            | Acessibilidade (WCAG 2.1.1), não urgente. No app: XA33 (web1-05)                                                                                                                                                                                                                                                                                                                                                                                                                               |
| PDA25 | **Nome do portal repetido na entrada** (`V/bare.php:49-56, 71-78`): com logotipo enviado, o `<img>` tem `alt` com o nome e, logo abaixo, o nome escrito; o leitor de tela diz o nome duas vezes (o mesmo de PDA14, na moldura da entrada)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Enviar um logotipo e abrir a entrada com o leitor de tela                                                                                                                                                                                                                                                                                     | Acessibilidade, não urgente. No app: XA33 (web1-08)                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| PDA26 | **O CSS livre revela o que se digita no login** (`V/bare.php:31`, `Branding::customCssTag`; `N/CssSanitizer.php`: o `clean` só tira `@import`): `@font-face` com `unicode-range` passa, e o PHP serve o CSS livre também na tela de entrada. Com uma face por caractere aplicada a `input[name=login]`, o navegador de quem entra baixa uma fonte para cada dígito ou sinal diferente do que digita (o CPF), e esses caminhos vão para o `access_log` do Nginx. Sai o conjunto dos caracteres distintos, na ordem em que aparecem; a senha não vaza (o navegador desenha o caractere de máscara); o destino fica no próprio servidor (`urlPermitida`). Observação, sem defeito separado: no PHP o atributo `value` do login não acompanha a digitação, mas depois de uma tentativa que falha o PHP desenha `value="<login digitado>"` no servidor, e um seletor `[value…]` lê esse valor uma vez por carregamento | PHP 8.4 (`php -S`, config de teste): `brand.custom_css` = 12 regras `@font-face{font-family:vaza;src:url('/fx/d-<código>.woff2');unicode-range:U+00<hex>}` (0-9 . -) e `input[name=login]{font-family:vaza,sans-serif}`; abrir `index.php?m=auth&a=login` e digitar 000.000.001-91 → fontes pedidas: "-", ".", "0", "1", "9"                  | Segurança e LGPD, não urgente (pede o admin global ou um tema de terceiro importado). No app: XA35 (seg2-03)                                                                                                                                                                                                                                                                                                                                                                                   |
| PDA27 | **"Salvar aparência" fixa a cor do topo e a primária no escuro na primária** (`CA:528`, `CA:575-576`, `CA:839-846`; `N/Branding.php:529-531` e `normalizeField`): vazias, as duas aparecem com a primária e vão no POST; o `normalizeField` grava a cor sem comparar com a primária. Depois do primeiro "Salvar" (mesmo sem mexer em nada), o tema escuro deixa de clarear a primária (`--portal-primary` de 4,76:1 para 2,50:1 e links de 5,58:1 para 3,14:1 sobre `#0f172a`; abas e botões contornados abaixo de 3,2:1), o topo deixa de acompanhar a troca da primária (gradiente azul com a primária bordô) e as ajudas "Vazio = …" ficam sobre campos que nunca voltam vazios. Toda instalação que já salvou a Aparência no PHP tem as duas gravadas assim                                                                                                                                                   | Banco sem `brand.*`: Administração › Aparência › "Salvar aparência" → `brand.dark_primary`, `brand.primary` e `brand.topbar_bg` = `#0d5c8f`; escolher "Sempre escuro" e medir os links do Início (3,14:1); trocar só a primária para `#9d174d` → `--portal-topbar-bg` continua `linear-gradient(90deg, #0a4870, #0d5c8f)`                     | Acessibilidade e uso, não urgente (não muda regra de negócio). No app: XA36 (fid2-01, web2-02), que também trata os bancos já salvos assim                                                                                                                                                                                                                                                                                                                                                     |
| PDA28 | **O tema pronto "Grafite (escuro)" é ilegível** (`N/Branding.php:171`): o preset tem `body_bg` `#111827` com `theme_mode` "claro" — a paleta clara escolhe o texto claro (`#e5e7eb`) pelo fundo escuro, e os cartões continuam brancos: nomes dos módulos no Início a 1,24:1, cabeçalhos dos cartões da galeria a 1,23:1 (31 peças abaixo de 4,5:1 na galeria)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Aplicar o tema pronto "Grafite (escuro)" e abrir `index.php` ou `index.php?m=admin&a=surfaces`                                                                                                                                                                                                                                                | Acessibilidade, não urgente; o catálogo dos temas prontos é o do PHP (diferencial dos catálogos) e fica para o dono. No app a camada de contraste inteira (alertas, texto secundário, código, botões contornados, link-botão e título do menu) fica em 4,5:1 com ele (web2-01, §18, XA33); o que sobra abaixo de 4,5:1 é o mesmo do PHP — o texto da paleta sobre os cartões brancos (cabeçalhos, rótulos, legenda das cores) e os links sobre o fundo escuro — e o e2e compara as duas listas |
| PDA29 | **Os selos de contraste da Aparência passam da coluna** (`CA:219-231`, `col-xl-3`): o selo ("4,2:1 · AA só em texto grande", ~178 px, sem quebra) fica ao lado do rótulo numa coluna mais estreita; entre 1200 e 1400 px os selos de Sucesso, Alerta, Erro, Informação, primária e fundo passam da coluna, cobrem o rótulo vizinho, e o de "Erro / vencido" é cortado na borda do cartão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Abrir a Aparência em 1280 px com as cores de fábrica e comparar as caixas dos selos com as das colunas                                                                                                                                                                                                                                        | Acessibilidade e leitura, não urgente. No app: XA33 (web2-04)                                                                                                                                                                                                                                                                                                                                                                                                                                  |

Observações sem defeito observável: o `Tokens::lightenFor` não é chamado
(AP8); o comentário de `A/app.css:339-341` fala em 768 px e a regra é
991,98 px; o `schema.sql` cria `brand_themes` **sem** a chave estrangeira
`fk_brand_theme_user` que a migração 014 cria (instalação nova × instalação
migrada; §9); o `Branding::normalizeAll` (`N/Branding.php:956`) faz `(string)`
de cada valor, então um campo enviado como lista à prévia (`primary[]=…`, só o
admin global alcança) ou uma lista no `values_json` de um tema deixa um
"PHP Warning: Array to string conversion" no `php_errors.log` e a cor volta ao
padrão — nada muda na tela (visto nos logs dos diferenciais da etapa API; o
módulo único trata o valor que não é texto do mesmo jeito, sem o aviso).

**PDA1 depois da U8 (junção da etapa 4, 24/12/2026).** O PHP limpa o SVG com
a mesma lista de permissões do `svg.ts` (XA3) e as regras de valor e de
estilo da revisão 1; os dois recusam ou gravam limpo o mesmo corpus e nenhum
deixa passar script ou endereço de fora (diferencial
`php-aparencia-svg.test.ts`, "PHP (U8) × app"). Ficaram diferentes, como a U8
registrou em [correções urgentes](../../docs/correcoes-legado.md#correções-urgentes-da-migração-total-23122026):
o PHP aceita o subconjunto do Illustrator (DOCTYPE com as entidades `ns_*` da
Adobe e `<style>` ou texto em CDATA), que o app recusa; o PHP mantém
`systemLanguage` e `requiredFeatures` (o `<switch>` por idioma), que o app
tira; o PHP percorre pelo espaço de nomes (um `<s:rect>` com `s` = SVG fica,
e um `<s:style>` com `@import` recusa o arquivo), e o app pelo nome com
prefixo (os dois somem); o PHP recusa elemento com mais de 256 atributos,
arquivo com mais de 64 declarações `xmlns` e reescrito acima de 2 MiB, que o
app aceita (descarta o que está fora da lista e reescreve as declarações); e
a mensagem de recusa do PHP diz o motivo. **Decisão desta junção:** o app
fica como está (padrão: a lista de permissões do app só muda com decisão do
dono); a divergência fica registrada aqui e no teste, que falha se uma delas
deixar de existir.

---

## 7. Testes

Regras dos portes anteriores: começar pelo diferencial contra o PHP;
comparar o mesmo gesto; ler só as colunas que a tela mostra; todo teto com
teste. Nenhum teste novo de interoperação "PHP vivo atendendo junto".

### 7.1 Diferenciais contra o PHP (`apps/api/test/diferencial/aparencia-*.test.ts`)

| Alvo                                                                         | Como                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Catálogos** (AP1, AP4, AP5, AP56) — já existe                              | `aparencia-catalogos.test.ts`: o caso `catalogosMarca` do harness (`DEFAULTS`, `FONTS`, `DENSITIES`, `SHADOWS`, listas, `POR_UNIDADE`, `presets()`, `UPLOAD_DIR`) × o gabarito congelado `packages/shared/test/gabaritos/aparencia-catalogos.php84.json`, que o `packages/shared/test/aparencia.test.ts` confere contra `Aparencia.*` sem PHP                                                                                                                                                                             |
| **Paleta clara e escura** (AP13)                                             | estende o `menu-e-marca`: os 11 casos de hoje mais `dark_primary` vazio e escolhido, fundos escuros e claros no escuro, estados claros (âmbar) sobre grafite, topo `light` no escuro, e 300 conjuntos sorteados (semente fixa) com cores válidas, inválidas, curtas e maiúsculas; `paleta(v, false)` e `paleta(v, true)` × `Branding::palette` por Reflection (o harness ganha o caso `paletaEscura`)                                                                                                                     |
| **Bloco de variáveis** (AP14)                                                | `cssDaMarca` × `Branding::cssVariables($override)` para os três modos × alternador ligado/desligado, texto byte a byte (sem o fundo; o fundo à parte, XA2)                                                                                                                                                                                                                                                                                                                                                                |
| **Tokens** (AP6, AP7, AP9–AP11)                                              | `color`, `int`, `choice`, `flag`, `text`, `shade`, `mix`, `contrastColor`, `contrastReport` sobre corpus e 500 sorteios; `resolve` para os quatro escopos com `print.*` gravado ou não; `printPalette` com e sem `override`                                                                                                                                                                                                                                                                                               |
| **Normalização** (AP40, AP42)                                                | `normalizarCampo`/`normalizarTudo` × `normalizeField`/`normalizeAll` campo a campo (cores, listas, faixas, textos com acento no limite, `0`, `abc`, vazio), com o HTML e o CSS pelos portes já conferidos                                                                                                                                                                                                                                                                                                                 |
| **Gravação pelo mesmo gesto** (AP39, AP43–AP44, AP52–AP53, AP57, AP59, AP61) | o mesmo formulário enviado ao PHP vivo (`ServidorPhp`, sessão de admin) e à rota do Node, cada um num banco copiado do mesmo estado: as mesmas linhas em `settings`, `brand_themes` (menos `id`, datas e o nome com data) e `audit_log` (`action`, `entity`, `entity_id`, `details`; o `module` com XA7); o mesmo flash                                                                                                                                                                                                   |
| **Exportar** (AP58)                                                          | o arquivo dos dois lados, com `_gerado_em` à parte                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Manifesto** (AP18)                                                         | os campos comuns (sem `start_url`, `scope` e ícones, XA17)                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Portal inicial** (AP26–AP30)                                               | o HTML do PHP (`index.php` com a sessão) × a tela do app, por extração dos mesmos elementos (saudação, mural, classes das colunas, cartões, Moodle) para cada formato e combinação das chaves — revisão 2 (fid2-02): o caso de título, apoio e mural está em `aparencia-gravacao.test.ts`; a extração do DOM das duas páginas nas 48 combinações (`home_layout` × `home_columns` × `home_show_desc` × `home_show_icons`, com título, tom, apoio, mural e saudação girando) é o e2e `aparencia-revisao2.spec.ts` "fid2-02" |

### 7.2 O módulo único (`packages/shared/test/aparencia-tokens.test.ts`)

A paridade de `scripts/test_contraste.php` muda de casa: os mesmos 18 pares
e os mesmos 200 sorteios (gerados pelo mesmo `mt_rand` com a semente
20260915, congelados num gabarito JSON tirado do PHP:
`packages/shared/test/gabaritos/contraste.php84.json`, com o gerador
`contraste.gerar.php` ao lado), agora
contra o módulo único — que é, ele mesmo, o que a tela usa. O teste roda sem
PHP (o gabarito) e o diferencial do §7.1 o regera enquanto o PHP existir.

### 7.3 Integração (API)

`apps/api/test/integracao/aparencia.test.ts`: permissões (admin global; o
admin de módulo e o usuário comum recebem 403; sem sessão, 401); cada
mensagem de AP39, AP43, AP51–AP53, AP59, AP61; tetos de §3.1; o SVG (XA3)
com o corpus de ataques e um SVG legítimo de cada ferramenta comum
(Inkscape, Illustrator exportado, Figma); MIME real (PNG renomeado para
`.svg`, SVG com `image/png` no envio); a troca de imagem apaga a anterior e
só dentro de `uploads/branding` (pasta temporária do teste); folhas
`marca.css`, `marca-sessao.css` (com e sem unidade) e `css-livre.css`
(cabeçalhos, versão, reescrita de `uploads/`); a poda dos retornos em
aplicações concorrentes (duas aplicações ao mesmo tempo deixam no máximo 5
retornos e um `theme_id` coerente; a trava só sai depois do COMMIT, provado
com um COMMIT atrasado de propósito); LGPD (nenhum nome de pessoa no log da
API nesta área).

### 7.4 E2E (Playwright, build de produção, `--workers=2`)

- `aparencia.spec.ts`: o fluxo inteiro pela tela — mudar cores e ver a
  amostra mudar, salvar e ver o shell mudar sem recarregar, tema escuro
  (sempre, automático com `prefers-color-scheme` emulado, alternador no menu
  do usuário com a escolha guardada), menu recolhível e só ícones, enviar e
  remover logo/favicon/fundo, entrada lado a lado, mural e saudação no
  Início, os três formatos, salvar/aplicar/desfazer/excluir tema, exportar e
  importar, unidade (com duas unidades), celular e teclado, e nenhum pedido
  fora do domínio (fontes incluídas, XA1) nem violação de CSP no console.
- `aparencia-visual.spec.ts`: o teste visual muda de casa (XA16) — a galeria
  no claro e no escuro (modo `escuro` no banco do teste) e a tela de
  Aparência, 1400×1000, `deviceScaleFactor` 1, animações paradas, comparação
  por `toHaveScreenshot` com a tolerância equivalente (0,3% dos pixels,
  limiar por canal); **referências novas tiradas do app** em
  `apps/web/e2e/aparencia-visual.spec.ts-snapshots/` (as de
  `scripts/visual-ref/` ficam até a limpeza, como gabarito do PHP).

---

## 8. Contratos Zod

`packages/shared/src/aparencia/`, exportados pelo `index.ts` do
`@unificar/shared` como o namespace `Aparencia` (`import { Aparencia } from
'@unificar/shared'`), pelo mesmo motivo de `Documentos` e `Nucleo` (nomes
como `Marca` já existem).

| Arquivo        | Conteúdo                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalogos.ts` | `CHAVES_MARCA` (as 44, na ordem de AP1), `PADROES_MARCA`, `CAMPOS_IMAGEM`, `CHAVES_POR_UNIDADE`, `FONTES`, `FONTES_EMPACOTADAS` (§4), `DENSIDADES`, `SOMBRAS`, `MODOS_MENU`, `MODOS_TEMA`, `FORMATOS_INICIO`, `COLUNAS_INICIO`, `TONS_MURAL`, `CLASSES_TOM`, `LAYOUTS_ENTRADA`, `ESTADOS`, `ESTILOS_TOPO`, `TEMAS_PRONTOS`, `LIMITES`, `SVG_ACEITO`, `CLASSES_ESTAVEIS`, `CHAVES_LOCAL`                                                                                 |
| `contratos.ts` | `Cor`, `CorOuVazio`, `ValoresMarca`, `GravarAparencia`, `RestaurarAparencia`, `TelaAparencia`, `AvisoDeContraste`, `ResultadoGravacao`, `CampoImagem`, `ResultadoImagem`, `TemaNaLista`, `ListaTemas`, `NovoTema`, `TemaCriado`, `TemaAplicado`, `ValoresTema`, `UnidadeNaLista`, `ListaUnidades`, `GravarUnidade`, `CorNaGaleria`, `Galeria`, `RelatorioContraste`, `TemaExportado`, `ParamIdTema`, `ParamIdUnidade`, `MarcaDaTela`, `InicioDaMarca`, `EntradaDaMarca` |
| `mensagens.ts` | `MENSAGENS_APARENCIA`: os textos exatos de §2 que chegam à tela, e os novos das divergências                                                                                                                                                                                                                                                                                                                                                                            |
| `index.ts`     | reexporta                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

O módulo único (`tokens.ts`, §3.3) é da construção: esta etapa fixa a
assinatura e os testes de §7.2. Testes desta etapa:
`packages/shared/test/aparencia.test.ts` (padrões, catálogos, faixas,
recusas dos contratos, as 44 chaves na ordem do PHP — a tabela do teste foi
conferida contra `Branding::DEFAULTS` no PHP 8.4).

---

## 9. Schema Drizzle

`packages/db/src/schema/aparencia.ts`, escrito à mão a partir do
`information_schema` de um banco recém-criado (`scripts/banco-local.php
unificar_apa4_espec --recriar`, que aplica `sql/schema.sql` e os módulos):

| Tabela          | Situação     | Lida/gravada por                                               |
| --------------- | ------------ | -------------------------------------------------------------- |
| `brand_themes`  | **nova**     | lista, salvar, retorno, aplicar, poda, excluir, prévia de tema |
| `settings`      | já declarada | toda a marca, a unidade, `brand.theme_id`, `org_name`          |
| `doc_hospitals` | já declarada | contagem de unidades ativas e a lista do cartão                |
| `audit_log`     | já declarada | auditoria                                                      |
| `modules`       | já declarada | (o Início usa o `/me`, sem leitura nova)                       |

`brand_themes`: `id` INT UNSIGNED auto, `name` VARCHAR(80) NOT NULL (único
`uk_brand_theme_nome`), `description` VARCHAR(255) NULL, `values_json`
MEDIUMTEXT NOT NULL, `is_snapshot` TINYINT(1) NOT NULL padrão 0 (índice
`idx_brand_theme_snap (is_snapshot, id)`), `created_by` INT UNSIGNED NULL,
`created_at` DATETIME NOT NULL padrão `CURRENT_TIMESTAMP`, `applied_at`
DATETIME NULL. A chave estrangeira `fk_brand_theme_user` (`created_by` →
`users.id`, `ON DELETE SET NULL`) existe só nos bancos que rodaram a
migração 014, não nos criados pelo `schema.sql` (§6): o schema Drizzle não
a declara, e o `schema-confere` confere colunas, padrões e índices.

---

## 10. Colunas lidas e gravadas

Para o levantamento único de privilégios (plano, §5 e etapa 11):

| Tabela          | Lê                                                                                    | Grava                                                                                             |
| --------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `settings`      | `setting_key`, `setting_value` (chaves `brand.%`, `org_name`, `default_hospital_id`)  | `setting_key`, `setting_value` (`brand.%`, `org_name`), pela visão de configurações               |
| `brand_themes`  | `id`, `name`, `description`, `values_json`, `is_snapshot` (`applied_at` só é escrito) | `INSERT(name, description, values_json, is_snapshot, created_by)`, `UPDATE(applied_at)`, `DELETE` |
| `doc_hospitals` | `id`, `name`, `is_active`, `deleted_at`                                               | —                                                                                                 |
| `audit_log`     | —                                                                                     | `INSERT` (`user_id`, `module`, `action`, `entity`, `entity_id`, `details`, `ip_address`)          |

`users` não é lido (o autor do tema não aparece na tela, AP66).

---

## 11. Dependências

| Pacote                    | Versão        | Onde       | Licença          | Publicada  | Por quê                        |
| ------------------------- | ------------- | ---------- | ---------------- | ---------- | ------------------------------ |
| `@fontsource/inter`       | 5.3.1 (exata) | `apps/web` | OFL-1.1 (fontes) | 06/12/2026 | XA1: Inter 400, 500, 600, 700  |
| `@fontsource/roboto`      | 5.3.1 (exata) | `apps/web` | OFL-1.1          | 06/12/2026 | XA1: Roboto 400, 500, 700      |
| `@fontsource/open-sans`   | 5.3.1 (exata) | `apps/web` | OFL-1.1          | 06/12/2026 | XA1: Open Sans 400, 600, 700   |
| `@fontsource/lato`        | 5.3.1 (exata) | `apps/web` | OFL-1.1          | 06/12/2026 | XA1: Lato 400, 700             |
| `@fontsource/nunito-sans` | 5.3.1 (exata) | `apps/web` | OFL-1.1          | 06/12/2026 | XA1: Nunito Sans 400, 600, 700 |

Nenhuma tem dependência. A OFL permite empacotar e redistribuir as fontes
com o software. O `@fontsource/inter` 5.3.2 saiu em 12/12/2026 (menos de
duas semanas): fica a 5.3.1. Só os subconjuntos `latin` e `latin-ext` em
`woff2` são copiados para `{BASE}/fontes/`. **Instaladas na etapa Telas**
(23/12/2026, `pnpm --filter @unificar/web add -E`), não na de
especificação: só a tela usa.

Sem dependência nova para o resto, de propósito: o leitor de SVG é próprio
(um tokenizador XML restrito que recusa tudo o que não conhece — DOCTYPE,
entidade, CDATA, instrução de processamento, prefixo — e reescreve o
arquivo a partir da árvore lida; uma biblioteca de XML genérica aceitaria
exatamente o que a lista de permissões precisa recusar); o MIME real
continua no `wasmagic`; a conta de cor é o módulo único; o gráfico da
amostra usa o componente de gráficos que a etapa 2 empacotar (ou SVG).

---

## 12. Pendências e encaixes

- **Decisões do dono** (§4 e §6): fontes empacotadas, CSS como arquivo, SVG
  por lista de permissões, CSP sem o PHP; PDA2 (perda de dado com várias
  unidades), PDA8 e PDA9 (identidade por unidade). PDA1 saiu da lista: o
  dono mandou corrigir no PHP, e a U8 corrigiu em 23/12/2026 (§6).
- **Etapa 3**: o aviso de migração pendente; a tela E-mail › Layout com o
  módulo único e o componente de pré-visualização.
- **Etapas 6, 7 e 8**: cartaz, comunicados, pesquisas, etiqueta e agenda
  importam o módulo único (AP12).
- **Etapa Publicar desta frente e etapa 11**: a visão de `settings` com
  `brand.%`/`org_name`, os GRANT de `brand_themes` e `doc_hospitals` (§3.8),
  o cabeçalho dos SVG no Nginx e o `UPLOADS_URL` no `webapp.env` (§3.7), a
  pasta `uploads/branding` gravável pelo Node (`ReadWritePaths` e o passo
  "sem PHP" do `permissoes.sh`). O Nginx (www-data, fora do grupo do Node)
  serve as imagens da marca direto do disco: os arquivos precisam ficar
  legíveis por "outros" (0644) e a pasta, atravessável (o+rx). O app já grava
  logo, favicon e fundo com 0644 e, se ele mesmo criar a pasta, dá a ela
  o+rx (revisão 2, carga2-03); o `permissoes.sh` que tornar a pasta gravável
  pelo Node precisa manter esses bits (hoje: `branding` 0755, `arvore uploads
0755 0644`).
- **Fechamento desta frente**: os padrões de URL no tradutor (§3.9), os
  casos do roteiro dos testadores da Aparência reescritos para o app, a
  lista de colunas (§10) e nenhuma rotina (§3.4). Feito na etapa Integrar
  (23/12/2026): §15.2 a §15.5.
- **Depois da etapa API** (22/12/2026): o estado de cada requisito no
  servidor e o que falta às próximas etapas estão em §13; PDA12 (`org_name`
  um passo atrás) entra na lista do dono, sem urgência.

---

## 13. Estado da etapa API (servidor)

Etapa API da frente 4 (22/12/2026, branch `migracao/etapa4-aparencia`): o
servidor de todos os requisitos, sem telas. Legenda da coluna "Servidor":
**feito** = implementado e coberto por teste; **dados prontos** = a API
entrega o que a tela precisa, falta desenhar (etapa Telas); **tela** = só
existe na web; **não portado** = divergência registrada.

### 13.1 Onde está

- Módulo único dos Tokens: `packages/shared/src/aparencia/tokens.ts`
  (normalização, matemática de cor, contraste, herança, paletas, bloco de
  variáveis, `normalizarCampo`/`normalizarTudo`), exportado em `Aparencia.*`
  e usado pela API (marca, casca do e-mail, paleta do papel) e, na etapa
  Telas, pela prévia (XA6).
- Serviços: `apps/api/src/nucleo/aparencia/` — `marca.ts` (leitura do
  portal e da sessão, nome, logos, entrada, início), `folhas.ts` (folhas,
  CSS livre, `tema-inicial.js`, `MarcaDaTela`), `gravacao.ts` (salvar com a
  trava `unificar:aparencia:<md5 do banco, 7>` (o banco no nome desde a
  junção da etapa 6b, `Nucleo.SQL_NOME_DA_TRAVA`) — pega numa conexão própria
  antes do BEGIN e solta depois do COMMIT —, de/para, restaurar, importar, exportar),
  `temas.ts`, `unidades.ts`, `imagens.ts`, `svg.ts` (XA3);
  `nucleo/uploads.ts` (XA4); `nucleo/marca.ts` ficou como fachada
  compatível.
- Rotas: `apps/api/src/rotas/aparencia.ts` (§3.1), `contextos/estatico.ts`
  (folhas e manifesto), `rotas/publicas.ts` (`/marca` com `tela` e
  `entrada`), `rotas/conta.ts` (`/me` com `tela` e `inicio`),
  `nucleo/tradutor.ts` (§3.9), CSP em `servidor.ts`.
- Testes: `packages/shared/test/aparencia-tokens.test.ts` (gabarito de
  contraste e o módulo sem PHP); `apps/api/test/diferencial/aparencia-tokens.test.ts`
  (harness `diferencial/php/aparencia.php`: tokens, 311 conjuntos × 2 modos
  de paleta, bloco de variáveis byte a byte, `normalizeField`/`normalizeAll`,
  herança com `print.*`, a marca em uso, temas prontos e valores de tema);
  `apps/api/test/diferencial/aparencia-gravacao.test.ts` (o mesmo gesto no
  PHP vivo e no app, cada um numa cópia do banco); `apps/api/test/integracao/aparencia.test.ts`
  (matriz, CSRF, tetos, SVG, MIME, folhas, concorrência, LGPD, tradutor,
  CSP); `test/unidade/implantacao.test.ts` (o `UPLOADS_URL` do modelo).
- Rodar só esta área (com o banco de testes recriado por
  `php scripts/banco-local.php <banco> --recriar`):
  `DB_NAME=<banco> UNIFICAR_DB_NAME=<banco> npx vitest run test/diferencial/aparencia-tokens.test.ts test/diferencial/aparencia-gravacao.test.ts test/integracao/aparencia.test.ts`
  em `apps/api` e `npx vitest run test/aparencia-tokens.test.ts` em
  `packages/shared`.

### 13.2 Requisitos

| Req.      | Servidor                                                                                  | Onde / teste                                                                       |
| --------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| AP1       | feito                                                                                     | `lerMarca`, `valoresDoPortal`; gravação (diferencial)                              |
| AP2       | feito (XA21)                                                                              | `nomeDe`; diferencial "marca" e "salvar"                                           |
| AP3       | feito                                                                                     | `sobreposicaoDaUnidade`, `marca-sessao.css`, `/me`; integração XA9                 |
| AP4, AP5  | feito                                                                                     | catálogos; `aparencia-catalogos`, `presetsJson`                                    |
| AP6–AP11  | feito                                                                                     | `tokens.ts`; diferencial de tokens, gabarito de contraste, herança                 |
| AP12      | feito no servidor (e-mail, papel); cartaz e etiqueta nas etapas 6–8                       | `email/casca.ts`, `documentos/paleta.ts`                                           |
| AP13–AP15 | feito                                                                                     | `paleta`, `cssDaMarca`, topo; diferencial byte a byte                              |
| AP16      | feito no servidor (`@font-face`, XA1); arquivos das fontes na etapa Telas                 | `fontesDaFolha`; integração `marca.css`                                            |
| AP17      | dados prontos (`MarcaDaTela`: nome, nome curto, favicon, cor do tema)                     | `/me`, `/marca`                                                                    |
| AP18      | feito (XA17)                                                                              | `manifest.webmanifest`; diferencial (campos comuns), `contextos.test.ts`           |
| AP19      | feito                                                                                     | `tema-inicial.js`; diferencial (`bootScript`)                                      |
| AP20–AP22 | dados prontos (`modoTema`, `alternador`, `modoMenu`, `logoTopo`, `topoEscuro`)            | diferencial "marca" (`topbarLogoUrl`, `topbarIsDark`)                              |
| AP23–AP24 | tela                                                                                      | —                                                                                  |
| AP25      | dados prontos (`entrada` em `/marca`)                                                     | `entradaDaMarca`; integração                                                       |
| AP26–AP29 | feito (título, linha de apoio, mural filtrado de novo, formato) — o desenho na tela       | `inicioDaMarca`; diferencial contra a página do PHP; XA13 na integração            |
| AP30–AP31 | tela (o Moodle já vem em `/marca`)                                                        | —                                                                                  |
| AP32      | feito                                                                                     | `ADMIN_GLOBAL` em todas as rotas; matriz                                           |
| AP33–AP37 | dados prontos (`GET /aparencia`: valores do portal, imagens, limite, avisos de contraste) | diferencial (avisos de contraste, limite de envio)                                 |
| AP38      | dados prontos (o módulo único faz a prévia, XA6)                                          | diferencial de `normalizarTudo` e `cssDaMarca`                                     |
| AP39–AP42 | feito                                                                                     | `PUT /aparencia`; diferencial (linhas, auditoria, aviso, CSS, PDA6)                |
| AP43–AP44 | feito (XA20)                                                                              | `/aparencia/imagens/:campo`; diferencial e integração (MIME, pasta, tetos)         |
| AP45      | substituído por XA3                                                                       | `svg.ts`; integração (corpus de ataques e de ferramentas)                          |
| AP46–AP47 | feito                                                                                     | `css-livre.css`; `cssFiltradoAoServir`; diferencial `customCss*`                   |
| AP48–AP54 | feito (XA10, XA11)                                                                        | `temas.ts`; diferencial (semear, "(2)", aplicar, poda, desfazer, excluir, amostra) |
| AP55–AP56 | não portado (XA15)                                                                        | —                                                                                  |
| AP57–AP59 | feito                                                                                     | diferencial (restaurar, exportar, importar em 6 casos)                             |
| AP60      | dados prontos (`GET /aparencia/unidades`)                                                 | integração                                                                         |
| AP61      | feito (XA12)                                                                              | diferencial                                                                        |
| AP62      | dados prontos (`GET /aparencia/galeria`)                                                  | integração                                                                         |
| AP63      | tela (e2e visual, XA16)                                                                   | —                                                                                  |
| AP64–AP66 | feito                                                                                     | matriz, auditoria no diferencial, log sem nome/e-mail/CSS/mural                    |
| AP67      | feito                                                                                     | `tradutor.ts`; integração                                                          |

### 13.3 Divergências

| XA               | Estado no servidor                                                                              |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| XA1              | `@font-face` local na folha; os arquivos `@fontsource` copiados na etapa Telas (§14)            |
| XA2, XA3, XA4    | feito (integração; `implantacao.test.ts` para o `UPLOADS_URL`)                                  |
| XA5              | folhas e versão prontas; o shell passou às folhas e `Marca.variaveis` saiu na etapa Telas (§14) |
| XA6              | o módulo único pronto para a prévia; a tela feita na etapa Telas (§14)                          |
| XA7–XA14         | feito (XA8 e XA9 na integração; XA14 é guarda: o teto de 64 KB do corpo chega antes pela rota)  |
| XA15             | não portado                                                                                     |
| XA16, XA18, XA19 | tela, feita na etapa Telas (§14)                                                                |
| XA17, XA20, XA21 | feito                                                                                           |

### 13.4 O que fica para as próximas etapas desta frente

- **Telas**: instalar os `@fontsource/*` (§11) e copiar os `woff2` para
  `{BASE}/fontes/`; trocar o CSSOM do shell pelas folhas
  (`<link>` com `?v=<versão>` de `MarcaDaTela`) e então tirar
  `Marca.variaveis` do `/me` e do `/marca`; tela de Aparência, temas,
  unidade, galeria, amostra (XA11), alternador e menu, Início.
- **Publicar / etapa 11**: a visão de configurações com `brand.%` e
  `org_name`, os GRANT de `brand_themes` e `doc_hospitals` (§3.8), a pasta
  `uploads/branding` gravável pelo Node, o cabeçalho dos SVG no Nginx e
  `UPLOADS_URL=/uploads` no `webapp.env` da virada.

---

## 14. Estado da etapa Telas (web)

Etapa Telas da frente 4 (23/12/2026, branch `migracao/etapa4-aparencia`):
todas as telas da Aparência, do shell com a marca, da entrada e do Início,
com o mesmo desenho e o mesmo fluxo do PHP, conferidas lado a lado com o
PHP rodando no mesmo banco (a tela de Aparência, a galeria no claro, no
escuro e com o menu só de ícones, a entrada centralizada e lado a lado, o
Início nos três formatos: as mesmas peças, nos mesmos lugares e nas mesmas
cores; as diferenças são os módulos que o app ainda não tem no menu e no
Início, a fonte escolhida, que no app carrega e no PHP dependia do Google, e
o "Esqueci minha senha" da etapa 3). Legenda da coluna "Web": **feito** =
na tela e coberto por e2e; **servidor** = nada a desenhar (§13).

### 14.1 Onde está

- Shell: `apps/web/vite.config.ts` (o plugin `folhasDaMarca` liga no
  `index.html` as folhas `{BASE}/marca-sessao.css` e `{BASE}/css-livre.css`
  depois do CSS do app e o `{BASE}/tema-inicial.js` antes da primeira
  pintura; o plugin `fontesEmpacotadas` copia os `woff2` dos `@fontsource/*`
  para `{BASE}/fontes/`, fora do pré-cache do service worker);
  `apps/web/src/marca.ts` (troca a folha pela versão nova sem piscar, título,
  `theme-color`, favicon e ícone da tela inicial, modo do menu);
  `apps/web/src/tema.ts` (alternador, menu recolhido, `coresDoTema`);
  `componentes/Shell.tsx` (logo, item do tema no menu do usuário, botão
  "recolher"); `paginas/Entrar.tsx` (`MolduraDaEntrada`: centralizada ou lado
  a lado); `paginas/Inicio.tsx`; `estilos/portal.css` (modos do menu,
  entrada, Início, Bootstrap seguindo a marca, impressão).
- Administração › Aparência: `apps/web/src/paginas/admin/aparencia/` —
  `Aparencia.tsx` (o formulário inteiro, avisos de contraste, restaurar,
  exportar e importar), `campos.tsx` (cor com selo de contraste, lista,
  faixa, chave, imagem enviada e removida na hora), `Temas.tsx`,
  `Unidades.tsx`, `Amostra.tsx` (a página de amostra da pré-visualização e
  a do tema salvo), `Galeria.tsx`; `componentes/PreVisualizacao.tsx` (o
  quadro com a amostra, por `postMessage` da mesma origem) e
  `componentes/SeloDeContraste.tsx`. O item "Aparência" no menu da
  Administração (`menus.ts`), na ordem do PHP, só para o admin global.
- Módulo único: a tela usa `normalizarTudo`, `cssDaMarca`, `fontesDaFolha`
  (agora em `packages/shared/src/aparencia/fontes.ts`, com a lista dos
  arquivos das fontes) e o `relatorioDoSelo` (o selo do `contrast.js`, sem a
  troca por preto/branco do aviso) de `packages/shared`, e o `sanitizarCss`
  de `@unificar/documentos/css` para o CSS livre da amostra.
- E2E: `apps/web/e2e/aparencia.spec.ts` (12 testes) e
  `apps/web/e2e/aparencia-visual.spec.ts` (3 imagens de referência em
  `aparencia-visual.spec.ts-snapshots/`); apoio em `e2e/apoio/aparencia.ts`
  (guarda e devolve a marca do banco; o `preparar.ts` desfaz uma execução
  cortada). Os dois rodam no fim da suíte, um de cada vez, também com
  `--workers=2` (projeto `exclusivos` do `playwright.config.ts`, com
  `workers: 1`, "teardown" de um projeto vazio do qual os outros dependem):
  numa rodada com dois workers e a Aparência no meio, o fundo da entrada e o
  logotipo enviados por ela apareciam nas telas dos outros specs e davam 404
  de imagem lá (sete falhas de `documentos-*` na primeira rodada completa).
  No mesmo projeto entraram specs de outras frentes que não convivem com
  outro rodando ao mesmo tempo e falhavam com `--workers=2` sem relação com
  a Aparência (já relatado na etapa API; nas rodadas desta etapa, de 4 a 9
  falhas por rodada, diferentes a cada vez): os que mudam algo de todos — o
  `intranet-permissoes` e o `documentos-permissoes` desligam o módulo (as
  telas do módulo nos outros specs davam 404), o `estados` e o
  `documentos-correcoes2` desligam todos os layouts de página (o
  `documentos-permissoes`, ao mesmo tempo, não cadastrava: "Nenhum layout de
  documento ativo"), o `documentos-fluxos` troca a fonte do layout padrão —
  e os que contam o que é de todos — o `documentos-correcoes` (seg-01 conta a
  auditoria da conta da Qualidade e web-01, os arquivos da pasta da
  unidade), o `documentos-listas` (as não lidas do sino da Qualidade) e o
  `nucleo-auditoria` (a ação mais recente da auditoria de todos). Só a
  configuração mudou; os specs ficaram como estavam. As referências da
  tela ficam sem o nome do projeto no arquivo (`snapshotPathTemplate` do
  projeto). Rodar só esta área, com o build feito:
  `DB_NAME=<banco> UNIFICAR_DB_NAME=<banco> pnpm --filter @unificar/web exec playwright test aparencia`.

### 14.2 Requisitos

| Req.      | Web                                                                                                                   | Onde / teste                                                                                                    |
| --------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| AP1–AP12  | servidor                                                                                                              | §13.2                                                                                                           |
| AP13–AP15 | feito: as folhas no shell (XA5); `Marca.variaveis` saiu do `/me` e do `/marca`                                        | e2e: a cor salva muda o topo e os botões sem recarregar; a folha troca de versão                                |
| AP16      | feito: 30 arquivos `woff2` em `{BASE}/fontes/` (latin e latin-ext dos pesos de §11)                                   | e2e: a Inter vem do próprio domínio, carrega e vira a fonte do corpo                                            |
| AP17      | feito: título "&lt;tela&gt; — &lt;nome&gt;", `theme-color`, favicon e ícone da tela inicial, nome do app no iOS       | e2e: título e favicon depois de salvar e na entrada                                                             |
| AP18      | servidor                                                                                                              | §13.2                                                                                                           |
| AP19      | feito: `tema-inicial.js` antes da primeira pintura                                                                    | e2e: reabrir com o escuro escolhido                                                                             |
| AP20      | feito: item do menu do usuário (com o alternador ou no modo "seguir o aparelho"), o menu fica aberto e o rótulo troca | e2e: sempre escuro, automático com `prefers-color-scheme` emulado, alternador                                   |
| AP21      | feito: "recolher" no modo recolhível (lembrado em `portalMenu`) e só ícones abrindo com o mouse ou o foco             | e2e: larguras, reabrir, passar o mouse; os itens mantêm o nome acessível (XA23)                                 |
| AP22      | feito: logotipo (ou o claro, com o topo escuro) no lugar do ícone e do nome curto                                     | e2e: enviar e remover o logotipo muda o topo na hora                                                            |
| AP23      | feito: `coresDoTema` e o evento `portal:tema` (`src/tema.ts`) para os gráficos                                        | —                                                                                                               |
| AP24      | feito: o Bootstrap segue a marca (`portal.css`), conferido na galeria                                                 | e2e visual                                                                                                      |
| AP25      | feito: centralizada e lado a lado, logo, mensagem, rodapé, largura do cartão, fundo                                   | e2e: entrada lado a lado sem sessão, no celular, e o login nela                                                 |
| AP26–AP29 | feito: saudação, linha de apoio, mural (com o tom), aviso sem módulos, os três formatos, colunas, ícones e descrição  | e2e: os três formatos, mural colado e filtrado, sem saudação (XA24), sem módulos                                |
| AP30–AP31 | feito: cartão do Moodle em outra aba; "Início" sem menu lateral                                                       | e2e `aparencia-revisao1.spec.ts` (fid1-10): os três formatos, `target`, `rel`, texto escondido e nome acessível |
| AP32      | feito: item só para o admin global; telas e amostras com "Acesso restrito aos administradores da plataforma."         | e2e: gestor de Documentos, usuário comum, sem sessão; a API recusa cada rota                                    |
| AP33–AP37 | feito: os cartões, rótulos, ajudas e faixas do PHP; restaurar com "manter imagens"; avisos de contraste               | e2e: restaurar mantendo as imagens; lado a lado com o PHP                                                       |
| AP38      | feito (XA6): a amostra muda ao digitar (espera menor) ou ao escolher (maior); claro e escuro; atualizar               | e2e: a cor digitada muda a amostra antes de salvar; esquema escuro pelo teclado                                 |
| AP39–AP42 | feito: salvar todos os campos, aviso de gravado e de CSS filtrado, recomeça com o que ficou no banco                  | e2e                                                                                                             |
| AP43–AP44 | feito (XA20): enviar e remover na hora, com confirmação e aviso; miniatura                                            | e2e: logotipo, favicon, fundo; arquivo que não é imagem recusado com o motivo                                   |
| AP45–AP47 | servidor; o CSS livre também filtrado na amostra                                                                      | §13.2                                                                                                           |
| AP48–AP54 | feito: salvar a atual, aplicar com confirmação, "em uso", ver antes em outra aba (XA11), desfazer, excluir            | e2e                                                                                                             |
| AP57–AP59 | feito: restaurar, exportar (arquivo `tema-<org>-<data>.json`), importar e as recusas                                  | e2e: exportar, mudar o arquivo, importar; arquivo que não é JSON                                                |
| AP60–AP61 | feito: o cartão só com mais de uma unidade ativa, placeholders do portal, contagem de personalizações (XA19)          | e2e: segunda unidade criada no banco do teste; unidade inexistente → 404 (XA12)                                 |
| AP62      | feito: a galeria de superfícies                                                                                       | e2e e e2e visual                                                                                                |
| AP63      | feito (XA16): o teste visual no e2e do app                                                                            | `aparencia-visual.spec.ts`                                                                                      |
| AP64–AP67 | servidor                                                                                                              | §13.2                                                                                                           |

Estados de toda tela: carregando, erro (com a mensagem do servidor) e
vazio (nenhum tema salvo); celular de 390 px sem rolagem lateral (Aparência,
galeria, Início, entrada); teclado e leitor de tela (rótulos ligados aos
campos, seletor de cor com nome próprio, selo com `title`, quadro da amostra
fora da ordem do Tab e `inert`, botões de esquema com `aria-pressed`); nenhum
erro de console nem recusa de CSP em nenhum e2e; o service worker não guarda
`/api`, as folhas da marca, as fontes nem os uploads (e2e).

### 14.3 Divergências e decisões desta etapa

As divergências de §5 que dependiam da tela estão feitas: XA1 (as fontes
vêm de `{BASE}/fontes/`; o e2e confere que nenhum pedido sai do domínio),
XA5 (o shell usa as folhas da marca), XA6 (a amostra montada na tela pelo
módulo único, por `postMessage`), XA11 (o tema salvo visto antes, em outra
aba, pela mesma amostra), XA16 (o teste visual no e2e do app, com
referências novas), XA18 (a amostra com o nome do formulário e a mesma
regra do topo do shell) e XA19 (a frase do logotipo por unidade saiu do
cartão). As novas desta etapa:

| #    | PHP                                                                                               | App                                                                                                                                            | Por quê                                                                      | Teste                                        |
| ---- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------- |
| XA22 | `.portal-avisos` é a caixa dos avisos de canto (contrato de classes estáveis, AP46)               | Os avisos de canto estão em `.portal-avisos-canto`; `.portal-avisos` é a caixa dos avisos de tela do app desde o piloto (os e2e dependem dela) | Técnica: o nome já estava em uso; trocar mexe em todas as frentes de uma vez | — (pendência do dono, §14.4)                 |
| XA23 | No menu recolhido e no de ícones, o rótulo some com `display: none`: o link fica sem nome (PDA13) | O rótulo some só da vista (recorte), o link continua "Aparência" para o leitor de tela; no modo ícones volta a aparecer com o mouse ou o foco  | Defeito puro (acessibilidade)                                                | e2e: o link pelo nome com o menu fechado     |
| XA24 | Sem saudação, o Início não tem título                                                             | Um `h1` "Início" visível só ao leitor de tela                                                                                                  | Acessibilidade (WCAG 2.4.6); nada muda na vista                              | e2e: sem saudação                            |
| XA25 | Com logotipo, o link do topo diz o nome duas vezes (o `alt` e o texto escondido; PDA14)           | `alt=""` no logotipo; o nome do link é o texto escondido, uma vez                                                                              | Defeito puro (acessibilidade); nada muda na vista                            | e2e: o nome acessível do link com o logotipo |

Detalhes de implementação, sem efeito visível: o "recolhido" só vale no modo
recolhível também no CSS (no PHP, só o trecho do `<head>` filtrava); a
amostra é `inert` e o quadro não recebe foco; o `index.html` já liga as
folhas sem versão (a primeira pintura sai com a marca), e o shell troca para
`?v=<versão>` quando o `/me` chega — a versão só faz o navegador trocar a
folha sem piscar; quem garante a folha nova é a revalidação: `marca.css` e
`marca-sessao.css` saem com `no-cache` (a segunda também `private`) e ETag,
com 304 quando nada mudou, e só o `css-livre.css` da versão atual tem cache
longo (revisão 1, carga1-06); o `GET /aparencia` passou a dizer a base
dos uploads (`baseUploads`), que a amostra usa para o `url(uploads/…)` do CSS
livre; o selo da cor usa o `relatorioDoSelo` (o do `contrast.js`, que mostra
"ok/aviso/erro" do par escolhido) e não o `relatorioDeContraste` do aviso,
que troca por preto ou branco.

### 14.4 Pendências

- **Dono**: as quatro decisões de §4 (fontes empacotadas, CSS livre como
  arquivo, SVG por lista de permissões, CSP sem o PHP) seguem como padrão a
  confirmar; XA22 — renomear a caixa dos avisos de tela do app (todas as
  frentes juntas, no fechamento) para devolver `.portal-avisos` aos avisos de
  canto, ou trocar o texto do contrato na galeria; PDA1, PDA2, PDA8, PDA9 e
  PDA12 como antes.
- **Publicar / etapa 11**: o que §13.4 lista, mais servir `{BASE}/fontes/`
  com cache longo (os nomes não mudam entre versões do mesmo pacote; ao
  atualizar o `@fontsource`, o arquivo muda de conteúdo com o mesmo nome — o
  cache do Nginx precisa de `max-age` curto ou o build precisa versionar a
  pasta).
- **Fechamento desta frente**: os casos do roteiro dos testadores da
  Aparência reescritos para o app (feito na etapa Integrar:
  [`roteiro-aparencia.md`](roteiro-aparencia.md), §15.3); o
  `scripts/test_visual.mjs` e as referências de `scripts/visual-ref/` ficam
  até a limpeza (o PHP não é alterado nesta frente).

---

## 15. Integração (etapa Integrar)

Etapa Integrar da frente 4 (23/12/2026, branch `migracao/etapa4-aparencia`):
rodada limpa, rotinas, o que cada etapa escreve no fechamento (plano, §5:
endereços antigos, roteiro dos testadores, colunas, rotinas), medição com
volume realista e as correções. Nenhuma mudança no núcleo.

### 15.1 Rodada limpa

Uma vez, no fim, depois das medições e com o roteiro escrito, na vaga de
comando pesado da máquina compartilhada (23/12/2026):

| Passo                                            | Resultado                                                                                                                                                  |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| apagar `node_modules`, `dist` e `*.tsbuildinfo`  | feito                                                                                                                                                      |
| recriar os bancos do `pnpm test` e do `pnpm e2e` | feito (`scripts/banco-local.php --recriar`)                                                                                                                |
| `pnpm install --frozen-lockfile --offline`       | ok                                                                                                                                                         |
| `pnpm typecheck`                                 | ok                                                                                                                                                         |
| `pnpm lint`                                      | falhou só no Prettier deste documento (o alinhamento das tabelas de §15.6, escritas nesta etapa); formatado e repetido: ok                                 |
| `pnpm test`                                      | shared 103, db 78, documentos 82, api 1 182 testes em 96 arquivos; 2 arquivos de medição pulados por padrão (só rodam com variável própria); nenhuma falha |
| `pnpm e2e --workers=2` (build de produção)       | 162 passaram, nenhum instável                                                                                                                              |
| `pnpm verificar:permkeys`                        | catálogo em dia (8 módulos, 248 permissões)                                                                                                                |

Depois da rodada só mudaram o teste do roteiro (fora do `pnpm test` e do
`pnpm e2e`), o `README.md` e este documento; `pnpm typecheck` e `pnpm lint`
repetidos antes do commit.

### 15.2 Rotinas do módulo

Não se aplica: a Aparência não tem rotina no cron do PHP (§3.4, AP66), nem
notificação, nem e-mail próprio. O que ela entrega às rotinas dos outros —
os Tokens que a casca do e-mail herda (AP12) — já está no diferencial da
casca e no da fila do núcleo (`porte-nucleo.md`), que usam o módulo único.
Não há tarefa no agendador nem `cron.executor` a conferir.

### 15.3 Roteiro dos testadores no ambiente de testes

Os casos da Aparência de `docs/roteiro-de-testes/administracao.md` (ADM-16
e ADM-17) foram reescritos para o app em
[`roteiro-aparencia.md`](roteiro-aparencia.md), com os mesmos códigos, mais
a parte da marca e do Início de ACESSO-01, ACESSO-02 e ACESSO-24 (a etapa 3
reescreve esses três casos por inteiro) e nove casos novos (APA-01 a
APA-09) para o que o roteiro do portal não cobria: tema escuro e
alternador, menu recolhível e galeria, temas salvos, exportar e importar,
logotipo e o SVG com script recusado (◆ XA3), entrada lado a lado, formatos
do Início e mural, recusa a quem não é administrador global e celular. As
contas e os dados são os do `scripts/ambiente-testes.php`; os casos que
mudam a marca desfazem o que mudaram (a Aparência vale para todos). Ele
substitui os casos da Aparência do roteiro do PHP no fechamento (etapa 11;
fora de `webapp/` é leitura nesta etapa).

Cada caso virou um teste no navegador, passo a passo e na ordem do roteiro:
`apps/web/e2e-ambiente/aparencia.roteiro.ts`, com a configuração própria
`apps/web/playwright.ambiente.config.ts` (fora do `pnpm e2e`; a mesma
configuração da frente 5, que roda os `*.roteiro.ts` da pasta). Só HTTP,
nenhuma leitura direta do banco, para servir também no VPS de testes; cada
caso confere ainda que nenhum pedido sai do domínio (as fontes, XA1) e que o
console não tem erro (fora o 4xx que o caso provoca de propósito). Como
rodar: `README.md`, "Roteiro dos testadores contra o ambiente de testes".

Execução: banco recém-semeado pelo `scripts/ambiente-testes.php`, a API do
build de produção servindo o app (porta da frente), um `php -S` servindo a
pasta de uploads como o Nginx serve `uploads/` (o `LEGACY_URL` da época
antes da virada, XA4), Chromium do e2e. O log da API (nível `warn` para
cima) também é conferido.

Resultado (23/12/2026; banco semeado de novo antes de cada execução): os 14
casos passam — ACESSO-01, ACESSO-02, ACESSO-24, ADM-16, ADM-17 e APA-01 a
APA-09 — em 1,1 min, sem pedido fora do domínio, sem erro no console e com
o log da API vazio do nível `warn` para cima. As execuções anteriores
pararam no próprio teste, nunca no app:

1. o 401 da sondagem da sessão na tela de entrada (`GET /api/auth/me` sem
   sessão) aparece no console do Chromium: é o caminho normal, e o teste
   desconta só esse 401, como os e2e (`vigia.permitir`);
2. `getByLabel('Saudação')` achava também o interruptor "Mostrar saudação":
   rótulo exato;
3. o menu do nome e o do sino usam a mesma classe `dropdown-menu`: o teste
   mira a lista do menu do nome;
4. numa rodada local, o logotipo enviado sai do `php -S` que faz o papel do
   Nginx em `uploads/` (outra porta, o `LEGACY_URL`), e o teste contava isso
   como "fora do domínio"; no VPS de testes os arquivos saem do mesmo
   domínio. A origem dos uploads pode ser declarada (`AMBIENTE_UPLOADS_URL`,
   `README.md`).

Nenhum defeito do app apareceu no roteiro. No fim da execução a marca do
ambiente está nos valores padrão (agora gravados um a um pelo "Restaurar
padrão" e pelos "Salvar" que desfazem cada caso), a lista "Desfazer" guarda
dois retornos (o de "Verde saúde" e o do próprio desfazer, como no PHP,
AP52) e o topo, o Início e a entrada voltam a ser os do banco recém-semeado.

### 15.4 Endereços antigos no tradutor

Feito na etapa API (AP67, §3.9): `?m=auth&a=portal`, `?m=admin&a=appearance`,
`?m=admin&a=surfaces`, `?m=admin&a=theme_preview&id=<n>` (id inválido →
sem destino) e `?m=admin&a=appearance_export` (não exato) no
`mapaDoNucleo` de `nucleo/tradutor.ts`; `index.php` sem `m` é o portal do
núcleo (NC63). `brand_css` e `manifest` são recursos, sem destino de tela
(a rota pública da etapa 11 responde pelo recurso novo). Testes:
`integracao/aparencia.test.ts`, "os endereços antigos da Aparência vão para
rotas internas; nada sai do domínio" (cada padrão, o id inválido e quatro
links que tentam sair do domínio). Conferido nesta etapa; nada mudou.

### 15.5 Colunas lidas e gravadas

A lista de §10 foi conferida contra as consultas do código desta etapa
(`nucleo/aparencia/marca.ts`, `temas.ts`, `unidades.ts`, `gravacao.ts`,
`rotas/aparencia.ts`, `contextos/estatico.ts`): nada a acrescentar. Em
resumo, para o levantamento único de privilégios da etapa 11:

| Tabela          | Lê                                                                                                        | Grava                                                                                             |
| --------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `settings`      | `setting_key`, `setting_value` (`brand.%`, `org_name`)                                                    | `setting_key`, `setting_value` (`brand.%`, `org_name`), pela visão de configurações               |
| `brand_themes`  | `id`, `name`, `description`, `values_json`, `is_snapshot` (`applied_at` só é escrito; revisão 1, fid1-11) | `INSERT(name, description, values_json, is_snapshot, created_by)`, `UPDATE(applied_at)`, `DELETE` |
| `doc_hospitals` | `id`, `name`, `is_active`, `deleted_at`                                                                   | —                                                                                                 |
| `audit_log`     | —                                                                                                         | `INSERT` (`user_id`, `module`, `action`, `entity`, `entity_id`, `details`, `ip_address`)          |

`users` não é lido (o autor do tema não aparece na tela, AP66); a sessão
vem do Redis do núcleo.

### 15.6 Medições

`apps/api/test/integracao/aparencia-medicoes.test.ts`, só com
`MEDIR_APARENCIA=1` (fora do `pnpm test`; como rodar: `README.md`,
"Medição da Aparência"). Numa cópia do banco de testes (apagada no fim),
com a marca inteira preenchida — CSS do administrador de 16 357 bytes (o
teto de 16 384 caracteres de AP41), mural de 3 788 caracteres, tema
automático com alternador, menu recolhível, Início em lista —, 50 unidades
ativas a mais com as 7 chaves da identidade própria (397 linhas `brand.%`),
2 000 outras linhas em `settings` e 5 000 temas salvos (um em cada dez com
o CSS de 16 KB). App: `fastify.inject` no mesmo processo, consultas contadas
nas conexões do mysql2 deste processo, pico de memória de UM pedido acima do
que estava vivo depois de uma coleta. PHP: `php -S` com o `memory_limit`
(256 MB) e o `max_execution_time` da produção, tempo visto pelo cliente e o
pico de memória do próprio pedido (`auto_prepend_file` só da medição).
Máquina compartilhada (4 CPUs, outras frentes rodando): os tempos valem
como ordem de grandeza.

**Toda página** (200 pedidos cada; no app, o que o navegador pede a cada
página aberta; no PHP, a marca vem desenhada dentro de cada página):

| Pedido                                   | p50 |  p95 | máx. | Consultas | Pico do heap | Resposta |
| ---------------------------------------- | --: | ---: | ---: | --------: | -----------: | -------: |
| `GET /api/auth/me` (marca, tela, Início) | 7,1 | 14,1 | 21,0 |         7 |       1,9 MB |   4,9 KB |
| `GET /marca-sessao.css` (com unidade)    | 2,7 |  5,0 |  7,2 |         2 |       1,0 MB |  14,6 KB |
| `GET /marca.css`                         | 2,0 |  4,9 |  8,0 |         1 |       1,0 MB |  14,6 KB |
| `GET /css-livre.css?v=` (filtra ao ler)  | 2,2 |  7,2 | 11,3 |         1 |       1,0 MB |  16,1 KB |
| `GET /api/marca` (entrada)               | 3,3 |  8,7 | 12,8 |         1 |       1,1 MB |   0,5 KB |
| `GET /manifest.webmanifest`              | 1,9 |  7,1 | 18,4 |         1 |       0,7 MB |   0,5 KB |
| PHP `index.php` (Início, 30 pedidos)     | 8,7 | 16,8 | 17,4 |         — |       1,9 MB |  32,8 KB |
| PHP `?m=auth&a=brand_css` (30)           | 4,8 |  8,5 |  9,7 |         — |       1,9 MB |  16,0 KB |

(tempos em ms)

**A tela de Aparência** (50 pedidos cada; o PHP desenha tudo numa página):

| Pedido                                             |  p50 |  p95 | máx. | Consultas | Pico do heap |                     Resposta |
| -------------------------------------------------- | ---: | ---: | ---: | --------: | -----------: | ---------------------------: |
| `GET /api/aparencia` (valores do portal)           |  5,1 |  9,5 | 11,5 |         3 |       1,1 MB |                      21,1 KB |
| `GET /api/aparencia/temas` (5 000, 200 na lista)   | 12,7 | 22,8 | 38,9 |         6 |       3,9 MB |                      30,1 KB |
| `GET /api/aparencia/unidades` (51)                 |  7,1 | 16,1 | 19,5 |         4 |       1,0 MB |                       6,2 KB |
| `GET /api/aparencia/galeria`                       |  5,1 | 14,8 | 17,8 |         2 |       0,9 MB |                       1,8 KB |
| `GET /api/aparencia/exportar`                      |  4,0 |  8,6 | 11,6 |         2 |       0,9 MB |                      21,1 KB |
| `GET /api/aparencia/temas/:id/valores` (CSS 16 KB) |  6,9 | 13,9 | 16,2 |         3 |       1,6 MB |                      20,9 KB |
| PHP `?m=admin&a=appearance` (10 pedidos)           |  275 |  299 |  299 |         — |      48,8 MB | **13,7 MB** (os 5 000 temas) |
| PHP `?m=admin&a=surfaces` (10)                     | 11,2 | 20,6 | 20,6 |         — |       1,9 MB |                      49,9 KB |

**Gravações** (no app, cada pedido com uma mudança de verdade, para o
de/para da auditoria não ficar vazio):

| Gesto                                                       |  p50 |  p95 | máx. | Consultas | Pico do heap |
| ----------------------------------------------------------- | ---: | ---: | ---: | --------: | -----------: |
| `PUT /api/aparencia` (CSS e mural cheios; 30)               | 17,2 | 29,6 | 29,9 |        48 |       2,5 MB |
| `POST /temas/:id/aplicar` (retorno e poda; 30)              | 19,3 | 46,5 | 49,2 |        61 |       2,6 MB |
| `POST /importar`, arquivo exportado de 1,3 KB (20)          | 13,6 | 26,9 | 26,9 |        48 |       1,6 MB |
| `POST /importar`, arquivo de 256 KB, o teto (20)            | 15,9 | 28,3 | 28,3 |        48 |       1,8 MB |
| `POST /imagens/login_bg`, PNG de 2 MB (10)                  | 16,1 | 34,0 | 34,0 |         8 |       1,1 MB |
| `POST /imagens/logo`, SVG de 2 MB com 25 285 elementos (10) |  328 |  421 |  421 |         8 |      45,2 MB |
| PHP "Salvar aparência" com a marca cheia (10)               |  292 |  327 |    — |         — |      48,8 MB |

O "Salvar" do PHP inclui a volta para a página da Aparência (o
redirecionamento), que lista os 5 000 temas; o PUT do app só grava. As 48
consultas do PUT são, como no PHP, uma por chave gravada (o
`INSERT … ON DUPLICATE KEY UPDATE` de cada uma), mais a leitura, a trava e
a auditoria; com a trava da marca, a gravação é uma transação.

**Ao mesmo tempo:**

| Carga                                                                    | Resultado                                                                    |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| 100 páginas abertas juntas (troca de plantão): `/me` + folha + CSS livre | 300 pedidos em 0,8 s; 1 007 consultas; pico do heap +63,9 MB; todos 200      |
| 10 aplicações de tema juntas (a trava em fila)                           | 0,18 s para as 10; no fim, 5 retornos (o teto) e o `theme_id` de um aplicado |

Leitura dos números:

- O que toda página pede custa ~12 ms e 11 consultas somados (o `/me` já
  existia; a Aparência acrescenta ao `/me` a leitura de `brand.%`, uma
  consulta, e duas folhas de uma ou duas consultas cada). O PHP desenha a
  mesma marca dentro de cada página no mesmo tempo. Nada a otimizar.
- A lista de temas tem teto (200 próprios e 200 retornos, §3.1): com 5 000
  temas, 30 KB e 13 ms. O PHP lista todos sem teto (PDA16): 13,7 MB de HTML
  e 48,8 MB de memória por abertura da tela, e cada gesto da tela volta para
  ela.
- O SVG de 2 MB é o único pedido caro: ~0,3 s de CPU dentro do pedido (o
  leitor restrito lê e reescreve a árvore inteira; o perfil mostra o tempo
  espalhado entre ler, escrever e o coletor de lixo, sem um ponto quente) e
  45 MB de heap passageiro. Só o administrador global envia, e o teto de 2 MB
  limita o pior caso; fica como está. **Revisão 1 (carga1-01):** esse não era
  o pior caso — um `<style>` de 2 MB com 58 camadas aninhadas levava ~21 s de
  CPU no filtro de CSS do SVG. O CSS do SVG agora tem teto de 128 KB e o que
  é proibido recusa na hora: o mesmo arquivo é recusado em menos de 1 s (§16).
  **Revisão 2 (carga2-01):** também não era — a conferência das funções de
  CSS (`conferirFuncoes`) era quadrática numa sequência longa de letras sem
  "(": um `fill` de 100 KB parava o processo inteiro (todas as rotas, as
  anônimas também) por 8 s, e 2 MB, por dezenas de minutos; o teto de 2 MB
  não limitava nada. Agora a conferência é uma passada só e o `semControles`
  é uma substituição nativa: `fill` de 2 MB em ~20 ms, `<style>` de 128 KB em
  ~10 ms (§17).
- O CSS de 16 KB é filtrado a cada leitura (o `css-livre.css`, a versão no
  `/me`): 2 ms. Não precisa de cache. (Revisão 1, carga1-02: as folhas são
  pedidas por toda página, por todos; o último CSS calculado e a marca lida
  do banco passaram a ficar guardados, §16.)

### 15.7 Achados e correções

| #   | Achado                                                                                                                                                      | Onde    | Destino                                                                                                                                                                                                                                                                                                                                                                     |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | PDA15: um `>` (combinador de filho) no CSS do administrador esvazia o CSS inteiro — o `CssSanitizer::clean` do PHP faz isso, e o app, fiel, também          | medição | §6, para o dono: o app só muda junto com a decisão de §4 sobre o CSS livre (servido como arquivo, o risco do `</style>` não existe); o aviso da tela já aparece                                                                                                                                                                                                             |
| 2   | PDA16: a tela da Aparência do PHP lista todos os temas, sem teto (5 000 temas: 13,7 MB de HTML, 48,8 MB e 275 ms por abertura, e cada gesto volta para ela) | medição | §6; o app já tem teto (200 próprios e 200 retornos); nada a mudar no app                                                                                                                                                                                                                                                                                                    |
| 3   | O SVG de 2 MB custa ~0,3 s de CPU e 45 MB de heap passageiro                                                                                                | medição | perfil sem ponto quente; só o administrador global envia e o teto de 2 MB limita o pior caso; fica (§15.6). Revisão 1: o pior caso real era o `<style>` aninhado (~21 s, carga1-01), agora com teto (§16). Revisão 2: também não era — um atributo de 100 KB de letras levava 8 s (a conferência das funções era quadrática, carga2-01); agora linear, 2 MB em ~20 ms (§17) |
| 4   | Quatro ajustes no próprio teste do roteiro (o 401 da sondagem, um rótulo exato, o menu do nome, a origem dos uploads)                                       | roteiro | corrigidos no teste (§15.3); o app não mudou                                                                                                                                                                                                                                                                                                                                |
| 5   | Prettier das tabelas novas de §15.6                                                                                                                         | rodada  | formatado                                                                                                                                                                                                                                                                                                                                                                   |

Código do app: nenhuma mudança nesta etapa — nada do que se achou era
defeito do app, então não há teste de regressão novo além do próprio
roteiro e da medição. Fora do app, só o apoio de teste
`apps/api/test/apoio/servidorPhp.ts` ganhou a opção `porta` (para a medição
usar a faixa de portas da frente na máquina compartilhada; o mesmo texto da
frente 5, para a junção não conflitar) e a configuração
`apps/web/playwright.ambiente.config.ts`, também igual à da frente 5.

### 15.8 Estado final de cada requisito

| Req.      | Estado final                                                                                  | Onde está a prova                                                                                                                                                                                                                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AP1–AP5   | feito                                                                                         | `aparencia-catalogos`, diferencial "marca", `presetsJson`                                                                                                                                                                                                                                                           |
| AP6–AP11  | feito (módulo único `tokens.ts`, usado pela API e pela tela)                                  | diferencial de tokens, gabarito de contraste (`test_contraste.php` migrado), herança com `print.*`                                                                                                                                                                                                                  |
| AP12      | feito no e-mail e no papel; o cartaz (etapa 6) e a etiqueta (etapa 7) importam o mesmo módulo | `email/casca.ts`, `documentos/paleta.ts`                                                                                                                                                                                                                                                                            |
| AP13–AP16 | feito (folhas da marca, fontes empacotadas, XA1, XA5)                                         | diferencial byte a byte, e2e, roteiro APA-01                                                                                                                                                                                                                                                                        |
| AP17–AP24 | feito                                                                                         | e2e, roteiro ADM-16, APA-01, APA-02, APA-05                                                                                                                                                                                                                                                                         |
| AP25      | feito (a moldura da entrada; o login em si é da etapa 3)                                      | e2e, roteiro ACESSO-01, APA-06                                                                                                                                                                                                                                                                                      |
| AP26–AP31 | feito                                                                                         | diferencial contra a página do PHP (título, apoio e mural em `aparencia-gravacao.test.ts`; as 48 combinações de formato, colunas, descrição e ícones no e2e `aparencia-revisao2.spec.ts`, fid2-02), e2e (o cartão do Moodle em `aparencia-revisao1.spec.ts`, fid1-10), roteiro ACESSO-02, ACESSO-24, ADM-16, APA-07 |
| AP32–AP42 | feito                                                                                         | diferencial de gravação, integração, e2e, roteiro ADM-16, ADM-17, APA-08                                                                                                                                                                                                                                            |
| AP43–AP44 | feito (XA20)                                                                                  | diferencial, integração, e2e, roteiro APA-05, APA-06                                                                                                                                                                                                                                                                |
| AP45      | substituído por XA3 (leitor restrito de SVG)                                                  | integração (corpus de ataques e de editores), roteiro APA-05, medição do SVG de 2 MB                                                                                                                                                                                                                                |
| AP46–AP47 | feito (XA2; PDA15 fica para o dono)                                                           | diferencial `customCss*`, integração, roteiro ADM-17                                                                                                                                                                                                                                                                |
| AP48–AP54 | feito (XA10, XA11)                                                                            | diferencial, integração (concorrência), e2e, roteiro APA-03, medição com 5 000 temas                                                                                                                                                                                                                                |
| AP55–AP56 | não portado (XA15)                                                                            | —                                                                                                                                                                                                                                                                                                                   |
| AP57–AP59 | feito                                                                                         | diferencial, e2e, roteiro ADM-16, APA-04, medição do importar                                                                                                                                                                                                                                                       |
| AP60–AP61 | feito (XA12); o ambiente de testes tem uma unidade só, então o roteiro não passa pelo cartão  | integração, e2e, medição com 51 unidades                                                                                                                                                                                                                                                                            |
| AP62–AP63 | feito (XA16: o teste visual no e2e do app, referências novas)                                 | `aparencia-visual.spec.ts`, roteiro APA-02                                                                                                                                                                                                                                                                          |
| AP64–AP66 | feito                                                                                         | matriz da integração, auditoria no diferencial, LGPD na integração, roteiro APA-08                                                                                                                                                                                                                                  |
| AP67      | feito                                                                                         | §15.4                                                                                                                                                                                                                                                                                                               |

As divergências XA1–XA25 ficam como em §13.3 e §14.3; as quatro decisões de
§4 continuam como padrão a confirmar pelo dono. A revisão 1 mudou parte
destes requisitos: o estado depois dela está em §16.5.

### 15.9 O que fica

- **Dono:** as quatro decisões de §4; PDA1 e PDA2 no PHP em produção; PDA8,
  PDA9, PDA12; XA22; PDA15 (o CSS com `>`) e PDA16 (a lista de temas sem
  teto no PHP), novos desta etapa; PDA17 (o mural leva o IP de quem abre o
  Início a terceiros, LGPD no PHP em produção) e PDA18–PDA25, da revisão 1
  (§16).
- **Etapa Publicar desta frente / etapa 11:** o que §13.4 e §14.4 listam
  (visão de configurações com `brand.%`, GRANT de `brand_themes` e
  `doc_hospitals`, `uploads/branding` gravável pelo Node, cabeçalho dos SVG no
  Nginx — já no modelo desde a revisão 1, falta aplicar —, `UPLOADS_URL=/uploads`,
  cache de `{BASE}/fontes/`).
- **Etapa 11:** o roteiro da Aparência (`roteiro-aparencia.md`) substitui
  ADM-16 e ADM-17 em `docs/roteiro-de-testes/`; o `scripts/test_visual.mjs` e
  as referências de `scripts/visual-ref/` saem na limpeza.

---

## 16. Revisão, rodada 1

Quatro revisões (segurança, fidelidade, telas, carga e implantação) e as
verificações delas confirmaram 31 achados: 3 de segurança (seg1), 11 de
fidelidade (fid1), 10 de tela (web1) e 7 de carga e implantação (carga1).
Todos foram tratados. Cada correção tem um teste de regressão que falhava
antes e passa depois: o defeito foi reintroduzido (o código antigo de volta,
por `git stash` ou trocando a função), o teste falhou pelo motivo certo, e a
troca foi desfeita (§16.2). Os achados que pediam só registro (fid1-06,
fid1-09, fid1-10, fid1-11) estão registrados e, quando cabia, testados.

### 16.1 O que mudou, por achado

| Id        | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                     | Teste que cobre                                                                                                                                                                                                            |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| seg1-01   | Senha e código da entrada (`Entrar.tsx`) e da troca de senha (`TrocarSenha.tsx`) sem controle do React: o atributo `value` nunca recebe o que se digita. O CSS livre servido (`folhas.ts`) e a amostra (`Amostra.tsx`) passam por `semSeletorDeValor` (`packages/shared`), que neutraliza o seletor de atributo sobre `value` em qualquer grafia (`*\|`, `\|`, `ns\|`, comentário dentro do colchete, escape `va\lue`) sem tirar a regra (XA29) | e2e `aparencia-revisao1.spec.ts` "seg1-01" (37 regras `input[type=password][value$=…]`: o atributo fica vazio e nenhum pedido do vazamento sai); `shared/test/aparencia-revisao1.test.ts`; integração "seg1-01 (servidor)" |
| seg1-02   | Leitor de SVG (`svg.ts`): funções de CSS só de uma lista, barra invertida recusada (fecha `\75rl(`), `image-set` e as outras funções que buscam fora recusadas; Nginx com a CSP `sandbox` nos SVG de `uploads/branding/` e o `smoke-test.sh` conferindo (XA34)                                                                                                                                                                                  | `unidade/aparencia-svg.test.ts` "seg1-02"; `smoke-test.sh` seção 5 no ensaio                                                                                                                                               |
| seg1-03   | Mural com `<img>` de outro endereço: a gravação avisa (`muralImagemDeFora`); a CSP já não deixava carregar (XA28). O defeito do PHP é PDA17                                                                                                                                                                                                                                                                                                     | integração "seg1-03 e web1-01"                                                                                                                                                                                             |
| fid1-01   | Teto do `PUT /aparencia` de 64 KB para 1 MB; CSS e mural cortados e gravados como no PHP; acima do teto, 413 com mensagem própria (XA26)                                                                                                                                                                                                                                                                                                        | integração "fid1-01" (três casos)                                                                                                                                                                                          |
| fid1-02   | Tema importado lido por `jsonDecodePhp`: BOM, surrogate solto e mais de 512 níveis recusados como pelo `json_decode`                                                                                                                                                                                                                                                                                                                            | diferencial `aparencia-json-php.test.ts` "fid1-02"                                                                                                                                                                         |
| fid1-03   | Números do JSON guardados com o texto de origem (`NumeroJson`) e convertidos como o `(string)` do PHP (`textoDoNumeroPhp`): inteiros grandes, expoentes, `-0`                                                                                                                                                                                                                                                                                   | diferencial `aparencia-json-php.test.ts` "fid1-03" (corpus e o tema da revisão, PHP 8.4 e 8.3)                                                                                                                             |
| fid1-04   | Imagem acima de 2 MB: "Imagem maior que 2 MB." pelos dois caminhos (teto do pedido e leitor do arquivo)                                                                                                                                                                                                                                                                                                                                         | integração "fid1-04"                                                                                                                                                                                                       |
| fid1-05   | A galeria pinta com a unidade da sessão, a mesma folha da página                                                                                                                                                                                                                                                                                                                                                                                | integração "fid1-05"                                                                                                                                                                                                       |
| fid1-06   | Registro: o manifesto sai com `no-cache` e ETag (o PHP manda `max-age=3600`), em XA30                                                                                                                                                                                                                                                                                                                                                           | integração "carga1-06"                                                                                                                                                                                                     |
| fid1-07   | `relatorioDoSelo` igual ao `contrast.js`: `##abc`, espaço inseparável e cor inválida (a reserva é o azul `#0d5c8f` do `contrast.js`)                                                                                                                                                                                                                                                                                                            | `shared/test/aparencia-revisao1.test.ts` "fid1-07": o `contrast.js` do PHP rodando num `vm`, 484 pares escolhidos e 1 000 sorteados                                                                                        |
| fid1-08   | Nome curto "0" cai para o nome (o `?:` do PHP), no manifesto e no `/me`                                                                                                                                                                                                                                                                                                                                                                         | integração "fid1-08"                                                                                                                                                                                                       |
| fid1-09   | Registro e teste: o 52º tema com o mesmo nome responde 422 (o PHP dá 500: XA31, PDA18)                                                                                                                                                                                                                                                                                                                                                          | integração "fid1-09"                                                                                                                                                                                                       |
| fid1-10   | Teste novo do cartão do Moodle nos três formatos; XA32 registra o `noreferrer` e o texto escondido; §14.2 e §15.8 apontam o teste                                                                                                                                                                                                                                                                                                               | e2e "fid1-10"                                                                                                                                                                                                              |
| fid1-11   | Documentação: `applied_at` só é escrito (§3.8, §10, §15.5)                                                                                                                                                                                                                                                                                                                                                                                      | integração "carga1-03" (o GRANT por coluna sem `SELECT(applied_at)`)                                                                                                                                                       |
| web1-01   | Cor inválida: o campo fica marcado (`is-invalid`, `aria-invalid`, mensagem ligada), recebe o foco, e nada é enviado; o servidor, se receber, mantém a anterior e avisa (XA27)                                                                                                                                                                                                                                                                   | e2e "web1-01"; integração "seg1-03 e web1-01"; diferencial de gravação                                                                                                                                                     |
| web1-02   | Alterações não salvas: confirmação ao trocar de tela pelos links do app, ao sair pelo menu (uma pergunta só, com o texto da Aparência: `avisoDeAlteracoes()` em `sessao.ts`) e ao fechar a aba                                                                                                                                                                                                                                                  | e2e "web1-02"                                                                                                                                                                                                              |
| web1-03   | Contraste de pelo menos 4,5:1 nas peças da galeria nos temas claro, escuro e "seguir o aparelho" (texto apagado, selos, botões de contorno por `color-mix`, alertas)                                                                                                                                                                                                                                                                            | e2e "web1-03"                                                                                                                                                                                                              |
| web1-04   | Nome longo no topo do celular: cortado com reticências, com `title`; o botão do menu fica na tela                                                                                                                                                                                                                                                                                                                                               | e2e "web1-04" (360 px, nome de 120 caracteres)                                                                                                                                                                             |
| web1-05   | "Importar tema": o campo de arquivo alcançável pelo Tab (escondido só da vista) e anel de foco no rótulo                                                                                                                                                                                                                                                                                                                                        | e2e "web1-05"                                                                                                                                                                                                              |
| web1-06   | Links do mural no formato antigo (relativo, com barra, absoluto do próprio host) traduzidos para o app no `/me`; o de fora fica                                                                                                                                                                                                                                                                                                                 | integração "web1-06"                                                                                                                                                                                                       |
| web1-07   | O alternador decide pelo tema que está na tela (`telaEscura()` em `tema.ts`), não só pelo atributo: o primeiro clique troca. A cor pintada do fundo enganava com tema claro e fundo escuro: trocada pelo modo da paleta na correção das correções (§18)                                                                                                                                                                                         | e2e "web1-07"                                                                                                                                                                                                              |
| web1-08   | Logotipo da entrada com `alt=""` (o nome já está escrito logo abaixo)                                                                                                                                                                                                                                                                                                                                                                           | e2e "web1-08"                                                                                                                                                                                                              |
| web1-09   | Cabeçalhos de cartão como títulos de nível 2 em Aparência, Temas, Unidades e Galeria; a unidade dentro do acordeão, nível 3                                                                                                                                                                                                                                                                                                                     | e2e "web1-09"                                                                                                                                                                                                              |
| web1-10   | Campo da cor na coluna `col-lg-4` e com largura mínima para os 7 caracteres                                                                                                                                                                                                                                                                                                                                                                     | e2e "web1-10" (1200 e 1400 px)                                                                                                                                                                                             |
| carga1-01 | CSS do SVG com teto de 128 KB e recusa imediata do que é proibido: o `<style>` de 2 MB aninhado, que levava ~21 s de CPU, é recusado em menos de 1 s                                                                                                                                                                                                                                                                                            | `unidade/aparencia-svg.test.ts` "carga1-01"                                                                                                                                                                                |
| carga1-02 | Marca guardada na memória do processo por `MARCA_CACHE_MS` (renovada pela gravação) e o último CSS livre calculado guardado; teto por IP `RATE_LIMIT_ESTATICO_PER_MIN` nas rotas da marca (o arquivo fixo do tema não conta); as duas chaves em `.env.example` e `webapp.env.modelo` (XA30)                                                                                                                                                     | integração "carga1-02" (dois casos)                                                                                                                                                                                        |
| carga1-03 | O `INSERT` de `brand_themes` cita só as colunas do PHP; o comentário de `webapp-privilegios.txt` traz o GRANT por coluna planejado                                                                                                                                                                                                                                                                                                              | integração "carga1-03" (um usuário do banco com exatamente esse GRANT salva tema)                                                                                                                                          |
| carga1-04 | A espera pela trava da marca é uma fila do processo, sem segurar conexão do pool; o prazo de 15 s vale para a fila e a trava juntas (passou, 503)                                                                                                                                                                                                                                                                                               | integração "carga1-04" (com a trava presa por fora, 12 gravações e o `/me` rápido)                                                                                                                                         |
| carga1-05 | A lista de temas não lê o `values_json` inteiro: as bolinhas vêm de `JSON_EXTRACT`                                                                                                                                                                                                                                                                                                                                                              | integração "carga1-05"                                                                                                                                                                                                     |
| carga1-06 | ETag e 304 nas folhas, no manifesto e no trecho do tema; `marca-sessao.css` passa de `no-store` a `private, no-cache`; a frase de §14.3 corrigida (XA30)                                                                                                                                                                                                                                                                                        | integração "carga1-06"; `aparencia.test.ts` (cabeçalho de `marca-sessao.css`)                                                                                                                                              |
| carga1-07 | A sobra `.part` de um envio interrompido, com mais de 2 h, sai no envio seguinte                                                                                                                                                                                                                                                                                                                                                                | integração "carga1-07"                                                                                                                                                                                                     |

Os testes de integração citados estão em
`apps/api/test/integracao/aparencia-revisao1.test.ts`; o e2e, em
`apps/web/e2e/aparencia-revisao1.spec.ts` (no projeto `exclusivos`, em
série).

### 16.2 Prova: falha antes, passa depois

- **Servidor** (`aparencia-revisao1.test.ts`, 18 testes): com o `src` antigo
  da API, 17 falham — fid1-01 (3), fid1-04, fid1-05, fid1-08, seg1-03,
  web1-01, web1-06, seg1-01, carga1-06, carga1-02 (2), carga1-04 (15 s),
  carga1-05, carga1-03 e carga1-07. Passa só o fid1-09: o app já respondia
  422, e o achado pedia registro e teste. Com o novo, os 18 passam.
- **SVG** (`aparencia-svg.test.ts`, 17): com o `svg.ts` antigo, 16 falham (o
  de 2 MB levou 19,4 s); com o novo, 17 passam.
- **JSON do PHP** (`aparencia-json-php.test.ts`, 3): com a leitura antiga, 2
  falham (BOM, surrogate e 512 níveis aceitos; os números com outro texto);
  com a nova, os 3 passam no PHP 8.4 e no 8.3.
- **Pacote compartilhado** (`shared/test/aparencia-revisao1.test.ts`, 6): com
  o `relatorioDoSelo` antigo, 3 falham (fid1-07); com `semSeletorDeValor`
  devolvendo o texto como veio, 2 falham (seg1-01); restaurados, os 6
  passam.
- **Telas** (`aparencia-revisao1.spec.ts`, 11): com o `apps/web/src` antigo
  (build refeito, a API nova), cada teste rodado sozinho falha pelo seu
  motivo — seg1-01 (o atributo `value` com a senha), web1-01 (sem
  `is-invalid`), web1-02 (nenhuma pergunta), web1-03 (77 peças abaixo de
  4,5:1), web1-04 (o fim do botão em 1 080 px numa tela de 360), web1-05
  (`outline: none`), web1-07 (continua escuro depois do clique), web1-08
  (`alt` com o nome), web1-09 (nenhum título de nível 2) e web1-10 (61 px de
  texto numa caixa de 22 px). O fid1-10 passa nos dois: o cartão já estava
  certo e faltava o teste. Com o novo, os 11 passam.

Testes que mudaram por causa das correções (o comportamento novo é o
pedido): `aparencia.test.ts` (o teto de 1 MB, a mensagem de 2 MB, o
cabeçalho de `marca-sessao.css`), `aparencia-gravacao.test.ts` (o aviso de
cor de XA27, onde o PHP fica calado) e `aparencia-tokens.test.ts` (compara
os valores sem o envelope `NumeroJson`). A referência visual `aparencia-linux.png`
(`aparencia-visual.spec.ts`) foi refeita: com as cores em três colunas
(web1-10), a tela ficou 76 px mais alta; as referências da galeria não
mudaram.

### 16.3 Divergências e defeitos do PHP novos

- Divergências XA26–XA34 em §5.
- Defeitos do PHP PDA17–PDA25 em §6. **PDA17** (o mural leva o IP e o
  horário de quem abre o Início a terceiros) é de LGPD no PHP em produção e
  vai para o dono; os outros são de acessibilidade ou de borda, sem
  urgência.
- O cabeçalho dos SVG no Nginx (XA34) protege também os SVG que o PHP gravou
  (PDA1), assim que o modelo for aplicado na produção.

### 16.4 Documentação e implantação corrigidas

- §3.1: o cache e o ETag de cada rota estática; §3.8, §10 e §15.5:
  `applied_at` só é escrito; §14.2 e §15.8: a prova do cartão do Moodle;
  §14.3: a frase do `?v=` (a revalidação é que garante a folha nova);
  §15.6 e §15.7: o pior caso do SVG.
- `deploy/vps/nginx/unificar.conf`: a CSP dos SVG de `uploads/branding/`;
  `deploy/vps/smoke-test.sh`: a isca SVG; `deploy/vps/mariadb/webapp-privilegios.txt`:
  o comentário de `brand_themes` com o GRANT por coluna;
  `webapp.env.modelo` e `.env.example`: `RATE_LIMIT_ESTATICO_PER_MIN` e
  `MARCA_CACHE_MS`.
- Ensaio local (`ensaio-local.sh subir`, `validar`, `testar`): o
  `smoke-test.sh` passou com 138 conferências, entre elas o SVG com a CSP
  `sandbox` e os cabeçalhos do servidor mantidos; `nginx -t`,
  `shellcheck` e as telas do PHP sem erro.

### 16.5 Estado final dos requisitos afetados

| Req.      | Estado final                                                                                                                              | Prova                                                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| AP13–AP16 | feito; as folhas com ETag e a marca guardada na memória (XA30)                                                                            | integração carga1-02, carga1-06                       |
| AP18      | feito; nome curto "0" como no PHP (fid1-08); `no-cache` com ETag no lugar do `max-age=3600` (XA30)                                        | integração fid1-08, carga1-06                         |
| AP19–AP20 | feito; o primeiro clique do alternador troca o tema (XA33)                                                                                | e2e web1-07                                           |
| AP21–AP22 | feito; nome longo no celular sem tirar o botão do menu da tela (XA33)                                                                     | e2e web1-04                                           |
| AP24      | feito; contraste de pelo menos 4,5:1 nas superfícies, nos três temas (XA33)                                                               | e2e web1-03                                           |
| AP25      | feito; logotipo da entrada com `alt=""` (XA33)                                                                                            | e2e web1-08                                           |
| AP28      | feito; links antigos do mural traduzidos; aviso da imagem de fora (XA28)                                                                  | integração web1-06, seg1-03                           |
| AP30      | feito (XA32)                                                                                                                              | e2e fid1-10                                           |
| AP33–AP37 | feito; títulos de seção, campo da cor inteiro, cor inválida marcada (XA27, XA33); selo igual ao `contrast.js`                             | e2e web1-01, web1-09, web1-10; shared fid1-07         |
| AP39–AP42 | feito; teto de 1 MB com mensagem própria (XA26); aviso de cor (XA27); confirmação ao sair com alterações (XA33)                           | integração fid1-01, web1-01; e2e web1-02              |
| AP43–AP44 | feito; o texto do PHP para mais de 2 MB; sobras `.part` apagadas                                                                          | integração fid1-04, carga1-07                         |
| AP45      | substituído por XA3 e endurecido por XA34 (lista de funções, teto do CSS, CSP no Nginx)                                                   | `aparencia-svg.test.ts`, `smoke-test.sh` no ensaio    |
| AP46      | feito; seletor sobre `value` neutralizado (XA29); cache por versão com ETag (XA30)                                                        | e2e seg1-01, integração seg1-01, carga1-06            |
| AP48–AP54 | feito; 52º tema com o mesmo nome → 422 (XA31); lista sem o `values_json`; `INSERT` só com as colunas do PHP; espera da trava fora do pool | integração fid1-09, carga1-05, carga1-03, carga1-04   |
| AP57–AP59 | feito; o arquivo lido como o `json_decode` e os números como o `(string)` do PHP; "Importar tema" pelo teclado (XA33)                     | diferencial `aparencia-json-php.test.ts`, e2e web1-05 |
| AP62      | feito; a galeria com a unidade da sessão; contraste e títulos (XA33)                                                                      | integração fid1-05, e2e web1-03, web1-09              |

Os outros requisitos ficam como em §15.8. As quatro decisões de §4
continuam como padrão a confirmar pelo dono; PDA17 se junta a PDA1 e PDA2
como defeitos do PHP em produção para ele.

---

## 17. Revisão, rodada 2

Quatro revisões (segurança, fidelidade, telas, carga e implantação) e as
verificações delas confirmaram 15 achados: 3 de segurança (seg2), 2 de
fidelidade (fid2), 5 de tela (web2) e 5 de carga e implantação (carga2).
fid2-01 e web2-02 são o mesmo defeito, visto por duas lentes, e foram
tratados juntos. Todos foram tratados. Cada correção tem um teste de
regressão que falhava antes e passa depois: o código antigo de volta (por
`git stash` dos `src`), o teste falhou pelo motivo certo, e a troca foi
desfeita (§17.2). fid2-02 era lacuna de teste: o diferencial novo passa nos
dois (o Início já batia com o PHP).

### 17.1 O que mudou, por achado

| Id                | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Teste que cobre                                                                                                                                                                                                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| seg2-01           | Os links do mural são trocados na própria árvore do sanitizador (`sanitizarHtmlTrocandoLinks`, `packages/documentos`): só o atributo `href` de cada `<a>`, já analisado e filtrado, e a serialização escapa `<` e `>` nos atributos. A expressão regular de web1-06 (`traduzirLinksDoMural`) saiu: ela achava um `<a href='…'>` escrito dentro do texto de um `title`, reescrevia com aspas duplas e fechava o atributo — `<meta http-equiv=refresh>`, `<img>` e campo de senha viravam marcação no Início de todos (XA13)                                                                                                                                                                                                                                        | integração `aparencia-revisao2.test.ts` "seg2-01" (PUT, importar e o controle); e2e "seg2-01" (nenhum `meta`, `img#injetado` ou `input#campo-injetado`; a página fica em `/app/` depois de 3,5 s; nenhum pedido para fora)                                                           |
| seg2-02           | O CSS livre é lido e servido com as quebras de linha do navegador (`quebrasDoCss`: CR, FF e CRLF viram LF) antes do `semSeletorDeValor`; o campo de login da entrada deixou de ser controlado (`defaultValue` com o último login enviado, para voltar da verificação em duas etapas) (XA29)                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `shared/test/aparencia-revisao2.test.ts` "seg2-02"; integração "seg2-02" (PUT e importar); e2e "seg2-02" (12 regras depois de um CR, numa linha só; digitar 000.000.001-91: o atributo `value` vazio e nenhum pedido; o navegador lê a regra neutralizada)                           |
| seg2-03           | `@font-face` sai do CSS livre servido e da amostra (`semFontFace` e `cssLivreParaServir` no módulo compartilhado, usados por `folhas.ts` e `Amostra.tsx`), inteira e em qualquer grafia ou lugar; o gravado continua o do PHP (XA35, PDA26)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `shared/test/aparencia-revisao2.test.ts` "seg2-03"; integração "seg2-03"; e2e "seg2-03" (12 faces por caractere aplicadas ao `#login`: nenhuma fonte pedida antes nem depois de digitar)                                                                                             |
| fid2-01 e web2-02 | `corPropria` no módulo único: `topbar_bg` ou `dark_primary` igual à primária vale como vazia na paleta escura (que então clareia, também nos bancos salvos pelo PHP), na gravação (`salvarValores`: igual à primária do mesmo envio grava NULL — salvar, importar e aplicar tema) e na tela (as duas aparecem vazias, com a cor efetiva no lugar do texto e no seletor; o "Salvar" as manda vazias) (XA36, PDA27)                                                                                                                                                                                                                                                                                                                                                 | e2e "fid2-01 e web2-02" (gesto real: salvar sem mexer, escolher "Sempre escuro" pela tela, todo texto da galeria ≥ 4,5:1, inclusive links e `.text-primary`; trocar só a primária: o topo acompanha); integração (três casos); diferencial `aparencia-tokens.test.ts` "XA36"; shared |
| fid2-02           | O diferencial do Início que o §7.1 promete: o DOM do `index.php` do PHP e o do `/app/` nas 48 combinações de `home_layout` × `home_columns` × `home_show_desc` × `home_show_icons` (título, tom, linha de apoio, mural e saudação girando): título, linha de apoio, classe do mural, da linha e das colunas, e, por cartão em comum, classe, ícone e descrição. §7.1 e §15.8 dizem o que cobre o quê                                                                                                                                                                                                                                                                                                                                                              | e2e `aparencia-revisao2.spec.ts` "fid2-02"                                                                                                                                                                                                                                           |
| web2-01           | O bloco do app na folha da marca (`cssDoAppDaMarca`, com a mesma troca de paleta do `cssDaMarca`): `--portal-alerta-texto` é o texto do tema só na paleta escura; na clara vale o `--portal-<estado>-text` (calculado contra o fundo suave, como no PHP) e o alerta da primária usa `--portal-alerta-primaria` (a primária escurecida até 4,5:1 sobre o fundo suave). Com o Grafite (fundo escuro no modo claro), o texto claro do tema caía sobre o fundo suave claro (XA33; PDA28 para o tema pronto). Cobria só os alertas: o resto da camada (texto secundário, código, botões contornados, link-botão, título do menu) continuava a misturar com o texto do tema e piorava a galeria e a Aparência com o Grafite — corrigido na correção das correções (§18) | e2e "web2-01" (aplicar o Grafite pela tela: o aviso "Tema aplicado" e os alertas da galeria ≥ 4,5:1; a galeria inteira em `aparencia-revisao3.spec.ts`); shared "web2-01"                                                                                                            |
| web2-03           | A camada de contraste nas telas reais: selos `badge-ativo`/`valido`/`proximo`/`desligado`/`vencido` e o botão de entrar pela luminância do fundo (cor relativa), o botão contornado marcado ou sob o mouse, o selo claro `bg-primary-subtle text-primary` com a cor da marca escura o bastante, o link-botão do conteúdo ("Desfazer…") e o cabeçalho das tabelas de Documentos com a mistura do `.text-muted` (XA33; PDA19 ampliado)                                                                                                                                                                                                                                                                                                                              | e2e "web2-03" (todo texto visível da entrada, das listas e da configuração de Documentos, do formulário com "Enviar arquivo" marcado e da Aparência, nos três temas; as peças que o revisor mediu têm de estar na conta)                                                             |
| web2-04           | O rótulo das cores quebra a linha (`flex-wrap`) e o selo de contraste quebra o próprio texto dentro da coluna (`.badge.portal-contraste`) (XA33; PDA29). A referência visual `aparencia-linux.png` foi refeita (16 px a mais em 1400 px)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | e2e "web2-04" (1200, 1280 e 1400 px: o selo dentro da coluna, sem cobrir outro rótulo, dentro do cartão)                                                                                                                                                                             |
| web2-05           | `resolverHrefDoMural` (`marca.ts`): o link relativo do mural (`./index.php?…`, `../index.php`, `?m=…`, `index.php`) é resolvido contra o `/index.php` do próprio host antes do tradutor, como o navegador o resolvia no PHP; fragmento, outra pasta e link de fora ficam                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | integração "web2-05"                                                                                                                                                                                                                                                                 |
| carga2-01         | `conferirFuncoes` numa passada só, com a mesma decisão da expressão regular (o nome começa no primeiro caractere que não é dígito da sequência), e `semControles` com uma substituição nativa (XA34)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `unidade/aparencia-svg.test.ts` "carga2-01" (`fill` de 2 MB, `<style>` de 128 KB e `path` compacto em menos de 300 ms; a mesma decisão)                                                                                                                                              |
| carga2-02         | O SVG reescrito também tem o teto de 2 MB: acima, "Imagem maior que 2 MB." (413), sem gravar (XA3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | integração "carga2-02" (400 KB de aspas que crescem 6 vezes)                                                                                                                                                                                                                         |
| carga2-03         | Logo, favicon e fundo com 0644 (o temporário nasce 0640 e o link mantém o modo; o SVG reescrito nasce 0644); a pasta que o próprio Node criar ganha o+rx; se o modo não puder ser dado, o arquivo gravado sai e a resposta é 500. A pendência da pasta gravável pelo Node (§12) anota os bits que o Nginx precisa                                                                                                                                                                                                                                                                                                                                                                                                                                                 | integração "carga2-03"                                                                                                                                                                                                                                                               |
| carga2-04         | Ao subir (`onReady`, antes do listen), todas as sobras `.envio-<16 hex>.part` de `uploads/branding` saem, sem olhar a idade; antes de cada envio continua o filtro de 2 h                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | integração "carga2-04" (um `.part` de segundos some no `onReady` de um processo novo; outro nome fica)                                                                                                                                                                               |
| carga2-05         | O comentário de `MARCA_CACHE_MS` no `.env.example`: a guarda vale para as folhas, o manifesto e o `tema-inicial.js`; o `/me` lê do banco a cada pedido (o `webapp.env.modelo` e o §15.6 já diziam isso)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | documentação                                                                                                                                                                                                                                                                         |

Os testes estão em `apps/api/test/integracao/aparencia-revisao2.test.ts`,
`apps/api/test/unidade/aparencia-svg.test.ts`,
`packages/shared/test/aparencia-revisao2.test.ts`,
`apps/api/test/diferencial/aparencia-tokens.test.ts` ("XA36") e
`apps/web/e2e/aparencia-revisao2.spec.ts` (projeto `exclusivos`, em série).

### 17.2 Prova: falha antes, passa depois

- **Pacote compartilhado** (`shared/test/aparencia-revisao2.test.ts`, 15):
  com o `src` antigo do pacote, 14 falham; passa só o controle (a cor do
  topo igual à primária já desenhava o mesmo topo).
- **Servidor** (`aparencia-revisao2.test.ts`, 13): com o `src` antigo da API,
  do pacote compartilhado e do de documentos, 12 falham; passa o controle (o
  link de verdade continua traduzido).
- **SVG** (`aparencia-svg.test.ts`, 4 novos): com o `svg.ts` antigo, o `fill`
  de 2 MB não terminou em 90 s (processo morto pelo `timeout`), o `<style>`
  de 128 KB levou 24,3 s e o `path` compacto, 3,1 s; "a mesma decisão" passa
  nos dois (a semântica foi mantida de propósito). Com o novo: 2 MB em ~20 ms.
- **Diferencial** (`aparencia-tokens.test.ts`, "XA36"): com a paleta antiga,
  a do app com `dark_primary` = primária é a do PHP com a cor fixada.
- **Telas** (`aparencia-revisao2.spec.ts`, 8): com o `src` antigo das quatro
  partes (build refeito), cada teste rodado sozinho — seg2-01 (a página foi
  para `phish.example/entrar`), seg2-02 (o atributo `value` com
  000.000.001-91), seg2-03 (cinco fontes pedidas: d-45, d-48, d-46, d-49 e
  d-57), fid2-01 (a "Cor do topo" aparece com `#0d5c8f`), web2-01 (o aviso
  "Tema aplicado" a 1,03:1), web2-03 (77 textos abaixo de 4,5:1: os `th` a
  4,33:1 no claro; os selos a 3,94 e 4,1:1, o selo claro a 2,85:1 e o
  "Enviar arquivo" marcado a 3,92:1 no escuro e no automático) e web2-04 (em
  1200 px o selo de "Sucesso / conforme" termina em 536 px numa coluna que
  termina em 439) falham. O fid2-02 passa nos dois: o Início já batia com o
  PHP, faltava o teste. Com o novo, os 8 passam.

Testes que mudaram por causa das correções: `aparencia-tokens.test.ts` (o
PHP é consultado com `dark_primary` vazio quando ele é igual à primária —
XA36 — e dois casos novos na lista da paleta) e a referência visual
`aparencia-linux.png` (os selos que quebram a linha); as referências da
galeria não mudaram.

### 17.3 Divergências e defeitos do PHP novos

- Divergências XA35 e XA36 em §5; XA3, XA13, XA29, XA33 e XA34 ampliadas.
- Defeitos do PHP PDA26 a PDA29 em §6, e PDA19 ampliado. Nenhum é urgente de
  segurança, LGPD ou perda de dado no PHP em produção: PDA26 pede o admin
  global (ou um tema de terceiro importado) e só revela ao próprio servidor o
  conjunto dos caracteres distintos do login; PDA27 a PDA29 são de
  acessibilidade e uso.
- Padrões a confirmar pelo dono: XA35 entra junto com §4 item 2 (o CSS livre
  servido como arquivo e filtrado); XA36 muda, para melhor e de forma
  visível, o tema escuro das instalações que salvaram a Aparência no PHP.

### 17.4 Documentação e implantação

- §7.1 e §15.8 (o diferencial do Início); §12 (os modos de
  `uploads/branding` para o Nginx); §15.6 e §15.7 (o custo do SVG); AP36 e
  AP37 (as duas cores que seguem a primária); `.env.example`
  (`MARCA_CACHE_MS`).
- `deploy/vps` não mudou: o modo 0644 é do código, e a pasta gravável pelo
  Node continua pendência da etapa Publicar, com a nota de §12. Sem ensaio
  nesta rodada.

### 17.5 Estado final dos requisitos afetados

| Req.      | Estado final                                                                                                                    | Prova                                                         |
| --------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| AP13–AP14 | feito; primária no escuro igual à primária clareia (XA36); o bloco do app com o texto dos alertas por paleta (web2-01)          | shared, diferencial "XA36", e2e fid2-01, web2-01              |
| AP24      | feito; 4,5:1 na galeria e nas telas reais medidas, nos três temas (XA33)                                                        | e2e web1-03, web2-03                                          |
| AP25      | feito; o login da entrada sem controle do React (XA29)                                                                          | e2e seg2-02                                                   |
| AP26–AP31 | feito; o diferencial das 48 combinações contra o PHP                                                                            | e2e fid2-02                                                   |
| AP28      | feito; links trocados na árvore (seg2-01) e relativos resolvidos (web2-05) (XA13)                                               | integração seg2-01, web2-05; e2e seg2-01                      |
| AP36–AP37 | feito; as duas cores que seguem a primária aparecem vazias (XA36); selos dentro da coluna (XA33)                                | e2e fid2-01, web2-04                                          |
| AP39–AP42 | feito; igual à primária grava vazio (XA36)                                                                                      | integração fid2-01 e web2-02                                  |
| AP43–AP45 | feito; conferência linear (carga2-01), teto do reescrito (carga2-02), 0644 (carga2-03), sobras ao subir (carga2-04) (XA3, XA34) | unidade carga2-01; integração carga2-02, carga2-03, carga2-04 |
| AP46      | feito; quebras de linha do navegador (XA29) e sem `@font-face` (XA35)                                                           | shared, integração e e2e seg2-02 e seg2-03                    |

Os outros requisitos ficam como em §15.8 e §16.5.

## 18. Revisão: correção das correções

A verificação das correções da rodada 2 achou dois itens que não ficaram
certos: web2-01 (a camada de contraste das rodadas 1 e 2 só tratava os
alertas; com o Grafite, o resto da camada piorava a galeria e a Aparência) e
web1-07 (o alternador decidia pela cor pintada do fundo; com tema claro e
fundo escuro, o primeiro clique não fazia nada). Os dois foram tratados, cada
um com testes que falham antes e passam depois (§18.2). O bloco idêntico ao
do PHP (`cssDaMarca`) não mudou: o diferencial byte a byte continua o mesmo.

### 18.1 O que mudou, por achado

| Id      | O que mudou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Teste que cobre                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| web2-01 | A camada de contraste (`portal.css`, "web1-03" e "web2-03") misturava `.text-muted`, `code`, `btn-outline-*` e o link-botão sempre com o `--portal-text`, e o título do menu com o `--portal-sidebar-text`. Na paleta clara o `--portal-text` é escolhido pelo fundo da página (`#e5e7eb` com o Grafite), mas os cartões continuam brancos: a mistura levava a peça para o texto claro (texto secundário a 3,03:1, código a 2,62:1, botões contornados de 1,43 a 3,07:1). Agora o bloco do app na folha da marca (`cssDoAppDaMarca`) publica, por paleta, `--portal-texto-superficie` (na clara, o texto que contrasta com a superfície, `textoSobre`; na escura, o do tema), `--portal-link-superficie` (na clara, o link escurecido até 4,5:1 sobre a superfície; na escura, o link da paleta) e `--portal-texto-menu` (o texto do menu quando passa de 4,5:1 sobre o fundo dele, senão o que contrasta). No `portal.css`, `--portal-camada-texto` e `--portal-camada-link` são o alvo das misturas: o texto do tema sobre a página; o da superfície dentro do que pinta `--portal-surface` (cartão, janela, painel lateral, `.bg-white`, aviso de canto, painel de filtros, barra de setor e barra do editor); de novo o do tema dentro dos componentes que repintam com o tema (tabela, item de lista, menu suspenso, sanfona). O título do menu mistura com `--portal-texto-menu`. Nos temas de fábrica nada muda (superfície = `#212529` = texto do tema; link = o da paleta; menu = o texto do menu) — as referências visuais continuam as mesmas (XA33; PDA28) | shared `aparencia-revisao3.test.ts` "web2-01" (superfície, menu, link e as misturas da camada ≥ 4,5:1 sobre o cartão nos oito temas prontos e no Grafite do revisor, e sobre a página nos temas prontos); e2e `aparencia-revisao3.spec.ts` "web2-01: com o Grafite…" (o Grafite aplicado pela tela; na galeria, na Aparência e em Documentos controlados nenhuma peça da camada abaixo de 4,5:1, e toda outra peça abaixo de 4,5:1 também está abaixo na página equivalente do PHP, medida na mesma rodada) e "web2-01: menu escuro…" (fundo `#111827`, menu `#0b1220`, primária `#60a5fa`: título do menu e camada ≥ 4,5:1) |
| web1-07 | `alternarTema` (`tema.ts`) decide pelo modo da paleta aplicada, não pela cor pintada: cada bloco de paleta do bloco do app publica `--portal-esquema: escuro` ou `claro`, com os mesmos seletores do `cssDaMarca` (`:root`, o `@media` do modo automático e `[data-portal-theme]`), e o alternador o lê por `getComputedStyle`; sem a variável (folha ainda não carregada), vale o atributo e, sem ele, o aparelho. Saiu o `telaEscura()` da rodada 1 (luminância do fundo da página): com tema claro e fundo escuro (o Grafite) ele lia "escuro", o clique gravava "claro" e nada mudava (XA33; PDA21, que ganhou o caso espelhado do PHP)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | shared "web1-07" (o esquema de cada paleta; para cada bloco da folha do PHP, um bloco do app com o mesmo seletor e o esquema da paleta dele, em três marcas × modos × alternador); e2e "web1-07: tema claro com fundo escuro…" (aparelho claro e escuro: o 1º clique leva ao escuro, o 2º volta ao claro, conferindo o fundo) e "web1-07: seguir o aparelho" (o 1º clique leva ao oposto do aparelho, claro e escuro)                                                                                                                                                                                                        |

Os testes estão em `packages/shared/test/aparencia-revisao3.test.ts` e
`apps/web/e2e/aparencia-revisao3.spec.ts` (projeto `exclusivos`, em série).

### 18.2 Prova: falha antes, passa depois

- **Pacote compartilhado** (`aparencia-revisao3.test.ts`, 6): com o
  `tokens.ts` de antes, os 6 falham (o bloco do app não tem
  `--portal-esquema`, `--portal-texto-superficie`, `--portal-link-superficie`
  nem `--portal-texto-menu`); com o novo, os 6 passam.
- **Telas** (`aparencia-revisao3.spec.ts`, 4): com a API e a web de antes
  (build guardado antes da mudança), cada teste rodado sozinho — "web2-01:
  com o Grafite" falha com 56 peças da camada abaixo de 4,5:1 (botões
  contornados de 1,43 a 3,07:1, texto secundário a 3,03:1, código a 2,62:1,
  o "Filtrar" do painel de filtros); "web2-01: menu escuro" falha com 64 (os
  títulos do menu a 3,16:1 entre elas); "web1-07: tema claro com fundo
  escuro" falha no 1º clique com o aparelho claro (o atributo fica
  "claro" e a página não muda). "web1-07: seguir o aparelho" passa nos dois:
  é o controle (no modo automático a cor pintada já batia). Com o build novo,
  os 4 passam.
- **Medida da tela inteira** (todo texto visível, contraste com o fundo
  composto), peças abaixo de 4,5:1 com o Grafite, antes → depois (PHP): galeria
  54 → 26 (30), Aparência 106 → 86 (92), Documentos controlados 14 → 9 (31);
  com o Grafite do revisor: 61 → 30, 113 → 90 e 15 → 7. O que sobra é o
  defeito do tema pronto (PDA28), igual no PHP: o texto da paleta sobre os
  cartões brancos (cabeçalhos, rótulos, legenda das cores, texto de ajuda,
  linhas `table-warning`/`table-danger`, selos `light`/`dark`) e os links
  sobre o fundo escuro.

Testes que mudaram por causa das correções: `aparencia-revisao2.test.ts` (o
bloco escuro do app aceita as variáveis novas depois do texto dos alertas).
As referências visuais (`aparencia-visual.spec.ts`) não mudaram, e
`aparencia.spec.ts`, `aparencia-revisao1.spec.ts` e
`aparencia-revisao2.spec.ts` passam sem mudança.

### 18.3 Divergências e defeitos do PHP

- Nenhuma divergência nova: XA33 ampliada (a camada inteira pela paleta; o
  alternador pelo modo da paleta).
- PDA21 ganhou o caso espelhado (modo "sempre claro" num aparelho escuro) e
  PDA28 o estado do app. Nenhum defeito novo do PHP; nada urgente de
  segurança, LGPD ou perda de dado.
- `deploy/vps` não mudou. Sem ensaio nesta etapa.

### 18.4 Estado final dos requisitos afetados

| Req.      | Estado final                                                                                                         | Prova                                      |
| --------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| AP13–AP14 | feito; o bloco do app publica, por paleta, o esquema, o texto e o link da superfície e o texto do menu               | shared `aparencia-revisao3.test.ts`        |
| AP19–AP20 | feito; o primeiro clique do alternador troca o tema também com tema claro e fundo escuro (XA33)                      | e2e web1-07 (`aparencia-revisao3.spec.ts`) |
| AP24      | feito; 4,5:1 na camada inteira também com o Grafite; o que sobra abaixo é o do PHP (PDA28), comparado no mesmo teste | e2e web2-01 (`aparencia-revisao3.spec.ts`) |

Os outros requisitos ficam como em §15.8, §16.5 e §17.5.

---

## 19. Conferência final

Conferência final da etapa 4 (23/12/2026): a crítica de completude (o PHP da
área, AP1–AP67 e XA1–XA36 contra o código, os testes e os documentos), as
lacunas corrigidas com teste e a rodada limpa numa cópia limpa do branch.

### 19.1 O que a crítica achou

| #   | Achado                                                                                                                                                                                                                                                              | Tipo                       | Destino                                                                                                                                                                                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FA1 | AP47 (o aviso "O CSS gravado abaixo não passa inteiro pelo filtro…") tinha a conta testada contra o PHP (`customCssFiltrado` no diferencial de tokens), mas nem a rota (`GET /aparencia`, `cssFiltradoAoServir`) nem o aviso na tela                                | requisito sem teste        | integração `aparencia-fechamento.test.ts` "AP47" (CSS com `@import` gravado direto no banco → `true`, e o `css-livre.css` já sai sem ele; só espaços nas pontas ou vazio → `false`); e2e `aparencia-fechamento.spec.ts` "AP47" (o aviso aparece no cartão e some sem ele) |
| FA2 | AP48 (sem a tabela `brand_themes`, a lista some e salvar devolve "Não foi possível salvar o tema.") sem teste nenhum                                                                                                                                                | requisito sem teste        | integração "AP48": numa cópia do banco, a tabela renomeada → lista `disponivel: false`, salvar 422 com a mensagem do PHP, a tela continua abrindo; o nome volta no fim e a lista volta com os prontos semeados (AP49)                                                     |
| FA3 | AP23 (cores para gráficos) dado como feito sem prova: `coresDoTema` (`src/tema.ts`) não tem uso nesta etapa — o primeiro gráfico é o da etapa 2 (Documentos parte 2), que tem leitor próprio (`Grafico.tsx` daquele branch)                                         | requisito sem teste        | e2e "AP23": o alternador dispara um `portal:tema` por clique e, nesse momento, as variáveis que `coresDoTema` lê já são as do outro tema; para a junção: o `Grafico.tsx` da etapa 2 passa a usar `coresDoTema` (§19.4)                                                    |
| FA4 | `arquitetura.md` ainda dizia que as variáveis chegam por CSSOM "até a etapa Telas" (saíram na etapa Telas, XA5) e não citava o que as revisões mudaram (fila da trava, ETag, teto por IP, CSS livre servido sem `[value]` e `@font-face`, `portal:tema`)            | documentação desatualizada | corrigido                                                                                                                                                                                                                                                                 |
| FA5 | `deploy/vps/README.md`: a linha de `uploads/branding` da tabela do `.htaccess` não citava o bloco novo dos SVG (CSP `sandbox`), e as variáveis da Aparência no `webapp.env` (`UPLOADS_URL`, `RATE_LIMIT_ESTATICO_PER_MIN`, `MARCA_CACHE_MS`) não estavam no runbook | documentação desatualizada | corrigido (a linha da tabela e um parágrafo "Aparência no `webapp.env`")                                                                                                                                                                                                  |
| FA6 | `migracao-total.md`: sem a nota de fechamento da etapa 4 em N8, e o passo 9 do runbook do dia D não pedia `UPLOADS_URL=/uploads` (sem ele a CSP continua listando o endereço do PHP depois da virada, a decisão do dono que esta etapa deixou pronta)               | item de fechamento         | corrigido (nota datada em N8; `UPLOADS_URL` no passo 9)                                                                                                                                                                                                                   |
| FA7 | O sumário deste documento parava em §17; o comentário de `LEGACY_URL` em `config.ts` ainda dizia que ele "vira UPLOADS_URL na limpeza" (o `UPLOADS_URL` já existe desde a etapa API)                                                                                | documentação desatualizada | corrigido                                                                                                                                                                                                                                                                 |

Conferido e sem lacuna: as 14 rotas de `/aparencia` contra as ações de
`admin.php` (`appearance`, `appearance_save`, `appearance_export`,
`theme_save/apply/delete/preview`, `appearance_unit_save`, `surfaces`; o
`appearance_preview` virou a amostra da web, XA6/XA11); cada XA com o teste
que a prova; os itens de fechamento da §5 do plano (tradutor §15.4, roteiro
§15.3, colunas §15.5, nenhuma rotina §15.2); nenhum achado das revisões
voltou (os testes de `aparencia-revisao1/2/3` continuam na suíte). Nenhum
defeito novo do PHP; nenhuma mudança no núcleo.

### 19.2 Prova

Os dois testes de integração novos falham com o código quebrado de
propósito e passam com o código atual: com `cssFiltradoAoServir: false` fixo
na rota, "AP47" falha (`expected false to be true`); com a tabela ausente
tratada como erro em `temasDisponiveis`, "AP48" falha (`expected 500 to be
200`). O e2e "AP23" prova o contrato que os gráficos usam (o evento e as
variáveis no momento do evento); "AP47" na tela, o aviso ligado ao campo.

### 19.3 Rodada limpa

Numa cópia limpa do branch (`git clone` do worktree, `config.php` copiado,
sem `node_modules`, `dist` nem `*.tsbuildinfo`, bancos recriados), na vaga de
comando pesado da máquina compartilhada, com o commit das correções acima
(23/12/2026):

| Passo                                                                                 | Resultado                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile --offline`                                            | ok                                                                                                                                                                                                                                       |
| `pnpm typecheck`                                                                      | ok                                                                                                                                                                                                                                       |
| `pnpm lint`                                                                           | ok                                                                                                                                                                                                                                       |
| `pnpm test`                                                                           | shared 130, db 78, documentos 82, api 1 241 (17 pulados; 101 arquivos, 2 de medição pulados por padrão); nenhuma falha                                                                                                                   |
| `pnpm e2e --workers=2` (build de produção)                                            | 187 passaram, nenhum instável                                                                                                                                                                                                            |
| `pnpm verificar:permkeys`                                                             | catálogo em dia                                                                                                                                                                                                                          |
| diferenciais da área no PHP 8.4 (`PHP_BIN=/opt/php84/bin/php`, 5 arquivos)            | 51 passaram                                                                                                                                                                                                                              |
| `php tests/caracterizacao/verificar.php` (8.3)                                        | "OK: 7 alvo(s) idênticos ao golden (346 divergência(s) aprovada(s) em excecoes.json)" — o PHP não mudou de comportamento                                                                                                                 |
| `php tests/ambiente/testar.php` (8.3)                                                 | "PASSOU: 199 ok, 0 falha(s)"                                                                                                                                                                                                             |
| `bash -n` e `shellcheck -x` do `deploy/vps/smoke-test.sh`                             | ok                                                                                                                                                                                                                                       |
| ensaio local do VPS (`subir --recriar-banco`, `validar`, `testar`, `parar`, `limpar`) | saída 0: `nginx -t` com o app ligado e desligado, shellcheck de todo o `deploy/vps` sem aviso, 138 conferências do smoke-test (entre elas o SVG de `uploads/branding` com a CSP `sandbox` e os cabeçalhos do servidor), login e 21 telas |

Depois da rodada só mudou este documento (§19.3 a §20); `pnpm lint` repetido
antes do commit.

### 19.4 O que a junção com o branch principal precisa saber

- **Núcleo alterado por esta etapa** (sem defeito de núcleo achado nesta
  conferência): `nucleo/marca.ts` (virou fachada de `nucleo/aparencia/`),
  `nucleo/tradutor.ts` (os padrões AP67), `nucleo/email/casca.ts` e
  `nucleo/documentos/{paleta,pagina,arquivos}.ts` (módulo único e
  `UPLOADS_URL`), `nucleo/uploads.ts` (novo), `servidor.ts` (CSP),
  `contextos/{autenticado,estatico}.ts`, `config.ts` (`UPLOADS_URL`,
  `MARCA_CACHE_MS`, `RATE_LIMIT_ESTATICO_PER_MIN`), `rotas/{conta,publicas}.ts`
  e, no pacote `documentos`, `sanitizarHtml.ts` (`sanitizarHtmlTrocandoLinks`)
  e o `package.json` (export `./css`). O teste `integracao/nucleo-arquivos.test.ts`
  ganhou a correção de corrida da etapa API.
- **Menu e catálogo:** `web/src/menus.ts` ganhou "Aparência" em
  Administração (e o `layouts.spec.ts` confere o item); nenhuma chave nova no
  catálogo de permissões (tudo é `ADMIN_GLOBAL`), `verificar:permkeys` em dia.
- **Privilégios:** `deploy/vps/mariadb/webapp-privilegios.txt` ganhou a linha
  de `brand_themes` (`-`, com o GRANT por coluna planejado no comentário); os
  GRANT entram na etapa 11.
- **Web compartilhada:** `Shell.tsx`, `ComSessao.tsx`, `main.tsx`,
  `marca.ts`, `sessao.ts`, `Entrar.tsx`, `TrocarSenha.tsx`, `Inicio.tsx`,
  `estilos/portal.css` e `telas.css` (a camada de contraste por paleta, que
  vale para todas as telas), `index.html`, `vite.config.ts` (fontes e folhas)
  e o `playwright.config.ts` (projeto `exclusivos`; spec novo que muda algo de
  todos entra na lista `EXCLUSIVOS`).
- **Gráficos (etapa 2):** o `Grafico.tsx` do branch de Documentos parte 2 tem
  um leitor de cores próprio que ouve `portal:tema`; na junção ele passa a usar
  `coresDoTema` (`web/src/tema.ts`, AP23), que lê as mesmas variáveis com as
  mesmas reservas do `PortalTheme` do PHP.
- **Docs compartilhados:** `arquitetura.md`, `migracao-total.md` (nota em N8,
  passo 9 do dia D), `README.md` do webapp e `deploy/vps/README.md`.
- **Dependências:** `@fontsource/{inter,roboto,open-sans,lato,nunito-sans}`
  5.3.1 no `apps/web` (`pnpm-lock.yaml`).

### 19.5 Estado final dos requisitos afetados

| Req. | Estado final                                                                                                           | Prova                                              |
| ---- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| AP23 | feito; o contrato dos gráficos (`portal:tema` com as variáveis já trocadas) provado; o primeiro gráfico é o da etapa 2 | e2e `aparencia-fechamento.spec.ts` "AP23"          |
| AP47 | feito; rota e tela                                                                                                     | integração e e2e "AP47" (`aparencia-fechamento`)   |
| AP48 | feito                                                                                                                  | integração "AP48" (`aparencia-fechamento.test.ts`) |

Os outros requisitos ficam como em §15.8, §16.5, §17.5 e §18.4. As quatro
decisões de §4 continuam como padrão a confirmar pelo dono.

---

## 20. Velocidade do porte

Números da etapa 4 inteira, para comparar com os portes anteriores
([`porte-documentos.md`](porte-documentos.md#20-velocidade-do-porte), §20;
[`piloto-intranet.md`](piloto-intranet.md#13-velocidade-do-porte), §13) e
conferir a estimativa do plano ([`migracao-total.md`](migracao-total.md#11-estimativa),
§5 e §11). Mesmo critério dos outros: linhas totais e "de código" (sem linha
em branco nem linha só de comentário), contadas na conferência final por um
script de rascunho sobre o diff de `webapp/` e `deploy/` desde `9ec2aea`
(arquivos novos inteiros; nos alterados, as linhas acrescentadas; sem o
`pnpm-lock.yaml` e sem as referências PNG).

### 20.1 O que foi portado (PHP)

| Parte                                                                                                                                                                                                                            | Arquivos |    Linhas | De código |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------: | --------: | --------: |
| PHP (`admin_appearance.php`, `Branding.php`, `Tokens.php`, `Themes.php`, `Layout.php`, `layout.php`, `bare.php`, `appearance_preview.php`, `surfaces.php` inteiros; os trechos de §1.1 de `auth.php`, `admin.php` e `index.php`) |       12 |     4 004 |     3 136 |
| JS e CSS (`contrast.js`, `preview.js`, `app.css` inteiros; os trechos de `app.js`)                                                                                                                                               |        4 |     1 178 |       954 |
| SQL (`sql/migrations/014_temas.sql`)                                                                                                                                                                                             |        1 |        36 |        19 |
| **Total portado**                                                                                                                                                                                                                |   **17** | **5 218** | **4 109** |
| Testes do PHP que mudaram de casa (`scripts/test_contraste.php`, `scripts/test_visual.mjs`)                                                                                                                                      |        2 |       331 |       239 |

Fora da conta: o `CssSanitizer.php` e o `HtmlSanitizer.php` (já portados no
piloto, usados sem mudança), o núcleo da etapa 1 (auditoria, tradutor,
contextos) e os chamadores dos Tokens nas etapas 6 a 8.

### 20.2 O que foi escrito (TypeScript, testes e publicação)

| Código                                                                                                                                                                                            | Arquivos |    Linhas | De código |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------: | --------: | --------: |
| API (`nucleo/aparencia/`, 9 arquivos; `rotas/aparencia.ts`, `nucleo/uploads.ts`; alterados: marca, tradutor, casca, paleta, papel, arquivos, CSP, contextos, config, rotas da conta e públicas)   |       23 |     3 029 |     2 130 |
| Telas (`paginas/admin/aparencia/`, 6 arquivos; `PreVisualizacao`, `SeloDeContraste`, `tema.ts`; alterados: shell, entrada, Início, troca de senha, sessão, marca, menus, CSS, Vite, `index.html`) |       27 |     4 190 |     3 656 |
| Módulo único e contratos (`packages/shared/src/aparencia/`: `tokens.ts`, catálogos, contratos, fontes, mensagens, `seletorDeValor.ts`; `esquemas.ts`)                                             |        9 |     2 025 |     1 401 |
| Schema Drizzle de `brand_themes`                                                                                                                                                                  |        2 |        52 |        23 |
| Outros (`sanitizarHtml.ts` do pacote `documentos`, `.env.example`)                                                                                                                                |        3 |        61 |        31 |
| **Total do código**                                                                                                                                                                               |   **64** | **9 357** | **7 241** |

| Testes                                                                                                                                                      |    Linhas | De código |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------: | --------: |
| Diferenciais contra o PHP (5 arquivos `aparencia-*` e o harness `diferencial/php/aparencia.php`)                                                            |     1 727 |     1 490 |
| Integração (5 arquivos `aparencia-*`, os ajustes em `acesso`, `documentos-correcoes` e `nucleo-arquivos`)                                                   |     2 152 |     1 879 |
| Unidade e apoio (`shared/test/aparencia*`, `unidade/aparencia-svg`, `implantacao`, `schema-confere`, `apoio/aparencia.ts`, `servidorPhp.ts`, `ambiente.ts`) |     1 180 |       930 |
| E2E (6 specs `aparencia*`, apoio, `preparar.ts`, `layouts.spec.ts`, as duas configurações do Playwright) e o roteiro no ambiente (`aparencia.roteiro.ts`)   |     3 331 |     2 720 |
| **Total dos testes**                                                                                                                                        | **8 390** | **7 019** |

Gabaritos gerados pelo PHP (`contraste.php84.json`, `aparencia-catalogos.php84.json`):
3 077 linhas, fora da conta. Publicação: 62 linhas em `deploy/vps` (o bloco
dos SVG no Nginx, a isca do smoke-test, a linha de privilégios e três
variáveis no `webapp.env.modelo`). Documentos: esta especificação (~2 400
linhas no fechamento) e o roteiro (~400).

**Proporções** (linhas de código): **1,8 linha de TypeScript por linha de
PHP portada** (Documentos parte 1: 1,7; núcleo: 1,8; piloto: 2,9); **1,7 de
testes** (Documentos: 1,8; núcleo: 3,0; piloto: 3,7); **3,5 no total**
(Documentos: 3,5; núcleo: 4,8; piloto: 6,6). O que mais pesa é a tela: 3 656
linhas de código para as ~950 de JS/CSS e o HTML das views — a Aparência do
PHP é um formulário com pré-visualização por POST; a do app calcula a amostra
na própria tela, confirma a saída com alterações, marca a cor inválida, e o
shell inteiro passou a ler folhas em vez de CSSOM. No servidor, o módulo
único e a API (3 531 de código) dão 1,1 por linha de PHP do servidor (3 155),
porque a conta veio quase linha a linha de `Tokens.php`/`Branding.php`.

### 20.3 Testes, por tipo

Os casos da área, contados na rodada limpa (os laços que geram um caso por
linha do gabarito entram como um, como o Vitest conta):

| Tipo                                |  Testes | Onde                                                                                                                                                                                 |
| ----------------------------------- | ------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unidade                             |      76 | `shared`: `aparencia-tokens` 17, `aparencia-revisao2` 15, `aparencia` 11, `aparencia-revisao1` 6, `aparencia-revisao3` 6; `api`: `unidade/aparencia-svg` 21                          |
| Integração da API                   |      84 | `aparencia` 50, `aparencia-revisao1` 18, `aparencia-revisao2` 13, `aparencia-fechamento` 3; mais 10 medições que só rodam com `MEDIR_APARENCIA=1`                                    |
| Diferenciais contra o PHP (8.3/8.4) |      51 | `aparencia-gravacao` 31, `aparencia-tokens` 12, `menu-e-marca` 4, `aparencia-json-php` 3, `aparencia-catalogos` 1 (o gabarito de contraste e o catálogo, com centenas de pares cada) |
| E2E (Playwright, build de produção) |      40 | `aparencia` 12, `aparencia-revisao1` 11, `aparencia-revisao2` 8, `aparencia-revisao3` 4, `aparencia-visual` 3, `aparencia-fechamento` 2                                              |
| **Total**                           | **251** |                                                                                                                                                                                      |
| Roteiro (fora da suíte)             |      14 | `e2e-ambiente/aparencia.roteiro.ts`: ACESSO-01, ACESSO-02, ACESSO-24, ADM-16, ADM-17 e APA-01 a APA-09 no ambiente de testes (§15.3)                                                 |

Na rodada limpa o workspace inteiro teve 1 531 casos de Vitest verdes (17
pulados) e 187 de e2e. Por linha de PHP: piloto 353 testes para 3 457 linhas;
Documentos parte 1, 273 para 6 065; núcleo, 362 para 4 366; Aparência, 251
para 5 218 — menos casos por linha porque o gabarito de contraste e os
diferenciais de gravação cobrem centenas de pares por caso.

### 20.4 Tempo

Relógio pelas datas dos commits do branch (`git log --format='%ci %s'
9ec2aea..HEAD`) e pela criação do branch (22/12, 19:33, no reflog). As
revisões rodaram as quatro lentes em paralelo, na mesma máquina (4 CPUs, duas
vagas para comando pesado) que as revisões e correções de outras frentes; as
janelas incluem essa espera, que não deu para separar.

| Etapa                                                            | Quando (UTC)              |      Relógio |
| ---------------------------------------------------------------- | ------------------------- | -----------: |
| Especificar                                                      | 22/12, 19:33–20:18        |       0 h 45 |
| API                                                              | 22/12 20:18 – 23/12 00:04 |       3 h 46 |
| Telas                                                            | 23/12, 00:04–03:47        |       3 h 43 |
| Integrar                                                         | 23/12, 03:47–04:52        |       1 h 05 |
| **Construção**                                                   |                           |   **9 h 19** |
| Revisão, rodada 1 (4 lentes), verificação dos achados e correção | 23/12, 04:52–13:43        |       8 h 51 |
| Revisão, rodada 2, verificação e correção                        | 23/12, 13:43–17:18        |       3 h 35 |
| Verificação independente das correções e correção das correções  | 23/12, 17:18–20:21        |       3 h 03 |
| Conferência final (esta; retomada depois de uma interrupção)     | 23/12, 20:21–~21:10       |      ~0 h 50 |
| **Total**                                                        | 22–23/12                  | **~25 h 33** |

Construir levou ~36% do tempo; revisar, verificar e corrigir, ~60%; a
conferência final, ~3% (Planejamento: ~41%, ~54% e ~5%; Documentos parte 1:
~26%, ~65% e ~6%). As revisões confirmaram 46 defeitos (31 na rodada 1, 15 na
rodada 2; nenhum refutado) e a verificação independente achou 2 correções
incompletas (web2-01, web1-07); todos corrigidos com teste. A conferência
final achou 3 requisitos sem teste e 4 pontos de documentação, nenhum
defeito de código (§19.1).

**Ritmo:** ~5 220 linhas de PHP em ~9 h 19 de construção ≈ **560 linhas por
hora** só construindo (Planejamento: ~860; núcleo: ~720; Documentos parte 1:
~1 000). No **nível 1** do plano (construção, as duas rodadas com as
correções e a conferência final: ~22 h 35) ≈ **230 linhas por hora**; no
**nível 2** (tudo, com a verificação independente e a correção das
correções: ~25 h 33) ≈ **205** (Planejamento: ~385 e ~350; Documentos parte
1: ~352 no nível 2; núcleo: ~250).

**Contra a estimativa** (`migracao-total.md` §5: 4 700 linhas; §11.3, bloco
C a 310–464 linhas por hora): 10 a 15 h no nível 1 e 13 a 20 h no nível 2
(× 1,32); com as 5 220 linhas contadas, 11 a 17 h e 15 a 22 h. Saiu ~22,6 h no
nível 1 e ~25,6 h no nível 2: **acima da faixa**, ~35% além da ponta de cima
no nível 1. A construção ficou dentro do esperado; o excesso está nas
revisões (15,5 h contra ~5 a 8 h que a faixa deixa para elas). Para o que
falta do núcleo com tela (o E-mail › Layout da etapa 3 usa o mesmo módulo), a
ponta de baixo do bloco C (310) é otimista: uma tela de configuração que
pinta o portal inteiro custa como o bloco B.

### 20.5 O que foi mais caro

1. **Contraste e tema escuro em todas as telas** (web1-03, web2-01, web2-02 /
   fid2-01, web2-03, a correção das correções de web2-01, PDA19, PDA27,
   PDA28): a paleta do PHP deixa peças abaixo de 4,5:1 nos temas escuro,
   automático e no Grafite; corrigir só no app pediu uma camada de contraste
   por paleta (`cssDoAppDaMarca`) medida por composição em canvas em várias
   telas e três temas, com o PHP medido no mesmo teste para separar o que é
   defeito dele. Três rodadas até fechar.
2. **CSS livre do administrador como vetor de vazamento** (seg1-01, seg2-02,
   seg2-03): no PHP o atributo `value` não acompanha a digitação; no React
   acompanhava, e um seletor de atributo lia a senha e o CPF tecla a tecla.
   Fechar pediu campos não controlados, o neutralizador de `[value]` com as
   quebras de linha do navegador e a retirada de `@font-face` — e cada passo
   a mais do filtro, um teste no navegador.
3. **SVG enviado** (seg1-02, carga1-01, carga2-01, carga2-02, carga2-03,
   carga2-04): o leitor restrito (XA3) passou por lista fechada de funções,
   teto do CSS interno, conferência linear (era quadrática: 100 KB paravam o
   processo por 8 s), teto do arquivo reescrito, modo 0644 para o Nginx e a
   CSP `sandbox` no modelo.
4. **Fidelidade de bytes** (fid1-01 a fid1-09, fid2-02): o `json_decode` e o
   `(string)` do PHP para números do tema importado, o `contrast.js` com
   `##abc` e espaço inseparável, o `?:` do nome curto "0", o 52º tema com o
   mesmo nome.
5. **Carga no processo único** (carga1-02, carga1-04, carga1-06): as folhas
   são pedidas por toda página sem login; guardar a marca na memória, ETag e
   teto por IP, e a espera pela trava fora do pool de conexões.

### 20.6 O que os portes anteriores barataram

- **O núcleo da etapa 1:** a auditoria, o tradutor (os padrões AP67 entraram
  no `mapaDoNucleo` sem mexer no motor), os contextos e o `perm` de cada rota
  (`ADMIN_GLOBAL`), a casca do e-mail já pronta para trocar a conta pelo
  módulo único sem mudar a saída.
- **O piloto:** o `sanitizarCss` e o `sanitizarHtml`, usados como estavam no
  CSS livre e no mural (só ganharam a troca de links na árvore), e a CSP sem
  `unsafe-inline` que obrigou as folhas servidas desde o começo (XA5).
- **A forma de testar:** o harness PHP com `UNIFICAR_CONFIG`, o
  `ServidorPhp`, os gabaritos gerados pelo PHP 8.4 (`contraste.php84.json`)
  e o diferencial pelo mesmo gesto (gravação em cópias do banco) deram a
  conta e a gravação byte a byte desde a etapa API; o projeto `exclusivos` do
  e2e, criado aqui, já serviu às outras frentes.
- **As regras de §20 de Documentos** (tetos explícitos, ler só as colunas
  mostradas, comparar o mesmo gesto, começar pelo diferencial): a lista de
  temas por `JSON_EXTRACT` (carga1-05) e o teto do corpo (fid1-01) saíram no
  mesmo padrão; não impediram os achados de tela e de vazamento, que eram
  novos nesta área.
