# Arquitetura do app novo (webapp/)

Este documento descreve a fundação TypeScript **como ela foi construída**: o
que existe, por que existe e onde mora. É a base sobre a qual o piloto
(módulo Intranet) e depois cada módulo do PHP serão reescritos.

A decisão de fundo: reescrever o sistema em TypeScript ponta a ponta
(Node + Fastify 5 + Drizzle sobre o **mesmo** MariaDB + React 19 PWA), rodando
num VPS Ubuntu 24.04, **por estrangulamento** (strangler). O PHP vai primeiro,
como está, para o VPS; o código novo nasce ao lado, no mesmo banco, e o Nginx
manda cada módulo para o lado que estiver pronto. Não há big bang: a qualquer
momento o sistema inteiro funciona, metade em PHP, metade em TypeScript.

> **Migração total (12/12/2026).** O dono decidiu que os dois sistemas não vão
> atender juntos: tudo é portado e a troca é feita de uma vez, num único dia,
> com o mesmo banco e a mesma pasta `uploads/`, um período de estabilização e
> retorno ao PHP possível (o retorno saiu em 23/12/2026: nota abaixo). A
> convivência descrita aqui (e no §8) passa a valer só no período de porte e
> de testes, nunca em produção. O plano está em
> [`migracao-total.md`](migracao-total.md).

> **Sem prazo de retorno (23/12/2026).** O dono decidiu: "não precisa fazer a
> portabilidade de forma que o sistema funcione ainda no PHP antigo, a
> prioridade é migrar tudo para webapp". Depois da virada o app novo é o
> único dono do banco: nada obriga o PHP a ler o que o Node grava, e esquema
> e formatos podem mudar quando isso simplificar o porte ou corrigir defeito
> (§9). Antes da virada, só vai para produção o que o PHP de produção tolera,
> porque ele continua atendendo até lá. Fica só uma contingência curta
> (restaurar o retrato da virada e religar o PHP, até a manhã de D+1, prazo
> confirmado pelo dono em 23/12/2026; plano, §8.12). O PHP continua sendo a especificação nos testes
> diferenciais até a virada. As frentes já em andamento (etapas 2, 3, 4, 5,
> 7a, 9 e 10) seguem o princípio anterior até o merge, sem recomeçar, e os
> documentos de porte delas são ajustados no merge; as próximas (6, 7b, 8,
> 11 e 12) já usam o novo.

---

## 1. Layout do monorepo

```
webapp/
├── package.json            scripts da raiz: dev, build, test, lint, typecheck, e2e
├── pnpm-workspace.yaml
├── tsconfig.base.json      TypeScript 6.0 strict (ver docs/adr/0001)
├── eslint.config.js        typescript-eslint com tipos; no-floating-promises obrigatório
├── .env.example            todas as variáveis, sem segredos
├── scripts/
│   ├── exportar-manifestos.php   lê modules/*/module.php e imprime JSON (lado PHP do conferidor)
│   ├── conferir-catalogo.mjs     confere o catálogo escrito à mão contra os module.php (AD119)
│   └── gerar-icones.php          ícones do PWA (GD)
├── packages/
│   ├── shared/             Zod (contratos da API), catálogo de permissões (escrito à mão),
│   │                       PermKey, expand() dos presets, normalização de login/CPF,
│   │                       regras da nova senha
│   ├── db/                 pool mysql2 + Drizzle; schema das tabelas que tocamos,
│   │                       conferido contra o information_schema em teste
│   ├── documentos/         motor de documentos no papel timbrado (porte de DocLayout,
│   │                       HtmlSanitizer e CssSanitizer): funções puras, sem banco
│   └── diagramas/          diagramas do Planejamento (porte de lib/diagram.php): JSON v1,
│                           validação, texto canônico, geometria e SVG; funções puras,
│                           sem dependência, para a API e o navegador
├── apps/
│   ├── api/                Fastify 5 (ESM). src/
│   │   ├── config.ts             variáveis de ambiente (Zod)
│   │   ├── servidor.ts           árvore de contextos
│   │   ├── contextos/            raiz/público/autenticado/sem rastro/estático
│   │   ├── nucleo/               porte do núcleo PHP: sessão, auth, limite de
│   │   │                         login, TOTP, Moodle, Perms, Branding, módulos, auditoria;
│   │   │                         documentos/ (layouts no banco, imagens, página do papel, PDF);
│   │   │                         serviços da etapa 1: notificações, tradutor de endereços
│   │   │                         antigos, email/ (SMTP, casca, cifra, fila, rede segura),
│   │   │                         arquivos/ (envio, tokens, download), limpeza, tarefas/
│   │   │                         (executor); da etapa 3: recuperação de senha, 2FA da
│   │   │                         conta, gravador de contas, acessos padrão do Moodle
│   │   ├── admin/                regras da Administração (etapa 3): usuários, ficha de
│   │   │                         permissões, grupos, módulos, painéis, configurações,
│   │   │                         migrações, checkup, backup e email/ (configuração,
│   │   │                         teste, fila, diagnóstico, caixa, layout)
│   │   ├── rotas/                conta (/me, /logout, /senha e /conta/*: perfil, 2FA),
│   │   │                         recuperação (/auth/recuperar-senha, /redefinir-senha),
│   │   │                         entrada (/login, /2fa), públicas (/healthz, /marca),
│   │   │                         layouts (cadastro do núcleo), notificações (sino),
│   │   │                         auditoria e admin/ (/admin/*, administrador global)
│   │   ├── tarefas.ts            o comando das tarefas agendadas (dist/tarefas.js)
│   │   ├── planejamentoRecalcular.ts  recálculo em lote do Planejamento
│   │   │                         (dist/planejamento-recalcular.js; scripts/planejamento-recalcular.mjs)
│   │   ├── migracoes.ts          atualizações de banco pela conta de DDL (dist/migracoes.js)
│   │   ├── contas.ts             contas de administrador, só no servidor (dist/contas.js)
│   │   ├── nucleo/assistente/    o Assistente de IA (configuração, cliente do SDK
│   │   │                         oficial, custo, teto atômico, registro em ia_uso)
│   │   └── modulos/              defineModule() de cada módulo migrado (intranet,
│   │                             documentos, manutencao, planejamento, enfermagem, chat, rh, meu)
│   └── web/                React 19 + Vite 8 + React Router + TanStack Query,
│                           Bootstrap 5.3 e bootstrap-icons do npm, vite-plugin-pwa
└── docs/
    ├── arquitetura.md      este arquivo
    ├── piloto-intranet.md  especificação do piloto: requisitos, rotas, PDF, diferenciais
    ├── porte-chat.md       especificação e estado do porte da Comunicação (chat)
    ├── porte-meu-espaco.md especificação e estado do porte do Meu espaço e do Assistente
    └── adr/                decisões curtas (TypeScript 6; segredo TOTP em claro)
```

`apps/worker` (BullMQ) **não existe ainda**: nenhum job foi migrado, e um
esqueleto sem uso seria código a manter sem propósito. O contrato já está
reservado — `defineModule({ jobs: [...] })` — e o worker nasce na F1 junto com
o primeiro job real (os `cron` de documentos, RH e manutenção).

> **Migração total (12/12/2026).** Todas as rotinas passam ao Node antes da
> virada. A proposta deixa de ser um `apps/worker` com BullMQ: cada rotina
> vira um comando do mesmo build da API, chamado por um timer do systemd, com
> trava no banco e executor único
> ([`migracao-total.md`](migracao-total.md), §4.2).
>
> **Etapa 1, servidor (12/12/2026).** O comando existe: `node dist/tarefas.js
--listar | <nome> [--simular]` (`src/tarefas.ts`). Só roda com a
> configuração `cron.executor` = `node` (senão sai com 0 sem gravar nada),
> pega `GET_LOCK('unificar:tarefa:<nome>:<md5 do banco, 7>', 0)` numa conexão própria (ocupada
> = sai com 0), grava o registro `tarefas.<nome>.ultima_execucao` em
> `settings` só com números (o `--simular` só imprime as contagens) e sai
> com 0 (feito), 1 (falha), 2 (uso
> inválido) ou 3 (recusada). Tarefas do núcleo: `fila-email` e `limpeza` (só
> apaga diante do comprovante do backup do dia); as dos módulos vêm do
> `jobs` do `defineModule`. Detalhes em
> [`porte-nucleo.md`](porte-nucleo.md#34-comandos-das-tarefas), §3.4, §3.5
> e §12.

> **Etapa 3, servidor (22/12/2026).** Conta e Administração no Node
> ([`porte-administracao.md`](porte-administracao.md), §3 e §13): a
> recuperação de senha (resposta igual e imediata; o trabalho depois da
> resposta, com o e-mail pela fila), o perfil e o 2FA da conta (segredo em
> configuração no Redis, preso à sessão), toda a Administração sob
> `/admin` (só o administrador global, `config.perm: ADMIN_GLOBAL`), o
> e-mail do admin com a trava de rede (`nucleo/email/redeSegura.ts`: em
> produção, SMTP e IMAP nunca em endereço interno ou reservado, conectando
> no IP conferido) e dois comandos novos do build: `dist/migracoes.js`
> (`--status | --aplicar | --marcar-todas`, com a conta de DDL de
> `/etc/unificar/migracoes.env` e a trava `unificar:migracoes`, com o banco
> no nome desde a junção da etapa 6b) e
> `dist/contas.js` (as contas de administrador, que a visão de contas do
> Node não alcança: decisão DA2). Toda gravação em `users` passa pelo
> `GravadorDeContas` (`nucleo/contas.ts`): pela visão em produção, direto
> nos testes, privilegiado só no comando. A higiene da restauração é um SQL
> versionado (`deploy/vps/restaurar-higiene.sql`).

Os pacotes do workspace são TypeScript puro, sem build próprio: quem os
consome é um empacotador ou carregador (esbuild no build da API, Vite no web,
Vitest nos testes, tsx no dev). O build de produção da API
(`apps/api/scripts/build.mjs`) gera o `dist/index.js` (o servidor), o
`dist/tarefas.js` (o comando das tarefas), o `dist/migracoes.js` e o
`dist/contas.js` (etapa 3), com os pacotes do workspace
embutidos e as dependências do npm de fora.

> **Etapa 9, servidor (22/12/2026).** O build ganhou a terceira entrada,
> `dist/planejamento-recalcular.js`: o recálculo em lote do Planejamento, que
> o PHP tinha como script do operador e não como rotina
> ([`porte-planejamento.md`](porte-planejamento.md#34-comandos), §3.4). Quem
> roda é `node apps/api/scripts/planejamento-recalcular.mjs [--aplicar]`, que
> lê o mesmo `.env`, usa o código TypeScript quando o `tsx` está instalado e o
> `dist/` na produção, e só imprime ids e números.

---

## 2. Ciclo de vida de uma requisição

> **Migração total (12/12/2026).** O desenho abaixo (Nginx dividindo por
> módulo entre Node e PHP-FPM) vale só no ambiente de testes durante o porte.
> Em produção, até o dia da virada só o PHP atende; depois dele, só o Node, e
> o `/index.php` antigo passa a um tradutor de endereços no Node
> ([`migracao-total.md`](migracao-total.md), §8.7 e §8.8).

```
navegador ──https──▶ Nginx (TLS, rota por módulo)
                       │  /app/*  ──proxy──▶ Node 127.0.0.1:3000  (este app)
                       │  resto   ──fastcgi─▶ PHP-FPM              (legado)
                       ▼
Fastify (raiz)
  1. roteamento (find-my-way) → descobre o CONTEXTO da rota
  2. hooks da raiz: helmet (CSP e cabeçalhos), leitura de cookies
  3. hooks do contexto (ver §3), na ordem em que foram registrados — a
     permissão é conferida aqui, ANTES de ler o corpo
  4. validação do corpo (Zod, fastify-type-provider-zod)
  5. handler
  6. serialização da resposta (Zod)
  7. onSend: Cache-Control: no-store em todo o escopo da API; no "sem
     rastro", retira Set-Cookie
```

O IP do cliente vem do `X-Forwarded-For` **somente** quando a conexão chega do
loopback (o Nginx da mesma máquina) — `trustProxy: 'loopback'`, isto é,
127.0.0.0/8 e `::1`. De qualquer outra origem o cabeçalho é ignorado. É a
mesma lição do `Audit::ip()` do PHP: aceitar o cabeçalho de qualquer um
deixava o contador de força bruta por IP zerado e a auditoria com IPs
inventados. O `::1` está na lista porque um Nginx que chegasse por IPv6
(upstream `localhost`) faria todos os clientes parecerem um IP só — e cinco
falhas de qualquer pessoa bloqueariam o login do hospital inteiro.

O **no-store** mora no escopo `{BASE_PATH}/api` (um hook `onSend` do plugin
da API), e não numa comparação de `req.url` com o prefixo: o roteador
decodifica a URL, e `/app/%61pi/auth/me` chega à rota `/app/api/auth/me` com
`req.url` ainda cru — a comparação por texto deixava essa resposta sair sem
no-store (achado da revisão, coberto em
`test/integracao/revisao-adversarial.test.ts`). Pelo mesmo motivo, URL de API
desconhecida cai num curinga do próprio escopo (`/api/*`, 404 em JSON), e não
no curinga do shell. A única exceção ao no-store é marcada pela própria rota
(`cacheProprioNaApi`, `apps/api/src/nucleo/cacheDaApi.ts`, desde a etapa 6d):
um arquivo sem dado pessoal — hoje só a imagem do brinde do RH — sai com
`private, no-cache`, `ETag` e `Last-Modified`, e o navegador revalida com 304
(`porte-rh-parte-d.md`, XR319); a foto de uma pessoa e o resto da API
continuam `no-store`.

**Log sem dados pessoais** (`nucleo/logSeguro.ts`): o log do Node vai para o
journald e ninguém o audita como audita o banco. O serializador de `req` grava
só o caminho (a query string deste sistema traz busca de paciente e de
funcionário — a mesma razão do formato de log sem query string do Nginx); o de
`err` tira os valores das consultas (o `DrizzleQueryError` leva os parâmetros
na mensagem, e um banco fora do ar durante um login gravava o CPF de quem
tentava entrar) e mascara os literais das mensagens do MariaDB
(`Duplicate entry '?'`). Regra para quem escreve rota: dado pessoal nunca no
caminho da URL (vai no corpo ou num id opaco).

Erros saem sempre em JSON `{ erro, mensagem }` (contrato `ErroApi` em
`@unificar/shared`), com a mensagem em português pronta para a tela.

---

## 3. Árvore de contextos (plugins encapsulados do Fastify)

```
raiz ── helmet (CSP estrita, sem CDN), @fastify/cookie, trustProxy só loopback,
│       negação por padrão (onRoute), erros em JSON, log sem dados pessoais
│
├── {BASE_PATH}/api      no-store em toda resposta; curinga /api/* → 404 JSON
│   ├── PÚBLICO          rate limit por IP (Redis), checagem de origem; SEM sessão
│   │                    /auth/login, /auth/2fa, /healthz, /marca, /publico/<módulo>/*
│   │                    (a cópia pública da Intranet mora aqui)
│   │
│   ├── AUTENTICADO      origem → lê a sessão → troca obrigatória de senha →
│   │                    módulo desativado → exige sessão (401) → CSRF →
│   │                    permissão; auditoria disponível em request
│   │                    /auth/me, /auth/logout, /auth/senha, /layouts/*, /aparencia/*,
│   │                    /<módulo>/*
│   │
│   └── SEM RASTRO       /sem-rastro/<módulo>/*   logLevel 'silent'
│                        sem sessão, sem auditoria, sem IP/cookie/user-agent,
│                        nenhum Set-Cookie sai; curinga próprio para o 404
│                        (também silencioso). Reservado ao canal de denúncias.
│
└── {BASE_PATH}          ESTÁTICO: shell do PWA (WEB_DIST), manifest.webmanifest e as
                         folhas da marca (marca.css, marca-sessao.css, css-livre.css,
                         tema-inicial.js)
```

**Por que irmãos e não pais e filhos.** No Fastify, hooks e decorators
registrados dentro de um plugin só valem para aquele plugin e seus filhos. Os
três contextos da API são irmãos: nada do autenticado (o hook que lê a sessão,
o decorator `contextoAutenticado`, a função de auditoria) **existe** no sem
rastro. Não é uma convenção que um módulo descuidado pode quebrar; é a forma
da árvore. O teste `test/integracao/contextos.test.ts` prova isso de quatro
jeitos: (1) lista os hooks de cada rota (`printRoutes({ includeHooks: true })`)
e confere que os do autenticado não aparecem na rota sem rastro; (2) manda um
cookie de sessão válido e verifica que o TTL da sessão no Redis não foi
renovado (ninguém a leu); (3) verifica que `req.ip` é `0.0.0.0`, que cookies,
`X-Forwarded-For` e `User-Agent` sumiram e que nenhum `Set-Cookie` sai mesmo
que a rota tente; (4) captura o log do servidor e confirma que nada foi
escrito para a rota sem rastro (e que o log de uma rota comum aparece, para
provar que o captador funciona). A revisão acrescentou o caso do **404**: sem
um curinga próprio, uma URL desconhecida sob `/sem-rastro` (um endereço
digitado errado, um método trocado) caía no 404 de um contexto vizinho, com o
log ligado — e o "incoming request" gravava o IP de quem tentava denunciar.

Fora do Node, o **Nginx também precisa ficar calado** em
`/app/api/sem-rastro/`: o `access_log` comum guarda IP, caminho e hora. Ver o
bloco de orientação em §8.

**O canal de denúncias na migração do RH.** No PHP, a denúncia é enviada do
portal por um funcionário logado (exige `my.view` + `complaints.create`) mas
gravada sem `user_id`, `employee_id`, IP nem AuditLog; o acompanhamento por
protocolo + chave é público. No app novo:

- o **acompanhamento** vai inteiro para o sem rastro;
- o **envio** precisa provar que quem envia pode denunciar sem que isso fique
  ligado a ele. O desenho previsto: uma rota do contexto autenticado
  (`perm: 'rh:complaints.create'`) emite um bilhete aleatório de uso único,
  guardado no Redis **sem** nenhum vínculo com quem o pediu (só o próprio
  bilhete, com TTL curto); a rota sem rastro consome o bilhete e grava a
  denúncia. Nada de limite de taxa por IP no sem rastro — contar por IP é
  guardar IP. Esse desenho é decisão da migração do RH; a fundação entrega o
  contexto e as garantias.

**Negação por padrão.** Toda rota declara no `config` **ou** a permissão que
exige (`perm`) **ou** que é pública (`public: true`). O hook `onRoute` da raiz
(`contextos/acesso.ts`) faz o servidor **recusar subir** se alguma rota não
declarar nenhum dos dois, declarar os dois, citar uma PermKey inexistente, ou
estiver no contexto errado (pública no autenticado, com permissão num contexto
sem sessão). Rotas que só exigem login usam o valor explícito
`QUALQUER_USUARIO` — "esqueci de declarar" e "qualquer usuário logado" não
podem parecer iguais. As rotas do núcleo só do administrador global (a tela
de auditoria) usam `ADMIN_GLOBAL`, que recusa com 403 e o texto do PHP
("Acesso restrito aos administradores da plataforma."); rota de módulo não
pode usá-lo. A opção `naoRenovaSessao` (o feed e a contagem do sino) lê a
sessão sem tocar a última atividade: uma aba aberta não mantém a sessão viva
para sempre (`porte-nucleo.md`, XN3). O contexto estático também passa por isso: o
`@fastify/static` entra só como motor de envio (`serve: false`) e as rotas são
declaradas à mão. Testado em `test/unidade/nega-por-padrao.test.ts`.

**CSP.** `default-src 'self'`; `script-src 'self'`; `style-src 'self'`;
`img-src` só `data:`, as pastas de imagens da base dos uploads (`UPLOADS_URL`;
vazio = `<LEGACY_URL>/uploads`): `layouts/`, `intranet/` e `branding/` (logos e fundo
da marca), e as do próprio app (`/app/icones/`, `/app/assets/`) — sem
`'self'`, para um `<img>` relativo no conteúdo de um documento não fazer o navegador
de quem o abre chamar rotas que auditam (`porte-documentos.md`, X18);
`connect-src 'self'`; `object-src 'none'`;
`frame-ancestors 'self'`. Sem CDN: Bootstrap e bootstrap-icons vêm do npm e o
Vite os empacota. As cores da marca vêm de **folhas servidas pelo app**
(`{BASE}/marca.css`, `marca-sessao.css` e o CSS livre em `css-livre.css`,
`porte-aparencia.md` XA2/XA5), que `style-src 'self'` aceita — um `<style>`
embutido seria barrado; desde a etapa Telas da Aparência o shell só usa as
folhas (o CSSOM por `element.style.setProperty` e o `Marca.variaveis` saíram). O e2e confere que nenhuma recusa de CSP
aparece no console. **Cuidado com o editor (Quill)**: ele converte o HTML
(ao abrir um documento e ao colar) num documento do `DOMParser`, onde a CSP
também impede o atributo `style` de virar estilo; o que o Quill lê de
`node.style` (cor, negrito/itálico/alinhamento colados do Word ou do Google
Docs) sumiria só no app novo. O complemento da conversão
(`apps/web/src/componentes/editor/quill.ts`) lê o atributo por CSSOM e
repete os passos do Quill — achado da integração do piloto, coberto pelo
e2e de colar contra o PHP vivo. Para `/app`, a CSP é do Node: o Nginx não deve acrescentar
outra (duas CSPs se somam como interseção).

**Exceção: as páginas do papel timbrado** (`text/html` da Intranet e dos
layouts, mostradas num `<iframe>` da tela) trazem uma CSP própria, que
substitui a global só nessas respostas: `default-src 'none'`, `<style>` e
`<script>` só com o **nonce** daquela resposta, `style-src-attr
'unsafe-inline'` (o Quill grava cores e alinhamentos em atributos `style`, já
filtrados pelo sanitizador), `img-src` só `data:` e as pastas de imagens
dos layouts (sem terceiros e sem as rotas da própria origem — X18 de
`porte-documentos.md`),
`frame-ancestors 'self'`; a cópia pública leva também `X-Robots-Tag:
noindex, nofollow`. Um `</style><script>` que escapasse dos filtros não roda:
não tem o nonce. Detalhes em `piloto-intranet.md`, §3.4.

---

## 4. Modelo de sessão

Store próprio em Redis (`nucleo/sessao.ts`), sem `@fastify/session`: o formato
do registro é um contrato — a ponte com o PHP na F1 vai lê-lo — e precisa
ficar sob nosso controle.

> **Migração total (12/12/2026).** Não haverá ponte: o registro deixa de ser
> contrato com o PHP e continua sob nosso controle só por ser a sessão do app
> ([`migracao-total.md`](migracao-total.md), §6, itens 1 e 7). Feito no
> código na etapa 0 (12/12/2026): o cabeçalho de `nucleo/sessao.ts` não fala
> mais em ponte, e o campo `setorDocumentos` deixou de citar a X1.

| Chave (sob `REDIS_PREFIX`) | Conteúdo                                                                                                                                                    | Vida                                                       |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `sess:<h>`                 | hash `{ dados: JSON da sessão (abaixo), atividade: ms do último uso }` — a atividade em campo próprio para o toque de cada requisição não regravar os dados | TTL = inatividade, renovado a cada uso, nunca além do teto |
| `user:<id>:sessions`       | conjunto dos `<h>` do usuário                                                                                                                               | teto absoluto                                              |
| `pre2fa:<h>`               | `{ userId, em }` — senha certa, falta o 2º fator                                                                                                            | 5 min                                                      |
| `totp:ultimo:<id>`         | último passo TOTP aceito (anti-replay)                                                                                                                      | 2 min                                                      |
| `rl:publico:*`             | contadores do rate limit por IP                                                                                                                             | 1 min                                                      |

`<h>` é o **HMAC-SHA256 do ID com o `SESSION_SECRET`**, nunca o ID: quem ler o
Redis (um dump, um acesso indevido) não sai com cookies prontos para uso.

Registro da sessão (`DadosSessao`): `userId`, `nome`, `email`, `avatar`,
`loginEm` (login_time), `pwdEpoch`, `backupEpoch`, `hospitalId`/`hospitalNome`
(compatibilidade com os módulos legados, como o `establish` do PHP), `csrf`,
`criadaEm`, `ultimaAtividade`.

- **ID**: 256 bits aleatórios (base64url). **Novo a cada login** — o login
  sempre cria uma sessão e destrói a que o cookie trazia (anti-fixation).
- **Cookie**: `__Host-unificar_sessao` em https (Secure, Path=/, sem Domain);
  `unificar_sessao` em dev sobre http. HttpOnly, SameSite=Lax, sem Max-Age
  (cookie de sessão do navegador, como o `lifetime 0` do PHP).
- **Inatividade**: 8 h (`SESSION_IDLE_SECONDS`, o `security.session_lifetime`).
  **Teto absoluto**: 12 h (`SESSION_MAX_SECONDS`), que o PHP não tinha.
- **Época de senha**: no login grava-se `UNIX_TIMESTAMP(password_changed_at)`
  (relógio do banco, como `Auth::pwdEpoch`). A cada requisição autenticada, se
  a época atual for maior, a sessão morre — inclusive quando quem trocou a
  senha foi o PHP. Na troca pelo próprio usuário, a sessão atual é renovada e
  **as outras são derrubadas na hora** (`user:<id>:sessions`). Palpites da
  senha atual em `/auth/senha` são limitados (5 em 15 min, chave
  `senha:<id>` em `login_attempts`, sem linha de IP), com a mesma regra e a
  mesma chave do `password_save` do PHP desde 07/12/2026 (item L7): quem pega
  uma sessão aberta não adivinha a senha atual à vontade em nenhuma das telas.
- **Época de restauração**: `settings['security.session_epoch']`, avançada pelo
  `BackupRestore` do PHP a cada restauração. Sessão nascida antes dela morre
  ("O sistema foi restaurado de um backup; entre de novo.").
- **Usuário desativado ou removido**: a linha de `users` é relida (só se
  `active = 1`) a cada requisição; sem ela, a sessão morre.
- **Troca obrigatória de senha**: com `force_password_change`, só `/auth/me`,
  `/auth/senha` e `/auth/logout` passam (a lista `$liberadas` do
  `index.php`), e o `/me` volta **sem módulos e sem permissões** — quem acertou
  a senha inicial (a data de nascimento) não conhece o que a conta acessa sem
  antes trocá-la. Rota de módulo não pode se declarar
  `liberadaNaTrocaDeSenha`: o servidor recusa subir.
- **Logout** destrói a sessão, limpa o cookie e audita `logout`.
- **Rotação periódica do ID** (o PHP regenera a cada 15 min) não foi portada:
  num SPA com requisições paralelas, trocar o ID no meio cria corridas que
  derrubam a sessão; o teto absoluto e o ID novo no login cobrem o risco.

**CSRF**: token sincronizado (64 hex) preso à sessão, devolvido no login e no
`/me`, enviado no cabeçalho `X-CSRF-TOKEN` (o mesmo nome que o `Csrf.php`
aceita) e exigido em **todo** método não-GET do contexto autenticado — logout
incluído. Somam-se a checagem de `Origin`/`Sec-Fetch-Site` e o SameSite=Lax.
**Login CSRF**: antes do login não há sessão para prender um token; o contexto
público recusa POST cujo `Sec-Fetch-Site` não seja `same-origin`/`none` ou cujo
`Origin` não seja o do `APP_URL`, e as rotas só aceitam JSON (um formulário de
outro site não manda `application/json` sem preflight, que não atendemos).

---

## 5. Autenticação (porte de Core\Auth)

`nucleo/autenticacao.ts` segue `Auth::attempt` linha a linha (o PHP e o TS
foram corrigidos juntos em 07/12/2026, itens L1–L10 de
`docs/analise-comportamentos-legado.md`; a paridade é conferida contra o PHP
vivo em `test/diferencial/login-paridade.test.ts` e, com o Moodle ligado e
lento, em `test/diferencial/login-moodle-tempo.test.ts`):

1. login ou senha vazios → recusa sem contar tentativa;
2. normalização (`Auth.php`): CPF com ou sem pontuação vira só dígitos;
   o `trim` é o do PHP (não remove NBSP) — `@unificar/shared/login.ts`;
3. login com `:` → "Credenciais inválidas.", sem gravar nada (`:` não existe
   em CPF, e-mail nem nos usuários criados pelo sistema; o PHP recusa também
   bytes que não são UTF-8, que aqui não chegam porque o corpo é JSON). Essa
   recusa não basta para proteger as chaves internas (L9): a collation de
   `login_attempts` (`utf8mb4_unicode_ci`) iguala a `:` o dois-pontos de
   largura total (U+FF1A) e o pequeno (U+FE55), e `conta：<id>` contava na
   chave `conta:<id>`. Quem protege é a chave do item 5;
4. busca por e-mail **ou** usuário (a collation `utf8mb4_unicode_ci` ignora
   maiúsculas, como no PHP); se o e-mail de uma conta for o usuário de outra,
   vale o **usuário** (`ORDER BY (username = ?) DESC, id`, L5);
5. chave do limite = `conta:<id>`, ou `login:<texto>` (até 184 caracteres,
   `chaveDoTexto`, igual a `Auth::chaveDoTexto`) se o texto não casar com
   conta: e-mail, usuário e maiúsculas contam no MESMO contador (L4), e o
   prefixo fixo impede que o texto digitado vire, por qualquer comparação, a
   chave de outra pessoa (`conta:`, `2fa:`, `senha:` ou um IP — L9). Com o
   Moodle ligado, o palpite conta também na chave do usuário **como o Moodle
   o lê** (`usuarioDoMoodle`, igual a `MoodleAuth::usuarioDoMoodle`: trim,
   minúsculas, sem espaço, só `[-.@_a-z0-9]`, ou só trim e minúsculas com
   `MOODLE_EXTENDED_USERNAME_CHARS`): a conta local que esse usuário casa, ou
   `login:<usuário limpo>`; sem conta pelo texto digitado, só ela. Antes,
   "jsilva!" ia cru ao Moodle, que o lia como "jsilva", e cada variante era
   uma chave nova aqui (revisão de 08/12/2026). A falha é **reservada**
   (gravada) antes de conferir a senha e a contagem vem depois, já com ela
   (`LimiteLogin.reservar`, igual a `RateLimit::reservar`): tentativas
   simultâneas não passam todas pela mesma contagem. Alguma chave **ou** o
   IP no limite → recusa, e a reserva é desfeita (não conta);
6. conta de primeiro acesso (`force_password_change`) com 3 falhas na janela →
   conta a falha e recusa com a **mesma** resposta da senha errada
   ("Credenciais inválidas.", 401, e o mesmo custo: um bcrypt contra um hash
   descartável e, com o Moodle ligado, a ida ao Moodle com o resultado
   descartado — `igualarTempoDoMoodle`) — a mensagem própria, ou a resposta
   mais rápida, revelava que o login existe e ainda usa a senha inicial (L1).
   A contagem roda para todo login, exista a conta ou não; a orientação
   "procure o RH" é texto fixo da tela de entrada, igual para todos;
7. senha local confere: inativo → ida ao Moodle descartada (se ligado), conta
   a falha e recusa como senha errada ("Usuário desativado" só aparecia com a
   senha certa e a confirmava; voltar antes da ida ao Moodle também, L2);
   ativo → regrava o hash com custo 12 se o gravado tem outro custo/formato
   (contas migradas, custo 10, respondiam ~4x mais rápido e diziam que
   existem; `password_changed_at` não muda) e entra. Sem senha local, o bcrypt
   roda contra o hash descartável (tempo igual para login que existe e que
   não existe, L10);
8. Moodle (se `MOODLE_ENABLED` e o usuário limpo não é vazio): confere lá o
   usuário limpo e encontra a conta local (`provisionarDoMoodle`, L6), com a
   conta casada pelo usuário limpo como candidata ("jsilvá" casa aqui com
   "jsilva" pela collation, mas o Moodle autentica "jsilv"): já vinculada por
   `moodle_user_id` → entra;
   sem vínculo, o vínculo automático só vale para conta **sem senha local,
   sem outro `moodle_user_id` e ativa** (auditoria `user.moodle_link`); outra
   conta com esse usuário/e-mail → recusa como senha errada, conta a falha e
   audita `user.moodle_link_refused` (só ids e motivo, nunca senha ou token);
   nenhuma conta → cria, com auditoria `user.provision_moodle` (sem e-mail do
   Moodle, o substituto `<usuario>@moodle.local` só se não for o e-mail nem o
   usuário de outra conta; senão `.2`, `.3`..., `emailSubstituto`, L5). Nome e
   e-mail vindos do Moodle só em conta sem senha local;
9. senão, a falha (a reserva) fica: "Credenciais inválidas.".

**Limite de tentativas na MESMA tabela `login_attempts`**, com as mesmas
chaves (`conta:<id>` ou `login:<texto>`, o IP, `2fa:<id>` no segundo fator e
`senha:<id>` na troca de senha, todas com prefixo fixo do sistema) e a mesma
semântica do `RateLimit.php`: 5 falhas em 15 min por chave, uma linha por
chave e uma do IP por tentativa, gravadas ANTES de conferir a senha (ou o
código) e contadas depois (a 6ª requisição simultânea vê pelo menos 6
linhas; o bloqueio desfaz a reserva, o acerto apaga as linhas da conta e
torna a do IP um sucesso), limpeza oportunista. O IP tem teto próprio, `LOGIN_MAX_ATTEMPTS_IP` (padrão 100, o
`security.login_max_attempts_ip` do PHP), porque o hospital inteiro sai por um
IP só, e IPs/redes de `LOGIN_IP_EXEMPT` (`security.login_ip_exempt`) ficam sem
ele; o sucesso apaga **só** as linhas da chave — apagar também as do IP
deixava quem tem uma conta válida zerar o contador do IP (L3/L8). Os dois
valores têm de ser iguais no `config.php` e no `webapp.env`; a calibragem do
teto (etapa 2) está em `docs/correcoes-login-producao.md`. Compartilhar a
tabela é o ponto: alternar entre a tela antiga e a nova não dobra o número de
palpites. Acima disso, o contexto público tem um teto de requisições por
minuto e por IP (`@fastify/rate-limit`, Redis).

**Bcrypt**: `@node-rs/bcrypt` (nativo, fora da thread principal — bcrypt em JS
puro travaria o event loop ~250 ms por login). Verifica `$2y$` direto; hash
novo é gravado como `$2y$12$`, idêntico ao `password_hash` do PHP. Testado nos
dois sentidos com o próprio PHP no teste. Diferença conhecida das bibliotecas:
o `password_verify` do PHP para no byte NUL (aceita `senha\0qualquer coisa`
para o hash de `senha`) e o `@node-rs/bcrypt` não; só muda algo para quem já
sabe a senha. Nenhum dos dois regrava (L10) hash de senha com NUL — o
`password_hash` do PHP recusa NUL com erro.

**Segundo fator**: `users.two_factor_secret` lido como está hoje (base32 em
claro), TOTP de 6 dígitos, 30 s, HMAC-SHA1, janela ±1 (`Totp.php`). Melhoria:
anti-replay — o último passo aceito por usuário fica no Redis e um código de
passo igual ou anterior é recusado (script Lua atômico). A cifra do segredo
(`docs/adr/0002`) era tarefa da F1 e depois do prazo de retorno; desde
23/12/2026 pode entrar no dia da virada ou logo depois, só no Node, lendo os
dois formatos só durante a conversão.

**Auditoria** no formato do `Audit::log`: mesma tabela `audit_log`, mesmas
colunas e convenções — ação com ponto (`login`, `logout`, `password.change`),
entidade = tabela (`users`), id como texto, módulo nulo nas rotas do núcleo e
o slug nas rotas de módulo, detalhes no JSON do `json_encode` com
`JSON_UNESCAPED_UNICODE` (barra escapada `\/`), IP truncado em 45. Falha ao
auditar vai para o log e não derruba a ação.

**Flags `TINYINT(1)` lidas como o PHP lê** (`packages/db/src/schema/flag.ts`):
qualquer valor diferente de 0 é verdadeiro, como `!empty()`/`(bool)`. O
`boolean()` do Drizzle só aceitava 1; com um valor 2 deixado por importação
ou edição manual, o login novo pularia o segundo fator e a troca obrigatória
que o PHP exige, e rebaixaria um admin. Exceção: `permission_grants.allowed`
continua `=== 1`, porque é assim que o PHP o compara.

**Riscos herdados do PHP, mantidos por paridade**: nenhum em aberto no login.
Os seis que estavam listados aqui (mensagem e teto da conta de primeiro
acesso, "Usuário desativado" confirmando a senha, login certo apagando as
falhas do IP, e-mail e usuário como contadores separados, busca sem
`ORDER BY` na colisão e-mail × usuário, e o vínculo do Moodle por usuário ou
e-mail) foram fechados **nos dois lados** em 07/12/2026 (itens L1–L6 de
`docs/analise-comportamentos-legado.md`), junto com L7–L10; a verificação
independente achou e os dois lados fecharam no mesmo dia o dois-pontos
Unicode nas chaves internas (L9), as recusas que voltavam antes da ida ao
Moodle (L1/L2) e o hash de custo 10 das contas migradas (L10).

A revisão de 08/12/2026 fechou nos dois lados mais dois furos do "um
contador por conta" (L4): as variantes do usuário que o Moodle limpa e as
tentativas simultâneas (passos 5 e 8 acima; `test/diferencial/login-moodle-variantes.test.ts`).

Resíduos conhecidos, aceitos: (a) com o Moodle ligado, uma senha que também
é a certa **no Moodle** faz mais idas a ele (token, dados do usuário) e
demora mais que uma senha errada — mas isso o atacante já descobre
perguntando ao próprio Moodle; (b) conta migrada com hash de custo 10 ainda
responde mais rápido até o primeiro login certo da pessoa (bloco 6 de
`sql/consultas/login-producao.sql` conta quantas faltam). Fica como tarefa de
operação calibrar o teto do IP depois de medir em produção
(`docs/correcoes-login-producao.md`).

### Diferenças deliberadas em relação ao PHP

| PHP                                                                                                                   | App novo                                                                  | Por quê                                                                                         |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Com 2FA, `establish()` roda já na senha (audita `login`, grava `last_login_at`) e de novo no código                   | Só quando a sessão nasce, depois do 2º fator                              | Nenhuma sessão com usuário existe antes do 2º fator; auditoria sem duplicata                    |
| `security.login_ip_exempt` com item inválido é ignorado; `login_max_attempts_ip` zero ou negativo vale o padrão (100) | `LOGIN_IP_EXEMPT` inválido ou `LOGIN_MAX_ATTEMPTS_IP` < 1: a API não sobe | O erro de configuração aparece na partida (como todo o `config.ts`), não como isenção que falta |
| Logout por GET, sem CSRF                                                                                              | POST com CSRF                                                             | Logout CSRF                                                                                     |
| Código TOTP reutilizável na janela                                                                                    | Anti-replay no Redis                                                      | Phishing em tempo real / código visto por cima do ombro                                         |
| Sem teto absoluto de sessão                                                                                           | 12 h                                                                      | Sessão esquecida aberta para sempre com uso contínuo                                            |
| Regenera o ID a cada 15 min                                                                                           | Não regenera (só no login)                                                | Corridas no SPA (ver §4)                                                                        |
| `moodle.default_access` concede papéis ao usuário criado                                                              | Não concede (F1)                                                          | Grava o RBAC antigo (`user_module_access`); o equivalente em micropermissões é decisão da F1    |
| Na troca obrigatória, o portal não abre                                                                               | `/me` sem módulos e sem permissões                                        | O mesmo efeito do gate do `index.php`, para a API                                               |

Nos dois lados, um item `::ffff:a.b.c.d/NN` da lista de isentos é o IPv4
`a.b.c.d/NN` (NN de 0 a 32; acima disso o PHP ignora o item e o app novo não
sobe). Até 08/12/2026 o app novo o lia como rede IPv6, e `::ffff:10.9.9.0/24`
isentava ali todos os IPv4 (`test/diferencial/login-ips-isentos.test.ts`).
E um IPv4 só é conferido contra itens IPv4, e um IPv6 contra itens IPv6
(`IpsIsentos`, duas `BlockList`, como o `RateLimit::ipNaRede` compara só
endereços do mesmo tamanho): numa `BlockList` única, o Node conferia o IPv4
também contra as regras IPv6 pelo endereço mapeado, e `::/0`, `::/64` ou
`0::/16` isentavam todos os IPv4 (resto do mesmo defeito, revisão de
08/12/2026).

Saiu desta tabela em 07/12/2026: o `is_admin` do usuário logado, que o PHP
lia da cópia gravada na sessão no login (um administrador rebaixado continuava
administrador até o próximo login). O PHP passou a relê-lo da linha de `users`
a cada requisição, como o app novo sempre fez (item PM7 de
`docs/analise-comportamentos-legado.md`).

---

## 6. Permissões (porte de Core\Perms)

`nucleo/permissoes.ts` é o porte fiel de `Perms.php`:

1. admin global → todas as chaves do catálogo do módulo (módulo fora do
   catálogo → nenhuma);
2. módulo `'todos' => true` (o "Meu espaço") → todas as chaves menos as
   **negações explícitas** do usuário — a mesma consulta do PHP
   (`module_slug` comparado pela collation, `allowed = 0`); concessões de
   grupo não contam;
3. demais: união das concessões `allowed = 1` dos grupos; por cima, os
   registros do usuário (`allowed = 1` concede, `allowed = 0` **nega** mesmo
   que um grupo conceda). Registro de grupo com `allowed = 0` é ignorado.

Nas regras 2 e 3, `module_slug` e `perm_key` são lidos **quase como o banco
os compara** (`norm()` = `Perms::norm()`: maiúsculas ASCII viram minúsculas e
os espaços do fim saem; espaço no começo conta, como no índice único; acento
e caixa fora do ASCII, que a collation `utf8mb4_unicode_ci` iguala, os dois
lados não igualam — a linha fica fora do catálogo e não conta, e
`scripts/permissoes-revisar.php` a aponta para regravar), e só
contam chaves **do catálogo** do módulo — `'*'`, `'documents.*'` ou uma chave
removida de um `module.php` não concedem nem abrem o módulo no menu.
`inheritedFor` lê do mesmo jeito. É a regra do PHP corrigido em 07/12/2026
(PM4, PM5 e PM6 de `docs/analise-comportamentos-legado.md`); antes, uma
negação gravada à mão como `'RH'` ou `'Agenda.View'` não negava nada.

Também portados: `can`, `hasAny`, `expand` (presets com curingas `*` e
`recurso.*`, em `@unificar/shared`), `inheritedFor`, `groupIdsOf` e
`usersWith` (ativos, admins incluídos, negação individual excluída, na mesma
ordem do PHP). A gravação de concessões (`setGroupGrants`/`setUserGrants`)
fica para quando a tela de Administração > Permissões migrar.

**Teste diferencial** (`test/diferencial/permissoes.test.ts`): monta no banco
`unificar_webapp_test` 32 usuários e 13 grupos que exercitam cada regra (admin
ativo/inativo/com negação/com `is_admin = 2`, grupo, grupo sem concessão,
grupo sem membros, concessão e negação individuais, negação de grupo, módulo
'todos' com e sem negação — inclusive gravada como `'MEU'`, `'meu '` e com a
chave `'Agenda.View'` —, negação `'INTRANET'`/`'History.Restore'` sobre o
grupo, concessão de grupo `'Intranet'`/`'Documents.Export'`, espaço no fim e
no começo, `allowed = 2` em usuário e em grupo, chave e módulo fora do
catálogo, slug em maiúsculas, inativo, todos os presets) e compara, **para
todo usuário × todo módulo do catálogo + um inexistente**, o `effective()` do
TypeScript com o `Perms::effective()` do PHP rodando de verdade (subprocesso
`php` com o núcleo carregado como em `scripts/test_contraste.php` e
`UNIFICAR_DB_NAME=unificar_webapp_test`). Faz o mesmo com `usersWith()`, com
o `expand()` de todos os presets de todos os módulos, com sequências de
módulos na mesma requisição e com o `norm()` (`Perms::norm`).

**Ordem das consultas (corrigida no PHP em 07/12/2026, item PM1)**: o cache
por requisição do `Perms` fazia um módulo `'todos'` devolver só as concessões
gravadas quando outro módulo era resolvido antes na mesma requisição
(`loadAllFor()` enchia o cache de todos os slugs), e a ficha de permissões
gravava o resto como negação. O porte sempre seguiu a regra declarada; agora o
PHP também (`loadAllFor()` não guarda módulo `'todos'`), e o teste
diferencial compara sequências de módulos na mesma requisição nos dois lados.
A ficha do PHP, ao salvar, também passou a mudar só as caixas que o
administrador mudou na tela e a avisar o que foi revogado — vale para a tela
nova quando Administração > Permissões migrar.

**Mantidos de propósito nos dois lados (PM2, PM3; decisão 38 em aberto):** `allowed = 2` num
registro de usuário continua negando no caminho comum e não negando no
módulo `'todos'`, nos dois lados (PM3, mantido); `usersWith` de um módulo
`'todos'` continua listando só administradores e concessões explícitas (PM2,
só documentado; nenhum chamador consulta o Meu espaço).

**PermKey**: `"<módulo>:<recurso>.<ação>"`, ex. `'intranet:documents.view'`.
O tipo é uma união literal escrita em
`packages/shared/src/permissoes/catalogo.ts` (catálogo, presets, `SLUGS`,
`PermKey`, `PERM_KEYS`). Até a etapa 3 esse arquivo era **gerado** dos
`modules/*/module.php`; no fechamento da etapa 3 (AD119 de
[`porte-administracao.md`](porte-administracao.md)) a fonte passou a ser o
TypeScript, escrito à mão, com as abas dos painéis da Administração em
`packages/shared/src/administracao/paineis.ts`. Enquanto o PHP existir, quem
muda uma permissão muda os dois lados, e `pnpm conferir:catalogo`
(`scripts/conferir-catalogo.mjs`, sobre o JSON de
`scripts/exportar-manifestos.php`, que carrega os manifestos sem núcleo e sem
banco) falha mostrando cada diferença; o typecheck confere que a união
`PermKey` é exatamente o que o `CATALOGO` declara
(`PermKeyConfereComOCatalogo`). Uma rota ou um menu que cite chave
inexistente não compila. Na etapa 11 o conferidor vira gabarito congelado.

O `/api/auth/me` devolve as permissões efetivas por módulo **só para esconder
itens da interface**; quem decide é o servidor, rota a rota (`config.perm`).

---

## 7. Registro de módulos

`defineModule()` (`nucleo/modulos.ts`) é o espelho do `module.php`:

> **Manutenção (etapa 7a, parte a — porte-manutencao.md §14).** Terceiro
> módulo em `MODULOS` (`modulos/manutencao/`): rotas autenticadas, públicas
> (QR do local, consulta anônima, rastreamento), a tarefa
> `manutencao-rotina` e o mapa dos endereços antigos. O catálogo de
> permissões e presets passa a ter fonte em TypeScript
> (`packages/shared/src/manutencao/catalogo.ts`); desde o fechamento da
> etapa 3 (AD119) o catálogo geral também é escrito à mão
> (`permissoes/catalogo.ts`, conferido pelo `pnpm conferir:catalogo`), e o
> `packages/shared/test/manutencao.test.ts` falha se o catálogo da
> Manutenção, o bloco `manutencao` do `catalogo.ts` e o module.php
> divergirem (o que o antigo `gerar:permkeys` conferia com o `FONTE_TS`). Três
> acréscimos ao núcleo, usáveis por qualquer módulo: `config.perm` aceita
> `{ todas: [...] }` (todas as chaves, além da lista "basta uma");
> `config.auditarRecusaDeCsrf` audita `csrf_rejected` na recusa do CSRF
> (o PHP da Manutenção audita, o resto não); e o perfil de arquivos
> `manutencao` grava na raiz PRIVADA (`<STORAGE_DIR>/uploads/manutencao`,
> lida antes da pública, que guarda as fotos antigas).
>
> **Manutenção (etapa 7b, parte b — porte-manutencao.md §18.13).** As rotas
> de gestão (painel, indicadores, mapa de calor, ANVISA, calendário,
> preventivas, calibração, estoque, técnicos, limpeza, inspeções e as
> exportações) ficam em `rotasGestao.ts`, sobre os mesmos serviços: os
> certificados e as fotos pela raiz privada do perfil `manutencao`
> (`arquivosGestao.ts`, subpastas `calibrations`, `cleaning`,
> `inspections`); os avisos da rotina pelo `notificar()` do núcleo e o
> e-mail só pela fila (`enfileirar`), um por pessoa por aviso novo e só com
> o e-mail ligado na Administração (`mail.enabled`), porque o `enfileirar`
> do núcleo grava sempre e o envio é que respeita a chave. A tarefa
> `manutencao-rotina` passa a fazer os passos 0 a 5 do `cron/run.php` com
> a auditoria `cron_run` (`rotina.ts`), na mesma trava e com o mesmo
> executor único. Funções que imitam o PHP e servem às duas pontas ficam em
> `packages/shared/src/manutencao/` (a largura do `mb_strwidth` do PHP 8.4
> em `largura.ts`, o `json_encode` em `gestao.ts`). Das revisões
> (porte-manutencao.md §18.17 a §18.19): as escritas do módulo exigem o `.view` do recurso junto com a
> ação, como o `requireModule` do PHP (`comView()`; a guarda
> `exigirViewNaEscrita` recusa subir uma rota de ação sem ele, fora as de
> setores e categorias, que no PHP só pedem a ação); as listas que o PHP
> mostra inteiras e as leituras pesadas (Indicadores, ANVISA) passam por
> teto de linhas e de bytes e por vaga (`listas.ts`, DM114: 503 com
> `Retry-After` quando lota); e a tarefa pode devolver a situação `falha`
> (um passo com erro sem interromper os outros), que o executor do núcleo
> trata como erro (saída 1, `porte-nucleo.md`).

- **dados** (nome, ícone, descrição, catálogo, presets, `'todos'`) vêm do
  catálogo do `@unificar/shared`, escrito à mão desde a etapa 3 (AD119) e
  conferido contra o module.php enquanto o PHP existir;
- **código** em TypeScript, com chaves tipadas por módulo:
  `menu(pode)` (mesmo formato de seções/itens do PHP), `rotas` (contexto
  autenticado, sob `/api/<slug>`), `rotasPublicas` (o `is_public`, sob
  `/api/publico/<slug>`), `rotasSemRastro` (sob `/api/sem-rastro/<slug>`),
  `jobs` (o `cron`: tarefas `{ nome, agenda, executar }` com o nome
  prefixado pelo slug, rodadas pelo `dist/tarefas.js`) e `enderecosAntigos`
  (o mapa dos `index.php?m=<slug>&...` para as telas do app, usado pelo
  tradutor do sino);
- **`semTelas`** (etapa 10, núcleo): a API do módulo está pronta e as telas
  ainda não — rotas, tarefas e privilégios valem, mas o módulo fica fora do
  topo, do menu e do Início, e o tradutor não leva os endereços antigos dele
  a uma tela inexistente (§6, item 2, da migração total). A etapa das telas
  tira a marca (a Comunicação já tirou: `porte-chat.md`, §13).

As rotas de um módulo recebem `config.modulo` (vai para `audit_log.module`) e
só podem exigir permissões **do próprio módulo** — o servidor recusa subir se
uma rota da Intranet depender de chave do RH.

O `/me` monta o topo e o menu como `Modules::all()` + `Modules::forUser()`:
ordem, ativação, rótulo e ícone da tabela `modules` (Administração > Módulos
do PHP), visível só para quem tem ao menos uma permissão, o nome por pessoa do
"Meu espaço" (`display_name`, portado em `NOME_POR_PESSOA` — um teste confere
que nenhum `display_name` do PHP ficou sem equivalente). Módulo migrado aponta
para a rota do app novo e traz o menu; módulo ainda no PHP aponta para
`LEGACY_URL + index.php?m=<slug>`.

> **Etapa 0 da migração total (12/12/2026).** O `/me` traz só os módulos
> definidos no app (`defineModule`), cada um com a tela em `/<slug>` e o menu;
> módulo ainda não portado não aparece no topo, no menu nem no Início, e
> nenhum item aponta para o PHP. Saíram `migrado`, `url` e `legadoUrl` do
> contrato e o `externo` do `ItemMenu`. As permissões e os desativados
> continuam vindo para o catálogo inteiro (só escondem; há regras que olham
> outros módulos). Ver [`migracao-total.md`](migracao-total.md), §6, item 2,
> e [`porte-nucleo.md`](porte-nucleo.md#13-etapa-0-o-que-sai-do-código), §1.3.

**Módulo desativado** (`modules.active = 0`, Administração > Módulos do
PHP): toda rota do módulo, autenticada ou pública, responde 404 "Módulo não
encontrado ou desativado." (o `index.php:51-55`). No contexto autenticado a
conferência fica na mesma fila de hooks do contexto, **antes** do 401 de
sessão, do CSRF e da permissão, como no `index.php` (fid-07: um hook do
escopo do módulo rodava depois dos do contexto, e quem estava sem sessão ou
sem permissão recebia 401/403 em vez do 404 do PHP). A ordem é: a sessão é
lida sem recusar; a troca obrigatória de senha (se houver sessão) responde
403 primeiro, como o PHP desde 3c01bf1; depois o módulo desativado; só
então o 401 de quem não tem sessão. O módulo da rota vai em
`config.moduloAtivoExigido`, posto pelo registro do módulo. A tabela é lida a cada pedido:
desativar no PHP vale na hora para os dois lados. Sem linha na tabela, o
módulo vale ativo, como no PHP.

**Rotas do núcleo com permissão de módulo.** O cadastro de layouts de
documentos é do núcleo (`/api/layouts`, fora do prefixo de módulo) e aceita
`layouts.<ação>` de **qualquer** módulo do catálogo que declare o recurso
(hoje Intranet e Documentos) — a lista de PermKeys é calculada do catálogo.
Duas opções de `config` servem a esse caso: `mensagemPermissao` (o texto
próprio da recusa no PHP) e `modulo: 'admin'` (a auditoria vai com o módulo
`admin`, como lá).

**A Intranet — o piloto — está completa no servidor e na tela**: lista,
editor (Quill 2.0.3 do npm), gravação com versionamento, histórico e
restauração, visualização e página do papel, impressão, PDF gerado no
servidor, pré-visualização de layout, cópia pública e, no núcleo, o cadastro
de layouts. Tudo especificado em [`piloto-intranet.md`](piloto-intranet.md)
(98 requisitos com a origem no PHP, rotas, divergências, PDF, diferenciais e
e2e), com o estado de cada requisito, no servidor e na tela, em §2.K.

**Documentos (parte 1) — concluído em 11/12/2026** (servidor, telas, integração com o PHP vivo, publicação no VPS, duas rodadas de revisão, o fechamento, a verificação independente e a conferência final; `docs/porte-documentos.md`, §13 a §21). As rotas de
`docs/porte-documentos.md` §3.1 estão em `apps/api/src/modulos/documentos/`
(listas, CSV, formulário, gravação multipart em fluxo, visualização,
download e versões, papel e PDF, fluxo de aprovação, ciência, remoção,
configuração de setores, usuários do setor e categorias, notificações e
setor em foco na sessão do Node), com o estado de cada requisito em §13
daquele documento. O menu do módulo entra no `/me` com os itens da parte 2
(Dashboard, Indicadores, Planos de Ação) marcados `externo` e completados
com o `LEGACY_URL` pelo registro de módulos (`comLegado`, em
`nucleo/modulos.ts`).

> **Etapa 0 da migração total (12/12/2026).** O menu de Documentos não mostra
> mais os itens da parte 2: eles entram, nas mesmas posições, com o porte
> dela (etapa 2). O `comLegado` saiu do registro de módulos.

**Planejamento — servidor (etapa 9, 22/12/2026;
[`porte-planejamento.md`](porte-planejamento.md#14-estado-no-servidor-etapa-api), §14).**
As rotas de §3.2 daquele documento estão em
`apps/api/src/modulos/planejamento/` (Painel, planos e itens com o progresso
e o Gantt, papel e PDF do plano pelo motor de documentos, quadros com
cartões, colunas, privacidade e burndown, diagramas com versões e
exportação, modelos), o tradutor dos `index.php?m=planejamento&…` e o
script do recálculo em lote. O JSON v1 dos diagramas, a validação, o texto
canônico e o SVG ficam no pacote `@unificar/diagramas`, conferido byte a
byte contra o `lib/diagram.php` nos dois PHP, para o editor da etapa
seguinte usar o mesmo código. Nas subconsultas correlacionadas o módulo
escreve a coluna com a tabela (`col()`, em `comum.ts`): o Drizzle a escreve
sem a tabela num `select` de uma tabela só, o que apontava para a tabela de
dentro.

**Planejamento — telas e editor (etapa 9, 23/12/2026;
[`porte-planejamento.md`](porte-planejamento.md#15-estado-na-web-etapa-web),
§15 a §20).** As telas ficam em `apps/web/src/paginas/planejamento/`. O
editor de diagramas foi reescrito em React (D3 de lá) e desenha com a mesma
árvore de elementos do servidor (`packages/diagramas/src/elementos.ts`): o
SVG exportado, a miniatura e o desenho da tela saem do mesmo código. Os
diagramas grandes têm teto próprio no processo único do Node
(`modulos/planejamento/cargaDiagramas.ts`): uma vaga por pessoa e duas por
processo para o trabalho pesado (429/503 com `Retry-After`, que o editor
respeita antes de tentar de novo), um orçamento de 250 ms por pedido para as
miniaturas da lista e a memória das que passam do teto (XPL31, XPL35 e
XPL36). Mover e reordenar rodam numa transação com trava (a linha do quadro,
ou os irmãos do item) e a numeração grava só o que muda (XPL6). O erro do
banco chega embrulhado pelo Drizzle (`DrizzleQueryError`, com o do mysql2 em
`cause`): quem decide pela resposta lê o código no `cause`, como
`nucleo/errosBanco.ts` e o `erroDoBanco` de `diagramas.ts`.

**Enfermagem/CCIH — porte concluído (etapa 5, 22 e 23/12/2026).** As 21
rotas de `docs/porte-enfermagem.md` §3.1 estão em
`apps/api/src/modulos/enfermagem/`: regras puras (`regras.ts`, conferidas com
os goldens `enf_alerta` e `enfermagem`), consultas só com as colunas de cada
tela (`consultas.ts`, o relatório em lotes por id em `relatorio.ts`),
importação de CSV tudo ou nada numa transação com `GET_LOCK`
(`importacao.ts`), auditoria só com ids (`auditoria.ts`) e os endereços
antigos no tradutor (`enderecosAntigos.ts`). É o primeiro módulo com dado de
saúde: nada de nome, celular, procedimento ou dado clínico em URL, log,
auditoria ou mensagem de erro; `Cache-Control: no-store` em toda resposta;
a busca por nome vai no corpo de um POST. Sem tarefas, notificações, e-mails
nem arquivos. Os cálculos da vigilância (painel, lista com filtro calculado,
relatório) passam por vagas (`vagas.ts`, XE20) e a importação lê o CSV em
tempo linear, cedendo a vez ao laço. As telas estão em
`apps/web/src/paginas/enfermagem/`. Estado de cada requisito em §13 a §18
daquele documento; a conferência final, em §19, e a velocidade do porte, em
§20.

**Documentos (parte 2) — servidor em 22/12/2026** (`docs/porte-documentos-parte2.md`, §13).
As rotas de indicadores, lançamentos, importação e exportação, planos de ação
e o Dashboard moram em `apps/api/src/modulos/documentos/indicadores/`,
registradas dentro das rotas da parte 1 (mesmo contexto, mesmo multipart).
O motor de fórmulas, a leitura dos números (F7), o texto do `float` e o
`number_format` do PHP, a análise estatística e os modelos ficam em
`packages/shared/src/documentos/` (`formula.ts`, `numeros.ts`,
`analise.ts`, `modelos.ts`): funções puras, o mesmo código no servidor e na
tela, conferidas contra o PHP de verdade. A rotina de vencimento do PHP
(`cron/check_expiring.php`) virou a tarefa `documentos-vencimentos` do
`jobs` do `defineModule` (`indicadores/vencimentos.ts`), que passa pelo
executor, pela trava e pelo registro do núcleo e usa o `notificar` e o
`enfileirar`. O menu voltou a ter Dashboard, Indicadores e Planos de Ação
nas posições do PHP, e o tradutor de endereços antigos ganhou os padrões
desta parte (DI110). As telas (23/12/2026, §14) ficam em
`apps/web/src/paginas/documentos/` (Dashboard como entrada do módulo,
indicadores, lançamento, importação, modelos e planos), com os gráficos do
Chart.js empacotado no build (`componentes/Grafico.tsx`, carregado sob
demanda, com a tabela equivalente para leitor de tela).

**RH, parte (a) — servidor (etapa 6a, 24/12/2026;
[`porte-rh.md`](porte-rh.md#14-estado-no-servidor-etapa-6a--api), §14).**
O módulo `rh` (`apps/api/src/modulos/rh/`) entra no registro com o menu, as
rotas de §3.1 daquele documento (funcionários, ficha, atestados, documentos,
salário, pontos, elogios, treinamentos, as rotas sem tela, departamentos,
cargos, acessos e reenvio em massa), o tradutor dos `index.php?m=rh&…` e a
tarefa `rh-rotina` (limpeza do `R/cron/cleanup.php`, de hora em hora, com o
timer `unificar-tarefa@rh-rotina`). Cada contexto de rotas que recebe envio
(`rotasFuncionarios`, `rotasFicha`, `rotasConfiguracao`) é um plugin
encapsulado à parte, porque cada um registra o `multipart`. A consulta do
CEP vai pelo servidor (`GET /api/rh/cep?cep=`, DR1): o CEP vai na consulta e
não no caminho, porque o log de pedido grava o caminho sem a consulta
(`nucleo/logSeguro.ts`) — regra geral para qualquer rota nova que receba
dado pessoal: nunca no caminho. As contas criadas pelo RH (o
`EmployeeAccess`) usam a visão de contas do núcleo, que não alcança
administradores (XR10, DR12), e redefinir a senha derruba as sessões da
conta (DR14); o vínculo e a senha só valem para "conta comum" (DR19). As
telas vieram na etapa Web (`apps/web/src/paginas/rh/` e as abas da
Administração em `apps/web/src/paginas/admin/rh/`; porte-rh.md §15), a
publicação na etapa Deploy (privilégios por coluna, as duas raízes de
arquivo, o timer; §16) e o reenvio acima de 800 contas pelo comando
`dist/rh-senhas-reenviar.js` (DR20).

**RH, parte (b) — servidor (etapa 6b, 25/12/2026;
[`porte-rh.md`](porte-rh.md#29-estado-no-servidor-etapa-6b--api), §29).**
Vencimentos, agenda, férias, escalas e vacinação entram no mesmo módulo
`rh`, cada um num arquivo de rotas (`vencimentos.ts`, `agenda.ts`,
`ferias.ts`, `escalas.ts`, `vacinas/rotas.ts`) com o apoio comum em
`parteB.ts`. O motor de vacinas (`vacinas/motor.ts`) é função pura, conferida
com o golden do PHP já corrigido. A rotina `rh-rotina` ganha os passos
`vencimentos` e `vacinas` antes da limpeza (`rotinaParteB.ts`): cada aviso é
reservado pela marca do próprio registro (`UPDATE … SET marca = NOW() WHERE
id = ? AND marca IS NULL`, dentro da transação do aviso), de modo que duas
rodadas ao mesmo tempo não avisam duas vezes e as marcas gravadas pelo PHP
antes da virada valem; avisos pelo `notificar()` do núcleo e e-mails pela
fila; a saída leva só ids e contagens e o registro só números. As rotas cuja
página tem porta no PHP exigem a chave da página e a da ação
(`{ todas: [...] }`). Os gestos do portal do funcionário (parte d) ficam como
serviços sem rota (`pedirFerias`, `pedirTrocaDeEscala`,
`enviarComprovanteDeVacina`).

**RH, parte (c) — servidor (etapa 6c, 25/12/2026;
[`porte-rh-parte-c.md`](porte-rh-parte-c.md#14-estado-na-etapa-api-servidor-25122026), §14).**
A parte (c) mora em arquivos próprios do módulo `rh`, encaixados nos comuns
por blocos delimitados (`// parte (c): início` … `fim`): as rotas
autenticadas num plugin só (`rotasParteC.ts`, uma linha no `rotas.ts`), as
públicas (`rotasPublicasRh.ts`: vagas, candidatura, acompanhamento e
exclusão pelo token só por POST, política) e as **sem rastro** do canal de
denúncias (`rotasCanalSemRastro.ts`) no `defineModule`. O canal segue o desenho da fundação, no estado final das revisões
(porte-rh-parte-c.md §18, §19 e §21): o bilhete de uso único é emitido no
contexto autenticado sem vínculo com a conta, **assinado** (HMAC com chave
que só existe na memória do processo) e com o balde de 15 min; a cota por
conta e o teto global por hora também ficam na memória, e os bilhetes gastos
num conjunto por balde na memória — o envio sem rastro não toca o Redis. A
tela pede o bilhete ao abrir o formulário; se precisar pedir na hora do
envio, espera um intervalo sorteado de 15 a 45 s antes do POST. O envio
grava a denúncia com a hora cheia (as mensagens da conversa ganham id
sorteado por denúncia), guarda só o sha256 da chave,
põe o anexo numa área de espera (`complaints/.espera/`, movido pela tarefa
da hora) e devolve o recibo só na resposta; as falhas do acompanhamento são
contadas no Redis pelo HMAC do endereço com sal que gira na memória (nenhum
IP em claro, e o contador é a única chave do canal no Redis); as rotas da
comissão não escrevem log (Node e Nginx), e as notificações da comissão
saem só da tarefa da hora cheia (`notificarCanalDaHora`, marcador
`tarefas.rh-rotina.canal_ate_hora`). A `rh-rotina` ganhou, no começo, os
passos `canal` e `aniversarios` (`tarefasParteC.ts`), com saída e registro
só de contagens. Formulário com dois arquivos (a capa e o anexo do
comunicado) é lido por `lerFormularioComArquivos` (`arquivosParteC.ts`), com
os arquivos novos gravados antes da transação e os antigos apagados só
depois dela. As chaves `rh.birthdays.*` vão pela visão de configurações; as
tabelas desta parte, o canal (`rh_complaint*`) inclusive, estão na lista de
privilégios por coluna (etapa Deploy, §16), e as telas do canal
(`/app/canal/...`) são servidas pelo contexto estático sem log nem limite
por IP.

**RH, parte (d) — servidor (etapa 6d, 26/12/2026;
[`porte-rh-parte-d.md`](porte-rh-parte-d.md#14-estado-no-servidor-etapa-6d--api), §14).**
Minha Área, solicitações ao RH, brindes trocados por pontos, painel e busca
global entram no módulo `rh` (`minhaArea.ts`, `solicitacoes.ts`,
`brindes.ts`, `painel.ts`, `busca.ts`, registrados em `rotasParteD.ts`; o
apoio comum em `parteD.ts`). Minha Área, painel e busca são registros (abas,
blocos e grupos com a chave de cada um); na junção com a parte (c)
(27/12/2026, §12.2 do mesmo documento) entraram as abas Comunicados,
Pesquisas e Denúncias (`minhaAreaParteC.ts`, com as pendências do Início),
os blocos de vagas, denúncias em aberto, aniversariantes e candidatos por
situação (`painelParteC.ts`) e o grupo de candidatos da busca
(`buscaParteC.ts`), cada um num bloco `parte (c)` dos registros, sem mexer
nos desta parte. O resgate e as respostas correm numa
transação READ COMMITTED com `SELECT … FOR UPDATE` em ordem fixa
(funcionário → brinde → resgate; férias → solicitação), e a baixa do estoque
confere as linhas afetadas: pedidos simultâneos nunca deixam o saldo ou o
estoque disponível negativos. O painel guarda no Redis o bloco comum e o de
vacinas (este só para quem tem a chave), 300 s, e as gravações chamam
`esquecerPainel`; com o cache vazio, um só cálculo por chave corre no
processo (os pedidos que chegam juntos esperam o mesmo), e o bloco de vacinas
entra nas vagas das leituras pesadas do RH — sem vaga, só ele vem
"indisponível agora" e o resto do painel abre (DR323, XR328). A busca recebe o termo no corpo (fora da URL e do log) e
nunca devolve CPF nem e-mail. Avisos pelo `notificar()`, sem e-mail; a
anonimização ganha os limpadores desta parte (`anonimizacaoParteD.ts`),
inclusive os avisos com o nome da pessoa. Na web (etapa Web, §15 do mesmo
documento), as telas ficam num pedaço próprio do build (`telasParteD`, por
causa do teto de 2 MiB do precache do service worker), e as da parte (c)
entram nos mesmos registros de abas e blocos, no mesmo pedaço
(`minhaArea/abasParteC.tsx`, os blocos do `Painel.tsx`); a entrada `/app/rh` decide pelo
`destinoDaEntradaRh` e a busca Ctrl+K é uma janela montada em toda a área do
RH.

**Telas de módulo (padrão do piloto).** Cada módulo migrado tem uma porta
dentro do shell que repete o `index.php` (módulo desativado → 404; sem
permissão no módulo → 403) e entrega às telas uma função `pode(chave)`
tirada do `/me` — só para esconder; quem decide é a rota da API. Os avisos
de uma tela para a seguinte (`Core\Flash`) ficam em memória com a rota de
destino (`apps/web/src/avisos.tsx`). Páginas que o PHP abre sem o layout (o
papel timbrado) abrem fora do shell, com a barra de ações na tela e o
documento servido pela API num `<iframe>` com CSP própria.

**Motor de documentos** (`packages/documentos` + `apps/api/src/nucleo/documentos`):
o porte do `DocLayout`, do `HtmlSanitizer` (sobre o parse5, HTML5 como o PHP
8.4 da produção) e do `CssSanitizer` é um pacote de funções puras — texto
entra, texto sai — porque Documentos, RH e Planejamento vão usar o mesmo
motor (inclusive no worker, para os `cron` de cartazes e comunicados) e a
tela precisa dos mesmos slugs de fonte e da mesma configuração do editor que
o servidor usa para validar. O que tem efeito colateral fica na API:
seleção de layouts no banco, imagens do layout (gravadas no `uploads/layouts`
do PHP e lidas para `data:` com o caminho conferido), a página do papel com
CSP de nonce e o **gerador de PDF** — Chromium headless do `playwright-core`
dentro do processo, JavaScript da página desligado, quatro camadas contra
rede, tempo, tamanho e megapixels máximos, fila com espera limitada e
navegador reciclado (`piloto-intranet.md`, §5). O `playwright-core` só é
carregado no primeiro PDF (pesa ~95 MB no processo); as medições de tempo e
memória estão em `piloto-intranet.md`, §12.

**Serviços do núcleo (etapa 1 da migração total; servidor em 12/12/2026).**
O que todos os módulos que faltam usam, especificado em
[`porte-nucleo.md`](porte-nucleo.md) (NC1–NC64) e com o estado em §12
daquele documento:

- **Notificações** (`nucleo/notificacoes.ts`, `rotas/notificacoes.ts`):
  `notificar()` grava várias linhas num `INSERT` só, numa transação, com o
  link no formato antigo do PHP; o sino lê feed, contagem e lista; abrir
  marca como lida e devolve só um destino interno, traduzido do link na hora
  de mostrar. A notificação do canal de denúncias nasce com a hora já
  truncada e só aparece a partir da hora cheia seguinte; nada disso audita.
- **Tradutor de endereços antigos** (`nucleo/tradutor.ts` e os
  `enderecosAntigos.ts` de cada módulo): a query de um `index.php?m=...`
  vira um caminho sempre relativo ao próprio domínio, ou nada.
- **E-mail** (`nucleo/email/`): configuração (`settings` por cima de
  `MAIL_*`), cliente SMTP próprio com os códigos de falha do PHP, mensagem
  MIME, casca com a marca, a cifra das senhas guardadas com a mesma
  `app.key` (`APP_KEY`) e a fila `mail_queue` com as mesmas reservas e
  tentativas, mais a espera de 60 min entre uma tentativa que falhou e a
  próxima (decisão do dono, XN31 em `porte-nucleo.md` §21; o PHP lê a marca
  como uma reserva vencida, o que deixou de ser requisito com o fim do
  retorno R1 em 23/12/2026: na contingência R2, até a manhã de D+1, o PHP
  volta sobre o retrato da virada, sem marca). Log só com o id da fila e o
  código.
- **Arquivos** (`nucleo/arquivos/`): o envio em fluxo e a gravação atômica
  tirados de Documentos, os perfis (Documentos, RH, chat, manutenção) com os
  tetos e o MIME real, as raízes `uploads/` e `storage/uploads/` com os
  tokens como o banco guarda, e o download por tipo com a permissão de cada
  tipo. Documentos usa o serviço sem mudar de comportamento.
- **Auditoria** (`rotas/auditoria.ts`): a tela do administrador global com
  filtro por módulo, paginação por cursor e IP mascarado (revelar audita).
- **Limpeza** (`nucleo/limpeza.ts`) e **tarefas** (`nucleo/tarefas/`): o
  `Core\Cleanup` com os nove alvos, prazos e pisos, e o executor descrito em
  §1.

**Aparência e marca (etapa 4, servidor em 22/12/2026;
[`porte-aparencia.md`](porte-aparencia.md#13-estado-da-etapa-api-servidor), §13).**
A conta de cor, contraste, herança, paletas clara e escura e a validação
campo a campo moram num **módulo único** em `@unificar/shared`
(`aparencia/tokens.ts`, `Aparencia.*`), puro, usado pela API (marca do
shell, casca do e-mail, paleta do papel) e pela prévia da tela — conferido
byte a byte contra `Core\Branding`/`Core\Tokens` pelo harness
`test/diferencial/php/aparencia.php`. Os serviços (`nucleo/aparencia/`)
leem duas marcas de propósito: a do **portal** (tela, gravações, exportação,
temas, entrada, manifesto) e a da **sessão** (shell e Início, com a
sobreposição da unidade). Toda gravação roda numa transação com a trava
`unificar:aparencia` (com o banco no nome, `Nucleo.SQL_NOME_DA_TRAVA`, desde
a junção da etapa 6b), pega antes do BEGIN e solta depois do
COMMIT na mesma conexão (o PHP não tinha nenhuma), e grava
`settings` pela visão de configurações. As folhas são arquivos do contexto
estático, versionadas pelo SHA-256 (`MarcaDaTela.versao`); o CSS livre é
filtrado de novo ao servir; as fontes saem do próprio app (nunca Google
Fonts); o SVG enviado passa por um leitor restrito próprio que reescreve o
arquivo ou recusa (`svg.ts`). `UPLOADS_URL` (vazio = `<LEGACY_URL>/uploads`)
é a base pública de `uploads/` para os endereços das imagens e para a CSP.
Depois das revisões (§16 a §18 de lá): a espera pela trava é uma fila do
processo, sem segurar conexão do pool; as folhas, o manifesto e o
`tema-inicial.js` saem com ETag, a marca fica guardada na memória por
`MARCA_CACHE_MS` e as rotas da marca têm teto por IP
(`RATE_LIMIT_ESTATICO_PER_MIN`); o CSS livre servido perde os seletores sobre
`value` e as regras `@font-face` (`cssLivreParaServir`); na web, o shell, a
entrada, o Início, a tela de Aparência e a galeria leem só as folhas, e o
alternador dispara `portal:tema`, que os gráficos ouvem para reler as cores
(`coresDoTema`, `src/tema.ts`).

**Telas dos serviços do núcleo (etapa Web, 12/12/2026;
[`porte-nucleo.md`](porte-nucleo.md#13-estado-na-web-etapa-web), §13).** O
sino unificado fica no `Shell`, em todas as telas: um poller só por aba (a
consulta `['nucleo','notificacoes','feed']` do TanStack Query, com os
intervalos e o recuo do `app.js` do PHP), os avisos de canto e o gesto de
abrir, que segue só para rota interna (`web/src/notificacoes.ts`,
`web/src/componentes/Sino.tsx`). Os módulos leem o mesmo feed pelo gancho
`useFeedDeNotificacoes`, em vez de abrir outro poller, e as ações deles que
mudam notificações refazem toda consulta com `notificacoes` na chave (o
contador de Documentos no topo virou o do sino). A tela geral
(`/notificacoes`), a Visão geral (`/admin`, com a atividade recente) e o log
de auditoria (`/admin/auditoria`, só o admin global) completam a etapa.

**Comunicação (chat) — etapa 10 da migração total; concluída em 24/12/2026**
(servidor, telas, implantação preparada, integração, duas rodadas de revisão,
a correção das correções e o fechamento; `porte-chat.md`, §12 a §19).
Especificado em [`porte-chat.md`](porte-chat.md) (CH1–CH48, divergências
XC1–XC46, defeitos do PHP PDC1–PDC30), com o estado final em §19 daquele
documento. As rotas de `/api/chat/...` (canais, membros, conversa direta,
mensagens, threads, reações, fixados, anexos, presença, "digitando", busca e
a configuração da Administração central) estão em
`apps/api/src/modulos/chat/`, sobre os serviços do núcleo: `notificar()` em
todo aviso (dentro da mesma transação da mensagem), o perfil `chat` do
serviço de arquivos (anexos em `uploads/chat/attachments`, só pela API e só
para membros; emojis em `uploads/chat/emojis`, com teto reduzido), a
auditoria do contexto sem o texto das mensagens e o tradutor com os
endereços antigos do módulo. Presença, status escolhido e "digitando" moram
no Redis com validade (`chat:vivo:`, `chat:status:`, `chat:digitando:`;
`chat_presence` continua gravada no formato do PHP). O tempo real continua
por polling HTTP (2 s / 8 s / pulso de 30 s), medido com o processo único:
300 pessoas, 113 pedidos/s, 37% de um núcleo, p95 de 88 ms. O polling, o
pulso e o "digitando" não renovam a sessão. A conversa direta é criada sob
`GET_LOCK` do par, na mesma conexão da trava. A rotina `chat-retencao`
(`jobs` do módulo, timer instalado desligado) cumpre o `retention_days` de
cada canal e limpa anexo e texto das mensagens excluídas. As dez tabelas
entraram na lista de privilégios do Node por coluna (levantada pelo próprio
MariaDB, `porte-chat.md` §14.2) e as duas chaves `chat.*` na visão de
configurações. As telas (`apps/web/src/paginas/chat` e
`admin/chat`, `porte-chat.md` §13) tiraram o `semTelas`: o conteúdo das
mensagens é desenhado como nós do React, nunca HTML; o `img-src` da CSP ganhou
as origens de imagem do chat (emojis públicos e a prévia dos anexos pela
API).

**Meu espaço e Assistente — etapa 8 da migração total; servidor, telas e
publicação preparada em 26/12/2026, duas rodadas de revisão e a conferência
final em 27/12/2026** (`porte-meu-espaco.md`, §13 a §19; a velocidade do
porte na §20). Especificado em
[`porte-meu-espaco.md`](porte-meu-espaco.md) (MS1–MS140, decisões DMS1–DMS13,
divergências XMS1–XMS43 — a XMS42 e a XMS43 da junção da etapa 8 —, defeitos do PHP PDMS1–PDMS30; as revisões estão nas §16 a §18). As rotas de
`/api/meu/...` (Hoje, agenda, notas, tarefas, solicitações, formulários, a
caixa de e-mail pessoal e o Assistente) estão em `apps/api/src/modulos/meu/`;
tudo é da própria pessoa — o registro de outra (e o inexistente) dá 404, nem
o administrador global vê o de outra pessoa — e toda resposta sai com
`Cache-Control: no-store`. Avisos só por `notificar()` (com o link relativo
`index.php?...` que o sino traduz), auditoria só com ids. A rotina
`meu-lembretes` (`jobs` do módulo, timer próprio a cada 5 minutos) manda o
lembrete da agenda ao sino, com marca d'água na mesma transação dos avisos.
A caixa de e-mail fala IMAP e SMTP direto (cliente IMAP e leitor MIME
próprios, SMTP do núcleo), sempre no IP conferido pela trava de SSRF, com a
senha só na sessão do Redis, cifrada com chave derivada da `APP_KEY`
(campos extras do `ArmazemSessoes`). O Assistente (`nucleo/assistente/`)
chama a API do fornecedor pelo SDK oficial com o construtor explícito
(endpoint fixo, sem ler o ambiente do processo, 60 s, sem nova tentativa,
sem log do SDK); a lista de modelos e preços vem só da configuração
(`ia.modelos` ou `IA_MODELOS`), e o teto mensal é conferido e reservado
atomicamente sob `GET_LOCK` antes de cada chamada. O menu passou a poder
consultar a configuração (`filtroDoMenu` do `defineModule`): o item do
Assistente só aparece com ele ligado. A Administração › Assistente (IA)
está em `apps/api/src/admin/assistente.ts` e `rotas/admin/assistente.ts`.
As telas (`apps/web/src/paginas/meu/` e `paginas/admin/assistente/`) vêm em
pedaços sob demanda (DMS12), fora do pacote principal que o service worker
guarda; o construtor e o preenchimento dos formulários reaproveitam o
componente de perguntas das pesquisas do RH (`componentes/perguntas/`,
DMS9).

---

## 8. Convivência com o PHP

> **Migração total (12/12/2026).** A convivência desta seção fica restrita ao
> período de porte e de testes (ambiente de testes, ensaio local, e2e). Em
> produção o `/app` fica desligado até o dia da virada, e então o Node passa a
> atender tudo de uma vez. Não haverá virada do Nginx por módulo (o
> redirecionamento dos endereços antigos é aplicado inteiro no dia da virada,
> por um tradutor único) nem ponte de sessão (no dia da virada cada pessoa
> entra de novo, uma vez). O bloco do canal de denúncias abaixo continua
> valendo e é estendido às telas do canal. Ver
> [`migracao-total.md`](migracao-total.md), §1, §6 e §8.

**Nesta fase** o app novo vive sob um prefixo próprio (`BASE_PATH=/app`) no
mesmo domínio, com **login próprio contra a mesma tabela `users`** (mesmas
senhas, mesmo limite de tentativas, mesma auditoria). O Nginx manda `/app/`
para o Node e o resto para o PHP-FPM. A publicação no VPS é **opcional**
(`WEBAPP_PUBLICAR=1` no `.env` do servidor) e está pronta em `deploy/vps`
(README, seção 20): o bloco abaixo é o `deploy/vps/nginx/unificar-app.conf`,
resumido — lá cada linha tem o porquê.

```nginx
location ^~ /app/ {
    location ~ /\. { deny all; }          # o Node responderia o shell (200)
    proxy_pass http://127.0.0.1:3000;      # mantém o URI: /app/... chega ao Node
    proxy_set_header Host $host;
    # $remote_addr, e não $proxy_add_x_forwarded_for: não há proxy à frente
    # deste Nginx, então qualquer X-Forwarded-For que o cliente mande é
    # inventado e não deve nem chegar ao Node.
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host "";  # os do cliente, apagados
    proxy_set_header X-Real-IP "";
    proxy_set_header Forwarded "";
    proxy_http_version 1.1;
    client_max_body_size 72m;              # o maior corpo da API (salvar documento)
    proxy_max_temp_file_size 0;            # PDF não vai para arquivo temporário
    # CSP e os demais cabeçalhos de /app vêm do Node: não repetir aqui. O
    # HSTS é a exceção: o dono no domínio inteiro é o Nginx (os degraus do
    # README do VPS); o do Node é escondido.
    proxy_hide_header Strict-Transport-Security;
    add_header Strict-Transport-Security "max-age=<HSTS_SEGUNDOS>" always;
    error_page 502 504 = @unificar_app_fora;   # 503 curto em português
}

# Canal de denúncias no app novo: o Node não loga nada aqui; o Nginx também
# não pode (IP + caminho + hora desfariam o anonimato, como no PHP).
location ^~ /app/api/sem-rastro {          # SEM a barra: o Fastify atende
    proxy_pass http://127.0.0.1:3000;      # "/app/api/sem-rastro" sem barra
    proxy_set_header Host $host;           # no mesmo contexto
    proxy_set_header X-Forwarded-Proto $scheme;
    # Omitir o proxy_set_header NÃO basta: o Nginx repassaria os do cliente
    # (e um X-Forwarded-For forjado passaria pelo trustProxy do Node, que
    # confia no loopback). Apagados aqui; o Node apaga de novo.
    proxy_set_header X-Forwarded-For "";
    proxy_set_header Cookie "";
    proxy_set_header User-Agent "";
    proxy_set_header Referer "";
    proxy_http_version 1.1;
    access_log off;
    error_log /dev/null;                   # um 502/413 gravaria IP e caminho
    client_max_body_size 1m;               # bodyLimit padrão do Fastify
}
```

O ensaio local do VPS (`deploy/vps/ensaio/ensaio-local.sh webapp-testar`)
roda o e2e inteiro atrás desse Nginx e confere o canal fora do access log e
do error log com um 413 e um 502 provocados.

Quando um módulo migra, as URLs dele (`/index.php?m=<slug>&...`) passam a ser
redirecionadas para `/app/<slug>/...` — a virada é uma linha de Nginx, e
desfazê-la também.

**Ponte de sessão (F1).** Hoje cada lado tem a sua sessão: quem está no PHP e
clica num módulo migrado entra de novo (e vice-versa). Duas opções, a decidir
na F1:

1. **PHP lê a sessão do Node no Redis**, via um `SessionHandlerInterface`
   próprio (ou um middleware no `bootstrap.php`): lê o cookie
   `__Host-unificar_sessao`, calcula o HMAC com o `SESSION_SECRET`, busca
   `sess:<h>` e preenche `$_SESSION` (`user_id`, `user_name`, `pwd_epoch`,
   `hospital_id`...). Uma sessão só, um login só; o PHP precisaria da extensão
   redis e do segredo. Exige cuidado com o CSRF (o PHP passaria a aceitar o
   token da sessão nova) e com a expiração (renovar o TTL dos dois lados).
2. **`auth_request` do Nginx**: antes de entregar uma URL do PHP, o Nginx
   consulta um endpoint do Node (`/app/api/auth/verificar`) que responde
   200/401 e devolve o usuário em cabeçalho; o PHP confia nesse cabeçalho só
   quando vem do Nginx. Não mexe no armazenamento de sessão do PHP, mas exige
   uma rota interna sem cache e cuidado para o cabeçalho nunca vir do cliente.

A opção 1 é a mais simples de operar no VPS (um Redis, um formato); a 2 isola
melhor os dois lados. Até a decisão, o formato do registro de sessão (§4) é
tratado como contrato.

---

## 9. Regras de acesso ao banco

- **Schema compartilhado**: um MariaDB, as tabelas do PHP. O código novo não
  tem banco próprio.
- **Mudança de esquema só por migração versionada** (`sql/migrations`),
  revisada como tal e conferida pelo `schema-confere` (abaixo) — não há
  `drizzle-kit push/migrate` neste repositório. Até 23/12/2026 a regra era
  "só aditivas, nenhuma altera tabela legada", por causa do retorno ao PHP.
  Desde então (sem prazo de retorno; plano, §2): **antes da virada**, só vai
  para produção a migração que o PHP de produção tolera (tabela nova, índice,
  coluna nova com valor padrão); a que ele não tolera roda **no dia da
  virada**, com o tempo medido no ensaio, ou logo depois. **Depois da
  virada**, o app novo é o único dono do banco, e um `ALTER` em tabela legada
  é permitido quando simplifica o porte ou corrige defeito. Mudar só por
  mudar, não. **Onde fica cada migração** (plano, §2, item 1): as do porte
  ficam em `sql/migrations/node/`, que o PHP não lê (o `Migrations::files()`
  não desce em subpastas) e o executor do Node aplica. Em `sql/migrations`
  ficam só as que o PHP aplica: as de hoje, as das correções urgentes e a do
  porte que for antes da virada, espelhada no mesmo commit no `schema.sql`
  ou no `sql/modules`. Uma migração do dia da virada posta em
  `sql/migrations` seria aplicada pelo PHP de produção na próxima
  publicação.
- **Formatos dos dados**: hoje o app grava como o PHP: datas como texto
  `'AAAA-MM-DD HH:MM:SS'` no fuso -03:00 (o pool usa `dateStrings`; um `Date`
  do JavaScript reinterpretaria o horário no fuso do processo), flags gravadas
  como 0/1 e lidas como o PHP lê (diferente de 0 = verdadeiro, `flag.ts`),
  bcrypt `$2y$12$`, JSON de auditoria como o `json_encode` produz, segredo TOTP
  como está. Até 23/12/2026 a regra era "nunca mudar o formato de um dado que
  o PHP ainda lê". Desde então, depois da virada nada disso precisa seguir o
  PHP; não há obrigação de mudar o que funciona, e o app continua lendo os
  dados antigos (inclusive os links antigos, pelo tradutor). Formato novo numa
  coluna que o PHP lê segue a regra do esquema acima: antes da virada, só se
  o PHP de produção o tolerar.
- **Conexão como a do PHP** (`packages/db/src/conexao.ts`): utf8mb4 com
  collation `utf8mb4_unicode_ci`; `SET time_zone = '-03:00'` em toda conexão
  nova (a opção `timezone` do mysql2 **não** muda o fuso da sessão do banco —
  sem o `SET`, `NOW()` e `UNIX_TIMESTAMP()` rodariam no fuso do servidor e a
  época de senha divergiria da do PHP; se o `SET` falhar, a conexão é
  destruída em vez de seguir no fuso errado); `decimalNumbers: false`
  (DECIMAL como texto).
- **Gravação em várias tabelas numa transação**, mesmo onde o PHP não usa
  (a Intranet grava documento + versão com `SELECT ... FOR UPDATE` no
  documento): o resultado no banco é o mesmo do PHP no caminho normal
  (conferido pelos testes de fluxo, que executam a mesma operação nos dois
  lados), e uma falha no meio não deixa linha órfã nem dois salvamentos
  simultâneos viram erro 500.
- **Schema Drizzle escrito à mão** e conferido em teste
  (`packages/db/test/schema-confere.test.ts`): para cada tabela declarada,
  mesmas colunas, tipos e nulidade do `information_schema` do banco criado a
  partir do `sql/` do PHP. Desde 23/12/2026 (plano, §2, item 1), quando
  houver migração em `sql/migrations/node/`, ele roda contra esse banco com
  elas aplicadas pelo executor do Node; o banco dos diferenciais fica sem
  elas. No dia da virada ele roda contra o banco de produção, pelo caminho
  que a etapa 11 definir (plano, §8.11, passo 10). O `drizzle-kit pull`
  0.31.11 aborta sem mensagem contra o MariaDB 10.11 local (falha ao ler os
  CHECK `json_valid` de outras tabelas), por isso não é usado.
- Tabelas declaradas: `users`, `user_groups`, `user_group_members`,
  `permission_grants`, `modules`, `settings`, `audit_log`, `login_attempts`,
  `notifications`, `intra_layouts`, `intra_documents`,
  `intra_document_versions` e, do porte dos Documentos (parte 1, com rotas
  desde 11/12/2026; `docs/porte-documentos.md` §9), `doc_hospitals`, `doc_sectors`,
  `doc_user_sectors`, `doc_document_categories`, `doc_documents`,
  `doc_document_versions`, `doc_document_history`,
  `doc_document_acknowledgments` e `doc_indicators`; da parte 2
  (`docs/porte-documentos-parte2.md` §10, com rotas desde 22/12/2026),
  `doc_indicator_variables`, `doc_indicator_data`,
  `doc_indicator_data_values` e `doc_indicator_actions`.
- **Em produção, um usuário do MariaDB só do Node**, com privilégio mínimo:
  `deploy/vps/mariadb/webapp-privilegios.txt` lista cada tabela do schema com
  as operações que a API faz nela (as `doc_*` com `-`, menos as duas lidas
  só para contar, só nas colunas usadas). Tabela nova no schema, ou operação nova
  numa tabela, pede a linha correspondente lá — o
  `apps/api/test/integracao/usuario-do-banco.test.ts` falha se uma tabela do
  schema faltar na lista, e no ensaio local o e2e roda com esse usuário (o
  que faltar aparece como "command denied").
- **Contas pela visão** (pdf2-04): na tabela `users` o usuário do Node só
  lê e grava `last_login_at`. Senha, troca obrigatória, vínculo e dados do
  Moodle são gravados pela visão `unificar_webapp_contas`
  (`deploy/vps/mariadb/webapp-visoes.sql`, `SQL SECURITY DEFINER`,
  `WITH CASCADED CHECK OPTION`), que não enxerga conta de administrador:
  um Node invadido não troca a senha do admin para entrar no PHP. Com
  `DB_CONTAS_PELA_VISAO=1` (o modelo de produção), o app grava por ela
  (`nucleo/contas.ts`) e recusa as gravações de conta de administrador (a
  troca de senha responde 403 com o aviso de que ela é feita no PHP —
  divergência D28 do piloto). Sem a variável (desenvolvimento e testes), grava
  direto em `users`. O resíduo — um Node invadido ainda grava a senha de
  quem não é admin — está em `piloto-intranet.md`, §11.
- **`try/catch` em consulta a tabela de outro módulo só engole tabela
  ausente** (`nucleo/errosBanco.ts`, ER_NO_SUCH_TABLE): permissão negada ou
  banco fora sobe como erro. Tratar qualquer erro como "módulo não
  instalado" faria a exclusão de um layout em uso nos Documentos apagá-lo, se
  um GRANT faltasse.

---

## 10. Estratégia de testes

| Camada                                                 | Onde                                                                                              | O que garante                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unitário (Vitest)                                      | `packages/shared/test`, `apps/api/test/unidade`                                                   | normalização de login/CPF, regras da senha, catálogo/expand, bcrypt ⇄ PHP, TOTP ⇄ PHP e vetor da RFC, anti-replay, expiração de sessão (relógio injetado), configuração, servidor recusando subir                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Schema                                                 | `packages/db/test`                                                                                | Drizzle × information_schema (nas tabelas do piloto, também padrões, índices e chaves estrangeiras); fuso e collation da conexão                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Integração (Vitest + `fastify.inject`)                 | `apps/api/test/integracao`                                                                        | login completo contra `unificar_webapp_test` + Redis: identificadores, recusas, limite de tentativas (inclusive compartilhado com o PHP), auditoria, anti-fixation, CSRF, origem, troca obrigatória, épocas de senha e de backup, permissão por rota, 2FA, Moodle (servidor falso), teto por IP, contextos sem rastro e estático                                                                                                                                                                                                                                                                                                                                             |
| Diferencial (Vitest + `php`)                           | `apps/api/test/diferencial`                                                                       | o código PHP de verdade como oráculo: `Perms`, menu da Intranet, paleta da marca e o módulo único dos Tokens (`Branding`, `Tokens`, `Themes`; a gravação da Aparência pelo mesmo gesto, em cópias do banco), catálogo escrito à mão igual ao dos `module.php`; o motor de documentos (sanitizadores com milhares de casos sorteados de semente fixa, HTML do Quill real, `renderHtml` byte a byte); **fluxos** da Intranet e dos layouts executados no PHP vivo (`php -S`) e no app novo, comparando linhas, auditoria e avisos; **interoperação** (documento gravado de um lado, papel idêntico do outro)                                                                   |
| Revisão adversarial                                    | `apps/api/test/integracao/revisao-adversarial.test.ts`, `apps/api/test/unidade/logSeguro.test.ts` | ataques e descuidos com o resultado exigido: URL codificada sem perder o no-store, 404 sob sem rastro sem log, log sem query string nem valores de consulta, cookie da etapa 2FA que não vale como sessão, flags = 2, permissão antes do handler e da validação, variações de login no mesmo contador, falhas do 2FA que um login novo não zera, limite da senha atual, cookies `__Host-`/Secure em https, proxy de confiança IPv4/IPv6                                                                                                                                                                                                                                      |
| PDF (Vitest + Chromium + `pdftotext`)                  | `apps/api/test/integracao/intranet-pdf.test.ts`                                                   | PDF válido em todos os tamanhos de página, páginas iguais às da impressão do navegador, capa, cabeçalho e rodapé em toda página; isca HTTP local não acertada, `file://` não lido; tempo, fila (recusa antes de montar o papel) e imagens grandes                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Paridade de impressão (Vitest + Chromium + `pdftoppm`) | `apps/api/test/diferencial/intranet-impressao.test.ts`                                            | o papel do PHP vivo e o do app novo para os mesmos documentos (tabela, listas, imagem, capa, fontes, várias páginas, paisagem, cabeçalho fixo e em fluxo): mesmo HTML, 0 pixel diferente na tela e na impressão, e o PDF do servidor com as mesmas páginas, tamanho e margens do `page.pdf()` da tela de impressão do PHP                                                                                                                                                                                                                                                                                                                                                    |
| E2E (Playwright)                                       | `apps/web/e2e`                                                                                    | build de produção servido pela API: shell e menu; cada fluxo da Intranet e do cadastro de layouts com contas de permissões diferentes criadas no preparo (criar, editar, versionar, restaurar, publicar, cópia pública sem sessão, imprimir, PDF do servidor, ações escondidas e recusadas pela API); celular sem rolagem lateral; teclado; estados de carga e falha; nenhum erro de console nem recusa de CSP; service worker sem nenhuma resposta de /api em cache; **interoperação com o PHP vivo** (`php -S` no mesmo banco): o mesmo documento e o mesmo layout gravados, abertos e salvos pelas duas telas, e o mesmo colar do Word e do Google Docs nos dois editores |

Os testes de integração e os diferenciais compartilham o banco e o IP
`127.0.0.1` em `login_attempts`: rodam um arquivo por vez
(`fileParallelism: false`), cada arquivo cria e apaga as próprias fixtures
(prefixo no `username`) e o Redis usa um prefixo aleatório por execução.

Os Documentos (parte 1) seguem o mesmo desenho: `documentos-rotas.test.ts`
(integração: matriz de permissões por rota, escopo de setor, envio em fluxo
com o heap medido, download), `documentos-regras.test.ts` (o código do
módulo PHP como oráculo pelo harness `diferencial/php/documentos.php`, com
formulários, listas, CSV e MIME sorteados ou gerados na hora) e
`documentos-fluxos.test.ts` (PHP vivo × app novo sobre documentos gêmeos, e
um lado criando e o outro baixando, aprovando e confirmando). A pasta de
uploads dos testes é temporária (`apoio/documentos.ts`, `raizDeTeste`).

A parte 2 dos Documentos segue o mesmo desenho: as funções puras contra o
PHP pelo harness `diferencial/php/documentos2.php` (fórmulas com o golden e
20 000 expressões sorteadas, números e formatos, análise, modelos, o
`mail_template`), `documentos2-fluxos.test.ts` (PHP vivo × app sobre
indicadores gêmeos, linha a linha, e interoperação), a rotina contra o
`cron.php` de verdade em duas cópias do mesmo banco
(`documentos-vencimentos.test.ts`, com a segunda-feira sob a libfaketime) e
a integração `documentos-indicadores.test.ts` (matriz das 21 rotas, tetos,
logs sem dado pessoal).

Os serviços do núcleo (etapa 1) seguem o mesmo desenho: diferenciais
`nucleo-*.test.ts` com o harness `diferencial/php/nucleo.php` (e-mail e
cifra nos dois sentidos, fila e limpeza em duas cópias do mesmo banco,
notificações, tradutor, auditoria pela tela do PHP) e integração
(`nucleo-rotas`, `nucleo-tarefas`, `nucleo-fila-smtp`, `nucleo-arquivos`).
Na etapa Integrar ([`porte-nucleo.md`](porte-nucleo.md#15-estado-final-etapa-integrar),
§15) entraram os de ponta a ponta com o **comando** das tarefas num processo
à parte: a fila entre o PHP e o Node nos dois sentidos
(`nucleo-fila-ponta-a-ponta`), a limpeza num banco do ambiente de testes
(`nucleo-limpeza-semeado`), as notificações gravadas pelo PHP no sino do app
(`nucleo-sino-php`) e as medições (`integracao/nucleo-medicoes`, só com
`MEDIR_NUCLEO=1`). O SMTP é sempre um servidor falso local e roteirizado
(`test/apoio/smtpFalso.ts`), nunca um de verdade.

O Planejamento (etapa 9) segue o mesmo desenho: `planejamento-rotas.test.ts`
(integração: a matriz lida da tabela de rotas do próprio documento, as
divergências, o tradutor e os logs sem dado pessoal),
`planejamento-progresso.test.ts` e `planejamento-diagramas.test.ts` (o PHP
como oráculo pelo harness `diferencial/php/planejamento.php`, no 8.3 e no
8.4) e `planejamento-fluxos.test.ts` (PHP vivo × app no mesmo banco: linhas,
auditoria, leitura cruzada, e o que a tela do PHP calcula — cronograma,
burndown, Painel — lido do HTML dela). O RH (etapa 6a) também:
`rh-rotas.test.ts` (integração: matriz de permissões, CSRF, tetos, XR1, XR4,
anonimização com atacante, log e auditoria sem dado pessoal),
`rh-funcoes.test.ts` (harness `diferencial/php/rh.php`), `rh-tradutor.test.ts`
(tradutor e menu × PHP), `rh-rotina.test.ts` (o `cleanup.php` × a tarefa, em
duas cópias do banco e duas pastas iguais), `rh-rotina-semeado.test.ts` (a
mesma comparação no banco do ambiente de testes), `rh-fluxos.test.ts` (PHP vivo ×
app no mesmo banco), `rh-download.test.ts` (o download pela rota, com os dois
formatos de token), `rh-medicoes.test.ts`, `rh-revisao1.test.ts` e
`rh-revisao2.test.ts` (regressões das revisões) e dois testes que leem o
próprio documento: `porte-rh-diferenciais.test.ts` (a §7.2 × os casos do
`rh-fluxos`) e `porte-rh-superficie.test.ts` (a §3.1 × as rotas registradas e
a §8 × o arquivo de privilégios). `PREFIXO_REDIS_TESTE` troca o prefixo
das chaves do Redis nos testes (padrão `teste-webapp`), para frentes que
rodam lado a lado na mesma máquina. A parte (b) do RH (etapa 6b) soma
`rh-vacinas-golden.test.ts` (o motor × golden e V10; V3/V6 só no app),
`rh-parte-b-fluxos.test.ts` (PHP vivo × app no mesmo banco, cada gravação
e a auditoria) e `rh-parte-b.test.ts` (integração), e estende o
`rh-rotina` e o `rh-rotina-semeado` aos três cron do RH. A parte (d) (etapa
6d) soma `rh-parte-d-fluxos.test.ts` (PHP vivo × app, com o harness
`diferencial/php/rh-parte-d.php` que chama os controladores do PHP com uma
`View` falsa e devolve os dados da tela), `rh-parte-d-tradutor.test.ts`,
`rh-parte-d.test.ts` (integração) e `rh-parte-d-corrida.test.ts` (dez
pedidos simultâneos de resgate e de resposta, com as invariantes de saldo e
estoque conferidas depois de cada cenário).

A Enfermagem/CCIH segue o mesmo desenho: `enfermagem-golden.test.ts` (os
goldens da caracterização com `excecoes.json` e as divergências só do app,
em `diferencial/enfermagem-divergencias.ts`), `enfermagem-fluxos.test.ts`
(o mesmo gesto no PHP vivo e no app sobre cirurgias gêmeas, com o harness
`diferencial/php/enfermagem.php`; a porta do PHP pode ser fixada em
`ENF_PHP_PORTA`), `integracao/enfermagem-rotas.test.ts` (matriz de
permissões, tetos, auditoria e log sem dado de paciente, tradutor),
`integracao/enfermagem-carga.test.ts` (o laço do Node e a memória sob
importações e aberturas simultâneas), `unidade/enfermagem-leitura.test.ts`
(a leitura do CSV) e `integracao/enfermagem-medicoes.test.ts` (as medições,
só com `MEDIR_ENFERMAGEM=1`).

Os **testes de caracterização do PHP** (`tests/caracterizacao/`, outra frente)
congelam o comportamento atual; o diferencial daqui é a ponte entre eles e o
código novo: a cada regra portada, o PHP rodando de verdade é o gabarito.

---

## 11. Convenções de código

- Nomes, comentários, documentação e textos de interface em **português do
  Brasil**. Comentário explica o **porquê** (a regra do PHP que está sendo
  preservada, o ataque que a linha evita), não o óbvio.
- TypeScript **strict** (`noUncheckedIndexedAccess` incluído). ESLint com
  informação de tipo; `no-floating-promises` e `no-misused-promises` são erro
  — uma promessa esquecida no servidor é uma auditoria que some em silêncio.
- **Contratos da API em Zod** no `@unificar/shared`, usados pelo servidor
  (validação e serialização) e pelo web (tipos e parse das respostas).
- Toda rota declara `config.perm` (PermKey, lista = basta uma,
  `{ todas: [...] }` = todas, ou `QUALQUER_USUARIO`) ou `config.public: true`. Rota de módulo só exige chave
  do próprio módulo.
- Acesso ao contexto autenticado sempre por `autenticado(req)`, que lança fora
  do contexto certo.
- Nada de CDN, `<style>`/`<script>` embutidos ou `unsafe-*` na CSP.
- Respostas de API com `Cache-Control: no-store`; o service worker nunca as
  guarda (NetworkOnly).
- Abstração só onde houver dois usos reais. Mensagens de erro iguais às do PHP
  quando a regra é do PHP.
- Nunca escrever identificadores de modelo de IA em código, comentários,
  documentação ou commits. Nunca enviar dados pessoais a serviços externos.

---

## 12. Pendências conhecidas (F1 e adiante)

- ~~Ponte de sessão com o PHP (§8)~~ — não será feita: migração total
  (12/12/2026), [`migracao-total.md`](migracao-total.md), §6.
- Cifra do segredo TOTP (`docs/adr/0002`; no dia da virada ou logo depois,
  desde 23/12/2026, só no Node; até lá o segredo fica como o PHP lê, decisão
  DA6 da etapa 3). ~~Telas de ativar/desativar 2FA~~ — feitas na etapa 3
  (`/conta/2fa/*`, `src/paginas/conta`).
- ~~`apps/worker` com BullMQ, quando o primeiro `cron` migrar~~ — substituído
  pelo comando `dist/tarefas.js` (etapa 1, 12/12/2026; §1). A unit modelo e
  um timer por tarefa já estão no `deploy/vps`, instalados desligados até a
  virada (`porte-nucleo.md` §14); falta o modo instalado sem publicar
  (etapa 11).
- ~~Acessos padrão de usuários vindos do Moodle no modelo de micropermissões~~ —
  feito na etapa 3 (`MOODLE_DEFAULT_ACCESS`, decisão DA3).
- ~~Administração de grupos e permissões (`setGroupGrants`/`setUserGrants`)~~ —
  feita na etapa 3 (`/admin/usuarios/:id/permissoes`, `/admin/grupos` e as
  telas da ficha e dos grupos).
- Tema escuro, CSS livre do administrador, logo e fundo do login no shell
  (hoje: nome, cores do tema claro e o ícone padrão).
- ~~Sino de notificações no topo~~ — feito na etapa Web da etapa 1
  (12/12/2026; [`porte-nucleo.md`](porte-nucleo.md#13-estado-na-web-etapa-web), §13).
  Falta a tela de Configurações com os intervalos (etapa 3; o servidor,
  `/admin/configuracoes/geral`, está feito).
- Recuperação de senha por e-mail (no PHP, `forgot`/`reset`): servidor feito
  na etapa 3 (`/auth/recuperar-senha`, `/auth/redefinir-senha`, e-mail pela
  fila); falta a tela.
- Vacinação do RH, quando migrar: portar o motor **já corrigido** no PHP
  (`Vaccine::evaluate`/`computeDates`; V1, V2, V7–V10, V13, V14, D2 e D6,
  corrigidos em 07/12/2026 — `docs/correcoes-vacinacao-producao.md`) e
  conferir com o golden de `vacina`, regenerado em 08/12/2026, mais as 11
  saídas de `excecoes.json` do V10; V3 e V6 entram
  só no porte, registrados em `tests/caracterizacao/excecoes.json` nessa hora.
  Portado na etapa 6b (25/12/2026, `porte-rh.md` §29): o golden e as 11
  saídas V10 conferem; V3 e V6 ficam em
  `apps/api/test/diferencial/rh-vacinas-divergencias.ts` (saída do PHP e do
  app lado a lado) e entram no `excecoes.json` com a etapa 11, quando os
  diferenciais forem congelados em gabaritos (`migracao-total.md` §7.4).
- Indicadores (Documentos): portados (servidor em 22/12/2026 e telas em
  23/12/2026, `docs/porte-documentos-parte2.md` §13 e §14) com o avaliador
  corrigido abaixo em `packages/shared/src/documentos/formula.ts`, o mesmo
  módulo no servidor e na tela, conferido contra o golden e o `formula.php`.
- Indicadores (Documentos) e Planejamento, quando migrarem: portar o
  avaliador de fórmulas **já corrigido** no PHP (F1–F3, F5, F6, F8, F9 e F11,
  07/12/2026 — `docs/correcoes-formulas-planejamento-producao.md`) como **um
  só calculador** no navegador e no servidor (o PHP já tem o par
  `includes/formula.php` ↔ `assets/documentos/formula.js`, conferido em
  22.421 expressões), a leitura dos valores digitados de F7 ("1.250"
  recusado, "1.250,5" = 1250,5) e o `plan_recalc_progress` com P3–P5;
  comparar com os goldens `formula` e `planejamento` mais `excecoes.json`
  (38 saídas novas). O `round()` imita o PHP 8.4 da produção (P1); P2
  (progresso dos contêineres limitado a 0..100) entra só no porte.
  > **Etapa 9, servidor (22/12/2026).** Feito para o Planejamento: o
  > `plan_recalc_progress` portado (`progresso.ts`) bate com os 27 casos do
  > golden `planejamento` mais as 3 exceções (P3–P5) e com o PHP de agora em
  > 2 000 planos sorteados no 8.3 e no 8.4; P2 é a XPL8 de
  > [`porte-planejamento.md`](porte-planejamento.md#6-divergências-deliberadas).
  > O avaliador de fórmulas segue para os Indicadores (Documentos, parte 2).
- Enfermagem/CCIH: regras portadas em 22/12/2026 e módulo fechado em
  23/12/2026 (etapa 5, `docs/porte-enfermagem.md` §13 e §19), conferidas com
  os goldens; as 17 divergências só do app ficam em
  `diferencial/enfermagem-divergencias.ts` (levá-las ao `excecoes.json`, fora
  de `webapp/`, fica para o orquestrador).
- Manutenção e as datas do RH, quando migrarem (a Enfermagem já seguiu
  esta regra): portar as
  regras **já corrigidas** no PHP (C1, C4, C6–C13; D1, D9, D10 e D11 —
  `docs/correcoes-enfermagem-producao.md` e
  `docs/correcoes-datas-producao.md`) e conferir com os goldens
  `enf_alerta`, `enfermagem` e `manutencao` mais as saídas de
  `excecoes.json`; D3–D5, D7, D8 e C5 entram só no porte (recusa de data
  inválida), registrados em `excecoes.json` nessa hora. O resumo de todas as
  correções está em `docs/correcoes-legado.md`.
- Serviços do núcleo, etapas 0 e 1 da migração total
  (`docs/porte-nucleo.md`): concluídas em 23/12/2026 — notificações e sino,
  e-mail e fila, auditoria, limpeza, tarefas agendadas com executor único,
  serviço de arquivos e tradutor de endereços antigos; duas rodadas de
  revisão, a verificação independente das correções e a conferência final
  (§16 a §19); velocidade em §20. Ficam as decisões do dono (§19.4), as
  telas da etapa 3 e a virada.
- Comunicação (chat) (`docs/porte-chat.md`): concluída em 24/12/2026 —
  servidor, telas, implantação preparada (timer da retenção desligado),
  integração, duas rodadas de revisão, a correção das correções e o
  fechamento (§19); velocidade em §19.7. Ficam: as decisões do dono (D1–D3,
  os tetos novos e o trecho nos avisos, §19.5), o PDC20 do PHP em produção
  (§6), a rota pública do `index.php` para o `chat.js` antigo, o dono das
  pastas `uploads/chat/` e o timer ligado (etapa 11), e a medição do polling
  no VPS de testes.
- Documentos, parte 1 (`docs/porte-documentos.md`): concluída em
  11/12/2026 — servidor, telas, interoperação com o PHP vivo pela tela (papel
  com 0 pixel diferente), publicação no VPS (privilégios por coluna, pasta
  compartilhada com o PHP-FPM), duas rodadas de revisão, o fechamento (§19),
  a verificação independente e a conferência final (§21); velocidade em §20.
  Ficam: as decisões do dono sobre os defeitos do PHP
  (§11), a virada dos endereços antigos (§5.3), a medição no VPS e a parte 2
  (indicadores e Dashboard), que continua no PHP com o cron de vencimento.
- Piloto da Intranet: concluído em 09/12/2026 (revisado em duas rodadas e
  fechado com a crítica de completude; a velocidade do porte está em
  `piloto-intranet.md`, §13). Ficam: o cabeçalho da capa sobre o conteúdo
  (R68) e a ordem de cor e fundo invertida a cada abertura (R31), a corrigir
  no PHP e no app novo juntos (as divergências D3, D4, D8, D9 e D18 foram
  corrigidas também no PHP em 07/12/2026, com o ajuste do D3 de 08/12/2026,
  e D5, D21 e D22 em 08/12/2026: `piloto-intranet.md`, §4); as correções no
  PHP que acompanham D24 e D25; PHP 8.4 local e na CI para o diferencial
  exato do sanitizador no HTML malformado; as medições do PDF refeitas no
  VPS; o menu da Administração sem a "Configuração dos módulos"
  (`piloto-intranet.md`, §11). Regra que o piloto deixou para os próximos
  módulos: lista e histórico leem só as colunas que a tela mostra — o
  `SELECT *` do PHP sobre colunas de 16 MB derruba o processo inteiro do
  Node, não só o pedido.
