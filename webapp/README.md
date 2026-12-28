# Unificar — app novo (TypeScript)

Código novo do Unificar: API Fastify 5 + PWA React 19 sobre o **mesmo** banco
MariaDB do PHP, que ele vai substituir por inteiro numa troca única (migração
total, abaixo). Nesta fase o app vive sob `/app`, com login próprio contra a
mesma tabela `users`.

A arquitetura, as regras de convivência com o PHP e as decisões estão em
[`docs/arquitetura.md`](docs/arquitetura.md).

> **Migração total (12/12/2026).** A convivência por estrangulamento deixou de
> ser o destino: o dono decidiu portar tudo e trocar de uma vez, sem período em
> que PHP e app novo atendem usuários juntos. A convivência descrita aqui vale
> só durante o porte e os testes; em produção o `/app` fica desligado até o
> dia da virada. O plano (inventário, ordem, virada, contingência e
> estimativa) está em [`docs/migracao-total.md`](docs/migracao-total.md).

> **Sem prazo de retorno (23/12/2026).** O dono decidiu que não é preciso
> manter o PHP funcionando sobre o que o app grava: a prioridade é migrar
> tudo. Depois da virada o app é o único dono do banco, e esquema e formatos
> podem mudar por migração versionada quando isso simplificar ou corrigir
> defeito; antes dela, só vai para produção o que o PHP de produção tolera.
> O PHP de verdade continua sendo o gabarito dos testes diferenciais até a
> virada. Regras em [`docs/arquitetura.md`](docs/arquitetura.md), §9.

## Requisitos

- Node 22.22 ou mais novo e pnpm 10 (`corepack enable` ou `npm i -g pnpm@10`)
- MariaDB 10.11 (ou MySQL 8) com o banco do sistema — para desenvolvimento,
  crie um banco local com o script do PHP (na raiz do repositório):

  ```bash
  php scripts/banco-local.php unificar_dev --recriar        # admin / Admin@12345
  ```

- Redis 7 (`redis-server`)
- PHP 8.3+ CLI com `pdo_mysql` — usado pelos testes diferenciais (o PHP de
  verdade é o gabarito) e pelo gerador do catálogo de permissões
- Para o e2e e para o PDF gerado no servidor: Chromium do Playwright
  (`npx playwright install chromium`, se a máquina ainda não tiver; os testes
  usam o de `PLAYWRIGHT_BROWSERS_PATH`)
- Para os testes do PDF: `pdftotext` (pacote `poppler-utils`), que extrai o
  texto de cada página

## Primeiros passos

```bash
cd webapp
pnpm install
cp .env.example .env      # ajuste DB_*, REDIS_URL e gere o SESSION_SECRET:
                          #   openssl rand -hex 32
pnpm dev                  # API em :3000 e Vite em http://localhost:5173/app/
```

Em `pnpm dev`, o Vite faz proxy de `/app/api` e do manifesto para a API — o
navegador fala com uma origem só, como em produção. Entre com um usuário do
banco (no banco local: `admin` / `Admin@12345`).

## Comandos (na pasta `webapp/`)

| Comando                                        | O que faz                                                                                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                     | API (tsx watch) + web (Vite)                                                                                                          |
| `pnpm build`                                   | build do web (`apps/web/dist`, com service worker) e da API (`apps/api/dist/index.js` e `dist/tarefas.js`)                            |
| `pnpm test`                                    | Vitest em todos os pacotes: unitários, integração, schema e diferenciais                                                              |
| `pnpm e2e`                                     | build + Playwright contra o build de produção servido pela API (ver "E2E" abaixo)                                                     |
| `pnpm lint`                                    | ESLint (com tipos) + Prettier                                                                                                         |
| `pnpm typecheck`                               | `tsc` em todos os pacotes                                                                                                             |
| `pnpm format`                                  | Prettier gravando                                                                                                                     |
| `pnpm conferir:catalogo`                       | confere o catálogo escrito à mão (`catalogo.ts`, `paineis.ts`) contra `modules/*/module.php`; `--mostrar` imprime o esperado          |
| `pnpm verificar:permkeys`                      | o mesmo que `conferir:catalogo` (nome antigo, mantido para os roteiros existentes)                                                    |
| `pnpm --filter @unificar/api tarefas --listar` | lista as tarefas agendadas; `... tarefas <nome> [--simular]` roda uma (só com `cron.executor` = `node`; `docs/porte-nucleo.md`, §3.4) |

### Banco e Redis dos testes

Dois bancos (etapa 11, [`docs/virada.md`](docs/virada.md), V2):

- o **banco do app** (`DB_NAME`, padrão `unificar_webapp_test`): o do
  `scripts/banco-local.php` mais as migrações do D (`sql/migrations/node/`)
  aplicadas pelo executor do Node, como depois da virada. Nele rodam o
  `schema-confere` (`packages/db`), a integração e a unidade da API e o e2e;
- o **banco dos diferenciais** (`DB_NAME_DIFERENCIAL`, padrão
  `<DB_NAME>_dif`): só o do `banco-local.php`, sem as migrações do D — o
  esquema do PHP de produção, onde o PHP roda como especificação. O
  `apps/api/vitest.config.ts` roda `test/diferencial` nele (projeto
  `diferencial`, depois do projeto `app`); os dois diferenciais cujo ponto a
  migração do D 002 muda (o bloco de férias ligado pela coluna) rodam no
  banco do app, com a divergência declarada (DV2).

Para recriar os dois (o nome precisa ter "test"):

```bash
node scripts/bancos-de-teste.mjs              # ou: pnpm bancos:teste
node scripts/bancos-de-teste.mjs --app        # só o do app
node scripts/bancos-de-teste.mjs --diferencial
```

O `schema-confere` reprova no banco sem as migrações do D (o teste
"sem as migrações do D, o schema-confere reprova" confere isso contra o
`DB_NAME_DIFERENCIAL`), e o `e2e/preparar.ts` para antes de começar se o banco
do e2e não tiver todas elas.

Por padrão conectam pelo socket `/run/mysqld/mysqld.sock` como `root` sem
senha (o arranjo do ambiente local). Para outro ambiente, exporte
`DB_HOST`/`DB_PORT` (ou `DB_SOCKET`), `DB_USER`, `DB_PASSWORD`, `DB_NAME` e
`REDIS_URL` (e `DB_NAME_DIFERENCIAL`). O Redis é usado com um prefixo de
chaves aleatório por execução, apagado no fim. Os testes diferenciais chamam o
`php` do PATH (ou `PHP_BIN`) com `UNIFICAR_DB_NAME` no banco dos diferenciais;
os de fluxo e de
interoperação sobem também o PHP de verdade (`php -S` numa porta livre, na
raiz do repositório, ou, nos de Documentos, numa raiz pública temporária que
divide o `uploads/` com a API) e fazem login nele como uma pessoa faria.
Numa máquina dividida, `FAIXA_PORTAS_PHP_TESTE=<início>-<fim>` faz o
`php -S` usar a primeira porta livre da faixa. Uma porta fixa pedida (como
`MAN_PHP_PORTA` ou `ENF_PHP_PORTA`) que já esteja ocupada é recusada antes
de subir, e o servidor só conta como pronto quando é o próprio `php -S` que
responde (`apps/api/test/apoio/servidorPhp.ts`).

O PHP dos testes (vitest e e2e) lê o config versionado
`apps/api/test/apoio/config-teste.php` (`UNIFICAR_CONFIG`, exportado pelo
`apps/api/vitest.config.ts` e pelos apoios), não o `config/config.php` da
máquina: um clone novo não precisa criar config nenhum. Ele pega o banco de
`UNIFICAR_DB_NAME` e a conexão das mesmas `DB_HOST`, `DB_PORT`, `DB_USER` e
`DB_PASSWORD` (sem `DB_HOST`, o socket padrão do PHP); e-mail e Moodle vêm
desligados. Se o config apontado não ler o banco do teste, o `ServidorPhp` e
o `e2e/preparar.ts` param antes de começar, com a causa.

### E2E (Playwright)

```bash
export DB_NAME=unificar_webapp_test E2E_PORT=3100   # padrões; troque à vontade
pnpm e2e                                             # build + Playwright
```

`E2E_REDIS_PREFIX` fixa o prefixo das chaves da API do e2e no Redis (para
apagá-las no fim, `redis-cli --scan --pattern '<prefixo>*'`); sem ele, cada
execução sorteia um `e2e-webapp:<hex>:`.

O `pnpm e2e` gera o build de produção e o Playwright sobe a própria API
(`apps/api/dist`) servindo o `apps/web/dist` na porta `E2E_PORT`, contra o
banco `DB_NAME` — e, ao lado, o PHP de verdade (`php -S 127.0.0.1:$E2E_PHP_PORT`,
padrão 8090, com `UNIFICAR_DB_NAME=$DB_NAME`) para os testes de
interoperação (`e2e/interoperacao-php.spec.ts`: o mesmo documento da
Intranet criado, editado, versionado, publicado e restaurado nas duas telas,
o mesmo colar do Word e do Google Docs nos dois editores, e o cadastro de
layouts salvo de um lado e do outro; `e2e/documentos-interoperacao.spec.ts`:
documentos, arquivos, versões, ciência, notificações do cron e configuração
de Documentos feitos num lado e conferidos no outro). O PHP é servido de uma
raiz pública temporária (`$TMPDIR/unificar-e2e-<porta>`, com cópias de
`index.php`, `localizar.php` e `cron.php` e o código lido do repositório por
`UNIFICAR_APP`) cujo `uploads/` é o mesmo `UPLOADS_DIR` da API — o arquivo
enviado num lado é baixado no outro, e nada vai para o `uploads/` do
repositório. O PHP lê o config versionado dos testes
(`apps/api/test/apoio/config-teste.php`), que pega o banco dessa variável, e
detecta a URL pelo `Host`; os arquivos que ele pede ao CDN (Bootstrap, ícones, Quill) são
respondidos do `node_modules`, sem internet. O `e2e/preparar.ts` cria direto nesse banco as contas do e2e
(`e2e/apoio/contas.ts`: admin, os presets editor e leitor da Intranet, só
`documents.view`, layouts pela chave de Documentos, os perfis de Documentos
do ambiente de testes — Qualidade, Enfermagem, RH, funcionário, primeiro
acesso, operador e só `sectors.view` —, os do núcleo — a leitora que recebe
as notificações, o gestor que entra na Administração sem ser admin global e
uma conta sem notificação —, os da Busca Fonada da CCIH — os presets CCIH,
operador e visualizador e as contas de uma chave só (`ccih.view`,
`ccih.import`, `ccih.config`, `ccih.export`) —, os da parte 2 de Documentos
— o gestor dos indicadores, a analista só de leitura em todos os setores, o
restrito e a leitora da CCIH, o funcionário e a conta só com
`indicators.view` — e sem acesso), com a senha
do admin do banco local, e apaga o que uma execução anterior deixou (títulos
"E2E ..."). Para Documentos, o `e2e/apoio/documentos.ts` recria os setores
(Qualidade, Enfermagem, Manutenção, CCIH e o Geral da instalação), quem
participa de cada um, os cinco documentos de exemplo do roteiro (todos
fictícios) e três notificações do módulo; o `e2e/apoio/indicadores.ts`
recria três indicadores de exemplo ("E2E ...": um da Qualidade com 14
lançamentos e fórmula, um da CCIH fora da meta e um sem setor e sem dados) e
dois planos de ação (um atrasado). Os e2e `documentos-*.spec.ts` cobrem os
casos DOC-xx da parte 1 (`docs/porte-documentos.md`, §7.6 e §14) e os da
parte 2 (`documentos-indicadores.spec.ts`, que grava só nos indicadores que
cria, e `documentos-indicadores-telas.spec.ts`, que só lê os de exemplo;
`docs/porte-documentos-parte2.md`, §14) e os das revisões da parte 2
(`documentos-revisao1-parte2.spec.ts` a `documentos-revisao3-parte2.spec.ts`,
§17 a §19). Cada arquivo da parte 2 usa contas
que nenhum outro usa, para rodar ao lado de outro worker. Os três que olham
estado global (o contador do sino de contas divididas) ou medem tempo contra
o PHP vivo (`documentos-interoperacao`, `interoperacao-php` e
`nucleo-notificacoes`) estão em `SOZINHOS` no `playwright.config.ts`: com
`--workers=2`, rodam no projeto `chromium-sozinho`, depois das faixas
`chromium` e `manutencao`, um de cada vez. Os que desativam um módulo ou
contam o que é de todos (`documentos-listas`, `nucleo-auditoria`,
`documentos-permissoes`, `intranet-permissoes` e `documentos-correcoes2`)
estão na lista `EXCLUSIVOS` e rodam no projeto `exclusivos`, no fim (abaixo).
Os
`nucleo-*.spec.ts` cobrem o sino, os avisos de canto, a tela geral de
notificações e a auditoria (`docs/porte-nucleo.md`, §7.3 e §13): as
notificações nascem do `notificar()` da própria API, com o link no formato
antigo — as do canal de denúncias e as "gravadas pelo PHP" entram como o
PHP grava (o `INSERT` direto e o `Notifications::add` pelo harness) —, e são
apagadas no fim (`e2e/apoio/nucleo.ts`). Para a Manutenção
(parte a), o `e2e/apoio/manutencao.ts` zera as tabelas `man_*`, liga o módulo e
semeia setores, categorias, equipamentos com código, peças, OS, locais com QR e
uma notificação (todos fictícios); as contas são os presets do módulo (Gestor,
Técnico, Limpeza, Visualizador) e uma só com QR Codes e Notificações, e os
`manutencao-*.spec.ts` cobrem os casos MAN-04 a MAN-10 e MAN-22 a MAN-27, as
páginas públicas do QR no celular e as decisões DM3–DM6
(`docs/porte-manutencao.md`, §7.4 e §15). Para a parte (b), o mesmo arquivo
semeia (`semearParteB`) planos preventivos, calibrações, técnicos, checklists
de limpeza (um num setor desativado), uma execução no formato do PHP e rotas de
inspeção, e as specs `manutencao-paineis`, `manutencao-preventivas`,
`manutencao-estoque` e `manutencao-limpeza` cobrem MA201–MA272 com as mesmas
contas (`docs/porte-manutencao.md`, §18.14); os certificados e as fotos vão
para a mesma raiz privada temporária. As fotos das OS vão para a raiz
privada da API (`STORAGE_DIR`), o `storage/` ao lado do `uploads/` temporário. O
`planejamento.spec.ts` cobre o Planejamento (`docs/porte-planejamento.md`,
§15) com os presets Gestor, Colaborador e Leitor do módulo (contas
`e2e_pla_*`) e uma conta sem o módulo: plano e árvore 5W2H, papel com e
sem capa, impressão e PDF, quadro com arrastar pelo mouse e pelo teclado,
colunas com WIP, checklist e os cartões pendentes do painel (com a
privacidade do quadro), editor de diagramas (inserir, conectar, desfazer,
salvar, versões, exportar, imprimir), modelos, permissões e celular; os
`planejamento-revisao1.spec.ts` a `planejamento-revisao3.spec.ts` e o
`planejamento-fechamento.spec.ts` guardam as regressões das revisões e as
lacunas da conferência final (§17 a §20 do mesmo documento); o `e2e/apoio/planejamento.ts` apaga os planos, quadros, diagramas e
modelos "E2E ..." de uma execução anterior. Os
`administracao-*.spec.ts` cobrem a Conta e a Administração
(`docs/porte-administracao.md`, §14): recuperação de senha com o link lido da
fila, perfil, 2FA com o código calculado no teste, usuários, ficha, grupos,
módulos, configurações, atualizações, checkup, backup e as abas do E-mail,
contra o SMTP falso dos testes (`apps/api/test/apoio/smtpFalso.ts`) e o
`scripts/imap_falso.py` em 127.0.0.1 (numa porta livre que o sistema escolhe,
a porta 0). Para eles a API
do e2e recebe `MIGRACOES_DIR` (as migrações do repositório) e `BACKUP_ESTADO`
(um `estado.json` na pasta temporária do e2e), e o prefixo do Redis da API
fica em `E2E_REDIS_PREFIX` (definido pelo `playwright.config.ts` quando
vazio), para o teste do aviso de migrações apagar só a chave de cache dessa
API; as contas e os grupos criados pela tela (`e2e_tela_*`, "E2E ...") e as
configurações de e-mail são apagados pelo `e2e/apoio/administracao.ts`. O `aparencia.spec.ts`
cobre a Aparência, a marca e o portal inicial (`docs/porte-aparencia.md`,
§7.4 e §14): cores digitadas mudando a amostra, salvar mudando o topo sem
recarregar, tema escuro (sempre, seguindo o aparelho, alternador), menu
recolhível e só ícones, logotipo, favicon e fundo enviados e removidos, a
entrada lado a lado, saudação, mural colado e os três formatos do Início,
temas, exportar e importar, unidade, as recusas para quem não é admin
global, celular, teclado, a fonte empacotada e nenhum pedido para fora do
domínio. Ele e o `aparencia-visual.spec.ts` (a galeria no claro e no escuro
e a tela de Aparência, comparadas com as referências em
`e2e/aparencia-visual.spec.ts-snapshots/`) guardam a marca do banco antes e
a devolvem no fim (`e2e/apoio/aparencia.ts`; uma execução cortada é desfeita
pelo `preparar.ts` da próxima). Os specs que mudam o estado de todo o
portal (os dois da Aparência; `intranet-permissoes` e `documentos-permissoes`,
que desligam o módulo; `estados` e `documentos-correcoes2`, que desligam os
layouts; `documentos-fluxos`, que troca a fonte do layout padrão) ou que
contam o que é de todos (`documentos-correcoes`: a auditoria e os arquivos da
unidade; `documentos-listas`: as não lidas do sino; `nucleo-auditoria`: a
ação mais recente da auditoria) rodam no fim, um de cada vez, também com
`--workers=2` (projeto `exclusivos` do `playwright.config.ts`, com
`workers: 1`, o "teardown" de um projeto vazio do qual os outros dependem,
depois também do projeto `modulo-desligado`);
para rodar outro spec sem eles no fim, use `--no-deps`. Spec novo que muda
algo de todos ou conta o que é de todos entra na lista `EXCLUSIVOS` do
`playwright.config.ts`. Dentro de um spec que não está na lista, um teste
só que muda o que os outros veem (o cron do PHP que notifica todos os
gestores, a migração pendente que põe o aviso em toda tela do admin, a
unidade padrão) leva a tag `EXCLUSIVO_TAG` (`e2e/apoio/exclusivo.ts`) e roda
no projeto `exclusivos-marcados`, também um de cada vez, depois das faixas e
antes do `exclusivos`. Mudou o CSS de propósito? Confira as imagens e grave as novas referências com
`pnpm --filter @unificar/web exec playwright test aparencia-visual --update-snapshots`.
Os `enfermagem-*.spec.ts` cobrem a Busca Fonada da CCIH (`docs/porte-enfermagem.md`,
§7.4 e §14): o `e2e/apoio/enfermagem.ts` recria cirurgias fictícias (prefixo
"ENF5E2E ", celulares com DDD 00) com datas relativas a hoje, uma por
situação do painel, as de cada fluxo que grava, uma por caso do roteiro
que grava e um lote para a paginação; cada teste leva no nome o código
ENF-xx do roteiro dos testadores (`enfermagem-fluxos`, `-roteiro` e
`-permissoes`) ou o achado da revisão que ele prova (`-revisao1`,
`-revisao2`); o `-fechamento` abre no navegador cada endereço antigo do
módulo, pelo sino. O `chat.spec.ts`
cobre a Comunicação (`docs/porte-chat.md`, §13) com duas ou três pessoas
conversando ao mesmo tempo, cada uma no seu contexto (as contas `chat*` de
`e2e/apoio/contas.ts`: dois membros, a moderadora, o leitor e a consulta da
configuração); o `e2e/apoio/chat.ts` apaga antes e depois os canais
"e2e-", as conversas diretas e mensagens dessas contas, as categorias
"E2E ", os emojis "e2e_" e a janela de exclusão; o `chat-revisao1.spec.ts` e o
`chat-revisao2.spec.ts` (os achados das revisões) usam as mesmas contas e rodam
na faixa `chromium`, um de cada vez, nunca ao lado do `chat.spec.ts`. As imagens dos layouts vão para uma pasta temporária
(`$TMPDIR/unificar-e2e-<porta>/uploads`, o `UPLOADS_DIR` da API); rodando
como root (contêiner), o e2e liga `PDF_SEM_SANDBOX=1` só para o PDF do
servidor — a API recusa essa opção em produção. Para ver um teste com o
navegador aberto:

```bash
pnpm build && pnpm --filter @unificar/web exec playwright test layouts --headed --no-deps
```

O `playwright.config.ts` divide o e2e em faixas de um worker cada: a
`chromium`, com as specs de antes da Manutenção, que dividem contas e estado
global (módulo desligado e religado, nenhum layout ativo, a contagem do sino,
a auditoria de quem acabou de agir) e rodam uma de cada vez, como sempre
rodaram; a `manutencao`, com as `manutencao-*.spec.ts` (contas, dados e
notificações só do módulo); e a `rh`, com as `rh-*.spec.ts` (contas e
funcionários fictícios só do RH, `e2e/apoio/rh.ts`). Com `--workers=2` duas
faixas correm juntas; sem a opção, tudo vai em fila. Só os da Manutenção (84
casos: os 45 da parte (a), com os das revisões em `manutencao-revisao2.spec.ts`
e `manutencao-revisao3.spec.ts`; os 14 da parte (b), os 18 das revisões dela,
em `manutencao-revisao-b1.spec.ts`, `-b2` e `-b3`, e os 7 dos avisos de lista
cortada da conferência final, em `manutencao-listas-cortadas.spec.ts`), ou só
os do RH (parte a, `docs/porte-rh.md` §15 — o caso do reenvio a todos é
`@exclusivo` e roda na faixa `exclusivos-marcados`; parte b, §30:
`rh-parte-b.spec.ts`, com a conta `rhEscalas` do caso RH-45; parte d,
`docs/porte-rh-parte-d.md` §15: `rh-parte-d.spec.ts`, com as contas
`rhFuncionaria` e `rhSemVinculo`, o `rh-parte-d-sw.spec.ts`, a Minha Área com
o service worker no controle, §16, e o contraste em
`aparencia-rh-parte-d.spec.ts`, na faixa `exclusivos`, com a conta
`rhPainelComissao` para o alerta de denúncias do Dashboard):

```bash
pnpm build && pnpm --filter @unificar/web exec playwright test --project=manutencao
pnpm build && pnpm --filter @unificar/web exec playwright test --project=rh
```

A parte (c) do RH (`docs/porte-rh-parte-c.md`, §15) está na mesma faixa `rh`,
em quatro arquivos das telas: `rh-parte-c-canal.spec.ts` (o canal de
denúncias: abertura com anexo, recibo que não fica em lugar nenhum,
acompanhamento sem login, comissão), `rh-parte-c-comunicados.spec.ts`
(comunicados e pesquisas), `rh-parte-c-recrutamento.spec.ts` (vaga,
candidatura pública com currículo, kanban, banco de talentos e CSV) e
`rh-parte-c-onboarding.spec.ts` (onboarding, aniversariantes, cartaz, aba da
Administração e o menu por perfil); mais o `rh-parte-c-canal-sw.spec.ts` (as
telas do canal com o service worker no controle: nada do canal entra no
cache, §16) e os das revisões, `rh-parte-c-revisao1.spec.ts` e
`rh-parte-c-revisao2.spec.ts` (§18 e §19). Os dois de contraste e tema
escuro (`aparencia-rh-parte-c.spec.ts` e
`aparencia-rh-parte-c-revisao2.spec.ts`) mudam a Aparência de todo o portal
e rodam no projeto `exclusivos`, no fim. O `e2e/apoio/rhParteC.ts` (chamado
do `e2e/preparar.ts`) cria as contas, os departamentos e os funcionários
fictícios desses arquivos e apaga o que uma execução anterior deixou
(títulos "E2E c ...", e-mails `e2e.c.*@example.com`, o canal inteiro e o
layout do cartaz). Só os da faixa `rh`:

```bash
pnpm build && pnpm --filter @unificar/web exec playwright test --project=rh e2e/rh-parte-c-
```

O Meu espaço e o Assistente (`docs/porte-meu-espaco.md`, §14) estão na faixa
`chromium`, em três arquivos e nos das revisões (`meu-revisao1.spec.ts`,
`meu-revisao2.spec.ts` e `meu-revisao3.spec.ts`, §16 a §18; os casos de
contraste, que trocam o tema do portal, levam a marca `EXCLUSIVO_TAG` e rodam
no fim, no projeto `exclusivos-marcados`): `meu-espaco.spec.ts` (o módulo no
topo com o
primeiro nome, o Hoje, a agenda nas três vistas com o "+" do dia e o plantão
que passa da meia-noite, as notas com texto colado, as tarefas criadas com
Enter, as permissões por negação e o celular com o service worker),
`meu-pedidos.spec.ts` (solicitação e formulário entre duas pessoas, cada uma
no seu navegador, e a contraparte inativa) e `meu-assistente.spec.ts` (a
Administração › Assistente (IA), o menu que segue a configuração, a prévia
com as marcas e a confirmação, e a caixa de e-mail). Nada sai da máquina: a
chamada à API de IA e a leitura da caixa de e-mail são respondidas no
navegador (`page.route`), e o servidor de verdade só recusa o endereço
interno da caixa — os servidores falsos de IA e de IMAP/SMTP ficam nos testes
de integração (`meu-assistente.test.ts`, `meu-email.test.ts`). As contas
`e2e_meu_*` e as negações do Meu espaço (o módulo é de todos; tirar uma página
é negar a chave, campo `negacoes` de `e2e/apoio/contas.ts`) são criadas pelo
`e2e/preparar.ts`; o `e2e/apoio/meu.ts` apaga o que é dessas contas e volta o
Assistente e a caixa de e-mail à configuração de fábrica. Só eles:

```bash
pnpm build && pnpm --filter @unificar/web exec playwright test --project=chromium e2e/meu-
```

**A API com o usuário do banco de produção.** Por padrão a API do e2e usa o
`DB_USER` (root, no contêiner). Com `E2E_API_DB_USER` (e
`E2E_API_DB_PASSWORD`), só a API passa a usar essa conta, lendo as contas
pela visão `unificar_webapp_contas` (`DB_CONTAS_PELA_VISAO=1`, como no VPS)
e gravando as chaves de `settings` do Node pela `unificar_webapp_configuracoes`
(`DB_CONFIGURACOES_PELA_VISAO=1`);
o `e2e/preparar.ts` e os apoios continuam com o `DB_USER` para semear. Crie a
conta com os GRANT de `deploy/vps/mariadb/webapp-privilegios.txt` (o SQL sai
de `webapp_sql_privilegios`, em `deploy/vps/lib/webapp.sh`) e o e2e inteiro
mostra se falta privilégio a alguma tela — foi assim que a lista de
Documentos foi levantada e conferida (`docs/porte-documentos.md`, §16.1):

```bash
E2E_API_DB_USER=unificar_webapp_e2e E2E_API_DB_PASSWORD=... pnpm e2e
```

**Testes que desligam um módulo no banco.** O teste que desliga um módulo
inteiro (`modules.active = 0`) derruba, enquanto roda, qualquer teste do mesmo
módulo no outro worker. Ele leva a marca `@modulo-desligado` em `tag`
(`test('…', { tag: '@modulo-desligado' }, …)`) e roda no projeto
`modulo-desligado` do `playwright.config.ts`, que começa depois dos projetos
`base`, `chromium` e `manutencao` (se um deles falhar, ele fica sem rodar) e
antes de `exclusivos-marcados` e `exclusivos`; num spec da lista
`EXCLUSIVOS` (como `intranet-permissoes` e `documentos-permissoes`), o teste
roda com o spec, no projeto `exclusivos`. Quando der, prefira simular o
módulo desligado só na aba, como o ENF-31 da Enfermagem.

### Medição do PDF do servidor

Com a API de pé (de preferência o build de produção), o script cria
documentos de 1, 10 e 50 páginas, mede o tempo (p50/p95), a memória da API e
do Chromium (`/proc`, Linux) e o comportamento com pedidos simultâneos, e
apaga os documentos no fim (resultados em `docs/piloto-intranet.md`, §12):

```bash
MEDIR_SENHA=... node apps/api/scripts/medir-pdf.mjs --url http://localhost:3000/app \
  --login admin --pid <pid do node da API> [--repeticoes 20] [--simultaneos 10]
```

### Medição dos serviços do núcleo

A fila de e-mail (300 mensagens pelo comando `fila-email`, com o SMTP de
teste local), a limpeza com tabelas grandes e o feed do sino com 10 000
notificações, contra o PHP nos mesmos dados (resultados em
`docs/porte-nucleo.md`, §15.5). Usa o `dist/tarefas.js` do build e cópias do
banco de testes, que apaga no fim; fica pulado no `pnpm test`:

```bash
pnpm --filter @unificar/api build
cd apps/api && MEDIR_NUCLEO=1 MEDIR_NUCLEO_SAIDA=/caminho/medicoes.jsonl DB_NAME=<banco de testes> \
  npx vitest run test/integracao/nucleo-medicoes.test.ts
```

### Medição da Enfermagem

Painel, lista (padrão, todas as datas, com filtro calculado, busca), ficha,
relatório, 10 painéis e 10 relatórios ao mesmo tempo (sem as vagas de XE20,
com 4 e com 2) e a importação de 10 000 linhas, com 25 000 cirurgias e
100 000 tentativas fictícias, contra o PHP vivo com os limites da produção
(resultados em `docs/porte-enfermagem.md`, §15.6). Tudo numa cópia do banco
de testes, apagada no fim; fica pulado no `pnpm test`.
`MEDIR_ENF_CIRURGIAS` e `MEDIR_ENF_TENTATIVAS` mudam o volume (com 30 000 a
lista do PHP estoura o `memory_limit`, PDE15):

```bash
cd apps/api && MEDIR_ENFERMAGEM=1 MEDIR_ENFERMAGEM_SAIDA=/caminho/medicoes.jsonl \
  DB_NAME=<banco de testes> UNIFICAR_DB_NAME=<banco de testes> [ENF_PHP_PORTA=<porta>] \
  npx vitest run test/integracao/enfermagem-medicoes.test.ts
```

### Roteiro dos testadores contra o ambiente de testes

Os casos de `docs/roteiro-enfermagem.md` (ENF-01 a ENF-32, reescritos para o
app) rodam no navegador contra um app já no ar com o banco semeado pelo
`scripts/ambiente-testes.php`, só por HTTP, com as contas de teste do
ambiente (`docs/porte-enfermagem.md`, §15.3). Semeie o banco no mesmo dia da
execução (as datas dos pacientes fictícios são relativas a hoje):

```bash
php ../scripts/ambiente-testes.php <banco> --recriar
# suba a API (build de produção) com DB_NAME=<banco>, na porta que quiser
cd apps/web && AMBIENTE_URL=http://localhost:<porta> \
  npx playwright test -c playwright.ambiente.config.ts
```

`AMBIENTE_SENHA` troca a senha das contas de teste, se a do ambiente não for a
do guia. Os casos gravam no banco (tentativas, questionários, uma importação):
semeie de novo antes de repetir.

### Medição do chat

O polling do chat (2 s com a aba visível, 8 s em segundo plano, pulso de
30 s, "digitando" e envios) contra o build da API como processo único, numa
cópia do banco de testes apagada no fim; fica pulado no `pnpm test`
(resultados em `docs/porte-chat.md`, §12; `MEDIR_CHAT_GERAL=200000` acrescenta
um canal geral grande já lido por todos, §16.4, e `MEDIR_CHAT_PARADA=100000`
uma conversa grande e parada, §17.4):

```bash
pnpm --filter @unificar/api build
cd apps/api && MEDIR_CHAT=1 MEDIR_CHAT_PESSOAS=300 DB_NAME=<banco de testes> \
  npx vitest run test/integracao/chat-medicoes.test.ts
```

Com volume de hospital (100 000 mensagens fictícias, 300 canais com não
lidas; lista, abrir o canal, polling, anteriores, thread, busca, pulso, envio
e a rotina de retenção sobre 120 000 mensagens vencidas), também pulado no
`pnpm test` e apagado no fim (resultados em `docs/porte-chat.md`, §15.6;
`MEDIR_CHAT_VOLUME_DETALHE=1` mostra as consultas mais demoradas):

```bash
pnpm --filter @unificar/api build
cd apps/api && MEDIR_CHAT_VOLUME=1 [MEDIR_CHAT_VOLUME_SAIDA=/caminho/medicoes.jsonl] \
  DB_NAME=<banco de testes> npx vitest run test/integracao/chat-medicoes-volume.test.ts
```

O roteiro dos testadores do chat (`docs/roteiro-chat.md`) roda contra um
ambiente de testes com `AMBIENTE_URL=<endereço> npx playwright test -c
playwright.ambiente.config.ts e2e-ambiente/chat.roteiro.ts` em `apps/web`
(como está em `docs/porte-chat.md`, §15.3).

### Medição de Documentos

Só em banco de teste (o do ambiente de testes, por exemplo): o script mede o
envio de 50 MiB (tempo e memória da API), 5 envios simultâneos, a lista dos
controlados com N documentos (tempo e SELECTs por pedido, no app novo e, com
`--php`, na mesma tela do PHP), o CSV sozinho e simultâneo e, com
`--etapas csv-carga`, 60 exportações ao mesmo tempo contra os tetos do CSV.
Resultados em `docs/porte-documentos.md`, §15.5.

O que ele cria e apaga (v3-trava_deploy-01/02, §21 da especificação):

- cada execução sorteia uma **marca** (8 letras hexadecimais), e tudo o que
  ela cria leva no título "Medição-porte &lt;marca&gt; ..."; contas
  **administradoras** "medicao.N" (e-mail `medicao.N@teste.invalid`) com uma
  senha sorteada na hora, que só existe na memória do script;
- no fim — também com **Ctrl+C**, SIGTERM ou SIGHUP, ou depois de um erro —
  apaga **só o que esta execução criou**: os documentos pelos ids guardados e
  pela marca dela (com `--uploads`, os arquivos deles) e as contas pelos ids.
  Sem nada criado, nada é apagado; documentos de outras pessoas com
  "Medição-porte" no título ficam. Só um `kill -9` pula a limpeza;
- a marca sai no começo de cada medição ("Marca desta execução: &lt;marca&gt;");
  guarde-a: é ela que limpa as sobras de um `kill -9`;
- se já há contas "medicao.N" no banco (sobra de um `kill -9` ou de uma versão
  anterior do script), ele para **antes de medir** (código 4).
  `--remover-sobras` sozinho **só lista** as marcas encontradas (com quantos
  documentos cada uma tem) e as contas, sem apagar nada;
  `--remover-sobras=<marca>` apaga os documentos **dessa** marca (com
  `--uploads`, os arquivos) e as contas do script (só as de e-mail
  `medicao.N@teste.invalid`). As outras marcas ficam: um documento de outra
  pessoa cujo título imite o formato ("Medição-porte deadbeef ...") nunca é
  apagado sem a marca dita (§21.6 da especificação).

Antes de medir, ele envia pela API do `--url` um documento de conferência e
confere que ele aparece no banco de `DB_NAME`: se não aparece, a API está
ligada a outro banco — o script o remove pela API e para (código 5), sem
medir (v3-trava_deploy-03). O banco é aberto como a API o abre: `DB_SOCKET`,
quando definido, vence `DB_HOST`/`DB_PORT`. Os pedidos vão **sem** cabeçalho
`Origin` (a API aceita pedido que não vem de navegador); `--origem` manda um,
se for preciso — tem de ser a `APP_URL` da API (v3-trava_deploy-04).

Trava contra a produção (`apps/api/scripts/medir-documentos-trava.mjs`, teste
em `test/unidade/medir-documentos-trava.test.ts`; o script de verdade contra a
API em `test/integracao/medir-documentos.test.ts`):

- **sem `--aplicar`** o script só mostra o que faria (contas, documentos,
  etapas e se o banco seria aceito) e sai — não abre o banco nem a API, não
  grava nada e não precisa de `MEDIR_SENHA` nem de `--pid`;
- **com `--aplicar`** ele recusa (código 3, nada gravado) um `DB_NAME` que não
  pareça de teste — um **segmento** do nome (separado por `_`) tem de ser
  `teste`, `testes`, `ensaio`, `doc1`, `medicao`, `e2e` ou `test`, e nenhum
  pode lembrar cópia de dados reais (`restauro`, `prod`, `producao`, `real`):
  o `unificar_restauro_ensaio` do `restaurar-ensaio.sh` é recusado
  (v3-trava_deploy-05);
- para medir num banco com outro nome (uma cópia de homologação, por
  exemplo), repita o nome em **`--confirmar-banco <nome>`**. Nunca no banco da
  produção em uso: as contas administradoras existem durante a medição.

```bash
# o plano, sem gravar
DB_NAME=unificar_testes node apps/api/scripts/medir-documentos.mjs --etapas lista,csv
# a medição
MEDIR_SENHA=... DB_SOCKET=/run/mysqld/mysqld.sock DB_NAME=unificar_testes \
  node apps/api/scripts/medir-documentos.mjs --aplicar \
  --url http://127.0.0.1:3000/app --login teste.qualidade --pid <pid do node da API> \
  [--php http://127.0.0.1:8080] [--uploads <UPLOADS_DIR da API>] [--documentos 5000] \
  [--etapas envio,simultaneos,lista,csv,csv-carga] [--origem <APP_URL da API>]
# sobras de uma medição cortada com kill -9: primeiro listar (não apaga nada)...
DB_NAME=unificar_testes node apps/api/scripts/medir-documentos.mjs --aplicar --remover-sobras
# ...depois apagar a marca que a execução cortada mostrou no começo
DB_NAME=unificar_testes node apps/api/scripts/medir-documentos.mjs --aplicar \
  --remover-sobras=<marca> [--uploads <UPLOADS_DIR da API>]
```

**No VPS** (v3-trava_deploy-04): a API da unit (`127.0.0.1:3000`) é a da
produção, ligada ao banco da produção — o script para no código 5 se o
`DB_NAME` for outro. Para medir com o teto de memória da unit, suba uma
**segunda instância** da API, na mesma caixa (`MemoryMax`), com uma cópia do
`webapp.env` ligada ao banco de teste, numa porta só do loopback e com uma
pasta de uploads de teste, e aponte o `--url` para ela. O usuário do banco do
`webapp.env` precisa dos mesmos privilégios no banco de teste (os `GRANT` do
`deploy/vps`). Caminhos do `provisionar.sh` padrão (confira os do seu
`publicar.conf`):

```bash
sudo cp -p /etc/unificar/webapp.env /etc/unificar/webapp-medicao.env
# na cópia: PORT=3199, DB_NAME=unificar_testes, UPLOADS_DIR=<pasta de teste>
sudo systemd-run --unit=unificar-medicao --uid=unificar-webapp \
  --property=MemoryMax=1536M --property=EnvironmentFile=/etc/unificar/webapp-medicao.env \
  --working-directory=/srv/unificar/webapp/atual/api \
  /opt/unificar/node/atual/bin/node --max-old-space-size=512 dist/index.js
# medir com --url http://127.0.0.1:3199/app --pid "$(systemctl show -p MainPID --value unificar-medicao)"
#   e --origem com a APP_URL da cópia, se a API recusar o pedido sem Origin
sudo systemctl stop unificar-medicao && sudo rm /etc/unificar/webapp-medicao.env
```

### Medição da Manutenção

Listas, histórico, etiquetas, exportação, busca, o lote de códigos e a rotina
com 25 000 equipamentos e 60 000 OS fictícios, no app (inject) e no PHP vivo
com os limites da produção (resultados em `docs/porte-manutencao.md`,
§16.6); da parte (b), o Painel, os Indicadores, o Mapa de calor, o ANVISA,
o calendário, as listas, os CSV e a rotina inteira com 5 000 equipamentos,
100 000 OS, 3 000 planos e 20 000 calibrações (§18.16.6). Numa cópia do
banco de testes, apagada no fim; fica pulado no `pnpm test`. A rotina usa o
`dist/tarefas.js` quando há build:

```bash
cd apps/api && MEDIR_MANUTENCAO=1 MEDIR_MANUTENCAO_SAIDA=/caminho/medicoes.jsonl DB_NAME=<banco de testes> \
  [MAN_PHP_PORTA=<porta>] npx vitest run test/integracao/manutencao-medicoes.test.ts \
  test/integracao/manutencao-medicoes-b.test.ts
```

### Medição de Documentos (parte 2)

Só em banco de teste e fora do `pnpm test`: o arquivo cria uma cópia do
banco com o volume de um hospital grande e fictício (2 000 indicadores, uma
série de 60 000 lançamentos, 3 000 ações e 3 000 documentos), mede pela API
de verdade a lista, o Dashboard, a visualização, a série, as exportações, a
importação de 5 000 linhas e a rotina de vencimento (no Node e no
`cron.php`, numa segunda cópia) e apaga as cópias no fim. Só números na
saída; resultados em `docs/porte-documentos-parte2.md`, §16.5.

```bash
cd apps/api && MEDIR_DOC2=1 MEDIR_DOC2_SAIDA=/caminho/medicoes.jsonl \
  DB_NAME=<banco de testes> UNIFICAR_DB_NAME=<banco de testes> \
  npx vitest run test/integracao/documentos2-medicoes.test.ts
```

### Roteiro dos testadores no ambiente de testes

Os casos de `docs/roteiro-<módulo>.md` (o roteiro de `docs/roteiro-de-testes/`
reescrito para o app, com os mesmos códigos) rodam passo a passo contra um app
**já no ar** no banco do ambiente de testes recém-zerado
(`php scripts/ambiente-testes.php <banco> --recriar`), só por HTTP, com a
configuração própria `playwright.ambiente.config.ts` (fora do `pnpm e2e`):

```bash
cd apps/web && AMBIENTE_URL=http://localhost:3100 \
  [AMBIENTE_COMANDO_ROTINA="<comando que dispara a manutencao-rotina>"] \
  npx playwright test -c playwright.ambiente.config.ts
```

A Manutenção (`e2e-ambiente/manutencao.roteiro.ts`, `docs/roteiro-manutencao.md`)
faz login várias vezes por minuto: num app local, suba a API com
`RATE_LIMIT_LOGIN_PER_MIN` acima de 20. O MAN-30 (a rotina disparada à mão)
só roda com `AMBIENTE_COMANDO_ROTINA`.

Para Documentos (`e2e-ambiente/documentos.roteiro.ts`,
`docs/roteiro-documentos.md`), o DOC-39 e o DOC-40 pedem a rotina de
vencimento disparada antes, com o executor no Node
(`node apps/api/dist/tarefas.js documentos-vencimentos`):

```bash
cd apps/web && AMBIENTE_URL=http://localhost:3100 AMBIENTE_VENCIMENTOS_RODOU=1 \
  npx playwright test -c playwright.ambiente.config.ts e2e-ambiente/documentos.roteiro.ts
```

### RH (parte a): roteiro, rotina e medição

O roteiro (`e2e-ambiente/rh.roteiro.ts`, `docs/roteiro-rh.md`) roda como os
outros, contra um app no banco do ambiente de testes recém-zerado; o RH-53 (a
rotina disparada à mão) só com `AMBIENTE_COMANDO_ROTINA` (o comando que dispara
a `rh-rotina` com o executor do Node). O diferencial da rotina no banco semeado
(`test/diferencial/rh-rotina-semeado.test.ts`) entra no `pnpm test`. A medição
(10 000 funcionários, reenvio de 800 contas, rotina; resultados em
`docs/porte-rh.md`, §17.6) fica pulada no `pnpm test`:

```bash
cd apps/api && MEDIR_RH=1 MEDIR_RH_SAIDA=/caminho/medicoes.jsonl DB_NAME=<banco de testes> \
  [RH_PHP_PORTA=<porta>] npx vitest run test/integracao/rh-medicoes.test.ts
```

O reenvio da senha padrão para mais contas do que a tela aceita de uma vez
(acima de 800, DR20 em `docs/porte-rh.md`) é um comando, o porte do
`scripts/senhas-reenviar.php`. Sem opção ele só mostra a prévia (ids e
contagens, nada é gravado); `--aplicar` redefine numa transação, audita e
derruba as sessões; sem `--todos` só entram as contas com senha no formato
antigo ou sem senha, com ele todas as dos funcionários ativos. Em
desenvolvimento roda o TypeScript; no servidor, o build
(`dist/rh-senhas-reenviar.js`, deploy/vps/README.md):

```bash
node apps/api/scripts/rh-senhas-reenviar.mjs [--todos]            # prévia
node apps/api/scripts/rh-senhas-reenviar.mjs [--todos] --aplicar  # grava
```

### RH (parte c): roteiro, rotina e medição

O roteiro (`e2e-ambiente/rh-parte-c.roteiro.ts`, `docs/roteiro-rh-parte-c.md`:
RH-35, RH-36, RH-41, RH-44, RH-47, RH-48 e RH-60 a RH-63) roda como os
outros, contra um app no banco do ambiente de testes recém-zerado, só por
HTTP; o RH-63 (a rotina disparada à mão) só com `AMBIENTE_COMANDO_ROTINA`, e
o aviso da comissão no sino só com `AMBIENTE_ROTINA_HORA_SEGUINTE=1` (o
comando roda depois da virada da hora da denúncia do RH-44, porque o canal
só avisa pela hora cheia encerrada). O diferencial da rotina (passos `canal`
e `aniversarios`) no banco semeado (`test/diferencial/rh-parte-c-rotina-semeado.test.ts`)
e os de fluxo contra o PHP vivo (`rh-fluxos-parte-c`, `rh-parte-c-funcoes`,
`rh-parte-c-aniversarios`, `rh-parte-c-revisao2`) entram no `pnpm test`. A
medição (listas, CSV, resultados das pesquisas, despacho dos e-mails,
rotina; resultados em `docs/porte-rh-parte-c.md`, §17.8) fica pulada no
`pnpm test`:

```bash
cd apps/api && MEDIR_RH_PARTE_C=1 MEDIR_RH_PARTE_C_SAIDA=/caminho/medicoes.jsonl \
  DB_NAME=<banco de testes> npx vitest run test/integracao/rh-parte-c-medicoes.test.ts
```

### Planejamento: roteiro, diferenciais e medição

Os casos de `docs/roteiro-planejamento.md` (PLAN-01 a PLAN-18, reescritos
para o app) estão em `apps/web/e2e-ambiente/planejamento.roteiro.ts` e rodam
pelo `playwright.ambiente.config.ts` contra um app já no ar com o banco
semeado pelo `scripts/ambiente-testes.php`, só por HTTP, com as contas de
teste do ambiente (`docs/porte-planejamento.md`, §16.3). Os casos gravam (um
plano, um quadro, um diagrama, um modelo): semeie de novo antes de repetir.

```bash
php ../scripts/ambiente-testes.php <banco> --recriar
# suba a API (build de produção) com DB_NAME=<banco>, na porta que quiser
cd apps/web && AMBIENTE_URL=http://localhost:<porta> \
  npx playwright test -c playwright.ambiente.config.ts planejamento
```

Os diferenciais da etapa Integrar rodam no `pnpm test`: as listas e os
filtros contra a tela do PHP (`planejamento-listas`), o recálculo em lote no
banco semeado (`planejamento-recalculo-semeado`) e os endereços antigos
tirados do próprio código do PHP (`planejamento-enderecos`). A medição com
volume (3 000 planos, um plano de 2 000 itens, um quadro de 1 000 cartões,
um diagrama de 2 000 nós) contra o PHP vivo, numa cópia do banco de testes
apagada no fim, fica pulada no `pnpm test` (resultados em
`docs/porte-planejamento.md`, §16.6):

```bash
cd apps/api && MEDIR_PLANEJAMENTO=1 MEDIR_PLANEJAMENTO_SAIDA=/caminho/medicoes.jsonl \
  NODE_OPTIONS=--expose-gc DB_NAME=<banco de testes> UNIFICAR_DB_NAME=<banco de testes> \
  npx vitest run test/integracao/planejamento-medicoes.test.ts
```

### RH (parte d): roteiro e medição

O roteiro da parte (d) (`e2e-ambiente/rh-parte-d.roteiro.ts`,
`docs/roteiro-rh-parte-d.md`: RH-01, RH-02, RH-25, RH-30, RH-37 a RH-40,
RH-42, RH-43, RH-49, RH-50 e RH-70 a RH-73) roda como os outros, contra um
app no banco do ambiente de testes recém-zerado, só por HTTP, antes dos casos
de vacinas da parte (b) (o RH-43 lê a sorologia que o RH-16 registra). A
parte (d) não tem rotina. A medição (Minha Área, solicitações, brindes,
painel frio e quente, busca, resgate e painéis frios ao mesmo tempo, com
10 000 funcionários; resultados em `docs/porte-rh-parte-d.md`, §17.6) fica
pulada no `pnpm test`. O roteiro também fica fora do `pnpm e2e`: depois de
mexer nas telas desta parte, rode-o de novo (a conferência final o achou
quebrado desde a revisão 1; `porte-rh-parte-d.md`, §20):

```bash
cd apps/web && AMBIENTE_URL=http://localhost:<porta> \
  npx playwright test -c playwright.ambiente.config.ts rh-parte-d
cd apps/api && MEDIR_RH=1 MEDIR_RH_SAIDA=/caminho/medicoes.jsonl DB_NAME=<banco de testes> \
  [RH_PHP_PORTA=<porta>] [MEDIR_RH_PAINEIS_JUNTOS=40] \
  npx vitest run test/integracao/rh-medicoes-parte-d.test.ts
```

### Medição da Aparência

Só com `MEDIR_APARENCIA=1` (fora do `pnpm test`), numa cópia do banco de
testes apagada no fim, com a marca inteira preenchida (CSS de 16 KB, mural
de 4 000 caracteres), 50 unidades com identidade própria e 5 000 temas
salvos: o que toda página pede (`/me`, as folhas da marca, o CSS livre, o
manifesto), a tela de Aparência, as gravações (salvar, aplicar tema,
importar, PNG e SVG de 2 MB) e as cargas simultâneas, comparando com o PHP
vivo no mesmo banco. Resultados em `docs/porte-aparencia.md`, §15.6.

```bash
cd apps/api && MEDIR_APARENCIA=1 MEDIR_APARENCIA_SAIDA=/caminho/medicoes.jsonl \
  DB_NAME=<banco de testes> UNIFICAR_DB_NAME=<banco de testes> [APA_PHP_PORTA=<porta>] \
  npx vitest run test/integracao/aparencia-medicoes.test.ts
```

### Roteiro da Aparência contra o ambiente de testes

Os casos de `docs/roteiro-aparencia.md` (ADM-16, ADM-17, a parte da marca
de ACESSO-01, 02 e 24, e APA-01 a APA-09) rodam no navegador contra um app
já no ar com o banco semeado pelo `scripts/ambiente-testes.php`, só por
HTTP, com as contas de teste do ambiente (`docs/porte-aparencia.md`,
§15.3). Os casos mudam a marca de todos e desfazem o que mudaram; semeie de
novo antes de repetir se uma execução for cortada no meio.

```bash
php ../scripts/ambiente-testes.php <banco> --recriar
# suba a API (build de produção) com DB_NAME=<banco>; os logotipos e o fundo
# enviados saem de <LEGACY_URL ou UPLOADS_URL>/uploads, como no VPS
cd apps/web && AMBIENTE_URL=http://localhost:<porta> \
  npx playwright test -c playwright.ambiente.config.ts aparencia
```

Cada caso confere que nenhum pedido sai do domínio do app. No VPS de testes
os arquivos enviados saem do mesmo domínio (`/uploads`, pelo Nginx); numa
rodada local em que um `php -S` serve `uploads/` em outra porta, diga qual é
com `AMBIENTE_UPLOADS_URL=<LEGACY_URL>`.

### Medição da Administração

A lista de usuários, a ficha de permissões, os grupos, as configurações, a
fila de e-mail, as atualizações e o checkup com 5 000 contas fictícias, 60
grupos, 100 000 linhas de auditoria e 20 000 e-mails na fila, no app novo e
no PHP vivo (resultados em `docs/porte-administracao.md`, §16.5). Numa cópia
do banco de testes, que apaga no fim; fica pulado no `pnpm test`:

```bash
cd apps/api && MEDIR_ADMINISTRACAO=1 MEDIR_ADMINISTRACAO_SAIDA=/caminho/medicoes.jsonl \
  DB_NAME=<banco de testes> UNIFICAR_DB_NAME=<banco de testes> [ADM_PHP_PORTA=<porta>] \
  npx vitest run test/integracao/administracao-medicoes.test.ts
```

### Roteiro de Conta e Administração contra o ambiente de testes

Os casos de `docs/roteiro-administracao.md` (ACESSO e ADM com os códigos do
roteiro do portal) rodam no navegador contra um app já no ar com o banco
semeado pelo `scripts/ambiente-testes.php`, só por HTTP, com as contas de
teste do ambiente (`docs/porte-administracao.md`, §16.3). Os casos trocam
senhas, criam uma conta e travam outras: semeie de novo antes de repetir.

```bash
php ../scripts/ambiente-testes.php <banco> --recriar
mysql <banco> < ../deploy/vps/mariadb/webapp-visoes.sql   # como na produção
# suba a API (build de produção) com DB_NAME=<banco>, DB_CONTAS_PELA_VISAO=1
# e DB_CONFIGURACOES_PELA_VISAO=1
cd apps/web && AMBIENTE_URL=http://localhost:<porta> \
  AMBIENTE_COMANDO_CONTAS="sudo unificar-contas" \
  npx playwright test -c playwright.ambiente.config.ts administracao
```

O ADM-12 usa o comando das contas de administrador (`AMBIENTE_COMANDO_CONTAS`;
numa rodada local, `node apps/api/dist/contas.js` com `DB_NAME`,
`CONTAS_DB_USER` e o `REDIS_PREFIX` da API no ambiente); sem ele, o caso
confere só a tela. ACESSO-29 a 31 pedem o Moodle de testes ligado no app
(`AMBIENTE_MOODLE=1`, guia do ambiente §6) e o ACESSO-28, desligado: são duas
rodadas. As esperas de 15 minutos das travas não são feitas.

### Meu espaço e Assistente: roteiro, rotina e medição

O roteiro (`e2e-ambiente/meu.roteiro.ts`, `docs/roteiro-meu-espaco.md`:
MEU-01 a MEU-19 com os códigos do roteiro do portal e os casos novos MEU-20
a MEU-22) roda como os outros, contra um app no banco do ambiente de testes
recém-zerado, só por HTTP, na ordem do roteiro (os casos mudam os dados:
semeie de novo antes de repetir). O MEU-20 (o lembrete no sino) usa
`AMBIENTE_COMANDO_LEMBRETES`, o comando que dispara a tarefa `meu-lembretes`
com o executor do Node (numa rodada local, `node apps/api/dist/tarefas.js
meu-lembretes` com `cron.executor=node` no banco); sem ele, o caso espera o
próprio agendador por até 6 minutos. O MEU-21 liga o Assistente com chave e
modelos fictícios e para na prévia (nada é enviado).

```bash
php ../scripts/ambiente-testes.php <banco> --recriar
# suba a API (build de produção) com DB_NAME=<banco>
cd apps/web && AMBIENTE_URL=http://localhost:<porta> \
  AMBIENTE_COMANDO_LEMBRETES="<comando da tarefa meu-lembretes>" \
  npx playwright test -c playwright.ambiente.config.ts meu.roteiro.ts
```

O diferencial da rotina no banco semeado
(`test/diferencial/meu-lembretes-semeado.test.ts`: o cron do PHP não mexe em
nada, a tarefa do Node grava os avisos, sem repetir nem disparar atrasado com
o executor trocado no meio) e os de fluxo contra o PHP vivo (`meu-fluxos`,
`meu-funcoes`, `meu-revisao2`) entram no `pnpm test`. A medição (as telas de
uma pessoa no teto do app, os gestos que gravam e a rotina com 5 000
lembretes; resultados em `docs/porte-meu-espaco.md`, §19.3) fica pulada no
`pnpm test`:

```bash
cd apps/api && MEDIR_MEU=1 MEDIR_MEU_SAIDA=/caminho/medicoes.jsonl \
  DB_NAME=<banco de testes> npx vitest run test/integracao/meu-medicoes.test.ts
```

### E2E contra um servidor já no ar (ensaio do VPS)

O mesmo e2e roda contra o ensaio local do VPS — o Nginx do ensaio na frente
do Node publicado e do PHP-FPM, no mesmo domínio — sem subir nada
(`e2e/apoio/externo.ts`). O `deploy/vps/ensaio/ensaio-local.sh webapp-testar`
já faz isso; à mão:

```bash
E2E_URL=https://portal.ensaio.test:18443/app/ E2E_INSEGURO=1 \
E2E_RESOLVER=portal.ensaio.test:127.0.0.1 DB_NAME=<banco do ensaio> \
  pnpm --filter @unificar/web exec playwright test
```

`E2E_INSEGURO=1` aceita o certificado autoassinado do ensaio (inclusive para o
service worker); `E2E_RESOLVER` aponta o nome para o IP no Chromium e no
`page.request`, sem mexer no `/etc/hosts`. O PHP é a mesma origem do app e
`/uploads/` é servido pelo Nginx de verdade.

## Produção (resumo)

A publicação no VPS é opcional e está pronta em `deploy/vps` (README, seção
20, "App novo (/app)"): Node e pnpm com versão e resumo fixos, build no
próprio servidor a partir do commit (`pnpm install --frozen-lockfile`,
`pnpm build`, `pnpm deploy --prod`), a unit `unificar-webapp.service` com
usuário próprio e caixa do systemd, `/etc/unificar/webapp.env` gerado na
instalação, usuário do MariaDB só com as tabelas de
`deploy/vps/mariadb/webapp-privilegios.txt`, Redis só em localhost e o
Chromium do PDF com o sandbox ligado (perfil AppArmor). O Nginx encaminha
`/app/` para `127.0.0.1:3000` (o bloco está em `docs/arquitetura.md`, §8). A
API recusa subir com configuração inválida (APP_URL sem https em produção,
SESSION_SECRET curto ou de exemplo, PDF sem sandbox, etc.).

Conferências só pelo loopback (404 vindo de fora, e o Nginx também as nega
pelo domínio), usadas pelo `publicar.sh` e pelo `smoke-test.sh`:
`/app/api/healthz` (a API de pé), `/app/api/healthz/pdf` (abre o Chromium com
o sandbox e gera uma página) e `/app/api/healthz/documentos` (cria e apaga um
temporário `.saude-*.part` em `uploads/documentos` e em cada
`hospital_<id>`: `{"ok":true,"pastas":N}`, ou 503 com
`{"ok":false,"erro":"sem_pasta"|"sem_gravacao","pasta":"documentos/hospital_N"}`
— a pasta é dividida com o PHP-FPM por um grupo comum, `docs/porte-documentos.md`
§16.2).

## Estrutura

- `apps/api` — servidor Fastify: contextos público, autenticado, sem rastro e
  estático; porte do núcleo PHP (sessão, login, TOTP, Moodle, permissões, marca,
  auditoria, layouts de documentos e o gerador de PDF) e os serviços do núcleo
  da migração total (`src/nucleo`: notificações, e-mail e fila, limpeza,
  tarefas, arquivos e o tradutor de endereços antigos; o comando das tarefas
  em `src/tarefas.ts` — `docs/porte-nucleo.md`); módulos migrados em
  `src/modulos` (hoje: a Intranet, piloto concluído — `docs/piloto-intranet.md`
  —, Documentos parte 1 — `docs/porte-documentos.md` —, a Manutenção, partes
  (a) e (b) — `docs/porte-manutencao.md` —, a Busca Fonada da CCIH da
  Enfermagem — `docs/porte-enfermagem.md` — e a Comunicação (chat) —
  `docs/porte-chat.md`).
- `apps/web` — PWA: entrada, troca de senha, shell com o menu do `/api/auth/me`
  e as telas da Intranet (lista, editor com o Quill do npm, histórico,
  visualização e impressão do papel, PDF do servidor, cópia pública), do
  cadastro de layouts da Administração e de Documentos parte 1
  (`src/paginas/documentos`: listas dos controlados e não controlados com
  filtros, CSV e paginação, setor em foco, formulário com arquivo ou editor,
  visualização com fluxo, ciência e versões, papel com impressão e PDF,
  notificações do módulo; `src/paginas/admin/documentos`: setores,
  usuários do setor e categorias), de Documentos parte 2
  (`docs/porte-documentos-parte2.md`, §14: Dashboard e Conformidade como
  entrada do módulo, lista e painel dos indicadores, galeria de modelos,
  cadastro e edição com o "Testar fórmula", visualização com os gráficos,
  lançamento, importação de CSV e planos de ação; gráficos pelo Chart.js
  empacotado no build, em `src/componentes/Grafico.tsx`, cada um com a tabela
  equivalente para leitor de tela), e as telas dos serviços do núcleo
  (`docs/porte-nucleo.md`, §13): o sino unificado no topo de todas as telas
  com os avisos de canto (`src/componentes/Sino.tsx`,
  `src/notificacoes.ts`), a tela geral de notificações
  (`src/paginas/Notificacoes.tsx`), a Visão geral da Administração com a
  atividade recente e o log de auditoria (`src/paginas/admin`), as telas da
  Conta e da Administração (`docs/porte-administracao.md`, §14):
  "Esqueci minha senha" e a redefinição, "Meu perfil", "Senha e 2FA" com o QR
  desenhado no navegador (`src/paginas/conta`), usuários com a ficha de
  permissões, grupos, módulos, configurações e limpeza, atualizações de
  banco com o aviso do topo, checkup, status do backup e as sete abas do
  E-mail (`src/paginas/admin`, `src/paginas/admin/email`), as da
  Manutenção parte (a) (`docs/porte-manutencao.md`, §15):
  `src/paginas/manutencao` (equipamentos com filtros, cadastro, edição,
  desativação, busca por código, histórico e etiquetas; ordens de serviço
  com lista, status, foto, peças, assinatura e link anônimo, CSV e
  impressão; locais com QR; notificações; busca; e, da parte (b) — §18.14 —,
  o Painel com os gráficos, preventivas com "Gerar OS", calibração com
  certificado, calendário, estoque e a peça, técnicos, limpeza com
  checklists, assinatura e foto, inspeções com rotas, indicadores, mapa de
  calor e relatório ANVISA), o gráfico com o Chart.js empacotado
  (`src/componentes/Grafico.tsx`),
  `src/paginas/admin/manutencao` (setores e categorias) e as três páginas
  públicas do QR em `src/paginas/publico/Manutencao.tsx`; as do RH parte
  (a) (`docs/porte-rh.md`, §15): `src/paginas/rh` (funcionários com
  filtros, CSV, cadastro e edição com foto e CEP pelo servidor, ficha com
  abas, atestados e documentos com arquivo, salário, pontos, elogios,
  acesso ao portal, impressão e o catálogo de treinamentos) e
  `src/paginas/admin/rh` (departamentos, cargos, acessos e reenvio da
  senha padrão); as do RH parte (b) (`docs/porte-rh.md`, §30): vencimentos,
  agenda (a grade do mês comum à Manutenção, `src/componentes/GradeDoMes.tsx`),
  férias, escalas (semana, mensal e a folha impressa fora do shell) e
  vacinação (painel, solicitações e a aba Vacinas da ficha) em
  `src/paginas/rh`, e o catálogo de vacinas em
  `src/paginas/admin/rh/CatalogoVacinas.tsx`; as do RH parte (d)
  (`docs/porte-rh-parte-d.md`, §15), num pedaço próprio do JavaScript: a
  Minha Área do funcionário com as abas Início, Férias, Solicitações,
  Comunicados, Pesquisas, Brindes, Vacinas e Denúncias (as três da parte c
  em `minhaArea/abasParteC.tsx`, desde a junção; `src/paginas/rh/minhaArea`),
  as solicitações ao RH
  (`src/paginas/rh/solicitacoes`), os brindes trocados por pontos com
  resgates e formulário (`src/paginas/rh/brindes`), o Dashboard com os
  gráficos e os blocos da parte (c) — vagas abertas, denúncias em aberto,
  aniversariantes e candidatos por situação (`src/paginas/rh/painel`) — e a
  busca global do RH no Ctrl+K e no
  botão "Buscar" (`src/paginas/rh/busca`); e a
  Aparência (`docs/porte-aparencia.md`, §14): o shell com as folhas da marca
  (`{BASE}/marca-sessao.css`, `css-livre.css`, `tema-inicial.js`, ligadas no
  `index.html` pelo `vite.config.ts` e trocadas pela versão em `src/marca.ts`),
  o tema claro/escuro e o menu recolhível (`src/tema.ts`), o logotipo, a
  entrada centralizada ou lado a lado e o Início nos três formatos; a tela
  de Administração › Aparência com a pré-visualização ao vivo, temas salvos,
  identidade por unidade, exportar e importar, a galeria de superfícies e as
  amostras (`src/paginas/admin/aparencia`); e as da Busca Fonada da CCIH
  (`src/paginas/enfermagem`, num pedaço próprio do JavaScript: painel, lista
  de pacientes com a busca fora da URL, ficha com tentativas, questionário,
  retornos de 60/90, avaliação da CCIH e exclusão com segunda confirmação,
  cadastro e edição, relatório com folha de impressão, roteiro, importação
  por CSV e listas; `docs/porte-enfermagem.md`, §14). As fontes da marca vêm dos
  pacotes `@fontsource/*`, copiadas para `{BASE}/fontes/` no build (nada do
  Google Fonts) e fora do pré-cache do service worker; e as da
  Comunicação (`docs/porte-chat.md`, §13): o chat com a lista de canais e
  conversas, mensagens com polling, thread, reações, fixadas, anexos,
  menções, presença e "digitando" (`src/paginas/chat`, visual em
  `src/estilos/chat.css`), explorar, criar, editar e configurar canais,
  conversa direta, busca e a configuração na Administração
  (`src/paginas/admin/chat`: categorias, emojis e mensagens); e as do Meu
  espaço (`docs/porte-meu-espaco.md`, §14), num pedaço próprio do
  JavaScript: Hoje, agenda (mês, semana e ano), tarefas, notas, solicitações,
  formulários (o construtor e o preenchimento reaproveitam
  `src/componentes/perguntas/Perguntas.tsx` das pesquisas do RH), caixa de
  e-mail pessoal e Assistente em `src/paginas/meu` (visual em
  `src/estilos/meu.css`), e a Administração › Assistente (IA) em
  `src/paginas/admin/assistente`. O topo, o
  menu e o Início mostram só os
  módulos e as telas que existem no app (os itens da parte 2 do menu —
  Dashboard, Indicadores, Planos de Ação — voltaram com as telas dela). E2e em
  `apps/web/e2e`.
- `packages/shared` — contratos Zod, catálogo de permissões gerado (PermKey),
  normalização de login/CPF, regras da senha.
- `packages/db` — pool mysql2 e schema Drizzle das tabelas que o app toca.
- `packages/documentos` — motor de documentos no papel timbrado (porte de
  `DocLayout`, `HtmlSanitizer` e `CssSanitizer`): funções puras, usadas pela
  API, pela tela (slugs e configuração do editor) e, depois, pelo worker.
